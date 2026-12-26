// Screens shared by offline and online mode.
import { h, avatar, toast, icons, onLeave, COLORS } from './ui.js';
import { GUESS_MAX, WORD_MAX, MAX_CUSTOM, sanitizeText } from './core.js';
import { CATEGORIES, CUSTOM_ID } from './words.js';
import { LANG_KEY, loadLang, inLang, idsFor, catsFor, mergeCats, nf, SETUP_KEY, parseSetup } from './modes.js';
import { freshCount } from './core.js';
import { sfx } from './sound.js';
import { confetti } from './confetti.js';

export const btn = (label, { onclick, kind = '', disabled = false } = {}) =>
  h('button', { class: ('btn ' + kind).trim(), type: 'button', onclick, disabled }, label);

export const title = (text, sub) => [
  h('h1', { tabindex: '-1' }, text),
  sub ? h('p', { class: 'lead' }, sub) : null,
];

export const notice = (text, kind = '') => h('p', { class: ('notice ' + kind).trim(), role: 'status' }, text);

export const ROLE = {
  impostor: { label: 'You are the Impostor', tip: 'Blend in. If caught, guess the word to win.' },
  group: { label: 'You are in the Group', tip: 'Give one clue. Never say the word.' },
};
/** Mr. White mode: the impostor has no hint at all, so the tip is different. */
export const roleTip = (role, word) =>
  role === 'impostor' && !word ? 'No hint. Listen to the clues and blend in.' : ROLE[role].tip;
export const cardWord = (word) => word || 'No hint';
export const cardLabel = (role) => (role === 'impostor' ? 'Your hint is' : 'Your word is');

/** Fill (or clear, with role = null) the role badge on a card. The role is only in the page while it is showing. */
export function setRoleBadge(el, role) {
  if (!role) return (el.textContent = '');
  el.replaceChildren(h('span', { class: 'ri', html: role === 'impostor' ? icons.mask : icons.shield }), ROLE[role].label);
}

/** Shrink a long word so it is never broken in the middle. Call once the card is on the page. */
export function fitWord(el) {
  el.style.fontSize = '';
  let size = parseFloat(getComputedStyle(el).fontSize);
  const over = () => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
  for (let i = 0; i < 24 && over() && size > 18; i++) el.style.fontSize = `${(size = Math.max(18, size * 0.9))}px`;
}

/** The categories picked last time on this phone. Anything missing or broken means all of them. */
const CATS_KEY = 'impostor-cats';
export function savedCats() {
  const all = CATEGORIES.map((c) => c.id);
  try {
    const saved = JSON.parse(localStorage.getItem(CATS_KEY)).filter((id) => all.includes(id));
    if (saved.length) return new Set(saved);
  } catch {
    /* nothing saved, or storage is blocked */
  }
  return new Set(all);
}
export function saveCats(cats) {
  try {
    const saved = JSON.parse(localStorage.getItem(CATS_KEY));
    localStorage.setItem(CATS_KEY, JSON.stringify(mergeCats(Array.isArray(saved) ? saved : [], cats)));
  } catch {
    /* storage blocked */
  }
}

/** Row for a player: avatar, name, optional tag. */
export function playerRow(player, { state = '', tag = '', you = false } = {}) {
  const li = h(
    'li',
    { class: ('row colored ' + state).trim() },
    avatar(player),
    h('span', { class: 'grow' }, player.name, you ? ' (you)' : ''),
    tag ? h('span', { class: 'tag' }, tag) : null
  );
  li.style.setProperty('--c', COLORS[(player.color ?? 0) % COLORS.length]);
  return li;
}

/**
 * Speaking turns.
 * players: [{name,color}]  order: indexes into players  youIdx: null = shared phone
 */
