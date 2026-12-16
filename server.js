#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { mkdir, realpath } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { spawn } from 'node:child_process';
import { openProject } from './src/project.js';

const usage = `Open Canvas
  open-canvas [design-folder] [--no-open]
  open-canvas --project <project-folder>
  open-canvas --init | --prompt
With no arguments, open the current project or the examples in a source checkout.
--no-open  Print the viewer URL without opening a browser.
--init     Prepare the project and exit.
--prompt   Prepare the project, print a starter prompt for your agent and exit.`;

function openBrowser(url) {
  const [command, ...args] = process.platform === 'win32'
    ? [join(process.env.SystemRoot, 'System32', 'rundll32.exe'), 'url.dll,FileProtocolHandler']
    : [process.platform === 'darwin' ? 'open' : 'xdg-open'];
  const browser = spawn(command, [...args, url], { stdio: 'ignore', windowsHide: true });
  browser.on('error', () => console.warn('Open the URL above in your browser.'));
  browser.unref();
}

try {
  const { values, positionals } = parseArgs({
    options: { project: { type: 'string' }, desktop: { type: 'boolean' }, init: { type: 'boolean' },
      prompt: { type: 'boolean' }, 'no-open': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
    allowPositionals: true
  });
  if (values.help) {
    console.log(usage);
    process.exit(0);
  }
  if (positionals.length > 1 || positionals[0] === '' || values.project === '' ||
      [values.init, values.prompt, values.project, positionals.length].filter(Boolean).length > 1) throw Error(usage);
  const examples = join(import.meta.dirname, 'assets');
  const checkout = existsSync(examples);
  const folder = positionals[0] ?? (!values.init && !values.prompt && !values.project && checkout ? examples : null);
  let project;
  if (folder) {
    await mkdir(folder, { recursive: true });
    const directory = await realpath(folder);
    const local = relative(process.cwd(), directory);
    const path = isAbsolute(local) || local.startsWith('..' + sep) || local === '..' ? basename(directory) : local;
    project = { directory, prefix: (path || '.').replaceAll(sep, '/') + '/' };
  } else project = await openProject(values.project ?? '.');
  if (values.prompt) {
    const { examplePrompt } = await import('./src/context.js');
    console.log(examplePrompt(project.prefix));
  } else if (values.init) {
    console.log('Open Canvas ready · ' + project.prefix);
  } else {
    const { startCanvas } = await import('./src/core.js');
    const port = Number(process.env.OPEN_CANVAS_PORT ?? process.env.ASSETS_STUDIO_PORT ?? 59521);
    const canvas = await startCanvas({ ...project, port });
    console.log('Open Canvas · ' + canvas.url);
    if (values.desktop) {
      // A closed pipe also stops the server if the launcher exits unexpectedly.
      process.stdin.resume();
      process.stdin.once('end', canvas.close);
    } else if (process.stdout.isTTY && !checkout && !values['no-open']) openBrowser(canvas.url);
  }
} catch (error) {
  console.error('Open Canvas · ' + error.message);
  process.exitCode = 1;
}
