// Shared game rules. Runs in the browser (offline mode) AND on the server (online mode).
// All randomness comes from crypto.getRandomValues. Math.random is never used.
import { CATEGORIES, CUSTOM_ID } from './words.js';

export const ROUNDS = 2;
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 12;
export const NAME_MAX = 14;
export const GUESS_MAX = 30;
export const WORD_MAX = 24;
export const MAX_CUSTOM = 20;

const cr = globalThis.crypto;
if (!cr || typeof cr.getRandomValues !== 'function') {
  throw new Error('Secure random numbers are not available in this environment.');
}

export const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L

/** Uniform integer in [0, max) using rejection sampling (no modulo bias). */
export function randInt(max) {
  if (!Number.isInteger(max) || max <= 0 || max > 2 ** 32) throw new RangeError('randInt: bad max');
  const limit = Math.floor(2 ** 32 / max) * max;
  const buf = new Uint32Array(1);
  do {
    cr.getRandomValues(buf);
  } while (buf[0] >= limit);
  return buf[0] % max;
}

/** Fisher-Yates shuffle, returns a new array. */
export function shuffle(items) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Set up one round. Each decision uses its own independent random draw:
 *  1. word pair (never the same as lastKey if another pair exists)
 *  2. which word of the pair is the group's
 *  3. who the impostor is
 *  4. speaking order (Fisher-Yates shuffle, or a rotation of the seating order if rotate=true)
 */
export function setupRound({ count, categoryIds, lastKey = null, rotate = false, difficulty = 'all', noWord = false, custom = [] }) {
  const level = { easy: 1, hard: 2 }[difficulty] ?? 0;
  const all = [];
  const pool = [];
  for (const cat of CATEGORIES) {
    if (!categoryIds.includes(cat.id)) continue;
    cat.pairs.forEach((pair, i) => {
      const entry = { key: `${cat.id}:${i}`, pair, category: cat.name };
      all.push(entry);
      if (!level || pair[2] === level) pool.push(entry);
    });
  }
  // The host's own pairs are always eligible, whatever the difficulty.
  if (categoryIds.includes(CUSTOM_ID)) cleanPairs(custom).forEach((pair, i) => pool.push({ key: `custom:${i}`, pair, category: 'Your words' }));
  if (!pool.length) pool.push(...all); // a difficulty with no pairs in the chosen categories falls back to every pair
  if (!pool.length) throw new Error('Pick at least one category.');
  const usable = pool.length > 1 ? pool.filter((p) => p.key !== lastKey) : pool;
  const chosen = usable[randInt(usable.length)];

  const flip = randInt(2);
  const groupWord = chosen.pair[flip];
  const impostorWord = noWord ? '' : chosen.pair[1 - flip]; // Mr. White mode: the impostor gets no word

  const impostor = randInt(count); // independent of the order below

  const seats = Array.from({ length: count }, (_, i) => i);
  let order;
  if (rotate) {
    const start = randInt(count);
    order = seats.map((_, k) => (start + k) % count);
  } else {
    order = shuffle(seats);
  }
  return { impostor, order, groupWord, impostorWord, pairKey: chosen.key, category: chosen.category };
}

/** Clean a list of host-made pairs: max 20, trimmed, two different non-empty words each. */
export function cleanPairs(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list.slice(0, MAX_CUSTOM)) {
    if (!Array.isArray(item)) continue;
    const a = sanitizeText(item[0], WORD_MAX);
    const b = sanitizeText(item[1], WORD_MAX);
    if (a && b && a.toLowerCase() !== b.toLowerCase()) out.push([a, b, 1]);
  }
  return out;
}

/** Plurality tally among candidates. votes: { voterId: targetId } */
export function tally(votes, candidates) {
  const counts = {};
  candidates.forEach((c) => (counts[c] = 0));
  Object.values(votes).forEach((t) => {
    if (t in counts) counts[t]++;
  });
  const max = Math.max(...Object.values(counts));
  const top = candidates.filter((c) => counts[c] === max);
  return { counts, top };
}

/** Strip control characters and characters useful for injection; collapse spaces; cap length. */
export function sanitizeText(value, max) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩<>&"'`\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

const norm = (s) =>
  String(s)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]/g, '')
    .replace(/^the/, '');

function lev(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

/** Forgiving match: ignores case, spaces, punctuation, a leading "the", a plural s, and one typo in long words. */
export function isGuessCorrect(guess, answer) {
  const g = norm(guess);
  const a = norm(answer);
  if (!g || !a) return false;
  if (g === a || g + 's' === a || a + 's' === g) return true;
  return a.length >= 6 && lev(g, a) <= 1;
}

/** A random 4-character room code. */
export function newRoomCode() {
  let c = '';
  for (let i = 0; i < 4; i++) c += ROOM_ALPHABET[randInt(ROOM_ALPHABET.length)];
  return c;
}
