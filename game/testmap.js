// Test Play from the map editor: index.html?testmap=1 plays the editor's draft, which the editor
// left in localStorage, in hot-seat mode. Nothing is saved to the player's progress, and a banner
// says it is a test with a way back to the editor.

export const TESTMAP_KEY = 'smashgolf-editor.testmap';

export const isTestMap = (params) => params.get('testmap') === '1';

/** The map file object the editor stored. Throws a readable Error when there is none. */
export function readTestMap() {
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(TESTMAP_KEY) || 'null'); } catch { stored = null; }
  if (!stored || !stored.map) throw new Error('There is no test map. Open the map editor and press Test Play.');
  return stored.map;
}

/** The TEST MAP banner with a Back to editor button (closes this tab when the editor opened it). */
export function showTestBanner(mapName) {
  const bar = document.createElement('div');
  bar.id = 'testbanner';
  const label = document.createElement('span');
  label.textContent = `TEST MAP · ${mapName}`;
  const back = document.createElement('button');
  back.type = 'button';
  back.textContent = '← Back to editor';
  back.addEventListener('click', () => {
    if (window.opener && !window.opener.closed) { window.opener.focus(); window.close(); }
    location.href = 'editor/';
  });
  bar.append(label, back);
  document.body.append(bar);
}
