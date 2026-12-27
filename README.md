# Loose Goose

Cartoon geese and ducks that wander around your desktop. Pick them up, feed them bread, give them hats.

## Installing

Get the newest files from the [Releases page](https://github.com/Tiernqn/loose-goose/releases/latest). To update, install the new one over the old one. Your birds and settings are kept.

Loose Goose is a hobby project without a paid developer certificate, so your computer will warn you the first time you open it. Only continue if you got the file from someone you trust.

### Windows

1. Open `Loose-Goose-Windows.exe`.
2. If you see "Windows protected your PC", choose **More info**, then **Run anyway**.
3. It installs and starts by itself. Look for the goose by the clock on your taskbar, or behind the little arrow there.

To remove it: Settings > Apps > Loose Goose > Uninstall.

### Mac

1. Pick the right file. In the Apple menu, choose **About This Mac**. If it says **Chip: Apple**, use `Loose-Goose-Mac-arm64.dmg`. If it says **Processor: Intel**, use `Loose-Goose-Mac-x64.dmg`.
2. Open the file and drag Loose Goose into Applications.
3. Open it from Applications. Your Mac will say it can't check the app. Choose **Done**.
4. Go to **System Settings > Privacy & Security**, scroll down, and choose **Open Anyway** next to Loose Goose. You only have to do this once.
5. Look for the goose in the menu bar at the top of the screen.

To remove it: quit it from the menu bar, then drag it from Applications to the Bin.

## Using it

- **Click** a bird to pat it. Pat it too much and it gets cross.
- **Drag** a bird to pick it up, and let go to drop it.
- **Point** at a bird to see its name. Give it one in the settings window.
- **Use your own picture** as a bird: choose **Add a picture** in the settings window. Cut-outs with a see-through background look best.
- **Right-click** a bird, or use the goose icon, for bread, settings, hiding the birds and quitting.
- Birds leave a screen when something goes fullscreen on it, and nap when you've been away for three minutes.

## Working on it

Needs [Node.js](https://nodejs.org) 22 or newer.

```
npm install       # once
npm start         # run it
npm test          # check the behaviour
npm run dist:win  # build the Windows installer into dist/
npm run dist:mac  # build the Mac installers (only works on a Mac)
```

Where things live:

- `src/shared/catalog.js`: every bird, outfit and style. Start here to add a bird.
- `src/main/simulation.js`: what the birds decide to do.
- `src/render/`: how they are posed, drawn and heard.
- `src/overlay/`: the see-through window on each screen.
- `src/settings/`: the settings window.
- `.github/workflows/build.yml`: builds both versions on GitHub.

`npm run sheet` draws every bird in every style to a `sheets` folder, which is handy after changing the artwork. `npm run icons` redraws the app icons.

The lettering is [Overpass](https://overpassfont.org), used under the SIL Open Font License (`src/assets/fonts/OFL.txt`).
