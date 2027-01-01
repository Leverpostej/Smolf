# Smolf — SPEC

**Smolf** is the game's title (the design pack's working title was "Co-op Smash Golf").
Internal identifiers keep the pack's names so the contract below stays literal:
the map format string `smashgolf-map`, the save prefix `smashgolf.v1.`, the editor
keys `smashgolf-editor.*` and the peer id prefix `smashgolf-`.

A turn-based, deterministic, 2D online golf game where two players share one shot
budget and smash every obstacle on hand-painted maps.

Stage prompts (game, editor) and extras live in [docs/STAGES.md](docs/STAGES.md).

## Calls made in the design pack

- Obstacles are never rotated. Art is upright, so a map stores only a position and an optional horizontal flip. The sim therefore needs no trig at all.
- Collision shapes live in `data/obstacle-types.json`. Maps reference types by name, so you can rebalance a tree without re-saving any map.
- ~~Collision uses the footprint at the base of each sprite, not its silhouette.~~ Changed 2026-12-21: collision uses the full shape of the obstacle as drawn (the convex outline of the sprite's solid pixels, shadow excluded), so a ball cannot pass through a gnome's head. Types without art keep a shape that matches their fallback drawing. Shapes are auto-traced from the art: `node tools/trace-obstacle.mjs [type...]` (shared/map/trace.js) takes the pixels with alpha >= 200, so soft shadows are left out, and writes integer convex shapes, rounded outward so every solid pixel is covered. If one outline would cover too much empty space (fill under 80%), the sprite is cut into up to 4 convex pieces, picking the cuts that waste least. Small notches the ball cannot enter may stay filled. Stage E4's type designer should reuse trace.js for a "Trace from sprite" button, with the corners still editable.
- Zones (arrows, super arrows, boosts) use a 32 px cell, which is 2x2 terrain tiles. That suits arrow sprites and makes per-cell pass counters meaningful.
- Shots travel as integer launch velocities. Aim snaps to 0.5 degrees and power to 1 percent, so a shot can be repeated exactly.
- Hole model: a gentle pull near the rim, and a capture radius that shrinks as the ball gets faster.
- Fewer smashed obstacles than the first star threshold means 0 stars.
- The final shot after an early sink is free: it does not use shot budget.

## Repo layout

```
index.html               game entry
game/                    game-only code: input, camera, hud, lobby, net, audio, save
shared/                  used by BOTH game and editor
  config.js              every tunable number
  sim/                   pure physics and rules (no DOM, no trig, no randomness)
  map/                   schema, rle, validate, hash
  render/                terrain, walls, zones drawing, so editor and game look identical
editor/index.html        map editor
editor/types.html        obstacle type designer
data/obstacle-types.json
data/assets.json
maps/index.json          list of maps (v1: one entry)
maps/xmas-01.json
assets/                  your art
vendor/peerjs.min.js     vendored, pinned version
tests/                   node tests for the sim
tools/                   small generator scripts (e.g. test map)
```

# Part 1: Shared spec

This part is the contract.

## 1.1 Units and grids

- Pixels, origin top-left, +x right, +y down. All map data are integers.
- Terrain and start zone use a 16 px tile grid. Zones use a 32 px cell grid. World size is tilesW x tilesH tiles, both even, maximum 256 x 256 in v1.
- The ball is a circle of radius 10, tracked by its center. A ball is "on" the tile and the zone cell that contain its center.

## 1.2 Determinism rules (hard rules for everything in shared/sim/)

- Allowed math: `+ - * /`, `Math.sqrt`, `abs`, `min`, `max`, `floor`, `ceil`, `round`, and comparisons. These are exactly specified, so every browser agrees.
- Banned inside the sim: `Math.random`, `Date`, `performance.now`, `sin`, `cos`, `tan`, `atan2`, `pow`, `**`, `exp`, `log`, `hypot`, DOM access, async code, and any iteration whose order is not fixed (no `for...in`, no relying on Set or Map order). Use arrays sorted by id.
- Time is an integer step count. Convert every `_S` seconds value in the config to integer steps once at load. Never accumulate wall-clock time inside the sim.
- Every input to the sim is an integer: placement x, y in px, launch velocity vx, vy in px/s.
- UI, input and rendering code may use any math, including trig. They must hand the sim integers only.
- Irrational constants are literals (for example 0.7071067811865476).
- At shot start and shot end, round ball positions to 1/256 px. Hashes are computed from integers.
- The sim never reads from rendering or audio code. Events flow one way, out of the sim.

## 1.3 Config: the single source of every tunable number

These are starting guesses. Expect to tune them by playing. Nothing else in the code may hardcode a gameplay number. (Lives in `shared/config.js`.)

```js
export const CONFIG = {
  // world
  TILE: 16,                 // terrain and start-zone grid, px
  ZONE_CELL: 32,            // zone grid, px (2x2 tiles)
  MAX_TILES: 256,           // max world width/height in tiles
  // time
  DT: 1 / 120,              // fixed step, seconds
  MAX_SUBSTEP_DIST: 5,      // px, never more than BALL_RADIUS / 2
  MAX_SUBSTEPS: 8,
  MAX_COLLISION_PASSES: 4,
  // ball
  BALL_RADIUS: 10,
  MAX_SPEED: 1680,          // px/s (1.4x the launch speed; was 1400, then 2100; 2026-12-23)
  BALL_RESTITUTION: 0.95,
  // shot input (UI side; the sim only sees integer vx, vy)
  MAX_LAUNCH_SPEED: 1200,   // px/s at 100% power (was 1000, then 1500; lowered with gentler grass, 2026-12-23)
  MIN_POWER_PCT: 5,
  POWER_STEP_PCT: 1,
  ANGLE_STEP_DEG: 0.5,
  MAX_PULL_SCREEN_PX: 170,  // pull distance for 100% power, in screen px (was 180, then 300; 2026-12-24)
  POWER_CURVE: 2,           // power = MIN + (pull fraction)^curve * (100 - MIN), 2026-12-24
  DEAD_ZONE_SCREEN_PX: 14,
  PREVIEW_LENGTH: 192,      // px at 100% power; scales with power; stops at walls and border only
  // surfaces: each substep v = v * (1 - damping * h), then speed -= rolling * h
  TERRAIN: {
    grass: { id: 0, damping: 0.8,  rolling: 30 },   // was 1.1 / 40; the ball keeps rolling longer (2026-12-23)
    ice:   { id: 1, damping: 0.3,  rolling: 12 },   // 0.12 / 4 until 2027-01-01 (slid too far)
    sand:  { id: 2, damping: 6.0,  rolling: 220 },
    water: { id: 3, hazard: true },
  },
  WALL_RESTITUTION: 0.85,
  WATER_INSET: 4,           // px the ball center must be inside water (on every axis) before it splashes
  // zones
  BOOST_FACTOR: 1.6,
  BOOST_MIN_SPEED: 30,
  ARROW:       { accel: 220,  disableEntries: 3, disableWindowS: 4 },
  SUPER_ARROW: { accel: 1200, disableEntries: 3, disableWindowS: 4 },
  // hole
  HOLE_RADIUS: 16,             // the drawn hole
  HOLE_CAPTURE_RADIUS: 20,     // 2027-01-01: the hole was too hard to sink (was HOLE_RADIUS, 420, 30, 400)
  HOLE_MAX_CAPTURE_SPEED: 700,
  HOLE_PULL_RADIUS: 48,
  HOLE_PULL_ACCEL: 900,
  // obstacles
  DAMAGE_PER_SPEED: 0.1,
  // shot end
  SETTLE_SPEED: 12,         // px/s
  SETTLE_TIME_S: 0.3,
  PIN_MOVE_EPS: 0.5,        // px
  PIN_TIME_S: 1.0,
  MAX_SHOT_TIME_S: 25,
};
```

## 1.4 The simulation step

The sim is a set of pure functions over plain data (arrays and numbers only):

- `createState(map, firstShooter)`
- `placeBall(state, player, x, y)` returns true or false
- `fireShot(state, player, vx, vy)` returns true or false
- `step(state)` advances exactly one fixed step (DT) and appends to `state.events`
- `isShotDone(state)`, `resolveTurn(state)`, `hashState(state)`, `getResult(state)`

Each step runs n substeps, where `n = clamp(ceil(reachableSpeed * DT / MAX_SUBSTEP_DIST), 1, MAX_SUBSTEPS)` and `h = DT / n`. Because n depends only on state, it is deterministic.

`reachableSpeed = min(MAX_SPEED, fastestBallSpeed * BOOST_FACTOR + (SUPER_ARROW.accel + HOLE_PULL_ACCEL) * DT)` is the fastest any ball could go during this step (a boost can multiply speed mid-step, arrows and the hole pull can add to it). Sizing substeps from it keeps every substep move within MAX_SUBSTEP_DIST, so the no-tunneling rule in 1.5 holds even through a boost. (Decided 2026-12-21; the design pack's original formula used fastestBallSpeed alone.) Each substep runs in this exact order, with balls in index order:

1. Look up the terrain tile and zone cell under each ball center.
2. Zone effects: boost on entry, arrow acceleration from enabled cells.
3. Surface: damping, then rolling deceleration. Speed never goes below zero.
4. Hole pull.
5. Cap speed at MAX_SPEED, then move each ball by v * h.
6. Collisions, up to MAX_COLLISION_PASSES passes: ball vs world border and walls (array order), ball vs live obstacles (ascending id, shapes in listed order), ball vs ball. Push overlaps out after each pass.
7. Remove obstacles whose health reached zero (their final bounce was already applied).
8. Hole capture, then water check.

Settle bookkeeping (section 1.9) runs once per full step.

## 1.5 Collisions

- Ball vs convex polygon: find the closest point on the polygon boundary to the ball center. If the center is inside the polygon, use the edge with the smallest penetration. The normal is n = normalize(center - closest). An edge hit gives the edge normal. A corner hit gives the corner-to-center direction, so corner strikes deflect at sharp, learnable angles.
- Response: if dist < BALL_RADIUS the ball overlaps. If it is approaching (v·n < 0), set v = v - (1 + e) * (v·n) * n, then push the ball out along n by the overlap. e is WALL_RESTITUTION for walls and the obstacle type's restitution for obstacles. Impact speed is -(v·n) before reflection. Only the normal component is scaled by e and the tangential component is kept, so a 45 degree hit leaves at atan(e) ≈ 40.4 degrees from the wall, not exactly mirrored. This is intended (decided 2026-12-21); Stage 1's "mirrored angle" check means this rule.
- Obstacle damage: damage = impact * DAMAGE_PER_SPEED (every hit counts, however slow; the minHitSpeed threshold was removed by the user's choice, 2026-12-21), applied once per obstacle per substep (use the largest impact if several shapes touch). Always emit obstacleHit. If health reaches 0, emit obstacleSmashed and remove the obstacle in step 7, so the final hit still bounces the ball.
- Ball vs ball (equal mass): n points from A to B. If approaching, j = (1 + BALL_RESTITUTION) * ((vA - vB)·n) / 2, then vA -= j*n and vB += j*n, and each ball is pushed out by half the overlap. Only balls that are in play (resting or moving) collide. Sunk and unplaced balls are ignored.
- World border: four implicit walls. The ball center stays within [BALL_RADIUS, W - BALL_RADIUS] and reflects with WALL_RESTITUTION.
- Walls: convex integer polygons. At load, precompute each edge's unit normal using sqrt. Obstacle shapes are converted to world points at load (position added; if flipX, negate x and reverse vertex order to keep the winding).
- No tunneling: a substep never moves a ball farther than MAX_SUBSTEP_DIST, which must stay at most half the ball radius. Thin walls and thin water strips are therefore safe.

## 1.6 Hole

- Let d be the distance from the ball center to the hole center and s the ball speed.
- Pull: if d < HOLE_PULL_RADIUS, add acceleration toward the hole center of HOLE_PULL_ACCEL * (1 - d / HOLE_PULL_RADIUS).
- Capture: the ball sinks if s < HOLE_MAX_CAPTURE_SPEED and d < HOLE_CAPTURE_RADIUS * (1 - s / HOLE_MAX_CAPTURE_SPEED). A slow ball sinks anywhere inside the rim. A faster ball must pass near the exact center. A ball faster than the max always skips over.
- A sunk ball leaves the sim and emits holeSink. The hole never blocks and has no collision, so both balls can sink in the same hole.
- Several holes (format 2): every hole within reach pulls, in map order, and the summed pull is applied; capture tests the holes in map order and the first that catches the ball takes it. holeSink carries the hole's index.

## 1.7 Zones

- Zone code per 32 px cell: 0 none, 1 boost, 2 to 9 arrow with direction 0 to 7, 10 to 17 super arrow with direction 0 to 7.
- Directions (y down): 0 E (1,0), 1 SE (c,c), 2 S (0,1), 3 SW (-c,c), 4 W (-1,0), 5 NW (-c,-c), 6 N (0,-1), 7 NE (c,-c), where c = 0.7071067811865476.
- Boost: on the step a ball center enters a boost cell and its speed is at least BOOST_MIN_SPEED, multiply the velocity by BOOST_FACTOR (direction unchanged), then cap at MAX_SPEED. It triggers on every entry and has no disable limit. A ball resting on a boost does nothing.
- Arrow and super arrow: while the ball center is in an enabled cell, add accel * dir * h to the velocity each substep. A super arrow is the same code with a bigger accel.
- Pass counters: each arrow cell stores the step numbers of recent entries. An entry is a ball center moving into the cell from another cell (any ball). If the entries within the last disableWindowS reach disableEntries, the cell is disabled until the shot ends. The entry that triggers the disable gets no force from that cell. Disabled cells exert no force and are drawn greyed out with a spark.
- Zones never affect the preview line. Arrows on water are invalid (the editor warns).

## 1.8 Ball states, placement and water

- Ball states: unplaced, resting, moving, sunk. Each ball also stores preShotX, preShotY and hasLanded (false until one of its shots finishes without touching water).
- Placement: a ball that is unplaced must be placed on the same turn it shoots. A valid spot is inside the start zone, inside the world, not on water, at least BALL_RADIUS + 1 from every wall and live obstacle, and at least 2 * BALL_RADIUS from the other ball. Placement is free, may change until the drag starts, and travels inside the shot message.
- Water: when a ball center is on water and so are the four points WATER_INSET px left, right, above and below it, emit waterSplash and take that ball out of play at once. (Changed 2026-12-21: the ball may go slightly into the water before it splashes. 2 * WATER_INSET + MAX_SUBSTEP_DIST must stay below TILE, so a fast ball can never skip over a one-tile strip; the sim checks this at load.) If hasLanded is false, the ball becomes unplaced and its owner places it again next turn. Otherwise it returns to preShotX/Y as resting. If that spot is occupied by the other ball, use the fixed spiral search below. A water reset costs no extra shot beyond the one already paid, and a partner ball knocked into water follows the same rules. The rest of the shot continues until all balls are done.
- Fixed spiral search: for ring r = 1, 2, 3..., iterate dy from -r to r, then dx from -r to r, in steps of 4 px, keeping offsets where max(|dx|, |dy|) = r. The first spot that passes the placement test wins.
  Interpretation (2026-12-21): ring 0 is the pre-shot spot itself, so the search is used exactly when that spot is taken. "The placement test" here means every placement rule except the start-zone rule (a pre-shot spot is usually outside the start zone): inside the world, not on water, clear of walls and live obstacles, and 2 * BALL_RADIUS from the other in-play ball. If no spot on the whole map passes, the ball becomes unplaced.

## 1.9 Shot end

A shot ends when every in-play ball is done. A ball is done when it is one of:

- Settled: its speed stayed under SETTLE_SPEED for SETTLE_TIME_S in a row, and it is not under an enabled arrow or super arrow. Set its velocity to zero and round its position.
- Pinned: it is under an enabled arrow but moved less than PIN_MOVE_EPS over PIN_TIME_S, for example pushed against a wall. Set its velocity to zero.

A ball under any enabled arrow, even a weak one, is never settled. At MAX_SHOT_TIME_S, zero all velocities and end the shot as a silent safety net (log a warning in debug mode). When a shot ends, reset the arrow pass counters and re-enable all arrows.

## 1.10 Turn and map-end rules

State: shotsUsed, shotLimit, turn (0 or 1), finalShot (null or a player index), ended.

- Before the first shot, the host picks firstShooter at random in lobby code. The sim never rolls dice. After that, turns alternate.
- Firing a shot is valid only for the player whose turn it is. It increments shotsUsed unless it is the final shot. If the ball is unplaced, the placement is applied first.
- When a shot ends, run resolveTurn in exactly this order (step() calls it itself on the step the shot ends, so both clients always resolve identically; calling it again before the next shot does nothing):
  1. Both balls sunk: the map ends.
  2. This shot was the final shot: the map ends.
  3. Exactly one ball is sunk and no final shot has been granted: grant it. finalShot is the owner of the remaining ball and turn becomes that player. The final shot happens even if the budget is spent, and even if that ball is unplaced (they place it first). It may be the same player who just shot.
  4. shotsUsed >= shotLimit: the map ends.
  5. Otherwise the turn passes to the other player.
- Smashing every obstacle does not end the map. Play continues until both balls are sunk or the budget is spent, because gold is still possible.
- A ball knocked into the hole by the partner counts as sunk, the same as sinking it yourself. If both sink on the same shot, the map ends with no final shot. Water resets never end the map by themselves.
- Result: smashPct = floor(100 * smashed / total). stars is how many entries of starThresholds are at most smashPct (0 to 3). gold is true only if smashed == total and both balls are sunk. Sinking both balls without clearing every obstacle earns no gold.

## 1.11 Events and the sound hooks

The sim appends events to state.events. The game drains the queue each frame and hands every event to the effects system and the audio manager. Data flows out of the sim and never back in.

- shotFired (player, vx, vy)
- ballPlaced (player, x, y)
- obstacleHit (id, type, x, y, speed, damage)
- obstacleSmashed (id, type, x, y, speed)

(Every event object has `type` set to its event name, so the obstacle's type travels as `obstacleType`; x, y is the obstacle's anchor and speed the impact speed.)
- wallHit (x, y, speed)
- ballHit (x, y, speed)
- waterSplash (player, x, y)
- holeSink (player, hole, x, y)
- terrainChanged (player, from, to)
- boostTriggered (player, cell)
- arrowEntered (player, cell, kind)
- arrowDisabled (cell)
- shotEnded, finalShotGranted (player), mapEnded (result)

Sound (added 2027-01-01): game/audio.js plays the events with the Web Audio API. Sounds are named in data/assets.json `sounds` (name -> file under basePath); a sound that is missing or cannot be decoded stays silent. On load each clip's leading silence is skipped and its level evened out (its loudest 100 ms brought to the same RMS, never past clipping), so recordings need no trimming; per-sound volumes are in SOUND_VOLUME in game/audio.js, with the made-up sounds lower because hiss and high tones sound louder to the ear. shotFired plays `shoot` (the recording is a 100% shot; softer shots are quieter, a little higher and low-pass filtered), wallHit, ballHit (the same wall bounce) and a non-fatal obstacleHit play `bounce` scaled by impact speed (touches under 25 px/s are silent), obstacleSmashed plays the type's smashSound or else the generic `smash`, `place` plays when the local player's tap puts the ball in the start zone (not on ballPlaced, which the sim emits only at the shot), waterSplash `water`, holeSink `hole`, boostTriggered `zap`, arrowEntered `wind` (a soft, low gust, one at a time; a super arrow is a little louder and deeper), and terrainChanged into sand plays `sand` when the ball is faster than 60 px/s. At each turn start that is the local player's (every turn in hot-seat), a subtle `ping` plays. The results screen plays `star` (a marimba note with a light maracas shake, climbing do, re, mi) as each star pops and `platinum` (sol, do, mi, sol over a maracas roll) on the platinum reveal, or `noStars` (three tired maracas shakes) when no star was earned. Obstacle types' hitSound and smashSound name entries of `sounds`. tools/make_sounds.py generates wind, zap, sand and the maracas. No sound call may ever appear inside shared/sim/.

Visual effects use the same events. Rendering code may use Math.random.

- obstacleHit: a brief white flash on that sprite, about 100 ms, with brightness scaled by speed so soft taps barely register.
- obstacleSmashed: a burst of small particles in the obstacle's palette, a quick scale pop, and a light screen shake scaled by speed.
- waterSplash, holeSink, ballHit, boostTriggered, arrowDisabled: small particle or ring effects.
- Water return (decided 2026-12-21, presentation only): on waterSplash the ball is hidden while a pixel splash (droplets and ripple rings) plays for 1 s, then it reappears at the splash spot and slides back to where the sim put it (0.6 s; a never-landed ball slides back to its placement spot and fades, since it must be placed again). Nobody can aim, and the next turn (pass banner, camera) and the results screen wait, until it finishes. The sim is unaffected: it returned the ball at the splash.
- Particles are pooled with a hard cap of about 400.

## 1.12 State hash and map hash

- hashState(state) is FNV-1a 32-bit over integers only (bitwise operators and Math.imul are allowed for hashing). It covers shotsUsed, turn, finalShot, ended; for each ball its state, round(x * 256), round(y * 256) and hasLanded; for each obstacle in id order its alive flag and round(health * 256). It returns 8 hex characters.
- mapHash(map) hashes JSON.stringify(map) of the parsed map. Both players exchange it at the start, so a stale cached map file is caught immediately.

## 1.13 Map file format (v1)

The game and the editor read and write exactly this. The file is strict JSON.

```json
{
  "format": "smashgolf-map",
  "formatVersion": 2,
  "id": "xmas-01",
  "name": "Frosty Garden",
  "author": "you",
  "mapVersion": 1,
  "backgroundColor": "#5f7f10",
  "world": { "tilesW": 80, "tilesH": 120 },
  "shotLimit": 5,
  "starThresholds": [50, 80, 100],
  "terrain":   { "runs": [[0, 4000], [3, 160], [0, 5440]] },
  "zones":     { "runs": [[0, 2000], [5, 40], [0, 360]] },
  "startZone": { "runs": [[0, 9000], [1, 300], [0, 300]] },
  "walls": [ { "points": [[0,0],[1280,0],[1280,16],[0,16]] } ],
  "obstacles": [ { "id": 1, "type": "gnome", "x": 320, "y": 512, "flipX": false } ],
  "holes": [ { "x": 640, "y": 300 } ]
}
```

Field rules:

- format is always smashgolf-map and formatVersion is 2. Version 2 (2026-12-25) replaced the single `"hole": {x, y}` with the list `"holes"`, so a map can have several flags. Version 1 files still load: their one hole becomes a list of one. The editor always saves version 2. A loader that sees a higher version stops with a clear message.
- id uses lowercase letters, digits and dashes. mapVersion is an integer you bump on any gameplay change. Saved stars are stored per id plus mapVersion.
- world.tilesW and tilesH are even, between 16 and 256.
- terrain.runs: row-major run-length pairs [value, count] over tiles. Values: 0 grass, 1 ice, 2 sand, 3 water. Counts must total tilesW * tilesH.
- zones.runs: row-major over 32 px cells, a grid of (tilesW / 2) x (tilesH / 2). Values follow section 1.7. Counts must total the cell count.
- startZone.runs: row-major over tiles, values 0 or 1.
- walls: convex polygons with integer points, at least 3 each. The loader normalizes winding and rejects concave shapes. The editor auto-splits concave drawings. The world border is implicit and always present, so painted walls only need to cover the visible edges.
- obstacles: unique positive integer id, a type from obstacle-types.json, integer x, y for the ground anchor point, and flipX. The sim processes obstacles in ascending id.
- holes: 1 to MAX_HOLES (8) holes, each with integer x, y. A ball may sink in any of them; they all count the same.
- shotLimit is an integer of at least 1. starThresholds are three ascending integers from 1 to 100: the smashed percentages needed for 1, 2 and 3 stars. Tune them per map.

Validation. `validateMap(map, types)` returns `{ errors, warnings }` and is used by both apps.

- Errors (the map will not load): bad dimensions or run totals, unknown obstacle type, duplicate ids, a concave wall, no hole or more than 8, a hole or obstacle outside the world, a hole on water or inside a wall, empty start zone, thresholds not ascending, shotLimit below 1, zero obstacles.
- Warnings: start zone too small for two balls, or touching water or walls; arrows on water; boosts on water (added 2026-12-25); an obstacle overlapping water, a wall, a hole or another obstacle; two holes whose pulls overlap; shotLimit below one quarter of the obstacle count (probably unwinnable).

## 1.14 Obstacle types file (data/obstacle-types.json)

```json
{
  "version": 1,
  "types": {
    "gnome": {
      "label": "Garden gnome",
      "health": 8, "restitution": 0.4,
      "shapes": [ [[-8,-6],[8,-6],[8,6],[-8,6]] ],
      "hitSound": null, "smashSound": null
    },
    "tree": {
      "label": "Pine tree",
      "health": 70, "restitution": 0.35,
      "shapes": [ [[-6,-8],[6,-8],[8,0],[6,8],[-6,8],[-8,0]] ],
      "hitSound": null, "smashSound": null
    },
    "car": {
      "label": "Parked car",
      "health": 140, "restitution": 0.5,
      "shapes": [ [[-30,-14],[30,-14],[36,-4],[36,8],[-36,8],[-36,-4]] ],
      "hitSound": null, "smashSound": null
    }
  }
}
```

- Shapes are convex polygons, clockwise on screen, in local px relative to the ground anchor (the point on the ground where the sprite stands). Use the footprint at the base: a tree's trunk bounces the ball and its branches are only art. A concave object uses several shapes.
- health and restitution drive the damage rule in 1.5. For now (user's choice, 2026-12-24) every type uses health 0.1 and restitution 0.7 (0.5 until 2027-01-01): every obstacle bounces the same and smashes on its first hit. The generator keeps the earlier per-type values for later tuning. Intent: gnomes and cats die to a light tap, trees need a hard hit or two, cars need a hard hit or several. Sharp corners are encouraged, because they make bank shots interesting.
- Art is not stored here. The sprite, anchor and scale live in the asset manifest under the same type name.

## 1.15 Asset manifest (data/assets.json)

```json
{
  "version": 1,
  "basePath": "assets/",
  "terrain": {
    "grass": { "file": "terrain/grass.png", "fallbackColor": "#8ab814" },
    "ice":   { "file": "terrain/ice.png",   "fallbackColor": "#c5e3f5" },
    "sand":  { "file": "terrain/sand.png",  "fallbackColor": "#e8d28a" },
    "water": { "file": "terrain/water.png", "fallbackColor": "#1fa5ff" }
  },
  "walls":     { "pattern": "walls/brick.png", "fallbackColor": "#d98a2b" },
  "startZone": { "pattern": "zones/start.png", "borderColor": "#ffffff" },
  "zones": {
    "boost":         { "file": "zones/boost.png" },
    "arrow":         { "file": "zones/arrow.png" },
    "superArrow":    { "file": "zones/super-arrow.png" },
    "arrowDisabled": { "file": "zones/arrow-off.png" }
  },
  "balls": [
    { "file": "balls/p1.png", "fallbackColor": "#a020f0" },
    { "file": "balls/p2.png", "fallbackColor": "#f04a2a" }
  ],
  "hole": { "file": "hole/hole.png", "flagFile": "hole/flag.png", "flagAnchor": [4, 60] },
  "obstacles": {
    "gnome": {
      "file": "obstacles/gnome.png", "anchor": [32, 60], "scale": 0.5,
      "palette": ["#d33a2f", "#ffffff", "#3a7d44"]
    }
  }
}
```

- You supply the art. Every entry has a fallback (a flat color, or a shape drawn from the collision polygon), so the game runs before any art exists. A missing file logs a warning and uses the fallback. It never crashes and never affects physics.
- anchor is the pixel in the image that sits on the obstacle's ground anchor. scale lets you draw art at 2x so it stays sharp on dense screens.
- Arrow art points east. The renderer rotates it in 45 degree steps.
- palette colors feed the smash particle burst. There are no damaged-state sprites.
- Preload everything behind a loading screen.

(Smolf's art uses stone walls, not brick: `walls/stone.png`. The manifest above is the pack's example.)

Smolf's manifest additions (decided 2026-12-21; all optional, so the pack's example still loads):
- Any image entry may set `scale` (world px per image px, default 0.5 = art drawn at 2x). Smolf's ball uses 0.625 (its 8 px pack frame comes out 20 px across) and the hole 0.8 (its oval covers the 32 px hole). The flag has `flagScale` (Smolf: 1).
- Zone entries may give `dirFiles`: 8 images in direction order (E, SE, S, SW, W, NW, N, NE) instead of rotating one east-pointing `file`, so hand-drawn diagonals stay crisp. `superArrowDisabled` is the greyed super arrow (falls back to the `arrowDisabled` color).
- `walls.outlineColor` sets the wall outline. Obstacle `anchor` defaults to the bottom center of the image.
- The game runs with `?noart=1` to check every fallback.

## 1.16 Rendering rules

- Draw order: background color, terrain, start zone, zones, walls, hole, then everything y-sorted together (obstacles, balls and the flag, sorted by ground y), then particles, then the HUD.
- Terrain is pre-rendered into cached 512 px chunks, and only visible chunks are drawn. (Smolf renders every chunk behind the loading screen when a map starts, at 1 canvas px per world px, which keeps every pack pixel; chunks overlap by 2 px so no seams show. Zones, walls and the hole are drawn per frame on top, culled to the view, so disabled arrows can change art.) Physics uses whole tiles. The visible edge between terrains is smoothed from the same grid (marching squares, filling the shape with the terrain texture) and never strays more than half a tile from the physics boundary. (Smolf: grass is the base fill, then ice, sand and water in that order, each drawn with a mask that also includes the layers after it, so two non-grass terrains never leave a grass gap; corners are cut at edge midpoints and saddles stay split. tests/render.test.mjs checks the half-tile bound on random maps.)
- Ground variety (2027-01-01, shared/render/variation.js, drawn into the chunks, so game and editor match): soft light and shade patches from value noise, dithered on the art's 2 px grid with a 4x4 Bayer pattern, and sparse art-pixel details per terrain (grass tufts and flowers, sand pebbles and ripples, ice sparkles and cracks, water glints), only in tiles whose four neighbours are the same terrain. Placement comes from a hash of the tile position, so a map always looks the same. `"groundVariation": false` in data/assets.json turns it off.
- Camera button (2027-01-01): one button toggles whole-map mode, which then stays for the rest of the match (turn starts, shots and closing an overlay return to the whole map), or returns to following the ball. It shows ◎ when pressing returns to the ball (in whole-map mode, or after the player dragged the view away), else ⤢. Keys: O toggles, R returns to the ball.
- Walls are drawn by filling each polygon with the repeating wall pattern, plus a darker outline.
- Border frame (2027-01-01, shared/render/frame.js): the sim already bounces the ball off the world's edges at WALL_RESTITUTION, so a 16 px stone frame is drawn just outside every edge the author has not lined with walls of their own (walls within 4 px of that edge covering 90% of it). The camera may show 16 px beyond each edge so the frame is visible. Render only: no sim or map change.
- The start zone is a checkered patch with a white border.
- Debug overlay (key D): collision polygons in red, tile grid, zone cells, ball radius, current state hash, and a live event log.

# Part 2: Project brief

You are helping me build Smolf (design-pack working title: Co-op Smash Golf): a 2D, top-down, turn-based online golf game for two players that runs in the browser and is hosted on GitHub Pages.

**The fantasy.** Two players share one shot budget. Maps are hand-built puzzles filled with obstacles such as gnomes, trees, cars and cats. The team smashes as many obstacles as possible before the shots run out. If everything is smashed and both balls end up in the hole, they earn a gold star.

**Core rules.** Exact numbers and behavior are in Part 1. Follow it literally.

- Each player has one ball. Turns alternate, the host picks the first shooter at random, and every shot draws from one shared budget stored in the map (shotLimit).
- Aiming is a slingshot pull-back. The player drags anywhere on screen, and the ball launches opposite to the pull. Power is the pull distance, mapped so that just past the dead zone is MIN_POWER_PCT and MAX_PULL_SCREEN_PX is 100%, along a POWER_CURVE so low powers get more of the pull (1% steps; the whole pull is usable, decided 2026-12-21). Angle snaps to 0.5 degrees. A small dead zone means a tap never fires. A second finger cancels the shot and turns the gesture into pan or pinch.
- A preview line is drawn from the ball in the launch direction. It starts at the ball's edge and its length is PREVIEW_LENGTH times the current power (192 px at 100%, 96 px at 50%; decided 2026-12-21, the design pack had a fixed length from the ball). It stops at walls and the map border only, passes through obstacles, shows no bounce, and ignores terrain, zones and balls. A readout beside the ball shows the power; there is no rubber band line (user's choice, 2026-12-24).
- Physics is deterministic, so a skilled player learns how a shot will play out. Terrain: grass, ice (slippery), sand (nearly stops the ball), water (hazard). Zones: boost, arrow, super arrow, where arrows disable after repeated passes.
- Balls start from a painted start zone. On a turn where their ball is not on the map, the player taps anywhere in the zone to place it, then shoots. If that first shot ends in water, the ball becomes unplaced and is placed again next turn.
- Obstacles have convex-polygon footprints and health. A ball bounces off every obstacle, including on the hit that smashes it. Walls are indestructible angled polygons. The two balls collide with each other.
- A ball that sinks is done. The other player then gets exactly one free final shot from where their ball sits, and the map ends. The map also ends when the budget runs out.
- Stars: 1 to 3 from the share of obstacles smashed (per-map thresholds), plus a gold star only for 100% smashed with both balls sunk. Stars are saved in localStorage.
- Maps are larger than the screen. The camera follows the ball, clamps to the map, and lets players pan and zoom.
- Online: two players, peer-to-peer over WebRTC, matched through a first-come queue (no codes, decided 2026-12-24), behind a transport interface. Both clients simulate from shot inputs (lockstep) and compare state hashes after every shot.
- Art comes from me through the asset manifest, with fallbacks for everything. Effects: a particle burst on smash and a white flash on a non-fatal hit. No damaged sprites. No sound in v1, but the event hooks are ready.

**Not in v1:** accounts, matchmaking, campaigns, a level-select UI beyond a stub, explosives, bumpers, portals, spectators, chat. (Sound was added after v1, 2027-01-01.)

## Online play (Stage 6, as built; decided 2026-12-21)

- Transport interface in game/net/transport.js (host, join, send, onMessage, onConnect, onDisconnect, close). PeerTransport (game/net/peer.js) uses the vendored PeerJS 1.5.5 (vendor/README.md: pinned, checksum-verified, MIT), loaded only when a player goes online, with peer ids `smolf-<slot>` on the public PeerJS signaling server and PeerJS's own STUN/TURN list. LoopbackTransport runs both players in one page or one Node process (`?net=loopback` puts two game frames on one in-memory network).
- Matchmaking (replaces room codes, 2026-12-24): QUEUE_SLOTS (10) fixed slots `q<PROTOCOL>-1..10`. A host picks a map, then takes the first free slot and waits. A guest tries the slots in order and joins the first host that takes it; with none, it looks again every 3 s. A host takes its first guest only; after that, only the same player id (a rejoin), and refuses anyone else with `error { code: 'busy' }`, so the guest moves on to the next slot. The transport screens each newcomer's first message (setScreen) before it replaces a link. The player id is random, kept per device in the settings, and left out of save exports. PROTOCOL is 2.
- The host is player 0 and is authoritative. Any disagreement (a hash mismatch at a shot end, or a shot refused by either side) makes the guest ask for the host's full state and adopt it (`sync`). The state travels without the map (both have it) and without the event queue.
- `start` also carries `typesHash` (mapHash of data/obstacle-types.json), because a stale obstacle-types file would desync as surely as a stale map; the guest refuses to start on any map id, version, hash or types mismatch. The host's chosen map is the one played.
- Shot sequence numbers are shared by both players. A remote shot waits until the local sim is idle and the water-return animation has finished, then applies in order. It is validated before anything changes: the sender's player, turn, integer velocity between MIN_POWER_PCT and full power, and a placement only when that ball is unplaced. A refused shot still uses its sequence number, so after the resync both sides agree on it.
- Heartbeat every 2 s from both a frame hook and a 500 ms timer, so it keeps going in a hidden tab. 8 s without any message shows a non-blocking "Waiting for your partner…" bar. A dropped connection pauses the game with an overlay. The guest retries every 3 s with the same slot and player id, and the host answers a rejoin (or a reloaded guest) with `start` (resume) and its full state. A guest that finds no room ends with "The host has left". Leaving sends `bye` first.
- After a map ends the host can Play again (a new random first shooter); the guest waits. Results are saved per device.
- Known limit: if the connection drops just after the guest fires, before the host gets the shot, the rejoin resync rolls the guest back to before that shot and it is their turn again.

## Polish (Stage 7, as built; decided 2026-12-21)

- game/audio.js subscribes to every sim event (tests/audio.test.mjs keeps its list equal to what the sim emits). Sounds are described in 1.11. The mute button (M) is saved in settings.
- Fast-forward (F or ⏩) sets FixedLoop.speed to 3 for the running shot only: three times as many whole steps per frame, never different steps. tests/audio.test.mjs and tests/browser.html check that hashes are unchanged.
- Effects: a combo pops up at a shot's end when it smashed two or more ("3 smashed in one shot!"), with x2, x3 floating over each extra smash. There is dust on hard obstacle hits, a gold ring and sparkles on a sink, sparks on ball and hard wall hits, a ring on boosts, and a grey ring and puff when an arrow switches off. Screen shake is skipped when the system asks for reduced motion.
- Menus (2026-12-24): the main menu has your name, Offline, Online (Host, Join) and Settings. Offline and Host open map selection, which shows each map's saved stars, best shots and plays. Settings has sound, export and import save, Reset all data (tap twice; keeps the device's online id) and the art credit.
- The ☰ menu (Esc) pauses hot-seat play and offers restart and leave. Online it does not pause, because the partner plays on. Errors while loading or starting a map show a friendly screen with Reload (and Back when the menu still works).
- GitHub Pages deployment (Stage 7 item 5) is on hold by the user's choice. All paths are already relative.

## Standing rules for every stage

1. Read SPEC.md first. If anything in a stage prompt conflicts with it, stop and ask.
2. Gameplay logic lives only in shared/sim/ and obeys section 1.2. UI code changes sim state only through placeBall and fireShot.
3. Every gameplay number lives in CONFIG. Do not hardcode numbers anywhere else.
4. Keep files small and single-purpose, ideally under 400 lines.
5. Never change the map format silently. If a change is needed, explain why, bump formatVersion, and update the validator.
6. Ask before adding any library. The only planned dependency is a vendored PeerJS in Stage 6.
7. At the end of each stage, report: files added or changed, how to run it, how to run the tests, and anything left undone or uncertain.
8. Do not build features from later stages.
