// Online mode client. It only ever receives its own card from the server.
// After the cards are dealt there is nothing else to do in the app: the group plays out loud in their voice call.
import { h, setMain, onLeave, toast, icons } from './ui.js';
import { roleTip, cardWord, cardLabel, choiceChips, voteScreen, guessScreen, resultScreen, setRoleBadge, btn, wordOptions, title, notice, playerRow, menu, fitWord, savedCats, saveCats } from './screens.js';
import { sfx } from './sound.js';
import { joke } from './jokes.js';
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
let picked = null; // my choice on the vote screen, before it is locked in
let ballot = ''; // which round and vote `picked` belongs to
let shown = ''; // which screen is up, to keep the scroll position when it only updates
const draft = { name: '', code: '', guess: '' };
const opts = { cats: savedCats(), noWord: false, hideCategory: false, custom: [], minutes: 3 };

export function prefillCode(code) {
  draft.code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}
const inviteUrl = () => `${location.origin}${location.pathname}?room=${view.code}`;

const PROTOCOL = 8; // must match server/room.js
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
    const screen = view.phase === 'play' ? `${view.stage}-${view.round}-${!!view.revote}` : 'lobby';
    const y = screen === shown ? window.scrollY : 0;
    shown = screen;
    if (view.phase !== 'play') lobbyScreen();
    else if (view.stage === 'vote') voteStage();
    else if (view.stage === 'guess') guessStage();
    else if (view.stage === 'done') doneStage();
    else cardScreen();
    window.scrollTo(0, y);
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
    ...title(invited ? `You are invited to room ${draft.code}` : 'Online game', invited ? 'Type your name and join.' : 'Everyone uses their own phone, in a voice call.'),
    name,
    ...(invited ? [join, h('div', { class: 'or' }, 'or start your own'), create] : [create, h('div', { class: 'or' }, 'or join a friend'), code, join]),
  ];
}

// Which drop-downs are open, kept while the screen redraws.
const panels = { open: {} };

/** The less used buttons, tucked into one drop-down so a game screen stays clean. */
const moreMenu = (...buttons) => menu('more', panels, 'More options', '', ...buttons);

function talkingTime() {
  const el = menu('time', panels, 'Talking time', `${opts.minutes} minutes`,
    h('p', { class: 'hint' }, 'How long to talk before the vote opens.'),
    choiceChips([[2, '2 minutes'], [3, '3 minutes'], [5, '5 minutes']], opts.minutes, (m) => ((opts.minutes = m), el.setValue(`${m} minutes`))));
  return el;
}

function lobbyScreen() {
  const v = view;
  const here = v.players.filter((p) => p.connected).length;
  // The lobby redraws when someone joins: keep the host's cursor where it was.
  const typing = document.activeElement?.matches?.('#app input') ? document.activeElement.getAttribute('aria-label') : null;
  setMain(
    ...title('Room code', 'Friends join with this code. Tap it to copy.'),
    h('button', { class: 'code', type: 'button', 'aria-label': `Room code ${v.code.split('').join(' ')}. Tap to copy`, onclick: () => copyCode(v.code) }, v.code.split('').map((ch) => h('span', null, ch))),
    btn(navigator.share ? 'Share invite link' : 'Copy invite link', { onclick: shareInvite }),
    h('ul', { class: 'list' }, v.players.map((p) => playerRow(p, { you: p.id === v.you, tag: !p.connected ? 'Away' : p.host ? 'Host' : '' }))),
    h('p', { class: 'hint center' }, `${here} of ${MIN_PLAYERS}+ players joined`),
    v.isHost
      ? [
          h('div', { class: 'stack' }, talkingTime(), wordOptions(opts)),
          btn(here < MIN_PLAYERS ? `Need ${MIN_PLAYERS - here} more player${MIN_PLAYERS - here === 1 ? '' : 's'}` : 'Deal the cards', {
            kind: 'primary',
            disabled: here < MIN_PLAYERS,
            onclick: () => saveCats(opts.cats) || send('start', { cats: [...opts.cats], noWord: opts.noWord, minutes: opts.minutes, hideCategory: opts.hideCategory, custom: opts.custom }),
          }),
        ]
      : notice('Waiting for the host to deal the cards.'),
    btn('Leave room', { onclick: leaveRoom })
  );
  if (typing) document.querySelector(`#app input[aria-label="${typing}"]`)?.focus();
}

