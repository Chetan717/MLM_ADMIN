import { useEffect, useRef, useState } from 'react';
import { previewRankTrips, saveRankTrips } from './rankTripReplace.js';
import './rankReplace.css';
import './rankTripReplace.css';

function Artwork({entry, label}) {
  const zoom = useRef(null);
  const [url,setUrl] = useState('');
  useEffect(() => {
    let current = true, local;
    setUrl('');
    entry.blob().then(blob => {
      if (current) {
        local = URL.createObjectURL(blob);
        setUrl(local);
      }
    }).catch(() => {});
    return () => { current = false; if (local) URL.revokeObjectURL(local); };
  }, [entry]);
  return <span className="rt-art">{url && <>
    <button type="button" aria-label={'Enlarge ' + label} onClick={()=>zoom.current.showModal()}>
      <img alt={label} src={url} />
    </button>
    <dialog className="rt-zoom" aria-label={label} ref={zoom} onCancel={e=>e.stopPropagation()}>
      <div className="rr-line">
        <b>{label}</b>
        <button type="button" className="bu-btn" onClick={()=>zoom.current.close()}>Done</button>
      </div>
      <img alt={label} src={url} />
    </dialog>
  </>}</span>;
}

function ZipPicker({label,file,onChange,disabled}) {
  return <label className="rr-picker">
    <span>{label}</span>
    <b>{file?.name || 'Choose file'}</b>
    <input className="rr-file" type="file" accept=".zip" aria-label={label} disabled={disabled}
      onChange={event => {
        const picked = event.target.files?.[0];
        event.target.value = '';
        if (picked) onChange(picked);
      }} />
  </label>;
}

function KitRow({plan:p,checked,toggle,disabled,done}) {
  const [theme,setTheme] = useState(0);
  const {files} = p.designs[theme];
  return <li className="rt-row">
    <div className="rt-kit">
      <input type="checkbox" aria-label={'Select ' + p.name} checked={checked}
        disabled={disabled || !!p.issue || done} onChange={toggle} />
      <div>
        <b>{p.name}</b>
        {p.name !== p.kit && <small>{p.kit}</small>}
        {p.designs.length > 1 ? <select value={theme} aria-label={'Preview design for ' + p.name}
          onChange={e=>setTheme(Number(e.target.value))}>
          {p.designs.map((d,i)=><option key={d.design} value={i}>{d.design}</option>)}
        </select> : <small>{p.designs[0].design}</small>}
      </div>
    </div>
    <div className="rt-assets">
      <Artwork entry={files.rankname} label={p.name + ' rank name'} />
      {files.tripbadge && <Artwork entry={files.tripbadge} label={p.name + ' trip badge'} />}
      {files.tripdetail && <Artwork entry={files.tripdetail} label={p.name + ' trip detail'} />}
    </div>
    <div className="rt-result">
      {p.issue ? <span className="rr-error">{p.issue}</span> : <>
        {done && <b className="rr-ok">Saved · </b>}
        {p.draft && <b>Unpublished draft · </b>}
        <b>{p.trip || (p.badges ? p.badges + ' with badge' : 'Rank name only')}</b>
        <small>{p.designs.length} {p.designs.length === 1 ? 'design' : 'designs'} · Left + Right</small>
        {!p.badges ? <small>{p.draft ? 'No trip assigned' : 'Existing trip unchanged'}</small> :
          p.details !== p.badges && <small>Missing trip details stay unchanged</small>}
      </>}
    </div>
  </li>;
}

