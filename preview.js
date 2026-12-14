// Keep scrolling inside this document, including at its boundaries. Constructed
// stylesheets stay out of snapshots and leave the design's DOM untouched.
{
  const sheet = new CSSStyleSheet();
  sheet.replaceSync('html,body{overscroll-behavior:contain!important}');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}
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
    if (event.key === 'Escape') parent.postMessage('back-to-grid', location.origin);
  });
  if (location.search) {
    let canvasMode = location.search.endsWith('&run');
    // Notes and Select load an inspection frame. Keep its starting point in sync
    // with native page scrolling before the switch. Inspection has its own listener.
    if (canvasMode) {
      let pending = false;
      addEventListener('scroll', () => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => {
          pending = false;
          parent.postMessage({ reading: { x: scrollX, y: scrollY } }, location.origin);
        });
      });
    }
    addEventListener('message', ({ source, origin, data }) => {
      if (source === parent && origin === location.origin && typeof data?.canvasMode === 'boolean')
        canvasMode = data.canvasMode;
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
addEventListener('message', ({ source, data, ports: [port] }) => {
  const still = data === 'still';
  if (source !== parent || (!still && data !== 'snapshot') || !port) return;
  const canvases = [...document.querySelectorAll('canvas')];
  const capture = () => {
    if (
      !still &&
      canvases.length === 1 &&
      canvases[0].parentElement === document.body &&
      document.body.querySelectorAll(':scope > :not(script, style)').length === 1
    ) {
      return canvases[0].toBlob(blob => port.postMessage(blob));
    }
    const root = document.documentElement.cloneNode(true);
    if (still) {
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
        root.style.minHeight = '100%';
        root.style.background = getComputedStyle(document.body).background;
        root.querySelector('body').style.background = 'transparent';
      }
      root.querySelectorAll('script').forEach(node => node.remove());
    }
    root.querySelectorAll('canvas').forEach((canvas, i) => {
      let bitmap = canvases[i];
      if (still && bitmap.width && bitmap.height) {
        const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
        const small = document.createElement('canvas');
        small.width = Math.max(1, Math.round(bitmap.width * scale));
        small.height = Math.max(1, Math.round(bitmap.height * scale));
        small.getContext('2d').drawImage(bitmap, 0, 0, small.width, small.height);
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
      canvas.replaceWith(image);
    });
    port.postMessage(root.outerHTML);
  };
  // WebGL may discard its pixels immediately after painting. Capture on redraw.
  const canvas = canvases.find(c => {
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    return gl && !gl.getContextAttributes()?.preserveDrawingBuffer;
  });
  if (!canvas) return requestAnimationFrame(capture);
  const width = canvas.style.width;
  let resized = false;
  const observer = new ResizeObserver(() => {
    if (!resized) {
      resized = true;
      requestAnimationFrame(() => {
        canvas.style.width = width;
      });
      return;
    }
    observer.disconnect();
    clearTimeout(timer);
    requestAnimationFrame(capture);
  });
  const timer = setTimeout(() => {
    observer.disconnect();
    canvas.style.width = width;
    if (still) requestAnimationFrame(capture);
    else port.postMessage(null);
  }, 2000);
  canvas.style.width = canvas.clientWidth + 1 + 'px';
  observer.observe(canvas);
});
document.currentScript.remove();

// One measurement after styles, fonts and images settle. Never observe design mutations.
if (location.search) {
  addEventListener(
    'load',
    async () => {
      await document.fonts.ready;
      const root = document.scrollingElement;
      if (!root || !document.body) return;
      const children = [...document.body.children].filter(el => el.offsetWidth || el.getBoundingClientRect().width);
      const rect = children.length === 1 && children[0].getBoundingClientRect();
      const svg = children.length === 1 && children[0].localName === 'svg' && children[0].viewBox?.baseVal;
      if (svg?.width && svg.height) return parent.postMessage({ measure: [svg.width, svg.height] }, location.origin);
      const compact = rect && rect.width < innerWidth - 24 && rect.height > 0;
      const w = compact ? rect.width + 32 : Math.max(root.scrollWidth, innerWidth);
      const h = compact ? rect.height + 32 : Math.max(root.scrollHeight, innerHeight);
      parent.postMessage({ measure: [Math.ceil(w), Math.ceil(h)], compact: !!compact }, location.origin);
    },
    { once: true }
  );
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
