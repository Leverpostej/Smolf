// Transport interface (Stage 6). The game talks only to this, so a hosted relay can replace
// PeerJS later. Messages are plain JSON-safe objects, delivered reliably and in order.
//
//   host(roomCode)  -> Promise: resolves once others can join; rejects { code, message }
//                      (code 'room-taken' if that room code is in use)
//   join(roomCode)  -> Promise: resolves when connected to the host; rejects { code, message }
//                      (code 'no-room' if nobody hosts that code, 'timeout', 'network', ...)
//   setScreen(fn)   host: fn(firstMessage) -> true to take a newcomer. A taken newcomer replaces
//                   the old link (a rejoin); a refused one gets { type: 'error', code: 'busy' }.
//   hangUp()        guest: drop the link but stay ready to join another room
//   send(msg)       -> false if there is no open connection
//   onMessage(cb)   cb(msg)
//   onConnect(cb)   cb() each time a connection opens (a host sees one per join or rejoin)
//   onDisconnect(cb) cb({ code, message }) when the connection drops
//   close()         leave: drops the connection and stops hosting
//
// LoopbackTransport: transports in one page (or one Node process) that share a
// LoopbackNetwork. Delivery is asynchronous, like a real network, so tests exercise the same
// ordering problems. drop() cuts a link from either side, as a lost connection would.

export class TransportError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

class Listeners {
  constructor() { this.message = []; this.connect = []; this.disconnect = []; }
}

export class LoopbackNetwork {
  constructor({ latencyMs = 0 } = {}) {
    this.rooms = new Map(); // code -> host transport
    this.latencyMs = latencyMs;
  }

  transport() {
    return new LoopbackTransport(this);
  }

  deliver(fn) {
    if (this.latencyMs > 0) setTimeout(fn, this.latencyMs);
    else queueMicrotask(fn);
  }
}

export class LoopbackTransport {
  constructor(network) {
    this.net = network;
    this.on = new Listeners();
    this.peer = null;     // the transport at the other end of the open link
    this.hosting = null;  // room code while hosting
    this.closed = false;
  }

  setScreen(fn) { this.screen = fn; }

  host(code) {
    if (this.net.rooms.has(code)) return Promise.reject(new TransportError('room-taken', `Room ${code} is already in use`));
    this.net.rooms.set(code, this);
    this.hosting = code;
    this.closed = false;
    return Promise.resolve();
  }

  join(code) {
    const host = this.net.rooms.get(code);
    if (!host) return Promise.reject(new TransportError('no-room', `No game with code ${code}`));
    this.closed = false;
    return new Promise((resolve) => {
      this.net.deliver(() => {
        this.peer = host; // our side is open; the host screens our first message
        this.on.connect.forEach((cb) => cb());
        resolve();
      });
    });
  }

  /** Host side: a message from `from`, which may be a newcomer still to be screened. */
  receive(from, data) {
    if (this.peer === from) { this.on.message.forEach((cb) => cb(data)); return; }
    if (from.peer !== this) return;
    if (this.screen && !this.screen(data)) {
      this.net.deliver(() => {
        if (from.peer !== this) return;
        from.on.message.forEach((cb) => cb({ type: 'error', code: 'busy', message: 'That game already has two players' }));
        from.dropLink({ code: 'busy', message: 'busy' }, true);
      });
      return;
    }
    // a rejoin replaces the stale link: the old guest is told, the host just switches over
    if (this.peer) this.peer.dropLink({ code: 'replaced', message: 'A new connection replaced this one' }, true);
    this.peer = from;
    this.on.connect.forEach((cb) => cb());
    this.on.message.forEach((cb) => cb(data));
  }

  send(msg) {
    const to = this.peer;
    if (!to) return false;
    const data = JSON.parse(JSON.stringify(msg)); // what a real wire does to the object
    this.net.deliver(() => {
      if (to.hosting) to.receive(this, data);
      else if (to.peer === this) to.on.message.forEach((cb) => cb(data));
    });
    return true;
  }

  hangUp() {
    const host = this.peer;
    this.dropLink({ code: 'closed', message: 'hung up' }, false);
    if (host && host.peer === this) host.dropLink({ code: 'network', message: 'Connection lost' }, true);
  }

  onMessage(cb) { this.on.message.push(cb); }
  onConnect(cb) { this.on.connect.push(cb); }
  onDisconnect(cb) { this.on.disconnect.push(cb); }

  /** Cut the open link (both ends see a disconnect), as a dropped network would. */
  drop(reason = { code: 'network', message: 'Connection lost' }) {
    const other = this.peer;
    this.dropLink(reason, true);
    if (other) other.dropLink(reason, true);
  }

  dropLink(reason, notify) {
    if (!this.peer) return;
    this.peer = null;
    if (notify) this.on.disconnect.forEach((cb) => cb(reason));
  }

  close() {
    this.closed = true;
    if (this.hosting && this.net.rooms.get(this.hosting) === this) this.net.rooms.delete(this.hosting);
    this.hosting = null;
    this.drop({ code: 'closed', message: 'The other player left' });
  }
}
