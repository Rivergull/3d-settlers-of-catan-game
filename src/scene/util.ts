import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Small deterministic RNG for procedural decoration. */
export class Rand {
  constructor(private s: number) {}
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  pick<T>(arr: T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
}

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth 2D value noise in [-1, 1]. */
export function noise2(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

const tmpColor = new THREE.Color();

/**
 * Convert to non-indexed, add per-face vertex colors with subtle random variation
 * and an `aSway` attribute (0 unless given). Every builder funnels through here so
 * all procedural geometry shares one attribute layout and can be merged.
 */
export function paint(
  geom: THREE.BufferGeometry, color: THREE.ColorRepresentation, rand?: Rand, variation = 0.06,
  colorFn?: (cx: number, cy: number, cz: number) => THREE.ColorRepresentation | null,
): THREE.BufferGeometry {
  const g = geom.index ? geom.toNonIndexed() : geom;
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const pos = g.getAttribute('position');
  const cols = new Float32Array(pos.count * 3);
  const base = new THREE.Color(color);
  for (let i = 0; i < pos.count; i += 3) {
    let c = base;
    if (colorFn) {
      const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
      const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      const over = colorFn(cx, cy, cz);
      if (over !== null) c = tmpColor.set(over);
    }
    const k = rand ? 1 + (rand.next() * 2 - 1) * variation : 1;
    for (let j = 0; j < 3; j++) {
      cols[(i + j) * 3] = c.r * k;
      cols[(i + j) * 3 + 1] = c.g * k;
      cols[(i + j) * 3 + 2] = c.b * k;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  if (!g.getAttribute('aSway')) g.setAttribute('aSway', new THREE.BufferAttribute(new Float32Array(pos.count), 1));
  return g;
}

/** Set a sway weight per vertex from its local height (0 at y0 → max at y1). */
export function swayByHeight(g: THREE.BufferGeometry, y0: number, y1: number, max: number) {
  const pos = g.getAttribute('position');
  const sw = g.getAttribute('aSway') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) sw.setX(i, max * THREE.MathUtils.clamp((pos.getY(i) - y0) / (y1 - y0), 0, 1) ** 1.5);
  return g;
}

/** Jitter vertices by a hash of their (rounded) position so coincident vertices move together. */
export function jitter(geom: THREE.BufferGeometry, amount: number, seed: number, yScale = 1) {
  const pos = geom.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const kx = Math.round(x * 1000), ky = Math.round(y * 1000), kz = Math.round(z * 1000);
    pos.setXYZ(i,
      x + (hash2(kx, ky + kz * 7, seed) * 2 - 1) * amount,
      y + (hash2(ky, kz + kx * 3, seed + 1) * 2 - 1) * amount * yScale,
      z + (hash2(kz, kx + ky * 5, seed + 2) * 2 - 1) * amount);
  }
  return geom;
}

const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();
export function place(g: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, s: number | [number, number, number] = 1, rx = 0, rz = 0) {
  e.set(rx, ry, rz);
  q.setFromEuler(e);
  if (typeof s === 'number') s3.set(s, s, s); else s3.set(...s);
  m4.compose(v3.set(x, y, z), q, s3);
  g.applyMatrix4(m4);
  return g;
}

export function merge(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(geoms, false);
  if (!m) throw new Error('merge failed');
  m.computeVertexNormals();
  return m;
}

export function easeOutBounce(t: number): number {
  const n1 = 7.5625, d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
  if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
  return n1 * (t -= 2.625 / d1) * t + 0.984375;
}
export const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
export const easeOutBack = (t: number) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };

/** Frame-driven tweens; duration 0 completes synchronously ("Instant" speed). */
type TweenFn = (t: number) => void;
const active: { start: number; dur: number; fn: TweenFn; done: () => void }[] = [];
export function tween(dur: number, fn: TweenFn): Promise<void> {
  if (dur <= 0) { fn(1); return Promise.resolve(); }
  return new Promise((resolve) => active.push({ start: performance.now(), dur, fn, done: resolve }));
}
export function updateTweens(now: number) {
  for (let i = active.length - 1; i >= 0; i--) {
    const tw = active[i];
    const t = Math.min(1, (now - tw.start) / tw.dur);
    tw.fn(t);
    if (t >= 1) { active.splice(i, 1); tw.done(); }
  }
}
export const wait = (ms: number) => new Promise<void>((r) => (ms <= 0 ? r() : setTimeout(r, ms)));
