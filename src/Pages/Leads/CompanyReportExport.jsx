import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ChevronDown, ChevronLeft, ChevronRight, Picture, Xmark } from "@gravity-ui/icons";
import { percentOf, maskedMobile, metricLabels, matchingPeople } from "./companyReport.mjs";
import "./CompanyReportExport.css";

const PAGE_ROWS = 20;
const WIDTH = 1080;
const columns = ["total", "created", "pending", "downloaded", "never"];
const num = (n) => n.toLocaleString("en-IN");
// The denominator stays with each row, independent of paging and filters.
const cells = (group, label) => [label, ...columns.map((key) => ({
  count: num(group[key]), share: percentOf(group[key], group.total),
}))];
const sheetHeight = (length) => 371 + length * 44;

const PEOPLE_PER_PAGE = 24;
const peopleHeight = length => 468 + Math.max(1, length)*46;
const bannerDate = new Intl.DateTimeFormat("en-IN", {
  day:"2-digit", month:"short", year:"numeric", timeZone:"Asia/Kolkata"
});
const bannerTime = new Intl.DateTimeFormat("en-IN", {
  hour:"2-digit",minute:"2-digit",hour12:true,timeZone:"Asia/Kolkata"
});

// Format only one page at a time. Names and mobile suffixes come from the
// exact same safe display rows as the on-screen list, never raw account data.
function peoplePage(model, page) {
  if (!model.metric) return [];
  const {people,tr} = model;
  const start=page*PEOPLE_PER_PAGE;
  return people.slice(start,start+PEOPLE_PER_PAGE).map((p,i) => {
    const company = p.source ? p.company : tr("Company not recorded","कंपनी दर्ज नहीं");
    const last = p.last ? bannerDate.format(p.last)+"  "+bannerTime.format(p.last).toUpperCase()
      : p.status==="invalid" ? tr(...metricLabels.invalid) : tr("No record","दर्ज नहीं");
    return {
      profile:p.profile, status:p.status,
      cells:[
        String(start+i+1), p.name, maskedMobile(p),
        company+(p.source==="Plan"?tr(" · Plan"," · प्लान"):""),
        p.profile?tr("Created","बनी है"):tr("No profile","नहीं बनी"), last
      ]
    };
  });
}

function makeReport(report, group, hindi, now, metric, query, oldest) {
  const all = group === report.all;
  const tr = (en, hi) => hindi ? hi : en;
  const title = all ? tr("All Company", "सभी कंपनियाँ") :
    group === report.unknown ? tr("Company not recorded", "कंपनी दर्ज नहीं है") : group.name;
  const rows = all && !metric ? report.companies.map((g) => cells(g, g.name)) : [];
  if (all && !metric && report.unknown.total) {
    rows.push(cells(report.unknown, tr("Company not recorded", "कंपनी दर्ज नहीं है")));
  }
  const date = now.toLocaleDateString("en-GB", {day:"numeric", month:"short", year:"numeric", timeZone:"Asia/Kolkata"});
  const time = now.toLocaleTimeString("en-US", {hour:"numeric", minute:"2-digit", timeZone:"Asia/Kolkata"});
  const file = String(all ? "All Company" : group.name || "Company").replace(/[^\p{L}\p{M}\p{N}]+/gu,"-").slice(0,75);
  const people=metric ? matchingPeople(group,metric,query,oldest) : [];
  const label=metric ? tr(...metricLabels[metric]) : tr("Summary only","सिर्फ सारांश");
  const suffix=metric ? "-"+metricLabels[metric][0].replaceAll(" ","-")+(query?"-Filtered":"") : "";
  const hasDates=metric!=="never" && metric!=="invalid" && group.downloaded>0;
  return {
    metric, label, people, filtered:!!query, oldest:hasDates && oldest, hasDates,
    peopleHeaders:hindi?["क्र.","यूज़र का नाम","मोबाइल","कंपनी","प्रोफाइल","आखिरी डाउनलोड (IST)"]
      :["#","User name","Mobile","Company","Profile","Last download (IST)"],
    all, title, group, rows, tr, stamp: date + "   /   " + time + " IST",
    headers: hindi ? ["कंपनी का नाम","कुल यूज़र","प्रोफाइल बनी","प्रोफाइल नहीं बनी","डाउनलोड किया","कभी डाउनलोड नहीं किया"]
      : ["Company Name","Total Users","Profile Created","No Profile","Downloaded","Never Downloaded"],
    summary: cells(group, all ? tr("Total", "कुल") : title),
    count: report.companies.length,
    missing: report.unknown.total,
    pages: Math.max(1, Math.ceil(metric?people.length/PEOPLE_PER_PAGE:rows.length/PAGE_ROWS)),
    file: "MLMLIVE-" + (file || "Company") + suffix + "-Report",
  };
}

