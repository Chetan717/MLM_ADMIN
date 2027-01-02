// Independent, explicit replacement mode. Regular imports remain additive.
import { INITIAL_FORM, emptyGraphicsLink } from '../Constant.js';
import { readArchive } from './zip.js';
import { checkScope, normal, inScope, targetId } from './plan.js';
import packs from './rankPacks.json';

const suffix = i => '-' + String(i + 1).padStart(3, '0');
const hex = bytes => Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
const same = (a,b) => normal(a) === normal(b);
const matchesKit = (doc, kit) => same(doc.bulkSourceSubtype || doc.Subtype, kit);
const alias = (doc, kit) => same(doc.Subtype,kit) || same(doc.bulkSourceSubtype, kit);
const activeScope = s => s.Company && s.MainType === 'MLM' &&
  ['Rank_Promotion', 'Rank_Promotion_B'].includes(s.SelectType);

function getSource(docs, kit) {
  const found = docs.filter(d => matchesKit(d,kit));
  if (found.length !== 1) throw Error(found.length ? 'Multiple kits match' : 'Kit not found');
  const doc = found[0];
  if (!doc.id || !Array.isArray(doc.GraphicsLink)) throw Error('Invalid kit format');
  return doc;
}

// Each of the ten design IDs needs both sides. Allow only one still and
// one optional movie per side. Never infer an ID from a row number.
function rowMap(doc, design) {
  const rows = new Map();
  const ids = Array.from({length:10}, (_,i) => normal(design + suffix(i)));
  const seen = new Set();
  doc.GraphicsLink.forEach((row,index) => {
    const color = ids.indexOf(normal(row?.bulkDesignId));
    if (color < 0) return;
    const side = normal(row.position);
    if (!['left','right'].includes(side)) throw Error('Unknown side on ' + row.bulkDesignId);
    const video = !!normal(row.backgroundVideoUrl);
    const key = [color,side,video].join('/');
    if (seen.has(key)) throw Error('Duplicate ' + row.bulkDesignId + ' ' + side);
    if (!video && !normal(row.url)) throw Error('Missing background on ' + row.bulkDesignId);
    seen.add(key);
    rows.set(index,color);
  });
  for (let i=0;i<10;i++) for (const side of ['left','right']) {
    if (!seen.has([i,side,false].join('/'))) throw Error('Missing ' + design + suffix(i) + ' ' + side);
  }
  return rows;
}

// A single file per design drives both sides and any corresponding video rows.
// This mode owns its three-part layout. Standard imports still require sides.
function getEntries(byPath,kit,design) {
  return Array.from({length:10}, (_,i) => {
    const path = kit + '/' + design + suffix(i) + '/RankName.webp';
    const entry = byPath.get(path);
    if (!entry || !entry.size) throw Error('Missing or empty layer for ' + path);
    return entry;
  });
}

export async function previewRanks(file, scope, companyName, api) {
  if (!activeScope(scope) || !companyName) throw Error('Select an MLM rank type and company.');
  if (!globalThis.crypto?.subtle) throw Error('Open Admin on HTTPS to verify the ZIP.');
  if (!file || file.size > 32 * 1024 ** 2) throw Error('Select one original company ZIP.');
  const digest = await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  const pack = packs.find(p => p.sha256 === hex(new Uint8Array(digest)));
  if (!pack) throw Error('Unknown or modified ZIP. Choose the original, unopened company ZIP.');
  if (!same(companyName,pack.company)) throw Error('This ZIP belongs to ' + pack.company + '. Select the matching company.');
  checkScope(scope);
  const entriesInZip = await readArchive(file);
  const byPath = new Map(entriesInZip.map(entry => [entry.path,entry]));
  if (byPath.size !== pack.rows.length * 10 || entriesInZip.length !== byPath.size)
    throw Error('Unexpected design count or duplicate RankName file.');
  const docs = (await api.lookup(scope)).filter(d => inScope(d,scope));
  const plans = [];
  for (const [slot,kit,design,name] of pack.rows) {
    const entries = getEntries(byPath,kit,design);
    const draft = slot > 20;
    const sourceKit = draft ? pack.rows[19][1] : kit;
    const sourceDesign = draft ? pack.rows[19][2] : design;
    const p = {slot,kit,design,name,entries,draft,sourceKit,issue:'',sent:new Map()};
    try {
      if (draft && docs.some(d => alias(d,kit))) throw Error('Already exists — skipped');
      p.source = getSource(docs,sourceKit);
      if (draft && !p.source.Showcase_url) throw Error('Kit 20 is missing its showcase');
      p.indices = rowMap(p.source,sourceDesign);
      p.id = draft ? await targetId({key:normal(kit),before:null},scope) : p.source.id;
      if (draft && docs.some(d => d.id === p.id)) throw Error('Draft ID is already in use');
    } catch (e) {
      p.issue = e.message;
    }
    plans.push(p);
  }
  return {scope:{...scope},company:pack.company,plans};
}

