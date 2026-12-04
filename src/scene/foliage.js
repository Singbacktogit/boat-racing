import * as THREE from 'three';
import { PALETTE } from '../palette.js';
import { defineSprite, buildAtlas, frameTexture, frameUV } from '../gfx/atlas.js';

// Trees: a species table, placement on the banks and the far shores, and two levels of detail.
//
// Near trees are one merged geometry per species (bark tube + leaf cards, all on one atlas page), drawn as an
// InstancedMesh with an alpha-tested, alpha-to-coverage Lambert material. Leaf cards carry normals that point out
// of the crown, so a canopy shades as a volume; the lighting adds wrap and a back-lit translucency term.
// Far trees are impostors: at load every species is rendered from VIEWS azimuths into albedo and object-space
// normal frames that go onto a late atlas page. An impostor is a quad turned to the camera about the tree's up
// axis that blends the two nearest views and is lit with the baked normals by the same lighting as the near mesh.
//
// LOD: between LOD.x and LOD.y metres from the camera both levels draw with complementary screen-space dither
// (a pixel is near-mesh where dither >= fade, impostor where dither < fade), so the swap is a 20 m crossfade
// instead of a pop. The impostor mesh holds every tree and collapses the quads nearer than LOD.x in its vertex
// shader; the near mesh holds only the trees within LOD.y + MARGIN, re-picked on the CPU whenever the camera has
// moved more than REPICK metres. One draw per species per level, plus one shadow draw for the near mesh, which
// casts from its trees within SHADOW m only. Impostors cast no shadow.
//
// Wind: WIND is one plain object behind a GLSL struct uniform, held by reference by every foliage material
// (like HEIGHT_FOG). Each species bends by height (amp * (h / height)^stiffness, swaying at freq) and its leaf
// vertices flutter (aFlutter weights them). The shadow depth material bends the same way.

const { jade, sand, sky, foam } = PALETTE;
const VIEWS = 8;
const LOD = new THREE.Vector2(90, 110);
const MARGIN = 10, REPICK = 5, SHADOW = 70;
export const WIND = { dir: new THREE.Vector2(0.8, 0.6), strength: 1, time: 0 };
const IMPOSTOR_STATS = { ms: 0 };

// ---------- sprites (drawn base at the bottom, tip at the top, so the card's spine runs along v) ----------

function lcg(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }

defineSprite('frond', {
  w: 64, h: 256,
  draw(g, w, h) {
    const r = lcg(11), cx = w / 2;
    g.lineCap = 'round';
    for (let k = 0; k < 36; k++) {
      const t = (k + 1) / 37, y = h - 4 - t * (h - 12), L = (cx - 3) * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.92)) ** 0.6;
      for (const s of [-1, 1]) {
        const tip = [cx + s * L, y - L * 0.6 - r() * 4];
        g.fillStyle = t < 0.25 ? jade[600] : (k + (s > 0)) % 2 ? jade[400] : jade[500];
        g.beginPath();
        g.moveTo(cx, y + 2.5);
        g.quadraticCurveTo(cx + s * L * 0.5, y - L * 0.15 + 2.5, tip[0], tip[1]);
        g.quadraticCurveTo(cx + s * L * 0.45, y - L * 0.35 - 2.5, cx, y - 2.5);
        g.fill();
      }
    }
    g.strokeStyle = jade[700]; g.lineWidth = 3;
    g.beginPath(); g.moveTo(cx, h); g.lineTo(cx, 6); g.stroke();
  },
});

defineSprite('leafCluster', {
  w: 128, h: 128,
  draw(g, w, h) {
    const r = lcg(23), shades = [jade[600], jade[500], jade[400], jade[300]];
    const leaves = [];
    for (let k = 0; k < 16; k++) {
      const a = k * 2.399 + r() * 0.4, d = 8 + r() * 30, len = 24 + r() * 10;
      leaves.push({ a, x: w / 2 + Math.cos(a) * d, y: h / 2 + Math.sin(a) * d, len, wid: len * (0.45 + r() * 0.12) });
    }
    leaves.sort((p, q) => q.y - p.y); // lower leaves first, upper ones (lighter) on top
    for (const L of leaves) {
      const lift = 1 - L.y / h;
      g.save();
      g.translate(L.x, L.y); g.rotate(L.a);
      g.fillStyle = shades[Math.min(3, Math.floor(lift * 3.2 + r() * 0.8))];
      g.beginPath();
      g.moveTo(-L.len / 2, 0);
      g.quadraticCurveTo(0, -L.wid, L.len / 2, 0);
      g.quadraticCurveTo(0, L.wid, -L.len / 2, 0);
      g.fill();
      g.strokeStyle = jade[700]; g.globalAlpha = 0.45; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(-L.len / 2, 0); g.lineTo(L.len / 2 - 2, 0); g.stroke();
      g.restore();
    }
  },
});

