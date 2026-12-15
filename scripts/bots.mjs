// Test helper: joins fake players to a room so you can try Online mode alone.
// Usage: node scripts/bots.mjs ROOMCODE [howMany=2] [serverUrl=http://localhost:3000]
// The bots sit in the room and print the card they were dealt. Press Ctrl+C to remove them.
import { io } from 'socket.io-client';

const [code, count = '2', url = 'http://localhost:3000'] = process.argv.slice(2);
if (!code) {
  console.log('Usage: node scripts/bots.mjs ROOMCODE [howMany=2] [serverUrl]');
  process.exit(1);
}
const NAMES = ['Bot Ava', 'Bot Ben', 'Bot Cy', 'Bot Dee', 'Bot Eli', 'Bot Fay', 'Bot Gus', 'Bot Ivy'];

for (let i = 0; i < Math.min(Number(count) || 2, NAMES.length); i++) {
  const name = NAMES[i];
  const s = io(url, { transports: ['websocket'] });
  let last = '';
  s.on('connect', () =>
    s.emit('join', { code, name }, (r) => {
      if (!r?.ok) return console.log(`${name}: could not join (${r?.error})`);
      console.log(`${name} joined room ${code}`);
    })
  );
  s.on('state', (v) => {
    if (v.phase !== 'play') return (last = '');
    const card = `${v.role} | ${v.category} | ${v.word || '(no word)'}`;
    if (card !== last) console.log(`${name} card: ${card}`);
    last = card;
  });
  s.on('closed', () => process.exit(0));
}
