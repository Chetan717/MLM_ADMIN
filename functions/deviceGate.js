const crypto = require("node:crypto");
const { HttpsError } = require("firebase-functions/v2/https");

function verifyProof(proof, challenge, expected) {
  try {
    if (!proof || !/^[0-9a-f]{182}$/.test(proof.key) || !/^[0-9a-f]{128}$/.test(proof.signature)) throw Error();
    const der = Buffer.from(proof.key, "hex");
    const key = crypto.createPublicKey({key:der,type:"spki",format:"der"});
    const id = crypto.createHash("sha256").update(der).digest("hex").slice(0,32);
    if (key.asymmetricKeyDetails?.namedCurve !== "prime256v1" ||
        !key.export({type:"spki",format:"der"}).equals(der) || (expected && expected !== id) ||
        !crypto.verify("sha256", Buffer.from(JSON.stringify(challenge)),
          {key,dsaEncoding:"ieee-p1363"},Buffer.from(proof.signature,"hex"))) throw Error();
    return id;
  } catch {
    throw new HttpsError("permission-denied","Device verification failed. Reload on your approved browser.");
  }
}

async function gateway(base,secret,payload) {
  if (!/^https:\/\/[a-z0-9.-]+\/?$/i.test(base) || !secret || secret.length<32)
    throw new HttpsError("failed-precondition","Device service is not configured.");
  try {
    const response=await fetch(new URL("/internal/device",base),{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(9500),
      headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},
      body:JSON.stringify(payload),
    });
    if(response.status===409) throw new HttpsError("aborted","Device changed. Refresh and try again.");
    if(!response.ok) throw Error();
    const data=await response.json();
    if(!data || typeof data!=="object") throw Error();
    return data;
  } catch (e) {
    if(e instanceof HttpsError)throw e;
    throw new HttpsError("unavailable","Device verification unavailable. Please retry.");
  }
}

// A pending or blocked browser never receives a session or a custom token.
async function startDevice({identity,call,retire,prepare,activate,issue}) {
  const row=await call({...identity,op:"register"});
  if (row.access==="pending" || row.access==="denied")
    return {access:row.access,deviceId:identity.device};
  if(row.access!=="allowed" || !Number.isSafeInteger(row.revision)) throw new HttpsError("permission-denied","Approval required.");
  await prepare(row);
  if(row.uid) await retire(row.uid);
  const info=await activate();
  try {
    const result=await call({...identity,op:"activate",revision:row.revision,uid:info.uid,expires:info.expires});
    if(result.ok!==true) throw new Error("Session refused");
    return {token:await issue(),expiresAt:info.expires};
  } catch(error) {
    await retire(info.uid);
    await call({...identity,op:"end",uid:info.uid}).catch(()=>null);
    throw error;
  }
}
module.exports={verifyProof,gateway,startDevice};
