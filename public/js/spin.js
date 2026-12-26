// Spin the Wheel: whoever it lands on can be asked a Truth question from truth-dare.json.
// Runs on one phone: no game server.
import { h, setMain, onLeave, toast, COLORS } from './ui.js';
import { btn, title } from './screens.js';
import { sfx } from './sound.js';
import { NAME_MAX } from './core.js';
import { SPIN_MIN, SPIN_MAX, pickWinner, sliceAtAngle, targetRotation, easeOutQuart, randomFrac, addName, cleanNames, fitName } from './spin-logic.js';
import { randInt } from './core.js';
import { drawQuestion } from './truth-logic.js';

const KEY = 'spin-names';
const S = { names: load(), skipLast: true, lastName: null };

function load() {
  try {
    return cleanNames(JSON.parse(localStorage.getItem(KEY)), NAME_MAX).slice(0, SPIN_MAX);
  } catch {
    return [];
  }
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(S.names));
  } catch {
    /* storage blocked: names just won't be remembered */
  }
}

// Ids of the questions already asked, remembered on this phone so nobody gets a repeat.
const USED_KEY = 'truth-used';
let usedTruths = [];
try {
  const saved = JSON.parse(localStorage.getItem(USED_KEY));
  if (Array.isArray(saved)) usedTruths = saved;
} catch {
  /* nothing saved, or storage is blocked */
}
let deck = null;
async function loadDeck() {
  if (!deck) {
    const res = await fetch('truth-dare.json');
    if (!res.ok) throw new Error('No questions');
    deck = (await res.json()).truth;
  }
  return deck;
}
function nextTruth(questions) {
  const r = drawQuestion(questions, usedTruths);
  usedTruths = r.used;
  try {
    localStorage.setItem(USED_KEY, JSON.stringify(usedTruths));
  } catch {
    /* storage blocked */
  }
  return r.question;
}

export function startSpin() {
  namesScreen();
}

const QUIPS = ['No take-backs.', 'Choose wisely… or bravely.', 'The wheel knows your secrets.', 'Lie in Truth and the wheel will remember.', 'Spin first, regret later.', 'Fate has terrible taste.'];

// Slice colours: COLORS, shifted lighter / darker on alternate slices so neighbours never look alike.
const mix = (hex, to, t) => {
  const a = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  const b = [1, 3, 5].map((k) => parseInt(to.slice(k, k + 2), 16));
  return '#' + a.map((v, k) => Math.round(v + (b[k] - v) * t).toString(16).padStart(2, '0')).join('');
};
// Warm, lively game-show colours (neighbours alternate warm / cool and light / deep).
const SLICE_PALETTE = ['#d8503a', '#2f8f83', '#e8a22e', '#4a72b8', '#c2457a', '#5a9a46', '#e0742c', '#7a5bb5', '#c9372f', '#2a8aa8', '#d9b43a', '#a24a8c'];
function sliceColors(i, n) {
  let c = i % SLICE_PALETTE.length;
  if (i === n - 1 && n > 1 && c === 0) c = 5; // the last slice must not match the first
  const base = SLICE_PALETTE[c];
  return base;
}

function coloured(el, colour) {
  el.style.setProperty('--c', colour);
  return el;
}

/* ---------- Screen 1: names ---------- */
function namesScreen() {
  const list = h('ul', { class: 'list spin-list', 'aria-label': 'Players' });
  const input = h('input', { class: 'input', type: 'text', maxlength: String(NAME_MAX), autocomplete: 'off', placeholder: 'Type a name', 'aria-label': 'Player name' });
  const count = h('p', { class: 'hint center' });
  const empty = h('p', { class: 'spin-empty' }, 'Nobody yet. Type a name above and tap Add.');
  const start = btn('Start spinning', { kind: 'primary', onclick: () => S.names.length >= SPIN_MIN && wheelScreen(), disabled: true });

  const render = () => {
    list.replaceChildren(
      ...S.names.map((name, i) =>
        h(
          'li',
          { class: 'spin-row' },
          coloured(h('span', { class: 'av', 'aria-hidden': 'true' }, [...name][0].toUpperCase()), sliceColors(i, S.names.length)),
          h('span', { class: 'spin-name' }, name),
          h('button', { class: 'btn small icon', type: 'button', 'aria-label': `Remove ${name}`, onclick: () => (S.names.splice(i, 1), save(), render()) }, '×')
        )
      )
    );
    const n = S.names.length;
    count.textContent = n < SPIN_MIN ? `Add at least ${SPIN_MIN} players (${n} so far).` : `${n} of ${SPIN_MAX} players.`;
    start.disabled = n < SPIN_MIN;
    list.hidden = !n;
    empty.hidden = !!n;
  };
  const add = () => {
    const r = addName(S.names, input.value, NAME_MAX);
    if (r.error === 'duplicate') return toast('That name is already on the list.');
    if (r.error === 'full') return toast(`Up to ${SPIN_MAX} players.`);
    if (r.error) return input.focus();
    S.names.push(r.name);
    save();
    input.value = '';
    render();
    input.focus();
  };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), add()));
  render();

  setMain(
    h(
      'div',
      { class: 'spin-stage' },
      ...title("Who's playing?", 'Add everyone, then spin to see whose turn it is to tell the truth.'),
      h('div', { class: 'spin-add' }, input, btn('Add', { onclick: add, kind: 'small' })),
      list,
      empty,
      count,
      start
    )
  );
}

