#!/usr/bin/env node
"use strict";
// Run from MLM_ADMIN with Node 22+. Diagnostic only.
// --firebase reads the latest WA_ACCESS_TOKEN from Firebase CLI into memory.
// This never sends a WhatsApp message. Only GET requests to graph.facebook.com.
// No raw provider messages, IDs, access tokens or URLs are printed.
const fs = require("node:fs");
const path = require("node:path");
const { parseEnv } = require("node:util");
const { spawnSync } = require("node:child_process");
const PROJECT = "mlmbooster-a4887";
const templateFields = "id,name,status,language,category,components";
const allFields = templateFields + ",parameter_format";
const fail = (label, hint) => {
  console.log("RESULT " + label + " | " + hint);
  process.exitCode = 1;
};
function readConfig() {
  const candidates = [process.cwd(), path.join(process.cwd(), "MLM_ADMIN"), "D:/mlmlive/MLM_ADMIN"];
  for (const root of candidates) {
    const dir = path.resolve(root, "functions");
    const file = path.join(dir, ".env." + PROJECT);
    if (!fs.existsSync(file)) continue;
    const base = path.join(dir, ".env");
    const values = {
      ...(fs.existsSync(base) ? parseEnv(fs.readFileSync(base, "utf8")) : {}),
      ...parseEnv(fs.readFileSync(file, "utf8")),
    };
    return { waba: values.WA_WABA_ID, sender: values.WA_PHONE_NUMBER_ID,
      version: values.WA_GRAPH_VERSION ?? "v25.0" };
  }
}
function getToken() {
  // No secrets in command arguments. Do not print child stdout or stderr.
  const win = process.platform === "win32";
  const args = ["--offline", "--yes", "--package=firebase-tools", win ? "firebase.cmd" : "firebase",
    "functions:secrets:access", "WA_ACCESS_TOKEN", "--project", PROJECT, "--non-interactive"];
  const cli = spawnSync(win ? "cmd.exe" : "npx", win ? ["/d", "/c", "npx.cmd", ...args] : args,
    {encoding:"utf8", windowsHide:true, timeout:60000, stdio:["ignore","pipe","pipe"],
      env:{ ...process.env, NO_COLOR:"1", npm_config_loglevel:"silent", FIREBASE_CLI_DISABLE_UPDATE_CHECK:"1" }});
  if (cli.status !== 0 || cli.error) return "";
  const lines = cli.stdout.trim().split(/\r?\n/).map(x => x.trim());
  const tokens = lines.filter(x => /^(?:Bearer\s+)?[A-Za-z0-9._~+/=-]{30,}$/i.test(x));
  return tokens.length === 1 ? tokens[0] : "";
}
function reason(e) {
  const m = String(e.message || "") + " " + String(e.error_data?.details || "");
  if (Number(e.code) === 190) return "TOKEN_INVALID_OR_EXPIRED";
  if (/nonexisting field|unknown field|no field|not a valid field|cannot query field/i.test(m)) {
    const field = [...allFields.split(","), "phone_numbers", "message_templates"].find(
      key => new RegExp("\\b" + key + "\\b", "i").test(m));
    return "FIELD_" + (field || "UNKNOWN");
  }
  if (Number(e.error_subcode) === 33 || /unsupported get request|object with id|does not exist/i.test(m))
    return "CHECK_WABA_ID_AND_ACCESS";
  if ([10, 200, 131005].includes(Number(e.code)) || /permission|access denied/i.test(m))
    return "CHECK_WHATSAPP_BUSINESS_MANAGEMENT";
  if (/appsecret_proof|app secret proof/i.test(m)) return "CHECK_APP_SECRET_PROOF_SETTING";
  if (/parameter_format/i.test(m)) return "CHECK_PARAMETER_FORMAT";
  if (/version/i.test(m)) return "CHECK_API_VERSION";
  if (/limit/i.test(m)) return "CHECK_LIMIT";
  return "META_REJECTED_REQUEST";
}
async function request(config, token, edge, fields, cursor, limit) {
  const params = new URLSearchParams({fields,limit:String(limit)});
  if (cursor) params.set("after",cursor);
  const url = "https://graph.facebook.com/" + config.version + "/" + config.waba + "/" + edge + "?" + params;
  try {
    const r = await fetch(url, {method:"GET", redirect:"error", signal:AbortSignal.timeout(12000),
      headers:{Authorization:"Bearer " + token,"Content-Type":"application/json"}});
    const data = await r.json();
    if (!r.ok || data?.error) {
      const err = data?.error || {};
      return {code:Number(err.code) || r.status, sub:Number(err.error_subcode)||0, why:reason(err)};
    }
    if (!Array.isArray(data?.data)) return {why:"BAD_RESPONSE"};
    return {rows:data.data, more:!!data.paging?.next, cursor:data.paging?.cursors?.after};
  } catch(e) { return {why:e.name === "TimeoutError" ? "TIMEOUT" : "NETWORK_OR_RESPONSE_ERROR"}; }
}
async function list(config, token, edge, fields) {
  let cursor;
  const rows = [];
  for (let page = 1; page <= 10; page++) {
    const r = await request(config,token,edge,fields,cursor,100);
    if (!r.rows) return {...r,page,cursor};
    rows.push(...r.rows);
    if (!r.more) return {rows};
    cursor = r.cursor;
    if (!cursor) return {why:"MISSING_PAGING_CURSOR",page};
  }
  return {why:"OVER_1000_ROWS"};
}
function report(edge,r) {
  const info = ["CHECK",edge,"page="+(r.page||1),"code="+(r.code||"-"),"subcode="+(r.sub||"-"),r.why];
  console.log(info.join(" "));
}
async function main() {
  if (typeof parseEnv !== "function" || !globalThis.fetch) return fail("NODE","Use Node 22 or newer.");
  const cfg = readConfig();
  if (!cfg) return fail("NO_ENV","Run from MLM_ADMIN. Check functions/.env." + PROJECT);
  if (!/^\d{5,30}$/.test(cfg.waba || "")) return fail("WABA_ID","Enter the numeric WhatsApp Business Account ID.");
  if (!/^\d{5,30}$/.test(cfg.sender || "")) return fail("PHONE_NUMBER_ID","Use the numeric Phone Number ID.");
  if (cfg.waba === cfg.sender) return fail("SAME_IDS","WhatsApp Business Account ID and Phone Number ID must differ.");
  if (!/^v\d{2}\.\d$/.test(cfg.version)) return fail("VERSION","Check WA_GRAPH_VERSION.");
  if (!process.argv.includes("--firebase")) return fail("USAGE","Add --firebase to read the latest WA_ACCESS_TOKEN from Firebase for this check.");
  console.log("Local configuration OK | Graph " + cfg.version + " | using the latest Firebase secret");
  const token = getToken();
  if (!token) return fail("FIREBASE_CLI","Check Firebase CLI cache, login and secret read access. Do not share a token.");
  if (/^Bearer\s/i.test(token)) return fail("TOKEN_PREFIX","WA_ACCESS_TOKEN must contain the raw token only.");
  const phones = await list(cfg,token,"phone_numbers","id");
  if (!phones.rows) {
    report("phone_numbers",phones);
    if (phones.code===100 && phones.page===1) {
      const small = await request(cfg,token,"phone_numbers","id",null,1);
      if (small.rows) return fail("PHONE_LIMIT","The smaller phone_numbers request worked. Check the page limit.");
    }
    return fail("PHONE_LOOKUP","Check WA_WABA_ID, assigned WhatsApp account and whatsapp_business_management access.");
  }
  if (!phones.rows.some(p=>String(p.id)===cfg.sender)) return fail("SENDER_MISMATCH","WA_PHONE_NUMBER_ID is not listed under this WABA. Use the sender ID from the same account.");
  console.log("CHECK phone_numbers OK | sender matched");
  const templates = await list(cfg,token,"message_templates",allFields);
  if (!templates.rows) {
    report("message_templates",templates);
    if (templates.code === 100 && templates.page===1) {
      const base = await request(cfg,token,"message_templates",templateFields,null,100);
      if (base.rows) return fail("PARAMETER_FORMAT","Same request works without parameter_format. Check the template field list.");
      const small = await request(cfg,token,"message_templates","id",null,100);
      if (small.rows) return fail("TEMPLATE_FIELDS","The id-only request works. Check the other template fields.");
      const one = await request(cfg,token,"message_templates","id",null,1);
      if (one.rows) return fail("TEMPLATE_LIMIT","The smaller id-only request works. Check template page size.");
    }
    return fail("TEMPLATE_LOOKUP","Check the message_templates result above. Phone lookup succeeded.");
  }
  const n = templates.rows.filter(t=>t.status==="APPROVED").length;
  console.log("CHECK message_templates OK | approved=" + n);
  console.log(n ? "RESULT OK | Retry Admin sync once. If still failing, compare deployed environment and secret version." :
    "RESULT NO_APPROVED | Check approval and language in the same WhatsApp account.");
}
main().catch(()=>fail("LOCAL_ERROR","Check Node version and local project file access."));
