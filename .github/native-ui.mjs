// Exercise the packaged native bridge, including EOF cleanup, without opening a browser.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

test('native panel starts and handles live, paused and restore', {timeout: 20000}, async t => {
  const mac = process.platform === 'darwin';
  const args = mac ? ['-l', 'JavaScript', 'desktop/mac.js'] : ['desktop/linux.py'];
  const panel = spawn(mac ? 'osascript' : '/usr/bin/python3',
    [...args, '/tmp/Studio', resolve('desktop/Welcome.png'), '1'], {stdio:['pipe','pipe','inherit']});
  t.after(() => panel.kill());
  const exit = once(panel, 'exit');
  const lines = createInterface({input: panel.stdout});
  assert.deepEqual(await Promise.race([once(lines, 'line'), exit]), ['ready']);
  panel.stdin.write('http://127.0.0.1:1234/\npaused\nshow\n');
  await new Promise(resolve => setTimeout(resolve, 800));
  assert.equal(panel.exitCode, null);
  panel.stdin.end();
  assert.equal((await exit)[0], 0);
});
