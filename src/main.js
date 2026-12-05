import './style.css';
import * as THREE from 'three';
import { CONFIG, lerpAngle } from './config.js';
import { applyCssTokens } from './palette.js';
import { CHARACTERS } from './characters.js';
import { World, SHOWCASE } from './scene/world.js';
import { Water, waveHeight } from './scene/water.js';
import { Track } from './scene/track.js';
import { bakeImpostors } from './scene/foliage.js';
import { COURSES } from './scene/courses.js';
import { Boat } from './boat/boat.js';
import { buildBoat } from './boat/boatModel.js';
import { CaptainAnimator, IDLE_SIGNALS } from './boat/captainAnimator.js';
import { Controls } from './boat/controls.js';
import { AIDriver } from './ai/aiDriver.js';
import { ItemBoxes } from './items/itemBox.js';
import { ItemSystem, ITEM_ORDER } from './items/items.js';
import { RaceManager } from './race/raceManager.js';
import { HUD } from './ui/hud.js';
import { Menus } from './ui/menus.js';
import { Particles } from './fx/particles.js';
import './fx/flipbooks.js';
import { buildAtlas, showAtlasOverlay } from './gfx/atlas.js';
import { sfx } from './audio/sfx.js';

class Game {
  constructor() {
    // Every module registered its sprites at import; pack them before anything takes a frame.
    this.atlas = buildAtlas({ padding: 8, maxSize: 2048 });
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('atlas')) showAtlasOverlay();
    this.world = new World(document.getElementById('app'));
    bakeImpostors(this.world.renderer);
    this.scene = this.world.scene;
    this.camera = this.world.camera;
    // Near trees are re-picked around whatever the game camera sees, before each render of the scene.
    this.scene.onBeforeRender = (r, s, cam) => { if (cam === this.camera) this.track.foliage.cull(cam); };
    this.water = new Water(this.scene, this.world.sunDir);
    this.particles = new Particles(this.scene);
    this.controls = new Controls();
    this.items = new ItemSystem(this);
    this.boxes = new ItemBoxes(this);
    this.race = new RaceManager(this);
    this.hud = new HUD(this);
    this.menus = new Menus(this);

    this.boats = []; this.drivers = []; this.player = null; this.autopilot = null;
    this.state = 'title'; this.t = 0; this.paused = false;
    this.raceStarted = false; this.countdown = 0;
    this.selected = 0; this.shake = 0; this.camHeading = 0;
    this.finishTimer = 0;

    this.setCourse(COURSES[0].id);
    this._buildShowcase();
    this.showTitle();

    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('pointerdown', () => sfx.init());
    this.clock = new THREE.Clock();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // ---------- menus ----------
  _buildShowcase() {
    this.showcase = CHARACTERS.map((ch) => {
      const m = buildBoat(ch);
      m.position.copy(SHOWCASE);
      m.visible = false;
      m.userData.animator = new CaptainAnimator(m.userData.rig, ch);
      this.scene.add(m);
      return m;
    });
  }

  showTitle() {
    this.clearRace();
    this.state = 'title';
    this.menus.show('title-screen');
    this.hud.hide();
  }

  showSelect() {
    this.clearRace();
    this.state = 'select';
    this.menus.show('select-screen');
    this.hud.hide();
    this.selectChar(this.selected);
  }

  // Swap the course (track, item boxes, minimap, water and sky). Only between races.
  setCourse(id) {
    if (this.course?.id === id || !['title', 'select'].includes(this.state)) return;
    this.track?.dispose();
    this.course = COURSES.find((c) => c.id === id);
    this.track = new Track(this.scene, this.course);
    this.world.setTheme(this.course.theme);
    this.water.setTrack(this.track, this.scene.environment);
    this.boxes.build();
    this.hud.buildMap();
    this.menus.updateCourse(this.course);
  }

