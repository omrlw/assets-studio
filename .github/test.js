import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';

test('packed CLI runs outside the project it watches', { timeout: 45000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'studio-'));
  const cwd = join(root, 'my project');
  mkdirSync(cwd);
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
    'LICENSE', 'README.md', 'index.html', 'package.json', 'server.js',
    'studio.css', 'studio.js', 'svg-export.js', 'zip.js'
  ]);

  const bin = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).bin['assets-studio'];
  const entry = join(pkg, bin);
  assert.match(execFileSync(process.execPath, [entry, '--help'], { cwd, encoding: 'utf8' }), /Default folder: \.\/assets\/studio/);
  assert.deepEqual(readdirSync(cwd), []);

  async function start(args) {
    const child = spawn(process.execPath, [entry, '--no-open', ...args], { cwd, stdio: ['ignore', 'pipe', 'inherit'] });
    children.push(child);
    for await (const line of createInterface({ input: child.stdout })) {
      const url = line.match(/http:\/\/127\.0\.0\.1:\d+\/assets-studio\//)?.[0];
      if (url) return url;
    }
    assert.fail('Server exited without a URL');
  }

  const base = await start([]);
  assert.deepEqual(readdirSync(cwd), ['assets']);
  assert.deepEqual(readdirSync(join(cwd, 'assets')), ['studio']);
  for (const page of ['', 'studio.css', 'studio.js', 'svg-export.js', 'zip.js']) {
    assert.equal((await fetch(base + page)).status, 200);
  }
  const stream = await fetch(base + 'events', { signal: AbortSignal.timeout(15000) });
  const body = Readable.fromWeb(stream.body);
  const lines = createInterface({ input: body });
  const file = join(cwd, 'assets/studio/demo.svg');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><title>Wave</title></svg>';
  for await (const line of lines) {
    if (!line.startsWith('data: ')) continue;
    const { assets, root } = JSON.parse(line.slice(6));
    if (root) {
      assert.equal(root, 'assets/studio/');
      assert.deepEqual(assets, []);
      writeFileSync(file, svg);
    } else if (assets.length) {
      assert.equal(assets[0].title, 'Wave');
      const url = new URL(assets[0].url, base);
      assert.equal(await (await fetch(url)).text(), svg);
      const moved = await fetch(url, { method: 'DELETE', headers: { Origin: url.origin } });
      assert.equal(moved.status, 204);
      assert.equal(readFileSync(join(cwd, 'assets/studio/.trash/demo.svg'), 'utf8'), svg);
      body.destroy();
      break;
    }
  }
  const custom = join(cwd, 'custom folder');
  mkdirSync(custom);
  writeFileSync(join(custom, 'existing.svg'), svg);
  const other = await start(['custom folder']);
  assert.notEqual(base, other);
  assert.deepEqual(readdirSync(custom), ['existing.svg']);
  assert.equal(readFileSync(join(custom, 'existing.svg'), 'utf8'), svg);
});
