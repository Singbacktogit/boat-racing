import * as THREE from 'three';
import { PALETTE } from '../palette.js';
import { atlas, frameTexture, frameUV } from '../gfx/atlas.js';

const { jade, sky, sand, ink, foam } = PALETTE;

// Every particle look, by name. book: the atlas flipbook it plays ('dot' is the plain soft dot). fps: 0 plays the
// book once over the particle's life, more loops it at that rate. size in metres, life in seconds (each particle
// jitters both by +-15%), grav in m/s^2 (negative rises), spin: the most rad/s a particle turns, from a random
// start angle. color: a palette token, or a list to pick from per particle. burst: { n, h, up: [lo, hi] } is the
// default count and velocity spread of burst(): +-h/2 sideways, lo..hi upward.
export const PRESETS = {
  wake: { book: 'spray', color: sky[50], size: 1.1, life: 0.9, grav: 3, spin: 2 },
  spray: { book: 'spray', color: sky[50], size: 1.6, life: 0.9, grav: 18, spin: 3, burst: { n: 16, h: 9, up: [3, 8] } },
  splash: { book: 'splash', color: foam, size: 5.5, life: 0.7, grav: 0, burst: { n: 1, h: 2, up: [0.3, 1.2] } },
  deluge: { book: 'spray', color: sky[100], size: 2, life: 1, grav: 16, spin: 3, burst: { n: 30, h: 14, up: [4, 14] } },
  foam: { book: 'foam', color: foam, size: 1.5, life: 0.7, grav: 16, spin: 2, burst: { n: 8, h: 6, up: [4, 8] } },
  bubbles: { book: 'foam', color: sky[200], size: 1.1, life: 0.6, grav: 6, spin: 2, burst: { n: 20, h: 12, up: [0, 8] } },
  boost: { book: 'sparkle', color: sand[200], size: 1.2, life: 0.3, grav: 0, spin: 5 },
  overdrive: { book: 'sparkle', color: sand[400], size: 1.2, life: 0.3, grav: 0, spin: 5 },
  drift: { book: 'sparkle', color: sky[300], size: 0.8, life: 0.35, grav: 12, spin: 6, burst: { n: 1, h: 4, up: [3, 6] } },
  driftHot: { book: 'sparkle', color: sand[400], size: 0.8, life: 0.35, grav: 12, spin: 6, burst: { n: 1, h: 4, up: [3, 6] } },
  gold: { book: 'sparkle', color: sand[300], size: 0.9, life: 0.5, grav: 0, fps: 14 },
  immune: { book: 'sparkle', color: jade[200], size: 0.9, life: 0.5, grav: 0, fps: 14 },
  heal: { book: 'sparkle', color: jade[200], size: 1.2, life: 1, grav: 2, fps: 14, burst: { n: 24, h: 8, up: [3, 8] } },
  confetti: { book: 'sparkle', color: [jade[300], sky[300], sand[300]], size: 1, life: 0.6, grav: 10, spin: 6, burst: { n: 14, h: 12, up: [0, 8] } },
  blast: { book: 'puff', color: [ink[400], sand[400], foam], size: 2.2, life: 0.9, grav: 14, spin: 2, burst: { n: 26, h: 16, up: [3, 13] } },
  smoke: { book: 'puff', color: ink[300], size: 1.4, life: 1.2, grav: -1, spin: 1 },
  ink: { book: 'puff', color: ink[900], size: 1.8, life: 0.8, grav: -1, spin: 1 },
  inkCloud: { book: 'puff', color: ink[900], size: 3, life: 1, grav: 0, spin: 0.5 },
  wind: { book: 'dot', color: sky[100], size: 0.6, life: 0.4, grav: 0 },
  trail: { book: 'spray', color: foam, size: 0.9, life: 0.5, grav: 0, spin: 2 },
  eel: { book: 'dot', color: jade[300], size: 0.7, life: 0.4, grav: 0 },
  swirl: { book: 'spray', color: sky[200], size: 0.8, life: 0.6, grav: 0, spin: 3 },
};
const NAMES = Object.keys(PRESETS);
const KIND = Object.fromEntries(NAMES.map((n, i) => [n, i]));

