"use strict";
const D = require("./paymentDomain");
const { purchaseReader } = require("./paymentCleanup");
const { erasedRef } = require("./customerPurchaseReset");
const DAY = D.DAY_MS;
const REVERSED = new Set(["disputed", "refunded", "partially_refunded"]);
const emptyCounts = () => ({ captures: 0, delivered: 0, pending: 0, missingCredits: 0, refundMismatch: 0, unmatched: 0, timed: 0, withinTwoMinutes: 0 });

function classify(payment, purchase, grantLedger) {
  if (!purchase || (purchase.paymentId && purchase.paymentId !== payment.id) ||
      (purchase.orderId && purchase.orderId !== payment.order_id) || payment.currency !== "INR" ||
      payment.amount !== purchase.price?.totalPaise) return "unmatched";
  if ((purchase.refundedPaise || 0) !== (payment.amount_refunded || 0)) return "refundMismatch";
  if (REVERSED.has(purchase.status)) return null;
  if (purchase.status !== "paid" || !purchase.subscriptionId || purchase.paymentId !== payment.id) return "pending";
  const grants = (grantLedger?.grants || []).filter(g => g.purchaseId === purchase.id);
  const dueServices = D.planServices(purchase.plan);
  if (dueServices.includes("video") && !grants.some(g => g.serviceType === "video" && g.creditLimit > 0)) return "missingCredits";
  if (!dueServices.every(kind => grants.some(g => !g.revoked && (g.serviceType || "poster") === kind))) return "pending";
  return "delivered";
}

