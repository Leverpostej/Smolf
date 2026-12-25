// PeerTransport: the transport interface (transport.js) over PeerJS (vendor/peerjs.min.js,
// loaded as a classic script that sets window.Peer). Peer ids are `smolf-<slot>`.
// Signaling goes through the public PeerJS server; the data channel is direct WebRTC, or
// relayed through PeerJS's TURN servers when the two networks block a direct link.
import { TransportError } from './transport.js';

const PREFIX = 'smolf-';
const JOIN_TIMEOUT_MS = 15000;

function peerError(err) {
  const type = err && err.type;
  if (type === 'unavailable-id') return new TransportError('room-taken', 'That slot is already in use');
  if (type === 'peer-unavailable') return new TransportError('no-room', 'Nobody is hosting there');
  if (type === 'browser-incompatible') return new TransportError('unsupported', 'This browser does not support online play (WebRTC)');
  if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
    return new TransportError('network', 'Could not reach the matchmaking server. Check your internet connection.');
  }
  return new TransportError(type || 'error', (err && err.message) || 'Connection failed');
}

export class PeerTransport {
  constructor({ PeerClass = globalThis.Peer, options = {} } = {}) {
    if (!PeerClass) throw new TransportError('unsupported', 'Online play could not load (vendor/peerjs.min.js missing)');
    this.Peer = PeerClass;
    this.options = { debug: 0, ...options };
    this.peer = null;
    this.conn = null;
    this.listeners = { message: [], connect: [], disconnect: [] };
    this.screen = null;
  }

  setScreen(fn) { this.screen = fn; }

  onMessage(cb) { this.listeners.message.push(cb); }
  onConnect(cb) { this.listeners.connect.push(cb); }
  onDisconnect(cb) { this.listeners.disconnect.push(cb); }

  /** Wire a data connection's events (a host replaces any older connection). */
  adopt(conn) {
    if (this.conn && this.conn !== conn) {
      const old = this.conn;
      this.conn = null;
      try { old.close(); } catch { /* already closed */ }
    }
    this.conn = conn;
    conn.on('data', (msg) => { if (this.conn === conn) this.listeners.message.forEach((cb) => cb(msg)); });
    conn.on('close', () => {
      if (this.conn !== conn) return;
      this.conn = null;
      this.listeners.disconnect.forEach((cb) => cb({ code: 'network', message: 'Connection lost' }));
    });
    conn.on('error', (err) => console.warn('connection error', err));
  }

  host(code) {
    return new Promise((resolve, reject) => {
      const peer = new this.Peer(PREFIX + code, this.options);
      this.peer = peer;
      let opened = false;
      peer.on('open', () => { opened = true; resolve(); });
      peer.on('connection', (conn) => {
        // a newcomer is taken only once its first message (the hello) passes the screen
        let first = true;
        conn.on('data', (msg) => {
          if (!first) return;
          first = false;
          if (this.screen && !this.screen(msg)) {
            try { conn.send({ type: 'error', code: 'busy', message: 'That game already has two players' }); } catch { /* gone */ }
            setTimeout(() => { try { conn.close(); } catch { /* gone */ } }, 300);
            return;
          }
          this.adopt(conn);
          this.listeners.connect.forEach((cb) => cb());
          this.listeners.message.forEach((cb) => cb(msg));
        });
      });
      // losing the signaling server does not drop open data connections; keep the room alive
      peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => !peer.destroyed && peer.reconnect(), 2000); });
      peer.on('error', (err) => {
        if (!opened) { peer.destroy(); reject(peerError(err)); } else console.warn('peer error', err);
      });
    });
  }

  join(code) {
    return new Promise((resolve, reject) => {
      if (!this.peer || this.peer.destroyed) this.peer = new this.Peer(undefined, this.options);
      const peer = this.peer;
      let done = false;
      const fail = (e) => { if (done) return; done = true; clearTimeout(timer); reject(e); };
      const timer = setTimeout(() => fail(new TransportError('timeout', 'Connecting took too long. The host may be offline, or a firewall is blocking the connection.')), JOIN_TIMEOUT_MS);
      peer.on('error', (err) => fail(peerError(err)));
      const connect = () => {
        const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        conn.on('open', () => {
          if (done) { conn.close(); return; }
          done = true;
          clearTimeout(timer);
          this.adopt(conn);
          this.listeners.connect.forEach((cb) => cb());
          resolve();
        });
      };
      if (peer.open) connect();
      else peer.on('open', connect);
    });
  }

  hangUp() {
    const conn = this.conn;
    this.conn = null;
    try { if (conn) conn.close(); } catch { /* ignore */ }
  }

  send(msg) {
    if (!this.conn || !this.conn.open) return false;
    this.conn.send(msg);
    return true;
  }

  close() {
    const conn = this.conn;
    this.conn = null;
    try { if (conn) conn.close(); } catch { /* ignore */ }
    if (this.peer) this.peer.destroy();
    this.peer = null;
  }
}
