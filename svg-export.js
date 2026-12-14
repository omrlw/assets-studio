const round = n => Math.round(n * 1000) / 1000;
const px = value => parseFloat(value) || 0;
const transparent = color => color === 'rgba(0, 0, 0, 0)' || color === 'transparent';

function add(parent, tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null) continue;
    const alpha = typeof value === 'string' && value.match(/^rgba\(([\d, ]+), ([\d.]+)\)$/);
    if (alpha) {
      node.setAttribute(key, 'rgb(' + alpha[1] + ')');
      node.setAttribute(key === 'stop-color' ? 'stop-opacity' : key + '-opacity', alpha[2]);
    } else node.setAttribute(key, typeof value === 'number' ? round(value) : value);
  }
  parent?.append(node);
  return node;
}

// Measure a temporary copy with scripts disabled. Never change the live design.
async function editableSVG(source, width, height) {
  const frame = document.createElement('iframe');
  frame.sandbox = 'allow-same-origin';
  frame.src = 'measure';
  Object.assign(frame.style, { position: 'fixed', visibility: 'hidden', border: '0', width: width + 'px', height: height + 'px' });
  try {
    await new Promise(resolve => {
      frame.onload = resolve;
      document.body.append(frame);
    });
    const doc = frame.contentDocument;
    doc.replaceChild(doc.importNode(source.documentElement, true), doc.documentElement);
    const style = doc.createElement('style');
    style.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}';
    doc.head.append(style);
    // Resolve font-relative lengths before reading generated backgrounds.
    void doc.body.offsetWidth;
    await doc.fonts.ready;
    expandPseudoElements(doc, style);
    const svg = add(null, 'svg', { width, height, viewBox: '0 0 ' + width + ' ' + height });
    // Avoid scanning the growing SVG for every paint and shadow.
    const counts = { shadow: 0, paint: 0 };
    function nextId(type) {
      let id;
      do {
        id = type + '-' + counts[type]++;
      } while (doc.getElementById(id));
      return id;
    }
    draw(doc.body, svg, nextId);
    return svg.childElementCount ? svg : null;
  } finally {
    frame.remove();
  }
}

// Give generated decorations a real box so flex/grid position them for us.
function expandPseudoElements(doc, style) {
  const generated = [];
  for (const el of doc.querySelectorAll('body, body *:not(svg, svg *)')) {
    for (const side of ['before', 'after']) {
      const css = getComputedStyle(el, '::' + side);
      if (css.content === 'none' || css.content === 'normal') continue;
      const span = doc.createElement('span');
      span.textContent = css.content.replace(/^"|"$/g, '');
      for (const prop of css) span.style.setProperty(prop, css.getPropertyValue(prop));
      generated.push({ el, side, span });
    }
  }
  if (!generated.length) return;
  style.textContent += '*::before,*::after{content:none!important}';
  for (const { el, side, span } of generated) el[side === 'before' ? 'prepend' : 'append'](span);
}

function draw(el, parent, nextId) {
  const css = getComputedStyle(el);
  if (css.display === 'none' || css.visibility === 'hidden' || css.opacity === '0') return;
  const { x, y, width, height } = el.getBoundingClientRect();
  const group = add(parent, 'g', { opacity: css.opacity === '1' ? null : css.opacity });
  const radius = css.borderTopLeftRadius;
  const rx = Math.min(width / 2, height / 2, radius.endsWith('%') ? px(radius) * width / 100 : px(radius));
  const box = { x, y, width, height, rx: rx || null };
  if (css.boxShadow !== 'none') shadow(group, box, css.boxShadow, nextId);
  if (!transparent(css.backgroundColor)) add(group, 'rect', { ...box, fill: css.backgroundColor });
  if (css.backgroundImage !== 'none') gradient(group, box, css.backgroundImage, nextId);
  borders(group, box, css);
  if (el.localName === 'svg') {
    drawVector(el, group, css);
  } else {
    for (const child of el.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) draw(child, group, nextId);
      if (child.nodeType === Node.TEXT_NODE && child.data.trim()) drawText(child, group, css);
    }
  }
  if (!group.childElementCount) group.remove();
  else if (group.childElementCount === 1 && !group.hasAttributes()) group.replaceWith(group.firstElementChild);
}

