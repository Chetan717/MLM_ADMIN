import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getAdminSession } from "../../Utils/adminSession";
import { useActiveAdminTab } from "../../Context/AdminTabContext";
import { byName, fold, maskedMobile, percentOf } from "./companyReport.mjs";
import { Icon, Logo, Search, Stamp, Pager, useDialog, locale, initials, colors, count, waves } from "./CompanyWiseData";
import { marketingReport, activityOptions, memberUsers, memberCompanies, memberCsv, memberTitle, summaryFields, labels } from "./marketingReport.mjs";
import "./MarketingMemberData.css";

const pageSize = 6;
const save = (report,tr,detail) => {
  const data = new Blob([memberCsv(report,tr,detail)], {type:"text/csv;charset=utf-8"});
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = "MLMLIVE-marketing-" + (detail?.companies ? "companies" : detail?.metric || "members") + ".csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 2000);
};

function Figures({group,metric}) {
  return <span className="cw-figures">
    <b>{count(group[metric])}</b>
    <small className="cw-percent">{percentOf(group[metric],group.total)}</small>
  </span>;
}

function MemberCard({group, serial, teamTotal, tr, open}) {
  const [color,background] = colors[(group.rank-1)%colors.length];
  return <article className="cw-card" aria-label={group.name}>
    <button className="cw-card-head total" onClick={()=>open(group)}>
      <span className="cw-serial" style={{color,background}}>#{String(serial).padStart(2,"0")}</span>
      <span className="cw-name">{group.name}
        <small>{group.code || tr("No referral code","रेफरल कोड नहीं है")}
          {group.disabled && <em>{tr("Disabled","बंद")}</em>}</small>
      </span>
      <span className="cw-card-total"><span>{tr(...labels.total)}</span><Figures group={group} metric="total"/></span>
      <Icon name="right" size={17}/>
    </button>
    <div className="cw-metrics">{summaryFields.slice(1).map(k=>
      <button key={k} className={"cw-metric "+k} onClick={()=>open(group,k)}>
        <span>{tr(...labels[k])}</span><Figures group={group} metric={k}/>
        <span className="cw-track" aria-hidden="true"><i style={{width:percentOf(group[k],group.total)}}/></span>
      </button>)}
    </div>
    <div className="cw-latest">
      <button className="mr-link" onClick={()=>open(group,"pending")}>{tr("No profile","बिना प्रोफाइल")} · {count(group.pending)} ({percentOf(group.pending,group.total)})</button>
      <span>{tr("Team share","टीम में हिस्सा")} <b>{percentOf(group.total,teamTotal)}</b></span>
    </div>
  </article>;
}

function CompanyCard({company, tr, open}) {
  const name = memberTitle(company,tr);
  const share = percentOf(company.total,company.memberTotal);
  const measures = ["active","created","pending","downloaded","never"];
  if (company.invalid) measures.push("invalid");
  return <article className="mc-card" aria-label={name}>
    <button className="mc-title" onClick={()=>open(company)}>
      <Logo group={{...company,name}}/>
      <span className="mc-title-text"><b>{name}</b>
        <small>{share} {tr("of member users","सदस्य के कुल यूज़र में से")}</small>
      </span>
      <span className="mc-total"><b>{count(company.total)}</b>{tr("Users","यूज़र")}</span>
    </button>
    <div className="mc-rows">
      {measures.map(k=>
        <button key={k} className={"mc-row "+k} onClick={()=>open(company,k)}>
          <span>{tr(...labels[k])}</span><Figures group={company} metric={k}/>
        </button>)}
    </div>
  </article>;
}

