// Charades: pure logic (no DOM) so it can be unit tested in Node.
import { randInt } from './core.js';

/**
 * Draw a word that has not been used yet. When every word has been used, start over.
 * `used` is the history, oldest first. Returns { word, used } with the new history.
 */
export function drawWord(words, used = []) {
  if (!words.length) throw new Error('Pick at least one category.');
  const seen = new Set(used);
  let fresh = words.filter((w) => !seen.has(w));
  let history = used;
  if (!fresh.length) {
    const last = used[used.length - 1];
    history = used.filter((w) => !words.includes(w));
    fresh = words.filter((w) => words.length === 1 || w !== last);
  }
  const word = fresh[randInt(fresh.length)];
  return { word, used: [...history, word] };
}

/**
 * How far the screen is facing up (1) or down (-1); 0 means the phone is upright, as on a forehead.
 * beta and gamma are the deviceorientation angles in degrees. Works however the phone is turned (portrait or sideways).
 */
export const screenTilt = (beta, gamma) => Math.cos((beta * Math.PI) / 180) * Math.cos((gamma * Math.PI) / 180);

/**
 * Turns tilt readings into moves: 'got' for a tilt down, 'skip' for a tilt up. Each move needs the phone to
 * come back upright first, so one tilt never counts twice.
 */
export function tiltReader(trigger = 0.6, rest = 0.35) {
  let armed = false;
  return (tilt) => {
    if (Math.abs(tilt) < rest) armed = true;
    else if (armed && Math.abs(tilt) > trigger) {
      armed = false;
      return tilt < 0 ? 'got' : 'skip';
    }
    return null;
  };
}

/** Highest score first; players with the same score share a place. players: [{ score }] */
export function ranking(players) {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return sorted.map((player) => ({ player, place: 1 + sorted.findIndex((p) => p.score === player.score) }));
}
