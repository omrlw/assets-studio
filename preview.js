(() => {
// Keep scrolling inside this document, including at its boundaries. Constructed
// stylesheets stay out of snapshots and leave the design's DOM untouched.
const sheet = new CSSStyleSheet();
sheet.replaceSync('html,body{overscroll-behavior:contain!important}');
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
addEventListener(
  'pointerdown',
  event => {
    if (!event.isTrusted || !event.isPrimary) return;
    if (event.button === 1) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const { pointerId, screenX, screenY } = event;
      parent.postMessage({ middlePan: 'start', pointerId, screenX, screenY }, location.origin);
    } else if (event.button === 0) {
      const { ctrlKey, metaKey, shiftKey } = event;
      parent.postMessage({ select: true, ctrlKey, metaKey, shiftKey }, location.origin);
    }
  },
  true
);
// A quick release can arrive before the parent takes pointer capture.
addEventListener(
  'pointerup',
  event => {
    if (event.isTrusted && event.button === 1) {
      parent.postMessage({ middlePan: 'end', pointerId: event.pointerId }, location.origin);
    }
  },
  true
);
addEventListener(
  'auxclick',
  event => {
    if (event.button === 1) event.preventDefault();
  },
  true
);
{
  const available = event =>
    event.isTrusted &&
    !event.defaultPrevented &&
    !event.target.isContentEditable &&
    !event.target.closest?.('input, textarea, select');
  addEventListener('keydown', event => {
    if (!available(event) || event.isComposing || event.altKey) return;
    if (['ArrowLeft', 'ArrowRight'].includes(event.key) && !event.ctrlKey && !event.metaKey)
      parent.postMessage({ present: event.key }, location.origin);
    if (event.key === 'Escape') parent.postMessage('back-to-grid', location.origin);
  });
  if (location.search) {
    let canvasMode = location.search.endsWith('&run') || location.search.endsWith('&capture');
    // Notes and Select load an inspection frame. Keep its starting point in sync
    // with native page scrolling before the switch. Inspection has its own listener.
    const paused = new WeakSet();
    let inspecting = !canvasMode;
    if (canvasMode) {
      let pending = false;
      addEventListener('scroll', () => {
        if (pending || inspecting) return;
        pending = true;
        requestAnimationFrame(() => {
          pending = false;
          parent.postMessage({ reading: { x: scrollX, y: scrollY } }, location.origin);
        });
      });
    }
    addEventListener('message', ({ source, origin, data }) => {
      if (source !== parent || origin !== location.origin) return;
      if (typeof data?.canvasMode === 'boolean') canvasMode = data.canvasMode;
      if (typeof data?.autoFit === 'boolean') {
        // Keep scrolling available for viewport-relative and overlong pages.
        if (data.autoFit && sheet.cssRules.length === 1) sheet.insertRule('html{scrollbar-width:none!important}', 1);
        if (!data.autoFit && sheet.cssRules.length > 1) sheet.deleteRule(1);
        if (data.measure) visualReady().then(measureContent);
      }
      if (data?.recheck) {
        const root = document.scrollingElement;
        if (root) parent.postMessage({ measure: [root.scrollWidth, root.scrollHeight], recheck: true }, location.origin);
      }
      if (data?.inspect === 'restore' && !inspecting) scrollTo(data.x, data.y);
      if (!inspecting && Array.isArray(data?.activate)) {
        inspecting = true;
        for (const text of data.activate) {
          const script = document.createElement('script');
          script.textContent = text;
          document.head.append(script);
        }
      }
      if (typeof data?.paused === 'boolean') {
        for (const animation of document.getAnimations()) {
          if (data.paused && animation.playState === 'running') {
            animation.pause();
            paused.add(animation);
          } else if (!data.paused && paused.has(animation)) {
            animation.play();
            paused.delete(animation);
          }
        }
      }
    });
    // A design may own keyboard focus after a click. Native selections and
    // editable controls continue using the browser's own clipboard behavior.
    addEventListener('copy', event => {
      if (!canvasMode || !available(event) || !getSelection()?.isCollapsed || !event.clipboardData) return;
      const token = crypto.randomUUID();
      event.preventDefault();
      event.clipboardData.setData('application/x-open-canvas', token);
      event.clipboardData.setData('text/plain', document.title);
      parent.postMessage({ canvasCopy: token }, location.origin);
    });
    addEventListener('keydown', event => {
      if (
        canvasMode &&
        available(event) &&
        !event.repeat &&
        (event.key === 'Control' || event.key === 'Meta') &&
        getSelection()?.isCollapsed
      ) {
        parent.postMessage('canvas-keyboard', location.origin);
      }
    });
  }
  addEventListener(
    'wheel',
    event => {
      if (!(event.ctrlKey || event.metaKey) || !available(event)) return;
      event.preventDefault();
      const { deltaY, deltaMode, clientX, clientY } = event;
      parent.postMessage({ zoom: true, deltaY, deltaMode, clientX, clientY }, location.origin);
    },
    { passive: false }
  );
}
// Wait only for unsettled documents. Observe an empty mount point for a bounded time.
let initialPaint;
function visualReady() {
  return initialPaint ??= waitForPaint();
}
async function waitForPaint() {
  await document.fonts.ready;
  const body = document.body;
  const ready = () => {
    const text = body.innerText.trim();
    if (body.matches('[aria-busy=true]') || /^(?:loading|cargando|initializing)[. …]*$/i.test(text)) return false;
    return text ||
    body.querySelector('svg :is(path,rect,text,circle,use,image,polygon,line),img,canvas,video,input,button') ||
    Array.prototype.slice.call(body.getElementsByTagName('*'), 0, 48).some(el => {
      if (!el.getBoundingClientRect().height) return false;
      const css = getComputedStyle(el);
      return css.backgroundImage !== 'none' || css.backgroundColor !== 'rgba(0, 0, 0, 0)' || css.boxShadow !== 'none';
    });
  };
  if (!ready()) await new Promise(resolve => {
    const observer = new MutationObserver(() => { if (ready()) done(); });
    const timer = setTimeout(done, 950);
    function done() { observer.disconnect(); clearTimeout(timer); resolve(); }
    observer.observe(body, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  if (location.search.endsWith('&capture')) {
    // Skip the invisible lead-in of entrance animations in disposable frames only.
    for (const animation of document.getAnimations()) {
      const timing = animation.effect?.getComputedTiming();
      if (!timing || animation.playState !== 'running' || !Number.isFinite(timing.duration)) continue;
      const time = timing.delay + timing.duration * (timing.iterations === 1 ? 0.85 : 0.35);
      if (animation.currentTime < time) animation.currentTime = time;
    }
  }
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}
addEventListener('message', async ({ source, origin, data, ports: [port] }) => {
  if (source !== parent || origin !== location.origin || data?.capture !== 'still' || !port) return;
  const limit = Math.max(64, Math.min(4096, Number(data.limit) || 512));
  const capture = () => {
    const canvases = [...document.querySelectorAll('canvas')];
    let painted = !canvases.length;
    const root = document.documentElement.cloneNode(true);
    {
      const controls = document.querySelectorAll('input,textarea,select');
      root.querySelectorAll('input,textarea,select').forEach((copy,i) => {
        const field = controls[i];
        if (field.type === 'password' || field.type === 'file') copy.removeAttribute('value');
        else if (field.localName === 'textarea') copy.textContent = field.value;
        else if (field.localName === 'select')
          [...copy.options].forEach((option,j) => option.toggleAttribute('selected', field.options[j].selected));
        else {
          copy.setAttribute('value', field.value);
          copy.toggleAttribute('checked', field.checked);
        }
      });
      // CSSOM updates (insertRule, adopted sheets) need not exist in the markup.
      const styles = document.querySelectorAll('style');
      root.querySelectorAll('style').forEach((copy,i) => {
        const sheet = styles[i].sheet;
        if (sheet?.disabled) { copy.remove(); return; }
        if (sheet) {
          copy.textContent = [...sheet.cssRules].map(rule => rule instanceof CSSMediaRule
            ? matchMedia(rule.conditionText).matches ? [...rule.cssRules].map(r => r.cssText).join('\n') : ''
            : rule.cssText).join('\n');
        }
      });
      for (const sheet of document.adoptedStyleSheets.slice(1)) {
        const copy = document.createElement('style');
        copy.textContent = [...sheet.cssRules].map(r => r.cssText).join('\n');
        root.querySelector('head').append(copy);
      }
      // Preserve the displayed keyframe without changing the running document.
      const animations = document.getAnimations();
      if (animations.length) {
        const nodes = new Map([[document.documentElement, root]]);
        const copies = root.querySelectorAll('*');
        document.documentElement.querySelectorAll('*').forEach((node, i) => nodes.set(node, copies[i]));
        for (const { effect } of animations) {
          const copy = nodes.get(effect?.target);
          if (!copy || !effect.getKeyframes) continue;
          const css = getComputedStyle(effect.target);
          for (const key of new Set(effect.getKeyframes().flatMap(Object.keys))) {
            if (key in css && key !== 'offset') copy.style[key] = css[key];
          }
        }
      }
      const style = document.createElement('style');
      style.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}';
      root.querySelector('head').append(style);
      if (scrollX || scrollY) root.style.translate = -scrollX + 'px ' + -scrollY + 'px';
      // In a foreignObject the body's background no longer paints the viewport.
      const page = getComputedStyle(document.documentElement);
      if (page.backgroundColor === 'rgba(0, 0, 0, 0)' && page.backgroundImage === 'none') {
        if (parseFloat(page.height) < innerHeight) root.style.minHeight = '100%';
        root.style.background = getComputedStyle(document.body).background;
        root.querySelector('body').style.background = 'transparent';
      }
      root.querySelectorAll('script').forEach(node => node.remove());
    }
    root.querySelectorAll('canvas').forEach((canvas, i) => {
      let bitmap = canvases[i];
      if (bitmap.width && bitmap.height) {
        const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height));
        const small = document.createElement('canvas');
        small.width = Math.max(1, Math.round(bitmap.width * scale));
        small.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = small.getContext('2d');
        ctx.drawImage(bitmap, 0, 0, small.width, small.height);
        if (!painted) {
          const pixels = ctx.getImageData(0, 0, small.width, small.height).data;
          for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) { painted = true; break; }
        }
        bitmap = small;
      }
      const image = document.createElement('img');
      image.className = canvas.className;
      image.id = canvas.id;
      image.style.cssText = canvas.style.cssText;
      const css = getComputedStyle(canvases[i]);
      for (const prop of [
        'width',
        'height',
        'display',
        'position',
        'top',
        'left',
        'objectFit',
        'transform',
        'opacity'
      ]) {
        image.style[prop] = css[prop];
      }
      image.src = bitmap.toDataURL();
      if (bitmap !== canvases[i]) bitmap.width = bitmap.height = 0;
      canvas.replaceWith(image);
    });
    if (!painted && !document.body.innerText.trim() && !document.body.querySelector('img,svg')) return null;
    return root.outerHTML;
  };
  try {
    await visualReady();
    await document.fonts.ready;
    // Read within a redraw, before non-preserved WebGL buffers are discarded.
    function paint(retry) {
      try {
        const result = capture();
        if (retry && !result) return setTimeout(() => requestAnimationFrame(() => paint(false)), 400);
        port.postMessage(result);
      } catch { port.postMessage(null); }
      port.close();
    }
    requestAnimationFrame(() => paint(true));
  } catch { port.postMessage(null); port.close(); }
});
document.currentScript.remove();

