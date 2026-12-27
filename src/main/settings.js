// Saved choices. Anything read from disk or sent by a window is checked here first.

import fs from 'node:fs';
import path from 'node:path';
import { MAX_BIRDS, MAX_NAME, OUTFITS, SPECIES, STYLES, isPicture, pictureId } from '../shared/catalog.js';

export const DEFAULTS = Object.freeze({
  flock: [{ id: 'first', name: '', species: 'farm', style: 'bold', outfit: 'none' }],
  pictures: [],
  size: 1,
  sound: true,
  volume: 0.4,
  chase: true,
  footprints: true,
  welcomed: false,
});

const has = (object, key) => typeof key === 'string' && Object.hasOwn(object, key);
const number = (v, lo, hi, fallback) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const flag = (v, fallback) => (typeof v === 'boolean' ? v : fallback);
/** A name fit to show: one line, no odd invisible characters, not too long. */
const cleanName = (v) => (typeof v === 'string' ? [...v.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, MAX_NAME).join('').trim() : '');
const safeId = (v) => typeof v === 'string' && /^[a-z0-9-]{1,40}$/i.test(v);

export function sanitize(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const pictures = [];
  for (const p of Array.isArray(raw.pictures) ? raw.pictures : []) {
    if (!p || !safeId(p.id) || pictures.some((q) => q.id === p.id)) continue;
    pictures.push({ id: p.id, name: String(p.name ?? 'My bird').slice(0, 40), faces: p.faces === 'left' ? 'left' : 'right', aspect: number(p.aspect, 0.05, 20, null) });
  }
  const flock = [];
  for (const b of Array.isArray(raw.flock) ? raw.flock : []) {
    if (!b || !safeId(b.id) || flock.some((c) => c.id === b.id) || flock.length >= MAX_BIRDS) continue;
    const known = has(SPECIES, b.species) || (isPicture(b.species) && pictures.some((p) => p.id === pictureId(b.species)));
    flock.push({
      id: b.id,
      name: cleanName(b.name),
      species: known ? b.species : DEFAULTS.flock[0].species,
      style: has(STYLES, b.style) ? b.style : DEFAULTS.flock[0].style,
      outfit: has(OUTFITS, b.outfit) ? b.outfit : 'none',
    });
  }
  return {
    flock: flock.length ? flock : DEFAULTS.flock.map((b) => ({ ...b })),
    pictures,
    size: number(raw.size, 0.6, 1.8, DEFAULTS.size),
    sound: flag(raw.sound, DEFAULTS.sound),
    volume: number(raw.volume, 0, 1, DEFAULTS.volume),
    chase: flag(raw.chase, DEFAULTS.chase),
    footprints: flag(raw.footprints, DEFAULTS.footprints),
    welcomed: flag(raw.welcomed, DEFAULTS.welcomed),
  };
}

export class SettingsStore {
  constructor(dir) {
    this.file = path.join(dir, 'settings.json');
    this.value = sanitize(this.read());
    this.timer = null;
  }

  read() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        // Keep a damaged file for inspection rather than silently writing over it.
        try {
          fs.copyFileSync(this.file, `${this.file}.damaged`);
        } catch { /* nothing more to do */ }
      }
      return null;
    }
  }

  update(patch) {
    this.value = sanitize({ ...this.value, ...patch });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), 300);
    return this.value;
  }

  save() {
    clearTimeout(this.timer);
    this.timer = null;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(this.value, null, 2));
    fs.renameSync(temp, this.file);
  }
}
