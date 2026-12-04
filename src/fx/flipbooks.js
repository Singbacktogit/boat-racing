import { PALETTE } from '../palette.js';
import { defineFlipbook } from '../gfx/atlas.js';

// Particle flipbooks (64 px frames), drawn near-white so a particle's colour can tint them. Registered for the
// particle pass to sample; frame i of <name> is <name>_i.
const { sky, sand, foam } = PALETTE;

function seeded(seed) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}
function blob(g, x, y, r, color, a) {
  const grd = g.createRadialGradient(x, y, 0, x, y, r);
  grd.addColorStop(0, color); grd.addColorStop(0.6, color); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.globalAlpha = a; g.fillStyle = grd;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.globalAlpha = 1;
}

// Droplets thrown up and out, thinning as they fly.
defineFlipbook('spray', {
  frames: 6, w: 64, h: 64,
  draw(g, w, h, i) {
    const t = i / 5, R = seeded(7);
    for (let k = 0; k < 9; k++) {
      const a = -Math.PI / 2 + (R() - 0.5) * 2.2, d = 6 + t * (16 + R() * 12);
      blob(g, w / 2 + Math.cos(a) * d, h * 0.7 + Math.sin(a) * d + t * t * 10, (5 - t * 3) * (0.7 + R() * 0.6), foam, 1 - t * 0.7);
    }
  },
});

// A crown ring that widens and breaks up, with a few drops above it.
defineFlipbook('splash', {
  frames: 6, w: 64, h: 64,
  draw(g, w, h, i) {
    const t = i / 5, r = 8 + t * 20;
    g.globalAlpha = 1 - t * 0.8;
    g.strokeStyle = foam; g.lineWidth = 7 - t * 5;
    g.beginPath(); g.ellipse(w / 2, h * 0.68, r, r * 0.4, 0, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = sky[100]; g.lineWidth = 2;
    g.beginPath(); g.ellipse(w / 2, h * 0.68, r * 0.8, r * 0.3, 0, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 1;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      blob(g, w / 2 + Math.cos(a) * r, h * 0.68 + Math.sin(a) * r * 0.4 - Math.sin(t * Math.PI) * 18, 3.5, foam, 1 - t);
    }
  },
});

// A cluster of bubbles that pop one by one.
defineFlipbook('foam', {
  frames: 6, w: 64, h: 64,
  draw(g, w, h, i) {
    const R = seeded(19);
    for (let k = 0; k < 11; k++) {
      const x = 12 + R() * 40, y = 14 + R() * 36, r = 4 + R() * 7, popAt = R() * 6;
      if (popAt < i) continue;
      g.globalAlpha = 0.35; g.fillStyle = foam;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1; g.strokeStyle = foam; g.lineWidth = 2; g.stroke();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x - r * 0.35, y - r * 0.35, r * 0.22, 0, Math.PI * 2); g.fill();
    }
  },
});

// A four-point star that flares and turns.
defineFlipbook('sparkle', {
  frames: 6, w: 64, h: 64,
  draw(g, w, h, i) {
    const t = i / 5, s = Math.sin(Math.PI * (0.15 + t * 0.7)), r = 28 * s;
    blob(g, w / 2, h / 2, 12 * s + 4, sand[100], 0.8);
    g.save(); g.translate(w / 2, h / 2); g.rotate(t * 0.8);
    g.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4, q = k % 2 ? r * 0.18 : r;
      g.lineTo(Math.sin(a) * q, -Math.cos(a) * q);
    }
    g.closePath(); g.fillStyle = '#fff'; g.fill();
    g.restore();
  },
});
