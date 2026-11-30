const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const D=require("../functions/paymentDomain");
const {classify,paymentReview}=require("../functions/paymentReview");
const {signingKey,webhookValid}=require("../functions/paymentCredentials");
const {createRazorpayGateway}=require("../functions/razorpayGateway");
const p={id:"p_"+"1".repeat(36), mode:"live",uid:"fixture",orderId:"order_A",paymentId:"pay_A",price:{totalPaise:11800},status:"paid",subscriptionId:"sub",plan:{serviceType:"combo"}};
const pay={id:p.paymentId,order_id:p.orderId,amount:11800,currency:"INR",status:"captured",amount_refunded:0};
const grants=[{purchaseId:p.id,serviceType:"poster"},{purchaseId:p.id,serviceType:"video",creditLimit:3,remainingCredits:0}];
test("video and combo publication require positive usable credits",()=>{
  for(const serviceType of ["video","combo"]){
    for(const videoCredits of ["",null,undefined,3]){
      const [plan]=D.appPlans({Plans:[{PlanName:"Fixture",PlanAmount:100,Day_value:1,serviceType,videoCredits}]});
      assert.equal(D.planHasBenefits(plan),videoCredits===3);
    }
  }
});
test("classify refunds, missing benefits and exhausted purchased credits correctly",()=>{
  assert.equal(classify(pay,p,{grants}),"delivered");
  assert.equal(classify(pay,p,{grants:[grants[0]]}),"missingCredits");
  assert.equal(classify({...pay,amount_refunded:100},p,{grants}),"refundMismatch");
  assert.equal(classify(pay,null,null),"unmatched");
  assert.equal(classify({...pay,amount:1},p,{grants}),"unmatched");
});
test("previous webhook secret and callback secret have bounded acceptance",()=>{
  const raw=JSON.stringify({current:"new",previous:{secret:"old",untilMs:200}});
  const sig=crypto.createHmac("sha256","old").update("event").digest("hex");
  assert(webhookValid(raw,"event",sig,100));assert(!webhookValid(raw,"event",sig,201));
  const cfg={mode:"live",keyId:"rzp_live_new",previousKeys:{rzp_live_old:{secret:"old",untilMs:200}}};
  assert.equal(signingKey(cfg,{mode:"live",keyId:"rzp_live_old"},100),"old");
  assert.equal(signingKey(cfg,{mode:"test",keyId:"rzp_live_old"},100),null);
  assert.equal(signingKey(cfg,{mode:"live",keyId:"rzp_live_old"},201),null);
});
test("daily provider scan enqueues a missing capture once and ignores other merchant orders",async()=>{
  const rows=new Map(), time=1800000000000;
  const doc=k=>({get:async()=>({data:()=>rows.get(k),exists:rows.has(k)}), set:async v=>rows.set(k,v),
    create:async v=>{if(rows.has(k))throw {code:6};rows.set(k,v);},collection:n=>col(k+"/"+n)});
  const col=k=>({doc:id=>doc(k+"/"+id)});
  const db={collection:col,runTransaction:fn=>fn({get:r=>r.get(),set:(r,v)=>r.set(v)})};
  rows.set("_razorpayOrders/order_A",{purchaseId:p.id});rows.set("paymentPurchases/"+p.id,{...p,status:"pending",paymentId:""});
  const gateway=()=>({listRefunds:async()=>({items:[],count:0}),listPayments:async()=>({count:2,items:[pay,{...pay,id:"pay_other",order_id:"order_other"}]}),fetchOrder:async()=>({notes:{}})});
  const job=paymentReview({db,gateway,getConfig:()=>({mode:"live"}),now:()=>time,audit:()=>{},Timestamp:{fromMillis:x=>x}});
  await job.sweep(); await job.sweep();
  assert.equal(rows.get("_paymentReview/live").lastReport.pending,1);
  assert.equal(rows.get("_paymentReview/live/issues/pay_A").kind,"pending");
  assert.equal([...rows.keys()].filter(k=>k.startsWith("_razorpayWebhookInbox/")).length,1);
});
test("merchant payment and settlement reports page using provider cursors",async()=>{
  const urls=[]; const g=createRazorpayGateway({keyId:"rzp_test_fixture",keySecret:"secret",fetchImpl:async url=>{
    urls.push(new URL(url));return {ok:true,json:async()=>({items:[],count:0})};
  }});
  await g.listPayments(10,20,100);await g.settlementRows("2026-11-30",100);
  assert.equal(urls[0].searchParams.get("skip"),"100");
  assert.equal(urls[1].pathname,"/v1/settlements/recon/combined");assert.equal(urls[1].searchParams.get("day"),"30");
});

