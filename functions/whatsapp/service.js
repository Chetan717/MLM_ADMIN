"use strict";
const { randomUUID } = require("node:crypto");
const { FieldValue, Timestamp } = require("firebase-admin/firestore");
const { HttpsError } = require("firebase-functions/v2/https");
const m = require("./model");
const graph = require("./graph");
const revisions = () => randomUUID();
const consentLabel = "mlmlive-service-v1";
const ifInvalid = (v, why) => {
  if (!v) throw new HttpsError("invalid-argument", why);
};
const terminal = (state, now) => ({
  state,
  updatedMs: now,
  due: FieldValue.delete(),
  purgeAt: Timestamp.fromMillis(now + 60 * m.DAY),
});
const phases = { sending: 1, unknown: 2, accepted: 3, sent: 4, failed: 5, delivered: 6, read: 7 };
const uidFor = (phone) => "mobile_" + phone;
const userMatches = (user, phone) => user?.isverified === true && m.mobile(user.mobileNo) === phone;
function service({
  db,
  requireMasterAdmin,
  authenticatedMobile,
  rateLimit,
  now = Date.now,
  api = graph,
}) {
  const ref = (c, id) => db.collection(c).doc(id);
  const config = ref("_waConfig", "settings"),
    catalog = ref("_waConfig", "catalog");
  const prefs = (phone) => ref("_waPrefs", m.hash(phone));
  const ledger = (phone) => ref("paymentEntitlements", m.hash("live:" + uidFor(phone) + ":app:mlmlive"));
  const queue = (id) => ref("_waJobs", id);
  const announcements = require("./announcements")({ db, config, prefs, queue, now });
  const userRef = (id) => ref("users", id);
  async function schedule(tx, jobs, pref, phone, account) {
    // Only replace an unclaimed job from an older consent. Never replay a send.
    const entries = jobs.map((job) => ({
      job,
      id: m.hash(
        JSON.stringify([
          pref.userId,
          job.event,
          job.companyId || "",
          job.purchaseId || "",
          job.start || 0,
          job.end || 0,
        ]),
      ),
    }));
    const previous = entries.length ? await tx.getAll(...entries.map((e) => queue(e.id))) : [];
    entries.forEach(({ id, job }, i) => {
      const old = previous[i].data();
      if (!old || (old.state === "waiting" && old.rev !== pref.rev)) {
        tx.set(queue(id), {
          ...job,
          account,
          userId: pref.userId,
          rev: pref.rev,
          phone,
          state: "waiting",
          attempts: 0,
        });
      }
    });
  }
  async function panel(request, token) {
    await requireMasterAdmin(request);
    const a = api.account(),
      input = request.data || {},
      action = input.action;
    ifInvalid(
      ["load", "sync", "save", "pause", "announce", "designSettings"].includes(action),
      "Unknown action.",
    );
    if (action === "designSettings") {
      const cfg = (await config.get()).data(),
        rule = cfg?.rules?.design;
      const ready = !!a && cfg?.account === a.key && rule?.on && rule.template?.category === "MARKETING";
      return {
        scope: ready ? cfg.scope : "off",
        revision: cfg?.revision || "",
        pilot: cfg?.scope === "pilot" ? cfg.pilot : "",
        name: rule?.template?.name || "",
        language: rule?.template?.language || "",
        body: rule?.template?.body || "",
      };
    }
    if (action === "announce") {
      await rateLimit("wa_new_design", request.auth.uid, 30, m.HOUR);
      return announcements.begin(input, a?.key);
    }
    if (action === "pause") {
      await config.set({ scope: "off", revision: revisions() }, { merge: true });
    }
    if (action === "sync" || action === "save") {
      if (!a)
        throw new HttpsError(
          "failed-precondition",
          "Set WA_WABA_ID and WA_PHONE_NUMBER_ID in the functions environment.",
        );
      if (action === "sync") {
        await rateLimit("wa_sync", request.auth.uid, 15, m.HOUR);
        let templates;
        try {
          templates = await api.sync(a, token);
        } catch (e) {
          throw new HttpsError(
            "unavailable",
            "Meta sync failed. Check token, permissions and ID. " + (e.codeNumber || ""),
          );
        }
        if (!templates)
          throw new HttpsError("failed-precondition", "Phone Number ID does not belong to this WABA.");
        if (Buffer.byteLength(JSON.stringify(templates)) > 800000)
          throw new HttpsError("resource-exhausted", "Template catalog too large.");
        await catalog.set({ templates, account: a.key, syncedMs: now() });
      } else {
        await db.runTransaction(async (tx) => {
          const [old, source] = await tx.getAll(config, catalog);
          const data = source.data();
          if (
            data?.account !== a.key ||
            input.syncedMs !== data.syncedMs ||
            (old.data()?.revision || "") !== input.revision
          )
            throw new HttpsError("aborted", "Settings changed. Reload and sync templates.");
          let safe;
          try {
            safe = m.config(input.config || {}, data.templates, a.key, revisions());
          } catch (e) {
            throw new HttpsError("invalid-argument", e.message);
          }
          tx.set(config, safe);
        });
      }
    }
    const [current, source, recent] = await Promise.all([
      config.get(),
      catalog.get(),
      db.collection("_waJobs").orderBy("updatedMs", "desc").limit(5).get(),
    ]);
    const cfg = current.data() || {};
    const cat = a && source.data()?.account === a.key ? source.data() : {};
    return {
      configured: !!a,
      scope: cfg.account === a?.key && a ? cfg.scope : "off",
      revision: cfg.revision || "",
      days: cfg.days || 3,
      pilot: cfg.pilot || "",
      rules: cfg.rules || {},
      fields: m.fields,
      templates: cat.templates || [],
      syncedMs: cat.syncedMs || 0,
      recent: recent.docs.map((d) => {
        const j = d.data();
        return {
          event: j.event,
          state: j.state,
          ms: j.updatedMs,
          code: j.code || "",
          number: "••••••" + j.phone.slice(-4),
        };
      }),
    };
  }
  async function customer(request) {
    const phone = m.mobile(authenticatedMobile(request)),
      auth = request.auth,
      claim = auth?.token || {};
    const until =
      Math.min(Number(claim.auth_time), Number(claim.membershipSourceAuthTime ?? claim.auth_time)) *
        1000 +
      7 * m.DAY;
    if (!phone || auth?.uid !== uidFor(phone) || claim.actorType || !(until > now()))
      throw new HttpsError("unauthenticated", "Please sign in again.");
    const { action, enabled, userId } = request.data || {};
    ifInvalid(["get", "set", "signup", "design"].includes(action), "Unknown action.");
    if (action === "set" || action === "design")
      ifInvalid(typeof enabled === "boolean", "Specify your preference.");
    if (action === "signup" || enabled === true) await rateLimit("wa_pref", auth.uid, 20, m.HOUR);
    const prefRef = prefs(phone);
    if (action === "get") {
      const pref = (await prefRef.get()).data();
      const valid =
        !!(pref?.enabled || pref?.designs) &&
        userMatches((await userRef(pref.userId).get()).data(), phone);
      return { enabled: valid && pref.enabled === true, designs: valid && pref.designs === true };
    }
    if (action === "design" && !enabled) {
      await db.runTransaction(async (tx) => {
        const p = (await tx.get(prefRef)).data();
        if (p?.designs)
          tx.update(prefRef, {
            designs: false,
            designRev: revisions(),
            designPhone: FieldValue.delete(),
            designUpdatedMs: now(),
          });
      });
      return { designs: false };
    }
    if (action === "set" && !enabled) {
      await db.runTransaction(async (tx) => {
        const pref = (await tx.get(prefRef)).data();
        if (pref?.enabled)
          tx.update(prefRef, { enabled: false, rev: revisions(), updatedMs: now(), source: "profile" });
      });
      return { enabled: false };
    }
    const result = await db
      .collection("users")
      .where("mobileNo", "in", [phone, Number(phone), "91" + phone, "+91" + phone])
      .limit(3)
      .get();
    const matches = result.docs.filter((d) => userMatches(d.data(), phone));
    if (matches.length !== 1 || result.size >= 3)
      throw new HttpsError("failed-precondition", "Could not resolve verified account.");
    const user = matches[0];
    const signup = action === "signup";
    if (signup)
      ifInvalid(
        user.id === userId && now() - user.createTime.toMillis() < 15 * 60000,
        "Use Profile to change this setting.",
      );
    return db.runTransaction(async (tx) => {
      const old = (await tx.get(prefRef)).data(),
        time = now();
      const sameUser = old?.userId === user.id;
      if (action === "design") {
        if (!sameUser || !old.designs) {
          tx.set(
            prefRef,
            {
              userId: user.id,
              designs: true,
              designRev: revisions(),
              designPhone: phone,
              designSince: time,
              designUpdatedMs: time,
              designPolicy: "mlmlive-new-templates-v1",
            },
            { merge: sameUser },
          );
        }
        return { designs: true };
      }
      if (sameUser && ((signup && old.rev) || old.enabled === true)) return { enabled: old.enabled };
      if (signup && old?.source === "STOP" && old.updatedMs >= user.createTime.toMillis())
        return { enabled: false };
      const pref = {
        userId: user.id,
        enabled: true,
        sinceMs: time,
        updatedMs: time,
        rev: revisions(),
        policy: consentLabel,
        source: signup ? "signup" : "profile",
      };
      const a = api.account();
      if (a) {
        const [cfg, ent] = await tx.getAll(config, ledger(phone));
        const tasks = [];
        if (signup && m.eligible(cfg.data(), "signup", phone, a.key))
          tasks.push({ event: "signup", due: time, limit: time + m.DAY });
        if (ent.data()?.uid === auth.uid && ent.data().mode === "live")
          tasks.push(...m.jobs(ent.data().grants, time, false));
        await schedule(tx, tasks, pref, phone, a.key);
      }
      tx.set(prefRef, pref, { merge: sameUser });
      return { enabled: true };
    });
  }
  async function created(profileSnap) {
    const p = profileSnap.data(),
      phone = m.mobile(p.mobile),
      a = api.account();
    const companyId = String(p.companyId || p.company_id || "").trim();
    if (!a || !phone || !companyId || companyId.length > 180) return;
    await db.runTransaction(async (tx) => {
      const [ps, cs] = await tx.getAll(prefs(phone), config);
      const pref = ps.data(),
        createdMs = profileSnap.createTime.toMillis(),
        time = now();
      if (
        !pref?.enabled ||
        pref.sinceMs > createdMs ||
        time >= createdMs + m.DAY ||
        !m.eligible(cs.data(), "profile", phone, a.key)
      )
        return;
      await schedule(
        tx,
        [
          {
            event: "profile",
            companyId,
            profileId: profileSnap.id,
            due: time,
            limit: createdMs + m.DAY,
          },
        ],
        pref,
        phone,
        a.key,
      );
    });
  }
  async function paid(before, after, id) {
    const phone = m.mobile(after?.mobileNo),
      a = api.account();
    if (!a || !phone || before?.status === "paid" || !m.isLive(after, uidFor(phone), id)) return;
    await db.runTransaction(async (tx) => {
      const [ps, cs] = await tx.getAll(prefs(phone), config);
      const pref = ps.data();
      if (!pref?.enabled) return;
      const activate =
        pref.sinceMs <= after.paidAtMs && m.eligible(cs.data(), "activated", phone, a.key);
      const tasks = m.jobs(after.serviceGrants, now(), activate).filter((j) => j.purchaseId === id);
      await schedule(tx, tasks, pref, phone, a.key);
    });
  }
  async function dispatch(id, token) {
    const a = api.account();
    const target = queue(id);
    const payload = await db.runTransaction(async (tx) => {
      const job = (await tx.get(target)).data(),
        time = now();
      if (!job || !Number.isFinite(job.due) || job.due > time) return null;
      const finish = (state) => {
        tx.update(target, terminal(state, time));
        return null;
      };
      if (job.state === "sending") return finish("unknown");
      if (job.state !== "waiting") return null;
      if (job.event === "designPage") return announcements.page(tx, target, job, a?.key);
      if (!a || job.account !== a.key) return finish("configuration");
      const [cs, ps] = await tx.getAll(config, prefs(job.phone));
      const cfg = cs.data(),
        pref = ps.data();
      const consent =
        job.event === "design"
          ? pref?.designs === true && pref.designRev === job.rev && pref.designPhone === job.phone
          : pref?.enabled && pref.rev === job.rev;
      if (!consent || pref.userId !== job.userId) return finish("opted_out");
      const when = m.timing(job, cfg?.days || 3, time);
      if (typeof when === "number") {
        tx.update(target, { due: when });
        return null;
      }
      if (when !== "ready") return finish(when);
      if (!m.eligible(cfg, job.event, job.phone, a.key)) return finish("disabled");
      const user = (await tx.get(userRef(job.userId))).data();
      if (!userMatches(user, job.phone)) return finish("account_changed");
      let profile, grants, purchase;
      if (job.event === "profile") {
        profile = (await tx.get(ref("mlmprofiles", job.profileId))).data();
        if (
          m.mobile(profile?.mobile) !== job.phone ||
          String(profile?.companyId || profile?.company_id || "").trim() !== job.companyId
        )
          return finish("profile_changed");
      } else if (job.purchaseId) {
        const [pay, ent] = await tx.getAll(ref("paymentPurchases", job.purchaseId), ledger(job.phone));
        purchase = pay.data();
        const uid = uidFor(job.phone),
          record = ent.data();
        if (
          !m.isLive(purchase, uid, job.purchaseId) ||
          record?.uid !== uid ||
          record.mode !== "live" ||
          record.scope !== "app" ||
          record.appId !== "mlmlive"
        )
          return finish("inactive");
        grants = m.activeFor(job, record, time);
        if (!grants.length) return finish("inactive");
      }
      const extra = job.event === "design" ? await announcements.details(tx, job, cfg) : {};
      if (!extra) return finish("design_changed");
      let body;
      try {
        body = m.message(
          cfg.rules[job.event],
          { ...m.values(user, profile, grants, purchase), ...extra },
          job.phone,
          id,
        );
      } catch {
        return finish("missing_data");
      }
      tx.update(target, {
        state: "sending",
        attempts: job.attempts + 1,
        due: time + 300000,
        updatedMs: time,
      });
      return { body, attempt: job.attempts + 1 };
    });
    if (!payload) return;
    const result = await api.send(a, token, payload.body);
    await db.runTransaction(async (tx) => {
      const current = (await tx.get(target)).data(),
        time = now();
      if (current?.state !== "sending" || current.attempts !== payload.attempt) return;
      const retryAt = time + payload.attempt * 5 * 60000;
      if (result.state === "limited" && payload.attempt < 3 && retryAt < current.limit) {
        tx.update(target, { state: "waiting", due: retryAt, updatedMs: time });
      } else {
        tx.update(target, {
          ...result,
          ...terminal(result.state === "limited" ? "failed" : result.state, time),
        });
      }
    });
  }
  async function drain(token) {
    const deadline = now() + 175000;
    for (let batch = 0; batch < 15 && now() < deadline; batch++) {
      const due = await db
        .collection("_waJobs")
        .where("due", "<=", now())
        .orderBy("due")
        .limit(50)
        .get();
      if (!due.size) return;
      for (let i = 0; i < due.size && now() < deadline; i += 8) {
        await Promise.all(due.docs.slice(i, i + 8).map((d) => dispatch(d.id, token)));
      }
      if (due.size < 50) return;
    }
  }
  async function status(s, a) {
    const id = s.biz_opaque_callback_data,
      state = s.status;
    if (!/^[a-f0-9]{64}$/.test(id || "") || !["sent", "delivered", "read", "failed"].includes(state))
      return;
    await db.runTransaction(async (tx) => {
      const target = queue(id),
        j = (await tx.get(target)).data();
      if (
        !j ||
        a.key !== j.account ||
        m.mobile(s.recipient_id) !== j.phone ||
        !(phases[state] > phases[j.state]) ||
        (j.messageId && j.messageId !== s.id)
      )
        return;
      tx.update(target, {
        ...terminal(state, now()),
        messageId: String(s.id || ""),
        code: Number(s.errors?.[0]?.code) || 0,
      });
    });
  }
  async function webhook(body) {
    const a = api.account();
    if (!a || body.object !== "whatsapp_business_account") return;
    const updates = [];
    for (const item of body.entry || []) {
      if (String(item.id) !== a.waba) continue;
      for (const change of item.changes || []) {
        const v = change.value;
        if (change.field !== "messages" || String(v?.metadata?.phone_number_id) !== a.sender) continue;
        for (const msg of v.messages || []) {
          const phone = m.mobile(msg.from);
          if (!phone || !m.stop(msg)) continue;
          await db.runTransaction(async (tx) => {
            const target = prefs(phone),
              old = (await tx.get(target)).data();
            const at = (Number(msg.timestamp) + 1) * 1000 || now();
            const change = {};
            if (old?.enabled && at >= old.sinceMs)
              Object.assign(change, {
                enabled: false,
                source: "STOP",
                rev: revisions(),
                updatedMs: now(),
              });
            if (old?.designs && at >= old.designSince)
              Object.assign(change, {
                designs: false,
                designRev: revisions(),
                designPhone: FieldValue.delete(),
                designUpdatedMs: now(),
              });
            if (Object.keys(change).length) tx.update(target, change);
          });
        }
        for (const s of v.statuses || []) updates.push(s);
      }
    }
    for (let i = 0; i < updates.length; i += 12)
      await Promise.all(updates.slice(i, i + 12).map((s) => status(s, a)));
  }
  return { customer, panel, paid, created, dispatch, drain, webhook };
}
module.exports = service;
