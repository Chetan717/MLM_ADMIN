import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getAdminSession } from "../../Utils/adminSession";
import { useActiveAdminTab } from "../../Context/AdminTabContext";
import { companyReport, fold, byName, matchingPeople, percentOf, metricLabels as labels, maskedMobile } from "./companyReport.mjs";
import CompanyReportExport from "./CompanyReportExport";
import "./CompanyWiseData.css";

const paths = {
  active: "M2 12h5l3-8 4 16 3-8h5",
  users:'M15 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M12.5 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 3.4a4 4 0 0 1 0 7.2 M22 21v-2a4 4 0 0 0-3-3.87',
  created:'M15 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M12.5 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M15.5 11l2.2 2.2L22 8.6',
  pending:'M15 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M12.5 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M16 11h6',
  downloaded:'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  never:'M12 3v9m-4-2 4 4 4-4M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M3 3l18 18',
  upRight:'M6 18 18 6M7 6h11v11', right:'m9 6 6 6-6 6', left:'m15 6-6 6 6 6', down:'m6 9 6 6 6-6',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0M16 16l5 5',
  order:'M4 5h11M4 10h8M4 15h5M18 9v12m-4-4 4 4 4-4',
  close:'M6 6l12 12M18 6 6 18', image:'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M3 17l5-5 4 4 4-5 5 5M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0',
  arrow:'M4 12h16m-6-6 6 6-6 6', info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v6M12 7v.5',
  check:'m5 12 4 4L19 6', clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
  globe:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2c5 5 5 15 0 20-5-5-5-15 0-20'
};

const fields = ["total", "created", "pending", "downloaded", "never"];
const cardsPerPage = 6;
const colors = [
  ["#1e5bbd","#e7f0ff"], ["#018365","#daf5eb"], ["#b03e79","#fdeaf4"],
  ["#c65716","#ffeedf"], ["#7854b9","#efe9fd"], ["#477e1d","#e8f6dc"],
  ["#23649a","#dfedfe"], ["#c54a46","#ffe9e6"]
];
const count = new Intl.NumberFormat("en-IN").format;
const date = new Intl.DateTimeFormat("en-IN", { day:"2-digit", month:"short", year:"numeric", timeZone:"Asia/Kolkata" });
const time = new Intl.DateTimeFormat("en-IN", { hour:"2-digit", minute:"2-digit", hour12:true, timeZone:"Asia/Kolkata" });
const locale = hindi => (en, hi) => hindi ? hi : en;
const groupTitle = (group, tr) => group.key === "all" ? tr("All registered users","सभी रजिस्टर्ड यूज़र")
  : group.key === "unknown" ? tr("Company not recorded","कंपनी दर्ज नहीं") : group.name;
const initials = name => name.split(" ").slice(0,2).map(w => [...w][0]).join("").toUpperCase();

