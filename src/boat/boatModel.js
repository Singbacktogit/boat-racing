import * as THREE from 'three';
import { bakePart, finalizeNode } from './toon.js';
import { LOOKS } from './captainLooks.js';

const matCache = new Map();
function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, flatShading: true, ...opts });
    m.userData.shared = true;
    matCache.set(key, m);
  }
  return matCache.get(key);
}

function mesh(geo, m, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  return o;
}

// Top-view hull outline. Bow points to -y, which becomes +z after rotateX(-PI/2).
function hullShape(L, W) {
  const s = new THREE.Shape();
  s.moveTo(0, -L * 0.55);
  s.quadraticCurveTo(W * 0.56, -L * 0.3, W * 0.5, L * 0.15);
  s.lineTo(W * 0.42, L * 0.45);
  s.lineTo(-W * 0.42, L * 0.45);
  s.lineTo(-W * 0.5, L * 0.15);
  s.quadraticCurveTo(-W * 0.56, -L * 0.3, 0, -L * 0.55);
  return s;
}

// ---------- captain rig ----------
// Joints sit at their real pivots and carry no rest rotation, so a part's figure-space position
// minus its node's pivot is its local position. The animator only rotates and scales joints.
const ZERO = new THREE.Vector3();
function rigBuilder() {
  const nodes = [];
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
  return {
    nodes,
    node(parent, x, y, z, name = '') {
      const n = new THREE.Group();
      n.name = name;
      const pp = parent.userData.pivot ?? ZERO;
      n.position.set(x - pp.x, y - pp.y, z - pp.z);
      n.userData.pivot = new THREE.Vector3(x, y, z);
      n.userData.parts = [];
      parent.add(n);
      nodes.push(n);
      return n;
    },
    add(n, geo, color, at = [0, 0, 0], o = {}) {
      const pv = n.userData.pivot, r = o.rot ?? [0, 0, 0], sc = o.scale ?? 1;
      _p.set(at[0] - pv.x, at[1] - pv.y, at[2] - pv.z);
      _q.setFromEuler(_e.set(r[0], r[1], r[2]));
      if (typeof sc === 'number') _s.setScalar(sc); else _s.set(sc[0], sc[1], sc[2]);
      n.userData.parts.push({
        geo: bakePart(geo, _m.compose(_p, _q, _s), color),
        glow: !!o.glow, outline: o.outline ?? !o.glow, shadow: o.shadow ?? true,
      });
    },
  };
}

const FACE = { outline: false, shadow: false };
function buildFace(B, head, f) {
  const e = f.eyes, out = {};
  for (const [side, s] of [['L', 1], ['R', -1]]) {
    const x = s * e.sp;
    const eye = out[`eye${side}`] = B.node(head, x, e.y, e.z, `eye${side}`);
    const pupil = out[`pupil${side}`] = B.node(eye, x, e.y, e.z, `pupil${side}`);
    if (e.kind === 'screen') {
      B.add(pupil, new THREE.BoxGeometry(e.r * 2.2, e.r * 1.7, 0.03), 0xc8fbff, [x, e.y, e.z], { glow: true, ...FACE });
      B.add(pupil, new THREE.BoxGeometry(e.r * 0.9, e.r * 0.9, 0.02), 0x0a3a4a, [x, e.y, e.z + 0.02], { glow: true, ...FACE });
    } else {
      B.add(pupil, new THREE.SphereGeometry(e.r * 1.16, 14, 10), 0x1a1420, [x, e.y, e.z - e.r * 0.3], { scale: [1, 1, 0.6], ...FACE }); // rim
      B.add(pupil, new THREE.SphereGeometry(e.r, 14, 10), 0xffffff, [x, e.y, e.z], FACE);
      B.add(pupil, new THREE.SphereGeometry(e.r * 0.55, 12, 8), 0x111111, [x, e.y, e.z + e.r * 0.8], { scale: [1, 1, 0.5], ...FACE });
      B.add(pupil, new THREE.SphereGeometry(e.r * 0.16, 6, 5), 0xffffff, [x + e.r * 0.18, e.y + e.r * 0.22, e.z + e.r * 1.02], FACE);
    }
    const bw = f.brows;
    const brow = out[`brow${side}`] = B.node(head, x, bw.y, bw.z, `brow${side}`);
    B.add(brow, new THREE.BoxGeometry(bw.w, bw.h, 0.04), bw.color, [x, bw.y, bw.z], FACE);
  }
  const m = f.mouth;
  out.mouthKind = m.kind;
  if (m.kind === 'beak') {
    out.mouth = B.node(head, ...m.pivot, 'mouth');
    m.build(B, out.mouth);
  } else {
    out.mouth = B.node(head, ...m.at, 'mouth');
    const geo = m.kind === 'bar'
      ? new THREE.BoxGeometry(m.w, 0.05, 0.03)
      : new THREE.CylinderGeometry(m.r, m.r, 0.04, 14, 1, false, -Math.PI / 2, Math.PI); // a "D": flat top, round bottom
    B.add(out.mouth, geo, m.color, m.at, { rot: m.kind === 'bar' ? [0, 0, 0] : [Math.PI / 2, 0, 0], glow: !!m.glow, ...FACE });
  }
  return out;
}

