import { fileURLToPath } from 'node:url';
import { desktop } from './session.js';
// Packaged Unix desktops use the system folder chooser and the existing browser.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { openProject } from '../src/project.js';
import { startCanvas } from '../src/core.js';

const run = promisify(execFile);
const mac = process.platform === 'darwin';
const choose = 'Choose a project folder';
const stop = 'Quit';
const apple = (source, ...args) => run('/usr/bin/osascript', ['-e', source, ...args]);
const picker = mac
  ? [['/usr/bin/osascript', '-e', 'POSIX path of (choose folder with prompt "Choose an Open Canvas project")']]
  : [['python3', fileURLToPath(new URL('./linux.py', import.meta.url)), '--choose'],
     ['zenity', '--file-selection', '--directory', '--title=' + choose],
     ['kdialog', '--title', choose, '--getexistingdirectory', process.env.HOME || '/']];

async function selectFolder() {
  for (const [app, ...args] of picker) {
    if (!mac && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) break;
    try {
      const { stdout } = await run(app, args);
      return { path: stdout.replace(/\n$/, ''), app };
    } catch (error) {
      if (error.stderr?.includes('Traceback') || error.code === 'ENOENT' || (app === 'python3' && error.code !== 1)) continue;
      if (error.code === 1 && (!mac || error.stderr?.includes('(-128)'))) return {}; // User cancelled.
      throw error;
    }
  }
  if (!process.stdin.isTTY) throw Error('Use ./open-canvas "/path/to/project" in a terminal.');
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try { return { path: await terminal.question('Project folder (absolute path) > ') }; }
  finally { terminal.close(); }
}

async function monitor(app, url, path) {
  const action = url ? 'Pause' : 'Resume';
  const state = url ? 'Live on this computer' : 'Paused';
  const message = state + '\n' + path + '\n\n' + (url
    ? url + '\n\nLaunch Open Canvas again to restore.'
    : 'The local server is off. Resume to preview the latest files in this folder.');
  if (mac) {
    // Keep paths and URLs in arguments, separate from the AppleScript source.
    const result = await apple(`on run argv
      set labels to {"Quit", item 2 of argv}
      if item 3 of argv is not "" then set end of labels to "Hide"
      return button returned of (display dialog (item 1 of argv) with title "Open Canvas" buttons labels default button (item 2 of labels))
    end run`, message, action, url).catch(error => {
      if (error.code === 1 && error.stderr?.includes('(-128)')) return null;
      throw error;
    });
    if (url && (!result || result.stdout.trim() === 'Hide')) return 'hide';
    return result?.stdout.trim() === action;
  }
  try {
    if (app !== 'kdialog') {
      const result = await run('zenity', [...(url ? ['--extra-button=Quit'] : []), '--question', '--no-markup', '--title=Open Canvas', '--ok-label=' + action,
        '--cancel-label=' + (url ? 'Hide' : stop), '--text=' + message]);
      if (result.stdout.trim() === 'Quit') return false;
    } else {
      await run(app, ['--title', 'Open Canvas', '--yes-label', action, '--no-label', stop,
        ...(url ? ['--cancel-label', 'Hide', '--yesnocancel'] : ['--yesno']), message.replaceAll('&', '&amp;').replaceAll('<', '&lt;')]);
    }
    return true;
  } catch (error) {
    if (error.code === 2 && app === 'kdialog' && url) return 'hide';
    if (error.stdout?.trim() === 'Quit') return false;
    if (error.code === 1) return url && app !== 'kdialog' ? 'hide' : false;
    throw error;
  }
}

async function launch() {
  const folder = process.argv[2];
  const browse = url => run(mac ? '/usr/bin/open' : 'xdg-open', [url])
    .catch(() => console.warn('Open the local link in your browser.'));
  if (!folder || folder.startsWith('-psn_')) {
    if (mac || process.env.DISPLAY || process.env.WAYLAND_DISPLAY) return desktop(selectFolder, browse, monitor);
  }
  const canvas = await startCanvas(await openProject(folder || (await selectFolder()).path));
  console.log('Open Canvas · ' + canvas.url);
  if (process.argv[3] !== '--no-open') browse(canvas.url);
  console.log('Press Ctrl+C to stop.');
  process.once('SIGINT', canvas.close);
  process.once('SIGTERM', canvas.close);
}

launch().catch(async error => {
  console.error(error.message);
  process.exitCode = 1;
  if (mac) await apple('on run argv\ndisplay alert "Open Canvas" message (item 1 of argv)\nend run', error.message).catch(() => {});
  else if (!process.stderr.isTTY) await run('zenity', ['--error', '--no-markup', '--text=' + error.message])
    .catch(() => run('kdialog', ['--error', error.message])).catch(() => {});
});
