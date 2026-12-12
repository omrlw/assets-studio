#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { copyFile, link, lstat, mkdir, open, readdir, realpath, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import manifest from './package.json' with { type: 'json' };

// Keep the viewer and its instructions scoped to one project subdirectory.
async function install() {
  const target = 'assets-studio';
  const files = new Map();
  for (const name of [...manifest.files, 'LICENSE']) {
    files.set(name, fs.readFileSync(join(import.meta.dirname, name)));
  }
  // A private package lets "node assets-studio" run even inside CommonJS apps.
  files.set('package.json', Buffer.from('{"private":true,"type":"module","main":"server.js"}\n'));
  await mkdir(target, { recursive: true });
  if (!(await lstat(target)).isDirectory()) throw Error('Expected a local assets-studio/ directory.');
  for (const entry of await readdir(target, { withFileTypes: true })) {
    const { name } = entry;
    if (name === 'assets' && entry.isDirectory()) continue;
    if (!entry.isFile() || !files.has(name) ||
        (name !== 'AGENTS.md' && !files.get(name).equals(fs.readFileSync(join(target, name))))) {
      throw Error(`Keeping existing ${target}/${name}. If already installed, run node assets-studio.`);
    }
    files.delete(name);
  }
  await mkdir(join(target, 'assets'), { recursive: true });
  for (const [name, data] of files) await writeFile(join(target, name), data, { flag: 'wx' });
  console.log('Assets Studio ready. Run node assets-studio to open it.');
}

let directory, prefix, openBrowser;
try {
  const localAssets = join(import.meta.dirname, 'assets');
  const packaged = manifest.bin && !fs.existsSync(localAssets);
  const defaultFolder = packaged ? 'assets-studio/assets' : relative(process.cwd(), localAssets) || '.';
  const command = packaged ? 'assets-studio' : manifest.private ? 'node assets-studio' : 'node server.js';
  const usage = `Usage: ${command} [folder] [--no-open]\nDefault folder: ${defaultFolder}` +
    (manifest.bin ? `\nRun ${command} --init to install in ./assets-studio/ without starting the viewer.` : '');
  const { values, positionals } = parseArgs({
    options: { init: { type: 'boolean' }, 'no-open': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
    allowPositionals: true
  });
  if (values.help) {
    console.log(usage);
    process.exit(0);
  }
  if (positionals.length > 1 || positionals[0] === '') throw Error(usage);
  if (values.init && (positionals.length || !manifest.bin)) throw Error(usage);
  if (values.init || (packaged && !positionals.length)) {
    await install();
    if (values.init) process.exit(0);
  }
  const root = positionals[0] ?? defaultFolder;
  await mkdir(root, { recursive: true });
  directory = await realpath(root);
  prefix = root.replaceAll(sep, '/').replace(/\/?$/, '/');
  openBrowser = (packaged || manifest.private) && !values['no-open'];
} catch (error) {
  console.error('Assets Studio · ' + error.message);
  process.exit(1);
}

const base = '/assets-studio/';
const host = '127.0.0.1';
const port = Number(process.env.ASSETS_STUDIO_PORT ?? 59521);
const fileBase = base + 'files/';
const trash = join(directory, '.trash');
const mime = { svg: 'image/svg+xml', html: 'text/html', js: 'text/javascript', css: 'text/css' };
const pages = new Map([[base, 'index.html']]);
for (const name of ['studio.css', 'studio.js', 'svg-export.js', 'zip.js']) pages.set(base + name, name);
const listeners = new Set();
const files = new Map();
const folderNames = new Set();
const deletedFolders = new Set();
let trashRevision = '';
// A unique directory separates a deleted tree from individually trashed files.
const deletedTree = /^\.trash\/((?:[^/]+\/)*?)\.folder-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\/([^/]+)/;
const originalFolder = path => path.replace(deletedTree, '$1$2');

// On Windows, Node 22 can report dev=0 for lstat but a volume ID for fstat.
const device = stat => process.platform === 'win32' ? 0n : stat.dev;

function version(stat) {
  return '?v=' + [device(stat), stat.ino, stat.mtimeNs, stat.ctimeNs, stat.size].join('-');
}

const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);
class VersionConflict extends Error {}

