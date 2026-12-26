// Called only from the existing Worker, after its RS256 signature+issuer check.
// D1 is the only report store. Do not add a Firestore fallback here.
const DAY = 86400000;
export const dayOf = ms => new Date(ms + 19800000).toISOString().slice(0,10);
const msOf = day => Date.parse(day+'T00:00:00+05:30');
const tidy = (s,n=60) => String(s??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
const first = s => tidy(s,32).split(' ')[0].replace(/[^\p{L}\p{M}.'-]/gu,'').slice(0,22);
const assert = (ok,status=400) => { if(!ok) throw Object.assign(Error('Monitoring request rejected'),{status}); };
const enc = new TextEncoder();
const hex = b => Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
async function macKey(env) {
  assert(env.MONITOR_SECRET?.length>=32,503);
  return crypto.subtle.importKey('raw',enc.encode(env.MONITOR_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
const pseudonym = async (key,s) => hex(await crypto.subtle.sign('HMAC',key,enc.encode(s))).slice(0,24);
async function body(req,limit){
  assert(Number(req.headers.get('content-length') || 0)<=limit,413);
  const raw=await req.text(); assert(raw.length<=limit,413);
  try {const b=JSON.parse(raw); assert(b && typeof b==='object'); return [b,raw];}
  catch {assert(false);}
}
function qry(env,sql,...args){ const q=env.DB.prepare(sql);return args.length?q.bind(...args):q; }
const all=async (...args)=>(await qry(...args).all()).results;
async function removed(req,env,now){
  const [p,raw]=await body(req,1024), stamp=req.headers.get('X-Mon-Time'), sig=req.headers.get('X-Mon-Mac');
  assert(/^\d{13}$/.test(stamp) && Math.abs(now-Number(stamp))<300000 && /^[a-f0-9]{64}$/.test(sig),401);
  const bytes=Uint8Array.from(sig.match(/../g),s=>parseInt(s,16));
  assert(await crypto.subtle.verify('HMAC',await macKey(env),bytes,enc.encode('delete.v2.'+stamp+'.'+raw)),401);
  assert(/^[a-f0-9]{32}$/.test(p.id) && /^\d{4}$/.test(p.suffix) && Number.isSafeInteger(p.at) && Math.abs(p.at-now)<300000);
  await qry(env,'INSERT OR IGNORE INTO mon_removed(event,day,at,label,suffix,cleanup) VALUES(?,?,?,?,?,?)',
    p.id,dayOf(p.at),p.at,first(p.label),p.suffix,Number(p.cleanup===true)).run();
  return {ok:true};
}
const kinds=['visit','active','signup','start','create','download','search','missing','issue'];
const topics=['home','profile','poster','payment','other','render','export','script','network'];
async function collect(req,env,c,now) {
  assert(/^mobile_\d{10}$/.test(c.sub) && !c.panel,403);
  const [p]=await body(req,15000);
  assert(Array.isArray(p.events) && p.events.length>0 && p.events.length<=20);
  const key=await macKey(env), actor=await pseudonym(key,'user:'+c.sub);
  const label=[first(c.name), '••••'+c.sub.slice(-4)].filter(Boolean).join(' ');
  const cap=Math.max(0,Math.min(20000,Math.floor(Number(env.MONITOR_DAILY_LIMIT??12000)||0)));
  const rows=p.events.map(e=>{
    assert(e && kinds.includes(e.kind) && /^[0-9a-f]{32}$/.test(e.id));
    const at=Number.isSafeInteger(e.at) && e.at<=now+30000 && now-e.at<600000 ? Math.min(e.at,now) : now;
    const day=dayOf(at), co=tidy(e.company,54);
    let title='',design='',category=topics.includes(e.category)?e.category:'other';
    if(['download','create','start'].includes(e.kind)){
      design=/^[a-f0-9]{24}$/.test(e.design)?e.design:'';
      title=tidy(e.title,72); category=tidy(e.category,40);
    }
    if(['missing','search'].includes(e.kind)){
      title=tidy(e.title,40).toLowerCase();
      assert(/^[\p{L}\p{M} _-]{2,40}$/u.test(title));
    }
    const token=['visit','signup'].includes(e.kind)?actor:actor+'-'+e.id;
    // Statement-level cap. Retries carry the same event IDs. Deletion audit is separate.
    return qry(env,`INSERT OR IGNORE INTO mon_activity(day,kind,event,at,actor,label,company,design,title,category)
       SELECT ?,?,?,?,?,?,?,?,?,? WHERE COALESCE((SELECT writes FROM mon_days WHERE day=?),0) < ?`,
       day,e.kind,token,at,actor,label,co,design,title,category,day,cap);
  });
  // Only one aggregate alert marker per capped IST day. No per-rejection logs.
  const today=dayOf(now);
  rows.push(qry(env,"INSERT OR IGNORE INTO mon_cache(name,at,data) SELECT ?,?,'{}' WHERE EXISTS (SELECT 1 FROM mon_days WHERE day=? AND writes>=?)",'limit:'+today,now,today,cap));
  const result=await env.DB.batch(rows);
  result.pop();
  return {ok:true,accepted:result.reduce((s,r)=>s+(r.meta.changes||0),0)};
}
const historic=['totalUsers','totalProfiles','totalMteam','activeMteam','totalCompanies','totalAdmins','totalSubs','activeSubs','expiredSubs','uniqueSubUsers'];
const counts=['listed','profile','downloaded','never'];
const uint=n=>Number.isSafeInteger(n) && n>=0 && n<=1e12 ? n : null;
async function snapshot(req,env,now){
  const [p]=await body(req,64000);
  if (p.kind==='orders'){
    assert(Array.isArray(p.orders) && p.orders.length<=40 && p.orders.length);
    const rows=p.orders.map(o=>{
      assert(/^[a-f0-9]{24}$/.test(o.ref) && Number.isSafeInteger(o.at) && o.at>0 && o.at<=now+60000 && uint(o.paise)!=null);
      return qry(env,`INSERT INTO mon_orders(ref,day,at,company,plan,status,paise,refreshed) VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(ref) DO UPDATE SET status=excluded.status,paise=excluded.paise,refreshed=excluded.refreshed,
         plan=excluded.plan,company=excluded.company WHERE status<>excluded.status OR paise<>excluded.paise OR plan<>excluded.plan OR company<>excluded.company`,
        o.ref,dayOf(o.at),o.at,tidy(o.company,54),tidy(o.plan),tidy(o.status,30),o.paise,now);
    });
    rows.push(qry(env,"INSERT OR REPLACE INTO mon_cache VALUES('orders',?,'{}')",now));
    await env.DB.batch(rows);
  }else{
    assert(['home','leads','platform'].includes(p.kind));
    if(p.kind==='platform'){
      assert(Array.isArray(p.rows) && p.rows.length && p.rows.length<=93);
      await env.DB.batch(p.rows.map(r=>{
        assert(valid(r.day) && r.day<=dayOf(now) && [r.install,r.uninstall].every(n=>uint(n)!=null));
        return qry(env,'INSERT OR REPLACE INTO mon_cache VALUES(?,?,?)','platform:'+r.day,now,JSON.stringify({install:r.install,uninstall:r.uninstall}));
      }));
    }else{
      const obj=Object.fromEntries((p.kind==='home'?historic:counts).map(k=>[k,uint(p[k])]));
      assert(obj[p.kind==='home'?'totalUsers':'listed']!=null);
      await qry(env,`INSERT INTO mon_cache VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET at=excluded.at,data=excluded.data
        WHERE mon_cache.data<>excluded.data OR mon_cache.at<?`,p.kind,now,JSON.stringify(obj),now-3600000).run();
    }
  }
  return {ok:true};
}
function valid(s){return /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(msOf(s)) && dayOf(msOf(s))===s;}
const column=`count(distinct actor) visitors, count(distinct case when kind='signup' then actor end) signups,
 count(distinct case when kind in ('active','start','create','download','missing','search') then actor end) active,
 count(distinct case when kind in ('start','create','download') then actor end) started,
 count(distinct case when kind in ('create','download') then actor end) made,
 count(distinct case when kind='download' then actor end) people, count(case when kind='download' then 1 end) downloads,
 count(case when kind='create' then 1 end) created, count(case when kind='missing' then 1 end) missing,
 count(case when kind='issue' then 1 end) issues`;
const sale=`count(case when status in ('paid','partially_refunded') then 1 end) paid,
 coalesce(sum(case when status in ('paid','partially_refunded') then paise else 0 end),0) revenue,
 count(case when status in ('pending','created','attempted','processing','initiated','authorized','payment_pending','order_created','creation_unknown') then 1 end) pending,
 count(case when status in ('failed','expired','cancelled','payment_failed') then 1 end) failed`;
async function report(url,env,now){
  const q=url.searchParams, from=q.get('from'), to=q.get('to'), view=q.get('view')||'overview', co=tidy(q.get('company'),54);
  const today=dayOf(now);
  assert(valid(from) && valid(to) && from<=to && to<=today && msOf(to)-msOf(from)<=92*DAY);
  const where='day BETWEEN ? AND ?'+(co?' AND company=?':'');
  const args=co?[from,to,co]:[from,to];
  const read=(sql,...extra)=>all(env,sql,...args,...extra);
  const summary=async()=>{
    const basic=await env.DB.batch([
      qry(env,"SELECT name,at,data FROM mon_cache WHERE name IN ('start','home','leads','orders') OR name BETWEEN ? AND ? OR name BETWEEN ? AND ?",'platform:'+from,'platform:'+to,'limit:'+from,'limit:'+to),
      qry(env,'SELECT sum(downloads) downloads,sum(removed) removed FROM mon_days'),
      qry(env,'SELECT day,writes,removed FROM mon_days WHERE day BETWEEN ? AND ?',from,to),
      qry(env,'SELECT '+column+' FROM mon_activity WHERE '+where,...args),
      qry(env,'SELECT '+sale+' FROM mon_orders WHERE '+where,...args)
    ]);
    const [cache,life,days,activity,orders]=basic.map(r=>r.results);
    const info=Object.fromEntries(cache.map(r=>[r.name,{...JSON.parse(r.data),stamp:r.at}]));
    const platform=cache.filter(r=>r.name.startsWith('platform:'));
    const sum=k=>!co && platform.length?platform.reduce((s,r)=>s+info[r.name][k],0):null;
    const totals={...activity[0],...(info.orders?orders[0]:{}),removed:co?null:days.reduce((s,r)=>s+r.removed,0),
      install:sum('install'),uninstall:sum('uninstall'),platformDays:platform.length};
    const cap=Math.min(20000,Math.floor(Number(env.MONITOR_DAILY_LIMIT??12000)||0));
    if(info.start && info.start.stamp>=msOf(to)+DAY) {
      for(const key of [...Object.keys(activity[0]),'removed']) totals[key]=null;
    }
    return {totals,life:life[0],info,capped:cache.some(r=>r.name.startsWith('limit:'))||days.some(r=>r.writes>=cap)||cap<=0,
      partial:!info.start||info.start.stamp>msOf(from)||msOf(today)-msOf(from)>92*DAY,now};
  };
  if(view==='overview'||view==='compare'){
    const s=await summary();
    if(view==='compare') return s;
    const daily=await read('SELECT day,'+column+' FROM mon_activity WHERE '+where+' GROUP BY day ORDER BY day');
    const companies=await all(env,`SELECT DISTINCT company FROM mon_activity WHERE day BETWEEN ? AND ? AND company<>''
       UNION SELECT DISTINCT company FROM mon_orders WHERE day BETWEEN ? AND ? AND company<>'' ORDER BY company LIMIT 200`,from,to,from,to);
    const live=to===today?await all(env,`SELECT category,count(*) n FROM
      (SELECT actor,category,max(at) t FROM mon_activity WHERE day BETWEEN ? AND ? AND at>? `+(co?'AND company=? ':'')+`GROUP BY actor) GROUP BY category`,
      dayOf(Math.max(msOf(from),now-300000)),to,now-300000,...(co?[co]:[])):[];
    return {...s,daily,companies:companies.map(r=>r.company),live,now};
  }
  const take=21;
  const ranked=`SELECT design,max(title) title,max(category) category,count(*) downloads,count(distinct actor) people
    FROM mon_activity WHERE `+where+` AND kind='download' AND design<>'' GROUP BY design ORDER BY downloads DESC,design`;
  if(view==='top') return {rows:await read(ranked+' LIMIT 10')};
  const page=Number(q.get('page')||0);assert(Number.isInteger(page)&&page>=0&&page<=1000);
  const term=tidy(q.get('q'),40).toLowerCase(), stage=q.get('stage')||'', design=q.get('design')||'';
  assert(!design || /^[a-f0-9]{24}$/.test(design));
  let sql,more=[];
  if(view==='posters')sql=ranked;
  else if(view==='companies')sql='SELECT company,'+column+' FROM mon_activity WHERE '+where+' GROUP BY company ORDER BY downloads DESC,visitors DESC,company';
  else if(view==='plans')sql='SELECT plan,'+sale+' FROM mon_orders WHERE '+where+' GROUP BY plan ORDER BY revenue DESC,plan';
  else if(view==='payments'){
    const statuses={pending_group:" AND status in ('pending','created','attempted','processing','initiated','authorized','payment_pending','order_created','creation_unknown')",failed_group:" AND status in ('failed','expired','cancelled','payment_failed')"};
    const grouped=Object.hasOwn(statuses,stage);
    sql='SELECT * FROM mon_orders WHERE '+where+(grouped?statuses[stage]:stage?' AND status=?':'')+' ORDER BY day DESC,at DESC,ref';if(stage&&!grouped)more.push(stage);
  } else if(view==='removed'){
    assert(!co);
    sql=`SELECT day,at,CASE WHEN at>=? THEN label ELSE '' END label,CASE WHEN at>=? THEN suffix ELSE '' END suffix,cleanup
      FROM mon_removed WHERE day BETWEEN ? AND ? ORDER BY day DESC,at DESC,event`;
    const cutoff=now-30*DAY;
    more=[cutoff,cutoff,from,to];
  } else if(view==='search')sql=`SELECT title,count(*) n,sum(kind='missing') missing FROM mon_activity WHERE `+where+` AND kind IN ('search','missing') GROUP BY title ORDER BY missing DESC,n DESC,title`;
  else if(view==='issues')sql=`SELECT day,event,at,label,category,company,(SELECT at FROM mon_resolved r WHERE r.event=a.event) resolved
     FROM mon_activity a WHERE `+where+` AND kind='issue' ORDER BY day DESC,at DESC,event`;
  else if(view==='downloads'){
    sql=`SELECT at,actor,label,company,title,category,design FROM mon_activity WHERE `+where+` AND kind='download'`+
      (design?' AND design=?':'')+(term?" AND instr(lower(label||' '||actor||' '||title),?)>0":'')+' ORDER BY day DESC,at DESC,event';
    if(design)more.push(design); if(term)more.push(term);
  }else if(view==='users'||view==='live'){
    const cond={started:'started>0',created:'made>0',download:'downloads>0',unmade:'started>0 AND made=0',unfinished:'made>0 AND downloads=0',signup:'joined>0',active:'engaged>0',never:'downloads=0'};
    assert(!stage || Object.hasOwn(cond,stage));
    sql=`SELECT actor,substr(max(printf('%013d',at)||label),14) label,substr(max(printf('%013d',at)||company),14) company,
      substr(max(printf('%013d',at)||category),14) category,substr(max(printf('%013d',at)||kind),14) kind,max(at) at,sum(kind='download') downloads,max(kind='signup') joined,
      max(kind in ('active','create','start','download','search','missing')) engaged,
      max(kind in ('start','create','download')) started,max(kind in ('create','download')) made FROM mon_activity WHERE `+where;
    if(view==='live'){sql+=' AND at>?';more.push(now-300000);args[0]=dayOf(Math.max(msOf(from),now-300000));}
    if(term){sql+=" AND instr(lower(label||' '||actor),?)>0";more.push(term);}
    if(design){sql+=' AND design=?';more.push(design);}
    sql='SELECT * FROM ('+sql+' GROUP BY actor) '+(stage?'WHERE '+cond[stage]+' ':'')+'ORDER BY at DESC,actor';
  } else assert(false,404);
  const rows=await all(env,sql+' LIMIT ? OFFSET ?',...(view==='removed'?[]:args),...more,take,page*20);
  return {rows:rows.slice(0,20),next:rows.length>20};
}
export async function monitor(req,env,verify){
  const url=new URL(req.url),path=url.pathname.slice('/monitor/v2/'.length),now=Date.now();
  const origin=req.headers.get('Origin'), headers={'Cache-Control':'private, no-store','Vary':'Origin',
    'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Max-Age':'86400'};
  const reply=(v,status=200)=>Response.json(v,{status,headers});
  try {
    if(origin){
      const trusted=path==='events'?env.MONITOR_APP_ORIGINS:env.WEB_ORIGINS;
      assert(path!=='removed' && trusted?.split(',').map(s=>s.trim()).includes(origin),403);headers['Access-Control-Allow-Origin']=origin;
    }
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
    assert(env.MONITOR_ENABLED==='1',503);
    if(path==='removed' && req.method==='POST')return reply(await removed(req,env,now));
    const c=await verify(req,env);
    if(path==='events' && req.method==='POST')return reply(await collect(req,env,c,now));
    assert(c.panel==='admin' && c.actorType==='owner' && c.role==='Master Admin' && c.adminId && c.ownerAdminId===c.adminId && typeof c.sub==='string' && c.sub.startsWith('panel_'),403);
    if(path==='report' && req.method==='GET')return reply(await report(url,env,now));
    if(path==='snapshot' && req.method==='POST')return reply(await snapshot(req,env,now));
    if(path==='resolve' && req.method==='POST'){
      const [p]=await body(req,512);assert(/^[a-f0-9]{24}-[a-f0-9]{32}$/.test(p.event));
      await qry(env,`INSERT OR REPLACE INTO mon_resolved SELECT event,? FROM mon_activity WHERE day=? AND kind='issue' AND event=?`,now,p.day,p.event).run();
      return reply({ok:true});
    }
    if(path==='trim' && req.method==='POST'){
      const cut=dayOf(now-92*DAY);
      await env.DB.batch([
        qry(env,`DELETE FROM mon_activity WHERE (day,kind,event) IN (SELECT day,kind,event FROM mon_activity WHERE day<? LIMIT 250)`,cut),
        qry(env,"UPDATE mon_removed SET label='',suffix='' WHERE day<? AND suffix<>''",dayOf(now-30*DAY)),
        qry(env,'DELETE FROM mon_orders WHERE ref IN (SELECT ref FROM mon_orders WHERE day<? LIMIT 100)',cut),
        qry(env,'DELETE FROM mon_resolved WHERE at<?',now-93*DAY)
      ]);
      return reply({ok:true});
    }
    return reply({error:'Not found'},404);
  } catch(e){
    const status=[400,401,403,404,413,503].includes(e.status)?e.status:503;
    if(status===503)console.warn('Monitor operation unavailable',path==='report'?'read':'write');
    return reply({error:status===503?'Monitoring unavailable':'Request rejected'},status);
  }
}
