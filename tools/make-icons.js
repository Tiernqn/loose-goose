// Draws the app and tray icons with the same code that draws the birds.
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const png = (url) => Buffer.from(url.split(',')[1], 'base64');

/** An .ico is a short directory followed by the PNGs themselves. */
function ico(images) {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + i * 16;
    head.writeUInt8(size >= 256 ? 0 : size, at);
    head.writeUInt8(size >= 256 ? 0 : size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.data)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadFile(path.join(import.meta.dirname, 'icons.html'));
  const draw = async (name, size) => png(await win.webContents.executeJavaScript(`window.${name}(${size})`));
  const set = async (name, sizes) => ico(await Promise.all(sizes.map(async (size) => ({ size, data: await draw(name, size) }))));
  const write = (file, data) => fs.writeFileSync(path.join(root, file), data);
  write('build/icon.png', await draw('sign', 1024));
  write('src/assets/icon.png', await draw('sign', 256));
  write('build/icon.ico', await set('sign', [16, 24, 32, 48, 64, 128, 256]));
  write('src/assets/tray.ico', await set('head', [16, 20, 24, 32, 40, 48]));
  write('src/assets/trayTemplate.png', await draw('template', 18));
  write('src/assets/trayTemplate@2x.png', await draw('template', 36));
  if (process.argv[2] && process.argv.includes('--preview')) {
    write('build/preview-head.png', await draw('head', 256));
    write('build/preview-template.png', await draw('template', 256));
  }
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
