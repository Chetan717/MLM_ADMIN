// Index a local ZIP without reading all the media into RAM. Each blob() call
// opens a fresh stream so preflight and upload can process one file at a time.
const MiB = 1024 * 1024;
const MAX_ASSET = 100 * MiB;
const MIME = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
  ['mp4', 'video/mp4'],
  ['webm', 'video/webm'],
  ['json', 'application/json'],
]);
const CRC32 = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let bit = 0; bit < 8; bit++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});
const unsupported = 'Use a standard single-volume ZIP without ZIP64 or encryption.';

function fail(message = 'This ZIP is damaged or incomplete. Please choose a new ZIP.') {
  throw new Error(message);
}

async function read(file, start, length) {
  if (start < 0 || length < 0 || start + length > file.size) fail();
  const data = new DataView(await file.slice(start, start + length).arrayBuffer());
  if (data.byteLength !== length) fail();
  return data;
}

async function extract(file, directory, entry) {
  const { path, flags, method, checksum, packed, size, name, offset } = entry;
  const local = await read(file, offset, 30 + name.length);
  const u16 = (i) => local.getUint16(i, true);
  const u32 = (i) => local.getUint32(i, true);
  if (
    u32(0) !== 0x04034b50 ||
    u16(6) !== flags ||
    u16(8) !== method ||
    u16(26) !== name.length ||
    name.some((b, i) => local.getUint8(30 + i) !== b)
  )
    fail();
  // When the descriptor flag is set, sizes and checksum follow the file data.
  if (!(flags & 8) && (u32(14) !== checksum || u32(18) !== packed || u32(22) !== size)) fail();
  const from = offset + 30 + name.length + u16(28);
  if (from + packed > directory) fail();
  const mime = MIME.get(path.split('.').at(-1).toLowerCase()) || 'application/octet-stream';
  const source = file.slice(from, from + packed, mime);
  let stream = source.stream();
  if (method === 8) {
    try {
      stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
    } catch {
      fail('Update your browser or create an uncompressed (Store) ZIP.');
    }
  }
  const reader = stream.getReader();
  const chunks = [];
  let count = 0,
    crc = -1;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      count += value.length;
      if (count > size) {
        await reader.cancel();
        fail();
      }
      for (let j = 0; j < value.length; j++) crc = (crc >>> 8) ^ CRC32[(crc ^ value[j]) & 255];
      if (method === 8) chunks.push(value);
    }
  } catch {
    fail('Could not extract this file. Check the ZIP and try again.');
  } finally {
    reader.releaseLock();
  }
  if (count !== size || ~crc >>> 0 !== checksum) fail('File integrity check failed. Use a fresh ZIP.');
  return method === 8 ? new Blob(chunks, { type: mime }) : source;
}

export async function readArchive(file) {
  if (!file || !Number.isSafeInteger(file.size) || file.size < 22)
    fail('Please choose a valid ZIP archive.');
  if (file.size > 1536 * MiB) fail('Choose a ZIP of 1.5 GiB or smaller.');
  // The end record is 22 bytes followed by at most 65,535 bytes of comment.
  const tailSize = Math.min(65557, file.size);
  const tail = await read(file, file.size - tailSize, tailSize);
  let end = tailSize - 22;
  for (; end >= 0; end--) {
    if (tail.getUint32(end, true) === 0x06054b50 && end + 22 + tail.getUint16(end + 20, true) === tailSize)
      break;
  }
  if (end < 0) fail('This file is not a complete ZIP archive.');
  const count = tail.getUint16(end + 10, true);
  const span = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  if (
    tail.getUint32(end + 4, true) ||
    count !== tail.getUint16(end + 8, true) ||
    count === 65535 ||
    start === 0xffffffff ||
    span === 0xffffffff
  )
    fail(unsupported);
  if (count > 5000 || span > 16 * MiB) fail('Choose a smaller ZIP with up to 5,000 entries.');
  if (start + span !== file.size - tailSize + end) fail();
  const cd = await read(file, start, span);
  const entries = [];
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let position = 0,
    total = 0;
  for (let idx = 0; idx < count; idx++) {
    const p = position;
    const u16 = (i) => cd.getUint16(p + i, true);
    const u32 = (i) => cd.getUint32(p + i, true);
    if (p + 46 > span || u32(0) !== 0x02014b50) fail();
    const flags = u16(8),
      method = u16(10),
      checksum = u32(16),
      packed = u32(20),
      size = u32(24);
    const length = u16(28),
      offset = u32(42);
    position = p + 46 + length + u16(30) + u16(32);
    if (flags & 0x2041 || u16(34) || [size, packed, offset].includes(0xffffffff)) fail(unsupported);
    if (method !== 0 && method !== 8) fail('Only stored and Deflate ZIP entries are supported.');
    if (
      !length ||
      length > 4096 ||
      position > span ||
      offset + 30 + length + packed > start ||
      (method === 0 && packed !== size)
    )
      fail();
    const name = new Uint8Array(cd.buffer, p + 46, length);
    let raw;
    try {
      raw = decoder.decode(name);
    } catch {
      fail('Please export the ZIP with UTF-8 filenames.');
    }
    const path = raw
      .replaceAll('\\', '/')
      .replace(/^(?:\.\/)+/, '')
      .normalize('NFC');
    const parts = path.split('/');
    if (
      !path ||
      /^([a-z]:|\/)/i.test(path) ||
      Array.from(path).some((c) => c < ' ' || c === '\x7f') ||
      parts.some((s) => s === '..' || s === '.')
    )
      fail('The ZIP contains an unsafe path. Check the folder names.');
    if (
      path.endsWith('/') ||
      parts.includes('__MACOSX') ||
      parts.at(-1) === '.DS_Store' ||
      parts.at(-1).startsWith('._')
    )
      continue;
    if (size > MAX_ASSET || packed > MAX_ASSET + MiB) fail('Each source file must be 100 MiB or smaller.');
    total += size;
    if (total > 3072 * MiB) fail('Split this ZIP into batches of up to 3 GiB uncompressed.');
    const item = { path, flags, method, checksum, packed, size, name, offset };
    entries.push({
      path,
      size,
      crc: checksum.toString(16).padStart(8, '0'),
      blob: () => extract(file, start, item),
    });
  }
  if (position !== span) fail();
  if (!entries.length) fail('There are no files in this ZIP.');
  return entries;
}
