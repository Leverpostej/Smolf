// Online session (Stage 6): lockstep over a transport. DOM-free, so Node tests can run two of
// them against each other. The host is player 0 and holds the truth: on any disagreement the
// guest adopts the host's full state.
//
// Messages: hello, start, shot, reject, shotEnd, syncReq, sync, ping, bye, error.
//   hello   { protocol, name, id, rejoin }                       guest -> host on every connect
//   start   { protocol, mapId, mapVersion, mapHash, typesHash, firstShooter, names, resume, seq }
//   shot    { seq, player, placement: [x, y] | null, vx, vy }    the active player's shot
//   reject  { seq, reason }                                      a shot failed validation
//   shotEnd { seq, hash }                                        state hash when a shot ends
//   syncReq { seq } / sync { seq, state, reason }                guest asks, host sends its state
//   choosing { on }                                              host -> guest: picking the next map (or not)
//   ping {} / bye { reason } / error { code, message }   (code 'busy': that host already has a partner)
//
// Matchmaking: `rooms` is the list of queue slots. A host takes the first free one and waits; a
// guest tries them in order and stays with the first host that takes it. A host takes only its
// first guest, and after that only the same player id again (a rejoin).
//
// The game plugs in through onStart(startMsg) -> game, where game is
// { state, busy(), shotStarted(), adopted() }. The UI calls localShot() after its own fire,
// onEvents(events) with every drained sim event batch, and tick(nowMs) often (frames and a timer).

import { isShotDone, hashState, placeBall, fireShot, isValidPlacement, BALL } from '../../shared/sim/index.js';
import { PROTOCOL, HEARTBEAT_MS, STALE_MS, REJOIN_EVERY_MS, SEARCH_EVERY_MS, ACCEPT_TIMEOUT_MS, shotProblem } from './protocol.js';

/** Everything in the sim state except the map (both sides have it) and the event queue. */
export function serializeState(state) {
  const out = {};
  for (const k of Object.keys(state)) if (k !== 'map' && k !== 'events') out[k] = state[k];
  return JSON.parse(JSON.stringify(out));
}

/** Replace state's contents with serialized data, in place (the loop and HUD keep their reference). */
export function adoptState(state, data) {
  for (const k of Object.keys(data)) state[k] = JSON.parse(JSON.stringify(data[k]));
  state.events = [];
}

export class NetSession {
  /**
   * { transport, role: 'host' | 'guest', rooms (queue slots; or room for one), name, id (player id),
   *   onStart(startMsg) -> Promise<game>, mapInfo (host: { mapId, mapVersion, mapHash, typesHash }),
   *   now, random, log, searchEveryMs, acceptTimeoutMs }
   */
  constructor(opts) {
    this.t = opts.transport;
    this.role = opts.role;
    this.rooms = opts.rooms || [opts.room];
    this.room = null;
    this.name = opts.name;
    this.id = opts.id || opts.name;
    this.partnerId = null;    // host: the guest it plays with
    this.searchEveryMs = opts.searchEveryMs ?? SEARCH_EVERY_MS;
    this.acceptTimeoutMs = opts.acceptTimeoutMs ?? ACCEPT_TIMEOUT_MS;
    this.accepted = null;     // guest while trying a host: resolve(true | false)
    this.searching = false;   // guest: still looking for a host (drops and refusals just move on)
    this.onStartCb = opts.onStart;
    this.mapInfo = opts.mapInfo || null;
    this.now = opts.now || (() => Date.now());
    this.random = opts.random || Math.random;
    this.log = opts.log || console;
    this.local = this.role === 'host' ? 0 : 1;
    this.remote = 1 - this.local;
    this.names = [this.role === 'host' ? this.name : '', this.role === 'host' ? '' : this.name];
    this.game = null;
    this.startMsg = null;
    this.status = 'idle';
    this.message = '';
    this.connected = false;
    this.listeners = { status: [], toast: [], resync: [], choosing: [] };
    this.resetMatch();
    this.lastHeard = this.lastBeat = this.now();
    this.rejoinAt = 0;
    this.joining = false;
    this.inbox = Promise.resolve(); // messages are handled strictly one after another
    this.t.onMessage((m) => this.receive(m));
    this.t.onConnect(() => this.connectedNow());
    this.t.onDisconnect((r) => this.dropped(r));
    if (this.t.setScreen) this.t.setScreen((m) => this.screen(m));
  }