export function speakingScreen({ players, order, turn, rounds, youIdx = null, onDone, extra }) {
  const n = order.length;
  const total = n * rounds;
  const pos = turn % n;
  const round = Math.floor(turn / n) + 1;
  const cur = players[order[pos]];
  const mine = youIdx === null || youIdx === order[pos];
  const segs = Array.from({ length: total }, (_, i) =>
    h('i', { class: i < turn ? 'on' : i === turn ? 'now' : '' })
  );
  return [
    h('p', { class: 'eyebrow' }, `Round ${round} of ${rounds}`),
    ...title(mine && youIdx !== null ? 'Your turn to speak' : `${cur.name} is speaking`),
    h(
      'div',
      { class: 'segbar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(turn), 'aria-label': 'Turns played' },
      segs
    ),
    h(
      'ol',
      { class: 'list' },
      order.map((pi, i) =>
        playerRow(players[pi], {
          state: i === pos ? 'active' : i < pos ? 'spoken' : '',
          tag: i === pos ? 'Speaking' : i < pos ? 'Done' : String(i + 1),
          you: youIdx === pi,
        })
      )
    ),
    h('p', { class: 'hint' }, 'Describe your word in one sentence. Never say the word itself.'),
    mine
      ? btn(youIdx === null ? `Done, ${cur.name} has spoken` : 'Done', { kind: 'primary', onclick: onDone })
      : notice(`Waiting for ${cur.name} to finish.`),
    extra || null,
  ];
}

/** Pick one player, then lock in. options: [{id,name,color}] */
export function voteScreen({ heading, sub, options, selected = null, onSelect, onVote }) {
  let sel = selected;
  const lock = btn('Lock in vote', { kind: 'primary', disabled: sel === null });
  const rows = options.map((o) =>
    h(
      'button',
      { class: 'row pick', type: 'button', 'aria-pressed': String(sel === o.id) },
      avatar(o),
      h('span', { class: 'grow' }, o.name)
    )
  );
  rows.forEach((row, i) =>
    row.addEventListener('click', () => {
      sel = options[i].id;
      onSelect?.(sel);
      rows.forEach((r, j) => r.setAttribute('aria-pressed', String(j === i)));
      lock.disabled = false;
    })
  );
  lock.addEventListener('click', () => {
    if (sel === null) return;
    lock.disabled = true;
    sfx.lock();
    onVote(sel);
  });
  return [...title(heading, sub), h('div', { class: 'list' }, rows), lock];
}

export function guessScreen({ heading, sub, draft = '', onDraft, onSubmit }) {
  const input = h('input', {
    class: 'input', type: 'text', maxlength: String(GUESS_MAX), autocomplete: 'off', autocapitalize: 'off',
    spellcheck: 'false', placeholder: 'Type your guess', 'aria-label': 'Your guess', value: draft,
  });
  input.addEventListener('input', () => onDraft?.(input.value));
  const go = btn('Submit guess', { kind: 'primary' });
  const submit = () => {
    if (!input.value.trim()) return input.focus();
    go.disabled = true;
    onSubmit(input.value);
  };
  go.addEventListener('click', submit);
  input.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
  return [...title(heading, sub), input, go];
}

const reasonText = ({ reason, outName, impostorName, guess }) =>
  ({
    tie: 'The vote tied twice, so nobody was caught.',
    novotes: 'Time ran out with no votes, so nobody was caught.',
    wrong: `The group voted out ${outName}, who was not the impostor.`,
    'guess-right': `${impostorName} was caught, but guessed "${guess}" and got it right.`,
    'guess-wrong': `${impostorName} was caught and guessed "${guess}". Wrong.`,
    skipped: `${impostorName} was caught but never made a guess.`,
  })[reason] || '';

/** rows: [{player,count}] */
export function resultScreen({ winner, reason, outName, impostorName, impostorColor = 0, guess, groupWord, impostorWord, category, rows, action }) {
  const imp = winner === 'impostor';
  if (!document.querySelector('.stamp')) {
    setTimeout(() => {
      sfx.stamp(winner);
      if (winner === 'group') setTimeout(confetti, 150);
      else {
        const shell = document.querySelector('.shell');
        shell.classList.add('shake');
        setTimeout(() => shell.classList.remove('shake'), 500);
      }
    }, 50);
  }
  const most = Math.max(1, ...rows.map((r) => r.count));
  return [
    h('div', { class: 'stampwrap' }, h('div', { class: 'stamp ' + (imp ? 'bad' : 'good') }, imp ? 'Impostor wins' : 'Group wins')),
    h('p', { class: 'lead center' }, reasonText({ reason, outName, impostorName, guess })),
    h(
      'div',
      { class: 'reveal' },
      avatar({ name: impostorName, color: impostorColor }, true),
      h('div', null, h('div', { class: 'reveal-name' }, impostorName), h('div', { class: 'reveal-sub' }, 'was the impostor'))
    ),
    h(
      'div',
      { class: 'wordcards' },
      h('div', { class: 'wcard good' }, h('span', { class: 'wlabel' }, 'Secret word'), h('span', { class: 'wword' }, groupWord)),
      impostorWord ? h('div', { class: 'wcard bad' }, h('span', { class: 'wlabel' }, 'Impostor hint'), h('span', { class: 'wword' }, impostorWord)) : null
    ),
    category ? h('p', { class: 'hint center' }, `Category: ${category}`) : null,
    rows.length ? h('h2', null, 'Final votes') : null,
    h(
      'ul',
      { class: 'list' },
      rows.map((r, i) => {
        const li = playerRow(r.player, { state: 'vote', tag: `${r.count} ${r.count === 1 ? 'vote' : 'votes'}` });
        li.style.setProperty('--w', `${(r.count / most) * 100}%`);
        li.style.setProperty('--d', `${0.35 + i * 0.06}s`);
        return li;
      })
    ),
    action,
  ];
}


/** A single-choice row of chips. options: [[value, label]] */
export function choiceChips(options, current, onPick) {
  const chips = options.map(([value, label]) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(value === current) }, label));
  chips.forEach((chip, i) =>
    chip.addEventListener('click', () => {
      onPick(options[i][0]);
      chips.forEach((c, j) => c.setAttribute('aria-pressed', String(j === i)));
    })
  );
  return h('div', { class: 'chips one' }, chips); // "one": only one can be picked, so no tick boxes
}

