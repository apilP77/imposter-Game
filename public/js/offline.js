// Offline mode: one shared phone, no backend. Roles and words exist only in this module's memory.
import { h, avatar, setMain, onLeave, icons, toast } from './ui.js';
import { roleTip, cardWord, setRoleBadge, btn, wordOptions, title } from './screens.js';
import { sfx } from './sound.js';
import { joke, lookAway } from './jokes.js';
import { CATEGORIES } from './words.js';
import { setupRound, sanitizeText, MIN_PLAYERS, MAX_PLAYERS, NAME_MAX } from './core.js';

// Remembered between rounds of the same group (names and the last pair only, never roles or words).
const S = { names: ['', '', ''], o: { cats: new Set(CATEGORIES.map((c) => c.id)), difficulty: 'all', noWord: false, custom: [] }, lastKey: null };
let G = null;
export let inProgress = false;

const P = (i) => ({ name: G.names[i], color: i });
const wordFor = (i) => (i === G.impostor ? G.impostorWord : G.groupWord);

export function startOffline() {
  inProgress = false;
  G = null;
  setupScreen();
}

/* ---------- setup ---------- */
function setupScreen(focusLast = false) {
  const inputs = S.names.map((val, i) => {
    const input = h('input', {
      class: 'input', type: 'text', maxlength: String(NAME_MAX), autocomplete: 'off', value: val,
      placeholder: `Player ${i + 1}`, 'aria-label': `Player ${i + 1} name`,
    });
    input.addEventListener('input', () => (S.names[i] = input.value));
    return input;
  });
  const rows = inputs.map((input, i) =>
    h(
      'div',
      { class: 'name-row' },
      avatar({ name: S.names[i] || String(i + 1), color: i }),
      input,
      S.names.length > MIN_PLAYERS
        ? h('button', { class: 'btn small icon', type: 'button', 'aria-label': `Remove player ${i + 1}`, onclick: () => (S.names.splice(i, 1), setupScreen()) }, 'X')
        : null
    )
  );
  const add = btn('Add player', {
    onclick: () => (S.names.push(''), setupScreen(true)),
    disabled: S.names.length >= MAX_PLAYERS,
  });
  setMain(
    ...title('Offline game', `Enter ${MIN_PLAYERS} to ${MAX_PLAYERS} names in the order you sit around the table.`),
    h('div', { class: 'stack' }, rows),
    add,
    wordOptions(S.o),
    btn('Deal the cards', { kind: 'primary', onclick: begin })
  );
  if (focusLast) inputs[inputs.length - 1].focus();
}

function begin() {
  const names = S.names.map((n) => sanitizeText(n, NAME_MAX));
  if (names.some((n) => !n)) return toast('Fill in every name, or remove the empty rows.');
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) return toast('Each player needs a different name.');
  if (!S.o.cats.size) return toast('Pick at least one category.');
  S.names = names;
  const r = setupRound({ count: names.length, categoryIds: [...S.o.cats], difficulty: S.o.difficulty, noWord: S.o.noWord, custom: S.o.custom, lastKey: S.lastKey, rotate: true });
  S.lastKey = r.pairKey;
  G = {
    names, impostor: r.impostor, order: r.order, groupWord: r.groupWord, impostorWord: r.impostorWord, category: r.category,
  };
  inProgress = true;
  revealList();
}

/* ---------- card reveal: one player after another, in seating order ---------- */
function revealList() {
  holdScreen(0);
}

