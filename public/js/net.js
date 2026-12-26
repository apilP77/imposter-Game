// Tiny WebSocket client with a socket.io-like feel: on(event, fn) / emit(event, data, ack).
// Messages are JSON text frames {"t":"event","d":{...},"i":ackId}. Adds auto-reconnect with backoff, a ping/pong
// keepalive, and automatic rejoin of the saved session (room code + token) after every (re)connect.
import { SERVER_URL } from './config.js';

const PING_MS = 8_000; // answered without waking the room, so checking often costs almost nothing
const PONG_WAIT_MS = 10_000; // slow mobile data can take many seconds: do not drop a link that is only slow
const ACK_WAIT_MS = 10_000;
const OPEN_WAIT_MS = 8_000;
const RESUME_AGAIN_MS = 3_000;

export class Net {
  /** session: { get() -> {code, token}|null, clear() } used to put the player back in their seat. */
  constructor({ session } = {}) {
    this.session = session;
    this.handlers = new Map();
    this.acks = new Map();
    this.seq = 0;
    this.ws = null;
    this.code = null;
    this.want = false; // should we be connected?
    this.everOpen = false;
    this.attempt = 0;
    this.connected = false;
    // Back from another app or a locked screen: the link is often dead without saying so, so check it at once.
    this._onWake = () => {
      if (!this.want) return;
      if (this.connected) this.ping(6000);
      else if (!this.ws) this.dial();
    };
    addEventListener('online', this._onWake);
    addEventListener('pointerdown', () => this.connected && Date.now() - this.lastPong > PONG_WAIT_MS && this.ping(6000)); // a tap is a good time to check
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && this._onWake());
  }

  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, []);
    this.handlers.get(event).push(fn);
    return this;
  }

  fire(event, data) {
    for (const fn of this.handlers.get(event) || []) {
      try {
        fn(data);
      } catch (e) {
        console.error(e);
      }
    }
  }

  url() {
    const base = (SERVER_URL || location.origin).replace(/^http/, 'ws');
    return `${base}/ws/${this.code}`;
  }

  /**
   * Connect to a room's socket. Resolves true once open, false if the first try fails (unless retry: true, which keeps
   * trying with backoff). After a first success it always reconnects by itself when the connection drops.
   */
  open(code, { retry = false } = {}) {
    this.close();
    this.code = code;
    this.want = true;
    this.retry = retry;
    this.everOpen = false;
    this.attempt = 0;
    return new Promise((resolve) => {
      this.first = resolve;
      this.dial();
    });
  }

  dial() {
    clearTimeout(this.redial);
    let ws;
    try {
      ws = new WebSocket(this.url());
    } catch {
      return this.lost(null);
    }
    this.ws = ws;
    const opening = setTimeout(() => this.ws === ws && !this.connected && this.lost(ws), OPEN_WAIT_MS); // stuck on a weak signal
    ws.onopen = () => {
      clearTimeout(opening);
      if (this.ws !== ws) return;
      this.connected = true;
      this.everOpen = true;
      this.attempt = 0;
      this.lastPong = Date.now();
      this.pinger = setInterval(() => this.ping(), PING_MS);
      this.first?.(true);
      this.first = null;
      this.fire('connect');
      this.resume(ws);
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      this.lastPong = Date.now(); // anything from the server shows the link is alive
      if (e.data === 'pong') return;
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.t === 'ack') {
        const a = this.acks.get(m.i);
        if (a) {
          this.acks.delete(m.i);
          clearTimeout(a.timer);
          a.cb(m.d);
        }
      } else this.fire(m.t, m.d);
    };
    ws.onclose = ws.onerror = () => this.lost(ws);
  }

  /** Take the saved seat back. Only the room saying the seat is gone forgets it; anything else is tried again. */
  resume(ws) {
    const s = this.session?.get();
    if (this.ws !== ws || !s || s.code !== this.code) return;
    this.emit('resume', s, (r) => {
      if (r?.ok || r?.gone) {
        if (r.gone) this.session.clear(); // room closed, or token no longer valid
        this.fire('ready', r);
      } else this.again = setTimeout(() => this.resume(ws), RESUME_AGAIN_MS);
    });
  }

  ping(wait = PONG_WAIT_MS) {
    const ws = this.ws;
    if (!this.connected || ws?.readyState !== 1) return;
    const sent = Date.now();
    ws.send('ping');
    // No answer: drop it here and redial. Waiting for a dead link to close by itself can take a minute.
    setTimeout(() => this.lastPong < sent && this.ws === ws && document.visibilityState === 'visible' && this.lost(ws), wait);
  }

  lost(ws) {
    if (ws && this.ws !== ws) return;
    const was = this.connected;
    this.teardown();
    this.fire(was ? 'disconnect' : 'connect_error');
    if (!this.want) return;
    if (!this.everOpen && !this.retry) {
      this.want = false;
      this.first?.(false);
      this.first = null;
      return;
    }
    const wait = Math.min(8000, 500 * 2 ** this.attempt++) + Math.random() * 300;
    this.redial = setTimeout(() => this.want && this.dial(), wait);
  }

  teardown() {
    clearInterval(this.pinger);
    clearTimeout(this.redial);
    clearTimeout(this.again);
    if (this.ws) {
      this.ws.onopen = this.ws.onmessage = this.ws.onclose = this.ws.onerror = null;
      try {
        this.ws.close();
      } catch {
        /* ignore */
      }
    }
    this.ws = null;
    this.connected = false;
    for (const [id, a] of this.acks) {
      clearTimeout(a.timer);
      a.cb({ ok: false, error: 'Connection lost. Try again in a moment.' });
      this.acks.delete(id);
    }
  }

  /** Stop for good (no reconnecting). */
  close() {
    this.want = false;
    this.teardown();
    this.first?.(false);
    this.first = null;
  }

  emit(event, data = {}, cb) {
    if (!this.connected || this.ws?.readyState !== 1) return cb?.({ ok: false, error: 'Not connected. Reconnecting...' });
    const msg = { t: event, d: data };
    if (cb) {
      msg.i = ++this.seq;
      this.acks.set(msg.i, { cb, timer: setTimeout(() => this.acks.delete(msg.i) && cb({ ok: false, error: 'The server did not answer. Try again.' }), ACK_WAIT_MS) });
    }
    this.ws.send(JSON.stringify(msg));
  }
}