// The preview and each downloaded page use this same renderer.
function paint(canvas, model, page, scale = 2) {
  const { title, group, count, missing, rows, tr, all, summary, headers, pages } = model;
  const start = page == null ? 0 : page * PAGE_ROWS;
  const visible = page == null ? rows : rows.slice(start,start + PAGE_ROWS);
  const height = model.metric
    ? peopleHeight(Math.min(PEOPLE_PER_PAGE,model.people.length-page*PEOPLE_PER_PAGE))
    : all ? sheetHeight(visible.length) : 423;
  canvas.width = Math.floor(WIDTH * scale);
  canvas.height = Math.floor(height * scale);
  const ctx = canvas.getContext("2d", {alpha:false});
  ctx.scale(canvas.width / WIDTH, canvas.height / height);
  function box(x,y,w,h,fill,r=0) {
    ctx.fillStyle=fill;
    if (r && ctx.roundRect) {
      ctx.beginPath();
      ctx.roundRect(x,y,w,h,r);
      ctx.fill();
    } else ctx.fillRect(x,y,w,h);
  }
  function ink(text,x,y,size,color,bold=false,align="left",limit=WIDTH) {
    ctx.font = (bold ? "bold " : "") + size + "px Arial, sans-serif";
    ctx.textAlign=align;
    ctx.fillStyle=color;
    ctx.fillText(String(text),x,y,limit);
  }
  const colors=["#1b2441","#5d36cd","#235dbb","#ad5813","#00795a","#ba3b58"];
  const muted="#616e87", deep="#202744";
  const left=32, right=WIDTH-32;
  const boundaries=[32,265,398,559,693,853,1048];
  const xpos=boundaries.slice(0,-1).map((v,i)=>i ? (v+boundaries[i+1])/2 : v+17);
  box(0,0,WIDTH,height,"#fff");
  box(0,0,WIDTH,128,"#352279");
  box(0,124,WIDTH,4,"#7954e7");
  ink("MLMLIVE",left,38,17,"#fff",true);
  box(123,24,1,16,"#9887cb");
  ink(tr("BANNER REPORT","बैनर रिपोर्ट"),139,37,12,"#d6cfff",true);
  ink(title,left,94,39,"#fff",true,"left",690);
  if (page != null && pages>1) {
    box(WIDTH-158,22,126,28,"#524293",14);
    ink(tr("Page ","पेज ")+(page+1)+" / "+pages, WIDTH-95,41,13,"#fff",true,"center");
  }
  ink(tr("Generated","रिपोर्ट बनी") + "   " + model.stamp,right,91,15,"#e3dcff",false,"right",302);
  box(left,151,right-left,62,"#f2f4fa",8);
  headers.forEach((s,i)=>{
    const align=i ? "center" : "left";
    ink("0"+(i+1),xpos[i],172,11,"#7764ba",true,align);
    ink(s,xpos[i],196,15,deep,true,align,boundaries[i+1]-boundaries[i]-8);
    if (i) box(boundaries[i],164,1,36,"#dfe4f0");
  });
  box(left,219,right-left,63,"#efebff",8);
  ink(summary[0],xpos[0],259,22,colors[0],true,"left",202);
  for (let i=1;i<headers.length;i++) {
    ink(summary[i].count,xpos[i],249,25,colors[i],true,"center",boundaries[i+1]-boundaries[i]-14);
    ink(summary[i].share,xpos[i],270,14,colors[i],true,"center");
  }
  if (model.metric) {
    // The summary stays based on the full company. The table below follows
    // the selected metric, exact search and date sort, across all UI pages.
    const pos=columns.indexOf(model.metric)+1;
    if (pos) box(boundaries[pos]+5,278,boundaries[pos+1]-boundaries[pos]-10,4,colors[pos],2);
    const people=peoplePage(model,page);
    const total=model.people.length;
    const offset=page*PEOPLE_PER_PAGE;
    const range=total ? num(offset+1)+"–"+num(offset+people.length)+tr(" of "," / ")+num(total) : "0";
    ink(model.label,left,328,23,deep,true,"left",490);
    ink(range+tr(" users"," यूज़र"),right,328,17,"#5634c5",true,"right",420);
    const desc = [
      model.filtered ? tr("Search applied","खोज के नतीजे") : "",
      model.oldest ? tr("Oldest first","पुराना पहले")
        : model.hasDates ? tr("Latest first","नया पहले") : "",
      tr("Phone numbers masked","मोबाइल के आखिरी चार अंक")
    ].filter(Boolean).join("  ·  ");
    ink(desc,left,351,14,muted,false,"left",right-left);
    const bounds=[32,94,335,513,697,840,1048];
    const widths=bounds.slice(1).map((v,i)=>v-bounds[i]-14);
    const center=i=>(bounds[i]+bounds[i+1])/2;
    box(left,368,right-left,40,"#edf0f8",7);
    model.peopleHeaders.forEach((v,i)=>{
      ink(v,i===1||i===3?bounds[i]+8:center(i),393,14.5,deep,true,
        i===1||i===3?"left":"center",widths[i]);
    });
    people.forEach(({cells:r,profile,status},i)=>{
      const y=408+46*i;
      if (i%2) box(left,y,right-left,46,"#f8f9fd");
      ink(r[0],center(0),y+29,14,muted,false,"center",widths[0]);
      ink(r[1],bounds[1]+8,y+29,16,deep,true,"left",widths[1]);
      ink(r[2],center(2),y+29,15,"#40516b",false,"center",widths[2]);
      ink(r[3],bounds[3]+8,y+29,15,deep,false,"left",widths[3]);
      box(center(4)-55,y+10,110,26,profile?"#e2f6ee":"#fff0da",13);
      ink(r[4],center(4),y+28,14,profile?"#006b4e":"#924908",true,"center",99);
      ink(r[5],center(5),y+29,14.5,status==="downloaded"?"#12614f":muted,false,"center",widths[5]);
      box(left,y+45,right-left,1,"#e4e7f1");
    });
    if (!people.length) ink(tr("No users match this filter.","इस फ़िल्टर में कोई यूज़र नहीं मिला।"),
      WIDTH/2,438,16,muted,false,"center");
    ink(tr("Summary percentages use the full group. Only matching users appear below the summary.",
      "प्रतिशत पूरे समूह के आधार पर हैं। सारांश के नीचे सिर्फ चुने हुए यूज़र हैं।"),
      left,height-23,14,muted,false,"left",right-left);
    return;
  }
  if (all) {
    visible.forEach((row,index)=>{
      const y=292+44*index, n=start+index;
      if (n===count) {
        box(left,y,right-left,44,"#f5f6fa");
        ink(row[0],xpos[0],y+28,15,muted,true,"left",196);
      } else {
        if (index%2) box(left,y,right-left,44,"#fafbfe");
        ink(String(n+1).padStart(2,"0"),xpos[0],y+28,13,"#838da4",true,"left",29);
        ink(row[0],xpos[0]+33,y+28,16,deep,true,"left",170);
      }
      for(let i=1;i<headers.length;i++) {
        ink(row[i].count,xpos[i],y+20,17,i===2||i===3?deep:colors[i],true,"center",boundaries[i+1]-boundaries[i]-14);
        ink(row[i].share,xpos[i],y+36,13,muted,false,"center");
      }
      box(left,y+44,right-left,1,"#e2e6f0");
    });
    ink(num(count)+tr(" companies"," कंपनियाँ"),right,height-32,14,"#5734c7",true,"right");
  } else {
    const bar=(x,caption,value,color,bg)=>{
      const ratio=group.total ? value/group.total : 0;
      ink(caption,x,324,15,deep,true);
      ink(percentOf(value,group.total),x+480,324,16,color,true,"right");
      box(x,337,480,9,bg,4);
      if (ratio>0) box(x,337,480*ratio,9,color,Math.min(4,240*ratio));
    };
    bar(left,tr("Users with a profile","प्रोफाइल वाले यूज़र"),group.created,colors[2],"#e6edf9");
    bar(right-480,tr("Users who downloaded a banner","बैनर डाउनलोड करने वाले यूज़र"),group.downloaded,colors[4],"#e2f2ee");
    box(left,372,right-left,1,"#e2e6f0");
  }
  const notes=[];
  if (all && missing) notes.push(num(missing)+tr(" users without a recorded company are included."," यूज़र की कंपनी दर्ज नहीं है। उन्हें कुल में गिना है।"));
  if (group.invalid) notes.push(num(group.invalid)+tr(" download dates could not be verified."," डाउनलोड की तारीखें स्पष्ट नहीं हैं।"));
  ink(tr("Percentages use each row’s total users. Downloads reflect the last recorded banner download.",
    "हर पंक्ति का प्रतिशत उसी पंक्ति के कुल यूज़र पर आधारित है। डाउनलोड का आधार आखिरी दर्ज बैनर डाउनलोड है।"),
    left,height-(all||notes.length ? 43 : 21),13.5,muted,false,"left",830);
  if (notes.length) ink(notes.join("  "),left,height-21,13.5,muted,false,"left",830);
}

