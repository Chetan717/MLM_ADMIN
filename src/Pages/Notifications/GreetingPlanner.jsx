import { useState } from "react";
import { useFiveRows } from "../../components/FiveRows";
import "./GreetingPlanner.css";

export const indiaToday = () => new Date(Date.now() + 330*60000).getUTCDate();
export const isGreeting = r => r.kind === "template" && r.mainType === "General" &&
  (r.type === "Good_Morning" || r.type === "Greeting_Wishes");

export function planFor(r) {
  return r.greetingPlan || {version:1, enabled:(r.id === "morning" && r.type === "Good_Morning") ||
    (r.id === "night" && r.type === "Greeting_Wishes"), days:{}};
}

function dayOf(series, plan, day) {
  return { title:series.title, body:series.messages[day-1], ...plan.days[day] };
}
function problem(entry) {
  if (!entry.title.trim() || !entry.body.trim()) return "Enter a title and message.";
  if (!/\{name\}/i.test(entry.title+" "+entry.body)) return "Keep {name} in the title or message.";
  return "";
}
export function firstIssue(series,plan) {
  for(let day=1;day<=31;day++){
    const reason=problem(dayOf(series,plan,day));
    if(reason)return {day,reason};
  }
}
function same(a,b) {return !!b && a.template===b.template && a.graphic===b.graphic;}
function DayGallery({items,pick,choose}) {
  const [query,setQuery]=useState("");
  const matches=(items||[]).filter(row=>[row.label,row.graphic,row.template].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const page=useFiveRows(matches,query);
  return <div className="gp-gallery">
    <input aria-label="Search daily designs" type="search" value={query} placeholder="Search by design name or ID"
      onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}} onChange={e=>setQuery(e.target.value)} />
    <div>{page.rows.map(item=><button key={item.template+":"+item.graphic} type="button"
      aria-label={"Use "+item.label+" · "+item.graphic} aria-pressed={same(item,pick)} onClick={()=>choose(item)}>
      <img alt="" loading="lazy" src={item.imageUrl} draggable={false} onContextMenu={e=>e.preventDefault()}/>
      <span>{item.label} · {item.graphic}</span>
    </button>)}</div>
    {!matches.length && <p>No matching published designs.</p>}
    {page.nav}
  </div>;
}

