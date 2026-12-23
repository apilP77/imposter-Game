// Offline mode: one shared phone, no backend. Roles and words exist only in this module's memory.
import { h, avatar, setMain, onLeave, icons, toast, COLORS } from './ui.js';
import { roleTip, cardWord, cardLabel, setRoleBadge, btn, wordOptions, title, sortable, fitWord, savedCats, saveCats } from './screens.js';
import { sfx } from './sound.js';
import { confetti } from './confetti.js';
import { joke, lookAway } from './jokes.js';
import { setupRound, sanitizeText, MIN_PLAYERS, MAX_PLAYERS, NAME_MAX } from './core.js';

// Remembered between rounds of the same group. Never roles.
const newPlayer = (color) => ({ name: '', color });
const S = {
  players: [0, 1, 2].map(newPlayer), // in seating order
  o: { cats: savedCats(), noWord: false, hideCategory: false, custom: [] },
};

// The names from last time, so the same group does not retype them.
const NAMES_KEY = 'impostor-names';
try {
  const names = JSON.parse(localStorage.getItem(NAMES_KEY));
  if (Array.isArray(names) && names.length >= MIN_PLAYERS)
    S.players = names.slice(0, MAX_PLAYERS).map((n, i) => ({ ...newPlayer(i), name: sanitizeText(n, NAME_MAX) }));
} catch {
  /* nothing saved, or storage is blocked */
}

// Which pairs this phone has already played, so they do not come back after closing the app.
const USED_KEY = 'impostor-used';
let used = loadUsed();
function loadUsed() {
  try {
    const v = JSON.parse(localStorage.getItem(USED_KEY));
    return Array.isArray(v) ? v.filter((k) => typeof k === 'string') : [];
  } catch {
    return [];
  }
}
function saveUsed(list) {
  used = list;
  try {
    localStorage.setItem(USED_KEY, JSON.stringify(list));
  } catch {
    /* storage blocked: the history lasts until the page is closed */
  }
}
let G = null;
export let inProgress = false;

const wordFor = (i) => (i === G.impostor ? G.impostorWord : G.groupWord);

export function startOffline() {
  inProgress = false;
  G = null;
  setupScreen();
}

/* ---------- setup ---------- */
function setupScreen(focusLast = false) {
  const inputs = S.players.map((p, i) => {
    const input = h('input', {
      class: 'input', type: 'text', maxlength: String(NAME_MAX), autocomplete: 'off', value: p.name,
      placeholder: `Player ${i + 1}`, 'aria-label': `Player ${i + 1} name`,
    });
    input.addEventListener('input', () => (p.name = input.value));
    return input;
  });
  const list = h('div', { class: 'stack' });
  S.players.forEach((p, i) => {
    const grip = h('button', { class: 'grip', type: 'button', 'aria-label': `Move player ${i + 1}. Drag, or use the up and down arrow keys`, html: icons.grip });
    const row = h(
      'div',
      { class: 'name-row' },
      grip,
      avatar({ name: p.name || String(i + 1), color: p.color }),
      inputs[i],
      S.players.length > MIN_PLAYERS
        ? h('button', { class: 'btn small icon', type: 'button', 'aria-label': `Remove player ${i + 1}`, onclick: () => (S.players.splice(i, 1), setupScreen()) }, 'X')
        : null
    );
    row.player = p;
    sortable(list, row, grip, (order, focus) => {
      S.players = order;
      setupScreen();
      if (focus !== undefined) document.querySelectorAll('.grip')[focus].focus();
    });
    list.append(row);
  });
  const add = btn('Add player', {
    onclick: () => {
      const taken = new Set(S.players.map((p) => p.color));
      let color = 0;
      while (taken.has(color)) color++;
      S.players.push(newPlayer(color));
      setupScreen(true);
    },
    disabled: S.players.length >= MAX_PLAYERS,
  });
  setMain(
    ...title('Offline game', 'Add names in seating order. Drag the dots to move someone.'),
    list,
    add,
    wordOptions(S.o, { used: () => used }),
    btn('Deal the cards', { kind: 'primary', onclick: begin })
  );
  if (focusLast) inputs[inputs.length - 1].focus();
}

