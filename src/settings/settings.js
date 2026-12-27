import { MAX_BIRDS, OUTFITS, PICTURE_PREFIX, SPECIES, STYLES, isPicture, pictureId, traits } from '../shared/catalog.js';
import { BOX } from '../render/draw.js';
import { Actor, loadPictures } from '../render/actor.js';
import { play } from '../render/sounds.js';

const { goose } = window;
const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const ratio = () => window.devicePixelRatio || 1;

let data = await goose.load();
let chosen = data.settings.flock[0].id;
await loadPictures(data.pictures);

const flock = () => data.settings.flock;
const bird = () => flock().find((b) => b.id === chosen) ?? flock()[0];
const nameOf = (species) => (isPicture(species) ? data.pictures.find((p) => p.id === pictureId(species))?.name ?? 'Picture' : SPECIES[species].name);

async function save(patch) {
  data = await goose.update(patch);
  await loadPictures(data.pictures);
  render();
}
const editBird = (patch, id = bird().id) => save({ flock: flock().map((b) => (b.id === id ? { ...b, ...patch } : b)) });

// ------------------------------------------------------------ small portraits

const STILL = { mode: 'idle', t: 1, speed: 0, phase: 0.12, heading: 0.42, z: 0, look: [0.12, 0], swing: 0, seed: 3 };
const moving = new Set();

/** A bird in a box, which walks on the spot while you point at it. */
function portrait(host, look, { size, x = 0.5, y = 0.8 }) {
  const canvas = document.createElement('canvas');
  host.prepend(canvas);
  const p = { host, actor: new Actor(canvas, 3), look: null, size, state: { ...STILL } };
  p.show = (next) => {
    const key = JSON.stringify(next) + ratio();
    if (p.key === key) return;
    p.key = key;
    p.actor.configure(next, { size: p.size(next), ratio: ratio(), pictures: data.pictures });
    p.actor.animator.s = null;
    const k = p.actor.css;
    canvas.style.left = `calc(${x * 100}% - ${BOX.left * k}px)`;
    canvas.style.top = `calc(${y * 100}% - ${BOX.top * k}px)`;
    p.still();
  };
  p.still = () => {
    p.state = { ...STILL };
    for (let i = 0; i < 20; i += 1) {
      p.actor.dirty = true;
      p.actor.update(p.state, 0.08);
    }
  };
  host.addEventListener('pointerenter', () => !calm.matches && moving.add(p));
  host.addEventListener('pointerleave', () => {
    moving.delete(p);
    p.still();
  });
  p.show(look);
  return p;
}

const fit = (tall) => (look) => tall / Math.max(70, traits(look.species).height + (look.outfit === 'tophat' || look.outfit === 'party' ? 16 : 0));

function tile(group, value, label, look, place) {
  const el = document.createElement('label');
  el.className = 'tile';
  el.innerHTML = '<input type="radio"><span></span>';
  const input = el.querySelector('input');
  Object.assign(input, { name: group, value });
  el.querySelector('span').textContent = label;
  return { el, input, portrait: look && portrait(el, look, place) };
}

// ------------------------------------------------------------------- choices

const tiles = { species: new Map(), style: new Map(), outfit: new Map() };

for (const group of ['Geese', 'Ducks', 'Silly birds']) {
  const title = Object.assign(document.createElement('p'), { className: 'kind', textContent: group });
  const row = Object.assign(document.createElement('div'), { className: 'tiles' });
  for (const [key, s] of Object.entries(SPECIES)) {
    if (s.group !== group) continue;
    const t = tile('species', key, s.name, { species: key, style: bird().style, outfit: 'none' }, { size: fit(76), y: 0.7, x: 0.47 });
    t.input.addEventListener('change', () => {
      editBird({ species: key });
      speak(key);
    });
    tiles.species.set(key, t);
    row.append(t.el);
  }
  $('species').append(title, row);
}
const own = Object.assign(document.createElement('div'), { className: 'tiles' });
$('species').append(Object.assign(document.createElement('p'), { className: 'kind', textContent: 'Your pictures' }), own);