function needles(g, w, h, seed) {
  const r = lcg(seed), cx = w / 2;
  g.lineCap = 'round';
  for (const [col, lw, k] of [[jade[800], 2.4, 1], [jade[700], 2, 0.85], [jade[600], 1.6, 0.6], [jade[500], 1.2, 0.35]]) {
    g.strokeStyle = col; g.lineWidth = lw;
    for (let y = h - 6; y > 8; y -= 3) {
      const t = (h - y) / h, W = (cx - 2) * Math.sin(Math.PI * (0.12 + 0.88 * t)) ** 0.7 * k;
      for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(cx + s * r() * 3, y);
        g.lineTo(cx + s * W * (0.75 + 0.25 * r()), y - W * 0.45 - r() * 3); g.stroke();
      }
    }
  }
  g.strokeStyle = sand[800]; g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(cx, h); g.lineTo(cx, h * 0.25); g.stroke();
}

defineSprite('needles', { w: 64, h: 128, draw: (g, w, h) => needles(g, w, h, 31) });
defineSprite('needlesSnow', {
  w: 64, h: 128,
  draw(g, w, h) {
    needles(g, w, h, 37);
    const r = lcg(41);
    for (let k = 0; k < 14; k++) {
      const y = h - 10 - k * 8 - r() * 4, x = w / 2 + (r() - 0.6) * 22 * (1 - k / 16), rx = 7 + r() * 8 * (1 - k / 18), ry = 4 + r() * 3;
      g.fillStyle = sky[100]; g.beginPath(); g.ellipse(x, y + 1.5, rx, ry, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = foam; g.beginPath(); g.ellipse(x, y, rx * 0.9, ry * 0.8, 0, 0, Math.PI * 2); g.fill();
    }
  },
});

defineSprite('barkPalm', {
  w: 32, h: 128,
  draw(g, w, h) {
    g.fillStyle = sand[700]; g.fillRect(0, 0, w, h);
    for (let y = 2; y < h; y += 9) {
      g.fillStyle = sand[800]; g.fillRect(0, y, w, 3);
      g.fillStyle = sand[600]; g.fillRect(0, y + 3, w, 1);
    }
  },
});

defineSprite('barkPine', {
  w: 32, h: 128,
  draw(g, w, h) {
    const r = lcg(53);
    g.fillStyle = sand[800]; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 14; k++) {
      g.fillStyle = r() < 0.5 ? sand[900] : sand[700];
      g.fillRect(Math.floor(r() * w), 0, 1 + Math.floor(r() * 2), h);
    }
  },
});

// ---------- near-mesh geometry ----------

// Vertices carry position, normal, uv (already remapped into the atlas frame), colour (ambient occlusion) and
// aFlutter (0 on the bark, up to 1 at leaf tips).
class Geo {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.f = []; this.i = []; }
  vert(p, n, frame, u, v, ao, fl) {
    const r = frameUV(frame);
    this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z);
    this.uv.push(r.x + u * r.z, r.y + v * r.w); this.c.push(ao, ao, ao); this.f.push(fl);
    return this.p.length / 3 - 1;
  }
  // A strip of quads along `spine` (base first), `wide[j]` the full width vector at each spine point.
  // normal(p, t), ao(t) and flutter(t) take t = 0 at the base and 1 at the tip.
  strip(frame, spine, wide, normal, ao, flutter) {
    const n = spine.length, base = this.p.length / 3, q = new THREE.Vector3();
    spine.forEach((s, j) => {
      const t = j / (n - 1);
      for (const side of [-0.5, 0.5]) {
        q.copy(wide[j]).multiplyScalar(side).add(s);
        this.vert(q, normal(q, t), frame, side + 0.5, t, ao(t), flutter(t));
      }
    });
    for (let j = 0; j < n - 1; j++) { const a = base + j * 2; this.i.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  }
  // Bark tube through ring centres `c` with radii `rad`, `seg` sides.
  tube(frame, c, rad, seg, ao) {
    const base = this.p.length / 3, q = new THREE.Vector3(), n = new THREE.Vector3();
    c.forEach((p, j) => {
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        n.set(Math.sin(a), 0, Math.cos(a));
        q.copy(n).multiplyScalar(rad[j]).add(p);
        this.vert(q, n, frame, k / seg, j / (c.length - 1), ao, 0);
      }
    });
    for (let j = 0; j < c.length - 1; j++) for (let k = 0; k < seg; k++) {
      const a = base + j * (seg + 1) + k, b = a + seg + 1;
      this.i.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aFlutter', new THREE.Float32BufferAttribute(this.f, 1));
    g.setIndex(this.i);
    return g;
  }
}

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V3(0, 1, 0);

