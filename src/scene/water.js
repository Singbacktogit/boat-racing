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
uniform vec3 uSigma;
uniform vec3 uScatter;
uniform vec3 uBedSand;
uniform vec3 uBedRock;
uniform vec3 uWetSand;
uniform vec3 uFoam;
uniform sampler2D envMap;
uniform sampler2D uLaneTex;
uniform sampler2D uPhaseTex;
uniform sampler2D uBedTex;
uniform vec4 uLaneRect;
uniform float uMaxD;
uniform float uMaxDepth;
uniform float uHalfW;
uniform float uPhaseK;
varying vec3 vWorld;
varying vec3 vNrm;
#include <fog_pars_fragment>
#include <cube_uv_reflection_fragment>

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

// What the surface reflects: the sky and clouds from the course's PMREM, slightly blurred.
vec3 reflection(vec3 n, vec3 v) {
  vec3 r = reflect(-v, n);
  r.y = abs(r.y);
  return textureCubeUV(envMap, r, 0.06).rgb;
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

  // bed: depth under the moving surface, ambient occlusion, sand (0) or rock (1)
  vec4 bed = texture2D(uBedTex, luv);
  float depth = max(bed.r * bed.r * uMaxDepth + vWorld.y * 0.5, 0.0);
  float ao = bed.g;
  float shallow = 1.0 - smoothstep(0.3, 1.6, depth);

  vec3 n1 = noised(p * 0.07 + vec2(t * 0.05, t * 0.03));
  vec3 n2 = noised(p * 0.23 + vec2(-t * 0.13, t * 0.09) + 17.0);
  vec3 n3 = noised(p * 0.71 + vec2(t * 0.31, -t * 0.22) + 43.0);
  vec2 g = n1.yz * 0.035 + n2.yz * 0.045 * (0.4 + 0.6 * near) + n3.yz * 0.05 * near;

  float streak = 0.0, lap = 0.0;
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

    // lines lapping towards the shore across the shallows
    float shore = uHalfW - 0.4 - alat;
    lap = smoothstep(0.55, 0.95, sin(shore * 2.2 + t * 2.6 + n2.x * 3.0)) * (1.0 - smoothstep(0.5, 5.5, shore)) * shallow * near;
  }

  // caustic web and sand ripples on the bed; caustics lose focus with depth
  float causK = exp(-0.4 * depth) * near, caus = 0.0, ripple = 0.0;
  if (causK > 0.01) {
    vec2 cq = p * 0.16;
    float c1 = noised(cq + vec2(t * 0.12, t * 0.05)).x;
    float c2 = noised(cq * 1.37 + vec2(-t * 0.08, t * 0.11) + 5.2).x;
    caus = (pow(1.0 - abs(c1), 10.0) + pow(1.0 - abs(c2), 10.0)) * causK;
    ripple = noised(p * vec2(0.9, 0.35)).x;
  }

  vec3 n = normalize(vNrm + vec3(-g.x, 0.0, -g.y));
  float lit = 0.62 + 0.45 * max(dot(n, uSunDir), 0.0);

  // Beer–Lambert: sunlight goes down to the bed and back up the refracted view ray, so the path is
  // depth * (1 + 1 / cos(refracted angle)), from 2x the depth looking straight down to about 2.5x at grazing angles.
  float cosI = clamp(v.y, 0.02, 1.0);
  float cosT = sqrt(1.0 - (1.0 - cosI * cosI) / 1.769);
  vec3 trans = exp(-uSigma * depth * (1.0 + 1.0 / cosT));
  float edge = 1.0 - smoothstep(0.02, 0.3, depth);
  vec3 bedCol = mix(uBedSand, uBedRock, bed.b) * (0.94 + 0.1 * ripple) * (0.5 + 0.5 * ao);
  vec3 wet = mix(uWetSand, uBedRock, bed.b);
  bedCol = mix(bedCol, wet, edge) + vec3(1.0, 0.96, 0.85) * caus * 0.5;
  vec3 scatter = uScatter * (0.88 + 0.24 * clamp(vWorld.y * 1.1 + 0.45, 0.0, 1.0));
  vec3 col = (bedCol * trans + scatter * (1.0 - trans)) * lit;

  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  col = mix(col, reflection(n, v), min(fres, 0.85) * (1.0 - edge));
  float nh = max(dot(n, normalize(uSunDir + v)), 0.0);
  col += vec3(1.0, 0.95, 0.85) * (pow(nh, 300.0) * 3.0 + pow(nh, 60.0) * 0.22);
  col *= 0.55 + 0.45 * ao;

  // whitecaps out in deep water, foam where the water thins to nothing at the shore and around rocks
  float crest = smoothstep(0.34, 0.56, vWorld.y) * smoothstep(-0.05, 0.45, n2.x + 0.6 * n3.x) * smoothstep(1.5, 6.0, depth);
  float shoreFoam = (1.0 - smoothstep(0.05, 0.3, depth + n2.x * 0.2)) * (1.0 - edge);
  float foam = max(shoreFoam, lap * (0.75 + 0.55 * n1.x));
  col = mix(col, uFoam, clamp(max(crest * 0.6, foam) + streak * 0.55, 0.0, 1.0));
  // the last few centimetres take the bank's wet-sand colour, so the water meets the bank mesh without a seam
  col = mix(col, wet * lit * (0.55 + 0.45 * ao), edge);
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
          uSunDir: { value: null },
          uSigma: { value: new THREE.Vector3() },
          uScatter: { value: new THREE.Color() },
          uBedSand: { value: new THREE.Color() },
          uBedRock: { value: new THREE.Color() },
          uWetSand: { value: new THREE.Color() },
          uFoam: { value: new THREE.Color() },
          envMap: { value: null },
          uLaneTex: { value: null },
          uPhaseTex: { value: null },
          uBedTex: { value: null },
          uLaneRect: { value: new THREE.Vector4() },
          uMaxD: { value: 1 },
          uMaxDepth: { value: 1 },
          uHalfW: { value: 1 },
          uPhaseK: { value: 1 },
        },
      ]),
      vertexShader: vert,
      fragmentShader: frag,
      fog: true,
    });
    this.material.uniforms.uSunDir.value = sunDir; // shared with World, not a copy
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  // envMap is the course's PMREM (World sets scene.environment in setTheme, so call this after it).
  setTrack(track, envMap) {
    const u = this.material.uniforms, th = track.theme;
    this.mesh.position.set(track.center.x, 0, track.center.z);
    u.uLaneTex.value = track.laneTex;
    u.uPhaseTex.value = track.phaseTex;
    u.uLaneRect.value.copy(track.laneRect);
    u.uMaxD.value = track.laneMaxD;
    u.uHalfW.value = track.halfWidth;
    u.uPhaseK.value = track.phaseK;
    u.uBedTex.value = track.bedTex;
    u.uMaxDepth.value = th.water.maxDepth;
    u.uSigma.value.fromArray(th.water.sigma);
    u.uScatter.value.set(th.water.scatter);
    u.uBedSand.value.set(th.water.bed[0]);
    u.uBedRock.value.set(th.water.bed[1]);
    // the bank's colour where it crosses the waterline (70% of the way from its first to its second ring)
    u.uWetSand.value.set(th.bank[0]).lerp(new THREE.Color(th.bank[1]), 0.7);
    u.uFoam.value.set(th.waterFoam);
    u.envMap.value = envMap;
    this._useCubeUV(envMap.image.height);
  }

  // The defines three derives for a CubeUV (PMREM) texture of this height; see generateCubeUVSize in WebGLPrograms.
  _useCubeUV(height) {
    const maxMip = Math.log2(height) - 2, m = this.material;
    if (m.defines.CUBEUV_TEXEL_HEIGHT === 1 / height) return;
    m.defines = {
      ENVMAP_TYPE_CUBE_UV: '',
      CUBEUV_TEXEL_WIDTH: 1 / (3 * Math.max(2 ** maxMip, 7 * 16)),
      CUBEUV_TEXEL_HEIGHT: 1 / height,
      CUBEUV_MAX_MIP: maxMip.toFixed(1),
    };
    m.needsUpdate = true;
  }

  update(t) { this.material.uniforms.uTime.value = t; }
}
