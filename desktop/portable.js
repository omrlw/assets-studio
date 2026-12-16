// Packaged Unix desktops use the system folder chooser and the existing browser.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { openProject } from '../src/project.js';
import { startCanvas } from '../src/core.js';

const run = promisify(execFile);
const mac = process.platform === 'darwin';
const choose = 'Choose a project folder';
const stop = 'Stop Open Canvas';
const apple = (source, ...args) => run('/usr/bin/osascript', ['-e', source, ...args]);
const picker = mac
  ? [['/usr/bin/osascript', '-e', 'POSIX path of (choose folder with prompt "Choose an Open Canvas project")']]
  : [['zenity', '--file-selection', '--directory', '--title=' + choose],
     ['kdialog', '--title', choose, '--getexistingdirectory', process.env.HOME || '/']];

async function selectFolder() {
  for (const [app, ...args] of picker) {
    if (!mac && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) break;
    try {
      const { stdout } = await run(app, args);
      return { path: stdout.replace(/\n$/, ''), app };
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      if (error.code === 1 && (!mac || error.stderr?.includes('(-128)'))) return {}; // User cancelled.
      throw error;
    }
  }
  if (!process.stdin.isTTY) throw Error('Use ./open-canvas "/path/to/project" in a terminal.');
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try { return { path: await terminal.question('Project folder (absolute path) > ') }; }
  finally { terminal.close(); }
}

async function monitor(app, url, message) {
  if (mac) {
    // Pass data as an argument so paths and error messages never become AppleScript.
    await apple(`on run argv
      set linkText to item 1 of argv
      repeat
        set resultButton to button returned of (display dialog (item 2 of argv) with title "Open Canvas" buttons {"Copy link", "Stop"} default button "Copy link")
        if resultButton is "Stop" then exit repeat
        set the clipboard to linkText
      end repeat
    end run`, url, message);
  } else if (app === 'zenity') {
    await run(app, ['--info', '--no-markup', '--title=Open Canvas', '--ok-label=' + stop, '--text=' + message]);
  } else if (app === 'kdialog') {
    await run(app, ['--title', 'Open Canvas', '--msgbox', message, '--ok-label', stop]);
  }
}

async function launch() {
  const folder = process.argv[2];
  const { path, app } = folder && !folder.startsWith('-psn_') ? { path: folder } : await selectFolder();
  if (!path) return;
  const project = await openProject(path);
  const canvas = await startCanvas(project);
  const url = canvas.url;
  console.log('Open Canvas · ' + url);
  if (process.argv[3] !== '--no-open') {
    run(mac ? '/usr/bin/open' : 'xdg-open', [url]).catch(() => console.warn('Open the local link in your browser.'));
  }
  if (!app) {
    console.log('Press Ctrl+C to stop.');
    process.once('SIGINT', canvas.close);
    process.once('SIGTERM', canvas.close);
    return;
  }
  try {
    await monitor(app, url, 'Your canvas is live on this computer.\n\n' + url +
      '\n\nOpen the same folder in your AI agent. Keep this window open while you work.');
  } catch (error) {
    if (error.code !== 1) throw error;
  } finally { canvas.close(); }
}

launch().catch(async error => {
  console.error(error.message);
  process.exitCode = 1;
  if (mac) await apple('on run argv\ndisplay alert "Open Canvas" message (item 1 of argv)\nend run', error.message).catch(() => {});
  else if (!process.stderr.isTTY) await run('zenity', ['--error', '--no-markup', '--text=' + error.message])
    .catch(() => run('kdialog', ['--error', error.message])).catch(() => {});
});
