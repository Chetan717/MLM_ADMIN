// Verify the original company ZIP before planning. Existing kits are updates.
// Extra kits in signed-off company mappings require explicit draft selection.
import { INITIAL_FORM, emptyGraphicsLink } from '../Constant.js';
import { readArchive } from './zip.js';
import { prepareAsset } from './media.js';
import { checkScope, inScope, normal, targetId } from './plan.js';
import { rankCatalog, rankTypes } from './rankNameReplace.js';
import rankPacks from './rankPacks.json';
import tripPacks from './tripPacks.json';
import combinedPacks from './combinedPacks.json';

const roles = {
  rankname: ['rankNameImageUrl', 'rank-name-images'],
  tripbadge: ['trip_batch_image', 'trip-batch-image'],
  tripdetail: ['trip_detail_image', 'trip-detail-image'],
};
const hex = bytes => Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
const digest = async blob => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())));
const same = (a,b) => normal(a) === normal(b);
const limit = 128 * 1024 ** 2;
function destination(scope) {
  checkScope(scope);
  if (scope.MainType !== 'MLM' || !scope.Company || !rankTypes.includes(scope.SelectType))
    throw Error('Choose an MLM company and a Rank Promotion type.');
}
async function verify(file, packs, company, label) {
  if (!file?.size || file.size > limit) throw Error('Choose a ' + label + ' ZIP up to 128 MB.');
  const hash = await digest(file);
  const pack = packs.find(item => item.sha256 === hash);
  if (!pack) throw Error('Unrecognized ' + label + ' ZIP. Use the original inner company ZIP, or choose Custom ZIP for your own artwork.');
  if (!same(pack.company, company)) throw Error('The ' + label + ' ZIP belongs to ' + pack.company + '. Select the matching company.');
  return pack;
}
function putEntry(kits, entry, root) {
  const parts = entry.path.split('/');
  if (root && !same(parts.shift(),root)) throw Error('The ZIP must start with the company folder “' + root + '”.');
  const [kit, design, filename] = parts;
  const match = /^(RankName|TripBadge|TripDetail)\.(png|webp)$/i.exec(filename);
  if (parts.length !== 3 || !match || !normal(kit) || !normal(design) || !entry.size)
    throw Error('Check ZIP path or empty file · ' + entry.path);
  const role = match[1].toLowerCase();
  const key = normal(kit);
  if (!kits.has(key)) kits.set(key, {kit, designs:new Map()});
  const designs = kits.get(key).designs;
  if (!designs.has(normal(design))) designs.set(normal(design), {design, files:{}});
  const item = designs.get(normal(design));
  if (item.files[role]) throw Error('Duplicate ' + role + ' in ' + kit + ' / ' + design);
  item.files[role] = entry;
}

