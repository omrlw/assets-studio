import { conflicts } from './history.js';
import { write as writeClipboard } from './clipboard.js';
import { parentPath } from './annotations.js';

export const $ = selector => document.querySelector(selector);
export const clone = id => document.getElementById(id).content.firstElementChild.cloneNode(true);

// File conflicts and the final operation result share one announcement.
let feedbackTimer;
export function flushConflicts() {
  if (!conflicts.size) return;
  const message = [...conflicts].join(' · ');
  conflicts.clear();
  notify(message);
}
export function notify(message) {
  if (conflicts.size) {
    conflicts.add(message);
    return;
  }
  const feedback = $('#feedback');
  feedback.textContent = message;
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => { feedback.textContent = ''; }, 2500);
}

export async function copyReference(text, message) {
  try {
    await writeClipboard(text);
    notify(message);
    return true;
  } catch {
    notify('Could not copy to the clipboard');
  }
}

function preview(asset, title, url = asset.url) {
  const media = clone(asset.image ? 'svg' : 'html');
  media.title = title;
  media.src = url + (asset.image ? '' : '&focus');
  return media;
}

export function historyPanel(file, rows, tracked, { run, track, compare }) {
  const box = dialog('Version history');
  box.append(element('small', file.path + ' · Current'));
  const add = button('Save version', () => {
    const name = prompt('Version name', 'Checkpoint');
    if (name?.trim()) run('save', null, name, box);
  }, true);
  const toggle = button(tracked ? 'Auto capture on' : 'Auto capture off', () => {
    track(!tracked);
    run(tracked ? 'list' : 'save', null, '', box);
  });
  toggle.ariaPressed = tracked;
  box.append(controls(add, toggle), element('small', 'Local snapshots · 8 MiB each, 30 per file, 500 or 128 MiB per project, 512 MiB total. Named versions are protected. Auto capture requires an open viewer.'));
  if (!rows.length) box.append(element('p', 'No earlier version was captured for this file.'));
  const select = options('Compare against', ['Current']);
  for (const row of rows) select.add(new Option((row.name || 'Automatic') + ' · ' + new Date(row.time).toLocaleString(), row.id));
  if (rows.length) box.append(controls('Compare against', select));
  rows.forEach(row => {
    const label = row.name || 'Automatic';
    const group = element('section');
    group.append(element('strong', label), element('small', new Date(row.time).toLocaleString()));
    const apply = action => run(action, row, '', box);
    group.append(controls(
      button('Preview', () => {
        dialog(label).append(preview(file, label, row.url));
      }),
      button('Compare', () => {
        const other = rows.find(r => r.id === select.value);
        if (row === other) return select.focus();
        box.close();
        compare(row, other);
      }),
      button('Restore', () => apply('restore')),
      button('Variant', () => apply('variant')),
      button('Create variation', () => {
        if (confirm('Create an independent project copy for your agent to reference?')) apply('variation');
      }),
      button('Name', () => {
        const name = prompt('Version name · clear to unpin', row.name);
        if (name !== null) run('rename', row, name, box);
      }),
      button('Reference', () => {
        if (confirm('This snapshot is outside the project. Use Variant to make an accessible copy. Copy its local path instead?'))
          copyReference('Reference: ' + JSON.stringify(row.source) + '\nTask: ', 'Version path copied');
      }),
      button('Delete', () => { if (confirm('Delete this saved version?')) apply('delete'); })
    ));
    box.append(group);
  });
}

export function element(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}
export function controls(...children) {
  const row = element('div', null, 'row');
  row.append(...children);
  return row;
}
export function button(title, action, primary = false) {
  const el = element('button', title, primary ? 'primary' : '');
  el.onclick = action;
  return el;
}
export function options(label, values) {
  const select = element('select');
  select.ariaLabel = label;
  for (const value of values) select.add(new Option(value));
  return select;
}
export function dialog(title) {
  const box = element('dialog', null, 'workspace');
  box.ariaLabel = title;
  const head = element('h2', title);
  const close = button('×', () => box.close());
  close.ariaLabel = 'Close';
  head.append(close);
  box.append(head);
  document.body.append(box);
  box.onclose = () => box.remove();
  box.showModal();
  return box;
}

