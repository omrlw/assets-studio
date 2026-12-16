import { bounds } from './geometry.js';
import { artSize, requestFrame } from './rendering.js';

const canvasType = 'application/x-open-canvas';
const paths = (items, library) => items.map(item => library + item.path).join('\n');
let copied, clipboardChannel;

export function snapshot(items, library, data, token = crypto.randomUUID()) {
  copied = { items, token };
  data?.setData(canvasType, token);
  data?.setData('text/plain', paths(items, library));
}

// Keep only a digest for large source files. Start writing while the user gesture is active.
export async function write(text, image, local) {
  let pending;
  if (image) {
    const payload = { 'image/png': image };
    if (text !== undefined) payload['text/plain'] = new Blob([text], { type: 'text/plain' });
    pending = navigator.clipboard.write([new ClipboardItem(payload)]);
  } else pending = navigator.clipboard.writeText(text);
  const [, digest] = await Promise.all([pending, local && sourceDigest(text)]);
  copied = local ? { ...local, digest } : null;
}

export function download(data, name) {
  const link = document.createElement('a');
  link.href = data instanceof Blob ? URL.createObjectURL(data) : data;
  link.download = name;
  link.click();
  if (data instanceof Blob) setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function sourceDigest(text) {
  const bytes = new TextEncoder().encode(text.replace(/\r\n?/g, '\n'));
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).join('.');
}
function base64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
async function bitmapPart(blob, name) {
  if (blob.size > 24 * 1024 * 1024) throw Error('Image exceeds 24 MiB');
  const image = await createImageBitmap(blob);
  const { width: w, height: h } = image;
  image.close();
  return { name, w, h, data: await base64(blob), bitmap: true, blob };
}
export async function importFile(file) {
  if (file.size > 24 * 1024 * 1024) throw Error('File exceeds 24 MiB');
  if (/\.(png|jpe?g|webp)$/i.test(file.name)) return bitmapPart(file, file.name);
  if (!/\.(svg|html|md|txt)$/i.test(file.name)) throw Error('Unsupported file · ' + file.name);
  return validateMarkup(file.name.replace(/(?:\.note)?\.(?:txt|md)$/i, '.note.md'), await file.text());
}

export async function encodePNG(canvas) {
  try {
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    if (!blob) throw Error('Capture failed');
    return blob;
  } finally {
    if (!canvas.comparisonStill) canvas.width = canvas.height = 0;
  }
}

async function snapshotPart(tile, rect) {
  const png = await composite([tile], rect ? [rect] : []);
  const [width, height] = artSize(tile);
  const area = rect || { width, height };
  return { ...(await bitmapPart(png, 'Selection.png')), w: area.width, h: area.height };
}
export async function extractParts(tile, selection, staticOnly = false) {
  const frame = tile.art.querySelector('iframe')?.contentWindow;
  const selectors = selection.map(p => p.link.target || '');
  let extracted;
  if (frame && !staticOnly && selectors.some(Boolean)) {
    const result = await requestFrame(frame, { extract: selectors }).catch(() => null);
    if (Array.isArray(result)) extracted = result;
  }
  return Promise.all(
    selection.map(async (p, i) => {
      const part = extracted?.[i];
      const sourceFolder = tile.folder;
      if (
        selectors[i] &&
        ['html', 'svg'].includes(part?.format) &&
        typeof part.data === 'string' &&
        [part.w, part.h].every(n => Number.isFinite(n) && n > 0 && n < 100000)
      ) {
        return { name: 'Selection.' + part.format, data: part.data, w: part.w, h: part.h, sourceFolder };
      }
      return { ...(await snapshotPart(tile, p.rect)), sourceFolder };
    })
  );
}
export function validateMarkup(name, data) {
  if (/\.svg$/i.test(name)) {
    const doc = new DOMParser().parseFromString(data, 'image/svg+xml');
    if (doc.documentElement.localName !== 'svg' || doc.querySelector('parsererror')) throw Error('Invalid SVG');
  }
  if (/\.html$/i.test(name) && !/<[a-z][^>]*>/i.test(data)) throw Error('Invalid HTML');
  if (!data.trim() || data.includes('\0')) throw Error('Empty or invalid text');
  return { name, data };
}
// Draw each source once. Encode only the final image, even for a multi-file reference.
export async function composite(tiles, rects = [], signal) {
  const single = tiles.length === 1;
  const first = tiles[0];
  const { renderCanvas } = await import('./svg-export.js');
  if (single && !rects.length && first.asset.format === 'html')
    return encodePNG(await renderCanvas(first, null, signal));

  const [width, height] = artSize(first);
  const area = single ? { x: 0, y: 0, w: width, h: height } : bounds(tiles);
  const { x, y, w, h } = rects.length
    ? bounds(rects.map(r => ({ x: r.x, y: r.y, w: r.width, h: r.height }))) : area;
  const scale = Math.min(2, 4096 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w * scale));
  canvas.height = Math.max(1, Math.ceil(h * scale));
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / w, canvas.height / h);
  ctx.translate(-x, -y);
  for (const tile of tiles) {
    signal?.throwIfAborted();
    const { asset } = tile;
    const image = asset.image
      ? await createImageBitmap(await (await fetch(asset.url, { signal })).blob())
      : await renderCanvas(tile, null, signal);
    try {
      signal?.throwIfAborted();
      if (tile.asset !== asset) throw Error('Design changed');
      const box = single ? area : tile;
      const fit = Math.min(box.w / image.width, box.h / image.height);
      const dw = asset.format === 'html' ? box.w : image.width * fit;
      const dh = asset.format === 'html' ? box.h : image.height * fit;
      ctx.drawImage(image, box.x + (box.w - dw) / 2, box.y + (box.h - dh) / 2, dw, dh);
    } finally {
      if (asset.image) image.close();
      else if (!image.comparisonStill) image.width = image.height = 0;
    }
  }
  return encodePNG(canvas);
}

