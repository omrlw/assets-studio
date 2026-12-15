import { readNote, writeNote, describe } from './annotations.js';
import { draftKey } from './context.js';
import { button } from './workspace.js';

const $ = selector => document.querySelector(selector);
const editor = $('#note-editor');
const markdown = $('#markdown');
// Show a small, inert Markdown preview. Source stays untouched in the editor.
export function renderNote(art, { body, partial }) {
  const paper = document.createElement('article');
  paper.title = 'Double-click to edit Markdown';
  art.replaceChildren(paper);
  try {
    const lines = body.slice(0, 8192).split(/\r?\n/, 150);
    for (const line of lines) {
      const heading = /^#{1,6} /.test(line);
      const el = document.createElement(heading ? 'h3' : line.startsWith('> ') ? 'blockquote' : 'div');
      const body = line.replace(/^(?:#{1,6}|>) /, '').replace(/^[-*] /, '• ');
      for (const part of body.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)) {
        const marker =
          part.startsWith('**') && part.endsWith('**') ? 2 : part.startsWith('`') && part.endsWith('`') ? 1 : 0;
        if (!marker || part.length <= marker * 2) el.append(part);
        else {
          const inline = document.createElement(marker === 2 ? 'strong' : 'code');
          inline.textContent = part.slice(marker, -marker);
          el.append(inline);
        }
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
export function editNote({ asset, to, links, event, library, source, committed }) {
  const current = draft = { asset, to, links, committed, resolved:false };
  current.key = asset?.path || draftKey('note', links, [to]);
  const saved = noteDrafts.get(current.key);
  $('#note-heading').textContent = asset ? 'Edit note' : 'New note';
  noteFile.open = !!saved?.name;
  noteName.hidden = !!asset;
  $('#resolve').hidden = $('#reply').hidden = !asset;
  $('#resolve').disabled = $('#reply').disabled = !!asset;
  noteName.value = saved?.name ?? '';
  noteError.hidden = true;
  markdown.disabled = saveNoteButton.disabled = !!asset;
  markdown.value = asset ? '' : saved?.body || '';
  const describeTarget = () => {
    $('#note-target').textContent = current.links.map(l => l.file + ' ' + describe(l)).join(' · ');
    $('#resolve').textContent = current.resolved ? 'Reopen' : 'Resolve';
  };
  $('#note-path').textContent = library + (asset ? asset.path : (to ? to + '/' : '') + '*.note.md');
  editor.style.cssText = '';
  describeTarget();
  editor.showModal();
  if (event && (event.clientX || event.clientY)) {
    const room = innerWidth - editor.offsetWidth - 8;
    const x = Math.max(8, event.clientX + 12 <= room ? event.clientX + 12 : event.clientX - editor.offsetWidth - 12);
    const y = Math.max(6, Math.min(innerHeight - editor.offsetHeight - 8, event.clientY + 12));
    Object.assign(editor.style, { margin: '0', left: x + 'px', top: y + 'px' });
  }
  if (asset) {
    source()
      .then(text => {
        if (draft !== current) return;
        Object.assign(current, readNote(text), { previous: text });
        markdown.value = current.body;
        current.stale = saved && saved.url !== asset.url;
        if (saved) {
          if (saved.url === asset.url) markdown.value = saved.body;
          else {
            noteError.hidden = false;
            noteError.textContent = 'File changed. Review the saved text or recover your draft. ';
            const recover = button('Recover draft', () => { markdown.value = saved.body; current.stale = false; noteError.hidden = true; });
            recover.type = 'button';
            noteError.append(recover);
          }
        }
        describeTarget();
        $('#resolve').disabled = $('#reply').disabled = false;
        markdown.disabled = saveNoteButton.disabled = false;
        markdown.focus();
      })
      .catch(() => {
        if (draft !== current) return;
        noteError.textContent = 'Could not load note. Reopen it to try again.';
        noteError.hidden = false;
      });
  } else markdown.focus();
}
// Revealing a filename or a long target must keep Save within reach.
new ResizeObserver(() => {
  if (!editor.open || !editor.style.top) return;
  const top = Math.max(6, innerHeight - editor.offsetHeight - 8);
  if (editor.offsetTop > top) editor.style.top = top + 'px';
}).observe(editor);
$('#reply').onclick = () => {
  markdown.value += '\n\n### Reply\n';
  markdown.focus();
  markdown.setSelectionRange(markdown.value.length, markdown.value.length);
};
$('#resolve').onclick = () => {
  draft.resolved = !draft.resolved;
  $('#resolve').textContent = draft.resolved ? 'Reopen' : 'Resolve';
};
$('#cancel-note').onclick = () => editor.close();
editor.onclose = () => {
  if (draft && !draft.saved && !markdown.disabled) {
    if (markdown.value !== (draft.body || '') || (!draft.asset && noteName.value))
      noteDrafts.set(draft.key,{ body: markdown.value, name: noteName.value, url: draft.asset?.url });
    else if (!draft.stale) noteDrafts.delete(draft.key);
    if (noteDrafts.size > 20) noteDrafts.delete(noteDrafts.keys().next().value);
  }
  draft = null;
};
editor.oncancel = event => {
  if (draft?.saving) event.preventDefault();
};
editor.onkeydown = event => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    saveNoteButton.click();
  }
};
editor.querySelector('form').onsubmit = async event => {
  event.preventDefault();
  if (saveNoteButton.disabled) return;
  const { asset, to } = draft;
  if (!markdown.value.trim()) return;
  const text = writeNote({ ...draft, body: markdown.value });
  const name = noteName.value.trim().replace(/(?:\.note)?\.md$/i, '') || 'Note';
  const body = asset ? { path: asset.path, url: asset.url, text } : { to, name, text };
  draft.saving = true;
  $('#resolve').disabled = $('#reply').disabled = true;
  markdown.readOnly = noteName.readOnly = saveNoteButton.disabled = $('#cancel-note').disabled = true;
  try {
    const response = await fetch('notes', { method: 'POST', body: JSON.stringify(body) });
    if (response.status === 409) throw new Error('The file or folder changed. Copy your draft before reopening it.');
    if (response.status === 400) {
      noteFile.open = true;
      throw new Error('Enter some text and use a valid filename for the title.');
    }
    if (response.status === 413) throw new Error('This note is too large to save.');
    if (!response.ok) throw new Error('Could not save note');
    const path = await response.json();
    draft.committed(response, path, text, draft);
    draft.saved = true;
    noteDrafts.delete(draft.key);
    editor.close();
  } catch (error) {
    noteError.textContent = error.message;
    noteError.hidden = false;
  } finally {
    if (draft) draft.saving = false;
    $('#resolve').disabled = $('#reply').disabled = false;
    markdown.readOnly = noteName.readOnly = saveNoteButton.disabled = $('#cancel-note').disabled = false;
  }
};