export function positionPopover(panel, { left, top, bottom, width }) {
  const below = bottom + 7;
  const w = panel.offsetWidth, h = panel.offsetHeight;
  panel.style.left = Math.max(6, Math.min(left + width / 2 - w / 2, innerWidth - w - 6)) + 'px';
  panel.style.top = Math.max(6, below + h < innerHeight ? below : top - h - 7) + 'px';
}

export function popupMenu(context, mod) {
  context.ontoggle = e => {
    if (e.newState === 'closed') {
      context.replaceChildren();
      context.back = null;
    }
  };
  function popup(x, y, entries, back) {
    if (context.matches(':popover-open')) context.hidePopover();
    const buttons = [];
    const items = back ? [['‹  Back', back], '-', ...entries] : entries;
    for (const entry of items) {
      if (!entry) continue;
      if (entry === '-') {
        if (buttons.at(-1)?.localName === 'button') buttons.push(element('hr'));
        continue;
      }
      const [label, action, shortcut] = entry;
      const group = Array.isArray(action);
      if (!action || (group && !action.some(Boolean))) continue;
      const button = element('button', label);
      if (label.endsWith('to Trash')) button.className = 'danger';
      button.role = 'menuitem';
      if (shortcut) button.append(element('kbd', shortcut.replace('Ctrl', mod)));
      if (group) {
        button.ariaHasPopup = 'menu';
        button.ariaLabel = label;
        button.append(element('kbd', '›'));
      }
      button.onclick = () => {
        if (group) return popup(x, y, action, () => popup(x, y, entries, back));
        context.hidePopover();
        action();
      };
      buttons.push(button);
    }
    if (buttons.at(-1)?.localName === 'hr') buttons.pop();
    if (!buttons.length) return;
    context.replaceChildren(...buttons);
    context.back = back;
    context.style.left = context.style.top = '0px';
    context.showPopover();
    positionPopover(context, { left: x, top: y, bottom: y, width: 0 });
    context.querySelector('button')?.focus({ preventScroll: true });
  }
  context.onkeydown = e => {
    const buttons = [...context.querySelectorAll('button')];
    if (!buttons.length) return;
    if (e.key === 'ArrowRight' && e.target.ariaHasPopup === 'menu') return e.target.onclick();
    if (e.key === 'ArrowLeft') return context.back?.();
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
  return popup;
}

export async function freezeVariant(frame, signal) {
  if (frame.capturing) return;
  const valid = () => frame.isConnected && !signal.aborted;
  frame.capturing = true;
  try {
    const { still } = await import('./svg-export.js');
    if (!valid()) return;
    const image = await still(frame, 1440, signal);
    if (valid()) {
      image.comparisonStill = true;
      frame.parentElement.replaceChildren(image);
    }
  } catch {
    if (valid()) notify('Snapshot unavailable · Dynamic content may still change');
  } finally {
    frame.capturing = false;
  }
}

// Focus and Compare share one device viewport. Grid handles placement and overlays.
export function arrangeGallery(gallery, stage, selected, width, height, requested) {
  const available = Math.max(1, width - 24);
  if (!stage.items) {
    const w = requested || available;
    const scale = Math.min(1, available / w);
    return { w, h: Math.min(4096, Math.max(1, Math.floor((height - 12) / scale))), scale };
  }
  const mode = $('#comparison').value;
  const overlay = ['Slider','Opacity','Difference','Before / After'].includes(mode);
  const offset = Math.floor(stage.items.indexOf(selected) / 12) * 12;
  const items = mode === 'Switch' ? [selected] : stage.items.slice(offset, offset + 12);
  for (const tile of stage.page ?? []) if (!items.includes(tile)) tile.classList.remove('variant');
  stage.page = items;
  $('#blend').hidden = !['Slider','Opacity'].includes(mode);
  $('#recover').hidden = !stage.origin;
  $('#sync-scroll').hidden = !!stage.capture || mode === 'Switch';
  $('#flip').textContent = overlay ? 'Swap' : 'Next';
  gallery.classList.toggle('overlay', overlay);
  gallery.dataset.mode = mode;
  const cols = overlay ? 1 : mode === 'Grid' ? Math.ceil(Math.sqrt(items.length)) : items.length;
  const rows = overlay ? 1 : Math.ceil(items.length / cols);
  const w = requested || Math.max(320, Math.floor((width - 24) / cols) - 28);
  const designWidth = cols * (w + 28) - 28;
  // Use the spare vertical space on a narrow board for portrait designs.
  const fitWidth = Math.min(1, available / designWidth);
  const fitHeight = ((height - 18) / fitWidth + 31) / rows - 56;
  const h = Math.round(Math.max(220, Math.min(1100, Math.max(w * 0.68, Math.min(w * 1.3, fitHeight)))));
  const designHeight = rows * (h + 56) - 31;
  gallery.style.setProperty('--columns', cols);
  for (const [i, t] of items.entries()) {
    t.classList.add('variant');
    t.style.order = i;
    const individual = overlay ? w : stage.widths.get(t) || w;
    const viewport = [individual, h, w].join('/');
    if (t.comparisonViewport !== viewport && t.art.firstChild?.comparisonStill) t.art.replaceChildren();
    t.comparisonViewport = viewport;
    t.style.setProperty('--individual', individual + 'px');
    t.style.setProperty('--factor', Math.min(1, w / individual));
  }
  const scale = Math.min(fitWidth, Math.max(1, height - 18) / designHeight);
  return { w: designWidth, h: designHeight, scale };
}

export function syncReading(selected, items) {
  const reading = selected.reading || { x:0, y:0 };
  for (const tile of items) {
    if (tile === selected) continue;
    tile.reading = { ...reading };
    tile.art.firstElementChild?.contentWindow?.postMessage({ inspect:'restore', ...reading }, '*');
  }
}

export function presentation(items, start, done) {
  const stage = element('dialog', null, 'stage');
  stage.ariaLabel = 'Presentation';
  const screen = element('div', null, 'screen');
  const bar = element('div', null, 'panel');
  let i = Math.max(0, items.indexOf(start)), timer;
  const counter = element('span');
  const color = element('input');
  color.type = 'color';
  color.ariaLabel = 'Custom background';
  color.value = '#f9fafb';
  const background = value => stage.style.backgroundColor = color.value = value;
  color.oninput = () => background(color.value);
  function show() {
    bar.classList.remove('quiet');
    clearTimeout(timer);
    timer = setTimeout(() => bar.classList.add('quiet'), 1700);
  }
  function fit() {
    const tile = items[i];
    const w = tile.w / tile.scale, h = tile.h / tile.scale;
    const scale = Math.min(stage.clientWidth / w, stage.clientHeight / h);
    Object.assign(screen.style, { width: w + 'px', height: h + 'px', transform: 'translate(-50%,-50%) scale(' + scale + ')' });
  }
  function step(delta) {
    i = (i + delta + items.length) % items.length;
    const { asset } = items[i];
    screen.replaceChildren(preview(asset, asset.name));
    counter.textContent = (i + 1) + ' / ' + items.length;
    fit();
    show();
  }
  function key(key) {
    if (key === 'Escape') stage.close();
    if (key === 'ArrowLeft') step(-1);
    if (key === 'ArrowRight') step(1);
  }
  const full = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };
  bar.append(button('‹', () => step(-1)), counter, button('›', () => step(1)),
    button('Light', () => background('#f9fafb')), button('Dark', () => background('#1b1d22')), color,
    button('⛶', full), button('Exit', () => stage.close()));
  for (const [index, label] of [[0,'Previous design'], [2,'Next design'], [6,'Fullscreen']]) {
    bar.children[index].title = bar.children[index].ariaLabel = label;
  }
  stage.append(screen, bar);
  document.body.append(stage);
  stage.onmousemove = stage.ontouchstart = show;
  stage.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') e.preventDefault();
    if (e.target !== color || e.key === 'Escape') key(e.key);
  };
  const events = new AbortController();
  const { signal } = events;
  const resize = new ResizeObserver(fit);
  resize.observe(stage);
  const wasFull = !!document.fullscreenElement;
  window.addEventListener('message', e => {
    if (e.source === screen.firstChild?.contentWindow) key(e.data === 'back-to-grid' ? 'Escape' : e.data?.present);
  }, { signal });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return stage.open && step(0);
    clearTimeout(timer);
    screen.replaceChildren();
  }, { signal });
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && stage.open) stage.close();
  }, { signal });
  stage.onclose = () => {
    clearTimeout(timer);
    resize.disconnect();
    events.abort();
    stage.remove();
    if (!wasFull && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    done();
  };
  stage.tabIndex = -1;
  stage.showModal();
  stage.focus();
  step(0);
  if (!wasFull) full();
}

