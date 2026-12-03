import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { LUTPass } from 'three/examples/jsm/postprocessing/LUTPass.js';
import { buildGradeLut } from './grade.js';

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
    scene.background = new THREE.Color();
    scene.fog = new THREE.Fog();

    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 2600);
    this.camera.position.set(0, 50, 100);

    this.hemi = new THREE.HemisphereLight();
    scene.add(this.hemi);
    this.sunDir = new THREE.Vector3(0.45, 0.75, 0.35).normalize();
    const sun = this.sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 400;
    sun.shadow.bias = -0.0008;
    scene.add(sun, sun.target);

    // Sky dome
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color() },
        bottom: { value: new THREE.Color() },
        sunDir: { value: this.sunDir },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y * 1.6, 0.0, 1.0);
          vec3 c = mix(bottom, top, pow(h, 0.7));
          float s = max(dot(d, sunDir), 0.0);
          c += vec3(1.0, 0.9, 0.7) * (pow(s, 700.0) * 4.0 + pow(s, 10.0) * 0.25);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1900, 32, 16), skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);

    this._addClouds();

    // Scene into a 4x MSAA half-float target, then ACES + sRGB (OutputPass), then the course grade (LUTPass).
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    // RenderPass draws into readBuffer every frame (the two later passes swap twice), so only that target keeps MSAA.
    this.composer.writeBuffer.samples = 0;
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.composer.addPass(new OutputPass());
    this.lutPass = new LUTPass();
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
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x99aabb, fog: false });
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
    const u = this.sky.material.uniforms;
    this.scene.background.set(th.skyHorizon);
    this.scene.fog.color.set(th.skyHorizon);
    this.scene.fog.near = th.fogNear;
    this.scene.fog.far = th.fogFar;
    u.top.value.set(th.skyTop);
    u.bottom.value.set(th.skyHorizon);
    this.hemi.color.set(th.hemiSky);
    this.hemi.groundColor.set(th.hemiGround);
    this.hemi.intensity = th.hemiIntensity;
    this.sun.color.set(th.sunColor);
    this.sun.intensity = th.sunIntensity;
    this.lutPass.lut?.dispose();
    this.lutPass.lut = buildGradeLut(th.grade);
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
