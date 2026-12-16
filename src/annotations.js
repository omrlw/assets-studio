// Only interpret an explicit header. The rest of the Markdown is always user text.
export function readNote(text) {
  const header = /^(Status: (Open|Resolved)\r?\n(?:[^\r\n]+\r?\n)*)\r?\n## Note\r?\n/.exec(text);
  const links = [];
  if (!header) return { body: text, links, resolved: false };
  for (const line of header[1].split(/\r?\n/).slice(1, -1)) {
    const match = /^(File|Folder|Target|Text|Region|Viewport|Bounds|Tag|Version): (.+)$/.exec(line);
    if (!match) return { body: text, links: [], resolved: false };
    const [, key, value] = match;
    if (key === 'File' || key === 'Folder') links.push({ file: value, folder: key === 'Folder' });
    else if (links.length) links.at(-1)[key.toLowerCase()] = value;
  }
  return { body: text.slice(header[0].length), links, resolved: header[2] === 'Resolved', header: header[0] };
}

export function writeNote({ body, links, resolved }) {
  const lines = ['Status: ' + (resolved ? 'Resolved' : 'Open')];
  for (const link of links) {
    lines.push((link.folder ? 'Folder: ' : 'File: ') + link.file);
    for (const key of ['Target', 'Text', 'Region', 'Viewport', 'Bounds', 'Tag', 'Version']) {
      const value = link[key.toLowerCase()];
      if (value) lines.push(key + ': ' + value);
    }
  }
  return lines.map(line => line.replace(/[\r\n]/g, ' ')).join('\n') + '\n\n## Note\n' + body;
}

export const parentPath = path => path.substring(0, path.lastIndexOf('/'));

// Resolve the original path once. Moving A to B and B to C must not turn A into C.
export function movedPath(path, moves) {
  for (let from = path; from; from = parentPath(from)) {
    if (moves.has(from)) return moves.get(from) + path.slice(from.length);
  }
  return path;
}

export function changeLinks(text, paths) {
  const { header } = readNote(text);
  if (!header) return text;
  const moves = paths instanceof Map ? paths : new Map(paths);
  return header.replace(/^(File|Folder): (.+)$/gm, (_, key, path) =>
    key + ': ' + movedPath(path, moves)) + text.slice(header.length);
}

export function describe(link) {
  if (link.region) return 'Region: ' + link.region + (link.viewport ? '\nViewport: ' + link.viewport : '');
  return link.target
    ? 'Target: ' + link.target + (link.text && !link.target.startsWith('#') ? ' · «' + link.text + '»' : '')
    : '';
}

export function instructions(notes, detailed = false, reply = 0) {
  const groups = new Map();
  for (const { links, body, path, missing } of notes) {
    const messages = body.split(/\r?\n### Reply\r?\n/);
    const content = (reply === 0 ? messages[0] : reply === 1 ? messages.at(-1) : body).trim() || body.trim();
    for (const link of links.length ? links : [{ file: path }]) {
      if (!groups.has(link.file)) groups.set(link.file, new Set());
      const target = link.region ? describe(link) : [link.target, (detailed || !link.target || link.target.includes(':nth-')) && link.text,
        detailed && link.viewport && 'Viewport: ' + link.viewport, detailed && link.bounds && 'Bounds: ' + link.bounds].filter(Boolean).join(' · ');
      const label = (missing || link.missing ? '[Verify reference] ' : '') +
        (link.version ? 'Local version ' + link.version + ' (use Variant for project access) · ' : '') + target;
      groups.get(link.file).add((label ? label + ' — ' : '') + content);
    }
  }
  return [...groups].map(([name, tasks]) => {
    const lines = [...tasks].map((task, i) => (tasks.size === 1 ? 'Task: ' : i + 1 + '. ') + task);
    return 'In ' + JSON.stringify(name) + '\n' + lines.join('\n');
  }).join('\n\n');
}
