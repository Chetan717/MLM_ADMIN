import {test, before, after} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {generateKeyPairSync, sign, randomUUID} from "node:crypto";
import worker from "../Cloudflare/src/index.js";
import {canViewActivity} from "../src/Utils/adminActivity.js";

const {publicKey,privateKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const originalFetch=globalThis.fetch;
const time=Math.floor(Date.now()/1000);
const admin={panel:"admin",adminId:"owner1",ownerAdminId:"owner1",role:"Master Admin",actorType:"owner",name:"Account owner"};
const staff={...admin,adminId:"member",actorType:"subuser",name:"Designer",role:"Designer",tabs:[]};
const base="https://example.test";
const db=new DatabaseSync(":memory:");
const queries=[];
const env={
  FIREBASE_PROJECT_ID:"example",
  WEB_ORIGINS:base,
  DB:{
    prepare(query){
      return {bind(...args){
        const st=db.prepare(query);
        return {run:()=>st.run(...args),all:()=>{queries.push({query,args});return {results:st.all(...args)};}};
      }};
    },
    batch(items){ for(const item of items)item.run(); },
  },
};
before(()=>{
  const ddl=readFileSync(new URL("../Cloudflare/migrations/0003_admin_activity.sql",import.meta.url),"utf8");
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
const row=(event="view",section="templates")=>({event,section,key:randomUUID()});

test("only the master owner can see the menu or directly read logs and names",async()=>{
  assert.equal(canViewActivity({...admin,id:"owner1"}),true);
  assert.equal(canViewActivity({...staff,role:"Master Admin",id:"member"}),false);
  for(const a of [staff,{...staff,role:"Master Admin"},{...admin,adminId:"wrong"},{...admin,panel:"marketing"}]){
    assert.equal((await req(a)).status,403);
    assert.equal((await req(a,"/activity?people=1")).status,403);
  }
  assert.equal(queries.length,0);
});

test("authentication, expiry, origin and route boundaries apply before recording", async()=>{
  assert.equal((await req(null)).status,401);
  assert.equal((await req({...admin,exp:time-1})).status,401);
  assert.equal((await req(admin,"/activity",null,"GET","https://elsewhere.test")).status,403);
  assert.equal((await req({...staff,panel:"marketing"},"/activity",[row()])).status,403);
  assert.equal((await req(staff,"/tasks")).status,403);
  assert.equal((await req(admin,"/activity",null,"DELETE")).status,405);
  const preflight=await req(null,"/activity",null,"OPTIONS");
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get("access-control-allow-origin"),base);
});

test("reject spoofed actor, malformed actions, large batches and invalid cursors",async()=>{
  for(const rows of [[{...row(),actor:"owner1"}],[row("fake")],[row("view","bad")],[],Array.from({length:13},()=>row())]){
    assert.equal((await req(staff,"/activity",rows)).status,400);
  }
  for(const q of ["before=abc","day=2026-02-31","day=2026-02-01x"]){
    assert.equal((await req(admin,"/activity?"+q)).status,400);
  }
});

test("admins without task permission write safely, retry is idempotent, reads are tenant scoped",async()=>{
  const rows=[row("login","session"),...Array.from({length:10},()=>row())];
  for(let n=0;n<2;n++)assert.equal((await req(staff,"/activity",rows)).status,204);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM admin_activity").get().n,11);
  const others={...admin,ownerAdminId:"other",adminId:"other"};
  assert.equal((await req(others,"/activity",[row("login","session")])).status,204);
  const people=await (await req(admin,"/activity?people=1")).json();
  assert.deepEqual(people.items,[{actor:"member",name:"Designer",role:"Designer"}]);
  const list=await req(admin);
  assert.equal(list.headers.get("cache-control"),"no-store");
  const first=await list.json();
  assert.equal(first.items.length,5);
  assert.ok(first.items.every(r=>r.actor==="member" && r.role==="Designer"));
  assert.equal((await req(admin,"/activity",[row()])).status,204);
  const second=await (await req(admin,"/activity?before="+first.next)).json();
  const third=await (await req(admin,"/activity?before="+second.next)).json();
  assert.equal(second.items.length,5);
  assert.equal(third.items.length,1);
  assert.equal(third.next,null);
  assert.deepEqual([...first.items,...second.items,...third.items].map(x=>x.id),Array.from({length:11},(_,i)=>11-i));
});

test("day boundary in IST, indexed actor pagination and no count or offset queries",async()=>{
  db.exec("UPDATE admin_activity SET logged_at="+Date.parse("2026-12-09T18:29:59Z")+" WHERE actor='member'");
  db.exec("UPDATE admin_activity SET logged_at="+Date.parse("2026-12-09T18:30:00Z")+" WHERE id=1");
  const list=await (await req(admin,"/activity?actor=member&day=2026-12-10")).json();
  assert.deepEqual(list.items.map(x=>x.id),[1]);
  for(const {query,args} of queries.filter(q=>q.query.includes("FROM admin_activity"))){
    assert.match(query,/LIMIT 6$/);
    assert.doesNotMatch(query,/COUNT|OFFSET/i);
    const plan=db.prepare("EXPLAIN QUERY PLAN "+query).all(...args).map(r=>r.detail).join(" ");
    assert.match(plan,/SEARCH admin_activity USING INDEX activity_(by_actor|feed)/);
    assert.doesNotMatch(plan,/TEMP B-TREE/);
  }
});
