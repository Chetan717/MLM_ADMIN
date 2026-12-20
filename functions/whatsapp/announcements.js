"use strict";
// A page only creates jobs. The existing sender owns all calls to Meta.
const { FieldPath, FieldValue, Timestamp } = require("firebase-admin/firestore");
const { HttpsError } = require("firebase-functions/v2/https");
const m = require("./model");
const push = require("../pushAutomation");
const PAGE = 56;
const fail = (message) => {
  throw new HttpsError("failed-precondition", message);
};
const profileCompany = (p) => String(p?.companyId || p?.company_id || "").trim();
function usable(cfg, account, revision) {
  const rule = cfg?.rules?.design;
  return (
    !!account &&
    !!revision &&
    cfg?.account === account &&
    cfg.revision === revision &&
    (cfg.scope === "live" || (cfg.scope === "pilot" && !!m.mobile(cfg.pilot))) &&
    rule?.on === true &&
    rule.template?.category === "MARKETING" &&
    !rule.template.problem
  );
}
function describe(snap) {
  const t = snap.data();
  if (!t || !["MLM", "General"].includes(t.MainType) || !push.safeId(t.SelectType)) return null;
  const d = push.designs([{ ...t, id: snap.id }], { mainType: t.MainType, type: t.SelectType }, "")[0];
  if (!d || (d.mainType === "MLM" && !String(d.company).trim())) return null;
  return {
    key: m.hash(
      JSON.stringify([
        d.template,
        d.mainType,
        d.type,
        d.company,
        d.graphic,
        d.picture,
        d.background,
        d.label,
      ]),
    ),
    company: d.company,
    values: {
      design: (d.label || d.type).replace(/[_{}]/g, " ").replace(/\s+/g, " ").trim(),
      link: push.destination("https://app.mlmlive.in", d).url,
    },
  };
}
module.exports = function announcements({ db, config, prefs, queue, now }) {
  const template = (id) => db.collection("mlmtemplate").doc(id);
  const pageRef = (id, cursor) => queue(m.hash("design-page:" + id + ":" + cursor));
  const recipient = (id, phone) => queue(m.hash("design-send:" + id + ":" + phone));

  async function begin(input, account) {
    if (!push.safeId(input.templateId))
      throw new HttpsError("invalid-argument", "Select a saved template.");
    return db.runTransaction(async (tx) => {
      const [cs, ts] = await tx.getAll(config, template(input.templateId));
      const cfg = cs.data(),
        design = describe(ts);
      if (!usable(cfg, account, input.revision))
        fail("WhatsApp settings changed or disabled. Refresh the sending mode.");
      if (!design) fail("Publish the template with a valid graphic first.");
      if (input.company !== design.company || input.mainType !== ts.data().MainType)
        fail("Template audience changed. Check the saved template before announcing it.");
      const start = now();
      const batch = m.hash(
        JSON.stringify([account, input.templateId, cfg.scope, cfg.scope === "pilot" ? cfg.pilot : ""]),
      );
      const root = pageRef(batch, "");
      const existing = (await tx.get(root)).data();
      if (existing)
        return { duplicate: true, count: existing.count, more: existing.more, state: existing.state };
      const job = {
        event: "designPage",
        templateId: input.templateId,
        batch,
        revision: cfg.revision,
        account,
        startedMs: start,
        limit: start + m.DAY,
        key: design.key,
        state: "waiting",
        cursor: "",
        due: start,
      };
      const result = await expand(tx, job, cfg, design);
      if (!result.more && !result.count) return result;
      tx.create(root, {
        ...job,
        ...result,
        state: "complete",
        due: null,
        purgeAt: Timestamp.fromMillis(start + 60 * m.DAY),
      });
      return result;
    });
  }

  async function expand(tx, job, cfg, design) {
    let docs;
    if (cfg.scope === "pilot") {
      docs = [await tx.get(prefs(cfg.pilot))];
    } else {
      let query = db.collection("_waPrefs").where("designs", "==", true).orderBy(FieldPath.documentId());
      if (job.cursor) query = query.startAfter(job.cursor);
      docs = (await tx.get(query.limit(PAGE + 1))).docs;
    }
    const more = docs.length > PAGE;
    const people = new Map();
    for (const doc of docs.slice(0, PAGE)) {
      const p = doc.data(),
        phone = m.mobile(p?.designPhone);
      if (
        phone &&
        p?.designs === true &&
        p.designRev &&
        p.designSince <= job.startedMs &&
        p.userId &&
        doc.id === prefs(phone).id &&
        m.eligible(cfg, "design", phone, job.account)
      ) {
        people.set(phone, { phone, rev: p.designRev, userId: p.userId });
      }
    }
    if (design.company && people.size) {
      // Query only opted-in numbers. Handle legacy local, numeric and international mobile fields.
      const phones = [...people.keys()];
      for (let i = 0; i < phones.length; i += 7) {
        const keys = phones.slice(i, i + 7).flatMap((p) => [p, Number(p), "91" + p, "+91" + p]);
        const rows = await tx.get(
          db
            .collection("mlmprofiles")
            .where("mobile", "in", keys)
            .select("mobile", "companyId", "company_id"),
        );
        for (const row of rows.docs) {
          const p = row.data(),
            person = people.get(m.mobile(p.mobile));
          if (person && profileCompany(p) === design.company) person.profileId = row.id;
        }
      }
      for (const [phone, p] of people) if (!p.profileId) people.delete(phone);
    }
    const refs = [...people.keys()].map((p) => recipient(job.templateId, p));
    const previous = refs.length ? await tx.getAll(...refs) : [];
    let count = 0;
    [...people.values()].forEach((p, i) => {
      if (previous[i].exists) return;
      tx.create(refs[i], {
        ...p,
        event: "design",
        companyId: design.company,
        templateId: job.templateId,
        revision: job.revision,
        designKey: job.key,
        account: job.account,
        state: "waiting",
        attempts: 0,
        due: now(),
        limit: job.limit,
      });
      count++;
    });
    if (more) {
      const cursor = docs[PAGE - 1].id;
      tx.create(pageRef(job.batch, cursor), { ...job, cursor, due: now() });
    }
    return { count, more };
  }
  async function page(tx, target, job, account) {
    const [cs, ts] = await tx.getAll(config, template(job.templateId));
    const cfg = cs.data(),
      design = describe(ts);
    const valid =
      now() < job.limit &&
      job.account === account &&
      usable(cfg, account, job.revision) &&
      design?.key === job.key;
    const result = valid ? await expand(tx, job, cfg, design) : {};
    tx.update(target, {
      ...result,
      state: valid ? "complete" : "cancelled",
      due: FieldValue.delete(),
      purgeAt: Timestamp.fromMillis(now() + 60 * m.DAY),
    });
    return null;
  }
  async function details(tx, job, cfg) {
    if (!usable(cfg, job.account, job.revision)) return null;
    const d = describe(await tx.get(template(job.templateId)));
    if (!d || d.key !== job.designKey || d.company !== job.companyId) return null;
    if (d.company) {
      if (!job.profileId) return null;
      const p = (await tx.get(db.collection("mlmprofiles").doc(job.profileId))).data();
      if (m.mobile(p?.mobile) !== job.phone || profileCompany(p) !== d.company) return null;
    }
    return d.values;
  }
  return { begin, page, details };
};
