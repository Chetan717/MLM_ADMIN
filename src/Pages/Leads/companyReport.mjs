// The WebApp locks a single company after profile creation. Match that profile
// first, then the last verified selection, then unambiguous legacy evidence.
const clean = value => (typeof value === "string" || typeof value === "number")
  ? String(value).normalize("NFKC").trim().replace(/\s+/g, " ") : "";
const first = (...values) => values.map(clean).find(Boolean) || "";
export const fold = value => clean(value).toLocaleLowerCase("en-IN");
export const byName = new Intl.Collator("en-IN", { numeric: true, sensitivity: "base" });
const unknownLabel = "Company not recorded";
function phoneOf(row) {
  for (const v of [row.mobileNo, row.mobile, row.phone]) {
    const match = clean(v).replace(/[\s().-]/g,"").match(/^(?:\+?91|0)?([6-9]\d{9})$/);
    if (match) return match[1];
  }
  return "";
}

// null = no event. NaN = a value exists but its time cannot be verified.
function millis(t) {
  if (t == null || (typeof t === "string" && !t.trim())) return null;
  try {
    let n;
    if (typeof t.toMillis === "function") n = t.toMillis();
    else if (typeof t.toDate === "function") n = t.toDate().getTime();
    else if (t instanceof Date) n = t.getTime();
    else if ((t.seconds ?? t._seconds) != null)
      n = Number(t.seconds ?? t._seconds) * 1000 + Number(t.nanoseconds ?? t._nanoseconds ?? 0) / 1e6;
    else if (typeof t === "number" || /^\d{10,13}$/.test(clean(t)))
      n = Number(t) * (Number(t) < 1e11 ? 1000 : 1);
    else if (typeof t === "string" && /^\d{4}-\d\d-\d\d/.test(t)) n = Date.parse(t);
    return Number.isFinite(n) && n > 0 && n <= 8640000000000000 ? Math.floor(n) : NaN;
  } catch { return NaN; }
}

function generalPlan(r) {
  return /^(?:all|app|global)$/i.test(clean(r.scope)) ||
    /^(?:all|global|app)$/i.test(idOf(r)) ||
    /^(?:mlm\s*live|all companies|all|general|global)$/i.test(nameOf(r));
}
const idOf = r => first(r?.companyId, r?.company_id, r?.company?.id);
const nameOf = r => first(r?.companyName, r?.company_name, r?.company?.name, r?.company);
function resolver(directory, profiles, plans, users) {
  const names = new Map(), ids = new Map();
  function add(id, name) {
    if (!id || !name || /^(?:—|-|null|undefined|n\/a)$/i.test(name)) return;
    if (!names.has(id)) names.set(id, name);
    const label = fold(name);
    if (!ids.has(label)) ids.set(label, id);
    else if (ids.get(label) !== id) ids.set(label, null);
  }
  for (const row of directory) add(first(row._id, row.id), first(row.name, row.companyName));
  for (const row of profiles) add(idOf(row), nameOf(row));
  for (const row of users) add(idOf(row), nameOf(row));
  // A lead report need not load a separate company directory.
  for (const row of plans) if (!generalPlan(row)) add(idOf(row), nameOf(row));
  return (r, plan = false) => {
    let id = idOf(r);
    let name = nameOf(r);
    if (plan && generalPlan(r)) return null;
    if (/^(?:—|-|null|undefined|n\/a)$/i.test(name)) name = "";
    if (!id && !name) return null;
    if (!id && names.has(name)) id = name;
    if (!id) id = ids.get(fold(name));
    if (id === null) return null; // One label used by different companies.
    name = names.get(id) || name || id;
    return { key: id ? "id/" + id : "name/" + fold(name), name };
  };
}
function bucket(key, name) {
  return { key, name, users: [], total: 0, created: 0, pending: 0, downloaded: 0,
    never: 0, invalid: 0, last: null };
}
function append(group, row) {
  group.users.push(row);
  group.total++;
  group[row.profile ? "created" : "pending"]++;
  group[row.status]++;
  if (row.last > group.last) group.last = row.last;
}
function timeOf(row) {
  return Math.max(millis(row?.updatedAt) || 0, millis(row?.createdAt) || 0);
}
function score(row) { return Number(!!idOf(row)) + Number(!!nameOf(row)); }
function preferred(row, old) {
  return !old || score(row) > score(old) || (score(row) === score(old) && timeOf(row) > timeOf(old));
}
const orderPeople = (a,b) => (b.last || 0) - (a.last || 0) ||
  byName.compare(a.name, b.name);

