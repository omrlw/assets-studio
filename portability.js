// Only these preferences travel between projects. Storage keys are always built locally.
const check = valid => { if (!valid) throw Error('Invalid workspace data'); };
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const number = n => Number.isFinite(n) && Math.abs(n) <= 1e7;
const rank = n => Number.isSafeInteger(n) && number(n);
const boolean = n => typeof n === 'boolean';
const path = p => typeof p === 'string' && !/[\\:\x00-\x1f]/.test(p) &&
  (!p || p.split('/').every(part => part && part !== '.' && part !== '..'));
export function layoutKeys(id, folder) {
  const suffix = ':' + id + '/' + folder;
  return { positions: 'positions' + suffix, order: 'order' + suffix, view: 'view' + suffix };
}
export const sizeKey = (file, folder) => folder === undefined ? file : file + '\0' + folder;
const point = p => Array.isArray(p) && p.length === 2 && p.every(number);
const size = value => Array.isArray(value) && (!value.length || ([2,3].includes(value.length) &&
  value.every(v => number(v) && v > 0 && v <= 4096) && (value[2] ?? 1) <= 8 &&
  Math.max(value[0],value[1]) / (value[2] ?? 1) <= 16384));
const mark = flags => object(flags) && Object.keys(flags).every(key =>
  ['position','size','approved','favorite','track'].includes(key) && boolean(flags[key]));

const validators = { sizes: size, positions: point, order: rank, folders: rank, marks: mark };
const serialize = value => value == null ? null : JSON.stringify(value);
const write = (key, json) => json === null ? localStorage.removeItem(key) : localStorage.setItem(key, json);

// A broken entry in browser storage should not disable the other designs.
export function readPreference(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    const kind = key.split(':', 1)[0];
    if (kind === 'studio' || kind === 'view') return object(value) ? value : undefined;
    const valid = validators[kind];
    if (valid && Array.isArray(value)) return value.filter(row =>
      Array.isArray(row) && row.length === 2 && typeof row[0] === 'string' && valid(row[1]));
  } catch {}
}

export function writePreference(key, value, previous = key) {
  if (value instanceof Map) value = value.size ? [...value] : null;
  const json = serialize(value);
  if (localStorage.getItem(key) !== json) write(key, json);
  if (previous !== key) localStorage.removeItem(previous);
}

export function readWorkspace(id, folders) {
  const settings = readPreference('studio:' + id) || {};
  const marks = (readPreference('marks:' + id) || []).map(([file, { track, ...flags }]) => [file, flags]);
  const scopes = [];
  for (const folder of ['', ...folders]) {
    const item = { folder };
    for (const [kind, key] of Object.entries(layoutKeys(id, folder))) {
      const value = readPreference(key);
      if (value) item[kind] = value;
    }
    if (Object.keys(item).length > 1) scopes.push(item);
  }
  const sizes = (readPreference('sizes:' + id) || []).map(([key,value]) => {
    const [file,folder] = key.split('\0');
    return { file, folder, value };
  });
  return { format: 'Open Canvas', version: 1, settings, marks, sizes, folders: readPreference('folders:' + id) || [], scopes };
}

