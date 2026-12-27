// Turns what a bird is doing ("walk", "preen", "held"...) into a pose, easing
// between poses so nothing ever snaps.

import { SPECIES, STYLES } from '../shared/catalog.js';
import { clamp, lerp, resolveShape } from './rig.js';

const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const pulse = (t, rate) => Math.max(0, Math.sin(t * rate));

export class Animator {
  constructor(seed = Math.random() * 1000) {
    this.seed = seed;
    this.time = seed * 7;
    this.s = null;
  }

  /**
   * state: { mode, t, speed, phase, heading, z, look?: [yaw, pitch], swing? }
   *   t is seconds in this mode, phase counts strides, z is height off the ground.
   */
  update(species, styleKey, state, dt) {
    const g = resolveShape(species, styleKey);
    const style = STYLES[styleKey];
    const move = SPECIES[species].move ?? 'walk';
    this.time += dt;
    const { mode, t } = state;
    const now = this.time;
    const stiff = move === 'hop'; // a rubber duck can't bend its neck
    const [nx, , nz] = g.head.at;
    const ground = -g.bodyZ + g.head.size[2] * 0.95;
    const running = clamp((state.speed - 95) / 80, 0, 1);

    const want = {
      hx: nx, hy: 0, hz: nz, yaw: 0, tip: 0, beak: 0, spread: 0, flapBase: 0, flapAmp: 0,
      pitch: 0.1, sit: 0, lids: 0, angry: 0, happy: 0, kick: 0, squash: 0, wag: 0, tailUp: 0,
      walk: clamp(state.speed / 30, 0, 1), jiggle: 0, hop: 0,
    };
    let ease = 11;

    // Little glances, unless something has the bird's attention.
    const beat = now / 1.9 + hash(Math.floor(this.seed)) * 9;
    const glance = hash(Math.floor(beat) + this.seed) - 0.5;
    const idleYaw = Math.abs(glance) > 0.18 ? glance * 2 : 0;
    const look = state.look;

    switch (mode) {
      case 'walk':
      case 'leave':
        want.yaw = look ? clamp(look[0], -0.9, 0.9) : idleYaw * 0.35;
        want.hx += running * 9;
        want.hz -= running * 7;
        want.pitch -= running * 0.12;
        want.spread = running * 0.3;
        want.flapBase = 0.2;
        want.flapAmp = running * 0.35;
        break;
      case 'idle':
      case 'rest':
        want.yaw = look ? clamp(look[0], -1.5, 1.5) : idleYaw;
        want.tip = look ? clamp(look[1] ?? 0, -0.5, 0.6) : (hash(Math.floor(beat) * 3 + this.seed) - 0.5) * 0.3;
        if (mode === 'rest') {
          want.sit = 1;
          want.hz -= 3;
          want.lids = 0.3;
        }
        break;
      case 'honk':
        want.hx += 5;
        want.hz += stiff ? 0 : 6;
        want.tip = 0.28;
        want.pitch = 0.2;
        want.beak = t < 0.62 ? 1 : 0;
        want.squash = t < 0.62 ? -0.05 : 0;
        want.spread = t < 0.62 ? 0.18 : 0;
        want.yaw = look ? clamp(look[0], -1, 1) : 0;
        ease = 22;
        break;
      case 'chase':
        want.hx = nx + (stiff ? 4 : 15);
        want.hz = stiff ? nz : nz * 0.5;
        want.tip = 0.05;
        want.beak = 0.35 + 0.5 * pulse(now, 13);
        want.spread = 0.62;
        want.flapBase = 0.45;
        want.flapAmp = 0.35;
        want.angry = 0.7;
        want.lids = 0.18;
        want.pitch = -0.04;
        break;
      case 'preen':
        if (stiff) {
          want.yaw = 0.9 * Math.sin(now * 1.4);
          want.lids = 0.5;
        } else {
          const side = hash(this.seed) > 0.5 ? 1 : -1;
          want.hx = -2;
          want.hy = side * (g.body[1] + 3);
          want.hz = g.body[2] * 0.7;
          want.yaw = side * 2.35;
          want.tip = -0.55;
          want.lids = 0.62;
          want.jiggle = 1;
          want.beak = 0.25 * pulse(now, 19);
        }
        break;
      case 'eat':
        if (stiff) {
          want.pitch = -0.42;
          want.hx = nx + 5;
          want.hz = nz - 8;
          want.tip = -0.5;
        } else {
          want.hx = nx + 9;
          want.hz = ground + 7 * pulse(t, 12);
          want.tip = -0.75;
          want.pitch = -0.24;
        }
        want.beak = 0.6 * pulse(t + 0.1, 12);
        want.tailUp = 0.6;
        ease = 20;
        break;
      case 'sleep':
        want.sit = 1;
        want.lids = 1;
        if (stiff) {
          want.hz = nz - 4;
          want.tip = -0.3;
        } else {
          want.hx = -5;
          want.hy = 4;
          want.hz = g.body[2] + g.head.size[2] * 0.38;
          want.yaw = 2.7;
          want.tip = -0.28;
        }
        ease = 4;
        break;
      case 'held':
        want.pitch = 0.4;
        want.hz += 3;
        want.spread = 0.92;
        want.flapBase = 0.35;
        want.flapAmp = 0.95;
        want.kick = 1;
        want.beak = pulse(now, 5) > 0.6 ? 0.9 : 0.1;
        want.walk = 0;
        ease = 16;
        break;
      case 'fall':
        want.spread = 1;
        want.flapBase = 0.5;
        want.flapAmp = 0.8;
        want.kick = 0.6;
        want.walk = 0;
        want.pitch = 0.22;
        ease = 16;
        break;
      case 'land':
        want.squash = t < 0.12 ? 0.32 : 0;
        want.spread = t < 0.25 ? 0.5 : 0;
        want.flapBase = 0.4;
        want.lids = t < 0.2 ? 0.8 : 0;
        ease = 20;
        break;
      case 'happy':
        want.happy = 1;
        want.wag = 1;
        want.hop = 1;
        want.tip = 0.15;
        want.yaw = look ? clamp(look[0], -1.2, 1.2) : 0;
        want.spread = 0.12;
        break;
      case 'annoyed':
        want.angry = 1;
        want.lids = 0.34;
        want.hx += 4;
        want.hz -= 3;
        want.yaw = look ? clamp(look[0], -1.3, 1.3) : 0;
        want.beak = t < 0.5 ? 0.7 : 0;
        want.spread = 0.32;
        want.flapBase = 0.3;
        want.jiggle = t < 0.6 ? 0.5 : 0;
        break;
      case 'greet':
        want.hz += (stiff ? 1 : 5) * Math.sin(t * 9);
        want.hx += 3;
        want.beak = 0.6 * pulse(t, 9);
        want.tip = 0.12;
        want.wag = 0.5;
        break;
      default:
        break;
    }

    if (!this.s) this.s = { ...want };
    const s = this.s;
    const k = 1 - Math.exp(-ease * dt);
    for (const key of Object.keys(want)) s[key] = lerp(s[key], want[key], k);

    // --- repeating motion layered on top ---------------------------------
    const wobble = style.wobble;
    const a = state.phase * Math.PI * 2;
    const still = 1 - s.walk;
    const breath = Math.sin(now * (mode === 'sleep' ? 1.5 : 2.3));
    let lift = state.z || 0;
    let bob = 0;
    let roll = 0;
    let squash = s.squash + breath * (mode === 'sleep' ? 0.035 : 0.012) * still;
    let sway = 0;
    let pitch = s.pitch;

    if (move === 'walk') {
      roll += Math.sin(a) * 0.11 * wobble * s.walk;
      bob += Math.abs(Math.cos(a)) * 1.9 * s.walk;
      sway = Math.cos(a) * 0.07 * s.walk;
    } else if (move === 'hop') {
      const hop = Math.abs(Math.sin(state.phase * Math.PI));
      lift += hop * 10 * s.walk;
      squash += (0.5 - hop) * 0.18 * s.walk;
      pitch += Math.cos(state.phase * Math.PI * 2) * 0.05 * s.walk;
      roll += Math.sin(now * 2.1) * 0.025 * still;
    } else if (move === 'float') {
      lift += (mode === 'sleep' ? 2 : 7) + Math.sin(now * 1.9) * 3;
      roll += Math.sin(now * 1.3) * 0.05;
    }

    if (s.hop > 0.05) lift += Math.abs(Math.sin(t * 8.5)) * 6 * s.hop;
    roll += Math.sin(t * 17) * 0.09 * s.wag;
    roll += clamp(state.swing || 0, -0.9, 0.9);

    // Blink now and then.
    const blinkBeat = now / 3.1 + this.seed;
    const blinkAt = blinkBeat - Math.floor(blinkBeat);
    const blink = hash(Math.floor(blinkBeat)) > 0.25 && blinkAt < 0.045 ? 1 : 0;

    const legs = [-1, 1].map((side) => {
      const u0 = state.phase + (side > 0 ? 0.5 : 0);
      const u = u0 - Math.floor(u0);
      const reach = g.stride / 4;
      let x;
      let z = 0;
      let toe = 0;
      if (u < 0.5) {
        x = lerp(reach, -reach, u * 2);
      } else {
        const v = u * 2 - 1;
        x = lerp(-reach, reach, v * v * (3 - 2 * v));
        z = Math.sin(v * Math.PI) * g.legLength * 0.3;
        toe = -Math.sin(v * Math.PI) * 0.5;
      }
      const kick = Math.sin(now * 19 + (side > 0 ? Math.PI : 0));
      return {
        side,
        x: x * s.walk + kick * 6 * s.kick,
        z: z * s.walk + s.kick * (-1 + kick * 1.5),
        toe: toe * s.walk - s.kick * 0.7,
        hang: s.kick,
      };
    });

    return {
      heading: state.heading + sway,
      lift,
      bob,
      pitch,
      roll,
      squash,
      sit: s.sit,
      head: [
        s.hx + Math.sin(a * 2) * 1.3 * s.walk,
        s.hy + s.jiggle * Math.sin(now * 23) * 1.4,
        s.hz + breath * 0.5 * still,
      ],
      headYaw: s.yaw,
      headTip: s.tip + s.jiggle * Math.sin(now * 19) * 0.12,
      beak: clamp(s.beak, 0, 1),
      spread: clamp(s.spread, 0, 1),
      flap: s.flapBase + s.flapAmp * Math.sin(now * 24),
      lids: Math.max(s.lids, blink),
      angry: s.angry,
      happy: s.happy > 0.5,
      wag: Math.sin(t * 17) * 0.45 * s.wag,
      tailUp: s.tailUp,
      legs,
      time: now,
    };
  }
}
