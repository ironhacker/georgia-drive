import * as THREE from 'three';
import { TrafficCar } from '../sim/traffic';
import { Parts } from './geo';

const MAX = 40, COLORS = ['#c23b2f', '#2f5f8f', '#e9e6df', '#33383d', '#8b9298', '#3f6b52', '#d9a441', '#6d3040'];
const outline = (pts: [number, number][], width: number, bevel: number) => {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(...p))),
    { depth: width - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  return g;
};

/** All traffic in four instanced draw calls. Cars are modelled facing +X. */
export class TrafficView {
  group = new THREE.Group();
  private sets: THREE.InstancedMesh[];
  private brake: THREE.InstancedMesh;
  constructor() {
    const body = new Parts()
      .add(outline([[-2.2, 0.36], [2.2, 0.36], [2.24, 0.66], [2.08, 0.84], [0.95, 0.98], [-1.55, 1.0], [-2.22, 0.92]], 1.8, 0.07), '#fff')
      .add(outline([[-1.0, 1.4], [0.2, 1.4], [0.1, 1.46], [-0.85, 1.46]], 1.42, 0.05), '#fff').geometry();
    const trim = new Parts().add(outline([[-1.6, 0.98], [1.0, 0.96], [0.22, 1.42], [-1.02, 1.43]], 1.5, 0.05), '#2c3a44');
    for (const x of [-1.38, 1.38]) for (const s of [-1, 1]) {
      trim.add(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 18), '#1d1f21', x, 0.33, s * 0.82, Math.PI / 2);
      trim.add(new THREE.CylinderGeometry(0.19, 0.19, 0.26, 10), '#b9bec2', x, 0.33, s * 0.82, Math.PI / 2);
    }
    for (const s of [-1, 1]) { trim.box(0.08, 0.15, 0.4, '#fffbe6', 2.27, 0.7, s * 0.64); trim.box(0.18, 0.12, 0.2, '#22272b', 0.72, 1.02, s * 0.98); }
    trim.box(0.06, 0.13, 0.42, '#f4f4f0', -2.28, 0.6, 0);
    const lamps = new Parts().box(0.07, 0.14, 0.42, '#fff', -2.28, 0.83, 0.64).box(0.07, 0.14, 0.42, '#fff', -2.28, 0.83, -0.64).geometry();
    const pad = new THREE.PlaneGeometry(5.1, 2.4); pad.rotateX(-Math.PI / 2); pad.translate(0, 0.03, 0);
    const make = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const i = new THREE.InstancedMesh(g, m, MAX); i.frustumCulled = false; i.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(i); return i;
    };
    const paint = make(body, new THREE.MeshPhongMaterial({ shininess: 70, specular: '#555555' }));
    this.brake = make(lamps, new THREE.MeshBasicMaterial());
    this.sets = [paint, make(trim.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true })), this.brake, make(pad, blob())];
    const c = new THREE.Color(); for (let i = 0; i < MAX; i++) { paint.setColorAt(i, c.set('#fff')); this.brake.setColorAt(i, c); }
  }
  update(cars: TrafficCar[]) {
    const m = new THREE.Matrix4(), c = new THREE.Color(), n = Math.min(cars.length, MAX);
    for (let i = 0; i < n; i++) {
      const k = cars[i];
      m.makeRotationY(k.yaw !== undefined ? k.yaw + Math.PI / 2 : k.dir > 0 ? 0 : Math.PI).setPosition(k.x, 0, k.z);
      for (const s of this.sets) s.setMatrixAt(i, m);
      this.sets[0].setColorAt(i, c.set(COLORS[Math.floor(k.look * COLORS.length)]));
      this.brake.setColorAt(i, c.set(k.braking ? '#ff2a1a' : '#6d1712'));
    }
    for (const s of this.sets) { s.count = n; s.instanceMatrix.needsUpdate = true; }
    this.sets[0].instanceColor!.needsUpdate = this.brake.instanceColor!.needsUpdate = true;
  }
}

function blob() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, 14, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -24 });
}
