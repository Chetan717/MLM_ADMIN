import test from 'node:test';
import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import { rankCatalog, matchRankFiles, rankPlans, saveRankNames } from '../src/Pages/Templates/Bulk/rankNameReplace.js';
import { createSession } from '../src/Pages/Templates/Bulk/transfer.js';

const scope = { MainType: 'MLM', Company: 'target', SelectType: 'Rank_Promotion' };
function rank(id, count = 1) {
  const GraphicsLink = [];
  for (let n = 1; n <= count; n++) {
    for (const position of ['left', 'RIGHT']) for (const movie of [false, true]) {
      const key = GraphicsLink.length;
      GraphicsLink.push({
        id: key, qualityId: 'q' + key, bulkDesignId: id + '-' + n, position,
        rankNameImageUrl: 'shared', url: 'bg', nameImageUrl: 'name',
        backgroundVideoUrl: movie ? 'movie' : '', reelBackgroundVideoUrl: movie ? 'reel' : '',
        reelBackgroundUrl: 'poster', mute_footer: 'footer', mute_income: 'badge', bannerId: 'banner', trip_batch_image: 'trip', trip_detail_image: 'details', extra: { key },
      });
    }
  }
  return { ...scope, id: 'copied_' + id, serial: 1, templateAccess: 'premium', Active: true,
    Subtype: 'RANK KIT ' + id, GraphicsLink };
}
const file = name => new File(['a'], name);

// Store-only test ZIP. CRC values below are for the single bytes "a" and "b".
function zip(paths) {
  const local = [], central = [];
  let offset = 0;
  for (const path of paths) {
    const [name, data = 'a'] = Array.isArray(path) ? path : [path];
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50);
    h.writeUInt16LE(20, 4);
    h.writeUInt32LE(data === 'a' ? 0xe8b7be43 : 0x71beeff9, 14);
    h.writeUInt32LE(1, 18);
    h.writeUInt32LE(1, 22);
    h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50);
    h.copy(c, 6, 4);
    c.writeUInt32LE(offset, 42);
    local.push(h, name, data);
    central.push(c, name);
    offset += h.length + name.length + 1;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(paths.length, 8);
  end.writeUInt16LE(paths.length, 10);
  end.writeUInt32LE(new Blob(central).size, 12);
  end.writeUInt32LE(offset, 16);
  return new File([...local, ...central, end], 'ranks.zip');
}

async function stage(docs, files, destination = scope) {
  const catalog = rankCatalog(docs, destination);
  const { targets } = await matchRankFiles(files, catalog);
  const writes = [], uploads = [];
  const api = {
    lookup: async s => { assert.deepEqual(s, destination); return structuredClone(docs); },
    matches: (a, b) => { assert.deepEqual(a, b); return true; },
    put: async asset => { uploads.push(asset); return 'new-' + uploads.length; },
    save: async (id, before, fields) => {
      assert.equal(before, docs.find(d => d.id === id));
      assert.deepEqual(Object.keys(fields), ['GraphicsLink']);
      writes.push({ ...before, ...fields });
      return writes.at(-1);
    },
  };
  const prepare = async entry => ({ blob: await entry.blob(), contentType: 'image/webp' });
  const options = { docs, scope: destination, targets, api, session: createSession(), prepare };
  return { options, writes, uploads, plans: rankPlans(catalog, targets) };
}

test('one rank image updates 10 designs, both sides and both media, without changing any other field', async () => {
  const target = rank('BRONZE', 10);
  const docs = [target, { ...target, Company: 'demo', id: 'demo_source' },
    { ...target, SelectType: 'Rank_Promotion_B', id: 'other_type' }, { ...target, MainType: 'General', id: 'general_copy' }];
  const original = structuredClone(docs);
  const { options, writes, uploads, plans } = await stage(docs, [file('bronze.PNG')]);
  assert.deepEqual(plans.map(p => [p.count, p.assets.length]), [[40, 1]]);
  await saveRankNames(options);
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].storagePath, 'templates/copied_BRONZE/rank-name-images');
  assert.match(uploads[0].fileName, /^rank_[a-f0-9]+\.webp$/);
  assert.deepEqual(writes, [{ ...target, GraphicsLink: target.GraphicsLink.map(row =>
    ({ ...row, rankNameImageUrl: 'new-1' })) }]);
  assert.deepEqual(docs, original);
  await assert.rejects(saveRankNames({ ...options, scope: { ...scope, Company: 'demo' } }));
  assert.equal(writes.length, 1);
});

test('Rank Promotion B matches a renamed copy by old folder and only updates the chosen theme', async () => {
  const type = { ...scope, SelectType: 'Rank_Promotion_B' };
  const d = { ...rank('GOLD', 2), ...type, Subtype: 'Executive', bulkSourceSubtype: 'RANK KIT GOLD' };
  d.GraphicsLink.reverse();
  const { options, writes } = await stage([d], [zip(['RANK KIT GOLD/gold-2/RankName.webp'])], type);
  await saveRankNames(options);
  assert.deepEqual(writes[0].GraphicsLink, d.GraphicsLink.map(row =>
    row.bulkDesignId === 'GOLD-2' ? { ...row, rankNameImageUrl: 'new-1' } : row));
});

