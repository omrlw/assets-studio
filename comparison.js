const $ = selector => document.querySelector(selector);
export async function freezeVariant(tile, current, notify) {
  const signal = current.capture.signal;
  const frame = tile.art.querySelector('iframe');
  if (!frame || frame.onload || frame.capturing) return;
  frame.capturing = true;
  try {
    const { still } = await import('./svg-export.js');
    if (!frame.isConnected || !current.paused || signal.aborted) return;
    const image = await still(frame, 1440, signal);
    if (image && frame.isConnected && current.paused && !signal.aborted) {
      image.comparisonStill = true;
      tile.art.replaceChildren(image);
    }
  } catch {
    if (frame.isConnected && !signal.aborted && current.paused) notify('Snapshot unavailable · Dynamic content may still change');
  } finally {
    frame.capturing = false;
  }
}
export function arrangeComparison(comparison, selected, width, height, requested, zoom) {
  const gallery = $('#gallery');
  const mode = $('#comparison').value;
  const overlay = ['Slider','Opacity','Difference','Before / After'].includes(mode);
  const offset = Math.floor(comparison.items.indexOf(selected) / 12) * 12;
  const items = mode === 'Switch' ? [selected] : comparison.items.slice(offset, offset + 12);
  const previous = comparison.visible;
  comparison.visible = new Set(items);
  for (const t of previous) if (!comparison.visible.has(t)) t.classList.remove('variant');
  $('#blend').hidden = !['Slider','Opacity'].includes(mode);
  $('#recover').hidden = !comparison.origin;
  $('#sync-scroll').hidden = comparison.paused || mode === 'Switch';
  $('#flip').textContent = overlay ? 'Swap' : 'Next';
  gallery.classList.toggle('overlay', overlay);
  gallery.dataset.mode = mode;
  const cols = overlay ? 1 : mode === 'Grid' ? Math.ceil(Math.sqrt(items.length)) : items.length;
  const rows = overlay ? 1 : Math.ceil(items.length / cols);
  const w = requested || Math.max(320, Math.floor((width - 24) / cols) - 28);
  const designWidth = cols * (w + 28) - 28;
  // Use the spare vertical space on a narrow board for portrait designs.
  const fitWidth = Math.min(1, Math.max(1, width - 24) / designWidth);
  const fitHeight = ((height - 18) / fitWidth + 31) / rows - 56;
  const h = Math.round(Math.max(220, Math.min(1100, Math.max(w * 0.68, Math.min(w * 1.3, fitHeight)))));
  const designHeight = rows * (h + 56) - 31;
  for (const [i, t] of items.entries()) {
    t.classList.add('variant');
    Object.assign(t.style, {
      left: (i % cols) * (w + 28) + 'px',
      top: (overlay ? 0 : Math.floor(i / cols)) * (h + 56) + 'px',
      width: w + 'px',
      height: h + 25 + 'px'
    });
    const individual = !overlay && comparison.widths.get(t);
    const viewport = [individual || w,h,w].join('/');
    if (t.comparisonViewport !== viewport && t.art.firstChild?.comparisonStill) t.art.replaceChildren();
    t.comparisonViewport = viewport;
    t.style.setProperty('--individual', (individual || w) + 'px');
    t.style.setProperty('--factor', Math.min(1, w / (individual || w)));
  }
  const scale = zoom === null ? Math.min(fitWidth, Math.max(1, height - 18) / designHeight) : zoom / 100;
  return { designWidth, designHeight, scale };
}

export function syncReading(comparison, selected, items = comparison.items) {
  const reading = selected.reading || { x:0, y:0 };
  for (const tile of items) {
    if (tile === selected) continue;
    tile.reading = { ...reading };
    tile.art.querySelector('iframe')?.contentWindow.postMessage({ inspect:'restore', ...reading }, '*');
  }
}
