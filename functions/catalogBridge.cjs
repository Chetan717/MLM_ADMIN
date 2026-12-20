"use strict";
const crypto = require("node:crypto");
const MAX_INPUT = 192 * 1024;
const MAX_OUTPUT = 256 * 1024;
const MAX_DAILY = 250;
const context = "mlmlive-catalog-cpu/v1";
const tag = (key, ...parts) => {
  const hash = crypto.createHmac("sha256", key);
  for (const part of parts) hash.update(part);
  return hash.digest("hex");
};
// One-way domain separation. Only the dedicated derived key is provisioned to the Worker.
const derive = key => tag(key.trim(), context);
function config(env = process.env) {
  const mode = env.MLM_CATALOG_MODE;
  const base = String(env.MLM_CATALOG_WORKER_URL || "").trim().replace(/\/$/, "");
  if (!["shadow","on"].includes(mode) || !/^https:\/\/mlmlive-catalog-cpu\.[a-z0-9-]+\.workers\.dev$/.test(base)) return null;
  return { mode, url: base + "/v1/catalog" };
}
// Reserved atomically in the existing catalog lease. No new database calls.
// Reserve once for a publication, never once per user, category or retry attempt within it.
function reserve(prior, now, enabled) {
  if (!enabled) return null;
  const day = new Date(now).toISOString().slice(0,10);
  const used = prior?.day === day ? Number(prior.used) : 0;
  if (!Number.isSafeInteger(used) || used < 0 || used >= MAX_DAILY) return null;
  return { day, used: used + 1 };
}
let cooldown = 0;
async function transform({bytes, insert, extra, templateId, schema, secret}, opts = config(), send = fetch) {
  if (!opts || cooldown > Date.now() || !secret || bytes.length > MAX_INPUT || bytes.length < 4096) return null;
  const generatedAt = new Date().toISOString();
  const header = Buffer.from(JSON.stringify({templateId, insert, extra, schema, generatedAt}) + "\n");
  if (header.length + bytes.length > MAX_INPUT) return null;
  const key = derive(secret);
  const body = Buffer.concat([header, bytes]);
  const ts = String(Date.now());
  const signature = tag(key, "request\n",ts,"\n",body);
  try {
    const res = await send(opts.url, {method:"POST", redirect:"error", signal:AbortSignal.timeout(1800),
      headers:{"content-type":"application/octet-stream","x-time":ts,"x-signature":signature}, body});
    if (!res.ok || !res.body || Number(res.headers.get("content-length")) > MAX_OUTPUT) {
      await res.body?.cancel();
      if (res.status === 422) return null;
      throw Error("worker response");
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of res.body) {
      if ((total += chunk.length) > MAX_OUTPUT) throw Error("size");
      chunks.push(chunk);
    }
    const result = Buffer.concat(chunks);
    const expected = Buffer.from(tag(key, "response\n",signature,"\n",result));
    const actual = Buffer.from(res.headers.get("x-result") || "");
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual,expected)) throw Error("signature");
    const json = JSON.parse(result);
    if (json.schema !== schema || json.generatedAt !== generatedAt || !Array.isArray(json.items) ||
        !json.subtypeDates || Object.keys(extra).some(k => json[k] !== extra[k])) throw Error("schema");
    return {bytes: result, items:json.items, mode:opts.mode, generatedAt};
  } catch {
    cooldown = Date.now() + 300000;
    console.warn("catalog CPU fallback to local");
    return null;
  }
}
module.exports = {derive, config, reserve, transform, MAX_DAILY};
