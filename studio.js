import { readPreference, writePreference, readWorkspace, validateWorkspace, preferenceChanges, applyPreferences } from './portability.js';
import { editNote, renderNote } from './notes.js';
import { undo, redo, replaying, record, replayOperation, changes, mutate, latest, rebase } from './history.js';
import { arrangeComparison, freezeVariant, syncReading } from './comparison.js';
import { canvasType, connectClipboard, sharedSelection, artSize, capture, visualDialog, extractParts, bitmapPart, sourceDigest, validateMarkup } from './clipboard.js';
import { previewPrompt, draftKey, referenceBuilder, designProperties, contextText, distinct, variationPrompt, exampleBrief, examplePrompt, designInstructions } from './context.js';
import { element, button, dialog, palette, presentation, historyPanel, renderExplorer, parentPath, drawMarks } from './workspace.js';
import { adaptiveRenderer, previewCache, activate, stillRenderer } from './rendering.js';
import { caption as captionHeight, bounds, overlaps, settle, snap, pack, bottom, spatialIndex } from './geometry.js';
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
const stills = previewCache();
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
const panelEdge = () => width <= 730 ? 0 : sidebarEdge();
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
const toolIds = ['cursor', 'select', 'hand', 'note'];
let comparison,
  returnTool = 'cursor',
  tool = 'cursor',
  sidebarWasHidden,
  storageId;
let designWidth,
  designHeight,
  autoScale = true;
let region,
  hoverFrame,
  sequence = 0;
const isHand = () => space || tool === 'hand';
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
const visual = t =>
  t.asset.image ? 1 : comparison && comparison.widths.has(t)
    ? parseFloat(t.style.getPropertyValue('--factor')) || 1
    : galleryView
      ? 1
      : t.scale;
let picks = [],
  pendingPick;
