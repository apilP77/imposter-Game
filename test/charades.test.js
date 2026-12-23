import test from 'node:test';
import assert from 'node:assert/strict';
import { drawWord, screenTilt, tiltReader, ranking } from '../public/js/charades-logic.js';

test('no word comes back until all have been played, and never twice in a row', () => {
  const words = ['a', 'b', 'c', 'd', 'e'];
  let used = [];
  const seen = [];
  for (let i = 0; i < words.length * 20; i++) {
    const r = drawWord(words, used);
    used = r.used;
    assert.notEqual(r.word, seen.at(-1));
    seen.push(r.word);
    assert.ok(used.length <= words.length);
  }
  for (let i = 0; i < seen.length; i += words.length) assert.equal(new Set(seen.slice(i, i + words.length)).size, words.length);
});

test('tilting down is got it, tilting up is skip, once per tilt', () => {
  const read = tiltReader();
  const at = (beta, gamma) => read(screenTilt(beta, gamma));
  assert.equal(at(180, 0), null); // picked up face down: nothing counts until it has been upright
  assert.equal(at(0, 88), null); // sideways on a forehead
  assert.equal(at(180, 30), 'got'); // screen turned towards the floor
  assert.equal(at(180, 10), null); // still down
  assert.equal(at(0, -88), null); // upright again, the other way round
  assert.equal(at(0, 20), 'skip'); // screen turned towards the ceiling
  assert.equal(at(90, 0), null); // upright in portrait
});

test('the scoreboard puts the highest score first and ties share a place', () => {
  const table = ranking([{ name: 'a', score: 2 }, { name: 'b', score: 5 }, { name: 'c', score: 2 }]);
  assert.deepEqual(table.map((r) => [r.player.name, r.place]), [['b', 1], ['a', 2], ['c', 2]]);
});

import { CHARADE_CATEGORIES } from '../public/js/charade-words.js';

test('charades deck: plenty of words, none twice, none too long to show', () => {
  const all = CHARADE_CATEGORIES.flatMap((c) => c.words);
  assert.ok(all.length >= 350, `only ${all.length} words`);
  assert.equal(new Set(all.map((w) => w.toLowerCase())).size, all.length);
  for (const c of CHARADE_CATEGORIES) assert.ok(c.words.length >= 40, c.id);
  for (const w of all) assert.ok(w.trim() === w && w.length >= 2 && w.length <= 30, w);
});

test('charades: a long game, saved and reloaded between turns, repeats nothing until the deck is used up', () => {
  const words = CHARADE_CATEGORIES.flatMap((c) => c.words);
  let saved = '[]'; // what the phone keeps between turns
  const shown = [];
  for (let turn = 0; turn < 40; turn++) {
    let used = JSON.parse(saved);
    for (let i = 0; i < 9; i++) {
      const r = drawWord(words, used);
      used = r.used;
      shown.push(r.word);
    }
    saved = JSON.stringify(used);
  }
  assert.equal(shown.length, 360);
  assert.equal(new Set(shown).size, 360); // 360 turns' worth of words, not one repeated
});

test('every charades word is two words at most, so it is quick to read', async () => {
  const { CHARADE_CATEGORIES } = await import('../public/js/charade-words.js');
  const long = CHARADE_CATEGORIES.flatMap((c) => c.words).filter((w) => w.split(' ').length > 2);
  assert.deepEqual(long, []);
});
