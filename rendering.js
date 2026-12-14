// A preview is keyed by the immutable asset object. Keep decoded surfaces bounded.
export function previewCache() {
  const images = new Map();
  let bytes = 0;
  function remove(key) {
    const image = images.get(key);
    if (!image) return;
    bytes -= image.width * image.height * 4;
    images.delete(key);
    if (!image.isConnected) image.width = image.height = 0;
  }
  return {
    delete: remove,
    get(key) {
      const image = images.get(key);
      if (image) {
        images.delete(key);
        images.set(key, image);
      }
      return image;
    },
    set(key, image) {
      if (images.get(key) === image) return;
      remove(key);
      images.set(key, image);
      bytes += image.width * image.height * 4;
      while (bytes > 24 * 1024 ** 2 || images.size > 180) remove(images.keys().next().value);
    },
    clear() {
      for (const key of images.keys()) remove(key);
    }
  };
}

// Bound both running documents and the work needed to produce missing stills.
export function adaptiveRenderer(onscreen, state, render, release) {
  const active = new Set();
  const retained = new Set();
  let timer, frame, moving = false, target;
  let imageFrame;
  const images = new Set();
  function loadImages() {
    imageFrame = 0;
    if (moving || document.hidden) return;
    let count = 0;
    for (const art of images) {
      images.delete(art);
      if (onscreen.has(art)) render(art);
      if (++count === 24) break;
    }
    if (images.size) imageFrame = requestAnimationFrame(loadImages);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    cancelAnimationFrame(imageFrame);
    images.clear();
    frame = 0;
    if (document.hidden) return;
    const { selected, zoom, paused, expanded, center, inspecting } = state();
    if (moving && !expanded && !paused) return;
    for (const art of retained) release(art);
    retained.clear();
    // A layout change can move a tile beneath a stationary pointer without pointermove.
    if (inspecting && !paused && !expanded) {
      const hovered = document.querySelector('.tile .art:hover');
      if (hovered && onscreen.has(hovered)) target = hovered.parentElement;
    }
    const candidates = [];
    active.clear();
    queue.clear();
    const ranked = [];
    const focused = document.activeElement;
    for (const art of onscreen) {
      const tile = art.parentElement;
      const { asset } = tile;
      const current = art.firstElementChild;
      const live = !!current?.contentWindow;
      const hot = tile === target || tile.reveal || current === focused;
      const inspect = inspecting && (hot || tile === selected);
      const native = asset.format === 'html' || asset.liveSVG;
      // An ordinary image already at its only detail level needs no work on hover or zoom.
      if (!expanded && !live && !native && !inspect && !tile.reveal && !tile.links?.length) {
        if (!current || current.comparisonStill) images.add(art);
        continue;
      }
      const dx = center.x - tile.x - tile.w / 2, dy = center.y - tile.y - tile.h / 2;
      const priority = hot ? -2 : tile === selected ? -1 : dx * dx + dy * dy;
      ranked.push({ art, priority: live ? -3 : priority });
      if (expanded || paused || asset.image || asset.format === 'md') continue;
      if (!native && !inspect && !tile.reveal && !tile.links?.length) continue;
      const size = Math.sqrt(tile.w * tile.h) * zoom / 100;
      if (!hot && !inspect && size < (tile === selected ? 55 : live ? 95 : 125)) continue;
      candidates.push({ art, weight: asset.heavy ? 2 : 1, priority });
    }
    let budget = onscreen.size > 40 ? 5 : navigator.hardwareConcurrency <= 4 ? 6 : 10;
    for (const { art, weight } of candidates.sort((a, b) => a.priority - b.priority)) {
      if (budget < weight) continue;
      active.add(art);
      budget -= weight;
    }
    // Retire live documents before starting cold captures.
    for (const { art } of ranked.sort((a,b) => a.priority - b.priority)) render(art);
    if (images.size) loadImages();
    pump();
  }
  function schedule() {
    if (!frame && !moving && !document.hidden) frame = requestAnimationFrame(refresh);
  }
  const queue = new Map();
  let running = 0;
  function pump() {
    while (!moving && !document.hidden && running < (navigator.hardwareConcurrency <= 4 ? 1 : 2) && queue.size) {
      const [art, job] = queue.entries().next().value;
      queue.delete(art);
      if (!onscreen.has(art) || active.has(art)) continue;
      running++;
      job().finally(() => {
        running--;
        pump();
      });
    }
  }
  function cancel(art) {
    queue.delete(art);
    images.delete(art);
    art.abort?.abort();
    art.abort = null;
  }
  const observer = new IntersectionObserver(entries => {
    for (const { target: art, isIntersecting } of entries) {
      if (art.isConnected && isIntersecting) {
        retained.delete(art);
        onscreen.add(art);
      }
      else if (onscreen.delete(art)) {
        cancel(art);
        active.delete(art);
        if (target === art.parentElement) target = null;
        if (moving && retained.size < 6 && art.firstElementChild?.contentWindow) retained.add(art);
        else release(art);
      }
    }
    schedule();
  }, { root: document.getElementById('viewport') });
  return {
    active, observer, schedule, cancel, refresh,
    forget(art) {
      observer.unobserve(art);
      retained.delete(art);
      onscreen.delete(art);
      active.delete(art);
      if (target === art.parentElement) target = null;
      release(art);
    },
    suspend() {
      clearTimeout(timer);
      queue.clear();
      cancelAnimationFrame(imageFrame);
      images.clear();
      target = null;
      moving = false;
      cancelAnimationFrame(frame);
      frame = 0;
      for (const art of retained) release(art);
      retained.clear();
      for (const art of onscreen) release(art);
      active.clear();
    },
    prioritize(tile) {
      if (target === tile || document.hidden) return;
      target = tile;
      schedule();
    },
    get target() { return target; },
    enqueue(art, job) {
      if (!art.abort) queue.set(art, job);
      pump();
    },
    navigate() {
      if (!moving) { queue.clear(); images.clear(); }
      moving = true;
      clearTimeout(timer);
      timer = setTimeout(() => { moving = false; schedule(); }, 95);
    }
  };
}

