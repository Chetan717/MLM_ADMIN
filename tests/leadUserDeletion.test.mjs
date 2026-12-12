import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createLeadUserDeletion } = require("../functions/leadUserDeletion.js");
const first = { id: "u1", mobile: "9000000001" };
const second = { id: "u2", mobile: "9000000002" };
const both = [first, second];

// Entirely in memory. Never call any real Auth or Firestore method.
function fixture() {
  const store = new Map();
  const accounts = new Map();
  let version = 0;
  function put(path, data) {
    store.set(path, { data, updateTime: { seconds: 1, nanoseconds: ++version } });
  }
  for (const { id, mobile } of both) {
    put("users/" + id, { name: id, mobileNo: mobile, password: "private-pin" });
    put("mlmprofiles/" + id, { mobile });
    put("leadmanagement/" + mobile, { mobile, notes: "private-note" });
    put("_authSessions/" + id, { payload: { mobile, userId: id } });
    const uid = "mobile_" + mobile;
    put("_membershipHandoffs/" + uid, { uid });
    put("subscription/" + id, { mobileNo: mobile });
    put("paymentOrders/" + id, { mobileNo: mobile });
    const account = { uid, disabled: false, metadata: { creationTime: "01 Jan 2025" } };
    accounts.set(uid, account);
  }
  put("mlmprofiles/p3", { mobileNo: Number(first.mobile), uid: "mobile_" + first.mobile });
  put("mlmprofiles/p4", { mobile: first.mobile, mobileNo: first.mobile });
  const doc = path => ({
    path,
    get() {
      const row = store.get(path);
      return Promise.resolve({ id: path.split("/")[1], ref: doc(path), exists: !!row,
        data: () => row?.data, updateTime: row?.updateTime });
    },
  });
  const db = {
    collection(name) {
      return {
        doc: id => doc(name + "/" + id),
        where(field, op, list) {
          assert.equal(op, "in");
          return { limit: cap => ({ async get() {
            const matches = [...store].filter(([path, row]) =>
              path.startsWith(name + "/") && list.includes(field.split(".").reduce((d, k) => d?.[k], row.data)));
            return { docs: await Promise.all(matches.slice(0, cap).map(([path]) => doc(path).get())) };
          } }) };
        },
      };
    },
    async runTransaction(fn) {
      const writes = [];
      await fn({ get: target => target.get(), delete: ref => writes.push(ref.path) });
      if (db.fail) throw new Error("commit failed");
      for (const path of writes) store.delete(path);
    },
  };
  const auth = {
    async getUser(uid) {
      if (!accounts.has(uid)) throw Object.assign(new Error(), { code: "auth/user-not-found" });
      return accounts.get(uid);
    },
    async deleteUser(uid) {
      if (auth.fail === uid) throw new Error("Auth unavailable");
      accounts.delete(uid);
      auth.afterDelete?.(uid);
    },
  };
  const handler = createLeadUserDeletion({ db, auth, requireMasterAdmin: async request => {
    if (request.auth.uid === "staff") throw new Error("permission denied");
  } });
  const call = (data, uid = "owner") => handler({ auth: { uid }, data });
  const preview = (users = both) => call({ action: "preview", users });
  const confirm = ({ results, expiresAt }) => ({ action: "delete", expiresAt,
    confirmation: "DELETE " + results.length, users: results.map(({ id, mobile, version }) => ({ id, mobile, version })) });
  return { db, auth, store, put, accounts, call, preview, confirm };
}

test("only owner may preview or delete, including via direct calls", async () => {
  const { call, confirm, preview, accounts } = fixture();
  await assert.rejects(call({ action: "preview", users: both }, "staff"), /permission denied/);
  await assert.rejects(call(confirm(await preview()), "staff"), /permission denied/);
  assert.equal(accounts.size, 2);
  // Verify the real callable rejects an anonymous user before attempting a database read.
  const { panelDeleteLeadUsers } = require("../functions/index.js");
  await assert.rejects(panelDeleteLeadUsers.run({ data: { action: "preview", users: both } }),
    { code: "unauthenticated" });
});

test("preview is read-only, deduplicates profiles, exposes no secrets, confirms exact selection", async () => {
  const { call, confirm, preview, accounts, store } = fixture();
  const before = [...store.keys()];
  const p = await preview();
  assert.deepEqual(p.results.map(r => r.profiles), [3, 1]);
  assert.doesNotMatch(JSON.stringify(p), /private-pin|private-note/);
  const cmd = confirm(p);
  for (const confirmation of ["", "DELETE", "DELETE 1", "delete 2"]) {
    await assert.rejects(call({ ...cmd, confirmation }), { code: "failed-precondition" });
  }
  await assert.rejects(call({ ...cmd, expiresAt: Date.now() - 1 }), { code: "failed-precondition" });
  assert.ok((await call(cmd, "another-owner")).results.every(row => row.error));
  assert.ok((await call({ ...cmd, users: cmd.users.slice(1), confirmation: "DELETE 1" })).results[0].error);
  assert.deepEqual([...store.keys()], before);
  assert.equal(accounts.size, 2);
});

