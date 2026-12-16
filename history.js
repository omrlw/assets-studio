export const conflicts = new Set();

// Normalize single-file receipts, batch results and folder IDs at the HTTP boundary.
export async function mutate(route, body, method = 'POST', headers) {
  const response = await fetch(route, { method, headers, body: body && JSON.stringify(body) });
  const { status, headers: info } = response;
  if (info.has('X-History-Conflict')) conflicts.add('History could not follow the move');
  if (info.has('X-Note-Conflicts')) conflicts.add('Some notes changed · Check references in Notes');
  // A failed batch can have a committed prefix. Keep it undoable.
  if (status === 409 && body?.revisions) {
    const partial = await response.json().catch(() => null);
    if (partial?.length) return partial;
  }
  if (!response.ok) throw Object.assign(Error('File changed'), { status });
  if (status === 201 || (status === 204 && !info.has('X-Path'))) return info.get('X-Folder-Id');
  const result = status === 204 ? decodeURIComponent(info.get('X-Path')) : await response.json();
  const version = info.get('X-Revisions');
  if (!version) return result;
  const file = result.split('/').map(encodeURIComponent).join('/');
  return { path: result, url: location.pathname + 'files/' + file + version };
}

// Stop on the first failure, preserving receipts for every committed file.
export async function writeBatch(items, write) {
  const results = [];
  try {
    for (const item of items) results.push(await write(item));
  } catch (error) {
    if (!results.length) throw error;
  }
  return results;
}

// Only committed operations enter the session history. Keep board deltas, never design bytes.
export const undo = [];
export const redo = [];
let replaying = false;
export function record(action, files = []) {
  if (replaying || !action) return;
  undo.push({ action, files });
  if (undo.length > 60) undo.shift();
  redo.length = 0;
}
export async function replayOperation(forward) {
  const from = forward ? redo : undo, to = forward ? undo : redo;
  if (replaying || !from.length) return;
  replaying = true;
  try {
    await from.at(-1).action(forward);
    to.push(from.pop());
  } finally {
    replaying = false;
  }
}
// Consecutive edits of the same revision share one receipt. Undo updates the
// preceding edit, Redo updates the next one. An external edit never matches.
export function recordFiles(before, after, apply) {
  if (!after.length || after.some(file => !file.url)) return;
  if (before.length) {
    const sources = new Map(before.map(file => [file.url, file]));
    for (const { files } of undo) {
      for (const file of files) if (sources.has(file.url)) sources.set(file.url, file);
    }
    before = before.map(file => sources.get(file.url));
  }
  let current = after;
  record(async forward => {
    const target = forward ? after : before;
    const result = await apply(current, target, forward);
    current = result.map((file, i) => {
      // A numbered restore must never advance the revision at the old path.
      if (file.path !== target[i]?.path) return file;
      target[i].url = file.url;
      return target[i];
    });
  }, after);
}
