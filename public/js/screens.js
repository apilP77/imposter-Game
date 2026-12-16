// Screens shared by offline and online mode.
import { h, avatar, toast, icons, COLORS } from './ui.js';
import { GUESS_MAX, WORD_MAX, MAX_CUSTOM, sanitizeText } from './core.js';
import { CATEGORIES, CUSTOM_ID } from './words.js';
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
  impostor: { label: 'You are the Impostor', tip: 'The group has a different word. Listen closely, blend in, and do not get caught.' },
  group: { label: 'You are in the Group', tip: 'Give one-word clues about your word, never the word itself, and watch for the player whose clues feel off.' },
};
/** Mr. White mode: the impostor has no word at all, so the tip is different. */
export const roleTip = (role, word) =>
  role === 'impostor' && !word
    ? 'You have no word. Use the category and the other clues to work it out, and blend in.'
    : ROLE[role].tip;
export const cardWord = (word) => word || 'No word';

/** Fill (or clear, with role = null) the role badge on a card. The role is only in the page while it is showing. */
export function setRoleBadge(el, role) {
  if (!role) return (el.textContent = '');
  el.replaceChildren(h('span', { class: 'ri', html: role === 'impostor' ? icons.mask : icons.shield }), h('span', { class: 'rl' }, ROLE[role].label));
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
      if (winner === 'group') setTimeout(confetti, 500);
      else {
        const shell = document.querySelector('.shell');
        shell.classList.add('shake');
        setTimeout(() => shell.classList.remove('shake'), 500);
      }
    }, 200);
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
      h('div', { class: 'wcard good' }, h('span', { class: 'wlabel' }, 'Group word'), h('span', { class: 'wword' }, groupWord)),
      h('div', { class: 'wcard bad' }, h('span', { class: 'wlabel' }, 'Impostor word'), h('span', { class: 'wword' }, impostorWord))
    ),
    category ? h('p', { class: 'hint center' }, `Category: ${category}`) : null,
    h('h2', null, 'Final votes'),
    h(
      'ul',
      { class: 'list' },
      rows.map((r, i) => {
        const li = playerRow(r.player, { state: 'vote', tag: `${r.count} ${r.count === 1 ? 'vote' : 'votes'}` });
        li.style.setProperty('--w', `${(r.count / most) * 100}%`);
        li.style.setProperty('--d', `${1.7 + i * 0.15}s`);
        return li;
      })
    ),
    action,
  ];
}


/** A single-choice row of chips. options: [[value, label]] */
function choiceChips(options, current, onPick) {
  const chips = options.map(([value, label]) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(value === current) }, label));
  chips.forEach((chip, i) =>
    chip.addEventListener('click', () => {
      onPick(options[i][0]);
      chips.forEach((c, j) => c.setAttribute('aria-pressed', String(j === i)));
    })
  );
  return h('div', { class: 'chips' }, chips);
}

/** A collapsible menu row: title on the left, current choice on the right. */
function menu(id, o, label, summary, ...content) {
  const value = h('span', { class: 'menu-value' }, summary);
  const el = h('details', { class: 'menu' }, h('summary', null, h('span', { class: 'menu-title' }, label), value), h('div', { class: 'menu-body' }, ...content));
  el.open = !!o.open[id];
  el.addEventListener('toggle', () => (o.open[id] = el.open));
  el.setValue = (t) => (value.textContent = t);
  return el;
}

/**
 * Everything the host chooses before dealing, in three collapsible menus so the Start button stays close:
 * Categories, Game options (difficulty and what the impostor gets) and Your own words.
 * Mutates the shared options object `o`:
 * { cats:Set, difficulty:'all'|'easy'|'hard', noWord:boolean, custom:[[a,b]], open:{} }
 */
export function wordOptions(o) {
  o.open ||= {};
  const root = h('div', { class: 'stack' });
  const DIFF = { all: 'Mixed', easy: 'Easy', hard: 'Hard' };
  const draw = () => {
    const catChips = CATEGORIES.map((c) => ({ id: c.id, name: c.name }));
    if (o.custom.length) catChips.unshift({ id: CUSTOM_ID, name: `Your words (${o.custom.length})` });
    const catSummary = () => (o.cats.size === catChips.length ? `All ${catChips.length}` : `${o.cats.size} of ${catChips.length}`);
    const optSummary = () => `${DIFF[o.difficulty]}${o.noWord ? ', Mr. White' : ''}`;
    const chips = catChips.map((c) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(o.cats.has(c.id)) }, c.name));
    const sync = () => {
      chips.forEach((b, i) => b.setAttribute('aria-pressed', String(o.cats.has(catChips[i].id))));
      catMenu.setValue(catSummary());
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

    const a = h('input', { class: 'input', type: 'text', maxlength: String(WORD_MAX), placeholder: 'Word 1', 'aria-label': 'Custom word 1', autocomplete: 'off' });
    const b = h('input', { class: 'input', type: 'text', maxlength: String(WORD_MAX), placeholder: 'Word 2 (similar)', 'aria-label': 'Custom word 2', autocomplete: 'off' });
    const add = btn('Add this pair', {
      onclick: () => {
        const x = sanitizeText(a.value, WORD_MAX);
        const y = sanitizeText(b.value, WORD_MAX);
        if (!x || !y || x.toLowerCase() === y.toLowerCase()) return toast('Type two different words.');
        if (o.custom.length >= MAX_CUSTOM) return toast(`You can add up to ${MAX_CUSTOM} pairs.`);
        o.custom.push([x, y]);
        o.cats.add(CUSTOM_ID);
        draw();
      },
    });
    const mine = o.custom.map((pair, i) =>
      h('li', { class: 'row' }, h('span', { class: 'grow' }, `${pair[0]} / ${pair[1]}`), h('button', { class: 'btn small icon', type: 'button', 'aria-label': `Remove ${pair[0]} and ${pair[1]}`, onclick: () => {
        o.custom.splice(i, 1);
        if (!o.custom.length) o.cats.delete(CUSTOM_ID);
        draw();
      } }, 'X'))
    );

    const catMenu = menu('cats', o, 'Categories', catSummary(),
      h('div', { class: 'cat-actions' }, h('button', { class: 'linkbtn', type: 'button', onclick: setAll(true) }, 'Select all'), h('button', { class: 'linkbtn', type: 'button', onclick: setAll(false) }, 'Clear')),
      h('div', { class: 'chips' }, chips));
    const optMenu = menu('opts', o, 'Game options', optSummary(),
      h('h3', null, 'Word difficulty'),
      choiceChips([['all', 'Mixed'], ['easy', 'Easy'], ['hard', 'Hard: very similar']], o.difficulty, (v) => ((o.difficulty = v), optMenu.setValue(optSummary()))),
      h('h3', null, 'The impostor gets'),
      choiceChips([[false, 'A different word'], [true, 'No word (Mr. White)']], o.noWord, (v) => ((o.noWord = v), optMenu.setValue(optSummary()))));
    const wordMenu = menu('words', o, 'Your own words', o.custom.length ? `${o.custom.length} pair${o.custom.length === 1 ? '' : 's'}` : 'None yet',
      h('p', { class: 'hint' }, 'Add a pair of similar words, like Samosa and Pakora. They are mixed into the game.'),
      a, b, add,
      mine.length ? h('ul', { class: 'list' }, mine) : null);
    root.replaceChildren(catMenu, optMenu, wordMenu);
  };
  draw();
  return root;
}