let scripts;
export async function activate(frame) {
  if (frame.focused || !frame.contentWindow) return;
  scripts ??= Promise.all(['inspect.js', 'extract.js'].map(async path => {
    const response = await fetch(path);
    if (!response.ok) throw Error('Cannot load inspector');
    return response.text();
  })).catch(error => { scripts = null; throw error; });
  const source = await scripts;
  if (frame.isConnected && !frame.focused) {
    frame.contentWindow.postMessage({ activate: source }, '*');
    frame.focused = true;
  }
}

// One best bitmap per immutable revision. Never stretch a phone layout into a desktop preview.
export function stillRenderer(renderer, onscreen, stills, showMedia, state) {
  return function lightweight(art) {
    const { stopped, zoom } = state();
    const tile = art.parentElement;
    const asset = tile.asset;
    const current = art.firstElementChild;
    if (asset.format === 'svg' && !asset.dynamic) return showMedia(tile, false);
    const width = Math.round(tile.w / tile.scale), height = Math.round(tile.h / tile.scale);
    const key = [width, height, tile.scale, tile.reading?.x || 0, tile.reading?.y || 0].join('/');
    const limit = stopped ? 512 : zoom < 25 ? 112 : 256;
    const live = current?.contentWindow && !current.onload;
    if (current?.contentWindow && !live) return;
    if (art.abort && art.abort.limit !== limit) renderer.cancel(art);
    const cached = current?.asset === asset && current.key === key ? current : stills.get(asset);
    if (!live && cached?.key === key) {
      if (cached !== current) art.replaceChildren(cached);
      if (cached.limit >= limit) return;
    }
    if (!live && art.failed === key) return;
    renderer.enqueue(art, async () => {
      const controller = art.abort = new AbortController();
      controller.limit = limit;
      const { signal } = controller;
      const valid = () => !signal.aborted && onscreen.has(art) && tile.asset === asset && !renderer.active.has(art);
      try {
        const { still, thumbnail } = await import('./svg-export.js');
        if (!valid()) return;
        let image;
        if (live) {
          try { image = await still(current, limit, signal); }
          catch { signal.throwIfAborted(); }
        }
        image ??= await thumbnail(asset, width, height, limit, signal, tile.reading);
        if (!valid() || !image) {
          if (image) image.width = image.height = 0;
          return;
        }
        Object.assign(image, { asset, key, limit });
        stills.set(asset, image);
        art.replaceChildren(image);
        art.failed = null;
      } catch {
        if (!valid()) return;
        art.failed = key;
        if (cached?.key === key && cached.width) art.replaceChildren(cached);
        else if (asset.format === 'svg' && !stopped) showMedia(tile, false);
        else art.replaceChildren();
      } finally {
        if (art.abort === controller) art.abort = null;
      }
    });
  };
}
