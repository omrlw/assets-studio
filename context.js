import { composite, download, write as writeClipboard } from './clipboard.js';
import { button, controls, dialog, element, options, copyReference as copy, notify } from './workspace.js';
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
  const groups = Map.groupBy(distinct(links), link => JSON.stringify([link.file, link.version]));
  const sections = [];
  for (const group of groups.values()) {
    const { file, version } = group[0];
    const lines = [heading + ' ' + JSON.stringify(file)];
    if (version) lines.push('Local snapshot ' + version + ' · use Variant for project access');
    let lastViewport;
    for (const link of group) {
      const { target, text, bounds, viewport, region, style } = link;
      if (link.missing) lines.push('[Verify reference]');
      if (target) lines.push('Target: ' + target);
      if (region) lines.push('Region: ' + region);
      if (text && (detailed || !target || ambiguous(link))) lines.push('Text: ' + JSON.stringify(text.trim().replace(/\s+/g,' ').slice(0, 80)));
      if (viewport && (detailed || region) && lastViewport !== viewport) {
        lines.push('Viewport: ' + viewport);
        lastViewport = viewport;
      }
      if (detailed && bounds && !region) lines.push('Bounds: ' + bounds);
      if (style) lines.push(style.startsWith('Use its ') ? style : 'Style:\n' + style);
    }
    sections.push(lines.join('\n'));
  }
  return sections.join('\n\n');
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
function bindDraft(box, text, key, generate) {
  let base;
  function save() {
    drafts.delete(key);
    if (text.value !== base) drafts.set(key, { base, text: text.value });
    if (drafts.size > 12) drafts.delete(drafts.keys().next().value);
  }
  function refresh(reset, nextKey = key) {
    const change = nextKey !== key;
    if (change) save();
    key = nextKey;
    const previous = change || base === undefined ? drafts.get(key) : { base, text: text.value };
    base = generate();
    const value = reset || !previous ? base : reconcile(previous.base, previous.text, base);
    if (text.value !== value) text.value = value;
  }
  refresh();
  box.addEventListener('close', save);
  return refresh;
}

function editor(box, key, generate, links, selectedText) {
  const text = element('textarea');
  text.ariaLabel = 'Edit prompt';
  const stats = element('small');
  const warnings = element('small', '', 'caution');
  const value = () => selectedText?.() ? text.value.slice(text.selectionStart, text.selectionEnd) : text.value;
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
  text.onselect = () => { if (selectedText?.()) count(); };
  const reset = button('Reset', () => { refresh(true); count(); });
  box.append(text, warnings, controls(stats, reset, send));
  describe();
  function update(nextKey) {
    refresh(false, nextKey);
    describe();
  }
  box.onchange = () => update();
  return update;
}

function checkbox(container, name) {
  const label = element('label');
  const input = element('input');
  input.type = 'checkbox';
  label.append(input, name);
  container.append(label);
  return input;
}
const linkLabel = link => [link.file, link.target || link.region].filter(Boolean).join(' · ');

