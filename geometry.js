// Canvas units include the caption. A rigid translation keeps multi-selection spacing intact.
export const caption = 25;
export const clearance = 16;
export const gap = 32;
export const bottom = a => a.y + a.h + caption;
export function bounds(items) {
  let x = Infinity, y = Infinity, right = -Infinity, lower = -Infinity;
  for (const tile of items) {
    x = Math.min(x, tile.x);
    y = Math.min(y, tile.y);
    right = Math.max(right, tile.x + tile.w);
    lower = Math.max(lower, tile.y + tile.h);
  }
  return { x, y, w: right - x, h: lower - y };
}

export function overlaps(a, b, x = 0, y = 0) {
  const gap = clearance - 0.001;
  return a.x + x < b.x + b.w + gap && a.x + a.w + x > b.x - gap &&
    a.y + y < bottom(b) + gap && bottom(a) + y > b.y - gap;
}

// Resolve a collision by testing the nearest obstacle boundaries first. Stop on the
// first clear position. A bounded search falls back to unobstructed outer edges.
export function settle(items, obstacles, dx = 0, dy = 0, lock = '', index) {
  if (!items.length || !obstacles.length) return { dx, dy };
  if (!index && obstacles.length > 100 && items.length > 1) index = spatialIndex(obstacles);
  let seen;
  const queue = [];
  function add(x, y) {
    seen ??= new Set([dx + ',' + dy]);
    const id = x + ',' + y;
    if (seen.has(id)) return;
    seen.add(id);
    const d = (x - dx) ** 2 + (y - dy) ** 2;
    let i = queue.length;
    while (i && queue[i - 1].d < d) i--;
    queue.splice(i, 0, { x, y, d });
  }
  let x = dx, y = dy;
  search: for (let attempt = 0; attempt < 128; attempt++) {
    for (const a of items) {
      const nearby = index ? index.near({ x: a.x + x, y: a.y + y, w: a.w, h: a.h }) : obstacles;
      for (const b of nearby) {
        if (!overlaps(a, b, x, y)) continue;
        if (lock !== 'x') {
          add(b.x - a.x - a.w - clearance, y);
          add(b.x + b.w + clearance - a.x, y);
        }
        if (lock !== 'y') {
          add(x, b.y - bottom(a) - clearance);
          add(x, bottom(b) + clearance - a.y);
        }
        if (!queue.length) break search;
        ({ x, y } = queue.pop());
        continue search;
      }
    }
    return { dx: x, dy: y };
  }
  const a = bounds(items), b = bounds(obstacles);
  return lock === 'y' ? { dx: b.x + b.w + clearance - a.x, dy } : { dx, dy: bottom(b) + clearance - a.y };
}

// Each accepted rectangle becomes an obstacle for the next one.
export function placement(obstacles, count) {
  const index = count + obstacles.length > 100 && count > 1 ? spatialIndex(obstacles) : null;
  return ({ x, y, w, h }, lock) => {
    const rect = { x, y, w, h };
    const { dx, dy } = settle([rect], obstacles, 0, 0, lock, index);
    rect.x += dx;
    rect.y += dy;
    obstacles.push(rect);
    index?.add(rect);
    return [rect.x, rect.y];
  };
}

export function snap(box, others, tolerance, resize = '') {
  const delta = { x: 0, y: 0, guides: [] };
  for (const axis of ['x', 'y']) {
    if (resize && !resize.includes(axis)) continue;
    const horizontal = axis === 'x', length = horizontal ? 'w' : 'h';
    const cross = horizontal ? 'y' : 'x', span = horizontal ? 'h' : 'w';
    const extra = horizontal ? 0 : caption;
    const start = box[axis], size = box[length] + extra, end = start + size;
    let best = tolerance, line, prev, next;
    const offer = (distance, at, other, label = '') => {
      if (Math.abs(distance) >= best) return;
      best = Math.abs(distance);
      delta[axis] = distance;
      const from = Math.min(box[cross], other[cross]);
      const to = Math.max(box[cross] + box[span], other[cross] + other[span]) + (horizontal ? caption : 0);
      line = { axis, at, from, to, label };
    };
    for (const other of others) {
      const a = other[axis], n = other[length] + extra, b = a + n;
      if (resize) offer(n - size, start + n, other, Math.round(other[length]) + ' px');
      for (const at of [a, a + n / 2, b]) {
        offer(at - end, at, other);
        if (!resize) {
          offer(at - start, at, other);
          offer(at - start - size / 2, at, other);
        }
      }
      if (box[cross] + box[span] < other[cross] || box[cross] > other[cross] + other[span]) continue;
      if (b <= start && (!prev || b > prev.b)) prev = { b, other };
      if (a >= end && (!next || a < next.a)) next = { a, other };
    }
    if (!resize && prev && next) {
      const space = (next.a - prev.b - size) / 2;
      if (space >= clearance)
        offer(prev.b + space - start, prev.b + space, prev.other, '↔ ' + Math.round(space) + ' px');
    }
    if (prev && !resize) offer(prev.b + gap - start, prev.b + gap, prev.other, gap + ' px');
    if (next) offer(next.a - gap - end, next.a - gap, next.other, gap + ' px');
    if (line) delta.guides.push(line);
  }
  return delta;
}

// Pack variable-width designs onto the lowest available shelf.
export function pack(items, available, spacing = gap) {
  for (const item of items) available = Math.max(available, item.w);
  // A step ends where the next one starts. Keep only its left edge and height.
  const skyline = [{ x: 0, y: 0 }];
  return items.map(({ w, h }) => {
    let first = 0, last = 0, top = Infinity;
    for (let i = 0; i < skyline.length; i++) {
      const { x } = skyline[i];
      if (x + w > available) break;
      let j = i, y = skyline[i].y;
      while (skyline[j + 1]?.x < x + w + spacing) y = Math.max(y, skyline[++j].y);
      if (y >= top) continue;
      first = i;
      last = j;
      top = y;
    }
    const x = skyline[first].x, end = x + w + spacing;
    const tail = skyline[last].y;
    skyline.splice(first, last - first + 1, { x, y: top + h + caption + spacing });
    if (end < (skyline[first + 1]?.x ?? available + spacing)) skyline.splice(first + 1, 0, { x: end, y: tail });
    return [x, top];
  });
}

// Rebuild only at the start of a gesture or placement pass, never per pointer move.
export function spatialIndex(items) {
  const cells = new Map();
  function visit(box, margin, callback) {
    const left = Math.floor((box.x - margin) / 640), top = Math.floor((box.y - margin) / 640);
    const right = Math.floor((box.x + box.w + margin) / 640), end = Math.floor((bottom(box) + margin) / 640);
    if ((right - left + 1) * (end - top + 1) > 4096) return false;
    for (let y = top; y <= end; y++) for (let x = left; x <= right; x++) callback(x + ',' + y);
    return true;
  }
  function add(item) {
    visit(item, 0, key => {
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(item);
    });
  }
  items.forEach(add);
  function near(box, margin = clearance) {
    const found = new Set();
    return visit(box, margin, key => {
      for (const item of cells.get(key) || []) found.add(item);
    }) ? found : items;
  }
  return { add, near };
}
