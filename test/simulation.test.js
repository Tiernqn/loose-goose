import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/main/simulation.js';
import { World, gateway } from '../src/main/world.js';
import { SPECIES } from '../src/shared/catalog.js';

// The same layout as a real two-monitor desk, with the left screen set lower.
const LEFT = { id: 1, bounds: { x: -1920, y: 88, width: 1920, height: 1080 }, workArea: { x: -1920, y: 88, width: 1920, height: 1040 } };
const MAIN = { id: 2, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const FAR = { x: 960, y: 5000 }; // a cursor that is out of the way
const DT = 1 / 60;

function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const flock = (...species) => species.map((s, i) => ({ id: `b${i}`, species: s }));

function make({ seed = 1, displays = [LEFT, MAIN], birds = flock('farm'), settings } = {}) {
  const sim = new Simulation({ displays, settings, rng: seeded(seed) });
  sim.setFlock(birds);
  return sim;
}

function run(sim, seconds, each, input = {}) {
  for (let i = 0; i < seconds / DT; i += 1) {
    sim.tick(DT, { cursor: FAR, ...(typeof input === 'function' ? input(i * DT) : input) });
    if (each?.(sim, i * DT) === 'stop') return true;
  }
  return false;
}

const until = (sim, seconds, check, input) => run(sim, seconds, (s) => (check(s) ? 'stop' : undefined), input);

/** Settle one bird somewhere known, doing nothing. */
function place(sim, x, y, i = 0) {
  const b = sim.birds[i];
  Object.assign(b, { x, y, z: 0, speed: 0, heading: 0 });
  sim.start(b, 'idle', 999);
  return b;
}

test('screens side by side share a walkable edge', () => {
  const g = gateway(LEFT, MAIN);
  assert.equal(g.axis, 'x');
  assert.deepEqual([g.from, g.to], [88, 1080]);
  const far = { ...MAIN, id: 3, bounds: { ...MAIN.bounds, x: 4000 } };
  assert.equal(gateway(MAIN, far), null);
  assert.equal(new World([LEFT, MAIN, far]).route(MAIN, { x: 4100, y: 500 }, far), null);
});

for (const seed of [1, 2, 3, 4, 5, 6]) {
  test(`five birds behave for ten minutes (seed ${seed})`, () => {
    const names = Object.keys(SPECIES);
    const sim = make({ seed, birds: flock(...[0, 1, 2, 3, 4].map((i) => names[(seed * 2 + i) % names.length])) });
    const seen = new Set();
    const screens = new Set();
    let stuck = 0;
    run(sim, 600, (s, t) => {
      for (const b of s.birds) {
        assert.ok([b.x, b.y, b.z, b.heading, b.speed, b.phase].every(Number.isFinite), `${b.species} has a broken position`);
        assert.ok(b.speed >= 0 && b.speed < 420, `${b.species} moved at ${b.speed}`);
        seen.add(b.mode);
        if (b.mode === 'gone' || b.arriving) continue;
        const here = s.world.displayAt(b.x, b.y);
        assert.ok(here, `${b.species} left the desktop at ${Math.round(b.x)},${Math.round(b.y)} while ${b.mode}`);
        screens.add(here.id);
        if (b.mode === 'walk' && b.t > 60) stuck += 1;
      }
      if (t > 20) assert.equal(s.birds.filter((b) => b.mode === 'gone').length, 0);
    });
    assert.equal(stuck, 0, 'a bird walked for over a minute without arriving');
    assert.deepEqual([...screens].sort(), [1, 2], 'birds should use both screens');
    for (const mode of ['walk', 'idle', 'preen', 'honk']) assert.ok(seen.has(mode), `never saw ${mode}`);
  });
}

test('honks nobody asked for stay rare', () => {
  let honks = 0;
  for (const seed of [1, 2, 3]) {
    const sim = make({ seed, birds: flock('farm', 'canada', 'mallard') });
    run(sim, 600);
    honks += sim.drain().filter((e) => e.type === 'sound').length;
  }
  assert.ok(honks >= 3 && honks <= 45, `${honks} honks in 30 minutes`);
});

test('a bird that walks under a resting cursor does not take clicks', () => {
  const sim = make();
  const b = place(sim, 600, 600);
  run(sim, 1);
  // The cursor rests at one spot and the bird is moved onto it.
  const rest = { cursor: { x: 1000, y: 560 } };
  run(sim, 1, null, rest);
  b.x = 1000;
  run(sim, 0.5, null, rest);
  assert.ok(sim.touches(b, 1000, 560));
  assert.equal(sim.hovered, null);
  assert.equal(sim.press(), false);
});

test('birds do not come to rest on top of a still cursor', () => {
  let covered = 0;
  let total = 0;
  for (const seed of [1, 2, 3, 4]) {
    const sim = make({ seed, displays: [MAIN], birds: flock('farm', 'mallard'), settings: { chase: false } });
    const cursor = { x: 960, y: 520 };
    run(sim, 20, null, { cursor });
    run(sim, 300, (s) => {
      total += 1;
      if (s.birds.some((b) => s.touches(b, cursor.x, cursor.y))) covered += 1;
      assert.equal(s.hovered, null);
    }, { cursor });
  }
  assert.ok(covered / total < 0.005, `cursor covered ${((covered / total) * 100).toFixed(1)}% of the time`);
});

test('moving the mouse onto a bird makes it clickable, and a click gets a reaction', () => {
  const sim = make();
  const b = place(sim, 600, 600);
  const over = { x: 600, y: 560 };
  run(sim, 0.4, null, (t) => ({ cursor: { x: 300 + Math.min(1, t / 0.3) * 300, y: 560 } }));
  assert.equal(sim.hovered, b);
  assert.ok(sim.press());
  run(sim, 0.05, null, { cursor: over });
  sim.drain();
  sim.release();
  assert.ok(['happy', 'honk'].includes(b.mode));
  assert.ok(sim.drain().some((e) => e.type === 'sound'));
});

test('patting it too much annoys it', () => {
  const sim = make();
  const b = place(sim, 600, 600);
  for (let i = 0; i < 4; i += 1) {
    sim.pat(b);
    run(sim, 0.2);
  }
  assert.equal(b.mode, 'annoyed');
  assert.ok(until(sim, 4, () => b.mode === 'walk' && b.speed > 120), 'it should storm off');
});

test('picking up, carrying to the other screen and dropping', () => {
  const sim = make();
  const b = place(sim, 600, 600);
  run(sim, 0.4, null, (t) => ({ cursor: { x: 300 + Math.min(1, t / 0.3) * 300, y: 560 } }));
  assert.ok(sim.press());
  run(sim, 1, null, (t) => ({ cursor: { x: 600 - t * 1500, y: 560 } }));
  assert.equal(b.mode, 'held');
  assert.ok(b.x < -700 && b.z > 15);
  sim.release();
  assert.equal(b.mode, 'fall');
  assert.ok(until(sim, 3, () => b.mode === 'land'));
  assert.equal(b.z, 0);
  assert.equal(sim.world.displayAt(b.x, b.y).id, LEFT.id);
});

test('dropping a bird off the edge puts it back on the desktop', () => {
  const sim = make({ displays: [MAIN] });
  const b = place(sim, 600, 600);
  Object.assign(b, { x: 2400, y: 1500, z: 30, vx: 900, vy: 900 });
  sim.start(b, 'fall');
  assert.ok(until(sim, 4, () => b.mode === 'land'));
  assert.ok(sim.world.displayAt(b.x, b.y));
});

test('bread gets eaten, and only by one bird each', () => {
  for (const seed of [1, 2, 3]) {
    const sim = make({ seed, birds: flock('farm', 'mallard', 'duckling', 'rubber', 'ghost') });
    run(sim, 15);
    assert.ok(sim.throwBread(MAIN.id));
    assert.ok(sim.crumbs.length >= 5);
    assert.ok(until(sim, 45, (s) => {
      const targets = s.birds.map((b) => b.crumb).filter(Boolean);
      assert.equal(new Set(targets).size, targets.length);
      return s.crumbs.length === 0;
    }), `${sim.crumbs.length} crumbs left (seed ${seed})`);
  }
});

test('they nap when you are away and wake when you are back', () => {
  const sim = make({ birds: flock('farm', 'mallard', 'duckling') });
  run(sim, 15);
  run(sim, 60, null, { idle: 200 });
  assert.deepEqual(sim.birds.map((b) => b.mode), ['sleep', 'sleep', 'sleep']);
  run(sim, 4, null, { idle: 0 });
  assert.ok(sim.birds.every((b) => b.mode !== 'sleep'));
});

test('a fullscreen app on one screen sends birds to the other', () => {
  for (const seed of [1, 2, 3, 4]) {
    const sim = make({ seed, birds: flock('farm', 'canada', 'duckling', 'golden', 'mandarin') });
    run(sim, 20);
    sim.setDisplays([LEFT, { ...MAIN, blocked: true }]);
    run(sim, 14);
    run(sim, 60, (s) => {
      for (const b of s.birds) assert.notEqual(s.world.displayAt(b.x, b.y)?.id, MAIN.id, `${b.species} is on the fullscreen app (${b.mode}, seed ${seed})`);
    });
  }
});

test('with only one screen they leave, then come back', () => {
  const sim = make({ displays: [MAIN], birds: flock('farm', 'mallard') });
  run(sim, 15);
  sim.setDisplays([{ ...MAIN, blocked: true }]);
  assert.ok(until(sim, 8, (s) => s.birds.every((b) => b.mode === 'gone')), 'should be gone within eight seconds');
  run(sim, 10);
  assert.ok(sim.birds.every((b) => b.mode === 'gone'));
  sim.setDisplays([MAIN]);
  assert.ok(until(sim, 12, (s) => s.birds.every((b) => b.mode !== 'gone' && !b.arriving)), 'should walk back in');
});

test('unplugging a screen brings its birds back', () => {
  const sim = make({ birds: flock('farm') });
  const b = place(sim, -1500, 700);
  sim.setDisplays([MAIN]);
  assert.equal(sim.world.displayAt(b.x, b.y).id, MAIN.id);
});

test('changing the flock keeps birds in place, and removed birds walk off', () => {
  const sim = make({ birds: flock('farm', 'mallard') });
  run(sim, 15);
  const { x } = sim.birds[0];
  sim.setFlock([{ id: 'b0', species: 'ghost' }]);
  assert.equal(sim.birds[0].x, x);
  assert.equal(sim.birds[0].species, 'ghost');
  assert.ok(until(sim, 12, (s) => s.birds.length === 1));
  sim.setFlock(Array.from({ length: 9 }, (_, i) => ({ id: `n${i}`, species: 'farm' })));
  assert.equal(sim.birds.filter((b) => !b.dismissed).length, 5);
});

test('it chases the cursor but always stops short of it', () => {
  const sim = make({ displays: [MAIN] });
  const b = place(sim, 300, 800);
  sim.start(b, 'chase', 6);
  let closest = Infinity;
  const cursor = { x: 1200, y: 500 };
  assert.ok(until(sim, 8, (s) => {
    closest = Math.min(closest, Math.hypot(b.x - cursor.x, b.y - cursor.y));
    assert.equal(s.touches(b, cursor.x, cursor.y), false);
    return b.mode !== 'chase';
  }, { cursor }));
  assert.ok(closest < 260, `it only got within ${Math.round(closest)}`);
  assert.equal(b.mode, 'honk');
});

test('the chase and footprint switches are respected', () => {
  const sim = make({ settings: { chase: false, footprints: false } });
  run(sim, 400, (s) => assert.ok(s.birds.every((b) => b.mode !== 'chase')), (t) => ({ cursor: { x: 900 + Math.sin(t) * 300, y: 500 } }));
  assert.equal(sim.drain().filter((e) => e.type === 'print').length, 0);
});

test('a strolling bird walks round a resting cursor, not through it', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const sim = make({ seed, displays: [MAIN] });
    const b = place(sim, 400, 700);
    const cursor = { x: 960, y: 655 + seed * 3 };
    run(sim, 1, null, { cursor });
    sim.walkTo(b, { x: 1500, y: 700 }, MAIN, { pace: 70 });
    assert.ok(until(sim, 40, (s) => {
      assert.equal(s.touches(b, cursor.x, cursor.y), false, `walked over the cursor (seed ${seed})`);
      return b.mode === 'idle';
    }, { cursor }));
    assert.ok(Math.hypot(b.x - 1500, b.y - 700) < 12, 'and still gets where it was going');
  }
});