// Both dashboards use the same single-company assignment and deduplication.
// The full phone is used only for the in-memory join, never returned in a report.
export function* registeredPeople({ users = [], profiles = [], directory = [], plans = [] }) {
  const resolve = resolver(directory, profiles, plans, users);
  const profileByPhone = new Map(), planByPhone = new Map(), people = new Map();
  for (const p of profiles) {
    const k = phoneOf(p);
    if (k && preferred(p, profileByPhone.get(k))) profileByPhone.set(k, p);
  }
  for (const p of plans) {
    const k = phoneOf(p), company = resolve(p, true);
    if (!k || !company) continue;
    if (!planByPhone.has(k)) planByPhone.set(k, company);
    else if (planByPhone.get(k)?.key !== company.key) planByPhone.set(k, null);
  }
  // Only registered accounts enter totals. Never join on empty or invalid numbers.
  for (const [index, u] of users.entries()) {
    const mobile = phoneOf(u);
    const id = mobile || (u._id ? "doc/" + u._id : "row/" + index);
    const person = people.get(id) || { id, mobile, name:"", last:null, invalid:false };
    person.name ||= first(u.name, u.fullName);
    const owner = typeof u.referredByMteam === "string" || typeof u.referredByMteam === "number"
      ? String(u.referredByMteam).trim() : "";
    if (owner && person.owner && owner !== person.owner) person.conflict = true;
    person.owner ||= owner;
    const last = millis(u.lastDownloadAt);
    if (Number.isNaN(last)) person.invalid = true;
    if (last > person.last) person.last = last;
    const at = millis(u.bannerCompanyAt) || 0;
    if ((at || clean(u.bannerCompanyId)) && (!person.choice || at > person.choice.at))
      person.choice = { at, company: resolve({ companyId: u.bannerCompanyId }) };
    if (preferred(u, person.legacy)) person.legacy = u;
    people.set(id, person);
  }
  for (const person of people.values()) {
    const { mobile, last, choice } = person;
    const p = profileByPhone.get(mobile);
    const primary = resolve(p);
    const legacy = resolve(person.legacy);
    const plan = planByPhone.get(mobile);
    const company = primary || (choice ? choice.company : legacy || plan);
    const source = primary ? "Profile" : choice?.company ? "Selection" : choice ? "" :
      legacy ? "Account" : plan ? "Plan" : "";
    const row = { suffix: mobile.slice(-4), name: first(person.name, p?.fullName, p?.name) || "Unnamed user",
      company: company?.name || unknownLabel, source, profile: !!p, last,
      status: last ? "downloaded" : person.invalid ? "invalid" : "never" };
    yield { row, mobile, profileCompany:p?.companyName, companyKey:company?.key || "unknown", member:person.owner, conflict:!!person.conflict };
  }
}

export function companyReport(input) {
  const groups = new Map(), all = bucket("all", "All registered users");
  const unknown = bucket("unknown", unknownLabel);
  let fromPlan = 0;
  for (const {row,companyKey} of registeredPeople(input)) {
    if (row.source === "Plan") fromPlan++;
    let group = unknown;
    if (companyKey !== "unknown") {
      if (!groups.has(companyKey)) groups.set(companyKey, bucket(companyKey, row.company));
      group = groups.get(companyKey);
    }
    append(group, row);
    append(all, row);
  }
  const companies = Array.from(groups.values()).sort((a,b) =>
    b.total - a.total || byName.compare(a.name,b.name) || a.key.localeCompare(b.key));
  companies.forEach((group,i) => { group.rank = i + 1; });
  all.users.sort(orderPeople);
  // All views share the same small, display-only records.
  for (const group of [unknown, ...companies]) group.users.sort(orderPeople);
  return { all, companies, unknown, fromPlan };
}

export function matchingPeople(group, metric, query, oldest = false) {
  const term = fold(query);
  const rows = group.users.filter(p => {
    if (metric === "created" && !p.profile || metric === "pending" && p.profile) return false;
    if (!["total","created","pending"].includes(metric) && metric !== p.status) return false;
    return !term || fold(p.name).includes(term) || fold(p.company).includes(term) ||
      (/^\d{1,4}$/.test(term) && p.suffix.includes(term));
  });
  if (oldest) rows.sort((a,b)=>(a.last || Infinity) - (b.last || Infinity));
  return rows;
}

// Every view and export uses the unfiltered group size, even during a user search.
export function percentOf(value, total) {
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(value) || value <= 0) return "0%";
  return Math.min(100, Math.round(value * 1000 / total) / 10) + "%";
}

// Keep the labels and masking identical in the screen and its downloads.
export const metricLabels = {
  total: ["Total users", "कुल यूज़र"], created: ["Profile created", "प्रोफाइल बनी"],
  pending: ["No profile", "प्रोफाइल नहीं बनी"], downloaded: ["Downloaded", "डाउनलोड किया"],
  never: ["Never downloaded", "कभी डाउनलोड नहीं किया"], invalid: ["Invalid date", "अमान्य तारीख"]
};
export function maskedMobile(person) {
  return person.suffix ? "+91 •••••• " + person.suffix : "—";
}

// Both reports normalize registered accounts and Firestore dates identically.
export { phoneOf, millis };