function makeUpdate(p,scope,serial) {
  const links = [];
  const used = new Set(p.source.GraphicsLink.map(r => r?.id));
  p.source.GraphicsLink.forEach((row,index) => {
    const i = p.indices.get(index);
    if (i === undefined) {
      if (!p.draft) links.push(row);
      return;
    }
    const rankNameImageUrl = p.sent.get(i);
    if (!rankNameImageUrl) throw Error('Incomplete upload. Try again.');
    if (!p.draft) {
      links.push({...row,rankNameImageUrl});
      return;
    }
    const identity = emptyGraphicsLink();
    while (used.has(identity.id)) identity.id++;
    used.add(identity.id);
    const copy = {...row,rankNameImageUrl,bulkDesignId:p.design + suffix(i),
      id:identity.id, qualityId:identity.qualityId};
    for (const key of ['_key','_template','templateId','qualityStatus','qcStatus','approved','approvedBy','approvedAt'])
      delete copy[key];
    links.push(copy);
  });
  if (!p.draft) return {GraphicsLink:links};
  return {...INITIAL_FORM, MainType:scope.MainType, Company:scope.Company,
    SelectType:scope.SelectType, Date:'', Subtype:p.kit, bulkSourceSubtype:p.kit,
    templateAccess:p.source.templateAccess || 'free', serial, Active:false, Launched:false,
    Showcase_url:p.source.Showcase_url, ShowCaseForm:p.source.ShowCaseForm || '', GraphicsLink:links};
}

export async function replaceRanks({preview, api, slots, includeDrafts=false, signal, progress=()=>{}, saved=()=>{}}) {
  const {scope,plans} = preview;
  if (!activeScope(scope)) throw Error('Select a rank destination.');
  const pending = plans.filter(p => !p.done && !p.issue &&
    (p.draft ? includeDrafts === true : slots.has(p.slot)));
  if (!pending.length) throw Error('No eligible ranks selected.');
  const guard = () => { if (signal?.aborted) throw Error('Paused. Resume to finish remaining kits.'); };
  guard();
  const catalog = (await api.lookup(scope)).filter(d => inScope(d,scope));
  let serial = Math.max(0,...catalog.map(d => Number(d.serial) || 0));
  // Check every target before sending media. api.save also checks the actual
  // Firestore document in a transaction before committing each individual kit.
  const ids = new Set();
  for (const p of pending) {
    const doc = getSource(catalog,p.sourceKit);
    const sourcePlan = plans.find(x => x.kit === p.sourceKit);
    const expected = sourcePlan?.done || p.source;
    if (ids.has(p.id) || doc.id !== p.source.id || !api.matches(doc,expected) ||
        (p.draft && catalog.some(d => d.id === p.id || alias(d,p.kit))))
      throw Error(p.kit + ' changed. Choose the ZIP again for a fresh preview.');
    ids.add(p.id);
  }
  let finished = 0;
  for (const p of pending) {
    guard();
    const report = () => progress({slot:p.slot, name:p.name, current:finished*10+p.sent.size, total:pending.length*10});
    report();
    const send = async (entry,i) => {
      if (p.sent.has(i)) return;
      guard();
      const blob = await entry.blob();
      guard();
      const uid = hex(crypto.getRandomValues(new Uint8Array(12)));
      const url = await api.put({blob, extension:'webp',contentType:'image/webp',
        storagePath:'templates/' + p.id + '/rank-name-images',
        fileName:'bulk_' + uid + '.webp',onProgress:()=>{}});
      if (!url) throw Error('No URL returned for ' + entry.path);
      p.sent.set(i,url);
      report();
    };
    for (let i=0;i<10;i+=3) {
      const results = await Promise.allSettled(p.entries.slice(i,i+3).map((entry,k) => send(entry,i+k)));
      const failed = results.find(x => x.status === 'rejected');
      if (failed) throw failed.reason;
    }
    guard();
    const fields = makeUpdate(p,scope,p.draft ? ++serial : 0);
    const before = p.draft ? null : p.source;
    if (new TextEncoder().encode(JSON.stringify({...before,...fields})).length > 920000)
      throw Error('Template too large to save safely. Check ' + p.kit + '.');
    p.done = await api.save(p.id,before,fields);
    finished++;
    saved(p);
  }
}