// Builds the captain as a jointed rig. Returns the figure group; the rig contract lives on
// figure.userData.rig (and is copied to the boat model's userData.rig by buildBoat).
export function buildFigure(ch) {
  const look = LOOKS[ch.head];
  const B = rigBuilder();
  const fig = new THREE.Group();
  fig.userData.pivot = ZERO;
  const [sx, sy] = look.shoulder ?? [0.47, 0.84];
  const hips = B.node(fig, 0, 0, 0, 'hips');
  const torso = B.node(hips, 0, 0.36, 0, 'torso');
  const neck = B.node(torso, 0, 0.95, 0, 'neck');
  const head = B.node(neck, 0, 1.0, 0, 'head');
  const armL = B.node(torso, sx, sy, 0, 'armL');
  const armR = B.node(torso, -sx, sy, 0, 'armR');
  const J = { hips, torso, neck, head, armL, armR };

  look.build(B, J, ch.colors);
  look.arm(B, armL, 1, ch.colors, sx, sy);
  look.arm(B, armR, -1, ch.colors, -sx, sy);
  const face = buildFace(B, head, look.face);
  const accessory = look.accessories.map((a) => {
    const node = J[a.name] = B.node(J[a.joint], ...a.pivot, a.name);
    a.build(B, node, ch.colors);
    return { node, name: a.name, spring: a.spring, axes: a.axes };
  });

  for (const n of B.nodes) {
    finalizeNode(n, n.userData.parts);
    delete n.userData.parts;
  }
  fig.userData.rig = { hips, torso, neck, head, armL, armR, accessory, face, limits: look.limits };
  return fig;
}

function addExtra(g, ch, L, W, deck) {
  const C = ch.colors;
  const black = mat(0x222222);
  switch (ch.extra) {
    case 'cannon': {
      const c = new THREE.CylinderGeometry(0.22, 0.28, 1.5, 10); c.rotateX(Math.PI / 2);
      g.add(mesh(c, black, 0, deck + 0.45, L * 0.3));
      g.add(mesh(new THREE.BoxGeometry(0.7, 0.35, 0.8), mat(0x6b4a2b), 0, deck + 0.18, L * 0.26));
      break;
    }
    case 'shell': {
      const sh = mesh(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI), mat(0xffc2d1), 0, deck + 0.2, -L * 0.3);
      sh.scale.set(1.0, 1.25, 0.4); sh.rotation.x = -Math.PI / 2 + 0.4; sh.rotation.z = Math.PI;
      g.add(sh);
      g.add(mesh(new THREE.SphereGeometry(0.2, 8, 6), mat(0xffffff, { roughness: 0.1, metalness: 0.4 }), 0, deck + 0.25, L * 0.32));
      break;
    }
    case 'oars': {
      for (const s of [-1, 1]) {
        const o = mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 5), mat(0xc79a5b), s * W * 0.7, deck - 0.2, 0);
        o.rotation.z = s * 1.1;
        g.add(o);
        g.add(mesh(new THREE.BoxGeometry(0.1, 0.25, 0.6), mat(0x3fa34d), s * W * 1.15, deck - 0.75, 0));
      }
      break;
    }
    case 'funnel': {
      g.add(mesh(new THREE.CylinderGeometry(0.45, 0.5, 1.5, 12), mat(0xc0392b), 0, deck + 0.8, -L * 0.24));
      g.add(mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.3, 12), black, 0, deck + 1.55, -L * 0.24));
      for (const s of [-1, 1]) for (const z of [-0.2, 0.15]) {
        const tire = mesh(new THREE.TorusGeometry(0.32, 0.12, 6, 12), black, s * W * 0.54, deck - 0.45, z * L);
        tire.rotation.y = Math.PI / 2; g.add(tire);
      }
      g.userData.smoke = new THREE.Vector3(0, deck + 1.8, -L * 0.24);
      break;
    }
    case 'ice': {
      const ice = mat(0xd8f3ff, { roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.9 });
      g.add(mesh(new THREE.IcosahedronGeometry(0.55, 0), ice, 0.4, deck + 0.2, L * 0.3));
      g.add(mesh(new THREE.IcosahedronGeometry(0.4, 0), ice, -0.5, deck + 0.1, L * 0.22));
      g.add(mesh(new THREE.IcosahedronGeometry(0.5, 0), ice, 0.5, deck + 0.15, -L * 0.33));
      break;
    }
    case 'tentacles': {
      for (const s of [-1, 1]) for (const z of [-0.25, 0.05, 0.3]) {
        const t = mesh(new THREE.TorusGeometry(0.4, 0.13, 6, 12, Math.PI * 1.3), mat(C.accent), s * W * 0.5, deck - 0.5, z * L);
        t.rotation.y = Math.PI / 2; t.rotation.z = s * 0.5;
        g.add(t);
      }
      break;
    }
    case 'sail': {
      g.add(mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.4, 6), mat(0x8b6a43), 0, deck + 2.2, L * 0.12));
      const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(0, 3.6); s.lineTo(-2.4, 0.1); s.lineTo(0, 0);
      const sail = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, flatShading: true }));
      sail.rotation.y = Math.PI / 2;
      sail.position.set(0, deck + 0.6, L * 0.1);
      sail.castShadow = true;
      g.add(sail);
      const st = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 3.4), new THREE.MeshStandardMaterial({ color: C.trim, side: THREE.DoubleSide }));
      st.position.set(0, deck + 2.2, L * 0.1 - 0.9); st.rotation.y = Math.PI / 2; st.rotation.x = 0.55;
      g.add(st);
      g.userData.sail = sail;
      break;
    }
    case 'fin': {
      const s = new THREE.Shape(); s.moveTo(0, 0); s.quadraticCurveTo(0.3, 1.2, 1.3, 2.0); s.lineTo(1.6, 0); s.lineTo(0, 0);
      const fg = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: false }); fg.translate(0, 0, -0.08);
      const fin = mesh(fg, mat(C.hull), 0, deck, -L * 0.42); fin.rotation.y = Math.PI / 2;
      g.add(fin);
      for (const sd of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.08, 0.08, L * 0.7), mat(0xe0b84a, { metalness: 0.6, roughness: 0.3 }), sd * W * 0.42, deck + 0.35, 0));
      break;
    }
  }
}

