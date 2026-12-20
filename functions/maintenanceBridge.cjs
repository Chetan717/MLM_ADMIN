"use strict";
// The Worker only nominates a queue. Eligibility, reference checks and file
// paths are always computed by the original admin code inside this service.
const crypto = require("node:crypto");
const handlers = new Map(),
  bindings = new Map();
function register(job, options, fn) {
  if (!["mail", "video", "assets"].includes(job) || typeof fn !== "function")
    throw Error("Invalid job registration");
  handlers.set(job, fn);
  for (const secret of options.secrets || []) bindings.set(secret.name || secret, secret);
  return {};
}
function validate(pin) {
  if (
    !/^[a-z0-9-]+@mlmbooster-a4887\.iam\.gserviceaccount\.com$/.test(pin.email) ||
    !/^[A-Za-z0-9_-]{340,780}$/.test(pin.n) ||
    pin.e !== "AQAB"
  )
    throw Error("Unexpected account public key");
  return crypto.createPublicKey({ key: { kty: "RSA", n: pin.n, e: pin.e }, format: "jwk" });
}
function authorized(req, pin, key, now) {
  try {
    if (req.method !== "POST" || Object.keys(req.body || {}).join() !== "job") return false;
    const job = req.body.job;
    if (!["mail", "video", "assets", "probe"].includes(job)) return false;
    const tok = req.get("X-MLM-Proof");
    if (!tok || tok.length > 4096) return false;
    const [h, p, s, extra] = tok.split(".");
    if (
      extra !== undefined ||
      !s ||
      !crypto.verify("RSA-SHA256", Buffer.from(h + "." + p), key, Buffer.from(s, "base64url"))
    )
      return false;
    const parse = (x) => JSON.parse(Buffer.from(x, "base64url").toString("utf8"));
    const claims = parse(p);
    return (
      parse(h).alg === "RS256" &&
      claims.iss === pin.email &&
      claims.job === job &&
      /^https:\/\/mlmmaintenancerun-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.run\.app$/.test(claims.aud) &&
      Number.isInteger(claims.iat) &&
      Number.isInteger(claims.exp) &&
      claims.exp > now &&
      claims.iat <= now + 15 &&
      claims.exp > claims.iat &&
      claims.exp - claims.iat <= 120
    );
  } catch {
    return false;
  }
}
function make(db, pin, wrap = require("firebase-functions/v2/https").onRequest) {
  if (handlers.size !== 3) throw Error("Missing maintenance handlers. Check Admin source.");
  const key = validate(pin);
  return wrap(
    {
      region: "asia-south1",
      invoker: [pin.email],
      minInstances: 0,
      maxInstances: 1,
      concurrency: 1,
      timeoutSeconds: 540,
      memory: "512MiB",
      secrets: [...bindings.values()],
    },
    async (req, res) => {
      const now = Date.now();
      if (!authorized(req, pin, key, Math.floor(now / 1000))) return res.status(403).end();
      const job = req.body.job;
      if (job === "probe") return res.json({ ok: true, job, version: 1 });
      // One existing lock document per queue. No extra release write.
      // Transactions reject replays and simultaneous invocations during autoscaling.
      try {
        const ref = db.collection("_systemLocks").doc("maintenance-" + job);
        const acquired = await db.runTransaction(async (tx) => {
          const old = (await tx.get(ref)).data();
          if (old?.until > now) return false;
          tx.set(ref, { until: now + (job === "mail" ? 180000 : 600000) });
          return true;
        });
        if (!acquired) return res.status(409).end();
        await handlers.get(job)();
        return res.json({ ok: true, job, version: 1 });
      } catch (e) {
        console.error("Maintenance runner failed", job, e?.code || "internal");
        return res.status(503).end();
      }
    },
  );
}
module.exports = { make, register, validate, authorized };
