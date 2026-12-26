// RoomCore: everything one online room does, with NO Cloudflare APIs, so it can be unit tested in Node.
// The Durable Object (server/worker.js) only connects it to real WebSockets and to storage.
//
// Wire protocol (one plain WebSocket per player), JSON text frames:
//   client -> server  {"t":"join","d":{...},"i":7}     "i" is optional; when present the server answers
//   server -> client  {"t":"ack","i":7,"d":{"ok":true,...}}
//   server -> client  {"t":"state","d":{...}} | {"t":"hello","d":{"protocol":8}} | {"t":"closed"} | {"t":"replaced"}
// Event names and payloads are the same ones the old socket.io code used.
import * as G from './game.js';

export const PROTOCOL = 10; // bump when client and server must change together
export const MAX_MESSAGE = 4096;

const LIMITS = {
  create: { max: 5, windowMs: 60_000, perIp: true },
  join: { max: 12, windowMs: 60_000, perIp: true },
  resume: { max: 20, windowMs: 60_000, perIp: true },
  start: { max: 6, windowMs: 30_000 },
  again: { max: 6, windowMs: 20_000 },
  callvote: { max: 6, windowMs: 20_000 },
  newword: { max: 6, windowMs: 20_000 },
  next: { max: 30, windowMs: 20_000 },
  vote: { max: 10, windowMs: 20_000 },
  count: { max: 6, windowMs: 20_000 },
  guess: { max: 6, windowMs: 20_000 },
  lobby: { max: 6, windowMs: 20_000 },
  leave: { max: 5, windowMs: 10_000 },
};

/**
 * io = {
 *   send(cid, message)       deliver one JSON-able message to a connection
 *   bind(cid, pid|null)      remember which player a connection is (survives hibernation)
 *   close(cid, code, reason) close a connection
 *   save(room|null)          persist the room (null = delete it)
 *   alarm(ms|null)           schedule the next expiry check
 *   now()                    clock
 * }
 */
export class RoomCore {
  constructor(io, { room = null, code = null } = {}) {
    this.io = io;
    this.room = room;
    this.code = code || room?.code || null; // the 4-letter name of this room
    this.conns = new Map(); // cid -> { pid, ip }
    this.hits = new Map(); // rate limiter
    this.alarmAt = undefined;
    if (room) for (const p of room.players) p.connected = false; // recomputed from live connections
  }

  /** A connection exists (new, or found again after the Durable Object woke up). */
  addConn(cid, ip = '', pid = null, { fresh = true } = {}) {
    this.conns.set(cid, { pid, ip });
    if (!fresh) {
      const p = pid && this.room?.players.find((q) => q.pid === pid);
      if (p) p.connected = true;
      return;
    }
    this.io.send(cid, { t: 'hello', d: { protocol: PROTOCOL } });
  }

  now() {
    return this.io.now();
  }

  allow(key, max, windowMs) {
    const now = this.now();
    const list = (this.hits.get(key) || []).filter((t) => now - t < windowMs);
    const ok = list.length < max;
    if (ok) list.push(now);
    this.hits.set(key, list);
    return ok;
  }

  message(cid, raw) {
    const c = this.conns.get(cid);
    if (!c || typeof raw !== 'string' || raw.length > MAX_MESSAGE) return;
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    const lim = LIMITS[m.t];
    if (!lim) return; // unknown event: ignore
    const reply = (r) => Number.isFinite(m.i) && this.io.send(cid, { t: 'ack', i: m.i, d: r });
    try {
      if (this.room && G.isExpired(this.room, this.now())) this.expire();
      this.catchUp();
      const key = lim.perIp ? `${m.t}:ip:${c.ip}` : `${m.t}:${cid}`;
      if (!this.allow(key, lim.max, lim.windowMs)) throw new G.GameError('Slow down a little.');
      const d = m.d && typeof m.d === 'object' && !Array.isArray(m.d) ? m.d : {};
      const out = this[`on_${m.t}`](cid, c, d) || {};
      this.commit();
      reply({ ok: true, ...out });
    } catch (e) {
      if (!(e instanceof G.GameError)) console.error(e);
      reply({ ok: false, error: e instanceof G.GameError ? e.message : 'Something went wrong.', ...(e.extra || {}) });
    }
  }

  /* ---------- events ---------- */
  on_create(cid, c, d) {
    if (c.pid) throw new G.GameError('You are already in a room.');
    if (this.room) {
      const e = new G.GameError('That room code is taken. Try again.');
      e.extra = { taken: true };
      throw e;
    }
    const made = G.createRoom(d.name, this.code);
    this.room = made.room;
    return this.enter(cid, c, made);
  }

  on_join(cid, c, d) {
    if (c.pid) throw new G.GameError('You are already in a room.');
    return this.enter(cid, c, G.joinRoom(this.room, d.name));
  }

  on_resume(cid, c, d) {
    let seat;
    try {
      seat = G.resumeRoom(this.room, d.token);
    } catch (e) {
      e.extra = { gone: true }; // tells the phone to forget this seat, not to keep trying
      throw e;
    }
    return this.enter(cid, c, seat);
  }