function encoded(canvas, type, quality=.95) {
  return new Promise((resolve,reject) => canvas.toBlob(
    (blob) => blob?.type === type ? resolve(blob) : reject(new Error("Image encoding failed")), type, quality
  ));
}

// Use browser-shaped text for Hindi and other company names. Each PDF page
// embeds one JPEG. Keep byte offsets exact and reuse a single canvas.
async function makePdf(canvas, model, signal, progress) {
  const parts=[], offsets=[0];
  let bytes=0;
  const write = data => {
    parts.push(data);
    // All PDF syntax here is ASCII. Only the encoded JPEGs contain binary data.
    bytes += typeof data==="string" ? data.length : data.size;
  };
  function object(id, value, stream) {
    offsets[id]=bytes;
    write(id+" 0 obj\n<< "+value+" >>\n");
    if (stream) {
      write("stream\n");
      write(stream);
      write("\nendstream\n");
    }
    write("endobj\n");
  }
  write("%PDF-1.4\n");
  object(1,"/Type /Catalog /Pages 2 0 R");
  const kids=Array.from({length:model.pages},(_,i)=>(3+i*3)+" 0 R").join(" ");
  object(2,"/Type /Pages /Kids ["+kids+"] /Count "+model.pages);
  for (let i=0;i<model.pages;i++) {
    if (signal.aborted) return null;
    paint(canvas, model, i, model.metric ? (model.pages>50 ? 1.25 : 1.6) : 2);
    const image=await encoded(canvas,"image/jpeg",model.metric ? .88 : .95);
    if (signal.aborted) return null;
    progress(i+1);
    const id=3+i*3, w=760, h=Math.round(w*canvas.height/canvas.width);
    object(id,"/Type /Page /Parent 2 0 R /MediaBox [0 0 "+w+" "+h+"] /Resources << /XObject << /Sheet "+
      (id+1)+" 0 R >> >> /Contents "+(id+2)+" 0 R");
    object(id+1,"/Type /XObject /Subtype /Image /Width "+canvas.width+" /Height "+canvas.height+
      " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+image.size,image);
    const content="q "+w+" 0 0 "+h+" 0 0 cm /Sheet Do Q";
    object(id+2,"/Length "+content.length,content);
  }
  const xref=bytes;
  write("xref\n0 "+offsets.length+"\n0000000000 65535 f \n");
  for (let i=1;i<offsets.length;i++) write(String(offsets[i]).padStart(10,"0")+" 00000 n \n");
  write("trailer\n<< /Root 1 0 R /Size "+offsets.length+" >>\nstartxref\n"+xref+"\n%%EOF\n");
  return new Blob(parts,{type:"application/pdf"});
}

// Browsers may block multiple downloads. Package long lists as one archive
// containing numbered PNGs. PNGs are already compressed, so ZIP uses STORE.
const crcTable=Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++) n=(n>>>1)^((n&1)?0xedb88320:0);
  return n;
});
function crc32(bytes) {
  let crc=0xffffffff;
  for(let i=0;i<bytes.length;i++) crc=(crc>>>8)^crcTable[(crc^bytes[i])&255];
  return (crc^0xffffffff)>>>0;
}
const u16=n=>[n&255,(n>>>8)&255];
const u32=n=>[...u16(n),...u16(n>>>16)];

