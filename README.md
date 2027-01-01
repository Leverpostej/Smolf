# Smolf

A co-op, turn-based, deterministic 2D golf game: two players share one shot budget and smash
every obstacle on hand-painted maps. Plain ES modules, no bundler; hosted on GitHub Pages.

- Spec (the contract both apps obey): [SPEC.md](SPEC.md)
- Stage prompts and extras: [docs/STAGES.md](docs/STAGES.md)

## Run locally

Modules do not load from `file://`, so serve the folder:

```sh
python3 tools/serve.py
```

Then open http://localhost:8000/. (`tools/serve.py` is a plain static server that tells the
browser not to cache, so after an update a normal reload never mixes old and new files. With
`python3 -m http.server 8000` instead, use a hard reload, Ctrl+Shift+R, after every update.)

URL options: `?noart=1` runs with every asset missing (checks the fallbacks); `?test=1` exposes
`window.smolfTest` (camera, input, running match) for scripted browser checks.

## Map editor

Open http://localhost:8000/editor/ (same server as the game). Paint terrain, zones (boost, arrow,
super arrow; R rotates arrows) and the start zone with a brush, rectangle or flood fill; place up
to 8 holes (click adds one, drag moves, Remove hole or Delete takes one away; a ball may sink in any); draw walls (click corners, Enter or the first corner closes; concave shapes are split into
convex pieces) and select, move, copy (C), mirror (R), reshape or delete them; place obstacles from
the catalog (click to place, drag to move, F flips, C copies, Delete removes, box-select, arrow keys
nudge, optional 4 px snap; O or the Shapes button shows collision shapes and a ball for scale);
edit the map settings on the right. Undo and redo; Save downloads the map file (it warns first if
the map still has errors, since the game will not load it), Open (or drop a file) loads one, and the
draft is autosaved in the browser. The Checks panel updates as you edit; Jump centres the view on a
problem. **▶ Test Play** (blocked while there are errors) opens the map in the game in a new tab
(`index.html?testmap=1`, offline two-player, nothing saved to your stars) with a TEST MAP banner and
a Back to editor button. Press Test Play again after changes to reload that tab.

### Obstacle type designer

Open http://localhost:8000/editor/types.html (or "Obstacle types" in the editor's top bar). Pick a
type or make a new one, move its ground anchor, draw, edit or auto-trace its convex collision
shapes over the sprite (4 px grid, a ball for scale), and set health, bounce, scale and up to five
smash colours (Pick colours, then click the sprite). The two download buttons give
`obstacle-types.json` and `assets.json`; put them in `data/`. A new type's PNG goes in
`assets/` at the path given in its File field. Types whose footprint changed are marked: bump the
mapVersion of maps that use them.

## Publishing (GitHub Pages)

The site is the repository as it is: no build step. In the repository on GitHub, Settings → Pages →
Deploy from a branch → `main`, `/ (root)`. The game is then at `https://<user>.github.io/<repo>/`
and the editor at `.../editor/`. `.nojekyll` makes Pages serve every file unchanged.

To release an update: bump `VERSION` in `game/version.js`, commit, push. Pages lets browsers keep
old files for about ten minutes; a player who loads the game in that window gets a notice that a new
version is out. New or changed maps need their file in `maps/` and a line in `maps/index.json`.

## Online play

Both players open the same address (the GitHub Pages site, or one machine's server reached over
the network). One player presses **Host** and picks a map, which puts them in the queue; the
first player anywhere who presses **Join** is matched with them. No codes. Online play needs an internet connection even on the
same Wi-Fi: players find each other through the public PeerJS server, then play directly over
WebRTC (relayed when two networks block a direct link). `?net=loopback` plays two game frames in
one page with no network, for tests.

## Controls

| | Touch | Desktop |
|---|---|---|
| Place the ball | tap in the start zone | click in the start zone |
| Shoot | drag anywhere and release (pull back like a slingshot) | same, with the mouse |
| Cancel a shot | drag back into the middle and release | same |
| Look around | two-finger drag, or one finger when it is not your turn | middle-drag, or hold Space and drag |
| Zoom | pinch | mouse wheel |
| Whole map for the rest of the match, or back to following the ball (one button; it shows ◎ when pressing returns to the ball) | ⤢ / ◎ button | O (R: back to the ball) |
| Fast-forward the running shot (x3, this shot only) | ⏩ button | F |
| Menu (pause in hot-seat, restart, leave) | ☰ button | Esc |
| Sound on / off | 🔊 button | M |
| Debug overlay / footprints over sprites | | D / C |

The version (game/version.js) shows on the loading screen and under the menu.

## Tests

Node 18+ (no packages needed):

```sh
node tests/all.mjs
```

## Adding a map

1. Put the map file in `maps/`, for example `maps/my-garden.json` (the format is SPEC 1.13; the
   map editor will write these). Its `id` must be unique.
2. Add one entry to `maps/index.json`: `{ "id": "my-garden", "file": "my-garden.json", "name": "My Garden" }`.

That is all: the menu lists every entry, and a map that fails validation shows an error screen
with the reason instead of starting. Online games use the first entry for now.

## Cross-browser checklist

Run before each release, on each of: Chrome, Firefox, Safari (desktop and iOS), Android Chrome.

- [ ] `node tests/all.mjs` passes (once, in Node).
- [ ] `tests/browser.html` shows PASS (open it from the same server as the game). It replays the
      recorded shots and compares every hash with the golden file the Node test uses.
- [ ] Play a hot-seat map to the results screen; check the menu, pause menu and fast-forward.
- [ ] Phones: placing, aiming, pinch zoom and two-finger pan; nothing hides under the notch.
- [ ] One online match between two different browser engines (for example Chrome and Safari)
      ends with no "Resynced" toast. With the debug overlay (D) both show the same state hash.

Checked so far (2026-12-21): `tests/browser.html` passes in Chrome 159 and Edge 159 on Windows
(both Chromium). Firefox, Safari and the phones are still to do.

## Tools

- `node tools/gen-test-01.mjs` regenerates `maps/test-01.json` (small test lawn).
- `node tools/trace-obstacle.mjs [type...]` traces collision shapes from obstacle art into
  `data/obstacle-types.json` (every type with art by default; `--dry` only prints). Run it after
  adding or changing obstacle art.
- `node tools/gen-test-02.mjs` regenerates `maps/test-02.json` (128 x 192 tiles, 60 obstacles: the
  big-map and performance check).

## Art

`assets/` holds the game art, described by `data/assets.json` (SPEC 1.15). It comes from the
sprite tools outside this repo (`Downloads/Dinky_Tiny_Golf_Free/tools`: `make_sprites.py`, then
`export_assets.py`), copied in with the ball cropped to its 8 px frame and the hole to its oval.
Missing art never breaks the game: every entry falls back to a flat color or shape.

## Sound

Sound files live in `assets/audio/` and are named in the `sounds` section of `data/assets.json`. Leading silence is skipped and loudness levelled automatically, so a raw recording works as it is.

- **Replace a sound:** overwrite the file, or point its entry at a new file.
- **Give an obstacle its own smash sound:** add the file to `assets/audio/`, add an entry to `sounds` (for example `"gnome-smash": "audio/gnome_smash.m4a"`), and set `"smashSound": "gnome-smash"` on the type in `data/obstacle-types.json`. Types without one play the generic `smash`. `hitSound` works the same way, for hits that don't smash.
- **Regenerate the made-up sounds** (wind, zap, sand, maracas): `python3 tools/make_sounds.py`.

## Credits

Pixel art based on "Dinky Tiny Golf" by Mike Moore (www.pixelbitsnbytes.com).
