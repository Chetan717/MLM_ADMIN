import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ChevronDown, ChevronLeft, ChevronRight, Picture, Xmark } from "@gravity-ui/icons";
import "./CompanyReportExport.css";

const PAGE_ROWS = 20;
const WIDTH = 1080;
const columns = ["total", "created", "pending", "downloaded", "never"];
const num = (n) => n.toLocaleString("en-IN");
const cells = (group, label) => [label, ...columns.map((key) => num(group[key]))];
const sheetHeight = (length) => 371 + length * 44;

function makeReport(report, group, hindi, now) {
  const all = group === report.all;
  const tr = (en, hi) => hindi ? hi : en;
  const title = all ? tr("All Company", "सभी कंपनियाँ") :
    group === report.unknown ? tr("Company not recorded", "कंपनी दर्ज नहीं है") : group.name;
  const rows = all ? report.companies.map((g) => cells(g, g.name)) : [];
  if (all && report.unknown.total) {
    rows.push(cells(report.unknown, tr("Company not recorded", "कंपनी दर्ज नहीं है")));
  }
  const date = now.toLocaleDateString("en-GB", {day:"numeric", month:"short", year:"numeric", timeZone:"Asia/Kolkata"});
  const time = now.toLocaleTimeString("en-US", {hour:"numeric", minute:"2-digit", timeZone:"Asia/Kolkata"});
  const file = String(all ? "All Company" : group.name || "Company").replace(/[^\p{L}\p{M}\p{N}]+/gu,"-").slice(0,75);
  return {
    all, title, group, rows, tr, stamp: date + "   /   " + time + " IST",
    headers: hindi ? ["कंपनी का नाम","कुल यूज़र","प्रोफाइल बनी","प्रोफाइल नहीं बनी","डाउनलोड किया","कभी डाउनलोड नहीं किया"]
      : ["Company Name","Total Users","Profile Created","No Profile","Downloaded","Never Downloaded"],
    summary: cells(group, all ? tr("Total", "कुल") : title),
    count: report.companies.length,
    missing: report.unknown.total,
    pages: Math.max(1, Math.ceil(rows.length / PAGE_ROWS)),
    file: "MLMLIVE-" + (file || "Company") + "-Report",
  };
}

