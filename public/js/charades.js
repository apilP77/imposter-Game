// Charades on one phone: hold it to your forehead, friends act the word out, you guess before the time runs out.
import { h, avatar, setMain, onLeave, toast, icons } from './ui.js';
import { btn, title, choiceChips, playerRow, menu, sortable, fitWord } from './screens.js';
import { confetti } from './confetti.js';
import { sanitizeText, NAME_MAX } from './core.js';
import { sfx } from './sound.js';
import { CHARADE_CATEGORIES as CATEGORIES } from './charade-words.js';
import { drawWord, screenTilt, tiltReader, ranking } from './charades-logic.js';

// Categories that are fun to act out are on to begin with.
const ACTABLE = ['animals', 'actions', 'movies', 'jobs', 'sports', 'food', 'objects', 'places', 'situations'];
const MIN = 2;
const MAX = 12;
const newPlayer = (color) => ({ name: '', color, score: 0, turns: 0 });
const S = { cats: new Set(ACTABLE), seconds: 60, players: [0, 1].map(newPlayer), open: {} };
// Turns are counted per player, so changing the order mid-game never gives anyone an extra or a missed turn.
const fewest = () => Math.min(...S.players.map((p) => p.turns));
const current = () => S.players.find((p) => p.turns === fewest());
const round = () => fewest() + 1;
const started = () => S.players.some((p) => p.turns);
const reset = () => S.players.forEach((p) => ((p.score = 0), (p.turns = 0)));

// Names are remembered on this phone, so the group does not retype them next time.
const NAMES_KEY = 'charades-names';
try {
  const names = JSON.parse(localStorage.getItem(NAMES_KEY));
  if (Array.isArray(names) && names.length >= MIN) S.players = names.slice(0, MAX).map((n, i) => ({ ...newPlayer(i), name: sanitizeText(n, NAME_MAX) }));
} catch {
  /* nothing saved, or storage is blocked */
}
export let inProgress = false;

// Words this phone has already shown, so they do not come back until all have been played.
const USED_KEY = 'charades-used';
let used = [];
try {
  const saved = JSON.parse(localStorage.getItem(USED_KEY));
  if (Array.isArray(saved)) used = saved;
} catch {
  /* nothing saved, or storage is blocked */
}

export function startCharades() {
  newGame();
}

function newGame() {
  reset();
  setupScreen();
}

function setupScreen(focusLast = false) {
  inProgress = started(); // leaving mid-game would lose the scores, so Home asks first
  const inputs = S.players.map((p, i) => {
    const input = h('input', { class: 'input', type: 'text', maxlength: String(NAME_MAX), autocomplete: 'off', value: p.name, placeholder: `Player ${i + 1}`, 'aria-label': `Player ${i + 1} name` });
    input.addEventListener('input', () => (p.name = input.value));
    return input;
  });
  const list = h('div', { class: 'stack' });
  S.players.forEach((p, i) => {
    const grip = h('button', { class: 'grip', type: 'button', 'aria-label': `Move player ${i + 1}. Drag, or use the up and down arrow keys`, html: icons.grip });
    const row = h('div', { class: 'name-row' },
      grip,
      avatar({ name: p.name || String(i + 1), color: p.color }),
      inputs[i],
      S.players.length > MIN
        ? h('button', { class: 'btn small icon', type: 'button', 'aria-label': `Remove player ${i + 1}`, onclick: () => (S.players.splice(i, 1), setupScreen()) }, 'X')
        : null);
    row.player = p;
    sortable(list, row, grip, (order, focus) => {
      S.players = order;
      setupScreen();
      if (focus !== undefined) document.querySelectorAll('.grip')[focus].focus();
    });
    list.append(row);
  });
  const add = btn('Add player', {
    disabled: S.players.length >= MAX,
    onclick: () => {
      const taken = new Set(S.players.map((p) => p.color));
      let color = 0;
      while (taken.has(color)) color++;
      // Someone joining late starts level with the others instead of catching up turn after turn.
      S.players.push({ ...newPlayer(color), turns: fewest() });
      setupScreen(true);
    },
  });
  const next = () => {
    const names = S.players.map((p) => sanitizeText(p.name, NAME_MAX));
    if (names.some((n) => !n)) return toast('Fill in every name, or remove the empty rows.');
    if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) return toast('Each player needs a different name.');
    if (!S.cats.size) return toast('Pick at least one category.');
    S.players.forEach((p, i) => (p.name = names[i]));
    try {
      localStorage.setItem(NAMES_KEY, JSON.stringify(names));
    } catch {
      /* storage blocked */
    }
    readyScreen();
  };
  const catSummary = () => (S.cats.size === CATEGORIES.length ? `All ${CATEGORIES.length}` : `${S.cats.size} of ${CATEGORIES.length}`);
  const chips = CATEGORIES.map((c) => h('button', { class: 'chip', type: 'button' }, c.name));
  const sync = () => {
    chips.forEach((chip, i) => chip.setAttribute('aria-pressed', String(S.cats.has(CATEGORIES[i].id))));
    catMenu.setValue(catSummary());
  };
  chips.forEach((chip, i) =>
    chip.addEventListener('click', () => {
      const { id } = CATEGORIES[i];
      S.cats.has(id) ? S.cats.delete(id) : S.cats.add(id);
      sync();
    }));
  const setAll = (on) => () => {
    CATEGORIES.forEach((c) => (on ? S.cats.add(c.id) : S.cats.delete(c.id)));
    sync();
  };
  const link = (label, onclick) => h('button', { class: 'linkbtn', type: 'button', onclick }, label);
  const catMenu = menu('cats', S, 'Categories', '',
    h('div', { class: 'cat-actions' }, link('Select all', setAll(true)), link('Clear', setAll(false))),
    h('div', { class: 'chips' }, chips));
  sync();
  const timeLabel = (v) => (v === 120 ? '2 minutes' : `${v} seconds`);
  const timeMenu = menu('time', S, 'Time for each turn', timeLabel(S.seconds),
    choiceChips([30, 60, 90, 120].map((v) => [v, timeLabel(v)]), S.seconds, (v) => ((S.seconds = v), timeMenu.setValue(timeLabel(v)))));
  setMain(
    ...title('Charades', 'One guesses, everyone else acts. Drag the dots to change who goes first.'),
    list,
    add,
    h('div', { class: 'stack' }, catMenu, timeMenu),
    btn('Next', { kind: 'primary', onclick: next })
  );
  if (focusLast) inputs[inputs.length - 1].focus();
}