/* ---------- Screen 2: the wheel ---------- */
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  kids.forEach((k) => n.append(k));
  return n;
};
const stops = (...list) => list.map(([o, c, a]) => el('stop', { offset: o, 'stop-color': c, ...(a != null ? { 'stop-opacity': a } : {}) }));
const GOLD = '#e5a832';
const R = 84; // slice radius; the rim sits between 84 and 100

/** Spinning part: slices + names (SVG, viewBox -100..100). Slice 0 starts at 12 o'clock, going clockwise. */
function buildDisc(names) {
  const n = names.length;
  const size = 360 / n;
  const svg = el('svg', { viewBox: '-100 -100 200 200', class: 'spin-svg', 'aria-hidden': 'true', focusable: 'false' });
  const defs = el('defs');
  const slicesG = el('g');
  const labels = el('g', { class: 'spin-labels' });
  const slices = [];
  names.forEach((name, i) => {
    const col = sliceColors(i, n);
    const a0 = ((i * size - 90) * Math.PI) / 180;
    const a1 = (((i + 1) * size - 90) * Math.PI) / 180;
    const d = `M0 0 L${(R * Math.cos(a0)).toFixed(3)} ${(R * Math.sin(a0)).toFixed(3)} A${R} ${R} 0 ${size > 180 ? 1 : 0} 1 ${(R * Math.cos(a1)).toFixed(3)} ${(R * Math.sin(a1)).toFixed(3)}Z`;
    const g = el('g', { class: 'spin-slice' });
    g.append(el('path', { d, fill: col, stroke: '#1f130b', 'stroke-width': 1.8, 'stroke-linejoin': 'round' }));
    // Names always read upright: slices on the left half are flipped 180 degrees.
    const mid = i * size + size / 2;
    const left = mid > 180;
    const shown = fitName(name, 12);
    const chars = [...shown].length;
    const arc = (2 * Math.PI * 55 * size) / 360; // slice width at ~65% radius
    const fs = Math.max(5, Math.min(15, arc * 0.62, 54 / (chars * 0.62)));
    const t = el('text', {
      x: left ? -(R - 7) : R - 7, y: 0, 'font-size': fs.toFixed(2), 'text-anchor': left ? 'start' : 'end', 'dominant-baseline': 'central',
      transform: `rotate(${left ? mid + 90 : mid - 90})`, class: 'spin-label',
    });
    t.textContent = shown;
    labels.append(t);
    g.append(t);
    slicesG.append(g);
    slices.push(g);
  });
  svg.append(defs, slicesG);
  return { svg, slices };
}

/** Fixed part on top of the disc: gloss, wood rim with bulbs, coin hub. */
function buildFrame() {
  const svg = el('svg', { viewBox: '-100 -100 200 200', class: 'spin-frame', 'aria-hidden': 'true', focusable: 'false' });
  // Dark ring with a thin gold edge and a plain gold hub: the colours are the star, nothing else competes.
  const ring = `M-100 0a100 100 0 1 0 200 0a100 100 0 1 0 -200 0ZM-${R} 0a${R} ${R} 0 1 1 ${2 * R} 0a${R} ${R} 0 1 1 -${2 * R} 0Z`;
  svg.append(el('path', { d: ring, 'fill-rule': 'evenodd', fill: '#24160c' }));
  svg.append(el('circle', { r: 99.4, fill: 'none', stroke: '#0f0804', 'stroke-width': 1.2 }));
  svg.append(el('circle', { r: 96, fill: 'none', stroke: 'rgba(255,244,224,0.14)', 'stroke-width': 1 }));
  svg.append(el('circle', { r: R + 0.6, fill: 'none', stroke: GOLD, 'stroke-width': 1.6 }));
  svg.append(el('circle', { r: 13, fill: GOLD, stroke: '#1f130b', 'stroke-width': 2.4 }), el('circle', { r: 4.2, fill: '#1f130b' }));
  return svg;
}