function chooseTool(next) {
  tool = main.dataset.tool = next;
  for (const id of toolIds) $('#' + id).ariaPressed = id === tool;
  viewport.classList.toggle('hand', isHand());
  clearReference();
  renderer.refresh();
  viewport.focus({ preventScroll: true });
  saveSoon();
}
function clearReference() {
  if (picks.length && selected?.art.firstElementChild?.focused) inspect('clear');
  const hadPicks = picks.length;
  picks = [];
  if (hadPicks) updateCopyLabels();
  pendingPick = null;
  sequence++;
  region = null;
  cancelAnimationFrame(hoverFrame);
  outline.hidden = hoverBox.hidden = true;
  document.querySelectorAll('.extra-outline').forEach(el => el.remove());
  copyAI.title = 'Start a prompt with the selected files';
  if (deferred.length || measured.size) resumeUpdates();
}
const validRect = r => r && [r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width >= 0 && r.height >= 0;
function showBox(box, rect, tile = selected, name = '') {
  if (!tile || !validRect(rect)) {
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
}
function lockPick(pick) {
  if (!pendingPick?.extend) picks = [];
  picks = picks.filter(p => describe(p.link) !== describe(pick.link));
  picks.push(pick);
  updateCopyLabels();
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
  renderer.prioritize(tile);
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
  const tile = event.target.closest('.art')?.parentElement;
  const hovered = event.target.closest('.tile');
  if (hovered && !pan) handles(hovered);
  if (!isHand() && !pan) renderer.prioritize(tile);
});
viewport.onpointerleave = () => {
  renderer.prioritize(null);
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
    pendingPick = null;
    if (tool === 'note') openNote(undefined, event);
    else if (stopped && !selected.asset.image) notify('Play to select an element, or drag to select a region');
    return;
  }
  lockPick({ link: regionLink(selected, rect), rect, tag: 'Region' });
});
viewport.onpointercancel = () => {
  if (region) clearReference();
  if (pan) cancelDrag();
};
function focusMessage(data, tile) {
  if (Array.isArray(data.anchors)) {
    if (data.generation === tile.anchorGeneration) updatePins(tile, data.anchors);
    return;
  }
  if ([data?.reading?.x, data?.reading?.y].every(Number.isFinite)) {
    const previous = tile.reading ?? { x: 0, y: 0 };
    tile.reading = { x: data.reading.x, y: data.reading.y };
    if (
      comparison &&
      $('#sync-scroll').ariaPressed === 'true' &&
      tile.art.matches(':hover') &&
      (previous.x !== tile.reading.x || previous.y !== tile.reading.y)
    ) {
      for (const peer of comparison.visible) if (peer !== tile) {
        peer.reading = { ...tile.reading };
        inspect('restore', tile.reading, peer);
      }
    }
    if (tile.links?.some(l => l.region)) updatePins(tile);
    if (tile === selected && picks.length) {
      for (const pick of picks) {
        pick.rect.x += previous.x - tile.reading.x;
        pick.rect.y += previous.y - tile.reading.y;
      }
      if (validRect(data.rect) && picks.at(-1)?.link.target) picks.at(-1).rect = data.rect;
      paintPicks();
    }
    hoverBox.hidden = true;
  } else if (picking() && data.seq === sequence && !region) {
    if (data.inspect === 'hover') {
      if (tile.art.matches(':hover')) showBox(hoverBox, data.rect, tile, String(data.tag).slice(0, 30));
      return;
    }
    if (tile !== selected) return;
    if (data.inspect === 'properties' && Array.isArray(data.values) && picks.at(-1)?.link.target) {
      if (!data.values.length) return notify('Target unavailable');
      const values = data.values.slice(0, 120).filter(pair => Array.isArray(pair) && pair.length === 2 &&
        pair.every(v => typeof v === 'string' && v.length <= 320));
      return designProperties(values, selectionLinks().at(-1), copyReference, addReferences);
    }
    if (data.inspect === 'restored' && Array.isArray(data.results)) {
      picks = picks.flatMap((pick, i) => {
        if (!pick.link.target) return [pick];
        const result = data.results[i];
        return validRect(result?.rect)
          ? [{ ...pick, rect: result.rect, link: { ...pick.link, target: String(result.target || pick.link.target).slice(0, 240), text: String(result.text ?? '').slice(0, 56) } }]
          : [];
      });
      paintPicks();
      if (!picks.length) { updateCopyLabels(); notify('Target unavailable'); }
      return;
    }
    if (data.inspect === 'missing') {
      clearReference();
      return notify('Target unavailable');
    }
    if (data.inspect === 'pick' && data.rect && typeof data.target === 'string') {
      const rect = data.rect;
      if (!validRect(rect)) return;
      const link = data.target
        ? { target: data.target.slice(0, 240), tag: String(data.tag || '').slice(0, 32), text: String(data.text || '').slice(0, 64) }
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

const renderer = adaptiveRenderer(onscreen, () => {
  const { left, top } = camera();
  return { selected, zoom, paused: stopped, expanded: !!galleryView, inspecting: picking(),
    center: { x: (left + width / 2) * 100 / zoom, y: (top + height / 2) * 100 / zoom } };
}, syncArt, releaseArt);
const previewFrames = new WeakMap();

function handles(tile) {
  if (galleryView || tile.flags.size || tile.querySelector('[data-resize]')) return;
  tile.append($('#resize-handles').content.cloneNode(true));
}
function releaseArt(art) {
  renderer.cancel(art);
  clearTimeout(art.loadTimer);
  art.replaceChildren();
  art.parentElement?.querySelectorAll('.pin,[data-resize]').forEach(node => {
    if (node !== pan?.capture && node !== document.activeElement) node.remove();
  });
}

const lightweight = stillRenderer(renderer, onscreen, stills, showMedia, () => ({ stopped, zoom }));

function syncArt(art, reload = false) {
  const tile = art.parentElement;
  if (!tile || presenting || document.hidden || (galleryView && (comparison ? !comparison.visible.has(tile) : tile !== selected))) {
    return releaseArt(art);
  }
  if (reload) {
    releaseArt(art);
    art.failed = null;
  }
  if (selectionSet.has(tile)) handles(tile);
  if (tile.asset.format === 'md') {
    if (!art.firstChild) renderNote(art, tile.asset);
    return;
  }
  if (tile.links?.length && $('#pins').ariaPressed === 'true' && !tile.querySelector('.pin')) refreshPins(tile);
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
      if (!current.onload && (galleryView || tile.links?.length || (picking() && renderer.target === tile)))
        activate(current).catch(() => notify('Inspector unavailable'));
    }
    return;
  }
  clearTimeout(art.loadTimer);
  const media = clone(live ? 'html' : 'svg');
  media.asset = asset;
  media.focused = live && (!!galleryView || (picking() && (tile === renderer.target || tile === selected)) || !!tile.links?.length || asset.format === 'svg');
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
      if (tile.links?.length) refreshPins(tile);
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
  playback.title = playback.ariaLabel = (stopped ? 'Play' : 'Pause') + ' live previews in Canvas';
  playback.disabled = layoutButton.disabled;
  renderer.refresh();
}
playback.onclick = () => {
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
  if (!temporary) tiles.set(path, tile);
  renderer.observer.observe(tile.art);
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
  folderOrder = renderExplorer(sideFolders, collections, gallery, expanded, loadOrder('/'), order.compare, locate, togglePreview);
}
function locate(tile, event = {}) {
  if (!tile?.isConnected) return;
  if (tile.hidden && tile.note?.links.some(l => targetOf(l))) return locateNote(tile);
  setView(false);
  if (tile.hidden || search.value) openFolder(tile.folder);
  if (width <= 730) showSidebar(false);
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
  if (!row || row === trashButton || e.dataTransfer.getData('application/x-canvas-move') !== location.pathname) return;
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
const projectId = location.pathname.split('/').at(-2);
const fresh = !location.hash && !readPreference('studio:' + projectId);
const events = new EventSource(fresh ? 'events?first' : 'events');
events.onopen = events.onerror = () => {
  const online = events.readyState === EventSource.OPEN;
  connection.classList.toggle('online', online);
  connection.textContent = online ? 'Live sync' : 'Reconnecting…';
};

function openLibrary(root, folders, project) {
  storageId = project;
  connectClipboard(storageId, () => copied);
  flags = new Map(readPreference('marks:' + project));
  sizes = new Map(readPreference('sizes:' + project));
  library = root;
  select(null);
  const preferences = readPreference('studio:' + storageId) ?? {};
  $('#pins').ariaPressed = preferences.pins !== false;
  if ([...$('#comparison').options].some(o => o.value === preferences.comparison))
    $('#comparison').value = preferences.comparison;
  const known = new Set(folders);
  expanded = new Set(Array.isArray(preferences.expanded) ? preferences.expanded.filter(p => known.has(p)) : []);
  if (toolIds.includes(preferences.tool)) chooseTool(preferences.tool);
  setPlayback(preferences.stopped === true);
  folder = preferences.folder === trash || known.has(preferences.folder) ? preferences.folder : '';
  if (folder !== trash) expandTo(parentPath(folder));
  sidebar.hidden = main.clientWidth <= 730 || preferences.hidden === true;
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
  return presenting || assigningRename || movingFiles || replaying || changingTrash;
}
const deferred = [];
let filling = false;
function resumeUpdates() {
  queueMicrotask(() => {
    if (document.hidden || pan || region || filling || updatingFiles()) return;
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
  if (!document.hidden && !pan && !region && !filling && !updatingFiles()) return updateLibrary(batch);
  // Coalesce deltas during long gestures, presentations and background sessions.
  if (batch.root) deferred.length = 0;
  let last = deferred.at(-1);
  if (!last || last.remaining) deferred.push(last = { changes: new Map() });
  const { assets, ...metadata } = batch;
  Object.assign(last, metadata);
  for (const asset of assets) last.changes.set(asset.path, asset);
};
function updateLibrary({ assets, root, folders, deleted, trashRevision, project, remaining, fitAll }) {
  // Yield the first paint before building offscreen captions. Keep subsequent SSE
  // messages ordered and restore existing cameras against a complete layout.
  if (fresh && !(root && tiles.size) && !fitAll && !free && !location.hash && assets.length > 192 &&
      (remaining || tiles.size < 96 && assets.every(a => a.url && !tiles.has(a.path)))) {
    if (!remaining) assets.sort((a,b) => order.compare(a.path,b.path));
    const tail = assets.splice(tiles.size ? 192 : 48);
    deferred.unshift({ assets:tail, remaining:true });
    filling = true;
    requestAnimationFrame(() => setTimeout(() => { filling = false; resumeUpdates(); }, 0));
  }
  const initial = root && root !== library;
  if (initial) openLibrary(root, folders, project);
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
    for (const { path, url } of assets) {
      const old = !url && tiles.get(path);
      if (!old) continue;
      const next = addedPaths.get(key(old.asset));
      if (!next) continue;
      renameInOrder(path, next, old.folder);
      if (selectionSet.has(old)) pendingSelection = [...selectionSet].map(t => addedPaths.get(key(t.asset)) || t.title);
    }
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
      tile.note = readNote(asset.excerpt ?? '');
      tile.note.partial = !!asset.partial;
      if (!asset.partial) tile.note.original = asset.excerpt;
      if (asset.partial && !tile.note.header && asset.excerpt.startsWith('Status: ')) {
        completeNote(tile).then(() => { indexNotes(); filter(); }).catch(() => notify('Note unavailable'));
      }
      changedNotes.push(tile);
    }
    if (tile === selected) {
      formats.hidePopover();
      if (!picking() || pendingPick) clearReference();
    }
    if (current) {
      resetIssues(tile);
      for (const link of tile.links || []) {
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
  if (comparison && comparison.items.some(t => !t.isConnected || (t.originTile && !t.originTile.isConnected))) setView(false);
  if (added || removed || folders) {
    updateFolders(folders);
    if (folder && folder !== trash && !collections.has(folder)) openFolder('');
    else {
      markFolder();
      filter();
    }
  } else if (refilter || changedNotes.length) filter();
  if (comments.length || changedNotes.length) {
    if (removed || added || folders) indexNotes();
    else if (changedNotes.length) updateNotes(changedNotes);
  }
  if (initial) {
    const active = readPreference(viewKey(folder))?.active;
    if (!location.hash && active && tiles.has(active) && !tiles.get(active).hidden) select(tiles.get(active));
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
  if (comparison && tile) {
    anchor = tile;
    return updateSelection(new Set([tile]), tile);
  }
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
  const count = next.size;
  if (!pan?.box) {
    renderer.schedule();
    if (library) saveSoon();
  }
  if (!pan?.box && selected && selected.folder !== trash && expandTo(selected.folder)) {
    renderTree();
    saveSoon();
  }
  if (selected && !sidebar.hidden && !pan?.box) selected.tree?.scrollIntoView({ block: 'nearest' });
  $('#arrange').hidden = count < 2 || !!galleryView;
  let designs = 0;
  for (const tile of next) if (!isNote(tile) && ++designs === 2) break;
  $('#compare').hidden = !comparison && (!!galleryView || designs < 2);
  if (galleryView && count && !comparison) designLink();
  if (!count) setView(false);
  if (comparison && gallery.classList.contains('overlay')) {
    for (const tile of comparison.items) tile.classList.toggle('above', tile === selected);
  }
  $('#selection span').textContent = count > 1 ? count + ' files' : (selected?.asset.name ?? '');
  selection.title = count
    ? 'Copy path' +
      (count > 1 ? 's' : '') +
      ' (' +
      mod +
      '+Shift+C)' +
      (count === 1 ? ' · ' + library + selected.title : '')
    : '';
  selection.querySelector('svg').toggleAttribute('hidden', count > 1);
  remove.hidden = !count || folder === trash || !!selected?.revision;
  restore.hidden = !count || folder !== trash;
  formats.hidePopover();
  const note = isNote(selected) && count === 1;
  $('#formats').disabled = count !== 1 || note || !!selected?.asset.image;
  preview.disabled = count !== 1 || (note && folder === trash);
  if (!galleryView) updatePreviewButton();
  $('#selection-tools').disabled = !count || folder === trash;
  copyAI.disabled = selection.disabled = $('#copy').disabled = !count;
  downloadButton.disabled = !count || downloadButton.ariaBusy === 'true';
  updateCopyLabels();
}
function updateCopyLabels() {
  const count = selectionSet.size;
  $('#copy').title = picks.length ? 'Copy selection' : selected?.asset.image && count === 1 ? 'Copy image' : 'Copy original source';
  const action = picks.length ? 'Download selection' : count > 1 ? 'Download ' + count + ' originals as ZIP' : 'Download original';
  downloadButton.title = downloadButton.ariaLabel = action + ' (' + mod + '+Shift+D)';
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
  const status = ['#approved', '#favorite'].includes(query) && query.slice(1);
  const byFolder = new Map([[folder, []]]);
  if (!folder) for (const path of folderOrder) byFolder.set(path, []);
  for (const tile of gallery.children) {
    if (!tile.asset || tile.revision) continue;
    const group = byFolder.get(tile.folder);
    if (query && !status) tile.key ??= normalize(tile.asset.title + ' ' + tile.title);
    const matches = !query || (status ? !!tile.flags[status] : tile.key.includes(query));
    const hidden = !group || !matches || !!tile.note?.links.some(link => targetOf(link));
    if (tile.hidden !== hidden) tile.hidden = hidden;
    if (!hidden) group.push(tile);
  }
  const previousGroups = new Map(groups.map(group => [group.path, group]));
  groups = [];
  visible = [];
  let designs = 0;
  for (const [path, items] of byFolder) {
    if (!items.length) continue;
    sortTiles(items);
    const previous = previousGroups.get(path);
    groups.push(previous?.items.length === items.length && items.every((item,i) => previous.items[i] === item)
      ? previous : { path, items });
    for (const tile of items) {
      if (!isNote(tile)) designs++;
      tile.index = visible.length;
      visible.push(tile);
    }
  }
  noteButton.disabled = folder === trash;
  $('#fit').disabled = playback.disabled = layoutButton.disabled = !visible.length;
  layout();
  if (reset) select(null);
  else {
    const remaining = [...selectionSet].filter(tile => tile.isConnected && !tile.hidden);
    if (remaining.length !== selectionSet.size) updateSelection(new Set(remaining), selected);
    if (!anchor?.isConnected || anchor.hidden) anchor = selected;
  }
  $('#stepper').hidden = designs < 2;
  $('#empty').hidden = visible.length > 0 || showDeleted;
  if (!visible.length && !showDeleted) showEmptyState(query);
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
  if (tile.group) tile.group.dirty = true;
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
function saveMap(key, values, previous) {
  try { writePreference(key, values.size ? [...values] : null, previous); }
  catch { notify('Could not save canvas preferences'); }
}
const saveSizes = () => saveMap('sizes:' + storageId, sizes);
const saveFlags = () => saveMap('marks:' + storageId, flags);
function moveSizes(from, to) {
  for (const link of references) {
    if (link.file === library + from || link.file.startsWith(library + from + '/')) {
      link.file = library + to + link.file.slice((library + from).length);
      link.revision = targetOf(link)?.asset.url;
    }
  }
  let moved = false;
  for (const [key, value] of [...flags]) {
    if (key !== from && !key.startsWith(from + '/')) continue;
    flags.delete(key);
    const path = to + key.slice(from.length);
    flags.set(path, value);
    if (tiles.has(path)) applyFlags(tiles.get(path));
    moved = true;
  }
  if (moved) saveFlags();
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
  const mode = readPreference(viewKey(folder))?.free;
  free = typeof mode === 'boolean' ? mode : !!positions.size;
  for (const tile of tiles.values()) restoreSize(tile);
}

function pinLayout() {
  if (free && positions.size) return;
  for (const tile of visible) if (!positions.has(tile.title)) positions.set(tile.title, [tile.x, tile.y]);
  free = true;
}

layoutButton.onclick = () => {
  if (pan || galleryView) return;
  if (free && visible.some(t => t.flags.position)) return notify('Unlock positions to regroup this workspace');
  const before = boardState();
  if (free) {
    free = false;
    for (const tile of visible) if (!tile.manual) restoreSize(tile);
  } else if (positions.size) free = true;
  else pinLayout();
  savePositions();
  layout();
  if (selected) {
    const edge = panelEdge();
    applyView({
      zoom,
      left: ((selected.x + selected.w / 2) * zoom) / 100 - (width + edge) / 2,
      top: ((selected.y + (selected.h + captionHeight) / 2) * zoom) / 100 - height / 2
    });
  } else if (free) fit();
  else applyView(initialView(zoom));
  boardChange(before);
  remember();
};
const loadPositions = (scope = folder) => new Map(readPreference(positionKey(scope)));
const savePositions = (points = positions, scope = folder, previous = scope) =>
  saveMap(positionKey(scope), points, positionKey(previous));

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
  const available = width - panelEdge() - gap;
  let left = 0,
    top = layer ? boardHeight + gap : 0,
    changed = false;
  for (const tile of visible) {
    if (positions.has(tile.title)) continue;
    if (left && left + tile.w + gap > available) {
      left = 0;
      top = boardHeight + gap;
    }
    place(tile, left, top, ++layer);
    positions.set(tile.title, [left, top]);
    changed = true;
    boardWidth = Math.max(boardWidth, left + tile.w);
    boardHeight = Math.max(boardHeight, top + tile.h + captionHeight);
    left += tile.w + gap;
  }
  if (checkPlacement) {
    const placed = visible.filter(t => t.flags.position);
    const index = visible.length > 100 ? spatialIndex(placed) : null;
    for (const path of positions.keys()) {
      const tile = tiles.get(path);
      if (!tile || tile.hidden || tile.flags.position) continue;
      const { dx, dy } = settle([tile], placed, 0, 0, '', index);
      if (dx || dy) {
        place(tile, tile.x + dx, tile.y + dy, tile.layer);
        changed = true;
        positions.set(path, [tile.x, tile.y]);
        boardLeft = Math.min(boardLeft, tile.x);
        boardTop = Math.min(boardTop, tile.y);
        boardWidth = Math.max(boardWidth, tile.x + tile.w);
        boardHeight = Math.max(boardHeight, bottom(tile));
      }
      placed.push(tile);
      index?.add(tile);
    }
    checkPlacement = false;
  }
  if (changed) savePositions();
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
  for (const group of groups) {
    const { path, items } = group;
    if (!folder) {
      const heading = group.heading ??= document.createElement('button');
      if (!heading.firstChild) {
        heading.title = path ? 'Open ' + path : 'Root files';
        heading.className = 'section-heading';
        const label = document.createElement('span'),
          count = document.createElement('small');
        label.textContent = folderLabel(path) || 'Root';
        count.textContent = items.length;
        heading.append($('#collection').content.querySelector('svg').cloneNode(true), label, count);
        if (path) heading.onclick = () => openFolder(path);
        else heading.disabled = true;
      }
      if (heading.style.top !== boardHeight + 'px') heading.style.top = boardHeight + 'px';
      headings.push(heading);
      boardHeight += 42;
    }
    const y = boardHeight;
    if (group.width !== available || group.dirty || !group.coords) {
      group.width = available;
      group.coords = pack(items, available, gap);
      group.dirty = false;
      for (const tile of items) tile.group = group;
    }
    group.coords.forEach(([x, dy], i) => {
      const tile = items[i];
      place(tile, x, y + dy);
      boardWidth = Math.max(boardWidth, x + tile.w);
      boardHeight = Math.max(boardHeight, bottom(tile));
    });
    boardHeight += rowGap();
  }
  if (sections.childElementCount !== headings.length || headings.some((el,i) => sections.children[i] !== el)) sections.replaceChildren(...headings);
  sizeCanvas();
}

function commitSize(tile, auto = false) {
  if (tile.flags.size) return;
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
  const { tile, axis, w, h, dx, dy, proportional } = pan;
  pan.frame = 0;
  adjustSize(tile, axis, w, h, (dx * 100) / zoom, (dy * 100) / zoom, proportional);
  if (!proportional && !pan.alt) {
    const match = snap(
      tile,
      neighbors(tile, pan.others ??= visible.filter(t => t !== tile)),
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
const viewKey = path => 'view:' + storageId + '/' + path;
let saveTimer;
function remember() {
  clearTimeout(saveTimer);
  if (!library) return;
  const view = { ...(searchView ?? galleryView ?? camera()), free };
  if (selected && !selected.revision && !searchView && folder !== trash) view.active = selected.title;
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
    writePreference(viewKey(folder), view);
    writePreference('studio:' + storageId, state);
  } catch {
    notify('Could not save canvas preferences');
  }
}
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(remember, 180);
}
viewport.onscroll = () => {
  if (!galleryView && onscreen.size) renderer.navigate();
  if (!galleryView && !searchView) saveSoon();
};
window.addEventListener('pagehide', remember);
for (const input of document.getElementsByName('background')) input.onchange = remember;
history.scrollRestoration = 'manual';

function resize() {
  if (presenting) return;
  const w = viewport.clientWidth,
    h = viewport.clientHeight;
  if (w === width && h === height) return;
  const rewrap = !free && w !== width;
  const refit = rewrap && Math.min(w, width) < 520 + gap * 2;
  const view = camera();
  if (width > 730 && w <= 730 && !sidebar.hidden && !pan) {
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
  if (galleryView) return comparison ? layoutComparison() : frameView(autoScale);
  if (!rewrap) sizeCanvas();
  viewport.scrollTo(originX + view.left, originY + view.top);
}
new ResizeObserver(resize).observe(viewport);

function restoreView() {
  resize();
  const saved = readPreference(viewKey(folder));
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
  saveSoon();
}

function zoomTo(value, x = (width + panelEdge()) / 2, y = height / 2, smooth = true) {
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
  if (!items && filling) {
    // Fit the complete collection when requested during initial indexing.
    while (deferred[0]?.remaining) {
      const batch = deferred.shift();
      updateLibrary({ ...batch, fitAll: true });
    }
  }
  if (comparison && items && selected?.revision) items = [comparison.origin];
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

function orderKey(scope) {
  if (scope === '/') return 'folders:' + storageId;
  return 'order:' + storageId + '/' + scope;
}
const loadOrder = (scope = folder) => new Map(readPreference(orderKey(scope)));
const saveOrder = (order = ranks, scope = folder, previous = scope) =>
  saveMap(orderKey(scope), order, orderKey(previous));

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
        const view = readPreference(viewKey(scope));
        if (view) {
          if (typeof view.active === 'string' && view.active.startsWith(from + '/'))
            view.active = to + view.active.slice(from.length);
          writePreference(viewKey(next), view, viewKey(scope));
        }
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
      if (partial.length && partial.every(item => item.url)) {
        moveHistory(items.slice(0, partial.length), partial);
        partial.forEach(({path}, i) => moveSizes(external[i].title, path));
      }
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
  const area = { x:left/scale, y:top/scale, w:(right-left)/scale, h:(bottom-top)/scale };
  for (const tile of neighbors(area, visible)) {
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
  if (event.target.closest('.pin,.issue')) return;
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
      if (tile.flags.size) return;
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
    if (tile.flags.position || (selectionSet.has(tile) && [...selectionSet].some(t => t.flags.position))) {
      select(tile, event);
      return;
    }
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
        if (!sidebar.hidden) selected.tree?.scrollIntoView({ block: 'nearest' });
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

function updatePreviewButton() {
  const back = galleryView && !comparison;
  const edit = !galleryView && selectionSet.size === 1 && isNote(selected);
  const fitButton = $('#fit');
  fitButton.title = fitButton.ariaLabel = back ? 'Fit design (Shift+1)' : 'Fit all designs (Shift+1)';
  preview.ariaLabel = back ? 'Canvas' : edit ? 'Edit note' : comparison ? 'Open active design in Focus' : 'Focus';
  preview.title = preview.ariaLabel + (back ? ' (Esc)' : ' (F)');
  preview.setAttribute('aria-keyshortcuts', back ? 'Escape F' : 'F');
  preview.querySelector('use').setAttribute('href', back ? '#grid' : edit ? '#note-icon' : '#expand');
}

// The saved Canvas camera is also the flag for Focus.
function setView(single) {
  if (single === !!galleryView || (single && selectionSet.size !== 1)) return;
  const previous = galleryView;
  const original = comparison && (comparison.origin ? [comparison.origin].filter(t => t.isConnected) : comparison.items.filter(t => t.isConnected && !t.hidden));
  if (single) {
    if (!review.hidden) toggleReview(false);
    sidebarWasHidden = sidebar.hidden;
    returnTool = tool;
  }
  if (!single && comparison) endComparison();
  galleryView = single ? camera() : null;
  sidebar.hidden = single || sidebarWasHidden;
  menu.ariaExpanded = !sidebar.hidden;
  main.classList.toggle('expanded', single);
  chooseTool(!single ? returnTool : comparison ? 'select' : 'cursor');
  if (!single) resumeUpdates();
  updatePreviewButton();
  if (original?.length) updateSelection(new Set(original), selected);
  designLink();
  resize();
  if (single) {
    if (!comparison) frameView();
  } else {
    if (!free) layout();
    applyView(previous);
  }
  // IntersectionObserver need not fire when the same tile stays visible.
  renderer.refresh();
  animate(viewport, [{ opacity: 0.7 }, { opacity: 1 }], 135);
}

function focusGallery() {
  setView(false);
  (selected?.button ?? viewport).focus({ preventScroll: true });
}
function togglePreview() {
  if (comparison) {
    const tile = selected.originTile || selected;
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
for (const id of toolIds) $('#' + id).onclick = () => chooseTool(id);
preview.onclick = togglePreview;

gallery.onclick = event => {
  if (!event.detail && !galleryView && event.target.closest('[data-resize]'))
    return resetSize(event.target.closest('.tile'));
  if (!event.detail && !galleryView && event.target.closest('.caption')) select(event.target.closest('.tile'), event);
};
function resetSize(tile) {
  if (tile.flags.size) return;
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
  if (origin !== 'null' || !source || document.hidden) return;
  const art = previewFrames.get(source);
  if (!onscreen.has(art) || art.firstElementChild?.contentWindow !== source) return;
  if (data?.issue) return reportIssue(art.parentElement, data.issue);
  if (Array.isArray(data?.measure)) return measurePreview(art, data);
  if (guide.open || svgExport.open || editor.open) return;
  if (data?.middlePan === 'end' && pan?.source === source && pan.id === data.pointerId) return cancelDrag();
  if (data?.middlePan === 'start' && [data.pointerId, data.screenX, data.screenY].every(Number.isFinite)) {
    if (art.matches(':hover')) startMiddlePan(data, source);
    return;
  }
  if (data?.inspect || data?.reading || data?.anchors || data?.context) {
    const tile = art.parentElement;
    if (data.context) {
      if (!art.matches(':hover') || ![data.x, data.y].every(Number.isFinite)) return;
      const rect = art.getBoundingClientRect();
      return contextFor(
        tile,
        rect.x + (data.x * visual(tile) * zoom) / 100,
        rect.y + (data.y * visual(tile) * zoom) / 100
      );
    }
    return focusMessage(data, tile);
  }
  if (pan) return;
  const active = document.activeElement;
  if (data?.zoom && [data.deltaY, data.clientX, data.clientY].every(Number.isFinite)) {
    if (!art.matches(':hover')) return;
    const frame = art.firstElementChild;
    const rect = frame.getBoundingClientRect();
    const scale = (visual(frame.closest('.tile')) * zoom) / 100;
    wheelZoom(data, rect.left + data.clientX * scale, rect.top + data.clientY * scale);
  } else if (data?.select && comparison && tool === 'cursor' && active?.contentWindow === source) {
    select(active.closest('.tile'));
  } else if (data?.select && !galleryView && !isHand() && !stopped) {
    if (active?.contentWindow === source || art.matches(':hover')) select(art.parentElement, data);
  } else if (
    typeof data?.canvasCopy === 'string' &&
    data.canvasCopy.length === 36 &&
    !galleryView &&
    folder !== trash &&
    active?.contentWindow === source && frameWindow() === source
  ) {
    copied = snapshot(data.canvasCopy);
    selected.button.focus({ preventScroll: true });
  } else if (active?.contentWindow === source && selected?.contains(active)) {
    if (data === 'canvas-keyboard' && !galleryView) selected.button.focus({ preventScroll: true });
    if (data === 'back-to-grid') galleryView ? focusGallery() : select(null);
  }
};

function showSidebar(open) {
  if (!review.hidden) toggleReview(false);
  if (open === !sidebar.hidden) return;
  const edge = panelEdge();
  sidebar.hidden = !open;
  menu.ariaExpanded = open;
  if (!free && !galleryView && width > 730) {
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
        if (response.headers.has('X-History-Conflict')) notify('History could not follow the move');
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
$('#help').onclick = () => {
  $('#guide-prompt').textContent = examplePrompt(designFolder());
  guide.showModal();
};
search.oninput = () => {
  if (!searchView) searchView = galleryView ?? camera();
  filter(true);
  if (search.value && free && visible.length) fit();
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
    if (twist && (twist.ariaExpanded === 'true') === (key === 'ArrowLeft')) return twist.click();
    const path = row.querySelector('[data-folder]')?.dataset.folder || row.title;
    if (key === 'ArrowLeft') return focus(collections.get(parentPath(path)) || allAssets);
    const child = rows[index + 1];
    if (twist && child && parentPath(child.querySelector('[data-folder]')?.dataset.folder || child.title) === path)
      focus(child);
    return;
  }
  focus(rows[key === 'Home' ? 0 : key === 'End' ? rows.length - 1 : index + (key === 'ArrowDown' ? 1 : -1)]);
};
$('nav').onclick = ({ target, detail }) => {
  const button = target.closest('[data-folder]');
  if (button && detail <= 1) {
    if (width <= 730) showSidebar(false);
    openFolder(button.dataset.folder);
  }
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
    if (items.length && items.length < urls.length) notify('Completed ' + items.length + ' of ' + urls.length + ' · Check Trash and Live sync');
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
  if (asset.excerpt !== undefined && !asset.partial) return asset.excerpt;
  const response = await fetch(asset.url);
  if (!response.ok) throw new Error();
  return response.text();
}

let revealNote;
function selectionLinks() {
  const fileLink = tile => ({ file: library + tile.title, ...(tile.revision && { version: tile.revision.id }) });
  if (selected && picks.length) {
    const viewport = artSize(selected).join('x');
    return picks.map(({ link, rect }) => ({
      ...fileLink(selected),
      ...link,
      bounds: [rect.x, rect.y, rect.width, rect.height].map(Math.round).join(','),
      viewport: link.viewport ?? viewport
    }));
  }
  return [...selectionSet].filter(t => !isNote(t)).map(fileLink);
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
    const [item] = revisions(response, [path]);
    if (asset) noteHistory(item, draft.previous, text, asset);
    const before = !asset && !galleryView ? boardState() : null;
    if (!asset && !galleryView && !draft.links.length && (!folder || folder === to)) {
      if (search.value) openFolder(folder);
      if (point || free) {
        pinLayout();
        const [x, y] = point ?? pastePoints([{ x: 0, y: 0, w: 248, h: 152 }])[0];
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
    notify('Saved · ' + path);
  }
  editNote({ asset, to, links, event, library, source, committed });
}

window.addEventListener('pagehide', () => {
  renderer.suspend();
});
window.addEventListener('pageshow', e => {
  if (!e.persisted) return;
  connectClipboard(storageId, () => copied);
  renderer.schedule();
});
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
  if (!selected || !canvasClipboard(event) || !event.clipboardData || !getSelection()?.isCollapsed) return;
  if (picks.length) { event.preventDefault(); return copyInternal(); }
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
  const { x: minX, y: minY, w, h } = bounds(items);
  const x = ((left + (pointer ? pointer.x - rect.left : (width + edge) / 2)) * 100) / zoom;
  const y = ((top + (pointer ? pointer.y - rect.top : height / 2)) * 100) / zoom;
  const offset = lastPaste?.x === x && lastPaste.y === y && lastPaste.folder === folder ? lastPaste.offset + 24 : 0;
  lastPaste = { x, y, offset, folder };
  const dx = Math.max(((left + edge + 12) * 100) / zoom, x - w / 2) - minX + offset;
  const dy = Math.max(((top + 12) * 100) / zoom, y - (h + captionHeight) / 2) - minY + offset;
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
    trashHistory(result, true, before && boardAction(before));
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
document.addEventListener('paste', async event => {
  if (!canvasClipboard(event) || !event.clipboardData) return;
  const data = event.clipboardData,
    current = copied;
  const text = data.getData('text/plain'),
    html = data.getData('text/html'),
    files = [...data.files];
  const token = data.getData(canvasType);
  const local = current && token === current.token && !!current.token;
  event.preventDefault();
  const destination = folder;
  const matched = local || (text && current?.digest && (await sourceDigest(text)) === current.digest);
  if (galleryView || destination !== folder) return;
  if (matched) return pasteLocal(current);
  if (token) {
    const scope = folder;
    const items = await sharedSelection(token, tiles);
    if (!items?.length || scope !== folder || galleryView) return notify('Copy the current selection again');
    return pasteSelection(items);
  }
  if (files.length) return importFiles(files);
  if (text || html) pasteText(text, html);
});

async function copy(paths) {
  if (!paths && picks.length) return copyInternal();
  if (!paths && selected?.asset.image && selectionSet.size === 1) return copyImage(selected);
  try {
    const original = selectionSet;
    const assets = paths ? [] : selectionInOrder().map(tile => [tile, tile.asset]);
    const items = !paths && folder !== trash && !selected?.revision ? captureItems() : null;
    let text;
    if (paths) text = paths.map(path => library + path).join('\n');
    else if (selectionSet.size === 1) text = await sourceText(selected.asset);
    else {
      const parts = [];
      for (const [,asset] of assets) {
        if (asset.image) {
          parts.push(library + asset.path);
          continue;
        }
        parts.push('--- ' + library + asset.path + ' ---\n' + (await sourceText(asset)));
      }
      text = parts.join('\n\n');
    }
    if (!paths && (selectionSet !== original || assets.some(([tile, asset]) => tile.asset !== asset)))
      return notify('Selection changed · Copy again');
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
    return true;
  } catch {
    notify('Could not copy to the clipboard');
  }
}
function noteContexts(items) {
  return items.map(t => ({
    body: t.note.body, path: library + t.title,
    links: t.note.links.map(link => ({ ...link, target: link.recovered || link.target, missing: missingLink(link) }))
  }));
}
function promptText(links = selectionLinks(), notes = noteContexts([...selectionSet].filter(t => t.note)), detailed = false, reply = 0) {
  const prompt = contextText(links, detailed);
  return [prompt && prompt + '\n\nTask: ', instructions(notes, detailed, reply)].filter(Boolean).join('\n\n');
}
copyAI.onpointerenter = copyAI.onfocus = () => {
  copyAI.title = !selected
    ? 'Select a design or note to start a prompt'
    : selectionSet.size > 5
      ? 'Start a prompt with ' + selectionSet.size + ' files'
      : promptText().slice(0, 300) + '…';
};
copyAI.onclick = () => {
  if (selected) withNotes([...selectionSet], () => copyReference(promptText(), 'Prompt copied · Paste in chat'));
};
function designFolder() {
  return (library ?? 'assets/') + (folder && folder !== trash ? folder + '/' : '');
}
const brief = $('#brief');
brief.value = exampleBrief;
brief.oninput = () => { $('#instructions').disabled = !brief.value.trim(); };
$('#instructions').onclick = () => copyReference(
  examplePrompt(designFolder(), brief.value.trim()), 'Prompt copied · Paste it in your agent’s chat'
);
$('#import-start').onclick = () => $('#import').click();
$('#learn').onclick = () => $('#help').click();
$('#copy-example').onclick = async () => {
  if (await copyReference($('#guide-prompt').textContent, 'Example copied · Paste it in chat')) guide.close();
};
$('#clear-search').onclick = () => {
  search.value = '';
  search.oninput();
};
$('#fit').onclick = () => galleryView && !comparison ? frameView() : fit();
$('#commands kbd').textContent = mod + ' K';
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
    if (tile !== selected || tile.asset !== asset) return notify('Selection changed. Please try again.');
    if (button.id === 'export') return await vector(tile, source, svgExport, download, notify);
    const name = asset.name.replace(/\.[^.]+$/, '.' + format);
    const image = format === 'png';
    const result = image ? await png(tile, source) : await vector(tile, source);
    if (tile !== selected || tile.asset !== asset) return notify('Selection changed. Please try again.');
    if (save) {
      return saveBlob(image ? result : new Blob([result], { type: 'image/svg+xml' }), name);
    }
    if (image) await navigator.clipboard.write([new ClipboardItem({ 'image/png': result })]);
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

document.onkeydown = event => {
  const { key, code, target, shiftKey } = event;
  if (document.querySelector('dialog.workspace[open],dialog.stage[open]') || $('#context').matches(':popover-open')) return;
  if (key === 'Escape' && target.matches('#comparison,#blend,#device,#custom-width')) {
    viewport.focus({ preventScroll: true });
    if (galleryView) focusGallery();
    return;
  }
  if (key === 'Escape' && !review.hidden && !editor.open && !guide.open && !svgExport.open) return toggleReview(false);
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
    if (letter === 'k') return run(commands);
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
    if (letter === 'c' && !getSelection()?.isCollapsed) return;
    if (letter === 'c' && picks.length) return run(() => copyInternal());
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
  if (key === 'F10' && shiftKey) return run(() => {
    const row = target.closest('.tree-file, .collection, .caption');
    if (!row) return contextFor(selected, innerWidth / 2, innerHeight / 2);
    const { left, bottom } = row.getBoundingClientRect();
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: left, clientY: bottom }));
  });
  if (picks.at(-1)?.link.target && (key === 'ArrowUp' || key === 'ArrowDown')) {
    return run(() => inspect(key === 'ArrowUp' ? 'parent' : 'child', { seq: ++sequence }));
  }
  if (code === 'Space' && !target.closest('button:not(.caption)')) return run(() => spaceMode(true));
  if (key.startsWith('Arrow') && target.type !== 'radio') return run(() => move(key.slice(5), shiftKey), true);
  if (shiftKey && (code === 'Digit1' || key === '1')) return run($('#fit').onclick);
  if (shiftKey && (code === 'Digit2' || key === '2') && selected) return run(() => fit(selectionSet));
  if (key === 'Enter' && event.repeat) return event.preventDefault();
  if (key === 'Delete') {
    if (target.matches('#folders [data-folder]'))
      return run(() => target.parentElement.querySelector('.remove-folder').click());
    if (selected && !selected.revision && folder !== trash) return run(() => remove.click());
  }
  if (key === 'F2' && !selected?.revision && folder !== trash)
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
  if (letter === 'n') return run(() => (picks.length && tool === 'select' ? openNote() : noteButton.click()));
  if (letter === 'h') return run(() => chooseTool('hand'));
  if (key === '/')
    return run(() => {
      showSidebar(true);
      search.select();
    });
};

async function replay(forward = false) {
  if (!(forward ? redo : undo).length || updatingFiles() || pan) return;
  setView(false);
  try {
    await replayOperation(forward);
    notify(forward ? 'Redone' : 'Undone');
  } catch {
    notify('History stopped · File or workspace changed. Check Live sync.');
  } finally { resumeUpdates(); }
}
function boardState() {
  return { free, scope: folder, points: new Map(positions), sizes: new Map(sizes), view: camera() };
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
        const path = entry[0].split('\0')[0];
        if (flags.get(path)?.[map === sizes ? 'size' : 'position']) continue;
        if (entry[i + 1]) map.set(entry[0], entry[i + 1]);
        else map.delete(entry[0]);
      }
    }
    free = modes[i] || visible.some(t => t.flags.position && positions.has(t.title));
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
  if (response.headers.has('X-History-Conflict')) notify('History could not follow the move');
  if (response.headers.has('X-Note-Conflicts')) notify('Some notes changed · Check references in Notes');
  const versions = response.headers.get('X-Revisions')?.split(',') ?? [];
  return paths.map((path, i) => ({
    path,
    url: location.pathname + 'files/' + path.split('/').map(encodeURIComponent).join('/') + versions[i]
  }));
}
function trashHistory(items, created = true, board) {
  if (!items.length || items.some(i => !i.url || i.url.endsWith('undefined'))) return;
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
  const moving = pan.moving ??= [...selectionSet];
  const others = pan.others ??= visible.filter(t => !selectionSet.has(t));
  const box = pan.boxBounds ??= bounds(moving);
  const translated = { ...box, x: box.x + dx, y: box.y + dy };
  const nearby = neighbors(translated, others);
  const match = pan.alt
    ? { x: 0, y: 0, guides: [] }
    : snap(translated, nearby, 600 / zoom);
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
  items = items.filter(t => !t.flags.position);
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

function layoutComparison() {
  if (!comparison) return;
  let scale;
  ({ designWidth, designHeight, scale } = arrangeComparison(comparison, selected, width, height, zoom));
  applyView({ left: (designWidth * scale - width) / 2, top: (designHeight * scale - height) / 2, zoom: scale * 100 });
  renderer.refresh();
}
function toggleCompare() {
  if (comparison) return setView(false);
  const items = selectionInOrder().filter(t => !isNote(t));
  if (items.length < 2 || galleryView) return notify('Select at least two designs');
  startComparison(items);
}
function startComparison(items, origin) {
  for (const option of [...$('#comparison').options].slice(3)) option.disabled = items.length !== 2;
  if ($('#comparison').selectedOptions[0].disabled || origin) $('#comparison').value = 'Side by side';
  const tile = items.includes(selected) ? selected : items[0];
  select(tile);
  comparison = { items, origin, readings: new Map(items.map(t => [t,t.reading])), capture:new AbortController(), visible: new Set(), auto: true, widths: new Map() };
  if ($('#sync-scroll').ariaPressed === 'true') syncReading(comparison, tile);
  if (items.length > 12) notify('Showing up to 12 designs per page · Use arrows to continue');
  $('#freeze-pair').ariaPressed = 'false';
  $('#freeze-pair').textContent = 'Pause';
  main.classList.add('comparing');
  setView(true);
  history.replaceState(null, '', location.pathname);
  $('#comparison').hidden = $('#sync-scroll').hidden = $('#compare').hidden = false;
  $('#compare').title = 'Exit Compare (C)';
  $('#compare').ariaPressed = 'true';
  if (origin) indexNotes();
  layoutComparison();
}
function stepComparison(delta) {
  const items = comparison.items;
  select(items[(items.indexOf(selected) + delta + items.length) % items.length]);
  layoutComparison();
}
function endComparison() {
  comparison.capture.abort();
  $('#comparison-tools').hidden = true;
  gallery.classList.remove('overlay');
  delete gallery.dataset.mode;
  for (const tile of comparison.items) {
    tile.reading = comparison.readings.get(tile);
    frameWindow(tile)?.postMessage({ paused: false }, '*');
    inspect('restore', tile.reading || { x: 0, y: 0 }, tile);
    tile.classList.remove('variant', 'above');
    if (tile.revision) {
      renderer.forget(tile.art);
      tile.remove();
    }
    for (const key of ['left', 'top', 'width', 'height', '--factor', '--individual']) tile.style.removeProperty(key);
  }
  const historyView = comparison.origin;
  comparison = null;
  if (historyView) indexNotes();
  main.classList.remove('comparing');
  $('#comparison').hidden = $('#sync-scroll').hidden = true;
  $('#compare').ariaPressed = 'false';
  $('#compare').title = 'Compare selected designs (C)';
}
$('#blend').oninput = e => gallery.style.setProperty('--blend', e.target.value + '%');
$('#flip').onclick = () => stepComparison(1);
$('#recover').onclick = () => versionsFor(comparison.origin);
$('#freeze-pair').onclick = e => {
  comparison.capture.abort();
  comparison.capture = new AbortController();
  comparison.paused = !comparison.paused;
  e.currentTarget.ariaPressed = comparison.paused;
  e.currentTarget.textContent = comparison.paused ? 'Play' : 'Pause';
  for (const t of comparison.items) frameWindow(t)?.postMessage({ paused: comparison.paused }, '*');
  if (comparison.paused) {
    clearReference();
    notify('Static comparison · Play to inspect or scroll');
  }
  renderer.refresh();
};
$('#compare').onclick = toggleCompare;
$('#comparison').onchange = () => {
  if ($('#comparison').value === 'Difference') notify('Live visual difference · Dynamic content and fonts may vary');
  comparison.auto = true;
  layoutComparison();
};
$('#sync-scroll').onclick = e => {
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
    const versions = items.map(t => t.asset);
    const scope = folder, previous = selectionSet, request = sequence;
    const partial = items.filter(t => t.note?.partial);
    for (let i = 0; i < partial.length; i += 6) await Promise.all(partial.slice(i,i+6).map(completeNote));
    if (scope !== folder || selectionSet !== previous || sequence !== request || items.some((t,i) => !t.isConnected || versions[i] !== t.asset))
      return notify('Selection changed · Try again');
    return run();
  } catch { notify('Could not load all notes · Check Live sync'); }
}
const anchored = new Set();
function assignAnchors(tile, anchors) {
  tile.anchorGeneration = (tile.anchorGeneration || 0) + 1;
  tile.anchors = anchors;
  tile.links = anchors.map(a => a.link);
  if (anchors.length) anchored.add(tile);
  else anchored.delete(tile);
  if (onscreen.has(tile.art)) {
    syncArt(tile.art);
    refreshPins(tile);
  }
}
function updateNotes(notes) {
  const changed = new Set(notes);
  const affected = new Set();
  for (const tile of anchored) if (tile.anchors.some(a => changed.has(a.note))) affected.add(tile);
  const links = new Map();
  for (const note of notes) for (const link of note.note.links) {
    const tile = targetOf(link);
    if (!tile) continue;
    affected.add(tile);
    if (!links.has(tile)) links.set(tile, []);
    links.get(tile).push({ link, note });
  }
  for (const tile of affected) {
    const rest = (tile.anchors || []).filter(a => !changed.has(a.note));
    assignAnchors(tile, rest.concat(links.get(tile) || []).sort((a,b) => a.note.number - b.note.number));
  }
  renderReview();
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
  for (const tile of new Set([...anchored, ...anchors.keys()])) {
    if (!tile.isConnected) anchored.delete(tile);
    else {
      const next = anchors.get(tile) || [];
      if (next.length === tile.anchors?.length && next.every((a,i) => tile.anchors[i].link === a.link)) updatePins(tile);
      else assignAnchors(tile,next);
    }
  }
  renderReview();
}
function refreshPins(tile) {
  if (!tile.links) return;
  updatePins(tile);
  if (tile.links.some(l => l.target))
    inspect('anchors', { generation: tile.anchorGeneration, links: tile.links.map(({ target, text, tag }) => ({ target, text, tag })) }, tile);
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
      const missing = !validRect(r);
      if (link.missing !== missing) changed = true;
      link.missing = missing;
      link.rect = missing ? null : r;
      if (!missing && typeof r.target === 'string') link.recovered = r.target.slice(0,240);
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
    let y = link.rect ? link.rect.y : region ? +region[2] * (h / vh) - (tile.reading?.y || 0) : (top * h) / vh;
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
function missingLink(link) {
  return link.folder
    ? link.file !== library && !collections.has(link.file.slice(library.length).replace(/\/$/, ''))
    : !targetOf(link) || !!link.missing;
}
function missingNote(t) {
  return t.note.links.some(missingLink);
}
function notesPrompt(items) {
  return instructions(noteContexts(items));
}
async function saveChanges(tile, changes) {
  const { path, url } = tile.asset;
  try {
    const note = await completeNote(tile);
    const text = writeNote({ ...note, ...changes });
    const response = await mutate('notes', 'POST', { path, url, text });
    noteHistory(revisions(response, [path])[0], note.original, text, { path, url });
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
  const groups = new Map(),
    rows = [];
  for (const tile of comments) {
    const { body, links, resolved } = tile.note;
    const file = links[0]?.file ?? library + tile.title;
    if (query) {
      tile.note.search ??= normalize([tile.title, file, body, ...links.map(describe)].join(' '));
      if (!tile.note.search.includes(query)) continue;
    }
    if (status === 'Unlinked' ? !missingNote(tile) : status !== 'All' && (status === 'Resolved') !== resolved) continue;
    const key = byFolder ? parentPath(file) : file;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tile);
  }
  for (const [name, items] of groups) {
    const heading = document.createElement('h3');
    const label = element('span', name + ' · ' + items.length);
    label.title = name;
    heading.append(label);
    const pending = items.filter(t => !t.note.resolved);
    if (pending.length) heading.append(button('Copy open', () => copyNotesToChat(pending)));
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
        updateNoteActions();
      };
      const text = button(
        (missingNote(tile) ? '⚠ ' : tile.note.resolved ? '✓ ' : '') + tile.number + '  ' + tile.note.body.slice(0, 140),
        () => locateNote(tile)
      );
      text.title = 'Locate · ' + tile.title;
      const tools = document.createElement('div');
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
function copyNotesToChat(items) {
  withNotes(items, () => copyReference(notesPrompt(items), 'Notes copied · Paste in chat'));
}
function updateNoteActions() {
  const list = comments.filter(t => (marked.size ? marked.has(t.title) : !t.note.resolved));
  const copyNotes = $('#copy-notes');
  copyNotes.disabled = !list.length;
  copyNotes.textContent = list.length ? 'Copy ' + list.length + ' to AI' : 'Copy to AI';
  copyNotes.title = marked.size ? 'Copy selected notes' : 'Copy open notes';
  copyNotes.onclick = () => copyNotesToChat(list);
  $('#preview-notes').disabled = !list.length;
  $('#preview-notes').onclick = () => promptPreview(list);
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
  if (selected.revision && !picks.length) return versionsFor(selected, selected.revision, 'variant');
  if (picks.length) return copyInternal('create');
  const items = captureItems();
  setView(false);
  pasteSelection(items, true);
}
function visualReference() {
  const designs = [...selectionSet].filter(t => !isNote(t));
  if (!designs.length) return;
  const links = selectionLinks().map((link,i) => ({...link, viewport: link.viewport || artSize(designs[i]).join('x')}));
  visualDialog(designs, picks.map(p => ({ ...p.rect })), links, contextText(links,true,'Reference:') + '\n\nTask: ',
    copyReference,saveBlob,() => { copied = null; notify('Visual reference copied'); });
}
async function copyImage(tile) {
  try {
    const items = captureItems();
    const blob = await capture(tile);
    if (selected !== tile || tile.asset.url !== items[0].url) return notify('Selection changed. Please try again.');
    const text = 'Open Canvas image · ' + crypto.randomUUID();
    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': blob, 'text/plain': new Blob([text], { type: 'text/plain' }) })
    ]);
    copied = tile.revision ? null : { items, digest: await sourceDigest(text) };
    notify('PNG copied');
  } catch {
    notify('Could not copy image');
  }
}
async function copyInternal(mode = 'copy', staticOnly = false) {
  const tile = selected,
    selection = picks.slice();
  if (!selection.length) return;
  const version = tile.asset;
  try {
    const parts = await extractParts(tile, selection, staticOnly);
    if (version !== tile.asset || !tile.isConnected || selected !== tile || selection.length !== picks.length || selection.some((p, i) => p !== picks[i])) throw Error();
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
      const digest = await sourceDigest(text);
      if (parts.length === 1 && parts[0].bitmap) {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': parts[0].blob, 'text/plain': new Blob([text], { type: 'text/plain' }) })
        ]);
      } else await navigator.clipboard.writeText(text);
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
    for (const file of files) {
      if (file.size > 24 * 1024 * 1024) throw Error('File exceeds 24 MiB');
      if (/\.(png|jpe?g|webp)$/i.test(file.name)) parts.push(await bitmapPart(file, file.name));
      else if (/\.(svg|html|md|txt)$/i.test(file.name)) {
        const name = file.name.replace(/(?:\.note)?\.(?:txt|md)$/i, '.note.md');
        parts.push(validateMarkup(name, await file.text()));
      } else throw Error('Unsupported file · ' + file.name);
    }
    if (scope === folder && !galleryView) await importParts(parts);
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
    notify(placed.length ? 'Imported ' + placed.length + ' of ' + parts.length + ' · ' + error : error);
    return false;
  }
  notify('Created ' + placed.length + ' file' + (placed.length > 1 ? 's' : ''));
  return true;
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

const context = $('#context');
context.ontoggle = e => {
  if (e.newState === 'closed') context.replaceChildren();
};
function popup(x, y, entries, back) {
  if (context.matches(':popover-open')) context.hidePopover();
  const buttons = [];
  if (back) entries = [['‹  Back', back], '-', ...entries];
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
    const group = Array.isArray(action);
    if (group) {
      button.setAttribute('aria-haspopup', 'menu');
      button.setAttribute('aria-label', label);
      button.append(element('kbd', '›'));
    }
    button.disabled = !action;
    button.onclick = () => {
      if (group) return popup(x, y, action, () => popup(x, y, entries));
      context.hidePopover();
      action();
    };
    buttons.push(button);
  }
  if (buttons.at(-1)?.localName === 'hr') buttons.pop();
  context.replaceChildren(...buttons);
  context.toggleAttribute('data-submenu', !!back);
  Object.assign(context.style, { left: '0px', top: '0px' });
  context.showPopover();
  context.style.left = Math.max(4, Math.min(x, innerWidth - context.offsetWidth - 6)) + 'px';
  context.style.top = Math.max(4, Math.min(y, innerHeight - context.offsetHeight - 6)) + 'px';
  context.querySelector('button:enabled')?.focus({ preventScroll: true });
}
context.onkeydown = e => {
  const buttons = [...context.querySelectorAll('button:enabled')];
  if (!buttons.length) return;
  if (e.key === 'ArrowRight' && document.activeElement.getAttribute('aria-haspopup') === 'menu') return document.activeElement.click();
  if (e.key === 'ArrowLeft' && context.hasAttribute('data-submenu')) return buttons[0].click();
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
    ['Copy to AI', () => withNotes([tile], () => copyReference(notesPrompt([tile]), 'Prompt copied'))],
    ['Preview AI prompt', () => promptPreview([tile])],
    ['Copy as reference', () => withNotes([tile], () => referenceBuilder(noteLinks(noteContexts([tile])), copyReference, [tile.title]))],
    ['Copy text', () => withNotes([tile], () => copyReference(tile.note.body, 'Text copied'))],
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
      ['Quick actions', commands, 'Ctrl+K'],
      paste,
      add,
      ['New folder', () => $('#new-folder').click()],
      ['Import files', () => $('#import').click()],
      ['Export workspace', exportWorkspace], ['Import workspace', importWorkspace],
      '-',
      ['Present folder', () => present(visible)],
      [free ? 'Group by folder' : 'Free layout', () => layoutButton.click()],
      ['Organize canvas', () => arrange('Organize', visible.slice())],
      ['Fit all', () => fit(), 'Shift+1'],
      '-',
      ...historyItems
    ]);
  }
  const multi = selectionSet.size > 1;
  if (tile.note && !multi) return noteActions(tile, x, y);
  const prompts = ['AI tools', [
    ['Preview AI prompt', () => promptPreview()],
    (!isNote(tile) || [...selectionSet].some(t => !isNote(t))) && ['Create variation', () => createVariation()],
    !isNote(tile) && ['Copy visual reference', visualReference],
    ['Copy as reference', buildReferences],
    ['Add to references', addReferences]
  ]];
  if (picks.length)
    return popup(x, y, [
      ai, prompts,
      picks.at(-1).link.target && ['Design properties', properties],
      '-',
      ['Copy selection', () => copyInternal(), 'Ctrl+C'],
      ['Create component', duplicate, 'Ctrl+D'],
      add,
      '-',
      picks.at(-1).link.target && ['Select parent', () => inspect('parent', { seq: ++sequence })],
      picks.at(-1).link.target && ['Select child', () => inspect('child', { seq: ++sequence })],
      ['Select component', () => chooseTool('cursor')],
      (!galleryView || comparison) && focus,
      ['Export selection', () => copyInternal('export')],
      ['Export static PNG', () => copyInternal('export', true)]
    ]);
  popup(x, y, [
    ai, prompts,
    add,
    !multi && (!galleryView || comparison) && focus,
    multi && !$('#compare').hidden && ['Compare', toggleCompare, 'C'],
    '-',
    [tile.asset.image && !multi ? 'Copy image' : 'Copy source', () => copy()],
    !tile.revision && ['Duplicate', duplicate, 'Ctrl+D'],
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
    '-',
    ['Review', [
      !multi && ['Version history', () => versionsFor(tile)],
      tile.revision && ['Restore this version', () => versionsFor(tile, tile.revision, 'restore')],
      tile.revision && ['Create variant', () => versionsFor(tile, tile.revision, 'variant')],
      !multi && ['Design issues', () => issuesFor(tile)],
      ['Present selection', presentSelection],
      !galleryView && [tile.flags.favorite ? 'Remove favorite' : 'Favorite', () => flag([...selectionSet], 'favorite', !tile.flags.favorite)],
      !galleryView && [tile.flags.approved ? 'Remove approval' : 'Approved', () => flag([...selectionSet], 'approved', !tile.flags.approved)],
      !galleryView && ['Lock or unlock', () => lockMenu(x,y), '›'],
    ]],
    (!galleryView || comparison) && ['Layout', [
      comparison && [
        'Individual width…',
        () => {
          const input = prompt('CSS width · 0 to reset', comparison.widths.get(tile) || 0);
          if (!input?.trim()) return;
          const value = Number(input);
          if (Number.isInteger(value) && value >= 0 && value <= 4096) {
            if (value) comparison.widths.set(tile, value);
            else comparison.widths.delete(tile);
            layoutComparison();
          } else notify('Use a width from 0 to 4096');
        }
      ],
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
    ]],
    ['Copy and export', [
      path, !galleryView && paste,
      [multi ? 'Download ZIP' : 'Download original', () => downloadButton.click(), 'Ctrl+Shift+D'],
      !multi && !tile.asset.image && ['Export formats', () => $('#formats').click()],
    ]],
    '-',
    !tile.revision && ['Move to Trash', () => remove.click(), 'Delete']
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
    ['Present folder', () => present([...tiles.values()].filter(t => t.folder === path))],
    ['Copy path', () => copy([path + '/'])],
    ['Rename', () => editFolder(row, path), 'F2'],
    ['Move folder to Trash', () => row.querySelector('.remove-folder').click()]
  ]);
};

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
  const scope = folder, current = copied;
  try {
    for (const item of await navigator.clipboard.read()) {
      const image = item.types.find(type => /^image\/(png|webp|jpeg)$/.test(type));
      const read = async type => (item.types.includes(type) ? (await item.getType(type)).text() : '');
      const text = await read('text/plain'),
        html = await read('text/html');
      const digest = text && current?.digest && await sourceDigest(text);
      if (scope !== folder || galleryView) return;
      if (digest && digest === current.digest) return pasteLocal(current);
      if (!image && !html && text && current?.items && text === current.items.map(i => library + i.path).join('\n'))
        return pasteLocal(current);
      if (image) {
        const part = await bitmapPart(await item.getType(image), 'Clipboard.' + image.split('/')[1]);
        if (scope === folder && !galleryView) return importParts([part]);
        return;
      }
      if (text || html) return pasteText(text, html);
    }
  } catch {}
  notify('Use ' + mod + '+V to paste from another app');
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
        if (action !== 'restore') trashHistory(revisions(response, [result]));
        if (!active) return notify('Updated · ' + result);
        if (comparison) setView(false);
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
  setView(false);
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
  const items = [saved(first), second ? saved(second) : tile];
  startComparison(items, tile);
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
  tile.button.dataset.marks = label;
  drawMarks(tile.button);
  tile.classList.toggle('fixed-size', !!size);
  if (tile.tree) {
    tile.tree.dataset.marks = label;
    drawMarks(tile.tree);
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
  if (['favorite','approved'].includes(key) && search.value.startsWith('#')) filter();
}
function lockMenu(x, y) {
  const items = [...selectionSet];
  popup(x, y, [['Lock position', () => flag(items, 'position')], ['Lock size', () => flag(items, 'size')],
    ['Lock component', () => flag(items, 'both')], ['Unlock', () => flag(items, 'both', false)]]);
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
function presentSelection() {
  present(comparison?.items ?? (selectionSet.size ? [...selectionSet] : visible));
}
function statusFilter(status) {
  setView(false);
  openFolder('');
  search.value = '#' + status;
  search.oninput();
  showSidebar(true);
}
function properties() {
  if (picks.at(-1)?.link.target) inspect('properties', { link: picks.at(-1).link, seq: ++sequence });
}
const references = [];
function noteLinks(items) {
  return items.flatMap(note => note.links.length ? note.links : [{ file: note.path }]);
}
function referenceLinks() {
  return [...selectionLinks(), ...noteLinks(noteContexts([...selectionSet].filter(t => t.note)))];
}
function addReferences(links = referenceLinks()) {
  const next = distinct([...references, ...links.map(l => ({ ...l, revision: targetOf(l)?.asset.url }))]);
  references.splice(0, references.length, ...next.slice(-100));
  notify('Added to references · ' + references.length);
}
function savedReferences() {
  return references.map(link => {
    const target = targetOf(link);
    return { ...link, missing: link.missing || (!link.folder && (!target || target.asset.url !== link.revision)) };
  });
}
function buildReferences() {
  const items = [...selectionSet];
  withNotes(items, () => {
    const links = referenceLinks();
    const scope = references.length ? draftKey('selection', links) : [];
    referenceBuilder([...savedReferences(), ...links], copyReference, [scope, ...items.filter(t => t.note).map(t => t.title)]);
  });
}
function createVariation(links = selectionLinks()) {
  if (!links.length) return;
  if (selected?.revision && links.some(link => link.version)) {
    if (!confirm('Create an independent copy of this version in your project for the agent?')) return;
    return versionsFor(selected,selected.revision,'variation');
  }
  const paths = ['', ...folderOrder].map(path => library + (path ? path + '/' : ''));
  const path = selected?.folder ?? folder;
  variationPrompt(links, savedReferences(), paths, library + (path ? path + '/' : ''), copyReference);
}
function promptPreview(items) {
  const targets = items || [...selectionSet];
  withNotes(targets, () => {
    const chosen = items ? [] : selectionLinks();
    const comments = targets.filter(t => t.note);
    const captured = noteContexts(comments);
    const links = [...chosen, ...noteLinks(captured)];
    previewPrompt((detailed,reply) => promptText(chosen,captured,detailed,reply),
      copyReference, links, comments.map(t => t.title), savedReferences());
  });
}
$('#selection-tools').onclick = e => {
  const rect = e.currentTarget.getBoundingClientRect();
  contextFor(selected, rect.x, rect.bottom + 8);
};
copyAI.oncontextmenu = e => { e.preventDefault(); promptPreview(); };

function exportWorkspace() {
  remember();
  try {
    const data = readWorkspace(storageId, collections.keys(), readPreference);
    const { workspace } = validateWorkspace(data, tiles, collections);
    saveBlob(new Blob([JSON.stringify(workspace, null, 2)], { type:'application/json' }), 'project.opencanvas.json');
  } catch { notify('Could not export workspace · Check stored preferences'); }
}

function reloadPreferences() {
  search.value = '';
  searchView = null;
  openLibrary(library, [...collections.keys()], storageId);
  for (const tile of tiles.values()) applyFlags(tile);
  renderTree();
  markFolder();
  filter();
  restoreView();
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
      if (galleryView || updatingFiles()) return notify('Return to Canvas and try again');
      const box = dialog('Import workspace');
      box.append(element('p', 'Merge keeps unlisted items. Replace resets layout and visual preferences. Designs and automatic version capture stay unchanged. Use Undo to recover the previous workspace.'));
      if (skipped.length) box.append(element('p', skipped.length + ' unavailable paths skipped · ' + skipped.slice(0,5).join(', ')));
      const row = element('div', null, 'row');
      function apply(merge) {
        try {
          remember();
          const { workspace } = validateWorkspace(data, tiles, collections);
          const changes = preferenceChanges(storageId, workspace, collections.keys(), readPreference, merge);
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
  input.click();
}

function commands() {
  if (pan || region || document.querySelector('dialog[open]')) return;
  const design = selected && !isNote(selected) && folder !== trash;
  const board = !galleryView && folder !== trash;
  const entries = [
    selected && ['Copy to AI', () => copyAI.click()],
    selected && ['Preview AI prompt', () => promptPreview(), '', 'context preview'],
    design && ['Create variation', () => createVariation()],
    design && ['Copy visual reference', visualReference],
    (selected || references.length) && ['Copy as reference', buildReferences],
    selected && ['Add to references', addReferences],
    references.length && ['Clear references', () => { references.length = 0; }],
    picks.at(-1)?.link.target && ['Design properties', properties],
    design && ['Version history', () => versionsFor(selected)],
    design && ['Design issues', () => issuesFor(selected)],
    ['Presentation mode', presentSelection],
    board && ['Present folder', () => present(visible)],
    design && ['Focus', togglePreview, 'F'],
    (comparison || board && selectionSet.size > 1) && ['Compare selected', toggleCompare, 'C'],
    board && selected && ['Lock or unlock selection', () => lockMenu(innerWidth/2, innerHeight/2)],
    board && design && ['Toggle favorite', () => flag([...selectionSet], 'favorite', !selected.flags.favorite)],
    board && design && ['Toggle approved', () => flag([...selectionSet], 'approved', !selected.flags.approved)],
    ['Show favorites', () => statusFilter('favorite')], ['Show approved designs', () => statusFilter('approved')],
    ['All assets', () => { setView(false); openFolder(''); }],
    ['Show annotations', () => toggleReview(true)], ['Create note', () => openNote(), 'N'],
    ...toolIds.map(id => [$('#' + id).title, () => chooseTool(id)]),
    board && [free ? 'Group by folder' : 'Free layout', () => layoutButton.click()],
    board && ['Fit all', () => fit(), 'Shift+1'],
    board && selected && ['Fit selection', () => fit(selectionSet), 'Shift+2'],
    board && ['Pause / Play', () => playback.click()],
    board && ['Import files', () => $('#import').click()],
    board && ['Copy design instructions', () => copyReference(designInstructions(designFolder()), 'Add these instructions to your request')],
    board && ['Export workspace', exportWorkspace], board && ['Import workspace', importWorkspace],
    board && ['New folder', () => $('#new-folder').click()],
    selected && ['Download', () => downloadButton.click(), mod + '+Shift+D'],
    design && ['Duplicate', duplicate, mod + '+D'],
    board && selected && ['Rename', () => renameAsset(selected), 'F2'],
    selected && ['Copy path', () => selection.click(), mod + '+Shift+C'],
    undo.length && ['Undo', () => replay(), mod + '+Z'],
    redo.length && ['Redo', () => replay(true), mod + '+Shift+Z'],
    ['Toggle sidebar', () => menu.click()], ['Quick guide', () => $('#help').click()],
    ...folderOrder.map(path => [path, () => openFolder(path), 'Folder']),
    ...[...tiles.values()].filter(t => t.folder !== trash && !isNote(t)).map(t =>
      [t.title, () => locate(t), 'File', t.key + (t.flags.favorite ? ' favorite' : '') + (t.flags.approved ? ' approved' : '')]),
    ...comments.map(t => [t.note.body.slice(0, 96), () => locateNote(t), 'Note', t.title + ' ' + t.note.body])
  ];
  palette(entries, normalize);
}
$('#commands').onclick = commands;
