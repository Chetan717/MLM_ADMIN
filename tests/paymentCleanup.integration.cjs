"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const fn = createRequire(require.resolve("../functions/package.json"));

test("Master Admin unpaid payment cleanup", async t => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
  assert.equal(process.env.GCLOUD_PROJECT, "demo-mlmlive-cleanup");
  const api = fn("./index");
  const D = fn("./paymentDomain");
  const { Timestamp, FieldValue, getFirestore } = fn("firebase-admin/firestore");
  const db = getFirestore();
  t.after(() => fn("firebase-admin/app").deleteApp(fn("firebase-admin/app").getApp()));
  const master = {uid:"owner",token:{panel:"admin",actorType:"owner",role:"Master Admin"}};
  const staff = {uid:"staff",token:{panel:"admin",role:"Admin",tabs:["userdashboard"]}};
  for (const u of [master,staff]) await db.doc("_panelSessions/" + u.uid)
    .set({panel:"admin",expiresAt:Timestamp.fromMillis(Date.now()+3600000)});
  const call = (data,auth=master) => api.panelPaymentOverview.run({auth,data});
  const day = ms => new Date(ms + 330*60000).toISOString().slice(0,10);
  const before = day(Date.now()-10*D.DAY_MS);
  const limit = Date.parse(before+"T00:00:00+05:30");
  const old = limit - 7*D.DAY_MS;
  const query = {action:"preview",mode:"test",before};
  const clear = (preview,extra={}) => call({...query,action:"clear",preview:preview.preview,confirmation:"CLEAR TEST",...extra});
  const uid="mobile_9000000033",requestId="original-request";
  const purchaseId=(label,mode="test")=>"p_"+D.hash(mode+":"+uid+":"+label).slice(0,36);
  const plan = {planId:"video_one",PlanName:"Video one",PlanAmount:100,Day_value:30,
    Type:"Pro",Duration:"1 Month",Launch:true,serviceType:"video",videoCredits:2,
    downloads:0,unlimitedDownloads:false};
  function record(label,mode="test",extra={}) {
    const id=purchaseId(label,mode);
    return {id,mode,uid,userName:"Test buyer",mobileNo:"9000000033",scope:"app",appId:"mlmlive",
      companyId:"",companyName:"MLM LIVE",plan,price:D.calculatePrice(plan),commissions:[],
      quoteId:D.hash("fixture"),keyId:"rzp_"+mode+"_fixture",couponCode:"",couponId:"",
      orderId:"order_"+id.slice(2,16),status:"expired",createdAtMs:old,updatedAtMs:old+1000,
      expiresAtMs:old+2000,checkoutClosedAtMs:old+3000,paymentId:"",refundedPaise:0,...extra};
  }
  const primary = id => db.collection("paymentPurchases").doc(id);
  const marker = id => fn("./paymentCleanup").recoveryRef(db,id);
  const put = async row => { await primary(row.id).set(row); return row; };
  const row = await put(record(requestId,"test",{debugDetails:"discard me"}));
  const rejected = await put(record("rejected","test",{status:"failed",orderId:"",lastError:"provider_rejected_order",checkoutClosedAtMs:0}));
  const live = await put(record("live","live"));
  for (const [name,extra] of Object.entries({
    paid:{status:"paid",paymentId:"pay_old"},pending:{status:"pending"},review:{needsReview:true},
    waiting:{nextReconcileAtMs:old},callback:{confirmationPaymentId:"pay_hint"},
    fresh:{updatedAtMs:limit},cutoff:{createdAtMs:limit},granted:{serviceGrants:[{purchaseId:"x"}]}
  })) await put(record(name,"test",extra));
  const issue = await put(record("issue")); await db.doc("_paymentReview/test/issues/open").set({purchaseId:issue.id});
  const mapped = await put(record("mapped")); await db.doc("_razorpayPayments/pay_mapped").set({purchaseId:mapped.id});
  const linked = await put(record("sub")); await db.doc("paymentTestSubscriptions/rzp_"+linked.id).set({purchaseId:linked.id});
  const ent = await put(record("ent","test",{uid:"someone_else"}));
  await db.doc("paymentEntitlements/"+D.hash("test:someone_else:app:mlmlive")).set({grants:[{purchaseId:ent.id}]});
  await t.test("permissions, calendar dates, exclusive boundary and read-only preview", async()=>{
    await assert.rejects(call(query,null),{code:"unauthenticated"});
    await assert.rejects(call(query,staff),{code:"permission-denied"});
    await assert.rejects(call({...query,before:"2025-02-30"}),{code:"invalid-argument"});
    await assert.rejects(call({...query,mode:"both"}),{code:"invalid-argument"});
    const preview = await call(query);
    assert.deepEqual(preview.items.map(r=>r.id).sort(),[row.id,rejected.id].sort());
    assert.equal((await primary(row.id).get()).exists,true);
    assert.equal((await marker(row.id).get()).exists,false);
    await assert.rejects(clear(preview,{confirmation:"CLEAR LIVE"}),{code:"failed-precondition"});
    await assert.rejects(clear(preview,{mode:"live",confirmation:"CLEAR LIVE"}),{code:"failed-precondition"});
    await assert.rejects(call({...query,action:"clear",confirmation:"CLEAR TEST",preview:preview.preview},staff),{code:"permission-denied"});
  });
  await t.test("changed preview, cross-mode isolation, concurrency and audit replay",async()=>{
    const first = await call(query);
    await primary(rejected.id).update({needsReview:true});
    await assert.rejects(clear(first),{code:"failed-precondition"});
    const second = await call(query);
    assert.equal(second.eligible,1);
    const [a,b] = await Promise.all([clear(second), clear(second)]);
    assert.deepEqual(a,b); assert.equal(a.cleared,1);
    assert.equal((await primary(row.id).get()).exists,false);
    assert.equal((await marker(row.id).get()).get("debugDetails"),undefined);
    assert.equal((await primary(rejected.id).get()).exists,true);
    assert.equal((await primary(live.id).get()).exists,true);
    const audits=await db.collection("paymentAudit").where("action","==","clear_closed_unpaid_orders").get();
    assert.equal(audits.size,1);
    assert.equal((await call(query)).eligible,0);
  });
  await t.test("replaying old request, late capture and duplicated webhook deliver once",async()=>{
    let posts=0, captured=false;
    const gateway={
      keyId:row.keyId,async createOrder(){posts++;throw Error("unexpected order");},
      async fetchOrder(){return {id:row.orderId,receipt:row.id,amount:row.price.totalPaise,currency:"INR",
        amount_paid:captured?row.price.totalPaise:0,amount_due:captured?0:row.price.totalPaise,attempts:captured?1:0,
        status:captured?"paid":"created",notes:{purchaseId:row.id,ownerHash:D.hash(uid)}};},
      async fetchOrderPayments(){return {count:0,items:[]};},
      async fetchPayment(){return {id:"pay_fixture_late",order_id:row.orderId,amount:row.price.totalPaise,
        currency:"INR",captured:true,status:"captured",amount_refunded:0};}
    };
    const service=fn("./paymentService").createPaymentService({db,Timestamp,FieldValue,
      getConfig:()=>({mode:"test",keyId:row.keyId,keySecret:"fixture",enabled:true}),gatewayFactory:()=>gateway});
    const req=data=>({auth:{uid,token:{mobileNo:row.mobileNo}},data});
    const beforeResult=await service.create(req({requestId,planId:plan.planId,couponCode:"",quoteId:row.quoteId}));
    assert.equal(beforeResult.status,"expired"); assert.equal(posts,0);
    assert.equal((await service.status(req({purchaseId:row.id}))).status,"expired");
    assert.equal((await primary(row.id).get()).exists,false);
    captured=true;
    const payload={event:"payment.captured",payload:{payment:{entity:{id:"pay_fixture_late"}}}};
    await Promise.all([service.webhook(payload,"late-one"),service.webhook(payload,"late-two")]);
    const paid=(await primary(row.id).get()).data();
    assert.equal(paid.status,"paid"); assert.equal(paid.lateCaptureAfterClose,true);
    assert.deepEqual(paid.price,row.price); assert.equal((await marker(row.id).get()).exists,false);
    const ledger=(await service.entitlementRef(uid).get()).data();
    assert.equal(ledger.grants.length,1);assert.equal(ledger.grants[0].creditLimit,2);
    assert.equal((await db.doc("paymentStats/test_global").get()).get("paidOrders"),1);
  });
  await t.test("date alone cannot clear a checkout during its recovery window",async()=>{
    const recent=await put(record("recent","test",{checkoutClosedAtMs:Date.now()-D.DAY_MS}));
    const today=await call({...query,before:day(Date.now())});
    assert(!today.items.some(item=>item.id===recent.id));
    assert((await primary(recent.id).get()).exists);
  });
  await t.test("live pagination after deletion with equal timestamps",async()=>{
    for(let n=0;n<22;n++) await put(record("page-"+n,"live"));
    const first=await call({...query,mode:"live"});
    assert.equal(first.eligible,20); assert.ok(first.next);
    const firstResult=await clear(first,{mode:"live",confirmation:"CLEAR LIVE"});
    const second=await call({...query,mode:"live",cursor:firstResult.next});
    assert.equal(second.eligible,3);assert.equal(second.next,null);
    assert(!first.items.some(a=>second.items.some(b=>a.id===b.id)));
    await clear(second,{mode:"live",confirmation:"CLEAR LIVE",cursor:firstResult.next});
    assert.equal((await call({...query,mode:"live"})).eligible,0);
  });
});
