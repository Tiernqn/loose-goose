// One of these runs per screen, in a see-through window. It is told where the
// birds are and draws the ones on its screen.

import { isPicture, pictureId, traits } from '../shared/catalog.js';
import { BOX } from '../render/draw.js';
import { Actor, loadPictures } from '../render/actor.js';
import { play } from '../render/sounds.js';

const { goose } = window;
const birdsEl = document.getElementById('birds');
const groundEl = document.getElementById('ground');
const TAU = Math.PI * 2;
const PRINT_LIFE = 7;
const MAX_PRINTS = 90;

let config = { flock: [], pictures: [], size: 1, origin: { x: 0, y: 0 }, floor: Infinity };
const actors = new Map(); // id -> { actor, el, from, to }
let frame = null;
let running = false;
let lastPaint = 0;
let pointedAt = null; // the bird under the mouse

goose.on('config', (next) => {
  config = next;
  loadPictures(config.pictures);
  for (const [id, a] of actors) {
    const bird = config.flock.find((b) => b.id === id);
    if (bird) a.actor.configure(bird, options());
  }
  drawCrumbs(next.crumbs ?? []);
});

const options = () => ({ size: config.size, ratio: window.devicePixelRatio || 1, pictures: config.pictures });

goose.on('frame', (next) => {
  const now = performance.now();
  const gap = frame ? now - frame.at : 16;
  frame = { at: now, gap: Math.min(60, Math.max(8, gap)) };
  const present = new Set();
  for (const s of next.birds) {
    let a = actors.get(s.id);
    if (!a) {
      const bird = config.flock.find((b) => b.id === s.id);
      if (!bird) continue;
      const el = document.createElement('canvas');
      birdsEl.append(el);
      a = { el, actor: new Actor(el, s.seed), from: s, to: s };
      a.actor.configure(bird, options());
      actors.set(s.id, a);
    }
    a.from = a.shown ?? a.to;
    a.to = s;
    present.add(s.id);
  }
  for (const [id, a] of actors) {
    if (present.has(id)) continue;
    a.el.remove();
    actors.delete(id);
  }
  pointedAt = next.hover;
  document.body.classList.toggle('hover', Boolean(next.hover));
  if (!actors.size) nameTag();
  document.body.classList.toggle('holding', next.holding);
  if (actors.size && !running) {
    running = true;
    lastPaint = now;
    requestAnimationFrame(paint);
  }
});

