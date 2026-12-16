// Cloudflare Worker: serves public/ as static assets, and sends /ws/:roomCode to that room's Durable Object.
import { DurableObject } from 'cloudflare:workers';
import { RoomCore } from './room.js';

/* ---------- the Durable Object: one instance per room code ---------- */
export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sockets = new Map(); // cid -> WebSocket
    // Pings are answered by the runtime without waking this object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    const io = {
      send: (cid, msg) => {
        try {
          this.sockets.get(cid)?.send(JSON.stringify(msg));
        } catch {
          /* socket already gone */
        }
      },
      bind: (cid, pid) => {
        const ws = this.sockets.get(cid);
        if (ws) ws.serializeAttachment({ ...ws.deserializeAttachment(), pid });
      },
      close: (cid, code, reason) => {
        try {
          this.sockets.get(cid)?.close(code, reason);
        } catch {
          /* ignore */
        }
        this.sockets.delete(cid);
      },
      save: (room) => {
        if (room) ctx.storage.put('room', room);
        else ctx.storage.deleteAll().then(() => ctx.storage.deleteAlarm());
      },
      alarm: (ms) => (ms == null ? ctx.storage.deleteAlarm() : ctx.storage.setAlarm(ms)),
      now: () => Date.now(),
    };
    // Load the room, and find the players' sockets again if we just woke from hibernation.
    ctx.blockConcurrencyWhile(async () => {
      const room = (await ctx.storage.get('room')) || null;
      this.core = new RoomCore(io, { room });
      for (const ws of ctx.getWebSockets()) {
        const a = ws.deserializeAttachment();
        if (!a?.cid) continue;
        this.sockets.set(a.cid, ws);
        this.core.addConn(a.cid, a.ip, a.pid, { fresh: false });
      }
    });
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const code = request.headers.get('x-room-code') || '';
    if (!this.core.code) this.core.code = code;
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const cid = crypto.randomUUID();
    const ip = request.headers.get('x-client-ip') || '';
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ cid, ip, pid: null });
    this.sockets.set(cid, server);
    this.core.addConn(cid, ip);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, message) {
    const a = ws.deserializeAttachment();
    if (a?.cid) this.core.message(a.cid, message);
  }

  webSocketClose(ws, code) {
    this.gone(ws, code);
  }

  webSocketError(ws) {
    this.gone(ws, 1011);
  }

  gone(ws, code) {
    const a = ws.deserializeAttachment();
    try {
      ws.close(code >= 1000 && code < 5000 && code !== 1005 && code !== 1006 ? code : 1000);
    } catch {
      /* already closed */
    }
    if (a?.cid) {
      this.sockets.delete(a.cid);
      this.core.closeConn(a.cid);
    }
  }

  alarm() {
    this.core.alarm();
  }
}

/* ---------- the Worker ---------- */
const hits = new Map(); // per-IP connection limiter (best effort: each Worker isolate counts for itself)
function allow(ip, max, windowMs) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  const ok = list.length < max;
  if (ok) list.push(now);
  if (list.length) hits.set(ip, list);
  else hits.delete(ip);
  if (hits.size > 2000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return ok;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/healthz') return new Response('ok');

    const m = url.pathname.match(/^\/ws\/([A-Za-z0-9]{4})$/);
    if (!m) return env.ASSETS.fetch(request);
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    // Browsers always send Origin on WebSockets: only accept our own pages.
    const origin = request.headers.get('Origin');
    if (origin && new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 });
    const ip = request.headers.get('CF-Connecting-IP') || '';
    if (!allow(ip, 30, 60_000)) return new Response('Slow down a little.', { status: 429 });

    const code = m[1].toUpperCase();
    const headers = new Headers(request.headers);
    headers.set('x-room-code', code);
    headers.set('x-client-ip', ip);
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(new Request(request, { headers }));
  },
};
