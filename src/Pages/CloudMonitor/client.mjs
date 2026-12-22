import {auth} from '../../../Firebase';
const url=String(import.meta.env.VITE_TASK_API_URL||'').replace(/\/+$/,'');
const ready=()=>/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(url) && import.meta.env.VITE_MONITOR_ENABLED==='1';
const caches=new WeakMap();
function scoped(user){
  if(!caches.has(user))caches.set(user,{cache:new Map(),sent:new Map()});
  return caches.get(user);
}
async function request(user,route,payload){
  if(!ready())throw Error('Check VITE_TASK_API_URL and VITE_MONITOR_ENABLED');
  if(!user || auth.currentUser!==user)throw Error('Sign in again');
  const token=await user.getIdToken();
  if(auth.currentUser!==user)throw Error('Account changed');
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),18000);
  try{
    const res=await fetch(url+'/monitor/v2/'+route,{method:payload?'POST':'GET',cache:'no-store',redirect:'error',
      signal:ctl.signal,headers:{Authorization:'Bearer '+token,...(payload?{'Content-Type':'application/json'}:{})},
      body:payload?JSON.stringify(payload):undefined});
    if(!res.ok)throw Error(res.status===403?'Owner access required':res.status===401?'Sign in again':'Worker HTTP '+res.status);
    const data=await res.json();
    if(auth.currentUser!==user)throw Error('Account changed');
    return data;
  }finally{clearTimeout(timer);}
}
export function connect(){
  const user=auth.currentUser;
  if(!user)throw Error('Sign in again');
  const {cache}=scoped(user);
  return {
    clear(){cache.clear();},
    read(params){
      if(auth.currentUser!==user)return Promise.reject(Error('Sign in again'));
      const key=new URLSearchParams(params).toString(),now=Date.now(),hit=cache.get(key);
      if(hit && now-hit.at<90000)return hit.data;
      if(cache.size>=40)cache.delete(cache.keys().next().value);
      const data=request(user,'report?'+key).catch(e=>{cache.delete(key);throw e;});
      cache.set(key,{at:now,data});return data;
    },
    async write(route,payload){const out=await request(user,route,payload);cache.clear();return out;}
  };
}
// Mirrors a small allow-list only when the existing Admin pages load it anyway.
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('').slice(0,24);
export async function mirror(kind,rows){
  const user=auth.currentUser;
  if(!ready()||!user||!rows)return;
  try{
    const {sent,cache}=scoped(user);
    const push=async p=>{
      const key=await digest(JSON.stringify(p)),now=Date.now();
      if(now-(sent.get(key)||0)<(kind==='orders'?300000:3600000))return;
      if(sent.size>100)sent.clear();
      sent.set(key,now);
      try{await request(user,'snapshot',p);cache.clear();}
      catch(e){sent.delete(key);throw e;}
    };
    if(kind==='home'){
      const p={kind};
      for(const k of ['totalUsers','totalProfiles','totalMteam','activeMteam','totalCompanies','totalAdmins','totalSubs','activeSubs','expiredSubs','uniqueSubUsers'])
        if(Number.isSafeInteger(rows[k]))p[k]=rows[k];
      return await push(p);
    }
    if(kind==='leads'){
      const list=rows.filter(r=>r._userId),downloaded=list.filter(r=>r.lastDownloadAt).length;
      if(list.length)await push({kind,listed:list.length,profile:list.filter(r=>r.hasProfile).length,downloaded,never:list.length-downloaded});
    }
    if(kind==='orders'){
      const valid=rows.filter(r=>r.id&&Number.isSafeInteger(r.createdAtMs)&&r.createdAtMs>0&&Number.isSafeInteger(r.price?.totalPaise));
      for(let i=0;i<valid.length;i+=40){
        const orders=await Promise.all(valid.slice(i,i+40).map(async r=>({
          ref:await digest('order:'+r.id),at:r.createdAtMs,company:r.scope==='app'?'MLM LIVE':String(r.companyName||'').slice(0,54),
          plan:String(r.plan?.PlanName||'').slice(0,60),status:String(r.status||'').slice(0,30),
          paise:Math.max(0,r.price.totalPaise-Number(r.refundedPaise||0))
        })));
        await push({kind,orders});
      }
    }
  }catch{console.warn('Monitoring snapshot unavailable');}
}
