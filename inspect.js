// Loaded for inspection, annotation and review. The parent handles pointer input in Select.
(() => {
  const send = data => parent.postMessage(data, location.origin);
  const clean = value =>
    String(value || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 56);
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
    {
      let path = tag;
      for (let item = node; item?.parentElement; item = item.parentElement) {
        const siblings = [...item.parentElement.children].filter(el => el.localName === item.localName);
        if (siblings.length > 1)
          path =
            CSS.escape(item.localName) +
            ':nth-of-type(' +
            (siblings.indexOf(item) + 1) +
            ')' +
            path.slice(CSS.escape(item.localName).length);
        path = CSS.escape(item.parentElement.localName) + ' > ' + path;
        if (path.length > 100) break;
        if (unique(path)) return path;
      }
    }
    return '';
  }

  function label(node) {
    return clean(
      node.getAttribute('aria-label') ||
        node.getAttribute('alt') ||
        (node.childElementCount < 5 && node.innerText?.length <= 140 && node.innerText) ||
        node.querySelector(':scope > title')?.textContent ||
        (node.localName === 'text' && node.textContent)
    );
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
  addEventListener('resize', () => {
    if (!scheduled) scheduled = requestAnimationFrame(reading);
  });
  addEventListener(
    'scroll',
    () => {
      if (!scheduled) scheduled = requestAnimationFrame(reading);
    },
    true
  );

  addEventListener('message', ({ source, origin, data }) => {
    if (source !== parent || origin !== location.origin || !data?.inspect) return;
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
      return locate();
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
    const target = selector(node),
      text = label(node);
    send({
      inspect: 'pick',
      seq: data.seq,
      rect,
      target,
      text,
      tag: node.localName
    });
  });
  document.currentScript.remove();
})();
