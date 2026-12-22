// In-memory projection only. The existing Admin report loader is the sole producer.
// No customer names, devices or mobiles in browser storage.
export const TTL = 15 * 60 * 1000;
const slots = new WeakMap();
const empty = Object.freeze({});
const listeners = new Set();
export function watch(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function snapshot(session) {
  return slots.get(session)?.value || empty;
}
export function capture(session, kind, rows) {
  if (
    !session ||
    !["USERS", "LEAD_USERS", "MLMPROFILES", "SUBSCRIPTION"].includes(kind)
  )
    return;
  const master =
    session.actorType === "owner" &&
    session.role === "Master Admin" &&
    session.id &&
    session.id === session.ownerAdminId;
  const access = (tab) => !!master || session.assigntab?.includes(tab);
  if (!access("dashboard")) return;
  if (kind !== "SUBSCRIPTION" && !(access("leads") || access("userdashboard")))
    return;
  const key = kind === "LEAD_USERS" ? "USERS" : kind;
  let cell = slots.get(session);
  if (!cell) {
    cell = { value: empty, timers: {} };
    slots.set(session, cell);
  }
  clearTimeout(cell.timers[key]);
  const at = Date.now();
  const safe = rows.map((r) =>
    project(key, r, access("leads") || access("userdashboard")),
  );
  cell.value = { ...cell.value, [key]: { at, rows: safe } };
  cell.timers[key] = setTimeout(() => {
    const copy = { ...cell.value };
    delete copy[key];
    cell.value = copy;
    listeners.forEach((fn) => fn());
  }, TTL);
  cell.timers[key].unref?.();
  listeners.forEach((fn) => fn());
}
const clean = (v) =>
  typeof v === "string" || typeof v === "number"
    ? String(v).trim().slice(0, 96)
    : "";
const phone = (v) => {
  const s = clean(v)
    .replace(/[^0-9]/g, "")
    .replace(/^91(?=\d{10}$)/, "");
  return /^\d{10}$/.test(s) ? s : "";
};
export function instant(v) {
  if (v == null || v === "") return 0;
  const n =
    typeof v?.toMillis === "function"
      ? v.toMillis()
      : typeof v === "object" && Number.isFinite(v.seconds)
        ? v.seconds * 1000
        : typeof v === "number"
          ? v
          : typeof v === "string" && /^\d{10,13}$/.test(v)
            ? Number(v)
            : new Date(v).getTime();
  const ms = n > 0 && n < 1e11 ? n * 1000 : n;
  return Number.isFinite(ms) && ms > 0 && ms < 8640000000000000 ? ms : 0;
}
function project(kind, r, details) {
  const id = details ? phone(r.mobileNo || r.mobile || r.phone) : "";
  if (kind === "USERS")
    return {
      id,
      name: clean(r.name),
      joined:
        instant(r.createdAt) || instant(r.joinDate) || instant(r.registeredAt),
      latest: instant(r.lastDownloadAt),
      counterDay: clean(r.dailyDownloadDate),
      slots: Math.max(0, Math.trunc(Number(r.dailyDownloadCount) || 0)),
    };
  if (kind === "MLMPROFILES")
    return {
      id,
      company: clean(r.companyName) || clean(r.companyId),
      companyId: clean(r.companyId),
    };
  const fee = Number(r.PaymentAmount),
    refund = Number(r.refundedPaise || 0);
  return {
    id,
    company: clean(r.company) || clean(r.companyName) || clean(r.companyId),
    companyId: clean(r.companyId),
    plan: clean(r.plan) || clean(r.planType),
    at: instant(r.PurchaseAt),
    start: instant(r.startdate),
    end: instant(r.expirydate || r.expiryDate),
    active: r.Active === true,
    expired: r.Expire === true || r.Active === false,
    amount:
      r.PaymentAmount != null &&
      r.PaymentAmount !== "" &&
      Number.isFinite(fee) &&
      Number.isFinite(refund)
        ? Math.max(0, Math.round(fee * 100) - refund) / 100
        : null,
  };
}
