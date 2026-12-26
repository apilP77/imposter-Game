import test from 'node:test';
import assert from 'node:assert/strict';
import { fromFen, legalMoves, play, result } from '../public/js/chess-logic.js';

// "perft": count every possible line to a given depth. The expected numbers are the published ones,
// so castling, en passant, promotion and pins all have to be right for these to match.
const perft = (s, depth) => (depth === 0 ? 1 : legalMoves(s).reduce((n, m) => n + perft(play(s, m), depth - 1), 0));
const POSITIONS = [
  ['start', undefined, [20, 400, 8902, 197281]],
  ['castling and pins', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -', [48, 2039, 97862]],
  ['en passant', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -', [14, 191, 2812, 43238]],
  ['promotion', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq -', [6, 264, 9467]],
];
for (const [name, fen, expected] of POSITIONS) {
  test(`chess moves are correct: ${name}`, () => {
    expected.forEach((n, i) => assert.equal(perft(fromFen(fen), i + 1), n, `depth ${i + 1}`));
  });
}

const sq = (name) => (8 - Number(name[1])) * 8 + name.charCodeAt(0) - 97;
const run = (s, list) => list.split(' ').reduce((pos, mv) => play(pos, legalMoves(pos, sq(mv)).find((m) => m.to === sq(mv.slice(2)))), s);

test('chess results: checkmate, stalemate, draws', () => {
  assert.deepEqual(result(run(fromFen(), 'f2f3 e7e5 g2g4 d8h4')), { winner: 'b', reason: 'Checkmate' });
  assert.equal(result(fromFen('7k/5Q2/6K1/8/8/8/8/8 b - -')).reason, 'Stalemate');
  assert.equal(result(fromFen('7k/8/6K1/8/8/8/8/6N1 w - -')).winner, null);
  assert.equal(result(run(fromFen(), 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8')).reason, 'Same position three times');
  assert.equal(result(fromFen()), null);
});
