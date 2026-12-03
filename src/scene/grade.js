import * as THREE from 'three';
import { PALETTE } from '../palette.js';

// A grade spec, per course theme: { lift, gamma, gain, saturation, huePull }.
// lift/gamma/gain are a number or [r, g, b]; huePull (0..1) bends hues toward the nearest palette hue.
// The LUT maps display-referred (post-ACES, sRGB) colour to graded colour; LUTPass samples it last.

const v3 = (x) => (Array.isArray(x) ? x : [x, x, x]);

function rgbToHsv(r, g, b) {
  const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  let h = 0;
  if (d > 0) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, mx ? d / mx : 0, mx];
}

function hsvToRgb(h, s, v) {
  const f = (n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}

// The three anchor hues (0..1) of the 60-30-10 palette.
const ANCHORS = [PALETTE.jade[500], PALETTE.sky[500], PALETTE.sand[300]].map((hex) => {
  const c = new THREE.Color(hex);
  return rgbToHsv(c.r, c.g, c.b)[0];
});

// Signed shortest hue offset from a to b, in turns (-0.5..0.5).
const hueDelta = (a, b) => ((b - a + 1.5) % 1) - 0.5;

function gradeColor([r, g, b], spec) {
  const lift = v3(spec.lift ?? 0), gamma = v3(spec.gamma ?? 1), gain = v3(spec.gain ?? 1);
  let c = [r, g, b].map((x, i) => Math.max(0, gain[i] * (x + lift[i] * (1 - x))) ** (1 / gamma[i]));

  const sat = spec.saturation ?? 1;
  const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  c = c.map((x) => y + (x - y) * sat);

  const pull = spec.huePull ?? 0;
  if (pull > 0) {
    const [h, s, v] = rgbToHsv(...c.map((x) => Math.min(1, Math.max(0, x))));
    let best = Infinity;
    for (const a of ANCHORS) { const d = hueDelta(h, a); if (Math.abs(d) < Math.abs(best)) best = d; }
    // Only hues within 1/6 turn of an anchor bend, and greys (low saturation) stay put.
    const w = pull * Math.max(0, 1 - Math.abs(best) * 6) * Math.min(1, s / 0.25);
    c = hsvToRgb((h + best * w + 1) % 1, s, v);
  }
  return c.map((x) => Math.min(1, Math.max(0, x)));
}

export function buildGradeLut(spec, size = 32) {
  const data = new Uint8Array(size * size * size * 4);
  for (let b = 0, o = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++, o += 4) {
    const out = gradeColor([r / (size - 1), g / (size - 1), b / (size - 1)], spec);
    data[o] = Math.round(out[0] * 255); data[o + 1] = Math.round(out[1] * 255); data[o + 2] = Math.round(out[2] * 255); data[o + 3] = 255;
  }
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}
