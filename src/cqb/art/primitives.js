import * as THREE from 'three';

export const box = new THREE.BoxGeometry();
export const sphere = new THREE.IcosahedronGeometry(.5, 1);
export const groundDisc = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
export const thinRing = new THREE.RingGeometry(.84, 1, 32).rotateX(-Math.PI / 2);
export const lightDisc = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
export const diamond = new THREE.OctahedronGeometry(1, 0);

export function standard(color, options = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: .84, ...options });
}

export function flat(color, options = {}) {
  return new THREE.MeshBasicMaterial({ color, ...options });
}

export function mesh(parent, geometry, material, x, height, y, sx, sy, sz) {
  const object = new THREE.Mesh(geometry, material);
  object.position.set(x, height, y);
  object.scale.set(sx, sy, sz);
  parent.add(object);
  return object;
}

export const primitiveGeometries = new Set([box, sphere, groundDisc, thinRing, lightDisc, diamond]);
