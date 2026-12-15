// Authoritative room state for online mode. The server picks the impostor and the words and
// tells each player ONLY their own card. After the cards are dealt, the group plays out loud in their call.
import crypto from 'node:crypto';
import { randInt, setupRound, sanitizeText, cleanPairs, MIN_PLAYERS, MAX_PLAYERS, NAME_MAX } from '../public/js/core.js';
import { CATEGORIES, CUSTOM_ID } from '../public/js/words.js';

export const ROOM_TTL = 3 * 60 * 60 * 1000; // hard expiry: 3 hours
export const IDLE_TTL = 45 * 60 * 1000; // idle expiry
export const MAX_ROOMS = 500;

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L
export const rooms = new Map();

export class GameError extends Error {}
const fail = (msg) => {
  throw new GameError(msg);
};
const hex = (n) => crypto.randomBytes(n).toString('hex');
const touch = (room) => (room.touched = Date.now());

export function cleanName(raw) {
  const n = sanitizeText(raw, NAME_MAX);
  if (!n) fail('Enter a name first.');
  return n;
}
export function cleanCode(raw) {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

function newCode() {
  for (let t = 0; t < 60; t++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += ALPHABET[randInt(ALPHABET.length)];
    if (!rooms.has(c)) return c;
  }
  return null;
}

function addPlayer(room, name) {
  const used = new Set(room.players.map((p) => p.color));
  let color = 0;
  while (used.has(color)) color++;
  const p = { pid: hex(4), token: hex(24), name, color, connected: false, socketId: null };
  room.players.push(p);
  return p;
}

export function createRoom(rawName) {
  const name = cleanName(rawName);
  if (rooms.size >= MAX_ROOMS) fail('The server is busy. Try again in a few minutes.');
  const code = newCode();
  if (!code) fail('Could not make a room code. Try again.');
  const room = {
    code, created: Date.now(), touched: Date.now(), phase: 'lobby', players: [], host: null,
    lastKey: null, opts: null, secret: null,
  };
  const p = addPlayer(room, name);
  room.host = p.pid;
  rooms.set(code, room);
  return { room, player: p };
}

export function joinRoom(rawCode, rawName) {
  const room = rooms.get(cleanCode(rawCode));
  if (!room) fail('No room with that code.');
  const name = cleanName(rawName);
  const same = room.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (same) {
    if (same.connected) fail('That name is already in use in this room.');
    touch(room);
    return { room, player: same }; // rejoin: keep the seat
  }
  if (room.phase !== 'lobby') fail('That game already started. To rejoin, use the exact name you had.');
  if (room.players.length >= MAX_PLAYERS) fail('This room is full.');
  touch(room);
  return { room, player: addPlayer(room, name) };
}

export function resumeRoom(rawCode, rawToken) {
  const room = rooms.get(cleanCode(rawCode));
  const token = typeof rawToken === 'string' ? rawToken : '';
  if (!room || token.length !== 48) fail('Session expired.');
  const given = Buffer.from(token);
  const p = room.players.find((q) => {
    const real = Buffer.from(q.token);
    return real.length === given.length && crypto.timingSafeEqual(real, given);
  });
  if (!p) fail('Session expired.');
  touch(room);
  return { room, player: p };
}

export function ensureHost(room) {
  const host = room.players.find((p) => p.pid === room.host);
  if (host && host.connected) return;
  const next = room.players.find((p) => p.connected);
  if (next) room.host = next.pid;
}

export function removeFromLobby(room, p) {
  room.players = room.players.filter((q) => q !== p);
  if (!room.players.length) rooms.delete(room.code);
  else ensureHost(room);
}

const wordFor = (room, p) => (room.secret.impostor === p.pid ? room.secret.impostorWord : room.secret.groupWord);

/** Pick the impostor and words with the shared secure-random rules, using the connected players. */
function deal(room) {
  room.players = room.players.filter((q) => q.connected); // drop anyone who is not here
  if (room.players.length < MIN_PLAYERS) fail(`You need at least ${MIN_PLAYERS} players.`);
  const r = setupRound({ count: room.players.length, lastKey: room.lastKey, ...room.opts });
  room.lastKey = r.pairKey;
  room.secret = {
    impostor: room.players[r.impostor].pid,
    groupWord: r.groupWord,
    impostorWord: r.impostorWord,
    category: r.category,
  };
  room.phase = 'play';
  touch(room);
}

export function startGame(room, p, d) {
  if (room.host !== p.pid) fail('Only the host can start.');
  if (room.phase !== 'lobby') fail('The game already started.');
  const custom = cleanPairs(d.custom);
  const ids = Array.isArray(d.cats)
    ? d.cats.filter((c) => CATEGORIES.some((k) => k.id === c) || (c === CUSTOM_ID && custom.length))
    : [];
  if (!ids.length) fail('Pick at least one category.');
  room.opts = {
    categoryIds: ids,
    custom,
    difficulty: ['all', 'easy', 'hard'].includes(d.difficulty) ? d.difficulty : 'all',
    noWord: d.noWord === true,
  };
  deal(room);
}

export function newRound(room, p) {
  if (room.host !== p.pid) fail('Only the host can deal a new round.');
  if (room.phase !== 'play') fail('Start the game first.');
  deal(room);
}

export function backToLobby(room, p) {
  if (room.host !== p.pid) fail('Only the host can do that.');
  if (room.phase !== 'play') fail('Already in the lobby.');
  room.phase = 'lobby';
  room.secret = null;
  room.players = room.players.filter((q) => q.connected);
  ensureHost(room);
  touch(room);
}

/** What ONE player is allowed to see: their own word and role only. */
export function viewFor(room, p) {
  const v = {
    code: room.code,
    phase: room.phase,
    you: p.pid,
    isHost: room.host === p.pid,
    expiresAt: room.created + ROOM_TTL,
    players: room.players.map((q) => ({
      id: q.pid, name: q.name, color: q.color, connected: q.connected, host: q.pid === room.host,
    })),
  };
  if (room.phase === 'play') {
    v.word = wordFor(room, p);
    v.role = room.secret.impostor === p.pid ? 'impostor' : 'group'; // your own role only
    v.category = room.secret.category; // same hint for everyone
  }
  return v;
}

export function sweep(now = Date.now()) {
  const dead = [];
  for (const room of rooms.values()) {
    if (now - room.created > ROOM_TTL || now - room.touched > IDLE_TTL) dead.push(room);
  }
  dead.forEach((r) => rooms.delete(r.code));
  return dead;
}