  /** Host: take a newcomer? Anyone while nobody has joined; after that only the same player. */
  screen(m) {
    if (!m || m.type !== 'hello') return false;
    return this.partnerId === null || m.id === this.partnerId;
  }

  resetMatch() {
    this.seq = 0;             // last shot applied (both players share one sequence)
    this.queue = [];          // remote shots waiting for the sim
    this.mine = {};           // seq -> my hash at that shot's end
    this.theirs = {};         // seq -> their hash
    this.syncPending = false;
  }

  on(kind, cb) { this.listeners[kind].push(cb); }
  emit(kind, ...a) { this.listeners[kind].forEach((cb) => cb(...a)); }

  setStatus(status, message = '') {
    if (this.status === 'ended' && status !== 'ended') return;
    this.status = status;
    this.message = message;
    this.emit('status', status, message);
  }

  send(type, body = {}) {
    return this.t.send({ type, ...body });
  }

  // ------------------------------------------------------------------ connecting

  async open() {
    try {
      if (this.role === 'host') await this.openHost();
      else await this.search();
    } catch (e) {
      this.setStatus('failed', e.message || String(e));
      throw e;
    }
  }

  /** Host: the first free queue slot. */
  async openHost() {
    this.setStatus('connecting', 'Joining the queue…');
    for (const room of this.rooms) {
      try {
        await this.t.host(room);
        this.room = room;
        this.setStatus('waiting', 'Waiting for someone to join…');
        return;
      } catch (e) {
        if (e.code !== 'room-taken') throw e;
      }
    }
    const e = new Error('The online queue is full right now. Try again in a minute.');
    e.code = 'queue-full';
    throw e;
  }

  /** Guest: try each slot in order until a host takes us; if none does, look again a bit later. */
  async search() {
    this.setStatus('searching', 'Looking for a game…');
    this.searching = true;
    try { await this.searchLoop(); } finally { this.searching = false; }
  }

  async searchLoop() {
    for (;;) {
      for (const room of this.rooms) {
        if (this.status === 'ended') return;
        try {
          await this.t.join(room);
        } catch (e) {
          if (e.code === 'no-room' || e.code === 'timeout') continue;
          throw e;
        }
        this.room = room;
        if (await this.waitAccepted()) return;
        if (this.t.hangUp) this.t.hangUp();
        this.connected = false;
        this.room = null;
        if (this.status === 'ended') return;
        this.setStatus('searching', 'Looking for a game…');
      }
      if (this.status === 'ended') return;
      this.setStatus('searching', 'Nobody is hosting yet. Still looking…');
      await new Promise((r) => setTimeout(r, this.searchEveryMs));
    }
  }

  /** Guest: true once the host starts the map with us, false if it is busy, drops or stays silent. */
  waitAccepted() {
    return new Promise((resolve) => {
      const timer = setTimeout(() => done(false), this.acceptTimeoutMs);
      const done = (ok) => { clearTimeout(timer); if (this.accepted === done) this.accepted = null; resolve(ok); };
      this.accepted = done;
    });
  }

  connectedNow() {
    this.connected = true;
    this.lastHeard = this.now();
    this.joining = false;
    if (this.role === 'guest') {
      this.send('hello', { protocol: PROTOCOL, name: this.name, id: this.id, rejoin: !!this.game });
      this.setStatus('starting', this.game ? 'Reconnected, catching up…' : 'Found a game, starting…');
    }
  }

  dropped(reason) {
    this.connected = false;
    if (this.searching) { if (this.accepted) this.accepted(false); return; } // try the next host
    if (this.status === 'ended' || this.status === 'failed') return;
    if (this.role === 'host') {
      this.setStatus('lost', 'Partner disconnected, waiting for them to rejoin…');
    } else {
      this.setStatus('lost', 'Lost the connection to the host. Reconnecting…');
      this.rejoinAt = this.now() + 500;
    }
    if (reason && reason.code !== 'network') this.log.info('[net] disconnected:', reason.message);
  }

  /** Guest: one reconnect attempt (tick() calls this on a timer while the link is down). */
  async rejoin() {
    if (this.joining || this.connected || this.role !== 'guest') return;
    this.joining = true;
    try {
      await this.t.join(this.room);
    } catch (e) {
      this.joining = false;
      if (e.code === 'no-room') this.end('The host has left, so the game is over.');
      else this.rejoinAt = this.now() + REJOIN_EVERY_MS;
    }
  }

