import { describe } from './annotations.js';
import { draftKey } from './context.js';
import { $, button, element } from './workspace.js';

const editor = $('#note-editor');
const markdown = $('#markdown');
// Show a small, inert Markdown preview. Source stays untouched in the editor.
export function renderNote(art, { body, partial }) {
  const paper = element('article');
  paper.title = 'Double-click to edit Markdown';
  art.replaceChildren(paper);
  try {
    const lines = body.slice(0, 8192).split(/\r?\n/, 150);
    for (const line of lines) {
      const heading = /^#{1,6} /.test(line);
      const el = element(heading ? 'h3' : line.startsWith('> ') ? 'blockquote' : 'div');
      const text = line.replace(/^(?:#{1,6}|>) /, '').replace(/^[-*] /, '• ');
      const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
      for (const [i, part] of parts.entries()) {
        if (i % 2 === 0) el.append(part);
        else if (part.startsWith('`')) el.append(element('code', part.slice(1, -1)));
        else el.append(element('strong', part.slice(2, -2)));
      }
      paper.append(el);
    }
    if (lines.length === 150 || partial || body.length > 8192) paper.append('…');
  } catch {
    paper.textContent = 'Could not load note';
  }
}

let draft;
const noteDrafts = new Map();
const noteName = $('#note-name');
const noteFile = $('#note-file');
const noteError = editor.querySelector('[role=alert]');
const saveNoteButton = $('#save-note');
const resolve = $('#resolve'), reply = $('#reply'), cancel = $('#cancel-note');
function busy(value) {
  resolve.disabled = reply.disabled = saveNoteButton.disabled = value;
}
export async function editNote({ asset, to, links, event, library, load, save }) {
  const key = asset?.path || draftKey('note', links, [to]);
  const current = draft = { asset, key, save };
  const saved = noteDrafts.get(key);
  $('#note-heading').textContent = asset ? 'Edit note' : 'New note';
  noteFile.open = !!saved?.name;
  noteName.hidden = !!asset;
  resolve.hidden = reply.hidden = !asset;
  busy(!!asset);
  noteName.value = saved?.name ?? '';
  noteError.hidden = true;
  markdown.disabled = !!asset;
  markdown.value = $('#note-target').textContent = '';
  $('#note-path').textContent = library + (asset ? asset.path : (to ? to + '/' : '') + '*.note.md');
  editor.style.cssText = '';
  // Ignore the opening gesture. The next click outside can dismiss the editor.
  if (event?.type === 'pointerdown' || event?.type === 'pointerup') {
    editor.closedBy = 'closerequest';
    window.addEventListener('pointerdown', () => editor.closedBy = 'any', { once: true, capture: true });
  }
  editor.showModal();
  if (event && (event.clientX || event.clientY)) {
    const room = innerWidth - editor.offsetWidth - 8;
    const x = Math.max(8, event.clientX + 12 <= room ? event.clientX + 12 : event.clientX - editor.offsetWidth - 12);
    const y = Math.max(6, Math.min(innerHeight - editor.offsetHeight - 8, event.clientY + 12));
    Object.assign(editor.style, { margin: '0', left: x + 'px', top: y + 'px' });
  }
  try {
    const note = asset ? await load() : { links, body: '', resolved: false };
    if (draft !== current) return;
    Object.assign(current, note);
    $('#note-target').textContent = note.links.map(l => l.file + ' ' + describe(l)).join(' · ');
    resolve.textContent = note.resolved ? 'Reopen' : 'Resolve';
    current.stale = saved && saved.url !== asset?.url;
    markdown.value = saved && !current.stale ? saved.body : note.body;
    if (current.stale) {
      noteError.hidden = false;
      noteError.textContent = 'File changed. Review the saved text or recover your draft. ';
      const recover = button('Recover draft', () => {
        markdown.value = saved.body;
        current.stale = false;
        noteError.hidden = true;
      });
      recover.type = 'button';
      noteError.append(recover);
    }
    busy(false);
    markdown.disabled = false;
    markdown.focus();
  } catch {
    if (draft !== current) return;
    noteError.textContent = 'Could not load note. Reopen it to try again.';
    noteError.hidden = false;
  }
}
// Revealing a filename or a long target must keep Save within reach.
new ResizeObserver(() => {
  if (!editor.open || !editor.style.top) return;
  const top = Math.max(6, innerHeight - editor.offsetHeight - 8);
  if (editor.offsetTop > top) editor.style.top = top + 'px';
}).observe(editor);
reply.onclick = () => {
  markdown.value += '\n\n### Reply\n';
  markdown.focus();
  markdown.setSelectionRange(markdown.value.length, markdown.value.length);
};
resolve.onclick = () => {
  draft.resolved = !draft.resolved;
  resolve.textContent = draft.resolved ? 'Reopen' : 'Resolve';
};
cancel.onclick = () => editor.close();
editor.onclose = () => {
  if (draft && !markdown.disabled) {
    if (markdown.value !== draft.body || (!draft.asset && noteName.value))
      noteDrafts.set(draft.key,{ body: markdown.value, name: noteName.value, url: draft.asset?.url });
    else if (!draft.stale) noteDrafts.delete(draft.key);
    if (noteDrafts.size > 20) noteDrafts.delete(noteDrafts.keys().next().value);
  }
  draft = null;
};
editor.oncancel = event => {
  if (markdown.readOnly) event.preventDefault();
};
editor.onkeydown = event => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    saveNoteButton.click();
  }
};
editor.querySelector('form').onsubmit = async event => {
  event.preventDefault();
  if (saveNoteButton.disabled || !markdown.value.trim()) return;
  const name = noteName.value.trim().replace(/(?:\.note)?\.md$/i, '') || 'Note';
  busy(true);
  markdown.readOnly = noteName.readOnly = cancel.disabled = true;
  try {
    const { links, resolved, original } = draft;
    await draft.save({ links, resolved, original, body: markdown.value }, name);
    noteDrafts.delete(draft.key);
    draft = null;
    editor.close();
  } catch ({ status }) {
    if (status === 400) noteFile.open = true;
    noteError.textContent = {
      400: 'Enter some text and use a valid filename for the title.',
      409: 'The file or folder changed. Copy your draft before reopening it.',
      413: 'This note is too large to save.'
    }[status] || 'Could not save note. Try again.';
    noteError.hidden = false;
  } finally {
    busy(false);
    markdown.readOnly = noteName.readOnly = cancel.disabled = false;
  }
};
