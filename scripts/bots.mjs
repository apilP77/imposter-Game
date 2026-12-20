// Test helper: joins fake players to a room so you can try Online mode alone. Needs Node 22+ (built-in WebSocket).
// Usage: node scripts/bots.mjs ROOMCODE [howMany=2] [serverUrl=http://localhost:8787]
// The bots sit in the room and print the card they were dealt. Press Ctrl+C to remove them.
const [code, count = '2', url = 'http://localhost:8787'] = process.argv.slice(2);
if (!code) {
  console.log('Usage: node scripts/bots.mjs ROOMCODE [howMany=2] [serverUrl]');
  process.exit(1);
}
const NAMES = ['Bot Ava', 'Bot Ben', 'Bot Cy', 'Bot Dee', 'Bot Eli', 'Bot Fay', 'Bot Gus', 'Bot Ivy'];

for (let i = 0; i < Math.min(Number(count) || 2, NAMES.length); i++) {
  const name = NAMES[i];
  const s = new WebSocket(`${url.replace(/^http/, 'ws')}/ws/${code.toUpperCase()}`);
  let last = '';
  s.onopen = () => s.send(JSON.stringify({ t: 'join', d: { code, name }, i: 1 }));
  s.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'ack') return console.log(m.d.ok ? `${name} joined room ${code}` : `${name}: could not join (${m.d.error})`);
    if (m.t === 'closed') process.exit(0);
    if (m.t !== 'state') return;
    const v = m.d;
    if (v.phase !== 'play') return (last = '');
    const card = `${v.role || 'role hidden'} | ${v.category || 'category hidden'} | ${v.word || '(no word)'}`;
    if (card !== last) console.log(`${name} card: ${card}`);
    last = card;
  };
  setInterval(() => s.readyState === 1 && s.send('ping'), 20_000).unref();
}
