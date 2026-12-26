import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { checkPair, checkQuestion, generate, givesAway, norm, provider } from '../scripts/generate-content.mjs';

test('words: duplicates (any case), bad shapes and give-away hints are rejected', () => {
  const known = new Set([norm('Pizza')]);
  assert.equal(checkPair({ word: 'PIZZA', hint: 'Oven' }, known).skip, 'duplicate');
  assert.equal(checkPair({ word: 'Fireworks', hint: 'Fire' }, known).skip, 'hint');
  assert.equal(checkPair({ word: 'Ice cream', hint: 'Creamy' }, known).skip, 'hint');
  assert.equal(checkPair({ word: 'Kite', hint: 'Two words' }, known).skip, 'invalid');
  assert.equal(checkPair({ word: 'a/b', hint: 'c' }, known).skip, 'invalid');
  assert.equal(checkPair(null, known).skip, 'invalid');
  assert.deepEqual(checkPair({ word: ' Kite ', hint: 'Sky' }, known).pair, ['Kite', 'Sky']);
  assert.equal(checkPair({ word: 'kite', hint: 'Wind' }, known).skip, 'duplicate');
  assert.ok(!givesAway('Tea', 'Kettle'));
});

test('questions: duplicates and junk are rejected, ids are stable', () => {
  const known = new Set();
  const first = checkQuestion({ text: 'What did you do today?' }, known).question;
  assert.equal(checkQuestion({ text: 'WHAT did you do today??' }, known).skip, 'duplicate');
  assert.equal(checkQuestion({ text: 'Not a question at all' }, known).skip, 'invalid');
  assert.equal(checkQuestion({ text: '<b>Who is it?</b>' }, known).skip, 'invalid');
  assert.equal(checkQuestion({ text: 'What did you do today?' }, new Set()).question.id, first.id);
});

test('either key works, and no key is an error', () => {
  assert.match(provider({ GEMINI_API_KEY: 'x' }).url, /googleapis/);
  assert.match(provider({ OPENROUTER_API_KEY: 'x', GEMINI_API_KEY: 'y' }).url, /openrouter/);
  assert.throws(() => provider({}));
});

test('generate: appends only clean new entries, on a copy of the game files', async () => {
  const root = mkdtempSync(join(tmpdir(), 'content-')) + sep;
  try {
    cpSync(fileURLToPath(new URL('../public', import.meta.url)), join(root, 'public'), { recursive: true });
    cpSync(fileURLToPath(new URL('../package.json', import.meta.url)), join(root, 'package.json'));
    const fetcher = async (_, req) => {
      const prompt = JSON.parse(req.body).messages[0].content;
      const items = prompt.includes('"word"')
        ? [{ word: 'Zzyzx road', hint: 'Desert' }, { word: 'pizza', hint: 'Oven' }, { word: 'Qwerty board', hint: 'Qwerty' }]
        : [{ text: 'What is your silliest made up fear?' }];
      return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ items }) } }] }) };
    };
    const env = { GEMINI_API_KEY: 'test', BATCH_WORDS: '1', BATCH_NEPALI: '0', BATCH_TRUTH: '1' };
    const { added, report } = await generate({ env, root, fetcher, log: () => {} });
    assert.equal(added, 2);
    assert.equal(report[0].added, 1);
    const source = readFileSync(join(root, 'public/js/words-extra.js'), 'utf8');
    assert.match(source, /\["Zzyzx road","Desert"\]/);
    const written = await import(pathToFileURL(join(root, 'public/js/words-extra.js')) + '?again');
    assert.equal(Object.values(written.default).flat().length >= 1, true);
    const deck = JSON.parse(readFileSync(join(root, 'public/truth-dare.json'), 'utf8'));
    assert.equal(deck.truth.at(-1).text, 'What is your silliest made up fear?');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