for (const [key, s] of Object.entries(STYLES)) {
  const t = tile('style', key, s.name, { species: 'farm', style: key, outfit: 'none' }, { size: fit(76), y: 0.7, x: 0.48 });
  t.input.addEventListener('change', () => editBird({ style: key }));
  tiles.style.set(key, t);
  $('style').querySelector('.tiles').append(t.el);
}
for (const [key, o] of Object.entries(OUTFITS)) {
  const t = tile('outfit', key, o.name, { species: 'farm', style: 'bold', outfit: key }, { size: fit(80), y: 0.72, x: 0.47 });
  t.input.addEventListener('change', () => editBird({ outfit: key }));
  tiles.outfit.set(key, t);
  $('outfit').querySelector('.tiles').append(t.el);
}

let pictureKey = '';
function renderPictures() {
  const key = data.pictures.map((p) => p.id).join();
  if (key === pictureKey && own.childElementCount) return;
  pictureKey = key;
  for (const k of [...tiles.species.keys()]) if (isPicture(k)) tiles.species.delete(k);
  own.replaceChildren();
  for (const p of data.pictures) {
    const species = PICTURE_PREFIX + p.id;
    const t = tile('species', species, p.name);
    t.el.prepend(Object.assign(new Image(), { src: p.url ?? '', alt: '' }));
    t.input.addEventListener('change', () => editBird({ species }));
    tiles.species.set(species, t);
    own.append(t.el);
  }
  const add = document.createElement('button');
  add.className = 'tile add';
  add.innerHTML = '<b aria-hidden="true">+</b><span>Add a picture</span>';
  add.addEventListener('click', async () => {
    const result = await goose.addPicture();
    if (result.error) toast(result.error);
    if (!result.ok) return;
    data = result;
    await loadPictures(data.pictures);
    await editBird({ species: PICTURE_PREFIX + result.id });
  });
  own.append(add);
}

// --------------------------------------------------------------------- flock

const slots = new Map();

function renderFlock() {
  const ids = flock().map((b) => b.id);
  for (const [id, s] of slots) {
    if (ids.includes(id)) continue;
    moving.delete(s.portrait);
    s.el.remove();
    slots.delete(id);
  }
  document.querySelector('.slot.add')?.remove();
  for (const b of flock()) {
    let s = slots.get(b.id);
    if (!s) {
      const el = document.createElement('label');
      el.className = 'slot';
      el.innerHTML = '<input type="radio" name="slot">';
      s = { el, input: el.firstChild, portrait: portrait(el, b, { size: fit(47), y: 0.84, x: 0.47 }) };
      s.input.addEventListener('change', async () => {
        await saveName();
        chosen = b.id;
        render();
      });
      slots.set(b.id, s);
    }
    s.input.setAttribute('aria-label', b.name ? `${b.name}, ${nameOf(b.species)}` : nameOf(b.species));
    s.el.title = b.name || nameOf(b.species);
    s.input.checked = b.id === chosen;
    s.portrait.show(b);
    $('slots').append(s.el);
  }
  if (flock().length < MAX_BIRDS) {
    const add = document.createElement('button');
    add.className = 'slot add';
    add.textContent = '+';
    add.setAttribute('aria-label', 'Add a bird');
    add.title = 'Add a bird';
    add.addEventListener('click', addBird);
    $('slots').append(add);
  }
  $('remove').disabled = flock().length === 1;
  const [only] = flock();
  $('plaque').textContent = flock().length > 1 ? `${flock().length} birds loose` : `${only.name || '1 bird'} ${only.name ? 'is ' : ''}loose`;
  $('star').setAttribute('aria-label', `Hear ${bird().name || 'this bird'}`);
}

