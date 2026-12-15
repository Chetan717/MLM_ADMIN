// Browser tokens can only report presence for their own approved session.
// All registration, access changes and listing originate from Admin Functions.
const reply = (body,status=200) => Response.json(body,{status});
const forbidden = () => reply({error:"Device access required"},403);
const stale = () => reply({error:"Device changed. Refresh and retry."},409);
const lease = 180000;
const hex = x => typeof x === "string" && /^[a-f0-9]{32}$/.test(x);
const validId = x => typeof x === "string" && !!x && x.length <= 256 && !x.includes("/");
const master = (x) => x.actor === x.owner && x.role === "Master Admin";
const states = ["allowed","denied","pending"];
const identity = "owner=? AND actor=? AND device=?";
const active = identity+" AND uid=? AND access='allowed' AND expires>?";
const fields = p => [p.owner,p.actor,p.device];
const time = () => Date.now();

export async function hasDevice(db,c) {
  if (!hex(c.adminDevice) || !c.ownerAdminId || !c.adminId || !c.sub) return false;
  return !!await db.prepare("SELECT 1 FROM admin_devices WHERE "+active)
    .bind(c.ownerAdminId,c.adminId,c.adminDevice,c.sub,time()).first();
}

export async function pulse(req,db,c) {
  if (req.method!=="POST" || c.panel!=="admin" || !hex(c.adminDevice) ||
      !c.ownerAdminId || !c.adminId || !c.sub) return forbidden();
  const now=time();
  const args=[c.ownerAdminId,c.adminId,c.adminDevice,c.sub,now];
  // Frequent tabs share a lease. The time columns aren't indexed.
  const changed=await db.prepare("UPDATE admin_devices SET online=CASE WHEN seen<=? THEN ? ELSE online END,"+
    " offline=CASE WHEN seen<=? THEN seen+? ELSE offline END,seen=? WHERE "+active+
    " AND seen<=? RETURNING id")
    .bind(now-lease,now,now-lease,lease,now,...args,now-60000).first();
  if (!changed && !await hasDevice(db,c)) return forbidden();
  return new Response(null,{status:204});
}

export function publicDevice(row,now,currentUid) {
  const {uid,seen,expires,offline,...item}=row;
  const end=uid && seen ? Math.min(expires,seen+lease) : 0;
  const live=row.access==="allowed" && end>now;
  return {...item,live,hasSession:!!uid && expires>now,current:uid===currentUid,offline:!live && end ? end : offline};
}

async function page(db,p) {
  const {before,filter}=p;
  if ((before!=null && (!Number.isSafeInteger(before)||before<=0)) || (filter && !states.includes(filter))) return stale();
  const args=[p.owner];
  let where="owner=?";
  if (filter) { where+=" AND access=?"; args.push(filter); }
  if (before) { where+=" AND id<?"; args.push(before); }
  const {results}=await db.prepare("SELECT id,device,name,role,label,access,requested,revision,online,offline,uid,seen,expires FROM admin_devices WHERE "+where+
    " ORDER BY id DESC LIMIT 6").bind(...args).all();
  const now=time();
  return reply({items:results.slice(0,5).map(r=>publicDevice(r,now,p.uid)),next:results.length>5?results[4].id:null,now});
}

export async function internalDevice(req,env) {
  if (req.method!=="POST" || !env.DEVICE_GATE_KEY || env.DEVICE_GATE_KEY.length<32 ||
      req.headers.get("Authorization")!=="Bearer "+env.DEVICE_GATE_KEY) return forbidden();
  const p=await req.json();
  if (!p || !validId(p.owner)||!validId(p.actor)||!hex(p.device)) return forbidden();
  const db=env.DB, now=time(), args=fields(p);
  if (p.op==="register") {
    if (!p.name || !p.role || !p.label) return forbidden();
    const read=()=>db.prepare("SELECT id,access,revision,uid,online FROM admin_devices WHERE "+identity).bind(...args).first();
    let row=await read();
    if (!row) {
      await db.prepare("INSERT INTO admin_devices(owner,actor,device,name,role,label,requested) VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,actor,device) DO NOTHING")
        .bind(...args,p.name,p.role,p.label,now).run();
      row=await read();
    }
    return reply(row);
  }
  if (!/^panel_[a-f0-9]{48}$/.test(p.uid)) return forbidden();
  if (p.op==="activate") {
    if (!Number.isSafeInteger(p.expires) || p.expires<=now || p.expires>now+11*3600000) return forbidden();
    const res=await db.prepare("UPDATE admin_devices SET uid=?,expires=?,online=?,seen=?,name=?,role=?,"+
      "offline=CASE WHEN uid IS NULL THEN offline ELSE min(expires,seen+?,?) END,revision=revision+1 "+
      "WHERE "+identity+" AND revision=? AND access='allowed' RETURNING id")
      .bind(p.uid,p.expires,now,now,p.name,p.role,lease,now,...args,p.revision).first();
    return res ? reply({ok:true}) : stale();
  }
  if (p.op==="end") {
    await db.prepare("UPDATE admin_devices SET offline=min(?,expires,seen+?),uid=NULL,expires=NULL,seen=NULL,revision=revision+1 WHERE "+identity+" AND uid=?")
      .bind(now,lease,...args,p.uid).run();
    return reply({ok:true});
  }
  if (!master(p) || !await db.prepare("SELECT 1 FROM admin_devices WHERE "+active).bind(...args,p.uid,now).first()) return forbidden();
  if (p.op==="list") return page(db,p);
  if (!Number.isSafeInteger(p.id) || !Number.isSafeInteger(p.revision)) return stale();
  const where="owner=? AND id=? AND revision=?";
  const key=[p.owner,p.id,p.revision];
  const target=await db.prepare("SELECT uid,access FROM admin_devices WHERE "+where).bind(...key).first();
  if (!target || target.uid===p.uid) return stale();
  if (p.op==="inspect") return reply(target);
  if (p.op!=="change" || !["allowed","denied","logout"].includes(p.action)) return forbidden();
  const result=await db.prepare("UPDATE admin_devices SET access=?,revision=revision+1,"+
    "offline=CASE WHEN uid IS NULL THEN offline ELSE min(?,expires,seen+?) END,uid=NULL,expires=NULL,seen=NULL WHERE "+where+
    " AND EXISTS(SELECT 1 FROM admin_devices WHERE "+active+")")
    .bind(p.action==="logout"?target.access:p.action,now,lease,...key,...args,p.uid,now).run();
  return result.meta.changes===1 ? reply({ok:true}) : stale();
}