test('unknown, ambiguous or overlapping assignments cannot be silently applied', async () => {
  const d = rank('GOLD');
  const copy = { ...d, id: 'extra_copy', Subtype: 'Senior', bulkSourceSubtype: d.Subtype };
  await assert.rejects(stage([d], [file('Gold.png'), file('Missing.png')]), /No matching/);
  await assert.rejects(stage([d, copy], [file('RANK KIT GOLD.webp')]), /Multiple/);
  await assert.rejects(stage([d], [zip(['Gold/RankName.png', 'Gold/GOLD-1/RankName.png'])]), /conflict/i);
  await assert.rejects(stage([d], [zip(['Gold/GOLD-9/RankName.png'])]), /No matching/);
  assert.throws(() => rankCatalog([d], { ...scope, Company: '' }));
  assert.throws(() => rankCatalog([d], { ...scope, SelectType: 'Festival' }));
});

test('manual, missing-side and duplicate slots stay intact alongside a valid pair', async () => {
  const d = rank('GOLD', 3);
  d.GraphicsLink.splice(10, 2);
  d.GraphicsLink.push({ ...d.GraphicsLink[4] }, { position: 'left' });
  const [g] = rankCatalog([d], scope);
  assert.deepEqual(g.pairs.map(p => p.design), ['GOLD-1']);
  assert.equal(g.skipped.length, 3);
  const { options, writes } = await stage([d], [file('Gold.jpg')]);
  await saveRankNames(options);
  assert.deepEqual(writes[0].GraphicsLink.slice(4), d.GraphicsLink.slice(4));
});

test('legacy Left + Right ZIP files must match and other layers never upload', async () => {
  const left = 'Gold/GOLD-1/Left/RankName.webp', right = 'Gold/GOLD-1/Right/RankName.webp';
  const docs = [rank('GOLD')];
  const { options, uploads } = await stage(docs, [zip([left, right, 'Gold/GOLD-1/Left/Background.webp'])]);
  await saveRankNames(options);
  assert.equal(uploads.length, 1);
  await assert.rejects(stage(docs, [zip([left, [right, 'b']])]), /conflict/i);
});

test('invalid media, stale preview or pause stop the entire batch before any writes', async () => {
  const { options, writes, uploads } = await stage([rank('A'), rank('B')], [file('A.webp'), file('B.png')]);
  await assert.rejects(saveRankNames({ ...options, prepare: e => e.path === 'B.png'
    ? Promise.reject(Error('bad image')) : options.prepare(e) }), /bad image/);
  await assert.rejects(saveRankNames({ ...options, signal: AbortSignal.abort() }), /Paused/);
  options.api.matches = d => d.id !== 'copied_B';
  await assert.rejects(saveRankNames(options), /changed/);
  assert.deepEqual([uploads.length, writes.length], [0, 0]);
});

test('partial retry saves only pending ranks and reuses the uploaded image', async () => {
  const { options, writes, uploads } = await stage([rank('A'), rank('B')], [file('A.webp'), file('B.webp')]);
  const remaining = new Map(options.targets);
  options.saved = (_, plan) => plan.selected.forEach(p => remaining.delete(p.key));
  const save = options.api.save;
  options.api.save = (...args) => { if (args[0] === 'copied_B') throw Error('connection lost'); return save(...args); };
  await assert.rejects(saveRankNames(options), /connection lost/);
  assert.equal(remaining.size, 1);
  options.api.save = save;
  await saveRankNames({ ...options, targets: remaining });
  assert.deepEqual(writes.map(d => d.id), ['copied_A', 'copied_B']);
  assert.equal(uploads.length, 2);
  assert.equal(remaining.size, 0);
});

test('a 20-rank ZIP matches 200 themes by ID even when the files are out of order', async () => {
  const docs = Array.from({ length: 20 }, (_, i) => rank('LEVEL' + (i + 1), 10));
  const paths = docs.flatMap(d => d.GraphicsLink.filter((_, i) => i % 4 === 0)
    .map(row => d.Subtype + '/' + row.bulkDesignId + '/RankName.png'));
  const { options, writes, uploads, plans } = await stage(docs, [zip(paths.reverse())]);
  assert.equal(plans.length, 20);
  assert.equal(plans.reduce((sum,p) => sum + p.count, 0), 800);
  const mapping = new Map();
  options.prepare = async entry => ({ blob: await entry.blob(), contentType: 'image/webp', path: entry.path });
  const put = options.api.put;
  options.api.put = async asset => {
    const url = await put(asset);
    mapping.set(asset.path, url);
    return url;
  };
  await saveRankNames(options);
  assert.equal(uploads.length, 200);
  assert.equal(writes.length, 20);
  for (const [i, doc] of writes.entries()) {
    assert.deepEqual(doc, { ...docs[i], GraphicsLink: docs[i].GraphicsLink.map(row => ({
      ...row, rankNameImageUrl: mapping.get(doc.Subtype + '/' + row.bulkDesignId + '/RankName.png'),
    })) });
  }
});
