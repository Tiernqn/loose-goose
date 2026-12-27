// Renders contact sheets of the birds so the artwork can be checked by eye.
// Usage: electron tools/sheet.js <outdir> [name...]
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { SPECIES, STYLES, OUTFITS } from '../src/shared/catalog.js';

const here = import.meta.dirname;
const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith('sheet.js')) + 1);
const out = args[0] ?? 'sheets';
const only = args.slice(1);
const styles = Object.keys(STYLES);
const all = Object.keys(SPECIES);
const cross = (a, b, f) => a.flatMap((x) => b.map((y) => f(x, y)));

const sheets = {
  close: { cols: 5, zoom: 2.3, cell: [320, 300], label: false, cells: styles.flatMap((style) => ['farm', 'canada', 'mallard', 'duckling', 'mandarin'].map((species, i) => ({ species, style, state: { heading: [0.25, 0.8, 0.35, 0.9, 0.5][i], speed: 50, phase: 0.12 } }))) },
  moods: { cols: 6, zoom: 2, cell: [290, 300], label: false, cells: [['farm', 'bold'], ['mallard', 'soft'], ['farm', 'pixel']].flatMap(([species, style]) => [['annoyed', 0.3], ['chase', 0.3], ['held', 0.36], ['fall', 0.42], ['sleep', 0], ['happy', 0.2]].map(([mode, seed]) => ({ species, style, seed, state: { mode, t: 0.3, heading: 0.6, speed: mode === 'chase' ? 190 : 0, phase: 0.15, z: mode === 'held' ? 25 : 0 } }))) },
  species: { cols: 5, zoom: 1.3, cells: styles.flatMap((style) => all.map((species) => ({ species, style, label: `${species} ${style}` }))) },
  turn: { cols: 8, zoom: 1.15, cell: [165, 175], cells: cross(['farm', 'canada', 'mallard', 'mandarin'], [0, 1, 2, 3, 4, 5, 6, 7], (species, i) => ({ species, style: 'bold', state: { heading: (i * Math.PI) / 4, speed: 60, phase: i / 8 } })) },
  turn2: { cols: 8, zoom: 1.15, cell: [165, 175], cells: [...cross(['farm', 'rubber'], [0, 1, 2, 3, 4, 5, 6, 7], (species, i) => ({ species, style: 'soft', state: { heading: (i * Math.PI) / 4 } })), ...cross(['farm', 'duckling'], [0, 1, 2, 3, 4, 5, 6, 7], (species, i) => ({ species, style: 'pixel', state: { heading: (i * Math.PI) / 4 } }))] },
  outfits: { cols: 5, zoom: 1.2, cell: [180, 200], cells: [['farm', 'bold'], ['mallard', 'bold'], ['duckling', 'soft'], ['rubber', 'bold'], ['canada', 'pixel']].flatMap(([species, style]) => Object.keys(OUTFITS).slice(1).map((outfit, i) => ({ species, style, outfit, state: { heading: [0.3, 1.2, 0.6, 1.1, 0.9][i] } }))) },
  modes: { cols: 7, zoom: 1.05, cell: [185, 205], cells: ['farm', 'mallard', 'rubber'].flatMap((species) => ['walk', 'chase', 'honk', 'preen', 'eat', 'sleep', 'rest', 'held', 'fall', 'happy', 'annoyed', 'greet', 'land', 'idle'].map((mode) => ({ species, style: 'bold', label: mode, state: { mode, t: 0.35, heading: 0.45, speed: mode === 'walk' ? 60 : mode === 'chase' ? 190 : 0, phase: 0.15, z: mode === 'held' || mode === 'fall' ? 25 : 0 } }))) },
};

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 400, height: 300 });
  win.webContents.on('console-message', (e) => console.log('page:', e.message));
  await win.loadFile(path.join(here, 'sheet.html'));
  fs.mkdirSync(out, { recursive: true });
  for (const [name, spec] of Object.entries(sheets)) {
    if (only.length && !only.includes(name)) continue;
    const url = await win.webContents.executeJavaScript(`(() => { window.sheet(${JSON.stringify(spec)}); return document.getElementById('c').toDataURL(); })()`);
    fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
    console.log('wrote', name);
  }
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
