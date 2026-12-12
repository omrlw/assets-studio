const $ = selector => document.querySelector(selector);
const clone = id => document.getElementById(id).content.firstElementChild.cloneNode(true);
const main = $('main');
const viewport = $('#viewport');
const canvas = $('#canvas');
const gallery = $('#gallery');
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
let rows = [];
let width = 0, height = 0;
let boardWidth = 0, boardHeight = 0;
let library;
let pendingSelection;

// The same pitches drive the grid, hit testing and keyboard navigation.
const pitch = 280, gap = 32, tileHeight = 177;
// Leave room for the panel when framing content, never when toggling it.
const panelEdge = () => sidebar.offsetLeft + sidebar.offsetWidth;
const initialView = (zoom = 100) => ({ left: -gap - panelEdge(), top: -18, zoom });
gallery.style.setProperty('--tile-width', pitch - gap + 'px');
gallery.style.setProperty('--tile-height', tileHeight + 'px');
gallery.style.setProperty('--gap', gap + 'px');
const columnsFor = width => Math.max(1, Math.floor((width - gap) / pitch));
const rowGap = () => folder ? gap : 40;
const rowPitch = () => tileHeight + rowGap();
const folderOf = path => path.startsWith(trash + '/') ? trash : path.substring(0, path.lastIndexOf('/'));
const folderLabel = path => path.split('/').map(part => part.replace(/^\d+[-_]/, '').replace(/[-_]/g, ' ').trim() || part).join(' / ');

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
  if (document.hidden || (galleryView && tile !== selected)) {
    art.firstChild?.remove();
    return;
  }
  const freezeHTML = format === 'html' && stopped && !galleryView;
  const current = art.firstElementChild;
  const bitmap = freezeHTML && stills.get(tile.asset);
  if (bitmap) {
    if (current !== bitmap) art.replaceChildren(bitmap);
    return;
  }
  if (current && !reload && current.localName !== 'canvas') {
    if (freezeHTML) freeze(art, current);
    return;
  }
  const media = clone(format);
  if (format === 'html') {
    media.title = name;
    media.onload = () => {
      media.onload = null;
      if (stopped && !galleryView && media.isConnected) freeze(art, media);
    };
  } else media.onerror = () => {
    if (!media.isConnected) return;
    tile.classList.add('invalid');
    tile.label.textContent = 'Invalid SVG · ' + name;
  };
  media.src = format === 'html' ? url + '&run' : url;
  art.replaceChildren(media);
}

const previews = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (target.isConnected && isIntersecting) {
      onscreen.add(target);
      syncArt(target);
    } else if (onscreen.delete(target)) target.firstChild?.remove();
  }
}, { root: viewport });

function syncHTML() {
  for (const art of onscreen) if (art.classList.contains('html')) syncArt(art);
}

function setPlayback(stop) {
  stopped = stop;
  if (!stop) stills.clear();
  main.classList.toggle('stopped', stopped);
  playback.title = playback.ariaLabel = (stopped ? 'Play' : 'Pause') + ' HTML in gallery';
  playback.disabled = false;
  syncHTML();
}
playback.onclick = () => setPlayback(!stopped);

document.onvisibilitychange = () => {
  for (const art of onscreen) {
    if (document.hidden) art.replaceChildren();
    else {
      previews.unobserve(art);
      previews.observe(art);
    }
  }
};

