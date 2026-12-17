/* global require, module, console */
const m = require("./pushAutomation");
const { createDelivery } = require("./pushDelivery");

function createPushService(deps) {
  const { db, FieldValue, HttpsError, origin, readCatalogJson, catalogKey, templateQuery,
    authenticatedMobile, hash, validExpo, rateLimit, projectId, serializeTemplate } = deps;
  const settings = db.collection("_pushSettings").doc("daily");
  const history = db.collection("_pushCampaigns");
  const delivery = createDelivery({ ...deps, settings });
  const nowStamp = () => FieldValue.serverTimestamp();
  const invalid = msg => { throw new HttpsError("invalid-argument", msg); };
  const parse = (fn, ...args) => {
    try { return fn(...args); } catch (err) { return invalid(err.message); }
  };
  const visibleRules = snapshot => (snapshot.data()?.rules || []).map(({ rotation, changedAt, ...publicRule }) => publicRule);

  async function sync(request) {
    const { token, platform, binding, remove, companyId } = request.data || {};
    const web = platform === "web";
    if (typeof token !== "string" || (web ? !/^[\w:-]{40,1200}$/.test(token) :
        !validExpo(token) || token.length > 220 || !["android", "ios"].includes(platform)) ||
        !/^[a-f0-9]{48}$/.test(binding || "")) invalid("Invalid device.");
    const ref = db.collection("_expoPushDevices").doc(hash((web ? "web:" : "expo:") + token));
    if (remove === true) {
      // A random, installation-local revocation key also works after Firebase sign-out.
      // A stale logout can never revoke a newer session's binding.
      await db.runTransaction(async tx => {
        const doc = await tx.get(ref);
        if (doc.data()?.binding !== hash(binding)) return;
        tx.update(ref, { name: "", owner: "", company: "", active: false,
          binding: FieldValue.delete(), validUntil: 0 });
      });
      return { ok: true };
    }
    const mobile = authenticatedMobile(request);
    if (!request.auth?.uid || !mobile || request.auth.uid !== "mobile_" + mobile || request.auth.token.actorType)
      throw new HttpsError("unauthenticated", "Customer login required.");
    const claim = request.auth.token;
    const validUntil = Math.min(Number(claim.auth_time), Number(claim.membershipSourceAuthTime ?? claim.auth_time)) * 1000 + 7 * 86400000;
    if (!Number.isFinite(validUntil) || validUntil <= Date.now())
      throw new HttpsError("unauthenticated", "Please sign in again.");
    await rateLimit("push_bind", request.auth.uid, 30, 3600000);
    const [user, profiles, existing] = await Promise.all([
      db.collection("users").where("mobileNo", "in", [mobile, Number(mobile), "91" + mobile, "+91" + mobile]).limit(1).get(),
      companyId ? db.collection("mlmprofiles").where("mobile", "==", mobile).limit(5).get() : null,
      ref.get(),
    ]);
    if (!web && (!existing.exists || existing.data().projectId !== projectId))
      throw new HttpsError("failed-precondition", "Register the app device first.");
    const profile = profiles?.docs.map(d => d.data()).find(p => (p.companyId || p.company_id) === companyId);
    const name = m.text(user.docs[0]?.data()?.name || claim.name, 48).replace(/\s+/g, " ");
    await ref.set({ platform, token, owner: hash(request.auth.uid), active: true, validUntil,
      name, company: m.companyKey(profile?.companyId || profile?.company_id),
      binding: hash(binding), lastSeenAt: nowStamp(),
      ...(!existing.exists ? { createdAt: nowStamp() } : {}) }, { merge: true });
    return { ok: true };
  }

  async function pool(rule, day) {
    const { type, mainType, company } = rule;
    const date = type === "Festival" ? day : "";
    const key = mainType === "MLM" ? company && catalogKey.mlm(company, type) :
      date ? catalogKey.festival(date) : catalogKey.general(type);
    if (key) {
      try {
        const catalog = await readCatalogJson(key);
        if (Array.isArray(catalog?.items)) return m.designs(catalog.items, rule, day);
      } catch { console.warn("Push catalog unavailable, using published templates"); }
    }
    return m.designs(await templateQuery({ mainType, type, company, date }), rule, day);
  }
  async function list(data) {
    const rule = parse(m.source, data);
    if (rule.mainType === "MLM" && !rule.company) invalid("Select a company.");
    const day = rule.type === "Festival" ? m.dateOnly(data.date) || m.india().day : "";
    const items = await pool(rule, day);
    return { items: items.map(({ background, picture, ...item }) => item), date: day };
  }
  async function save(input) {
    if (!m.safeId(input?.id)) invalid("Invalid schedule ID.");
    const rule = input.remove === true ? null : parse(m.normalize, input, true);
    if (rule) prepare(rule);
    if (rule?.enabled && rule.kind === "template" && rule.picks.length) {
      const seen = new Map();
      for (const pick of rule.picks) {
        if (!seen.has(pick.template)) seen.set(pick.template, db.collection("mlmtemplate").doc(pick.template).get());
      }
      const documents = await Promise.all([...seen.values()]);
      const available = m.designs(documents.filter(d => d.exists).map(d => serializeTemplate(d.id, d.data())), rule, "");
      if (rule.enabled && !rule.picks.every(p => available.some(g => p.template === g.template && p.graphic === g.graphic)))
        invalid("A selected design is no longer published. Reset to auto or choose another.");
      for (const item of available) prepare(rule, item);
    }
    return db.runTransaction(async tx => {
      const current = (await tx.get(settings)).data()?.rules || [];
      const old = current.find(r => r.id === input.id);
      if ((old?.revision || 0) !== (input.revision || 0))
        throw new HttpsError("aborted", "This schedule changed. Refresh and retry.");
      const rules = current.filter(r => r.id !== input.id);
      if (rule) {
        const samePool = old && old.type === rule.type && old.mainType === rule.mainType &&
          old.company === rule.company && JSON.stringify(old.picks) === JSON.stringify(rule.picks);
        rules.push({ ...rule, revision: (old?.revision || 0) + 1, changedAt: Date.now(),
          rotation: samePool ? old.rotation || null : null, lastDay: old?.lastDay || "",
          lastStatus: old?.lastStatus || "" });
      }
      if (rules.length > 20) invalid("Up to 20 daily schedules are supported.");
      tx.set(settings, { rules }, { merge: true });
      return { ok: true };
    });
  }

  function prepare(rule, design) {
    const campaign = { title: rule.title, body: rule.body, imageUrl: rule.imageUrl || "",
      ...m.destination(origin, design), ...(design ? { design } : {}) };
    if (!m.message(campaign, { name: "अ".repeat(48), token: "x".repeat(200) }))
      invalid("Shorten the message or choose a shorter image URL.");
    return campaign;
  }
  // Check the chosen document against Firestore before sending, even if the CDN
  // has not received a recent deactivation. Never accept a client-supplied target URL.
  async function published(rule, pick, day) {
    const doc = await db.collection("mlmtemplate").doc(pick.template).get();
    if (!doc.exists) return null;
    return m.designs([serializeTemplate(doc.id, doc.data())], { ...rule, picks: [pick] }, day)[0] || null;
  }
  async function deliver(rule, design, ref, actor, testOwner) {
    const campaign = prepare(rule, design);
    const { design: ignored, ...info } = campaign;
    try {
      await ref.create({ ...info, ...actor, status: "Sending", targeted: 0, accepted: 0,
        rejected: 0, createdAt: nowStamp(), ...(design ? { designLabel: design.label } : {}) });
    } catch (err) {
      if (err.code === 6) throw new HttpsError("already-exists", "Already submitted. Check recent notifications.");
      throw err;
    }
    try { return await delivery.dispatch(campaign, ref, testOwner); }
    catch (error) {
      await ref.set({ status: "Interrupted", completedAt: nowStamp() }, { merge: true });
      throw error;
    }
  }
  async function manual(request, actor) {
    const rule = parse(m.normalize, request.data, false);
    const design = rule.kind === "template" ? await published(rule, rule.picks[0], "") : null;
    if (rule.kind === "template" && !design) invalid("This graphic is no longer published. Choose another.");
    const id = request.data?.requestId;
    const ref = m.safeId(id) ? history.doc(hash(request.auth.uid + ":" + id)) : history.doc();
    if (request.data.testOnly !== true && (request.data.testMobile || request.data.url === "about:blank"))
      invalid("Choose test mode and enter the login number.");
    if (request.data.testOnly === true) {
      const number = String(request.data.testMobile || "").trim();
      if (!/^\d{10}$/.test(number)) invalid("Enter the 10-digit login number for this test.");
      return deliver(rule, design, ref, { ...actor, testOnly: true }, hash("mobile_" + number));
    }
    return deliver(rule, design, ref, actor);
  }
  async function daily(id, now) {
    const job = await db.runTransaction(async tx => {
      const rules = (await tx.get(settings)).data()?.rules || [];
      const rule = rules.find(r => r.id === id);
      const day = rule && m.dueDay(rule, now);
      if (!day) return null;
      rule.lastDay = day;
      rule.lastStatus = "Sending";
      tx.update(settings, { rules });
      return { rule, day };
    });
    if (!job) return;
    const { rule, day } = job;
    const ref = history.doc("auto-" + id + "-" + day);
    const actor = { scheduleId: id, scheduledTime: rule.time, createdByName: "Daily schedule" };
    let status = "Failed", selection, started = false;
    try {
      if (rule.kind === "template") {
        let items = await pool(rule, day);
        // Bounded retries for a stale catalog. Never substitute a different type/date.
        for (let i = 0; i < 4 && items.length; i++) {
          const candidate = m.rotate(items, rule, day);
          const live = await published(rule, candidate.choice, day);
          if (live) { selection = { ...candidate, choice: live }; break; }
          items = items.filter(item => item !== candidate.choice);
        }
      }
      if (rule.kind === "template" && !selection) {
        status = rule.type === "Festival" ? "Skipped · No festival design for " + day : "Skipped · No active design";
      } else {
        started = true;
        status = (await deliver(rule, selection?.choice, ref, actor)).status;
      }
    } catch (e) {
      console.error("Daily push failed", id, e?.code || "dispatch");
      status = e?.code === "invalid-argument" ? "Failed · " + e.message : "Failed · Check function logs";
    }
    if (!started || status.startsWith("Failed ·")) {
      await ref.create({ ...actor, title: rule.title, body: rule.body, createdAt: nowStamp(),
        targeted: 0, accepted: 0, rejected: 0, status }).catch(e => { if (e.code !== 6) throw e; });
    }
    await db.runTransaction(async tx => {
      const rules = (await tx.get(settings)).data()?.rules || [];
      const current = rules.find(r => r.id === id && r.lastDay === day);
      if (!current) return;
      current.lastStatus = status;
      if (selection && current.revision === rule.revision && ["Accepted", "Partial"].includes(status))
        current.rotation = selection.rotation;
      tx.update(settings, { rules });
    });
  }
  async function tick(now = Date.now()) {
    const state = (await settings.get()).data() || {};
    for (const rule of state.rules || []) {
      if (m.dueDay(rule, now)) {
        try { await daily(rule.id, now); } catch (e) { console.error("Push scheduler error", rule.id, e?.code); }
      }
    }
    if (state.nextReceipt && state.nextReceipt <= now) await delivery.receipts(now);
  }
  return { settings, visibleRules, sync, list, save, manual, tick };
}
module.exports = { createPushService };
