# Smolf — stage prompts

From the design pack. Start every AI session with: "Read SPEC.md first, then do Stage N."
Do not start the next stage until every "Done when" check passes. Commit after each stage.
Build the whole game as hot-seat first; online play arrives in Stage 6. Build the editor after Game Stage 4.

First message for every new AI session:

> Read SPEC.md fully. We are on Stage N. Before writing code, list the files you will add or change and anything in the spec that is unclear. Wait for my go-ahead.

# Game stages

## Stage 0: Foundations

1. Create the repo layout from SPEC.md using plain ES modules and no bundler, plus a README with the one-line command to run a local static server.
2. shared/config.js exactly as in section 1.3.
3. shared/map/: RLE encode and decode, validateMap (1.13), mapHash and the FNV-1a helper (1.12), and a loader that turns a map file into runtime form: terrain and start-zone tile grids, the zone cell grid, walls as normalized convex polygons with edge normals, and obstacles as world-space shapes sorted by id.
4. data/obstacle-types.json with the three types from section 1.14, and data/assets.json with fallbacks only.
5. maps/test-01.json: a 40 x 40 tile map using all four terrains, at least one boost, one arrow field, one super arrow, a start zone, three angled walls, five obstacles of mixed types, a hole, and shotLimit 6. Generate it with a small script if hand-writing the runs is error-prone, but the output must be a normal map file.
6. index.html that loads the map and draws it with placeholder visuals only (flat colored tiles, outlined polygons, circles). No physics and no input.
7. tests/map.test.mjs (Node, no framework): RLE round trips, one broken copy of the map per validation rule, and a stable mapHash.

Done when
- The page draws test-01 with no console errors.
- Deliberately broken maps (bad run total, unknown obstacle type, concave wall, hole in water) each give the right validation error.
- node tests/map.test.mjs passes.

## Stage 1: Core physics and shooting (one ball, grass and walls only)

1. shared/sim/: createState, fireShot, step, isShotDone and hashState for ONE ball (player 0) with grass friction everywhere, world border and wall collisions with sub-stepping, and the settle rule. Obey section 1.2 strictly.
2. Game loop: fixed timestep with an accumulator and a cap on steps per frame. Never skip or merge steps. If the tab was hidden, catch up over several frames. Rendering interpolates between the last two states.
3. Input: pull-back drag anywhere per the brief. Dead zone, power in 1% steps, angle in 0.5 degree steps, output integer vx, vy. Draw a rubber band from the ball toward the finger, a dotted guide in the launch direction, and a readout of power and angle. A second finger cancels the shot. Use pointer events for mouse and touch, with touch-action: none.
4. Preview line per the brief: a ray cast against walls and border only.
5. Camera follows the ball with easing and clamps to the map. Debug overlay (key D) per 1.16.
6. Put the ball at a temporary fixed spot (the center of the start zone).
7. tests/determinism.test.mjs: replay 20 recorded shots, once stepping one at a time and once in uneven chunks, and compare hashState. Also write a golden-hash file so later physics changes are noticed.

Done when
- The same shot gives an identical final hash 100 times in a row and across both stepping styles.
- A max-power shot straight at a thin wall never passes through it.
- A shot hitting a wall at 45 degrees leaves at the mirrored angle, slowed by WALL_RESTITUTION.
- The preview line stops at a wall face, and is 192 px long in open space at 100% power (it scales with power).
- A tap does not fire a shot.

## Stage 2: Terrain, zones, placement and the hole (still one ball)

1. Terrain: read the tile under the ball for friction (grass, ice, sand). Water per section 1.8: splash, then the ball becomes unplaced if it has not landed yet, otherwise it returns to preShotX/Y.
2. Placement: when the ball is unplaced, show the whole start zone and let the player tap anywhere valid in it (red ring when invalid, the ball follows the tap). The position locks when the drag starts. The shot payload carries the placement, and placeBall validates it.
3. Zones: boost, arrow and super arrow per 1.7, including pass counters, disabling, and re-enabling at shot end. Disabled arrows draw greyed out with a spark.
4. Shot end: the full settle rule, including pinned balls and the hard stop (1.9).
5. Hole: pull and capture per 1.6. A sunk ball leaves play and emits holeSink.
6. Emit every event from 1.11 that applies so far.
7. Extend the determinism tests with shots across ice, sand, boosts and arrows, plus a hole shot.

