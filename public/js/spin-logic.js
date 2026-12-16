// Spin the Wheel: pure logic (no DOM, no audio) so it can be unit tested in Node.
import { randInt } from './core.js';

export const SPIN_MIN = 2;
export const SPIN_MAX = 20;

/** Index of the winner. If skipLast is on (and more than 2 players), `lastIdx` can't win again. */
export function pickWinner(n, lastIdx = -1, skipLast = true, rand = randInt) {
  if (!Number.isInteger(n) || n < 1) throw new RangeError('pickWinner: need at least 1 player');
  const skip = skipLast && n > 2 && lastIdx >= 0 && lastIdx < n;
  if (!skip) return rand(n);
  const r = rand(n - 1);
  return r >= lastIdx ? r + 1 : r;
}

/** Slice index under the pointer (top, 12 o'clock) when the wheel has been turned `rot` degrees clockwise. */
export function sliceAtAngle(rot, n) {
  const a = (((-rot % 360) + 360) % 360) / (360 / n);
  return Math.min(n - 1, Math.floor(a));
}

/**
 * Final rotation (degrees, clockwise, always >= current + turns*360) that puts the pointer inside slice `index`,
 * at `frac` (0..1) of the way across that slice.
 */
export function targetRotation(current, index, n, turns, frac = 0.5) {
  const size = 360 / n;
  const inside = (index + frac) * size; // pointer position in wheel coordinates
  const delta = ((((-inside - current) % 360) + 360) % 360);
  return current + turns * 360 + delta;
}

export const easeOutQuart = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 4);

/** Random landing spot inside a slice, kept away from the edges so it never looks like a tie. */
export const randomFrac = (rand = randInt) => 0.12 + (rand(1000) / 1000) * 0.76;

/** Clean a typed name. Returns { name } or { error }. */
export function addName(list, raw, max = 14) {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  if (!name) return { error: 'empty' };
  if (list.length >= SPIN_MAX) return { error: 'full' };
  if (list.some((x) => x.toLowerCase() === name.toLowerCase())) return { error: 'duplicate' };
  return { name };
}

/** Keep only valid saved names (array of unique, non-empty strings, max 20). */
export function cleanNames(v, max = 14) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const x of v) {
    const r = typeof x === 'string' ? addName(out, x, max) : null;
    if (r?.name) out.push(r.name);
  }
  return out;
}

/** Shorten a name with "…" so it fits `maxChars` characters. */
export function fitName(name, maxChars) {
  const chars = [...name];
  return chars.length <= maxChars ? name : chars.slice(0, Math.max(1, maxChars - 1)).join('') + '…';
}
