import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {generateKeyPairSync,sign,randomBytes,createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import worker from "../Cloudflare/src/index.js";

test("real callable handlers and Worker with local stores: approve, sign in, unlock, deny, sign out",async t=>{
  const require=createRequire(new URL("../functions/index.js",import.meta.url));
  const store=require("firebase-admin/firestore"),auth=require("firebase-admin/auth");
  const docs=new Map(), db=new DatabaseSync(":memory:");
  const hex=n=>randomBytes(n).toString("hex");
  const key=hex(32);
  const cf={DEVICE_GATE_KEY:key,DB:{prepare:sql=>({bind:(...args)=>{
    const s=db.prepare(sql);
    return {first:()=>s.get(...args),run:()=>({meta:s.run(...args)}),all:()=>({results:s.all(...args)})};
  }})}};
  db.exec(readFileSync(new URL("../Cloudflare/migrations/0004_admin_devices.sql",import.meta.url),"utf8"));
  const fs={
    collection:coll=>({where:()=>({select:()=>({get:async()=>({docs:[...docs].filter(([key])=>key.startsWith(coll+"/")).map(([key,value])=>({id:key.split("/")[1],data:()=>value}))})})}),doc:id=>{
      const k=coll+"/"+id;
      return {id,get:async()=>({id,data:()=>docs.get(k),exists:docs.has(k)}),
        delete:async()=>docs.delete(k),set:v=>docs.set(k,v),
        create:v=>{assert.ok(!docs.has(k));docs.set(k,v);},
        update:v=>docs.set(k,{...docs.get(k),...v})};
    }}),
    runTransaction:callback=>callback({get:r=>r.get(),set:(r,v)=>r.set(v),update:(r,v)=>r.update(v)})
  };
  process.env.DEVICE_GATE_KEY=key;
  process.env.ADMIN_DEVICE_WORKER_URL="https://worker.test";
  const revoked=[],issued=[];
  t.mock.method(store,"getFirestore",()=>fs);
  t.mock.method(auth,"getAuth",()=>({createCustomToken:async(uid,token)=>{issued.push({uid,token});return uid;},
    revokeRefreshTokens:async id=>revoked.push(id)}));
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    assert.equal(String(url),"https://worker.test/internal/device");
    return worker.fetch(new Request(url,init),cf);
  });
  const app=require("./index.js");
  docs.set("adminuser/boss",{active:true,role:"Master Admin",name:"Master"});
  docs.set("adminuser/staff",{active:true,role:"Designer",name:"Designer",ownerAdminId:"boss"});
  const password="Example#123",keys=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
  function proof(body){
    return {key:keys.publicKey.export({type:"spki",format:"der"}).toString("hex"),
      signature:sign("sha256",Buffer.from(JSON.stringify(body)),{key:keys.privateKey,dsaEncoding:"ieee-p1363"}).toString("hex")};
  }
  function request(actorId){
    const challengeId=hex(24),loginTicket=hex(32);
    docs.set("_panelOtpChallenges/"+challengeId,{panel:"admin",delivery:"email",verified:true,ownerId:"boss",
      ticketExpiresAt:store.Timestamp.fromMillis(Date.now()+60000),ticketHash:createHash("sha256").update(loginTicket).digest("hex")});
    return {data:{actorId,challengeId,loginTicket,password,proof:proof(["login",challengeId,loginTicket,actorId])}};
  }
  const login=req=>app.panelCreateSessionFromTwoFactor.run(req);
  const first=request("boss");
  const pending=await login(first);
  assert.equal(pending.access,"pending");
  assert.equal(issued.length,0);
  assert.equal([...docs.keys()].filter(k=>k.startsWith("_panelCredentials/")).length,0);
  await assert.rejects(login(first),/expired/);
  db.prepare("UPDATE admin_devices SET access='allowed' WHERE owner=actor AND device=?").run(pending.deviceId);
  const legacy="panel_"+hex(24),unrelated="panel_"+hex(24);
  docs.set("_panelSessions/"+legacy,{ownerId:"boss",panel:"admin"});
  docs.set("_panelSessions/"+unrelated,{ownerId:"someone",panel:"admin"});
  await login(request("boss"));
  assert.ok(revoked.includes(legacy));
  assert.ok(!revoked.includes(unrelated));
  const master=issued[0];
  assert.ok(master.token.adminDevice);
  assert.equal((await login(request("staff"))).access,"pending");
  const list=async()=> (await app.panelListSessions.run({auth:master,data:{}})).items;
  async function decide(action) {
    const {id,revision}=(await list()).find(i=>!i.current);
    return app.panelRevokeSession.run({auth:master,data:{id,revision,action}});
  }
  await decide("allowed");
  await login(request("staff"));
  const user=issued[1];
  await assert.rejects(app.panelListSessions.run({auth:user,data:{}}),/Master Admin/);
  assert.ok((await app.panelSessionStatus.run({auth:user})).valid);
  await app.panelUnlockSession.run({auth:user,data:{password,proof:proof(["unlock",user.uid])}});
  const bad=request("staff");bad.data.password="Wrong#123";
  await assert.rejects(login(bad),/Incorrect password/);
  await decide("denied");
  assert.ok(revoked.includes(user.uid));
  await assert.rejects(app.panelSessionStatus.run({auth:user}),/expired/);
  assert.equal((await login(request("staff"))).access,"denied");
  assert.equal((await list()).length,2);
  assert.equal(issued.length,2);
  await app.panelLogout.run({auth:master});
  assert.ok(revoked.includes(master.uid));
  assert.equal(db.prepare("SELECT count(*) n FROM admin_devices WHERE uid IS NOT NULL").get().n,0);
  db.close();
});
