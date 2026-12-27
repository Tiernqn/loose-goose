import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULTS, SettingsStore, sanitize } from '../src/main/settings.js';

test('nonsense settings fall back to something usable', () => {
  for (const bad of [null, 5, 'x', [], { flock: 'no' }, { flock: [null, {}, { id: '../../x' }] }]) {
    assert.deepEqual(sanitize(bad), { ...DEFAULTS, flock: [...DEFAULTS.flock] });
  }
  const s = sanitize({ size: 99, volume: -4, sound: 'yes', flock: [{ id: 'a', species: '__proto__', style: 'constructor', outfit: 'scarf' }] });
  assert.deepEqual([s.size, s.volume, s.sound], [1.8, 0, true]);
  assert.deepEqual(s.flock, [{ id: 'a', name: '', species: 'farm', style: 'bold', outfit: 'scarf' }]);
});

test('the flock is capped at five, without duplicates', () => {
  const flock = ['a', 'a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, species: 'ghost', style: 'soft', outfit: 'none' }));
  assert.deepEqual(sanitize({ flock }).flock.map((b) => b.id), ['a', 'b', 'c', 'd', 'e']);
});

test('a bird using a deleted picture becomes a goose', () => {
  const flock = [{ id: 'a', species: 'picture:p1', style: 'bold', outfit: 'none' }];
  assert.equal(sanitize({ flock, pictures: [{ id: 'p1', name: 'Me' }] }).flock[0].species, 'picture:p1');
  assert.equal(sanitize({ pictures: [{ id: 'p1', aspect: 1.5 }, { id: 'p2' }] }).pictures.map((p) => p.aspect).join(), '1.5,');
  assert.equal(sanitize({ flock }).flock[0].species, 'farm');
});

test('settings survive a restart, and a damaged file is kept aside', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'goose-'));
  const store = new SettingsStore(dir);
  store.update({ size: 1.4, sound: false });
  store.save();
  assert.deepEqual(new SettingsStore(dir).value, store.value);
  fs.writeFileSync(store.file, '{ broken');
  assert.equal(new SettingsStore(dir).value.size, 1);
  assert.equal(fs.readFileSync(`${store.file}.damaged`, 'utf8'), '{ broken');
  fs.rmSync(dir, { recursive: true });
});

test('names are tidied and kept short, and emoji are not cut in half', () => {
  const name = (value) => sanitize({ flock: [{ id: 'a', name: value }] }).flock[0].name;
  assert.equal(name('  Sir   Honks\n a\u0007lot '), 'Sir Honks a lot');
  assert.equal(name('Zoë 🦆'), 'Zoë 🦆');
  assert.equal(name('🦆'.repeat(30)), '🦆'.repeat(20));
  assert.equal(name('<b>Bob</b>'), '<b>Bob</b>'); // shown as plain text, never as markup
  for (const bad of [undefined, null, 7, {}, '   ']) assert.equal(name(bad), '');
});
