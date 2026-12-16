import { layoutKeys, sizeKey, readPreference, writePreference, readWorkspace, validateWorkspace, preferenceChanges, applyPreferences } from './portability.js';
import { editNote, renderNote } from './notes.js';
import { undo, redo, record, replayOperation, recordFiles, mutate, writeBatch } from './history.js';
import * as clipboard from './clipboard.js';
import * as prompts from './context.js';
import { $, clone, controls, notify, flushConflicts, copyReference, element, button, dialog, popupMenu, positionPopover,
  arrangeGallery, freezeVariant, syncReading, presentation, historyPanel, renderExplorer, renderSections, drawMarks } from './workspace.js';
import { adaptiveRenderer, activate, artSize, sourceText } from './rendering.js';
import { caption as captionHeight, gap, clearance, bounds, overlaps, settle, placement, snap, pack, bottom, spatialIndex } from './geometry.js';
import { readNote, writeNote, describe, movedPath, parentPath } from './annotations.js';

// Bind the static shell once. Tiles and dialogs are created on demand.
const main = $('main');
const {
  viewport, canvas, gallery, sections, pins, search, preview, playback, selection, sidebar, menu, guide,
  backgrounds, restore, device, outline, connection, marquee, guides, review, brief,
  layout: layoutButton, note: noteButton, folders: sideFolders, download: downloadButton, drag: ghost,
  compare: compareButton, arrange: arrangeButton, formats: formatsButton, copy: copyButton, comparison: compareMode,
  'note-editor': editor, 'svg-export': svgExport, 'formats-list': formats, 'empty-trash': emptyTrash,
  'deleted-folders': deletedFolders, 'ai-tools': aiTools, 'sync-scroll': syncScroll,
  'custom-width': custom, 'copy-ai': copyAI, 'hover-box': hoverBox
} = Object.fromEntries(Array.from(document.querySelectorAll('[id]'), node => [node.id, node]));
const allAssets = $('[data-folder=""]');
const trashButton = $('[data-folder=".trash"]');
const trash = '.trash';
const order = new Intl.Collator('en', { numeric: true });

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
if (mod === '⌘') {
  for (const button of document.querySelectorAll('[title*="Ctrl+"]')) button.title = button.title.replace('Ctrl', mod);
}

const tiles = new Map();
let collections = new Map();
let library, folder = '';
let visible = [], groups = [];
let filesByFolder = new Map(), expanded = new Set(), collapsed = new Set();
let selectionSet = new Set(), selected, anchor, pendingSelection;
// Canvas has no stage. Focus and Compare share the board to restore on exit.
let stage, searchView;
let stopped = false, zoom = 100;
// One pointer owns the gesture until release, cancellation or loss of capture.
let drag, pointer, lastPaste;
let tool = 'cursor', space = false;
let picks = [], pendingPick, hoverFrame, sequence = 0;
const fileIcon = asset =>
  asset.image ? '#image-icon' : asset.format === 'md' ? '#note-icon' : asset.format === 'html' ? '#code' : '#vector';
let free = false;
let positions = new Map(), ranks = new Map(), sizes = new Map();
let width = 0, height = 0;
let originX = 0, originY = 0;
const extent = { left: 0, top: 0, right: 0, bottom: 0 };

const defaultSize = [248, 152],
  minWidth = 96,
  minHeight = 64,
  maxSize = 4096;
// In the narrow chat layout the explorer overlays the board.
const sidebarEdge = () => sidebar.hidden ? 0 : sidebar.offsetLeft + sidebar.offsetWidth;
const narrow = 850;
const panelEdge = () => width <= narrow || stage ? 0 : sidebarEdge();
const initialView = (zoom = 100) => ({ left: -gap - panelEdge(), top: -18, zoom });
const rowGap = () => (folder ? gap : 40);
const folderOf = path => path.startsWith(trash + '/') ? trash : parentPath(path);
const folderLabel = path => path.split('/').map(part =>
  part.replace(/^\d+[-_]/, '').replace(/[-_]/g, ' ').trim() || part
).join(' / ');
const isNote = tile => tile?.asset.format === 'md';

