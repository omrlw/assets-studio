import { bindDraft, draftKey } from './context.js';
import { button, dialog, element } from './workspace.js';

export async function sourceDigest(text) {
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

export function writeImage(blob, text) {
  const payload = { 'image/png': blob };
  if (text !== undefined) payload['text/plain'] = new Blob([text], { type: 'text/plain' });
  return navigator.clipboard.write([new ClipboardItem(payload)]);
}

export async function capture(tile, rect, signal) {
  const asset = tile.asset;
  const [w, h] = artSize(tile);
  let blob;
  if (asset.image) {
    const response = await fetch(asset.url,{signal});
    if (!response.ok) throw Error('Image unavailable');
    blob = await response.blob();
  }
  else {
    const { png } = await import('./svg-export.js');
    const source = asset.format === 'svg' ? await (await fetch(asset.url,{signal})).text() : '';
    if (tile.asset !== asset) throw Error('Design changed');
    blob = await png(tile, source, signal);
  }
  signal?.throwIfAborted();
  if (!rect && !asset.image && asset.format === 'html') return blob;
  const bitmap = await createImageBitmap(blob);
  const source = document.createElement('canvas');
  const area = rect ?? { x: 0, y: 0, width: w, height: h };
  const ratio = Math.min(2, 4096 / Math.max(area.width, area.height));
  source.width = Math.max(1, Math.round(area.width * ratio));
  source.height = Math.max(1, Math.round(area.height * ratio));
  const ctx = source.getContext('2d');
  ctx.scale(source.width / area.width, source.height / area.height);
  ctx.translate(-area.x, -area.y);
  const fit = tile.asset.image || tile.asset.format === 'svg' ? Math.min(w / bitmap.width, h / bitmap.height) : 0;
  const dw = fit ? bitmap.width * fit : w,
    dh = fit ? bitmap.height * fit : h;
  try { ctx.drawImage(bitmap, (w - dw) / 2, (h - dh) / 2, dw, dh); }
  finally { bitmap.close(); }
  const png = await new Promise(resolve => source.toBlob(resolve));
  source.width = source.height = 0;
  if (!png) throw Error('Capture failed');
  return png;
}
async function snapshotPart(tile, rect) {
  const png = await capture(tile, rect);
  const [width, height] = artSize(tile);
  const area = rect || { width, height };
  return { ...(await bitmapPart(png, 'Selection.png')), w: area.width, h: area.height };
}
export async function extractParts(tile, selection, staticOnly = false) {
  const frame = tile.art.querySelector('iframe')?.contentWindow;
  const selectors = selection.map(p => p.link.target || '');
  let extracted;
  if (frame && !staticOnly && selectors.some(Boolean)) {
    extracted = await new Promise(resolve => {
      const { port1, port2 } = new MessageChannel();
      const timer = setTimeout(() => {
        port1.close();
        resolve(null);
      }, 3000);
      port1.onmessage = ({ data }) => {
        clearTimeout(timer);
        port1.close();
        resolve(Array.isArray(data) ? data : null);
      };
      frame.postMessage({ extract: selectors }, '*', [port2]);
    });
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
export const artSize = t => {
  const child = t.art.firstElementChild;
  if (child?.contentWindow) return [child.clientWidth, child.clientHeight];
  if (t.art.clientWidth && (child?.localName === 'img' || child?.comparisonStill)) return [t.art.clientWidth,t.art.clientHeight];
  return [Math.round(t.w / t.scale),Math.round(t.h / t.scale)];
};

// Composite just the requested designs, without viewer chrome or annotations.
async function composite(tiles, rects, signal) {
  if (tiles.length === 1) {
    let region;
    if (rects.length) {
      const x = Math.min(...rects.map(r => r.x)), y = Math.min(...rects.map(r => r.y));
      region = { x, y, width: Math.max(...rects.map(r => r.x + r.width)) - x,
        height: Math.max(...rects.map(r => r.y + r.height)) - y };
    }
    return capture(tiles[0], region, signal);
  }
  const canvas = document.createElement('canvas');
  const left = Math.min(...tiles.map(t => t.x)), top = Math.min(...tiles.map(t => t.y));
  const w = Math.max(...tiles.map(t => t.x + t.w)) - left, h = Math.max(...tiles.map(t => t.y + t.h)) - top;
  const scale = Math.min(2,4096 / Math.max(w,h));
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale,scale);
  try {
    for (const tile of tiles) {
      signal.throwIfAborted();
      const image = await createImageBitmap(await capture(tile, null, signal));
      try { ctx.drawImage(image, tile.x - left, tile.y - top, tile.w, tile.h); }
      finally { image.close(); }
    }
    return await new Promise(resolve => canvas.toBlob(resolve));
  } finally { canvas.width = canvas.height = 0; }
}

export function visualDialog(tiles, rects, links, prompt, copy, save, done) {
  const box = dialog('Copy visual reference');
  const status = element('small', 'Preparing PNG…');
  const text = element('textarea');
  text.ariaLabel = 'Visual reference context';
  bindDraft(box, text, draftKey('visual', links), () => prompt);
  text.className = 'visual-context';
  const image = element('img');
  image.alt = 'Visual reference';
  image.hidden = true;
  let url, blob;
  const controller = new AbortController();
  const originals = tiles.map(t => t.asset);
  const current = () => tiles.every((t,i) => t.isConnected && t.asset === originals[i]);
  const write = async combined => {
    if (!current()) { status.textContent = 'Design changed. Reopen this reference.'; return; }
    try {
      await writeImage(blob, combined ? text.value : undefined);
      box.close();
      done();
    } catch { status.textContent = 'Clipboard unavailable. Save PNG or copy text separately.'; }
  };
  const footer = element('div', null, 'row');
  const both = button('Image + text', () => write(true), true);
  const png = button('Image only', () => write(false));
  const download = button('Save PNG', () => save(blob, 'Reference.png'));
  both.disabled = png.disabled = download.disabled = true;
  footer.append(both,png,button('Text only', async () => {
    if (!current()) return status.textContent = 'Design changed. Reopen this reference.';
    if (await copy(text.value, 'Context copied')) status.textContent = 'Context copied';
  }),download);
  box.append(image,status,text,footer);
  box.addEventListener('close', () => {
    controller.abort();
    if (url) URL.revokeObjectURL(url);
  });
  composite(tiles,rects,controller.signal).then(result => {
    if (!box.open) return;
    if (!result || !current()) throw Error();
    blob = result;
    image.src = url = URL.createObjectURL(blob);
    image.hidden = false;
    status.textContent = 'Some apps paste only one format. Use the separate buttons if needed.';
    both.disabled = png.disabled = download.disabled = false;
  }).catch(() => { status.textContent = 'Capture unavailable. Try Focus or a smaller region.'; });
}

// Clipboard data identifies a local selection. Never take file operations or
// paths from pasted text, and never send the designs through the clipboard API
// just to duplicate them.
export const canvasType = 'application/x-open-canvas';
let clipboardChannel;
export function connectClipboard(storageId, current) {
  clipboardChannel?.close();
  if (!window.BroadcastChannel) return;
  clipboardChannel = new BroadcastChannel('open-canvas:' + storageId);
  clipboardChannel.onmessage = ({ data }) => {
    const copied = current();
    if (data?.request && data.request === copied?.token && copied.items)
      clipboardChannel.postMessage({ token: copied.token, items: copied.items });
  };
}
export function sharedSelection(token, tiles) {
  if (!clipboardChannel || !/^[a-f0-9-]{36}$/i.test(token)) return;
  return new Promise(resolve => {
    const channel = clipboardChannel;
    const timer = setTimeout(() => finish(), 240);
    function finish(items) {
      clearTimeout(timer);
      channel.removeEventListener('message', receive);
      resolve(items);
    }
    function receive({ data }) {
      if (data?.token !== token || !Array.isArray(data.items)) return;
      if (data.items.every(i => tiles.get(i?.path)?.asset.url === i?.url &&
          [i.x,i.y,i.w,i.h,i.scale].every(Number.isFinite) && i.w > 0 && i.h > 0 && i.scale > 0)) finish(data.items);
    }
    channel.addEventListener('message', receive);
    channel.postMessage({ request: token });
  });
}
window.addEventListener('pagehide', () => clipboardChannel?.close());