// CPU particles (struct of arrays, live ones packed in 0..n-1) drawn as one THREE.Points over the atlas page.
// Per-vertex attributes: position, aColor (rgb), aParams = (size, alpha, frame, rotation); frame indexes uRects,
// the uv rect (u0, v0, du, dv) of every frame of every book the presets use.
export class Particles {
  constructor(scene, max = 6000) {
    this.max = max; this.n = 0;
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.c = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.rot = new Float32Array(max);
    this.spin = new Float32Array(max);
    this.kind = new Uint8Array(max);

    // Per-kind tables, indexed by KIND. A book's frames sit back to back in `rects`.
    const rects = [], firstOf = {};
    for (const book of new Set(NAMES.map((n) => PRESETS[n].book))) {
      const fb = atlas.flipbooks[book];
      if (!fb) throw new Error(`particles: no flipbook "${book}" in the atlas`);
      firstOf[book] = rects.length;
      for (let i = 0; i < fb.count; i++) rects.push(frameUV(`${book}_${i}`));
    }
    const map = frameTexture(`${PRESETS[NAMES[0]].book}_0`);
    for (const n of NAMES) if (frameTexture(`${PRESETS[n].book}_0`) !== map) throw new Error(`particles: "${PRESETS[n].book}" is on another atlas page`);
    const K = NAMES.length;
    this.k = { first: new Float32Array(K), count: new Float32Array(K), fps: new Float32Array(K), grav: new Float32Array(K) };
    this.kColors = [];
    NAMES.forEach((n, i) => {
      const pr = PRESETS[n];
      this.k.first[i] = firstOf[pr.book]; this.k.count[i] = atlas.flipbooks[pr.book].count;
      this.k.fps[i] = pr.fps ?? 0; this.k.grav[i] = pr.grav ?? 0;
      this.kColors[i] = [].concat(pr.color).map((hex) => new THREE.Color(hex));
    });

    const geo = this.geo = new THREE.BufferGeometry();
    const dyn = (size) => new THREE.BufferAttribute(new Float32Array(max * size), size).setUsage(THREE.DynamicDrawUsage);
    this.aPos = dyn(3); this.aCol = dyn(3); this.aParams = dyn(4);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aColor', this.aCol);
    geo.setAttribute('aParams', this.aParams);
    geo.setDrawRange(0, 0);

    const pointScale = () => window.innerHeight * 0.5 * Math.min(window.devicePixelRatio, 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      defines: { RECTS: rects.length },
      uniforms: { uScale: { value: pointScale() }, uRects: { value: rects }, uMap: { value: map } },
      vertexShader: `
        attribute vec3 aColor; attribute vec4 aParams;
        uniform float uScale; uniform vec4 uRects[RECTS];
        varying vec3 vC; varying float vA; varying vec4 vRect; varying vec2 vRot;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = min(aParams.x * uScale / max(0.1, -mv.z), 90.0);
          gl_Position = projectionMatrix * mv;
          vA = aParams.y * smoothstep(3.0, 9.0, -mv.z); vC = aColor;
          vRect = uRects[int(aParams.z + 0.5)];
          vRot = vec2(cos(aParams.w), sin(aParams.w));
        }`,
      // gl_PointCoord runs top-down and the atlas v runs bottom-up, hence 1 - q.y. The rotated square only ever
      // reads its inscribed circle (d <= 0.5), so the sprite never shows its frame corners.
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vC; varying float vA; varying vec4 vRect; varying vec2 vRot;
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          if (d > 0.5) discard;
          vec2 q = vec2(vRot.x * c.x - vRot.y * c.y, vRot.y * c.x + vRot.x * c.y) + 0.5;
          vec4 t = texture2D(uMap, vRect.xy + vec2(q.x, 1.0 - q.y) * vRect.zw);
          gl_FragColor = vec4(vC * t.rgb, t.a * smoothstep(0.5, 0.42, d) * vA);
          #include <colorspace_fragment>
        }`,
    });
    window.addEventListener('resize', () => { mat.uniforms.uScale.value = pointScale(); });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  // One particle of preset `name`; scale multiplies the preset size.
  emit(name, x, y, z, vx, vy, vz, scale = 1) {
    const kd = KIND[name];
    if (kd === undefined) throw new Error(`particles: no preset "${name}"`);
    if (this.n >= this.max) return;
    const pr = PRESETS[name], i = this.n++, i3 = i * 3;
    const cols = this.kColors[kd], col = cols.length > 1 ? cols[(Math.random() * cols.length) | 0] : cols[0];
    this.p[i3] = x; this.p[i3 + 1] = y; this.p[i3 + 2] = z;
    this.v[i3] = vx; this.v[i3 + 1] = vy; this.v[i3 + 2] = vz;
    this.c[i3] = col.r; this.c[i3 + 1] = col.g; this.c[i3 + 2] = col.b;
    this.life[i] = this.maxLife[i] = pr.life * (0.85 + Math.random() * 0.3);
    this.size[i] = pr.size * scale * (0.85 + Math.random() * 0.3);
    const spin = pr.spin ?? 0;
    this.rot[i] = spin ? Math.random() * Math.PI * 2 : 0;
    this.spin[i] = (Math.random() * 2 - 1) * spin;
    this.kind[i] = kd;
  }

  // n particles of preset `name` thrown from one point with the preset's burst spread.
  burst(name, x, y, z, n = PRESETS[name].burst.n) {
    const { h, up: [lo, hi] } = PRESETS[name].burst;
    for (let k = 0; k < n; k++) {
      this.emit(name, x, y, z, (Math.random() - 0.5) * h, lo + Math.random() * (hi - lo), (Math.random() - 0.5) * h);
    }
  }

  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }

  _copy(from, to) {
    const f3 = from * 3, t3 = to * 3;
    for (let k = 0; k < 3; k++) { this.p[t3 + k] = this.p[f3 + k]; this.v[t3 + k] = this.v[f3 + k]; this.c[t3 + k] = this.c[f3 + k]; }
    this.life[to] = this.life[from]; this.maxLife[to] = this.maxLife[from]; this.size[to] = this.size[from];
    this.rot[to] = this.rot[from]; this.spin[to] = this.spin[from]; this.kind[to] = this.kind[from];
  }

  update(dt) {
    const { p, v, life, maxLife, rot, spin, kind, k: K } = this;
    let i = 0;
    while (i < this.n) {
      life[i] -= dt;
      if (life[i] <= 0) { this._copy(--this.n, i); continue; }
      const i3 = i * 3;
      v[i3 + 1] -= K.grav[kind[i]] * dt;
      p[i3] += v[i3] * dt; p[i3 + 1] += v[i3 + 1] * dt; p[i3 + 2] += v[i3 + 2] * dt;
      rot[i] += spin[i] * dt;
      i++;
    }
    const n = this.n, P = this.aPos.array, Cc = this.aCol.array, Q = this.aParams.array;
    P.set(p.subarray(0, n * 3)); Cc.set(this.c.subarray(0, n * 3));
    for (let j = 0; j < n; j++) {
      const j4 = j * 4, kd = kind[j], a = life[j] / maxLife[j], count = K.count[kd], fps = K.fps[kd];
      const f = fps > 0 ? ((maxLife[j] - life[j]) * fps | 0) % count : Math.min(count - 1, (1 - a) * count | 0);
      Q[j4] = this.size[j] * (1.6 - 0.6 * a);
      Q[j4 + 1] = Math.min(1, a * 1.5);
      Q[j4 + 2] = K.first[kd] + f;
      Q[j4 + 3] = rot[j];
    }
    // upload only the live prefix, not all `max` slots
    if (n) for (const at of [this.aPos, this.aCol, this.aParams]) {
      at.clearUpdateRanges(); at.addUpdateRange(0, n * at.itemSize); at.needsUpdate = true;
    }
    this.geo.setDrawRange(0, n);
  }
}
