import assert from "node:assert/strict";
import test from "node:test";
import m from "../functions/pushAutomation.js";
import service from "../functions/pushService.js";
const base = { id: "morning", type: "Good_Morning", mainType: "General", kind: "template",
  title: "Hi {name}", body: "नमस्कार {name}, {design}", time: "07:00", picks: [], enabled: true };
const template = { id: "template1", SelectType: base.type, MainType: base.mainType, Subtype: "Flowers",
  Active: true, Launched: true, GraphicsLink: Array.from({length: 36}, (_, i) => ({id: i+1,
    url: "https://cdn.example.com/bg"+i+".jpg", suggestionImage:"https://cdn.example.com/show"+i+".jpg" })) };
const ref = {template:"template1",graphic:"2"};
const ms = date => Date.parse(date + "+05:30");
test("IST schedule covers midnight, delayed ticks, activation time and duplicate triggers", () => {
  const rule = {...base,time:"23:59"};
  assert.equal(m.dueDay(rule,ms("2026-12-16T00:02:00")), "2026-12-15");
  assert.equal(m.dueDay({...rule,lastDay:"2026-12-15"},ms("2026-12-16T00:02:00")), "");
  assert.equal(m.dueDay({...base,changedAt:ms("2026-12-16T07:03:00")},ms("2026-12-16T07:05:00")), "");
  for (const time of ["06:59","07:16"]) assert.equal(m.dueDay(base,ms("2026-12-16T"+time+":00")), "");
  assert.equal(m.dueDay({...base,enabled:false},ms("2026-12-16T07:00:00")), "");
});
test("30+ different images, including a reorder, per-month reset and no consecutive repeat", () => {
  const items=m.designs([template],base);
  const seen=new Set();
  const rule={...base};
  for(let day=1;day<=31;day++){
    const r=m.rotate(items.reverse(),rule,"2026-12-"+String(day).padStart(2,"0"));
    assert.ok(!seen.has(r.choice.picture)); seen.add(r.choice.picture); rule.rotation=r.rotation;
  }
  const r=m.rotate(items,rule,"2027-01-01");
  assert.equal(r.rotation.used.length,1);
  assert.ok(r.rotation.used.every(row => !Array.isArray(row)));
  assert.notEqual(r.choice.background,rule.rotation.last.bg);
});
test("short pools exhaust unique graphics first and ignore duplicate backgrounds",()=>{
  const [a,b]=m.designs([template],base);
  const items=[a,b,{...b,picture:"b-copy"}], rule={...base};
  const sequence=Array.from({length:6},()=>{
    const r=m.rotate(items,rule,"2026-12-12"); rule.rotation=r.rotation;return r.choice.background;
  });
  assert.equal(new Set(sequence).size,2);
  for(let i=1;i<6;i++) assert.notEqual(sequence[i],sequence[i-1]);
});
test("only live graphics for matching festival date and company are eligible",()=>{
  const f={...template,SelectType:"Festival",Date:"2026-12-16"};
  const rule={...base,type:"Festival", picks:[ref]};
  assert.equal(m.designs([f],rule,"2026-12-17").length,0);
  assert.equal(m.designs([f],rule,f.Date)[0].imageUrl,f.GraphicsLink[1].suggestionImage);
  for(const prop of ["Launched","Active"]) assert.equal(m.designs([{...template,[prop]:false}],base).length,0);
  assert.equal(m.designs([{...template,GraphicsLink:[{...template.GraphicsLink[0],active:"false"}]}],base).length,0);
  assert.equal(m.designs([{...template,MainType:"MLM",Company:"A"}],{...base,mainType:"MLM",company:"a"}).length,0);
  assert.equal(m.allowed({design:{company:"A"}},{active:true,validUntil:200,company:"B"},100),false);
});
test("name on both transports, anonymous fallback, only trusted editor link and home",()=>{
  const d=m.designs([template],base)[0];
  const campaign={...base,design:d,...m.destination("https://app.mlmlive.in",d)};
  const msg=m.message(campaign,{name:"John",token:"t"});
  assert.equal(msg.title,"Hi John");
  assert.equal(msg.body,"नमस्कार John, Flowers");
  assert.equal(msg.data.url,"https://app.mlmlive.in/?pushTemplate=template1&pushGraphic=1&pushType=Good_Morning&pushMain=General");
  assert.equal(msg.richContent.image,d.imageUrl);
  assert.equal(m.message(campaign,{platform:"web",token:"t"}).data.title,"Hi दोस्त");
  assert.equal(m.destination("https://app.mlmlive.in").url,"https://app.mlmlive.in/");
  assert.equal(m.message({...campaign,body:"अ".repeat(1500)},{name:"John"}),null);
});
test("invalid schedules, unauthorized destinations and external images",()=>{
  assert.throws(()=>m.normalize({...base,time:"25:00"},true));
  assert.throws(()=>m.normalize(base,false));
  assert.throws(()=>m.normalize({...base,kind:"general",imageUrl:"http://localhost/foo"},false));
  assert.throws(()=>m.normalize({...base,mainType:"MLM"},true));
  assert.equal(m.normalize({...base,kind:"general",url:"https://other.example"},false).url,undefined);
});

