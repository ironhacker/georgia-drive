import * as THREE from 'three';
import { LANE, Route, STOP_LINE } from '../sim/layout';
import { Bay, makeLot } from '../sim/lot';
import { Review } from '../sim/monitor';
import { RULES } from '../sim/rules';
import { carCorners } from '../sim/traffic';
import { VERSION } from '../update';
import { FONT } from './geo';

export interface Choices { lesson: 'stop' | 'park' | 'skills'; bay: Bay; skill: 'backing' | 'turnabout'; route: Route; guided: boolean; rain: boolean; easy: boolean }
export type Action = Route | Bay | 'stop' | 'park' | 'skills' | 'guided' | 'rain' | 'easy' | 'start' | 'menu' | 'update';
interface Hit { x: number; y: number; w: number; h: number; action: Action }
const W = 1400, H = 940, GREEN = '#00603e', DEEP = '#004a30', WHITE = '#ffffff', PALE = '#cfe6db', AMBER = '#ffc53d';

/** The menu and review board, drawn like a highway guide sign. One panel serves VR, mouse and touch. */
export class Panel {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private c: CanvasRenderingContext2D; private tex: THREE.CanvasTexture;
  private hits: Hit[] = []; private hover: Action | null = null; private redraw = () => {};

  constructor() {
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; this.c = canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.12, (1.12 * H) / W),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.mesh.renderOrder = 50;
  }
  at(uv: THREE.Vector2 | undefined): Action | null {
    if (!uv) return null;
    const x = uv.x * W, y = (1 - uv.y) * H;
    return this.hits.find(h => x > h.x && x < h.x + h.w && y > h.y && y < h.y + h.h)?.action ?? null;
  }
  setHover(a: Action | null) { if (a !== this.hover) { this.hover = a; this.redraw(); } }

  private text(t: string, x: number, y: number, size: number, color = WHITE, weight = 600, align: CanvasTextAlign = 'left') {
    this.c.font = `${weight} ${size}px ${FONT}`; this.c.fillStyle = color; this.c.textAlign = align; this.c.textBaseline = 'alphabetic'; this.c.fillText(t, x, y);
  }
  private wrap(t: string, x: number, y: number, size: number, width: number, color: string, maxLines = 2) {
    this.c.font = `600 ${size}px ${FONT}`;
    let line = '', n = 0;
    for (const word of t.split(' ')) {
      if (line && this.c.measureText(`${line} ${word}`).width > width && n < maxLines - 1) { this.text(line, x, y + n++ * size * 1.14, size, color); line = word; }
      else line = line ? `${line} ${word}` : word;
    }
    this.text(line, x, y + n * size * 1.14, size, color);
  }
  private sign() {
    const c = this.c; c.clearRect(0, 0, W, H); this.hits = [];
    c.fillStyle = GREEN; c.beginPath(); c.roundRect(0, 0, W, H, 54); c.fill();
    c.strokeStyle = WHITE; c.lineWidth = 9; c.beginPath(); c.roundRect(18, 18, W - 36, H - 36, 40); c.stroke();
  }
  private button(label: string, action: Action, x: number, y: number, w: number, h: number, on: boolean, main = false) {
    const c = this.c, hot = this.hover === action;
    c.fillStyle = main ? (hot ? '#ffd873' : AMBER) : on ? WHITE : hot ? '#0b7a53' : DEEP;
    c.beginPath(); c.roundRect(x, y, w, h, 20); c.fill();
    if (!main && !on) { c.strokeStyle = PALE; c.lineWidth = 3; c.stroke(); }
    this.text(label, x + w / 2, y + h / 2 + 15, 42, main ? '#1c1a10' : on ? DEEP : WHITE, 800, 'center');
    this.hits.push({ x, y, w, h, action });
  }

  menu(ch: Choices, hint: string, vr: boolean, update: 'none' | 'ready' | 'loading') {
    this.redraw = () => {
      this.sign();
      const park = ch.lesson === 'park', skills = ch.lesson === 'skills';
      this.text('Georgia Drive', 80, 126, 72, WHITE, 800);
      if (update !== 'none') this.button(update === 'ready' ? 'Update ready' : 'Updating…', 'update', 900, 58, 420, 86, false, true);
      this.text(`Version ${VERSION}`, 1320, 898, 26, PALE, 600, 'right');
      ([['Two-way stop', 'stop'], ['Parking', 'park'], ['Maneuvers', 'skills']] as const).forEach(([t, a], i) => this.button(t, a, 80 + i * 420, 164, 400, 92, ch.lesson === a));
      this.wrap(park ? 'Park in the green space, slowly and without touching anything. Take as many tries as you need. Shift into Park to finish.'
        : skills ? (ch.skill === 'backing' ? 'Back up 50 feet in a straight line, looking out the back window the whole way.' : 'Turn the car around in a narrow street: forward, back, forward.')
        : 'You have a stop sign. Traffic on Peach Orchard Rd does not stop. Stop, look, and pull out safely.', 80, 312, 36, 1230, PALE);
      const pick: [Action, string, boolean][] = park
        ? [['pullin', '1. Pull in', ch.bay === 'pullin'], ['backin', '2. Back in', ch.bay === 'backin'], ['parallel', '3. Parallel', ch.bay === 'parallel']]
        : skills ? [['backing', 'Straight-line backing', ch.skill === 'backing'], ['turnabout', 'Turnabout', ch.skill === 'turnabout']]
        : [['left', '←  Turn left', ch.route === 'left'], ['straight', '↑  Go straight', ch.route === 'straight'], ['right', 'Turn right  →', ch.route === 'right']];
      const wide = 1260 / pick.length;
      pick.forEach(([a, t, on], i) => this.button(t, a, 80 + i * wide, 396, wide - 20, 104, on));
      // Steering feel only matters when real hands turn the wheel
      const w = vr ? 400 : 610, gap = w + 20;
      this.button(ch.guided ? 'Coach: talking' : 'Coach: silent', 'guided', 80, 522, w, 92, ch.guided);
      this.button(ch.rain ? 'Weather: rain' : 'Weather: clear', 'rain', 80 + gap, 522, w, 92, ch.rain);
      if (vr) this.button(ch.easy ? 'Wheel: easy' : 'Wheel: realistic', 'easy', 80 + gap * 2, 522, w, 92, ch.easy);
      this.button('Start driving', 'start', 80, 650, 1240, 116, false, true);
      this.wrap(hint, 80, 822, 32, 1240, PALE);
      this.tex.needsUpdate = true;
    };
    this.redraw();
  }

  review(r: Review) {
    const skill = r.lot?.bay === 'backing' || r.lot?.bay === 'turnabout';
    this.redraw = () => {
      this.sign();
      const fixes = r.findings.filter(f => f.status === 'fix');
      const title = r.end === 'crash' ? 'That would be a crash' : r.end === 'offroad' ? (r.lot ? 'You left the practice area' : 'You left the road')
        : r.passed ? (skill ? 'Nicely done' : r.lot ? 'Parked perfectly' : 'Clean drive') : fixes.length ? `${fixes.length} ${fixes.length === 1 ? 'thing' : 'things'} to fix` : 'Safe, but a different route';
      this.text(title, 80, 128, 78, WHITE, 800);
      r.findings.forEach((f, i) => {
        const y = 196 + i * 100, rule = RULES[f.id], fix = f.status === 'fix', skip = f.status === 'skipped';
        this.c.fillStyle = fix ? AMBER : skip ? '#3f8468' : WHITE; this.c.beginPath(); this.c.arc(106, y - 2, 25, 0, 7); this.c.fill();
        this.text(fix ? '!' : skip ? '–' : '✓', 106, y + 11, 36, fix ? '#1c1a10' : DEEP, 800, 'center');
        this.text(rule.title, 150, y + 4, 36, fix ? AMBER : WHITE, 800);
        this.c.font = `800 36px ${FONT}`; const tw = this.c.measureText(rule.title).width;
        this.text(rule.cite + (rule.confirmed ? '' : ' *'), 168 + tw, y + 3, 23, PALE);
        this.wrap(f.detail, 150, y + 35, 25, 780, fix ? WHITE : PALE);
      });
      (r.lot ? this.lotMap : this.map).call(this, r, 960, 172, 360, 560);
      if (r.routeNote) this.wrap(r.routeNote, 80, 796, 25, 510, WHITE);
      this.button(skill ? 'Try again' : r.lot ? 'Park again' : 'Drive again', 'start', 960, 762, 360, 84, false, true);
      this.button('Change lesson', 'menu', 610, 762, 330, 84, false);
      this.text('* Summary only. Not yet checked against the official Georgia text.', 80, 892, 26, PALE);
      this.tex.needsUpdate = true;
    };
    this.redraw();
  }

  private pins(r: Review, x: number, y: number, w: number, h: number, X: (v: number) => number, Z: (v: number) => number) {
    const c = this.c;
    const used: [number, number][] = [];
    for (const f of r.findings) if (f.status === 'fix' && f.at) {
      let px = Math.min(x + w - 30, Math.max(x + 30, X(f.at[0]))); const py = Math.min(y + h - 30, Math.max(y + 30, Z(f.at[1])));
      while (used.some(u => Math.hypot(u[0] - px, u[1] - py) < 44)) px += px > x + w - 80 ? -140 : 46;
      used.push([px, py]); c.fillStyle = AMBER; c.beginPath(); c.arc(px, py, 21, 0, 7); c.fill(); this.text('!', px, py + 11, 32, '#1c1a10', 800, 'center');
    }
  }

  /** Plan view of the practice area, the path taken and where the car ended up. */
  private lotMap(r: Review, x: number, y: number, w: number, h: number) {
    const c = this.c, lot = makeLot(r.lot!.bay), q = lot.spot, s = 20, middle = lot.bay === 'backing' || lot.bay === 'turnabout' ? 0 : 3, X = (v: number) => x + w * (middle ? 0.42 : 0.5) + (v - middle) * s, Z = (v: number) => y + h * 0.5 + (v - 20) * s;
    const shape = (p: number[][], fill: string) => { c.fillStyle = fill; c.beginPath(); p.forEach(([a, b]) => c.lineTo(X(a), Z(b))); c.closePath(); c.fill(); };
    c.save(); c.beginPath(); c.roundRect(x, y, w, h, 24); c.clip(); c.fillStyle = '#7fa257'; c.fillRect(x, y, w, h);
    c.fillStyle = '#55585c'; c.fillRect(X(lot.minX), y, (lot.maxX - lot.minX) * s, h);
    shape([[q.minX, q.minZ], [q.maxX, q.minZ], [q.maxX, q.maxZ], [q.minX, q.maxZ]], '#1f9254'); c.strokeStyle = WHITE; c.lineWidth = 4; c.stroke();
    c.fillStyle = '#ff7a2f'; for (const k of lot.cones) c.fillRect(X(k[0]) - 4, Z(k[1]) - 4, 8, 8);
    for (const k of lot.cars) shape(carCorners(k), '#9aa2a7');
    shape(r.lot!.final, 'rgba(255,255,255,.92)');
    c.strokeStyle = '#7fd4ff'; c.lineWidth = 6; c.lineJoin = c.lineCap = 'round'; c.beginPath(); r.path.forEach(p => c.lineTo(X(p[0]), Z(p[1]))); c.stroke();
    this.pins(r, x, y, w, h, X, Z); c.restore();
  }

  /** Plan view of the drive with a numbered marker at each mistake. */
  private map(r: Review, x: number, y: number, w: number, h: number) {
    const c = this.c, s = 5, X = (v: number) => x + w / 2 + v * s, Z = (v: number) => y + h * 0.36 + v * s;
    c.save(); c.beginPath(); c.roundRect(x, y, w, h, 24); c.clip();
    c.fillStyle = '#7fa257'; c.fillRect(x, y, w, h); c.fillStyle = '#55585c';
    c.fillRect(X(-LANE), y, LANE * 2 * s, h); c.fillRect(x, Z(-LANE), w, LANE * 2 * s);
    c.fillStyle = '#f2b632'; c.fillRect(X(0) - 1.5, Z(STOP_LINE), 3, h); c.fillRect(X(0) - 1.5, y, 3, Z(-STOP_LINE) - y);
    c.fillRect(x, Z(0) - 1.5, w / 2 - LANE * s, 3); c.fillRect(X(LANE), Z(0) - 1.5, w, 3);
    c.fillStyle = WHITE; c.fillRect(X(0.2), Z(STOP_LINE - 0.6), 17, 4); c.fillRect(X(-LANE), Z(-STOP_LINE), 17, 4);
    c.strokeStyle = '#7fd4ff'; c.lineWidth = 8; c.lineJoin = c.lineCap = 'round'; c.beginPath(); r.path.forEach(p => c.lineTo(X(p[0]), Z(p[1]))); c.stroke();
    this.pins(r, x, y, w, h, X, Z);
    c.restore();
  }
}

