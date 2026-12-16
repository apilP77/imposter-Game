// Paper confetti in the game's palette. Visual only; uses crypto-backed randomness like everything else.
import { randInt } from './core.js';

const rnd = () => randInt(1_000_000) / 1_000_000;
const COLORS = ['#e3a72f', '#a8321f', '#2f6b3a', '#fffaf0', '#476a8c'];

export function confetti(palette = COLORS) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cv = document.createElement('canvas');
  cv.className = 'confetti';
  cv.width = innerWidth * dpr;
  cv.height = innerHeight * dpr;
  document.body.append(cv);
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  const bits = Array.from({ length: 130 }, () => ({
    x: rnd() * innerWidth, y: -20 - rnd() * 260, w: 8 + rnd() * 8, h: 5 + rnd() * 5,
    vx: (rnd() - 0.5) * 3, vy: 2 + rnd() * 3.5, r: rnd() * 6.28, vr: (rnd() - 0.5) * 0.3, c: palette[randInt(palette.length)],
  }));
  const t0 = performance.now();
  (function frame(now) {
    g.clearRect(0, 0, innerWidth, innerHeight);
    let alive = false;
    for (const b of bits) {
      b.x += b.vx; b.y += b.vy; b.vy += 0.03; b.r += b.vr;
      if (b.y < innerHeight + 20) alive = true;
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.r);
      g.fillStyle = b.c;
      g.strokeStyle = '#2b1a10';
      g.lineWidth = 1.5;
      g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      g.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h);
      g.restore();
    }
    if (alive && now - t0 < 5000) requestAnimationFrame(frame);
    else cv.remove();
  })(t0);
}
