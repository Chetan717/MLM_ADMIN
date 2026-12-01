const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createPaymentService}=require('../functions/paymentService'),D=require('../functions/paymentDomain');
function setup({paymentStatus='captured',orderStatus='paid',listEmpty=true,failRead=false,rotated=false,noGst=false}={}){
 const time=1800000000000,uid='mobile_9999999999',id='p_test',keyId='rzp_live_example',secret='test_secret',paymentId='pay_test',orderId='order_test';
 const total=noGst?10000:11800;
 const row={id,uid,mobileNo:'9999999999',userName:'Example',scope:'app',appId:'mlmlive',companyId:'',companyName:'MLM LIVE',mode:'live',keyId,plan:{planId:'video',PlanName:'Video',Type:'single',Day_value:30,downloads:0,unlimitedDownloads:false,serviceType:'video',videoCredits:1},quoteId:'a'.repeat(64),price:{totalPaise:total,basePaise:10000,discountPaise:0,discountBps:0,taxablePaise:10000,gstBps:noGst?0:1800,gstPaise:noGst?0:1800},couponCode:'',couponId:'',commissions:[],orderId,paymentId:'',status:'created',createdAtMs:time-1000,expiresAtMs:time+1800000};
 const purchaseKey='paymentPurchases/'+id,entKey='paymentEntitlements/'+D.hash(`live:${uid}:app:mlmlive`),lockKey='_paymentCheckoutLocks/'+D.hash(`live:${uid}:app:mlmlive`);
 const store=new Map([[purchaseKey,row],[entKey,{uid,mobileNo:row.mobileNo,scope:'app',mode:'live',grants:[]}],[lockKey,{purchaseId:id}]]); let docCount=0,fetches=0,posts=0,log=[];
 const doc=k=>({k,id:k.split('/').at(-1),get:async()=>snap(k)});const snap=k=>({exists:store.has(k),data:()=>store.has(k)?structuredClone(store.get(k)):undefined,ref:doc(k)});
 const db={collection:c=>({doc:k=>doc(c+'/'+(k||'auto_'+(++docCount)))}),runTransaction:async fn=>fn({get:async r=>snap(r.k),set:(r,v,opts)=>store.set(r.k,opts?.merge?{...store.get(r.k),...v}:structuredClone(v)),update:(r,v)=>store.set(r.k,{...store.get(r.k),...v}),create:(r,v)=>{assert(!store.has(r.k),'duplicate record '+r.k);store.set(r.k,structuredClone(v));}})};
 const payment=()=>({id:paymentId,order_id:orderId,amount:total,currency:'INR',status:paymentStatus,captured:paymentStatus==='captured',amount_refunded:0,method:'upi'});
 const gateway={keyId,fetchPayment:async()=>{fetches++;if(failRead)throw Error('provider offline');return payment();},fetchOrder:async()=>({id:orderId,receipt:id,notes:{purchaseId:id,ownerHash:D.hash(uid)},amount:total,attempts:listEmpty?0:1,currency:'INR',status:orderStatus,amount_paid:orderStatus==='paid'?total:0,amount_due:orderStatus==='paid'?0:total}),fetchOrderPayments:async()=>({count:listEmpty?0:1,items:listEmpty?[]:[payment()]}),createOrder:async()=>{posts++;throw Error('unexpected creation');}};
 const service=createPaymentService({db,FieldValue:{increment:n=>n},Timestamp:{fromMillis:v=>v},getConfig:()=>({mode:'live',keyId:rotated?'rzp_live_new':keyId,keySecret:rotated?'new_secret':secret,previousKeys:rotated?{[keyId]:{secret,untilMs:time+10000}}:{},enabled:true}),now:()=>time,gatewayFactory:()=>gateway,audit:(n,d)=>log.push([n,d])});
 const req=data=>({data,auth:{uid,token:{mobileNo:row.mobileNo}},rawRequest:{ip:'127.0.0.1'}});
 const verifyReq=req({purchaseId:id,razorpay_order_id:orderId,razorpay_payment_id:paymentId,razorpay_signature:crypto.createHmac('sha256',secret).update(`${orderId}|${paymentId}`).digest('hex')});
 return {service,req,verifyReq,store,purchaseKey,entKey,id,paymentId,log,setPayment:v=>paymentStatus=v,setOrder:v=>orderStatus=v,setOffline:v=>failRead=v,fetches:()=>fetches,posts:()=>posts};
}
test('captured payment with paid provider order settles once and grants exact video credit; repeated verification/status is idempotent',async()=>{const s=setup();const r=await s.service.verify(s.verifyReq);assert.equal(r.status,'paid');assert.equal(s.store.get(s.entKey).grants[0].remainingCredits,1);assert.equal(s.store.get(s.purchaseKey).paymentConfirmationRequired,false);assert.equal((await s.service.verify(s.verifyReq)).status,'paid');assert.equal((await s.service.status(s.req({purchaseId:s.id}))).status,'paid');assert.equal(s.store.get(s.entKey).grants.length,1);assert.equal(s.posts(),0);});
test('captured callback with lagging order stays pending then exact-ID status activates despite empty list',async()=>{const s=setup({orderStatus:'attempted'});assert.equal((await s.service.verify(s.verifyReq)).status,'pending');assert.equal(s.store.get(s.purchaseKey).confirmationPaymentId,s.paymentId);assert.equal(s.store.get(s.entKey).grants.length,0);s.setOrder('paid');assert.equal((await s.service.status(s.req({purchaseId:s.id,closeUnpaid:false}))).status,'paid');assert.equal(s.store.get(s.entKey).grants[0].remainingCredits,1);});
test('lost provider response after signed callback is recoverable through explicit app membership refresh',async()=>{const s=setup({failRead:true});await assert.rejects(s.service.verify(s.verifyReq),/offline/);assert.equal(s.store.get(s.purchaseKey).confirmationPaymentId,s.paymentId);s.setOffline(false);const r=await s.service.entitlement(s.req({reconcilePending:true}));assert.equal(r.entitlement.services.video.remainingCredits,1);assert.equal(s.store.get(s.purchaseKey).status,'paid');assert.equal(s.posts(),0);});
test('authorized but uncaptured payment cannot activate or close',async()=>{const s=setup({paymentStatus:'authorized',orderStatus:'attempted'});assert.equal((await s.service.verify(s.verifyReq)).status,'pending');assert.equal((await s.service.status(s.req({purchaseId:s.id,closeUnpaid:true}))).status,'pending');assert.equal(s.store.get(s.entKey).grants.length,0);assert.equal(s.store.get(s.purchaseKey).checkoutClosedAtMs,undefined);});
test('invalid signature cannot record a recovery payment or grant access',async()=>{const s=setup();await assert.rejects(s.service.verify({...s.verifyReq,data:{...s.verifyReq.data,razorpay_signature:'0'.repeat(64)}}),/signature/);assert.equal(s.store.get(s.purchaseKey).confirmationPaymentId,undefined);assert.equal(s.fetches(),0);});
test('read-only status default does not close an unpaid order',async()=>{const s=setup({orderStatus:'created'});const r=await s.service.status(s.req({purchaseId:s.id}));assert.equal(r.status,'created');assert.equal(s.store.get(s.purchaseKey).checkoutClosedAtMs,undefined);});
test('previously committed paid purchase is not downgraded by stale provider status in a duplicate callback',async()=>{const s=setup();await s.service.verify(s.verifyReq);s.setOrder('attempted');s.setPayment('authorized');assert.equal((await s.service.verify(s.verifyReq)).status,'paid');assert.equal(s.store.get(s.entKey).grants.length,1);});
test("same-merchant rotation verifies an outstanding old signed checkout then grants once", async()=>{
  const s=setup({rotated:true});
  assert.equal((await s.service.verify(s.verifyReq)).status,"paid");
  assert.equal((await s.service.verify(s.verifyReq)).paymentId,s.paymentId);
  assert.equal(s.store.get(s.entKey).grants.length,1);
});
test("same-order retry permission follows current provider attempts",async()=>{
  for(const [paymentStatus,allowed] of [["created",true],["failed",true],["authorized",false]]) {
    const s=setup({paymentStatus,orderStatus:"attempted",listEmpty:false});
    const r=await s.service.status(s.req({purchaseId:s.id}));
    assert.equal(r.retryAllowed,allowed);
    assert.equal(r.orderId,"order_test"); assert.equal(s.posts(),0);
  }
});

test('new no-GST capture and old 18% order both settle at the original stored amount', async()=>{
 for(const noGst of [true,false]) {
  const s=setup({noGst}); const result=await s.service.verify(s.verifyReq);
  assert.equal(result.status,'paid');
  const sub=[...s.store.entries()].find(([k])=>k.startsWith('paymentVideoSubscriptions/'))?.[1];
  assert(sub); assert.equal(sub.PaymentAmount,noGst?100:118); assert.equal(sub.gstPercent,noGst?0:18); assert.equal(sub.gstAmount,noGst?0:18);
  assert.equal(s.store.get(s.purchaseKey).price.totalPaise,noGst?10000:11800);
  assert.equal(s.store.get(s.entKey).grants.length,1);
 }
});
