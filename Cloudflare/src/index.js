// MLMLIVE monitoring v2
import { monitor as monV2 } from './monitoring.mjs';
import { hasDevice, internalDevice, pulse } from "./devices.js";
const roles={master_admin:'Master Admin',admin:'Admin',developer:'Developer',template_uploader:'Template Uploader',designer:'Designer'};
const roleKey=v=>({masteradmin:'master_admin',admin:'admin',developer:'developer',devloper:'developer',templateuploader:'template_uploader',designer:'designer'})[String(v||'').toLowerCase().replace(/[^a-z]/g,'')]||'';
const statuses=['Initiated','Working','Pending','Completed'];
const json=(v,status=200)=>Response.json(v,{status});
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
let keys,keysUntil=0;
async function actor(req,env,monitorOnly=false){
 const token=req.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1]; if(!token)fail(401,'Sign in required');
 let h,c,p; try{p=token.split('.');if(p.length!==3)throw Error();h=JSON.parse(new TextDecoder().decode(decode(p[0])));c=JSON.parse(new TextDecoder().decode(decode(p[1])))}catch{fail(401,'Invalid token')}
 if(h.alg!=='RS256'||!h.kid)fail(401,'Invalid token');
 if(!keys||Date.now()>keysUntil||!keys.find(k=>k.kid===h.kid)){const r=await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');if(!r.ok)fail(503,'Authentication unavailable');keys=(await r.json()).keys;keysUntil=Date.now()+3600000;}
 const jwk=keys.find(k=>k.kid===h.kid);if(!jwk)fail(401,'Invalid token');
 const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
 if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(p[2]),new TextEncoder().encode(p[0]+'.'+p[1])))fail(401,'Invalid token');
 const now=Date.now()/1000;if(c.aud!==env.FIREBASE_PROJECT_ID||c.iss!==`https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`||!c.sub||!(c.exp>now)||!(c.iat<=now+60)||!(c.auth_time<=now+60)||(c.sessionExpiresAt&&c.sessionExpiresAt<Date.now()))fail(401,'Expired or invalid session');
 if(new URL(req.url).pathname==='/devices/pulse')return {presence:c};
 if(c.panel==='admin'&&!await hasDevice(env.DB,c))fail(403,'Approved device required');
 if(monitorOnly===true)return c;
 const role=roleKey(c.role),tabs=Array.isArray(c.tabs)?c.tabs:[];
 if(c.panel==='admin'&&c.adminId&&role&&(role==='master_admin'||tabs.includes('taskmanagement')))return {panel:'admin',role,uid:c.sub,id:'admin:'+c.adminId,name:c.name||'Admin',team:''};
 if(c.panel==='marketing'&&c.mteamId&&(c.actorType==='owner'||tabs.includes('taskmanagement')))return {panel:'marketing',uid:c.sub,id:'marketing:'+c.mteamId+':'+(c.subUserId||'owner'),name:c.name||'Marketing',team:c.mteamId,mobile:c.mobile||''};
 fail(403,'Task access denied');
}
const scope=a=>a.panel==='marketing'?['team = ?',a.team]:a.role==='master_admin'?['1=1']:['(role = ? OR creator = ? OR creator = ?)',a.role,a.id,a.uid];
const allowed=(a,t)=>a.panel==='marketing'?t.team===a.team:a.role==='master_admin'||t.role===a.role||t.creator===a.id||t.creator===a.uid;
const assigned=(a,t)=>a.panel==='admin'&&t.role===a.role;
async function task(env,id,a){const t=await env.DB.prepare('SELECT * FROM tasks WHERE id=?').bind(id).first();if(!t||!allowed(a,t))fail(404,'Task not found');return t;}
function fields(p,old={}){const d={...old};for(const k of ['name','description','taskDate','companyName','status','assignedRoleKey'])if(k in p)d[k]=p[k];if(typeof d.name!=='string'||!d.name.trim()||d.name.length>120||typeof d.description!=='string'||!d.description.trim()||d.description.length>2000||!/^\d{4}-\d{2}-\d{2}$/.test(d.taskDate)||typeof d.companyName!=='string'||d.companyName.length>150||!statuses.includes(d.status)||!roles[d.assignedRoleKey])fail(400,'Invalid task fields');if('topuplineEntries' in p){if(d.name!=='Add Topupline'||!Array.isArray(p.topuplineEntries)||p.topuplineEntries.length<1||p.topuplineEntries.length>20)fail(400,'Invalid Topupline entries');const ids=new Set();d.topuplineEntries=p.topuplineEntries.map(e=>{if(!e||typeof e.id!=='string'||!/^[a-f0-9-]{36}$/i.test(e.id)||ids.has(e.id)||typeof e.name!=='string'||!e.name.trim()||e.name.length>120||typeof e.company!=='string'||!e.company.trim()||e.company.length>150)fail(400,'Invalid Topupline entry');ids.add(e.id);return {id:e.id,name:e.name.trim(),company:e.company.trim()};});}if(d.name==='Add Topupline'&&!d.topuplineEntries?.length)fail(400,'Topupline entries required');if(d.name!=='Add Topupline'&&old.topuplineEntries?.length)fail(400,'Cannot change Topupline task type');d.assignedRole=roles[d.assignedRoleKey];return d;}
async function list(env,a){const [sql,...args]=scope(a);const {results}=await env.DB.prepare('SELECT tasks.*, (SELECT COUNT(*) FROM attachments WHERE task=tasks.id) AS file_count FROM tasks WHERE '+sql+' ORDER BY created DESC LIMIT 5000').bind(...args).all();return results.map(t=>({...JSON.parse(t.data),id:t.id,createdByUid:t.creator===a.id?a.uid:JSON.parse(t.data).createdByUid,attachmentCount:t.file_count,canUploadFiles:t.creator===a.id||t.creator===a.uid,canReadFiles:assigned(a,t)||t.creator===a.id||t.creator===a.uid}));}
const mimeOk=(m)=>['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime','application/pdf'].includes(m);
async function route(req,env,a){const u=new URL(req.url),p=u.pathname.split('/').filter(Boolean),method=req.method;
 if(a.presence)return pulse(req,env.DB,a.presence);
 if(p[0]==='notifications'){
  if(a.panel!=='admin')return json({items:[]});
  if(method==='GET'){const {results}=await env.DB.prepare('SELECT t.id,t.event,t.data FROM tasks t LEFT JOIN seen s ON s.task=t.id AND s.actor=? WHERE t.role=? AND (s.event IS NULL OR s.event<>t.event) ORDER BY t.created DESC LIMIT 50').bind(a.id,a.role).all();return json({items:results.map(t=>({id:t.id,event:t.event,name:JSON.parse(t.data).name}))});}
  if(method==='POST'){const {items}=await req.json();if(!Array.isArray(items)||items.length>50)fail(400,'Invalid notification list');for(const item of items){const t=await task(env,item.id,a);if(assigned(a,t)&&t.event===item.event)await env.DB.prepare('INSERT INTO seen(actor,task,event) VALUES(?,?,?) ON CONFLICT(actor,task) DO UPDATE SET event=excluded.event').bind(a.id,t.id,t.event).run();}return json({ok:true});}
 }
 if(p[0]!=='tasks')fail(404,'Not found');
 if(p.length===1&&method==='GET')return json({items:await list(env,a)});
 if(p.length===1&&method==='POST'){const d=fields(await req.json()),id=crypto.randomUUID(),now=new Date().toISOString();Object.assign(d,{createdByMteamId:a.team,createdByUid:a.uid,createdByName:a.name,createdByMobile:a.mobile||'',createdByRole:a.role||'member',createdByPanel:a.panel,assignedPanel:'admin',createdAt:now,updatedAt:now,updatedByUid:a.uid,updatedByName:a.name,updatedByPanel:a.panel});await env.DB.prepare('INSERT INTO tasks VALUES(?,?,?,?,?,?,?)').bind(id,JSON.stringify(d),d.assignedRoleKey,a.team,a.id,crypto.randomUUID(),now).run();return json({id},201);}
 const t=await task(env,p[1],a),old=JSON.parse(t.data),creator=t.creator===a.id||t.creator===a.uid;
 if(p.length===2&&method==='PATCH'){const payload=await req.json();if('topuplineEntries' in payload&&!creator)fail(403,'Only creator can edit entries');const d=fields(payload,old);if(d.assignedRoleKey!==t.role&&a.panel==='admin'&&a.role!=='master_admin'&&!creator)fail(403,'Cannot reassign task');if('topuplineEntries' in payload){const keep=new Set(d.topuplineEntries.map(e=>e.id));const {results}=await env.DB.prepare('SELECT id,object_key,entry_id FROM attachments WHERE task=? AND entry_id IS NOT NULL').bind(t.id).all();for(const f of results){if(!keep.has(f.entry_id)){await env.FILES.delete(f.object_key);await env.DB.prepare('DELETE FROM attachments WHERE id=? AND task=?').bind(f.id,t.id).run();}}}Object.assign(d,{updatedAt:new Date().toISOString(),updatedByUid:a.uid,updatedByName:a.name,updatedByPanel:a.panel});await env.DB.prepare('UPDATE tasks SET data=?,role=?,event=? WHERE id=?').bind(JSON.stringify(d),d.assignedRoleKey,d.assignedRoleKey===t.role?t.event:crypto.randomUUID(),t.id).run();return json({ok:true});}
 if(p.length===2&&method==='DELETE'){const {results}=await env.DB.prepare('SELECT object_key FROM attachments WHERE task=?').bind(t.id).all();for(const f of results)await env.FILES.delete(f.object_key);await env.DB.batch([env.DB.prepare('DELETE FROM seen WHERE task=?').bind(t.id),env.DB.prepare('DELETE FROM attachments WHERE task=?').bind(t.id),env.DB.prepare('DELETE FROM tasks WHERE id=?').bind(t.id)]);return json({ok:true});}
 if(p[2]==='files'){
  if(!creator&&!assigned(a,t))fail(403,'Attachment access denied');
  if(p.length===3&&method==='GET'){const {results}=await env.DB.prepare('SELECT id,name,mime,size,entry_id FROM attachments WHERE task=?').bind(t.id).all();return json({items:results});}
  if(p.length===3&&method==='POST'){if(!creator)fail(403,'Only creator can upload');const size=Number(req.headers.get('Content-Length'));if(!Number.isSafeInteger(size)||size<1||size>50*1024*1024)fail(413,'Maximum 50 MB per file');const mime=req.headers.get('Content-Type')||'';if(!mimeOk(mime))fail(415,'Unsupported file type');let name;try{name=decodeURIComponent(req.headers.get('X-File-Name')||'')}catch{fail(400,'Invalid filename')}if(!name||name.length>240||/[\r\n\x00]/.test(name))fail(400,'Invalid filename');const entryId=req.headers.get('X-Entry-Id')||null;if(entryId&&!old.topuplineEntries?.some(e=>e.id===entryId))fail(400,'Invalid entry');if(old.name==='Add Topupline'&&!entryId)fail(400,'Entry required');const id=crypto.randomUUID(),objectKey=t.id+'/'+id;const insert=await env.DB.prepare('INSERT INTO attachments(id,task,name,mime,size,object_key,entry_id) SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM attachments WHERE task=?)<20 AND EXISTS(SELECT 1 FROM tasks WHERE id=?)').bind(id,t.id,name,mime,size,objectKey,entryId,t.id,t.id).run();if(!insert.meta.changes)fail(409,'Maximum 20 attachments');try{const bytes=await req.arrayBuffer();if(bytes.byteLength!==size)fail(400,'Invalid file size');const b=new Uint8Array(bytes),ascii=(i,n)=>String.fromCharCode(...b.slice(i,i+n));const valid=mime==='application/pdf'?ascii(0,5)==='%PDF-':mime==='image/jpeg'?b[0]===255&&b[1]===216&&b[2]===255:mime==='image/png'?b[0]===137&&ascii(1,3)==='PNG':mime==='image/gif'?ascii(0,3)==='GIF':mime==='image/webp'?ascii(0,4)==='RIFF'&&ascii(8,4)==='WEBP':mime==='video/webm'?b[0]===26&&b[1]===69&&b[2]===223&&b[3]===163:ascii(4,4)==='ftyp'||(mime==='video/quicktime'&&['moov','mdat','wide'].includes(ascii(4,4)));if(!valid)fail(415,'File content does not match its type');await env.FILES.put(objectKey,bytes,{httpMetadata:{contentType:mime}});}catch(e){await env.DB.prepare('DELETE FROM attachments WHERE id=?').bind(id).run();throw e;}return json({id},201);}
  const f=await env.DB.prepare('SELECT * FROM attachments WHERE id=? AND task=?').bind(p[3]||'',t.id).first();if(!f)fail(404,'File not found');
  if(method==='GET'){const obj=await env.FILES.get(f.object_key);if(!obj)fail(404,'File not available');return new Response(obj.body,{headers:{'Content-Type':f.mime,'Content-Disposition':`${u.searchParams.has('download')?'attachment':'inline'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'}});}
  if(method==='DELETE'&&creator){await env.FILES.delete(f.object_key);await env.DB.prepare('DELETE FROM attachments WHERE id=?').bind(f.id).run();return json({ok:true});}
 }
 fail(404,'Not found');
}
export default {async fetch(req,env){
 if(new URL(req.url).pathname.startsWith('/monitor/v2/'))return monV2(req,env,(r,e)=>actor(r,e,true));
 const origin=req.headers.get('Origin');const permitted=(env.WEB_ORIGINS||'').split(',').map(s=>s.trim());const headers={'Vary':'Origin','Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type,X-File-Name,X-Entry-Id','Cache-Control':'no-store'};if(origin&&permitted.includes(origin))headers['Access-Control-Allow-Origin']=origin;else if(origin)return json({error:'Origin denied'},403);let res;try{
 const path=new URL(req.url).pathname;
 if(path==='/activity')res=json({error:'Disabled'},410);
 else if(path==='/internal/device')res=await internalDevice(req,env);
 else res=req.method==='OPTIONS'?new Response(null,{status:204}):await route(req,env,await actor(req,env));}catch(e){res=json({error:e.status?e.message:'Internal error'},e.status||500);if(!e.status)console.error(e);}const out=new Response(res.body,res);for(const [k,v] of Object.entries(headers))out.headers.set(k,v);return out;}};
