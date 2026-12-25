// Menu screens: the main menu (name, Offline, Host, Join, Settings), map selection with the
// saved progress, and Settings (sound, save export/import, reset). Plain DOM, no game logic;
// each draws into a Screens instance.
import { el, button, starRow } from './dom.js';

/**
 * Main menu. view: { name, version }.
 * actions: { offline(name), host(name), join(name), settings() }
 */
export function mainMenu(screens, view, actions) {
  const p = el('div', 'panel menu');
  p.append(el('h1', 'title', 'Smolf'));
  const name = el('input', 'text-in name-in');
  name.placeholder = 'Your name';
  name.maxLength = 20;
  name.value = view.name || '';
  name.autocomplete = 'nickname';
  name.setAttribute('aria-label', 'Your name');
  const who = () => name.value.trim() || 'Player';
  p.append(name);

  const col = el('div', 'col menu-col');
  col.append(button('Offline', () => actions.offline(who()), 'primary big'));
  const online = el('div', 'menu-online');
  online.append(el('div', 'section-head', 'Online'));
  const row = el('div', 'row');
  row.append(button('Host', () => actions.host(who()), 'primary'), button('Join', () => actions.join(who()), 'primary'));
  online.append(row);
  col.append(online, button('Settings', actions.settings), button('Map editor', () => { location.href = 'editor/'; }));
  p.append(col);
  if (view.version) p.append(el('div', 'version', `Smolf v${view.version}`));
  screens.show(p, 'dim');
  if (!view.name) name.focus({ preventScroll: true });
}

/**
 * Map selection. view: { mode: 'offline' | 'host' | 'next' (online, after a map), maps: [{ name, best }] } where best is a save
 * record or null. actions: { pick(index), back() }
 */
export function mapSelect(screens, { mode, maps }, actions) {
  const p = el('div', 'panel menu');
  p.append(el('div', 'map-name', mode === 'host' ? 'Host online: choose a map' : mode === 'next' ? 'Choose the next map' : 'Choose a map'));
  maps.forEach((m, i) => {
    const card = el('button', 'map-card');
    card.type = 'button';
    card.addEventListener('click', () => actions.pick(i));
    const info = el('div', 'map-info');
    info.append(el('div', 'map-name', m.name));
    if (m.best) {
      info.append(el('div', 'map-best', `best: ${m.best.bestShots} shots · played ${m.best.plays}×`));
    } else {
      info.append(el('div', 'map-best', 'not played yet'));
    }
    card.append(info, starRow(m.best ? m.best.stars : 0, !!(m.best && m.best.gold), 'small'));
    p.append(card);
  });
  if (mode === 'host') p.append(el('div', 'hint', 'You play with the first person who taps Join.'));
  p.append(button('Back', actions.back));
  screens.show(p, 'dim');
}

/**
 * Settings. view: { muted, credits }.
 * actions: { setMuted(on), exportSave() -> text, importSave(file) -> Promise<text>, reset() -> text, back() }
 */
export function settings(screens, view, actions) {
  const p = el('div', 'panel menu settings');
  p.append(el('div', 'map-name', 'Settings'));

  const sound = el('label', 'option');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = !view.muted;
  box.addEventListener('change', () => actions.setMuted(!box.checked));
  sound.append(box, document.createTextNode(' Sound'));
  p.append(sound);

  p.append(el('div', 'section-head', 'Save data'));
  const status = el('div', 'save-status');
  const file = el('input');
  file.type = 'file';
  file.accept = 'application/json,.json';
  file.hidden = true;
  file.addEventListener('change', async () => {
    if (!file.files[0]) return;
    status.textContent = await actions.importSave(file.files[0]);
    file.value = '';
  });
  const saveRow = el('div', 'row');
  saveRow.append(button('Export save', () => { status.textContent = actions.exportSave(); }), button('Import save', () => file.click()));
  // reset asks twice: the first press arms it for a few seconds
  let armed = null;
  const reset = button('Reset all data', () => {
    if (!armed) {
      reset.textContent = 'Tap again to erase everything';
      reset.classList.add('danger');
      armed = setTimeout(() => { armed = null; reset.textContent = 'Reset all data'; reset.classList.remove('danger'); }, 4000);
      return;
    }
    clearTimeout(armed);
    armed = null;
    reset.textContent = 'Reset all data';
    reset.classList.remove('danger');
    status.textContent = actions.reset();
  });
  p.append(saveRow, reset, status, file);
  if (view.credits) p.append(el('div', 'credits', view.credits));
  p.append(button('Back', actions.back, 'primary'));
  screens.show(p, 'dim');
}
