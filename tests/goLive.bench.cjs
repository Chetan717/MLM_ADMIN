// Local call-path comparison. No HTTP gateway, R2 uploads, or production traffic.
const assert = require("node:assert/strict");
const { performance } = require("node:perf_hooks");
const { createRequire } = require("node:module");
const fn = createRequire(require.resolve("../functions/package.json"));
async function main() {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
  assert.equal(process.env.GCLOUD_PROJECT, "demo-mlmlive-bench");
  const api = fn("./index");
  const { getFirestore, Timestamp, FieldValue } = fn("firebase-admin/firestore");
  const D = fn("./paymentDomain"), db=getFirestore();
  const workers=10, waves=8, keyId="rzp_test_fixture";
  const orders=new Map(), auths=[], ids=[];
  let providerReads=0;
  const service=fn("./paymentService").createPaymentService({
    db, Timestamp, FieldValue, getConfig:()=>({mode:"test",enabled:true,keyId}),
    gatewayFactory:()=>({keyId,fetchOrder:async id=>{providerReads++;return orders.get(id);},
      fetchOrderPayments:async()=>{providerReads++;return {count:0,items:[]};}})
  });
  const batch=db.batch();
  for(let i=0;i<workers;i++) {
    const mobile="920000000"+i, uid="mobile_"+mobile, id="p_bench_"+i, orderId="order_bench_"+i;
    const price={totalPaise:100}, plan={planId:"v",serviceType:"video",videoCredits:1};
    auths.push({uid,token:{mobileNo:mobile}}); ids.push(id);
    batch.set(db.doc("users/"+uid),{uid,mobileNo:mobile,name:"Fixture"});
    batch.set(service.entitlementRef(uid),{uid,mode:"test",scope:"app",grants:[]});
    batch.set(db.doc("paymentPurchases/"+id),{id,uid,mode:"test",scope:"app",plan,price,keyId,orderId,
      status:"created",expiresAtMs:Date.now()+1800000});
    orders.set(orderId,{id:orderId,status:"created",attempts:0,amount:100,amount_due:100,amount_paid:0,
      currency:"INR",receipt:id,notes:{purchaseId:id,ownerHash:D.hash(uid)}});
    const feed=db.collection("videoService").doc("test").collection("views").doc("u-"+D.hash(uid)).collection("entries");
    for(let j=0;j<5;j++)batch.set(feed.doc("row"+j),{id:"r"+j,status:"Submitted",tags:[]});
  }
  const staff={uid:"fixture-staff",token:{panel:"admin",tabs:["marketing"]}};
  batch.set(db.doc("_panelSessions/fixture-staff"),{panel:"admin",expiresAt:Timestamp.fromMillis(Date.now()+3600000)});
  for(let i=0;i<50;i++)batch.set(db.doc("mteam/fixture"+i),{name:"Member "+i,active:true});
  await batch.commit();
  for(const grouped of [false,true]) {
    const samples={payment:[],video:[],admin:[]};
    let invocations=0;
    async function wave(round) {
      await Promise.all(auths.map(async(auth,i)=>{
        const type=["payment","video","admin"][(round+i)%3], start=performance.now();
        if(type==="payment") {
          const data={purchaseId:ids[i]};
          if(grouped) await api.customerServiceRead.run({auth,data:{action:"savedPaymentStatus",...data}});
          else await service.status({auth,data});
          invocations++;
        } else if(type==="video") {
          if(grouped){await api.customerServiceRead.run({auth,data:{action:"videoHome"}});invocations++;}
          else {await Promise.all(["dashboard","list"].map(action=>api.videoEditing.run({auth,data:{action}})));invocations+=2;}
        } else {
          if(grouped)await api.panelMarketingManagement.run({auth:staff,data:{action:"panelListMarketingHierarchy",payload:{}}});
          else await api.panelListMarketingHierarchy.run({auth:staff,data:{}});
          invocations++;
        }
        samples[type].push(performance.now()-start);
      }));
    }
    await wave(0);
    for(const values of Object.values(samples))values.length=0;
    invocations=0;providerReads=0;
    for(let i=0;i<waves;i++) await wave(i);
    const p95=Object.fromEntries(Object.entries(samples).map(([key,v])=>[key,
      +v.sort((a,b)=>a-b)[Math.ceil(.95*v.length)-1].toFixed(1)]));
    console.log("BENCH",JSON.stringify({grouped,workers,actions:workers*waves,invocations,providerReads,p95Ms:p95}));
  }
  await fn("firebase-admin/app").deleteApp(fn("firebase-admin/app").getApp());
}
main().catch(e=>{console.error(e);process.exitCode=1;});