  /** Leave on purpose: tells the other side, then closes (after a moment, so the bye gets out). */
  leave() {
    const told = this.connected && this.send('bye', { reason: this.role === 'host' ? 'host-left' : 'guest-left' });
    this.end('', told ? 300 : 0);
  }

  end(message, closeAfterMs = 0) {
    this.setStatus('ended', message);
    this.connected = false;
    if (closeAfterMs > 0) setTimeout(() => this.t.close(), closeAfterMs);
    else this.t.close();
  }

  // ------------------------------------------------------------------ starting a map

  /** Host: tell the guest the next map is being picked. */
  choosing(on = true) {
    if (this.role === 'host') this.send('choosing', { on: !!on });
  }

  on_choosing(m) {
    if (this.role === 'guest') this.emit('choosing', m.on !== false);
  }

  /** Host: start (or restart) the map with a random first shooter; mapInfo switches maps. */
  async beginMatch(mapInfo = null) {
    if (mapInfo) this.mapInfo = mapInfo;
    const firstShooter = this.random() < 0.5 ? 0 : 1; // lobby code: the sim never rolls dice
    this.startMsg = { protocol: PROTOCOL, ...this.mapInfo, firstShooter, names: this.names.slice(), resume: false, seq: 0 };
    this.resetMatch();
    this.send('start', this.startMsg);
    this.game = await this.onStartCb(this.startMsg);
    this.setStatus('playing');
  }

  receive(msg) {
    this.lastHeard = this.now();
    if (this.status === 'stale') this.setStatus('playing');
    if (!msg || typeof msg.type !== 'string') return this.inbox;
    const h = this['on_' + msg.type];
    if (!h) return this.inbox;
    // one at a time: a start that loads a map finishes before the sync or shot behind it
    this.inbox = this.inbox.then(() => h.call(this, msg)).catch((e) => this.log.error('[net]', msg.type, e));
    return this.inbox;
  }

  async on_hello(m) {
    if (this.role !== 'host') return;
    if (m.protocol !== PROTOCOL) {
      this.send('error', { code: 'protocol', message: 'The host is running a different version of Smolf. Both players should reload the page.' });
      return; // the guest ends on this error; the host keeps waiting for a matching guest
    }
    this.names[1] = String(m.name || 'Player 2').slice(0, 20);
    if (this.partnerId === null) this.partnerId = String(m.id || '');
    if (!this.game) {
      await this.beginMatch();
    } else { // a rejoin (or a reloaded guest): resume where the host is
      this.startMsg = { ...this.startMsg, names: this.names.slice(), resume: true, seq: this.seq };
      this.send('start', this.startMsg);
      this.sendSync('rejoin');
      this.setStatus('playing');
    }
  }

  async on_start(m) {
    if (this.role !== 'guest') return;
    if (m.protocol !== PROTOCOL) {
      this.end('The host is running a different version of Smolf. Both players should reload the page.');
      return;
    }
    this.names = m.names.slice();
    const sameMap = this.game && this.startMsg && this.startMsg.mapId === m.mapId && this.startMsg.mapHash === m.mapHash;
    this.startMsg = m;
    if (!(m.resume && sameMap)) {
      this.resetMatch();
      try {
        this.game = await this.onStartCb(m);
      } catch (e) {
        this.send('error', { code: 'map', message: `${this.name}'s copy of the map differs from yours, so the game cannot start. Both players should reload the page.` });
        if (this.accepted) this.accepted(true); // found the host; the failure is the answer
        this.end(e.message, 300);
        return;
      }
    }
    this.setStatus('playing');
    if (this.accepted) this.accepted(true);
  }

  // ------------------------------------------------------------------ shots

  /** Can the local player aim right now (their turn, link up, nothing queued or resyncing)? */
  canLocalAim() {
    const s = this.game && this.game.state;
    return !!s && this.connected && (this.status === 'playing' || this.status === 'stale') && !this.syncPending
      && this.queue.length === 0 && s.turn === this.local && !s.ended && isShotDone(s) && !this.game.busy();
  }

  /** The local player just fired (already applied locally). placement: [x, y] or null. */
  localShot({ placement, vx, vy }) {
    this.seq += 1;
    this.send('shot', { seq: this.seq, player: this.local, placement, vx, vy });
  }