async function copyCode(code) {
  try {
    await navigator.clipboard.writeText(code);
    toast('Room code copied.');
  } catch {
    toast(`Room code: ${code}`);
  }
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
    fitWord(word);
    setRoleBadge(role, cardShown ? v.role : null);
    tip.textContent = cardShown ? tipText : '';
    flip.classList.toggle('flipped', cardShown);
    flip.classList.toggle('turn', cardShown); // animate only on a tap, not when the screen redraws
    cardShown ? sfx.flipUp() : sfx.flipDown();
  });
  const clock = h('p', { class: 'timer center', role: 'timer' });
  const endsAt = Date.now() + (v.voteIn || 0);
  const tick = () => {
    const s = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    clock.textContent = s ? `Vote opens in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Opening the vote...';
  };
  tick();
  const timer = setInterval(tick, 500);
  onLeave(() => clearInterval(timer));
  setMain(
    ...title('Your card', 'Take turns giving one-word clues. The vote opens when the timer ends.'),
    clock,
    card,
    v.starter ? h('p', { class: 'hint center' }, `${v.starter} starts.`) : null,
    v.isHost ? btn('Vote now', { kind: 'primary', onclick: () => send('callvote') }) : null,
    h('div', { class: 'jokecard' }, h('span', { class: 'wlabel' }, 'While you play'), h('p', null, jokeText)),
    v.isHost
      ? [moreMenu(...hostButtons(), btn('Leave room', { onclick: leaveRoom }))]
      : btn('Leave room', { onclick: leaveRoom })
  );
  fitWord(word); // after the card is on the page, so it can be measured
}

/* ---------- vote, last guess, result ---------- */
const hostButtons = () => [btn('Restart with new words', { onclick: () => send('again') }), btn('Back to lobby', { onclick: () => send('lobby') })];

function voteStage() {
  const v = view;
  const key = `${v.round}-${v.revote}`;
  if (key !== ballot) {
    ballot = key;
    picked = null;
  }
  const count = h('p', { class: 'hint center' }, `${v.voted} of ${v.players.length} have voted.`);
  setMain(
    ...(v.myVote
      ? [...title('Vote locked in', 'Waiting for the others.'), count]
      : [
          ...voteScreen({
            heading: v.revote ? 'It is a tie. Vote again' : 'Who is the impostor?',
            sub: v.revote ? 'Pick between the tied players. Another tie and the impostor wins.' : 'Nobody sees your choice.',
            options: v.options,
            selected: picked,
            onSelect: (id) => (picked = id),
            onVote: (id) => send('vote', { id }),
          }),
          count,
        ]),
    v.isHost
      ? [btn('Count the votes now', { onclick: () => send('count') }), moreMenu(...hostButtons(), btn('Leave room', { onclick: leaveRoom }))]
      : btn('Leave room', { onclick: leaveRoom })
  );
}

function guessStage() {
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
    v.isHost
      ? [btn('Skip the guess', { onclick: () => send('guess', { skip: true }) }), moreMenu(...hostButtons(), btn('Leave room', { onclick: leaveRoom }))]
      : btn('Leave room', { onclick: leaveRoom })
  );
}

// The round whose result has had its drumroll, so a redraw does not start it again.
let drum = { key: '', until: 0 };

function doneStage() {
  draft.guess = '';
  const key = `${view.code}-${view.round}`;
  if (drum.key !== key) {
    drum = { key, until: Date.now() + 2200 };
    sfx.drumroll();
  }
  const wait = drum.until - Date.now();
  if (wait > 0) {
    const timer = setTimeout(render, wait);
    onLeave(() => clearTimeout(timer));
    return setMain(h('div', { class: 'drumroll' }, ...title('And the impostor is…'), h('span', { class: 'drum-mask', html: icons.mask })));
  }
  setMain(
    ...resultScreen({
      ...view.result,
      action: [
        view.isHost
          ? [btn('Play again', { kind: 'primary', onclick: () => send('again') }), btn('Back to lobby', { onclick: () => send('lobby') })]
          : notice('Waiting for the host to start the next round.'),
        btn('Leave room', { onclick: leaveRoom }),
      ],
    })
  );
}

