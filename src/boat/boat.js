import * as THREE from 'three';
import { buildBoat } from './boatModel.js';
import { CaptainAnimator } from './captainAnimator.js';
import { waveHeight } from '../scene/water.js';
import { CONFIG, statToMaxSpeed, statToAccel, statToTurn, statToMass, clamp } from '../config.js';
import { sfx } from '../audio/sfx.js';

const _f = new THREE.Vector3(), _r = new THREE.Vector3();
const COL = {
  wake: new THREE.Color(0xffffff), blue: new THREE.Color(0x4fc3ff), orange: new THREE.Color(0xff8a1c),
  flame: new THREE.Color(0xffb020), ink: new THREE.Color(0x15102a), gold: new THREE.Color(0xffd700),
  smoke: new THREE.Color(0x777777), pink: new THREE.Color(0xff8ad0), wind: new THREE.Color(0xc8f4ff),
};
const TIMERS = ['boost', 'spin', 'slow', 'ink', 'shield', 'immune', 'gold', 'ram', 'overPenalty', 'ice', 'tailwind', 'abilityCd'];

// The side (-1 left, +1 right) of the nearest rival behind b within range, or 0 if none.
export function rivalBehindSide(b, range = 40) {
  const fx = Math.sin(b.heading), fz = Math.cos(b.heading);
  let best = range * range, side = 0;
  for (const o of b.game.boats) {
    if (o === b) continue;
    const dx = o.pos.x - b.pos.x, dz = o.pos.z - b.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= best || dx * fx + dz * fz >= 0) continue;
    best = d2;
    side = dx * -fz + dz * fx >= 0 ? 1 : -1; // dot with the boat's right vector (-cos h, 0, sin h)
  }
  return side;
}

// Everything the captain animator may react to, read fresh each frame.
// lookSide is latched while looking back so the head and the camera never swap sides mid-glance.
export function readSignals(b) {
  if (!b.input.lookBack) b.lookSide = rivalBehindSide(b) || -1;
  const control = b.game.raceStarted && b.spin <= 0;
  const itemReady = !!b.item && b.rollTimer <= 0;
  return {
    speed01: clamp(b.speed / b.maxSpeed, -0.5, 1.5),
    steer: control ? b.input.steer : 0,
    drifting: b.drifting, driftDir: b.driftDir,
    boost: b.boost > 0 || b.overdrive > 0,
    airborne: b.airborne, vy: b.vy,
    spin: b.spin > 0,
    itemCount: itemReady ? b.itemCharges : 0,
    itemReady,
    abilityReady: b.abilityCd <= 0 && !b.finished && b.game.raceStarted,
    abilityCd: b.abilityCd,
    finished: b.finished, place: b.place,
    lookBack: !!b.input.lookBack,
    lookSide: b.lookSide,
    ink: b.ink > 0,
  };
}

