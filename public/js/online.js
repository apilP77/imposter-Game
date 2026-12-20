// Online mode client. It only ever receives its own card from the server.
// After the cards are dealt there is nothing else to do in the app: the group plays out loud in their voice call.
import { h, setMain, toast, icons } from './ui.js';
import { roleTip, cardWord, cardLabel, voteScreen, guessScreen, resultScreen, setRoleBadge, btn, wordOptions, title, notice, playerRow } from './screens.js';
import { sfx } from './sound.js';
import { joke } from './jokes.js';
import { CATEGORIES } from './words.js';
import { Net } from './net.js';
import { MIN_PLAYERS, NAME_MAX, newRoomCode } from './core.js';

const SKEY = 'impostor-session'; // room code + reconnect token only (never words or roles)
const store = {
  get() {
    try {
      return JSON.parse(sessionStorage.getItem(SKEY));
    } catch {
      return null;
    }
  },
  set: (v) => sessionStorage.setItem(SKEY, JSON.stringify(v)),
  clear: () => sessionStorage.removeItem(SKEY),
};

let net = null;
let view = null;
let active = false;
let cardShown = true;
let lastCard = '';
let jokeText = '';
let jokeFor = '';
const draft = { name: '', code: '', guess: '' };
let voting = false; // the host is entering who was voted out
const opts = { cats: new Set(CATEGORIES.map((c) => c.id)), noWord: false, hideCategory: false, custom: [] };

export function prefillCode(code) {
  draft.code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}
const inviteUrl = () => `${location.origin}${location.pathname}?room=${view.code}`;

const PROTOCOL = 6; // must match server/room.js
const STALE = 'The game server has a different version. Refresh this page to update.';

export const inProgress = () => active && !!view;

export async function startOnline() {
  active = true;
  if (!net) {
    net = makeNet();
    const saved = store.get();
    if (saved) {
      // Refreshed in the middle of a game: reconnect to that room and take the seat back.
      setMain(...title('Online game', 'Reconnecting to your game...'));
      net.open(saved.code, { retry: true });
      return;
    }
  }
  render();
}

export function leaveOnline() {
  if (net?.connected && view) net.emit('leave', {});
  store.clear();
  view = null;
  active = false;
  draft.code = '';
  setStatus('');
  if (net) {
    net.close();
    net = null;
  }
}

function setStatus(text) {
  const el = document.getElementById('status');
  el.textContent = text;
  el.hidden = !text;
}

function makeNet() {
  const n = new Net({ session: store });
  n.on('hello', (m) => m?.protocol !== PROTOCOL && setStatus(STALE));
  n.on('connect', () => setStatus(''));
  n.on('ready', (r) => {
    // Result of the automatic rejoin after a refresh or a dropped connection.
    if (!r?.ok) {
      view = null;
      n.close();
    }
    render();
  });
  n.on('disconnect', () => setStatus('Connection lost. Reconnecting...'));
  n.on('connect_error', () => setStatus('Cannot reach the server. Retrying...'));
  n.on('state', (v) => {
    view = v;
    render();
  });
  n.on('closed', () => {
    store.clear();
    view = null;
    n.close();
    toast('That room has expired.');
    render();
  });
  n.on('replaced', () => {
    store.clear();
    view = null;
    n.close();
    toast('You joined from another tab, so this one was closed.');
    render();
  });
  return n;
}

const send = (event, payload = {}, then) =>
  net.emit(event, payload, (r) => {
    if (!r?.ok) toast(r?.error || 'Something went wrong.');
    else then?.(r);
  });

const call = (event, payload) => new Promise((res) => net.emit(event, payload, res));
let entering = false;

/** Open the socket for a room, then run one first message (create or join). Closes the socket again if it fails. */
async function enterRoom(code, event, payload) {
  if (!(await net.open(code))) {
    toast('Cannot reach the game server. Check your connection and try again.');
    return null;
  }
  const r = await call(event, payload);
  if (!r?.ok) net.close();
  return r;
}

async function createRoom(name) {
  if (entering) return;
  entering = true;
  try {
    for (let i = 0; i < 6; i++) {
      // The browser picks a code and the room checks it is free; on a clash just pick another.
      const r = await enterRoom(newRoomCode(), 'create', { name });
      if (!r) return;
      if (r.ok) return entered(r);
      if (!r.taken) return toast(r.error || 'Something went wrong.');
    }
    toast('Could not make a room code. Try again.');
  } finally {
    entering = false;
  }
}