function createTile({ path, format }) {
  const tile = clone('asset');
  tile.title = path;
  tile.folder = folderOf(path);
  tile.button = tile.querySelector('button');
  tile.label = tile.button.querySelector('span');
  tile.art = tile.querySelector('.art');
  if (format === 'html') tile.art.classList.add('html');
  tile.querySelector('use').setAttribute('href', format === 'html' ? '#code' : '#vector');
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
  const hasNewFolders = counts.size > collections.size;
  for (const [path, count] of counts) {
    let row = collections.get(path);
    if (!row) {
      row = clone('collection');
      const button = row.querySelector('button');
      button.dataset.folder = path;
      button.title = path + ' · Drag to reorder · Double-click to rename (F2)';
      button.querySelector('span').textContent = folderLabel(path);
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
  if (hasNewFolders) {
    const positions = loadOrder('/');
    const rank = path => positions.get(path) ?? Infinity;
    insertNew(sideFolders, collections, (a, b) => rank(a) - rank(b) || order.compare(a, b));
  }
  allAssets.querySelector('small').textContent = tiles.size - trashCount;
}

function markFolder() {
  emptyTrash.hidden = folder !== trash;
  const button = collections.get(folder)?.firstElementChild ?? (folder === trash ? trashButton : allAssets);
  if (button.ariaPressed === 'true') return;
  $('nav [aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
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

function openLibrary(root, folders) {
  library = $('#directory').textContent = root;
  select(null);
  const preferences = readPreference('studio:' + root) ?? {};
  setPlayback(false);
  folder = preferences.folder === trash || folders.includes(preferences.folder) ? preferences.folder : '';
  sidebar.hidden = !!preferences.hidden;
  menu.ariaExpanded = !sidebar.hidden;
  for (const input of document.getElementsByName('background')) {
    if (input.value === preferences.background) input.checked = true;
  }
  ranks = loadOrder();
}

// On (re)connect the server sends the full index. Later messages contain edits
// and deletions only, so an ordinary save leaves other previews running.
events.onmessage = ({ data }) => {
  const { assets, root, folders, deleted, trashRevision } = JSON.parse(data);
  const initial = root && root !== library;
  if (initial) openLibrary(root, folders);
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
    if (tile.asset?.title !== asset.title || tile.classList.contains('invalid')) {
      tile.key = normalize(asset.title + ' ' + asset.path);
      tile.label.textContent = asset.title;
      tile.classList.remove('invalid');
      if (search.value) refilter = true;
    }
    tile.asset = asset;
    if (tile === selected) formats.hidePopover();
    if (tile.art.firstChild) syncArt(tile.art, true);
  }
  if (orderChanged) saveOrder();
  if (added) insertNew(gallery, tiles);
  if (deleted && deletedFolders.dataset.revision !== trashRevision) {
    deletedFolders.dataset.revision = trashRevision;
    deletedFolders.replaceChildren(...deleted.map(({ path, original }) => {
      const button = document.createElement('button');
      const label = document.createElement('span');
      button.key = normalize(original);
      label.textContent = original;
      button.append($('#collection').content.querySelector('svg').cloneNode(true), label, 'Restore');
      button.title = button.ariaLabel = 'Restore folder · ' + original;
      button.onclick = () => changeFolderTrash(button, path, true);
      return button;
    }));
  }
  if (added || removed || folders) {
    updateFolders(folders);
    if (folder && folder !== trash && !collections.has(folder)) openFolder('');
    else {
      markFolder();
      filter();
    }
  } else if (refilter) filter();
  if (initial) restoreView();
  if (pendingSelection) selectPaths(pendingSelection);
};

function selectPaths(paths) {
  pendingSelection = paths.every(path => tiles.has(path)) ? null : paths;
  const next = paths.map(path => tiles.get(path)).filter(tile => tile && !tile.hidden);
  if (next.length) updateSelection(new Set(next), anchor = next[0]);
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
  selectionSet = next;
  selected = next.has(current) ? current : next.values().next().value;
  const count = next.size;
  if (!count) setView(false);
  $('#selection span').textContent = count > 1 ? count + ' selected' : selected?.asset.name ?? 'No selection';
  selection.title = count ? 'Copy path' + (count > 1 ? 's' : '') + ' (' + mod + '+Shift+C)' +
    (count === 1 ? ' · ' + library + selected.title : '') : '';
  selection.querySelector('svg').toggleAttribute('hidden', count > 1);
  remove.hidden = !count || folder === trash;
  restore.hidden = !count || folder !== trash;
  formats.hidePopover();
  preview.disabled = $('#formats').disabled = count !== 1;
  selection.disabled = $('#copy').disabled = !count;
  downloadButton.disabled = !count || downloadButton.ariaBusy === 'true';
  downloadButton.title = downloadButton.ariaLabel = (count > 1 ? 'Download ' + count + ' originals as ZIP' : 'Download original') + ' (' + mod + '+D)';
  downloadButton.querySelector('span').textContent = count > 1 ? 'Download ZIP' : 'Download';
}

// Gallery children already follow filename order. Stable sort preserves it for unranked tiles.
function sortTiles(items, positions = ranks) {
  if (!positions.size) return;
  const rank = tile => positions.get(tile.title) ?? Infinity;
  items.sort((a, b) => rank(a) - rank(b));
}

function filter(reset = false) {
  if (pan?.tile || pan?.collection) cancelDrag();
  const query = normalize(search.value.trim());
  let showDeleted = false;
  if (folder === trash) {
    for (const button of deletedFolders.children) {
      button.hidden = !button.key.includes(query);
      if (!button.hidden) showDeleted = true;
    }
  }
  deletedFolders.hidden = !showDeleted;
  const groups = new Map([[folder, []]]);
  if (!folder) for (const row of sideFolders.children) groups.set(row.firstElementChild.dataset.folder, []);
  for (const tile of gallery.children) {
    if (!tile.asset) continue;
    const group = groups.get(tile.folder);
    const hidden = !group || !tile.key.includes(query);
    if (tile.hidden !== hidden) tile.hidden = hidden;
    if (!hidden) group.push(tile);
  }
  rows = [];
  visible = [];
  for (const [path, items] of groups) {
    if (!items.length && (!path || query || folder)) continue;
    sortTiles(items);
    if (!folder) rows.push({ path, items });
    for (const tile of items) {
      tile.index = visible.length;
      visible.push(tile);
    }
  }
  layout();
  if (reset) select(null);
  else {
    const remaining = [...selectionSet].filter(tile => tile.isConnected && !tile.hidden);
    if (remaining.length !== selectionSet.size) updateSelection(new Set(remaining), selected);
    if (!anchor?.isConnected || anchor.hidden) anchor = selected;
  }
  $('#stepper').hidden = visible.length < 2;
  $('#empty').hidden = visible.length > 0 || showDeleted;
  if (!visible.length && !showDeleted) {
    const [title, hint] = query ? ['No matching assets', 'Try another name or folder.']
      : folder === trash ? ['Trash is empty', '']
      : folder ? ['This folder is empty', 'Save an SVG or HTML file in ' + library + folder + '/']
      : ['Your canvas is ready', 'Save an SVG or HTML file in ' + library];
    $('#empty strong').textContent = title;
    $('#empty span').textContent = hint;
  }
}

// Grid coordinates leave live documents in their original DOM nodes.
function layout() {
  if (folder) {
    const columns = columnsFor(width);
    rows = [];
    for (let i = 0; i < visible.length; i += columns) rows.push({ path: folder, items: visible.slice(i, i + columns) });
  }
  gallery.style.rowGap = rowGap() + 'px';
  let columns = 1;
  rows.forEach(({ items }, y) => {
    columns = Math.max(columns, items.length);
    items.forEach((tile, x) => {
      if (tile.row === y && tile.col === x) return;
      tile.row = y;
      tile.col = x;
      tile.style.gridArea = (y + 1) + ' / ' + (x + 1);
    });
  });
  boardWidth = columns * pitch - gap;
  boardHeight = Math.max(0, rows.length * rowPitch() - rowGap());
  sizeCanvas();
}

function sizeCanvas() {
  const w = galleryView ? width : boardWidth;
  const h = galleryView ? height : boardHeight;
  canvas.style.width = (2 * width + w * zoom / 100) + 'px';
  canvas.style.height = (2 * height + h * zoom / 100) + 'px';
}

// Store the camera relative to the grid origin, independent of the pan margins.
function camera() {
  return { left: viewport.scrollLeft - width, top: viewport.scrollTop - height, zoom };
}
function readPreference(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch {}
}
const viewKey = path => 'view:' + library + '/' + path;
let saveTimer;
function remember() {
  clearTimeout(saveTimer);
  if (!library) return;
  const view = searchView ?? galleryView ?? camera();
  const state = { folder, hidden: sidebar.hidden, background: $('input[name=background]:checked').value };
  try {
    for (const [key, value] of [[viewKey(folder), view], ['studio:' + library, state]]) {
      const json = JSON.stringify(value);
      if (localStorage.getItem(key) !== json) localStorage.setItem(key, json);
    }
  } catch { notify('Could not save canvas preferences'); }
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
  const w = viewport.clientWidth, h = viewport.clientHeight;
  if (w === width && h === height) return;
  const rewrap = folder && columnsFor(w) !== columnsFor(width);
  const view = camera();
  if (galleryView) {
    view.left += (w - width) * (zoom / 100 - 1) / 2;
    view.top += (h - height) * (zoom / 100 - 1) / 2;
  }
  width = w;
  height = h;
  gallery.style.setProperty('--view-width', width + 'px');
  gallery.style.setProperty('--view-height', height + 'px');
  if (rewrap) layout();
  else sizeCanvas();
  viewport.scrollTo(width + view.left, height + view.top);
}
new ResizeObserver(resize).observe(viewport);

function restoreView(currentZoom) {
  resize();
  const saved = readPreference(viewKey(folder));
  const valid = saved && [saved.left, saved.top, saved.zoom].every(Number.isFinite) && saved.zoom > 0 && saved.zoom <= 400;
  if (!valid) return applyView(initialView(currentZoom));
  // Only startup restores the saved zoom. Keep each folder's position relative to its origin.
  if (currentZoom == null || currentZoom === saved.zoom) return applyView(saved);
  const view = initialView(currentZoom);
  const ratio = currentZoom / saved.zoom;
  view.left += (saved.left - view.left) * ratio;
  view.top += (saved.top - view.top) * ratio;
  applyView(view);
}

let zoomAnimation;
function applyView(view, smooth = false) {
  zoomAnimation?.cancel();
  const before = smooth && view.zoom !== zoom && !reducedMotion.matches ? camera() : null;
  zoom = view.zoom;
  gallery.style.transform = 'scale(' + zoom / 100 + ')';
  $('#zoom-reset').textContent = Number(zoom.toFixed(zoom < 10 ? 2 : 0)) + '%';
  $('#zoom-out').disabled = zoom <= .01;
  $('#zoom-in').disabled = zoom >= 400;
  sizeCanvas();
  viewport.scrollTo(width + view.left, height + view.top);
  if (before) {
    const dx = viewport.scrollLeft - width - before.left;
    const dy = viewport.scrollTop - height - before.top;
    zoomAnimation = animate(gallery, [{ transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + before.zoom / 100 + ')' },
      { transform: gallery.style.transform }], 135);
  }
  saveSoon();
}

function zoomTo(value, x = width / 2, y = height / 2, smooth = true) {
  const next = Math.max(.01, Math.min(400, value));
  if (pan || next === zoom) return;
  const { left, top } = camera();
  applyView({ left: (left + x) * next / zoom - x, top: (top + y) * next / zoom - y, zoom: next }, smooth);
}
function zoomBy(direction, x, y, smooth = true) {
  const delta = Math.min(25, direction > 0 ? zoom : zoom / 2);
  zoomTo(zoom + direction * delta, x, y, smooth);
}
function fit(items) {
  if (!rows.length) return;
  setView(false);
  let x1 = 0, y1 = 0, x2 = boardWidth, y2 = boardHeight;
  if (items) {
    x1 = boardWidth;
    y1 = boardHeight;
    x2 = y2 = 0;
    for (const tile of items) {
      const x = tile.col * pitch, y = tile.row * rowPitch();
      x1 = Math.min(x1, x);
      y1 = Math.min(y1, y);
      x2 = Math.max(x2, x + pitch - gap);
      y2 = Math.max(y2, y + tileHeight);
    }
  }
  const edge = panelEdge();
  const scale = Math.max(.0001, Math.min(4, (width - edge - 64) / (x2 - x1), (height - 48) / (y2 - y1)));
  applyView({ left: (x1 + x2) * scale / 2 - (width + edge) / 2, top: (y1 + y2) * scale / 2 - height / 2, zoom: scale * 100 }, true);
}
$('#zoom-out').onclick = () => zoomBy(-1);
$('#zoom-in').onclick = () => zoomBy(1);
$('#zoom-reset').onclick = () => zoomTo(100);
const wheelUnit = mode => mode === 1 ? 16 : mode === 2 ? height : 1;
function wheelZoom({ deltaMode, deltaY }, clientX, clientY) {
  if (!deltaY) return;
  const rect = viewport.getBoundingClientRect();
  const x = clientX - rect.left, y = clientY - rect.top;
  // Small pixel deltas usually come from precision trackpad gestures.
  if (deltaMode === 0 && Math.abs(deltaY) < 16) {
    return zoomTo(zoom * Math.exp(-deltaY * .002), x, y, false);
  }
  zoomBy(-Math.sign(deltaY), x, y, false);
}
viewport.addEventListener('wheel', event => {
  if (event.target.closest('input')) return;
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault();
    wheelZoom(event, event.clientX, event.clientY);
  } else if (!galleryView && event.shiftKey && !event.deltaX) {
    event.preventDefault();
    viewport.scrollBy(event.deltaY * wheelUnit(event.deltaMode), 0);
  }
}, { passive: false });

function orderKey(scope) {
  if (scope === '/') return 'folders:' + library;
  return 'order:' + library + '/' + scope;
}
function loadOrder(scope = folder) {
  try { return new Map(readPreference(orderKey(scope))); }
  catch { return new Map(); }
}
function saveOrder(order = ranks, scope = folder, previous = scope) {
  try {
    if (order.size) localStorage.setItem(orderKey(scope), JSON.stringify([...order]));
    else localStorage.removeItem(orderKey(scope));
    if (previous !== scope) localStorage.removeItem(orderKey(previous));
  } catch { notify('Could not save the order'); }
}

// Carry the order and camera along when renaming a folder or one of its parents.
function renameInOrder(from, to, parent, nextParent = parent) {
  if (from === to) return;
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
      } catch { notify('Could not save canvas preferences'); }
    }
    const order = scope === folder ? ranks : loadOrder(scope);
    const updated = new Map([...order].map(([path, rank]) =>
      [path === from || path.startsWith(from + '/') ? to + path.slice(from.length) : path, rank]));
    if (scope === folder) {
      folder = next;
      ranks = updated;
      saveSoon();
    }
    if (order.size || scope !== next) saveOrder(updated, next, scope);
  }
}
function selectionInOrder() {
  return selectionSet.size === 1 ? [selected] : visible.filter(tile => selectionSet.has(tile));
}