function People({report,group:member,initialMetric,tr,close}) {
  const modal = useDialog(), list = useRef(null);
  const isMember = member.key.startsWith("member/");
  const [company,setCompany] = useState(null);
  const [overview,setOverview] = useState(isMember && initialMetric==="total");
  const [companyQuery,setCompanyQuery] = useState("");
  const [companyPage,setCompanyPage] = useState(0);
  const [metric,setMetric] = useState(initialMetric);
  const [query,setQuery] = useState("");
  const [page,setPage] = useState(0);
  const group = company || member;
  const companies = useMemo(()=>isMember ? memberCompanies(member) : [],[isMember,member]);
  const knownCompanies = companies.length - Number(companies.at(-1)?.key==="unknown");
  const matches = useMemo(()=>{
    const term = fold(companyQuery);
    return term ? companies.filter(g=>fold(memberTitle(g,tr)).includes(term)) : companies;
  },[companies,companyQuery,tr]);
  const rows = useMemo(()=>overview ? [] : memberUsers(group,metric,query),[overview,group,metric,query]);
  const fields = [...summaryFields,"pending",...(group.invalid?["invalid"]:[])];
  const title = memberTitle(group,tr);
  function go(n) {
    if (overview) setCompanyPage(n);
    else setPage(n);
    list.current.scrollTop=0;
  }
  function showUsers(target,k="total") {
    setCompany(target);setOverview(false);setMetric(k);setQuery("");setPage(0);
    list.current.scrollTop=0;
  }
  function showCompanies() {
    setCompany(null);setOverview(true);setMetric("total");
    list.current.scrollTop=0;
  }
  function download() {
    if (!overview) return save(report,tr,{group,metric,rows});
    const result = matches.flatMap(c=>c.users);
    save(report,tr,{group:member,companies:matches,metric:"total",rows:result});
  }
  return <dialog className={"cw-detail mr-people"+(overview?" mc-overview":"")} ref={modal} aria-label={title}
    onCancel={e=>{e.preventDefault();if(company)showCompanies();else close()}}>
    <div className="detail-head">
      <div className="line"><Logo group={group}/>
        <div><span className="cw-sub">{[company && member.name,member.code,tr(...activityOptions[report.activity])].filter(Boolean).join(" · ")}</span>
          <h2>{title}</h2></div>
        <button className="cw-singleExport" aria-label={overview?tr("Download company breakdown CSV","कंपनी रिपोर्ट डाउनलोड करें"):tr("Download filtered CSV","फ़िल्टर हुई सूची डाउनलोड करें")}
          onClick={download}><Icon name="downloaded"/><span>CSV</span></button>
        <button className="cw-close" onClick={close} aria-label={tr("Close users","यूज़र सूची बंद करें")}><Icon name="close"/></button>
      </div>
      <div className="tabs">{fields.map(k=>
        <button className={k} key={k} aria-pressed={!overview && k===metric} onClick={()=>showUsers(company,k)}>
          <span>{tr(...labels[k])}</span><Figures group={group} metric={k}/>
        </button>)}
      </div>
      {isMember && <div className="mc-switchbar">
        {company?<button className="mc-return" onClick={showCompanies}><Icon name="left" size={16}/>{tr("All companies","सभी कंपनियाँ")}</button>:
          <div className="mc-switch">
            <button aria-pressed={overview} onClick={showCompanies}>{tr("Companies","कंपनियाँ")} <span>{count(knownCompanies)}</span></button>
            <button aria-pressed={!overview} onClick={()=>showUsers(null)}>{tr("Users","यूज़र")} <span>{count(member.total)}</span></button>
          </div>}
        {overview && <Search label={tr("Search companies","कंपनी खोजें")} value={companyQuery} change={q=>{setCompanyQuery(q);go(0)}}/>}
      </div>}
      {!overview && <div className="tools">
        <Search label={tr("Search name or last 4 digits","नाम या आखिरी 4 अंक")} value={query} change={q=>{setQuery(q);go(0)}}/>
        <strong aria-live="polite">{count(rows.length)} {tr("users","यूज़र")}</strong>
      </div>}
    </div>
    <div ref={list} className={"cw-people"+(overview?" mc-board":"")}>
      {overview ? <>
        <div className="mc-note"><Icon name="info" size={16}/><span>{tr(
          "Each row shows a percentage of that company’s users. User Leads has no visit counts.",
          "हर पंक्ति का प्रतिशत उसी कंपनी के यूज़र पर आधारित है। यूज़र लीड्स में विज़िट की गिनती दर्ज नहीं है।")}</span></div>
        {!matches.length?<div className="empty">{!companies.length?tr("No users assigned to this member.","इस सदस्य को कोई यूज़र असाइन नहीं है।"):tr("No matching companies.","कोई कंपनी नहीं मिली।")}</div>:
          <div className="mc-grid">{matches.slice(companyPage*pageSize,(companyPage+1)*pageSize).map(g=>
            <CompanyCard key={g.key} company={g} open={showUsers} tr={tr}/>)}</div>}
      </> : !rows.length ? <div className="empty">{tr("No users in this selection.","इस चयन में कोई यूज़र नहीं है।")}</div> :
      <table className="person-table">
        <thead><tr><th>{tr("User","यूज़र")}</th><th>{isMember?tr("Company","कंपनी"):tr("Member","सदस्य")}</th><th>{tr("Activity & profile","सक्रियता और प्रोफाइल")}</th>
          <th>{tr("Last download","आखिरी डाउनलोड")} <small>IST</small></th></tr></thead>
        <tbody>{rows.slice(page*pageSize,(page+1)*pageSize).map((r,i)=>
          <tr key={i}>
            <td><div className="person"><span className="pfp">{initials(r.name)}</span>
              <span><b>{r.name}</b><small>{maskedMobile(r)}</small></span></div></td>
            <td className="co">{isMember ? (r.companyKey==="unknown"?tr("Company not recorded","कंपनी दर्ज नहीं"):r.company) :
              <>{r.owner || title}{r.code && <small> · {r.code}</small>}</>}</td>
            <td><div className="mr-status">
              <span className={"badge "+(r.active?"yes":"mr-gray")}>{r.active?tr("Active","सक्रिय"):tr("Inactive","निष्क्रिय")}</span>
              <span className={"badge "+(r.profile?"created":"no")}>{r.profile?tr("Profile created","प्रोफाइल बनी"):tr("No profile","बिना प्रोफाइल")}</span>
            </div></td>
            <td><Stamp value={r.last} tr={tr} invalid={r.status==="invalid"}/></td>
          </tr>)}</tbody>
      </table>}
    </div>
    {(!overview || matches.length>pageSize) && <Pager page={overview?companyPage:page} size={pageSize} total={overview?matches.length:rows.length} change={go} tr={tr} detail/>}
  </dialog>;
}