Done when
- With the same shot, the ball travels farthest on ice, less on grass, least on sand.
- A fast ball crossing a one-tile water strip still ends up in the water.
- A first shot into water makes the ball unplaced and re-placeable. A later water shot returns it to where it sat before that shot.
- A ball held against a wall by a weak arrow ends the shot after about one second.
- Entering the same arrow cell three times within 4 seconds disables it until the shot ends.
- A slow ball sinks, a fast ball on the same line skips over, and a grazing ball is bent by the pull but not sunk.

## Stage 3: Obstacles and smashing (still one ball)

1. Load data/obstacle-types.json, build world-space shapes, and put them in the sim. Implement 1.5 for obstacles: damage from impact speed, a bounce on every hit including the smashing one, removal after the bounce, and the obstacleHit and obstacleSmashed events.
2. Rendering: draw obstacles y-sorted with fallback visuals (the collision polygon filled with a per-type color and a simple face or label). On obstacleHit, a white flash of about 100 ms scaled by speed. On obstacleSmashed, a pooled particle burst in the type's palette, a quick pop, and a light screen shake.
3. A temporary HUD line: smashed / total, shots used / limit.
4. The debug overlay shows obstacle ids and health.
5. Tests: head-on and glancing hits on an edge and on a corner (check the reflection direction), a smash that still bounces, two obstacles hit in one shot resolving in id order, a smashed obstacle that cannot be hit twice, and a chain through a gnome then a tree.

Done when
- A hard shot through a gnome smashes it and the ball bounces off with reduced speed. A weak tap only flashes it.
- A corner strike sends the ball off at a clearly different angle than an edge strike.
- A maximum-speed shot cannot tunnel through a thin obstacle.
- All earlier tests still pass. Any change to the golden file is deliberate and explained.

## Stage 4: Two balls, turns, rules, stars and saves (hot-seat)

At the end, the whole game is playable on one device.

1. Sim: add the second ball and ball-vs-ball collisions (1.5). Add the knocked-ball rules from 1.8 (water reset to the pre-shot spot with no extra shot, the spiral search when that spot is occupied) and a knocked-in ball counting as sunk. Implement resolveTurn per 1.10, including the final shot, and getResult.
2. Placement flow for both players. In hot-seat mode, show a "Pass the device to Player 2" banner between turns (toggleable).
3. HUD: one big shared shots-left sign, an obstacles-smashed counter with the three star thresholds marked on it, both player names with their ball colors, an active-turn indicator, a FINAL SHOT banner, and an "ALL SMASHED! Now sink both balls for gold" banner once the map is cleared.
4. Results screen: stars (0 to 3), the gold star, shots used, smashed / total, and Retry and Back buttons.
5. game/save.js with get(mapId), record(mapId, mapVersion, result), exportAll() and importAll(json). Store in localStorage under the prefix smashgolf.v1.. Keep the best stars, the gold flag and the fewest shots, per map id and map version. A worse result never overwrites a better one. Wrap every storage call in try/catch so private browsing cannot crash the game. Add Export and Import save buttons.
6. A scripted rules suite that drives the sim through every rule: early sink then a final shot; the final shot sinking the other ball; the budget running out; the partner knocking a ball into the hole; both balls sinking on one shot; a knocked ball into water; an unplaced final shooter; gold only with a full clear; star threshold boundaries; saves never downgrading.

Done when
- Every rule in the suite passes.
- A full game from placement to the results screen works on test-01.
- Balls bounce off each other and can be used as billiard shots.
- Reloading the page keeps the saved stars, and export then import restores them.

## Stage 5: Real art, big maps, camera and HUD polish

1. Asset manifest loader with preloading and a loading screen (1.15). Every asset falls back gracefully. Rendering follows 1.16: y-sorting, wall pattern fill, the start zone look, and chunked terrain with smoothed edges.
2. Camera: follow the ball during shots, ease to the active ball at the start of each turn, clamp to the map, two-finger pan and pinch zoom, mouse wheel zoom, middle-mouse or space-drag pan on desktop, a recenter button, and an overview button that fits the whole map. Show the whole start zone while placing. Both players can look around freely even when it is not their turn. Zoom range: fit-map or 0.4 at the minimum, 2 at the maximum. (Smolf reads this as: zoom 1 is the default view, the maximum is 2, and the minimum is whichever is smaller of "the whole map fits" and 0.4, so the overview button can always show the whole map.)
3. Power is measured in screen pixels, so zoom never changes the power for a given pull. Verify this.
4. Layout works in portrait and landscape, respects safe areas, and the HUD scales for phones.
5. Performance: draw only visible chunks and sprites. Hold 60 fps on a mid-range phone on a 128 x 192 tile map with 60 obstacles. Add an FPS readout to the debug overlay.
6. A debug toggle that draws the collision polygons over the sprites, so you can tune footprints.