// Preview, image download and PDF share the same six-column layout.
// This model is independent of search, screen pagination and user-list filters.
function paint(canvas, model, page, scale = 2) {
  const { title, group, count, missing, rows, tr, all, summary, headers, pages } = model;
  const start = page == null ? 0 : page * PAGE_ROWS;
  const visible = page == null ? rows : rows.slice(start,start + PAGE_ROWS);
  const height = all ? sheetHeight(visible.length) : 423;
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
  summary.forEach((v,i)=>ink(v,xpos[i],259,i?25:22,colors[i],true,i?"center":"left",i?113:202));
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
      for(let i=1;i<6;i++) ink(row[i],xpos[i],y+28,16,i===2||i===3?deep:colors[i],i!==2&&i!==3,"center",113);
      box(left,y+44,right-left,1,"#e2e6f0");
    });
    ink(num(count)+tr(" companies"," कंपनियाँ"),right,height-32,14,"#5734c7",true,"right");
  } else {
    const bar=(x,caption,value,color,bg)=>{
      const ratio=group.total ? value/group.total : 0;
      ink(caption,x,324,15,deep,true);
      ink((100*ratio).toFixed(1)+"%",x+480,324,16,color,true,"right");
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
  ink(tr("Each user counts once. Downloads reflect the last recorded banner download.",
    "हर यूज़र एक बार गिना गया है। डाउनलोड का आधार आखिरी दर्ज बैनर डाउनलोड है।"),
    left,height-(all||notes.length ? 43 : 21),13.5,muted,false,"left",830);
  if (notes.length) ink(notes.join("  "),left,height-21,13.5,muted,false,"left",830);
}

function encoded(canvas, type) {
  return new Promise((resolve,reject) => canvas.toBlob(
    (blob) => blob?.type === type ? resolve(blob) : reject(new Error("Image encoding failed")), type, .95
  ));
}

// Use browser-shaped text for Hindi and other company names. Each PDF page
// embeds one JPEG. Keep byte offsets exact and reuse a single canvas.
async function makePdf(canvas, model, signal) {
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
    paint(canvas, model, i);
    const image=await encoded(canvas,"image/jpeg");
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

export default function CompanyReportExport({report, initialGroup, hindi, onClose}) {
  const dialog=useRef(null), sheet=useRef(null), view=useRef(null), job=useRef(null);
  const titleId=useId();
  const [selected,setSelected]=useState(initialGroup?.key || report.all.key);
  const [page,setPage]=useState(0);
  const [zoom,setZoom]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const [now]=useState(()=>new Date());
  const choices=useMemo(()=>[report.all,...report.companies,...(report.unknown.total?[report.unknown]:[])],[report]);
  const group=choices.find(g=>g.key===selected) || report.all;
  const model=useMemo(()=>makeReport(report,group,hindi,now),[report,group,hindi,now]);
  const {tr, pages}=model;
  const current=Math.min(page,pages-1);
  const pngHeight=sheetHeight(model.rows.length);
  const pageOnly=pngHeight>8192;
  useEffect(()=>{
    const el=dialog.current;
    el.showModal();
    return ()=>{ job.current?.abort(); el.close(); };
  },[]);
  useEffect(()=>{
    paint(sheet.current,model,current,1.5);
    view.current.scrollTo(0,0);
  },[model,current]);

  async function download(format) {
    if (job.current) return;
    const task = new AbortController();
    job.current=task;
    setBusy(true);
    setError(false);
    const canvas=document.createElement("canvas");
    try {
      let file=model.file, blob;
      if (format==="pdf") blob=await makePdf(canvas,model,task.signal);
      else {
        // Respect mobile canvas memory limits. Extremely tall tables share
        // PDF pagination, with an explicit page number on individual PNGs.
        const scale=pageOnly ? 2 : Math.min(2,8192/pngHeight,Math.sqrt(12000000/(WIDTH*pngHeight)));
        paint(canvas,model,pageOnly ? current : null,scale);
        if (pageOnly) file+="-"+(current+1);
        blob=await encoded(canvas,"image/png");
      }
      if (blob && !task.signal.aborted) save(blob,file+"."+format);
    } catch {
      if (!task.signal.aborted) setError(true);
    } finally {
      canvas.width=canvas.height=0;
      job.current=null;
      if (!task.signal.aborted) setBusy(false);
    }
  }

  return <dialog ref={dialog} className="mlm-export" aria-labelledby={titleId}
    onCancel={e=>{e.preventDefault();onClose();}}
    onClick={e=>{
      if (e.target!==dialog.current) return;
      const rect=e.target.getBoundingClientRect();
      if (e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom) onClose();
    }}>
    <div className="mlm-export-head">
      <h2 id={titleId}><span><ArrowDownToLine width={19}/></span>{tr("Download report","रिपोर्ट डाउनलोड करें")}</h2>
      <label>{tr("Company","कंपनी")}
        <span>
          <select value={group.key} disabled={busy} onChange={e=>{
            setSelected(e.target.value); setPage(0); setZoom(false); setError(false);
          }}>
            {choices.map(g=><option key={g.key} value={g.key}>{g===report.all?tr("All Company","सभी कंपनियाँ"):
              g===report.unknown?tr("Company not recorded","कंपनी दर्ज नहीं है"):g.name}</option>)}
          </select>
          <ChevronDown width={15}/>
        </span>
      </label>
      <button type="button" onClick={onClose} aria-label={tr("Close report","रिपोर्ट बंद करें")}><Xmark width={18}/></button>
    </div>
    <div ref={view} className="mlm-export-sheet" tabIndex={0}>
      <button type="button" className={zoom?"mlm-export-zoom":""} aria-pressed={zoom}
        aria-label={tr("Zoom report","रिपोर्ट ज़ूम करें")} onClick={()=>setZoom(!zoom)}>
        <canvas ref={sheet} aria-hidden="true"/>
      </button>
      <table className="mlm-export-sr">
        <caption>{model.title}</caption>
        <thead><tr>{model.headers.map(s=><th scope="col" key={s}>{s}</th>)}</tr></thead>
        <tbody>{[model.summary,...model.rows.slice(current*PAGE_ROWS,(current+1)*PAGE_ROWS)].map((r,i)=>
          <tr key={i}>{r.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody>
      </table>
    </div>
    <div className="mlm-export-actions">
      <div aria-live="polite">
        <span>{model.all ? num(model.count)+tr(" companies"," कंपनियाँ") : model.title} · {num(group.total)} {tr("users","यूज़र")}
          {!zoom && <span className="mlm-export-hint">{tr(" · Tap to zoom"," · ज़ूम के लिए टैप करें")}</span>}</span>
        {pages>1 && <div className="mlm-export-pages">
          <button type="button" disabled={busy||!current} onClick={()=>setPage(current-1)}
            aria-label={tr("Previous page","पिछला पेज")}><ChevronLeft width={16}/></button>
          {current+1} / {pages}
          <button type="button" disabled={busy||current+1===pages} onClick={()=>setPage(current+1)}
            aria-label={tr("Next page","अगला पेज")}><ChevronRight width={16}/></button>
        </div>}
      </div>
      <div>
        <button type="button" disabled={busy} onClick={()=>download("png")}><Picture width={17}/>
          {pageOnly?tr("Page PNG","पेज का PNG"):tr("Save PNG","PNG सेव करें")}</button>
        <button type="button" disabled={busy} onClick={()=>download("pdf")}><ArrowDownToLine width={17}/>
          {busy?tr("Preparing…","तैयार हो रहा है…"):tr("Download PDF","PDF डाउनलोड करें")}</button>
      </div>
    </div>
    {error && <div role="alert">{tr("Could not generate this file. Please retry.","फ़ाइल नहीं बन सकी। फिर से कोशिश करें।")}</div>}
  </dialog>;
}