export function validateWorkspace(data, files, folders) {
  if (data?.format !== 'Open Canvas' || data.version !== 1) throw Error('Unsupported workspace format or version');
  const skipped = new Set();
  function exists(set, key) {
    check(path(key));
    if (set.has(key)) return true;
    skipped.add(key);
    return false;
  }
  const folder = p => p === '' || exists(folders, p);
  const file = p => exists(files, p) && !p.startsWith('.trash/');
  function pairs(rows, accept, validate) {
    check(Array.isArray(rows));
    return rows.filter(row => {
      check(Array.isArray(row) && row.length === 2 && validate(row[1]));
      return accept(row[0]);
    });
  }
  const s = data.settings;
  check(object(s) && Array.isArray(s.expanded) && [s.pins,s.stopped,s.hidden].every(boolean));
  check(['cursor','select','hand','note'].includes(s.tool) && ['light','dark','transparent'].includes(s.background));
  check(['Grid','Side by side','Switch','Before / After','Slider','Opacity','Difference'].includes(s.comparison));
  check(s.collapsed === undefined || Array.isArray(s.collapsed));
  const settings = { collapsed: (s.collapsed ?? []).filter(folder), folder: folder(s.folder) ? s.folder : '', expanded: s.expanded.filter(folder),
    pins: s.pins, stopped: s.stopped, hidden: s.hidden, tool: s.tool, background: s.background, comparison: s.comparison };
  const marks = pairs(data.marks, file, flags => mark(flags) && !('track' in flags));
  check(Array.isArray(data.sizes) && Array.isArray(data.scopes));
  const sizes = data.sizes.filter(({file: name,folder: scope,value}) => {
    check(size(value));
    return file(name) && (scope === undefined || folder(scope));
  }).map(({file,folder,value}) => ({file,folder,value}));
  const scopes = data.scopes.filter(item => folder(item.folder)).map(({ folder, view, positions, order }) => {
    const scope = { folder };
    if (view !== undefined) {
      check(object(view) && [view.left,view.top,view.zoom].every(number) &&
        view.zoom > 0 && view.zoom <= 400 && boolean(view.free));
      scope.view = { left:view.left, top:view.top, zoom:view.zoom, free:view.free };
    }
    if (positions !== undefined) scope.positions = pairs(positions, file, point);
    if (order !== undefined) scope.order = pairs(order,file,rank);
    return scope;
  });
  const workspace = { format:data.format, version:1, settings, marks, sizes, folders:pairs(data.folders,folder,rank), scopes };
  return { workspace, skipped: [...skipped] };
}

export function preferenceChanges(id, data, folders, merge) {
  const changes = new Map();
  function put(key, value) {
    const json = serialize(value);
    if (localStorage.getItem(key) !== json) changes.set(key, json);
  }
  function combine(key, rows) {
    const values = new Map(merge ? readPreference(key) : []);
    for (const [path, value] of rows ?? []) values.set(path, value);
    put(key, values.size ? [...values] : null);
  }
  const studio = 'studio:' + id;
  const settings = { ...data.settings };
  if (merge) {
    const current = readPreference(studio);
    for (const key of ['expanded', 'collapsed']) {
      const previous = current?.[key];
      if (Array.isArray(previous)) settings[key] = [...new Set([...previous.filter(path), ...settings[key]])];
    }
  }
  put(studio, settings);
  const marks = 'marks:' + id;
  const flags = new Map(data.marks);
  for (const [file,previous] of readPreference(marks) ?? []) {
    const keep = merge ? previous : previous.track ? { track: true } : {};
    if (Object.keys(keep).length) flags.set(file, { ...keep, ...flags.get(file) });
  }
  put(marks, [...flags]);
  combine('folders:' + id, data.folders);
  combine('sizes:' + id, data.sizes.map(({ file,folder,value }) => [sizeKey(file, folder), value]));
  const scopes = new Map(data.scopes.map(item => [item.folder,item]));
  for (const folder of ['', ...folders]) {
    const scope = scopes.get(folder);
    for (const [kind, key] of Object.entries(layoutKeys(id, folder))) {
      if (merge && !scope?.[kind]) continue;
      if (kind === 'view') put(key, scope?.view);
      else combine(key, scope?.[kind]);
    }
  }
  return changes;
}

export function applyPreferences(changes) {
  const before = new Map();
  try {
    for (const [key, value] of changes) {
      const previous = localStorage.getItem(key);
      write(key, value);
      before.set(key, previous);
    }
  } catch (error) {
    for (const [key, value] of [...before].reverse()) write(key, value);
    throw error;
  }
  return before;
}
