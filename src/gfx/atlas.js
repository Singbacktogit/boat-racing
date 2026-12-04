import * as THREE from 'three';

// One code-drawn sprite atlas for decals, UI icons and flipbooks. Modules register entries at import time with
// defineSprite / defineFlipbook; buildAtlas() packs them into power-of-two canvas pages and uploads one texture
// per page. Meshes remap their UVs into a frame (fitUV); shaders take frameUV; the DOM takes cssSprite.
//
// Late registration: entries registered after a build wait for the next buildAtlas() call, which packs only them
// onto new pages appended to `pages`. Existing pages, textures and frame rects never change, so every frame
// already handed out stays valid. Names are unique for the life of the page. A flipbook never spans two pages.
//
// Padding: each frame sits on an 8-px grid and is ringed by >= 8 px of its own edge pixels (extruded), so
// the gap between two frames is >= 16 px. A level-L mip texel covers 2^L px and bilinear filtering reaches one
// texel past the sample, so on an 8-px grid levels 0-3 read only the frame and its own extrusion. Level 4 and
// beyond, a frame under ~1/16 of its size on screen, may pick up a neighbour's extrusion.
//
// Alpha: the page uploads as straight (not premultiplied) alpha, which is what an alpha test reads. Transparent
// texels (alpha < 16) take the colour of the nearest opaque texel in the same frame, so filtering and mips never
// pull a black fringe into the edge of a cutout or a blended sprite.

const ALIGN = 8;
const SEED_ALPHA = 16;

const pending = [];
const names = new Set();
const pendingFlipbooks = [];

export const atlas = {
  pages: [], // { canvas, texture, w, h, url? }
  frames: {}, // name -> { page, x, y, w, h, u0, v0, u1, v1 } (pixels from the page's top left; uv with v up)
  flipbooks: {}, // name -> { first: '<name>_0', count }
  stats: { builds: 0, ms: [] },
  get textures() { return this.pages.map((p) => p.texture); },
  json() {
    return JSON.parse(JSON.stringify({ pages: this.pages.map((p) => [p.w, p.h]), frames: this.frames, flipbooks: this.flipbooks }));
  },
};

export function defineSprite(name, { w, h, draw }) {
  if (names.has(name)) throw new Error(`atlas: sprite "${name}" is already defined`);
  names.add(name);
  pending.push({ name, w, h, draw });
}

// Frames are stored as name_0 .. name_{frames-1}; draw gets the frame index as its fourth argument.
export function defineFlipbook(name, { frames, w, h, draw }) {
  for (let i = 0; i < frames; i++) defineSprite(`${name}_${i}`, { w, h, draw: (g, fw, fh) => draw(g, fw, fh, i) });
  pendingFlipbooks.push({ name, first: `${name}_0`, count: frames });
}

const pot = (n) => 2 ** Math.ceil(Math.log2(Math.max(1, n)));
const align = (n) => Math.ceil(n / ALIGN) * ALIGN;

// Shelf packing of cells (already sorted tallest first) at page width W. Returns pages of placed cells.
function shelfPack(cells, W, maxSize) {
  const pages = [];
  let page = null, x = 0, y = 0, shelf = 0;
  for (const c of cells) {
    if (!page || x + c.cw > W) { y += shelf; x = 0; shelf = 0; }
    if (!page || y + c.ch > maxSize) { page = { cells: [], h: 0 }; pages.push(page); x = 0; y = 0; shelf = 0; }
    page.cells.push({ ...c, cx: x, cy: y });
    x += c.cw; shelf = Math.max(shelf, c.ch); page.h = Math.max(page.h, y + c.ch);
  }
  return pages.map((p) => ({ cells: p.cells, w: W, h: pot(p.h) }));
}

// Copy each frame's edge texels out to its cell border: columns first, then full rows (which fills the corners).
function extrude(px, W, c, pad) {
  const fx = c.cx + pad, fy = c.cy + pad, { w, h } = c.e, x1 = c.cx + c.cw, y1 = c.cy + c.ch;
  for (let y = fy; y < fy + h; y++) {
    const row = y * W;
    px.fill(px[row + fx], row + c.cx, row + fx);
    px.fill(px[row + fx + w - 1], row + fx + w, row + x1);
  }
  for (let y = c.cy; y < y1; y++) {
    if (y >= fy && y < fy + h) continue;
    const from = (y < fy ? fy : fy + h - 1) * W;
    px.copyWithin(y * W + c.cx, from + c.cx, from + x1);
  }
}

// Give every transparent texel of a cell the colour of its nearest opaque texel (4-neighbour BFS), alpha untouched.
function dilate(d, W, x0, y0, cw, ch) {
  const n = cw * ch, src = new Int32Array(n).fill(-1), q = new Int32Array(n);
  let head = 0, tail = 0;
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
    const p = ((y0 + j) * W + x0 + i) * 4;
    if (d[p + 3] >= SEED_ALPHA) { src[j * cw + i] = p; q[tail++] = j * cw + i; }
  }
  if (tail === 0 || tail === n) return;
  const visit = (nk, s) => {
    if (src[nk] !== -1) return;
    src[nk] = s; q[tail++] = nk;
    const p = ((y0 + ((nk / cw) | 0)) * W + x0 + (nk % cw)) * 4;
    d[p] = d[s]; d[p + 1] = d[s + 1]; d[p + 2] = d[s + 2];
  };
  while (head < tail) {
    const k = q[head++], i = k % cw, s = src[k];
    if (i > 0) visit(k - 1, s);
    if (i < cw - 1) visit(k + 1, s);
    if (k >= cw) visit(k - cw, s);
    if (k + cw < n) visit(k + cw, s);
  }
}

