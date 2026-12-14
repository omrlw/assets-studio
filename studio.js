import { bounds, settle, snap, pack, bottom } from './geometry.js';
import { readNote, writeNote, describe, instructions } from './annotations.js';

const $ = selector => document.querySelector(selector);
const clone = id => document.getElementById(id).content.firstElementChild.cloneNode(true);
const main = $('main');
const viewport = $('#viewport');
const canvas = $('#canvas');
const gallery = $('#gallery');
const sections = $('#sections');
const layoutButton = $('#layout');
const noteButton = $('#note');
const editor = $('#note-editor');
const markdown = $('#markdown');
const search = $('#search');
const preview = $('#preview');
const playback = $('#playback');
const selection = $('#selection');
const sidebar = $('#sidebar');
const sideFolders = $('#folders');
const menu = $('#menu');
const allAssets = $('[data-folder=""]');
const trashButton = $('[data-folder=".trash"]');
const guide = $('dialog');
const svgExport = $('#svg-export');
const formats = $('#formats-list');
const supportLinks = $('#support-links');
const downloadButton = $('#download');
const emptyTrash = $('#empty-trash');
const deletedFolders = $('#deleted-folders');
const remove = $('#remove');
const restore = $('#restore');
const trash = '.trash';
const order = new Intl.Collator('en', { numeric: true });

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
if (mod === '⌘') {
  for (const button of document.querySelectorAll('[title*="Ctrl+"]')) button.title = button.title.replace('Ctrl', mod);
}

const tiles = new Map();
const collections = new Map();
const onscreen = new Set();
const stills = new Map();
let visible = [];
let selectionSet = new Set();
let selected = null;
let anchor = null;
let folder = '';
let trashCount = 0;
let galleryView = null;
let stopped = false;
let searchView;
let zoom = 100;
let pan;
let space = false;
let ranks = new Map();
let groups = [],
  expanded = new Set(),
  folderOrder = [];
const fileRows = new Map();
const parentPath = path => path.substring(0, path.lastIndexOf('/'));
const fileIcon = asset =>
  asset.image ? '#image-icon' : asset.format === 'md' ? '#note-icon' : asset.format === 'html' ? '#code' : '#vector';
let free = false,
  checkPlacement = true;
let width = 0,
  height = 0;
let boardLeft = 0,
  boardTop = 0,
  boardWidth = 0,
  boardHeight = 0;
let originX = 0,
  originY = 0;
let positions = new Map();
let library;
let pendingSelection;

const defaultSize = [248, 152],
  minWidth = 96,
  minHeight = 64,
  maxSize = 4096;
const gap = 32,
  captionHeight = 25;
let sizes = new Map();
const panelEdge = () => (sidebar.hidden ? 0 : sidebar.offsetLeft + sidebar.offsetWidth);
const initialView = (zoom = 100) => ({ left: -gap - panelEdge(), top: -18, zoom });
const rowGap = () => (folder ? gap : 40);
const folderOf = path => (path.startsWith(trash + '/') ? trash : path.substring(0, path.lastIndexOf('/')));
const folderLabel = path =>
  path
    .split('/')
    .map(
      part =>
        part
          .replace(/^\d+[-_]/, '')
          .replace(/[-_]/g, ' ')
          .trim() || part
    )
    .join(' / ');
const isNote = tile => tile?.asset.format === 'md';

const device = $('#device');
const custom = $('#custom-width');
const copyAI = $('#copy-ai');
const outline = $('#outline');
const hoverBox = $('#hover-box');
let comparison,
  returnTool = 'cursor',
  tool = 'cursor',
  sidebarWasHidden,
  storageId;
let designWidth,
  designHeight,
  autoScale = true;
let reference = '',
  region,
  hoverFrame,
  sequence = 0;
const isHand = () => space || tool === 'hand';
const picking = () => ['select', 'note'].includes(tool) && !space && !pan?.middle;
const frameWindow = (tile = selected) => tile?.art.firstElementChild?.contentWindow;
const inspect = (action, detail, tile = selected) =>
  frameWindow(tile)?.postMessage({ inspect: action, ...detail }, '*');
const visual = t =>
  comparison && comparison.widths.has(t)
    ? parseFloat(t.style.getPropertyValue('--factor')) || 1
    : galleryView
      ? 1
      : t.scale;
const artSize = t => {
  const frame = t.art.querySelector('iframe');
  return frame ? [frame.clientWidth, frame.clientHeight] : [t.art.clientWidth, t.art.clientHeight];
};
let picks = [],
  pendingPick;
function chooseTool(next) {
  if (!galleryView && next === 'interact') return;
  tool = main.dataset.tool = next;
  for (const id of ['cursor', 'select', 'note', 'hand', 'interact']) $('#' + id).ariaPressed = id === tool;
  viewport.classList.toggle('hand', isHand());
  clearReference();
  for (const art of onscreen) syncArt(art);
  viewport.focus({ preventScroll: true });
  saveSoon();
}
function clearReference() {
  if (reference) inspect('clear');
  reference = '';
  picks = [];
  pendingPick = null;
  sequence++;
  region = null;
  cancelAnimationFrame(hoverFrame);
  outline.hidden = hoverBox.hidden = true;
  document.querySelectorAll('.extra-outline').forEach(el => el.remove());
  copyAI.title = 'Start a prompt with the selected files';
  if (deferred.length || measured.size) resumeUpdates();
}
function showBox(box, rect, tile = selected, name = '') {
  if (!tile || !rect || ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)) {
    box.hidden = true;
    return;
  }
  if (box.parentElement !== tile) tile.append(box);
  const scale = visual(tile);
  box.hidden = false;
  box.dataset.label = name + ' ' + Math.round(rect.width) + ' × ' + Math.round(rect.height);
  Object.assign(box.style, {
    left: rect.x * scale + 'px',
    top: (galleryView && !comparison ? 0 : captionHeight) + rect.y * scale + 'px',
    width: rect.width * scale + 'px',
    height: rect.height * scale + 'px',
    outlineWidth: 150 / zoom + 'px'
  });
}
function point(event, tile = selected) {
  const rect = tile.art.getBoundingClientRect();
  const factor = 100 / zoom / visual(tile);
  return {
    x: Math.max(0, Math.min(rect.width, event.clientX - rect.left)) * factor,
    y: Math.max(0, Math.min(rect.height, event.clientY - rect.top)) * factor
  };
}
function regionBox({ x, y }) {
  return {
    x: Math.min(region.x, x),
    y: Math.min(region.y, y),
    width: Math.abs(x - region.x),
    height: Math.abs(y - region.y)
  };
}
function regionLink(tile, rect) {
  const { x, y, width: w, height: h } = rect,
    offset = tile.reading ?? { x: 0, y: 0 };
  return {
    region:
      'x=' +
      Math.round(x + offset.x) +
      ' y=' +
      Math.round(y + offset.y) +
      ' w=' +
      Math.round(w) +
      ' h=' +
      Math.round(h),
    viewport: artSize(tile).join('x')
  };
}
function paintPicks() {
  document.querySelectorAll('.extra-outline').forEach(el => el.remove());
  outline.hidden = hoverBox.hidden = true;
  picks.forEach(({ rect, tag }, i) => {
    const box = i === picks.length - 1 ? outline : document.createElement('div');
    if (box !== outline) box.className = 'extra-outline';
    showBox(box, rect, selected, tag);
  });
  reference = picks.map(p => describe(p.link)).join('\n');
  copyAI.title = promptText().slice(0, 300);
}
function lockPick(pick) {
  if (!pendingPick?.extend) picks = [];
  picks = picks.filter(p => describe(p.link) !== describe(pick.link));
  picks.push(pick);
  paintPicks();
  const { event, annotate, menuPoint } = pendingPick ?? {};
  pendingPick = null;
  if (annotate) openNote(undefined, event);
  else if (menuPoint) contextFor(selected, ...menuPoint);
}
viewport.addEventListener('pointermove', event => {
  if (!picking()) return;
  if (region) {
    if (event.pointerId !== region.id) return;
    const current = point(event);
    if (region.touch) {
      // A vertical swipe reads the page. A tap or diagonal drag still annotates.
      const dx = Math.abs(event.clientX - region.touch.x);
      const dy = Math.abs(event.clientY - region.touch.y);
      if (!region.scrolling && Math.max(dx, dy) < 8) return;
      if (region.scrolling || dy > 2 * dx) {
        region.scrolling = true;
        inspect('scroll', { x: region.x, y: region.y, dx: 0, dy: region.touch.lastY - current.y });
        region.touch.lastY = current.y;
        return;
      }
      region.touch = null;
    }
    showBox(outline, regionBox(current), selected, 'Region');
    return;
  }
  cancelAnimationFrame(hoverFrame);
  const tile = event.target.closest('.art')?.parentElement;
  if (!tile || isNote(tile)) {
    hoverBox.hidden = true;
    return;
  }
  hoverFrame = requestAnimationFrame(() => {
    if (!picking() || region) return;
    if (frameWindow(tile)) inspect('hover', { ...point(event, tile), seq: sequence }, tile);
    else {
      const [width, height] = artSize(tile);
      showBox(hoverBox, { x: 0, y: 0, width, height }, tile, tile.asset.name);
    }
  });
});
viewport.onpointerleave = () => {
  hoverBox.hidden = true;
  cancelAnimationFrame(hoverFrame);
};
viewport.addEventListener('pointerup', event => {
  if (!region || region.id !== event.pointerId) return;
  if (region.scrolling) {
    region = null;
    resumeUpdates();
    return;
  }
  const end = point(event),
    rect = regionBox(end);
  region = null;
  resumeUpdates();
  pendingPick = { event, extend: event.shiftKey || event.ctrlKey || event.metaKey, annotate: tool === 'note' };
  if ((Math.min(rect.width, rect.height) * visual(selected) * zoom) / 100 < 4) {
    outline.hidden = true;
    if (frameWindow()) return inspect('pick', { ...end, seq: ++sequence });
    if (tool === 'note') openNote(undefined, event);
    return;
  }
  lockPick({ link: regionLink(selected, rect), rect, tag: 'Region' });
});
viewport.onpointercancel = () => {
  if (region) clearReference();
  if (pan?.middle) cancelDrag();
};
function focusMessage(data, tile) {
  if (Array.isArray(data.anchors)) return updatePins(tile, data.anchors);
  if ([data?.reading?.x, data?.reading?.y].every(Number.isFinite)) {
    const previous = tile.reading ?? { x: 0, y: 0 };
    tile.reading = { x: data.reading.x, y: data.reading.y };
    if (
      comparison &&
      $('#sync-scroll').ariaPressed === 'true' &&
      tile.art.matches(':hover') &&
      (previous.x !== tile.reading.x || previous.y !== tile.reading.y)
    ) {
      for (const peer of comparison.items) if (peer !== tile) inspect('restore', tile.reading, peer);
    }
    if (tile.links?.some(l => l.region)) updatePins(tile);
    if (tile === selected && reference) {
      for (const pick of picks) {
        pick.rect.x += previous.x - tile.reading.x;
        pick.rect.y += previous.y - tile.reading.y;
      }
      if (data.rect && picks.at(-1)?.link.target) picks.at(-1).rect = data.rect;
      paintPicks();
    }
    hoverBox.hidden = true;
  } else if (picking() && data.seq === sequence && !region) {
    if (data.inspect === 'hover' && tile.art.matches(':hover'))
      showBox(hoverBox, data.rect, tile, String(data.tag).slice(0, 30));
    if (tile !== selected) return;
    if (data.inspect === 'restored' && Array.isArray(data.results)) {
      picks = picks.flatMap((pick, i) => {
        if (!pick.link.target) return [pick];
        const result = data.results[i];
        return result?.rect
          ? [{ ...pick, rect: result.rect, link: { ...pick.link, text: String(result.text ?? '').slice(0, 56) } }]
          : [];
      });
      paintPicks();
      if (!picks.length) notify('Target unavailable');
      return;
    }
    if (data.inspect === 'missing') {
      clearReference();
      return notify('Target unavailable');
    }
    if (data.inspect === 'pick' && data.rect && typeof data.target === 'string') {
      const rect = data.rect;
      if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)) return;
      const link = data.target
        ? { target: data.target.slice(0, 240), text: String(data.text || '').slice(0, 64) }
        : regionLink(tile, rect);
      lockPick({ link, rect, tag: String(data.tag).slice(0, 32) });
    }
  }
}

function frameView(fit = true) {
  clearReference();
  const available = Math.max(1, width - 24);
  designWidth = device.value === 'custom' ? custom.valueAsNumber : Number(device.value) || available;
  const natural = Math.min(1, available / designWidth);
  const scale = fit ? natural : zoom / 100;
  designHeight = Math.min(4096, Math.max(1, Math.floor((height - 12) / natural)));
  gallery.style.setProperty('--device-width', designWidth + 'px');
  gallery.style.setProperty('--device-height', designHeight + 'px');
  autoScale = fit;
  applyView({ left: (designWidth * scale - width) / 2, top: 0, zoom: scale * 100 });
}

device.onchange = custom.onchange = () => {
  custom.hidden = device.value !== 'custom';
  custom.value = Math.min(4096, Math.max(160, Math.round(custom.valueAsNumber || 1024)));
  if (comparison) {
    comparison.auto = true;
    layoutComparison();
  } else frameView();
  if (!custom.hidden && document.activeElement === device) custom.select();
  else viewport.focus({ preventScroll: true });
};
function designLink() {
  const hash = galleryView && selected ? '#' + encodeURIComponent(selected.title) : '';
  history.replaceState(null, '', location.pathname + hash);
}
function openLink() {
  if (!location.hash) return setView(false);
  let tile;
  try {
    tile = tiles.get(decodeURIComponent(location.hash.slice(1)));
  } catch {}
  if (!tile || isNote(tile)) return notify('Design unavailable');
  if (tile.hidden) openFolder(tile.folder);
  select(tile);
  setView(true);
}
window.onhashchange = openLink;

function animate(element, frames, duration = 150) {
  if (!reducedMotion.matches) return element.animate(frames, { duration, easing: 'cubic-bezier(.2,.75,.25,1)' });
}

function normalize(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[-_]/g, ' ');
}

async function freeze(art, frame) {
  if (frame.onload || frame.capturing) return;
  frame.capturing = true;
  const { asset } = art.parentElement;
  const needed = () => frame.isConnected && stopped && !galleryView;
  try {
    const { still } = await import('./svg-export.js');
    if (!needed()) return;
    const bitmap = await still(frame);
    if (!needed()) return;
    // Bound the cache when scrolling through long collections.
    if (stills.size >= 32) stills.delete(stills.keys().next().value);
    stills.set(asset, bitmap);
    art.replaceChildren(bitmap);
  } catch {
    if (!needed()) return;
    art.replaceChildren();
    notify('Could not freeze ' + asset.name + '. Double-click to preview.');
  } finally {
    frame.capturing = false;
  }
}

// Keep the tile for layout and search. Only visible artwork needs a live document.
function syncArt(art, reload = false) {
  const tile = art.parentElement;
  const { format, url, name } = tile.asset;
  if (document.hidden || (galleryView && (comparison ? !inComparison(tile) : tile !== selected))) {
    art.firstChild?.remove();
    return;
  }
  if (format === 'md') {
    if (reload || !art.firstChild) renderNote(art, tile.asset);
    return;
  }
  const current = art.firstElementChild;
  const focused =
    !tile.asset.image &&
    (!!galleryView ||
      (picking() && !stopped) ||
      tile.links?.some(link => link.target || link.region) ||
      (format === 'html' && !reload && current?.focused && !stopped));
  const live = focused || format === 'html' || tile.asset.liveSVG;
  const freezeHTML = live && stopped && !galleryView;
  const bitmap = freezeHTML && stills.get(tile.asset);
  if (bitmap) {
    if (current !== bitmap) art.replaceChildren(bitmap);
    return;
  }
  const tabIndex = picking() || (galleryView && tool !== 'interact') ? -1 : 0;
  if (current && current.focused === focused && !reload && current.localName !== 'canvas') {
    if (live) {
      current.tabIndex = tabIndex;
      if (focused) current.contentWindow?.postMessage({ canvasMode: !galleryView }, '*');
    }
    if (freezeHTML) freeze(art, current);
    return;
  }
  const media = clone(live ? 'html' : 'svg');
  media.focused = focused;
  if (live) {
    media.tabIndex = tabIndex;
    media.title = name;
    media.onload = () => {
      media.onload = null;
      if (!media.isConnected) return;
      if (focused) media.contentWindow?.postMessage({ canvasMode: !galleryView }, '*');
      if (focused && tile.reading) inspect('restore', tile.reading, tile);
      if (focused && tile === selected && picks.length) {
        inspect('restorePicks', { links: picks.map(p => p.link), seq: ++sequence });
      }
      if (tile.links?.length) refreshPins(tile);
      revealTarget(tile);
      if (stopped && !galleryView) freeze(art, media);
    };
  } else {
    media.onload = () => {
      if (!media.isConnected) return;
      const [w, h] = tile.asset.dimensions ?? [media.naturalWidth, media.naturalHeight];
      naturalSize(tile, w, h, true);
    };
    media.onerror = () => {
      if (!media.isConnected) return;
      tile.classList.add('invalid');
      tile.label.textContent = 'Invalid image · ' + name;
    };
  }
  media.src = focused ? url + '&focus' : live ? url + '&run' : url;
  art.replaceChildren(media);
}

const previews = new IntersectionObserver(
  entries => {
    for (const { target, isIntersecting } of entries) {
      if (target.isConnected && isIntersecting) {
        onscreen.add(target);
        syncArt(target);
        if (target.parentElement.links?.length) refreshPins(target.parentElement);
      } else if (onscreen.delete(target)) {
        target.firstChild?.remove();
        target.parentElement?.querySelectorAll('.pin').forEach(pin => pin.remove());
      }
    }
  },
  { root: viewport }
);

function syncHTML() {
  for (const art of onscreen) syncArt(art);
}

function setPlayback(stop) {
  stopped = stop;
  if (!stop) stills.clear();
  main.classList.toggle('stopped', stopped);
  playback.title = playback.ariaLabel = (stopped ? 'Play' : 'Pause') + ' live previews in Canvas';
  playback.disabled = false;
  syncHTML();
}
playback.onclick = () => {
  setPlayback(!stopped);
  remember();
};

document.onvisibilitychange = () => {
  for (const art of onscreen) {
    if (document.hidden) art.replaceChildren();
    else {
      previews.unobserve(art);
      previews.observe(art);
    }
  }
};

function createTile(asset) {
  const { path, format } = asset;
  const tile = clone('asset');
  tile.title = path;
  tile.asset = asset;
  restoreSize(tile);
  tile.folder = folderOf(path);
  tile.button = tile.querySelector('button');
  tile.button.title = path + ' · Drag to move · Double-click to rename (F2)';
  tile.button.querySelector('small').textContent = folderLabel(tile.folder) || 'Root';
  tile.label = tile.button.querySelector('span');
  tile.art = tile.querySelector('.art');
  if (format === 'html') tile.art.classList.add('html');
  tile.querySelector('use').setAttribute('href', fileIcon(asset));
  tiles.set(path, tile);
  previews.observe(tile.art);
  return tile;
}

