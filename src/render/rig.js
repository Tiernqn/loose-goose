// The maths behind the birds: a tiny 3D skeleton seen by a fixed, tilted camera.
//
// World axes: gx runs right, gy runs down the screen (towards the viewer), z is up.
// Shapes are projected to flat 2D outlines, which is what gives the cartoon look
// while still letting a bird turn smoothly to face any direction.

import { SPECIES, STYLES } from '../shared/catalog.js';

const TILT = (36 * Math.PI) / 180;
export const GROUND = Math.sin(TILT); // how much the ground is foreshortened
export const RISE = Math.cos(TILT); // how much height shows on screen
const VIEW = [0, RISE, GROUND]; // unit vector pointing at the camera

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const project = (p) => [p[0], p[1] * GROUND - p[2] * RISE];
export const depth = (p) => p[1] * RISE + p[2] * GROUND;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const length = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => scale(a, 1 / (length(a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const vec = { dot, scale, add, sub, length, unit, cross };

/** A moving set of axes: where something is, and which way it faces. */
export class Frame {
  constructor(o, x, y, z) {
    this.o = o;
    this.x = x;
    this.y = y;
    this.z = z;
  }

  static heading(angle, origin = [0, 0, 0]) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return new Frame(origin, [c, s, 0], [-s, c, 0], [0, 0, 1]);
  }

  dir(v) {
    return add(add(scale(this.x, v[0]), scale(this.y, v[1])), scale(this.z, v[2]));
  }

  at(v) {
    return add(this.o, this.dir(v));
  }

  moved(v) {
    return new Frame(this.at(v), this.x, this.y, this.z);
  }

  /** Turn right (yaw), tip up (pitch), lean right (roll), in that order. */
  turned(yaw = 0, pitch = 0, roll = 0) {
    let { x, y, z } = this;
    if (yaw) {
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      [x, y] = [add(scale(x, c), scale(y, s)), add(scale(y, c), scale(x, -s))];
    }
    if (pitch) {
      const c = Math.cos(pitch);
      const s = Math.sin(pitch);
      [x, z] = [add(scale(x, c), scale(z, s)), add(scale(z, c), scale(x, -s))];
    }
    if (roll) {
      const c = Math.cos(roll);
      const s = Math.sin(roll);
      [y, z] = [add(scale(y, c), scale(z, -s)), add(scale(z, c), scale(y, s))];
    }
    return new Frame(this.o, x, y, z);
  }
}

// ---------------------------------------------------------------- 2D outlines
// Every shape has path(grow, dx, dy), a centre `c` and a rough radius `r`.

export class Blob {
  /** An ellipsoid: centre plus three half-axis vectors. */
  constructor(centre, ax, ay, az) {
    this.centre = centre;
    this.axes = [ax, ay, az];
    this.c = project(centre);
    this.d = depth(centre);
    let a = 0;
    let b = 0;
    let d = 0;
    for (const axis of this.axes) {
      const [px, py] = project(axis);
      a += px * px;
      b += px * py;
      d += py * py;
    }
    const mid = (a + d) / 2;
    const spread = Math.hypot((a - d) / 2, b);
    this.rx = Math.sqrt(mid + spread);
    this.ry = Math.sqrt(Math.max(0.01, mid - spread));
    this.angle = 0.5 * Math.atan2(2 * b, a - d);
    this.r = Math.min(this.rx, this.ry);
  }

  static on(frame, at, size) {
    return new Blob(frame.at(at), scale(frame.x, size[0]), scale(frame.y, size[1]), scale(frame.z, size[2]));
  }

  path(grow = 0, dx = 0, dy = 0) {
    const p = new Path2D();
    p.ellipse(this.c[0] + dx, this.c[1] + dy, Math.max(0.1, this.rx + grow), Math.max(0.1, this.ry + grow), this.angle, 0, Math.PI * 2);
    return p;
  }

  /**
   * A patch painted on the surface, as a polygon that wraps round the edge and
   * vanishes at the back. Returns null when it faces fully away.
   */
  patch(direction, size) {
    const [sa, sb] = Array.isArray(size) ? size : [size, size];
    const n = unit(direction);
    const up = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    const p = unit(cross(up, n));
    const q = cross(n, p);
    // Which way the camera is, measured in the ellipsoid's own round space.
    const w = unit(this.axes.map((axis) => dot(axis, VIEW) / dot(axis, axis)));
    const points = [];
    let visible = false;
    const steps = 26;
    for (let i = 0; i < steps; i += 1) {
      const t = (i / steps) * Math.PI * 2;
      const around = add(scale(p, Math.cos(t) * Math.sin(sa)), scale(q, Math.sin(t) * Math.sin(sb)));
      let u = unit(add(scale(n, Math.cos((sa + sb) / 2)), around));
      const facing = dot(u, w);
      if (facing > 0) visible = true;
      else u = unit(sub(u, scale(w, facing)));
      points.push(project(this.surface(u)));
    }
    if (!visible && dot(n, w) <= 0) return null;
    return new Poly(points);
  }

  surface(u) {
    return add(this.centre, add(add(scale(this.axes[0], u[0]), scale(this.axes[1], u[1])), scale(this.axes[2], u[2])));
  }

  /** How squarely a surface direction faces the camera, from -1 to 1. */
  facing(direction) {
    return dot(unit(direction), unit(this.axes.map((axis) => dot(axis, VIEW) / dot(axis, axis))));
  }
}

export class Tube {
  /** A round tube through 3D points with a radius at each one. */
  constructor(points, radii) {
    this.points = points;
    this.p = points.map(project);
    this.radii = radii;
    const m = Math.floor(points.length / 2);
    this.c = this.p[m];
    this.r = radii[m];
    this.d = depth(points[m]);
  }

  /** `grow` may be a number, or a function of position along the tube (0 to 1). */
  path(grow = 0, dx = 0, dy = 0, from = 0, to = 1) {
    const path = new Path2D();
    const n = this.p.length;
    const rad = (i) => Math.max(0.1, this.radii[i] + (typeof grow === 'function' ? grow(i / (n - 1)) : grow));
    const start = Math.floor(from * (n - 1));
    const end = Math.ceil(to * (n - 1));
    for (let i = start; i <= end; i += 1) {
      const [x, y] = this.p[i];
      const r = rad(i);
      path.moveTo(x + dx + r, y + dy);
      path.arc(x + dx, y + dy, r, 0, Math.PI * 2);
      if (i === start) continue;
      const [px, py] = this.p[i - 1];
      const len = Math.hypot(x - px, y - py);
      if (len < 0.05) continue;
      const nx = -(y - py) / len;
      const ny = (x - px) / len;
      const pr = rad(i - 1);
      // Wound the same way as the arcs, so overlaps never cancel out.
      path.moveTo(px + dx - nx * pr, py + dy - ny * pr);
      path.lineTo(x + dx - nx * r, y + dy - ny * r);
      path.lineTo(x + dx + nx * r, y + dy + ny * r);
      path.lineTo(px + dx + nx * pr, py + dy + ny * pr);
      path.closePath();
    }
    return path;
  }
}

export class Poly {
  constructor(points, { smooth = false } = {}) {
    this.p = points;
    this.smooth = smooth;
    let x = 0;
    let y = 0;
    for (const q of points) {
      x += q[0];
      y += q[1];
    }
    this.c = [x / points.length, y / points.length];
    this.r = points.reduce((sum, q) => sum + Math.hypot(q[0] - this.c[0], q[1] - this.c[1]), 0) / points.length;
  }

  static hull(points3) {
    return new Poly(convexHull(points3.map(project)));
  }

  path(grow = 0, dx = 0, dy = 0) {
    const path = new Path2D();
    const pts = this.p.map(([x, y]) => {
      const ox = x - this.c[0];
      const oy = y - this.c[1];
      const len = Math.hypot(ox, oy) || 1;
      const k = Math.max(0.05, len + grow) / len;
      return [this.c[0] + ox * k + dx, this.c[1] + oy * k + dy];
    });
    if (this.smooth) {
      const n = pts.length;
      const mid = (i) => [(pts[i][0] + pts[(i + 1) % n][0]) / 2, (pts[i][1] + pts[(i + 1) % n][1]) / 2];
      path.moveTo(...mid(n - 1));
      for (let i = 0; i < n; i += 1) path.quadraticCurveTo(...pts[i], ...mid(i));
    } else {
      pts.forEach((q, i) => (i ? path.lineTo(...q) : path.moveTo(...q)));
    }
    path.closePath();
    return path;
  }
}

function convexHull(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(pts), ...half(pts.reverse())];
}

/** Points round an ellipse lying in the plane of two of a frame's axes. */
export function ring(frame, at, u, v, ru, rv, steps = 14) {
  const out = [];
  for (let i = 0; i < steps; i += 1) {
    const t = (i / steps) * Math.PI * 2;
    out.push(add(frame.at(at), add(scale(frame[u], Math.cos(t) * ru), scale(frame[v], Math.sin(t) * rv))));
  }
  return out;
}

export function bezier(p0, p1, p2, p3, steps) {
  const out = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const s = 1 - t;
    out.push(add(add(scale(p0, s * s * s), scale(p1, 3 * s * s * t)), add(scale(p2, 3 * s * t * t), scale(p3, t * t * t))));
  }
  return out;
}

