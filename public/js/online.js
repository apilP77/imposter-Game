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

/** Beside the room code while the cards are out: ask for a different word. */
function showNewWord() {
  const el = document.getElementById('wordBtn');
  const on = view?.phase === 'play' && view.stage === 'clues';
  el.hidden = !on;
  if (!on) return;
  el.textContent = view.skips ? `↻ ${view.skips}/${view.needed}` : '↻ Word';
  el.disabled = view.skipped;
  el.setAttribute('aria-label', `New word: ${view.skips} of ${view.needed} asked`);
  el.onclick = () => send('newword');
}

/** The room code in the title bar, on every screen of a room. Tap to copy it. */
function showRoom() {
  const el = document.getElementById('roomBtn');
  el.hidden = !view;
  showNewWord();
  if (!view) return;
  const code = view.code;
  el.textContent = `${code} ⧉`;
  el.setAttribute('aria-label', `Room ${code.split('').join(' ')}. Tap to copy the invite link`);
  el.onclick = () => copyInvite();
}
let jokeText = '';
let jokeFor = '';

let net = null;
let view = null;
let active = false;
let cardShown = true;
let lastCard = '';
let picked = null; // my choice on the vote screen, before it is locked in
let ballot = ''; // which round and vote `picked` belongs to
let shown = ''; // which screen is up, to keep the scroll position when it only updates
const draft = { name: '', code: '', guess: '' };
const opts = { cats: savedCats(), noWord: false, hideCategory: false, custom: [], minutes: 3 };

export function prefillCode(code) {
  draft.code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}
const inviteUrl = () => `${location.origin}${location.pathname}?room=${view.code}`;

const PROTOCOL = 10; // must match server/room.js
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
  showRoom();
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
  // Most drops mend within a second or two: only say something if this one does not.
  let warn = 0;
  n.on('connect', () => clearTimeout(warn));
  n.on('disconnect', () => (clearTimeout(warn), (warn = setTimeout(() => net === n && n.want && !n.connected && setStatus('Connection lost. Reconnecting...'), 2500))));
  n.on('connect_error', () => setStatus('Cannot reach the server. Retrying...'));
  n.on('state', (v) => {
    view = v;
    v.endsAt = Date.now() + (v.voteIn || 0);
    v.voteEndsAt = Date.now() + (v.voteLeft || 0);
    v.guessEndsAt = Date.now() + (v.guessLeft || 0);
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

/** Change this phone's screen straight away, and put it back if the server says no. */
function sendNow(event, payload, change, undo) {
  const before = view;
  change();
  render();
  net.emit(event, payload, (r) => {
    if (r?.ok) return;
    toast(r?.error || 'Something went wrong.');
    if (view === before) (undo(), render()); // a newer screen from the server wins
  });
}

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
    showRoom();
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
    btn('Copy invite link', { onclick: copyInvite }),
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
      : notice('Waiting for the host to deal the cards.')
  );
  if (typing) document.querySelector(`#app input[aria-label="${typing}"]`)?.focus();
}

/** Put text on the clipboard. The second way covers plain http (a phone on the home Wi-Fi), where the first is blocked. */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = h('textarea', { readonly: true, class: 'sr-only', value: text });
    document.body.append(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    return ok;
  }
}

async function copyCode(code) {
  toast((await copyText(code)) ? 'Room code copied.' : `Room code: ${code}`);
}

