// Runs the real app with throwaway settings, pokes it, and reports what happened.
// Usage: electron tools/smoke.js <outdir> <scenario>
import { app, screen } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith('smoke.js')) + 1);
const out = path.resolve(args[0]);
const scenario = args[1];
fs.mkdirSync(out, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(out, 'profile-')));
const { LooseGoose } = await import('../src/main/app.js');
const { scenarios } = await import('./scenarios.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
process.on('uncaughtException', (e) => problems.push(e.stack));
process.on('unhandledRejection', (e) => problems.push(String(e?.stack ?? e)));
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (e) => { if (['warning', 'error'].includes(e.level) && !/Security Warning/.test(e.message)) problems.push(`${e.level}: ${e.message}`); });
  wc.on('preload-error', (_x, p, e) => problems.push(`preload ${e}`));
});
app.whenReady().then(async () => {
  const goose = new LooseGoose();
  try {
    await scenarios[scenario]({ goose, app, screen, wait, out, shoot: async (win, name, rect) => fs.writeFileSync(path.join(out, `${name}.png`), (await win.webContents.capturePage(rect)).toPNG()) });
  } catch (e) {
    problems.push(e.stack);
  }
  console.log(problems.length ? `PROBLEMS\n${[...new Set(problems)].join('\n')}` : 'no errors');
  goose.stop();
  app.exit(problems.length ? 1 : 0);
});
