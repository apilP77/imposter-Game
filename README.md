# Impostor

A mobile-first word-deduction party game. Two modes: **Offline** (one shared phone) and **Online** (rooms, everyone on their own phone, voice chat elsewhere). No accounts, no install.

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
  js/core.js           rules + randomness, shared by browser AND server
  js/words.js          5 categories, 16-18 word pairs each
  js/config.js         SERVER_URL for split hosting
server/
  index.js             Express + Socket.io, rate limits, security headers
  game.js              authoritative room logic and per-player views
test/                  node --test (randomness, content, full online game)
```

## Run locally

Needs Node 20+.

```
npm install
npm start          # http://localhost:3000
npm test
```

Open it on your phone via your computer's LAN address (for example `http://192.168.1.20:3000`). Offline mode also works by serving `public/` with any static server.

## Testing Online mode alone

- **Several tabs:** run `npm start`, open `http://localhost:3000` in two or three tabs (or one normal and one private window). Each tab is its own player, so give each a different name. Create a room in the first tab and join with the code (or the invite link) in the others.
- **Bots:** create a room in your browser, then in a second terminal run `node scripts/bots.mjs ROOMCODE 2` to add two fake players. They print the card they were dealt. Press Ctrl+C to remove them.
- **Your phone:** with the PC and phone on the same Wi-Fi, open `http://YOUR-PC-IP:3000` on the phone (`ipconfig` shows the IP). If it does not load, allow Node.js through Windows Firewall.

## Deploy for free

Offline mode is static; Online mode needs a long-running Node server because Socket.io keeps connections open. Vercel, Netlify and Firebase Hosting serve static files and short functions, so they can host Offline mode but **cannot run the Online server**.

1. **Everything on one host (simplest):** push this folder to GitHub, create a *Web Service* on Render (or Railway / Fly.io), build command `npm install`, start command `npm start`. Set `TRUST_PROXY=1` so rate limits see real client IPs. Free tiers may sleep when idle and restart, which ends open rooms. That is fine for party use.
2. **Split hosting:** deploy the `public/` folder to Netlify or Vercel (publish directory `public`, no build). Deploy the server as above, then set `SERVER_URL` in `public/js/config.js` to the server's URL and set the server env var `ALLOWED_ORIGIN` to your static site's URL. Without a server, Online shows a friendly message and Offline still works.

## Flow details

- **Offline:** enter names in seating order. Player 1 holds the card, taps **Next player**, and so on in order. After the last card the app shows who starts and a **Start a new game** button. The phone is only passed around for the cards. Describing, talking and voting all happen out loud.
- **Online invite:** the lobby has a **Share invite link** button (`/?room=ABCD`). Opening it goes straight to join with the code filled in.
- **Online is cards only:** the host deals, every phone shows its own card (role, category and word; tap to hide or show). After that the app does nothing else. Players take turns, argue and vote out loud in their voice call. The host can press **New round** (new impostor and words) or **Back to lobby**.

## Word options (both modes)

- **One-word clues:** players take turns giving one word that hints at their secret word.
- **Mr. White mode:** the impostor's card has no word at all (they still know they are the impostor).
- **Word difficulty:** Mixed, Easy (clearly different words) or Hard (very similar words). Pairs marked with `!` in `public/js/words.js` are hard.
- **More packs:** 17 categories, including countries and cities, music, school, fruits and vegetables, health and body, festivals.
- **Your own words:** the host adds up to 20 pairs. Online, the server cleans and limits them before use.

## Sound and install

- **Sound:** short effects (button tap, card flip, your-turn chime with vibration, vote lock, result stamp) are generated in the browser with the Web Audio API, so there are no audio files. The footer has a **Sound: on/off** switch, remembered on the device. Phones that are on silent mode may mute web audio.
- **Install:** the app has a manifest, icons and a service worker. On Android/Chrome the footer shows **Install app**. On iPhone, tap Share, then Add to Home Screen (the footer button shows those steps). Installing needs HTTPS (localhost is fine for testing). Once installed or visited, the game shell is cached, so Offline mode opens without internet. Online mode still needs a connection.
- The screen is kept awake during a game where the browser supports it.
- When you change any file in `public/`, bump `CACHE` in `public/sw.js` so installed copies refresh.

## Effects and extras

- Cards deal in with a flip; the result screen reveals in stages (stamp, impostor card, word cards, then vote bars fill in); confetti for a group win, screen shake for an impostor win. All of it switches off under reduced-motion.
- "How to play" includes short tips for the group and the impostor.

## How the rules are enforced

- The impostor is chosen with `crypto.getRandomValues` (rejection sampling, no modulo bias). The speaking order is a separate Fisher-Yates shuffle, and the word side (which word the group gets) is a third separate draw. Tests check uniformity.
- The same pair is never picked twice in a row for a group.
- Online: the server holds roles and words and sends each client only its own card. Rooms use random 4-character codes, expire after 3 hours (or 45 minutes idle), and join/create/vote/guess are rate limited. All names and guesses are sanitised and length-limited, and the client only writes text with text nodes.
- A player who loses connection keeps the seat: the browser rejoins automatically with a private token, and a player can also rejoin by typing the same name while their seat shows as away.

## Limits (what a browser cannot fully secure)

1. **Screenshots and screen recording** cannot be blocked by a web page. The offline card hides when the finger lifts, the tab loses focus or visibility, or the phone rotates, but a second phone's camera or a recording started in advance can still capture the word. Online players can also screenshot their own word and share it.
2. **Offline mode is trust-based.** Roles live in JavaScript memory on the shared phone. Anyone with dev tools could read them. Only the hold-to-reveal flow protects them from casual peeking.
3. **Rejoin by name** is convenient but means anyone who knows an absent player's name and the room code can take that seat and see that player's word. Avoid it with strangers; the token rejoin (automatic on the same browser tab) is safe.
4. **Voice-call cheating:** the game cannot stop players from telling each other their words in the call.
5. **The impostor is told their role** on their own card (they still get a different word, not the group's). The server sends each player only their own role.
6. Text selection, long-press menu and drag are disabled on the card where browsers allow it, but this is best-effort.
7. Rate limits and room state are in memory on one server instance. A restart ends all rooms, and running several instances would need a shared store (for example Redis).
8. Offline speaking order follows the seating rotation as requested (a random starting player, then around the table), so it is not a full shuffle. The impostor is picked independently, so their position is still uniform.
