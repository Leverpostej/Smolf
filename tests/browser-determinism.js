// Browser determinism check (Stage 7 cross-browser list): replays the recorded shots three ways
// (one step at a time, uneven chunks, the game's FixedLoop with uneven frames and fast-forward)
// and compares every hash with the golden file the Node test uses.
import { loadMap } from '../shared/map/loader.js';
import { createState, placeBall, fireShot, step, isShotDone, hashState, BALL } from '../shared/sim/index.js';
import { FixedLoop } from '../game/loop.js';
import { syncLookups } from '../shared/sim/state.js';

const out = document.getElementById('out');
document.getElementById('ua').textContent = navigator.userAgent;
const get = async (p) => (await fetch(p, { cache: 'no-cache' })).json();
const line = (ok, text) => {
  const li = document.createElement('li');
  li.innerHTML = `<span class="${ok ? 'pass' : 'fail'}">${ok ? 'PASS' : 'FAIL'}</span> `;
  li.append(text);
  out.append(li);
  return ok;
};

const CHUNKS = [1, 7, 3, 50, 2, 13, 120, 5, 1, 64];
const FRAMES = [0.016, 0.017, 0.033, 0.004, 0.25, 0.016, 2.5, 0.008, 0.1, 0.0167];
const STYLES = {
  'one step at a time': (s) => { while (!isShotDone(s)) step(s); },
  'uneven chunks': (s) => { let i = 0; while (!isShotDone(s)) { for (let k = 0; k < CHUNKS[i % CHUNKS.length]; k++) step(s); i++; } },
  'FixedLoop, uneven frames, fast-forward on and off': (s) => {
    const loop = new FixedLoop(s);
    loop.shotStarted();
    let i = 0;
    while (!isShotDone(s)) { loop.speed = i % 5 < 2 ? 3 : 1; loop.advance(FRAMES[i++ % FRAMES.length]); }
  },
};

async function main() {
  const [mapJson, types, fixture, features, golden] = await Promise.all([
    get('../maps/test-01.json'), get('../data/obstacle-types.json'), get('fixtures/shots-test-01.json'),
    get('fixtures/features-test-01.json'), get('golden/determinism.json'),
  ]);
  const MAP = loadMap(mapJson, types).runtime;
  let all = true;
  for (const [name, advance] of Object.entries(STYLES)) {
    const s = createState(MAP, 0);
    s.shotLimit = Number.MAX_SAFE_INTEGER; // practice: one player, no budget (as in the Node test)
    const hashes = [];
    for (const [vx, vy] of fixture.shots) {
      s.turn = 0;
      s.finalShot = null;
      if (s.balls[0].state === BALL.UNPLACED) placeBall(s, 0, ...fixture.place);
      if (s.balls[0].state === BALL.SUNK) break;
      fireShot(s, 0, vx, vy);
      advance(s);
      s.events.length = 0;
      hashes.push(hashState(s));
    }
    const bad = hashes.findIndex((h, i) => h !== golden.hashes[i]);
    const ok = bad < 0 && hashes.length === golden.hashes.length;
    all = line(ok, `${name}: ${hashes.length} recorded shots${ok ? '' : `, first difference at shot ${bad + 1}`}`) && all;
  }
  const fh = features.scenarios.map((sc) => {
    const s = createState(MAP, 0);
    Object.assign(s.balls[0], { state: BALL.RESTING, x: sc.start[0], y: sc.start[1], hasLanded: true });
    syncLookups(s, s.balls[0]); // as tests/helpers.mjs putBall does
    fireShot(s, 0, ...sc.shot);
    while (!isShotDone(s)) step(s);
    return hashState(s);
  });
  const fok = fh.every((h, i) => h === golden.features[i]);
  all = line(fok, `feature shots (boost, arrows, water, ice, hole): ${fh.length}`) && all;
  const v = document.getElementById('verdict');
  v.textContent = all ? 'PASS' : 'FAIL';
  v.className = all ? 'pass' : 'fail';
  console.log(`DETERMINISM ${all ? 'PASS' : 'FAIL'} ${navigator.userAgent}`);
}
main().catch((e) => { line(false, `error: ${e.message}`); console.log('DETERMINISM FAIL', e.message); });
