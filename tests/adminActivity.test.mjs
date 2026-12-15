import {test, before, after} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {generateKeyPairSync, sign, randomBytes} from "node:crypto";
import worker from "../Cloudflare/src/index.js";
import gate from "../functions/deviceGate.js";
import {isMaster} from "../src/Utils/securityDevice.js";

const {publicKey,privateKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const originalFetch=globalThis.fetch;
const time=Math.floor(Date.now()/1000);
const admin={panel:"admin",adminId:"owner1",ownerAdminId:"owner1",role:"Master Admin",actorType:"owner",name:"Account owner"};
const staff={...admin,adminId:"member",actorType:"subuser",name:"Designer",role:"Designer",tabs:[]};
const base="https://example.test";
const db=new DatabaseSync(":memory:");
const queries=[];
const env={
  DEVICE_GATE_KEY:randomBytes(32).toString("hex"),
  FIREBASE_PROJECT_ID:"example",
  WEB_ORIGINS:base,
  DB:{
    prepare(query){
      return {bind(...args){
        const st=db.prepare(query);
        return {first:()=>st.get(...args),run:()=>({meta:st.run(...args)}),all:()=>{queries.push({query,args});return {results:st.all(...args)};}};
      }};
    },
    batch(items){ for(const item of items)item.run(); },
  },
};
before(()=>{
  const ddl=readFileSync(new URL("../Cloudflare/migrations/0004_admin_devices.sql",import.meta.url),"utf8");
  db.exec(ddl);db.exec(ddl);
  globalThis.fetch=async url=>{
    assert.match(String(url),/^https:\/\/www.googleapis.com\/service_accounts\/v1\/jwk\//);
    return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"test"}]});
  };
});
after(()=>{globalThis.fetch=originalFetch;db.close();});