const toolButtons = [...document.querySelectorAll('.tools button[aria-keyshortcuts]')];
const shortcuts = new Map([...toolButtons, preview, compareButton].map(b => [b.ariaKeyShortcuts, b]));
const inFocus = () => !!stage && !stage.items;
const isHand = () => space || tool === 'hand';
const extendsSelection = e => e.ctrlKey || e.metaKey || e.shiftKey;
const picking = () => (tool === 'select' || tool === 'note') && !space && !drag?.middle;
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
  if (!stage) return tile.scale;
  return stage.widths?.has(tile) ? Number(tile.style.getPropertyValue('--factor')) || 1 : 1;
}
function chooseTool(next) {
  tool = main.dataset.tool = next;
  for (const button of toolButtons) button.ariaPressed = button.id === tool;
  spaceMode();
  clearReference();
  renderer.schedule();
  viewport.focus({ preventScroll: true });
  saveSoon();
}
function clearReference() {
  if (drag?.region) finishDrag();
  if (picks.length && selected?.art.firstElementChild?.focused) inspect('clear');
  pendingPick = null;
  sequence++;
  cancelAnimationFrame(hoverFrame);
  paintPicks(picks.length ? [] : picks);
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
    top: (inFocus() ? 0 : captionHeight) + rect.y * scale + 'px',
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
function rectangle(x1, y1, x2, y2) {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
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
function traceRegion(event, dx, dy) {
  const { region } = drag;
  const current = point(event);
  if (drag.lastY != null) {
    // A vertical swipe reads the page. A tap or diagonal drag still annotates.
    if (!drag.scrolling && Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
    if (drag.scrolling || Math.abs(dy) > 2 * Math.abs(dx)) {
      drag.scrolling = true;
      inspect('scroll', { ...region, dx: 0, dy: drag.lastY - current.y });
      drag.lastY = current.y;
      return;
    }
    drag.lastY = null;
  }
  showBox(outline, rectangle(region.x, region.y, current.x, current.y), selected, 'Region');
}

function hover(event) {
  if (!picking()) return;
  cancelAnimationFrame(hoverFrame);
  const tile = event.target.closest('.art')?.parentElement;
  if (!tile || isNote(tile)) {
    hoverBox.hidden = true;
    return;
  }
  hoverFrame = requestAnimationFrame(() => {
    if (!picking() || drag) return;
    if (frameWindow(tile)) inspect('hover', { ...point(event, tile), seq: sequence }, tile);
    else {
      const [width, height] = artSize(tile);
      showBox(hoverBox, { x: 0, y: 0, width, height }, tile, tile.asset.name);
    }
  });
}
viewport.onpointerover = event => {
  if (drag) return;
  const tile = event.target.closest('.tile');
  if (tile) handles(tile);
  if (!isHand()) renderer.prioritize(event.target.closest('.art')?.parentElement);
};
viewport.onpointerleave = () => {
  pointer = null;
  renderer.prioritize(null);
  hoverBox.hidden = true;
  cancelAnimationFrame(hoverFrame);
};
function pickRegion(region, event) {
  const end = point(event);
  const rect = rectangle(region.x, region.y, end.x, end.y);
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
}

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
    if ((dx || dy) && stage?.page && syncScroll.ariaPressed === 'true' && tile.art.matches(':hover'))
      syncReading(tile, stage.page);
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
  if (!picking() || data.seq !== sequence || drag?.region) return;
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
    return prompts.designProperties(values, selectionLinks().at(-1), addReferences);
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

function layoutView(fit = false) {
  if (fit) stage.manualZoom = false;
  const requested = device.value === 'custom' ? custom.valueAsNumber : Number(device.value);
  if (inFocus()) clearReference();
  stage.size = arrangeGallery(gallery, stage, selected, width, height, requested);
  const { w, h } = stage.size;
  const scale = stage.manualZoom ? zoom / 100 : stage.size.scale;
  gallery.style.setProperty('--device-width', w + 'px');
  gallery.style.setProperty('--device-height', h + 'px');
  applyView({ left: (w * scale - width) / 2, top: stage.items ? (h * scale - height) / 2 : 0, zoom: scale * 100 });
  // A fitted page is entirely visible. Mount both sides before the first comparison paint.
  if (stage.page && !stage.manualZoom) for (const tile of stage.page) onscreen.add(tile.art);
  renderer.refresh();
}
device.onchange = custom.onchange = () => {
  custom.hidden = device.value !== 'custom';
  custom.value = Math.min(4096, Math.max(160, Math.round(custom.valueAsNumber || 1024)));
  layoutView(true);
  if (!custom.hidden && document.activeElement === device) custom.select();
  else viewport.focus({ preventScroll: true });
};
function designLink() {
  const hash = inFocus() && selected ? '#' + encodeURIComponent(selected.title) : '';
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

function canvasPoint(x, y, view = camera(), rect = viewport.getBoundingClientRect()) {
  return { x: (x - rect.left + view.left) * 100 / zoom, y: (y - rect.top + view.top) * 100 / zoom };
}
function canvasCenter({ left, top } = camera()) {
  return { x: (left + (width + panelEdge()) / 2) * 100 / zoom, y: (top + height / 2) * 100 / zoom };
}
const renderer = adaptiveRenderer(() => ({
  selected, selection: selectionSet, zoom, paused: stopped, expanded: !!stage, inspecting: picking(), center: canvasCenter
}), syncArt, releaseArt, showImage);
const { onscreen, stills, lightweight } = renderer;
const previewFrames = new WeakMap();

function handles(tile) {
  if (stage || tile.flags.size || tile.querySelector('[data-resize]')) return;
  tile.append($('#resize-handles').content.cloneNode(true));
}
function releaseArt(art) {
  renderer.cancel(art);
  clearTimeout(art.loadTimer);
  if (art.firstChild) art.replaceChildren();
  art.parentElement?.querySelectorAll('.pin,[data-resize]').forEach(node => {
    if (node !== drag?.capture && node !== document.activeElement) node.remove();
  });
}

function syncArt(art, reload = false) {
  const tile = art.parentElement;
  const outsideView = stage && (stage.page ? !stage.page.includes(tile) : tile !== selected);
  if (!tile || tile.hidden || presenting || document.hidden || outsideView) return releaseArt(art);
  if (reload) {
    releaseArt(art);
    art.failed = null;
  }
  if (selectionSet.has(tile)) handles(tile);
  if (isNote(tile)) {
    if (!art.firstChild) renderNote(art, tile.note ?? readNote(tile.asset.excerpt || ''));
    return;
  }
  if (tile.anchors?.length && pins.ariaPressed === 'true' && !tile.querySelector('.pin')) refreshPins(tile);
  if (art.firstElementChild?.comparisonStill) {
    if (stage?.capture) return;
    art.replaceChildren();
  }
  const { asset } = tile;
  const live = stage || renderer.active.has(art);
  if (!live && (asset.format === 'html' || asset.liveSVG)) return lightweight(art);
  renderer.cancel(art);
  if (!live || asset.image) return showImage(tile);

  const current = art.firstElementChild;
  const same = current?.asset === asset;
  const focus = !!stage || !!tile.anchors?.length || asset.format === 'svg' ||
    (picking() && (tile === renderer.target || tile === selected));
  const tabIndex = tool === 'cursor' ? 0 : -1;
  if (same && current.contentWindow) {
    if (current.tabIndex !== tabIndex) current.tabIndex = tabIndex;
    if (current.onload) return;
    if (focus && !current.focused) activate(current).catch(() => notify('Inspector unavailable'));
    return syncFrameMode(current, tile);
  }
  const frame = clone('html');
  Object.assign(frame, { asset, tabIndex, focused: focus, title: asset.name, src: asset.url + (focus ? '&focus' : '&run') });
  art.failed = null;
  clearTimeout(art.loadTimer);
  art.loadTimer = setTimeout(() => {
    if (!frame.isConnected) return;
    reportIssue(tile, { type: 'Resource', message: 'Preview is slow to load. Recheck to retry.', warning: true });
    if (!stage && !renderer.active.has(art)) {
      frame.remove();
      lightweight(art);
    }
  }, 10000);
  frame.onload = () => {
    frame.onload = null;
    if (!frame.isConnected || tile.asset !== asset) return;
    clearTimeout(art.loadTimer);
    art.querySelector('canvas')?.remove();
    if (tile.reading) inspect('restore', tile.reading, tile);
    syncFrameMode(frame, tile);
    if (tile === selected && picks.length && !pendingPick) inspect('restorePicks', { links: picks.map(p => p.link), seq: ++sequence });
    if (tile.anchors?.length) refreshPins(tile);
    revealTarget(tile);
    if (!stage && !renderer.active.has(art)) lightweight(art);
  };
  if (same && current.localName === 'canvas' && !stage) art.prepend(frame);
  else art.replaceChildren(frame);
  previewFrames.set(frame.contentWindow, art);
}

function showImage(tile) {
  const { art, asset } = tile;
  const current = art.firstElementChild;
  if (current?.asset === asset && current.localName === 'img') return;
  clearTimeout(art.loadTimer);
  const image = clone('svg');
  image.asset = asset;
  image.onload = () => {
    if (image.isConnected) measurePreview(tile, asset.dimensions ?? [image.naturalWidth, image.naturalHeight]);
  };
  image.onerror = () => {
    if (!image.isConnected) return;
    tile.classList.add('invalid');
    reportIssue(tile, { type: 'Image', message: 'Invalid or unreadable ' + asset.format.toUpperCase() });
  };
  image.src = asset.url;
  art.replaceChildren(image);
}

function syncFrameMode(frame, tile) {
  const canvasMode = !stage;
  const autoFit = canvasMode && !tile.manual && !tile.flags.size;
  if (frame.canvasMode !== canvasMode || frame.autoFit !== autoFit) {
    frame.canvasMode = canvasMode;
    frame.autoFit = autoFit;
    frame.contentWindow.postMessage({
      canvasMode, autoFit, measure: autoFit && tile.measuredURL !== tile.asset.url, paused: !!stage?.capture
    }, '*');
  }
  if (stage?.capture) freezeVariant(frame, stage.capture.signal);
}

function setPlayback(stop) {
  stopped = stop;
  if (stop) for (const art of onscreen) renderer.cancel(art);
  main.classList.toggle('stopped', stopped);
  updatePlayback();
  renderer.refresh();
}
function updatePlayback() {
  const paused = stage?.items ? !!stage.capture : stopped;
  playback.ariaPressed = paused;
  playback.title = playback.ariaLabel = (paused ? 'Play' : 'Pause') + (stage?.items ? ' comparison' : ' live previews in Canvas');
}
playback.onclick = () => {
  if (!stage?.items) {
    setPlayback(!stopped);
    return remember();
  }
  if (stage.capture) {
    stage.capture.abort();
    stage.capture = null;
  } else {
    stage.capture = new AbortController();
    clearReference();
    notify('Static comparison · Play to inspect or scroll');
  }
  for (const tile of stage.items) frameWindow(tile)?.postMessage({ paused: !!stage.capture }, '*');
  updatePlayback();
  layoutView();
};

document.onvisibilitychange = () => {
  if (document.hidden) {
    finishDrag();
    if (pendingPick) clearReference();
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
  if (asset.dimensions) tile.natural = previewSize(...asset.dimensions);
  if (temporary) restoreSize(tile);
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
  renderTree(paths);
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
function renderTree(paths = collections.keys()) {
  collections = renderExplorer(sideFolders, paths, collections, filesByFolder, expanded, {
    ranks: new Map(readPreference(folderKey)), compare: order.compare, library, mod
  });
  markFolder();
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
const moveType = 'application/x-canvas-move';
sideFolders.ondragstart = event => {
  const row = event.target.closest('.tree-file');
  if (!row) return;
  if (row.ariaPressed !== 'true') locate(tiles.get(row.title), event);
  event.dataTransfer.setData(moveType, location.pathname);
  event.dataTransfer.effectAllowed = 'move';
  sidebar.classList.add('receiving');
};
sideFolders.ondragend = () => sidebar.classList.remove('receiving');
main.ondragleave = e => {
  const row = e.target.closest('.destination');
  if (row && !row.contains(e.relatedTarget)) row.classList.remove('destination');
};
main.ondragover = main.ondrop = event => {
  const { target, dataTransfer: data, type } = event;
  if (data.types.includes(moveType)) {
    const row = target.closest('[data-folder], .section-heading');
    if (!row || row === trashButton) return;
    event.preventDefault();
    if (type === 'dragover') return row.classList.add('destination');
    row.classList.remove('destination');
    sidebar.classList.remove('receiving');
    if (data.getData(moveType) === location.pathname) drop({ path: row.dataset.folder ?? row.dataset.path });
  } else if (data.types.includes('Files') && target.closest('#viewport, #empty')) {
    event.preventDefault();
    if (type !== 'drop' || stage || folder === trash || !data.files.length) return;
    pointer = { x: event.clientX, y: event.clientY };
    importFiles([...data.files]);
  }
};
function markFolder() {
  emptyTrash.hidden = folder !== trash;
  const button = !folder ? allAssets : folder === trash ? trashButton : collections.get(folder)?.firstElementChild;
  if (button?.ariaPressed === 'true') return;
  const previous = $('nav [data-folder][aria-pressed=true]');
  if (previous) previous.ariaPressed = false;
  if (!button) return; // The active folder may be inside a collapsed branch.
  button.ariaPressed = true;
  button.scrollIntoView({ block: 'nearest' });
}

const storageId = location.pathname.split('/').at(-2);
const keysFor = (scope = folder) => layoutKeys(storageId, scope);
const studioKey = 'studio:' + storageId, folderKey = 'folders:' + storageId;
const marksKey = 'marks:' + storageId, sizesKey = 'sizes:' + storageId;
const fresh = !location.hash && !readPreference(studioKey);
const events = new EventSource(fresh ? 'events?first' : 'events');
events.onopen = events.onerror = () => {
  const online = events.readyState === EventSource.OPEN;
  connection.classList.toggle('online', online);
  connection.textContent = online ? 'Live sync' : 'Reconnecting…';
};

function openLibrary(root, folders) {
  clipboard.connect(storageId);
  flags = new Map(readPreference(marksKey));
  sizes = new Map(readPreference(sizesKey));
  library = root;
  select(null);
  const preferences = readPreference(studioKey) ?? {};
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
  showSidebar(main.clientWidth > narrow && preferences.hidden !== true, true);
  for (const input of document.getElementsByName('background')) {
    if (input.value === preferences.background) input.checked = true;
  }
  return loadLayout();
}

// Keep Live Sync behind the local operation until its selection and history are ready.
let writing = false;
async function changeFiles(work, failure, button) {
  if (writing) {
    if (!failure) throw Error('Busy');
    return notify('A file operation is still in progress');
  }
  writing = true;
  if (button) button.disabled = true;
  try {
    return await work();
  } catch (error) {
    if (!failure) throw error;
    notify(error.status === 409 ? 'Files changed. Check Live sync and try again.' : failure);
    return false;
  } finally {
    if (button) button.disabled = false;
    writing = false;
    flushConflicts();
    resumeUpdates();
  }
}
function updatesBlocked() {
  return document.hidden || drag || filling || presenting || writing;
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
    if (measured.size && !stage) applyMeasurements();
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
      tile.note = { ...readNote(asset.excerpt), partial: asset.partial, original: asset.partial ? undefined : asset.excerpt };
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
  if (removed) $('#context').hidePopover();
  if (orderChanged) savePreference(keysFor().order, ranks);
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
  if (stage?.items?.some(t => !t.isConnected || (t.originTile && !t.originTile.isConnected))) setView();
  if (added || removed || folders) {
    updateFolders(added, folders);
    if (folder && folder !== trash && !collections.has(folder)) openFolder('');
    else filter();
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

function selectionInOrder() {
  return [...selectionSet].sort((a, b) => a.index - b.index);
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
  const extend = tile && !stage;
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
  function mark(tile, active) {
    tile.button.ariaPressed = active;
    if (tile.tree) tile.tree.ariaPressed = active;
    if (active && !drag?.box && onscreen.has(tile.art)) handles(tile);
  }
  for (const tile of selectionSet) if (!next.has(tile)) mark(tile, false);
  for (const tile of next) if (!selectionSet.has(tile)) mark(tile, true);
  if ((current !== selected || next.size !== 1) && (picks.length || pendingPick || drag?.region)) clearReference();
  selectionSet = next;
  selected = next.has(current) ? current : next.values().next().value;
  // Expanding the source during a drag would move the folder under the pointer.
  if (!drag?.box) followSelection();
  if (!selected && stage) return setView();
  if (inFocus()) designLink();
  updateSelectionTools();
}

function followSelection() {
  const follow = selected && !drag?.event && selected.folder !== trash;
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
    compare: stage ? !!stage.items : designs >= 2,
    arrange: !stage && !deleted && movable >= 2,
    distribute: movable >= 3,
    canExport: single && !picks.length && !isNote(selected) && !selected.asset.image
  };
}

function updateSelectionTools() {
  const { count, single, deleted, focus, compare, arrange, canExport } = selectionActions();
  formats.hidePopover();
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

  const back = inFocus();
  const edit = !stage && single && isNote(selected);
  preview.ariaLabel = back ? 'Canvas' : edit ? 'Edit note' : stage?.items ? 'Open active design in Focus' : 'Focus';
  preview.title = preview.ariaLabel + (back ? ' (Esc)' : ' (F)');
  preview.ariaKeyShortcuts = back ? 'Escape F' : 'F';
  preview.querySelector('use').setAttribute('href', back ? '#grid' : edit ? '#note-icon' : '#expand');

  noteButton.title = picks.length && tool === 'select' ? 'Add note to selection (N)' : 'Notes (N) · Click a target or drag a region';
  const target = picks.length > 1 ? picks.length + ' targets' : picks[0]?.link.target || (picks.length ? 'Region' : '');
  const path = single ? library + selected.title : count ? count + ' files' : library + (folder && folder + '/');
  const label = target ? path + ' · ' + target : path;
  selection.querySelector('bdi').textContent = label;
  selection.title = (count > 1 ? 'Copy paths' : 'Copy path') + ' (' + mod + '+Shift+C) · ' + label;
  copyAI.title = count ? 'Copy a prompt for ' + label : 'Copy to AI';
  if (single) {
    const { image, format } = selected.asset;
    const source = image ? 'image' : isNote(selected) ? 'Markdown' : format.toUpperCase();
    copyButton.title = picks.length ? 'Copy selection' : 'Copy ' + source;
  } else copyButton.title = count ? 'Copy original sources' : 'Copy';
  const action = single ? (picks.length ? 'selection' : 'original') : count + ' originals as ZIP';
  downloadButton.title = downloadButton.ariaLabel = count ? 'Download ' + action + ' (' + mod + '+Shift+D)' : 'Download';
  downloadButton.querySelector('span').textContent = count > 1 ? 'Download ZIP' : 'Download';
}

function filter({ reset = false, restore = false } = {}) {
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
  const byPath = new Map(groups.map(group => [group.path, group]));
  const previousTiles = visible;
  const paths = folder ? [folder] : ['', ...collections.keys()];
  const rank = tile => ranks.get(tile.title) ?? Infinity;
  groups = [];
  visible = [];
  let designs = 0;
  // Walk in explorer order. A hidden branch contributes to its parent's count only.
  for (const path of paths) {
    const parent = !folder && parentPath(path);
    const ancestor = parent && byPath.get(parent);
    const hidden = ancestor && (ancestor.hidden || ancestor.closed);
    const closed = !free && !folder && !query && collapsed.has(path);
    const group = byPath.get(path) ?? { path };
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
    byPath.set(path, group);
    groups.push(group);
    for (const tile of items) {
      if (!isNote(tile)) designs++;
      if (tile.hidden || restore) restoreSize(tile);
      if (tile.hidden) {
        tile.hidden = false;
        renderer.observer.observe(tile.art);
      }
      tile.index = visible.length;
      visible.push(tile);
    }
  }
  if (!folder) for (let i = groups.length - 1; i >= 0; i--) {
    const group = groups[i], parent = parentPath(group.path);
    if (parent && byPath.has(parent)) byPath.get(parent).count += group.count;
  }
  groups = groups.filter(group => group.count && !group.hidden);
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
  layout(true);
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
  const title = $('#empty-title'), hint = $('#empty-hint');
  if (start) {
    title.textContent = folder ? 'Design in this folder' : 'Create your first design';
    hint.textContent = 'Open this project in your AI agent and paste the prompt in chat. Your design appears here when the agent saves it.';
    $('#destination').textContent = designFolder();
    $('#destination').title = prompts.designInstructions(designFolder());
  } else {
    title.textContent = query ? 'No matching assets' : 'Trash is empty';
    hint.textContent = query ? 'Try a different name or folder.' : 'Deleted designs and folders will appear here.';
  }
}

// Keep the same live documents while changing each preview's actual CSS viewport.
function setTileSize(tile, w, h, scale = tile.scale ?? 1) {
  if (tile.w === w && tile.h === h && tile.scale === scale) return;
  if (tile.w != null && tile.art && !stage) {
    stills.delete(tile.asset);
    tile.art.failed = null;
    tile.art.querySelector('canvas')?.remove();
    renderer.cancel(tile.art);
    if (onscreen.has(tile.art) && !drag) renderer.schedule();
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
  const size = sizes.get(sizeKey(tile.title, folder)) ?? sizes.get(tile.title);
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
function previewSize(w, h, html = false) {
  const scale = Math.min(1, 520 / w, html ? 1 : 560 / h);
  return [Math.max(minWidth, Math.ceil(w * scale)), Math.max(minHeight, Math.ceil(h * scale)), html ? scale : 1];
}

function measurePreview(tile, [w, h], message) {
  if (stage || tile.manual || tile.flags.size) return;
  const html = tile.asset.format === 'html';
  const limit = html ? 1000000 : 100000;
  if (![w, h].every(n => Number.isFinite(n) && n > 0 && n < limit)) return;
  if (message) {
    const frame = tile.art.firstElementChild;
    if (message.recheck ? !frame.checking : tile.measuredURL === tile.asset.url) return;
    frame.checking = false;
    tile.measuredURL = tile.asset.url;
  }
  if (html) {
    // Measure tall pages once more at desktop width. Repeating would never settle for vh sections.
    if (!message.recheck && !message.compact && h > 1200 && w < 1200) [w, h] = [1200, 850];
    w = Math.min(w, maxSize);
    h = Math.min(h, maxSize);
  }
  const next = previewSize(w, h, html);
  if (tile.natural?.every((n, i) => n === next[i])) return;
  tile.natural = next;
  if (!autoFrame) autoFrame = requestAnimationFrame(applyMeasurements);
  measured.set(tile, html && !message.recheck && w !== Math.round(tile.w / tile.scale));
}
let autoFrame;
const measured = new Map();
function applyMeasurements() {
  cancelAnimationFrame(autoFrame);
  autoFrame = null;
  if (!measured.size || drag || stage) return;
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
function savePreference(key, value, previous) {
  try { writePreference(key, value, previous); }
  catch { notify('Could not save canvas preferences'); }
}
function loadLayout() {
  const keys = keysFor();
  const view = readPreference(keys.view);
  ranks = new Map(readPreference(keys.order));
  positions = new Map(readPreference(keys.positions));
  free = view?.free === true;
  return view;
}

// Apply a batch once, preserving insertion order (also the stacking order in Free).
function followPaths(moves, directory = false) {
  if (!moves.size) return;
  const renamed = path => directory ? movedPath(path, moves) : moves.get(path) ?? path;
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
  flags = remap(marksKey, flags);
  sizes = remap(sizesKey, sizes, key => {
    const [path, scope] = key.split('\0');
    const next = renamed(path);
    if (next === path) return key;
    return sizeKey(next, scope === parentPath(path) ? parentPath(next) : renamed(scope));
  });
  // Trashing a file leaves its board slot available for Restore.
  const [first, destination] = moves.entries().next().value;
  if (folderOf(first) === trash || folderOf(destination) === trash) return;

  if ([...selectionSet].some(tile => renamed(tile.title) !== tile.title))
    pendingSelection = Array.from(selectionSet, tile => renamed(tile.title));
  const scopes = new Set(['']);
  if (directory) {
    expanded = new Set([...expanded].map(renamed));
    collapsed = new Set([...collapsed].map(renamed));
    for (const path of collections.keys()) if (renamed(path) !== path) scopes.add(path);
    remap(folderKey);
  } else for (const path of moves.keys()) scopes.add(parentPath(path));
  for (const scope of scopes) {
    const from = keysFor(scope), to = keysFor(renamed(scope));
    const view = readPreference(from.view);
    if (view && (from.view !== to.view || renamed(view.active) !== view.active)) {
      view.active = renamed(view.active);
      savePreference(to.view, view, from.view);
    }
    const active = scope === folder;
    const points = remap(to.positions, active ? positions : null, renamed, from.positions);
    const order = remap(to.order, active ? ranks : null, renamed, from.order);
    if (active) [positions, ranks] = [points, order];
  }
  folder = renamed(folder);
  if (directory) saveSoon();
}

function replay(forward = false) {
  if (!(forward ? redo : undo).length || updatesBlocked()) return;
  setView();
  return changeFiles(async () => {
    await replayOperation(forward);
    notify(forward ? 'Redone' : 'Undone');
  }, 'History stopped · File or workspace changed. Check Live sync.');
}
// Record only the first and last values touched by a synchronous edit, including
// automatic collision corrections. Pointer moves never enter the journal.
let layoutEdit;
function setGeometry(map, key, value, raise = false) {
  const before = map.get(key);
  if (!raise && before?.length === value.length && value.every((n, i) => n === before[i])) return;
  if (layoutEdit) {
    const diff = map === positions ? layoutEdit.points : layoutEdit.dimensions;
    const change = diff.get(key) ?? [before];
    if (raise) diff.delete(key);
    change[1] = value;
    diff.set(key, change);
  }
  if (raise) map.delete(key); // Insertion order is the stacking order.
  map.set(key, value);
}

function editLayout(edit, { files, reconcile = false } = {}) {
  const scope = folder, mode = free, view = camera();
  const points = new Map(), dimensions = new Map();
  layoutEdit = { points, dimensions };
  try {
    edit();
    if (mode !== free) filter({ restore: !free });
    else layout(reconcile);
  } finally {
    layoutEdit = null;
  }
  const nextMode = free, nextView = camera();
  function save() {
    if (points.size) savePreference(keysFor().positions, positions);
    if (dimensions.size) savePreference(sizesKey, sizes);
    remember(true);
  }
  function apply(forward) {
    if (folder !== scope || search.value) openFolder(scope);
    for (const [map, diff, lock] of [[positions, points, 'position'], [sizes, dimensions, 'size']]) {
      for (const [key, values] of diff) {
        const path = key.split('\0')[0];
        if (flags.get(path)?.[lock]) continue;
        const value = values[Number(forward)];
        if (value) map.set(key, value);
        else map.delete(key);
        if (map === sizes && tiles.has(path)) restoreSize(tiles.get(path));
      }
    }
    const target = (forward ? nextMode : mode) || visible.some(t => t.flags.position && positions.has(t.title));
    if (free === target) layout();
    else {
      free = target;
      filter({ restore: true });
    }
    applyView(forward ? nextView : view);
    save();
  }
  save();
  if (files) trashHistory(files, true, apply);
  else if (points.size || dimensions.size || mode !== free) record(apply);
}
function pinLayout() {
  if (free) return;
  for (const tile of visible) if (!positions.has(tile.title)) setGeometry(positions, tile.title, [tile.x, tile.y]);
  free = true;
}

function toggleLayout() {
  if (drag || stage) return;
  if (free && visible.some(t => t.flags.position)) return notify('Unlock positions to regroup this workspace');
  editLayout(() => {
    if (!free && !positions.size) pinLayout();
    else free = !free;
  });
}
layoutButton.onclick = toggleLayout;

function place(tile, x, y, area, layer = 0) {
  if (tile.x !== x) tile.style.setProperty('--x', x + 'px');
  if (tile.y !== y) tile.style.setProperty('--y', y + 'px');
  if (tile.layer !== layer) tile.style.setProperty('--layer', layer);
  tile.x = x;
  tile.y = y;
  tile.layer = layer;
  area.right = Math.max(area.right, x + tile.w);
  area.bottom = Math.max(area.bottom, bottom(tile));
  if (layer) {
    area.left = Math.min(area.left, x);
    area.top = Math.min(area.top, y);
  }
}

// Alignment uses a fraction of the free space along the chosen axis.
function arrange(axis, mode, items = [...selectionSet]) {
  items = items.filter(t => !t.flags.position);
  if (!items.length || stage) return;
  const box = bounds(items);
  const align = typeof mode === 'number', equal = mode === 'gaps';
  const size = axis === 'x' ? 'w' : 'h', extra = axis === 'x' ? 0 : captionHeight;
  const sort = align ? (axis === 'x' ? 'y' : 'x') : axis;
  items.sort((a, b) => a[sort] - b[sort]);
  const packed = mode === 'pack' && pack(items, Math.max(240, width - panelEdge() - gap * 2));
  const gaps = Math.max(1, items.length - 1);
  const used = equal && items.reduce((n, t) => n + t[size] + extra, 0);
  const spacing = equal && Math.max(clearance, (box[size] + extra - used) / gaps);
  const center = tile => tile[axis] + tile[size] / 2;
  const first = center(items[0]), last = center(items.at(-1));
  const moving = new Set(items);
  const resolve = placement(visible.filter(t => !moving.has(t)).map(freeBounds), items.length);
  editLayout(() => {
    pinLayout();
    let start = box[axis];
    items.forEach((tile, i) => {
      const rect = { x: tile.x, y: tile.y, w: tile.w, h: tile.h };
      if (packed) {
        rect.x = box.x + packed[i][0];
        rect.y = box.y + packed[i][1];
      } else if (align) rect[axis] = box[axis] + (box[size] - tile[size]) * mode;
      else if (equal) {
        rect[axis] = start;
        start += tile[size] + extra + spacing;
      } else rect[axis] = first + (last - first) * i / gaps - tile[size] / 2;
      setGeometry(positions, tile.title, resolve(rect, align ? axis : ''));
    });
  });
}

function layoutFree(available, reconcile) {
  // Locked tiles block placements regardless of their stacking order.
  const locked = reconcile && visible.filter(t => t.flags.position && positions.has(t.title)).map(freeBounds);
  const resolve = locked && placement(locked, visible.length);
  let layer = 0, changed = false;
  for (const [path, point] of positions) {
    const tile = tiles.get(path);
    if (!tile || tile.hidden) continue;
    const next = resolve && !tile.flags.position ? resolve(freeBounds(tile)) : point;
    if (next[0] !== point[0] || next[1] !== point[1]) {
      setGeometry(positions, path, next);
      changed = true;
    }
    place(tile, next[0], next[1], extent, ++layer);
  }
  if (layer < visible.length) {
    const additions = visible.filter(t => !positions.has(t.title));
    const top = layer ? extent.bottom + gap : 0;
    pack(additions, available).forEach(([x, y], i) => {
      const tile = additions[i];
      place(tile, x, y + top, extent, ++layer);
      setGeometry(positions, tile.title, [x, y + top]);
    });
    changed = true;
  }
  if (changed && !layoutEdit) savePreference(keysFor().positions, positions);
}

function layoutGrouped(available) {
  for (const group of groups) {
    const { items, heading } = group;
    const top = extent.bottom;
    const repack = !group.coords || group.width !== available;
    if (repack || group.top !== top || items[0]?.layer || group.scope !== folder) {
      if (!folder) heading.style.top = top + 'px';
      const y = top + (folder ? 0 : 36);
      if (repack) {
        group.coords = pack(items, available);
        if (width <= narrow && group.coords.every(([x]) => !x)) {
          group.coords.forEach((point, i) => point[0] = Math.max(0, Math.round((available - items[i].w) / 2)));
        }
      }
      Object.assign(group, { top, scope: folder, width: available, right: 0, bottom: y });
      group.coords.forEach(([x, dy], i) => {
        const tile = items[i];
        tile.group = group;
        place(tile, x, y + dy, group);
      });
    }
    extent.right = Math.max(extent.right, group.right);
    extent.bottom = group.bottom + (items.length ? rowGap() : 0);
  }
}

function layout(reconcile = false) {
  if (stage?.items) return layoutView();
  if (!free && drag?.axis) return;
  if (layoutButton.ariaPressed !== String(!free)) {
    layoutButton.ariaPressed = !free;
    layoutButton.title = free ? 'Free · Group by folder' : 'Grouped · Switch to free layout';
    layoutButton.querySelector('use').setAttribute('href', free ? '#free-layout' : '#grid');
  }
  gallery.classList.toggle('show-folders', free && !folder);
  sections.hidden = free || !!folder;
  extent.left = extent.top = extent.right = extent.bottom = 0;
  const available = Math.max(minWidth, width - panelEdge() - gap * 2);
  if (free) layoutFree(available, reconcile);
  else layoutGrouped(available);
  sizeCanvas();
}

sections.onclick = ({ target }) => {
  const button = target.closest('button');
  if (!button || drag) return;
  const { path } = button.parentElement.dataset;
  if (button === button.parentElement.firstElementChild) toggleFolder(path, true);
  else openFolder(path);
};

function commitSize(tile, auto = false) {
  if (tile.flags.size) return;
  const { x, y, w, h, scale, title } = tile;
  editLayout(() => {
    setGeometry(sizes, sizeKey(title, folder), auto ? [] : [w, h, scale]);
    if (auto) {
      tile.natural = tile.measuredURL = null;
      restoreSize(tile);
      if (onscreen.has(tile.art)) syncArt(tile.art, true);
    } else tile.manual = true;
    if (free && !tile.flags.position && positions.has(title) && !tile.hidden) {
      const { dx, dy } = settle([tile], visible.filter(t => t !== tile));
      if (dx || dy) setGeometry(positions, title, [x + dx, y + dy]);
    }
  }, { reconcile: tile.flags.position });
  if (tile.anchors?.length) refreshPins(tile);
  if (x !== tile.x || y !== tile.y) viewport.scrollBy((tile.x - x) * zoom / 100, (tile.y - y) * zoom / 100);
  renderer.schedule();
}

function adjustSize(tile, axis, w, h, dx, dy, proportional) {
  if (tile.flags.size) return;
  if (!axis.includes('x')) dx = 0;
  if (!axis.includes('y')) dy = 0;
  if (drag && (proportional || drag.event.altKey)) drawGuides([]);
  if (proportional) {
    const scale = 1 + (Math.abs(dx / w) > Math.abs(dy / h) ? dx / w : dy / h);
    const fit = Math.max(minWidth / w, minHeight / h, Math.min(scale, maxSize / w, maxSize / h));
    return setTileSize(tile, Math.round(w * fit), Math.round(h * fit));
  }
  const clamp = (value, min) => Math.max(min, Math.min(maxSize, Math.round(value)));
  w = clamp(w + dx, minWidth);
  h = clamp(h + dy, minHeight);
  if (drag && !drag.event.altKey) {
    const match = snapToNeighbors({ x: tile.x, y: tile.y, w, h }, axis);
    w = clamp(w + match.x, minWidth);
    h = clamp(h + match.y, minHeight);
  }
  setTileSize(tile, w, h);
}

function neighbors(box, items) {
  if (items.length < 100) return items;
  drag.grid ??= spatialIndex(items);
  return drag.grid.near(box, Math.max(600, 50000 / zoom));
}
function snapToNeighbors(box, axis) {
  const others = drag.others ??= visible.filter(t => !selectionSet.has(t));
  const match = snap(box, neighbors(box, others), 600 / zoom, axis);
  drawGuides(match.guides);
  return match;
}
function sizeCanvas(extending = false) {
  const w = stage?.size?.w ?? extent.right;
  const h = stage?.size?.h ?? extent.bottom;
  const view = camera();
  // A drag can outgrow the board. Folding a section must also preserve the camera.
  const scale = zoom / 100;
  const x = width + Math.ceil(Math.max(stage ? 0 : -extent.left * scale, extending ? -view.left : 0));
  const y = height + Math.ceil(Math.max(stage ? 0 : -extent.top * scale, extending ? -view.top : 0));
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
  const view = { ...(searchView ?? stage?.board.camera ?? camera()), free };
  if (selected && !selected.revision && !searchView && folder !== trash) view.active = selected.title;
  savePreference(keysFor().view, view);
  if (viewOnly === true && !settingsPending) return;
  settingsPending = false;
  savePreference(studioKey, {
    folder, stopped, expanded: [...expanded], collapsed: [...collapsed],
    pins: pins.ariaPressed === 'true',
    comparison: compareMode.value,
    tool: stage?.board.tool ?? tool,
    hidden: stage?.board.hidden ?? sidebar.hidden,
    background: $('input[name=background]:checked').value
  });
}
function saveSoon(viewOnly = false) {
  if (!viewOnly) settingsPending = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(remember, 180, viewOnly);
}
viewport.onscroll = () => {
  if (!stage && onscreen.size) renderer.navigate();
  if (!stage && !searchView) saveSoon(true);
};
window.addEventListener('pagehide', () => { remember(); renderer.suspend(); clipboard.connect(); });
window.addEventListener('pageshow', e => {
  if (!e.persisted) return;
  clipboard.connect(storageId);
  renderer.schedule();
});

backgrounds.onchange = remember;
backgrounds.onclick = event => {
  if (event.target.matches('input')) backgrounds.hidePopover();
};
for (const [panel, trigger] of [[backgrounds, $('#background')], [formats, formatsButton]]) {
  panel.ontoggle = event => {
    if (event.newState === 'open') positionPopover(panel, trigger.getBoundingClientRect());
  };
}
history.scrollRestoration = 'manual';

function resize() {
  if (presenting) return;
  const w = viewport.clientWidth, h = viewport.clientHeight;
  if (w === width && h === height) return;
  const rewrap = !free && w !== width;
  if (w !== width) $('#zoom-reset').title = w <= 520 ? 'Zoom options' : 'Reset zoom (' + mod + '+0)';
  const refit = rewrap && Math.min(w, width) < 520 + gap * 2;
  const view = camera();
  if (width > narrow && w <= narrow && !sidebar.hidden && !drag) {
    if (!free) view.left += panelEdge();
    showSidebar(false, true);
  }
  width = w;
  height = h;
  if (stage) return layoutView();
  if (rewrap) {
    if (refit) for (const tile of visible) if (!tile.manual && !tile.flags.size) restoreSize(tile);
    layout();
  } else sizeCanvas();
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
  if (!stage && zoom !== view.zoom && onscreen.size) renderer.navigate();
  zoom = view.zoom;
  gallery.style.setProperty('--grip-scale', Math.min(4, 100 / zoom));
  gallery.style.transform = 'scale(' + zoom / 100 + ')';
  $('#zoom-reset').textContent = Number(zoom.toFixed(zoom < 10 ? 2 : 0)) + '%';
  $('#zoom-out').disabled = zoom <= 0.01;
  $('#zoom-in').disabled = zoom >= 400;
  sizeCanvas();
  viewport.scrollTo(originX + view.left, originY + view.top);
  if (before) {
    const { left, top } = camera();
    const from = 'translate(' + (left - before.left) + 'px,' + (top - before.top) + 'px) scale(' + before.zoom / 100 + ')';
    zoomAnimation = animate(gallery, [{ transform: from }, { transform: gallery.style.transform }], 135);
  }
  if (!stage && !searchView) saveSoon(true);
}

function zoomTo(value, x = (width + panelEdge()) / 2, y = height / 2, smooth = true) {
  const next = Math.max(0.01, Math.min(400, value));
  if (drag || next === zoom) return;
  if (stage) stage.manualZoom = true;
  const { left, top } = camera();
  applyView({ left: ((left + x) * next) / zoom - x, top: ((top + y) * next) / zoom - y, zoom: next }, smooth);
}
function zoomBy(direction, x, y, smooth = true) {
  const delta = Math.min(25, direction > 0 ? zoom : zoom / 2);
  zoomTo(zoom + direction * delta, x, y, smooth);
}
function fit(items) {
  if (!visible.length) return;
  if (selected?.revision) items = [selected.originTile];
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
    stage && ['Fit view', () => layoutView(true), 'Shift+1']
  ]);
};
function wheelZoom({ deltaMode, deltaY }, clientX, clientY) {
  if (!deltaY) return;
  const rect = viewport.getBoundingClientRect();
  const x = clientX - rect.left, y = clientY - rect.top;
  // Small pixel deltas usually come from precision trackpad gestures.
  if (deltaMode === 0 && Math.abs(deltaY) < 16) {
    return zoomTo(zoom * Math.exp(-deltaY * 0.002), x, y, false);
  }
  zoomBy(-Math.sign(deltaY), x, y, false);
}
viewport.onwheel = event => {
  const { target, clientX, clientY, deltaMode, deltaX, deltaY } = event;
  if (target.closest('input')) return;
  const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? height : 1;
  if (drag?.tile || drag?.box) {
    if (drag.moving && clientX < drag.panelEdge) sideFolders.scrollTop += deltaY * unit;
    return event.preventDefault();
  }
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault();
    return wheelZoom(event, clientX, clientY);
  }
  // Inspecting a design redirects scrolling even before selecting it.
  const tile = target.closest('.art')?.parentElement;
  const scroll = stage && tool !== 'cursor' ? target.closest('.tile') ?? selected
    : picking() && tile?.asset.format === 'html' && frameWindow(tile) && tile;
  if (scroll) {
    event.preventDefault();
    const factor = unit * 100 / zoom / visual(scroll);
    inspect('scroll', { ...point(event, scroll), dx: deltaX * factor, dy: deltaY * factor }, scroll);
  } else if (!stage && event.shiftKey && !deltaX) {
    event.preventDefault();
    viewport.scrollBy(deltaY * unit, 0);
  }
};

function refreshOrder() {
  const old = Array.from(onscreen, ({ parentElement: tile }) => [tile, tile.x, tile.y]);
  filter();
  for (const [tile, x, y] of old) {
    const dx = x - tile.x, dy = y - tile.y;
    if (!dx && !dy) continue;
    if (Math.abs(dx) <= tile.w + gap && Math.abs(dy) <= tile.h + captionHeight + rowGap()) {
      animate(tile, [{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }]);
    }
  }
}

function reorderFolder(row, { label, after }) {
  const source = rowPath(row), target = rowPath(label);
  const previous = new Map(readPreference(folderKey));
  const paths = [...collections.keys()].filter(path => path !== source);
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

const identity = ({ path, url }) => ({ path, url });
function drop({ path }, moving = selectionInOrder()) {
  const external = moving.filter(tile => tile.folder !== path);
  if (!external.length) return;
  const items = external.map(tile => identity(tile.asset));
  return changeFiles(async () => {
    const placed = await mutate('move', { to: path, items, revisions: true });
    movedFiles(items, placed);
    recordFiles(items.slice(0, placed.length), placed, async (current, target) => {
      const body = current.map((item, i) => ({ ...item, to: target[i].path }));
      const next = await mutate('relocate', body);
      movedFiles(current, next);
      selectPaths(next.map(item => item.path));
      return next;
    });
    if (placed.length < items.length) return notify('Moved ' + placed.length + ' of ' + items.length + ' files. Check Live sync.');
    const numbered = placed.some((item, i) => item.path !== (path && path + '/') + external[i].asset.name);
    notify('Moved to ' + (path || 'Root') + (numbered ? ' · Duplicate names numbered' : ''));
  }, 'Could not move files. Check the folder and try again.');
}

function movedFiles(before, after) {
  followPaths(new Map(after.map((item, i) => [before[i].path, item.path])));
}

function selectArea(x, y) {
  const { bounds, startX, startY, view, box } = drag;
  // The start remains fixed in board space while the canvas scrolls.
  const start = canvasPoint(startX, startY, view, bounds);
  const end = canvasPoint(Math.max(drag.panelEdge, Math.min(bounds.right, x)),
    Math.max(bounds.top, Math.min(bounds.bottom, y)), camera(), bounds);
  const rect = rectangle(start.x, start.y, end.x, end.y);
  const area = { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
  const scale = zoom / 100;
  marquee.hidden = false;
  Object.assign(marquee.style, {
    left: area.x * scale + originX + 'px', top: area.y * scale + originY + 'px',
    width: area.w * scale + 'px', height: area.h * scale + 'px'
  });
  const next = new Set(box.extend ? box.original : null);
  for (const tile of neighbors(area, visible)) {
    if (tile.x > area.x + area.w || tile.x + tile.w < area.x ||
        tile.y > area.y + area.h || bottom(tile) < area.y) continue;
    if (box.toggle && box.original.has(tile)) next.delete(tile);
    else next.add(tile);
  }
  if (next.size === selectionSet.size && next.isSubsetOf(selectionSet)) return;
  updateSelection(next, box.current);
}

function clearTarget() {
  drag.target?.label.classList.remove('destination', 'insert-before', 'insert-after');
  drag.target = null;
}

function overCanvas(x, y) {
  const { bounds, panelEdge } = drag;
  return x >= panelEdge && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
}

function targetAt(x, y) {
  if (drag.collection) {
    const box = drag.sideBounds;
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return;
    const label = document.elementFromPoint(x, y)?.closest('.collection');
    if (!label || label === drag.collection) return;
    if (parentPath(rowPath(label)) !== parentPath(rowPath(drag.collection))) return;
    const rect = label.getBoundingClientRect();
    return { label, after: y > rect.top + rect.height / 2 };
  }
  if (folder === trash) return;
  if (x >= drag.panelEdge) {
    const { bounds, tile } = drag;
    if (free || folder || !overCanvas(x, y)) return;
    // Use the packed section bounds, independent of zoom and the dragged tiles.
    const { x: left, y: top } = canvasPoint(x, y, camera(), bounds);
    const group = groups.find(g => top >= g.top && top <= g.bottom);
    if (!group) return;
    if ((left < 0 || left > group.right) && !group.heading.contains(document.elementFromPoint(x, y))) return;
    if (group.path === tile.folder && top >= group.items[0]?.y) {
      drag.sameFolder ??= drag.moving.every(t => t.folder === tile.folder);
      if (drag.sameFolder) return;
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
  let dx = (x - drag.startX + view.left - drag.view.left) * 100 / zoom;
  let dy = (y - drag.startY + view.top - drag.view.top) * 100 / zoom;
  const { moving, boxBounds: box } = drag;
  if (drag.event.altKey) drawGuides([]);
  else {
    const match = snapToNeighbors({ ...box, x: box.x + dx, y: box.y + dy });
    dx += match.x;
    dy += match.y;
  }
  if (!commit) return { dx, dy };
  const others = drag.others ?? visible.filter(t => !selectionSet.has(t));
  const shift = settle(moving, others.map(freeBounds), dx, dy);
  editLayout(() => {
    pinLayout();
    for (const tile of moving) setGeometry(positions, tile.title, [tile.x + shift.dx, tile.y + shift.dy], true);
  });
}

// Use a short dwell and a slower ramp in the folder list so edge rows
// remain easy to drop onto. No animation frames run outside the edge zone.
function scrollFolders(y, time, elapsed) {
  const box = drag.sideBounds;
  const zone = Math.min(42, box.height / 3);
  const edge = Math.min(y - box.top, box.bottom - y);
  const direction = y < (box.top + box.bottom) / 2 ? -1 : 1;
  const limit = sideFolders.scrollHeight - sideFolders.clientHeight;
  const atLimit = direction < 0 ? sideFolders.scrollTop <= 0 : sideFolders.scrollTop >= limit - 0.5;
  if (edge < 0 || edge >= zone || limit <= 0 || atLimit) {
    drag.edge = null;
    return;
  }
  if (drag.edge !== direction) {
    drag.edge = direction;
    drag.since = time;
    drag.remainder = 0;
  }
  if (time - drag.since >= 170) {
    const delta = direction * elapsed * 0.48 * (1 - edge / zone) ** 2 + drag.remainder;
    const step = Math.trunc(delta);
    drag.remainder = delta - step;
    if (step) sideFolders.scrollTop += step;
  }
  scheduleDrag();
}

function scheduleDrag() {
  if (!drag.frame) drag.frame = requestAnimationFrame(dragFrame);
}
sideFolders.onscroll = () => {
  if (drag?.sideBounds) scheduleDrag();
};

function dragFrame(time) {
  const { bounds, sideBounds, last, event, axis, tile, w, h, panelEdge, collection, moving } = drag;
  const { clientX: x, clientY: y } = event;
  drag.frame = 0;
  if (axis) {
    return adjustSize(tile, axis, w, h, (x - drag.startX) * 100 / zoom, (y - drag.startY) * 100 / zoom, event.shiftKey);
  }
  drag.last = time;
  const elapsed = Math.min(32, time - last || 16);
  const side = x < panelEdge;
  if (sideBounds && side && x >= sideBounds.left && x <= sideBounds.right) {
    scrollFolders(y, time, elapsed);
  } else drag.edge = null;

  if (!collection && overCanvas(x, y)) {
    const edge = distance => Math.max(0, 1 - distance / 40) ** 2;
    // Don't pull the board away when dragging a tile into the sidebar.
    const left = moving && panelEdge ? 0 : edge(x - Math.max(bounds.left, panelEdge));
    const dx = (edge(bounds.right - x) - left) * elapsed * 0.9;
    const dy = (edge(bounds.bottom - y) - edge(y - bounds.top)) * elapsed * 0.9;
    if (dx || dy) {
      const { scrollLeft, scrollTop } = viewport;
      if (moving && (scrollLeft + dx < gap || scrollTop + dy < gap ||
          scrollLeft + dx > viewport.scrollWidth - width - gap ||
          scrollTop + dy > viewport.scrollHeight - height - gap)) sizeCanvas(true);
      viewport.scrollBy(dx, dy);
      if (viewport.scrollLeft !== scrollLeft || viewport.scrollTop !== scrollTop) scheduleDrag();
    }
  }
  if (drag.box) return selectArea(x, y);
  const target = targetAt(x, y);
  if (target?.label !== drag.target?.label || target?.after !== drag.target?.after) {
    clearTarget();
    drag.target = target;
    target?.label.classList.add(collection ? (target.after ? 'insert-after' : 'insert-before') : 'destination');
  }
  if (moving) {
    const overFolder = side || !!target;
    viewport.classList.toggle('over-folder', overFolder);
    const shift = overFolder ? null : dragPlacement(x, y);
    if (overFolder) drawGuides([]);
    const translate = shift ? shift.dx + 'px ' + shift.dy + 'px' : '';
    for (const item of moving) item.style.translate = translate;
    ghost.hidden = !overFolder;
    if (overFolder) ghost.querySelector('small').textContent = target ? folderLabel(target.path) || 'Root' : '';
  }
  if (!ghost.hidden) {
    const left = moving && side ? panelEdge + 12 : x + 16;
    ghost.style.transform =
      'translate(min(' + left + 'px, 100vw - 100% - 8px),' + Math.max(8, Math.min(y - 20, innerHeight - 66)) + 'px)';
  }
}

// A release commits the final pointer coordinates even if a frame was still pending.
// Every other exit rolls back the preview and leaves the history untouched.
function finishDrag(event) {
  if (!drag || (event && event.pointerId !== drag.id)) return;
  const { id, capture, tile, axis, w, h, box, collection, region, scrolling, moving, view } = drag;
  const moved = !!drag.event;
  clearTimeout(drag.hold);
  cancelAnimationFrame(drag.frame);
  const { clientX: x, clientY: y } = event ?? {};
  if (event) drag.event = event;
  const target = event && moved && (moving || collection) && targetAt(x, y);
  if (axis && event && (moved || x !== drag.startX || y !== drag.startY)) dragFrame();
  if (box) {
    if (!event) {
      anchor = box.anchor;
      if (moved) updateSelection(box.original, box.current);
    } else if (moved) {
      selectArea(x, y);
      anchor = selected;
    } else if (!box.extend) select(null);
    marquee.hidden = true;
  }
  const placed = moving && event && !target && overCanvas(x, y);
  if (placed) dragPlacement(x, y, true);
  if (moving) for (const item of moving) item.style.translate = '';
  if ((moving && !placed) || (box && moved && !event)) applyView(view);
  clearTarget();
  collection?.classList.remove('moving');
  ghost.hidden = true;
  drawGuides([]);
  sidebar.classList.remove('receiving');
  viewport.classList.remove('panning', 'dragging', 'selecting', 'over-folder', 'capturing');
  drag = null;
  if (capture.hasPointerCapture(id)) capture.releasePointerCapture(id);
  resumeUpdates();

  if (region) {
    if (!event) paintPicks();
    else if (!scrolling) pickRegion(region, event);
  } else if (axis) {
    tile.classList.remove('resizing');
    if (event && (tile.w !== w || tile.h !== h)) commitSize(tile);
    else {
      setTileSize(tile, w, h);
      layout();
    }
  } else if (box && event) followSelection();
  else if (target) return collection ? reorderFolder(collection, target) : drop(target, moving);
  else if (event && !moved && !collection && !isHand() && !stage) select(tile, event);
}
function beginDrag(event, capture, details) {
  drag = {
    ...details, capture, id: event.pointerId, view: camera(),
    startX: event.clientX ?? event.screenX, startY: event.clientY ?? event.screenY
  };
  // An iframe can keep capture until the pointer enters the parent.
  try { capture.setPointerCapture(drag.id); }
  catch { if (!details.source) finishDrag(); }
}

function startMiddlePan(event, source) {
  if (!source) event.preventDefault();
  if (drag) return;
  hoverBox.hidden = true;
  cancelAnimationFrame(hoverFrame);
  viewport.classList.add('panning');
  beginDrag(event, viewport, { middle: true, event, source });
}

viewport.onauxclick = event => {
  if (event.button === 1) event.preventDefault();
};
viewport.onpointerdown = event => {
  if (!event.isPrimary) return;
  if (event.button === 1) return startMiddlePan(event);
  if (drag || event.button || event.target.closest('input, .section-heading, .pin, .issue')) return;
  const { target } = event;
  const touch = event.pointerType === 'touch';
  const subject = target.closest('.tile');
  if (tool === 'note' && !isHand() && !subject && !stage) {
    select(null);
    return openNote(undefined, event);
  }
  if (stage?.capture && subject) return select(subject);
  if (subject && picking() && !isNote(subject)) {
    event.preventDefault();
    if (!subject.art.contains(target)) {
      clearReference();
      select(subject, event);
      if (tool === 'note' && selected) openNote(undefined, event);
      return;
    }
    viewport.focus({ preventScroll: true });
    if (selected !== subject || selectionSet.size > 1) select(subject);
    renderer.prioritize(subject);
    if ((!stopped || stage) && !subject.asset.image && !frameWindow(subject)) {
      renderer.active.add(subject.art);
      syncArt(subject.art);
    }
    if (!extendsSelection(event)) clearReference();
    const region = point(event);
    const swipe = touch && subject.asset.format === 'html' && frameWindow(subject);
    return beginDrag(event, viewport, { region, lastY: swipe ? region.y : null });
  }
  if (stage && !isHand()) {
    if (stage.items && subject) select(subject);
    return;
  }
  const tile = isHand() || target === subject ? null : subject;
  if (tile) {
    if (!touch) event.preventDefault();
    const handle = target.closest('[data-resize]');
    if (handle) {
      if (tile.flags.size) return;
      if (selectionSet.size !== 1 || tile !== selected) select(tile);
      handle.focus({ preventScroll: true });
      tile.classList.add('resizing');
      return beginDrag(event, handle, { tile, axis: handle.dataset.resize, w: tile.w, h: tile.h });
    }
    tile.button.focus({ preventScroll: true });
    if (!tile.button.contains(target)) return select(tile, event);
    if (writing) return;
    const locked = selectionSet.has(tile) ? selectionSet.values().some(t => t.flags.position) : tile.flags.position;
    if (locked) return select(tile, event);
  }
  // A fast first move can land inside an iframe before capture takes effect.
  if (!touch) viewport.classList.add('capturing');
  beginDrag(event, tile?.button ?? viewport, { tile });
  if (!drag) return;
  if (tile && touch) {
    drag.hold = setTimeout(() => {
      finishDrag();
      contextFor(tile, event.clientX, event.clientY);
    }, 500);
  }
  if (!tile && !isHand() && !touch) {
    event.preventDefault();
    viewport.focus({ preventScroll: true });
    pendingSelection = null;
    const toggle = event.ctrlKey || event.metaKey;
    drag.box = { original: selectionSet, current: selected, anchor, toggle, extend: toggle || event.shiftKey };
  }
};
sideFolders.onpointerdown = event => {
  const capture = event.target.closest('[data-folder]');
  if (!capture || drag || event.button || !event.isPrimary || collections.size < 2) return;
  beginDrag(event, capture, { collection: capture.parentElement });
};
main.onpointermove = event => {
  if (!drag && !viewport.contains(event.target)) return;
  if (!stage && (!drag || drag.region)) {
    pointer ??= {};
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  }
  if (!drag) return hover(event);
  if (event.pointerId !== drag.id) return;
  const { collection, tile, middle, source, view, region, axis, box } = drag;
  if (middle) {
    if (!(event.buttons & 4)) return finishDrag();
    if (!viewport.hasPointerCapture(drag.id)) viewport.setPointerCapture(drag.id);
  } else if (!tile && !collection && !region && event.pointerType === 'touch') return;
  const dx = (source ? event.screenX : event.clientX) - drag.startX;
  const dy = (source ? event.screenY : event.clientY) - drag.startY;
  if (region) return traceRegion(event, dx, dy);
  const start = !drag.event && !axis;
  if (start && Math.hypot(dx, dy) < 4) return;
  drag.event = event;
  if (start) {
    clearTimeout(drag.hold);
    if (collection) {
      // Capture the release on the list so a drag never opens the folder.
      drag.capture = sideFolders;
      sideFolders.setPointerCapture(drag.id);
      collection.classList.add('moving');
    } else viewport.classList.add(box ? 'selecting' : tile ? 'dragging' : 'panning');
    if (tile) {
      if (!selectionSet.has(tile)) select(tile, event);
      drag.moving = selectionInOrder();
      drag.boxBounds = bounds(drag.moving);
      sidebar.classList.add('receiving');
    }
    if (tile || collection || box) {
      drag.bounds = viewport.getBoundingClientRect();
      drag.panelEdge = sidebarEdge();
    }
    if (tile || collection) {
      drag.sideBounds = sideFolders.getBoundingClientRect();
      ghost.querySelector('span').textContent = tile ? tile.asset.title : collection.querySelector('span').textContent;
      ghost.querySelector('b').textContent = tile && selectionSet.size > 1 ? selectionSet.size : '';
      ghost.querySelector('small').textContent = '';
      ghost.hidden = !collection;
    }
  }
  if (axis || drag.bounds) scheduleDrag();
  else viewport.scrollTo(originX + view.left - dx, originY + view.top - dy);
};
main.onpointerup = finishDrag;
// Ignore the old capture when a folder hands the pointer to the list.
main.onpointercancel = main.onlostpointercapture = event => {
  if (event.pointerId === drag?.id && (event.type === 'pointercancel' || event.target === drag.capture)) finishDrag();
};

// An expanded view always returns to the same board, even after Compare → Focus.
function setView(tile, items) {
  if (!tile && !stage) return;
  if (drag) finishDrag();
  const previous = stage;
  const board = previous?.board ?? { camera: camera(), tool, hidden: sidebar.hidden };
  const original = previous?.items && endComparison(previous);
  stage = tile ? { board, items } : null;
  if (items) {
    const origin = items[0].originTile;
    if (!items.includes(tile)) tile = items[0];
    for (const option of [...compareMode.options].slice(3)) option.hidden = items.length !== 2;
    if (compareMode.selectedOptions[0].hidden || origin) compareMode.value = 'Side by side';
    stage.origin = origin;
    stage.widths = new Map();
    stage.readings = new Map(items.map(t => [t, t.reading]));
    if (syncScroll.ariaPressed === 'true') syncReading(tile, items);
    if (items.length > 12) notify('Showing up to 12 designs per page · Use arrows to continue');
  }
  showSidebar(!tile && !board.hidden, true);
  main.classList.toggle('expanded', !!tile);
  main.classList.toggle('comparing', !!items);
  compareButton.ariaPressed = !!items;
  compareButton.title = compareButton.ariaLabel = items ? 'Exit Compare (C)' : 'Compare selected designs (C)';
  updatePlayback();
  chooseTool(tile ? (items ? 'select' : 'cursor') : board.tool);
  if (tile) select(tile);
  else if (original) {
    updateSelection(new Set(original), selected);
    anchor = selected;
  } else updateSelectionTools();
  if (previous?.origin || stage?.origin) indexNotes();
  if (!inFocus()) designLink();
  resize();
  if (tile) layoutView();
  else {
    if (!free) layout();
    applyView(board.camera);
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
  if (stage?.items) return setView(stage.origin ?? selected);
  if (stage) return focusGallery();
  if (preview.disabled) return;
  if (isNote(selected)) return openNote(selected);
  setView(selected);
}

function scrollDesign(dy) {
  inspect('scroll', { x: stage.size.w / 2, y: stage.size.h / 2, dx: 0, dy });
}
function move(direction, shiftKey = false, target) {
  if (!visible.length) return;
  const horizontal = direction === 'Left' || direction === 'Right';
  const delta = direction === 'Left' || direction === 'Up' ? -1 : 1;
  if (stage) {
    if (!stage.items && !horizontal) return scrollDesign(delta * 48);
    const items = stage.items ?? visible;
    let i = stage.items ? items.indexOf(selected) : selected.index;
    do { i = (i + delta + items.length) % items.length; } while (isNote(items[i]));
    select(items[i]);
    if (stage.page && !stage.page.includes(selected)) layoutView();
    return;
  }
  if (target?.dataset.resize) {
    const tile = target.closest('.tile');
    adjustSize(tile, target.dataset.resize, tile.w, tile.h, horizontal ? delta : 0, horizontal ? 0 : delta, shiftKey);
    commitSize(tile);
    return notify(tile.dataset.size);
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
  select(next, { shiftKey });
  focusGallery();
  next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
$('#prev').onclick = () => move('Left');
$('#next').onclick = () => move('Right');
function toggleCompare() {
  if (stage?.items) return setView();
  if (!selectionActions().compare) return notify('Select at least two designs');
  setView(selected, selectionInOrder().filter(t => !isNote(t)));
}
function endComparison(comparison) {
  comparison.capture?.abort();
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
    for (const key of ['order', '--factor', '--individual']) tile.style.removeProperty(key);
  }
  const { origin, items } = comparison;
  return (origin ? [origin] : items).filter(tile => tile.isConnected && !tile.hidden);
}
$('#blend').oninput = e => gallery.style.setProperty('--blend', e.target.value + '%');
$('#flip').onclick = $('#next').onclick;
$('#recover').onclick = () => versionsFor(stage.origin);
compareButton.onclick = toggleCompare;
compareMode.onchange = () => {
  saveSoon();
  if (compareMode.value === 'Difference') notify('Live visual difference · Dynamic content and fonts may vary');
  layoutView(true);
};
syncScroll.onclick = e => {
  const sync = e.currentTarget.ariaPressed !== 'true';
  e.currentTarget.ariaPressed = sync;
  if (sync && !stage.capture) syncReading(selected, stage.items);
};

for (const button of toolButtons) button.onclick = () => {
  if (button === noteButton && tool === 'select' && picks.length) return openNote();
  chooseTool(button.id);
};
preview.onclick = togglePreview;

gallery.onclick = gallery.ondblclick = event => {
  if (stage || (event.type === 'click' && event.detail)) return;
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
  if (Array.isArray(data?.measure)) return measurePreview(art.parentElement, data.measure, data);
  if ($('dialog[open]')) return;
  if (data?.middlePan === 'end' && drag?.source === source && drag.id === data.pointerId) return finishDrag();
  if (data?.middlePan === 'start' && [data.pointerId, data.screenX, data.screenY].every(Number.isFinite)) {
    if (art.matches(':hover')) startMiddlePan(data, source);
    return;
  }
  const tile = art.parentElement;
  if (data?.inspect || data?.reading || data?.anchors) return focusMessage(data, tile);
  if (drag) return;
  const active = document.activeElement?.contentWindow === source;
  if (data?.context || data?.zoom) {
    if (!art.matches(':hover')) return;
    const { clientX, clientY } = data;
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
    const rect = art.firstElementChild.getBoundingClientRect();
    const scale = visual(tile) * zoom / 100;
    const left = rect.left + clientX * scale, top = rect.top + clientY * scale;
    if (data.context) return contextFor(tile, left, top);
    if (Number.isFinite(data.deltaY)) wheelZoom(data, left, top);
    return;
  }
  if (data?.select) {
    if (stage?.items && tool === 'cursor' && active) select(tile);
    else if (!stage && !isHand() && !stopped && (active || art.matches(':hover'))) select(tile, data);
    return;
  }
  if (!active || selected !== tile) return;
  if (data === 'back-to-grid') return stage ? focusGallery() : select(null);
  if (stage) return;
  if (folder !== trash && typeof data?.canvasCopy === 'string' && data.canvasCopy.length === 36) {
    copySelection(null, data.canvasCopy);
  } else if (data !== 'canvas-keyboard') return;
  tile.button.focus({ preventScroll: true });
};

function showSidebar(open, restoring = false) {
  toggleReview(false);
  if (open === !sidebar.hidden) return;
  const edge = restoring ? 0 : panelEdge();
  sidebar.hidden = !open;
  menu.ariaExpanded = open;
  if (restoring) return;
  if (!free && !stage && width > narrow) {
    layout();
    viewport.scrollBy(edge - panelEdge(), 0);
  }
  remember();
}

function editName(row, from, label, save) {
  const input = element('input');
  input.ariaLabel = label;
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
  const item = await mutate(asset.url, null, 'PATCH', headers);
  if (item.path !== asset.path) followPaths(new Map([[asset.path, item.path]]));
  return item;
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
      const original = asset.title;
      recordFiles([identity(asset)], [renamed], async ([current], [target], forward) => {
        const next = await renameFile(current, forward ? title : original, target.path.split('/').at(-1));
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
      const id = await renameFolder(from, next);
      record(forward => forward ? renameFolder(from, next, id) : renameFolder(next, from, id));
    }, 'Check the folder name and try again.');
  });
}
async function renameFolder(from, next, id) {
  const params = new URLSearchParams({ from, to: next.split('/').at(-1) });
  if (id) params.set('id', id);
  const folderId = await mutate('rename?' + params);
  followPaths(new Map([[from, next]]), true);
  return folderId;
}
$('#new-folder').onclick = () => editFolder('', folder === trash ? '' : folder);
menu.onclick = () => showSidebar(sidebar.hidden);
$('#help').onclick = () => {
  $('#guide-prompt').textContent = prompts.examplePrompt(designFolder());
  guide.showModal();
};
brief.value = prompts.exampleBrief;
brief.oninput = () => { $('#instructions').disabled = !brief.value.trim(); };
$('#instructions').onclick = () => copyReference(
  prompts.examplePrompt(designFolder(), brief.value.trim()), 'Prompt copied · Paste it in your agent’s chat'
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

search.oninput = () => {
  searchView ??= stage?.board.camera ?? camera();
  filter({ reset: true });
  if (search.value && free && visible.length) fit(visible);
  else applyView(search.value ? initialView(zoom) : searchView);
  if (!search.value) searchView = null;
};
// Only expanded branches have DOM rows. Follow their order without scanning the tree.
const rowPath = row => row.firstElementChild?.dataset.folder ?? row.title;
sideFolders.onkeydown = event => {
  const { key, target } = event;
  if (drag || target.matches('input') || !['ArrowUp','ArrowDown','ArrowRight','ArrowLeft','Home','End'].includes(key)) return;
  const row = target.closest('.collection, .tree-file');
  if (!row) return;
  event.preventDefault();
  event.stopPropagation();
  const next = row.nextElementSibling;
  let destination;
  if (key === 'Home') destination = sideFolders.firstElementChild;
  else if (key === 'End') destination = sideFolders.lastElementChild;
  else if (key === 'ArrowUp') destination = row.previousElementSibling;
  else if (key === 'ArrowDown') destination = next;
  else {
    const path = rowPath(row), left = key === 'ArrowLeft';
    if (collections.has(path) && expanded.has(path) === left) return toggleFolder(path);
    if (left) destination = collections.get(parentPath(path)) ?? allAssets;
    else if (next && parentPath(rowPath(next)) === path) destination = next;
  }
  (destination?.querySelector('[data-folder]') ?? destination)?.focus();
};
$('nav').onclick = event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.matches('.tree-file')) return event.detail === 2 ? togglePreview() : locate(tiles.get(button.title), event);
  if (event.detail === 2 && collections.has(button.dataset.folder)) return editFolder(button.dataset.folder);
  if (button.matches('[data-folder]') && event.detail <= 1) {
    if (width <= narrow) showSidebar(false);
    return openFolder(button.dataset.folder);
  }
  const row = button.closest('.collection');
  if (!row) return;
  const path = rowPath(row);
  if (button.matches('.disclosure')) toggleFolder(path);
  if (button.matches('.copy-path')) copy([path + '/']);
  if (button.matches('.remove-folder')) changeFolderTrash(path);
};
function openFolder(path) {
  remember();
  select(null);
  folder = path;
  if (path !== trash && expandTo(path)) renderTree();
  else markFolder();
  const view = loadLayout();
  searchView = null;
  search.value = '';
  filter({ restore: true });
  restoreView(view);
  remember();
}

function changeFolderTrash(path, restoreButton) {
  const restoring = !!restoreButton;
  const button = restoreButton ?? collections.get(path)?.querySelector('.remove-folder');
  if (button?.disabled || (!restoring && !collections.has(path))) return;
  if (!restoring && !confirm('Move “' + path + '” to Trash? This includes all subfolders and files, even those not shown in Open Canvas.')) return;
  return changeFiles(async () => {
    const name = await mutate('trash-folder?' + new URLSearchParams({ path }), null, restoring ? 'POST' : 'DELETE');
    notify(restoring ? 'Restored ' + name : 'Moved ' + name + ' to Trash');
  }, restoring ? 'Could not restore folder' : 'Could not move folder to Trash', button);
}

async function trashFiles(files, restoring) {
  const results = await writeBatch(files, file => mutate(file.url, null, restoring ? 'POST' : 'DELETE'));
  movedFiles(files, results);
  return results;
}
function trashHistory(items, created = true, board, originals = []) {
  recordFiles(originals, items, async (current, target, forward) => {
    const restoring = forward === created;
    if (current.some(item => tiles.get(item.path)?.asset.url !== item.url)) throw Error();
    const next = await trashFiles(current, restoring);
    if (next.length !== current.length) throw Error('Incomplete move');
    board?.(forward);
    if (restoring) selectPaths(next.map(item => item.path));
    return next;
  });
}

function changeTrash(restoring, items = selectionSet) {
  const files = Array.from(items, tile => identity(tile.asset));
  if (!files.length) return;
  return changeFiles(async () => {
    const results = await trashFiles(files, restoring);
    trashHistory(results, restoring, null, files.slice(0, results.length));
    if (results.length < files.length) return notify('Completed ' + results.length + ' of ' + files.length + ' · Check Trash and Live sync');
    notify(restoring ? 'Restored to library' : 'Moved to Trash');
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
      await mutate(url, null, 'DELETE');
      notify('Trash emptied');
    }, 'Could not empty Trash', emptyTrash);
  }
};

function captureItems(items = selectionSet) {
  return Array.from(items, ({ asset, x = 0, y = 0, w, h, scale }) =>
    ({ path: asset.path, url: asset.url, x, y, w, h, scale }));
}
function copySelection(data, token) {
  lastPaste = null;
  notify('Copied for Canvas · ' + mod + '+V to paste');
  clipboard.snapshot(captureItems(), library, data, token);
}
function canvasClipboard(event) {
  return !stage && !drag && folder !== trash && !$('dialog[open]') &&
    !event.target.closest?.('input, textarea, select, [contenteditable]');
}
document.addEventListener('copy', event => {
  if (!selected || !canvasClipboard(event) || !event.clipboardData || !getSelection()?.isCollapsed) return;
  event.preventDefault();
  if (picks.length) return copyInternal();
  copySelection(event.clipboardData);
});

function pastePoint({ w = defaultSize[0], h = defaultSize[1] }) {
  const view = camera();
  const { x, y } = pointer ? canvasPoint(pointer.x, pointer.y, view) : canvasCenter(view);
  const offset = lastPaste?.x === x && lastPaste.y === y && lastPaste.folder === folder ? lastPaste.offset + 24 : 0;
  lastPaste = { x, y, offset, folder };
  return {
    x: Math.max((view.left + panelEdge() + 12) * 100 / zoom, x - w / 2) + offset,
    y: Math.max((view.top + 12) * 100 / zoom, y - (h + captionHeight) / 2) + offset
  };
}

function freeBounds(tile) {
  const position = positions.get(tile.title);
  return position ? { x: position[0], y: position[1], w: tile.w, h: tile.h } : tile;
}
function pasteSelection(items, duplicate = false) {
  if (search.value) openFolder(folder);
  const scope = folder;
  const box = bounds(items);
  const { x, y } = duplicate ? { x: box.x + box.w + clearance, y: box.y } : pastePoint(box);
  const { dx, dy } = settle(items, visible.map(freeBounds), x - box.x, y - box.y);
  return changeFiles(async () => {
    const files = items.map(identity);
    const result = await mutate('duplicate', { to: scope || '/', items: files, revisions: true });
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
  const active = scope === folder && !stage;
  const target = active ? positions : new Map(readPreference(keysFor(scope).positions));
  const resolve = start && placement(visible.map(freeBounds), files.length);
  function placeAll() {
    if (active) pinLayout();
    let left = start?.x;
    files.forEach(({ path }, i) => {
      const item = items[i];
      let { x, y, w, h, scale = 1 } = item;
      if (start) {
        const fit = w && h ? Math.min(1, 480 / w, 500 / h) : 1;
        w = w ? Math.max(minWidth, Math.round(w * fit)) : defaultSize[0];
        h = h ? Math.max(minHeight, Math.round(h * fit)) : defaultSize[1];
        scale = item.bitmap ? 1 : fit;
        [x, y] = resolve({ x: left, y: start.y, w, h });
        left = x + w + gap;
      }
      if (item.w && item.h) setGeometry(sizes, sizeKey(path, scope), [w, h, scale]);
      setGeometry(target, path, [x, y]);
    });
  }
  if (active) {
    editLayout(placeAll, { files });
    selectPaths(paths);
  } else {
    placeAll();
    if (items.some(item => item.w && item.h)) savePreference(sizesKey, sizes);
    savePreference(keysFor(scope).positions, target);
    trashHistory(files);
  }
}

document.addEventListener('paste', event => {
  if (!canvasClipboard(event) || !event.clipboardData) return;
  event.preventDefault();
  pasteClipboard(event.clipboardData);
});

async function pasteClipboard(data) {
  const scope = folder;
  const content = await clipboard.read(data, library, tiles).catch(() => {
    notify('Use ' + mod + '+V to paste from another app');
  });
  if (!content || scope !== folder || stage) return;
  const { parts, items, token, files, text, html } = content;
  if (parts) return importParts(parts);
  if (items?.length) return pasteSelection(items);
  if (token) return notify('Copy the current selection again');
  if (files?.length) return importFiles(files);
  if (text || html) pasteText(text, html);
}

async function copy(paths) {
  if (paths) return copyReference(paths.map(path => library + path).join('\n'), paths.length > 1 ? 'Paths copied' : 'Path copied');
  if (picks.length) return copyInternal();
  const original = selectionSet;
  const assets = selectionInOrder().map(tile => [tile, tile.asset]);
  const image = assets.length === 1 && selected.asset.image;
  const items = !selected?.revision && (image || folder !== trash) ? captureItems() : null;
  try {
    const png = image && await clipboard.composite([selected]);
    const parts = [];
    if (image) parts.push('Open Canvas image · ' + crypto.randomUUID());
    else {
      for (const [, asset] of assets) {
        const path = library + asset.path;
        const header = assets.length === 1 ? '' : '--- ' + path + ' ---\n';
        parts.push(asset.image ? path : header + await sourceText(asset));
      }
    }
    if (selectionSet !== original || assets.some(([tile, asset]) => tile.asset !== asset))
      return notify('Selection changed · Copy again');
    await clipboard.write(parts.join('\n\n'), png, items && { items });
    if (items && !image) lastPaste = null;
    notify(image ? 'PNG copied' : 'Source copied');
  } catch {
    notify(image ? 'Could not copy image' : 'Could not copy to the clipboard');
  }
}
function duplicate() {
  if (folder === trash || !selected) return;
  if (selected.revision && !picks.length) return versionsFor(selected, selected.revision, 'variant');
  if (picks.length) return copyInternal('create');
  const items = captureItems();
  setView();
  pasteSelection(items, true);
}
async function copyInternal(mode = 'copy', staticOnly = false) {
  const tile = selected, selection = picks;
  if (!selection.length) return;
  const version = tile.asset;
  try {
    const parts = await clipboard.extractParts(tile, selection, staticOnly);
    if (version !== tile.asset || !tile.isConnected || selected !== tile || picks !== selection) throw Error();
    const label = parts.some(p => p.bitmap)
      ? 'Includes static PNG · No interaction'
      : 'Editable markup · Check styles and scripts';
    if (mode === 'create') {
      setView();
      chooseTool('cursor');
      if (!(await importParts(parts))) return;
    } else if (mode === 'export') {
      for (const { name, blob, data } of parts) {
        const type = name.endsWith('svg') ? 'image/svg+xml' : 'text/html';
        clipboard.download(blob ?? new Blob([data], { type }), name);
      }
    } else {
      const token = crypto.randomUUID();
      const text = parts.length === 1 && !parts[0].bitmap ? parts[0].data : 'Open Canvas selection · ' + token;
      await clipboard.write(text, parts.length === 1 && parts[0].blob, { parts, token });
    }
    notify((mode === 'copy' ? 'Copied · ' : '') + label);
  } catch {
    notify('Selection unavailable · Try a smaller region or use Create component');
  }
}
function pasteText(text, html) {
  const data = text.trim();
  const note = () => importParts([{ name: 'Note.note.md', data: text }]);
  function markup(source, name = 'Pasted.html') {
    try { return importParts([clipboard.validateMarkup(name, source)]); }
    catch (error) { notify(error.message); }
  }
  if (/^(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(data)) return markup(data, 'Pasted.svg');
  if (/^<(?:!doctype|html|head|body|style|script|title|section|div|button|main|article|canvas|header|footer|form|nav|p|h[1-6])\b/i.test(data))
    return markup(data);
  if (!html && !/^<[a-z]/i.test(data)) return data && note();
  if (!data) return markup(html);
  popup(pointer?.x ?? innerWidth / 2, pointer?.y ?? innerHeight / 2, [
    ['Paste text as note', note], ['Paste as HTML', () => markup(html || data)]
  ]);
}
async function importFiles(files) {
  const scope = folder;
  try {
    const parts = [];
    for (const file of files) parts.push(await clipboard.importFile(file));
    if (scope === folder && !stage) await importParts(parts);
  } catch (e) {
    notify(e.message);
  }
}
function importParts(parts) {
  if (!parts.length || folder === trash || stage) return;
  if (search.value) openFolder(folder);
  const scope = folder;
  const start = pastePoint(parts[0]);
  return changeFiles(async () => {
    const files = await writeBatch(parts, ({ name, data, sourceFolder }) =>
      mutate('import', { to: scope || sourceFolder || '', name, data }));
    if (scope === folder && !stage) placeCopies(scope, files, parts, start);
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

selection.onclick = () => copy(selected ? selectionInOrder().map(tile => tile.title) : [folder && folder + '/']);
$('#design-link').onclick = () => {
  copyReference(location.origin + location.pathname + '#' + encodeURIComponent(selected.title), 'Design link copied');
};
copyButton.onclick = () => copy();
downloadButton.onclick = async () => {
  if (downloadButton.disabled) return;
  if (picks.length) return copyInternal('export');
  if (selectionSet.size === 1) return clipboard.download(selected.asset.url, selected.asset.name);
  const assets = selectionInOrder().map(tile => tile.asset);
  downloadButton.ariaBusy = true;
  downloadButton.disabled = true;
  try {
    const { zip } = await import('./zip.js');
    clipboard.download(await zip(assets), 'assets.zip');
  } catch {
    notify('Could not create ZIP. Check the selection and try again.');
  } finally {
    downloadButton.ariaBusy = false;
    downloadButton.disabled = !selectionSet.size;
  }
};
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
    const [{ vector, renderCanvas }, source] = await (prepared ?? prepareExport(asset));
    if (tile !== selected || tile.asset !== asset) return notify('Selection changed. Please try again.');
    if (button.id === 'export') return await vector(tile, source, svgExport);
    const name = asset.name.replace(/\.[^.]+$/, '.' + format);
    const image = format === 'png';
    const result = image ? await clipboard.encodePNG(await renderCanvas(tile, source)) : await vector(tile, source);
    if (tile !== selected || tile.asset !== asset) return notify('Selection changed. Please try again.');
    if (save) return clipboard.download(image ? result : new Blob([result], { type: 'image/svg+xml' }), name);
    if (image) await clipboard.write(undefined, result);
    else await clipboard.write(result);
    notify(format.toUpperCase() + ' copied');
  } catch {
    if (format === 'png' && asset.format === 'html' && stopped && !stage) {
      return notify('Open in Focus or press Play to capture a PNG');
    }
    notify(save ? 'Could not save ' + format.toUpperCase() : 'Could not copy. Try downloading instead.');
  }
};

function designFolder(path = folder) {
  return (library ?? 'assets/') + (path && path !== trash ? path + '/' : '');
}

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

function visualReference() {
  const designs = [...selectionSet].filter(t => !isNote(t));
  if (!designs.length) return;
  prompts.visualDialog(designs, picks.map(p => ({ ...p.rect })), selectionLinks(designs));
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
    if (edit) return prompts.previewPrompt(links, context, savedReferences());
    copyReference(prompts.promptText(links, context), notes ? 'Notes copied · Paste in chat' : 'Prompt copied · Paste in chat');
  });
}
copyAI.onclick = () => sharePrompt();
copyAI.oncontextmenu = e => { e.preventDefault(); sharePrompt(null, true); };
let references = [];
function addReferences(links) {
  const added = links.map(link => ({ ...link, revision: targetOf(link)?.asset.url }));
  references = prompts.distinct([...references, ...added]).slice(-100);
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
    const links = prompts.noteLinks(noteContexts(items));
    if (note) return prompts.referenceBuilder(links, [note.title]);
    const chosen = [...selectionLinks(), ...links];
    if (save) return addReferences(chosen);
    const scope = items.filter(t => t.note).map(t => t.title);
    if (references.length) scope.unshift(prompts.draftKey('selection', chosen));
    prompts.referenceBuilder([...savedReferences(), ...chosen], scope);
  });
}
function createVariation(links = selectionLinks()) {
  if (!links.length) return;
  if (selected?.revision && links.some(link => link.version)) {
    if (!confirm('Create an independent copy of this version in your project for the agent?')) return;
    return versionsFor(selected,selected.revision,'variation');
  }
  const paths = ['', ...collections.keys()].map(designFolder);
  prompts.variationPrompt(links, savedReferences(), paths, designFolder(selected?.folder));
}

function spaceMode(active = space) {
  space = active;
  viewport.classList.toggle('hand', isHand());
}
document.onkeyup = event => {
  if (event.code === 'Space') spaceMode(false);
};
window.onblur = () => {
  spaceMode(false);
  finishDrag();
};

// Tool shortcuts also focus the viewport. Only Tab navigation needs its focus ring.
document.addEventListener('pointerdown', () => viewport.classList.remove('tab-focus'), true);
document.onkeydown = event => {
  const { key, code, target, shiftKey } = event;
  viewport.classList.toggle('tab-focus', key === 'Tab');
  if ($('dialog[open], :popover-open')) return;
  if (drag) {
    if (key === 'Escape') finishDrag();
    return;
  }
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
    if (assigning) {
      assigning = null;
      chooseTool('cursor');
    } else if (space) spaceMode(false);
    else if (picks.length || pendingPick) clearReference();
    else if (stage) focusGallery();
    else if (tool !== 'cursor') chooseTool('cursor');
    else select(null);
  });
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
    if (letter === 'c' && selected && getSelection()?.isCollapsed && (picks.length || stage || folder === trash))
      return run(copyButton.onclick);
    return;
  }
  if (stage && (key === 'PageDown' || key === 'PageUp'))
    return run(() => scrollDesign(stage.size.h * (key === 'PageDown' ? 0.9 : -0.9)), true);
  if ((key === 'F10' && shiftKey) || key === 'ContextMenu') return run(() => openMenu(target));
  if (key.startsWith('Arrow')) {
    const direction = key.slice(5);
    if (!target.dataset.resize && picks.at(-1)?.link.target && (direction === 'Up' || direction === 'Down'))
      return run(() => inspect(direction === 'Up' ? 'parent' : 'child', { seq: ++sequence }));
    if (target.type !== 'radio') return run(() => move(direction, shiftKey, target), true);
  }
  if (code === 'Space' && !target.closest('button:not(.caption)')) return run(() => spaceMode(true));
  if (stage && shiftKey && (code === 'Digit1' || key === '1')) return run(() => layoutView(true));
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
  const button = shortcuts.get(key.toUpperCase());
  if (button && !button.disabled) return run(button.onclick);
  if (key === '/') return run(() => { showSidebar(true); search.select(); });
};

let revealNote, assigning;
function openNote(tile, event, links = tile ? [] : selectionLinks()) {
  if (!library || folder === trash || editor.open || drag) return;
  if (!tile && assigning) {
    const target = assigning;
    assigning = null;
    return saveChanges(target, { links });
  }
  const asset = tile?.asset;
  const to = tile?.folder ?? selected?.folder ?? folder;
  const point = !tile && event && !links.length ? canvasPoint(event.clientX, event.clientY) : null;
  const save = (note, name) => changeFiles(async () => {
    if (asset) return saveNote(identity(asset), note);
    const item = await saveNote({ to, name }, note);
    if (!stage && !links.length && (!folder || folder === to)) {
      if (search.value) openFolder(folder);
      revealNote = item.path;
      if (point || free) return placeCopies(folder, [item], [{}], point ?? pastePoint({}));
      selectPaths([item.path]);
    }
    trashHistory([item]);
  });
  editNote({ asset, to, links, event, library, load: () => completeNote(tile), save });
}

const marked = new Set();
let comments = [];
function targetOf(link) {
  if (link.folder || !link.file.startsWith(library)) return;
  if (link.version) return stage?.items?.find(t => t.revision?.id === link.version && library + t.title === link.file);
  const tile = tiles.get(link.file.slice(library.length));
  if (tile && !isNote(tile) && tile.folder !== trash) return tile;
}
async function completeNote(tile) {
  const { note, asset } = tile;
  if (!note.partial) return note;
  return note.loading ??= sourceText(asset).then(text => {
    if (tile.asset !== asset || !tile.isConnected) throw Error('Note changed');
    const full = readNote(text);
    if (note.header) full.links = note.links;
    tile.note = { ...full, original: text };
    return tile.note;
  }).finally(() => { delete note.loading; });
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
    pin.style.top = y + (inFocus() ? 0 : captionHeight) + 'px';
    pin.onclick = e => openNote(note, e);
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
function writeMarkdown(file, text) {
  return mutate('notes', { ...file, text });
}
async function saveNote(file, note) {
  const previous = note.original, text = writeNote(note);
  const item = await writeMarkdown(file, text);
  if (previous !== undefined && previous.length + text.length > 256 * 1024) return notify('Saved · Note too large for Undo');
  notify('Saved · ' + item.path);
  if (previous === undefined) return item;
  recordFiles([file], [item], async ([current], target, forward) =>
    [await writeMarkdown(current, forward ? text : previous)]);
}
function saveChanges(tile, changes) {
  return changeFiles(async () => {
    const file = identity(tile.asset);
    await saveNote(file, { ...await completeNote(tile), ...changes });
  }, 'Note changed · Reopen it to continue');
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
        button('Edit', e => openNote(tile, e)),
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

for (const [trigger, actions] of [[arrangeButton, alignmentActions], [aiTools, aiActions]]) {
  trigger.onclick = () => {
    const { left, bottom } = trigger.getBoundingClientRect();
    popup(left, bottom, actions());
  };
}

function moveAction(items) {
  const source = items[0].folder;
  const mixed = items.some(tile => tile.folder !== source);
  return ['Move to folder', ['', ...collections.keys()]
    .filter(path => mixed || path !== source)
    .map(path => [path || 'Root', () => drop({ path }, items)])];
}

function noteActions(tile, x, y) {
  popup(x, y, [
    ['Copy to AI', () => sharePrompt([tile])],
    ['Copy text', () => withNotes([tile], () => copyReference(tile.note.body, 'Text copied'))],
    ['Edit or reply', () => openNote(tile)],
    ['AI tools', aiActions({ note: tile })],
    ['Copy path', () => copy([tile.title])],
    ['Download Markdown', () => clipboard.download(tile.asset.url, tile.asset.name)],
    '-',
    ['Duplicate', () => pasteSelection(captureItems([tile]), true)],
    ['Rename', () => { toggleReview(false); renameAsset(tile); }],
    moveAction([tile]),
    '-',
    ['Move to Trash', () => changeTrash(false, [tile])]
  ]);
}
function adjustViewport(tile) {
  if (stage?.items) {
    const { widths } = stage;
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
  if (drag || $('dialog[open]')) return;
  if (tile && !selectionSet.has(tile)) select(tile);
  const add = ['Add note', () => openNote(undefined, { clientX: x, clientY: y }), 'N'];
  const pasteHere = ['Paste', () => { pointer = { x, y }; pasteClipboard(); }, 'Ctrl+V'];
  const path = [selectionSet.size > 1 ? 'Copy paths' : 'Copy path', selection.onclick, 'Ctrl+Shift+C'];
  if (folder === trash) return tile && popup(x, y, [['Restore', restore.onclick], path]);
  if (!tile) {
    if (stage) return;
    select(null);
    return popup(x, y, [
      pasteHere,
      add,
      ['New folder', $('#new-folder').onclick],
      ['Import files', $('#import-start').onclick],
      ['Copy design instructions', () => copyReference(prompts.designInstructions(designFolder()), 'Instructions copied')],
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
  const onBoard = !stage, comparison = stage?.items;
  if (tile.note && single) return noteActions(tile, x, y);
  const tools = ['AI tools', aiActions(actions)];
  const resizable = onBoard && single && !tile.flags.size;
  const stepper = $('#stepper');
  const entries = [
    ['Copy to AI', copyAI.onclick],
    [picks.length ? 'Copy selection' : single && tile.asset.image ? 'Copy image' : 'Copy source',
      copyButton.onclick, (picks.length || stage) && 'Ctrl+C'],
    add,
    focus && !inFocus() && ['Open in Focus', togglePreview, 'F']
  ];
  if (inFocus() && !stepper.hidden && !stepper.offsetWidth) {
    entries.push(['Previous design', $('#prev').onclick, '←'], ['Next design', $('#next').onclick, '→']);
  }
  if (picks.length) {
    const element = picks.at(-1).link.target;
    return popup(x, y, [
      ...entries,
      ['Create component', duplicate, 'Ctrl+D'],
      '-',
      tools,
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
    tools,
    ['Review', [
      single && ['Version history', () => versionsFor(tile)],
      tile.revision && ['Restore this version', () => versionsFor(tile, tile.revision, 'restore')],
      tile.revision && ['Create variant', () => versionsFor(tile, tile.revision, 'variant')],
      single && ['Design issues', () => issuesFor(tile)],
      design && ['Present selection', () => present(comparison ?? [...selectionSet])],
      onBoard && [tile.flags.favorite ? 'Remove favorite' : 'Favorite', () => flag(selectionSet, 'favorite', !tile.flags.favorite)],
      onBoard && [tile.flags.approved ? 'Remove approval' : 'Approved', () => flag(selectionSet, 'approved', !tile.flags.approved)],
      onBoard && ['Lock or unlock', [
        ['Lock position', () => flag(selectionSet, 'position')],
        ['Lock size', () => flag(selectionSet, 'size')],
        ['Lock component', () => flag(selectionSet, 'both')],
        ['Unlock', () => flag(selectionSet, 'both', false)]
      ]]
    ]],
    !inFocus() && ['Layout', [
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
    stage && !tile.revision && ['Copy design link', $('#design-link').onclick],
    '-',
    !tile.revision && ['Move to Trash', trashSelection, 'Delete']
  ]);
}
viewport.oncontextmenu = selection.oncontextmenu = sideFolders.oncontextmenu = event => {
  if (event.target.closest('input, textarea, select, [contenteditable]')) return;
  if (event.currentTarget === sideFolders && !event.target.closest('.collection, .tree-file')) return;
  event.preventDefault();
  if (drag && !drag.event && !drag.axis && !drag.region) finishDrag();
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
  return mutate('versions', { ...identity(asset), action, id, name });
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
  const scope = folder, originalSelection = selected, originalCompare = stage?.items;
  const targets = requested === 'variation' ? picks.map(p => ({ ...p.link })) : [];
  async function run(action, version, name, box) {
    if (action === 'restore' && !confirm('Replace ' + asset.path + '? The current version will be saved first.')) return;
    try {
      if (box?.ariaBusy === 'true') return;
      if (box) box.ariaBusy = 'true';
      const prepare = action === 'variation';
      const result = await versionRequest(asset, prepare ? 'variant' : action, version?.id, name);
      const active = scope === folder && originalSelection === selected && stage?.items === originalCompare &&
        (!box || box.open) && origin.isConnected;
      box?.close();
      if (action === 'restore' || action === 'variant' || prepare) {
        const { path } = result;
        if (action !== 'restore') trashHistory([result]);
        if (!active) return notify('Updated · ' + path);
        if (stage?.items) setView();
        selectPaths([path]);
        if (prepare) return createVariation((targets.length ? targets : [{}]).map(link => ({ ...link, file: library + path })));
        return notify((action === 'variant' ? 'Created ' : 'Restored ') + path);
      }
      if (!active || origin.asset !== asset) return notify('Selection or version changed');
      historyPanel(asset, result.sort((a,b) => b.time - a.time), !!origin.flags.track, {
        run, track: value => flag([origin], 'track', value),
        compare: (a, b) => compareHistory(origin, a, b)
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
    row.append(controls(button('Copy', () => copyReference(text, 'Issue copied')), button('Ignore', () => {
      tile.ignoredIssues ??= new Set();
      tile.ignoredIssues.add(text);
      tile.issues = list.filter(t => t !== text);
      const badge = tile.querySelector('.issue');
      if (!tile.issues.length) badge?.remove();
      else if (badge) badge.textContent = '⚠ ' + tile.issues.length;
      box.close();
    })));
    box.append(row);
  }
  const footer = controls(button('Recheck', () => {
    box.close();
    resetIssues(tile);
    if (!stage) locate(tile);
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
  drawMarks(tile.button, label);
  if (tile.tree) drawMarks(tile.tree, label);
}
function flag(items, key, value = true) {
  for (const tile of items) {
    const next = { ...tile.flags };
    for (const k of key === 'both' ? ['position','size'] : [key]) next[k] = value;
    if (next.size && !tile.flags.size) {
      sizes.set(sizeKey(tile.title, folder), [tile.w, tile.h, tile.scale]);
      tile.manual = true;
    }
    if (Object.values(next).some(Boolean)) flags.set(tile.title, next);
    else flags.delete(tile.title);
    applyFlags(tile);
  }
  if (['size','both'].includes(key) && value) savePreference(sizesKey, sizes);
  if (['position','both'].includes(key) && value && !free) {
    for (const tile of items) positions.set(tile.title, [tile.x, tile.y]);
    pinLayout();
    filter();
    savePreference(keysFor().positions, positions);
    remember();
  }
  savePreference(marksKey, flags);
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
function exportWorkspace() {
  remember();
  try {
    const data = readWorkspace(storageId, collections.keys());
    const { workspace } = validateWorkspace(data, tiles, collections);
    clipboard.download(new Blob([JSON.stringify(workspace, null, 2)], { type:'application/json' }), 'project.opencanvas.json');
  } catch { notify('Could not export workspace · Check stored preferences'); }
}

function reloadPreferences() {
  search.value = '';
  searchView = null;
  const view = openLibrary(library, collections.keys());
  for (const tile of tiles.values()) applyFlags(tile);
  renderTree();
  filter({ restore: true });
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
      if (stage || updatesBlocked()) return notify('Return to Canvas and try again');
      const box = dialog('Import workspace');
      box.append(element('p', 'Merge keeps unlisted items. Replace resets layout and visual preferences. Designs and automatic version capture stay unchanged. Use Undo to recover the previous workspace.'));
      if (skipped.length) box.append(element('p', skipped.length + ' unavailable paths skipped · ' + skipped.slice(0,5).join(', ')));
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
      box.append(controls(button('Merge', () => apply(true), true), button('Replace', () => apply(false))));
    } catch { notify('Invalid workspace or unsupported version'); }
  };
  input.showPicker();
}
