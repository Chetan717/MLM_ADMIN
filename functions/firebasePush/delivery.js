const model = require("./pushAutomation");
const { expo, sendExpoPage, pushCode } = require("./expo");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
function createDelivery({ db, FieldValue, token, sendWeb, validExpo, settings }) {
  const devices = db.collection("_expoPushDevices"),
    pending = db.collection("_pushReceipts");
  const env = () => ({ EXPO_ACCESS_TOKEN: token() });
  async function invalidate(rows) {
    for (let i = 0; i < rows.length; i += 16)
      await Promise.all(
        rows.slice(i, i + 16).map(async (row) => {
          try {
            const ref = devices.doc(row.id),
              doc = await ref.get();
            if (doc.exists && doc.updateTime.toMillis() === row.at)
              await ref.update({ active: false }, { lastUpdateTime: doc.updateTime });
          } catch {
            console.warn("Stale device cleanup deferred");
          }
        }),
      );
  }
  async function receiptPage(rows, history) {
    if (!rows.length) return;
    const due = Date.now() + 900000;
    const page = pending.doc();
    await db.runTransaction(async (tx) => {
      const next = (await tx.get(settings)).data()?.nextReceipt;
      tx.create(page, { due, rows, attempts: 0, campaign: history.id });
      if (!next || next > due) tx.set(settings, { nextReceipt: due }, { merge: true });
    });
  }
  async function receipts(now) {
    const pages = await pending.where("due", "<=", now).orderBy("due").limit(8).get();
    for (const page of pages.docs) {
      const { rows, attempts = 0, campaign } = page.data();
      const data = await expo(env(), "getReceipts", { ids: rows.map((r) => r.ticket) }).catch(() => ({}));
      await invalidate(rows.filter((r) => data[r.ticket]?.details?.error === "DeviceNotRegistered"));
      const error = rows.map((r) => data[r.ticket]).find((t) => t?.status === "error");
      if (error && campaign)
        await db
          .collection("_pushCampaigns")
          .doc(campaign)
          .update({ receiptIssue: pushCode(error.details?.error) || "Delivery error" })
          .catch(() => {});
      const missing = rows.filter((r) => !data[r.ticket]);
      if (missing.length && attempts < 2)
        await page.ref.update({ rows: missing, attempts: attempts + 1, due: now + 1800000 });
      else await page.ref.delete();
    }
    await db.runTransaction(async (tx) => {
      const next = await tx.get(pending.orderBy("due").limit(1));
      tx.set(settings, { nextReceipt: next.docs[0]?.data()?.due || 0 }, { merge: true });
    });
  }
  async function dispatch(campaign, history, testOwner) {
    const totals = { targeted: 0, accepted: 0, rejected: 0, unknown: 0 };
    const start = Date.now();
    let cursor,
      nextExpo = 0,
      issue = "",
      halt = false,
      hint = "No linked device. Open the app and sign in again.";
    const note = (reason) => {
      issue ||= reason;
      if (/^Expo HTTP (401|403|429)\b/.test(reason)) halt = true;
    };
    for (;;) {
      if (Date.now() - start > 465000) {
        issue = "Time limit. Remaining devices not sent.";
        halt = true;
        break;
      }
      let q = devices.where("firebasePush4", "==", true);
      if (testOwner) q = q.where("owner", "==", testOwner);
      else {
        q = q.where("active", "==", true);
        if (campaign.design?.company) q = q.where("company", "==", model.companyKey(campaign.design.company));
      }
      const page = await (cursor ? q.startAfter(cursor) : q).limit(500).get();
      const native = [],
        web = [],
        issued = [],
        dead = [];
      for (const doc of page.docs) {
        const d = doc.data(),
          now = Date.now();
        if (!d.firebasePush4 || (testOwner && d.owner !== testOwner)) continue;
        if (!d.active) {
          hint = "Inactive device. Open the app.";
          continue;
        }
        if (testOwner && !(d.validUntil > now)) {
          hint = "Test login expired. Sign in again.";
          continue;
        }
        if (!model.allowed(campaign, d, now)) {
          hint = "Company mismatch. Try General Home.";
          continue;
        }
        totals.targeted++;
        const msg = model.message(campaign, d.validUntil > now ? d : { ...d, name: "" });
        if (!msg || !d.token || (d.platform !== "web" && !validExpo(d.token))) {
          totals.rejected++;
          note("Invalid token or payload");
          continue;
        }
        (d.platform === "web" ? web : native).push({ msg, id: doc.id, at: doc.updateTime.toMillis() });
      }
      for (const group of [native, web]) {
        const phone = group === native;
        for (let i = 0; i < group.length; i += 100) {
          if (halt) {
            totals.targeted -= group.length - i;
            break;
          }
          const batch = group.slice(i, i + 100),
            messages = batch.map((r) => r.msg);
          let results = [];
          if (phone) {
            if (Date.now() < nextExpo) await pause(nextExpo - Date.now());
            nextExpo = Date.now() + 400;
            results = await sendExpoPage(env(), messages, note);
          } else {
            try {
              results = (await sendWeb(messages)).responses;
            } catch {
              note("FCM transport error");
            }
          }
          batch.forEach(({ id, at }, j) => {
            const t = results[j];
            if (!t) {
              totals.unknown++;
              note("No provider confirmation");
              return;
            }
            if (phone ? t.status === "ok" : t.success) {
              totals.accepted++;
              if (phone && t.id) issued.push({ id, at, ticket: t.id });
            } else {
              totals.rejected++;
              const code = phone ? t.details?.error : t.error?.code;
              if (!t.diagnosed)
                note(
                  phone
                    ? pushCode(code) || "Expo rejected"
                    : "FCM " + (String(code || "error").match(/^messaging\/[a-z-]+$/)?.[0] || "error"),
                );
              if (code === "DeviceNotRegistered" || code === "messaging/registration-token-not-registered")
                dead.push({ id, at });
            }
          });
        }
      }
      await invalidate(dead);
      await receiptPage(issued, history).catch(() => note("Receipt tracking delayed"));
      if (halt || page.size < 500) break;
      cursor = page.docs.at(-1);
      await history.update({ ...totals, issue });
    }
    if (!totals.targeted && testOwner) {
      const diag = await db
        .collection("_panelLoginLimits")
        .doc("push-missing-" + testOwner)
        .get();
      issue =
        diag.data()?.until > Date.now()
          ? "App token missing. Check Android permission and native bridge."
          : hint;
    }
    const status = halt
      ? "Interrupted"
      : !totals.targeted
        ? "No devices"
        : totals.accepted === totals.targeted
          ? "Accepted"
          : totals.accepted
            ? "Partial"
            : totals.unknown
              ? "Unconfirmed"
              : "Failed";
    const out = { ...totals, status, issue };
    await history.update({ ...out, completedAt: FieldValue.serverTimestamp() });
    return out;
  }
  return { dispatch, receipts };
}
module.exports = { createDelivery };
