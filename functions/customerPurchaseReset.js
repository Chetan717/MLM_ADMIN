"use strict";
const D = require("./paymentDomain");
const LIMIT = 100;
const erasedRef = (db, id) => db.collection("_paymentCheckoutLocks").doc("erased_" + id);
const terminal = new Set(["paid", "refunded", "partially_refunded", "disputed", "failed", "expired"]);

function customerPurchaseReset(db, now = Date.now) {
  return async (data, actorUid) => {
    D.input(data, ["action", "mobile", "preview", "confirmation"]);
    const { action, mobile } = data;
    if (!["previewCustomerReset", "deleteCustomerPurchases"].includes(action) || (typeof mobile !== "string" || !/^\d{10}$/.test(mobile)))
      D.fail("invalid-argument", "Enter a valid 10-digit customer mobile number.");
    const deleting = action === "deleteCustomerPurchases";
    if (deleting && (data.confirmation !== "DELETE " + mobile || !/^[a-f0-9]{64}$/.test(data.preview || "")))
      D.fail("failed-precondition", "Preview the selected customer and type the confirmation exactly.");
    return db.runTransaction(async tx => {
      const mobiles = [mobile, Number(mobile)];
      const users = await tx.get(db.collection("users").where("mobileNo", "in", mobiles).limit(2));
      if (users.size !== 1) D.fail("failed-precondition", "Exactly one registered customer must match.");
      const user = users.docs[0].data();
      const uid = D.id(user.uid || "mobile_" + mobile, "customer UID");
      const docs = new Map();
      const collect = async query => {
        const page = await tx.get(query.limit(LIMIT + 1));
        if (page.size > LIMIT) D.fail("resource-exhausted", "Too many records for one safe reset. Contact support.");
        for (const doc of page.docs) {
          const p = doc.data();
          if ((p.uid && p.uid !== uid) || (p.mobileNo != null && String(p.mobileNo) !== mobile))
            D.fail("failed-precondition", "Conflicting customer identity. Review account records first.");
          docs.set(doc.ref.path, doc);
        }
      };
      for (const name of ["paymentPurchases", "paymentEntitlements", "subscription", "paymentTestSubscriptions", "paymentVideoSubscriptions", "paymentlog"]) {
        const col = db.collection(name);
        await collect(col.where("mobileNo", "in", mobiles));
        await collect(col.where("uid", "==", uid));
      }
      const locks = db.collection("_paymentCheckoutLocks");
      await collect(locks.where("uid", "==", uid));
      // Closed snapshots from the earlier cleanup can still settle a late capture.
      const purchases = [...docs.values()].filter(doc => doc.ref.parent.id === "paymentPurchases" ||
        (doc.ref.parent.id === "_paymentCheckoutLocks" && doc.id.startsWith("closed_")));
      const ids = new Set();
      for (const doc of purchases) {
        const p = doc.data();
        if (!/^p_[a-f0-9]{36}$/.test(p.id || "") || !["test","live"].includes(p.mode) || !terminal.has(p.status) ||
            p.paymentConfirmationRequired || p.needsReview || p.nextReconcileAtMs && !p.paymentId ||
            (!p.paymentId && (p.confirmationPaymentId || (p.lastError !== "provider_rejected_order" && !(p.checkoutClosedAtMs > 0 && p.checkoutClosedAtMs < now() - 4*D.DAY_MS)))))
          D.fail("failed-precondition", "A payment is still open, uncertain or under review. Resolve it before deleting purchases.");
        if (ids.has(p.id)) D.fail("failed-precondition","Duplicate purchase records need review.");
        ids.add(p.id);
      }
      for (const doc of docs.values()) {
        if (doc.ref.parent.id === "paymentEntitlements" && doc.data().grants?.some(g => g.reservedVideoCredits > 0))
          D.fail("failed-precondition", "Finish or cancel video requests with reserved credits before reset.");
      }
      for (const mode of ["test", "live"]) {
        const appLedger = await tx.get(db.collection("paymentEntitlements").doc(D.hash(mode + ":" + uid + ":app:mlmlive")));
        if (appLedger.exists && !docs.has(appLedger.ref.path))
          D.fail("failed-precondition","Customer ledger identity needs review.");
        const draft = await tx.get(db.collection("videoService").doc(mode).collection("drafts").doc(D.hash(uid)));
        if (draft.exists) D.fail("failed-precondition","Discard the customer's video upload draft before reset.");
        const lock = await tx.get(locks.doc(D.hash(mode + ":" + uid + ":app:mlmlive")));
        if (lock.exists && !docs.has(lock.ref.path)) {
          if (lock.get("uid") !== uid) D.fail("failed-precondition","Checkout lock identity needs review.");
          docs.set(lock.ref.path,lock);
        }
      }
      if (docs.size + ids.size > 400) D.fail("resource-exhausted","Too many records for one atomic reset.");
      for (const id of ids) {
        for (const name of ["_razorpayOrders", "_razorpayPayments", "_razorpayFailedPayments", "paymentAudit"]) {
          const result = await tx.get(db.collection(name).where("purchaseId","==",id).limit(LIMIT+1));
          if (result.size > LIMIT) D.fail("resource-exhausted","Too many linked payment records.");
          for (const doc of result.docs) {
            if (doc.get("uid") && doc.get("uid") !== uid) D.fail("failed-precondition","Linked payment identity mismatch.");
            docs.set(doc.ref.path,doc);
            if (docs.size + ids.size > 400) D.fail("resource-exhausted","Too many linked records for one atomic reset.");
          }
        }
        for (const mode of ["test","live"]) {
          const result = await tx.get(db.collection("_paymentReview").doc(mode).collection("issues").where("purchaseId","==",id).limit(LIMIT+1));
          if (!result.empty) D.fail("failed-precondition","Resolve outstanding payment review issues before reset.");
        }
      }
      if (docs.size + ids.size > 400) D.fail("resource-exhausted","Too many records for one atomic reset.");
      const counts = {};
      for (const doc of docs.values()) counts[doc.ref.parent.id] = (counts[doc.ref.parent.id] || 0) + 1;
      const preview = D.hash(JSON.stringify([actorUid, mobile, uid, [...docs.values()].map(d=>[d.ref.path,d.updateTime.seconds,d.updateTime.nanoseconds]).sort()]));
      if (!deleting) return { name: String(user.name || ""), mobile, counts, total: docs.size, preview };
      if (preview !== data.preview || !docs.size) D.fail("failed-precondition","Records changed or there is nothing to delete. Preview again.");
      for (const id of ids) {
        const p = purchases.find(doc => doc.get("id") === id).data();
        // Retain only replay prevention metadata, not purchase, identity, price or invoice.
        tx.set(erasedRef(db,id), { erasedAtMs:now(), paymentHash:p.paymentId ? D.hash(p.paymentId + ":" + (p.refundedPaise || 0)) : "", mode:p.mode });
      }
      for (const doc of docs.values()) tx.delete(doc.ref);
      tx.create(db.collection("paymentAudit").doc(), { action:"customer_purchase_reset", actorUid, customerHash:D.hash(uid), atMs:now(), counts });
      return { deleted:docs.size, counts };
    });
  };
}
module.exports = { customerPurchaseReset, erasedRef };