// iPhones only share the motion sensor after asking, and only straight from a tap.
let tiltAllowed = false; // ask at most once each time the app is opened
async function askForTilt() {
  try {
    if (!tiltAllowed && typeof DeviceOrientationEvent?.requestPermission === 'function')
      tiltAllowed = (await DeviceOrientationEvent.requestPermission()) === 'granted';
  } catch {
    /* refused or unsupported: the buttons still work */
  }
}

// Hides the browser's bars during a turn where the phone allows it (iPhones do not).
function goFullScreen() {
  document.documentElement.requestFullscreen?.().catch(() => {});
}

function readyScreen() {
  inProgress = started();
  const name = current().name;
  setMain(
    ...title(`${name}'s turn`, `Round ${round()}. Hold the phone sideways on your forehead, screen to your friends.`),
    h('p', { class: 'hint' }, 'Tilt down when you get it, up to skip. Come back upright between words.'),
    btn('Start', { kind: 'primary', onclick: () => (sfx.tap(), askForTilt(), goFullScreen(), play()) }),
    btn('Change players or settings', { onclick: () => setupScreen() })
  );
}

function play() {
  inProgress = true;
  const words = [...new Set(CATEGORIES.filter((c) => S.cats.has(c.id)).flatMap((c) => c.words))];
  const got = [];
  const skipped = [];
  let current = '';
  let endsAt = 0;

  const clock = h('p', { class: 'timer center', role: 'timer' });
  const word = h('div', { class: 'charade-word' }, '3');
  // Restart the pop-in animation each time the big text changes.
  const pop = () => {
    word.classList.remove('pop');
    void word.offsetWidth;
    word.classList.add('pop');
  };
  const nextWord = () => {
    const r = drawWord(words, used);
    used = r.used;
    current = r.word;
    word.textContent = current;
    fitWord(word);
    pop();
    try {
      localStorage.setItem(USED_KEY, JSON.stringify(used));
    } catch {
      /* storage blocked: the history lasts until the page is closed */
    }
  };
  // A short flash of green or orange says the move counted, since the guesser cannot see the screen.
  let pause = 0;
  const answer = (list, sound, kind, label) => {
    if (!endsAt || pause) return;
    list.push(current);
    sound();
    navigator.vibrate?.(kind === 'got' ? 80 : [40, 40, 40]);
    word.style.fontSize = '';
    word.textContent = label;
    word.className = 'charade-word ' + kind;
    pop();
    pause = setTimeout(() => {
      pause = 0;
      word.className = 'charade-word';
      nextWord();
    }, 600);
  };
  const markGot = () => answer(got, sfx.lock, 'got', 'Got it!');
  const markSkip = () => answer(skipped, sfx.flipDown, 'skipped', 'Skipped');

  const read = tiltReader();
  const onTilt = (e) => {
    if (e.beta == null || e.gamma == null) return; // no sensor
    const move = read(screenTilt(e.beta, e.gamma));
    if (move === 'got') markGot();
    else if (move === 'skip') markSkip();
  };
  window.addEventListener('deviceorientation', onTilt);
  const onKey = (e) => {
    const mark = { ArrowDown: markGot, ArrowUp: markSkip }[e.key];
    if (!mark || e.repeat) return;
    e.preventDefault();
    mark();
  };
  window.addEventListener('keydown', onKey);
  const refit = () => endsAt && !pause && fitWord(word); // the screen turned or changed size
  window.addEventListener('resize', refit);

  const bar = h('i');
  const meter = h('div', { class: 'charade-meter', 'aria-hidden': 'true' }, bar);

  // A short countdown first, so the phone is in place before the first word shows.
  const startsAt = Date.now() + 3000;
  let beeped = 0; // the last second that has already beeped
  const tick = () => {
    const now = Date.now();
    if (!endsAt) {
      if (now < startsAt) return (word.textContent = String(Math.ceil((startsAt - now) / 1000)));
      endsAt = now + S.seconds * 1000;
      nextWord();
    }
    const left = Math.ceil((endsAt - now) / 1000);
    if (left <= 0) return finish(got, skipped);
    if (left <= 10 && left !== beeped) sfx.beep((beeped = left) <= 3);
    clock.textContent = `${left} seconds · ${got.length} got`;
    bar.style.width = `${Math.max(0, (endsAt - now) / (S.seconds * 10))}%`;
    meter.classList.toggle('low', left <= 10);
  };
  const timer = setInterval(tick, 200);
  onLeave(() => {
    clearInterval(timer);
    clearTimeout(pause);
    window.removeEventListener('deviceorientation', onTilt);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', refit);
    document.body.classList.remove('charades-play');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  });
  document.body.classList.add('charades-play'); // before the screen is drawn, so the word is measured at its real size
  // Same as the Home button in the title bar, which is hidden during a turn.
  const leave = h('button', { class: 'btn small', type: 'button', onclick: () => document.getElementById('homeBtn').click() }, 'Home');
  setMain(h('div', { class: 'charade-stage' }, meter, h('div', { class: 'charade-box' }, word, clock, leave)));
}