function buildPalm() {
  const g = new Geo(), r = lcg(101), H = 7.4, lean = 1.3;
  const rings = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => V3(lean * t * t, H * t, 0));
  g.tube('barkPalm', rings, rings.map((_, j) => 0.34 - j * 0.03), 7, 0.85);
  const top = rings[rings.length - 1], crown = V3(top.x, top.y + 0.2, top.z);
  const fronds = [];
  for (let k = 0; k < 10; k++) fronds.push({ yaw: k * 0.628 + r() * 0.3, pitch: 0.55 + r() * 0.25, len: 4.2 + r() * 0.6, droop: 1.9 });
  for (let k = 0; k < 5; k++) fronds.push({ yaw: k * 1.257 + 0.3 + r() * 0.3, pitch: 1.05, len: 3.0 + r() * 0.4, droop: 1.3 });
  for (const f of fronds) {
    const d = V3(Math.sin(f.yaw), 0, Math.cos(f.yaw)), side = V3(d.z, 0, -d.x), spine = [], wide = [];
    let p = crown.clone(), pitch = f.pitch;
    const segs = 6, step = f.len / segs;
    for (let j = 0; j <= segs; j++) {
      spine.push(p.clone());
      // fold the frond into a shallow V: the width vector tips up at the sides
      wide.push(side.clone().multiplyScalar(1.5 * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, 0.2 + j / segs)))));
      pitch -= f.droop / segs;
      p.addScaledVector(d, Math.cos(pitch) * step).addScaledVector(UP, Math.sin(pitch) * step);
    }
    g.strip('frond', spine, wide, (q) => q.clone().sub(crown).setY(0).normalize().multiplyScalar(0.6).add(UP).normalize(),
      (t) => 0.7 + 0.3 * t, (t) => t);
  }
  return g.build();
}

function buildBroadleaf() {
  const g = new Geo(), r = lcg(202), C = V3(0, 4.7, 0), R = V3(2.7, 2.1, 2.7);
  g.tube('barkPalm', [V3(0, 0, 0), V3(0.05, 2, 0), V3(0, 4.2, 0.05)], [0.38, 0.3, 0.2], 6, 0.75);
  const n = 30;
  for (let k = 0; k < n; k++) {
    // a Fibonacci sphere, pulled in a little so the cards fill the crown
    const y = 1 - (2 * (k + 0.5)) / n, rr = Math.sqrt(1 - y * y), a = k * 2.39996;
    const dir = V3(Math.cos(a) * rr, y, Math.sin(a) * rr);
    const c = V3(dir.x * R.x, dir.y * R.y, dir.z * R.z).multiplyScalar(0.72 + r() * 0.12).add(C);
    const nrm = dir.clone().add(V3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.5)).normalize();
    const t1 = new THREE.Vector3().crossVectors(Math.abs(nrm.y) > 0.9 ? V3(1, 0, 0) : UP, nrm).normalize();
    const t2 = new THREE.Vector3().crossVectors(nrm, t1);
    const spin = r() * Math.PI * 2, s = 2.1 + r() * 0.5;
    const ax = t1.clone().multiplyScalar(Math.cos(spin)).addScaledVector(t2, Math.sin(spin)).multiplyScalar(s);
    const ay = t2.clone().multiplyScalar(Math.cos(spin)).addScaledVector(t1, -Math.sin(spin)).multiplyScalar(s);
    const lift = (c.y - (C.y - R.y)) / (2 * R.y);
    g.strip('leafCluster', [c.clone().addScaledVector(ay, -0.5), c.clone().addScaledVector(ay, 0.5)], [ax, ax],
      (q) => V3((q.x - C.x) / R.x, (q.y - C.y) / R.y, (q.z - C.z) / R.z).normalize(),
      () => 0.6 + 0.4 * lift, () => 0.8);
  }
  return g.build();
}

function buildPine(frame) {
  return () => {
    const g = new Geo(), r = lcg(303), T = 7, B = 6;
    g.tube('barkPine', [V3(0, 0, 0), V3(0, 4.5, 0), V3(0, 9.6, 0)], [0.36, 0.22, 0.06], 6, 0.8);
    for (let j = 0; j < T; j++) {
      const u = j / (T - 1), y = 1.5 + u * 7.6, R = 0.55 + 2.8 * (1 - u) ** 0.9;
      for (let b = 0; b < B; b++) {
        const a = (b / B) * Math.PI * 2 + j * 0.52 + r() * 0.3, d = V3(Math.sin(a), 0, Math.cos(a)), side = V3(d.z, 0, -d.x);
        const p0 = d.clone().multiplyScalar(0.15).setY(y + 0.15), p2 = d.clone().multiplyScalar(R).setY(y - 0.32 * R);
        const p1 = p0.clone().lerp(p2, 0.5).setY(y - 0.08 * R);
        const outward = (q) => V3(q.x, 0, q.z).normalize().multiplyScalar(0.8).add(V3(0, 0.6, 0)).normalize();
        const ao = (t) => (0.5 + 0.5 * t) * (0.8 + 0.2 * u);
        const wh = side.clone().multiplyScalar(0.95 * R), wv = UP.clone().multiplyScalar(0.6 * R);
        g.strip(frame, [p0, p1, p2], [wh.clone().multiplyScalar(0.5), wh, wh.clone().multiplyScalar(0.7)], outward, ao, (t) => t);
        g.strip(frame, [p0, p1, p2], [wv.clone().multiplyScalar(0.5), wv, wv.clone().multiplyScalar(0.6)], outward, ao, (t) => t);
      }
    }
    // the leader: two short crossed cards
    for (const a of [0, Math.PI / 2]) {
      const side = V3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(1.1);
      g.strip(frame, [V3(0, 8.9, 0), V3(0, 10.7, 0)], [side, side.clone().multiplyScalar(0.6)], (q) => V3(q.x, 0.8, q.z).normalize(), () => 0.95, (t) => t);
    }
    return g.build();
  };
}

