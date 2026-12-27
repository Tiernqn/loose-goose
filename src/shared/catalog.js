// Everything the app knows about birds, outfits and art styles.
// Plain data only: the main process, the overlay and the settings window all read it.
//
// Bird measurements are in "units", where 1 unit is 1 pixel at normal size.
// x points forward, y to the bird's right, z up. Positions are relative to the
// centre of the body unless noted.

const GOOSE = {
  body: [28, 18.5, 18],
  bodyZ: 40,
  rump: { at: [-19, 0, 4], size: [15, 13, 11.5] },
  tail: { from: [-28, 0, 6], to: [-45, 0, 11], r0: 8, r1: 3 },
  wing: { at: [-4, 17, 4], length: 24, height: 12, span: 27 },
  neck: { base: [17, 0, 8], r0: 10.5, r1: 5.9 },
  head: { at: [30, 0, 53], size: [12.5, 10.4, 10.4] },
  bill: { kind: 'goose', length: 14 },
  eye: { at: [0.4, 0.8, 0.34], size: 0.44 },
  leg: { hip: [-1, 8, -11], thickness: 3.6, foot: 13 },
  mass: 1,
};

const DUCK = {
  body: [24, 17, 15.5],
  bodyZ: 28,
  rump: { at: [-16, 0, 4], size: [13, 12, 10] },
  tail: { from: [-23, 0, 6], to: [-36, 0, 14], r0: 7, r1: 2.6 },
  wing: { at: [-3, 15.5, 3.5], length: 20, height: 10.5, span: 23 },
  neck: { base: [14, 0, 7], r0: 10, r1: 7.6 },
  head: { at: [20, 0, 28], size: [13, 11.5, 11.5] },
  bill: { kind: 'duck', length: 13 },
  eye: { at: [0.46, 0.78, 0.32], size: 0.4 },
  leg: { hip: [-1, 7, -9], thickness: 3.4, foot: 12 },
  mass: 0.75,
};

const DUCKLING = {
  body: [15.5, 12.5, 12],
  bodyZ: 19,
  rump: { at: [-10, 0, 2], size: [8, 8, 7.5] },
  tail: { from: [-14, 0, 3], to: [-22, 0, 9], r0: 5, r1: 2 },
  wing: { at: [-2, 11.5, 2], length: 10, height: 7, span: 12 },
  neck: { base: [7, 0, 6], r0: 9, r1: 8.5 },
  head: { at: [10.5, 0, 20], size: [12.5, 11.8, 11.8] },
  bill: { kind: 'duck', length: 8 },
  eye: { at: [0.48, 0.76, 0.2], size: 0.42 },
  leg: { hip: [-0.5, 5, -7], thickness: 2.6, foot: 8.5 },
  mass: 0.45,
};

const RUBBER = {
  body: [25, 20, 16],
  bodyZ: 15,
  rump: { at: [-15, 0, 4], size: [13, 14, 10] },
  tail: { from: [-22, 0, 7], to: [-35, 0, 20], r0: 9, r1: 2.6 },
  wing: { at: [-3, 18.5, 4], length: 15, height: 9, span: 15 },
  neck: { base: [8, 0, 9], r0: 11, r1: 11 },
  head: { at: [10, 0, 30], size: [16, 15, 15] },
  bill: { kind: 'duck', length: 12 },
  eye: { at: [0.5, 0.75, 0.24], size: 0.36 },
  leg: null,
  mass: 0.6,
};

/**
 * Colours: `body` is the main colour. `marks` are patches painted on the body
 * or head: `dir` points out from the centre of the shape, `size` is how far the
 * patch spreads in radians (one number, or [across, along]).
 */
