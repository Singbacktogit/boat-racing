import * as THREE from 'three';

// Simple CPU particle system rendered as one THREE.Points draw call.
export class Particles {
  constructor(scene, max = 6000) {
    this.max = max; this.n = 0;
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.c = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.grav = new Float32Array(max);

    const geo = this.geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aColor', this.aCol);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aAlpha', this.aAlpha);
    geo.setDrawRange(0, 0);

    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uScale: { value: window.innerHeight * 0.5 * Math.min(window.devicePixelRatio, 2) } },
      vertexShader: `
        attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
        uniform float uScale;
        varying float vA; varying vec3 vC;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = min(aSize * uScale / max(0.1, -mv.z), 90.0);
          gl_Position = projectionMatrix * mv;
          vA = aAlpha * smoothstep(3.0, 9.0, -mv.z); vC = aColor;
        }`,
      fragmentShader: `
        varying float vA; varying vec3 vC;
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          if (d > 0.5) discard;
          gl_FragColor = vec4(vC, smoothstep(0.5, 0.15, d) * vA);
          #include <colorspace_fragment>
        }`,
    });
    this.mat = mat;
    window.addEventListener('resize', () => { mat.uniforms.uScale.value = window.innerHeight * 0.5 * Math.min(window.devicePixelRatio, 2); });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, color, size, life, grav = 0) {
    if (this.n >= this.max) return;
    const i = this.n++, i3 = i * 3;
    this.p[i3] = x; this.p[i3 + 1] = y; this.p[i3 + 2] = z;
    this.v[i3] = vx; this.v[i3 + 1] = vy; this.v[i3 + 2] = vz;
    this.c[i3] = color.r; this.c[i3 + 1] = color.g; this.c[i3 + 2] = color.b;
    this.life[i] = this.maxLife[i] = life;
    this.size[i] = size;
    this.grav[i] = grav;
  }

  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }

  _copy(from, to) {
    const f3 = from * 3, t3 = to * 3;
    for (let k = 0; k < 3; k++) { this.p[t3 + k] = this.p[f3 + k]; this.v[t3 + k] = this.v[f3 + k]; this.c[t3 + k] = this.c[f3 + k]; }
    this.life[to] = this.life[from]; this.maxLife[to] = this.maxLife[from];
    this.size[to] = this.size[from]; this.grav[to] = this.grav[from];
  }

  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this._copy(this.n - 1, i); this.n--; continue; }
      const i3 = i * 3;
      this.v[i3 + 1] -= this.grav[i] * dt;
      this.p[i3] += this.v[i3] * dt; this.p[i3 + 1] += this.v[i3 + 1] * dt; this.p[i3 + 2] += this.v[i3 + 2] * dt;
      i++;
    }
    const P = this.aPos.array, Cc = this.aCol.array, S = this.aSize.array, A = this.aAlpha.array;
    for (let k = 0; k < this.n; k++) {
      const k3 = k * 3;
      P[k3] = this.p[k3]; P[k3 + 1] = this.p[k3 + 1]; P[k3 + 2] = this.p[k3 + 2];
      Cc[k3] = this.c[k3]; Cc[k3 + 1] = this.c[k3 + 1]; Cc[k3 + 2] = this.c[k3 + 2];
      const a = this.life[k] / this.maxLife[k];
      S[k] = this.size[k] * (1.6 - 0.6 * a);
      A[k] = Math.min(1, a * 1.5);
    }
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = this.aAlpha.needsUpdate = true;
    this.geo.setDrawRange(0, this.n);
  }
}