export class Boat {
  constructor(game, ch, isPlayer) {
    this.game = game;
    this.ch = ch;
    this.isPlayer = isPlayer;
    this.name = ch.name;

    this.root = new THREE.Group();
    this.tilt = new THREE.Group();
    this.model = buildBoat(ch);
    this.tilt.add(this.model);
    this.root.add(this.tilt);
    this.animator = new CaptainAnimator(this.model.userData.rig, ch);

    this.shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(3.4, 20, 14),
      new THREE.MeshStandardMaterial({ color: 0x7fe0ff, emissive: 0x2a9fd6, transparent: true, opacity: 0.32, roughness: 0.1, depthWrite: false }));
    this.shieldMesh.position.y = 0.8;
    this.auraMesh = new THREE.Mesh(new THREE.SphereGeometry(3.1, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.auraMesh.position.y = 0.8;
    this.root.add(this.shieldMesh, this.auraMesh);
    game.scene.add(this.root);

    const s = ch.stats;
    this.maxSpeed = statToMaxSpeed(s.speed);
    this.accel = statToAccel(s.accel);
    this.turnRate = statToTurn(s.handling);
    this.mass = statToMass(s.weight);
    this.L = this.model.userData.L;
    this.W = this.model.userData.W;

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.input = { throttle: 0, steer: 0, drift: false, useItem: false, ability: false, back: false, lookBack: false };
    this.reset();
  }

  reset() {
    this.vel.set(0, 0, 0);
    this.heading = 0; this.y = 0; this.vy = 0; this.airborne = false; this.onRamp = false;
    for (const k of TIMERS) this[k] = 0;
    this.overdrive = 0; this.spinDur = 1;
    this.drifting = false; this.driftDir = 0; this.driftCharge = 0; this.hop = 0;
    this.item = null; this.itemCharges = 0; this.rollTimer = 0; this.luckyRoll = false;
    this.trackIdx = -1; this.lastIdx = 0; this.progress = 0; this.lap = 1;
    this.finished = false; this.finishTime = 0; this.place = 8;
    this.rubber = 1; this.stuck = 0; this.speed = 0; this.lat = 0;
    this.lean = 0; this.pitch = 0; this.flagT = Math.random() * 10; this.lookSide = -1;
  }

  placeAt(idx, lat) {
    const tr = this.game.track;
    tr.pointAt(idx, lat, this.pos);
    this.heading = tr.headingAt(idx);
    this.trackIdx = this.lastIdx = idx;
    this.progress = idx > tr.N / 2 ? idx - tr.N : idx;
    this.y = 0;
    this._syncMesh(0);
  }

  get forward() { return _f.set(Math.sin(this.heading), 0, Math.cos(this.heading)); }

  // ---------- effects ----------
  hit() {
    if (this.immune > 0 || this.finished) return false;
    if (this.shield > 0) { this.popShield(); return false; }
    this.spin = this.spinDur = 1.3;
    this.drifting = false;
    this.vel.multiplyScalar(0.3);
    const P = this.game.particles;
    for (let k = 0; k < 18; k++) P.emit(this.pos.x, this.y + 0.5, this.pos.z, (Math.random() - 0.5) * 10, 4 + Math.random() * 6, (Math.random() - 0.5) * 10, COL.wake, 1.6, 0.9, 18);
    if (this.isPlayer) { sfx.hit(); this.game.shake = 0.6; }
    return true;
  }
  popShield() {
    this.shield = 0;
    if (this.isPlayer) sfx.pop();
    const P = this.game.particles;
    for (let k = 0; k < 20; k++) P.emit(this.pos.x, this.y + 1, this.pos.z, (Math.random() - 0.5) * 12, Math.random() * 8, (Math.random() - 0.5) * 12, COL.blue, 1.0, 0.6, 6);
  }
  applySlow(t) {
    if (this.immune > 0 || this.finished) return false;
    if (this.shield > 0) { this.popShield(); return false; }
    this.slow = Math.max(this.slow, t);
    return true;
  }
  applyInk(t) {
    if (this.immune > 0 || this.finished) return false;
    this.ink = Math.max(this.ink, t);
    if (this.isPlayer) this.game.hud.toast('🦑 Inked!');
    return true;
  }
  addBoost(t) {
    if (this.boost < 0.2 && this.isPlayer) sfx.boost();
    this.boost = Math.max(this.boost, t);
  }
  startRoll() {
    if (this.item || this.rollTimer > 0) return;
    this.rollTimer = this.isPlayer ? 1.5 : 1.0;
  }
  onItemBox() {
    if (this.isPlayer) sfx.pickup();
    if (!this.item && this.rollTimer <= 0 && this.gold <= 0) this.startRoll();
  }

  useAbility() {
    const a = this.ch.ability;
    if (this.abilityCd > 0 || this.finished) return;
    if (this.spin > 0 && a.id !== 'heal') return;
    this.abilityCd = a.cooldown;
    const P = this.game.particles;
    switch (a.id) {
      case 'ram': this.ram = 3; this.addBoost(0.3); break;
      case 'heal':
        this.spin = 0; this.slow = 0; this.ink = 0; this.immune = 2.5;
        for (let k = 0; k < 24; k++) P.emit(this.pos.x, this.y + 1, this.pos.z, (Math.random() - 0.5) * 8, 3 + Math.random() * 5, (Math.random() - 0.5) * 8, COL.pink, 1.2, 1.0, 2);
        break;
      case 'dash': {
        const f = this.forward;
        this.vel.addScaledVector(f, 24);
        this.addBoost(0.5);
        break;
      }
      case 'overdrive': this.overdrive = 4; this.overPenalty = 0; break;
      case 'iceslide': this.ice = 4; break;
      case 'inkcloud': this.game.items.spawnInkCloud(this); break;
      case 'tailwind':
        this.tailwind = 5;
        if (!this.airborne) { this.airborne = true; this.onRamp = false; this.vy = 12; }
        break;
      case 'treasure':
        this.luckyRoll = true;
        if (!this.item && this.rollTimer <= 0 && this.gold <= 0) this.startRoll();
        break;
    }
    if (this.isPlayer) { sfx.ability(); this.game.hud.toast(`${a.icon} ${a.name}!`); }
  }

  respawn() {
    const tr = this.game.track;
    const i = this.trackIdx;
    tr.pointAt(i, 0, this.pos);
    this.heading = tr.headingAt(i);
    this.vel.set(0, 0, 0);
    this.spin = 0; this.drifting = false; this.immune = Math.max(this.immune, 1.2);
    this.stuck = 0;
  }

  // ---------- simulation ----------
  update(dt, t) {
    const g = this.game, tr = g.track, inp = this.input, N = tr.N;
    for (const k of TIMERS) if (this[k] > 0) this[k] = Math.max(0, this[k] - dt);
    if (this.overdrive > 0) { this.overdrive -= dt; if (this.overdrive <= 0) { this.overdrive = 0; this.overPenalty = 2; } }
    if (this.rollTimer > 0) {
      this.rollTimer -= dt;
      if (this.rollTimer <= 0) {
        this.rollTimer = 0;
        this.item = g.items.rollFor(this);
        if (this.isPlayer) sfx.got();
      }
    }

    const live = g.raceStarted;
    const control = live && this.spin <= 0;
    const throttle = control ? inp.throttle : 0;
    const steer = control ? inp.steer : 0;
    if (live && !this.finished) {
      if (inp.useItem) {
        if (this.gold > 0) this.addBoost(0.7);
        else if (this.item && this.rollTimer <= 0) g.items.use(this);
      }
      if (inp.ability) this.useAbility();
    }
    inp.useItem = false; inp.ability = false;

    let maxS = this.maxSpeed * this.rubber;
    if (this.boost > 0) maxS *= 1.42;
    if (this.overdrive > 0) maxS *= 1.25; else if (this.overPenalty > 0) maxS *= 0.85;
    if (this.tailwind > 0) maxS *= 1.15;
    if (this.ram > 0) maxS *= 1.1;
    if (this.slow > 0) maxS *= 0.5;

    let fs = this.vel.x * Math.sin(this.heading) + this.vel.z * Math.cos(this.heading);

    // --- steering & drift ---
    if (!this.airborne) {
      if (control && inp.drift && !this.drifting && Math.abs(steer) > 0.3 && fs > 16) {
        this.drifting = true; this.driftDir = Math.sign(steer); this.driftCharge = 0; this.hop = 0.35;
      }
      if (this.drifting && (!inp.drift || fs < 10 || !control)) {
        if (control) {
          if (this.driftCharge > 2.2) this.addBoost(1.25);
          else if (this.driftCharge > 1.0) this.addBoost(0.65);
        }
        this.drifting = false; this.driftCharge = 0;
      }
      const sf = Math.min(1, Math.abs(fs) / 14) * (fs >= 0 ? 1 : -1);
      let turn;
      if (this.drifting) {
        turn = this.driftDir * this.turnRate * (0.8 + 0.55 * steer * this.driftDir) * (this.ice > 0 ? 1.2 : 1);
        this.driftCharge += dt * (0.7 + 0.5 * Math.max(0, steer * this.driftDir)) * (this.ice > 0 ? 3 : 1);
      } else turn = steer * this.turnRate;
      this.heading -= turn * sf * dt;
    } else {
      this.heading -= steer * this.turnRate * 0.35 * dt;
    }

    // --- velocity in the new heading frame ---
    const sh = Math.sin(this.heading), chd = Math.cos(this.heading);
    _f.set(sh, 0, chd); _r.set(-chd, 0, sh);
    fs = this.vel.dot(_f);
    let ls = this.vel.dot(_r);
    if (!this.airborne) {
      if (this.boost > 0 && fs < maxS) fs += 70 * dt;
      if (throttle > 0) { if (fs < maxS) fs += this.accel * throttle * dt * (fs < maxS * 0.5 ? 1.3 : 1); }
      else if (throttle < 0) fs -= (fs > 0 ? 45 : this.accel * 0.6) * dt;
      else fs -= fs * 0.5 * dt;
      if (fs > maxS) fs += (maxS - fs) * Math.min(1, 2.5 * dt);
      fs = Math.max(fs, -18);
      if (this.spin > 0) fs *= Math.exp(-2.5 * dt);
      const grip = this.drifting ? 2.2 : 9;
      ls *= Math.exp(-grip * dt);
      this.vel.set(_f.x * fs + _r.x * ls, 0, _f.z * fs + _r.z * ls);
    }
    this.speed = fs;
    this.pos.addScaledVector(this.vel, dt);

    // --- channel walls ---
    const idx = tr.nearestIndex(this.pos, this.trackIdx);
    this.trackIdx = idx;
    const cp = tr.pos[idx], n = tr.nor[idx];
    let lat = (this.pos.x - cp.x) * n.x + (this.pos.z - cp.z) * n.z;
    const lim = tr.halfWidth - 2.5;
    if (Math.abs(lat) > lim) {
      const sg = Math.sign(lat), over = Math.abs(lat) - lim;
      this.pos.x -= n.x * over * sg; this.pos.z -= n.z * over * sg;
      lat = sg * lim;
      const vn = (this.vel.x * n.x + this.vel.z * n.z) * sg;
      if (vn > 0) {
        this.vel.x -= n.x * sg * vn * 1.5; this.vel.z -= n.z * sg * vn * 1.5;
        this.vel.multiplyScalar(0.9);
        if (vn > 10) {
          for (let k = 0; k < 8; k++) g.particles.emit(this.pos.x + n.x * sg * 1.5, 0.5, this.pos.z + n.z * sg * 1.5, (Math.random() - 0.5) * 6, 4 + Math.random() * 4, (Math.random() - 0.5) * 6, COL.wake, 1.4, 0.7, 16);
          if (this.isPlayer) { sfx.bump(); g.shake = Math.max(g.shake, 0.25); }
        }
      }
    }
    this.lat = lat;
    for (const o of tr.obstacles) {
      const dx = this.pos.x - o.x, dz = this.pos.z - o.z;
      const d = Math.hypot(dx, dz), min = o.r + 1.8;
      if (d < min && d > 0.001) {
        const nx = dx / d, nz = dz / d;
        this.pos.x = o.x + nx * min; this.pos.z = o.z + nz * min;
        const vn = this.vel.x * nx + this.vel.z * nz;
        if (vn < 0) { this.vel.x -= nx * vn * 1.6; this.vel.z -= nz * vn * 1.6; this.vel.multiplyScalar(0.7); if (this.isPlayer) sfx.bump(); }
      }
    }

    // --- progress ---
    this.progress += tr.wrapDiff(idx, this.lastIdx);
    this.lastIdx = idx;

    if (!this.airborne && tr.onBoostPad(idx, lat)) this.addBoost(1.0);

    // --- vertical ---
    const water = waveHeight(this.pos.x, this.pos.z, t);
    const rh = tr.rampHeight(idx, lat);
    if (this.airborne) {
      this.vy -= CONFIG.gravity * dt;
      this.y += this.vy * dt;
      const ground = rh != null ? Math.max(rh, water) : water;
      if (this.y <= ground) {
        this.y = ground; this.airborne = false;
        if (this.vy < -10) {
          for (let k = 0; k < 16; k++) g.particles.emit(this.pos.x, 0.4, this.pos.z, (Math.random() - 0.5) * 9, 3 + Math.random() * 5, (Math.random() - 0.5) * 9, COL.wake, 1.8, 0.8, 16);
          if (this.isPlayer) sfx.splash();
        }
        this.vy = 0;
      }
    } else if (rh != null && rh > water) {
      this.y = rh; this.onRamp = true;
    } else if (this.onRamp && this.y > water + 1) {
      this.airborne = true; this.onRamp = false;
      this.vy = 6 + Math.max(0, fs) * 0.13;
    } else {
      this.y = water; this.onRamp = false;
    }

    // --- stuck recovery (AI / autopilot only) ---
    if (live && control && throttle > 0 && Math.abs(fs) < 3) this.stuck += dt; else this.stuck = 0;
    if (this.stuck > 2.5 && (!this.isPlayer || this.finished)) this.respawn();

    this._fx(dt, t, fs, steer);
    this._syncMesh(dt, t, steer, fs);
    this.animator.update(dt, t, readSignals(this));
  }

  _fx(dt, t, fs, steer) {
    const P = this.game.particles;
    const sx = this.pos.x - _f.x * this.L * 0.45, sz = this.pos.z - _f.z * this.L * 0.45;
    if (!this.airborne && Math.abs(fs) > 6) {
      for (const s of [-1, 1]) {
        P.emit(sx + _r.x * s * this.W * 0.4, this.y + 0.2, sz + _r.z * s * this.W * 0.4,
          -_f.x * 2 + _r.x * s * 3, 1.5, -_f.z * 2 + _r.z * s * 3, COL.wake, 1.1 + Math.abs(fs) * 0.01, 0.9, 3);
      }
    }
    if (this.boost > 0 || this.overdrive > 0) {
      P.emit(sx, this.y + 0.5, sz, -_f.x * 10 + (Math.random() - 0.5) * 2, 1 + Math.random(), -_f.z * 10 + (Math.random() - 0.5) * 2, this.overdrive > 0 ? COL.orange : COL.flame, 1.2, 0.3, 0);
    }
    if (this.drifting && this.driftCharge > 1.0) {
      const c = this.driftCharge > 2.2 ? COL.orange : COL.blue;
      for (const s of [-1, 1]) P.emit(sx + _r.x * s * this.W * 0.55, this.y + 0.3, sz + _r.z * s * this.W * 0.55, (Math.random() - 0.5) * 4, 3 + Math.random() * 3, (Math.random() - 0.5) * 4, c, 0.7, 0.35, 12);
    }
    if (this.ink > 0 && Math.random() < 0.4) P.emit(this.pos.x, this.y + 2.6, this.pos.z, (Math.random() - 0.5) * 2, 0.5, (Math.random() - 0.5) * 2, COL.ink, 1.8, 0.8, -1);
    if (this.gold > 0 || this.immune > 0) P.emit(this.pos.x + (Math.random() - 0.5) * 3, this.y + Math.random() * 2, this.pos.z + (Math.random() - 0.5) * 3, 0, 2, 0, this.gold > 0 ? COL.gold : COL.pink, 0.8, 0.5, 0);
    if (this.tailwind > 0 && Math.random() < 0.6) P.emit(this.pos.x + (Math.random() - 0.5) * 4, this.y + 1 + Math.random() * 2, this.pos.z + (Math.random() - 0.5) * 4, -_f.x * 20, 0, -_f.z * 20, COL.wind, 0.6, 0.4, 0);
    const sm = this.model.userData.smoke;
    if (sm && Math.random() < 0.3) {
      const wx = this.pos.x - _f.x * this.L * 0.24, wz = this.pos.z - _f.z * this.L * 0.24;
      P.emit(wx, this.y + sm.y, wz, -_f.x * 3, 3, -_f.z * 3, COL.smoke, 1.4, 1.2, -1);
    }
  }

  _syncMesh(dt, t = 0, steer = 0, fs = 0) {
    this.root.position.set(this.pos.x, this.y, this.pos.z);
    const spinA = this.spin > 0 ? (1 - this.spin / this.spinDur) * Math.PI * 4 : 0;
    this.root.rotation.y = this.heading + spinA;
    const k = 1 - Math.exp(-8 * (dt || 1));
    const leanT = this.drifting ? this.driftDir * 0.24 : steer * 0.13 * clamp(fs / 30, 0, 1);
    this.lean += (leanT - this.lean) * k;
    let pitchT = 0;
    if (this.airborne) pitchT = clamp(-this.vy * 0.025, -0.4, 0.4);
    else if (this.onRamp) pitchT = -0.1;
    else {
      const f = this.forward;
      const hf = waveHeight(this.pos.x + f.x * 2, this.pos.z + f.z * 2, t) - waveHeight(this.pos.x - f.x * 2, this.pos.z - f.z * 2, t);
      pitchT = -hf * 0.3 - (this.boost > 0 ? 0.06 : 0);
    }
    this.pitch += (pitchT - this.pitch) * k;
    this.tilt.rotation.set(this.pitch, 0, this.lean);
    if (this.hop > 0) this.hop = Math.max(0, this.hop - (dt || 0));
    this.tilt.position.y = Math.sin((this.hop / 0.35) * Math.PI) * 0.6 * (this.hop > 0 ? 1 : 0);

    const ud = this.model.userData;
    ud.prop.rotation.z += (dt || 0) * (4 + Math.abs(fs) * 0.8);
    this.flagT += (dt || 0) * (3 + Math.abs(fs) * 0.1);
    if (ud.flag) ud.flag.rotation.y = Math.PI / 2 + Math.sin(this.flagT * 2) * 0.25;

    this.shieldMesh.visible = this.shield > 0;
    if (this.shield > 0) this.shieldMesh.rotation.y += (dt || 0) * 1.5;
    let aura = null;
    if (this.gold > 0) aura = 0xffd700;
    else if (this.ram > 0) aura = 0xff3b30;
    else if (this.immune > 0) aura = 0xff8ad0;
    else if (this.overdrive > 0) aura = 0xff7a1a;
    else if (this.ice > 0) aura = 0x9fe8ff;
    else if (this.tailwind > 0) aura = 0xc8f4ff;
    else if (this.slow > 0) aura = 0x444444;
    this.auraMesh.visible = aura !== null;
    if (aura !== null) {
      this.auraMesh.material.color.setHex(aura);
      this.auraMesh.scale.setScalar(1 + Math.sin(t * 10) * 0.05);
    }
  }

  // Frees what this boat owns. Cached materials and the toon ramp are shared, so they stay.
  dispose() {
    this.game.scene.remove(this.root);
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      if (!o.material.userData.shared) o.material.dispose();
    });
  }
}
