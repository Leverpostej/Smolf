// Menu flow: main menu -> Offline / Host (map selection) or Join (straight to the search), and
// Settings. main.js hands in what it owns; this module only decides which screen comes next.
import { mainMenu, mapSelect, settings } from './menus.js';
import { Online } from './online.js';
import { LoopbackNetwork } from './net/transport.js';
import { newPlayerId } from './net/protocol.js';
import { downloadSave, importSaveFile } from './savefile.js';
import { toast, netbar } from './notices.js';
import { VERSION } from './version.js';

const CREDITS = 'Pixel art based on "Dinky Tiny Golf" by Mike Moore (pixelbitsnbytes.com).';

/**
 * d: { screens, save, audio, showMute(), index, loadEntry(i), play(i), showError(e, back),
 *      typesHash, startOnline, hostChoosing(), leaveMatchView(), restore(), setOnline(o), loopback }
 */
export function createMenuFlow(d) {
  const { screens, save } = d;

  /** This device's online id, kept so a dropped player gets back into their own game. */
  function playerId() {
    let id = save.getSettings().netId;
    if (!id) { id = newPlayerId(); save.setSetting('netId', id); }
    return id;
  }

  /** Host (queue with map i) or join (the first waiting host). */
  async function goOnline(role, name, i = null) {
    const map = i === null ? null : await d.loadEntry(i);
    const online = new Online(role, { name, id: playerId() }, {
      screens, toast, netbar,
      mapInfo: map && { mapId: map.id, mapVersion: map.version, mapHash: map.hash, typesHash: d.typesHash },
      mapName: map && map.rt.name,
      onStart: d.startOnline,
      onChoosing: d.hostChoosing,
      restore: d.restore,
      exit: () => { d.setOnline(null); showMenu(); },
      makeTransport: d.loopback
        ? () => (window.top.smolfLoopback ||= new LoopbackNetwork({ latencyMs: 30 })).transport()
        : undefined,
    });
    d.setOnline(online);
    online.start();
  }

  function showMenu() {
    d.leaveMatchView();
    const remember = (name) => save.setSetting('name', name);
    mainMenu(screens, { name: save.getSettings().name || '', version: VERSION }, {
      offline: (name) => { remember(name); showMaps('offline', name); },
      host: (name) => { remember(name); showMaps('host', name); },
      join: (name) => { remember(name); goOnline('guest', name); },
      settings: showSettings,
    });
  }

  async function mapList() {
    const list = [];
    for (let i = 0; i < d.index.maps.length; i++) {
      const m = await d.loadEntry(i);
      list.push({ name: m.rt.name, best: save.get(m.id, m.version) });
    }
    return list;
  }

  async function showMaps(mode, name) {
    mapSelect(screens, { mode, maps: await mapList() }, {
      pick: (i) => (mode === 'host' ? goOnline('host', name, i) : d.play(i)).catch((e) => d.showError(e, showMenu)),
      back: showMenu,
    });
  }

  /** Host, after a map: pick the next one. onPick({ info, rt }); back() returns to the results. */
  async function pickOnlineMap(onPick, back) {
    mapSelect(screens, { mode: 'next', maps: await mapList() }, {
      pick: async (i) => {
        const m = await d.loadEntry(i);
        onPick({ info: { mapId: m.id, mapVersion: m.version, mapHash: m.hash, typesHash: d.typesHash }, rt: m.rt });
      },
      back,
    });
  }

  function showSettings() {
    settings(screens, { muted: d.audio.muted, credits: CREDITS }, {
      setMuted: (on) => { d.audio.setMuted(on); save.setSetting('muted', on); d.showMute(); },
      exportSave: downloadSave,
      importSave: async (file) => (await importSaveFile(file)).text,
      reset: () => {
        const { netId } = save.getSettings();
        save.resetAll();
        if (netId) save.setSetting('netId', netId);
        d.audio.setMuted(false);
        d.showMute();
        return 'All stars and settings were erased.';
      },
      back: showMenu,
    });
  }

  return { showMenu, showMaps, showSettings, pickOnlineMap };
}
