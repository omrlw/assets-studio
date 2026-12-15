import { readPreference, writePreference, readWorkspace, validateWorkspace, preferenceChanges, applyPreferences } from './portability.js';
import { editNote, renderNote } from './notes.js';
import { undo, redo, replaying, record, replayOperation, changes, mutate, recordFiles } from './history.js';
import { arrangeComparison, freezeVariant, syncReading } from './comparison.js';
import { canvasType, connectClipboard, sharedSelection, artSize, capture, visualDialog, extractParts, importFile, writeImage, sourceDigest, validateMarkup } from './clipboard.js';
import { promptText, noteLinks, previewPrompt, draftKey, referenceBuilder, designProperties, contextText, distinct, variationPrompt, exampleBrief, examplePrompt, designInstructions } from './context.js';
import { element, button, dialog, popupMenu, positionPopover, presentation, historyPanel, renderExplorer, renderSections, parentPath, drawMarks } from './workspace.js';
import { adaptiveRenderer, activate } from './rendering.js';
import { caption as captionHeight, bounds, overlaps, settle, snap, pack, bottom, spatialIndex } from './geometry.js';
import { readNote, writeNote, describe } from './annotations.js';

const $ = selector => document.querySelector(selector);
const clone = id => document.getElementById(id).content.firstElementChild.cloneNode(true);
const main = $('main');
const viewport = $('#viewport');
const canvas = $('#canvas');
const gallery = $('#gallery');
const sections = $('#sections');
const layoutButton = $('#layout');
const noteButton = $('#note');
const pins = $('#pins');
const editor = $('#note-editor');
const search = $('#search');
const preview = $('#preview');
const playback = $('#playback');
const selection = $('#selection');
const sidebar = $('#sidebar');
const sideFolders = $('#folders');
const menu = $('#menu');
const allAssets = $('[data-folder=""]');
const trashButton = $('[data-folder=".trash"]');
const guide = $('#guide');
const svgExport = $('#svg-export');
const formats = $('#formats-list');
const downloadButton = $('#download');
const emptyTrash = $('#empty-trash');
const deletedFolders = $('#deleted-folders');
const backgrounds = $('#backgrounds');
const compareButton = $('#compare');
const arrangeButton = $('#arrange');
const formatsButton = $('#formats');
const copyButton = $('#copy');
const aiTools = $('#ai-tools');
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
let visible = [];
let selectionSet = new Set();
let selected = null;
let anchor = null;
let folder = '';
let galleryView = null;
let stopped = false;
let searchView;
let zoom = 100;
let pan;
let space = false;
let ranks = new Map();
let groups = [],
  expanded = new Set(),
  collapsed = new Set(),
  folderOrder = [];
let filesByFolder = new Map();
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
const gap = 32;
let sizes = new Map();
// In the narrow chat layout the explorer overlays the board.
const sidebarEdge = () => sidebar.hidden ? 0 : sidebar.offsetLeft + sidebar.offsetWidth;
const narrow = 850;
const panelEdge = () => width <= narrow || galleryView ? 0 : sidebarEdge();
const initialView = (zoom = 100) => ({ left: -gap - panelEdge(), top: -18, zoom });
const rowGap = () => (folder ? gap : 40);
const folderOf = path => path.startsWith(trash + '/') ? trash : parentPath(path);
const folderLabel = path => path.split('/').map(part =>
  part.replace(/^\d+[-_]/, '').replace(/[-_]/g, ' ').trim() || part
).join(' / ');
const isNote = tile => tile?.asset.format === 'md';

const device = $('#device');
const compareMode = $('#comparison');
const syncScroll = $('#sync-scroll');
const custom = $('#custom-width');
const copyAI = $('#copy-ai');
const outline = $('#outline');
const hoverBox = $('#hover-box');
const toolButtons = [...document.querySelectorAll('.tools button[aria-keyshortcuts]')];
let comparison, tool = 'cursor';
let designWidth, designHeight;
let region,
  hoverFrame,
  sequence = 0;
