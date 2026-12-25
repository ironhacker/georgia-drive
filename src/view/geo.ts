import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Collects coloured parts and merges them, so a whole street is one draw call. */
export class Parts {
  private list: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const n = g.index ? g.toNonIndexed() : g.clone();
    n.deleteAttribute('uv');
    n.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    const c = new THREE.Color(color), count = n.attributes.position.count, a = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) c.toArray(a, i * 3);
    n.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.list.push(n);
    return this;
  }
  box(w: number, h: number, d: number, color: THREE.ColorRepresentation, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
  }
  geometry() { return mergeGeometries(this.list)!; }
  mesh(material: THREE.Material = new THREE.MeshLambertMaterial({ vertexColors: true })) { return new THREE.Mesh(this.geometry(), material); }
}

export function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d')!);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
export const FONT = 'Overpass, "Helvetica Neue", Arial, sans-serif';
