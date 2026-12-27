# Impostor

Party Circle: mobile-first party games (Impostor, Charades, Spin the Wheel). Impostor, a word-deduction game, has two modes: **Offline** (one shared phone) and **Online** (rooms, everyone on their own phone, voice chat elsewhere). No accounts, no install.

## Files

```
public/                static site (this alone is a complete Offline game)
  index.html
  css/style.css
  js/app.js            home screen, header, mode switch
  js/offline.js        offline mode (no backend)
  js/online.js         online client (loaded only when you pick Online)
  js/screens.js        speaking / voting / guess / result screens shared by both modes
  js/ui.js             DOM helpers, icons, avatars
  js/daily.js          today's themed word pack
  js/modes.js          Standard / Nepali mode
  js/charades*.js      Charades
  js/spin*.js          Spin the Wheel
  js/words-extra.js    words added by the daily content job (JSON)
  js/truth-logic.js    which Truth question comes next
  truth-dare.json      Truth question deck
  js/core.js           rules + randomness, shared by browser AND server
  js/words.js          word and hint lists: standard and Nepali categories
  js/net.js            WebSocket client: on/emit, auto-reconnect, auto-rejoin
  js/config.js         SERVER_URL (keep empty: same origin)
  _headers             security headers for the static files
  .well-known/         assetlinks.json for the Android app
server/
  worker.js            Cloudflare Worker + GameRoom Durable Object (one per room code)
  room.js              RoomCore: the room's protocol, limits and lifetime (plain JS, no Cloudflare)
  game.js              pure game rules and per-player views
wrangler.jsonc         Worker, static assets, Durable Object binding
test/                  node --test (randomness, content, room logic, charades, spin wheel)
scripts/               bots.mjs (fake players), smoke.mjs (live check of a running server)
```

## Run locally

Needs Node 20+.

```
npm install
npm run dev        # http://localhost:3000 (Cloudflare's local simulator, no account needed)
npm test
```

Open it on your phone via your computer's LAN address (for example `http://192.168.1.20:3000`). Offline mode also works by serving `public/` with any static server.

## Testing Online mode alone

- **Several tabs:** run `npm run dev`, open `http://localhost:3000` in two or three tabs (or one normal and one private window). Each tab is its own player, so give each a different name. Create a room in the first tab and join with the code (or the invite link) in the others.
- **Bots:** create a room in your browser, then in a second terminal run `node scripts/bots.mjs ROOMCODE 2` to add two fake players (Node 22+). They print the card they were dealt. Press Ctrl+C to remove them.
- **Live check:** `node scripts/smoke.mjs` runs a full scripted game (create, join, deal, refresh a player, host leaves) against the running server. Pass a URL to test a deployed copy.

## Deploy for free (Cloudflare Workers)

One Worker serves the files in `public/` (Workers Static Assets) and the game sockets. Each room is one SQLite-backed Durable Object, so there is no always-on server and nothing sleeps.

```
npm install
npx wrangler login      # opens a browser, once
npm run deploy          # prints https://impostor-game.<your-subdomain>.workers.dev
```

Then check `https://<your-url>/healthz` says `ok`. To use your own domain, add it under the Worker's Settings > Domains & Routes in the Cloudflare dashboard.
The Android app (`public/.well-known/assetlinks.json`) must match the address the app opens: if the URL changes, rebuild the app for it.

## How Online works on Cloudflare

- Each player holds one WebSocket to `/ws/<ROOMCODE>`. The Worker forwards it to the room's `GameRoom` object (`idFromName(code)`). The browser picks a random code when you press *Create a room*, and the room refuses it if the code is already in use (the browser then tries another).
- Messages are JSON `{"t":"event","d":{...},"i":ackId}`. Events are the same as before: `create`, `join`, `resume`, `start`, `again`, `lobby`, `leave` in; `state`, `closed`, `replaced`, `hello` out.
- Rooms use the WebSocket Hibernation API and keep their state in Durable Object storage, so an idle room costs nothing and survives restarts. Pings (`ping` / `pong`) are answered by the runtime without waking the room.
- A room is deleted after 3 hours, after 45 idle minutes, or when nobody has been connected for 30 minutes (a Durable Object alarm does this).

## Flow details

- **Offline:** enter names in seating order. Player 1 holds the card, taps **Next player**, and so on in order. After the last card the app shows who starts. Describing, talking and voting happen out loud, then **Reveal the impostor** shows the answer, with buttons to deal again or change settings.
- **Online invite:** the room code in the title bar and the lobby's **Copy invite link** button both copy the link (`/?room=ABCD`). Opening it goes straight to join with the code filled in.
- **Online round:** the host deals and every phone shows its own card (tap to hide or show). Players give clues and talk in their voice call. There is no timer: the speaker taps Done to pass the turn, the host taps Vote now to start the vote (and can count the votes if someone is away), a tie gets one revote, and a caught impostor gets one guess at the word.