function paymentReview({db, getConfig, gateway, now, audit, entitlementRef, Timestamp}) {
  const readPurchase = purchaseReader(db);
  const issueCollection = () => db.collection("_paymentReview").doc(getConfig().mode).collection("issues");
  const stateRef = () => db.collection("_paymentReview").doc(getConfig().mode);
  async function inspect(payment, client, counts) {
    if (!payment.order_id || !["captured","refunded"].includes(payment.status)) return;
    const mapping = (await db.collection("_razorpayOrders").doc(D.id(payment.order_id)).get()).data();
    let id = mapping?.purchaseId;
    if (!id) id = (await client.fetchOrder(payment.order_id)).notes?.purchaseId;
    if (!/^p_[a-f0-9]{36}$/.test(id || "")) return; // Other businesses can use this merchant account.
    const purchase = (await readPurchase(id)).data();
    if (purchase && purchase.mode !== getConfig().mode) return;
    if (!purchase) {
      const erased = (await erasedRef(db,id).get()).data();
      if (erased?.mode === getConfig().mode && erased.paymentHash === D.hash(payment.id + ":" + (payment.amount_refunded || 0))) return;
    }
    const ledger = purchase?.paymentId ? (await entitlementRef(purchase.uid, purchase.mode).get()).data() : null;
    const kind = classify(payment, purchase, ledger);
    const issue = issueCollection().doc(D.id(payment.id));
    if (counts) {
      if (!payment.amount_refunded && !REVERSED.has(purchase?.status)) counts.captures++;
      if (kind) counts[kind]++;
      const fulfilledAt = Math.max(purchase?.paidAtMs || 0, purchase?.creditRepairAtMs || 0);
      if (kind === "delivered" && purchase.providerCapturedAtMs > 0 && fulfilledAt >= purchase.providerCapturedAtMs) {
        counts.timed++;
        if (fulfilledAt - purchase.providerCapturedAtMs <= 120000) counts.withinTwoMinutes++;
      }
    }
    if (!kind || kind === "delivered") {
      if ((await issue.get()).exists) await issue.delete();
      return;
    }
    await issue.set({ kind, purchaseId:id, paymentId:payment.id, orderId:payment.order_id,
      amountPaise:payment.amount, currency:payment.currency, providerCreatedAtMs:(payment.created_at || 0)*1000, observedAtMs:now() });
    audit("payment_fulfilment_review_required", {purchaseId:id, category:kind});
    if (!purchase || kind === "missingCredits" || kind === "unmatched") return;
    // A fresh inbox entry per day also repairs a lost/expired Eventarc delivery.
    const day = Math.floor(now()/DAY);
    const inbox = db.collection("_razorpayWebhookInbox").doc(D.hash(`backfill:${getConfig().mode}:${payment.id}:${payment.amount_refunded || 0}:${day}`));
    try {
      await inbox.create({mode:getConfig().mode, event:payment.amount_refunded ? "refund.processed" : "payment.captured",
        providerCreatedAt:0, paymentId:payment.id, status:"pending", receivedAtMs:now(), expiresAt:Timestamp.fromMillis(now()+90*DAY)});
    } catch (e) { if (e.code !== 6 && e.code !== "already-exists") throw e; }
  }
  async function sweep() {
    const state = stateRef(), time = now();
    const original = (await state.get()).data() || {};
    if (!original.cursor && original.nextScanAtMs > time) return;
    const end = Math.floor(time/1000) - 60;
    const cursor = original.cursor || { from: Math.max(0, Math.min(end, original.lastEnd || end) - 4*86400),
      to:end, skip:0, counts:emptyCounts() };
    const client = gateway(), counts = { ...cursor.counts };
    let skip = cursor.skip, phase = cursor.phase || "payments", done = false;
    // Refunds have their own creation dates. A refund today may belong to a much older purchase.
    for (let page = 0; page < 3 && !done; page++) {
      const fetchPage = phase === "payments" ? client.listPayments : client.listRefunds;
      const result = await fetchPage(cursor.from, cursor.to, skip);
      if (!Array.isArray(result?.items) || result.items.length > 100 || result.count !== result.items.length)
        D.fail("unavailable", "Incomplete reconciliation page.");
      for (let n = 0; n < result.items.length; n += 5) {
        await Promise.all(result.items.slice(n,n+5).map(async row => {
          if (phase === "payments") return inspect(row,client,counts);
          if (row.status !== "processed" || !row.payment_id) return;
          const payment = await client.fetchPayment(D.id(row.payment_id));
          if (payment?.id !== row.payment_id) D.fail("unavailable","Refund payment lookup is incomplete.");
          return inspect(payment,client,null);
        }));
      }
      skip += result.items.length;
      if (result.items.length < 100) {
        if (phase === "refunds") done = true;
        else { phase = "refunds"; skip = 0; }
      }
    }
    await db.runTransaction(async tx => {
      const latest = (await tx.get(state)).data() || {};
      if ((latest.revision || 0) !== (original.revision || 0)) return;
      tx.set(state, { revision:(latest.revision || 0)+1, ...(done ? {
        cursor:null, lastEnd:cursor.to, lastReport:{from:cursor.from,to:cursor.to,completedAtMs:now(),...counts},
        nextScanAtMs:now()+DAY } : { cursor:{...cursor,phase,skip,counts} }) }, {merge:true});
    });
  }
  async function issuesPage(cursor) {
    let q = issueCollection().orderBy("observedAtMs","desc");
    if (cursor) {
      D.input(cursor,["observedAtMs","paymentId"]);
      q = q.orderBy(require("firebase-admin/firestore").FieldPath.documentId(),"desc")
        .startAfter(D.integer(cursor.observedAtMs,1,Number.MAX_SAFE_INTEGER,"issue cursor"),D.id(cursor.paymentId));
    }
    const rows = await q.limit(26).get();
    const issues = rows.docs.slice(0,25).map(doc=>doc.data());
    const last = issues.at(-1);
    return {issues, nextIssues:rows.size > 25 ? {observedAtMs:last.observedAtMs,paymentId:last.paymentId} : null};
  }
  async function read() {
    const [state,page] = await Promise.all([stateRef().get(),issuesPage(null)]);
    return { report:state.data()?.lastReport || null, ...page };
  }
  return {sweep,read,issuesPage};
}
module.exports = { paymentReview, classify };
