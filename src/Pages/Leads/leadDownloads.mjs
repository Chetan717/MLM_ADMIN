const day = 86400000;
export const cutoff = (now) => now - 7 * day;
export function inactive(timestamp, threshold) {
  if (timestamp == null || timestamp === "") return true;
  let ms;
  try {
    if (typeof timestamp.toMillis === "function") ms = timestamp.toMillis();
    else if (typeof timestamp.toDate === "function")
      ms = timestamp.toDate().getTime();
    else if (
      typeof timestamp === "object" &&
      (timestamp.seconds ?? timestamp._seconds) != null
    )
      ms =
        Number(timestamp.seconds ?? timestamp._seconds) * 1000 +
        Number(timestamp.nanoseconds ?? timestamp._nanoseconds ?? 0) / 1e6;
    else if (typeof timestamp === "number" || /^\d{10,13}$/.test(timestamp)) {
      ms = Number(timestamp);
      if (ms < 1e11) ms *= 1000;
    } else ms = new Date(timestamp).getTime();
  } catch {
    return false;
  }
  return Number.isFinite(ms) && ms < threshold;
}
export function days(now) {
  const ist = (ms) => new Date(ms + 19800000).toISOString().slice(0, 10);
  return { from: ist(now - 6 * day), to: ist(now) };
}
export function ranking(top, summary) {
  const total = summary?.totals?.downloads;
  if (!Array.isArray(top?.rows) || !Number.isSafeInteger(total) || total < 0)
    throw Error("No verified download total for this period.");
  const rows = top.rows
    .filter(
      (r) => r.design && Number.isSafeInteger(r.downloads) && r.downloads > 0,
    )
    .sort((a, b) => b.downloads - a.downloads)
    .slice(0, 10);
  if (rows.reduce((sum, r) => sum + r.downloads, 0) > total)
    throw Error("Records changed during refresh. Try again.");
  return {
    total,
    rows: rows.map((r) => ({ ...r, percent: (r.downloads * 100) / total })),
    limited: !!summary.capped,
    partial: !!summary.partial,
  };
}
// Scope to one authenticated owner. Cache promises too, including StrictMode remounts.
const memo = new WeakMap();
export function readTop(user, url, now = Date.now(), force = false) {
  const { from, to } = days(now),
    hit = memo.get(user);
  if (!force && hit?.to === to && hit.url === url && now - hit.at < 900000)
    return hit.promise;
  const promise = (async () => {
    const token = await user.getIdToken();
    const controller = new AbortController(),
      timeout = setTimeout(() => controller.abort(), 18000);
    try {
      const read = async (view) => {
        const query = new URLSearchParams({ view, from, to });
        const res = await fetch(url + "/monitor/v2/report?" + query, {
          headers: { Authorization: "Bearer " + token },
          cache: "no-store",
          redirect: "error",
          signal: controller.signal,
        });
        if (!res.ok)
          throw Error(
            res.status === 403
              ? "An approved Master Admin device is required."
              : "Monitoring report unavailable (" + res.status + ").",
          );
        return res.json();
      };
      const top = await read("top");
      if (!Array.isArray(top?.rows)) throw Error("Invalid ranking report.");
      if (top.rows.length === 0)
        return { rows: [], total: null, from, to, at: now };
      const summary = await read("compare");
      return { ...ranking(top, summary), from, to, at: now };
    } finally {
      clearTimeout(timeout);
    }
  })();
  memo.set(user, { to, at: now, promise, url });
  promise.catch(() => {
    if (memo.get(user)?.promise === promise) memo.delete(user);
  });
  return promise;
}
