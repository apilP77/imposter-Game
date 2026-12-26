// Chess for two people sitting face to face, with the phone between them.
import { h, setMain, onLeave } from './ui.js';
import { btn, title, choiceChips } from './screens.js';
import { sfx } from './sound.js';
import { confetti } from './confetti.js';
import { fromFen, play, legalMoves, result, inCheck, colorOf } from './chess-logic.js';

const SETUP_KEY = 'chess-setup-4';
const BOARDS = [['green', 'Green'], ['wood', 'Wood'], ['blue', 'Blue']];
const S = { minutes: 0, board: 'green', turned: true };
const CLOCKS = [0, 1, 3, 5, 10, 15];
const score = { w: 0, b: 0, d: 0 }; // wins across rematches on this phone
let game = null;

export const chess = {
  get inProgress() {
    return !!game && !game.over && game.history.length > 0;
  },
};

// The piece drawings in pieces/ are our own.
const pieceImg = (p) => `<img class="pc" src="pieces/${p.toLowerCase()}${colorOf(p) === 'w' ? 'l' : 'd'}.svg" alt="" draggable="false">`;
const NAMES = { p: 'pawn', r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king' };
const squareName = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
const nameOf = (color) => (color === 'w' ? 'White' : 'Black');

export function startChess() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETUP_KEY));
    if (BOARDS.some(([id]) => id === saved?.board)) S.board = saved.board;
    if (CLOCKS.includes(saved?.minutes)) S.minutes = saved.minutes;
    if (typeof saved?.turned === 'boolean') S.turned = saved.turned;
  } catch {
    /* nothing saved, or storage is blocked */
  }
  game = null;
  setup();
}

function setup() {
  // A small sample of each board, so you can see what you are picking.
  const preview = h('div', { 'aria-hidden': 'true' });
  const show = () => (preview.className = `board-preview board-${S.board}`);
  preview.append(...Array.from({ length: 16 }, (_, i) => h('span', { class: `sq ${((i >> 3) + (i & 7)) % 2 ? 'dark' : 'light'}` })));
  show();
  const clockChips = choiceChips(CLOCKS.map((m) => [m, m ? `${m} min` : 'No clock']), S.minutes, (v) => (S.minutes = v));
  clockChips.classList.add('clock-chips');
  onLeave(() => document.body.classList.remove('in-chess'));
  setMain(
    h('div', { class: 'chess-setup' },
      ...title('Chess'),
      h('h3', null, 'Board colour'),
      choiceChips(BOARDS, S.board, (v) => ((S.board = v), show())),
      preview,
      h('h3', null, 'Clock for each player'),
      clockChips,
      h('h3', null, 'Pieces face'),
      choiceChips([[true, 'Player to move'], [false, 'Always upright']], S.turned, (v) => (S.turned = v)),
      btn('Start the game', { kind: 'primary', onclick: begin }))
  );
  document.body.classList.add('in-chess'); // no footer and no scrolling, so Start is always on screen
}

function begin() {
  try {
    localStorage.setItem(SETUP_KEY, JSON.stringify(S));
  } catch {
    /* storage blocked */
  }
  game = { state: fromFen(), history: [], selected: -1, last: null, promote: null, over: null, taken: { w: [], b: [] }, moves: [], fresh: '', time: { w: S.minutes * 60000, b: S.minutes * 60000 }, tick: 0 };
  table();
}

