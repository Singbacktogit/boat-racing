import { CONFIG } from '../config.js';
import { sfx } from '../audio/sfx.js';

export class RaceManager {
  constructor(game) {
    this.game = game;
    this.order = [];
    this.finishOrder = [];
    this.time = 0;
  }

  reset(boats) {
    this.order = boats.slice();
    this.finishOrder = [];
    this.time = 0;
    this.sort();
  }

  sort() {
    this.order.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    this.order.forEach((b, i) => { b.place = i + 1; });
  }

  update(dt) {
    const g = this.game;
    const N = g.track.N, laps = CONFIG.laps;
    if (g.raceStarted) this.time += dt;
    for (const b of g.boats) {
      if (b.finished) continue;
      const lap = Math.min(laps, Math.floor(Math.max(0, b.progress) / N) + 1);
      if (lap > b.lap) {
        b.lap = lap;
        if (b.isPlayer) {
          if (lap === laps) { g.hud.flash('FINAL LAP!', 'gold'); sfx.finalLap(); }
          else g.hud.flash(`LAP ${lap}`);
        }
      }
      if (b.progress >= laps * N) {
        b.finished = true;
        b.finishTime = this.time;
        this.finishOrder.push(b);
        if (b.isPlayer) g.onPlayerFinish();
      }
    }
    this.sort();
  }
}
