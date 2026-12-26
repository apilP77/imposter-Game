import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drawQuestion } from '../public/js/truth-logic.js';

const deck = JSON.parse(readFileSync(new URL('../public/truth-dare.json', import.meta.url), 'utf8'));

test('truth deck: at least 30 questions, unique ids and texts', () => {
  const all = deck.truth;
  assert.ok(deck.truth.length >= 30);
  assert.equal(new Set(all.map((q) => q.id)).size, all.length);
  assert.equal(new Set(all.map((q) => q.text.toLowerCase())).size, all.length);
});

test('no question repeats until the whole deck has been asked', () => {
  const size = deck.truth.length;
  let used = [], last = null;
  for (let round = 0; round < 3; round++) {
    const seen = new Set();
    for (let i = 0; i < size; i++) {
      const r = drawQuestion(deck.truth, used);
      used = r.used;
      assert.notEqual(r.question.id, last);
      last = r.question.id;
      seen.add(last);
    }
    assert.equal(seen.size, size);
  }
});

test('new questions come before old ones repeat, and stale ids are dropped', () => {
  const two = [{ id: 'a' }, { id: 'b' }];
  const r = drawQuestion(two, ['gone', 'a']);
  assert.equal(r.question.id, 'b');
  assert.deepEqual(r.used, ['a', 'b']);
  assert.equal(drawQuestion([{ id: 'a' }], ['a']).question.id, 'a');
  assert.equal(drawQuestion([], ['a']).question, null);
});

