// Authoritative room rules for online mode (pure functions over one room object: no sockets, no storage).
// The Durable Object / RoomCore keeps the room object; there is no global room registry. The server picks the impostor and the words and
// tells each player ONLY their own card. After the cards are dealt, the group plays out loud in their call.
import { randInt, ROOM_ALPHABET as ALPHABET, setupRound, sanitizeText, cleanPairs, tally, isGuessCorrect, GUESS_MAX, MIN_PLAYERS, MAX_PLAYERS, NAME_MAX } from '../public/js/core.js';
import { CATEGORIES, CUSTOM_ID } from '../public/js/words.js';

export const ROOM_TTL = 3 * 60 * 60 * 1000; // hard expiry: 3 hours
export const IDLE_TTL = 45 * 60 * 1000; // idle expiry
export const EMPTY_TTL = 30 * 60 * 1000; // nobody connected for this long: the room is deleted
export const HOST_GRACE = 2 * 60 * 1000; // a host whose phone drops out keeps the role this long
export const VOTE_MS = 45_000; // time to vote; whatever is in by then is counted
export const TALK_MINUTES = [2, 3, 5]; // how long the group talks before the vote opens

export class GameError extends Error {}
const fail = (msg) => {
  throw new GameError(msg);
};
const hex = (n) => {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
};
/** Constant-time string compare (no Buffer / node:crypto, so it runs in Workers too). */
function sameString(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
const touch = (room) => (room.touched = Date.now());

export function cleanName(raw) {
  const n = sanitizeText(raw, NAME_MAX);
  if (!n) fail('Enter a name first.');
  return n;
}
export function cleanCode(raw) {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

function addPlayer(room, name) {
  const used = new Set(room.players.map((p) => p.color));
  let color = 0;
  while (used.has(color)) color++;
  const p = { pid: hex(4), token: hex(24), name, color, connected: false };
  room.players.push(p);
  return p;
}

/** Make a new room with this code (the caller checks the code is free). */
export function createRoom(rawName, rawCode) {
  const name = cleanName(rawName);
  const code = cleanCode(rawCode);
  if (code.length !== 4) fail('Could not make a room code. Try again.');
  const room = {
    code, created: Date.now(), touched: Date.now(), emptySince: null, phase: 'lobby', players: [], host: null,
    used: [], opts: null, secret: null,
  };
  const p = addPlayer(room, name);
  room.host = p.pid;
  return { room, player: p };
}

export function joinRoom(room, rawName) {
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

export function resumeRoom(room, rawToken) {
  const token = typeof rawToken === 'string' ? rawToken : '';
  if (!room || token.length !== 48) fail('Session expired.');
  const p = room.players.find((q) => sameString(q.token, token));
  if (!p) fail('Session expired.');
  touch(room);
  return { room, player: p };
}

/** The host stays the host through a locked screen or a switch of apps; only a long absence or leaving hands it on. */
export function ensureHost(room, now = Date.now()) {
  const host = room.players.find((p) => p.pid === room.host);
  if (host && (host.connected || (host.awaySince && now - host.awaySince < HOST_GRACE))) return;
  const next = room.players.find((p) => p.connected);
  if (next) room.host = next.pid;
}

export function removeFromLobby(room, p) {
  room.players = room.players.filter((q) => q !== p);
  if (room.players.length) ensureHost(room); // an empty room is deleted by the caller
}

const wordFor = (room, p) => (room.secret.impostor === p.pid ? room.secret.impostorWord : room.secret.groupWord);

/** Pick the impostor and words with the shared secure-random rules, using the connected players. */
function deal(room) {
  room.players = room.players.filter((q) => q.connected); // drop anyone who is not here
  if (room.players.length < MIN_PLAYERS) fail(`You need at least ${MIN_PLAYERS} players.`);
  const r = setupRound({ count: room.players.length, used: room.used || [], ...room.opts });
  room.used = r.used;
  room.round = (room.round || 0) + 1;
  room.secret = {
    order: r.order.map((i) => room.players[i].pid), // who speaks, in this order, round and round
    stage: 'clues', // 'clues' -> 'vote' -> 'guess' (impostor caught) -> 'done'
    voteAt: Date.now() + room.opts.minutes * 60_000,
    turn: 0, // how many turns have passed
    votes: {}, // voter pid -> target pid
    tied: null, // the tied players, during the one revote
    rows: [],
    result: null,
    impostorName: room.players[r.impostor].name, // kept in case they leave before the result
    impostorColor: room.players[r.impostor].color,
    impostor: room.players[r.impostor].pid,
    starterName: room.players[r.order[0]].name,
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
    noWord: d.noWord === true,
    hideCategory: d.hideCategory === true,
    minutes: TALK_MINUTES.includes(d.minutes) ? d.minutes : 3,
  };
  deal(room);
}

export function newRound(room, p) {
  if (room.host !== p.pid) fail('Only the host can deal a new round.');
  if (room.phase !== 'play') fail('Start the game first.');
  deal(room);
}

/* ---------- vote, last guess, result ---------- */
function openVote(room, now) {
  room.secret.stage = 'vote';
  room.secret.votes = {};
  room.secret.voteEnds = now + VOTE_MS;
}

/** Count the votes, or end an unmade guess, once the time is over. Returns true if it just did. */
export function closeVoteIfDue(room, now = Date.now()) {
  if (room?.phase === 'play' && room.secret.stage === 'guess' && now >= room.secret.guessEnds) {
    finish(room, 'group', 'skipped');
    return true;
  }
  if (room?.phase !== 'play' || room.secret.stage !== 'vote' || now < room.secret.voteEnds) return false;
  if (Object.keys(room.secret.votes).length) countVotes(room, now);
  else finish(room, 'impostor', 'novotes');
  return true;
}

/** Open the vote once the talking time is over. Returns true if it just opened. */
export function openVoteIfDue(room, now = Date.now()) {
  if (room?.phase !== 'play' || room.secret.stage !== 'clues' || now < room.secret.voteAt) return false;
  openVote(room, now);
  return true;
}

/** More than half of the players who are here must ask before the vote opens early. No one person can. */
const votesNeeded = (room) => Math.floor(room.players.filter((q) => q.connected).length / 2) + 1;

/** The speaker passes the turn on. If their phone has dropped, anyone may, so the round never sticks. */
export function nextTurn(room, p, d) {
  if (room.phase !== 'play' || room.secret.stage !== 'clues') fail('There are no turns to pass now.');
  const s = room.secret;
  const order = s.order.filter((pid) => room.players.some((q) => q.pid === pid));
  const speaker = room.players.find((q) => q.pid === order[s.turn % order.length]);
  if (d?.turn !== s.turn) return; // a second tap, or an old screen
  if (speaker.pid !== p.pid && speaker.connected) fail(`It is ${speaker.name}'s turn.`);
  s.turn++;
  touch(room);
}

/** Don't like the word? When more than half ask, everyone is dealt a new one. */
export function askNewWord(room, p) {
  if (room.phase !== 'play' || room.secret.stage !== 'clues') fail('The word cannot be changed now.');
  const s = room.secret;
  s.skip = [...new Set([...(s.skip || []), p.pid])];
  touch(room);
  if (s.skip.filter((pid) => room.players.some((q) => q.pid === pid && q.connected)).length >= votesNeeded(room)) deal(room);
}

export function callVote(room, p, now = Date.now()) {
  if (room.phase !== 'play' || room.secret.stage !== 'clues') fail('The vote cannot start now.');
  const s = room.secret;
  s.ready = [...new Set([...(s.ready || []), p.pid])];
  touch(room);
  if (s.ready.filter((pid) => room.players.some((q) => q.pid === pid && q.connected)).length >= votesNeeded(room)) openVote(room, now);
}

const candidates = (room) => room.secret.tied || room.players.map((q) => q.pid);

export function castVote(room, p, d, now = Date.now()) {
  if (room.phase !== 'play' || room.secret.stage !== 'vote') fail('Voting is not open.');
  const s = room.secret;
  if (s.votes[p.pid]) fail('You already voted.');
  if (d.id === p.pid || !candidates(room).includes(d.id)) fail('Pick another player.');
  s.votes[p.pid] = d.id;
  touch(room);
  if (room.players.every((q) => s.votes[q.pid])) countVotes(room, now);
}

/** The host may count without waiting for someone who is away. */
export function closeVote(room, p, now = Date.now()) {
  if (room.host !== p.pid) fail('Only the host can count the votes early.');
  if (room.phase !== 'play' || room.secret.stage !== 'vote') fail('Voting is not open.');
  if (!Object.keys(room.secret.votes).length) fail('Nobody has voted yet.');
  countVotes(room, now);
  touch(room);
}

function countVotes(room, now) {
  const s = room.secret;
  const { counts, top } = tally(s.votes, candidates(room));
  s.rows = room.players.filter((q) => q.pid in counts).map((q) => ({ player: { name: q.name, color: q.color }, count: counts[q.pid] }));
  if (top.length > 1) {
    if (s.tied) return finish(room, 'impostor', 'tie');
    s.tied = top; // one revote between the tied players
    s.votes = {};
    s.voteEnds = now + VOTE_MS; // the revote gets its own time
    return;
  }
  if (top[0] === s.impostor) {
    s.stage = 'guess';
    s.guessEnds = now + VOTE_MS;
    return;
  }
  finish(room, 'impostor', 'wrong', { outName: room.players.find((q) => q.pid === top[0])?.name });
}

/** The caught impostor's one guess. The host may skip it (for example if the impostor lost connection). */
export function makeGuess(room, p, d) {
  if (room.phase !== 'play' || room.secret.stage !== 'guess') fail('There is nothing to guess now.');
  if (d.skip === true) {
    if (room.host !== p.pid) fail('Only the host can skip the guess.');
    return finish(room, 'group', 'skipped');
  }
  if (room.secret.impostor !== p.pid) fail('Only the impostor can guess.');
  const text = sanitizeText(d.text, GUESS_MAX);
  if (!text) fail('Type your guess.');
  const right = isGuessCorrect(text, room.secret.groupWord);
  finish(room, right ? 'impostor' : 'group', right ? 'guess-right' : 'guess-wrong', { guess: text });
}

function finish(room, winner, reason, extra = {}) {
  const s = room.secret;
  s.stage = 'done';
  s.result = {
    winner, reason, ...extra,
    impostorName: s.impostorName, impostorColor: s.impostorColor,
    groupWord: s.groupWord, impostorWord: s.impostorWord, category: s.category, rows: s.rows,
  };
  touch(room);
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
    const s = room.secret;
    v.role = s.impostor === p.pid ? 'impostor' : 'group'; // your own role only
    v.category = room.opts.hideCategory ? '' : s.category; // same hint for everyone
    v.starter = s.starterName;
    v.round = room.round;
    v.stage = s.stage;
    if (s.stage === 'clues') {
      v.voteIn = Math.max(0, s.voteAt - Date.now()); // time left, so phone clocks do not matter
      const order = (s.order || []).map((pid) => room.players.find((q) => q.pid === pid)).filter(Boolean);
      v.order = order.map((q) => ({ id: q.pid, name: q.name, away: !q.connected }));
      v.turn = s.turn;
      const ready = s.ready || [];
      v.ready = ready.filter((pid) => room.players.some((q) => q.pid === pid && q.connected)).length;
      v.needed = votesNeeded(room);
      v.asked = ready.includes(p.pid);
      const skip = s.skip || [];
      v.skips = skip.filter((pid) => room.players.some((q) => q.pid === pid && q.connected)).length;
      v.skipped = skip.includes(p.pid);
    }
    if (s.stage === 'guess') v.guessLeft = Math.max(0, s.guessEnds - Date.now());
    if (s.stage === 'vote') {
      v.voteLeft = Math.max(0, s.voteEnds - Date.now());
      v.options = room.players.filter((q) => q.pid !== p.pid && candidates(room).includes(q.pid)).map((q) => ({ id: q.pid, name: q.name, color: q.color }));
      v.revote = !!s.tied;
      v.myVote = s.votes[p.pid] || null;
      v.voted = Object.keys(s.votes).length; // how many, never who for
    }
    v.result = s.result; // null until the round is over
  }
  return v;
}

/** Has the room outlived its hard limit, its idle limit, or sat empty too long? */
export function isExpired(room, now = Date.now()) {
  return now - room.created > ROOM_TTL || now - room.touched > IDLE_TTL || (room.emptySince != null && now - room.emptySince > EMPTY_TTL);
}

/** When the room next expires (ms timestamp). Used to set the Durable Object alarm. */
export function nextExpiry(room) {
  const t = [room.created + ROOM_TTL + 1, room.touched + IDLE_TTL + 1];
  if (room.emptySince != null) t.push(room.emptySince + EMPTY_TTL + 1);
  const host = room.players.find((p) => p.pid === room.host);
  if (host && !host.connected && host.awaySince && room.players.some((p) => p.connected)) t.push(host.awaySince + HOST_GRACE + 1);
  if (room.phase === 'play' && room.secret.stage === 'clues') t.push(room.secret.voteAt); // the same alarm opens the vote
  if (room.phase === 'play' && room.secret.stage === 'vote') t.push(room.secret.voteEnds); // and closes it
  if (room.phase === 'play' && room.secret.stage === 'guess') t.push(room.secret.guessEnds);
  return Math.min(...t);
}
