import { PALETTE } from '../palette.js';
import { defineSprite } from '../gfx/atlas.js';

// Item icons for the HUD slot, drawn into the atlas as item_<id>. Shapes are filled with palette tones and
// ringed with an ink outline, on a 128-unit square.
const { jade, sky, sand, ink, foam } = PALETTE;
const LINE = ink[900];

// A pale ring outside the outline, for dark shapes that sit on the dark HUD slot.
function halo(g) {
  g.lineJoin = 'round'; g.strokeStyle = sky[200]; g.lineWidth = 13; g.stroke();
}
function outlined(g, fill, width = 7) {
  g.lineJoin = 'round'; g.lineCap = 'round';
  g.fillStyle = fill; g.fill();
  g.strokeStyle = LINE; g.lineWidth = width; g.stroke();
}
// A thick stroke with an ink rim: the rim first, then the colour inside it.
function rimmed(g, color, width, rim = 7) {
  g.lineJoin = 'round'; g.lineCap = 'round';
  g.strokeStyle = LINE; g.lineWidth = width + rim; g.stroke();
  g.strokeStyle = color; g.lineWidth = width; g.stroke();
}
function shine(g, x, y, r) {
  g.beginPath(); g.ellipse(x, y, r, r * 0.6, -0.6, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255,255,255,0.75)'; g.fill();
}
function leaf(g, x, y, len, wid, rot) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(wid, -len * 0.3, wid * 0.8, -len * 0.75, 0, -len);
  g.bezierCurveTo(-wid * 0.8, -len * 0.75, -wid, -len * 0.3, 0, 0);
  outlined(g, jade[400], 6);
  g.beginPath(); g.moveTo(0, -4); g.quadraticCurveTo(wid * 0.15, -len * 0.5, 0, -len * 0.9);
  g.strokeStyle = jade[700]; g.lineWidth = 4; g.stroke();
  g.beginPath(); g.ellipse(-wid * 0.35, -len * 0.55, wid * 0.14, len * 0.16, 0.15, 0, Math.PI * 2);
  g.fillStyle = jade[200]; g.fill();
  g.restore();
}
const star = (g, x, y, r, color) => {
  g.beginPath();
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4, q = k % 2 ? r * 0.32 : r;
    g.lineTo(x + Math.sin(a) * q, y - Math.cos(a) * q);
  }
  g.closePath();
  outlined(g, color, 4);
};

