const BLOCK = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

export class Controls {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set();
    window.addEventListener('keydown', (e) => {
      if (BLOCK.has(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }
  down(...codes) { return codes.some((c) => this.keys.has(c)); }
  hit(...codes) { return codes.some((c) => this.pressed.has(c)); }

  // armed: the boat holds a usable item, so holding back aims a backward throw and looks behind.
  read(input, armed = false) {
    input.throttle = (this.down('KeyW', 'ArrowUp') ? 1 : 0) - (this.down('KeyS', 'ArrowDown') ? 1 : 0);
    input.steer = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
    input.drift = this.down('Space');
    input.back = this.down('KeyS', 'ArrowDown');
    const now = performance.now();
    const fire = this.hit('KeyE', 'ShiftLeft', 'ShiftRight');
    if (fire && input.back && armed) this.lookUntil = now + 900;
    input.lookBack = this.down('KeyC') || (input.back && armed) || now < (this.lookUntil || 0);
    if (fire) input.useItem = true;
    if (this.hit('KeyQ')) input.ability = true;
  }

  endFrame() { this.pressed.clear(); }
}
