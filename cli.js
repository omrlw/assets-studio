#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';

const usage = 'Usage: assets-studio [folder] [--no-open]\nDefault folder: ./assets/studio';
try {
  const { values, positionals } = parseArgs({
    options: { 'no-open': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
    allowPositionals: true
  });
  if (values.help) {
    console.log(usage);
    process.exit(0);
  }
  if (positionals.length > 1 || positionals[0] === '') throw Error(usage);

  // Pass the project-relative folder to the same entry point as node server.js.
  process.argv[2] = positionals[0] ?? 'assets/studio';
  const { url } = await import('./server.js');
  if (!values['no-open']) {
    const [command, ...args] = process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler']
      : [process.platform === 'darwin' ? 'open' : 'xdg-open'];
    const browser = spawn(command, [...args, url], { stdio: 'ignore', windowsHide: true, detached: true });
    const fallback = () => console.warn('Open the URL above in your browser.');
    browser.on('error', fallback);
    browser.on('exit', code => { if (code) fallback(); });
    browser.unref();
  }
} catch (error) {
  console.error('Assets Studio · ' + error.message);
  process.exit(1);
}
