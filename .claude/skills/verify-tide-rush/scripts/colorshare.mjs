// Palette share of a frame PNG saved by tide.snap: each pixel is classed by HSV hue into
// jade [80,170), sky [170,260), sand [30,80) or other (any other hue, or saturation < 0.15, the greys and whites).
// Usage: node colorshare.mjs <a.png> [b.png ...]   Prints one JSON line per file.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

function decodePng(buf) {
  let p = 8, w = 0, h = 0, depth = 0, type = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), kind = buf.toString('latin1', p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (kind === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; if (data[12]) throw new Error('interlaced PNG'); }
    else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    p += 12 + len;
  }
  const bpp = { 6: 4, 2: 3 }[type];
  if (depth !== 8 || !bpp) throw new Error(`unsupported PNG (depth ${depth}, type ${type})`);
  const raw = inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride, up = row - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[row + x - bpp] : 0, b = y ? out[up + x] : 0, c = x >= bpp && y ? out[up + x - bpp] : 0;
      let pr = 0;
      if (f === 1) pr = a; else if (f === 2) pr = b; else if (f === 3) pr = (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[row + x] = (raw[src + x] + pr) & 255;
    }
  }
  return { w, h, bpp, px: out };
}

function share(file) {
  const { w, h, bpp, px } = decodePng(readFileSync(file));
  const n = { jade: 0, sky: 0, sand: 0, other: 0 };
  for (let i = 0; i < w * h * bpp; i += bpp) {
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (!mx || d / mx < 0.15) { n.other++; continue; }
    let hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hue = (hue * 60 + 360) % 360;
    n[hue >= 80 && hue < 170 ? 'jade' : hue >= 170 && hue < 260 ? 'sky' : hue >= 30 && hue < 80 ? 'sand' : 'other']++;
  }
  const all = w * h, chroma = n.jade + n.sky + n.sand;
  const pct = (v, of) => +((100 * v) / of).toFixed(1);
  return {
    file, w, h,
    all: Object.fromEntries(Object.entries(n).map(([k, v]) => [k, pct(v, all)])),
    ofPalette: { jade: pct(n.jade, chroma), sky: pct(n.sky, chroma), sand: pct(n.sand, chroma) },
  };
}

for (const f of process.argv.slice(2)) console.log(JSON.stringify(share(f)));
