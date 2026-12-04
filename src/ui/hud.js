import { CONFIG } from '../config.js';
import { ITEMS, ITEM_ORDER } from '../items/items.js';
import { sfx } from '../audio/sfx.js';
import { ROLE, alpha } from '../palette.js';
import { cssSprite } from '../gfx/atlas.js';
import { itemSprite } from './icons.js';

const $ = (id) => document.getElementById(id);
export const ordinal = (n) => (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');
export function fmtTime(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}

export class HUD {
  constructor(game) {
    this.game = game;
    this.el = {
      hud: $('hud'), pos: $('hud-pos'), posNum: $('pos-num'), posSuf: $('pos-suf'), lap: $('hud-lap'), time: $('hud-time'),
      itemSlot: $('item-slot'), itemIcon: $('item-icon'), itemName: $('item-name'), itemCount: $('item-count'),
      abSlot: $('ability-slot'), abRing: $('ability-ring'), abIcon: $('ability-icon'), abName: $('ability-name'),
      speed: $('speed-num'), driftFill: $('drift-fill'), status: $('hud-status'), standings: $('hud-standings'),
      ink: $('ink-overlay'), center: $('center-msg'), toast: $('toast'), wrong: $('wrong-way'),
    };
    this.map = $('minimap');
    this.ctx = this.map.getContext('2d');
    this.rollFlip = 0; this.rollIdx = 0;
    this.iconId = null;
    this.wrongT = 0;
    this.slowT = 0;
    this.lastStatus = '';
    this.lastStand = '';
  }

  buildMap() {
    const tr = this.game.track, W = this.map.width, pad = 16;
    const b = tr.bounds;
    const sx = (W - pad * 2) / (b.max.x - b.min.x), sz = (W - pad * 2) / (b.max.z - b.min.z);
    const s = Math.min(sx, sz);
    const ox = (W - (b.max.x - b.min.x) * s) / 2, oz = (W - (b.max.z - b.min.z) * s) / 2;
    this.proj = (x, z) => [ox + (x - b.min.x) * s, W - (oz + (z - b.min.z) * s)];
    const path = new Path2D();
    tr.pos.forEach((p, i) => { const [x, y] = this.proj(p.x, p.z); if (i === 0) path.moveTo(x, y); else path.lineTo(x, y); });
    path.closePath();
    this.path = path;
  }

  // The item slot shows the item's atlas sprite; the style only changes when the item does.
  setItemIcon(id) {
    if (id === this.iconId) return;
    this.iconId = id;
    Object.assign(this.el.itemIcon.style, id ? cssSprite(itemSprite(id)) : { backgroundImage: 'none' });
  }

  show() { this.el.hud.classList.remove('hidden'); }
  hide() { this.el.hud.classList.add('hidden'); this.el.ink.style.opacity = 0; this.el.wrong.classList.add('hidden'); }

  setupAbility(ch) {
    this.el.abIcon.textContent = ch.ability.icon;
    this.el.abName.textContent = ch.ability.name;
  }

  flash(text, cls = '') {
    const c = this.el.center;
    c.textContent = text;
    c.className = '';
    void c.offsetWidth;
    c.className = 'show ' + cls;
  }
  toast(text) {
    const t = this.el.toast;
    t.textContent = text;
    t.className = '';
    void t.offsetWidth;
    t.className = 'show';
  }

  update(dt) {
    const g = this.game, p = g.player, el = this.el;
    if (!p) return;
    el.posNum.textContent = p.place;
    el.posSuf.textContent = ordinal(p.place);
    el.pos.classList.toggle('p1', p.place === 1);
    el.lap.textContent = `LAP ${Math.min(p.lap, CONFIG.laps)}/${CONFIG.laps}`;
    el.time.textContent = fmtTime(p.finished ? p.finishTime : g.race.time);
    el.speed.textContent = Math.round(Math.max(0, p.speed) * 0.9);

    // item slot
    if (p.rollTimer > 0) {
      this.rollFlip -= dt;
      if (this.rollFlip <= 0) {
        this.rollFlip = 0.07 + (1.5 - p.rollTimer) * 0.04;
        this.rollIdx = (this.rollIdx + 1 + Math.floor(Math.random() * 3)) % ITEM_ORDER.length;
        this.setItemIcon(ITEM_ORDER[this.rollIdx]);
        sfx.tick();
      }
      el.itemIcon.classList.add('rolling');
      el.itemName.textContent = '...';
      el.itemCount.textContent = '';
    } else {
      el.itemIcon.classList.remove('rolling');
      if (p.gold > 0) {
        this.setItemIcon('gold');
        el.itemName.textContent = `Golden Propeller ${p.gold.toFixed(1)}s - spam E!`;
        el.itemCount.textContent = '';
      } else if (p.item) {
        const it = ITEMS[p.item];
        this.setItemIcon(p.item);
        el.itemName.textContent = it.name;
        el.itemCount.textContent = p.item === 'kelp3' ? `x${p.itemCharges}` : '';
      } else {
        this.setItemIcon(null);
        el.itemName.textContent = '';
        el.itemCount.textContent = '';
      }
    }
    el.itemSlot.classList.toggle('gold', p.gold > 0);

    // ability ring
    const cd = p.ch.ability.cooldown;
    const frac = 1 - p.abilityCd / cd;
    const ready = p.abilityCd <= 0;
    el.abRing.style.background = ready
      ? 'conic-gradient(var(--ui-accent) 0deg 360deg)'
      : `conic-gradient(var(--sky-300) 0deg ${frac * 360}deg, color-mix(in srgb, var(--ui-text) 15%, transparent) ${frac * 360}deg 360deg)`;
    el.abSlot.classList.toggle('ready', ready);
    el.abName.textContent = ready ? `${p.ch.ability.name} READY` : `${p.ch.ability.name} ${p.abilityCd.toFixed(0)}s`;

    // drift charge
    if (p.drifting) {
      const c = p.driftCharge;
      el.driftFill.style.width = `${Math.min(100, (c / 2.2) * 100)}%`;
      el.driftFill.style.background = c > 2.2 ? 'var(--ui-accent)' : c > 1.0 ? 'var(--sky-300)' : 'var(--ui-muted)';
    } else el.driftFill.style.width = '0';

    // status effects
    const st = [];
    if (p.shield > 0) st.push(`🛡️ ${p.shield.toFixed(1)}`);
    if (p.boost > 0) st.push('🔥 BOOST');
    if (p.slow > 0) st.push(`⚓ ${p.slow.toFixed(1)}`);
    if (p.ink > 0) st.push(`🦑 ${p.ink.toFixed(1)}`);
    if (p.immune > 0) st.push(`💖 ${p.immune.toFixed(1)}`);
    if (p.ram > 0) st.push(`💥 ${p.ram.toFixed(1)}`);
    if (p.overdrive > 0) st.push(`🔥 OVERDRIVE ${p.overdrive.toFixed(1)}`);
    if (p.overPenalty > 0) st.push('♨️ cooling');
    if (p.ice > 0) st.push(`❄️ ${p.ice.toFixed(1)}`);
    if (p.tailwind > 0) st.push(`🌬️ ${p.tailwind.toFixed(1)}`);
    if (p.luckyRoll) st.push('💎 lucky roll');
    const html = st.map((s) => `<div class="status">${s}</div>`).join('');
    if (html !== this.lastStatus) { el.status.innerHTML = html; this.lastStatus = html; }

    el.ink.style.opacity = p.ink > 0 ? Math.min(1, p.ink / 0.8) * 0.92 : 0;

    // standings
    const stand = g.race.order.map((b) =>
      `<div class="st-row${b.isPlayer ? ' me' : ''}"><span class="pl">${b.place}</span><span class="dot" style="background:${b.ch.colors.ui}"></span>${b.ch.name}${b.finished ? ' 🏁' : ''}</div>`).join('');
    if (stand !== this.lastStand) { el.standings.innerHTML = stand; this.lastStand = stand; }

    // wrong way
    const tr = g.track;
    const tn = tr.tan[p.trackIdx];
    const wrong = !p.finished && g.raceStarted && (Math.sin(p.heading) * tn.x + Math.cos(p.heading) * tn.z) < -0.4;
    this.wrongT = wrong ? this.wrongT + dt : 0;
    el.wrong.classList.toggle('hidden', this.wrongT < 1);

    this.drawMap();
  }

  drawMap() {
    const c = this.ctx, W = this.map.width;
    c.clearRect(0, 0, W, W);
    c.lineJoin = 'round';
    c.strokeStyle = alpha(ROLE.uiShade, 0.6); c.lineWidth = 11; c.stroke(this.path);
    c.strokeStyle = ROLE.uiInfo; c.lineWidth = 6; c.stroke(this.path);
    const tr = this.game.track;
    const [sx, sy] = this.proj(tr.pos[0].x, tr.pos[0].z);
    c.fillStyle = ROLE.uiText; c.fillRect(sx - 4, sy - 4, 8, 8);
    for (const e of this.game.items.entities) {
      if (!e.hazard) continue;
      const [x, y] = this.proj(e.pos.x, e.pos.z);
      c.fillStyle = ROLE.uiAccent; c.fillRect(x - 2, y - 2, 4, 4);
    }
    const boats = [...this.game.boats].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
    for (const b of boats) {
      const [x, y] = this.proj(b.pos.x, b.pos.z);
      c.beginPath();
      c.arc(x, y, b.isPlayer ? 6.5 : 4.5, 0, Math.PI * 2);
      c.fillStyle = b.ch.colors.ui; c.fill();
      c.lineWidth = b.isPlayer ? 3 : 1.5; c.strokeStyle = b.isPlayer ? ROLE.uiText : ROLE.uiShade; c.stroke();
    }
  }
}