/** A collapsible menu row: title on the left, current choice on the right. */
export function menu(id, o, label, summary, ...content) {
  const value = h('span', { class: 'menu-value' }, summary);
  const el = h('details', { class: 'menu' }, h('summary', null, h('span', { class: 'menu-title' }, label), value), h('div', { class: 'menu-body' }, ...content));
  el.open = !!o.open[id];
  el.addEventListener('toggle', () => (o.open[id] = el.open));
  el.setValue = (t) => (value.textContent = t);
  return el;
}

/**
 * Everything the host chooses before dealing, in three collapsible menus so the Start button stays close:
 * Categories, Game options (what the impostor gets, and the category hint) and Your own words.
 * Mutates the shared options object `o`:
 * { cats:Set, noWord:boolean, hideCategory:boolean, custom:[[word,hint]], open:{} }
 */
export function wordOptions(o, { used } = {}) {
  o.open ||= {};
  o.draft ||= ['', '']; // half-typed word and hint survive a redraw
  const fit = (cats) => (o.cats.clear(), cats.forEach((id) => o.cats.add(id)));
  if (!o.lang) {
    try {
      o.lang = loadLang(localStorage.getItem(LANG_KEY));
    } catch {
      o.lang = 'standard'; // storage blocked
    }
    o.standard = [...catsFor(o.cats, 'standard')].filter((id) => id !== CUSTOM_ID); // kept while Nepali is on
    fit(o.lang === 'nepali' ? [...idsFor('nepali'), ...(o.cats.has(CUSTOM_ID) ? [CUSTOM_ID] : [])] : catsFor(o.cats, 'standard'));
  }
  // Own words and game options are remembered on this phone.
  let saved = null;
  try {
    saved = parseSetup(localStorage.getItem(SETUP_KEY));
  } catch {
    /* storage blocked */
  }
  if (saved) {
    Object.assign(o, { noWord: saved.noWord, hideCategory: saved.hideCategory, custom: saved.custom });
    if (saved.onlyCustom) fit([CUSTOM_ID]);
    else saved.useCustom ? o.cats.add(CUSTOM_ID) : o.cats.delete(CUSTOM_ID);
  }
  const persist = () => {
    try {
      const useCustom = o.cats.has(CUSTOM_ID);
      localStorage.setItem(SETUP_KEY, JSON.stringify({ noWord: o.noWord, hideCategory: o.hideCategory, custom: o.custom, useCustom, onlyCustom: useCustom && o.cats.size === 1 }));
    } catch {
      /* storage blocked: kept until the page is closed */
    }
  };
  const root = h('div', { class: 'stack' });
  const draw = () => {
    const catChips = CATEGORIES.filter((c) => inLang(c, o.lang)).map((c) => ({ id: c.id, name: c.name }));
    if (o.custom.length) catChips.unshift({ id: CUSTOM_ID, name: `Your words (${o.custom.length})` });
    const catSummary = () => (o.cats.size === catChips.length ? `All ${catChips.length}` : `${o.cats.size} of ${catChips.length}`);
    // Words this phone has not played yet. Only offline keeps a history, so only offline shows it.
    const fresh = used ? h('p', { class: 'hint' }) : null;
    const showFresh = () => {
      if (!fresh) return;
      const r = freshCount([...o.cats], o.custom, used());
      fresh.textContent = !r.total ? '' : `${nf(r.total)} words${r.fresh < r.total ? `, ${nf(r.fresh)} not played yet` : ''}`;
    };
    const optSummary = () => [o.noWord && 'No hint', o.hideCategory && 'No category'].filter(Boolean).join(', ') || 'Standard';
    const chips = catChips.map((c) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(o.cats.has(c.id)) }, c.name));
    const sync = () => {
      chips.forEach((b, i) => b.setAttribute('aria-pressed', String(o.cats.has(catChips[i].id))));
      catMenu.setValue(catSummary());
      showFresh();
      persist();
    };
    chips.forEach((b, i) =>
      b.addEventListener('click', () => {
        o.cats.has(catChips[i].id) ? o.cats.delete(catChips[i].id) : o.cats.add(catChips[i].id);
        sync();
      })
    );
    const setAll = (on) => () => {
      catChips.forEach((c) => (on ? o.cats.add(c.id) : o.cats.delete(c.id)));
      sync();
    };

    const a = h('input', { class: 'input', type: 'text', maxlength: String(WORD_MAX), placeholder: 'Secret word', 'aria-label': 'Your secret word', autocomplete: 'off' });
    const b = h('input', { class: 'input', type: 'text', maxlength: String(WORD_MAX), placeholder: 'Hint for the impostor', 'aria-label': 'Hint for the impostor', autocomplete: 'off' });
    [a, b].forEach((el, i) => {
      el.value = o.draft[i];
      el.addEventListener('input', () => (o.draft[i] = el.value));
    });
    const add = btn('Add this word', {
      onclick: () => {
        const x = sanitizeText(a.value, WORD_MAX);
        const y = sanitizeText(b.value, WORD_MAX);
        if (!x || !y || x.toLowerCase() === y.toLowerCase()) return toast('Type a word and a different hint.');
        if (o.custom.length >= MAX_CUSTOM) return toast(`You can add up to ${MAX_CUSTOM} words.`);
        o.custom.push([x, y]);
        o.draft = ['', ''];
        o.cats.add(CUSTOM_ID);
        persist();
        draw();
      },
    });
    const mine = o.custom.map((pair, i) =>
      h('li', { class: 'row' }, h('span', { class: 'grow' }, `${pair[0]} / ${pair[1]}`), h('button', { class: 'btn small icon', type: 'button', 'aria-label': `Remove ${pair[0]} and ${pair[1]}`, onclick: () => {
        o.custom.splice(i, 1);
        if (!o.custom.length) o.cats.delete(CUSTOM_ID);
        persist();
        draw();
      } }, 'X'))
    );

    const catMenu = menu('cats', o, 'Categories', catSummary(),
      h('div', { class: 'cat-actions' }, h('button', { class: 'linkbtn', type: 'button', onclick: setAll(true) }, 'Select all'), h('button', { class: 'linkbtn', type: 'button', onclick: setAll(false) }, 'Clear')),
      h('div', { class: 'chips' }, chips));
    const optMenu = menu('opts', o, 'Game options', optSummary(),
      h('h3', null, 'The impostor gets'),
      choiceChips([[false, 'A hint'], [true, 'Nothing (Mr. White)']], o.noWord, (v) => ((o.noWord = v), persist(), optMenu.setValue(optSummary()))),
      h('h3', null, 'Category on the card'),
      choiceChips([[false, 'Shown'], [true, 'Hidden']], o.hideCategory, (v) => ((o.hideCategory = v), persist(), optMenu.setValue(optSummary()))));
    const wordMenu = menu('words', o, 'Your own words', o.custom.length ? `${o.custom.length} word${o.custom.length === 1 ? '' : 's'}` : 'None yet',
      h('p', { class: 'hint' }, 'Add a secret word and a hint, like Samosa and Triangle. They are mixed into the game.'),
      a, b, add,
      mine.length ? h('ul', { class: 'list' }, mine) : null);
    // Standard mode and Nepali mode are separate: each has its own categories.
    const switchMode = (lang) => {
      if (o.lang === 'standard') o.standard = [...o.cats].filter((id) => id !== CUSTOM_ID);
      o.lang = lang;
      // Nepali always plays all of its categories. Standard gets back what was picked before.
      fit([...(lang === 'nepali' ? idsFor(lang) : o.standard), ...(o.custom.length ? [CUSTOM_ID] : [])]);
      try {
        localStorage.setItem(LANG_KEY, lang);
      } catch {
        /* storage blocked: the choice lasts until the page is closed */
      }
      draw();
    };
    const mode = h('div', { class: 'stack' },
      choiceChips([['standard', 'Standard'], ['nepali', 'Nepali']], o.lang, (v) => v !== o.lang && switchMode(v)),
      fresh);
    showFresh();
    root.replaceChildren(...(o.lang === 'nepali' ? [mode, optMenu, wordMenu] : [mode, catMenu, optMenu, wordMenu]));
  };
  draw();
  return root;
}

