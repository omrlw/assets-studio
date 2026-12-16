export function artSize(tile) {
  const child = tile.art.firstElementChild;
  if (child?.contentWindow) return [child.clientWidth, child.clientHeight];
  if (tile.art.clientWidth && (child?.localName === 'img' || child?.comparisonStill)) return [tile.art.clientWidth, tile.art.clientHeight];
  return [Math.round(tile.w / tile.scale), Math.round(tile.h / tile.scale)];
}

export async function sourceText(asset, signal) {
  if (asset.excerpt !== undefined && !asset.partial) return asset.excerpt;
  const response = await fetch(asset.url, { signal });
  if (!response.ok) throw Error('Preview unavailable');
  return response.text();
}

// All executable previews use the same opaque sandbox, including saved versions and captures.
export function preview(asset, mode = 'focus') {
  const image = asset.image || mode === 'image';
  const media = document.getElementById(image ? 'svg' : 'html').content.firstElementChild.cloneNode(true);
  media.title = asset.name;
  media.hasInspector = !image && mode === 'focus';
  media.src = image ? asset.url : asset.url + '&' + mode;
  return media;
}

// Explorer rows can borrow a live document or a finished still, never start another document.
export async function thumbnail(tile) {
  const { tree, asset, art } = tile;
  if (!tree?.isConnected || tree.thumbnail === asset || asset.heavy || asset.format === 'md') return;
  const media = art.firstElementChild;
  if (asset.format === 'html' && (!media || media.onload || media.comparisonStill)) return;
  if (media?.contentWindow && !tile.manual && !tile.flags.size && tile.measuredURL !== asset.url) return;
  if (!tree.checkVisibility({ contentVisibilityAuto: true })) return;
  tree.thumbnail = asset;
  let image;
  if (asset.format !== 'html') {
    image = preview(asset, 'image');
    image.loading = 'lazy';
    image.draggable = false;
  } else if (media.localName === 'canvas') {
    image = document.createElement('canvas');
    const scale = 64 / Math.max(media.width, media.height);
    image.width = Math.max(1, Math.round(media.width * scale));
    image.height = Math.max(1, Math.round(media.height * scale));
    image.getContext('2d').drawImage(media, 0, 0, image.width, image.height);
  } else {
    try {
      const { still } = await import('./svg-export.js');
      image = await still(media, 64);
    } catch { return; }
  }
  if (tree.thumbnail === asset) tree.firstElementChild.replaceWith(image);
}

