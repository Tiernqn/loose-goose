// Little reactions above a bird's head: words, hearts, z's.

import { BOX } from './draw.js';
import { clamp } from './rig.js';

// A 3 by 5 dot alphabet, just the letters birds need.
const DOTS = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', E: '111100110100111', H: '101101111101101',
  I: '111010010010111', K: '101101110101101', N: '111101101101101', O: '111101101101111', P: '111101111100100',
  Q: '111101101111001', S: '011100010001110', U: '101101101101111', Z: '111001010100111', '!': '010010010000010',
};
const HEART = ['0110110', '1111111', '1111111', '0111110', '0011100', '0001000'];

function dots(ctx, rows, x, y, px, color) {
  ctx.fillStyle = color;
  rows.forEach((row, j) => [...row].forEach((c, i) => {
    if (c === '1') ctx.fillRect(x + i * px, y + j * px, px, px);
  }));
}

function dotText(ctx, text, x, y, px, color) {
  [...text].forEach((c, i) => {
    const d = DOTS[c] ?? DOTS['!'];
    dots(ctx, [0, 3, 6, 9, 12].map((k) => d.slice(k, k + 3)), x + i * 4 * px, y, px, color);
  });
}

function heartPath(ctx, x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.9);
  ctx.bezierCurveTo(x - s * 1.5, y - s * 0.1, x - s * 0.75, y - s * 1.15, x, y - s * 0.35);
  ctx.bezierCurveTo(x + s * 0.75, y - s * 1.15, x + s * 1.5, y - s * 0.1, x, y + s * 0.9);
  ctx.closePath();
}

/** head is the top of the bird's head; facing is -1 or 1. */
export function drawEmote(ctx, emote, { head, side }, styleKey, time) {
  const pixel = styleKey === 'pixel';
  const soft = styleKey === 'soft';
  const ink = soft ? '#5d4f7a' : '#2a2233';
  const [hx, hy] = head;
  const pop = clamp(emote.age / 0.12, 0, 1);
  const face = side >= 0 ? 1 : -1;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (emote.kind === 'word') {
    const { text } = emote;
    if (pixel) {
      const px = 2;
      const w = text.length * 4 * px - px + 10;
      const x = Math.round(clamp(hx + face * 26 - w / 2, -BOX.left + 3, BOX.right - w - 3));
      const y = Math.round(hy - 32);
      ctx.fillStyle = ink;
      ctx.fillRect(x - 2, y, w + 4, 20);
      ctx.fillRect(x, y - 2, w, 24);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, w, 20);
      dotText(ctx, text, x + 5, y + 5, px, ink);
    } else {
      ctx.font = `${soft ? 800 : 900} 15px "Overpass Variable", "Trebuchet MS", sans-serif`;
      const w = ctx.measureText(text).width + 17;
      const x = clamp(hx + face * 28, -BOX.left + w / 2 + 4, BOX.right - w / 2 - 4);
      const y = hy - 21;
      ctx.translate(x, y);
      ctx.rotate(-0.05 * face);
      ctx.scale(0.6 + 0.4 * pop, 0.6 + 0.4 * pop);
      ctx.beginPath();
      ctx.roundRect(-w / 2, -12.5, w, 25, 12.5);
      const tail = clamp(hx - x + face * 6, -w / 2 + 10, w / 2 - 10);
      ctx.moveTo(tail - 5, 10);
      ctx.lineTo(tail - face * 3, 20);
      ctx.lineTo(tail + 5, 10);
      if (!soft) {
        ctx.strokeStyle = ink;
        ctx.lineWidth = 4.4;
        ctx.stroke();
      }
      ctx.fillStyle = soft ? '#fff3f7' : '#ffffff';
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, 1.4);
    }
  } else if (emote.kind === 'heart') {
    const rise = emote.age * 14;
    ctx.globalAlpha = clamp((1.4 - emote.age) * 3, 0, 1);
    if (pixel) {
      dots(ctx, HEART, Math.round(hx + face * 8 - 9), Math.round(hy - 26 - rise), 3, '#f0476c');
    } else {
      heartPath(ctx, hx + face * 8, hy - 16 - rise, 8 * (0.4 + 0.6 * pop));
      if (!soft) {
        ctx.strokeStyle = ink;
        ctx.lineWidth = 3.6;
        ctx.stroke();
      }
      ctx.fillStyle = soft ? '#ff8fab' : '#f0476c';
      ctx.fill();
    }
  } else if (emote.kind === 'surprise') {
    if (pixel) {
      dotText(ctx, '!', Math.round(hx - 5), Math.round(hy - 26), 4, ink);
    } else {
      ctx.font = '900 27px "Overpass Variable", "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      const y = hy - 6 - pop * 4;
      ctx.strokeText('!', hx, y);
      ctx.fillStyle = soft ? '#ff7f9f' : '#e5383b';
      ctx.fillText('!', hx, y);
    }
  } else if (emote.kind === 'cross') {
    // Steam, in two puffs.
    for (const s of [-1, 1]) {
      const p = (emote.age * 1.7 + (s > 0 ? 0.25 : 0)) % 1;
      ctx.globalAlpha = (1 - p) * 0.95;
      const x = hx + s * (9 + p * 13);
      const y = hy - 2 - p * 15;
      const r = 3 + p * 5;
      if (pixel) {
        const q = Math.round(r / 3) * 6;
        ctx.fillStyle = ink;
        ctx.fillRect(Math.round(x - q / 2) - 2, Math.round(y - q / 2) - 2, q + 4, q + 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(x - q / 2), Math.round(y - q / 2), q, q);
      } else {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.arc(x + s * r, y - r * 0.5, r * 0.72, 0, Math.PI * 2);
        ctx.strokeStyle = soft ? '#c9bfe0' : ink;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
    }
  } else if (emote.kind === 'sleep') {
    for (let i = 0; i < 3; i += 1) {
      const p = (time * 0.32 + i / 3) % 1;
      ctx.globalAlpha = Math.sin(p * Math.PI);
      const x = hx + 10 + p * 22 + Math.sin(p * 9 + i) * 3;
      const y = hy - 4 - p * 36;
      if (pixel) {
        dotText(ctx, 'Z', Math.round(x) - 1, Math.round(y) - 1, 2, '#ffffff');
        dotText(ctx, 'Z', Math.round(x), Math.round(y), 2, '#4e5fae');
      } else {
        ctx.font = `900 ${9 + p * 9}px "Overpass Variable", "Trebuchet MS", sans-serif`;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3.4;
        ctx.strokeText('z', x, y);
        ctx.fillStyle = soft ? '#8f9fe0' : '#4e5fae';
        ctx.fillText('z', x, y);
      }
    }
  }
  ctx.restore();
}
