import { button, dialog, element, options } from './workspace.js';
import { instructions } from './annotations.js';

export const exampleBrief = 'Design a Lima weather card with a day/night toggle.';
export const designInstructions = folder =>
  'Save one standalone HTML or SVG per variant in ' + JSON.stringify(folder) + '. Return paths only.';
export const examplePrompt = (folder, brief = exampleBrief) => brief + '\n' + designInstructions(folder);

// A selector identifies an element independently of its position or current text.
const target = l => [l.file, l.version, l.target, l.region, l.region && l.viewport];
const identity = link => JSON.stringify(target(link));
export const draftKey = (intent, links, scope = []) => JSON.stringify([intent, links.map(target), scope]);
export function distinct(links) {
  const unique = new Map();
  for (const link of links) {
    const key = identity(link);
    unique.set(key, { ...unique.get(key), ...link });
  }
  return [...unique.values()];
}
const ambiguous = link => link.target?.includes(':nth-');
export function contextText(links, detailed = false, heading = 'In') {
  const groups = new Map();
  for (const link of distinct(links)) {
    const { file, version, target, text, bounds, viewport, region, style } = link;
    const key = JSON.stringify([file, version]);
    if (!groups.has(key)) {
      const lines = [heading + ' ' + JSON.stringify(file)];
      if (version) lines.push('Local snapshot ' + version + ' · use Variant for project access');
      groups.set(key, { lines });
    }
    const group = groups.get(key);
    const { lines } = group;
    if (link.missing) lines.push('[Verify reference]');
    if (target) lines.push('Target: ' + target);
    if (region) lines.push('Region: ' + region);
    if (text && (detailed || !target || ambiguous(link))) lines.push('Text: ' + JSON.stringify(text.trim().replace(/\s+/g,' ').slice(0, 80)));
    if (viewport && (detailed || region) && group.viewport !== viewport) {
      lines.push('Viewport: ' + viewport);
      group.viewport = viewport;
    }
    if (detailed && bounds && !region) lines.push('Bounds: ' + bounds);
    if (style) lines.push(style.startsWith('Use its ') ? style : 'Style:\n' + style);
  }
  return [...groups.values()].map(({ lines }) => lines.join('\n')).join('\n\n');
}

// Update generated lines only. Free edits, including a fully rewritten prompt, win conflicts.
export function reconcile(previous, edited, next) {
  if (previous === edited) return next;
  if (previous === next || !edited) return edited;
  const task = '\n\nTask: ';
  if (previous.endsWith(task) && next.endsWith(task)) {
    // Keep the entire task verbatim, even when it quotes a generated line.
    const header = previous.slice(0, -task.length);
    const boundary = edited.startsWith(header + '\n\n') ? header.length : edited.indexOf(task.trimEnd());
    if (boundary < 0) return edited;
    return reconcile(header, edited.slice(0, boundary), next.slice(0, -task.length)) + edited.slice(boundary);
  }
  if (previous.length + next.length > 64000) return edited;
  const before = previous.split('\n'), after = next.split('\n'), lines = edited.split('\n');
  let cursor = 0, old = 0;
  for (const line of after) {
    const index = before.indexOf(line, old);
    if (index < 0) {
      if (cursor > 0 && !lines.includes(line, cursor)) lines.splice(cursor++, 0, line);
      continue;
    }
    for (; old < index; old++) if (lines[cursor] === before[old]) lines.splice(cursor, 1);
    const match = lines.indexOf(line, cursor);
    if (match >= 0) cursor = match + 1;
    else if (cursor && lines.length - cursor === before.length - old) cursor++;
    old++;
  }
  for (; old < before.length; old++) if (lines[cursor] === before[old] && cursor) lines.splice(cursor, 1);
  return lines.join('\n');
}

const drafts = new Map();
export function bindDraft(box, text, key, generate) {
  let base;
  function save() {
    drafts.delete(key);
    if (text.value !== base) drafts.set(key, { base, text: text.value });
    if (drafts.size > 12) drafts.delete(drafts.keys().next().value);
  }
  function restore() {
    const previous = drafts.get(key);
    base = generate();
    text.value = previous ? reconcile(previous.base, previous.text, base) : base;
  }
  restore();
  box.addEventListener('close', save);
  return (reset, nextKey = key) => {
    if (nextKey !== key) {
      save();
      key = nextKey;
      return restore();
    }
    const next = generate();
    const value = reset ? next : reconcile(base, text.value, next);
    if (text.value !== value) text.value = value;
    base = next;
  };
}

