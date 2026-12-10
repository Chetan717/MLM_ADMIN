"use strict";
const D = require("./paymentDomain");
const { createRazorpayGateway } = require("./razorpayGateway");
const credentials = require("./paymentCredentials");
const { purchaseReader, updatePurchase, recoveryWindowMs: RECOVERY_WINDOW } = require("./paymentCleanup");
const { erasedRef } = require("./customerPurchaseReset");
const PURCHASES = "paymentPurchases";
const ENTITLEMENTS = "paymentEntitlements";
const ORDER_LIFE_MS = 30 * 60000;
const LIMITS = {
  catalog: [30, 200],
  quote: [20, 100],
  create: [8, 20],
  verify: [60, 200],
  status: [40, 200],
  savedStatus: [120, 600],
  history: [30, 100],
  entitlement: [120, 300],
  receipt: [30, 100],
};

function createPaymentService({
  db,
  FieldValue,
  Timestamp,
  getConfig,
  now = Date.now,
  gatewayFactory = createRazorpayGateway,
  audit = () => {},
}) {
  const ref = (collection, key) => db.collection(collection).doc(key);
  const readPurchase = purchaseReader(db);
  const entitlementRef = (uid, mode = getConfig().mode) =>
    ref(ENTITLEMENTS, D.hash(`${mode}:${uid}:app:mlmlive`));
  const legacyEntitlementRef = (uid, companyId, mode) =>
    ref(ENTITLEMENTS, D.hash(`${mode}:${uid}:${companyId}`));
  const subscriptions = (purchase) =>
    purchase.mode === "test" ? "paymentTestSubscriptions"
      : purchase.plan.serviceType === "video" ? "paymentVideoSubscriptions" : "subscription";
  const snapshotData = (snapshot) =>
    snapshot?.exists ? snapshot.data() : null;
  function actor(request) {
    if (
      !request.auth?.uid ||
      ![undefined, "", "app", "user"].includes(request.auth.token?.panel)
    )
      D.fail("unauthenticated", "Sign in to your MLMLIVE account.");
    const token = request.auth.token || {};
    const candidates = [
      token.phone_number,
      token.mobileNo,
      token.mobile,
      /^mobile_(\d{10})$/.exec(request.auth.uid)?.[1],
    ];
    const mobiles = candidates
      .filter((v) => v !== undefined && v !== null && v !== "")
      .map((v) => String(v).replace(/\D/g, ""))
      .map((v) => (v.length === 12 && v.startsWith("91") ? v.slice(2) : v));
    if (
      !mobiles.length ||
      mobiles.some((m) => !/^\d{10}$/.test(m) || m !== mobiles[0])
    )
      D.fail(
        "unauthenticated",
        "Verified mobile identity is required. Sign in again.",
      );
    if (token.auth_time && now() / 1000 - token.auth_time > 7 * 86400)
      D.fail("unauthenticated", "Please sign in again.");
    return { uid: D.id(request.auth.uid, "user ID"), mobileNo: mobiles[0] };
  }
  function gateway() {
    const config = getConfig();
    const result = gatewayFactory(config);
    if (!config.keyId.startsWith(`rzp_${config.mode}_`))
      D.fail(
        "failed-precondition",
        "Payment mode and gateway key do not match.",
      );
    return result;
  }
  function guardConfig() {
    if (getConfig().enabled !== true)
      D.fail("failed-precondition", "Payments are temporarily unavailable.");
  }
  const review = require("./paymentReview").paymentReview({ db, getConfig, gateway, now, audit, entitlementRef, Timestamp });
  async function rate(request, action) {
    const owner = actor(request);
    const time = now();
    const mode = getConfig().mode;
    // Keep the original per-account document, including existing failure holds.
    const buckets = [{
      ref: ref("_paymentLimits", D.hash(`${mode}:${owner.uid}:${action}`)),
      limits: LIMITS[action],
    }];
    const ip = request.rawRequest?.ip;
    if (action === "create" && ip) {
      // A venue may have hundreds of verified customers behind one public IP.
      // Spread its ceiling and write contention across 32 server-selected buckets.
      const shard = parseInt(D.hash(owner.uid).slice(0, 2), 16) % 32;
      buckets.push({
        ref: ref("_paymentLimits", D.hash(`${mode}:network:${ip}:create:${shard}`)),
        limits: [64, 256],
      });
    }
    const hourMs = 3600000;
    const hourKey = Math.floor(time / hourMs);
    const dayKey = Math.floor(time / D.DAY_MS);
    await db.runTransaction(async (tx) => {
      const snapshots = await Promise.all(buckets.map(bucket => tx.get(bucket.ref)));
      let retryAtMs = 0;
      const rows = snapshots.map((snapshot, index) => {
        const old = snapshotData(snapshot) || {};
        const hour = old.hourKey === hourKey ? old.hour || 0 : 0;
        const day = old.dayKey === dayKey ? old.day || 0 : 0;
        const [hourLimit, dayLimit] = buckets[index].limits;
        if (hour >= hourLimit) retryAtMs = Math.max(retryAtMs, (hourKey + 1) * hourMs);
        if (day >= dayLimit) retryAtMs = Math.max(retryAtMs, (dayKey + 1) * D.DAY_MS);
        if (old.blockedUntilMs > time) retryAtMs = Math.max(retryAtMs, old.blockedUntilMs);
        return {
          hourKey, dayKey, hour: hour + 1, day: day + 1,
          expiresAt: Timestamp.fromMillis(time + 3 * D.DAY_MS),
        };
      });
      if (retryAtMs > time) {
        const error = new D.PaymentError("resource-exhausted", "Too many requests. Please try again later.");
        error.details = { retryAtMs, retryAfterSeconds: Math.ceil((retryAtMs - time) / 1000) };
        throw error;
      }
      rows.forEach((row, index) => tx.set(buckets[index].ref, row, { merge: true }));
    });
    return owner;
  }
  async function context(owner, reader, withCatalog = true) {
    const [users, catalogSnapshot] = await Promise.all([
      reader.get(db.collection("users").where("mobileNo", "in", [owner.mobileNo, Number(owner.mobileNo)]).limit(2)),
      withCatalog ? reader.get(ref("appPlans", "main")) : Promise.resolve(null),
    ]);
    if (users.size !== 1) D.fail("failed-precondition", "Account needs verification. Contact support.");
    const user = users.docs[0].data();
    if (user.active === false || user.Active === false || user.blocked === true || user.deleted === true)
      D.fail("permission-denied", "Account is not available for payment.");
    if (user.uid && user.uid !== owner.uid) D.fail("permission-denied", "Account identity mismatch.");
    return { ...owner, userRef: users.docs[0].ref, user, catalog: snapshotData(catalogSnapshot), scope: "app", appId: "mlmlive" };
  }
  // First use imports only already-paid grants of this UID and this payment
  // mode. Existing balances/dates/revocations are copied from their ledger;
  // company plan prices are never used as an app catalog or as new benefits.
  async function loadAppEntitlement(tx, owner, snapshot, mode) {
    if (snapshot?.exists && snapshot.data().scope === "app") return snapshot.data();
    const paid = await tx.get(db.collection(PURCHASES).where("mode", "==", mode)
      .where("uid", "==", owner.uid).where("status", "==", "paid").limit(101));
    if (paid.size > 100) D.fail("resource-exhausted", "Existing paid history needs support-assisted entitlement migration.");
    const legacy = paid.docs.map((d) => d.data()).filter((p) => p.scope !== "app" && p.companyId && p.paymentId);
    const allowed = new Set(legacy.map((p) => p.id));
    const companyIds = [...new Set(legacy.map((p) => p.companyId))];
    const oldLedgers = await Promise.all(companyIds.map((id) => tx.get(legacyEntitlementRef(owner.uid, id, mode))));
    const seen = new Set();
    const grants = oldLedgers.flatMap((doc) => doc.exists ? doc.data().grants || [] : []).filter((g) => {
      const key = `${g.purchaseId}:${g.serviceType || "poster"}`;
      if (!allowed.has(g.purchaseId) || seen.has(key)) return false;
      seen.add(key); return true;
    });
    return D.entitlementSummary({ uid: owner.uid, mobileNo: owner.mobileNo, scope: "app", appId: "mlmlive", mode,
      legacyMigratedAtMs: now(), grants }, now());
  }
  async function readAppEntitlement(owner) {
    return db.runTransaction(async (tx) => {
      const target = entitlementRef(owner.uid);
      const snapshot = await tx.get(target);
      const result = await loadAppEntitlement(tx, owner, snapshot, getConfig().mode);
      if (!snapshot.exists || snapshot.data().scope !== "app") tx.set(target, result);
      return D.entitlementSummary(result, now());
    });
  }
  // Query.get and Transaction.get expose different APIs; normalize read access.
  const directReader = { get: (object) => object.get() };
  async function commissionMembers(coupon, reader) {
    const members = [];
    let memberId = coupon.assigned_user?.id;
    while (memberId) {
      D.id(memberId, "marketing member");
      if (members.length >= 16 || members.some((m) => m.id === memberId))
        D.fail("failed-precondition", "Invalid marketing hierarchy.");
      const member = await reader.get(ref("mteam", memberId));
      if (!member.exists || member.data().active !== true)
        D.fail("failed-precondition", "Coupon is unavailable.");
      members.push({ ...member.data(), id: member.id });
      memberId = member.data().parentMteamId || "";
    }
    if (
      members[0]?.assign_coupon_id &&
      members[0].assign_coupon_id !== coupon.id
    )
      D.fail(
        "failed-precondition",
        "Coupon assignment changed. Refresh checkout.",
      );
    if (
      members.length > 1 &&
      D.bps(coupon.marketing_member_percentage) >
        D.bps(members[1].commissionPercentage ?? 0)
    )
      D.fail(
        "failed-precondition",
        "Coupon percentage exceeds its parent limit.",
      );
    return members;
  }
  async function priceContext(owner, data, reader = directReader) {
    const ctx = await context(owner, reader);
    const plan = D.appPlans(ctx.catalog).find(
      (p) => p.planId === data.planId,
    );
    if (!plan || !plan.Launch)
      D.fail("failed-precondition", "Plan is unavailable. Refresh plans.");
    if (!D.planHasBenefits(plan))
      D.fail("failed-precondition", "Plan benefits are not configured. Contact support.");
    // Resolve the account's assignment again inside the reservation transaction.
    // The browser only echoes the coupon shown in the confirmed quote.
    D.couponCode(data.couponCode || "");
    const assigned = String(ctx.user.mteamCouponCode || "").trim().toUpperCase();
    let code = /^[A-Z0-9]{6}$/.test(assigned) ? assigned : "";
    let coupon = null, price, commissions = [], couponNotice = "";
    if (code) {
      const snap = await reader.get(db.collection("couponcode").where("code", "==", code).limit(2));
      const candidate = snap.size === 1 ? snap.docs[0] : null;
      const value = candidate?.data();
      if (value?.active === true && (!Array.isArray(value.planIds) || value.planIds.includes(plan.planId)) &&
          (!ctx.user.referredByMteam || value.assigned_user?.id === ctx.user.referredByMteam)) {
        coupon = { ...value, id: candidate.id };
      } else code = "";
    }
    if (assigned && !coupon) couponNotice = "Your assigned coupon is unavailable for this plan. Review the price below before paying.";
    if (coupon) {
      try {
        const members = await commissionMembers(coupon, reader);
        price = D.calculatePrice(plan, coupon);
        commissions = D.calculateCommissions(price.taxablePaise, coupon, members);
      } catch (error) {
        if (!(error instanceof D.PaymentError) || !["invalid-argument","failed-precondition"].includes(error.code)) throw error;
        coupon = null;
        price = undefined;
        code = "";
        couponNotice = "Your assigned coupon needs review. The price below includes no coupon discount.";
      }
    }
    if (!price) price = D.calculatePrice(plan);
    const quoteId = D.hash(
      JSON.stringify({
        mode: getConfig().mode,
        uid: owner.uid,
        scope: "app",
        appId: "mlmlive",
        plan,
        price,
        code,
        commissions,
      }),
    );
    return {
      ...ctx,
      plan,
      price,
      commissions,
      couponCode: code,
      couponNotice,
      couponId: coupon?.id || "",
      quoteId,
    };
  }
  function publicQuote(ctx) {
    return {
      mode: getConfig().mode,
      quoteId: ctx.quoteId,
      scope: "app",
      appId: "mlmlive",
      appName: "MLM LIVE",
      plan: ctx.plan,
      price: ctx.price,
      couponCode: ctx.couponCode,
      couponNotice: ctx.couponNotice,
      currency: "INR",
    };
  }
  async function catalog(request) {
    D.input(request.data || {}, []);
    const owner = await rate(request, "catalog");
    const [ctx, entitlement, lock] = await Promise.all([context(owner, directReader), readAppEntitlement(owner),
      ref("_paymentCheckoutLocks", D.hash(`${getConfig().mode}:${owner.uid}:app:mlmlive`)).get()]);
    let pendingCheckout = null, latestCheckout = null;
    if (lock.data()?.purchaseId) {
      const pending = snapshotData(await readPurchase(lock.data().purchaseId));
      if (pending?.uid === owner.uid && pending.mode === getConfig().mode) {
        latestCheckout = checkout(pending);
        if (["created", "pending", "creating", "creation_unknown"].includes(pending.status)) pendingCheckout = latestCheckout;
      }
    } else {
      // Legacy checkouts without a lock: bounded lookup, no history scan.
      const rows = await db.collection(PURCHASES).where("mode", "==", getConfig().mode).where("uid", "==", owner.uid)
        .where("status", "in", ["created", "pending", "creating", "creation_unknown"]).limit(1).get();
      if (rows.size) pendingCheckout = checkout(rows.docs[0].data());
    }
    const eligibility = D.purchaseEligibility(entitlement, now());
    const activePlans = {};
    const missingArtwork = [...new Set((entitlement.grants || []).filter(g => !g.revoked && g.expiresAtMs > now() && !g.planImageUrl && g.purchaseId).map(g => g.purchaseId))].slice(0, 4);
    await Promise.all(missingArtwork.map(async id => {
      const p = snapshotData(await ref(PURCHASES, D.id(id)).get());
      if (p?.uid === owner.uid && p.mode === getConfig().mode && p.plan?.image_url) activePlans[id] = { PlanName: p.plan.PlanName, serviceType: p.plan.serviceType || "poster", image_url: p.plan.image_url };
    }));
    return { mode: getConfig().mode, scope: "app", appId: "mlmlive", appName: "MLM LIVE",
      version: Number(ctx.catalog?.version || 0),
      plans: D.appPlans(ctx.catalog).filter((p) => p.Launch && D.planHasBenefits(p) && eligibility[p.serviceType || "poster"]),
      entitlement, eligibility, pendingCheckout, latestCheckout, activePlans, serverTimeMs: now(),
      suggestedCoupon: /^[A-Z0-9]{6}$/.test(ctx.user.mteamCouponCode || "") ? ctx.user.mteamCouponCode : "" };
  }
  async function quote(request) {
    D.input(request.data, ["planId", "couponCode"]);
    const owner = await rate(request, "quote");
    D.id(request.data.planId, "plan ID");
    const [ctx, entitlement] = await Promise.all([priceContext(owner, request.data), readAppEntitlement(owner)]);
    D.assertPlanAvailable(entitlement, ctx.plan, now());
    return publicQuote(ctx);
  }
  function checkout(purchase) {
    return {
      purchaseId: purchase.id,
      orderId: purchase.orderId || "",
      keyId: purchase.keyId,
      status: purchase.status,
      scope: purchase.scope || "company",
      appId: purchase.appId || "",
      appName: "MLM LIVE",
      companyId: purchase.companyId || "",
      companyName: purchase.scope === "app" ? "MLM LIVE" : purchase.companyName,
      plan: purchase.plan,
      price: purchase.price,
      quoteId: purchase.quoteId || "",
      couponCode: purchase.couponCode || "",
      mode: purchase.mode,
      expiresAtMs: purchase.expiresAtMs,
      receipt: purchase.id,
      subscriptionId: purchase.subscriptionId || "",
      serviceGrants: purchase.serviceGrants || [],
      startsAtMs: purchase.startsAtMs || 0,
      subscriptionExpiresAtMs: purchase.subscriptionExpiresAtMs || 0,
      paymentId: purchase.paymentId || "",
      paidAtMs: purchase.paidAtMs || 0,
      paymentMethod: purchase.paymentMethod || "",
    };
  }
  async function create(request) {
    guardConfig();
    D.input(request.data, [
      "planId",
      "couponCode",
      "quoteId",
      "requestId",
    ]);
    D.id(request.data.planId, "plan ID");
    D.id(request.data.requestId, "request ID");
    if (!/^[a-f0-9]{64}$/.test(request.data.quoteId || ""))
      D.fail("invalid-argument", "Confirm the current quote first.");
    const owner = await rate(request, "create");
    const client = gateway(),
      time = now();
    const purchaseId = `p_${D.hash(`${getConfig().mode}:${owner.uid}:${request.data.requestId}`).slice(0, 36)}`;
    const purchaseRef = ref(PURCHASES, purchaseId);
    const lockRef = ref(
      "_paymentCheckoutLocks",
      D.hash(`${getConfig().mode}:${owner.uid}:app:mlmlive`),
    );
    let selected;
    try {
      selected = await db.runTransaction(async (tx) => {
        const [existing, lock] = await Promise.all([
          tx.get(purchaseRef),
          tx.get(lockRef),
        ]);
        const same = snapshotData(await readPurchase(purchaseId, tx, existing));
        if (same) {
          if (
            same.uid !== owner.uid ||
            same.quoteId !== request.data.quoteId || same.plan.planId !== request.data.planId
          )
            D.fail(
              "permission-denied",
              "Request ID was already used for a different purchase.",
            );
          return { purchase: same, isNew: false };
        }
        if ((await tx.get(erasedRef(db, purchaseId))).exists)
          D.fail("failed-precondition", "This checkout was deleted. Start a new checkout.");
        let previousId = lock.data()?.purchaseId;
        if (!lock.exists) {
          const older = await tx.get(db.collection(PURCHASES).where("mode", "==", getConfig().mode)
            .where("uid", "==", owner.uid).where("status", "in", ["created", "pending", "creating", "creation_unknown"]).limit(101));
          if (older.size > 100) D.fail("resource-exhausted", "Check your pending payment history before starting a new checkout.");
          previousId = older.docs.map((d) => d.data())[0]?.id;
        }
        const previous = previousId
          ? snapshotData(await tx.get(ref(PURCHASES, previousId)))
          : null;
        if (
          previous &&
          ![
            "paid",
            "refunded",
            "partially_refunded",
            "disputed",
            "failed",
          ].includes(previous.status) &&
          ["created", "pending", "creating", "creation_unknown"].includes(previous.status)
        ) {
          const error = new D.PaymentError("failed-precondition", "Your earlier checkout is being confirmed automatically.");
          error.details = { checkoutNotCreated: true, pendingCheckout: checkout(previous) };
          throw error;
        }
        const ctx = await priceContext(owner, request.data, tx); // Fresh reads and version checks inside the reservation transaction.
        const entRef = entitlementRef(owner.uid);
        const entSnapshot = await tx.get(entRef);
        const entitlement = await loadAppEntitlement(tx, owner, entSnapshot, getConfig().mode);
        D.assertPlanAvailable(entitlement, ctx.plan, time);
        // Fail before a payable provider order if the ledger/date cannot accept
        // the promised grant. Final capture still rechecks inside settlement.
        D.nextEntitlement(entitlement, { ...owner, id: purchaseId, scope: "app",
          mode: getConfig().mode, plan: ctx.plan, price: ctx.price }, time);
        if (ctx.quoteId !== request.data.quoteId || ctx.couponCode !== D.couponCode(request.data.couponCode || ""))
          D.fail(
            "failed-precondition",
            "Plan or discount changed. Review the updated total before paying.",
          );
        const purchase = {
          id: purchaseId,
          uid: owner.uid,
          mobileNo: owner.mobileNo,
          userName: String(ctx.user.name || "").slice(0, 100),
          scope: "app",
          appId: "mlmlive",
          companyId: "",
          companyName: "MLM LIVE",
          plan: ctx.plan,
          price: ctx.price,
          commissions: ctx.commissions,
          couponCode: ctx.couponCode,
          couponId: ctx.couponId,
          quoteId: ctx.quoteId,
          keyId: client.keyId,
          mode: getConfig().mode,
          status: "creating",
          orderId: "",
          paymentId: "",
          createdAtMs: time,
          updatedAtMs: time,
          expiresAtMs: time + ORDER_LIFE_MS,
          nextReconcileAtMs: time + 15 * 60000,
          refundedPaise: 0,
          failureCount: 0,
          reconcileCount: 0,
        };
        tx.create(purchaseRef, purchase);
        // Reading/writing this same ledger serializes order reservation with a
        // simultaneous payment activation or trusted credit update.
        if (!entSnapshot.exists || entSnapshot.data().scope !== "app") tx.set(entRef, entitlement);
        tx.set(lockRef, { purchaseId, uid: owner.uid, createdAtMs: time });
        return { purchase, isNew: true };
      });
    } catch (error) {
      // Validation failed before reservation or provider POST.
      if (error instanceof D.PaymentError && ["failed-precondition", "invalid-argument", "permission-denied", "resource-exhausted"].includes(error.code))
        error.details = { ...error.details, checkoutNotCreated: true };
      throw error;
    }
    if (!selected.isNew) {
      // A response may be lost after reserving or creating the provider order.
      // Return its identity so the client can reconcile the same purchase.
      if (!selected.purchase.orderId && selected.purchase.keyId === client.keyId)
        return checkout(selected.purchase);
      if (!credentials.permittedKey(getConfig(), selected.purchase))
        D.fail(
          "failed-precondition",
          "Checkout is no longer available. Check payment history.",
        );
      // Recover a lost create response even after the checkout lifetime.
      // Reconcile against the provider instead of reopening an expired order
      // or returning an error that strands the browser's recovery record.
      if (selected.purchase.expiresAtMs <= time && selected.purchase.status !== "paid")
        return reconcile(selected.purchase, { closeUnpaid: true });
      return checkout(selected.purchase);
    }
    const purchase = selected.purchase;
    try {
      const order = await client.createOrder(purchase); // External POST is NEVER inside a retried Firestore transaction.
      D.id(order.id, "provider order");
      if (
        !order.id.startsWith("order_") ||
        order.amount !== purchase.price.totalPaise ||
        order.currency !== "INR" ||
        order.receipt !== purchase.id
      )
        D.fail("permission-denied", "Unexpected payment provider response.");
      await attachOrder(purchase.id, order);
      return checkout({ ...purchase, orderId: order.id, status: "created" });
    } catch (error) {
      // A timeout may mean Razorpay accepted the order. Never issue another POST.
      await db.runTransaction(async (tx) => {
        const current = snapshotData(await tx.get(purchaseRef));
        if (current && current.status === "creating")
          tx.update(purchaseRef, {
            status: error.definiteFailure ? "failed" : "creation_unknown",
            updatedAtMs: now(),
            lastError: error.definiteFailure
              ? "provider_rejected_order"
              : "provider_confirmation_pending",
            ...(error.definiteFailure
              ? { nextReconcileAtMs: FieldValue.delete() }
              : {}),
          });
      });
      if (error.definiteFailure) error.details = { ...error.details, checkoutNotCreated: true };
      if (error.code === "unavailable")
        return checkout({ ...purchase, status: "creation_unknown" });
      throw error;
    }
  }
  async function attachOrder(purchaseId, order) {
    return db.runTransaction(async (tx) => {
      const purchaseRef = ref(PURCHASES, purchaseId),
        mapRef = ref("_razorpayOrders", order.id);
      const [purchaseSnap, map] = await Promise.all([
        tx.get(purchaseRef),
        tx.get(mapRef),
      ]);
      const stored = await readPurchase(purchaseId, tx, purchaseSnap);
      const purchase = snapshotData(stored);
      if (
        !purchase || !credentials.permittedKey(getConfig(), purchase) ||
        purchase.price.totalPaise !== order.amount ||
        order.currency !== "INR" ||
        order.receipt !== purchase.id ||
        order.notes?.purchaseId !== purchase.id ||
        order.notes?.ownerHash !== D.hash(purchase.uid) ||
        (purchase.orderId && purchase.orderId !== order.id) ||
        (map.exists && map.data().purchaseId !== purchase.id)
      )
        D.fail("permission-denied", "Provider order binding failed.");
      tx.set(mapRef, { purchaseId, uid: purchase.uid });
      if (!purchase.orderId)
        updatePurchase(tx, purchaseRef, stored, {
          orderId: order.id,
          status: "created",
          updatedAtMs: now(),
          ...(!purchaseSnap.exists ? { nextReconcileAtMs: now() + 60000 } : {}),
        });
      return { ...purchase, orderId: order.id };
    });
  }
  async function owned(owner, purchaseId) {
    const purchase = snapshotData(
      await readPurchase(D.id(purchaseId, "purchase ID")),
    );
    if (!purchase || purchase.uid !== owner.uid || purchase.mode !== getConfig().mode)
      D.fail("not-found", "Purchase was not found.");
    return purchase;
  }
  function statRefs(purchase) {
    const date = new Date(purchase.createdAtMs + 330 * 60000)
      .toISOString()
      .slice(0, 10);
    if (purchase.scope === "app") return [
      ref("paymentStats", `${purchase.mode}_global`),
      ref("paymentStats", `${purchase.mode}_app_mlmlive`),
      ref("paymentDaily", `${purchase.mode}_${date}_app_mlmlive`),
    ];
    return [
      ref("paymentStats", `${purchase.mode}_global`),
      ref(
        "paymentStats",
        `${purchase.mode}_company_${D.hash(purchase.companyId).slice(0, 32)}`,
      ),
      ref(
        "paymentDaily",
        `${purchase.mode}_${date}_${D.hash(purchase.companyId).slice(0, 20)}`,
      ),
    ];
  }
  function auditRow(tx, purchase, action, extra = {}) {
    tx.create(db.collection("paymentAudit").doc(), {
      purchaseId: purchase.id,
      uid: purchase.uid,
      action,
      atMs: now(),
      ...extra,
    });
  }
  async function settle(purchaseId, payment, order) {
    const purchaseRef = ref(PURCHASES, purchaseId),
      time = now();
    return db.runTransaction(async (tx) => {
      const stored = await readPurchase(purchaseId, tx);
      const purchase = snapshotData(stored);
      if (!purchase) D.fail("not-found", "Purchase was not found.");
      if (!credentials.permittedKey(getConfig(), purchase))
        D.fail(
          "failed-precondition",
          "Payment key changed. Ask Admin to reconcile with the original key.",
        );
      const captured = D.validateProviderPayment(
        { ...purchase, candidatePaymentId: payment.id }, payment, order);
      // A concurrent webhook may have already settled this exact payment.
      // Stale provider reads must not downgrade a committed purchase.
      if (purchase.paymentId) {
        if (purchase.paymentId !== payment.id)
          D.fail("permission-denied", "Purchase already has another payment.");
        return checkout(purchase);
      }
      if (!captured) return { ...checkout(purchase), status: "pending" };
      const paymentRef = ref("_razorpayPayments", payment.id),
        entRef = entitlementRef(purchase.uid, purchase.mode);
      const [paymentOwner, ent] = await Promise.all([
        tx.get(paymentRef),
        tx.get(entRef),
      ]);
      if (paymentOwner.exists && paymentOwner.data().purchaseId !== purchase.id)
        D.fail("permission-denied", "Payment was already used.");
      // Never grant benefits for payments already refunded before a delayed webhook.
      const refundedPaise = D.integer(
        payment.amount_refunded || 0,
        0,
        purchase.price.totalPaise,
        "refunded amount",
      );
      const previousEntitlement = await loadAppEntitlement(tx, purchase, ent, purchase.mode);
      const entitlement = D.nextEntitlement(previousEntitlement, { ...purchase, scope: "app" }, time);
      const grant = entitlement.grants.find(
        (g) => g.purchaseId === purchase.id,
      );
      const serviceGrants = entitlement.grants.filter((g) => g.purchaseId === purchase.id);
      if (refundedPaise > 0) serviceGrants.forEach((g) => { g.revoked = true; });
      const summary = D.entitlementSummary(entitlement, time);
      const status =
        refundedPaise === purchase.price.totalPaise
          ? "refunded"
          : refundedPaise
            ? "partially_refunded"
            : "paid";
      const subscriptionId = `rzp_${purchase.id}`;
      tx.create(ref(subscriptions(purchase), subscriptionId), {
        uid: purchase.uid,
        mobileNo: purchase.mobileNo,
        UserName: purchase.userName,
        companyId: purchase.companyId || "",
        company: purchase.scope === "app" ? "MLM LIVE" : purchase.companyName,
        scope: "app",
        appId: "mlmlive",
        plan: purchase.plan.PlanName,
        planId: purchase.plan.planId,
        planType: purchase.plan.Type,
        duration: purchase.plan.Day_value,
        download: purchase.plan.downloads,
        unlimitedDownloads: purchase.plan.unlimitedDownloads,
        serviceType: purchase.plan.serviceType || "poster",
        serviceGrants,
        startdate: new Date(grant.startsAtMs).toISOString(),
        expirydate: new Date(grant.expiresAtMs).toISOString(),
        Active: !refundedPaise,
        Expire: Boolean(refundedPaise),
        payment: refundedPaise ? "Refunded" : "Success",
        PaymentAmount: purchase.price.totalPaise / 100,
        baseAmount: purchase.price.basePaise / 100,
        discountAmount: purchase.price.discountPaise / 100,
        discountPercent: purchase.price.discountBps / 100,
        gstAmount: purchase.price.gstPaise / 100,
        gstPercent: (purchase.price.gstBps ?? (purchase.price.gstPaise > 0 ? 1800 : 0)) / 100,
        taxableAmount: purchase.price.taxablePaise / 100,
        amountPaise: purchase.price.totalPaise,
        refundedPaise,
        price: purchase.price,
        couponApplied: purchase.couponCode,
        couponId: purchase.couponId,
        commissions: purchase.commissions,
        OrderId: purchase.orderId,
        UTRID: payment.id,
        purchaseId: purchase.id,
        mode: purchase.mode,
        source: "razorpay_server_v1",
        PurchaseAt: Timestamp.fromMillis(time),
      });
      tx.set(entRef, summary);
      tx.create(paymentRef, {
        purchaseId,
        uid: purchase.uid,
        orderId: purchase.orderId,
      });
      updatePurchase(tx, purchaseRef, stored, {
        status,
        paymentConfirmationRequired: false,
        paymentId: payment.id,
        subscriptionId,
        paidAtMs: time,
        paymentMethod: typeof payment.method === "string" ? payment.method.slice(0, 40) : "",
        updatedAtMs: time,
        refundedPaise,
        startsAtMs: grant.startsAtMs,
        subscriptionExpiresAtMs: grant.expiresAtMs,
        serviceGrants,
        // Refunds/late captures use signed events and the independent capture/refund sweep.
        nextReconcileAtMs: null,
        ...(purchase.checkoutClosedAtMs ? { lateCaptureAfterClose: true, needsReview: true } : {}),
      });
      const marketingPaise = purchase.commissions.reduce(
        (sum, row) => sum + row.amountPaise,
        0,
      );
      const reverseAmount = (amount) =>
        Math.floor(
          (amount * refundedPaise + Math.floor(purchase.price.totalPaise / 2)) /
            purchase.price.totalPaise,
        );
      const marketingReversedPaise = purchase.commissions.reduce(
        (sum, row) => sum + reverseAmount(row.amountPaise),
        0,
      );
      for (const r of statRefs(purchase))
        tx.set(
          r,
          {
            mode: purchase.mode,
            companyId:
              r.id === `${purchase.mode}_global` ? "all" : purchase.companyId,
            capturedPaise: FieldValue.increment(purchase.price.totalPaise),
            refundedPaise: FieldValue.increment(refundedPaise),
            netReceivedPaise: FieldValue.increment(
              purchase.price.totalPaise - refundedPaise,
            ),
            basePaise: FieldValue.increment(purchase.price.basePaise),
            discountPaise: FieldValue.increment(purchase.price.discountPaise),
            gstPaise: FieldValue.increment(purchase.price.gstPaise),
            gstRefundedPaise: FieldValue.increment(
              reverseAmount(purchase.price.gstPaise),
            ),
            taxableRefundedPaise: FieldValue.increment(
              refundedPaise - reverseAmount(purchase.price.gstPaise),
            ),
            marketingPaise: FieldValue.increment(marketingPaise),
            marketingReversedPaise: FieldValue.increment(
              marketingReversedPaise,
            ),
            marketingPayablePaise: FieldValue.increment(
              marketingPaise - marketingReversedPaise,
            ),
            paidOrders: FieldValue.increment(1),
            updatedAtMs: time,
          },
          { merge: true },
        );
      purchase.commissions.forEach((row) =>
        tx.create(ref("paymentCommissions", `${purchase.id}_${row.memberId}`), {
          ...row,
          purchaseId,
          companyId: purchase.companyId,
          reversedPaise: refundedPaise
            ? Math.floor(
                (row.amountPaise * refundedPaise +
                  Math.floor(purchase.price.totalPaise / 2)) /
                  purchase.price.totalPaise,
              )
            : 0,
          status: refundedPaise ? "reversed_or_partial" : "earned",
          atMs: time,
        }),
      );
      auditRow(tx, purchase, "payment_captured", {
        paymentId: payment.id,
        startsAtMs: grant.startsAtMs,
        subscriptionExpiresAtMs: grant.expiresAtMs,
        serviceGrants,
        totalPaise: purchase.price.totalPaise,
        refundedPaise,
        ...(purchase.checkoutClosedAtMs ? { lateCaptureAfterClose: true } : {}),
      });
      return checkout({
        ...purchase,
        status,
        paidAtMs: time,
        paymentMethod: typeof payment.method === "string" ? payment.method.slice(0, 40) : "",
        subscriptionId,
        paymentId: payment.id,
        startsAtMs: grant.startsAtMs,
        subscriptionExpiresAtMs: grant.expiresAtMs,
        serviceGrants,
      });
    });
  }
  async function verify(request) {
    D.input(request.data, [
      "purchaseId",
      "razorpay_order_id",
      "razorpay_payment_id",
      "razorpay_signature",
    ]);
    const owner = await rate(request, "verify"),
      purchase = await owned(owner, request.data.purchaseId);
    D.id(request.data.razorpay_payment_id, "payment ID");
    if (
      purchase.orderId !== request.data.razorpay_order_id ||
      !D.signatureValid(
        credentials.signingKey(getConfig(), purchase, now()),
        `${purchase.orderId}|${request.data.razorpay_payment_id}`,
        request.data.razorpay_signature,
      )
    )
      D.fail("permission-denied", "Payment signature verification failed.");
    const client = gateway();

    // Store the signed callback's payment ID before querying the provider.
    // This is recovery evidence only, never payment authority. A lost response
    // or lagging order-payments list can now be recovered by exact payment ID.
    await db.runTransaction(async tx => {
      const purchaseRef = ref(PURCHASES, purchase.id);
      const stored = await readPurchase(purchase.id, tx);
      const current = snapshotData(stored);
      if (!current || current.uid !== owner.uid || current.mode !== purchase.mode || current.orderId !== purchase.orderId)
        D.fail("permission-denied", "Purchase changed during verification.");
      if (!current.paymentId) updatePurchase(tx, purchaseRef, stored, {
        confirmationPaymentId: request.data.razorpay_payment_id,
        status: "pending", paymentConfirmationRequired: true, updatedAtMs: now(),
        nextReconcileAtMs: now() + 60 * 1000,
      });
    });
    const [payment, order] = await Promise.all([
      client.fetchPayment(request.data.razorpay_payment_id),
      client.fetchOrder(purchase.orderId),
    ]);
    if (payment?.id !== request.data.razorpay_payment_id)
      D.fail("permission-denied", "Provider payment ID mismatch.");
    const checked =
      payment.status === "refunded"
        ? { ...payment, status: "captured", captured: true }
        : payment;
    const result = await settle(purchase.id, checked, order);
    if (result.status === "pending") audit("payment_capture_waiting", { purchaseId: purchase.id, paymentStatus: payment.status, orderStatus: order.status });
    if (payment.amount_refunded && result.status !== "pending") {
      await applyReversal(purchase.id, payment, false);
      return checkout((await ref(PURCHASES, purchase.id).get()).data());
    }
    return result;
  }
  async function ordersForReceipt(client, receipt) {
    const page = await client.findOrdersByReceipt(receipt);
    if (!Array.isArray(page?.items) || page.items.length >= 100 ||
        page.count !== page.items.length ||
        page.items.some(order => !order?.id || order.receipt !== receipt))
      D.fail("unavailable", "Order lookup is incomplete. Confirmation is still in progress.");
    return page.items;
  }

  async function recordMissingOrder(purchase) {
    const time = now();
    if (purchase.status === "failed") return checkout(purchase);
    if (time - purchase.createdAtMs < 60000) return { ...checkout(purchase), status: "creation_unknown" };
    const target = ref(PURCHASES, purchase.id);
    return db.runTransaction(async tx => {
      const current = snapshotData(await tx.get(target));
      if (!current || current.orderId || current.paymentId || !["creating", "creation_unknown"].includes(current.status))
        return checkout(current || purchase);
      if (current.firstMissingOrderAtMs && time - current.firstMissingOrderAtMs >= 5 * 60000 &&
          time - current.createdAtMs >= 15 * 60000) {
        const update = { status: "failed", checkoutClosedAtMs: time, lastError: "no_provider_order_found",
          needsReview: false, updatedAtMs: time, nextReconcileAtMs: null };
        tx.update(target, update);
        auditRow(tx, current, "uncreated_checkout_auto_closed");
        return checkout({ ...current, ...update });
      }
      if (!current.firstMissingOrderAtMs) tx.update(target, { firstMissingOrderAtMs: time, status: "creation_unknown",
        needsReview: true, nextReconcileAtMs: Math.max(time + 5 * 60000, current.createdAtMs + 15 * 60000) });
      return { ...checkout(current), status: "creation_unknown" };
    });
  }
  async function reconcile(purchase, { closeUnpaid = false } = {}) {
    const client = gateway();
    if (!credentials.permittedKey(getConfig(), purchase))
      D.fail(
        "failed-precondition",
        "Original payment key is required for reconciliation.",
      );
    if (!purchase.orderId) {
      if (purchase.status === "failed" && !purchase.checkoutClosedAtMs) return checkout(purchase);
      const matches = await ordersForReceipt(client, purchase.id);
      if (matches.length > 1)
        D.fail(
          "failed-precondition",
          "Multiple provider orders need support review.",
        );
      if (matches.length === 1)
        purchase = await attachOrder(purchase.id, matches[0]);
      else {
        const result = await recordMissingOrder(purchase);
        if (result.status === "creation_unknown" && now() - purchase.createdAtMs >= 15 * 60000)
          audit("payment_order_lookup_delayed", {purchaseId:purchase.id});
        return result;
      }
    }
    const order = await client.fetchOrder(purchase.orderId);
    // Recover using the signed callback ID, or the already settled ID for
    // scheduled refund checks. Never rely on an eventually consistent list alone.
    let hintedPayment = null;
    const hint = purchase.paymentId || purchase.confirmationPaymentId;
    if (hint) {
      hintedPayment = await client.fetchPayment(D.id(hint, "payment ID"));
      if (hintedPayment?.id !== hint) D.fail("permission-denied", "Provider payment ID mismatch.");
      const checked = hintedPayment.status === "refunded" ? { ...hintedPayment, status: "captured", captured: true } : hintedPayment;
      D.validateProviderPayment({ ...purchase, candidatePaymentId: hint }, checked, order);
      if (["captured", "refunded"].includes(hintedPayment.status)) {
        const result = await settle(purchase.id, checked, order);
        if (result.status === "pending") audit("payment_capture_waiting", { purchaseId: purchase.id, paymentStatus: hintedPayment.status, orderStatus: order.status });
        if (hintedPayment.amount_refunded && result.status !== "pending") {
          await applyReversal(purchase.id, hintedPayment, false);
          return checkout((await ref(PURCHASES, purchase.id).get()).data());
        }
        return result;
      }
    }
    const list = await client.fetchOrderPayments(purchase.orderId);
    if (!order || order.id !== purchase.orderId || order.amount !== purchase.price.totalPaise || order.currency !== "INR" || !Number.isSafeInteger(order.amount_paid) || order.amount_paid < 0 || !Array.isArray(list?.items) || list.items.length >= 100 || list.count !== list.items.length)
      D.fail("unavailable", "Payment confirmation is temporarily unavailable. Recovery will retry automatically.");
    const captured = list.items.find(
      (payment) =>
        payment.status === "captured" || payment.status === "refunded",
    );
    if (captured) {
      const payment = await client.fetchPayment(captured.id);
      // Refunded status can occur before our first fulfilment. Validate the paid
      // order/amount, then create an already revoked grant and financial record.
      const checked =
        payment.status === "refunded"
          ? { ...payment, status: "captured", captured: true }
          : payment;
      const result = await settle(purchase.id, checked, order);
      if (payment.amount_refunded && result.status !== "pending") {
        await applyReversal(purchase.id, payment, false);
        return checkout((await ref(PURCHASES, purchase.id).get()).data());
      }
      return result;
    }
    const completeAttempts = Number.isSafeInteger(order.attempts) && order.attempts === list.items.length &&
      list.items.every(p => p && typeof p.id === "string" && p.order_id === purchase.orderId &&
        p.amount === purchase.price.totalPaise && p.currency === "INR") &&
      (order.status !== "attempted" || list.items.length > 0);
    const processing = list.items.some(p => !["created", "failed"].includes(p.status)) ||
      Boolean(hintedPayment && hintedPayment.status !== "failed");
    const outstanding = ["created", "attempted"].includes(order.status) && order.amount_paid === 0 &&
      order.amount_due === purchase.price.totalPaise;
    const boundOrder = order.receipt === purchase.id && order.notes?.purchaseId === purchase.id &&
      order.notes?.ownerHash === D.hash(purchase.uid);
    const canRetry = boundOrder && outstanding && completeAttempts && !processing && !purchase.checkoutClosedAtMs &&
      !purchase.paymentId && getConfig().enabled && purchase.keyId === client.keyId && D.planHasBenefits(purchase.plan);
    const attemptState = processing ? "processing" :
      list.items.length && list.items.every(p => p.status === "failed") ? "failed" : "open";
    const waiting = !boundOrder || !outstanding || !completeAttempts || order.status === "paid" || order.amount_paid > 0 ||
      !["created", "attempted"].includes(order.status) ||
      list.items.some(p => p.status !== "failed") || processing;
    const retryView = current => ({ ...checkout(current), retryAllowed: Boolean(canRetry && !current.paymentId &&
      !current.checkoutClosedAtMs && current.confirmationPaymentId === purchase.confirmationPaymentId),
      attemptState });
    const expired = purchase.expiresAtMs < now();
    const close = !waiting && (closeUnpaid || expired || Boolean(purchase.checkoutClosedAtMs));
    if (close || waiting) {
      return db.runTransaction(async tx => {
        const purchaseRef = ref(PURCHASES, purchase.id);
        const stored = await readPurchase(purchase.id, tx);
        const current = snapshotData(stored);
        if (!current) D.fail("not-found", "Purchase was not found.");
        // A webhook can settle during the provider reads. Never overwrite it.
        if (current.paymentId) return checkout(current);
        // Another status check may already have observed a bank payment.
        if (!waiting && current.paymentConfirmationRequired && (!purchase.paymentConfirmationRequired || !list.items.length))
          return checkout(current);
        if (waiting) {
          if (current.status === "pending" && current.paymentConfirmationRequired && !expired) return retryView(current);
          const update = { status: "pending", paymentConfirmationRequired: true, updatedAtMs: now(),
            ...(expired ? { expiresAtMs: now() + ORDER_LIFE_MS } : {}),
            ...(current.checkoutClosedAtMs ? { nextReconcileAtMs: now() + 15 * 60000 } : {}) };
          updatePurchase(tx, purchaseRef, stored, update);
          return retryView({ ...current, ...update });
        }
        if (current.checkoutClosedAtMs && ["failed", "expired"].includes(current.status)) return checkout(current);
        const update = { status: closeUnpaid && list.items.length ? "failed" : "expired",
          checkoutClosedAtMs: now(), paymentConfirmationRequired: false, updatedAtMs: now(),
          // Keep the order binding for a late capture; the webhook/sweep can still settle it.
          nextReconcileAtMs: null };
        updatePurchase(tx, purchaseRef, stored, update);
        return checkout({ ...current, ...update });
      });
    }
    return retryView(purchase);
  }
  // Passive observation has its own quota so screen polling cannot exhaust explicit recovery.
  async function savedStatus(request) {
    const data = D.input(request.data, ["purchaseId", "requestId"]);
    if (Object.keys(data).length !== 1) D.fail("invalid-argument", "Provide one purchase reference.");
    const reference = D.id(data.purchaseId ?? data.requestId, "purchase reference");
    const owner = await rate(request, "savedStatus");
    const id = data.purchaseId !== undefined ? reference :
      `p_${D.hash(`${getConfig().mode}:${owner.uid}:${reference}`).slice(0, 36)}`;
    const purchase = await owned(owner, id);
    // Permission to show a retry-check button is never permission to open Checkout.
    return { ...checkout(purchase), canCheckRetry: Boolean(purchase.orderId &&
      ["created", "pending"].includes(purchase.status) && !purchase.paymentConfirmationRequired &&
      !purchase.confirmationPaymentId && !purchase.checkoutClosedAtMs) };
  }
  async function status(request) {
    D.input(request.data, ["purchaseId", "requestId", "closeUnpaid"]);
    if (request.data.closeUnpaid !== undefined && typeof request.data.closeUnpaid !== "boolean") D.fail("invalid-argument", "Invalid checkout action.");
    const owner = await rate(request, "status");
    if (Boolean(request.data.purchaseId) === Boolean(request.data.requestId)) D.fail("invalid-argument", "Provide one purchase reference.");
    const purchaseId = request.data.purchaseId || `p_${D.hash(`${getConfig().mode}:${owner.uid}:${D.id(request.data.requestId)}`).slice(0,36)}`;
    const purchase = await owned(owner, purchaseId);
    if (
      ["paid", "refunded", "partially_refunded", "disputed"].includes(
        purchase.status,
      )
    )
      return checkout(purchase);
    return reconcile(purchase, { closeUnpaid: request.data.closeUnpaid === true });
  }
  async function history(request) {
    D.input(request.data || {}, ["cursor"]);
    const owner = await rate(request, "history");
    let q = db
      .collection(PURCHASES)
      .where("mode", "==", getConfig().mode)
      .where("uid", "==", owner.uid)
      .where("status", "in", ["paid", "refunded", "partially_refunded", "disputed"])
      .orderBy("createdAtMs", "desc")
      .orderBy("id", "desc")
      .limit(21);
    if (request.data.cursor) {
      D.input(request.data.cursor, ["createdAtMs", "id"]);
      q = q.startAfter(
        D.integer(
          request.data.cursor.createdAtMs,
          0,
          Number.MAX_SAFE_INTEGER,
          "cursor",
        ),
        D.id(request.data.cursor.id),
      );
    }
    const [rows, entitlement] = await Promise.all([
      q.get(),
      readAppEntitlement(owner),
    ]);
    const items = rows.docs.slice(0, 20).map((s) => s.data());
    return {
      mode: getConfig().mode,
      serverTimeMs: now(),
      items: items.map((p) => ({
        ...checkout(p),
        createdAtMs: p.createdAtMs,
        startsAtMs: p.startsAtMs || 0,
        subscriptionExpiresAtMs: p.subscriptionExpiresAtMs || 0,
        refundedPaise: p.refundedPaise || 0,
        couponCode: p.couponCode || "",
      })),
      entitlement,
      cursor:
        rows.size > 20
          ? { createdAtMs: items.at(-1).createdAtMs, id: items.at(-1).id }
          : null,
    };
  }
  async function legacyHistory(request) {
    D.input(request.data || {}, ["cursor"]);
    const owner = await rate(request, "history");
    let q = db
      .collection("subscription")
      .where("mobileNo", "in", [owner.mobileNo, Number(owner.mobileNo)])
      .orderBy("PurchaseAt", "desc");
    if (request.data.cursor) {
      const cursor = await ref("subscription", D.id(request.data.cursor)).get();
      if (!cursor.exists || String(cursor.data().mobileNo) !== owner.mobileNo)
        D.fail("invalid-argument", "Invalid history cursor.");
      q = q.startAfter(cursor);
    }
    const rows = await q.limit(21).get(),
      page = rows.docs.slice(0, 20);
    return {
      items: page
        .filter(
          (s) =>
            s.data().source !== "razorpay_server_v1",
        )
        .map((s) => {
          const value = s.data();
          return {
            id: s.id,
            plan: String(value.plan || "Earlier plan"),
            companyId: value.companyId || "",
            company: value.company || "",
            startdate:
              value.startdate?.toDate?.().toISOString() ||
              value.startdate ||
              "",
            expirydate:
              value.expirydate?.toDate?.().toISOString() ||
              value.expirydate ||
              "",
            PaymentAmount: Number(value.PaymentAmount || 0),
            payment: value.payment || "",
            Active: value.Active === true,
            download: Number(value.download || 0),
          };
        }),
      cursor: rows.size > 20 ? page.at(-1).id : null,
    };
  }
  async function entitlement(request) {
    D.input(request.data || {}, ["reconcilePending"]);
    if (request.data?.reconcilePending !== undefined && typeof request.data.reconcilePending !== "boolean")
      D.fail("invalid-argument", "Invalid membership refresh.");
    const owner = await rate(request, "entitlement");
    // Android WebView and Chrome do not share local storage. On explicit
    // membership refresh, look up this account's existing server checkout.
    // No new orders, no scans and no closing of an unpaid checkout here.
    if (request.data?.reconcilePending === true) {
      const lock = snapshotData(await ref("_paymentCheckoutLocks", D.hash(`${getConfig().mode}:${owner.uid}:app:mlmlive`)).get());
      if (lock?.purchaseId) {
        const purchase = snapshotData(await readPurchase(lock.purchaseId));
        if (purchase?.uid === owner.uid && purchase.mode === getConfig().mode && ["created", "pending", "creating", "creation_unknown", "expired", "failed"].includes(purchase.status)) {
          try { await reconcile(purchase, { closeUnpaid: false }); }
          catch (e) { audit("payment_membership_refresh_reconcile_failed", { purchaseId: purchase.id, code: e.code || "internal" }); }
        }
      }
    }
    return { entitlement: await readAppEntitlement(owner), serverTimeMs: now() };
  }
  async function receipt(request) {
    D.input(request.data, ["purchaseId"]);
    const owner = await rate(request, "receipt");
    const purchase = await owned(owner, request.data.purchaseId);
    if (!purchase.paymentId || !["paid", "refunded", "partially_refunded", "disputed"].includes(purchase.status))
      D.fail("failed-precondition", "An invoice is available after payment has been verified.");
    // Optional receipt-only enrichment. Never alter a purchase or entitlement.
    // Only the authenticated owner of a verified UPI purchase can receive its VPA and RRN.
    let upiId = null, upiRrn = null;
    if (purchase.paymentMethod === "upi") {
      try {
        if (credentials.permittedKey(getConfig(), purchase)) {
          const payment = await gateway().fetchPayment(purchase.paymentId);
          if (payment.id === purchase.paymentId && payment.order_id === purchase.orderId &&
              payment.amount === purchase.price.totalPaise && payment.currency === "INR" &&
              payment.method === "upi" && (payment.captured === true || ["captured", "refunded"].includes(payment.status))) {
            const vpa = payment.vpa || payment.upi?.vpa;
            if (typeof vpa === "string" && vpa.length <= 180 && /^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+$/.test(vpa)) upiId = vpa;
            // Razorpay returns the original UPI bank reference as acquirer_data.rrn.
            const rrn = payment.acquirer_data?.rrn;
            if (typeof rrn === "string" && /^[0-9]{12}$/.test(rrn)) upiRrn = rrn;
          }
        }
      } catch (_) { /* Provider outage or missing credentials must not block invoice download. */ }
    }
    return { invoice: { merchant: "MLM LIVE", invoiceId: purchase.id,
      customerName: purchase.userName || "Customer", mobileNo: owner.mobileNo,
      planName: purchase.plan.PlanName, serviceType: purchase.plan.serviceType || "poster",
      durationDays: purchase.plan.Day_value, currency: "INR", price: purchase.price,
      orderId: purchase.orderId, paymentId: purchase.paymentId,
      paymentMethod: purchase.paymentMethod || "Razorpay", ...(upiId ? { upiId } : {}), ...(upiRrn ? { upiRrn } : {}), mode: purchase.mode,
      status: purchase.status, paidAtMs: purchase.paidAtMs || purchase.createdAtMs,
      startsAtMs: purchase.startsAtMs || 0, expiresAtMs: purchase.subscriptionExpiresAtMs || 0,
      refundedPaise: purchase.refundedPaise || 0 } };
  }
  async function applyReversal(purchaseId, payment, disputed, disputeEvent = null) {
    await db.runTransaction(async (tx) => {
      const purchaseRef = ref(PURCHASES, purchaseId),
        purchase = snapshotData(await tx.get(purchaseRef));
      if (!purchase || !purchase.paymentId) return; // reconcile/settle runs first
      if (
        payment.id !== purchase.paymentId ||
        payment.order_id !== purchase.orderId ||
        payment.amount !== purchase.price.totalPaise ||
        payment.currency !== "INR"
      )
        D.fail("permission-denied", "Reversal payment mismatch.");
      const refundedPaise = D.integer(
        payment.amount_refunded || 0,
        0,
        purchase.price.totalPaise,
        "refund",
      );
      if (disputeEvent && disputeEvent.at && purchase.disputeEventAtMs >= disputeEvent.at && purchase.disputeResolution) disputed = false;
      const cumulative = Math.max(refundedPaise, purchase.refundedPaise || 0),
        delta = cumulative - (purchase.refundedPaise || 0);
      if (!delta && (!disputed || purchase.disputed)) return;
      const entRef = entitlementRef(purchase.uid, purchase.mode);
      const entSnapshot = await tx.get(entRef);
      const entitlement = await loadAppEntitlement(tx, purchase, entSnapshot, purchase.mode);
      const legacyRef = purchase.scope !== "app" && purchase.companyId
        ? legacyEntitlementRef(purchase.uid, purchase.companyId, purchase.mode) : null;
      const legacyEnt = legacyRef ? snapshotData(await tx.get(legacyRef)) : null;
      const commissions = await Promise.all(
        purchase.commissions.map((row) =>
          tx.get(ref("paymentCommissions", `${purchase.id}_${row.memberId}`)),
        ),
      );
      const status =
        disputed || purchase.disputed
          ? "disputed"
          : cumulative === purchase.price.totalPaise
            ? "refunded"
            : "partially_refunded";
      const reverseAt = (amount, refunded) =>
        Math.floor(
          (amount * refunded + Math.floor(purchase.price.totalPaise / 2)) /
            purchase.price.totalPaise,
        );
      const marketingReverseDelta = commissions.reduce((sum, s) => {
        if (!s.exists) return sum;
        const row = s.data(),
          reversed = disputed
            ? row.amountPaise
            : reverseAt(row.amountPaise, cumulative);
        return sum + Math.max(0, reversed - (row.reversedPaise || 0));
      }, 0);
      tx.update(purchaseRef, {
        status,
        refundedPaise: cumulative,
        disputed: disputed || purchase.disputed || false,
        ...(disputed && disputeEvent ? { disputeEventAtMs: disputeEvent.at || 0, disputeResolution: null } : {}),
        updatedAtMs: now(),
      });
      tx.update(ref(subscriptions(purchase), purchase.subscriptionId), {
        Active: false,
        Expire: true,
        payment: disputed ? "Disputed" : "Refunded",
        refundedPaise: cumulative,
      });
      if (legacyEnt) tx.set(legacyRef, D.entitlementSummary({ ...legacyEnt,
        grants: legacyEnt.grants.map((g) => g.purchaseId === purchaseId ? { ...g, revoked: true } : g) }, now()));
      if (entitlement)
        tx.set(
          entRef,
          D.entitlementSummary(
            {
              ...entitlement,
              grants: entitlement.grants.map((g) =>
                g.purchaseId === purchaseId ? { ...g, revoked: true } : g,
              ),
            },
            now(),
          ),
        );
      for (const r of statRefs(purchase))
        tx.set(
          r,
          {
            refundedPaise: FieldValue.increment(delta),
            netReceivedPaise: FieldValue.increment(-delta),
            gstRefundedPaise: FieldValue.increment(
              reverseAt(purchase.price.gstPaise, cumulative) -
                reverseAt(purchase.price.gstPaise, purchase.refundedPaise || 0),
            ),
            taxableRefundedPaise: FieldValue.increment(
              delta -
                (reverseAt(purchase.price.gstPaise, cumulative) -
                  reverseAt(
                    purchase.price.gstPaise,
                    purchase.refundedPaise || 0,
                  )),
            ),
            marketingReversedPaise: FieldValue.increment(marketingReverseDelta),
            marketingPayablePaise: FieldValue.increment(-marketingReverseDelta),
            disputedOrders: FieldValue.increment(
              disputed && !purchase.disputed ? 1 : 0,
            ),
            updatedAtMs: now(),
          },
          { merge: true },
        );
      commissions.forEach((s) => {
        if (s.exists) {
          const row = s.data();
          const reverse = disputed
            ? row.amountPaise
            : Math.floor(
                (row.amountPaise * cumulative +
                  Math.floor(purchase.price.totalPaise / 2)) /
                  purchase.price.totalPaise,
              );
          tx.update(s.ref, {
            reversedPaise: Math.max(row.reversedPaise || 0, reverse),
            status: disputed ? "held_dispute" : "reversed_or_partial",
          });
        }
      });
      auditRow(
        tx,
        purchase,
        disputed ? "payment_disputed" : "payment_refunded",
        { refundedPaise: cumulative },
      );
    });
  }
  async function webhook(payload, eventId) {
    const eventRef = ref("_razorpayWebhookEvents", D.hash(eventId));
    if ((await eventRef.get()).exists) return { duplicate: true };
    const supported = [
      "payment.captured",
      "order.paid",
      "payment.failed",
      "refund.processed",
      "payment.dispute.created",
      "payment.dispute.lost",
      "payment.dispute.won",
      "payment.dispute.closed",
    ];
    if (!supported.includes(payload.event)) return { ignored: true };
    const entity = payload.payload?.payment?.entity;
    const paymentId =
      entity?.id ||
      payload.payload?.refund?.entity?.payment_id ||
      payload.payload?.dispute?.entity?.payment_id;
    if (!paymentId) D.fail("invalid-argument", "Missing payment entity.");
    const client = gateway(),
      payment = await client.fetchPayment(D.id(paymentId));
    if (!payment.order_id) return { ignored: true };
    const order = await client.fetchOrder(payment.order_id);
    // Unrelated Razorpay orders may share the merchant account. Ignore them.
    const purchaseId = order.notes?.purchaseId;
    if (!purchaseId || !/^p_[a-f0-9]{36}$/.test(purchaseId))
      return { ignored: true };
    if (!(await readPurchase(purchaseId)).exists)
      return { ignored: true };
    const purchase = await attachOrder(purchaseId, order); // Recovers a crash after provider order creation.
    if (payload.event === "payment.failed") {
      const failedRef = ref("_razorpayFailedPayments", payment.id);
      await db.runTransaction(async (tx) => {
        const [seen, current, failed] = await Promise.all([
          tx.get(eventRef),
          readPurchase(purchaseId, tx),
          tx.get(failedRef),
        ]);
        if (seen.exists) return;
        const value = current.data();
        tx.create(eventRef, {
          event: payload.event,
          atMs: now(),
          expiresAt: Timestamp.fromMillis(now() + 90 * D.DAY_MS),
        });
        if (!failed.exists) tx.create(failedRef, { purchaseId, atMs: now() });
        if (!value.paymentId && !failed.exists) {
          tx.update(current.ref, {
            failureCount: FieldValue.increment(1),
            updatedAtMs: now(),
          });
          if ((value.failureCount || 0) >= 4)
            tx.set(
              ref(
                "_paymentLimits",
                D.hash(`${purchase.mode}:${purchase.uid}:create`),
              ),
              { blockedUntilMs: now() + 6 * 3600000 },
              { merge: true },
            );
        }
      });
      return { received: true };
    }
    const checked =
      payment.status === "refunded"
        ? { ...payment, status: "captured", captured: true }
        : payment;
    const settled = await settle(purchase.id, checked, order);
    // Authorized/failed payments never grant access, even in a signed webhook.
    if (settled.status === "pending")
      D.fail("unavailable", "Payment capture is not yet confirmed.");
    if (payload.event === "payment.captured" && Number.isSafeInteger(payload.created_at) && payload.created_at > 0) {
      await ref(PURCHASES,purchase.id).update({ providerCapturedAtMs: payload.created_at * 1000 });
    }
    const resolution = ["payment.dispute.won", "payment.dispute.closed"].includes(payload.event);
    const disputeHold = ["payment.dispute.created", "payment.dispute.lost"].includes(payload.event);
    if (resolution) {
      // A won/closed dispute is NOT proof of a refund or loss. Never revoke on this event alone.
      // Previously reversed grants/commissions require explicit financial review before restoration.
      const purchaseRef = ref(PURCHASES, purchase.id);
      await db.runTransaction(async tx => {
        const live = snapshotData(await tx.get(purchaseRef));
        if (!live) return;
        const eventAt = Number(payload.created_at || 0) * 1000;
        if (eventAt && live.disputeEventAtMs > eventAt) return;
        if (live.disputeResolution === payload.event && live.disputeEventAtMs === eventAt) return;
        tx.update(purchaseRef, { disputeResolution: payload.event, disputeEventAtMs: eventAt, disputeReviewRequired: true, needsReview: true, updatedAtMs: now() });
        auditRow(tx, live, "dispute_resolution_review_required", { event: payload.event });
      });
    }
    if (payment.amount_refunded || disputeHold)
      await applyReversal(purchase.id, payment, disputeHold, disputeHold ? { event: payload.event, at: Number(payload.created_at || 0) * 1000 } : null);
    await eventRef.set({
      event: payload.event,
      purchaseId,
      atMs: now(),
      expiresAt: Timestamp.fromMillis(now() + 90 * D.DAY_MS),
    });
    return { received: true };
  }
  async function settlementPage(data) {
    D.input(data, ["date", "skip"]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date) || !Number.isFinite(Date.parse(data.date)) ||
        new Date(data.date).toISOString().slice(0,10) !== data.date) D.fail("invalid-argument","Choose a valid report date.");
    const skip = D.integer(data.skip ?? 0, 0, 10000000, "report cursor");
    const result = await gateway().settlementRows(data.date, skip);
    if (!Array.isArray(result?.items) || result.items.length > 100 || result.count !== result.items.length)
      D.fail("unavailable", "Incomplete settlement report.");
    return { items:result.items.map(r => ({id:r.entity_id, type:r.type, currency:r.currency, debit:r.debit,
      credit:r.credit, fee:r.fee || 0, tax:r.tax || 0, settlementId:r.settlement_id || "", utr:r.settlement_utr || "",
      paymentId:r.payment_id || (r.type === "payment" ? r.entity_id : "")})),
      next:result.items.length === 100 ? skip + 100 : null };
  }

  async function repairVideo(data, actorUid) {
    D.input(data, ["purchaseId","credits","evidence"]);
    const credits = D.integer(data.credits,1,100000000,"promised video credits");
    const evidence = D.text(data.evidence,500);
    if (evidence.length < 12) D.fail("invalid-argument","Record the original purchase offer or support evidence.");
    const target = ref(PURCHASES, D.id(data.purchaseId));
    await db.runTransaction(async tx => {
      const p = snapshotData(await tx.get(target));
      if (!p || p.mode !== getConfig().mode || p.status !== "paid" || !p.paymentId || !p.subscriptionId ||
          !D.planServices(p.plan).includes("video")) D.fail("failed-precondition","A verified video purchase is required.");
      const ent = entitlementRef(p.uid,p.mode), ledger = snapshotData(await tx.get(ent));
      const g = ledger?.grants?.find(row=>row.purchaseId===p.id && row.serviceType==="video");
      const unconfigured = value => value == null || value === 0;
      if (!g || g.revoked || g.expiresAtMs <= now() || p.creditRepairAtMs || !unconfigured(g.creditLimit) ||
          !unconfigured(g.remainingCredits) || g.reservedVideoCredits)
        D.fail("failed-precondition","Only an active original grant with unconfigured credits can be repaired.");
      if (Number.isSafeInteger(p.plan.videoCredits) && p.plan.videoCredits > 0 && credits !== p.plan.videoCredits)
        D.fail("failed-precondition","Credits must match the original purchased allowance.");
      const repaired = {...g,creditLimit:credits,remainingCredits:credits};
      const grants = ledger.grants.map(row=>row === g ? repaired : row);
      const serviceGrants = grants.filter(row=>row.purchaseId===p.id);
      tx.set(ent,D.entitlementSummary({...ledger,grants},now()));
      tx.update(target,{serviceGrants,creditRepairAtMs:now()});
      tx.update(ref(subscriptions(p),p.subscriptionId),{serviceGrants});
      tx.delete(db.collection("_paymentReview").doc(p.mode).collection("issues").doc(p.paymentId));
      auditRow(tx,p,"missing_video_credits_repaired",{actorUid,credits,evidence});
    });
    return {purchaseId:data.purchaseId,credits};
  }
  async function adminSummary(companyId = "") {
    const key = companyId
      ? `${getConfig().mode}_company_${D.hash(D.id(companyId)).slice(0, 32)}`
      : `${getConfig().mode}_global`;
    return (await ref("paymentStats", key).get()).data() || {};
  }
  async function adminList(data) {
    D.input(data, ["status", "cursor"]);
    let q = db
      .collection(PURCHASES)
      .where("mode", "==", getConfig().mode)
      .orderBy("createdAtMs", "desc")
      .orderBy("id", "desc");
    if (data.status) {
      if (
        ![
          "creating",
          "created",
          "creation_unknown",
          "pending",
          "expired",
          "failed",
          "paid",
          "refunded",
          "partially_refunded",
          "disputed",
        ].includes(data.status)
      )
        D.fail("invalid-argument", "Invalid status filter.");
      q = q.where("status", "==", data.status);
    }
    if (data.cursor)
      q = q.startAfter(
        D.integer(
          data.cursor.createdAtMs,
          0,
          Number.MAX_SAFE_INTEGER,
          "cursor",
        ),
        D.id(data.cursor.id),
      );
    const rows = await q.limit(26).get(),
      items = rows.docs.slice(0, 25).map((s) => s.data());
    return {
      items,
      cursor:
        rows.size > 25
          ? { createdAtMs: items.at(-1).createdAtMs, id: items.at(-1).id }
          : null,
    };
  }
  async function adminReconcile(data) {
    D.input(data, ["purchaseId", "orderId"]);
    let purchase = snapshotData(
      await readPurchase(D.id(data.purchaseId)),
    );
    if (!purchase || purchase.mode !== getConfig().mode) D.fail("not-found", "Purchase was not found.");
    if (!purchase.orderId && data.orderId)
      purchase = await attachOrder(
        purchase.id,
        await gateway().fetchOrder(D.id(data.orderId)),
      );
    return reconcile(purchase);
  }
  async function closeUncreated(data, actorUid) {
    D.input(data, ["purchaseId", "reason"]);
    const reason = D.text(data.reason, 500);
    if (reason.length < 12)
      D.fail(
        "invalid-argument",
        "Enter the reason for closing this uncreated checkout.",
      );
    const purchaseRef = ref(PURCHASES, D.id(data.purchaseId)),
      purchase = snapshotData(await purchaseRef.get());
    if (
      !purchase ||
      purchase.orderId ||
      purchase.paymentId ||
      purchase.createdAtMs > now() - 3600000
    )
      D.fail(
        "failed-precondition",
        "Only an uncreated checkout older than one hour can be closed.",
      );
    const client = gateway();
    if (!credentials.permittedKey(getConfig(), purchase))
      D.fail("failed-precondition", "Original provider key is required.");
    const matches = await ordersForReceipt(client, purchase.id);
    if (matches.length)
      D.fail(
        "failed-precondition",
        "A provider order exists. Reconcile it instead of closing this checkout.",
      );
    await db.runTransaction(async (tx) => {
      const current = snapshotData(await tx.get(purchaseRef));
      if (
        !current ||
        current.orderId ||
        current.paymentId ||
        !["creating", "creation_unknown", "failed"].includes(current.status)
      )
        D.fail("failed-precondition", "Checkout changed. Refresh its status.");
      tx.update(purchaseRef, {
        status: "failed",
        needsReview: false,
        lastError: "no_provider_order_found",
        nextReconcileAtMs: FieldValue.delete(),
        updatedAtMs: now(),
      });
      auditRow(tx, current, "uncreated_checkout_closed", { actorUid, reason });
    });
    return { purchaseId: purchase.id, status: "failed" };
  }
  async function scheduledReconcile() {
    const cutoff = now();
    const openStatuses = ["creating", "created", "creation_unknown"];
    const unresolved = new Set([...openStatuses, "pending"]);
    const due = db.collection(PURCHASES).where("mode", "==", getConfig().mode)
      .where("nextReconcileAtMs", "<=", cutoff).orderBy("nextReconcileAtMs");
    // Older releases scheduled closed, unpaid purchases repeatedly. Retire
    // only numeric legacy schedule markers, after their late-capture window.
    // New closes with null and all settled orders are outside this migration.
    async function retireLegacyClosed(snap) {
      const purchase = snap.data();
      const windowEnd = Math.max(purchase.createdAtMs || 0, purchase.checkoutClosedAtMs || 0) + RECOVERY_WINDOW;
      let result, failure;
      if (cutoff >= windowEnd) {
        try {
          result = await reconcile(purchase);
        } catch (error) {
          failure = error;
          audit("payment_reconcile_failed", { purchaseId: purchase.id, code: error.code || "internal" });
        }
      }
      await db.runTransaction(async tx => {
        const latest = (await tx.get(snap.ref)).data();
        if (!latest || latest.paymentId || !["failed", "expired"].includes(latest.status) ||
            latest.nextReconcileAtMs !== purchase.nextReconcileAtMs ||
            latest.confirmationPaymentId !== purchase.confirmationPaymentId) return;
        if (cutoff < windowEnd) {
          tx.update(snap.ref, { nextReconcileAtMs: windowEnd });
        } else if (failure) {
          tx.update(snap.ref, { nextReconcileAtMs: now() + 6 * 3600000,
            reconcileFailures: Number(latest.reconcileFailures || 0) + 1 });
        } else if (["failed", "expired"].includes(result?.status)) {
          // Admin cleanup still enforces all independent payment/review hints.
          tx.update(snap.ref, { nextReconcileAtMs: FieldValue.delete(), reconcileFailures: 0 });
        } else {
          tx.update(snap.ref, { nextReconcileAtMs: now() + 6 * 3600000, needsReview: true });
        }
      });
    }
    // A signed callback or observed bank activity moves the purchase to pending.
    // Give it first service while reserving slots for older, unsubmitted orders.
    async function processNext(snap) {
      const purchase = snap.data();
      let failure = null;
      try {
        await reconcile(purchase);
      } catch (error) {
        failure = error;
        audit("payment_reconcile_failed", { purchaseId: purchase.id, code: error.code || "internal" });
      }
      await db.runTransaction(async tx => {
        const latest = (await tx.get(snap.ref)).data();
        if (!latest || latest.paymentId || !unresolved.has(latest.status)) return;
        // A newer signed callback owns its own due time.
        if (latest.confirmationPaymentId !== purchase.confirmationPaymentId) return;
        const failures = failure ? Number(latest.reconcileFailures || 0) + 1 : 0;
        const expiredWindow = now() - latest.createdAtMs >= RECOVERY_WINDOW;
        const delay = failures ? Math.min(360, 15 * (2 ** Math.min(failures - 1, 5))) : 15;
        tx.update(snap.ref, {
          reconcileCount: (latest.reconcileCount || 0) + 1,
          nextReconcileAtMs: expiredWindow ? FieldValue.delete() : now() + delay * 60000,
          reconcileFailures: failures,
          needsReview: Boolean(failure || expiredWindow || !latest.orderId || latest.disputeReviewRequired || latest.lateCaptureAfterClose),
        });
      });
    }
    // With a backlog, drain additional due work in the same invocation. A quiet
    // run performs only the bounded indexed lookups. Leave a timeout margin
    // for in-flight provider/Firestore requests (function timeout: 540s).
    const deadline = cutoff + 360000;
    for (let batch = 0; batch < 4 && now() < deadline; batch++) {
      const submitted = await due.where("status", "==", "pending").limit(20).get();
      const openLimit = 25 - submitted.size;
      const open = await due.where("status", "in", openStatuses).limit(openLimit).get();
      const queue = [...submitted.docs, ...open.docs];
      const oldest = submitted.docs[0]?.data().nextReconcileAtMs;
      if (batch === 0 && Number.isFinite(oldest) && cutoff - oldest >= 15 * 60000) {
        audit("payment_recovery_overdue", { mode: getConfig().mode, oldestOverdueMs: cutoff - oldest, selected: submitted.size });
      }
      await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
        while (queue.length && now() < deadline) await processNext(queue.shift());
      }));
      if (submitted.size < 20 && open.size < openLimit) break;
    }
    if (now() < deadline) {
      const legacy = await due.where("nextReconcileAtMs", ">", 0)
        .where("status", "in", ["failed", "expired"]).limit(2).get();
      await Promise.all(legacy.docs.map(retireLegacyClosed));
    }
  }
  return {
    catalog,
    quote,
    create,
    verify,
    savedStatus,
    status,
    history,
    legacyHistory,
    entitlement,
    receipt,
    webhook,
    adminSummary,
    review,
    settlementPage,
    repairVideo,
    adminList,
    adminReconcile,
    closeUncreated,
    scheduledReconcile,
    actor,
    entitlementRef,
    readAppEntitlement,
    account: (owner) => context(owner, directReader, false),
  };
}
module.exports = { createPaymentService };
