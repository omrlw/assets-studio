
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

const recent = new Set();
export function palette(entries, normalize) {
  const box = dialog('Quick actions');
  const input = element('input');
  input.type = 'search';
  input.placeholder = input.ariaLabel = 'Search actions, files, folders or notes';
  const results = element('div', null, 'results');
  box.append(input, results);
  let active = 0;
  const items = entries.filter(Boolean).map(([title, fn, key, tags = '']) =>
    ({ title, fn, key, search: normalize(title + ' ' + tags) }));
  function render() {
    const q = normalize(input.value.trim());
    const hits = [];
    for (const item of items) {
      const index = item.search.indexOf(q);
      if (index < 0) continue;
      item.score = (index === 0 ? 0 : 2) + (recent.has(item.title) ? 0 : 1);
      hits.push(item);
    }
    active = 0;
    const rows = hits.sort((a,b) => a.score - b.score).slice(0, 60).map(({title,fn,key},i) => {
      const b = button('', () => {
        box.close();
        recent.add(title);
        if (recent.size > 6) recent.delete(recent.values().next().value);
        fn();
      });
      b.append(element('span',title), element('kbd',key));
      b.ariaPressed = i === 0;
      return b;
    });
    results.replaceChildren(...(rows.length ? rows : ['No results']));
    results.scrollTop = 0;
  }
  input.oninput = render;
  input.onkeydown = e => {
    if (e.isComposing || !results.childElementCount) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      return results.children[active].click();
    }
    if (!['ArrowUp','ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    results.children[active].ariaPressed = false;
    const n = results.childElementCount;
    active = (active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    results.children[active].ariaPressed = true;
    results.children[active].scrollIntoView({ block: 'nearest' });
  };
  render();
  input.focus();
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

function fileRow(tile, depth, locate, preview) {
  const row = element('button', null, 'tree-file');
  if (tile.button.dataset.marks) row.dataset.marks = tile.button.dataset.marks;
  row.style.paddingLeft = Math.min(96, depth * 13 + 24) + 'px';
  row.title = tile.title;
  row.draggable = true;
  row.ariaPressed = tile.button.ariaPressed;
  row.append(tile.button.querySelector('svg').cloneNode(true), element('span', tile.asset.name));
  drawMarks(row);
  row.onclick = e => locate(tile, e);
  row.ondblclick = preview;
  row.ondragstart = e => {
    if (row.ariaPressed !== 'true') locate(tile, e);
    e.dataTransfer.setData('application/x-canvas-move', location.pathname);
    e.dataTransfer.effectAllowed = 'move';
    document.getElementById('sidebar').classList.add('receiving');
  };
  row.ondragend = () => document.getElementById('sidebar').classList.remove('receiving');
  return row;
}

// Gallery order is already alphabetical. Only build file rows under open folders.
export function renderExplorer(container, collections, gallery, expanded, ranks, compare, locate, preview) {
  const folders = [], children = new Map(), files = new Map();
  const rank = path => ranks.get(path) ?? Infinity;
  function add(map, key, value) {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  }
  for (const path of collections.keys()) add(children, parentPath(path), path);
  for (const tile of gallery.children) {
    if (tile.asset && !tile.revision && (!tile.folder || expanded.has(tile.folder))) add(files, tile.folder, tile);
  }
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
    if (show) for (const tile of files.get(parent) ?? []) rows.push(tile.tree ??= fileRow(tile, depth, locate, preview));
  }
  visit('', true, 0);
  const keep = new Set(rows);
  const active = container.contains(document.activeElement) && document.activeElement;
  for (const row of [...container.children]) if (!keep.has(row)) row.remove();
  let next = container.firstElementChild;
  for (const row of rows) {
    if (row !== next) container.insertBefore(row, next);
    else next = next.nextElementSibling;
  }
  if (active?.isConnected && document.activeElement !== active) active.focus({ preventScroll: true });
  return folders;
}
