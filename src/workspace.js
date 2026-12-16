import { preview, thumbnail } from './rendering.js';
import { conflicts } from './history.js';
import { write as writeClipboard } from './clipboard.js';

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
  if (rows.length) box.append(controls('Compare against', select));
  for (const row of rows) {
    const group = clone('version');
    const label = row.name || 'Automatic', time = new Date(row.time).toLocaleString();
    group.querySelector('strong').textContent = label;
    group.querySelector('small').textContent = time;
    group.querySelector('form').version = row;
    select.add(new Option(label + ' · ' + time, row.id));
    box.append(group);
  }
  box.onsubmit = event => {
    event.preventDefault();
    const row = event.target.version;
    const action = event.submitter.value;
    if (action === 'preview') {
      const label = row.name || 'Automatic';
      return dialog(label).append(preview({ ...file, url: row.url, name: label }));
    }
    if (action === 'compare') {
      const other = rows[select.selectedIndex - 1];
      if (row === other) return select.focus();
      box.close();
      return compare(row, other);
    }
    if (action === 'reference') {
      if (confirm('This snapshot is outside the project. Use Variant to make an accessible copy. Copy its local path instead?'))
        copyReference('Reference: ' + JSON.stringify(row.source) + '\nTask: ', 'Version path copied');
      return;
    }
    if (action === 'variation' && !confirm('Create an independent project copy for your agent to reference?')) return;
    if (action === 'delete' && !confirm('Delete this saved version?')) return;
    const name = action === 'rename' ? prompt('Version name · clear to unpin', row.name) : '';
    if (name !== null) run(action, row, name, box);
  };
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

export function positionPopover(panel, { left, top, bottom, width }, align = .5) {
  const below = bottom + 7;
  const w = panel.offsetWidth, h = panel.offsetHeight;
  panel.style.left = Math.max(6, Math.min(left + (width - w) * align, innerWidth - w - 6)) + 'px';
  panel.style.top = Math.max(6, below + h < innerHeight ? below : top - h - 7) + 'px';
}

export function invoke(action, args) {
  if (action instanceof HTMLButtonElement) action.click();
  else action(...args);
}

function icon(name) {
  const svg = clone('mark-icon');
  svg.querySelector('use').setAttribute('href', '#' + name);
  return svg;
}

const menuIcons = {
  'Copy to AI': 'copy-icon', 'Copy source': 'code', 'Copy image': 'image-icon', 'Copy selection': 'copy-icon',
  'Open in Focus': 'expand', 'Add note': 'note-icon', 'Move to folder': 'folder-input', Duplicate: 'copy-plus',
  Rename: 'pen-line', 'Copy and export': 'save', 'AI tools': 'square-stack', Review: 'clipboard-list',
  Layout: 'grid', Compare: 'columns', 'Version history': 'history', 'New folder': 'folder',
  'Import files': 'upload', 'Export workspace': 'save', 'Import workspace': 'upload',
  'Edit prompt': 'pen-line', 'Copy as reference': 'copy-icon', 'Create variation': 'square-stack'
};

