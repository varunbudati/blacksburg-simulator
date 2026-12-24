// material.js: the material sheet and the shader that draws from it. A stand-in for now: flat vertex colours.
import * as THREE from 'three';

export async function loadMaterials(url, anisotropy) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const texture = new THREE.DataArrayTexture(new Uint8Array(4 * 10).fill(128), 1, 1, 10);
  texture.needsUpdate = true;
  return texture;
}

export function realisticMaterial(texture, detail) {
  return new THREE.ShaderMaterial({
    vertexColors: true,
    vertexShader: 'varying vec3 vCol; void main() { vCol = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vCol; void main() { gl_FragColor = vec4(vCol, 1.0);\n#include <colorspace_fragment>\n}',
  });
}