async function copyInvite() {
  const url = inviteUrl();
  toast((await copyText(url)) ? 'Invite link copied. Send it to your friends.' : url);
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
  const { endsAt } = v;
  const tick = () => {
    const s = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    clock.textContent = s ? `Vote opens in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Opening the vote...';
  };
  tick();
  const timer = setInterval(tick, 500);
  onLeave(() => clearInterval(timer));

  // The speaking order, in a line across the top. The group keeps track of the turns out loud.
  // Whose turn it is: the name is lit in the line, and only that player gets the "next" button.
  const n = v.turn;
  const speaker = v.order[n % v.order.length];
  const mine = speaker.id === v.you;
  const strip = h('ol', { class: 'turns', 'aria-label': 'Speaking order' }, v.order.map((p) =>
    h('li', { class: p === speaker ? 'now' : '' }, p.id === v.you ? 'You' : p.name)));
  const banner = h('p', { class: 'turn-banner' + (mine ? ' mine' : ''), role: 'status' }, mine ? 'Your turn: say one word' : `${speaker.name}'s turn`);
  const pass = () => sendNow('next', { turn: n }, () => (v.turn = n + 1), () => (v.turn = n));

  setMain(
    h(
      'div',
      { class: 'online-card' },
      strip,
      banner,
      ...title('Your card', 'Take turns giving one-word clues. The vote opens when the timer ends.'),
      clock,
      card,
      h('div', { class: 'jokecard' }, h('span', { class: 'wlabel' }, 'While you play'), h('p', null, jokeText)),
      mine ? btn('Done, next player', { kind: 'primary', onclick: pass }) : speaker.away ? btn(`${speaker.name} is away. Skip`, { onclick: pass }) : null,
      btn(v.asked ? `Waiting for others (${v.ready} of ${v.needed})` : `Vote now (${v.ready} of ${v.needed})`, { kind: mine ? '' : 'primary', disabled: v.asked, onclick: () => send('callvote') }),
      hostBack()
    )
  );
  strip.querySelector('.now')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  fitWord(word); // after the card is on the page, so it can be measured
}

/* ---------- vote, last guess, result ---------- */
/** The host can end a round early. It asks first, so a stray tap does not spoil the game. */
const hostBack = () => (view.isHost ? btn('Back to lobby', { onclick: () => window.confirm('End this round and go back to the lobby?') && send('lobby') }) : null);

function voteStage() {
  const v = view;
  const key = `${v.round}-${v.revote}`;
  if (key !== ballot) {
    ballot = key;
    picked = null;
  }
  const count = h('p', { class: 'hint center' }, `${v.voted} of ${v.players.length} have voted.`);
  const clock = h('p', { class: 'timer center', role: 'timer' });
  const tick = () => {
    const s = Math.max(0, Math.ceil((v.voteEndsAt - Date.now()) / 1000));
    clock.textContent = s ? `${s} seconds to vote` : 'Counting the votes...';
  };
  tick();
  const timer = setInterval(tick, 500);
  onLeave(() => clearInterval(timer));
  setMain(
    clock,
    ...(v.myVote
      ? [...title('Vote locked in', 'Waiting for the others.'), count]
      : [
          ...voteScreen({
            heading: v.revote ? 'It is a tie. Vote again' : 'Who is the impostor?',
            sub: v.revote ? 'Pick between the tied players. Another tie and the impostor wins.' : 'Nobody sees your choice.',
            options: v.options,
            selected: picked,
            onSelect: (id) => (picked = id),
            onVote: (id) => sendNow('vote', { id }, () => ((v.myVote = id), v.voted++), () => ((v.myVote = null), v.voted--)),
          }),
          count,
        ]),
    hostBack()
  );
}

function guessStage() {
  const v = view;
  const clock = h('p', { class: 'timer center', role: 'timer' });
  const tick = () => {
    const s = Math.max(0, Math.ceil((v.guessEndsAt - Date.now()) / 1000));
    clock.textContent = s ? `${s} seconds to guess` : 'Time is up...';
  };
  tick();
  const timer = setInterval(tick, 500);
  onLeave(() => clearInterval(timer));
  setMain(
    clock,
    ...(v.role === 'impostor'
      ? guessScreen({
          heading: 'Caught! One last guess',
          sub: 'Guess the secret word to steal the win.',
          draft: draft.guess,
          onDraft: (t) => (draft.guess = t),
          onSubmit: (text) => send('guess', { text }),
        })
      : [...title('The impostor was caught'), notice('Waiting for their one guess at the secret word.')]),
    hostBack()
  );
}

// The round whose result has had its drumroll, so a redraw does not start it again.
let drum = { key: '', until: 0 };

function doneStage() {
  draft.guess = '';
  const key = `${view.code}-${view.round}`;
  if (drum.key !== key) {
    drum = { key, until: Date.now() + 800 };
    sfx.drumroll(0.7);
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
      action: view.isHost
        ? btn('Back to lobby', { kind: 'primary', onclick: () => send('lobby') })
        : notice('Waiting for the host to go back to the lobby.'),
    })
  );
}