// ---------- species table ----------
// build: the near mesh at scale 1 (base at y = 0). frames: the atlas sprites its material samples (one page).
// height: the wind's reference height. wind: amp (m of bend at `height`), freq (rad/s), stiffness (bend exponent
// over height), flutter (m at leaf tips). tints: palette colours an instance's colour ratio is drawn from, relative
// to `tintBase`, mixed halfway to white. impostor: the bake's frame height in px and its number of azimuth views.
const SPECIES = {
  palm: {
    build: buildPalm, frames: ['frond', 'barkPalm'], height: 8.5,
    wind: { amp: 0.35, freq: 1.1, stiffness: 2.0, flutter: 0.12 },
    tints: [jade[300], jade[400], jade[500]], tintBase: jade[400],
    impostor: { size: 128, views: VIEWS },
  },
  broadleaf: {
    build: buildBroadleaf, frames: ['leafCluster', 'barkPalm'], height: 7,
    wind: { amp: 0.2, freq: 0.9, stiffness: 1.6, flutter: 0.07 },
    tints: [jade[400], jade[500], jade[600]], tintBase: jade[500],
    impostor: { size: 128, views: VIEWS },
  },
  pine: {
    build: buildPine('needles'), frames: ['needles', 'barkPine'], height: 11,
    wind: { amp: 0.22, freq: 0.7, stiffness: 1.8, flutter: 0.05 },
    tints: [jade[600], jade[700], jade[800]], tintBase: jade[700],
    impostor: { size: 128, views: VIEWS },
  },
  snowPine: {
    build: buildPine('needlesSnow'), frames: ['needlesSnow', 'barkPine'], height: 11,
    wind: { amp: 0.14, freq: 0.7, stiffness: 1.8, flutter: 0.03 },
    tints: [jade[700]], tintBase: jade[700],
    impostor: { size: 128, views: VIEWS },
  },
};

// ---------- shaders ----------

const WIND_GLSL = /* glsl */`
  struct Wind { vec2 dir; float strength; float time; };
  uniform Wind uWind;
  uniform vec4 uSway; // amp, freq, stiffness, flutter
  uniform float uTreeH;
  uniform vec2 uLod;
  // World-space wind offset of object-space point p on the tree at world position ip.
  vec3 windWorld(vec3 p, vec3 ip, float flutter) {
    float h = clamp(p.y / uTreeH, 0.0, 1.4), ph = dot(ip.xz, vec2(0.071, 0.053)), t = uWind.time * uSway.y;
    float sway = (0.55 + 0.35 * sin(t + ph) + 0.15 * sin(2.3 * t + 1.7 * ph)) * uWind.strength;
    vec3 w = vec3(uWind.dir.x, 0.0, uWind.dir.y) * (uSway.x * pow(h, uSway.z) * sway);
    float fp = dot(p, vec3(1.7, 2.3, 1.3)) + ph * 3.0, ft = uWind.time;
    return w + vec3(sin(ft * 7.0 + fp), 0.6 * cos(ft * 9.0 + 1.3 * fp), cos(ft * 6.0 + fp)) * (uSway.w * flutter * uWind.strength);
  }
  // The same offset in the instance's object space (instance matrices are rotation x uniform scale + translation).
  vec3 windLocal(vec3 p, float flutter) {
    mat3 im = mat3(instanceMatrix);
    return transpose(im) * windWorld(p, instanceMatrix[3].xyz, flutter) / dot(im[0], im[0]);
  }
  float lodFade() {
    float d = distance(cameraPosition, (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz);
    return clamp((d - uLod.x) / (uLod.y - uLod.x), 0.0, 1.0);
  }`;

// Interleaved gradient noise: the same threshold for the same pixel in both LOD materials.
const DITHER_GLSL = /* glsl */`
  float lodDither() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }`;

// Lambert with wrap lighting and a back-lit translucency term, for leaves seen against the sun.
const LEAF_LAMBERT = /* glsl */`
varying vec3 vViewPosition;
struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float nl = dot( geometryNormal, directLight.direction );
  vec3 irradiance = saturate( ( nl + 0.45 ) / 1.45 ) * directLight.color;
  float back = pow( saturate( dot( geometryViewDir, - directLight.direction ) ), 4.0 ) * saturate( 0.5 - 0.5 * nl );
  irradiance += 0.4 * back * directLight.color;
  reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert`;

