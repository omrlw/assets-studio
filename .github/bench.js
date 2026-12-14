import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, cp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';

if (process.send) {
  process.on('message', () => process.send({ ...process.cpuUsage(), rss: process.memoryUsage.rss() }));
  await import('../server.js');
} else {
  const root = await mkdtemp(join(tmpdir(), 'canvas-bench-'));
  try {
    await cp('assets', root, { recursive: true, filter: path => basename(path) !== '.trash' });
    const page = join(root, 'long.html');
    const source = '<title>Long</title><style>section{height:100vh}</style>' + '<section>Full screen</section>'.repeat(200);
    await writeFile(page, source);
    for (let i = 0; i < 3; i++) await measure(root, page, source);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
}

async function measure(root, page, source) {
  const start = performance.now();
  const child = fork(import.meta.filename, [root, '--no-open'], {
    env: { ...process.env, OPEN_CANVAS_PORT: '0', ASSETS_STUDIO_PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit', 'ipc']
  });
  const sample = async () => {
    child.send('sample');
    return (await once(child, 'message'))[0];
  };
  try {
    const output = createInterface({ input: child.stdout });
    let base;
    for await (const line of output) {
      base = line.match(/http:\/\/127\.0\.0\.1:\d+\/\S+/)?.[0];
      if (base) break;
    }
    assert(base);
    const startupMs = Math.round(performance.now() - start);
    const response = await fetch(base + 'events', { signal: AbortSignal.timeout(15000) });
    const body = Readable.fromWeb(response.body);
    const lines = createInterface({ input: body });
    const samples = [];
    let saved, count, indexedMs;
    for await (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const { assets, root } = JSON.parse(line.slice(6));
      if (root) {
        count = assets.length;
        indexedMs = Math.round(performance.now() - start);
      } else {
        assert.deepEqual(assets.map(a => a.path), ['long.html']);
        const result = await fetch(new URL(assets[0].url, base));
        assert.equal(await result.text(), source + samples.length);
        samples.push(performance.now() - saved);
        if (samples.length === 10) break;
      }
      saved = performance.now();
      await writeFile(page, source + samples.length);
    }
    assert.equal(samples.length, 10);
    await wait(300);
    const a = await sample();
    await wait(1500);
    const b = await sample();
    body.destroy();
    console.log({ count, startupMs, indexedMs, medianSaveToBytesMs: +samples.sort((a,b) => a-b)[5].toFixed(1),
      rssMiB: +(b.rss / 1048576).toFixed(1), idleCpuMsPer1500: (b.user + b.system - a.user - a.system) / 1000 });
  } finally {
    child.kill();
    await once(child, 'exit');
  }
}
