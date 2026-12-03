// In-page driver for Tide Rush verification. Served by ctl.mjs at /__verify/driver.js.
// Load it in the page with:  await import('/__verify/driver.js')
// Then use window.tide.* from the javascript tool. Input goes through real window keydown/keyup
// events, the same listeners the keyboard feeds (src/boat/controls.js, Game.onKey).
// Reads are observation only. Nothing here sets game state.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
const visible = (id) => { const e = $(id); return !!e && !e.classList.contains('hidden'); };

const KEY = {
  KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', KeyE: 'e', KeyQ: 'q', KeyC: 'c', KeyP: 'p',
  ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight',
  Space: ' ', Enter: 'Enter', Escape: 'Escape', Backquote: '`', Minus: '-',
  ShiftLeft: 'Shift',
};
const keyOf = (code) => KEY[code] ?? (code.startsWith('Digit') ? code.slice(5) : code);

function send(type, code) {
  window.dispatchEvent(new KeyboardEvent(type, { code, key: keyOf(code), bubbles: true, cancelable: true }));
}

const tide = {
  down: (code) => send('keydown', code),
  up: (code) => send('keyup', code),
  // A tap must live across at least one animation frame or Controls.hit() never sees it.
  async tap(code, ms = 80) { send('keydown', code); await sleep(ms); send('keyup', code); },
  // Hold one or more keys together for ms, then release them all.
  async hold(codes, ms) {
    const list = [].concat(codes);
    list.forEach((c) => send('keydown', c));
    await sleep(ms);
    list.forEach((c) => send('keyup', c));
  },
  releaseAll() { ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyC', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].forEach((c) => send('keyup', c)); },
  async waitFor(pred, ms = 15000, step = 100) {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (pred(tide.state())) return tide.state(); await sleep(step); }
    throw new Error(`waitFor timed out after ${ms}ms; state=${JSON.stringify(tide.state())}`);
  },
  state() {
    const g = window.game, p = g?.player;
    return {
      gameState: g?.state, paused: !!g?.paused, t: g ? +g.t.toFixed(2) : null,
      screens: ['title-screen', 'select-screen', 'pause-screen', 'results-screen', 'hud'].filter(visible),
      selectedCaptain: $('cd-name')?.textContent || null,
      raceTime: g ? +g.race.time.toFixed(2) : null,
      player: p ? {
        name: p.ch.name, place: p.place, lap: p.lap, progress: Math.round(p.progress),
        speed: +p.speed.toFixed(1), boost: +p.boost.toFixed(2), item: p.item, itemCharges: p.itemCharges,
        rolling: p.rollTimer > 0, abilityCd: +(p.abilityCd || 0).toFixed(2), finished: p.finished,
        pos: [+p.pos.x.toFixed(1), +p.pos.z.toFixed(1)],
      } : null,
      hud: visible('hud') ? {
        pos: $('hud-pos').textContent, lap: $('hud-lap').textContent, time: $('hud-time').textContent,
        speed: $('speed-num').textContent, item: $('item-name').textContent, ability: $('ability-name').textContent,
        toast: $('toast').textContent, center: $('center-msg').textContent, status: $('hud-status').textContent,
      } : null,
      results: visible('results-screen') ? {
        title: $('results-title').textContent,
        rows: [...$('results-table').rows].map((r) => [...r.cells].map((c) => c.textContent.trim())),
      } : null,
    };
  },
  async post(name, body) {
    const r = await fetch(`/__verify/evidence?name=${encodeURIComponent(name)}`, { method: 'POST', body });
    return r.json();
  },
  // Save the current state as JSON and the 3D canvas as PNG under verify-artifacts/<feature>/.
  // The PNG is the WebGL canvas only; the DOM HUD is in the JSON. Take a browser screenshot too for the composite view.
  async snap(feature, label) {
    const g = window.game;
    g.world.render();
    const png = g.world.renderer.domElement.toDataURL('image/png');
    const s = await tide.post(`${feature}/${label}.json`, JSON.stringify({ at: new Date().toISOString(), ...tide.state() }, null, 2));
    const i = await tide.post(`${feature}/${label}.png`, png);
    return { json: s.path, png: i.path, pngBytes: i.bytes };
  },
};

window.tide = tide;
export default tide;