export const SPECIES = {
  farm: {
    name: 'Farm goose', group: 'Geese', voice: 'honk', word: 'HONK!', geom: GOOSE,
    colors: { body: '#ffffff', neck: '#ffffff', head: '#ffffff', wing: '#edf2f7', rump: '#ffffff', tail: '#edf2f7', bill: '#ff9429', leg: '#ff9429', feather: '#c9d6e2' },
    eye: 'big',
  },
  canada: {
    name: 'Canada goose', group: 'Geese', voice: 'honk', word: 'HONK!', geom: GOOSE,
    colors: { body: '#b79a78', neck: '#2f2c33', head: '#2f2c33', wing: '#8b6b4d', rump: '#f7f2ea', tail: '#2f2c33', bill: '#3f3b45', leg: '#4a4550', feather: '#6c5039' },
    marks: [
      { on: 'body', dir: [0.86, 0, 0.12], size: 0.78, color: '#e6d5b8' },
      { on: 'head', dir: [-0.12, 0.92, -0.42], size: [0.62, 0.5], color: '#ffffff', mirror: true },
    ],
    eye: 'big', eyeRing: '#ffffff',
  },
  greylag: {
    name: 'Greylag goose', group: 'Geese', voice: 'honk', word: 'HONK!', geom: GOOSE,
    colors: { body: '#c3b6a6', neck: '#ab9c8c', head: '#ab9c8c', wing: '#8d7f73', rump: '#f5f1ea', tail: '#7d7067', bill: '#ff8f5a', leg: '#ff9c93', feather: '#efe7dc' },
    marks: [{ on: 'body', dir: [0.1, 0, -1], size: 0.85, color: '#e3d9cc' }],
    eye: 'big',
  },
  mallard: {
    name: 'Mallard', group: 'Ducks', voice: 'quack', word: 'QUACK!', geom: DUCK,
    colors: { body: '#d9d2c5', neck: '#1f8a55', head: '#1f8a55', wing: '#a4978a', rump: '#3a343c', tail: '#f3efe8', bill: '#ffc933', leg: '#ff8b2b', feather: '#3d6fd8' },
    marks: [{ on: 'body', dir: [0.95, 0, 0.1], size: 0.86, color: '#7c4530' }],
    ring: '#ffffff', curl: '#3a343c', eye: 'big', eyeRing: '#d9f5e3',
  },
  pekin: {
    name: 'White duck', group: 'Ducks', voice: 'quack', word: 'QUACK!', geom: DUCK,
    colors: { body: '#fffdf6', neck: '#fffdf6', head: '#fffdf6', wing: '#f1ecdf', rump: '#fffdf6', tail: '#f1ecdf', bill: '#ffae34', leg: '#ff9429', feather: '#d8cfb9' },
    curl: '#fffdf6', eye: 'big',
  },
  duckling: {
    name: 'Yellow duckling', group: 'Ducks', voice: 'peep', word: 'PEEP!', geom: DUCKLING,
    colors: { body: '#ffd84d', neck: '#ffd84d', head: '#ffdf66', wing: '#f8c22f', rump: '#ffd84d', tail: '#f8c22f', bill: '#ff9b3d', leg: '#ff9b3d', feather: '#e3a51c' },
    tuft: '#f8c22f', eye: 'big',
  },
  mandarin: {
    name: 'Mandarin duck', group: 'Ducks', voice: 'quack', word: 'QUACK!', geom: DUCK,
    colors: { body: '#f2d7a5', neck: '#e8762d', head: '#e8762d', wing: '#3c5a8c', rump: '#4c3a3a', tail: '#4c3a3a', bill: '#f0474a', leg: '#ffa52e', feather: '#ffffff' },
    marks: [
      { on: 'body', dir: [0.93, 0, 0.1], size: 0.95, color: '#ffffff' },
      { on: 'body', dir: [0.95, 0, 0.12], size: 0.76, color: '#6b3b86' },
      { on: 'head', dir: [-0.1, 0, 1], size: [0.85, 0.95], color: '#1d7a68' },
      { on: 'head', dir: [-0.15, 0.86, 0.36], size: [0.34, 0.95], color: '#fff7e6', mirror: true },
    ],
    crest: '#a8412a', sail: '#ff9c33', eye: 'big',
  },
  rubber: {
    name: 'Rubber duck', group: 'Silly birds', voice: 'squeak', word: 'SQUEAK!', geom: RUBBER, move: 'hop',
    colors: { body: '#ffd21f', neck: '#ffd21f', head: '#ffd21f', wing: '#ffc400', rump: '#ffd21f', tail: '#ffd21f', bill: '#ff5a36', leg: '#ff5a36', feather: '#e8a400' },
    gloss: true, eye: 'big',
  },
  golden: {
    name: 'Golden goose', group: 'Silly birds', voice: 'honk', word: 'HONK!', geom: GOOSE,
    colors: { body: '#ffc83a', neck: '#ffc83a', head: '#ffc83a', wing: '#f2a91c', rump: '#ffd766', tail: '#f2a91c', bill: '#d97f12', leg: '#d97f12', feather: '#fff1b8' },
    gloss: true, sparkle: true, eye: 'big',
  },
  ghost: {
    name: 'Ghost goose', group: 'Silly birds', voice: 'boo', word: 'BOO!', geom: { ...GOOSE, leg: null, bodyZ: 46 }, move: 'float',
    colors: { body: '#e6f2ff', neck: '#e6f2ff', head: '#e6f2ff', wing: '#cfe2fb', rump: '#e6f2ff', tail: '#e6f2ff', bill: '#a9c1ea', leg: '#a9c1ea', feather: '#a9c4ec' },
    wisp: true, eye: 'hollow', opacity: 0.86,
  },
};

