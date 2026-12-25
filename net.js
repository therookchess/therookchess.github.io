// Browser-to-browser connections. PeerJS's free public server only introduces the two
// browsers; game data then flows directly between them (WebRTC).
const PREFIX = 'rookery-chess-';
export const CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;

export class Net {
  constructor(code, { onStatus, onMessage, onOpen, onPresence }) {
    Object.assign(this, { code, onStatus, onMessage, onOpen, onPresence });
    this.conns = new Map(); // friend code -> Set of connections
    this.dialing = new Map(); // friend code -> time started
    this.taken = 0;
    this.start();
    setInterval(() => this.heartbeat(), 5000);
    addEventListener('pagehide', () => this.peer?.destroy());
    addEventListener('pageshow', e => e.persisted && this.start());
  }

  start() {
    if (!window.Peer) return this.onStatus('Online play unavailable', 'bad');
    const peer = this.peer = new window.Peer(PREFIX + this.code);
    peer.on('open', () => { this.taken = 0; this.onStatus('Online', 'ok'); this.onPresence(); });
    peer.on('connection', conn => this.wire(conn));
    peer.on('disconnected', () => {
      this.onStatus('Reconnecting…', '');
      setTimeout(() => !peer.destroyed && peer.disconnected && peer.reconnect(), 3000);
    });
    peer.on('error', err => {
      if (err.type === 'peer-unavailable') {
        this.dialing.delete(String(err.message).split(PREFIX)[1]);
      } else if (err.type === 'unavailable-id') {
        // Usually our own previous page still being released after a refresh.
        this.onStatus(++this.taken > 4 ? 'Open in another tab?' : 'Connecting…', this.taken > 4 ? 'bad' : '');
        peer.destroy();
        setTimeout(() => this.start(), 3000);
      } else {
        this.onStatus('Connection problem, retrying…', 'bad');
        if (peer.destroyed) setTimeout(() => this.start(), 5000);
      }
    });
  }

  connect(code) {
    if (!this.peer?.open || this.online(code) || Date.now() - (this.dialing.get(code) || 0) < 15000) return;
    this.dialing.set(code, Date.now());
    this.wire(this.peer.connect(PREFIX + code, { serialization: 'json', reliable: true }));
  }

  wire(conn) {
    const code = conn.peer.slice(PREFIX.length);
    if (!conn.peer.startsWith(PREFIX) || !CODE_RE.test(code)) return conn.close();
    conn.on('open', () => {
      this.dialing.delete(code);
      conn.seen = Date.now();
      if (!this.conns.has(code)) this.conns.set(code, new Set());
      this.conns.get(code).add(conn);
      this.onOpen(code);
      this.onPresence();
    });
    conn.on('data', msg => {
      conn.seen = Date.now();
      if (!msg || typeof msg.t !== 'string') return;
      if (msg.t === 'bye') return this.drop(code, conn);
      if (msg.t !== 'ping') this.onMessage(code, msg);
    });
    conn.on('close', () => this.drop(code, conn));
    conn.on('error', () => this.drop(code, conn));
  }

  drop(code, conn) {
    conn.close();
    if (this.conns.get(code)?.delete(conn)) this.onPresence();
  }

  heartbeat() {
    for (const [code, set] of this.conns) for (const conn of [...set]) {
      if (Date.now() - conn.seen > 25000) this.drop(code, conn);
      else if (conn.open) conn.send({ t: 'ping' });
    }
  }

  live(code) { return [...(this.conns.get(code) || [])].filter(c => c.open); }
  online(code) { return this.live(code).length > 0; }
  send(code, msg) {
    const conn = this.live(code).at(-1);
    conn?.send(msg);
    return !!conn;
  }
}

addEventListener('beforeunload', () => window.rookeryNet?.conns.forEach(set => set.forEach(c => c.open && c.send({ t: 'bye' }))));