export function popupMenu(context, mod) {
  context.ontoggle = e => {
    if (e.newState === 'closed') context.replaceChildren();
  };
  function popup(x, y, entries, back) {
    context.hidePopover();
    const buttons = [];
    const items = back ? [['‹  Back', back], '-', ...entries] : entries;
    for (const entry of items) {
      if (!entry) continue;
      if (entry === '-') {
        if (buttons.at(-1)?.localName === 'button') buttons.push(element('hr'));
        continue;
      }
      // A label and optional key hint precede the button, submenu or function and its arguments.
      const [label, hintOrAction] = entry;
      const hasHint = typeof hintOrAction === 'string';
      const action = hasHint ? entry[2] : hintOrAction;
      const shortcut = hasHint ? hintOrAction : action?.ariaKeyShortcuts;
      const group = Array.isArray(action);
      if (!action || (group && !action.some(Boolean))) continue;
      const button = element('button', label);
      const danger = label.endsWith('to Trash');
      if (danger) button.className = 'danger';
      const name = danger ? 'bin' : Object.hasOwn(menuIcons, label) && menuIcons[label];
      if (name) button.prepend(icon(name));
      button.role = 'menuitem';
      if (shortcut) button.append(element('kbd', shortcut.replace(/^Ctrl|^Control/, mod).replace('Plus', '+')));
      if (group) {
        button.ariaHasPopup = 'menu';
        button.ariaLabel = label;
        button.append(icon('chevron'));
      }
      button.onclick = () => {
        if (group) return popup(x, y, action, () => popup(x, y, entries, back));
        context.hidePopover();
        invoke(action, entry.slice(hasHint ? 3 : 2));
      };
      buttons.push(button);
    }
    if (buttons.at(-1)?.localName === 'hr') buttons.pop();
    if (!buttons.length) return;
    context.replaceChildren(...buttons);
    if (back) context.firstChild.className = 'back';
    context.style.left = context.style.top = '0px';
    context.showPopover();
    positionPopover(context, { left: x, top: y, bottom: y, width: 0 });
    context.firstChild.focus({ preventScroll: true });
  }
  context.onkeydown = e => {
    const buttons = [...context.querySelectorAll('button')];
    if (!buttons.length) return;
    if (e.key === 'ArrowRight' && e.target.ariaHasPopup === 'menu') return e.target.click();
    if (e.key === 'ArrowLeft') return context.querySelector('.back')?.click();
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
  for (const tile of stage.page) if (!items.includes(tile)) tile.classList.remove('variant');
  stage.page = items;
  $('#blend').hidden = !['Slider','Opacity'].includes(mode);
  $('#recover').hidden = !stage.origin;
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
    t.comparisonViewport = [individual, h, w].join('/');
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
  const stage = clone('presentation');
  const screen = stage.querySelector('.screen'), bar = stage.querySelector('form');
  const color = bar.querySelector('input'), counter = bar.querySelector('span');
  let i = Math.max(0, items.indexOf(start)), timer;
  color.oninput = () => stage.style.backgroundColor = color.value;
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
    screen.replaceChildren(preview(asset));
    counter.textContent = (i + 1) + ' / ' + items.length;
    fit();
    show();
  }
  function key(value) {
    if (value === 'Escape') stage.close();
    if (value === 'ArrowLeft') step(-1);
    if (value === 'ArrowRight') step(1);
  }
  function full() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }
  bar.onsubmit = event => {
    const { value } = event.submitter;
    if (!value) return; // Exit uses the dialog's native submit behavior.
    event.preventDefault();
    if (value === 'fullscreen') return full();
    if (value.startsWith('#')) stage.style.backgroundColor = color.value = value;
    else key(value);
  };
  stage.onpointermove = stage.ontouchstart = show;
  stage.onkeydown = e => {
    if (e.target !== color && e.key !== 'Escape') key(e.key);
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
  document.body.append(stage);
  stage.showModal();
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
  for (const name of label.split(' ')) marks.append(icon(name));
  button.append(marks);
}


function fileRow(tile, depth) {
  const row = element('button', null, 'tree-file');
  row.style.paddingLeft = Math.min(96, depth * 17 + 12) + 'px';
  row.title = tile.title;
  row.draggable = true;
  row.oncontentvisibilityautostatechange = event => {
    if (!event.skipped) thumbnail(tile);
  };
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

export function renderExplorer(container, root, expanded, library, mod) {
  const rows = [];
  function visit(group, depth) {
    for (const child of group.children) {
      const { path, files } = child;
      const row = child.row ??= folderRow(path, depth, library, mod);
      const open = expanded.has(path);
      const twist = row.querySelector('.disclosure');
      if (twist.ariaExpanded !== String(open)) {
        twist.ariaExpanded = open;
        row.querySelector('use').setAttribute('href', open ? '#folder-open' : '#folder-closed');
      }
      const label = row.querySelector('small');
      if (label.textContent !== String(files.length)) label.textContent = files.length;
      rows.push(row);
      if (open) visit(child, depth + 1);
    }
    for (const tile of group.files) rows.push(tile.tree ??= fileRow(tile, depth));
  }
  visit(root, 0);
  reconcileRows(container, rows);
}

export function renderSections(container, groups, searching, folderLabel) {
  const headings = groups.map(group => {
    const { path, count, closed } = group;
    if (!group.heading) {
      const heading = group.heading = clone('section');
      heading.dataset.path = path;
      const open = heading.children[1];
      heading.lastElementChild.ariaLabel = 'Reorder ' + path;
      open.title = path ? 'Open ' + path : 'Root files';
      open.disabled = !path;
      open.querySelector('span').textContent = folderLabel(path) || 'Root';
    }
    const twist = group.heading.firstElementChild;
    group.heading.lastElementChild.hidden = !path || searching || groups.length < 2;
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
  for (const row of [...container.children]) if (!keep.has(row)) {
    if (row.matches('.collection')) row.firstElementChild.ariaPressed = false;
    row.remove();
  }
  let next = container.firstElementChild;
  for (const row of rows) {
    if (row !== next) container.insertBefore(row, next);
    else next = next.nextElementSibling;
  }
  if (active?.isConnected && document.activeElement !== active) active.focus({ preventScroll: true });
}
