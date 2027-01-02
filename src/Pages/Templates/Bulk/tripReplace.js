// Only verified trip layers for existing rank documents. No creation or deletion.
import { prepareAsset } from './media.js';
import { readArchive } from './zip.js';
import { checkScope, normal, inScope } from './plan.js';
import rankPacks from './rankPacks.json';
import tripPacks from './tripPacks.json';

const suffix = i => '-' + String(i + 1).padStart(3, '0');
const hex = bytes => Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
const same = (a,b) => normal(a) === normal(b);
const matchesKit = (doc, kit) => same(doc.bulkSourceSubtype || doc.Subtype, kit);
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

const layers = [
  ['TripBadge.png','trip_batch_image','trip-batch-image'],
  ['TripDetail.png','trip_detail_image','trip-detail-image'],
];
async function sha(blob) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())));
}

async function getPairs(byPath, kit, design) {
  const pairs = [];
  for (let i = 0; i < 10; i++) {
    const pair = [];
    for (const [file,field,folder] of layers) {
      const path = kit + '/' + design + suffix(i) + '/' + file;
      const entry = byPath.get(path);
      if (!entry?.size) throw Error('Missing or empty layer for ' + path);
      const blob = await entry.blob();
      if (hex(new Uint8Array(await blob.slice(0,8).arrayBuffer())) !== '89504e470d0a1a0a')
        throw Error('Invalid PNG for ' + path);
      pair.push({entry,field,folder,hash:await sha(blob)});
    }
    if (pair[0].hash === pair[1].hash || (i && pair.some((layer,j) => layer.hash !== pairs[0][j].hash)))
      throw Error('Trip badge and detail must form the same distinct pair for all ten designs in ' + kit + '.');
    pairs.push(pair);
  }
  return pairs;
}

export async function previewTrips(file,scope,companyName,api) {
  if (!activeScope(scope) || !companyName) throw Error('Select an MLM rank type and company.');
  checkScope(scope);
  if (!globalThis.crypto?.subtle) throw Error('Open Admin on HTTPS to verify the ZIP.');
  if (!file?.size || file.size > 128 * 1024 ** 2) throw Error('Choose one original company trip ZIP.');
  const digest = await sha(file);
  const pack = tripPacks.find(p => p.sha256 === digest && same(p.company,companyName));
  if (!pack) throw Error('ZIP not verified for ' + companyName + '. Choose its original trip ZIP.');
  const ranks = rankPacks.find(p => p.company === pack.company);
  const trips = new Map();
  if (!ranks || !pack.rows?.length) throw Error('Missing rank or trip list.');
  for (const [slot,kit,design,name,trip] of pack.rows) {
    if (trips.has(slot) || !normal(trip) || !ranks.rows.some(r =>
      r[0] === slot && r[1] === kit && r[2] === design && r[3] === name))
      throw Error('Trip list does not match the rank list at slot ' + slot + '.');
    trips.set(slot,trip);
  }
  const entries = await readArchive(file);
  const byPath = new Map(entries.map(e => [e.path,e]));
  if (byPath.size !== trips.size * 20 || entries.length !== byPath.size)
    throw Error('Unexpected trip file count or duplicate path.');
  const docs = (await api.lookup(scope)).filter(d => inScope(d,scope));
  const plans = [];
  for (const [slot,kit,design,name] of ranks.rows) {
    const trip = trips.get(slot);
    const pairs = trip ? await getPairs(byPath,kit,design) : [];
    const p = {slot,kit,design,name,trip,pairs,issue:'',clear:!trip};
    try {
      p.source = getSource(docs,kit);
      p.id = p.source.id;
      p.indices = rowMap(p.source,design);
      p.previous = [...p.indices.keys()].filter(index =>
        layers.some(([,field]) => !!p.source.GraphicsLink[index][field])).length;
      if (!trip && !p.previous) continue;
    } catch (e) {
      if (!trip) continue;
      p.issue = e.message;
    }
    plans.push(p);
  }
  return {scope:{...scope},company:pack.company,plans,sent:new Map()};
}

export async function replaceTrips({preview,api,slots,clearOnly=false,signal,progress=()=>{},saved=()=>{}}) {
  const {scope,plans,sent} = preview;
  if (!activeScope(scope)) throw Error('Select an MLM rank destination.');
  checkScope(scope);
  const pending = plans.filter(p => !p.done && !p.issue && slots.has(p.slot) && p.clear === (clearOnly === true));
  if (!pending.length) throw Error('No eligible ranks selected.');
  const guard = () => { if (signal?.aborted) throw Error('Paused. Review the remaining kits to resume.'); };
  guard();
  const catalog = (await api.lookup(scope)).filter(d => inScope(d,scope));
  const ids = new Set();
  for (const p of pending) {
    const doc = getSource(catalog,p.kit);
    if (ids.has(p.id) || doc.id !== p.id || !api.matches(doc,p.source))
      throw Error(p.kit + ' changed. Choose the ZIP again for a fresh preview.');
    ids.add(p.id);
  }
  let current = 0;
  const total = pending.length;
  for (const p of pending) {
    guard();
    progress({name:p.name,current,total});
    for (const pair of p.pairs) for (const {entry,folder,hash} of pair) {
      if (sent.has(hash)) continue;
      guard();
      // The existing R2 endpoint accepts WebP images. Use the normal full-size
      // Admin conversion, preserving alpha and the original ZIP's PNG files.
      const storagePath = 'templates/' + p.id + '/' + folder;
      const asset = await prepareAsset(entry,storagePath);
      guard();
      const uid = hex(crypto.getRandomValues(new Uint8Array(12)));
      const url = await api.put({...asset,storagePath,
        fileName:'bulk_' + uid + '.' + asset.extension,onProgress:()=>{}});
      if (!url) throw Error('No URL returned for ' + entry.path);
      sent.set(hash,url);
    }
    guard();
    const GraphicsLink = p.source.GraphicsLink.map((row,index) => {
      const theme = p.indices.get(index);
      if (theme === undefined) return row;
      const copy = {...row};
      if (p.clear) {
        for (const [,field] of layers) if (copy[field]) copy[field] = '';
      } else {
        for (const {field,hash} of p.pairs[theme]) {
          if (!sent.get(hash)) throw Error('Incomplete upload. Review and retry.');
          copy[field] = sent.get(hash);
        }
      }
      return copy;
    });
    if (new TextEncoder().encode(JSON.stringify({...p.source,GraphicsLink})).length > 920000)
      throw Error('Template too large to save safely. Check ' + p.kit + '.');
    await api.save(p.id,p.source,{GraphicsLink});
    p.done = true;
    saved(p);
    progress({name:p.name,current:++current,total});
  }
}
