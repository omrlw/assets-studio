// Only interpret an explicit header. The rest of the Markdown is always user text.
export function readNote(text) {
  const header = /^(Status: (Open|Resolved)\r?\n(?:[^\r\n]+\r?\n)*)\r?\n## Note\r?\n/.exec(text);
  const links = [];
  if (!header) return { body: text, links, resolved: false };
  for (const line of header[1].split(/\r?\n/).slice(1, -1)) {
    const match = /^(File|Folder|Target|Text|Region|Viewport|Bounds): (.+)$/.exec(line);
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
    for (const key of ['Target', 'Text', 'Region', 'Viewport', 'Bounds']) {
      const value = link[key.toLowerCase()];
      if (value) lines.push(key + ': ' + value);
    }
  }
  return lines.map(line => line.replace(/[\r\n]/g, ' ')).join('\n') + '\n\n## Note\n' + body;
}

export function changeLinks(text, paths) {
  const { header } = readNote(text);
  if (!header) return text;
  return (
    header.replace(/^(File|Folder): (.+)$/gm, (line, key, path) => {
      for (const [from, to] of paths) {
        if (path === from || path.startsWith(from + '/')) return key + ': ' + to + path.slice(from.length);
      }
      return line;
    }) + text.slice(header.length)
  );
}

export function describe(link) {
  if (link.region) return 'Region: ' + link.region + (link.viewport ? '\nViewport: ' + link.viewport : '');
  return link.target
    ? 'Target: ' + link.target + (link.text && !link.target.startsWith('#') ? ' · «' + link.text + '»' : '')
    : '';
}

export function instructions(notes) {
  const groups = new Map();
  for (const { links, body, path, missing } of notes) {
    for (const link of links.length ? links : [{ file: path }]) {
      if (!groups.has(link.file)) groups.set(link.file, []);
      const target = describe(link).replace(/^Target: /, '');
      const label = missing ? '[Verify reference] ' + target : target;
      groups.get(link.file).push((label ? label + ' — ' : '') + body.trim());
    }
  }
  return [...groups]
    .map(
      ([name, tasks]) =>
        'In ' +
        JSON.stringify(name) +
        '\n' +
        tasks.map((task, i) => (tasks.length === 1 ? 'Task: ' : i + 1 + '. ') + task).join('\n')
    )
    .join('\n\n');
}
