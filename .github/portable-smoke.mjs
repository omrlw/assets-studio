// Native smoke test in the macOS and Linux jobs. No GUI, browser or project installation.
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { mkdtemp, mkdir, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('portable app runs from an extracted directory and serves the canvas', { timeout: 30000 }, async t => {
  const mac = process.platform === 'darwin';
  const ext = mac ? 'zip' : 'tar.gz';
  const archive = resolve('dist', 'OpenCanvas-' + (mac ? 'macos' : 'linux') + '-' + process.arch + '.' + ext);
  const root = await mkdtemp(join(tmpdir(), 'canvas-package-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = join(root, 'Proyecto de diseño');
  await mkdir(project);
  execFileSync(mac ? 'unzip' : 'tar', [mac ? '-q' : '-xzf', archive], { cwd: root });
  const launcher = mac ? 'Open Canvas.app/Contents/MacOS/OpenCanvas' : 'Open Canvas/open-canvas';
  const app = spawn(join(root, launcher), [project, '--no-open'], { cwd: project, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => { if (app.exitCode === null) app.kill(); });
  const exit = once(app, 'exit');
  const output = createInterface({ input: app.stdout });
  const [line] = await Promise.race([once(output, 'line'), exit]);
  assert.match(line, /^Open Canvas · http:\/\/127\.0\.0\.1:\d+\/open-canvas\/[a-f0-9]+\/$/);
  const url = line.split(' ').at(-1);
  for (const file of ['', 'studio.js', 'welcome.svg']) assert.equal((await fetch(url + file)).status, 200);
  assert.deepEqual((await readdir(project)).sort(), ['AGENTS.md', 'assets']);
  app.kill('SIGTERM');
  assert.equal((await exit)[0], 0);
});