test('a picture can be grabbed anywhere on it, whatever its shape or size', () => {
  for (const size of [0.6, 1, 1.8]) {
    for (const aspect of [0.2, 0.5, 1, 1.2, 3, 6]) {
      const sim = make({ birds: [{ id: 'p', species: 'picture:x', aspect }], settings: { size } });
      const b = place(sim, 700, 700);
      const { wide, tall } = b.traits.box;
      for (const fx of [-0.5, 0, 0.5]) {
        for (const fy of [0, 0.5, 1]) {
          assert.ok(sim.touches(b, 700 + fx * wide * size, 700 - fy * tall * size), `${aspect} at ${size}: ${fx},${fy}`);
        }
      }
      assert.equal(sim.touches(b, 700 + (wide / 2 + 20) * size + 12, 700 - (tall / 2) * size), false, 'but not beside it');
    }
  }
});

test('pictures keep clear of a resting cursor too', () => {
  for (const aspect of [0.4, 1.2, 4]) {
    const sim = make({ displays: [MAIN], birds: [{ id: 'p', species: 'picture:x', aspect }] });
    const b = place(sim, 400, 700);
    const cursor = { x: 960, y: 660 };
    run(sim, 1, null, { cursor });
    sim.walkTo(b, { x: 1500, y: 700 }, MAIN, { pace: 70 });
    assert.ok(until(sim, 40, (s) => {
      assert.equal(s.touches(b, cursor.x, cursor.y), false, `picture shaped ${aspect} covered the cursor`);
      return b.mode === 'idle';
    }, { cursor }));
  }
});