// Inserting only new nodes preserves iframe state and keyboard focus.
function insertNew(container, items, compare = order.compare) {
  let next = container.firstElementChild;
  for (const path of [...items.keys()].sort(compare)) {
    const item = items.get(path);
    if (!item.isConnected) container.insertBefore(item, next);
    next = item.nextElementSibling;
  }
}

function updateFolders(folders = collections.keys()) {
  const counts = new Map();
  for (const path of folders) counts.set(path, 0);
  for (const { folder } of tiles.values()) {
    if (folder) counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  trashCount = counts.get(trash) ?? 0;
  counts.delete(trash);
  emptyTrash.disabled = !(trashCount || deletedFolders.childElementCount) || emptyTrash.ariaBusy === 'true';
  for (const [path, button] of collections) {
    if (counts.has(path)) continue;
    button.remove();
    collections.delete(path);
  }
  for (const [path, count] of counts) {
    let row = collections.get(path);
    if (!row) {
      row = clone('collection');
      const button = row.querySelector('button');
      button.dataset.folder = path;
      button.title = path + ' · Drag to reorder · Double-click to rename (F2)';
      button.querySelector('span').textContent = path.split('/').at(-1);
      const twist = document.createElement('button');
      twist.className = 'disclosure';
      twist.textContent = '›';
      twist.ariaLabel = 'Toggle ' + path;
      twist.onclick = () => {
        if (!expanded.delete(path)) expanded.add(path);
        renderTree();
        twist.focus({ preventScroll: true });
        saveSoon();
      };
      row.append(twist);
      button.ondblclick = () => editFolder(row, path);
      const copyPath = row.querySelector('.copy-path');
      copyPath.title = copyPath.ariaLabel = 'Copy path (' + mod + '+Shift+C) · ' + library + path + '/';
      copyPath.onclick = () => copy([path + '/']);
      const discard = row.querySelector('.remove-folder');
      discard.title = discard.ariaLabel = 'Move folder to Trash (Delete) · ' + path;
      discard.onclick = () => changeFolderTrash(discard, path);
      collections.set(path, row);
    }
    const label = row.querySelector('small');
    if (label.textContent !== String(count)) label.textContent = count;
  }
  renderTree();
  allAssets.querySelector('small').textContent = tiles.size - trashCount;
}

function expandTo(path) {
  let changed = false;
  for (let p = path; p; p = parentPath(p))
    if (!expanded.has(p)) {
      expanded.add(p);
      changed = true;
    }
  return changed;
}
function renderTree() {
  const orderMap = loadOrder('/');
  const rank = path => orderMap.get(path) ?? Infinity;
  const children = new Map(),
    files = new Map();
  function add(map, key, value) {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  }
  for (const path of collections.keys()) add(children, parentPath(path), path);
  for (const tile of tiles.values()) if (tile.folder !== trash) add(files, tile.folder, tile);
  const rows = [];
  folderOrder = [];
  fileRows.clear();
  function visit(parent, show, depth) {
    for (const path of (children.get(parent) ?? []).sort((a, b) => rank(a) - rank(b) || order.compare(a, b))) {
      folderOrder.push(path);
      const row = collections.get(path);
      row.style.setProperty('--indent', Math.min(72, depth * 13) + 'px');
      row.querySelector('.disclosure').ariaExpanded = expanded.has(path);
      if (show) rows.push(row);
      visit(path, show && expanded.has(path), depth + 1);
    }
    if (!show) return;
    for (const tile of (files.get(parent) ?? []).sort((a, b) => order.compare(a.title, b.title))) {
      const button = document.createElement('button');
      button.className = 'tree-file';
      button.style.paddingLeft = Math.min(96, depth * 13 + 24) + 'px';
      button.title = tile.title;
      button.draggable = true;
      button.ariaPressed = selectionSet.has(tile);
      const name = document.createElement('span');
      name.textContent = tile.asset.name;
      button.append(tile.button.querySelector('svg').cloneNode(true), name);
      button.onclick = e => locate(tile, e);
      button.ondblclick = () => togglePreview();
      button.ondragstart = e => {
        if (!selectionSet.has(tile)) locate(tile, e);
        e.dataTransfer.setData('application/x-canvas-move', storageId);
        e.dataTransfer.effectAllowed = 'move';
        sidebar.classList.add('receiving');
      };
      button.ondragend = () => sidebar.classList.remove('receiving');
      rows.push(button);
      fileRows.set(tile, button);
    }
  }
  visit('', true, 0);
  sideFolders.replaceChildren(...rows);
}
function locate(tile, event = {}) {
  if (!tile?.isConnected) return;
  if (tile.hidden && tile.note?.links.some(l => targetOf(l))) return locateNote(tile);
  setView(false);
  if (tile.hidden || search.value) openFolder(tile.folder);
  if (width < 730) showSidebar(false);
  select(tile, event);
  const edge = panelEdge(),
    scale = zoom / 100;
  const view = camera();
  if (tile.w * scale > width - edge - 32 || (tile.h + captionHeight) * scale > height - 32) fit([tile]);
  else if (
    tile.x * scale < view.left + edge ||
    tile.y * scale < view.top ||
    (tile.x + tile.w) * scale > view.left + width ||
    bottom(tile) * scale > view.top + height
  ) {
    applyView({
      zoom,
      left: (tile.x + tile.w / 2) * scale - (width + edge) / 2,
      top: (tile.y + (tile.h + captionHeight) / 2) * scale - height / 2
    });
  }
}
let destination;
sidebar.ondragover = e => {
  const row = e.target.closest('[data-folder]');
  if (!row || row === trashButton || !e.dataTransfer.types.includes('application/x-canvas-move')) return;
  e.preventDefault();
  destination?.classList.remove('destination');
  destination = row;
  row.classList.add('destination');
};
sidebar.ondragleave = () => destination?.classList.remove('destination');
sidebar.ondrop = e => {
  const row = e.target.closest('[data-folder]');
  if (!row || row === trashButton || e.dataTransfer.getData('application/x-canvas-move') !== storageId) return;
  e.preventDefault();
  sidebar.classList.remove('receiving');
  sidebar.ondragleave();
  drop({ path: row.dataset.folder });
};
function markFolder() {
  emptyTrash.hidden = folder !== trash;
  const button = collections.get(folder)?.firstElementChild ?? (folder === trash ? trashButton : allAssets);
  if (button.ariaPressed === 'true') return;
  $('nav [data-folder][aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
  button.ariaPressed = true;
  button.scrollIntoView({ block: 'nearest' });
}

const connection = $('#connection');
const events = new EventSource('events');
events.onopen = events.onerror = () => {
  const online = events.readyState === EventSource.OPEN;
  connection.classList.toggle('online', online);
  connection.textContent = online ? 'Live sync' : 'Reconnecting…';
};

function openLibrary(root, folders, project) {
  storageId = project;
  try {
    sizes = new Map(readPreference('sizes:' + storageId));
  } catch {
    sizes = new Map();
  }
  library = $('#directory').textContent = root;
  select(null);
  const preferences = readPreference('studio:' + storageId) ?? {};
  $('#pins').ariaPressed = preferences.pins !== false;
  if (['Grid', 'Side by side', 'Switch'].includes(preferences.comparison))
    $('#comparison').value = preferences.comparison;
  expanded = new Set(Array.isArray(preferences.expanded) ? preferences.expanded : []);
  if (['cursor', 'select', 'hand', 'note'].includes(preferences.tool)) chooseTool(preferences.tool);
  setPlayback(!!preferences.stopped);
  folder = preferences.folder === trash || folders.includes(preferences.folder) ? preferences.folder : '';
  if (folder !== trash) expandTo(parentPath(folder));
  sidebar.hidden = preferences.hidden ?? main.clientWidth <= 730;
  menu.ariaExpanded = !sidebar.hidden;
  for (const input of document.getElementsByName('background')) {
    if (input.value === preferences.background) input.checked = true;
  }
  ranks = loadOrder();
  loadLayout();
}

// On (re)connect the server sends the full index. Later messages contain edits
// and deletions only, so an ordinary save leaves other previews running.
let assigningRename = false,
  changingTrash = false;
function updatingFiles() {
  return assigningRename || movingFiles || replaying || changingTrash;
}
const deferred = [];
function resumeUpdates() {
  queueMicrotask(() => {
    if (pan || region || updatingFiles()) return;
    while (deferred.length) updateLibrary(deferred.shift());
    if (pendingNotes) {
      pendingNotes = false;
      indexNotes();
      filter();
    }
    if (measured.size && !galleryView) applyMeasurements();
  });
}
events.onmessage = ({ data }) => {
  if (pan || region || updatingFiles()) deferred.push(data);
  else updateLibrary(data);
};
function updateLibrary(data) {
  const { assets, root, folders, deleted, trashRevision, project } = JSON.parse(data);
  const initial = root && root !== library;
  if (initial) openLibrary(root, folders, project);
  if (root && tiles.size) {
    const paths = new Set(assets.map(asset => asset.path));
    for (const path of tiles.keys()) if (!paths.has(path)) assets.push({ path });
  }
  let added = false;
  let removed = false;
  let orderChanged = false;
  let refilter = false;
  for (const asset of assets) {
    const current = tiles.get(asset.path);
    if (!asset.url) {
      if (!current) continue;
      stills.delete(current.asset);
      previews.unobserve(current.art);
      onscreen.delete(current.art);
      current.remove();
      tiles.delete(asset.path);
      if (ranks.delete(asset.path)) orderChanged = true;
      removed = true;
      continue;
    }
    if (current?.asset.url === asset.url) continue;
    if (current) stills.delete(current.asset);
    else added = true;
    const tile = current ?? createTile(asset);
    if (!current || tile.asset?.title !== asset.title || tile.classList.contains('invalid')) {
      tile.key = normalize(asset.title + ' ' + asset.path);
      tile.label.textContent = asset.title;
      tile.classList.remove('invalid');
      if (search.value) refilter = true;
    }
    tile.asset = asset;
    if (isNote(tile) && tile.folder !== trash) loadNote(tile, asset);
    if (tile === selected) {
      formats.hidePopover();
      if (!picking()) clearReference();
    }
    if (tile.art.firstChild) syncArt(tile.art, true);
  }
  if (orderChanged) saveOrder();
  if (added) insertNew(gallery, tiles);
  if (deleted && deletedFolders.dataset.revision !== trashRevision) {
    deletedFolders.dataset.revision = trashRevision;
    deletedFolders.replaceChildren(
      ...deleted.map(({ path, original }) => {
        const button = document.createElement('button');
        const label = document.createElement('span');
        button.key = normalize(original);
        label.textContent = original;
        button.append($('#collection').content.querySelector('svg').cloneNode(true), label, 'Restore');
        button.title = button.ariaLabel = 'Restore folder · ' + original;
        button.onclick = () => changeFolderTrash(button, path, true);
        return button;
      })
    );
  }
  if (comparison && comparison.items.some(t => !t.isConnected)) setView(false);
  if (added || removed || folders) {
    updateFolders(folders);
    if (folder && folder !== trash && !collections.has(folder)) openFolder('');
    else {
      markFolder();
      filter();
    }
  } else if (refilter) filter();
  if (removed || added || folders) indexNotes();
  if (initial) {
    restoreView();
    openLink();
  }
  if (pendingSelection) selectPaths(pendingSelection);
}

function selectPaths(paths) {
  pendingSelection = paths.every(path => tiles.has(path)) ? null : paths;
  const next = paths.map(path => tiles.get(path)).filter(tile => tile && !tile.hidden);
  if (next.length) {
    updateSelection(new Set(next), (anchor = next[0]));
    if (next[0].title === revealNote) {
      revealNote = null;
      next[0].scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const left = next[0].getBoundingClientRect().left;
      if (left < panelEdge()) viewport.scrollBy(left - panelEdge() - gap, 0);
    }
  }
}

function select(tile, { ctrlKey, metaKey, shiftKey } = {}) {
  pendingSelection = null;
  const next = new Set(tile && (ctrlKey || metaKey) ? selectionSet : null);
  if (shiftKey && anchor && tile) {
    const start = Math.min(anchor.index, tile.index);
    const end = Math.max(anchor.index, tile.index);
    for (let i = start; i <= end; i++) next.add(visible[i]);
  } else {
    anchor = tile;
    if (tile && !next.delete(tile)) next.add(tile);
  }
  updateSelection(next, tile);
}

function updateSelection(next, current) {
  for (const tile of selectionSet) if (!next.has(tile)) tile.button.ariaPressed = false;
  for (const tile of next) if (!selectionSet.has(tile)) tile.button.ariaPressed = true;
  if (current !== selected && reference) clearReference();
  for (const tile of selectionSet) if (!next.has(tile) && fileRows.has(tile)) fileRows.get(tile).ariaPressed = false;
  selectionSet = next;
  selected = next.has(current) ? current : next.values().next().value;
  const count = next.size;
  if (!pan?.box && selected && selected.folder !== trash && expandTo(selected.folder)) {
    renderTree();
    saveSoon();
  }
  for (const tile of next) if (fileRows.has(tile)) fileRows.get(tile).ariaPressed = true;
  if (selected && !sidebar.hidden && !pan?.box) fileRows.get(selected)?.scrollIntoView({ block: 'nearest' });
  $('#arrange').hidden = count < 2 || !!galleryView;
  $('#compare').hidden = !comparison && (!!galleryView || [...next].filter(t => !isNote(t)).length < 2);
  if (galleryView && count && !comparison) designLink();
  if (!count) setView(false);
  $('#selection span').textContent = count > 1 ? count + ' selected' : (selected?.asset.name ?? 'No selection');
  selection.title = count
    ? 'Copy path' +
      (count > 1 ? 's' : '') +
      ' (' +
      mod +
      '+Shift+C)' +
      (count === 1 ? ' · ' + library + selected.title : '')
    : '';
  selection.querySelector('svg').toggleAttribute('hidden', count > 1);
  remove.hidden = !count || folder === trash;
  restore.hidden = !count || folder !== trash;
  formats.hidePopover();
  const note = isNote(selected) && count === 1;
  $('#formats').disabled = count !== 1 || note || !!selected?.asset.image;
  preview.disabled = count !== 1 || (note && folder === trash);
  if (!galleryView) {
    preview.querySelector('span').textContent = note ? 'Edit' : 'Focus';
    preview.querySelector('use').setAttribute('href', note ? '#note-icon' : '#expand');
    preview.title = preview.ariaLabel = note ? 'Edit note (F)' : 'Focus (F)';
  }
  noteButton.title = 'Notes (N) · Click a target or drag a region';
  copyAI.disabled = selection.disabled = $('#copy').disabled = !count;
  downloadButton.disabled = !count || downloadButton.ariaBusy === 'true';
  downloadButton.title = downloadButton.ariaLabel =
    (count > 1 ? 'Download ' + count + ' originals as ZIP' : 'Download original') + ' (' + mod + '+Shift+D)';
  downloadButton.querySelector('span').textContent = count > 1 ? 'Download ZIP' : 'Download';
}

// Gallery children already follow filename order. Stable sort preserves it for unranked tiles.
function sortTiles(items, positions = ranks) {
  if (!positions.size) return;
  const rank = tile => positions.get(tile.title) ?? Infinity;
  items.sort((a, b) => rank(a) - rank(b));
}

function filter(reset = false) {
  checkPlacement = true;
  const query = normalize(search.value.trim());
  let showDeleted = false;
  if (folder === trash) {
    for (const button of deletedFolders.children) {
      button.hidden = !button.key.includes(query);
      if (!button.hidden) showDeleted = true;
    }
  }
  deletedFolders.hidden = !showDeleted;
  const byFolder = new Map([[folder, []]]);
  if (!folder) for (const path of folderOrder) byFolder.set(path, []);
  for (const tile of gallery.children) {
    if (!tile.asset) continue;
    const group = byFolder.get(tile.folder);
    const hidden = !group || !tile.key.includes(query) || !!tile.note?.links.some(link => targetOf(link));
    if (tile.hidden !== hidden) tile.hidden = hidden;
    if (!hidden) group.push(tile);
  }
  groups = [];
  visible = [];
  let designs = 0;
  for (const [path, items] of byFolder) {
    if (!items.length) continue;
    sortTiles(items);
    groups.push({ path, items });
    for (const tile of items) {
      if (!isNote(tile)) designs++;
      tile.index = visible.length;
      visible.push(tile);
    }
  }
  noteButton.disabled = folder === trash;
  layoutButton.disabled = !visible.length;
  layout();
  if (reset) select(null);
  else {
    const remaining = [...selectionSet].filter(tile => tile.isConnected && !tile.hidden);
    if (remaining.length !== selectionSet.size) updateSelection(new Set(remaining), selected);
    if (!anchor?.isConnected || anchor.hidden) anchor = selected;
  }
  $('#stepper').hidden = designs < 2;
  $('#empty').hidden = visible.length > 0 || showDeleted;
  if (!visible.length && !showDeleted) {
    const [title, hint] = query
      ? ['No matching assets', 'Try another name or folder.']
      : folder === trash
        ? ['Trash is empty', '']
        : folder
          ? ['This folder is empty', 'Save an SVG or HTML file in ' + library + folder + '/']
          : ['Your canvas is ready', 'Save an SVG or HTML file in ' + library];
    $('#instructions').hidden = !!query || folder === trash;
    $('#empty strong').textContent = title;
    $('#empty span').textContent = hint;
  }
}

// Keep the same live documents while changing each preview's actual CSS viewport.
const sizeKey = (path, scope = folder) => path + '\0' + scope;
function setTileSize(tile, w, h, scale = tile.scale ?? 1) {
  tile.w = w;
  tile.h = h;
  tile.scale = scale;
  tile.style.setProperty('--tile-width', w + 'px');
  tile.style.setProperty('--art-height', h + 'px');
  tile.style.setProperty('--visual', scale);
  tile.dataset.size = Math.round(w / scale) + ' × ' + Math.round(h / scale) + ' · ' + Math.round(scale * 100) + '%';
}
function restoreSize(tile) {
  const size = sizes.get(sizeKey(tile.title)) ?? sizes.get(tile.title);
  const valid =
    Array.isArray(size) &&
    size.length >= 2 &&
    size.every(Number.isFinite) &&
    Math.min(...size.slice(0, 2)) > 0 &&
    Math.max(...size) <= maxSize;
  tile.manual = valid;
  const initial = tile.asset.format === 'html' ? [360, 216, 0.75] : defaultSize;
  const [w, h, scale = 1] = valid ? size : (tile.natural ?? initial);
  setTileSize(tile, w, h, scale);
}
function naturalSize(tile, w, h, compact = false) {
  if (![w, h].every(n => Number.isFinite(n) && n > 0 && n < 100000) || tile.manual || galleryView) return;
  const scale = Math.min(1, Math.max(200, Math.min(520, width - panelEdge() - 70)) / w, 560 / h);
  const next = [
    Math.max(minWidth, Math.round(w * scale)),
    Math.max(minHeight, Math.round(h * scale)),
    compact ? 1 : scale
  ];
  if (tile.natural?.every((n, i) => n === next[i])) return;
  tile.natural = next;
  if (!autoFrame) autoFrame = requestAnimationFrame(applyMeasurements);
  measured.add(tile);
}
let autoFrame;
const measured = new Set();
function applyMeasurements() {
  autoFrame = null;
  if (pan || region || galleryView) return;
  for (const tile of measured)
    if (tile.isConnected && !tile.manual) {
      restoreSize(tile);
      if (free) avoid(tile);
    }
  measured.clear();
  layout();
}
function avoid(tile) {
  if (!positions.has(tile.title) || tile.hidden) return;
  const { dx, dy } = settle(
    [tile],
    visible.filter(t => t !== tile)
  );
  if (dx || dy) {
    place(tile, tile.x + dx, tile.y + dy, tile.layer);
    positions.set(tile.title, [tile.x, tile.y]);
    savePositions();
  }
}
function saveSizes() {
  try {
    const key = 'sizes:' + storageId;
    if (sizes.size) localStorage.setItem(key, JSON.stringify([...sizes]));
    else localStorage.removeItem(key);
  } catch {
    notify('Could not save preview sizes');
  }
}
function moveSizes(from, to) {
  let changed = false;
  for (const [key, size] of [...sizes]) {
    const [path, scope] = key.split('\0');
    if (path !== from && !path.startsWith(from + '/')) continue;
    const next = to + path.slice(from.length);
    sizes.delete(key);
    const targetScope =
      scope === from || scope?.startsWith(from + '/')
        ? to + scope.slice(from.length)
        : scope === parentPath(from)
          ? parentPath(to)
          : scope;
    sizes.set(scope === undefined ? next : sizeKey(next, targetScope), size);
    if (tiles.has(next)) restoreSize(tiles.get(next));
    changed = true;
  }
  if (changed) {
    saveSizes();
    layout();
  }
}

// Each collection starts with its existing layout. The first free drag pins
// the current positions, including the designs that were not moved.
const positionKey = scope => 'positions:' + storageId + '/' + scope;
function loadLayout() {
  positions = loadPositions();
  for (const tile of tiles.values()) restoreSize(tile);
  free = readPreference(viewKey(folder))?.free ?? !!positions.size;
}

function pinLayout() {
  if (free && positions.size) return;
  for (const tile of visible) if (!positions.has(tile.title)) positions.set(tile.title, [tile.x, tile.y]);
  free = true;
}

layoutButton.onclick = () => {
  if (pan || galleryView) return;
  const before = boardState();
  if (free) free = false;
  else if (positions.size) free = true;
  else pinLayout();
  savePositions();
  layout();
  if (selected) {
    const edge = panelEdge();
    applyView({
      zoom,
      left: ((selected.x + selected.w / 2) * zoom) / 100 - (width + edge) / 2,
      top: ((selected.y + selected.h / 2) * zoom) / 100 - height / 2
    });
  } else if (free) fit();
  else applyView(initialView(zoom));
  boardChange(before);
  remember();
};
function loadPositions(scope = folder) {
  try {
    const saved = new Map(readPreference(positionKey(scope)));
    for (const [path, point] of saved) {
      if (typeof path !== 'string' || !Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite))
        saved.delete(path);
    }
    return saved;
  } catch {
    return new Map();
  }
}
function savePositions(points = positions, scope = folder, previous = scope) {
  try {
    if (points.size) localStorage.setItem(positionKey(scope), JSON.stringify([...points]));
    else localStorage.removeItem(positionKey(scope));
    if (previous !== scope) localStorage.removeItem(positionKey(previous));
  } catch {
    notify('Could not save canvas positions');
  }
}
function place(tile, x, y, layer = 0) {
  if (tile.x !== x) tile.style.setProperty('--x', x + 'px');
  if (tile.y !== y) tile.style.setProperty('--y', y + 'px');
  if (tile.layer !== layer) tile.style.setProperty('--layer', layer);
  tile.x = x;
  tile.y = y;
  tile.layer = layer;
}

function layoutFree() {
  let layer = 0;
  boardLeft = boardTop = boardWidth = boardHeight = 0;
  // Map insertion order keeps the most recently dragged designs in front.
  for (const [path, [x, y]] of positions) {
    const tile = tiles.get(path);
    if (!tile || tile.hidden) continue;
    place(tile, x, y, ++layer);
    boardLeft = Math.min(boardLeft, x);
    boardTop = Math.min(boardTop, y);
    boardWidth = Math.max(boardWidth, x + tile.w);
    boardHeight = Math.max(boardHeight, y + tile.h + captionHeight);
  }
  // Place additions in clear space without rearranging existing designs.
  let left = 0,
    top = layer ? boardHeight + gap : 0,
    added = false;
  for (const tile of visible) {
    if (positions.has(tile.title)) continue;
    if (left && left + tile.w + gap > width) {
      left = 0;
      top = boardHeight + gap;
    }
    place(tile, left, top, ++layer);
    positions.set(tile.title, [left, top]);
    added = true;
    boardWidth = Math.max(boardWidth, left + tile.w);
    boardHeight = Math.max(boardHeight, top + tile.h + captionHeight);
    left += tile.w + gap;
  }
  if (added) savePositions();
  if (checkPlacement) {
    const placed = [];
    for (const path of positions.keys()) {
      const tile = tiles.get(path);
      if (!tile || tile.hidden) continue;
      const { dx, dy } = settle([tile], placed);
      if (dx || dy) {
        place(tile, tile.x + dx, tile.y + dy, tile.layer);
        positions.set(path, [tile.x, tile.y]);
        boardLeft = Math.min(boardLeft, tile.x);
        boardTop = Math.min(boardTop, tile.y);
        boardWidth = Math.max(boardWidth, tile.x + tile.w);
        boardHeight = Math.max(boardHeight, bottom(tile));
      }
      placed.push(tile);
    }
    checkPlacement = false;
    savePositions();
  }
  sizeCanvas();
}

function layout() {
  if (comparison) return layoutComparison();
  const grouped = !free;
  if (layoutButton.ariaPressed !== String(grouped)) {
    layoutButton.ariaPressed = grouped;
    layoutButton.title = grouped ? 'Grouped · Switch to free layout' : 'Free · Group by folder';
    layoutButton.querySelector('use').setAttribute('href', grouped ? '#grid' : '#free-layout');
  }
  gallery.classList.toggle('show-folders', free && !folder);
  sections.hidden = free || !!folder;
  if (free) return layoutFree();
  checkPlacement = true;
  boardLeft = boardTop = 0;
  if (pan?.axis) return;
  boardWidth = boardHeight = 0;
  const headings = [];
  const available = Math.max(minWidth, width - panelEdge() - gap * 2);
  for (const { path, items } of groups) {
    if (!folder) {
      const heading = document.createElement('button');
      heading.title = path ? 'Open ' + path : 'Root files';
      heading.className = 'section-heading';
      const label = document.createElement('span'),
        count = document.createElement('small');
      label.textContent = folderLabel(path) || 'Root';
      count.textContent = items.length;
      heading.append($('#collection').content.querySelector('svg').cloneNode(true), label, count);
      if (path) heading.onclick = () => openFolder(path);
      else heading.disabled = true;
      heading.style.top = boardHeight + 'px';
      headings.push(heading);
      boardHeight += 42;
    }
    const y = boardHeight;
    pack(items, available, gap).forEach(([x, dy], i) => {
      const tile = items[i];
      place(tile, x, y + dy);
      boardWidth = Math.max(boardWidth, x + tile.w);
      boardHeight = Math.max(boardHeight, bottom(tile));
    });
    boardHeight += rowGap();
  }
  sections.replaceChildren(...headings);
  sizeCanvas();
}

function commitSize(tile, auto = false) {
  const before = boardState();
  const { x, y, w, h } = tile;
  if (auto) {
    sizes.set(sizeKey(tile.title), []);
    tile.natural = null;
    tile.measuredURL = null;
    restoreSize(tile);
    if (onscreen.has(tile.art)) syncArt(tile.art, true);
  } else {
    sizes.set(sizeKey(tile.title), [w, h, tile.scale]);
    tile.manual = true;
  }
  saveSizes();
  if (free) avoid(tile);
  if (tile.links?.length) refreshPins(tile);
  layout();
  boardChange(before);
  if (x !== tile.x || y !== tile.y) viewport.scrollBy(((tile.x - x) * zoom) / 100, ((tile.y - y) * zoom) / 100);
  if (stopped && (tile.asset.format === 'html' || tile.asset.liveSVG)) {
    stills.delete(tile.asset);
    if (onscreen.has(tile.art)) syncArt(tile.art, true);
  }
}

function adjustSize(tile, axis, w, h, dx, dy, proportional) {
  const dw = axis.includes('x') ? dx : 0;
  const dh = axis.includes('y') ? dy : 0;
  if (proportional) {
    const scale = 1 + (Math.abs(dw / w) > Math.abs(dh / h) ? dw / w : dh / h);
    const bounded = Math.max(minWidth / w, minHeight / h, Math.min(scale, maxSize / w, maxSize / h));
    setTileSize(tile, Math.round(w * bounded), Math.round(h * bounded));
  } else {
    setTileSize(
      tile,
      Math.max(minWidth, Math.min(maxSize, Math.round(w + dw))),
      Math.max(minHeight, Math.min(maxSize, Math.round(h + dh)))
    );
  }
}

function resizeFrame() {
  const { tile, axis, w, h, dx, dy, proportional } = pan;
  pan.frame = 0;
  adjustSize(tile, axis, w, h, (dx * 100) / zoom, (dy * 100) / zoom, proportional);
  if (!proportional && !pan.alt) {
    const match = snap(
      tile,
      visible.filter(t => t !== tile),
      (6 * 100) / zoom,
      axis
    );
    adjustSize(tile, axis, tile.w, tile.h, match.x, match.y, false);
    drawGuides(match.guides);
  } else drawGuides([]);
}

function sizeCanvas() {
  const w = galleryView ? designWidth : boardWidth;
  const h = galleryView ? designHeight : boardHeight;
  // Extend the scroll area on all sides without shifting the visible content.
  const x = width + (galleryView ? 0 : Math.ceil((-boardLeft * zoom) / 100));
  const y = height + (galleryView ? 0 : Math.ceil((-boardTop * zoom) / 100));
  const view = x !== originX || y !== originY ? camera() : null;
  canvas.style.width = x + width + (w * zoom) / 100 + 'px';
  canvas.style.height = y + height + (h * zoom) / 100 + 'px';
  if (view) {
    originX = x;
    originY = y;
    gallery.style.setProperty('--view-width', x + 'px');
    gallery.style.setProperty('--view-height', y + 'px');
    viewport.scrollTo(originX + view.left, originY + view.top);
  }
}

function camera() {
  return { left: viewport.scrollLeft - originX, top: viewport.scrollTop - originY, zoom };
}
function readPreference(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {}
}
const viewKey = path => 'view:' + storageId + '/' + path;
let saveTimer;
function remember() {
  clearTimeout(saveTimer);
  if (!library) return;
  const view = { ...(searchView ?? galleryView ?? camera()), free };
  const state = {
    folder,
    pins: $('#pins').ariaPressed === 'true',
    comparison: $('#comparison').value,
    expanded: [...expanded],
    stopped,
    tool: galleryView ? returnTool : tool,
    hidden: galleryView ? sidebarWasHidden : sidebar.hidden,
    background: $('input[name=background]:checked').value
  };
  try {
    for (const [key, value] of [
      [viewKey(folder), view],
      ['studio:' + storageId, state]
    ]) {
      const json = JSON.stringify(value);
      if (localStorage.getItem(key) !== json) localStorage.setItem(key, json);
    }
  } catch {
    notify('Could not save canvas preferences');
  }
}
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(remember, 180);
}
viewport.onscroll = () => {
  if (!galleryView && !searchView) saveSoon();
};
window.addEventListener('pagehide', remember);
for (const input of document.getElementsByName('background')) input.onchange = remember;
history.scrollRestoration = 'manual';

