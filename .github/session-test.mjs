import { desktop } from '../desktop/session.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { createInterface } from 'node:readline';

test('desktop owns one project across hide, reopen, pause, resume and quit', {timeout: 15000}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'oc-ui-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const ui = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), kill() { this.stdout.end(); }
  });
  const lines = createInterface({input: ui.stdin})[Symbol.asyncIterator]();
  const read = async () => (await lines.next()).value;
  const send = command => ui.stdout.write(command + '\n');
  const urls = [];
  const start = () => desktop(async () => ({path: root}), url => urls.push(url), assert.fail, root, () => ui);
  const running = start();
  try {
    send('ready');
    const live = await read();
    assert.equal((await fetch(live)).status, 200);
    send('seen');
    await start();
    assert.equal(await read(), 'show');
    assert.deepEqual(urls, [live]);
    send('pause');
    assert.equal(await read(), 'paused');
    await assert.rejects(fetch(live));
    send('resume');
    const next = await read();
    assert.equal((await fetch(next)).status, 200);
    send('open');
    send('quit');
    await running;
    await access(join(root, 'background-seen'));
    assert.deepEqual(urls, [live, next]);
    await assert.rejects(fetch(next));
  } finally {
    ui.stdout.end();
    await running;
  }
});