// ------------------------------------------------------- species x style sizes

const shapeCache = new Map();

/** A bird's measurements after an art style has reshaped it. */
export function resolveShape(speciesKey, styleKey) {
  const key = `${speciesKey}/${styleKey}`;
  if (shapeCache.has(key)) return shapeCache.get(key);
  const g = SPECIES[speciesKey].geom;
  const st = STYLES[styleKey];
  const legLength = g.leg ? g.bodyZ + g.leg.hip[2] : 0;
  const bodyZ = g.bodyZ - (1 - st.legs) * legLength;
  const body = scale(g.body, st.body);
  const head = scale(g.head.size, g.leg ? st.head : 1 + (st.head - 1) * 0.55);
  const grow = head[2] - g.head.size[2];
  const base = g.neck.base;
  const at = add(base, scale(sub(g.head.at, base), st.neck));
  at[2] += grow * 0.75;
  const shape = {
    ...g,
    body,
    bodyZ,
    legLength: legLength * st.legs,
    rump: { at: g.rump.at, size: scale(g.rump.size, st.body) },
    neck: { base, r0: g.neck.r0 * st.body, r1: g.neck.r1 * (1 + (st.head - 1) * 0.8) },
    head: { at, size: head },
    bill: { kind: g.bill.kind, length: g.bill.length * (styleKey === 'soft' ? 0.8 : 1), k: head[2] / g.head.size[2] },
    stride: g.leg ? (g.bodyZ + g.leg.hip[2]) * 1.4 : 34,
  };
  shapeCache.set(key, shape);
  return shape;
}
