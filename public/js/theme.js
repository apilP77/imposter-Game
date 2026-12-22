// Light / dark / follow the phone. The choice is remembered on this device.
export const THEMES = ['auto', 'light', 'dark'];
export const THEME_KEY = 'impostor-theme';

/** Any saved value that is not one of the three means "follow the phone". */
export const loadTheme = (raw) => (THEMES.includes(raw) ? raw : 'auto');
export const nextTheme = (t) => THEMES[(THEMES.indexOf(t) + 1) % THEMES.length];
export const themeLabel = (t) => `Theme: ${{ auto: 'Auto', light: 'Light', dark: 'Dark' }[t]}`;

const BAR = { light: '#f6ecd2', dark: '#46301f' }; // the phone's status bar colour

/** Show a theme now and remember it. */
export function applyTheme(t, save = true) {
  const root = document.documentElement;
  if (t === 'auto') delete root.dataset.theme;
  else root.dataset.theme = t;
  const scheme = t === 'auto' ? 'light dark' : t;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', scheme);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    const own = m.getAttribute('data-for'); // light or dark: the colour this tag stands for
    m.setAttribute('content', BAR[t === 'auto' ? own : t]);
    t === 'auto' ? m.setAttribute('media', `(prefers-color-scheme: ${own})`) : m.removeAttribute('media');
  });
  if (!save) return;
  try {
    localStorage.setItem(THEME_KEY, t);
  } catch {
    /* storage blocked: the choice lasts until the page is closed */
  }
}
