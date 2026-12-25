// Stage 6: two online clients in one process over LoopbackTransport. Each client runs the real
// sim headless; the host's sim runs slower than the guest's, so shots arrive while the other
// side is still simulating and must queue.
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { readJson, TYPES } from './helpers.mjs';
import { loadMap } from '../shared/map/loader.js';
import { createState, step, isShotDone, placeBall, fireShot, hashState, getResult, isValidPlacement, BALL } from '../shared/sim/index.js';
import { LoopbackNetwork } from '../game/net/transport.js';
import { NetSession, serializeState } from '../game/net/session.js';
import { PROTOCOL, STALE_MS, queueSlots, newPlayerId } from '../game/net/protocol.js';

const JSON01 = readJson('../maps/test-01.json');
const LOADED = loadMap(JSON01, TYPES);
const RT = LOADED.runtime;
const MAP_INFO = { mapId: JSON01.id, mapVersion: JSON01.mapVersion, mapHash: LOADED.hash, typesHash: 'types' };
const FIXTURE = readJson('./fixtures/shots-test-01.json'); // the recorded shots: they smash things
const SHOTS = FIXTURE.shots;
const quiet = { info() {}, warn() {}, error: (...a) => console.error(...a) };

const SLOTS = queueSlots(3);

function client(net, role, { clock, stepsPerPump, mapHash = MAP_INFO.mapHash, id, name }) {
  const c = { t: net.transport(), game: null, toasts: [], fired: 0, stepsPerPump };
  c.session = new NetSession({
    transport: c.t, role, rooms: SLOTS, name: name || (role === 'host' ? 'Hosty' : 'Guesty'), id: id || (role === 'host' ? 'H' : 'G'),
    mapInfo: MAP_INFO, now: () => clock.now, random: () => 0.7, log: quiet, searchEveryMs: 5,
    onStart: async (m) => {
      if (m.mapHash !== mapHash) throw new Error('Your copy of the map differs from the host\'s.');
      c.game = { state: createState(RT, m.firstShooter), busy: () => false, shotStarted() {}, adopted() { c.adoptions = (c.adoptions || 0) + 1; } };
      return c.game;
    },
  });
  c.session.on('toast', (t) => c.toasts.push(t));
  return c;
}

