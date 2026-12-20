"use strict";
const crypto = require("node:crypto");
const hash = (value) => crypto.createHash("sha256").update(String(value)).digest("hex");
const DAY = 86400000,
  IST = 19800000,
  HOUR = 3600000;
const events = ["signup", "profile", "activated", "early", "last"];
const base = ["name", "app"];
const planFields = [...base, "plan", "service", "expiry", "expiryTime", "amount", "start"];
const fields = {
  design: [...base, "design", "link"],
  signup: base,
  profile: [...base, "company"],
  activated: planFields,
  early: planFields,
  last: planFields,
};
function mobile(value) {
  const m = String(value ?? "")
    .trim()
    .match(/^(?:\+?91)?([6-9]\d{9})$/);
  return m?.[1] || "";
}
function utcDay(ms) {
  return Math.floor((ms + IST) / DAY) * DAY - IST;
}
function when(end, days) {
  // Access is exclusive at end. A term ending at midnight has the preceding last day.
  const start = utcDay(end - 1);
  return days ? start - days * DAY + 9 * HOUR : Math.max(start, Math.min(start + 9 * HOUR, end - HOUR));
}
function jobs(grants, now, activate) {
  const result = new Map();
  for (const g of grants || []) {
    const { purchaseId, startsAtMs: start, expiresAtMs: end } = g;
    if (
      typeof purchaseId !== "string" ||
      !purchaseId ||
      purchaseId.includes("/") ||
      g.revoked ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      end <= now ||
      end <= start
    )
      continue;
    function emit(event, due, limit) {
      if (limit <= now || due >= limit) return;
      const key = [event, purchaseId, start, end].join("|");
      if (!result.has(key))
        result.set(key, { event, purchaseId, start, end, due: Math.max(now, due), limit });
    }
    if (activate) emit("activated", start, Math.min(end, start + DAY));
    // Consider both possible lead dates. Dispatch reads the latest Admin choice.
    if (start < utcDay(end - 1) - DAY) {
      emit("early", Math.max(start, when(end, 3)), utcDay(end - 1) - DAY);
    }
    if (start < utcDay(end - 1)) emit("last", when(end, 0), end);
  }
  return [...result.values()];
}
function timing(job, choice, now) {
  if (now >= job.limit) return "expired";
  if (job.event === "early") {
    const due = when(job.end, choice);
    if (now < due) return due;
    if (now >= utcDay(due) + DAY) return "missed";
  }
  return now < job.due ? job.due : "ready";
}
function isLive(p, uid, id) {
  return (
    p?.id === id &&
    p.uid === uid &&
    p.scope === "app" &&
    p.appId === "mlmlive" &&
    p.mode === "live" &&
    p.status === "paid" &&
    !!p.paymentId &&
    p.refundedPaise === 0 &&
    p.paidAtMs > 0 &&
    mobile(p.mobileNo) === uid.slice(7)
  );
}
function activeFor(job, ledger, now) {
  const grants = ledger?.grants || [];
  const usable = (g) =>
    !g.revoked &&
    g.expiresAtMs > now &&
    (g.serviceType !== "video" || g.remainingCredits == null || g.remainingCredits > 0);
  return grants.filter(
    (g) =>
      usable(g) &&
      g.purchaseId === job.purchaseId &&
      g.startsAtMs === job.start &&
      g.expiresAtMs === job.end &&
      g.startsAtMs <= now &&
      (job.event === "activated" ||
        !grants.some(
          (other) =>
            usable(other) &&
            other.serviceType === g.serviceType &&
            other.expiresAtMs > g.expiresAtMs &&
            other.startsAtMs <= g.expiresAtMs,
        )),
  );
}
function text(v, fallback) {
  return (
    String(v || "")
      .replace(/[{}\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100) || fallback
  );
}
const fmt = (opts) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...opts });
const day = fmt({ day: "2-digit", month: "short", year: "numeric" });
const clock = fmt({ hour: "2-digit", minute: "2-digit", hour12: true });
function values(user, profile, grants = [], purchase) {
  const g = grants[0];
  const out = {
    app: "MLMLIVE",
    name: text(user.name, "Dost"),
    company: text(profile?.companyName, "your company"),
  };
  if (g)
    Object.assign(out, {
      plan: text(g.planName || purchase?.plan?.PlanName, "Membership"),
      service: grants.length > 1 ? "Poster + Video" : g.serviceType === "video" ? "Video" : "Poster",
      amount: (Number(purchase.price.totalPaise) / 100).toFixed(2),
      start: day.format(g.startsAtMs),
      expiry: day.format(g.expiresAtMs - 1),
      expiryTime:
        clock.format(g.expiresAtMs === utcDay(g.expiresAtMs) ? g.expiresAtMs - 1 : g.expiresAtMs) +
        " IST",
    });
  return out;
}
function template(raw) {
  const parts = raw.components || [],
    body = parts.find((p) => p.type === "BODY")?.text || "";
  const args = [...new Set(Array.from(body.matchAll(/\{\{([a-zA-Z_0-9]+)\}\}/g), (m) => m[1]))];
  const named = raw.parameter_format === "NAMED";
  if (!named) args.sort((a, b) => Number(a) - Number(b));
  const header = parts.find((c) => c.type === "HEADER");
  let problem = "";
  if (raw.status !== "APPROVED" || !["UTILITY", "MARKETING"].includes(raw.category))
    problem = "Choose an approved Utility or Marketing template.";
  else if (
    !body ||
    args.length > 15 ||
    body.replace(/\{\{[a-zA-Z_0-9]+\}\}/g, "").includes("{{") ||
    (!named && args.some((a, i) => String(i + 1) !== a))
  )
    problem = "Use standard body variables.";
  else if (
    header &&
    (!["TEXT", "IMAGE", "VIDEO", "DOCUMENT"].includes(header.format) || header.text?.includes("{{"))
  )
    problem = "Use a static text or media header.";
  else if (
    parts.some((c) => !["BODY", "FOOTER", "HEADER", "BUTTONS"].includes(c.type)) ||
    parts.some((c) =>
      c.buttons?.some(
        (b) => !["URL", "PHONE_NUMBER", "QUICK_REPLY"].includes(b.type) || b.url?.includes("{{"),
      ),
    )
  )
    problem = "Use static buttons without URL parameters.";
  return {
    id: String(raw.id),
    name: raw.name,
    language: raw.language,
    category: raw.category,
    body,
    params: args,
    named,
    media: header && header.format !== "TEXT" ? header.format.toLowerCase() : "",
    problem,
  };
}
function config(input, templates, account, revision) {
  const bad = (m) => {
    throw new Error(m);
  };
  const scope = input.scope;
  if (!["off", "pilot", "live"].includes(scope)) bad("Select a sending mode.");
  if (![2, 3].includes(input.days)) bad("Choose 2 or 3 days.");
  const pilot = mobile(input.pilot);
  if (scope === "pilot" && !pilot) bad("Enter a valid Indian test number.");
  const rules = {};
  for (const event of [...events, "design"]) {
    const row = input.rules?.[event] || {};
    const on = row.on === true;
    const id = String(row.id || "");
    const t = templates.find((x) => x.id === id);
    if (on && (!t || t.problem)) bad(event + ": sync and select an approved template.");
    if (on && event === "design" && t.category !== "MARKETING")
      bad("New template alerts require an approved Marketing template.");
    const map = Array.isArray(row.map) ? row.map.slice(0, 15) : [];
    if (on && (map.length !== t.params.length || map.some((v) => !fields[event].includes(v))))
      bad(event + ": map each variable.");
    const url = String(row.mediaUrl || "")
      .trim()
      .slice(0, 2048);
    if (on && t.media) {
      let u;
      try {
        u = new URL(url);
      } catch {}
      if (!u || u.protocol !== "https:" || u.username || u.password)
        bad(event + ": enter an HTTPS header URL.");
    }
    rules[event] = {
      on,
      id: id.slice(0, 40),
      map: map.map((x) => (fields[event].includes(x) ? x : "")),
      mediaUrl: t?.media ? url : "",
      template: t && !t.problem ? t : null,
    };
  }
  return { scope, pilot, days: input.days, rules, account, revision };
}
function message(rule, data, phone, jobId) {
  const t = rule.template,
    components = [];
  if (t.media)
    components.push({
      type: "header",
      parameters: [{ type: t.media, [t.media]: { link: rule.mediaUrl } }],
    });
  if (t.params.length)
    components.push({
      type: "body",
      parameters: t.params.map((k, i) => {
        const value = data[rule.map[i]];
        if (!value || value === "NaN") throw Error("Missing mapped value");
        return { type: "text", text: value, ...(t.named ? { parameter_name: k } : {}) };
      }),
    });
  return {
    messaging_product: "whatsapp",
    to: "91" + phone,
    type: "template",
    biz_opaque_callback_data: jobId,
    template: {
      name: t.name,
      language: { code: t.language },
      ...(components.length ? { components } : {}),
    },
  };
}
function eligible(cfg, event, phone, account) {
  return (
    !!phone &&
    cfg?.account === account &&
    (cfg.scope === "live" || (cfg.scope === "pilot" && phone === cfg.pilot)) &&
    cfg.rules[event]?.on === true &&
    !!cfg.rules[event]?.template
  );
}
function signed(raw, header, secret) {
  if (!Buffer.isBuffer(raw) || !secret || !/^sha256=[0-9a-f]{64}$/i.test(header || "")) return false;
  return crypto.timingSafeEqual(
    crypto.createHmac("sha256", secret).update(raw).digest(),
    Buffer.from(header.slice(7), "hex"),
  );
}
function stop(msg) {
  const input = [
    msg.text?.body,
    msg.button?.text,
    msg.button?.payload,
    msg.interactive?.button_reply?.id,
    msg.interactive?.button_reply?.title,
  ];
  return input.some((s) =>
    /^(stop(?: all)?|unsubscribe|opt[ _-]?out|बंद|बंद करें|band|band karo|रोकें)[.!]?$/i.test(
      String(s || "").trim(),
    ),
  );
}
module.exports = {
  events,
  fields,
  hash,
  mobile,
  DAY,
  HOUR,
  jobs,
  timing,
  when,
  isLive,
  activeFor,
  values,
  template,
  config,
  message,
  eligible,
  signed,
  stop,
};
