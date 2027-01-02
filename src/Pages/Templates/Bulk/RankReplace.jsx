import { useEffect, useRef, useState } from 'react';
import { previewRanks, replaceRanks } from './rankReplace.js';
import './rankReplace.css';

function Sample({ entry }) {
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
  return <span className="rr-img">{url && <img src={url} alt="" />}</span>;
}

function Panel({ api, scope, companyName, onSaved, dismiss }) {
  const dialog = useRef(null), task = useRef(null), scan = useRef(0);
  const [preview,setPreview] = useState(null);
  const [slots,setSlots] = useState(new Set());
  const [extras,setExtras] = useState(false);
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
  const plans = preview?.plans || [];
  const ready = plans.filter(p => !p.issue && !completed.has(p.slot));
  const existing = ready.filter(p => !p.draft);
  const drafts = ready.filter(p => p.draft);
  const chosen = existing.filter(p => slots.has(p.slot)).length;
  const selected = chosen + (extras ? drafts.length : 0);
  const blocked = plans.filter(p => p.issue).length;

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
    setExtras(false);
    setReading(true);
    setCompleted(new Set());
    try {
      const result = await previewRanks(file,scope,companyName,api);
      if (token !== scan.current) return;
      setSlots(new Set(result.plans.filter(p => !p.issue && !p.draft).map(p => p.slot)));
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
    setProgress({name:'Checking saved kits…',current:0,total:selected*10});
    let updated = 0, added = 0;
    try {
      await replaceRanks({api,preview,slots,includeDrafts:extras,signal:controller.signal,
        progress:setProgress,
        saved:p => {
          if (p.draft) added++;
          else updated++;
          setCompleted(previous => new Set(previous).add(p.slot));
          if (updated + added === 1) onSaved();
        }
      });
    } catch(e) { setError(e.message || 'Could not finish this batch.'); }
    finally {
      if (updated + added) setNotice('Saved this run · ' + updated + ' kits updated · ' + added + ' drafts created');
      task.current = null;
      setProgress(null);
    }
  }

  return <dialog className="rr-dialog" aria-labelledby="rr-title" ref={dialog}
      onCancel={e => { e.preventDefault(); if (!busy) dismiss(); }}>
    <div className="rr-content">
      <div className="rr-line">
        <div>
          <h2 id="rr-title">Replace Rank Names</h2>
          <strong>{companyName}</strong> · {scope.SelectType.replaceAll('_',' ')}
          <small className="rr-id">Company ID · {scope.Company}</small>
        </div>
        <button type="button" className="bu-btn" onClick={dismiss} disabled={busy}>Close</button>
      </div>
      <p>Choose one company ZIP. Each RankName.webp updates both sides, including matching video rows. Published kits change when saved.</p>
      <label className="rr-picker">
        <span>Choose ZIP</span>
        <b>{fileName || 'Select one company pack'}</b>
        <input type="file" className="rr-file" aria-label="Company rank ZIP" accept=".zip" disabled={busy}
          onChange={e => { const file = e.target.files[0]; e.target.value = ''; openPack(file); }} />
      </label>
      {reading && <p role="status">Checking the ZIP and matching template IDs…</p>}
      {preview && <>
        <div className="rr-line">
          <b>{plans.length} ranks · {completed.size} saved · {blocked} skipped</b>
          <label>Preview theme <select value={theme} onChange={e => setTheme(Number(e.target.value))}>
            {Array.from({length:10},(_,i) => <option key={i} value={i}>{String(i+1).padStart(3,'0')}</option>)}
          </select></label>
        </div>
        <div className="rr-scroll">
          <table>
            <thead><tr>
              <th><input type="checkbox" aria-label="Select all eligible existing kits"
                checked={existing.length>0 && chosen===existing.length} disabled={busy || !existing.length}
                onChange={e => {setConfirmed(false); setSlots(new Set(e.target.checked ? existing.map(p=>p.slot) : []));}} /></th>
              <th>Original kit</th><th>New rank</th><th>Preview</th><th>Status</th>
            </tr></thead>
            <tbody>{plans.map(p => <tr key={p.slot}>
              <td><input type="checkbox" aria-label={'Select ' + p.name}
                checked={!p.issue && !completed.has(p.slot) && (p.draft ? extras : slots.has(p.slot))}
                disabled={busy || !!p.issue || p.draft || completed.has(p.slot)}
                onChange={e => {
                  setConfirmed(false);
                  const next = new Set(slots);
                  if (e.target.checked) next.add(p.slot); else next.delete(p.slot);
                  setSlots(next);
                }} /></td>
              <td>{String(p.slot).padStart(2,'0')} · {p.draft ? 'Copy kit 20' : p.kit.replace(/^RANK KIT /,'')}
                {p.source?.Subtype && !p.draft && p.source.Subtype !== p.kit && <small className="rr-id">{p.source.Subtype}</small>}
              </td>
              <td><b>{p.name}</b></td><td><Sample entry={p.entries[theme]} /></td>
              <td className={p.issue ? 'rr-error' : completed.has(p.slot) ? 'rr-ok' : ''}>
                {p.issue || (completed.has(p.slot) ? (p.draft ? 'Draft saved' : 'Updated') :
                  p.draft ? (extras ? 'New draft' : 'Optional') : slots.has(p.slot) ? 'Ready' : 'Skipped')}
              </td>
            </tr>)}</tbody>
          </table>
        </div>
        {!!drafts.length && <label className="rr-check">
          <input type="checkbox" disabled={busy} checked={extras}
            onChange={e => {setConfirmed(false); setExtras(e.target.checked);}} />
          <span>Create {drafts.length} unpublished draft{drafts.length === 1 ? '' : 's'} from kit 20.
            Review the copied showcase, backgrounds and badges before publishing.</span>
        </label>}
      </>}
      {notice && <div role="status" className="rr-ok">{notice}</div>}
      {error && <div role="alert" className="rr-error">{error}</div>}
      {progress ? <div className="rr-line">
        <div role="status">{progress.name} · {progress.current} / {progress.total} themes
          <progress max={progress.total} value={progress.current} /></div>
        <button className="bu-btn" type="button" onClick={() => task.current?.abort()}>Pause</button>
      </div> : !!selected && (confirmed ? <div className="rr-line rr-confirm">
        <strong>{companyName} · Update {chosen} kits and create {extras ? drafts.length : 0} drafts?</strong>
        <button type="button" className="bu-link" onClick={() => setConfirmed(false)}>Cancel</button>
        <button type="button" className="bu-btn bu-primary" onClick={run}>Confirm &amp; save</button>
      </div> : <div className="rr-line">
        <small>Each kit saves separately. Pausing keeps saved changes.</small>
        <button type="button" className="bu-btn bu-primary" onClick={() => setConfirmed(true)}>Review {selected} selected</button>
      </div>)}
    </div>
  </dialog>;
}

export default function RankReplace(props) {
  const [open,setOpen] = useState(false);
  return <>
    <button type="button" className="bu-btn bu-primary" disabled={props.disabled || !props.companyName}
      onClick={() => setOpen(true)}>Replace Rank Names</button>
    {open && <Panel {...props} dismiss={() => setOpen(false)} />}
  </>;
}

