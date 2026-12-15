import { events, pages } from "./activityCatalog.js";

const respond = (body, status = 200) => Response.json(body, {status});
const bad = () => respond({error: "Invalid activity request"}, 400);
const text = (s, limit) => typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, limit) : "";
const idOk = s => typeof s === "string" && s.length > 0 && s.length <= 180 && !s.includes("/");
const entryFields = new Set(["event", "section", "key", "detail", "amount"]);
const withTitle = new Set(["templates", "companies", "graphics", "taskmanagement"]);
function valid(row) {
  return row && Object.keys(row).every(k => entryFields.has(k)) &&
    typeof row.key === "string" && /^[a-f0-9-]{32,36}$/i.test(row.key) &&
    typeof row.event === "string" && Object.hasOwn(events, row.event) &&
    typeof row.section === "string" && Object.hasOwn(pages, row.section) &&
    (row.amount === undefined || (Number.isSafeInteger(row.amount) && row.amount >= 1 && row.amount <= 100000)) &&
    (row.detail === undefined || (typeof row.detail === "string" && row.detail.length <= 90));
}

async function append(req, db, claims) {
  if (!req.headers.get("Content-Type")?.startsWith("application/json") ||
      Number(req.headers.get("Content-Length")) > 8192) return bad();
  const raw = await req.text();
  if (raw.length > 8192) return bad();
  let rows;
  try { rows = JSON.parse(raw); } catch { return bad(); }
  if (!Array.isArray(rows) || !rows.length || rows.length > 12 || !rows.every(valid)) return bad();
  const {ownerAdminId: owner, adminId: actor} = claims;
  const name = text(claims.name, 80) || "Admin";
  const role = text(claims.role, 64) || "Admin";
  const at = Date.now();
  const writes = rows.map(row => db.prepare(
    'INSERT INTO admin_activity (owner,actor,actor_name,actor_role,logged_at,event_id,event,section,detail,amount) ' +
    'VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner,actor,event_id) DO NOTHING'
  ).bind(owner, actor, name, role, at, row.key, row.event, row.section,
    withTitle.has(row.section) ? text(row.detail, 90) : "", row.amount || 1));
  if (rows.some(r => r.event === "login" || r.event === "unlock")) {
    writes.push(db.prepare("INSERT INTO activity_people(owner,actor,name,role) VALUES(?,?,?,?) " +
      "ON CONFLICT(owner,actor) DO UPDATE SET name=excluded.name,role=excluded.role " +
      "WHERE name<>excluded.name OR role<>excluded.role").bind(owner,actor,name,role));
  }
  await db.batch(writes);
  return new Response(null, {status:204});
}

async function feed(req, db, owner) {
  const q = new URL(req.url).searchParams;
  if (q.has("people")) {
    const after = q.get("after") || "";
    if (after && !idOk(after)) return bad();
    const {results} = await db.prepare("SELECT actor,name,role FROM activity_people WHERE owner=? AND actor>? ORDER BY actor LIMIT 51")
      .bind(owner, after).all();
    return respond({items:results.slice(0,50), next:results.length > 50 ? results[49].actor : null});
  }
  const where = ["owner=?"], args = [owner];
  const actor = q.get("actor"), day = q.get("day"), before = q.get("before");
  if (actor) {
    if (!idOk(actor)) return bad();
    where.push("actor=?"); args.push(actor);
  }
  if (day) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return bad();
    const start = Date.parse(day+"T00:00:00+05:30");
    if (!Number.isFinite(start) || new Date(start + 19800000).toISOString().slice(0,10) !== day) return bad();
    where.push("logged_at>=? AND logged_at<?"); args.push(start, start+86400000);
  }
  if (before) {
    if (!/^\d{1,15}\.\d{1,15}$/.test(before)) return bad();
    where.push("(logged_at,id)<(?,?)"); args.push(...before.split(".").map(Number));
  }
  // One look-ahead row, no OFFSET / COUNT / full-table refresh.
  const {results} = await db.prepare("SELECT id,actor,actor_name AS name,actor_role AS role,logged_at AS time,event,section,detail,amount " +
    "FROM admin_activity WHERE "+where.join(" AND ")+" ORDER BY logged_at DESC,id DESC LIMIT 6").bind(...args).all();
  return respond({items: results.slice(0,5), next: results.length > 5 ? results[4].time+"."+results[4].id : null});
}

// Called only after the existing signed ID token verification. All identity,
// tenant and role data comes from verified claims, never request fields.
export async function activity(req, env, claims) {
  const denied = () => respond({error:"Activity access denied"},403);
  if (claims.panel !== "admin" || !idOk(claims.adminId) || !idOk(claims.ownerAdminId) ||
      !["owner","subuser"].includes(claims.actorType)) return denied();
  if (req.method === "POST") return append(req, env.DB, claims);
  if (claims.actorType !== "owner" || claims.role !== "Master Admin" ||
      claims.ownerAdminId !== claims.adminId) return denied();
  if (req.method !== "GET") return respond({error:"Method not allowed"},405);
  return feed(req, env.DB, claims.ownerAdminId);
}
