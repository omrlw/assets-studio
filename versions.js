// Immutable, content-addressed snapshots. Only the index is replaced on commit.
import { mkdir, readFile, writeFile, rename, unlink, readdir, realpath, lstat } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { join, extname } from 'node:path';
import { homedir } from 'node:os';

const MiB = 1024 ** 2;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const valid = /^[a-f\d]{64}\.(html|svg|png|jpe?g|webp|md)$/;
const size = rows => [...new Map(rows.map(r => [r.id, r.size])).values()].reduce((a, b) => a + b, 0);

export function versionStore(project, root = join(homedir(), '.open-canvas', 'versions')) {
  const folder = join(root, project);
  const index = join(folder, 'index.json');
  const read = async path => {
    if (await realpath(path) !== path || !(await lstat(path)).isFile()) throw Error('Invalid history path');
    return readFile(path);
  };
  const backup = join(folder, 'index.backup.json');
  async function load(path) {
    const data = JSON.parse(await read(path));
    if (!Array.isArray(data) || data.some(r => !valid.test(r?.id) || typeof r.path !== 'string' ||
        typeof r.name !== 'string' || !Number.isFinite(r.time) || !Number.isSafeInteger(r.size) ||
        r.size < 1 || r.size > 8 * MiB)) throw Error('Invalid history');
    return data;
  }
  async function rows() {
    try { return await load(index); }
    catch (error) {
      try { return await load(backup); }
      catch (other) {
        if (error.code === 'ENOENT' && other.code === 'ENOENT') return [];
        throw error;
      }
    }
  }
  async function replace(path, bytes) {
    const temp = join(folder, randomUUID() + '.tmp');
    try {
      await writeFile(temp, bytes, { flag: 'wx', flush: true });
      await rename(temp, path);
    } finally { await unlink(temp).catch(() => {}); }
  }
  async function commit(next, previous) {
    const bytes = JSON.stringify(next);
    await replace(index, bytes);
    // The main index is committed. A failed mirror must never roll back its blobs.
    await replace(backup, bytes).catch(() => {});
    const keep = new Set(next.map(r => r.id));
    for (const { id } of previous) if (!keep.has(id)) await unlink(join(folder, id)).catch(() => {});
  }
  async function content(id) {
    if (!valid.test(id)) throw Error('Invalid version');
    const bytes = await read(join(folder, id));
    if (!id.startsWith(digest(bytes))) throw Error('Corrupt version');
    return bytes;
  }
  async function save(path, bytes, name = '') {
    if (!bytes?.length || bytes.length > 8 * MiB) throw Error('Snapshot size limit');
    await mkdir(folder, { recursive: true, mode: 0o700 });
    if (await realpath(folder) !== folder) throw Error('Invalid version directory');
    const id = digest(bytes) + extname(path).toLowerCase();
    if (!valid.test(id)) throw Error('Invalid extension');
    const previous = await rows();
    const old = previous.find(r => r.path === path && r.id === id);
    if (old) {
      await content(id);
      if (name && name !== old.name && !(old.name && name === 'Before restore'))
        await commit(previous.map(r => r === old ? { ...r, name } : r), previous);
      return;
    }
    const item = { path, id, name, time: Date.now(), size: bytes.length };
    const next = [item, ...previous];
    const evict = predicate => {
      const i = next.findLastIndex(r => r !== item && !r.name && predicate(r));
      if (i < 0) throw Error('History full. Remove saved versions first.');
      next.splice(i, 1);
    };
    while (next.filter(r => r.path === path).length > 30) evict(r => r.path === path);
    while (next.length > 500 || size(next) > 128 * MiB) evict(() => true);
    let total = size(next);
    for (const key of await readdir(root)) {
      if (key === project || !/^[a-f\d]{16}$/.test(key)) continue;
      try {
        total += size(await load(join(root, key, 'index.json')).catch(() => load(join(root, key, 'index.backup.json'))));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    if (total > 512 * MiB) throw Error('Local history full');
    const dest = join(folder, id);
    try {
      await writeFile(dest, bytes, { flag: 'wx', flush: true });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      await content(id);
    }
    try {
      await commit(next, previous);
    } catch (error) {
      if (!previous.some(row => row.id === id)) await unlink(dest).catch(() => {});
      throw error;
    }
  }
  return {
    save, content,
    async list(path) {
      return (await rows()).filter(r => r.path === path).map(r => ({ ...r, source: join(folder, r.id) }));
    },
    async update(path, id, name) {
      const previous = await rows();
      const row = previous.find(r => r.path === path && r.id === id);
      if (!row) throw Error('Version unavailable');
      if (row.name === name) return;
      const next = name === null ? previous.filter(r => r !== row) :
        previous.map(r => r === row ? { ...r, name } : r);
      await commit(next, previous);
    },
    async move(moves) {
      const previous = await rows();
      let changed = false;
      for (const row of previous) {
        const pair = moves.find(([from]) => row.path === from || row.path.startsWith(from + '/'));
        if (!pair) continue;
        changed = true;
        row.path = pair[1] + row.path.slice(pair[0].length);
      }
      if (changed) {
        const unique = new Map();
        for (const row of previous) {
          const key = row.path + '\0' + row.id;
          if (!unique.has(key) || (row.name && !unique.get(key).name)) unique.set(key,row);
        }
        await commit([...unique.values()], previous);
      }
    }
  };
}

export function historyHandler(store, { files, base, readVersion, writeAsset, receipt, serveAsset, readJSON, conflict }) {
  const route = base + 'versions';
  const describe = row => ({
    ...row, url: route + '/' + row.id + '?saved', format: extname(row.path).slice(1).toLowerCase()
  });
  return async (req, res, path) => {
    if (req.method === 'GET' && path.startsWith(route + '/')) {
      const id = path.slice(route.length + 1);
      if (!valid.test(id)) throw conflict();
      const file = describe({ id, path: id });
      return serveAsset(req, res, file, path, await store.content(id));
    }
    if (req.method !== 'POST' || path !== route) return res.writeHead(404).end();
    const item = await readJSON(req, res);
    if (res.writableEnded) return;
    const file = files.get(item?.path);
    if (!file || file.url !== item.url || file.path.startsWith('.trash/') || file.format === 'md') throw conflict();
    const { action, id } = item;
    const name = String(item.name ?? '').trim().slice(0, 80);
    const directory = file.path.slice(0, -file.name.length).replace(/\/$/, '');
    const snapshot = async label => {
      const bytes = await readVersion(file, async handle => {
        if ((await handle.stat()).size > 8 * MiB) return;
        return handle.readFile();
      });
      if (!bytes?.length || !(await readVersion(file))) throw conflict();
      await store.save(file.path, bytes, label);
    };
    // The server serializes all workspace writes, including version requests.
    if (action === 'save') await snapshot(name);
    else if (action !== 'list') {
      const saved = (await store.list(file.path)).find(r => r.id === id);
      if (!saved) throw conflict();
      if (action === 'rename' || action === 'delete') {
        await store.update(file.path, id, action === 'delete' ? null : name);
      } else if (action === 'restore' || action === 'variant') {
        const bytes = await store.content(id);
        const replace = action === 'restore';
        if (replace) await snapshot('Before restore');
        const target = await writeAsset(directory, file.name, bytes, replace ? file : null);
        await receipt(res, [target]);
        return res.end(JSON.stringify(target));
      } else throw conflict();
    }
    res.end(JSON.stringify((await store.list(file.path)).map(describe)));
  };
}
