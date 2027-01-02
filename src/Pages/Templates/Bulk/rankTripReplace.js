// Existing templates only. Stage every requested layer before a single kit save.
import { readArchive } from './zip.js';
import { prepareAsset } from './media.js';
import { checkScope, inScope, normal } from './plan.js';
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
  const custom = mode === 'custom';
  if (!['two','single','custom'].includes(mode)) throw Error('Choose an upload format.');
  if (!globalThis.crypto?.subtle) throw Error('Open Admin on HTTPS to verify the files.');
  if (mode === 'two') {
    await verify(rank,rankPacks,company,'Rank Name');
    await verify(trip,tripPacks,company,'Trip Badge');
  } else if (!custom) await verify(combined,combinedPacks,company,'combined');
  else if (!combined?.size || combined.size > limit) throw Error('Choose one custom ZIP up to 128 MB.');
  const kits = new Map();
  let size = 0;
  for (const file of mode === 'two' ? [rank,trip] : [combined]) {
    for (const entry of await readArchive(file)) {
      size += entry.size;
      if (size > 2 * limit) throw Error('Use a smaller batch of images.');
      putEntry(kits,entry,mode === 'two' ? null : company);
    }
  }
  if (!kits.size) throw Error('This ZIP contains no artwork.');
  const ranks = rankPacks.find(p => same(p.company,company));
  const trips = tripPacks.find(p => same(p.company,company));
  if (!custom && (!trips || !ranks || kits.size !== ranks.rows.length))
    throw Error('Missing company rank or trip mapping.');
  const plans = [];
  for (const group of kits.values()) {
    const {kit, designs} = group;
    const row = !custom && ranks.rows.find(r => same(r[1],kit));
    const tripRow = !custom && trips.rows.find(r => same(r[1],kit));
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
      sent:new Map(),issue:''});
  }
  if (!plans.some(p=>p.badges)) throw Error('Include at least one TripBadge or use Replace Rank Names.');
  return plans.sort((a,b)=>a.slot-b.slot);
}

function target(catalog, kit) {
  const matches = catalog.filter(({before:d}) => same(d.bulkSourceSubtype || d.Subtype,kit));
  if (matches.length !== 1) throw Error(matches.length ? 'Multiple matching kits' : 'Kit not found. Copy it to this company first.');
  const item = matches[0];
  if (!item.before.id || item.before.id.includes('/')) throw Error('Invalid template ID.');
  return item;
}

export async function previewRankTrips(files, scope, company, api) {
  destination(scope);
  if (!normal(company)) throw Error('Choose a company.');
  const plans = await readPacks(files,company);
  const catalog = rankCatalog(await api.lookup(scope),scope);
  for (const p of plans) {
    try {
      const {before,pairs} = target(catalog,p.kit);
      p.source = before;
      p.indices = new Map();
      for (const d of p.designs) {
        const pair = pairs.find(g => same(g.design,d.design));
        if (!pair || !['left','right'].every(side => pair.slots.has(side+':image')) ||
            pair.indices.some(i => !normal(before.GraphicsLink[i].url) && !normal(before.GraphicsLink[i].backgroundVideoUrl)))
          throw Error(d.design + ' needs one unique Left and Right image pair. Check missing or duplicate IDs.');
        for (const index of pair.indices) p.indices.set(index,d);
      }
    } catch (error) { p.issue = error.message; }
  }
  return {plans,scope:{...scope},company};
}

export async function saveRankTrips({preview,api,slots,signal,progress=()=>{},saved=()=>{}}) {
  const {plans,scope} = preview;
  destination(scope);
  const selected = plans.filter(p=>slots.has(p.slot) && !p.issue && !p.done);
  if (!selected.length) throw Error('Select an available kit.');
  const guard = () => { if (signal?.aborted) throw Error('Paused. Review the remaining kits to resume.'); };
  guard();
  const catalog = rankCatalog(await api.lookup(scope),scope);
  const seen = new Set();
  for (const p of selected) {
    const doc = target(catalog,p.kit).before;
    if (!inScope(doc,scope) || seen.has(doc.id) || doc.id !== p.source.id || !api.matches(doc,p.source))
      throw Error(p.kit + ' changed. Preview the files again.');
    seen.add(doc.id);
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
      const storagePath = 'templates/' + p.source.id + '/' + folder;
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
    const GraphicsLink = p.source.GraphicsLink.map((row,index) => {
      const d = p.indices.get(index);
      if (!d) return row;
      const updated = {...row};
      for (const key of d.keys) {
        if (!p.sent.get(key)) throw Error('Incomplete upload of ' + d.design);
        updated[p.assets.get(key).field] = p.sent.get(key);
      }
      return updated;
    });
    if (new TextEncoder().encode(JSON.stringify({...p.source,GraphicsLink})).length > 920000)
      throw Error(p.kit + ' is too large to save safely.');
    await api.save(p.source.id,p.source,{GraphicsLink});
    p.done = true;
    current++;
    saved(p);
    report();
  }
}