function holdScreen(i) {
  let holding = false;
  let revealed = false;
  const word = h('div', { class: 'word' }); // empty until the hold starts
  const role = h('div', { class: 'rolebadge' }); // role and tip are also empty until the hold starts
  const tip = h('div', { class: 'tip' });
  const front = h('div', { class: 'face front' }, h('div', { class: 'corner' }, `Category: ${G.category}`), role, h('div', { class: 'small' }, 'Your word is'), word, tip);
  const flip = h(
    'div',
    { class: 'flip' },
    h('div', { class: 'face back' }, h('span', { class: 'logo-lg', html: icons.logo }), h('div', { class: 'big' }, 'Hold to see'), h('div', { class: 'small' }, 'Let go to hide')),
    front
  );
  const card = h('div', { class: 'holdcard big noselect', role: 'button', tabindex: '0', 'aria-label': 'Hold to reveal your word' }, flip);
  const last = i === G.names.length - 1;
  const pass = btn(last ? 'Done, finish dealing' : 'Next player', {
    kind: 'primary',
    disabled: true,
    onclick: () => {
      end();
      last ? finished() : holdScreen(i + 1);
    },
  });
  pass.classList.add('next-sticky'); // stays on screen so nobody has to scroll to reach it

  const start = () => {
    if (holding || document.visibilityState !== 'visible') return;
    holding = true;
    word.textContent = cardWord(wordFor(i));
    setRoleBadge(role, i === G.impostor ? 'impostor' : 'group');
    role.className = 'rolebadge ' + (i === G.impostor ? 'imp' : 'grp');
    tip.textContent = roleTip(i === G.impostor ? 'impostor' : 'group', wordFor(i));
    front.classList.toggle('imp', i === G.impostor);
    front.classList.toggle('grp', i !== G.impostor);
    flip.classList.add('flipped');
    sfx.flipUp();
    if (!revealed) {
      revealed = true;
    }
    pass.disabled = false;
  };
  function end() {
    if (!holding) return;
    holding = false;
    word.textContent = ''; // the word and role leave the page the instant the finger lifts
    setRoleBadge(role, null);
    tip.textContent = '';
    flip.classList.remove('flipped');
    sfx.flipDown();
  }

  card.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    card.setPointerCapture?.(e.pointerId);
    start();
  });
  ['pointerup', 'pointercancel', 'lostpointercapture', 'pointerleave'].forEach((t) => card.addEventListener(t, end));
  card.addEventListener('contextmenu', (e) => e.preventDefault());
  card.addEventListener('selectstart', (e) => e.preventDefault());
  card.addEventListener('dragstart', (e) => e.preventDefault());
  card.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  card.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      start();
    }
  });
  card.addEventListener('keyup', end);
  card.addEventListener('blur', end);

  // Hide whenever the page loses focus/visibility or the phone rotates: the word is never visible while it is being passed.
  const hideAll = () => end();
  // Phones fire 'resize' whenever the address bar slides in or out. Only a real width change (rotation) should hide the card.
  const w0 = window.innerWidth;
  const onResize = () => window.innerWidth !== w0 && end();
  const vis = () => document.visibilityState !== 'visible' && end();
  window.addEventListener('blur', hideAll);
  window.addEventListener('pagehide', hideAll);
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', hideAll);
  document.addEventListener('visibilitychange', vis);
  onLeave(() => {
    end();
    window.removeEventListener('blur', hideAll);
    window.removeEventListener('pagehide', hideAll);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('orientationchange', hideAll);
    document.removeEventListener('visibilitychange', vis);
  });

  setMain(
    h(
      'div',
      { class: 'holdwrap' },
      card,
      h(
        'div',
        { class: 'holdside' },
        h('p', { class: 'eyebrow' }, `Card ${i + 1} of ${G.names.length}. Only you should look`),
        h('h1', { tabindex: '-1' }, `${G.names[i]}, hold the card`),
        h('p', { class: 'hint' }, 'Press and hold to see your word. Let go to hide it. Tap Next player and pass the phone.'),
        pass,
        h('p', { class: 'quip' }, lookAway())
      )
    )
  );
  document.body.classList.add('holding');
}

/* ---------- done: the group plays out loud, the phone has no more jobs ---------- */
function finished() {
  inProgress = false;
  const first = G.names[G.order[0]];
  setMain(
    h('div', { class: 'center' }, h('span', { class: 'logo-lg', html: icons.logo })),
    ...title('All cards dealt', 'Put the phone down and play out loud. Take turns giving one-word clues, talk it through, then vote.'),
    h('div', { class: 'facts-card' }, h('span', { class: 'wlabel' }, 'Starts'), h('span', { class: 'wword' }, first), h('span', { class: 'hint' }, 'then everyone goes around the table in seating order')),
    h('div', { class: 'jokecard' }, h('span', { class: 'wlabel' }, 'While you play'), h('p', null, joke())),
    btn('Start a new game', { kind: 'primary', onclick: () => ((G = null), setupScreen()) }),
    btn('Deal again with the same players', { onclick: begin })
  );
}