// Apply the same new sequence to the row and its folder, preserving other rows.
function storeSequence(path, sequence) {
  for (const scope of path && path !== trash ? ['', path] : [path]) {
    const current = scope === folder ? ranks : loadOrder(scope);
    sequence.forEach((name, index) => current.set(name, index));
    saveOrder(current, scope);
  }
}

function refreshOrder() {
  const old = Array.from(onscreen, ({ parentElement: tile }) => [tile, tile.col, tile.row]);
  filter();
  for (const [tile, col, row] of old) {
    if (col === tile.col && row === tile.row) continue;
    const dx = (col - tile.col) * pitch, dy = (row - tile.row) * rowPitch();
    if (Math.abs(dx) <= pitch && Math.abs(dy) <= rowPitch()) {
      animate(tile, [{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }]);
    }
  }
}

function reorderFolder(row, { label, after }) {
  const before = after ? null : label;
  if (row === before || row.nextElementSibling === before) return;
  sideFolders.insertBefore(row, before);
  saveOrder(new Map(Array.from(sideFolders.children, (item, i) => [item.firstElementChild.dataset.folder, i])), '/');
  if (!folder) refreshOrder();
}

let movingFiles = false;
async function drop({ path, index: row, col }) {
  // Resolve the next unselected slot once, even for very large selections.
  let before;
  if (row !== undefined) {
    let slot = (rows[row].items[0]?.index ?? 0) + col;
    while (selectionSet.has(visible[slot])) slot++;
    if (visible[slot]?.folder === path) before = visible[slot];
  }
  const moving = selectionInOrder();
  const external = moving.filter(tile => tile.folder !== path);
  const group = [];
  for (const tile of gallery.children) if (tile.folder === path) group.push(tile);
  sortTiles(group, path === folder || !folder ? ranks : loadOrder(path));

  // A local reorder keeps filtered-out designs in their original slots.
  const sequence = [];
  for (const tile of group) {
    if (!selectionSet.has(tile) && (external.length || !tile.hidden)) sequence.push(tile.title);
  }
  const index = before ? sequence.indexOf(before.title) : sequence.length;
  if (!external.length) {
    sequence.splice(index, 0, ...moving.map(tile => tile.title));
    let i = 0;
    const ordered = group.map(tile => tile.hidden ? tile.title : sequence[i++]);
    if (group.every((tile, i) => tile.title === ordered[i])) return;
    storeSequence(path, ordered);
    refreshOrder();
    return;
  }

  const source = folder;
  const original = selectionSet;
  movingFiles = true;
  try {
    const items = external.map(({ asset: { path, url } }) => ({ path, url }));
    const response = await fetch('move', { method: 'POST', body: JSON.stringify({ to: path, items }) });
    if (!response.ok) {
      const partial = await response.json().catch(() => []);
      return notify(partial.length ? 'Moved ' + partial.length + ' of ' + items.length + ' files. Check Live sync.'
        : 'Could not move files. Check the folder and try again.');
    }
    const placed = await response.json();
    let i = 0;
    const names = moving.map(tile => tile.folder === path ? tile.title : placed[i++]);
    sequence.splice(index, 0, ...names);
    storeSequence(path, sequence);
    // Live Sync may arrive before or after this response.
    if (folder === source && !folder && (original === selectionSet || !selected)) selectPaths(names);
    if (folder === path || !folder) filter();
    const numbered = placed.some((name, i) => name !== (path && path + '/') + external[i].asset.name);
    notify('Moved to ' + (path || 'Root') + (numbered ? ' · Duplicate names numbered' : ''));
  } catch { notify('Could not complete the move. Check Live sync.'); }
  finally { movingFiles = false; }
}