test("deletes only the selected user, all linked profiles, notes, OTP sessions, handoff and login", async () => {
  const { call, confirm, preview, accounts, store } = fixture();
  const cmd = confirm(await preview([first]));
  const { results } = await call(cmd);
  assert.equal(results[0].deleted, true);
  assert.deepEqual([...store.keys()], ["subscription/u1", "paymentOrders/u1", "users/u2", "mlmprofiles/u2",
    "leadmanagement/" + second.mobile, "_authSessions/u2", "_membershipHandoffs/mobile_" + second.mobile,
    "subscription/u2", "paymentOrders/u2"]);
  assert.deepEqual([...accounts.keys()], ["mobile_" + second.mobile]);
  assert.ok((await call(cmd)).results[0].error);
});

test("multi-delete handles missing legacy login and numeric mobile fields", async () => {
  const { call, confirm, preview, accounts, put, store } = fixture();
  accounts.delete("mobile_" + first.mobile);
  put("users/u2", { phone: Number(second.mobile) });
  const { results } = await call(confirm(await preview()));
  assert.ok(results.every(r => r.deleted));
  assert.equal(accounts.size, 0);
  assert.equal(store.size, 4);
});

test("rejects invalid IDs, duplicate IDs, oversized selection and wrong mobile", async () => {
  const { preview, accounts } = fixture();
  for (const users of [[], [first, first], Array(101).fill(first), [{ ...first, id: "p/q" }],
    [{ ...first, mobile: "8" }]]) {
    await assert.rejects(preview(users), { code: "invalid-argument" });
  }
  assert.ok((await preview([{ ...first, mobile: second.mobile }])).results[0].error);
  assert.equal(accounts.size, 2);
});

test("blocks ambiguous numbers and foreign profile, login or session ownership", async () => {
  for (const mutate of [
    f => f.put("users/duplicate", { mobile: Number(first.mobile) }),
    f => f.put("mlmprofiles/p3", { mobile: first.mobile, userId: "u2" }),
    f => f.put("_authSessions/u1", { payload: { mobile: first.mobile, userId: "u2" } }),
    f => { f.accounts.get("mobile_" + first.mobile).customClaims = { panel: "admin" }; },
    f => { f.accounts.get("mobile_" + first.mobile).phoneNumber = "+91" + second.mobile; },
  ]) {
    const f = fixture();
    mutate(f);
    assert.ok((await f.preview([first])).results[0].error);
    assert.equal(f.accounts.size, 2);
  }
});

test("changed profile, changed user or recreated Auth since review blocks the affected account", async () => {
  for (const mutate of [
    f => f.put("mlmprofiles/new", { mobile: first.mobile }),
    f => f.put("users/u1", { name: "Changed", mobileNo: first.mobile }),
    f => { f.accounts.get("mobile_" + first.mobile).metadata.creationTime = "new"; },
  ]) {
    const f = fixture();
    const cmd = f.confirm(await f.preview());
    mutate(f);
    const { results } = await f.call(cmd);
    assert.ok(results[0].error && results[1].deleted);
    assert.ok(f.store.has("users/u1") && f.accounts.has("mobile_" + first.mobile));
  }
});

test("partial Auth failure keeps all corresponding records and is retryable", async () => {
  const f = fixture();
  f.auth.fail = "mobile_" + first.mobile;
  const { results } = await f.call(f.confirm(await f.preview()));
  assert.ok(results[0].error && results[1].deleted);
  assert.ok(f.store.has("users/u1") && f.store.has("mlmprofiles/u1"));
  f.auth.fail = null;
  assert.ok((await f.call(f.confirm(await f.preview([first])))).results[0].deleted);
});

test("failed Firestore commit leaves all documents intact and fresh preview can finish", async () => {
  const f = fixture();
  f.db.fail = true;
  const cmd = f.confirm(await f.preview([first]));
  const before = [...f.store.keys()];
  assert.match((await f.call(cmd)).results[0].error, /Login removed/);
  assert.deepEqual([...f.store.keys()], before);
  f.db.fail = false;
  assert.ok((await f.call(f.confirm(await f.preview([first])))).results[0].deleted);
});

test("a concurrent profile change after Auth removal stops Firestore commit", async () => {
  const f = fixture();
  f.auth.afterDelete = () => f.put("mlmprofiles/other", { mobile: first.mobile });
  const { results } = await f.call(f.confirm(await f.preview([first])));
  assert.ok(results[0].error && f.store.has("users/u1") && f.store.has("mlmprofiles/other"));
});

test("a full page processes in selection order with bounded concurrency", async () => {
  const f = fixture();
  const users = Array.from({ length: 100 }, (_, i) => ({ id: "batch-" + i, mobile: String(9100000000 + i) }));
  for (const user of users) f.put("users/" + user.id, { mobileNo: user.mobile });
  let active = 0, peak = 0;
  const lookup = f.auth.getUser;
  f.auth.getUser = async uid => {
    active++;
    peak = Math.max(peak, active);
    await Promise.resolve();
    active--;
    return lookup(uid);
  };
  const { results } = await f.call(f.confirm(await f.preview(users)));
  assert.deepEqual(results.map(r => r.id), users.map(r => r.id));
  assert.ok(results.every(r => r.deleted));
  assert.ok(peak <= 4);
  assert.ok(f.store.has("users/u1") && f.store.has("users/u2"));
});
