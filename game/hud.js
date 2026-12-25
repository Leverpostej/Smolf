// In-game HUD (DOM over the canvas): the shared shots-left sign in the top center with a player
// on each side (the one whose turn it is lit up), the smashed counter with the star thresholds
// marked, and the FINAL SHOT and ALL SMASHED banners. Read-only view of the sim state.

import { BALL } from '../shared/sim/index.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export class Hud {
  constructor(root) {
    this.root = root;
    this.last = '';
  }

  /** Builds the HUD for a match. colors: ball colors per player. */
  start(match, colors) {
    const r = this.root;
    r.replaceChildren();
    r.hidden = false;
    const { names, rt } = match;

    this.rows = names.map((name, i) => {
      const row = el('div', `hud-player p${i}`);
      const line = el('div', 'hud-line');
      const dot = el('span', 'hud-dot');
      dot.style.background = colors[i];
      line.append(dot, el('span', 'hud-name', name));
      const status = el('div', 'hud-status');
      row.append(line, status);
      row.style.setProperty('--ball', colors[i]);
      return { row, status };
    });

    this.shots = el('div', 'hud-shots');
    this.shotsNum = el('div', 'hud-shots-num');
    this.shotsLabel = el('div', 'hud-shots-label');
    this.shots.append(this.shotsNum, this.shotsLabel);
    this.top = el('div', 'hud-top');
    this.top.append(this.rows[0].row, this.shots, this.rows[1].row);

    this.smash = el('div', 'hud-smash');
    this.smashText = el('div', 'hud-smash-text');
    const bar = el('div', 'hud-bar');
    this.smashFill = el('div', 'hud-bar-fill');
    bar.append(this.smashFill);
    this.marks = rt.starThresholds.map((t) => {
      const m = el('span', 'hud-mark', '★');
      m.style.left = `${t}%`;
      bar.append(m);
      return { t, m };
    });
    this.smash.append(this.smashText, bar);

    this.banner = el('div', 'hud-banner');
    this.banner.hidden = true;
    r.append(this.top, this.smash, this.banner);
    this.last = '';
    this.prevLeft = null;
    this.update(match);
  }

  /** Restarts a CSS animation class on an element. */
  static replay(node, cls) {
    node.classList.remove(cls);
    void node.offsetWidth; // reflow, so the animation starts again
    node.classList.add(cls);
  }

  /** The sign bumps and a "-1" drops out of it when a shot is used. */
  shotUsed(count) {
    Hud.replay(this.shots, 'used');
    const minus = el('div', 'hud-minus', `−${count}`);
    this.shots.append(minus);
    setTimeout(() => minus.remove(), 1100);
  }

  /** A warning that pops up mid-screen and fades: "3 shots left", "Last shot!". */
  showShotsWarning(left) {
    if (this.warnEl) this.warnEl.remove();
    this.warnEl = el('div', `hud-warn${left === 1 ? ' last' : ''}`, left === 1 ? 'Last shot!' : `${left} shots left`);
    this.root.append(this.warnEl);
    const node = this.warnEl;
    setTimeout(() => node.remove(), 2400);
  }

  hide() {
    this.root.hidden = true;
  }

  /** A big "3 smashed in one shot!" that pops up and fades. */
  showCombo(text) {
    if (this.comboEl) this.comboEl.remove();
    this.comboEl = el('div', 'hud-combo', text);
    this.root.append(this.comboEl);
    const node = this.comboEl;
    setTimeout(() => node.remove(), 2000);
  }

  /** Refreshes the HUD; cheap when nothing changed. */
  update(match) {
    const s = match.state;
    const smashed = s.obstacles.reduce((n, o) => n + (o.alive ? 0 : 1), 0);
    const total = s.obstacles.length;
    const turn = match.shownTurn();
    const key = [turn, s.shotsUsed, s.finalShot, s.ended, smashed, s.shotActive, ...s.balls.map((b) => b.state)].join();
    if (key === this.last) return;
    this.last = key;

    this.rows.forEach(({ row, status }, i) => {
      const b = s.balls[i];
      const active = !s.ended && turn === i;
      row.classList.toggle('active', active);
      row.classList.toggle('sunk', b.state === BALL.SUNK);
      status.textContent = b.state === BALL.SUNK ? '⛳ in the hole' : active ? 'your turn' : b.state === BALL.UNPLACED ? 'not placed' : '';
    });

    const final = s.finalShot !== null && !s.ended;
    const left = Math.max(0, s.shotLimit - s.shotsUsed);
    this.shots.classList.toggle('final', final);
    this.shots.classList.toggle('low', !final && left <= 3);
    if (this.prevLeft !== null && left < this.prevLeft) this.shotUsed(this.prevLeft - left);
    this.prevLeft = left;
    this.shotsNum.textContent = final ? '★' : String(left);
    this.shotsLabel.textContent = final ? 'free shot' : left === 1 ? 'shot left' : 'shots left';

    const pct = total === 0 ? 100 : Math.floor((100 * smashed) / total);
    this.smashText.textContent = `Smashed ${smashed}/${total}`;
    this.smashFill.style.width = `${pct}%`;
    for (const { t, m } of this.marks) m.classList.toggle('lit', pct >= t);

    let text = '';
    if (final) text = `FINAL SHOT · ${match.names[s.finalShot]}`;
    else if (!s.ended && total > 0 && smashed === total) text = 'ALL SMASHED!';
    if (final && total > 0 && smashed === total) text += ' · ALL SMASHED!';
    this.banner.hidden = !text;
    this.banner.textContent = text;
    this.banner.classList.toggle('final', final);
  }
}
