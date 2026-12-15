import {useCallback,useEffect,useRef,useState} from "react";
import {httpsCallable} from "firebase/functions";
import {functions} from "../../Firebase";
import "./DeviceAccess.css";

const format=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:true});
const show=value=>value ? format.format(value) : "—";
const filters=[["","All devices"],["pending","Pending"],["allowed","Allowed"],["denied","Denied"]];
const actions={allowed:"Allow",denied:"Deny",logout:"Sign out"};
const desc={
  allowed:"The next sign-in will require a fresh email OTP and password.",
  denied:"This ends any active session and blocks future sign-ins until you allow this device again.",
  logout:"This signs the device out. Its approval stays in place."
};

export default function SecuritySessions() {
  const [filter,setFilter]=useState(""),[history,setHistory]=useState([]),[index,setIndex]=useState(0);
  const [busy,setBusy]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState("");
  const [choice,setChoice]=useState(null),[message,setMessage]=useState("");
  const request=useRef(0),dialog=useRef(null);
  const page=history[index];
  const load=useCallback(async (selected,before=null)=>{
    const version=++request.current;
    setError("");setBusy(true);
    if(!before) {setHistory([]);setIndex(0);}
    try {
      const {data}=await httpsCallable(functions,"panelListSessions")({filter:selected,before});
      if(version!==request.current)return;
      setHistory(old=>before?[...old,data]:[data]);
      if(before)setIndex(i=>i+1);
    } catch {
      if(version===request.current)setError("Could not load devices. Check your connection and refresh.");
    } finally {if(version===request.current)setBusy(false);}
  },[]);
  useEffect(()=>{
    const timer=setTimeout(()=>void load(filter),0);
    return ()=>{clearTimeout(timer);request.current++;};
  },[filter,load]);
  function choose(item,action) {
    setChoice({item,action});setMessage("");setError("");
    dialog.current.showModal();
  }
  async function confirm() {
    if(saving || !choice)return;
    const {item,action}=choice;
    setSaving(true);
    try {
      await httpsCallable(functions,"panelRevokeSession")({id:item.id,revision:item.revision,action});
      setMessage(item.name+" · "+(action==="logout"?"Signed out":action==="allowed"?"Device allowed":"Device denied"));
      await load(filter);
    } catch {
      setError("Access could not be confirmed. Refresh and check the device before retrying.");
    } finally {setSaving(false);dialog.current.close();setChoice(null);}
  }
  function next() {
    if(history[index+1])setIndex(index+1);
    else if(page?.next)void load(filter,page.next);
  }
  return <main className="devices">
    <header><div><h1>Login Activity</h1>
      <p>Review each browser once. Match the Device ID with the person requesting access.</p></div>
      <button disabled={busy||saving} onClick={()=>{setMessage("");void load(filter);}}>↻ Refresh</button>
    </header>
    <section className="dv-sheet">
      <div className="dv-filters">{filters.map(([key,label])=>
        <button key={key} disabled={saving} aria-pressed={filter===key} onClick={()=>{setMessage("");setFilter(key);}}>{label}</button>)}</div>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <div aria-busy={busy}>
        {page?.items.map(d=><article key={d.id}>
          <div className="dv-who">
            <h2>{d.name}{d.current && <span> This browser</span>}</h2>
            <p>{d.role} · {d.label}</p>
            <small>Device ID</small><code>{d.device}</code>
          </div>
          <div className="dv-times">
            <div><strong data-state={d.access}>{d.access}</strong>
              {d.access==="allowed" && <b className={d.live?"dv-live":""}>● {d.live?"Online":"Offline"}</b>}</div>
            {d.online ? <>
              <p>{d.live?"Online since":"Last online"} <time>{show(d.online)}</time></p>
              <p>Last offline <time>{show(d.offline)}</time></p>
            </> : <p>Requested <time>{show(d.requested)}</time></p>}
          </div>
          <div className="dv-actions">
            {d.current ? <small>Manage from another approved device</small> :
              Object.entries(actions).filter(([key])=>key==="logout"?d.access==="allowed"&&!!d.hasSession:key!==d.access)
              .map(([key,label])=><button key={key} data-op={key} disabled={saving||busy} onClick={()=>choose(d,key)}>{label}</button>)}
          </div>
        </article>)}
        {busy && <p role="status">Checking devices…</p>}
        {!busy&&!error&&!page?.items.length && <p role="status">No devices in this view.</p>}
      </div>
      <footer><small>Page {index+1} · 5 per page</small><div>
        <button disabled={!index||busy||saving} onClick={()=>{setError("");setIndex(index-1);}}>Previous</button>
        <button disabled={!page?.next||busy||saving} onClick={next}>Next</button>
      </div></footer>
    </section>
    <p>Times in IST · As of {show(page?.now)}. Refresh to check status. A silent browser appears offline after 3 minutes.</p>
    <dialog ref={dialog} aria-labelledby="decision-title" onCancel={event=>{if(saving)event.preventDefault();}}>
      {choice && <><h2 id="decision-title">{actions[choice.action]} this device?</h2>
        <p>{choice.item.name} · {choice.item.label}</p><code>{choice.item.device}</code>
        <p>{desc[choice.action]}</p>
        <div className="dv-actions"><button disabled={saving} onClick={()=>dialog.current.close()}>Cancel</button>
        <button disabled={saving} data-op={choice.action} onClick={confirm}>{saving?"Saving…":actions[choice.action]}</button></div></>}
    </dialog>
  </main>;
}
