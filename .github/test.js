import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, readdir, readFile, realpath, rm, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { startCanvas } from '../src/core.js';
import { openProject } from '../src/project.js';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>Wave</title><path d="M0 1h5"/></svg>';
const html = '<!doctype html><title>Demo</title><h1>Hello</h1><canvas></canvas>';

async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), 'open-canvas-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  // The history store requires canonical paths. Runner temp directories can be aliases.
  return realpath(dir);
}

test('packed CLI and desktop lifecycle keep the runtime outside projects', { timeout: 45000 }, async t => {
  const root = await workspace(t);
  const cwd = join(root, 'a project ñ');
  await mkdir(cwd);
  const archive = execFileSync(
    process.execPath,
    [process.env.npm_execpath, 'pack', '--silent', '--pack-destination', root],
    { encoding: 'utf8' }
  ).trim();
  execFileSync('tar', ['-xzf', join(root, archive), '-C', root]);
  const pkg = join(root, 'package');
  const manifest = JSON.parse(await readFile(join(pkg, 'package.json')));
  const files = await readdir(pkg, { recursive: true });
  assert.deepEqual(files.map(file => file.replaceAll('\\', '/')).sort(),
    [...manifest.files, 'src', 'LICENSE', 'README.md', 'package.json'].sort());
  assert(!manifest.files.some(name => name.startsWith('docs/')));
  assert.equal(manifest.bin['assets-studio'], manifest.bin['open-canvas']);
  const entry = join(pkg, manifest.bin['open-canvas']);
  const run = (...args) => execFileSync(process.execPath, [entry, ...args], { cwd, encoding: 'utf8' });
  assert.match(run('--help'), /Open Canvas/);
  assert.deepEqual(await readdir(cwd), []);
  const prompt = run('--prompt');
  assert.match(prompt, /^Design a Lima weather card.*\r?\nSave .*"assets\/"/);
  assert.match(prompt, /Return paths only\.\s*$/);
  assert.deepEqual((await readdir(cwd)).sort(), ['AGENTS.md', 'assets']);
  assert.deepEqual(await readFile(join(cwd, 'AGENTS.md')), await readFile(join(pkg, 'AGENTS.md')));
  await writeFile(join(cwd, 'AGENTS.md'), 'Landing rules');
  await writeFile(join(cwd, 'package.json'), '{"type":"commonjs"}');
  run('--init');
  assert.equal(await readFile(join(cwd, 'AGENTS.md'), 'utf8'), 'Landing rules');
  assert.equal(await readFile(join(cwd, 'package.json'), 'utf8'), '{"type":"commonjs"}');
  assert.deepEqual(await readdir(join(cwd, 'assets')), []);
  const child = spawn(process.execPath, [entry, '--desktop', '--project', cwd], {
    cwd: pkg,
    stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, OPEN_CANVAS_PORT: '0' }
  });
  t.after(() => {
    if (child.exitCode === null) child.kill();
  });
  const exited = once(child, 'exit');
  const output = createInterface({ input: child.stdout });
  const [line] = await once(output, 'line');
  const base = line.match(/http:\/\/127\.0\.0\.1:\d+\/open-canvas\/[a-f0-9]+\//)?.[0];
  assert(base);
  // Follow the browser's own imports, including lazy exporters, in the unpacked release.
  const pages = new Set(['', 'studio.css', 'inter.woff2', 'welcome.svg', 'studio.js', 'inspect.js']);
  for (const page of pages) {
    const response = await fetch(base + page);
    assert.equal(response.status, 200, page);
    if (page.endsWith('.js')) {
      for (const [,name] of (await response.text()).matchAll(/(?:from\s+|import\()['"]\.\/([^'"]+)['"]/g)) pages.add(name);
    }
  }
  for (const page of ['PRODUCT.MD', 'AGENTS.md', 'server.js', 'core.js']) {
    assert.equal((await fetch(base + page)).status, 404);
  }
  child.stdin.end();
  assert.equal((await exited)[0], 0);
});

test('legacy projects, direct assets folders and symlinks', async t => {
  const root = await workspace(t);
  const dir = join(root, 'assets-studio', 'assets');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'old.svg'), svg);
  await writeFile(join(root, 'assets-studio', 'server.js'), 'Old version');
  assert.equal((await openProject(root)).prefix, 'assets-studio/assets/');
  assert.equal((await openProject(dir)).prefix, './');
  assert.deepEqual(await readdir(root), ['assets-studio']);
  assert.equal(await readFile(join(dir, 'old.svg'), 'utf8'), svg);
  assert.equal(await readFile(join(root, 'assets-studio', 'server.js'), 'utf8'), 'Old version');
  await symlink(dir, join(root, 'assets'), 'junction');
  await assert.rejects(openProject(root), /local directory/);
});

