import * as THREE from 'three';
import { PALETTE } from '../palette.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { LUTPass } from 'three/examples/jsm/postprocessing/LUTPass.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { buildGradeLut } from './grade.js';
import { HEIGHT_FOG, UPPER_ELEVATION } from './fog.js';

const DEG = Math.PI / 180;
const LUMA = /* glsl */'vec3(0.2126, 0.7152, 0.0722)';

// three's Preetham sky with two patches: the sun disc can be switched off (for the environment bake, where
// the water and the standard materials already draw the sun as a direct light), and the colour is pulled
// toward a palette ramp (horizon to zenith) while keeping Preetham's luminance, then scaled by uExposure.
function makeSky() {
  const sky = new Sky();
  sky.scale.setScalar(1000);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  const m = sky.material;
  Object.assign(m.uniforms, {
    uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
    uTint: { value: 0 }, uExposure: { value: 1 }, uSunDisc: { value: 1 },
  });
  const patch = (from, to) => {
    if (!m.fragmentShader.includes(from)) throw new Error(`Sky shader patch not found: ${from}`);
    m.fragmentShader = m.fragmentShader.replace(from, to);
  };
  patch('uniform vec3 up;', 'uniform vec3 up; uniform vec3 uZenith, uHorizon; uniform float uTint, uExposure, uSunDisc;');
  patch('* sundisk;', '* sundisk * uSunDisc;');
  patch('gl_FragColor = vec4( retColor, 1.0 );', `
      vec3 ramp = mix(uHorizon, uZenith, 1.0 - pow(1.0 - clamp(direction.y, 0.0, 1.0), 4.0));
      vec3 tinted = ramp * (dot(retColor, ${LUMA}) / dot(ramp, ${LUMA}));
      gl_FragColor = vec4(mix(retColor, tinted, uTint) * uExposure, 1.0);`);
  return sky;
}

// Where the select screen floats the captain preview, far off every course.
export const SHOWCASE = new THREE.Vector3(60, 0, -650);

