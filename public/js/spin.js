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

const QUIPS = ['No take-backs.', 'Choose wisely… or bravely.', 'The wheel knows your secrets.', 'Lie in Truth and the wheel will remember.', 'Spin first, regret later.', 'Fate has terrible taste.'];

// Slice colours: COLORS, shifted lighter / darker on alternate slices so neighbours never look alike.
const mix = (hex, to, t) => {
  const a = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  const b = [1, 3, 5].map((k) => parseInt(to.slice(k, k + 2), 16));
  return '#' + a.map((v, k) => Math.round(v + (b[k] - v) * t).toString(16).padStart(2, '0')).join('');
};
function sliceColors(i, n) {
  let c = i % COLORS.length;
  if (i === n - 1 && n > 1 && c === 0) c = 1; // don't let the last slice match the first
  const base = COLORS[c];
  const mid = n % 2 === 1 && i === n - 1; // odd count: the wrap-around slice sits between tones
  const tone = mid ? base : i % 2 ? mix(base, '#ffffff', 0.24) : mix(base, '#000000', 0.2);
  return { inner: mix(tone, '#000000', 0.28), outer: mix(tone, '#ffffff', 0.1) };
}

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
    defs.append(el('radialGradient', { id: `spg${i}`, gradientUnits: 'userSpaceOnUse', cx: 0, cy: 0, r: R }, ...stops([0.12, col.inner], [1, col.outer])));
    const a0 = ((i * size - 90) * Math.PI) / 180;
    const a1 = (((i + 1) * size - 90) * Math.PI) / 180;
    const d = `M0 0 L${(R * Math.cos(a0)).toFixed(3)} ${(R * Math.sin(a0)).toFixed(3)} A${R} ${R} 0 ${size > 180 ? 1 : 0} 1 ${(R * Math.cos(a1)).toFixed(3)} ${(R * Math.sin(a1)).toFixed(3)}Z`;
    const g = el('g', { class: 'spin-slice' });
    g.append(el('path', { d, fill: `url(#spg${i})`, stroke: GOLD, 'stroke-width': 0.9, 'stroke-linejoin': 'round' }));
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
function buildFrame(n) {
  const svg = el('svg', { viewBox: '-100 -100 200 200', class: 'spin-frame', 'aria-hidden': 'true', focusable: 'false' });
  const defs = el('defs',
    {},
    el('radialGradient', { id: 'spRim', cx: 0, cy: 0, r: 100, gradientUnits: 'userSpaceOnUse' }, ...stops([0.84, '#6b4426'], [0.93, '#4a2d18'], [1, '#2a170b'])),
    el('radialGradient', { id: 'spHub', cx: -0.3, cy: -0.35, r: 0.9 }, ...stops([0, '#fff0b0'], [0.5, GOLD], [1, '#9a6a14'])),
    el('radialGradient', { id: 'spBulb', cx: 0.4, cy: 0.35, r: 0.7 }, ...stops([0, '#fffbe6'], [0.55, '#ffd45a'], [1, '#d99a1e'])),
    el('linearGradient', { id: 'spGloss', x1: 0, y1: 0, x2: 1, y2: 1 }, ...stops([0, '#ffffff', 0.26], [1, '#ffffff', 0])),
    el('clipPath', { id: 'spClip' }, el('circle', { r: R }))
  );
  svg.append(defs);
  svg.append(el('ellipse', { cx: -26, cy: -44, rx: 52, ry: 24, transform: 'rotate(-38 -26 -44)', fill: 'url(#spGloss)', 'clip-path': 'url(#spClip)', class: 'spin-gloss' }));
  const ring = `M-100 0a100 100 0 1 0 200 0a100 100 0 1 0 -200 0ZM-${R} 0a${R} ${R} 0 1 1 ${2 * R} 0a${R} ${R} 0 1 1 -${2 * R} 0Z`;
  svg.append(el('path', { d: ring, 'fill-rule': 'evenodd', fill: 'url(#spRim)', stroke: '#1d1109', 'stroke-width': 1.6 }));
  svg.append(el('circle', { r: R + 0.4, fill: 'none', stroke: GOLD, 'stroke-width': 1.6 }));
  svg.append(el('circle', { r: 97.4, fill: 'none', stroke: 'rgba(255,230,170,0.25)', 'stroke-width': 0.8 }));
  const count = Math.ceil(12 / n) * n; // at least 12, and always one per divider
  const bulbs = el('g', { class: 'spin-bulbs' });
  for (let j = 0; j < count; j++) {
    const a = ((j * 360) / count - 90) * (Math.PI / 180);
    const x = (91.8 * Math.cos(a)).toFixed(2), y = (91.8 * Math.sin(a)).toFixed(2);
    bulbs.append(
      el('g', { class: 'spin-bulb', style: `animation-delay:${(j % 4) * 0.13}s` }, el('circle', { cx: x, cy: y, r: 5.2, class: 'spin-halo', fill: '#ffd45a' }), el('circle', { cx: x, cy: y, r: 2.7, fill: 'url(#spBulb)', stroke: '#6a4a10', 'stroke-width': 0.7 }))
    );
  }
  svg.append(bulbs);
  svg.append(
    el('circle', { r: 17, fill: '#2a170b' }),
    el('circle', { r: 15, fill: 'url(#spHub)', stroke: '#6a4a10', 'stroke-width': 1.2 }),
    el('circle', { r: 11, fill: 'none', stroke: '#9a6a14', 'stroke-width': 1 }),
    Object.assign(el('text', { y: 1, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 15, class: 'spin-q' }), { textContent: '?' })
  );
  return svg;
}