test(
  'live deltas, isolated Focus frames, original bytes and reversible file operations',
  { timeout: 15000 },
  async t => {
    const root = await workspace(t);
    const directory = join(root, 'assets');
    await mkdir(directory);
    const path = join(directory, 'demo.html');
    await writeFile(path, html);
    await writeFile(join(directory, 'wave.svg'), svg);
    const reactive = svg.replace('<path', '<style>path:hover{fill:blue}</style><path');
    await writeFile(join(directory, 'hover.svg'), reactive);
    await writeFile(join(root, 'ignore.html'), html);
    const app = await startCanvas({ directory, prefix: 'assets/', port: 0 });
    try {
      const origin = new URL(app.url).origin;
      const stream = await fetch(app.url + 'events', { signal: AbortSignal.timeout(12000) });
      const body = Readable.fromWeb(stream.body);
      const lines = createInterface({ input: body })[Symbol.asyncIterator]();
      async function next() {
        while (true) {
          const { value, done } = await lines.next();
          assert(!done);
          if (value.startsWith('data: ')) return JSON.parse(value.slice(6));
        }
      }
      const snapshot = await next();
      assert.equal(snapshot.root, 'assets/');
      assert.equal(snapshot.assets.length, 3);
      const headers = { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' };
      for (const asset of snapshot.assets) {
        const url = origin + asset.url;
        const original = asset.format === 'html' ? html : asset.name === 'hover.svg' ? reactive : svg;
        assert.equal(await (await fetch(url)).text(), original);
        assert.equal((await fetch(url + '&focus')).status, 403);
        const preview = await fetch(url + '&focus', { headers });
        assert.equal(preview.status, 200);
        assert.match(preview.headers.get('Content-Security-Policy'), /sandbox allow-scripts;/);
        const document = await preview.text();
        assert.match(document, /inspect === 'pick'/);
        assert.match(document, /overscroll-behavior:contain/);
        if (asset.format === 'html') {
          assert(document.startsWith('<!doctype html>'));
          assert(document.includes(html.slice(15)));
          const gallery = await (await fetch(url + '&run', { headers })).text();
          assert.match(gallery, /overscroll-behavior:contain/);
          assert.doesNotMatch(gallery, /canvasWheel|scrollPreview/);
          assert.doesNotMatch(gallery, /inspect === 'pick'/);
        } else {
          assert(document.includes(Buffer.from(original).toString('base64')));
          assert.equal(!!asset.liveSVG, original === reactive);
          const gallery = await fetch(url + '&run', { headers });
          assert.equal(gallery.status, original === reactive ? 200 : 409);
        }
        assert.equal((await fetch(url, { method: 'DELETE', headers: { Origin: 'null' } })).status, 403);
      }
      const original = snapshot.assets.find(a => a.format === 'html');
      await writeFile(path, html.replace('Demo', 'Edited'));
      const change = await next();
      assert.equal(change.assets.length, 1);
      const [asset] = change.assets;
      assert.equal(asset.title, 'Edited');
      assert.equal(asset.path, original.path);
      const mutate = (file, method) => fetch(origin + file.url, { method, headers: { Origin: origin } });
      assert.equal((await mutate(original, 'DELETE')).status, 409);
      assert.equal((await mutate(asset, 'DELETE')).status, 204);
      let trashed;
      while (!trashed) trashed = (await next()).assets.find(a => a.path === '.trash/demo.html' && a.url);
      assert.equal((await mutate(trashed, 'POST')).status, 204);
      assert.equal(await readFile(path, 'utf8'), html.replace('Demo', 'Edited'));
      body.destroy();
    } finally {
      app.close();
    }
  }
);

test('paste preserves originals, folder membership and independent bytes', async t => {
  const directory = await workspace(t);
  await mkdir(join(directory, 'A'));
  await mkdir(join(directory, 'B'));
  await writeFile(join(directory, 'A', 'card.html'), html);
  await writeFile(join(directory, 'B', 'card.html'), 'other');
  const { url, close } = await startCanvas({ directory, prefix: './', port: 0 });
  t.after(close);
  const origin = new URL(url).origin;
  const [a, b] = (await indexAssets(url)).sort((a, b) => a.path.localeCompare(b.path));
  const paste = (to, items, Origin = origin) =>
    fetch(url + 'duplicate', {
      method: 'POST',
      headers: { Origin },
      body: JSON.stringify({ to, items })
    });
  assert.equal((await paste('B', [a], 'null')).status, 403);
  assert.equal((await paste('../', [a])).status, 409);
  assert.equal((await paste('B', [a, a])).status, 409);
  assert.equal((await paste('B', [a, { ...b, url: a.url }])).status, 409);
  assert.deepEqual(await readdir(join(directory, 'B')), ['card.html']);
  assert.deepEqual(await (await paste('/', [a, b])).json(), ['A/card (2).html', 'B/card (2).html']);
  assert.deepEqual(await (await paste('B', [a])).json(), ['B/card (3).html']);
  const copy = join(directory, 'B', 'card (3).html');
  assert.equal(await readFile(copy, 'utf8'), html);
  await writeFile(copy, 'changed');
  assert.equal(await readFile(join(directory, a.path), 'utf8'), html);
  await writeFile(join(directory, a.path), 'new revision');
  assert.equal((await paste('B', [a])).status, 409);
});

async function indexAssets(url) {
  const stream = await fetch(url + 'events', { signal: AbortSignal.timeout(3000) });
  const body = Readable.fromWeb(stream.body);
  try {
    for await (const line of createInterface({ input: body })) {
      if (line.startsWith('data: ')) return JSON.parse(line.slice(6)).assets;
    }
  } finally {
    body.destroy();
  }
}

test('Markdown notes stay inert, editable and version checked without indexing unrelated docs', async t => {
  const directory = await workspace(t);
  await writeFile(join(directory, 'README.md'), 'Private');
  await writeFile(join(directory, 'A.html'), html);
  const { url, close } = await startCanvas({ directory, prefix: './', port: 0 });
  t.after(close);
  const origin = new URL(url).origin;
  const request = (route, body) =>
    fetch(url + route, {
      method: 'POST',
      headers: { Origin: origin },
      body: JSON.stringify(body)
    });
  const [design] = await indexAssets(url);
  const text = '# ¿Qué cambiar?\n\n> `A.html`\n\n<script>alert(1)</script>';
  const note = { to: '', name: 'Review', text };
  assert.equal((await request('notes', { ...note, name: '../Review' })).status, 400);
  assert.equal((await request('notes', { ...note, to: '..' })).status, 409);
  assert.equal((await request('notes', { ...design, text })).status, 409);
  assert.equal(await (await request('notes', note)).json(), 'Review.note.md');
  assert.equal(await (await request('notes', note)).json(), 'Review (2).note.md');
  let assets;
  for (let i = 0; i < 40; i++) {
    await new Promise(resolve => setTimeout(resolve, 25));
    assets = await indexAssets(url);
    if (assets.length === 3) break;
  }
  assert.equal(assets.length, 3);
  assert(!assets.some(a => a.name === 'README.md'));
  const first = assets.find(a => a.name === 'Review.note.md');
  assert.equal(first.format, 'md');
  const response = await fetch(origin + first.url);
  assert.match(response.headers.get('Content-Type'), /^text\/markdown/);
  assert.equal(await response.text(), text);
  assert.equal((await fetch(origin + first.url + '&focus')).status, 409);
  assert.deepEqual(await (await request('duplicate', { to: '/', items: [first] })).json(), ['Review (3).note.md']);
  const attempts = await Promise.all(['New draft', 'Other draft'].map(text => request('notes', { ...first, text })));
  assert.deepEqual(attempts.map(response => response.status).sort(), [200, 409]);
  assert.equal((await request('notes', { ...first, text: 'Old draft' })).status, 409);
  assert.equal(await readFile(join(directory, first.path), 'utf8'), attempts[0].ok ? 'New draft' : 'Other draft');
  assert.equal(await readFile(join(directory, 'Review (3).note.md'), 'utf8'), text);
});

test('Focus inspection scrolls inner content and the page without ever moving Canvas', async () => {
  const origin = 'http://127.0.0.1:59521';
  const replies = [],
    handlers = [];
  const parent = { postMessage: reply => replies.push(reply) };
  function panel(overflowY, parentElement) {
    return {
      overflowY,
      parentElement,
      clientHeight: 100,
      scrollHeight: 200,
      scrollTop: 0,
      scrollLeft: 0,
      scrollBy({ top }) {
        this.scrollTop = Math.max(0, Math.min(100, this.scrollTop + top));
      }
    };
  }
  const page = panel('visible'),
    inner = panel('auto', page);
  runInNewContext(await readFile('src/inspect.js', 'utf8'), {
    location: { origin },
    parent,
    document: { scrollingElement: page, elementFromPoint: () => inner, currentScript: { remove() {} } },
    getComputedStyle: node => node,
    addEventListener(type, handler) {
      if (type === 'message') handlers.push(handler);
    }
  });
  function wheel(dy, source = parent) {
    const data = { inspect: 'scroll', x: 12, y: 20, dx: 0, dy };
    for (const fn of handlers) fn({ source, origin, data, ports: [] });
  }
  wheel(100, {});
  assert.equal(inner.scrollTop, 0);
  wheel(100);
  assert.equal(inner.scrollTop, 100);
  assert.equal(page.scrollTop, 0);
  wheel(100);
  assert.equal(page.scrollTop, 100);
  wheel(40);
  assert.equal(replies.length, 0);
  wheel(-20);
  assert.equal(inner.scrollTop, 80);
  inner.overflowY = 'hidden';
  wheel(-20);
  assert.equal(page.scrollTop, 80);
});

test('a live preview keeps native clicks and wheel input while reporting selection', async () => {
  const handlers = {},
    posted = [];
  const origin = 'http://127.0.0.1:59521';
  const document = { adoptedStyleSheets: [], currentScript: { remove() {} } };
  runInNewContext(await readFile('src/preview.js', 'utf8'), {
    location: { origin },
    document,
    CSSStyleSheet: class {
      replaceSync(rule) {
        this.rule = rule;
      }
    },
    parent: { postMessage: data => posted.push(data) },
    addEventListener(type, listener) {
      handlers[type] = listener;
    }
  });
  assert.match(document.adoptedStyleSheets[0].rule, /overscroll-behavior:contain/);
  const event = {
    isTrusted: true,
    isPrimary: true,
    button: 0,
    target: {},
    deltaY: 80,
    preventDefault() {
      this.defaultPrevented = true;
    }
  };
  handlers.pointerdown(event);
  assert.equal(posted[0].select, true);
  handlers.wheel(event);
  assert.equal(posted.length, 1);
  assert(!event.defaultPrevented);
  assert.equal(handlers.pointermove, undefined);
  event.ctrlKey = true;
  handlers.wheel(event);
  assert.equal(posted[1].zoom, true);
  assert(event.defaultPrevented);

  const middle = {
    ...event,
    defaultPrevented: false,
    button: 1,
    pointerId: 7,
    screenX: 230,
    screenY: 95,
    stopImmediatePropagation() {
      this.stopped = true;
    }
  };
  handlers.pointerdown(middle);
  assert(middle.defaultPrevented && middle.stopped);
  assert.equal(posted[2].middlePan, 'start');
  assert.equal(posted[2].screenX, 230);
  handlers.pointerup(middle);
  assert.equal(posted[3].middlePan, 'end');
  assert.equal(posted[3].pointerId, 7);
  middle.defaultPrevented = false;
  handlers.auxclick(middle);
  assert(middle.defaultPrevented);
});

import { settle, pack, bottom, snap } from '../src/geometry.js';
import { changeLinks, readNote, writeNote, instructions } from '../src/annotations.js';

test('heterogeneous shelves, magnetic alignment and rigid placement keep gaps', () => {
  const items = Array.from({ length: 500 }, (_, i) => ({ w: 96 + ((i * 13) % 337), h: 70 + (i % 387) }));
  pack(items, 963).forEach(([x, y], i) => Object.assign(items[i], { x, y }));
  for (const [i, a] of items.entries()) {
    assert(a.x + a.w <= 963);
    for (const b of items.slice(i + 1))
      assert(a.x + a.w + 32 <= b.x || b.x + b.w + 32 <= a.x || bottom(a) + 32 <= b.y || bottom(b) + 32 <= a.y);
  }
  const a = { x: 0, y: 0, w: 200, h: 100 };
  assert.equal(snap({ ...a, x: 4, y: 200 }, [a], 6).x, -4);
  assert.equal(snap({ ...a, x: 4, y: 200 }, [a], 3).x, 0);
  const shift = settle([a, { ...a, x: 240 }], [a]);
  assert.equal(Math.abs(shift.dy), 141);
  assert.equal(shift.dx, 0);
});
test('note headers round-trip without interpreting Markdown body as links', () => {
  const body = 'Cambiar el título\nFile: assets/A.html\n<script>sample()</script>';
  const links = [
    { file: 'assets/A.html', target: '.hero h1', text: 'Hello' },
    { file: 'assets/B.svg', region: 'x=0 y=0 w=10 h=12', viewport: '80x90' }
  ];
  const note = writeNote({ body, links, resolved: false });
  const updated = readNote(changeLinks(note, [['assets/A.html', 'assets/New.html']]));
  assert.equal(updated.body, body);
  assert.equal(updated.links[0].file, 'assets/New.html');
  assert.equal(changeLinks(body, [['assets/A.html', 'assets/B.html']]), body);
  const prompt = instructions([updated, updated]);
  assert.match(prompt, /Task: .hero h1/);
  assert.doesNotMatch(prompt, /2\. .hero h1/);
  assert.match(prompt, /Viewport: 80x90/);
  assert.equal(prompt.match(/In "assets\/New.html"/g).length, 1);
});

test('nested folders, safe image imports, reference migration and exact moves', async t => {
  const directory = await workspace(t);
  await mkdir(join(directory, 'A'));
  await writeFile(join(directory, 'A', 'card.html'), html);
  await writeFile(
    join(directory, 'A', 'review.note.md'),
    writeNote({ body: 'Keep File: assets/A/card.html', links: [{ file: 'assets/A/card.html', target: 'h1' }] })
  );
  const { url, close } = await startCanvas({ directory, prefix: 'assets/', port: 0 });
  t.after(close);
  const origin = new URL(url).origin;
  const post = (route, data, Origin = origin) =>
    fetch(url + route, { method: 'POST', headers: { Origin }, body: JSON.stringify(data) });
  const waitFor = async path => {
    for (let i = 0; i < 60; i++) {
      const item = (await indexAssets(url)).find(a => a.path === path);
      if (item) return item;
      await new Promise(r => setTimeout(r, 25));
    }
    assert.fail('Missing ' + path);
  };
  await waitFor('A/card.html');
  assert.equal((await post('folders?parent=A&to=B')).status, 201);
  assert.equal((await post('folders?parent=..&to=X')).status, 409);
  assert.equal((await post('rename?from=A&to=New')).status, 204);
  const card = await waitFor('New/card.html');
  const note = () => readFile(join(directory, 'New', 'review.note.md'), 'utf8');
  assert.match(await note(), /File: assets\/New\/card.html/);
  const png = {
    to: 'New/B',
    name: 'ref.png',
    data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aZ0AAAAASUVORK5CYII='
  };
  assert.equal((await post('import', png, 'null')).status, 403);
  assert.equal((await post('import', { ...png, data: 'abcd' })).status, 400);
  assert.equal((await post('import', { ...png, name: '../ref.png' })).status, 400);
  assert.equal((await post('import', { ...png, to: '..' })).status, 409);
  assert.equal((await post('import', { ...png, name: 'x.js' })).status, 400);
  assert.equal(await (await post('import', png)).json(), 'New/B/ref.png');
  assert.equal(await (await post('import', png)).json(), 'New/B/ref (2).png');
  const ref = await waitFor('New/B/ref.png');
  assert.equal(ref.image, true);
  assert.equal((await fetch(origin + ref.url + '&focus')).status, 409);
  assert.equal((await fetch(origin + ref.url)).headers.get('content-type').split(';')[0], 'image/png');
  assert.equal((await post('relocate', [{ ...card, to: '../evil.html' }])).status, 409);
  assert.equal((await post('relocate', [{ ...card, to: 'New/card.html' }])).status, 409);
  const moved = await post('move', { to: 'New/B', items: [card], revisions: true });
  const [revision] = await moved.json();
  assert.match(await note(), /File: assets\/New\/B\/card.html/);
  await waitFor(revision.path);
  assert.equal((await post('relocate', [{ ...revision, to: 'New/card.html' }])).status, 200);
  assert.match(await note(), /File: assets\/New\/card.html/);
  const current = await waitFor('New/card.html');
  await writeFile(join(directory, current.path), 'External edit');
  assert.equal((await post('relocate', [{ ...current, to: 'New/B/card.html' }])).status, 409);
  assert.equal(await readFile(join(directory, current.path), 'utf8'), 'External edit');
});

test('saved revisions survive external edits, reject stale restores and preserve both files', async t => {
  const root = await workspace(t);
  const directory = join(root, 'Designs ñ');
  await mkdir(directory);
  const path = join(directory, 'Test.html');
  await writeFile(path, html);
  const app = await startCanvas({ directory, port: 0, prefix: './', historyRoot: join(root, 'history') });
  t.after(app.close);
  const origin = new URL(app.url).origin;
  const request = (file, action, id, name) => fetch(app.url + 'versions', {
    method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ ...file, action, id, name })
  });
  const [first] = await indexAssets(app.url);
  const [saved] = await (await request(first, 'save', null, 'Original')).json();
  assert.equal((await (await request(first, 'save')).json()).length, 1);
  assert.equal(await (await fetch(origin + saved.url)).text(), html);
  assert.equal((await fetch(origin + saved.url + '&focus')).status, 403);
  assert.equal((await fetch(origin + saved.url, { headers: { Origin: 'null' } })).status, 403);
  await writeFile(path, 'Newer content');
  assert.equal((await request(first, 'restore', saved.id)).status, 409);
  assert.equal(await readFile(path, 'utf8'), 'Newer content');
  await new Promise(resolve => setTimeout(resolve, 100));
  const [current] = await indexAssets(app.url);
  assert.equal((await request(current, 'restore', '../bad')).status, 409);
  assert.equal((await request(current, 'restore', saved.id)).status, 200);
  assert.equal(await readFile(path, 'utf8'), html);
  await new Promise(resolve => setTimeout(resolve, 100));
  const [restored] = await indexAssets(app.url);
  const rows = await (await request(restored, 'list')).json();
  assert.equal(rows.length, 2);
  const backup = rows.find(r => r.name === 'Before restore');
  const variant = await (await request(restored, 'variant', backup.id)).json();
  assert.equal(await readFile(join(directory, variant), 'utf8'), 'Newer content');
  assert.equal(await readFile(path, 'utf8'), html);
  assert.equal((await (await request(restored, 'delete', backup.id)).json()).length, 1);
});

