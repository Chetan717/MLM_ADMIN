const test=require('node:test'),assert=require('node:assert/strict');
const {createPaymentService}=require('../functions/paymentService');const D=require('../functions/paymentDomain');
function setup({status='created',paymentItems=[],amountPaid=0,providerStatus='created',offline=false}={}){
 const time=1800000000000,uid='mobile_9999999999',id='p_old',keyId='rzp_test_example';
 const row={id,uid,mode:'test',keyId,plan:{planId:'old'},quoteId:'a'.repeat(64),price:{totalPaise:29382},orderId:'order_old',status,createdAtMs:time-10000,expiresAtMs:time+1800000};
 const data=new Map([['paymentPurchases/'+id,row],['_paymentCheckoutLocks/'+D.hash(`test:${uid}:app:mlmlive`),{purchaseId:id}]]);let providerPosts=0,updates=[];
 const snap=(k)=>({exists:data.has(k),data:()=>data.get(k)});
 const doc=(k)=>({k,get:async()=>snap(k)});
 const db={collection:c=>({doc:k=>doc(c+'/'+k)}),runTransaction:fn=>fn({get:async r=>snap(r.k),set:(r,v)=>data.set(r.k,{...data.get(r.k),...v}),update:(r,v)=>{updates.push([r.k,v]);data.set(r.k,{...data.get(r.k),...v});}})};
 const gateway={keyId,fetchOrder:async()=>{if(offline)throw Error('offline');const purchase=[...data.values()].filter(value=>value.orderId===row.orderId).at(-1);return {id:row.orderId,receipt:purchase.id,notes:{purchaseId:purchase.id,ownerHash:D.hash(uid)},amount:29382,currency:'INR',attempts:paymentItems.length,status:providerStatus,amount_paid:amountPaid,amount_due:29382-amountPaid};},fetchOrderPayments:async()=>({count:paymentItems.length,items:paymentItems.map((p,i)=>({id:'pay_'+i,order_id:row.orderId,amount:29382,currency:'INR',...p}))}),createOrder:async()=>{providerPosts++;throw Error('unexpected POST');}};
 const service=createPaymentService({db,FieldValue:{},Timestamp:{fromMillis:v=>v},getConfig:()=>({mode:'test',keyId,keySecret:'secret',enabled:true}),now:()=>time,gatewayFactory:()=>gateway});
 const req=(data)=>({data,auth:{uid,token:{mobileNo:'9999999999'}},rawRequest:{ip:'127.0.0.1'}});
 return {service,req,data,time,updates,providerPosts:()=>providerPosts};
}
test('real status callable closes unpaid order early and retains its binding for the capture audit',async()=>{const s=setup();const out=await s.service.status(s.req({purchaseId:'p_old',closeUnpaid:true}));assert.equal(out.status,'expired');const row=s.data.get('paymentPurchases/p_old');assert.equal(row.checkoutClosedAtMs,s.time);assert.equal(row.nextReconcileAtMs,null);assert.equal(row.orderId,'order_old');assert.equal(row.paymentConfirmationRequired,false);});
test('real status callable returns failed for confirmed declined payment',async()=>{const s=setup({providerStatus:'attempted',paymentItems:[{status:'failed'}]});const out=await s.service.status(s.req({purchaseId:'p_old',closeUnpaid:true}));assert.equal(out.status,'failed');});
test('authorized or uncertain provider payment cannot be closed',async()=>{for(const options of [{providerStatus:'attempted',paymentItems:[{status:'authorized'}]},{providerStatus:'paid',amountPaid:29382},{providerStatus:'attempted',paymentItems:[{status:'created'}]}]){const s=setup(options);const out=await s.service.status(s.req({purchaseId:'p_old',closeUnpaid:true}));assert.equal(out.status,'pending');assert.equal(s.data.get('paymentPurchases/p_old').paymentConfirmationRequired,true);assert.equal(s.data.get('paymentPurchases/p_old').checkoutClosedAtMs,undefined);}});
test('network failure cannot mark checkout closed',async()=>{const s=setup({offline:true});await assert.rejects(s.service.status(s.req({purchaseId:'p_old',closeUnpaid:true})),/offline/);assert.equal(s.data.get('paymentPurchases/p_old').status,'created');});
test('new request cannot reuse old order even with same quote; no provider POST',async()=>{const s=setup();await assert.rejects(s.service.create(s.req({planId:'old',quoteId:'a'.repeat(64),requestId:'fresh',couponCode:''})),e=>e.code==='failed-precondition'&&e.details.pendingCheckout.purchaseId==='p_old');assert.equal(s.providerPosts(),0);});
test('new quote cannot reuse old order; no provider POST',async()=>{const s=setup();await assert.rejects(s.service.create(s.req({planId:'new',quoteId:'b'.repeat(64),requestId:'fresh',couponCode:''})),e=>e.code==='failed-precondition'&&e.details.pendingCheckout.price.totalPaise===29382);assert.equal(s.providerPosts(),0);});
test('V31 expired idempotent create replay recovers known order and returns failed, never a new provider POST',async()=>{
 const s=setup({providerStatus:'attempted',paymentItems:[{status:'failed'}]});
 const row=s.data.get('paymentPurchases/p_old');
 const id=`p_${D.hash(`test:${row.uid}:lost_request`).slice(0,36)}`;
 s.data.set('paymentPurchases/'+id,{...row,id,expiresAtMs:s.time-1});
 const out=await s.service.create(s.req({planId:'old',quoteId:row.quoteId,requestId:'lost_request',couponCode:''}));
 assert.equal(out.purchaseId,id);assert.equal(out.status,'failed');assert.equal(s.providerPosts(),0);
});
test('V31 expired replay with authorized attempt remains pending',async()=>{
 const s=setup({providerStatus:'attempted',paymentItems:[{status:'authorized'}]});
 const row=s.data.get('paymentPurchases/p_old');
 const id=`p_${D.hash(`test:${row.uid}:lost_request`).slice(0,36)}`;
 s.data.set('paymentPurchases/'+id,{...row,id,expiresAtMs:s.time-1});
 const out=await s.service.create(s.req({planId:'old',quoteId:row.quoteId,requestId:'lost_request',couponCode:''}));
 assert.equal(out.status,'pending');assert.equal(s.providerPosts(),0);
});
