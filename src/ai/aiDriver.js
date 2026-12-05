import { clamp, wrapAngle } from '../config.js';
import { rivalBehindSide } from '../boat/boat.js';

export class AIDriver {
  constructor(game, boat, skill = 1, autopilot = false) {
    this.g = game;
    this.b = boat;
    this.skill = skill;
    this.autopilot = autopilot;
    this.lane = 0; this.laneT = 0;
    this.lastItem = null; this.itemT = 0; this.hold = 0;
    this.abT = 1 + Math.random() * 3;
    this.goldT = 0;
    this.lookT = 0; this.lookCool = 2 + Math.random() * 3;
  }

  update(dt) {
    const g = this.g, b = this.b, tr = g.track, N = tr.N, inp = b.input;
    const hw = tr.halfWidth;
    inp.back = false;

    this.laneT -= dt;
    if (this.laneT <= 0) { this.lane = (Math.random() * 2 - 1) * hw * 0.45; this.laneT = 2 + Math.random() * 3; }
    const spd = Math.max(0, b.speed);
    let lane = this.lane;

    if (!this.autopilot && !b.item && b.rollTimer <= 0) {
      const box = g.boxes.nearestAhead(b, 50);
      if (box) lane = box.lat;
    }

    // avoid hazards ahead
    const fx = Math.sin(b.heading), fz = Math.cos(b.heading);
    for (const e of g.items.entities) {
      if (!e.hazard || e.owner === b && e.age < 1) continue;
      const dx = e.pos.x - b.pos.x, dz = e.pos.z - b.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 40 * 40 || dx * fx + dz * fz < 0) continue;
      const el = e.lat ?? 0;
      const r = (e.radius || 2) + 3.5;
      if (Math.abs(el - lane) < r) lane = el + (lane >= el ? 1 : -1) * (r + 1.5);
    }
    // a bit of separation from the boat directly in front
    lane = clamp(lane, -hw + 4, hw - 4);

    const look = Math.round((10 + spd * 0.35) / tr.spacing);
    const ti = (b.trackIdx + look) % N;
    const p = tr.pos[ti], n = tr.nor[ti];
    const tx = p.x + n.x * lane, tz = p.z + n.z * lane;
    const desired = Math.atan2(tx - b.pos.x, tz - b.pos.z);
    const diff = wrapAngle(desired - b.heading);
    let steer = clamp(-diff * 2.6, -1, 1);
    if (b.ink > 0) steer = clamp(steer + Math.sin(g.t * 5 + this.skill * 17) * 0.75, -1, 1);
    inp.steer = steer;
    inp.throttle = Math.abs(diff) > 1.0 && spd > 25 ? 0.2 : 1;

    // drifting through sharp bends
    if (!b.drifting) {
      inp.drift = tr.turnAhead(b.trackIdx, 30) > 0.45 && spd > 28 && Math.abs(steer) > 0.35;
    } else {
      const wrongSide = Math.sign(steer) !== b.driftDir && Math.abs(diff) > 0.25;
      inp.drift = !wrongSide && tr.turnAhead(b.trackIdx, 12) > 0.12;
    }

    if (this.autopilot) { b.rubber = 1; inp.lookBack = false; return; }

    // rubber banding relative to the player
    const pl = g.player;
    const gap = (b.progress - pl.progress) * tr.spacing;
    let rb = 1;
    if (gap > 120) rb = 0.9; else if (gap > 40) rb = 0.96;
    else if (gap < -200) rb = 1.12; else if (gap < -70) rb = 1.06;
    b.rubber = rb * this.skill;

    this.thinkItems(dt);
    this.thinkAbility(dt);
    this.thinkLook(dt);
  }

  // Glance over the shoulder at a rival closing in, or after firing backward.
  thinkLook(dt) {
    const b = this.b, inp = b.input;
    this.lookT -= dt; this.lookCool -= dt;
    if (inp.useItem && inp.back) this.lookT = 0.9;
    else if (this.lookT <= 0 && this.lookCool <= 0 && rivalBehindSide(b, 15)) {
      this.lookT = 0.8 + Math.random() * 0.5;
      this.lookCool = 4 + Math.random() * 4;
    }
    inp.lookBack = this.lookT > 0;
  }

  inFront(target, range, tol) {
    const b = this.b;
    const dx = target.pos.x - b.pos.x, dz = target.pos.z - b.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > range) return false;
    const a = Math.abs(wrapAngle(Math.atan2(dx, dz) - b.heading));
    return a < tol;
  }
  near(target, range) {
    return target && Math.hypot(target.pos.x - this.b.pos.x, target.pos.z - this.b.pos.z) < range;
  }

  thinkItems(dt) {
    const b = this.b, g = this.g, tr = g.track, inp = b.input;
    if (b.gold > 0) {
      this.goldT -= dt;
      if (this.goldT <= 0) { inp.useItem = true; this.goldT = 0.5; }
      return;
    }
    if (b.item !== this.lastItem) {
      this.lastItem = b.item; this.hold = 0;
      this.itemT = (0.6 + Math.random() * 2.2) / this.skill;
    }
    if (!b.item || b.rollTimer > 0) return;
    this.itemT -= dt; this.hold += dt;
    if (this.itemT > 0) return;

    const o = g.race.order, me = o.indexOf(b);
    const ahead = o[me - 1], behind = o[me + 1];
    let use = false, back = false;
    switch (b.item) {
      case 'kelp': case 'kelp3': use = tr.turnAhead(b.trackIdx, 40) < 0.3; break;
      case 'shield': case 'ink': case 'tidal': case 'anchor': use = true; break;
      case 'eel': use = me > 0 || this.hold > 6; break;
      case 'torpedo':
        if (ahead && this.inFront(ahead, 75, 0.22)) use = true;
        else if (behind && this.near(behind, 25) && this.hold > 3) { use = true; back = true; }
        else if (this.hold > 10) use = true;
        break;
      case 'mine': case 'whirlpool': case 'chest':
        use = (behind && this.near(behind, 35)) || this.hold > 8;
        break;
      default: use = true;
    }
    if (use) { inp.useItem = true; inp.back = back; }
  }

  thinkAbility(dt) {
    const b = this.b, g = this.g, tr = g.track;
    if (b.abilityCd > 0) return;
    this.abT -= dt;
    if (this.abT > 0) return;
    this.abT = 0.4 + Math.random() * 0.8;
    const o = g.race.order, me = o.indexOf(b);
    let use = false;
    switch (b.ch.ability.id) {
      case 'ram': use = g.boats.some((x) => x !== b && this.inFront(x, 14, 0.6)); break;
      case 'heal': use = b.spin > 0 || b.slow > 0 || b.ink > 0; break;
      case 'dash': case 'overdrive': case 'tailwind': use = tr.turnAhead(b.trackIdx, 40) < 0.25 && Math.random() < 0.5; break;
      case 'iceslide': use = tr.turnAhead(b.trackIdx, 30) > 0.5; break;
      case 'inkcloud': use = this.near(o[me + 1], 25); break;
      case 'treasure': use = !b.item && b.rollTimer <= 0; break;
    }
    if (use) b.input.ability = true;
  }
}
