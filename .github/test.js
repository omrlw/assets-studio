import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';

test('install the packed viewer, reopen it locally and preserve project files', { timeout: 45000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'studio-'));
  const cwd = join(root, 'Desktop', 'landing');
  mkdirSync(cwd, { recursive: true });
  const children = [];
  t.after(async () => {
    for (const child of children) {
      if (child.exitCode !== null || child.signalCode) continue;
      const done = once(child, 'exit');
      child.kill();
      await done;
    }
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const npm = process.env.npm_execpath;
  const archive = execFileSync(process.execPath, [npm, 'pack', '--silent', '--pack-destination', root], { encoding: 'utf8' }).trim();
  execFileSync('tar', ['-xzf', join(root, archive), '-C', root]);
  const pkg = join(root, 'package');
  assert.deepEqual(readdirSync(pkg).sort(), [
    'AGENTS.md', 'LICENSE', 'README.md', 'index.html', 'package.json', 'server.js',
    'studio.css', 'studio.js', 'svg-export.js', 'zip.js'
  ]);

  const bin = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).bin['assets-studio'];
  const entry = join(pkg, bin);
  const run = (...args) => execFileSync(process.execPath, [entry, ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });
  assert.match(run('--help'), /Default folder: assets-studio\/assets/);
  assert.deepEqual(readdirSync(cwd), []);

  async function start(cwd, command, ...args) {
    const child = spawn(process.execPath, [command, '--no-open', ...args], { cwd, stdio: ['ignore', 'pipe', 'inherit'] });
    children.push(child);
    for await (const line of createInterface({ input: child.stdout })) {
      const url = line.match(/http:\/\/127\.0\.0\.1:\d+\/assets-studio\//)?.[0];
      if (url) return url;
    }
    assert.fail('Server exited without a URL');
  }

  const studio = join(cwd, 'assets-studio');
  const designs = join(studio, 'assets');
  writeFileSync(join(cwd, 'AGENTS.md'), 'Landing rules');
  writeFileSync(join(cwd, 'package.json'), '{"type":"commonjs"}');
  run('--init');
  assert.deepEqual(readdirSync(cwd).sort(), ['AGENTS.md', 'assets-studio', 'package.json']);
  assert.equal(readFileSync(join(cwd, 'AGENTS.md'), 'utf8'), 'Landing rules');
  assert.equal(readFileSync(join(cwd, 'package.json'), 'utf8'), '{"type":"commonjs"}');
  assert.deepEqual(readdirSync(designs), []);
  assert.deepEqual(readFileSync(join(studio, 'AGENTS.md')), readFileSync(join(pkg, 'AGENTS.md')));
  writeFileSync(join(studio, 'AGENTS.md'), 'Local design rules');
  const base = await start(cwd, 'assets-studio');
  for (const page of ['', 'studio.css', 'studio.js', 'svg-export.js', 'zip.js']) {
    assert.equal((await fetch(base + page)).status, 200);
  }
  const stream = await fetch(base + 'events', { signal: AbortSignal.timeout(15000) });
  const body = Readable.fromWeb(stream.body);
  const lines = createInterface({ input: body });
  const file = join(designs, 'demo.svg');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><title>Wave</title></svg>';
  for await (const line of lines) {
    if (!line.startsWith('data: ')) continue;
    const { assets, root } = JSON.parse(line.slice(6));
    if (root) {
      assert.equal(root, 'assets-studio/assets/');
      assert.deepEqual(assets, []);
      writeFileSync(file, svg);
    } else if (assets.length) {
      assert.equal(assets[0].title, 'Wave');
      const url = new URL(assets[0].url, base);
      assert.equal(await (await fetch(url)).text(), svg);
      const moved = await fetch(url, { method: 'DELETE', headers: { Origin: url.origin } });
      assert.equal(moved.status, 204);
      assert.equal(readFileSync(join(designs, '.trash/demo.svg'), 'utf8'), svg);
      body.destroy();
      break;
    }
  }
  const custom = join(cwd, 'custom folder');
  mkdirSync(custom);
  writeFileSync(join(custom, 'existing.svg'), svg);
  const other = await start(cwd, entry, 'custom folder');
  assert.notEqual(base, other);
  assert.deepEqual(readdirSync(custom), ['existing.svg']);
  assert.equal(readFileSync(join(custom, 'existing.svg'), 'utf8'), svg);
  writeFileSync(file, svg);
  run('--init');
  assert.equal(readFileSync(file, 'utf8'), svg);
  assert.equal(readFileSync(join(studio, 'AGENTS.md'), 'utf8'), 'Local design rules');
  writeFileSync(join(studio, 'server.js'), 'Unrelated server');
  assert.throws(() => run('--init'), /Keeping existing/);
  assert.equal(readFileSync(join(studio, 'server.js'), 'utf8'), 'Unrelated server');

  const fresh = join(root, 'new project');
  mkdirSync(fresh);
  await start(fresh, entry);
  assert.deepEqual(readdirSync(fresh), ['assets-studio']);
  assert.deepEqual(readdirSync(join(fresh, 'assets-studio/assets')), []);
  assert.deepEqual(readFileSync(join(fresh, 'assets-studio/AGENTS.md')), readFileSync(join(pkg, 'AGENTS.md')));
});
