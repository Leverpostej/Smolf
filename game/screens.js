// Full-screen overlays: the online lobby and connection overlays, the pause menu, errors, the
// hot-seat "pass the device" banner and the results screen. Plain DOM, no game logic.
// The menus (main, map selection, settings) are in menus.js.
import { el, button, starRow } from './dom.js';

const KEYS = [['Esc', 'menu'], ['R', 'back to the ball'], ['O', 'whole map'], ['F', 'fast-forward'], ['M', 'sound'], ['D', 'debug']];

/** Desktop keyboard shortcuts (hidden on touch screens by CSS). */
function keysLine() {
  const k = el('div', 'keys');
  KEYS.forEach(([key, what], i) => {
    if (i) k.append(document.createTextNode(' · '));
    k.append(el('kbd', '', key), document.createTextNode(` ${what}`));
  });
  return k;
}

const REDUCED_MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const STAR_GAP_S = 0.4;   // between earned stars popping in
const PLAT_AFTER_S = 0.5; // after the last star, the platinum reveal

/**
 * Results stars: earned stars pop in one by one; on a perfect clear all three then turn
 * platinum and reveal() runs (the title changes with it).
 */
function animatedStars(stars, platinum, reveal, sound) {
  const row = el('div', 'stars big');
  const els = [];
  for (let i = 0; i < 3; i++) {
    const s = el('span', i < stars ? 'star on pop' : 'star empty', '★');
    s.style.animationDelay = `${REDUCED_MOTION ? 0 : 0.25 + i * STAR_GAP_S}s`;
    row.append(s);
    els.push(s);
    if (i < stars && sound) setTimeout(() => sound.star(i), (REDUCED_MOTION ? 0.1 * i : 0.25 + i * STAR_GAP_S) * 1000);
  }
  if (stars === 0 && sound) setTimeout(() => sound.noStars(), REDUCED_MOTION ? 0 : 500);
  if (platinum) {
    const at = REDUCED_MOTION ? 0 : (0.25 + 2 * STAR_GAP_S + PLAT_AFTER_S) * 1000;
    setTimeout(() => {
      els.forEach((s, i) => {
        s.style.animationDelay = `${REDUCED_MOTION ? 0 : i * 0.12}s`;
        s.classList.remove('pop');
        s.classList.add('plat', 'shine');
      });
      reveal();
      if (sound) sound.platinum();
    }, at);
  }
  return row;
}

export class Screens {
  /** sound: { star(i), platinum(), noStars() } for the results screen (the audio manager), or null. */
  constructor(root, sound = null) {
    this.root = root;
    this.sound = sound;
  }

  clear() {
    this.root.replaceChildren();
    this.root.hidden = true;
  }

  show(panel, cls = '') {
    const wrap = el('div', `overlay ${cls}`.trim());
    wrap.append(panel);
    this.root.replaceChildren(wrap);
    this.root.hidden = false;
    return wrap;
  }

  /**
   * Online lobby: { state, message, role, mapName }.
   * state: connecting | waiting | searching | starting | failed. actions: { cancel(), retry() }
   */
  lobby({ state, message, role, mapName }, actions) {
    const p = el('div', 'panel lobby');
    p.append(el('div', 'map-name', role === 'host' ? 'Hosting online' : 'Joining online'));
    if (mapName) p.append(el('div', 'lobby-label', mapName));
    p.append(el('div', state === 'failed' ? 'lobby-msg error' : 'lobby-msg', message));
    if (state !== 'failed') p.append(el('div', 'spinner'));
    if (state === 'waiting') p.append(el('div', 'hint', 'Your partner taps Join on their device.'));
    const row = el('div', 'row');
    if (state === 'failed') row.append(button('Retry', actions.retry, 'primary'));
    row.append(button(state === 'failed' ? 'Back' : 'Cancel', actions.cancel));
    p.append(row);
    this.show(p, 'dim');
  }

  /** Over a running online game: { message, ended } with actions { leave() }. */
  netOverlay({ message, ended }, actions) {
    const p = el('div', 'panel lobby');
    p.append(el('div', 'lobby-msg', message));
    if (!ended) p.append(el('div', 'spinner'));
    p.append(button(ended ? 'Back to the menu' : 'Leave the game', actions.leave, ended ? 'primary' : ''));
    this.show(p, 'dim');
  }