export function drawMarks(button, label) {
  if (label === (button.dataset.marks || '')) return;
  button.dataset.marks = label;
  button.querySelector('.marks')?.remove();
  if (!label) return;
  const marks = element('span', null, 'marks');
  marks.title = label;
  for (const name of label.split(' ')) {
    const icon = clone('mark-icon');
    icon.querySelector('use').setAttribute('href', '#' + name);
    marks.append(icon);
  }
  button.append(marks);
}


function fileRow(tile, depth) {
  const row = element('button', null, 'tree-file');
  row.style.paddingLeft = Math.min(96, depth * 13 + 24) + 'px';
  row.title = tile.title;
  row.draggable = true;
  row.ariaPressed = tile.button.ariaPressed;
  row.append(tile.button.querySelector('svg').cloneNode(true), element('span', tile.asset.name));
  drawMarks(row, tile.button.dataset.marks || '');
  return row;
}

function folderRow(path, depth, library, mod) {
  const row = clone('collection');
  row.style.setProperty('--indent', Math.min(72, depth * 13) + 'px');
  const button = row.firstElementChild;
  button.dataset.folder = path;
  button.title = path + ' · Drag to reorder · Double-click to rename (F2)';
  button.querySelector('span').textContent = path.split('/').at(-1);
  row.querySelector('.disclosure').ariaLabel = 'Toggle ' + path;
  const copy = row.querySelector('.copy-path'), discard = row.querySelector('.remove-folder');
  copy.title = copy.ariaLabel = 'Copy path (' + mod + '+Shift+C) · ' + library + path + '/';
  discard.title = discard.ariaLabel = 'Move folder to Trash (Delete) · ' + path;
  return row;
}

