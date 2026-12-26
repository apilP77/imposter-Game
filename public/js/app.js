import { h, setMain, icons, toast, heroArt } from './ui.js';
import { title } from './screens.js';
import * as offline from './offline.js';
import { startSpin } from './spin.js';
import * as charades from './charades.js';
import { startChess, chess, chessIcon } from './chess.js';
import { sfx, isMuted, setMuted } from './sound.js';
import { THEME_KEY, loadTheme, nextTheme, themeLabel, applyTheme } from './theme.js';
import { homeQuip } from './jokes.js';

let mode = null; // 'offline' | 'online' | 'spin' | 'charades' | 'chess' | null
let online = null; // lazy-loaded so Offline mode needs nothing else

document.getElementById('logo').innerHTML = icons.logo;

/* ---- sound: a soft tap on every button, plus a mute switch ---- */
document.addEventListener('click', (e) => e.target.closest('.btn, .row.pick, .chip, .choice') && sfx.tap(), true);
const soundBtn = document.getElementById('soundBtn');
const showSound = () => {
  soundBtn.textContent = isMuted() ? 'Sound: off' : 'Sound: on';
  soundBtn.setAttribute('aria-pressed', String(!isMuted()));
};
soundBtn.addEventListener('click', () => (setMuted(!isMuted()), showSound()));
showSound();

/* ---- light, dark or follow the phone ---- */
const themeBtn = document.getElementById('themeBtn');
let theme = 'auto';
try {
  theme = loadTheme(localStorage.getItem(THEME_KEY));
} catch {
  /* storage blocked: follow the phone */
}
const showTheme = () => (themeBtn.textContent = themeLabel(theme));
themeBtn.addEventListener('click', () => (applyTheme((theme = nextTheme(theme))), showTheme()));
applyTheme(theme, false);
showTheme();

/* ---- install to home screen ---- */
let installEvent = null;
const installBtn = document.getElementById('installBtn');
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  installBtn.hidden = false;
});
window.addEventListener('appinstalled', () => (installBtn.hidden = true));
if (isIOS && !standalone) installBtn.hidden = false; // iOS has no install prompt: show the steps instead
installBtn.addEventListener('click', async () => {
  if (installEvent) {
    installEvent.prompt();
    await installEvent.userChoice;
    installEvent = null;
    installBtn.hidden = true;
  } else {
    toast('In Safari, tap the Share button, then "Add to Home Screen".');
  }
});
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---- keep the screen awake during a game ---- */
let wake = null;
async function keepAwake() {
  try {
    if (mode && !wake && document.visibilityState === 'visible') {
      wake = await navigator.wakeLock?.request('screen');
      wake?.addEventListener('release', () => (wake = null));
    }
  } catch {
    /* not supported or denied */
  }
}
document.addEventListener('visibilitychange', keepAwake);

const how = document.getElementById('how');
document.getElementById('howClose').addEventListener('click', () => how.close());
how.addEventListener('click', (e) => e.target === how && how.close());

function busy() {
  if (mode === 'charades') return charades.inProgress;
  if (mode === 'chess') return chess.inProgress;
  return mode === 'offline' ? offline.inProgress : mode === 'online' && online?.inProgress();
}

/** The title bar says which game you are in. */
function brand(name) {
  document.querySelector('.brand b').textContent = name;
  document.title = name === 'Party Circle' ? homeTitle : `${name} | Party Circle`;
}
const homeTitle = document.title;

function home(force = false) {
  if (!force && busy() && !window.confirm('Leave this game and go back to Home?')) return;
  online?.leaveOnline();
  mode = null;
  brand('Party Circle');
  wake?.release();
  setMain(
    h(
      'div',
      { class: 'hero' },
      h('div', { class: 'hero-art' }, h('span', { class: 'spark s1', html: icons.spark }), h('span', { class: 'spark s2', html: icons.spark }), h('span', { class: 'spark s3', html: icons.spark }), h('div', { class: 'hero-illustration', html: heroArt })),
      h('h1', { tabindex: '-1' }, 'Game night starts here'),
      h('p', { class: 'lead' }, 'Party games to play with friends, on one phone or many.'),
      h('div', { class: 'pills' }, h('span', null, 'Better with friends'), h('span', null, 'Free, no sign-up'))
    ),
    h('h2', { class: 'section' }, 'Pick a game'),
    h(
      'div',
      { class: 'stack' },
      choice(icons.mask, 'Impostor', 'One player only gets a hint. Find them. Online or offline.', impostorMenu),
      choice(icons.phone, 'Charades', 'Phone on your forehead. Friends act, you guess before time runs out.', () => {
        mode = 'charades';
        brand('Charades');
        keepAwake();
        charades.startCharades();
      }),
      choice(icons.wheel, 'Spin the Wheel', 'Add names, spin, and whoever it lands on answers a Truth.', () => {
        mode = 'spin';
        brand('Spin the Wheel');
        keepAwake();
        startSpin();
      }),
      choice(chessIcon, 'Chess', 'Two friends, one phone. Sit across the table and play.', () => {
        mode = 'chess';
        brand('Chess');
        keepAwake();
        startChess();
      })
    )
  );
  document.body.classList.remove('playing'); // only the home screen scrolls like a page
}

/** The Impostor game's own front page: choose one shared phone or everyone's own. */
function impostorMenu() {
  brand('Impostor');
  import('./online.js').catch(() => {}); // ready before "Online" is tapped
  setMain(
    h(
      'div',
      { class: 'hero' },
      h('h1', { tabindex: '-1' }, 'Impostor'),
      h('p', { class: 'lead' }, 'Everyone gets the same secret word, except one player. Give one-word clues, then find the impostor.'),
      h('p', { class: 'quip' }, homeQuip()),
      h('div', { class: 'pills' }, h('span', null, '3 to 12 players'), h('span', null, 'About 10 minutes'))
    ),
    h('h2', { class: 'section' }, 'Choose how to play'),
    h(
      'div',
      { class: 'stack' },
      choice(icons.phone, 'Offline', 'One shared phone, passed around the room.', () => {
        mode = 'offline';
        brand('Impostor');
        keepAwake();
        offline.startOffline();
      }),
      choice(icons.headset, 'Online', 'Everyone on their own phone, talking in a call.', openOnline)
    ),
    h('button', { class: 'btn', type: 'button', onclick: () => (how.showModal(), (how.scrollTop = 0)) }, 'How to play'),
    h('button', { class: 'btn', type: 'button', onclick: () => home(true) }, 'All games')
  );
}

async function openOnline() {
  mode = 'online';
  brand('Impostor');
  keepAwake();
  online ||= await import('./online.js');
  online.startOnline(() => home(true));
}

function choice(icon, name, text, onclick) {
  return h(
    'button',
    { class: 'choice', type: 'button', onclick },
    h('span', { class: 'ico', html: icon }),
    h('span', { class: 'grow' }, h('span', { class: 'choice-name' }, name), h('span', { class: 'choice-text' }, text))
  );
}

document.getElementById('homeBtn').addEventListener('click', () => home());
function hasSavedRoom() {
  try {
    return !!sessionStorage.getItem('impostor-session');
  } catch {
    return false;
  }
}
const invite = new URLSearchParams(location.search).get('room');
if (invite) {
  // An invite link goes straight to the online join screen with the code filled in.
  home(true);
  import('./online.js').then((m) => {
    online = m;
    m.prefillCode(invite);
    openOnline();
  });
} else if (hasSavedRoom()) {
  // A refresh in the middle of an online game goes straight back to it (the server keeps the seat).
  home(true);
  openOnline();
} else home(true);
