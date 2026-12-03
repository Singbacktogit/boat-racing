import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';
import { ROLE } from '../palette.js';
import { waveHeight } from './water.js';
import { SHOWCASE } from './world.js';

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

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
    const res = new Set([this.laneTex, this.phaseTex]);
    this.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry) res.add(o.geometry);
      for (const m of [].concat(o.material || [])) { res.add(m); if (m.map) res.add(m.map); }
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
    const checker = canvasTex(256, 64, (g, w, hh) => {
      const s = 16;
      for (let x = 0; x < w / s; x++) for (let y = 0; y < hh / s; y++) {
        g.fillStyle = (x + y) % 2 ? '#111' : '#fff';
        g.fillRect(x * s, y * s, s, s);
      }
    });
    checker.wrapS = checker.wrapT = THREE.RepeatWrapping;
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
    const bannerTex = canvasTex(1024, 128, (g, w, hh) => {
      const s = 32;
      for (let x = 0; x < w / s; x++) for (let y = 0; y < hh / s; y++) {
        g.fillStyle = (x + y) % 2 ? '#111' : '#fff';
        g.fillRect(x * s, y * s, s, s);
      }
      g.fillStyle = ROLE.uiPanel;
      g.fillRect(w * 0.25, 10, w * 0.5, hh - 20);
      g.fillStyle = ROLE.uiAccent;
      g.font = 'italic bold 84px Impact, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('TIDE RUSH', w / 2, hh / 2 + 4);
    });
    const banner = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 6, 3.4, 0.6),
      new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.6 }));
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
    const tex = canvasTex(128, 192, (g, w, h) => {
      const grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#ff7a1a'); grd.addColorStop(1, '#ffd23f');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#fff'; g.lineWidth = 14; g.lineCap = 'round'; g.lineJoin = 'round';
      for (let k = 0; k < 3; k++) {
        const y = 30 + k * 55;
        g.beginPath(); g.moveTo(20, y); g.lineTo(w / 2, y + 36); g.lineTo(w - 20, y); g.stroke();
      }
    });
    const mat = new THREE.MeshBasicMaterial({ map: tex });
    const baseMat = new THREE.MeshLambertMaterial({ color: 0x553311 });
    for (const [f, lat] of this.course.layout.boostPads) {
      const i = this.featureIdx(f);
      const pad = { idx: i, lat, len: 9, w: 6 };
      const p = this.pointAt(i, lat);
      const g = new THREE.Group();
      const top = new THREE.Mesh(new THREE.PlaneGeometry(6, 9), mat);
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

  _buildDecor() {
    const hw = this.halfWidth, R = this.rand, alpine = this.theme.decor === 'alpine', pr = this.theme.props;
    const trees = [], rocks = [], bushes = [];
    for (let i = 0; i < this.N; i += alpine ? 8 : 11) {
      const side = R() < 0.5 ? -1 : 1;
      const off = hw + 6 + R() * 26;
      const p = this.pointAt(i, side * off);
      if (this.minDist(p.x, p.z) < hw + 4) continue;
      const y = this._bankY(i, off) - 0.3, roll = R();
      const list = roll < 0.6 ? trees : roll < 0.82 ? bushes : rocks;
      const sc = 0.75 + R() * 0.6;
      list.push(this._m4(p.x, y, p.z, R() * 6, sc, sc, sc, (R() - 0.5) * 0.2, (R() - 0.5) * 0.2));
    }
    const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
    const cone = (r, h, y, seg = 8) => new THREE.ConeGeometry(r, h, seg).translate(0, y, 0);
    if (alpine) {
      this._instances(trees,
        [new THREE.CylinderGeometry(0.35, 0.5, 3, 6).translate(0, 1.5, 0), lam(pr.trunk)],
        [mergeGeometries([cone(3, 4.5, 4.5), cone(2.3, 3.8, 7), cone(1.5, 3.2, 9.3)]), lam(pr.canopy, { flatShading: true })],
        [mergeGeometries([cone(1.8, 1.6, 6.15), cone(1.4, 1.4, 8.4), cone(0.95, 1.3, 10.4)]), lam(pr.canopyTop, { flatShading: true })]);
      this._instances(bushes, [new THREE.DodecahedronGeometry(1.4, 0).translate(0, 0.6, 0), lam(pr.bush, { flatShading: true })]);
    } else {
      this._instances(trees,
        [new THREE.CylinderGeometry(0.3, 0.5, 7, 6).translate(0, 3.5, 0), lam(pr.trunk)],
        [cone(3.6, 1.6, 7.4, 7), lam(pr.canopy, { flatShading: true })],
        [cone(2.3, 1.3, 8.1, 6), lam(pr.canopyTop, { flatShading: true })]);
      this._instances(bushes, [new THREE.IcosahedronGeometry(1.5, 0).translate(0, 0.8, 0), lam(pr.bush, { flatShading: true })]);
    }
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
    const big = [], small = [];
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
        small.push(this._m4(x, -2 + h * 0.56, z, 0, r * 0.47, h * 0.44, rz * 0.47));
      } else {
        const r = Math.min(30 + R() * 60, clear / 1.6), rz = r * (0.7 + R() * 0.5);
        if (r < 15) continue;
        big.push(this._m4(x, -1, z, 0, r, 12 + R() * 40, rz));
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
  }

  // Top-down lane map for the water shader, 0.8 units per texel over the course bounds.
  // laneTex: R = signed lateral offset / laneMaxD, GB = lane tangent. phaseTex: RG = cos/sin of the distance along the lap.
  _buildLaneMap() {
    const t0 = performance.now();
    const maxD = this.laneMaxD = this.halfWidth * 2.2, texel = 0.8, b = this.bounds, m = maxD + 8;
    const minX = b.min.x - m, minZ = b.min.z - m;
    const W = Math.ceil((b.max.x - b.min.x + 2 * m) / texel), H = Math.ceil((b.max.z - b.min.z + 2 * m) / texel);
    this.laneRect = new THREE.Vector4(minX, minZ, 1 / (W * texel), 1 / (H * texel));
    const periods = Math.max(1, Math.round(this.length / 16));
    this.phaseK = (2 * Math.PI * periods) / this.length;
    const best = new Float32Array(W * H).fill(maxD * maxD);
    const at = new Float32Array(W * H).fill(-1), lat = new Float32Array(W * H);
    const N = this.N, step = 3, r = Math.ceil(maxD / texel);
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
    const tex = (data) => {
      const t = new THREE.DataTexture(data, W, H);
      t.magFilter = t.minFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      return t;
    };
    this.laneTex = tex(L);
    this.phaseTex = tex(P);
    this.laneMapMs = performance.now() - t0;
  }
}
