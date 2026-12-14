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
  function resolve({ target, text }) {
    try {
      const nodes = document.querySelectorAll(target);
      if (nodes.length !== 1) return;
      const node = nodes[0];
      if (text && target.includes(':nth-of-type') && label(node) !== text) return;
      return node;
    } catch {}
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
    anchors = [];
  function locate() {
    send({
      anchors: anchors.map(link => {
        const node = resolve(link);
        return node ? bounds(node) : null;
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
    if (inspect === 'restore') return scrollTo({ left: x, top: y, behavior: 'instant' });
    if (inspect === 'scroll') return scrollPreview(data);
    if (inspect === 'clear') {
      picked = null;
      return;
    }
    if (inspect === 'anchors') {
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
        return { rect: bounds(element), text: label(element) };
      });
      return send({ inspect: 'restored', seq: data.seq, results });
    }
    if (inspect === 'parent') node = picked?.parentElement;
    else if (inspect === 'child') node = [...(picked?.children ?? [])].find(el => el.getBoundingClientRect().width);
    else if (inspect === 'hover' || inspect === 'pick') node = document.elementFromPoint(x, y);
    else return;
    if (!node || node === document.documentElement) return send({ inspect: 'missing', seq: data.seq });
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
      tag: node.localName,
      viewport: [innerWidth, innerHeight],
      offset: [scrollX, scrollY]
    });
  });
  document.currentScript.remove();
})();