function resize() {
  const w = viewport.clientWidth,
    h = viewport.clientHeight;
  if (w === width && h === height) return;
  const rewrap = !free && w !== width;
  const view = camera();
  width = w;
  height = h;
  if (rewrap && !galleryView) layout();
  if (galleryView) return comparison ? layoutComparison() : frameView(autoScale);
  if (!rewrap) sizeCanvas();
  viewport.scrollTo(originX + view.left, originY + view.top);
}
new ResizeObserver(resize).observe(viewport);

function restoreView() {
  resize();
  const saved = readPreference(viewKey(folder));
  const valid =
    saved && [saved.left, saved.top, saved.zoom].every(Number.isFinite) && saved.zoom > 0 && saved.zoom <= 400;
  applyView(valid ? saved : initialView());
}

let zoomAnimation;
function applyView(view, smooth = false) {
  zoomAnimation?.cancel();
  const before = smooth && view.zoom !== zoom && !reducedMotion.matches ? camera() : null;
  zoom = view.zoom;
  gallery.style.setProperty('--grip-scale', Math.min(4, 100 / zoom));
  gallery.style.transform = 'scale(' + zoom / 100 + ')';
  $('#zoom-reset').textContent = Number(zoom.toFixed(zoom < 10 ? 2 : 0)) + '%';
  $('#zoom-out').disabled = zoom <= 0.01;
  $('#zoom-in').disabled = zoom >= 400;
  sizeCanvas();
  viewport.scrollTo(originX + view.left, originY + view.top);
  if (before) {
    const dx = viewport.scrollLeft - originX - before.left;
    const dy = viewport.scrollTop - originY - before.top;
    zoomAnimation = animate(
      gallery,
      [
        { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + before.zoom / 100 + ')' },
        { transform: gallery.style.transform }
      ],
      135
    );
  }
  saveSoon();
}

function zoomTo(value, x = width / 2, y = height / 2, smooth = true) {
  const next = Math.max(0.01, Math.min(400, value));
  if (pan || next === zoom) return;
  if (galleryView) autoScale = false;
  if (comparison) comparison.auto = false;
  const { left, top } = camera();
  applyView({ left: ((left + x) * next) / zoom - x, top: ((top + y) * next) / zoom - y, zoom: next }, smooth);
}
function zoomBy(direction, x, y, smooth = true) {
  const delta = Math.min(25, direction > 0 ? zoom : zoom / 2);
  zoomTo(zoom + direction * delta, x, y, smooth);
}
function fit(items) {
  if (!visible.length) return;
  setView(false);
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const tile of items ?? visible) {
    x1 = Math.min(x1, tile.x);
    y1 = Math.min(y1, tile.y);
    x2 = Math.max(x2, tile.x + tile.w);
    y2 = Math.max(y2, tile.y + captionHeight + tile.h);
  }
  if (!items && !free && !folder) y1 = 0;
  const edge = panelEdge();
  const scale = Math.max(0.0001, Math.min(4, (width - edge - 64) / (x2 - x1), (height - 48) / (y2 - y1)));
  applyView(
    {
      left: ((x1 + x2) * scale) / 2 - (width + edge) / 2,
      top: ((y1 + y2) * scale) / 2 - height / 2,
      zoom: scale * 100
    },
    true
  );
}
$('#zoom-out').onclick = () => zoomBy(-1);
$('#zoom-in').onclick = () => zoomBy(1);
$('#zoom-reset').onclick = () => zoomTo(100);
const wheelUnit = mode => (mode === 1 ? 16 : mode === 2 ? height : 1);
function wheelZoom({ deltaMode, deltaY }, clientX, clientY) {
  if (!deltaY) return;
  const rect = viewport.getBoundingClientRect();
  const x = clientX - rect.left,
    y = clientY - rect.top;
  // Small pixel deltas usually come from precision trackpad gestures.
  if (deltaMode === 0 && Math.abs(deltaY) < 16) {
    return zoomTo(zoom * Math.exp(-deltaY * 0.002), x, y, false);
  }
  zoomBy(-Math.sign(deltaY), x, y, false);
}
viewport.addEventListener(
  'wheel',
  event => {
    if (event.target.closest('input')) return;
    if (pan?.tile || pan?.box) {
      if (pan.tile && pan.moved && !pan.axis && event.clientX < pan.panelEdge) {
        sideFolders.scrollTop += event.deltaY * wheelUnit(event.deltaMode);
      }
      return event.preventDefault();
    }
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      return wheelZoom(event, event.clientX, event.clientY);
    }
    // The inspection overlay intercepts input even when the design isn't selected.
    let tile;
    if (galleryView && tool !== 'interact') {
      tile = comparison ? (event.target.closest('.tile') ?? selected) : selected;
    } else if (picking()) {
      const hovered = event.target.closest('.art')?.parentElement;
      if (hovered?.asset.format === 'html' && frameWindow(hovered)) tile = hovered;
    }
    if (tile) {
      event.preventDefault();
      const factor = (wheelUnit(event.deltaMode) * 100) / zoom / visual(tile);
      inspect('scroll', { ...point(event, tile), dx: event.deltaX * factor, dy: event.deltaY * factor }, tile);
    } else if (!galleryView && event.shiftKey && !event.deltaX) {
      event.preventDefault();
      viewport.scrollBy(event.deltaY * wheelUnit(event.deltaMode), 0);
    }
  },
  { passive: false }
);

function orderKey(scope) {
  if (scope === '/') return 'folders:' + storageId;
  return 'order:' + storageId + '/' + scope;
}
function loadOrder(scope = folder) {
  try {
    return new Map(readPreference(orderKey(scope)));
  } catch {
    return new Map();
  }
}
function saveOrder(order = ranks, scope = folder, previous = scope) {
  try {
    if (order.size) localStorage.setItem(orderKey(scope), JSON.stringify([...order]));
    else localStorage.removeItem(orderKey(scope));
    if (previous !== scope) localStorage.removeItem(orderKey(previous));
  } catch {
    notify('Could not save the order');
  }
}

// Carry the order and camera along when renaming a folder or one of its parents.
function renameInOrder(from, to, parent, nextParent = parent) {
  if (from === to) return;
  moveSizes(from, to);
  const scopes = parent ? ['', parent] : [''];
  if (parent !== nextParent) {
    scopes.push('/');
    for (const path of collections.keys()) if (path.startsWith(parent + '/')) scopes.push(path);
  }
  for (const scope of scopes) {
    const next = scope && scope !== '/' ? nextParent + scope.slice(parent.length) : scope;
    if (scope !== next) {
      try {
        const view = localStorage.getItem(viewKey(scope));
        if (view) localStorage.setItem(viewKey(next), view);
        localStorage.removeItem(viewKey(scope));
      } catch {
        notify('Could not save canvas preferences');
      }
    }
    const points = scope === folder ? positions : loadPositions(scope);
    if (points.size) {
      // A fast watcher may already have assigned a temporary spot to the new path.
      const moved = new Map();
      for (const [path, point] of points) {
        if (path === from || path.startsWith(from + '/')) moved.set(to + path.slice(from.length), point);
        else if (path !== to && !path.startsWith(to + '/')) moved.set(path, point);
      }
      if (scope === folder) positions = moved;
      savePositions(moved, next, scope);
    }
    const order = scope === folder ? ranks : loadOrder(scope);
    const updated = new Map(
      [...order].map(([path, rank]) => [
        path === from || path.startsWith(from + '/') ? to + path.slice(from.length) : path,
        rank
      ])
    );
    if (scope === folder) {
      folder = next;
      ranks = updated;
      saveSoon();
    }
    if (order.size || scope !== next) saveOrder(updated, next, scope);
  }
  if (positions.size && (tiles.has(to) || collections.has(to))) layout();
}
function selectionInOrder() {
  return selectionSet.size === 1 ? [selected] : visible.filter(tile => selectionSet.has(tile));
}