function Panel({api,scope,companyName,onSaved,dismiss}) {
  const dialog = useRef(null), task = useRef(null), all = useRef(null);
  const [mode,setMode] = useState('single');
  const [includeDrafts,setIncludeDrafts] = useState(false);
  const [files,setFiles] = useState({});
  const [preview,setPreview] = useState(null);
  const [slots,setSlots] = useState(new Set());
  const [reading,setReading] = useState(false);
  const [progress,setProgress] = useState(null);
  const [error,setError] = useState('');
  const [review,setReview] = useState(false);
  const bottom = useRef(null);
  useEffect(() => {
    if (review || error) bottom.current?.scrollIntoView({block:'nearest'});
  }, [review,error]);
  const [completed,setCompleted] = useState(new Set());
  const savedCount = completed.size;
  const plans = preview?.plans || [];
  const eligible = plans.filter(p=>!completed.has(p.slot) && !p.issue);
  const drafts = eligible.filter(p=>p.draft);
  const ready = eligible.filter(p=>!p.draft || includeDrafts);
  const selected = ready.filter(p=>slots.has(p.slot));
  const badges = selected.filter(p=>p.badges).length;
  const busy = reading || !!progress;
  const canPreview = mode === 'two' ? files.rank && files.trip : files.combined;
  const format = scope.SelectType.replaceAll('_',' ');

  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => { task.current?.abort(); el.close(); };
  },[]);
  useEffect(() => {
    if (all.current) all.current.indeterminate = !!selected.length && selected.length < ready.length;
  }, [selected.length,ready.length,preview]);
  const uploading = !!progress;
  useEffect(() => {
    if (!uploading) return;
    const leave = event => { event.preventDefault(); event.returnValue=''; };
    const prevent = event => event.preventDefault();
    window.addEventListener('beforeunload', leave);
    window.addEventListener('admin:route-request', prevent);
    return () => {
      window.removeEventListener('beforeunload', leave);
      window.removeEventListener('admin:route-request', prevent);
    };
  },[uploading]);

  function reset(next) {
    setIncludeDrafts(false);
    setFiles(next);
    setError('');
    setReview(false);
    setPreview(null);
    setCompleted(new Set());
    setSlots(new Set());
  }
  async function inspect() {
    if (busy || !canPreview) return;
    reset(files);
    setReading(true);
    try {
      const data = await previewRankTrips({...files,mode},scope,companyName,api);
      setPreview(data);
      setSlots(new Set(data.plans.filter(p=>!p.issue && !p.draft).map(p=>p.slot)));
    } catch (e) { setError(e.message || 'Could not read the ZIP.'); }
    finally { setReading(false); }
  }
  async function save() {
    if (task.current || !preview || !selected.length || !review) return;
    const controller = new AbortController();
    task.current = controller;
    setReview(false);
    setError('');
    setProgress({name:'Checking templates…',current:0,total:selected.length});
    let first = true;
    try {
      await saveRankTrips({preview,api,slots,includeDrafts,signal:controller.signal,progress:setProgress,
        saved:p => {
          setCompleted(old=>new Set(old).add(p.slot));
          if (first) { first=false; onSaved(); }
        }
      });
    } catch(e) { setError(e.message || 'Could not save the selected kits.'); }
    finally { task.current=null; setProgress(null); }
  }
  const picker = (name,label) => <ZipPicker label={label} file={files[name]} disabled={busy}
    onChange={file=>reset({...files,[name]:file})} />;

  return <dialog className="rr-dialog rt-dialog" aria-labelledby="rt-title" ref={dialog}
    onCancel={e=>{e.preventDefault(); if (!busy) dismiss();}}>
    <div className="rr-content">
      <div className="rr-line">
        <div>
          <h2 id="rt-title">Rank Name + Trip Badge</h2>
          <strong>{companyName}</strong> · {format}
          <small className="rr-id">Company ID · {scope.Company}</small>
        </div>
        <button type="button" className="bu-btn" disabled={busy} onClick={dismiss}>Close</button>
      </div>
      <div className="rt-modes" role="group" aria-label="ZIP format">
        {[['two','Two original ZIPs'],['single','Combined ZIP'],['custom','Custom ZIP']].map(([id,text])=>
          <button key={id} type="button" aria-pressed={mode===id} disabled={busy} onClick={()=>{
            if (id !== mode) { setMode(id); reset({}); }
          }}>{text}</button>)}
      </div>
      {mode === 'custom' ? <div className="rt-help">
        <p>Use one company folder. Include RankName for every design, TripBadge where needed and optionally TripDetail. PNG or WebP. Check the artwork yourself before saving.</p>
        <code>{companyName}/RANK KIT PLATINUM/PLATINUM-001/TripBadge.png</code>
      </div> : <p>{mode==='two' ? 'Choose this company’s original Rank Name and Trips files.' :
        'Choose the company ZIP from the 34-company pack. Rank-only ZIPs also work here for companies without a trip pack.'} Keep the ZIPs unopened. Missing trip layers stay unchanged.</p>}
      <div className="rt-files">
        {mode==='two' ? <>{picker('rank','Rank Name ZIP')}{picker('trip','Trip Badge ZIP')}</> :
          picker('combined',mode==='custom' ? 'Custom ZIP' : 'Combined ZIP')}
        <button type="button" className={'bu-btn' + (preview ? '' : ' bu-primary')}
          disabled={busy || !canPreview} onClick={inspect}>{reading ? 'Checking…' : preview ? 'Refresh preview' : 'Preview matches'}</button>
      </div>
      {preview && <>
        {!!drafts.length && <label className="rr-check">
          <input type="checkbox" disabled={busy} checked={includeDrafts} onChange={e=>{
            const enabled=e.target.checked;
            const next=new Set(slots);
            for (const p of drafts) {
              if (enabled) next.add(p.slot);
              else next.delete(p.slot);
            }
            setReview(false);setIncludeDrafts(enabled);setSlots(next);
          }} />
          <span>Create {drafts.length} unpublished {drafts.length===1?'draft':'drafts'} from kit 20.
            Check the copied showcase, backgrounds and badges before publishing.</span>
        </label>}
        <div className="rr-line">
          <label className="rr-check">
            <input type="checkbox" ref={all} aria-label="Select all ranks" disabled={busy || !ready.length}
              checked={!!ready.length && selected.length===ready.length} onChange={e=>{
                setReview(false); setSlots(new Set(e.target.checked ? ready.map(p=>p.slot) : []));
              }} />
            <b>{selected.length} selected · {badges} with trip</b>
          </label>
          {ready.some(p=>p.badges) && ready.some(p=>!p.badges) &&
            <button type="button" className="bu-link" disabled={busy} onClick={()=>{
              setReview(false);
              setSlots(new Set(ready.filter(p=>p.badges).map(p=>p.slot)));
            }}>Select only ranks with trips</button>}
          <span>{plans.length} kits · {plans.filter(p=>p.issue).length} blocked</span>
        </div>
        <ul className="rt-list">
          {plans.map(p=><KitRow key={p.slot} plan={p} done={completed.has(p.slot)} checked={!completed.has(p.slot) && slots.has(p.slot)} disabled={busy || (p.draft && !includeDrafts)}
            toggle={()=>{
              const next = new Set(slots);
              if (next.has(p.slot)) next.delete(p.slot); else next.add(p.slot);
              setSlots(next); setReview(false);
            }} />)}
        </ul>
        <small>Click artwork to enlarge. Saving updates all matched designs in each selected kit, including Left, Right and video.</small>
      </>}
      {savedCount>0 && <div className="rr-ok" role="status">{savedCount} of {plans.length} kits saved for {companyName}.</div>}
      {!!error && <div className="rr-error" role="alert">{error}</div>}
      {progress ? <div className="rr-line">
        <div role="status">{progress.name} · {progress.current} / {progress.total} kits
          {progress.count ? ' · ' + progress.files + ' / ' + progress.count + ' files' : ''}
          <progress max={progress.total} value={progress.current} /></div>
        <button type="button" className="bu-btn" onClick={()=>task.current?.abort()}>Pause</button>
      </div> : !!selected.length && (review ?
        <div className="rr-confirm">
          <strong>{companyName} · {format} · {selected.length} kits</strong>
          {selected.some(p=>p.draft) && <small>{selected.filter(p=>p.draft).length} new drafts will stay hidden.</small>}
          <p>{selected.map(p=>p.name + (p.trip ? ' (' + p.trip + ')' : '')).join(', ')}</p>
          <div className="rr-line">
            <small>Published designs can change immediately. Each kit saves separately.</small>
            <button type="button" className="bu-link" onClick={()=>setReview(false)}>Cancel</button>
            <button type="button" className="bu-btn bu-primary" onClick={save}>Confirm &amp; save</button>
          </div>
        </div> :
        <div className="rr-line">
          <small>Only the selected kits will change. Existing backgrounds and footers stay in place.</small>
          <button type="button" className="bu-btn bu-primary" onClick={()=>setReview(true)}>Review {selected.length} selected</button>
        </div>)}
      <span ref={bottom} aria-hidden="true" />
    </div>
  </dialog>;
}

export default function RankTripReplace(props) {
  const [open,setOpen] = useState(false);
  return <>
    <button type="button" className="bu-btn bu-primary" disabled={props.disabled || !props.companyName}
      onClick={()=>setOpen(true)}>Rank Name + Trip Badge</button>
    {open && <Panel {...props} dismiss={()=>setOpen(false)} />}
  </>;
}