  on_start(cid, c, d) {
    const { room, p } = this.current(c);
    G.startGame(room, p, d);
    this.broadcast();
  }

  on_again(cid, c) {
    const { room, p } = this.current(c);
    G.newRound(room, p);
    this.broadcast();
  }

  on_callvote(cid, c) {
    const { room, p } = this.current(c);
    G.callVote(room, p, this.now());
    this.broadcast();
  }

  on_next(cid, c, d) {
    const { room, p } = this.current(c);
    G.nextTurn(room, p, d);
    this.broadcast();
  }

  on_newword(cid, c) {
    const { room, p } = this.current(c);
    G.askNewWord(room, p);
    this.broadcast();
  }

  on_vote(cid, c, d) {
    const { room, p } = this.current(c);
    G.castVote(room, p, d, this.now());
    this.broadcast();
  }

  on_count(cid, c) {
    const { room, p } = this.current(c);
    G.closeVote(room, p, this.now());
    this.broadcast();
  }

  on_guess(cid, c, d) {
    const { room, p } = this.current(c);
    G.makeGuess(room, p, d);
    this.broadcast();
  }

  on_lobby(cid, c) {
    const { room, p } = this.current(c);
    G.backToLobby(room, p);
    this.broadcast();
  }

  on_leave(cid, c) {
    const { room, p } = this.current(c);
    c.pid = null;
    this.io.bind(cid, null);
    p.connected = false;
    p.awaySince = null; // left on purpose: the host role moves on at once
    if (room.phase === 'lobby') G.removeFromLobby(room, p);
    else G.ensureHost(room, this.now());
    if (!room.players.length) return this.destroy();
    this.noteEmpty();
    this.broadcast();
  }

  /* ---------- helpers ---------- */
  current(c) {
    const p = this.room?.players.find((q) => q.pid === c.pid);
    if (!this.room || !p) throw new G.GameError('You are not in a room.');
    return { room: this.room, p };
  }

  /** Seat this connection as player p. Any other connection of the same player is told it was replaced. */
  enter(cid, c, { room, player }) {
    for (const [oid, o] of this.conns) {
      if (oid !== cid && o.pid === player.pid) {
        o.pid = null;
        this.io.bind(oid, null);
        this.io.send(oid, { t: 'replaced' });
      }
    }
    c.pid = player.pid;
    this.io.bind(cid, player.pid);
    player.connected = true;
    player.awaySince = null;
    room.emptySince = null;
    G.ensureHost(room, this.now());
    this.broadcast();
    return { code: room.code, token: player.token };
  }

  broadcast() {
    if (!this.room) return;
    for (const [cid, c] of this.conns) {
      const p = c.pid && this.room.players.find((q) => q.pid === c.pid);
      if (p) this.io.send(cid, { t: 'state', d: G.viewFor(this.room, p) });
    }
  }

  noteEmpty() {
    const room = this.room;
    if (room && !room.players.some((p) => p.connected) && room.emptySince == null) room.emptySince = this.now();
  }

  closeConn(cid) {
    const c = this.conns.get(cid);
    this.conns.delete(cid);
    for (const k of this.hits.keys()) if (k.endsWith(`:${cid}`)) this.hits.delete(k);
    const room = this.room;
    const p = c?.pid && room?.players.find((q) => q.pid === c.pid);
    if (!p) return;
    p.connected = [...this.conns.values()].some((o) => o.pid === p.pid);
    if (p.connected) return;
    p.awaySince = this.now();
    G.ensureHost(room, this.now()); // the host keeps the role for a while: see HOST_GRACE
    this.noteEmpty();
    this.broadcast();
    this.commit();
  }

  /* ---------- lifetime ---------- */
  /** Persist the room and (re)schedule the expiry alarm. */
  commit() {
    if (!this.room) return;
    this.io.save(this.room);
    const at = G.nextExpiry(this.room);
    if (at !== this.alarmAt) {
      this.alarmAt = at;
      this.io.alarm(at);
    }
  }

  destroy() {
    this.room = null;
    this.alarmAt = undefined;
    this.io.save(null);
    this.io.alarm(null);
  }

  expire() {
    for (const cid of this.conns.keys()) {
      this.io.send(cid, { t: 'closed' });
      this.io.close(cid, 1000, 'room closed');
    }
    this.conns.clear();
    this.destroy();
  }

  /** Things that become due with time: the vote opens, or a long-gone host is replaced. */
  catchUp() {
    const room = this.room;
    if (!room) return;
    const host = room.host;
    G.ensureHost(room, this.now());
    const opened = G.openVoteIfDue(room, this.now());
    const counted = G.closeVoteIfDue(room, this.now());
    if (!opened && !counted && room.host === host) return;
    this.broadcast();
    this.commit();
  }

  /** Alarm fired: delete the room if it is over its limits, otherwise do what is due and look again later. */
  alarm() {
    if (!this.room) return;
    if (G.isExpired(this.room, this.now())) this.expire();
    else {
      this.catchUp();
      this.alarmAt = undefined;
      this.commit();
    }
  }
}
