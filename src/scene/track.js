import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { ROLE } from '../palette.js';
import { waveHeight } from './water.js';
import { SHOWCASE } from './world.js';
import { defineSprite, fitUV, frameTexture } from '../gfx/atlas.js';
import { Foliage, WIND } from './foliage.js';

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth value noise in about [-1, 1], two octaves (14 m and 5 m), for the bed.
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const h = (a, b) => {
    let n = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = h(ix, iz) + (h(ix + 1, iz) - h(ix, iz)) * ux, b = h(ix, iz + 1) + (h(ix + 1, iz + 1) - h(ix, iz + 1)) * ux;
  return (a + (b - a) * uz) * 2 - 1;
}
const fbm = (x, z) => 0.65 * vnoise(x / 14, z / 14) + 0.35 * vnoise(x / 5 + 31, z / 5 + 17);

function dataTex(data, w, h) {
  const t = new THREE.DataTexture(data, w, h);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const checkerboard = (g, w, h, s) => {
  for (let x = 0; x < w / s; x++) for (let y = 0; y < h / s; y++) {
    g.fillStyle = (x + y) % 2 ? '#111' : '#fff';
    g.fillRect(x * s, y * s, s, s);
  }
};

defineSprite('startBanner', {
  w: 992, h: 128,
  draw(g, w, h) {
    checkerboard(g, w, h, 32);
    g.fillStyle = ROLE.uiPanel;
    g.fillRect(w * 0.25, 10, w * 0.5, h - 20);
    g.fillStyle = ROLE.uiAccent;
    g.font = 'italic bold 84px Impact, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('TIDE RUSH', w / 2, h / 2 + 4);
  },
});

defineSprite('boostPad', {
  w: 128, h: 192,
  draw(g, w, h) {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#ff7a1a'); grd.addColorStop(1, '#ffd23f');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#fff'; g.lineWidth = 14; g.lineCap = 'round'; g.lineJoin = 'round';
    for (let k = 0; k < 3; k++) {
      const y = 30 + k * 55;
      g.beginPath(); g.moveTo(20, y); g.lineTo(w / 2, y + 36); g.lineTo(w - 20, y); g.stroke();
    }
  },
});

export class Track {
  constructor(scene, course) {
    this.scene = scene;
    this.course = course;
    this.theme = course.theme;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.halfWidth = CONFIG.halfWidth;
    const N = this.N = CONFIG.trackSamples;
    const curve = new THREE.CatmullRomCurve3(course.control.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
    const pts = curve.getSpacedPoints(N);
    pts.length = N;
    this.pos = pts;
    this.length = curve.getLength();
    this.spacing = this.length / N;
    this.tan = new Array(N);
    this.nor = new Array(N);
    for (let i = 0; i < N; i++) {
      const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N];
      const t = new THREE.Vector3().subVectors(b, a).setY(0).normalize();
      this.tan[i] = t;
      this.nor[i] = new THREE.Vector3(-t.z, 0, t.x); // points to the racer's right
    }
    const box = new THREE.Box3().setFromPoints(pts);
    this.bounds = box;
    this.center = box.getCenter(new THREE.Vector3());

    this._buildGrid();
    this.rand = rng(1337);
    this.obstacles = [];
    this.shade = []; // {x, z, r, k}: things that occlude the water around them, for the bed map's AO
    this.boostPads = [];
    this.itemSpots = [];
    this.floaters = [];

    this._chooseRamp();
    this._buildBanks();
    this._buildBuoys();
    this._buildStart();
    this._buildLandmark();
    this._buildRamp();
    this._buildBoostPads();
    this._buildItemSpots();
    this._buildRocks();
    this._buildDecor();
    this._buildScenery();
    this._buildLaneMap();
  }

  add(...objs) { this.group.add(...objs); }

  dispose() {
    this.scene.remove(this.group);
    // Atlas textures belong to the atlas and outlive the track.
    const res = new Set([this.laneTex, this.phaseTex, this.bedTex, this.checker]);
    this.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry) res.add(o.geometry);
      if (o.customDepthMaterial) res.add(o.customDepthMaterial);
      for (const m of [].concat(o.material || [])) res.add(m);
    });
    for (const r of res) r.dispose();
  }

  // ---------- queries ----------
  wrap(i) { const N = this.N; return ((i % N) + N) % N; }
  wrapDiff(a, b) {
    let d = a - b; const N = this.N;
    if (d > N / 2) d -= N; else if (d < -N / 2) d += N;
    return d;
  }

  _buildGrid() {
    this.cell = 25;
    this.grid = new Map();
    this.pos.forEach((p, i) => {
      const k = Math.floor(p.x / this.cell) + ',' + Math.floor(p.z / this.cell);
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(i);
    });
  }

  // Distance to the centre line (exact up to ~25 units, Infinity beyond).
  minDist(x, z) {
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    let best = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const arr = this.grid.get((cx + dx) + ',' + (cz + dz));
      if (!arr) continue;
      for (const i of arr) {
        const p = this.pos[i];
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < best) best = d;
      }
    }
    return Math.sqrt(best);
  }

  nearestGlobal(p) {
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.N; i++) {
      const q = this.pos[i];
      const d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  nearestIndex(p, hint) {
    if (hint == null || hint < 0) return this.nearestGlobal(p);
    let best = hint, bd = Infinity;
    for (let k = -40; k <= 40; k++) {
      const i = this.wrap(hint + k);
      const q = this.pos[i];
      const d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    if (bd > (this.halfWidth * 2.5) ** 2) return this.nearestGlobal(p);
    return best;
  }

  lateral(p, i) {
    const c = this.pos[i], n = this.nor[i];
    return (p.x - c.x) * n.x + (p.z - c.z) * n.z;
  }

  pointAt(i, lat, out = new THREE.Vector3()) {
    i = this.wrap(Math.round(i));
    const p = this.pos[i], n = this.nor[i];
    return out.set(p.x + n.x * lat, 0, p.z + n.z * lat);
  }

  headingAt(i) { const t = this.tan[this.wrap(Math.round(i))]; return Math.atan2(t.x, t.z); }

  // Total turning (radians) between sample i and a point `dist` units ahead.
  turnAhead(i, dist) {
    const j = this.wrap(i + Math.round(dist / this.spacing));
    const d = this.tan[i].dot(this.tan[j]);
    return Math.acos(Math.max(-1, Math.min(1, d)));
  }

  rampHeight(i, lat) {
    const r = this.ramp;
    const k = this.wrap(i - r.start);
    if (k >= r.len || Math.abs(lat - r.lat) > r.halfW) return null;
    return r.h * (k / r.len);
  }

  onBoostPad(i, lat) {
    for (const p of this.boostPads) {
      if (Math.abs(this.wrapDiff(i, p.idx)) * this.spacing < p.len / 2 && Math.abs(lat - p.lat) < p.w / 2) return true;
    }
    return false;
  }

  update(t) {
    WIND.time = t;
    for (const f of this.floaters) {
      f.mesh.position.y = waveHeight(f.x, f.z, t) + f.off;
    }
  }

  // ---------- construction ----------
  _chooseRamp() {
    const N = this.N, sp = this.spacing;
    const W = Math.round(90 / sp);
    let best = Math.floor(N * 0.4), bs = Infinity;
    for (let i = Math.floor(N * 0.25); i < Math.floor(N * 0.85); i += 5) {
      let s = 0;
      for (let k = 0; k < W; k += 3) s += 1 - this.tan[this.wrap(i + k)].dot(this.tan[this.wrap(i + k + 3)]);
      if (s < bs) { bs = s; best = i; }
    }
    this.ramp = { start: this.wrap(best + Math.round(15 / sp)), len: Math.round(34 / sp), halfW: 7, h: 3.4, lat: 0 };
    this.ramp.zoneA = this.wrap(this.ramp.start - Math.round(70 / sp));
    this.ramp.zoneLen = Math.round(70 / sp) + this.ramp.len + Math.round(90 / sp);
  }

  // Index for a lap fraction, nudged away from the ramp zone.
  featureIdx(frac) {
    let i = this.wrap(Math.round(frac * this.N));
    const r = this.ramp;
    if (this.wrap(i - r.zoneA) < r.zoneLen) i = this.wrap(r.zoneA + r.zoneLen + Math.round(20 / this.spacing));
    return i;
  }

  // Smooth 0..1 hill profile along the course, shared by the banks and the decor placed on them.
  _hill(i) { return 0.5 + 0.28 * Math.sin(i * 0.0113 + 1.7) + 0.22 * Math.sin(i * 0.0371 + 4.1); }

  // Bank height at sample i and lateral offset `off` (> halfWidth).
  _bankY(i, off) {
    const o = this.bankOffs, h = this.bankHts(i);
    for (let k = 1; k < o.length; k++) {
      if (off <= o[k]) return h[k - 1] + (h[k] - h[k - 1]) * (off - o[k - 1]) / (o[k] - o[k - 1]);
    }
    return h[h.length - 1];
  }

  _buildBanks() {
    const hw = this.halfWidth, step = 3, M = Math.floor(this.N / step);
    const rise = this.theme.decor === 'alpine' ? 7 : 3;
    this.bankOffs = [hw - 2.5, hw + 0.6, hw + 3.5, hw + 9, hw + 30, hw + 38, hw + 46];
    this.bankHts = (i) => [-1.5, 0.6, 1.1, 1.7 + this._hill(i) * 0.6, 2.6 + this._hill(i) * rise, 1.0 + this._hill(i) * rise * 0.4, -2.5];
    const bc = this.theme.bank.map((c) => new THREE.Color(c));
    const cols = [bc[0], bc[1], bc[2], bc[3], bc[4], bc[2], bc[0]];
    const offs = this.bankOffs, R = offs.length;
    const positions = [], colors = [], indices = [];
    for (const side of [-1, 1]) {
      const base = positions.length / 3;
      for (let r = 0; r < M; r++) {
        const i = r * step;
        const p = this.pos[i], n = this.nor[i], hts = this.bankHts(i);
        const patch = 0.9 + 0.12 * this._hill(i * 7 + side * 300);
        let px = null, pz = null, py = 0, collapsed = false;
        for (let k = 0; k < R; k++) {
          let x = p.x + n.x * offs[k] * side, z = p.z + n.z * offs[k] * side;
          let y = hts[k];
          collapsed ||= k >= 1 && this.minDist(x, z) < hw + 0.4;
          if (collapsed && px !== null) { x = px; z = pz; y = py; }
          positions.push(x, y, z);
          const j = patch * (0.96 + this.rand() * 0.06);
          colors.push(cols[k].r * j, cols[k].g * j, cols[k].b * j);
          px = x; pz = z; py = y;
        }
      }
      for (let r = 0; r < M; r++) {
        const r2 = (r + 1) % M;
        for (let k = 0; k < R - 1; k++) {
          const a = base + r * R + k, b = base + r * R + k + 1, c = base + r2 * R + k, d = base + r2 * R + k + 1;
          indices.push(a, c, b, b, c, d);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.receiveShadow = true;
    this.add(mesh);
  }

  _buildBuoys() {
    const hw = this.halfWidth;
    const spots = [];
    for (let i = 0; i < this.N; i += 22) for (const s of [-1, 1]) spots.push([i, s]);
    const geo = new THREE.CylinderGeometry(0.35, 0.5, 1.6, 8);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const inst = new THREE.InstancedMesh(geo, mat, spots.length);
    const topGeo = new THREE.SphereGeometry(0.28, 8, 6);
    const topInst = new THREE.InstancedMesh(topGeo, new THREE.MeshBasicMaterial({ color: 0xfff3a0 }), spots.length);
    const m = new THREE.Matrix4(), col = new THREE.Color();
    spots.forEach(([i, s], k) => {
      const p = this.pointAt(i, s * (hw - 0.6));
      m.makeTranslation(p.x, 0.2, p.z);
      inst.setMatrixAt(k, m);
      inst.setColorAt(k, col.set((i / 22) % 2 ? 0xff3b30 : 0xffffff));
      m.makeTranslation(p.x, 1.15, p.z);
      topInst.setMatrixAt(k, m);
    });
    inst.castShadow = true;
    this.add(inst, topInst);
  }

  _buildStart() {
    const hw = this.halfWidth;
    const p = this.pos[0], h = this.headingAt(0);
    // The start line keeps its own texture: its hard squares are magnified up to ~10x near the grid and need
    // NearestFilter, which one frame of a linear, mipmapped atlas page can't have.
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    checkerboard(c.getContext('2d'), 256, 64, 16);
    const checker = this.checker = new THREE.CanvasTexture(c);
    checker.colorSpace = THREE.SRGBColorSpace;
    checker.anisotropy = 4;
    checker.magFilter = THREE.NearestFilter;

    // floating start line
    const line = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 0.3, 3),
      new THREE.MeshBasicMaterial({ map: checker }));
    line.position.set(p.x, 0.3, p.z);
    line.rotation.y = h;
    this.add(line);
    this.floaters.push({ mesh: line, x: p.x, z: p.z, off: 0.12 });

    // gate
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0xff5a36, roughness: 0.5 });
    for (const s of [-1, 1]) {
      const q = this.pointAt(0, s * (hw + 1.8));
      const pil = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.3, 15, 10), pillarMat);
      pil.position.set(q.x, 6.5, q.z);
      pil.castShadow = true;
      this.add(pil);
    }
    const banner = new THREE.Mesh(fitUV(new THREE.BoxGeometry(hw * 2 + 6, 3.4, 0.6), 'startBanner'),
      new THREE.MeshStandardMaterial({ map: frameTexture('startBanner'), roughness: 0.6 }));
    banner.position.set(p.x, 13.5, p.z);
    banner.rotation.y = h;
    banner.castShadow = true;
    this.add(banner);
  }

  _buildLandmark() {
    const hw = this.halfWidth;
    if (this.course.landmark === 'lighthouse') {
      const lq = this.pointAt(Math.round(40 / this.spacing), -(hw + 16));
      const lh = new THREE.Group();
      const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
      const red = new THREE.MeshStandardMaterial({ color: 0xe23b2e, roughness: 0.6 });
      for (let k = 0; k < 5; k++) {
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(2.6 - k * 0.3, 2.9 - k * 0.3, 4, 14), k % 2 ? red : white);
        seg.position.y = 2 + k * 4;
        seg.castShadow = true;
        lh.add(seg);
      }
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 2.4, 10), new THREE.MeshBasicMaterial({ color: 0xfff6b0 }));
      lamp.position.y = 21.2;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(2.2, 2.2, 10), red);
      cap.position.y = 23.5;
      lh.add(lamp, cap);
      lh.position.set(lq.x, 1.5, lq.z);
      this.add(lh);
      this.shade.push({ x: lq.x, z: lq.z, r: 3, k: 0.6 });
      return;
    }
    // ice arch spanning the lane, with crystal spires at its feet
    const i = Math.round(130 / this.spacing), p = this.pos[i];
    const pr = this.theme.props;
    const ice = new THREE.MeshStandardMaterial({ color: pr.ice, roughness: 0.12, emissive: pr.iceGlow, emissiveIntensity: 0.35, transparent: true, opacity: 0.88, flatShading: true });
    const arch = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(hw + 6, 2.6, 7, 28, Math.PI), ice);
    ring.scale.y = 1.15;
    ring.castShadow = true;
    arch.add(ring);
    const spire = new THREE.ConeGeometry(1, 1, 6);
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
      const m = new THREE.Mesh(spire, ice);
      m.scale.set(2.2 - k * 0.5, 9 + k * 5 - (k === 1 ? 7 : 0), 2.2 - k * 0.5);
      m.position.set(s * (hw + 6 + (k - 1) * 3.2), m.scale.y / 2, (k - 1) * 2.5);
      m.rotation.z = s * (k - 1) * 0.12;
      m.castShadow = true;
      arch.add(m);
    }
    arch.position.set(p.x, 0, p.z);
    arch.rotation.y = this.headingAt(i);
    this.add(arch);
    // Shade under the ring, strongest at its feet: every 10 degrees of the half ring, plus each spire.
    arch.updateMatrixWorld(true);
    const v = new THREE.Vector3(), R = hw + 6;
    for (let a = 0; a <= 18; a++) {
      const y = Math.sin((a / 18) * Math.PI) * R * 1.15;
      arch.localToWorld(v.set(Math.cos((a / 18) * Math.PI) * R, 0, 0));
      this.shade.push({ x: v.x, z: v.z, r: 2.6 + y * 0.2, k: 0.55 * Math.exp(-y / 7) });
    }
    for (const m of arch.children.slice(1)) {
      m.getWorldPosition(v);
      this.shade.push({ x: v.x, z: v.z, r: m.scale.x, k: 0.5 });
    }
  }

  _buildRamp() {
    const r = this.ramp;
    const positions = [], colors = [], idx = [];
    const wood = new THREE.Color(0x9a6a3a), stripe = new THREE.Color(0xffc93a);
    const push = (p, y, c) => { positions.push(p.x, y, p.z); colors.push(c.r, c.g, c.b); };
    const L = r.len;
    for (let k = 0; k <= L; k++) {
      const i = this.wrap(r.start + k);
      const h = r.h * (k / L);
      const c = (Math.floor(k / 4) % 2) ? stripe : wood;
      const a = this.pointAt(i, r.lat - r.halfW), b = this.pointAt(i, r.lat + r.halfW);
      push(a, h, c); push(b, h, c); push(a, -1, wood); push(b, -1, wood);
    }
    for (let k = 0; k < L; k++) {
      const o = k * 4, n = (k + 1) * 4;
      idx.push(o, n, o + 1, o + 1, n, n + 1);           // top
      idx.push(o, o + 2, n, n, o + 2, n + 2);           // left side
      idx.push(o + 1, n + 1, o + 3, o + 3, n + 1, n + 3); // right side
    }
    const e = L * 4;
    idx.push(e, e + 2, e + 1, e + 1, e + 2, e + 3);     // end face
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.castShadow = mesh.receiveShadow = true;
    this.add(mesh);
  }

  _buildBoostPads() {
    const mat = new THREE.MeshBasicMaterial({ map: frameTexture('boostPad') });
    const padGeo = fitUV(new THREE.PlaneGeometry(6, 9), 'boostPad');
    const baseMat = new THREE.MeshLambertMaterial({ color: 0x553311 });
    for (const [f, lat] of this.course.layout.boostPads) {
      const i = this.featureIdx(f);
      const pad = { idx: i, lat, len: 9, w: 6 };
      const p = this.pointAt(i, lat);
      const g = new THREE.Group();
      const top = new THREE.Mesh(padGeo, mat);
      top.rotation.x = -Math.PI / 2;
      top.position.y = 0.16;
      const base = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.3, 9.4), baseMat);
      g.add(base, top);
      g.position.set(p.x, 0, p.z);
      g.rotation.y = this.headingAt(i);
      this.add(g);
      this.floaters.push({ mesh: g, x: p.x, z: p.z, off: 0.15 });
      this.boostPads.push(pad);
    }
  }

  _buildItemSpots() {
    for (const f of this.course.layout.itemRows) {
      const i = this.featureIdx(f);
      for (const lat of [-12, -6, 0, 6, 12]) {
        this.itemSpots.push({ idx: i, lat, pos: this.pointAt(i, lat) });
      }
    }
  }

  _buildRocks() {
    const mat = new THREE.MeshStandardMaterial({ color: this.theme.rock, roughness: 0.9, flatShading: true });
    for (const [f, lat, r] of this.course.layout.rocks) {
      const i = this.featureIdx(f);
      const p = this.pointAt(i, lat);
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), mat);
      rock.scale.y = 0.9;
      rock.rotation.set(this.rand() * 3, this.rand() * 3, this.rand() * 3);
      rock.position.set(p.x, 0.6, p.z);
      rock.castShadow = true;
      this.add(rock);
      this.obstacles.push({ x: p.x, z: p.z, r });
      this.shade.push({ x: p.x, z: p.z, r, k: 0.45 });
    }
  }

  _instances(mats, ...parts) {
    for (const [geo, mat] of parts) {
      const inst = new THREE.InstancedMesh(geo, mat, mats.length);
      mats.forEach((m, k) => inst.setMatrixAt(k, m));
      inst.castShadow = true;
      this.add(inst);
    }
  }

  _m4(x, y, z, ry, sx, sy = sx, sz = sx, rx = 0, rz = 0) {
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  }

  // Rocks and snow mounds on the banks; the trees come from foliage.js. The roll sequence is the one the trees and
  // bushes used to share, so the rocks (and everything drawn from this.rand after them) stay where they were.
  _buildDecor() {
    const hw = this.halfWidth, R = this.rand, alpine = this.theme.decor === 'alpine', pr = this.theme.props;
    const rocks = [], mounds = [];
    for (let i = 0; i < this.N; i += alpine ? 8 : 11) {
      const side = R() < 0.5 ? -1 : 1;
      const off = hw + 6 + R() * 26;
      const p = this.pointAt(i, side * off);
      if (this.minDist(p.x, p.z) < hw + 4) continue;
      const y = this._bankY(i, off) - 0.3, roll = R();
      const list = roll < 0.6 ? null : roll < 0.82 ? (alpine ? mounds : null) : rocks;
      const sc = 0.75 + R() * 0.6, m = this._m4(p.x, y, p.z, R() * 6, sc, sc, sc, (R() - 0.5) * 0.2, (R() - 0.5) * 0.2);
      list?.push(m);
    }
    // Trees: their own seeded sequence, kept clear of the rocks, the landmark and the start gate.
    const clear = rocks.map((m) => ({ x: m.elements[12], z: m.elements[14], r: 2.5 }));
    const spot = (i, lat, r) => { const p = this.pointAt(i, lat); clear.push({ x: p.x, z: p.z, r }); };
    for (const s of [-1, 1]) spot(0, s * (hw + 1.8), 3);
    if (this.course.landmark === 'lighthouse') spot(Math.round(40 / this.spacing), -(hw + 16), 6);
    else for (const s of [-1, 1]) spot(Math.round(130 / this.spacing), s * (hw + 6), 9);
    this.foliage = new Foliage(this.group, rng(4242));
    this.foliage.plantBanks(this, this.theme.foliage.banks, clear);
    if (alpine) this._instances(mounds, [new THREE.DodecahedronGeometry(1.4, 0).translate(0, 0.6, 0), new THREE.MeshLambertMaterial({ color: pr.mound, flatShading: true })]);
    this._instances(rocks, [new THREE.DodecahedronGeometry(1.6, 0).scale(1.3, 0.8, 1.1).translate(0, 0.9, 0),
      new THREE.MeshStandardMaterial({ color: pr.stone, flatShading: true, roughness: 1 })]);

    if (alpine) {
      // ice floes in the open water beyond the banks
      const b = this.bounds, floes = [];
      for (let k = 0; k < 400 && floes.length < 90; k++) {
        const x = b.min.x - 120 + R() * (b.max.x - b.min.x + 240), z = b.min.z - 120 + R() * (b.max.z - b.min.z + 240);
        let d = Infinity;
        for (let i = 0; i < this.N; i += 6) d = Math.min(d, (this.pos[i].x - x) ** 2 + (this.pos[i].z - z) ** 2);
        if (Math.sqrt(d) < hw + 54) continue;
        const sc = 1.5 + R() * 3.5;
        floes.push(this._m4(x, 0, z, R() * 6, sc * (1 + R()), sc * (0.35 + R() * 0.4), sc));
      }
      this._instances(floes, [new THREE.DodecahedronGeometry(1, 0),
        new THREE.MeshStandardMaterial({ color: pr.floe, emissive: pr.iceGlow, emissiveIntensity: 0.25, roughness: 0.3, flatShading: true })]);
    }
  }

  _buildScenery() {
    const R = this.rand, c = this.center, alpine = this.theme.decor === 'alpine', pr = this.theme.props;
    const big = [], small = [], shapes = [];
    const n = alpine ? 26 : 16;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + R() * 0.3;
      const d = (alpine ? 580 : 520) + R() * (alpine ? 380 : 420);
      const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
      const clear = Math.hypot(x - SHOWCASE.x, z - SHOWCASE.z) - 60;
      if (alpine) {
        const r = Math.min(90 + R() * 120, clear / 1.2), h = 150 + R() * 200, rz = r * (0.8 + R() * 0.4);
        if (r < 40) continue;
        big.push(this._m4(x, -2, z, 0, r, h, rz));
        shapes.push([x, -2, z, r, h, rz]);
        small.push(this._m4(x, -2 + h * 0.56, z, 0, r * 0.47, h * 0.44, rz * 0.47));
      } else {
        const r = Math.min(30 + R() * 60, clear / 1.6), rz = r * (0.7 + R() * 0.5);
        if (r < 15) continue;
        const h = 12 + R() * 40;
        big.push(this._m4(x, -1, z, 0, r, h, rz));
        shapes.push([x, -1, z, r, h, rz]);
        small.push(this._m4(x, -0.3, z, 0, r * 1.12, 2, rz * 1.12));
      }
    }
    const mat = (col) => new THREE.MeshLambertMaterial({ color: col, flatShading: true });
    if (alpine) {
      const peak = new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0);
      this._instances(big, [peak, mat(pr.hill)]);
      this._instances(small, [peak, mat(pr.hillRim)]);
    } else {
      this._instances(big, [new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(pr.hill)]);
      this._instances(small, [new THREE.CylinderGeometry(1, 1, 1, 16), mat(pr.hillRim)]);
    }
    // far forests: over the hills, or up the course-facing side of the peaks
    const far = this.theme.foliage.far;
    for (const sh of shapes) {
      if (alpine) this.foliage.plantCone(...sh, c.x, c.z, far);
      else this.foliage.plantDome(...sh, far);
    }
    this.foliage.finish();
  }

  // Squared distance from each texel of the lane-map grid to the centre line, out to maxD, using chords
  // `step` samples long. Also the lap position (sample index) and the signed lateral offset of the closest point.
  _distField({ W, H, minX, minZ, texel }, step, maxD) {
    const best = new Float32Array(W * H).fill(maxD * maxD);
    const at = new Float32Array(W * H).fill(-1), lat = new Float32Array(W * H);
    const N = this.N, r = Math.ceil(maxD / texel);
    for (let i = 0; i < N; i += step) {
      const a = this.pos[i], c = this.pos[(i + step) % N];
      const ex = c.x - a.x, ez = c.z - a.z, el2 = ex * ex + ez * ez;
      const cx = Math.floor((a.x - minX) / texel), cz = Math.floor((a.z - minZ) / texel);
      const x0 = Math.max(0, cx - r), x1 = Math.min(W - 1, cx + r + 2), z0 = Math.max(0, cz - r), z1 = Math.min(H - 1, cz + r + 2);
      for (let pz = z0; pz <= z1; pz++) {
        const dz = minZ + (pz + 0.5) * texel - a.z;
        for (let px = x0; px <= x1; px++) {
          const dx = minX + (px + 0.5) * texel - a.x;
          let u = (dx * ex + dz * ez) / el2;
          u = u < 0 ? 0 : u > 1 ? 1 : u;
          const qx = dx - ex * u, qz = dz - ez * u, d2 = qx * qx + qz * qz, o = pz * W + px;
          if (d2 >= best[o]) continue;
          best[o] = d2;
          at[o] = i + u * step;
          lat[o] = qz * ex - qx * ez;
        }
      }
    }
    return { best, at, lat };
  }

  // Top-down maps for the water shader, 0.8 units per texel over the course bounds plus the bed's open-sea slope.
  // laneTex: R = signed lateral offset / laneMaxD, GB = lane tangent. phaseTex: RG = cos/sin of the distance along the lap.
  // bedTex: see _buildBedMap.
  _buildLaneMap() {
    const t0 = performance.now();
    const maxD = this.laneMaxD = this.halfWidth * 2.2, texel = 0.8, b = this.bounds, m = this.halfWidth + 76;
    const minX = b.min.x - m, minZ = b.min.z - m;
    const W = Math.ceil((b.max.x - b.min.x + 2 * m) / texel), H = Math.ceil((b.max.z - b.min.z + 2 * m) / texel);
    const grid = { W, H, minX, minZ, texel };
    this.laneRect = new THREE.Vector4(minX, minZ, 1 / (W * texel), 1 / (H * texel));
    const periods = Math.max(1, Math.round(this.length / 16));
    this.phaseK = (2 * Math.PI * periods) / this.length;
    const N = this.N, { best, at, lat } = this._distField(grid, 3, maxD);
    const L = new Uint8Array(W * H * 4), P = new Uint8Array(W * H * 4);
    const enc = (v) => Math.round(128 + 127 * Math.max(-1, Math.min(1, v)));
    const w = (2 * Math.PI * periods) / N;
    for (let o = 0; o < W * H; o++) {
      const o4 = o * 4;
      L[o4 + 3] = P[o4 + 3] = 255;
      if (at[o] < 0) { L[o4] = 255; L[o4 + 1] = L[o4 + 2] = P[o4] = P[o4 + 1] = 128; continue; }
      const k = Math.floor(at[o]), f = at[o] - k, t1 = this.tan[k % N], t2 = this.tan[(k + 1) % N];
      const tx = t1.x + (t2.x - t1.x) * f, tz = t1.z + (t2.z - t1.z) * f, tl = Math.hypot(tx, tz) || 1;
      L[o4] = enc((Math.sign(lat[o]) * Math.sqrt(best[o])) / maxD);
      L[o4 + 1] = enc(tx / tl); L[o4 + 2] = enc(tz / tl);
      P[o4] = enc(Math.cos(at[o] * w)); P[o4 + 1] = enc(Math.sin(at[o] * w));
    }
    this.laneTex = dataTex(L, W, H);
    this.phaseTex = dataTex(P, W, H);
    this.bedTex = dataTex(this._buildBedMap(grid, best, at), W, H);
    this.laneMapMs = performance.now() - t0;
  }

  // Water bed on the lane-map grid. R = sqrt(depth / maxDepth) (the root keeps steps in the shallows
  // under 3 cm), G = ambient occlusion (1 = open), B = bed type (0 sand, 1 rock).
  // The depth profile follows the bank mesh: the bank crosses the waterline at hw - 0.3 on the lane side and
  // near hw + 41 on the outer side, where it drops to its toe 2.5 m down at hw + 46. Past the toe the sea floor
  // falls to maxDepth within 28 m, so texels at the rect edge (and the clamped sea beyond) are all deep.
  _buildBedMap(grid, laneBest, laneAt) {
    const { W, H, minX, minZ, texel } = grid, hw = this.halfWidth, { maxDepth, laneDepth } = this.theme.water;
    const shore = hw - 0.3, outShore = hw + 41, toe = hw + 46, sea = toe + 28;
    // Past the lane map only the outer shore needs the distance, so it comes from a 4x coarser grid, bilinearly.
    const CW = Math.ceil(W / 4) + 1, CH = Math.ceil(H / 4) + 1;
    const coarse = this._distField({ W: CW, H: CH, minX, minZ, texel: texel * 4 }, 6, sea).best.map(Math.sqrt);
    const farAt = (px, pz) => {
      const fx = Math.max(0, (px + 0.5) / 4 - 0.5), fz = Math.max(0, (pz + 0.5) / 4 - 0.5);
      const ix = Math.floor(fx), iz = Math.floor(fz), ux = fx - ix, uz = fz - iz, o = iz * CW + ix;
      const a = coarse[o] + (coarse[o + 1] - coarse[o]) * ux, b = coarse[o + CW] + (coarse[o + CW + 1] - coarse[o + CW]) * ux;
      return a + (b - a) * uz;
    };
    const depth = new Float32Array(W * H), ao = new Float32Array(W * H).fill(1), rock = new Float32Array(W * H);
    const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const cx = (px) => minX + (px + 0.5) * texel, cz = (pz) => minZ + (pz + 0.5) * texel;
    for (let pz = 0, o = 0; pz < H; pz++) {
      const z = cz(pz);
      for (let px = 0; px < W; px++, o++) {
        const d = laneAt[o] >= 0 ? Math.sqrt(laneBest[o]) : farAt(px, pz);
        let h;
        if (d < shore) {
          const u = Math.min(1, (shore - d) / (shore * 0.8));
          h = laneDepth * u * u * (3 - 2 * u);
          ao[o] = 1 - 0.3 * (1 - sstep(0, 3.5, shore - d));
        } else if (d < outShore) {
          h = 0;
        } else {
          h = 2.5 * Math.min(1, (d - outShore) / (toe - outShore)) + (maxDepth - 2.5) * sstep(toe, sea, d);
          ao[o] = 1 - 0.3 * (1 - sstep(0, 3.5, d - outShore));
        }
        if (h > 0 && h < maxDepth) h *= 1 + 0.22 * fbm(cx(px), z);
        depth[o] = h;
      }
    }
    // Visit the texels within `rad` of (x, z) with their distance.
    const around = (x, z, rad, f) => {
      const x0 = Math.max(0, Math.floor((x - rad - minX) / texel)), x1 = Math.min(W - 1, Math.ceil((x + rad - minX) / texel));
      const z0 = Math.max(0, Math.floor((z - rad - minZ) / texel)), z1 = Math.min(H - 1, Math.ceil((z + rad - minZ) / texel));
      for (let pz = z0; pz <= z1; pz++) for (let px = x0; px <= x1; px++) {
        const dr = Math.hypot(cx(px) - x, cz(pz) - z);
        if (dr < rad) f(pz * W + px, dr, cx(px), cz(pz));
      }
    };
    // pits in the lane bed, faded out towards the shore
    const R = this.rand;
    for (let k = Math.round(this.length / 110); k > 0; k--) {
      const p = this.pointAt(Math.floor(R() * this.N), (R() - 0.5) * 1.2 * hw), rad = 3 + R() * 4, amp = 1.2 + R() * 1.8;
      around(p.x, p.z, rad * 2.2, (o, dr) => { depth[o] += amp * Math.exp(-((dr / rad) ** 2)) * Math.min(1, depth[o] / 1.5); });
    }
    // shoals and rock bed around the rocks
    for (const { x, z, r } of this.obstacles) {
      around(x, z, r * 3.2, (o, dr, px, pz) => {
        const s = sstep(r * 0.9, r * 3.2, dr);
        depth[o] = Math.min(depth[o], 0.12 + (depth[o] - 0.12) * s);
        rock[o] = Math.max(rock[o], 1 - sstep(r * 1.2, r * 2.6, dr + fbm(px * 1.7, pz * 1.7) * r * 0.5));
      });
    }
    for (const { x, z, r, k } of this.shade) {
      around(x, z, r * 2.4, (o, dr) => { ao[o] *= 1 - k * (1 - sstep(r * 0.8, r * 2.4, dr)); });
    }
    const B = new Uint8Array(W * H * 4), u8 = (v) => Math.round(255 * Math.max(0, Math.min(1, v)));
    for (let o = 0; o < W * H; o++) {
      B[o * 4] = u8(Math.sqrt(depth[o] / maxDepth));
      B[o * 4 + 1] = u8(ao[o]);
      B[o * 4 + 2] = u8(rock[o]);
      B[o * 4 + 3] = 255;
    }
    return B;
  }
}
