// The shape of the desktop: which screens exist, where birds may stand, and how
// to walk from one screen to another. All coordinates are in screen pixels as
// Electron reports them, with every screen sharing one coordinate space.

const EDGE = 3; // screens this close count as touching

export const inside = (r, x, y, pad = 0) => x >= r.x + pad && x <= r.x + r.width - pad && y >= r.y + pad && y <= r.y + r.height - pad;
const right = (r) => r.x + r.width;
const bottom = (r) => r.y + r.height;
const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

/** The shared stretch of edge between two screens, or null if they don't touch. */
export function gateway(a, b) {
  const A = a.bounds;
  const B = b.bounds;
  const y0 = Math.max(A.y, B.y);
  const y1 = Math.min(bottom(A), bottom(B));
  const x0 = Math.max(A.x, B.x);
  const x1 = Math.min(right(A), right(B));
  if (y1 - y0 > 40) {
    if (Math.abs(right(A) - B.x) <= EDGE) return { axis: 'x', at: B.x, from: y0, to: y1, dir: 1 };
    if (Math.abs(right(B) - A.x) <= EDGE) return { axis: 'x', at: A.x, from: y0, to: y1, dir: -1 };
  }
  if (x1 - x0 > 40) {
    if (Math.abs(bottom(A) - B.y) <= EDGE) return { axis: 'y', at: B.y, from: x0, to: x1, dir: 1 };
    if (Math.abs(bottom(B) - A.y) <= EDGE) return { axis: 'y', at: A.y, from: x0, to: x1, dir: -1 };
  }
  return null;
}

export class World {
  /** displays: [{ id, bounds, workArea, blocked }] */
  constructor(displays = []) {
    this.set(displays);
  }

  set(displays) {
    this.displays = displays.map((d) => ({ ...d, blocked: Boolean(d.blocked) }));
  }

  get open() {
    return this.displays.filter((d) => !d.blocked);
  }

  byId(id) {
    return this.displays.find((d) => d.id === id) ?? null;
  }

  displayAt(x, y) {
    return this.displays.find((d) => inside(d.bounds, x, y)) ?? null;
  }

  /** Room for a bird of this size to stand without going off the edge. */
  standing(display, size) {
    const w = display.workArea;
    const side = Math.min(size * 0.55, w.width / 3);
    const head = Math.min(size * 0.95, w.height / 2);
    return { x: w.x + side, y: w.y + head, width: w.width - side * 2, height: w.height - head - Math.min(14, w.height / 10) };
  }

  randomSpot(display, size, rng) {
    const r = this.standing(display, size);
    return { x: r.x + rng() * r.width, y: r.y + rng() * r.height };
  }

  /** The closest place on an open screen where a bird may stand. */
  nearest(x, y, size) {
    let best = null;
    for (const d of this.open) {
      const r = this.standing(d, size);
      const p = { x: clamp(x, r.x, r.x + r.width), y: clamp(y, r.y, r.y + r.height), display: d };
      p.distance = Math.hypot(p.x - x, p.y - y);
      if (!best || p.distance < best.distance) best = p;
    }
    return best;
  }

  /** Waypoints from one screen to a spot on another, or null if there is no way. */
  route(fromDisplay, target, toDisplay, y0 = target.y, x0 = target.x) {
    if (!fromDisplay || fromDisplay.id === toDisplay.id) return [target];
    const queue = [[fromDisplay]];
    const seen = new Set([fromDisplay.id]);
    while (queue.length) {
      const trail = queue.shift();
      const last = trail[trail.length - 1];
      if (last.id === toDisplay.id) {
        const points = [];
        for (let i = 1; i < trail.length; i += 1) {
          const g = gateway(trail[i - 1], trail[i]);
          const margin = Math.min(50, (g.to - g.from) / 3);
          const wish = g.axis === 'x' ? (y0 + target.y) / 2 : (x0 + target.x) / 2;
          const along = clamp(wish, g.from + margin, g.to - margin);
          const step = 30 * g.dir;
          if (g.axis === 'x') points.push({ x: g.at - step, y: along }, { x: g.at + step, y: along });
          else points.push({ x: along, y: g.at - step }, { x: along, y: g.at + step });
        }
        return [...points, target];
      }
      for (const next of this.displays) {
        if (seen.has(next.id) || (next.blocked && next.id !== toDisplay.id) || !gateway(last, next)) continue;
        seen.add(next.id);
        queue.push([...trail, next]);
      }
    }
    return null;
  }

  /** A way off the desktop: a spot just outside an edge with no screen beyond it. */
  exit(display, x, y, size) {
    const b = display.bounds;
    const gap = size * 1.4;
    const options = [
      { x: b.x - gap, y, cost: x - b.x },
      { x: right(b) + gap, y, cost: right(b) - x },
      { x, y: bottom(b) + gap * 1.2, cost: (bottom(b) - y) * 1.3 },
      { x, y: b.y - gap * 0.3, cost: (y - b.y) * 1.6 },
    ].filter((p) => !this.displayAt(p.x, p.y));
    options.sort((p, q) => p.cost - q.cost);
    const best = options[0] ?? { x, y: bottom(b) + gap };
    return { x: best.x, y: best.y };
  }

  /** Where a bird walks in from, plus the first spot it heads for. */
  entrance(size, rng) {
    const { open } = this;
    if (!open.length) return null;
    const display = open[Math.floor(rng() * open.length)];
    const r = this.standing(display, size);
    const y = r.y + r.height * (0.35 + rng() * 0.6);
    const b = display.bounds;
    const gap = size * 1.2;
    const sides = [{ x: b.x - gap, y }, { x: right(b) + gap, y }].filter((p) => !this.displayAt(p.x, p.y));
    const from = sides.length ? sides[Math.floor(rng() * sides.length)] : { x: r.x + rng() * r.width, y: bottom(b) + gap };
    const inward = clamp(from.x, r.x, r.x + r.width);
    const reach = Math.min(r.width * 0.5, 160 + rng() * 260);
    const target = {
      x: clamp(from.x < b.x ? inward + reach : from.x > right(b) ? inward - reach : inward, r.x, r.x + r.width),
      y: clamp(from.y, r.y, r.y + r.height),
    };
    return { from, target, display };
  }
}
