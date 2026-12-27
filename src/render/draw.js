// Paints one bird onto a canvas. The origin is the spot on the ground beneath it.

import { SPECIES, STYLES } from '../shared/catalog.js';
import { Blob, Frame, Poly, Tube, bezier, clamp, depth, lerp, project, resolveShape, ring, vec, GROUND, RISE } from './rig.js';

/** Space a bird can need around its ground point, in units, at size 1. */
export const BOX = { left: 92, right: 92, top: 205, bottom: 46 };

// --------------------------------------------------------------------- colour

const rgbCache = new Map();
function rgb(hex) {
  let c = rgbCache.get(hex);
  if (!c) {
    const n = parseInt(hex.slice(1), 16);
    c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    rgbCache.set(hex, c);
  }
  return c;
}
const hex = (c) => `#${c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;
export const mix = (a, b, t) => hex(rgb(a).map((v, i) => lerp(v, rgb(b)[i], t)));
const shadeCache = new Map();
function shade(color, k = 1) {
  const key = `${color}${k}`;
  let c = shadeCache.get(key);
  if (!c) {
    const tint = [1 - 0.17 * k, 1 - 0.22 * k, 1 - 0.1 * k]; // cool, slightly violet shadows
    c = hex(rgb(color).map((v, i) => v * tint[i]));
    shadeCache.set(key, c);
  }
  return c;
}

// -------------------------------------------------------------------- painter

class Painter {
  constructor(ctx, styleKey) {
    this.ctx = ctx;
    this.key = styleKey;
    this.style = STYLES[styleKey];
    this.ow = this.style.outline;
    this.ink = this.style.ink;
    this.soft = this.style.shading === 'soft';
  }

  /** The dark contour: the same shape, slightly bigger, drawn underneath. */
  contour(shape, grow = 1) {
    if (!this.ow) return;
    this.ctx.fillStyle = this.ink;
    const ow = this.ow;
    this.ctx.fill(shape.path(typeof grow === 'function' ? (t) => ow * grow(t) - (1 - grow(t)) * 1.2 : ow * grow));
  }

  flat(shape, color) {
    this.ctx.fillStyle = color;
    this.ctx.fill(shape.path());
  }

  /** Light and shade over an ellipsoid that has already been painted. */
  light(blob, strength = 1) {
    const { ctx } = this;
    ctx.save();
    ctx.clip(blob.path());
    if (this.soft) {
      ctx.translate(blob.c[0], blob.c[1]);
      ctx.rotate(blob.angle);
      ctx.scale(blob.rx, blob.ry);
      const c = Math.cos(-blob.angle);
      const s = Math.sin(-blob.angle);
      const lx = -0.32 * c + 0.45 * s;
      const ly = -0.32 * s - 0.45 * c;
      const g = ctx.createRadialGradient(lx, ly, 0.05, lx * 0.35, ly * 0.35, 1.08);
      g.addColorStop(0, `rgba(255,255,255,${0.42 * strength})`);
      g.addColorStop(0.45, 'rgba(255,255,255,0)');
      g.addColorStop(0.72, `rgba(104,78,150,${0.07 * strength})`);
      g.addColorStop(1, `rgba(92,66,140,${0.36 * strength})`);
      ctx.fillStyle = g;
      ctx.fillRect(-1.2, -1.2, 2.4, 2.4);
    } else {
      const p = blob.path(0, -blob.r * 0.2, -blob.r * 0.32);
      p.rect(blob.c[0] - 200, blob.c[1] - 200, 400, 400);
      ctx.fillStyle = `rgba(62,34,112,${0.19 * strength})`;
      ctx.fill(p, 'evenodd');
    }
    ctx.restore();
  }

  /** Paint a non-ellipsoid shape with its shading built in. */
  solid(shape, color, from = 0, blend = false) {
    const { ctx } = this;
    // `blend` hides the shading at the root of a tube, so it grows out of the body.
    const path = (g, dx, dy) => {
      if (!(shape instanceof Tube)) return shape.path(g, dx, dy);
      if (!blend) return shape.path(g, dx, dy, from);
      return shape.path((t) => {
        const k = clamp(t / 0.5, 0, 1);
        return this.soft ? g * k : g + (1 - k) * shape.r * 0.75;
      }, dx, dy, from);
    };
    if (this.soft) {
      const steps = 5;
      for (let i = 0; i < steps; i += 1) {
        const t = i / (steps - 1);
        const inset = shape.r * 0.62 * t;
        ctx.fillStyle = mix(shade(color, 1.25), mix(color, '#ffffff', 0.16), Math.sqrt(t));
        ctx.fill(path(-inset, -inset * 0.35, -inset * 0.5));
      }
      return;
    }
    const base = blend ? shape.path((t) => -0.9 * (1 - clamp(t / 0.3, 0, 1)), 0, 0, from) : shape.path(0, 0, 0, from);
    ctx.fillStyle = shade(color);
    ctx.fill(base);
    ctx.save();
    ctx.clip(base);
    ctx.fillStyle = color;
    ctx.fill(path(0.2, -shape.r * 0.22, -shape.r * 0.3));
    ctx.restore();
    if (blend) {
      ctx.fillStyle = color;
      ctx.fill(shape.path(0.3, 0, 0, 0, 0.2)); // cover the seam at the root
    }
  }

  piece(shape, color, grow = 1) {
    this.contour(shape, grow);
    if (shape instanceof Blob) {
      this.flat(shape, color);
      this.light(shape);
    } else {
      this.solid(shape, color);
    }
  }

  line(points, color, width, close = false) {
    const { ctx } = this;
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    if (close) ctx.closePath();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

const fadeIn = (t) => clamp((t - 0.04) / 0.3, 0, 1);

// ----------------------------------------------------------------- the bird

function paintBird(ctx, speciesKey, outfit, styleKey, pose) {
  const sp = SPECIES[speciesKey];
  const g = resolveShape(speciesKey, styleKey);
  const paint = new Painter(ctx, styleKey);
  const { soft } = paint;
  const col = sp.colors;
  const layers = [];
  const layer = (d, draw) => layers.push([d, draw]);

  const sit = pose.sit;
  const sq = pose.squash;
  const fat = 1 + sq * 0.55;
  const bodySize = [g.body[0] * fat, g.body[1] * fat, g.body[2] * (1 - sq)];
  const restZ = g.body[2] * 0.86;
  const z = lerp(g.bodyZ, Math.min(g.bodyZ, restZ), sit) * (1 - Math.max(0, sq) * 0.35) + pose.bob * (1 - sit) + pose.lift;

  const facing = Frame.heading(pose.heading);
  const steady = facing.moved([0, 0, z]);
  const trunk = steady.turned(0, pose.pitch, pose.roll);
  const bodyDepth = depth(trunk.o);
  const rel = (p) => depth(p) - bodyDepth;

  // --- legs
  if (g.leg && sit < 0.75) {
    for (const leg of pose.legs) {
      const hip = trunk.at([g.leg.hip[0], g.leg.hip[1] * leg.side, g.leg.hip[2]]);
      const footZ = pose.lift + leg.z + 1.4 - leg.hang * 3;
      const flatFoot = facing.at([g.leg.hip[0] + leg.x, g.leg.hip[1] * leg.side * 0.95, footZ]);
      const ankle = vec.add(flatFoot, [0, 0, 1.2]);
      const mid = vec.add(vec.scale(vec.add(hip, ankle), 0.5), vec.scale(facing.x, -2.5 - Math.max(0, leg.z) * 0.35));
      const w = (g.leg.thickness / 2) * (soft ? 1.25 : 1);
      const shin = new Tube([hip, vec.scale(vec.add(hip, mid), 0.5), mid, ankle], [w * 1.25, w * 1.1, w, w]);
      const f = Frame.heading(pose.heading + leg.side * 0.16, ankle).turned(0, leg.toe);
      const L = g.leg.foot;
      const web = [[-0.24, 0], [0.18, -0.3], [0.86, -0.56], [0.74, -0.24], [1.04, 0], [0.74, 0.24], [0.86, 0.56], [0.18, 0.3]]
        .map(([x, y]) => project(f.at([x * L, y * L, -1])));
      const foot = new Poly(web);
      layer(-60 + rel(hip) * 0.1, () => {
        paint.contour(foot, 0.9);
        paint.contour(shin, 0.9);
        paint.flat(foot, soft ? mix(col.leg, '#ffffff', 0.12) : col.leg);
        paint.solid(shin, col.leg);
      });
    }
  }

  // --- tail
  const tailRoot = trunk.moved([-g.body[0] * 0.3, 0, 0]).turned(pose.wag, 0);
  const tailAt = (p) => tailRoot.at([p[0] + g.body[0] * 0.3, p[1], p[2] + pose.tailUp * 5]);
  if (sp.wisp) {
    // The ghost trails away into nothing instead of having legs.
    const pts = [];
    const radii = [];
    for (let i = 0; i <= 9; i += 1) {
      const t = i / 9;
      const wave = Math.sin(pose.time * 3.2 - t * 4.5) * t;
      pts.push(trunk.at([-12 - t * 38, wave * 9, -3 - t * 21 + Math.cos(pose.time * 2.6 - t * 4) * 3 * t]));
      radii.push(lerp(15, 1.6, t ** 0.8));
    }
    const wisp = new Tube(pts, radii);
    layer(rel(pts[5]) - 8, () => paint.piece(wisp, col.tail, fadeIn));
  }
  {
    const from = tailAt(g.tail.from);
    const to = tailAt(g.tail.to);
    const mid = vec.scale(vec.add(from, to), 0.5);
    const tail = new Tube([from, mid, to], [g.tail.r0, (g.tail.r0 + g.tail.r1) * 0.52, g.tail.r1]);
    layer(rel(mid), () => {
      paint.piece(tail, col.tail, (t) => clamp(t * 2.4, 0, 1));
      if (sp.curl) {
        const curl = [];
        for (let i = 0; i <= 8; i += 1) {
          const t = i / 8;
          const a = -0.6 + t * 4.1;
          const r = 6.5 * (1 - t * 0.45);
          curl.push(tailAt([g.tail.to[0] + 9 + Math.cos(a) * r * -1, 0, g.tail.to[2] + 4 + Math.sin(a) * r]));
        }
        const hook = new Tube(curl, curl.map((_, i) => 1.9 - i * 0.12));
        paint.contour(hook, 0.8);
        paint.flat(hook, col.tail === sp.curl ? col.tail : sp.curl);
      }
    });
  }

  // --- body
  const body = Blob.on(trunk, [0, 0, 0], bodySize);
  const rump = Blob.on(trunk, g.rump.at, [g.rump.size[0], g.rump.size[1] * fat, g.rump.size[2] * (1 - sq * 0.6)]);
  layer(0, () => {
    paint.contour(rump);
    paint.contour(body);
    paint.flat(rump, col.rump);
    paint.light(rump, 0.8);
    paint.flat(body, col.body);
    ctx.save();
    ctx.clip(body.path());
    for (const mark of sp.marks ?? []) {
      if (mark.on !== 'body') continue;
      const patch = body.patch(mark.dir, mark.size);
      if (patch) paint.flat(patch, mark.color);
    }
    ctx.restore();
    paint.light(body);
    if (sp.gloss && !soft) {
      ctx.save();
      ctx.clip(body.path());
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.ellipse(body.c[0] - body.rx * 0.22, body.c[1] - body.ry * 0.6, body.rx * 0.26, body.ry * 0.12, -0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });

  // --- wings
  for (const side of [-1, 1]) {
    const w = g.wing;
    const s = pose.spread;
    const shoulder = trunk.moved([w.at[0] + w.length * 0.35, w.at[1] * side * fat * 0.88, w.at[2] + 1.5]);
    const lift = pose.flap;
    const out = [0, Math.cos(lift) * side, Math.sin(lift)];
    const thin = [0, -Math.sin(lift) * side, Math.cos(lift)];
    const span = w.span;
    // Each blob blends from its folded place against the body to its open one.
    const blend = (fAt, fA, fB, fC, oAt, oA, oB, oC) => {
      const m = (a, b) => vec.add(vec.scale(a, 1 - s), vec.scale(b, s));
      return new Blob(shoulder.at(m(fAt, oAt)), shoulder.dir(m(fA, oA)), shoulder.dir(m(fB, oB)), shoulder.dir(m(fC, oC)));
    };
    const L = w.length;
    const H = w.height;
    const main = blend(
      [-L * 0.55, side * 1.4, -1.5], [L * 0.82, 0, -L * 0.1], [0, 3.6, 0], [H * 0.12, -side * H * 0.42, H * 0.86],
      vec.add(vec.scale(out, span * 0.52), [-1, 0, 0]), [L * 0.52, 0, 0], vec.scale(thin, 2.6), vec.scale(out, span * 0.62),
    );
    const feathers = [0, 1, 2].map((i) => blend(
      [-L * (1.18 - i * 0.12), side * (0.4 + i * 0.5), 4.2 - i * 4.4], [L * 0.4, 0, L * (0.1 - i * 0.07)], [0, 2.4, 0], [0, 0, H * 0.34],
      vec.add(vec.scale(out, span * (1.02 - i * 0.33)), [-L * (0.3 + i * 0.1), 0, 0]), [L * 0.42, 0, 0], vec.scale(thin, 2), vec.scale(out, span * 0.24),
    ));
    const d = rel(main.centre);
    layer(d + 1.5, () => {
      for (const f of feathers) paint.contour(f, 0.9);
      paint.contour(main, 0.9);
      const tipColor = soft ? mix(col.wing, col.feather, 0.3) : mix(col.wing, col.feather, 0.42);
      for (const f of feathers) {
        paint.flat(f, tipColor);
        if (!soft && styleKey !== 'pixel') {
          ctx.strokeStyle = mix(col.feather, paint.ink, 0.18);
          ctx.lineWidth = 0.9;
          ctx.stroke(f.path(-0.2));
        }
      }
      paint.flat(main, col.wing);
      paint.light(main, 0.85);
      if (!soft && s < 0.5) {
        ctx.save();
        ctx.clip(main.path());
        for (const k of [0.1, 0.42]) {
          const arc = [];
          for (let i = 0; i <= 6; i += 1) {
            const a = -1.05 + (i / 6) * 2.1;
            arc.push(project(vec.add(main.centre, vec.add(
              vec.scale(main.axes[0], -k - Math.cos(a) * 0.32), vec.scale(main.axes[2], Math.sin(a) * 0.52)))));
          }
          paint.line(arc, mix(col.wing, paint.ink, 0.36), styleKey === 'pixel' ? 2 : 1.3);
        }
        ctx.restore();
      }
    });

    if (sp.sail) {
      const base = [[2, 9], [-9, 13], [-20, 10]].map(([x, y]) => trunk.at([x, y * side, bodySize[2] * 0.72]));
      const top = trunk.at([-21, 11 * side, bodySize[2] * 0.72 + 21]);
      const top2 = trunk.at([-12, 12 * side, bodySize[2] * 0.72 + 15]);
      const sail = new Poly([base[0], top2, top, base[2], base[1]].map(project), { smooth: false });
      layer(d + 3, () => {
        paint.contour(sail);
        paint.solid(sail, sp.sail);
        paint.line([project(base[1]), project(vec.scale(vec.add(top, top2), 0.5))], mix(sp.sail, '#ffffff', 0.6), 1.6);
      });
    }
  }

  // --- neck and head move as one piece
  const headFrame = steady.moved(pose.head.map((v, i) => (i === 2 ? v * (1 - Math.max(0, sq) * 0.4) : v)))
    .turned(pose.headYaw, pose.headTip, pose.roll * 0.35);
  const H = g.head.size;
  const root = trunk.at(g.neck.base);
  const reach = vec.length(vec.sub(headFrame.o, root)) * 0.36;
  const neckPts = bezier(
    root,
    vec.add(root, vec.scale(trunk.dir([0.72, 0, 0.69]), reach)),
    vec.add(headFrame.o, vec.scale(headFrame.dir([-0.3, 0, -0.95]), reach)),
    headFrame.o,
    12,
  );
  const neck = new Tube(neckPts, neckPts.map((_, i) => lerp(g.neck.r0, g.neck.r1, clamp((i / 12) * 1.35, 0, 1))));
  const head = Blob.on(headFrame, [0, 0, 0], H);
  const inFront = vec.dot(facing.x, [0, RISE, 0]);
  const tucked = pose.headYaw > 1.6 || pose.headYaw < -1.6;
  const neckLayer = tucked ? 30 : inFront < -0.16 ? -13 : lerp(5, 17, clamp(inFront + 0.2, 0, 1));

  layer(neckLayer, () => {
    const billFirst = depth(headFrame.x) < -0.12;
    const crest = sp.crest && new Tube(
      [[-0.5, 0, 0.45], [-1.05, 0, 0.25], [-1.55, 0, -0.35], [-1.7, 0, -1.05]].map((p) => headFrame.at(p.map((v, i) => v * H[i]))),
      [7.5, 6.2, 4.4, 2.2],
    );
    const crestBehind = crest && depth(headFrame.x) > -0.1;

    if (billFirst) paintBill(paint, sp, g, headFrame, pose);
    if (crestBehind) paint.piece(crest, sp.crest);
    paint.contour(neck, fadeIn);
    paint.contour(head);
    paint.solid(neck, col.neck, 0, true);
    if (sp.ring) {
      const at = neckPts[4];
      const along = vec.unit(vec.sub(neckPts[6], neckPts[2]));
      const band = new Tube([vec.sub(at, vec.scale(along, 1.4)), vec.add(at, vec.scale(along, 1.4))], [neck.radii[4] + 0.4, neck.radii[5] + 0.4]);
      paint.solid(band, sp.ring);
    }
    if (outfit === 'scarf' || outfit === 'bowtie') paintNeckwear(paint, outfit, g, facing, neck, neckPts, headFrame, pose);
    if (outfit === 'scarf' || outfit === 'bowtie') paint.contour(head);
    paint.solid(neck, col.neck, 0.72);
    paint.flat(head, col.head);
    ctx.save();
    ctx.clip(head.path());
    for (const mark of sp.marks ?? []) {
      if (mark.on !== 'head') continue;
      for (const m of mark.mirror ? [-1, 1] : [1]) {
        const patch = head.patch([mark.dir[0], mark.dir[1] * m, mark.dir[2]], mark.size);
        if (patch) paint.flat(patch, mark.color);
      }
    }
    ctx.restore();
    paint.light(head);
    if (sp.tuft) {
      for (const [x, y, h] of [[-0.1, -0.12, 6], [0, 0.02, 8], [-0.16, 0.16, 5.5]]) {
        const p0 = headFrame.at([x * H[0], y * H[1], H[2] * 0.92]);
        const p1 = headFrame.at([x * H[0] - 3, y * H[1] * 3, H[2] * 0.92 + h]);
        paint.line([project(p0), project(p1)], paint.ow ? paint.ink : shade(sp.tuft), paint.ow ? 2 : 2.4);
      }
    }
    if (crest && !crestBehind) paint.piece(crest, sp.crest);
    paintFace(paint, sp, g, headFrame, head, pose, col, outfit);
    if (!billFirst) paintBill(paint, sp, g, headFrame, pose);
    if (outfit === 'tophat' || outfit === 'party') paintHat(paint, outfit, g, headFrame);
  });

  layers.sort((a, b) => a[0] - b[0]);
  for (const [, draw] of layers) draw();

  const topOfHead = project(headFrame.at([0, 0, H[2]]));
  return { head: topOfHead, bill: project(headFrame.at([H[0] + g.bill.length, 0, 0])), side: Math.cos(pose.heading) };
}

function paintBill(paint, sp, g, frame, pose) {
  const H = g.head.size;
  const k = g.bill.k;
  const L = g.bill.length * k ** 0.6;
  const color = sp.colors.bill;
  const open = pose.beak * 0.62;
  const x0 = H[0] * 0.68;
  const upper = frame.moved([x0, 0, -H[2] * 0.16]).turned(0, open * 0.35);
  const lower = frame.moved([x0, 0, -H[2] * 0.34]).turned(0, -open);
  let up;
  let low;
  if (g.bill.kind === 'goose') {
    up = [...ring(upper, [0, 0, 0], 'y', 'z', 5.4 * k, 5 * k), ...ring(upper, [L * 0.6, 0, -0.8 * k], 'y', 'z', 4 * k, 2.9 * k), ...ring(upper, [L * 1.08, 0, -1.8 * k], 'y', 'z', 2.3 * k, 1.5 * k)];
    low = [...ring(lower, [0, 0, 0], 'y', 'z', 4.4 * k, 2.8 * k), ...ring(lower, [L * 0.92, 0, -0.2 * k], 'y', 'z', 2.1 * k, 1.1 * k)];
  } else {
    up = [...ring(upper, [0, 0, 0], 'y', 'z', 5.4 * k, 4.3 * k), ...ring(upper, [L * 0.75, 0, -1.2 * k], 'y', 'z', 6 * k, 1.9 * k), ...ring(upper, [L * 1.12, 0, -0.7 * k], 'y', 'z', 4.2 * k, 1.3 * k)];
    low = [...ring(lower, [0, 0, 0], 'y', 'z', 4.6 * k, 2.4 * k), ...ring(lower, [L * 0.95, 0, 0], 'y', 'z', 4.6 * k, 1.1 * k)];
  }
  const top = Poly.hull(up);
  const bottom = Poly.hull(low);
  if (pose.beak > 0.12) {
    const mouth = Poly.hull([
      ...ring(upper, [0, 0, -1], 'y', 'z', 3.8 * k, 1), ...ring(upper, [L * 0.8, 0, -1.6 * k], 'y', 'z', 2.6 * k, 0.6),
      ...ring(lower, [L * 0.75, 0, 0.6 * k], 'y', 'z', 2.6 * k, 0.6), ...ring(lower, [0, 0, 0], 'y', 'z', 3.8 * k, 1),
    ]);
    paint.contour(bottom);
    paint.contour(top);
    paint.contour(mouth, 0.7);
    paint.solid(bottom, shade(color, 0.8));
    paint.flat(mouth, '#93304a');
  } else {
    paint.contour(bottom);
    paint.contour(top);
    paint.solid(bottom, shade(color, 1.1));
  }
  paint.solid(top, color);
  if (paint.key !== 'pixel') {
    for (const side of [-1, 1]) {
      if (depth(frame.y) * side < 0.12) continue;
      const n = project(upper.at([L * 0.42, side * 4 * k, 1.6 * k]));
      paint.line([n, [n[0] + 0.1, n[1]]], mix(color, paint.ink, 0.62), 1.4);
    }
  }
}

function paintFace(paint, sp, g, frame, head, pose, col, outfit) {
  const { ctx, style, key } = paint;
  const kind = sp.eye === 'hollow' ? 'hollow' : style.eyes;
  const at = g.eye.at;
  const reach = g.eye.size * style.eye;

  if (style.blush && kind !== 'hollow') {
    for (const side of [-1, 1]) {
      const cheek = head.patch([0.7, side * 0.74, -0.16], [0.25, 0.17]);
      if (!cheek) continue;
      ctx.save();
      ctx.clip(head.path());
      ctx.globalAlpha *= 0.62;
      paint.flat(cheek, style.blush);
      ctx.restore();
    }
  }

  for (const side of [-1, 1]) {
    const dir = [at[0], side * at[1], at[2] + (kind === 'dot' ? -0.06 : 0)];
    if (outfit === 'shades') {
      const lens = head.patch([0.74, side * 0.6, at[2] - 0.02], [0.52, 0.42]);
      if (lens && head.facing([0.74, side * 0.6, at[2]]) > 0.12) {
        paint.contour(lens, 0.7);
        paint.flat(lens, '#2b2838');
        ctx.save();
        ctx.clip(lens.path());
        paint.line([[lens.c[0] - 3.4, lens.c[1] + 1.4], [lens.c[0] + 0.6, lens.c[1] - 4]], 'rgba(255,255,255,0.55)', key === 'pixel' ? 2.6 : 1.7);
        ctx.restore();
      }
      // The arm runs back along the side of the head.
      const arm = [[0.45, 0.93, at[2] + 0.05], [0.05, 1.03, at[2] + 0.1], [-0.35, 0.96, at[2] + 0.02]];
      if (head.facing([0, side, 0.1]) > 0.05) {
        paint.line(arm.map((p) => project(head.surface([p[0], p[1] * side, p[2]]))), '#2b2838', 2.2);
      }
      continue;
    }

    if (head.facing(dir) < 0.24) continue;
    if (kind === 'pixel' || (kind === 'hollow' && key === 'pixel')) {
      const [ex, ey] = project(head.surface(vec.unit([dir[0] - 0.2, dir[1], dir[2] + 0.06])));
      pose.pixelEyes.push({ x: ex, y: ey, shut: pose.lids > 0.6, happy: pose.happy, cross: pose.angry > 0.4, ring: sp.eyeRing });
      continue;
    }
    const eye = head.patch(dir, kind === 'cartoon' ? [reach * 0.92, reach * 1.12] : [reach * 0.8, reach * 1.05]);
    if (!eye) continue;
    const centre = project(head.surface(vec.unit(dir)));
    const size = H(head) * reach;

    if (pose.happy || pose.lids > 0.9) {
      const bend = pose.happy ? -1 : 0.8;
      const p = [-1, -0.5, 0, 0.5, 1].map((u) => {
        const q = project(head.surface(vec.unit(vec.add(vec.unit(dir), vec.scale(tangent(dir), u * reach * 0.95)))));
        return [q[0], q[1] + bend * (1 - u * u) * size * 0.62 + (pose.happy ? size * 0.25 : 0)];
      });
      paint.line(p, kind === 'hollow' ? '#46598c' : paint.ow ? paint.ink : '#4a3d5c', 2);
      continue;
    }

    if (kind === 'cartoon') {
      ctx.fillStyle = paint.ink;
      ctx.fill(eye.path(1.35));
      paint.flat(eye, '#ffffff');
      ctx.save();
      ctx.clip(eye.path());
      const pupil = head.patch([dir[0] + 0.12, dir[1] * 0.94, dir[2] - 0.02], [reach * 0.6, reach * 0.78]);
      if (pupil) {
        paint.flat(pupil, '#221a2c');
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(pupil.c[0] - size * 0.2, pupil.c[1] - size * 0.32, Math.max(0.8, size * 0.24), 0, Math.PI * 2);
        ctx.fill();
      }
      if (pose.lids > 0.04 || pose.angry > 0.1) {
        // A lid that drops, and tips towards the bill when cross.
        const towardsBill = Math.sign(project(frame.x)[0]) || side;
        const tilt = pose.angry * 0.5 * towardsBill;
        const drop = -eye.r * 1.5 + eye.r * 2.5 * Math.max(pose.lids, pose.angry * 0.3);
        ctx.translate(eye.c[0], eye.c[1]);
        ctx.rotate(tilt);
        ctx.fillStyle = col.head;
        ctx.fillRect(-14, drop - 24, 28, 24);
        ctx.fillStyle = paint.ink;
        ctx.fillRect(-14, drop - 0.8, 28, 1.7);
      }
      ctx.restore();
    } else {
      const color = kind === 'hollow' ? '#46598c' : '#2c2236';
      if (sp.eyeRing) {
        ctx.fillStyle = sp.eyeRing;
        ctx.fill(eye.path(1.3));
      }
      paint.flat(eye, color);
      if (kind !== 'hollow') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(centre[0] - size * 0.28, centre[1] - size * 0.42, size * 0.32, 0, Math.PI * 2);
        ctx.fill();
      }
      if (pose.lids > 0.2 || pose.angry > 0.3) {
        ctx.save();
        ctx.clip(eye.path(0.6));
        ctx.fillStyle = col.head;
        const tilt = pose.angry * 0.5 * (Math.sign(project(frame.x)[0]) || side);
        ctx.translate(eye.c[0], eye.c[1]);
        ctx.rotate(tilt);
        ctx.fillRect(-12, -20, 24, 20 - eye.r * 0.9 + eye.r * 1.9 * Math.max(pose.lids * 0.8, pose.angry * 0.3));
        ctx.restore();
      }
    }
  }

  if (outfit === 'shades') {
    const bridge = [-0.32, 0, 0.32].map((y) => project(head.surface(vec.unit([0.93, y, at[2] + 0.12]))));
    if (head.facing([1, 0, at[2]]) > 0) paint.line(bridge, '#2b2838', 2.4);
  }
}

const H = (blob) => vec.length(blob.axes[2]);
function tangent(dir) {
  const n = vec.unit(dir);
  return vec.unit(vec.cross([0, 0, 1], n));
}

function paintHat(paint, outfit, g, frame) {
  const { ctx } = paint;
  const h = (g.head.size[1] + g.head.size[2]) / 2;
  const seat = frame.moved([-h * 0.34, 0, g.head.size[2] * 0.86]).turned(0, 0.3, 0.08);
  const disc = (z, r) => ring(seat, [0, 0, z], 'x', 'y', r, r, 18);
  if (outfit === 'tophat') {
    const brim = Poly.hull([...disc(0, h * 1.04), ...disc(1.6, h * 1.04)]);
    const crown = Poly.hull([...disc(1.4, h * 0.7), ...disc(h * 1.28, h * 0.8)]);
    const band = Poly.hull([...disc(1.4, h * 0.71), ...disc(h * 0.4, h * 0.73)]);
    const lid = Poly.hull(disc(h * 1.28, h * 0.8));
    paint.contour(brim);
    paint.solid(brim, '#4b4166');
    paint.contour(crown);
    paint.solid(crown, '#4b4166');
    paint.solid(band, '#ee4b4f');
    paint.flat(lid, '#675b88');
  } else {
    const height = h * 1.65;
    const r = h * 0.72;
    const slice = (a, b) => Poly.hull([...disc(a * height, r * (1 - a)), ...disc(b * height, r * (1 - b) + 0.05)]);
    const cone = slice(0, 0.97);
    paint.contour(cone);
    paint.solid(cone, '#38b6d8');
    ctx.save();
    ctx.clip(cone.path());
    for (const [a, b, c] of [[0.02, 0.18, '#ffd23e'], [0.36, 0.52, '#ff6b8b'], [0.7, 0.84, '#ffd23e']]) paint.flat(slice(a, b), c);
    ctx.restore();
    const pom = new Blob(seat.at([0, 0, height]), vec.scale(seat.x, h * 0.26), vec.scale(seat.y, h * 0.26), vec.scale(seat.z, h * 0.26));
    paint.piece(pom, '#ffffff');
  }
}

function paintNeckwear(paint, outfit, g, facing, neck, neckPts, headFrame, pose) {
  const long = vec.length(vec.sub(neckPts[12], neckPts[0])) > g.neck.r0 * 2.4;
  const i = outfit === 'scarf' ? (long ? 4 : 5) : (long ? 6 : 3);
  const at = neckPts[i];
  const along = vec.unit(vec.sub(neckPts[i + 1], neckPts[i - 1]));
  const r = neck.radii[i];
  const fwd = vec.unit(vec.sub(facing.x, vec.scale(along, vec.dot(facing.x, along))));
  const side = vec.cross(along, fwd);

  if (outfit === 'scarf') {
    const wrap = new Blob(at, vec.scale(fwd, r + 3.4), vec.scale(side, r + 3.4), vec.scale(along, 5));
    const knot = vec.add(at, vec.add(vec.scale(fwd, r * 0.75), vec.scale(side, r * 0.85)));
    const swing = Math.sin(pose.time * 5) * 1.6;
    const drop = [knot, vec.add(knot, [facing.x[0] * 2, facing.x[1] * 2, -8]), vec.add(knot, [facing.x[0] * (1 + swing), facing.x[1] * (1 + swing), -18])];
    const tail = new Tube(drop, [3.6, 4.2, 4.8]);
    const tailFront = depth(knot) - depth(at) > -2;
    const drawTail = () => {
      paint.piece(tail, '#e5484d');
      paint.flat(new Tube([drop[1], vec.add(drop[1], [0, 0, -2.4])], [4.2, 4.3]), '#ffffff');
    };
    if (!tailFront) drawTail();
    paint.piece(wrap, '#e5484d');
    if (tailFront) drawTail();
  } else {
    const front = vec.add(at, vec.scale(fwd, r + (long ? 1 : 3)));
    if (vec.dot(fwd, [0, RISE, GROUND]) < -0.35) return;
    const k = clamp(r / 6.4, 1.05, 1.4) * (g.mass < 0.5 ? 0.85 : 1);
    for (const s of [-1, 1]) {
      const p = (a, b) => project(vec.add(front, vec.add(vec.scale(side, a * s * k), vec.scale(along, b * k))));
      const wing = new Poly([p(0, 1.6), p(10, 6), p(11, 0), p(10, -6), p(0, -1.6)]);
      paint.contour(wing);
      paint.solid(wing, '#e5484d');
    }
    const knot = new Blob(front, vec.scale(fwd, 2.4), vec.scale(side, 2.8 * k), vec.scale(along, 3.2 * k));
    paint.piece(knot, '#b92f3c');
  }
}

// ----------------------------------------------------------------- pixel art

const scratch = { canvas: null, ctx: null };
const palettes = new Map();

const OUTFIT_COLORS = {
  tophat: ['#4b4166', '#675b88', '#ee4b4f'],
  party: ['#38b6d8', '#ffd23e', '#ff6b8b', '#ffffff'],
  scarf: ['#e5484d', '#ffffff'],
  shades: ['#2b2838', '#9a95a8'],
  bowtie: ['#e5484d', '#b92f3c'],
};

function paletteFor(species, outfit, mouth) {
  const key = `${species}/${outfit}/${mouth}`;
  if (palettes.has(key)) return palettes.get(key);
  const sp = SPECIES[species];
  const colors = new Set([STYLES.pixel.ink, '#ffffff', ...(mouth ? ['#93304a'] : [])]);
  const { feather, ...main } = sp.colors;
  const own = [...Object.values(main), mix(main.wing, feather, 0.42), ...(sp.marks ?? []).map((m) => m.color), sp.ring, sp.crest, sp.sail, sp.curl, ...(OUTFIT_COLORS[outfit] ?? [])].filter(Boolean);
  for (const c of own) {
    colors.add(c);
    colors.add(shade(c));
  }
  const ink = rgb(STYLES.pixel.ink);
  const list = [...colors].map((c) => ({ see: rgb(c), use: rgb(c) }));
  // A dot that is half outline becomes outline, not whatever colour is nearest.
  for (const c of colors) list.push({ see: rgb(mix(c, STYLES.pixel.ink, 0.5)), use: ink });
  const palette = { list, memo: new Map() };
  palettes.set(key, palette);
  return palette;
}

function snap(palette, r, g, b) {
  const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
  let best = palette.memo.get(key);
  if (!best) {
    let bestD = Infinity;
    for (const c of palette.list) {
      const d = 2 * (c.see[0] - r) ** 2 + 4 * (c.see[1] - g) ** 2 + 3 * (c.see[2] - b) ** 2;
      if (d < bestD) {
        bestD = d;
        best = c.use;
      }
    }
    palette.memo.set(key, best);
  }
  return best;
}

function sprite(width, height) {
  if (!scratch.canvas || scratch.canvas.width < width || scratch.canvas.height < height) {
    scratch.canvas = new OffscreenCanvas(Math.max(width, scratch.canvas?.width ?? 0), Math.max(height, scratch.canvas?.height ?? 0));
    scratch.ctx = scratch.canvas.getContext('2d', { willReadFrequently: true });
  }
  scratch.ctx.setTransform(1, 0, 0, 1, 0, 0);
  scratch.ctx.clearRect(0, 0, scratch.canvas.width, scratch.canvas.height);
  return scratch.ctx;
}

/** Pixel eyes are placed dot by dot, the way a sprite artist would. */
function stampEyes(ctx, eyes, px, hollow) {
  const dark = hollow ? '#46598c' : STYLES.pixel.ink;
  for (const e of eyes) {
    const x = Math.round((e.x + BOX.left) / px - 1);
    const y = Math.round((e.y + BOX.top) / px - 1.5);
    const dot = (dx, dy, w, h, c) => {
      ctx.fillStyle = c;
      ctx.fillRect(x + dx, y + dy, w, h);
    };
    if (e.happy) {
      if (e.ring) dot(-1, 0, 4, 3, e.ring);
      dot(0, 0, 2, 1, dark);
      dot(-1, 1, 1, 1, dark);
      dot(2, 1, 1, 1, dark);
    } else if (e.shut) {
      if (e.ring) dot(-1, 0, 4, 3, e.ring);
      dot(-1, 1, 4, 1, dark);
    } else {
      if (e.ring) dot(-1, 0, 4, 3, e.ring);
      dot(0, e.cross ? 1 : 0, 2, e.cross ? 2 : 3, dark);
      if (!hollow) dot(0, e.cross ? 1 : 0, 1, 1, '#ffffff');
      if (e.cross) dot(-1, 0, 4, 1, dark);
    }
  }
}

const layerCanvas = { canvas: null, ctx: null };

// ---------------------------------------------------------------- public API

function shadowFor(speciesKey, styleKey, pose) {
  const g = resolveShape(speciesKey, styleKey);
  const fade = clamp(1 - pose.lift / 70, 0.25, 1);
  return { rx: g.body[0] * 0.98 * (0.7 + 0.3 * fade), ry: g.body[0] * 0.98 * GROUND * 0.72 * (0.7 + 0.3 * fade), alpha: 0.2 * fade };
}

/**
 * Draw a bird. The canvas transform must already put the ground point at the
 * origin, scaled so that 1 unit is `scale` device pixels.
 */
export function drawBird(ctx, { species, outfit, style, pose, scale = 1 }) {
  const st = STYLES[style];
  const shadow = shadowFor(species, style, pose);
  const opacity = SPECIES[species].opacity ?? 1;

  if (st.pixel) {
    const px = st.pixel;
    ctx.fillStyle = `rgba(28,18,48,${shadow.alpha * 1.15})`;
    for (let y = -Math.ceil(shadow.ry / px); y <= Math.ceil(shadow.ry / px); y += 1) {
      const k = 1 - ((y * px) / shadow.ry) ** 2;
      if (k <= 0) continue;
      const half = Math.round((shadow.rx * Math.sqrt(k)) / px);
      ctx.fillRect(-half * px, y * px - px / 2, half * 2 * px, px);
    }
    const w = Math.ceil((BOX.left + BOX.right) / px);
    const h = Math.ceil((BOX.top + BOX.bottom) / px);
    // Paint at full size, then keep only the middle dot of every block. That
    // gives hard pixel edges instead of blurry ones.
    const big = sprite(w * px, h * px);
    big.setTransform(1, 0, 0, 1, BOX.left, BOX.top);
    pose.pixelEyes = [];
    const marks = paintBird(big, species, outfit, style, pose);
    big.setTransform(1, 0, 0, 1, 0, 0);
    const source = big.getImageData(0, 0, w * px, h * px).data;
    const image = big.createImageData(w, h);
    const { data } = image;
    const palette = paletteFor(species, outfit, pose.beak > 0.12);
    const half = px >> 1;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const from = ((y * px + half) * w * px + x * px + half) * 4;
        if (source[from + 3] < 128) continue;
        const c = snap(palette, source[from], source[from + 1], source[from + 2]);
        const to = (y * w + x) * 4;
        [data[to], data[to + 1], data[to + 2]] = c;
        data[to + 3] = 255;
      }
    }
    const small = sprite(w, h);
    small.putImageData(image, 0, 0);
    if (outfit !== 'shades') stampEyes(small, pose.pixelEyes, px, SPECIES[species].eye === 'hollow');
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha *= opacity;
    ctx.drawImage(scratch.canvas, 0, 0, w, h, -BOX.left, -BOX.top, w * px, h * px);
    ctx.restore();
    return marks;
  }

  ctx.fillStyle = `rgba(28,18,48,${shadow.alpha})`;
  ctx.beginPath();
  ctx.ellipse(0, 0, shadow.rx, shadow.ry, 0, 0, Math.PI * 2);
  ctx.fill();

  if (opacity < 1) {
    // See-through birds are painted whole first, so overlaps don't show through.
    const w = Math.ceil((BOX.left + BOX.right) * scale);
    const h = Math.ceil((BOX.top + BOX.bottom) * scale);
    if (!layerCanvas.canvas || layerCanvas.canvas.width !== w || layerCanvas.canvas.height !== h) {
      layerCanvas.canvas = new OffscreenCanvas(w, h);
      layerCanvas.ctx = layerCanvas.canvas.getContext('2d');
    }
    const layer = layerCanvas.ctx;
    layer.setTransform(1, 0, 0, 1, 0, 0);
    layer.clearRect(0, 0, w, h);
    layer.setTransform(scale, 0, 0, scale, BOX.left * scale, BOX.top * scale);
    const marks = paintBird(layer, species, outfit, style, pose);
    ctx.save();
    ctx.globalAlpha *= opacity;
    ctx.drawImage(layerCanvas.canvas, 0, 0, w, h, -BOX.left, -BOX.top, w / scale, h / scale);
    ctx.restore();
    return marks;
  }
  return paintBird(ctx, species, outfit, style, pose);
}

/** An imported picture, waddling as a cut-out. */
export function drawPicture(ctx, image, { faces = 'right', state, time }) {
  const walk = clamp((state.speed || 0) / 30, 0, 1);
  const a = state.phase * Math.PI * 2;
  const tall = 90;
  const wide = Math.min(150, (image.width / image.height) * tall);
  const high = (wide / image.width) * image.height;
  const held = state.mode === 'held' || state.mode === 'fall' ? 1 : 0;
  const asleep = state.mode === 'sleep';
  let tilt = Math.sin(a) * 0.13 * walk + clamp(state.swing || 0, -0.9, 0.9) + held * Math.sin(time * 22) * 0.1;
  let hop = Math.abs(Math.sin(a)) * 5 * walk + (state.z || 0);
  let squash = Math.sin(time * (asleep ? 1.5 : 2.4)) * (asleep ? 0.03 : 0.012);
  if (state.mode === 'happy') hop += Math.abs(Math.sin(state.t * 8.5)) * 9;
  if (state.mode === 'honk' || state.mode === 'greet') squash -= 0.09 * Math.abs(Math.sin(state.t * 9));
  if (state.mode === 'land') squash += state.t < 0.14 ? 0.22 : 0;
  if (state.mode === 'eat') tilt += 0.24 * Math.abs(Math.sin(state.t * 9));
  if (state.mode === 'annoyed') tilt += Math.sin(state.t * 38) * 0.05;
  const right = Math.cos(state.heading) >= 0;
  const flip = (faces === 'right') === right ? 1 : -1;

  const fade = clamp(1 - hop / 80, 0.3, 1);
  ctx.fillStyle = `rgba(28,18,48,${0.2 * fade})`;
  ctx.beginPath();
  ctx.ellipse(0, 0, wide * 0.36 * fade, wide * 0.13 * fade, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(0, -hop);
  ctx.rotate(tilt * (state.mode === 'eat' ? (right ? 1 : -1) : 1) + (asleep ? 0.06 : 0));
  ctx.scale(flip * (1 + squash * 0.6), 1 - squash);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, -wide / 2, -high, wide, high);
  ctx.restore();
  return { head: [0, -hop - high], bill: [right ? wide / 2 : -wide / 2, -hop - high * 0.75], side: right ? 1 : -1 };
}
