"use strict";
// No credentials or live requests. The integration test requires an explicit localhost emulator.
const test = require("node:test"),
  assert = require("node:assert/strict");
const { createHmac, randomBytes } = require("node:crypto");
const m = require("./model");
const graph = require("./graph");
const domain = require("../paymentDomain");
const phone = "9000000001",
  uid = "mobile_" + phone;
const parse = (s) => Date.parse(s + "+05:30");
const start = parse("2026-07-01T16:20:00");
const purchase = {
  id: "p1",
  orderId: "o1",
  uid,
  mobileNo: phone,
  paymentId: "payment",
  mode: "live",
  scope: "app",
  appId: "mlmlive",
  status: "paid",
  refundedPaise: 0,
  paidAtMs: start,
  plan: {
    serviceType: "combo",
    Type: "combo",
    downloads: 0,
    PlanName: "Plus",
    Day_value: 30,
    videoCredits: 3,
    unlimitedDownloads: true,
  },
  price: { totalPaise: 59900 },
};
const ledger = domain.nextEntitlement(null, purchase, start);
purchase.serviceGrants = ledger.grants;
const jobs = m.jobs(ledger.grants, start, true);
const tmpl = m.template({
  name: "account_update",
  id: "9876543210987654321",
  language: "en",
  category: "UTILITY",
  status: "APPROVED",
  components: [{ type: "BODY", text: "Hello {{1}}. Your account was updated." }],
});
const config = {
  scope: "pilot",
  pilot: phone,
  days: 3,
  rules: Object.fromEntries(m.events.map((event) => [event, { on: true, id: tmpl.id, map: ["name"] }])),
};
const account = { version: "v25.0", sender: "456789", waba: "123456", key: "123456/456789" };
test("five ID mappings, number normalization and mode gates", () => {
  const cfg = m.config(config, [tmpl], account.key, "revision");
  for (const key of m.events) {
    assert(m.eligible(cfg, key, phone, account.key));
    assert(!m.eligible(cfg, key, "9000000002", account.key));
    assert(!m.eligible({ ...cfg, scope: "off" }, key, phone, account.key));
    assert(!m.eligible(cfg, key, phone, "another-account"));
    assert(!m.eligible(undefined, key, phone, account.key));
    cfg.rules[key].on = false;
    assert(!m.eligible(cfg, key, phone, account.key));
  }
  assert.equal(m.mobile("+91" + phone), phone);
  assert.equal(m.mobile("1" + phone), "");
});
test("reject unpublished or incorrectly mapped templates", () => {
  assert.throws(() => m.config(config, [], account.key, "a"));
  assert.throws(() =>
    m.config(
      { ...config, rules: { signup: { ...config.rules.signup, map: ["company"] } } },
      [tmpl],
      account.key,
      "a",
    ),
  );
  assert(m.template({ status: "PENDING" }).problem);
  assert(
    m.template({
      status: "APPROVED",
      category: "UTILITY",
      components: [
        { type: "BODY", text: "Hello" },
        { type: "BUTTONS", buttons: [{ type: "URL", url: "https://example.org/{{1}}" }] },
      ],
    }).problem,
  );
});
test("send uses exact name and language, ordered parameters and opaque job key", () => {
  const cfg = m.config(config, [tmpl], account.key, "revision");
  const p = m.message(cfg.rules.signup, { name: "Foo" }, phone, "key");
  assert.equal(p.to, "91" + phone);
  assert.equal(p.biz_opaque_callback_data, "key");
  assert.deepEqual(p.template, {
    name: "account_update",
    language: { code: "en" },
    components: [{ type: "body", parameters: [{ type: "text", text: "Foo" }] }],
  });
});
test("named fields and media headers", () => {
  const t = m.template({
    name: "new_profile",
    id: "7",
    language: "hi",
    category: "UTILITY",
    status: "APPROVED",
    parameter_format: "NAMED",
    components: [
      { type: "HEADER", format: "IMAGE" },
      { type: "BODY", text: "Welcome {{client}} to {{business}}" },
    ],
  });
  const row = { id: t.id, on: true, map: ["name", "company"], mediaUrl: "https://example.org/wa.jpg" };
  const cfg = m.config({ ...config, rules: { profile: row } }, [t], account.key, "r");
  const x = m.message(cfg.rules.profile, m.values({ name: "Sam" }, { companyName: "AB" }), phone, "abc");
  assert.equal(x.template.components[0].parameters[0].image.link, row.mediaUrl);
  assert.equal(x.template.components[1].parameters[1].parameter_name, "business");
  assert.equal(x.template.components[1].parameters[1].text, "AB");
  row.mediaUrl = "http://example.org/foo";
  assert.throws(() => m.config({ ...config, rules: { profile: row } }, [t], account.key, "r"));
});
test("only verified live app payments qualify", () => {
  assert(m.isLive(purchase, uid, "p1"));
  for (const change of [
    { mode: "test" },
    { status: "cancelled" },
    { status: "failed" },
    { status: "pending" },
    { refundedPaise: 1 },
    { paymentId: "" },
    { uid: "another" },
    { scope: "company" },
  ])
    assert(!m.isLive({ ...purchase, ...change }, uid, "p1"));
});
test("real payment domain combo yields one activation and two reminders", () => {
  assert.deepEqual(
    jobs.map((j) => j.event),
    ["activated", "early", "last"],
  );
  assert.equal(m.jobs(ledger.grants, start, false).length, 2);
  assert.equal(m.values({ name: "A" }, null, ledger.grants, purchase).amount, "599.00");
  assert.equal(jobs[1].due, parse("2026-07-28T09:00:00"));
  assert.equal(jobs[2].due, parse("2026-07-31T09:00:00"));
  assert.equal(m.timing(jobs[1], 2, jobs[1].due), parse("2026-07-29T09:00:00"));
  assert.equal(m.timing(jobs[1], 3, jobs[1].due + m.DAY), "missed");
  assert.equal(m.timing(jobs[2], 2, jobs[2].end), "expired");
});
test("early expiry uses a pre-expiry send time in India", () => {
  assert.equal(m.when(parse("2026-07-03T00:00:00"), 0), parse("2026-07-02T09:00:00"));
  assert.equal(m.when(parse("2026-07-03T07:45:00"), 0), parse("2026-07-03T06:45:00"));
  assert.equal(m.when(parse("2026-07-03T00:30:00"), 0), parse("2026-07-03T00:00:00"));
});
test("revoked, renewed or used-up grants are filtered by service", () => {
  const [poster, video] = ledger.grants,
    q = jobs[1];
  assert.equal(
    m.activeFor(
      q,
      {
        grants: [
          { ...poster, revoked: true },
          { ...video, remainingCredits: 0 },
        ],
      },
      q.due,
    ).length,
    0,
  );
  assert.deepEqual(
    m.activeFor(
      q,
      {
        grants: [
          poster,
          video,
          { ...poster, purchaseId: "p2", startsAtMs: q.end, expiresAtMs: q.end + m.DAY },
        ],
      },
      q.due,
    ),
    [video],
  );
});
test("webhook HMAC fails closed and STOP covers quick replies", () => {
  const b = Buffer.from("{}"),
    sig = "sha256=" + createHmac("sha256", "secret").update(b).digest("hex");
  assert(m.signed(b, sig, "secret"));
  assert(!m.signed(b, sig, "bad"));
  assert(!m.signed(b, "sha256=xy", "secret"));
  assert(m.stop({ button: { payload: "STOP" } }));
  assert(m.stop({ text: { body: " बंद करें " } }));
  assert(!m.stop({ text: { body: "ok" } }));
});
test("simulated Graph sync uses sender verification, paging cursors and sanitized failures", async (t) => {
  let i = 0;
  const replies = [
    { data: [{ id: account.sender }] },
    { data: [], paging: { next: "https://invalid.example", cursors: { after: "after1" } } },
    { data: [{ ...tmpl, status: "APPROVED", components: [{ type: "BODY", text: "Body" }] }] },
    { messages: [{ id: "mid" }] },
    { error: { code: 4 } },
    { error: { code: 100 } },
  ];
  t.mock.method(global, "fetch", async (url, init) => {
    assert(url.startsWith("https://graph.facebook.com/v25.0/"));
    assert.equal(init.headers.Authorization, "Bearer test");
    if (i === 2) assert(url.includes("after=after1"));
    const status = [200, 200, 200, 200, 429, 400][i];
    if (!status) throw Error("timeout");
    return new Response(JSON.stringify(replies[i++]), { status });
  });
  assert.equal((await graph.sync(account, "test"))[0].id, tmpl.id);
  for (const state of ["accepted", "limited", "failed", "unknown"])
    assert.equal((await graph.send(account, "test", {})).state, state);
});
const emulator = /^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "");
test(
  "localhost Firestore – signup, profile, payment, scheduler, replay, STOP, opt-in, refund and delivery",
  { skip: !emulator, timeout: 60000 },
  async (t) => {
    const { initializeApp, deleteApp } = require("firebase-admin/app");
    const projectId = "demo-wa-" + randomBytes(6).toString("hex");
    const app = initializeApp({ projectId }, projectId);
    t.after(() => deleteApp(app));
    const db = require("firebase-admin/firestore").getFirestore(app);
    const sent = [];
    let now = Date.now();
    const api = {
      account: () => account,
      sync: async () => [tmpl],
      send: async (a, token, body) => {
        sent.push(body);
        return { state: "accepted", messageId: "mid" + sent.length };
      },
    };
    const svc = require("./service")({
      db,
      api,
      now: () => now,
      authenticatedMobile: (r) => r.auth.token.mobile,
      rateLimit: async () => {},
      requireMasterAdmin: async (r) => {
        if (r.auth.uid !== "owner") throw Error("Denied");
      },
    });
    const admin = (action, data = {}) =>
      svc.panel({ auth: { uid: "owner" }, data: { action, ...data } }, "mock");
    const customer = (action, data = {}) =>
      svc.customer({
        auth: { uid, token: { mobile: phone, auth_time: Math.floor(now / 1000) } },
        data: { action, ...data },
      });
    const msg = (v) =>
      svc.webhook({
        object: "whatsapp_business_account",
        entry: [
          {
            id: account.waba,
            changes: [
              { field: "messages", value: { metadata: { phone_number_id: account.sender }, ...v } },
            ],
          },
        ],
      });
    const queue = db.collection("_waJobs");
    const event = async (key) => (await queue.where("event", "==", key).get()).docs[0];
    await assert.rejects(svc.panel({ auth: { uid }, data: { action: "load" } }));
    assert.equal((await admin("load")).scope, "off");
    const info = await admin("sync");
    const save = { config, revision: info.revision, syncedMs: info.syncedMs };
    await admin("save", save);
    await assert.rejects(admin("save", save));
    const u = db.doc("users/u1");
    await u.set({ mobileNo: phone, isverified: true, name: "Test" });
    now = Date.now();
    assert.equal((await customer("get")).enabled, false);
    await assert.rejects(customer("signup", { userId: "other" }));
    await customer("signup", { userId: "u1" });
    await customer("signup", { userId: "u1" });
    const welcome = await event("signup");
    await Promise.all([svc.dispatch(welcome.id, "mock"), svc.dispatch(welcome.id, "mock")]);
    assert.equal(sent.length, 1);
    const status = { id: "mid1", recipient_id: "91" + phone, biz_opaque_callback_data: welcome.id };
    await msg({ statuses: [{ ...status, status: "delivered" }] });
    await msg({ statuses: [{ ...status, status: "sent" }] });
    assert.equal((await welcome.ref.get()).data().state, "delivered");
    const prof = db.doc("mlmprofiles/p");
    await prof.set({ mobile: phone, companyId: "c1", companyName: "Demo" });
    const snap = await prof.get();
    now = Date.now();
    await svc.created(snap);
    await svc.created(snap);
    await svc.drain("mock");
    assert.equal(sent.length, 2);
    const p = { ...purchase, paidAtMs: now },
      ent = domain.nextEntitlement(null, p, now);
    p.serviceGrants = ent.grants;
    await db.doc("paymentPurchases/p1").set(p);
    await db.doc("paymentEntitlements/" + domain.hash("live:" + uid + ":app:mlmlive")).set(ent);
    await svc.paid(null, p, p.id);
    await svc.paid(null, p, p.id);
    await svc.paid(p, p, p.id);
    await svc.drain("mock");
    assert.equal(sent.length, 3);
    assert.equal((await queue.get()).size, 5);
    const early = await event("early"),
      last = await event("last");
    now = early.data().due;
    await svc.drain("mock");
    assert.equal(sent.length, 4);
    await msg({
      messages: [{ from: "91" + phone, text: { body: "STOP" }, timestamp: Math.floor(now / 1000) }],
    });
    assert.equal((await customer("get")).enabled, false);
    now = last.data().due;
    await svc.drain("mock");
    assert.equal(sent.length, 4);
    assert.equal((await last.ref.get()).data().state, "opted_out");
    await customer("set", { enabled: true });
    const p2 = { ...p, id: "p2", paidAtMs: now };
    const ent2 = domain.nextEntitlement(null, p2, now);
    p2.serviceGrants = ent2.grants;
    await db.doc("paymentPurchases/p2").set({ ...p2, status: "refunded" });
    await db.doc("paymentEntitlements/" + domain.hash("live:" + uid + ":app:mlmlive")).set(ent2);
    await svc.paid(null, p2, "p2");
    await svc.drain("mock");
    assert.equal(sent.length, 4);
    assert.equal((await admin("load")).recent.length, 5);
    await admin("pause");
    assert.equal((await admin("load")).scope, "off");
    const p3 = { ...p, id: "p3", paidAtMs: now };
    const ent3 = domain.nextEntitlement(null, p3, now);
    p3.serviceGrants = ent3.grants;
    await db.doc("paymentPurchases/p3").set(p3);
    await db.doc("paymentEntitlements/" + domain.hash("live:" + uid + ":app:mlmlive")).set(ent3);
    await svc.paid(null, p3, "p3");
    await svc.drain("mock");
    assert.equal(sent.length, 4);
    await customer("set", { enabled: false });
    assert.equal((await customer("get")).enabled, false);
    const paused = await admin("load");
    await admin("save", {
      config: { ...config, days: 2 },
      revision: paused.revision,
      syncedMs: paused.syncedMs,
    });
    await customer("set", { enabled: true });
    assert.equal((await customer("get")).enabled, true);
    const future = m.jobs(ent3.grants, now, false);
    now = future[0].due;
    await svc.drain("mock");
    assert.equal(sent.length, 4);
    now += m.DAY;
    await svc.drain("mock");
    assert.equal(sent.length, 5);
    now = future[1].due;
    await svc.drain("mock");
    assert.equal(sent.length, 6);
    await svc.drain("mock");
    assert.equal(sent.length, 6);
  },
);
