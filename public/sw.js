// Caches the app shell so the game (especially Offline mode) opens instantly and works without internet.
// Online mode still needs the network: WebSocket traffic (/ws/*) is never cached.
const CACHE = 'impostor-v156';
const SHELL = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/app.js', 'js/ui.js', 'js/screens.js', 'js/offline.js', 'js/online.js', 'js/net.js', 'js/core.js', 'js/words.js', 'js/config.js', 'js/sound.js', 'js/confetti.js', 'js/jokes.js', 'js/spin.js', 'js/spin-logic.js', 'js/truth-logic.js', 'truth-dare.json', 'js/words-extra.js', 'js/charades.js', 'js/charades-logic.js', 'js/charade-words.js', 'js/daily.js', 'pieces/kl.svg', 'pieces/kd.svg', 'pieces/ql.svg', 'pieces/qd.svg', 'pieces/rl.svg', 'pieces/rd.svg', 'pieces/bl.svg', 'pieces/bd.svg', 'pieces/nl.svg', 'pieces/nd.svg', 'pieces/pl.svg', 'pieces/pd.svg', 'js/chess.js', 'js/chess-logic.js', 'js/modes.js', 'js/theme.js', 'js/theme-boot.js',
  'fonts/fraunces-latin.woff2', 'fonts/fraunces-latin-ext.woff2', 'fonts/nunito-latin.woff2', 'fonts/nunito-latin-ext.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.pathname.startsWith('/ws/')) return;
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin) return;
  // Network first, so updates show up. On a slow connection give up after 2.5 seconds and use the saved copy,
  // so the game still opens quickly. The download carries on and refreshes the saved copy.
  e.respondWith(
    (async () => {
      const download = fetch(req).then((res) => {
        if (res.ok || res.type === 'opaque') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      });
      download.catch(() => {});
      try {
        return await Promise.race([download, new Promise((_, no) => setTimeout(no, 2500))]);
      } catch {
        const hit = await caches.match(req);
        if (hit) return hit;
        if (req.mode === 'navigate') return (await caches.match('index.html')) || Response.error();
        return download.catch(() => Response.error());
      }
    })()
  );
});
