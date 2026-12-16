import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

async function directory(path) {
  try {
    if (!(await lstat(path)).isDirectory()) throw Error('Expected a local directory at ' + path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

// Existing projects keep their instructions and layout. Never follow a linked assets folder.
export async function openProject(path) {
  const root = await realpath(path);
  if (!await directory(root)) throw Error('Project folder unavailable');
  if (basename(root).toLowerCase() === 'assets') return { directory: root, prefix: './' };
  let prefix = 'assets/';
  const legacy = join(root, 'assets-studio');
  if (!await directory(join(root, 'assets')) && await directory(legacy) && await directory(join(legacy, 'assets'))) {
    prefix = 'assets-studio/assets/';
  }
  const designs = join(root, prefix.slice(0, -1));
  await mkdir(designs, { recursive: true });
  if (await realpath(designs) !== designs) {
    throw Error('Select the design folder directly');
  }
  if (prefix === 'assets/') {
    const rules = await readFile(join(import.meta.dirname, '..', 'AGENTS.md'));
    try {
      await writeFile(join(root, 'AGENTS.md'), rules, { flag: 'wx' });
    } catch (error) {
      if (!['EEXIST', 'EACCES', 'EPERM', 'EROFS'].includes(error.code)) throw error;
    }
  }
  return { directory: designs, prefix };
}
