import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/*
 * A leather driving glove: one smooth skinned mesh per hand, so one draw call.
 * Modelled as a right hand in WebXR grip space: a held bar runs along Z through the origin, the thumb side is -Z,
 * open fingers point along -Y, and the back of the hand faces +X. The left glove is the mirror image.
 */
const LEATHER = '#9a6238', DARK = '#4a2d1b', LINING = '#2a1c14', SLEEVE = '#34506b';
interface Finger { at: [number, number, number]; len: number[]; r: number }
const FINGERS: Finger[] = [
  { at: [0.021, -0.02, -0.033], len: [0.042, 0.026, 0.022], r: 0.0103 },
  { at: [0.0235, -0.024, -0.011], len: [0.046, 0.029, 0.023], r: 0.0106 },
  { at: [0.0225, -0.022, 0.011], len: [0.043, 0.027, 0.022], r: 0.0101 },
  { at: [0.0185, -0.015, 0.0315], len: [0.034, 0.021, 0.02], r: 0.0089 },
  { at: [0.015, 0.03, -0.019], len: [0.05, 0.031, 0.026], r: 0.0118 }, // thumb
];
const OPEN = [0.16, 0.2, 0.12], FIST = [1.28, 1.3, 0.8];
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Closed surface from rings; each ring supplies its points, colour and bone weights. */
function skinTube(rings: { pts: THREE.Vector3[]; bones: [number, number, number]; color: (i: number) => string }[]) {
  const n = rings[0].pts.length, pos: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = [], c = new THREE.Color();
  rings.forEach((r, k) => r.pts.forEach((p, i) => {
    pos.push(p.x, p.y, p.z); c.set(r.color(i)).toArray(col, col.length);
    const [a, b, w] = r.bones; si.push(a, b, 0, 0); sw.push(1 - w, w, 0, 0);
    if (k) { const j = (i + 1) % n, A = (k - 1) * n; idx.push(A + i, A + j, A + n + i, A + j, A + n + j, A + n + i); }
  }));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function build(flip: 1 | -1) {
  const parts: THREE.BufferGeometry[] = [], N = 16, v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // Hand and cuff: superellipse rings from the knuckles back past the wrist
  const shape: [number, number, number, number, number][] = [ // y, center x, half thickness, half width, center z
    [-0.031, 0.021, 0.001, 0.02, 0], [-0.03, 0.021, 0.0075, 0.036, 0], [-0.024, 0.0215, 0.0118, 0.0425, 0], [-0.012, 0.0215, 0.0142, 0.0448, 0], [0.006, 0.021, 0.0152, 0.0444, -0.0005],
    [0.026, 0.02, 0.0158, 0.0415, -0.002], [0.044, 0.02, 0.0162, 0.0355, -0.001], [0.058, 0.0205, 0.0168, 0.0298, 0], [0.066, 0.0205, 0.018, 0.0292, 0],
    [0.0665, 0.0205, 0.0215, 0.0328, 0], [0.071, 0.0205, 0.0225, 0.0338, 0], [0.094, 0.0205, 0.0245, 0.0362, 0], [0.098, 0.0205, 0.0238, 0.0355, 0], [0.098, 0.0205, 0.0215, 0.0315, 0],
    [0.12, 0.021, 0.0225, 0.0325, 0], [0.16, 0.0215, 0.026, 0.0355, 0], [0.176, 0.0215, 0.0245, 0.0335, 0], [0.186, 0.0215, 0.017, 0.024, 0], [0.19, 0.0215, 0.0005, 0.0005, 0], // sleeve
  ];
  parts.push(skinTube(shape.map(([y, x, t, w, z], k) => ({ bones: [0, 0, 0] as [number, number, number], color: () => (k > 12 ? SLEEVE : k > 8 ? DARK : LEATHER),
    pts: Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); return v(x + Math.sign(c) * Math.abs(c) ** 0.75 * t, y, z + Math.sign(s) * Math.abs(s) ** 0.8 * w); }) })).reverse()));
  FINGERS.forEach((f, k) => {
    const L = f.len.reduce((a, b) => a + b), first = 1 + k * 3, j1 = f.len[0], j2 = j1 + f.len[1], rings = [];
    for (let i = 0; i <= 30; i++) {
      const s = -0.014 + ((L + 0.014) * i) / 30, end = Math.max(0, s - (L - f.r)) / f.r, start = Math.max(0, -0.014 + f.r * 0.8 - s) / (f.r * 0.8);
      // Taper toward the tip, with slight fullness at each joint
      let r = f.r * (1.06 - 0.2 * Math.max(0, s / L)) * (1 + 0.05 * (Math.exp(-(((s - j1) / 0.006) ** 2)) + Math.exp(-(((s - j2) / 0.005) ** 2))));
      r *= Math.sqrt(Math.max(0.0004, 1 - end * end)) * Math.sqrt(Math.max(0.0004, 1 - start * start));
      const w1 = smooth(j1 - 0.008, j1 + 0.008, s), w2 = smooth(j2 - 0.007, j2 + 0.007, s), w0 = k === 4 ? 1 : smooth(-0.012, 0.008, s);
      const bones: [number, number, number] = s < 0.008 && k !== 4 ? [0, first, w0] : s < (j1 + j2) / 2 ? [first, first + 1, w1] : [first + 1, first + 2, w2];
      rings.push({ bones, color: (q: number) => (k < 4 && s > j1 - 0.0025 && s < j1 + 0.001 && q < 5 ? DARK : LEATHER),
        pts: Array.from({ length: N }, (_, q) => { const a = ((q - 2) / N) * Math.PI * 2; return v(f.at[0] + Math.cos(a) * r, f.at[1] - s, f.at[2] + Math.sin(a) * r); }) });
    }
    parts.push(skinTube(rings));
  });
  // Details: wrist opening, snap and the base of the thumb
  const solid = (g: THREE.BufferGeometry, color: string) => {
    g.deleteAttribute('uv'); const n = g.attributes.position.count, c = new THREE.Color(color), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(n * 4), 4));
    const w = new Float32Array(n * 4); for (let i = 0; i < n; i++) w[i * 4] = 1; g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4)); parts.push(g);
  };
  solid(new THREE.SphereGeometry(1, 16, 10).scale(0.0016, 0.0075, 0.0125).translate(0.0364, 0.05, 0.001), LINING);
  solid(new THREE.CylinderGeometry(0.0052, 0.0052, 0.003, 16).rotateZ(Math.PI / 2).translate(0.0455, 0.083, 0.006), '#c9a45c');
  solid(new THREE.SphereGeometry(1, 16, 12).scale(0.0135, 0.025, 0.0165).translate(0.0125, 0.024, -0.0185), LEATHER);
  const g = mergeGeometries(parts)!;
  if (flip < 0) {
    const p = g.attributes.position, m = g.attributes.normal, ix = g.index!;
    for (let i = 0; i < p.count; i++) { p.setX(i, -p.getX(i)); m.setX(i, -m.getX(i)); }
    for (let i = 0; i < ix.count; i += 3) { const t = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, t); }
  }
  return g;
}