export default function GreetingPlanner({value,patch,series,day,setDay,items}) {
  const plan=planFor(value);
  const [gallery,setGallery]=useState(null);
  const [example,setExample]=useState("Amit");
  const entry=dayOf(series,plan,day);
  const chosen=entry.pick && items?.find(item=>same(item,entry.pick));
  const bad=problem(entry);
  const modified=Object.keys(plan.days).length;
  const today=indiaToday();
  const time=value.time || "—";
  const savePlan=next=>patch({greetingPlan:next});
  const update=fields=>{
    const days={...plan.days}, row={...days[day],...fields};
    if (row.title===series.title) delete row.title;
    if (row.body===series.messages[day-1]) delete row.body;
    if (!row.pick) delete row.pick;
    if (Object.keys(row).length) days[day]=row;
    else delete days[day];
    savePlan({...plan,days});
  };
  const preview=text=>text.replace(/[<>\u0000-\u001f]/g," ").trim().replace(/\{(name|design|festival)\}/gi,
    (_,k)=>k.toLowerCase()==="name" ? example.trim() || "दोस्त" : chosen?.label || (value.type==="Good_Morning"?"Good Morning":"Good Night"));
  return <div className="gp">
    <div className="gp-switch" role="group" aria-label="Daily message mode">
      {[true,false].map(on=><button type="button" key={String(on)} aria-pressed={plan.enabled===on}
        onClick={()=>{if(plan.enabled!==on)savePlan({...plan,enabled:on});}}>{on?"31-day plan":"Same message"}</button>)}
    </div>
    {plan.enabled && <>
      <div className="gp-between"><strong>Day of the month</strong>
        <button type="button" onClick={()=>setDay(today)}>Today · {today}</button></div>
      <div className="gp-grid" role="group" aria-label="Select a day of the month">
        {series.messages.map((_,i)=><button key={i} type="button" aria-pressed={day===i+1} aria-label={"Day "+(i+1)}
          aria-current={today===i+1?"date":undefined} className={plan.days[i+1]?"gp-custom":""}
          onClick={()=>{setGallery(null);setDay(i+1);}}>{i+1}</button>)}
      </div>
      <p className="gp-note">{modified ? "• "+modified+" customised. " : "31 messages ready. "}Repeats monthly in India time. Shorter months skip missing dates.</p>
      <section className="gp-editor">
        <div className="gp-between"><strong>Day {day} · {time} IST</strong>
          <button type="button" disabled={!plan.days[day]} onClick={()=>{
            if (!window.confirm("Reset the message and design for day "+day+"?")) return;
            const days={...plan.days};delete days[day];savePlan({...plan,days});setGallery(null);
          }}>Reset day</button>
        </div>
        <label>Title<input aria-label="Daily greeting title" maxLength={100} value={entry.title} onChange={e=>update({title:e.target.value})}/></label>
        <label>Message<textarea aria-label="Daily greeting message" maxLength={300} rows={3} value={entry.body} onChange={e=>update({body:e.target.value})}/></label>
        <div className="gp-between">
          <button type="button" onClick={()=>update({title:entry.title.trimEnd()+" {name}"})}
            disabled={entry.title.length>93 || /\{name\}/i.test(entry.title+" "+entry.body)}>+ Customer name</button>
          <span className="gp-note">{entry.body.length}/300</span>
        </div>
        {bad && <p role="alert" className="gp-error">{bad}</p>}
        <div className="gp-design">
          {chosen && <img alt="" src={chosen.imageUrl} draggable={false} onContextMenu={e=>e.preventDefault()}/>}
          <div><strong>{chosen ? chosen.label : entry.pick ? "Fixed design" : "Automatic rotation"}</strong>
            <p className="gp-note">{entry.pick ? "Graphic "+entry.pick.graphic : value.picks?.length ? "From "+value.picks.length+" selected designs" : "From all active designs"}</p></div>
          <button type="button" disabled={!items?.length} aria-expanded={gallery===day} onClick={()=>setGallery(gallery===day?null:day)}>
            {gallery===day?"Close":entry.pick?"Change":"Pick for day "+day}</button>
        </div>
        {entry.pick && <button type="button" onClick={()=>{update({pick:null});setGallery(null);}}>Use automatic rotation</button>}
        {items && entry.pick && !chosen && <p className="gp-error">Design unavailable. Pick another or use automatic rotation.</p>}
        {items && !items.length && !entry.pick && <p className="gp-error">No active designs. This schedule will skip days without a design.</p>}
        {!items && <p className="gp-note">Waiting for designs. Use the rotation list below to retry if needed.</p>}
        {gallery===day && <DayGallery items={items} pick={entry.pick} choose={({template,graphic})=>{
          update({pick:{template,graphic}});setGallery(null);
        }}/>}
      </section>
      <div className="gp-preview">
        <div className="gp-between"><strong>Preview · Day {day}</strong>
          <input value={example} maxLength={48} aria-label="Preview customer name" placeholder="दोस्त" onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}} onChange={e=>setExample(e.target.value)}/></div>
        <div className="gp-push"><span className="gp-logo">M</span><div><b>{preview(entry.title)}</b><p>{preview(entry.body)}</p></div>
          {chosen && <img alt="" src={chosen.imageUrl} draggable={false} onContextMenu={e=>e.preventDefault()}/>}</div>
        <p className="gp-note">Each customer sees their own name, or “दोस्त” if missing. Tap opens the design in the editor.</p>
      </div>
    </>}
  </div>;
}
