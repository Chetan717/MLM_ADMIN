const SRC = "https://mlmlive-alerts.mlmboosterapp.workers.dev/firebasePushSource";
function createTransfer({ db, hash, projectId, validExpo, HttpsError, settings, transferKey }) {
  const fail = (message) => {
    throw new HttpsError("failed-precondition", message);
  };
  async function page() {
    const before = (await settings.get()).data() || {};
    if (before.importDone) return { done: true, total: before.importCount };
    const cursor = before.importCursor || "";
    const key = transferKey();
    if (!key || key.length < 32) fail("Use a separate 32+ character PUSH_TRANSFER_KEY.");
    const res = await fetch(SRC, {
      method: "POST",
      redirect: "error",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ cursor }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) fail("Push transfer HTTP " + res.status + ". Check Worker version and PUSH_TRANSFER_KEY.");
    const source = await res.json();
    if (
      source?.kind !== "push-v4" ||
      !Array.isArray(source.items) ||
      source.items.length > 200 ||
      typeof source.more !== "boolean" ||
      (source.more && !source.items.length) ||
      (!cursor && (!Array.isArray(source.rules) || source.rules.length > 20))
    )
      fail("Unexpected transfer format. Keep broadcasts off.");
    let last = cursor;
    const rows = source.items
      .map(({ id, device: d }) => {
        if (!/^[a-f0-9]{64}$/.test(id) || id <= last)
          fail("Device key mismatch. Check source before switching.");
        last = id;
        const web = d.platform === "web";
        if (!d.active) return { ref: db.collection("_expoPushDevices").doc(id), v: null };
        if (
          typeof d.token !== "string" ||
          d.token.length > 1200 ||
          id !== hash((web ? "web:" : "expo:") + d.token) ||
          (web
            ? !/^[\w:-]{40,1200}$/.test(d.token)
            : !validExpo(d.token) ||
              !["ios", "android"].includes(d.platform) ||
              (d.projectId && d.projectId !== projectId))
        )
          return null;
        const linked = /^[a-f0-9]{64}$/.test(d.owner || "") && /^[a-f0-9]{64}$/.test(d.binding || "");
        const v = {
          firebasePush4: true,
          token: d.token,
          platform: d.platform,
          projectId,
          active: true,
          owner: linked ? d.owner : "",
          company: linked ? String(d.company || "") : "",
          name: linked ? String(d.name || "").slice(0, 64) : "",
          validUntil: linked && Number.isFinite(d.validUntil) ? d.validUntil : 0,
          ...(linked ? { binding: d.binding } : {}),
        };
        return { ref: db.collection("_expoPushDevices").doc(id), v };
      })
      .filter(Boolean);
    return db.runTransaction(async (tx) => {
      const state = (await tx.get(settings)).data() || {};
      if (state.importDone || (state.importCursor || "") !== cursor)
        return { done: !!state.importDone, total: state.importCount || 0 };
      const old = rows.length ? await tx.getAll(...rows.map((r) => r.ref)) : [];
      let imported = 0;
      for (let i = 0; i < rows.length; i++) {
        const prev = old[i].data(),
          { ref, v } = rows[i];
        // New signed-in Firebase bindings or revocations always win over snapshot data.
        if (prev?.firebasePush4 && !prev.nativeOnly4) continue;
        if (!v || (v.binding && prev?.firebaseLogout === v.binding)) {
          if (prev?.nativeOnly4 || prev?.firebaseLogout)
            tx.set(
              ref,
              {
                active: false,
                firebasePush4: true,
                nativeOnly4: false,
                company: "",
                name: "",
                owner: "",
                validUntil: 0,
              },
              { merge: true },
            );
          continue;
        }
        v.nativeOnly4 = false;
        tx.set(ref, v, { merge: true });
        imported++;
      }
      const total = (state.importCount || 0) + imported;
      const update = {
        importCursor: last,
        importDone: !source.more,
        importCount: total,
        importScanned: (state.importScanned || 0) + source.items.length,
        firebaseLive: false,
      };
      if (!cursor) {
        if (state.rules?.length)
          tx.set(settings.parent.doc("beforeFirebasePush4"), { rules: state.rules }, { merge: true });
        update.rules = source.rules;
        update.nextReceipt = Date.now();
      }
      tx.set(settings, update, { merge: true });
      return { done: update.importDone, total, scanned: update.importScanned };
    });
  }
  return page;
}
module.exports = { createTransfer };