function table() {
  const g = game;
  const cells = Array.from({ length: 64 }, () => h('button', { class: 'sq', type: 'button' }));
  const boardEl = h('div', { class: 'board' }, cells);
  const clocks = { w: h('span', { class: 'chess-clock' }), b: h('span', { class: 'chess-clock' }) };
  // A tray on each side of the board holds what that player has taken.
  const trays = Object.fromEntries(['w', 'b'].map((color) => {
    const pieces = h('div', { class: 'tray-pieces' });
    return [color, { pieces, el: h('div', { class: 'tray' }, pieces, clocks[color]) }];
  }));
  const status = h('p', { class: 'chess-status', role: 'status' });
  const extra = h('div', { class: 'stack' });
  // New game sits next to Home while the board is up, so the board gets the room.
  const newBtn = h('button', { class: 'btn small chess-new', type: 'button', onclick: () => (g.over || !g.history.length || window.confirm('Start a new game?')) && begin() }, 'New game');

  function draw() {
    const s = g.state;
    boardEl.classList.toggle('turn-black', S.turned && !g.over && s.turn === 'b'); // every piece turns to whoever is moving
    const moves = g.selected < 0 ? [] : legalMoves(s, g.selected);
    const check = inCheck(s) ? s.b.indexOf(s.turn === 'w' ? 'K' : 'k') : -1;
    cells.forEach((cell, i) => {
      const p = s.b[i];
      const target = moves.some((m) => m.to === i);
      cell.className = ['sq', i % 8 === 0 && 'rank', i >= 56 && 'file', ((i >> 3) + (i & 7)) % 2 ? 'dark' : 'light', i === g.selected && 'picked', target && (p ? 'capture' : 'dot'), g.last && (g.last.from === i || g.last.to === i) && 'last', i === check && 'check'].filter(Boolean).join(' ');
      // Only redraw a square whose piece changed, so nothing flickers.
      if (cell.dataset.piece !== p) {
        cell.dataset.piece = p;
        cell.innerHTML = p ? `<span class="man">${pieceImg(p)}</span>` : ''; // static markup only
      }
      cell.dataset.rank = String(8 - (i >> 3));
      cell.dataset.file = 'abcdefgh'[i & 7];
      cell.setAttribute('aria-label', `${squareName(i)}${p ? ` ${colorOf(p) === 'w' ? 'white' : 'black'} ${NAMES[p.toLowerCase()]}` : ''}${target ? ', can move here' : ''}`);
    });
    for (const color of ['w', 'b']) {
      clocks[color].classList.toggle('active', !g.over && s.turn === color);
      trays[color].el.classList.toggle('active', !g.over && s.turn === color); // marks whose turn it is
      const list = g.taken[color];
      trays[color].pieces.innerHTML = list.map((p, n) => `<span class="taken${g.fresh === color && n === list.length - 1 ? ' new' : ''}">${pieceImg(p)}</span>`).join('');
      trays[color].pieces.setAttribute('aria-label', `${nameOf(color)} has taken ${list.map((p) => NAMES[p.toLowerCase()]).join(', ') || 'nothing'}`);
    }
    g.fresh = ''; // the drop animation plays once
    for (const color of ['w', 'b']) clocks[color].hidden = !S.minutes;
    // The lit tray shows whose turn it is. The line is read aloud, and shown only when the game is over.
    status.textContent = g.over ? (g.over.winner ? `${g.over.reason}! ${nameOf(g.over.winner)} wins.` : `Draw. ${g.over.reason}.`) : `${nameOf(s.turn)} to move${check >= 0 ? '. Check!' : ''}`;
    if (g.over) status.textContent += ` White ${score.w} – ${score.b} Black${score.d ? ` (${score.d} drawn)` : ''}`;
    status.classList.toggle('over', !!g.over);
    status.classList.toggle('sr-only', !g.over);
    showClocks();
    extra.replaceChildren(
      ...(g.promote
        ? [h('p', { class: 'center hint' }, 'Turn your pawn into:'), h('div', { class: 'promo' }, ['q', 'r', 'b', 'n'].map((t) => h('button', { class: 'btn', type: 'button', 'aria-label': NAMES[t], html: pieceImg(s.turn === 'w' ? t.toUpperCase() : t), onclick: () => move(g.promote.find((m) => m.promo === t)) })))]
        : g.over
          ? [btn('Play again', { kind: 'primary', onclick: begin }), btn('Change settings', { onclick: () => ((game = null), setup()) })]
          : [])
    );
  }

  function showClocks() {
    for (const color of ['w', 'b']) {
      const left = Math.ceil(g.time[color] / 1000);
      clocks[color].textContent = S.minutes ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
      clocks[color].classList.toggle('low', !!S.minutes && left <= 20);
    }
  }

  function finish(over) {
    g.over = over;
    score[over.winner || 'd']++;
    sfx.stamp(over.winner ? 'group' : 'impostor');
    if (over.winner) confetti();
  }

  function move(m, dragged = false) {
    g.history.push({ state: g.state, last: g.last, taken: { w: [...g.taken.w], b: [...g.taken.b] } });
    const mover = g.state.b[m.from];
    const kind = mover.toLowerCase();
    const victim = m.enPassant ? (g.state.turn === 'w' ? 'p' : 'P') : g.state.b[m.to];
    if (victim) {
      g.taken[g.state.turn].push(victim);
      g.fresh = g.state.turn;
    }
    const took = !!victim;
    g.state = play(g.state, m);
    const over0 = result(g.state);
    g.moves.push(
      (m.castle ? (m.castle === 'k' ? 'O-O' : 'O-O-O') : (kind === 'p' ? (took ? 'abcdefgh'[m.from & 7] + 'x' : '') : kind.toUpperCase() + (took ? 'x' : '')) + squareName(m.to) + (m.promo ? '=' + m.promo.toUpperCase() : '')) +
        (over0?.winner ? '#' : inCheck(g.state) ? '+' : '')
    );
    g.last = m;
    g.selected = -1;
    g.promote = null;
    g.tick = Date.now();
    if (took) sfx.capture();
    else sfx.wood();
    if (inCheck(g.state)) sfx.lock();
    const over = result(g.state);
    if (over) finish(over);
    draw();
    if (!dragged) slide(m.from, m.to); // a dragged piece is already there
    if (m.castle) slide(...(m.castle === 'k' ? [m.from + 3, m.from + 1] : [m.from - 4, m.from - 1]));
  }

  /** The piece that just moved glides from its old square, quickly enough never to be waited for. */
  function slide(from, to) {
    const man = cells[to].firstElementChild;
    if (!man || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const a = cells[from].getBoundingClientRect();
    const b = cells[to].getBoundingClientRect();
    man.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)`, zIndex: 3 }, { transform: 'none', zIndex: 3 }], { duration: 110, easing: 'ease-out' });
  }

  // Tap a piece and then a square, or drag it there. Both act the moment the finger touches.
  let drag = null;
  const movesTo = (i) => (g.selected < 0 ? [] : legalMoves(g.state, g.selected).filter((m) => m.to === i));
  function choose(moves, dragged) {
    if (moves.length === 1) return move(moves[0], dragged);
    g.promote = moves; // a pawn reached the end: ask which piece
    draw();
  }
  function press(i) {
    if (g.over) return false;
    const moves = movesTo(i);
    if (moves.length) return choose(moves), false;
    g.promote = null;
    const own = colorOf(g.state.b[i]) === g.state.turn;
    const again = own && i === g.selected;
    g.selected = own ? i : -1;
    draw();
    return own && { again };
  }
  function drop(e, cancelled) {
    if (!drag || e.pointerId !== drag.id) return;
    const { from, man, moved, again } = drag;
    drag = null;
    man.style.transform = '';
    man.classList.remove('dragging');
    if (g.over || g.selected !== from) return;
    const to = cancelled ? -1 : cells.indexOf(document.elementFromPoint(e.clientX, e.clientY)?.closest('.sq'));
    const moves = moved ? movesTo(to) : [];
    if (moves.length) return choose(moves, true);
    if (again && !moved) {
      g.selected = -1; // tapping the picked piece again puts it back
      draw();
    }
  }

  cells.forEach((cell, i) => {
    cell.addEventListener('pointerdown', (e) => {
      if (e.button || drag) return;
      const held = press(i);
      if (!held) return;
      const r = cell.getBoundingClientRect();
      drag = { id: e.pointerId, from: i, man: cell.firstElementChild, x: e.clientX, y: e.clientY, cx: r.left + r.width / 2, cy: r.top + r.height / 2, moved: false, again: held.again };
      cell.setPointerCapture(e.pointerId);
    });
    cell.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.moved ||= Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8;
      if (!drag.moved) return;
      drag.man.classList.add('dragging');
      drag.man.style.transform = `translate(${e.clientX - drag.cx}px, ${e.clientY - drag.cy}px) scale(1.4)`;
    });
    cell.addEventListener('pointerup', (e) => drop(e));
    cell.addEventListener('pointercancel', (e) => drop(e, true));
    cell.addEventListener('click', (e) => e.detail === 0 && press(i)); // keyboard and screen readers
  });

  // Registered before setMain, so both are cleaned up as soon as this screen is left.
  let timer = 0;
  onLeave(() => (newBtn.remove(), clearInterval(timer), document.body.classList.remove('in-chess')));

  trays.b.el.classList.add('turned'); // Black sits across the table
  setMain(
    h('h1', { class: 'sr-only' }, 'Chess'),
    h('div', { class: 'chess-stage' }, trays.b.el, h('div', { class: `board-frame board-${S.board}` }, boardEl), trays.w.el, status, extra)
  );
  document.body.classList.add('in-chess'); // the board and trays get the whole screen
  document.getElementById('homeBtn').before(newBtn);
  draw();

  // The clocks start after the first move.
  if (S.minutes) {
    g.tick = Date.now();
    timer = setInterval(() => {
      const now = Date.now();
      const past = now - g.tick;
      g.tick = now;
      if (g.over || !g.history.length) return;
      const color = g.state.turn;
      g.time[color] = Math.max(0, g.time[color] - past);
      showClocks();
      if (!g.time[color]) {
        g.selected = -1;
        g.promote = null;
        finish({ winner: color === 'w' ? 'b' : 'w', reason: 'Out of time' });
                draw();
      }
    }, 200);
  }
}

export const chessIcon = '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M31 74c0-13 7-19 15-26-6 2-10 7-17 7-6 1-11-5-9-10 5-6 11-13 15-20 2-4 5-6 9-7l1-10 9 9c17 2 26 19 25 38-1 9-4 13-5 19z"/><path d="M19 92v-6c0-4 3-6 6-6h50c3 0 6 2 6 6v6z"/></svg>';