function editor(box, key, generate, copy, links, selectedText = () => false) {
  const text = element('textarea');
  text.ariaLabel = 'Edit prompt';
  const stats = element('small');
  const warnings = element('small', '', 'caution');
  const footer = element('div', null, 'row');
  const value = () => selectedText() ? text.value.slice(text.selectionStart, text.selectionEnd) : text.value;
  const refresh = bindDraft(box, text, key, generate);
  const send = button('Copy', async () => {
    const content = value();
    if (content.trim() && await copy(content, 'Prompt copied') && value() === content) box.close();
  }, true);
  let summary;
  function count() {
    const content = value();
    stats.textContent = !content ? 'Select text to copy' : summary + ' · ~' + Math.ceil(content.length / 4) + ' tokens';
    send.disabled = !content.trim();
  }
  function describe() {
    const targets = distinct(links());
    const files = new Set(targets.map(l => l.file)).size;
    summary = files + (files === 1 ? ' file' : ' files') +
      (targets.length > files ? ' · ' + targets.length + ' targets' : '');
    warnings.textContent = [targets.some(ambiguous) && 'Check positional selectors.',
      targets.some(l => l.missing) && 'A reference changed or is missing.',
      targets.some(l => l.version) && 'Local version. Use Variant to make a project file.'].filter(Boolean).join(' ');
    warnings.hidden = !warnings.textContent;
    count();
  }
  text.oninput = count;
  text.onchange = event => event.stopPropagation();
  text.onselect = () => { if (selectedText()) count(); };
  footer.append(stats, button('Reset', () => { refresh(true); count(); }), send);
  box.append(text, warnings, footer);
  describe();
  return nextKey => { refresh(false, nextKey); describe(); };
}

function additional(box, links, saved) {
  const current = new Set(links.map(identity));
  const extra = distinct(saved).filter(l => !current.has(identity(l)));
  if (!extra.length) return () => [];
  const list = element('details');
  list.append(element('summary', 'Additional references · ' + extra.length));
  const checks = extra.map(link => {
    const label = element('label');
    const check = element('input');
    check.type = 'checkbox';
    label.append(check, [link.file,link.target || link.region].filter(Boolean).join(' · '));
    list.append(label);
    return check;
  });
  box.append(list);
  return () => extra.filter((_,i) => checks[i].checked);
}

export function noteLinks(notes) {
  return notes.flatMap(note => note.links.length ? note.links : [{ file: note.path }]);
}

export function promptText(links, notes, detailed = false, reply = 0) {
  if (notes.length && links.length) {
    const covered = new Set(noteLinks(notes).filter(link => !link.missing).map(identity));
    links = links.filter(link => !covered.has(identity(link)));
  }
  const context = contextText(links, detailed);
  return [context && context + '\n\nTask: ', instructions(notes, detailed, reply)].filter(Boolean).join('\n\n');
}

export function previewPrompt(chosen, notes, saved, copy) {
  const links = [...chosen, ...noteLinks(notes)];
  const box = dialog('Edit prompt');
  const controls = element('div', null, 'row');
  const mode = options('Context', ['Compact','Detailed']);
  const conversation = options('Comments', ['Main instruction','Latest reply','Full conversation','Selected text']);
  controls.append(mode);
  if (notes.length) controls.append(conversation);
  box.append(controls);
  const extra = additional(box, links, saved);
  const generate = () => {
    const detailed = mode.selectedIndex === 1;
    const prompt = promptText(chosen, notes, detailed, Math.min(2, conversation.selectedIndex));
    return [contextText(extra(), detailed, 'Reference:'), prompt].filter(Boolean).join('\n\n');
  };
  const update = editor(box, draftKey('edit', links, notes.map(n => n.path)), generate, copy,
    () => [...links,...extra()], () => conversation.selectedIndex === 3);
  box.onchange = () => update();
}