function refreshOrder() {
  const old = Array.from(onscreen, ({ parentElement: tile }) => [tile, tile.x, tile.y]);
  filter();
  for (const [tile, x, y] of old) {
    const dx = x - tile.x,
      dy = y - tile.y;
    if (!dx && !dy) continue;
    if (Math.abs(dx) <= tile.w + gap && Math.abs(dy) <= tile.h + captionHeight + rowGap()) {
      animate(tile, [{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }]);
    }
  }
}

function reorderFolder(row, { label, after }) {
  const source = row.firstElementChild.dataset.folder;
  const target = label.firstElementChild.dataset.folder;
  if (parentPath(source) !== parentPath(target) || source === target) return;
  const previous = loadOrder('/');
  const paths = folderOrder.filter(path => path !== source);
  paths.splice(paths.indexOf(target) + Number(after), 0, source);
  const next = new Map(paths.map((path, i) => [path, i]));
  record(forward => {
    saveOrder(forward ? next : previous, '/');
    renderTree();
    if (!folder) refreshOrder();
  });
  saveOrder(next, '/');
  renderTree();
  if (!folder) refreshOrder();
}

let movingFiles = false;
async function drop({ path }, moving = selectionInOrder()) {
  const external = moving.filter(tile => tile.folder !== path);
  if (!external.length) return;
  const source = folder;
  const original = selectionSet;
  movingFiles = true;
  try {
    const items = external.map(({ asset: { path, url } }) => ({ path, url }));
    const response = await fetch('move', {
      method: 'POST',
      body: JSON.stringify({ to: path, items, revisions: true })
    });
    if (!response.ok) {
      const partial = await response.json().catch(() => []);
      return notify(
        partial.length
          ? 'Moved ' + partial.length + ' of ' + items.length + ' files. Check Live sync.'
          : 'Could not move files. Check the folder and try again.'
      );
    }
    const revisions = await response.json();
    const placed = revisions.map(item => item.path);
    moveHistory(items, revisions);
    placed.forEach((name, i) => moveSizes(external[i].title, name));
    let i = 0;
    const names = moving.map(tile => (tile.folder === path ? tile.title : placed[i++]));
    const all = folder ? loadPositions('') : positions;
    if (all.size) {
      external.forEach((tile, i) => {
        if (!all.has(tile.title)) return;
        const point = all.get(tile.title);
        all.delete(tile.title);
        all.set(placed[i], point);
      });
      savePositions(all, '');
    }
    // Live Sync may arrive before or after this response.
    if (folder === source && !folder && (original === selectionSet || !selected)) selectPaths(names);
    if (!folder && external.every(tile => !tile.isConnected)) layout();
    const numbered = placed.some((name, i) => name !== (path && path + '/') + external[i].asset.name);
    if (response.headers.has('X-Note-Conflicts')) return notify('Moved · Check changed notes');
    notify('Moved to ' + (path || 'Root') + (numbered ? ' · Duplicate names numbered' : ''));
  } catch {
    notify('Could not complete the move. Check Live sync.');
  } finally {
    movingFiles = false;
    resumeUpdates();
  }
}

const marquee = $('#marquee');

function selectArea(x, y) {
  const { bounds, startX, startY, view, box } = pan;
  // The origin stays fixed on the board even when the viewport scrolls.
  const current = camera();
  const startLeft = startX - bounds.left + view.left;
  const startTop = startY - bounds.top + view.top;
  const endLeft = Math.max(pan.panelEdge, Math.min(bounds.right, x)) - bounds.left + current.left;
  const endTop = Math.max(bounds.top, Math.min(bounds.bottom, y)) - bounds.top + current.top;
  const left = Math.min(startLeft, endLeft),
    top = Math.min(startTop, endTop);
  const right = Math.max(startLeft, endLeft),
    bottom = Math.max(startTop, endTop);
  marquee.hidden = false;
  Object.assign(marquee.style, {
    left: left + originX + 'px',
    top: top + originY + 'px',
    width: right - left + 'px',
    height: bottom - top + 'px'
  });

  const scale = zoom / 100;
  const next = new Set(box.extend ? box.original : null);
  for (const tile of visible) {
    if (
      tile.x * scale > right ||
      (tile.x + tile.w) * scale < left ||
      tile.y * scale > bottom ||
      (tile.y + captionHeight + tile.h) * scale < top
    )
      continue;
    if (box.toggle && box.original.has(tile)) next.delete(tile);
    else next.add(tile);
  }
  if (next.size === selectionSet.size && [...next].every(tile => selectionSet.has(tile))) return;
  updateSelection(next, box.current);
}

const ghost = $('#drag');
function clearTarget() {
  pan.target?.label.classList.remove('destination', 'insert-before', 'insert-after');
  pan.target = null;
}

function targetAt(x, y) {
  if (pan.collection) {
    const box = pan.sideBounds;
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return;
    const label = document.elementFromPoint(x, y)?.closest('.collection');
    if (
      !label ||
      label === pan.collection ||
      parentPath(label.firstElementChild.dataset.folder) !== parentPath(pan.capturePath)
    )
      return;
    const rect = label.getBoundingClientRect();
    return { label, after: y > rect.top + rect.height / 2 };
  }
  if (x >= pan.panelEdge || folder === trash) return;
  const hit = document.elementFromPoint(x, y);
  // A drop in the narrow gap between rows goes to the adjacent folder.
  const side =
    hit === sideFolders
      ? (document.elementFromPoint(x, y + 2)?.closest('.collection') ??
        document.elementFromPoint(x, y - 2)?.closest('.collection'))
      : hit?.closest('.collection, [data-folder]');
  const label = side?.matches('[data-folder]') ? side : side?.querySelector('[data-folder]');
  if (label && label.dataset.folder !== trash) return { path: label.dataset.folder, label };
}

function dragOffset(x, y) {
  const view = camera();
  return {
    dx: ((x - pan.startX + view.left - pan.view.left) * 100) / zoom,
    dy: ((y - pan.startY + view.top - pan.view.top) * 100) / zoom
  };
}

function placeSelection(x, y) {
  const before = boardState();
  const { dx, dy } = dragPlacement(x, y, true);
  pinLayout();
  for (const tile of selectionSet) {
    positions.delete(tile.title);
    positions.set(tile.title, [tile.x + dx, tile.y + dy]);
  }
  savePositions();
  layout();
  boardChange(before);
  saveSoon();
}

// Use a short dwell and a slower ramp in the folder list so edge rows
// remain easy to drop onto. No animation frames run outside the edge zone.
function scrollFolders(y, time, elapsed) {
  const box = pan.sideBounds;
  const zone = Math.min(42, box.height / 3);
  const edge = Math.min(y - box.top, box.bottom - y);
  const direction = y < (box.top + box.bottom) / 2 ? -1 : 1;
  const limit = sideFolders.scrollHeight - sideFolders.clientHeight;
  if (
    !zone ||
    edge < 0 ||
    edge >= zone ||
    limit <= 0 ||
    (direction < 0 ? sideFolders.scrollTop <= 0 : sideFolders.scrollTop >= limit - 0.5)
  ) {
    pan.edge = null;
    return;
  }
  if (pan.edge !== direction) {
    pan.edge = direction;
    pan.since = time;
    pan.remainder = 0;
  }
  if (time - pan.since >= 170) {
    const delta = direction * elapsed * 0.48 * (1 - edge / zone) ** 2 + pan.remainder;
    const step = Math.trunc(delta);
    pan.remainder = delta - step;
    if (step) sideFolders.scrollTop += step;
  }
  pan.frame = requestAnimationFrame(dragFrame);
}

sideFolders.addEventListener('scroll', () => {
  if (pan?.moved && (pan.collection || (pan.tile && !pan.axis)) && !pan.frame) {
    pan.frame = requestAnimationFrame(dragFrame);
  }
});

function dragFrame(time) {
  const { x, y, bounds, sideBounds, last } = pan;
  pan.frame = 0;
  pan.last = time;
  const elapsed = Math.min(32, time - last || 16);
  const side = x < pan.panelEdge;
  if (!pan.box && side && x >= sideBounds.left && x <= sideBounds.right) {
    scrollFolders(y, time, elapsed);
  } else {
    pan.edge = null;
    if (!pan.collection && !side && x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom) {
      const edge = distance => Math.max(0, 1 - distance / 40) ** 2;
      // Crossing into the sidebar must not pull the board away from the pointer.
      const left = pan.tile && pan.panelEdge ? 0 : edge(x - Math.max(bounds.left, pan.panelEdge));
      const dx = (edge(bounds.right - x) - left) * elapsed * 0.9;
      const dy = (edge(bounds.bottom - y) - edge(y - bounds.top)) * elapsed * 0.9;
      if (dx || dy) {
        // Add another viewport of room before a dragged group hits a scroll limit.
        const view = camera();
        const scale = zoom / 100;
        let extend = false;
        if (!pan.box && dx < 0 && viewport.scrollLeft + dx < gap) {
          boardLeft -= width / scale;
          extend = true;
        } else if (!pan.box && dx > 0 && view.left + dx > boardWidth * scale - gap) {
          boardWidth += width / scale;
          extend = true;
        }
        if (!pan.box && dy < 0 && viewport.scrollTop + dy < gap) {
          boardTop -= height / scale;
          extend = true;
        } else if (!pan.box && dy > 0 && view.top + dy > boardHeight * scale - gap) {
          boardHeight += height / scale;
          extend = true;
        }
        if (extend) {
          pan.extended = true;
          sizeCanvas();
        }
        viewport.scrollBy(dx, dy);
        const next = camera();
        if (view.left !== next.left || view.top !== next.top) pan.frame = requestAnimationFrame(dragFrame);
      }
    }
  }
  if (pan.box) return selectArea(x, y);
  const target = targetAt(x, y);
  if (target?.label !== pan.target?.label || target?.after !== pan.target?.after) {
    clearTarget();
    pan.target = target;
    target?.label.classList.add(pan.collection ? (target.after ? 'insert-after' : 'insert-before') : 'destination');
  }
  if (pan.tile) {
    viewport.classList.toggle('over-sidebar', side);
    const { dx, dy } = side ? dragOffset(x, y) : dragPlacement(x, y);
    if (side) drawGuides([]);
    for (const tile of selectionSet) tile.style.translate = side ? '' : dx + 'px ' + dy + 'px';
    ghost.hidden = !side;
    if (side) ghost.querySelector('small').textContent = target ? folderLabel(target.path) || 'Root' : '';
  }
  if (!ghost.hidden) {
    const left = pan.tile ? pan.panelEdge + 12 : x + 16;
    ghost.style.transform =
      'translate(min(' + left + 'px, 100vw - 100% - 8px),' + Math.max(8, Math.min(y - 20, innerHeight - 66)) + 'px)';
  }
}

function cancelDrag(commit = false) {
  if (!pan) return;
  const { id, frame, capture, tile, axis, w, h } = pan;
  cancelAnimationFrame(frame);
  clearTarget();
  pan.collection?.classList.remove('moving');
  if (pan.box) {
    marquee.hidden = true;
    if (pan.moved && !commit) {
      anchor = pan.box.anchor;
      updateSelection(pan.box.original, pan.box.current);
      applyView(pan.view);
    }
  }
  if (tile && !axis && pan.moved) {
    for (const item of selectionSet) item.style.translate = '';
    if (!commit) {
      if (pan.extended) layout();
      applyView(pan.view);
    }
  }
  ghost.hidden = true;
  pan = null;
  drawGuides([]);
  resumeUpdates();
  if (axis) {
    tile.classList.remove('resizing');
    if (commit && (tile.w !== w || tile.h !== h)) commitSize(tile);
    else {
      setTileSize(tile, w, h);
      layout();
    }
  }
  sidebar.classList.remove('receiving');
  viewport.classList.remove('panning', 'dragging', 'selecting', 'over-sidebar', 'capturing');
  if (capture.hasPointerCapture(id)) capture.releasePointerCapture(id);
}
// A middle drag borrows Hand without changing the current tool or selection.
function startMiddlePan(event, source = null) {
  if (pan || region) return;
  const id = event.pointerId;
  pan = {
    middle: true,
    moved: true,
    id,
    capture: viewport,
    source,
    startX: source ? event.screenX : event.clientX,
    startY: source ? event.screenY : event.clientY,
    left: viewport.scrollLeft,
    top: viewport.scrollTop
  };
  hoverBox.hidden = true;
  cancelAnimationFrame(hoverFrame);
  viewport.classList.add('panning');
  // Some browsers require the pointer to enter the parent before it can capture.
  try {
    viewport.setPointerCapture(id);
  } catch {
    /* Retry on the first move. */
  }
}