/** One frame for a client: run some sim steps, hand over events, tick, maybe take its turn. */
function pump(c, clock) {
  const g = c.game;
  if (g) {
    for (let i = 0; i < c.stepsPerPump && !isShotDone(g.state); i++) step(g.state);
    c.session.onEvents(g.state.events.splice(0));
  }
  c.session.tick(clock.now);
  if (g && c.session.canLocalAim()) {
    const s = g.state, p = c.session.local;
    let placement = null;
    if (s.balls[p].state === BALL.UNPLACED) {
      for (let k = -1; !placement; k++) { // the recorded spot, else the first free one along the zone
        const [x, y] = k < 0 ? FIXTURE.place : [72 + (k % 6) * 16, 568 + Math.floor(k / 6) * 16];
        if (isValidPlacement(s, p, x, y)) placement = [x, y];
      }
      assert.ok(placeBall(s, p, ...placement));
    }
    const [vx, vy] = SHOTS[c.fired++ % SHOTS.length];
    assert.ok(fireShot(s, p, vx, vy), 'local shot accepted');
    c.session.localShot({ placement, vx, vy });
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

async function connect(net, clock, opts = {}) {
  const host = client(net, 'host', { clock, stepsPerPump: 40, ...opts.host });
  const guest = client(net, 'guest', { clock, stepsPerPump: 150, ...opts.guest });
  await host.session.open();
  await guest.session.open();
  for (let i = 0; i < 5; i++) await tick();
  return { host, guest };
}

/** Plays frames until both maps end (or `until` says stop). */
async function play(pair, clock, { until = null, maxFrames = 20000, each = null } = {}) {
  for (let f = 0; f < maxFrames; f++) {
    clock.now += 16;
    pump(pair.host, clock);
    pump(pair.guest, clock);
    if (each) each(f);
    await tick();
    if (until ? until() : pair.host.game.state.ended && pair.guest.game.state.ended) return f;
  }
  throw new Error('the match did not finish');
}

test('queue slots carry the protocol version; player ids are random', () => {
  const slots = queueSlots();
  assert.equal(slots.length, 10);
  assert.ok(slots.every((s) => s.includes(String(PROTOCOL))));
  assert.equal(new Set(slots).size, slots.length);
  assert.notEqual(newPlayerId(), newPlayerId());
});

test('the first guest joins the first waiting host; the next guest goes to the next host', async () => {
  const clock = { now: 0 };
  const net = new LoopbackNetwork();
  const h1 = client(net, 'host', { clock, stepsPerPump: 40, id: 'H1' });
  const h2 = client(net, 'host', { clock, stepsPerPump: 40, id: 'H2' });
  await h1.session.open();
  await h2.session.open();
  assert.deepEqual([h1.session.room, h2.session.room], [SLOTS[0], SLOTS[1]], 'hosts take free slots in order');
  const g1 = client(net, 'guest', { clock, stepsPerPump: 150, id: 'G1', name: 'Ann' });
  await g1.session.open();
  const g2 = client(net, 'guest', { clock, stepsPerPump: 150, id: 'G2', name: 'Bo' });
  await g2.session.open();
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(g1.session.room, SLOTS[0]);
  assert.equal(g2.session.room, SLOTS[1], 'host 1 is taken, so the second guest moves on');
  assert.deepEqual(h1.session.names, ['Hosty', 'Ann']);
  assert.deepEqual(h2.session.names, ['Hosty', 'Bo']);
  assert.equal(h1.session.status, 'playing');
  assert.equal(g1.session.status, 'playing', 'the refused guest did not disturb the first game');
});

test('a guest that finds nobody keeps looking and joins a host that turns up later', async () => {
  const clock = { now: 0 };
  const net = new LoopbackNetwork();
  const guest = client(net, 'guest', { clock, stepsPerPump: 150 });
  const statuses = [];
  guest.session.on('status', (s) => statuses.push(s));
  const opened = guest.session.open();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(guest.session.status, 'searching');
  const host = client(net, 'host', { clock, stepsPerPump: 40 });
  await host.session.open();
  await opened;
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(guest.session.status, 'playing');
  assert.equal(host.session.status, 'playing');
  assert.ok(!statuses.includes('lost') && !statuses.includes('failed'));
});

test('while a partner is away, a stranger is refused and the partner gets back in', async () => {
  const clock = { now: 0 };
  const net = new LoopbackNetwork();
  const pair = await connect(net, clock);
  await play(pair, clock, { until: () => pair.host.session.seq >= 2 && isShotDone(pair.host.game.state) });
  pair.guest.t.drop();
  const stranger = client(net, 'guest', { clock, stepsPerPump: 150, id: 'X' });
  stranger.session.open();
  for (let i = 0; i < 20; i++) await tick();
  assert.equal(stranger.session.game, null, 'the stranger did not get in');
  assert.equal(stranger.session.status, 'searching');
  stranger.session.end('');
  await play(pair, clock); // the guest's reconnect timer brings it back
  assert.equal(hashState(pair.host.game.state), hashState(pair.guest.game.state));
});

test('two clients play a full map with identical results and final hashes', async () => {
  const clock = { now: 0 };
  const pair = await connect(new LoopbackNetwork(), clock);
  const { host, guest } = pair;
  assert.equal(host.session.status, 'playing');
  assert.equal(guest.session.status, 'playing');
  assert.deepEqual(guest.session.names, ['Hosty', 'Guesty']);
  let queued = 0;
  await play(pair, clock, { each: () => { queued = Math.max(queued, host.session.queue.length + guest.session.queue.length); } });
  assert.equal(hashState(host.game.state), hashState(guest.game.state));
  assert.deepEqual(getResult(host.game.state), getResult(guest.game.state));
  assert.deepEqual(serializeState(host.game.state), serializeState(guest.game.state));
  assert.equal(host.toasts.length + guest.toasts.length, 0, 'no resync was needed');
  assert.ok(host.fired > 0 && guest.fired > 0, 'both players shot');
  assert.ok(queued > 0, 'at least one shot arrived while the other sim was still running');
  console.log(`       ${host.fired + guest.fired} shots, result ${JSON.stringify(getResult(host.game.state))}`);
});

test('after a map the host can pick another; the guest hears it and starts the new map', async () => {
  const clock = { now: 0 };
  const pair = await connect(new LoopbackNetwork(), clock);
  await play(pair, clock);
  const heard = [];
  pair.guest.session.on('choosing', (on) => heard.push(on));
  pair.host.session.choosing(true);
  pair.host.session.choosing(false);
  pair.host.session.choosing(true);
  const next = { ...MAP_INFO, mapId: 'other-map' };
  await pair.host.session.beginMatch(next);
  for (let i = 0; i < 5; i++) await tick();
  assert.deepEqual(heard, [true, false, true]);
  assert.equal(pair.guest.session.startMsg.mapId, 'other-map');
  assert.equal(pair.guest.game.state.ended, false, 'a fresh map on the guest');
  assert.equal(pair.guest.session.seq, 0);
  assert.equal(pair.guest.session.status, 'playing');
});

test('a forced desync is detected at the next shot end and recovers on its own', async () => {
  const clock = { now: 0 };
  const pair = await connect(new LoopbackNetwork(), clock);
  const { host, guest } = pair;
  let mutated = false;
  await play(pair, clock, {
    each: () => {
      // after the first shot: secretly move the guest's resting ball 3 px
      if (!mutated && host.session.seq >= 1 && isShotDone(guest.game.state) && guest.session.seq >= 1) {
        const b = guest.game.state.balls.find((x) => x.state === BALL.RESTING);
        if (b) { b.x += 3; mutated = true; }
      }
    },
  });
  assert.ok(mutated);
  assert.ok(guest.toasts.includes('Resynced with the host'), 'the guest resynced');
  assert.ok(guest.adoptions >= 1);
  assert.equal(hashState(host.game.state), hashState(guest.game.state), 'equal again by the end');
});

test('a dropped guest reconnects to the same host and catches up', async () => {
  const clock = { now: 0 };
  const pair = await connect(new LoopbackNetwork(), clock);
  const { host, guest } = pair;
  let dropped = false, sawLost = false;
  await play(pair, clock, {
    each: () => {
      if (!dropped && host.session.seq >= 2 && !isShotDone(host.game.state)) { guest.t.drop(); dropped = true; }
      if (dropped && host.session.status === 'lost') {
        sawLost = true;
        assert.equal(host.session.canLocalAim(), false, 'nobody aims while the partner is gone');
      }
    },
  });
  assert.ok(dropped && sawLost, 'the host saw the partner disconnect');
  assert.equal(host.session.status, 'playing');
  assert.equal(guest.session.status, 'playing');
  assert.equal(hashState(host.game.state), hashState(guest.game.state));
});

test('a reloaded guest (new session, same player id) resumes the running map', async () => {
  const clock = { now: 0 };
  const net = new LoopbackNetwork();
  const pair = await connect(net, clock);
  await play(pair, clock, { until: () => pair.host.session.seq >= 3 && isShotDone(pair.host.game.state) });
  pair.guest.t.drop();
  const fresh = client(net, 'guest', { clock, stepsPerPump: 150 });
  await fresh.session.open();
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(fresh.session.seq, pair.host.session.seq);
  pair.guest = fresh;
  await play(pair, clock);
  assert.equal(hashState(pair.host.game.state), hashState(fresh.game.state));
});

test('the guest refuses to start on a map hash mismatch, with a clear message', async () => {
  const clock = { now: 0 };
  const { host, guest } = await connect(new LoopbackNetwork(), clock, { guest: { mapHash: 'stale000' } });
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(guest.session.status, 'ended');
  assert.match(guest.session.message, /map differs/);
  assert.equal(host.session.status, 'ended');
  assert.match(host.session.message, /reload/);
});

test('a shot that breaks the rules is rejected and the guest adopts the host state', async () => {
  const clock = { now: 0 };
  const pair = await connect(new LoopbackNetwork(), clock);
  const { host, guest } = pair;
  // forge a guest shot out of turn while it is the host's turn (or an impossible speed)
  await play(pair, clock, { until: () => isShotDone(host.game.state) && isShotDone(guest.game.state) && host.session.seq >= 1 && guest.session.queue.length === 0 });
  const before = hashState(host.game.state);
  guest.session.seq += 1;
  guest.t.send({ type: 'shot', seq: guest.session.seq, player: 1, placement: null, vx: 5000, vy: 0 });
  for (let i = 0; i < 10; i++) { clock.now += 16; pump(host, clock); await tick(); }
  assert.equal(hashState(host.game.state), before, 'the host did not apply it');
  for (let i = 0; i < 10; i++) await tick();
  assert.equal(guest.session.seq, host.session.seq, 'the guest took the host\'s sequence');
  await play(pair, clock);
  assert.equal(hashState(host.game.state), hashState(guest.game.state));
});

test('a silent partner shows "waiting" without dropping; hearing them again clears it', async () => {
  const clock = { now: 0 };
  const { host, guest } = await connect(new LoopbackNetwork(), clock);
  clock.now += STALE_MS + 100;
  host.session.tick(clock.now); // the guest has been silent (a hidden tab, say)
  assert.equal(host.session.status, 'stale');
  guest.session.tick(clock.now); // its heartbeat arrives
  await tick();
  assert.equal(host.session.status, 'playing');
});

test('protocol version is checked on hello', async () => {
  assert.equal(typeof PROTOCOL, 'number');
  const clock = { now: 0 };
  const net = new LoopbackNetwork();
  const host = client(net, 'host', { clock, stepsPerPump: 40 });
  await host.session.open();
  const t = net.transport();
  const got = [];
  t.onMessage((m) => got.push(m));
  await t.join(SLOTS[0]);
  t.send({ type: 'hello', protocol: PROTOCOL + 1, name: 'old' });
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(got[0].type, 'error');
  assert.equal(host.game, null, 'no map started');
});

run();
