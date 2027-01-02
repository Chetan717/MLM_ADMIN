import RankTripReplace from './RankTripReplace.jsx';
import RankNameReplace from './RankNameReplace.jsx';
import TripReplace from './TripReplace.jsx';
import RankReplace from './RankReplace.jsx';
import { groupRankGraphics, rankGraphicCount } from "../rankGraphicGroups.js";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getSelectTypes, getFilterOptions, isRankPromotionType } from '../Constant.js';
import { readArchive } from './zip.js';
import { prepareAsset } from './media.js';
import { checkScope, dated, available, indexEntries, planBatch } from './plan.js';
import * as bulkPlanner from './plan.js';
import { createSession, transfer, actionable } from './transfer.js';
import TemplateSelect from '../../../components/SearchableSelect.jsx';
import './bulk.css';

const modes = { images: 'Images', videos: 'Videos', combined: 'Combined' };
const initial = {
  MainType: 'MLM',
  Company: '',
  SelectType: 'Rank_Promotion',
  templateAccess: 'free',
  filter: 'true',
  Date: '',
  publish: false,
};
const icons = {
  layers: 'M12 2 2 7l10 5 10-5-10-5Zm-10 10 10 5 10-5M2 17l10 5 10-5',
  image:
    'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 17l5-5 4 4 4-6 5 7M8 7h.5v.5H8z',
  video: 'M4 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm12 5 6-4v12l-6-4Z',
  folder: 'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18',
  check: 'M4 12l5 5L20 6',
  close: 'M6 6l12 12M18 6 6 18',
  upload: 'M12 16V3m-5 5 5-5 5 5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4',
  guide: 'M4 4a12 12 0 0 1 8 1 12 12 0 0 1 8-1v15a12 12 0 0 0-8 1 12 12 0 0 0-8-1zM12 5v15',
};
function Icon({ name }) {
  return (
    <svg
      aria-hidden="true"
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}
function Select({ label, value, items, onChange }) {
  return (
    <div className="bu-field">
      {label}
      <TemplateSelect
        className="bu-select"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {items.map((o) => (
          <option key={o.value} value={o.value}>
            {o.name}
          </option>
        ))}
      </TemplateSelect>
    </div>
  );
}
function Modal({ children, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog aria-label="Bulk Upload" ref={ref} onCancel={onClose}>
      <button type="button" className="bu-x" aria-label="Close" onClick={onClose}>
        <Icon name="close" />
      </button>
      {children}
    </dialog>
  );
}
function Media({ asset, large }) {
  const ref = useRef(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let dead = false,
      objectUrl = '';
    async function load() {
      try {
        const { blob } = await prepareAsset(asset.entry, asset.directory);
        if (!dead) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      } catch (e) {
        if (!dead) setError(e.message);
      }
    }
    const observer = new IntersectionObserver(([item]) => {
      if (!dead && item.isIntersecting) {
        observer.disconnect();
        load();
      }
    });
    observer.observe(ref.current);
    return () => {
      dead = true;
      observer.disconnect();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [asset]);
  return (
    <div ref={ref} className={'bu-media' + (large ? ' bu-large' : '')}>
      {error ? (
        <span title={error}>{large ? error : 'Preview failed'}</span>
      ) : url ? (
        asset.video ? (
          <video playsInline muted controls={large} src={url} />
        ) : (
          <img alt={asset.entry.path} src={url} />
        )
      ) : (
        <Icon name={asset.video ? 'video' : 'image'} />
      )}
    </div>
  );
}
function Mapping({ plan, preview }) {
  return (
    <div className="bu-map">
      {!!plan.cover.length && <strong>Template</strong>}
      {[{ assets: plan.cover }, ...plan.sides].map((row, i) => (
        <div key={i}>
          {row.design && (
            <strong>
              {row.design} · {row.side.toUpperCase()}
            </strong>
          )}
          {row.assets.map((a) => (
            <button type="button" key={a.entry.path} onClick={() => preview(a)}>
              <Icon name={a.video ? 'video' : 'image'} />
              <span>
                {a.entry.path.split('/').pop()}
                <small>{a.directory}</small>
              </span>
              <b>{plan.uploads.includes(a) ? 'Add' : 'Skip'}</b>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
function Tile({ plan: p, changeName, toggle, open, disabled }) {
  const first = p.sides[0]?.assets || [];
  const cover =
    p.cover.find((a) => a.field === 'Showcase_url') ||
    first.find((a) => a.field === 'suggestionImage') ||
    first.find((a) => a.field === 'url') ||
    first[0];
  const defects = p.issues.length;
  const videos = p.uploads.filter((a) => a.video).length;
  const images = p.uploads.length - videos;
  return (
    <section className={'bu-tile' + (!p.selected ? ' bu-off' : '') + (defects ? ' bu-warn' : '')}>
      <div className="bu-tile-head">
        <label>
          <input
            type="checkbox"
            aria-label={'Select ' + p.folder}
            checked={p.selected}
            onChange={toggle}
            disabled={disabled}
          />
          {p.folder}
        </label>
        <span className="bu-tag">
          {defects
            ? 'Check'
            : !actionable(p)
              ? p.selected
                ? 'No changes'
                : 'Excluded'
              : p.before
                ? 'Update'
                : 'New'}
        </span>
      </div>
      {cover && (
        <button
          disabled={disabled}
          className="bu-art"
          onClick={() => open(cover)}
          aria-label={'Preview ' + p.folder}
        >
          <Media asset={cover} />
        </button>
      )}
      <label className="bu-field">
        Subtype name
        <input
          value={p.display}
          maxLength={120}
          disabled={disabled}
          onChange={(e) => changeName(e.target.value)}
        />
      </label>
      {p.rename && <p>Renames “{p.before.Subtype}” on save.</p>}
      {p.before && (
        <small>
          Existing · {p.before.templateAccess || 'free'} ·{' '}
          {p.before.Active && p.before.Launched ? 'Live' : 'Hidden'}
        </small>
      )}
      <div className="bu-inline bu-count">
        <Icon name="image" />
        {images} new <Icon name="video" />
        {videos} new
      </div>
      {!!p.skipCount && !defects && <small>{p.skipCount} files skipped</small>}
      {!!defects && (
        <div className="bu-errors">
          {p.issues.map((issue, i) => (
            <p key={i}>{issue}</p>
          ))}
        </div>
      )}
      {!!p.warnings.length && (
        <details>
          <summary>{p.warnings.length} layer notes</summary>
          {p.warnings.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
        </details>
      )}
      <details>
        <summary>View files ({p.total})</summary>
        <Mapping plan={p} preview={open} />
      </details>
    </section>
  );
}
function Guide({ scope }) {
  const rank = isRankPromotionType(scope.SelectType);
  // The Square-only planner predates the optional Reel guide.
  const reel = Reflect.get(bulkPlanner, 'supportsReel')?.(scope.SelectType) ?? false;
  return (
    <>
      <h2>ZIP guide</h2>
      {rank && <>
        <h3>Rank Name + Trip Badge</h3>
        <p>For existing kits, use the Rank Name + Trip Badge button. Choose the two original company ZIPs or a single combined company ZIP. Missing trip layers keep their current values.</p>
        <pre>{'Richway/RANK KIT PLATINUM/PLATINUM-001/RankName.webp\nRichway/RANK KIT PLATINUM/PLATINUM-001/TripBadge.png\nRichway/RANK KIT PLATINUM/PLATINUM-001/TripDetail.png'}</pre>
        <h3>Regular design uploads</h3>
      </>}
      <p>
        One company and template type per batch. Each top-level folder names a subtype. Keep the same design
        ID and side in both packs.
      </p>
      {rank ? (
        <>
          <h3>One cover per new subtype</h3>
          <pre>{'DIAMOND/Showcase.webp'}</pre>
          <p>ShowCaseForm.webp is optional. Leave both files out of the Left and Right folders.</p>
          <h3>Repeat these files on each side</h3>
          <pre>{[
            'DIAMOND/DIAMOND-001/Left/',
            '  Background.webp',
            '  Background.mp4',
            ...(reel ? ['  ReelBackground.webp', '  ReelBackground.mp4'] : []),
            '  RankName.webp',
            '  IncomeBadge.webp',
            '  ProfileMuteFooter.webp',
            '  TripBadge.webp',
            '  TripDetail.webp',
            'DIAMOND/DIAMOND-001/Right/',
          ].join('\n')}</pre>
          <p>Each new design needs a Square background image on both sides. For a second design, use DIAMOND-002.</p>
          {reel && (
            <p>Use Background for Square (1:1) and ReelBackground for Reel (9:16).
              {' '}{scope.SelectType === 'Rank_Promotion_B'
                ? 'For Rank Promotion B, include the Reel footer in the Reel background.'
                : 'Reel uses the Square layers for the same side.'}
            </p>
          )}
          <p>IncomeBadge.webp is the This Week Income badge. For a trip, use TripBadge.webp and its matching TripDetail.webp. Otherwise leave both out.</p>
          <p>For existing MLM rank kits, choose Replace Trips and the matching original company trip ZIP.
            Each kit contains ten design folders (001 to 010), each with TripBadge.png and TripDetail.png.
            Use the original ZIP without changing or re-packing it.</p>
          <p>Use Combined for images and videos together. For separate packs, import Images first, then Videos with matching folder names. MP4 or WebM, up to 18 seconds and 100 MiB per video.</p>
        </>
      ) : (
        <>
          <pre>
            {
              'Gold/Showcase.webp\nGold/GOLD-001/Left/Background.webp\nGold/GOLD-001/Right/Background.webp\nGold/GOLD-001/Left/Background.mp4\nGold/GOLD-001/Right/Background.mp4'
            }
          </pre>
          <p>
            New subtypes need Showcase. ShowCaseForm is optional. Include Left and Right backgrounds for each
            new rank. Videos can follow separately. MP4 or WebM, up to 18 seconds and 100 MiB each.
          </p>
          <h3>Image names for {scope.SelectType.replaceAll('_', ' ')}</h3>
          <p>
            {available(scope.SelectType)
              .filter((v) => v[3] !== 'cover')
              .map((v) => v[0])
              .join(', ')}
            .
          </p>
        </>
      )}
      <p>
        Use WebP, PNG or JPEG. Standard ZIP only, up to 1.5 GiB each, 5,000 files and 3 GiB extracted per
        batch. Split large packs by subtype.
      </p>
      <p>
        Filled fields and access settings stay unchanged. To rename later, open Templates, Edit, then
        Subtype. Videos match the original folder or current name.
      </p>
    </>
  );
}
export default function BulkWorkspace({ api }) {
  const demo = !!api.sample;
  const [replacingNames, setReplacingNames] = useState(false);
  const [companies, setCompanies] = useState([]);
  const [scope, setScope] = useState({ ...initial, Company: demo ? 'awpl' : '' });
  const [mode, setMode] = useState('combined');
  const [files, setFiles] = useState([]);
  const [data, setData] = useState(null);
  const [excluded, setExcluded] = useState(new Set());
  const [names, setNames] = useState(new Map());
  const [message, setMessage] = useState('');
  const [companyError, setCompanyError] = useState('');
  const [progress, setProgress] = useState(null);
  const [saved, setSaved] = useState([]);
  const [modal, setModal] = useState(null);
  const [drag, setDrag] = useState(false);
  const [running, setRunning] = useState(false);
  const [scanId, setScanId] = useState(0);
  const input = useRef(null),
    session = useRef(null),
    controller = useRef(null);
  const busy = !!progress;
  const reset = useCallback((newFiles = []) => {
    setData(null);
    setMessage('');
    setExcluded(new Set());
    setNames(new Map());
    setSaved([]);
    setFiles(newFiles);
    session.current = createSession();
    setScanId((n) => n + 1);
  }, []);
  useEffect(() => {
    let alive = true;
    api
      .companies()
      .then((list) => {
        if (alive) setCompanies([...list].sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch((e) => {
        if (alive) setCompanyError(e.message);
      });
    if (api.sample)
      api
        .sample('combined')
        .then((list) => {
          if (alive) reset(list);
        })
        .catch((e) => {
          if (alive) setMessage(e.message);
        });
    return () => {
      alive = false;
      controller.current?.abort();
    };
  }, [api, reset]);
  const { MainType, Company, SelectType, Date: date } = scope;
  const source = useMemo(
    () => ({ MainType, Company, SelectType, Date: date, templateAccess: 'free' }),
    [MainType, Company, SelectType, date],
  );
  useEffect(() => {
    if (!files.length) return;
    let alive = true;
    async function scan() {
      setProgress({ phase: 'Reading ZIP', path: 'Checking folder names and existing designs' });
      setMessage('');
      setData(null);
      try {
        checkScope(source);
        if (files.length > 2 || (files.length > 1 && mode !== 'combined'))
          throw Error('Choose one ZIP, or two in Combined mode.');
        const entries = [];
        for (const f of files) entries.push(...(await readArchive(f)));
        const grouped = indexEntries(entries, source, mode);
        const docs = await api.lookup(source);
        if (alive) setData({ grouped, docs });
      } catch (e) {
        if (alive) setMessage(e.message);
      } finally {
        if (alive) setProgress(null);
      }
    }
    scan();
    return () => {
      alive = false;
    };
  }, [files, mode, source, api, scanId]);
  useEffect(() => {
    if (!busy) return;
    const prevent = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const route = (e) => e.preventDefault();
    window.addEventListener('beforeunload', prevent);
    window.addEventListener('admin:route-request', route);
    return () => {
      window.removeEventListener('beforeunload', prevent);
      window.removeEventListener('admin:route-request', route);
    };
  }, [busy]);
  const plans = useMemo(
    () => (data ? planBatch(data.grouped, scope, data.docs, names, excluded) : []),
    [data, scope, names, excluded],
  );
  const selected = plans.filter((p) => p.selected);
  const pending = selected.filter(actionable);
  const issues = selected.filter((p) => p.issues.length);
  const amount = pending.reduce((n, p) => n + p.uploads.length, 0);
  const destination = [
    MainType,
    companies.find((c) => c.id === Company)?.name || Company,
    SelectType.replaceAll('_', ' '),
    date,
  ]
    .filter(Boolean)
    .join(' / ');
  function change(values) {
    setScope((old) => ({ ...old, ...values }));
    reset(files);
  }
  async function upload() {
    if (busy || controller.current || !pending.length || issues.length) return;
    setModal(null);
    setMessage('');
    const ac = new AbortController();
    controller.current = ac;
    setRunning(true);
    setProgress({ phase: 'Preparing', path: destination });
    try {
      await transfer({
        plans,
        scope,
        api,
        session: session.current,
        signal: ac.signal,
        progress: setProgress,
        saved: (record, p) => {
          setSaved((old) => [...old.filter((x) => x.id !== record.id), record]);
          setData((old) => ({ ...old, docs: [...old.docs.filter((d) => d.id !== record.id), record] }));
          setNames((old) => {
            const next = new Map(old);
            next.delete(p.key);
            return next;
          });
        },
      });
    } catch (e) {
      setMessage(e.message || 'Upload interrupted. Check your connection and retry.');
    } finally {
      controller.current = null;
      setProgress(null);
      setRunning(false);
    }
  }
  async function reload() {
    setProgress({ phase: 'Refreshing', path: destination });
    setMessage('');
    try {
      const docs = await api.lookup(scope);
      setData((old) => ({ ...old, docs }));
    } catch (e) {
      setMessage(e.message);
    } finally {
      setProgress(null);
    }
  }
  async function loadExample(value) {
    setProgress({ phase: 'Opening sample ZIP' });
    try {
      const example = await api.sample(value);
      setScope({ ...initial, Company: 'awpl' });
      setMode(value);
      reset(example);
    } catch (e) {
      setMessage(e.message);
    } finally {
      setProgress(null);
    }
  }
  const filters = getFilterOptions(SelectType);
  const companyChoices = [
    { value: '', name: 'Choose company' },
    ...companies.map((c) => ({ value: c.id, name: c.name })),
  ];
  if (replacingNames) {
    return (
      <RankNameReplace
        api={api} companies={companies} companyError={companyError}
        initialCompany={Company} initialType={SelectType}
        Select={Select} Modal={Modal} Icon={Icon} Media={Media}
        onClose={() => {
          setReplacingNames(false);
          if (data) reload();
        }}
      />
    );
  }
  return (
    <div className="bu">
      {demo && (
        <nav>
          <span className="bu-brand">
            <Icon name="layers" />
            MLMLIVE
          </span>
          <span>Admin preview</span>
          <span className="bu-demo">Demo · no live changes</span>
        </nav>
      )}
      <header>
        <div>
          {!demo && (
            <button className="bu-link" onClick={api.back} disabled={busy}>
              Back to Templates
            </button>
          )}
          <h1>Bulk Upload</h1>
          <p>
            {demo
              ? 'Try the sample packs or preview your ZIP in this browser.'
              : 'Import designs by subtype and match videos by design ID.'}
          </p>
        </div>
        <div className="rr-actions">
          <button className="bu-btn" onClick={() => setModal('guide')}>
            <Icon name="guide" />
            ZIP guide
          </button>
        </div>
      </header>
      {!demo && MainType === 'MLM' && ['Rank_Promotion','Rank_Promotion_B'].includes(SelectType) && (
        <section className="rt-tools" aria-label="Rank replacements">
          <div className="rt-heading">
            <h2>Update rank designs</h2>
            <p>{Company ? (companies.find(c => c.id === Company)?.name || Company) + ' · ' + SelectType.replaceAll('_', ' ') : 'Choose a company in Destination to use a ZIP.'}</p>
          </div>
          <div className="rr-actions">
            <RankTripReplace key={JSON.stringify(['both',Company,SelectType])} api={api} scope={source}
              companyName={companies.find(c => c.id === Company)?.name || ''}
              disabled={busy || running || !Company} onSaved={() => reset([])} />
            <RankReplace key={JSON.stringify([Company,SelectType])} api={api} scope={source}
              companyName={companies.find(c => c.id === Company)?.name || ''}
              disabled={busy || running || !Company} onSaved={() => reset([])} />
            <TripReplace key={JSON.stringify(['trips',Company,SelectType])} api={api} scope={source}
              companyName={companies.find(c => c.id === Company)?.name || ''}
              disabled={busy || running || !Company} onSaved={() => reset([])} />
            <button type="button" className="bu-btn" disabled={busy || running}
              onClick={() => setReplacingNames(true)}>Bulk Rank Name Replace</button>
          </div>
        </section>
      )}
      <div className="bu-layout">
        <aside>
          <fieldset disabled={busy} className="bu-panel">
            <h2>Destination</h2>
            <div className="bu-pair">
              <Select
                label="Main type"
                items={['MLM', 'General'].map((v) => ({ name: v, value: v }))}
                value={MainType}
                onChange={(v) =>
                  change({
                    MainType: v,
                    SelectType: v === 'MLM' ? 'Rank_Promotion' : 'Festival',
                    Company: '',
                    Date: '',
                    filter: 'true',
                  })
                }
              />
              {MainType === 'MLM' && (
                <Select
                  label="Company"
                  items={companyChoices}
                  value={Company}
                  onChange={(v) => change({ Company: v })}
                />
              )}
              {dated(scope) && (
                <label className="bu-field">
                  Date
                  <input type="date" value={date} onChange={(e) => change({ Date: e.target.value })} />
                </label>
              )}
            </div>
            {MainType === 'MLM' && companyError && (
              <p role="alert" className="bu-errors">
                {companyError}
              </p>
            )}
            <Select
              label="Template type"
              items={getSelectTypes(MainType)}
              value={SelectType}
              onChange={(v) => change({ SelectType: v, Date: '', filter: getFilterOptions(v)[0].value })}
            />
            {SelectType === 'Rank_Promotion_C' && (
              <p className="bu-amber">Check Rank Promotion C support in your app before publishing.</p>
            )}
            {['Meeting', 'General_Meeting', 'Welcome_Closing'].includes(SelectType) && (
              <Select
                label="Filter"
                items={filters}
                value={scope.filter}
                onChange={(v) => setScope({ ...scope, filter: v })}
              />
            )}
            {mode !== 'videos' && (
              <>
                <Select
                  label="Access for new templates"
                  items={[
                    { name: 'Free', value: 'free' },
                    { name: 'Premium', value: 'premium' },
                  ]}
                  value={scope.templateAccess}
                  onChange={(v) => setScope({ ...scope, templateAccess: v })}
                />
                <label className="bu-inline">
                  <input
                    type="checkbox"
                    checked={scope.publish}
                    onChange={(e) => setScope({ ...scope, publish: e.target.checked })}
                  />
                  Launch new templates immediately
                </label>
              </>
            )}
          </fieldset>
          <fieldset disabled={busy} className="bu-panel">
            <h2>ZIP files</h2>
            <div className="bu-tabs">
              {Object.entries(modes).map(([k, v]) => (
                <button
                  key={k}
                  aria-pressed={mode === k}
                  onClick={() => {
                    if (mode !== k) {
                      setMode(k);
                      reset();
                    }
                  }}
                >
                  {v}
                </button>
              ))}
            </div>
            <input
              type="file"
              ref={input}
              hidden
              accept=".zip,application/zip"
              multiple={mode === 'combined'}
              onChange={(e) => {
                if (e.target.files.length) reset([...e.target.files]);
                e.target.value = '';
              }}
            />
            <button
              className={'bu-drop' + (drag ? ' bu-over' : '')}
              onClick={() => input.current.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                if (!busy) reset([...e.dataTransfer.files]);
              }}
            >
              <Icon name="upload" />
              <b>{files.length ? 'Choose another ZIP' : 'Choose ZIP files'}</b>
              <small>
                {mode === 'combined'
                  ? 'Drop one mixed ZIP or both packs'
                  : mode === 'images'
                    ? 'Drop one image ZIP'
                    : 'Drop one video ZIP'}
              </small>
            </button>
            {files.map((f, i) => (
              <div className="bu-file" key={i}>
                <Icon name="folder" />
                <span>{f.name}</span>
                <small>{(f.size / 1024 ** 2).toFixed(1)} MB</small>
              </div>
            ))}
            {demo && (
              <button className="bu-link" onClick={() => loadExample(mode)}>
                Load {mode === 'combined' ? 'combined' : mode === 'images' ? 'image' : 'video'} sample
              </button>
            )}
            {files.length > 0 && (
              <button className="bu-link" onClick={() => reset()}>
                Clear selection
              </button>
            )}
          </fieldset>
        </aside>
        <main className="bu-panel">
          <div className="bu-bar">
            <div>
              <h2>Upload preview</h2>
              <p>
                {plans.length
                  ? selected.length +
                    ' of ' +
                    plans.length +
                    ' subtypes selected · ' +
                    amount +
                    ' files to add'
                  : 'Select a destination and ZIP to begin.'}
              </p>
            </div>
            <button
              className="bu-btn bu-primary"
              disabled={!pending.length || !!issues.length || busy}
              onClick={() => setModal('confirm')}
            >
              <Icon name="upload" />
              {demo ? 'Run demo' : message ? 'Retry upload' : 'Upload selected'}
            </button>
          </div>
          {progress && (
            <div className="bu-progress" role="status">
              <b>
                {progress.phase}{' '}
                {progress.total > 0 ? Math.floor(progress.current) + ' / ' + progress.total : ''}
              </b>
              <progress max={progress.total || 1} value={progress.total ? progress.current : undefined} />
              <small>{progress.path}</small>
            </div>
          )}
          {running && (
            <button className="bu-link" onClick={() => controller.current?.abort()}>
              Pause after current file
            </button>
          )}
          {!!message && (
            <div className="bu-errors" role="alert">
              {message}
            </div>
          )}
          {!!saved.length && (
            <div className="bu-success" role="status">
              <b>
                {demo ? 'Demo saved in this tab' : 'Saved in Admin'} · {saved.length} subtypes
              </b>
              {saved.map((r) => (
                <div key={r.id}>
                  <span>
                    {r.Subtype} · {rankGraphicCount(r)} graphics ·{' '}
                    {r.Launched && r.Active ? 'Live' : 'Hidden'}
                  </span>
                  {demo ? (
                    <button className="bu-link" onClick={() => setModal({ record: r })}>
                      Inspect
                    </button>
                  ) : (
                    <button className="bu-link" disabled={busy} onClick={() => api.edit(r.id)}>
                      Edit
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {!!plans.length && (
            <>
              <div className="bu-toolbar">
                <label className="bu-inline">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={selected.length === plans.length}
                    onChange={(e) =>
                      setExcluded(e.target.checked ? new Set() : new Set(plans.map((p) => p.key)))
                    }
                  />
                  Select all
                </label>
                <button disabled={busy} className="bu-link" onClick={reload}>
                  Refresh preview
                </button>
              </div>
              {!!issues.length && (
                <p className="bu-amber">
                  Check {issues.length} highlighted subtype(s) or deselect them to continue.
                </p>
              )}
              {!busy && selected.length > 0 && !issues.length && !pending.length && (
                <p>All selected files already match saved entries. Nothing to upload.</p>
              )}
              <div className="bu-grid">
                {plans.map((p) => (
                  <Tile
                    key={scanId + ':' + p.key}
                    plan={p}
                    disabled={busy}
                    toggle={() =>
                      setExcluded((old) => {
                        const next = new Set(old);
                        if (next.has(p.key)) next.delete(p.key);
                        else next.add(p.key);
                        return next;
                      })
                    }
                    changeName={(v) => setNames((old) => new Map(old).set(p.key, v))}
                    open={setModal}
                  />
                ))}
              </div>
              <p className="bu-note">
                Folder names become subtypes. Edit any name above before saving. Existing graphics are
                skipped and new videos keep the original image available.
              </p>
            </>
          )}
          {!plans.length && !busy && (
            <div className="bu-empty">
              <Icon name="layers" />
              <h3>Organize by subtype</h3>
              <p>For example, put Gold and Diamond in separate folders in the same ZIP.</p>
              <code>Gold/GOLD-001/Left/Background.webp</code>
              <button className="bu-link" onClick={() => setModal('guide')}>
                See folder structure
              </button>
            </div>
          )}
          {demo && (
            <div className="bu-demo-footer">
              <span>Sample data stays in this tab.</span>
              <button
                className="bu-link"
                disabled={busy}
                onClick={() => {
                  api.clear();
                  loadExample('combined');
                }}
              >
                Reset demo
              </button>
            </div>
          )}
        </main>
      </div>
      {modal && (
        <Modal onClose={() => setModal(null)}>
          {modal === 'guide' ? (
            <Guide scope={scope} />
          ) : modal === 'confirm' ? (
            <>
              <h2>{demo ? 'Run demo import?' : 'Confirm upload'}</h2>
              <p>{destination}</p>
              <p>
                {amount} files · {pending.length} subtypes
              </p>
              {pending.some((p) => !p.before) && <p>New template access · {scope.templateAccess}</p>}
              {pending.map((p) => (
                <div key={p.key} className="bu-file">
                  <Icon name="folder" />
                  <span>{p.display}</span>
                  <small>
                    {p.before
                      ? p.before.Active && p.before.Launched
                        ? 'Update live'
                        : 'Update hidden'
                      : scope.publish
                        ? 'New · live'
                        : 'New · hidden'}
                  </small>
                </div>
              ))}
              <p>
                {demo
                  ? 'This demo never writes to Firebase or R2. Reload the page to clear it.'
                  : 'Each subtype saves separately after its files upload. Existing templates keep their visibility and access.'}
              </p>
              <button className="bu-btn bu-primary" onClick={upload}>
                {demo ? 'Confirm demo' : 'Confirm upload'}
              </button>
              <button className="bu-link" onClick={() => setModal(null)}>
                Cancel
              </button>
            </>
          ) : modal.record ? (
            <>
              <h2>{modal.record.Subtype}</h2>
              <p>
                {modal.record.SelectType.replaceAll('_', ' ')} · {modal.record.templateAccess}
              </p>
              {groupRankGraphics(modal.record.GraphicsLink, modal.record.SelectType).map((group) => {
                const r = modal.record.GraphicsLink[group.primary];
                return (
                  <div className="bu-file" key={r.id}>
                    <Icon name={group.video >= 0 ? 'video' : 'image'} />
                    <span>{r.bulkDesignId}</span>
                    <b>{r.position}</b>
                    <small>{group.indices.length === 2 ? 'Image + Video' : group.video >= 0 ? 'Video' : 'Image'}</small>
                  </div>
                );
              })}
            </>
          ) : (
            <>
              <h2>File preview</h2>
              <p>{modal.entry.path}</p>
              <Media asset={modal} large />
              <p>Admin field · {modal.field}</p>
              <p>R2 folder · {modal.directory}</p>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
