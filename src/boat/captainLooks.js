import * as THREE from 'three';

// Per-captain look table. All positions are in figure space (deck at y=0, bow toward +z);
// B.add(node, geo, color, [x,y,z], opts) bakes a part into the joint it moves with.
// Every look supplies: build (body, head detail, back silhouette), arm (per side), face,
// accessories (loose parts on damped springs) and look-back limits.

const PI = Math.PI;
const sph = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
const hemi = (r, cut = 0.5, w = 16, h = 8) => new THREE.SphereGeometry(r, w, h, 0, PI * 2, 0, PI * cut);
const cyl = (rt, rb, h, n = 14, open = false, t0 = 0, tl = PI * 2) => new THREE.CylinderGeometry(rt, rb, h, n, 1, open, t0, tl);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const cone = (r, h, n = 10) => new THREE.ConeGeometry(r, h, n);
const tor = (R, r, arc = PI * 2, rs = 8, ts = 18) => new THREE.TorusGeometry(R, r, rs, ts, arc);
const cap = (r, len, rs = 10) => new THREE.CapsuleGeometry(r, len, 4, rs);

const WHITE = 0xffffff, INK = 0x15121c, GOLD = 0xffcc33;
const DEFAULT_LIMITS = { neckYaw: 1.75, torsoYaw: 0.8 }; // ~100 deg neck + ~45 deg torso
const NO_LINE = { outline: false };

// Radius of the default torso cylinder at figure height y (for placing things on its surface).
const torsoR = (y) => 0.5 - ((y - 0.34) / 0.64) * 0.1;

function baseBody(B, J, C, o = {}) {
  B.add(J.hips, cyl(0.5, o.hipR ?? 0.55, 0.42), o.hip ?? C.body, [0, 0.21, 0]);
  B.add(J.torso, cyl(0.4, 0.5, 0.64), o.torso ?? C.body, [0, 0.66, 0]);
  if (o.head !== false) B.add(J.head, sph(o.headR ?? 0.46, 20, 16), C.skin, [0, 1.34, 0], { scale: o.headScale ?? 1 });
}

// Upper arm, wrist cuff and hand hanging from a shoulder pivot at (x, y).
function stdArm(B, n, x, y, o) {
  B.add(n, sph(0.12, 10, 8), o.sleeve, [x, y, 0]);
  B.add(n, cap(0.095, 0.3), o.sleeve, [x, y - 0.24, 0]);
  if (o.cuff) B.add(n, tor(0.095, 0.03, PI * 2, 6, 12), o.cuff, [x, y - 0.4, 0], { rot: [PI / 2, 0, 0] });
  B.add(n, sph(0.11, 10, 8), o.hand, [x, y - 0.48, 0.01], { scale: o.handScale ?? 1 });
}

function ring(B, n, count, R, y, z0, geoFn, color, opts = {}) {
  for (let k = 0; k < count; k++) {
    const a = (k / count) * PI * 2 + (opts.phase ?? 0);
    B.add(n, geoFn(k), color, [Math.cos(a) * R, y, z0 + Math.sin(a) * R], { rot: [0, -a, 0], ...opts.o });
  }
}

// A swept dorsal-fin outline in the y-z plane, sweeping toward -z.
function finGeo(s) {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0); sh.quadraticCurveTo(0.12 * s, 0.55 * s, 0.5 * s, 0.75 * s);
  sh.quadraticCurveTo(0.32 * s, 0.35 * s, 0.6 * s, 0); sh.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: false, curveSegments: 8 });
  g.translate(0, 0, -0.05); g.rotateY(PI / 2);
  return g;
}

// Hanging cloth/hair: swings back with speed and acceleration, out of turns, floats when falling.
const hang = (rest, speed, accel, turn, extra = {}) => ({
  x: { rest, speed, accel, vy: -0.012, ...extra.x },
  z: { rest: 0, turn, ...extra.z },
});
// Upright stalks (antenna, hat): the tip lags behind acceleration and turns.
const stalk = (accel, turn, restZ = 0) => ({ x: { accel: -accel, speed: -accel * 0.3, vy: 0.012 }, z: { rest: restZ, turn: -turn } });

