/* global require, module, Buffer */
"use strict";

const { HttpsError } = require("firebase-functions/v2/https");
const { eligibleAccount, hash } = require("./membershipHandoffCore");
const logger = require("firebase-functions/logger");

const MAX_USERS = 100;
const MAX_LINKED = 300;
const PREVIEW_MS = 10 * 60 * 1000;
const changed = "Details changed. Refresh the list and review this user again.";

class Blocked extends Error {}
function ensure(condition, reason = changed) {
  if (!condition) throw new Blocked(reason);
}

function validate({ action, users, confirmation, expiresAt }, now) {
  const deleting = action === "delete";
  if ((!deleting && action !== "preview") || !Array.isArray(users) ||
      !users.length || users.length > MAX_USERS) {
    throw new HttpsError("invalid-argument", "Select 1 to 100 registered users.");
  }
  const ids = new Set();
  for (const row of users) {
    const id = row?.id;
    if (typeof id !== "string" || !id.trim() || id.includes("/") || id === "." || id === ".." ||
        Buffer.byteLength(id) > 1500 || ids.has(id) || typeof row.mobile !== "string" ||
        !/^\d{10}$/.test(row.mobile) ||
        (deleting && (typeof row.version !== "string" || !/^[a-f0-9]{64}$/.test(row.version)))) {
      throw new HttpsError("invalid-argument", "Invalid selection. Refresh and select registered users with 10-digit mobile numbers.");
    }
    ids.add(id);
  }
  if (deleting && (confirmation !== "DELETE " + users.length ||
      !Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + PREVIEW_MS)) {
    throw new HttpsError("failed-precondition", "Confirmation is invalid or expired. Review again.");
  }
}

async function getCustomer(auth, uid, mobile) {
  let account;
  try {
    account = await auth.getUser(uid);
  } catch (error) {
    if (error.code === "auth/user-not-found") return null;
    throw error;
  }
  const claims = account.customClaims || {};
  ensure(account.uid === uid && eligibleAccount(uid, claims) && !claims.role && !claims.adminId &&
    (!account.phoneNumber || account.phoneNumber === "+91" + mobile) &&
    [claims.mobile, claims.mobileNo].every(n => n == null || String(n) === mobile),
    "This login is protected or belongs to a different account.");
  return account;
}

function checkOwner(data, id, mobile, uid) {
  const same = value => value == null || value === "" || String(value).trim() === mobile;
  ensure(same(data.mobile) && same(data.mobileNo) &&
    [data.uid, data.authUid, data.ownerUid].every(value => !value || value === uid) &&
    (!data.userId || data.userId === id || data.userId === uid),
    "Conflicting account details. Check this user separately.");
}

