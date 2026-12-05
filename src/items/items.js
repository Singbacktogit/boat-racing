import * as THREE from 'three';
import { waveHeight } from '../scene/water.js';
import { sfx } from '../audio/sfx.js';
import { defineSprite, fitUV, frameTexture } from '../gfx/atlas.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import chestUrl from '../assets/chest.glb?url';

// front/back = roulette weight when in 1st place / last place (linearly blended by position).
export const ITEMS = {
  kelp: { name: 'Turbo Kelp', front: 10, back: 12 },
  kelp3: { name: 'Triple Kelp', front: 0, back: 12 },
  shield: { name: 'Bubble Shield', front: 18, back: 3 },
  ink: { name: 'Squid Ink', front: 5, back: 8 },
  torpedo: { name: 'Torpedo', front: 20, back: 8 },
  eel: { name: 'Homing Eel', front: 3, back: 14 },
  mine: { name: 'Floating Mine', front: 22, back: 2 },
  whirlpool: { name: 'Whirlpool', front: 14, back: 4 },
  tidal: { name: 'Tidal Wave', front: 0, back: 6 },
  anchor: { name: 'Anchor Drop', front: 0, back: 8 },
  gold: { name: 'Golden Propeller', front: 0, back: 8 },
  chest: { name: 'Trap Chest', front: 16, back: 3 },
};
export const ITEM_ORDER = Object.keys(ITEMS);

const CHEST_SCALE = 1.1;
const CHEST_STUN = 2.2; // seconds a racer sits dead in the water after springing a chest
const CHEST_SPRUNG = 2.6; // seconds the opened chest lingers before it is gone