async function addBird() {
  await saveName();
  // Suggest one you don't have yet.
  const taken = new Set(flock().map((b) => b.species));
  const fresh = Object.keys(SPECIES).filter((s) => !taken.has(s));
  const species = fresh[Math.floor(Math.random() * fresh.length)] ?? 'farm';
  const id = crypto.randomUUID();
  const { style } = bird();
  chosen = id;
  save({ flock: [...flock(), { id, name: '', species, style, outfit: 'none' }] });
}

$('remove').addEventListener('click', () => {
  const at = flock().findIndex((b) => b.id === chosen);
  const rest = flock().filter((b) => b.id !== chosen);
  chosen = rest[Math.max(0, at - 1)].id;
  save({ flock: rest });
});
$('match').addEventListener('click', () => save({ flock: flock().map((b) => ({ ...b, style: bird().style })) }));
$('bread').addEventListener('click', async () => {
  if (!(await goose.throwBread())) toast('There’s no room for bread while every screen is fullscreen.');
});

// ------------------------------------------------------------------- pictures

for (const input of document.querySelectorAll('[name=faces]')) {
  input.addEventListener('change', () => save({ pictures: data.settings.pictures.map((p) => (p.id === pictureId(bird().species) ? { ...p, faces: input.value } : p)) }));
}
const deleter = $('delete-picture');
let sure = null;
const calmDown = () => {
  clearTimeout(sure);
  sure = null;
  deleter.textContent = 'Delete this picture';
};
deleter.addEventListener('click', async () => {
  if (!sure) {
    deleter.textContent = 'Click again to delete';
    sure = setTimeout(calmDown, 3500);
    return;
  }
  calmDown();
  data = await goose.removePicture(pictureId(bird().species));
  render();
  toast('Picture deleted. Your original file hasn’t been touched.');
});

// ---------------------------------------------------------------------- name

const nameBox = $('name');
let typing = null; // { id, timer } while a name is waiting to be saved
function saveName() {
  if (!typing) return null;
  const { id, timer } = typing;
  clearTimeout(timer);
  typing = null;
  return flock().some((b) => b.id === id) ? editBird({ name: nameBox.value }, id) : null;
}
nameBox.addEventListener('input', () => {
  clearTimeout(typing?.timer);
  typing = { id: bird().id, timer: setTimeout(saveName, 250) };
});
nameBox.addEventListener('blur', async () => {
  await saveName();
  render(); // show it as it was saved
});
nameBox.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') nameBox.blur();
});

// -------------------------------------------------------------------- habits

const fill = (input) => input.style.setProperty('--fill', `${((input.value - input.min) / (input.max - input.min)) * 100}%`);
for (const id of ['size', 'volume']) {
  $(id).addEventListener('input', () => {
    fill($(id));
    clearTimeout($(id).wait);
    $(id).wait = setTimeout(() => save({ [id]: Number($(id).value) }), 60);
  });
}
$('volume').addEventListener('change', () => speak(bird().species, Number($('volume').value)));
for (const id of ['sound', 'chase', 'footprints']) $(id).addEventListener('change', () => save({ [id]: $(id).checked }));
$('login').addEventListener('change', async () => {
  data = await goose.openAtLogin($('login').checked);
  render();
});

function speak(species, volume = data.settings.volume) {
  if (data.settings.sound) play(traits(species).voice, { level: volume });
}

// ---------------------------------------------------------------- the star

const star = { canvas: document.createElement('canvas'), state: { ...STILL, mode: 'walk', t: 0, heading: 0.12, seed: 8 }, walked: 0 };
$('star').append(star.canvas);
star.actor = new Actor(star.canvas, 8);
$('star').addEventListener('click', () => {
  const t = traits(bird().species);
  star.state = { ...star.state, mode: 'honk', t: 0, emote: { kind: 'word', text: t.word, age: 0 } };
  speak(bird().species);
});

