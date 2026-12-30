import { prepareAsset } from './media.js';
import { buildFields, planBatch, targetId } from './plan.js';

export function createSession() {
  return { sent: new WeakMap(), prepared: new WeakMap(), checked: new WeakSet(), bytes: 0 };
}
export const actionable = (p) => p.selected && (p.uploads.length > 0 || p.rename);
const digits = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, '0')).join('');

export async function transfer({
  plans,
  scope,
  api,
  session,
  signal,
  progress = () => {},
  saved = () => {},
  prepare = prepareAsset,
}) {
  const selected = plans.filter((p) => p.selected);
  if (selected.some((p) => p.issues.length))
    throw Error('Resolve issues or deselect the affected subtypes.');
  const pending = selected.filter(actionable);
  if (!pending.length) throw Error('There is nothing new to save.');
  const assets = pending.flatMap((p) => p.uploads);
  const guard = () => {
    if (signal?.aborted) throw Error('Paused. Retry here to continue with remaining files.');
  };
  const read = async (a) => {
    try {
      return await prepare(a.entry, a.directory);
    } catch (e) {
      throw Error(a.entry.path + ' — ' + e.message);
    }
  };
  // Validate every pending asset before any write, keeping only a bounded working set.
  for (const [i, a] of assets.entries()) {
    guard();
    progress({ phase: 'Checking media', current: i, total: assets.length, path: a.entry.path });
    if (!session.checked.has(a.entry)) {
      const asset = await read(a);
      if (session.bytes + asset.blob.size <= 40 * 1024 ** 2) {
        session.prepared.set(a.entry, asset);
        session.bytes += asset.blob.size;
      }
      session.checked.add(a.entry);
    }
  }
  guard();
  const catalog = await api.lookup(scope);
  const verified = planBatch(selected, scope, catalog, new Map(selected.map((p) => [p.key, p.display])));
  const targets = [];
  let serial = Math.max(0, ...catalog.map((d) => Number(d.serial) || 0));
  for (const p of pending) {
    const fresh = verified.find((q) => q.key === p.key);
    if (
      fresh.issues.length ||
      (api.matches && !api.matches(fresh.before, p.before)) ||
      fresh.before?.id !== p.before?.id ||
      fresh.before?.Subtype !== p.before?.Subtype ||
      fresh.uploads.length !== p.uploads.length ||
      fresh.uploads.some((a, i) => a.entry !== p.uploads[i].entry)
    ) {
      throw Error(p.folder + ' changed. Use Refresh preview to check the destination again.');
    }
    const id = await targetId(p, scope);
    if (!/^[\w-]{1,128}$/.test(id)) throw Error('Invalid template ID for ' + p.folder);
    const index = p.before ? 0 : ++serial;
    // Estimate final document size up front, before the uploads.
    buildFields(p, scope, new Map(p.uploads.map((a) => [a, 'x'.repeat(200)])), index);
    targets.push({ id, p, index });
  }

  let done = 0;
  for (const { id, p, index } of targets) {
    const urls = new Map();
    for (const a of p.uploads) {
      guard();
      const storagePath = 'templates/' + id + '/' + a.directory;
      const report = (percent) =>
        progress({
          phase: 'Uploading',
          current: done + percent / 100,
          total: assets.length,
          path: a.entry.path,
        });
      report(0);
      const sent = session.sent.get(a.entry);
      let url = sent?.target === storagePath ? sent.url : null;
      if (!url) {
        const data = session.prepared.get(a.entry) || (await read(a));
        guard();
        const fileName = 'bulk_' + digits() + '.' + data.extension;
        try {
          url = await api.put({ ...data, fileName, storagePath, onProgress: report });
          if (!url) throw Error('The upload returned no URL.');
        } catch (e) {
          throw Error(a.entry.path + ' — ' + e.message);
        }
        session.sent.set(a.entry, { target: storagePath, url });
        if (session.prepared.delete(a.entry)) session.bytes -= data.blob.size;
      }
      urls.set(a, url);
      done++;
    }
    guard();
    progress({ phase: 'Saving subtype', current: done, total: assets.length, path: p.display });
    const fields = buildFields(p, scope, urls, index);
    const record = await api.save(id, p.before, fields);
    saved(record, p);
  }
  return { files: done, subtypes: targets.length };
}
