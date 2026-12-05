// All sounds are synthesised with WebAudio - no audio files.
class Sfx {
  constructor() { this.ctx = null; this.muted = false; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.45;
    this.master.connect(ctx.destination);

    const len = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.engOsc = ctx.createOscillator(); this.engOsc.type = 'sawtooth'; this.engOsc.frequency.value = 50;
    this.engOsc2 = ctx.createOscillator(); this.engOsc2.type = 'square'; this.engOsc2.frequency.value = 25;
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 400;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    const g2 = ctx.createGain(); g2.gain.value = 0.4;
    this.engOsc.connect(this.engFilter); this.engOsc2.connect(g2).connect(this.engFilter);
    this.engFilter.connect(this.engGain).connect(this.master);
    this.engOsc.start(); this.engOsc2.start();
  }

  tone(f, d, type = 'square', vol = 0.2, f2 = null, delay = 0) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + d + 0.05);
  }

  noise(d, vol = 0.3, freq = 1000, delay = 0, type = 'lowpass') {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + d);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 0.5); s.stop(t + d + 0.05);
  }

  engine(speed, boosting, on) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 45 + Math.max(0, speed) * 1.9 + (boosting ? 30 : 0);
    this.engOsc.frequency.setTargetAtTime(f, t, 0.06);
    this.engOsc2.frequency.setTargetAtTime(f * 0.5, t, 0.06);
    this.engFilter.frequency.setTargetAtTime(300 + Math.max(0, speed) * 12, t, 0.1);
    this.engGain.gain.setTargetAtTime(on ? 0.07 : 0, t, 0.15);
  }

  pickup() { this.tone(600, 0.1, 'square', 0.1, 1200); this.tone(900, 0.15, 'square', 0.08, 1800, 0.07); }
  tick() { this.tone(1300, 0.03, 'square', 0.035); }
  got() { this.tone(520, 0.08, 'triangle', 0.18, 1040); this.tone(1040, 0.18, 'triangle', 0.16, null, 0.08); }
  fire() { this.noise(0.3, 0.25, 900); this.tone(320, 0.25, 'sawtooth', 0.1, 90); }
  hit() { this.noise(0.5, 0.45, 500); this.tone(220, 0.45, 'square', 0.14, 50); }
  boom() { this.noise(0.6, 0.35, 350); this.tone(120, 0.4, 'sine', 0.25, 40); }
  boost() { this.tone(200, 0.4, 'sawtooth', 0.1, 700); this.noise(0.35, 0.12, 2500, 0, 'highpass'); }
  beep(hi) { this.tone(hi ? 880 : 440, hi ? 0.6 : 0.25, 'square', 0.14); }
  splash() { this.noise(0.45, 0.25, 1600); }
  bump() { this.noise(0.15, 0.3, 300); this.tone(90, 0.12, 'sine', 0.2); }
  shield() { this.tone(400, 0.35, 'sine', 0.2, 900); }
  pop() { this.tone(900, 0.15, 'sine', 0.22, 250); this.noise(0.1, 0.15, 3000, 0, 'highpass'); }
  boing() { this.tone(160, 0.35, 'sine', 0.25, 620); this.tone(620, 0.3, 'triangle', 0.12, 240, 0.18); }
  whoosh() { this.noise(0.7, 0.25, 600, 0, 'bandpass'); }
  ability() { this.tone(300, 0.15, 'triangle', 0.2, 600); this.tone(600, 0.25, 'triangle', 0.2, 1200, 0.1); }
  finalLap() { [660, 880, 990].forEach((f, i) => this.tone(f, 0.18, 'square', 0.1, null, i * 0.12)); }
  finish() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.35, 'square', 0.12, null, i * 0.15)); }
  select() { this.tone(700, 0.06, 'square', 0.08); }
}

export const sfx = new Sfx();
