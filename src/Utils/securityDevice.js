export function getDeviceInfo() {
  const ua = navigator.userAgent || "";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Unknown OS";
  return { label: `${browser} on ${os}`, browser, os, language: navigator.language || "", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "" };
}


export function isMaster(s) {
  return !!s?.id && s.id===s.ownerAdminId && s.actorType==="owner" && s.role==="Master Admin";
}

const hex = b => Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,"0")).join("");
// Generate outside the transaction, but pick a single winning key across tabs.
async function readOrCreate(candidate) {
  const db=await new Promise((resolve,reject)=>{
    const open=indexedDB.open("mlmlive-admin-identity",1);
    open.onupgradeneeded=()=>open.result.createObjectStore("identity");
    open.onsuccess=()=>resolve(open.result);
    open.onerror=()=>reject(open.error);
  });
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction("identity",candidate?"readwrite":"readonly");
      const store=tx.objectStore("identity");
      const read=store.get("browser");
      read.onsuccess=()=>{ if(!read.result && candidate) store.add(candidate,"browser"); };
      tx.oncomplete=()=>resolve(read.result || candidate);
      tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}
async function keys() {
  if(!window.isSecureContext || !crypto.subtle || !window.indexedDB)
    throw Error("Device approval requires HTTPS and browser storage.");
  try {
    const pair=await readOrCreate() || await readOrCreate(await crypto.subtle.generateKey(
      {name:"ECDSA",namedCurve:"P-256"},false,["sign","verify"]));
    const der=await crypto.subtle.exportKey("spki",pair.publicKey);
    return {id:hex(await crypto.subtle.digest("SHA-256",der)).slice(0,32),key:hex(der),signer:pair.privateKey};
  } catch { throw Error("Enable browser storage for device approval."); }
}
let identity;
export function browserIdentity() {
  return identity ??= keys().catch(e=>{identity=null;throw e;});
}
export async function deviceProof(challenge) {
  const {key,signer}=await browserIdentity();
  const signature=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},signer,
    new TextEncoder().encode(JSON.stringify(challenge)));
  return {key,signature:hex(signature)};
}

export function monitorDevice(user,expires,stopSession,worker) {
  let stopped=false, busy=false, last=0, okUntil=Date.now()+180000;
  const base=(worker||import.meta.env.VITE_TASK_API_URL||"").trim().replace(/\/+$/,"");
  const stop=()=>{if(!stopped){stopped=true;stopSession();}};
  async function beat() {
    if(stopped||busy) return;
    if(Date.now()>=expires) return stop();
    if(document.hidden || (Date.now()-last<10000)) return;
    last=Date.now();busy=true;
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),12000);
    try {
      if(!base) throw Error("Missing Worker URL");
      const r=await fetch(base+"/devices/pulse",{method:"POST",cache:"no-store",signal:controller.signal,
        headers:{Authorization:"Bearer "+await user.getIdToken()}});
      if(r.status===401||r.status===403)return stop();
      if(r.status!==204) throw Error("Device check failed");
      okUntil=Date.now()+180000;
    } catch {
      if(Date.now()>=okUntil)stop();
    } finally { busy=false;clearTimeout(timeout); }
  }
  const first=setTimeout(beat,0);
  const timer=setInterval(beat,75000);
  const expiry=setTimeout(stop,Math.max(0,expires-Date.now()));
  document.addEventListener("visibilitychange",beat);
  window.addEventListener("online",beat);
  return ()=>{
    stopped=true;clearInterval(timer);clearTimeout(first);clearTimeout(expiry);
    window.removeEventListener("online",beat);document.removeEventListener("visibilitychange",beat);
  };
}