// Map order is also the canvas order. Collapsed branches need paths, not DOM nodes.
export function renderExplorer(container, paths, previous, files, expanded, { ranks, compare, library, mod }) {
  const children = Map.groupBy(paths, parentPath);
  const folders = new Map(), rows = [];
  const rank = path => ranks.get(path) ?? Infinity;
  function visit(parent, show, depth) {
    for (const path of (children.get(parent) ?? []).sort((a,b) => rank(a) - rank(b) || compare(a,b))) {
      const open = show && expanded.has(path);
      const row = show ? previous.get(path) ?? folderRow(path, depth, library, mod) : null;
      folders.set(path, row);
      if (row) {
        const twist = row.querySelector('.disclosure');
        if (twist.ariaExpanded !== String(open)) twist.ariaExpanded = open;
        const label = row.querySelector('small'), count = files.get(path)?.length ?? 0;
        if (label.textContent !== String(count)) label.textContent = count;
        rows.push(row);
      }
      visit(path, open, depth + 1);
    }
    if (show) for (const tile of files.get(parent) ?? []) rows.push(tile.tree ??= fileRow(tile, depth));
  }
  visit('', true, 0);
  reconcileRows(container, rows);
  return folders;
}

export function renderSections(container, groups, searching, folderLabel) {
  const headings = groups.map(group => {
    const { path, count, closed } = group;
    if (!group.heading) {
      const heading = group.heading = clone('section');
      heading.dataset.path = path;
      const open = heading.lastElementChild;
      open.title = path ? 'Open ' + path : 'Root files';
      open.disabled = !path;
      open.querySelector('span').textContent = folderLabel(path) || 'Root';
    }
    const twist = group.heading.firstElementChild;
    twist.hidden = !path || searching;
    twist.ariaExpanded = !closed;
    twist.ariaLabel = (closed ? 'Expand ' : 'Collapse ') + path;
    const label = group.heading.querySelector('small');
    if (label.textContent !== String(count)) label.textContent = count;
    return group.heading;
  });
  reconcileRows(container, headings);
}

function reconcileRows(container, rows) {
  const keep = new Set(rows);
  const active = container.contains(document.activeElement) && document.activeElement;
  for (const row of [...container.children]) if (!keep.has(row)) row.remove();
  let next = container.firstElementChild;
  for (const row of rows) {
    if (row !== next) container.insertBefore(row, next);
    else next = next.nextElementSibling;
  }
  if (active?.isConnected && document.activeElement !== active) active.focus({ preventScroll: true });
}