export const LOOKS = {
  walrus: {
    limits: DEFAULT_LIMITS,
    build(B, J, C) {
      baseBody(B, J, C, { headR: 0.48 });
      const navy = 0x14203a;
      // coat front: two rows of brass buttons, shirt front and a red cravat
      for (const x of [-0.13, 0.13]) for (const y of [0.52, 0.68, 0.84]) B.add(J.torso, sph(0.04, 8, 6), GOLD, [x, y, torsoR(y) - 0.02]);
      B.add(J.torso, box(0.18, 0.2, 0.05), WHITE, [0, 0.88, 0.39]);
      B.add(J.torso, sph(0.07, 8, 6), C.accent, [0, 0.93, 0.42], { scale: [1.4, 0.8, 0.6] });
      B.add(J.hips, tor(0.5, 0.045), 0x3a2a1a, [0, 0.4, 0], { rot: [PI / 2, 0, 0] });
      B.add(J.hips, box(0.14, 0.11, 0.05), GOLD, [0, 0.4, 0.52]);
      // face: mustache cheeks, nose, tusks
      for (const s of [-1, 1]) {
        B.add(J.head, sph(0.2, 12, 10), 0xb08a6e, [s * 0.12, 1.2, 0.36], { scale: [1, 0.85, 0.9] });
        B.add(J.head, cone(0.055, 0.42, 8), WHITE, [s * 0.14, 0.98, 0.42], { rot: [PI, 0, 0] });
      }
      B.add(J.head, sph(0.075, 8, 6), 0x2a1a14, [0, 1.31, 0.5], { scale: [1.3, 0.8, 1] });
      // bicorne worn athwartships: a wide half-ellipse that reads from behind
      B.add(J.head, cyl(0.38, 0.42, 0.16, 16), navy, [0, 1.74, 0]);
      B.add(J.head, cyl(0.64, 0.64, 0.17, 20, false, PI / 2, PI), navy, [0, 1.74, 0], { rot: [PI / 2, 0, 0], scale: [1, 1, 0.62] });
      for (const z of [-0.088, 0.088]) B.add(J.head, tor(0.64, 0.028, PI, 6, 20), GOLD, [0, 1.74, z], { scale: [1, 0.62, 1] });
      B.add(J.head, cyl(0.09, 0.09, 0.03, 12), C.accent, [0, 1.86, 0.1], { rot: [PI / 2, 0, 0] });
      B.add(J.head, sph(0.05, 8, 6), GOLD, [0, 1.86, 0.12]);
    },
    arm(B, n, s, C, x, y) {
      stdArm(B, n, x, y, { sleeve: C.body, cuff: GOLD, hand: C.skin, handScale: [0.9, 1.3, 0.6] });
      B.add(n, sph(0.14, 10, 6), GOLD, [x + s * 0.03, y + 0.06, 0], { scale: [1.1, 0.4, 1.1] }); // epaulette
    },
    face: {
      eyes: { y: 1.46, z: 0.41, sp: 0.17, r: 0.1 },
      brows: { y: 1.6, z: 0.39, color: 0x3a2a20, w: 0.2, h: 0.06 },
      mouth: { kind: 'shape', at: [0, 1.03, 0.4], r: 0.09, color: 0x3a1016 },
    },
    accessories: [{
      name: 'coatTails', joint: 'torso', pivot: [0, 0.42, -0.5], spring: [2.4, 0.28],
      axes: hang(0.12, 0.35, 0.6, 0.4),
      build(B, n, C) {
        for (const s of [-1, 1]) {
          B.add(n, box(0.22, 0.52, 0.05), C.body, [s * 0.12, 0.17, -0.56], { rot: [0, 0, s * 0.12] });
          B.add(n, sph(0.035, 8, 6), GOLD, [s * 0.12, 0.38, -0.59]);
        }
      },
    }],
  },

  mermaid: {
    limits: DEFAULT_LIMITS,
    build(B, J, C) {
      const hair = 0xff5f7e, scale = 0x23a397;
      baseBody(B, J, C, { hip: scale, headR: 0.45 });
      ring(B, J.hips, 12, 0.52, 0.3, 0, () => sph(0.06, 6, 5), 0x7fe8dc);
      B.add(J.torso, sph(0.09, 10, 8), 0xffc2d1, [0, 0.82, 0.43], { scale: [1.3, 1, 0.5] }); // shell clasp
      B.add(J.torso, tor(0.33, 0.035, PI * 2, 6, 20), 0xfff5fa, [0, 0.97, 0.02], { rot: [PI / 2 - 0.25, 0, 0] }); // pearls
      // hair: back cap, bangs and side locks
      B.add(J.head, sph(0.5, 16, 12), hair, [0, 1.4, -0.08], { scale: [1.06, 1.06, 1] });
      for (const x of [-0.2, 0, 0.2]) B.add(J.head, sph(0.17, 10, 8), hair, [x, 1.74 - Math.abs(x) * 0.2, 0.26]);
      for (const s of [-1, 1]) B.add(J.head, cap(0.1, 0.38), hair, [s * 0.42, 1.18, 0.04]);
      B.add(J.head, tor(0.32, 0.04, PI * 2, 6, 16), GOLD, [0, 1.84, 0.06], { rot: [PI / 2 - 0.3, 0, 0] });
      B.add(J.head, sph(0.08, 8, 6), 0x5ff7ea, [0, 1.98, 0.37], { glow: true });
    },
    arm(B, n, s, C, x, y) {
      stdArm(B, n, x, y, { sleeve: C.skin, cuff: C.accent, hand: C.skin });
    },
    face: {
      eyes: { y: 1.44, z: 0.38, sp: 0.17, r: 0.11 },
      brows: { y: 1.57, z: 0.38, color: 0xc0446a, w: 0.15, h: 0.03 },
      mouth: { kind: 'shape', at: [0, 1.18, 0.43], r: 0.08, color: 0xb0203a },
    },
    accessories: [
      {
        name: 'braid1', joint: 'head', pivot: [0, 1.3, -0.46], spring: [2.0, 0.3],
        axes: hang(0.25, 0.3, 0.5, 0.45),
        build(B, n) {
          [[0.14, 1.22], [0.13, 1.09], [0.12, 0.97]].forEach(([r, y]) => B.add(n, sph(r, 10, 8), 0xff5f7e, [0, y, -0.52]));
        },
      },
      {
        name: 'braid2', joint: 'braid1', pivot: [0, 0.9, -0.52], spring: [2.6, 0.25],
        axes: hang(0.1, 0.25, 0.4, 0.4),
        build(B, n) {
          B.add(n, sph(0.11, 10, 8), 0xff5f7e, [0, 0.83, -0.52]);
          B.add(n, sph(0.1, 10, 8), 0xff5f7e, [0, 0.72, -0.52]);
          B.add(n, tor(0.07, 0.03, PI * 2, 6, 12), 0x2ec4b6, [0, 0.64, -0.52], { rot: [PI / 2, 0, 0] });
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * PI * 2 + PI / 2;
            B.add(n, cone(0.035, 0.12, 5), 0xffb347, [Math.cos(a) * 0.06, 0.52 + Math.sin(a) * 0.06, -0.55], { rot: [0, 0, a - PI / 2] });
          }
        },
      },
      {
        name: 'fluke', joint: 'hips', pivot: [0, 0.14, -0.48], spring: [2.2, 0.3],
        axes: { y: { turn: -0.35, wave: [0.18, 1.7, 0] }, x: { rest: 0, wave: [0.08, 2.3, 1], vy: -0.008 } },
        build(B, n) {
          B.add(n, cap(0.12, 0.32), 0x23a397, [0, 0.14, -0.7], { rot: [PI / 2, 0, 0] });
          for (const s of [-1, 1]) B.add(n, sph(0.2, 10, 6), 0x7fe8dc, [s * 0.15, 0.2, -0.98], { rot: [0.3, s * 0.6, 0], scale: [0.55, 0.15, 1] });
        },
      },
    ],
  },

  otter: {
    limits: DEFAULT_LIMITS,
    build(B, J, C) {
      const cream = 0xe8cfa8, leather = 0x5a3a20;
      baseBody(B, J, C);
      B.add(J.torso, sph(0.36, 14, 10), cream, [0, 0.62, 0.22], { scale: [0.9, 1.1, 0.6] });
      for (const s of [-1, 1]) B.add(J.torso, box(0.07, 0.56, 0.04), leather, [s * 0.22, 0.72, torsoR(0.72) - 0.01], { rot: [-0.12, 0, 0] });
      // head: ears, muzzle, nose, whisker dots, headband
      for (const s of [-1, 1]) {
        B.add(J.head, sph(0.13, 10, 8), C.skin, [s * 0.32, 1.68, 0]);
        B.add(J.head, sph(0.07, 8, 6), 0x4a2e18, [s * 0.32, 1.68, 0.08], { scale: [1, 1, 0.5], ...NO_LINE });
        for (const dy of [0, 0.06]) B.add(J.head, sph(0.018, 5, 4), INK, [s * 0.18, 1.2 + dy, 0.5], NO_LINE);
      }
      B.add(J.head, sph(0.22, 12, 10), cream, [0, 1.22, 0.33], { scale: [1.4, 0.9, 1] });
      B.add(J.head, sph(0.08, 8, 6), INK, [0, 1.32, 0.53]);
      B.add(J.head, tor(0.45, 0.06, PI * 2, 6, 20), C.accent, [0, 1.56, 0], { rot: [PI / 2 - 0.08, 0, 0] });
      B.add(J.head, sph(0.08, 8, 6), C.accent, [0, 1.58, -0.46]);
      // backpack with a rolled blanket
      B.add(J.torso, box(0.52, 0.5, 0.28), C.accent, [0, 0.68, -0.52]);
      B.add(J.torso, box(0.54, 0.13, 0.31), 0x2e7a39, [0, 0.9, -0.52]);
      B.add(J.torso, box(0.3, 0.16, 0.06), 0x2e7a39, [0, 0.58, -0.68]);
      B.add(J.torso, cyl(0.1, 0.1, 0.62, 10), C.trim, [0, 1.03, -0.55], { rot: [0, 0, PI / 2] });
    },
    arm(B, n, s, C, x, y) {
      stdArm(B, n, x, y, { sleeve: C.body, hand: 0x4a2e18 });
    },
    face: {
      eyes: { y: 1.45, z: 0.37, sp: 0.17, r: 0.1 },
      brows: { y: 1.59, z: 0.37, color: 0x3a2412, w: 0.14, h: 0.035 },
      mouth: { kind: 'shape', at: [0, 1.1, 0.52], r: 0.07, color: 0x3a1016 },
    },
    accessories: [
      {
        name: 'tail', joint: 'hips', pivot: [0, 0.14, -0.48], spring: [2.0, 0.32],
        axes: { y: { turn: -0.45, wave: [0.12, 2.2, 0] }, x: { rest: -0.12, vy: -0.01 } },
        build(B, n, C) {
          B.add(n, cone(0.15, 0.95, 12), C.skin, [0, 0.14, -0.95], { rot: [-PI / 2, 0, 0], scale: [1, 1, 0.8] });
        },
      },
      {
        name: 'bandTails', joint: 'head', pivot: [0, 1.56, -0.48], spring: [3.2, 0.22],
        axes: hang(0.6, 0.6, 0.4, 0.5, { x: { wave: [0.14, 9, 0], bySpeed: true } }),
        build(B, n, C) {
          for (const s of [-1, 1]) B.add(n, box(0.07, 0.32, 0.025), C.accent, [s * 0.06, 1.42, -0.5], { rot: [0, 0, s * 0.25] });
        },
      },
    ],
  },

  robot: {
    limits: { neckYaw: 3.1, torsoYaw: 0.3 }, // the head swivels all the way round
    build(B, J, C) {
      const dark = 0x555b66, steel = C.skin;
      B.add(J.hips, box(0.8, 0.4, 0.7), dark, [0, 0.2, 0]);
      B.add(J.hips, box(0.83, 0.07, 0.73), C.accent, [0, 0.37, 0]);
      B.add(J.torso, box(0.86, 0.62, 0.66), C.body, [0, 0.68, 0]);
      B.add(J.torso, box(0.5, 0.3, 0.04), 0x3a4049, [0, 0.72, 0.34]);
      [0xff4a3d, 0xffd23f, 0x5bff8a].forEach((c, k) => B.add(J.torso, sph(0.04, 8, 6), c, [-0.12 + k * 0.12, 0.78, 0.37], { glow: true }));
      for (const sx of [-0.38, 0.38]) for (const sy of [0.44, 0.92]) B.add(J.torso, sph(0.025, 6, 4), dark, [sx, sy, 0.335], NO_LINE);
      // exhaust stacks on the back
      for (const s of [-1, 1]) {
        B.add(J.torso, cyl(0.075, 0.085, 0.6, 10), 0x444a52, [s * 0.2, 1.08, -0.38], { rot: [-0.22, 0, s * 0.1] });
        B.add(J.torso, cyl(0.1, 0.1, 0.07, 10), INK, [s * 0.23, 1.37, -0.45], { rot: [-0.22, 0, s * 0.1] });
      }
      // box head, visor, ear bolts, jaw grille
      B.add(J.head, box(0.82, 0.66, 0.72), steel, [0, 1.34, 0]);
      B.add(J.head, box(0.7, 0.28, 0.05), 0x10202a, [0, 1.38, 0.37]);
      for (const s of [-1, 1]) B.add(J.head, cyl(0.1, 0.1, 0.08, 12), C.accent, [s * 0.44, 1.34, 0], { rot: [0, 0, PI / 2] });
      B.add(J.head, box(0.4, 0.12, 0.04), 0x3a4049, [0, 1.15, 0.37]);
    },
    arm(B, n, s, C, x, y) {
      B.add(n, sph(0.13, 10, 8), 0x555b66, [x, y, 0]);
      B.add(n, cyl(0.07, 0.07, 0.22, 10), C.skin, [x, y - 0.17, 0]);
      B.add(n, sph(0.08, 8, 6), C.accent, [x, y - 0.3, 0]);
      B.add(n, cyl(0.08, 0.065, 0.2, 10), C.skin, [x, y - 0.42, 0]);
      for (const d of [-1, 1]) B.add(n, box(0.04, 0.12, 0.05), 0x555b66, [x, y - 0.56, d * 0.04], { rot: [d * 0.3, 0, 0] });
    },
    face: {
      eyes: { kind: 'screen', y: 1.39, z: 0.4, sp: 0.17, r: 0.08 },
      brows: { y: 1.55, z: 0.38, color: 0x2a3038, w: 0.16, h: 0.04 },
      mouth: { kind: 'bar', at: [0, 1.15, 0.395], w: 0.26, color: 0x7ff3ff, glow: true },
    },
    accessories: [{
      name: 'antenna', joint: 'head', pivot: [0, 1.67, 0], spring: [3.0, 0.12],
      axes: stalk(0.6, 0.4),
      build(B, n) {
        B.add(n, cyl(0.025, 0.025, 0.46, 6), INK, [0, 1.9, 0]);
        B.add(n, sph(0.1, 10, 8), 0xff3b30, [0, 2.15, 0], { glow: true });
      },
    }],
  },

  penguin: {
    limits: DEFAULT_LIMITS,
    build(B, J, C) {
      const scarf = C.accent;
      baseBody(B, J, C);
      B.add(J.torso, sph(0.42, 14, 10), WHITE, [0, 0.52, 0.2], { scale: [0.92, 1.15, 0.7] });
      for (const s of [-1, 1]) B.add(J.hips, sph(0.14, 10, 6), 0xff9f1c, [s * 0.18, 0.04, 0.44], { scale: [1, 0.35, 1.4] });
      B.add(J.torso, tor(0.42, 0.09, PI * 2, 8, 20), scarf, [0, 0.98, 0], { rot: [PI / 2, 0, 0] });
      for (const dy of [-0.05, 0.05]) B.add(J.torso, tor(0.43, 0.02, PI * 2, 4, 20), WHITE, [0, 0.98 + dy, 0], { rot: [PI / 2, 0, 0], ...NO_LINE });
      B.add(J.head, sph(0.36, 14, 10), WHITE, [0, 1.28, 0.17], { scale: [1, 1, 0.9] });
      B.add(J.head, cone(0.12, 0.3, 10), 0xff9f1c, [0, 1.3, 0.6], { rot: [PI / 2, 0, 0] });
    },
    arm(B, n, s, C, x, y) {
      B.add(n, sph(0.14, 10, 8), C.body, [x, y - 0.24, 0], { scale: [0.45, 1.9, 0.9] });
    },
    face: {
      eyes: { y: 1.43, z: 0.43, sp: 0.14, r: 0.1 },
      brows: { y: 1.56, z: 0.4, color: 0x1b1f2a, w: 0.12, h: 0.03 },
      mouth: {
        kind: 'beak', pivot: [0, 1.26, 0.46],
        build(B, n) { B.add(n, cone(0.09, 0.22, 10), 0xe07a0c, [0, 1.23, 0.58], { rot: [PI / 2, 0, 0], scale: [1, 1, 0.6] }); },
      },
    },
    accessories: [
      {
        name: 'scarfTails', joint: 'torso', pivot: [0.16, 0.95, -0.42], spring: [2.6, 0.25],
        axes: hang(0.2, 0.8, 0.5, 0.5, { x: { wave: [0.15, 8, 0], bySpeed: true } }),
        build(B, n, C) {
          [[0.12, 0.15], [0.27, 0.32]].forEach(([x, rz]) => {
            B.add(n, box(0.13, 0.5, 0.04), C.accent, [x, 0.72, -0.46], { rot: [0, 0, rz] });
            B.add(n, box(0.135, 0.04, 0.045), WHITE, [x + 0.04 * (rz * 3), 0.6, -0.46], { rot: [0, 0, rz], ...NO_LINE });
          });
        },
      },
      {
        name: 'crest', joint: 'head', pivot: [0, 1.76, -0.08], spring: [4.0, 0.2],
        axes: stalk(0.5, 0.3),
        build(B, n, C) {
          [-0.06, 0, 0.06].forEach((x, k) => B.add(n, cone(0.04, 0.22, 6), C.body, [x, 1.85, -0.1], { rot: [-0.5, 0, (k - 1) * 0.4] }));
        },
      },
    ],
  },

  octopus: {
    limits: DEFAULT_LIMITS,
    build(B, J, C) {
      B.add(J.hips, cyl(0.45, 0.55, 0.3), C.skin, [0, 0.15, 0]);
      ring(B, J.hips, 6, 0.52, 0.12, 0, () => tor(0.2, 0.08, PI, 6, 10), C.skin, { phase: PI / 6 });
      B.add(J.torso, cyl(0.36, 0.46, 0.62), C.body, [0, 0.66, 0]);
      for (const y of [0.5, 0.66, 0.82]) B.add(J.torso, sph(0.045, 6, 5), C.accent, [0, y, torsoR(y) - 0.05], NO_LINE);
      for (const s of [-1, 1]) B.add(J.torso, cone(0.08, 0.16, 8), C.accent, [s * 0.09, 0.94, 0.37], { rot: [0, 0, s * PI / 2] });
      B.add(J.torso, sph(0.05, 8, 6), C.accent, [0, 0.94, 0.39]);
      // tall mantle with spots front and back
      B.add(J.head, sph(0.46, 20, 16), C.skin, [0, 1.5, -0.02], { scale: [1.25, 1.4, 1.2] });
      [[0.3, 1.85, -0.3, 0.09], [-0.25, 1.95, -0.35, 0.07], [0.05, 1.7, -0.52, 0.1], [-0.38, 1.6, -0.3, 0.06], [0.2, 2.02, 0.1, 0.06]]
        .forEach(([x, y, z, r]) => B.add(J.head, sph(r, 8, 6), C.accent, [x, y, z], { scale: [1, 1, 0.5], ...NO_LINE }));
    },
    arm(B, n, s, C, x, y) {
      B.add(n, cyl(0.1, 0.06, 0.5, 10), C.skin, [x, y - 0.25, 0]);
      B.add(n, tor(0.07, 0.05, PI * 1.2, 6, 8), C.skin, [x + s * 0.05, y - 0.52, 0], { rot: [0, PI / 2, PI] });
      for (const dy of [0.15, 0.3]) B.add(n, sph(0.03, 6, 4), C.accent, [x - s * 0.07, y - dy, 0.04], NO_LINE);
    },
    face: {
      eyes: { y: 1.4, z: 0.48, sp: 0.21, r: 0.13 },
      brows: { y: 1.62, z: 0.54, color: 0x5a2080, w: 0.15, h: 0.035 },
      mouth: { kind: 'shape', at: [0, 1.15, 0.46], r: 0.08, color: 0x4a1030 },
    },
    accessories: [
      {
        name: 'partyHat', joint: 'head', pivot: [0, 2.1, -0.02], spring: [2.8, 0.18],
        axes: stalk(0.5, 0.5, 0.2),
        build(B, n, C) {
          B.add(n, cone(0.26, 0.46, 12), C.trim, [0, 2.32, -0.02]);
          B.add(n, tor(0.17, 0.025, PI * 2, 4, 14), C.accent, [0, 2.24, -0.02], { rot: [PI / 2, 0, 0], ...NO_LINE });
          B.add(n, sph(0.08, 8, 6), C.accent, [0, 2.56, -0.02]);
        },
      },
      ...[1, -1].map((s, k) => ({
        name: `tentacle${k}`, joint: 'hips', pivot: [s * 0.25, 0.25, -0.42], spring: [1.6, 0.35],
        axes: { x: { rest: -0.15, speed: 0.3, wave: [0.25, 1.6, k * 2] }, z: { turn: 0.4, wave: [0.18, 1.3, k * 2 + 1] } },
        build(B, n, C) {
          B.add(n, cap(0.09, 0.45), C.skin, [s * 0.27, 0.5, -0.52], { rot: [-0.3, 0, -s * 0.15] });
          B.add(n, tor(0.08, 0.05, PI * 1.2, 6, 8), C.skin, [s * 0.3, 0.8, -0.62], { rot: [0, PI / 2, 0] });
          for (const y of [0.4, 0.55, 0.68]) B.add(n, sph(0.028, 6, 4), C.accent, [s * 0.27, y, -0.44 + (y - 0.4) * 0.3], NO_LINE);
        },
      })),
    ],
  },

  gull: {
    limits: DEFAULT_LIMITS,
    build(B, J, C) {
      const leather = 0x6b4a2a, beak = 0xffc21a;
      baseBody(B, J, C, { headR: 0.45 });
      B.add(J.torso, box(0.03, 0.5, 0.03), 0x2a1d12, [0, 0.68, torsoR(0.68) + 0.005], NO_LINE);
      B.add(J.torso, box(0.1, 0.06, 0.03), GOLD, [0.2, 0.84, torsoR(0.84) - 0.01], NO_LINE);
      B.add(J.torso, tor(0.4, 0.1, PI * 2, 8, 18), 0xfff8ee, [0, 0.92, 0], { rot: [PI / 2, 0, 0] });
      B.add(J.torso, tor(0.39, 0.07, PI * 2, 8, 18), 0xe23b2e, [0, 1.02, 0], { rot: [PI / 2, 0, 0] });
      // folded wing tips and tail feathers behind the seat
      for (const s of [-1, 1]) {
        B.add(J.hips, sph(0.32, 12, 8), 0x9aa3ad, [s * 0.1, 0.28, -0.6], { rot: [0.2, s * 0.35, 0], scale: [0.3, 0.2, 1] });
        B.add(J.hips, cone(0.07, 0.24, 6), 0x2a2a2a, [s * 0.22, 0.22, -0.9], { rot: [-PI / 2 + 0.2, 0, 0] });
      }
      B.add(J.hips, sph(0.25, 12, 8), WHITE, [0, 0.12, -0.62], { scale: [0.8, 0.2, 0.9] });
      // flight cap with ear flaps, goggles on the forehead, beak
      B.add(J.head, hemi(0.48, 0.33), leather, [0, 1.34, -0.02]);
      for (const s of [-1, 1]) {
        B.add(J.head, sph(0.16, 10, 8), leather, [s * 0.42, 1.27, -0.03], { scale: [0.35, 1, 0.8] });
        B.add(J.head, tor(0.11, 0.04, PI * 2, 6, 14), 0x5a3a1a, [s * 0.16, 1.68, 0.31], { rot: [-0.45, 0, 0] });
        B.add(J.head, cyl(0.09, 0.09, 0.03, 12), 0x9fe3ff, [s * 0.16, 1.68, 0.31], { rot: [PI / 2 - 0.45, 0, 0], ...NO_LINE });
      }
      B.add(J.head, cone(0.12, 0.42, 10), beak, [0, 1.3, 0.62], { rot: [PI / 2, 0, 0] });
    },
    arm(B, n, s, C, x, y) {
      B.add(n, sph(0.14, 12, 8), C.skin, [x, y - 0.24, -0.02], { scale: [0.45, 2.3, 1.2] });
      B.add(n, cone(0.07, 0.22, 6), 0x2a2a2a, [x, y - 0.58, -0.03], { rot: [PI, 0, 0] });
    },
    face: {
      eyes: { y: 1.46, z: 0.37, sp: 0.16, r: 0.1 },
      brows: { y: 1.56, z: 0.38, color: 0x5a6068, w: 0.15, h: 0.04 },
      mouth: {
        kind: 'beak', pivot: [0, 1.25, 0.42],
        build(B, n) {
          B.add(n, cone(0.09, 0.32, 10), 0xf0b010, [0, 1.22, 0.58], { rot: [PI / 2, 0, 0], scale: [1, 1, 0.6] });
          B.add(n, sph(0.03, 6, 4), 0xe23b2e, [0, 1.19, 0.66], NO_LINE);
        },
      },
    },
    accessories: [
      {
        name: 'scarf1', joint: 'torso', pivot: [0.18, 0.98, -0.38], spring: [2.4, 0.22],
        axes: hang(0.35, 1.0, 0.5, 0.5, { x: { wave: [0.12, 9, 0], bySpeed: true } }),
        build(B, n) { B.add(n, box(0.15, 0.42, 0.04), 0xe23b2e, [0.2, 0.79, -0.42]); },
      },
      {
        name: 'scarf2', joint: 'scarf1', pivot: [0.2, 0.59, -0.42], spring: [3.0, 0.18],
        axes: hang(0.15, 0.5, 0.3, 0.3, { x: { wave: [0.18, 9, 1.2], bySpeed: true } }),
        build(B, n) {
          B.add(n, box(0.14, 0.36, 0.04), 0xe23b2e, [0.2, 0.42, -0.42]);
          B.add(n, box(0.15, 0.04, 0.05), WHITE, [0.2, 0.26, -0.42], NO_LINE);
        },
      },
    ],
  },

  shark: {
    limits: DEFAULT_LIMITS,
    build(B, J, C) {
      const gold = 0xe0b84a;
      baseBody(B, J, C, { hipR: 0.6, head: false });
      B.add(J.hips, tor(0.5, 0.035, PI * 2, 6, 20), gold, [0, 0.41, 0], { rot: [PI / 2, 0, 0] });
      B.add(J.torso, box(0.1, 0.78, 0.04), gold, [0.02, 0.66, 0.44], { rot: [0, 0, 0.55] });
      B.add(J.torso, tor(0.32, 0.03, PI * 2, 6, 18), gold, [0, 0.97, 0.02], { rot: [PI / 2 - 0.3, 0, 0] });
      B.add(J.torso, sph(0.06, 8, 6), 0xff3355, [0, 0.86, 0.42], { glow: true });
      // shark head: dome, snout, pale underside, gills, teeth
      B.add(J.head, sph(0.46, 20, 16), C.skin, [0, 1.36, 0.02], { scale: [1, 0.95, 1.1] });
      B.add(J.head, sph(0.3, 14, 10), C.skin, [0, 1.27, 0.3], { scale: [1.1, 0.7, 1] });
      B.add(J.head, sph(0.34, 14, 10), 0xe8eef2, [0, 1.13, 0.18], { scale: [1.05, 0.6, 1] });
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
        B.add(J.head, box(0.02, 0.18, 0.03), 0x4a5a68, [s * 0.43, 1.3, -0.08 + k * 0.08], { rot: [0, s * 0.2, 0], ...NO_LINE });
      }
      for (let k = 0; k < 6; k++) {
        const a = (k - 2.5) * 0.12;
        B.add(J.head, cone(0.03, 0.08, 4), WHITE, [Math.sin(a) * 0.4, 1.1, 0.55 - Math.abs(a) * 0.1], { rot: [PI, 0, 0], ...NO_LINE });
      }
      // crown with ruby studs, and the dorsal fin rising behind it
      B.add(J.head, cyl(0.26, 0.28, 0.2, 14), gold, [0, 1.82, 0.12]);
      ring(B, J.head, 5, 0.27, 1.98, 0.12, () => cone(0.06, 0.18, 4), gold);
      ring(B, J.head, 5, 0.285, 1.82, 0.12, () => sph(0.035, 6, 4), 0xff3355, { phase: PI / 5, o: { glow: true } });
      B.add(J.head, finGeo(0.75), C.skin, [0, 1.62, -0.12]);
    },
    arm(B, n, s, C, x, y) {
      B.add(n, sph(0.15, 10, 8), C.body, [x, y, 0], { scale: [1.1, 0.9, 1.1] });
      B.add(n, sph(0.14, 12, 8), C.skin, [x, y - 0.3, 0.02], { rot: [0.25, 0, s * 0.1], scale: [0.4, 2.0, 1.1] });
      B.add(n, tor(0.08, 0.03, PI * 2, 6, 12), 0xe0b84a, [x, y - 0.14, 0], { rot: [PI / 2, 0, 0], ...NO_LINE });
    },
    face: {
      eyes: { y: 1.44, z: 0.42, sp: 0.2, r: 0.1 },
      brows: { y: 1.57, z: 0.43, color: 0x34404c, w: 0.15, h: 0.035 },
      mouth: { kind: 'shape', at: [0, 1.13, 0.53], r: 0.11, color: 0x3a1016 },
    },
    accessories: [{
      name: 'cape', joint: 'torso', pivot: [0, 0.98, -0.3], spring: [1.8, 0.35],
      axes: hang(0.05, 0.3, 0.5, 0.3),
      build(B, n, C) {
        B.add(n, cyl(0.44, 0.72, 0.92, 18, false, PI / 2, PI), C.accent, [0, 0.52, 0]);
        B.add(n, tor(0.72, 0.03, PI, 6, 18), 0xe0b84a, [0, 0.07, 0], { rot: [-PI / 2, 0, 0], ...NO_LINE });
        B.add(n, tor(0.44, 0.05, PI, 6, 14), 0xe0b84a, [0, 0.98, 0], { rot: [-PI / 2, 0, 0] });
      },
    }],
  },
};
