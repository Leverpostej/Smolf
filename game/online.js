// Online play controller: hosts (queues with a chosen map) or joins (takes the first waiting
// host), and turns the net session's states
// into screens: the lobby before the map starts, then a pause overlay when the partner drops,
// a small "waiting" bar when they go quiet, and a toast after a resync.
import { NetSession } from './net/session.js';
import { PeerTransport } from './net/peer.js';
import { queueSlots } from './net/protocol.js';

let peerJsLoading = null;

/** Loads vendor/peerjs.min.js once, only when someone goes online. */
export function loadPeerJs() {
  if (globalThis.Peer) return Promise.resolve();
  if (!peerJsLoading) {
    peerJsLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/peerjs.min.js';
      s.onload = () => (globalThis.Peer ? resolve() : reject(new Error('PeerJS did not load')));
      s.onerror = () => { peerJsLoading = null; reject(new Error('Could not load online play (vendor/peerjs.min.js). Check your connection and try again.')); };
      document.head.append(s);
    });
  }
  return peerJsLoading;
}

export class Online {
  /**
   * deps: { screens, toast(text), netbar(text | null), mapInfo, mapName (host), onStart(startMsg, local) -> Promise<match>,
   *         restore() (put back whatever screen the game had), exit() (back to the menu),
   *         makeTransport() (optional, tests) }
   */
  constructor(role, { name, id }, deps) {
    this.role = role;
    this.name = name;
    this.id = id;
    this.deps = deps;
    this.match = null;
    this.overlay = false; // our pause overlay is up
    this.left = false;
  }

  async start() {
    const { deps } = this;
    this.showLobby('connecting', this.role === 'host' ? 'Joining the queue…' : 'Looking for a game…');
    try {
      if (!deps.makeTransport) await loadPeerJs();
    } catch (e) {
      this.showLobby('failed', e.message);
      return;
    }
    const transport = deps.makeTransport ? deps.makeTransport() : new PeerTransport();
    const session = new NetSession({
      transport, role: this.role, rooms: queueSlots(), name: this.name, id: this.id, mapInfo: deps.mapInfo,
      onStart: async (m) => {
        this.match = await deps.onStart(m, session.local, () => session.canLocalAim());
        return this.match;
      },
    });
    this.session = session;
    session.on('status', (state, message) => this.onStatus(state, message));
    session.on('toast', (text) => deps.toast(text));
    session.on('choosing', (on) => { if (deps.onChoosing) deps.onChoosing(on); });
    try {
      await session.open();
    } catch {
      // the status listener has shown the failure with a Retry button
    }
  }

  showLobby(state, message) {
    if (this.left) return;
    this.deps.screens.lobby({ state, message, role: this.role, mapName: this.deps.mapName }, {
      cancel: () => this.leave(),
      retry: () => {
        if (this.session) this.session.end('');
        this.start();
      },
    });
  }

  onStatus(state, message) {
    if (this.left) return;
    const { deps } = this;
    deps.netbar(state === 'stale' ? message : null);
    if (!this.match) { // still in the lobby
      if (state === 'ended') this.showLobby('failed', message || 'The game was closed.');
      else if (state !== 'playing') this.showLobby(state, message);
      return;
    }
    if (state === 'lost') {
      this.match.paused = true;
      this.overlay = true;
      deps.screens.netOverlay({ message, ended: false }, { leave: () => this.leave() });
    } else if (state === 'ended') {
      this.match.paused = true;
      this.overlay = true;
      deps.screens.netOverlay({ message: message || 'The online game has ended.', ended: true }, { leave: () => this.leave() });
    } else if (state === 'playing' && this.overlay) {
      this.overlay = false;
      this.match.paused = false;
      deps.restore();
    }
  }

  /** Is it this device's turn and may it aim? */
  canAim() {
    return !!this.session && this.session.canLocalAim();
  }

  /** Host only: start the map again (new random first shooter), or another map (mapInfo, mapName). */
  playAgain(mapInfo = null, mapName = null) {
    if (this.role !== 'host' || !this.session) return;
    if (mapName) this.deps.mapName = mapName;
    this.session.beginMatch(mapInfo);
  }

  /** Host only: the guest's results screen says the host is picking a map. */
  choosing(on = true) {
    if (this.role === 'host' && this.session) this.session.choosing(on);
  }

  leave() {
    if (this.left) return;
    this.left = true;
    if (this.session) this.session.leave();
    this.deps.netbar(null);
    this.deps.exit();
  }
}