const pointerSvg = `<svg viewBox="0 0 44 58" aria-hidden="true" focusable="false"><defs><linearGradient id="spPtr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0b0"/><stop offset=".5" stop-color="#e5a832"/><stop offset="1" stop-color="#a8761a"/></linearGradient></defs>
<path d="M22 56 L5 21 A18 18 0 1 1 39 21 Z" fill="url(#spPtr)" stroke="#2b1a10" stroke-width="3.4" stroke-linejoin="round"/>
<circle cx="22" cy="19" r="8" fill="#a8321f" stroke="#2b1a10" stroke-width="3"/><circle cx="19.500" cy="16.500" r="2.400" fill="#fff4e0" opacity=".7"/></svg>`;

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
    buildFrame(n),
    h('div', { class: 'spin-pointer' }, pointerIn)
  );

  // Result card: idle ("Who's next?") before and during a spin, spotlight after.
  const kicker = h('div', { class: 'spin-kicker' }, 'The wheel has chosen…');
  const resultName = h('div', { class: 'spin-result-name' }, "Who's next?");
  const sub = h('div', { class: 'spin-result-sub' }, 'Tap SPIN or the wheel');
  const tags = h('div', { class: 'spin-tags', 'aria-label': 'Truth or Dare' }, h('span', { class: 'spin-tag truth' }, 'TRUTH'), h('span', { class: 'spin-tag dare' }, 'DARE'));
  const result = h('div', { class: 'spin-result idle', role: 'status', 'aria-live': 'polite' }, kicker, resultName, sub, tags);
  const showIdle = (name, text) => {
    result.classList.add('idle');
    result.classList.remove('pop');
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
  onLeave(() => ((alive = false), cancelAnimationFrame(raf)));

  const apply = (deg) => (disc.style.transform = `rotate(${deg}deg)`);
  const wiggle = () => {
    if (reduced() || !pointerIn.animate) return;
    pointerIn.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-17deg)', offset: 0.35 }, { transform: 'rotate(0)' }], { duration: 130, easing: 'ease-out' });
  };

  function spin() {
    if (spinning || !alive) return;
    spinning = true;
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
    spinBtn.disabled = false;
    spinBtn.textContent = 'SPIN AGAIN';
    wheel.removeAttribute('aria-disabled');
    wheel.classList.remove('spinning', 'fast');
    wheel.classList.add('glow');
    const idx = sliceAtAngle(to, n); // what the pointer really shows (equals winner)
    S.lastName = names[idx ?? winner];
    svg.classList.add('has-win');
    slices[idx].parentNode.append(slices[idx]); // draw the winner on top so its outline isn't covered
    slices[idx].classList.add('win');
    resultName.textContent = `${names[idx]}!`;
    result.classList.remove('idle', 'pop');
    void result.offsetWidth;
    result.classList.add('pop');
    sfx.ding();
    confetti(['#e5a832', '#fff4e0', '#a8321f', '#ffd45a']);
    navigator.vibrate?.(60);
  }

  wheel.addEventListener('click', spin);
  wheel.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), spin()));

  setMain(
    h('div', { class: 'spin-head' }, h('h1', { tabindex: '-1' }, 'Spin the wheel'), h('span', { class: 'spin-count' }, `${n} players`)),
    h('p', { class: 'quip' }, QUIPS[randInt(QUIPS.length)]),
    wheel,
    spinBtn,
    result,
    h('div', { class: 'spin-tools' }, skipChip, btn('Edit names', { onclick: () => !spinning && namesScreen() }))
  );
}