function renderStar() {
  const size = Math.min(2, 172 / Math.max(80, traits(bird().species).height));
  const key = JSON.stringify([bird(), ratio(), data.pictures.map((p) => p.faces)]);
  if (key === star.key) return;
  star.key = key;
  star.actor.configure(bird(), { size, ratio: ratio(), pictures: data.pictures });
  star.size = star.actor.css;
  star.canvas.style.left = `${-BOX.left * star.size}px`;
  star.canvas.style.top = `${-BOX.top * star.size}px`;
}

const scene = document.querySelector('.scenery');
function animateStar(dt) {
  const s = star.state;
  s.t += dt;
  if (s.emote) {
    s.emote.age += dt;
    if (s.emote.age > 1) s.emote = null;
  }
  if (s.mode === 'honk' && s.t > 0.95) Object.assign(s, { mode: 'walk', t: 0 });
  // Stop for a look round every so often.
  if (s.mode === 'walk' && s.t > 6) Object.assign(s, { mode: 'idle', t: 0, look: null });
  if (s.mode === 'idle' && s.t > 2.2 && !calm.matches) Object.assign(s, { mode: 'walk', t: 0, look: [0.1, 0] });
  if (calm.matches && s.mode === 'walk') s.mode = 'idle';
  const goal = s.mode === 'walk' ? 52 : 0;
  s.speed += (goal - s.speed) * Math.min(1, dt * 7);
  s.phase += (s.speed * dt) / traits(bird().species).stride;
  star.walked += s.speed * dt * star.size;
  if (s.speed > 0.5) scene.style.setProperty('--walk', `${-(star.walked % 176).toFixed(1)}px`);
  star.actor.update(s, dt);
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  animateStar(dt);
  for (const p of moving) {
    p.state = { ...p.state, mode: 'walk', speed: 55, phase: p.state.phase + (55 * dt) / traits(p.actor.bird.species).stride };
    p.actor.update(p.state, dt);
  }
}

// -------------------------------------------------------------------- render

let hush = null;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('up');
  clearTimeout(hush);
  hush = setTimeout(() => $('toast').classList.remove('up'), 4500);
}

function render() {
  if (!flock().some((b) => b.id === chosen)) chosen = flock()[0].id;
  const b = bird();
  const picture = isPicture(b.species) ? data.pictures.find((p) => p.id === pictureId(b.species)) : null;
  renderFlock();
  // Leave the box alone while you're typing in it.
  if (nameBox.dataset.bird !== b.id || document.activeElement !== nameBox) {
    nameBox.dataset.bird = b.id;
    nameBox.value = b.name;
  }
  renderPictures();
  for (const [key, t] of tiles.species) {
    t.input.checked = key === b.species;
    t.portrait?.show({ species: key, style: b.style, outfit: 'none' });
  }
  $('looks').hidden = Boolean(picture);
  $('picture').hidden = !picture;
  if (picture) {
    for (const input of document.querySelectorAll('[name=faces]')) input.checked = input.value === picture.faces;
  } else {
    for (const [key, t] of tiles.style) {
      t.input.checked = key === b.style;
      t.portrait.show({ species: b.species, style: key, outfit: b.outfit });
    }
    for (const [key, t] of tiles.outfit) {
      t.input.checked = key === b.outfit;
      t.portrait.show({ species: b.species, style: b.style, outfit: key });
    }
    $('match').hidden = flock().every((o) => o.style === b.style || isPicture(o.species));
  }
  const s = data.settings;
  $('size').value = s.size;
  $('volume').value = s.volume;
  fill($('size'));
  fill($('volume'));
  $('sound').checked = s.sound;
  $('volume-row').hidden = !s.sound;
  $('chase').checked = s.chase;
  $('footprints').checked = s.footprints;
  $('login-row').hidden = !data.canOpenAtLogin;
  $('login').checked = data.openAtLogin;
  $('where').textContent = data.mac
    ? 'You’ll find Loose Goose in the menu bar at the top of your screen.'
    : 'You’ll find Loose Goose by the clock on your taskbar, or behind the little arrow there.';
  renderStar();
}

goose.onChange((next) => {
  data = next;
  render();
});
render();
requestAnimationFrame(frame);