const ghost = $('#drag');
const marker = $('#insertion');
function clearTarget() {
  if (!pan?.target) return;
  const { label, prev, next } = pan.target;
  label?.classList.remove('destination', 'insert-before', 'insert-after');
  prev?.classList.remove('shift-left');
  next?.classList.remove('shift-right');
  marker.hidden = true;
  pan.target = null;
}

function targetAt(x, y) {
  const { bounds } = pan;
  if (pan.collection) {
    const box = pan.sideBounds;
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return;
    const index = Math.round((y - box.top + sideFolders.scrollTop) / pan.step);
    const before = sideFolders.children[index];
    return { label: before ?? sideFolders.lastElementChild, after: !before };
  }
  if (x < pan.panelEdge) {
    const side = document.elementFromPoint(x, y)?.closest('.collection, [data-folder]');
    const label = side?.matches('[data-folder]') ? side : side?.querySelector('[data-folder]');
    if (!label || label.dataset.folder === trash || folder === trash) return;
    return { path: label.dataset.folder, label };
  }
  if (x > bounds.right || y < bounds.top || y > bounds.bottom) return;
  const left = (x - bounds.left + viewport.scrollLeft - width) * 100 / zoom;
  const top = (y - bounds.top + viewport.scrollTop - height) * 100 / zoom;
  const index = Math.floor((top + rowGap() / 2) / rowPitch());
  const row = rows[index];
  if (!row || left < -gap) return;
  const col = Math.max(0, Math.min(row.items.length, Math.floor((left + gap / 2) / pitch + .5)));
  const label = collections.get(row.path)?.firstElementChild ?? allAssets;
  return { path: row.path, label, index, col, prev: row.items[col - 1], next: row.items[col] };
}