// Bound both running documents and the work needed to produce missing stills.
export function adaptiveRenderer(state, { decorate, reportIssue, notify }) {
  const frames = new WeakMap();
  const onscreen = new Set();
  // Immutable revisions double as cache keys. Map order is least recently used first.
  const stills = new Map();
  let pixels = 0;
  function discard(asset) {
    const image = stills.get(asset);
    if (!image) return;
    stills.delete(asset);
    pixels -= image.width * image.height;
    if (!image.isConnected) image.width = image.height = 0;
  }
  const retained = new Set();
  let moving, redraw, imageFrame, target;
  const images = new Set();
  function loadImages() {
    imageFrame = 0;
    if (moving || document.hidden) return;
    const view = state();
    for (const art of images.values().take(24)) {
      images.delete(art);
      if (onscreen.has(art)) render(art, view);
    }
    if (images.size) imageFrame = requestAnimationFrame(loadImages);
  }
  function reset() {
    clearTimeout(moving);
    cancelAnimationFrame(redraw);
    cancelAnimationFrame(imageFrame);
    moving = redraw = 0;
    images.clear();
    for (const art of retained) release(art);
    retained.clear();
    queue.clear();
  }
  function refresh() {
    reset();
    const view = state();
    const { selected, selection, zoom, paused, stage, center, inspecting, anchors } = view;
    if (document.hidden || view.suspended) return;
    if (paused || stage) target = null;
    if (stage) {
      // A fitted comparison is visible before IntersectionObserver delivers its first entries.
      const page = stage.page ?? [selected];
      if (!stage.manualZoom) for (const tile of page) onscreen.add(tile.art);
      for (const art of onscreen) {
        if (page.includes(art.parentElement)) render(art, view, true);
        else release(art);
      }
      return;
    }
    // A layout change can move a tile beneath a stationary pointer without pointermove.
    if (inspecting && !paused) {
      const hovered = document.querySelector('.tile .art:hover');
      if (hovered && onscreen.has(hovered)) target = hovered.parentElement;
    }
    const ranked = [];
    const focused = document.activeElement;
    const midpoint = center();
    for (const art of onscreen) {
      const tile = art.parentElement;
      const { asset } = tile;
      const current = art.firstElementChild;
      const live = !!current?.contentWindow;
      const hot = tile === target || tile === selected || tile.reveal || current === focused;
      // Projected area as the side length of an equivalent square, in CSS pixels.
      const size = Math.sqrt(tile.w * tile.h) * zoom / 100;
      const native = asset.format === 'html' || asset.liveSVG;
      if (!hot && size < 16) {
        // A tiny tile may reuse an existing image, never start a new capture.
        if (live || art.job || current?.comparisonStill || (!current && stills.has(asset))) {
          if (native) lightweight(art, view, true);
          else showImage(art);
        }
        continue;
      }
      if (!live && !native && !anchors.has(tile) && !tile.reveal && !(inspecting && hot)) {
        if (!current || current.comparisonStill) images.add(art);
        continue;
      }
      let priority;
      if (current === focused || tile.reveal) priority = -4;
      else if (tile === selected) priority = -3;
      else if (hot) priority = -2;
      else if (selection.has(tile)) priority = -1;
      else {
        const dx = midpoint.x - tile.x - tile.w / 2, dy = midpoint.y - tile.y - tile.h / 2;
        priority = dx * dx + dy * dy;
      }
      const eligible = !paused && !asset.image && asset.format !== 'md' && (hot || size >= (live ? 95 : 125));
      ranked.push({ art, priority, live, eligible });
    }
    ranked.sort((a, b) => a.priority - b.priority);
    let budget = onscreen.size > 40 ? 5 : navigator.hardwareConcurrency <= 4 ? 6 : 10;
    // Reserve the budget in priority order. Retire live frames before starting cold captures.
    const cold = [];
    for (const { art, eligible, live } of ranked) {
      const cost = art.parentElement.asset.heavy ? 2 : 1;
      const run = eligible && cost <= budget;
      if (run) budget -= cost;
      if (live || run) render(art, view, run);
      else cold.push(art);
    }
    for (const art of cold) render(art, view);
    if (images.size) loadImages();
  }
  function schedule() {
    if (!redraw && !moving && !document.hidden) redraw = requestAnimationFrame(refresh);
  }
  function cancel(art) {
    queue.delete(art);
    images.delete(art);
    art.job?.controller.abort();
    art.job = null;
  }
  function replace(art, media) {
    clearTimeout(art.loadTimer);
    if (media) {
      art.replaceChildren(media);
      if (media.asset) thumbnail(art.parentElement);
    } else if (art.firstChild) art.replaceChildren();
  }
  function release(art) {
    cancel(art);
    replace(art);
    const overlays = art.parentElement.querySelectorAll('.pin,[data-resize]');
    if (!overlays.length) return;
    const { capture } = state();
    for (const node of overlays) if (node !== document.activeElement && node !== capture) node.remove();
  }
  function showImage(art) {
    cancel(art);
    const { asset } = art.parentElement;
    if (art.firstElementChild?.getAttribute('src') === asset.url) return;
    replace(art, preview(asset, 'image'));
  }

  // A mounted document keeps its window and input state across mode changes.
  function configure(frame, view) {
    const art = frame.parentElement, tile = art.parentElement;
    const { stage } = view;
    const autoFit = !stage && !tile.manual && !tile.flags.size;
    const mode = stage?.paused ? 'paused' : stage ? 'expanded' : autoFit ? 'auto' : 'fixed';
    if (frame.mode !== mode) {
      art.failed = null;
      frame.mode = mode;
      frame.contentWindow.postMessage({ preview: mode, measure: tile.measuredURL !== tile.asset.url }, '*');
    }
    if (stage?.paused) capture(art, tile.comparisonViewport, 1440, true);
  }
  function loaded() {
    this.onload = null;
    if (!this.isConnected) return;
    const art = this.parentElement, tile = art.parentElement;
    clearTimeout(art.loadTimer);
    art.querySelector('canvas')?.remove();
    if (tile.reading) this.contentWindow.postMessage({ inspect: 'restore', ...tile.reading }, '*');
    const view = state();
    configure(this, view);
    decorate(tile, true);
    if (!view.stage) thumbnail(tile);
  }
  function render(art, view, live = false) {
    const tile = art.parentElement;
    const { asset } = tile;
    const { stage, cursor } = view;
    decorate(tile);
    if (asset.format === 'md') return;
    const current = art.firstElementChild;
    if (stage?.paused && current?.comparisonStill === tile.comparisonViewport) return;
    if (!live && (asset.format === 'html' || asset.liveSVG)) return lightweight(art, view);
    if (!live || asset.image) return showImage(art);
    if (!stage?.paused) cancel(art);

    const tabIndex = cursor ? 0 : -1;
    if (current?.contentWindow) {
      if (current.tabIndex !== tabIndex) current.tabIndex = tabIndex;
      if (current.onload) return;
      return configure(current, view);
    }
    const focus = stage || asset.format === 'svg' || view.anchors.has(tile);
    const frame = preview(asset, focus ? 'focus' : 'run');
    frame.tabIndex = tabIndex;
    frame.onload = loaded;
    art.failed = null;
    if (!stage && current?.asset === asset) art.prepend(frame);
    else replace(art, frame);
    art.loadTimer = setTimeout(() => {
      if (!frame.isConnected) return;
      reportIssue(tile, { type: 'Resource', message: 'Preview is slow to load. Recheck to retry.', warning: true });
    }, 10000);
    frames.set(frame.contentWindow, art);
  }

  // A comparison still belongs only to the current viewport. Canvas thumbnails
  // share the same workers and cancellation rules but can enter the LRU cache.
  const queue = new Map();
  const concurrency = navigator.hardwareConcurrency <= 4 ? 1 : 2;
  let running = 0;
  function capture(art, key, limit, comparison = false) {
    if (art.job && (art.job.limit !== limit || art.job.key !== key)) cancel(art);
    if (art.job || art.failed === key) return;
    queue.set(art, { key, limit, comparison });
    if (running < concurrency) pump();
  }
  async function pump() {
    running++;
    while (!moving && !document.hidden && queue.size) {
      const [art, request] = queue.entries().next().value;
      const { key, limit, comparison } = request;
      queue.delete(art);
      const tile = art.parentElement, asset = tile.asset;
      art.job = request;
      request.controller = new AbortController();
      const { signal } = request.controller;
      try {
        const { renderCanvas } = await import('./svg-export.js');
        signal.throwIfAborted();
        const image = await renderCanvas(tile, null, signal, request);
        if (signal.aborted) {
          image.width = image.height = 0;
          continue;
        }
        if (comparison) image.comparisonStill = key;
        else {
          Object.assign(image, { asset, key, limit });
          discard(asset);
          stills.set(asset, image);
          pixels += image.width * image.height;
          while (pixels > 6 * 1024 ** 2 || stills.size > 180) discard(stills.keys().next().value);
        }
        replace(art, image);
        art.failed = null;
      } catch {
        if (signal.aborted) continue;
        art.failed = key;
        if (comparison) notify('Snapshot unavailable · Dynamic content may still change');
        else if (stills.get(asset)?.key === key) replace(art, stills.get(asset));
        else if (asset.format === 'svg' && !state().paused) showImage(art);
        else replace(art);
      } finally {
        if (art.job === request) art.job = null;
      }
    }
    running--;
  }
  function lightweight(art, { paused, zoom }, tiny = false) {
    const tile = art.parentElement;
    const { asset, reading, scale } = tile;
    if (!tiny && asset.format === 'svg' && !asset.dynamic) return showImage(art);
    if (art.firstElementChild?.comparisonStill) replace(art);
    const current = art.firstElementChild;
    const key = [tile.w, tile.h, scale, reading?.x || 0, reading?.y || 0].join('/');
    const cached = current?.key === key ? current : stills.get(asset);
    const longestSide = Math.max(tile.w, tile.h) * zoom / 100;
    const limit = longestSide <= 56 ? 112 : paused && longestSide > 128 ? 512 : 256;
    if (tiny && cached?.key !== key) {
      cancel(art);
      return replace(art);
    }
    if ((tiny || !current?.contentWindow) && cached?.key === key) {
      if (cached !== current) {
        stills.delete(asset);
        stills.set(asset, cached);
        replace(art, cached);
      }
      if (tiny || paused || cached.limit >= limit) return cancel(art);
    }
    capture(art, key, limit);
  }
  function leave(art, keep = false) {
    onscreen.delete(art);
    if (target === art.parentElement) target = null;
    if (keep && retained.size < 6 && art.firstElementChild?.contentWindow) {
      cancel(art);
      retained.add(art);
    } else release(art);
  }
  const observer = new IntersectionObserver(entries => {
    for (const { target: art, isIntersecting } of entries) {
      if (isIntersecting && art.isConnected && !art.parentElement.hidden) {
        retained.delete(art);
        onscreen.add(art);
      } else if (onscreen.has(art)) leave(art, moving);
    }
    schedule();
  }, { root: document.getElementById('viewport') });
  return {
    onscreen, observer, schedule, refresh,
    source(source) {
      const art = frames.get(source);
      if (onscreen.has(art) && art.firstElementChild?.contentWindow === source) return art;
    },
    invalidate({ asset, art }, reload = false) {
      discard(asset);
      art.failed = null;
      if (reload) return release(art);
      cancel(art);
      art.querySelector('canvas')?.remove();
    },
    forget(art, removed = false) {
      if (removed) discard(art.parentElement.asset);
      observer.unobserve(art);
      retained.delete(art);
      leave(art);
    },
    suspend() {
      reset();
      target = null;
      for (const art of onscreen) release(art);
    },
    prioritize(tile, immediate = false) {
      const view = state();
      if (document.hidden || view.suspended || (!view.stage && view.paused)) return;
      if (!view.stage && target !== tile) {
        target = tile;
        schedule();
      }
      if (immediate && !tile.asset.image && !tile.art.firstElementChild?.contentWindow) {
        render(tile.art, view, true);
      }
    },
    navigate() {
      if (!moving) {
        cancelAnimationFrame(redraw);
        redraw = 0;
        queue.clear();
        images.clear();
        for (const art of onscreen) if (art.job && !art.firstElementChild?.contentWindow) cancel(art);
      }
      clearTimeout(moving);
      moving = setTimeout(() => {
        moving = null;
        schedule();
      }, 95);
    }
  };
}

// Loading a disposable frame and waiting for its reply share a bounded lifetime.
export async function frameEvent(target, type, signal) {
  signal?.throwIfAborted();
  const { promise, resolve, reject } = Promise.withResolvers();
  const timer = setTimeout(reject, 3000, Error('Frame unavailable'));
  target.addEventListener(type, resolve);
  signal?.addEventListener('abort', reject);
  try { return await promise; }
  finally {
    clearTimeout(timer);
    target.removeEventListener(type, resolve);
    signal?.removeEventListener('abort', reject);
  }
}

// Private ports keep large selections and snapshots out of the global message handler.
export async function requestFrame(frame, message, signal) {
  signal?.throwIfAborted();
  const { port1, port2 } = new MessageChannel();
  try {
    frame.postMessage(message, '*', [port2]);
    port1.start();
    return (await frameEvent(port1, 'message', signal)).data;
  } finally { port1.close(); }
}
