import { prepareAsset } from './media.js';
import { readArchive } from './zip.js';

export const rankTypes = ['Rank_Promotion', 'Rank_Promotion_B'];
const normal = (s) => String(s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const compare = (a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
const dir = 'rank-name-images';
const image = /^(.+)\.(webp|png|jpe?g)$/i;

function checkScope(s) {
  if (s.MainType !== 'MLM' || !s.Company || !rankTypes.includes(s.SelectType))
    throw Error('Choose a company and Rank Promotion type.');
}

// Keep the original row indices. A single theme may have four independent
// entries (Left + Right, still + movie). Reel layers belong to those entries.
export function rankCatalog(docs, scope) {
  checkScope(scope);
  return docs.filter(d => d.MainType === 'MLM' && d.Company === scope.Company &&
    d.SelectType === scope.SelectType).map(before => {
    const groups = new Map(), skipped = [];
    const rows = before.GraphicsLink;
    if (!Array.isArray(rows) || !rows.length) skipped.push('No graphics');
    else rows.forEach((row, i) => {
      const id = normal(row?.bulkDesignId);
      if (!id) {
        skipped.push('Entry #' + (i + 1) + ' has no design ID');
        return;
      }
      if (!groups.has(id)) groups.set(id, {
        key: JSON.stringify([before.id, id]), design: String(row.bulkDesignId).trim(),
        indices: [], slots: new Set(), invalid: false,
      });
      const g = groups.get(id);
      const side = normal(row.position);
      const slot = side + (normal(row.backgroundVideoUrl) ? ':video' : ':image');
      if (!['left', 'right'].includes(side) || g.slots.has(slot)) g.invalid = true;
      g.slots.add(slot);
      g.indices.push(i);
    });
    const pairs = [];
    for (const g of groups.values()) {
      if (g.invalid) skipped.push(g.design + ' has an invalid or duplicate side');
      else if (!['left', 'right'].every(side =>
        g.slots.has(side + ':image') || g.slots.has(side + ':video')))
        skipped.push(g.design + ' is missing Left or Right');
      else pairs.push(g);
    }
    return { before, pairs: pairs.sort((a,b) => compare(a.design, b.design)), skipped };
  }).sort((a,b) => (Number(a.before.serial) || 0) - (Number(b.before.serial) || 0) ||
    compare(String(a.before.Subtype), String(b.before.Subtype)));
}

let previewId = 0;
export function fileEntry(file) {
  if (!image.test(file.name)) throw Error('Choose a WebP, PNG or JPEG rank name image.');
  return { path: file.name, size: file.size, blob: async () => file, previewId: ++previewId };
}

function parsePath(path) {
  const parts = path.split('/');
  const match = image.exec(parts.pop());
  if (!match) {
    if (/^rank[ _-]*name(?:imageurl)?\./i.test(path.split('/').at(-1)))
      throw Error(path + ' — Use WebP, PNG or JPEG for the rank name.');
    return null;
  }
  const [subtype, design, side] = parts;
  const name = match[1];
  const rankName = /^rank[ _-]*name(?:imageurl)?$/i.test(name);
  if (!parts.length) return { subtype: name };
  if (rankName && parts.length === 1) return { subtype };
  if (rankName && (parts.length === 2 || (parts.length === 3 &&
    ['left', 'right', 'both'].includes(normal(side))))) {
    if (!normal(design)) throw Error(path + ' — Missing design ID.');
    return { subtype, design, side: normal(side) };
  }
  if (rankName) throw Error(path + ' — Check the RankName folder structure.');
  return null;
}

function matchTemplate(catalog, name) {
  const key = normal(name);
  const matches = catalog.filter(({ before }) =>
    [before.Subtype, before.bulkSourceSubtype].some(value => {
      const alias = normal(value);
      return alias && (alias === key || alias === 'rank kit ' + key);
    }));
  if (!key || matches.length !== 1)
    throw Error(name + (matches.length ? ' — Multiple matches. Choose the image on the correct row.'
      : ' — No matching rank in this company. Copy the design first or check its folder name.'));
  return matches[0];
}

async function sameFile(a, b) {
  if (a.size !== b.size || a.crc !== b.crc) return false;
  const bytes = async entry => new Uint8Array(await (await entry.blob()).arrayBuffer());
  const left = await bytes(a), right = await bytes(b);
  return left.every((value, i) => value === right[i]);
}

// Bind by the copied subtype / original bulk name, never by ZIP order, row
// order, serial number or a shared URL. An invalid batch cannot be half-staged.
export async function matchRankFiles(files, catalog) {
  const zip = files.filter(f => /\.zip$/i.test(f.name));
  if (zip.length && files.length !== 1) throw Error('Choose one ZIP or select several images together.');
  const entries = zip.length ? await readArchive(zip[0]) : files.map(fileEntry);
  if (entries.length > 5000 || entries.reduce((s,e) => s + e.size, 0) > 3072 * 1024 ** 2)
    throw Error('Split this batch into smaller packs.');
  const targets = new Map(), sides = new Map();
  let ignored = 0;
  for (const file of entries) {
    const entry = { ...file, previewId: ++previewId };
    const spec = parsePath(entry.path);
    if (!spec) { ignored++; continue; }
    const group = matchTemplate(catalog, spec.subtype);
    const pairs = spec.design
      ? group.pairs.filter(pair => normal(pair.design) === normal(spec.design))
      : group.pairs;
    if (!pairs.length) throw Error(entry.path + ' — No matching Left + Right pair. Check design IDs.');
    for (const { key } of pairs) {
      const old = targets.get(key);
      if (old) {
        // Accept old combined packs only when the two named files are identical.
        const previous = sides.get(key);
        if (['left','right'].includes(spec.side) && ['left','right'].includes(previous) &&
            previous !== spec.side && await sameFile(old, entry)) {
          sides.delete(key);
          continue;
        }
        throw Error(entry.path + ' conflicts with ' + old.path + '. Keep one image per pair.');
      }
      targets.set(key, entry);
      sides.set(key, spec.side);
    }
  }
  if (!targets.size) throw Error('No rank names found. Use Subtype/RankName.webp or Subtype/DesignID/RankName.webp.');
  return { targets, ignored };
}

export function rankPlans(catalog, targets) {
  return catalog.map(({ before, pairs }) => {
    const selected = pairs.filter(p => targets.has(p.key));
    const assets = [...new Set(selected.map(p => targets.get(p.key)))];
    return { before, selected, assets, count: selected.reduce((sum, p) => sum + p.indices.length, 0) };
  }).filter(p => p.selected.length);
}

function makeFields(plan, targets, urls) {
  const rows = plan.before.GraphicsLink.slice();
  for (const pair of plan.selected) {
    const url = urls.get(targets.get(pair.key));
    if (!url) throw Error('Missing image for ' + pair.design);
    for (const index of pair.indices) rows[index] = { ...rows[index], rankNameImageUrl: url };
  }
  const fields = { GraphicsLink: rows };
  if (new TextEncoder().encode(JSON.stringify({ ...plan.before, ...fields })).length > 980000)
    throw Error(plan.before.Subtype + ' would exceed the template size limit.');
  return fields;
}

const uniqueName = () => 'rank_' + Array.from(crypto.getRandomValues(new Uint8Array(12)),
  x => x.toString(16).padStart(2,'0')).join('') + '.webp';

export async function saveRankNames({
  docs, scope, targets, api, session, signal, progress = () => {}, saved = () => {}, prepare = prepareAsset,
}) {
  const plans = rankPlans(rankCatalog(docs, scope), targets);
  if (!plans.length || plans.reduce((n,p) => n + p.selected.length, 0) !== targets.size)
    throw Error('Review the rank names for the selected company again.');
  const guard = () => { if (signal?.aborted) throw Error('Paused. Review the remaining ranks to continue.'); };
  const total = plans.reduce((sum,p) => sum + p.assets.length, 0);
  let current = 0;
  function report(phase, path) { progress({ phase, path, current, total }); }
  async function read(entry) {
    try {
      const asset = await prepare(entry, dir);
      if (asset.contentType !== 'image/webp' || !asset.blob?.size)
        throw Error('Choose a valid rank name image.');
      return asset;
    } catch (err) {
      throw Error(entry.path + ' — ' + err.message);
    }
  }

  // Validate the entire batch before uploading. Reuse bounded prepared
  // images and already uploaded files if a connection fails during a save.
  for (const p of plans) {
    if (!/^[\w-]{8,128}$/.test(p.before.id || '')) throw Error('Invalid template ID.');
    makeFields(p, targets, new Map(p.assets.map(a => [a, 'x'.repeat(200)])));
    for (const a of p.assets) {
      guard();
      report('Checking images', a.path);
      if (!session.checked.has(a)) {
        const data = await read(a);
        if (session.bytes + data.blob.size <= 40 * 1024 ** 2) {
          session.prepared.set(a, data);
          session.bytes += data.blob.size;
        }
        session.checked.add(a);
      }
      current++;
    }
  }
  guard();
  report('Checking destination', scope.Company);
  const fresh = await api.lookup(scope);
  const freshById = new Map(rankCatalog(fresh, scope).map(g => [g.before.id, g.before]));
  for (const { before } of plans) {
    const doc = freshById.get(before.id);
    const unchanged = doc && (api.matches ? api.matches(doc, before) :
      JSON.stringify(doc) === JSON.stringify(before));
    if (!unchanged) throw Error(before.Subtype + ' changed. Refresh the ranks and review again.');
  }

  current = 0;
  for (const p of plans) {
    const storagePath = 'templates/' + p.before.id + '/' + dir;
    const urls = new Map();
    for (const a of p.assets) {
      guard();
      report('Uploading rank names', a.path);
      const sent = session.sent.get(a);
      let url = sent?.target === storagePath ? sent.url : null;
      if (!url) {
        const data = session.prepared.get(a) || await read(a);
        guard();
        url = await api.put({ ...data, storagePath, fileName: uniqueName(),
          onProgress: pct => progress({ phase: 'Uploading rank names', path: a.path,
            current: current + pct / 100, total }) });
        if (!url) throw Error('No upload URL returned for ' + a.path);
        session.sent.set(a, { target: storagePath, url });
        if (session.prepared.delete(a)) session.bytes -= data.blob.size;
      }
      urls.set(a, url);
      current++;
    }
    guard();
    report('Saving Left + Right', p.before.Subtype);
    // BulkUpload.save rechecks permissions and the entire preview inside
    // a transaction. A non-null before document always uses update, not set.
    const record = await api.save(p.before.id, p.before, makeFields(p, targets, urls));
    saved(record, p);
  }
}