function MemberList({report,tr,open}) {
  const [query,setQuery] = useState("");
  const [sort,setSort] = useState("total");
  const [page,setPage] = useState(0);
  const bar = useRef(null);
  const matches = useMemo(()=>{
    const term = fold(query);
    return report.members.filter(m=>fold(m.name).includes(term)||fold(m.code).includes(term))
      .sort((a,b)=>sort==="name"?byName.compare(a.name,b.name):b[sort]-a[sort] || a.rank-b.rank);
  },[report,query,sort]);
  const offset = page*pageSize;
  return <section className="panel">
    <div className="bar" ref={bar}>
      <div><h2>{tr("Marketing members","मार्केटिंग सदस्य")} <span className="count">{count(matches.length)}</span></h2>
        <p className="cw-base">{tr("Each card uses that member’s total users for percentages.","हर कार्ड का प्रतिशत उसी सदस्य के कुल यूज़र के आधार पर है।")}</p>
      </div>
      <div className="toolbar">
        <Search label={tr("Search member or code","सदस्य या कोड खोजें")} value={query} change={q=>{setQuery(q);setPage(0)}}/>
        <label className="order"><span className="cw-orderIcon"><Icon name="order"/></span>
          <select aria-label={tr("Sort members","सदस्यों का क्रम")} value={sort} onChange={e=>{setSort(e.target.value);setPage(0)}}>
            <option value="total">{tr("Most users first","सबसे ज़्यादा यूज़र")}</option>
            <option value="active">{tr("Most active users","सक्रिय यूज़र")}</option>
            <option value="created">{tr("Most profiles","सबसे ज़्यादा प्रोफाइल")}</option>
            <option value="downloaded">{tr("Most downloaders","ज़्यादा डाउनलोडर")}</option>
            <option value="never">{tr("Never downloaded","बिना डाउनलोड")}</option>
            <option value="name">{tr("Name A–Z","नाम A–Z")}</option>
          </select><span className="down"><Icon name="down" size={14}/></span></label>
      </div>
    </div>
    {!matches.length ? <div className="empty">{tr("No matching members.","कोई सदस्य नहीं मिला।")}</div> :
      <div className="cw-cards">{matches.slice(offset, offset+pageSize).map((group,i)=>
        <MemberCard key={group.key} group={group} tr={tr} open={open} serial={offset+i+1} teamTotal={report.all.total}/>)}</div>}
    <Pager page={page} size={pageSize} total={matches.length} tr={tr} change={n=>{
      setPage(n); if(bar.current.getBoundingClientRect().top<0)bar.current.scrollIntoView({block:"start"});
    }}/>
  </section>;
}