Done when
- A map four screens tall is comfortable to play and navigate.
- Pinching and panning never fire a shot.
- A ball passing behind a tree is hidden by it, and in front of it is drawn over it.
- The game still runs with every asset missing.
- Smooth terrain edges stay within half a tile of the physics boundary.

## Stage 6: Online play (peer-to-peer on GitHub Pages)

1. game/net/transport.js defines the interface: host(roomCode), join(roomCode), send(msg), onMessage(cb), onConnect(cb), onDisconnect(cb), close(). Write two implementations: PeerTransport (PeerJS, vendored in vendor/ at a pinned version) and LoopbackTransport (two instances in one page, for testing). The rest of the game talks only to the interface, so a hosted relay can replace PeerJS later.
2. Lobby: the host creates a room with a 4 to 5 character code from an unambiguous alphabet (peer id such as smashgolf-ABCD). The guest enters the code. Show clear states: connecting, connected, and failed with a Retry button. Player names are stored locally. Map selection is a stub that picks the one map listed in maps/index.json.
3. Start: the host picks firstShooter with Math.random in lobby code only, and sends start { protocol, mapId, mapVersion, mapHash, firstShooter, names }. The guest verifies the hash and refuses to start, with a clear message, on a mismatch.
4. Lockstep: the active player validates input locally, applies it, and sends shot { seq, player, placement, vx, vy }. The other client validates (turn, seq, placement validity, speed bounds) and applies it, or replies reject { seq, reason }. A shot that arrives while the local sim is still running is queued and applied in sequence order.
5. Checksums: when a shot ends, each client sends shotEnd { seq, hash }. On a mismatch the guest requests sync, and the host replies with the full serialized state, which the guest adopts. Show a small "resynced" toast and log both states in the console.
6. Only the active player can aim. The other player sees "Waiting for the other player…" and can still pan and zoom.
7. Disconnects: pause with a "Partner disconnected, waiting…" overlay. The guest can rejoin (same slot and player id; codes were replaced by a queue on 2026-12-24), and the host sends the full state on rejoin. If the host leaves, the session ends with a message. Send a heartbeat every few seconds.
8. Tests: a LoopbackTransport integration test where two game instances play a scripted full map; a forced-desync test (mutate one side's state) that must trigger a resync; and a reconnection test.

Done when
- Two real devices on different networks complete a map with identical results and identical final hashes.
- A forced desync recovers on its own.
- Hiding a tab mid-shot and returning leaves both hashes equal.
- A refused connection shows a clear error and a Retry button.

## Stage 7: Polish and deploy

1. Audio stub per 1.11, subscribed to every event, with a mute button that does nothing yet.
2. Effects pass: tune the smash bursts, hit flash, screen shake and water splash, and add a combo text such as "3 smashed in one shot!".
3. A fast-forward button while a shot plays. It only changes how many steps run per frame, never the results.
4. Friendly error screens, a version label, and keyboard shortcuts on desktop (D debug, R recenter).
5. GitHub Pages: relative paths only so it works under /repo-name/, a .nojekyll file, cache-busting on data files, and README deploy steps.
6. Cross-browser checklist: Chrome, Firefox, Safari (desktop and iOS), Android Chrome. Run the determinism test in Node and on a browser test page in each, and play one online match across two different browser engines.
7. A README section on adding a map: drop the JSON into maps/ and add an entry to maps/index.json.

Done when
- The deployed URL works on phones.
- A Chrome-vs-Safari online match completes with equal hashes.
- A new map goes live by adding one file and one index entry.

# Map editor

Build the editor after Game Stage 4. It lives in the same repo, so it shares /shared with the game.

## Editor brief

You are building the map editor for Smolf. It is a static page (editor/index.html) in the same repo as the game. It imports from /shared and writes map files in exactly the format of section 1.13. It runs on GitHub Pages, has no accounts and no server, and is used by one person at a time. Mouse and keyboard come first, but two-finger pan and pinch must work on tablets.

- The standing rules 1 to 8 from the game brief apply.
- The editor never forks the format. It uses shared/map for RLE, validation and hashing, and shared/render for terrain, walls and zones, so what you see is what the game draws.
- Maximum map size is 256 x 256 tiles.
- Test Play runs the real game and the real sim. The editor never has its own copy of the physics.

## Stage E1: Shell, canvas, terrain painting and files

1. Layout: a toolbar, a layer panel (terrain, zones, start zone, walls, obstacles, hole) with a visibility toggle and a lock per layer, the canvas, a properties panel, and a validation panel (empty for now).
2. Canvas: pan (space-drag, middle mouse, two-finger), zoom (wheel, pinch), a tile grid toggle, and a coordinate readout in px and tiles.
3. New map dialog: name, author, tilesW and tilesH (even, 16 to 256), and background color.
4. Terrain tool: grass, ice, sand, water. A round brush of 1 to 8 tiles, rectangle fill, flood fill, and an eraser that paints grass. Terrain is drawn with the same smoothed renderer as the game.
5. Undo and redo through a command stack of at least 100 steps, with one brush stroke as one step. Ctrl or Cmd+Z and Shift+Z.
6. File I/O: Save (download JSON), Open (file picker and drag-and-drop), and an autosaved draft in localStorage under smashgolf-editor.draft with a restore prompt on the next load. Save always writes runs through the shared RLE.

Done when
- You can paint a lake with soft edges, save, reload, open the file, and get an identical map.
- Undo and redo work across strokes.
- Missing hole, start zone and obstacles show up as validation errors.

## Stage E2: Zones, start zone, hole and map settings

1. Zone tool: boost, arrow and super arrow on 32 px cells, with an 8-direction picker (R rotates clockwise), brush and rectangle fill, and arrow art drawn rotated. Warn when a zone sits on water.
2. Start zone tool: paint and erase tiles with the checkered preview, plus a live count of free tiles and a warning if there is not room for two balls.
3. Hole tool: click to place. Show the capture radius and the pull radius as circles.
4. Map settings panel: name, author, shot limit, the three star thresholds, and mapVersion with a Bump button. Under each threshold, show the live count it means, for example "80% of 12 = 10 obstacles".

Done when
- Every layer saves and reloads exactly.
- The threshold counts update as obstacles are added or removed.

## Stage E3: Walls

1. Wall tool: click points to draw a polygon and close it by clicking the first point or pressing Enter. Snap to an 8 px grid, with Shift toggling a 15 degree angle snap. Select, move vertices, move whole polygons, and delete.
2. Concave drawings are split on the spot into convex pieces (ear clipping, then Hertel-Mehlhorn merging to keep the piece count low), with integer points. Do not store unsplit outlines in the map file. Refuse any vertex move that would make a piece concave.
3. Draw walls with the shared wall pattern fill, and show the piece count.

Done when
- Drawing an L shape produces two convex pieces.
- The saved JSON contains only convex integer polygons, and the validator accepts it.

## Stage E4: Obstacles and the obstacle type designer

1. Obstacle tool: a palette built from data/obstacle-types.json with sprite thumbnails (fallback shapes if there is no art). Click to place at the ground anchor, drag to move, F to flip, Delete to remove, Ctrl or Cmd+D to duplicate, box-select for multiple, nudge with arrow keys, and an optional 4 px snap. Ids are assigned in ascending order and never reused in a session. Show a live count per type.
2. An overlay toggle that draws collision footprints over the sprites, plus a ball-sized circle for scale.
3. editor/types.html, the type designer: choose or create a type, load its sprite from data/assets.json, drag the anchor point, and draw or edit convex footprint shapes over the sprite on a 4 px grid, with a radius-10 ball for scale. Allow several shapes per type for concave objects. Edit health, restitution, sprite scale and the particle palette (click the sprite to pick up to 5 colors). Export obstacle-types.json and the obstacles section of assets.json.
4. Show a notice when a type's footprint changes, because existing maps will play differently.

Done when
- You can place 20 obstacles, save, and the game loads them with footprints lined up with the sprites.
- A type edited in the designer round-trips into both JSON files without losing fields.

## Stage E5: Validation, test play and polish

> Decided 2026-12-25: only items 1 and 2 are built. Map statistics, the shot lab and the shortcut sheet were left out. Save warns about errors instead of having a separate "mark as final" save.

1. The validation panel runs validateMap live. Errors block Test Play and a "mark as final" save, though drafts can still be saved. Warnings and errors have a Jump to location button.
2. Test Play: write the draft to localStorage under smashgolf-editor.testmap and open ../index.html?testmap=1 in a new tab. Add ?testmap=1 support to the game: it loads that map in hot-seat mode with a TEST MAP banner and a button to return to the editor.
3. Map statistics: obstacle count by type, total health, and terrain percentages.
4. Optional shot lab: pick a ball spot and a shot vector, run the shared sim, and draw the resulting path and what got smashed. Useful for proving a puzzle is solvable.
5. A keyboard shortcut cheat sheet and an autosave indicator.

Done when
- Errors block Test Play, and Test Play loads the draft in the real game.
- If you built the shot lab, its path and final hash match the game exactly for the same shot.

# Extras

## Art checklist

- Terrain: seamless, tileable textures for grass, ice, sand and water. Any square size, because the renderer repeats them.
- A seamless pattern for walls (Smolf: stone), and a checker pattern for the start zone.
- Arrow, super arrow, disabled arrow and boost, designed for a 32 px cell and drawn at 2x. Arrows point east.
- Two balls (20 px across at 1x, so 40 px at 2x).
- A hole circle and a separate tall flag sprite.
- Obstacles: PNG or WebP with a transparent background, upright, drawn at 2x. You set the ground anchor and the footprint in the type designer.
- A few palette colors per obstacle for the smash particles.
- Keep each file under about 100 KB, since players download everything on first load.

## Tuning checklist

All of these are in CONFIG. Change one number at a time and replay the same recorded shot.

- MAX_LAUNCH_SPEED and grass damping: a full-power shot on grass should cross roughly half a screen.
- Ice damping and sand damping: ice should feel like a slide you can learn, and sand should nearly stop the ball.
- WALL_RESTITUTION and each type's restitution: bank shots should stay playable after two or three bounces.
- Each type's health, plus DAMAGE_PER_SPEED: the gnome should die to a light tap, the tree to a hard hit, the car to a hard hit or several.
- Arrow accel against grass rolling: a weak arrow should clearly drift the ball, and a super arrow should clearly win.
- Hole capture speed and radius: a good putt should sink, and a fast pass should skip.
- Star thresholds and shotLimit per map. Playtest with a friend before trusting them.

## Rescue prompts

- Desync: "The two clients disagree after shot N. Add a debug mode that records a hash every 10 steps during a shot on both sides and finds the first diverging step. Then list every banned API or unordered iteration in shared/sim/."
- Tunneling: "At max speed the ball passes through X. Write a failing test that reproduces it first, then fix the sub-stepping. Do not raise the collision radius."
- Ghost bounces at wall seams: "The ball snags or bounces oddly while sliding along a flat wall built from several pieces. Merge collinear neighbors where possible, and when a contact is within a small epsilon of a shared vertex, use the edge normal instead of the vertex normal. Add a test that slides a ball along a seam."
- Jitter or a ball stuck in a polygon: "Add a maximum position correction per pass and a test where a ball starts slightly overlapping a corner."
- A shot that never ends: "After 10 seconds of a shot, log which ball keeps isShotDone false and why."
- Feel problems: "Do not change the physics code to fix the feel. Change only CONFIG values and tell me which ones and why."
- Bug fixes in general: "Show me a failing test first, then fix it, then show the test passing."

## Future mechanics (build the format and config so these can be added later)

- Explosive obstacles (a barrel that damages neighbors in a radius, for chain reactions, with a new explosion event).
- Bumpers that kick the ball back harder than it arrived, and portals that keep velocity.
- Sticky mud, one-way walls, moving obstacles and wind.
- A live ghost of the partner's aim, a host-picked map list, a campaign map with saved stars, and replays (since the sim is deterministic, a replay is just the list of shots).

To add a mechanic safely: give it new zone codes from 18 up or new optional obstacle fields that default to off, add its events to 1.11, add a validation rule, add tests, and bump formatVersion only if the map shape changes.

## Before you call v1 done

- Determinism tests pass in Node, and an online match between two different browser engines ends with equal hashes.
- Every rule in the rules suite passes, including the final shot, the knocked ball, and gold only on a full clear.
- The game runs with every asset missing and with every asset present.
- A four-screen map holds 60 fps on a mid-range phone.
- A new map goes live by adding one file and one index entry.
- Saves survive a reload and survive an export and import.
