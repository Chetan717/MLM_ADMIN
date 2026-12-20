"use strict";
const { template } = require("./model");
function account() {
  const {
    WA_WABA_ID: waba,
    WA_PHONE_NUMBER_ID: sender,
    WA_GRAPH_VERSION: version = "v25.0",
  } = process.env;
  if (![waba, sender].every((id) => /^\d{5,30}$/.test(id || "")) || !/^v\d{2}\.\d$/.test(version))
    return null;
  return { waba, sender, version, key: waba + "/" + sender };
}
async function request(a, token, path, body) {
  // Do not log provider payloads, customer data or paging URLs with tokens.
  const response = await fetch("https://graph.facebook.com/" + a.version + "/" + path, {
    method: body ? "POST" : "GET",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok || data.error) {
    const err = new Error("Meta request failed");
    err.status = response.status;
    err.codeNumber = Number(data.error?.code) || response.status;
    throw err;
  }
  return data;
}
async function list(a, token, edge, fields) {
  const result = [];
  let cursor = "";
  for (let i = 0; i < 10; i++) {
    const params = new URLSearchParams({ fields, limit: "100", ...(cursor ? { after: cursor } : {}) });
    const page = await request(a, token, a.waba + "/" + edge + "?" + params);
    if (!Array.isArray(page.data)) throw Error("Invalid catalog");
    result.push(...page.data);
    if (!page.paging?.next) return result;
    cursor = page.paging.cursors?.after;
    if (!cursor) break;
  }
  throw Error("Catalog too large");
}
async function sync(a, token) {
  const senders = await list(a, token, "phone_numbers", "id");
  if (!senders.some((s) => String(s.id) === a.sender)) return null;
  const raw = await list(
    a,
    token,
    "message_templates",
    "id,name,status,language,category,components,parameter_format",
  );
  return raw
    .filter((x) => x.status === "APPROVED")
    .map(template)
    .sort((x, y) => x.name.localeCompare(y.name));
}
async function send(a, token, body) {
  try {
    const response = await request(a, token, a.sender + "/messages", body);
    const messageId = response.messages?.[0]?.id;
    return messageId ? { state: "accepted", messageId } : { state: "unknown" };
  } catch (e) {
    if (e.status === 429) return { state: "limited", code: e.codeNumber };
    // A dropped response can still mean a delivered message. Don't blindly retry.
    if (e.status >= 400 && e.status < 500 && e.status !== 408)
      return { state: "failed", code: e.codeNumber };
    return { state: "unknown" };
  }
}
module.exports = { account, sync, send };