const scoreboard = () =>
  h('ul', { class: 'list' }, ranking(S.players).map(({ player, place }) =>
    playerRow(player, { tag: `${player.score} ${player.score === 1 ? 'word' : 'words'}`, state: place === 1 && player.score ? 'active' : '' })));

function finish(got, skipped) {
  const player = current();
  player.score += got.length;
  player.turns++;
  inProgress = true;
  sfx.stamp('group');
  navigator.vibrate?.(300);
  // Green with a tick for guessed, red with a cross for skipped, so colour is not the only sign.
  const list = (label, items, kind, mark) =>
    items.length ? [h('h3', null, label), h('ul', { class: 'wtags' }, items.map((w) => h('li', { class: 'wtag ' + kind }, `${mark} ${w}`)))] : null;
  const left = S.players.filter((p) => p.turns === fewest()).length;
  setMain(
    ...title('Time is up', `${player.name} guessed ${got.length}.`),
    list('Guessed', got, 'got', '✓'),
    list('Skipped', skipped, 'skipped', '✕'),
    h('h3', null, 'Scoreboard'),
    scoreboard(),
    btn(`Next: ${current().name}`, { kind: 'primary', onclick: readyScreen }),
    // Stopping after a full round is fair: everyone has had the same number of turns.
    left === S.players.length ? null : h('p', { class: 'hint center' }, `${left} more ${left === 1 ? 'turn' : 'turns'} to finish this round.`),
    btn('End game', { onclick: winnerScreen }),
    btn('Change settings', { onclick: () => setupScreen() })
  );
}

function winnerScreen() {
  inProgress = false;
  const best = ranking(S.players).filter((r) => r.place === 1).map((r) => r.player.name);
  setMain(
    h('div', { class: 'crown', 'aria-hidden': 'true' }, '👑'),
    ...title(best.length > 1 ? 'It is a tie' : `${best[0]} wins`, best.length > 1 ? best.join(' and ') : 'Best guesser tonight.'),
    scoreboard(),
    btn('Play again', { kind: 'primary', onclick: () => (reset(), readyScreen()) }),
    btn('Change players or settings', { onclick: newGame })
  );
  sfx.stamp('group');
  setTimeout(confetti, 200);
  const second = setTimeout(confetti, 1300);
  onLeave(() => clearTimeout(second));
}
