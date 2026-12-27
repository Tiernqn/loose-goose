// Ties everything together: one see-through window per screen, the simulation
// that moves the birds, the tray icon and the settings window.

import { BrowserWindow, Menu, Tray, app, dialog, ipcMain, nativeImage, nativeTheme, powerMonitor, screen } from 'electron';
import path from 'node:path';
import { MAX_BIRDS, isPicture, pictureId } from '../shared/catalog.js';
import { createFullscreenWatcher } from './fullscreen.js';
import { PictureShelf } from './pictures.js';
import { SettingsStore } from './settings.js';
import { Simulation } from './simulation.js';

const src = path.join(import.meta.dirname, '..');
const isMac = process.platform === 'darwin';
const REACH = { left: 95, right: 95, top: 210, bottom: 50 }; // drawing area round a bird

export class LooseGoose {
  constructor() {
    this.store = new SettingsStore(app.getPath('userData'));
    this.shelf = new PictureShelf(app.getPath('userData'));
    if (this.settings.pictures.some((p) => !p.aspect)) {
      this.store.update({ pictures: this.settings.pictures.map((p) => ({ ...p, aspect: p.aspect ?? this.shelf.aspect(p.id) })) });
    }
    this.overlays = new Map(); // display id -> { win, ready, live, hidden, busy }
    this.blocked = new Set();
    this.hidden = false;
    this.settingsWindow = null;
    this.idle = 0;
    this.last = performance.now();
    this.sim = new Simulation({ settings: this.simSettings() });
    this.sim.setFlock(this.flock());
  }

  get settings() {
    return this.store.value;
  }

  /** The flock, with the shape of any picture so it can be grabbed by its edges. */
  flock() {
    return this.settings.flock.map((b) => {
      if (!isPicture(b.species)) return b;
      return { ...b, aspect: this.settings.pictures.find((p) => p.id === pictureId(b.species))?.aspect ?? 1 };
    });
  }

  simSettings() {
    const { size, chase, footprints } = this.settings;
    return { size, chase, footprints };
  }

