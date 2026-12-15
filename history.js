// Only committed operations enter the session history. Keep board deltas, never design bytes.
export const undo = [],
  redo = [];
export let replaying = false;
export function record(action) {
  if (replaying || !action) return;
  undo.push(action);
  if (undo.length > 60) undo.shift();
  redo.length = 0;
}
export async function replayOperation(forward) {
  const from = forward ? redo : undo, to = forward ? undo : redo;
  if (replaying || !from.length) return;
  replaying = true;
  try {
    await from.at(-1)(forward);
    to.push(from.pop());
  } finally {
    replaying = false;
  }
}
// Points and sizes are replaced, never mutated. Inspect only the keys an edit can touch.
export function changes(before, after, all = false) {
  const diff = [];
  for (const [key, value] of before) {
    const next = after.get(key);
    if (value === next || (next && value?.length === next.length && next.every((v, i) => v === value[i]))) continue;
    diff.push([key, value, next]);
  }
  if (all) for (const [key, value] of after) if (!before.has(key)) diff.push([key, undefined, value]);
  return diff;
}
export async function mutate(route, method = 'POST', body, headers) {
  const response = await fetch(route, { method, headers, body: body && JSON.stringify(body) });
  if (!response.ok) throw Object.assign(Error('File changed'), { status: response.status });
  return response;
}
// Only a successful inverse operation can advance the expected version of a previous edit.
const rebased = new Map();
function latest(item) {
  // A revision can pass through several independent Undo/Redo operations.
  for (let i = 0; i < rebased.size && rebased.has(item.url); i++) item = rebased.get(item.url);
  return item;
}
// Renaming, moving, editing and restoring all replace the expected revisions.
// Keep only the identities needed for replay, even when the source has a large excerpt.
export function recordFiles(before, after, apply) {
  if (!after.length || after.some(item => !item.url)) return;
  let current = after;
  record(async forward => {
    const target = forward ? after : before;
    const next = await apply(current.map(latest), target, forward);
    if (rebased.size > 1000) rebased.clear();
    next.forEach((item, i) => {
      const original = target[i];
      if (original?.path === item.path && original.url !== item.url) rebased.set(original.url, item);
    });
    current = next;
  });
}
