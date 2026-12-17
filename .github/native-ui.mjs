import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

// Drive the native controls on the UI thread, without Accessibility permissions.
test('native panel opens, copies, hides, restores, pauses and resumes', {timeout: 20000}, async t => {
  const mac = process.platform === 'darwin';
  const file = mac ? 'mac.js' : 'linux.py';
  const root = await mkdtemp(join(tmpdir(), 'panel-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const source = await readFile('desktop/' + file, 'utf8');
  const script = join(root, file);
  await writeFile(script, mac ? source.replace('  const app =', '  console.log("Initializing AppKit"); const app =')
    .replace('  app.run;', '  console.log("Starting AppKit"); app.run;')
    .replace('    const data = input.availableData;', '    console.log("Reading pipe"); const data = input.availableData;')
    .replace("if (line === 'show')", `
      if (line === 'exercise') {
        copyButton.performClick(null);
        if (ObjC.unwrap($.NSPasteboard.generalPasteboard.stringForType($.NSPasteboardTypeString)) !== link) throw Error('copy');
        openButton.performClick(null);
        window.performClose(null);
        return;
      }
      if (line === 'toggle') {
        if (!window.visible || openButton.hidden === !!link) throw Error('visibility');
        toggleButton.performClick(null);
        return;
      }
      if (line === 'show')`) :
    source.replace('        if message == "show":', `        if message == "exercise":
            duplicate.clicked()
            assert Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).wait_for_text() == link
            primary.clicked()
            window.close()
            continue
        if message == "toggle":
            assert window.get_visible() and primary.get_visible() == bool(link)
            pause.clicked()
            continue
        if message == "show":`));
  const args = mac ? ['-l', 'JavaScript', script] : [script];
  const panel = spawn(mac ? 'osascript' : '/usr/bin/python3',
    [...args, '/tmp/Studio', resolve('desktop/Welcome.png'), '1'], {stdio:['pipe','pipe','inherit']});
  t.after(() => panel.kill('SIGKILL'));
  const exit = once(panel, 'exit');
  const lines = createInterface({input: panel.stdout})[Symbol.asyncIterator]();
  async function expect(command) {
    console.log('Waiting for', command);
    assert.equal((await lines.next()).value, command);
  }
  await expect('ready');
  panel.stdin.write('http://127.0.0.1:1234/\nexercise\n');
  await expect('open');
  await expect('seen');
  panel.stdin.write('show\ntoggle\n');
  await expect('pause');
  panel.stdin.write('paused\ntoggle\n');
  await expect('resume');
  panel.stdin.end();
  assert.equal((await exit)[0], 0);
});
