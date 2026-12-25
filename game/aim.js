// Slingshot aim math (UI side; may use trig). Pure, so tests can run it in Node.
// Input is a drag in screen px; output is the snapped shot with integer vx, vy.

import { CONFIG } from '../shared/config.js';

/**
 * startX/Y: where the drag began; curX/Y: where the pointer is now (screen px).
 * Returns null inside the dead zone (a tap never fires), else
 * { power, angleDeg, vx, vy, dirX, dirY } where angleDeg is counter-clockwise from east
 * as seen on screen, and dirX/dirY is the unit launch direction in world axes (y down).
 */
export function aimFromDrag(startX, startY, curX, curY) {
  const dx = curX - startX, dy = curY - startY;
  const dist = Math.hypot(dx, dy);
  if (dist < CONFIG.DEAD_ZONE_SCREEN_PX) return null;

  const step = CONFIG.POWER_STEP_PCT;
  // the whole pull is usable: just past the dead zone is MIN_POWER_PCT, MAX_PULL_SCREEN_PX is 100%;
  // the curve spreads the low powers over more of the pull (fine putts) and reaches 100% sooner
  const DZ = CONFIG.DEAD_ZONE_SCREEN_PX, MIN = CONFIG.MIN_POWER_PCT;
  const frac = (Math.min(dist, CONFIG.MAX_PULL_SCREEN_PX) - DZ) / (CONFIG.MAX_PULL_SCREEN_PX - DZ);
  let power = Math.round((MIN + Math.pow(frac, CONFIG.POWER_CURVE) * (100 - MIN)) / step) * step;
  power = Math.max(MIN, Math.min(100, power));

  // launch opposite to the pull
  let angleDeg = (Math.atan2(dy, -dx) * 180) / Math.PI;
  angleDeg = Math.round(angleDeg / CONFIG.ANGLE_STEP_DEG) * CONFIG.ANGLE_STEP_DEG;
  angleDeg = ((angleDeg % 360) + 360) % 360;

  const rad = (angleDeg * Math.PI) / 180;
  const dirX = Math.cos(rad), dirY = -Math.sin(rad);
  const speed = (CONFIG.MAX_LAUNCH_SPEED * power) / 100;
  // `+ 0` turns -0 into 0 so shot payloads stay clean
  return { power, angleDeg, vx: Math.round(dirX * speed) + 0, vy: Math.round(dirY * speed) + 0, dirX, dirY };
}
