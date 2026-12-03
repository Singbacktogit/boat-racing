import * as THREE from 'three';

// Exponential height fog coloured by the sky in the view direction (aerial perspective), for every material
// that has fog on: three's built-in materials through the fog chunks below, and the water ShaderMaterial,
// which merges UniformsLib.fog. Density comes from scene.fog (a FogExp2); the rest is HEIGHT_FOG.
//
// HEIGHT_FOG is a plain object behind a GLSL struct uniform. three clones Color and Vector uniform values
// per material but keeps plain objects by reference, so every material reads this one object.
// The sky colours are linear radiance read back from the sky itself (World._fitFogToSky), so the fogged
// water and land meet the sky at the horizon without a seam.
export const HEIGHT_FOG = {
  horizonSun: new THREE.Color(), // the horizon under the sun's azimuth
  horizonAnti: new THREE.Color(), // the horizon opposite the sun
  upperSun: new THREE.Color(), // UPPER_ELEVATION above those two
  upperAnti: new THREE.Color(),
  sunDir: new THREE.Vector3(0, 1, 0), // World points this at its sunDir
  sunK: 1, // how fast the horizon turns from anti-sun to sun colour with azimuth
  falloff: 0.02, // density halves every ln(2) / falloff metres of height
  base: 0, // the height where the density is fogDensity
};

export const UPPER_ELEVATION = 12; // degrees

for (const lib of [THREE.UniformsLib.fog, ...Object.values(THREE.ShaderLib).map((s) => s.uniforms)]) {
  if (lib?.fogDensity) lib.heightFog = { value: HEIGHT_FOG };
}

THREE.ShaderChunk.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
  varying vec3 vFogRay;
#endif`;

// Camera-to-vertex vector in world space: the view matrix's rotation, transposed.
THREE.ShaderChunk.fog_vertex = /* glsl */`
#ifdef USE_FOG
  vFogRay = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;
#endif`;

THREE.ShaderChunk.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
  varying vec3 vFogRay;
  uniform float fogDensity;
  struct HeightFog { vec3 horizonSun; vec3 horizonAnti; vec3 upperSun; vec3 upperAnti; vec3 sunDir; float sunK; float falloff; float base; };
  uniform HeightFog heightFog;

  vec3 heightFogSky(vec3 dir) {
    float c = dot(dir.xz, heightFog.sunDir.xz) / max(length(dir.xz) * length(heightFog.sunDir.xz), 1e-4);
    float s = pow(clamp(c * 0.5 + 0.5, 0.0, 1.0), heightFog.sunK);
    vec3 hor = mix(heightFog.horizonAnti, heightFog.horizonSun, s);
    vec3 up = mix(heightFog.upperAnti, heightFog.upperSun, s);
    return mix(hor, up, clamp(dir.y / ${Math.sin((UPPER_ELEVATION * Math.PI) / 180).toFixed(4)}, 0.0, 1.0));
  }

  // 1 - exp(-optical depth) along the ray, density fogDensity * exp(-falloff * (y - base)).
  float heightFogAmount(vec3 ray) {
    float k = heightFog.falloff * ray.y;
    float shape = abs(k) > 1e-3 ? (1.0 - exp(-k)) / k : 1.0 - 0.5 * k;
    float tau = fogDensity * length(ray) * exp(-heightFog.falloff * (cameraPosition.y - heightFog.base)) * shape;
    return 1.0 - exp(-tau);
  }
#endif`;

THREE.ShaderChunk.fog_fragment = /* glsl */`
#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, heightFogSky(normalize(vFogRay)), heightFogAmount(vFogRay));
#endif`;