defineSprite('whirlpool', {
  w: 256, h: 256,
  draw(g) {
    const grd = g.createRadialGradient(128, 128, 5, 128, 128, 128);
    grd.addColorStop(0, 'rgba(5,30,60,1)'); grd.addColorStop(0.6, 'rgba(30,120,180,0.85)'); grd.addColorStop(1, 'rgba(120,220,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 5;
    for (let arm = 0; arm < 4; arm++) {
      g.beginPath();
      for (let k = 0; k < 120; k++) {
        const a = arm * Math.PI / 2 + k * 0.08, r = k * 1.0;
        const x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r;
        if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
  },
});

export class ItemSystem {
  constructor(game) {
    this.game = game;
    this.entities = [];
    this.events = [];
    const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.3, flatShading: true, ...o });
    this.m = {
      metal: std(0x8f99a3), red: std(0xe23b2e), dark: std(0x22262d), eel: std(0x9be22a, { emissive: 0x2a5a00 }),
      eelBelly: std(0xffe35a), white: std(0xffffff), anchor: std(0x3a3f48, { metalness: 0.7 }),
      wave: new THREE.MeshStandardMaterial({ color: 0x3fb8ff, transparent: true, opacity: 0.75, roughness: 0.1, side: THREE.DoubleSide }),
      whirl: new THREE.MeshBasicMaterial({ map: frameTexture('whirlpool'), transparent: true, depthWrite: false }),
      inkCloud: new THREE.MeshBasicMaterial({ color: 0x15102a, transparent: true, opacity: 0.75, depthWrite: false }),
    };
    // The chest is the one loaded model; until it arrives the roulette leaves it out.
    this.chest = null;
    new GLTFLoader().load(chestUrl, (gltf) => {
      gltf.scene.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.chest = { scene: gltf.scene, clips: Object.fromEntries(gltf.animations.map((a) => [a.name, a])) };
    });
  }

  get scene() { return this.game.scene; }
  get track() { return this.game.track; }

  reset() {
    for (const e of this.entities) this.scene.remove(e.mesh);
    this.entities = [];
    this.events = [];
  }

  // ---------- roulette ----------
  rollFor(b) {
    const o = this.game.race.order;
    let p = o.length > 1 ? Math.max(0, o.indexOf(b)) / (o.length - 1) : 0;
    if (b.luckyRoll) { p = 1; b.luckyRoll = false; }
    let total = 0;
    const w = ITEM_ORDER.map((id) => {
      const it = ITEMS[id];
      const v = id === 'chest' && !this.chest ? 0 : it.front + (it.back - it.front) * p;
      total += v;
      return v;
    });
    let r = Math.random() * total;
    let id = ITEM_ORDER[0];
    for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) { id = ITEM_ORDER[i]; break; } }
    b.itemCharges = id === 'kelp3' ? 3 : 1;
    return id;
  }

  ahead(b) {
    const o = this.game.race.order;
    return o.slice(0, o.indexOf(b)).filter((r) => !r.finished);
  }

  // ---------- usage ----------
  use(b) {
    const id = b.item;
    if (!id) return;
    const g = this.game;
    let consumed = true;
    switch (id) {
      case 'kelp': b.addBoost(1.2); break;
      case 'kelp3':
        b.addBoost(1.2); b.itemCharges--;
        consumed = b.itemCharges <= 0;
        break;
      case 'shield': b.shield = 8; if (b.isPlayer) sfx.shield(); break;
      case 'ink': {
        const targets = this.ahead(b);
        targets.forEach((r) => r.applyInk(4.5));
        if (b.isPlayer) g.hud.toast(targets.length ? `🦑 Inked ${targets.length} rival${targets.length > 1 ? 's' : ''}!` : '🦑 Nobody ahead!');
        break;
      }
      case 'torpedo': this.spawnTorpedo(b, b.input.back); break;
      case 'eel': this.spawnEel(b); break;
      case 'mine': this.spawnMine(b); break;
      case 'chest': this.spawnChest(b); break;
      case 'whirlpool': this.spawnWhirlpool(b); break;
      case 'tidal': this.tidalWave(b); break;
      case 'anchor': this.anchorDrop(b); break;
      case 'gold': b.gold = 6; b.addBoost(0.7); break;
    }
    if (consumed) { b.item = null; b.itemCharges = 0; }
  }

  _add(e) {
    e.age = 0;
    this.scene.add(e.mesh);
    this.entities.push(e);
    return e;
  }

  _boatHit(pos, r, exclude, maxY = 2.4) {
    for (const b of this.game.boats) {
      if (b === exclude || b.finished) continue;
      if (b.y - pos.y > maxY) continue;
      const dx = b.pos.x - pos.x, dz = b.pos.z - pos.z;
      if (dx * dx + dz * dz < r * r) return b;
    }
    return null;
  }

  explode(pos, big = false) {
    this.game.particles.burst('blast', pos.x, pos.y + 0.5, pos.z, big ? 40 : 26);
    const pl = this.game.player;
    if (pl && pl.pos.distanceTo(pos) < 70) sfx.boom();
  }

  _placeBehind(b, dist) {
    const f = b.forward;
    const pos = new THREE.Vector3(b.pos.x - f.x * dist, 0, b.pos.z - f.z * dist);
    const idx = this.track.nearestIndex(pos, b.trackIdx);
    const lat = Math.max(-this.track.halfWidth + 2, Math.min(this.track.halfWidth - 2, this.track.lateral(pos, idx)));
    this.track.pointAt(idx, lat, pos);
    return { pos, idx, lat };
  }

  // Torpedo: straight shot, bounces off walls up to 3 times.
  spawnTorpedo(b, backwards) {
    const f = b.forward.clone();
    if (backwards) f.negate();
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 2.2, 10), this.m.metal);
    body.rotation.x = Math.PI / 2;
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), this.m.red);
    nose.position.z = 1.1;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.4), this.m.red);
    fin.position.z = -1;
    const fin2 = fin.clone(); fin2.rotation.z = Math.PI / 2;
    mesh.add(body, nose, fin, fin2);
    const pos = b.pos.clone().addScaledVector(f, 4);
    const speed = (backwards ? 0 : Math.max(0, b.speed)) + 48;
    if (b.isPlayer) sfx.fire();
    this._add({
      type: 'torpedo', mesh, pos, dir: f, speed, owner: b, life: 7, bounces: 0, idx: b.trackIdx, hazard: false,
      update: (e, dt, t) => {
        e.pos.addScaledVector(e.dir, e.speed * dt);
        const tr = this.track;
        e.idx = tr.nearestIndex(e.pos, e.idx);
        const n = tr.nor[e.idx];
        const lat = tr.lateral(e.pos, e.idx);
        if (Math.abs(lat) > tr.halfWidth - 1) {
          const sg = Math.sign(lat);
          const dn = e.dir.x * n.x * sg + e.dir.z * n.z * sg;
          if (dn > 0) { e.dir.x -= 2 * dn * n.x * sg; e.dir.z -= 2 * dn * n.z * sg; }
          e.pos.x -= n.x * sg * (Math.abs(lat) - tr.halfWidth + 1);
          e.pos.z -= n.z * sg * (Math.abs(lat) - tr.halfWidth + 1);
          if (++e.bounces > 3) { this.explode(e.pos); return false; }
        }
        for (const o of tr.obstacles) if (Math.hypot(e.pos.x - o.x, e.pos.z - o.z) < o.r + 0.5) { this.explode(e.pos); return false; }
        e.pos.y = waveHeight(e.pos.x, e.pos.z, t) + 0.35;
        e.mesh.position.copy(e.pos);
        e.mesh.rotation.y = Math.atan2(e.dir.x, e.dir.z);
        this.game.particles.emit('trail', e.pos.x - e.dir.x * 1.4, e.pos.y, e.pos.z - e.dir.z * 1.4, 0, 1.5, 0);
        const hit = this._boatHit(e.pos, 2.7, e.age < 0.4 ? e.owner : null);
        if (hit) { hit.hit(); this.explode(e.pos); return false; }
        return e.age < e.life;
      },
    });
  }

  // Homing eel: swims along the course, then locks onto the racer directly ahead.
  spawnEel(b) {
    const o = this.game.race.order;
    const target = o[o.indexOf(b) - 1] || null;
    const mesh = new THREE.Group();
    const segs = [];
    for (let k = 0; k < 7; k++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.55 - k * 0.05, 10, 8), k % 2 ? this.m.eelBelly : this.m.eel);
      s.castShadow = true;
      mesh.add(s); segs.push(s);
    }
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 5), this.m.white);
    eyeL.position.set(0.25, 0.25, 0.3); segs[0].add(eyeL);
    const eyeR = eyeL.clone(); eyeR.position.x = -0.25; segs[0].add(eyeR);
    const pos = b.pos.clone().addScaledVector(b.forward, 4);
    const trail = [];
    if (b.isPlayer) { sfx.fire(); this.game.hud.toast(target ? `🐍 Eel hunting ${target.name}!` : '🐍 Eel released!'); }
    if (target && target.isPlayer) this.game.hud.toast('🐍 An eel is coming for you!');
    this._add({
      type: 'eel', mesh, pos, owner: b, target, life: 9, fidx: b.trackIdx, lat: b.lat, hazard: false,
      update: (e, dt, t) => {
        const tr = this.track;
        const speed = 100;
        const tg = e.target && !e.target.finished ? e.target : null;
        if (tg && tg.pos.distanceTo(e.pos) < 22) {
          const d = new THREE.Vector3(tg.pos.x - e.pos.x, 0, tg.pos.z - e.pos.z);
          const dl = d.length();
          if (dl > 0.01) e.pos.addScaledVector(d.divideScalar(dl), Math.min(dl, speed * dt));
          e.fidx = tr.nearestIndex(e.pos, Math.round(e.fidx));
        } else {
          e.fidx = tr.wrap(e.fidx + (speed * dt) / tr.spacing);
          const tl = tg ? tg.lat : 0;
          e.lat += (tl - e.lat) * Math.min(1, dt * 1.5);
          const i = Math.floor(e.fidx);
          tr.pointAt(i, e.lat, e.pos);
        }
        e.pos.y = waveHeight(e.pos.x, e.pos.z, t) + 0.4;
        trail.unshift(e.pos.clone());
        if (trail.length > 30) trail.pop();
        segs.forEach((s, k) => {
          const p = trail[Math.min(trail.length - 1, k * 2)];
          s.position.set(p.x, p.y + Math.sin(t * 12 + k) * 0.2, p.z);
        });
        if (Math.random() < 0.5) this.game.particles.emit('eel', e.pos.x, e.pos.y, e.pos.z, 0, 1, 0);
        const hit = this._boatHit(e.pos, 2.8, e.age < 0.6 ? e.owner : null);
        if (hit) { hit.hit(); this.explode(e.pos); return false; }
        return e.age < e.life;
      },
    });
  }

  spawnMine(b) {
    const { pos, idx, lat } = this._placeBehind(b, 4.5);
    const mesh = new THREE.Group();
    mesh.add(new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 10), this.m.dark));
    const spikeGeo = new THREE.ConeGeometry(0.16, 0.6, 6);
    const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7]];
    for (const d of dirs) {
      const s = new THREE.Mesh(spikeGeo, this.m.red);
      const v = new THREE.Vector3(...d).normalize();
      s.position.copy(v).multiplyScalar(0.95);
      s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
      mesh.add(s);
    }
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff2200 }));
    light.position.y = 1.0; mesh.add(light);
    mesh.children.forEach((c) => { c.castShadow = true; });
    this._add({
      type: 'mine', mesh, pos, owner: b, idx, lat, life: 40, hazard: true, radius: 2,
      update: (e, dt, t) => {
        e.pos.y = waveHeight(e.pos.x, e.pos.z, t) + 0.2;
        e.mesh.position.copy(e.pos);
        e.mesh.rotation.y += dt;
        light.visible = Math.sin(t * 8) > 0;
        const hit = this._boatHit(e.pos, 2.6, e.age < 0.8 ? e.owner : null, 1.8);
        if (hit) { hit.hit(); this.explode(e.pos, true); return false; }
        return e.age < e.life;
      },
    });
  }

  // Trap chest: sits closed behind the dropper; the first racer to touch it is stopped dead as the bear springs out.
  spawnChest(b) {
    const { pos, idx, lat } = this._placeBehind(b, 5);
    const mesh = cloneSkinned(this.chest.scene);
    mesh.scale.setScalar(CHEST_SCALE);
    mesh.rotation.y = b.heading + Math.PI; // keyhole faces the racers coming up behind
    const mixer = new THREE.AnimationMixer(mesh);
    mixer.clipAction(this.chest.clips.Idle).play();
    let sprung = 0;
    this._add({
      type: 'chest', mesh, pos, owner: b, idx, lat, life: 40, hazard: true, radius: 2,
      update: (e, dt, t) => {
        mixer.update(dt);
        const y = waveHeight(e.pos.x, e.pos.z, t) - 0.3;
        if (!e.hazard) {
          sprung += dt;
          e.mesh.position.set(e.pos.x, y - Math.max(0, sprung - 1.8) * 3, e.pos.z);
          return sprung < CHEST_SPRUNG;
        }
        e.mesh.position.set(e.pos.x, y, e.pos.z);
        e.mesh.rotation.z = Math.sin(t * 1.7 + idx) * 0.06;
        const hit = this._boatHit(e.pos, 2.6, e.age < 0.8 ? e.owner : null, 1.8);
        if (hit) {
          e.hazard = false;
          if (hit.hit(CHEST_STUN, 0)) {
            hit.boost = 0;
            if (hit.isPlayer) this.game.hud.toast('🧸 Trap chest! Stopped cold!');
          }
          mixer.stopAllAction();
          const open = mixer.clipAction(this.chest.clips.Open);
          open.setLoop(THREE.LoopOnce, 1);
          open.clampWhenFinished = true;
          open.play();
          this.game.particles.burst('spray', e.pos.x, y + 1, e.pos.z, 24);
          if (this.game.player.pos.distanceTo(e.pos) < 70) sfx.boing();
        }
        return e.age < e.life;
      },
    });
  }

  spawnWhirlpool(b) {
    const { pos, idx, lat } = this._placeBehind(b, 8);
    const R = 10;
    const geo = fitUV(new THREE.CircleGeometry(R, 40), 'whirlpool');
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, this.m.whirl.clone());
    if (b.isPlayer) sfx.whoosh();
    this._add({
      type: 'whirlpool', mesh, pos, owner: b, idx, lat, life: 6, hazard: true, radius: R * 0.7,
      update: (e, dt, t) => {
        e.mesh.position.set(e.pos.x, waveHeight(e.pos.x, e.pos.z, t) + 0.25, e.pos.z);
        e.mesh.rotation.y -= dt * 3;
        const s = Math.min(1, e.age * 3) * (e.life - e.age < 0.6 ? (e.life - e.age) / 0.6 : 1);
        e.mesh.scale.setScalar(Math.max(0.01, s));
        if (Math.random() < 0.6) {
          const a = Math.random() * Math.PI * 2;
          this.game.particles.emit('swirl', e.pos.x + Math.cos(a) * R * 0.8, 0.4, e.pos.z + Math.sin(a) * R * 0.8, -Math.sin(a) * 8, 0.5, Math.cos(a) * 8);
        }
        for (const bt of this.game.boats) {
          if (bt.finished || (bt === e.owner && e.age < 1.5) || bt.airborne || bt.immune > 0) continue;
          const dx = e.pos.x - bt.pos.x, dz = e.pos.z - bt.pos.z;
          const d = Math.hypot(dx, dz);
          if (d < R) {
            const k = (1 - d / R) / bt.mass;
            bt.vel.x += (dx / d) * 30 * k * dt + (-dz / d) * 18 * k * dt;
            bt.vel.z += (dz / d) * 30 * k * dt + (dx / d) * 18 * k * dt;
            bt.vel.multiplyScalar(Math.exp(-1.6 * k * dt));
            if (d < 2.5 && bt.spin <= 0) { bt.hit(); }
          }
        }
        return e.age < e.life;
      },
    });
  }

  spawnInkCloud(b) {
    const { pos, idx, lat } = this._placeBehind(b, 6);
    const mesh = new THREE.Group();
    for (let k = 0; k < 7; k++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(2 + Math.random() * 1.5, 10, 8), this.m.inkCloud);
      s.position.set((Math.random() - 0.5) * 7, 1 + Math.random() * 2, (Math.random() - 0.5) * 7);
      mesh.add(s);
    }
    const hitSet = new Set();
    this._add({
      type: 'inkcloud', mesh, pos, owner: b, idx, lat, life: 5, hazard: true, radius: 7,
      update: (e, dt, t) => {
        e.mesh.position.set(e.pos.x, 0, e.pos.z);
        const s = Math.min(1, e.age * 3) * Math.min(1, (e.life - e.age) * 2);
        e.mesh.scale.setScalar(Math.max(0.01, s));
        e.mesh.rotation.y += dt * 0.5;
        if (Math.random() < 0.5) this.game.particles.emit('inkCloud', e.pos.x + (Math.random() - 0.5) * 10, 1 + Math.random() * 3, e.pos.z + (Math.random() - 0.5) * 10, 0, 0.5, 0);
        for (const bt of this.game.boats) {
          if (bt === e.owner || hitSet.has(bt)) continue;
          if (Math.hypot(bt.pos.x - e.pos.x, bt.pos.z - e.pos.z) < 7.5 && bt.y < 5) { hitSet.add(bt); bt.applyInk(3); }
        }
        return e.age < e.life;
      },
    });
  }

  tidalWave(b) {
    const targets = this.ahead(b);
    if (b.isPlayer) { sfx.whoosh(); this.game.hud.toast(targets.length ? '🌊 Tidal Wave unleashed!' : '🌊 Nobody ahead to hit!'); }
    targets.forEach((tg, k) => {
      const leader = k === 0;
      this.events.push({ delay: 0.3 + k * 0.25, fn: () => this._spawnWave(tg, leader) });
    });
  }

  _spawnWave(tg, leader) {
    if (tg.isPlayer) this.game.hud.toast('🌊 Tidal Wave!');
    const geo = new THREE.CylinderGeometry(7, 7, 16, 18, 1, true, -Math.PI / 2, Math.PI);
    geo.rotateZ(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, this.m.wave.clone());
    let struck = false;
    this._add({
      type: 'wave', mesh, pos: tg.pos.clone(), owner: null, life: 1.2, hazard: false,
      update: (e, dt, t) => {
        const f = tg.forward;
        const k = Math.min(1, e.age / 0.5);
        const dist = 22 * (1 - k);
        e.mesh.position.set(tg.pos.x + f.x * dist, tg.y - 6 + 6 * Math.min(1, e.age * 3), tg.pos.z + f.z * dist);
        e.mesh.rotation.y = tg.heading;
        e.mesh.scale.set(1, 1, 0.5 + k * 0.5);
        if (!struck && k >= 1) {
          struck = true;
          if (tg.hit() && leader) tg.slow = Math.max(tg.slow, 2);
          this.game.particles.burst('deluge', tg.pos.x, tg.y + 2, tg.pos.z);
          if (tg.isPlayer || this.game.player.pos.distanceTo(tg.pos) < 60) sfx.splash();
        }
        if (e.age > 0.8) e.mesh.material.opacity = 0.75 * (1 - (e.age - 0.8) / 0.4);
        return e.age < e.life;
      },
      onRemove: () => { mesh.material.dispose(); },
    });
  }

  anchorDrop(b) {
    const o = this.game.race.order.filter((r) => !r.finished);
    const tg = o[0] === b ? o[1] : o[0];
    if (!tg) return;
    if (b.isPlayer) this.game.hud.toast(`⚓ Anchor dropped on ${tg.name}!`);
    if (tg.isPlayer) this.game.hud.toast('⚓ Incoming anchor!');
    const mesh = new THREE.Group();
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 3, 8), this.m.anchor);
    shank.position.y = 1.5;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.12, 6, 12), this.m.anchor);
    ring.position.y = 3.3;
    const arms = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.22, 6, 14, Math.PI), this.m.anchor);
    arms.rotation.z = Math.PI; arms.position.y = 1.0;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2, 0.25, 0.25), this.m.anchor);
    bar.position.y = 2.6;
    mesh.add(shank, ring, arms, bar);
    let landed = false, dragT = 0;
    this._add({
      type: 'anchor', mesh, pos: tg.pos.clone(), owner: b, life: 6, hazard: false,
      update: (e, dt, t) => {
        if (!landed) {
          const k = Math.min(1, e.age / 0.7);
          e.mesh.position.set(tg.pos.x, tg.y + 30 * (1 - k * k), tg.pos.z);
          if (k >= 1) {
            landed = true;
            if (tg.applySlow(3.5)) { tg.hit(); dragT = 3.5; } else dragT = 0;
            this.explode(tg.pos);
            if (dragT === 0) return false;
          }
        } else {
          dragT -= dt;
          const f = tg.forward;
          e.mesh.position.set(tg.pos.x - f.x * 3.5, tg.y - 0.5, tg.pos.z - f.z * 3.5);
          e.mesh.rotation.y = tg.heading;
          e.mesh.rotation.x = -0.6;
          if (dragT <= 0) return false;
        }
        return e.age < e.life;
      },
    });
  }

  update(dt, t) {
    for (let i = this.events.length - 1; i >= 0; i--) {
      const ev = this.events[i];
      ev.delay -= dt;
      if (ev.delay <= 0) { this.events.splice(i, 1); ev.fn(); }
    }
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const e = this.entities[i];
      e.age += dt;
      if (!e.update(e, dt, t)) {
        this.scene.remove(e.mesh);
        if (e.onRemove) e.onRemove();
        this.entities.splice(i, 1);
      }
    }
  }
}