## Word options (both modes)

- **Word and hint:** the group gets a secret word. The impostor is told their role and gets only a hint.
- **Standard or Nepali:** Standard has categories you can pick, including a themed pack that changes daily. Nepali plays all of its categories.
- **Mr. White mode:** the impostor gets no hint at all.
- **Category on the card:** shown or hidden.
- **Your own words:** the host adds up to 20 pairs. Online, the server cleans and limits them before use.

## Daily content

`.github/workflows/daily-content.yml` runs every day at 02:00 UTC (and from the Actions tab). It runs `scripts/generate-content.mjs`, then the tests, then opens a pull request with the counts. Nothing reaches players until you merge it and run `npm run deploy`.

One-time setup on GitHub:

1. Settings > Secrets and variables > Actions: add the secret `OPENROUTER_API_KEY` or `GEMINI_API_KEY`.
2. Settings > Actions > General: turn on **Allow GitHub Actions to create and approve pull requests**.
3. The workflow file must be on the default branch for the schedule to run.

Optional repository variables (defaults): `BATCH_WORDS` (100), `BATCH_NEPALI` (50), `BATCH_TRUTH` (100), `CAP_WORDS` (10000), `CAP_NEPALI` (5000), `CAP_QUESTIONS` (5000), `MODEL`.

## Sound and install

- **Sound:** short effects (button tap, card flip, your-turn chime with vibration, vote lock, result stamp) are generated in the browser with the Web Audio API, so there are no audio files. The footer has a **Sound: on/off** switch, remembered on the device. Phones that are on silent mode may mute web audio.
- **Install:** the app has a manifest, icons and a service worker. On Android/Chrome the footer shows **Install app**. On iPhone, tap Share, then Add to Home Screen (the footer button shows those steps). Installing needs HTTPS (localhost is fine for testing). Once installed or visited, the game shell is cached, so Offline mode opens without internet. Online mode still needs a connection.
- The screen is kept awake during a game where the browser supports it.
- When you change any file in `public/`, bump `CACHE` in `public/sw.js` so installed copies refresh.

## Effects and extras

- Cards deal in with a flip; the result screen reveals in stages (stamp, impostor card, word cards, then vote bars fill in); confetti for a group win, screen shake for an impostor win. All of it switches off under reduced-motion.
- "How to play" includes short tips for the group and the impostor.

## How the rules are enforced

- The impostor is chosen with `crypto.getRandomValues` (rejection sampling, no modulo bias), separately from the word and the speaking order. Tests check uniformity.
- A pair does not come back until the eligible ones have all been played.
- Online: the server holds roles and words and sends each client only its own card. Rooms use random 4-character codes, expire after 3 hours (or 45 minutes idle, or 30 minutes with nobody connected), and join/create/start are rate limited. All names and guesses are sanitised and length-limited, and the client only writes text with text nodes.
- A player who loses connection keeps the seat: the browser rejoins automatically with a private token, and a player can also rejoin by typing the same name while their seat shows as away.

## Limits (what a browser cannot fully secure)

1. **Screenshots and screen recording** cannot be blocked by a web page. The offline card hides when the finger lifts, the tab loses focus or visibility, or the phone rotates, but a second phone's camera or a recording started in advance can still capture the word. Online players can also screenshot their own word and share it.
2. **Offline mode is trust-based.** Roles live in JavaScript memory on the shared phone. Anyone with dev tools could read them. Only the hold-to-reveal flow protects them from casual peeking.
3. **Rejoin by name** is convenient but means anyone who knows an absent player's name and the room code can take that seat and see that player's word. Avoid it with strangers; the token rejoin (automatic on the same browser tab) is safe.
4. **Voice-call cheating:** the game cannot stop players from telling each other their words in the call.
5. **The impostor is told their role** on their own card. The server sends each player only their own role.
6. Text selection, long-press menu and drag are disabled on the card where browsers allow it, but this is best-effort.
7. Rate limits are best effort: per-connection and per-address limits live in each room (and the Worker) and reset when the room hibernates. Room state itself is persistent. There is no cap on the number of rooms.
8. Offline speaking order follows the seating rotation as requested (a random starting player, then around the table), so it is not a full shuffle. The impostor is picked independently, so their position is still uniform.
