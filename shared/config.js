// Every tunable gameplay number lives here (SPEC 1.3). Nothing else may hardcode one.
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
  MAX_SPEED: 1680,          // px/s (1.4x the full-power launch, room for boosts)
  BALL_RESTITUTION: 0.95,
  // shot input (UI side; the sim only sees integer vx, vy)
  MAX_LAUNCH_SPEED: 1200,   // px/s at 100% power
  MIN_POWER_PCT: 5,
  POWER_STEP_PCT: 1,
  ANGLE_STEP_DEG: 0.5,
  MAX_PULL_SCREEN_PX: 170,  // pull distance for 100% power, in screen px
  POWER_CURVE: 2,           // power rises with pull^curve: fine control low, full power without a huge pull
  DEAD_ZONE_SCREEN_PX: 14,
  PREVIEW_LENGTH: 192,      // px at 100% power; scales with power; stops at walls and border only
  // surfaces: each substep v = v * (1 - damping * h), then speed -= rolling * h
  TERRAIN: {
    grass: { id: 0, damping: 0.8,  rolling: 30 },
    ice:   { id: 1, damping: 0.3,  rolling: 12 }, // was 0.12 / 4 (slid ~7x as far as grass; now ~2.6x), 2027-01-01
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
  HOLE_RADIUS: 16,          // px, the drawn hole
  HOLE_CAPTURE_RADIUS: 20,  // px, how near a slow ball's centre must come to sink (2027-01-01: was the drawn 16)
  HOLE_MAX_CAPTURE_SPEED: 700, // px/s, faster balls skip over (was 420)
  HOLE_PULL_RADIUS: 48,     // px (was 30)
  HOLE_PULL_ACCEL: 900,     // px/s^2 at the centre (was 400)
  MAX_HOLES: 8,             // flags per map (format version 2); a ball may sink in any of them
  // obstacles
  DAMAGE_PER_SPEED: 0.1,
  // shot end
  SETTLE_SPEED: 12,         // px/s
  SETTLE_TIME_S: 0.3,
  PIN_MOVE_EPS: 0.5,        // px
  PIN_TIME_S: 1.0,
  MAX_SHOT_TIME_S: 25,
};