function dragFrame(time) {
  const { x, y, bounds, sideBounds, last } = pan;
  pan.frame = 0;
  pan.last = time;
  const speed = Math.min(32, time - last || 16) * .9;
  const edge = distance => Math.max(0, 1 - distance / 58) ** 2;
  const velocity = (a, b) => (edge(a) - edge(b)) * speed;
  const side = x < pan.panelEdge;
  const box = side ? sideBounds : bounds;
  const area = side ? sideFolders : viewport;
  if ((!pan.collection || side) && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
    const l = area.scrollLeft, t = area.scrollTop;
    if (side) area.scrollTop += velocity(box.bottom - y, y - box.top);
    else {
      // Stop at the content edges instead of scrolling into empty pan space.
      const step = (pos, min, extent, delta) => delta < 0
        ? Math.max(delta, Math.min(0, min - pos))
        : Math.min(delta, Math.max(0, extent * zoom / 100 + gap - pos));
      const dx = step(l, width - gap - pan.panelEdge, boardWidth, velocity(box.right - x, x - pan.panelEdge));
      const dy = step(t, height - 18, boardHeight, velocity(box.bottom - y, y - box.top));
      if (dx || dy) area.scrollBy(dx, dy);
    }
    if (l !== area.scrollLeft || t !== area.scrollTop) pan.frame = requestAnimationFrame(dragFrame);
  }
  ghost.style.transform = 'translate(min(' + (x + 16) + 'px, 100vw - 100% - 8px),' +
    Math.min(y + 18, innerHeight - 66) + 'px)';
  const target = targetAt(x, y);
  const old = pan.target;
  if (target?.label === old?.label && target?.after === old?.after && target?.index === old?.index && target?.col === old?.col) return;
  clearTarget();
  pan.target = target;
  if (pan.collection) {
    target?.label.classList.add(target.after ? 'insert-after' : 'insert-before');
    return;
  }
  ghost.querySelector('small').textContent = target ? (target.path ? folderLabel(target.path) : 'Root') : '';
  if (!target) return;
  target.label?.classList.add('destination');
  if (target.index === undefined) return;
  target.prev?.classList.add('shift-left');
  target.next?.classList.add('shift-right');
  marker.style.left = target.col * pitch - gap / 2 + 'px';
  marker.style.top = target.index * rowPitch() + 'px';
  marker.hidden = false;
}