export const OUTFITS = {
  none: { name: 'Nothing' },
  tophat: { name: 'Top hat' },
  party: { name: 'Party hat' },
  scarf: { name: 'Scarf' },
  shades: { name: 'Sunglasses' },
  bowtie: { name: 'Bow tie' },
};

/** How each art style reshapes and paints a bird. */
export const STYLES = {
  bold: {
    name: 'Bold cartoon', outline: 2.1, ink: '#2a2233', shading: 'cel', eyes: 'cartoon',
    head: 1.14, neck: 0.96, legs: 1, body: 1, eye: 1.18, wobble: 1.15,
  },
  soft: {
    name: 'Soft and cute', outline: 0, ink: '#6a5f86', shading: 'soft', eyes: 'dot',
    head: 1.36, neck: 0.68, legs: 0.72, body: 1.07, eye: 0.6, wobble: 0.85, blush: '#ff9fae',
  },
  pixel: {
    name: 'Pixel art', outline: 2.9, ink: '#241c30', shading: 'cel', eyes: 'pixel',
    head: 1.2, neck: 0.92, legs: 1, body: 1.02, eye: 0.95, wobble: 1.1, pixel: 3, fps: 11, facings: 16,
  },
};

export const MAX_BIRDS = 5;
export const MAX_NAME = 20;
export const PICTURE_PREFIX = 'picture:';
export const isPicture = (species) => typeof species === 'string' && species.startsWith(PICTURE_PREFIX);
export const pictureId = (species) => species.slice(PICTURE_PREFIX.length);

const RISE = 0.81; // how much of a bird's height shows on screen, given the camera tilt

/** How big a picture is drawn, in units, from its width divided by its height. */
export function pictureSize(aspect) {
  const wide = Math.min(150, aspect * 90);
  return { wide, tall: wide / aspect };
}

/**
 * Facts the simulation needs about a kind of bird, including imported pictures.
 * `tall` is its height as drawn, and `hold` is where it hangs from when carried.
 */
export function traits(species, aspect = 1) {
  if (isPicture(species)) {
    const { wide, tall } = pictureSize(aspect);
    return {
      move: 'waddle', voice: 'honk', word: 'HONK!', mass: 0.9, height: 90, tall, hold: tall / 2, box: { wide, tall },
      girth: Math.max(30, wide / 2), stride: 40, reach: Math.max(20, wide * 0.42), prints: false, small: false,
    };
  }
  const s = SPECIES[species] ?? SPECIES.farm;
  const g = s.geom;
  return {
    move: s.move ?? 'walk',
    voice: s.voice,
    word: s.word,
    mass: g.mass,
    height: g.bodyZ + g.head.at[2] + g.head.size[2],
    tall: (g.bodyZ + g.head.at[2] + g.head.size[2]) * RISE,
    hold: (g.bodyZ + 8) * RISE,
    // Round areas, as [forward, up, radius], that count as touching the bird.
    knobs: [
      [g.head.at[0] + 5, g.bodyZ + g.head.at[2] + 3, g.head.size[2] * 1.75],
      [g.tail.to[0] + 6, g.bodyZ + g.tail.to[2], 13],
    ],
    girth: g.body[0] + 8,
    stride: g.leg ? (g.bodyZ + g.leg.hip[2]) * 1.4 : 34,
    reach: g.head.at[0] + g.bill.length + 4,
    prints: Boolean(g.leg),
    small: g.mass < 0.5,
  };
}
