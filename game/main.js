// Game entry: hot-seat play for two players on one device, or online play on two devices
// (game/online.js). Loading screen -> menu -> match (placement, turns, HUD, pass-the-device
// banner in hot-seat, free camera) -> results -> retry or back.
// URL options: ?noart=1 runs with every asset missing (fallback check); ?test=1 exposes
// window.smolfTest for scripted browser checks; ?net=loopback plays online through an
// in-memory network shared by same-page frames (two game iframes in one test page); ?testmap=1
// plays the map editor's draft (game/testmap.js).
import { BallRoll } from './ballroll.js';
import { ViewMode } from './viewmode.js';
import { loadMap } from '../shared/map/loader.js';
import { loadAssets } from '../shared/render/assets.js';
import { GroundChunks } from '../shared/render/terrain.js';
import { getResult } from '../shared/sim/index.js';
import { mapHash } from '../shared/map/hash.js';
import { AudioManager } from './audio.js';
import { toast, netbar } from './notices.js';
import { VERSION } from './version.js';
import { MapLoadError } from '../shared/map/loader.js';
import { Camera } from './camera.js';
import { AimInput } from './input.js';
import { DebugOverlay } from './debug.js';
import { drawFrame } from './render.js';
import { Match } from './match.js';
import { Hud } from './hud.js';
import { Screens } from './screens.js';
import { createMenuFlow } from './menuflow.js';
import { save } from './save.js';
import { isTestMap, readTestMap, showTestBanner } from './testmap.js';
import { newerVersion } from './update-check.js';

const canvas = document.getElementById('view');
const ctx = canvas.getContext('2d');
const hud = new Hud(document.getElementById('hud'));
const screens = new Screens(document.getElementById('screens'));
const loading = document.getElementById('loading');
const camButtons = document.getElementById('camctl');
const sysButtons = document.getElementById('sysctl');
const fastBtn = document.getElementById('cam-fast');
const muteBtn = document.getElementById('sys-mute');
const FAST_FORWARD = 3; // steps per frame x3 while the button is on (never changes results)
const params = new URLSearchParams(location.search);

const NAMES = ['Player 1', 'Player 2']; // hot-seat names; online games use the lobby's names
const RESULTS_DELAY_S = 1.2;           // let the last sink or smash play out before the results
const PLACE_MARGIN = 48;               // world px around the start zone while placing
const TAP_SNAP_CSS = 28;               // screen px a placement tap may miss by (a fingertip), as world px at the current zoom

async function getJson(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  return res.json();
}

function setLoading(text, frac) {
  loading.hidden = false;
  loading.querySelector('.load-text').textContent = text;
  loading.querySelector('.load-fill').style.width = `${Math.round(frac * 100)}%`;
}

/** A friendly error screen (Reload, and Back when the menu still works). */
function showError(e, back) {
  console.error(e);
  loading.hidden = true;
  screens.failure(e, e instanceof MapLoadError, back);
}