function begin() {
  const names = S.players.map((p) => sanitizeText(p.name, NAME_MAX));
  if (names.some((n) => !n)) return toast('Fill in every name, or remove the empty rows.');
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) return toast('Each player needs a different name.');
  if (!S.o.cats.size) return toast('Pick at least one category.');
  S.players.forEach((p, i) => (p.name = names[i]));
  saveCats(S.o.cats);
  try {
    localStorage.setItem(NAMES_KEY, JSON.stringify(names));
  } catch {
    /* storage blocked */
  }
  const r = setupRound({ count: names.length, categoryIds: [...S.o.cats], noWord: S.o.noWord, custom: S.o.custom, used, rotate: true });
  saveUsed(r.used);
  G = {
    names, impostor: r.impostor, order: r.order, groupWord: r.groupWord, impostorWord: r.impostorWord, category: r.category,
    hideCategory: S.o.hideCategory,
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
  const front = h('div', { class: 'face front' }, G.hideCategory ? null : h('div', { class: 'corner' }, `Category: ${G.category}`), role, h('div', { class: 'small' }, cardLabel(i === G.impostor ? 'impostor' : 'group')), word, tip);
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
    const shownRole = i === G.impostor ? 'impostor' : 'group';
    setRoleBadge(role, shownRole);
    role.className = 'rolebadge ' + (shownRole === 'impostor' ? 'imp' : 'grp');
    tip.textContent = roleTip(shownRole, wordFor(i));
    front.classList.toggle('imp', shownRole === 'impostor');
    flip.classList.add('flipped', 'turn');
    fitWord(word);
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
    flip.classList.remove('flipped', 'turn');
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

/* ---------- done: the group plays, votes and guesses out loud ---------- */
function finished() {
  inProgress = false;
  const round = G;
  const first = round.names[round.order[0]];
  setMain(
    h('div', { class: 'center' }, h('span', { class: 'logo-lg', html: icons.logo })),
    ...title('All cards dealt', 'Put the phone down and play out loud. Give one-word clues, talk it through, then point at who you suspect. A caught impostor gets one guess at the word.'),
    h('div', { class: 'facts-card' }, h('span', { class: 'wlabel' }, 'Starts'), h('span', { class: 'wword' }, first), h('span', { class: 'hint' }, 'then everyone goes around the table in seating order')),
    h('div', { class: 'jokecard' }, h('span', { class: 'wlabel' }, 'While you play'), h('p', null, joke())),
    btn('Reveal the impostor', { kind: 'primary', onclick: () => reveal(round) })
  );
  // Same full-height panel as the cards: the content sits a bit lower and the button rests at the bottom.
  document.body.classList.add('holding');
  document.querySelector('#app .screen')?.classList.add('lowered');
}

/** Full-screen drumroll, then the impostor, the word and the hint, with Deal again and Change settings. */
function reveal(round) {
  sfx.drumroll(1);
  const drum = h('div', { class: 'drumroll' }, ...title('And the impostor is…'), h('span', { class: 'drum-mask', html: icons.mask }));
  setMain(drum);
  document.body.classList.add('holding'); // full-height panel, like the cards and the result
  setTimeout(() => {
    if (!drum.isConnected) return; // the screen was left during the drumroll
    sfx.stamp('group');
    // A tall phone-shaped card, like the cards that were dealt, in the impostor's colour.
    const phone = h('div', { class: 'phone-card' },
      h('span', { class: 'phone-notch', 'aria-hidden': 'true' }),
      h('span', { class: 'phone-ribbon' }, 'Case closed'),
      h('div', { class: 'phone-mid' },
        h('span', { class: 'wlabel' }, 'The impostor was'),
        h('div', { class: 'av-ring' },
          avatar({ name: round.names[round.impostor], color: round.impostor }, true),
          h('span', { class: 'av-badge', 'aria-hidden': 'true', html: icons.mask })),
        h('h1', { class: 'who-name' }, round.names[round.impostor]),
        h('div', { class: 'orn', 'aria-hidden': 'true' }, h('i'), h('b'), h('i'))),
      h('div', { class: 'phone-facts' },
        h('div', { class: 'phone-fact good' }, h('span', { class: 'wlabel' }, 'Secret word'), h('span', { class: 'wword' }, round.groupWord)),
        h('div', { class: 'phone-fact bad' }, h('span', { class: 'wlabel' }, 'Impostor hint'), h('span', { class: 'wword' }, round.impostorWord || 'None'))));
    setMain(
      h('div', { class: 'phone-wrap' }, phone),
      btn('Deal again with the same players', { kind: 'primary', onclick: begin }),
      btn('Change settings', { onclick: () => ((G = null), setupScreen()) })
    );
    document.body.classList.add('holding'); // same full-height panel as the dealt cards
    confetti();
  }, 1200);
}
