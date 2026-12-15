import { useEffect, useRef, useState } from "react";
import { auth } from "../../../Firebase";
import { readActivity } from "../../Utils/adminActivity.js";
import { events, pages } from "../../../Cloudflare/src/activityCatalog.js";
import "./ActivityLog.css";

const zone = {timeZone:"Asia/Kolkata"};
const dateFormat = new Intl.DateTimeFormat("en-IN",{...zone,day:"2-digit",month:"short",year:"numeric"});
const timeFormat = new Intl.DateTimeFormat("en-IN",{...zone,hour:"2-digit",minute:"2-digit",second:"2-digit"});
const today = () => new Intl.DateTimeFormat("sv-SE",zone).format(new Date());
const icons = {
  reload: "M20 7v5h-5M4 17v-5h5M5 8a8 8 0 0 1 15 4M4 12a8 8 0 0 0 15 4",
  back: "m14 6-6 6 6 6", next: "m10 6 6 6-6 6",
  down: "m6 10 6 6 6-6", log: "M3 12a9 9 0 1 0 3-7L3 8m0-5v5h5m4 0v5l3 2",
};
function Icon({name}) {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]}/></svg>;
}

function AdminFilter({value,select}) {
  const [open,setOpen] = useState(false);
  const [people,setPeople] = useState(null);
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  const [query,setQuery] = useState("");
  const root = useRef(null);
  const pending = useRef(null);
  useEffect(() => {
    function outside(e) { if (!root.current?.contains(e.target)) setOpen(false); }
    document.addEventListener("pointerdown",outside);
    return () => { document.removeEventListener("pointerdown",outside); pending.current?.abort(); };
  },[]);
  async function load() {
    const controller = new AbortController();
    pending.current = controller;
    setFailed(false); setBusy(true);
    try {
      const data = await readActivity(auth.currentUser,{people:1,after:people?.next || ""},controller.signal);
      if (!controller.signal.aborted) setPeople({items:[...(people?.items || []),...data.items],next:data.next});
    } catch { if (!controller.signal.aborted) setFailed(true); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  function choose(person) { select(person); setOpen(false); setQuery(""); }
  return <div ref={root} className="al-picker" onKeyDown={e=>{if(e.key==="Escape") setOpen(false);}}>
    <button aria-expanded={open} onClick={()=>{ if(!open && !people && !busy) void load(); setOpen(!open); }}>
      <span>{value?.name || "All admins"}</span><Icon name="down"/>
    </button>
    {open && <div className="al-menu">
      <input autoFocus type="search" placeholder="Find an admin" aria-label="Find an admin" value={query} onChange={e=>setQuery(e.target.value)}/>
      <button onClick={()=>choose(null)}>All admins</button>
      {people?.items.filter(p=>(p.name+" "+p.role).toLowerCase().includes(query.trim().toLowerCase())).map(person=>
        <button key={person.actor} onClick={()=>choose(person)}>{person.name}<small>{person.role}</small></button>)}
      {busy ? <small role="status">Loading admins…</small> : (failed || people?.next) && <button onClick={load}>{failed?"Retry":"Load more admins"}</button>}
    </div>}
  </div>;
}

export default function ActivityLog() {
  const [person, setPerson] = useState(null);
  const [day,setDay] = useState("");
  const [history,setHistory] = useState([]);
  const [index,setIndex] = useState(0);
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState("");
  const pending = useRef(null);
  const page = history[index];

  async function load(filter, date, before = "") {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError("");
    if (!before) { setHistory([]); setIndex(0); }
    try {
      const data = await readActivity(auth.currentUser,{actor:filter?.actor || "",day:date,before},controller.signal);
      if (controller.signal.aborted) return;
      setHistory(prev=>before ? [...prev,data] : [data]);
      if (before) setIndex(i=>i+1);
    } catch(e) { if (!controller.signal.aborted) setError(e.message); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  useEffect(()=>{
    const timer = setTimeout(()=>void load(null,""),0);
    return ()=>{ clearTimeout(timer); pending.current?.abort(); };
  },[]);
  function apply(filter, date) {
    setPerson(filter ? {actor:filter.actor,name:filter.name} : null);
    setDay(date); void load(filter,date);
  }
  function next() {
    setError("");
    if (history[index+1]) setIndex(index+1);
    else if (page?.next) void load(person,day,page.next);
  }
  return <main className="al-wrap">
    <header><div><h1><Icon name="log"/>Activity Log</h1><p>Admin actions · Newest first · India time (IST)</p></div>
      <button className="al-primary" disabled={busy} onClick={()=>apply(person,day)}><Icon name="reload"/>Refresh</button>
    </header>
    <div className="al-card">
      <div className="al-filters">
        <AdminFilter value={person} select={p=>apply(p,day)}/>
        <input aria-label="Activity date in India" type="date" value={day} max={today()} onChange={e=>apply(person,e.target.value)}/>
        <button onClick={()=>apply(person,today())}>Today</button>
        {(day||person) && <button className="al-clear" onClick={()=>apply(null,"")}>Clear filters</button>}
      </div>
      {error && <p className="al-error" role="alert">{error} <button onClick={()=>page?next():apply(person,day)}>Retry</button></p>}
      <div className="al-grid al-head"><span>Admin</span><span>Activity</span><span>Section</span><span>Time (IST)</span></div>
      <div aria-busy={busy}>
        {page?.items.map(row=>{
          const danger = /remove|delete|reject|blocked|revoke|disable|cleanup/i.test(row.event);
          const view = ["view","edit","add","copy","select","logout","videoRead"].includes(row.event);
          return <article className="al-grid al-line" key={row.id}>
            <button className="al-user" title={"Filter by "+row.name} onClick={()=>apply(row,day)}>
              <b>{row.name.charAt(0).toUpperCase()}</b><span>{row.name}<small>{row.role}</small></span>
            </button>
            <div className="al-event"><i className={danger?"al-danger":view?"al-view":""}/><span>{events[row.event] || row.event}{row.amount>1?" × "+row.amount:""}{row.detail && <small>{row.detail}</small>}</span></div>
            <div><span className="al-tag">{pages[row.section] || row.section}</span></div>
            <time dateTime={new Date(row.time).toISOString()}>{timeFormat.format(row.time)}<small>{dateFormat.format(row.time)}</small></time>
          </article>;
        })}
        {busy && <p className="al-message" role="status">Loading activity…</p>}
        {!busy && !error && !page?.items.length && <p className="al-message">No activity found for this selection.</p>}
      </div>
      <footer><span aria-live="polite">Page {index+1} · 5 per page</span>
        <button disabled={busy || !index} onClick={()=>{setError("");setIndex(index-1);}}><Icon name="back"/>Previous</button>
        <button disabled={busy || !page?.next} onClick={next}>Next<Icon name="next"/></button>
      </footer>
    </div>
  </main>;
}
