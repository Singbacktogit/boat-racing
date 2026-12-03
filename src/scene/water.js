import * as THREE from 'three';

// Must match the GLSL in the vertex shader below.
export function waveHeight(x, z, t) {
  return 0.25 * Math.sin(x * 0.08 + t * 1.3)
    + 0.2 * Math.sin(z * 0.11 + t * 1.7)
    + 0.12 * Math.sin((x + z) * 0.15 + t * 2.1);
}

const vert = /* glsl */`
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNrm;
#include <fog_pars_vertex>
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float x = wp.x, z = wp.z;
  float h = 0.25 * sin(x * 0.08 + uTime * 1.3) + 0.2 * sin(z * 0.11 + uTime * 1.7) + 0.12 * sin((x + z) * 0.15 + uTime * 2.1);
  float c3 = 0.12 * 0.15 * cos((x + z) * 0.15 + uTime * 2.1);
  float dx = 0.25 * 0.08 * cos(x * 0.08 + uTime * 1.3) + c3;
  float dz = 0.2 * 0.11 * cos(z * 0.11 + uTime * 1.7) + c3;
  wp.y += h;
  vNrm = normalize(vec3(-dx, 1.0, -dz));
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;


const frag = /* glsl */`
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uDeep;
uniform vec3 uLane;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uSky;
uniform sampler2D uLaneTex;
uniform sampler2D uPhaseTex;
uniform vec4 uLaneRect;
uniform float uMaxD;
uniform float uHalfW;
uniform float uPhaseK;
varying vec3 vWorld;
varying vec3 vNrm;
#include <fog_pars_fragment>

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy) * 2.0 - 1.0;
}

// Gradient noise: x = value in about [-0.7, 0.7], yz = its derivative.
vec3 noised(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 ga = hash22(i), gb = hash22(i + vec2(1.0, 0.0)), gc = hash22(i + vec2(0.0, 1.0)), gd = hash22(i + vec2(1.0, 1.0));
  float va = dot(ga, f), vb = dot(gb, f - vec2(1.0, 0.0)), vc = dot(gc, f - vec2(0.0, 1.0)), vd = dot(gd, f - vec2(1.0, 1.0));
  float k = va - vb - vc + vd;
  return vec3(va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * k,
    ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd) + du * (u.yx * k + vec2(vb, vc) - va));
}

