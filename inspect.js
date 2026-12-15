// Loaded for inspection, annotation and review. The parent handles pointer input in Select.
(() => {
  const send = data => parent.postMessage(data, location.origin);
  function selector(node) {
    const tag = CSS.escape(node.localName);
    const names = element =>
      [
        element.id && '#' + CSS.escape(element.id),
        ...['data-testid','data-id','aria-label','name','role'].map(attr => {
          const value = element.getAttribute(attr);
          return value && '[' + attr + '="' + CSS.escape(value) + '"]';
        }),
        ...[...element.classList].slice(0, 3).map(name => '.' + CSS.escape(name))
      ].filter(name => name && name.length <= 48);
    const unique = value => {
      const matches = document.querySelectorAll(value);
      return matches.length === 1 && matches[0] === node;
    };
    const own = names(node);
    for (const candidate of [...own, tag]) if (unique(candidate)) return candidate;
    let ancestor = node.parentElement;
    for (let i = 0; ancestor && i < 4; i++, ancestor = ancestor.parentElement) {
      for (const name of names(ancestor)) {
        for (const suffix of [tag, ...own]) {
          const candidate = name + ' ' + suffix;
          if (unique(candidate)) return candidate;
        }
      }
    }
    // A short positional selector helps distinguish otherwise identical SVG paths.
    let path = '';
    for (let item = node; item?.parentElement; item = item.parentElement) {
      const siblings = [...item.parentElement.children].filter(el => el.localName === item.localName);
      const index = siblings.length > 1 ? ':nth-of-type(' + (siblings.indexOf(item) + 1) + ')' : '';
      path = CSS.escape(item.localName) + index + (path ? ' > ' + path : '');
      if (path.length > 100) break;
      if (unique(path)) return path;
    }
    return '';
  }

  function label(node) {
    const text =
      node.getAttribute('aria-label') ||
        node.getAttribute('alt') ||
        (node.childElementCount < 5 && node.innerText?.length <= 140 && node.innerText) ||
        node.querySelector(':scope > title')?.textContent ||
        (node.localName === 'text' && node.textContent);
    return String(text || '').replace(/\s+/g, ' ').trim().slice(0, 56);
  }
  function resolve({ target, text, tag }) {
    try {
      const nodes = document.querySelectorAll(target);
      const node = nodes.length === 1 && nodes[0];
      if (node && (!tag || node.localName === tag) &&
        (/^#[^ >:]+$/.test(target) || (text ? label(node) === text : !target.includes(':nth-of-type')))) return node;
      if (!text || !tag || !/^[a-z][\w-]*$/i.test(tag)) return;
      const matches = [...document.getElementsByTagName(tag)].filter(el => label(el) === text);
      if (matches.length === 1) return matches[0];
    } catch {}
  }

  function properties(node) {
    const css = getComputedStyle(node);
    const keys = ['background-color', 'background-image', 'color', 'font-family', 'font-size', 'font-weight',
      'line-height', 'letter-spacing', 'border', 'border-radius', 'box-shadow', 'opacity', 'width', 'height',
      'padding', 'margin', 'gap', 'display', 'align-items', 'justify-content', 'text-align', 'transform',
      'grid-template-columns','flex-direction','align-self','font-style','text-shadow','transform-origin','object-fit'];
    if (node instanceof SVGElement) keys.push('fill', 'stroke', 'stroke-width','stroke-linecap','stroke-linejoin','fill-opacity','stroke-opacity');
    // Capture author declarations separately from computed values (including var() expressions).
    const declarations = new Map();
    const collect = style => {
      if (!style) return;
      for (const key of style) {
        const value = style.getPropertyValue(key).trim();
        if ((key.startsWith('--') || value.includes('var(')) && value.length < 300 && !/url\(/i.test(value)) {
          declarations.set(key, value);
        }
      }
    };
    function rules(list) {
      for (const rule of list) {
        if (rule.media && !matchMedia(rule.media.mediaText).matches) continue;
        if (rule.selectorText) {
          try { if (node.matches(rule.selectorText)) collect(rule.style); } catch {}
        } else if (rule.cssRules) rules(rule.cssRules);
      }
    }
    for (const sheet of document.styleSheets) {
      try { if (!sheet.disabled) rules(sheet.cssRules); } catch {}
    }
    collect(node.style);
    keys.push(...[...css].filter(k => k.startsWith('--')).slice(0, 60));
    return keys.flatMap(key => {
      let value = css.getPropertyValue(key).trim();
      if (!value || value.length > 320 || /url\(/i.test(value) ||
          (!key.startsWith('--') && ['normal','none','rgba(0, 0, 0, 0)','0px none'].includes(value))) return [];
      value = value.replace(/^rgb\((\d+), (\d+), (\d+)\)$/, (_, ...args) =>
        '#' + args.slice(0, 3).map(n => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase());
      return [[key, value]];
    }).concat([...declarations].slice(0, 30).map(([key, value]) => ['∗' + key, value]));
  }

  // Select intercepts clicks, so forward scrolling only in this inspection mode.
  function scrollPreview(data) {
    const { x, y, dx, dy } = data;
    if (![x, y, dx, dy].every(Number.isFinite)) return;
    const root = document.scrollingElement;
    const scroll = el => {
      const vertical = dy && (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 0.5);
      const horizontal = dx && el.scrollWidth > el.clientWidth;
      if (!vertical && !horizontal) return false;
      const css = getComputedStyle(el);
      const allowed = overflow => /^(auto|scroll|overlay)$/.test(overflow) || (el === root && overflow === 'visible');
      const left = horizontal && allowed(css.overflowX) ? dx : 0;
      const top = vertical && allowed(css.overflowY) ? dy : 0;
      if (!left && !top) return false;
      const before = el.scrollLeft;
      el.scrollBy({ left, top, behavior: 'instant' });
      return top !== 0 || el.scrollLeft !== before;
    };
    for (let el = document.elementFromPoint(x, y); el && el !== root; el = el.parentElement) {
      if (scroll(el)) return;
    }
    if (root) scroll(root);
  }

  let picked,
    scheduled,
    anchorGeneration, anchors = [];
  const resolved = new WeakMap();
  function locate() {
    send({
      generation: anchorGeneration,
      anchors: anchors.map(link => {
        let match = resolved.get(link);
        if (!match?.node.isConnected) {
          const node = resolve(link);
          if (!node) return null;
          match = { node, target: selector(node) };
          resolved.set(link, match);
        }
        return { ...bounds(match.node), target: match.target };
      })
    });
  }
  const bounds = node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return { x, y, width, height };
  };
  function reading() {
    scheduled = false;
    if (anchors.length) locate();
    send({ reading: { x: scrollX, y: scrollY }, rect: picked?.isConnected && bounds(picked) });
  }
  function scheduleReading() {
    if (!scheduled) scheduled = requestAnimationFrame(reading);
  }
  addEventListener('resize', scheduleReading);
  addEventListener('scroll', scheduleReading, true);

  addEventListener('message', ({ source, origin, data, ports: [port] }) => {
    if (source !== parent || origin !== location.origin || !data) return;
    if (port && Array.isArray(data.extract)) {
      try {
        port.postMessage(data.extract.map(target => {
          const nodes = document.querySelectorAll(target);
          return nodes.length === 1 ? extract(nodes[0]) : null;
        }));
      } catch { port.postMessage(null); }
      return;
    }
    const { inspect, x, y } = data;
    if (inspect === 'properties') {
      const target = resolve(data.link);
      return send({ inspect, seq: data.seq, values: target ? properties(target) : [] });
    }
    if (inspect === 'restore') return scrollTo({ left: x, top: y, behavior: 'instant' });
    if (inspect === 'scroll') return scrollPreview(data);
    if (inspect === 'clear') {
      picked = null;
      return;
    }
    if (inspect === 'anchors') {
      anchorGeneration = data.generation;
      anchors = data.links;
      if (anchors.length) locate();
      return;
    }
    if (inspect === 'reveal') {
      resolve(data.link)?.scrollIntoView({ block: 'center', inline: 'nearest' });
      return locate();
    }
    let node;
    if (inspect === 'restorePicks') {
      const results = data.links.map(link => {
        const element = link.target && resolve(link);
        if (!element) return null;
        picked = element;
        return { rect: bounds(element), text: label(element), target: selector(element) };
      });
      return send({ inspect: 'restored', seq: data.seq, results });
    }
    if (inspect === 'parent') node = picked?.parentElement;
    else if (inspect === 'child') node = [...(picked?.children ?? [])].find(el => el.getBoundingClientRect().width);
    else if (inspect === 'hover' || inspect === 'pick') node = document.elementFromPoint(x, y);
    else return;
    if (!node || node === document.documentElement)
      return send({ inspect: inspect === 'hover' ? 'hover' : 'missing', seq: data.seq });
    const rect = bounds(node);
    if (inspect === 'hover') return send({ inspect, rect, seq: data.seq, tag: node.localName });
    picked = node;
    send({ inspect: 'pick', seq: data.seq, rect, target: selector(node), text: label(node), tag: node.localName });
  });

  // Only extract editable markup on request. The viewer treats replies as untrusted file content.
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
    for (const key of ['id', 'className', 'lang', 'dir']) doc.documentElement[key] = document.documentElement[key];
    doc.body.className = document.body.className;
    doc.body.id = document.body.id;
    const inherited = getComputedStyle(node.parentElement || node);
    for (const key of [
      'color', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch',
      'text-transform', 'white-space', 'word-spacing', 'line-height', 'letter-spacing',
      'text-align', 'direction', 'color-scheme', ...[...inherited].filter(k => k.startsWith('--'))
    ]) doc.body.style.setProperty(key, inherited.getPropertyValue(key));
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
  document.currentScript.remove();
})();
