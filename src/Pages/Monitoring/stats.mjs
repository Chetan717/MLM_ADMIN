const DAY = 86400000,
  offset = 19800000;
export const dateKey = (ms) => new Date(ms + offset).toISOString().slice(0, 10);
export const start = (day) => Date.parse(day + "T00:00:00+05:30");
export function range(mode, now, from, to) {
  const today = start(dateKey(now)),
    ym = dateKey(now).slice(0, 7),
    first = start(ym + "-01");
  const end = today + DAY;
  if (mode === "month") return [first, end];
  if (mode === "past")
    return [start(dateKey(first - DAY).slice(0, 7) + "-01"), first];
  if (mode === "custom" && start(from) <= start(to) && start(to) <= today)
    return [start(from), start(to) + DAY];
  return [
    end - ({ 7: 7, 30: 30, yesterday: 2 }[mode] || 1) * DAY,
    mode === "yesterday" ? today : end,
  ];
}
export function prior([a, b], mode) {
  if (mode === "past" || mode === "month") {
    const prev = start(dateKey(a - DAY).slice(0, 7) + "-01");
    return [prev, mode === "past" ? a : Math.min(a, prev + b - a)];
  }
  return [a - (b - a), a];
}
export function build(source) {
  const account = source.USERS,
    profiles = source.MLMPROFILES,
    subs = source.SUBSCRIPTION;
  const labels = new Map(),
    memberships = new Map(),
    companies = new Set();
  for (const p of [...(profiles?.rows || []), ...(subs?.rows || [])])
    if (p.companyId && p.company && p.company !== p.companyId)
      labels.set(p.companyId, p.company);
  const label = (r) =>
    labels.get(r.companyId) || labels.get(r.company) || r.company;
  for (const p of profiles?.rows || []) {
    const co = label(p);
    if (!p.id) continue;
    if (!memberships.has(p.id)) memberships.set(p.id, new Set());
    if (co) {
      memberships.get(p.id).add(co);
      companies.add(co);
    }
  }
  const orders = (subs?.rows || []).map((r) => {
    const co = label(r);
    if (co) companies.add(co);
    return { ...r, company: co };
  });
  const users = (account?.rows || [])
    .map((r) => ({
      ...r,
      profiles: memberships.get(r.id),
      recent: Math.max(r.latest, r.joined),
    }))
    .sort((a, b) => b.recent - a.recent);
  const matched =
    profiles && account ? users.filter((u) => u.profiles).length : null;
  return {
    users,
    orders,
    matched,
    companies: [...companies].sort(),
    userReady: !!account,
    profileReady: !!profiles,
    salesReady: !!subs,
    knownJoins: users.some((u) => u.joined),
    knownDownloads: users.some((u) => u.latest),
    knownAmounts: orders.some((o) => o.amount != null),
    knownDates: orders.some((o) => o.at),
  };
}
export function summary(data, period, company = "", now = Date.now()) {
  const [a, b] = period,
    inside = (t) => t >= a && t < b;
  const userReady = data.userReady && (!company || data.profileReady);
  const users = company
    ? data.users.filter((u) => u.profiles?.has(company))
    : data.users;
  const source = company
    ? data.orders.filter((o) => o.company === company)
    : data.orders;
  const orders = source.filter((o) => inside(o.at)).sort((x, y) => y.at - x.at);
  const recent = users.filter((u) => inside(u.latest) || inside(u.joined));
  const latest = users.filter((u) => inside(u.latest));
  const salesReady =
    data.salesReady && (data.knownDates || !data.orders.length);
  const sales =
    salesReady && (data.knownAmounts || !data.orders.length)
      ? orders.reduce((v, o) => v + (o.amount || 0), 0)
      : null;
  const slots = users.filter(
    (u) => u.counterDay && inside(start(u.counterDay)) && u.slots > 0,
  );
  return {
    users,
    orders,
    recent,
    latest,
    source,
    userReady,
    salesReady,
    joined:
      userReady && data.knownJoins
        ? users.filter((u) => inside(u.joined)).length
        : null,
    downloads: userReady && data.knownDownloads ? latest.length : null,
    slots:
      userReady && users.some((u) => u.counterDay)
        ? slots.reduce((n, u) => n + u.slots, 0)
        : null,
    activity:
      userReady && (data.knownDownloads || data.knownJoins)
        ? recent.length
        : null,
    count: salesReady ? orders.length : null,
    sales,
    plans: group(orders, "plan"),
    companies: group(orders, "company"),
    active: source.filter(
      (o) =>
        o.active && !o.expired && o.start <= now && (!o.end || o.end > now),
    ).length,
    expired: source.filter((o) => o.expired || (o.end && o.end <= now)).length,
  };
}
function group(rows, field) {
  const map = new Map();
  for (const r of rows) {
    const name = r[field] || "—",
      item = map.get(name) || { name, orders: 0, value: null };
    item.orders++;
    if (r.amount != null) item.value = (item.value || 0) + r.amount;
    map.set(name, item);
  }
  return [...map.values()].sort(
    (a, b) => b.value - a.value || b.orders - a.orders,
  );
}
export function series(data, [a, b], users) {
  const step = b - a === DAY ? 3600000 : DAY * Math.ceil((b - a) / DAY / 31);
  const bins = Array.from({ length: Math.ceil((b - a) / step) }, (_, i) => ({
    at: a + i * step,
    x: 0,
    y: 0,
  }));
  function add(t, k) {
    if (t >= a && t < b) bins[Math.floor((t - a) / step)][k]++;
  }
  if (users)
    for (const u of data.users) {
      add(u.joined, "x");
      add(u.latest, "y");
    }
  else
    for (const s of data.source) {
      add(s.at, "x");
      add(s.end, "y");
    }
  return bins;
}
export const csvCell = (value) => {
  let s = String(value ?? "");
  if (/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
};

// Optional offline, anonymous daily aggregates. No per-person event data.
export function parseTotals(text) {
  const lines = text
    .trim()
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);
  if (
    lines.shift() !== "date,metric,label,count" ||
    !lines.length ||
    lines.length > 25000
  )
    throw Error("date,metric,label,count");
  const seen = new Set();
  return lines.map((line, i) => {
    const [day, key, label, n, ...extra] = line.split(",").map((s) => s.trim());
    const grouped = ["poster", "search", "issue", "template"].includes(key);
    const uid = [day, key, label].join("|");
    if (
      extra.length ||
      !/^\d{4}-\d\d-\d\d$/.test(day) ||
      !Number.isFinite(start(day)) ||
      dateKey(start(day)) !== day ||
      (!grouped &&
        ![
          "visitor",
          "active",
          "install",
          "uninstall",
          "download",
          "created",
        ].includes(key)) ||
      (grouped
        ? !label || label.length > 70 || /[<>|"]/.test(label)
        : !!label) ||
      !/^\d{1,9}$/.test(n) ||
      seen.has(uid)
    )
      throw Error("#" + (i + 2));
    seen.add(uid);
    return { at: start(day), key, label, n: Number(n) };
  });
}
export function aggregate(records, [a, b]) {
  const sums = {},
    groups = new Map();
  for (const { at, key, label, n } of records) {
    if (at < a || at >= b) continue;
    sums[key] = (sums[key] || 0) + n;
    if (label) {
      if (!groups.has(key)) groups.set(key, new Map());
      const map = groups.get(key);
      map.set(label, (map.get(label) || 0) + n);
    }
  }
  return {
    sums,
    list: (key) =>
      Array.from(groups.get(key) || []).sort((x, y) => y[1] - x[1]),
  };
}