// Clipboard data identifies a local selection. Never take file operations or
// paths from pasted text, and never send the designs through the clipboard API
// just to duplicate them.
export function connect(storageId) {
  clipboardChannel?.close();
  clipboardChannel = null;
  if (!storageId || !window.BroadcastChannel) return;
  clipboardChannel = new BroadcastChannel('open-canvas:' + storageId);
  clipboardChannel.onmessage = ({ data }) => {
    if (data?.request && data.request === copied?.token && copied.items)
      clipboardChannel.postMessage({ token: copied.token, items: copied.items });
  };
}
function sharedSelection(token, tiles) {
  if (!clipboardChannel || !/^[a-f0-9-]{36}$/i.test(token)) return;
  return new Promise(resolve => {
    const channel = clipboardChannel;
    const signal = AbortSignal.timeout(240);
    signal.onabort = () => resolve();
    channel.addEventListener('message', ({ data }) => {
      if (data?.token !== token || !Array.isArray(data.items)) return;
      if (data.items.every(i => tiles.get(i?.path)?.asset.url === i?.url &&
          [i.x,i.y,i.w,i.h,i.scale].every(Number.isFinite) && i.w > 0 && i.h > 0 && i.scale > 0)) resolve(data.items);
    }, { signal });
    channel.postMessage({ request: token });
  });
}

// Read event data synchronously. Toolbar reads may finish after a new copy.
export async function read(data, library, tiles) {
  const current = copied;
  let token, text, html, files;
  if (data) {
    token = data.getData(canvasType);
    text = data.getData('text/plain');
    html = data.getData('text/html');
    files = [...data.files];
  } else {
    for (const item of await navigator.clipboard.read()) {
      const image = item.types.find(type => /^image\/(png|webp|jpeg)$/.test(type));
      const readText = async type => item.types.includes(type) ? (await item.getType(type)).text() : '';
      text = await readText('text/plain');
      html = await readText('text/html');
      if (!text && !html && !image) continue;
      files = image ? [new File([await item.getType(image)], 'Clipboard.' + image.split('/')[1])] : [];
      if (copied !== current) return;
      if (!image && !html && current?.token && current.items && text === paths(current.items, library)) return current;
      break;
    }
    if (!files) throw Error('Clipboard unavailable');
  }
  if (token) return token === current?.token ? current : { items: await sharedSelection(token, tiles), token };
  if (text && current?.digest && await sourceDigest(text) === current.digest) return current;
  return { files, text, html };
}
