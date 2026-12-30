// Browser-only validation shared by preflight and upload. No network or caches.
// Size limits match panelCreateR2AdminMediaUpload in functions/index.js.
const MiB = 1024 * 1024;
const VIDEO_TYPES = new Map([
  ['mp4', 'video/mp4'],
  ['webm', 'video/webm'],
]);
const MAX_DURATION = 18;

function checkDimensions(w, h) {
  if (!w || !h) throw new Error('This image has invalid dimensions.');
  if (w > 16383 || h > 16383 || w * h > 32 * 1024 * 1024) {
    throw new Error('Use an image up to 32 megapixels with each side at most 16,383 px.');
  }
}

// Check the file signature and pixel count before the browser allocates a bitmap.
async function checkImageHeader(file, extension) {
  const data = new DataView(await file.slice(0, extension.startsWith('j') ? 2 * MiB : 32).arrayBuffer());
  const size = data.byteLength;
  const byte = (i) => data.getUint8(i);
  const u16 = (i) => data.getUint16(i);
  const u32 = (i) => data.getUint32(i);
  const le24 = (i) => data.getUint16(i, true) + byte(i + 2) * 65536;
  if (
    extension === 'png' &&
    size >= 24 &&
    u32(0) === 0x89504e47 &&
    u32(4) === 0x0d0a1a0a &&
    u32(12) === 0x49484452
  ) {
    return checkDimensions(u32(16), u32(20));
  }
  if (extension === 'webp' && size >= 30 && u32(0) === 0x52494646 && u32(8) === 0x57454250) {
    // VP8X, VP8L and VP8 encode dimensions differently.
    if (u32(12) === 0x56503858) return checkDimensions(1 + le24(24), 1 + le24(27));
    if (u32(12) === 0x5650384c && byte(20) === 0x2f) {
      const bits = data.getUint32(21, true);
      return checkDimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    if (u32(12) === 0x56503820) {
      return checkDimensions(data.getUint16(26, true) & 0x3fff, data.getUint16(28, true) & 0x3fff);
    }
  }
  if ((extension === 'jpg' || extension === 'jpeg') && size >= 4 && u16(0) === 0xffd8) {
    let p = 2;
    while (p + 9 <= size && byte(p) === 0xff) {
      const marker = byte(++p);
      if (marker === 0xff) continue;
      p++;
      const length = u16(p);
      if (length < 2 || marker === 0xda || marker === 0xd9) break;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return checkDimensions(u16(p + 5), u16(p + 3));
      }
      p += length;
    }
  }
  throw new Error('Image data is invalid or does not match its file extension.');
}

async function convertImage(file, preview) {
  const image = new Image();
  const canvas = document.createElement('canvas');
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error('Could not decode this image.');
    }
    const w = image.naturalWidth,
      h = image.naturalHeight;
    checkDimensions(w, h);
    // Keep the same full-size graphics and smaller showcases as Imageuploadinput.
    const scale = preview ? Math.min(1, 1600 / Math.max(w, h)) : 1;
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not allocate a canvas for this image.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', preview ? 0.8 : 0.85));
    if (!blob?.size || blob.type !== 'image/webp') throw new Error('The browser could not encode WebP.');
    if (blob.size > 20 * MiB) throw new Error('The converted image exceeds the 20 MiB upload limit.');
    return { blob, contentType: 'image/webp', extension: 'webp' };
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}

async function checkVideo(file, extension) {
  const head = new DataView(await file.slice(0, 12).arrayBuffer());
  const valid =
    head.byteLength >= 12 &&
    (extension === 'mp4'
      ? head.getUint32(4) === 0x66747970 // ftyp
      : head.getUint32(0) === 0x1a45dfa3); // EBML
  if (!valid) throw new Error('Video data does not match its file extension.');
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  let timer;
  try {
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Timed out while decoding this video.')), 30000);
      video.onerror = () => reject(new Error('Could not decode this video in the browser.'));
      // loadeddata waits for the first decoded frame, not just metadata.
      video.onloadeddata = () => {
        if (
          !video.videoWidth ||
          !video.videoHeight ||
          !Number.isFinite(video.duration) ||
          video.duration <= 0
        ) {
          reject(new Error('A playable video with a valid duration is required.'));
        } else if (video.duration > MAX_DURATION) {
          reject(new Error('Video duration must be 18 seconds or less.'));
        } else resolve();
      };
      video.src = url;
    });
  } finally {
    clearTimeout(timer);
    video.onerror = video.onloadeddata = null;
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function prepareAsset(entry, storagePath = '') {
  const filename = entry.path.split('/').at(-1);
  const extension = filename.split('.').at(-1).toLowerCase();
  const videoType = VIDEO_TYPES.get(extension);
  if (!videoType && !['png', 'jpg', 'jpeg', 'webp'].includes(extension)) {
    throw new Error('Use PNG, JPG, JPEG, WebP, MP4 or WebM files.');
  }
  if (!Number.isSafeInteger(entry.size) || entry.size < 1 || entry.size > 100 * MiB) {
    throw new Error('Each source file must be nonempty and at most 100 MiB.');
  }
  const blob = await entry.blob();
  if (blob.size !== entry.size) throw new Error('Unexpected file size. Please re-create the ZIP.');
  if (videoType) {
    await checkVideo(blob, extension);
    return { blob, contentType: videoType, extension };
  }
  await checkImageHeader(blob, extension);
  const role = storagePath
    ? String(storagePath).replace(/\/+$/, '').split('/').at(-1)
    : filename.slice(0, filename.lastIndexOf('.'));
  const preview = /^(showcase|showcaseform|formshowcase|showcaseurl)$/i.test(role.replace(/[-_ ]/g, ''));
  return convertImage(blob, preview);
}