viewport.onauxclick = event => {
  if (event.button === 1) event.preventDefault();
};
viewport.onpointerdown = event => {
  if (!event.isPrimary) return;
  if (event.button === 1) {
    event.preventDefault();
    return startMiddlePan(event);
  }
  if (pan || event.button || event.target.closest('input, .section-heading')) return;
  if (event.target.closest('.pin')) return;
  const subject = event.target.closest('.tile');
  if (tool === 'note' && !isHand() && !subject && !galleryView) {
    select(null);
    return openNote(undefined, event);
  }
  if (picking() && subject && !isNote(subject)) {
    event.preventDefault();
    viewport.focus({ preventScroll: true });
    if (selected !== subject) select(subject);
    if (tool === 'note' && !subject.art.contains(event.target)) {
      clearReference();
      return openNote(undefined, event);
    }
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey) clearReference();
    region = { ...point(event), id: event.pointerId };
    if (event.pointerType === 'touch' && subject.asset.format === 'html' && frameWindow(subject)) {
      region.touch = { x: event.clientX, y: event.clientY, lastY: region.y };
    }
    viewport.setPointerCapture(event.pointerId);
    return;
  }
  if (comparison && subject && !isHand()) return select(subject);
  if (galleryView && !isHand()) return;
  const tile = isHand() || event.target.matches('.tile') ? null : event.target.closest('.tile');
  if (tile) {
    event.preventDefault();
    const handle = event.target.closest('[data-resize]');
    if (handle) {
      if (selectionSet.size !== 1 || tile !== selected) select(tile);
      handle.focus({ preventScroll: true });
      handle.setPointerCapture(event.pointerId);
      pan = {
        tile,
        axis: handle.dataset.resize,
        capture: handle,
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        w: tile.w,
        h: tile.h
      };
      tile.classList.add('resizing');
      return;
    }
    tile.button.focus({ preventScroll: true });
    if (!tile.button.contains(event.target)) return select(tile, event);
    if (movingFiles) return;
  }
  const capture = tile?.button ?? viewport;
  // A fast first move can land inside an iframe before capture takes effect.
  if (event.pointerType !== 'touch') viewport.classList.add('capturing');
  capture.setPointerCapture(event.pointerId);
  pan = {
    tile,
    capture,
    id: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    left: viewport.scrollLeft,
    top: viewport.scrollTop,
    view: camera()
  };
  if (!tile && !isHand() && !galleryView && event.pointerType !== 'touch') {
    event.preventDefault();
    viewport.focus({ preventScroll: true });
    pendingSelection = null;
    const toggle = event.ctrlKey || event.metaKey;
    pan.box = { original: selectionSet, current: selected, anchor, toggle, extend: toggle || event.shiftKey };
  }
};
sideFolders.onpointerdown = event => {
  const capture = event.target.closest('[data-folder]');
  if (!capture || pan || event.button || !event.isPrimary || collections.size < 2) return;
  capture.setPointerCapture(event.pointerId);
  pan = {
    collection: capture.parentElement,
    capture,
    id: event.pointerId,
    startX: event.clientX,
    startY: event.clientY
  };
};
sideFolders.onpointermove = viewport.onpointermove = event => {
  if (event.pointerId !== pan?.id) return;
  pan.alt = event.altKey;
  if (pan.middle) {
    if (!(event.buttons & 4)) return cancelDrag();
    if (!viewport.hasPointerCapture(pan.id)) viewport.setPointerCapture(pan.id);
    const x = pan.source ? event.screenX : event.clientX;
    const y = pan.source ? event.screenY : event.clientY;
    return viewport.scrollTo(pan.left + pan.startX - x, pan.top + pan.startY - y);
  }
  const { collection, tile } = pan;
  if (!tile && !collection && event.pointerType === 'touch') return;
  const dx = event.clientX - pan.startX,
    dy = event.clientY - pan.startY;
  if (pan.axis) {
    Object.assign(pan, { dx, dy, proportional: event.shiftKey });
    if (!pan.frame) pan.frame = requestAnimationFrame(resizeFrame);
    return;
  }
  if (!pan.moved) {
    if (Math.hypot(dx, dy) < 4) return;
    pan.moved = true;
    if (collection) {
      // Capture the release on the list so a drag never opens the folder.
      pan.capture = sideFolders;
      sideFolders.setPointerCapture(pan.id);
      pan.capturePath = collection.firstElementChild.dataset.folder;
      collection.classList.add('moving');
    } else {
      viewport.classList.add(pan.box ? 'selecting' : tile ? 'dragging' : 'panning');
      if (tile) sidebar.classList.add('receiving');
      if (tile && !selectionSet.has(tile)) select(tile, event);
    }
    if (tile || collection || pan.box) {
      pan.bounds = viewport.getBoundingClientRect();
      pan.panelEdge = panelEdge();
    }
    if (tile || collection) {
      pan.sideBounds = sideFolders.getBoundingClientRect();
      ghost.querySelector('span').textContent = tile ? tile.asset.title : collection.querySelector('span').textContent;
      ghost.querySelector('b').textContent = tile && selectionSet.size > 1 ? selectionSet.size : '';
      ghost.querySelector('small').textContent = '';
      ghost.hidden = !collection;
    }
  }
  if (!tile && !collection && !pan.box) return viewport.scrollTo(pan.left - dx, pan.top - dy);
  pan.x = event.clientX;
  pan.y = event.clientY;
  if (!pan.frame) pan.frame = requestAnimationFrame(dragFrame);
};
sideFolders.onpointerup = viewport.onpointerup = event => {
  if (event.pointerId !== pan?.id) return;
  if (pan.axis) {
    Object.assign(pan, {
      dx: event.clientX - pan.startX,
      dy: event.clientY - pan.startY,
      proportional: event.shiftKey
    });
    cancelAnimationFrame(pan.frame);
    resizeFrame();
    return cancelDrag(true);
  }
  const { tile, collection, moved } = pan;
  const { clientX: x, clientY: y } = event;
  if (pan.box) {
    if (moved) {
      selectArea(x, y);
      anchor = selected;
      if (selected && folder !== trash) {
        if (expandTo(selected.folder)) renderTree();
        if (!sidebar.hidden) fileRows.get(selected)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (!pan.box.extend) select(null);
    return cancelDrag(true);
  }
  const target = moved && (tile || collection) && targetAt(x, y);
  const placed =
    moved &&
    tile &&
    !target &&
    x >= pan.panelEdge &&
    x <= pan.bounds.right &&
    y >= pan.bounds.top &&
    y <= pan.bounds.bottom;
  if (placed) {
    pan.alt = event.altKey;
    placeSelection(x, y);
  }
  cancelDrag(placed);
  if (collection) return target && reorderFolder(collection, target);
  if (!moved && !isHand() && !galleryView) select(tile, event);
  if (target) drop(target);
};
sideFolders.onlostpointercapture = viewport.onlostpointercapture = event => {
  if (event.pointerId === pan?.id && event.target === pan.capture) cancelDrag();
};

// The saved Canvas camera is also the flag for Focus.
function setView(single) {
  if (single === !!galleryView || (single && selectionSet.size !== 1)) return;
  const previous = galleryView;
  const original = comparison?.items.filter(t => t.isConnected && !t.hidden);
  if (single) {
    sidebarWasHidden = sidebar.hidden;
    returnTool = tool;
  }
  if (!single && comparison) endComparison();
  galleryView = single ? camera() : null;
  sidebar.hidden = single || sidebarWasHidden;
  menu.ariaExpanded = !sidebar.hidden;
  main.classList.toggle('expanded', single);
  chooseTool(single ? 'interact' : returnTool);
  if (!single) resumeUpdates();
  preview.title = preview.ariaLabel = single ? 'Canvas (Esc)' : 'Focus (F)';
  preview.querySelector('span').textContent = single ? 'Canvas' : 'Focus';
  preview.querySelector('use').setAttribute('href', single ? '#grid' : '#expand');
  if (original?.length) updateSelection(new Set(original), selected);
  designLink();
  resize();
  if (single) frameView();
  else {
    if (!free) layout();
    applyView(previous);
  }
  // IntersectionObserver need not fire when the same tile stays visible.
  for (const art of onscreen) syncArt(art);
  animate(viewport, [{ opacity: 0.7 }, { opacity: 1 }], 135);
}

function focusGallery() {
  setView(false);
  (selected?.button ?? viewport).focus({ preventScroll: true });
}
function togglePreview() {
  if (comparison) {
    const tile = selected;
    setView(false);
    select(tile);
    setView(true);
  } else if (galleryView) focusGallery();
  else if (selectionSet.size === 1 && isNote(selected)) openNote(selected.asset);
  else setView(true);
}

function move(direction, extend = false) {
  if (!visible.length) return;
  const delta = direction === 'Left' || direction === 'Up' ? -1 : 1;
  if (comparison) return stepComparison(delta);
  if (galleryView) {
    if (direction === 'Up' || direction === 'Down')
      inspect('scroll', { x: designWidth / 2, y: designHeight / 2, dx: 0, dy: delta * 48 });
    if (direction === 'Left' || direction === 'Right') {
      let i = selected.index;
      do {
        i = (i + delta + visible.length) % visible.length;
      } while (isNote(visible[i]));
      select(visible[i]);
    }
    return;
  }
  let next = visible[0];
  if (selected) {
    {
      // Keyboard navigation follows the spatial arrangement, even across original rows.
      const horizontal = direction === 'Left' || direction === 'Right';
      let best = Infinity;
      next = null;
      for (const tile of visible) {
        const dx = tile.x + tile.w / 2 - (selected.x + selected.w / 2);
        const dy = tile.y + tile.h / 2 - (selected.y + selected.h / 2);
        const along = (horizontal ? dx : dy) * delta;
        if (along <= 0) continue;
        const score = along + 2 * Math.abs(horizontal ? dy : dx);
        if (score < best) {
          next = tile;
          best = score;
        }
      }
    }
  }
  if (!next) return;
  select(next, { shiftKey: extend });
  focusGallery();
  next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
$('#prev').onclick = () => move('Left');
$('#next').onclick = () => move('Right');
for (const id of ['cursor', 'select', 'hand', 'interact']) $('#' + id).onclick = () => chooseTool(id);
preview.onclick = togglePreview;

gallery.onclick = event => {
  if (!event.detail && !galleryView && event.target.closest('[data-resize]'))
    return resetSize(event.target.closest('.tile'));
  if (!event.detail && !galleryView && event.target.closest('.caption')) select(event.target.closest('.tile'), event);
};
function resetSize(tile) {
  commitSize(tile, true);
  notify('Preview size reset');
}
gallery.ondblclick = event => {
  if (event.target.closest('[data-resize]')) return resetSize(event.target.closest('.tile'));
  if (galleryView || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (picking()) return;
  if (!isHand() && event.target.closest('.art')) return togglePreview();
  const caption = event.target.closest('.caption');
  if (caption && folder !== trash) renameAsset(caption.parentElement);
};

window.onmessage = ({ origin, source, data }) => {
  if (origin !== 'null' || !source || guide.open || svgExport.open || editor.open) return;
  if (data?.middlePan === 'end' && pan?.source === source && pan.id === data.pointerId) return cancelDrag();
  if (data?.middlePan === 'start' && [data.pointerId, data.screenX, data.screenY].every(Number.isFinite)) {
    const frame = gallery.querySelector('iframe:hover');
    if (frame?.contentWindow === source) startMiddlePan(data, source);
    return;
  }
  if (data?.inspect || data?.reading || data?.measure || data?.anchors || data?.context) {
    const art = [...onscreen].find(a => a.firstElementChild?.contentWindow === source);
    if (!art) return;
    const tile = art.parentElement;
    if (data.context) {
      if (!art.matches(':hover') || ![data.x, data.y].every(Number.isFinite) || tool === 'interact') return;
      const rect = art.getBoundingClientRect();
      return contextFor(
        tile,
        rect.x + (data.x * visual(tile) * zoom) / 100,
        rect.y + (data.y * visual(tile) * zoom) / 100
      );
    }
    if (Array.isArray(data.measure) && !tile.manual && !galleryView && tile.measuredURL !== tile.asset.url) {
      let [w, h] = data.measure;
      if (![w, h].every(n => Number.isFinite(n) && n > 0 && n < 1000000)) return;
      tile.measuredURL = tile.asset.url;
      if (tile.asset.format === 'svg') return naturalSize(tile, w, h, true);
      if (!data.compact && h > 1200) {
        w = Math.max(w, 1200);
        h = 850;
      }
      return naturalSize(tile, w, Math.min(h, 1000));
    }
    return focusMessage(data, tile);
  }
  if (pan) return;
  const active = document.activeElement;
  if (data?.zoom && [data.deltaY, data.clientX, data.clientY].every(Number.isFinite)) {
    const frame = gallery.querySelector('iframe:hover');
    if (frame?.contentWindow !== source) return;
    const rect = frame.getBoundingClientRect();
    const scale = (visual(frame.closest('.tile')) * zoom) / 100;
    wheelZoom(data, rect.left + data.clientX * scale, rect.top + data.clientY * scale);
  } else if (data?.select && comparison && tool === 'interact' && active?.contentWindow === source) {
    select(active.closest('.tile'));
  } else if (data?.select && !galleryView && !isHand() && !stopped) {
    const frame = active?.contentWindow === source ? active : gallery.querySelector('iframe:hover');
    if (frame?.contentWindow === source) select(frame.closest('.tile'), data);
  } else if (
    typeof data?.canvasCopy === 'string' &&
    data.canvasCopy.length === 36 &&
    !galleryView &&
    folder !== trash &&
    frameWindow() === source
  ) {
    copied = snapshot(data.canvasCopy);
    selected.button.focus({ preventScroll: true });
  } else if (active?.contentWindow === source && selected?.contains(active)) {
    if (data === 'canvas-keyboard' && !galleryView) selected.button.focus({ preventScroll: true });
    if (data === 'back-to-grid') galleryView ? focusGallery() : select(null);
  }
};

function showSidebar(open) {
  if (open === !sidebar.hidden) return;
  const edge = panelEdge();
  sidebar.hidden = !open;
  menu.ariaExpanded = open;
  if (!free && !galleryView) {
    layout();
    viewport.scrollBy(edge - panelEdge(), 0);
  }
  remember();
}

function editName(row, from, label, save) {
  const input = document.createElement('input');
  input.setAttribute('aria-label', label);
  input.value = from;
  if (!from) input.placeholder = label;
  row.append(input);
  input.focus();
  input.select();
  input.onkeydown = event => {
    if (event.isComposing) return;
    if (event.key === 'Escape') input.value = from;
    if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault();
      (row.querySelector('button') ?? $('#new-folder')).focus({ preventScroll: true });
    }
  };
  input.onblur = () => {
    const to = input.value.trim();
    input.remove();
    if (to && to !== from) save(to);
  };
}

function renameAsset(tile) {
  const { asset } = tile;
  const row = tile.hidden ? $('#draft') : tile;
  if (tile.hidden) showSidebar(true);
  editName(row, asset.title, 'Asset name', async value => {
    const suffix = isNote(tile) ? '.note.md' : '.' + asset.format;
    const title = value.toLowerCase().endsWith(suffix) ? value.slice(0, -suffix.length).trim() : value;
    if (title === asset.title) return;
    assigningRename = true;
    try {
      const response = await fetch(asset.url, {
        method: 'PATCH',
        headers: { 'X-Asset-Title': encodeURIComponent(title) }
      });
      if (response.status === 400) return notify('Invalid asset name');
      if (response.status === 409) return notify('File changed or name already in use');
      if (!response.ok) throw new Error();
      const path = await response.json();
      renameInOrder(asset.path, path, tile.folder);
      let revision = revisions(response, [path])[0];
      record(async forward => {
        const newTitle = forward ? title : asset.title;
        const name = forward ? path.split('/').at(-1) : asset.name;
        const previous = revision;
        const reply = await mutate(latest(revision).url, 'PATCH', null, {
          'X-Asset-Title': encodeURIComponent(newTitle),
          'X-Asset-Name': encodeURIComponent(name)
        });
        const next = await reply.json();
        revision = revisions(reply, [next])[0];
        rebase(forward ? { path, url: renamedURL } : asset, revision);
        renameInOrder(previous.path, next, parentPath(previous.path));
        selectPaths([next]);
      });
      const renamedURL = revision.url;
      if (path !== asset.path && (!selected || selected === tile)) selectPaths([path]);
    } catch {
      notify('Could not rename asset');
    } finally {
      assigningRename = false;
      resumeUpdates();
    }
  });
}

function editFolder(row, from = '', parent = '') {
  const prefix = from.slice(0, from.lastIndexOf('/') + 1);
  editName(row, from.slice(prefix.length), from ? 'Folder name' : 'New folder name', async to => {
    try {
      assigningRename = !!from;
      const url = from
        ? 'rename?' + new URLSearchParams({ from, to })
        : 'folders?' + new URLSearchParams({ to, parent });
      const response = await fetch(url, { method: 'POST' });
      if (response.status === 409)
        return notify(from ? 'Folder changed or name already in use' : 'Name already in use');
      if (response.status === 400) return notify('Invalid folder name');
      if (!response.ok) throw new Error();
      if (from) {
        const next = prefix + to;
        const id = response.headers.get('X-Folder-Id');
        renameWorkspace(from, next);
        record(async forward => {
          const a = forward ? from : next,
            b = forward ? next : from;
          const params = new URLSearchParams({ from: a, to: b.split('/').at(-1), id });
          assigningRename = true;
          try {
            await mutate('rename?' + params);
            renameWorkspace(a, b);
          } finally {
            assigningRename = false;
            resumeUpdates();
          }
        });
        if (response.headers.has('X-Note-Conflicts')) notify('Renamed · Check changed notes');
      } else notify('Created folder · ' + to);
    } catch {
      notify(from ? 'Could not rename folder' : 'Could not create folder');
    } finally {
      assigningRename = false;
      resumeUpdates();
    }
  });
}
$('#new-folder').onclick = () => {
  showSidebar(true);
  editFolder($('#draft'), '', folder === trash ? '' : folder);
};
menu.onclick = () => showSidebar(sidebar.hidden);
$('#help').onclick = () => guide.showModal();
search.oninput = () => {
  if (!searchView) searchView = galleryView ?? camera();
  filter(true);
  if (search.value && free && visible.length) fit();
  else applyView(search.value ? initialView(zoom) : searchView);
  if (!search.value) searchView = null;
};
$('nav').onclick = ({ target, detail }) => {
  const button = target.closest('[data-folder]');
  if (button && detail <= 1) openFolder(button.dataset.folder);
};
function openFolder(path) {
  remember();
  select(null);
  folder = path;
  if (path !== trash && expandTo(path)) renderTree();
  markFolder();
  ranks = loadOrder();
  loadLayout();
  searchView = null;
  search.value = '';
  filter();
  restoreView();
  remember();
}

let feedbackTimer;
function notify(message) {
  const feedback = $('#feedback');
  feedback.textContent = message;
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => {
    feedback.textContent = '';
  }, 2500);
}

async function changeFolderTrash(button, path, restoring = false) {
  if (
    !restoring &&
    !confirm(`Move “${path}” to Trash? This includes all subfolders and files, even those not shown in Open Canvas.`)
  )
    return;
  button.disabled = true;
  try {
    const response = await fetch('trash-folder?' + new URLSearchParams({ path }), {
      method: restoring ? 'POST' : 'DELETE'
    });
    if (response.status === 409) return notify('Folder changed. Check Live sync and try again.');
    if (!response.ok) throw new Error();
    const name = await response.json();
    notify(restoring ? 'Restored ' + name : 'Moved ' + name + ' to Trash');
  } catch {
    notify(restoring ? 'Could not restore folder' : 'Could not move folder to Trash');
  } finally {
    button.disabled = false;
  }
}

async function changeTrash(button, urls) {
  const restoring = button === restore;
  const method = restoring ? 'POST' : 'DELETE';
  button.ariaBusy = true;
  button.disabled = true;
  const items = [];
  changingTrash = true;
  try {
    for (const url of urls) {
      const response = await fetch(url, { method });
      if (response.status === 409) return notify('Files changed. Please try again.');
      if (!response.ok) throw new Error();
      if (button !== emptyTrash) {
        const path = decodeURIComponent(response.headers.get('X-Path'));
        const previous = decodeURIComponent(url.split('/files/')[1].split('?')[0]);
        moveSizes(previous, path);
        items.push({ ...revisions(response, [path])[0], previous: { path: previous, url } });
      }
    }
    notify(restoring ? 'Restored to library' : button === emptyTrash ? 'Trash emptied' : 'Moved to Trash');
  } catch {
    notify(
      restoring
        ? 'Could not restore selection'
        : button === emptyTrash
          ? 'Could not empty Trash'
          : 'Could not move to Trash'
    );
  } finally {
    if (items.length) trashHistory(items, restoring);
    changingTrash = false;
    resumeUpdates();
    button.ariaBusy = false;
    button.disabled = button === emptyTrash && !(trashCount || deletedFolders.childElementCount);
  }
}
remove.onclick = restore.onclick = ({ currentTarget }) => {
  changeTrash(
    currentTarget,
    [...selectionSet].map(tile => tile.asset.url)
  );
};
emptyTrash.onclick = () => {
  const folders = deletedFolders.childElementCount;
  const items = [];
  if (trashCount) items.push(trashCount === 1 ? '1 asset' : trashCount + ' assets');
  if (folders) items.push((folders === 1 ? '1 folder' : folders + ' folders') + ' with all contents');
  if (confirm(`Permanently delete ${items.join(' and ')} from Trash? This cannot be undone.`)) {
    changeTrash(emptyTrash, [
      'trash?count=' + trashCount + (folders ? '&folders=' + deletedFolders.dataset.revision : '')
    ]);
  }
};

async function sourceText(asset) {
  const response = await fetch(asset.url);
  if (!response.ok) throw new Error();
  return response.text();
}

// Show a small, inert Markdown preview. Source stays untouched in the editor.
async function renderNote(art, asset) {
  const paper = document.createElement('article');
  paper.title = 'Double-click to edit Markdown';
  art.replaceChildren(paper);
  try {
    const text = await sourceText(asset);
    if (!paper.isConnected) return;
    const lines = readNote(text).body.slice(0, 8192).split(/\r?\n/, 150);
    for (const line of lines) {
      const heading = /^#{1,6} /.test(line);
      const el = document.createElement(heading ? 'h3' : line.startsWith('> ') ? 'blockquote' : 'div');
      const body = line.replace(/^(?:#{1,6}|>) /, '').replace(/^[-*] /, '• ');
      for (const part of body.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)) {
        const marker =
          part.startsWith('**') && part.endsWith('**') ? 2 : part.startsWith('`') && part.endsWith('`') ? 1 : 0;
        if (!marker || part.length <= marker * 2) el.append(part);
        else {
          const inline = document.createElement(marker === 2 ? 'strong' : 'code');
          inline.textContent = part.slice(marker, -marker);
          el.append(inline);
        }
      }
      paper.append(el);
    }
    if (lines.length === 150 || text.length > 8192) paper.append('…');
  } catch {
    paper.textContent = 'Could not load note';
  }
}

let draft, revealNote;
const noteName = $('#note-name');
const noteError = editor.querySelector('[role=alert]');
const saveNoteButton = $('#save-note');
function selectionLinks() {
  if (selected && picks.length)
    return picks.map(({ link, rect }) => ({
      file: library + selected.title,
      ...link,
      bounds: [rect.x, rect.y, rect.width, rect.height].map(Math.round).join(','),
      viewport: link.viewport ?? artSize(selected).join('x')
    }));
  return [...selectionSet].filter(t => !isNote(t)).map(t => ({ file: library + t.title }));
}
let assigning;
function openNote(asset, event, links = selectionLinks()) {
  if (!library || folder === trash || editor.open || pan) return;
  const to = asset ? folderOf(asset.path) : (selected?.folder ?? folder);
  if (!asset && assigning && !links.length) {
    const tile = assigning;
    assigning = null;
    return saveChanges(tile, { links: [] });
  }
  if (!asset && assigning && links.length) {
    const tile = assigning;
    assigning = null;
    return saveChanges(tile, { links });
  }
  const current = (draft = {
    asset,
    to,
    links,
    resolved: false,
    point: !asset && event && !links.length ? canvasPoint(event) : null
  });
  $('#note-heading').textContent = asset ? 'Edit note' : 'New note';
  noteName.hidden = !!asset;
  $('#resolve').hidden = $('#reply').hidden = !asset;
  noteName.value = '';
  noteError.hidden = true;
  markdown.disabled = saveNoteButton.disabled = !!asset;
  markdown.value = '';
  const describeTarget = () => {
    $('#note-target').textContent = current.links.map(l => l.file + ' ' + describe(l)).join(' · ');
    $('#resolve').textContent = current.resolved ? 'Reopen' : 'Resolve';
  };
  $('#note-path').textContent = 'Markdown · ' + library + (asset ? asset.path : (to ? to + '/' : '') + '*.note.md');
  editor.style.cssText = '';
  describeTarget();
  editor.showModal();
  if (event) {
    const x = Math.max(6, Math.min(innerWidth - editor.offsetWidth - 8, event.clientX + 12));
    const y = Math.max(6, Math.min(innerHeight - editor.offsetHeight - 8, event.clientY + 12));
    Object.assign(editor.style, { margin: '0', left: x + 'px', top: y + 'px' });
  }
  if (asset) {
    sourceText(asset)
      .then(text => {
        if (draft !== current) return;
        Object.assign(current, readNote(text), { previous: text });
        markdown.value = current.body;
        describeTarget();
        markdown.disabled = saveNoteButton.disabled = false;
        markdown.focus();
      })
      .catch(() => {
        if (draft !== current) return;
        noteError.textContent = 'Could not load note. Reopen it to try again.';
        noteError.hidden = false;
      });
  } else markdown.focus();
}
$('#reply').onclick = () => {
  markdown.value += '\n\n### Reply\n';
  markdown.focus();
  markdown.setSelectionRange(markdown.value.length, markdown.value.length);
};
$('#resolve').onclick = () => {
  draft.resolved = !draft.resolved;
  $('#resolve').textContent = draft.resolved ? 'Reopen' : 'Resolve';
};
noteButton.onclick = () => chooseTool('note');
$('#cancel-note').onclick = () => editor.close();
editor.onclose = () => {
  draft = null;
};
editor.oncancel = event => {
  if (draft?.saving) event.preventDefault();
};
editor.onkeydown = event => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    saveNoteButton.click();
  }
};
editor.querySelector('form').onsubmit = async event => {
  event.preventDefault();
  if (saveNoteButton.disabled) return;
  const { asset, to } = draft;
  if (!markdown.value.trim()) return;
  const text = writeNote({ ...draft, body: markdown.value });
  const name = noteName.value.trim().replace(/(?:\.note)?\.md$/i, '') || 'Note';
  const body = asset ? { path: asset.path, url: asset.url, text } : { to, name, text };
  draft.saving = true;
  markdown.readOnly = noteName.readOnly = saveNoteButton.disabled = $('#cancel-note').disabled = true;
  try {
    const response = await fetch('notes', { method: 'POST', body: JSON.stringify(body) });
    if (response.status === 409) throw new Error('The file or folder changed. Copy your draft before reopening it.');
    if (response.status === 400) throw new Error('Enter some text and use a valid filename for the title.');
    if (response.status === 413) throw new Error('This note is too large to save.');
    if (!response.ok) throw new Error('Could not save note');
    const path = await response.json();
    const [item] = revisions(response, [path]);
    if (asset) noteHistory(item, draft.previous, text, asset);
    const before = !asset && !galleryView ? boardState() : null;
    if (!asset && !galleryView && !draft.links.length && (!folder || folder === to)) {
      if (search.value) openFolder(folder);
      if (draft.point || free) {
        pinLayout();
        const [x, y] = draft.point ?? pastePoints([{ x: 0, y: 0, w: 248, h: 152 }])[0];
        const { dx, dy } = settle([{ x, y, w: 248, h: 152 }], visible);
        positions.set(path, [x + dx, y + dy]);
        savePositions();
        layout();
        remember();
      }
      revealNote = path;
      selectPaths([path]);
    }
    if (!asset) trashHistory([item], true, before && boardAction(before));
    editor.close();
    notify('Saved · ' + path);
  } catch (error) {
    noteError.textContent = error.message;
    noteError.hidden = false;
  } finally {
    if (draft) draft.saving = false;
    markdown.readOnly = noteName.readOnly = saveNoteButton.disabled = $('#cancel-note').disabled = false;
  }
};

// Clipboard data identifies a local selection. Never take file operations or
// paths from pasted text, and never send the designs through the clipboard API
// just to duplicate them.
const canvasType = 'application/x-open-canvas';
let copied, pointer, lastPaste;
function captureItems() {
  return Array.from(selectionSet, ({ asset, x, y, w, h, scale }) => ({
    path: asset.path,
    url: asset.url,
    x,
    y,
    w,
    h,
    scale
  }));
}
function snapshot(token = crypto.randomUUID()) {
  lastPaste = null;
  notify('Copied for Canvas · ' + mod + '+V to paste');
  return { token, items: captureItems() };
}
function canvasClipboard(event) {
  return (
    !galleryView &&
    !pan &&
    folder !== trash &&
    !document.querySelector('dialog[open]') &&
    !event.target.closest?.('input, textarea, select, [contenteditable]')
  );
}
document.addEventListener('copy', event => {
  if (!selected || !canvasClipboard(event) || !event.clipboardData) return;
  copied = snapshot();
  event.preventDefault();
  event.clipboardData.setData(canvasType, copied.token);
  event.clipboardData.setData('text/plain', copied.items.map(item => library + item.path).join('\n'));
});

viewport.addEventListener('pointermove', event => {
  if (pan || galleryView) return;
  pointer ??= {};
  pointer.x = event.clientX;
  pointer.y = event.clientY;
});
viewport.addEventListener('pointerleave', () => {
  pointer = null;
});

function pastePoints(items) {
  const { left, top } = camera();
  const rect = viewport.getBoundingClientRect();
  const edge = panelEdge();
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const item of items) {
    minX = Math.min(minX, item.x);
    minY = Math.min(minY, item.y);
    maxX = Math.max(maxX, item.x + item.w);
    maxY = Math.max(maxY, item.y + item.h + captionHeight);
  }
  const w = maxX - minX,
    h = maxY - minY;
  const x = ((left + (pointer ? pointer.x - rect.left : (width + edge) / 2)) * 100) / zoom;
  const y = ((top + (pointer ? pointer.y - rect.top : height / 2)) * 100) / zoom;
  const offset = lastPaste?.x === x && lastPaste.y === y && lastPaste.folder === folder ? lastPaste.offset + 24 : 0;
  lastPaste = { x, y, offset, folder };
  const dx = Math.max(((left + edge + 12) * 100) / zoom, x - w / 2) - minX + offset;
  const dy = Math.max(((top + 12) * 100) / zoom, y - h / 2) - minY + offset;
  return items.map(item => [item.x + dx, item.y + dy]);
}

