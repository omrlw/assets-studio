// Runs in the opaque preview. The viewer treats replies strictly as untrusted file content.
(() => {
  function styles(nodes) {
    const matches = rule => {
      if (!rule.selectorText) return true;
      const selector = rule.selectorText.replace(/::?[\w-]+(?:\([^)]*\))?/g, '');
      try {
        return nodes.some(node => node.matches(selector));
      } catch {
        return true;
      }
    };
    const css = [];
    for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
      if (sheet.disabled || sheet.ownerNode?.textContent.startsWith('body{margin:0}body>svg')) continue;
      try {
        for (const rule of sheet.cssRules) {
          if (rule.cssText.includes('overscroll-behavior: contain') || !matches(rule)) continue;
          css.push(rule.cssText);
        }
      } catch {}
    }
    return css.join('\n');
  }
  function extract(node) {
    const original = node.getBoundingClientRect();
    const w = Math.ceil(original.width),
      h = Math.ceil(original.height);
    if (!w || !h || node.matches('canvas,video,iframe') || node.querySelector('canvas,video,iframe')) return;
    const copy = node.cloneNode(true);
    const ancestors = [];
    for (let p = node.parentElement; p; p = p.parentElement) ancestors.push(p);
    const css = styles([node, ...node.querySelectorAll('*'), ...ancestors]);
    if (node instanceof SVGElement && node.getScreenCTM) {
      const root = node.ownerSVGElement || node;
      const svg = root.cloneNode(false);
      svg.removeAttribute('style');
      svg.removeAttribute('transform');
      const title = document.createElementNS(svg.namespaceURI, 'title');
      title.textContent = 'Selection';
      svg.append(title);
      const style = document.createElementNS(svg.namespaceURI, 'style');
      style.textContent = css;
      svg.append(style);
      if (node === root) {
        for (const child of [...copy.children]) if (!child.matches('title,style')) svg.append(child);
        if (!svg.hasAttribute('viewBox')) svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      } else {
        const matrix = root.getScreenCTM().inverse();
        const a = new DOMPoint(original.x, original.y).matrixTransform(matrix);
        const b = new DOMPoint(original.right, original.bottom).matrixTransform(matrix);
        svg.setAttribute('viewBox', [a.x, a.y, b.x - a.x, b.y - a.y].join(' '));
        for (const defs of root.querySelectorAll('defs')) if (!node.contains(defs)) svg.append(defs.cloneNode(true));
        let group = copy;
        for (const p of ancestors) {
          if (p === root) break;
          const wrapper = p.cloneNode(false);
          wrapper.append(group);
          group = wrapper;
        }
        svg.append(group);
      }
      svg.setAttribute('width', w);
      svg.setAttribute('height', h);
      svg.style.color = getComputedStyle(node).color;
      return { format: 'svg', data: new XMLSerializer().serializeToString(svg), w, h };
    }
    const doc = document.implementation.createHTMLDocument('Selection');
    const meta = doc.createElement('meta');
    meta.setAttribute('charset', 'utf-8');
    doc.head.prepend(meta);
    const viewport = doc.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = 'width=device-width, initial-scale=1';
    doc.head.append(viewport);
    const sheet = doc.createElement('style');
    sheet.textContent =
      css.replace(/<\/style/gi, '<\\/style') +
      '\nhtml,body{margin:0!important;padding:0!important;min-height:0!important;height:auto!important;overflow:visible!important}';
    doc.head.append(sheet);
    const inherit = (source, target) => {
      const style = getComputedStyle(source);
      for (const key of [
        'color',
        'font',
        'line-height',
        'letter-spacing',
        'text-align',
        'direction',
        'color-scheme',
        ...[...style].filter(k => k.startsWith('--'))
      ]) {
        const value = style.getPropertyValue(key);
        if (value) target.style.setProperty(key, value);
      }
    };
    doc.documentElement.className = document.documentElement.className;
    doc.body.className = document.body.className;
    inherit(node.parentElement || node, doc.body);
    let fragment = copy;
    for (const parent of ancestors) {
      if (parent === document.body || parent === document.documentElement) break;
      const wrapper = parent.cloneNode(false);
      wrapper.style.setProperty('display', 'contents', 'important');
      wrapper.removeAttribute('hidden');
      wrapper.append(fragment);
      fragment = wrapper;
    }
    if (node === document.body) doc.body.replaceChildren(...copy.childNodes);
    else {
      copy.style.margin = '0';
      if (['fixed', 'absolute', 'sticky'].includes(getComputedStyle(node).position)) {
        copy.style.position = 'relative';
        copy.style.inset = 'auto';
      }
      doc.body.append(fragment);
    }
    return { format: 'html', data: '<!doctype html>\n' + doc.documentElement.outerHTML, w, h };
  }
  addEventListener('message', ({ source, origin, data, ports }) => {
    if (source !== parent || origin !== location.origin || !ports[0] || !Array.isArray(data?.extract)) return;
    try {
      ports[0].postMessage(
        data.extract.map(target => {
          const nodes = document.querySelectorAll(target);
          return nodes.length === 1 ? extract(nodes[0]) : null;
        })
      );
    } catch {
      ports[0].postMessage(null);
    }
  });
  document.currentScript.remove();
})();
