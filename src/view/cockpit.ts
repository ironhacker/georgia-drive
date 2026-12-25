import * as THREE from 'three';
import { MPH, Signal } from '../sim/layout';
import { canvasTexture, FONT, Parts } from './geo';

/** Driver's eye, in car space. US cars seat the driver on the left. */
export const EYE = new THREE.Vector3(-0.38, 1.22, 0.05);
export const RIM = 0.185; // steering wheel radius

interface Mirror { target: THREE.WebGLRenderTarget; camera: THREE.PerspectiveCamera }

export class Cockpit {
  group = new THREE.Group();
  /** Tilted frame the wheel spins in; hands are measured against it. */
  wheelFrame = new THREE.Group();
  wheel = new THREE.Group();
  /** Controller reminder on the center screen, shown in VR. */
  guide: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private guides: THREE.Texture[]; private rear: Mirror; private rearView = new THREE.Group();
  private mirrors: Mirror[] = []; private turn = 0;
  private ctx: CanvasRenderingContext2D; private tex: THREE.CanvasTexture; private shown = '';

  constructor() {
    const dark = '#2b2e33', mid = '#3c4046', tan = '#b59a78', paint = '#2f6f9f';
    const p = new Parts();
    p.box(1.62, 0.2, 0.42, dark, 0, 0.86, -0.86).box(1.6, 0.05, 0.62, mid, 0, 0.965, -1.02, -0.05).box(1.56, 0.3, 0.1, dark, 0, 0.66, -0.78);
    p.box(0.44, 0.13, 0.06, '#0c1013', -0.38, 1.0, -0.745, -0.25).box(0.48, 0.02, 0.17, mid, -0.38, 1.072, -0.77); // instrument hood
    p.box(0.26, 0.34, 0.95, dark, 0, 0.44, -0.2).box(0.24, 0.06, 0.4, tan, 0, 0.66, 0.15).box(0.06, 0.13, 0.05, '#17191c', 0, 0.67, -0.32); // console
    p.box(0.3, 0.17, 0.02, '#14171a', 0.0, 0.86, -0.645); // screen bezel
    for (const x of [-0.38, 0.38]) p.box(0.5, 0.14, 0.52, tan, x, 0.5, 0.18).box(0.5, 0.62, 0.13, tan, x, 0.82, 0.5, 0.2).box(0.26, 0.17, 0.09, tan, x, 1.24, 0.57, 0.1);
    p.box(1.3, 0.55, 0.14, tan, 0, 0.78, 1.35, 0.2).box(1.6, 0.1, 3, '#24262a', 0, 0.3, 0.3);
    for (const s of [-1, 1]) {
      p.box(0.08, 0.62, 2.7, dark, s * 0.83, 0.66, 0.45).box(0.13, 0.05, 1.5, tan, s * 0.78, 0.84, 0.1);
      p.box(0.07, 0.07, 0.98, mid, s * 0.73, 1.2, -0.82, -0.62); // windshield pillar
      p.box(0.06, 0.52, 0.13, mid, s * 0.72, 1.2, 0.48, -0.12).box(0.07, 0.07, 0.9, mid, s * 0.68, 1.2, 1.75, 0.66);
      p.box(0.1, 0.07, 2, mid, s * 0.64, 1.47, 0.45);
    }
    p.box(1.26, 0.05, 1.95, '#aaa8a2', 0, 1.5, 0.5).box(1.3, 0.07, 0.1, mid, 0, 1.47, -0.46);
    p.box(0.02, 0.09, 0.02, '#17191c', 0, 1.45, -0.485);
    const hood = new THREE.BoxGeometry(1.66, 0.07, 1.05, 8, 1, 6), hp = hood.attributes.position;
    for (let i = 0; i < hp.count; i++) { const z = -hp.getZ(i) / 1.05 + 0.5, x = hp.getX(i); hp.setY(i, hp.getY(i) - z * z * 0.13 - x * x * 0.07); }
    hood.computeVertexNormals(); p.add(hood, paint, 0, 0.95, -1.7);
    this.group.add(p.mesh());

    // Steering wheel
    const w = new Parts().add(new THREE.TorusGeometry(RIM, 0.0155, 10, 40), '#1a1c1f').add(new THREE.CylinderGeometry(0.06, 0.07, 0.035, 20), '#25282c', 0, 0, -0.01, Math.PI / 2);
    w.box(0.27, 0.032, 0.014, '#33373c', 0, 0, -0.008).box(0.034, 0.15, 0.014, '#33373c', 0, -0.1, -0.008).box(0.03, 0.012, 0.034, '#e2a33a', 0, 0.185, 0);
    this.wheel.add(w.mesh());
    this.wheelFrame.position.set(EYE.x, 0.86, -0.45); this.wheelFrame.rotation.x = -0.42; this.wheelFrame.add(this.wheel);
    this.group.add(this.wheelFrame);

    this.guides = [[['B', 'Leave']], [['Click stick', 'Reverse'], ['Hold stick', 'Park']]].map(extra => canvasTexture(560, 300, c => {
      c.fillStyle = '#0c1013'; c.fillRect(0, 0, 560, 300); c.textBaseline = 'middle';
      [['Thumbstick', 'Steer'], ['Right trigger', 'Gas'], ['Left trigger', 'Brake'], ['X  /  A', 'Signal'], ...extra].forEach(([k, t], i) => {
        c.font = `600 34px ${FONT}`; c.fillStyle = '#b9c8c0'; c.fillText(k, 28, (extra.length > 1 ? 32 : 40) + i * (extra.length > 1 ? 47 : 56)); c.font = `800 38px ${FONT}`; c.fillStyle = '#fff'; c.fillText(t, 340, (extra.length > 1 ? 32 : 40) + i * (extra.length > 1 ? 47 : 56));
      });
    }));
    this.guide = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.15), new THREE.MeshBasicMaterial({ map: this.guides[0] }));
    this.guide.position.set(0, 0.86, -0.633); this.group.add(this.guide);

    // Backup camera, shown on the same screen in reverse, with distance lines at about 1, 2 and 3 meters
    const target = new THREE.WebGLRenderTarget(512, 288, { samples: 2 }); target.texture.wrapS = THREE.RepeatWrapping; target.texture.repeat.x = -1; target.texture.offset.x = 1;
    const cam = new THREE.PerspectiveCamera(68, 0.28 / 0.158, 0.1, 600); cam.position.set(0, 0.95, 2.36); cam.rotation.set(-0.5, Math.PI, 0, 'YXZ'); this.group.add(cam); this.rear = { target, camera: cam };
    this.rearView.add(new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.158), new THREE.MeshBasicMaterial({ map: target.texture })));
    const project = (x: number, z: number) => { const a = 0.5, y = -0.95, up = y * Math.cos(a) + z * Math.sin(a), deep = z * Math.cos(a) - y * Math.sin(a), k = 0.079 / Math.tan((34 * Math.PI) / 180) / deep; return [x * k, up * k]; };
    [['#ff4b3a', 0.9], ['#ffc53d', 2], ['#4fd889', 3.2]].forEach(([color, z], i, all) => {
      const from = i ? (all[i - 1][1] as number) : 0.56, pts = [project(-0.95, from), project(-0.95, z as number), project(0.95, z as number), project(0.95, from)].map(q => new THREE.Vector3(q[0], q[1], 0.001));
      this.rearView.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: color as string })));
    });
    this.rearView.position.set(0, 0.86, -0.631); this.rearView.visible = false; this.group.add(this.rearView);

    // Instruments
    const c = document.createElement('canvas'); c.width = 512; c.height = 144; this.ctx = c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace;
    const dial = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.101), new THREE.MeshBasicMaterial({ map: this.tex }));
    dial.position.set(EYE.x, 1.013, -0.703); dial.rotation.x = -0.25; this.group.add(dial);

    const mirror = (w: number, h: number, px: number, x: number, y: number, z: number, face: number, fov: number, aim: number) => {
      const target = new THREE.WebGLRenderTarget(px, Math.round((px * h) / w), { samples: 2 });
      target.texture.wrapS = THREE.RepeatWrapping; target.texture.repeat.x = -1; target.texture.offset.x = 1;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: target.texture }));
      const shell = new Parts().box(w + 0.02, h + 0.02, 0.05, x ? paint : '#17191c', 0, 0, -0.027).mesh();
      const unit = new THREE.Group(); unit.position.set(x, y, z); unit.rotation.y = face; unit.add(m, shell); this.group.add(unit);
      const camera = new THREE.PerspectiveCamera(fov, w / h, 0.3, 600);
      camera.position.set(x * 1.05, y, z); camera.rotation.y = Math.PI + aim;
      this.group.add(camera); this.mirrors.push({ target, camera });
    };
    mirror(0.25, 0.068, 512, 0, 1.395, -0.458, -0.32, 13, 0);
    mirror(0.23, 0.15, 256, -1.0, 1.03, -0.578, 0.3, 24, -0.16);
    mirror(0.23, 0.15, 256, 1.0, 1.03, -0.578, -0.62, 24, 0.16);
  }

  /** Redraws one mirror per frame: enough for traffic, and a third of the cost. */
  renderMirror(renderer: THREE.WebGLRenderer, scene: THREE.Scene, hide: THREE.Object3D[], all = false) {
    const xr = renderer.xr.enabled, was = renderer.getRenderTarget(), vis = hide.map(o => o.visible);
    this.group.updateWorldMatrix(true, true);
    renderer.xr.enabled = false; hide.forEach(o => (o.visible = false)); this.group.visible = false;
    for (let i = 0; i < (all ? 3 : 1); i++) {
      const n = this.turn++, m = this.rearView.visible ? (n % 2 ? this.rear : this.mirrors[(n >> 1) % 3]) : this.mirrors[n % 3];
      m.camera.matrixWorldInverse.copy(m.camera.matrixWorld).invert();
      renderer.setRenderTarget(m.target); renderer.clear(); renderer.render(scene, m.camera);
    }
    renderer.setRenderTarget(was); renderer.xr.enabled = xr; hide.forEach((o, i) => (o.visible = vis[i])); this.group.visible = true;
  }

  update(speed: number, signal: Signal, blink: boolean, limit: number, gear: 'D' | 'R', parking: boolean) {
    this.rearView.visible = gear === 'R'; this.guide.material.map = this.guides[parking ? 1 : 0];
    const mph = Math.round(Math.abs(speed) / MPH), key = `${mph}${signal}${blink}${limit}${gear}`;
    if (key === this.shown) return;
    this.shown = key;
    const c = this.ctx; c.fillStyle = '#0c1013'; c.fillRect(0, 0, 512, 144);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = mph > limit + 2 ? '#ff9d5c' : '#f4f7f5'; c.font = `800 104px ${FONT}`; c.fillText(String(mph), 256, 68);
    c.fillStyle = '#9fb0a8'; c.font = `600 24px ${FONT}`; c.fillText('mph', 256, 128);
    c.fillStyle = gear === 'R' ? '#ffc53d' : '#9fb0a8'; c.font = `800 44px ${FONT}`; c.fillText(gear, 392, 112);
    for (const s of [-1, 1]) {
      c.fillStyle = blink && signal === (s < 0 ? 'left' : 'right') ? '#3ddc7c' : '#20282b'; c.beginPath();
      for (const [x, y] of [[0, 0], [34, -34], [34, -15], [66, -15], [66, 15], [34, 15], [34, 34]]) c.lineTo(256 + s * (218 - x), 64 + y);
      c.fill();
    }
    this.tex.needsUpdate = true;
  }
}