function shadow(group, box, value, nextId) {
  for (const layer of value.split(/,\s+(?=rgba?\()/).reverse()) {
    if (layer.includes('inset')) continue;
    const fill = layer.match(/rgba?\([^)]+\)/)?.[0];
    const [x, y, blur, spread = 0] = [...layer.matchAll(/-?[\d.]+px/g)].map(match => px(match[0]));
    if (!fill || !blur || Math.min(box.width, box.height) + 2 * spread <= 0) continue;
    const id = nextId('shadow');
    const filter = add(add(group, 'defs'), 'filter', { id, x: '-100%', y: '-100%', width: '300%', height: '300%' });
    add(filter, 'feGaussianBlur', { stdDeviation: blur / 2 });
    add(group, 'rect', { x: box.x + x - spread, y: box.y + y - spread, width: box.width + 2 * spread,
      height: box.height + 2 * spread, rx: box.rx, fill, filter: 'url(#' + id + ')' });
  }
}

function borders(group, { x, y, width, height, rx }, css) {
  const sides = ['Top', 'Right', 'Bottom', 'Left'];
  const widths = sides.map(s => px(css['border' + s + 'Width']));
  if (!widths.some(Boolean)) return;
  if (css.border && css.borderStyle === 'solid' && !transparent(css.borderColor)) {
    const w = widths[0];
    add(group, 'rect', { x: x + w/2, y: y + w/2, width: width - w, height: height - w,
      rx: rx && Math.max(0, rx-w/2), stroke: css.borderColor, 'stroke-width': w, fill: 'none' });
    return;
  }
  const [t, r, b, l] = widths;
  const outer = [[x,y], [x+width,y], [x+width,y+height], [x,y+height]];
  const inner = [[x+l,y+t], [x+width-r,y+t], [x+width-r,y+height-b], [x+l,y+height-b]];
  sides.forEach((side, i) => {
    const w = widths[i], color = css['border' + side + 'Color'];
    if (!w || transparent(color)) return;
    const j = (i+1)%4;
    if (css['border' + side + 'Style'] === 'dashed') {
      const mid = k => outer[k].map((v, axis) => round((v + inner[k][axis])/2));
      add(group, 'path', { d: 'M' + mid(i) + 'L' + mid(j), stroke: color, 'stroke-width': w, 'stroke-dasharray': w*3 + ' ' + w*2 });
    } else {
      add(group, 'polygon', { points: [outer[i],outer[j],inner[j],inner[i]].map(p => p.map(round)).join(' '), fill: color });
    }
  });
}

function gradient(group, box, image, nextId) {
  if (image.startsWith('linear-gradient(')) {
    const stops = [...image.matchAll(/(rgba?\([^)]+\))(?:\s+([\d.]+)%)?/g)];
    if (stops.length < 2) return;
    const direction = image.slice(16).split(',')[0];
    const degrees = { 'to right': 90, 'to left': 270, 'to top': 0, 'to bottom': 180 };
    const angle = (direction.endsWith('deg') ? px(direction) : degrees[direction] ?? 180) * Math.PI / 180;
    const dx = Math.sin(angle), dy = -Math.cos(angle);
    const size = (Math.abs(dx * box.width) + Math.abs(dy * box.height)) / 2;
    const x = box.x + box.width/2, y = box.y + box.height/2;
    const id = nextId('paint');
    const paint = add(add(group, 'defs'), 'linearGradient', { id, gradientUnits: 'userSpaceOnUse',
      x1: x - dx * size, y1: y - dy * size, x2: x + dx * size, y2: y + dy * size });
    stops.forEach(([, color, position], i) => add(paint, 'stop', {
      offset: position ? px(position)/100 : i/(stops.length-1), 'stop-color': color
    }));
    add(group, 'rect', { ...box, fill: 'url(#' + id + ')' });
    return;
  }
  // Expand repeating hard stops into independent bars. SVG patterns do not import.
  if (!image.startsWith('repeating-linear-gradient(')) return;
  const stops = [...image.matchAll(/(rgba?\([^)]+\))\s+([\d.]+)px/g)];
  const step = px(stops.at(-1)?.[2]);
  if (!step || box.height / step > 1000) return;
  for (let y = 0; y < box.height; y += step) {
    for (let i = 0; i < stops.length - 1; i++) {
      const [, fill, offset] = stops[i];
      const start = y + px(offset);
      const height = Math.min(box.height, y + px(stops[i+1][2])) - start;
      if (height > 0 && !transparent(fill)) add(group, 'rect', { ...box, y: box.y + start, height, fill });
    }
  }
}

