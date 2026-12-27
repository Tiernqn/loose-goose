// What the birds do. No drawing and no Electron in here: give it the screens, the
// cursor and the passing of time, and it moves the birds and reports what happened.

import { MAX_BIRDS, traits } from '../shared/catalog.js';
import { World } from './world.js';

export const GROUND = 0.62; // walking up or down the screen covers less distance
const RISE = 0.81;
const TILT = 0.59; // the same camera tilt the drawing code uses
const EASY = 5; // extra pixels round a bird, so small ones aren't fiddly
const TAU = Math.PI * 2;
const NAP_AFTER = 180; // seconds without mouse or keyboard
const CRUMB_LIFE = 75;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const turnTo = (from, to) => {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
const bearing = (dx, dy) => Math.atan2(dy / GROUND, dx);

export class Simulation {
  constructor({ displays = [], settings = {}, rng = Math.random } = {}) {
    this.world = new World(displays);
    this.rng = rng;
    this.settings = { size: 1, chase: true, footprints: true, ...settings };
    this.birds = [];
    this.crumbs = [];
    this.events = [];
    this.time = 0;
    this.nextId = 1;
    this.quietUntil = 20; // no unprompted honks until then
    this.nextChase = 40;
    this.cursor = { x: -1e5, y: -1e5, still: 10, moved: 0 };
    this.pointed = { id: null, at: -99 }; // the last bird the mouse was on
    this.away = false;
  }

  // ------------------------------------------------------------ setting up

  setDisplays(displays) {
    this.world.set(displays);
    for (const b of this.birds) {
      if (b.mode === 'held') continue;
      const here = this.world.displayAt(b.x, b.y);
      if (b.mode === 'gone' || b.mode === 'leave' || b.arriving) continue;
      if (!here) {
        // Its screen was unplugged or resized: step to the nearest one.
        const p = this.world.nearest(b.x, b.y, this.sizeOf(b));
        if (p) Object.assign(b, { x: p.x, y: p.y });
        this.start(b, 'idle', 1);
      } else if (here.blocked) {
        this.clearOut(b, here);
      } else if (b.path.length && b.display && this.world.byId(b.display)?.blocked) {
        this.start(b, 'idle', 0.4);
      }
    }
  }

  setSettings(settings) {
    Object.assign(this.settings, settings);
  }

  /** flock: [{ id, species, aspect? }]. Birds keep their place when edited. */
  setFlock(flock) {
    const wanted = flock.slice(0, MAX_BIRDS);
    for (const b of this.birds) {
      const config = wanted.find((c) => c.id === b.id);
      if (config) {
        b.species = config.species;
        b.traits = traits(config.species, config.aspect);
        if (b.dismissed) {
          b.dismissed = false;
          if (b.mode !== 'gone') this.start(b, 'idle', 0.3);
        }
      } else if (!b.dismissed) {
        b.dismissed = true;
        if (b.mode !== 'gone') this.leave(b);
      }
    }
    for (const config of wanted) {
      if (!this.birds.some((b) => b.id === config.id)) this.birds.push(this.hatch(config));
    }
    this.birds = this.birds.filter((b) => !(b.dismissed && b.mode === 'gone'));
  }

  hatch(config) {
    return {
      id: config.id, species: config.species, traits: traits(config.species, config.aspect), seed: this.rng() * 1000,
      x: 0, y: 0, z: 0, vz: 0, vx: 0, vy: 0, heading: 0, speed: 0, phase: 0, step: 0,
      mode: 'gone', t: 0, until: 0.2 + this.rng() * 0.8, path: [], pace: 0, next: null, look: null, swing: 0,
      pats: 0, patAt: -99, emote: null, grab: null, touching: false, shy: false, dismissed: false, arriving: false,
      crumb: null, friend: null, facing: 0, wakeAt: 0, napAt: 0,
    };
  }

  sizeOf(b) {
    return b.traits.height * this.settings.size;
  }

  // --------------------------------------------------------------- helpers

  emit(type, b, extra = {}) {
    this.events.push({ type, bird: b?.id, x: b?.x, y: b?.y, ...extra });
  }

  drain() {
    const out = this.events;
    this.events = [];
    return out;
  }

  chance(p) {
    return this.rng() < p;
  }

  between(a, b) {
    return a + this.rng() * (b - a);
  }

  start(b, mode, seconds = Infinity, next = null) {
    b.mode = mode;
    b.t = 0;
    b.until = seconds;
    b.next = next;
    if (!['walk', 'chase', 'leave'].includes(mode)) b.path = [];
    if (mode !== 'eat') b.crumb = null;
    if (mode !== 'greet' && mode !== 'walk') b.friend = null;
    if (mode !== 'walk') b.arriving = false;
  }

  say(b, kind, seconds = 1.1, text = null) {
    b.emote = { kind, text, until: this.time + seconds, from: this.time };
  }

  call(b, { loud = 1, text = b.traits.word } = {}) {
    this.say(b, 'word', 0.95, text);
    this.emit('sound', b, { sound: b.traits.voice, loud });
  }

  walkTo(b, target, display, { pace, mode = 'walk', next = null } = {}) {
    const here = this.world.displayAt(b.x, b.y);
    const path = this.world.route(here, target, display, b.y, b.x);
    if (!path) return false;
    this.start(b, mode, Infinity, next);
    b.path = path;
    b.display = display.id;
    b.pace = pace ?? this.between(38, 58) * (b.traits.small ? 1.1 : 1);
    return true;
  }

  leave(b) {
    b.grab = null;
    b.z = 0;
    const here = this.world.displayAt(b.x, b.y) ?? this.world.displays[0];
    if (!here) {
      this.start(b, 'gone', 1);
      return;
    }
    this.start(b, 'leave');
    b.path = [this.world.exit(here, b.x, b.y, this.sizeOf(b))];
    b.pace = 330;
  }

  /** Something went fullscreen here: go to another screen, or off the edge. */
  clearOut(b, here) {
    const others = this.world.open.filter((d) => d.id !== here.id);
    for (const d of others) {
      const spot = this.world.randomSpot(d, this.sizeOf(b), this.rng);
      if (this.walkTo(b, spot, d, { pace: 330 })) return;
    }
    this.leave(b);
  }

  enter(b) {
    const way = this.world.entrance(this.sizeOf(b), this.rng);
    if (!way) return;
    Object.assign(b, { x: way.from.x, y: way.from.y, z: 0, speed: 0 });
    b.heading = bearing(way.target.x - way.from.x, way.target.y - way.from.y);
    this.start(b, 'walk');
    b.arriving = true;
    b.path = [way.target];
    b.display = way.display.id;
    b.pace = this.between(60, 85);
  }

  // ------------------------------------------------------- things you can do

  /** Is this screen point on the bird? */
  touches(b, x, y) {
    if (b.mode === 'gone') return false;
    const k = this.settings.size;
    const t = b.traits;
    const ground = b.y - b.z * RISE * k;
    if (t.box) {
      const halfWide = Math.max(16, (t.box.wide / 2) * k + EASY);
      const halfTall = Math.max(16, (t.box.tall / 2) * k + EASY);
      return Math.abs(x - b.x) <= halfWide && Math.abs(y - (ground - (t.box.tall / 2) * k)) <= halfTall;
    }
    const along = Math.cos(b.heading);
    const across = Math.sin(b.heading);
    const rx = (Math.abs(along) * t.girth * 0.3 + t.girth * 0.72) * k + EASY;
    const ry = (t.tall / 2) * k + EASY;
    if (((x - b.x) / rx) ** 2 + ((y - (ground - (t.tall / 2) * k)) / ry) ** 2 <= 1) return true;
    return t.knobs.some(([forward, up, r]) => Math.hypot(
      x - (b.x + along * forward * k), y - (ground + (across * forward * TILT - up * RISE) * k),
    ) <= r * k + EASY);
  }

  /** The bird that would be clicked right now, if any. */
  get hovered() {
    const held = this.birds.find((b) => b.grab);
    if (held) return held;
    return this.birds.filter((b) => b.touching && !b.shy).sort((a, b) => b.y - a.y)[0] ?? null;
  }

  /**
   * The mouse button went down at this screen point. By the time we hear about it
   * a quick hand may already have moved on, so go by the point, not the cursor.
   */
  press(at = this.cursor) {
    if (this.birds.some((c) => c.grab)) return false;
    const under = this.birds.filter((c) => !c.shy && this.touches(c, at.x, at.y)).sort((c, d) => d.y - c.y);
    const now = this.hovered;
    const recent = this.time - this.pointed.at < 0.3 ? this.birds.find((c) => c.id === this.pointed.id) : null;
    const b = (under.includes(now) ? now : under[0]) ?? now ?? recent;
    if (!b || b.mode === 'leave' || b.mode === 'gone') return false;
    b.grab = { x: at.x, y: at.y, at: this.time, vx: 0, vy: 0, lifted: false };
    if (b.mode === 'fall') { // caught in mid-air
      b.grab.lifted = true;
      this.start(b, 'held');
    }
    return true;
  }

  release() {
    const b = this.birds.find((c) => c.grab);
    if (!b) return;
    const { grab } = b;
    b.grab = null;
    if (!grab.lifted) {
      this.pat(b);
      return;
    }
    b.vx = clamp(grab.vx, -900, 900) * 0.55;
    b.vy = clamp(grab.vy, -900, 900) * 0.55;
    b.vz = 0;
    this.start(b, 'fall');
  }

  pat(b) {
    const again = this.time - b.patAt < 3.5;
    b.pats = again ? b.pats + 1 : 1;
    b.patAt = this.time;
    if (b.pats >= 4) {
      b.pats = 0;
      this.call(b, { loud: 1.25, text: b.traits.move === 'walk' ? 'HISS!' : b.traits.word });
      this.start(b, 'annoyed', 0.9, 'dash');
    } else if (b.pats === 3) {
      this.say(b, 'cross', 1.2);
      this.emit('sound', b, { sound: b.traits.voice, loud: 0.8 });
      this.start(b, 'annoyed', 1.3);
    } else if (b.mode === 'sleep') {
      this.say(b, 'surprise', 0.8);
      this.start(b, 'honk', 0.7);
      this.emit('sound', b, { sound: b.traits.voice, loud: 0.7 });
    } else if (this.chance(0.5)) {
      this.call(b, { loud: 0.85 });
      this.start(b, 'honk', 0.85, 'happy');
    } else {
      this.say(b, 'heart', 1.3);
      this.emit('sound', b, { sound: b.traits.voice, loud: 0.6 });
      this.start(b, 'happy', 1.3);
    }
  }

  throwBread(displayId) {
    const display = this.world.open.find((d) => d.id === displayId) ?? this.world.open[0];
    if (!display) return false;
    const size = 90 * this.settings.size;
    const r = this.world.standing(display, size);
    const cx = r.x + r.width * this.between(0.25, 0.75);
    const cy = r.y + r.height * this.between(0.35, 0.8);
    const count = 5 + Math.floor(this.rng() * 3);
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * TAU + this.rng() * 0.8;
      const far = this.between(24, 95) * Math.sqrt(this.settings.size);
      this.crumbs.push({
        id: this.nextId++, kind: Math.floor(this.rng() * 3), spin: this.rng() * 360,
        x: clamp(cx + Math.cos(a) * far, r.x, r.x + r.width),
        y: clamp(cy + Math.sin(a) * far * GROUND, r.y, r.y + r.height),
        born: this.time, ready: this.time + 0.55 + i * 0.05,
      });
    }
    this.crumbs = this.crumbs.slice(-24);
    this.emit('crumbs', null);
    return true;
  }

  // ----------------------------------------------------------------- choices

  decide(b) {
    const here = this.world.displayAt(b.x, b.y);
    if (b.dismissed) return this.leave(b);
    if (!here) {
      const p = this.world.nearest(b.x, b.y, this.sizeOf(b));
      return p ? this.walkTo(b, p, p.display, { pace: 90 }) || this.leave(b) : this.leave(b);
    }
    if (here.blocked) return this.clearOut(b, here);
    if (this.seekCrumb(b)) return true;

    if (this.away && this.time >= b.napAt) {
      this.start(b, 'sleep');
      return true;
    }

    const others = this.birds.filter((o) => o !== b && ['walk', 'idle', 'rest', 'preen'].includes(o.mode) && this.world.displayAt(o.x, o.y));
    const near = others.filter((o) => Math.hypot(o.x - b.x, (o.y - b.y) / GROUND) < 420 * this.settings.size);
    const parent = b.traits.small ? others.filter((o) => !o.traits.small)[0] : null;
    const calls = this.time > this.quietUntil;
    const chaseOk = this.settings.chase && this.time > this.nextChase && !this.away && this.cursor.still < 25
      && this.world.displayAt(this.cursor.x, this.cursor.y)?.id === here.id;

    const options = [
      [parent ? 14 : 46, () => this.wander(b, here)],
      [22, () => this.start(b, 'idle', this.between(1.5, 5))],
      [9, () => this.start(b, 'preen', this.between(2.2, 4.5))],
      [6, () => this.start(b, 'rest', this.between(5, 12))],
      [3, () => this.wander(b, here, 170)],
      [parent ? 40 : near.length ? 6 : 0, () => this.follow(b, parent ?? near[Math.floor(this.rng() * near.length)])],
      [near.length && calls ? 7 : 0, () => this.meet(b, near[Math.floor(this.rng() * near.length)])],
      [calls ? 9 : 0, () => {
        this.quietUntil = this.time + this.between(45, 130);
        this.call(b, { loud: 0.7 });
        this.start(b, 'honk', 0.85);
      }],
      [chaseOk ? 13 : 0, () => {
        this.nextChase = this.time + this.between(70, 170);
        this.start(b, 'chase', 6);
        this.say(b, 'surprise', 0.8);
      }],
    ];
    let roll = this.rng() * options.reduce((sum, o) => sum + o[0], 0);
    for (const [weight, act] of options) {
      roll -= weight;
      if (weight > 0 && roll <= 0) {
        act();
        return true;
      }
    }
    this.wander(b, here);
    return true;
  }

  wander(b, here, pace) {
    const size = this.sizeOf(b);
    const elsewhere = this.world.open.filter((d) => d.id !== here.id);
    if (elsewhere.length && this.chance(0.16)) {
      const d = elsewhere[Math.floor(this.rng() * elsewhere.length)];
      if (this.walkTo(b, this.world.randomSpot(d, size, this.rng), d, { pace: pace ?? 72 })) return;
    }
    // Mostly short strolls, now and then a long one.
    const r = this.world.standing(here, size);
    const far = this.chance(0.25) ? this.between(400, 900) : this.between(110, 380);
    let best = null;
    for (let i = 0; i < 6; i += 1) {
      const a = this.rng() * TAU;
      const p = {
        x: clamp(b.x + Math.cos(a) * far, r.x, r.x + r.width),
        y: clamp(b.y + Math.sin(a) * far * GROUND, r.y, r.y + r.height),
      };
      const c = this.cursorSpot(b);
      const blocked = this.cursor.still > 1 && Math.hypot(p.x - c.x, (p.y - c.y) / GROUND) < this.clearance(b) * 1.2;
      const score = Math.min(Math.hypot(p.x - b.x, p.y - b.y), far) - (blocked ? 2000 : 0);
      if (!best || score > best.score) best = { ...p, score };
    }
    this.walkTo(b, { x: best.x, y: best.y }, here, { pace });
  }

  follow(b, friend) {
    const here = this.world.displayAt(friend.x, friend.y);
    if (!here || here.blocked) return this.start(b, 'idle', 1);
    const gap = (b.traits.girth + friend.traits.girth) * this.settings.size * 0.95;
    const p = this.behind(friend, gap);
    if (!this.walkTo(b, p, here, { pace: b.traits.small ? 82 : 62 })) return this.start(b, 'idle', 1);
    b.friend = { id: friend.id, gap, until: this.time + this.between(6, 14), greet: false };
    return true;
  }

  meet(b, friend) {
    const here = this.world.displayAt(friend.x, friend.y);
    if (!here || here.blocked) return this.start(b, 'idle', 1);
    const gap = (b.traits.reach + friend.traits.reach) * this.settings.size * 1.05;
    const side = b.x < friend.x ? -1 : 1;
    this.quietUntil = this.time + this.between(45, 130);
    if (!this.walkTo(b, this.world.nearest(friend.x + side * gap, friend.y, this.sizeOf(b)), here, { pace: 70 })) return false;
    b.friend = { id: friend.id, gap, until: this.time + 9, greet: true };
    return true;
  }

  behind(friend, gap) {
    const p = this.world.nearest(friend.x - Math.cos(friend.heading) * gap, friend.y - Math.sin(friend.heading) * gap * GROUND, 60);
    return p ?? { x: friend.x, y: friend.y };
  }

  seekCrumb(b) {
    if (!this.crumbs.length || b.dismissed) return false;
    const claimed = new Set(this.birds.filter((o) => o !== b && o.crumb).map((o) => o.crumb));
    let best = null;
    for (const c of this.crumbs) {
      if (claimed.has(c.id) || this.world.displayAt(c.x, c.y)?.blocked) continue;
      const d = Math.hypot(c.x - b.x, (c.y - b.y) / GROUND);
      if (!best || d < best.d) best = { c, d };
    }
    if (!best) return false;
    const { c } = best;
    const display = this.world.displayAt(c.x, c.y);
    if (!display || !this.walkTo(b, { x: c.x, y: c.y }, display, { pace: this.between(175, 225) })) return false;
    b.crumb = c.id;
    return true;
  }

  // -------------------------------------------------------------------- time

  tick(dt, { cursor, idle = 0 } = {}) {
    const step = Math.min(dt, 0.1);
    this.time += step;
    if (cursor) {
      const moved = Math.hypot(cursor.x - this.cursor.x, cursor.y - this.cursor.y);
      this.cursor.still = moved > 1 ? 0 : this.cursor.still + step;
      this.cursor.moved = moved;
      this.cursor.x = cursor.x;
      this.cursor.y = cursor.y;
    }

    const away = idle > NAP_AFTER;
    if (away !== this.away) {
      this.away = away;
      for (const b of this.birds) {
        if (away) b.napAt = this.time + this.between(0, 14);
        else b.wakeAt = this.time + this.between(0.2, 2.2);
      }
    }

    const before = this.crumbs.length;
    this.crumbs = this.crumbs.filter((c) => this.time - c.born < CRUMB_LIFE);
    if (this.crumbs.length !== before) this.emit('crumbs', null);

    for (const b of this.birds) this.updateTouch(b);
    if (this.hovered) this.pointed = { id: this.hovered.id, at: this.time };
    for (const b of this.birds) this.updateBird(b, step);
    if (this.birds.some((b) => b.dismissed && b.mode === 'gone')) {
      this.birds = this.birds.filter((b) => !(b.dismissed && b.mode === 'gone'));
    }
  }

  /**
   * A bird only becomes clickable when you move the mouse onto it. If it walks
   * under a resting cursor, clicks still go to whatever is behind it.
   */
  updateTouch(b) {
    const on = this.touches(b, this.cursor.x, this.cursor.y);
    if (!on) {
      b.touching = false;
      b.shy = false;
      return;
    }
    if (!b.touching) {
      b.touching = true;
      b.shy = this.cursor.still > 0.12;
      b.shyFrom = { x: this.cursor.x, y: this.cursor.y };
    } else if (b.shy && Math.hypot(this.cursor.x - b.shyFrom.x, this.cursor.y - b.shyFrom.y) > 14) {
      b.shy = false;
    }
  }

  updateBird(b, dt) {
    b.t += dt;
    if (b.emote && this.time > b.emote.until) b.emote = null;
    if (b.grab) this.carry(b, dt);
    b.look = this.attention(b);

    switch (b.mode) {
      case 'gone':
        if (b.t >= b.until && !b.dismissed) this.enter(b);
        return;
      case 'held':
        return;
      case 'fall':
        this.drop(b, dt);
        return;
      case 'chase':
        this.chase(b, dt);
        return;
      case 'sleep':
        b.speed = 0;
        if (!this.away && this.time > b.wakeAt) {
          this.start(b, 'idle', this.between(1, 2.5));
        } else if (this.crumbs.length && !this.away) {
          this.start(b, 'idle', 0.3);
        }
        return;
      case 'eat':
        b.speed = 0;
        if (b.t >= b.until) this.finishCrumb(b);
        return;
      default:
        break;
    }

    if (b.mode === 'greet') b.heading += clamp(turnTo(b.heading, b.facing), -5 * dt, 5 * dt);

    // Bread beats almost everything else.
    if (this.crumbs.length && !b.crumb && !b.arriving && ['walk', 'idle', 'rest', 'preen'].includes(b.mode)
      && b.t > 0.25 && this.crumbs.some((c) => this.time > c.ready)) this.seekCrumb(b);

    if (b.path.length) {
      this.walk(b, dt);
      return;
    }
    b.speed = Math.max(0, b.speed - 400 * dt);
    if (b.t >= b.until) {
      const { next } = b;
      b.next = null;
      if (next === 'happy') {
        this.say(b, 'heart', 1.1);
        this.start(b, 'happy', 1.1);
      } else if (next === 'dash') {
        const here = this.world.displayAt(b.x, b.y);
        if (here && !here.blocked) this.wander(b, here, 235);
        else this.decide(b);
      } else {
        this.decide(b);
      }
    }
  }

  /** Which way the bird is looking, as [turn, tilt] relative to its body. */
  attention(b) {
    const c = this.cursor;
    const dx = c.x - b.x;
    const dy = c.y - (b.y - b.traits.height * RISE * this.settings.size * 0.7);
    const near = Math.hypot(dx, dy);
    const wants = ['happy', 'annoyed', 'honk'].includes(b.mode)
      || (['idle', 'rest', 'walk'].includes(b.mode) && near < 260 && c.still < 2.5);
    if (!wants || near > 900) return null;
    return [clamp(turnTo(b.heading, bearing(dx, dy)), -1.6, 1.6), clamp(-dy / 700, -0.3, 0.4)];
  }

  walk(b, dt) {
    const k = this.settings.size;
    if (b.friend) {
      const friend = this.birds.find((o) => o.id === b.friend.id);
      const gone = !friend || ['gone', 'leave', 'held', 'fall'].includes(friend.mode);
      if (gone || this.time > b.friend.until) {
        b.friend = null;
      } else if (b.path.length === 1 && !b.friend.greet) {
        b.path[0] = this.behind(friend, b.friend.gap);
      }
    }

    // Pause politely while the mouse is on it, so it can be clicked or picked up.
    const wait = b.touching && !b.shy && b.mode === 'walk' && !b.crumb;
    const target = b.path[0];
    let dx = target.x - b.x;
    let dy = (target.y - b.y) / GROUND;
    const distance = Math.hypot(dx, dy);
    const last = b.path.length === 1;
    const reach = b.crumb && last ? b.traits.reach * k * 0.8 : last ? 7 : 26;

    if (distance <= reach) {
      b.path.shift();
      if (!b.path.length) this.arrive(b, target);
      return;
    }

    let go = [dx / distance, dy / distance];
    if (b.mode === 'walk' && !b.crumb) {
      for (const o of this.birds) {
        if (o === b || o.mode === 'gone' || o.id === b.friend?.id) continue;
        const gap = (b.traits.girth + o.traits.girth) * 0.55 * k;
        go = this.around(b, go, o.x, o.y, gap, gap * 1.8, target);
      }
      if (this.cursor.still > 0.3) {
        const c = this.cursorSpot(b);
        const clear = this.clearance(b);
        if (last && !b.arriving && Math.hypot(target.x - c.x, (target.y - c.y) / GROUND) < clear
          && Math.hypot(b.x - c.x, (b.y - c.y) / GROUND) < clear * 1.5) {
          this.arrive(b, target); // the cursor is resting right where it was going
          return;
        }
        go = this.around(b, go, c.x, c.y, clear, clear * 1.7, target);
      }
    }
    [dx, dy] = go;
    const wish = Math.atan2(dy, dx);
    const off = turnTo(b.heading, wish);
    const fast = b.pace > 140;
    const rate = (fast ? 7.5 : 3.6) * dt;
    b.heading += clamp(off, -rate, rate);

    let goal = wait ? 0 : b.pace * Math.sqrt(k) * Math.max(0, Math.cos(off)) ** 1.5;
    if (last && !b.arriving && b.mode !== 'leave') goal = Math.min(goal, 16 + distance * 2.4);
    b.speed += clamp(goal - b.speed, -520 * dt, (fast ? 520 : 190) * dt);
    this.advance(b, dt);
  }

  /** Where on the ground a bird would have to stand to be under the cursor. */
  cursorSpot(b) {
    return { x: this.cursor.x, y: this.cursor.y + (b.traits.tall / 2) * this.settings.size };
  }

  /** How far away it must stay, as ground distance, for the cursor to miss it. */
  clearance(b) {
    const k = this.settings.size;
    return Math.max(b.traits.girth * 1.4, (b.traits.tall / 2) / GROUND) * k + 26;
  }

  /** Bend a direction of travel so it slides round an obstacle. */
  around(b, go, x, y, inner, outer, target) {
    const ox = b.x - x;
    const oy = (b.y - y) / GROUND;
    const d = Math.hypot(ox, oy) || 1;
    const out = [ox / d, oy / d];
    if (d > outer || (go[0] * out[0] + go[1] * out[1] > 0.1 && d > inner)) return go;
    // Go round whichever side the destination is on.
    const tx = target.x - b.x;
    const ty = (target.y - b.y) / GROUND;
    const side = out[0] * ty - out[1] * tx >= 0 ? 1 : -1;
    const slide = [-out[1] * side, out[0] * side];
    const bend = clamp((outer - d) / (outer - inner), 0, 1);
    const push = d < inner ? 0.35 + (1.6 * (inner - d)) / inner : 0;
    const x2 = go[0] * (1 - bend) + slide[0] * bend + out[0] * push;
    const y2 = go[1] * (1 - bend) + slide[1] * bend + out[1] * push;
    const n = Math.hypot(x2, y2) || 1;
    return [x2 / n, y2 / n];
  }

  advance(b, dt) {
    const k = this.settings.size;
    const go = b.speed * dt;
    b.x += Math.cos(b.heading) * go;
    b.y += Math.sin(b.heading) * go * GROUND;
    // Quick birds take longer steps rather than blurring their legs.
    const stretch = 1 + clamp((b.speed / k - 90) / 200, 0, 0.7);
    b.phase += go / (b.traits.stride * k * stretch);
    const step = Math.floor(b.phase * 2);
    if (step !== b.step) {
      b.step = step;
      if (this.settings.footprints && b.traits.prints && b.speed > 8) {
        const side = step % 2 ? 1 : -1;
        const w = 7 * k * (b.traits.small ? 0.7 : 1);
        this.emit('print', b, {
          x: b.x - Math.sin(b.heading) * w * side, y: b.y + Math.cos(b.heading) * w * side * GROUND,
          heading: b.heading, size: (b.traits.small ? 0.62 : b.traits.mass < 0.9 ? 0.88 : 1) * k,
        });
      }
    }
  }

  arrive(b, target) {
    if (b.mode === 'leave') {
      b.speed = 0;
      this.start(b, 'gone', 1.5);
      return;
    }
    b.arriving = false;
    if (b.crumb) {
      const crumb = this.crumbs.find((c) => c.id === b.crumb);
      if (crumb && Math.hypot(crumb.x - target.x, crumb.y - target.y) < 2) {
        if (this.time < crumb.ready) {
          b.path = [target];
          b.speed = 0;
          return;
        }
        const id = b.crumb;
        this.start(b, 'eat', this.between(0.75, 1.15));
        b.crumb = id;
        b.speed = 0;
        return;
      }
    }
    if (b.friend?.greet) {
      const friend = this.birds.find((o) => o.id === b.friend.id);
      if (friend && ['idle', 'rest', 'preen', 'walk'].includes(friend.mode) && Math.hypot(friend.x - b.x, friend.y - b.y) < b.friend.gap * 2) {
        for (const [one, two] of [[b, friend], [friend, b]]) {
          one.facing = bearing(two.x - one.x, two.y - one.y);
          this.start(one, 'greet', 1.7);
        }
        this.call(b, { loud: 0.6 });
        this.say(friend, 'heart', 1.5);
        return;
      }
    }
    this.start(b, 'idle', this.between(0.6, 4));
  }

  finishCrumb(b) {
    const { crumb } = b;
    this.crumbs = this.crumbs.filter((c) => c.id !== crumb);
    this.emit('crumbs', b);
    this.emit('sound', b, { sound: 'munch', loud: 0.6 });
    b.crumb = null;
    if (this.seekCrumb(b)) return;
    this.say(b, 'heart', 1.4);
    this.start(b, 'happy', 1.2);
  }

  /** Run at the cursor, but always stop short of it. */
  chase(b, dt) {
    const k = this.settings.size;
    const c = this.cursor;
    const here = this.world.displayAt(b.x, b.y);
    const there = this.world.displayAt(c.x, c.y);
    const footY = c.y + b.traits.hold * k * 0.6;
    const dx = c.x - b.x;
    const dy = (footY - b.y) / GROUND;
    const distance = Math.hypot(dx, dy);
    if (!here || !there || here.id !== there.id || here.blocked || b.t > b.until || (b.touching && !b.shy)) {
      this.start(b, 'idle', 1);
      return;
    }
    const stop = (b.traits.reach + 46) * k;
    b.heading += clamp(turnTo(b.heading, Math.atan2(dy, dx)), -6 * dt, 6 * dt);
    if (distance <= stop) {
      b.speed = 0;
      this.quietUntil = Math.max(this.quietUntil, this.time + 40);
      this.call(b, { loud: 0.85 });
      this.start(b, 'honk', 0.9, this.chance(0.5) ? 'dash' : null);
      return;
    }
    const pace = Math.min(215 * Math.sqrt(k), 40 + (distance - stop) * 3);
    b.speed += clamp(pace - b.speed, -700 * dt, 420 * dt);
    this.advance(b, dt);
    const r = this.world.standing(here, this.sizeOf(b));
    b.x = clamp(b.x, r.x, r.x + r.width);
    b.y = clamp(b.y, r.y, r.y + r.height);
  }

  carry(b, dt) {
    const { grab, traits: t } = b;
    const c = this.cursor;
    const k = this.settings.size;
    if (!grab.lifted) {
      const moved = Math.hypot(c.x - grab.x, c.y - grab.y);
      if (moved < 6 && this.time - grab.at < 0.28) return;
      grab.lifted = true;
      this.start(b, 'held');
      this.say(b, 'surprise', 0.7);
      this.emit('sound', b, { sound: t.voice, loud: 0.7 });
    }
    const lift = 26;
    // Hang from just above the middle of the body.
    const tx = c.x;
    const ty = c.y + (lift * RISE + t.hold) * k;
    const pull = 1 - Math.exp(-26 * dt);
    const nx = b.x + (tx - b.x) * pull;
    const ny = b.y + (ty - b.y) * pull;
    grab.vx += ((nx - b.x) / dt - grab.vx) * 0.3;
    grab.vy += ((ny - b.y) / dt - grab.vy) * 0.3;
    b.x = nx;
    b.y = ny;
    b.z += (lift - b.z) * pull;
    b.speed = 0;
    if (Math.abs(grab.vx) > 60) {
      const face = grab.vx > 0 ? 0.35 : Math.PI - 0.35;
      b.heading += clamp(turnTo(b.heading, face), -5 * dt, 5 * dt);
    }
    const lean = clamp(grab.vx / 900, -0.7, 0.7);
    b.swing += (lean - b.swing) * Math.min(1, 9 * dt);
  }

  drop(b, dt) {
    const k = this.settings.size;
    b.vz -= 210 * dt; // flapping hard, so it floats down rather than plummets
    b.vz = Math.max(b.vz, -95);
    b.z += b.vz * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    const slow = Math.exp(-3.2 * dt);
    b.vx *= slow;
    b.vy *= slow;
    b.swing *= Math.exp(-6 * dt);
    const spot = this.world.nearest(b.x, b.y, this.sizeOf(b));
    if (spot) {
      const pull = 1 - Math.exp(-14 * dt);
      b.x += (spot.x - b.x) * pull;
      b.y += (spot.y - b.y) * pull;
    }
    if (b.z > 0) return;
    b.z = 0;
    b.swing = 0;
    if (spot) Object.assign(b, { x: spot.x, y: spot.y });
    this.emit('land', b, { size: k });
    this.start(b, 'land', 0.45);
    if (this.chance(0.45)) {
      b.next = 'dash';
    } else if (this.chance(0.4)) {
      this.say(b, 'cross', 1.3);
    }
  }

  /** Everything the overlay needs to draw one frame. */
  snapshot() {
    return this.birds.filter((b) => b.mode !== 'gone').map((b) => ({
      id: b.id, x: b.x, y: b.y, z: b.z, heading: b.heading, speed: b.speed / this.settings.size, phase: b.phase,
      mode: b.mode, t: b.t, look: b.look, swing: b.swing, seed: b.seed,
      emote: b.emote && { kind: b.emote.kind, text: b.emote.text, age: this.time - b.emote.from },
    }));
  }
}