function drawPage({ cells, w: W, h: H }, pad) {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  for (const c of cells) {
    const { w, h } = c.e;
    g.save();
    g.translate(c.cx + pad, c.cy + pad);
    g.beginPath(); g.rect(0, 0, w, h); g.clip();
    c.e.draw(g, w, h);
    g.restore();
  }
  const img = g.getImageData(0, 0, W, H), px = new Uint32Array(img.data.buffer);
  for (const c of cells) extrude(px, W, c, pad);
  g.putImageData(img, 0, 0); // the DOM (cssSprite) gets the extruded page too
  for (const c of cells) dilate(img.data, W, c.cx, c.cy, c.cw, c.ch);
  const texture = new THREE.Texture(img);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.name = `atlas${atlas.pages.length}`;
  texture.needsUpdate = true;
  return { canvas, texture, w: W, h: H };
}

// Packs every entry registered since the last build onto new pages. Idempotent: nothing pending, nothing done.
export function buildAtlas({ padding = 8, maxSize = 2048 } = {}) {
  if (!pending.length) return atlas;
  const t0 = performance.now(), pad = align(Math.max(4, padding));
  const cells = pending.splice(0).map((e) => ({ e, cw: align(e.w) + pad * 2, ch: align(e.h) + pad * 2 }));
  for (const c of cells) if (c.cw > maxSize || c.ch > maxSize) throw new Error(`atlas: "${c.e.name}" does not fit ${maxSize}`);
  cells.sort((a, b) => b.ch - a.ch);
  // the page width that needs the fewest pages, then wastes the least area (a material samples one page)
  let best = null;
  for (let W = pot(Math.max(...cells.map((c) => c.cw))); W <= maxSize; W *= 2) {
    const pages = shelfPack(cells, W, maxSize), area = pages.reduce((s, p) => s + p.w * p.h, 0);
    if (!best || pages.length < best.pages.length || (pages.length === best.pages.length && area < best.area)) best = { pages, area };
  }
  for (const pl of best.pages) {
    const index = atlas.pages.length, page = drawPage(pl, pad);
    atlas.pages.push(page);
    for (const c of pl.cells) {
      const x = c.cx + pad, y = c.cy + pad, { w, h } = c.e;
      atlas.frames[c.e.name] = { page: index, x, y, w, h, u0: x / page.w, v0: 1 - (y + h) / page.h, u1: (x + w) / page.w, v1: 1 - y / page.h };
    }
  }
  for (const fb of pendingFlipbooks.splice(0)) {
    const pg = atlas.frames[fb.first].page;
    for (let i = 1; i < fb.count; i++) if (atlas.frames[`${fb.name}_${i}`].page !== pg) throw new Error(`atlas: flipbook "${fb.name}" spans pages`);
    atlas.flipbooks[fb.name] = { first: fb.first, count: fb.count };
  }
  atlas.stats.builds++;
  atlas.stats.ms.push(+(performance.now() - t0).toFixed(1));
  return atlas;
}

function frame(name) {
  const f = atlas.frames[name];
  if (!f) throw new Error(names.has(name) ? `atlas: "${name}" is registered but not built yet` : `atlas: no sprite "${name}"`);
  return f;
}

// The page texture a frame lives on (shared by every frame of that page).
export const frameTexture = (name) => atlas.pages[frame(name).page].texture;

// (offset.x, offset.y, repeat.x, repeat.y) of the frame in its page, for a uv transform or a shader.
export function frameUV(name) {
  const f = frame(name);
  return new THREE.Vector4(f.u0, f.v0, f.u1 - f.u0, f.v1 - f.v0);
}

// Remaps a geometry's 0..1 uvs into the frame, in place. Pair it with { map: frameTexture(name) }.
export function fitUV(geometry, name) {
  const r = frameUV(name), uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, r.x + uv.getX(i) * r.z, r.y + uv.getY(i) * r.w);
  uv.needsUpdate = true;
  return geometry;
}

function pageURL(page) {
  if (!page.url) {
    const bin = atob(page.canvas.toDataURL('image/png').split(',')[1]), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    page.url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
  }
  return page.url;
}

// CSS background for an element with the frame's aspect ratio, at any size.
export function cssSprite(name) {
  const f = frame(name), p = atlas.pages[f.page];
  const pct = (o, full, size) => (full === size ? 0 : (o / (full - size)) * 100);
  return {
    backgroundImage: `url(${pageURL(p)})`,
    backgroundPosition: `${pct(f.x, p.w, f.w)}% ${pct(f.y, p.h, f.h)}%`,
    backgroundSize: `${(p.w / f.w) * 100}% ${(p.h / f.h) * 100}%`,
  };
}

// Dev overlay (?atlas): every page over a checkerboard, frames outlined, names on hover.
export function showAtlasOverlay() {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;inset:8px;z-index:99;overflow:auto;display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;pointer-events:auto';
  atlas.pages.forEach((p, i) => {
    const wrap = document.createElement('div'), s = Math.min(1, (innerHeight - 40) / p.h);
    wrap.style.cssText = `position:relative;width:${p.w * s}px;height:${p.h * s}px;background:repeating-conic-gradient(#9aa 0 25%,#ccd 0 50%) 0 0/16px 16px`;
    wrap.title = `page ${i} ${p.w}x${p.h}`;
    wrap.innerHTML = `<img src="${pageURL(p)}" style="position:absolute;inset:0;width:100%;height:100%">`;
    for (const [name, f] of Object.entries(atlas.frames)) if (f.page === i) {
      const r = document.createElement('div');
      r.title = name;
      r.style.cssText = `position:absolute;left:${f.x * s}px;top:${f.y * s}px;width:${f.w * s}px;height:${f.h * s}px;outline:1px solid #f0f`;
      wrap.appendChild(r);
    }
    box.appendChild(wrap);
  });
  document.body.appendChild(box);
}
