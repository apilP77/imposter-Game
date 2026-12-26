// Truth questions: which one comes next. Pure logic (no DOM) so it can be unit tested in Node.
import { randInt } from './core.js';

/**
 * Pick a question nobody has had yet. `used` is the ids already asked, oldest first. When the whole deck
 * has been asked it starts again, never repeating the question that was just asked.
 */
export function drawQuestion(deck, used = []) {
  if (!deck.length) return { question: null, used: [] };
  const ids = new Set(deck.map((q) => q.id));
  let history = used.filter((id) => ids.has(id));
  const seen = new Set(history);
  let fresh = deck.filter((q) => !seen.has(q.id));
  if (!fresh.length) {
    const last = history[history.length - 1];
    fresh = deck.filter((q) => deck.length === 1 || q.id !== last);
    history = [];
  }
  const question = fresh[randInt(fresh.length)];
  return { question, used: [...history, question.id] };
}
