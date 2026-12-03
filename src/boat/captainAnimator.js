// Drives a captain rig (boatModel.buildFigure) from a per-frame Signals object (boat.readSignals).
// Pure: it reads Signals and writes joint rotations/scales on the rig, nothing else.
//
// Layers: base body pose from a state table, an additive head layer (look-at + expression),
// and an arm layer that plays one-shot clips (throw, cast) over the state's arms.
// Every channel runs through a damped spring.

const PI = Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

class Spring {
  constructor(freq, damp, x = 0) { this.f = freq; this.z = damp; this.x = x; this.v = 0; }
  step(target, dt) {
    const w = 2 * PI * this.f;
    const n = Math.ceil(dt * 120), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (w * w * (target - this.x) - 2 * this.z * w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

// Channel tuning: [frequency Hz, damping ratio]. Body and head near-critical, squash bouncy.
const CHANNELS = {
  lean: [3.5, 0.85], pitch: [3.5, 0.8], torsoYaw: [3, 0.9], neckYaw: [3.5, 0.9],
  headPitch: [4, 0.85], headRoll: [4, 0.75],
  armLp: [5, 0.65], armLo: [5, 0.65], armRp: [5, 0.65], armRo: [5, 0.65],
  squash: [5, 0.35],
  eyeS: [9, 0.7], eyeY: [12, 0.85], pupilX: [9, 0.85], pupilY: [9, 0.85],
  browA: [8, 0.75], browY: [8, 0.75], mouthX: [8, 0.7], mouthY: [8, 0.7],
};

// Arm poses are [pitch, out]: pitch swings the arm forward (PI/2 = straight ahead, PI = overhead),
// out raises it sideways. lean > 0 tips toward the captain's right, pitch > 0 bows forward.
export const STATES = {
  idle: { lean: 0, pitch: 0, armL: [0.15, 0.12], armR: [0.15, 0.12], headPitch: 0, expr: 'neutral', sway: 1 },
  cruise: { lean: 0, pitch: 0.08, armL: [0.55, 0.15], armR: [0.55, 0.15], headPitch: 0, expr: 'focus' },
  boost: { lean: 0, pitch: 0.28, armL: [-0.55, 0.3], armR: [-0.55, 0.3], headPitch: -0.12, expr: 'grin' },
  driftL: { lean: -0.28, pitch: 0.12, armL: [0.3, 0.95], armR: [0.95, 0.2], headPitch: 0, headRoll: -0.15, expr: 'focus', look: 0.45 },
  driftR: { lean: 0.28, pitch: 0.12, armL: [0.95, 0.2], armR: [0.3, 0.95], headPitch: 0, headRoll: 0.15, expr: 'focus', look: -0.45 },
  airborne: { lean: 0, pitch: -0.12, armL: [0.9, 1.3], armR: [0.9, 1.3], headPitch: -0.15, expr: 'grin' },
  hit: { lean: 0, pitch: -0.1, armL: [0.4, 1.1], armR: [0.4, 1.1], headPitch: 0.1, expr: 'dizzy', wobble: 1 },
  finishWin: { lean: 0, pitch: -0.08, armL: [2.9, 0.35], armR: [2.9, 0.35], headPitch: -0.2, expr: 'joy', cheer: 1 },
  finishLose: { lean: 0, pitch: 0.3, armL: [0.05, 0.05], armR: [0.05, 0.05], headPitch: 0.35, expr: 'sad' },
};

// Highest priority first. `prev` adds hysteresis to the cruise/idle edge.
function pickState(s, prev) {
  if (s.finished) return s.place <= 3 ? 'finishWin' : 'finishLose';
  if (s.spin) return 'hit';
  if (s.airborne) return 'airborne';
  if (s.drifting) return s.driftDir < 0 ? 'driftL' : 'driftR';
  if (s.boost) return 'boost';
  if (s.speed01 > (prev === 'cruise' ? 0.03 : 0.08)) return 'cruise';
  return 'idle';
}

// eye: size, eyeY: openness, pupil: [x, y] (rad), brow: inner-end-down angle, browY: lift,
// mouth: [width, height]; a negative height flips the mouth into a frown.
export const EXPRESSIONS = {
  neutral: { eye: 1, eyeY: 1, pupil: [0, 0], brow: 0, browY: 0, mouth: [0.8, 0.35] },
  focus: { eye: 0.92, eyeY: 0.68, pupil: [0, 0.05], brow: 0.38, browY: -0.02, mouth: [0.55, 0.12] },
  grin: { eye: 1, eyeY: 0.85, pupil: [0, 0], brow: -0.1, browY: 0.02, mouth: [1.15, 0.95] },
  shock: { eye: 1.3, eyeY: 1.3, pupil: [0, 0], brow: -0.35, browY: 0.05, mouth: [0.5, 1.25] },
  dizzy: { eye: 1.1, eyeY: 1, pupil: [0, 0], brow: -0.2, browY: 0.02, mouth: [0.7, -0.4], spinPupils: true },
  joy: { eye: 1, eyeY: 0.35, pupil: [0, 0], brow: -0.25, browY: 0.04, mouth: [1.3, 1.15] },
  sad: { eye: 0.92, eyeY: 0.8, pupil: [0, -0.25], brow: -0.45, browY: 0.01, mouth: [0.6, -0.5] },
};

function pickExpr(s, state) {
  if (s.spin) return 'dizzy';
  if (s.ink) return 'shock';
  return STATES[state].expr;
}

// One-shot arm clips. Keys are [time, pitch, out]; twist/pitch keys are [time, value].
export const CLIPS = {
  throw: {
    dur: 0.5,
    R: [[0, 2.6, 0.35], [0.09, 0.3, 0.1], [0.3, 0.6, 0.15], [0.5, 0.5, 0.15]],
    twist: [[0, 0.3], [0.09, -0.35], [0.5, 0]], pitch: [[0, -0.1], [0.09, 0.2], [0.5, 0]],
  },
  throwBack: {
    dur: 0.5,
    R: [[0, 2.6, 0.35], [0.1, -1.2, 0.5], [0.3, -0.9, 0.4], [0.5, 0, 0.2]],
    twist: [[0, -0.2], [0.1, 0.4], [0.5, 0]],
  },
  cast: {
    dur: 0.75,
    L: [[0, 0.4, 0.2], [0.15, 2.9, 0.6], [0.45, 2.7, 1.0], [0.75, 0.4, 0.2]],
    R: [[0, 0.4, 0.2], [0.15, 2.9, 0.6], [0.45, 2.7, 1.0], [0.75, 0.4, 0.2]],
    pitch: [[0, 0], [0.15, -0.2], [0.45, -0.15], [0.75, 0]],
  },
};
const READY_ARM = [2.5, 0.35]; // item held: cocked over the shoulder

function sample(keys, t, out) {
  let i = 1;
  while (i < keys.length - 1 && keys[i][0] < t) i++;
  const a = keys[i - 1], b = keys[i], u = clamp((t - a[0]) / Math.max(1e-6, b[0] - a[0]), 0, 1);
  for (let k = 1; k < a.length; k++) out[k - 1] = a[k] + (b[k] - a[k]) * u;
  return out;
}

export const IDLE_SIGNALS = Object.freeze({
  speed01: 0, steer: 0, drifting: false, driftDir: 0, boost: false, airborne: false, vy: 0, spin: false,
  itemCount: 0, itemReady: false, abilityReady: false, abilityCd: 0, finished: false, place: 8,
  lookBack: false, lookSide: -1, ink: false,
});

// Over-the-shoulder glance (~106 deg; the pupils add the rest). Kept short of a full turn so the
// look-back camera at the bow quarter sees a three-quarter face rather than a profile.
const LOOK_BACK = 1.85;

export class CaptainAnimator {
  constructor(rig, ch) {
    this.rig = rig;
    this.ch = ch;
    this.s = {};
    for (const [k, [f, z]] of Object.entries(CHANNELS)) this.s[k] = new Spring(f, z, k === 'eyeS' || k === 'eyeY' ? 1 : 0);
    this.acc = rig.accessory.map((a) => {
      const springs = {};
      for (const [axis, spec] of Object.entries(a.axes)) springs[axis] = new Spring(a.spring[0], a.spring[1], spec.rest ?? 0);
      return { node: a.node, axes: a.axes, springs };
    });
    const f = rig.face;
    this.browRest = [f.browL.position.y, f.browR.position.y];
    this.prev = null;
    this.prevSpeed = 0;
    this.accel = 0;
    this.blinkIn = 1 + Math.random() * 3;
    this.blinkT = 0;
    this.fidgetPhase = Math.random() * 3;
    this.state = 'idle';
    this.expr = 'neutral';
    this.clip = null;
    this.clipT = 0;
    this.log = []; // recent state changes and one-shots, for debugging and verification
  }

  _note(t, what) {
    this.log.push({ t: +t.toFixed(2), what });
    if (this.log.length > 24) this.log.shift();
  }

  play(name, t) {
    this.clip = name;
    this.clipT = 0;
    this._note(t, `clip:${name}`);
  }

  update(dt, t, s) {
    if (!(dt > 0)) return;
    const S = this.s, rig = this.rig, p = this.prev;

    // ---- one-shots, inferred by diffing the previous Signals ----
    if (p) {
      if (s.itemCount < p.itemCount) this.play(s.lookBack ? 'throwBack' : 'throw', t);
      if (s.abilityCd > p.abilityCd + 0.5) this.play('cast', t);
      if (s.spin && !p.spin) {
        S.headRoll.v += 7; S.lean.v += 4;
        for (const a of this.acc) for (const sp of Object.values(a.springs)) sp.v += 5;
        this._note(t, 'hit');
      }
      if (p.airborne && !s.airborne && p.vy < -10) { S.squash.v -= 4.5; S.pitch.v += 2; this._note(t, 'land'); }
      if (s.boost && !p.boost) { S.squash.v += 3.5; S.pitch.v -= 4; this._note(t, 'boostKick'); }
    }
    this.prev = s;
    this.accel = this.accel + (clamp((s.speed01 - this.prevSpeed) / dt * 0.5, -1.5, 1.5) - this.accel) * Math.min(1, dt * 10);
    this.prevSpeed = s.speed01;

    const state = pickState(s, this.state), st = STATES[state];
    if (state !== this.state) { this.state = state; this._note(t, `state:${state}`); }
    const exprName = pickExpr(s, state);
    if (exprName !== this.expr) { this.expr = exprName; this._note(t, `expr:${exprName}`); }
    const ex = EXPRESSIONS[exprName];

    // ---- arm layer: clip > item-ready cock > state arms (+ ability fidget) ----
    let L = st.armL, R = st.armR, twist = 0, clipPitch = 0;
    if (st.cheer) {
      L = [2.9, 0.35 + 0.35 * Math.sin(t * 9 + PI)];
      R = [2.9, 0.35 + 0.35 * Math.sin(t * 9)];
    } else if (s.itemReady && state !== 'hit') R = READY_ARM;
    if (s.abilityReady && !st.cheer && state !== 'hit') {
      const ph = (t + this.fidgetPhase) % 3.2;
      if (ph < 0.6) { const b = Math.sin((ph / 0.6) * PI); L = [L[0] + 0.5 * b, L[1] + 0.3 * b]; }
    }
    if (this.clip) {
      const c = CLIPS[this.clip];
      this.clipT += dt;
      if (this.clipT >= c.dur) this.clip = null;
      else {
        const tt = this.clipT, tmp = [0, 0];
        if (c.L) L = sample(c.L, tt, [0, 0]);
        if (c.R) R = sample(c.R, tt, [0, 0]);
        if (c.twist) twist = sample(c.twist, tt, tmp)[0];
        if (c.pitch) clipPitch = sample(c.pitch, tt, tmp)[0];
      }
    }
    const armF = this.clip ? 10 : 5;
    S.armLp.f = S.armLo.f = S.armRp.f = S.armRo.f = armF;
    rig.armL.rotation.set(-S.armLp.step(L[0], dt), 0, S.armLo.step(L[1], dt));
    rig.armR.rotation.set(-S.armRp.step(R[0], dt), 0, -S.armRo.step(R[1], dt));

    // ---- head layer: look-at split between neck and torso, within the captain's limits ----
    let look = (st.look ?? 0) - s.steer * 0.3;
    if (s.lookBack) look = -s.lookSide * LOOK_BACK;
    if (st.sway) look += 0.25 * Math.sin(t * 0.7);
    const lim = rig.limits, a = Math.abs(look), sg = Math.sign(look);
    let neck = Math.min(a * 0.7, lim.neckYaw);
    const torsoYaw = Math.min(a - neck, lim.torsoYaw);
    neck = Math.min(a - torsoYaw, lim.neckYaw);

    let roll = (st.headRoll ?? 0) + s.steer * 0.06;
    if (st.wobble) roll += 0.3 * Math.sin(t * 9);
    if (st.sway) roll += 0.05 * Math.sin(t * 1.1);
    rig.neck.rotation.y = S.neckYaw.step(sg * neck, dt);
    rig.head.rotation.set(S.headPitch.step(st.headPitch + (s.lookBack ? -0.12 : 0), dt), 0, S.headRoll.step(roll, dt));

    // ---- base body layer ----
    const lean = st.lean + (s.drifting ? 0 : s.steer * 0.12 * clamp(s.speed01, 0, 1)) + (st.wobble ? 0.15 * Math.sin(t * 7) : 0);
    rig.torso.rotation.set(
      S.pitch.step(st.pitch + clipPitch + clamp(s.speed01, 0, 1.2) * 0.05, dt),
      S.torsoYaw.step(sg * torsoYaw + twist, dt),
      S.lean.step(lean, dt),
    );
    const breath = Math.sin(t * 2.3) * (state === 'idle' ? 0.022 : 0.01);
    rig.torso.scale.set(1 - breath * 0.5, 1 + breath, 1 - breath * 0.5);
    const sq = clamp(S.squash.step(s.airborne ? clamp(s.vy * 0.008, -0.08, 0.1) : 0, dt), -0.35, 0.35);
    const side = 1 / Math.sqrt(1 + sq);
    rig.hips.scale.set(side, 1 + sq, side);

    // ---- expression ----
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) { this.blinkT = 0.14; this.blinkIn = 2 + Math.random() * 3.5; }
    let blink = 1;
    if (this.blinkT > 0) { this.blinkT -= dt; blink = 1 - 0.9 * Math.sin((1 - Math.max(0, this.blinkT) / 0.14) * PI); }
    const f = rig.face;
    const eS = S.eyeS.step(ex.eye, dt), eY = S.eyeY.step(ex.eyeY, dt) * blink;
    f.eyeL.scale.set(eS, eS * eY, eS);
    f.eyeR.scale.set(eS, eS * eY, eS);
    const px = S.pupilX.step(ex.pupil[0] + clamp(look * 0.25, -0.4, 0.4), dt);
    const py = S.pupilY.step(ex.pupil[1] + (s.lookBack ? 0.1 : 0), dt);
    if (ex.spinPupils) {
      const c = Math.cos(t * 11) * 0.35, sn = Math.sin(t * 11) * 0.35;
      f.pupilL.rotation.set(-(py + sn), px + c, 0);
      f.pupilR.rotation.set(-(py - sn), px - c, 0);
    } else {
      f.pupilL.rotation.set(-py, px, 0);
      f.pupilR.rotation.set(-py, px, 0);
    }
    const ba = S.browA.step(ex.brow, dt), by = S.browY.step(ex.browY, dt);
    f.browL.rotation.z = ba; f.browR.rotation.z = -ba;
    f.browL.position.y = this.browRest[0] + by; f.browR.position.y = this.browRest[1] + by;
    const mx = S.mouthX.step(ex.mouth[0], dt), my = S.mouthY.step(ex.mouth[1], dt);
    if (f.mouthKind === 'beak') f.mouth.rotation.x = clamp(Math.abs(my) * 0.35, 0, 0.5);
    else if (f.mouthKind === 'bar') f.mouth.scale.set(mx, Math.max(0.4, Math.abs(my) * 1.6), 1);
    else f.mouth.scale.set(mx, Math.abs(my) < 0.08 ? 0.08 * Math.sign(my || 1) : my, 1);

    // ---- loose parts: follow-through on underdamped springs ----
    const turn = s.spin ? 1.5 : s.drifting ? s.driftDir * 1.2 : s.steer * clamp(s.speed01, 0, 1);
    const vy = s.airborne ? s.vy : 0;
    const speed = clamp(s.speed01, -0.5, 1.4);
    for (const acc of this.acc) {
      for (const [axis, k] of Object.entries(acc.axes)) {
        let target = (k.rest ?? 0) + speed * (k.speed ?? 0) + this.accel * (k.accel ?? 0) + turn * (k.turn ?? 0) + vy * (k.vy ?? 0);
        if (k.wave) target += k.wave[0] * Math.sin(t * k.wave[1] + k.wave[2]) * (k.bySpeed ? clamp(speed, 0, 1.2) : 1);
        acc.node.rotation[axis] = acc.springs[axis].step(target, dt);
      }
    }
  }

  // Plain readout for debugging and verification.
  snapshot() {
    const r = this.rig, d = (v) => +v.toFixed(3);
    return {
      state: this.state, expr: this.expr, clip: this.clip,
      armR: [d(-r.armR.rotation.x), d(-r.armR.rotation.z)], armL: [d(-r.armL.rotation.x), d(r.armL.rotation.z)],
      neckYaw: d(r.neck.rotation.y), torsoYaw: d(r.torso.rotation.y), lean: d(r.torso.rotation.z),
      squash: d(r.hips.scale.y - 1), log: this.log.slice(-8),
    };
  }
}