function measureContent() {
  const root = document.scrollingElement;
  if (!root || !document.body) return;
  const children = [...document.body.children].filter(el => el.getBoundingClientRect().width);
  const child = children.length === 1 && children[0];
  const svg = child && child.localName === 'svg' && child.viewBox?.baseVal;
  if (svg?.width && svg.height) return parent.postMessage({ measure: [svg.width, svg.height] }, location.origin);
  const rect = child && child.getBoundingClientRect();
  const compact = rect && rect.width < innerWidth - 24 && rect.height > 0 && rect.left >= 0 && rect.top >= 0;
  let w = root.scrollWidth, h = root.scrollHeight;
  if (compact) {
    // Centering space is expendable. Authored margins and padding are not.
    const body = getComputedStyle(document.body);
    const item = getComputedStyle(child);
    const inset = side => (parseFloat(body['margin' + side]) || 0) + parseFloat(body['padding' + side]) +
      (parseFloat(item['margin' + side]) || 0);
    if (w <= innerWidth) w = rect.width + inset('Left') + inset('Right');
    if (h <= innerHeight) h = rect.height + inset('Top') + inset('Bottom');
  }
  parent.postMessage({ measure: [Math.ceil(w), Math.ceil(h)], compact: !!compact }, location.origin);
}
addEventListener('contextmenu', event => {
  if (
    !event.isTrusted ||
    event.defaultPrevented ||
    event.target.closest?.('input,textarea,select,a,button,[contenteditable]') ||
    !getSelection()?.isCollapsed
  )
    return;
  event.preventDefault();
  parent.postMessage({ context: true, x: event.clientX, y: event.clientY }, location.origin);
});
})();
