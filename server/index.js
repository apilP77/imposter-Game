import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server } from 'socket.io';
import * as G from './game.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TRUST_PROXY = process.env.TRUST_PROXY === '1';

// ---- tiny sliding-window rate limiter ----
const hits = new Map();
function allow(key, max, windowMs) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) {
    hits.set(key, list);
    return false;
  }
  list.push(now);
  hits.set(key, list);
  return true;
}

export const PROTOCOL = 3; // bump when client and server must change together

export function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self'; " +
        "font-src 'self'; img-src 'self' data:; connect-src 'self' ws: wss:; " +
        "frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-cache',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    next();
  });
  app.get('/healthz', (req, res) => res.send('ok'));
  app.use(express.static(PUBLIC_DIR));

  const server = http.createServer(app);
  const origins = process.env.ALLOWED_ORIGIN ? process.env.ALLOWED_ORIGIN.split(',') : undefined;
  const io = new Server(server, {
    maxHttpBufferSize: 4096,
    pingInterval: 8000,
    pingTimeout: 8000,
    cors: origins ? { origin: origins } : undefined,
  });

  const broadcast = (room) => {
    for (const p of room.players) {
      if (p.socketId) io.to(p.socketId).emit('state', G.viewFor(room, p));
    }
  };

  io.on('connection', (socket) => {
    socket.emit('hello', { protocol: PROTOCOL });
    const ip = TRUST_PROXY
      ? String(socket.handshake.headers['x-forwarded-for'] || '').split(',')[0].trim() || socket.handshake.address
      : socket.handshake.address;

    const attach = (room, p) => {
      if (p.socketId && p.socketId !== socket.id) {
        const old = io.sockets.sockets.get(p.socketId);
        if (old) {
          old.data = {};
          old.emit('replaced');
        }
      }
      p.socketId = socket.id;
      p.connected = true;
      socket.data = { code: room.code, pid: p.pid };
      G.ensureHost(room);
    };

    const current = () => {
      const room = G.rooms.get(socket.data?.code);
      const p = room?.players.find((q) => q.pid === socket.data?.pid);
      if (!room || !p) throw new G.GameError('You are not in a room.');
      return { room, p };
    };

    const on = (event, { max, windowMs, perIp = false }, fn) => {
      socket.on(event, (data, ack) => {
        const cb = typeof ack === 'function' ? ack : () => {};
        try {
          const key = perIp ? `${event}:ip:${ip}` : `${event}:${socket.id}`;
          if (!allow(key, max, windowMs)) throw new G.GameError('Slow down a little.');
          const d = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
          cb({ ok: true, ...(fn(d) || {}) });
        } catch (e) {
          if (!(e instanceof G.GameError)) console.error(e);
          cb({ ok: false, error: e instanceof G.GameError ? e.message : 'Something went wrong.' });
        }
      });
    };

    const enter = ({ room, player }) => {
      attach(room, player);
      socket.join(room.code);
      broadcast(room);
      return { code: room.code, token: player.token };
    };

    on('create', { max: 5, windowMs: 60_000, perIp: true }, (d) => enter(G.createRoom(d.name)));
    on('join', { max: 12, windowMs: 60_000, perIp: true }, (d) => enter(G.joinRoom(d.code, d.name)));
    on('resume', { max: 20, windowMs: 60_000, perIp: true }, (d) => enter(G.resumeRoom(d.code, d.token)));

    const act = (event, max, windowMs, fn) =>
      on(event, { max, windowMs }, (d) => {
        const { room, p } = current();
        const out = fn(room, p, d);
        broadcast(room);
        return out;
      });

    act('start', 6, 30_000, (room, p, d) => G.startGame(room, p, d));
    act('again', 6, 20_000, (room, p) => G.newRound(room, p));
    act('lobby', 6, 20_000, (room, p) => G.backToLobby(room, p));

    on('leave', { max: 5, windowMs: 10_000 }, () => {
      const { room, p } = current();
      socket.leave(room.code);
      socket.data = {};
      p.socketId = null;
      p.connected = false;
      if (room.phase === 'lobby') G.removeFromLobby(room, p);
      else G.ensureHost(room);
      if (G.rooms.has(room.code)) broadcast(room);
    });

    socket.on('disconnect', () => {
      hits.forEach((_, k) => k.endsWith(socket.id) && hits.delete(k));
      const room = G.rooms.get(socket.data?.code);
      const p = room?.players.find((q) => q.pid === socket.data?.pid);
      if (!room || !p || p.socketId !== socket.id) return;
      p.connected = false;
      p.socketId = null;
      G.ensureHost(room);
      broadcast(room);
    });
  });

  const timer = setInterval(() => {
    for (const room of G.sweep()) io.to(room.code).emit('closed');
    const now = Date.now();
    for (const [k, list] of hits) if (!list.some((t) => now - t < 60_000)) hits.delete(k);
  }, 30_000);
  timer.unref();
  server.on('close', () => clearInterval(timer));

  return { server, io };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 3000;
  createServer().server.listen(port, () => console.log(`Impostor running on http://localhost:${port}`));
}