function cancelDrag() {
  if (!pan) return;
  const { id, frame, capture } = pan;
  cancelAnimationFrame(frame);
  clearTarget();
  pan.collection?.classList.remove('moving');
  ghost.hidden = true;
  pan = null;
  viewport.classList.remove('panning', 'sorting');
  if (capture.hasPointerCapture(id)) capture.releasePointerCapture(id);
}
viewport.onpointerdown = event => {
  if (pan || event.button || !event.isPrimary || event.target.closest('input') || (galleryView && !space)) return;
  const tile = space ? null : event.target.closest('.tile');
  if (tile) {
    event.preventDefault();
    tile.button.focus({ preventScroll: true });
    if (!tile.button.contains(event.target)) return select(tile, event);
    if (movingFiles) return;
  }
  const capture = tile?.button ?? viewport;
  capture.setPointerCapture(event.pointerId);
  pan = { tile, capture, id: event.pointerId, startX: event.clientX, startY: event.clientY,
    left: viewport.scrollLeft, top: viewport.scrollTop };
};
sideFolders.onpointerdown = event => {
  const capture = event.target.closest('[data-folder]');
  if (!capture || pan || event.button || !event.isPrimary || collections.size < 2) return;
  capture.setPointerCapture(event.pointerId);
  pan = { collection: capture.parentElement, capture, id: event.pointerId, startX: event.clientX, startY: event.clientY };
};
sideFolders.onpointermove = viewport.onpointermove = event => {
  if (event.pointerId !== pan?.id) return;
  const { collection, tile } = pan;
  if (!tile && !collection && event.pointerType === 'touch') return;
  const dx = event.clientX - pan.startX, dy = event.clientY - pan.startY;
  if (!pan.moved) {
    if (Math.hypot(dx, dy) < 4) return;
    pan.moved = true;
    if (collection) {
      // Capture the release on the list so a drag never opens the folder.
      pan.capture = sideFolders;
      sideFolders.setPointerCapture(pan.id);
      const first = sideFolders.firstElementChild;
      pan.step = first.nextElementSibling.offsetTop - first.offsetTop;
      collection.classList.add('moving');
    } else {
      viewport.classList.add(tile ? 'sorting' : 'panning');
      if (tile && !selectionSet.has(tile)) select(tile, event);
    }
    if (tile || collection) {
      pan.bounds = viewport.getBoundingClientRect();
      pan.panelEdge = panelEdge();
      pan.sideBounds = sideFolders.getBoundingClientRect();
      ghost.querySelector('span').textContent = tile ? tile.asset.title : collection.querySelector('span').textContent;
      ghost.querySelector('b').textContent = tile && selectionSet.size > 1 ? selectionSet.size : '';
      ghost.querySelector('small').textContent = '';
      ghost.hidden = false;
    }
  }
  if (!tile && !collection) return viewport.scrollTo(pan.left - dx, pan.top - dy);
  pan.x = event.clientX;
  pan.y = event.clientY;
  if (!pan.frame) pan.frame = requestAnimationFrame(dragFrame);
};
sideFolders.onpointerup = viewport.onpointerup = event => {
  if (event.pointerId !== pan?.id) return;
  const { tile, collection, moved } = pan;
  const target = moved && (tile || collection) && targetAt(event.clientX, event.clientY);
  cancelDrag();
  if (collection) return target && reorderFolder(collection, target);
  if (!moved && !space) select(tile, event);
  if (target) drop(target);
};
sideFolders.onlostpointercapture = viewport.onlostpointercapture = event => {
  if (event.pointerId === pan?.id && event.target === pan.capture) cancelDrag();
};

// Keep the selected frame in place. A saved gallery view means Preview is open.
function setView(single) {
  if (single === !!galleryView || (single && selectionSet.size !== 1)) return;
  const next = single ? { left: 0, top: 0, zoom: 100 } : galleryView;
  galleryView = single ? camera() : null;
  main.classList.toggle('expanded', single);
  // The selected tile can stay intersecting across both views.
  if (stopped) syncHTML();
  preview.title = single ? 'Back to gallery (Esc)' : 'Preview (' + mod + '+V)';
  preview.querySelector('use').setAttribute('href', single ? '#grid' : '#expand');
  applyView(next);
  animate(viewport, [{ opacity: .55, transform: 'scale(' + (single ? .985 : 1.015) + ')' },
    { opacity: 1, transform: 'none' }], 165);
  if (single) viewport.focus({ preventScroll: true });
}