export class World {
  constructor(container) {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: false });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.setSize(window.innerWidth, window.innerHeight);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.info.autoReset = false; // one frame is several passes; render() resets the counters
    container.appendChild(r.domElement);

    const scene = this.scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0xffffff); // only its density is used, see fog.js

    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 2600);
    this.camera.position.set(0, 50, 100);

    this.hemi = new THREE.HemisphereLight();
    scene.add(this.hemi);
    // The one sun direction: the light, the sky, the fog and the water all hold this vector. setTheme aims it.
    this.sunDir = new THREE.Vector3(0, 1, 0);
    const sun = this.sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 400;
    sun.shadow.bias = -0.0008;
    scene.add(sun, sun.target);

    this.sky = makeSky();
    this.sky.material.uniforms.sunPosition.value = this.sunDir;
    scene.add(this.sky);
    HEIGHT_FOG.sunDir = this.sunDir;
    this.pmrem = new THREE.PMREMGenerator(r);

    this._addClouds();

    // Scene into a 4x MSAA half-float target, then ACES + sRGB (OutputPass), then the course grade (LUTPass).
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    // RenderPass draws into readBuffer every frame (the two later passes swap twice), so only that target keeps MSAA.
    this.composer.writeBuffer.samples = 0;
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.composer.addPass(new OutputPass());
    this.lutPass = new LUTPass();
    // The canvas is composited with its alpha, and alpha-to-coverage foliage leaves alpha < 1 in its edge samples,
    // so the last pass writes an opaque frame.
    const lm = this.lutPass.material, last = 'gl_FragColor = vec4( mix( val, lutVal, intensity ) );';
    if (!lm.fragmentShader.includes(last)) throw new Error('LUTPass shader patch not found');
    lm.fragmentShader = lm.fragmentShader.replace(last, 'gl_FragColor = vec4( mix( val.rgb, lutVal.rgb, intensity ), 1.0 );');
    this.composer.addPass(this.lutPass);
    this.composer.setSize(window.innerWidth, window.innerHeight);

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      r.setSize(window.innerWidth, window.innerHeight);
      this.composer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  _addClouds() {
    // Foam-white puffs; the shadowed side takes the course's sky tint through the emissive term.
    const mat = this.cloudMat = new THREE.MeshLambertMaterial({ color: PALETTE.foam, fog: false });
    const geo = new THREE.IcosahedronGeometry(1, 1);
    this.clouds = new THREE.Group();
    for (let i = 0; i < 22; i++) {
      const c = new THREE.Group();
      const a = (i / 22) * Math.PI * 2 + Math.random() * 0.2;
      const d = 900 + Math.random() * 500;
      c.position.set(Math.cos(a) * d, 180 + Math.random() * 160, Math.sin(a) * d);
      const puffs = 4 + Math.floor(Math.random() * 4);
      for (let k = 0; k < puffs; k++) {
        const m = new THREE.Mesh(geo, mat);
        const s = 30 + Math.random() * 30;
        m.scale.set(s * 1.4, s * 0.7, s);
        m.position.set((k - puffs / 2) * 35 + Math.random() * 10, Math.random() * 15, Math.random() * 20);
        c.add(m);
      }
      c.lookAt(0, c.position.y, 0);
      this.clouds.add(c);
    }
    this.scene.add(this.clouds);
  }

  setTheme(th) {
    const sk = th.sky, u = this.sky.material.uniforms;
    this.sunDir.setFromSphericalCoords(1, (90 - sk.elevation) * DEG, sk.azimuth * DEG);
    u.turbidity.value = sk.turbidity;
    u.rayleigh.value = sk.rayleigh;
    u.mieCoefficient.value = sk.mie;
    u.mieDirectionalG.value = sk.mieG;
    u.uZenith.value.set(sk.zenith);
    u.uHorizon.value.set(sk.horizon);
    u.uTint.value = sk.tint;
    u.uExposure.value = sk.exposure;
    this.cloudMat.emissive.set(sk.horizon).multiplyScalar(sk.cloudShade);
    this.scene.fog.density = th.fog.density;
    HEIGHT_FOG.falloff = th.fog.falloff;
    HEIGHT_FOG.base = th.fog.base;
    this.hemi.color.set(th.hemiSky);
    this.hemi.groundColor.set(th.hemiGround);
    this.hemi.intensity = th.hemiIntensity;
    this.scene.environmentIntensity = th.envIntensity;
    this.sun.color.set(th.sunColor);
    this.sun.intensity = th.sunIntensity;
    this._fitFogToSky();
    this._bakeEnvironment();
    this.lutPass.lut?.dispose();
    this.lutPass.lut = buildGradeLut(th.grade);
  }

  // Reads the sky's linear radiance at the horizon and UPPER_ELEVATION, toward and away from the sun and at
  // 90 degrees to it, and fits HEIGHT_FOG's horizon/upper colours and azimuth falloff to them.
  _fitFogToSky() {
    const r = this.renderer, rt = this._probe ??= new THREE.WebGLRenderTarget(5, 1, { type: THREE.HalfFloatType });
    const cam = new THREE.PerspectiveCamera(0.5, 1, 0.1, 10), az = Math.atan2(this.sunDir.x, this.sunDir.z), up = UPPER_ELEVATION * DEG;
    const dirs = [[az, 0], [az + Math.PI, 0], [az, up], [az + Math.PI, up], [az + Math.PI / 2, 0]];
    this.sky.position.set(0, 0, 0);
    const autoClear = r.autoClear;
    r.autoClear = false; // each sample writes one pixel of the same target
    dirs.forEach(([a, e], i) => {
      cam.lookAt(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
      rt.viewport.set(i, 0, 1, 1);
      r.setRenderTarget(rt);
      r.render(this.sky, cam);
    });
    r.autoClear = autoClear;
    r.setRenderTarget(null);
    const px = new Uint16Array(5 * 4);
    r.readRenderTargetPixels(rt, 0, 0, 5, 1, px);
    const c = dirs.map((_, i) => new THREE.Color().fromArray([0, 1, 2].map((k) => THREE.DataUtils.fromHalfFloat(px[i * 4 + k]))));
    const f = HEIGHT_FOG, lum = (x) => 0.2126 * x.r + 0.7152 * x.g + 0.0722 * x.b;
    f.horizonSun.copy(c[0]); f.horizonAnti.copy(c[1]); f.upperSun.copy(c[2]); f.upperAnti.copy(c[3]);
    // the side sample sits at s = 0.5^sunK between the anti-sun and sun horizons
    const t = (lum(c[4]) - lum(c[1])) / (lum(c[0]) - lum(c[1]) || 1);
    f.sunK = Math.log(Math.min(0.98, Math.max(0.02, t))) / Math.log(0.5);
  }

  // Sky and clouds into a PMREM, for scene.environment and the water's reflection. Once per course.
  _bakeEnvironment() {
    const scene = this.scene, u = this.sky.material.uniforms, keep = scene.children.map((c) => [c, c.visible]);
    for (const c of scene.children) c.visible = c.isLight || c === this.sky || c === this.clouds;
    this.sky.position.set(0, 0, 0);
    this.clouds.position.set(0, 0, 0);
    u.uSunDisc.value = 0;
    const env = this.pmrem.fromScene(scene, 0, 1, 3000);
    u.uSunDisc.value = 1;
    for (const [c, v] of keep) c.visible = v;
    this.envTarget?.dispose();
    this.envTarget = env;
    scene.environment = env.texture;
  }

  setShadowTarget(p) {
    this.sun.position.set(p.x + this.sunDir.x * 160, p.y + this.sunDir.y * 160, p.z + this.sunDir.z * 160);
    this.sun.target.position.copy(p);
    this.sun.target.updateMatrixWorld();
  }

  render() {
    this.sky.position.copy(this.camera.position);
    this.clouds.position.set(this.camera.position.x * 0.9, 0, this.camera.position.z * 0.9);
    this.renderer.info.reset();
    this.composer.render();
  }
}