export function variationPrompt(links, saved, paths, destination, copy) {
  const box = dialog('Create variation');
  const row = element('div', null, 'row');
  const folder = options('Save in', paths);
  folder.value = paths.includes(destination) ? destination : paths[0];
  const count = element('input');
  Object.assign(count, { type: 'number', min: 1, value: '1', ariaLabel: 'Variations' });
  row.append('Variants', count, 'Save in', folder);
  box.append(row);
  const extra = additional(box, links, saved);
  function generate() {
    const n = Math.max(1, Math.floor(count.valueAsNumber || 1));
    const request = n === 1 ? 'Create an independent variation' : 'Create ' + n + ' independent variations';
    return [contextText(links, false, 'Reference:'), contextText(extra(), false, 'Additional reference:'),
      request + ' in ' + JSON.stringify(folder.value) + '. Preserve the originals.', 'Task: '].filter(Boolean).join('\n\n');
  }
  const update = editor(box, draftKey('variation', links), generate, copy, () => [...links,...extra()]);
  box.onchange = count.oninput = () => update();
}

export function referenceBuilder(links, copy, selection = []) {
  const box = dialog('Copy as reference');
  const rows = distinct(links).map(link => {
    const row = element('fieldset');
    row.append(element('legend', [link.file, link.target || link.region].filter(Boolean).join(' · ')));
    const checks = ['Layout','Colors','Typography','Spacing','Animation','Interaction','Component',
      'Illustration','General style','Responsive behavior'].map(name => {
      const label = element('label');
      const input = element('input');
      input.type = 'checkbox';
      input.value = name.toLowerCase();
      label.append(input, name);
      row.append(label);
      return input;
    });
    const remove = button('Remove', () => {
      if (active().length === 1) return box.close();
      row.remove();
      update(key());
    });
    row.append(remove);
    box.append(row);
    return { link, row, checks };
  });
  const active = () => rows.filter(r => r.row.parentElement === box);
  function generate() {
    const targets = active().map(({ link, checks }) => {
      const parts = checks.filter(c => c.checked).map(c => c.value);
      return { ...link, style: [link.style, 'Use its ' + (parts.join(', ') || 'general style') + '.'].filter(Boolean).join('\n') };
    });
    return contextText(targets, false, 'Reference:') + '\n\nTask: ';
  }
  const targets = () => active().map(r => r.link);
  const key = () => draftKey('reference', targets(), selection);
  const update = editor(box, key(), generate, copy, targets);
  box.onchange = () => update();
}

export function designProperties(values, link, copy, add) {
  const box = dialog('Design properties');
  const css = [], vars = [], source = [], selected = new Set();
  box.append(element('small', link.file + ' · ' + link.target),
    element('small', 'Click a value to copy it. Check properties to choose which styles go to your chat.'));
  for (const [raw,value] of values) {
    const declared = raw.startsWith('∗');
    const key = declared ? raw.slice(1) : raw;
    if (declared && !source.length) box.append(element('h3', 'Matching declarations'));
    const variable = key.startsWith('--');
    if (!declared && variable && !vars.length) box.append(element('h3', 'CSS variables'));
    const line = key + ': ' + value + ';';
    (declared ? source : variable ? vars : css).push(line);
    const row = button('', () => copy(value, 'Value copied'));
    row.className = 'property';
    row.title = 'Copy ' + key;
    row.append(element('span', key), element('code', value));
    if (CSS.supports('color', value)) row.style.setProperty('--swatch', value);
    const check = element('input');
    check.type = 'checkbox';
    check.ariaLabel = 'Include ' + key;
    check.onchange = () => check.checked ? selected.add(line) : selected.delete(line);
    const item = element('div', null, 'property-line');
    item.append(check,row);
    box.append(item);
  }
  const style = () => (selected.size ? [...selected] : css).join('\n');
  const styled = () => ({
    ...link,
    style: selected.size ? style() : css.filter(line => /^(background-color|color|font-size|font-weight|border-radius|fill|stroke):/.test(line)).join('\n')
  });
  const footer = element('div', null, 'row');
  footer.append(button('Copy CSS', () => copy(style(), 'CSS copied')),
    button('Variables', () => copy(vars.join('\n'), 'Variables copied')),
    button('Relevant CSS', () => copy(source.length ? source.join('\n') : style(), 'Styles copied')),
    button('Use as reference', () => referenceBuilder([styled()], copy, ['properties'])),
    button('Add to references', () => add([styled()])),
    button('Style to AI', () => copy(contextText([styled()], false, 'Reference:') + '\n\nTask: ', 'Style copied'), true));
  footer.children[1].hidden = !vars.length;
  box.append(footer);
}
