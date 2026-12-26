// Asks an AI model for new words and questions, keeps only the clean new ones, and appends them.
// Needs OPENROUTER_API_KEY or GEMINI_API_KEY. Run daily by .github/workflows/daily-content.yml.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WORDS_FILE = 'public/js/words-extra.js';
const QUESTIONS_FILE = 'public/truth-dare.json';
const PER_REQUEST = 50;

export const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
const WORD = /^[A-Za-z0-9][A-Za-z0-9 -]{0,23}$/; // 24 letters is the game's limit
const HINT = /^[A-Za-z0-9][A-Za-z0-9-]{0,23}$/; // one word

/** True if the hint contains the secret word (or part of it), or the other way round. */
export function givesAway(word, hint) {
  const h = norm(hint);
  return [norm(word), ...String(word).split(/[ -]+/).map(norm)]
    .filter((w) => w.length >= 3)
    .some((w) => h.includes(w) || (h.length >= 3 && w.includes(h)));
}

/** { pair } if this is a clean new entry (and remembers it in `known`), otherwise { skip: reason }. */
export function checkPair(item, known) {
  const word = typeof item?.word === 'string' ? item.word.trim().replace(/\s+/g, ' ') : '';
  const hint = typeof item?.hint === 'string' ? item.hint.trim() : '';
  if (!WORD.test(word) || !HINT.test(hint)) return { skip: 'invalid' };
  if (known.has(norm(word))) return { skip: 'duplicate' };
  if (norm(word) === norm(hint) || givesAway(word, hint)) return { skip: 'hint' };
  known.add(norm(word));
  return { pair: [word, hint] };
}

export function checkQuestion(item, known) {
  const text = typeof item?.text === 'string' ? item.text.trim().replace(/\s+/g, ' ') : '';
  if (text.length < 10 || text.length > 160 || /[<>{}\\]|https?:/i.test(text)) return { skip: 'invalid' };
  if (!text.includes('?')) return { skip: 'invalid' };
  if (known.has(norm(text))) return { skip: 'duplicate' };
  known.add(norm(text));
  const id = 't' + createHash('sha1').update(norm(text)).digest('hex').slice(0, 10);
  return { question: { id, text } };
}

function readExtra(root) {
  const source = readFileSync(root + WORDS_FILE, 'utf8');
  const start = /^export default /m.exec(source).index + 'export default '.length; // not the mention in the comment
  return { header: source.slice(0, start), extra: JSON.parse(source.slice(start).trim().replace(/;$/, '')) };
}
function writeExtra(root, header, extra) {
  const body = Object.entries(extra)
    .map(([id, pairs]) => `  ${JSON.stringify(id)}: [\n${pairs.map((p) => `    ${JSON.stringify(p)}`).join(',\n')}\n  ]`)
    .join(',\n');
  writeFileSync(root + WORDS_FILE, `${header}{\n${body}\n};\n`);
}

const num = (value, fallback) => (/^\d+$/.test(value ?? '') ? Number(value) : fallback);

/** Which service to call. Both speak the same chat format. */
export function provider(env) {
  if (env.OPENROUTER_API_KEY) return { url: 'https://openrouter.ai/api/v1/chat/completions', key: env.OPENROUTER_API_KEY, model: env.MODEL || 'google/gemini-3.8-flash' };
  if (env.GEMINI_API_KEY) return { url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', key: env.GEMINI_API_KEY, model: env.MODEL || 'gemini-3.8-flash' };
  throw new Error('Set OPENROUTER_API_KEY or GEMINI_API_KEY.');
}

async function askModel({ url, key, model }, prompt, fetcher) {
  const res = await fetcher(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], response_format: { type: 'json_object' } }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw Object.assign(new Error(`The model service answered ${res.status}`), { fatal: [400, 401, 403, 404].includes(res.status) });
  const text = (await res.json()).choices?.[0]?.message?.content ?? '';
  const items = JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, '')).items;
  if (!Array.isArray(items)) throw new Error('The reply had no "items" list');
  return items;
}

const sample = (list, n) => [...list].sort(() => Math.random() - 0.5).slice(0, n);

const wordPrompt = (n, category, nepali) => `This is for a party word game like "Impostor". Everyone gets a secret word except the impostor, who gets only a hint.
Give ${n} NEW entries for the category "${category.name}".
${nepali ? 'Use funny, relatable things from everyday Nepali life. Write both the word and the hint in Nepali using English letters.' : 'Use words most people know.'}
Rules: the word is 1 to 3 words, letters, digits, spaces and hyphens only. The hint is exactly ONE word, related to the secret word but not obvious, and never contains the word or part of it. Keep it friendly for a group of friends.
Do not use any of these: ${sample(category.pairs.map((p) => p[0]), 300).join(', ')}
Reply with only JSON: {"items":[{"word":"...","hint":"..."}]}`;

