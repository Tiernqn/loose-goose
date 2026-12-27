import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const click = (win, js) => win.webContents.executeJavaScript(js);
const cast = [
  ['farm', 'bold', 'none'], ['mallard', 'soft', 'scarf'], ['duckling', 'bold', 'party'], ['canada', 'pixel', 'none'], ['ghost', 'bold', 'none'],
].map(([species, style, outfit], i) => ({ id: `t${i}`, species, style, outfit }));

/** Swap the real cursor for one the test controls. */
function fakeCursor(screen, at) {
  const c = { ...at };
  screen.getCursorScreenPoint = () => ({ ...c });
  return c;
}
const put = (goose, i, x, y, mode = 'idle') => {
  const b = goose.sim.birds[i];
  Object.assign(b, { x, y, z: 0, speed: 0, heading: 0.3 });
  goose.sim.start(b, mode, 999);
  return b;
};
const expect = (ok, what) => {
  if (!ok) throw new Error(`Expected: ${what}`);
  console.log('ok  ', what);
};

export const scenarios = {
  async settings({ goose, wait, shoot }) {
    goose.start();
    const win = goose.openSettings();
    await wait(1500);
    await shoot(win, 'settings-first');
    await click(win, `document.querySelector('[name=species][value=mallard]').click()`);
    await wait(250);
    for (let i = 0; i < 4; i += 1) {
      await click(win, `document.querySelector('.slot.add').click()`);
      await wait(250);
    }
    await click(win, `document.querySelector('[name=outfit][value=tophat]').click()`);
    await wait(200);
    await click(win, `document.querySelector('[name=style][value=soft]').click()`);
    await wait(700);
    await shoot(win, 'settings-flock');
    expect(goose.settings.flock.length === 5, 'five birds in the flock');
    expect(goose.settings.flock[4].style === 'soft' && goose.settings.flock[4].outfit === 'tophat', 'the last bird has its style and hat');
    win.setSize(780, 560);
    await wait(500);
    await shoot(win, 'settings-small');
  },

  // Everything about the see-through window, using a pretend cursor.
  async desktop({ goose, screen, wait, shoot }) {
    const koffi = createRequire(import.meta.url)('koffi');
    const user32 = koffi.load('user32.dll');
    const POINT = koffi.struct('TestPoint', { x: 'long', y: 'long' });
    const WindowFromPoint = user32.func('__stdcall', 'WindowFromPoint', 'intptr', [POINT]);
    const GetForegroundWindow = user32.func('intptr __stdcall GetForegroundWindow()');
    goose.store.update({ welcomed: true, sound: false, flock: cast });
    goose.sim.setFlock(cast);
    const cursor = fakeCursor(screen, { x: 40, y: 40 });
    const front = GetForegroundWindow();
    goose.start();
    await wait(3500);
    const main = goose.overlays.get(screen.getPrimaryDisplay().id);
    const b = main.display.bounds;
    const spots = [[500, 600], [760, 700], [950, 560], [1150, 720], [1380, 600]];
    spots.forEach(([x, y], i) => put(goose, i, b.x + x, b.y + y));
    await wait(700);
    const hwnd = Number(main.win.getNativeWindowHandle().readBigInt64LE());
    // The hit may be on a child window, so always compare the outermost one.
    const GetAncestor = user32.func('intptr __stdcall GetAncestor(intptr hwnd, uint32 flags)');
    const under = (x, y) => Number(GetAncestor(WindowFromPoint(screen.dipToScreenPoint({ x, y })), 2));
    expect(Number(GetForegroundWindow()) !== hwnd, `the overlay never takes focus${Number(GetForegroundWindow()) === Number(front) ? '' : ' (the front window changed by itself)'}`);
    expect(under(b.x + 1700, b.y + 200) !== hwnd, 'clicks pass through empty desktop');
    expect(under(b.x + 500, b.y + 560) !== hwnd, 'clicks pass through a bird the cursor is not on');
    await shoot(main.win, 'desktop', { x: 380, y: 420, width: 1140, height: 340 });

    for (let i = 0; i <= 10; i += 1) {
      Object.assign(cursor, { x: b.x + 300 + i * 20, y: b.y + 560 });
      await wait(18);
    }
    await wait(60);
    expect(goose.sim.hovered?.id === 't0' && main.live, 'moving onto the goose makes it clickable');
    expect(under(b.x + 500, b.y + 560) === hwnd, 'a click there reaches the goose');
    const mouse = (type, x, y) => main.win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, modifiers: type === 'mouseUp' ? [] : ['leftButtonDown'] });
    mouse('mouseDown', 500, 560);
    await wait(80);
    mouse('mouseUp', 500, 560);
    await wait(120);
    expect(['happy', 'honk'].includes(goose.sim.birds[0].mode), 'clicking gets a reaction');
    await wait(200);
    await shoot(main.win, 'clicked', { x: 380, y: 420, width: 380, height: 260 });
    mouse('mouseDown', 500, 560);
    for (let i = 0; i <= 20; i += 1) {
      Object.assign(cursor, { x: b.x + 500 + i * 15, y: b.y + 560 - i * 12 });
      mouse('mouseMove', 500 + i * 15, 560 - i * 12);
      await wait(18);
    }
    expect(goose.sim.birds[0].mode === 'held', 'dragging picks it up');
    await wait(150);
    await shoot(main.win, 'held', { x: 640, y: 180, width: 380, height: 260 });
    mouse('mouseUp', 800, 320);
    await wait(100);
    expect(goose.sim.birds[0].mode === 'fall', 'letting go drops it');
    Object.assign(cursor, { x: b.x + 40, y: b.y + 40 });
    await wait(900);
    expect(goose.sim.birds[0].z === 0, 'it lands');
    expect(under(b.x + 800, b.y + 320) !== hwnd, 'and clicks pass through again');

    goose.bread();
    await wait(2600);
    const spot = goose.sim.crumbs[0] ?? goose.sim.birds[0];
    const o = goose.overlays.get(goose.sim.world.displayAt(spot.x, spot.y).id);
    await shoot(o.win, 'bread', { x: Math.max(0, Math.round(spot.x - o.display.bounds.x - 320)), y: Math.max(0, Math.round(spot.y - o.display.bounds.y - 220)), width: 640, height: 360 });
    expect(goose.sim.birds.some((q) => q.crumb || q.mode === 'eat'), 'birds go for the bread');
  },

  // Importing a picture, then listening to every sound by measuring it.
  async extras({ goose, screen, wait, shoot, out }) {
    const { nativeImage } = await import('electron');
    const fs = await import('node:fs');
    const w = 900;
    const h = 700;
    const px = Buffer.alloc(w * h * 4);
    for (let y = 200; y < 600; y += 1) for (let x = 300; x < 800; x += 1) if (((x - 550) / 250) ** 2 + ((y - 400) / 200) ** 2 < 1) px.set([60, x > 650 ? 140 : 90, 230, 255], (y * w + x) * 4);
    const file = `${out}/My blob.png`;
    fs.writeFileSync(file, nativeImage.createFromBitmap(px, { width: w, height: h }).toPNG());
    fs.writeFileSync(`${out}/fake.png`, 'not a picture');
    const p = goose.shelf.add(file);
    const saved = nativeImage.createFromPath(goose.shelf.file(p.id)).getSize();
    expect(p.name === 'My blob' && Math.abs(saved.width / saved.height - 1.25) < 0.03 && saved.width < 260, `empty edges are trimmed (${saved.width}x${saved.height})`);
    let message = '';
    try { goose.shelf.add(`${out}/fake.png`); } catch (e) { message = e.message; }
    expect(/couldn't be opened/.test(message), 'a broken file gets a clear message');
    goose.store.update({ welcomed: true, sound: false, pictures: [p], flock: [{ id: 'p', species: `picture:${p.id}`, style: 'bold', outfit: 'none' }] });
    goose.sim.setFlock(goose.settings.flock);
    fakeCursor(screen, { x: 40, y: 40 });
    goose.start();
    const win = goose.openSettings();
    await wait(1800);
    await shoot(win, 'picture');
    goose.change({ pictures: [] });
    expect(goose.settings.flock[0].species === 'farm', 'deleting a picture turns its bird back into a goose');
    const report = await click(win, `(async () => {
      const { SOUND_NAMES, playSound } = await import('../render/sounds.js');
      const lines = [];
      for (const name of SOUND_NAMES) {
        const ctx = new OfflineAudioContext(2, 44100 * 2, 44100);
        playSound(ctx, name, { level: 0.4 });
        const d = (await ctx.startRendering()).getChannelData(0);
        let peak = 0, end = 0, sum = 0;
        for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); peak = Math.max(peak, v); sum += v * v; if (v > 0.004) end = i; }
        let best = 0, pitch = 0;
        for (let f = 100; f < 5000; f *= 1.03) { let re = 0, im = 0; for (let i = 0; i < 22050; i += 2) { re += d[i] * Math.cos(6.28318 * f * i / 44100); im += d[i] * Math.sin(6.28318 * f * i / 44100); } const m = Math.hypot(re, im); if (m > best) { best = m; pitch = f; } }
        lines.push(name.padEnd(7) + ' peak ' + peak.toFixed(2) + '  lasts ' + (end / 44100).toFixed(2) + 's  strongest around ' + Math.round(pitch) + ' Hz' + (d.some(Number.isNaN) ? '  BROKEN' : ''));
      }
      return lines.join(String.fromCharCode(10));
    })()`);
    console.log(report);
  },

  async speed({ goose, app, screen, wait }) {
    goose.store.update({ welcomed: true, sound: false, flock: cast });
    goose.sim.setFlock(cast);
    fakeCursor(screen, { x: 40, y: 40 });
    goose.start();
    await wait(4000);
    app.getAppMetrics();
    let ticks = 0;
    const tick = goose.sim.tick.bind(goose.sim);
    goose.sim.tick = (...a) => { ticks += 1; return tick(...a); };
    const counts = await Promise.all([...goose.overlays.values()].map((o) => {
      const seconds = 12;
      return click(o.win, `new Promise((done) => { let n = 0, worst = 0, last = performance.now(); const end = last + ${seconds * 1000}; const f = (t) => { n++; worst = Math.max(worst, t - last); last = t; t < end ? requestAnimationFrame(f) : done([Math.round(n / ${seconds}), Math.round(worst)]); }; requestAnimationFrame(f); })`);
    }));
    const m = app.getAppMetrics();
    console.log('simulation steps per second', Math.round(ticks / 12));
    console.log('overlay frames per second, worst gap in ms', JSON.stringify(counts));
    for (const p of m) console.log(p.type.padEnd(8), `${p.cpu.percentCPUUsage.toFixed(1)}% cpu`, `${Math.round(p.memory.workingSetSize / 1024)} MB`);
    console.log('total cpu', `${m.reduce((s, p) => s + p.cpu.percentCPUUsage, 0).toFixed(1)}%`);
  },

  // Covers the second screen for a few seconds with another program's window.
  async fullscreen({ goose, screen, wait }) {
    goose.store.update({ welcomed: true, sound: false, flock: cast });
    goose.sim.setFlock(cast);
    fakeCursor(screen, { x: 40, y: 40 });
    goose.start();
    await wait(3500);
    const target = screen.getAllDisplays().find((d) => d.id !== screen.getPrimaryDisplay().id) ?? screen.getPrimaryDisplay();
    const b = target.bounds;
    goose.sim.birds.forEach((q, i) => put(goose, i, b.x + 400 + i * 250, b.y + 600));
    const p = screen.dipToScreenRect(null, b);
    const script = `Add-Type -AssemblyName System.Windows.Forms
$c = Add-Type -PassThru -ReferencedAssemblies System.Windows.Forms -TypeDefinition 'public class Quiet : System.Windows.Forms.Form { protected override bool ShowWithoutActivation { get { return true; } } }'
$f = New-Object Quiet; $f.FormBorderStyle = 'None'; $f.StartPosition = 'Manual'; $f.ShowInTaskbar = $false; $f.BackColor = 'Black'
$f.SetBounds(${p.x}, ${p.y}, ${p.width}, ${p.height})
$t = New-Object System.Windows.Forms.Timer; $t.Interval = 7000; $t.add_Tick({ $f.Close() }); $t.Start(); [System.Windows.Forms.Application]::Run($f)`;
    const child = spawn('powershell.exe', ['-NoProfile', '-Command', script], { windowsHide: true, stdio: 'ignore' });
    const ended = new Promise((r) => child.on('exit', r));
    const until = async (check, ms) => {
      const end = Date.now() + ms;
      while (Date.now() < end && !check()) await wait(50);
      return check();
    };
    expect(await until(() => goose.blocked.has(target.id), 6000), 'the fullscreen window is noticed');
    const o = goose.overlays.get(target.id);
    expect(await until(() => !o.shown && !o.win.isVisible(), 6500), 'birds leave and the overlay gets out of the way');
    console.log('birds now on', goose.sim.birds.map((q) => (goose.sim.world.displayAt(q.x, q.y)?.id === target.id ? 'covered screen' : 'other screen')).join(', '));
    await ended;
    expect(await until(() => !goose.blocked.has(target.id), 3000), 'the screen is free again once it closes');
    put(goose, 0, b.x + 500, b.y + 600);
    expect(await until(() => o.win.isVisible(), 1500), 'and birds can show there again');
  },
};
