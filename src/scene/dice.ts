import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { TABLE_Y } from './layout';
import { easeOutBounce, tween } from './util';

// BoxGeometry material order: +x, -x, +y, -y, +z, -z. Opposite faces sum to 7.
const FACE_VALUES = [1, 6, 2, 5, 3, 4];
const FACE_NORMALS = [
  new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1),
];
const PIP_LAYOUT: Record<number, [number, number][]> = {
  1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

function faceTexture(v: number, frosty = false): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = frosty ? '#f4f8ff' : '#f6efe0';
  ctx.fillRect(0, 0, S, S);
  if (frosty) {
    // snow-dusted: icy vignette and sparkle flecks
    const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.2, S / 2, S / 2, S * 0.72);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(150,190,235,0.55)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 70; i++) { ctx.fillStyle = `rgba(255,255,255,${0.5 + ((i * 37) % 50) / 100})`; ctx.fillRect((i * 53) % S, (i * 97) % S, 2, 2); }
  }
  ctx.fillStyle = frosty ? (v === 1 ? '#0f6b3a' : '#b3102a') : v === 1 ? '#b3202a' : '#2a1f16';
  for (const [x, y] of PIP_LAYOUT[v]) {
    ctx.beginPath();
    ctx.arc(S / 2 + x * 32, S / 2 + y * 32, v === 1 ? 17 : 12, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class DiceTray {
  readonly group = new THREE.Group();
  private dice: THREE.Mesh[] = [];
  private readonly size = 0.36;
  private faceMats: THREE.MeshStandardMaterial[] = [];
  private felt!: THREE.MeshStandardMaterial;
  private festive = false;
  readonly center: THREE.Vector3;

  constructor(position: THREE.Vector3) {
    this.center = position.clone();
    this.group.position.copy(position);
    const wood = new THREE.MeshStandardMaterial({ color: '#5e3a20', roughness: 0.55, flatShading: true });
    const felt = new THREE.MeshStandardMaterial({ color: '#2f5e3a', roughness: 1 });
    this.felt = felt;
    const W = 2.0, D = 1.4, H = 0.16;
    const floor = new THREE.Mesh(new THREE.BoxGeometry(W, 0.04, D), felt);
    floor.position.y = 0.02;
    floor.receiveShadow = true;
    this.group.add(floor);
    for (const [x, z, w, d] of [[0, -D / 2, W + 0.12, 0.06], [0, D / 2, W + 0.12, 0.06], [-W / 2, 0, 0.06, D], [W / 2, 0, 0.06, D]]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), wood);
      wall.position.set(x, H / 2, z);
      wall.castShadow = wall.receiveShadow = true;
      this.group.add(wall);
    }
    const mats = FACE_VALUES.map((v) => new THREE.MeshStandardMaterial({ map: faceTexture(v), roughness: 0.35, envMapIntensity: 0.8 }));
    this.faceMats = mats;
    const geo = new RoundedBoxGeometry(this.size, this.size, this.size, 3, 0.05);
    for (let i = 0; i < 2; i++) {
      const d = new THREE.Mesh(geo, mats);
      d.castShadow = true;
      d.position.set(-0.4 + i * 0.8, 0.04 + this.size / 2, 0);
      this.dice.push(d);
      this.group.add(d);
    }
    this.setFaces([6, 6]);
  }

  /** Christmas theme: snow-dusted dice on red velvet. Old face textures are disposed. */
  setFestive(on: boolean) {
    if (on === this.festive) return;
    this.festive = on;
    this.faceMats.forEach((m, i) => { m.map?.dispose(); m.map = faceTexture(FACE_VALUES[i], on); m.roughness = on ? 0.5 : 0.35; m.needsUpdate = true; });
    this.felt.color.set(on ? '#8a1a2a' : '#2f5e3a');
  }

  private targetQuat(value: number, yaw: number): THREE.Quaternion {
    const n = FACE_NORMALS[FACE_VALUES.indexOf(value)];
    const q = new THREE.Quaternion().setFromUnitVectors(n, new THREE.Vector3(0, 1, 0));
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(q);
  }

  setFaces(values: [number, number]) {
    values.forEach((v, i) => this.dice[i].quaternion.copy(this.targetQuat(v, i * 0.4 - 0.2)));
  }

  /** Tumble both dice into the tray and settle on the given faces. onBounce fires per impact. */
  async roll(values: [number, number], duration: number, onBounce: () => void) {
    if (duration <= 0) { this.setFaces(values); return; }
    const rest = 0.04 + this.size / 2;
    const anims = this.dice.map((d, i) => {
      const startPos = new THREE.Vector3(-0.8 + i * 0.4 + Math.random() * 0.2, 1.6 + Math.random() * 0.4, -0.5 + Math.random() * 0.2);
      const endPos = new THREE.Vector3(-0.38 + i * 0.76 + (Math.random() - 0.5) * 0.2, rest, (Math.random() - 0.5) * 0.4);
      const startQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const spin = 14 + Math.random() * 8;
      const endQ = this.targetQuat(values[i], (Math.random() - 0.5) * 1.2);
      return { d, startPos, endPos, startQ, axis, spin, endQ };
    });
    let bounces = 0;
    const thresholds = [0.37, 0.73, 0.91];
    await tween(duration, (t) => {
      const b = easeOutBounce(t);
      while (bounces < thresholds.length && t >= thresholds[bounces]) { bounces++; onBounce(); }
      for (const a of anims) {
        a.d.position.lerpVectors(a.startPos, a.endPos, Math.min(1, t * 1.3));
        a.d.position.y = a.startPos.y + (a.endPos.y - a.startPos.y) * b;
        const spinQ = new THREE.Quaternion().setFromAxisAngle(a.axis, a.spin * t * (1 - t * 0.5)).multiply(a.startQ);
        a.d.quaternion.slerpQuaternions(spinQ, a.endQ, THREE.MathUtils.smoothstep(t, 0.45, 0.95));
      }
    });
  }
}

export const DICE_TRAY_POS = new THREE.Vector3(9.9, TABLE_Y, 3.6);
