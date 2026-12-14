// Only committed operations enter the session history. Keep board deltas, never design bytes.
export const undo = [],
  redo = [];
export let replaying = false;
export function record(action) {
  if (replaying) return;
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
export function changes(a, b) {
  const diff = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    if (String(a.get(key)) !== String(b.get(key))) diff.push([key, a.get(key), b.get(key)]);
  }
  return diff;
}
export async function mutate(route, method = 'POST', body, headers) {
  const response = await fetch(route, { method, headers, body: body && JSON.stringify(body) });
  if (!response.ok) throw Error('File changed');
  return response;
}
// Only a successful inverse operation can advance the expected version of a previous edit.
const rebased = new Map();
export function latest(item) {
  // A revision can pass through several independent Undo/Redo operations.
  for (let i = 0; i < rebased.size && rebased.has(item.url); i++) item = rebased.get(item.url);
  return item;
}
export function rebase(previous, next) {
  if (!previous || previous.path !== next.path) return;
  if (rebased.size > 1000) rebased.clear();
  rebased.set(previous.url, next);
}
