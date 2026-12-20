"use strict";
// A hash collision only causes an extra refresh. Names and IDs stay out of the public file.
function slot(path) {
  let h = 0;
  for (let i = 0; i < path.length; i++) h = (Math.imul(31, h) + path.charCodeAt(i)) >>> 0;
  return h % 64;
}
function scaleManifest(previous, changed, now = Date.now()) {
  const version = String(Math.max(now, Number(previous?.version || 0) + 1));
  if (!Number.isSafeInteger(Number(version))) return {version: String(now)};
  if (!changed?.length || !/^\d{10,16}$/.test(previous?.version || "")) return {version};
  const base = previous.groups;
  const valid = Array.isArray(base) && base.length === 64 && base.every(t => typeof t === "string" && /^\d{10,16}$/.test(t));
  const groups = valid ? base.slice() : Array(64).fill(String(previous.version));
  for (const key of changed) {
    if (!key.startsWith("catalog/v1/")) return {version};
    groups[slot(key.slice("catalog/v1/".length))] = version;
  }
  return {version, groups};
}
module.exports = {slot, scaleManifest};