async function pasteSelection(items, duplicate = false) {
  if (movingFiles) return;
  if (search.value) openFolder(folder);
  const scope = folder;
  const box = bounds(items);
  const desired = duplicate ? [items[0].x + box.w + 16, items[0].y] : pastePoints(items)[0];
  const obstacles = visible.map(t => {
    const pos = positions.get(t.title);
    return pos ? { x: pos[0], y: pos[1], w: t.w, h: t.h } : t;
  });
  const { dx, dy } = settle(items, obstacles, desired[0] - items[0].x, desired[1] - items[0].y);
  const points = items.map(t => [t.x + dx, t.y + dy]);
  movingFiles = true;
  try {
    const response = await fetch('duplicate', {
      method: 'POST',
      body: JSON.stringify({
        to: scope || '/',
        revisions: true,
        items: items.map(({ path, url }) => ({ path, url }))
      })
    });
    const result = await response.json().catch(() => []);
    const paths = result.map(item => item.path ?? item);
    if (!paths.length) return notify('Could not paste. Copy the current selection again.');
    const active = scope === folder && !galleryView;
    const before = active ? boardState() : null;
    if (active) pinLayout();
    const target = active ? positions : loadPositions(scope);
    paths.forEach((path, i) => {
      const { w, h } = items[i];
      sizes.set(sizeKey(path, scope), [w, h, items[i].scale ?? 1]);
      if (tiles.has(path)) restoreSize(tiles.get(path));
      target.delete(path);
      target.set(path, points[i]);
    });
    saveSizes();
    savePositions(target, scope);
    if (active) {
      layout();
      selectPaths(paths);
      remember();
    }
    if (response.ok) trashHistory(result, true, before && boardAction(before));
    notify(
      response.ok
        ? 'Pasted ' + paths.length + (paths.length === 1 ? ' copy' : ' copies')
        : 'Pasted ' + paths.length + ' of ' + items.length + ' files'
    );
  } catch {
    notify('Could not complete paste. Check Live sync.');
  } finally {
    movingFiles = false;
    resumeUpdates();
  }
}

// The toolbar also supports pasting, while leaving just the original source
// on the system clipboard. Keep a digest instead of retaining large documents.
async function sourceDigest(text) {
  const bytes = new TextEncoder().encode(text.replace(/\r\n?/g, '\n'));
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).join('.');
}
document.addEventListener('paste', async event => {
  if (!canvasClipboard(event) || !event.clipboardData) return;
  const data = event.clipboardData,
    current = copied;
  const text = data.getData('text/plain'),
    html = data.getData('text/html'),
    files = [...data.files];
  const local = current && data.getData(canvasType) === current.token && !!current.token;
  event.preventDefault();
  if (local || (text && current?.digest && (await sourceDigest(text)) === current.digest)) return pasteLocal(current);
  if (files.length) return importFiles(files);
  if (text || html) pasteText(text, html);
});

async function copy(paths) {
  if (!paths && picks.length) return copyInternal();
  if (!paths && selected?.asset.image && selectionSet.size === 1) return copyImage(selected);
  try {
    const items = !paths && folder !== trash ? captureItems() : null;
    let text;
    if (paths) text = paths.map(path => library + path).join('\n');
    else if (selectionSet.size === 1) text = await sourceText(selected.asset);
    else {
      const parts = [];
      for (const { asset } of selectionInOrder()) {
        if (asset.image) {
          parts.push(library + asset.path);
          continue;
        }
        parts.push('--- ' + library + asset.path + ' ---\n' + (await sourceText(asset)));
      }
      text = parts.join('\n\n');
    }
    const [, digest] = await Promise.all([navigator.clipboard.writeText(text), items && sourceDigest(text)]);
    copied = items && { items, digest };
    lastPaste = null;
    notify(paths ? (paths.length > 1 ? 'Paths copied' : 'Path copied') : 'Source copied');
  } catch {
    notify('Could not copy to the clipboard');
  }
}
async function copyReference(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    copied = null;
    notify(message);
  } catch {
    notify('Could not copy to the clipboard');
  }
}
function promptText() {
  const paths = Array.from(selectionSet, tile => JSON.stringify(library + tile.title));
  if (!paths.length) return '';
  const files = paths.length === 1 ? paths[0] : 'these files:\n' + paths.map(path => '- ' + path).join('\n');
  if ([...selectionSet].every(t => t.note)) return notesPrompt([...selectionSet]);
  const target = reference ? '\n' + reference : '';
  return 'In ' + files + target + '\nTask: ';
}
copyAI.onpointerenter = copyAI.onfocus = () => {
  copyAI.title = !selected
    ? 'Select a design or note to start a prompt'
    : selectionSet.size > 5
      ? 'Start a prompt with ' + selectionSet.size + ' files'
      : promptText().slice(0, 300) + '…';
};
copyAI.onclick = () => {
  if (selected) copyReference(promptText(), 'Prompt copied · Paste in chat and add your task');
};
$('#instructions').onclick = () => {
  const path = library + (folder ? folder + '/' : '');
  copyReference(
    'Save one standalone SVG (viewBox) or responsive HTML file per variant in ' +
      path +
      '. Use English filenames, a <title> in the first 16 KiB and inline CSS and scripts. Return paths only.',
    'Instructions copied'
  );
};
selection.onclick = () => copy(selected ? selectionInOrder().map(tile => tile.title) : [folder && folder + '/']);
$('#design-link').onclick = () => copyReference(location.href, 'Design link copied');
$('#copy').onclick = () => copy();
downloadButton.onclick = async () => {
  if (picks.length) return copyInternal('export');
  if (selectionSet.size === 1) return download(selected.asset.url, selected.asset.name);
  const assets = selectionInOrder().map(tile => tile.asset);
  downloadButton.ariaBusy = true;
  downloadButton.disabled = true;
  try {
    const { zip } = await import('./zip.js');
    saveBlob(await zip(assets), 'assets.zip');
  } catch {
    notify('Could not create ZIP. Check the selection and try again.');
  } finally {
    downloadButton.ariaBusy = false;
    downloadButton.disabled = !selectionSet.size;
  }
};
function download(url, name) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  download(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function enableSVG(enabled) {
  const row = $('[data-format="svg"]');
  for (const button of row.children) button.disabled = !enabled;
  row.title = enabled ? '' : 'This design needs a PNG snapshot';
  $('#export').hidden = !enabled || selected.asset.format === 'svg';
}

const prepareExport = asset => Promise.all([import('./svg-export.js'), sourceText(asset)]);
let pendingExport;
formats.onbeforetoggle = async event => {
  pendingExport = null;
  if (event.newState !== 'open') return;
  const { asset } = selected;
  const native = asset.format === 'svg';
  $('[data-format="html"]').hidden = native;
  enableSVG(native);
  if (native) return;
  try {
    pendingExport = prepareExport(asset);
    const [{ canVectorize }, source] = await pendingExport;
    if (selected?.asset === asset && formats.matches(':popover-open')) enableSVG(canVectorize(source));
  } catch {
    notify('Could not check SVG support');
  }
};

formats.onclick = async ({ target }) => {
  const button = target.closest('button');
  if (!button || button.disabled) return;
  const tile = selected;
  const { asset } = tile;
  const format = button.parentElement.dataset.format;
  const save = button.classList.contains('save');
  const prepared = pendingExport;
  formats.hidePopover();
  if (format === asset.format) return save ? download(asset.url, asset.name) : copy();
  try {
    const [{ vector, png }, source] = await (prepared ?? prepareExport(asset));
    if (tile.asset !== asset) return notify('File changed. Please try again.');
    if (button.id === 'export') return await vector(tile, source, svgExport, download, notify);
    const name = asset.name.replace(/\.[^.]+$/, '.' + format);
    const image = format === 'png';
    const result = image ? await png(tile, source) : await vector(tile, source);
    if (save) {
      return saveBlob(image ? result : new Blob([result], { type: 'image/svg+xml' }), name);
    }
    if (image) await navigator.clipboard.write([new ClipboardItem({ 'image/png': result })]);
    else await navigator.clipboard.writeText(result);
    notify(format.toUpperCase() + ' copied');
  } catch {
    if (format === 'png' && asset.format === 'html' && stopped && !galleryView) {
      return notify('Open in Focus or press Play to capture a PNG');
    }
    notify(save ? 'Could not save ' + format.toUpperCase() : 'Could not copy. Try downloading instead.');
  }
};

function spaceMode(active) {
  space = active;
  viewport.classList.toggle('hand', isHand());
}
document.onkeyup = event => {
  if (event.code === 'Space') spaceMode(false);
};
window.onblur = () => {
  spaceMode(false);
  cancelDrag();
};

document.onkeydown = event => {
  const { key, code, target, shiftKey } = event;
  if ($('#context').matches(':popover-open')) return;
  if (key === 'Escape' && !review.hidden && !editor.open) return toggleReview(false);
  if (
    guide.open ||
    svgExport.open ||
    editor.open ||
    formats.matches(':popover-open') ||
    supportLinks.matches(':popover-open') ||
    event.isComposing ||
    event.altKey ||
    (code === 'Space' && target.id === 'support') ||
    target.isContentEditable ||
    target.matches('input:not([type=radio]), textarea, select')
  )
    return;
  const command = event.ctrlKey || event.metaKey;
  const letter = key.toLowerCase();
  const run = (action, repeat = false) => {
    event.preventDefault();
    if (!event.repeat || repeat) action();
  };
  if (key === 'Escape')
    return run(() => {
      if (pan) cancelDrag();
      else if (assigning) {
        assigning = null;
        chooseTool('cursor');
      } else if (!$('#review').hidden) toggleReview(false);
      else if (space) spaceMode(false);
      else if (reference || region) clearReference();
      else if (galleryView) focusGallery();
      else if (tool !== 'cursor') chooseTool('cursor');
      else select(null);
    });
  if (pan) return;
  if (!galleryView && !command && target.dataset.resize && key.startsWith('Arrow'))
    return run(() => {
      const tile = target.closest('.tile');
      const dx = Number(key === 'ArrowRight') - Number(key === 'ArrowLeft');
      const dy = Number(key === 'ArrowDown') - Number(key === 'ArrowUp');
      adjustSize(tile, target.dataset.resize, tile.w, tile.h, dx, dy, shiftKey);
      commitSize(tile);
      notify(tile.dataset.size);
    }, true);
  if (command) {
    if (key === '+' || key === '=') return run(() => zoomBy(1), true);
    if (key === '-') return run(() => zoomBy(-1), true);
    if (key === '0') return run(() => zoomTo(100));
    if (letter === 'c' && shiftKey) return run(selection.onclick);
    if (letter === 'z' || letter === 'y') return run(() => replay(shiftKey || letter === 'y'));
    if (letter === 'd' && selected) return run(() => (shiftKey ? downloadButton.click() : duplicate()));
    if (letter === 'n' && shiftKey) return run($('#new-folder').onclick);
    if (shiftKey) return;
    if (letter === 'a')
      return run(() => {
        setView(false);
        pendingSelection = null;
        anchor = visible[0];
        updateSelection(new Set(visible), selected ?? anchor);
      });
    if (letter === 'c' && reference) return run(() => copyInternal());
    if (letter === 'c' && selected && (galleryView || folder === trash)) return run(() => copy());
    return;
  }
  if (galleryView && (key === 'PageDown' || key === 'PageUp'))
    return run(() => {
      inspect('scroll', {
        x: designWidth / 2,
        y: designHeight / 2,
        dx: 0,
        dy: designHeight * (key === 'PageDown' ? 0.9 : -0.9)
      });
    }, true);
  if (key === 'F10' && shiftKey) return run(() => contextFor(selected, innerWidth / 2, innerHeight / 2));
  if (picks.at(-1)?.link.target && (key === 'ArrowUp' || key === 'ArrowDown')) {
    return run(() => inspect(key === 'ArrowUp' ? 'parent' : 'child', { seq: ++sequence }));
  }
  if (code === 'Space') return run(() => spaceMode(true));
  if (key.startsWith('Arrow') && target.type !== 'radio') return run(() => move(key.slice(5), shiftKey), true);
  if (shiftKey && (code === 'Digit1' || key === '1')) return run(() => fit());
  if (shiftKey && (code === 'Digit2' || key === '2') && selected) return run(() => fit(selectionSet));
  if (key === 'Enter' && event.repeat) return event.preventDefault();
  if (key === 'Delete') {
    if (selected && folder !== trash) return run(() => remove.click());
    if (target.matches('#folders [data-folder]'))
      return run(() => target.parentElement.querySelector('.remove-folder').click());
  }
  if (key === 'F2' && folder !== trash)
    return run(() => {
      const path = target.closest('[data-folder]')?.dataset.folder || (!selected && folder);
      if (path && collections.has(path)) {
        showSidebar(true);
        editFolder(collections.get(path), path);
      } else if (selectionSet.size === 1) {
        focusGallery();
        selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        renameAsset(selected);
      }
    });
  if (letter === 's') return run(() => chooseTool('select'));
  if (letter === 'c') return run(toggleCompare);
  if (letter === 'v') return run(() => chooseTool('cursor'));
  if (letter === 'f') return run(togglePreview);
  if (letter === 'n') return run(() => (reference && tool === 'select' ? openNote() : noteButton.click()));
  if (letter === 'h') return run(() => chooseTool('hand'));
  if (letter === 'i' && galleryView) return run(() => chooseTool('interact'));
  if (key === '/')
    return run(() => {
      showSidebar(true);
      search.select();
    });
};

// Only committed operations enter the session history. Keep board deltas, never design bytes.
const undo = [],
  redo = [];
let replaying = false;
function record(action) {
  if (replaying) return;
  undo.push(action);
  if (undo.length > 60) undo.shift();
  redo.length = 0;
}
async function replay(forward = false) {
  const from = forward ? redo : undo,
    to = forward ? undo : redo;
  if (!from.length || updatingFiles() || pan) return;
  replaying = true;
  try {
    setView(false);
    await from.at(-1)(forward);
    to.push(from.pop());
    notify(forward ? 'Redone' : 'Undone');
  } catch {
    notify('History stopped · File changed or unavailable. Check Live sync.');
  } finally {
    replaying = false;
    resumeUpdates();
  }
}
function boardState() {
  return { free, scope: folder, points: new Map(positions), sizes: new Map(sizes), view: camera() };
}
function changes(a, b) {
  const diff = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    if (String(a.get(key)) !== String(b.get(key))) diff.push([key, a.get(key), b.get(key)]);
  }
  return diff;
}
function boardChange(before) {
  const action = boardAction(before);
  if (action) record(action);
}
function boardAction(before) {
  const points = changes(before.points, positions),
    dimensions = changes(before.sizes, sizes);
  const views = [before.view, camera()],
    modes = [before.free, free],
    scope = before.scope;
  if (!points.length && !dimensions.length && modes[0] === modes[1]) return;
  return forward => {
    if (folder !== scope || search.value) openFolder(scope);
    const i = Number(forward);
    for (const [map, diff] of [
      [positions, points],
      [sizes, dimensions]
    ]) {
      for (const entry of diff) {
        if (entry[i + 1]) map.set(entry[0], entry[i + 1]);
        else map.delete(entry[0]);
      }
    }
    free = modes[i];
    for (const tile of visible) restoreSize(tile);
    saveSizes();
    savePositions();
    checkPlacement = true;
    layout();
    applyView(views[i]);
    remember();
  };
}
function revisions(response, paths) {
  if (response.headers.has('X-Note-Conflicts')) notify('Some notes changed · Check references in Notes');
  const versions = response.headers.get('X-Revisions')?.split(',') ?? [];
  return paths.map((path, i) => ({
    path,
    url: location.pathname + 'files/' + path.split('/').map(encodeURIComponent).join('/') + versions[i]
  }));
}
async function mutate(route, method = 'POST', body, headers) {
  const response = await fetch(route, { method, headers, body: body && JSON.stringify(body) });
  if (!response.ok) throw Error('File changed');
  return response;
}
function trashHistory(items, created = true, board) {
  const originals = items.map(item => item.previous);
  const initial = items.slice();
  record(async forward => {
    const restoring = forward === created;
    items = items.map(latest);
    for (const item of items) if (tiles.get(item.path)?.asset.url !== item.url) throw Error();
    for (let i = 0; i < items.length; i++) {
      const response = await mutate(items[i].url, restoring ? 'POST' : 'DELETE');
      const path = decodeURIComponent(response.headers.get('X-Path'));
      moveSizes(items[i].path, path);
      items[i] = revisions(response, [path])[0];
      rebase(forward ? initial[i] : originals[i], items[i]);
    }
    if (board) board(forward);
    if (restoring) selectPaths(items.map(item => item.path));
  });
}
function noteHistory(item, before, after, previous) {
  if (before.length + after.length > 256 * 1024) return notify('Note too large for Undo');
  const initial = item;
  record(async forward => {
    const response = await mutate('notes', 'POST', { ...latest(item), text: forward ? after : before });
    item = revisions(response, [item.path])[0];
    rebase(forward ? initial : previous, item);
  });
}
function drawGuides(lines) {
  const holder = $('#guides');
  if (!lines.length && !holder.firstChild) return;
  holder.replaceChildren(
    ...lines.map(({ axis, from, to, at, label }) => {
      const line = document.createElement('div');
      const vertical = axis === 'x';
      Object.assign(line.style, {
        left: (vertical ? at : from) + 'px',
        top: (vertical ? from : at) + 'px',
        width: (vertical ? 100 / zoom : to - from) + 'px',
        height: (vertical ? to - from : 100 / zoom) + 'px'
      });
      if (label) {
        const badge = document.createElement('span');
        badge.textContent = label;
        line.append(badge);
      }
      return line;
    })
  );
}
function dragPlacement(x, y, commit = false) {
  let { dx, dy } = dragOffset(x, y);
  const moving = [...selectionSet],
    others = visible.filter(t => !selectionSet.has(t));
  const box = bounds(moving);
  const match = pan.alt
    ? { x: 0, y: 0, guides: [] }
    : snap({ ...box, x: box.x + dx, y: box.y + dy }, others, 600 / zoom);
  dx += match.x;
  dy += match.y;
  drawGuides(match.guides);
  if (!commit) return { dx, dy };
  const obstacles = others.map(t => {
    const point = positions.get(t.title);
    return point ? { x: point[0], y: point[1], w: t.w, h: t.h } : t;
  });
  return settle(moving, obstacles, dx, dy);
}
function arrange(mode, items = [...selectionSet]) {
  if (!items.length || galleryView) return;
  const before = boardState();
  pinLayout();
  const box = bounds(items);
  const horizontal = ['Left', 'Center', 'Right', 'Horizontal', 'Equal horizontal gaps'].includes(mode);
  const axis = horizontal ? 'x' : 'y',
    size = horizontal ? 'w' : 'h';
  const extra = horizontal ? 0 : captionHeight;
  const occupied = visible
    .filter(t => !items.includes(t))
    .map(t => {
      const [x, y] = positions.get(t.title);
      return { x, y, w: t.w, h: t.h };
    });
  const align = ['Left', 'Center', 'Right', 'Top', 'Middle', 'Bottom'].includes(mode);
  const sort = align ? (horizontal ? 'y' : 'x') : axis;
  items.sort((a, b) => a[sort] - b[sort]);
  const packed = mode === 'Organize' ? pack(items, Math.max(240, width - panelEdge() - gap * 2)) : null;
  const spacing = Math.max(
    16,
    (box[size] + extra - items.reduce((n, t) => n + t[size] + extra, 0)) / Math.max(1, items.length - 1)
  );
  let start = box[axis];
  const centers = items.map(t => t[axis] + t[size] / 2);
  items.forEach((tile, i) => {
    const rect = { x: tile.x, y: tile.y, w: tile.w, h: tile.h };
    if (packed) {
      rect.x = box.x + packed[i][0];
      rect.y = box.y + packed[i][1];
    } else if (align) {
      const factor = ['Left', 'Top'].includes(mode) ? 0 : ['Right', 'Bottom'].includes(mode) ? 1 : 0.5;
      rect[axis] = box[axis] + (box[size] - tile[size]) * factor;
    } else if (mode.startsWith('Equal')) {
      rect[axis] = start;
      start += tile[size] + extra + spacing;
    } else
      rect[axis] = centers[0] + ((centers.at(-1) - centers[0]) * i) / Math.max(1, items.length - 1) - tile[size] / 2;
    const { dx, dy } = settle([rect], occupied, 0, 0, align ? axis : '');
    rect.x += dx;
    rect.y += dy;
    occupied.push(rect);
    positions.set(tile.title, [rect.x, rect.y]);
  });
  savePositions();
  layout();
  boardChange(before);
  remember();
}

