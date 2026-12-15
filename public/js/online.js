// Online mode client. It only ever receives its own card from the server.
// After the cards are dealt there is nothing else to do in the app: the group plays out loud in their voice call.
import { h, setMain, toast, icons } from './ui.js';
import { roleTip, cardWord, setRoleBadge, btn, wordOptions, title, notice, playerRow } from './screens.js';
import { sfx } from './sound.js';
import { joke } from './jokes.js';
import { CATEGORIES } from './words.js';
import { SERVER_URL } from './config.js';
import { MIN_PLAYERS, NAME_MAX } from './core.js';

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

let socket = null;
let view = null;
let active = false;
let cardShown = true;
let lastCard = '';
let jokeText = '';
let jokeFor = '';
const draft = { name: '', code: '' };
const opts = { cats: new Set(CATEGORIES.map((c) => c.id)), difficulty: 'all', noWord: false, custom: [] };

export function prefillCode(code) {
  draft.code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}
const inviteUrl = () => `${location.origin}${location.pathname}?room=${view.code}`;

const PROTOCOL = 3; // must match server/index.js
let gotHello = false;

export const inProgress = () => active && !!view;

function loadLib() {
  return new Promise((resolve, reject) => {
    if (window.io) return resolve();
    const s = document.createElement('script');
    s.src = (SERVER_URL || '') + '/socket.io/socket.io.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('no server'));
    document.head.appendChild(s);
  });
}

export async function startOnline(goHome) {
  active = true;
  setMain(...title('Online game', 'Connecting to the game server...'));
  try {
    await loadLib();
  } catch {
    active = false;
    return setMain(
      ...title('Server not found', 'Online mode needs the game server. Start it with "npm start", or use Offline mode, which works anywhere.'),
      btn('Back to Home', { kind: 'primary', onclick: goHome })
    );
  }
  if (!socket) connect();
  else render();
}

export function leaveOnline() {
  if (socket?.connected && view) socket.emit('leave', {}, () => {});
  store.clear();
  view = null;
  active = false;
  draft.code = '';
  setStatus('');
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

function setStatus(text) {
  const el = document.getElementById('status');
  el.textContent = text;
  el.hidden = !text;
}

function connect() {
  socket = window.io(SERVER_URL || undefined, { transports: ['websocket', 'polling'] });
  socket.on('hello', (m) => {
    gotHello = true;
    if (m?.protocol !== PROTOCOL) setStatus('The game server is an older version. Stop it and run "npm start" again, then refresh this page.');
  });
  socket.on('connect', () => {
    setStatus('');
    gotHello = false;
    // A server that never says hello is an old one that does not understand this app.
    setTimeout(() => socket?.connected && !gotHello && setStatus('The game server is an older version. Stop it and run "npm start" again, then refresh this page.'), 3000);
    const s = store.get();
    if (!s) return render();
    socket.emit('resume', s, (r) => {
      if (!r?.ok) {
        store.clear();
        view = null;
      }
      render();
    });
  });
  socket.on('disconnect', () => setStatus('Connection lost. Reconnecting...'));
  socket.on('connect_error', () => setStatus('Cannot reach the server. Retrying...'));
  socket.on('state', (v) => {
    view = v;
    render();
  });
  socket.on('closed', () => {
    store.clear();
    view = null;
    toast('That room has expired.');
    render();
  });
  socket.on('replaced', () => {
    store.clear();
    view = null;
    toast('You joined from another tab, so this one was closed.');
    render();
  });
}

const send = (event, payload = {}, then) =>
  socket.emit(event, payload, (r) => {
    if (!r?.ok) toast(r?.error || 'Something went wrong.');
    else then?.(r);
  });

/* ---------- render ---------- */
function render() {
  if (!active) return;
  try {
    if (!view) return setMain(...entryScreen());
    view.phase === 'play' ? cardScreen() : lobbyScreen();
  } catch (e) {
    console.error(e);
    setStatus('Something went wrong showing this screen. Refresh the page. If it keeps happening, restart the server with "npm start".');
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
  const entered = (r) => {
    store.set({ code: r.code, token: r.token });
    draft.code = '';
    if (location.search) history.replaceState(null, '', location.pathname);
  };
  const invited = draft.code.length === 4;
  const create = btn('Create a room', { kind: invited ? '' : 'primary', onclick: () => send('create', { name: name.value }, entered) });
  const join = btn('Join room', { kind: invited ? 'primary' : '', onclick: () => send('join', { code: code.value, name: name.value }, entered) });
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
            onclick: () => send('start', { cats: [...opts.cats], difficulty: opts.difficulty, noWord: opts.noWord, custom: opts.custom }),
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
  socket.emit('leave', {}, () => {
    store.clear();
    view = null;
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
    h('div', { class: 'face front' + (imp ? ' imp' : '') }, h('div', { class: 'corner' }, `Category: ${v.category}`), role, h('div', { class: 'small' }, 'Your word is'), word, tip)
  );
  const card = h('button', { class: 'holdcard big', type: 'button', 'aria-label': 'Show or hide your card' }, flip);
  card.addEventListener('click', () => {
    cardShown = !cardShown;
    word.textContent = cardShown ? cardWord(v.word) : '';
    setRoleBadge(role, cardShown ? v.role : null);
    tip.textContent = cardShown ? tipText : '';
    flip.classList.toggle('flipped', cardShown);
    cardShown ? sfx.flipUp() : sfx.flipDown();
  });
  setMain(
    ...title('Your card', 'Only you can see this. Now play out loud in your call: take turns giving one-word clues, then vote.'),
    card,
    h('div', { class: 'jokecard' }, h('span', { class: 'wlabel' }, 'While you play'), h('p', null, jokeText)),
    v.isHost
      ? [btn('New round', { kind: 'primary', onclick: () => send('again') }), btn('Back to lobby', { onclick: () => send('lobby') })]
      : null,
    btn('Leave room', { onclick: leaveRoom })
  );
}
