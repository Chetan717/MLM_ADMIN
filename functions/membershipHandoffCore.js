"use strict";
const crypto = require('node:crypto');
const TTL_MS=60_000, WINDOW_MS=600_000, MAX_ISSUES=20, SESSION_MS=7*86400000;
const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
const uidPattern=/^mobile_(\d{10})$/;
const hash = token => crypto.createHash('sha256').update(token).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');
function sourceAuthTime(claims, now=Date.now()) {
  const actual=Number(claims?.auth_time), original=Number(claims?.membershipSourceAuthTime ?? actual);
  const t=Math.min(actual,original);
  return Number.isSafeInteger(t) && t>0 && t*1000<=now+5000 && now<t*1000+SESSION_MS ? t : null;
}
function nextIssue(old={}, now=Date.now()) {
  const start=Number(old.windowStartMs)||0, inWindow=now-start<WINDOW_MS && now>=start;
  const count=inWindow ? Number(old.issueCount)||0 : 0;
  if ((old.lastIssueMs && now-old.lastIssueMs<2000) || count>=MAX_ISSUES) return null;
  return {windowStartMs:inWindow?start:now, issueCount:count+1,lastIssueMs:now};
}
function eligibleAccount(uid, claims={}) { return uidPattern.test(uid||'') && !claims.panel && !claims.actorType && !claims.admin && !claims.isAdmin && !claims.mteamId && !claims.ownerAdminId; }
function validRecord(data, digest, now=Date.now()) { return Boolean(data && data.tokenHash===digest && Number(data.expiresAtMs)>now && sourceAuthTime({auth_time:data.sourceAuthTime},now)); }
module.exports={TTL_MS,tokenPattern,uidPattern,hash,newToken,sourceAuthTime,nextIssue,eligibleAccount,validRecord};