async function readPacks({rank, trip, combined, mode}, company) {
  let namesOnly = false;
  const custom = mode === 'custom';
  if (!['two','single','custom'].includes(mode)) throw Error('Choose an upload format.');
  if (!globalThis.crypto?.subtle) throw Error('Open Admin on HTTPS to verify the files.');
  if (mode === 'two') {
    await verify(rank,rankPacks,company,'Rank Name');
    await verify(trip,tripPacks,company,'Trip Badge');
  } else if (!custom) {
    // Keep both original archive formats intact. A rank-only ZIP can be used
    // here only for companies without a registered combined pack.
    const withoutTrips = rankPacks.filter(p=>!combinedPacks.some(t=>same(t.company,p.company)));
    const item = await verify(combined,[...combinedPacks,...withoutTrips],company,'combined');
    namesOnly = withoutTrips.includes(item);
  }
  else if (!combined?.size || combined.size > limit) throw Error('Choose one custom ZIP up to 128 MB.');
  const kits = new Map();
  let size = 0;
  for (const file of mode === 'two' ? [rank,trip] : [combined]) {
    for (const entry of await readArchive(file)) {
      size += entry.size;
      if (size > 2 * limit) throw Error('Use a smaller batch of images.');
      putEntry(kits,entry,mode === 'two' || namesOnly ? null : company);
    }
  }
  if (!kits.size) throw Error('This ZIP contains no artwork.');
  const ranks = rankPacks.find(p => same(p.company,company));
  const trips = tripPacks.find(p => same(p.company,company));
  if (!custom && ((!namesOnly && !trips) || !ranks || kits.size !== ranks.rows.length))
    throw Error('Missing company rank or trip mapping.');
  const plans = [];
  for (const group of kits.values()) {
    const {kit, designs} = group;
    const row = !custom && ranks.rows.find(r => same(r[1],kit));
    const tripRow = !custom && !namesOnly && trips.rows.find(r => same(r[1],kit));
    if (!custom && (!row || designs.size !== 10 || (tripRow && row.some((value,i) => value !== tripRow[i]))))
      throw Error('Check the rank mapping for ' + kit);
    const assets = new Map();
    let badges = 0, details = 0;
    for (const d of designs.values()) {
      const {rankname,tripbadge,tripdetail} = d.files;
      if (!rankname || (tripdetail && !tripbadge))
        throw Error(kit + ' / ' + d.design + ' needs RankName. Include TripBadge with any TripDetail.');
      if (!custom && (!!tripRow !== !!tripbadge || !!tripRow !== !!tripdetail ||
          !Array.from({length:10},(_,i)=> row[2] + '-' + String(i+1).padStart(3,'0')).includes(d.design)))
        throw Error('Check the trip files and design ID for ' + d.design);
      if (tripbadge) badges++;
      if (tripdetail) details++;
      d.keys = [];
      for (const [role,entry] of Object.entries(d.files)) {
        const key = role + '/' + await digest(await entry.blob());
        if (!assets.has(key)) {
          const [field,folder] = roles[role];
          // Validate custom art before any writes. Keep the originals in the ZIP.
          if (custom) await prepareAsset(entry,folder);
          assets.set(key,{key,entry,field,folder,original:!custom && role === 'rankname'});
        }
        d.keys.push(key);
      }
    }
    plans.push({kit,slot:custom ? plans.length + 1 : row[0], name:custom ? kit : row[3],
      trip:tripRow?.[4] || '', badges,details, assets, designs:[...designs.values()].sort((a,b)=>a.design.localeCompare(b.design)),
      draft:false, extra:mode==='single' && row[0]>20, sent:new Map(),issue:''});
  }
  if (!namesOnly && !plans.some(p=>p.badges)) throw Error('Include at least one TripBadge or use Replace Rank Names.');
  return plans.sort((a,b)=>a.slot-b.slot);
}

function target(catalog, kit) {
  const matches = catalog.filter(({before:d}) => same(d.bulkSourceSubtype || d.Subtype,kit));
  if (matches.length !== 1) throw Error(matches.length ? 'Multiple matching kits' : 'Kit not found. Copy it to this company first.');
  const item = matches[0];
  if (!item.before.id || item.before.id.includes('/')) throw Error('Invalid template ID.');
  return item;
}

const claimed = (catalog,kit) => catalog.some(({before}) =>
  same(before.Subtype,kit) || same(before.bulkSourceSubtype,kit));

function copyForDraft(row, design, ids, qualities) {
  const identity = emptyGraphicsLink();
  while (ids.has(identity.id)) identity.id++;
  ids.add(identity.id);
  while (qualities.has(identity.qualityId)) identity.qualityId = emptyGraphicsLink().qualityId;
  qualities.add(identity.qualityId);
  // An unassigned trip on a new extra rank must never inherit kit 20's trip.
  const copy = {...row, id:identity.id,qualityId:identity.qualityId, bulkDesignId:design,
    trip_batch_image:'',trip_detail_image:'',rankNameImageUrl:''};
  for (const k of ['_key','_template','templateId','qualityStatus','qcStatus','approved','approvedBy','approvedAt'])
    delete copy[k];
  return copy;
}

function draftFields(p,scope,serial) {
  return {...INITIAL_FORM, MainType:scope.MainType, Company:scope.Company,
    SelectType:scope.SelectType, Subtype:p.kit, bulkSourceSubtype:p.kit, serial,
    Date:'', Active:false, Launched:false, templateAccess:p.source.templateAccess || 'free',
    Showcase_url:p.source.Showcase_url, ShowCaseForm:p.source.ShowCaseForm || ''};
}