function additional(box, links, saved) {
  const current = new Set(links.map(identity));
  const extra = distinct(saved).filter(l => !current.has(identity(l)));
  if (!extra.length) return () => [];
  const list = element('details');
  list.append(element('summary', 'Additional references · ' + extra.length));
  const checks = extra.map(link => checkbox(list, linkLabel(link)));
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

export function previewPrompt(chosen, notes, saved) {
  const links = [...chosen, ...noteLinks(notes)];
  const box = dialog('Edit prompt');
  const mode = options('Context', ['Compact','Detailed']);
  const conversation = options('Comments', ['Main instruction','Latest reply','Full conversation','Selected text']);
  box.append(notes.length ? controls(mode, conversation) : controls(mode));
  const extra = additional(box, links, saved);
  const generate = () => {
    const detailed = mode.selectedIndex === 1;
    const prompt = promptText(chosen, notes, detailed, Math.min(2, conversation.selectedIndex));
    return [contextText(extra(), detailed, 'Reference:'), prompt].filter(Boolean).join('\n\n');
  };
  editor(box, draftKey('edit', links, notes.map(n => n.path)), generate,
    () => [...links,...extra()], () => conversation.selectedIndex === 3);
}

export function variationPrompt(links, saved, paths, destination) {
  const box = dialog('Create variation');
  const folder = options('Save in', paths);
  folder.value = paths.includes(destination) ? destination : paths[0];
  const count = element('input');
  Object.assign(count, { type: 'number', min: 1, value: '1', ariaLabel: 'Variations' });
  box.append(controls('Variants', count, 'Save in', folder));
  const extra = additional(box, links, saved);
  function generate() {
    const n = Math.max(1, Math.floor(count.valueAsNumber || 1));
    const request = n === 1 ? 'Create an independent variation' : 'Create ' + n + ' independent variations';
    return [contextText(links, false, 'Reference:'), contextText(extra(), false, 'Additional reference:'),
      request + ' in ' + JSON.stringify(folder.value) + '. Preserve the originals.', 'Task: '].filter(Boolean).join('\n\n');
  }
  editor(box, draftKey('variation', links), generate, () => [...links, ...extra()]);
  count.oninput = box.onchange;
}

export function referenceBuilder(links, selection = []) {
  const box = dialog('Copy as reference');
  const rows = box.getElementsByTagName('fieldset');
  const targets = () => Array.from(rows, row => row.link);
  function generate() {
    const chosen = Array.from(rows, row => {
      const parts = Array.from(row.querySelectorAll(':checked'), input => input.value);
      const use = 'Use its ' + (parts.join(', ') || 'general style') + '.';
      return { ...row.link, style: [row.link.style, use].filter(Boolean).join('\n') };
    });
    return contextText(chosen, false, 'Reference:') + '\n\nTask: ';
  }
  for (const link of distinct(links)) {
    const row = element('fieldset');
    row.link = link;
    row.append(element('legend', linkLabel(link)));
    for (const name of ['Layout','Colors','Typography','Spacing','Animation','Interaction','Component',
      'Illustration','General style','Responsive behavior']) checkbox(row, name).value = name.toLowerCase();
    row.append(button('Remove', () => {
      if (rows.length === 1) return box.close();
      row.remove();
      update(key());
    }));
    box.append(row);
  }
  const key = () => draftKey('reference', targets(), selection);
  const update = editor(box, key(), generate, targets);
}

export function designProperties(values, link, add) {
  const box = dialog('Design properties');
  const css = [], vars = [], source = [];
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
    const row = element('button', null, 'property');
    row.value = value;
    row.title = 'Copy ' + key;
    row.append(element('span', key), element('code', value));
    if (CSS.supports('color', value)) row.style.setProperty('--swatch', value);
    const check = element('input');
    check.type = 'checkbox';
    check.ariaLabel = 'Include ' + key;
    check.value = line;
    const item = element('div', null, 'property-line');
    item.append(check,row);
    box.append(item);
  }
  box.onclick = ({ target }) => {
    const property = target.closest('.property');
    if (property) copy(property.value, 'Value copied');
  };
  function style(fallback = css) {
    const chosen = Array.from(box.querySelectorAll(':checked'), input => input.value);
    return (chosen.length ? chosen : fallback).join('\n');
  }
  const relevant = css.filter(line => /^(background-color|color|font-size|font-weight|border-radius|fill|stroke):/.test(line));
  const styled = () => ({ ...link, style: style(relevant) });
  const footer = controls(button('Copy CSS', () => copy(style(), 'CSS copied')),
    button('Variables', () => copy(vars.join('\n'), 'Variables copied')),
    button('Relevant CSS', () => copy(source.length ? source.join('\n') : style(), 'Styles copied')),
    button('Use as reference', () => referenceBuilder([styled()], ['properties'])),
    button('Add to references', () => add([styled()])),
    button('Style to AI', () => copy(contextText([styled()], false, 'Reference:') + '\n\nTask: ', 'Style copied'), true));
  footer.children[1].hidden = !vars.length;
  box.append(footer);
}

export function visualDialog(tiles, rects, links) {
  const box = dialog('Copy visual reference');
  const status = element('small', 'Preparing PNG…');
  const text = element('textarea');
  text.ariaLabel = 'Visual reference context';
  bindDraft(box, text, draftKey('visual', links), () => contextText(links, true, 'Reference:') + '\n\nTask: ');
  text.className = 'visual-context';
  const image = element('img');
  image.alt = 'Visual reference';
  image.hidden = true;
  let url, blob;
  const controller = new AbortController();
  const originals = tiles.map(t => t.asset);
  const current = () => tiles.every((t,i) => t.isConnected && t.asset === originals[i]);
  const write = async combined => {
    if (!current()) { status.textContent = 'Design changed. Reopen this reference.'; return; }
    try {
      await writeClipboard(combined ? text.value : undefined, blob);
      box.close();
      notify('Visual reference copied');
    } catch { status.textContent = 'Clipboard unavailable. Save PNG or copy text separately.'; }
  };
  const both = button('Image + text', () => write(true), true);
  const png = button('Image only', () => write(false));
  const save = button('Save PNG', () => download(blob, 'Reference.png'));
  both.disabled = png.disabled = save.disabled = true;
  const textOnly = button('Text only', async () => {
    if (!current()) return status.textContent = 'Design changed. Reopen this reference.';
    if (await copy(text.value, 'Context copied')) status.textContent = 'Context copied';
  });
  box.append(image, status, text, controls(both, png, textOnly, save));
  box.addEventListener('close', () => {
    controller.abort();
    if (url) URL.revokeObjectURL(url);
  });
  composite(tiles,rects,controller.signal).then(result => {
    if (!box.open) return;
    if (!result || !current()) throw Error();
    blob = result;
    image.src = url = URL.createObjectURL(blob);
    image.hidden = false;
    status.textContent = 'Some apps paste only one format. Use the separate buttons if needed.';
    both.disabled = png.disabled = save.disabled = false;
  }).catch(() => { status.textContent = 'Capture unavailable. Try Focus or a smaller region.'; });
}