/**
 * Drag a player row by its handle (mouse, touch or arrow keys). The dragged row stays put in the page and its
 * neighbours are moved around it, so the finger's pointer events are never lost. Each row needs `row.player`.
 * onOrder(players, focusIndex) gets the new order; focusIndex is set after a keyboard move.
 */
export function sortable(list, row, grip, onOrder) {
  const players = () => [...list.children].map((el) => el.player);
  grip.addEventListener('keydown', (e) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const order = players();
    const from = order.indexOf(row.player);
    const to = from + step;
    if (to < 0 || to >= order.length) return;
    order.splice(to, 0, ...order.splice(from, 1));
    onOrder(order, to);
  });
  grip.addEventListener('pointerdown', (down) => {
    if (down.button) return;
    down.preventDefault();
    row.classList.add('dragging');
    const move = (e) => {
      if (e.pointerId !== down.pointerId) return;
      const middle = (el) => el.getBoundingClientRect().top + el.offsetHeight / 2;
      while (row.previousElementSibling && e.clientY < middle(row.previousElementSibling)) row.after(row.previousElementSibling);
      while (row.nextElementSibling && e.clientY > middle(row.nextElementSibling)) row.before(row.nextElementSibling);
      // Scroll a long list when the finger reaches the top or bottom of the screen.
      const by = e.clientY < 110 ? -12 : e.clientY > window.innerHeight - 110 ? 12 : 0;
      if (by) (window.scrollBy(0, by), list.closest('.screen')?.scrollBy(0, by)); // whichever of the two scrolls
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    const up = (e) => {
      if (e.pointerId !== down.pointerId) return;
      stop();
      const y = window.scrollY;
      onOrder(players()); // redraw so the numbers and labels match the new order
      window.scrollTo(0, y);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    onLeave(stop);
  });
}