async function makePngSet(canvas,model,signal,progress) {
  if (model.pages>65535) throw Error("ZIP count exceeded");
  const data=[],index=[];
  const now=new Date();
  const stamp=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);
  const day=((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
  let size=0, directorySize=0;
  for(let i=0;i<model.pages;i++) {
    if(signal.aborted) return null;
    paint(canvas,model,i,model.pages>50?1.25:1.6);
    const png=await encoded(canvas,"image/png");
    if(signal.aborted) return null;
    const name=new TextEncoder().encode("MLMLIVE-"+String(i+1).padStart(5,"0")+".png");
    const check=crc32(new Uint8Array(await png.arrayBuffer()));
    const fields=[20,0,0,8,0,0,...u16(stamp),...u16(day),...u32(check),...u32(png.size),
      ...u32(png.size),...u16(name.length),0,0];
    const local=new Uint8Array([80,75,3,4,...fields,...name]);
    const central=new Uint8Array([80,75,1,2,20,0,...fields,0,0,0,0,0,0,0,0,0,0,...u32(size),...name]);
    data.push(local,png);
    index.push(central);
    size+=local.length+png.size;
    directorySize+=central.length;
    if(size+directorySize+22>=0xffffffff) throw Error("ZIP size exceeded");
    progress(i+1);
  }
  const end=new Uint8Array([80,75,5,6,0,0,0,0,...u16(index.length),...u16(index.length),
    ...u32(directorySize),...u32(size),0,0]);
  return new Blob([...data,...index,end],{type:"application/zip"});
}

function save(blob,file) {
  const link=document.createElement("a");
  const url=URL.createObjectURL(blob);
  link.href=url;
  link.download=file;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

export default function CompanyReportExport({report, initialGroup, selection={}, hindi, onClose}) {
  const dialog=useRef(null), sheet=useRef(null), view=useRef(null), job=useRef(null);
  const titleId=useId();
  const [selected,setSelected]=useState(initialGroup?.key || report.all.key);
  const [metric,setMetric]=useState(selection.metric || "");
  const [query,setQuery]=useState(()=>selection.query?.trim() || "");
  const [page,setPage]=useState(0);
  const [zoom,setZoom]=useState(false);
  const [busy,setBusy]=useState("");
  const [completed,setCompleted]=useState(0);
  const [error,setError]=useState(false);
  const [now]=useState(()=>new Date());
  const choices=useMemo(()=>[report.all,...report.companies,...(report.unknown.total?[report.unknown]:[])],[report]);
  const group=choices.find(g=>g.key===selected) || initialGroup;
  const oldest=!!selection.oldest;
  const model=useMemo(()=>makeReport(report,group,hindi,now,metric,query,oldest),[report,group,hindi,now,metric,query,oldest]);
  const {tr, pages}=model;
  const current=Math.min(page,pages-1);
  const pngHeight=sheetHeight(model.rows.length);
  const zip=metric ? pages>1 : pngHeight>8192;
  const personRows=peoplePage(model,current);
  const detailOptions=group.invalid || metric==="invalid" ? [...columns,"invalid"] : columns;
  const reset=()=>{setPage(0);setZoom(false);setError(false)};
  useEffect(()=>{
    const el=dialog.current;
    el.showModal();
    return ()=>{job.current?.abort();el.close()};
  },[]);
  useEffect(()=>{
    paint(sheet.current,model,current,1.5);
    view.current.scrollTo(0,0);
  },[model,current]);

  async function download(format) {
    if (job.current) return;
    const task = new AbortController();
    job.current=task;
    setCompleted(0);
    setBusy(format);
    setError(false);
    const canvas=document.createElement("canvas");
    try {
      let ext=format, blob;
      if (format==="pdf") {
        blob=await makePdf(canvas,model,task.signal,setCompleted);
      } else if (zip) {
        ext="zip";
        blob=await makePngSet(canvas,model,task.signal,setCompleted);
      } else {
        const scale=metric?2:Math.min(2,8192/pngHeight,Math.sqrt(12000000/(WIDTH*pngHeight)));
        paint(canvas,model,metric?0:null,scale);
        blob=await encoded(canvas,"image/png");
      }
      if (blob && !task.signal.aborted) save(blob,model.file+"."+ext);
    } catch {
      if(!task.signal.aborted) setError(true);
    } finally {
      canvas.width=canvas.height=0;
      job.current=null;
      if (!task.signal.aborted) setBusy("");
    }
  }

  return <dialog ref={dialog} className="mlm-export" aria-labelledby={titleId}
    onCancel={e=>{e.preventDefault();onClose();}}
    onClick={e=>{
      if (e.target!==dialog.current || job.current) return;
      const rect=e.target.getBoundingClientRect();
      if (e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom) onClose();
    }}>
    <div className="mlm-export-head">
      <h2 id={titleId}><span><ArrowDownToLine width={19}/></span>{tr("Download report","रिपोर्ट डाउनलोड करें")}</h2>
      <div className="mlm-export-filters">
        <label>{tr("Company","कंपनी")}
          <span>
            <select aria-label={tr("Company","कंपनी")} value={group.key} disabled={!!busy} onChange={e=>{
              setSelected(e.target.value);reset();
            }}>
              {choices.map(g=><option key={g.key} value={g.key}>{g===report.all?tr("All Company","सभी कंपनियाँ"):
                g===report.unknown?tr("Company not recorded","कंपनी दर्ज नहीं है"):g.name}</option>)}
            </select>
            <ChevronDown width={15}/>
          </span>
        </label>
        <label>{tr("User list","यूज़र सूची")}
          <span>
            <select aria-label={tr("User list","यूज़र सूची")} value={metric} disabled={!!busy}
              onChange={e=>{setMetric(e.target.value);reset()}}>
              <option value="">{tr("Summary only","सिर्फ सारांश")}</option>
              {detailOptions.map(k=><option value={k} key={k}>{tr(...metricLabels[k])}</option>)}
            </select>
            <ChevronDown width={15}/>
          </span>
        </label>
      </div>
      <button type="button" onClick={onClose} aria-label={busy?tr("Cancel download and close","डाउनलोड रोकें और बंद करें"):tr("Close report","रिपोर्ट बंद करें")}><Xmark width={18}/></button>
    </div>
    {metric && <div className="mlm-export-info" aria-live="polite">
      <strong>{model.label} · {num(model.people.length)} {tr("users","यूज़र")}</strong>
      {query && <button type="button" disabled={!!busy} onClick={()=>{setQuery("");reset()}}>
        <span>{tr("Search","खोज")} · {query}</span><Xmark width={13}/>
      </button>}
      <span>{tr("All matching pages included","सभी मैचिंग पेज शामिल हैं")}</span>
    </div>}
    <div ref={view} className="mlm-export-sheet" tabIndex={0}>
      <button type="button" className={zoom?"mlm-export-zoom":""} aria-pressed={zoom}
        aria-label={tr("Zoom report","रिपोर्ट ज़ूम करें")} onClick={()=>setZoom(!zoom)}>
        <canvas ref={sheet} aria-hidden="true"/>
      </button>
      <table className="mlm-export-sr">
        <caption>{model.title}</caption>
        <thead><tr>{model.headers.map(s=><th scope="col" key={s}>{s}</th>)}</tr></thead>
        <tbody>{[model.summary,...model.rows.slice(current*PAGE_ROWS,(current+1)*PAGE_ROWS)].map((r,i)=>
          <tr key={i}><th scope="row">{r[0]}</th>{r.slice(1).map((v,j)=>
            <td key={columns[j]}>{v.count} <small>({v.share})</small></td>)}</tr>)}</tbody>
      </table>
      {metric && <table className="mlm-export-people">
        <caption>{model.label} · {num(model.people.length)}</caption>
        <thead><tr>{model.peopleHeaders.map(s=><th scope="col" key={s}>{s}</th>)}</tr></thead>
        <tbody>{personRows.map(row=><tr key={row.cells[0]}>{row.cells.map((cell,i)=>
          <td key={i}>{cell}</td>)}</tr>)}</tbody>
      </table>}
    </div>
    <div className="mlm-export-actions">
      <div aria-live="polite">
        <span>{busy ? tr("Preparing… ","तैयार हो रहा है… ")+completed+" / "+(zip||busy==="pdf"?pages:1)
          : metric ? tr("Preview","प्रीव्यू") : (model.all ? num(model.count)+tr(" companies"," कंपनियाँ") : model.title)+" · "+num(group.total)+tr(" users"," यूज़र")}
          {!zoom && !busy && <span className="mlm-export-hint">{tr(" · Tap to zoom"," · ज़ूम के लिए टैप करें")}</span>}</span>
        {pages>1 && !busy && <div className="mlm-export-pages">
          <button type="button" disabled={!current} onClick={()=>setPage(current-1)}
            aria-label={tr("Previous page","पिछला पेज")}><ChevronLeft width={16}/></button>
          {current+1} / {pages}
          <button type="button" disabled={current+1===pages} onClick={()=>setPage(current+1)}
            aria-label={tr("Next page","अगला पेज")}><ChevronRight width={16}/></button>
        </div>}
      </div>
      <div>
        <button type="button" disabled={!!busy} onClick={()=>download("png")}><Picture width={17}/>
          {zip?tr("Save PNGs (ZIP)","PNG (ZIP) सेव करें"):tr("Save PNG","PNG सेव करें")}</button>
        <button type="button" disabled={!!busy} onClick={()=>download("pdf")}><ArrowDownToLine width={17}/>
          {tr("Download PDF","PDF डाउनलोड करें")}</button>
      </div>
    </div>
    {error && <div role="alert">{tr("Could not generate this file. Try a smaller group or retry.","फ़ाइल नहीं बन सकी। छोटा समूह चुनें या फिर से कोशिश करें।")}</div>}
  </dialog>;
}