  cycleCourse(d) {
    const n = COURSES.length, i = COURSES.indexOf(this.course);
    this.setCourse(COURSES[(i + d + n) % n].id);
    sfx.select();
  }

  selectChar(i) {
    this.selected = (i + CHARACTERS.length) % CHARACTERS.length;
    this.showcase.forEach((m, k) => { m.visible = k === this.selected; });
    this.menus.updateSelect(this.selected);
    sfx.select();
  }

  setPaused(v) {
    if (!['countdown', 'race'].includes(this.state)) v = false;
    this.paused = v;
    this.menus.setPauseVisible(v);
    if (v) sfx.engine(0, false, false);
  }

  onKey(e) {
    sfx.init();
    const s = this.state;
    if (s === 'title' && (e.code === 'Enter' || e.code === 'Space')) this.showSelect();
    else if (s === 'select') {
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.selectChar(this.selected + 1);
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.selectChar(this.selected - 1);
      else if ((e.code === 'ArrowUp' || e.code === 'KeyW') && !e.repeat) this.cycleCourse(-1);
      else if ((e.code === 'ArrowDown' || e.code === 'KeyS') && !e.repeat) this.cycleCourse(1);
      else if (e.code === 'Enter') this.startRace(this.selected);
      else if (e.code === 'Escape') this.showTitle();
    } else if (s === 'countdown' || s === 'race') {
      if (e.code === 'Escape' || e.code === 'KeyP') this.setPaused(!this.paused);
      if (import.meta.env.DEV && !this.paused && this.player) {
        const map = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5, Digit7: 6, Digit8: 7, Digit9: 8, Digit0: 9, Minus: 10, Equal: 11 };
        if (e.code in map) { this.player.item = ITEM_ORDER[map[e.code]]; this.player.itemCharges = this.player.item === 'kelp3' ? 3 : 1; this.player.rollTimer = 0; }
        if (e.code === 'Backquote') this.player.abilityCd = 0;
      }
    } else if (s === 'results' && e.code === 'Enter') this.startRace(this.selected);
  }

  // ---------- race lifecycle ----------
  clearRace() {
    for (const b of this.boats) b.dispose();
    this.boats = []; this.drivers = []; this.player = null; this.autopilot = null;
    this.items.reset();
    this.boxes.reset();
    this.particles.clear();
    this.raceStarted = false;
    this.paused = false;
    this.menus.setPauseVisible(false);
    sfx.engine(0, false, false);
  }

  startRace(charIndex) {
    sfx.init();
    this.clearRace();
    this.selected = charIndex;
    const tr = this.track;
    const others = CHARACTERS.map((_, i) => i).filter((i) => i !== charIndex).sort(() => Math.random() - 0.5);
    // grid: 4 rows of 2, player starts at the back
    const slots = [];
    for (let k = 0; k < CONFIG.racerCount; k++) {
      const row = Math.floor(k / 2), side = k % 2 ? 1 : -1;
      const back = 10 + row * 10;
      slots.push({ idx: tr.wrap(-Math.round(back / tr.spacing)), lat: side * 6 + (row % 2 ? 2 : -2) });
    }
    others.forEach((ci, k) => {
      const b = new Boat(this, CHARACTERS[ci], false);
      b.placeAt(slots[k].idx, slots[k].lat);
      this.boats.push(b);
      this.drivers.push(new AIDriver(this, b, 0.95 + Math.random() * 0.08));
    });
    const p = this.player = new Boat(this, CHARACTERS[charIndex], true);
    p.placeAt(slots[7].idx, slots[7].lat);
    this.boats.push(p);
    this.autopilot = new AIDriver(this, p, 1, true);

    this.race.reset(this.boats);
    this.hud.setupAbility(p.ch);
    this.hud.show();
    this.menus.hideAll();
    this.state = 'countdown';
    this.countdown = 3.999;
    this.lastCount = 4;
    this.throttleAt = null;
    this.finishTimer = 0;
    this.camHeading = p.heading;
    const f = p.forward;
    this.camera.position.set(p.pos.x - f.x * 11.5, 5, p.pos.z - f.z * 11.5);
    this.camera.fov = 68; this.camera.updateProjectionMatrix();
  }

  onPlayerFinish() {
    sfx.finish();
    this.hud.flash(`${this.player.place}${['st', 'nd', 'rd'][this.player.place - 1] || 'th'} PLACE!`, 'gold');
    this.finishTimer = 0;
  }

  showResults() {
    this.state = 'results';
    this.hud.hide();
    this.menus.showResults(this.race.order, false);
    this.resultsTick = 0;
  }

  // ---------- main loop ----------
  loop() {
    requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (!this.paused) {
      this.t += dt;
      this.update(dt);
    }
    this.controls.endFrame();
    this.world.render();
  }

  update(dt) {
    const t = this.t;
    this.water.update(t);
    this.track.update(t);
    if (this.state === 'title') this.updateTitle(t);
    else if (this.state === 'select') this.updateSelect(dt, t);
    else this.updateRace(dt, t);
    this.particles.update(dt);
  }

  updateTitle(t) {
    const c = this.track.center, a = t * 0.05;
    this.camera.position.set(c.x + Math.cos(a) * 420, 150, c.z + Math.sin(a) * 420);
    this.camera.lookAt(c.x, 0, c.z);
    this.boxes.update(0.016, t);
    this.world.setShadowTarget(c);
  }

  updateSelect(dt, t) {
    const m = this.showcase[this.selected];
    m.rotation.y += dt * 0.7;
    m.position.y = waveHeight(SHOWCASE.x, SHOWCASE.z, t);
    m.rotation.z = Math.sin(t * 1.3) * 0.04;
    m.userData.animator.update(dt, t, IDLE_SIGNALS);
    const cam = this.camera;
    cam.position.set(SHOWCASE.x + 0.5, 3.6, SHOWCASE.z + 11.5);
    cam.lookAt(SHOWCASE.x - 3.2, 1.0, SHOWCASE.z);
    if (cam.fov !== 55) { cam.fov = 55; cam.updateProjectionMatrix(); }
    this.world.setShadowTarget(SHOWCASE);
  }

  updateRace(dt, t) {
    const p = this.player;
    if (!p) return;
    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n !== this.lastCount && n > 0) { this.lastCount = n; this.hud.flash(String(n)); sfx.beep(false); }
      if (this.controls.down('KeyW', 'ArrowUp')) { if (this.throttleAt === null) this.throttleAt = this.countdown; }
      else this.throttleAt = null;
      if (this.countdown <= 0) {
        this.state = 'race';
        this.raceStarted = true;
        this.hud.flash('GO!', 'gold');
        sfx.beep(true);
        // rocket start: press throttle during the last second
        if (this.throttleAt !== null && this.throttleAt <= 1.0) { p.addBoost(1.3); this.hud.toast('🚀 Rocket start!'); }
        for (const d of this.drivers) if (Math.random() < 0.5) d.b.addBoost(0.8 + Math.random() * 0.5);
      }
    }

    if (!p.finished) this.controls.read(p.input, !!p.item && p.rollTimer <= 0);
    else this.autopilot.update(dt);
    for (const d of this.drivers) d.update(dt);
    for (const b of this.boats) b.update(dt, t);
    this.collideBoats();
    this.boxes.update(dt, t);
    this.items.update(dt, t);
    this.race.update(dt);
    if (this.state !== 'results') this.hud.update(dt);
    this.updateCamera(dt);
    sfx.engine(p.speed, p.boost > 0, this.state !== 'results');

    if (p.finished && this.state === 'race') {
      this.finishTimer += dt;
      const allDone = this.boats.every((b) => b.finished);
      if (this.finishTimer > 3.5 || allDone) this.showResults();
    }
    if (this.state === 'results') {
      this.resultsTick = (this.resultsTick || 0) + dt;
      if (this.resultsTick > 0.5) {
        this.resultsTick = 0;
        this.menus.updateResults(this.race.order, false);
      }
    }
  }

  collideBoats() {
    const B = this.boats, R = CONFIG.boatRadius * 2;
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
      const a = B[i], b = B[j];
      if (Math.abs(a.y - b.y) > 2.5) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= R * R || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, over = R - d;
      const ma = a.mass * (a.ram > 0 ? 3 : 1), mb = b.mass * (b.ram > 0 ? 3 : 1);
      const ta = mb / (ma + mb), tb = ma / (ma + mb);
      a.pos.x -= nx * over * ta; a.pos.z -= nz * over * ta;
      b.pos.x += nx * over * tb; b.pos.z += nz * over * tb;
      const rv = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz;
      if (rv < 0) {
        const jm = (-1.5 * rv) / (1 / ma + 1 / mb);
        a.vel.x -= (nx * jm) / ma; a.vel.z -= (nz * jm) / ma;
        b.vel.x += (nx * jm) / mb; b.vel.z += (nz * jm) / mb;
        if ((a.isPlayer || b.isPlayer) && rv < -4) sfx.bump();
      }
      if (a.ram > 0 && b.ram <= 0) b.hit();
      if (b.ram > 0 && a.ram <= 0) a.hit();
    }
  }

  updateCamera(dt) {
    const p = this.player, cam = this.camera;
    this.camHeading = lerpAngle(this.camHeading, p.heading, 1 - Math.exp(-6 * dt));
    const looking = p.input.lookBack;
    const fx = Math.sin(this.camHeading), fz = Math.cos(this.camHeading);
    const rx = -fz, rz = fx; // camera-frame right
    let tx, ty, tz, lx, ly, lz;
    if (looking) {
      // Bow quarter on the side the captain turns to: a three-quarter view of the face, looking back past it.
      const side = p.lookSide, a = 0.7; // ~40 deg off the bow
      const dx = fx * Math.cos(a) + rx * side * Math.sin(a), dz = fz * Math.cos(a) + rz * side * Math.sin(a);
      tx = p.pos.x + dx * 7.5; tz = p.pos.z + dz * 7.5; ty = p.y + 4.2;
      lx = p.pos.x - fx * 10 + rx * side * 1.5; lz = p.pos.z - fz * 10 + rz * side * 1.5; ly = p.y + 1.4;
    } else {
      const dist = 11.5 + (p.boost > 0 ? 1.5 : 0);
      tx = p.pos.x - fx * dist; tz = p.pos.z - fz * dist; ty = Math.max(3, p.y * 0.6 + 4.8);
      lx = p.pos.x + fx * 6; lz = p.pos.z + fz * 6; ly = p.y * 0.7 + 1.6;
    }
    // Cut, never sweep, between the chase and look-back shots.
    const k = looking || this.camLooking ? 1 : 1 - Math.exp(-10 * dt);
    this.camLooking = looking;
    cam.position.x += (tx - cam.position.x) * k;
    cam.position.y += (ty - cam.position.y) * k;
    cam.position.z += (tz - cam.position.z) * k;
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      cam.position.x += (Math.random() - 0.5) * this.shake * 1.5;
      cam.position.y += (Math.random() - 0.5) * this.shake * 1.5;
    }
    cam.lookAt(lx, ly, lz);
    const sp = Math.max(0, p.speed) / p.maxSpeed;
    const fovT = 66 + Math.min(1.5, sp) * 8 + (p.boost > 0 ? 7 : 0);
    cam.fov += (fovT - cam.fov) * (1 - Math.exp(-4 * dt));
    cam.updateProjectionMatrix();
    this.world.setShadowTarget(p.pos);
  }
}

applyCssTokens();
window.game = new Game();
