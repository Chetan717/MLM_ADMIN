/* global require, module, Buffer */
const { createHash } = require("node:crypto");
const { normalizeNotificationImageUrl, buildExpoPushMessage } = require("./pushNotificationModel");

const hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 24);
const safeId = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const text = (v, max) =>
  typeof v === "string"
    ? v
        .replace(/[<>\u0000-\u001f]/g, " ")
        .trim()
        .slice(0, max)
    : "";
const companyKey = (s) => String(s || "").trim();
const dateOnly = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : "");
function india(now = Date.now()) {
  const local = new Date(Number(now) + 330 * 60000).toISOString();
  return { day: local.slice(0, 10), time: local.slice(11, 16) };
}
function dueDay(rule, now) {
  if (!rule.enabled) return "";
  // Include late ticks across midnight without backfilling on a new activation.
  const day = india(now).day;
  let due = Date.parse(day + "T" + rule.time + ":00+05:30");
  if (due > now) due -= 86400000;
  const runDay = india(due).day;
  return now - due < 15 * 60000 && due + 59999 >= (rule.changedAt || 0) && runDay !== rule.lastDay
    ? runDay
    : "";
}
function source(input) {
  const { mainType, type } = input;
  if (!["General", "MLM"].includes(mainType) || !safeId(type)) throw Error("Select a template type.");
  return { mainType, type, company: mainType === "MLM" ? text(input.company, 130) : "" };
}
function normalize(input, daily) {
  const title = text(input.title, 100),
    body = text(input.body, 1000);
  if (!title || !body) throw Error("Enter a title and message.");
  const rule = { title, body, kind: input.kind === "template" ? "template" : "general" };
  if (input.kind && !["template", "general"].includes(input.kind)) throw Error("Invalid notification type.");
  if (daily) {
    if (!safeId(input.id) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time))
      throw Error("Select a daily time in IST.");
    Object.assign(rule, { id: input.id, time: input.time, enabled: input.enabled === true });
  }
  if (rule.kind === "general") {
    rule.imageUrl = normalizeNotificationImageUrl(input.imageUrl);
  } else {
    Object.assign(rule, source(input));
    if (rule.mainType === "MLM" && !rule.company) throw Error("Select a company first.");
    if (
      !Array.isArray(input.picks) ||
      input.picks.length > 50 ||
      input.picks.some((p) => !safeId(p?.template) || !safeId(p?.graphic)) ||
      (!daily && input.picks.length !== 1)
    )
      throw Error("Choose a valid graphics link.");
    rule.picks = input.picks.map(({ template, graphic }) => ({ template, graphic }));
  }
  return rule;
}
function graphicId(g) {
  const key = String(g.qualityId || g.id || "");
  return safeId(key) ? key : hash(String(g.url || g.backgroundVideoUrl));
}
function designs(templates, rule, day) {
  const items = [];
  for (const t of templates) {
    if (
      !safeId(t?.id) ||
      t.Active !== true ||
      t.Launched !== true ||
      t.SelectType !== rule.type ||
      t.MainType !== rule.mainType ||
      !Array.isArray(t.GraphicsLink)
    )
      continue;
    if (
      rule.mainType === "MLM" &&
      (!t.Company || (rule.company && companyKey(rule.company) !== companyKey(t.Company)))
    )
      continue;
    if (rule.type === "Festival" && day && t.Date !== day) continue;
    for (const g of t.GraphicsLink) {
      if (!g || String(g.active).toLowerCase() === "false" || !(g.url || g.backgroundVideoUrl)) continue;
      const graphic = graphicId(g);
      if (rule.picks?.length && !rule.picks.some((p) => p.template === t.id && p.graphic === graphic))
        continue;
      let imageUrl;
      try {
        imageUrl = normalizeNotificationImageUrl(g.suggestionImage || g.Showcase_url || g.url);
      } catch {
        continue;
      }
      if (!imageUrl) continue;
      const base = (url) => String(url).split(/[?#]/)[0];
      items.push({
        template: t.id,
        graphic,
        imageUrl,
        type: rule.type,
        mainType: rule.mainType,
        label: text(t.Subtype || t.SelectType, 110),
        company: rule.mainType === "MLM" ? t.Company : "",
        date: dateOnly(t.Date),
        background: hash(base(g.url || g.backgroundVideoUrl)),
        picture: hash(base(imageUrl)),
      });
    }
  }
  return items;
}
// Keep a small history per schedule, not per recipient. Skip repeated backgrounds
// and the same showcase copied into another template, even after reordering.
function rotate(items, rule, day) {
  const month = day.slice(0, 7);
  const prev = rule.rotation || {};
  let used = prev.month === month ? prev.used || [] : [];
  const sorted = [...items].sort((a, b) =>
    hash(rule.id + a.background).localeCompare(hash(rule.id + b.background)),
  );
  const fresh = (item, list) => !list.some(({ bg, pic }) => item.background === bg || item.picture === pic);
  let choice = sorted.find((i) => fresh(i, used) && (!prev.last || fresh(i, [prev.last])));
  if (!choice) {
    used = [];
    choice = sorted.find((i) => !prev.last || fresh(i, [prev.last])) || sorted[0];
  }
  if (!choice) return null;
  const last = { bg: choice.background, pic: choice.picture };
  return { choice, rotation: { month, last, used: [...used, last].slice(-31) } };
}
function render(pattern, name, design) {
  return pattern.replace(/\{(name|festival|design)\}/gi, (_, key) =>
    key.toLowerCase() === "name" ? name || "दोस्त" : design?.label || "MLM LIVE",
  );
}
function destination(origin, design) {
  const link = new URL("/", origin);
  if (design) {
    link.searchParams.set("pushTemplate", design.template);
    link.searchParams.set("pushGraphic", design.graphic);
    link.searchParams.set("pushType", design.type);
    link.searchParams.set("pushMain", design.mainType);
  }
  return { url: link.href, ...(design ? { imageUrl: design.imageUrl } : {}) };
}
function message(campaign, recipient) {
  const title = render(campaign.title, recipient.name, campaign.design);
  const body = render(campaign.body, recipient.name, campaign.design);
  const { url, imageUrl = "" } = campaign;
  const msg =
    recipient.platform === "web"
      ? {
          token: recipient.token,
          data: { mlmlivePush: "1", title, body, url, imageUrl },
          webpush: { headers: { TTL: "3600", Urgency: "high" } },
        }
      : { ...buildExpoPushMessage({ token: recipient.token, title, body, url, imageUrl }), ttl: 3600 };
  return Buffer.byteLength(JSON.stringify(msg)) <= 4000 ? msg : null;
}
function allowed(campaign, device, now) {
  if (!device.active || (campaign.design?.company && !(device.validUntil > now))) return false;
  return !campaign.design?.company || companyKey(campaign.design.company) === companyKey(device.company);
}
module.exports = {
  india,
  dueDay,
  normalize,
  source,
  designs,
  rotate,
  message,
  destination,
  safeId,
  dateOnly,
  companyKey,
  allowed,
  text,
};