function focusGallery() {
  setView(false);
  (selected?.button ?? viewport).focus({ preventScroll: true });
}
function togglePreview() {
  if (galleryView) focusGallery();
  else setView(true);
}

function move(direction, extend = false) {
  if (!visible.length) return;
  const delta = direction === 'Left' || direction === 'Up' ? -1 : 1;
  if (galleryView) {
    if (direction === 'Left' || direction === 'Right') select(visible[(selected.index + delta + visible.length) % visible.length]);
    return;
  }
  let next = visible[0];
  if (selected) {
    if (direction === 'Left' || direction === 'Right') next = visible[selected.index + delta];
    else {
      let i = selected.row + delta;
      while (rows[i] && !rows[i].items.length) i += delta;
      const items = rows[i]?.items;
      next = items?.[Math.min(items.length - 1, selected.col)];
    }
  }
  if (!next) return;
  select(next, { shiftKey: extend });
  focusGallery();
  next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
$('#prev').onclick = () => move('Left');
$('#next').onclick = () => move('Right');
$('#cursor').onclick = focusGallery;
preview.onclick = togglePreview;

gallery.onclick = event => {
  if (!event.detail && !galleryView && event.target.closest('.caption')) select(event.target.closest('.tile'), event);
};
gallery.ondblclick = event => {
  if (galleryView || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (stopped && event.target.matches('.art.html')) return setView(true);
  const caption = event.target.closest('.caption');
  if (caption && folder !== trash) renameAsset(caption.parentElement);
};

window.onmessage = ({ origin, source, data }) => {
  if (origin !== 'null' || !source || pan || guide.open || svgExport.open) return;
  const active = document.activeElement;
  if (data?.zoom && [data.deltaY, data.clientX, data.clientY].every(Number.isFinite)) {
    const frame = gallery.querySelector('iframe:hover');
    if (frame?.contentWindow !== source) return;
    const rect = frame.getBoundingClientRect();
    wheelZoom(data, rect.left + data.clientX * zoom / 100, rect.top + data.clientY * zoom / 100);
  } else if (data?.select && !galleryView) {
    const frame = active?.contentWindow === source ? active : gallery.querySelector('iframe:hover');
    if (frame?.contentWindow === source) select(frame.closest('.tile'), data);
  } else if (active?.contentWindow === source && selected?.contains(active)) {
    if (data === 'toggle-preview') togglePreview();
    if (data === 'back-to-grid') galleryView ? focusGallery() : select(null);
  }
};

function showSidebar(open) {
  if (open === !sidebar.hidden) return;
  sidebar.hidden = !open;
  menu.ariaExpanded = open;
  remember();
}

function editName(row, from, label, save) {
  const input = document.createElement('input');
  input.setAttribute('aria-label', label);
  input.value = from;
  if (!from) input.placeholder = label;
  row.append(input);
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
  editName(tile, asset.title, 'Asset name', async value => {
    const title = value.toLowerCase().endsWith('.' + asset.format)
      ? value.slice(0, -asset.format.length - 1).trim() : value;
    if (title === asset.title) return;
    try {
      const response = await fetch(asset.url, { method: 'PATCH', headers: { 'X-Asset-Title': encodeURIComponent(title) } });
      if (response.status === 400) return notify('Invalid asset name');
      if (response.status === 409) return notify('File changed or name already in use');
      if (!response.ok) throw new Error();
      const path = await response.json();
      renameInOrder(asset.path, path, tile.folder);
      if (path !== asset.path && (!selected || selected === tile)) selectPaths([path]);
    } catch { notify('Could not rename asset'); }
  });
}

function editFolder(row, from = '') {
  const prefix = from.slice(0, from.lastIndexOf('/') + 1);
  editName(row, from.slice(prefix.length), from ? 'Folder name' : 'New folder name', async to => {
    try {
      const url = from ? 'rename?' + new URLSearchParams({ from, to }) : 'folders?' + new URLSearchParams({ to });
      const response = await fetch(url, { method: 'POST' });
      if (response.status === 409) return notify(from ? 'Folder changed or name already in use' : 'Name already in use');
      if (response.status === 400) return notify('Invalid folder name');
      if (!response.ok) throw new Error();
      if (from) renameInOrder(from, prefix + to, from, prefix + to);
      else openFolder(to);
    } catch {
      notify(from ? 'Could not rename folder' : 'Could not create folder');
    }
  });
}
$('#new-folder').onclick = () => {
  showSidebar(true);
  editFolder($('#draft'));
};
menu.onclick = () => showSidebar(sidebar.hidden);
$('#help').onclick = () => guide.showModal();
search.oninput = () => {
  if (!searchView) searchView = galleryView ?? camera();
  filter(true);
  applyView(search.value ? initialView(zoom) : searchView);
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
  markFolder();
  ranks = loadOrder();
  searchView = null;
  search.value = '';
  filter();
  restoreView(zoom);
}

let feedbackTimer;
function notify(message) {
  const feedback = $('#feedback');
  feedback.textContent = message;
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => { feedback.textContent = ''; }, 2500);
}

async function changeFolderTrash(button, path, restoring = false) {
  if (!restoring && !confirm(`Move “${path}” to Trash? This includes all subfolders and files, even those not shown in Assets Studio.`)) return;
  button.disabled = true;
  try {
    const response = await fetch('trash-folder?' + new URLSearchParams({ path }), { method: restoring ? 'POST' : 'DELETE' });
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
  try {
    for (const url of urls) {
      const response = await fetch(url, { method });
      if (response.status === 409) return notify('Files changed. Please try again.');
      if (!response.ok) throw new Error();
    }
    notify(restoring ? 'Restored to library' : button === emptyTrash ? 'Trash emptied' : 'Moved to Trash');
  } catch {
    notify(restoring ? 'Could not restore selection' : button === emptyTrash ? 'Could not empty Trash' : 'Could not move to Trash');
  } finally {
    button.ariaBusy = false;
    button.disabled = button === emptyTrash && !(trashCount || deletedFolders.childElementCount);
  }
}
remove.onclick = restore.onclick = ({ currentTarget }) => {
  changeTrash(currentTarget, [...selectionSet].map(tile => tile.asset.url));
};
emptyTrash.onclick = () => {
  const folders = deletedFolders.childElementCount;
  const items = [];
  if (trashCount) items.push(trashCount === 1 ? '1 asset' : trashCount + ' assets');
  if (folders) items.push((folders === 1 ? '1 folder' : folders + ' folders') + ' with all contents');
  if (confirm(`Permanently delete ${items.join(' and ')} from Trash? This cannot be undone.`)) {
    changeTrash(emptyTrash, ['trash?count=' + trashCount + (folders ? '&folders=' + deletedFolders.dataset.revision : '')]);
  }
};

async function sourceText(asset) {
  const response = await fetch(asset.url);
  if (!response.ok) throw new Error();
  return response.text();
}

async function copy(paths) {
  try {
    let text;
    if (paths) text = paths.map(path => library + path).join('\n');
    else if (selectionSet.size === 1) text = await sourceText(selected.asset);
    else {
      const parts = [];
      for (const { asset } of selectionInOrder()) {
        parts.push('--- ' + library + asset.path + ' ---\n' + await sourceText(asset));
      }
      text = parts.join('\n\n');
    }
    await navigator.clipboard.writeText(text);
    notify(paths ? (paths.length > 1 ? 'Paths copied' : 'Path copied') : 'Code copied');
  } catch {
    notify('Could not copy to the clipboard');
  }
}
selection.onclick = () => copy(selected ? selectionInOrder().map(tile => tile.title) : [folder && folder + '/']);
$('#copy').onclick = () => copy();
downloadButton.onclick = async () => {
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
  } catch { notify('Could not check SVG support'); }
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
      return notify('Open in Preview or press Play to capture a PNG');
    }
    notify(save ? 'Could not save ' + format.toUpperCase() : 'Could not copy. Try downloading instead.');
  }
};