export function MemberReport({users, profiles, plans, members, onClose, demo=false, initialMemberCode=""}) {
  const modal = useDialog();
  const [hindi,setHindi] = useState(false);
  const [activity,setActivity] = useState("plan");
  const [now] = useState(Date.now);
  const tr = useMemo(()=>locale(hindi),[hindi]);
  const report = useMemo(()=>marketingReport({users,profiles,plans,members,activity,now}),
    [users,profiles,plans,members,activity,now]);
  const [detail,setDetail] = useState(null);
  const previewCode = useRef(demo && initialMemberCode);
  // Open an optional sample member only after the parent dialog is on screen.
  useEffect(()=>{
    if (!previewCode.current) return;
    const group = report.members.find(m=>m.code===previewCode.current);
    previewCode.current = "";
    if (group) setDetail({group,metric:"total"});
  },[report]);
  const {all,unassigned,review} = report;
  const title = tr("Marketing member report","मार्केटिंग सदस्य रिपोर्ट");
  const open = (group,metric="total")=>setDetail({group,metric});
  return createPortal(<dialog ref={modal} className={"cw-host mr-host"+(hindi?" cw-hindi":"")} aria-label={title} lang={hindi?"hi":"en-IN"}
    onCancel={e=>{e.preventDefault();if(e.target===modal.current)onClose()}}>
    <header><div className="wrap nav">
      <div className="brand"><svg viewBox="0 0 40 40" width="37" height="37" aria-hidden="true">
        <rect width="40" height="40" rx="11" fill="#6741dd"/>
        <path d="M9 27V13l11 12 11-12v14" stroke="white" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
      </svg><b>MLM<span>LIVE</span></b></div>
      <span className="sep"/><span className="context">Admin Console</span>
      {demo && <span className="count">{tr("Sample data","नमूना डेटा")}</span>}
      <div className="right">
        <button className="cw-lang" onClick={()=>setHindi(!hindi)}><Icon name="globe" size={16}/>{tr("हिंदी","English")}</button>
        <button className="cw-close" onClick={onClose} aria-label={tr("Back to User Leads","यूज़र लीड्स पर वापस जाएँ")}><Icon name="close" size={19}/></button>
      </div>
    </div></header>
    <main className="wrap">
      <div className="hero">
        {waves}
        <div><div className="over"><Icon name="users"/>{count(report.members.length)} {tr("MARKETING MEMBERS","मार्केटिंग सदस्य")}</div><h1>{title}</h1></div>
        <div className="hero-actions">
          <button className="primary cw-all" onClick={()=>open(all)}>{tr("View team users","टीम के यूज़र देखें")}<Icon name="arrow"/></button>
          <button className="primary" onClick={()=>save(report,tr)}><Icon name="downloaded"/>{tr("Download CSV","CSV डाउनलोड करें")}</button>
        </div>
      </div>
      <div className="mr-context">
        <div className="mr-scope">
          <strong>{tr("Assigned users","असाइन किए गए यूज़र")} · {count(all.total)} / {count(report.registered)}</strong>
          <button onClick={()=>open(unassigned)}>{tr("Unassigned","बिना सदस्य के")} · {count(unassigned.total)}</button>
          {review.total>0 && <button className="mr-warn" onClick={()=>open(review)}>{tr("Check assignment","असाइनमेंट जाँचें")} · {count(review.total)}</button>}
        </div>
        <label className="mr-activity"><Icon name="active" size={16}/>{tr("Active by","सक्रियता का आधार")}
          <select aria-label={tr("Active user definition","सक्रियता का आधार")} value={activity} onChange={e=>setActivity(e.target.value)}>
            {Object.entries(activityOptions).map(([value,words])=><option key={value} value={value}>{tr(...words)}</option>)}
          </select>
        </label>
      </div>
      <section className="summary" aria-label={tr("Team totals","टीम की कुल गिनती")}>
        {summaryFields.map(k=><button key={k} className={"stat "+k} onClick={()=>open(all,k)}>
          <span className="stat-label"><span className="symbol"><Icon name={k==="total"?"users":k} size={19}/></span>{tr(...labels[k])}</span>
          <span className="number"><b>{count(all[k])}</b><span>{percentOf(all[k],all.total)}</span></span>
          <span className="foot">{k==="active"?tr(...activityOptions[activity]):k==="total"?tr("Assigned to members","सदस्यों को असाइन"):tr("of assigned users","टीम के कुल यूज़र में से")}</span>
          <Icon name="upRight" size={16}/>
        </button>)}
      </section>
      <MemberList report={report} tr={tr} open={open}/>
      <div className="tip"><Icon name="info" size={16}/>
        <span>{tr("Each registered user counts once, under their assigned member. Never downloaded means no download is recorded. Times are in IST.",
          "हर रजिस्टर्ड यूज़र अपने सदस्य के तहत एक बार गिना जाता है। कभी डाउनलोड नहीं किया का अर्थ है कि डाउनलोड दर्ज नहीं है। समय IST में है।")}</span>
        {all.invalid>0 && <button className="cw-invalid" onClick={()=>open(all,"invalid")}>{count(all.invalid)} {tr("invalid download dates","अमान्य डाउनलोड तारीखें")}</button>}
      </div>
    </main>
    {detail && <People {...detail} initialMetric={detail.metric} report={report} tr={tr} close={()=>setDetail(null)}/>}
  </dialog>,document.body);
}

function Launcher({members,loadTeam,...props}) {
  const [opened,setOpened] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  async function show() {
    if (busy) return;
    setError(false);
    if (members == null) {
      setBusy(true);
      try { await loadTeam(); }
      catch { setError(true); return; }
      finally { setBusy(false); }
    }
    setOpened(true);
  }
  return <>
    <button type="button" className="cw-launch mr-launch" onClick={show} aria-haspopup="dialog" disabled={busy}>
      <Icon name="users"/>{busy?"Loading members…":"Marketing Members"}
    </button>
    {error && <span className="mr-failure" role="alert">Member list unavailable. Check access and retry.</span>}
    {opened && members!=null && <MemberReport {...props} members={members} onClose={()=>setOpened(false)}/>}
  </>;
}

export default function MarketingMemberData(props) {
  const active=useActiveAdminTab(), session=getAdminSession();
  if (!active || !(session?.role==="Master Admin" || (Array.isArray(session?.assigntab) && session.assigntab.includes("leads")))) return null;
  return <Launcher key={session.uid} {...props}/>;
}