const questionPrompt = (n, have) => `Write ${n} NEW Truth questions for close friends playing together. Each ends with a question mark.
Make them personal and honest: fears, regrets, insecurities, secrets, friendships, family, hopes, feelings they rarely say out loud. Not silly, not about food or phones, and not generic icebreakers.
Warm, not cruel. Nothing about sex, drugs, self-harm, violence, law-breaking, bodies, religion, caste or ethnicity. Under 140 characters each.
Do not repeat ideas like these: ${sample(have.map((q) => q.text), 60).join(' | ')}
Reply with only JSON: {"items":[{"text":"..."}]}`;

export async function generate({ env = process.env, root = ROOT, fetcher = fetch, log = console.log } = {}) {
  const api = provider(env);
  const { CATEGORIES } = await import(pathToFileURL(root + 'public/js/words.js'));
  const { PACKS } = await import(pathToFileURL(root + 'public/js/daily.js'));
  const { header, extra } = readExtra(root);
  const deck = JSON.parse(readFileSync(root + QUESTIONS_FILE, 'utf8'));
  const categories = CATEGORIES.filter((c) => c.id !== 'daily').map((c) => ({ id: c.id, name: c.name, nepali: !!c.nepali, pairs: [...c.pairs] }));
  const knownWords = new Set([...categories, ...PACKS].flatMap((c) => c.pairs.map((p) => norm(p[0]))));
  const knownQuestions = new Set(deck.truth.map((q) => norm(q.text)));

  const report = [];
  let requests = 0;
  let failures = 0;

  /** Ask until `batch` clean entries are added (or the cap is reached, or the model keeps failing). */
  async function fill(label, batch, cap, have, makePrompt, accept) {
    const want = Math.max(0, Math.min(batch, cap - have));
    const tally = { label, want, added: 0, duplicate: 0, hint: 0, invalid: 0 };
    report.push(tally);
    let inARow = 0;
    for (let i = 0; tally.added < want && i < Math.ceil(want / PER_REQUEST) * 2 + 1 && inARow < 3; i++) {
      const [prompt, context] = makePrompt(Math.min(PER_REQUEST, want - tally.added));
      try {
        requests++;
        const items = await askModel(api, prompt, fetcher);
        inARow = 0;
        for (const item of items) {
          if (tally.added >= want) break;
          const skip = accept(item, context);
          if (skip) tally[skip]++;
          else tally.added++;
        }
      } catch (e) {
        if (e.fatal) throw e;
        failures++;
        inARow++;
        log(`${label}: ${e.message}`);
      }
    }
  }

  const words = (label, nepali, batch, cap) => {
    const mine = categories.filter((c) => c.nepali === nepali);
    return fill(
      label, batch, cap, mine.reduce((n, c) => n + c.pairs.length, 0),
      (n) => {
        const category = mine.reduce((a, b) => (b.pairs.length < a.pairs.length ? b : a)); // smallest first
        return [wordPrompt(n, category, nepali), category];
      },
      (item, category) => {
        const r = checkPair(item, knownWords);
        if (r.skip) return r.skip;
        category.pairs.push(r.pair);
        (extra[category.id] ??= []).push(r.pair);
      }
    );
  };
  const questions = (label, batch, cap) =>
    fill(
      label, batch, cap, deck.truth.length,
      (n) => [questionPrompt(n, deck.truth)],
      (item) => {
        const r = checkQuestion(item, knownQuestions);
        if (r.skip) return r.skip;
        deck.truth.push(r.question);
      }
    );

  await words('Impostor words', false, num(env.BATCH_WORDS, 100), num(env.CAP_WORDS, 10_000));
  await words('Nepali words', true, num(env.BATCH_NEPALI, 50), num(env.CAP_NEPALI, 5_000));
  await questions('Truth questions', num(env.BATCH_TRUTH, 100), num(env.CAP_QUESTIONS, 5_000));

  const added = report.reduce((n, r) => n + r.added, 0);
  if (!added && failures && failures === requests) throw new Error('Every request to the model failed.');
  if (added) {
    writeExtra(root, header, extra);
    writeFileSync(root + QUESTIONS_FILE, JSON.stringify(deck, null, 2) + '\n');
    // Installed copies refresh when the cache name changes.
    const sw = root + 'public/sw.js';
    writeFileSync(sw, readFileSync(sw, 'utf8').replace(/impostor-v(\d+)/, (_, v) => `impostor-v${Number(v) + 1}`));
  }
  const summary = [
    '| Content | Added | Duplicates skipped | Hint gave it away | Invalid |',
    '| --- | --- | --- | --- | --- |',
    ...report.map((r) => `| ${r.label} | ${r.added} of ${r.want} | ${r.duplicate} | ${r.hint} | ${r.invalid} |`),
    '',
    `Model: \`${api.model}\`. Failed requests: ${failures} of ${requests}.`,
    'Please read the new entries before merging. Merging does not deploy: run `npm run deploy` afterwards.',
  ].join('\n');
  return { added, report, summary };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (!process.env.OPENROUTER_API_KEY && !process.env.GEMINI_API_KEY) {
    console.log('No API key set, so nothing was generated. See "Daily content" in README.md.');
  } else {
    const { summary } = await generate();
    console.log(summary);
    if (process.env.SUMMARY_FILE) writeFileSync(process.env.SUMMARY_FILE, summary + '\n');
  }
}
