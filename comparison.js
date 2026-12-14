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
export function arrangeComparison(comparison, selected, width, height, zoom) {
  const gallery = $('#gallery'), device = $('#device'), custom = $('#custom-width');
  const mode = $('#comparison').value;
  const overlay = ['Slider','Opacity','Difference','Before / After'].includes(mode);
  const offset = Math.floor(comparison.items.indexOf(selected) / 12) * 12;
  const items = mode === 'Switch' ? [selected] : comparison.items.slice(offset, offset + 12);
  comparison.visible = new Set(items);
  $('#blend').hidden = !['Slider','Opacity'].includes(mode);
  $('#comparison-tools').hidden = false;
  $('#recover').hidden = !comparison.origin;
  gallery.classList.toggle('overlay', overlay);
  gallery.dataset.mode = mode;
  const cols = overlay ? 1 : mode === 'Grid' ? Math.ceil(Math.sqrt(items.length)) : items.length;
  const rows = overlay ? 1 : Math.ceil(items.length / cols);
  const w =
    device.value === 'custom'
      ? custom.valueAsNumber
      : Number(device.value) || Math.max(320, Math.floor((width - 24) / cols) - 28);
  const h = Math.max(220, Math.min(1100, Math.round(w * 0.68)));
  const designWidth = cols * (w + 28) - 28;
  const designHeight = rows * (h + 56) - 31;
  gallery.style.setProperty('--device-width', designWidth + 'px');
  gallery.style.setProperty('--device-height', designHeight + 'px');
  for (const t of comparison.items) {
    const i = items.indexOf(t);
    t.classList.toggle('variant', i >= 0);
    if (i < 0) continue;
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
    t.classList.toggle('above', overlay && t === selected);
    t.style.setProperty('--individual', (individual || w) + 'px');
    t.style.setProperty('--factor', Math.min(1, w / (individual || w)));
  }
  const scale = comparison.auto ? Math.min(1, (width - 24) / designWidth, (height - 18) / designHeight) : zoom / 100;
  return { designWidth, designHeight, scale };
}

export function syncReading(comparison, selected) {
  const reading = selected.reading || { x:0, y:0 };
  for (const tile of comparison.items) {
    if (tile === selected) continue;
    tile.reading = { ...reading };
    tile.art.querySelector('iframe')?.contentWindow.postMessage({ inspect:'restore', ...reading }, '*');
  }
}