/** Small strip on the dash that shows what the instructor is saying. */
export class Caption {
  mesh: THREE.Mesh; private c: CanvasRenderingContext2D; private tex: THREE.CanvasTexture; private last = '';
  constructor() {
    const k = document.createElement('canvas'); k.width = 1024; k.height = 220; this.c = k.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(k); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.107), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true }));
    this.mesh.position.set(0.2, 1.075, -0.86); this.mesh.rotation.set(-0.12, -0.35, 0);
  }
  set(t: string) {
    if (t === this.last) return;
    this.last = t; const c = this.c; c.clearRect(0, 0, 1024, 220); this.mesh.visible = !!t;
    c.fillStyle = GREEN; c.beginPath(); c.roundRect(0, 0, 1024, 220, 36); c.fill(); c.strokeStyle = WHITE; c.lineWidth = 6; c.beginPath(); c.roundRect(10, 10, 1004, 200, 28); c.stroke();
    c.fillStyle = WHITE; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `700 54px ${FONT}`;
    const lines: string[] = []; for (const w of t.split(' ')) { const l = lines[lines.length - 1]; if (l !== undefined && c.measureText(`${l} ${w}`).width < 940) lines[lines.length - 1] = `${l} ${w}`; else lines.push(w); }
    if (lines.length > 2) c.font = `700 46px ${FONT}`;
    lines.forEach((l, i) => c.fillText(l, 512, 114 + (i - (lines.length - 1) / 2) * 60)); this.tex.needsUpdate = true;
  }
}
