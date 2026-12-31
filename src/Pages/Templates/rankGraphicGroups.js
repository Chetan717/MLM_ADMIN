// Display model only. Keep every source index for edits, validation and QC.
// A combined rank upload stores the still twice, once as the MP4 poster.
const isRank = type => type === "Rank_Promotion" || type === "Rank_Promotion_B";
const normal = value => String(value ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

function pairKey(row) {
  const id = normal(row?.bulkDesignId);
  const side = normal(row?.position);
  if (!id || (side !== "left" && side !== "right")) return null;
  return JSON.stringify([row._template?.id ?? row.templateId ?? "", id, side]);
}

// Match the bulk importer. Reel-only clips can be attached to the still.
const isVideo = row => Boolean(normal(row?.backgroundVideoUrl));
export function rankMediaLabel(row, type) {
  if (!isRank(type) || !pairKey(row)) return "";
  return [String(row.bulkDesignId).trim(), normal(row.position) === "left" ? "Left" : "Right",
    isVideo(row) ? "Video" : "Image"].join(" · ");
}

export function groupRankGraphics(rows, type) {
  if (!Array.isArray(rows)) return [];
  const buckets = new Map();
  const singles = rows.map((row, i) => {
    const video = isVideo(row);
    const entry = { primary:i, indices:[i], image:video ? -1 : i, video:video ? i : -1 };
    const key = isRank(type) && pairKey(row);
    if (key) {
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(entry);
    }
    return entry;
  });
  // Ambiguous records stay separate and editable, including two stills or
  // two videos. Never infer a pair from adjacent rows or a shared URL.
  for (const bucket of buckets.values()) {
    if (bucket.length < 2) continue;
    const [a, b] = bucket;
    if (bucket.length !== 2 || (a.video < 0) === (b.video < 0)) {
      for (const entry of bucket) entry.conflict = true;
      continue;
    }
    const image = Math.max(a.image, b.image);
    const video = Math.max(a.video, b.video);
    singles[a.primary] = { primary:image, indices:[a.primary, b.primary], image, video };
    singles[b.primary] = null;
  }
  return singles.filter(Boolean);
}

export function rankGraphicCount(template) {
  const rows = template?.GraphicsLink;
  if (!Array.isArray(rows)) return 0;
  return isRank(template.SelectType) ? groupRankGraphics(rows, template.SelectType).length : rows.length;
}

// Avoid introducing a duplicate during a manual edit (e.g. clearing a
// movie URL or moving one side onto an occupied slot). An unrelated edit
// must not be blocked by a conflict that was already in the saved template.
export function newRankConflict(before, rows, type) {
  if (!isRank(type)) return -1;
  const original = new Map();
  for (const row of before) original.set(row._key, row);
  const occupied = new Map();
  for (const [i, row] of rows.entries()) {
    const key = pairKey(row);
    if (!key) continue;
    const slot = key + (isVideo(row) ? "video" : "image");
    const old = original.get(row._key);
    const changed = !old || pairKey(old) !== key || isVideo(old) !== isVideo(row);
    if (occupied.has(slot)) {
      if (changed) return i;
      if (occupied.get(slot) >= 0) return occupied.get(slot);
    }
    occupied.set(slot, changed ? i : -1);
  }
  return -1;
}