import { validateWorkspace } from '../src/portability.js';
import { contextText, draftKey, reconcile } from '../src/context.js';
import { versionStore } from '../src/versions.js';

test('workspace imports filter missing paths and reject unsafe shapes or revisions', () => {
  const data = { format:'Open Canvas', version:1, folders:[['A',0]], sizes:[{file:'A/x.svg',folder:'A',value:[120,90,1]}],
    marks:[['A/x.svg',{approved:true}],['missing.html',{size:true}]],
    scopes:[{folder:'A',positions:[['A/x.svg',[40,22]]],view:{left:0,top:42,zoom:75,free:true}}],
    settings:{folder:'A',expanded:['A'],background:'dark',comparison:'Grid',hidden:false,tool:'select',pins:true,stopped:false} };
  const parse = value => validateWorkspace(value, new Set(['A/x.svg']),new Set(['A']));
  const {workspace,skipped} = parse(data);
  assert.deepEqual(skipped,['missing.html']);
  assert.equal(workspace.marks.length,1);
  assert.deepEqual(workspace.scopes,data.scopes);
  for (const change of [{version:2},{folders:[['../A',1]]},{sizes:[{file:'A/x.svg',value:[1,1,0]}]},
      {marks:[['A/x.svg',{track:true}]]},{scopes:[{folder:'',positions:[['A/x.svg',[NaN,1]]]}]}])
    assert.throws(() => parse({...data,...change}));
});