// Read all identity links on the server. The client never chooses a profile,
// lead path or Auth UID. Both legacy numeric and string mobiles are supported.
async function readLinks(db, tx, { id, mobile }) {
  const uid = "mobile_" + mobile;
  const numbers = [mobile, Number(mobile)];
  const read = target => tx ? tx.get(target) : target.get();
  const find = (collection, field, limit) =>
    read(db.collection(collection).where(field, "in", numbers).limit(limit));
  const [primary, legacy, byPhone, byMobile, byMobileNo, lead, sessions, handoff] = await Promise.all([
    find("users", "mobileNo", 2), find("users", "mobile", 2), find("users", "phone", 2),
    find("mlmprofiles", "mobile", MAX_LINKED + 1),
    find("mlmprofiles", "mobileNo", MAX_LINKED + 1),
    read(db.collection("leadmanagement").doc(mobile)),
    find("_authSessions", "payload.mobile", MAX_LINKED + 1),
    read(db.collection("_membershipHandoffs").doc(uid)),
  ]);
  const accounts = [...primary.docs, ...legacy.docs, ...byPhone.docs];
  const user = accounts.find(d => d.id === id);
  ensure(user, "User missing or mobile changed. Refresh the list.");
  ensure(accounts.every(d => d.id === id), "Multiple users share this number. Resolve the duplicate first.");
  const data = user.data();
  checkOwner(data, id, mobile, uid);
  ensure(String(data.mobileNo || data.mobile || data.phone) === mobile &&
    eligibleAccount(uid, data) && !data.adminId && !/admin|owner|staff/i.test(data.role || ""),
    "Account details do not match a customer.");
  const profiles = [...new Map([...byMobile.docs, ...byMobileNo.docs].map(d => [d.id, d])).values()];
  ensure(profiles.length + sessions.docs.length <= MAX_LINKED, "Too many linked records. Review separately.");
  for (const profile of profiles) checkOwner(profile.data(), id, mobile, uid);
  if (lead.exists) checkOwner(lead.data(), id, mobile, uid);
  if (handoff.exists) checkOwner(handoff.data(), id, mobile, uid);
  for (const session of sessions.docs) checkOwner(session.data().payload, id, mobile, uid);
  const docs = [user, ...profiles, ...sessions.docs, ...[lead, handoff].filter(d => d.exists)];
  const stamp = hash(JSON.stringify(docs.map(d =>
    [d.ref.path, d.updateTime.seconds, d.updateTime.nanoseconds]).sort(([a], [b]) => a.localeCompare(b))));
  return { docs, stamp, name: String(data.name || "").slice(0, 120), profiles: profiles.length };
}

function createLeadUserDeletion({ db, auth, requireMasterAdmin }) {
  return async request => {
    await requireMasterAdmin(request);
    const actor = request.auth.uid;
    const payload = request.data || {};
    const now = Date.now();
    validate(payload, now);
    const deleting = payload.action === "delete";
    const expiresAt = deleting ? payload.expiresAt : now + PREVIEW_MS;
    const { users } = payload;
    const selection = users.map(({ id, mobile }) => [id, mobile]);
    const context = hash(JSON.stringify([actor, expiresAt, selection]));

    async function processOne(row) {
      const { id, mobile } = row;
      const uid = "mobile_" + mobile;
      let removedLogin = false;
      try {
        const [links, account] = await Promise.all([
          readLinks(db, null, row), getCustomer(auth, uid, mobile),
        ]);
        const version = hash(JSON.stringify([context, id, links.stamp,
          account ? [account.metadata.creationTime, account.disabled] : null]));
        if (!deleting) {
          return { id, mobile, name: links.name, profiles: links.profiles, version };
        }
        ensure(row.version === version && Date.now() < expiresAt);
        // Auth is separate from Firestore. Never make a non-idempotent Auth call
        // inside a retried transaction. Keep the user row available for retry
        // if Auth fails. A missing login is normal for legacy customers.
        if (account) {
          await auth.deleteUser(uid);
          removedLogin = true;
        }
        await db.runTransaction(async tx => {
          const current = await readLinks(db, tx, row);
          ensure(current.stamp === links.stamp);
          ensure(!(await getCustomer(auth, uid, mobile)), "Login recreated. Review this user again.");
          for (const doc of current.docs) tx.delete(doc.ref);
        });
        logger.info("lead_user_deleted", { actor, userHash: hash(id), profiles: links.profiles });
        return { id, mobile, deleted: true, profiles: links.profiles };
      } catch (error) {
        logger.warn("lead_user_deletion_blocked", { actor, userHash: hash(id),
          phase: payload.action, removedLogin, code: String(error.code || "check-failed") });
        const message = removedLogin
          ? "Login removed. Firestore deletion unconfirmed. Refresh and retry if still listed."
          : error instanceof Blocked ? error.message
            : deleting ? "Deletion unconfirmed. Refresh and review again." : "Cannot check this account. Retry.";
        return { id, mobile, error: message };
      }
    }

    // Bound concurrent reads even for a full 100-row page.
    const results = [];
    for (let i = 0; i < users.length; i += 4) {
      results.push(...await Promise.all(users.slice(i, i + 4).map(processOne)));
    }
    return { results, expiresAt };
  };
}

module.exports = { createLeadUserDeletion };
