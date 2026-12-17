/* global require, module, console, fetch, setTimeout, AbortSignal */
const model = require("./pushAutomation");
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// A receipt batch contains only opaque ticket IDs, hashed device IDs and update
// times. Do not mark a re-registered device inactive based on an old ticket.
function createDelivery({ db, FieldValue, token, sendExpo, sendWeb, validExpo, settings }) {
  const devices = db.collection("_expoPushDevices");
  const pending = db.collection("_pushReceipts");

  async function invalidate(rows) {
    for (let i = 0; i < rows.length; i += 20) {
      await Promise.all(rows.slice(i, i + 20).map(async row => {
        try {
          const ref = devices.doc(row.id);
          const snapshot = await ref.get();
          if (snapshot.exists && snapshot.updateTime.toMillis() === row.at)
            await ref.update({ active: false }, { lastUpdateTime: snapshot.updateTime });
        } catch { console.warn("Push token cleanup deferred"); }
      }));
    }
  }

  async function queueReceipts(rows) {
    if (!rows.length) return;
    const due = Date.now() + 15 * 60000;
    const ref = pending.doc();
    await db.runTransaction(async tx => {
      const next = (await tx.get(settings)).data()?.nextReceipt;
      tx.set(ref, { due, rows, attempts: 0 });
      if (!next || next > due) tx.set(settings, { nextReceipt: due }, { merge: true });
    });
  }

  async function receipts(now) {
    // The clock reads this collection only when a batch is due.
    const pages = await pending.where("due", "<=", now).orderBy("due").limit(8).get();
    for (const page of pages.docs) {
      const { rows, attempts } = page.data();
      let remaining = rows;
      try {
        const response = await fetch("https://exp.host/--/api/v2/push/getReceipts", {
          method: "POST", signal: AbortSignal.timeout(8000),
          headers: { "content-type": "application/json", authorization: "Bearer " + token() },
          body: JSON.stringify({ ids: rows.map(r => r.ticket) }),
        });
        if (!response.ok) throw Error("Receipt check failed");
        const { data } = await response.json();
        await invalidate(rows.filter(r => data?.[r.ticket]?.details?.error === "DeviceNotRegistered"));
        remaining = rows.filter(r => !data?.[r.ticket]);
        const failures = rows.filter(r => data?.[r.ticket]?.status === "error");
        if (failures.length) console.warn("Expo receipt errors", failures.length, failures[0] && data[failures[0].ticket]?.details?.error);
      } catch { console.warn("Could not check Expo receipts"); }
      if (!remaining.length || attempts >= 2) await page.ref.delete();
      else await page.ref.update({ rows: remaining, attempts: attempts + 1, due: now + 1800000 });
    }
    await db.runTransaction(async tx => {
      const next = await tx.get(pending.orderBy("due").limit(1));
      tx.set(settings, { nextReceipt: next.docs[0]?.data()?.due || 0 }, { merge: true });
    });
  }

  async function dispatch(campaign, history, testOwner) {
    const totals = { targeted: 0, accepted: 0, rejected: 0, unknown: 0 };
    let cursor, nextExpo = 0;
    for (;;) {
      let query = devices.where("active", "==", true);
      if (testOwner) query = query.where("owner", "==", testOwner);
      if (campaign.design?.company) query = query.where("company", "==", model.companyKey(campaign.design.company));
      const page = await (cursor ? query.startAfter(cursor) : query).limit(500).get();
      if (!page.size) break;
      const expo = [], web = [], receipts = [], invalid = [];
      for (const doc of page.docs) {
        const d = doc.data();
        if (testOwner && (d.owner !== testOwner || !(d.validUntil > Date.now()))) continue;
        if (!model.allowed(campaign, d, Date.now())) continue;
        const msg = model.message(campaign, d.validUntil > Date.now() ? d : { ...d, name: "" });
        totals.targeted++;
        if (!msg || (d.platform !== "web" && !validExpo(d.token))) { totals.rejected++; continue; }
        (d.platform === "web" ? web : expo).push({ msg, id: doc.id, at: doc.updateTime.toMillis() });
      }
      for (const rows of [expo, web]) {
        for (let i = 0; i < rows.length; i += 100) {
          const batch = rows.slice(i, i + 100), messages = batch.map(r => r.msg);
          const native = rows === expo;
          if (native) {
            if (Date.now() < nextExpo) await pause(nextExpo - Date.now());
            nextExpo = Date.now() + 350;
          }
          let tickets;
          try {
            tickets = native ? await sendExpo(messages) : (await sendWeb(messages)).responses;
          } catch (error) {
            // A timeout after an upstream handoff is ambiguous. Do not replay a whole broadcast.
            console.error("Push batch failed", native ? "Expo" : "FCM", error?.code || "transport");
            totals.unknown += batch.length;
            continue;
          }
          batch.forEach(({ id, at }, j) => {
            const t = tickets[j];
            if (!t) { totals.unknown++; return; }
            if (native ? t.status === "ok" : t.success) {
              totals.accepted++;
              if (native && t.id) receipts.push({ id, at, ticket: t.id });
            } else {
              totals.rejected++;
              if (t.details?.error === "DeviceNotRegistered" ||
                  t.error?.code === "messaging/registration-token-not-registered") invalid.push({ id, at });
            }
          });
        }
      }
      await invalidate(invalid);
      await queueReceipts(receipts).catch(() => console.warn("Expo receipt queue unavailable"));
      if (page.size < 500) break;
      cursor = page.docs[page.docs.length - 1];
      await history.set(totals, { merge: true });
    }
    const status = totals.targeted === 0 ? "No eligible devices" :
      !totals.accepted ? "Failed" : totals.accepted === totals.targeted ? "Accepted" : "Partial";
    const result = { ...totals, status };
    await history.set({ ...result, completedAt: FieldValue.serverTimestamp() }, { merge: true });
    return result;
  }
  return { dispatch, receipts };
}
module.exports = { createDelivery };