function patch(src, from, to) {
  if (!src.includes(from)) throw new Error(`foliage shader patch not found: ${from}`);
  return src.replace(from, to);
}

function windUniforms(sh, sp) {
  const w = sp.wind;
  sh.uniforms.uWind = { value: WIND };
  sh.uniforms.uSway = { value: new THREE.Vector4(w.amp, w.freq, w.stiffness, w.flutter) };
  sh.uniforms.uTreeH = { value: sp.height };
  sh.uniforms.uLod = { value: LOD };
}

function nearMaterials(sp, map) {
  const m = new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    windUniforms(sh, sp);
    sh.vertexShader = patch(patch(sh.vertexShader, '#include <common>', `#include <common>\n${WIND_GLSL}\nattribute float aFlutter;\nvarying float vFade;`),
      '#include <begin_vertex>', '#include <begin_vertex>\ntransformed += windLocal(transformed, aFlutter);\nvFade = lodFade();');
    let f = patch(sh.fragmentShader, '#include <common>', `#include <common>\nvarying float vFade;\n${DITHER_GLSL}`);
    // leaf normals point out of the crown on both faces of a card, so no back-face flip
    f = patch(f, '#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
    f = patch(f, '#include <alphatest_fragment>', '#include <alphatest_fragment>\nif ( lodDither() < vFade ) discard;');
    sh.fragmentShader = patch(f, '#include <lights_lambert_pars_fragment>', LEAF_LAMBERT);
  };
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (sh) => {
    windUniforms(sh, sp);
    sh.vertexShader = patch(patch(sh.vertexShader, '#include <common>', `#include <common>\n${WIND_GLSL}\nattribute float aFlutter;`),
      '#include <begin_vertex>', '#include <begin_vertex>\ntransformed += windLocal(transformed, aFlutter);');
  };
  return { material: m, depth };
}

