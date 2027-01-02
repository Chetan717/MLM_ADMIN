import { useEffect, useMemo, useRef, useState } from 'react';
import { getSelectTypes } from '../Constant.js';
import { createSession } from './transfer.js';
import { fileEntry, matchRankFiles, rankCatalog, rankPlans, rankTypes, saveRankNames } from './rankNameReplace.js';
import './rankNameReplace.css';

const quantity = (n, label) => n + ' ' + label + (n === 1 ? '' : 's');
const accept = '.webp,.png,.jpg,.jpeg';
const isDemo = name => /^demo(?:[ _-]*company)?$/i.test((name || '').trim());
const rankOptions = getSelectTypes('MLM').filter(type => rankTypes.includes(type.value));

function RankGuide() {
  return <>
    <h2>Rank Name ZIP guide</h2>
    <p>First copy your designs to the destination company. Use the copied subtype names for matching. The artwork inside the image can say anything.</p>
    <h3>One image for every theme in a rank</h3>
    <pre>{'RANK KIT BRONZE/RankName.webp\nRANK KIT SILVER/RankName.png'}</pre>
    <p>Or select several image files together, named RANK KIT BRONZE.png, RANK KIT SILVER.png and so on.</p>
    <h3>Different artwork for each theme</h3>
    <pre>{'RANK KIT GOLD/GOLD-001/RankName.webp\nRANK KIT GOLD/GOLD-002/RankName.webp'}</pre>
    <p>Use the design IDs shown under each rank. One file covers Left + Right and their image and video entries. Leave out designs you want to keep.</p>
    <p>Old Left and Right folders also work. Include one RankName file, or two identical copies. Other layers in those folders are ignored.</p>
    <p>Use a standard ZIP with the rank folders at the top level. Choose transparent PNG or WebP for a cutout. JPEG is also supported.</p>
  </>;
}

function Picture(props) {
  const { Media, entry, current } = props;
  const asset = useMemo(() => entry && { entry, directory: 'rank-name-images' }, [entry]);
  return <div className="rn-picture">
    {asset ? <Media key={entry.previewId} asset={asset} /> : current ?
      <img loading="lazy" alt="Current rank name" src={current} /> : <span>No image</span>}
  </div>;
}

function RankLine({ Media, label, before, pairs, targets, choose, clear, single }) {
  const selected = pairs.filter(p => targets.has(p.key));
  const assets = [...new Set(selected.map(p => targets.get(p.key)))];
  const first = selected[0] || pairs[0];
  const current = first && before.GraphicsLink[first.indices[0]]?.rankNameImageUrl;
  const count = pairs.reduce((n,p) => n + p.indices.length, 0);
  return <div className={'rn-line' + (selected.length ? ' rn-ready' : '')}>
    <div className="rn-info">
      <strong>{label}</strong>
      <small>{single ? 'Left + Right' : pairs.length + (pairs.length === 1 ? ' pair' : ' pairs')} · {count} entries</small>
      {selected.length > 0 && <small className="rn-selected">{single ? 'Ready' :
        selected.length === pairs.length ? quantity(pairs.length, 'pair') + ' selected' : selected.length + ' of ' + pairs.length + ' pairs selected'}</small>}
    </div>
    <div className="rn-images">
      <Picture Media={Media} current={current} />
      {!!assets.length && <>
        <span aria-hidden="true">→</span>
        {assets.length === 1 ? <Picture Media={Media} entry={assets[0]} /> :
          <span className="bu-tag">{assets.length} images</span>}
      </>}
    </div>
    <div className="rn-buttons">
      <button type="button" className="bu-btn" aria-label={'Choose image for ' + label}
        onClick={() => choose(pairs)}>{single ? 'Choose image' : 'One image for all'}</button>
      {!!selected.length && <button type="button" className="bu-link" aria-label={'Clear ' + label}
        onClick={() => clear(pairs)}>Clear</button>}
    </div>
  </div>;
}

