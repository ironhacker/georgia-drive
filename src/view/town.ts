import * as THREE from 'three';
import { LANE, STOP_LINE } from '../sim/layout';
import type { Lot } from '../sim/lot';
import { AISLE, SPOT_Z, LANE_HALF } from '../sim/lot';
import { canvasTexture, FONT, Parts } from './geo';

let seed = 11;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];

function speckle(base: string, dots: string[], n: number, size: number) {
  const t = canvasTexture(256, 256, c => {
    c.fillStyle = base; c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < n; i++) { c.fillStyle = pick(dots); c.fillRect(rand() * 256, rand() * 256, 1 + rand() * size, 1 + rand() * size); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class Town {
  group = new THREE.Group();
  private sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private sun = new THREE.DirectionalLight('#fff1d6', 2.9);
  private hemi = new THREE.HemisphereLight('#cfe6ff', '#8b8b78', 1.75);
  private road: THREE.MeshLambertMaterial;
  private street = new THREE.Group();
  /** Swaps the street for a parking area, or back again with null. Shadows need a refresh afterwards. */
  showLot: (lot: Lot | null) => void;
  private clouds: THREE.Mesh;
  private rain: THREE.LineSegments;
  private fog = new THREE.Fog('#d3e6f2', 90, 330);

  constructor(scene: THREE.Scene) {
    scene.add(this.group); scene.fog = this.fog;
    let g = this.group; // where the builders below put things

    this.sun.position.set(-60, 75, 70); this.sun.target.position.set(0, 0, 32);
    this.sun.castShadow = true;
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -80; cam.right = cam.top = 80; cam.near = 10; cam.far = 240;
    this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0008; this.sun.shadow.normalBias = 0.05;
    g.add(this.sun, this.sun.target, this.hemi);

    this.sky = new THREE.Mesh(new THREE.SphereGeometry(380, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() } },
      vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `uniform vec3 top, low; varying float h; void main(){ gl_FragColor = vec4(mix(low, top, pow(max(h,0.),.55)),1.);
        #include <colorspace_fragment>
      }`,
    }));
    this.sky.renderOrder = -10; g.add(this.sky);

    // Ground, roads and pavement are layered with polygon offset so they never flicker
    const flat = (w: number, d: number, x: number, z: number, m: THREE.Material) => {
      const p = new THREE.PlaneGeometry(w, d); p.rotateX(-Math.PI / 2);
      const uv = p.attributes.uv, pos = p.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + x) / 5, (pos.getZ(i) + z) / 5);
      const mesh = new THREE.Mesh(p, m); mesh.position.set(x, 0, z); mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix(); g.add(mesh);
      return mesh;
    };
    const layer = (n: number, o: THREE.MeshLambertMaterialParameters) =>
      new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n * 4, ...o });
    const grass = new THREE.MeshLambertMaterial({ map: speckle('#7fa257', ['#8db162', '#749650', '#98b96b', '#6d8f4b'], 2600, 5) });
    this.road = layer(2, { map: speckle('#6a6c70', ['#74767a', '#606266', '#7c7e81', '#585a5e'], 5200, 2) });
    const walk = layer(1, { map: speckle('#c9c4b8', ['#d2cdc2', '#bfbaae'], 1500, 3) });
    const white = layer(4, { color: '#f7f6f0' }), yellow = layer(4, { color: '#f2b632' });
    const lawn = flat(800, 800, 0, 0, grass);
    g.add(this.street); g = this.street;
    flat(LANE * 2 + 0.2, 260, 0, 0, this.road); flat(500, LANE * 2 + 0.2, 0, 0, this.road);
    const K = 7.1;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      flat(3.5, 3.5, sx * (LANE + 1.75), sz * (LANE + 1.75), this.road);
      const corner = new THREE.CircleGeometry(3.5, 20); corner.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(corner, layer(3, { map: walk.map })); m.position.set(sx * K, 0, sz * K); m.receiveShadow = true; g.add(m);
      flat(1.7, 122, sx * 5.6, sz * (K + 61), walk); flat(240, 1.7, sx * (K + 120), sz * 5.6, walk);
    }
    const curbs = new Parts();
    for (const s of [-1, 1]) for (const e of [-1, 1]) {
      curbs.box(0.18, 0.14, 122, '#d8d4ca', s * (LANE + 0.12), 0.05, e * (K + 61));
      curbs.box(240, 0.14, 0.18, '#d8d4ca', e * (K + 120), 0.05, s * (LANE + 0.12));
    }

    // Markings: double yellow center, stop lines, crosswalks
    for (const e of [-1, 1]) {
      for (const o of [-0.15, 0.15]) { flat(0.11, 120, o, e * (STOP_LINE + 60), yellow); flat(240, 0.11, e * 129, o, yellow); }
      flat(LANE - 0.3, 0.6, e * (LANE / 2 + 0.05), e * (STOP_LINE - 0.3), white);
      for (let i = -3; i <= 3; i++) flat(0.45, 2.6, i * 1.02, e * 6.4, white);
    }

    // Homes, set back so the view along the main road stays open
    const town = new Parts(), siding = ['#f3ead8', '#d9e3e4', '#e8d2b4', '#c7d3bd', '#efe9e2', '#b9c8d6', '#d98f6e'], roofs = ['#5b5550', '#7a4a3c', '#4c5a66', '#6b6256'];
    const house = (x: number, z: number, ry: number) => {
      const w = 9 + rand() * 4, d = 7 + rand() * 2, h = rand() > 0.55 ? 5.6 : 3.2, wall = pick(siding), roof = pick(roofs);
      const c = Math.cos(ry), s = Math.sin(ry);
      const put = (bw: number, bh: number, bd: number, col: string, lx: number, ly: number, lz: number, rx = 0) =>
        town.box(bw, bh, bd, col, x + lx * c + lz * s, ly, z - lx * s + lz * c, rx, ry, 0);
      put(w, h, d, wall, 0, h / 2, 0);
      const shape = new THREE.Shape([new THREE.Vector2(-d / 2 - 0.5, 0), new THREE.Vector2(d / 2 + 0.5, 0), new THREE.Vector2(0, 2.4)]);
      const r = new THREE.ExtrudeGeometry(shape, { depth: w + 0.8, bevelEnabled: false });
      r.translate(0, 0, -w / 2 - 0.4); r.rotateY(Math.PI / 2 + ry);
      town.add(r, roof, x, h, z);
      put(1.1, 2.1, 0.12, pick(['#8c3b2e', '#2f4f5f', '#4b5a3a']), 0, 1.05, d / 2 + 0.03);
      put(2.6, 0.16, 1.6, '#e9e4d8', 0, 0.08, d / 2 + 0.8); put(2.8, 0.14, 1.8, roof, 0, 2.55, d / 2 + 0.85);
      for (const px of [-1.2, 1.2]) put(0.12, 2.5, 0.12, '#fbf8f0', px, 1.25, d / 2 + 1.55);
      for (let fl = 0; fl * 2.7 + 2 < h; fl++) for (const wx of [-w * 0.32, w * 0.32]) {
        put(1.5, 1.4, 0.08, '#fbf8f0', wx, 1.65 + fl * 2.7, d / 2 + 0.02); put(1.25, 1.15, 0.1, '#5f7f92', wx, 1.65 + fl * 2.7, d / 2 + 0.03);
      }
      put(0.9, 1.8, 0.9, '#9a5a48', w * 0.28, h + 1.8, -0.8);
    };
    for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) for (const sz of [-1, 1]) house(sx * (17 + rand() * 3), sz * (32 + i * 17), -sx * Math.PI / 2);
    for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) for (const sz of [-1, 1]) house(sx * (52 + i * 24), sz * (19 + rand() * 4), sz > 0 ? Math.PI : 0);

    // Signs and poles
    const post = (x: number, z: number, h: number) => town.box(0.06, h, 0.06, '#8d9496', x, h / 2, z);
    const board = (w: number, h: number, x: number, y: number, z: number, ry: number, tex: THREE.Texture, geo?: THREE.BufferGeometry) => {
      const geom = geo ?? new THREE.PlaneGeometry(w, h);
      const f = new THREE.Mesh(geom, new THREE.MeshLambertMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.12 }));
      const back = new THREE.Mesh(geom, new THREE.MeshLambertMaterial({ color: '#a7adae' }));
      f.position.set(x + Math.sin(ry) * 0.045, y, z + Math.cos(ry) * 0.045); f.rotation.y = ry;
      back.position.set(x + Math.sin(ry) * 0.035, y, z + Math.cos(ry) * 0.035); back.rotation.y = ry + Math.PI;
      g.add(f, back);
    };
    const oct = new THREE.CircleGeometry(0.46, 8, Math.PI / 8);
    const stopTex = canvasTexture(512, 512, c => {
      c.fillStyle = '#fff'; c.fillRect(0, 0, 512, 512); c.translate(256, 256); c.fillStyle = '#b8172c'; c.beginPath();
      for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; c.lineTo(Math.cos(a) * 238, Math.sin(a) * 238); }
      c.fill(); c.fillStyle = '#fff'; c.font = `800 172px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('STOP', 0, 14);
    });
    const plate = (w: number, h: number, bg: string, ink: string, lines: [string, number, number][]) => canvasTexture(w, h, c => {
      c.fillStyle = bg; c.fillRect(0, 0, w, h); c.strokeStyle = ink; c.lineWidth = 8; c.strokeRect(12, 12, w - 24, h - 24);
      c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const [t, s, y] of lines) { c.font = `800 ${s}px ${FONT}`; c.fillText(t, w / 2, y); }
    });
    const cross = plate(512, 256, '#fff', '#111', [['CROSS TRAFFIC', 60, 92], ['DOES NOT STOP', 60, 172]]);
    const limit = (n: string) => plate(384, 480, '#fff', '#111', [['SPEED', 88, 92], ['LIMIT', 88, 182], [n, 210, 350]]);
    const street = (t: string) => plate(1024, 200, '#006b45', '#fff', [[t, 116, 110]]);
    const l30 = limit('30'), l35 = limit('35');
    for (const e of [1, -1]) {
      const ry = e > 0 ? 0 : Math.PI;
      post(e * 4.75, e * 10.4, 2.75); board(0, 0, e * 4.75, 2.45, e * 10.4, ry, stopTex, oct);
      board(0.7, 0.35, e * 4.75, 1.72, e * 10.4, ry, cross);
      post(e * 4.75, e * 78, 2.6); board(0.61, 0.76, e * 4.75, 2.2, e * 78, ry, l30);
      post(-e * 45, e * 4.75, 2.6); board(0.61, 0.76, -e * 45, 2.2, e * 4.75, -e * Math.PI / 2, l35);
      post(e * 30, e * 4.75, 2.6); board(0.61, 0.76, e * 30, 2.2, e * 4.75, -e * Math.PI / 2, l35);
      post(-e * 7.6, e * 7.6, 3.2);
      for (const f of [0, Math.PI]) { board(1.5, 0.29, -e * 7.6, 3.05, e * 7.6, f, street('Peach Orchard Rd')); board(1.3, 0.25, -e * 7.6, 2.74, e * 7.6, f + Math.PI / 2, street('Dogwood Ln')); }
    }
    for (let x = -210; x <= 210; x += 35) { // utility poles beside the main road
      if (Math.abs(x) < 20) continue;
      town.box(0.26, 9, 0.26, '#7a6048', x, 4.5, -8.6); town.box(0.14, 0.14, 2.2, '#7a6048', x, 8.3, -8.6);
    }
    for (const dz of [-9.5, -7.7]) town.box(420, 0.03, 0.03, '#3b3b3b', 0, 8.4, dz);
    for (let i = 0; i < 40; i++) { // fences and hedges between yards
      const sx = i % 2 ? 1 : -1, sz = i % 4 < 2 ? 1 : -1, z = sz * (40.5 + Math.floor(i / 4) * 8.5);
      if (rand() > 0.35) town.box(9, 0.9, 0.7, pick(['#5b8045', '#6c9150', '#547a48']), sx * 13.5, 0.45, z);
    }
    const homes = town.mesh(); homes.castShadow = true; g.add(homes, curbs.mesh());

    // Trees: instanced, kept out of the sight lines at the junction
    const spots: [number, number, number][] = [];
    const tree = (x: number, z: number) => { if (!(Math.abs(z) < 16 && Math.abs(x) < 60 && Math.abs(x) > 0) && Math.hypot(x, z) > 18) spots.push([x, z, 0.8 + rand() * 0.6]); };
    for (let z = 24; z < 135; z += 13) for (const s of [-1, 1]) for (const e of [-1, 1]) tree(s * (8.6 + rand()), e * (z + rand() * 5));
    for (let x = 64; x < 230; x += 15) for (const s of [-1, 1]) for (const e of [-1, 1]) tree(s * (x + rand() * 5), e * (10.5 + rand() * 2));
    for (let i = 0; i < 260; i++) { const a = rand() * 7, r = 45 + rand() * 190, x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.abs(x) > 31 && Math.abs(z) > 33) tree(x, z); }
    const plant = (spots: [number, number, number][]) => {
      const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.26, 3.2, 6), new THREE.MeshLambertMaterial({ color: '#7b5a42' }), spots.length);
      const crown = new Parts().add(new THREE.IcosahedronGeometry(1.9, 1), '#fff', 0, 4.3, 0).add(new THREE.IcosahedronGeometry(1.4, 1), '#e9f0d6', 0.9, 5.4, 0.5)
        .add(new THREE.IcosahedronGeometry(1.3, 1), '#dfe8cc', -1, 5, -0.5).geometry();
      const leaves = new THREE.InstancedMesh(crown, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), spots.length);
      const m4 = new THREE.Matrix4(), tint = new THREE.Color();
      spots.forEach(([x, z, s], i) => {
        m4.makeRotationY(rand() * 6).scale(new THREE.Vector3(s, s, s)).setPosition(x, 0, z); leaves.setMatrixAt(i, m4);
        leaves.setColorAt(i, tint.set(pick(['#6f9a48', '#7fa850', '#5f8a45', '#8db257', '#d9a0b4'])));
        m4.makeScale(s, s, s).setPosition(x, 1.6 * s, z); trunk.setMatrixAt(i, m4);
      });
      trunk.castShadow = leaves.castShadow = true; g.add(trunk, leaves);
    };
    plant(spots);

    let lotGroup: THREE.Group | null = null;
    this.showLot = lot => {
      if (lotGroup) {
        this.group.remove(lotGroup);
        lotGroup.traverse(o => {
          if (!(o instanceof THREE.Mesh)) return;
          o.geometry.dispose(); if (o instanceof THREE.InstancedMesh) o.dispose();
          if (o.material.map && o.material !== this.road && o.material !== walk) { o.material.map.dispose(); o.material.dispose(); }
        });
      }
      lotGroup = null; this.street.visible = !lot; lawn.position.y = lot ? -0.03 : 0; lawn.updateMatrix(); if (!lot) return;
      this.group.add((g = lotGroup = new THREE.Group())); seed = 23;
      const { minX, maxX, spot: s } = lot, z = SPOT_Z, mid = (minX + maxX) / 2, parallel = lot.bay === 'parallel', p = new Parts(), trees: [number, number, number][] = [];
      flat(maxX - minX + 0.2, 90, mid, z, this.road);
      for (const e of [-1, 1]) {
        const x = e < 0 ? minX : maxX;
        p.box(0.18, 0.15, 90, '#d8d4ca', x + e * 0.12, 0.06, z); flat(2.4, 90, x + e * 1.4, z, walk);
        for (let k = -4; k <= 4; k++) trees.push([x + e * (4.6 + rand()), z + k * 10.5 + rand() * 3, 0.75 + rand() * 0.4]);
        for (const k of [-27, 0, 27]) p.box(0.14, 6, 0.14, '#4d5659', x + e * 1.9, 3, z + k + 5).box(1.5, 0.1, 0.3, '#4d5659', x + e * 1.3, 6, z + k + 5);
      }
      if (parallel) {
        flat(0.12, 90, 0, z, yellow);
        for (const e of [-1, 1]) for (const k of [-17, -10.5, -3.35, 3.35, 10.5, 17]) { const x = e > 0 ? (s.minX + s.maxX) / 2 : -AISLE - 1.3; flat(e > 0 ? 2.9 : 2.4, 0.1, x, z + k, white); flat(0.1, 1.2, e * AISLE, z + k, white); }
      } else if (lot.bay === 'turnabout') {
        for (let k = -15; k < 15; k++) flat(0.12, 1.5, 0, z + k * 3 + 1.5, yellow);
      } else if (lot.bay === 'backing') {
        const top = lot.start.z - 5, long = s.maxZ - top;
        for (const e of [-1, 1]) flat(0.12, long, e * (LANE_HALF + 0.06), top + long / 2, white);
        flat(s.maxX - s.minX, 0.12, 0, s.maxZ, white);
        for (const [x, zz] of lot.cones) p.box(0.42, 0.04, 0.42, '#d9541e', x, 0.02, zz).add(new THREE.ConeGeometry(0.15, 0.7, 10), '#ff6a24', x, 0.37, zz).add(new THREE.CylinderGeometry(0.075, 0.1, 0.12, 10), '#ffffff', x, 0.42, zz);
      } else for (const e of [-1, 1]) for (let k = -6; k <= 7; k++) flat(5.5, 0.1, e * (AISLE + 2.75), z + (k - 0.5) * 2.9, white);
      // The target space
      const paint = canvasTexture(256, 256, c => { c.fillStyle = 'rgba(34,150,84,.72)'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#fff'; c.font = `800 170px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('P', 128, 140); });
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(s.maxX - s.minX - 0.1, s.maxZ - s.minZ - 0.1).rotateX(-Math.PI / 2), layer(3, { map: paint, transparent: true }));
      if (lot.bay === 'turnabout' || lot.bay === 'backing') pad.rotation.y = Math.PI; // read by a driver facing back
      pad.position.set((s.minX + s.maxX) / 2, 0, z); g.add(pad);
      // Shops around the edge
      const shop = (x: number, zz: number, w: number, ry: number, name: string) => {
        const c = Math.cos(ry), q = Math.sin(ry), put = (bw: number, bh: number, bd: number, col: string, lx: number, ly: number, lz: number, rx = 0) => p.add(new THREE.BoxGeometry(bw, bh, bd).rotateX(rx), col, x + lx * c + lz * q, ly, zz - lx * q + lz * c, 0, ry);
        put(w, 5, 9, pick(siding), 0, 2.5, 0); put(w + 0.4, 0.5, 9.4, pick(roofs), 0, 5.2, 0); put(w - 1, 2.5, 0.1, '#5f7f92', 0, 1.6, 4.52); put(1.6, 2.6, 0.14, '#2f3b42', w * 0.2, 1.3, 4.54);
        put(w - 0.6, 0.12, 1.7, pick(['#b8432f', '#2f6f4f', '#2f5f8f', '#d9a441']), 0, 3.15, 5.2, 0.3);
        board(w * 0.62, w * 0.1, x + q * 4.55, 4.3, zz + c * 4.55, ry, plate(1024, 165, '#fff', '#2b2e33', [[name, 104, 92]]));
      };
      ['Peach Market', 'Books & Tea', 'Magnolia Bakery', 'Hardware'].forEach((n, i) => shop(maxX + 13, z - 33 + i * 20, 17, -Math.PI / 2, n));
      ['Laundry', 'Pine Pharmacy', 'Bike Repair', 'Diner'].forEach((n, i) => shop(minX - 13, z - 33 + i * 20, 17, Math.PI / 2, n));
      shop(mid, z - 54, 24, 0, 'Dogwood Grocery');
      for (let i = 0; i < 90; i++) { const a = rand() * 7, d = 75 + rand() * 120; trees.push([Math.cos(a) * d, z + Math.sin(a) * d, 0.8 + rand() * 0.6]); }
      const built = p.mesh(); built.castShadow = built.receiveShadow = true; g.add(built); plant(trees);
    };
    g = this.group;

    const puffs = new Parts();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + rand() * 0.3, y = 75 + rand() * 60;
      for (let k = 0; k < 5; k++) { const q = new THREE.IcosahedronGeometry(9 + rand() * 9, 1); q.scale(1.5, 0.5, 1); puffs.add(q, '#fff', Math.cos(a) * 270 + (rand() - 0.5) * 50, y + rand() * 7, Math.sin(a) * 270 + (rand() - 0.5) * 50); }
    }
    this.clouds = puffs.mesh(new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false, transparent: true, opacity: 0.82 })); g.add(this.clouds);

    const drops = new Float32Array(900 * 6);
    for (let i = 0; i < 900; i++) { const x = (rand() - 0.5) * 34, y = rand() * 14, z = (rand() - 0.5) * 34; drops.set([x, y, z, x + 0.02, y + 0.55, z], i * 6); }
    this.rain = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(drops, 3)),
      new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 } },
        // Drops inside the cabin are discarded
        vertexShader: `uniform float t; varying float keep; void main(){ vec3 p = position; float top = p.y - mod(t*11.,14.); p.y = top < -1. ? top + 14. : top;
          keep = (abs(p.x) < 1.1 && abs(p.z) < 2.4) ? 0. : 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.); }`,
        fragmentShader: 'varying float keep; void main(){ if(keep < .99) discard; gl_FragColor = vec4(.86,.91,.95,.38); }' }));
    this.rain.frustumCulled = false; g.add(this.rain);
    this.weather(false);
  }

  weather(rain: boolean) {
    const u = this.sky.material.uniforms;
    u.top.value.set(rain ? '#7d8c99' : '#3f8fd6'); u.low.value.set(rain ? '#b7c1c8' : '#d3e6f2');
    this.fog.color.set(rain ? '#b7c1c8' : '#d3e6f2'); this.fog.near = rain ? 40 : 90; this.fog.far = rain ? 230 : 330;
    this.sun.intensity = rain ? 0.5 : 2.9; this.hemi.intensity = rain ? 2.1 : 1.75;
    this.road.color.set(rain ? '#a9b2ba' : '#ffffff'); this.clouds.visible = !rain; this.rain.visible = rain;
  }
  update(time: number, x: number, z: number, yaw: number) {
    this.sky.position.set(x, 0, z); this.rain.position.set(x, 0, z); this.rain.rotation.y = yaw;
    (this.rain.material as THREE.ShaderMaterial).uniforms.t.value = time;
  }
}