function drawText(node, group, css) {
  const range = node.ownerDocument.createRange();
  const lines = [];
  for (const word of node.data.matchAll(/\S+/g)) {
    range.setStart(node, word.index);
    range.setEnd(node, word.index + word[0].length);
    const box = range.getBoundingClientRect();
    const last = lines.at(-1);
    if (last && last.y === box.y) last.text += ' ' + word[0];
    else lines.push({ x: box.x, y: box.y, height: box.height, text: word[0] });
  }
  const size = px(css.fontSize);
  const family = css.fontFamily.split(',')[0].replace(/["']/g, '');
  for (const { x, y, height, text } of lines) {
    const label = add(group, 'text', { x, y: y + height/2 + size * .35, fill: css.color,
      'font-family': family, 'font-size': size,
      'font-weight': css.fontWeight, 'letter-spacing': px(css.letterSpacing) || null });
    label.textContent = css.textTransform === 'uppercase' ? text.toUpperCase() : text;
  }
}

function drawVector(svg, parent, css) {
  const m = svg.getScreenCTM();
  const matrix = [m.a,m.b,m.c,m.d,m.e,m.f].map(round).join(' ');
  const group = add(parent, 'g', { transform: 'matrix(' + matrix + ')' });
  for (const key of ['fill','stroke','stroke-width','stroke-linecap','stroke-linejoin']) {
    group.setAttribute(key, css.getPropertyValue(key).replace(/px$/, ''));
  }
  for (const child of svg.children) group.append(child.cloneNode(true));
  for (const use of group.querySelectorAll('use:not([x]):not([y])')) {
    const href = use.getAttribute('href') || use.getAttribute('xlink:href');
    const path = href?.startsWith('#') && svg.getElementById(href.slice(1));
    if (path?.localName !== 'path') continue;
    const shape = path.cloneNode(true);
    shape.removeAttribute('id');
    for (const attr of use.attributes) if (attr.localName !== 'href') shape.setAttribute(attr.name, attr.value);
    use.replaceWith(shape);
  }
  for (const key of ['fill', 'stroke']) {
    for (const node of group.querySelectorAll('[' + key + '="currentColor" i]')) node.setAttribute(key, css.color);
  }
}

// Freeze viewport units to the design's viewBox so resizing the SVG scales once.
function browserSVG(doc, width, height) {
  const units = { w: width, h: height, min: Math.min(width, height), max: Math.max(width, height) };
  const pixels = css => css.replace(/(\d*\.?\d+)[dls]?v(w|h|min|max)\b/gi,
    (_, value, unit) => Number((value * units[unit.toLowerCase()] / 100).toFixed(4)) + 'px');
  for (const style of doc.querySelectorAll('style')) style.textContent = pixels(style.textContent);
  for (const node of doc.querySelectorAll('[style]')) node.setAttribute('style', pixels(node.getAttribute('style')));
  const root = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  root.setAttribute('width', width);
  root.setAttribute('height', height);
  root.setAttribute('style', `all:initial;width:${width}px;height:${height}px`);
  const content = doc.createElementNS(root.namespaceURI, 'foreignObject');
  content.setAttribute('width', '100%');
  content.setAttribute('height', '100%');
  // The parsed document is disposable. Move its root into the SVG once.
  content.append(doc.documentElement);
  root.append(content);
  return root;
}

export function canVectorize(source) {
  const doc = new DOMParser().parseFromString(source, 'text/html');
  if (doc.querySelector('canvas, script, video, iframe, object, embed, img, image, foreignObject')) return false;
  for (const node of doc.querySelectorAll('style, [style]')) {
    const css = node.localName === 'style' ? node.textContent : node.getAttribute('style');
    if (/\b(?:url|conic-gradient|radial-gradient|perspective|rotate3d)\s*\(|(?:clip-path|backdrop-filter|mask-image)\s*:/i.test(css)) return false;
  }
  return true;
}

function parseHTML(source) {
  const doc = new DOMParser().parseFromString(source, 'text/html');
  doc.querySelectorAll('script, iframe, object, embed, meta, base, link, head title, noscript').forEach(node => node.remove());
  for (const node of doc.querySelectorAll('*')) {
    for (let i = node.attributes.length - 1; i >= 0; i--) {
      const attr = node.attributes[i];
      if (/^on/i.test(attr.name) || (/^(href|src)$/.test(attr.localName) && !/^(#|data:image\/)/i.test(attr.value))) {
        node.removeAttributeNode(attr);
      }
    }
  }
  return doc;
}

function snapshot(frame, limit, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(fail, 3000);
    function close() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', fail);
      port1.close();
    }
    function fail() { close(); reject(Error('Frame unavailable')); }
    signal?.addEventListener('abort', fail, { once: true });
    port1.onmessage = ({ data }) => {
      if (typeof data !== 'string') return fail();
      close();
      resolve(data);
    };
    try { frame.postMessage({ capture: 'still', limit }, '*', [port2]); }
    catch { fail(); }
  });
}

async function raster(source, maxSize) {
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source);
  await image.decode();
  const canvas = document.createElement('canvas');
  if (!image.naturalWidth || !image.naturalHeight) throw Error('Empty viewport');
  const scale = Math.min(2, maxSize / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function htmlImage(source, width, height) {
  return new XMLSerializer().serializeToString(browserSVG(parseHTML(source), width, height));
}

// Test alpha, never color variance. Solid colors and fine outlines are valid.
function visible(canvas) {
  const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) return true;
  canvas.width = canvas.height = 0;
  return false;
}

export async function still(frame, limit = 512, signal) {
  const width = frame.clientWidth, height = frame.clientHeight;
  if (!width || !height) throw Error('Missing viewport');
  for (let attempt = 0; attempt < 2; attempt++) {
    const view = await snapshot(frame.contentWindow, limit, signal);
    signal?.throwIfAborted();
    if (!frame.isConnected || width !== frame.clientWidth || height !== frame.clientHeight) throw Error('Viewport changed');
    const image = await raster(htmlImage(view, width, height), limit);
    if (signal?.aborted || !frame.isConnected || width !== frame.clientWidth || height !== frame.clientHeight) {
      image.width = image.height = 0;
      throw Error('Viewport changed');
    }
    if (limit > 1440 || visible(image)) return image;
    if (!attempt) await new Promise(resolve => setTimeout(resolve, 280));
  }
  throw Error('Transparent capture');
}

export async function executed(asset, width, height, limit, signal, reading) {
  const frame = document.createElement('iframe');
  frame.sandbox = 'allow-scripts';
  frame.tabIndex = -1;
  frame.inert = true;
  frame.className = 'capture-frame';
  frame.width = width;
  frame.height = height;
  frame.src = asset.url + '&capture';
  try {
    await new Promise((resolve, reject) => {
      signal?.throwIfAborted();
      const timer = setTimeout(fail, 3000);
      function cleanup() { clearTimeout(timer); signal?.removeEventListener('abort', fail); }
      function fail() { cleanup(); reject(Error('Capture cancelled')); }
      frame.onload = () => { cleanup(); resolve(); };
      signal?.addEventListener('abort', fail, { once: true });
      document.body.append(frame);
    });
    if (reading) frame.contentWindow.postMessage({ inspect: 'restore', ...reading }, '*');
    return await still(frame, limit, signal);
  } finally {
    frame.onload = null;
    frame.remove();
  }
}

export async function thumbnail(asset, width, height, limit, signal, reading) {
  if (!asset.heavy && !asset.dynamic && !asset.responsive && !reading?.y && !reading?.x && asset.format === 'html') {
    const response = await fetch(asset.url, { signal });
    if (!response.ok) throw Error('Preview unavailable');
    const source = await response.text();
    signal.throwIfAborted();
    if (source.length < 2e6 && !/<(?:canvas|script)\b|\bon\w+\s*=|@(?:keyframes|media)|\banimation\s*:/i.test(source)) {
      try {
        const image = await raster(htmlImage(source, width, height), limit);
        if (visible(image)) return image;
      } catch { /* Retry in the sandbox. */ }
    }
  }
  return executed(asset, width, height, limit, signal, reading);
}

export async function png(tile, source, signal) {
  const { art, asset } = tile;
  const frozen = art.querySelector('canvas');
  const frame = art.querySelector('iframe');
  const canvas = frozen?.comparisonStill ? frozen :
    frame ? await still(frame, 4096, signal).catch(error => {
      if (!frame.isConnected || asset.dynamic !== 'graphics') throw error;
      return executed(asset,frame.clientWidth,frame.clientHeight,4096,signal,tile.reading);
    }) :
    asset.format === 'html' || asset.dynamic ?
      await executed(asset, Math.round(tile.w / tile.scale), Math.round(tile.h / tile.scale), 4096, signal, tile.reading) :
      await raster(source, 4096);
  try {
    return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject()));
  } finally {
    if (canvas !== frozen) canvas.width = canvas.height = 0;
  }
}

