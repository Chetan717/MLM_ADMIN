const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../functions/paymentDomain");
const { createPaymentService } = require("../functions/paymentService");

function fixture() {
  const time = 1800000000000, keyId = "rzp_test_example";
  const rows = new Map(), fetches = [], logs = [];
  let concurrentSettlement = "";
  function seed(id, status, options = {}) {
    rows.set(id, { id, mode: "test", keyId, orderId: id, status,
      createdAtMs: time - 1800000, nextReconcileAtMs: time - 1000000, ...options });
  }
  function snapshot(id) {
    return { exists: rows.has(id), ref: { id }, data: () => ({...rows.get(id)}) };
  }
  function query(filters = [], take = Infinity) {
    return {
      doc: id => ({id}),
      where: (field, op, value) => query([...filters, [field, op, value]], take),
      orderBy: () => query(filters, take),
      limit: n => query(filters, n),
      get: async () => {
        const docs = [...rows.values()].filter(row => filters.every(([field, op, value]) =>
          op === "in" ? value.includes(row[field]) : op === "==" ? row[field] === value : op === ">" ? row[field] > value : row[field] <= value))
          .sort((a,b) => a.nextReconcileAtMs - b.nextReconcileAtMs).slice(0,take).map(row => snapshot(row.id));
        return {docs, size:docs.length};
      }
    };
  }
  const db = { collection: () => query(), runTransaction: cb => cb({
    get: async ref => snapshot(ref.id), update: (ref,data) => Object.assign(rows.get(ref.id),data)
  }) };
  const service = createPaymentService({db, FieldValue:{delete:()=>undefined}, Timestamp:{fromMillis:v=>v},
    getConfig:()=>({mode:"test", keyId,keySecret:"secret",enabled:true}), now:()=>time,
    gatewayFactory:()=>({fetchOrderPayments:async ()=>({count:0,items:[]}), fetchOrder:async id => {
      fetches.push(id);
      if (concurrentSettlement === id) Object.assign(rows.get(id),{status:"paid",paymentId:"pay_ok",nextReconcileAtMs:null});
      const row=rows.get(id);
      if (row.unpaidProviderResponse) return {id,receipt:id,notes:{purchaseId:id,ownerHash:D.hash(row.uid)},amount:row.price.totalPaise,
        amount_paid:0,amount_due:row.price.totalPaise,currency:"INR",attempts:0,status:"created"};
      throw Error("Temporary network failure");
    }}), audit:(action, detail)=>logs.push({action, detail})});
  return {time,rows,fetches,logs,seed,run:service.scheduledReconcile, settleInFlight:id=>concurrentSettlement=id};
}

test("due submitted orders receive priority; open orders still progress and recent closed and settled rows incur no provider call", async () => {
  const s = fixture();
  for(let i=0;i<28;i++) s.seed("open"+i,"created",{nextReconcileAtMs:s.time-9999999});
  for(let i=0;i<21;i++) s.seed("submitted"+i,"pending");
  for(const status of ["paid","refunded","partially_refunded","disputed","failed","expired"]) s.seed(status,status);
  s.seed("future","pending",{nextReconcileAtMs:s.time+10000});
  s.seed("other_mode","pending",{mode:"live"});
  await s.run();
  assert.deepEqual(s.fetches.slice(0,20),Array.from({length:20},(_,i)=>"submitted"+i));
  assert.deepEqual(s.fetches.slice(20,25),Array.from({length:5},(_,i)=>"open"+i));
  assert.deepEqual(new Set(s.fetches),new Set([...Array.from({length:21},(_,i)=>"submitted"+i),...Array.from({length:28},(_,i)=>"open"+i)]));
  assert.equal(s.fetches.length,49);
  assert(s.logs.some(log=>log.action==="payment_recovery_overdue"));
  assert(s.rows.get("submitted0").nextReconcileAtMs > s.time);
});

test("stale queue failure cannot re-enqueue a concurrently settled payment", async () => {
  const s = fixture();
  s.seed("signed","pending");
  s.settleInFlight("signed");
  await s.run();
  assert.equal(s.rows.get("signed").status,"paid");
  assert.equal(s.rows.get("signed").nextReconcileAtMs,null);
  assert.equal(s.rows.get("signed").needsReview,undefined);
});

test("recovery drains at most four batches in one invocation", async () => {
  const s = fixture();
  for(let i=0;i<130;i++) s.seed("open"+i,"created");
  await s.run();
  assert.equal(s.fetches.length,100);
  assert.equal(new Set(s.fetches).size,100);
});

test("legacy due markers retire after four days and a final provider check; current and settled rows stay outside migration", async () => {
  const s = fixture(), old=s.time-5*86400000, recent=s.time-10000;
  const fields={createdAtMs:old,checkoutClosedAtMs:old,expiresAtMs:old,uid:"u",price:{totalPaise:1000},plan:{planId:"p"},unpaidProviderResponse:true};
  s.seed("old","expired",fields);
  s.seed("recent","failed",{...fields,checkoutClosedAtMs:recent});
  s.seed("new","expired",{...fields,nextReconcileAtMs:null});
  s.seed("settled","paid",{...fields,paymentId:"pay_settled"});
  await s.run();
  assert.deepEqual(s.fetches,["old"]);
  assert.equal(s.rows.get("old").nextReconcileAtMs,undefined);
  assert.equal(s.rows.get("old").orderId,"old");
  assert.equal(s.rows.get("recent").nextReconcileAtMs,recent+4*86400000);
  await s.run();
  assert.deepEqual(s.fetches,["old"]);
});

test("legacy retirement retains cleanup blocker on provider uncertainty and preserves review flags", async () => {
  const s = fixture(), old=s.time-5*86400000;
  s.seed("old","expired",{createdAtMs:old,checkoutClosedAtMs:old,needsReview:true});
  await s.run();
  assert.deepEqual(s.fetches,["old"]);
  assert.equal(s.rows.get("old").reconcileFailures,1);
  assert.equal(s.rows.get("old").needsReview,true);
  assert(s.rows.get("old").nextReconcileAtMs>s.time);
});