// Check both the path (including parent directories) and the opened file.
async function readVersion({ path, url }, read) {
  const source = join(directory, path);
  if (await realpath(source) !== source) return;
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
    if (await realpath(parent) !== parent) throw new VersionConflict();
  }
  return parent;
}

// Only Trash and Restore may recreate missing parent directories.
async function moveDesign({ path, name }, destination, createParents) {
  const prefix = destination.slice(0, -name.length);
  const parent = await checkedParent(prefix, createParents);
  const source = join(directory, path);
  const extension = extname(name);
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

async function moveAsset(file, { permanent, folder } = {}) {
  const before = await readVersion(file);
  if (!before) throw new VersionConflict();
  const source = join(directory, file.path);
  let placed;
  if (!permanent) {
    // Mirror the source path in Trash so restoring survives restarts.
    const destination = folder !== undefined ? (folder ? folder + '/' : '') + file.name
      : inTrash(file) ? file.path.slice('.trash/'.length) : '.trash/' + file.path;
    if (inTrash(file) && /^\.trash\//i.test(destination)) throw new VersionConflict();
    placed = await moveDesign(file, destination, folder === undefined);
    // A hard link changes ctime. Never unlink a replacement or a racing save.
    const target = join(directory, placed);
    if (await realpath(target) !== target || !(await lstat(target)).isFile()) throw new VersionConflict();
    const after = await lstat(source, { bigint: true });
    if (before.ino !== after.ino || device(before) !== device(after) || before.size !== after.size ||
        before.mtimeNs !== after.mtimeNs || await realpath(source) !== source) throw new VersionConflict();
  }
  await unlink(source);
  schedule('rename', file.path);
  if (inTrash(file)) await cleanTrashParents(source);
  return placed;
}

async function cleanTrashParents(source) {
  for (let parent = dirname(source); parent.startsWith(trash + sep); parent = dirname(parent)) {
    try { await rmdir(parent); } catch { break; }
  }
}

async function checkedFolder(path, deleted = false) {
  if (!(deleted ? deletedFolders : folderNames).has(path)) throw new VersionConflict();
  const source = join(directory, path);
  if (await realpath(source) !== source || !(await lstat(source)).isDirectory()) throw new VersionConflict();
  return source;
}

async function existingEntry(target) {
  try { return await lstat(target); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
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
  schedule('rename', from);
  schedule('rename', next);
  res.end(JSON.stringify(restore ? next : original));
}

async function moveFiles(req, res) {
  let body = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4 * 1024 * 1024) return res.writeHead(413).end();
  }
  let batch;
  try { batch = JSON.parse(body); } catch { return res.writeHead(400).end(); }
  if (!Array.isArray(batch?.items) || typeof batch.to !== 'string') return res.writeHead(400).end();
  const { to, items } = batch;
  if (to && !folderNames.has(to)) throw new VersionConflict();
  const moving = new Set();
  // Reject a stale selection before moving the first file. Recheck on each move.
  for (const item of items) {
    const file = files.get(item?.path);
    if (!file || inTrash(file) || file.url !== item.url || moving.has(file) ||
        !await readVersion(file)) throw new VersionConflict();
    moving.add(file);
  }
  const moved = [];
  try {
    for (const file of moving) {
      const current = file.path.substring(0, file.path.lastIndexOf('/'));
      moved.push(current === to ? file.path : await moveAsset(file, { folder: to }));
    }
  } catch (error) {
    if (!moved.length) throw error;
    // A later filesystem error must not hide earlier successful moves.
    return res.writeHead(409).end(JSON.stringify(moved));
  }
  res.end(JSON.stringify(moved));
}

const invalidName = name => !name || /[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(name) ||
  /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) || Buffer.byteLength(name) > 255;

async function editFolder(req, res, create) {
  const params = new URL(req.url, 'http://' + req.headers.host).searchParams;
  const from = params.get('from');
  const to = params.get('to');
  if (invalidName(to) || /^\.trash$/i.test(to) || (!create && !folderNames.has(from))) {
    return res.writeHead(400).end();
  }
  const next = create ? to : from.slice(0, from.lastIndexOf('/') + 1) + to;
  const target = join(directory, next);
  if (create) {
    await mkdir(target);
    schedule('rename', to);
    return res.writeHead(201).end();
  }
  const source = await checkedFolder(from);
  const existing = await existingEntry(target);
  if (existing && (!existing.isDirectory() || await realpath(target) !== source)) {
    return res.writeHead(409).end();
  }
  await rename(source, target);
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

// Read only the title. A single flush owns the buffer, even during a folder import.
const header = Buffer.alloc(16 * 1024);
const isDesign = path => /^\.(svg|html)$/i.test(extname(path));

// Ignore comments, scripts, styles and titles belonging to inline graphics.
function titleTag(text, format) {
  const tags = /<!--[\s\S]*?(?:-->|$)|<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|(<title\b[^>]*>)([^<]*)<\/title\s*>|<(body|svg)\b/gi;
  for (const match of text.matchAll(tags)) {
    if (match[4] && format === 'html') return;
    if (match[2]) return match;
  }
}

async function* withTitle(handle, format, title) {
  const buffer = Buffer.alloc(header.length);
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
    const root = format === 'svg' ? text.match(/<svg\b[^>]*>/i)
      : text.match(/<head\b[^>]*>/i) || text.match(/<html\b[^>]*>/i) || text.match(/^\uFEFF?\s*(?:<!doctype[^>]*>)?/i);
    if (!root) throw new VersionConflict();
    start = end = root.index + root[0].length;
    replacement = '<title>' + escaped + '</title>';
    if (format === 'svg' && root[0].endsWith('/>')) {
      start -= 2;
      replacement = '>' + replacement + '</svg>';
    }
  }
  const offset = Buffer.byteLength(text.slice(0, start));
  if (text.slice(0, end).includes('\uFFFD') || offset + Buffer.byteLength(replacement) + 8 > header.length) {
    throw new VersionConflict();
  }
  yield buffer.subarray(0, offset);
  yield Buffer.from(replacement);
  yield buffer.subarray(Buffer.byteLength(text.slice(0, end)), bytesRead);
  if (bytesRead === buffer.length) yield* handle.createReadStream({ autoClose: false, start: bytesRead });
}

async function renameAsset(req, res, file) {
  const title = decodeURIComponent(req.headers['x-asset-title'] ?? '').trim();
  const name = title + extname(file.name);
  if (invalidName(title) || Buffer.byteLength(name) > 255) {
    return res.writeHead(400).end();
  }
  const source = join(directory, file.path);
  const next = file.path.slice(0, -file.name.length) + name;
  const target = join(directory, next);
  const temp = join(dirname(source), '.' + randomUUID() + '.tmp');
  try {
    const written = await readVersion(file, async handle => {
      await writeFile(temp, withTitle(handle, file.format, title), { flag: 'wx' });
      return true;
    });
    if (!written || !await readVersion(file)) throw new VersionConflict();
    if (source === target || (source.toLowerCase() === target.toLowerCase() &&
        await realpath(target).catch(() => null) === source && !(await lstat(target)).isSymbolicLink())) {
      await rename(temp, target);
    } else {
      await placeFile(temp, target);
      await unlink(source);
    }
  } finally {
    await unlink(temp).catch(() => {});
  }
  schedule('rename', file.path);
  schedule('rename', next);
  res.end(JSON.stringify(next));
}

async function inspect(path, stat) {
  const suffix = version(stat);
  if (files.get(path)?.url.endsWith(suffix)) return;
  const url = fileBase + path.split('/').map(encodeURIComponent).join('/') + suffix;
  const text = await readVersion({ path, url }, async file => {
    const { bytesRead } = await file.read(header);
    return header.toString('utf8', 0, bytesRead);
  });
  if (text === undefined) return files.has(path) ? { path } : undefined;
  const name = basename(path);
  const extension = extname(name);
  const format = extension.slice(1).toLowerCase();
  const title = titleTag(text, format)?.[3].trim().replaceAll('&amp;', '&')
    || basename(name, extension).replace(/[-_]/g, ' ');
  // Copy the title so a short slice cannot retain the whole header.
  return { path, name, title: structuredClone(title), url, format };
}

// Queue children in the same batch. Map iteration visits each path once.
async function refresh(path, batch, folders) {
  const source = join(directory, path);
  const stat = await lstat(source, { bigint: true }).catch(error => {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
  });
  if (stat?.isFile() && isDesign(path)) {
    if (folderNames.has(path)) folders.set(path, false);
    return inspect(path, stat);
  }
  const isFolder = stat?.isDirectory() && await realpath(source) === source;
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
let scheduled = true;
function schedule(event, filename) {
  const changed = filename?.replaceAll(sep, '/');
  const path = changed?.match(deletedTree)?.[0] ?? changed;
  if (!path || path.split('/').some(part => !part || part === '.' || part === '..')) pending.set('', false);
  else if (event === 'rename' || isDesign(path)) pending.set(path, false);
  else return;
  if (!scheduled) {
    scheduled = true;
    setTimeout(flush, 40);
  }
}

async function flush() {
  const batch = pending;
  pending = new Map();
  const folders = new Map();
  const changes = [];
  let delay = 40;
  for (const [path, retry] of batch) {
    try {
      const asset = await refresh(path, batch, folders);
      if (asset) changes.push(asset);
    } catch (error) {
      if (retry) console.error(error.message);
      else if (!pending.has(path)) {
        pending.set(path, true);
        delay = 250;
      }
    }
  }
  if (folders.size) {
    for (const path of files.keys()) {
      if (!batch.has(path) && inFolder(path, folders)) changes.push({ path });
    }
  }
  publish(changes, folders);
  scheduled = pending.size > 0;
  if (scheduled) setTimeout(flush, delay);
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

const poll = () => setInterval(schedule, 1500);
try {
  const watcher = fs.watch(directory, { recursive: true }, schedule);
  watcher.once('error', () => { watcher.close(); poll(); });
} catch {
  poll();
}
await flush();

const appPolicy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
const assetPolicy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
const staticPolicy = "sandbox; " + assetPolicy;
const livePolicy = "sandbox allow-scripts; script-src 'unsafe-inline'; " + assetPolicy;

// Let the board track selection without taking the pointer away from the design.
const previewEvents = `
<script>
  addEventListener('pointerdown', event => {
    if (event.isTrusted && event.isPrimary && event.button === 0) {
      const { ctrlKey, metaKey, shiftKey } = event;
      parent.postMessage({ select: true, ctrlKey, metaKey, shiftKey }, location.origin);
    }
  }, true);
  {
    const available = event => event.isTrusted && !event.defaultPrevented &&
      !event.target.isContentEditable && !event.target.closest?.('input, textarea, select');
    addEventListener('keydown', event => {
      if (!available(event) || event.isComposing || event.altKey) return;
      if (event.key === 'Escape') parent.postMessage('back-to-grid', location.origin);
      if ((event.ctrlKey || event.metaKey) && event.key === 'v' && !event.repeat) {
        event.preventDefault();
        parent.postMessage('toggle-preview', location.origin);
      }
    });
    addEventListener('wheel', event => {
      if (!(event.ctrlKey || event.metaKey) || !available(event)) return;
      event.preventDefault();
      const { deltaY, deltaMode, clientX, clientY } = event;
      parent.postMessage({ zoom: true, deltaY, deltaMode, clientX, clientY }, location.origin);
    }, { passive: false });
  }
  addEventListener('message', ({ source, data, ports: [port] }) => {
    const still = data === 'still';
    if (source !== parent || (!still && data !== 'snapshot') || !port) return;
    const canvases = [...document.querySelectorAll('canvas')];
    const capture = () => {
      if (!still && canvases.length === 1 && canvases[0].parentElement === document.body &&
          document.body.querySelectorAll(':scope > :not(script, style)').length === 1) {
        return canvases[0].toBlob(blob => port.postMessage(blob));
      }
      const root = document.documentElement.cloneNode(true);
      if (still) {
        // Preserve the displayed keyframe without changing the running document.
        const animations = document.getAnimations();
        if (animations.length) {
          const nodes = new Map([[document.documentElement, root]]);
          const copies = root.querySelectorAll('*');
          document.documentElement.querySelectorAll('*').forEach((node, i) => nodes.set(node, copies[i]));
          for (const { effect } of animations) {
            const copy = nodes.get(effect?.target);
            if (!copy || !effect.getKeyframes) continue;
            const css = getComputedStyle(effect.target);
            for (const key of new Set(effect.getKeyframes().flatMap(Object.keys))) {
              if (key in css && key !== 'offset') copy.style[key] = css[key];
            }
          }
        }
        const style = document.createElement('style');
        style.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}';
        root.querySelector('head').append(style);
        if (scrollX || scrollY) root.style.translate = -scrollX + 'px ' + -scrollY + 'px';
        // In a foreignObject the body's background no longer paints the viewport.
        const page = getComputedStyle(document.documentElement);
        if (page.backgroundColor === 'rgba(0, 0, 0, 0)' && page.backgroundImage === 'none') {
          root.style.minHeight = '100%';
          root.style.background = getComputedStyle(document.body).background;
          root.querySelector('body').style.background = 'transparent';
        }
        root.querySelectorAll('script').forEach(node => node.remove());
      }
      root.querySelectorAll('canvas').forEach((canvas, i) => {
        let bitmap = canvases[i];
        if (still && bitmap.width && bitmap.height) {
          const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
          const small = document.createElement('canvas');
          small.width = Math.max(1, Math.round(bitmap.width * scale));
          small.height = Math.max(1, Math.round(bitmap.height * scale));
          small.getContext('2d').drawImage(bitmap, 0, 0, small.width, small.height);
          bitmap = small;
        }
        const image = document.createElement('img');
        image.className = canvas.className;
        image.id = canvas.id;
        image.style.cssText = canvas.style.cssText;
        const css = getComputedStyle(canvases[i]);
        for (const prop of ['width', 'height', 'display', 'position', 'top', 'left', 'objectFit', 'transform', 'opacity']) {
          image.style[prop] = css[prop];
        }
        image.src = bitmap.toDataURL();
        canvas.replaceWith(image);
      });
      port.postMessage(root.outerHTML);
    };
    // WebGL may discard its pixels immediately after painting. Capture on redraw.
    const canvas = canvases.find(c => {
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      return gl && !gl.getContextAttributes()?.preserveDrawingBuffer;
    });
    if (!canvas) return requestAnimationFrame(capture);
    const width = canvas.style.width;
    let resized = false;
    const observer = new ResizeObserver(() => {
      if (!resized) {
        resized = true;
        requestAnimationFrame(() => { canvas.style.width = width; });
        return;
      }
      observer.disconnect();
      clearTimeout(timer);
      requestAnimationFrame(capture);
    });
    const timer = setTimeout(() => {
      observer.disconnect();
      canvas.style.width = width;
      if (still) requestAnimationFrame(capture);
      else port.postMessage(null);
    }, 2000);
    canvas.style.width = canvas.clientWidth + 1 + 'px';
    observer.observe(canvas);
  });
  document.currentScript.remove();
</script>`;

// Only a gallery iframe can request the interactive version. Copy and download
// always receive the original bytes, without the event handlers above.
async function serveAsset(req, res, file, path) {
  if (!file) return res.writeHead(404).end();
  const run = file.format === 'html' && req.url === file.url + '&run';
  if (run && (req.headers['sec-fetch-dest'] !== 'iframe' || req.headers['sec-fetch-site'] !== 'same-origin')) {
    return res.writeHead(403).end();
  }
  if (!run && req.url !== path && req.url !== file.url) return res.writeHead(409).end();

  await readVersion(file, async handle => {
    if (res.destroyed) return;
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), fullscreen=(), display-capture=(), clipboard-read=(), clipboard-write=()');
    res.setHeader('Content-Type', mime[file.format] + '; charset=utf-8');
    res.setHeader('Content-Security-Policy', run ? livePolicy : staticPolicy);
    if (!run && file.format === 'html') res.setHeader('Content-Disposition', 'attachment');
    if (req.url === file.url) res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    await pipeline(handle.createReadStream({ autoClose: false }), res, { end: !run });
    if (run) res.end(previewEvents);
  });
  if (!res.writableEnded && !res.destroyed) res.writeHead(409).end();
}

const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');
  if (req.headers.host !== host + ':' + server.address().port) {
    return res.writeHead(403).end();
  }

  const path = req.url.split('?')[0];
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none' && path !== base) return res.writeHead(403).end();
  if ((req.headers.origin || req.method !== 'GET') && req.headers.origin !== 'http://' + req.headers.host) {
    return res.writeHead(403).end();
  }

  try {
    if (path.startsWith(fileBase) && ['GET', 'PATCH', 'DELETE', 'POST'].includes(req.method)) {
      const file = files.get(decodeURIComponent(path.slice(fileBase.length)));
      if (req.method === 'GET') return await serveAsset(req, res, file, path);
      // Only a restore may modify an asset already in Trash.
      if (!file || file.url !== req.url || inTrash(file) !== (req.method === 'POST')) throw new VersionConflict();
      if (req.method === 'PATCH') return await renameAsset(req, res, file);
      await moveAsset(file);
      return res.writeHead(204).end();
    }
    if (req.method === 'POST' && path === base + 'folders') return await editFolder(req, res, true);
    if (req.method === 'POST' && path === base + 'rename') return await editFolder(req, res, false);
    if (req.method === 'POST' && path === base + 'move') return await moveFiles(req, res);
    if (path === base + 'trash-folder' && ['DELETE', 'POST'].includes(req.method)) return await moveFolder(req, res);
    if (req.method === 'DELETE' && path === base + 'trash') return await emptyTrash(req, res);
    if (req.method === 'DELETE' || req.method === 'POST') return res.writeHead(404).end();
    if (req.method !== 'GET') return res.writeHead(403).end();
    if (['/', base.slice(0, -1), base + 'index.html'].includes(path)) {
      return res.writeHead(302, { Location: base }).end();
    }
    if (path === base + 'events') {
      listeners.add(res);
      res.on('close', () => listeners.delete(res));
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const snapshot = { root: prefix, assets: [...files.values()], ...folderIndex() };
      res.write('retry: 1000\ndata: ' + JSON.stringify(snapshot) + '\n\n');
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
    if (error instanceof VersionConflict || error.code === 'ENOENT' || error.code === 'EEXIST') return res.writeHead(409).end();
    if (error instanceof URIError) return res.writeHead(400).end();
    console.error(error);
    return res.writeHead(500).end();
  }
  res.writeHead(404).end();
});
server.on('error', error => {
  if (error.code !== 'EADDRINUSE' || process.env.ASSETS_STUDIO_PORT) throw error;
  server.listen(0, host);
});
server.listen(port, host, () => {
  const url = `http://${host}:${server.address().port}${base}`;
  console.log(directory);
  console.log(`Assets Studio · ${url}`);
  if (!openBrowser) return;
  const [command, ...args] = process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler']
    : [process.platform === 'darwin' ? 'open' : 'xdg-open'];
  const browser = spawn(command, [...args, url], { stdio: 'ignore', windowsHide: true, detached: true });
  const fallback = () => console.warn('Open the URL above in your browser.');
  browser.on('error', fallback);
  browser.on('exit', code => { if (code) fallback(); });
  browser.unref();
});
