import { PALETTE } from '../palette.js';
import { defineFlipbook } from '../gfx/atlas.js';

// Particle flipbooks (64 px frames), drawn near-white so a particle's colour can tint them. Frame i of <name> is
// <name>_i. A point sprite turns and shows only the circle inscribed in its frame (fading from radius 27 to 32),
// so every drawing stays inside radius 27 around the centre.
const { sky, sand, ink, foam } = PALETTE;
const C = 32;

function seeded(seed) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}
function blob(g, x, y, r, color, a) {
  const grd = g.createRadialGradient(x, y, 0, x, y, r);
  grd.addColorStop(0, color); grd.addColorStop(0.55, color); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.globalAlpha = a; g.fillStyle = grd;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.globalAlpha = 1;
}

// The plain soft dot: alpha = smoothstep(0.5, 0.15, d) over the frame radius.
defineFlipbook('dot', {
  frames: 1, w: 64, h: 64,
  draw(g) {
    const grd = g.createRadialGradient(C, C, 0, C, C, C);
    for (let s = 0; s <= 1.0001; s += 0.125) {
      const x = Math.min(1, Math.max(0, (0.5 - s * 0.5) / 0.35));
      grd.addColorStop(s, `rgba(255,255,255,${(x * x * (3 - 2 * x)).toFixed(3)})`);
    }
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  },
});

// A soft mist that swells and thins, with droplets scattered out of it at uneven distances (an even ring reads as
// a string of beads in a wake).
defineFlipbook('spray', {
  frames: 6, w: 64, h: 64,
  draw(g, w, h, i) {
    const t = i / 5, R = seeded(7);
    blob(g, C, C, 12 + t * 7, foam, 0.9 - t * 0.6);
    for (let k = 0; k < 9; k++) {
      const a = R() * Math.PI * 2, d = t * (4 + R() * 17);
      blob(g, C + Math.cos(a) * d, C + Math.sin(a) * d, (4.5 - t * 2.5) * (0.7 + R() * 0.6), foam, 1 - t * 0.7);
    }
  },
});

// A crown ring seen from above and behind: it widens, thins and throws drops that rise and fall.
defineFlipbook('splash', {
  frames: 6, w: 64, h: 64,
  draw(g, w, h, i) {
    const t = i / 5, r = 7 + t * 17, cy = 37;
    blob(g, C, cy, r * 0.8, foam, 0.35 * (1 - t));
    g.globalAlpha = 1 - t * 0.75;
    g.strokeStyle = foam; g.lineWidth = 7 - t * 5;
    g.beginPath(); g.ellipse(C, cy, r, r * 0.45, 0, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = sky[100]; g.lineWidth = 2;
    g.beginPath(); g.ellipse(C, cy, r * 0.78, r * 0.33, 0, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 1;
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + 0.3;
      blob(g, C + Math.cos(a) * r, cy + Math.sin(a) * r * 0.45 - Math.sin(t * Math.PI) * 13, 4 - t * 1.5, foam, 1 - t * 0.8);
    }
  },
});

// A cluster of bubbles that pop one by one, the survivors fading.
defineFlipbook('foam', {
  frames: 6, w: 64, h: 64,
  draw(g, w, h, i) {
    const R = seeded(19);
    for (let k = 0; k < 12; k++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * 17, r = 3 + R() * 5, popAt = 1 + R() * 5;
      if (popAt < i) continue;
      const x = C + Math.cos(a) * d, y = C + Math.sin(a) * d, fade = 1 - i * 0.12;
      g.globalAlpha = 0.4 * fade; g.fillStyle = foam;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.globalAlpha = fade; g.strokeStyle = foam; g.lineWidth = 1.8; g.stroke();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x - r * 0.35, y - r * 0.35, r * 0.25, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
  },
});

// A four-point star with a warm glow that flares and turns.
defineFlipbook('sparkle', {
  frames: 6, w: 64, h: 64,
  draw(g, w, h, i) {
    const t = i / 5, s = Math.sin(Math.PI * (0.15 + t * 0.7)), r = 25 * s;
    blob(g, C, C, 11 * s + 4, sand[100], 0.8);
    g.save(); g.translate(C, C); g.rotate(t * 0.8);
    g.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4, q = k % 2 ? r * 0.18 : r;
      g.lineTo(Math.sin(a) * q, -Math.cos(a) * q);
    }
    g.closePath(); g.fillStyle = '#fff'; g.fill();
    g.restore();
  },
});

// A soft puff of smoke or ink: lobes that swell and thin out, shaded a touch darker underneath.
defineFlipbook('puff', {
  frames: 6, w: 64, h: 64,
  draw(g, w, h, i) {
    const t = i / 5, R = seeded(31), a0 = 0.95 - t * 0.6;
    blob(g, C, C + 4, 14 + t * 6, ink[100], a0 * 0.8);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + R(), d = 4 + t * 5 + R() * 2;
      blob(g, C + Math.cos(a) * d, C + Math.sin(a) * d - 2, 8 + t * 4 + R() * 3, foam, a0);
    }
  },
});
