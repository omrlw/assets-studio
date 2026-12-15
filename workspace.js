
export function historyPanel(file, rows, tracked, { run, track, compare, copy, variation }) {
  const box = dialog('Version history');
  box.append(element('small', file.path + ' · Current'));
  const controls = element('div', null, 'row');
  const add = button('Save version', () => {
    const name = prompt('Version name', 'Checkpoint');
    if (name?.trim()) run('save', null, name, box);
  }, true);
  const toggle = button(tracked ? 'Auto capture on' : 'Auto capture off', () => {
    track(!tracked);
    run(tracked ? 'list' : 'save', null, '', box);
  });
  toggle.ariaPressed = tracked;
  controls.append(add, toggle);
  box.append(controls, element('small', 'Local snapshots · 8 MiB each, 30 per file, 500 or 128 MiB per project, 512 MiB total. Named versions are protected. Auto capture requires an open viewer.'));
  if (!rows.length) box.append(element('p', 'No earlier version was captured for this file.'));
  const select = options('Compare against', ['Current']);
  for (const row of rows) select.add(new Option((row.name || 'Automatic') + ' · ' + new Date(row.time).toLocaleString(), row.id));
  if (rows.length) {
    const line = element('div', null, 'row');
    line.append('Compare against', select);
    box.append(line);
  }
  rows.forEach(row => {
    const label = row.name || 'Automatic';
    const group = element('section');
    group.append(element('strong', label), element('small', new Date(row.time).toLocaleString()));
    const actions = element('div', null, 'row');
    const apply = action => run(action, row, '', box);
    actions.append(
      button('Preview', () => {
        const preview = dialog(label);
        const media = element(file.image ? 'img' : 'iframe');
        media.setAttribute('sandbox', 'allow-scripts');
        media.title = label;
        media.src = row.url + (file.image ? '' : '&focus');
        preview.append(media);
      }),
      button('Compare', () => {
        const other = rows.find(r => r.id === select.value);
        if (row === other) return select.focus();
        box.close();
        compare(row, other);
      }),
      button('Restore', () => apply('restore')),
      button('Variant', () => apply('variant')),
      button('Create variation', () => variation(row,box)),
      button('Name', () => {
        const name = prompt('Version name · clear to unpin', row.name);
        if (name !== null) run('rename', row, name, box);
      }),
      button('Reference', () => {
        if (confirm('This snapshot is outside the project. Use Variant to make an accessible copy. Copy its local path instead?'))
          copy('Reference: ' + JSON.stringify(row.source) + '\nTask: ', 'Version path copied');
      }),
      button('Delete', () => { if (confirm('Delete this saved version?')) apply('delete'); })
    );
    group.append(actions);
    box.append(group);
  });
}

export function element(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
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
      button.setAttribute('role', 'menuitem');
      if (shortcut) button.append(element('kbd', shortcut.replace('Ctrl', mod)));
      if (group) {
        button.setAttribute('aria-haspopup', 'menu');
        button.setAttribute('aria-label', label);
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
    const frame = element(asset.image ? 'img' : 'iframe');
    frame.title = asset.name;
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.src = asset.url + (asset.image ? '' : '&focus');
    screen.replaceChildren(frame);
    counter.textContent = (i + 1) + ' / ' + items.length;
    fit();
    show();
  }
  function key(key) {
    if (key === 'Escape') stage.close();
    if (key === 'ArrowLeft') step(-1);
    if (key === 'ArrowRight') step(1);
  }
  function message(e) {
    if (e.source !== screen.firstChild?.contentWindow) return;
    key(e.data === 'back-to-grid' ? 'Escape' : e.data?.present);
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
  function visibility() {
    if (document.hidden) {
      clearTimeout(timer);
      screen.replaceChildren();
    } else if (stage.open) step(0);
  }
  document.addEventListener('visibilitychange', visibility);
  const resize = new ResizeObserver(fit);
  resize.observe(stage);
  window.addEventListener('message', message);
  const wasFull = !!document.fullscreenElement;
  function fullChange() {
    if (!document.fullscreenElement && stage.open) stage.close();
  }
  document.addEventListener('fullscreenchange', fullChange);
  stage.onclose = () => {
    clearTimeout(timer);
    resize.disconnect();
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('message', message);
    document.removeEventListener('fullscreenchange', fullChange);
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

export function drawMarks(button) {
  if (!button.dataset.marks && !button.hasMarks) return;
  button.querySelector('.marks')?.remove();
  button.hasMarks = !!button.dataset.marks;
  if (!button.hasMarks) return;
  const marks = element('span', null, 'marks');
  marks.title = button.dataset.marks;
  for (const name of button.dataset.marks.split(' ')) {
    const icon = document.getElementById('mark-icon').content.firstElementChild.cloneNode(true);
    icon.querySelector('use').setAttribute('href', '#' + name);
    marks.append(icon);
  }
  button.append(marks);
}

export const parentPath = path => path.substring(0, path.lastIndexOf('/'));

function fileRow(tile, depth) {
  const row = element('button', null, 'tree-file');
  if (tile.button.dataset.marks) row.dataset.marks = tile.button.dataset.marks;
  row.style.paddingLeft = Math.min(96, depth * 13 + 24) + 'px';
  row.title = tile.title;
  row.draggable = true;
  row.ariaPressed = tile.button.ariaPressed;
  row.append(tile.button.querySelector('svg').cloneNode(true), element('span', tile.asset.name));
  drawMarks(row);
  return row;
}

// Both views use the same alphabetical file lists. Build rows only for open branches.
export function renderExplorer(container, collections, files, expanded, ranks, compare) {
  const children = Map.groupBy(collections.keys(), parentPath);
  const folders = [];
  const rank = path => ranks.get(path) ?? Infinity;
  const rows = [];
  function visit(parent, show, depth) {
    for (const path of (children.get(parent) ?? []).sort((a,b) => rank(a) - rank(b) || compare(a,b))) {
      folders.push(path);
      if (show) {
        const row = collections.get(path);
        const twist = row.querySelector('.disclosure');
        if (twist.ariaExpanded !== String(expanded.has(path))) twist.ariaExpanded = expanded.has(path);
        if (!row.style.getPropertyValue('--indent')) row.style.setProperty('--indent', Math.min(72, depth * 13) + 'px');
        rows.push(row);
      }
      visit(path, show && expanded.has(path), depth + 1);
    }
    if (show) for (const tile of files.get(parent) ?? []) rows.push(tile.tree ??= fileRow(tile, depth));
  }
  visit('', true, 0);
  reconcileRows(container, rows);
  return folders;
}

export function renderSections(container, groups, searching, folderLabel) {
  const template = document.getElementById('section').content;
  const headings = groups.map(group => {
    const { path, count, closed } = group;
    if (!group.heading) {
      const heading = group.heading = template.firstElementChild.cloneNode(true);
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