function inComparison(tile) {
  return comparison.items.includes(tile) && ($('#comparison').value !== 'Switch' || tile === selected);
}
function layoutComparison() {
  if (!comparison) return;
  const items = comparison.items.filter(inComparison);
  const cols = $('#comparison').value === 'Grid' ? Math.ceil(Math.sqrt(items.length)) : items.length;
  const rows = Math.ceil(items.length / cols);
  const w =
    device.value === 'custom'
      ? custom.valueAsNumber
      : Number(device.value) || Math.max(320, Math.floor((width - 24) / cols) - 28);
  const h = Math.max(220, Math.min(1100, Math.round(w * 0.68)));
  designWidth = cols * (w + 28) - 28;
  designHeight = rows * (h + 56) - 31;
  gallery.style.setProperty('--device-width', designWidth + 'px');
  gallery.style.setProperty('--device-height', designHeight + 'px');
  for (const t of comparison.items) {
    const i = items.indexOf(t);
    t.classList.toggle('variant', i >= 0);
    if (i < 0) continue;
    Object.assign(t.style, {
      left: (i % cols) * (w + 28) + 'px',
      top: Math.floor(i / cols) * (h + 56) + 'px',
      width: w + 'px',
      height: h + 25 + 'px'
    });
    const individual = comparison.widths.get(t);
    t.style.setProperty('--individual', (individual || w) + 'px');
    t.style.setProperty('--factor', Math.min(1, w / (individual || w)));
  }
  const scale = comparison.auto ? Math.min(1, (width - 24) / designWidth, (height - 18) / designHeight) : zoom / 100;
  applyView({ left: (designWidth * scale - width) / 2, top: (designHeight * scale - height) / 2, zoom: scale * 100 });
  for (const art of onscreen) syncArt(art);
}
function toggleCompare() {
  if (comparison) return setView(false);
  const items = selectionInOrder().filter(t => !isNote(t));
  if (items.length < 2 || galleryView) return notify('Select at least two designs');
  const tile = items.includes(selected) ? selected : items[0];
  select(tile);
  comparison = { items, auto: true, widths: new Map() };
  main.classList.add('comparing');
  setView(true);
  history.replaceState(null, '', location.pathname);
  chooseTool('select');
  $('#comparison').hidden = $('#sync-scroll').hidden = $('#compare').hidden = false;
  $('#compare').title = 'Exit Compare (C)';
  $('#compare').ariaPressed = 'true';
  preview.title = 'Open active design in Focus (F)';
  preview.querySelector('span').textContent = 'Focus';
  layoutComparison();
}
function stepComparison(delta) {
  const items = comparison.items;
  select(items[(items.indexOf(selected) + delta + items.length) % items.length]);
  layoutComparison();
}
function endComparison() {
  for (const tile of comparison.items) {
    tile.classList.remove('variant');
    for (const key of ['left', 'top', 'width', 'height', '--factor', '--individual']) tile.style.removeProperty(key);
  }
  comparison = null;
  main.classList.remove('comparing');
  $('#comparison').hidden = $('#sync-scroll').hidden = true;
  $('#compare').ariaPressed = 'false';
  $('#compare').title = 'Compare selected designs (C)';
}
$('#compare').onclick = toggleCompare;
$('#comparison').onchange = () => {
  comparison.auto = true;
  layoutComparison();
};
$('#sync-scroll').onclick = e => (e.currentTarget.ariaPressed = e.currentTarget.ariaPressed !== 'true');

const review = $('#review'),
  marked = new Set();
let comments = [],
  notesFrame,
  pendingNotes = false;
function canvasPoint({ clientX, clientY }) {
  const rect = viewport.getBoundingClientRect(),
    view = camera();
  return [((clientX - rect.left + view.left) * 100) / zoom, ((clientY - rect.top + view.top) * 100) / zoom];
}
function targetOf(link) {
  if (link.folder || !link.file.startsWith(library)) return;
  const tile = tiles.get(link.file.slice(library.length));
  if (tile && !isNote(tile) && tile.folder !== trash) return tile;
}
async function loadNote(tile, asset) {
  try {
    const text = await sourceText(asset);
    if (tile.asset !== asset || !tile.isConnected) return;
    tile.note = readNote(text);
    tile.note.original = text;
    if (!notesFrame)
      notesFrame = requestAnimationFrame(() => {
        notesFrame = null;
        if (pan || region) {
          pendingNotes = true;
          return;
        }
        indexNotes();
        filter();
      });
  } catch {
    notify('Could not read ' + asset.name);
  }
}
function indexNotes() {
  comments = [...tiles.values()]
    .filter(t => t.note && t.folder !== trash)
    .sort((a, b) => order.compare(a.title, b.title));
  $('#notes-manager small').textContent = comments.length;
  for (const path of marked) if (!tiles.has(path)) marked.delete(path);
  const anchors = new Map();
  comments.forEach((note, i) => {
    note.number = i + 1;
    for (const link of note.note.links) {
      const tile = targetOf(link);
      if (!tile) continue;
      if (!anchors.has(tile)) anchors.set(tile, []);
      anchors.get(tile).push({ link, note });
    }
  });
  for (const tile of tiles.values()) {
    if (!tile.links && !anchors.has(tile)) continue;
    tile.anchors = anchors.get(tile) ?? [];
    tile.links = tile.anchors.map(a => a.link);
    if (onscreen.has(tile.art)) {
      syncArt(tile.art);
      refreshPins(tile);
    }
  }
  renderReview();
}
function refreshPins(tile) {
  if (!tile.links) return;
  updatePins(tile);
  if (tile.links.some(l => l.target))
    inspect('anchors', { links: tile.links.map(({ target, text }) => ({ target, text })) }, tile);
}
function updatePins(tile, rects) {
  if (!tile.anchors) return;
  let changed = false;
  const slots = [];
  const currentPins = [...tile.querySelectorAll('.pin')];
  if (!onscreen.has(tile.art) || $('#pins').ariaPressed !== 'true') {
    for (const pin of currentPins) pin.remove();
    return;
  }
  const [w, h] = artSize(tile);
  currentPins.slice(tile.anchors.length).forEach(pin => pin.remove());
  tile.anchors.forEach(({ note, link }, i) => {
    const r = rects?.[i];
    if (rects && link.target && frameWindow(tile)) {
      const missing = !r || ![r.x, r.y, r.width, r.height].every(Number.isFinite);
      if (link.missing !== missing) changed = true;
      link.missing = missing;
      link.rect = missing ? null : r;
    }
    const [vw, vh] = (link.viewport || '').split('x').map(Number);
    const [left, top, sw] = (link.bounds || '').split(',').map(Number);
    const region = link.region?.match(/x=(-?\d+) y=(-?\d+) w=(\d+) h=(\d+)/);
    const scale = visual(tile);
    let x = link.rect
      ? link.rect.x + link.rect.width
      : region
        ? (+region[1] + +region[3]) * (w / vw) - (tile.reading?.x || 0)
        : ((left + sw) * w) / vw;
    let y = link.rect ? link.rect.y : region ? +region[2] - (tile.reading?.y || 0) : (top * h) / vh;
    if (!Number.isFinite(x) || !Number.isFinite(y) || link.missing) {
      x = w;
      y = 0;
    }
    x = Math.max(12, Math.min(w * scale - 12, x * scale));
    y = Math.max(12, Math.min(h * scale - 12, y * scale));
    const step = 24 * Math.min(4, 100 / zoom);
    for (let n = 0; n < slots.length && slots.some(s => Math.abs(s.x - x) < step && Math.abs(s.y - y) < step); n++) {
      x -= step;
      if (x < 10) {
        x = w * scale - 12;
        y += step;
      }
    }
    slots.push({ x, y });
    const pin = currentPins[i] ?? document.createElement('button');
    pin.className = 'pin' + (note.note.resolved ? ' resolved' : '') + (link.missing ? ' missing' : '');
    pin.title = (link.missing ? 'Needs reassignment · ' : '') + note.note.body.slice(0, 220);
    pin.textContent = (link.missing ? '!' : note.note.resolved ? '✓' : '') + note.number;
    pin.style.left = x + 'px';
    pin.style.top = y + (galleryView && !comparison ? 0 : captionHeight) + 'px';
    pin.onclick = e => openNote(note.asset, e);
    if (!pin.isConnected) tile.append(pin);
  });
  if (changed) renderReview();
}
function missingNote(t) {
  return t.note.links.some(l =>
    l.folder
      ? l.file !== library && !collections.has(l.file.slice(library.length).replace(/\/$/, ''))
      : !targetOf(l) || l.missing
  );
}
function notesPrompt(items) {
  return instructions(items.map(t => ({ ...t.note, path: library + t.title, missing: missingNote(t) })));
}
async function saveChanges(tile, changes) {
  const { path, url } = tile.asset;
  const text = writeNote({ ...tile.note, ...changes });
  try {
    const response = await mutate('notes', 'POST', { path, url, text });
    noteHistory(revisions(response, [path])[0], tile.note.original, text, { path, url });
    notify('Saved · ' + path);
  } catch {
    notify('Note changed · Reopen it to continue');
  }
}
function locateNote(tile) {
  toggleReview(false);
  const link = tile.note.links.find(l => targetOf(l));
  const target = link ? targetOf(link) : tile;
  locate(target);
  if (link) {
    target.reveal = link;
    if (frameWindow(target)) revealTarget(target);
  }
}
function revealTarget(tile) {
  const link = tile.reveal;
  if (!link) return;
  if (link.target) inspect('reveal', { link }, tile);
  if (link.region)
    inspect('restore', { x: 0, y: Math.max(0, Number(link.region.match(/y=(\d+)/)?.[1] || 0) - 32) }, tile);
  if (!tile.art.firstElementChild?.onload) tile.reveal = null;
}
function toggleReview(show = review.hidden) {
  review.hidden = !show;
  $('#notes-manager').ariaExpanded = show;
  if (show) {
    renderReview();
    $('#find-note').focus();
  }
}
function renderReview() {
  if (review.hidden) return;
  const query = normalize($('#find-note').value),
    status = $('#status').value;
  const byFolder = $('#group-notes').value === 'Folder';
  const groups = new Map(),
    rows = [];
  for (const tile of comments) {
    const { body, links, resolved } = tile.note;
    const file = links[0]?.file ?? library + tile.title;
    if (!normalize([tile.title, file, body, ...links.map(describe)].join(' ')).includes(query)) continue;
    if (status === 'Unlinked' ? !missingNote(tile) : status !== 'All' && (status === 'Resolved') !== resolved) continue;
    const key = byFolder ? parentPath(file) : file;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tile);
  }
  const action = (title, fn) => {
    const b = document.createElement('button');
    b.textContent = title;
    b.onclick = fn;
    return b;
  };
  const copyGroup = items => copyReference(notesPrompt(items), 'Notes copied · Paste in chat');
  for (const [name, items] of groups) {
    const heading = document.createElement('h3');
    heading.textContent = name + ' · ' + items.length;
    const pending = items.filter(t => !t.note.resolved);
    if (pending.length) heading.append(action('Copy open', () => copyGroup(pending)));
    rows.push(heading);
    for (const tile of items) {
      const row = document.createElement('div');
      row.className = 'comment';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.ariaLabel = 'Select ' + tile.asset.name;
      check.checked = marked.has(tile.title);
      check.onchange = () => {
        if (check.checked) marked.add(tile.title);
        else marked.delete(tile.title);
        renderReview();
      };
      const text = action(
        (missingNote(tile) ? '⚠ ' : tile.note.resolved ? '✓ ' : '') + tile.number + '  ' + tile.note.body.slice(0, 140),
        () => locateNote(tile)
      );
      text.title = 'Locate · ' + tile.title;
      const tools = document.createElement('div');
      tools.append(
        action('Edit', e => openNote(tile.asset, e)),
        action(tile.note.resolved ? 'Reopen' : 'Resolve', () => saveChanges(tile, { resolved: !tile.note.resolved })),
        action('Reassign', () => {
          toggleReview(false);
          assigning = tile;
          chooseTool('note');
          notify('Pick a new target · Esc to cancel');
        }),
        action('AI', () => copyGroup([tile])),
        action('…', e => noteActions(tile, e.clientX, e.clientY))
      );
      row.append(check, text, tools);
      rows.push(row);
    }
  }
  $('#comments').replaceChildren(...(rows.length ? rows : ['No matching notes']));
  const list = comments.filter(t => (marked.size ? marked.has(t.title) : !t.note.resolved));
  const button = $('#copy-notes');
  button.disabled = !list.length;
  button.textContent = 'Copy ' + list.length + (marked.size ? ' selected' : ' open') + ' to AI';
  button.title = notesPrompt(list.slice(0, 2)).slice(0, 260);
  button.onclick = () => copyGroup(list);
}
$('#notes-manager').onclick = () => toggleReview();
$('#close-review').onclick = () => toggleReview(false);
$('#find-note').oninput = $('#status').onchange = $('#group-notes').onchange = renderReview;
$('#pins').onclick = e => {
  e.currentTarget.ariaPressed = e.currentTarget.ariaPressed !== 'true';
  remember();
  indexNotes();
};

