// Loaded only for multi-downloads. Store the originals without recompression.
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
  return n;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return ~crc;
}

// ZIP fields are little-endian. Local and directory entries share the file metadata.
const word = n => Uint8Array.of(n, n >>> 8);
const dword = n => Uint8Array.of(n, n >>> 8, n >>> 16, n >>> 24);

export async function zip(assets) {
  const files = [], directory = [];
  const encoder = new TextEncoder();
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const local = dword(0x04034b50);
  const central = [dword(0x02014b50), word(20)];
  const fields = new Blob([word(20), word(0x800), word(0), word(time), word(date)]);
  const noExtra = word(0);
  const attributes = new Uint8Array(10);
  let offset = 0;
  let size = 0;
  if (assets.length >= 0xffff) throw new RangeError('ZIP64 required');

  for (const asset of assets) {
    const path = asset.path.replace(/^\.trash\//, '');
    if (/\\|:|(^|\/)\.\.?(\/|$)|^\//.test(path)) throw new Error('Invalid archive path');
    const name = encoder.encode(path);
    const response = await fetch(asset.url);
    if (!response.ok) throw new Error('File unavailable');
    const data = new Uint8Array(await response.arrayBuffer());
    const length = data.length;
    size += 46 + name.length;
    const next = offset + 30 + name.length + length;
    if (name.length > 0xffff || next + size >= 0xffffffff) throw new RangeError('ZIP64 required');

    const storedSize = dword(length);
    const metadata = [fields, dword(crc32(data)), storedSize, storedSize, word(name.length), noExtra];
    files.push(new Blob([local, ...metadata, name, data]));
    directory.push(...central, ...metadata, attributes, dword(offset), name);
    offset = next;
  }
  const end = [dword(0x06054b50), dword(0), word(assets.length), word(assets.length), dword(size), dword(offset), word(0)];
  return new Blob([...files, ...directory, ...end], { type: 'application/zip' });
}