// In-memory Firestore and transport stand-ins. No credentials, network or production records.
function setup(){
  const rows=new Map(), calls=[], reads=[];
  const clone=structuredClone;
  let serial=0;
  function collection(name,filters=[],max=Infinity,after=""){
    const doc=(id="d"+(++serial))=>{
      const k=name+"/"+id;
      const ref={id, get:async()=>({exists:rows.has(k),data:()=>clone(rows.get(k)),id,ref,updateTime:{toMillis:()=>1}}),
        set:async(v,options)=>rows.set(k,clone({...options?.merge?rows.get(k):{},...v})),
        update:async v=>ref.set(v,{merge:true}),create:async v=>{if(rows.has(k))throw {code:6};await ref.set(v)},
        delete:async()=>rows.delete(k)};
      return ref;
    };
    return {doc, where:(k,op,v)=>collection(name,[...filters,r=>op==="in"?v.includes(r[k]):r[k]===v],max,after),
      startAfter:s=>collection(name,filters,max,s.id),limit:n=>collection(name,filters,n,after),
      get:async()=>{
        reads.push(name);
        const ids=[...rows.keys()].filter(k=>k.startsWith(name+"/")&&k.split("/")[1]>after&&filters.every(fn=>fn(rows.get(k))))
          .sort().slice(0,max).map(k=>k.split("/")[1]);
        return {docs:await Promise.all(ids.map(k=>doc(k).get())),size:ids.length};
      }};
  }
  let chain=Promise.resolve();
  const db={collection,runTransaction:fn=>{
    const promise=chain.then(()=>fn({get:r=>r.get(),set:(r,...args)=>r.set(...args),update:(r,...args)=>r.update(...args)}));
    chain=promise.catch(()=>{});return promise;
  }};
  const deps={db,FieldValue:{serverTimestamp:Date.now,delete:()=>null},origin:"https://app.mlmlive.in",
    catalogKey:{general:t=>t,festival:d=>d},readCatalogJson:async()=>({items:[template]}),
    serializeTemplate:(id,t)=>({...t,id}),validExpo:()=>true,hash:s=>s,rateLimit:async()=>{},
    authenticatedMobile:()=> "1234567890",projectId:"p", HttpsError:class extends Error{constructor(code,msg){super(msg);this.code=code}},
    sendExpo:async msgs=>{calls.push(msgs);return msgs.map(()=>({status:"ok"}))},
    sendWeb:async msgs=>{calls.push(msgs);return {responses:msgs.map(()=>({success:true}))}}};
  rows.set("mlmtemplate/template1",template);
  return {api:service.createPushService(deps),rows,calls,reads};
}
test("two concurrent ticks send once, no scan when idle, no repeated design next day",async()=>{
  const {api,rows,calls,reads}=setup();
  rows.set("_expoPushDevices/t",{active:true,token:"expo",name:"John",validUntil:Date.now()+1000000});
  await api.save(base);
  const boundary=ms("2099-01-01T07:00:00");
  await api.tick(boundary-60000);
  assert.ok(!reads.includes("_expoPushDevices"));
  await Promise.all([api.tick(boundary),api.tick(boundary)]);
  assert.equal(calls.length,1);assert.equal(calls[0][0].title,"Hi John");
  await api.tick(boundary+86400000);
  assert.equal(calls.length,2);
  assert.notEqual(calls[0][0].data.url,calls[1][0].data.url);
  await assert.rejects(api.save(base),{code:"aborted"});
  await api.save({...base,revision:1,enabled:false});
  await api.tick(boundary+2*86400000);
  assert.equal(calls.length,2);
});
test("missing festival skips before loading devices and records reason",async()=>{
  const {api,rows,reads}=setup();
  await api.save({...base,id:"fest",type:"Festival"});
  await api.tick(ms("2099-01-01T07:00:00"));
  assert.ok(!reads.includes("_expoPushDevices"));
  assert.match(rows.get("_pushCampaigns/auto-fest-2099-01-01").status,/Skipped/);
});
test("manual send covers second device page, dedupes retries, validates published graphic",async()=>{
  const {api,rows,calls}=setup();
  for(let i=0;i<503;i++)rows.set("_expoPushDevices/t"+i,{active:true,platform:"web",token:"x"+i});
  const request={auth:{uid:"admin"},data:{...base,picks:[ref],requestId:"r1",imageUrl:"https://evil.example/test.jpg"}};
  const result=await api.manual(request,{});
  assert.equal(result.accepted,503);
  assert.ok(calls.every(batch=>batch.length<=100));
  assert.equal(calls[0][0].data.imageUrl,template.GraphicsLink[1].suggestionImage);
  await assert.rejects(api.manual(request,{}),{code:"already-exists"});
  rows.delete("mlmtemplate/template1");
  await assert.rejects(api.manual(request,{}),{code:"invalid-argument"});
});
test("verified customer name and company only, stale logout cannot unlink new session",async()=>{
  const {api,rows}=setup();
  const key="_expoPushDevices/expo:token";
  rows.set(key,{token:"token",projectId:"p"});
  rows.set("users/u",{mobileNo:"1234567890",name:"John"});
  rows.set("mlmprofiles/u",{mobile:"1234567890",companyId:"C1",companyName:"Example"});
  const auth={uid:"mobile_1234567890",token:{auth_time:Math.floor(Date.now()/1000)}};
  const data={platform:"android",token:"token",companyId:"C1",name:"Fake",binding:"a".repeat(48)};
  await assert.rejects(api.sync({data}),{code:"unauthenticated"});
  await api.sync({data,auth});
  assert.equal(rows.get(key).company,"C1");assert.equal(rows.get(key).name,"John");
  await api.sync({data:{...data,binding:"b".repeat(48)},auth});
  await api.sync({data:{...data,remove:true}});
  assert.equal(rows.get(key).active,true);
  await api.sync({data:{...data,remove:true,binding:"b".repeat(48)}});
  assert.equal(rows.get(key).active,false);assert.equal(rows.get(key).name,"");
});
test("test send can never fall through to the entire audience",async()=>{
  const {api,rows,calls}=setup();
  const d={active:true,platform:"web",validUntil:Date.now()+90000};
  rows.set("_expoPushDevices/one",{...d,owner:"mobile_1234567890",token:"one"});
  rows.set("_expoPushDevices/two",{...d,owner:"mobile_1234567891",token:"two"});
  const r={auth:{uid:"admin"},data:{...base,kind:"general",testOnly:true}};
  await assert.rejects(api.manual(r,{}),{code:"invalid-argument"});
  r.data.testMobile="1234567890";
  assert.equal((await api.manual(r,{})).accepted,1);
  assert.equal(calls[0][0].token,"one");
});