test('a bird is still picked up when a quick hand has already moved past it', () => {
  const sim = make({ birds: [{ id: 'p', species: 'picture:x', aspect: 0.3 }], settings: { size: 0.6 } });
  const b = place(sim, 700, 700);
  run(sim, 0.1, null, { cursor: { x: 640, y: 690 } });
  run(sim, 0.05, null, { cursor: { x: 700, y: 690 } });
  assert.equal(sim.hovered, b);
  run(sim, 0.04, null, { cursor: { x: 760, y: 690 } }); // gone before the press is heard
  assert.equal(sim.hovered, null);
  assert.equal(sim.press({ x: 700, y: 690 }), true);
  run(sim, 0.3, null, { cursor: { x: 900, y: 600 } });
  assert.equal(b.mode, 'held');
  assert.ok(Math.abs(b.x - 900) < 30, 'and it follows the mouse');
  sim.release();
  assert.equal(b.mode, 'fall');
  assert.equal(sim.press({ x: b.x, y: b.y - (b.z * 0.81 + 20) * 0.6 }), true, 'it can be caught again on the way down');
  run(sim, 0.1, null, { cursor: { x: 900, y: 600 } });
  assert.equal(b.mode, 'held');
});

test('a press on empty desktop picks nothing up', () => {
  const sim = make({ birds: [{ id: 'p', species: 'picture:x', aspect: 1 }] });
  place(sim, 700, 700);
  run(sim, 1, null, { cursor: { x: 200, y: 200 } });
  assert.equal(sim.press({ x: 200, y: 200 }), false);
});
