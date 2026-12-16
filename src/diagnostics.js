// Installed before author scripts, with no added source lines.
(() => {
  const seen = new Set();
  const report = (type, value, line, warning = false) => {
    const message = String(value).split(/\r?\n/)[0].slice(0, 200)
      .replace(/(?:https?|file|data|blob):\S+|[A-Za-z]:\\\S+|(?:token|password|secret|key)\s*[:=]\s*\S+/gi, '[redacted]');
    if (seen.size >= 12 || seen.has(message)) return;
    seen.add(message);
    parent.postMessage({ issue: { type, message, line, warning } }, location.origin);
  };
  addEventListener('securitypolicyviolation', e => {
    report('Sandbox', 'Preview blocked ' + e.effectiveDirective, 0, true);
  });
  addEventListener('error', e => {
    if (e.target !== window) return report('Resource', 'Could not load ' + e.target.localName);
    if (e.filename === location.href || !e.filename) report('JavaScript', e.message, e.lineno);
  }, true);
  addEventListener('unhandledrejection', e => report('Promise', e.reason?.message ?? e.reason));
  addEventListener('webglcontextcreationerror', () => report('WebGL', 'Context creation failed', 0, true), true);
  addEventListener('webglcontextlost', () => report('WebGL', 'Graphics context lost'), true);
  addEventListener('load', async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const root = document.scrollingElement;
    if (!root || !document.body) return;
    if (document.body.textContent === 'Invalid SVG') return report('SVG', 'Invalid SVG markup');
    // Extracted selections keep display:contents ancestors that have no box of their own.
    const hasBox = () => {
      const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
      while (nodes.nextNode()) {
        if (nodes.currentNode.getBoundingClientRect().height) return true;
      }
      return false;
    };
    const empty = () => !document.body.innerText.trim() &&
      !document.body.querySelector('svg,canvas,img,video,iframe,input,button') &&
      !hasBox() &&
      [document.body,document.documentElement].every(el => {
        const css = getComputedStyle(el);
        return css.backgroundImage === 'none' && css.backgroundColor === 'rgba(0, 0, 0, 0)';
      });
    if (empty()) setTimeout(() => {
      if (empty()) report('Empty', 'No visible content found', 0, true);
    }, 1100);
    const overflow = root.scrollWidth - root.clientWidth;
    if (overflow > 3) report('Layout', 'Horizontal overflow of ' + overflow + 'px at ' + innerWidth + 'px', 0, true);
    if (root.scrollHeight > innerHeight + 4 && getComputedStyle(root).overflowY === 'hidden')
      report('Layout', 'Content may be clipped vertically', 0, true);
    for (const canvas of document.querySelectorAll('canvas')) {
      if (!canvas.width || !canvas.height) report('Canvas', 'Zero drawing buffer dimension', 0, true);
    }
  }, { once: true });
  document.currentScript.remove();
})();
