import bellFile from './team_task_bell.wav';
import {useState,useEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {trackActivity} from '../Utils/adminActivity.js';
import {taskRequest} from '../Utils/taskApi';
import './TaskUI.css';
const types=['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime','application/pdf'];
const size=n=>n>=1048576?`${(n/1048576).toFixed(1)} MB`:`${Math.max(1,Math.round(n/1024))} KB`;
const kind=m=>m?.startsWith('image/')?'IMG':m?.startsWith('video/')?'VID':'PDF';
const paths={clip:'M21 11.5l-9.2 9.2a5 5 0 01-7.1-7.1l10-10a3 3 0 014.2 4.2l-10 10a1 1 0 01-1.4-1.4l9-9',upload:'M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5',eye:'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z M12 9a3 3 0 100 6 3 3 0 000-6',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',close:'M6 6l12 12M18 6 6 18',bell:'M18 8a6 6 0 00-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',list:'M8 6h12M8 12h12M8 18h12M3 6h1M3 12h1M3 18h1'};
function Icon({name}){return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>}
function Btn({children,icon,primary=false,...props}){return <button type="button" className={'tui-btn'+(primary?' tui-primary':'')} {...props}>{icon&&<Icon name={icon}/>} {children}</button>}
function FileRow({name,mime,bytes,children}){return <div className="tui-file"><span className={'tui-type tui-'+kind(mime).toLowerCase()}>{kind(mime)}</span><div className="tui-file-info"><strong title={name}>{name}</strong><small>{size(bytes)}</small></div><div className="tui-actions">{children}</div></div>}
export function TaskFilePicker({files,setFiles,existing=0,disabled=false}){const [error,setError]=useState(''),[drag,setDrag]=useState(false);const input=useRef(null);const add=list=>{if(disabled)return;const next=[...files,...Array.from(list)];if(next.length+existing>20||next.some(f=>!types.includes(f.type)||!f.size||f.size>50*1048576)){setError('Choose supported images, videos or PDFs. Maximum 20 files per task, 50 MB each.');return;}setError('');setFiles(next);};return <section className="tui tui-picker"><div className="tui-heading"><strong><Icon name="clip"/> Attachments</strong><span>{existing+files.length} / 20</span></div><input ref={input} type="file" multiple accept={types.join(',')} hidden disabled={disabled} onChange={e=>{add(e.target.files);e.target.value='';}}/><div className={'tui-drop'+(drag?' tui-drag':'')} onDragOver={e=>{e.preventDefault();if(!disabled)setDrag(true);}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);add(e.dataTransfer.files);}}><span className="tui-upload-icon"><Icon name="upload"/></span><strong>Drag and drop files here</strong><small>Images, videos and PDFs · up to 50 MB each</small><Btn primary icon="clip" disabled={disabled||existing+files.length>=20} onClick={()=>input.current?.click()}>Choose files</Btn></div>{existing>0&&<small>{existing} existing attachment(s) retained.</small>}{error&&<p role="alert" className="tui-error">{error}</p>}{files.map((f,i)=><FileRow key={i} name={f.name} mime={f.type} bytes={f.size}><LocalThumb file={f}/><Btn icon="close" disabled={disabled} onClick={()=>setFiles(files.filter((_,n)=>n!==i))}>Remove</Btn></FileRow>)}</section>}
export function TaskDetails({task}){const [open,setOpen]=useState(false);return <span className="tui"><Btn icon="list" onClick={()=>setOpen(true)}>Details</Btn>{open&&createPortal(<div className="tui tui-overlay" onClick={()=>setOpen(false)}><section className="tui-dialog" role="dialog" aria-modal="true" aria-label="Task details" onClick={e=>e.stopPropagation()}><div className="tui-heading"><strong>Task details</strong><Btn icon="close" onClick={()=>setOpen(false)}>Close</Btn></div><h2>{task.name||'Untitled task'}</h2><div className="tui-meta"><div><small>Status</small><strong>{task.status||'Initiated'}</strong></div><div><small>Assigned role</small><strong>{task.assignedRole||task.assignedRoleKey||'—'}</strong></div><div><small>Task date</small><strong>{task.taskDate||'—'}</strong></div><div><small>Company</small><strong>{task.companyName||'—'}</strong></div></div><h3>Description</h3><p className="tui-description">{task.description||'No description'}</p>{task.topuplineEntries?.length>0&&<div>{task.topuplineEntries.map((e,i)=><div className="top-entry" key={e.id}><strong>{i+1}. {e.name}</strong><small>{e.company}</small></div>)}</div>}<TaskFiles task={task}/></section></div>,document.body)}</span>}
export function TaskFiles({task}){const [open,setOpen]=useState(false),[items,setItems]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(false),[busy,setBusy]=useState('');const [preview,setPreview]=useState(null);useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url);},[preview]);const load=async()=>{setLoading(true);setError('');try{setItems((await taskRequest('/tasks/'+task.id+'/files')).items);}catch(e){setError(e.message);}finally{setLoading(false);}};const access=async(f,download)=>{setBusy(f.id);setError('');try{const blob=await taskRequest('/tasks/'+task.id+'/files/'+f.id+(download?'?download=1':''),'GET',undefined,true);const url=URL.createObjectURL(blob);if(download){const a=document.createElement('a');a.href=url;a.download=f.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}else {trackActivity("fileView","taskmanagement");setPreview({url,...f});}}catch(e){setError(e.message);}finally{setBusy('');}};if(!task.canReadFiles)return null;return <div className="tui tui-files"><Btn icon="clip" aria-expanded={open} onClick={()=>{setOpen(!open);if(!open)load();}}>Attachments ({task.attachmentCount??0})</Btn>{open&&<div className="tui-file-list">{loading?<small>Loading attachments…</small>:!items.length&&!error?<small>No attachments yet.</small>:null}{items.map(f=><FileRow key={f.id} name={f.name} mime={f.mime} bytes={f.size}><RemoteThumb taskId={task.id} file={f}/>{f.entry_id&&<small>{task.topuplineEntries?.find(e=>e.id===f.entry_id)?.name}</small>}<Btn icon="eye" disabled={!!busy} onClick={()=>access(f,false)}>View</Btn><Btn icon="download" disabled={!!busy} onClick={()=>access(f,true)}>Download</Btn>{busy===f.id&&<small>Loading…</small>}</FileRow>)}</div>}{error&&<p role="alert" className="tui-error">{error} <Btn onClick={load}>Retry</Btn></p>}{preview&&createPortal(<div className="tui tui-overlay" onClick={()=>setPreview(null)}><section role="dialog" aria-modal="true" aria-label="Attachment preview" className="tui-dialog tui-preview" onClick={e=>e.stopPropagation()}><div className="tui-heading"><strong>{preview.name}</strong><Btn icon="close" onClick={()=>setPreview(null)}>Close</Btn></div>{preview.mime.startsWith('image/')?<img src={preview.url} alt={preview.name}/>:preview.mime.startsWith('video/')?<video src={preview.url} controlsList="nodownload" disablePictureInPicture controls playsInline/>:<iframe title={preview.name} src={preview.url}/>}<div className="tui-actions"><Btn primary icon="download" disabled={!!busy} onClick={()=>access(preview,true)}>Download file</Btn></div></section></div>,document.body)}</div>}
export function TaskBell({onOpen}){
 const [items,setItems]=useState([]),[open,setOpen]=useState(false),[ring,setRing]=useState(false);
 const [error,setError]=useState(''),[enabled,setEnabled]=useState(false);
 const audio=useRef(null),seen=useRef(new Set()),active=useRef(false);
 function stop(){
  active.current=false;
  const a=audio.current;
  if(a){a.pause();a.currentTime=0;}
  setRing(false);
 }
 async function play(){
  const a=audio.current;
  if(!a)return;
  a.volume=1;
  try{await a.play();setEnabled(true);setError('');}
  catch{setEnabled(false);setError('Browser blocked audio. Tap Play bell.');}
 }
 async function enable(){
  const a=audio.current;
  if(!a)return;
  try{
   a.volume=1;await a.play();setEnabled(true);setError('');
   setTimeout(()=>{if(!active.current){a.pause();a.currentTime=0;}},700);
  }catch{setError('Allow audio in browser site settings.');}
 }
 useEffect(()=>{
  const a=new Audio(bellFile);a.loop=true;audio.current=a;
  let alive=true,busy=false,version=0;
  async function poll(){
   if(busy||!alive)return;
   busy=true;
   const before=version;
   try{
    const {items:next}=await taskRequest('/notifications');
    if(!alive||version!==before)return;
    setItems(next);
    const fresh=next.some(x=>!seen.current.has(x.event));
    seen.current=new Set(next.map(x=>x.event));
    if(fresh){
     setOpen(true);active.current=true;setRing(true);play();
     window.dispatchEvent(new Event('mlm-task-refresh'));
    }else if(!next.length&&active.current)stop();
   }catch(e){if(alive)setError(e.message);}
   finally{busy=false;}
  }
  function invalidate(){version++;}
  window.addEventListener('mlm-task-ack',invalidate);
  window.addEventListener('focus',poll);
  poll();const timer=setInterval(poll,30000);
  return ()=>{alive=false;clearInterval(timer);a.pause();audio.current=null;window.removeEventListener('focus',poll);window.removeEventListener('mlm-task-ack',invalidate);};
 },[]);
 async function okay(){
  stop();setOpen(false);setError('');
  window.dispatchEvent(new Event('mlm-task-ack'));
  if(!items.length)return;
  try{
   await taskRequest('/notifications','POST',{items});
   setItems(list=>list.filter(x=>!items.some(i=>i.event===x.event)));
  }catch(e){setError(e.message);setOpen(true);}
 }
 return <div className="tui tui-bell">
  <button type="button" className="tui-bell-btn" aria-label="Task notifications" onClick={()=>setOpen(!open)}>
   <Icon name="bell"/>{items.length>0&&<span>{items.length}</span>}
  </button>
  {open&&!ring&&<div className="tui-notifications" style={{maxWidth:'90vw'}}>
   <div className="tui-heading"><strong>Task notifications</strong><Btn icon="close" onClick={()=>setOpen(false)}>Close</Btn></div>
   <Btn onClick={enable}>{enabled?'Test bell':'Enable & test bell'}</Btn>
   {error&&<p className="tui-error">{error}</p>}
   <p>{items.length} unread</p>
   <Btn primary onClick={()=>{setOpen(false);onOpen?.();}}>Open tasks</Btn>
  </div>}
  {ring&&createPortal(<div className="tui tui-overlay" style={{zIndex:2147483646}}>
   <section className="tui-dialog" role="alertdialog" aria-label="Task activity" style={{maxWidth:420}}>
    <div className="tui-heading"><strong>Task activity · {items.length} unread</strong></div>
    {items.slice(0,5).map(x=><p key={x.id}>{x.name}</p>)}
    {error&&<p className="tui-error">{error}</p>}
    {!enabled&&<Btn onClick={play}>Play bell</Btn>}
    <Btn onClick={()=>{okay();onOpen?.();}}>Open tasks</Btn>
    <Btn primary onClick={okay}>Okay</Btn>
   </section>
  </div>,document.body)}
 </div>;
}
export function TaskNameSelect({value,onChange,disabled,locked}){const [custom,setCustom]=useState(value!=="Add Topupline"&&!!value);return <div className="task-name-select"><select aria-label="Task name" value={value==="Add Topupline"?"top":custom?"custom":""} disabled={disabled||locked} onChange={e=>{setCustom(e.target.value==='custom');onChange(e.target.value==='top'?'Add Topupline':'');}}><option value="">Select task name</option><option value="top">Add Topupline</option><option value="custom">Other Task</option></select>{custom&&value!=="Add Topupline"&&<input aria-label="Custom task name" value={value} maxLength={120} disabled={disabled} onChange={e=>onChange(e.target.value)} placeholder="Enter task name"/>}</div>}
function LocalThumb({file}){const [url,setUrl]=useState('');useEffect(()=>{if(!file.type.startsWith('image/'))return;const u=URL.createObjectURL(file);setUrl(u);return()=>URL.revokeObjectURL(u);},[file]);return url?<img src={url} alt={file.name}/>:null;}
function RemoteThumb({taskId,file}){const [url,setUrl]=useState(''),[open,setOpen]=useState(false);useEffect(()=>{let active=true,u; if(!file.mime.startsWith('image/'))return;taskRequest('/tasks/'+taskId+'/files/'+file.id,'GET',undefined,true).then(b=>{if(active){u=URL.createObjectURL(b);setUrl(u);}}).catch(()=>{});return()=>{active=false;if(u)URL.revokeObjectURL(u);};},[taskId,file.id,file.mime]);return url?<><button type="button" title={file.name} onClick={()=>setOpen(true)}><img src={url} alt={file.name} loading="lazy"/></button>{open&&createPortal(<div className="tui tui-overlay" onClick={()=>setOpen(false)}><section className="tui-dialog tui-preview" onClick={e=>e.stopPropagation()}><Btn onClick={()=>setOpen(false)}>Close</Btn><img src={url} alt={file.name}/></section></div>,document.body)}</>:<span>{kind(file.mime)}</span>;}
export function TaskThumbs({task}){const [items,setItems]=useState([]);useEffect(()=>{let active=true;if(task.canReadFiles&&task.attachmentCount)taskRequest('/tasks/'+task.id+'/files').then(r=>{if(active)setItems(r.items);}).catch(()=>{});else setItems([]);return()=>{active=false;};},[task.id,task.attachmentCount,task.updatedAt,task.canReadFiles]);return task.canReadFiles&&task.attachmentCount>0?<div className="task-thumbs">{items.filter(f=>f.mime.startsWith('image/')).slice(0,2).map(f=><RemoteThumb key={f.id} taskId={task.id} file={f}/>)}<small>{task.attachmentCount} files</small></div>:null;}
export function TopuplineEditor({task,entries,setEntries,entryFiles,setEntryFiles,disabled}){const [existing,setExisting]=useState([]),[error,setError]=useState('');useEffect(()=>{let active=true;if(task?.id&&task.canReadFiles)taskRequest('/tasks/'+task.id+'/files').then(r=>{if(active)setExisting(r.items);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[task?.id]);const change=(id,key,value)=>setEntries(es=>es.map(e=>e.id===id?{...e,[key]:value}:e));const remove=id=>{if(!confirm('Remove this entry? Its stored attachments will be deleted when you save.'))return;setEntries(es=>es.filter(e=>e.id!==id));setEntryFiles(fs=>Object.fromEntries(Object.entries(fs).filter(([k])=>k!==id)));};const total=existing.filter(f=>!f.entry_id||entries.some(e=>e.id===f.entry_id)).length+Object.values(entryFiles).flat().length;return <section className="tui"><div className="tui-heading"><strong>Topupline entries</strong><small>{total}/20 attachments</small></div>{error&&<p className="tui-error">{error}</p>}{entries.map((e,i)=><div key={e.id} className="top-entry"><div className="top-entry-head"><strong>Sr. No. {i+1}</strong><Btn disabled={disabled} onClick={()=>remove(e.id)}>Delete entry</Btn></div><div className="top-entry-fields"><label>Name<input required disabled={disabled} maxLength={120} value={e.name} onChange={ev=>change(e.id,'name',ev.target.value)}/></label><label>Company<input required disabled={disabled} maxLength={150} value={e.company} onChange={ev=>change(e.id,'company',ev.target.value)}/></label></div><label>Attachment<input type="file" multiple accept={types.join(',')} disabled={disabled||total>=20} onChange={ev=>{const fs=Array.from(ev.target.files);ev.target.value='';if(total+fs.length>20||fs.some(f=>!types.includes(f.type)||!f.size||f.size>50*1048576)){setError('Maximum 20 supported files per task, 50 MB each.');return;}setError('');setEntryFiles(old=>({...old,[e.id]:[...(old[e.id]||[]),...fs]}));}}/></label>{existing.filter(f=>f.entry_id===e.id).map(f=><FileRow key={f.id} name={f.name} mime={f.mime} bytes={f.size}><RemoteThumb taskId={task.id} file={f}/><Btn disabled={disabled} onClick={async()=>{if(!confirm('Permanently delete this attachment from storage now?'))return;try{await taskRequest('/tasks/'+task.id+'/files/'+f.id,'DELETE');setExisting(old=>old.filter(x=>x.id!==f.id));}catch(err){setError(err.message);}}}>Delete file</Btn></FileRow>)}{(entryFiles[e.id]||[]).map((f,j)=><FileRow key={j} name={f.name} mime={f.type} bytes={f.size}><LocalThumb file={f}/><Btn disabled={disabled} onClick={()=>setEntryFiles(old=>({...old,[e.id]:old[e.id].filter((_,k)=>k!==j)}))}>Remove</Btn></FileRow>)}</div>)}<Btn primary disabled={disabled||entries.length>=20} onClick={()=>setEntries(es=>[...es,{id:crypto.randomUUID(),name:'',company:''}])}>+ Add more</Btn></section>}
