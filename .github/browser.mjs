// Optional browser regression and performance checks. Point PLAYWRIGHT_CORE at an existing installation.
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { startCanvas } from '../src/core.js';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const browser = await chromium.launch(
  process.argv.includes('--hardware') ? { channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] } : {}
);
const cdp = await browser.newBrowserCDPSession();
const cpu = async () => new Map((await cdp.send('SystemInfo.getProcessInfo')).processInfo.map(p => [p.id, p]));
function cpuDelta(start, end, gpu = false) {
  let ms = 0;
  for (const [id, p] of end) {
    if (!start.has(id) || (p.type === 'GPU') !== gpu) continue;
    ms += (p.cpuTime - start.get(id).cpuTime) * 1000;
  }
  return Math.round(ms);
}
// Optional native counter for hardware-backed Chromium. Exclude other applications.
async function gpuSample() {
  if (process.platform !== 'win32') return;
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
  const pids = processInfo.map(p => p.id).join('|');
  const command = String.raw`$samples=(Get-Counter '\GPU Engine(*)\Utilization Percentage' -SampleInterval 1 -MaxSamples 2 -ErrorAction SilentlyContinue).CounterSamples
    $samples | Where-Object { $_.InstanceName -match '^pid_(${pids})_' } | Select-Object -ExpandProperty CookedValue | ConvertTo-Json -Compress`;
  try {
    const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-Command', command], {
      windowsHide: true,
      timeout: 9000
    });
    return stdout.trim() ? Number(Math.max(...[JSON.parse(stdout)].flat()).toFixed(2)) : null;
  } catch {
    return null;
  }
}
const cold = process.argv.includes('--cold');
const html =
  '<!doctype html><title>Card</title><style>body{margin:0}.card{background:#ffc;width:240px;height:160px}h1{margin:0}</style><section class="card"><h1>Hello</h1><button>Try</button></section><footer>Outside</footer>';
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><rect id="shape" width="120" height="80" fill="red"/></svg>';
try {
  for (const count of process.argv.includes('--hardware')
    ? [500]
    : process.argv.includes('--lod') ? [100,500,1000]
    : process.argv.includes('--bench')
      ? [10, 50, 100, 500]
      : [cold ? 49 : 20]) {
    const directory = await mkdtemp(join(tmpdir(), 'oc-qa-'));
    const historyRoot = directory + '-history';
    let app;
    try {
      for (let i = 0; i < 5; i++) await mkdir(join(directory, 'F' + i));
      for (let i = 0; i < count; i++) {
        if (cold) {
          const dom = 'document.querySelector("main").innerHTML="<div style=\'background:#176ac9;width:100vw;height:100vh\'></div>"';
          const canvas = '<canvas width="480" height="288"></canvas><script>const c=document.querySelector("canvas").getContext("2d");c.fillStyle="#176ac9";c.fillRect(0,0,480,288)</script>';
          if (i === 48) {
            await writeFile(join(directory,'generated.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120"><rect width="240" height="120" fill="transparent"/><script>document.querySelector("rect").setAttribute("fill","#176ac9")</script></svg>');
            continue;
          }
          if (i === 46) {
            await writeFile(join(directory,'graphics.html'), '<!doctype html><style>body{margin:0}</style><canvas width="480" height="288"></canvas><script>const c=document.querySelector("canvas"),gl=c.getContext("webgl");if(gl){gl.clearColor(23/255,106/255,201/255,1);gl.clear(gl.COLOR_BUFFER_BIT)}else{const ctx=c.getContext("2d");ctx.fillStyle="#176ac9";ctx.fillRect(0,0,480,288)}</script>');
            continue;
          }
          if (i === 47) {
            await writeFile(join(directory,'animated.html'), '<!doctype html><style>body{margin:0}main{background:#176ac9;height:100vh;animation:show 2s both}@keyframes show{0%{opacity:0}60%,100%{opacity:1}}</style><main></main>');
            continue;
          }
          const pattern = i % 7;
          await writeFile(join(directory, i + '.html'), '<!doctype html><title>Generated</title><style>body{margin:0}</style><main></main>' +
            (pattern === 0 ? canvas : (pattern === 1 ? ' '.repeat(17000) : '') +
            '<script>' + (pattern === 2 ? 'setTimeout(()=>{' + dom + '},180)' :
              pattern === 3 ? 'requestAnimationFrame(()=>{' + dom + '})' : dom) + '</script>'));
          continue;
        }
        const svgFile = i % 2;
        await writeFile(join(directory, 'F' + (i % 5), i + (svgFile ? '.svg' : '.html')), svgFile ? svg : html);
      }
      app = await startCanvas({ directory, historyRoot, prefix: 'assets/', port: 0 });
      const page = await browser.newPage({
        viewport: { width: 1360, height: 880 },
        permissions: ['clipboard-read', 'clipboard-write']
      });
      const errors = [];
      page.on('pageerror', e => {
        if (process.argv.includes('--review') && e.message === 'Issue check' && e.stack.includes('/files/F0/0.html?')) return;
        console.error(e);
        errors.push(e);
      });
      page.setDefaultTimeout(5000);
      const started = performance.now();
      if (cold) await page.addInitScript(() => {
        if (top !== self) return;
        const id = location.pathname.split('/')[2];
        localStorage.setItem('view:' + id + '/', JSON.stringify({left:0,top:0,zoom:10,free:false}));
        localStorage.setItem('studio:' + id, JSON.stringify({hidden:true}));
      });
      await page.goto(app.url);
      if (cold) {
        await page.waitForFunction(() => document.querySelectorAll('.art canvas').length === 49, null, {timeout:12000}).catch(async error => {
          console.error(await page.evaluate(() => [...document.querySelectorAll('.tile')].filter(el => !el.art.querySelector('canvas')).map(el =>
            [el.title,el.art.failed,el.art.firstElementChild?.tagName,el.getBoundingClientRect().y,el.getBoundingClientRect().x])));
          throw error;
        });
        const count = await page.locator('.art canvas').evaluateAll(nodes => nodes.filter(el => {
          const [r,g,b,a] = el.getContext('2d').getImageData(el.width/2,el.height/2,1,1).data;
          return r === 23 && g === 106 && b === 201 && a === 255;
        }).length);
        assert.equal(count,49);
        assert.equal(await page.locator('iframe').count(),0);
        assert.deepEqual(errors,[]);
        console.log(count, 'cold previews with the expected pixel');
        await page.close();
        continue;
      }
      const first = page.locator('.tile[title="F0/0.html"]');
      await first.frameLocator('iframe').getByText('Hello').waitFor();
      const ready = Math.round(performance.now() - started);
      await page.waitForTimeout(350);
      if (process.argv.includes('--lod')) {
        const initial = await page.locator('iframe').count();
        await page.keyboard.press('Control+a');
        await page.keyboard.press('Shift+2');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(480);
        const fit = await page.locator('iframe').count();
        await page.keyboard.press('s');
        await page.waitForTimeout(300);
        const select = await page.locator('iframe').count();
        const thumbnails = await page.locator('.art canvas').count();
        console.log({count,ready,initial,fit,select,thumbnails});
        assert(fit <= 7 && select <= 7);
        if (count === 1000) {
          const before = await page.locator('.capture-frame').count();
          assert.equal(before, 0);
          await page.waitForTimeout(400);
          assert.equal(await page.locator('.art canvas').count(), thumbnails);
          await first.locator('.caption').evaluate(el => el.click());
          await page.keyboard.press('Shift+2');
          await first.frameLocator('iframe').getByText('Hello').waitFor();
        } else if (count === 100) assert(thumbnails > 0);
      } else if (process.argv.includes('--bench')) {
        const before = await cpu();
        await page.waitForTimeout(1000);
        const idle = await cpu();
        const start = performance.now();
        await writeFile(join(directory, 'F0/0.html'), html.replace('Hello', 'Changed'));
        await first.frameLocator('iframe').getByText('Changed').waitFor();
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
        const visual = Math.round(performance.now() - start);
        const frames = await page.locator('iframe').count();
        const heap = Math.round((await page.evaluate(() => performance.memory.usedJSHeapSize)) / 1048576);
        const t = performance.now();
        await first.locator('.caption').click();
        const select = Math.round(performance.now() - t);
        const active = await cpu();
        const fps = await page.evaluate(async () => {
          const v = document.querySelector('#viewport'),
            left = v.scrollLeft;
          const start = performance.now();
          for (let i = 0; i < 30; i++) {
            await new Promise(requestAnimationFrame);
            v.scrollLeft = left + Math.sin(i / 5) * 80;
          }
          return Math.round(30000 / (performance.now() - start));
        });
        const end = await cpu();
        console.log({
          count,
          ready,
          visual,
          frames,
          heap,
          select,
          fps,
          idle: cpuDelta(before, idle),
          cpu: cpuDelta(active, end),
          gpuProcess: cpuDelta(active, end, true)
        });
        if (count === 500) {
          const gpu = gpuSample();
          const drag = await first.locator('.caption').boundingBox();
          await page.mouse.move(drag.x + 8, drag.y + 8);
          await page.mouse.down();
          const dragStart = performance.now();
          await page.mouse.move(drag.x + 240, drag.y + 130, { steps: 45 });
          await page.mouse.up();
          const dragMs = performance.now() - dragStart;
          const zoomStart = performance.now();
          await page.mouse.move(890, 480);
          await page.keyboard.down('Control');
          for (let i = 0; i < 24; i++) await page.mouse.wheel(0, i % 2 ? 9 : -9);
          await page.keyboard.up('Control');
          const zoomMs = performance.now() - zoomStart;
          const session = await page.context().newCDPSession(page);
          const memory = await session.send('Runtime.getHeapUsage');
          const info = await cdp.send('SystemInfo.getInfo');
          console.log({
            dragMs,
            zoomMs,
            mainHeapMiB: +(memory.usedSize / 1048576).toFixed(1),
            renderer: info.gpu.auxAttributes.glRenderer,
            peakEnginePercent: await gpu
          });
        }
      } else if (process.argv.includes('--review')) await reviewTools(page, first, directory);
      else await exercise(page, first, directory);
      assert.deepEqual(errors, []);
      await page.close();
    } finally {
      app?.close();
      await rm(directory, { recursive: true, force: true, maxRetries: 3 });
      await rm(historyRoot, { recursive: true, force: true, maxRetries: 3 });
    }
  }
} finally {
  await browser.close();
}

async function exercise(page, first, directory) {
  const click = locator => page.locator(locator).click();
  const key = k => page.keyboard.press(k);
  const folder = n => click('[data-folder="' + n + '"]');
  const count = async (selector, n) =>
    page.waitForFunction(([s, n]) => document.querySelectorAll(s).length === n, [selector, n]);
  const within = async (tile, x = 30, y = 22) => tile.locator('.art').click({ position: { x, y } });
  const menu = async name => page.getByRole('menuitem', { name, exact: true }).click();
  const open = async tile => tile.locator('.caption').click({ button: 'right' });
  const file = path => page.locator('.tile[title="' + path + '"]');
  const next = file('F0/5.svg');
  console.log('Toolbar and canvas backgrounds');
  const preview = page.locator('#preview');
  assert.equal(await page.locator('#selection span').textContent(), 'assets/');
  for (const id of ['copy-ai', 'copy', 'download', 'preview']) assert(await page.locator('#' + id).isDisabled());
  assert(await page.evaluate(() => document.fonts.check('500 13px Inter')));
  await click('#formats');
  assert(await page.locator('#download-all').isVisible());
  await key('Escape');
  await click('#collapse');
  await click('#menu');
  const headings = page.locator('.section-heading');
  await headings.first().locator('.grip').press('ArrowDown');
  assert.equal(await headings.first().getAttribute('data-path'), 'F1');
  await key('Control+z');
  await page.locator('.section-heading[data-path="F0"]:first-child').waitFor();
  const tools = page.locator('.tools');
  const beforeSelection = await tools.boundingBox();
  await first.locator('.caption').click();
  assert.deepEqual(await tools.boundingBox(), beforeSelection);
  assert.equal(await preview.getAttribute('aria-label'), 'Focus');
  await click('#formats');
  assert(await page.locator('#download').isVisible());
  assert(await page.locator('#download-all').isHidden());
  await key('Escape');
  await click('#copy-ai');
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r', '').trim(), 'In "assets/F0/0.html"\n\nTask:');
  await click('#ai-tools');
  await menu('Edit prompt');
  await page.locator('.workspace[open] textarea').waitFor();
  await key('Escape');
  await key('Shift+F10');
  assert(await page.getByRole('menuitem', { name: 'Copy to AI' }).isVisible());
  await page.getByRole('menuitem', { name: 'Copy and export' }).focus();
  await key('ArrowRight');
  await page.getByRole('menuitem', { name: /Copy path/ }).waitFor();
  await key('ArrowLeft');
  await menu('Copy and export');
  await page.getByRole('menuitem', { name: /Copy path/ }).click();
  await page.waitForFunction(async () => await navigator.clipboard.readText() === 'assets/F0/0.html');
  await click('#copy-ai');
  await page.waitForFunction(async () => (await navigator.clipboard.readText()).includes('Task:'));
  await key('Control+Shift+c');
  await page.waitForFunction(async () => await navigator.clipboard.readText() === 'assets/F0/0.html');
  await key('Escape');
  for (const [shortcut, id] of [['s', 'select'], ['h', 'hand'], ['n', 'note'], ['v', 'cursor']]) {
    await key(shortcut);
    assert.equal(await page.locator('.tools button[aria-keyshortcuts][aria-pressed=true]:visible').getAttribute('id'), id);
  }
  const viewport = page.locator('#viewport');
  const focusRing = () => viewport.evaluate(el => getComputedStyle(el).outlineStyle);
  assert.equal(await focusRing(), 'none');
  await key('Shift+Tab');
  await key('Tab');
  assert.equal(await focusRing(), 'solid');
  await viewport.click({ position: { x: 260, y: 6 } });
  assert.equal(await focusRing(), 'none');

  console.log('Layout changes preserve the camera');
  const layout = page.locator('#layout');
  assert.equal(await layout.getAttribute('aria-pressed'), 'true');
  await click('#zoom-out');
  const view = () => page.locator('#gallery').evaluate(el => [
    el.style.transform, el.offsetLeft - el.closest('#viewport').scrollLeft,
    el.offsetTop - el.closest('#viewport').scrollTop
  ]);
  const beforeLayout = await view();
  for (const grouped of ['false', 'true']) {
    await click('#layout');
    assert.equal(await layout.getAttribute('aria-pressed'), grouped);
    assert(await layout.evaluate(el => getComputedStyle(el).color === getComputedStyle(document.querySelector('#playback')).color));
    assert.deepEqual(await view(), beforeLayout);
  }
  await click('#zoom-reset');
  const swatch = value => page.locator('input[name=background][value=' + value + ']');
  const color = value => swatch(value).evaluate(el => getComputedStyle(el).backgroundColor);
  const dark = await color('dark');
  assert.notEqual(dark, await color('light'));
  await click('#background');
  await swatch('dark').check();
  assert.equal(dark, await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
  assert.match(await swatch('transparent').evaluate(el => getComputedStyle(el).backgroundImage), /gradient/);
  await click('#background');
  await swatch('light').check();
  console.log('Move between folders without switching to Free');
  for (const [path, target] of [
    ['F1', page.locator('.section-heading').filter({ hasText: 'F1' })],
    ['F2', page.locator('[data-folder="F2"]')]
  ]) {
    await first.locator('.caption').dragTo(target);
    await file(path + '/0.html').waitFor({ state: 'attached' });
    assert.equal(await layout.getAttribute('aria-pressed'), 'true');
    assert.equal(await readFile(join(directory, path, '0.html'), 'utf8'), html);
    await key('Control+z');
    await first.waitFor();
  }
  console.log('Explorer');
  await folder('F0');
  await count('.tree-file[title^="F0/"]', 4);
  await click('.tree-file[title="F0/0.html"]');
  await key('s');
  await first.frameLocator('iframe').getByText('Hello').waitFor();
  await within(first);
  await page.locator('#outline').waitFor();
  const start = performance.now();
  await key('Control+c');
  await page.waitForFunction(() => document.querySelector('#feedback').textContent.includes('Editable'));
  console.log('Extract', Math.round(performance.now() - start));
  await folder('F1');
  const paste = performance.now();
  await key('Control+v');
  const extracted = file('F1/Selection.html');
  await extracted.waitFor();
  console.log('Paste', Math.round(performance.now() - paste));
  const source = await readFile(join(directory, 'F1/Selection.html'), 'utf8');
  assert.match(source, /Hello/);
  assert.doesNotMatch(source, /Outside|scrollPreview/);
  await key('Control+z');
  await extracted.waitFor({ state: 'detached' });
  await key('Control+Shift+z');
  await extracted.waitFor();
  await folder('F0');
  await key('n');
  await first.frameLocator('iframe').getByText('Hello').waitFor();
  console.log('Notes');
  for (let i = 1; i <= 5; i++) {
    await within(first);
    await page.locator('#markdown').fill('Comentario ' + i);
    await key('Control+Enter');
    await page.locator('#note-editor').waitFor({ state: 'hidden' });
    await count('.pin', i);
  }
  await click('#notes-manager');
  await count('.comment', 5);
  assert(await page.locator('#sidebar #review').isVisible());
  assert(await page.locator('#sidebar nav').isHidden());
  await click('#copy-notes');
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(prompt, /Comentario 5/);
  assert.match(prompt, /h1/);
  await click('#close-review');
  await key('v');
  await first.locator('.caption').click();
  await next.locator('.caption').click({ modifiers: ['Control'] });
  await key('c');
  await count('.variant', 2);
  await count('.variant .caption[aria-pressed=true]', 1);
  await count('iframe', 2);
  assert.equal(await preview.locator('use').getAttribute('href'), '#expand');
  await click('#cursor');
  await first.frameLocator('iframe').getByRole('button', { name: 'Try' }).click();
  await first.locator('.caption[aria-pressed=true]').waitFor();
  await page.selectOption('#comparison', 'Switch');
  await count('iframe', 1);
  await click('#flip');
  await key('Escape');
  await count('.variant', 0);
  await first.locator('.caption').click();
  await key('Control+d');
  const duplicate = file('F0/0 (2).html');
  await duplicate.waitFor();
  await key('Control+z');
  await duplicate.waitFor({ state: 'detached' });
  await open(first);
  assert(await page.getByRole('menuitem').count() <= 12);
  await menu('Review');
  assert(await page.getByText('Version history', { exact: true }).isVisible());
  await key('ArrowLeft');
  await menu('Copy to AI');
  await page.waitForTimeout(100);
  console.log('Live sync and moves');
  await writeFile(join(directory, 'F0/0.html'), html.replaceAll('h1', 'h2'));
  await count('.pin.missing', 5);
  await writeFile(join(directory, 'F0/0.html'), html);
  await count('.pin.missing', 0);
  await first.locator('.caption').click();
  await key('F2');
  const name = page.getByLabel('Asset name');
  await name.fill('Renamed');
  await key('Enter');
  const renamed = file('F0/Renamed.html');
  await renamed.waitFor();
  assert.match(await readFile(join(directory, 'F0/Note.note.md'), 'utf8'), /Renamed.html/);
  await key('Control+z');
  await first.waitFor();
  await open(first);
  await page.getByRole('menuitem', { name: /Move to folder/ }).click();
  await menu('F2');
  await first.waitFor({ state: 'detached' });
  await key('Control+z');
  await first.waitFor();
  await count('.pin', 5);
  await first.locator('.caption').click();
  await key('Delete');
  await first.waitFor({ state: 'detached' });
  await key('Control+z');
  await first.waitFor();
  console.log('Vector and region');
  await key('s');
  await next.locator('.art').hover();
  await next.frameLocator('iframe').locator('#shape').waitFor();
  await within(next, 55, 40);
  await page.locator('#outline').waitFor();
  await key('Control+d');
  await file('F0/Selection.svg').waitFor();
  assert.match(await readFile(join(directory, 'F0/Selection.svg'), 'utf8'), /id="shape"/);
  await key('s');
  const rect = await first.locator('.art').boundingBox();
  await page.mouse.move(rect.x + 4, rect.y + 6);
  await page.mouse.down();
  await page.mouse.move(rect.x + 100, rect.y + 55, { steps: 5 });
  await page.mouse.up();
  await key('Control+d');
  await file('F0/Selection.png').waitFor();
  await key('v');
  const selection = first.locator('.caption');
  await selection.click();
  await key('Control+d');
  await duplicate.waitFor();
  await writeFile(join(directory, 'F0/0 (2).html'), 'External edit');
  await key('Control+z');
  await page.waitForFunction(() => document.querySelector('#feedback').textContent.includes('History stopped'));
  assert.equal(await readFile(join(directory, 'F0/0 (2).html'), 'utf8'), 'External edit');
  await page.evaluate(() => navigator.clipboard.writeText('## Markdown note'));
  await key('Control+v');
  await file('F0/Note (6).note.md').waitFor();
  await page
    .locator('#import')
    .setInputFiles({ name: 'Local.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await file('F0/Local.svg').waitFor();
  console.log('Drag, guides, resize and history');
  await folder('F3');
  await key('v');
  const chosen = file('F3/3.svg');
  await chosen.locator('.caption').click();
  const drag = async (locator, x, y) => {
    const b = await locator.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + x, b.y + b.height / 2 + y, { steps: 10 });
    await page.mouse.up();
  };
  const geometry = () => chosen.evaluate(t => [t.x, t.y, t.w, t.h]);
  const original = await geometry();
  const check = async () =>
    assert(
      await page
        .locator('.tile:not([hidden])')
        .evaluateAll(items =>
          items.every(a =>
            items.every(
              b => a === b || a.x + a.w <= b.x || a.y + a.h + 25 <= b.y || b.x + b.w <= a.x || b.y + b.h + 25 <= a.y
            )
          )
        )
    );
  await drag(chosen.locator('.caption'), 155, 25);
  await check();
  assert.notDeepEqual(await geometry(), original);
  await key('Control+z');
  assert.deepEqual(await geometry(), original);
  await key('Control+y');
  const after = await geometry();
  await drag(chosen.locator('[data-resize=xy]'), 82, 62);
  await check();
  assert((await geometry())[2] > after[2]);
  await key('Control+z');
  assert.deepEqual(await geometry(), after);
  await key('Control+a');
  await click('#arrange');
  await menu('Left');
  await check();
  const xs = await page.locator('.tile:not([hidden])').evaluateAll(els => els.map(t => t.x));
  assert.equal(new Set(xs).size, 1);
  await key('Control+d');
  await count('.tile:not([hidden])', 8);
  await check();
  await key('Control+z');
  await count('.tile:not([hidden])', 4);
  console.log('Four variants and nested folders');
  await key('Control+a');
  await key('c');
  await page.selectOption('#comparison', 'Grid');
  await count('.variant', 4);
  await page.selectOption('#device', '390');
  await page.locator('#select').click();
  const widths = await page.locator('.variant iframe').evaluateAll(frames => frames.map(t => t.clientWidth));
  assert.equal(widths.length, 4);
  assert(widths.every(w => w === 390));
  await key('Escape');
  await click('#new-folder');
  await page.getByLabel('New folder name').fill('Nested');
  await key('Enter');
  await folder('F3/Nested');
  console.log('Empty folder and starter prompt');
  await page.locator('#brief').waitFor();
  assert(await tools.isVisible());
  assert.equal(await page.locator('#selection span').textContent(), 'assets/F3/Nested/');
  assert.equal(await page.locator('#destination').textContent(), 'assets/F3/Nested/');
  await click('#learn');
  await click('#copy-example');
  const example = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(example, /^Design a Lima weather card.*\r?\nSave .*"assets\/F3\/Nested\/"/);
  await page.locator('#brief').fill(' ');
  assert(await page.locator('#instructions').isDisabled());
  await page.locator('#brief').fill('Draw a kite.');
  await click('#instructions');
  const custom = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(custom, example.replace(/^Design[^\r\n]+/, 'Draw a kite.'));
  await page.locator('#search').fill('no results');
  await click('#clear-search');
  assert.equal(await page.locator('#brief').inputValue(), 'Draw a kite.');
  const chooser = page.waitForEvent('filechooser');
  await click('#import-start');
  await (await chooser).setFiles([
    {
      name: 'Button.html',
      mimeType: 'text/html',
      buffer: Buffer.from(
        '<title>Button</title><button style="width:102px;height:36px" onclick="this.textContent++">0</button>'
      )
    },
    {
      name: 'Widget.html',
      mimeType: 'text/html',
      buffer: Buffer.from('<!doctype html><title>Widget</title><style>body{margin:0;padding:24px;min-height:100vh;box-sizing:border-box;display:grid;place-items:center}</style><div style="width:180px;height:520px"></div>')
    },
    {
      name: 'Long.html',
      mimeType: 'text/html',
      buffer: Buffer.from(
        '<!doctype html><title>Long</title><style>body{margin:0}</style><section style="height:12000px">Long</section>'
      )
    },
    {
      name: 'Drawing.html',
      mimeType: 'text/html',
      buffer: Buffer.from(
        '<title>Drawing</title><canvas></canvas><script>document.querySelector("canvas").getContext("2d").fillRect(0,0,300,150)</script>'
      )
    }
  ]);
  await count('.tile:not([hidden])', 4);
  await key('Control+a');
  await key('Shift+2');
  await key('Escape');
  await page
    .waitForFunction(() => [...document.querySelectorAll('.tile:not([hidden])')].every(t => t.natural))
    .catch(async error => {
      console.error(
        await page
          .locator('.tile:not([hidden])')
          .evaluateAll(tiles => tiles.map(t => [t.title, t.natural, t.x, t.y, t.manual, !!t.art.firstChild]))
      );
      throw error;
    });
  const size = async name => file('F3/Nested/' + name + '.html').evaluate(t => [t.w, t.h, t.scale]);
  assert((await size('Button'))[0] < 200);
  assert.deepEqual(await size('Widget'), [228, 568, 1]);
  const widget = file('F3/Nested/Widget.html');
  await widget.locator('.caption').click();
  const overflow = () => widget.frameLocator('iframe').locator('body').evaluate(() => {
    const root = document.scrollingElement;
    return root.scrollHeight - root.clientHeight;
  });
  assert.equal(await overflow(), 0);
  const grip = widget.locator('[data-resize=y]');
  await drag(grip, 0, -60);
  assert(await overflow() > 0);
  await grip.dblclick();
  await page.waitForFunction(() => document.querySelector('.tile[title="F3/Nested/Widget.html"]').h === 568);
  assert.equal(await overflow(), 0);
  assert((await size('Long'))[2] < 0.6);
  await check();
  console.log('Cursor and inspection in Focus');
  await click('.tree-file[title="F3/Nested/Button.html"]');
  await preview.click();
  assert(await page.locator('#devices').isVisible());
  assert(await layout.isHidden());
  assert(await page.locator('#select').isVisible());
  assert.equal(await preview.getAttribute('aria-label'), 'Canvas');
  assert.equal(await preview.locator('use').getAttribute('href'), '#grid');
  const buttonTile = file('F3/Nested/Button.html');
  const button = buttonTile.frameLocator('iframe').locator('button');
  const artCursor = () => buttonTile.locator('.art').evaluate(el => getComputedStyle(el).cursor);
  assert.equal(await page.locator('#cursor').getAttribute('aria-pressed'), 'true');
  assert.equal(await artCursor(), 'default');
  await button.click();
  assert.equal(await button.innerText(), '1');
  await click('#hand');
  assert.equal(await buttonTile.locator('iframe').evaluate(el => getComputedStyle(el).pointerEvents), 'none');
  await click('#select');
  assert.equal(await artCursor(), 'default');
  const bounds = await button.boundingBox();
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.locator('#outline').waitFor();
  assert.equal(await button.innerText(), '1');
  await key('v');
  await button.click();
  assert.equal(await button.innerText(), '2');
  await click('#preview');
  assert.equal(await preview.getAttribute('aria-label'), 'Focus');
  await click('.tree-file[title="F3/Nested/Drawing.html"]');
  await key('s');
  await file('F3/Nested/Drawing.html').frameLocator('iframe').locator('canvas').waitFor();
  await within(file('F3/Nested/Drawing.html'), 60, 50);
  await page.locator('#outline').waitFor();
  await key('Control+d');
  await file('F3/Nested/Selection.png').waitFor();
  await click('.tree-file[title="F3/Nested/Long.html"]');
  const long = file('F3/Nested/Long.html');
  const frame = long.frameLocator('iframe');
  const section = frame.locator('section');
  const scrollY = () => section.evaluate(el => el.ownerDocument.defaultView.scrollY);
  const camera = () => page.locator('#viewport').evaluate(el => [el.scrollLeft, el.scrollTop]);
  await long.locator('.art').hover();
  await page.mouse.wheel(0, 180);
  await page.waitForFunction(() => document.querySelector('.tile[title="F3/Nested/Long.html"]').reading?.y > 0);
  const startY = await scrollY();
  await click('#note');
  await long.locator('iframe').waitFor();
  await long.locator('.art').hover();
  await page.waitForFunction(() => !document.querySelector('.tile[title="F3/Nested/Long.html"] iframe').onload);
  assert.equal(await scrollY(), startY);
  const beforeNotes = await camera();
  await page.mouse.wheel(0, 240);
  await page.waitForFunction(y => document.querySelector('.tile[title="F3/Nested/Long.html"]').reading.y > y, startY);
  assert((await scrollY()) > startY);
  assert.deepEqual(await camera(), beforeNotes);
  const touchY = await scrollY();
  const touch = await page.context().newCDPSession(page);
  const area = await long.locator('.art').boundingBox();
  const swipe = (type, y) => touch.send('Input.dispatchTouchEvent', {
    type, touchPoints: y ? [{ x: area.x + area.width / 2, y: area.y + y * area.height }] : []
  });
  await swipe('touchStart', 0.75);
  await swipe('touchMove', 0.5);
  await swipe('touchMove', 0.25);
  await swipe('touchEnd');
  await touch.detach();
  await page.waitForFunction(y => document.querySelector('.tile[title="F3/Nested/Long.html"]').reading.y > y, touchY);
  assert.equal(await page.locator('#note-editor').isVisible(), false);
  assert.deepEqual(await camera(), beforeNotes);
  await within(long, 60, 50);
  await page.locator('#markdown').waitFor();
  await key('Escape');
  await key('f');
  await page.selectOption('#device', '768');
  await click('#note');
  await long.locator('.art').hover();
  const focusY = await scrollY();
  await page.mouse.wheel(0, 180);
  await page.waitForFunction(y => document.querySelector('.tile[title="F3/Nested/Long.html"]').reading.y > y, focusY);
  assert((await scrollY()) > focusY);
  await click('#select');
  await section.evaluate(el => el.ownerDocument.defaultView.scrollTo(0, 700));
  await page.waitForTimeout(80);
  await writeFile(
    join(directory, 'F3/Nested/Long.html'),
    '<title>Updated</title><section style="height:12000px">Updated</section>'
  );
  await frame.getByText('Updated').waitFor();
  assert.equal(await section.evaluate(el => el.ownerDocument.defaultView.scrollY), 700);
  await key('Escape');
  await folder('F0');
  console.log('Persistence and responsive controls');
  await key('Control+-');
  const zoom = await page.locator('#zoom-reset').innerText();
  await folder('F1');
  await folder('F0');
  assert.equal(await page.locator('#zoom-reset').innerText(), zoom);
  await page.reload();
  await first.waitFor();
  assert.equal(await page.locator('#zoom-reset').innerText(), zoom);
  await key('v');
  await first.locator('.caption').click();
  await key('Shift+2');
  assert.notEqual(await page.locator('#zoom-reset').innerText(), zoom);
  for (const w of [1920, 1620, 1440, 1360, 1341, 1280, 1024, 768, 560, 390, 320]) {
    await page.setViewportSize({ width: w, height: 780 });
    const toolbar = await tools.boundingBox();
    const bar = await page.locator('header').boundingBox();
    if (w >= 768) assert(Math.abs(toolbar.x + toolbar.width / 2 - bar.x - bar.width / 2) < 1, 'Toolbar off center at ' + w);
    const overlap = await page.evaluate(() => {
      const boxes = [...document.querySelectorAll('#sidebar:not([hidden]), header .panel, .bottom > *')]
        .filter(el => el.offsetWidth).map(el => el.getBoundingClientRect());
      return boxes.some(
        (b, i) =>
          b.right > innerWidth + 1 ||
          boxes.slice(i + 1).some(a => a.left < b.right && a.top < b.bottom && a.right > b.left && a.bottom > b.top)
      );
    });
    assert(!overlap, 'Overlap at ' + w);
  }
  console.log('Passed');
}

async function reviewTools(page, first, directory) {
  const key = k => page.keyboard.press(k);
  const command = name => page.getByRole('menuitem', { name, exact: true }).click();
  const ai = async name => {
    await page.locator('#ai-tools').click();
    await command(name);
  };
  const review = async name => {
    await first.locator('.caption').click({ button: 'right' });
    await command('Review');
    await command(name);
  };
  const workspace = async name => {
    await page.locator('#viewport').click({ button: 'right', position: { x: 260, y: 6 } });
    await command(name);
  };
  const click = name => page.locator('dialog[open]').getByRole('button', { name, exact: true }).click();
  await first.locator('.caption').click();
  await key('s');
  await first.locator('.art').click({ position: { x: 18, y: 14 } });
  await page.locator('#outline').waitFor();
  await ai('Design properties');
  await page.locator('.property').first().waitFor();
  await key('Escape');
  await ai('Edit prompt');
  const prompt = page.locator('.workspace[open] textarea');
  await prompt.fill((await prompt.inputValue()) + 'Conserva este texto.\nIncluye ñ.');
  await page.locator('.workspace[open] select').selectOption('Detailed');
  assert.match(await prompt.inputValue(), /Conserva este texto.\nIncluye ñ./);
  await page.locator('.workspace[open] select').selectOption('Compact');
  assert.doesNotMatch(await prompt.inputValue(), /Bounds:/);
  assert.match(await prompt.inputValue(), /Incluye ñ./);
  await page.locator('.workspace[open] select').selectOption('Detailed');
  assert.match(await page.locator('.workspace[open] textarea').inputValue(), /Bounds:/);
  await key('Escape');
  await ai('Copy as reference');
  assert.match(await prompt.inputValue(), /Target: h1/);
  await prompt.fill((await prompt.inputValue()) + 'Solo el título');
  await key('Escape');
  await key('v');
  await ai('Copy as reference');
  assert.doesNotMatch(await prompt.inputValue(), /Solo el título/);
  await prompt.fill((await prompt.inputValue()) + 'Solo A');
  await key('Escape');
  await page.locator('.tile[title="F0/5.svg"] .caption').click();
  await ai('Copy as reference');
  assert.match(await prompt.inputValue(), /assets\/F0\/5.svg/);
  assert.doesNotMatch(await prompt.inputValue(), /Solo A/);
  await key('Escape');
  await first.locator('.caption').click();
  await ai('Copy as reference');
  assert.match(await prompt.inputValue(), /Solo A/);
  await key('Escape');
  await ai('Create variation');
  assert.doesNotMatch(await prompt.inputValue(), /Solo A/);
  await prompt.fill((await prompt.inputValue()) + 'Mi variante');
  await page.locator('.workspace input[type=number]').fill('3');
  await page.locator('.workspace[open] select').selectOption('assets/F2/');
  assert.match(await prompt.inputValue(), /3 independent variations[\s\S]+assets\/F2\/[\s\S]+Mi variante/);
  await key('Escape');
  await ai('Copy visual reference');
  await page.locator('.workspace img').waitFor();
  await click('Image + text');
  await page.locator('.workspace').waitFor({state:'detached'});
  const types = await page.evaluate(async () => (await navigator.clipboard.read())[0].types);
  assert(types.includes('image/png') && types.includes('text/plain'));
  await review('Favorite');
  assert.match(await first.locator('.caption').getAttribute('data-marks'), /favorite/);
  const download = page.waitForEvent('download');
  await workspace('Export workspace');
  const file = await download;
  const config = JSON.parse(await readFile(await file.path(), 'utf8'));
  assert.equal(config.version,1);
  assert(config.marks.some(([path,flags]) => path === 'F0/0.html' && flags.favorite));
  await review('Remove favorite');
  const picker = page.waitForEvent('filechooser');
  await workspace('Import workspace');
  await (await picker).setFiles(await file.path());
  await click('Replace');
  await page.waitForFunction(() => document.querySelector('.tile[title="F0/0.html"]').flags.favorite);
  await key('Control+z');
  await page.waitForFunction(() => !document.querySelector('.tile[title="F0/0.html"]').flags.favorite);
  await first.locator('.caption').click();
  await review('Version history');
  page.once('dialog', dialog => dialog.accept('First'));
  await click('Save version');
  await page.locator('dialog strong').getByText('First').waitFor();
  await key('Escape');
  await writeFile(join(directory, 'F0/0.html'), html.replace('Hello','Changed') + '<script>throw Error("Issue check")</script>');
  await first.locator('.issue').waitFor();
  await review('Version history');
  await click('Compare');
  await page.selectOption('#comparison', 'Difference');
  await page.locator('.variant iframe').first().waitFor();
  assert.equal(await page.locator('.variant iframe').count(), 2);
  await page.selectOption('#comparison', 'Slider');
  await page.locator('#blend').waitFor();
  // Resume in the same turn, while the stills are still pending.
  const documents = await page.locator('.variant iframe').elementHandles();
  await page.locator('#playback').evaluate(button => {
    button.click();
    button.click();
  });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  assert(await page.evaluate(frames => frames.every(frame => frame.isConnected), documents));
  await page.locator('#playback').click();
  await page.waitForFunction(() => document.querySelectorAll('.variant canvas').length === 2);
  const snapshots = await page.locator('.variant canvas').elementHandles();
  await page.selectOption('#device', '390');
  await page.waitForFunction(old => old.every(canvas => !canvas.isConnected) &&
    document.querySelectorAll('.variant canvas').length === 2, snapshots);
  await page.locator('#playback').click();
  await page.waitForFunction(() => document.querySelectorAll('.variant iframe').length === 2);
  await page.selectOption('#device', '0');
  await key('Escape');
  await page.locator('.variant').waitFor({ state: 'detached' });
  await review('Present selection');
  await page.locator('dialog.stage iframe').waitFor();
  await key('Escape');
  await page.locator('dialog.stage').waitFor({ state: 'detached' });
  assert.equal(await first.locator('.caption').getAttribute('aria-pressed'), 'true');
  const design = join(directory, 'F0/0.html');
  await writeFile(design, '<!doctype html><div style="display:contents"><span style="display:block;height:70px;background:green"></span></div>');
  await first.frameLocator('iframe').locator('div > span').waitFor();
  await page.waitForTimeout(1400); // The empty preview check retries after 1100 ms.
  assert.equal(await first.locator('.issue').count(), 0);
  await writeFile(design, '<!doctype html><body><div></div></body>');
  await first.locator('.issue').waitFor();
  assert.match(await first.evaluate(tile => tile.issues[0]), /Possible Empty/);
  console.log('Review tools passed');
}
