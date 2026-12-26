// Sound effects synthesised with the Web Audio API: no audio files to download. Can be muted (remembered on this device).
const AC = window.AudioContext || window.webkitAudioContext;
let ctx = null;
let muted = false;
try {
  muted = localStorage.getItem('impostor-muted') === '1';
} catch {
  /* storage blocked: stay unmuted */
}

function audio() {
  if (!AC || muted) return null;
  ctx ||= new AC();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, { type = 'sine', vol = 0.15, at = 0, slide = 0 } = {}) {
  const c = audio();
  if (!c) return;
  const t = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, vol, at = 0, cutoff = 1500) {
  const c = audio();
  if (!c) return;
  const n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const data = buf.getChannelData(0);
  const rnd = new Uint8Array(n);
  crypto.getRandomValues(rnd);
  for (let i = 0; i < n; i++) data[i] = (rnd[i] / 127.5 - 1) * (1 - i / n);
  const src = c.createBufferSource();
  const f = c.createBiquadFilter();
  const g = c.createGain();
  f.type = 'lowpass';
  f.frequency.value = cutoff;
  g.gain.value = vol;
  src.buffer = buf;
  src.connect(f).connect(g).connect(c.destination);
  src.start(c.currentTime + at);
}

const buzz = (ms) => navigator.vibrate?.(ms);

export const sfx = {
  // About two seconds of quickening, rising taps.
  drumroll(len = 2) {
    for (let at = 0, gap = 0.11; at < len; at += gap, gap = Math.max(0.04, gap * 0.95)) noise(0.05, 0.08 + at * 0.06, at, 700);
  },
  // Countdown beep, higher for the last three seconds.
  beep: (last) => tone(last ? 1320 : 880, 0.14, { type: 'square', vol: 0.09 }),
  tick: () => tone(1100, 0.035, { type: 'triangle', vol: 0.05 }),
  ding: () => (tone(988, 0.5, { vol: 0.12 }), tone(1319, 0.7, { vol: 0.09, at: 0.09 })),
  tap: () => tone(520, 0.06, { type: 'square', vol: 0.04 }),
  // Chess: a wooden knock for a move, a double knock for a capture.
  wood: () => (noise(0.07, 0.35, 0, 900), tone(180, 0.08, { type: 'triangle', vol: 0.18, slide: -60 })),
  capture: () => (noise(0.09, 0.45, 0, 1400), noise(0.07, 0.3, 0.09, 800), tone(140, 0.12, { type: 'triangle', vol: 0.2, slide: -50 }), buzz(25)),
  flipUp: () => (noise(0.12, 0.12, 0, 3000), tone(300, 0.12, { type: 'triangle', vol: 0.08, slide: 400 })),
  flipDown: () => (noise(0.1, 0.1, 0, 2000), tone(600, 0.1, { type: 'triangle', vol: 0.06, slide: -350 })),
  turn: () => (tone(660, 0.18, { vol: 0.14 }), tone(880, 0.28, { vol: 0.14, at: 0.14 }), buzz([120, 60, 120])),
  lock: () => (tone(190, 0.16, { type: 'triangle', vol: 0.2, slide: -70 }), buzz(30)),
  stamp(winner) {
    tone(95, 0.35, { type: 'sawtooth', vol: 0.22, slide: -55, at: 0.08 });
    noise(0.18, 0.28, 0.08, 900);
    buzz(80);
    const notes = winner === 'group' ? [523, 659, 784, 1047] : [392, 330, 277, 233];
    notes.forEach((f, i) => tone(f, 0.22, { type: winner === 'group' ? 'triangle' : 'sawtooth', vol: winner === 'group' ? 0.13 : 0.07, at: 0.45 + i * 0.13 }));
  },
};

export const isMuted = () => muted;
export function setMuted(v) {
  muted = v;
  try {
    localStorage.setItem('impostor-muted', v ? '1' : '0');
  } catch {
    /* ignore */
  }
  if (!v) sfx.tap();
}
