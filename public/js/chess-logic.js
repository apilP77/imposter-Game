// Chess rules: pure logic (no DOM) so it can be unit tested in Node.
// The board is 64 squares, 0 = a8 and 63 = h1. White pieces are upper case, black lower case, '' is empty.

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';

export const colorOf = (p) => (!p ? '' : p === p.toUpperCase() ? 'w' : 'b');
const other = (c) => (c === 'w' ? 'b' : 'w');

export function fromFen(fen = START) {
  const [rows, turn, castle, ep] = fen.split(' ');
  const b = [];
  for (const ch of rows.replaceAll('/', '')) {
    if (/\d/.test(ch)) b.push(...Array(Number(ch)).fill(''));
    else b.push(ch);
  }
  const state = { b, turn, castle: castle === '-' ? '' : castle, ep: !ep || ep === '-' ? -1 : (8 - Number(ep[1])) * 8 + ep.charCodeAt(0) - 97, half: 0, seen: [] };
  state.seen = [key(state)];
  return state;
}

const key = (s) => `${s.b.map((p) => p || '.').join('')} ${s.turn} ${s.castle} ${s.ep}`;

const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const LINE = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const ALL = [...DIAG, ...LINE];
const at = (r, c) => (r < 0 || r > 7 || c < 0 || c > 7 ? -1 : r * 8 + c);

/** Is this square attacked by a piece of colour `by`? */
export function attacked(b, sq, by) {
  const r = sq >> 3;
  const c = sq & 7;
  const is = (i, types) => i >= 0 && colorOf(b[i]) === by && types.includes(b[i].toLowerCase());
  const pawnRow = r + (by === 'w' ? 1 : -1);
  if (is(at(pawnRow, c - 1), 'p') || is(at(pawnRow, c + 1), 'p')) return true;
  if (KNIGHT.some(([dr, dc]) => is(at(r + dr, c + dc), 'n'))) return true;
  if (ALL.some(([dr, dc]) => is(at(r + dr, c + dc), 'k'))) return true;
  const slides = (dirs, types) =>
    dirs.some(([dr, dc]) => {
      for (let n = 1; ; n++) {
        const i = at(r + dr * n, c + dc * n);
        if (i < 0) return false;
        if (b[i]) return is(i, types);
      }
    });
  return slides(DIAG, 'bq') || slides(LINE, 'rq');
}

export const inCheck = (s, color = s.turn) => attacked(s.b, s.b.indexOf(color === 'w' ? 'K' : 'k'), other(color));

/** Moves that follow how pieces move, before asking whether the king is left in check. */
function pseudoMoves(s, from) {
  const { b, turn } = s;
  const p = b[from];
  if (colorOf(p) !== turn) return [];
  const type = p.toLowerCase();
  const r = from >> 3;
  const c = from & 7;
  const out = [];
  const add = (to, extra) => out.push({ from, to, ...extra });

  if (type === 'p') {
    const dir = turn === 'w' ? -1 : 1;
    const last = turn === 'w' ? 0 : 7;
    const push = (to, extra) => ((to >> 3) === last ? ['q', 'r', 'b', 'n'].forEach((promo) => add(to, { ...extra, promo })) : add(to, extra));
    const one = at(r + dir, c);
    if (one >= 0 && !b[one]) {
      push(one);
      const two = at(r + 2 * dir, c);
      if (r === (turn === 'w' ? 6 : 1) && !b[two]) add(two, { double: true });
    }
    for (const dc of [-1, 1]) {
      const to = at(r + dir, c + dc);
      if (to < 0) continue;
      if (b[to] && colorOf(b[to]) !== turn) push(to);
      else if (to === s.ep) add(to, { enPassant: true });
    }
    return out;
  }

  const step = (dirs, slide) => {
    for (const [dr, dc] of dirs) {
      for (let n = 1; ; n++) {
        const to = at(r + dr * n, c + dc * n);
        if (to < 0 || colorOf(b[to]) === turn) break;
        add(to);
        if (b[to] || !slide) break;
      }
    }
  };
  if (type === 'n') step(KNIGHT, false);
  else if (type === 'b') step(DIAG, true);
  else if (type === 'r') step(LINE, true);
  else if (type === 'q') step(ALL, true);
  else {
    step(ALL, false);
    // Castling: the king may not be in check, pass through check, or jump over a piece.
    const home = turn === 'w' ? 60 : 4;
    const enemy = other(turn);
    if (from === home && !attacked(b, home, enemy)) {
      const [K, Q] = turn === 'w' ? ['K', 'Q'] : ['k', 'q'];
      const rook = turn === 'w' ? 'R' : 'r';
      if (s.castle.includes(K) && b[home + 3] === rook && !b[home + 1] && !b[home + 2] && !attacked(b, home + 1, enemy)) add(home + 2, { castle: 'k' });
      if (s.castle.includes(Q) && b[home - 4] === rook && !b[home - 1] && !b[home - 2] && !b[home - 3] && !attacked(b, home - 1, enemy)) add(home - 2, { castle: 'q' });
    }
  }
  return out;
}

// A piece leaving (or being taken on) one of these squares ends that castling right.
const RIGHTS = { 60: 'KQ', 63: 'K', 56: 'Q', 4: 'kq', 7: 'k', 0: 'q' };

/** The position after a move. The old state is not changed, so undo just keeps it. */
export function play(s, m) {
  const b = s.b.slice();
  const p = b[m.from];
  const takes = b[m.to] || m.enPassant;
  b[m.to] = m.promo ? (s.turn === 'w' ? m.promo.toUpperCase() : m.promo) : p;
  b[m.from] = '';
  if (m.enPassant) b[m.to + (s.turn === 'w' ? 8 : -8)] = '';
  if (m.castle) {
    const [rookFrom, rookTo] = m.castle === 'k' ? [m.from + 3, m.from + 1] : [m.from - 4, m.from - 1];
    b[rookTo] = b[rookFrom];
    b[rookFrom] = '';
  }
  const gone = (RIGHTS[m.from] || '') + (RIGHTS[m.to] || '');
  const next = {
    b,
    turn: other(s.turn),
    castle: [...s.castle].filter((x) => !gone.includes(x)).join(''),
    ep: m.double ? (m.from + m.to) / 2 : -1,
    half: takes || p.toLowerCase() === 'p' ? 0 : s.half + 1,
  };
  next.seen = [...s.seen, key(next)];
  return next;
}

/** Legal moves from one square, or from every square. */
export function legalMoves(s, from) {
  const squares = from === undefined ? [...s.b.keys()] : [from];
  return squares.flatMap((sq) => pseudoMoves(s, sq)).filter((m) => !inCheck(play(s, m), s.turn));
}

/** Only kings, or kings and one knight or bishop: nobody can give checkmate. */
function tooFewPieces(b) {
  const rest = b.filter((p) => p && p.toLowerCase() !== 'k').map((p) => p.toLowerCase());
  return rest.length === 0 || (rest.length === 1 && 'nb'.includes(rest[0]));
}

/** null while the game goes on, otherwise { winner: 'w' | 'b' | null, reason }. */
export function result(s) {
  if (!legalMoves(s).length) return inCheck(s) ? { winner: other(s.turn), reason: 'Checkmate' } : { winner: null, reason: 'Stalemate' };
  if (tooFewPieces(s.b)) return { winner: null, reason: 'Not enough pieces to checkmate' };
  if (s.half >= 100) return { winner: null, reason: '50 moves without a capture or pawn move' };
  const now = s.seen[s.seen.length - 1];
  if (s.seen.filter((k) => k === now).length >= 3) return { winner: null, reason: 'Same position three times' };
  return null;
}
