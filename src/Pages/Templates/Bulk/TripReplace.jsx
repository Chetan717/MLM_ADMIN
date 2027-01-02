import { useEffect, useRef, useState } from 'react';
import { previewTrips, replaceTrips } from './tripReplace.js';
import './rankReplace.css';

function Sample({ entry, label }) {
  const [url,setUrl] = useState('');
  useEffect(() => {
    let alive = true, object;
    setUrl('');
    entry.blob().then(blob => {
      if (alive) {
        object = URL.createObjectURL(blob);
        setUrl(object);
      }
    }).catch(() => {});
    return () => { alive = false; if (object) URL.revokeObjectURL(object); };
  },[entry]);
  return <span className="rr-img">{url && <img src={url} alt={label} />}</span>;
}

function Panel({ api, scope, companyName, onSaved, dismiss }) {
  const dialog = useRef(null), task = useRef(null), scan = useRef(0);
  const [preview,setPreview] = useState(null);
  const [slots,setSlots] = useState(new Set());
  const [clearOnly,setClearOnly] = useState(false);
  const [theme,setTheme] = useState(0);
  const [fileName,setFileName] = useState('');
  const [progress,setProgress] = useState(null);
  const [reading,setReading] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [completed,setCompleted] = useState(new Set());
  const [confirmed,setConfirmed] = useState(false);
  const uploading = !!progress;
  const busy = reading || uploading;
  const allPlans = preview?.plans || [];
  const plans = allPlans.filter(p => p.clear === clearOnly);
  const ready = plans.filter(p => !p.issue && !completed.has(p.slot));
  const chosen = ready.filter(p => slots.has(p.slot));
  const selected = chosen.length;
  const blocked = plans.filter(p => p.issue).length;
  const optional = !clearOnly && ready.some(p => p.slot > 20);
  const otherTrips = allPlans.filter(p => p.clear && !completed.has(p.slot)).length;

  function changeMode(clear) {
    setClearOnly(clear);
    setSlots(new Set());
    setConfirmed(false);
    setError('');
    setNotice('');
  }

  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => {
      scan.current++;
      task.current?.abort();
      el.close();
    };
  },[]);
  useEffect(() => {
    if (!uploading) return;
    const leave = e => { e.preventDefault(); e.returnValue = ''; };
    const prevent = e => e.preventDefault();
    window.addEventListener('beforeunload',leave);
    window.addEventListener('admin:route-request',prevent);
    return () => {
      window.removeEventListener('beforeunload',leave);
      window.removeEventListener('admin:route-request',prevent);
    };
  },[uploading]);

  async function openPack(file) {
    if (!file || task.current) return;
    const token = ++scan.current;
    setFileName(file.name);
    setConfirmed(false);
    setPreview(null);
    setNotice('');
    setError('');
    setClearOnly(false);
    setReading(true);
    setCompleted(new Set());
    try {
      const result = await previewTrips(file,scope,companyName,api);
      if (token !== scan.current) return;
      setSlots(new Set(result.plans.filter(p => !p.issue && !p.clear && p.slot <= 20).map(p => p.slot)));
      setPreview(result);
    } catch(e) {
      if (token === scan.current) setError(e.message);
    } finally {
      if (token === scan.current) setReading(false);
    }
  }

  async function run() {
    if (task.current || !preview || !selected || !confirmed) return;
    const controller = new AbortController();
    task.current = controller;
    setError('');
    setNotice('');
    setConfirmed(false);
    setProgress({name:'Checking saved kits…',current:0,total:selected});
    let updated = 0;
    try {
      await replaceTrips({api,preview,slots,clearOnly,signal:controller.signal,
        progress:setProgress,
        saved:p => {
          updated++;
          setCompleted(previous => new Set(previous).add(p.slot));
          if (updated === 1) onSaved();
        }
      });
    } catch(e) { setError(e.message || 'Could not finish this batch.'); }
    finally {
      if (updated) setNotice('Saved this run · ' + updated + (updated === 1 ? ' kit' : ' kits') + (clearOnly ? ' cleared' : ' updated'));
      task.current = null;
      setProgress(null);
    }
  }

  return <dialog className="rr-dialog" aria-labelledby="trip-replace-title" ref={dialog}
      onCancel={e => { e.preventDefault(); if (!busy) dismiss(); }}>
    <div className="rr-content">
      <div className="rr-line">
        <div>
          <h2 id="trip-replace-title">Replace Trips</h2>
          <strong>{companyName}</strong> · {scope.SelectType.replaceAll('_',' ')}
          <small className="rr-id">Company ID · {scope.Company}</small>
        </div>
        <button type="button" className="bu-btn" onClick={dismiss} disabled={busy}>Close</button>
      </div>
      <p>Use the company’s original trip ZIP after matching rank names. Badge and detail apply to both sides of
        all ten designs, including matching videos. Admin converts the PNGs to WebP for upload. Published kits change when saved. No kits are created.</p>
      <label className="rr-picker">
        <span>Choose ZIP</span>
        <b>{fileName || 'Select one company pack'}</b>
        <input type="file" className="rr-file" aria-label="Company trip ZIP" accept=".zip" disabled={busy}
          onChange={e => { const file = e.target.files[0]; e.target.value = ''; openPack(file); }} />
      </label>
      {reading && <p role="status">Checking the ZIP and matching template IDs…</p>}
      {preview && <>
        <div className="rr-line">
          <b>{plans.length} ranks · {plans.filter(p => completed.has(p.slot)).length} saved · {blocked} blocked</b>
          {!clearOnly && <label>Preview theme <select value={theme} onChange={e => setTheme(Number(e.target.value))}>
            {Array.from({length:10},(_,i) => <option key={i} value={i}>{String(i+1).padStart(3,'0')}</option>)}
          </select></label>}
        </div>
        {optional && <small>Kits above 20 are optional and start unchecked. Select existing extra kits individually or select all.</small>}
        {clearOnly && <strong className="rr-error">Removal mode. Only select ranks whose old trip must be cleared.
          A rank missing from this ZIP may still qualify for a trip. Verify each rank before removal.</strong>}
        <div className="rr-scroll">
          <table>
            <thead><tr>
              <th>{!clearOnly && <input type="checkbox" aria-label="Select all eligible existing kits"
                checked={ready.length>0 && selected===ready.length} disabled={busy || !ready.length}
                onChange={e => {setConfirmed(false); setSlots(new Set(e.target.checked ? ready.map(p=>p.slot) : []));}} />}</th>
              <th>Original kit</th><th>Rank and trip</th><th>{clearOnly ? 'Current trip' : 'Badge and detail'}</th><th>Status</th>
            </tr></thead>
            <tbody>{plans.map(p => <tr key={p.slot}>
              <td><input type="checkbox" aria-label={'Select ' + p.name}
                checked={!p.issue && !completed.has(p.slot) && slots.has(p.slot)}
                disabled={busy || !!p.issue || completed.has(p.slot)}
                onChange={e => {
                  setConfirmed(false);
                  const next = new Set(slots);
                  if (e.target.checked) next.add(p.slot); else next.delete(p.slot);
                  setSlots(next);
                }} /></td>
              <td>{String(p.slot).padStart(2,'0')} · {p.kit.replace(/^RANK KIT /,'')}
                {p.source?.Subtype && p.source.Subtype !== p.kit && <small className="rr-id">{p.source.Subtype}</small>}
              </td>
              <td><b>{p.name}</b><small className="rr-id">{p.trip || 'Outside this ZIP'}</small></td>
              <td>{p.clear ? <span>{completed.has(p.slot) ? 0 : p.previous} rows</span> : <>
                <Sample entry={p.pairs[theme][0].entry} label={p.trip + ' badge'} />
                <Sample entry={p.pairs[theme][1].entry} label={p.trip + ' detail'} />
              </>}</td>
              <td className={p.issue ? 'rr-error' : completed.has(p.slot) ? 'rr-ok' : ''}>
                {p.issue || (completed.has(p.slot) ? (p.clear ? 'Cleared' : 'Updated') :
                  !slots.has(p.slot) ? 'Skipped' : p.clear ? 'Clear both' : p.previous ? 'Replace' : 'Add trip')}
                {p.indices && <small className="rr-id">{p.indices.size} matching rows</small>}
              </td>
            </tr>)}</tbody>
          </table>
        </div>
        {clearOnly ? <button type="button" disabled={busy} className="bu-link" onClick={() => changeMode(false)}>
          Back to trip replacement
        </button> : <div className="rr-line">
          <small>All other ranks keep their existing trips.</small>
          {!!otherTrips && <button type="button" disabled={busy} className="bu-link" onClick={() => changeMode(true)}>
            Review old trips outside this ZIP ({otherTrips})
          </button>}
        </div>}
      </>}
      {notice && <div role="status" className="rr-ok">{notice}</div>}
      {error && <div role="alert" className="rr-error">{error}</div>}
      {progress ? <div className="rr-line">
        <div role="status">{progress.name} · {progress.current} / {progress.total} kits
          <progress max={progress.total} value={progress.current} /></div>
        <button className="bu-btn" type="button" onClick={() => task.current?.abort()}>Pause</button>
      </div> : !!selected && (confirmed ? <div className="rr-line rr-confirm">
        <strong>{companyName} · {clearOnly ? 'Remove both trip layers from' : 'Apply trip layers to'} {selected} {selected === 1 ? 'kit' : 'kits'}?
          <small className="rr-id">{chosen.map(p => p.slot + ' ' + p.name + (p.trip ? ' · ' + p.trip : '')).join(', ')}</small>
        </strong>
        <button type="button" className="bu-link" onClick={() => setConfirmed(false)}>Cancel</button>
        <button type="button" className="bu-btn bu-primary" onClick={run}>{clearOnly ? 'Confirm removal' : 'Confirm & save'}</button>
      </div> : <div className="rr-line">
        <small>Each kit saves separately. Pausing keeps saved changes.</small>
        <button type="button" className="bu-btn bu-primary" onClick={() => setConfirmed(true)}>Review {selected} selected</button>
      </div>)}
    </div>
  </dialog>;
}

export default function TripReplace(props) {
  const [open,setOpen] = useState(false);
  return <>
    <button type="button" className="bu-btn bu-primary" disabled={props.disabled || !props.companyName}
      onClick={() => setOpen(true)}>Replace Trips</button>
    {open && <Panel {...props} dismiss={() => setOpen(false)} />}
  </>;
}