function token(actor){
  const enc=object=>Buffer.from(JSON.stringify(object)).toString("base64url");
  const msg=enc({kid:"test",alg:"RS256"})+"."+enc({
    sub:"session",aud:"example",iss:"https://securetoken.google.com/example",
    exp:time+600,iat:time,auth_time:time,...actor,
  });
  return msg+"."+sign("RSA-SHA256",Buffer.from(msg),privateKey).toString("base64url");
}
function req(actor, url="/activity", body, method=body?"POST":"GET",origin=base){
  const headers={Origin:origin,"Content-Type":"application/json"};
  if(actor)headers.Authorization="Bearer "+token(actor);
  return worker.fetch(new Request(base+url,{method,headers,body:body?JSON.stringify(body):undefined}),env);
}
const main={op:"register",actor:"owner1",owner:"owner1",role:"Master Admin",name:"Owner",device:"a".repeat(32),label:"Edge on Windows"};
const other={...main,actor:"member",role:"Designer",name:"Staff",device:"b".repeat(32)};
const uid=()=>"panel_"+randomBytes(24).toString("hex");
const account={...main,uid:uid(),expires:Date.now()+360000};
const member={...other,uid:uid(),expires:Date.now()+360000};
const internal=(p,key=env.DEVICE_GATE_KEY)=>worker.fetch(new Request(base+"/internal/device",{
  method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(p)
}),env);
async function call(p) {
  const r=await internal(p);
  if(!r.ok) throw Error("status "+r.status);
  return r.json();
}
const pulse=a=>req(a,"/devices/pulse",{});
const claims={...staff,adminDevice:member.device,sub:member.uid};
test("device identity requires the private key and correct OTP ticket context",async()=>{
  const keys=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
  const context=["login","challenge","ticket","actor"];
  const proof={key:keys.publicKey.export({type:"spki",format:"der"}).toString("hex"),
    signature:sign("sha256",Buffer.from(JSON.stringify(context)),{key:keys.privateKey,dsaEncoding:"ieee-p1363"}).toString("hex")};
  const id=gate.verifyProof(proof,context);
  assert.match(id,/^[a-f0-9]{32}$/);
  assert.throws(()=>gate.verifyProof({key:proof.key},context));
  assert.throws(()=>gate.verifyProof(proof,[...context,"newTicket"]));
  assert.throws(()=>gate.verifyProof(proof,context,main.device));
});
test("old events are disabled and internal control requires a server credential",async()=>{
  assert.equal((await req(admin,"/activity",[])).status,410);
  assert.equal((await req(admin)).status,410);
  assert.equal((await internal(main,token(admin))).status,403);
  assert.equal((await pulse(staff)).status,403);
  assert.equal((await pulse(null)).status,401);
  assert.equal(isMaster({id:"owner1",...admin}),true);
  assert.equal(isMaster({id:"owner1",...admin,actorType:"subuser"}),false);
});
test("first master requires manual setup, same browser stays pending, no tokens",async()=>{
  const pending=await call(main);
  assert.equal(pending.access,"pending");
  assert.equal((await call(main)).id,pending.id);
  await assert.rejects(call({...account,op:"activate",revision:1}));
  db.prepare("UPDATE admin_devices SET access='allowed' WHERE actor=owner AND device=?").run(main.device);
  await call({...account,op:"activate",revision:1});
  const pendingStaff=await gate.startDevice({identity:other,call});
  assert.deepEqual(pendingStaff,{deviceId:other.device,access:"pending"});
  assert.equal((await call(other)).revision,1);
  assert.equal((await pulse(claims)).status,403);
  assert.equal(db.prepare("SELECT count(*) n FROM admin_devices").get().n,2);
});
test("only active master can approve, stale changes and own-device denial blocked",async()=>{
  const page=await call({...account,op:"list"});
  assert.equal(page.items.length,2);
  assert.equal(page.items[1].current,true);
  assert.ok(!("uid" in page.items[1]));
  await assert.rejects(call({...account,op:"change",id:page.items[1].id,revision:2,action:"denied"}));
  await assert.rejects(call({...member,op:"list"}));
  await assert.rejects(call({...account,uid:uid(),op:"list"}));
  const allow={...account,op:"change",id:page.items[0].id,revision:1,action:"allowed"};
  assert.equal((await call(allow)).ok,true);
  await assert.rejects(call(allow),/409/);
  assert.equal((await pulse(claims)).status,403);
});
test("fresh approved sign-in activates one device and heartbeat updates that same row",async()=>{
  const result=await gate.startDevice({identity:other,call,prepare:async()=>{},activate:async()=>member,issue:async()=>"token"});
  assert.equal(result.token,"token");
  assert.equal((await pulse(claims)).status,204);
  assert.equal((await pulse({...claims,sub:uid()})).status,403);
  assert.equal((await req(claims,"/tasks")).status,403);
  await assert.rejects(call({...member,op:"list"}));
  db.prepare("UPDATE admin_devices SET seen=? WHERE actor='member'").run(Date.now()-181000);
  const list=async()=> (await call({...account,op:"list"})).items[0];
  const offline=await list();
  assert.equal(offline.live,false);
  assert.ok(offline.offline);
  assert.equal((await pulse(claims)).status,204);
  const live=await list();
  assert.equal(live.live,true);
  assert.equal(live.offline,offline.offline);
  assert.equal(live.id,offline.id);
});
test("denial stops active tokens, repeat attempts do not reopen denied access",async()=>{
  const {id,revision}=await call(other);
  const deny={...account,op:"change",action:"denied",id,revision};
  assert.equal((await call({...deny,op:"inspect"})).uid,member.uid);
  await call(deny);
  assert.equal((await pulse(claims)).status,403);
  assert.equal((await gate.startDevice({identity:other,call})).access,"denied");
  assert.equal((await call(other)).id,id);
  await assert.rejects(call({...member,op:"activate",revision}));
  const result=await call({...account,op:"list",filter:"denied"});
  assert.equal(result.items.length,1);
  assert.ok(result.items[0].offline);
  await call({...deny,revision:revision+1,action:"allowed"});
  assert.equal((await pulse(claims)).status,403);
});
test("same device replacement, late logout and later end are scoped to one UID",async()=>{
  const next={...member,uid:uid()};
  const row=await call(other);
  await call({...next,op:"activate",revision:row.revision});
  await call({...member,op:"end"});
  assert.equal((await call(other)).uid,next.uid);
  await call({...next,op:"end"});
  assert.equal((await call(other)).uid,null);
  assert.equal((await call(other)).access,"allowed");
});
test("list is tenant scoped with 5 rows per page, no count, no offset",async()=>{
  const more={...other,owner:"unrelated"};
  await call(more);
  for(let i=0;i<7;i++)await call({...other,actor:"user"+i});
  const page=await call({...account,op:"list"}),last=await call({...account,op:"list",before:page.next});
  assert.equal(page.items.length,5);
  assert.equal(last.items.length,4);
  assert.equal(last.next,null);
  assert.equal(new Set([...page.items,...last.items].map(i=>i.id)).size,9);
  for (const {query,args} of queries) {
    assert.doesNotMatch(query,/OFFSET|COUNT\(/i);
    const plan=db.prepare("EXPLAIN QUERY PLAN "+query).all(...args).map(i=>i.detail).join();
    assert.match(plan,/SEARCH admin_devices USING INDEX admin_device_(list|access)/);
  }
});
test("rejected activation never issues a token and removes temporary session",async()=>{
  const retired=[];
  await assert.rejects(gate.startDevice({identity:other,
    call:async p=>{if(p.op==="register")return {access:"allowed",revision:4};if(p.op==="activate")throw Error("conflict");},
    retire:async uid=>retired.push(uid),prepare:async()=>{},activate:async()=>member,issue:async()=>assert.fail("issued")}),/conflict/);
  assert.deepEqual(retired,[member.uid]);
});
