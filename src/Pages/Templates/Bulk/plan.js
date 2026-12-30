import { INITIAL_FORM, emptyGraphicsLink, getSelectTypes, isRankPromotionType } from '../Constant.js';

const slots = [
  ['Showcase', 'Showcase_url', 'showcase', 'cover'],
  ['ShowCaseForm', 'ShowCaseForm', 'showcase-form', 'cover'],
  ['Background', 'url', 'graphics'],
  ['Suggestion', 'suggestionImage', 'suggestion', 'preview'],
  ['ReelBackground', 'reelBackgroundUrl', 'graphics', 'reel'],
  ['RankName', 'rankNameImageUrl', 'rank-name-images', 'rank'],
  ['ProfileMuteFooter', 'mute_footer', 'profile-mute-footer', 'rank'],
  ['IncomeBadge', 'bannerId', 'badges', 'rank'],
  ['TripBadge', 'trip_batch_image', 'trip-batch-image', 'rank'],
  ['TripDetail', 'trip_detail_image', 'trip-detail-image', 'rank'],
  ['Badge', 'bannerId', 'badges', 'badge'],
  ['MeetingBadge', 'meeting_badge_image', 'meeting-badge-image', 'meeting'],
  ['NameImage', 'nameImageUrl', 'name-images', 'name'],
];
const movie = ['Background', 'backgroundVideoUrl', 'graphics-videos'];
const reelMovie = ['ReelBackground', 'reelBackgroundVideoUrl', 'graphics-videos'];
export const supportsReel = (type) => ['Rank_Promotion', 'Rank_Promotion_B'].includes(type);
export const normal = (s) =>
  String(s ?? '')
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
export const dated = (s) => s.MainType === 'General' && ['Festival', 'Trending'].includes(s.SelectType);
export function available(type) {
  return slots.filter(([, , , tag]) => {
    if (tag === 'reel') return supportsReel(type);
    if (tag === 'preview') return !isRankPromotionType(type);
    if (tag === 'rank') return isRankPromotionType(type);
    if (tag === 'meeting') return ['Meeting', 'General_Meeting'].includes(type);
    if (tag === 'name') return ['Achievements', 'Achievements_B', 'Income'].includes(type);
    if (tag === 'badge')
      return !isRankPromotionType(type) && !['Festival', 'Today_Trending', 'ThankYou_Banner_B', 'ThankYou_Banner', 'Meeting'].includes(
        type,
      );
    return true;
  });
}
export function checkScope(s) {
  if (!getSelectTypes(s.MainType).some((t) => t.value === s.SelectType))
    throw Error('Choose a template type.');
  if (s.MainType === 'MLM' && !s.Company) throw Error('Select a company first.');
  if (s.MainType === 'General' && s.Company) throw Error('General templates do not use a company.');
  if (
    dated(s) &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(s.Date) ||
      !Number.isFinite(Date.parse(s.Date)) ||
      new Date(s.Date).toISOString().slice(0, 10) !== s.Date)
  )
    throw Error('Choose the template date.');
  if (!['free', 'premium'].includes(s.templateAccess)) throw Error('Choose Free or Premium.');
}
const cleanName = (s) =>
  s &&
  s.length <= 120 &&
  s.trim() === s &&
  !/[<>:"/\\|?*]/.test(s) &&
  !s.endsWith('.') &&
  !Array.from(s).some((c) => c < ' ');
const tag = (id, side) => JSON.stringify([normal(id), side]);
const base = (s) => normal(s).replace(/[ _-]/g, '');
const cmp = (a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

// Resolve only named slots. An archive never chooses a database ID, URL or R2 key.
export function indexEntries(entries, scope, mode) {
  checkScope(scope);
  if (!['images', 'videos', 'combined'].includes(mode)) throw Error('Unknown media mode.');
  if (
    !entries.length ||
    entries.length > 5000 ||
    entries.reduce((s, e) => s + e.size, 0) > 3072 * 1024 ** 2
  )
    throw Error('Choose up to 5,000 files and 3 GiB uncompressed per batch.');
  const groups = new Map();
  const fields = available(scope.SelectType);
  const rank = isRankPromotionType(scope.SelectType);
  for (const entry of entries) {
    const parts = entry.path.split('/');
    const folder = parts[0],
      filename = parts.at(-1),
      key = normal(folder);
    if (!groups.has(key))
      groups.set(key, { key, folder, cover: [], sides: new Map(), issues: [], total: 0 });
    const g = groups.get(key);
    g.total++;
    const bad = (why) => g.issues.push(entry.path + ' — ' + why);
    if (!cleanName(folder) || ![2, 4].includes(parts.length)) {
      bad('Expected Subtype/Showcase or Subtype/DesignID/Left or Right/file.');
      continue;
    }
    if (folder !== g.folder) {
      bad('Inconsistent subtype spelling. Use the same folder name.');
      continue;
    }
    const match = /^(.+)\.(webp|jpe?g|png|mp4|webm)$/i.exec(filename);
    if (!match || !entry.size) {
      bad('Empty file or unsupported extension.');
      continue;
    }
    const video = /^(mp4|webm)$/i.test(match[2]);
    if ((mode === 'images' && video) || (mode === 'videos' && !video)) {
      bad('Use Combined to mix images and videos.');
      continue;
    }
    let name = base(match[1]);
    // Older packs may still have a per-side preview. Validate its path but never upload it.
    const oldPreview = rank && !video && ['suggestion', 'suggestionimage', 'showcase', 'reelshowcase',
      'reelshowcaseurl'].includes(name) && parts.length === 4;
    if (rank && name === 'badge') name = 'incomebadge';
    let slot;
    if (video) {
      if (['background', 'video', 'backgroundvideo'].includes(name)) slot = movie;
      if (supportsReel(scope.SelectType) &&
          ['reelbackground', 'reelvideo', 'reelbackgroundvideo', 'reelbackgroundvideourl'].includes(name))
        slot = reelMovie;
    } else if (!oldPreview) {
      slot = fields.find(([label, field]) => [base(label), base(field)].includes(name));
    }
    if (oldPreview) {
      if (!cleanName(parts[1]) || !['left', 'right'].includes(normal(parts[2]))) {
        bad('Use a design ID followed by Left or Right.');
      }
      continue;
    }
    if (!slot || (slot[3] === 'cover') !== (parts.length === 2)) {
      bad('Unknown name or folder for this type. See ZIP guide.');
      continue;
    }
    let target = g.cover;
    if (parts.length === 4) {
      const design = parts[1],
        side = normal(parts[2]);
      if (!cleanName(design) || !['left', 'right'].includes(side)) {
        bad('Use a design ID followed by Left or Right.');
        continue;
      }
      const k = tag(design, side);
      if (!g.sides.has(k)) g.sides.set(k, { design, side, assets: [] });
      target = g.sides.get(k).assets;
    }
    if (target.some((a) => a.field === slot[1])) {
      bad('Duplicate ' + slot[0] + ' for this position.');
      continue;
    }
    target.push({ entry, field: slot[1], directory: slot[2], video });
  }
  return [...groups.values()].map((g) => ({
    ...g,
    sides: [...g.sides.values()].sort((a, b) => cmp(a.design, b.design) || cmp(a.side, b.side)),
  }));
}

export function inScope(d, s) {
  return (
    d.MainType === s.MainType &&
    d.SelectType === s.SelectType &&
    (s.MainType !== 'MLM' || d.Company === s.Company) &&
    (!dated(s) || d.Date === s.Date)
  );
}
const knownAs = (d, key) =>
  normal(d.Subtype) === key || (d.bulkSourceSubtype && normal(d.bulkSourceSubtype) === key);
export function planBatch(groups, scope, docs, edits = new Map(), excluded = new Set()) {
  checkScope(scope);
  const catalog = docs.filter((d) => inScope(d, scope));
  const plans = groups.map((g) => {
    const issues = [...g.issues],
      warnings = [];
    const hits = catalog.filter((d) => knownAs(d, g.key));
    const before = hits[0] || null;
    if (hits.length > 1)
      issues.push('Multiple existing templates match this folder. Resolve the conflict in Templates.');
    const display = edits.get(g.key) ?? before?.Subtype ?? g.folder;
    if (!cleanName(display)) issues.push('Enter a valid subtype name of 1–120 characters.');
    if (catalog.some((d) => d.id !== before?.id && knownAs(d, normal(display))))
      issues.push('This display name is already in use.');
    const old = before?.GraphicsLink || [];
    if (!Array.isArray(old) || old.some((r) => !r || typeof r !== 'object' || Array.isArray(r)))
      issues.push('This template has an unsupported GraphicsLink format.');
    const pairs = new Map();
    if (Array.isArray(old))
      for (const link of old) {
        if (!link?.bulkDesignId) continue;
        const k = tag(link.bulkDesignId, normal(link.position)),
          pair = pairs.get(k) || {};
        const kind = link.backgroundVideoUrl ? 'video' : 'image';
        if (pair[kind])
          issues.push('Duplicate existing ' + kind + ' for ' + link.bulkDesignId + ' / ' + link.position);
        pair[kind] = link;
        pairs.set(k, pair);
      }
    if (!g.sides.length) issues.push('No design folders found.');
    if (!before && !g.cover.some((a) => a.field === 'Showcase_url'))
      issues.push('New subtypes need Showcase.webp in the subtype folder.');
    if (before && !pairs.size && old.length)
      issues.push('Manual template without Design IDs. Use a separate subtype folder to avoid duplicates.');
    const cover = g.cover.filter((a) => !before?.[a.field]);
    const sides = g.sides.map((row) => {
      const { design, side, assets } = row;
      const pair = pairs.get(tag(design, side)) || {};
      const label = design + ' / ' + side + ' — ';
      const stills = assets.filter((a) => !a.video);
      const movies = assets.filter((a) => a.video);
      const rank = isRankPromotionType(scope.SelectType);
      const hasImage = !!pair.image?.url;
      const createImage = !pair.image && stills.some((a) => a.field === 'url');
      // A separate Square video keeps the original available in the image tab.
      // Reel-only video can live on the still when there is no Square movie.
      const createVideo = !pair.video && movies.some((a) => a.field === 'backgroundVideoUrl');
      if (!hasImage && !createImage)
        issues.push(
          label +
            (movies.length ? 'Unmatched video. Import the matching image first.' : 'Missing Background image.'),
        );
      if (pair.image && !hasImage) issues.push(label + 'Existing image is incomplete. Repair in Edit.');
      if (createImage && isRankPromotionType(scope.SelectType)) {
        const other = side === 'left' ? 'right' : 'left';
        if (
          !pairs.get(tag(design, other))?.image?.url &&
          !g.sides.some(
            (r) =>
              normal(r.design) === normal(design) &&
              r.side === other &&
              r.assets.some((a) => a.field === 'url'),
          )
        )
          issues.push(label + 'Missing ' + other + ' background.');
        if (!stills.some((a) => a.field === 'rankNameImageUrl'))
          warnings.push(label + 'No separate RankName layer.');
      }
      // A second ZIP may add missing Reel media or shared layers to a saved design.
      // Never overwrite filled fields or match by the order of the rows.
      const pendingImages = createImage ? stills : stills.filter(
        (a) => rank && hasImage && a.field !== 'url' && !pair.image[a.field],
      );
      const pendingVideos = movies.filter((a) =>
        !pair.video?.[a.field] && !pair.image?.[a.field],
      );
      if (rank && stills.some((a) => a.field === 'trip_detail_image') &&
          !pair.image?.trip_batch_image && !stills.some((a) => a.field === 'trip_batch_image'))
        warnings.push(label + 'TripDetail is usually paired with TripBadge.');
      const pending = [...pendingImages, ...pendingVideos];
      return { ...row, existing: pair.image, existingVideo: pair.video, createImage, createVideo, pending };
    });
    const uploads = [...cover, ...sides.flatMap((s) => s.pending)];
    return {
      ...g,
      before,
      display,
      sides,
      issues,
      warnings,
      uploads,
      coverToAdd: cover,
      selected: !excluded.has(g.key),
      skipCount: g.total - uploads.length,
      rename: !!before && display !== before.Subtype,
    };
  });
  const claims = new Map();
  for (const p of plans.filter((x) => x.selected)) {
    const keys = new Set(['name:' + p.key, 'name:' + normal(p.display)]);
    if (p.before) keys.add('doc:' + p.before.id);
    for (const k of keys) {
      if (claims.has(k)) {
        const why = 'Two selected folders target the same subtype. Choose one or rename.';
        for (const item of [p, claims.get(k)]) if (!item.issues.includes(why)) item.issues.push(why);
      }
      claims.set(k, p);
    }
  }
  return plans;
}

// A repeat or two simultaneous imports of the same folder target the same Firestore document.
export async function targetId(p, s) {
  if (p.before) return p.before.id;
  const value = JSON.stringify([s.MainType, s.Company, s.SelectType, dated(s) ? s.Date : '', p.key]);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return 'bulk_' + Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
export function buildFields(p, s, urls, serial = 1) {
  if (p.issues.length || !p.selected) throw Error('This subtype is not ready.');
  const values = (assets) =>
    Object.fromEntries(
      assets.map((a) => {
        const url = urls.get(a);
        if (!url) throw Error('Missing upload for ' + a.entry.path);
        return [a.field, url];
      }),
    );
  const links = [...(p.before?.GraphicsLink || [])];
  const ids = new Set(links.map((v) => Number(v.id)));
  const newLink = () => {
    const row = emptyGraphicsLink();
    delete row._key;
    if (isRankPromotionType(s.SelectType)) delete row.mute_income;
    while (ids.has(row.id)) row.id++;
    ids.add(row.id);
    return row;
  };
  for (const r of p.sides) {
    const fields = values(r.pending.filter((a) => !a.video));
    const movies = values(r.pending.filter((a) => a.video));
    let image = r.existing;
    if (r.createImage) {
      image = {
        ...newLink(),
        bulkDesignId: r.design,
        position: r.side,
        incmNameId: 0,
        Filter: s.filter || 'true',
        suggestionImage: fields.url,
        ...fields,
      };
      links.push(image);
    } else if (Object.keys(fields).length) {
      image = { ...image, ...fields };
      links[links.indexOf(r.existing)] = image;
    }
    if (r.createVideo) {
      const { id, qualityId } = newLink();
      links.push({ ...image, id, qualityId, ...movies });
    } else if (r.existingVideo && r.pending.length) {
      const video = { ...r.existingVideo, ...movies };
      for (const [key, value] of Object.entries(fields)) {
        if (!video[key]) video[key] = value;
      }
      links[links.indexOf(r.existingVideo)] = video;
    } else if (movies.reelBackgroundVideoUrl) {
      links[links.indexOf(image)] = { ...image, ...movies };
    }
  }
  const initial = p.before
    ? {}
    : {
        ...INITIAL_FORM,
        MainType: s.MainType,
        Company: s.Company,
        SelectType: s.SelectType,
        templateAccess: s.templateAccess,
        Date: dated(s) ? s.Date : '',
        serial,
        Active: true,
        Launched: !!s.publish,
      };
  const result = {
    ...initial,
    Subtype: p.display,
    bulkSourceSubtype: p.before?.bulkSourceSubtype || p.folder,
    ...values(p.coverToAdd),
    GraphicsLink: links,
  };
  if (!p.before && !result.Showcase_url) throw Error('Showcase is required.');
  const size = new TextEncoder().encode(JSON.stringify({ ...p.before, ...result })).length;
  if (size > 920000) throw Error('Template too large. Use a separate subtype for more designs.');
  return result;
}
