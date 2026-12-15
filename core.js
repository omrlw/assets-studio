import { versionStore, historyHandler } from './versions.js';
import { changeLinks } from './annotations.js';
import fs from 'node:fs';
import {
  copyFile,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rm,
  rmdir,
  unlink,
  writeFile
} from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { basename, dirname, extname, join, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';

const host = '127.0.0.1';
const script = name => fs.readFileSync(join(import.meta.dirname, name), 'utf8');
const previewEvents = '<script>\n' + script('preview.js') + '</script>';
const diagnostics = '<script>' + script('diagnostics.js').replace(/^\s*\/\/.*$/gm, '').replace(/[\r\n]+/g, ' ') + '</script>';
let inspector;

// One index and watcher per active project. No installation or process management here.
export async function startCanvas({ directory, prefix, port = 59521, historyRoot }) {
  directory = await realpath(directory);
  const project = createHash('sha256').update(directory).digest('hex').slice(0, 16);
  const base = '/open-canvas/' + project + '/';
  const versions = versionStore(project, historyRoot);
  const fileBase = base + 'files/';
  const trash = join(directory, '.trash');
  const mime = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    html: 'text/html',
    md: 'text/markdown',
    js: 'text/javascript',
    css: 'text/css'
  };
  const pages = new Map([[base, 'index.html']]);
  for (const name of [
    'studio.css', 'welcome.svg', 'studio.js', 'workspace.js', 'rendering.js', 'geometry.js', 'comparison.js',
    'context.js', 'notes.js', 'annotations.js', 'portability.js', 'clipboard.js', 'history.js',
    'inspect.js', 'extract.js', 'svg-export.js', 'zip.js'
  ]) pages.set(base + name, name);
  const listeners = new Set();
  const files = new Map();
  const folderNames = new Set();
  const deletedFolders = new Set();
  let trashRevision = '';
  // A unique directory separates a deleted tree from individually trashed files.
  const deletedTree = /^\.trash\/((?:[^/]+\/)*?)\.folder-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\/([^/]+)/;
  const originalFolder = path => path.replace(deletedTree, '$1$2');

  // On Windows, Node 22 can report dev=0 for lstat but a volume ID for fstat.
  const device = stat => (process.platform === 'win32' ? 0n : stat.dev);

  function version(stat) {
    return '?v=' + [device(stat), stat.ino, stat.mtimeNs, stat.ctimeNs, stat.size].join('-');
  }

  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);
  class VersionConflict extends Error {}

  // Check both the path (including parent directories) and the opened file.
  async function readVersion({ path, url }, read) {
    const source = join(directory, path);
    if ((await realpath(source)) !== source) return;
    const file = await open(source, flags);
    try {
      const stat = await file.stat({ bigint: true });
      if (!stat.isFile() || !url.endsWith(version(stat))) {
        throw new VersionConflict(`File changed while opening ${path}`);
      }
      return read ? await read(file) : stat;
    } finally {
      await file.close();
    }
  }

  const inTrash = file => file.path.startsWith('.trash/');

  // Create a new path exclusively, even on volumes without hard links.
  async function placeFile(source, output) {
    try {
      await link(source, output);
    } catch (error) {
      if (!['ENOSYS', 'ENOTSUP', 'EPERM', 'EXDEV'].includes(error.code)) throw error;
      await copyFile(source, output, fs.constants.COPYFILE_EXCL);
    }
  }

  async function checkedParent(prefix, create) {
    let parent = directory;
    for (const part of prefix.split('/').filter(Boolean)) {
      if (part === '.' || part === '..') throw new VersionConflict();
      parent = join(parent, part);
      if (create) await mkdir(parent, { recursive: true });
      if ((await realpath(parent)) !== parent) throw new VersionConflict();
    }
    return parent;
  }

  const extensionOf = name => (/\.note\.md$/i.test(name) ? name.slice(-8) : extname(name));

  async function placeUnique(source, name, destination, createParents = false) {
    const prefix = destination.slice(0, -name.length);
    const parent = await checkedParent(prefix, createParents);
    const extension = extensionOf(name);
    const stem = basename(name, extension);
    for (let i = 1; ; i++) {
      const target = i === 1 ? name : stem + ' (' + i + ')' + extension;
      try {
        await placeFile(source, join(parent, target));
        schedule('rename', prefix + target);
        return prefix + target;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
  }

  async function moveAsset(file, { permanent, folder, exact } = {}) {
    const before = await readVersion(file);
    if (!before) throw new VersionConflict();
    const source = join(directory, file.path);
    let placed;
    if (!permanent) {
      // Mirror the source path in Trash so restoring survives restarts.
      const destination =
        folder !== undefined
          ? (folder ? folder + '/' : '') + file.name
          : inTrash(file)
            ? file.path.slice('.trash/'.length)
            : '.trash/' + file.path;
      if (inTrash(file) && /^\.trash\//i.test(destination)) throw new VersionConflict();
      if (exact) {
        await checkedParent(folder, false);
        await placeFile(source, join(directory, destination));
        placed = destination;
        schedule('rename', destination);
      } else placed = await placeUnique(source, file.name, destination, folder === undefined);
      // A hard link changes ctime. Never unlink a replacement or a racing save.
      const target = join(directory, placed);
      if ((await realpath(target)) !== target || !(await lstat(target)).isFile()) throw new VersionConflict();
      const after = await lstat(source, { bigint: true });
      if (
        before.ino !== after.ino ||
        device(before) !== device(after) ||
        before.size !== after.size ||
        before.mtimeNs !== after.mtimeNs ||
        (await realpath(source)) !== source
      )
        throw new VersionConflict();
    }
    await unlink(source);
    schedule('rename', file.path);
    if (inTrash(file)) await cleanTrashParents(source);
    return placed;
  }

  async function cleanTrashParents(source) {
    for (let parent = dirname(source); parent.startsWith(trash + sep); parent = dirname(parent)) {
      try {
        await rmdir(parent);
      } catch {
        break;
      }
    }
  }

  async function checkedFolder(path, deleted = false) {
    if (!(deleted ? deletedFolders : folderNames).has(path)) throw new VersionConflict();
    const source = join(directory, path);
    if ((await realpath(source)) !== source || !(await lstat(source)).isDirectory()) throw new VersionConflict();
    return source;
  }

  async function existingEntry(target) {
    try {
      return await lstat(target);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  async function moveFolder(req, res) {
    const restore = req.method === 'POST';
    const from = new URL(req.url, 'http://' + req.headers.host).searchParams.get('path');
    const source = await checkedFolder(from, restore);
    const original = restore ? originalFolder(from) : from;
    if (!original || /^\.trash(\/|$)/i.test(original)) throw new VersionConflict();
    const prefix = original.slice(0, original.lastIndexOf('/') + 1);
    const name = original.slice(prefix.length);
    let next;
    if (restore) {
      await checkedParent(prefix, true);
      next = original;
      for (let i = 2; await existingEntry(join(directory, next)); i++) next = original + ' (' + i + ')';
    } else {
      const parent = await checkedParent('.trash/' + prefix, true);
      const id = '.folder-' + randomUUID();
      await mkdir(join(parent, id));
      next = '.trash/' + prefix + id + '/' + name;
    }
    const target = join(directory, next);
    try {
      await rename(source, target);
    } catch (error) {
      if (!restore) await cleanTrashParents(target);
      throw error;
    }
    if (restore) await cleanTrashParents(source);
    await followHistory(res, [[from,next]]);
    schedule('rename', from);
    schedule('rename', next);
    res.end(JSON.stringify(restore ? next : original));
  }

  async function readJSON(req, res, limit = 4 * 1024 * 1024) {
    let body = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      body += chunk;
      if (body.length > limit) {
        res.writeHead(413).end();
        return;
      }
    }
    try {
      return JSON.parse(body);
    } catch {
      res.writeHead(400).end();
    }
  }

  // Publish complete files only. Copies must never share an inode with the original.
  async function writeAsset(to, name, content, original, copySource) {
    const parent = to ? (original ? await checkedParent(to, false) : await checkedFolder(to)) : directory;
    const temp = join(parent, '.' + randomUUID() + '.tmp');
    try {
      await writeFile(temp, content, { flag: 'wx', flush: !!original });
      if (copySource && !(await readVersion(copySource))) throw new VersionConflict();
      if (original) {
        if (!(await readVersion(original))) throw new VersionConflict();
        await rename(temp, join(directory, original.path));
        schedule('change', original.path);
        return original.path;
      }
      return await placeUnique(temp, name, (to ? to + '/' : '') + name);
    } finally {
      await unlink(temp).catch(() => {});
    }
  }

  // Receipts identify the exact revisions created by this request, even before SSE catches up.
  async function receipt(res, paths, inline = false) {
    const items = [];
    if (!inline && paths.length > 128) return;
    for (const path of paths) {
      const stat = await lstat(join(directory, path), { bigint: true });
      items.push(fileBase + path.split('/').map(encodeURIComponent).join('/') + version(stat));
    }
    if (inline) return paths.map((path, i) => ({ path, url: items[i] }));
    res.setHeader('X-Revisions', items.map(url => url.slice(url.lastIndexOf('?'))).join(','));
  }

  async function importFile(req, res) {
    const item = await readJSON(req, res, 32 * 1024 * 1024);
    if (res.writableEnded) return;
    if (
      typeof item?.name !== 'string' ||
      invalidName(item.name) ||
      !isDesign(item.name) ||
      typeof item.to !== 'string' ||
      typeof item.data !== 'string' ||
      !item.data.trim()
    )
      return res.writeHead(400).end();
    const ext = extname(item.name).toLowerCase().slice(1);
    let content = item.data;
    if (mime[ext]?.startsWith('image/') && ext !== 'svg') {
      content = Buffer.from(content, 'base64');
      const valid =
        ext === 'png'
          ? content.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
          : ext === 'webp'
            ? content.toString('ascii', 0, 4) === 'RIFF' && content.toString('ascii', 8, 12) === 'WEBP'
            : content.subarray(0, 3).toString('hex') === 'ffd8ff';
      if (!valid || content.length < 16) return res.writeHead(400).end();
    } else if (
      content.includes('\0') ||
      (ext === 'svg' && !/<svg[\s>]/i.test(content)) ||
      (ext === 'html' && !/<[a-z][^>]*>/i.test(content))
    )
      return res.writeHead(400).end();
    const path = await writeAsset(item.to, item.name, content);
    await receipt(res, [path]);
    res.end(JSON.stringify(path));
  }

  async function followHistory(res, moves) {
    await versions.move(moves).catch(() => res.setHeader('X-History-Conflict', '1'));
  }
  // Only update structured note headers. A concurrent edit always wins.
  async function relink(res, moves) {
    moves = moves.filter(([from, to]) => from !== to);
    if (!moves.length) return;
    const notes = [...files.values()].filter(file => file.format === 'md' && !inTrash(file));
    await followHistory(res, moves);
    const paths = moves.map(([from, to]) => [prefix + from, prefix + to]);
    let conflicts = 0;
    const rewritten = [];
    for (const original of notes) {
      if (!original.partial && !paths.some(([from]) => original.excerpt.includes(from))) continue;
      let file = original;
      try {
        const moved = moves.find(([from]) => file.path === from || file.path.startsWith(from + '/'));
        if (moved) {
          const path = moved[1] + file.path.slice(moved[0].length);
          const stat = await lstat(join(directory, path), { bigint: true });
          const previous = original.url.split('?v=')[1].split('-');
          if (!stat.isFile() || String(stat.ino) !== previous[1] || String(stat.mtimeNs) !== previous[2])
            throw new VersionConflict();
          file = { path, name: basename(path), url: version(stat) };
        }
        const text = !original.partial ? original.excerpt : await readVersion(file, async handle => {
          if ((await handle.stat()).size > 4 * 1024 * 1024) throw new VersionConflict();
          return handle.readFile('utf8');
        });
        if (!text) continue;
        const updated = changeLinks(text, paths);
        if (updated === text) continue;
        await writeAsset(file.path.substring(0, file.path.lastIndexOf('/')), file.name, updated, file);
        const stat = await lstat(join(directory,file.path), { bigint:true });
        const revision = await inspect(file.path, stat, false);
        if (revision?.url) rewritten.push(revision);
      } catch {
        conflicts++;
      }
    }
    if (rewritten.length) publish(rewritten, new Map());
    if (conflicts) res.setHeader('X-Note-Conflicts', conflicts);
  }

  async function saveNote(req, res) {
    const note = await readJSON(req, res);
    if (res.writableEnded) return;
    if (typeof note?.text !== 'string' || !note.text.trim()) return res.writeHead(400).end();
    let path;
    if (note.path !== undefined) {
      const file = files.get(note.path);
      if (file?.format !== 'md' || inTrash(file) || file.url !== note.url) {
        throw new VersionConflict();
      }
      const to = file.path.substring(0, file.path.lastIndexOf('/'));
      path = await writeAsset(to, file.name, note.text, file);
    } else {
      if (
        typeof note.to !== 'string' ||
        typeof note.name !== 'string' ||
        invalidName(note.name) ||
        invalidName(note.name + '.note.md')
      )
        return res.writeHead(400).end();
      path = await writeAsset(note.to, note.name + '.note.md', note.text);
    }
    await receipt(res, [path]);
    res.end(JSON.stringify(path));
  }

  async function transferFiles(req, res, duplicate) {
    const batch = await readJSON(req, res);
    if (res.writableEnded) return;
    if (!Array.isArray(batch?.items) || typeof batch.to !== 'string') return res.writeHead(400).end();
    const { to, items } = batch;
    // In All assets, duplicate each item in its own folder.
    if (to && !(duplicate && to === '/') && !folderNames.has(to)) throw new VersionConflict();
    const moving = new Set();
    // Reject a stale selection before moving the first file. Recheck on each move.
    for (const item of items) {
      const file = files.get(item?.path);
      if (!file || inTrash(file) || file.url !== item.url || moving.has(file) || !(await readVersion(file)))
        throw new VersionConflict();
      moving.add(file);
    }
    const moved = [];
    try {
      for (const file of moving) {
        const current = file.path.substring(0, file.path.lastIndexOf('/'));
        if (duplicate) {
          const path = await readVersion(file, handle =>
            writeAsset(to === '/' ? current : to, file.name, handle.createReadStream({ autoClose: false }), null, file)
          );
          if (!path) throw new VersionConflict();
          moved.push(path);
        } else moved.push(current === to ? file.path : await moveAsset(file, { folder: to }));
      }
    } catch (error) {
      if (!moved.length) throw error;
      // A later filesystem error must not hide earlier successful moves.
      if (!duplicate) await relink(res, moved.map((path,i) => [items[i].path,path]));
      const partial = batch.revisions ? await receipt(res, moved, true) : moved;
      return res.writeHead(409).end(JSON.stringify(partial));
    }
    if (!duplicate)
      await relink(
        res,
        items.map((item, i) => [item.path, moved[i]])
      );
    if (batch.revisions) return res.end(JSON.stringify(await receipt(res, moved, true)));
    await receipt(res, moved);
    res.end(JSON.stringify(moved));
  }

  const invalidName = name =>
    !name ||
    /[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(name) ||
    /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ||
    Buffer.byteLength(name) > 255;

  // Undo/redo moves must restore exact names. Reject the batch on any occupied destination.
  async function relocate(req, res) {
    const items = await readJSON(req, res);
    if (res.writableEnded) return;
    if (!Array.isArray(items)) return res.writeHead(400).end();
    const targets = new Set(),
      sourcesByPath = new Map();
    for (const item of items) {
      const file = files.get(item?.path);
      if (
        !file ||
        file.url !== item.url ||
        inTrash(file) ||
        typeof item.to !== 'string' ||
        targets.has(item.to) ||
        sourcesByPath.has(item.path) ||
        !(await readVersion(file))
      )
        throw new VersionConflict();
      const name = basename(item.to);
      const parent = item.to.substring(0, item.to.lastIndexOf('/'));
      if (
        invalidName(name) ||
        extensionOf(file.name) !== extensionOf(name) ||
        item.to !== (parent ? parent + '/' : '') + name
      )
        throw new VersionConflict();
      if (parent) await checkedFolder(parent);
      if (await existingEntry(join(directory, item.to))) throw new VersionConflict();
      targets.add(item.to);
      sourcesByPath.set(item.path, item.url);
    }
    for (const { path, to } of items) {
      const file = files.get(path);
      if (!file || file.url !== sourcesByPath.get(path)) throw new VersionConflict();
      const parent = to.substring(0, to.lastIndexOf('/'));
      await moveAsset({ ...file, name: basename(to) }, { folder: parent, exact: true });
    }
    await relink(
      res,
      items.map(({ path, to }) => [path, to])
    );
    res.end(JSON.stringify(await receipt(res, [...targets], true)));
  }

  async function editFolder(req, res, create) {
    const params = new URL(req.url, 'http://' + req.headers.host).searchParams;
    const from = params.get('from');
    const to = params.get('to');
    if (invalidName(to) || /^\.trash$/i.test(to) || (!create && !folderNames.has(from))) {
      return res.writeHead(400).end();
    }
    const parent = params.get('parent') || '';
    if (create && parent) await checkedFolder(parent);
    const next = create ? (parent ? parent + '/' : '') + to : from.slice(0, from.lastIndexOf('/') + 1) + to;
    const target = join(directory, next);
    if (create) {
      await mkdir(target);
      schedule('rename', next);
      return res.writeHead(201).end();
    }
    const source = await checkedFolder(from);
    const id = String((await lstat(source, { bigint: true })).ino);
    if (params.has('id') && params.get('id') !== id) throw new VersionConflict();
    res.setHeader('X-Folder-Id', id);
    const existing = await existingEntry(target);
    if (existing && (!existing.isDirectory() || (await realpath(target)) !== source)) {
      return res.writeHead(409).end();
    }
    await rename(source, target);
    await relink(res, [[from, next]]);
    schedule('rename', from);
    schedule('rename', next);
    res.writeHead(204).end();
  }

  async function emptyTrash(req, res) {
    const items = [...files.values()].filter(inTrash);
    const trees = [...deletedFolders];
    const expected = base + 'trash?count=' + items.length + (trees.length ? '&folders=' + trashRevision : '');
    if (req.url !== expected) throw new VersionConflict();
    for (const item of items) await moveAsset(item, { permanent: true });
    for (const tree of trees) {
      const source = await checkedFolder(tree, true);
      await rm(source, { recursive: true });
      await cleanTrashParents(source);
      schedule('rename', tree);
    }
    res.writeHead(204).end();
  }

  // Reuse one header buffer per concurrent read.
  const headers = [];
  const isDesign = path => /^\.(svg|html|png|jpe?g|webp|note\.md)$/i.test(extensionOf(path));

  // Ignore comments, scripts, styles and titles belonging to inline graphics.
  function titleTag(text, format) {
    const tags =
      /<!--[\s\S]*?(?:-->|$)|<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|(<title\b[^>]*>)([^<]*)<\/title\s*>|<(body|svg)\b/gi;
    for (const match of text.matchAll(tags)) {
      if (match[4] && format === 'html') return;
      if (match[2]) return match;
    }
  }

  async function* withTitle(handle, format, title) {
    const buffer = Buffer.alloc(16 * 1024);
    const { bytesRead } = await handle.read(buffer);
    const text = buffer.toString('utf8', 0, bytesRead);
    const tag = titleTag(text, format);
    const escaped = title.replaceAll('&', '&amp;');
    let start, end, replacement;
    if (tag) {
      start = tag.index + tag[2].length;
      end = start + tag[3].length;
      replacement = escaped;
    } else {
      const root =
        format === 'svg'
          ? text.match(/<svg\b[^>]*>/i)
          : text.match(/<head\b[^>]*>/i) ||
            text.match(/<html\b[^>]*>/i) ||
            text.match(/^\uFEFF?\s*(?:<!doctype[^>]*>)?/i);
      if (!root) throw new VersionConflict();
      start = end = root.index + root[0].length;
      replacement = '<title>' + escaped + '</title>';
      if (format === 'svg' && root[0].endsWith('/>')) {
        start -= 2;
        replacement = '>' + replacement + '</svg>';
      }
    }
    const offset = Buffer.byteLength(text.slice(0, start));
    if (text.slice(0, end).includes('\uFFFD') || offset + Buffer.byteLength(replacement) + 8 > 16 * 1024) {
      throw new VersionConflict();
    }
    yield buffer.subarray(0, offset);
    yield Buffer.from(replacement);
    yield buffer.subarray(Buffer.byteLength(text.slice(0, end)), bytesRead);
    if (bytesRead === buffer.length) yield* handle.createReadStream({ autoClose: false, start: bytesRead });
  }

  async function renameAsset(req, res, file) {
    const title = decodeURIComponent(req.headers['x-asset-title'] ?? '').trim();
    const name = decodeURIComponent(req.headers['x-asset-name'] ?? '') || title + extensionOf(file.name);
    if (invalidName(name) || invalidName(title) || extensionOf(name) !== extensionOf(file.name)) {
      return res.writeHead(400).end();
    }
    const source = join(directory, file.path);
    const next = file.path.slice(0, -file.name.length) + name;
    const target = join(directory, next);
    const temp = join(dirname(source), '.' + randomUUID() + '.tmp');
    try {
      const written = await readVersion(file, async handle => {
        const content = !['html', 'svg'].includes(file.format)
          ? handle.createReadStream({ autoClose: false })
          : withTitle(handle, file.format, title);
        await writeFile(temp, content, { flag: 'wx', flush: true });
        return true;
      });
      if (!written || !(await readVersion(file))) throw new VersionConflict();
      if (
        source === target ||
        (source.toLowerCase() === target.toLowerCase() &&
          (await realpath(target).catch(() => null)) === source &&
          !(await lstat(target)).isSymbolicLink())
      ) {
        await rename(temp, target);
      } else {
        await placeFile(temp, target);
        if (!(await readVersion(file))) throw new VersionConflict();
        await unlink(source);
      }
    } finally {
      await unlink(temp).catch(() => {});
    }
    if (file.path !== next) await relink(res, [[file.path, next]]);
    await receipt(res, [next]);
    schedule('rename', file.path);
    schedule('rename', next);
    res.end(JSON.stringify(next));
  }

  async function inspect(path, stat, retry) {
    const suffix = version(stat);
    if (files.get(path)?.url.endsWith(suffix)) return;
    const url = fileBase + path.split('/').map(encodeURIComponent).join('/') + suffix;
    const name = basename(path);
    const extension = extname(name);
    const format = extension.slice(1).toLowerCase();
    if (
      ['jpg', 'jpeg', 'webp', 'png'].includes(format) &&
      (await realpath(join(directory, path))) === join(directory, path)
    ) {
      return { path, name, title: basename(name, extension), url, format, image: true };
    }
    const text = await readVersion({ path, url }, async file => {
      const header = headers.pop() ?? Buffer.allocUnsafe(16 * 1024);
      try {
        const { bytesRead } = await file.read(header);
        if (files.has(path) || !retry) {
          if (bytesRead === 0 && !retry) throw new VersionConflict('Incomplete save');
          if (version(await file.stat({ bigint: true })) !== suffix) throw new VersionConflict('Save in progress');
        }
        return header.toString('utf8', 0, bytesRead);
      } finally {
        headers.push(header);
      }
    });
    if (text === undefined) return files.has(path) ? { path } : undefined;
    if (format === 'md') {
      const partial = stat.size > 4096n;
      const excerpt = partial ? text.slice(0, 4096) : text;
      return { path, name, title: name.slice(0, -8), url, format, excerpt, partial };
    }
    const title =
      titleTag(text, format)?.[3].trim().replaceAll('&amp;', '&') || basename(name, extension).replace(/[-_]/g, ' ');
    // Classify from the title buffer. The still renderer checks the rest only on demand.
    const scripted = /<script\b|\bon[a-z]+\s*=/i.test(text);
    const animated = /@(?:-\w+-)?keyframes|\banimation(?:-name)?\s*:|<(?:animate\w*|set)\b/i.test(text);
    const graphics = /<canvas\b|\bwebgl2?\b|gl_FragColor|shaderSource/i.test(text);
    const dynamic = scripted || animated || graphics;
    const liveSVG = format === 'svg' && (dynamic || /:hover|:active|:focus/i.test(text));
    const svgRoot = format === 'svg' && text.match(/<svg\b[^>]*>/i)?.[0];
    const viewBox =
      svgRoot &&
      svgRoot
        .match(/\bviewBox\s*=\s*["']([^"']+)/i)?.[1]
        .trim()
        .split(/[\s,]+/)
        .map(Number);
    const dimensions =
      viewBox?.length === 4 && viewBox.slice(2).every(n => Number.isFinite(n) && n > 0) ? viewBox.slice(2) : null;
    return {
      path,
      name,
      title: title.slice(0, 512),
      heavy: stat.size > 512000n || graphics || /requestAnimationFrame/i.test(text),
      ...(dynamic && { dynamic: graphics ? 'graphics' : scripted ? 'script' : 'animation' }),
      ...(/@media|@container|\b(?:vw|vh|clamp)\b/i.test(text) && { responsive: true }),
      url,
      format,
      ...(liveSVG && { liveSVG }),
      ...(dimensions && { dimensions })
    };
  }

  // Queue children in the same batch. Map iteration visits each path once.
  async function refresh(path, batch, folders) {
    const source = join(directory, path);
    const stat = await lstat(source, { bigint: true }).catch(error => {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
    });
    if (stat?.isFile() && isDesign(path)) {
      if (folderNames.has(path)) folders.set(path, false);
      return inspect(path, stat, batch.get(path));
    }
    const isFolder = stat?.isDirectory() && (await realpath(source)) === source;
    // Editors often create and remove a temporary file on every save. Only a
    // known directory can have indexed descendants that need reconciliation.
    if (!isFolder && path && !files.has(path) && !folderNames.has(path) &&
        !deletedFolders.has(path) && !/^\.trash(\/|$)/i.test(path)) return;
    if (isFolder && !deletedTree.test(path)) {
      for (const entry of await readdir(source, { withFileTypes: true })) {
        if (entry.isDirectory() || (entry.isFile() && isDesign(entry.name))) {
          batch.set(path ? path + '/' + entry.name : entry.name, false);
        }
      }
    }
    // A removed file has no descendants to reconcile with the index.
    const removed = files.has(path);
    if (isFolder || !removed) folders.set(path, !!isFolder);
    if (removed) return { path };
  }

  // A missing directory may be the only event for all files removed inside it.
  function inFolder(path, folders) {
    if (folders.has('')) return true;
    for (let i = path.indexOf('/'); i !== -1; i = path.indexOf('/', i + 1)) {
      if (folders.has(path.slice(0, i))) return true;
    }
    return false;
  }

  // New events accumulate separately while a batch runs. Retry a racing save once.
  let pending = new Map([['', false]]);
  let scheduled = true,
    timer;
  function schedule(event, filename) {
    const changed = filename?.replaceAll(sep, '/');
    const path = changed?.match(deletedTree)?.[0] ?? changed;
    if (closed) return;
    if (!path || path.split('/').some(part => !part || part === '.' || part === '..')) pending.set('', false);
    else if (event === 'rename' || isDesign(path)) pending.set(path, false);
    else return;
    if (!scheduled) {
      scheduled = true;
      timer = setTimeout(flush, 20);
    }
  }

  async function flush(initial = false) {
    // A move and its Markdown rewrites form one viewer operation. Never expose
    // the destination with a stale note revision to an immediate Undo.
    if (!initial) await writes;
    const batch = pending;
    pending = new Map();
    const folders = new Map();
    const changes = [];
    let delay = 20;
    const paths = batch.entries();
    let consumed = 0;
    async function scan([path, retry]) {
      try {
        const asset = await refresh(path, batch, folders);
        if (asset && (!pending.has(path) || (asset.url && await readVersion(asset)))) changes.push(asset);
      } catch (error) {
        if (retry) console.error(error.message);
        else if (!pending.has(path)) {
          pending.set(path, true);
          delay = 250;
        }
      }
    }
    // Each directory can append descendants to this batch. Drain in bounded waves.
    while (!closed) {
      const wave = [];
      while (wave.length < 12 && consumed < batch.size) {
        const entry = paths.next();
        if (entry.done) break;
        wave.push(scan(entry.value));
        consumed++;
      }
      if (!wave.length) break;
      await Promise.all(wave);
      // Let new viewers paint an initial group without splitting live updates.
      if (initial && changes.length >= 48 && batch.size > 96) {
        publish(changes.splice(0), new Map(folders));
        initial = false;
        firstPage.resolve();
      }
    }
    if (closed) return;
    if (folders.size) {
      for (const path of files.keys()) {
        if (!batch.has(path) && inFolder(path, folders)) changes.push({ path });
      }
    }
    publish(changes, folders);
    scheduled = pending.size > 0;
    if (scheduled && !closed) timer = setTimeout(flush, delay);
  }

  function folderIndex() {
    const deleted = Array.from(deletedFolders, path => ({ path, original: originalFolder(path) }));
    return { folders: [...folderNames], deleted, trashRevision };
  }

  // Commit a whole batch before notifying clients. A path without a URL is a deletion.
  function publish(changes, scanned) {
    for (const asset of changes) {
      if (asset.url) files.set(asset.path, asset);
      else files.delete(asset.path);
    }
    // Include empty folders and remove descendants of deleted directories.
    if (scanned.size) {
      for (const index of [folderNames, deletedFolders]) {
        for (const name of index) if (!scanned.has(name) && inFolder(name, scanned)) scanned.set(name, false);
      }
    }
    let foldersChanged = false;
    for (const [name, exists] of scanned) {
      const index = deletedTree.test(name) ? deletedFolders : folderNames;
      if (!name || (index === folderNames && /^\.trash(\/|$)/i.test(name)) || index.has(name) === exists) continue;
      if (exists) index.add(name);
      else index.delete(name);
      // An old Empty trash confirmation must not purge a different set of folders.
      if (index === deletedFolders) trashRevision = randomUUID();
      foldersChanged = true;
    }
    if ((!changes.length && !foldersChanged) || !listeners.size) return;
    const message = 'data: ' + JSON.stringify({ assets: changes, ...(foldersChanged && folderIndex()) }) + '\n\n';
    for (const client of listeners) {
      // A stalled reader can reconnect for a snapshot instead of queuing updates.
      if (client.writableNeedDrain) client.destroy();
      else client.write(message);
    }
  }

  let watcher,
    polling,
    closed = false;
  function poll() {
    if (!closed && !polling) polling = setInterval(schedule, 1500);
  }
  try {
    watcher = fs.watch(directory, { recursive: true }, schedule);
    watcher.once('error', () => {
      watcher.close();
      poll();
    });
  } catch {
    poll();
  }
  // Serve the UI while the first index is being built, even for large collections.
  const firstPage = Promise.withResolvers();
  const ready = flush(true).finally(firstPage.resolve);

  const appPolicy =
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
  const assetPolicy =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
  const staticPolicy = 'sandbox; ' + assetPolicy;
  const livePolicy = "sandbox allow-scripts; script-src 'unsafe-inline'; " + assetPolicy;

  // Only a gallery iframe can request the interactive version. Copy and download
  // always receive the original bytes, without the event handlers above.
  async function serveAsset(req, res, file, path, saved) {
    if (!file) return res.writeHead(404).end();
    const focus = ['html', 'svg'].includes(file.format) && req.url === file.url + '&focus';
    const capture = ['html','svg'].includes(file.format) && req.url === file.url + '&capture';
    const run = capture || focus || ((file.format === 'html' || file.liveSVG) && req.url === file.url + '&run');
    if (run && (req.headers['sec-fetch-dest'] !== 'iframe' || req.headers['sec-fetch-site'] !== 'same-origin')) {
      return res.writeHead(403).end();
    }
    if (!run && req.url !== path && req.url !== file.url) return res.writeHead(409).end();

    const send = async handle => {
      if (res.destroyed) return;
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-DNS-Prefetch-Control', 'off');
      res.setHeader(
        'Permissions-Policy',
        'camera=(), microphone=(), geolocation=(), fullscreen=(), display-capture=(), clipboard-read=(), clipboard-write=()'
      );
      res.setHeader('Content-Type', (run ? mime.html : mime[file.format]) + '; charset=utf-8');
      res.setHeader('Content-Security-Policy', run ? livePolicy : staticPolicy);
      if (!run && file.format === 'html') res.setHeader('Content-Disposition', 'attachment');
      if (!saved && req.url === file.url) res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
      // Only disposable capture frames need WebGL pixels beyond the first paint.
      const bootstrap = capture ? diagnostics +
        '<script>(()=>{const p=HTMLCanvasElement.prototype,g=p.getContext;p.getContext=function(t,o){' +
        'return /^(experimental-)?webgl2?$/.test(t)?g.call(this,t,{...o,preserveDrawingBuffer:true}):g.apply(this,arguments)};' +
        'document.currentScript.remove()})()</script>' : diagnostics;
      if (run && file.format === 'svg') {
        // Parse XML inside the opaque frame. Never interpolate source markup into HTML.
        const bytes = saved ? saved.toString('base64') : await handle.readFile({ encoding: 'base64' });
        res.write(
          '<!doctype html>' + bootstrap + '<style>body{margin:0}body>svg{display:block;width:100vw;height:100vh}</style>' +
            '<body><script>const xml = new TextDecoder().decode(Uint8Array.from(atob("' +
            bytes +
            '"), c => c.charCodeAt(0)));' +
            'const svg = new DOMParser().parseFromString(xml,"image/svg+xml").documentElement;' +
            'if(svg.localName==="svg" && !svg.querySelector("parsererror")) {' +
            'const tree=document.importNode(svg,true),scripts=[...tree.querySelectorAll("script")];' +
            'for(const old of scripts)old.remove();document.body.append(tree);' +
            'for(const old of scripts){const s=document.createElementNS(tree.namespaceURI,"script");' +
            's.textContent=old.textContent;tree.append(s)}}' +
            'else document.body.textContent="Invalid SVG";document.currentScript.remove()</script>'
        );
      } else {
        let start = 0;
        if (run) {
          // Preserve standards mode, BOM and original line numbering.
          const first = saved ?? Buffer.allocUnsafe(4096);
          const n = saved ? first.length : (await handle.read(first, 0, first.length, 0)).bytesRead;
          const prefix = first.toString('latin1', 0, Math.min(4096, n)).match(/^(?:\xef\xbb\xbf)?(?:\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>)?/i)[0];
          start = prefix.length;
          if (start) res.write(first.subarray(0, start));
          res.write(bootstrap);
        }
        if (saved) {
          if (!run) return res.end(saved);
          res.write(saved.subarray(start));
        } else await pipeline(handle.createReadStream({ autoClose: false, start }), res, { end: !run });
      }
      if (focus) {
        inspector ??= '<script>\n' + script('inspect.js') + '</script><script>\n' + script('extract.js') + '</script>';
        res.write(inspector);
      }
      if (run) res.end(previewEvents);
    };
    if (saved) await send();
    else await readVersion(file, send);
    if (!res.writableEnded && !res.destroyed) res.writeHead(409).end();
  }

  const history = historyHandler(versions, {
    files, base, readVersion, writeAsset, receipt, serveAsset, readJSON, conflict: () => new VersionConflict()
  });
  let writes = Promise.resolve();
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'no-store');
    if (closed || req.headers.host !== host + ':' + server.address()?.port) {
      return res.writeHead(403).end();
    }

    const path = req.url.split('?')[0];
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none' && path !== base) return res.writeHead(403).end();
    if ((req.headers.origin || req.method !== 'GET') && req.headers.origin !== 'http://' + req.headers.host) {
      return res.writeHead(403).end();
    }

    // Serialize viewer mutations across tabs. A queued action rechecks its revision.
    let release;
    if (req.method !== 'GET') {
      const previous = writes;
      writes = new Promise(resolve => { release = resolve; });
      await previous;
    }
    try {
      if (release) await ready;
      if (closed || res.destroyed) return;
      if (path.startsWith(base + 'versions')) return await history(req, res, path);
      if (path.startsWith(fileBase) && ['GET', 'PATCH', 'DELETE', 'POST'].includes(req.method)) {
        const file = files.get(decodeURIComponent(path.slice(fileBase.length)));
        if (req.method === 'GET') return await serveAsset(req, res, file, path);
        // Only a restore may modify an asset already in Trash.
        if (!file || file.url !== req.url || inTrash(file) !== (req.method === 'POST')) throw new VersionConflict();
        if (req.method === 'PATCH') return await renameAsset(req, res, file);
        const placed = await moveAsset(file);
        await followHistory(res, [[file.path, placed]]);
        res.setHeader('X-Path', encodeURIComponent(placed));
        await receipt(res, [placed]);
        return res.writeHead(204).end();
      }
      if (req.method === 'POST' && path === base + 'folders') return await editFolder(req, res, true);
      if (req.method === 'POST' && path === base + 'rename') return await editFolder(req, res, false);
      if (req.method === 'POST' && path === base + 'relocate') return await relocate(req, res);
      if (req.method === 'POST' && path === base + 'import') return await importFile(req, res);
      if (req.method === 'POST' && path === base + 'notes') return await saveNote(req, res);
      if (req.method === 'POST' && (path === base + 'move' || path === base + 'duplicate')) {
        return await transferFiles(req, res, path === base + 'duplicate');
      }
      if (path === base + 'trash-folder' && ['DELETE', 'POST'].includes(req.method)) return await moveFolder(req, res);
      if (req.method === 'DELETE' && path === base + 'trash') return await emptyTrash(req, res);
      if (req.method === 'DELETE' || req.method === 'POST') return res.writeHead(404).end();
      if (req.method !== 'GET') return res.writeHead(403).end();
      if (['/', '/assets-studio/', '/open-canvas/', base.slice(0, -1), base + 'index.html'].includes(path)) {
        return res.writeHead(302, { Location: base }).end();
      }
      if (path === base + 'events') {
        // Reconnecting tabs already have a board. Never reconcile it against a partial index.
        await (req.url.endsWith('?first') && !req.headers['last-event-id'] ? firstPage.promise : ready);
        if (res.destroyed || closed) return;
        listeners.add(res);
        res.on('close', () => listeners.delete(res));
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const snapshot = { root: prefix, project, assets: [...files.values()], ...folderIndex() };
        res.write('retry: 1000\nid: snapshot\ndata: ' + JSON.stringify(snapshot) + '\n\n');
        return;
      }
      // Blank, script-free layout document used only during SVG export.
      if (path === base + 'measure') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Security-Policy', 'sandbox allow-same-origin; ' + assetPolicy);
        return res.end('<!doctype html><title>Layout</title>');
      }
      const page = pages.get(path);
      if (page) {
        res.setHeader('Content-Type', mime[extname(page).slice(1)] + '; charset=utf-8');
        res.setHeader('Content-Security-Policy', appPolicy);
        return await pipeline(fs.createReadStream(join(import.meta.dirname, page)), res);
      }
    } catch (error) {
      if (res.destroyed || res.writableEnded) return;
      if (res.headersSent) return res.destroy();
      if (error instanceof VersionConflict || error.code === 'ENOENT' || error.code === 'EEXIST')
        return res.writeHead(409).end();
      if (error instanceof URIError) return res.writeHead(400).end();
      console.error(error);
      return res.writeHead(500).end();
    } finally {
      release?.();
    }
    res.writeHead(404).end();
  });

  function close() {
    closed = true;
    watcher?.close();
    clearInterval(polling);
    clearTimeout(timer);
    for (const client of listeners) client.end();
    server.close();
    server.closeAllConnections();
  }

  try {
    await new Promise((resolve, reject) => {
      server.once('error', error => {
        if (error.code !== 'EADDRINUSE' || !port) return reject(error);
        server.once('error', reject);
        server.listen(0, host);
      });
      server.listen(port, host, resolve);
    });
  } catch (error) {
    close();
    throw error;
  }
  return { url: 'http://' + host + ':' + server.address().port + base, close };
}
