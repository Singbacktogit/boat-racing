import { CHARACTERS } from '../characters.js';
import { COURSES } from '../scene/courses.js';
import { fmtTime, ordinal } from './hud.js';
import { sfx } from '../audio/sfx.js';
import { ROLE, alpha } from '../palette.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['title-screen', 'select-screen', 'pause-screen', 'results-screen'];
const STAT_LABELS = [['speed', 'Speed'], ['accel', 'Accel'], ['handling', 'Handling'], ['weight', 'Weight']];

export class Menus {
  constructor(game) {
    this.game = game;
    this._buildGrid();
    $('btn-start').onclick = () => { sfx.init(); game.showSelect(); };
    $('btn-back').onclick = () => game.showTitle();
    $('btn-race').onclick = () => game.startRace(game.selected);
    $('btn-resume').onclick = () => game.setPaused(false);
    $('btn-restart').onclick = () => { game.setPaused(false); game.startRace(game.selected); };
    $('btn-quit').onclick = () => { game.setPaused(false); game.showSelect(); };
    $('btn-again').onclick = () => game.startRace(game.selected);
    $('btn-change').onclick = () => game.showSelect();
    $('course-prev').onclick = (e) => { e.currentTarget.blur(); game.cycleCourse(-1); };
    $('course-next').onclick = (e) => { e.currentTarget.blur(); game.cycleCourse(1); };
  }

  show(id) {
    for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id);
  }
  hideAll() { this.show(null); }
  setPauseVisible(v) { $('pause-screen').classList.toggle('hidden', !v); }

  _buildGrid() {
    const grid = $('char-grid');
    grid.innerHTML = '';
    this.cards = CHARACTERS.map((ch, i) => {
      const d = document.createElement('div');
      d.className = 'char-card';
      d.innerHTML = `<div class="emoji" style="background:${ch.colors.ui}55">${ch.emoji}</div><div class="nm">${ch.name}</div>`;
      d.onclick = () => this.game.selectChar(i);
      d.ondblclick = () => this.game.startRace(i);
      grid.appendChild(d);
      return d;
    });
  }

  updateSelect(i) {
    const ch = CHARACTERS[i];
    this.cards.forEach((c, k) => c.classList.toggle('sel', k === i));
    $('cd-name').textContent = ch.name;
    $('cd-name').style.color = ch.colors.ui;
    $('cd-species').textContent = ch.species;
    $('cd-stats').innerHTML = STAT_LABELS.map(([k, label]) =>
      `<div class="stat"><label>${label}</label><div class="bar">${[1, 2, 3, 4, 5].map((n) => `<div class="pip${n <= ch.stats[k] ? ' on' : ''}"></div>`).join('')}</div></div>`).join('');
    $('cd-ability').innerHTML = `<div class="ab-title">${ch.ability.icon} ${ch.ability.name} <small>(Q)</small></div>
      <div class="ab-desc">${ch.ability.desc}</div><div class="ab-cd">Cooldown: ${ch.ability.cooldown}s</div>`;
  }

  updateCourse(course) {
    $('course-name').textContent = course.name;
    $('course-blurb').textContent = course.blurb;
    $('course-count').textContent = `${COURSES.indexOf(course) + 1} / ${COURSES.length}`;
    $('course-picker').setAttribute('aria-label', `Course: ${course.name}`);
    const cv = $('course-map'), g = cv.getContext('2d'), W = cv.width, H = cv.height, pad = 12;
    const tr = this.game.track, b = tr.bounds;
    const s = Math.min((W - pad * 2) / (b.max.x - b.min.x), (H - pad * 2) / (b.max.z - b.min.z));
    const ox = (W - (b.max.x - b.min.x) * s) / 2, oz = (H - (b.max.z - b.min.z) * s) / 2;
    const proj = (p) => [ox + (p.x - b.min.x) * s, H - (oz + (p.z - b.min.z) * s)];
    const path = new Path2D();
    for (let i = 0; i < tr.N; i += 8) path[i ? 'lineTo' : 'moveTo'](...proj(tr.pos[i]));
    path.closePath();
    g.clearRect(0, 0, W, H);
    g.lineJoin = 'round';
    g.strokeStyle = alpha(ROLE.uiShade, 0.7); g.lineWidth = 9; g.stroke(path);
    g.strokeStyle = course.theme.waterLane; g.lineWidth = 5; g.stroke(path);
    const [sx, sy] = proj(tr.pos[0]);
    g.fillStyle = ROLE.uiText; g.fillRect(sx - 4, sy - 4, 8, 8);
  }

  showResults(order, final) {
    this.show('results-screen');
    this.updateResults(order, final);
  }
  updateResults(order, final) {
    const pl = order.find((b) => b.isPlayer);
    $('results-title').textContent = pl ? `You finished ${pl.place}${ordinal(pl.place)}!` : 'Results';
    $('results-table').innerHTML = order.map((b) => `<tr class="${b.isPlayer ? 'me' : ''}">
      <td>${b.place}${ordinal(b.place)}</td>
      <td>${b.ch.emoji} ${b.ch.name}${b.isPlayer ? ' (You)' : ''}</td>
      <td class="r">${b.finished ? fmtTime(b.finishTime) : final ? 'DNF' : 'racing...'}</td></tr>`).join('');
  }
}
