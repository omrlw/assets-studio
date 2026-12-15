// Canvas units include the caption. A rigid translation keeps multi-selection spacing intact.
export const caption = 25,
  clearance = 16;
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
  const seen = new Set(),
    queue = [];
  const add = (x, y) => {
    const id = x + ',' + y;
    if (seen.has(id)) return;
    seen.add(id);
    const d = (x - dx) ** 2 + (y - dy) ** 2;
    let i = queue.length;
    while (i && queue[i - 1].d < d) i--;
    queue.splice(i, 0, { dx: x, dy: y, d });
  };
  add(dx, dy);
  for (let attempt = 0; queue.length && attempt < 128; attempt++) {
    const { dx: x, dy: y } = queue.pop();
    let blocked = false;
    outer: for (const a of items) {
      const candidates = index ? index.near({ x: a.x + x, y: a.y + y, w: a.w, h: a.h }) : obstacles;
      for (const b of candidates) {
        if (!overlaps(a, b, x, y)) continue;
        if (lock !== 'x') {
          add(b.x - a.x - a.w - clearance, y);
          add(b.x + b.w + clearance - a.x, y);
        }
        if (lock !== 'y') {
          add(x, b.y - bottom(a) - clearance);
          add(x, bottom(b) + clearance - a.y);
        }
        blocked = true;
        break outer;
      }
    }
    if (!blocked) return { dx: x, dy: y };
  }
  const a = bounds(items),
    b = bounds(obstacles);
  return lock === 'y' ? { dx: b.x + b.w + clearance - a.x, dy } : { dx, dy: bottom(b) + clearance - a.y };
}

export function snap(box, others, tolerance, resize = '') {
  const guides = [];
  const delta = { x: 0, y: 0 };
  for (const axis of ['x', 'y']) {
    if (resize && !resize.includes(axis)) continue;
    const horizontal = axis === 'x',
      length = horizontal ? 'w' : 'h',
      extra = horizontal ? 0 : caption;
    const start = box[axis],
      size = box[length] + extra,
      end = start + size;
    const cross = horizontal ? 'y' : 'x',
      span = horizontal ? 'h' : 'w';
    let best = tolerance,
      line,
      prev,
      next;
    const offer = (distance, at, other, label = '') => {
      if (Math.abs(distance) >= best) return;
      best = Math.abs(distance);
      delta[axis] = distance;
      const from = Math.min(box[cross], other[cross]);
      const to = Math.max(box[cross] + box[span], other[cross] + other[span]) + (horizontal ? caption : 0);
      line = { axis, at, from, to, label };
    };
    for (const other of others) {
      const a = other[axis],
        n = other[length] + extra,
        b = a + n;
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
    if (prev && !resize) offer(prev.b + 32 - start, prev.b + 32, prev.other, '32 px');
    if (next) offer(next.a - 32 - end, next.a - 32, next.other, '32 px');
    if (line) guides.push(line);
  }
  return { ...delta, guides };
}

// Pack variable-width designs onto the lowest available shelf.
export function pack(items, available, gap = 32) {
  const skyline = [{ x: 0, end: Math.max(available, ...items.map(t => t.w)) + gap, y: 0 }];
  return items.map(({ w, h }) => {
    let left = 0,
      top = Infinity;
    for (let i = 0; i < skyline.length; i++) {
      const { x } = skyline[i],
        end = x + w + gap;
      if (end > skyline.at(-1).end) break;
      let y = skyline[i].y;
      for (let j = i + 1; j < skyline.length && skyline[j].x < end; j++) y = Math.max(y, skyline[j].y);
      if (y < top) {
        top = y;
        left = x;
      }
    }
    const end = left + w + gap;
    const i = skyline.findIndex(s => s.x === left);
    let j = i;
    while (skyline[j].end < end) j++;
    const tail = skyline[j];
    skyline.splice(i, j - i + 1, { x: left, end, y: top + h + caption + gap });
    if (tail.end > end) skyline.splice(i + 1, 0, { ...tail, x: end });
    return [left, top];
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
