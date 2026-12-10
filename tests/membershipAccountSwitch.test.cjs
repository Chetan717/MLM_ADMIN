const test=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const parent=fs.existsSync(path.join(__dirname,'../functions/membershipHandoff.js'))?'../functions':'..';
const H=require(path.join(__dirname,parent,'membershipHandoffCore.js'));
const src=fs.readFileSync(path.join(__dirname,parent,'membershipHandoff.js'),'utf8');
const A='mobile_9999999999',B='mobile_8888888888';
test('valid app B link replaces browser A, consumes once and retains source session timestamp',async()=>{
 const token=H.newToken(), now=Date.now(), t=Math.floor(now/1000)-10;
 let value={uid:B,tokenHash:H.hash(token),expiresAtMs:now+60000,sourceAuthTime:t};
 const minted=[];
 class HttpsError extends Error {constructor(code,message){super(message);this.code=code}}
 const doc={id:B,ref:{},data:()=>value};
 const db={collection:()=>({where:()=>({limit:()=>({})})}),runTransaction:async fn=>fn({get:async()=>({empty:!value.tokenHash,docs:[doc]}),update:(_,patch)=>{value={...value,...patch}}})};
 const ctx={exports:{},require:name=>{
  if(name==='firebase-functions/v2/https')return {onCall:(_,fn)=>fn,HttpsError};
  if(name==='firebase-functions/params')return {defineBoolean:()=>({value:()=>true})};
  if(name==='firebase-admin/auth')return {getAuth:()=>({getUser:async uid=>({uid}),createCustomToken:async(uid,claims)=>{minted.push({uid,claims});return 'B-token'}})};
  if(name==='firebase-admin/firestore')return {getFirestore:()=>db,Timestamp:{}};
  if(name==='./membershipHandoffCore')return H;
  throw Error(name);
 }};
 vm.runInNewContext(src,ctx);
 const redeem=ctx.exports.membershipHandoff;
 const req={auth:{uid:A,token:{auth_time:t}},data:{action:'redeem',token}};
 const result=await redeem(req);assert.equal(result.uid,B);assert.equal(result.customToken,'B-token');
 assert.equal(minted[0].uid,B);assert.equal(minted[0].claims.membershipSourceAuthTime,t);
 await assert.rejects(redeem(req),{code:'permission-denied'});assert.equal(minted.length,1);
});
