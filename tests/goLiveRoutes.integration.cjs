"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { createRequire } = require("node:module");
const fn = createRequire(require.resolve("../functions/package.json"));

test("staging callable contracts with Firestore and an in-memory Razorpay adapter", async t => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
  assert.equal(process.env.GCLOUD_PROJECT, "demo-mlmlive-golive");
  const api = fn("./index");
  const { getFirestore, FieldValue, Timestamp } = fn("firebase-admin/firestore");
  const db = getFirestore();
  const mobile = "9000000011", uid = "mobile_" + mobile;
  const auth = { uid, token: { mobileNo: mobile } };
  const req = data => ({ auth, data });
  const read = (action, data = {}, user = auth) => api.customerServiceRead.run({ auth: user, data: { ...data, action } });
  const customer = db.collection("users").doc(uid);
  const plan = { planId:"video_one", PlanName:"Fixture Video", PlanAmount:100, Day_value:30,
    Type:"Pro", Duration:"1 Month", Launch:true, serviceType:"video", videoCredits:2 };
  await customer.set({ uid, mobileNo:mobile, name:"Test customer" });
  await db.doc("appPlans/main").set({ Plans:[plan], version:1 });

  await t.test("lost order response, passive reads, late capture and one credit grant",async () => {
    const D = fn("./paymentDomain");
    const { createPaymentService } = fn("./paymentService");
    let posts = 0, reads = 0, order, paid;
    const config = { mode:"test", enabled:true, keyId:"rzp_test_example", keySecret:"fixture_only" };
    const gateway = { keyId:config.keyId,
      async createOrder(p) {
        posts++;
        order = {id:"order_fixture", amount:p.price.totalPaise, amount_due:p.price.totalPaise, amount_paid:0,
          currency:"INR", attempts:0, status:"created", receipt:p.id,
          notes:{purchaseId:p.id,ownerHash:D.hash(uid)}};
        return {...order};
      },
      async fetchOrder() { reads++; return {...order}; },
      async fetchOrderPayments() { reads++; return {items:[],count:0}; },
      async fetchPayment() { reads++; return {...paid}; }
    };
    const service = createPaymentService({ db, Timestamp, FieldValue, getConfig:()=>config, gatewayFactory:()=>gateway });
    const quote = await service.quote(req({planId:plan.planId,couponCode:""}));
    const input = {planId:plan.planId,requestId:crypto.randomUUID(),quoteId:quote.quoteId,couponCode:""};
    const created = await service.create(req(input));
    assert.equal((await service.create(req(input))).orderId, created.orderId);
    assert.equal(posts,1);
    const id = created.purchaseId;
    await service.status(req({purchaseId:id,closeUnpaid:false}));
    assert.equal(reads,2);
    const before=reads;
    for (const lookup of [{purchaseId:id},{requestId:input.requestId}]) {
      const observed=await service.savedStatus(req(lookup));
      assert.equal(observed.status,"created");
      assert.equal(observed.retryAllowed,undefined);
      assert.equal((await read("savedPaymentStatus",lookup)).purchaseId,id);
    }
    assert.equal(reads,before);
    await assert.rejects(read("savedPaymentStatus",{purchaseId:id},{uid:"mobile_9000000022",token:{}}),{code:"not-found"});
    await assert.rejects(read("savedPaymentStatus",{purchaseId:id,closeUnpaid:true}),{code:"invalid-argument"});
    order={...order,status:"paid",amount_paid:order.amount,amount_due:0,attempts:1};
    paid={id:"pay_fixture",order_id:order.id,currency:"INR",amount:order.amount,status:"captured",captured:true,amount_refunded:0};
    const signature=crypto.createHmac("sha256",config.keySecret).update(order.id+"|"+paid.id).digest("hex");
    await Promise.all([
      service.verify(req({purchaseId:id,razorpay_order_id:order.id,razorpay_payment_id:paid.id,razorpay_signature:signature})),
      service.webhook({event:"payment.captured",payload:{payment:{entity:{id:paid.id}}}},"fixture-event")
    ]);
    assert.equal((await read("savedPaymentStatus",{purchaseId:id})).status,"paid");
    const grants=(await service.entitlementRef(uid).get()).data().grants.filter(g=>g.purchaseId===id);
    assert.equal(grants.length,1);
    assert.equal(grants[0].creditLimit,2);
  });

  await t.test("one video home call returns the same balance and first page as two legacy calls",async () => {
    const D=fn("./paymentDomain");
    const feed=db.collection("videoService").doc("test").collection("views").doc("u-"+D.hash(uid)).collection("entries");
    for(let i=0;i<6;i++) await feed.doc("VE-1234567890123-"+i).set({id:"row"+i,status:"Completed",tags:["status:Completed"]});
    const home=await read("videoHome",{status:"Completed"});
    const oldInfo=await api.videoEditing.run(req({action:"dashboard"}));
    const oldPage=await api.videoEditing.run(req({action:"list",filter:"status",value:"Completed"}));
    assert.deepEqual(home,{info:oldInfo,firstPage:oldPage});
    assert.equal(home.firstPage.rows.length,5);
    assert.ok(home.firstPage.cursor);
    await assert.rejects(read("videoHome",{editor:"another"}),{code:"invalid-argument"});
    await assert.rejects(read("videoHome",{},null),{code:"unauthenticated"});
  });

  await t.test("five Admin routes preserve permissions, one successful mutation and legacy reads",async () => {
    const staff={uid:"fixture-staff",token:{panel:"admin",tabs:["marketing"]}};
    const master={uid:"fixture-master",token:{panel:"admin",actorType:"owner",role:"Master Admin"}};
    const denied={uid:"fixture-no-tab",token:{panel:"admin",tabs:[]}};
    for(const user of [staff,master,denied]) await db.collection("_panelSessions").doc(user.uid)
      .set({panel:"admin",expiresAt:Timestamp.fromMillis(Date.now()+3600000)});
    const call=(auth,action,payload={})=>api.panelMarketingManagement.run({auth,data:{action,payload}});
    const list="panelListMarketingHierarchy", member="panelUpsertMarketingMember", coupon="panelUpsertMarketingCoupon";
    const delM="panelDeleteMarketingMember",delC="panelDeleteMarketingCoupon";
    for(const name of [list,member,coupon,delM,delC]) await assert.rejects(call(denied,name),{code:"permission-denied"});
    for(const name of [delM,delC]) await assert.rejects(call(staff,name),{code:"permission-denied"});
    await assert.rejects(call(master,"constructor"),{code:"invalid-argument"});
    const {memberId} = await call(staff,member,{name:"Stage",mobile:"9988776600",loginEmail:"fixture@example.test",
      commissionPercentage:10,uplineBonusPercentage:5});
    const {couponId} = await call(staff,coupon,{assignedMteamId:memberId,code:"STAGE1",marketingPercentage:10,userDiscount:2});
    assert.deepEqual(await call(staff,list),await api.panelListMarketingHierarchy.run({auth:staff,data:{}}));
    await call(master,delC,{couponId});
    await call(master,delM,{memberId});
    assert.equal((await db.collection("mteam").doc(memberId).get()).exists,false);
    await db.doc("_panelSessions/fixture-staff").update({revoked:true});
    await assert.rejects(call(staff,list),{code:"unauthenticated"});
  });
  await fn("firebase-admin/app").deleteApp(fn("firebase-admin/app").getApp());
});
