#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { mkdir, realpath } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { startCanvas } from './core.js';
import { openProject } from './project.js';

const usage = `Open Canvas
  node server.js [design-folder] [--no-open]
  node server.js --project <project-folder>
  node server.js --init
With no arguments, serve the examples in a checkout or open the current project.
--init prepares the current project without starting a server.`;

try {
  const { values, positionals } = parseArgs({
    options: { project: { type: 'string' }, desktop: { type: 'boolean' }, init: { type: 'boolean' },
      'no-open': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
    allowPositionals: true
  });
  if (values.help) {
    console.log(usage);
    process.exit(0);
  }
  if (positionals.length > 1 || positionals[0] === '' || values.project === '' ||
      [values.init, values.project, positionals.length].filter(Boolean).length > 1) throw Error(usage);
  const examples = join(import.meta.dirname, 'assets');
  const folder = positionals[0] ?? (!values.init && !values.project && existsSync(examples) ? examples : null);
  let project;
  if (folder) {
    await mkdir(folder, { recursive: true });
    const directory = await realpath(folder);
    const local = relative(process.cwd(), directory);
    const path = isAbsolute(local) || local.startsWith('..' + sep) || local === '..' ? basename(directory) : local;
    project = { directory, prefix: (path || '.').replaceAll(sep, '/') + '/' };
  } else project = await openProject(values.project ?? '.');
  if (values.init) {
    console.log('Open Canvas ready · ' + project.prefix);
  } else {
    const port = Number(process.env.OPEN_CANVAS_PORT ?? process.env.ASSETS_STUDIO_PORT ?? 59521);
    const canvas = await startCanvas({ ...project, port });
    console.log('Open Canvas · ' + canvas.url);
    if (values.desktop) {
      // A closed pipe also stops the server if the launcher exits unexpectedly.
      process.stdin.resume();
      process.stdin.once('end', canvas.close);
    }
  }
} catch (error) {
  console.error('Open Canvas · ' + error.message);
  process.exitCode = 1;
}