function RankRow({ group, ...props }) {
  const [open, setOpen] = useState(false);
  const { before, pairs, skipped } = group;
  return <section className="rn-row">
    {pairs.length ? <RankLine {...props} before={before} label={before.Subtype} pairs={pairs} /> :
      <strong>{before.Subtype}</strong>}
    <div className="rn-foot">
      {pairs.length > 0 && <button type="button" className="bu-link" aria-expanded={open}
        onClick={() => setOpen(!open)}>{open ? 'Hide designs' : 'Choose by design'} {open ? '▴' : '▾'}</button>}
      <small>{before.Launched && before.Active ? 'Live' : 'Hidden'} · {before.templateAccess || 'free'}
        {before.serial != null ? ' · #' + before.serial : ''}</small>
    </div>
    {!!skipped.length && <details className="bu-amber">
      <summary>Skipped ({skipped.length}) · Check in Edit Template</summary>
      {skipped.map((note,i) => <p key={i}>{note}</p>)}
    </details>}
    {open && pairs.map(pair => <RankLine key={pair.key} {...props}
      before={before} label={pair.design} pairs={[pair]} single />)}
  </section>;
}

export default function RankNameReplace(props) {
  const { api, companies, companyError, initialCompany, initialType, Select, Modal, Icon, Media, onClose } = props;
  const [scope, setScope] = useState(() => ({
    MainType: 'MLM',
    Company: isDemo(companies.find(c => c.id === initialCompany)?.name) ? '' : initialCompany,
    SelectType: rankTypes.includes(initialType) ? initialType : rankTypes[0],
  }));
  const [docs, setDocs] = useState(null);
  const [revision, setRevision] = useState(0);
  const [targets, setTargets] = useState(new Map());
  const [modal, setModal] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState([]);
  const [progress, setProgress] = useState(null);
  const [drag, setDrag] = useState(false);
  const [running, setRunning] = useState(false);
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [search, setSearch] = useState('');
  const bundle = useRef(null), single = useRef(null), picking = useRef([]);
  const session = useRef(createSession()), operation = useRef(null);
  const busy = !!progress;
  const company = companies.find(row => row.id === scope.Company);
  const companyOptions = useMemo(() => {
    const counts = new Map();
    for (const c of companies) counts.set(c.name, (counts.get(c.name) || 0) + 1);
    return [{ name: 'Choose company', value: '' }, ...companies.map(c => ({
      value: c.id, name: counts.get(c.name) > 1 ? c.name + ' · ' + c.id : c.name,
    }))];
  }, [companies]);
  const companyLabel = company && companyOptions.find(c => c.value === company.id)?.name;
  const type = rankOptions.find(row => row.value === scope.SelectType)?.name;
  const catalog = useMemo(() => docs ? rankCatalog(docs, scope) : [], [docs, scope]);
  const plans = useMemo(() => rankPlans(catalog, targets), [catalog, targets]);
  const entries = plans.reduce((sum,p) => sum + p.count, 0);
  const images = plans.reduce((sum,p) => sum + p.assets.length, 0);
  const ready = !!company && catalog.some(g => g.pairs.length);
  const rows = catalog.filter(g => (!selectedOnly || g.pairs.some(p => targets.has(p.key))) &&
    [g.before.Subtype, g.before.bulkSourceSubtype, ...g.pairs.map(p => p.design)]
      .some(value => String(value ?? '').toLowerCase().includes(search.trim().toLowerCase())));

  useEffect(() => {
    if (!scope.Company) return;
    let active = true;
    api.lookup(scope).then(list => {
      if (active) setDocs(list);
    }).catch(e => {
      if (active) setError(e.message || 'Could not read ranks. Refresh to retry.');
    });
    return () => { active = false; };
  }, [api, scope, revision]);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (!busy) return;
    const prevent = e => { e.preventDefault(); e.returnValue = ''; };
    const route = e => e.preventDefault();
    window.addEventListener('beforeunload', prevent);
    window.addEventListener('admin:route-request', route);
    return () => {
      window.removeEventListener('beforeunload', prevent);
      window.removeEventListener('admin:route-request', route);
    };
  }, [busy]);

  function reset(nextScope) {
    if (busy || (targets.size && !window.confirm('Discard the unsaved rank images in this preview?'))) return;
    if (!nextScope) { onClose(); return; }
    setScope(nextScope);
    setRevision(n => n + 1);
    setDocs(null);
    setTargets(new Map());
    setSaved([]);
    setSearch('');
    setSelectedOnly(false);
    setError('');
    setNote('');
    session.current = createSession();
  }
  function assign(pairs, entry) {
    const next = new Map(targets);
    for (const pair of pairs) {
      if (entry) next.set(pair.key, entry);
      else next.delete(pair.key);
    }
    setTargets(next);
    if (!next.size) setSelectedOnly(false);
    setError('');
    setNote('');
  }
  function choose(pairs) {
    picking.current = pairs;
    single.current.click();
  }
  async function stage(files) {
    if (operation.current || !files.length || !ready) return;
    const ac = new AbortController();
    operation.current = ac;
    setProgress({ phase: 'Matching rank names', path: files[0].name });
    setError('');
    setNote('');
    try {
      const match = await matchRankFiles(files, catalog);
      if (ac.signal.aborted) return;
      setTargets(match.targets);
      setSearch('');
      setSelectedOnly(true);
      setNote(files[0].name + (files.length > 1 ? ' + ' + (files.length - 1) + ' more' : '') +
        (match.ignored ? ' · ' + match.ignored + ' other files ignored' : ''));
      session.current = createSession();
    } catch (e) {
      setError(e.message + (targets.size ? ' Your previous preview is unchanged.' : ''));
    } finally {
      operation.current = null;
      setProgress(null);
    }
  }
  async function save() {
    if (!plans.length || operation.current || !ready) return;
    const ac = new AbortController();
    operation.current = ac;
    setModal('');
    setRunning(true);
    setError('');
    setNote('');
    setProgress({ phase: 'Preparing', path: company.name });
    try {
      await saveRankNames({ api, scope, docs, targets, session: session.current,
        signal: ac.signal, progress: setProgress, saved(record, plan) {
          setSaved(old => [...old.filter(r => r.id !== record.id), record]);
          setDocs(old => old.map(r => r.id === record.id ? record : r));
          setTargets(old => {
            const next = new Map(old);
            for (const pair of plan.selected) next.delete(pair.key);
            return next;
          });
        },
      });
      setSelectedOnly(false);
      setSearch('');
      session.current = createSession();
    } catch (e) {
      setError(e.message || 'Save interrupted. Review the remaining ranks.');
    } finally {
      setProgress(null);
      setRunning(false);
      operation.current = null;
    }
  }
  return <div className="bu rn">
    <header>
      <div>
        <button className="bu-link" type="button" disabled={busy} onClick={() => reset()}>← Back to Bulk Upload</button>
        <h1>Bulk Rank Name Replace</h1>
        <p>Choose one image for both Left and Right. Backgrounds, videos, badges and footers stay unchanged.</p>
      </div>
      <button type="button" className="bu-btn" onClick={() => setModal('guide')}>
        <Icon name="guide" /> ZIP guide
      </button>
    </header>
    <div className="bu-layout">
      <aside>
        <fieldset className="bu-panel" disabled={busy}>
          <h2>Destination</h2>
          <Select label="Target company" value={scope.Company} onChange={Company => reset({ ...scope, Company })}
            items={companyOptions} />
          {isDemo(company?.name) && <p className="bu-amber">Demo Company is selected. To update a copy, choose its destination company.</p>}
          {companyError && <p className="bu-errors" role="alert">{companyError}</p>}
          <Select label="Template type" value={scope.SelectType} items={rankOptions}
            onChange={SelectType => reset({ ...scope, SelectType })} />
          <div className="rn-pair"><Icon name="layers" /> Left + Right <span>Same image</span></div>
          <small>Includes image and video entries for Square and Reel.</small>
        </fieldset>
        <fieldset className="bu-panel" disabled={busy || !ready}>
          <h2>Replace multiple ranks</h2>
          <input type="file" ref={bundle} multiple hidden accept={accept + ',.zip'}
            aria-label="Rank name ZIP or images" onChange={e => {
              stage([...e.target.files]);
              e.target.value = '';
            }} />
          <button type="button" className={'bu-drop' + (drag ? ' bu-over' : '')}
            onClick={() => bundle.current.click()}
            onDragOver={e => {e.preventDefault(); if (ready && !busy) setDrag(true);}}
            onDragLeave={() => setDrag(false)}
            onDrop={e => {e.preventDefault(); setDrag(false); stage([...e.dataTransfer.files]);}}>
            <Icon name="upload" /><b>Choose ZIP or images</b>
            <small>Drop a ZIP or select rank files</small>
          </button>
          <small>A new batch replaces the current selection. Or choose images on individual ranks.</small>
          <code>RANK KIT BRONZE/RankName.webp</code>
          <small>Match the copied rank folder. The new image can show your company's rank name.</small>
        </fieldset>
      </aside>
      <main className="bu-panel">
        <div className="bu-bar">
          <div>
            <h2>{companyLabel || 'Rank names'}</h2>
            <p>{plans.length ? quantity(images, 'image') + ' · ' + quantity(targets.size, 'pair') + ' · ' + entries + ' entries' :
              company ? type + ' · ' + quantity(catalog.length, 'rank') : 'Select the company you copied the designs to.'}</p>
          </div>
          <button type="button" className="bu-btn bu-primary" disabled={busy || !plans.length || !ready}
            onClick={() => setModal('confirm')}>Review changes{plans.length ? ' (' + plans.length + ')' : ''}</button>
        </div>
        {progress && <div className="bu-progress" role="status">
          <b>{progress.phase}</b>
          <progress max={progress.total || 1} value={progress.total ? progress.current : undefined} />
          <small>{progress.path}</small>
          {running && <button type="button" className="bu-link" onClick={() => operation.current?.abort()}>Pause</button>}
        </div>}
        {error && <div role="alert" className="bu-errors">{error}</div>}
        {saved.length > 0 && <div role="status" className="bu-success">
          <b>{api.sample ? 'Demo only' : 'Saved'} · {companyLabel} · Left + Right</b>
          <span>{saved.map(record => record.Subtype).join(', ')}</span>
        </div>}
        {note && <small>{note}</small>}
        {!scope.Company ? <div className="bu-empty">
          <Icon name="layers" /><h3>Start with a copied rank</h3>
          <p>Use Copy to Company first. Select that company here to see its existing rank designs.</p>
        </div> : <>
          <div className="bu-toolbar">
            <input className="rn-search" type="search" placeholder="Find rank or design ID" aria-label="Find rank or design ID"
              value={search} onChange={e => setSearch(e.target.value)} />
            <button type="button" className="bu-link" disabled={busy} onClick={() => reset(scope)}>Refresh ranks</button>
          </div>
          {!docs && !error && <p role="status">Loading ranks…</p>}
          {docs && !catalog.length && <p>No ranks found. Copy the designs to this company first.</p>}
          {targets.size > 0 && <div className="bu-toolbar">
            <label className="bu-inline"><input type="checkbox" checked={selectedOnly}
              onChange={e => setSelectedOnly(e.target.checked)} /> Selected ranks only</label>
            <button type="button" className="bu-link" disabled={busy} onClick={() => {
              setTargets(new Map()); setNote(''); setError(''); setSelectedOnly(false);
              session.current = createSession();
            }}>Clear selection</button>
          </div>}
          {!!catalog.length && !rows.length && <p>No matching ranks. Check the search or filters.</p>}
          {!!rows.length && <small>Current image → new image. Each rank shows one example. Expand it to check every design.</small>}
          <fieldset disabled={busy} className="rn-list">
            <input type="file" ref={single} accept={accept} hidden aria-label="Single rank image" onChange={e => {
              const f = e.target.files[0];
              e.target.value = '';
              if (f) {
                try { assign(picking.current, fileEntry(f)); } catch (err) { setError(err.message); }
              }
            }} />
            {rows.map(g => <RankRow key={g.before.id} group={g} Media={Media}
              targets={targets} choose={choose} clear={pairs => assign(pairs, null)} />)}
          </fieldset>
        </>}
      </main>
    </div>
    {modal && <Modal onClose={() => setModal('')}>
      {modal === 'guide' ? <RankGuide /> : <>
        <h2>Replace rank name images?</h2>
        <div><strong>{companyLabel}</strong><p>{type} · Left + Right</p></div>
        {isDemo(company?.name) && <p className="bu-amber">This will edit the Demo Company originals.</p>}
        <p>{quantity(images, 'image')} across {quantity(targets.size, 'design pair')} ({entries} entries). Only the rank name artwork will change.</p>
        {plans.map(p => <div className="rn-confirm" key={p.before.id}>
          <strong>{p.before.Subtype}{p.before.serial != null ? ' · #' + p.before.serial : ''} · {p.before.Active && p.before.Launched ? 'Live' : 'Hidden'}</strong>
          {p.assets.map((entry,i) => <div className="rn-match" key={i}>
            <Picture Media={Media} entry={entry} />
            <div><b>{entry.path.split('/').pop()}</b>
              <small>{p.selected.filter(pair => targets.get(pair.key) === entry).map(pair => pair.design).join(', ')}</small>
            </div>
          </div>)}
        </div>)}
        <p>{api.sample ? 'This demo stays in the browser.' : 'Each rank saves separately. Live designs will update for this company.'}</p>
        <button type="button" className="bu-btn bu-primary" onClick={save}>
          {api.sample ? 'Run demo' : 'Replace Rank Names'}
        </button>
        <button type="button" className="bu-link" onClick={() => setModal('')}>Cancel</button>
      </>}
    </Modal>}
  </div>;
}