  start() {
    this.handleMessages();
    this.watchFullscreen();
    this.syncDisplays();
    for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
      screen.on(event, () => {
        clearTimeout(this.displayTimer);
        this.displayTimer = setTimeout(() => this.syncDisplays(), 250);
      });
    }
    this.makeTray();
    this.loop();
    if (!this.settings.welcomed) {
      this.store.update({ welcomed: true });
      this.openSettings();
    }
  }

  stop() {
    clearTimeout(this.timer);
    clearInterval(this.watchTimer);
    this.store.save();
  }

  // -------------------------------------------------------------- the screens

  syncDisplays() {
    const displays = screen.getAllDisplays();
    const ids = new Set(displays.map((d) => d.id));
    for (const [id, o] of this.overlays) {
      if (ids.has(id)) continue;
      o.win.destroy();
      this.overlays.delete(id);
      this.blocked.delete(id);
    }
    for (const d of displays) {
      const o = this.overlays.get(d.id);
      if (!o) {
        this.overlays.set(d.id, this.makeOverlay(d));
      } else {
        o.display = d;
        o.win.setBounds(this.overlayBounds(d));
        this.configure(o);
      }
    }
    this.updateWorld();
  }

  // One row short of the full screen, so Windows never mistakes the overlay for
  // a fullscreen app and switches on Do Not Disturb.
  overlayBounds(display) {
    const { x, y, width, height } = display.bounds;
    return { x, y, width, height: height - 1 };
  }

  makeOverlay(display) {
    const win = new BrowserWindow({
      ...this.overlayBounds(display),
      show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, focusable: false, acceptFirstMouse: true,
      roundedCorners: false, enableLargerThanScreen: true, title: 'Loose Goose',
      ...(isMac ? { type: 'panel' } : {}),
      webPreferences: {
        preload: path.join(import.meta.dirname, 'preload-overlay.cjs'),
        sandbox: true, contextIsolation: true, nodeIntegration: false,
        autoplayPolicy: 'no-user-gesture-required',
        // On a Mac the page must notice being hidden: see 'visible' below.
        backgroundThrottling: isMac,
      },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true);
    if (isMac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false, skipTransformProcessType: true });
    this.lockDown(win);
    win.loadFile(path.join(src, 'overlay', 'overlay.html'));
    const overlay = { win, display, ready: false, live: false, shown: false, had: false };
    win.webContents.on('render-process-gone', (_event, details) => {
      overlay.ready = false;
      if (details.reason !== 'clean-exit' && !win.isDestroyed()) win.reload();
    });
    return overlay;
  }

  lockDown(win) {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
  }

  updateWorld() {
    this.sim.setDisplays([...this.overlays.values()].map(({ display }) => ({
      id: display.id, bounds: display.bounds, workArea: display.workArea, blocked: this.blocked.has(display.id),
    })));
  }

  setBlocked(id, blocked) {
    if (this.blocked.has(id) === blocked) return false;
    if (blocked) this.blocked.add(id);
    else this.blocked.delete(id);
    return true;
  }

  watchFullscreen() {
    let covered = null;
    try {
      covered = createFullscreenWatcher();
    } catch (error) {
      // Not worth stopping for: the birds just won't notice fullscreen apps.
      console.error('Fullscreen detection is unavailable:', error);
    }
    if (!covered) return;
    this.watchTimer = setInterval(() => {
      const ids = new Set(covered().map((p) => screen.getDisplayNearestPoint(screen.screenToDipPoint(p)).id));
      let changed = false;
      for (const id of this.overlays.keys()) changed = this.setBlocked(id, ids.has(id)) || changed;
      if (changed) this.updateWorld();
    }, 1000);
  }

  pictures() {
    return this.settings.pictures.map((p) => ({ ...p, url: this.shelf.dataUrl(p.id) }));
  }

  configure(overlay) {
    if (!overlay.ready) return;
    // Birds that are walking off after being removed still need their looks.
    const flock = [...this.settings.flock, ...(this.leaving ?? []).filter((b) => !this.settings.flock.some((c) => c.id === b.id))];
    overlay.win.webContents.send('overlay:config', {
      flock, pictures: this.pictures(), size: this.settings.size,
      origin: { x: overlay.display.bounds.x, y: overlay.display.bounds.y },
      floor: overlay.display.workArea.y + overlay.display.workArea.height - overlay.display.bounds.y, crumbs: this.sim.crumbs,
    });
  }

  // ----------------------------------------------------------------- the loop

  loop() {
    const now = performance.now();
    const dt = (now - this.last) / 1000;
    this.last = now;
    let wait = 16;
    if (this.hidden) {
      wait = 500;
    } else {
      this.idleCheck = (this.idleCheck ?? 0) + dt;
      if (this.idleCheck > 0.5) {
        this.idleCheck = 0;
        this.idle = powerMonitor.getSystemIdleTime();
      }
      this.sim.tick(dt, { cursor: screen.getCursorScreenPoint(), idle: this.idle });
      this.report();
      this.show();
      if (this.sim.birds.every((b) => b.mode === 'sleep' || b.mode === 'gone')) wait = 66;
    }
    this.timer = setTimeout(() => this.loop(), Math.max(1, wait - (performance.now() - now)));
  }

  /** Send each screen the birds on it, and decide who gets the mouse. */
  show() {
    const birds = this.sim.snapshot();
    const hovered = this.sim.hovered;
    const holding = Boolean(hovered?.grab);
    const k = this.settings.size;
    for (const o of this.overlays.values()) {
      if (!o.ready) continue;
      const b = o.display.bounds;
      const here = birds.filter((s) => s.x > b.x - REACH.right * k && s.x < b.x + b.width + REACH.left * k
        && s.y > b.y - REACH.bottom * k && s.y < b.y + b.height + REACH.top * k);
      const wanted = here.length > 0 || (this.sim.crumbs.length > 0 && !this.blocked.has(o.display.id));
      if (wanted && !o.shown) {
        o.shown = true;
        o.win.showInactive();
        o.win.setAlwaysOnTop(true, 'screen-saver');
      } else if (!wanted && o.shown && this.blocked.has(o.display.id) && !isMac) {
        // Get right out of the way of games and videos.
        o.shown = false;
        o.win.hide();
      }
      if (here.length || o.had) {
        o.win.webContents.send('overlay:frame', { birds: here, hover: hovered?.id ?? null, holding });
        o.had = here.length > 0;
      }
      // The window the drag began in keeps the mouse until it ends.
      const c = this.sim.cursor;
      const over = c.x >= b.x && c.x < b.x + b.width && c.y >= b.y && c.y < b.y + b.height;
      const live = holding ? o.live : Boolean(hovered) && over;
      if (live !== o.live) {
        o.live = live;
        o.win.setIgnoreMouseEvents(!live);
      }
    }
  }

  /** Pass on footprints, sounds and so on to the right window. */
  report() {
    let crumbs = false;
    for (const e of this.sim.drain()) {
      if (e.type === 'crumbs') {
        crumbs = true;
        continue;
      }
      if (e.type === 'sound') {
        const all = [...this.overlays.values()];
        const speaker = all.find((o) => o.ready);
        if (!speaker || !this.settings.sound || this.settings.volume <= 0) continue;
        const left = Math.min(...all.map((o) => o.display.bounds.x));
        const right = Math.max(...all.map((o) => o.display.bounds.x + o.display.bounds.width));
        speaker.win.webContents.send('overlay:happening', {
          type: 'sound', sound: e.sound, level: Math.min(1, this.settings.volume * (e.loud ?? 1)), pan: ((e.x - left) / (right - left) - 0.5) * 1.2,
        });
        continue;
      }
      const id = this.sim.world.displayAt(e.x, e.y)?.id;
      const o = this.overlays.get(id);
      if (o?.ready) o.win.webContents.send('overlay:happening', e);
    }
    if (crumbs) for (const o of this.overlays.values()) if (o.ready) o.win.webContents.send('overlay:crumbs', this.sim.crumbs);
  }

  // ----------------------------------------------------------------- messages

  handleMessages() {
    const fromOverlay = (event) => [...this.overlays.values()].find((o) => o.win.webContents === event.sender);
    const on = (channel, run) => ipcMain.on(`overlay:${channel}`, (event, data) => {
      const o = fromOverlay(event);
      if (o) run(o, data);
    });
    on('ready', (o) => {
      o.ready = true;
      this.configure(o);
    });
    on('press', (o, at) => {
      const point = Number.isFinite(at?.x) && Number.isFinite(at?.y) ? { x: at.x, y: at.y } : undefined;
      // Keep the mouse for the whole drag, even if it has already slipped off the bird.
      if (this.sim.press(point) && !o.live) {
        o.live = true;
        o.win.setIgnoreMouseEvents(false);
      }
    });
    on('release', () => this.sim.release());
    on('menu', (o) => {
      // Going through the tray lets Windows close the menu when you click away.
      if (isMac) this.menu().popup({ window: o.win });
      else this.tray.popUpContextMenu(this.menu(), screen.getCursorScreenPoint());
    });
    on('visible', (o, visible) => {
      if (isMac && o.shown && this.setBlocked(o.display.id, !visible)) this.updateWorld();
    });

    const handle = (channel, run) => ipcMain.handle(`settings:${channel}`, (event, data) => {
      if (event.sender !== this.settingsWindow?.webContents) throw new Error('Unknown window');
      return run(data);
    });
    handle('load', () => this.describe());
    handle('update', (patch) => this.change(patch));
    handle('open-at-login', (on_) => {
      if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: Boolean(on_) });
      return this.describe();
    });
    handle('bread', () => this.bread());
    handle('add-picture', async () => {
      const chosen = await dialog.showOpenDialog(this.settingsWindow, {
        title: 'Choose a picture', buttonLabel: 'Add picture', properties: ['openFile'],
        filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg'] }],
      });
      if (chosen.canceled) return { ok: false };
      try {
        const picture = this.shelf.add(chosen.filePaths[0]);
        this.change({ pictures: [...this.settings.pictures, picture] });
        return { ok: true, id: picture.id, ...this.describe() };
      } catch (error) {
        return { ok: false, error: error.message };
      }
    });
    handle('remove-picture', (id) => {
      if (!this.settings.pictures.some((p) => p.id === id)) return this.describe();
      this.change({ pictures: this.settings.pictures.filter((p) => p.id !== id) });
      this.shelf.remove(id);
      return this.describe();
    });
  }

  describe() {
    return {
      settings: this.settings, pictures: this.pictures(), maxBirds: MAX_BIRDS, mac: isMac,
      canOpenAtLogin: app.isPackaged, openAtLogin: app.isPackaged && app.getLoginItemSettings().openAtLogin,
    };
  }

  change(patch) {
    const before = this.settings.flock;
    this.store.update(patch);
    this.leaving = [...(this.leaving ?? []), ...before].filter((b, i, all) => !this.settings.flock.some((c) => c.id === b.id) && all.findIndex((c) => c.id === b.id) === i).slice(-MAX_BIRDS);
    this.sim.setSettings(this.simSettings());
    this.sim.setFlock(this.flock());
    for (const o of this.overlays.values()) this.configure(o);
    this.refreshTray();
    return this.describe();
  }

  bread() {
    if (this.hidden) this.setHidden(false);
    const here = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    return this.sim.throwBread(here.id);
  }

  setHidden(hidden) {
    this.hidden = hidden;
    if (hidden) {
      for (const o of this.overlays.values()) {
        o.shown = false;
        o.win.hide();
      }
    } else {
      // Everyone walks back in from the edge.
      this.sim.birds = [];
      this.sim.setFlock(this.flock());
      this.last = performance.now();
    }
    this.refreshTray();
  }

  // ------------------------------------------------------------------ windows

  makeTray() {
    const icon = nativeImage.createFromPath(path.join(src, 'assets', isMac ? 'trayTemplate.png' : 'tray.ico'));
    if (isMac) icon.setTemplateImage(true);
    this.tray = new Tray(icon);
    this.tray.setToolTip('Loose Goose');
    if (!isMac) this.tray.on('click', () => this.openSettings());
    this.refreshTray();
  }

  menu() {
    return Menu.buildFromTemplate([
      { label: 'Throw some bread', click: () => this.bread() },
      { label: 'Flock and settings…', click: () => this.openSettings() },
      { type: 'separator' },
      { label: this.hidden ? 'Bring the birds back' : 'Hide the birds', click: () => this.setHidden(!this.hidden) },
      { label: 'Sounds', type: 'checkbox', checked: this.settings.sound, click: (item) => this.changeAndTell({ sound: item.checked }) },
      { type: 'separator' },
      { label: 'Quit Loose Goose', click: () => app.quit() },
    ]);
  }

  refreshTray() {
    this.tray?.setContextMenu(this.menu());
  }

  changeAndTell(patch) {
    this.change(patch);
    this.settingsWindow?.webContents.send('settings:changed', this.describe());
  }

  openSettings() {
    if (this.settingsWindow) {
      this.settingsWindow.show();
      this.settingsWindow.focus();
      if (isMac) app.focus({ steal: true });
      return this.settingsWindow;
    }
    nativeTheme.themeSource = 'light';
    const win = new BrowserWindow({
      width: 980, height: 700, minWidth: 780, minHeight: 560, show: false, title: 'Loose Goose', backgroundColor: '#6fa84f',
      autoHideMenuBar: true, ...(isMac ? {} : { icon: path.join(src, 'assets', 'icon.png') }),
      webPreferences: { preload: path.join(import.meta.dirname, 'preload-settings.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    win.removeMenu?.();
    this.lockDown(win);
    win.loadFile(path.join(src, 'settings', 'settings.html'));
    win.once('ready-to-show', () => {
      win.show();
      if (isMac) app.focus({ steal: true });
    });
    win.on('closed', () => {
      this.settingsWindow = null;
    });
    this.settingsWindow = win;
    return win;
  }
}