  /** In-game menu: { online, keys } with actions { resume(), restart() (hot-seat), leave() }. */
  pauseMenu({ online, keys }, actions) {
    const p = el('div', 'panel pause');
    p.append(el('div', 'map-name', 'Paused'));
    if (online) p.append(el('div', 'map-best', 'The game keeps going for your partner.'));
    const col = el('div', 'col');
    col.append(button('Resume', actions.resume, 'primary'));
    if (!online) col.append(button('Restart this map', actions.restart));
    col.append(button(online ? 'Leave the online game' : 'Back to the menu', actions.leave));
    p.append(col);
    if (keys) p.append(keysLine());
    this.show(p, 'dim');
  }

  /** An error thrown while loading or starting a map, in words a player can act on. */
  failure(e, isMapError, back) {
    const text = (e && e.message) || String(e);
    let message = 'Something unexpected went wrong. Reloading the page usually fixes it.';
    if (isMapError) message = 'This map file has errors, so it cannot be played. The details are below.';
    else if (/Could not load|Failed to fetch|NetworkError|Load failed/i.test(text)) {
      message = 'Smolf could not load some of its files. Check your connection, then reload the page.';
    }
    this.error({ title: 'Oops', message, detail: text }, {
      primary: ['Reload', () => location.reload()],
      secondary: back ? ['Back to the menu', back] : null,
    });
  }

  /** Something went wrong: { title, message, detail } with actions { primary: [label, fn], secondary }. */
  error({ title, message, detail }, actions) {
    const p = el('div', 'panel');
    p.append(el('h2', 'error-title', title || 'Something went wrong'), el('div', 'lobby-msg', message));
    if (detail) p.append(el('div', 'error-detail', detail));
    const row = el('div', 'row');
    if (actions.primary) row.append(button(actions.primary[0], actions.primary[1], 'primary'));
    if (actions.secondary) row.append(button(actions.secondary[0], actions.secondary[1]));
    p.append(row);
    this.show(p, 'dim');
  }

  /** Hot-seat banner between turns. onReady runs when the player taps; onToggle(on) for the setting. */
  passDevice({ name, color, final, firstTurn }, onReady, onToggle) {
    const p = el('div', 'panel pass');
    const dot = el('span', 'hud-dot big');
    dot.style.background = color;
    const head = el('div', 'pass-head');
    head.append(dot, el('span', '', firstTurn ? `${name} tees off` : `Pass the device to ${name}`));
    p.append(head);
    if (final) p.append(el('div', 'pass-final', 'FINAL SHOT: one free shot, then the map ends'));
    p.append(button(`I'm ${name}, let's go`, onReady, 'primary'));
    const opt = el('label', 'option small');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = true;
    box.addEventListener('change', () => onToggle(box.checked));
    opt.append(box, document.createTextNode(' show this between turns'));
    p.append(opt);
    this.show(p, 'dim');
  }

  /**
   * Results: { result, mapName, improved, saved, waiting }, actions: { retry(), back(), retryLabel, backLabel, other: [label, fn] }.
   * Online, only the host restarts: the guest gets retry null and a `waiting` line instead.
   */
  results({ result, mapName, improved, saved, waiting }, actions) {
    const r = result;
    const p = el('div', 'panel results');
    const title = r.stars === 3 ? 'Smashing!' : r.stars > 0 ? 'Map complete' : 'Out of shots';
    const head = el('h2', 'result-title', title);
    const reveal = () => { head.textContent = 'PLATINUM! Perfect clear'; head.classList.add('plat'); };
    p.append(el('div', 'map-name', mapName), head, animatedStars(r.stars, r.gold, reveal, this.sound));
    const lines = el('div', 'result-lines');
    lines.append(
      el('div', '', `Smashed ${r.smashed}/${r.total} (${r.smashPct}%)`),
      el('div', '', `Shots used ${r.shotsUsed} of ${r.shotLimit}`),
    );
    if (r.bothSunk) lines.append(el('div', '', 'Both balls in the hole'));
    p.append(lines);
    if (improved) p.append(el('div', 'new-best', 'New best saved!'));
    if (!saved) p.append(el('div', 'hint', 'Progress could not be saved in this browser.'));
    if (waiting) p.append(el('div', 'hint', waiting));
    const row = el('div', 'row');
    if (actions.retry) row.append(button(actions.retryLabel || 'Retry', actions.retry, 'primary'));
    if (actions.other) row.append(button(actions.other[0], actions.other[1]));
    row.append(button(actions.backLabel || 'Back', actions.back));
    p.append(row);
    this.show(p, 'dim');
  }
}
