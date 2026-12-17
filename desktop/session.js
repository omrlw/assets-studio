import { createServer, connect } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, unlink, writeFile, access, lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { openProject } from '../src/project.js';
import { startCanvas } from '../src/core.js';

// Only the graphical launcher owns this socket. Explicit terminal projects stay independent.
export async function desktop(select, browse, fallback, root = join(homedir(), '.open-canvas'), launchUI = spawn) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const socket = process.platform === 'win32' ? '\\\\.\\pipe\\canvas-' + process.pid : join(root, 'desktop.sock');
  const notice = join(root, 'background-seen');
  let show = () => {};
  const owner = createServer(peer => { peer.on('error', () => {}); peer.end(); show(); });
  try {
    owner.listen(socket);
    await once(owner, 'listening');
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    const peer = connect(socket);
    try { await once(peer, 'connect'); peer.end(); return; }
    catch (failure) {
      if (failure.code !== 'ECONNREFUSED') throw failure;
      if (!(await lstat(socket)).isSocket()) throw failure;
      await unlink(socket);
      owner.listen(socket);
      await once(owner, 'listening');
    }
  }
  let canvas, ui, ending = false;
  function quit() {
    ending = true;
    canvas?.close();
    canvas = null;
    ui?.kill();
    owner.close();
  }
  process.once('SIGTERM', quit);
  process.once('SIGINT', quit);
  try {
    const { path, app } = await select();
    if (!path || ending) return;
    const start = async () => startCanvas(await openProject(path));
    canvas = await start();
    if (ending) return;
    browse(canvas.url);
    const mac = process.platform === 'darwin';
    const file = name => fileURLToPath(new URL(name, import.meta.url));
    const first = await access(notice).then(() => '0', () => '1');
    if (ending) return;
    const args = mac ? ['-l', 'JavaScript', file('mac.js')] : [file('linux.py')];
    ui = launchUI(mac ? '/usr/bin/osascript' : 'python3', [...args, path, file('Canvas.png'), first],
      { stdio: ['pipe', 'pipe', 'inherit'] });
    ui.stdin.on('error', () => {});
    const done = once(ui, 'close').catch(() => []);
    const send = value => ui.stdin.write(value + '\n');
    show = () => send('show');
    let ready = false;
    for await (const command of createInterface({ input: ui.stdout })) {
      if (ending || command === 'quit') return;
      if (command === 'ready') ready = true;
      else if (command === 'seen') { await writeFile(notice, '').catch(() => {}); continue; }
      else if (command === 'open') { if (canvas) browse(canvas.url); continue; }
      else if (command === 'pause' && canvas) { canvas.close(); canvas = null; }
      else if (command === 'resume' && !canvas) canvas = await start();
      else continue;
      send(canvas?.url || 'paused');
    }
    const [code] = await done;
    if (ending || (ready && code === 0)) return;
    // Older desktops may only have Zenity or KDialog.
    if (!canvas) return;
    for (;;) {
      let wake;
      const restored = new Promise(resolve => { wake = resolve; });
      show = wake;
      const action = await fallback(app, canvas.url, path);
      if (ending) return;
      if (action === 'hide') { await restored; continue; }
      if (!action) return;
      canvas.close();
      canvas = null;
      if (!await fallback(app, '', path)) return;
      if (ending) return;
      canvas = await start();
      if (ending) return;
      browse(canvas.url);
    }
  } finally {
    process.removeListener('SIGTERM', quit);
    process.removeListener('SIGINT', quit);
    quit();
  }
}