async function joinRoom(code, name) {
  if (entering) return;
  entering = true;
  try {
    const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (clean.length !== 4) return toast('Enter the 4-letter room code.');
    const r = await enterRoom(clean, 'join', { code: clean, name });
    if (!r) return;
    if (r.ok) entered(r);
    else toast(r.error || 'Something went wrong.');
  } finally {
    entering = false;
  }
}

function entered(r) {
  store.set({ code: r.code, token: r.token });
  draft.code = '';
  if (location.search) history.replaceState(null, '', location.pathname);
}

/* ---------- render ---------- */
function render() {
  if (!active) return;
  try {
    if (!view) return setMain(...entryScreen());
    if (view.phase !== 'play') return (voting = false), lobbyScreen();
    if (view.stage === 'done') return doneScreen();
    if (view.stage === 'guess') return lastGuessScreen();
    voting && view.isHost ? voteEntry() : cardScreen();
  } catch (e) {
    console.error(e);
    setStatus('Something went wrong showing this screen. Refresh the page. If it keeps happening, try again in a moment.');
  }
}

function entryScreen() {
  const name = h('input', {
    class: 'input', type: 'text', maxlength: String(NAME_MAX), autocomplete: 'nickname', placeholder: 'Your name',
    'aria-label': 'Your name', value: draft.name,
  });
  const code = h('input', {
    class: 'input code-input', type: 'text', maxlength: '4', autocomplete: 'off', autocapitalize: 'characters',
    placeholder: 'ABCD', 'aria-label': 'Room code', value: draft.code,
  });
  name.addEventListener('input', () => (draft.name = name.value));
  code.addEventListener('input', () => (draft.code = code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '')));
  const invited = draft.code.length === 4;
  const create = btn('Create a room', { kind: invited ? '' : 'primary', onclick: () => createRoom(name.value) });
  const join = btn('Join room', { kind: invited ? 'primary' : '', onclick: () => joinRoom(code.value, name.value) });
  return [
    ...title(invited ? `You are invited to room ${draft.code}` : 'Online game', invited ? 'Type your name and join.' : 'Everyone joins from their own phone and talks in a voice call.'),
    name,
    ...(invited ? [join, h('div', { class: 'or' }, 'or start your own'), create] : [create, h('div', { class: 'or' }, 'or join a friend'), code, join]),
  ];
}

function lobbyScreen() {
  const v = view;
  const here = v.players.filter((p) => p.connected).length;
  setMain(
    ...title('Room code', 'Friends enter this code to join. Rooms close after 3 hours.'),
    h('div', { class: 'code', 'aria-label': 'Room code ' + v.code.split('').join(' ') }, v.code.split('').map((ch) => h('span', null, ch))),
    btn(navigator.share ? 'Share invite link' : 'Copy invite link', { onclick: shareInvite }),
    h('ul', { class: 'list' }, v.players.map((p) => playerRow(p, { you: p.id === v.you, tag: !p.connected ? 'Away' : p.host ? 'Host' : '' }))),
    h('p', { class: 'hint center' }, `${here} of ${MIN_PLAYERS}+ players joined`),
    v.isHost
      ? [
          wordOptions(opts),
          btn(here < MIN_PLAYERS ? `Need ${MIN_PLAYERS - here} more player${MIN_PLAYERS - here === 1 ? '' : 's'}` : 'Deal the cards', {
            kind: 'primary',
            disabled: here < MIN_PLAYERS,
            onclick: () => send('start', { cats: [...opts.cats], noWord: opts.noWord, hideCategory: opts.hideCategory, custom: opts.custom }),
          }),
        ]
      : notice('Waiting for the host to deal the cards.'),
    btn('Leave room', { onclick: leaveRoom })
  );
}

async function shareInvite() {
  const url = inviteUrl();
  try {
    if (navigator.share) return await navigator.share({ title: 'Impostor', text: `Join my Impostor game, room ${view.code}`, url });
    await navigator.clipboard.writeText(url);
    toast('Invite link copied.');
  } catch {
    if (!navigator.share) toast(url); // clipboard blocked: show the link so it can be copied by hand
  }
}

