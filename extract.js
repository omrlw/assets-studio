// Runs in the opaque preview. The viewer treats replies strictly as untrusted file content.
(() => {
  function styles(nodes) {
    const matches = rule => {
      if (!rule.selectorText) return true;
      // Keep structural and functional selectors intact when possible.
      try { if (nodes.some(node => node.matches(rule.selectorText))) return true; } catch {}
      const selector = rule.selectorText.replace(/::?[\w-]+(?:\([^)]*\))?/g, '');
      try {
        return nodes.some(node => node.matches(selector));
      } catch {
        return true;
      }
    };
    const css = [];
    const dependencies = [];
    function collect(rule) {
      if (rule.type === CSSRule.FONT_FACE_RULE || rule.type === CSSRule.KEYFRAMES_RULE) {
        dependencies.push(rule);
        return '';
      }
      if (rule.cssRules && !rule.selectorText) {
        const nested = [...rule.cssRules].map(collect).filter(Boolean).join('\n');
        return nested ? rule.cssText.split('{', 1)[0] + '{' + nested + '}' : '';
      }
      return matches(rule) ? rule.cssText : '';
    }
    for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
      if (sheet.disabled || sheet.ownerNode?.textContent.startsWith('body{margin:0}body>svg')) continue;
      try {
        for (const rule of sheet.cssRules) {
          if (rule.cssText.includes('overscroll-behavior: contain')) continue;
          const text = collect(rule);
          if (text) css.push(text);
        }
      } catch {}
    }
    if (dependencies.length) {
      const used = (css.join('\n') + nodes.map(n => n.getAttribute('style') || '').join(' ') +
        getComputedStyle(nodes[0]).fontFamily).toLowerCase();
      for (const rule of dependencies) {
        const name = rule.name || rule.style?.fontFamily?.replace(/["']/g, '');
        if (!name || used.includes(name.toLowerCase())) css.push(rule.cssText);
      }
    }
    return css.join('\n');
  }
  function definitions(fragment, markup) {
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    const seen = new Set();
    function include(text) {
      for (const match of text.matchAll(/(?:url\(\s*["']?|(?:xlink:)?href=["'])#([^"'()\s]+)/g)) {
        const id = match[1];
        if (seen.has(id)) continue;
        seen.add(id);
        const source = document.getElementById(id);
        if (!(source instanceof SVGElement) || fragment.querySelector('#' + CSS.escape(id))) continue;
        defs.append(source.cloneNode(true));
        include(source.outerHTML);
      }
    }
    include(markup);
    return defs;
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
        const corners = [original.left, original.right].flatMap(x =>
          [original.top,original.bottom].map(y => new DOMPoint(x,y).matrixTransform(matrix)));
        const xs = corners.map(p => p.x), ys = corners.map(p => p.y);
        const left = Math.min(...xs), top = Math.min(...ys);
        svg.setAttribute('viewBox', [left,top,Math.max(...xs)-left,Math.max(...ys)-top].join(' '));

        let group = copy;
        for (const p of ancestors) {
          if (p === root) break;
          const wrapper = p.cloneNode(false);
          wrapper.append(group);
          group = wrapper;
        }
        svg.append(group);
        const defs = definitions(svg, svg.outerHTML);
        if (defs.childElementCount) svg.insertBefore(defs, group);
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
        'font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch',
        'text-transform', 'white-space', 'word-spacing',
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
    doc.documentElement.id = document.documentElement.id;
    doc.documentElement.className = document.documentElement.className;
    doc.body.className = document.body.className;
    doc.documentElement.lang = document.documentElement.lang;
    doc.documentElement.dir = document.documentElement.dir;
    doc.body.id = document.body.id;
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
      // A flex/grid item loses its track when display:contents removes the parent box.
      const parent = node.parentElement && getComputedStyle(node.parentElement);
      if (/flex|grid/.test(parent?.display) && !copy.style.width) {
        copy.style.maxWidth ||= '100%';
        copy.style.boxSizing = 'border-box';
        copy.style.width = 'min(100%, ' + w + 'px)';
      }
      if (['fixed', 'absolute', 'sticky'].includes(getComputedStyle(node).position)) {
        copy.style.position = 'relative';
        copy.style.inset = 'auto';
      }
      doc.body.append(fragment);
    }
    const defs = definitions(doc.body, css + doc.body.innerHTML);
    if (defs.childElementCount) {
      const svg = doc.createElementNS(defs.namespaceURI, 'svg');
      svg.style.cssText = 'position:absolute;width:0;height:0';
      svg.append(defs);
      doc.body.append(svg);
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