function serviceFixture() {
  const rows=new Map(), deleted=Symbol("delete");
  let time=1800000000000, page={items:[],count:0}, seq=0;
  const uid="mobile_9999999999", mobileNo="9999999999", mode="live",keyId="rzp_live_fixture";
  const plan={planId:"video",PlanName:"3 videos",PlanAmount:100,Day_value:30,Launch:true,serviceType:"video",videoCredits:3};
  function coll(path,filters=[]) {
    return {doc:(id)=>doc(path+"/"+(id || ++seq)),where:(k,op,v)=>coll(path,[...filters,[k,op,v]]),
      limit:()=>coll(path,filters),get:async()=>{
        const docs=[...rows].filter(([k,v])=>k.startsWith(path+"/") && filters.every(([field,op,val])=>op==="in"?val.includes(v[field]):v[field]===val)).map(([k])=>snapshot(k));
        return {docs, size:docs.length};
      }};
  }
  function doc(k){return {k,id:k.split("/").at(-1),get:async()=>snapshot(k),collection:n=>coll(k+"/"+n)};}
  function snapshot(k){const r=doc(k);return {id:r.id,ref:r,exists:rows.has(k),data:()=>structuredClone(rows.get(k))};}
  function write(r,v,merge) {
    const value=merge?{...rows.get(r.k)}:{};
    for(const [k,val] of Object.entries(v)){if(val===deleted) delete value[k]; else value[k]=val;}
    rows.set(r.k, value);
  }
  const db={collection:coll,runTransaction:fn=>fn({get:r=>r.get(),update:(r,v)=>write(r,v,true),
    set:(r,v,o)=>write(r,v,o?.merge),create:(r,v)=>{assert(!rows.has(r.k));write(r,v,false);},delete:r=>rows.delete(r.k)})};
  const g={keyId,findOrdersByReceipt:async()=>page};
  const service=require("../functions/paymentService").createPaymentService({db,getConfig:()=>({keyId,keySecret:"demo",mode,enabled:true}),
    gatewayFactory:()=>g,Timestamp:{fromMillis:n=>n},FieldValue:{delete:()=>deleted},now:()=>time});
  rows.set("users/a",{uid,mobileNo,mteamCouponCode:"ASSIGN"});
  rows.set("appPlans/main",{Plans:[plan]});
  rows.set("mteam/seller",{active:true,assign_coupon_id:"a"});
  rows.set("couponcode/a",{assigned_user:{id:"seller"},active:true,code:"ASSIGN",user_discount:10,marketing_member_percentage:0});
  rows.set("couponcode/b",{active:true,code:"DIFFER",user_discount:90,marketing_member_percentage:0});
  const entKey="paymentEntitlements/"+D.hash(mode+":"+uid+":app:mlmlive");
  rows.set(entKey,{uid,mobileNo,mode,scope:"app",grants:[]});
  return {rows,service,req:data=>({auth:{uid,token:{mobileNo}},data}),uid,entKey,plan,
    get time(){return time;}, advance:n=>{time+=n;},setPage:v=>{page=v;}};
}
test("quote derives account coupon and presents explicit full price when assignment expires",async()=>{
  const f=serviceFixture(), get=()=>f.service.quote(f.req({planId:"video",couponCode:"DIFFER"}));
  const discounted=await get();assert.equal(discounted.couponCode,"ASSIGN");assert.equal(discounted.price.totalPaise,10620);
  f.rows.get("couponcode/a").active=false;
  const full=await get();assert.equal(full.couponCode,"");assert.equal(full.price.totalPaise,11800);assert.match(full.couponNotice,/unavailable/);
  await assert.rejects(f.service.create(f.req({planId:"video",requestId:"r1",quoteId:discounted.quoteId,couponCode:"ASSIGN"})),/changed/);
});
test("ambiguous creation only unlocks after two complete separated receipt lookups",async()=>{
  const f=serviceFixture(); const key="paymentPurchases/"+p.id;
  f.rows.set(key,{...p,uid:f.uid,keyId:"rzp_live_fixture",orderId:"",paymentId:"",createdAtMs:f.time-600000,status:"creation_unknown"});
  const status=()=>f.service.status(f.req({purchaseId:p.id}));
  f.setPage({});await assert.rejects(status(),/incomplete/);assert(!f.rows.get(key).firstMissingOrderAtMs);
  f.setPage({items:[],count:0});assert.equal((await status()).status,"creation_unknown");
  f.advance(299999);assert.equal((await status()).status,"creation_unknown");
  f.advance(1);assert.equal((await status()).status,"failed");assert(f.rows.get(key).checkoutClosedAtMs);
  assert.equal((await status()).status,"failed");
});
test("master credit repair preserves usage and refuses a second repair",async()=>{
  const f=serviceFixture(),key="paymentPurchases/"+p.id;
  const original={...p,uid:f.uid,scope:"app",plan:{...f.plan,videoCredits:null}};
  f.rows.set(key,original);
  f.rows.get(f.entKey).grants=[{purchaseId:p.id,serviceType:"video",startsAtMs:f.time-1,expiresAtMs:f.time+900000,creditLimit:null,remainingCredits:null}];
  const request={purchaseId:p.id,credits:3,evidence:"Archived offer reference 4182"};
  await f.service.repairVideo(request,"master_operator");
  assert.equal(f.rows.get(f.entKey).grants[0].remainingCredits,3);
  await assert.rejects(f.service.repairVideo(request,"master_operator"),/unconfigured/);
});
test("refund scan also discovers an old purchase when no payment appears in the capture window",async()=>{
  const rows=new Map();
  const doc=k=>({get:async()=>({exists:rows.has(k),data:()=>rows.get(k)}),set:async v=>rows.set(k,v),create:async v=>rows.set(k,v),collection:n=>col(k+"/"+n)});
  const col=k=>({doc:id=>doc(k+"/"+id)});
  rows.set("_razorpayOrders/order_A",{purchaseId:p.id});rows.set("paymentPurchases/"+p.id,p);
  const gateway=()=>({listPayments:async()=>({count:0,items:[]}),listRefunds:async()=>({count:1,items:[{status:"processed",payment_id:pay.id}]}),fetchPayment:async()=>({...pay,amount_refunded:100})});
  await paymentReview({db:{collection:col,runTransaction:fn=>fn({get:r=>r.get(),set:(r,v)=>r.set(v)})},gateway,getConfig:()=>({mode:"live"}),audit:()=>{},now:()=>1800000000000,entitlementRef:()=>doc("ent"),Timestamp:{fromMillis:n=>n}}).sweep();
  assert.equal(rows.get("_paymentReview/live/issues/pay_A").kind,"refundMismatch");
  assert.equal([...rows.entries()].find(([key])=>key.startsWith("_razorpayWebhookInbox/"))[1].event,"refund.processed");
});
test("provider pagination resumes after the per-run budget using the same date window",async()=>{
  const rows=new Map(), calls=[];
  const doc=key=>({get:async()=>({data:()=>rows.get(key)}),set:async value=>rows.set(key,{...rows.get(key),...value})});
  const db={collection:name=>({doc:id=>doc(name+"/"+id)}),runTransaction:fn=>fn({get:r=>r.get(),set:(r,v)=>r.set(v)})};
  let time=1800000000000;
  const gateway=()=>({
    listPayments:async(from,to,skip)=>{
      calls.push({from,to,skip});
      const count=skip<300?100:0;
      return {count,items:Array.from({length:count},()=>({status:"failed"}))};
    },
    listRefunds:async()=>({count:0,items:[]})
  });
  const job=paymentReview({db,gateway,getConfig:()=>({mode:"live"}),now:()=>time});
  await job.sweep();
  assert.equal(rows.get("_paymentReview/live").cursor.skip,300);
  time+=15*60000;
  await job.sweep();
  assert.deepEqual(calls.map(c=>c.skip),[0,100,200,300]);
  assert(calls.every(c=>c.from===calls[0].from && c.to===calls[0].to));
  assert.equal(rows.get("_paymentReview/live").cursor,null);
  assert.equal(rows.get("_paymentReview/live").lastReport.to,calls[0].to);
});
test("a used grant with zero remaining credits cannot be topped up as a legacy repair",async()=>{
  const f=serviceFixture();
  f.rows.set("paymentPurchases/"+p.id,{...p,uid:f.uid,plan:f.plan});
  f.rows.get(f.entKey).grants=[{purchaseId:p.id,serviceType:"video",creditLimit:3,remainingCredits:0,expiresAtMs:f.time+900000}];
  await assert.rejects(f.service.repairVideo({purchaseId:p.id,credits:3,evidence:"Original offer reference 42"},"master"),/unconfigured/);
  assert.equal(f.rows.get(f.entKey).grants[0].remainingCredits,0);
});