async function main() {
  loading.querySelector('.load-version').textContent = `v${VERSION}`;
  newerVersion(VERSION).then((v) => { if (v) toast(`Smolf ${v} is out. If something looks wrong, reload the page in a few minutes.`, 9000); });
  setLoading('Loading…', 0);
  const [index, types, manifest] = await Promise.all([
    getJson('maps/index.json'), getJson('data/obstacle-types.json'), getJson('data/assets.json'),
  ]);
  const bundle = await loadAssets(manifest, {
    skipFiles: params.get('noart') === '1',
    onProgress: (done, total) => setLoading(`Loading art ${done}/${total}`, total ? done / total : 1),
  });
  loading.hidden = true;
  const typesHash = mapHash(types); // online: both players must have the same obstacle types
  const audio = new AudioManager(types, {
    muted: save.getSettings().muted === true, manifest,
    ballSpeed: (p) => { const b = match && match.state.balls[p]; return b ? Math.hypot(b.vx, b.vy) : 0; },
  });
  screens.sound = audio; // results stars
  const showMute = () => { muteBtn.textContent = audio.muted ? '🔇' : '🔊'; };
  showMute();
  const toggleMute = () => { audio.setMuted(!audio.muted); save.setSetting('muted', audio.muted); showMute(); };
  muteBtn.addEventListener('click', toggleMute);
  const rollers = [0, 1].map((i) => new BallRoll(bundle.balls[i])); // the rolling look
  const maps = []; // loaded lazily: { entry, rt, ground, id, version }
  const colors = [0, 1].map((i) => (manifest.balls && manifest.balls[i] && manifest.balls[i].fallbackColor) || '#fff');

  const camera = new Camera();
  const debug = new DebugOverlay();
  let match = null;      // the match being played, or null on the menu
  let current = null;    // its loaded map
  let endTimer = -1;     // seconds until the results screen, after mapEnded
  let turnStartPending = false; // a shot ended; start the next turn once presentation finishes
  let endResult = null;
  let resultsView = null; // the results screen's data while it is up (online overlays restore it)
  let online = null;      // an Online controller while playing online
  let dpr = 1;
  let turnRing = false;   // yellow ring around the active ball: on at each turn start, off at the first action

  const input = new AimInput(canvas, {
    canAim: () => !!match && match.canAim(),
    onTap: (sx, sy) => {
      if (!match) return;
      turnRing = false;
      if (match.tap(...camera.toWorld(sx, sy), Math.min(64, Math.max(24, Math.round(TAP_SNAP_CSS / camera.zoom))))) audio.placed();
    },
    onFire: (aim) => {
      if (!match) return;
      turnRing = false;
      const shot = match.fire(aim);
      if (shot && online && online.session) online.session.localShot(shot);
      view.shot();
    },
    onAimStart: () => { turnRing = false; },
    onPan: (dx, dy) => { if (match) camera.panBy(dx, dy); },
    onZoom: (f, sx, sy) => { if (match) camera.zoomAt(f, sx, sy); },
  });

  /** Zoom factor that shows the whole start zone (never closer than the default view). */
  const placeZoom = () => Math.min(1, camera.fitZoom(match.startBox[2] - match.startBox[0] + 2 * PLACE_MARGIN,
    match.startBox[3] - match.startBox[1] + 2 * PLACE_MARGIN));
  /** Back to following the play: the start zone while placing, else the active ball. */
  const recenter = () => camera.recenter(match && match.placing() ? placeZoom() : 1);
  const view = new ViewMode(camera, document.getElementById('cam-view'), recenter); // follow / whole map
  /** Fast-forward the running shot (only the steps per frame change). Off again at the shot's end. */
  const toggleFast = () => {
    if (!match || !match.state.shotActive) return;
    match.loop.speed = match.loop.speed === 1 ? FAST_FORWARD : 1;
  };
  fastBtn.addEventListener('click', toggleFast);
  const inGame = () => !!match && screens.root.hidden; // playing, with no overlay up
  /** The in-game menu: pauses hot-seat play; online the game goes on for the partner. */
  function openPause() {
    if (!inGame()) return;
    if (!online) match.paused = true;
    const resume = () => { match.paused = false; screens.clear(); };
    screens.pauseMenu({ online: !!online, keys: true }, {
      resume,
      restart: () => play(current.key).catch((e) => showError(e, showMenu)),
      leave: () => { if (online) online.leave(); else showMenu(); },
    });
  }
  document.getElementById('sys-menu').addEventListener('click', openPause);
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target && e.target.tagName === 'INPUT')) return;
    const k = e.key.toLowerCase();
    if (e.key === 'Escape') {
      if (inGame()) openPause();
      else if (match && document.querySelector('.panel.pause')) { match.paused = false; screens.clear(); }
    } else if (k === 'm') toggleMute();
    else if (!inGame()) return;
    else if (k === 'r') view.back();
    else if (k === 'o') view.toggle();
    else if (k === 'f') toggleFast();
  });

  /** Map i of the index, or 'test' for the editor's draft (never cached: each load is fresh). */
  async function loadEntry(i) {
    if (maps[i] && i !== 'test') return maps[i];
    const entry = i === 'test' ? { id: 'test', file: null } : index.maps[i];
    const json = i === 'test' ? readTestMap() : await getJson(`maps/${entry.file}`);
    const { runtime: rt, warnings, hash } = loadMap(json, types);
    for (const w of warnings) console.info(`map warning ${w.code}: ${w.message}`);
    maps[i] = { key: i, entry, rt, ground: new GroundChunks(rt, bundle), id: json.id, version: json.mapVersion, hash, ready: false };
    return maps[i];
  }

  const passBannerOn = () => save.getSettings().passBanner !== false;

  /** Pass-the-device banner for the player whose turn it is (if on). Returns whether shown; then() runs on close. */
  function maybePass(firstTurn, then = () => {}) {
    const s = match.state;
    if (online || s.ended || !passBannerOn()) return false;
    match.paused = true;
    screens.passDevice(
      { name: match.names[s.turn], color: colors[s.turn], final: s.finalShot !== null, firstTurn },
      () => { match.paused = false; screens.clear(); view.settle(); then(); },
      (on) => save.setSetting('passBanner', on),
    );
    return true;
  }

  /** At a turn start with 3 or fewer shots left, a warning pops up and fades. */
  function warnShots() {
    const s = match.state;
    const left = s.shotLimit - s.shotsUsed;
    if (!s.ended && s.finalShot === null && left >= 1 && left <= 3) hud.showShotsWarning(left);
  }

  /** Starts map i. opts (online): { firstShooter, names, local, gate }. Returns the match. */
  async function play(i, opts = {}) {
    // the old match keeps drawing with its own map until the new one is ready (a mix crashes)
    const next = await loadEntry(i);
    screens.clear();
    if (!next.ready) {
      await next.ground.prerender((done, total) => setLoading(`Preparing ${next.rt.name} ${done}/${total}`, done / total));
      next.ready = true;
      loading.hidden = true;
    }
    current = next;
    // lobby-side randomness (online, the host's lobby rolled it); the sim never rolls dice
    const firstShooter = opts.firstShooter ?? (Math.random() < 0.5 ? 0 : 1);
    rollers.forEach((r) => r.reset());
    match = new Match({
      rt: current.rt, assets: manifest, firstShooter, names: opts.names || NAMES,
      local: opts.local ?? null, gate: opts.gate || null,
    });
    debug.state = match.state;
    debug.effects = match.effects;
    endTimer = -1;
    endResult = null;
    resultsView = null;
    turnStartPending = false;
    camera.setMap(current.rt);
    camera.resize(window.innerWidth, window.innerHeight);
    camera.free = false;
    camera.jumpTo(match.startCenter[0], match.startCenter[1], placeZoom());
    view.reset();
    hud.start(match, colors);
    camButtons.hidden = false;
    sysButtons.hidden = false;
    turnRing = true; if (match.myTurn()) audio.turn();
    maybePass(true);
    return match;
  }

  /** Online start (both players): check this device has the very same map, then play it. */
  async function startOnline(m, local, gate) {
    const i = index.maps.findIndex((e) => e.id === m.mapId);
    if (i < 0) throw new Error(`This device does not have the map "${m.mapId}". Both players should reload the page.`);
    const e = await loadEntry(i);
    if (e.version !== m.mapVersion || e.hash !== m.mapHash) {
      throw new Error(`Your copy of "${e.rt.name}" differs from the host's, so the game cannot start. Both players should reload the page.`);
    }
    if (m.typesHash !== typesHash) throw new Error('Your obstacle data differs from the host\'s. Both players should reload the page.');
    return play(i, { firstShooter: m.firstShooter, names: m.names, local, gate });
  }

  const menus = createMenuFlow({
    screens, save, audio, showMute, index, loadEntry, play, showError, typesHash, startOnline, hostChoosing,
    leaveMatchView: () => {
      match = null;
      netbar(null);
      hud.hide();
      camButtons.hidden = true;
      sysButtons.hidden = true;
    },
    restore: () => { if (resultsView) renderResults(); else screens.clear(); },
    setOnline: (o) => { online = o; },
    loopback: params.get('net') === 'loopback',
  });
  const showMenu = () => menus.showMenu();

  function showResults() {
    // a test map never touches the player's progress
    const { improved, saved } = current.key === 'test' ? { improved: false, saved: true } : save.record(current.id, current.version, endResult);
    resultsView = { result: endResult, mapName: current.rt.name, improved, saved };
    renderResults();
  }

  function renderResults() {
    if (!online) {
      screens.results(resultsView, { retry: () => play(current.key).catch((e) => showError(e, showMenu)), back: showMenu });
      return;
    }
    const host = online.role === 'host';
    const waiting = resultsView.choosing ? 'The host is choosing a map…' : 'Waiting for the host to start the next game…';
    screens.results({ ...resultsView, waiting: host ? '' : waiting }, {
      retry: host ? () => online.playAgain() : null, retryLabel: 'Play again',
      other: host ? ['Choose map', () => {
        online.choosing();
        menus.pickOnlineMap((map) => online.playAgain(map.info, map.rt.name), () => { online.choosing(false); renderResults(); });
      }] : null,
      back: () => online.leave(), backLabel: 'Leave',
    });
  }

  /** Guest: the host went to map selection (on), or back to the results (off). */
  function hostChoosing(on) {
    if (!resultsView) return;
    resultsView.choosing = on;
    renderResults();
  }

  function onEvents(events) {
    for (const ev of events) {
      debug.record(ev);
      audio.handle(ev);
      if (ev.type === 'shotEnded') match.loop.speed = 1; // fast-forward lasts one shot
      if (ev.type === 'shotEnded' && ev.timedOut && debug.enabled) console.warn('shot hit MAX_SHOT_TIME_S');
      if (ev.type === 'mapEnded') { endResult = ev.result; endTimer = RESULTS_DELAY_S; }
    }
    if (events.some((ev) => ev.type === 'shotEnded') && !match.state.ended) turnStartPending = true;
    const combo = match.effects.takeCombo();
    if (combo) hud.showCombo(`${combo.count} smashed in one shot!`);
  }

  /** Next turn: ease to the active ball (or the start zone) and pass the device if it changed hands. */
  function startTurn() {
    turnStartPending = false;
    turnRing = true; if (match.myTurn()) audio.turn();
    view.settle();
    const passed = match.state.turn !== match.state.shooter && maybePass(false, warnShots);
    if (!passed) warnShots();
  }

  // The canvas is sized from the visible window, the same numbers the camera uses. (CSS 100vh is
  // the height with a phone's address bar hidden, so the picture was stretched and taps missed.)
  function resize() {
    dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth, h = window.innerHeight;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    camera.resize(w, h);
    view.resized();
  }
  window.addEventListener('resize', resize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resize); // address bar shows or hides
  resize();

  let last = null;
  let frameFailed = false;
  /** One frame. An error never freezes the game silently: it shows the error screen once. */
  function frame(now) {
    try {
      drawOneFrame(now);
    } catch (e) {
      if (!frameFailed) { frameFailed = true; showError(e, () => { frameFailed = false; showMenu(); }); }
    }
    requestAnimationFrame(frame);
  }

  function drawOneFrame(now) {
    const seconds = last === null ? 0 : (now - last) / 1000;
    last = now;
    debug.tick(seconds);
    if (match) {
      const { alpha, events } = match.advance(seconds);
      if (events.length) onEvents(events);
      if (online && online.session && online.match === match) {
        online.session.onEvents(events); // hashes at shot end, before any queued shot starts
        online.session.tick();
      }
      // a map that ended inside an adopted state (online resync) never sent mapEnded here
      if (match.state.ended && endResult === null) { endResult = getResult(match.state); endTimer = RESULTS_DELAY_S; }
      if (turnStartPending && !match.busy()) startTurn();
      if (endTimer >= 0 && !match.busy()) { // the results wait for a water return too
        endTimer -= seconds;
        if (endTimer < 0) showResults();
      }
      const origin = match.aimOrigin(alpha);
      const s = match.state;
      const ringAt = turnRing && origin && match.myTurn() && !s.shotActive && !s.ended && !match.paused && !match.busy() ? origin : null;
      const target = match.cameraTarget(alpha, [camera.x, camera.y]);
      if (match.placing() && !camera.free) camera.targetZ = placeZoom();
      view.refresh();
      camera.follow(target[0], target[1], Math.min(seconds, 0.1));
      hud.update(match);
      fastBtn.hidden = !match.state.shotActive;
      fastBtn.classList.toggle('on', match.loop.speed !== 1);
      const sprites = drawFrame({
        ctx, dpr, camera, map: current.rt, ground: current.ground, bundle, loop: match.loop, alpha,
        ballDisplay: (i, a) => match.ballDisplay(i, a),
        ballImage: (i, x, y) => { rollers[i].moveTo(x, y); return rollers[i].frame(); },
        time: now / 1000, effects: match.effects, aim: match.paused ? null : input.current(),
        pending: match.placing() ? match.pending : null, origin, ringAt, debug,
        startGlow: match.placing() && !(match.pending && match.pending.valid) && match.myTurn() && !match.paused && !match.busy(),
      });
      debug.stats = { chunks: current.ground.drawnLastFrame, sprites };
    } else {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#1b1f17';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }
  if (params.get('test') === '1') {
    // hook for scripted browser checks: read-only access to the camera and the running match
    window.smolfTest = { camera, debug, input, screens, hud, audio, get match() { return match; }, get online() { return online; } };
  }
  // heartbeats keep going while the tab is hidden (frames stop; timers slow to about 1/s)
  setInterval(() => { if (online && online.session) online.session.tick(); }, 500);
  window.addEventListener('pagehide', () => { if (online && online.session) online.session.leave(); });
  if (isTestMap(params)) {
    requestAnimationFrame(frame);
    const m = await play('test').catch((e) => { showError(e, showMenu); return null; });
    if (m) showTestBanner(current.rt.name);
    return;
  }
  await showMenu();
  requestAnimationFrame(frame);
}

main().catch((e) => showError(e, null));