function serialize(svg, asset) {
  if (!svg.querySelector(':scope > title')) {
    const title = document.createElementNS(svg.namespaceURI, 'title');
    title.textContent = asset.title;
    svg.prepend(title);
  }
  return new XMLSerializer().serializeToString(svg);
}

// The default action returns the full vector directly. Preview is optional.
export async function vector(tile, source, svgExport, download, notify) {
  const { asset, art } = tile;
  const width = art.clientWidth;
  const height = art.clientHeight;
  const doc = parseHTML(source);
  const standalone = doc.body.childElementCount === 1 && doc.body.firstElementChild.localName === 'svg';
  const editable = standalone ? doc.body.firstElementChild : await editableSVG(doc, width, height);
  if (standalone) for (const style of doc.head.querySelectorAll('style')) editable.append(style.cloneNode(true));
  if (!svgExport) {
    if (!editable) throw new Error('No editable shapes');
    return serialize(editable, asset);
  }
  const vectors = [...doc.querySelectorAll('body svg')].filter(node => !node.ownerSVGElement);
  const $ = selector => svgExport.querySelector(selector);
  const options = $('select');
  const previewImage = $('img');
  const hint = $('p');
  options.replaceChildren();
  if (editable) options.add(new Option('Full design · Editable SVG for Figma', 'editable'));
  if (!standalone) {
    options.add(new Option('Full design · Browser SVG', 'full'));
    vectors.forEach((node, i) => options.add(new Option('Vector ' + (i + 1) + ' · Inline SVG', i)));
  }
  options.hidden = options.length < 2;
  const name = asset.name.replace(/\.html$/i, '');
  let browser;
  options.onchange = () => {
    const layers = options.value === 'editable';
    const full = options.value === 'full';
    if (full && !browser) browser = browserSVG(doc, width, height);
    const svg = layers ? editable : full ? browser : vectors[options.value].cloneNode(true);
    hint.textContent = layers ? 'Copy and paste into Figma. Shapes and text are separate. Fonts and CSS effects may differ.'
      : full ? 'Browser SVG. Uses HTML and CSS inside foreignObject. Some vector editors cannot display it.'
      : 'Inline SVG only. Styles inherited from the surrounding HTML may differ.';
    const code = serialize(svg, asset);
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(code);
    previewImage.src = url;
    $('#save-svg').onclick = () => download(url, name + (layers || full || standalone ? '' : '-vector-' + (+options.value + 1)) + '.svg');
    $('#copy-svg').onclick = async () => {
      try {
        await navigator.clipboard.writeText(code);
        svgExport.close();
        notify('SVG copied');
      } catch { hint.textContent = 'Could not copy to the clipboard.'; }
    };
  };
  options.onchange();
  svgExport.showModal();
  svgExport.onclose = () => {
    previewImage.removeAttribute('src');
    options.onchange = $('#copy-svg').onclick = $('#save-svg').onclick = null;
    svgExport.onclose = null;
  };
}