export function buildBoat(ch) {
  const g = new THREE.Group();
  const { length: L, width: W, height: H } = ch.hull;
  const C = ch.colors;
  const shape = hullShape(L, W);
  const hullGeo = new THREE.ExtrudeGeometry(shape, { depth: H, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 1, curveSegments: 10 });
  hullGeo.rotateX(-Math.PI / 2); hullGeo.translate(0, -0.6, 0);
  g.add(mesh(hullGeo, mat(C.hull)));

  const stripeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.24, bevelEnabled: false, curveSegments: 10 });
  stripeGeo.rotateX(-Math.PI / 2); stripeGeo.scale(1.07, 1, 1.04); stripeGeo.translate(0, H - 0.95, 0);
  g.add(mesh(stripeGeo, mat(C.accent)));

  const deck = H - 0.6 + 0.13;
  const deckGeo = new THREE.ShapeGeometry(hullShape(L * 0.86, W * 0.8), 10);
  deckGeo.rotateX(-Math.PI / 2); deckGeo.translate(0, deck + 0.01, 0);
  const dm = new THREE.Mesh(deckGeo, mat(C.trim)); dm.receiveShadow = true;
  g.add(dm);

  const fig = buildFigure(ch);
  fig.position.set(0, deck, -L * 0.08);
  g.add(fig);

  // propeller
  const prop = new THREE.Group();
  prop.add(mesh(new THREE.SphereGeometry(0.16, 8, 6), mat(0x444444)));
  for (let k = 0; k < 3; k++) {
    const b = mesh(new THREE.BoxGeometry(0.12, 0.6, 0.05), mat(0xd4d4d4, { metalness: 0.7, roughness: 0.3 }));
    b.position.y = 0.3; const holder = new THREE.Group(); holder.add(b); holder.rotation.z = (k / 3) * Math.PI * 2;
    prop.add(holder);
  }
  prop.position.set(0, -0.3, -L * 0.47);
  g.add(prop);

  // flag
  let flag = null;
  if (ch.extra !== 'sail') {
    g.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 5), mat(0xdddddd), 0.0, deck + 0.9, -L * 0.4));
    const fg = new THREE.PlaneGeometry(0.9, 0.55); fg.translate(-0.45, 0, 0);
    flag = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ color: C.accent, side: THREE.DoubleSide }));
    flag.position.set(0, deck + 1.55, -L * 0.4);
    flag.rotation.y = Math.PI / 2;
    g.add(flag);
  }

  addExtra(g, ch, L, W, deck);
  g.userData.prop = prop;
  g.userData.flag = flag;
  g.userData.deck = deck;
  g.userData.L = L;
  g.userData.W = W;
  g.userData.rig = fig.userData.rig;
  return g;
}
