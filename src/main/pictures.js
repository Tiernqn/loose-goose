// Pictures people add as their own birds: trimmed, shrunk and copied into the
// app's own folder, so the original can be moved or deleted.

import { nativeImage } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAX_SIDE = 420;

/** The part of an image that isn't transparent, so its feet touch the ground. */
export function solidArea(pixels, width, height) {
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] < 24) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

export class PictureShelf {
  constructor(dir) {
    this.dir = path.join(dir, 'pictures');
  }

  file(id) {
    return path.join(this.dir, `${id}.png`);
  }

  /** Returns { id, name, faces }, or throws with a message fit to show someone. */
  add(source) {
    let image = nativeImage.createFromPath(source);
    if (image.isEmpty()) throw new Error("That file couldn't be opened as a picture. Try a PNG or JPG.");
    const { width, height } = image.getSize();
    if (Math.max(width, height) > MAX_SIDE) {
      image = image.resize(width > height ? { width: MAX_SIDE, quality: 'best' } : { height: MAX_SIDE, quality: 'best' });
    }
    const size = image.getSize();
    const area = solidArea(image.toBitmap(), size.width, size.height);
    if (!area) throw new Error('That picture is completely see-through, so there would be nothing to show.');
    const id = randomUUID();
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file(id), image.crop(area).toPNG());
    return { id, name: path.parse(source).name.slice(0, 40), faces: 'right', aspect: area.width / area.height };
  }

  /** Width divided by height, for pictures saved before that was recorded. */
  aspect(id) {
    const { width, height } = nativeImage.createFromPath(this.file(id)).getSize();
    return width && height ? width / height : 1;
  }

  remove(id) {
    fs.rmSync(this.file(id), { force: true });
  }

  dataUrl(id) {
    try {
      return `data:image/png;base64,${fs.readFileSync(this.file(id)).toString('base64')}`;
    } catch {
      return null;
    }
  }
}