void main() {
  vec2 p = vWorld.xz;
  float t = uTime;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 v = toCam / dist;
  float near = 1.0 - smoothstep(70.0, 420.0, dist);

  vec2 luv = (p - uLaneRect.xy) * uLaneRect.zw;
  vec4 L = texture2D(uLaneTex, luv);
  float lat = (L.r * 255.0 - 128.0) / 127.0 * uMaxD;
  float alat = abs(lat);
  float laneM = 1.0 - smoothstep(uHalfW * 0.92, uHalfW * 1.3, alat);
  float shallow = smoothstep(uHalfW * 0.3, uHalfW * 0.97, alat) * laneM;

  vec3 n1 = noised(p * 0.07 + vec2(t * 0.05, t * 0.03));
  vec3 n2 = noised(p * 0.23 + vec2(-t * 0.13, t * 0.09) + 17.0);
  vec3 n3 = noised(p * 0.71 + vec2(t * 0.31, -t * 0.22) + 43.0);
  vec2 g = n1.yz * 0.035 + n2.yz * 0.045 * (0.4 + 0.6 * near) + n3.yz * 0.05 * near;

  float caus = 0.0, streak = 0.0, foam = 0.0;
  if (laneM > 0.0) {
    vec2 tng = (L.gb * 255.0 - 128.0) / 127.0;
    vec2 side = vec2(-tng.y, tng.x) * sign(lat);
    vec2 ph = (texture2D(uPhaseTex, luv).rg * 255.0 - 128.0) / 127.0;
    float phi = atan(ph.y, ph.x);
    float flow = t * 7.0 * uPhaseK;

    // chevron ripples running down the lane
    float rArg = 4.0 * phi + 0.35 * alat - 4.0 * flow;
    float rAmp = 0.05 * laneM * near * (0.55 + 0.6 * n1.x);
    g += cos(rArg) * rAmp * (4.0 * uPhaseK * tng + 0.35 * side);

    // dashed whitewater streaks flowing along the lane
    float lw = lat + n1.x * 3.5;
    float cell = floor(lw / 3.2);
    float hs = fract(sin(cell * 91.7 + 3.1) * 43758.5453);
    float kd = 1.0 + floor(hs * 3.0);
    float dash = smoothstep(0.35, 1.0, sin(kd * (phi - flow) + hs * 6.2832));
    float line = 1.0 - smoothstep(0.08, 0.42, abs(fract(lw / 3.2) - 0.5) * 3.2);
    streak = line * dash * step(0.35, hs) * laneM * near * (0.6 + 0.6 * n2.x);

    // caustic web on the lane floor
    vec2 cq = p * 0.16;
    float c1 = noised(cq + vec2(t * 0.12, t * 0.05)).x;
    float c2 = noised(cq * 1.37 + vec2(-t * 0.08, t * 0.11) + 5.2).x;
    caus = (pow(1.0 - abs(c1), 10.0) + pow(1.0 - abs(c2), 10.0)) * laneM * near;

    // foam where the lane meets the banks, plus lines lapping towards the shore
    float nf = noised(p * 0.45 + vec2(t * 0.2, -t * 0.15) + 91.0).x;
    float shore = uHalfW - 0.4 - alat;
    float edgeFoam = 1.0 - smoothstep(0.0, 1.8, shore + nf * 1.3);
    float lap = smoothstep(0.55, 0.95, sin(shore * 2.2 + t * 2.6 + nf * 3.0)) * (1.0 - smoothstep(0.5, 5.5, shore));
    foam = max(edgeFoam, lap * (0.75 + 0.55 * nf) * near);
  }

  vec3 n = normalize(vNrm + vec3(-g.x, 0.0, -g.y));
  vec3 base = mix(uDeep, uLane, laneM);
  base = mix(base, uShallow, shallow * 0.6);
  base *= 0.88 + 0.24 * clamp(vWorld.y * 1.1 + 0.45, 0.0, 1.0);
  vec3 col = base * (0.62 + 0.45 * max(dot(n, uSunDir), 0.0));
  col += uShallow * caus * (0.16 + 0.24 * shallow);

  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  col = mix(col, uSky, min(fres, 0.85));
  float nh = max(dot(n, normalize(uSunDir + v)), 0.0);
  col += vec3(1.0, 0.95, 0.85) * (pow(nh, 300.0) * 3.0 + pow(nh, 60.0) * 0.22);

  float crest = smoothstep(0.34, 0.56, vWorld.y) * smoothstep(-0.05, 0.45, n2.x + 0.6 * n3.x);
  col = mix(col, uFoam, clamp(max(crest * 0.6, foam) + streak * 0.55, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class Water {
  constructor(scene, sunDir) {
    const geo = new THREE.PlaneGeometry(3200, 3200, 320, 320);
    geo.rotateX(-Math.PI / 2);
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: 0 },
          uSunDir: { value: sunDir.clone() },
          uDeep: { value: new THREE.Color() },
          uLane: { value: new THREE.Color() },
          uShallow: { value: new THREE.Color() },
          uFoam: { value: new THREE.Color() },
          uSky: { value: new THREE.Color() },
          uLaneTex: { value: null },
          uPhaseTex: { value: null },
          uLaneRect: { value: new THREE.Vector4() },
          uMaxD: { value: 1 },
          uHalfW: { value: 1 },
          uPhaseK: { value: 1 },
        },
      ]),
      vertexShader: vert,
      fragmentShader: frag,
      fog: true,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  setTrack(track) {
    const u = this.material.uniforms, th = track.theme;
    this.mesh.position.set(track.center.x, 0, track.center.z);
    u.uLaneTex.value = track.laneTex;
    u.uPhaseTex.value = track.phaseTex;
    u.uLaneRect.value.copy(track.laneRect);
    u.uMaxD.value = track.laneMaxD;
    u.uHalfW.value = track.halfWidth;
    u.uPhaseK.value = track.phaseK;
    u.uDeep.value.set(th.waterDeep);
    u.uLane.value.set(th.waterLane);
    u.uShallow.value.set(th.waterShallow);
    u.uFoam.value.set(th.waterFoam);
    u.uSky.value.set(th.skyHorizon);
  }

  update(t) { this.material.uniforms.uTime.value = t; }
}
