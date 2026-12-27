// Every sound is made on the spot from oscillators and noise, with a little
// random variation so no two honks are the same.

const vary = (amount) => 1 + (Math.random() - 0.5) * 2 * amount;

function noiseBuffer(ctx, seconds) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** Follow [time, value] points with smooth ramps. */
function follow(param, t0, points) {
  param.setValueAtTime(Math.max(0.0001, points[0][1]), t0 + points[0][0]);
  for (const [t, v] of points.slice(1)) param.exponentialRampToValueAtTime(Math.max(0.0001, v), t0 + t);
}

/** A buzzy source pushed through a few resonances: the basis of honks and quacks. */
function reed(ctx, out, t0, { pitch, volume, formants, rasp = 0, raspDepth = 0, length }) {
  const env = ctx.createGain();
  follow(env.gain, t0, volume);
  env.connect(out);
  const body = ctx.createGain();
  body.gain.value = 1;
  if (rasp) {
    const wobble = ctx.createOscillator();
    wobble.type = 'triangle';
    wobble.frequency.value = rasp * vary(0.1);
    const depth = ctx.createGain();
    depth.gain.value = raspDepth;
    wobble.connect(depth).connect(body.gain);
    wobble.start(t0);
    wobble.stop(t0 + length);
  }
  for (const [frequency, q, gain] of formants) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency * vary(0.04);
    filter.Q.value = q;
    const level = ctx.createGain();
    level.gain.value = gain;
    body.connect(filter).connect(level).connect(env);
  }
  for (const [type, detune, gain] of [['sawtooth', 0, 0.7], ['square', 9, 0.35]]) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.detune.value = detune;
    follow(osc.frequency, t0, pitch);
    const level = ctx.createGain();
    level.gain.value = gain;
    osc.connect(level).connect(body);
    osc.start(t0);
    osc.stop(t0 + length);
  }
}

function whistle(ctx, out, t0, { type = 'sine', pitch, volume, length, vibrato = 0 }) {
  const osc = ctx.createOscillator();
  osc.type = type;
  follow(osc.frequency, t0, pitch);
  if (vibrato) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.5;
    const depth = ctx.createGain();
    depth.gain.value = vibrato;
    lfo.connect(depth).connect(osc.frequency);
    lfo.start(t0);
    lfo.stop(t0 + length);
  }
  const env = ctx.createGain();
  follow(env.gain, t0, volume);
  osc.connect(env).connect(out);
  osc.start(t0);
  osc.stop(t0 + length);
}

function puff(ctx, out, t0, { frequency, q = 1.2, volume, length }) {
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer(ctx, length);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  filter.Q.value = q;
  const env = ctx.createGain();
  follow(env.gain, t0, volume);
  source.connect(filter).connect(env).connect(out);
  source.start(t0);
}

