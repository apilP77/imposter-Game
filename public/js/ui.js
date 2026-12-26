// Tiny DOM helpers. Text is always inserted with text nodes (never innerHTML), so user input cannot inject markup.
// The only innerHTML use is for the static icon strings below.

const svg = (inner) =>
  `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;

export const icons = {
  grip: svg('<path d="M18 12h.01M30 12h.01M18 24h.01M30 24h.01M18 36h.01M30 36h.01" stroke-width="6"/>'),
  logo: svg('<g transform="rotate(-6 24 24)"><rect x="9" y="3" width="30" height="42" rx="7"/><path d="M17.500 14.500a6.500 6.500 0 1 1 9.800 5.600c-2 1.200-3.300 2.300-3.300 4.400"/><circle cx="17.500" cy="35.500" r="4.600"/><circle cx="30.500" cy="35.500" r="4.600"/><circle cx="19.300" cy="36" r="1.700" fill="currentColor" stroke="none"/><circle cx="32.300" cy="36" r="1.700" fill="currentColor" stroke="none"/></g>'),
  headset: svg('<path d="M8 29v-5a16 16 0 0 1 32 0v5"/><rect x="6" y="27" width="9" height="13" rx="3.5"/><rect x="33" y="27" width="9" height="13" rx="3.5"/><path d="M37.5 40c0 4-4 5-9 5H25"/>'),
  spark: svg('<path d="M24 4c1.5 11 5 17 16 20-11 3-14.500 9-16 20-1.500-11-5-17-16-20 11-3 14.500-9 16-20z"/>'),
  mask: svg('<path d="M5 15c6-4 12-4 19 0 7-4 13-4 19 0 0 11-4 19-12 19-4 0-5-3-7-5-2 2-3 5-7 5-8 0-12-8-12-19z"/><circle cx="16" cy="23" r="2.6"/><circle cx="32" cy="23" r="2.6"/>'),
  shield: svg('<path d="M24 5l15 5v12c0 9-6 16-15 20C15 38 9 31 9 22V10z"/><path d="M16.500 23.500l5 5 10-11"/>'),
  wheel: svg('<circle cx="24" cy="26" r="16"/><path d="M24 26V10M24 26l13.900 8M24 26l-13.900 8"/><path d="M24 3l-4 6h8z"/>'),
  phone: svg('<rect x="13" y="4" width="22" height="40" rx="5"/><path d="M21 38h6"/>'),
};

/** Home illustration: a fanned hand of three cards, the front one showing a masked face. Colours come from CSS classes. */
export const heroArt = `<svg class="hero-svg" viewBox="0 0 240 156" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
  <g transform="rotate(-17 120 80) translate(-34 4)"><rect class="a-ink" x="81" y="26" width="78" height="104" rx="12"/><rect class="a-cream" x="81" y="20" width="78" height="104" rx="12"/><path class="a-line" d="M96 40h24M96 52h40"/></g>
  <g transform="rotate(15 120 80) translate(36 6)"><rect class="a-ink" x="81" y="26" width="78" height="104" rx="12"/><rect class="a-red" x="81" y="20" width="78" height="104" rx="12"/><path class="a-line" d="M95 42l50 62M145 42l-50 62"/></g>
  <g transform="rotate(-3 120 80)"><rect class="a-ink" x="81" y="26" width="78" height="104" rx="12"/><rect class="a-gold" x="81" y="20" width="78" height="104" rx="12"/>
    <circle class="a-cream" cx="120" cy="58" r="24"/><path class="a-inkfill" d="M97 52q23-9 46 0 2 12-9 14-8 1-14-6-6 7-14 6-11-2-9-14z"/><circle class="a-cream" cx="108" cy="58" r="2.500"/><circle class="a-cream" cx="132" cy="58" r="2.500"/>
    <path class="a-line" d="M111 73q9 6 18 0"/><path class="a-line" d="M113 97a8 8 0 1 1 11 7c-3 1.500-4 3-4 6"/><path class="a-line" d="M120 117v1"/></g>
</svg>`;

export const COLORS = [
  '#a8412c', '#3f7a4a', '#476a8c', '#8a4f6b', '#2f7a7a', '#b8662a',
  '#6f6f24', '#7a5230', '#9c3b57', '#2f5d50', '#8c6a1a', '#5a6b7a',
];

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v; // static icons only
    else if (k === 'value') el.value = v;
    else if (k === 'disabled') el.disabled = true;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  const add = (kid) => {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) return kid.forEach(add);
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  };
  kids.forEach(add);
  return el;
}

export function avatar(player, big = false) {
  const el = h('span', { class: 'av' + (big ? ' big' : ''), 'aria-hidden': 'true' }, [...String(player.name || '?')][0]?.toUpperCase() || '?');
  el.style.setProperty('--c', COLORS[(player.color ?? 0) % COLORS.length]);
  return el;
}

let leaves = []; // cleanup for the screen that is currently showing
let pending = []; // cleanup registered while the NEXT screen is being built
/** Register cleanup for the screen being built; it runs when a later screen replaces it. */
export function onLeave(fn) {
  pending.push(fn);
}

let shownName = null;
export function setMain(...nodes) {
  leaves.forEach((f) => {
    try {
      f();
    } catch {
      /* ignore */
    }
  });
  leaves = pending; // cleanup registered while building these nodes now belongs to this screen
  pending = [];
  document.body.classList.remove('holding');
  document.body.classList.add('playing'); // the home screen takes it off again
  const top = document.querySelector('#app .screen')?.scrollTop || 0;
  const screen = h('section', { class: 'screen' }, ...nodes);
  // Slide in only for a different screen, not when the same one redraws (a player joined, a name was added).
  const name = screen.querySelector('h1, .stamp')?.textContent || '';
  if (name !== shownName) screen.classList.add('enter');
  shownName = name;
  document.getElementById('app').replaceChildren(screen);
  window.scrollTo(0, 0);
  if (!screen.classList.contains('enter')) screen.scrollTop = top; // a redraw stays where you were
}

let toastTimer;
export function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 3500);
}