function Icon({name, size=17}) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]}/>
  </svg>;
}
function Logo({group}) {
  if (!group.rank) return <span className="logo global"><Icon name="users" size={22}/></span>;
  const [color,background] = colors[(group.rank-1)%colors.length];
  return <span className="logo" aria-hidden="true" style={{color,background}}>
    {/^[A-Z]{2,}$/.test(group.name) ? group.name.slice(0,2) : initials(group.name)}
  </span>;
}
function Stamp({value, tr, invalid}) {
  return value ? <span className="stamp"><b>{date.format(value)}</b><small>{time.format(value).toUpperCase()}</small></span>
    : <span className="empty-time">{invalid ? tr(...labels.invalid) : tr("No record","दर्ज नहीं")}</span>;
}
function Search({label,value,change}) {
  return <label className="search"><Icon name="search"/>
    <input type="search" autoComplete="off" aria-label={label} placeholder={label} value={value} onChange={e=>change(e.target.value)}/>
  </label>;
}
function Pager({page,total,size,change,tr,detail=false}) {
  if (!total) return null;
  const last = Math.ceil(total/size)-1;
  const numbers = [...new Set([0,page-1,page,page+1,last,...(last<=3?[1,2]:[])])]
    .filter(x=>x>=0&&x<=last).sort((a,b)=>a-b);
  return <div className={detail?"pages cw-userpages":"pages"}>
    <span>{count(1+page*size)}–{count(Math.min(total,(page+1)*size))} {tr("of","/")} {count(total)}</span>
    <div>
      <button aria-label={tr("Previous","पिछला")} disabled={!page} onClick={()=>change(page-1)}><Icon name="left" size={16}/></button>
      {numbers.map((n,i)=>[
        i && n-numbers[i-1]>1 ? <span key={"gap"+n}>…</span> : null,
        <button key={n} aria-label={tr("Page ","पेज ")+(n+1)} aria-current={page===n?"page":undefined} onClick={()=>change(n)}>{count(n+1)}</button>
      ])}
      <button aria-label={tr("Next","अगला")} disabled={page===last} onClick={()=>change(page+1)}><Icon name="right" size={16}/></button>
    </div>
  </div>;
}
function useDialog() {
  const ref = useRef(null);
  useEffect(()=>{
    const dialog = ref.current;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return ref;
}
function People({group,initialMetric,tr,onClose,onExport}) {
  const ref = useDialog(), list = useRef(null);
  const [metric,setMetric] = useState(initialMetric);
  const [query,setQuery] = useState("");
  const [oldest,setOldest] = useState(false);
  const [page,setPage] = useState(0);
  const rows = useMemo(()=>matchingPeople(group,metric,query,oldest),[group,metric,query,oldest]);
  const title = groupTitle(group,tr);
  const metrics = group.invalid ? [...fields,"invalid"] : fields;
  function reset(index=0) {
    setPage(index);
    list.current.scrollTop=0;
  }
  return <dialog className="cw-detail" ref={ref} aria-label={title}
    onCancel={e=>{e.preventDefault();onClose()}}
    onClick={e=>{
      if (e.target!==ref.current) return;
      const box=ref.current.getBoundingClientRect();
      if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom) onClose();
    }}>
    <div className="detail-head">
      <div className="line"><Logo group={group}/>
        <div><span className="cw-sub">{tr("BANNER USERS  ·  LAST DOWNLOAD IN IST","बैनर यूज़र  ·  आखिरी डाउनलोड (IST)")}</span><h2>{title}</h2></div>
        <button className="cw-singleExport" onClick={()=>onExport({metric,query,oldest})} aria-label={tr("Download report","रिपोर्ट डाउनलोड करें")}>
          <Icon name="downloaded"/><span>{tr("Download","डाउनलोड")}</span>
        </button>
        <button className="cw-close" onClick={onClose} aria-label={tr("Close users","यूज़र सूची बंद करें")}><Icon name="close"/></button>
      </div>
      <div className={"tabs"+(group.invalid?" cw-has-errors":"")}>{metrics.map(k=>
        <button className={k} key={k} aria-pressed={metric===k}
          onClick={()=>{setMetric(k);setQuery("");setOldest(false);reset()}}>
          <span>{tr(...labels[k])}</span>
          <span className="cw-figures"><b>{count(group[k])}</b>
            <small className="cw-percent">{percentOf(group[k],group.total)}</small>
          </span>
        </button>)}</div>
      <div className="tools">
        <Search label={tr("Search name or last 4 digits","नाम या आखिरी 4 अंक")} value={query} change={q=>{setQuery(q);reset()}}/>
        {metric!=="never" && metric!=="invalid" && group.downloaded>0 &&
          <button className="cw-chronology" onClick={()=>{setOldest(!oldest);reset()}}><Icon name="order" size={16}/>
            {oldest?tr("Oldest first","पुराना पहले"):tr("Latest first","नया पहले")}</button>}
      </div>
    </div>
    <div ref={list} className="cw-people">
      {rows.length ? <table className="person-table">
        <thead><tr><th>{tr("User","यूज़र")}</th><th>{tr("Company","कंपनी")}</th><th>{tr("Profile","प्रोफाइल")}</th>
          <th>{tr("Last download","आखिरी डाउनलोड")} <small>IST</small></th></tr></thead>
        <tbody>{rows.slice(page*6,page*6+6).map((r,i)=>
          <tr key={i}>
            <td><div className="person"><span className="pfp">{initials(r.name)}</span><span><b>{r.name}</b>
              <small>{maskedMobile(r)}</small></span></div></td>
            <td className="co">{r.source?r.company:tr("Company not recorded","कंपनी दर्ज नहीं")}
              {r.source==="Plan" && <small> · {tr("Plan","प्लान")}</small>}</td>
            <td><span className={"badge "+(r.profile?"yes":"no")}><Icon name={r.profile?"check":"pending"} size={14}/>
              {r.profile?tr("Created","बनी है"):tr("No profile","नहीं बनी")}</span></td>
            <td><Stamp value={r.last} invalid={r.status==="invalid"} tr={tr}/></td>
          </tr>)}</tbody>
      </table> : <div className="empty">{tr("No users match this filter.","इस फ़िल्टर में कोई यूज़र नहीं मिला।")}</div>}
    </div>
    <Pager page={page} total={rows.length} size={6} change={reset} tr={tr} detail/>
  </dialog>;
}

function CompanyCard({group,serial,open,tr}) {
  const {name,total,last} = group;
  const [color,background] = colors[(group.rank-1)%colors.length];
  return <article className="cw-card" aria-label={name}>
    <button type="button" className="cw-card-head total" onClick={()=>open(group)}>
      <span className="cw-serial" style={{color,background}}>#{String(serial).padStart(2,"0")}</span>
      <strong className="cw-name">{name}</strong>
      <span className="cw-card-total">
        <span>{tr(...labels.total)}</span>
        <span className="cw-figures"><b>{count(total)}</b><small className="cw-percent">{percentOf(total,total)}</small></span>
      </span>
      <Icon name="right" size={18}/>
    </button>
    <div className="cw-metrics">
      {fields.slice(1).map(k=>{
        const pct=percentOf(group[k],total);
        return <button type="button" key={k} className={"cw-metric "+k} onClick={()=>open(group,k)}
          aria-label={[name,tr(...labels[k]),count(group[k]),pct].join(" · ")}>
          <span>{tr(...labels[k])}</span>
          <span className="cw-figures"><b>{count(group[k])}</b><small className="cw-percent">{pct}</small></span>
          <span className="cw-track" aria-hidden="true"><i style={{width:pct}}/></span>
        </button>;
      })}
    </div>
    <button type="button" className="cw-latest" onClick={()=>open(group,"downloaded")}>
      <Icon name="clock" size={14}/><span>{tr("Last download","आखिरी डाउनलोड")} · IST</span>
      <Stamp tr={tr} value={last} invalid={group.invalid>0}/>
    </button>
  </article>;
}

function Companies({report,open,tr}) {
  const [query,setQuery] = useState("");
  const [sort,setSort] = useState("total");
  const [page,setPage] = useState(0);
  const bar = useRef(null);
  const groups = useMemo(()=>{
    const term=fold(query);
    return report.companies.filter(g=>fold(g.name).includes(term)).sort((a,b)=>
      sort==="name"?byName.compare(a.name,b.name):b[sort]-a[sort]||a.rank-b.rank);
  },[query,report,sort]);
  const offset=page*cardsPerPage;
  return <section className="panel">
    <div ref={bar} className="bar">
      <div><h2>{tr("Companies","कंपनियाँ")} <span className="count">{count(groups.length)}</span>
        {report.unknown.total>0 && <button className="unassigned" onClick={()=>open(report.unknown)}>
          {count(report.unknown.total)} {tr("without company","की कंपनी दर्ज नहीं")}
        </button>}
      </h2>
        <p className="cw-base">{tr("Each percentage is based on that company’s total users.","हर प्रतिशत उस कंपनी के कुल यूज़र के आधार पर है।")}</p>
      </div>
      <div className="toolbar">
        <Search label={tr("Search company","कंपनी खोजें")} value={query} change={q=>{setQuery(q);setPage(0)}}/>
        <label className="order"><span className="cw-orderIcon"><Icon name="order"/></span>
          <select value={sort} aria-label={tr("Company order","कंपनी क्रम")} onChange={e=>{setSort(e.target.value);setPage(0)}}>
            <option value="total">{tr("Most users first","सबसे ज़्यादा यूज़र")}</option>
            <option value="downloaded">{tr("Most downloaders","ज़्यादा डाउनलोडर")}</option>
            <option value="never">{tr("Never downloaded","डाउनलोड नहीं किया")}</option>
            <option value="name">{tr("Company A–Z","कंपनी A–Z")}</option>
          </select><span className="down"><Icon name="down" size={14}/></span>
        </label>
      </div>
    </div>
    {groups.length ? <div className="cw-cards">
      {groups.slice(offset,offset+cardsPerPage).map((group,i)=>
        <CompanyCard key={group.key} group={group} serial={offset+i+1} open={open} tr={tr}/>
      )}
    </div> : <div className="empty">{tr("No matching company","ऐसी कोई कंपनी नहीं मिली")}</div>}
    <Pager total={groups.length} size={cardsPerPage} page={page} tr={tr}
      change={n=>{setPage(n);if(bar.current.getBoundingClientRect().top<0)bar.current.scrollIntoView({block:"start"})}}/>
  </section>;
}

const waves = <svg className="cw-waves" aria-hidden="true" viewBox="0 0 740 150" preserveAspectRatio="none">
  {Array.from({length:40},(_,j)=>
    <path key={j} d={`M${-12+j*8} 178 C 225 ${80-j*3.1}, 420 ${40+j*4.2}, 765 ${-125+j*3.8}`}
      stroke="#fff" strokeOpacity=".14" fill="none" strokeWidth=".8"/>)}
</svg>;

function Report({users,profiles,plans,onClose}) {
  const ref=useDialog();
  const [hindi,setHindi]=useState(false);
  const [detail,setDetail]=useState(null);
  const [file,setFile]=useState(null);
  const report=useMemo(()=>companyReport({users,profiles,plans}),[users,profiles,plans]);
  const tr=locale(hindi), all=report.all;
  const getGroup = key => key==="all" ? all : key==="unknown" ? report.unknown : report.companies.find(g=>g.key===key);
  const active = detail && getGroup(detail.key);
  const exporting = file && getGroup(file.key);
  const heading=tr("Company-wise Data","कंपनी वाइज डेटा");
  const open=(group,metric="total")=>setDetail({key:group.key,metric});
  return createPortal(<>
    <dialog ref={ref} className={"cw-host"+(hindi?" cw-hindi":"")} aria-label={heading} lang={hindi?"hi":"en-IN"}
      onCancel={e=>{e.preventDefault();if(e.target===ref.current)onClose()}}>
      <header><div className="wrap nav">
        <div className="brand"><svg viewBox="0 0 40 40" width="37" height="37" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#6741dd"/>
          <path d="M9 27V13l11 12 11-12v14" stroke="white" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
          <path d="M18 12h4l-2 3Z" fill="white"/></svg><b>MLM<span>LIVE</span></b></div>
        <span className="sep"/><span className="context">Admin Console</span>
        <div className="right">
          <button className="cw-lang" onClick={()=>setHindi(!hindi)}><Icon name="globe" size={16}/>{tr("हिंदी","English")}</button>
          <button className="cw-close" aria-label={tr("Back to User Leads","यूज़र लीड्स पर वापस जाएँ")} onClick={onClose}><Icon name="close" size={19}/></button>
        </div>
      </div></header>
      <main className="wrap">
        <div className="hero">
          {waves}
          <div><div className="over"><Icon name="image"/>{tr("BANNER REPORT","बैनर रिपोर्ट")}</div><h1>{heading}</h1></div>
          <div className="hero-actions">
            <button className="primary cw-all" onClick={()=>open(all)}>{tr("View all users","सभी यूज़र देखें")}<Icon name="arrow"/></button>
            <button className="primary" onClick={()=>setFile({key:all.key})}><Icon name="downloaded"/>{tr("Download report","रिपोर्ट डाउनलोड करें")}</button>
          </div>
        </div>
        <section className="summary" aria-label={tr("User totals","यूज़र सारांश")}>
          {fields.map((k,i)=><button key={k} className={"stat "+k} onClick={()=>open(all,k)}>
            <span className="stat-label"><span className="symbol"><Icon name={i?k:"users"} size={19}/></span>{tr(...labels[k])}</span>
            <span className="number"><b>{count(all[k])}</b><span>{percentOf(all[k],all.total)}</span></span>
            <span className="foot">{i?tr("of all users","कुल यूज़र्स में से"):tr("Registered accounts","रजिस्टर्ड अकाउंट")}</span>
            <Icon name="upRight" size={16}/>
          </button>)}
        </section>
        <Companies report={report} tr={tr} open={open}/>
        <div className="tip"><Icon name="info" size={16}/>
          <span>{tr("Select a company or count to view users. Downloaded counts people with a recorded last download. Never downloaded means there is no record in the loaded list. Times are in IST.",
            "यूज़र देखने के लिए कंपनी या गिनती चुनें। आखिरी डाउनलोड दर्ज है तो यूज़र एक बार गिना जाता है। ‘कभी डाउनलोड नहीं किया’ का मतलब है कि लोड हुई सूची में डाउनलोड दर्ज नहीं है। समय IST में है।")}
            {report.fromPlan>0 && (" "+count(report.fromPlan)+tr(" matched by plan."," यूज़र की कंपनी प्लान से मिली।"))}
          </span>
          {all.invalid>0 && <button className="cw-invalid" onClick={()=>open(all,"invalid")}>
            {count(all.invalid)} {tr("invalid dates excluded from both download counts","अमान्य तारीखें दोनों डाउनलोड गिनतियों से बाहर हैं")}
          </button>}
        </div>
      </main>
      {active && <People group={active} initialMetric={detail.metric} tr={tr} onClose={()=>setDetail(null)} onExport={filters=>setFile({key:active.key,...filters})}/>}
    </dialog>
    {exporting && <CompanyReportExport report={report} initialGroup={exporting} selection={file} hindi={hindi} onClose={()=>setFile(null)}/>}
  </>,document.body);
}

function Launcher(props) {
  const [opened,setOpened]=useState(false);
  return <>
    <button type="button" className="cw-launch" onClick={()=>setOpened(true)} aria-haspopup="dialog">
      <Icon name="image"/>Company-wise Data
    </button>
    {opened && <Report {...props} onClose={()=>setOpened(false)}/>}
  </>;
}

// Render on the existing Leads tab only. Closing it drops the grouped rows.
export default function CompanyWiseData(props) {
  const active=useActiveAdminTab();
  const session=getAdminSession();
  if (!active || !(session?.role==="Master Admin" ||
      (Array.isArray(session?.assigntab) && session.assigntab.includes("leads")))) return null;
  return <Launcher key={session.uid} {...props}/>;
}

// The member report shares the same controls, sizing, masks and IST dates.
export { Icon, Logo, Search, Stamp, Pager, useDialog, locale, initials, colors, count, waves };
