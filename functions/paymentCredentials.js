"use strict";
const D = require("./paymentDomain");

// Both secrets still accept their original plain-string format.
function readSecret(raw) {
  if (!raw || typeof raw !== "string") D.fail("failed-precondition", "Payment credentials are unavailable.");
  if (!raw.trimStart().startsWith("{")) return { current: raw };
  let value;
  try { value = JSON.parse(raw); } catch { /* Report configuration errors without logging secret material. */ }
  if (!value || typeof value.current !== "string" || !value.current)
    D.fail("failed-precondition", "Invalid payment credential configuration.");
  return value;
}
function permittedKey(config, purchase) {
  if (purchase.mode !== config.mode || !purchase.keyId?.startsWith(`rzp_${config.mode}_`)) return false;
  return purchase.keyId === config.keyId || Object.hasOwn(config.previousKeys || {}, purchase.keyId);
}
function signingKey(config, purchase, now) {
  if (!permittedKey(config, purchase)) return null;
  if (purchase.keyId === config.keyId) return config.keySecret;
  const prior = config.previousKeys[purchase.keyId];
  return prior && prior.untilMs > now && typeof prior.secret === "string" ? prior.secret : null;
}
function webhookValid(raw, body, signature, now) {
  const keys = readSecret(raw);
  return D.signatureValid(keys.current, body, signature) ||
    Boolean(keys.previous?.untilMs > now && typeof keys.previous.secret === "string" &&
      D.signatureValid(keys.previous.secret, body, signature));
}
module.exports = { readSecret, permittedKey, signingKey, webhookValid };