const CALLS = {
  honk(ctx, out, t0) {
    const k = vary(0.08);
    const one = (t, g) => reed(ctx, out, t, {
      // The voice cracks upwards, which is what makes it a honk and not a horn.
      pitch: [[0, 300 * k], [0.045, 330 * k], [0.07, 470 * k], [0.2, 450 * k], [0.32, 330 * k]],
      volume: [[0, 0.001], [0.025, 0.55 * g], [0.075, 1 * g], [0.2, 0.75 * g], [0.33, 0.001]],
      formants: [[880, 5, 1.5], [1500, 6, 1.1], [2650, 7, 0.5]],
      rasp: 74, raspDepth: 0.28, length: 0.36,
    });
    one(t0, 1);
    if (Math.random() < 0.35) one(t0 + 0.34, 0.8);
  },
  quack(ctx, out, t0) {
    const k = vary(0.08);
    const count = Math.random() < 0.55 ? 2 : 1;
    for (let i = 0; i < count; i += 1) {
      const g = 1 - i * 0.22;
      reed(ctx, out, t0 + i * 0.23, {
        pitch: [[0, 235 * k], [0.03, 290 * k], [0.17, 185 * k]],
        volume: [[0, 0.001], [0.014, 1 * g], [0.09, 0.62 * g], [0.19, 0.001]],
        formants: [[1150, 4.5, 1.6], [2250, 6, 1], [3300, 7, 0.35]],
        rasp: 52, raspDepth: 0.42, length: 0.21,
      });
    }
  },
  peep(ctx, out, t0) {
    const k = vary(0.08);
    const count = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < count; i += 1) {
      whistle(ctx, out, t0 + i * 0.13, {
        pitch: [[0, 2700 * k], [0.035, 3700 * k], [0.09, 2900 * k]],
        volume: [[0, 0.001], [0.012, 0.42], [0.06, 0.25], [0.1, 0.001]], length: 0.11,
      });
    }
  },
  squeak(ctx, out, t0) {
    const k = vary(0.1);
    whistle(ctx, out, t0, {
      type: 'triangle', pitch: [[0, 780 * k], [0.07, 1750 * k], [0.12, 1600 * k]],
      volume: [[0, 0.001], [0.015, 0.6], [0.1, 0.4], [0.13, 0.001]], length: 0.14,
    });
    whistle(ctx, out, t0 + 0.16, {
      type: 'triangle', pitch: [[0, 1450 * k], [0.05, 1250 * k], [0.17, 720 * k]],
      volume: [[0, 0.001], [0.02, 0.42], [0.11, 0.22], [0.18, 0.001]], length: 0.19,
    });
    puff(ctx, out, t0, { frequency: 2600, volume: [[0, 0.001], [0.03, 0.12], [0.3, 0.001]], length: 0.32 });
  },
  boo(ctx, out, t0) {
    const k = vary(0.06);
    const wet = ctx.createGain();
    wet.connect(out);
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.19;
    const back = ctx.createGain();
    back.gain.value = 0.42;
    wet.connect(delay);
    delay.connect(back).connect(delay);
    const echo = ctx.createGain();
    echo.gain.value = 0.5;
    delay.connect(echo).connect(out);
    whistle(ctx, wet, t0, {
      type: 'triangle', vibrato: 13, pitch: [[0, 290 * k], [0.25, 430 * k], [0.9, 260 * k]],
      volume: [[0, 0.001], [0.14, 0.6], [0.55, 0.4], [0.95, 0.001]], length: 1,
    });
    whistle(ctx, wet, t0, {
      vibrato: 20, pitch: [[0, 580 * k], [0.25, 865 * k], [0.9, 520 * k]],
      volume: [[0, 0.001], [0.2, 0.14], [0.8, 0.001]], length: 0.95,
    });
  },
  munch(ctx, out, t0) {
    for (let i = 0; i < 3; i += 1) {
      puff(ctx, out, t0 + i * 0.085, { frequency: 1500 * vary(0.2), q: 2, volume: [[0, 0.001], [0.008, 0.5], [0.05, 0.001]], length: 0.06 });
    }
  },
};

/** Schedule a sound on any audio context. `level` is 0 to 1. */
export function playSound(ctx, name, { level = 0.5, pan = 0, at = 0.01 } = {}) {
  const make = CALLS[name];
  if (!make || level <= 0) return;
  const out = ctx.createGain();
  out.gain.value = level * level * 0.8; // squared, so the slider feels even
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));
  const limit = ctx.createDynamicsCompressor();
  out.connect(limit).connect(panner).connect(ctx.destination);
  make(ctx, out, ctx.currentTime + at);
  if (!ctx.startRendering) setTimeout(() => panner.disconnect(), 4000);
}

export const SOUND_NAMES = Object.keys(CALLS);

let live = null;
/** Play through the speakers, letting the audio device rest when it's quiet. */
export async function play(name, options) {
  live ??= new AudioContext();
  clearTimeout(play.rest);
  if (live.state !== 'running') await live.resume();
  playSound(live, name, options);
  play.rest = setTimeout(() => live.suspend(), 5000);
}
