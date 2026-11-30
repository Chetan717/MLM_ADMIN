"use strict";
const { onCall,HttpsError } = require('firebase-functions/v2/https');
const { defineBoolean } = require('firebase-functions/params');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore,Timestamp } = require('firebase-admin/firestore');
const H = require('./membershipHandoffCore');
const enabled = defineBoolean('MEMBERSHIP_HANDOFF_ENABLED',{default:false});
const unavailable=()=>new HttpsError('failed-precondition','Secure browser access is unavailable. Sign in on the website.');
const invalid=()=>new HttpsError('permission-denied','This login link is expired or unavailable. Open a new link from your app.');
async function account(uid,t) {
  let user;
  try { user=await getAuth().getUser(uid); } catch { throw invalid(); }
  if(user.disabled || !H.eligibleAccount(uid,user.customClaims) || Date.parse(user.tokensValidAfterTime||'1970-01-01')>t*1000) throw invalid();
  return user;
}
exports.membershipHandoff = onCall({region:'asia-south1',cors:['https://app.mlmlive.in'],maxInstances:3,concurrency:20,timeoutSeconds:20,memory:'256MiB'},async request=>{
  if(!enabled.value()) throw unavailable();
  const data=request.data||{}, db=getFirestore(), col=db.collection('_membershipHandoffs'), now=Date.now();
  if(data.action==='issue') {
    const uid=request.auth?.uid, claims=request.auth?.token||{}, t=H.sourceAuthTime(claims,now);
    if(!t || !H.eligibleAccount(uid,claims)) throw new HttpsError('unauthenticated','Sign in again before opening the website.');
    await account(uid,t);
    const token=H.newToken(), ref=col.doc(uid);
    await db.runTransaction(async tx=>{
      const previous=(await tx.get(ref)).data()||{}, rate=H.nextIssue(previous,now);
      if(!rate) throw new HttpsError('resource-exhausted','Please wait before opening another link.');
      tx.set(ref,{...rate,uid,tokenHash:H.hash(token),sourceAuthTime:t,expiresAtMs:Math.min(now+H.TTL_MS,t*1000+7*86400000),cleanupAt:Timestamp.fromMillis(now+86400000)});
    });
    return {token};
  }
  if(data.action==='redeem') {
    const token=data.token;
    if(typeof token!=='string'||!H.tokenPattern.test(token)) throw invalid();
    const digest=H.hash(token);
    const result=await db.runTransaction(async tx=>{
      const snap=await tx.get(col.where('tokenHash','==',digest).limit(1));
      if(snap.empty) throw invalid();
      const doc=snap.docs[0], value=doc.data();
      if(!H.validRecord(value,digest,Date.now()) || value.uid!==doc.id || !H.eligibleAccount(value.uid)) throw invalid();
      if(request.auth?.uid && request.auth.uid!==value.uid) throw new HttpsError('failed-precondition','A different account is signed in on this browser. Sign out first and open a new link.');
      // Consume atomically but keep the short-lived per-user rate-limit record.
      tx.update(doc.ref,{tokenHash:null,expiresAtMs:0});
      return {uid:value.uid,sourceAuthTime:value.sourceAuthTime};
    });
    await account(result.uid,result.sourceAuthTime);
    if(request.auth?.uid===result.uid && H.sourceAuthTime(request.auth.token)) {
      await account(result.uid,H.sourceAuthTime(request.auth.token));
      return {reuse:true};
    }
    // Only a customer UID and original session timestamp are carried over. No admin claims.
    const customToken=await getAuth().createCustomToken(result.uid,{mobileNo:H.uidPattern.exec(result.uid)[1],membershipSourceAuthTime:result.sourceAuthTime});
    return {customToken,maskedMobile:'••••••'+result.uid.slice(-4)};
  }
  throw new HttpsError('invalid-argument','Invalid request.');
});