const pointerSvg = `<svg viewBox="0 -3 44 59" aria-hidden="true" focusable="false"><path d="M22 53 L4 18 A19 19 0 1 1 40 18 Z" fill="#e5a832" stroke="#2b1a10" stroke-width="3.4" stroke-linejoin="round"/><circle cx="22" cy="18" r="6" fill="#c4442f" stroke="#2b1a10" stroke-width="2.6"/></svg>`;

function wheelScreen() {
  const names = [...S.names];
  const n = names.length;
  const skipOn = () => S.skipLast && n > 2;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const { svg, slices } = buildDisc(names);
  const disc = h('div', { class: 'spin-disc' }, svg);
  const pointerIn = h('div', { class: 'spin-pointer-in', html: pointerSvg });
  const wheel = h(
    'div',
    { class: 'spin-wheel', role: 'button', tabindex: '0', 'aria-label': 'Spin the wheel' },
    h('div', { class: 'spin-board' }),
    disc,
    buildFrame(),
    h('div', { class: 'spin-pointer' }, pointerIn)
  );

  // Result card: idle ("Who's next?") before and during a spin, spotlight after.
  const resultName = h('div', { class: 'spin-result-name' }, "Who's next?");
  const sub = h('div', { class: 'spin-result-sub' }, 'Tap SPIN or the wheel');
  const result = h('div', { class: 'spin-result idle', role: 'status', 'aria-live': 'polite' }, resultName, sub);
  const showIdle = (name, text) => {
    resultName.textContent = name;
    sub.textContent = text;
  };

  const spinBtn = btn('SPIN', { kind: 'primary', onclick: () => spin() });
  spinBtn.classList.add('spin-go');
  const skipChip = h('button', { class: 'chip', type: 'button', 'aria-pressed': String(skipOn()), onclick: () => ((S.skipLast = !S.skipLast), syncChip()) }, 'Skip last person');
  const syncChip = () => {
    skipChip.setAttribute('aria-pressed', String(skipOn()));
    skipChip.disabled = n <= 2;
    skipChip.title = n <= 2 ? 'Off with only 2 players' : '';
  };
  syncChip();

  let rotation = 0;
  let spinning = false;
  let raf = 0;
  let alive = true;
  let reveal = 0;
  onLeave(() => ((alive = false), cancelAnimationFrame(raf), clearTimeout(reveal)));

  const apply = (deg) => (disc.style.transform = `rotate(${deg}deg)`);
  const wiggle = () => {
    if (reduced() || !pointerIn.animate) return;
    pointerIn.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-17deg)', offset: 0.35 }, { transform: 'rotate(0)' }], { duration: 130, easing: 'ease-out' });
  };

  function spin() {
    if (spinning || !alive || open) return;
    spinning = true;
    clearTimeout(reveal); // tapping the wheel again cancels the card that was coming
    spinBtn.disabled = true;
    spinBtn.textContent = 'Spinning…';
    wheel.setAttribute('aria-disabled', 'true');
    wheel.classList.remove('glow');
    wheel.classList.add('spinning', 'fast');
    svg.classList.remove('has-win');
    slices.forEach((s) => s.classList.remove('win'));
    showIdle('Round and round…', 'Good luck.');

    const last = S.lastName == null ? -1 : names.indexOf(S.lastName);
    const winner = pickWinner(n, last, skipOn()); // decided first, then animated
    const short = reduced();
    const dur = short ? 1000 : 3800 + randInt(500);
    const turns = short ? 2 : 4 + randInt(3);
    const from = rotation % 360;
    const to = targetRotation(from, winner, n, turns, randomFrac());
    const size = 360 / n;
    let lastBoundary = Math.floor(from / size);
    let lastTick = 0;
    const t0 = performance.now();

    const frame = (now) => {
      if (!alive) return;
      const t = (now - t0) / dur;
      const cur = from + (to - from) * easeOutQuart(t);
      apply(cur);
      const b = Math.floor(cur / size);
      if (b !== lastBoundary) {
        lastBoundary = b;
        if (now - lastTick > 45) (sfx.tick(), wiggle(), (lastTick = now)); // don't machine-gun on fast spins
      }
      if (t > 0.5) wheel.classList.remove('fast'); // names fade back in as it slows
      if (t < 1) raf = requestAnimationFrame(frame);
      else done(to, winner);
    };
    raf = requestAnimationFrame(frame);
  }

  function done(to, winner) {
    rotation = to;
    apply(to);
    spinning = false;
    wheel.classList.remove('spinning', 'fast');
    wheel.classList.add('glow');
    const idx = sliceAtAngle(to, n); // what the pointer really shows (equals winner)
    S.lastName = names[idx ?? winner];
    svg.classList.add('has-win');
    slices[idx].parentNode.append(slices[idx]); // draw the winner on top so its outline isn't covered
    slices[idx].classList.add('win');
    showIdle(`${names[idx]}!`, '');
    sfx.ding();
    navigator.vibrate?.(60);
    // A moment to see where it landed, then the winner's card takes over.
    reveal = setTimeout(() => showCard(true), reduced() ? 300 : 900);
  }

  // The back of the wheel: it flips over to show the winner, then the question. The buttons take SPIN's place.
  const cardName = h('h2', { class: 'spin-face-name' });
  const cardText = h('p', { class: 'spin-face-text', role: 'status' });
  const face = h('div', { class: 'spin-face' }, cardName, cardText);
  const wheelbox = h('div', { class: 'spin-wheelbox' }, wheel, face);
  const truthBtn = btn('Truth', { kind: 'primary', onclick: () => ask() });
  const doneBtn = btn('Done', { kind: 'primary', onclick: () => showCard(false) });
  const againBtn = btn('Spin Again', { onclick: () => (showCard(false), spin()) });
  const actions = h('div', { class: 'spin-actions', hidden: true }, truthBtn, againBtn, doneBtn);
  let open = false;
  function showCard(show) {
    open = show;
    wheelbox.classList.toggle('flipped', show);
    actions.hidden = !show;
    spinBtn.hidden = show;
    wheel.inert = show;
    for (const part of [quip, result, tools]) part.style.visibility = show ? 'hidden' : '';
    spinBtn.disabled = false;
    spinBtn.textContent = 'SPIN';
    wheel.removeAttribute('aria-disabled');
    if (show) {
      cardName.textContent = S.lastName;
      // The back takes the winner's slice colour, darkened so white text is easy to read on any of them.
      face.style.setProperty('--c', mix(sliceColors(names.indexOf(S.lastName), n), '#000000', 0.3));
      cardText.textContent = 'Ready to be honest?';
      cardText.className = 'spin-face-text';
      truthBtn.hidden = false;
      againBtn.hidden = false;
      doneBtn.hidden = true;
      truthBtn.focus({ preventScroll: true });
    } else {
      wheel.classList.remove('glow');
      svg.classList.remove('has-win');
      slices.forEach((s) => s.classList.remove('win'));
      showIdle("Who's next?", 'Tap SPIN or the wheel');
    }
  }
  async function ask() {
    if (truthBtn.disabled) return;
    truthBtn.disabled = true;
    try {
      const questions = await loadDeck();
      if (!alive || !open) return;
      const q = nextTruth(questions).text;
      cardText.className = 'spin-face-text';
      cardText.textContent = q;
      void cardText.offsetWidth; // restart the fade for each question
      cardText.classList.add('asked');
      cardText.classList.toggle('long', q.length > 70); // long ones are set smaller to fit the circle
      truthBtn.hidden = true;
      againBtn.hidden = true;
      doneBtn.hidden = false;
      doneBtn.focus();
    } catch {
      toast('Could not load the questions. Check your connection and try again.');
    } finally {
      truthBtn.disabled = false;
    }
  }

  wheel.addEventListener('click', spin);
  wheel.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), spin()));

  const quip = h('p', { class: 'quip' }, QUIPS[randInt(QUIPS.length)]);
  const tools = h('div', { class: 'spin-tools' }, skipChip, btn('Edit names', { onclick: () => !spinning && namesScreen() }));

  setMain(
    h(
      'div',
      { class: 'spin-stage' },
      h('div', { class: 'spin-head' }, h('h1', { tabindex: '-1' }, 'Spin the wheel'), h('span', { class: 'spin-count' }, `${n} players`)),
      quip,
      wheelbox,
      spinBtn,
      actions,
      result,
      tools
    )
  );
}
