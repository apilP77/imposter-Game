// Spin the Wheel: a tiny add-on for Truth or Dare. The app only spins; nobody is shown questions.
// Runs fully offline: no server calls.
import { h, setMain, onLeave, toast, COLORS } from './ui.js';
import { btn, title } from './screens.js';
import { sfx } from './sound.js';
import { confetti } from './confetti.js';
import { NAME_MAX } from './core.js';
import { SPIN_MIN, SPIN_MAX, pickWinner, sliceAtAngle, targetRotation, easeOutQuart, randomFrac, addName, cleanNames, fitName } from './spin-logic.js';
import { randInt } from './core.js';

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

export function startSpin() {
  namesScreen();
}

const colorFor = (i, n) => {
  let c = i % COLORS.length;
  if (i === n - 1 && n > 1 && c === 0) c = 1; // don't let the last slice match the first
  return COLORS[c];
};

/* ---------- Screen 1: names ---------- */
function namesScreen() {
  const list = h('ul', { class: 'list spin-list', 'aria-label': 'Players' });
  const input = h('input', { class: 'input', type: 'text', maxlength: String(NAME_MAX), autocomplete: 'off', placeholder: 'Type a name', 'aria-label': 'Player name' });
  const count = h('p', { class: 'hint' });
  const start = btn('Start spinning', { kind: 'primary', onclick: () => S.names.length >= SPIN_MIN && wheelScreen(), disabled: true });

  const render = () => {
    list.replaceChildren(
      ...S.names.map((name, i) =>
        h(
          'li',
          { class: 'spin-row' },
          h('span', { class: 'spin-dot', style: `background:${COLORS[i % COLORS.length]}` }),
          h('span', { class: 'spin-name' }, name),
          h('button', { class: 'btn small icon', type: 'button', 'aria-label': `Remove ${name}`, onclick: () => (S.names.splice(i, 1), save(), render()) }, '×')
        )
      )
    );
    const n = S.names.length;
    count.textContent = n < SPIN_MIN ? `Add at least ${SPIN_MIN} players (${n} so far).` : `${n} of ${SPIN_MAX} players.`;
    start.disabled = n < SPIN_MIN;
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
    ...title("Who's playing?", 'Add everyone, then spin to see who has to pick Truth or Dare.'),
    h('div', { class: 'spin-add' }, input, btn('Add', { onclick: add, kind: 'small' })),
    list,
    count,
    start
  );
}

/* ---------- Screen 2: the wheel ---------- */
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
};

/** Build the wheel as SVG (viewBox -100..100, sharp at any size). Slice 0 starts at 12 o'clock, going clockwise. */
function buildWheel(names) {
  const n = names.length;
  const size = 360 / n;
  const svg = el('svg', { viewBox: '-100 -100 200 200', class: 'spin-svg', 'aria-hidden': 'true', focusable: 'false' });
  const rot = el('g', { class: 'spin-rot' });
  const slices = [];
  const R = 96;
  names.forEach((name, i) => {
    const a0 = ((i * size - 90) * Math.PI) / 180;
    const a1 = (((i + 1) * size - 90) * Math.PI) / 180;
    const g = el('g', { class: 'spin-slice' });
    const d = n === 1 ? '' : `M0 0 L${(R * Math.cos(a0)).toFixed(3)} ${(R * Math.sin(a0)).toFixed(3)} A${R} ${R} 0 ${size > 180 ? 1 : 0} 1 ${(R * Math.cos(a1)).toFixed(3)} ${(R * Math.sin(a1)).toFixed(3)}Z`;
    g.append(el('path', { d, fill: colorFor(i, n), stroke: '#2b1a10', 'stroke-width': 1.2, 'stroke-linejoin': 'round' }));
    // Name runs from near the rim toward the centre, centred in the slice.
    const mid = i * size + size / 2;
    const arc = (2 * Math.PI * 62 * size) / 360; // slice width at ~62% radius
    const fs = Math.max(4.5, Math.min(11, arc * 0.55));
    const maxChars = Math.max(3, Math.floor(60 / (fs * 0.58)));
    const t = el('text', { x: 88, y: 0, 'font-size': fs.toFixed(2), 'text-anchor': 'end', 'dominant-baseline': 'central', transform: `rotate(${mid - 90})`, class: 'spin-label' });
    t.textContent = fitName(name, maxChars);
    g.append(t);
    rot.append(g);
    slices.push(g);
  });
  svg.append(rot, el('circle', { r: 9, fill: '#fffaf0', stroke: '#2b1a10', 'stroke-width': 2 }), el('circle', { r: 96.6, fill: 'none', stroke: '#2b1a10', 'stroke-width': 2.4 }));
  return { svg, rot, slices };
}

function wheelScreen() {
  const names = [...S.names];
  const n = names.length;
  const skipOn = () => S.skipLast && n > 2;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const { svg, rot, slices } = buildWheel(names);
  const pointer = h('div', { class: 'spin-pointer', 'aria-hidden': 'true' });
  const wheel = h('div', { class: 'spin-wheel', role: 'button', tabindex: '0', 'aria-label': 'Spin the wheel' }, svg, pointer);
  const resultName = h('div', { class: 'spin-result-name' });
  const result = h('div', { class: 'spin-result', role: 'status', 'aria-live': 'polite' }, resultName, h('div', { class: 'spin-result-sub' }, 'Truth or Dare?'));
  result.hidden = true;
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
  onLeave(() => ((alive = false), cancelAnimationFrame(raf)));

  const apply = (deg) => (rot.style.transform = `rotate(${deg}deg)`);

  function spin() {
    if (spinning || !alive) return;
    spinning = true;
    spinBtn.disabled = true;
    wheel.setAttribute('aria-disabled', 'true');
    result.hidden = true;
    svg.classList.remove('has-win');
    slices.forEach((s) => s.classList.remove('win'));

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
        if (now - lastTick > 45) (sfx.tick(), (lastTick = now)); // don't machine-gun on fast spins
      }
      if (t < 1) raf = requestAnimationFrame(frame);
      else done(to, winner);
    };
    raf = requestAnimationFrame(frame);
  }

  function done(to, winner) {
    rotation = to;
    apply(to);
    spinning = false;
    spinBtn.disabled = false;
    wheel.removeAttribute('aria-disabled');
    const idx = sliceAtAngle(to, n); // what the pointer really shows (equals winner)
    S.lastName = names[idx ?? winner];
    svg.classList.add('has-win');
    slices[idx].classList.add('win');
    resultName.textContent = `${names[idx]}!`;
    result.hidden = false;
    result.classList.remove('pop');
    void result.offsetWidth;
    result.classList.add('pop');
    sfx.ding();
    confetti();
    navigator.vibrate?.(60);
    spinBtn.textContent = 'SPIN AGAIN';
  }

  wheel.addEventListener('click', spin);
  wheel.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), spin()));

  setMain(
    ...title('Spin the wheel'),
    wheel,
    spinBtn,
    result,
    h('div', { class: 'spin-tools' }, skipChip, btn('Edit names', { kind: 'small', onclick: () => !spinning && namesScreen() }))
  );
}