const DRAW = {
  kelp(g) { leaf(g, 64, 116, 100, 34, 0.18); },
  kelp3(g) { leaf(g, 64, 118, 82, 24, -0.5); leaf(g, 64, 118, 82, 24, 0.5); leaf(g, 64, 118, 96, 26, 0); },
  shield(g) {
    g.beginPath(); g.arc(64, 64, 50, 0, Math.PI * 2);
    const grd = g.createRadialGradient(52, 50, 6, 64, 64, 52);
    grd.addColorStop(0, sky[50]); grd.addColorStop(0.7, sky[200]); grd.addColorStop(1, sky[400]);
    outlined(g, grd);
    g.beginPath(); g.arc(64, 64, 38, -2.6, -1.4);
    g.strokeStyle = foam; g.lineWidth = 7; g.lineCap = 'round'; g.stroke();
    shine(g, 46, 42, 9);
  },
  ink(g) {
    g.beginPath();
    g.moveTo(64, 12);
    g.bezierCurveTo(80, 40, 100, 58, 100, 80);
    g.arc(64, 80, 36, 0, Math.PI);
    g.bezierCurveTo(28, 58, 48, 40, 64, 12);
    halo(g);
    outlined(g, ink[800]);
    shine(g, 50, 82, 8);
    for (const [x, y, r] of [[18, 104, 7], [110, 106, 6], [104, 30, 5]]) {
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); halo(g); outlined(g, ink[700], 4);
    }
  },
  torpedo(g) {
    g.save(); g.translate(64, 64); g.rotate(-0.6);
    // fins
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(-34, s * 8); g.lineTo(-52, s * 26); g.lineTo(-56, s * 8); g.closePath();
      outlined(g, sky[500], 5);
    }
    // body and nose
    g.beginPath(); g.moveTo(-50, -15); g.lineTo(26, -15); g.quadraticCurveTo(56, -14, 58, 0); g.quadraticCurveTo(56, 14, 26, 15); g.lineTo(-50, 15); g.closePath();
    outlined(g, ink[200]);
    g.beginPath(); g.moveTo(26, -15); g.quadraticCurveTo(56, -14, 58, 0); g.quadraticCurveTo(56, 14, 26, 15); g.closePath();
    outlined(g, sand[400], 5);
    g.fillStyle = sky[600]; g.fillRect(-20, -14, 8, 28);
    g.beginPath(); g.ellipse(-8, -7, 26, 3.5, 0, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,0.7)'; g.fill();
    g.restore();
  },
  eel(g) {
    g.beginPath(); g.moveTo(18, 108); g.bezierCurveTo(50, 120, 20, 70, 58, 66); g.bezierCurveTo(92, 62, 72, 24, 100, 24);
    rimmed(g, jade[300], 20);
    g.beginPath(); g.moveTo(22, 104); g.bezierCurveTo(50, 112, 26, 74, 58, 72);
    g.strokeStyle = sand[300]; g.lineWidth = 5; g.stroke();
    g.beginPath(); g.ellipse(102, 24, 15, 12, -0.2, 0, Math.PI * 2); outlined(g, jade[300], 6);
    g.beginPath(); g.arc(106, 20, 4, 0, Math.PI * 2); g.fillStyle = LINE; g.fill();
    g.beginPath(); g.arc(107, 19, 1.5, 0, Math.PI * 2); g.fillStyle = foam; g.fill();
  },
  mine(g) {
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      g.beginPath(); g.moveTo(64 + Math.cos(a) * 30, 64 + Math.sin(a) * 30); g.lineTo(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50);
      rimmed(g, ink[400], 8, 6);
      g.beginPath(); g.arc(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50, 6, 0, Math.PI * 2); outlined(g, sand[300], 4);
    }
    g.beginPath(); g.arc(64, 64, 36, 0, Math.PI * 2); halo(g); outlined(g, ink[700]);
    shine(g, 50, 48, 10);
    g.beginPath(); g.arc(76, 76, 7, 0, Math.PI * 2); g.fillStyle = sand[300]; g.fill();
  },
  whirlpool(g) {
    g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); outlined(g, sky[600]);
    for (let arm = 0; arm < 3; arm++) {
      g.beginPath();
      for (let k = 0; k <= 40; k++) {
        const a = (arm * 2 * Math.PI) / 3 + k * 0.11, r = 4 + k * 1.1;
        g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
      }
      g.strokeStyle = arm ? sky[200] : foam; g.lineWidth = 7; g.lineCap = 'round'; g.stroke();
    }
    g.beginPath(); g.arc(64, 64, 7, 0, Math.PI * 2); g.fillStyle = sky[900]; g.fill();
  },
  tidal(g) {
    g.beginPath();
    g.moveTo(8, 112);
    g.bezierCurveTo(14, 58, 50, 14, 92, 16);
    g.bezierCurveTo(116, 18, 124, 40, 110, 54);
    g.bezierCurveTo(98, 42, 80, 42, 74, 58);
    g.bezierCurveTo(68, 76, 84, 96, 120, 112);
    g.closePath();
    const grd = g.createLinearGradient(0, 16, 0, 112);
    grd.addColorStop(0, sky[300]); grd.addColorStop(1, sky[600]);
    outlined(g, grd);
    g.beginPath(); g.moveTo(40, 52); g.bezierCurveTo(56, 28, 84, 20, 104, 28);
    g.strokeStyle = foam; g.lineWidth = 8; g.lineCap = 'round'; g.stroke();
    for (const [x, y, r] of [[112, 64, 5], [102, 72, 4]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); outlined(g, foam, 3); }
  },
  anchor(g) {
    g.beginPath(); g.arc(64, 22, 11, 0, Math.PI * 2); rimmed(g, ink[300], 8);
    g.beginPath(); g.moveTo(64, 33); g.lineTo(64, 110); rimmed(g, ink[300], 11);
    g.beginPath(); g.moveTo(40, 46); g.lineTo(88, 46); rimmed(g, ink[300], 10);
    g.beginPath(); g.arc(64, 72, 40, 0.25, Math.PI - 0.25); rimmed(g, ink[300], 11);
    for (const s of [-1, 1]) {
      const x = 64 + s * Math.cos(0.25) * 40, y = 72 + Math.sin(0.25) * 40;
      g.beginPath(); g.moveTo(x - s * 2, y - 16); g.lineTo(x + s * 10, y + 2); g.lineTo(x - s * 8, y + 4); g.closePath();
      outlined(g, ink[300], 5);
    }
    g.beginPath(); g.moveTo(60, 40); g.lineTo(60, 100); g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 3; g.stroke();
  },
  chest(g) {
    g.beginPath(); g.roundRect(16, 60, 96, 50, 6); outlined(g, sand[600]);
    g.beginPath(); g.moveTo(16, 62); g.lineTo(16, 48); g.quadraticCurveTo(64, 14, 112, 48); g.lineTo(112, 62); g.closePath();
    outlined(g, sand[400]);
    for (const x of [36, 92]) { g.beginPath(); g.moveTo(x, 30); g.lineTo(x, 108); rimmed(g, ink[700], 6, 4); }
    g.beginPath(); g.roundRect(52, 52, 24, 28, 4); outlined(g, sand[200], 5);
    g.beginPath(); g.arc(64, 62, 4, 0, Math.PI * 2); g.lineTo(64, 72); g.strokeStyle = LINE; g.lineWidth = 4; g.fillStyle = LINE; g.fill(); g.stroke();
    shine(g, 44, 40, 7);
  },
  gold(g) {
    g.save(); g.translate(62, 66);
    for (let k = 0; k < 3; k++) {
      g.save(); g.rotate((k * 2 * Math.PI) / 3 + 0.3);
      g.beginPath(); g.moveTo(0, -6); g.bezierCurveTo(22, -14, 46, -6, 46, 6); g.bezierCurveTo(40, 16, 18, 14, 0, 6); g.closePath();
      outlined(g, sand[400]);
      g.beginPath(); g.ellipse(28, -3, 12, 3, 0.1, 0, Math.PI * 2); g.fillStyle = sand[100]; g.fill();
      g.restore();
    }
    g.beginPath(); g.arc(0, 0, 13, 0, Math.PI * 2); outlined(g, sand[600]);
    g.beginPath(); g.arc(-3, -3, 4, 0, Math.PI * 2); g.fillStyle = sand[100]; g.fill();
    g.restore();
    star(g, 108, 20, 15, sand[200]);
    star(g, 18, 112, 10, sand[200]);
  },
};

export const itemSprite = (id) => `item_${id}`;
for (const [id, draw] of Object.entries(DRAW)) {
  defineSprite(itemSprite(id), { w: 128, h: 128, draw: (g, w) => { g.scale(w / 128, w / 128); draw(g); } });
}