const isHand = () => space || tool === 'hand';
const extendsSelection = e => e.ctrlKey || e.metaKey || e.shiftKey;
const picking = () => ['select', 'note'].includes(tool) && !space && !pan?.middle;
const frameWindow = (tile = selected) => tile?.art.firstElementChild?.contentWindow;
async function inspect(action, detail, tile = selected) {
  const frame = tile?.art.firstElementChild;
  if (!frame?.contentWindow) return;
  if (frame.onload) {
    if (!['pick', 'scroll', 'reveal'].includes(action)) return;
    frame.addEventListener('load', () => {
      if (frame.isConnected && (!detail?.seq || detail.seq === sequence)) inspect(action, detail, tile);
    }, { once: true });
    return;
  }
  if (!frame.focused && action !== 'restore') {
    try { await activate(frame); } catch { return notify('Inspector unavailable'); }
  }
  frame.contentWindow?.postMessage({ inspect: action, ...detail }, '*');
}
function visual(tile) {
  if (tile.asset.image) return 1;
  if (!galleryView) return tile.scale;
  return comparison?.widths.has(tile) ? Number(tile.style.getPropertyValue('--factor')) || 1 : 1;
}
let picks = [], pendingPick;
function chooseTool(next) {
  tool = main.dataset.tool = next;
  for (const button of toolButtons) button.ariaPressed = button.id === tool;
  viewport.classList.toggle('hand', isHand());
  clearReference();
  renderer.schedule();
  viewport.focus({ preventScroll: true });
  saveSoon();
}
function clearReference() {
  if (picks.length && selected?.art.firstElementChild?.focused) inspect('clear');
  pendingPick = region = null;
  sequence++;
  cancelAnimationFrame(hoverFrame);
  paintPicks(picks.length ? [] : picks);
  if (deferred.length || measured.size) resumeUpdates();
}
const validRect = r => r && [r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width >= 0 && r.height >= 0;
function showBox(box, rect, tile, name) {
  box.hidden = !validRect(rect);
  if (box.hidden) return;
  if (box.parentElement !== tile) tile.append(box);
  const scale = visual(tile);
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
function regionLink(tile, { x, y, width, height }) {
  const left = Math.round(x + (tile.reading?.x ?? 0));
  const top = Math.round(y + (tile.reading?.y ?? 0));
  return {
    region: 'x=' + left + ' y=' + top + ' w=' + Math.round(width) + ' h=' + Math.round(height),
    viewport: artSize(tile).join('x')
  };
}
const extraOutlines = [];
function paintPicks(next = picks) {
  if (next !== picks) {
    picks = next;
    updateSelectionTools();
  }
  outline.hidden = hoverBox.hidden = true;
  while (extraOutlines.length > Math.max(0, picks.length - 1)) extraOutlines.pop().remove();
  picks.forEach(({ rect, tag }, i) => {
    const box = i === picks.length - 1 ? outline : (extraOutlines[i] ??= element('div', null, 'extra-outline'));
    showBox(box, rect, selected, tag);
  });
}
function lockPick(pick) {
  const { event, menuPoint } = pendingPick ?? {};
  const key = describe(pick.link);
  const next = event && extendsSelection(event) ? picks.filter(p => describe(p.link) !== key) : [];
  next.push(pick);
  paintPicks(next);
  pendingPick = null;
  if (event && tool === 'note') openNote(undefined, event);
  else if (menuPoint) contextFor(selected, ...menuPoint);
}
viewport.addEventListener('pointermove', event => {
  if (pan) return;
  if (!galleryView) {
    pointer ??= {};
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  }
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
viewport.addEventListener('pointerover', event => {
  if (pan) return;
  const tile = event.target.closest('.tile');
  if (tile) handles(tile);
  if (!isHand()) renderer.prioritize(event.target.closest('.art')?.parentElement);
});
viewport.onpointerleave = () => {
  pointer = null;
  renderer.prioritize(null);
  hoverBox.hidden = true;
  cancelAnimationFrame(hoverFrame);
};
viewport.addEventListener('pointerup', event => {
  if (!region || region.id !== event.pointerId) return;
  const end = point(event);
  const rect = !region.scrolling && regionBox(end);
  region = null;
  resumeUpdates();
  if (!rect) return;
  pendingPick = { event };
  if ((Math.min(rect.width, rect.height) * visual(selected) * zoom) / 100 < 4) {
    outline.hidden = true;
    if (frameWindow()) return inspect('pick', { ...end, seq: ++sequence });
    pendingPick = null;
    if (tool === 'note') openNote(undefined, event);
    else if (stopped && !selected.asset.image) notify('Play to select an element, or drag to select a region');
    return;
  }
  lockPick({ link: regionLink(selected, rect), rect, tag: 'Region' });
});
viewport.onpointercancel = () => {
  if (region) clearReference();
  cancelDrag();
};
function focusMessage(data, tile) {
  const { reading, rect, inspect: action, results } = data;
  if (Array.isArray(data.anchors)) {
    if (data.generation === tile.anchorGeneration) updatePins(tile, data.anchors);
    return;
  }
  if (reading && Number.isFinite(reading.x) && Number.isFinite(reading.y)) {
    const { x, y } = reading;
    const dx = (tile.reading?.x ?? 0) - x, dy = (tile.reading?.y ?? 0) - y;
    tile.reading = { x, y };
    if ((dx || dy) && comparison && syncScroll.ariaPressed === 'true' && tile.art.matches(':hover'))
      syncReading(comparison, tile, comparison.visible);
    hoverBox.hidden = true;
    if (tile.anchors?.some(a => a.link.region)) updatePins(tile);
    if (tile !== selected || !picks.length) return;
    for (const pick of picks) {
      pick.rect.x += dx;
      pick.rect.y += dy;
    }
    if (validRect(rect) && picks.at(-1).link.target) picks.at(-1).rect = rect;
    return paintPicks();
  }
  if (!picking() || data.seq !== sequence || region) return;
  const tag = String(data.tag || '').slice(0, 32);
  if (action === 'hover') {
    if (tile.art.matches(':hover')) showBox(hoverBox, rect, tile, tag);
    return;
  }
  if (tile !== selected) return;
  if (action === 'properties' && Array.isArray(data.values) && picks.at(-1)?.link.target) {
    if (!data.values.length) return notify('Target unavailable');
    const values = data.values.slice(0, 120).filter(pair => Array.isArray(pair) && pair.length === 2 &&
      pair.every(v => typeof v === 'string' && v.length <= 320));
    return designProperties(values, selectionLinks().at(-1), copyReference, addReferences);
  }
  if (action === 'restored' && Array.isArray(results)) {
    paintPicks(picks.flatMap((pick, i) => {
      if (!pick.link.target) return pick;
      const found = results[i];
      if (!validRect(found?.rect)) return [];
      const target = String(found.target || pick.link.target).slice(0, 240);
      return { ...pick, rect: found.rect, link: { ...pick.link, target, text: String(found.text ?? '').slice(0, 56) } };
    }));
    if (!picks.length) notify('Target unavailable');
  } else if (action === 'missing') {
    clearReference();
    notify('Target unavailable');
  } else if (action === 'pick' && validRect(rect) && typeof data.target === 'string') {
    const link = data.target
      ? { target: data.target.slice(0, 240), tag, text: String(data.text || '').slice(0, 64) }
      : regionLink(tile, rect);
    lockPick({ link, rect, tag });
  }
}

function layoutView() {
  const requested = device.value === 'custom' ? custom.valueAsNumber : Number(device.value);
  let scale;
  if (comparison) {
    const manual = galleryView.manualZoom ? zoom : null;
    ({ designWidth, designHeight, scale } = arrangeComparison(comparison, selected, width, height, requested, manual));
  } else {
    clearReference();
    const available = Math.max(1, width - 24);
    designWidth = requested || available;
    const natural = Math.min(1, available / designWidth);
    designHeight = Math.min(4096, Math.max(1, Math.floor((height - 12) / natural)));
    scale = galleryView.manualZoom ? zoom / 100 : natural;
  }
  gallery.style.setProperty('--device-width', designWidth + 'px');
  gallery.style.setProperty('--device-height', designHeight + 'px');
  const top = comparison ? (designHeight * scale - height) / 2 : 0;
  applyView({ left: (designWidth * scale - width) / 2, top, zoom: scale * 100 });
  // A fitted page is entirely visible. Mount both sides before the first comparison paint.
  if (comparison && !galleryView.manualZoom) for (const tile of comparison.visible) onscreen.add(tile.art);
  renderer.refresh();
}
function fitView() {
  galleryView.manualZoom = false;
  layoutView();
}
device.onchange = custom.onchange = () => {
  custom.hidden = device.value !== 'custom';
  custom.value = Math.min(4096, Math.max(160, Math.round(custom.valueAsNumber || 1024)));
  fitView();
  if (!custom.hidden && document.activeElement === device) custom.select();
  else viewport.focus({ preventScroll: true });
};
function designLink() {
  const hash = galleryView && !comparison && selected ? '#' + encodeURIComponent(selected.title) : '';
  history.replaceState(null, '', location.pathname + hash);
}
function openLink() {
  if (!location.hash) return setView();
  let tile;
  try {
    tile = tiles.get(decodeURIComponent(location.hash.slice(1)));
  } catch {}
  if (!tile || isNote(tile)) return notify('Design unavailable');
  if (tile.hidden) openFolder(tile.folder);
  setView(tile);
}
window.onhashchange = openLink;

function animate(element, frames, duration = 150) {
  if (!reducedMotion.matches) return element.animate(frames, { duration, easing: 'cubic-bezier(.2,.75,.25,1)' });
}

function normalize(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[-_]/g, ' ');
}

function canvasCenter() {
  const { left, top } = camera();
  return { x: (left + (width + panelEdge()) / 2) * 100 / zoom, y: (top + height / 2) * 100 / zoom };
}
const renderer = adaptiveRenderer(() => ({
  selected, selection: selectionSet, zoom, paused: stopped, expanded: !!galleryView, inspecting: picking(), center: canvasCenter
}), syncArt, releaseArt, showMedia);
const { onscreen, stills, lightweight } = renderer;
const previewFrames = new WeakMap();

function handles(tile) {
  if (galleryView || tile.flags.size || tile.querySelector('[data-resize]')) return;
  tile.append($('#resize-handles').content.cloneNode(true));
}
function releaseArt(art) {
  renderer.cancel(art);
  clearTimeout(art.loadTimer);
  if (art.firstChild) art.replaceChildren();
  art.parentElement?.querySelectorAll('.pin,[data-resize]').forEach(node => {
    if (node !== pan?.capture && node !== document.activeElement) node.remove();
  });
}

function syncArt(art, reload = false) {
  const tile = art.parentElement;
  const outsideView = galleryView && (comparison ? !comparison.visible.has(tile) : tile !== selected);
  if (!tile || tile.hidden || presenting || document.hidden || outsideView) {
    return releaseArt(art);
  }
  if (reload) {
    releaseArt(art);
    art.failed = null;
  }
  if (selectionSet.has(tile)) handles(tile);
  if (tile.asset.format === 'md') {
    if (!art.firstChild) renderNote(art, tile.note ?? readNote(tile.asset.excerpt || ''));
    return;
  }
  if (tile.anchors?.length && pins.ariaPressed === 'true' && !tile.querySelector('.pin')) refreshPins(tile);
  if (comparison?.paused && art.firstElementChild?.comparisonStill) return;
  if (!galleryView && art.firstElementChild?.comparisonStill) art.replaceChildren();
  const live = galleryView || renderer.active.has(art);
  if (!live && (tile.asset.format === 'html' || tile.asset.liveSVG)) return lightweight(art);
  renderer.cancel(art);
  showMedia(tile, !!live && !tile.asset.image);
  if (comparison?.paused) freezeVariant(tile, comparison, notify);
}

function syncFrameMode(frame, tile) {
  const canvasMode = !galleryView;
  const autoFit = canvasMode && !tile.manual && !tile.flags.size;
  if (frame.canvasMode === canvasMode && frame.autoFit === autoFit) return;
  frame.canvasMode = canvasMode;
  frame.autoFit = autoFit;
  frame.contentWindow.postMessage({
    canvasMode, autoFit, measure: autoFit && tile.measuredURL !== tile.asset.url, paused: !!comparison?.paused
  }, '*');
}
function showMedia(tile, live) {
  const { art, asset } = tile;
  const { name, url } = asset;
  const current = art.firstElementChild;
  const tabIndex = tool === 'cursor' ? 0 : -1;
  if (current?.localName === (live ? 'iframe' : 'img') && current.asset === asset) {
    if (live) {
      if (current.tabIndex !== tabIndex) current.tabIndex = tabIndex;
      if (!current.onload) syncFrameMode(current, tile);
      if (!current.onload && (galleryView || tile.anchors?.length || (picking() && renderer.target === tile)))
        activate(current).catch(() => notify('Inspector unavailable'));
    }
    return;
  }
  clearTimeout(art.loadTimer);
  const media = clone(live ? 'html' : 'svg');
  media.asset = asset;
  media.focused = live && (!!galleryView || (picking() && (tile === renderer.target || tile === selected)) || !!tile.anchors?.length || asset.format === 'svg');
  if (live) {
    media.tabIndex = tabIndex;
    art.failed = null;
    media.title = name;
    art.loadTimer = setTimeout(() => {
      if (!media.isConnected || tile.asset !== asset) return;
      reportIssue(tile, { type: 'Resource', message: 'Preview is slow to load. Recheck to retry.', warning: true });
      if (!galleryView && !renderer.active.has(art)) {
        media.remove();
        lightweight(art);
      }
    }, 10000);
    media.onload = () => {
      clearTimeout(art.loadTimer);
      media.onload = null;
      if (!media.isConnected || tile.asset !== asset) return;
      art.querySelector('canvas')?.remove();
      syncFrameMode(media, tile);
      if (tile.reading) inspect('restore', tile.reading, tile);
      if (tile === selected && picks.length && !pendingPick) inspect('restorePicks', { links: picks.map(p => p.link), seq: ++sequence });
      if (tile.anchors?.length) refreshPins(tile);
      revealTarget(tile);
      if (comparison?.paused) freezeVariant(tile, comparison, notify);
      if (!galleryView && !renderer.active.has(art) && !art.abort) lightweight(art);
    };
  } else {
    media.onload = () => {
      if (!media.isConnected) return;
      const [w, h] = asset.dimensions ?? [media.naturalWidth, media.naturalHeight];
      naturalSize(tile, w, h);
    };
    media.onerror = () => {
      if (!media.isConnected) return;
      tile.classList.add('invalid');
      reportIssue(tile, { type: 'Image', message: 'Invalid or unreadable ' + asset.format.toUpperCase() });
    };
  }
  media.src = media.focused ? url + '&focus' : live ? url + '&run' : url;
  if (live && current?.localName === 'canvas' && current.asset === asset && !galleryView) art.prepend(media);
  else art.replaceChildren(media);
  if (live) previewFrames.set(media.contentWindow, art);
}

function setPlayback(stop) {
  stopped = stop;
  if (stop) for (const art of onscreen) renderer.cancel(art);
  main.classList.toggle('stopped', stopped);
  updatePlayback();
  renderer.refresh();
}
function updatePlayback() {
  const paused = comparison ? !!comparison.paused : stopped;
  playback.ariaPressed = paused;
  playback.title = playback.ariaLabel = (paused ? 'Play' : 'Pause') + (comparison ? ' comparison' : ' live previews in Canvas');
}
playback.onclick = () => {
  if (comparison) return pauseComparison();
  setPlayback(!stopped);
  remember();
};

document.onvisibilitychange = () => {
  if (document.hidden) {
    if (pan) cancelDrag();
    if (region || pendingPick) clearReference();
    renderer.suspend();
  } else {
    resumeUpdates();
    renderer.schedule();
  }
};

function createTile(asset, temporary = false) {
  const { path, format } = asset;
  const tile = clone('asset');
  tile.title = path;
  tile.asset = asset;
  if (asset.dimensions) {
    const [w, h] = asset.dimensions;
    const ratio = Math.min(1, 520 / w, 560 / h);
    tile.natural = [Math.max(minWidth, Math.round(w * ratio)), Math.max(minHeight, Math.round(h * ratio)), 1];
  }
  restoreSize(tile);
  tile.folder = folderOf(path);
  tile.button = tile.querySelector('button');
  tile.button.title = path + ' · Drag to move · Double-click to rename (F2)';
  tile.button.querySelector('small').textContent = folderLabel(tile.folder) || 'Root';
  tile.label = tile.button.querySelector('span');
  tile.art = tile.querySelector('.art');
  tile.art.dataset.kind = format.toUpperCase();
  if (format === 'html') tile.art.classList.add('html');
  tile.querySelector('use').setAttribute('href', fileIcon(asset));
  if (flags.has(path)) applyFlags(tile);
  else tile.flags = {};
  if (temporary) renderer.observer.observe(tile.art);
  else {
    tiles.set(path, tile);
    tile.hidden = true;
  }
  return tile;
}

function updateFolders(added, folders = collections.keys()) {
  // Insert only new nodes to preserve iframe state and keyboard focus.
  if (added) {
    let next = gallery.firstElementChild;
    for (const tile of [...tiles.values()].sort((a, b) => order.compare(a.title, b.title))) {
      if (!tile.isConnected) gallery.insertBefore(tile, next);
      next = tile.nextElementSibling;
    }
  }
  filesByFolder = Map.groupBy(gallery.children, tile => tile.revision ? undefined : tile.folder);
  filesByFolder.delete(undefined);
  const paths = new Set(folders);
  for (const path of filesByFolder.keys()) if (path && path !== trash) paths.add(path);
  const trashCount = filesByFolder.get(trash)?.length ?? 0;
  emptyTrash.disabled = !(trashCount || deletedFolders.childElementCount);
  for (const [path, button] of collections) {
    if (paths.has(path)) continue;
    button.remove();
    collections.delete(path);
  }
  for (const path of paths) {
    const count = filesByFolder.get(path)?.length ?? 0;
    let row = collections.get(path);
    if (!row) {
      row = clone('collection');
      const button = row.querySelector('button');
      button.dataset.folder = path;
      button.title = path + ' · Drag to reorder · Double-click to rename (F2)';
      button.querySelector('span').textContent = path.split('/').at(-1);
      row.querySelector('.disclosure').ariaLabel = 'Toggle ' + path;
      const copyPath = row.querySelector('.copy-path');
      copyPath.title = copyPath.ariaLabel = 'Copy path (' + mod + '+Shift+C) · ' + library + path + '/';
      const discard = row.querySelector('.remove-folder');
      discard.title = discard.ariaLabel = 'Move folder to Trash (Delete) · ' + path;
      collections.set(path, row);
    }
    const label = row.querySelector('small');
    if (label.textContent !== String(count)) label.textContent = count;
  }
  renderTree();
  allAssets.querySelector('small').textContent = tiles.size - trashCount;
}

function toggleFolder(path, onCanvas = false) {
  const paths = onCanvas ? collapsed : expanded;
  if (!paths.delete(path)) paths.add(path);
  if (onCanvas) filter();
  else renderTree();
  saveSoon();
}

function expandTo(path) {
  const before = expanded.size;
  for (let p = path; p; p = parentPath(p)) expanded.add(p);
  return expanded.size !== before;
}
function renderTree() {
  folderOrder = renderExplorer(sideFolders, collections, filesByFolder, expanded, new Map(readPreference(folderKey)), order.compare);
}
function locate(tile, event = {}) {
  if (!tile?.isConnected) return;
  if (tile.hidden && tile.note?.links.some(targetOf)) return locateNote(tile);
  setView();
  if (tile.hidden || search.value) openFolder(tile.folder);
  if (width <= narrow) showSidebar(false);
  select(tile, event);
  const edge = panelEdge(), scale = zoom / 100;
  const view = camera();
  if (tile.w * scale > width - edge - 32 || (tile.h + captionHeight) * scale > height - 32) fit([tile]);
  else if (tile.x * scale < view.left + edge || tile.y * scale < view.top ||
      (tile.x + tile.w) * scale > view.left + width || bottom(tile) * scale > view.top + height)
    centerOn(tile, scale);
}
sideFolders.ondblclick = event => {
  const folderButton = event.target.closest('[data-folder]');
  if (folderButton) editFolder(folderButton.dataset.folder);
  else if (event.target.closest('.tree-file')) togglePreview();
};
sideFolders.ondragstart = event => {
  const row = event.target.closest('.tree-file');
  if (!row) return;
  if (row.ariaPressed !== 'true') locate(tiles.get(row.title), event);
  event.dataTransfer.setData('application/x-canvas-move', location.pathname);
  event.dataTransfer.effectAllowed = 'move';
  sidebar.classList.add('receiving');
};
sideFolders.ondragend = () => sidebar.classList.remove('receiving');
sidebar.ondragover = sections.ondragover = e => {
  const row = e.target.closest('[data-folder], .section-heading');
  if (!row || row === trashButton || !e.dataTransfer.types.includes('application/x-canvas-move')) return;
  e.preventDefault();
  row.classList.add('destination');
};
sidebar.ondragleave = sections.ondragleave = e => {
  const row = e.target.closest('.destination');
  if (row && !row.contains(e.relatedTarget)) row.classList.remove('destination');
};
sidebar.ondrop = sections.ondrop = e => {
  const row = e.target.closest('[data-folder], .section-heading');
  if (!row || row === trashButton || e.dataTransfer.getData('application/x-canvas-move') !== location.pathname) return;
  e.preventDefault();
  e.stopPropagation();
  row.classList.remove('destination');
  sidebar.classList.remove('receiving');
  drop({ path: row.dataset.folder ?? row.dataset.path });
};
function markFolder() {
  emptyTrash.hidden = folder !== trash;
  const button = collections.get(folder)?.firstElementChild ?? (folder === trash ? trashButton : allAssets);
  if (button.ariaPressed === 'true') return;
  const previous = $('nav [data-folder][aria-pressed=true]') ??
    [...collections.values()].find(row => row.firstElementChild.ariaPressed === 'true')?.firstElementChild;
  if (previous) previous.ariaPressed = false;
  button.ariaPressed = true;
  button.scrollIntoView({ block: 'nearest' });
}

const connection = $('#connection');
const storageId = location.pathname.split('/').at(-2);
const fresh = !location.hash && !readPreference('studio:' + storageId);
const events = new EventSource(fresh ? 'events?first' : 'events');
events.onopen = events.onerror = () => {
  const online = events.readyState === EventSource.OPEN;
  connection.classList.toggle('online', online);
  connection.textContent = online ? 'Live sync' : 'Reconnecting…';
};

function openLibrary(root, folders) {
  connectClipboard(storageId, () => copied);
  flags = new Map(readPreference('marks:' + storageId));
  sizes = new Map(readPreference('sizes:' + storageId));
  library = root;
  select(null);
  const preferences = readPreference('studio:' + storageId) ?? {};
  pins.ariaPressed = preferences.pins !== false;
  if ([...compareMode.options].some(o => o.value === preferences.comparison))
    compareMode.value = preferences.comparison;
  const known = new Set(folders);
  const foldersIn = paths => new Set(Array.isArray(paths) ? paths.filter(p => known.has(p)) : []);
  expanded = foldersIn(preferences.expanded);
  collapsed = foldersIn(preferences.collapsed);
  if (toolButtons.some(b => b.id === preferences.tool)) chooseTool(preferences.tool);
  setPlayback(preferences.stopped === true);
  folder = preferences.folder === trash || known.has(preferences.folder) ? preferences.folder : '';
  if (folder !== trash) expandTo(parentPath(folder));
  sidebar.hidden = main.clientWidth <= narrow || preferences.hidden === true;
  menu.ariaExpanded = !sidebar.hidden;
  for (const input of document.getElementsByName('background')) {
    if (input.value === preferences.background) input.checked = true;
  }
  return loadLayout();
}

// On (re)connect the server sends the full index. Later messages contain edits
// and deletions only, so an ordinary save leaves other previews running.
// Keep Live Sync behind the local operation until its selection and history are ready.
let writing = false;
async function changeFiles(work, failure, button) {
  if (writing || replaying) return notify('A file operation is still in progress');
  writing = true;
  if (button) button.disabled = true;
  try {
    return await work();
  } catch (error) {
    notify(error.status === 409 ? 'Files changed. Check Live sync and try again.' : failure);
    return false;
  } finally {
    if (button) button.disabled = false;
    writing = false;
    resumeUpdates();
  }
}
function updatesBlocked() {
  return document.hidden || pan || region || filling || presenting || writing || replaying;
}
const deferred = [];
let filling = false;
function resumeUpdates() {
  queueMicrotask(() => {
    if (updatesBlocked()) return;
    while (deferred.length && !filling) {
      const batch = deferred.shift();
      if (batch.changes) batch.assets = [...batch.changes.values()];
      updateLibrary(batch);
    }
    if (measured.size && !galleryView) applyMeasurements();
  });
}
events.onmessage = ({ data }) => {
  const batch = JSON.parse(data);
  if (!updatesBlocked()) return updateLibrary(batch);
  // Coalesce deltas during long gestures, presentations and background sessions.
  if (batch.root) deferred.length = 0;
  let last = deferred.at(-1);
  if (!last || last.remaining) deferred.push(last = { changes: new Map() });
  const { assets, ...metadata } = batch;
  Object.assign(last, metadata);
  for (const asset of assets) last.changes.set(asset.path, asset);
};
function updateLibrary({ assets, root, folders, deleted, trashRevision, remaining }) {
  // Yield the first paint before building offscreen captions. Keep subsequent SSE
  // messages ordered and restore existing cameras against a complete layout.
  if (fresh && !(root && tiles.size) && !free && !location.hash && assets.length > 192 &&
      (remaining || tiles.size < 96 && assets.every(a => a.url && !tiles.has(a.path)))) {
    if (!remaining) assets.sort((a,b) => order.compare(a.path,b.path));
    const tail = assets.splice(tiles.size ? 192 : 48);
    deferred.unshift({ assets:tail, remaining:true });
    filling = true;
    requestAnimationFrame(() => setTimeout(() => { filling = false; resumeUpdates(); }, 0));
  }
  const initial = root && root !== library;
  const view = initial && openLibrary(root, folders);
  if (root && tiles.size) {
    const paths = new Set(assets.map(asset => asset.path));
    for (const path of tiles.keys()) if (!paths.has(path)) assets.push({ path });
  }
  let added = false;
  let removed = false;
  let orderChanged = false;
  // Same-directory renames preserve inode, timestamp and length. Never infer from the name alone.
  if (!initial && !pendingSelection && assets.some(a => !a.url)) {
    const key = asset => {
      if (!asset.url.includes('?v=')) return null;
      const [dev, ino, modified,, size] = asset.url.split('?v=')[1].split('-');
      return ino === '0' ? null : [dev, ino, modified, size, asset.format, folderOf(asset.path)].join(':');
    };
    const addedPaths = new Map();
    for (const asset of assets) if (asset.url && !tiles.has(asset.path) && folderOf(asset.path) !== trash) {
      const id = key(asset);
      if (id) addedPaths.set(id, addedPaths.has(id) ? null : asset.path);
    }
    const renames = new Map();
    for (const { path, url } of assets) {
      const old = !url && tiles.get(path);
      if (!old) continue;
      const next = addedPaths.get(key(old.asset));
      if (!next) continue;
      renames.set(path, next);
    }
    followPaths(renames);
  }
  let refilter = false;
  const changedNotes = [];
  for (const asset of assets) {
    const current = tiles.get(asset.path);
    if (!asset.url) {
      if (!current) continue;
      stills.delete(current.asset);
      renderer.forget(current.art);
      measured.delete(current);
      clearTimeout(current.historyTimer);
      current.remove();
      tiles.delete(asset.path);
      if (ranks.delete(asset.path)) orderChanged = true;
      removed = true;
      continue;
    }
    if (current?.asset.url === asset.url) continue;
    if (current) {
      stills.delete(current.asset);
      measured.delete(current);
      current.art.failed = null;
    } else added = true;
    const tile = current ?? createTile(asset);
    if (!current || tile.asset?.title !== asset.title || tile.classList.contains('invalid')) {
      tile.key = null;
      tile.label.textContent = asset.title;
      tile.classList.remove('invalid');
      if (search.value) refilter = true;
    }
    tile.asset = asset;
    if (isNote(tile) && tile.folder !== trash) {
      const wasLinked = tile.note?.links.some(targetOf);
      tile.note = readNote(asset.excerpt ?? '');
      tile.note.partial = !!asset.partial;
      if (!asset.partial) tile.note.original = asset.excerpt;
      if (asset.partial && !tile.note.header && asset.excerpt.startsWith('Status: ')) {
        completeNote(tile).then(() => { indexNotes(); filter(); }).catch(() => notify('Note unavailable'));
      }
      if (wasLinked !== tile.note.links.some(targetOf)) refilter = true;
      changedNotes.push(tile);
    }
    if (tile === selected) {
      formats.hidePopover();
      if (!picking() || pendingPick) clearReference();
    }
    if (current) {
      resetIssues(tile);
      for (const { link } of tile.anchors || []) {
        delete link.rect;
        delete link.recovered;
        if (link.target || link.region) link.missing = true;
      }
    }
    if (onscreen.has(tile.art)) {
      syncArt(tile.art, true);
      if (current) renderer.schedule();
    }
    if (tile.flags.track && tile.folder !== trash && !isNote(tile)) captureLater(tile);
  }
  if (removed && $('#context').matches(':popover-open')) $('#context').hidePopover();
  if (orderChanged) savePreference(orderKey(folder), ranks);
  if (deleted && deletedFolders.dataset.revision !== trashRevision) {
    deletedFolders.dataset.revision = trashRevision;
    deletedFolders.replaceChildren(
      ...deleted.map(({ path, original }) => {
        const button = element('button');
        const label = element('span', original);
        button.key = normalize(original);
        button.append($('#collection').content.querySelector('svg').cloneNode(true), label, 'Restore');
        button.title = button.ariaLabel = 'Restore folder · ' + original;
        button.onclick = () => changeFolderTrash(path, button);
        return button;
      })
    );
  }
  if (comparison && comparison.items.some(t => !t.isConnected || (t.originTile && !t.originTile.isConnected))) setView();
  if (added || removed || folders) {
    updateFolders(added, folders);
    if (folder && folder !== trash && !collections.has(folder)) openFolder('');
    else {
      markFolder();
      filter();
    }
  } else if (refilter) filter();
  if (comments.length || changedNotes.length) {
    if (removed || added || folders) indexNotes();
    else if (changedNotes.length) indexNotes(changedNotes);
  }
  if (initial) {
    const active = view?.active;
    if (!location.hash && active && tiles.has(active) && !tiles.get(active).hidden) select(tiles.get(active));
    restoreView(view);
    openLink();
  }
  if (pendingSelection) selectPaths(pendingSelection);
}

function selectPaths(paths) {
  const next = new Set();
  pendingSelection = null;
  for (const path of paths) {
    const tile = tiles.get(path);
    if (!tile) pendingSelection = paths;
    else if (!tile.hidden) next.add(tile);
  }
  if (!next.size) return;
  anchor = next.values().next().value;
  updateSelection(next, anchor);
  if (anchor.title !== revealNote) return;
  revealNote = null;
  anchor.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const left = anchor.getBoundingClientRect().left;
  if (left < panelEdge()) viewport.scrollBy(left - panelEdge() - gap, 0);
}

function select(tile, { ctrlKey, metaKey, shiftKey } = {}) {
  pendingSelection = null;
  const extend = tile && !galleryView;
  const next = new Set(extend && (ctrlKey || metaKey) ? selectionSet : null);
  if (extend && shiftKey && anchor) {
    const first = Math.min(anchor.index, tile.index), last = Math.max(anchor.index, tile.index);
    for (let i = first; i <= last; i++) next.add(visible[i]);
  } else {
    anchor = tile;
    if (tile && !next.delete(tile)) next.add(tile);
  }
  updateSelection(next, tile);
}

function updateSelection(next, current) {
  for (const tile of selectionSet) if (!next.has(tile)) {
    tile.button.ariaPressed = false;
    if (tile.tree) tile.tree.ariaPressed = false;
  }
  for (const tile of next) if (!selectionSet.has(tile)) {
    tile.button.ariaPressed = true;
    if (tile.tree) tile.tree.ariaPressed = true;
    if (onscreen.has(tile.art) && !pan?.box) handles(tile);
  }
  if ((current !== selected || next.size !== 1) && (picks.length || pendingPick || region)) clearReference();
  selectionSet = next;
  selected = next.has(current) ? current : next.values().next().value;
  // Expanding the source during a drag would move the folder under the pointer.
  if (!pan?.box) followSelection();
  if (!selected && galleryView) return setView();
  if (galleryView && !comparison) designLink();
  updateSelectionTools();
}

function followSelection() {
  const follow = selected && !pan?.moved && selected.folder !== trash;
  const opened = follow && expandTo(selected.folder);
  if (opened) renderTree();
  if (follow && !sidebar.hidden) selected.tree?.scrollIntoView({ block: 'nearest' });
  renderer.schedule();
  if (library) saveSoon(!opened);
}

function selectionActions() {
  const count = selectionSet.size;
  let designs = 0, movable = 0;
  for (const tile of selectionSet) {
    if (!isNote(tile)) designs++;
    if (!tile.flags.position) movable++;
    if (designs >= 2 && movable >= 3) break;
  }
  const deleted = folder === trash;
  const single = count === 1;
  return {
    count, single, deleted,
    design: !!designs && !deleted,
    focus: single && (!deleted || !isNote(selected)),
    compare: !!comparison || (!galleryView && designs >= 2),
    arrange: !galleryView && !deleted && movable >= 2,
    distribute: movable >= 3,
    canExport: single && !picks.length && !isNote(selected) && !selected.asset.image
  };
}

function updateSelectionTools() {
  const { count, single, deleted, focus, compare, arrange, canExport } = selectionActions();
  if (formats.matches(':popover-open')) formats.hidePopover();
  preview.disabled = !focus;
  selection.disabled = !library;
  copyAI.disabled = copyButton.disabled = !count;
  aiTools.disabled = deleted || (!count && !references.length);
  formatsButton.disabled = !canExport;
  downloadButton.disabled = !count || downloadButton.ariaBusy === 'true';
  compareButton.hidden = !compare;
  arrangeButton.hidden = !arrange;
  restore.hidden = !deleted || !count;
  $('#design-link').hidden = !!selected?.revision || deleted;

  const back = galleryView && !comparison;
  const edit = !galleryView && single && isNote(selected);
  preview.ariaLabel = back ? 'Canvas' : edit ? 'Edit note' : comparison ? 'Open active design in Focus' : 'Focus';
  preview.title = preview.ariaLabel + (back ? ' (Esc)' : ' (F)');
  preview.setAttribute('aria-keyshortcuts', back ? 'Escape F' : 'F');
  preview.querySelector('use').setAttribute('href', back ? '#grid' : edit ? '#note-icon' : '#expand');

  noteButton.title = picks.length && tool === 'select' ? 'Add note to selection (N)' : 'Notes (N) · Click a target or drag a region';
  const target = picks.length > 1 ? picks.length + ' targets' : picks[0]?.link.target || (picks.length ? 'Region' : '');
  const path = single ? library + selected.title : count ? count + ' files' : library + (folder && folder + '/');
  const label = target ? path + ' · ' + target : path;
  selection.querySelector('bdi').textContent = label;
  selection.title = (count > 1 ? 'Copy paths' : 'Copy path') + ' (' + mod + '+Shift+C) · ' + label;
  copyAI.title = count ? 'Copy a prompt for ' + label : 'Copy to AI';
  let action = 'Download';
  if (single) {
    const { image, format } = selected.asset;
    const source = image ? 'image' : isNote(selected) ? 'Markdown' : format.toUpperCase();
    copyButton.title = picks.length ? 'Copy selection' : 'Copy ' + source;
    action = picks.length ? 'Download selection' : 'Download original';
  } else {
    copyButton.title = count ? 'Copy original sources' : 'Copy';
    if (count) action = 'Download ' + count + ' originals as ZIP';
  }
  downloadButton.title = downloadButton.ariaLabel = count ? action + ' (' + mod + '+Shift+D)' : action;
  downloadButton.querySelector('span').textContent = count > 1 ? 'Download ZIP' : 'Download';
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
  const status = ['#approved', '#favorite'].includes(query) && query.slice(1);
  const matches = tile => {
    if (tile.note?.links.some(targetOf)) return false;
    if (!query) return true;
    if (status) return !!tile.flags[status];
    tile.key ??= normalize(tile.asset.title + ' ' + tile.title);
    return tile.key.includes(query);
  };
  const previous = new Map(groups.map(group => [group.path, group]));
  const previousTiles = visible;
  const paths = folder ? [folder] : ['', ...folderOrder];
  const rank = tile => ranks.get(tile.title) ?? Infinity;
  const sectionsByPath = new Map();
  visible = [];
  let designs = 0;
  // Walk in explorer order. A hidden branch contributes to its parent's count only.
  for (const path of paths) {
    const parent = !folder && parentPath(path);
    const ancestor = parent && sectionsByPath.get(parent);
    const hidden = ancestor && (ancestor.hidden || ancestor.closed);
    const closed = !free && !folder && !query && collapsed.has(path);
    const group = previous.get(path) ?? { path };
    const items = [];
    let count = 0;
    for (const tile of filesByFolder.get(path) ?? []) {
      if (!matches(tile)) continue;
      count++;
      if (!hidden && !closed) items.push(tile);
    }
    if (ranks.size) items.sort((a, b) => rank(a) - rank(b));
    if (group.items?.length !== items.length || items.some((tile, i) => tile !== group.items[i])) group.coords = null;
    Object.assign(group, { items, count, closed, hidden });
    sectionsByPath.set(path, group);
    for (const tile of items) {
      if (!isNote(tile)) designs++;
      if (tile.hidden) {
        if (tile.index != null && !free && !tile.manual && !tile.flags.size) restoreSize(tile);
        tile.hidden = false;
        renderer.observer.observe(tile.art);
      }
      tile.index = visible.length;
      visible.push(tile);
    }
  }
  if (!folder) for (const path of folderOrder.toReversed()) {
    const parent = parentPath(path);
    if (parent && sectionsByPath.has(parent)) sectionsByPath.get(parent).count += sectionsByPath.get(path).count;
  }
  groups = [...sectionsByPath.values()].filter(group => group.count && !group.hidden);
  for (const tile of previousTiles) {
    if (visible[tile.index] === tile || !tile.isConnected) continue;
    tile.hidden = true;
    tile.group = null;
    renderer.forget(tile.art);
  }
  if (!free && !folder) renderSections(sections, groups, !!query, folderLabel);
  noteButton.hidden = noteButton.disabled = folder === trash;
  playback.disabled = !visible.length;
  layoutButton.disabled = !groups.length;
  layout();
  if (reset) select(null);
  else if (!selected) updateSelectionTools();
  else {
    const remaining = [...selectionSet].filter(tile => tile.isConnected && !tile.hidden);
    if (remaining.length !== selectionSet.size) updateSelection(new Set(remaining), selected);
    if (!anchor?.isConnected || anchor.hidden) anchor = selected;
  }
  $('#stepper').hidden = designs < 2;
  $('#empty').hidden = !!groups.length || showDeleted;
  if (!$('#empty').hidden) showEmptyState(query);
}

function showEmptyState(query) {
  const start = !query && folder !== trash;
  $('#starter').hidden = $('#empty .illustration').hidden = !start;
  $('#clear-search').hidden = !query;
  const title = $('#empty-title');
  const hint = $('#empty-hint');
  if (query) {
    title.textContent = 'No matching assets';
    hint.textContent = 'Try a different name or folder.';
  } else if (folder === trash) {
    title.textContent = 'Trash is empty';
    hint.textContent = 'Deleted designs and folders will appear here.';
  } else {
    title.textContent = folder ? 'Design in this folder' : 'Create your first design';
    hint.textContent = 'Open this project in your AI agent and paste the prompt in chat. Your design appears here when the agent saves it.';
    $('#destination').textContent = designFolder();
    $('#destination').title = designInstructions(designFolder());
  }
}

// Keep the same live documents while changing each preview's actual CSS viewport.
const sizeKey = (path, scope = folder) => path + '\0' + scope;
function setTileSize(tile, w, h, scale = tile.scale ?? 1) {
  if (tile.w === w && tile.h === h && tile.scale === scale) return;
  if (tile.art && !galleryView) {
    stills.delete(tile.asset);
    tile.art.failed = null;
    tile.art.querySelector('canvas')?.remove();
    renderer.cancel(tile.art);
    if (onscreen.has(tile.art) && !pan) renderer.schedule();
  }
  if (tile.group) tile.group.coords = null;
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
  tile.manual = !!size?.length;
  const initial = tile.asset.format === 'html' ? [360, 216, 0.75] : defaultSize;
  const [w, h, scale = 1] = tile.manual ? size : (tile.natural ?? initial);
  // Fit automatic previews in a narrow column without changing their CSS viewport.
  const fit = tile.manual || free || !width ? 1 : Math.min(1, Math.max(minWidth, width - gap * 2) / w);
  if (fit === 1) setTileSize(tile, w, h, scale);
  else fitPreview(tile, w, h, scale, fit);
}
function fitPreview(tile, w, h, scale, fit) {
  setTileSize(tile, Math.max(minWidth, Math.ceil(w * fit)), Math.max(minHeight, Math.ceil(h * fit)),
    tile.asset.format === 'html' ? scale * fit : scale);
}
function measurePreview(art, data) {
  const tile = art.parentElement;
  if (tile.manual || tile.flags.size || galleryView) return;
  const frame = art.firstElementChild;
  if (data.recheck ? !frame.checking : tile.measuredURL === tile.asset.url) return;
  frame.checking = false;
  let [w, h] = data.measure;
  if (![w, h].every(n => Number.isFinite(n) && n > 0 && n < 1000000)) return;
  tile.measuredURL = tile.asset.url;
  if (tile.asset.format === 'svg') return naturalSize(tile, w, h);
  // Give a tall responsive page desktop width, then read its actual height
  // once at that width. Repeated growth would never settle for vh sections.
  if (!data.recheck && !data.compact && h > 1200 && w < 1200) {
    w = 1200;
    h = 850;
  }
  return naturalSize(tile, Math.min(w, maxSize), Math.min(h, maxSize), !data.recheck);
}
function naturalSize(tile, w, h, recheck = false) {
  if (![w, h].every(n => Number.isFinite(n) && n > 0 && n < 100000) || tile.manual || tile.flags.size || galleryView) return;
  const image = tile.asset.format !== 'html';
  const scale = Math.min(1, 520 / w, image ? 560 / h : 1);
  const next = [
    Math.max(minWidth, Math.ceil(w * scale)),
    Math.max(minHeight, Math.ceil(h * scale)),
    image ? 1 : scale
  ];
  if (tile.natural?.every((n, i) => n === next[i])) return;
  tile.natural = next;
  if (!autoFrame) autoFrame = requestAnimationFrame(applyMeasurements);
  measured.set(tile, recheck && w !== Math.round(tile.w / tile.scale));
}
let autoFrame;
const measured = new Map();
function applyMeasurements() {
  cancelAnimationFrame(autoFrame);
  autoFrame = null;
  if (!measured.size || pan || region || galleryView) return;
  for (const [tile, recheck] of measured) {
    if (!tile.isConnected || !tile.natural || tile.manual || tile.flags.size) continue;
    const [w, h, scale] = tile.natural;
    // Preserve Free positions if growth would collide with another design.
    const grows = w > tile.w || h > tile.h;
    const box = { x: tile.x, y: tile.y, w, h };
    if (grows && free && !tile.hidden && positions.has(tile.title) && visible.some(t => t !== tile && overlaps(box, t)))
      fitPreview(tile, w, h, scale, Math.min(tile.w / w, tile.h / h));
    else restoreSize(tile);
    const frame = tile.art.firstElementChild;
    if (recheck && frame?.contentWindow) {
      frame.checking = true;
      frame.contentWindow.postMessage({ recheck: true }, '*');
    }
  }
  measured.clear();
  layout();
}
function avoid(tile) {
  if (tile.flags.position) { checkPlacement = true; return; }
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
function savePreference(key, value, previous) {
  try { writePreference(key, value, previous); }
  catch { notify('Could not save canvas preferences'); }
}
const viewKey = scope => 'view:' + storageId + '/' + scope;
const positionKey = scope => 'positions:' + storageId + '/' + scope;
const orderKey = scope => 'order:' + storageId + '/' + scope;
const folderKey = 'folders:' + storageId;
const savePositions = () => savePreference(positionKey(folder), positions);
const saveSizes = () => savePreference('sizes:' + storageId, sizes);
const saveFlags = () => savePreference('marks:' + storageId, flags);

function loadLayout() {
  const view = readPreference(viewKey(folder));
  ranks = new Map(readPreference(orderKey(folder)));
  positions = new Map(readPreference(positionKey(folder)));
  free = view?.free === true;
  for (const tile of tiles.values()) restoreSize(tile);
  return view;
}

// Apply a batch once, preserving insertion order (also the stacking order in Free).
function followPaths(moves, directory = '') {
  if (!moves.size) return;
  const renamed = path => directory && path?.startsWith(directory + '/')
    ? moves.get(directory) + path.slice(directory.length)
    : moves.get(path) ?? path;
  for (const link of references) {
    if (!link.file.startsWith(library)) continue;
    const file = library + renamed(link.file.slice(library.length));
    if (file === link.file) continue;
    link.file = file;
    link.revision = targetOf(link)?.asset.url;
  }
  // A new map keeps insertion order and prevents a second rename of an already moved key.
  function remap(key, current, rename = renamed, previous = key) {
    const entries = current ?? readPreference(previous);
    if (!entries) return;
    let changed = previous !== key;
    const updated = new Map();
    for (const [path, value] of entries) {
      const next = rename(path);
      if (path !== next) changed = true;
      updated.set(next, value);
    }
    if (changed) savePreference(key, updated, previous);
    return changed ? updated : current;
  }
  flags = remap('marks:' + storageId, flags);
  sizes = remap('sizes:' + storageId, sizes, key => {
    const [path, scope] = key.split('\0');
    const next = renamed(path);
    if (next === path) return key;
    if (scope === undefined) return next;
    return sizeKey(next, scope === parentPath(path) ? parentPath(next) : renamed(scope));
  });
  // Trashing a file leaves its board slot available for Restore.
  const [first, destination] = moves.entries().next().value;
  if (folderOf(first) === trash || folderOf(destination) === trash) return;

  for (const tile of selectionSet) {
    if (renamed(tile.title) === tile.title) continue;
    pendingSelection = Array.from(selectionSet, item => renamed(item.title));
    break;
  }
  const scopes = new Set(['']);
  if (directory) {
    expanded = new Set([...expanded].map(renamed));
    collapsed = new Set([...collapsed].map(renamed));
    for (const path of collections.keys()) if (renamed(path) !== path) scopes.add(path);
    remap(folderKey);
  } else for (const path of moves.keys()) scopes.add(parentPath(path));
  for (const scope of scopes) {
    const next = renamed(scope);
    const view = readPreference(viewKey(scope));
    if (view && (next !== scope || renamed(view.active) !== view.active)) {
      view.active = renamed(view.active);
      savePreference(viewKey(next), view, viewKey(scope));
    }
    const active = scope === folder;
    const points = remap(positionKey(next), active ? positions : null, renamed, positionKey(scope));
    const updatedRanks = remap(orderKey(next), active ? ranks : null, renamed, orderKey(scope));
    if (active) {
      positions = points;
      ranks = updatedRanks;
    }
  }
  folder = renamed(folder);
  if (directory) saveSoon();
}

function pinLayout() {
  if (free && positions.size) return;
  for (const tile of visible) if (!positions.has(tile.title)) positions.set(tile.title, [tile.x, tile.y]);
  free = true;
  if (groups.some(group => group.closed)) filter();
}

function toggleLayout() {
  if (pan || galleryView) return;
  if (free && visible.some(t => t.flags.position)) return notify('Unlock positions to regroup this workspace');
  const before = boardState();
  free = !free;
  if (!free) {
    for (const tile of tiles.values()) if (!tile.manual) restoreSize(tile);
  } else if (!positions.size && visible.length) {
    for (const tile of visible) positions.set(tile.title, [tile.x, tile.y]);
    savePositions();
  }
  filter();
  record(boardAction(before));
  remember();
}
layoutButton.onclick = toggleLayout;
function place(tile, x, y, layer = 0) {
  if (tile.x !== x) tile.style.setProperty('--x', x + 'px');
  if (tile.y !== y) tile.style.setProperty('--y', y + 'px');
  if (tile.layer !== layer) tile.style.setProperty('--layer', layer);
  tile.x = x;
  tile.y = y;
  tile.layer = layer;
}

function layoutFree() {
  let layer = 0, changed = false;
  boardLeft = boardTop = boardWidth = boardHeight = 0;
  // Resolve against locked positions first, even when their tiles are drawn last.
  const placed = checkPlacement && visible.filter(t => t.flags.position && positions.has(t.title)).map(freeBounds);
  const index = placed && visible.length > 100 ? spatialIndex(placed) : null;
  function position(tile, x, y) {
    place(tile, x, y, ++layer);
    boardLeft = Math.min(boardLeft, x);
    boardTop = Math.min(boardTop, y);
    boardWidth = Math.max(boardWidth, x + tile.w);
    boardHeight = Math.max(boardHeight, bottom(tile));
  }
  // Insertion order keeps the most recently dragged designs in front.
  for (const [path, point] of positions) {
    const tile = tiles.get(path);
    if (!tile || tile.hidden) continue;
    let [x, y] = point;
    if (placed && !tile.flags.position) {
      const { dx, dy } = settle([{ x, y, w: tile.w, h: tile.h }], placed, 0, 0, '', index);
      if (dx || dy) {
        x += dx;
        y += dy;
        positions.set(path, [x, y]);
        changed = true;
      }
      placed.push(tile);
    }
    position(tile, x, y);
    if (!tile.flags.position) index?.add(tile);
  }
  checkPlacement = false;
  // Reuse the grouped layout for new files below the existing board.
  if (layer < visible.length) {
    const additions = visible.filter(t => !positions.has(t.title));
    const top = layer ? boardHeight + gap : 0;
    const points = pack(additions, Math.max(minWidth, width - panelEdge() - 2 * gap), gap);
    additions.forEach((tile, i) => {
      const [x, y] = points[i];
      position(tile, x, y + top);
      positions.set(tile.title, [x, y + top]);
    });
    changed = true;
  }
  if (changed) savePositions();
  sizeCanvas();
}

function layout() {
  if (comparison) return layoutView();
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
  const available = Math.max(minWidth, width - panelEdge() - gap * 2);
  for (const group of groups) {
    const { items, heading } = group;
    if (group.coords && group.top === boardHeight && group.width === available && !items[0]?.layer && group.scope === folder) {
      boardHeight = group.bottom + rowGap();
      boardWidth = Math.max(boardWidth, group.right);
      continue;
    }
    group.top = boardHeight;
    group.scope = folder;
    if (!folder) {
      heading.style.top = boardHeight + 'px';
      boardHeight += 36;
      if (!items.length) {
        group.bottom = boardHeight;
        group.right = 0;
        continue;
      }
    }
    const y = boardHeight;
    if (group.width !== available || !group.coords) {
      group.width = available;
      group.coords = pack(items, available, gap);
      // Only center a single column. Keep packed rows and manual coordinates intact.
      const column = width <= narrow && group.coords.every(([x]) => x === 0);
      if (column) group.coords.forEach((point, i) => {
        point[0] = Math.max(0, Math.round((available - items[i].w) / 2));
      });
      for (const tile of items) tile.group = group;
    }
    group.right = 0;
    group.coords.forEach(([x, dy], i) => {
      const tile = items[i];
      place(tile, x, y + dy);
      group.right = Math.max(group.right, x + tile.w);
      boardHeight = Math.max(boardHeight, bottom(tile));
    });
    group.bottom = boardHeight;
    boardWidth = Math.max(boardWidth, group.right);
    boardHeight += rowGap();
  }
  sizeCanvas();
}

sections.onclick = ({ target }) => {
  const button = target.closest('button');
  if (!button || pan) return;
  const { path } = button.parentElement.dataset;
  if (button === button.parentElement.firstElementChild) toggleFolder(path, true);
  else openFolder(path);
};

function commitSize(tile, auto = false) {
  if (tile.flags.size) return;
  const before = boardState([tile.title], true);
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
  if (tile.anchors?.length) refreshPins(tile);
  layout();
  record(boardAction(before));
  if (x !== tile.x || y !== tile.y) viewport.scrollBy(((tile.x - x) * zoom) / 100, ((tile.y - y) * zoom) / 100);
  renderer.schedule();
}

function adjustSize(tile, axis, w, h, dx, dy, proportional) {
  if (tile.flags.size) return;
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

function neighbors(box, items) {
  if (items.length < 100) return items;
  pan.grid ??= spatialIndex(items);
  return pan.grid.near(box, Math.max(600, 50000 / zoom));
}
function resizeFrame() {
  const { tile, axis, w, h, event, startX, startY } = pan;
  pan.frame = 0;
  const dx = (event.clientX - startX) * 100 / zoom;
  const dy = (event.clientY - startY) * 100 / zoom;
  adjustSize(tile, axis, w, h, dx, dy, event.shiftKey);
  if (!event.shiftKey && !event.altKey) {
    const others = pan.others ??= visible.filter(t => t !== tile);
    const match = snap(tile, neighbors(tile, others), 600 / zoom, axis);
    adjustSize(tile, axis, tile.w, tile.h, match.x, match.y);    drawGuides(match.guides);
  } else drawGuides([]);
}

function sizeCanvas(extending = false) {
  const w = galleryView ? designWidth : boardWidth;
  const h = galleryView ? designHeight : boardHeight;
  const view = camera();
  // A drag can outgrow the board. Folding a section must also preserve the camera.
  const scale = zoom / 100;
  const x = width + Math.ceil(Math.max(galleryView ? 0 : -boardLeft * scale, extending ? -view.left : 0));
  const y = height + Math.ceil(Math.max(galleryView ? 0 : -boardTop * scale, extending ? -view.top : 0));
  const right = Math.max(w * scale, view.left + (extending ? width : 0));
  const bottom = Math.max(h * scale, view.top + (extending ? height : 0));
  // Keep the extra viewport fluid so a resize cannot clamp the camera before ResizeObserver runs.
  canvas.style.width = 'calc(100% + ' + (x + right) + 'px)';
  canvas.style.height = 'calc(100% + ' + (y + bottom) + 'px)';
  if (x !== originX || y !== originY) {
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
let saveTimer, settingsPending = false;
function remember(viewOnly = false) {
  clearTimeout(saveTimer);
  if (!library) return;
  const view = { ...(searchView ?? galleryView?.camera ?? camera()), free };
  if (selected && !selected.revision && !searchView && folder !== trash) view.active = selected.title;
  savePreference(viewKey(folder), view);
  if (viewOnly === true && !settingsPending) return;
  settingsPending = false;
  savePreference('studio:' + storageId, {
    folder, stopped, expanded: [...expanded], collapsed: [...collapsed],
    pins: pins.ariaPressed === 'true',
    comparison: compareMode.value,
    tool: galleryView?.tool ?? tool,
    hidden: galleryView?.hidden ?? sidebar.hidden,
    background: $('input[name=background]:checked').value
  });
}
function saveSoon(viewOnly = false) {
  if (!viewOnly) settingsPending = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(remember, 180, viewOnly);
}
viewport.onscroll = () => {
  if (!galleryView && onscreen.size) renderer.navigate();
  if (!galleryView && !searchView) saveSoon(true);
};
window.addEventListener('pagehide', () => { remember(); renderer.suspend(); });
backgrounds.onchange = remember;
backgrounds.onclick = event => {
  if (event.target.matches('input')) backgrounds.hidePopover();
};
backgrounds.ontoggle = event => {
  if (event.newState === 'open') positionPopover(backgrounds, $('#background').getBoundingClientRect());
};
formats.ontoggle = event => {
  if (event.newState === 'open') positionPopover(formats, formatsButton.getBoundingClientRect());
};
history.scrollRestoration = 'manual';

function resize() {
  if (presenting) return;
  const w = viewport.clientWidth,
    h = viewport.clientHeight;
  if (w === width && h === height) return;
  const rewrap = !free && w !== width;
  if (w !== width) $('#zoom-reset').title = w <= 520 ? 'Zoom options' : 'Reset zoom (' + mod + '+0)';
  const refit = rewrap && Math.min(w, width) < 520 + gap * 2;
  const view = camera();
  if (width > narrow && w <= narrow && !sidebar.hidden && !pan) {
    if (!free) view.left += panelEdge();
    if (!review.hidden) toggleReview(false);
    sidebar.hidden = true;
    menu.ariaExpanded = false;
  }
  width = w;
  height = h;
  if (rewrap && !galleryView) {
    if (refit) for (const tile of visible) if (!tile.manual && !tile.flags.size) restoreSize(tile);
    layout();
  }
  if (galleryView) return layoutView();
  if (!rewrap) sizeCanvas();
  viewport.scrollTo(originX + view.left, originY + view.top);
}
new ResizeObserver(resize).observe(viewport);

function restoreView(saved) {
  resize();
  const valid =
    saved && [saved.left, saved.top, saved.zoom].every(Number.isFinite) && saved.zoom >= 0.01 && saved.zoom <= 400;
  applyView(valid ? saved : initialView());
}

let zoomAnimation;
function applyView(view, smooth = false) {
  zoomAnimation?.cancel();
  const before = smooth && view.zoom !== zoom && !reducedMotion.matches ? camera() : null;
  if (!galleryView && zoom !== view.zoom && onscreen.size) renderer.navigate();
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
  if (!galleryView && !searchView) saveSoon(true);
}

function zoomTo(value, x = (width + panelEdge()) / 2, y = height / 2, smooth = true) {
  const next = Math.max(0.01, Math.min(400, value));
  if (pan || next === zoom) return;
  if (galleryView) galleryView.manualZoom = true;
  const { left, top } = camera();
  applyView({ left: ((left + x) * next) / zoom - x, top: ((top + y) * next) / zoom - y, zoom: next }, smooth);
}
function zoomBy(direction, x, y, smooth = true) {
  const delta = Math.min(25, direction > 0 ? zoom : zoom / 2);
  zoomTo(zoom + direction * delta, x, y, smooth);
}
function fit(items) {
  if (!visible.length) return;
  if (comparison && selected?.revision) items = [comparison.origin];
  setView();
  const box = bounds(items);
  const scale = Math.min(4, (width - panelEdge() - 64) / box.w, (height - 48) / (box.h + captionHeight));
  centerOn(box, Math.max(0.0001, scale), true);
}

function centerOn({ x, y, w, h }, scale, smooth = false) {
  applyView({
    left: (x + w / 2) * scale - (width + panelEdge()) / 2,
    top: (y + (h + captionHeight) / 2) * scale - height / 2,
    zoom: scale * 100
  }, smooth);
}
$('#zoom-out').onclick = () => zoomBy(-1);
$('#zoom-in').onclick = () => zoomBy(1);
$('#zoom-reset').onclick = event => {
  if ($('#zoom-in').offsetWidth) return zoomTo(100);
  const rect = event.currentTarget.getBoundingClientRect();
  popup(rect.left, rect.bottom + 6, [
    ['Zoom in', $('#zoom-in').onclick, 'Ctrl++'],
    ['Zoom out', $('#zoom-out').onclick, 'Ctrl+−'],
    ['Reset zoom', () => zoomTo(100), 'Ctrl+0'],
    galleryView && ['Fit view', fitView, 'Shift+1']
  ]);
};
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
    if (galleryView && tool !== 'cursor') {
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

function selectionInOrder() {
  return [...selectionSet].sort((a, b) => a.index - b.index);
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
  const previous = new Map(readPreference(folderKey));
  const paths = folderOrder.filter(path => path !== source);
  paths.splice(paths.indexOf(target) + Number(after), 0, source);
  const next = new Map(paths.map((path, i) => [path, i]));
  function apply(forward) {
    savePreference(folderKey, forward ? next : previous);
    renderTree();
    if (!folder) refreshOrder();
  }
  apply(true);
  record(apply);
}

async function transfer(route, to, items) {
  const response = await fetch(route, {
    method: 'POST', body: JSON.stringify({ to, items, revisions: true })
  });
  const result = await response.json().catch(() => []);
  if (!result.length) throw Error();
  return { result, conflicts: response.headers.has('X-Note-Conflicts') };
}

function drop({ path }, moving = selectionInOrder()) {
  const external = moving.filter(tile => tile.folder !== path);
  if (!external.length) return;
  const items = external.map(({ asset: { path, url } }) => ({ path, url }));
  return changeFiles(async () => {
    const { result: placed, conflicts } = await transfer('move', path, items);
    movedFiles(items, placed);
    recordFiles(items.slice(0, placed.length), placed, async (current, target) => {
      const body = current.map((item, i) => ({ ...item, to: target[i].path }));
      const response = await mutate('relocate', 'POST', body);
      const next = await response.json();
      movedFiles(current, next);
      selectPaths(next.map(item => item.path));
      return next;
    });
    if (placed.length < items.length) return notify('Moved ' + placed.length + ' of ' + items.length + ' files. Check Live sync.');
    if (conflicts) return notify('Moved · Check changed notes');
    const numbered = placed.some((item, i) => item.path !== (path && path + '/') + external[i].asset.name);
    notify('Moved to ' + (path || 'Root') + (numbered ? ' · Duplicate names numbered' : ''));
  }, 'Could not move files. Check the folder and try again.');
}

function movedFiles(before, after) {
  followPaths(new Map(after.map((item, i) => [before[i].path, item.path])));
}

const marquee = $('#marquee');

function selectArea(x, y) {
  const { bounds, startX, startY, view, box } = pan;
  // The start remains fixed in board space while the canvas scrolls.
  const current = camera();
  const x1 = startX + view.left, y1 = startY + view.top;
  const x2 = Math.max(pan.panelEdge, Math.min(bounds.right, x)) + current.left;
  const y2 = Math.max(bounds.top, Math.min(bounds.bottom, y)) + current.top;
  const left = Math.min(x1, x2) - bounds.left, top = Math.min(y1, y2) - bounds.top;
  const w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
  marquee.hidden = false;
  Object.assign(marquee.style, {
    left: left + originX + 'px', top: top + originY + 'px',
    width: w + 'px', height: h + 'px'
  });

  const scale = zoom / 100;
  const area = { x: left / scale, y: top / scale, w: w / scale, h: h / scale };
  const next = new Set(box.extend ? box.original : null);
  for (const tile of neighbors(area, visible)) {
    if (tile.x > area.x + area.w || tile.x + tile.w < area.x ||
        tile.y > area.y + area.h || bottom(tile) < area.y) continue;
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

function overCanvas(x, y) {
  const { bounds, panelEdge } = pan;
  return x >= panelEdge && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
}

function targetAt(x, y) {
  if (pan.collection) {
    const box = pan.sideBounds;
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return;
    const label = document.elementFromPoint(x, y)?.closest('.collection');
    if (
      !label ||
      label === pan.collection ||
      parentPath(label.firstElementChild.dataset.folder) !== parentPath(pan.collection.firstElementChild.dataset.folder)
    )
      return;
    const rect = label.getBoundingClientRect();
    return { label, after: y > rect.top + rect.height / 2 };
  }
  if (folder === trash) return;
  if (x >= pan.panelEdge) {
    const { bounds, tile } = pan;
    if (free || folder || !overCanvas(x, y)) return;
    // Use the packed section bounds, independent of zoom and the dragged tiles.
    const view = camera();
    const left = (x - bounds.left + view.left) * 100 / zoom;
    const top = (y - bounds.top + view.top) * 100 / zoom;
    const group = groups.find(g => top >= g.top && top <= g.bottom);
    if (!group) return;
    if ((left < 0 || left > group.right) && !group.heading.contains(document.elementFromPoint(x, y))) return;
    if (group.path === tile.folder && top >= group.items[0]?.y) {
      pan.sameFolder ??= [...selectionSet].every(t => t.folder === tile.folder);
      if (pan.sameFolder) return;
    }
    return { path: group.path, label: group.heading };
  }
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

function placeSelection(x, y) {
  const { dx, dy } = dragPlacement(x, y, true);
  const before = boardState(pan.moving.map(tile => tile.title));
  const moved = pan.moving.map(tile => [tile.title, [tile.x + dx, tile.y + dy]]);
  pinLayout();
  for (const [path, point] of moved) {
    positions.delete(path);
    positions.set(path, point);
  }
  savePositions();
  layout();
  record(boardAction(before));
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
  const atLimit = direction < 0 ? sideFolders.scrollTop <= 0 : sideFolders.scrollTop >= limit - 0.5;
  if (edge < 0 || edge >= zone || limit <= 0 || atLimit) {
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
  const { bounds, sideBounds, last } = pan;
  const { clientX: x, clientY: y } = pan.event;
  pan.frame = 0;
  pan.last = time;
  const elapsed = Math.min(32, time - last || 16);
  const side = x < pan.panelEdge;
  if (!pan.box && side && x >= sideBounds.left && x <= sideBounds.right) {
    scrollFolders(y, time, elapsed);
  } else pan.edge = null;

  if (!pan.collection && overCanvas(x, y)) {
    const edge = distance => Math.max(0, 1 - distance / 40) ** 2;
    // Don't pull the board away when dragging a tile into the sidebar.
    const left = pan.tile && pan.panelEdge ? 0 : edge(x - Math.max(bounds.left, pan.panelEdge));
    const dx = (edge(bounds.right - x) - left) * elapsed * 0.9;
    const dy = (edge(bounds.bottom - y) - edge(y - bounds.top)) * elapsed * 0.9;
    if (dx || dy) {
      const { scrollLeft, scrollTop } = viewport;
      if (pan.tile && (scrollLeft + dx < gap || scrollTop + dy < gap ||
          scrollLeft + dx > viewport.scrollWidth - width - gap ||
          scrollTop + dy > viewport.scrollHeight - height - gap)) sizeCanvas(true);
      viewport.scrollBy(dx, dy);
      if (viewport.scrollLeft !== scrollLeft || viewport.scrollTop !== scrollTop)
        pan.frame = requestAnimationFrame(dragFrame);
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
    const overFolder = side || !!target;
    viewport.classList.toggle('over-folder', overFolder);
    const shift = overFolder ? null : dragPlacement(x, y);
    if (overFolder) drawGuides([]);
    for (const tile of selectionSet) tile.style.translate = shift ? shift.dx + 'px ' + shift.dy + 'px' : '';
    ghost.hidden = !overFolder;
    if (overFolder) ghost.querySelector('small').textContent = target ? folderLabel(target.path) || 'Root' : '';
  }
  if (!ghost.hidden) {
    const left = pan.tile && side ? pan.panelEdge + 12 : x + 16;
    ghost.style.transform =
      'translate(min(' + left + 'px, 100vw - 100% - 8px),' + Math.max(8, Math.min(y - 20, innerHeight - 66)) + 'px)';
  }
}

function cancelDrag(commit = false) {
  if (!pan) return;
  const { id, frame, capture, tile, axis, w, h } = pan;
  clearTimeout(pan.hold);
  cancelAnimationFrame(frame);
  clearTarget();
  pan.collection?.classList.remove('moving');
  if (pan.box) marquee.hidden = true;
  if (tile && !axis && pan.moved) for (const item of selectionSet) item.style.translate = '';
  if (!commit && pan.moved && (pan.box || tile)) {
    if (pan.box) {
      anchor = pan.box.anchor;
      updateSelection(pan.box.original, pan.box.current);
    }
    applyView(pan.view);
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
  viewport.classList.remove('panning', 'dragging', 'selecting', 'over-folder', 'capturing');
  if (capture.hasPointerCapture(id)) capture.releasePointerCapture(id);
}
function beginDrag(event, capture, details) {
  pan = {
    ...details, capture, id: event.pointerId, view: camera(),
    startX: details.source ? event.screenX : event.clientX,
    startY: details.source ? event.screenY : event.clientY
  };
  // An iframe can keep capture until the pointer enters the parent.
  if (!details.source) capture.setPointerCapture(pan.id);
  else try { capture.setPointerCapture(pan.id); } catch { /* Retry on move. */ }
}

function startMiddlePan(event, source) {
  if (pan || region) return;
  beginDrag(event, viewport, { middle: true, moved: true, source });
  hoverBox.hidden = true;
  cancelAnimationFrame(hoverFrame);
  viewport.classList.add('panning');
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
  if (pan || event.button || event.target.closest('input, .section-heading, .pin, .issue')) return;
  const subject = event.target.closest('.tile');
  if (tool === 'note' && !isHand() && !subject && !galleryView) {
    select(null);
    return openNote(undefined, event);
  }
  if (comparison?.paused && subject) return select(subject);
  if (picking() && subject && !isNote(subject)) {
    event.preventDefault();
    if (!subject.art.contains(event.target)) {
      clearReference();
      select(subject, event);
      if (tool === 'note' && selected) openNote(undefined, event);
      return;
    }
    viewport.focus({ preventScroll: true });
    if (selected !== subject || selectionSet.size > 1) select(subject);
    renderer.prioritize(subject);
    if ((!stopped || galleryView) && !subject.asset.image && !frameWindow(subject)) {
      renderer.active.add(subject.art);
      syncArt(subject.art);
    }
    if (!extendsSelection(event)) clearReference();
    region = { ...point(event), id: event.pointerId };
    if (event.pointerType === 'touch' && subject.asset.format === 'html' && frameWindow(subject)) {
      region.touch = { x: event.clientX, y: event.clientY, lastY: region.y };
    }
    viewport.setPointerCapture(event.pointerId);
    return;
  }
  if (comparison && subject && !isHand()) return select(subject);
  if (galleryView && !isHand()) return;
  const tile = isHand() || event.target === subject ? null : subject;
  if (tile) {
    if (event.pointerType !== 'touch') event.preventDefault();
    const handle = event.target.closest('[data-resize]');
    if (handle) {
      if (tile.flags.size) return;
      if (selectionSet.size !== 1 || tile !== selected) select(tile);
      handle.focus({ preventScroll: true });
      beginDrag(event, handle, { tile, axis: handle.dataset.resize, w: tile.w, h: tile.h });
      tile.classList.add('resizing');
      return;
    }
    tile.button.focus({ preventScroll: true });
    if (!tile.button.contains(event.target)) return select(tile, event);
    if (writing) return;
    if (tile.flags.position || (selectionSet.has(tile) && [...selectionSet].some(t => t.flags.position))) {
      select(tile, event);
      return;
    }
  }
  // A fast first move can land inside an iframe before capture takes effect.
  if (event.pointerType !== 'touch') viewport.classList.add('capturing');
  beginDrag(event, tile?.button ?? viewport, { tile });
  if (tile && event.pointerType === 'touch') {
    pan.hold = setTimeout(() => {
      cancelDrag();
      contextFor(tile, event.clientX, event.clientY);
    }, 500);
  }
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
  beginDrag(event, capture, { collection: capture.parentElement });
};
sideFolders.onpointermove = viewport.onpointermove = event => {
  if (event.pointerId !== pan?.id) return;
  const { collection, tile, middle, source, view } = pan;
  if (middle) {
    if (!(event.buttons & 4)) return cancelDrag();
    if (!viewport.hasPointerCapture(pan.id)) viewport.setPointerCapture(pan.id);
  } else if (!tile && !collection && event.pointerType === 'touch') return;
  pan.event = event;
  if (pan.axis) {
    if (!pan.frame) pan.frame = requestAnimationFrame(resizeFrame);
    return;
  }
  const dx = (source ? event.screenX : event.clientX) - pan.startX;
  const dy = (source ? event.screenY : event.clientY) - pan.startY;
  if (!pan.moved) {
    if (Math.hypot(dx, dy) < 4) return;
    clearTimeout(pan.hold);
    pan.moved = true;
    if (collection) {
      // Capture the release on the list so a drag never opens the folder.
      pan.capture = sideFolders;
      sideFolders.setPointerCapture(pan.id);
      collection.classList.add('moving');
    } else {
      viewport.classList.add(pan.box ? 'selecting' : tile ? 'dragging' : 'panning');
      if (tile) sidebar.classList.add('receiving');
      if (tile && !selectionSet.has(tile)) select(tile, event);
    }
    if (tile || collection || pan.box) {
      pan.bounds = viewport.getBoundingClientRect();
      pan.panelEdge = sidebarEdge();
    }
    if (tile || collection) {
      pan.sideBounds = sideFolders.getBoundingClientRect();
      ghost.querySelector('span').textContent = tile ? tile.asset.title : collection.querySelector('span').textContent;
      ghost.querySelector('b').textContent = tile && selectionSet.size > 1 ? selectionSet.size : '';
      ghost.querySelector('small').textContent = '';
      ghost.hidden = !collection;
    }
  }
  if (!tile && !collection && !pan.box) return viewport.scrollTo(originX + view.left - dx, originY + view.top - dy);
  if (!pan.frame) pan.frame = requestAnimationFrame(dragFrame);
};
sideFolders.onpointerup = viewport.onpointerup = event => {
  if (event.pointerId !== pan?.id) return;
  pan.event = event;
  if (pan.axis) {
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
    } else if (!pan.box.extend) select(null);
    cancelDrag(true);
    followSelection();
    return;
  }
  const target = moved && (tile || collection) && targetAt(x, y);
  const placed = moved && tile && !target && overCanvas(x, y);
  if (placed) placeSelection(x, y);
  cancelDrag(placed);
  if (collection) return target && reorderFolder(collection, target);
  if (!moved && !isHand() && !galleryView) select(tile, event);
  if (target) drop(target);
};
sideFolders.onlostpointercapture = viewport.onlostpointercapture = event => {
  if (event.pointerId === pan?.id && event.target === pan.capture) cancelDrag();
};

// Focus and Compare share a single return point on the canvas.
function setView(tile, items) {
  if (!tile && !galleryView) return;
  const previous = galleryView;
  const original = comparison && endComparison();
  const origin = items?.[0]?.originTile;
  if (tile) {
    toggleReview(false);
    galleryView ??= { camera: camera(), tool, hidden: sidebar.hidden };
    if (items) {
      if (!items.includes(tile)) tile = items[0];
      for (const option of [...compareMode.options].slice(3)) option.hidden = items.length !== 2;
      if (compareMode.selectedOptions[0].hidden || origin) compareMode.value = 'Side by side';
      comparison = {
        items, origin, visible: new Set(), widths: new Map(), capture: new AbortController(),
        readings: new Map(items.map(t => [t, t.reading]))
      };
      if (syncScroll.ariaPressed === 'true') syncReading(comparison, tile);
      if (items.length > 12) notify('Showing up to 12 designs per page · Use arrows to continue');
    }
  } else galleryView = null;

  sidebar.hidden = !!tile || previous.hidden;
  menu.ariaExpanded = !sidebar.hidden;
  main.classList.toggle('expanded', !!tile);
  main.classList.toggle('comparing', !!comparison);
  compareButton.ariaPressed = !!comparison;
  compareButton.title = compareButton.ariaLabel = comparison ? 'Exit Compare (C)' : 'Compare selected designs (C)';
  updatePlayback();
  chooseTool(tile ? (comparison ? 'select' : 'cursor') : previous.tool);
  if (tile) select(tile);
  else if (original) {
    updateSelection(new Set(original), selected);
    anchor = selected;
  } else updateSelectionTools();
  if (origin) indexNotes();
  if (!tile || comparison) designLink();
  resize();
  if (tile) fitView();
  else {
    if (!free) layout();
    applyView(previous.camera);
    renderer.refresh();
    resumeUpdates();
  }
  animate(viewport, [{ opacity: 0.7 }, { opacity: 1 }], 135);
}

function focusGallery() {
  setView();
  (selected?.button ?? viewport).focus({ preventScroll: true });
}
function togglePreview() {
  if (comparison) return setView(selected.originTile || selected);
  if (galleryView) return focusGallery();
  if (preview.disabled) return;
  if (isNote(selected)) return openNote(selected.asset);
  setView(selected);
}

function scrollDesign(dy) {
  inspect('scroll', { x: designWidth / 2, y: designHeight / 2, dx: 0, dy });
}
function move(direction, extend = false) {
  if (!visible.length) return;
  const delta = direction === 'Left' || direction === 'Up' ? -1 : 1;
  const horizontal = direction === 'Left' || direction === 'Right';
  if (galleryView) {
    if (!comparison && !horizontal) return scrollDesign(delta * 48);
    const items = comparison?.items ?? visible;
    let i = comparison ? items.indexOf(selected) : selected.index;
    do { i = (i + delta + items.length) % items.length; } while (isNote(items[i]));
    select(items[i]);
    if (comparison && !comparison.visible.has(selected)) layoutView();
    return;
  }
  // Follow the spatial arrangement, even across original rows.
  let next = selected ? null : visible[0], best = Infinity;
  if (selected) for (const tile of visible) {
    const dx = tile.x - selected.x + (tile.w - selected.w) / 2;
    const dy = tile.y - selected.y + (tile.h - selected.h) / 2;
    const along = (horizontal ? dx : dy) * delta;
    if (along <= 0) continue;
    const score = along + 2 * Math.abs(horizontal ? dy : dx);
    if (score < best) {
      next = tile;
      best = score;
    }
  }
  if (!next) return;
  select(next, { shiftKey: extend });
  focusGallery();
  next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
$('#prev').onclick = () => move('Left');
$('#next').onclick = () => move('Right');
for (const button of toolButtons) button.onclick = () => {
  if (button === noteButton && tool === 'select' && picks.length) return openNote();
  chooseTool(button.id);
};
preview.onclick = togglePreview;

gallery.onclick = gallery.ondblclick = event => {
  if (galleryView || (event.type === 'click' && event.detail)) return;
  const tile = event.target.closest('.tile');
  if (!tile) return;
  if (event.target.closest('[data-resize]')) return resetSize(tile);
  const caption = tile.button.contains(event.target);
  if (!event.detail) {
    if (caption) select(tile, event);
  } else if (!picking() && !extendsSelection(event)) {
    if (caption && folder !== trash) renameAsset(tile);
    else if (!isHand() && tile.art.contains(event.target)) togglePreview();
  }
};
function resetSize(tile, auto = true) {
  if (tile.flags.size) return;
  if (!auto) setTileSize(tile, ...defaultSize, 1);
  commitSize(tile, auto);
  if (auto) notify('Preview size reset');
}
window.onmessage = ({ origin, source, data }) => {
  if (origin !== 'null' || !source || document.hidden) return;
  const art = previewFrames.get(source);
  if (!onscreen.has(art) || art.firstElementChild?.contentWindow !== source) return;
  if (data?.issue) return reportIssue(art.parentElement, data.issue);
  if (Array.isArray(data?.measure)) return measurePreview(art, data);
  if (document.querySelector('dialog[open]')) return;
  if (data?.middlePan === 'end' && pan?.source === source && pan.id === data.pointerId) return cancelDrag();
  if (data?.middlePan === 'start' && [data.pointerId, data.screenX, data.screenY].every(Number.isFinite)) {
    if (art.matches(':hover')) startMiddlePan(data, source);
    return;
  }
  const tile = art.parentElement;
  if (data?.inspect || data?.reading || data?.anchors) return focusMessage(data, tile);
  if (pan) return;
  const active = document.activeElement?.contentWindow === source;
  if (data?.context || data?.zoom) {
    if (!art.matches(':hover')) return;
    const x = data.context ? data.x : data.clientX;
    const y = data.context ? data.y : data.clientY;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const rect = (data.context ? art : art.firstElementChild).getBoundingClientRect();
    const scale = visual(tile) * zoom / 100;
    const left = rect.left + x * scale, top = rect.top + y * scale;
    if (data.context) return contextFor(tile, left, top);
    if (Number.isFinite(data.deltaY)) wheelZoom(data, left, top);
    return;
  }
  if (data?.select) {
    if (comparison && tool === 'cursor' && active) select(tile);
    else if (!galleryView && !isHand() && !stopped && (active || art.matches(':hover'))) select(tile, data);
    return;
  }
  if (!active || selected !== tile) return;
  if (data === 'back-to-grid') return galleryView ? focusGallery() : select(null);
  if (galleryView) return;
  if (folder !== trash && typeof data?.canvasCopy === 'string' && data.canvasCopy.length === 36) {
    copied = snapshot(data.canvasCopy);
  } else if (data !== 'canvas-keyboard') return;
  tile.button.focus({ preventScroll: true });
};

function showSidebar(open) {
  if (!review.hidden) toggleReview(false);
  if (open === !sidebar.hidden) return;
  const edge = panelEdge();
  sidebar.hidden = !open;
  menu.ariaExpanded = open;
  if (!free && !galleryView && width > narrow) {
    layout();
    viewport.scrollBy(edge - panelEdge(), 0);
  }
  remember();
}

function editName(row, from, label, save) {
  const input = element('input');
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

async function renameFile(asset, title, name) {
  const headers = { 'X-Asset-Title': encodeURIComponent(title) };
  if (name) headers['X-Asset-Name'] = encodeURIComponent(name);
  const response = await mutate(asset.url, 'PATCH', null, headers);
  const path = await response.json();
  if (path !== asset.path) followPaths(new Map([[asset.path, path]]));
  return revision(response, path);
}

function renameAsset(tile) {
  const { asset } = tile;
  const row = tile.hidden ? $('#draft') : tile;
  if (tile.hidden) showSidebar(true);
  editName(row, asset.title, 'Asset name', value => {
    const suffix = isNote(tile) ? '.note.md' : '.' + asset.format;
    const title = value.toLowerCase().endsWith(suffix) ? value.slice(0, -suffix.length).trim() : value;
    if (title === asset.title) return;
    changeFiles(async () => {
      const renamed = await renameFile(asset, title);
      const { path, url, name, title: original } = asset;
      const before = { path, url, name, title: original };
      const after = { ...renamed, title, name: renamed.path.split('/').at(-1) };
      recordFiles([before], [after], async ([current], [target]) => {
        const next = await renameFile(current, target.title, target.name);
        selectPaths([next.path]);
        return [next];
      });
      if (!selected && renamed.path !== asset.path) selectPaths([renamed.path]);
    }, 'Could not rename asset. Check the name and Live sync.');
  });
}

function editFolder(from = '', parent = parentPath(from)) {
  showSidebar(true);
  if (expandTo(parent)) renderTree();
  const row = from ? collections.get(from) : $('#draft');
  editName(row, from.split('/').at(-1), from ? 'Folder name' : 'New folder name', to => {
    changeFiles(async () => {
      if (!from) {
        await mutate('folders?' + new URLSearchParams({ to, parent }));
        return notify('Created folder · ' + to);
      }
      const next = parent ? parent + '/' + to : to;
      const response = await renameFolder(from, next);
      const id = response.headers.get('X-Folder-Id');
      record(forward => forward ? renameFolder(from, next, id) : renameFolder(next, from, id));
    }, 'Check the folder name and try again.');
  });
}
async function renameFolder(from, next, id) {
  const params = new URLSearchParams({ from, to: next.split('/').at(-1) });
  if (id) params.set('id', id);
  const response = await mutate('rename?' + params);
  followPaths(new Map([[from, next]]), from);
  if (response.headers.has('X-History-Conflict')) notify('History could not follow the move');
  if (response.headers.has('X-Note-Conflicts')) notify('Renamed · Check changed notes');
  return response;
}
$('#new-folder').onclick = () => editFolder('', folder === trash ? '' : folder);
menu.onclick = () => showSidebar(sidebar.hidden);
$('#help').onclick = () => {
  $('#guide-prompt').textContent = examplePrompt(designFolder());
  guide.showModal();
};
search.oninput = () => {
  if (!searchView) searchView = galleryView?.camera ?? camera();
  filter(true);
  if (search.value && free && visible.length) fit(visible);
  else applyView(search.value ? initialView(zoom) : searchView);
  if (!search.value) searchView = null;
};
sideFolders.onkeydown = event => {
  const key = event.key;
  if (event.target.matches('input') || !['ArrowUp','ArrowDown','ArrowRight','ArrowLeft','Home','End'].includes(key)) return;
  const rows = [...sideFolders.children].filter(r => !r.hidden);
  const index = rows.findIndex(r => r.contains(event.target));
  if (index < 0) return;
  event.preventDefault();
  event.stopPropagation();
  const focus = row => (row?.querySelector('[data-folder]') || row)?.focus();
  const row = rows[index], twist = row.querySelector('.disclosure');
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const path = row.querySelector('[data-folder]')?.dataset.folder || row.title;
    if (twist && expanded.has(path) === (key === 'ArrowLeft')) return toggleFolder(path);
    if (key === 'ArrowLeft') return focus(collections.get(parentPath(path)) || allAssets);
    const child = rows[index + 1];
    if (twist && child && parentPath(child.querySelector('[data-folder]')?.dataset.folder || child.title) === path)
      focus(child);
    return;
  }
  focus(rows[key === 'Home' ? 0 : key === 'End' ? rows.length - 1 : index + (key === 'ArrowDown' ? 1 : -1)]);
};
$('nav').onclick = event => {
  const { target, detail } = event;
  const file = target.closest('.tree-file');
  if (file) return locate(tiles.get(file.title), event);
  const action = target.closest('.disclosure, .copy-path, .remove-folder');
  if (action) {
    const path = action.parentElement.firstElementChild.dataset.folder;
    if (action.matches('.disclosure')) return toggleFolder(path);
    if (action.matches('.copy-path')) return copy([path + '/']);
    return changeFolderTrash(path);
  }
  const button = target.closest('[data-folder]');
  if (button && detail <= 1) {
    if (width <= narrow) showSidebar(false);
    openFolder(button.dataset.folder);
  }
};
function openFolder(path) {
  remember();
  select(null);
  folder = path;
  if (path !== trash && expandTo(path)) renderTree();
  markFolder();
  const view = loadLayout();
  searchView = null;
  search.value = '';
  filter();
  restoreView(view);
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

function changeFolderTrash(path, restoreButton) {
  const restoring = !!restoreButton;
  const button = restoreButton ?? collections.get(path)?.querySelector('.remove-folder');
  if (!button || button.disabled) return;
  if (!restoring && !confirm('Move “' + path + '” to Trash? This includes all subfolders and files, even those not shown in Open Canvas.')) return;
  return changeFiles(async () => {
    const response = await mutate('trash-folder?' + new URLSearchParams({ path }), restoring ? 'POST' : 'DELETE');
    const name = await response.json();
    notify(restoring ? 'Restored ' + name : 'Moved ' + name + ' to Trash');
  }, restoring ? 'Could not restore folder' : 'Could not move folder to Trash', button);
}

async function trashFiles(files, restoring, results) {
  try {
    for (const { url } of files) {
      const response = await mutate(url, restoring ? 'POST' : 'DELETE');
      const path = decodeURIComponent(response.headers.get('X-Path'));
      results.push(revision(response, path));
    }
  } finally {
    movedFiles(files, results);
  }
}

function changeTrash(restoring, items = selectionSet) {
  const files = Array.from(items, ({ asset: { path, url } }) => ({ path, url }));
  if (!files.length) return;
  return changeFiles(async () => {
    const results = [];
    try {
      await trashFiles(files, restoring, results);
      notify(restoring ? 'Restored to library' : 'Moved to Trash');
    } catch (error) {
      if (!results.length) throw error;
      notify('Completed ' + results.length + ' of ' + files.length + ' · Check Trash and Live sync');
    } finally {
      trashHistory(results, restoring, null, files);
    }
  }, restoring ? 'Could not restore selection' : 'Could not move to Trash', restoring && restore);
}
function trashSelection() {
  if (!selected || selected.revision || folder === trash) return;
  if (!picks.length || confirm('Move the entire file “' + selected.asset.name + '” to Trash?')) changeTrash(false);
}
restore.onclick = () => changeTrash(true);
emptyTrash.onclick = () => {
  const trashCount = filesByFolder.get(trash)?.length ?? 0;
  const folders = deletedFolders.childElementCount;
  const items = [];
  if (trashCount) items.push(trashCount === 1 ? '1 asset' : trashCount + ' assets');
  if (folders) items.push((folders === 1 ? '1 folder' : folders + ' folders') + ' with all contents');
  if (confirm(`Permanently delete ${items.join(' and ')} from Trash? This cannot be undone.`)) {
    const url = 'trash?count=' + trashCount + (folders ? '&folders=' + deletedFolders.dataset.revision : '');
    changeFiles(async () => {
      await mutate(url, 'DELETE');
      notify('Trash emptied');
    }, 'Could not empty Trash', emptyTrash);
  }
};

async function sourceText(asset) {
  if (asset.excerpt !== undefined && !asset.partial) return asset.excerpt;
  const response = await fetch(asset.url);
  if (!response.ok) throw new Error();
  return response.text();
}

let revealNote;
function selectionLinks(designs) {
  const fileLink = tile => ({ file: library + tile.title, ...(tile.revision && { version: tile.revision.id }) });
  if (selected && picks.length) {
    const file = fileLink(selected), viewport = artSize(selected).join('x');
    return picks.map(({ link, rect }) => ({
      ...file,
      ...link,
      bounds: [rect.x, rect.y, rect.width, rect.height].map(Math.round).join(','),
      viewport: link.viewport ?? viewport
    }));
  }
  if (!designs) return [...selectionSet].filter(t => !isNote(t)).map(fileLink);
  return designs.map(tile => ({ ...fileLink(tile), viewport: artSize(tile).join('x') }));
}
let assigning;
function openNote(asset, event, links = selectionLinks()) {
  if (!library || folder === trash || editor.open || pan) return;
  const to = asset ? folderOf(asset.path) : (selected?.folder ?? folder);
  if (!asset && assigning) {
    const tile = assigning;
    assigning = null;
    return saveChanges(tile, { links });
  }
  const point = !asset && event && !links.length ? canvasPoint(event) : null;
  const source = () => {
    const tile = tiles.get(asset.path);
    return tile?.asset === asset && tile.note?.original != null ? Promise.resolve(tile.note.original) : sourceText(asset);
  };
  function committed(response, path, text, draft) {
    const item = revision(response, path);
    if (asset) noteHistory(item, draft.previous, text, asset);
    else if (!galleryView && !draft.links.length && (!folder || folder === to)) {
      if (search.value) openFolder(folder);
      revealNote = path;
      if (point || free) placeCopies(folder, [item], [{}], point ?? pastePoint({}));
      else {
        selectPaths([path]);
        trashHistory([item]);
      }
    } else trashHistory([item]);
    notify('Saved · ' + path);
  }
  editNote({ asset, to, links, event, library, source, committed });
}

window.addEventListener('pageshow', e => {
  if (!e.persisted) return;
  connectClipboard(storageId, () => copied);
  renderer.schedule();
});
let copied, pointer, lastPaste;
function captureItems(items = selectionSet) {
  return Array.from(items, ({ asset, x = 0, y = 0, w, h, scale }) =>
    ({ path: asset.path, url: asset.url, x, y, w, h, scale }));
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
  if (!selected || !canvasClipboard(event) || !event.clipboardData || !getSelection()?.isCollapsed) return;
  if (picks.length) { event.preventDefault(); return copyInternal(); }
  copied = snapshot();
  event.preventDefault();
  event.clipboardData.setData(canvasType, copied.token);
  event.clipboardData.setData('text/plain', copied.items.map(item => library + item.path).join('\n'));
});

function pastePoint({ w = 248, h = 152 }) {
  const { left, top } = camera();
  const rect = viewport.getBoundingClientRect();
  const edge = panelEdge();
  const x = ((left + (pointer ? pointer.x - rect.left : (width + edge) / 2)) * 100) / zoom;
  const y = ((top + (pointer ? pointer.y - rect.top : height / 2)) * 100) / zoom;
  const offset = lastPaste?.x === x && lastPaste.y === y && lastPaste.folder === folder ? lastPaste.offset + 24 : 0;
  lastPaste = { x, y, offset, folder };
  return [
    Math.max((left + edge + 12) * 100 / zoom, x - w / 2) + offset,
    Math.max((top + 12) * 100 / zoom, y - (h + captionHeight) / 2) + offset
  ];
}

function freeBounds(tile) {
  const position = positions.get(tile.title);
  return position ? { x: position[0], y: position[1], w: tile.w, h: tile.h } : tile;
}
function pasteSelection(items, duplicate = false) {
  if (search.value) openFolder(folder);
  const scope = folder;
  const box = bounds(items);
  const [x, y] = duplicate ? [box.x + box.w + 16, box.y] : pastePoint(box);
  const { dx, dy } = settle(items, visible.map(freeBounds), x - box.x, y - box.y);
  return changeFiles(async () => {
    const files = items.map(({ path, url }) => ({ path, url }));
    const { result } = await transfer('duplicate', scope || '/', files);
    const copies = items.map(({ x, y, w, h, scale }) => ({ x: x + dx, y: y + dy, w, h, scale }));
    placeCopies(scope, result, copies);
    const count = result.length;
    notify(count < files.length ? 'Pasted ' + count + ' of ' + files.length + ' files'
      : 'Pasted ' + count + (count === 1 ? ' copy' : ' copies'));
  }, 'Could not paste. Copy the current selection again.');
}

// A copied group moves as one. Imported documents settle individually as their sizes become known.
function placeCopies(scope, files, items, start) {
  const paths = files.map(item => item.path);
  const active = scope === folder && !galleryView;
  const sized = items.some(item => item.w && item.h);
  const before = active && boardState(paths, sized);
  if (active) pinLayout();
  const target = active ? positions : new Map(readPreference(positionKey(scope)));
  const occupied = start && visible.map(freeBounds);
  let [left, top] = start ?? [];
  files.forEach(({ path }, i) => {
    const item = items[i];
    let { x, y, w, h, scale = 1 } = item;
    if (start) {
      const fit = w && h ? Math.min(1, 480 / w, 500 / h) : 1;
      w = w ? Math.max(minWidth, Math.round(w * fit)) : 248;
      h = h ? Math.max(minHeight, Math.round(h * fit)) : 152;
      scale = item.bitmap ? 1 : fit;
      const { dx, dy } = settle([{ x: left, y: top, w, h }], occupied);
      x = left + dx;
      y = top + dy;
      occupied.push({ x, y, w, h });
      left = x + w + gap;
    }
    if (item.w && item.h) sizes.set(sizeKey(path, scope), [w, h, scale]);
    target.set(path, [x, y]);
  });
  if (sized) saveSizes();
  savePreference(positionKey(scope), target);
  if (active) {
    layout();
    selectPaths(paths);
    remember();
  }
  trashHistory(files, true, before ? boardAction(before) : undefined);
}

// The toolbar also supports pasting, while leaving just the original source
// on the system clipboard. Keep a digest instead of retaining large documents.
document.addEventListener('paste', event => {
  if (!canvasClipboard(event) || !event.clipboardData) return;
  const data = event.clipboardData;
  event.preventDefault();
  paste(data.getData('text/plain'), data.getData('text/html'), [...data.files], data.getData(canvasType));
});

async function paste(text, html, files, token) {
  const scope = folder, current = copied;
  if (token && token !== current?.token) {
    const items = await sharedSelection(token, tiles);
    if (!items?.length || scope !== folder || galleryView) return notify('Copy the current selection again');
    return pasteSelection(items);
  }
  const local = token || (text && current?.digest && await sourceDigest(text) === current.digest);
  if (scope !== folder || galleryView) return;
  if (local) return current.parts ? importParts(current.parts) : pasteSelection(current.items);
  if (files.length) return importFiles(files);
  if (text || html) pasteText(text, html);
}

async function pasteClipboard() {
  const scope = folder, current = copied;
  try {
    for (const item of await navigator.clipboard.read()) {
      const image = item.types.find(type => /^image\/(png|webp|jpeg)$/.test(type));
      const read = async type => item.types.includes(type) ? (await item.getType(type)).text() : '';
      const text = await read('text/plain'), html = await read('text/html');
      const files = image ? [new File([await item.getType(image)], 'Clipboard.' + image.split('/')[1])] : [];
      if (scope !== folder || galleryView || current !== copied) return;
      const local = !image && !html && text === current?.items?.map(i => library + i.path).join('\n');
      if (text || html || image) return paste(text, html, files, local && current.token);
    }
  } catch {}
  notify('Use ' + mod + '+V to paste from another app');
}

async function copy(paths) {
  if (paths) return copyReference(paths.map(path => library + path).join('\n'), paths.length > 1 ? 'Paths copied' : 'Path copied');
  if (picks.length) return copyInternal();
  if (selected?.asset.image && selectionSet.size === 1) return copyImage(selected);
  try {
    const original = selectionSet;
    const assets = selectionInOrder().map(tile => [tile, tile.asset]);
    const items = folder !== trash && !selected?.revision ? captureItems() : null;
    const parts = [];
    for (const [, asset] of assets) {
      const path = library + asset.path;
      if (asset.image) parts.push(path);
      else {
        const header = assets.length === 1 ? '' : '--- ' + path + ' ---\n';
        parts.push(header + await sourceText(asset));
      }
    }
    if (selectionSet !== original || assets.some(([tile, asset]) => tile.asset !== asset))
      return notify('Selection changed · Copy again');
    return copyReference(parts.join('\n\n'), 'Source copied', items);
  } catch {
    notify('Could not copy to the clipboard');
  }
}
async function copyReference(text, message, items) {
  try {
    const [, digest] = await Promise.all([navigator.clipboard.writeText(text), items && sourceDigest(text)]);
    copied = items ? { items, digest } : null;
    if (items) lastPaste = null;
    notify(message);
    return true;
  } catch {
    notify('Could not copy to the clipboard');
  }
}
function noteContexts(items) {
  return items.filter(t => t.note).map(t => ({
    body: t.note.body, path: library + t.title,
    links: t.note.links.map(link => ({ ...link, target: link.recovered || link.target, missing: missingLink(link) }))
  }));
}
// Explicit notes come from Review and must not inherit a selection on the canvas.
function sharePrompt(notes, edit = false) {
  const items = notes ?? [...selectionSet];
  withNotes(items, () => {
    const links = notes ? [] : selectionLinks();
    const context = noteContexts(items);
    if (edit) return previewPrompt(links, context, savedReferences(), copyReference);
    copyReference(promptText(links, context), notes ? 'Notes copied · Paste in chat' : 'Prompt copied · Paste in chat');
  });
}
copyAI.onclick = () => sharePrompt();
copyAI.oncontextmenu = e => { e.preventDefault(); sharePrompt(null, true); };
function designFolder(path = folder) {
  return (library ?? 'assets/') + (path && path !== trash ? path + '/' : '');
}
const brief = $('#brief');
brief.value = exampleBrief;
brief.oninput = () => { $('#instructions').disabled = !brief.value.trim(); };
$('#instructions').onclick = () => copyReference(
  examplePrompt(designFolder(), brief.value.trim()), 'Prompt copied · Paste it in your agent’s chat'
);
$('#import-start').onclick = () => $('#import').showPicker();
$('#learn').onclick = $('#help').onclick;
$('#copy-example').onclick = async () => {
  if (await copyReference($('#guide-prompt').textContent, 'Example copied · Paste it in chat')) guide.close();
};
$('#clear-search').onclick = () => {
  search.value = '';
  search.oninput();
};
selection.onclick = () => copy(selected ? selectionInOrder().map(tile => tile.title) : [folder && folder + '/']);
$('#design-link').onclick = () => {
  copyReference(location.origin + location.pathname + '#' + encodeURIComponent(selected.title), 'Design link copied');
};
copyButton.onclick = () => copy();
downloadButton.onclick = async () => {
  if (downloadButton.disabled) return;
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
  const link = element('a');
  link.href = url;
  link.download = name;
  link.click();
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  download(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const svgFormat = $('[data-format="svg"]');
const prepareExport = asset => Promise.all([import('./svg-export.js'), sourceText(asset)]);
let pendingExport;
formats.onbeforetoggle = async event => {
  pendingExport = null;
  if (event.newState !== 'open') return;
  const { asset } = selected;
  svgFormat.hidden = true;
  if (asset.format !== 'html') return;
  try {
    pendingExport = prepareExport(asset);
    const [{ canVectorize }, source] = await pendingExport;
    if (selected?.asset === asset && formats.matches(':popover-open')) {
      svgFormat.hidden = !canVectorize(source);
      positionPopover(formats, formatsButton.getBoundingClientRect());
    }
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
  try {
    const [{ vector, png }, source] = await (prepared ?? prepareExport(asset));
    if (tile !== selected || tile.asset !== asset) return notify('Selection changed. Please try again.');
    if (button.id === 'export') return await vector(tile, source, svgExport, download, notify);
    const name = asset.name.replace(/\.[^.]+$/, '.' + format);
    const image = format === 'png';
    const result = image ? await png(tile, source) : await vector(tile, source);
    if (tile !== selected || tile.asset !== asset) return notify('Selection changed. Please try again.');
    if (save) {
      return saveBlob(image ? result : new Blob([result], { type: 'image/svg+xml' }), name);
    }
    if (image) await writeImage(result);
    else await navigator.clipboard.writeText(result);
    copied = null;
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

// Tool shortcuts also focus the viewport. Only Tab navigation needs its focus ring.
document.addEventListener('pointerdown', () => viewport.classList.remove('tab-focus'), true);
document.onkeydown = event => {
  const { key, code, target, shiftKey } = event;
  viewport.classList.toggle('tab-focus', key === 'Tab');
  if (document.querySelector('dialog[open], :popover-open')) return;
  if (key === 'Escape' && target.matches('#comparison,#blend,#device,#custom-width')) return focusGallery();
  if (key === 'Escape' && !review.hidden) return toggleReview(false);
  if (event.isComposing || event.altKey || target.isContentEditable ||
      target.matches('input:not([type=radio]), textarea, select')) return;
  const command = event.ctrlKey || event.metaKey;
  const letter = key.toLowerCase();
  const run = (action, repeat = false) => {
    event.preventDefault();
    if (!event.repeat || repeat) action();
  };
  if (key === 'Escape') return run(() => {
    if (pan) cancelDrag();
    else if (assigning) {
      assigning = null;
      chooseTool('cursor');
    } else if (space) spaceMode(false);
    else if (picks.length || pendingPick || region) clearReference();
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
    if (key === '+' || key === '=') return run($('#zoom-in').onclick, true);
    if (key === '-') return run($('#zoom-out').onclick, true);
    if (key === '0') return run(() => zoomTo(100));
    if (letter === 'c' && shiftKey) return run(selection.onclick);
    if (letter === 'z' || letter === 'y') return run(() => replay(shiftKey || letter === 'y'));
    if (letter === 'd' && selected) return run(shiftKey ? downloadButton.onclick : duplicate);
    if (letter === 'n' && shiftKey) return run($('#new-folder').onclick);
    if (shiftKey) return;
    if (letter === 'a') return run(() => {
      setView();
      pendingSelection = null;
      anchor = visible[0];
      updateSelection(new Set(visible), selected ?? anchor);
    });
    if (letter === 'c' && selected && getSelection()?.isCollapsed && (picks.length || galleryView || folder === trash))
      return run(copyButton.onclick);
    return;
  }
  if (galleryView && (key === 'PageDown' || key === 'PageUp'))
    return run(() => scrollDesign(designHeight * (key === 'PageDown' ? 0.9 : -0.9)), true);
  if ((key === 'F10' && shiftKey) || key === 'ContextMenu') return run(() => openMenu(target));
  if (picks.at(-1)?.link.target && (key === 'ArrowUp' || key === 'ArrowDown')) {
    return run(() => inspect(key === 'ArrowUp' ? 'parent' : 'child', { seq: ++sequence }));
  }
  if (code === 'Space' && !target.closest('button:not(.caption)')) return run(() => spaceMode(true));
  if (key.startsWith('Arrow') && target.type !== 'radio') return run(() => move(key.slice(5), shiftKey), true);
  if (galleryView && shiftKey && (code === 'Digit1' || key === '1')) return run(fitView);
  if (shiftKey && (code === 'Digit2' || key === '2') && selected) return run(() => fit(selectionSet));
  if (key === 'Enter' && event.repeat) return event.preventDefault();
  if (key === 'Delete') {
    if (target.matches('#folders [data-folder]')) return run(() => changeFolderTrash(target.dataset.folder));
    if (selected && !selected.revision && folder !== trash) return run(trashSelection);
  }
  if (key === 'F2' && !selected?.revision && folder !== trash) return run(() => {
    const path = target.closest('[data-folder]')?.dataset.folder || target.closest('.section-heading')?.dataset.path || (!selected && folder);
    if (path && collections.has(path)) editFolder(path);
    else if (selectionSet.size === 1) {
      focusGallery();
      selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      renameAsset(selected);
    }
  });
  if (letter === 'c') return run(toggleCompare);
  if (letter === 'f' && !preview.disabled) return run(togglePreview);
  const toolButton = toolButtons.find(b => b.ariaKeyShortcuts === key.toUpperCase());
  if (toolButton && !toolButton.disabled) return run(toolButton.onclick);
  if (key === '/') return run(() => { showSidebar(true); search.select(); });
};

async function replay(forward = false) {
  if (!(forward ? redo : undo).length || updatesBlocked()) return;
  setView();
  try {
    await replayOperation(forward);
    notify(forward ? 'Redone' : 'Undone');
  } catch {
    notify('History stopped · File or workspace changed. Check Live sync.');
  } finally { resumeUpdates(); }
}
// A layout switch or a locked resize may displace other tiles. Ordinary gestures only affect their targets.
function boardState(paths = [], resizing = false) {
  const all = !paths.length || !free || checkPlacement || paths.some(path => flags.get(path)?.position);
  const points = all ? new Map(positions) : new Map(paths.map(path => [path, positions.get(path)]));
  const dimensions = new Map();
  if (resizing) for (const path of paths) {
    const key = sizeKey(path);
    dimensions.set(key, sizes.get(key));
  }
  return { scope: folder, view: camera(), free, all, points, dimensions };
}
function boardAction(before) {
  const points = changes(before.points, positions, before.all);
  const dimensions = changes(before.dimensions, sizes);
  if (!points.length && !dimensions.length && free === before.free) return;
  const views = [before.view, camera()], modes = [before.free, free], scope = before.scope;
  return forward => {
    if (folder !== scope || search.value) openFolder(scope);
    const i = Number(forward);
    for (const [map, diff, lock] of [[positions, points, 'position'], [sizes, dimensions, 'size']]) {
      for (const entry of diff) {
        const key = entry[0], value = entry[i + 1];
        if (flags.get(key.split('\0')[0])?.[lock]) continue;
        if (value) map.set(key, value);
        else map.delete(key);
      }
    }
    const mode = modes[i] || visible.some(t => t.flags.position && positions.has(t.title));
    if (dimensions.length) saveSizes();
    if (points.length) savePositions();
    if (mode !== free) {
      free = mode;
      for (const tile of tiles.values()) restoreSize(tile);
      filter();
    } else {
      for (const [key] of dimensions) {
        const tile = tiles.get(key.split('\0')[0]);
        if (tile) restoreSize(tile);
      }
      layout();
    }
    applyView(views[i]);
    remember(true);
  };
}
function revision(response, path) {
  if (response.headers.has('X-History-Conflict')) notify('History could not follow the move');
  if (response.headers.has('X-Note-Conflicts')) notify('Some notes changed · Check references in Notes');
  const version = response.headers.get('X-Revisions');
  const file = path.split('/').map(encodeURIComponent).join('/');
  return { path, url: version && location.pathname + 'files/' + file + version };
}
function trashHistory(items, created = true, board, originals = []) {
  recordFiles(originals, items, async (current, target, forward) => {
    const restoring = forward === created;
    if (current.some(item => tiles.get(item.path)?.asset.url !== item.url)) throw Error();
    const next = [];
    await trashFiles(current, restoring, next);
    board?.(forward);
    if (restoring) selectPaths(next.map(item => item.path));
    return next;
  });
}
function noteHistory(item, before, after, previous) {
  if (before.length + after.length > 256 * 1024) return notify('Note too large for Undo');
  const { path, url } = previous;
  recordFiles([{ path, url }], [item], async ([current], target, forward) => {
    const response = await mutate('notes', 'POST', { ...current, text: forward ? after : before });
    return [revision(response, path)];
  });
}
const guides = $('#guides');
function drawGuides(lines) {
  while (guides.childElementCount > lines.length) guides.lastChild.remove();
  lines.forEach(({ axis, from, to, at, label }, i) => {
    const line = guides.children[i] ?? guides.appendChild(element('div'));
    const vertical = axis === 'x';
    Object.assign(line.style, {
      left: (vertical ? at : from) + 'px',
      top: (vertical ? from : at) + 'px',
      width: (vertical ? 100 / zoom : to - from) + 'px',
      height: (vertical ? to - from : 100 / zoom) + 'px'
    });
    if (!label) line.firstChild?.remove();
    else if (line.textContent !== label) line.replaceChildren(element('span', label));
  });
}
function dragPlacement(x, y, commit = false) {
  const view = camera();
  let dx = (x - pan.startX + view.left - pan.view.left) * 100 / zoom;
  let dy = (y - pan.startY + view.top - pan.view.top) * 100 / zoom;
  const moving = pan.moving ??= [...selectionSet];
  const others = pan.others ??= visible.filter(t => !selectionSet.has(t));
  const box = pan.boxBounds ??= bounds(moving);
  const translated = { ...box, x: box.x + dx, y: box.y + dy };
  const nearby = neighbors(translated, others);
  const match = pan.event.altKey
    ? { x: 0, y: 0, guides: [] }
    : snap(translated, nearby, 600 / zoom);
  dx += match.x;
  dy += match.y;
  drawGuides(match.guides);
  if (!commit) return { dx, dy };
  return settle(moving, others.map(freeBounds), dx, dy);
}
// Alignment uses a fraction of the free space along the chosen axis.
function arrange(axis, placement, items = [...selectionSet]) {
  items = items.filter(t => !t.flags.position);
  if (!items.length || galleryView) return;
  const before = boardState(items.map(tile => tile.title));
  pinLayout();
  const box = bounds(items);
  const align = typeof placement === 'number';
  const size = axis === 'x' ? 'w' : 'h';
  const extra = axis === 'x' ? 0 : captionHeight;
  const moving = new Set(items);
  const occupied = visible.filter(t => !moving.has(t)).map(freeBounds);
  const sort = align ? (axis === 'x' ? 'y' : 'x') : axis;
  items.sort((a, b) => a[sort] - b[sort]);
  const packed = placement === 'pack' ? pack(items, Math.max(240, width - panelEdge() - gap * 2)) : null;
  const gaps = Math.max(1, items.length - 1);
  const equal = placement === 'gaps';
  const used = equal && items.reduce((n, t) => n + t[size] + extra, 0);
  const spacing = equal && Math.max(16, (box[size] + extra - used) / gaps);
  let start = box[axis];
  const center = tile => tile[axis] + tile[size] / 2;
  const first = center(items[0]), last = center(items.at(-1));
  items.forEach((tile, i) => {
    const rect = { x: tile.x, y: tile.y, w: tile.w, h: tile.h };
    if (packed) {
      rect.x = box.x + packed[i][0];
      rect.y = box.y + packed[i][1];
    } else if (align) {
      rect[axis] = box[axis] + (box[size] - tile[size]) * placement;
    } else if (equal) {
      rect[axis] = start;
      start += tile[size] + extra + spacing;
    } else
      rect[axis] = first + (last - first) * i / gaps - tile[size] / 2;
    const { dx, dy } = settle([rect], occupied, 0, 0, align ? axis : '');
    rect.x += dx;
    rect.y += dy;
    occupied.push(rect);
    positions.set(tile.title, [rect.x, rect.y]);
  });
  savePositions();
  layout();
  record(boardAction(before));
  remember();
}

function toggleCompare() {
  if (comparison) return setView();
  if (!selectionActions().compare) return notify('Select at least two designs');
  setView(selected, selectionInOrder().filter(t => !isNote(t)));
}
function endComparison() {
  comparison.capture.abort();
  gallery.classList.remove('overlay');
  delete gallery.dataset.mode;
  for (const tile of comparison.items) {
    tile.reading = comparison.readings.get(tile);
    frameWindow(tile)?.postMessage({ paused: false }, '*');
    inspect('restore', tile.reading || { x: 0, y: 0 }, tile);
    tile.classList.remove('variant');
    if (tile.revision) {
      renderer.forget(tile.art);
      tile.remove();
    }
    for (const key of ['left', 'top', 'width', 'height', '--factor', '--individual']) tile.style.removeProperty(key);
  }
  const { origin, items } = comparison;
  comparison = null;
  if (origin) indexNotes();
  return (origin ? [origin] : items).filter(tile => tile.isConnected && !tile.hidden);
}
$('#blend').oninput = e => gallery.style.setProperty('--blend', e.target.value + '%');
$('#flip').onclick = $('#next').onclick;
$('#recover').onclick = () => versionsFor(comparison.origin);
function pauseComparison() {
  comparison.capture.abort();
  comparison.capture = new AbortController();
  comparison.paused = !comparison.paused;
  updatePlayback();
  for (const t of comparison.items) frameWindow(t)?.postMessage({ paused: comparison.paused }, '*');
  if (comparison.paused) {
    clearReference();
    notify('Static comparison · Play to inspect or scroll');
  }
  layoutView();
}
compareButton.onclick = toggleCompare;
compareMode.onchange = () => {
  saveSoon();
  if (compareMode.value === 'Difference') notify('Live visual difference · Dynamic content and fonts may vary');
  fitView();
};
syncScroll.onclick = e => {
  const sync = e.currentTarget.ariaPressed !== 'true';
  e.currentTarget.ariaPressed = sync;
  if (sync && !comparison.paused) syncReading(comparison,selected);
};

const review = $('#review'),
  marked = new Set();
let comments = [];
function canvasPoint({ clientX, clientY }) {
  const rect = viewport.getBoundingClientRect(),
    view = camera();
  return [((clientX - rect.left + view.left) * 100) / zoom, ((clientY - rect.top + view.top) * 100) / zoom];
}
function targetOf(link) {
  if (link.folder || !link.file.startsWith(library)) return;
  if (link.version) return comparison?.items.find(t => t.revision?.id === link.version && library + t.title === link.file);
  const tile = tiles.get(link.file.slice(library.length));
  if (tile && !isNote(tile) && tile.folder !== trash) return tile;
}
async function completeNote(tile) {
  const { note, asset } = tile;
  if (!note.partial) return note;
  try {
    note.loading ??= sourceText(asset);
    const text = await note.loading;
    if (tile.asset !== asset || !tile.isConnected) throw Error('Note changed');
    const full = readNote(text);
    if (!note.header) note.links = full.links;
    delete note.search;
    Object.assign(note, { original: text, body: full.body, resolved: full.resolved, partial: false });
    return note;
  } finally {
    delete note.loading;
  }
}

async function withNotes(items, run) {
  try {
    const partial = items.filter(t => t.note?.partial);
    if (!partial.length) return run();
    const versions = items.map(t => t.asset);
    const scope = folder, previous = selectionSet, request = sequence;
    for (let i = 0; i < partial.length; i += 6) await Promise.all(partial.slice(i,i+6).map(completeNote));
    if (scope !== folder || selectionSet !== previous || sequence !== request || items.some((t,i) => !t.isConnected || versions[i] !== t.asset))
      return notify('Selection changed · Try again');
    return run();
  } catch { notify('Could not load all notes · Check Live sync'); }
}
const anchored = new Set();
function indexNotes(changed) {
  if (!changed) {
    comments = [...tiles.values()].filter(t => t.note).sort((a, b) => order.compare(a.title, b.title));
    comments.forEach((note, i) => note.number = i + 1);
    $('#notes-manager small').textContent = comments.length;
    for (const path of marked) if (!tiles.has(path)) marked.delete(path);
  }
  // Keep unaffected anchors and their resolved selectors across individual saves.
  const edits = changed && new Set(changed);
  const byTile = new Map();
  for (const tile of anchored) {
    if (!tile.isConnected) anchored.delete(tile);
    else if (!edits) byTile.set(tile, []);
    else if (tile.anchors.some(a => edits.has(a.note)))
      byTile.set(tile, tile.anchors.filter(a => !edits.has(a.note)));
  }
  for (const note of changed ?? comments) for (const link of note.note.links) {
    const tile = targetOf(link);
    if (!tile) continue;
    if (!byTile.has(tile)) byTile.set(tile, edits ? [...tile.anchors ?? []] : []);
    byTile.get(tile).push({ note, link });
  }
  for (const [tile, anchors] of byTile) {
    if (edits) anchors.sort((a, b) => a.note.number - b.note.number);
    if (anchors.length === tile.anchors?.length && anchors.every((a, i) => a.link === tile.anchors[i].link)) {
      if (onscreen.has(tile.art)) updatePins(tile);
      continue;
    }
    tile.anchors = anchors;
    tile.anchorGeneration = (tile.anchorGeneration || 0) + 1;
    if (anchors.length) anchored.add(tile);
    else anchored.delete(tile);
    if (onscreen.has(tile.art)) refreshPins(tile);
  }
  renderReview();
}
function refreshPins(tile) {
  updatePins(tile);
  const track = pins.ariaPressed === 'true' && tile.anchors.some(a => a.link.target);
  if (!track && !tile.art.firstElementChild?.focused) return;
  const links = track ? tile.anchors.map(({ link: { target, text, tag } }) => ({ target, text, tag })) : [];
  inspect('anchors', { generation: tile.anchorGeneration, links }, tile);
}
function updatePins(tile, rects) {
  if (!tile.anchors) return;
  let changed = false;
  const slots = [];
  const currentPins = [...tile.querySelectorAll('.pin')];
  if (!onscreen.has(tile.art) || pins.ariaPressed !== 'true') {
    for (const pin of currentPins) pin.remove();
    return;
  }
  const [w, h] = artSize(tile);
  const scale = visual(tile);
  const step = 24 * Math.min(4, 100 / zoom);
  currentPins.slice(tile.anchors.length).forEach(pin => pin.remove());
  tile.anchors.forEach(({ note, link }, i) => {
    const r = rects?.[i];
    if (rects && link.target && frameWindow(tile)) {
      const missing = !validRect(r);
      if (link.missing !== missing) changed = true;
      link.missing = missing;
      link.rect = missing ? null : r;
      if (!missing && typeof r.target === 'string') link.recovered = r.target.slice(0,240);
    }
    const [vw, vh] = (link.viewport || '').split('x').map(Number);
    const [left, top, sw] = (link.bounds || '').split(',').map(Number);
    const region = link.region?.match(/x=(-?\d+) y=(-?\d+) w=(\d+) h=(\d+)/);
    let x = link.rect
      ? link.rect.x + link.rect.width
      : region
        ? (+region[1] + +region[3]) * (w / vw) - (tile.reading?.x || 0)
        : ((left + sw) * w) / vw;
    let y = link.rect ? link.rect.y : region ? +region[2] * (h / vh) - (tile.reading?.y || 0) : (top * h) / vh;
    if (!Number.isFinite(x) || !Number.isFinite(y) || link.missing) {
      x = w;
      y = 0;
    }
    x = Math.max(12, Math.min(w * scale - 12, x * scale));
    y = Math.max(12, Math.min(h * scale - 12, y * scale));
    for (let n = 0; n < slots.length && slots.some(s => Math.abs(s.x - x) < step && Math.abs(s.y - y) < step); n++) {
      x -= step;
      if (x < 10) {
        x = w * scale - 12;
        y += step;
      }
    }
    slots.push({ x, y });
    const pin = currentPins[i] ?? element('button');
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
function missingLink(link) {
  return link.folder
    ? link.file !== library && !collections.has(link.file.slice(library.length).replace(/\/$/, ''))
    : !targetOf(link) || !!link.missing;
}
function missingNote(t) {
  return t.note.links.some(missingLink);
}
async function saveChanges(tile, changes) {
  const { path, url } = tile.asset;
  try {
    const note = await completeNote(tile);
    const text = writeNote({ ...note, ...changes });
    const response = await mutate('notes', 'POST', { path, url, text });
    noteHistory(revision(response, path), note.original, text, { path, url });
    notify('Saved · ' + path);
  } catch {
    notify('Note changed · Reopen it to continue');
  }
}
function locateNote(tile) {
  toggleReview(false);
  for (const link of tile.note.links) {
    const target = targetOf(link);
    if (!target) continue;
    target.reveal = link;
    locate(target);
    if (frameWindow(target)) revealTarget(target);
    return;
  }
  locate(tile);
}
function revealTarget(tile) {
  const link = tile.reveal;
  if (!link) return;
  if (link.target) inspect('reveal', { link: link.recovered ? { ...link, target: link.recovered } : link }, tile);
  if (link.region)
    inspect('restore', { x: 0, y: Math.max(0, Number(link.region.match(/y=(\d+)/)?.[1] || 0) - 32) }, tile);
  if (!tile.art.firstElementChild?.onload) tile.reveal = null;
}
function toggleReview(show = review.hidden) {
  if (show !== review.hidden) return;
  const restoreFocus = review.contains(document.activeElement);
  if (show && sidebar.hidden) showSidebar(true);
  review.hidden = !show;
  $('#notes-manager').ariaExpanded = show;
  if (show) {
    renderReview();
    $('#close-review').focus({ preventScroll: true });
  } else {
    $('#comments').replaceChildren();
    if (restoreFocus) $('#notes-manager').focus();
  }
}
function renderReview() {
  if (review.hidden) return;
  const query = normalize($('#find-note').value),
    status = $('#status').value;
  const byFolder = $('#group-notes').value === 'Folder';
  const rows = [];
  const fileOf = tile => tile.note.links[0]?.file ?? library + tile.title;
  const matches = comments.filter(tile => {
    const { body, links, resolved } = tile.note;
    if (query) {
      tile.note.search ??= normalize([tile.title, fileOf(tile), body, ...links.map(describe)].join(' '));
      if (!tile.note.search.includes(query)) return false;
    }
    if (status === 'Unlinked') return missingNote(tile);
    return status === 'All' || (status === 'Resolved') === resolved;
  });
  for (const [name, items] of Map.groupBy(matches, byFolder ? t => parentPath(fileOf(t)) : fileOf)) {
    const heading = element('h3');
    heading.append(element('span', name + ' · ' + items.length));
    heading.firstChild.title = name;
    const pending = items.filter(t => !t.note.resolved);
    if (pending.length) heading.append(button('Copy open', () => sharePrompt(pending)));
    rows.push(heading);
    for (const tile of items) {
      const row = element('div', null, 'comment');
      const check = element('input');
      check.type = 'checkbox';
      check.ariaLabel = 'Select ' + tile.asset.name;
      check.checked = marked.has(tile.title);
      check.onchange = () => {
        if (check.checked) marked.add(tile.title);
        else marked.delete(tile.title);
        updateNoteActions();
      };
      const text = button(
        (missingNote(tile) ? '⚠ ' : tile.note.resolved ? '✓ ' : '') + tile.number + '  ' + tile.note.body.slice(0, 140),
        () => locateNote(tile)
      );
      text.title = 'Locate · ' + tile.title;
      const tools = element('div');
      tools.append(
        button('Edit', e => openNote(tile.asset, e)),
        button(tile.note.resolved ? 'Reopen' : 'Resolve', () => saveChanges(tile, { resolved: !tile.note.resolved })),
        button('Reassign', () => {
          toggleReview(false);
          assigning = tile;
          chooseTool('note');
          notify('Pick a new target · Esc to cancel');
        }),
        button('…', e => noteActions(tile, e.clientX, e.clientY))
      );
      row.append(check, text, tools);
      rows.push(row);
    }
  }
  const empty = comments.length ? 'No matching notes' : 'Choose the note tool and click a design to leave a note.';
  $('#comments').replaceChildren(...(rows.length ? rows : [empty]));
  updateNoteActions();
}
function updateNoteActions() {
  const list = comments.filter(t => (marked.size ? marked.has(t.title) : !t.note.resolved));
  const copyNotes = $('#copy-notes');
  copyNotes.disabled = !list.length;
  copyNotes.textContent = list.length ? 'Copy ' + list.length + ' to AI' : 'Copy to AI';
  copyNotes.title = marked.size ? 'Copy selected notes' : 'Copy open notes';
  copyNotes.onclick = () => sharePrompt(list);
  $('#preview-notes').disabled = !list.length;
  $('#preview-notes').onclick = () => sharePrompt(list, true);
}
$('#notes-manager').onclick = () => toggleReview();
$('#close-review').onclick = () => toggleReview(false);
let searchNotes;
$('#find-note').oninput = () => {
  clearTimeout(searchNotes);
  renderReview();
  if ($('#find-note').value && comments.some(t => t.note.partial))
    searchNotes = setTimeout(() => { if (!review.hidden) withNotes(comments,renderReview); }, 180);
};
$('#status').onchange = $('#group-notes').onchange = renderReview;
pins.onclick = e => {
  e.currentTarget.ariaPressed = e.currentTarget.ariaPressed !== 'true';
  remember();
  for (const tile of anchored) if (onscreen.has(tile.art)) refreshPins(tile);
};

function duplicate() {
  if (folder === trash || !selected) return;
  if (selected.revision && !picks.length) return versionsFor(selected, selected.revision, 'variant');
  if (picks.length) return copyInternal('create');
  const items = captureItems();
  setView();
  pasteSelection(items, true);
}
function visualReference() {
  const designs = [...selectionSet].filter(t => !isNote(t));
  if (!designs.length) return;
  const links = selectionLinks(designs);
  visualDialog(designs, picks.map(p => ({ ...p.rect })), links, contextText(links,true,'Reference:') + '\n\nTask: ',
    copyReference,saveBlob,() => { copied = null; notify('Visual reference copied'); });
}
async function copyImage(tile) {
  try {
    const items = captureItems();
    const blob = await capture(tile);
    if (selected !== tile || tile.asset.url !== items[0].url) return notify('Selection changed. Please try again.');
    const text = 'Open Canvas image · ' + crypto.randomUUID();
    await writeImage(blob, text);
    copied = tile.revision ? null : { items, digest: await sourceDigest(text) };
    notify('PNG copied');
  } catch {
    notify('Could not copy image');
  }
}
async function copyInternal(mode = 'copy', staticOnly = false) {
  const tile = selected, selection = picks;
  if (!selection.length) return;
  const version = tile.asset;
  try {
    const parts = await extractParts(tile, selection, staticOnly);
    if (version !== tile.asset || !tile.isConnected || selected !== tile || picks !== selection) throw Error();
    const label = parts.some(p => p.bitmap)
      ? 'Includes static PNG · No interaction'
      : 'Editable markup · Check styles and scripts';
    if (mode === 'create') {
      setView();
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
      const digest = await sourceDigest(text);
      if (parts.length === 1 && parts[0].bitmap) await writeImage(parts[0].blob, text);
      else await navigator.clipboard.writeText(text);
      copied = { parts, token, digest };
    }
    notify((mode === 'copy' ? 'Copied · ' : '') + label);
  } catch {
    notify('Selection unavailable · Try a smaller region or use Create component');
  }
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
  const scope = folder;
  try {
    const parts = [];
    for (const file of files) parts.push(await importFile(file));
    if (scope === folder && !galleryView) await importParts(parts);
  } catch (e) {
    notify(e.message);
  }
}
function importParts(parts) {
  if (!parts.length || folder === trash || galleryView) return;
  if (search.value) openFolder(folder);
  const scope = folder;
  const start = pastePoint(parts[0]);
  return changeFiles(async () => {
    const files = [];
    try {
      for (const { name, data, sourceFolder } of parts) {
        const response = await mutate('import', 'POST', { to: scope || sourceFolder || '', name, data });
        files.push(revision(response, await response.json()));
      }
    } catch (error) {
      if (!files.length) throw error;
    }
    if (scope === folder && !galleryView) placeCopies(scope, files, parts, start);
    else trashHistory(files);
    if (files.length < parts.length) {
      notify('Imported ' + files.length + ' of ' + parts.length + ' · Check file format, size and folder');
      return false;
    }
    notify('Created ' + files.length + ' file' + (files.length > 1 ? 's' : ''));
    return true;
  }, 'Import stopped · Check file format, size and folder');
}
$('#import').onchange = e => {
  importFiles([...e.target.files]);
  e.target.value = '';
};
$('#empty').ondragover = viewport.ondragover = e => {
  if (e.dataTransfer.types.includes('Files') && folder !== trash && !galleryView) e.preventDefault();
};
$('#empty').ondrop = viewport.ondrop = e => {
  e.preventDefault();
  pointer = { x: e.clientX, y: e.clientY };
  if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files]);
};

const popup = popupMenu($('#context'), mod);
function alignmentActions({ distribute } = selectionActions()) {
  const modes = [
    ['Left', 'x', 0], ['Center', 'x', 0.5], ['Right', 'x', 1],
    ['Top', 'y', 0], ['Middle', 'y', 0.5], ['Bottom', 'y', 1]
  ];
  if (distribute) modes.push(
    ['Distribute Horizontal', 'x', 'centers'], ['Distribute Vertical', 'y', 'centers'],
    ['Equal horizontal gaps', 'x', 'gaps'], ['Equal vertical gaps', 'y', 'gaps']
  );
  modes.push(['Organize', 'y', 'pack']);
  return modes.map(([label, axis, placement]) => [label, () => arrange(axis, placement)]);
}

function aiActions({ design, note } = selectionActions()) {
  const base = [
    (note || selected) && ['Edit prompt', () => sharePrompt(note && [note], true)],
    ['Copy as reference', () => buildReferences(note)]
  ];
  if (note) return base;
  const link = picks.at(-1)?.link;
  return [
    ...base,
    design && ['Copy visual reference', visualReference],
    design && ['Create variation', () => createVariation()],
    link?.target && ['Design properties', () => inspect('properties', { link, seq: ++sequence })],
    selected && ['Add to references', () => buildReferences(null, true)],
    references.length && ['Clear references', () => { references = []; updateSelectionTools(); }]
  ];
}

function moveAction(items) {
  const source = items[0].folder;
  const mixed = items.some(tile => tile.folder !== source);
  return ['Move to folder', ['', ...folderOrder]
    .filter(path => mixed || path !== source)
    .map(path => [path || 'Root', () => drop({ path }, items)])];
}

function noteActions(tile, x, y) {
  popup(x, y, [
    ['Copy to AI', () => sharePrompt([tile])],
    ['Copy text', () => withNotes([tile], () => copyReference(tile.note.body, 'Text copied'))],
    ['Edit or reply', () => openNote(tile.asset)],
    ['AI tools', aiActions({ note: tile })],
    ['Copy path', () => copy([tile.title])],
    ['Download Markdown', () => download(tile.asset.url, tile.asset.name)],
    '-',
    ['Duplicate', () => pasteSelection(captureItems([tile]), true)],
    ['Rename', () => { toggleReview(false); renameAsset(tile); }],
    moveAction([tile]),
    '-',
    ['Move to Trash', () => changeTrash(false, [tile])]
  ]);
}
function adjustViewport(tile) {
  if (comparison) {
    const { widths } = comparison;
    const input = prompt('CSS width · 0 to reset', widths.get(tile) || 0);
    if (!input?.trim()) return;
    const value = Number(input);
    if (!Number.isInteger(value) || value < 0 || value > maxSize) return notify('Use a width from 0 to 4096');
    if (value) widths.set(tile, value);
    else widths.delete(tile);
    return layoutView();
  }
  if (tile.flags.size) return;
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
  const add = ['Add note', () => openNote(undefined, { clientX: x, clientY: y }), 'N'];
  const pasteHere = ['Paste', () => { pointer = { x, y }; pasteClipboard(); }, 'Ctrl+V'];
  const path = [selectionSet.size > 1 ? 'Copy paths' : 'Copy path', selection.onclick, 'Ctrl+Shift+C'];
  if (folder === trash) return tile && popup(x, y, [['Restore', restore.onclick], path]);
  if (!tile) {
    if (galleryView) return;
    select(null);
    return popup(x, y, [
      pasteHere,
      add,
      ['New folder', $('#new-folder').onclick],
      ['Import files', $('#import-start').onclick],
      ['Copy design instructions', () => copyReference(designInstructions(designFolder()), 'Instructions copied')],
      ['Show favorites', () => statusFilter('favorite')],
      ['Show approved designs', () => statusFilter('approved')],
      ['Export workspace', exportWorkspace], ['Import workspace', importWorkspace],
      '-',
      visible.some(t => !isNote(t)) && ['Present folder', () => present(visible)],
      groups.length && [free ? 'Group by folder' : 'Free layout', toggleLayout],
      visible.length > 1 && ['Organize canvas', () => arrange('y', 'pack', visible)],
      '-',
      undo.length && ['Undo', () => replay(), 'Ctrl+Z'],
      redo.length && ['Redo', () => replay(true), 'Ctrl+Shift+Z']
    ]);
  }
  const actions = selectionActions();
  const { single, compare, design, arrange, canExport, focus } = actions;
  const onBoard = !galleryView;
  if (tile.note && single) return noteActions(tile, x, y);
  const prompts = ['AI tools', aiActions(actions)];
  const resizable = onBoard && single && !tile.flags.size;
  const stepper = $('#stepper');
  const entries = [
    ['Copy to AI', copyAI.onclick],
    [picks.length ? 'Copy selection' : single && tile.asset.image ? 'Copy image' : 'Copy source',
      copyButton.onclick, (picks.length || galleryView) && 'Ctrl+C'],
    add,
    focus && (onBoard || comparison) && ['Open in Focus', togglePreview, 'F']
  ];
  if (galleryView && !comparison && !stepper.hidden && !stepper.offsetWidth) {
    entries.push(['Previous design', $('#prev').onclick, '←'], ['Next design', $('#next').onclick, '→']);
  }
  if (picks.length) {
    const element = picks.at(-1).link.target;
    return popup(x, y, [
      ...entries,
      ['Create component', duplicate, 'Ctrl+D'],
      '-',
      prompts,
      element && ['Select parent', () => inspect('parent', { seq: ++sequence }), '↑'],
      element && ['Select child', () => inspect('child', { seq: ++sequence }), '↓'],
      ['Select component', () => chooseTool('cursor'), 'V'],
      '-',
      ['Download selection', downloadButton.onclick, 'Ctrl+Shift+D'],
      ['Export static PNG', () => copyInternal('export', true)]
    ]);
  }
  popup(x, y, [
    ...entries,
    compare && [comparison ? 'Exit Compare' : 'Compare', toggleCompare, 'C'],
    '-',
    !tile.revision && ['Duplicate', duplicate, 'Ctrl+D'],
    single && onBoard && ['Rename', () => renameAsset(tile), 'F2'],
    onBoard && moveAction(selectionInOrder()),
    '-',
    prompts,
    ['Review', [
      single && ['Version history', () => versionsFor(tile)],
      tile.revision && ['Restore this version', () => versionsFor(tile, tile.revision, 'restore')],
      tile.revision && ['Create variant', () => versionsFor(tile, tile.revision, 'variant')],
      single && ['Design issues', () => issuesFor(tile)],
      design && ['Present selection', () => present(comparison?.items ?? [...selectionSet])],
      onBoard && [tile.flags.favorite ? 'Remove favorite' : 'Favorite', () => flag(selectionSet, 'favorite', !tile.flags.favorite)],
      onBoard && [tile.flags.approved ? 'Remove approval' : 'Approved', () => flag(selectionSet, 'approved', !tile.flags.approved)],
      onBoard && ['Lock or unlock', [
        ['Lock position', () => flag(selectionSet, 'position')],
        ['Lock size', () => flag(selectionSet, 'size')],
        ['Lock component', () => flag(selectionSet, 'both')],
        ['Unlock', () => flag(selectionSet, 'both', false)]
      ]]
    ]],
    (onBoard || comparison) && ['Layout', [
      comparison && !gallery.classList.contains('overlay') && ['Individual width…', () => adjustViewport(tile)],
      arrange && ['Align and distribute', alignmentActions(actions)],
      resizable && ['Viewport and scale…', () => adjustViewport(tile)],
      resizable && ['Reset size', () => resetSize(tile, false)],
      resizable && ['Auto fit', () => resetSize(tile)],
      onBoard && ['Fit selection', () => fit(selectionSet), 'Shift+2']
    ]],
    ['Copy and export', [
      path, onBoard && pasteHere,
      [single ? 'Download original' : 'Download ZIP', downloadButton.onclick, 'Ctrl+Shift+D'],
      canExport && ['Export formats', () => formats.showPopover()]
    ]],
    galleryView && !tile.revision && ['Copy design link', $('#design-link').onclick],
    '-',
    !tile.revision && ['Move to Trash', trashSelection, 'Delete']
  ]);
}
viewport.oncontextmenu = selection.oncontextmenu = sideFolders.oncontextmenu = event => {
  if (event.target.closest('input, textarea, select, [contenteditable]')) return;
  if (event.currentTarget === sideFolders && !event.target.closest('.collection, .tree-file')) return;
  event.preventDefault();
  if (pan && !pan.moved && !pan.axis) cancelDrag();
  openMenu(event.target, event.clientX, event.clientY);
};

function openMenu(target, x, y) {
  const row = target.closest('.tree-file, .collection, .section-heading, .caption');
  if (x == null) {
    if (!row) return contextFor(selected, innerWidth / 2, innerHeight / 2);
    ({ left: x, bottom: y } = row.getBoundingClientRect());
  }
  if (row?.matches('.tree-file')) {
    const tile = tiles.get(row.title);
    if (tile.note) return noteActions(tile, x, y);
    if (!selectionSet.has(tile)) locate(tile);
    return contextFor(tile, x, y);
  }
  const path = row?.dataset.path ?? row?.firstElementChild?.dataset.folder;
  if (path) return popup(x, y, [
    ['New subfolder', () => editFolder('', path)],
    ['Folder note', () => {
      openFolder(path);
      openNote(undefined, { clientX: x, clientY: y }, [{ file: designFolder(path), folder: true }]);
    }],
    ['Present folder', () => present(filesByFolder.get(path) ?? [])],
    ['Copy path', () => copy([path + '/'])],
    ['Rename', () => editFolder(path), 'F2'],
    ['Move folder to Trash', () => changeFolderTrash(path)]
  ]);
  const tile = selection.contains(target) ? selected : target.closest('.tile');
  if (picking() && tile && target.closest('.art') && frameWindow(tile) && (tile !== selected || !picks.length)) {
    select(tile);
    pendingPick = { menuPoint: [x, y] };
    return inspect('pick', { ...point({ clientX: x, clientY: y }, tile), seq: ++sequence });
  }
  contextFor(tile, x, y);
}

function versionRequest(asset, action, id, name) {
  return mutate('versions', 'POST', { path: asset.path, url: asset.url, action, id, name });
}
function captureLater(tile) {
  clearTimeout(tile.historyTimer);
  const { asset } = tile;
  tile.historyTimer = setTimeout(async () => {
    if (!tile.isConnected || !tile.flags.track || tile.asset !== asset) return;
    try { await versionRequest(asset, 'save'); }
    catch { if (tile.asset === asset) notify('Snapshot unavailable · Check file size and history storage'); }
  }, 700);
}
function versionsFor(tile, row, requested = 'list') {
  const origin = tile.originTile || tile;
  const asset = tile.revision ? tile.baseAsset : origin.asset;
  const scope = folder, originalSelection = selected, originalCompare = comparison;
  const targets = requested === 'variation' ? picks.map(p => ({ ...p.link })) : [];
  async function run(action, version, name, box) {
    if (action === 'restore' && !confirm('Replace ' + asset.path + '? The current version will be saved first.')) return;
    try {
      if (box?.ariaBusy === 'true') return;
      if (box) box.ariaBusy = 'true';
      const prepare = action === 'variation';
      const response = await versionRequest(asset, prepare ? 'variant' : action, version?.id, name);
      const result = await response.json();
      const active = scope === folder && originalSelection === selected && comparison === originalCompare &&
        (!box || box.open) && origin.isConnected;
      box?.close();
      if (action === 'restore' || action === 'variant' || prepare) {
        if (action !== 'restore') trashHistory([revision(response, result)]);
        if (!active) return notify('Updated · ' + result);
        if (comparison) setView();
        selectPaths([result]);
        if (prepare) return createVariation((targets.length ? targets : [{}]).map(link => ({ ...link,file:library + result })));
        return notify((action === 'variant' ? 'Created ' : 'Restored ') + result);
      }
      if (!active || origin.asset !== asset) return notify('Selection or version changed');
      historyPanel(asset, result.sort((a,b) => b.time - a.time), !!origin.flags.track, {
        variation: (version, panel) => {
          if (confirm('Create an independent project copy for your agent to reference?')) run('variation', version, '', panel);
        },
        run, track: value => flag([origin], 'track', value),
        compare: (a, b) => compareHistory(origin, a, b), copy: copyReference
      });
    } catch {
      if (box) box.ariaBusy = 'false';
      const message = 'Version unavailable · Check for external changes, snapshot limits or a full disk.';
      if (box?.open) box.prepend(element('p', message));
      else notify(message);
    }
  }
  run(requested, row);
}

function compareHistory(tile, first, second) {
  const saved = row => {
    const variant = createTile({ ...tile.asset, url: row.url }, true);
    variant.revision = row;
    variant.baseAsset = tile.asset;
    variant.originTile = tile;
    variant.label.textContent = row.name || new Date(row.time).toLocaleString();
    variant.button.title = 'Saved version · ' + tile.title;
    gallery.append(variant);
    return variant;
  };
  setView(tile, [saved(first), second ? saved(second) : tile]);
}

function resetIssues(tile) {
  tile.issues = [];
  tile.ignoredIssues = new Set();
  tile.querySelector('.issue')?.remove();
}
function reportIssue(tile, { type, message, line, warning }) {
  if (typeof type !== 'string' || typeof message !== 'string') return;
  if (!['Sandbox','JavaScript','Promise','Resource','SVG','Canvas','Layout','WebGL','Empty','Image'].includes(type)) return;
  message = message.split(/[\r\n]/)[0].replace(/(?:https?|file|data|blob):\S+|[A-Za-z]:\\\S+|(?:token|password|secret|key)\s*[:=]\s*\S+/gi,'[redacted]');
  const text = (type === 'Sandbox' ? 'Environment · ' : warning ? 'Possible ' : '') + type +
    (Number.isSafeInteger(line) && line > 0 ? ' at line ' + line : '') + ' · ' + message.slice(0, 200);
  tile.issues ??= [];
  if (tile.ignoredIssues?.has(text) || tile.issues.includes(text) || tile.issues.length >= 12) return;
  tile.issues.push(text);
  let badge = tile.querySelector('.issue');
  if (!badge) {
    badge = button('', () => issuesFor(tile));
    badge.className = 'issue';
    tile.append(badge);
  }
  badge.textContent = '⚠ ' + tile.issues.length;
  badge.title = badge.ariaLabel = tile.issues.length + ' issues · ' + tile.title;
}
function issuesFor(tile) {
  const box = dialog('Design issues');
  box.append(element('small', tile.title));
  const list = tile.issues || [];
  if (!list.length) box.append(element('p', 'No issues reported in this preview.'));
  for (const text of list) {
    const row = element('section', text);
    const actions = element('div', null, 'row');
    actions.append(button('Copy', () => copyReference(text, 'Issue copied')), button('Ignore', () => {
      tile.ignoredIssues ??= new Set();
      tile.ignoredIssues.add(text);
      tile.issues = list.filter(t => t !== text);
      const badge = tile.querySelector('.issue');
      if (!tile.issues.length) badge?.remove();
      else if (badge) badge.textContent = '⚠ ' + tile.issues.length;
      box.close();
    }));
    row.append(actions);
    box.append(row);
  }
  const footer = element('div', null, 'row');
  footer.append(button('Recheck', () => {
    box.close();
    resetIssues(tile);
    if (!galleryView) locate(tile);
    renderer.prioritize(tile);
    syncArt(tile.art, true);
  }));
  const relevant = list.filter(text => !text.startsWith('Environment · '));
  if (relevant.length) footer.append(button('Copy issues to AI', () => {
    copyReference('In ' + JSON.stringify(library + tile.title) + '\n\nIssues:\n' +
      relevant.map((text,i) => (i+1) + '. ' + text).join('\n') + '\n\nTask: Fix these issues while preserving the design.', 'Issues copied');
    box.close();
  }, true));
  box.append(footer);
}

let flags = new Map();
function applyFlags(tile) {
  tile.flags = flags.get(tile.title) || {};
  const { favorite, approved, position, size } = tile.flags;
  const label = [favorite && 'favorite', approved && 'approved', (position || size) && 'locked'].filter(Boolean).join(' ');
  tile.classList.toggle('fixed-size', !!size);
  for (const button of [tile.button, tile.tree]) if (button) {
    button.dataset.marks = label;
    drawMarks(button);
  }
}
function flag(items, key, value = true) {
  for (const tile of items) {
    const next = { ...tile.flags };
    for (const k of key === 'both' ? ['position','size'] : [key]) next[k] = value;
    if (next.size && !tile.flags.size) {
      sizes.set(sizeKey(tile.title), [tile.w, tile.h, tile.scale]);
      tile.manual = true;
    }
    if (Object.values(next).some(Boolean)) flags.set(tile.title, next);
    else flags.delete(tile.title);
    applyFlags(tile);
  }
  if (['size','both'].includes(key) && value) saveSizes();
  if (['position','both'].includes(key) && value && !free) {
    for (const tile of items) positions.set(tile.title, [tile.x, tile.y]);
    pinLayout();
    checkPlacement = true;
    layout();
    savePositions();
    remember();
  }
  saveFlags();
  updateSelectionTools();
  if (['favorite','approved'].includes(key) && search.value.startsWith('#')) filter();
}
function present(items) {
  const designs = items.filter(t => !isNote(t) && t.folder !== trash);
  if (!designs.length) return notify('No designs to present');
  const view = camera();
  const focus = document.activeElement;
  presenting = true;
  renderer.suspend();
  presentation(designs, selected, () => {
    presenting = false;
    resize();
    applyView(view);
    renderer.refresh();
    focus?.focus({ preventScroll: true });
    resumeUpdates();
  });
}
let presenting = false;
function statusFilter(status) {
  setView();
  openFolder('');
  search.value = '#' + status;
  search.oninput();
  showSidebar(true);
}
let references = [];
function addReferences(links) {
  const added = links.map(link => ({ ...link, revision: targetOf(link)?.asset.url }));
  references = distinct([...references, ...added]).slice(-100);
  notify('Added to references · ' + references.length);
}
function savedReferences() {
  return references.map(link => {
    const target = targetOf(link);
    return { ...link, missing: link.missing || (!link.folder && (!target || target.asset.url !== link.revision)) };
  });
}
function buildReferences(note, save = false) {
  const items = note ? [note] : [...selectionSet];
  withNotes(items, () => {
    const links = noteLinks(noteContexts(items));
    if (note) return referenceBuilder(links, copyReference, [note.title]);
    const chosen = [...selectionLinks(), ...links];
    if (save) return addReferences(chosen);
    const scope = items.filter(t => t.note).map(t => t.title);
    if (references.length) scope.unshift(draftKey('selection', chosen));
    referenceBuilder([...savedReferences(), ...chosen], copyReference, scope);
  });
}
function createVariation(links = selectionLinks()) {
  if (!links.length) return;
  if (selected?.revision && links.some(link => link.version)) {
    if (!confirm('Create an independent copy of this version in your project for the agent?')) return;
    return versionsFor(selected,selected.revision,'variation');
  }
  const paths = ['', ...folderOrder].map(designFolder);
  variationPrompt(links, savedReferences(), paths, designFolder(selected?.folder), copyReference);
}
function toolbarMenu(button, actions) {
  button.onclick = () => {
    const rect = button.getBoundingClientRect();
    popup(rect.left, rect.bottom, actions());
  };
}
toolbarMenu(arrangeButton, alignmentActions);
toolbarMenu(aiTools, aiActions);

function exportWorkspace() {
  remember();
  try {
    const data = readWorkspace(storageId, collections.keys());
    const { workspace } = validateWorkspace(data, tiles, collections);
    saveBlob(new Blob([JSON.stringify(workspace, null, 2)], { type:'application/json' }), 'project.opencanvas.json');
  } catch { notify('Could not export workspace · Check stored preferences'); }
}

function reloadPreferences() {
  search.value = '';
  searchView = null;
  const view = openLibrary(library, collections.keys());
  for (const tile of tiles.values()) applyFlags(tile);
  renderTree();
  markFolder();
  filter();
  restoreView(view);
  indexNotes();
  renderer.refresh();
}

function importWorkspace() {
  const input = element('input');
  input.type = 'file';
  input.accept = '.json';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file || file.size > 16 * 1024 ** 2) return notify('Choose a workspace file under 16 MiB');
    try {
      const data = JSON.parse(await file.text());
      const { skipped } = validateWorkspace(data, tiles, collections);
      if (galleryView || updatesBlocked()) return notify('Return to Canvas and try again');
      const box = dialog('Import workspace');
      box.append(element('p', 'Merge keeps unlisted items. Replace resets layout and visual preferences. Designs and automatic version capture stay unchanged. Use Undo to recover the previous workspace.'));
      if (skipped.length) box.append(element('p', skipped.length + ' unavailable paths skipped · ' + skipped.slice(0,5).join(', ')));
      const row = element('div', null, 'row');
      function apply(merge) {
        try {
          remember();
          const { workspace } = validateWorkspace(data, tiles, collections);
          const changes = preferenceChanges(storageId, workspace, collections.keys(), merge);
          const before = applyPreferences(changes);
          record(forward => { applyPreferences(forward ? changes : before); reloadPreferences(); });
          box.close();
          reloadPreferences();
          notify('Workspace imported · ' + mod + '+Z to restore');
        } catch { box.append(element('p', 'Preferences unavailable. Check browser storage.')); }
      }
      row.append(button('Merge', () => apply(true), true), button('Replace', () => apply(false)));
      box.append(row);
    } catch { notify('Invalid workspace or unsupported version'); }
  };
  input.showPicker();
}