function impostorMaterial(sp) {
  const imp = sp.imp, n = imp.views;
  const m = new THREE.MeshLambertMaterial({ map: imp.texture, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    windUniforms(sh, sp);
    sh.uniforms.uImp = { value: new THREE.Vector4(imp.r, imp.y0, imp.y1, n) };
    sh.uniforms.uRects = { value: imp.rects };
    const vary = 'varying vec2 vUvA, vUvB, vNrA, vNrB;\nvarying float vBlend, vFade;\nvarying mat3 vImpRot;';
    sh.vertexShader = patch(patch(sh.vertexShader, '#include <common>', `#include <common>\n${WIND_GLSL}\nuniform vec4 uImp;\nuniform vec4 uRects[${2 * n}];\n${vary}`),
      '#include <begin_vertex>', /* glsl */`
      mat3 imx = mat3(instanceMatrix);
      vec3 camL = transpose(imx) * (cameraPosition - instanceMatrix[3].xyz) / dot(imx[0], imx[0]);
      float f = atan(camL.x, camL.z) / 6.2831853 * uImp.w, k0 = floor(f);
      vBlend = f - k0;
      int i0 = int(mod(k0, uImp.w)), i1 = int(mod(k0 + 1.0, uImp.w)), nv = int(uImp.w);
      vec2 q = vec2(position.x + 0.5, position.y);
      vUvA = uRects[i0].xy + q * uRects[i0].zw; vUvB = uRects[i1].xy + q * uRects[i1].zw;
      vNrA = uRects[i0 + nv].xy + q * uRects[i0 + nv].zw; vNrB = uRects[i1 + nv].xy + q * uRects[i1 + nv].zw;
      vec2 d = normalize(camL.xz + vec2(1e-5, 0.0));
      vec3 transformed = vec3(d.y, 0.0, -d.x) * (position.x * 2.0 * uImp.x) + vec3(0.0, mix(uImp.y, uImp.z, position.y), 0.0);
      transformed += windLocal(transformed, 0.0);
      vFade = lodFade();
      if (vFade <= 0.0) transformed = vec3(0.0); // nearer than uLod.x: the near mesh alone draws this tree
      vImpRot = normalMatrix * imx;`);
    let f = patch(sh.fragmentShader, '#include <common>', `#include <common>\n${vary}\n${DITHER_GLSL}`);
    f = patch(f, '#include <map_fragment>', 'diffuseColor *= mix( texture2D( map, vUvA ), texture2D( map, vUvB ), vBlend );');
    f = patch(f, '#include <normal_fragment_begin>', `float faceDirection = 1.0;
      vec3 normal = normalize( vImpRot * ( mix( texture2D( map, vNrA ).xyz, texture2D( map, vNrB ).xyz, vBlend ) * 2.0 - 1.0 ) );
      vec3 nonPerturbedNormal = normal;`);
    f = patch(f, '#include <alphatest_fragment>', '#include <alphatest_fragment>\nif ( lodDither() >= vFade ) discard;');
    sh.fragmentShader = patch(f, '#include <lights_lambert_pars_fragment>', LEAF_LAMBERT);
  };
  m.customProgramCacheKey = () => `impostor${n}`;
  return m;
}

// ---------- impostor bake ----------

const toSRGB = (c) => Math.round(255 * Math.min(1, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));

// Renders every species from its views (2x supersampled, then box-filtered) into albedo and object-space normal
// frames, packs them onto new atlas pages with a late buildAtlas(), and gives each species its `imp` record.
// Both frame kinds are stored sRGB-encoded because the page is sampled as sRGB; the normals decode back exactly.
export function bakeImpostors(renderer) {
  const t0 = performance.now();
  const keep = { rt: renderer.getRenderTarget(), color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera();
  const pending = [];
  for (const [name, sp] of Object.entries(SPECIES)) {
    const geo = sp.build(), pos = geo.attributes.position, { size, views } = sp.impostor;
    let r = 0, y0 = 0, y1 = 0;
    for (let i = 0; i < pos.count; i++) {
      r = Math.max(r, Math.hypot(pos.getX(i), pos.getZ(i)));
      y0 = Math.min(y0, pos.getY(i)); y1 = Math.max(y1, pos.getY(i));
    }
    r += 0.25; y1 += 0.25;
    const h = size, w = Math.min(2 * size, Math.ceil((size * 2 * r) / (y1 - y0))), W = w * 2, H = h * 2;
    const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType });
    const map = frameTexture(sp.frames[0]);
    const albedo = new THREE.MeshBasicMaterial({ map, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide });
    const normal = new THREE.ShaderMaterial({
      uniforms: { map: { value: map } }, side: THREE.DoubleSide,
      vertexShader: 'varying vec3 vN; varying vec2 vUv; void main() { vN = normal; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D map; varying vec3 vN; varying vec2 vUv; void main() { if (texture2D(map, vUv).a < 0.5) discard; gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, 1.0); }',
    });
    const mesh = new THREE.Mesh(geo, albedo);
    scene.add(mesh);
    Object.assign(cam, { left: -r, right: r, top: (y1 - y0) / 2, bottom: -(y1 - y0) / 2, near: 0.1, far: 4 * r + 20 });
    cam.updateProjectionMatrix();
    renderer.setClearColor(0x000000, 0);
    const half = new Uint16Array(W * H * 4), F = THREE.DataUtils.fromHalfFloat;
    for (let k = 0; k < views; k++) {
      const a = (k / views) * Math.PI * 2, D = 2 * r + 10;
      cam.position.set(Math.sin(a) * D, (y0 + y1) / 2, Math.cos(a) * D);
      cam.lookAt(0, (y0 + y1) / 2, 0);
      for (const kind of ['c', 'n']) {
        mesh.material = kind === 'c' ? albedo : normal;
        renderer.setRenderTarget(rt);
        renderer.clear();
        renderer.render(scene, cam);
        renderer.readRenderTargetPixels(rt, 0, 0, W, H, half);
        // 2x2 box filter over the covered samples only (alpha is coverage), flipped to canvas rows
        const img = new ImageData(w, h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          let n = 0, cr = 0, cg = 0, cb = 0;
          for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
            const o = ((2 * y + j) * W + 2 * x + i) * 4;
            if (F(half[o + 3]) <= 0) continue;
            n++; cr += F(half[o]); cg += F(half[o + 1]); cb += F(half[o + 2]);
          }
          if (!n) continue;
          let v = [cr / n, cg / n, cb / n];
          if (kind === 'n') { // renormalise the averaged normal
            const nn = v.map((c) => c * 2 - 1), l = Math.hypot(...nn) || 1;
            v = nn.map((c) => c / l * 0.5 + 0.5);
          }
          const o = ((h - 1 - y) * w + x) * 4;
          img.data[o] = toSRGB(v[0]); img.data[o + 1] = toSRGB(v[1]); img.data[o + 2] = toSRGB(v[2]); img.data[o + 3] = (n * 255) >> 2;
        }
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').putImageData(img, 0, 0);
        defineSprite(`imp_${name}_${kind}${k}`, { w, h, draw: (g) => g.drawImage(c, 0, 0) });
      }
    }
    scene.remove(mesh);
    geo.dispose(); albedo.dispose(); normal.dispose(); rt.dispose();
    pending.push([name, sp, { r, y0, y1, views }]);
  }
  renderer.setRenderTarget(keep.rt);
  renderer.setClearColor(keep.color, keep.alpha);
  buildAtlas();
  for (const [name, sp, imp] of pending) {
    const names = ['c', 'n'].flatMap((kind) => [...Array(imp.views).keys()].map((k) => `imp_${name}_${kind}${k}`));
    const page = new Set(names.map((f) => frameTexture(f)));
    if (page.size !== 1) throw new Error(`foliage: impostor frames of "${name}" span atlas pages`);
    sp.imp = { ...imp, texture: [...page][0], rects: names.map((f) => frameUV(f)) };
  }
  IMPOSTOR_STATS.ms = +(performance.now() - t0).toFixed(1);
}

