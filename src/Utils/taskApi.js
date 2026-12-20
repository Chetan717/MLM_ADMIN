import { auth } from '../../Firebase';
const base=()=>{const url=import.meta.env.VITE_TASK_API_URL;if(!url)throw Error('VITE_TASK_API_URL is missing');return url.replace(/\/$/,'');};
import { createTaskPoll } from "./taskPoll.mjs";
const polls = createTaskPoll();
let revision = 0;
export async function taskRequest(path, method = 'GET', data, raw = false, entryId = '') {
  const user = auth.currentUser;
  if (!user) throw Error('Sign in required');
  const poll = method === 'GET' && !raw && (path === '/tasks' || path === '/notifications');
  const send = async () => {
    const headers = { Authorization: 'Bearer ' + await user.getIdToken() };
    if (auth.currentUser !== user) throw Error('Session changed');
    let body;
    if (data instanceof File) {
      headers['Content-Type'] = data.type;
      headers['X-File-Name'] = encodeURIComponent(data.name);
      if (entryId) headers['X-Entry-Id'] = entryId;
      body = data;
    } else if (data !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(data);
    }
    const controller = poll ? new AbortController() : null;
    const timer = controller && setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(base() + path, { method, headers, body, signal: controller?.signal });
      if (!res.ok) throw Object.assign(Error((await res.json().catch(() => ({}))).error || 'Task request failed'), {status: res.status});
      const result = await (raw ? res.blob() : res.json());
      if (poll && auth.currentUser !== user) throw Error('Session changed');
      return result;
    } finally {
      if (timer) clearTimeout(timer);
      if (method !== 'GET') { polls.invalidate(user); revision++; }
    }
  };
  return poll ? polls.get(user, path, send) : send();
}
// Compatibility adapter used only by Task Management; no Firestore calls.
export const collection=()=>({});export const doc=(_db,_coll,id)=>({id});export const where=(field,_op,value)=>({field,value});export const query=(_collection,...filters)=>({filters});export const serverTimestamp=()=>new Date().toISOString();
const listeners=new Set();const refresh=()=>listeners.forEach(fn=>fn());
export function onSnapshot(source,ok,error){let active=true,busy=false,rerun=false;const run=async()=>{if(!active)return;if(busy){rerun=true;return;}busy=true;const before=revision;try{const {items}=await taskRequest('/tasks');if(active&&before===revision)ok({docs:items.filter(t=>(source.filters||[]).every(f=>t[f.field]===f.value)).map(t=>({id:t.id,data:()=>t}))});}catch(e){if(active)error(e);}finally{busy=false;if(rerun||before!==revision){rerun=false;void run();}}};listeners.add(run);window.addEventListener('mlm-task-refresh',run);run();const timer=setInterval(()=>{if(!document.hidden)run();},30000);return()=>{active=false;clearInterval(timer);listeners.delete(run);window.removeEventListener('mlm-task-refresh',run);};}
async function upload(id,files=[]){const uploaded=[];try{for(const f of files){const result=await taskRequest('/tasks/'+id+'/files','POST',f.file||f,false,f.entryId||'');uploaded.push(result.id);}}catch(e){for(const fileId of uploaded)await taskRequest('/tasks/'+id+'/files/'+fileId,'DELETE').catch(console.error);throw e;}}
export async function addDoc(_ref,{files,...data}){const result=await taskRequest('/tasks','POST',data);try{await upload(result.id,files);}catch(e){await taskRequest('/tasks/'+result.id,'DELETE').catch(()=>{});throw e;}finally{refresh();}return result;}
export async function updateDoc(ref,{files,...data}){await taskRequest('/tasks/'+ref.id,'PATCH',data);try{await upload(ref.id,files);}finally{refresh();}}
export async function deleteDoc(ref){await taskRequest('/tasks/'+ref.id,'DELETE');refresh();}
export function writeBatch(){const refs=[];return{delete:r=>refs.push(r),commit:async()=>{for(const r of refs)await deleteDoc(r);}};}