test('compact context deduplicates and protects edits across detail and reference changes', () => {
  const target = {file:'assets/Test.html',target:'.hero',bounds:'0,0,320,40',text:'Hola'};
  const compact = contextText([target,target]) + '\n\nTask: ';
  assert.equal(compact,'In "assets/Test.html"\nTarget: .hero\n\nTask: ');
  const detailed = contextText([target],true) + '\n\nTask: ';
  const edit = 'Hazlo más claro.\nMantén la tipografía.';
  assert.equal(reconcile(compact,compact + edit,detailed),detailed + edit);
  assert.equal(reconcile(detailed,detailed + edit,compact),compact + edit);
  assert.equal(reconcile(compact,edit,detailed),edit);
  const custom = detailed.replace('.hero', '.custom') + 'Keep this example:\nBounds: 0,0,320,40';
  assert.equal(reconcile(detailed, custom, compact), compact.replace('.hero', '.custom') + 'Keep this example:\nBounds: 0,0,320,40');
  assert.equal(reconcile(compact,compact + edit,'Reference: X\n' + compact),'Reference: X\n' + compact + edit);
});

test('prompt drafts follow intent, selection and version, independent of presentation', () => {
  const file = { file: 'assets/card.html' };
  const target = { ...file, target: '#buy' };
  const region = { ...file, region: 'x=20 y=3 w=8 h=9', viewport: '320x240' };
  const key = (...links) => draftKey('reference', links);
  assert.equal(key(target), key({ ...target, text: 'Buy', bounds: '1,2,3,4' }));
  const contexts = [key(file), key({ file: 'assets/other.html' }), key(target), key(file,target),
    key({ ...target, version: 'snapshot' }), key(region), key({ ...region, viewport: '640x480' }),
    draftKey('edit', [target]), draftKey('variation', [target]), draftKey('edit', [target], ['A.note.md'])];
  assert.equal(new Set(contexts).size, contexts.length);
});

test('renaming keeps version order and the mirrored index survives a torn file', async t => {
  const root = await workspace(t);
  const store = versionStore('current', root);
  await store.save('A.html',Buffer.from('a'),'First');
  await store.save('A.html',Buffer.from('b'),'Second');
  const previous = await store.list('A.html');
  await store.update('A.html',previous[0].id,'New name');
  await writeFile(join(root,'current','index.json'),'{');
  const after = await store.list('A.html');
  assert.deepEqual(after.map(r => r.time),previous.map(r => r.time));
  assert.equal(after[0].name,'New name');
  await store.move([['A.html','Folder/B.html']]);
  assert.equal((await store.list('Folder/B.html')).length,2);
});