function pasteLocal(current = copied) {
  if (!current) return notify('Use ' + mod + '+V to paste from another app');
  if (current.parts) return importParts(current.parts);
  return pasteSelection(current.items);
}
function duplicate() {
  if (folder === trash || !selected) return;
  if (picks.length) return copyInternal('create');
  const items = captureItems();
  setView(false);
  pasteSelection(items, true);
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
async function snapshotPart(tile, rect) {
  let blob;
  if (tile.asset.image) blob = await (await fetch(tile.asset.url)).blob();
  else {
    const { png } = await import('./svg-export.js');
    blob = await png(tile, await sourceText(tile.asset));
  }
  const bitmap = await createImageBitmap(blob);
  const [w, h] = artSize(tile);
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
  ctx.drawImage(bitmap, (w - dw) / 2, (h - dh) / 2, dw, dh);
  bitmap.close();
  const png = await new Promise(resolve => source.toBlob(resolve));
  return { ...(await bitmapPart(png, 'Selection.png')), w: area.width, h: area.height };
}
async function copyImage(tile) {
  try {
    const items = captureItems();
    const part = await snapshotPart(tile);
    const text = 'Open Canvas image · ' + crypto.randomUUID();
    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': part.blob, 'text/plain': new Blob([text], { type: 'text/plain' }) })
    ]);
    copied = { items, digest: await sourceDigest(text) };
    notify('PNG copied');
  } catch {
    notify('Could not copy image');
  }
}
async function extractParts(tile, selection, staticOnly = false) {
  const frame = frameWindow(tile);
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
async function copyInternal(mode = 'copy', staticOnly = false) {
  const tile = selected,
    selection = picks.slice();
  if (!selection.length) return;
  const version = tile.asset;
  try {
    const parts = await extractParts(tile, selection, staticOnly);
    if (version !== tile.asset || !tile.isConnected) throw Error();
    const label = parts.some(p => p.bitmap)
      ? 'Includes static PNG · No interaction'
      : 'Editable markup · Check styles and scripts';
    if (mode === 'create') {
      setView(false);
      chooseTool('cursor');
      if (!(await importParts(parts))) return;
    } else if (mode === 'export') {
      for (const part of parts)
        saveBlob(
          part.blob ?? new Blob([part.data], { type: part.name.endsWith('svg') ? 'image/svg+xml' : 'text/html' }),
          part.name
        );
    } else {
      const token = crypto.randomUUID();
      const text = parts.length === 1 && !parts[0].bitmap ? parts[0].data : 'Open Canvas selection · ' + token;
      copied = { parts, token, digest: await sourceDigest(text) };
      if (parts.length === 1 && parts[0].bitmap) {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': parts[0].blob, 'text/plain': new Blob([text], { type: 'text/plain' }) })
        ]);
      } else await navigator.clipboard.writeText(text);
    }
    notify((mode === 'copy' ? 'Copied · ' : '') + label);
  } catch {
    notify('Selection unavailable · Try a smaller region or use Create component');
  }
}
function validateMarkup(name, data) {
  if (/\.svg$/i.test(name)) {
    const doc = new DOMParser().parseFromString(data, 'image/svg+xml');
    if (doc.documentElement.localName !== 'svg' || doc.querySelector('parsererror')) throw Error('Invalid SVG');
  }
  if (/\.html$/i.test(name) && !/<[a-z][^>]*>/i.test(data)) throw Error('Invalid HTML');
  if (!data.trim() || data.includes('\0')) throw Error('Empty or invalid text');
  return { name, data };
}
function pasteText(text, html) {
  const data = text.trim();
  try {
    if (/^(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(data)) return importParts([validateMarkup('Pasted.svg', data)]);
    if (
      /^<(?:!doctype|html|head|body|style|script|title|section|div|button|main|article|canvas|header|footer|form|nav|p|h[1-6])\b/i.test(
        data
      )
    ) {
      return importParts([validateMarkup('Pasted.html', data)]);
    }
    if (html || /^<[a-z]/i.test(data)) {
      const run = () => importParts([validateMarkup('Pasted.html', html || data)]);
      if (!data) return run();
      return popup(pointer?.x ?? innerWidth / 2, pointer?.y ?? innerHeight / 2, [
        ['Paste text as note', () => importParts([{ name: 'Note.note.md', data: text }])],
        ['Paste as HTML', run]
      ]);
    }
    if (data) importParts([{ name: 'Note.note.md', data: text }]);
  } catch (e) {
    notify(e.message);
  }
}
async function importFiles(files) {
  try {
    const parts = [];
    for (const file of files) {
      if (file.size > 24 * 1024 * 1024) throw Error('File exceeds 24 MiB');
      if (/\.(png|jpe?g|webp)$/i.test(file.name)) parts.push(await bitmapPart(file, file.name));
      else if (/\.(svg|html|md|txt)$/i.test(file.name)) {
        const name = file.name.replace(/(?:\.note)?\.(?:txt|md)$/i, '.note.md');
        parts.push(validateMarkup(name, await file.text()));
      } else throw Error('Unsupported file · ' + file.name);
    }
    await importParts(parts);
  } catch (e) {
    notify(e.message);
  }
}
async function importParts(parts) {
  if (!parts.length || movingFiles || folder === trash || galleryView) return;
  if (search.value) openFolder(folder);
  const scope = folder;
  const placed = [];
  let error;
  const start = pastePoints([{ x: 0, y: 0, w: parts[0].w || 248, h: parts[0].h || 152 }])[0];
  movingFiles = true;
  try {
    for (const { name, data, sourceFolder } of parts) {
      const response = await mutate('import', 'POST', { to: scope || sourceFolder || '', name, data });
      const path = await response.json();
      placed.push(...revisions(response, [path]));
    }
  } catch {
    error = 'Import stopped · Check file format, size and folder';
  } finally {
    movingFiles = false;
    resumeUpdates();
  }
  if (placed.length) {
    const before = scope === folder && !galleryView ? boardState() : null;
    const paths = placed.map(item => item.path);
    if (scope === folder && !galleryView) {
      pinLayout();
      const others = visible
        .filter(t => !paths.includes(t.title))
        .map(t => {
          const [x, y] = positions.get(t.title);
          return { x, y, w: t.w, h: t.h };
        });
      let [x, y] = start;
      paths.forEach((path, i) => {
        const { w, h } = parts[i];
        const scale = w && h ? Math.min(1, 480 / w, 500 / h) : 1;
        const rect = {
          x,
          y,
          w: w ? Math.max(minWidth, Math.round(w * scale)) : 248,
          h: h ? Math.max(minHeight, Math.round(h * scale)) : 152
        };
        if (w && h) sizes.set(sizeKey(path), [rect.w, rect.h, parts[i].bitmap ? 1 : scale]);
        const shift = settle([rect], others);
        rect.x += shift.dx;
        rect.y += shift.dy;
        others.push(rect);
        positions.set(path, [rect.x, rect.y]);
        if (tiles.has(path)) restoreSize(tiles.get(path));
        x = rect.x + rect.w + gap;
      });
      saveSizes();
      savePositions();
      layout();
      selectPaths(paths);
      remember();
    }
    trashHistory(placed, true, before && boardAction(before));
  }
  if (error) {
    notify(error);
    return false;
  }
  notify('Created ' + placed.length + ' file' + (placed.length > 1 ? 's' : ''));
  return true;
}
$('#import').onchange = e => {
  importFiles([...e.target.files]);
  e.target.value = '';
};
viewport.ondragover = e => {
  if (e.dataTransfer.types.includes('Files') && folder !== trash && !galleryView) e.preventDefault();
};
viewport.ondrop = e => {
  e.preventDefault();
  pointer = { x: e.clientX, y: e.clientY };
  if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files]);
};

const context = $('#context');
function popup(x, y, entries) {
  if (context.matches(':popover-open')) context.hidePopover();
  const buttons = [];
  for (const entry of entries) {
    if (!entry) continue;
    if (entry === '-') {
      buttons.push(document.createElement('hr'));
      continue;
    }
    const [label, action, shortcut] = entry;
    const button = document.createElement('button');
    button.setAttribute('role', 'menuitem');
    button.textContent = label;
    if (shortcut) {
      const key = document.createElement('kbd');
      key.textContent = shortcut.replace('Ctrl', mod);
      button.append(key);
    }
    button.disabled = !action;
    button.onclick = () => {
      context.hidePopover();
      action();
    };
    buttons.push(button);
  }
  context.replaceChildren(...buttons);
  Object.assign(context.style, { left: '0px', top: '0px' });
  context.showPopover();
  context.style.left = Math.max(4, Math.min(x, innerWidth - context.offsetWidth - 6)) + 'px';
  context.style.top = Math.max(4, Math.min(y, innerHeight - context.offsetHeight - 6)) + 'px';
  context.querySelector('button:enabled')?.focus({ preventScroll: true });
}
context.onkeydown = e => {
  const buttons = [...context.querySelectorAll('button:enabled')];
  if (!buttons.length) return;
  const i = buttons.indexOf(document.activeElement);
  const index = {
    ArrowDown: (i + 1) % buttons.length,
    ArrowUp: (i - 1 + buttons.length) % buttons.length,
    Home: 0,
    End: buttons.length - 1
  }[e.key];
  if (index !== undefined) {
    e.preventDefault();
    buttons[index].focus();
  }
};
function arrangeMenu(x, y) {
  popup(
    x,
    y,
    [
      'Left',
      'Center',
      'Right',
      'Top',
      'Middle',
      'Bottom',
      'Horizontal',
      'Vertical',
      'Equal horizontal gaps',
      'Equal vertical gaps',
      'Organize'
    ].map(mode => [(['Horizontal', 'Vertical'].includes(mode) ? 'Distribute ' : '') + mode, () => arrange(mode)])
  );
}
$('#arrange').onclick = e => {
  const rect = e.currentTarget.getBoundingClientRect();
  arrangeMenu(rect.left, rect.bottom + 6);
};
function noteActions(tile, x, y) {
  popup(x, y, [
    ['Copy to AI', () => copyReference(notesPrompt([tile]), 'Prompt copied')],
    ['Copy text', () => copyReference(tile.note.body, 'Text copied')],
    ['Edit or reply', () => openNote(tile.asset)],
    ['Copy path', () => copy([tile.title])],
    ['Download Markdown', () => download(tile.asset.url, tile.asset.name)],
    [
      'Rename',
      () => {
        toggleReview(false);
        renameAsset(tile);
      }
    ],
    [
      'Duplicate',
      () =>
        pasteSelection(
          [{ ...tile.asset, x: tile.x || 0, y: tile.y || 0, w: tile.w, h: tile.h, scale: tile.scale }],
          true
        )
    ],
    [
      'Move to folder',
      () =>
        popup(
          x,
          y,
          ['', ...folderOrder]
            .filter(p => p !== tile.folder)
            .map(path => [path || 'Root', () => drop({ path }, [tile])])
        ),
      '›'
    ],
    ['Move to Trash', () => changeTrash(remove, [tile.asset.url])]
  ]);
}
function adjustViewport(tile) {
  const current = artSize(tile);
  const answer = prompt(
    'Viewport width × height and visual scale (%)',
    current.join(' × ') + ' · ' + Math.round(tile.scale * 100)
  );
  if (!answer) return;
  const [w, h, percent = 100] = answer.match(/\d+/g)?.map(Number) ?? [];
  const scale = percent / 100;
  if (!w || !h || scale < 0.1 || scale > 4 || Math.max(w, h) * Math.max(1, scale) > maxSize)
    return notify('Use sizes up to 4096 and 10–400%');
  setTileSize(tile, Math.round(w * scale), Math.round(h * scale), scale);
  commitSize(tile);
}
function contextFor(tile, x, y) {
  if (pan || document.querySelector('dialog[open]')) return;
  if (tile && !selectionSet.has(tile)) select(tile);
  if (!galleryView) pointer = { x, y };
  const add = ['Add note', () => openNote(undefined, { clientX: x, clientY: y }), 'N'];
  const paste = [
    'Paste',
    () => {
      pointer = { x, y };
      pasteClipboard();
    },
    'Ctrl+V'
  ];
  const ai = ['Copy to AI', () => copyAI.click()];
  const path = ['Copy path', () => selection.click(), 'Ctrl+Shift+C'];
  const focus = ['Open in Focus', togglePreview, 'F'];
  const historyItems = [
    ['Undo', undo.length ? () => replay() : null, 'Ctrl+Z'],
    ['Redo', redo.length ? () => replay(true) : null, 'Ctrl+Shift+Z']
  ];
  if (folder === trash) return tile && popup(x, y, [['Restore', () => restore.click()], path]);
  if (!tile) {
    if (galleryView) return;
    select(null);
    return popup(x, y, [
      paste,
      add,
      ['New folder', () => $('#new-folder').click()],
      ['Import files', () => $('#import').click()],
      '-',
      [free ? 'Group by folder' : 'Free layout', () => layoutButton.click()],
      ['Organize canvas', () => arrange('Organize', visible.slice())],
      ['Fit all', () => fit(), 'Shift+1'],
      '-',
      ...historyItems
    ]);
  }
  const multi = selectionSet.size > 1;
  if (tile.note && !multi) return noteActions(tile, x, y);
  const ref = [
    'Copy as reference',
    () => copyReference(promptText().replace(/^In /, 'Reference: '), 'Reference copied')
  ];
  if (picks.length)
    return popup(x, y, [
      ai,
      ref,
      '-',
      ['Copy selection', () => copyInternal(), 'Ctrl+C'],
      ['Create component', () => copyInternal('create'), 'Ctrl+D'],
      add,
      '-',
      picks.at(-1).link.target && ['Select parent', () => inspect('parent', { seq: ++sequence })],
      picks.at(-1).link.target && ['Select child', () => inspect('child', { seq: ++sequence })],
      ['Select component', () => chooseTool('cursor')],
      (!galleryView || comparison) && focus,
      ['Copy source', () => copyInternal()],
      ['Export selection', () => copyInternal('export')],
      ['Export static PNG', () => copyInternal('export', true)]
    ]);
  popup(x, y, [
    ai,
    ref,
    '-',
    ['Copy', () => copy(), 'Ctrl+C'],
    !galleryView && paste,
    ['Duplicate', duplicate, 'Ctrl+D'],
    add,
    !multi && (!galleryView || comparison) && focus,
    comparison && [
      'Individual width…',
      () => {
        const value = Number(prompt('CSS width · 0 to reset', comparison.widths.get(tile) || 0));
        if (value >= 0 && value <= 4096) {
          comparison.widths.set(tile, value);
          layoutComparison();
        }
      }
    ],
    multi && !$('#compare').hidden && ['Compare', toggleCompare, 'C'],
    multi && ['Align and distribute', () => arrangeMenu(x, y), '›'],
    multi && ['Organize selection', () => arrange('Organize')],
    !galleryView && !multi && ['Viewport and scale…', () => adjustViewport(tile)],
    !galleryView &&
      !multi && [
        'Reset size',
        () => {
          setTileSize(tile, ...defaultSize, 1);
          commitSize(tile);
        }
      ],
    !galleryView && !multi && ['Auto fit', () => resetSize(tile)],
    '-',
    path,
    !multi && !tile.asset.image && ['Copy source', () => copy()],
    !multi && !galleryView && ['Rename', () => renameAsset(tile), 'F2'],
    !galleryView && [
      'Move to folder',
      () =>
        popup(
          x,
          y,
          ['', ...folderOrder].map(path => [path || 'Root', () => drop({ path })])
        ),
      '›'
    ],
    [multi ? 'Download ZIP' : 'Download original', () => downloadButton.click(), 'Ctrl+Shift+D'],
    !multi && !tile.asset.image && ['Export formats', () => $('#formats').click()],
    '-',
    ['Move to Trash', () => remove.click(), 'Delete']
  ]);
}
viewport.oncontextmenu = e => {
  if (e.target.closest('input,textarea,select,[contenteditable]')) return;
  e.preventDefault();
  const tile = e.target.closest('.tile');
  if (picking() && tile && e.target.closest('.art') && frameWindow(tile) && (tile !== selected || !picks.length)) {
    select(tile);
    pendingPick = { menuPoint: [e.clientX, e.clientY] };
    return inspect('pick', { ...point(e, tile), seq: ++sequence });
  }
  contextFor(tile, e.clientX, e.clientY);
};
sideFolders.oncontextmenu = e => {
  const row = e.target.closest('.collection'),
    file = e.target.closest('.tree-file');
  if (e.target.matches('input') || (!row && !file)) return;
  e.preventDefault();
  if (file) {
    const tile = tiles.get(file.title);
    if (tile.note) return noteActions(tile, e.clientX, e.clientY);
    if (!selectionSet.has(tile)) locate(tile);
    return contextFor(tile, e.clientX, e.clientY);
  }
  const path = row.firstElementChild.dataset.folder;
  popup(e.clientX, e.clientY, [
    [
      'New subfolder',
      () => {
        expandTo(path);
        renderTree();
        editFolder($('#draft'), '', path);
      }
    ],
    [
      'Folder note',
      () => {
        openFolder(path);
        openNote(undefined, e, [{ file: library + path + '/', folder: true }]);
      }
    ],
    ['Copy path', () => copy([path + '/'])],
    ['Rename', () => editFolder(row, path), 'F2'],
    ['Move folder to Trash', () => row.querySelector('.remove-folder').click()]
  ]);
};

// Only a successful inverse operation can advance the expected version of a previous edit.
const rebased = new Map();
function latest(item) {
  return rebased.get(item.url) ?? item;
}
function rebase(previous, next) {
  if (!previous || previous.path !== next.path) return;
  if (rebased.size > 1000) rebased.clear();
  rebased.set(previous.url, next);
}
function renameWorkspace(from, to) {
  expanded = new Set([...expanded].map(p => (p === from || p.startsWith(from + '/') ? to + p.slice(from.length) : p)));
  renameInOrder(from, to, from, to);
  remember();
}
function moveHistory(before, after) {
  let current = after;
  record(async forward => {
    const wanted = forward ? after : before;
    const body = current.map((item, i) => ({ ...latest(item), to: wanted[i].path }));
    const response = await mutate('relocate', 'POST', body);
    const next = await response.json();
    next.forEach((item, i) => {
      rebase(wanted[i], item);
      renameInOrder(current[i].path, item.path, parentPath(current[i].path));
    });
    current = next;
    selectPaths(next.map(item => item.path));
  });
}

async function pasteClipboard() {
  if (copied) return pasteLocal();
  try {
    for (const item of await navigator.clipboard.read()) {
      const image = item.types.find(type => /^image\/(png|webp|jpeg)$/.test(type));
      if (image) return importParts([await bitmapPart(await item.getType(image), 'Clipboard.' + image.split('/')[1])]);
      const read = async type => (item.types.includes(type) ? (await item.getType(type)).text() : '');
      const text = await read('text/plain'),
        html = await read('text/html');
      if (text || html) return pasteText(text, html);
    }
  } catch {}
  notify('Use ' + mod + '+V to paste from another app');
}