function spaceMode(active) {
  space = active;
  viewport.classList.toggle('hand', active);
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
  if (guide.open || svgExport.open || formats.matches(':popover-open') || supportLinks.matches(':popover-open') ||
      event.isComposing || event.altKey || (code === 'Space' && target.id === 'support') ||
      target.isContentEditable || target.matches('input:not([type=radio]), textarea, select')) return;
  const command = event.ctrlKey || event.metaKey;
  const letter = key.toLowerCase();
  const run = (action, repeat = false) => {
    event.preventDefault();
    if (!event.repeat || repeat) action();
  };
  if (key === 'Escape') return run(() => {
    if (pan) cancelDrag();
    else if (space) spaceMode(false);
    else if (galleryView) focusGallery();
    else select(null);
  });
  if (pan) return;
  if (command) {
    if (key === '+' || key === '=') return run(() => zoomBy(1), true);
    if (key === '-') return run(() => zoomBy(-1), true);
    if (key === '0') return run(() => zoomTo(100));
    if (letter === 'c' && shiftKey) return run(selection.onclick);
    if (letter === 'n' && shiftKey) return run($('#new-folder').onclick);
    if (shiftKey) return;
    if (letter === 'v') return run(togglePreview);
    if (letter === 'a') return run(() => {
      setView(false);
      pendingSelection = null;
      anchor = visible[0];
      updateSelection(new Set(visible), selected ?? anchor);
    });
    if (letter === 'c' && selected) return run(() => copy());
    if (letter === 'd' && selected) return run(() => downloadButton.click());
    return;
  }
  if (code === 'Space') return run(() => spaceMode(true));
  if (key.startsWith('Arrow') && target.type !== 'radio') return run(() => move(key.slice(5), shiftKey), true);
  if (shiftKey && (code === 'Digit1' || key === '1')) return run(() => fit());
  if (shiftKey && (code === 'Digit2' || key === '2') && selected) return run(() => fit(selectionSet));
  if (key === 'Enter' && event.repeat) return event.preventDefault();
  if (key === 'Delete') {
    if (selected && folder !== trash) return run(() => remove.click());
    if (target.matches('#folders [data-folder]')) return run(() => target.parentElement.querySelector('.remove-folder').click());
  }
  if (key === 'F2' && folder !== trash) return run(() => {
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
  if (letter === 'v') return run(focusGallery);
  if (key === '/') return run(() => {
    showSidebar(true);
    search.select();
  });
};
