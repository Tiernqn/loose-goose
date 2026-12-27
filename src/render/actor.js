// One bird on one canvas: works out its pose, decides whether it needs
// repainting yet, and paints it. Shared by the desktop and the settings window.

import { SPECIES, STYLES, isPicture, pictureId } from '../shared/catalog.js';
import { Animator } from './animator.js';
import { BOX, drawBird, drawPicture } from './draw.js';
import { drawEmote } from './emotes.js';

const TAU = Math.PI * 2;
const images = new Map();

/** Pictures arrive as { id, faces, url }. */
export function loadPictures(pictures) {
  return Promise.all(pictures.map((p) => {
    if (images.has(p.id) || !p.url) return null;
    const image = new Image();
    image.src = p.url;
    images.set(p.id, image);
    return image.decode().catch(() => {});
  }));
}

export class Actor {
  constructor(canvas, seed) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.animator = new Animator(seed);
    this.since = 0;
    this.dirty = true;
  }

  configure(bird, { size, ratio, pictures = [] }) {
    const gone = isPicture(bird.species) && !pictures.some((p) => p.id === pictureId(bird.species));
    if (gone) bird = { ...bird, species: 'farm', outfit: 'none' }; // its picture was just deleted
    const pixel = !isPicture(bird.species) && STYLES[bird.style].pixel;
    this.bird = bird;
    this.picture = isPicture(bird.species) ? pictures.find((p) => p.id === pictureId(bird.species)) : null;
    // Pixel art only looks right when each dot is a whole number of screen dots.
    this.scale = pixel ? Math.max(1, Math.round(pixel * size * ratio)) / pixel : size * ratio;
    this.css = this.scale / ratio;
    const w = Math.ceil((BOX.left + BOX.right) * this.scale);
    const h = Math.ceil((BOX.top + BOX.bottom) * this.scale);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.canvas.style.width = `${w / ratio}px`;
      this.canvas.style.height = `${h / ratio}px`;
    }
    this.dirty = true;
  }

  /** How long a drawing can stay up before it needs refreshing, in seconds. */
  interval(state) {
    if (!this.picture && STYLES[this.bird.style].fps) return 1 / STYLES[this.bird.style].fps;
    if (state.mode === 'sleep') return 1 / 15;
    if (['idle', 'rest'].includes(state.mode) && !state.emote) return 1 / 30;
    return 0;
  }

  /** Returns true if it repainted. */
  update(state, dt) {
    this.since += dt;
    if (!this.dirty && this.since < this.interval(state) - 0.002) return false;
    const step = Math.min(this.since, 0.1);
    this.since = 0;
    this.dirty = false;
    const { ctx, bird, scale } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(scale, 0, 0, scale, BOX.left * scale, BOX.top * scale);

    let marks;
    let style = bird.style;
    if (this.picture) {
      const image = images.get(this.picture.id);
      this.animator.time += step;
      style = 'bold';
      if (!image?.complete || !image.naturalWidth) {
        this.dirty = true;
        return true;
      }
      marks = drawPicture(ctx, image, { faces: this.picture.faces, state, time: this.animator.time });
    } else {
      const { facings } = STYLES[style];
      const heading = facings ? Math.round((state.heading / TAU) * facings) * (TAU / facings) : state.heading;
      const pose = this.animator.update(bird.species, style, { ...state, heading }, step);
      if (facings) pose.heading = heading;
      marks = drawBird(ctx, { species: bird.species, outfit: bird.outfit, style, pose, scale });
      if (SPECIES[bird.species].sparkle) this.sparkle(ctx, style, marks);
    }
    const emote = state.emote ?? (state.mode === 'sleep' && state.t > 1.5 ? { kind: 'sleep', age: state.t } : null);
    if (emote) drawEmote(ctx, emote, marks, style, this.animator.time);
    return true;
  }

  sparkle(ctx, style, marks) {
    const now = this.animator.time;
    for (let i = 0; i < 3; i += 1) {
      const beat = now * 0.7 + i / 3;
      const p = beat - Math.floor(beat);
      const n = Math.floor(beat) * 13.7 + i * 5.1;
      const x = Math.sin(n) * 34;
      const y = -34 + Math.sin(n * 2.3) * 24 + (marks.head[1] + 80) * 0.3;
      const r = Math.sin(p * Math.PI) * 5.5;
      if (r < 0.6) continue;
      ctx.fillStyle = '#fffbe0';
      if (style === 'pixel') {
        const q = Math.round(x / 3) * 3;
        const z = Math.round(y / 3) * 3;
        ctx.fillRect(q, z - 3, 3, 9);
        ctx.fillRect(q - 3, z, 9, 3);
        continue;
      }
      ctx.beginPath();
      for (let k = 0; k < 8; k += 1) {
        const a = (k / 8) * TAU;
        const d = k % 2 ? r * 0.28 : r;
        ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
}