function leaveRoom() {
  net.emit('leave', {}, () => {
    store.clear();
    view = null;
    net.close();
    render();
  });
}

/* ---------- the card: the only game screen online ---------- */
function cardScreen() {
  const v = view;
  const imp = v.role === 'impostor';
  // A new deal opens the card again; otherwise keep whatever the player chose (shown or hidden).
  const key = `${v.role}|${v.word}|${v.category}`;
  if (key !== lastCard) {
    lastCard = key;
    cardShown = true;
  }
  if (!jokeText || key !== jokeFor) {
    jokeText = joke();
    jokeFor = key;
  }
  const word = h('div', { class: 'word' }, cardShown ? cardWord(v.word) : '');
  const role = h('div', { class: 'rolebadge ' + (imp ? 'imp' : 'grp') });
  if (cardShown) setRoleBadge(role, v.role);
  const tipText = roleTip(v.role, v.word);
  const tip = h('div', { class: 'tip' }, cardShown ? tipText : '');
  const flip = h(
    'div',
    { class: 'flip' + (cardShown ? ' flipped' : '') },
    h('div', { class: 'face back' }, h('span', { class: 'logo-lg', html: icons.logo }), h('div', { class: 'big' }, 'Tap to show your card'), h('div', { class: 'small' }, 'Tap again to hide it')),
    h('div', { class: 'face front' + (imp ? ' imp' : '') }, v.category ? h('div', { class: 'corner' }, `Category: ${v.category}`) : null, role, h('div', { class: 'small' }, cardLabel(v.role)), word, tip)
  );
  const card = h('button', { class: 'holdcard big', type: 'button', 'aria-label': 'Show or hide your card' }, flip);
  card.addEventListener('click', () => {
    cardShown = !cardShown;
    word.textContent = cardShown ? cardWord(v.word) : '';
    setRoleBadge(role, cardShown ? v.role : null);
    tip.textContent = cardShown ? tipText : '';
    flip.classList.toggle('flipped', cardShown);
    flip.classList.toggle('turn', cardShown); // animate only on a tap, not when the screen redraws
    cardShown ? sfx.flipUp() : sfx.flipDown();
  });
  setMain(
    ...title('Your card', 'Only you can see this. Now play out loud in your call: take turns giving one-word clues, then vote.'),
    card,
    v.starter ? h('p', { class: 'hint center' }, `${v.starter} starts.`) : null,
    h('div', { class: 'jokecard' }, h('span', { class: 'wlabel' }, 'While you play'), h('p', null, jokeText)),
    v.isHost
      ? [btn('We have voted', { kind: 'primary', onclick: () => ((voting = true), render()) }), btn('New round', { onclick: () => send('again') }), btn('Back to lobby', { onclick: () => send('lobby') })]
      : null,
    btn('Leave room', { onclick: leaveRoom })
  );
}

/* ---------- the vote, the last guess and the result ---------- */
function voteEntry() {
  setMain(
    ...voteScreen({
      heading: 'Who did you vote out?',
      sub: 'Everyone says a name at once. If it is a tie, talk and vote again.',
      options: view.players,
      onVote: (id) => ((voting = false), send('accuse', { id })),
    }),
    btn('Back', { onclick: () => ((voting = false), render()) })
  );
}

function lastGuessScreen() {
  const v = view;
  setMain(
    ...(v.role === 'impostor'
      ? guessScreen({
          heading: 'Caught! One last guess',
          sub: 'Guess the secret word to steal the win.',
          draft: draft.guess,
          onDraft: (t) => (draft.guess = t),
          onSubmit: (text) => send('guess', { text }),
        })
      : [...title('The impostor was caught'), notice('Waiting for their one guess at the secret word.')]),
    v.isHost ? btn('Skip the guess', { onclick: () => send('guess', { skip: true }) }) : null,
    btn('Leave room', { onclick: leaveRoom })
  );
}

function doneScreen() {
  draft.guess = '';
  voting = false;
  setMain(
    ...resultScreen({
      ...view.result,
      rows: [],
      action: [
        view.isHost
          ? [btn('New round', { kind: 'primary', onclick: () => send('again') }), btn('Back to lobby', { onclick: () => send('lobby') })]
          : notice('Waiting for the host to start the next round.'),
        btn('Leave room', { onclick: leaveRoom }),
      ],
    })
  );
}
