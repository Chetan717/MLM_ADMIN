"use strict";
const D = require("./paymentDomain");

// A late callback must be able to recover the original quote and grant exactly once.
// Use the existing server-only lock collection. Plain purchase IDs never collide with
// the SHA-256 IDs used for current checkout locks.
const recoveryRef = (db, id) => db.collection("_paymentCheckoutLocks").doc("closed_" + id);
function purchaseReader(db) {
  return async function readPurchase(id, tx, existing) {
    const get = target => tx ? tx.get(target) : target.get();
    const ref = db.collection("paymentPurchases").doc(id);
    const primary = existing || await get(ref);
    if (primary.exists) return primary;
    const recovery = await get(recoveryRef(db,id));
    // Outside a transaction a late capture can move the record between our two reads.
    return recovery.exists || tx ? recovery : ref.get();
  };
}
function updatePurchase(tx, ref, snapshot, update) {
  if (snapshot.ref?.parent?.id === "_paymentCheckoutLocks") {
    tx.create(ref, { ...snapshot.data(), ...update });
    tx.delete(snapshot.ref);
  } else {
    tx.update(ref, update);
  }
}
const PAGE = 20;
const recoveryWindowMs = 4 * D.DAY_MS;
const statuses = ["failed", "expired"];
function safeToClear(doc, mode, boundary) {
  const p = doc.data();
  if (p.mode !== mode || !statuses.includes(p.status) || p.id !== doc.id ||
      !/^p_[a-f0-9]{36}$/.test(p.id) || !p.uid || !p.plan?.planId ||
      !Number.isSafeInteger(p.price?.totalPaise) || p.price.totalPaise <= 0 ||
      !Array.isArray(p.commissions) || !p.keyId?.startsWith("rzp_" + mode + "_")) return false;
  const old = ms => Number.isSafeInteger(ms) && ms > 0 && ms < boundary;
  if (![p.createdAtMs,p.updatedAtMs,p.expiresAtMs].every(old) ||
      (p.checkoutClosedAtMs && !old(p.checkoutClosedAtMs))) return false;
  if (p.paymentId || p.confirmationPaymentId || p.paymentConfirmationRequired ||
      p.subscriptionId || p.startsAtMs || p.subscriptionExpiresAtMs || p.serviceGrants?.length ||
      p.paidAtMs || p.providerCapturedAtMs || p.refundedPaise || p.creditRepairAtMs ||
      p.disputeResolution || p.disputeEventAtMs || p.disputeReviewRequired || p.lateCaptureAfterClose ||
      p.nextReconcileAtMs || p.reconcileFailures || p.needsReview) return false;
  return p.orderId ? Boolean(p.checkoutClosedAtMs) :
    p.status === "failed" && ["provider_rejected_order","no_provider_order_found"].includes(p.lastError);
}
function recoveryData(p) {
  // Only fields used for identity, retry, provider verification and original fulfilment.
  // Operational notes, errors, counters for the old reconciliation queue and debug data are discarded.
  const fields = ["id","uid","mobileNo","userName","scope","appId","companyId","companyName",
    "plan","price","commissions","couponCode","couponId","quoteId","keyId","mode","status",
    "orderId","createdAtMs","updatedAtMs","expiresAtMs","failureCount"];
  const record = Object.fromEntries(fields.filter(key => p[key] !== undefined).map(key => [key,p[key]]));
  return { ...record, paymentId:"", refundedPaise:0, checkoutClosedAtMs:p.checkoutClosedAtMs || p.updatedAtMs };
}
function cutoff(date, now) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    D.fail("invalid-argument","Select a valid cutoff date.");
  const utc = Date.parse(date + "T00:00:00Z");
  const beforeMs = utc - 330 * 60_000;
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0,10) !== date || beforeMs < 0 || beforeMs > now)
    D.fail("invalid-argument","Choose today or an earlier date in India.");
  return beforeMs;
}
function paymentCleanup(db, now = Date.now) {
  return async function cleanup(data, actorUid) {
    D.input(data, ["action","mode","before","cursor","preview","confirmation"]);
    const { action, mode, before, cursor = null } = data;
    if (!["preview","clear"].includes(action) || !["test","live"].includes(mode))
      D.fail("invalid-argument","Choose preview or clear and one payment mode.");
    const beforeMs = cutoff(before, now());
    let q = db.collection("paymentPurchases").where("mode","==",mode)
      .where("status","in",statuses).where("createdAtMs","<",beforeMs)
      .orderBy("createdAtMs","desc").orderBy("id","desc");
    if (cursor !== null) {
      D.input(cursor, ["createdAtMs","id"]);
      if (!/^p_[a-f0-9]{36}$/.test(cursor.id)) D.fail("invalid-argument","Invalid cleanup cursor.");
      q = q.startAfter(D.integer(cursor.createdAtMs,1,beforeMs-1,"cursor time"),cursor.id);
    }
    const scope = [actorUid,mode,before,cursor?.createdAtMs || 0,cursor?.id || ""];
    const clearing = action === "clear";
    if (clearing && (!/^[a-f0-9]{64}$/.test(data.preview) || data.confirmation !== "CLEAR " + mode.toUpperCase()))
      D.fail("failed-precondition","Preview this batch and confirm its payment mode.");
    const audit = clearing && db.collection("paymentAudit").doc("cleanup_" + D.hash(JSON.stringify([...scope,data.preview])));
    return db.runTransaction(async tx => {
      if (clearing) {
        const previous = await tx.get(audit);
        if (previous.exists) return previous.data().result;
      }
      const page = await tx.get(q.limit(PAGE + 1));
      const rows = page.docs.slice(0,PAGE);
      const boundary = Math.min(beforeMs,now() - recoveryWindowMs);
      const candidates = rows.filter(doc => safeToClear(doc,mode,boundary));
      const protectedIds = new Set();
      if (candidates.length) {
        const ids = candidates.map(doc => doc.id);
        const collections = [db.collection("_paymentReview").doc(mode).collection("issues"),
          db.collection("_razorpayPayments"), db.collection("paymentCommissions")];
        // Cap reads even when one receipt has many review or commission records.
        for (const collection of collections) {
          const links = await tx.get(collection.where("purchaseId","in",ids).limit(PAGE + 1));
          links.forEach(doc => protectedIds.add(doc.get("purchaseId")));
          if (links.size > PAGE) {
            await Promise.all(ids.filter(id => !protectedIds.has(id)).map(async id => {
              const linked = await tx.get(collection.where("purchaseId","==",id).limit(1));
              if (!linked.empty) protectedIds.add(id);
            }));
          }
        }
        const refs = candidates.flatMap(doc => {
          const p = doc.data();
          const sub = mode === "test" ? "paymentTestSubscriptions" :
            p.plan.serviceType === "video" ? "paymentVideoSubscriptions" : "subscription";
          return [db.collection(sub).doc("rzp_" + p.id),
            db.collection("paymentEntitlements").doc(D.hash(mode + ":" + p.uid + ":app:mlmlive")),
            recoveryRef(db,doc.id)];
        });
        const linked = await tx.getAll(...refs);
        candidates.forEach((doc,i) => {
          const [sub,ledger,recovery] = linked.slice(i*3,i*3+3);
          if (sub.exists || recovery.exists || ledger.data()?.grants?.some(g => g.purchaseId === doc.id)) protectedIds.add(doc.id);
        });
      }
      const eligible = candidates.filter(doc => !protectedIds.has(doc.id));
      const revisions = eligible.map(doc => [doc.id,doc.updateTime.seconds,doc.updateTime.nanoseconds]);
      const preview = D.hash(JSON.stringify([...scope,revisions]));
      const last = rows.at(-1);
      const next = page.size > PAGE ? { createdAtMs:last.get("createdAtMs"),id:last.id } : null;
      const result = { examined:rows.length, skipped:rows.length-eligible.length, next };
      if (!clearing) return { ...result, eligible:eligible.length, preview,
        items:eligible.map(doc => ({id:doc.id,status:doc.get("status"),createdAtMs:doc.get("createdAtMs")})) };
      if (preview !== data.preview || !eligible.length)
        D.fail("failed-precondition","This batch changed or is empty. Preview it again.");
      for (const doc of eligible) {
        tx.create(recoveryRef(db,doc.id), recoveryData(doc.data()));
        tx.delete(doc.ref);
      }
      const completed = { ...result, cleared:eligible.length };
      tx.create(audit, { action:"clear_closed_unpaid_orders", actorUid, mode, before,
        atMs:now(), preview, result:completed });
      return completed;
    });
  };
}
module.exports = { paymentCleanup, purchaseReader, updatePurchase, recoveryRef, recoveryWindowMs };