  on_shot(m) {
    if (!Number.isInteger(m.seq) || m.seq <= this.seq || this.queue.some((q) => q.seq === m.seq)) return;
    this.queue.push(m);
    this.queue.sort((a, b) => a.seq - b.seq);
    this.drain();
  }

  /** Apply queued remote shots in order, each once the local sim and its effects are idle. */
  drain() {
    const g = this.game;
    while (g && this.queue.length && isShotDone(g.state) && !g.busy() && !this.syncPending) {
      const m = this.queue[0];
      if (m.seq <= this.seq) { this.queue.shift(); continue; }
      if (m.seq !== this.seq + 1) return; // a gap: wait for the missing one
      this.queue.shift();
      const problem = shotProblem(g.state, m, this.remote, isValidPlacement, BALL);
      this.seq = m.seq;
      if (problem) {
        this.log.warn(`[net] refused shot ${m.seq}: ${problem}`);
        this.send('reject', { seq: m.seq, reason: problem });
        this.disagree();
        continue;
      }
      if (m.placement) placeBall(g.state, m.player, m.placement[0], m.placement[1]);
      if (fireShot(g.state, m.player, m.vx, m.vy)) g.shotStarted();
    }
  }

  on_reject(m) {
    this.log.warn(`[net] the other player refused shot ${m.seq}: ${m.reason}`);
    this.disagree();
  }

  /** The two sims disagree: the guest asks for the host's state; the host waits to be asked. */
  disagree() {
    if (this.role === 'guest') this.requestSync();
  }

  // ------------------------------------------------------------------ checksums and resync

  onEvents(events) {
    if (!this.game || !events.some((e) => e.type === 'shotEnded')) return;
    const hash = hashState(this.game.state);
    this.mine[this.seq] = hash;
    this.send('shotEnd', { seq: this.seq, hash });
    this.compare(this.seq);
  }

  on_shotEnd(m) {
    this.theirs[m.seq] = m.hash;
    this.compare(m.seq);
  }

  compare(seq) {
    const a = this.mine[seq], b = this.theirs[seq];
    if (a === undefined || b === undefined) return;
    delete this.mine[seq];
    delete this.theirs[seq];
    if (a === b) return;
    this.log.warn(`[net] desync after shot ${seq}: mine ${a}, theirs ${b}`);
    this.disagree();
  }

  requestSync() {
    if (this.syncPending) return;
    this.syncPending = true;
    this.send('syncReq', { seq: this.seq });
  }

  on_syncReq() {
    if (this.role === 'host') this.sendSync('desync');
  }

  sendSync(reason) {
    if (this.game) this.send('sync', { seq: this.seq, state: serializeState(this.game.state), reason });
  }

  on_sync(m) {
    if (this.role !== 'guest' || !this.game) return;
    const before = serializeState(this.game.state);
    adoptState(this.game.state, m.state);
    this.seq = m.seq;
    this.queue = this.queue.filter((q) => q.seq > m.seq);
    this.mine = {};
    this.theirs = {};
    this.syncPending = false;
    this.game.adopted();
    if (m.reason === 'desync') {
      this.log.warn('[net] resynced to the host. Mine before:', before, 'host:', m.state);
      this.emit('toast', 'Resynced with the host');
      this.emit('resync', { before, host: m.state });
    }
    this.drain();
  }

  // ------------------------------------------------------------------ the rest

  on_ping() { /* lastHeard is updated for every message */ }

  on_bye() {
    if (this.role === 'guest') this.end('The host has left, so the game is over.');
    else { this.connected = false; this.setStatus('lost', 'Your partner left. Waiting for them to rejoin…'); }
  }

  on_error(m) {
    if (m.code === 'busy' && this.searching) { if (this.accepted) this.accepted(false); return; }
    if (this.accepted) this.accepted(true);
    this.end(m.message || 'The other player refused the game.');
  }

  /** Heartbeat, "waiting" when the partner goes quiet, guest reconnects, queued shots. */
  tick(now = this.now()) {
    if (this.status === 'ended' || this.status === 'failed') return;
    if (this.connected && now - this.lastBeat >= HEARTBEAT_MS) {
      this.lastBeat = now;
      this.send('ping');
    }
    if (this.connected && this.status === 'playing' && now - this.lastHeard > STALE_MS) {
      this.setStatus('stale', 'Waiting for your partner…');
    }
    if (!this.connected && this.role === 'guest' && this.status === 'lost' && now >= this.rejoinAt) this.rejoin();
    this.drain();
  }
}
