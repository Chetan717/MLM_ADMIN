// No persistent storage. A different login or permission set invalidates even unfinished reads.
export function createWindow({ ttl = 45000, now = Date.now, max = 75000 } = {}) {
  const values = new Map(), active = new Map();
  let owner;
  function reset() {
    for (const v of values.values()) clearTimeout(v.timer);
    values.clear();
    active.clear();
    owner = undefined;
  }
  function invalidate(key) {
    clearTimeout(values.get(key)?.timer);
    values.delete(key);
    active.delete(key);
  }
  function write(key, rows) {
    if (!owner || rows.length > max) return;
    clearTimeout(values.get(key)?.timer);
    const timer = setTimeout(() => values.delete(key), ttl);
    timer.unref?.();
    values.set(key, { rows, timer, until: now() + ttl });
  }
  function get(scope, key, load, { force = false, transient = false } = {}) {
    if (scope !== owner) { reset(); owner = scope; }
    if (active.has(key)) return active.get(key);
    const hit = values.get(key);
    if (!force && hit?.until > now()) return Promise.resolve(hit.rows);
    invalidate(key);
    const stillCurrent = () => active.get(key) === result && scope === owner;
    const result = Promise.resolve().then(() => load(stillCurrent)).then(rows => {
      if (!stillCurrent()) throw Error("Admin session or data changed. Refresh this view.");
      if (!transient) write(key, rows);
      return rows;
    }).finally(() => { if (stillCurrent()) active.delete(key); });
    active.set(key, result);
    return result;
  }
  return { get, reset, invalidate };
}
export const reportWindow = createWindow();

export async function readPages(read, current, project, size = 750) {
  const rows = [];
  let cursor;
  for (;;) {
    if (!current()) throw Error("Admin report expired");
    const docs = await read(cursor, size);
    if (!current()) throw Error("Admin report expired");
    if (docs.length && docs[docs.length-1].id === cursor) throw Error("Repeated page");
    for (const d of docs) rows.push(project(d.id, d.data()));
    if (docs.length < size) return rows;
    cursor = docs[docs.length-1].id;
  }
}

export function phoneKeys(value) {
  const digits=String(value).replace(/[\s()+-]/g,"").replace(/^91(?=\d{10}$)/,"");
  if (!/^[6-9]\d{9}$/.test(digits)) return [];
  return [digits, Number(digits), "91"+digits, Number("91"+digits), "+91"+digits, "+91 "+digits];
}