/** A little sign with the bird's name, shown while you point at it. */
const tagEl = document.getElementById('tag');
function nameTag() {
  const a = actors.get(pointedAt);
  const bird = a && config.flock.find((b) => b.id === pointedAt);
  tagEl.classList.toggle('on', Boolean(bird?.name));
  if (!bird?.name) return;
  if (tagEl.textContent !== bird.name) tagEl.textContent = bird.name;
  const picture = isPicture(bird.species) && config.pictures.find((p) => p.id === pictureId(bird.species));
  const { tall } = traits(bird.species, picture?.aspect ?? 1);
  const w = tagEl.offsetWidth;
  const feet = a.shown.y - config.origin.y;
  const x = Math.min(window.innerWidth - w - 8, Math.max(8, a.shown.x - config.origin.x - w / 2));
  // Below its feet, unless that would be off the screen or behind the taskbar or Dock.
  const below = feet + 16 * config.size + 4;
  const y = below + tagEl.offsetHeight + 8 > config.floor ? feet - (tall + 14) * config.size - 34 : below;
  tagEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

function between(a, b, t) {
  let turn = (b.heading - a.heading) % TAU;
  if (turn > Math.PI) turn -= TAU;
  if (turn < -Math.PI) turn += TAU;
  const mix = (k) => a[k] + (b[k] - a[k]) * t;
  return { ...b, x: mix('x'), y: mix('y'), z: mix('z'), phase: mix('phase'), swing: mix('swing'), heading: a.heading + turn * t };
}

function paint(now) {
  if (!actors.size) {
    running = false;
    return;
  }
  requestAnimationFrame(paint);
  const dt = Math.min(0.1, (now - lastPaint) / 1000);
  lastPaint = now;
  const t = Math.min(1, Math.max(0, (performance.now() - frame.at) / frame.gap));
  for (const a of actors.values()) {
    const s = between(a.from, a.to, t);
    a.shown = s;
    a.actor.update(s, dt);
    const k = a.actor.css;
    const ratio = window.devicePixelRatio || 1;
    const x = Math.round((s.x - config.origin.x - BOX.left * k) * ratio) / ratio;
    const y = Math.round((s.y - config.origin.y - BOX.top * k) * ratio) / ratio;
    const place = `translate(${x}px, ${y}px)`;
    if (a.place !== place) {
      a.place = place;
      a.el.style.transform = place;
    }
    const z = String(Math.round(s.mode === 'held' ? 30000 : s.y + 5000));
    if (a.z !== z) {
      a.z = z;
      a.el.style.zIndex = z;
    }
  }
  nameTag();
}

// ----------------------------------------------------------- on the ground

const prints = [];
let fading = null;
const svg = (w, h, body) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block">${body}</svg>`;
const FOOT = svg(18, 16, '<path d="M2 8 6 6 15 1.5 13 5.5 17.5 8 13 10.5 15 14.5 6 10Z" fill="#8a6a4c" stroke="#8a6a4c" stroke-width="1.6" stroke-linejoin="round"/>');

function addPrint({ x, y, heading, size }) {
  const el = document.createElement('div');
  el.className = 'print';
  el.innerHTML = FOOT;
  el.style.transform = `translate(${x - config.origin.x}px, ${y - config.origin.y}px) scaleY(.62) rotate(${heading}rad) scale(${size * 0.8}) translate(-50%, -50%)`;
  el.style.transformOrigin = '0 0';
  el.style.opacity = '.5';
  groundEl.append(el);
  prints.push({ el, born: performance.now() });
  while (prints.length > MAX_PRINTS) prints.shift().el.remove();
  fading ??= setInterval(fade, 200);
}

function fade() {
  const now = performance.now();
  for (const p of prints) {
    const age = (now - p.born) / 1000 / PRINT_LIFE;
    p.el.style.opacity = String(Math.max(0, 0.5 * (1 - age * age)));
  }
  while (prints.length && now - prints[0].born > PRINT_LIFE * 1000) prints.shift().el.remove();
  if (!prints.length) {
    clearInterval(fading);
    fading = null;
  }
}

const BREAD = [
  svg(24, 22, '<path d="M4 10C1 6 5 2 9 3c3-2 8-2 10 0 4 0 4 5 2 7l0 7c0 3-2 3-4 3H8c-3 0-4-1-4-3Z" fill="#fbe3b0" stroke="#7a4a21" stroke-width="2.4" stroke-linejoin="round"/><path d="M8 9h2M13 13h2M9 15h1M15 8h1" stroke="#dcae6a" stroke-width="2" stroke-linecap="round"/>'),
  svg(20, 18, '<path d="M4 6 11 3l6 5-2 7-8 1-4-5Z" fill="#f4cf8e" stroke="#7a4a21" stroke-width="2.4" stroke-linejoin="round"/><path d="M8 8h1M12 11h1" stroke="#d29a52" stroke-width="2" stroke-linecap="round"/>'),
  svg(16, 14, '<path d="M3 7c0-3 4-5 7-3 4 1 4 6 1 7-4 2-8 0-8-4Z" fill="#fbe3b0" stroke="#7a4a21" stroke-width="2.2"/>'),
];
const crumbs = new Map();

function drawCrumbs(list) {
  const ids = new Set(list.map((c) => c.id));
  for (const [id, el] of crumbs) {
    if (ids.has(id)) continue;
    el.remove();
    crumbs.delete(id);
  }
  list.forEach((c, i) => {
    if (crumbs.has(c.id)) return;
    const el = document.createElement('div');
    el.className = 'crumb';
    el.innerHTML = `<i>${BREAD[c.kind % BREAD.length]}</i>`;
    const drop = el.firstChild;
    drop.style.animationDelay = `${i * 0.05}s, ${0.5 + i * 0.05}s`;
    el.style.transform = `translate(${c.x - config.origin.x}px, ${c.y - config.origin.y}px) translate(-50%, -70%) scale(${config.size}) rotate(${(c.spin % 50) - 25}deg)`;
    groundEl.append(el);
    crumbs.set(c.id, el);
  });
}
goose.on('crumbs', drawCrumbs);

goose.on('happening', (e) => {
  if (e.type === 'print') {
    addPrint(e);
  } else if (e.type === 'sound') {
    play(e.sound, { level: e.level, pan: e.pan });
  } else if (e.type === 'land') {
    for (const dx of [-26, 26]) {
      const el = document.createElement('div');
      el.className = 'puff';
      el.style.transform = `translate(${e.x - config.origin.x + dx * 0.6 * e.size}px, ${e.y - config.origin.y}px)`;
      el.innerHTML = `<i style="--dx:${dx * e.size}px"></i>`;
      groundEl.append(el);
      setTimeout(() => el.remove(), 550);
    }
  }
});

// ---------------------------------------------------------------- the mouse
// The window only receives the mouse while the cursor is on a bird.

let pressed = false;
window.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  pressed = true;
  document.body.setPointerCapture(e.pointerId);
  goose.send('press', { x: config.origin.x + e.clientX, y: config.origin.y + e.clientY });
});
const letGo = () => {
  if (!pressed) return;
  pressed = false;
  goose.send('release');
};
window.addEventListener('pointerup', letGo);
window.addEventListener('pointercancel', letGo);
window.addEventListener('blur', letGo);
window.addEventListener('pointermove', (e) => {
  if (pressed && !(e.buttons & 1)) letGo();
});
window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  goose.send('menu');
});

// On a Mac this goes "hidden" when a fullscreen app takes over the screen.
document.addEventListener('visibilitychange', () => goose.send('visible', document.visibilityState === 'visible'));
goose.send('ready');
