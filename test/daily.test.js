import test from 'node:test';
import assert from 'node:assert/strict';
import { PACKS, dailyPack } from '../public/js/daily.js';
import { CATEGORIES } from '../public/js/words.js';
import { parseSetup, idsFor, catsFor, loadLang, wordCount, modeWords, mergeCats, nf } from '../public/js/modes.js';
import { freshCount, setupRound } from '../public/js/core.js';
import { THEMES, loadTheme, nextTheme, themeLabel } from '../public/js/theme.js';

const DAY = 86_400_000;

test('today\'s pack: every pack is big enough and uses words found nowhere else', () => {
  const normal = new Set(CATEGORIES.filter((c) => c.id !== 'daily').flatMap((c) => c.pairs.map((p) => p[0].toLowerCase())));
  const seen = new Set();
  for (const pack of PACKS) {
    assert.ok(pack.pairs.length >= 25, `${pack.name} has ${pack.pairs.length}`);
    for (const [word, hint] of pack.pairs) {
      assert.ok(word && hint && word.toLowerCase() !== hint.toLowerCase(), `${pack.name}: ${word}`);
      const key = word.toLowerCase();
      assert.ok(!normal.has(key), `${word} is also in a normal category`);
      assert.ok(!seen.has(key), `${word} is in two packs`);
      seen.add(key);
    }
  }
});

test('today\'s pack: same all day, a new one the next day, and every pack gets its turn', () => {
  const start = 20_000 * DAY; // any midnight (UTC)
  assert.equal(dailyPack(start), dailyPack(start + DAY - 1));
  assert.notEqual(dailyPack(start), dailyPack(start + DAY));
  assert.equal(new Set(PACKS.map((_, i) => dailyPack(start + i * DAY))).size, PACKS.length);
  assert.equal(dailyPack(start), dailyPack(start + PACKS.length * DAY));
});

test('today\'s pack is a category the game can deal from', () => {
  const c = CATEGORIES.find((k) => k.id === 'daily');
  assert.ok(c.name.startsWith('Today: '));
  assert.equal(c.pairs, dailyPack().pairs);
});

test('theme: only light, dark or auto are accepted, and the button cycles through them', () => {
  for (const bad of [null, undefined, '', 'blue', '{}']) assert.equal(loadTheme(bad), 'auto');
  for (const t of THEMES) assert.equal(loadTheme(t), t);
  assert.deepEqual([nextTheme('auto'), nextTheme('light'), nextTheme('dark')], ['light', 'dark', 'auto']);
  assert.equal(themeLabel('dark'), 'Theme: Dark');
});

test('Nepali categories: big enough, flagged, and no word shared with other categories', () => {
  const nepali = CATEGORIES.filter((c) => c.nepali);
  assert.deepEqual(nepali.map((c) => c.id), ['nepali_words', 'nepali_things', 'nepali_festivals', 'nepali_life', 'nepali_nature']);
  for (const c of nepali) assert.ok(c.pairs.length >= 45, `${c.id} has ${c.pairs.length}`);
  const others = new Set([...CATEGORIES.filter((c) => !c.nepali && c.id !== 'daily').flatMap((c) => c.pairs), ...PACKS.flatMap((p) => p.pairs)].map((p) => p[0].toLowerCase()));
  for (const c of nepali) for (const [w] of c.pairs) assert.ok(!others.has(w.toLowerCase()), `${w} is already used elsewhere`);
});

test('Standard mode and Nepali mode: own categories, word counts, and can always start', () => {
  const en = idsFor('standard'), ne = idsFor('nepali');
  assert.ok(en.length >= 19 && ne.length === 5);
  assert.ok(!en.some((id) => ne.includes(id)));
  assert.deepEqual([...catsFor(new Set(['food', 'nepali_life']), 'standard')], ['food']);
  assert.deepEqual([...catsFor(new Set(['food', 'nepali_life']), 'nepali')], ['nepali_life']);
  assert.deepEqual([...catsFor(new Set(['food']), 'nepali')].sort(), [...ne].sort());
  assert.deepEqual([...catsFor(new Set(), 'standard')].sort(), [...en].sort());
  assert.deepEqual([...catsFor(new Set(['custom']), 'nepali')], ['custom']);
  assert.equal(loadLang('nepali'), 'nepali');
  assert.equal(loadLang('ne'), 'nepali'); // saved by an earlier version
  for (const bad of [null, '', 'hi', undefined, 'en']) assert.equal(loadLang(bad), 'standard');
  assert.ok(modeWords('nepali') >= 225);
  assert.equal(wordCount(new Set(['custom']), [['a', 'b'], ['c', 'd']]), 2);
  assert.equal(nf(1234), '1,234');
});

test('mergeCats: playing one mode keeps the picks of the other', () => {
  assert.deepEqual(mergeCats(['food', 'music'], new Set(['nepali_life'])), ['nepali_life', 'food', 'music']);
  assert.deepEqual(mergeCats(['food', 'nepali_life'], new Set(['music'])), ['music', 'nepali_life']);
  assert.deepEqual(mergeCats(['food'], new Set(['custom'])), ['custom', 'food']);
});

test('freshCount: words not played yet', () => {
  const ids = idsFor('nepali');
  const all = freshCount(ids, [], []);
  assert.equal(all.total, modeWords('nepali'));
  assert.equal(all.fresh, all.total);
  const r = setupRound({ count: 4, categoryIds: ids });
  const after = freshCount(ids, [], r.used);
  assert.equal(after.fresh, all.total - 1);
});

test('parseSetup: own words and options come back, broken or missing data is ignored', () => {
  const x = parseSetup(JSON.stringify({ noWord: true, hideCategory: false, custom: [['Ram', 'Shyam'], ['bad']], useCustom: true, onlyCustom: true }));
  assert.deepEqual(x, { noWord: true, hideCategory: false, custom: [['Ram', 'Shyam']], useCustom: true, onlyCustom: true });
  assert.equal(parseSetup(JSON.stringify({ custom: [], useCustom: true, onlyCustom: true })).useCustom, false);
  for (const bad of [null, '', 'nope{', '5']) assert.equal(parseSetup(bad), null);
});
