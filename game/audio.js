// Sound hooks (SPEC 1.11). Sound is off in v1 but wired from day one: the manager subscribes
// to every sim event, and every handler is an empty stub until sound files exist. Obstacle types
// carry hitSound and smashSound (null for now); once they name files, play() gets them with a
// volume scaled by the event's speed. Nothing in shared/sim ever calls into this file.

/** Every event the sim emits (SPEC 1.11). tests/audio.test.mjs keeps this in step with the sim. */
export const EVENT_TYPES = [
  'shotFired', 'ballPlaced', 'obstacleHit', 'obstacleSmashed', 'wallHit', 'ballHit', 'waterSplash',
  'holeSink', 'terrainChanged', 'boostTriggered', 'arrowEntered', 'arrowDisabled', 'shotEnded',
  'finalShotGranted', 'mapEnded',
];

const FULL_VOLUME_SPEED = 800; // px/s: impacts this fast or faster play at full volume

export class AudioManager {
  /** types: data/obstacle-types.json; muted: the saved setting. */
  constructor(types, { muted = false } = {}) {
    this.types = (types && types.types) || {};
    this.muted = muted;
    this.handled = 0; // events seen (debug)
  }

  setMuted(on) {
    this.muted = !!on;
  }

  /** Called with every drained sim event. */
  handle(ev) {
    const h = HANDLERS[ev.type];
    if (!h) return;
    this.handled++;
    h(this, ev);
  }

  volumeFor(speed) {
    return Math.max(0.05, Math.min(1, (speed || 0) / FULL_VOLUME_SPEED));
  }

  /** Plays a named sound. v1 has no sound files: nothing to play yet. */
  play(name, volume) {
    if (this.muted || !name) return;
    void volume; // wire a Web Audio buffer here when sounds arrive
  }

  obstacleSound(ev, key) {
    const t = this.types[ev.obstacleType];
    if (t && t[key]) this.play(t[key], this.volumeFor(ev.speed));
  }
}

// One handler per event. Empty ones are deliberate stubs: fill them when sounds exist.
const HANDLERS = {
  shotFired() {},
  ballPlaced() {},
  obstacleHit(a, ev) { a.obstacleSound(ev, 'hitSound'); },
  obstacleSmashed(a, ev) { a.obstacleSound(ev, 'smashSound'); },
  wallHit() {},
  ballHit() {},
  waterSplash() {},
  holeSink() {},
  terrainChanged() {},
  boostTriggered() {},
  arrowEntered() {},
  arrowDisabled() {},
  shotEnded() {},
  finalShotGranted() {},
  mapEnded() {},
};

export const HANDLED_TYPES = Object.keys(HANDLERS);
