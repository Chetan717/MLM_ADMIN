const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const { getMessaging } = require("firebase-admin/messaging");
const { createPushService } = require("./pushService");
const { createTransfer } = require("./transfer");
const expoToken = defineSecret("EXPO_ACCESS_TOKEN");
const transfer = defineSecret("PUSH_TRANSFER_KEY");
const projectId = "555505c6-41df-486d-b225-4d9832044425";
const validExpo = (t) =>
  typeof t === "string" && t.length <= 220 && /^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]$/.test(t);
const base = {
  region: "asia-south1",
  minInstances: 0,
  memory: "256MiB",
  cpu: "gcf_gen1",
  concurrency: 1,
  maxInstances: 3,
  timeoutSeconds: 60,
};
function build(deps) {
  const {
    db,
    FieldValue,
    rateLimit,
    hash,
    requireAssignedAdminTab,
    requireMasterAdmin,
    R2_FUNCTION_SECRETS,
  } = deps;
  const args = {
    ...deps,
    validExpo,
    HttpsError,
    projectId,
    origin: "https://app.mlmlive.in",
    token: () => expoToken.value(),
    sendWeb: (messages) => getMessaging().sendEach(messages),
    transferKey: () => transfer.value(),
  };
  const service = createPushService(args);
  const settings = service.settings,
    history = db.collection("_pushCampaigns"),
    devices = db.collection("_expoPushDevices");
  const importPage = createTransfer({ ...args, settings });
  const bad = (message) => {
    throw new HttpsError("failed-precondition", message);
  };
  const served = { ...base, cors: true };
  const registerExpoPushToken = onRequest(served, async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).json({ ok: false });
    const { token, platform, projectId: pid } = req.body || {};
    if (!validExpo(token) || pid !== projectId || !["android", "ios"].includes(platform))
      return res.status(422).json({ ok: false });
    try {
      const ref = devices.doc(hash("expo:" + token));
      const old = (await ref.get()).data();
      // Anonymous registration never undoes logout or takes over an existing owner.
      if (!old) {
        await rateLimit("push_new", req.ip || "unknown", 200, 600000);
        await ref
          .create({
            token,
            platform,
            projectId,
            active: true,
            nativeOnly4: true,
            firebasePush4: true,
            createdAt: FieldValue.serverTimestamp(),
            lastSeenAt: FieldValue.serverTimestamp(),
          })
          .catch((e) => {
            if (e.code !== 6) throw e;
          });
      }
      return res.json({ ok: true });
    } catch (e) {
      return res.status(e.code === "resource-exhausted" ? 429 : 503).json({ ok: false });
    }
  });
  const syncCustomerPushDevice = onCall(served, async (r) => {
    const uid = r.auth?.uid;
    if (r.data?.noBridge === true) {
      if (!/^mobile_\d{10}$/.test(uid) || r.auth?.token?.actorType)
        throw new HttpsError("unauthenticated", "Customer login required.");
      await rateLimit("missing_push", uid, 4, 3600000);
      await db
        .collection("_panelLoginLimits")
        .doc("push-missing-" + hash(uid))
        .set({ until: Date.now() + 86400000 });
      return { ok: true };
    }
    return service.sync(r);
  });
  async function handle(r) {
    const { action, input = {} } = r.data || {};
    const master = ["import", "live", "pause", "panelDeletePushCampaigns"].includes(action);
    const session = master
      ? await requireMasterAdmin(r)
      : await requireAssignedAdminTab(r, "notifications", "Notification access is required.");
    if (r.auth.token.actorType === "subuser") {
      const claims = r.auth.token;
      if (!claims.adminId) throw new HttpsError("permission-denied", "Invalid admin.");
      const m = (await db.collection("adminuser").doc(claims.adminId).get()).data();
      if (
        !m?.active ||
        m.ownerAdminId !== claims.ownerAdminId ||
        !Array.isArray(m.assigntab) ||
        !m.assigntab.includes("notifications")
      )
        throw new HttpsError("permission-denied", "Notifications access was removed.");
    }
    if (action === "import") return importPage();
    if (action === "pause") {
      await settings.set({ firebaseLive: false }, { merge: true });
      return { live: false };
    }
    if (action === "live") {
      if (input.confirmed !== true) bad("Confirm phone delivery first.");
      await db.runTransaction(async (tx) => {
        const cfg = (await tx.get(settings)).data();
        if (!cfg?.importDone || !(cfg.testAt > Date.now() - 86400000))
          bad("Complete import and send a one-account test first.");
        if (!cfg.firebaseLive) tx.update(settings, { firebaseLive: true, liveSince: Date.now() });
      });
      return { live: true };
    }
    if (action === "panelPushOverview") {
      const [s, p, count] = await Promise.all([
        settings.get(),
        history.orderBy("createdAt", "desc").limit(20).get(),
        devices.where("firebasePush4", "==", true).where("active", "==", true).count().get(),
      ]);
      const c = s.data() || {};
      return {
        deviceCount: count.data().count,
        schedules: service.visibleRules(s),
        greetingCalendar: service.greetingCalendar,
        fb: {
          done: !!c.importDone,
          live: c.firebaseLive === true,
          scanned: c.importScanned || 0,
          canActivate: c.testAt > Date.now() - 86400000,
        },
        campaigns: p.docs.map((d) => {
          const { work, ...v } = d.data();
          return {
            ...v,
            id: d.id,
            createdAt: v.createdAt?.toMillis?.() || Number(v.createdAt) || 0,
            status: [v.status, v.issue, v.receiptIssue && "Receipt " + v.receiptIssue]
              .filter(Boolean)
              .join(" · "),
          };
        }),
      };
    }
    if (action === "panelDeletePushCampaigns") {
      const ids = [...new Set(Array.isArray(input.campaignIds) ? input.campaignIds : [])];
      if (
        input.clearAll !== true &&
        (!ids.length ||
          ids.length > 50 ||
          ids.some((id) => typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,170}$/.test(id)))
      )
        bad("Select recent notifications.");
      let deletedCount = 0,
        after;
      do {
        let docs;
        if (input.clearAll === true) {
          const q = history.orderBy("__name__").limit(250);
          docs = (await (after ? q.startAfter(after) : q).get()).docs;
        } else docs = await db.getAll(...ids.map((id) => history.doc(id)));
        if (!docs.length) break;
        const remove = docs.filter((d) => d.exists && !["Sending", "Queued"].includes(d.data().status));
        if (remove.length) {
          const batch = db.batch();
          for (const d of remove) batch.delete(d.ref);
          await batch.commit();
          deletedCount += remove.length;
        }
        after = docs.at(-1);
        if (!input.clearAll || docs.length < 250) break;
      } while (true);
      return { deletedCount };
    }
    if (action === "panelPushDesigns") return service.list(input);
    if (action === "panelPushCompanies") {
      const rows = await db.collection("mlmcomp").select("name", "companyName").get();
      return {
        items: rows.docs.map((d) => ({ id: d.id, name: d.data().name || d.data().companyName || d.id })),
      };
    }
    const cfg = (await settings.get()).data() || {};
    if (action === "panelSavePushSchedule") {
      if (!cfg.importDone) bad("Finish device and schedule import first.");
      await rateLimit("push_change", r.auth.uid, 80, 3600000);
      return service.save(input);
    }
    if (action === "panelSendPushNotification") {
      if (input.testOnly !== true && (!cfg.importDone || cfg.firebaseLive !== true))
        bad("Only one-account tests are enabled.");
      if (input.testOnly !== true && input.testOnly !== false) bad("Specify the test switch.");
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(input.requestId || "")) bad("Refresh and retry with a request ID.");
      await rateLimit("admin_push_send", r.auth.uid, 20, 3600000);
      const out = await service.manual(
        { auth: r.auth, data: input },
        { createdByUid: r.auth.uid, createdByName: r.auth.token.name || session.data?.actorName || "Admin" },
      );
      if (input.testOnly === true && out.accepted > 0)
        await settings.set({ testAt: Date.now() }, { merge: true });
      return out;
    }
    throw new HttpsError("invalid-argument", "Unknown notification action.");
  }
  const panelFirebasePush = onCall(
    {
      ...served,
      timeoutSeconds: 540,
      maxInstances: 1,
      memory: "512MiB",
      secrets: [expoToken, transfer, ...R2_FUNCTION_SECRETS],
    },
    handle,
  );
  const sendDailyPushNotifications = onSchedule(
    {
      ...base,
      maxInstances: 1,
      memory: "512MiB",
      timeoutSeconds: 540,
      secrets: [expoToken, ...R2_FUNCTION_SECRETS],
      schedule: "* * * * *",
      timeZone: "Asia/Kolkata",
      retryCount: 0,
    },
    () => service.tick(),
  );
  return { registerExpoPushToken, syncCustomerPushDevice, panelFirebasePush, sendDailyPushNotifications };
}
module.exports = build;