export class Glove {
  mesh: THREE.SkinnedMesh;
  private bones: THREE.Bone[] = []; private grip = 0; private index = 0; private flip: 1 | -1;
  private thumbOpen = new THREE.Quaternion(); private thumbShut = new THREE.Quaternion();

  constructor(side: 'left' | 'right') {
    const f = (this.flip = side === 'right' ? 1 : -1), root = new THREE.Bone(); this.bones.push(root);
    for (const d of FINGERS) {
      let parent = root; d.len.forEach((_, i) => { const b = new THREE.Bone(); if (i) b.position.y = -d.len[i - 1]; else b.position.set(d.at[0] * f, d.at[1], d.at[2]); parent.add(b); parent = b; this.bones.push(b); });
    }
    const down = new THREE.Vector3(0, -1, 0);
    this.thumbOpen.setFromUnitVectors(down, new THREE.Vector3(-0.3 * f, -0.72, -0.62).normalize());
    this.thumbShut.setFromUnitVectors(down, new THREE.Vector3(-0.42 * f, -0.42, -0.8).normalize());
    this.mesh = new THREE.SkinnedMesh(build(f), new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 26, specular: '#3a2a1c' }));
    this.mesh.add(root); this.mesh.updateMatrixWorld(true); this.mesh.bind(new THREE.Skeleton(this.bones)); this.mesh.frustumCulled = false;
    this.pose(0.3, 0.3, 1);
  }
  /** Curl the hand, 0 open to 1 closed. The index finger is separate because it works the trigger. */
  pose(grip: number, index: number, ease: number) {
    this.grip += (grip - this.grip) * ease; this.index += (index - this.index) * ease;
    for (let k = 0; k < 4; k++) for (let i = 0; i < 3; i++) this.bones[1 + k * 3 + i].rotation.z = -this.flip * THREE.MathUtils.lerp(OPEN[i], FIST[i], k ? this.grip : this.index);
    this.bones[13].quaternion.slerpQuaternions(this.thumbOpen, this.thumbShut, this.grip);
    this.bones[14].rotation.z = -this.flip * (0.12 + 0.22 * this.grip); this.bones[15].rotation.z = -this.flip * (0.1 + 0.3 * this.grip);
  }

  private static X = new THREE.Vector3(); private static Y = new THREE.Vector3(); private static Z = new THREE.Vector3();
  /** Pose that wraps this hand around the rim at angle `a`, measured on the wheel itself. */
  onRim(a: number, radius: number, out: THREE.Matrix4) {
    const f = this.flip, c = Math.cos(a), s = Math.sin(a);
    // Thumb follows the rim: counter-clockwise for the right hand, clockwise for the left
    const thumb = Glove.Z.set(-s * f, c * f, 0), palm = Glove.X.set(-c * 0.97, -s * 0.97, 0.24);
    const back = palm.multiplyScalar(-f), minusThumb = thumb.negate();
    return out.makeBasis(back, Glove.Y.crossVectors(minusThumb, back), minusThumb).setPosition(c * radius, s * radius, 0);
  }
}