// ---------- placement and LOD ----------

// Smooth grove/clearing pattern in about [-1, 1].
const grove = (x, z) => Math.sin(x / 23 + 1.7 * Math.sin(z / 31)) * Math.sin(z / 19 + 1.3 * Math.sin(x / 27));

function pickMix(mix, R) {
  let u = R() * mix.reduce((s, m) => s + m.weight, 0);
  for (const m of mix) { if ((u -= m.weight) <= 0) return m; }
  return mix[mix.length - 1];
}

export class Foliage {
  // `rand` is a seeded 0..1 generator; foliage draws only from it, so the track's own sequence is untouched.
  constructor(group, rand) {
    this.group = group;
    this.rand = rand;
    this.sets = new Map(); // species -> { pos: [], mat: [], col: [] }
    this.camAt = new THREE.Vector3(Infinity, 0, 0);
    this.counts = { banks: 0, far: 0 };
  }

  add(name, x, y, z, yaw, s) {
    const sp = SPECIES[name], R = this.rand;
    let set = this.sets.get(name);
    if (!set) this.sets.set(name, set = { pos: [], mat: [], col: [] });
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3(s, s, s));
    const base = new THREE.Color(sp.tintBase), c = new THREE.Color(sp.tints[Math.floor(R() * sp.tints.length)]);
    const k = 0.92 + R() * 0.16;
    set.pos.push(x, y, z);
    set.mat.push(...m.elements);
    set.col.push(...[c.r / base.r, c.g / base.g, c.b / base.b].map((v) => (0.5 + 0.5 * Math.min(1.6, Math.max(0.6, v))) * k));
  }

  // Bank forest: a jittered grid `spacing` metres apart from the beach to the outer bank, thinned by `density`
  // and a grove pattern. Trees keep their crown out of the lane (minDist) and out of `clear` circles {x, z, r}.
  plantBanks(track, { spacing, density, mix }, clear) {
    const R = this.rand, hw = track.halfWidth, step = Math.max(1, Math.round(spacing / track.spacing));
    const offs = track.bankOffs;
    for (let i = 0; i < track.N; i += step) for (const side of [-1, 1]) {
      for (let off = hw + 5; off < hw + 41; off += spacing) {
        const o = off + (R() - 0.5) * spacing * 0.9, ii = track.wrap(i + Math.round((R() - 0.5) * step * 0.9));
        const pick = pickMix(mix, R), s = pick.scale[0] + R() * (pick.scale[1] - pick.scale[0]), yaw = R() * Math.PI * 2;
        const p = track.pointAt(ii, side * o);
        if (R() > density + 0.35 * grove(p.x, p.z)) continue;
        const reach = SPECIES[pick.species].imp.r * s; // the crown's radius, from the impostor bake
        if (Math.min(o, track.minDist(p.x, p.z)) < hw + 1.5 + reach) continue;
        // the bank folds onto itself where another stretch of lane is near; nothing grows there
        if (offs.some((b, k) => k > 0 && b <= o && foldsAt(track, ii, side * b))) continue;
        if (clear.some((c) => (p.x - c.x) ** 2 + (p.z - c.z) ** 2 < (c.r + reach * 0.6) ** 2)) continue;
        this.add(pick.species, p.x, track._bankY(ii, o) - 0.25 - (pick.sink ?? 0) * s, p.z, yaw, s);
        this.counts.banks++;
      }
    }
  }

  // Forest over a half-ellipsoid hill (radius r along x, rz along z, height h, base at y).
  plantDome(x, y, z, r, h, rz, { spacing, mix }) {
    const R = this.rand, n = Math.round((Math.PI * r * rz * 0.85) / spacing ** 2);
    for (let k = 0; k < n; k++) {
      const q = Math.sqrt(R() * 0.85), a = R() * Math.PI * 2, pick = pickMix(mix, R);
      const s = pick.scale[0] + R() * (pick.scale[1] - pick.scale[0]);
      this.add(pick.species, x + Math.sin(a) * q * r, y + h * Math.sqrt(1 - q * q) * 0.95 - 0.6 * s, z + Math.cos(a) * q * rz, R() * 6.28, s);
      this.counts.far++;
    }
  }

  // Forest on the side of a 7-sided cone peak (ConeGeometry(1, 1, 7) scaled r, h, rz at base y) that faces
  // (fx, fz). Each mix entry grows in its `band` of relative height.
  plantCone(x, y, z, r, h, rz, fx, fz, { spacing, mix }) {
    const R = this.rand, face = Math.atan2(fx - x, fz - z), c7 = Math.cos(Math.PI / 7);
    for (const m of mix) {
      const [t0, t1] = m.band, q0 = (1 - t1) * c7, q1 = (1 - t0);
      const n = Math.round((Math.PI * 0.5 * (q1 * q1 - q0 * q0) * r * rz * 1.4) / spacing ** 2);
      for (let k = 0; k < n; k++) {
        const q = Math.sqrt(q0 * q0 + R() * (q1 * q1 - q0 * q0)), a = face + (R() - 0.5) * Math.PI * 1.1;
        // distance to the face plane of the heptagon at this azimuth (vertices at angles 2 pi k / 7)
        const seg = (2 * Math.PI) / 7, rel = ((a % seg) + seg) % seg - seg / 2;
        const t = 1 - (q * Math.cos(rel)) / c7;
        if (t < t0 || t > t1) continue;
        const s = m.scale[0] + R() * (m.scale[1] - m.scale[0]);
        this.add(m.species, x + Math.sin(a) * q * r, y + t * h - 0.8 * s, z + Math.cos(a) * q * rz, R() * 6.28, s);
        this.counts.far++;
      }
    }
  }

  // Build the meshes. Call once after planting.
  finish() {
    this.meshes = [];
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    for (const [name, set] of this.sets) {
      const sp = SPECIES[name], n = set.pos.length / 3;
      const { material, depth } = nearMaterials(sp, frameTexture(sp.frames[0]));
      for (const f of sp.frames) if (frameTexture(f) !== material.map) throw new Error(`foliage: "${f}" is not on the page of "${sp.frames[0]}"`);
      const near = new THREE.InstancedMesh(sp.build(), material, n);
      near.name = `${name}:near`;
      near.customDepthMaterial = depth;
      near.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      near.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
      near.count = 0;
      near.castShadow = near.receiveShadow = true;
      near.frustumCulled = false;
      // the shadow pass draws only the first `casters` instances (those within SHADOW m, see cull)
      near.onBeforeShadow = () => { near.userData.count = near.count; near.count = near.userData.casters; };
      near.onAfterShadow = () => { near.count = near.userData.count; };
      const imp = new THREE.InstancedMesh(quad.clone(), impostorMaterial(sp), n);
      imp.name = `${name}:impostor`;
      imp.instanceMatrix.array.set(set.mat);
      imp.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(set.col), 3);
      imp.receiveShadow = true;
      imp.frustumCulled = false;
      this.group.add(near, imp);
      this.meshes.push({ name, n, pos: new Float32Array(set.pos), mat: new Float32Array(set.mat), col: new Float32Array(set.col), near, imp });
    }
    quad.dispose();
    this.sets.clear();
  }

  // Re-pick the near-mesh instances around the camera, nearest first, so the shadow pass can draw just the first
  // `casters` (those within SHADOW + REPICK m): shadows past that are small and mostly outside the sun's shadow box,
  // and alpha-tested crowns cost a lot of shadow-map fill. The scene calls this before every render with the game camera.
  cull(camera) {
    const c = camera.position;
    if (this.camAt.distanceToSquared(c) < REPICK * REPICK) return;
    this.camAt.copy(c);
    const lim = (LOD.y + MARGIN) ** 2, cast = (SHADOW + REPICK) ** 2;
    for (const s of this.meshes) {
      const M = s.near.instanceMatrix.array, C = s.near.instanceColor.array, pick = [];
      for (let i = 0; i < s.n; i++) {
        const dx = s.pos[i * 3] - c.x, dy = s.pos[i * 3 + 1] - c.y, dz = s.pos[i * 3 + 2] - c.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < lim) pick.push([d2, i]);
      }
      pick.sort((a, b) => a[0] - b[0]);
      let k = 0;
      s.near.userData.casters = 0;
      for (const [d2, i] of pick) {
        M.set(s.mat.subarray(i * 16, i * 16 + 16), k * 16);
        C.set(s.col.subarray(i * 3, i * 3 + 3), k * 3);
        if (d2 < cast) s.near.userData.casters = k + 1;
        k++;
      }
      s.near.count = k;
      s.near.instanceMatrix.clearUpdateRanges(); s.near.instanceMatrix.addUpdateRange(0, k * 16); s.near.instanceMatrix.needsUpdate = true;
      s.near.instanceColor.clearUpdateRanges(); s.near.instanceColor.addUpdateRange(0, k * 3); s.near.instanceColor.needsUpdate = true;
    }
  }

  // Trees per species: all of them, those inside LOD.y (drawn with the near mesh), those beyond LOD.x (impostor).
  stats(camera = this.camAt) {
    const out = { planted: this.counts, bakeMs: IMPOSTOR_STATS.ms, species: {} };
    for (const s of this.meshes) {
      let near = 0, far = 0;
      for (let i = 0; i < s.n; i++) {
        const d = Math.hypot(s.pos[i * 3] - camera.x, s.pos[i * 3 + 1] - camera.y, s.pos[i * 3 + 2] - camera.z);
        if (d < LOD.y) near++;
        if (d > LOD.x) far++;
      }
      out.species[s.name] = { total: s.n, near, far, nearInstances: s.near.count };
    }
    return out;
  }
}

const foldsAt = (track, i, lat) => { const q = track.pointAt(i, lat); return track.minDist(q.x, q.z) < track.halfWidth + 0.4; };
