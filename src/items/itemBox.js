import * as THREE from 'three';
import { waveHeight } from '../scene/water.js';

function boxTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 128, 128);
  grd.addColorStop(0, '#ff5fa2'); grd.addColorStop(0.35, '#ffd23f'); grd.addColorStop(0.7, '#3fe0c8'); grd.addColorStop(1, '#6a7bff');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(10,40,80,0.55)'; g.fillRect(12, 12, 104, 104);
  g.fillStyle = '#fff'; g.font = 'bold 88px Impact, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.strokeStyle = '#0b3a6b'; g.lineWidth = 6;
  g.strokeText('?', 64, 70); g.fillText('?', 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class ItemBoxes {
  constructor(game) {
    this.game = game;
    this.boxes = [];
    this.geo = new THREE.BoxGeometry(2.3, 2.3, 2.3);
    this.mat = new THREE.MeshStandardMaterial({ map: boxTexture(), transparent: true, opacity: 0.92, emissive: 0x4466ff, emissiveIntensity: 0.35, roughness: 0.25 });
    this.coreGeo = new THREE.IcosahedronGeometry(0.55, 0);
    this.coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  }

  // Place one box per item spot of the current track, replacing any previous set.
  build() {
    const scene = this.game.scene;
    for (const b of this.boxes) scene.remove(b.grp);
    this.boxes = this.game.track.itemSpots.map((s) => {
      const grp = new THREE.Group();
      const m = new THREE.Mesh(this.geo, this.mat);
      m.castShadow = true;
      grp.add(m, new THREE.Mesh(this.coreGeo, this.coreMat));
      grp.position.set(s.pos.x, 2, s.pos.z);
      scene.add(grp);
      return { grp, cube: m, pos: s.pos, idx: s.idx, lat: s.lat, active: true, timer: 0, phase: Math.random() * 6 };
    });
  }

  reset() {
    for (const b of this.boxes) { b.active = true; b.timer = 0; b.grp.visible = true; b.grp.scale.setScalar(1); }
  }

  nearestAhead(boat, range) {
    const tr = this.game.track;
    let best = null, bestScore = Infinity;
    for (const b of this.boxes) {
      if (!b.active) continue;
      const k = tr.wrapDiff(b.idx, boat.trackIdx);
      if (k <= 0 || k * tr.spacing > range) continue;
      const score = Math.abs(b.lat - boat.lat);
      if (score < bestScore) { bestScore = score; best = b; }
    }
    return best;
  }

  update(dt, t) {
    this.mat.emissive.setHSL((t * 0.15) % 1, 0.8, 0.45);
    const P = this.game.particles;
    for (const b of this.boxes) {
      if (!b.active) {
        b.timer -= dt;
        if (b.timer <= 0) { b.active = true; b.grp.visible = true; b.grp.scale.setScalar(0.05); }
        continue;
      }
      if (b.grp.scale.x < 1) b.grp.scale.setScalar(Math.min(1, b.grp.scale.x + dt * 2.5));
      b.cube.rotation.y += dt * 1.4;
      b.cube.rotation.x = Math.sin(t + b.phase) * 0.4;
      b.grp.position.y = waveHeight(b.pos.x, b.pos.z, t) + 2 + Math.sin(t * 2 + b.phase) * 0.25;
      for (const boat of this.game.boats) {
        const dx = boat.pos.x - b.pos.x, dz = boat.pos.z - b.pos.z;
        if (dx * dx + dz * dz < 3.3 * 3.3 && boat.y < 4.5) {
          b.active = false; b.timer = 3; b.grp.visible = false;
          for (let k = 0; k < 14; k++) {
            const c = new THREE.Color().setHSL(Math.random(), 0.9, 0.6);
            P.emit(b.pos.x, b.grp.position.y, b.pos.z, (Math.random() - 0.5) * 12, Math.random() * 8, (Math.random() - 0.5) * 12, c, 1.0, 0.6, 10);
          }
          boat.onItemBox();
          break;
        }
      }
    }
  }
}
