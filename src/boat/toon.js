import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Shared captain look: a 3-step toon ramp, colour carried per vertex, and an inverted-hull outline.
// Every material here is shared by all boats (userData.shared), so Boat.dispose leaves them alone.

const ramp = new THREE.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, THREE.RedFormat);
ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
ramp.generateMipmaps = false;
ramp.needsUpdate = true;

const shared = (m) => { m.userData.shared = true; return m; };
export const toonMat = shared(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp }));
// Lights, visors and gems: unlit so they read as glowing under any course lighting.
export const glowMat = shared(new THREE.MeshBasicMaterial({ vertexColors: true }));

const OUTLINE_WIDTH = 0.035;
export const outlineMat = shared(new THREE.MeshBasicMaterial({ color: 0x1a1420, side: THREE.BackSide }));
outlineMat.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader.replace(
    '#include <begin_vertex>',
    `#include <begin_vertex>\ntransformed += normalize(normal) * ${OUTLINE_WIDTH.toFixed(3)};`,
  );
};

const _c = new THREE.Color();
// Bring a primitive into the shared layout: non-indexed, position + normal + colour, baked into node space.
export function bakePart(geo, matrix, color) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  geo.dispose();
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  g.clearGroups();
  g.applyMatrix4(matrix);
  _c.set(color);
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

const merge = (geos) => (geos.length === 1 ? geos[0] : mergeGeometries(geos));

// One mesh per material for the node's parts, plus one outline mesh around the outlined ones.
export function finalizeNode(node, parts) {
  const lined = parts.filter((p) => p.outline);
  if (lined.length) {
    const hull = mergeVertices(mergeGeometries(lined.map((p) => new THREE.BufferGeometry().setAttribute('position', p.geo.attributes.position))), 1e-3);
    hull.computeVertexNormals();
    node.add(new THREE.Mesh(hull, outlineMat));
  }
  for (const glow of [false, true]) {
    const list = parts.filter((p) => p.glow === glow);
    if (!list.length) continue;
    const m = new THREE.Mesh(merge(list.map((p) => p.geo)), glow ? glowMat : toonMat);
    m.castShadow = list.some((p) => p.shadow);
    node.add(m);
    if (list.length > 1) for (const p of list) p.geo.dispose();
  }
}