export async function previewRankTrips(files, scope, company, api) {
  destination(scope);
  if (!normal(company)) throw Error('Choose a company.');
  const plans = await readPacks(files,company);
  const catalog = rankCatalog(await api.lookup(scope),scope);
  for (const p of plans) {
    try {
      p.draft = p.extra && !claimed(catalog,p.kit);
      const base = p.draft ? plans.find(q=>q.slot===20) : p;
      if (!base) throw Error('Kit 20 is required for this draft.');
      p.sourceKit = base.kit;
      const {before,pairs} = target(catalog,p.sourceKit);
      p.source = before;
      p.destinationId = before.id;
      if (p.draft) {
        if (!before.Showcase_url || base.issue) throw Error('Check kit 20 and its showcase first.');
        p.destinationId = await targetId({key:normal(p.kit),before:null},scope);
        if (catalog.some(({before:d})=>d.id===p.destinationId)) throw Error('Draft ID already in use.');
      }
      p.indices = new Map();
      for (const [i,d] of p.designs.entries()) {
        const sourceDesign = base.designs[i].design;
        if (p.draft && sourceDesign.slice(-4)!==d.design.slice(-4)) throw Error('Theme mismatch.');
        const pair = pairs.find(g => same(g.design,sourceDesign));
        if (!pair || !['left','right'].every(side => pair.slots.has(side+':image')) ||
            pair.indices.some(i => !normal(before.GraphicsLink[i].url) && !normal(before.GraphicsLink[i].backgroundVideoUrl)))
          throw Error(d.design + ' needs one unique Left and Right image pair. Check missing or duplicate IDs.');
        for (const index of pair.indices) p.indices.set(index,d);
      }
    } catch (error) { p.issue = error.message; }
  }
  return {plans,scope:{...scope},company};
}

export async function saveRankTrips({preview,api,slots,includeDrafts=false,signal,progress=()=>{},saved=()=>{}}) {
  const {plans,scope} = preview;
  destination(scope);
  const selected = plans.filter(p=>slots.has(p.slot) && !p.issue && !p.done && (!p.draft || includeDrafts===true));
  if (!selected.length) throw Error('Select an available kit.');
  const guard = () => { if (signal?.aborted) throw Error('Paused. Review the remaining kits to resume.'); };
  guard();
  const catalog = rankCatalog(await api.lookup(scope),scope);
  const seen = new Set();
  let serial = Math.max(0,...catalog.map(x=>Number(x.before.serial)||0));
  for (const p of selected) {
    const doc = target(catalog,p.sourceKit).before;
    const template = plans.find(q=>same(q.kit,p.sourceKit));
    const expected = template?.savedRecord || p.source;
    const collision = p.draft && (claimed(catalog,p.kit) ||
      catalog.some(({before})=>before.id===p.destinationId));
    if (!inScope(doc,scope) || collision || seen.has(p.destinationId) ||
        doc.id !== p.source.id || !api.matches(doc,expected))
      throw Error(p.kit + ' changed. Preview the files again.');
    seen.add(p.destinationId);
  }
  const total = selected.length;
  let current = 0;
  for (const p of selected) {
    guard();
    const report = () => progress({name:p.name,current,total,files:p.sent.size,count:p.assets.size});
    report();
    const send = async ({entry,original,key,folder}) => {
      if (p.sent.has(key)) return;
      guard();
      const storagePath = 'templates/' + p.destinationId + '/' + folder;
      const asset = original ? {blob:await entry.blob(),extension:'webp',contentType:'image/webp'} :
        await prepareAsset(entry,storagePath);
      guard();
      const uid = hex(crypto.getRandomValues(new Uint8Array(12)));
      const url = await api.put({...asset,storagePath,fileName:'bulk_' + uid + '.' + asset.extension,onProgress:()=>{}});
      if (!url) throw Error('Upload failed for ' + entry.path);
      p.sent.set(key,url);
      report();
    };
    const assets = [...p.assets.values()];
    for (let i=0;i<assets.length;i+=3) {
      guard();
      const results = await Promise.allSettled(assets.slice(i,i+3).map(send));
      const failure = results.find(x => x.status === 'rejected');
      if (failure) throw failure.reason;
    }
    guard();
    const ids = new Set(p.source.GraphicsLink.map(row=>row?.id));
    const qualities = new Set(p.source.GraphicsLink.map(row=>row?.qualityId));
    const GraphicsLink = [];
    p.source.GraphicsLink.forEach((row,index) => {
      const d = p.indices.get(index);
      if (!d) {
        if (!p.draft) GraphicsLink.push(row);
        return;
      }
      const updated = p.draft ? copyForDraft(row,d.design,ids,qualities) : {...row};
      for (const key of d.keys) {
        if (!p.sent.get(key)) throw Error('Incomplete upload of ' + d.design);
        updated[p.assets.get(key).field] = p.sent.get(key);
      }
      GraphicsLink.push(updated);
    });
    const before = p.draft ? null : p.source;
    const fields = p.draft ? {...draftFields(p,scope,++serial), GraphicsLink} : {GraphicsLink};
    if (new TextEncoder().encode(JSON.stringify({...before,...fields})).length > 920000)
      throw Error(p.kit + ' is too large to save safely.');
    p.savedRecord = await api.save(p.destinationId,before,fields);
    p.done = true;
    current++;
    saved(p);
    report();
  }
}
