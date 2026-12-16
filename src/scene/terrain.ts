import * as THREE from 'three';
import type { Terrain } from '../engine';
import { HEX_R, TILE_R, TILE_TOP, hexNormPointy } from './layout';
import { isXmas } from './theme';
import { Rand, jitter, noise2, paint, place, swayByHeight } from './util';

export interface TileBuild {
  geoms: THREE.BufferGeometry[];      // vertex-coloured, local to the hex centre
  crystals: THREE.BufferGeometry[];   // metallic ore veins
  windmills: { x: number; y: number; z: number; ry: number }[];
  gold?: THREE.BufferGeometry[];      // polished gold (nuggets, sluice glints)
}

type HeightFn = (x: number, z: number) => number;
type ColorFn = (x: number, y: number, z: number, h: number) => THREE.ColorRepresentation;

/** Falloff keeping tile borders at height 0 and the token plaza flat. */
function shape(x: number, z: number): number {
  const n = hexNormPointy(x / TILE_R, z / TILE_R);
  const edge = 1 - THREE.MathUtils.smoothstep(n, 0.72, 0.97);
  const r = Math.hypot(x, z);
  const plaza = THREE.MathUtils.smoothstep(r, 0.3, 0.46);
  return edge * plaza;
}

function corners(): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    out.push(new THREE.Vector2(Math.sin(a) * TILE_R, -Math.cos(a) * TILE_R));
  }
  return out;
}

/** Subdivided hex top surface (6 barycentric sectors) with a sculpted height field. */
function surface(h: HeightFn, color: ColorFn, rand: Rand, n = 8): THREE.BufferGeometry {
  const cs = corners();
  const pos: number[] = [];
  const pt = (A: THREE.Vector2, B: THREE.Vector2, a: number, b: number) => {
    const x = A.x * (a / n) + B.x * (b / n), z = A.y * (a / n) + B.y * (b / n);
    const hh = h(x, z) * shape(x, z);
    return [x, TILE_TOP + hh, z];
  };
  for (let i = 0; i < 6; i++) {
    const A = cs[i], B = cs[(i + 1) % 6];
    for (let a = 0; a < n; a++) {
      for (let b = 0; a + b < n; b++) {
        const tris = [[pt(A, B, a, b), pt(A, B, a + 1, b), pt(A, B, a, b + 1)]];
        if (a + b + 2 <= n) tris.push([pt(A, B, a + 1, b), pt(A, B, a + 1, b + 1), pt(A, B, a, b + 1)]);
        for (const [p0, p1, p2] of tris) {
          // ensure upward winding
          const ux = p1[0] - p0[0], uz = p1[2] - p0[2], vx = p2[0] - p0[0], vz = p2[2] - p0[2];
          const ny = uz * vx - ux * vz;
          if (ny >= 0) pos.push(...p0, ...p1, ...p2); else pos.push(...p0, ...p2, ...p1);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return paint(g, '#fff', rand, 0.05, (cx, cy, cz) => color(cx, cy, cz, cy - TILE_TOP));
}

/** Warm sand plinth colours (top chamfer → lower skirt), matching the island beach. */
const SAND = { bevel: '#ead6a4', skirt: '#e2c890' };
const SNOW_PLINTH = { bevel: '#f6faff', skirt: '#e6eef8' };

/**
 * The tile's plinth: a 45° sand chamfer from the tile's top edge out to the full hex outline
 * (so neighbouring tiles meet in a shallow, lit sand groove instead of a dark trench), then a
 * sand skirt dropping below the beach so coast tiles blend straight into the island.
 */
function slab(rand: Rand, xmas: boolean): THREE.BufferGeometry[] {
  const c = xmas ? SNOW_PLINTH : SAND;
  const bevelH = 0.03, bottom = -0.08;
  const bevel = new THREE.CylinderGeometry(TILE_R, HEX_R, bevelH, 6, 1, true);
  place(bevel, 0, TILE_TOP - bevelH / 2, 0);
  const skirtTop = TILE_TOP - bevelH;
  const skirt = new THREE.CylinderGeometry(HEX_R, HEX_R + 0.02, skirtTop - bottom, 6, 1, true);
  place(skirt, 0, (skirtTop + bottom) / 2, 0);
  return [paint(bevel, c.bevel, rand, 0.03), paint(skirt, c.skirt, rand, 0.04)];
}

/** Rejection-sample decoration spots inside the hex, away from the token plaza. */
function spots(rand: Rand, count: number, minDist: number, rMin = 0.44, maxNorm = 0.8): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  for (let tries = 0; tries < count * 40 && out.length < count; tries++) {
    const x = rand.range(-0.9, 0.9), z = rand.range(-0.9, 0.9);
    if (hexNormPointy(x, z) > maxNorm || Math.hypot(x, z) < rMin) continue;
    if (out.some((p) => Math.hypot(p.x - x, p.y - z) < minDist)) continue;
    out.push(new THREE.Vector2(x, z));
  }
  return out;
}

const groundAt = (h: HeightFn) => (x: number, z: number) => TILE_TOP + h(x, z) * shape(x, z);
const pickCol = (rand: Rand, cols: string[]) => cols[Math.floor(rand.next() * cols.length)];

// ─────────────────────────────── props ───────────────────────────────

function pine(rand: Rand, s: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  out.push(paint(place(new THREE.CylinderGeometry(0.018 * s, 0.026 * s, 0.09 * s, 5), 0, 0.045 * s, 0), '#6b4a2b', rand));
  const greens = ['#2f5d2a', '#386b30', '#2a5233', '#40743a', '#335f2c'];
  const tint = pickCol(rand, greens);
  for (let i = 0; i < 3; i++) {
    const r = (0.13 - i * 0.033) * s, h = (0.16 - i * 0.015) * s;
    const cone = jitter(new THREE.ConeGeometry(r, h, 7, 1), 0.006 * s, Math.floor(rand.next() * 1e6));
    place(cone, 0, (0.07 + i * 0.075) * s + h / 2, 0, rand.next() * 6);
    const g = paint(cone, tint, rand, 0.1);
    swayByHeight(g, 0.1 * s, 0.38 * s, 0.35);
    out.push(g);
  }
  return out;
}

function sheep(rand: Rand, black = false): THREE.BufferGeometry[] {
  const wool = black ? '#3a3633' : '#f3efe6';
  const dark = '#2b2724';
  const body = jitter(new THREE.IcosahedronGeometry(0.05, 1), 0.006, Math.floor(rand.next() * 1e6));
  place(body, 0, 0.065, 0, 0, [1.4, 0.95, 1.0]);
  const head = place(new THREE.BoxGeometry(0.038, 0.04, 0.034), 0.075, 0.08, 0, 0, 1, 0, -0.35);
  const ears = place(new THREE.BoxGeometry(0.012, 0.01, 0.06), 0.068, 0.095, 0, 0, 1);
  const legs = [[-0.035, -0.022], [-0.035, 0.022], [0.035, -0.022], [0.035, 0.022]].map(([x, z]) =>
    paint(place(new THREE.BoxGeometry(0.013, 0.04, 0.013), x, 0.02, z), dark, rand));
  return [paint(body, wool, rand, 0.05), paint(head, dark, rand), paint(ears, dark, rand), ...legs];
}

function fence(rand: Rand, x0: number, z0: number, x1: number, z1: number, gy: (x: number, z: number) => number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const len = Math.hypot(x1 - x0, z1 - z0);
  const posts = Math.max(2, Math.round(len / 0.11) + 1);
  const ang = Math.atan2(x1 - x0, z1 - z0);
  const wood = '#8a6239';
  for (let i = 0; i < posts; i++) {
    const t = i / (posts - 1);
    const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    out.push(paint(place(new THREE.BoxGeometry(0.014, 0.06, 0.014), x, gy(x, z) + 0.03, z, ang), wood, rand));
  }
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, my = (gy(x0, z0) + gy(x1, z1)) / 2;
  for (const yy of [0.025, 0.048]) out.push(paint(place(new THREE.BoxGeometry(0.008, 0.009, len), mx, my + yy, mz, ang), '#9b7044', rand));
  return out;
}

function rock(rand: Rand, r: number, col: string): THREE.BufferGeometry {
  const g = jitter(new THREE.DodecahedronGeometry(r, 0), r * 0.25, Math.floor(rand.next() * 1e6));
  return paint(place(g, 0, r * 0.5, 0, rand.next() * 6, [1, rand.range(0.6, 0.9), 1]), col, rand, 0.1);
}

// ─────────────────────────────── tiles ───────────────────────────────

function forest(rand: Rand, seed: number): TileBuild {
  const h: HeightFn = (x, z) => 0.035 * noise2(x * 3, z * 3, seed) + 0.015 * noise2(x * 8, z * 8, seed + 3);
  const gy = groundAt(h);
  const geoms = [surface(h, (x, _y, z, hh) => (noise2(x * 5, z * 5, seed + 9) > 0.15 ? '#5f8f3e' : hh > 0.02 ? '#6c9a45' : '#4f7d36'), rand)];
  for (const p of spots(rand, 13, 0.17)) {
    const s = rand.range(0.85, 1.45);
    for (const g of pine(rand, s)) geoms.push(place(g, p.x, gy(p.x, p.y) - 0.005, p.y));
  }
  for (const p of spots(rand, 3, 0.2, 0.46, 0.7)) {
    const stump = paint(place(new THREE.CylinderGeometry(0.024, 0.03, 0.035, 6), p.x, gy(p.x, p.y) + 0.017, p.y), '#7a5530', rand,
      0.05, (_x, y) => (y > gy(p.x, p.y) + 0.03 ? '#c9a46a' : null));
    geoms.push(stump);
  }
  for (const p of spots(rand, 4, 0.15, 0.45, 0.85)) geoms.push(place(rock(rand, 0.025, '#7d8077'), p.x, gy(p.x, p.y) - 0.005, p.y));
  return { geoms, crystals: [], windmills: [] };
}

function mountains(rand: Rand, seed: number): TileBuild {
  const h: HeightFn = (x, z) => 0.05 * noise2(x * 3.5, z * 3.5, seed) + 0.02 * noise2(x * 9, z * 9, seed + 1);
  const gy = groundAt(h);
  const geoms = [surface(h, (x, _y, z) => (noise2(x * 6, z * 6, seed + 5) > 0 ? '#8a8a86' : '#76746f'), rand)];
  const crystals: THREE.BufferGeometry[] = [];
  const a0 = rand.next() * Math.PI * 2;
  const peaks = [
    { d: 0.6, a: a0, r: 0.32, ht: 0.66 },
    { d: 0.62, a: a0 + 2.2, r: 0.26, ht: 0.48 },
    { d: 0.6, a: a0 - 2.0, r: 0.23, ht: 0.4 },
  ];
  for (const pk of peaks) {
    const x = Math.sin(pk.a) * pk.d, z = Math.cos(pk.a) * pk.d;
    const cone = jitter(new THREE.ConeGeometry(pk.r, pk.ht, 6, 3), 0.045, Math.floor(rand.next() * 1e6), 0.6);
    const snowLine = pk.ht * (0.12 + rand.next() * 0.1);
    const g = paint(cone, '#80838c', rand, 0.1, (_cx, cy) => {
      if (cy > snowLine) return rand.next() > 0.15 ? '#f3f5f8' : '#dfe6ee';
      if (rand.next() < 0.12) return '#5b6170';
      return rand.next() > 0.5 ? '#7b7f88' : '#8f939b';
    });
    geoms.push(place(g, x, gy(x, z) + pk.ht / 2 - 0.03, z, rand.next() * 6));
    // mineral veins at the foot of each peak
    for (let i = 0; i < 2; i++) {
      const ca = rand.next() * Math.PI * 2, cd = pk.r * 0.95;
      const cx = x + Math.sin(ca) * cd, cz = z + Math.cos(ca) * cd;
      if (Math.hypot(cx, cz) < 0.4 || hexNormPointy(cx, cz) > 0.88) continue;
      for (let k = 0; k < 3; k++) {
        const c = new THREE.OctahedronGeometry(0.026, 0);
        place(c, cx + rand.range(-0.03, 0.03), gy(cx, cz) + 0.03, cz + rand.range(-0.03, 0.03), rand.next() * 6, [1, rand.range(1.8, 2.8), 1], rand.range(-0.4, 0.4), rand.range(-0.4, 0.4));
        crystals.push(paint(c, rand.next() > 0.5 ? '#8fb7ff' : '#c39bff', rand, 0.1));
      }
    }
  }
  for (const p of spots(rand, 7, 0.12, 0.42, 0.88)) geoms.push(place(rock(rand, rand.range(0.03, 0.06), '#8b8a85'), p.x, gy(p.x, p.y) - 0.01, p.y));
  return { geoms, crystals, windmills: [] };
}

function hills(rand: Rand, seed: number): TileBuild {
  const h: HeightFn = (x, z) => 0.04 * noise2(x * 3, z * 3, seed) + 0.01 * noise2(x * 10, z * 10, seed + 2);
  const gy = groundAt(h);
  const geoms = [surface(h, (x, _y, z, hh) => (hh > 0.02 ? '#c97a4e' : noise2(x * 6, z * 6, seed) > 0 ? '#b8663d' : '#a95a35'), rand)];
  const tones = ['#c0683f', '#a9532f', '#d27d4f', '#b45c36'];
  for (const p of spots(rand, 2, 0.6, 0.55, 0.62)) {
    const ry = rand.next() * Math.PI;
    let y = gy(p.x, p.y) - 0.01;
    const radii = [0.27, 0.2, 0.13, 0.07];
    radii.forEach((r, i) => {
      const t = jitter(new THREE.CylinderGeometry(r, r * 1.08, 0.065, 9, 1), 0.01, Math.floor(rand.next() * 1e6), 0.2);
      geoms.push(place(paint(t, tones[i % tones.length], rand, 0.06), p.x + i * 0.015, y + 0.032, p.y, ry, [1.45, 1, 1]));
      y += 0.06;
    });
  }
  // quarry ledges + brick stacks
  for (const p of spots(rand, 2, 0.3, 0.45, 0.82)) {
    const ry = rand.next() * 6, g0 = gy(p.x, p.y);
    geoms.push(paint(place(new THREE.BoxGeometry(0.16, 0.05, 0.1), p.x, g0 + 0.025, p.y, ry), '#8e4428', rand));
    geoms.push(paint(place(new THREE.BoxGeometry(0.1, 0.09, 0.07), p.x - Math.cos(ry) * 0.04, g0 + 0.045, p.y + Math.sin(ry) * 0.04, ry), '#7b3a22', rand));
    for (let i = 0; i < 5; i++) {
      const bx = p.x + Math.cos(ry) * 0.1 + (i % 2) * 0.03, bz = p.y - Math.sin(ry) * 0.1;
      geoms.push(paint(place(new THREE.BoxGeometry(0.028, 0.014, 0.014), bx, g0 + 0.008 + Math.floor(i / 2) * 0.015, bz, ry), '#a33d24', rand, 0.1));
    }
  }
  for (const p of spots(rand, 5, 0.14, 0.44, 0.85)) {
    const m = jitter(new THREE.DodecahedronGeometry(0.06, 0), 0.01, Math.floor(rand.next() * 1e6));
    geoms.push(paint(place(m, p.x, gy(p.x, p.y), p.y, rand.next() * 6, [1.2, 0.5, 1]), pickCol(rand, tones), rand));
  }
  for (const p of spots(rand, 3, 0.14, 0.5, 0.85)) {
    geoms.push(paint(place(jitter(new THREE.IcosahedronGeometry(0.035, 0), 0.006, Math.floor(rand.next() * 1e6)), p.x, gy(p.x, p.y) + 0.02, p.y), '#5c7a35', rand));
  }
  return { geoms, crystals: [], windmills: [] };
}

function fields(rand: Rand, seed: number): TileBuild {
  const h: HeightFn = (x, z) => 0.012 * noise2(x * 3, z * 3, seed);
  const gy = groundAt(h);
  const geoms = [surface(h, (x, _y, z) => (noise2(x * 4, z * 4, seed) > 0 ? '#c9a447' : '#b89a45'), rand)];
  const fieldAng = rand.next() * Math.PI;
  const plotCols = ['#e3b84a', '#d9a93c', '#ecc55a', '#b8b04a'];
  const plots = spots(rand, 7, 0.27, 0.47, 0.72);
  const windIdx = Math.floor(rand.next() * plots.length);
  const windmills: TileBuild['windmills'] = [];
  plots.forEach((p, idx) => {
    const g0 = gy(p.x, p.y);
    const step = (idx % 3) * 0.012;
    if (idx === windIdx) {
      // windmill on a little knoll
      geoms.push(paint(place(new THREE.CylinderGeometry(0.1, 0.13, 0.03, 8), p.x, g0 + 0.015, p.y), '#7aa04a', rand));
      const tower = new THREE.CylinderGeometry(0.038, 0.06, 0.26, 6);
      geoms.push(paint(place(tower, p.x, g0 + 0.16, p.y), '#efe6d2', rand, 0.04));
      geoms.push(paint(place(new THREE.ConeGeometry(0.058, 0.08, 6), p.x, g0 + 0.33, p.y), '#9c3b2b', rand));
      geoms.push(paint(place(new THREE.BoxGeometry(0.022, 0.04, 0.01), p.x + Math.sin(fieldAng) * 0.055, g0 + 0.05, p.y + Math.cos(fieldAng) * 0.055, fieldAng), '#5a3a22', rand));
      windmills.push({ x: p.x + Math.sin(fieldAng) * 0.05, y: g0 + 0.26, z: p.y + Math.cos(fieldAng) * 0.05, ry: fieldAng });
      return;
    }
    const ry = fieldAng + rand.range(-0.15, 0.15);
    const col = plotCols[idx % plotCols.length];
    geoms.push(paint(place(new THREE.BoxGeometry(0.22, 0.03, 0.17), p.x, g0 + 0.015 + step, p.y, ry), col, rand, 0.04));
    if (col === '#b8b04a') return; // young green plot, no sheaves
    // rows of swaying wheat tufts
    for (let rx = -1; rx <= 1; rx++) {
      for (let rz = -1; rz <= 1; rz += 2) {
        const lx = rx * 0.07, lz = rz * 0.045;
        const wx = p.x + Math.cos(ry) * lx + Math.sin(ry) * lz, wz = p.y - Math.sin(ry) * lx + Math.cos(ry) * lz;
        for (let k = 0; k < 4; k++) {
          const c = new THREE.ConeGeometry(0.014, rand.range(0.09, 0.12), 4);
          const tuft = place(c, wx + rand.range(-0.02, 0.02), g0 + 0.03 + step + 0.05, wz + rand.range(-0.02, 0.02), rand.next() * 6, 1, rand.range(-0.2, 0.2), rand.range(-0.2, 0.2));
          const g = paint(tuft, rand.next() > 0.5 ? '#f0cc5a' : '#e2b443', rand, 0.06);
          swayByHeight(g, g0 + step + 0.03, g0 + step + 0.14, 1);
          geoms.push(g);
        }
      }
    }
  });
  const p = spots(rand, 1, 0.1, 0.5, 0.75)[0];
  if (p) geoms.push(...fence(rand, p.x - 0.15, p.y, p.x + 0.15, p.y + 0.08, gy));
  return { geoms, crystals: [], windmills };
}

function pasture(rand: Rand, seed: number): TileBuild {
  const h: HeightFn = (x, z) => 0.065 * noise2(x * 2.6, z * 2.6, seed) + 0.015 * noise2(x * 7, z * 7, seed + 4);
  const gy = groundAt(h);
  const geoms = [surface(h, (x, _y, z, hh) => (hh > 0.035 ? '#9ad868' : noise2(x * 5, z * 5, seed + 1) > 0.1 ? '#86c95a' : '#74b84c'), rand)];
  const flock = spots(rand, 6, 0.16, 0.46, 0.75);
  flock.forEach((p, i) => {
    const ry = rand.next() * Math.PI * 2;
    for (const g of sheep(rand, i === 0 && rand.next() > 0.6)) geoms.push(place(g, p.x, gy(p.x, p.y) - 0.005, p.y, ry));
  });
  const a = rand.next() * Math.PI * 2;
  const pts = [0, 0.5, 1.0, 1.5].map((t) => [Math.sin(a + t) * 0.72, Math.cos(a + t) * 0.72] as const);
  for (let i = 0; i < pts.length - 1; i++) geoms.push(...fence(rand, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], gy));
  for (const p of spots(rand, 5, 0.12, 0.45, 0.88)) {
    geoms.push(paint(place(jitter(new THREE.IcosahedronGeometry(0.04, 0), 0.008, Math.floor(rand.next() * 1e6)), p.x, gy(p.x, p.y) + 0.025, p.y), '#4f8f3a', rand));
  }
  for (const p of spots(rand, 8, 0.06, 0.45, 0.9)) {
    geoms.push(paint(place(new THREE.BoxGeometry(0.012, 0.012, 0.012), p.x, gy(p.x, p.y) + 0.006, p.y), rand.next() > 0.5 ? '#fff6c8' : '#f7f0f8', rand));
  }
  return { geoms, crystals: [], windmills: [] };
}

function desert(rand: Rand, seed: number): TileBuild {
  const h: HeightFn = (x, z) => {
    const n = noise2(x * 2, z * 2, seed);
    return 0.045 * Math.abs(Math.sin(x * 5.5 + z * 2.5 + n * 2.5)) + 0.03 * n;
  };
  const gy = groundAt(h);
  const geoms = [surface(h, (_x, _y, _z, hh) => (hh > 0.04 ? '#f2dcaa' : hh > 0.015 ? '#e8cd94' : '#d9ba7d'), rand, 10)];
  const p0 = spots(rand, 1, 0.1, 0.55, 0.62)[0] ?? new THREE.Vector2(0.55, 0);
  const g0 = gy(p0.x, p0.y);
  geoms.push(place(rock(rand, 0.13, '#b98657'), p0.x, g0 - 0.02, p0.y));
  geoms.push(place(rock(rand, 0.09, '#a87447'), p0.x + 0.1, g0 - 0.01, p0.y + 0.06));
  geoms.push(place(rock(rand, 0.07, '#c49466'), p0.x - 0.06, g0 + 0.08, p0.y - 0.02));
  for (const p of spots(rand, 3, 0.25, 0.48, 0.78)) {
    if (Math.hypot(p.x - p0.x, p.y - p0.y) < 0.25) continue;
    const y = gy(p.x, p.y);
    const green = '#4e8a3c';
    const s = rand.range(0.8, 1.2);
    geoms.push(paint(place(new THREE.CylinderGeometry(0.024 * s, 0.028 * s, 0.17 * s, 7), p.x, y + 0.085 * s, p.y), green, rand));
    geoms.push(paint(place(new THREE.SphereGeometry(0.024 * s, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2), p.x, y + 0.17 * s, p.y), '#5a9a46', rand));
    const ry = rand.next() * 6;
    for (const side of [-1, 1]) {
      const ax = p.x + Math.cos(ry) * 0.04 * side * s, az = p.y - Math.sin(ry) * 0.04 * side * s;
      const ah = (side > 0 ? 0.07 : 0.05) * s;
      geoms.push(paint(place(new THREE.CylinderGeometry(0.015 * s, 0.015 * s, 0.035 * s, 6), p.x + Math.cos(ry) * 0.022 * side * s, y + 0.07 * s, p.y - Math.sin(ry) * 0.022 * side * s, ry, 1, 0, Math.PI / 2), green, rand));
      geoms.push(paint(place(new THREE.CylinderGeometry(0.015 * s, 0.016 * s, ah, 6), ax, y + 0.07 * s + ah / 2, az), green, rand));
    }
  }
  for (const p of spots(rand, 4, 0.12, 0.45, 0.85)) geoms.push(place(rock(rand, 0.02, '#a88a63'), p.x, gy(p.x, p.y) - 0.004, p.y));
  for (const p of spots(rand, 2, 0.2, 0.45, 0.8)) {
    geoms.push(paint(place(jitter(new THREE.IcosahedronGeometry(0.03, 0), 0.01, Math.floor(rand.next() * 1e6)), p.x, gy(p.x, p.y) + 0.015, p.y, 0, [1, 0.6, 1]), '#9a9550', rand));
  }
  return { geoms, crystals: [], windmills: [] };
}

/** Gold field: an ochre canyon with a glittering stream, sluice and nuggets. */
function goldfield(rand: Rand, seed: number): TileBuild {
  const a0 = rand.next() * Math.PI;
  const dir = new THREE.Vector2(Math.cos(a0), Math.sin(a0));
  // stream: a sine-wobbled channel across the tile (skips the token plaza)
  const streamD = (x: number, z: number) => {
    const along = x * dir.x + z * dir.y;
    const across = -x * dir.y + z * dir.x;
    return Math.abs(across - 0.16 * Math.sin(along * 4.2 + seed) - 0.42);
  };
  const h: HeightFn = (x, z) => {
    const sd = streamD(x, z);
    const ridge = 0.06 * noise2(x * 3, z * 3, seed) + 0.02 * noise2(x * 9, z * 9, seed + 4);
    return Math.max(-0.015, ridge + 0.05 * THREE.MathUtils.smoothstep(sd, 0.05, 0.25) - 0.03);
  };
  const gy = groundAt(h);
  const geoms = [surface(h, (x, _y, z, hh) => {
    const sd = streamD(x, z);
    if (sd < 0.06) return noise2(x * 12, z * 12, seed + 7) > 0.2 ? '#f2cf5b' : '#5aa9c2';
    if (sd < 0.1) return '#d9b45a';
    return hh > 0.04 ? '#c28a48' : noise2(x * 6, z * 6, seed + 2) > 0 ? '#b07a3e' : '#9c6a36';
  }, rand, 10)];
  const gold: THREE.BufferGeometry[] = [];
  // ochre bluffs
  for (const p of spots(rand, 3, 0.35, 0.5, 0.78)) {
    if (streamD(p.x, p.y) < 0.18) continue;
    const r = rand.range(0.1, 0.16);
    const bluff = jitter(new THREE.CylinderGeometry(r * 0.75, r, r * 1.5, 6, 2), r * 0.15, Math.floor(rand.next() * 1e6));
    geoms.push(paint(place(bluff, p.x, gy(p.x, p.y) + r * 0.7, p.y, rand.next() * 6), '#b9773f', rand, 0.1, (_x, y) => (y > gy(p.x, p.y) + r * 1.2 ? '#d49a5a' : null)));
  }
  // nuggets along the stream
  for (let i = 0, placed = 0; i < 200 && placed < 9; i++) {
    const x = rand.range(-0.85, 0.85), z = rand.range(-0.85, 0.85);
    if (hexNormPointy(x, z) > 0.86 || Math.hypot(x, z) < 0.42 || streamD(x, z) > 0.14) continue;
    const n = jitter(new THREE.IcosahedronGeometry(rand.range(0.018, 0.032), 0), 0.006, Math.floor(rand.next() * 1e6));
    gold.push(paint(place(n, x, gy(x, z) + 0.01, z, rand.next() * 6, [1, 0.7, 1]), rand.pick(['#ffd34a', '#f6c33a', '#ffe07a']), rand, 0.05));
    placed++;
  }
  // a wooden sluice box with a pan
  const p0 = spots(rand, 1, 0.1, 0.5, 0.7)[0] ?? new THREE.Vector2(0.5, 0.2);
  const y0 = gy(p0.x, p0.y);
  const ry = Math.atan2(dir.x, dir.y);
  geoms.push(paint(place(new THREE.BoxGeometry(0.06, 0.03, 0.22), p0.x, y0 + 0.04, p0.y, ry, 1, 0.15), '#8a5a32', rand, 0.05));
  for (const s of [-1, 1]) geoms.push(paint(place(new THREE.BoxGeometry(0.01, 0.06, 0.01), p0.x + s * 0.03, y0 + 0.02, p0.y, ry), '#6b4a2b', rand));
  gold.push(paint(place(new THREE.CylinderGeometry(0.035, 0.025, 0.012, 10), p0.x + 0.08, y0 + 0.008, p0.y + 0.05), '#e0b04a', rand, 0.03));
  for (const p of spots(rand, 4, 0.14, 0.45, 0.85)) geoms.push(place(rock(rand, rand.range(0.02, 0.04), '#a07a52'), p.x, gy(p.x, p.y) - 0.005, p.y));
  return { geoms, crystals: [], windmills: [], gold };
}

const empty = (): TileBuild => ({ geoms: [], crystals: [], windmills: [] });

const BUILDERS: Record<Terrain, (rand: Rand, seed: number) => TileBuild> = {
  wood: forest, ore: mountains, brick: hills, wheat: fields, sheep: pasture, desert, gold: goldfield, sea: empty,
};

// ─────────────────────── Christmas Wonderland tiles ───────────────────────

const SNOW = ['#f4f8ff', '#e9f0fb', '#dde8f7'];
/** Patchy snow: the terrain's own colour shows through in broad drifts so tiles stay recognisable. */
const snowGround = (seed: number, tint: string) => (x: number, _y: number, z: number, hh: number) =>
  noise2(x * 4, z * 4, seed + 11) > -0.15 ? tint : hh > 0.03 ? SNOW[0] : noise2(x * 9, z * 9, seed) > 0 ? SNOW[1] : SNOW[2];

function snowPine(rand: Rand, s: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  out.push(paint(place(new THREE.CylinderGeometry(0.018 * s, 0.026 * s, 0.09 * s, 5), 0, 0.045 * s, 0), '#6b4a2b', rand));
  const tint = pickCol(rand, ['#2b5a3a', '#2f6440', '#25503a']);
  for (let i = 0; i < 3; i++) {
    const r = (0.13 - i * 0.033) * s, h = (0.16 - i * 0.015) * s;
    const cone = jitter(new THREE.ConeGeometry(r, h, 7, 2), 0.006 * s, Math.floor(rand.next() * 1e6));
    const y0 = (0.07 + i * 0.075) * s + h / 2;
    place(cone, 0, y0, 0, rand.next() * 6);
    // snow flocking on the upper half of each tier
    const g = paint(cone, tint, rand, 0.08, (_x, y) => (y > y0 + h * 0.05 ? (rand.next() > 0.3 ? '#f6f9ff' : '#dfe9f7') : null));
    swayByHeight(g, 0.1 * s, 0.38 * s, 0.2);
    out.push(g);
    // baubles hanging on the tier rim
    for (let b = 0; b < 3; b++) {
      const a = rand.next() * Math.PI * 2;
      out.push(paint(place(new THREE.SphereGeometry(0.012 * s, 6, 4), Math.sin(a) * r * 0.85, y0 - h * 0.42, Math.cos(a) * r * 0.85), pickCol(rand, ['#d8243a', '#f2c84a', '#3a7fd8', '#e8e8f0']), rand, 0));
    }
  }
  out.push(paint(place(new THREE.OctahedronGeometry(0.02 * s, 0), 0, 0.33 * s, 0), '#ffd54a', rand, 0));
  return out;
}

function snowman(rand: Rand, s = 1): THREE.BufferGeometry[] {
  return [
    paint(place(new THREE.IcosahedronGeometry(0.05 * s, 1), 0, 0.045 * s, 0), '#f6f9ff', rand, 0.03),
    paint(place(new THREE.IcosahedronGeometry(0.036 * s, 1), 0, 0.11 * s, 0), '#f6f9ff', rand, 0.03),
    paint(place(new THREE.TorusGeometry(0.03 * s, 0.008 * s, 3, 8), 0, 0.085 * s, 0, 0, 1, Math.PI / 2), '#c8203a', rand),
    paint(place(new THREE.ConeGeometry(0.006 * s, 0.03 * s, 4), 0, 0.115 * s, 0.04 * s, 0, 1, Math.PI / 2), '#e8742a', rand),
    paint(place(new THREE.CylinderGeometry(0.022 * s, 0.022 * s, 0.035 * s, 8), 0, 0.16 * s, 0), '#1b1b22', rand),
  ];
}

function scarfSheep(rand: Rand): THREE.BufferGeometry[] {
  const g = sheep(rand, false);
  g.push(paint(place(new THREE.TorusGeometry(0.022, 0.008, 3, 8), 0.06, 0.075, 0, 0, 1, 0, Math.PI / 2 - 0.35), '#c8203a', rand));
  g.push(paint(place(new THREE.BoxGeometry(0.01, 0.03, 0.012), 0.055, 0.055, 0.02), '#c8203a', rand));
  return g;
}

function frostFence(rand: Rand, x0: number, z0: number, x1: number, z1: number, gy: (x: number, z: number) => number): THREE.BufferGeometry[] {
  return fence(rand, x0, z0, x1, z1, gy).map((g) => {
    const pos = g.getAttribute('position');
    let top = -1e9;
    for (let i = 0; i < pos.count; i++) top = Math.max(top, pos.getY(i));
    const cols = g.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i += 3) {
      const y = Math.max(pos.getY(i), pos.getY(i + 1), pos.getY(i + 2));
      if (y > top - 0.004) for (let j = 0; j < 3; j++) cols.setXYZ(i + j, 0.96, 0.98, 1);
    }
    return g;
  });
}

function gift(rand: Rand, x: number, y: number, z: number, s: number): THREE.BufferGeometry[] {
  const col = pickCol(rand, ['#c8203a', '#2f8a52', '#3a6fd8', '#8f5bd6']);
  const ry = rand.next() * 6;
  return [
    paint(place(new THREE.BoxGeometry(s, s * 0.8, s), x, y + s * 0.4, z, ry), col, rand, 0.03),
    paint(place(new THREE.BoxGeometry(s * 1.02, s * 0.82, s * 0.22), x, y + s * 0.4, z, ry), '#f2c84a', rand, 0),
    paint(place(new THREE.BoxGeometry(s * 0.22, s * 0.82, s * 1.02), x, y + s * 0.4, z, ry), '#f2c84a', rand, 0),
  ];
}

function xForest(rand: Rand, seed: number): TileBuild {
  const h: HeightFn = (x, z) => 0.035 * noise2(x * 3, z * 3, seed) + 0.015 * noise2(x * 8, z * 8, seed + 3);
  const gy = groundAt(h);
  const geoms = [surface(h, snowGround(seed, '#5f9a5a'), rand)];
  for (const p of spots(rand, 12, 0.18)) {
    const s = rand.range(0.85, 1.45);
    for (const g of snowPine(rand, s)) geoms.push(place(g, p.x, gy(p.x, p.y) - 0.005, p.y));
  }
  for (const p of spots(rand, 2, 0.3, 0.5, 0.75)) for (const g of gift(rand, p.x, gy(p.x, p.y), p.y, 0.045)) geoms.push(g);
  return { geoms, crystals: [], windmills: [] };
}

function xMountains(rand: Rand, seed: number): TileBuild {
  const h: HeightFn = (x, z) => 0.05 * noise2(x * 3.5, z * 3.5, seed) + 0.02 * noise2(x * 9, z * 9, seed + 1);
  const gy = groundAt(h);
  const geoms = [surface(h, (x, _y, z) => (noise2(x * 6, z * 6, seed + 5) > 0 ? '#c9d8ec' : '#e8f0fb'), rand)];
  const crystals: THREE.BufferGeometry[] = [];
  const a0 = rand.next() * Math.PI * 2;
  for (const pk of [{ d: 0.6, a: a0, r: 0.32, ht: 0.66 }, { d: 0.62, a: a0 + 2.2, r: 0.26, ht: 0.48 }, { d: 0.6, a: a0 - 2.0, r: 0.23, ht: 0.4 }]) {
    const x = Math.sin(pk.a) * pk.d, z = Math.cos(pk.a) * pk.d;
    const cone = jitter(new THREE.ConeGeometry(pk.r, pk.ht, 6, 4), 0.045, Math.floor(rand.next() * 1e6), 0.6);
    const g = paint(cone, '#6f8fc4', rand, 0.08, (_cx, cy) => {
      if (cy > -pk.ht * 0.08) return rand.next() > 0.12 ? '#f6faff' : '#d6e6fa';
      // peppermint veins: thin red/white bands winding round the lower slopes
      const band = Math.floor((cy + pk.ht) * 30) % 7;
      if (band === 0 && cy < -pk.ht * 0.25 && rand.next() < 0.45) return '#d8243a';
      return rand.next() > 0.5 ? '#7d9bd0' : '#5f7fb8';
    });
    geoms.push(place(g, x, gy(x, z) + pk.ht / 2 - 0.03, z, rand.next() * 6));
    for (let i = 0; i < 2; i++) {
      const ca = rand.next() * Math.PI * 2, cd = pk.r * 0.95;
      const cx = x + Math.sin(ca) * cd, cz = z + Math.cos(ca) * cd;
      if (Math.hypot(cx, cz) < 0.4 || hexNormPointy(cx, cz) > 0.88) continue;
      for (let k = 0; k < 3; k++) {
        const c = new THREE.OctahedronGeometry(0.028, 0);
        place(c, cx + rand.range(-0.03, 0.03), gy(cx, cz) + 0.035, cz + rand.range(-0.03, 0.03), rand.next() * 6, [1, rand.range(2, 3), 1], rand.range(-0.4, 0.4), rand.range(-0.4, 0.4));
        crystals.push(paint(c, rand.next() > 0.4 ? '#bfe6ff' : '#e6f6ff', rand, 0.05));
      }
    }
  }
  return { geoms, crystals, windmills: [] };
}

function xHills(rand: Rand, seed: number): TileBuild {
  const h: HeightFn = (x, z) => 0.04 * noise2(x * 3, z * 3, seed) + 0.01 * noise2(x * 10, z * 10, seed + 2);
  const gy = groundAt(h);
  const geoms = [surface(h, snowGround(seed, '#c06c3c'), rand)];
  const tones = ['#a9642c', '#9a5626', '#b8733a', '#8a4b22'];
  for (const p of spots(rand, 2, 0.6, 0.55, 0.62)) {
    const ry = rand.next() * Math.PI;
    let y = gy(p.x, p.y) - 0.01;
    [0.27, 0.2, 0.13, 0.07].forEach((r, i) => {
      const t = jitter(new THREE.CylinderGeometry(r, r * 1.08, 0.065, 9, 1), 0.01, Math.floor(rand.next() * 1e6), 0.2);
      // gingerbread terraces dusted with powdered sugar on top
      const top = y + 0.064;
      geoms.push(place(paint(t, tones[i % tones.length], rand, 0.05, (_x, cy) => (cy > 0.02 ? '#f8f4ee' : null)), p.x + i * 0.015, y + 0.032, p.y, ry, [1.45, 1, 1]));
      void top;
      y += 0.06;
    });
  }
  for (const p of spots(rand, 2, 0.3, 0.45, 0.82)) {
    const ry = rand.next() * 6, g0 = gy(p.x, p.y);
    for (let i = 0; i < 5; i++) {
      const bx = p.x + (i % 2) * 0.032, bz = p.y, by = g0 + 0.01 + Math.floor(i / 2) * 0.022;
      geoms.push(paint(place(new THREE.BoxGeometry(0.03, 0.018, 0.018), bx, by, bz, ry), '#a9642c', rand, 0.05));
      geoms.push(paint(place(new THREE.BoxGeometry(0.031, 0.004, 0.019), bx, by + 0.011, bz, ry), '#fbfaf6', rand, 0));
    }
  }
  for (const p of spots(rand, 3, 0.2, 0.46, 0.85)) for (const g of candyCane(rand, p.x, gy(p.x, p.y), p.y)) geoms.push(g);
  return { geoms, crystals: [], windmills: [] };
}

function candyCane(rand: Rand, x: number, y: number, z: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const ry = rand.next() * 6;
  for (let i = 0; i < 5; i++) out.push(paint(place(new THREE.CylinderGeometry(0.009, 0.009, 0.024, 6), x, y + 0.012 + i * 0.024, z), i % 2 ? '#d8243a' : '#fbfaf6', rand, 0));
  const hook = new THREE.TorusGeometry(0.02, 0.009, 4, 8, Math.PI);
  out.push(paint(place(hook, x + Math.cos(ry) * 0.02, y + 0.12, z - Math.sin(ry) * 0.02, ry), '#d8243a', rand, 0));
  return out;
}

function xFields(rand: Rand, seed: number): TileBuild {
  const b = fields(rand, seed);
  // frost-kiss: recolour wheat to pale gold with white tips, ground to light snow
  for (const g of b.geoms) {
    const pos = g.getAttribute('position'), col = g.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const r = col.getX(i), gg = col.getY(i), bb = col.getZ(i);
      const lum = r * 0.3 + gg * 0.59 + bb * 0.11;
      const sw = (g.getAttribute('aSway') as THREE.BufferAttribute).getX(i);
      const frost = sw > 0.5 ? 0.45 : pos.getY(i) < TILE_TOP + 0.02 ? 0.3 : 0.15;
      col.setXYZ(i, r + (Math.min(1, lum * 1.5 + 0.35) - r) * frost, gg + (Math.min(1, lum * 1.5 + 0.38) - gg) * frost, bb + (Math.min(1, lum * 1.5 + 0.45) - bb) * frost);
    }
  }
  // snow roof + red ribbons on the windmill
  for (const w of b.windmills) {
    b.geoms.push(paint(place(new THREE.ConeGeometry(0.064, 0.05, 6), w.x - Math.sin(w.ry) * 0.05, w.y + 0.085, w.z - Math.cos(w.ry) * 0.05), '#f6faff', rand, 0.02));
    for (const dy of [-0.06, -0.15]) b.geoms.push(paint(place(new THREE.CylinderGeometry(0.052 - dy * 0.12, 0.052 - dy * 0.12, 0.014, 8), w.x - Math.sin(w.ry) * 0.05, w.y + dy, w.z - Math.cos(w.ry) * 0.05), '#d8243a', rand, 0));
  }
  return b;
}

function xPasture(rand: Rand, seed: number): TileBuild {
  const h: HeightFn = (x, z) => 0.065 * noise2(x * 2.6, z * 2.6, seed) + 0.015 * noise2(x * 7, z * 7, seed + 4);
  const gy = groundAt(h);
  const geoms = [surface(h, snowGround(seed, '#8fd06a'), rand)];
  for (const p of spots(rand, 6, 0.16, 0.46, 0.75)) {
    const ry = rand.next() * Math.PI * 2;
    for (const g of scarfSheep(rand)) geoms.push(place(g, p.x, gy(p.x, p.y) - 0.005, p.y, ry));
  }
  const a = rand.next() * Math.PI * 2;
  const pts = [0, 0.5, 1.0, 1.5].map((t) => [Math.sin(a + t) * 0.72, Math.cos(a + t) * 0.72] as const);
  for (let i = 0; i < pts.length - 1; i++) geoms.push(...frostFence(rand, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], gy));
  return { geoms, crystals: [], windmills: [] };
}

function xDesert(rand: Rand, seed: number): TileBuild {
  const h: HeightFn = (x, z) => {
    const n = noise2(x * 2, z * 2, seed);
    return 0.05 * Math.abs(Math.sin(x * 5.5 + z * 2.5 + n * 2.5)) + 0.03 * n;
  };
  const gy = groundAt(h);
  const geoms = [surface(h, (_x, _y, _z, hh) => (hh > 0.04 ? '#ffffff' : hh > 0.015 ? '#eef4fd' : '#dbe6f5'), rand, 10)];
  const crystals: THREE.BufferGeometry[] = [];
  const p0 = spots(rand, 1, 0.1, 0.55, 0.62)[0] ?? new THREE.Vector2(0.55, 0);
  const g0 = gy(p0.x, p0.y);
  for (const [dx, dz, r] of [[0, 0, 0.12], [0.1, 0.06, 0.08], [-0.06, -0.02, 0.07]] as const) {
    crystals.push(place(rock(rand, r, rand.next() > 0.5 ? '#bfe0ff' : '#d8efff'), p0.x + dx, g0 - 0.02 + (r === 0.07 ? 0.08 : 0), p0.y + dz));
  }
  const others = spots(rand, 3, 0.3, 0.48, 0.78).filter((p) => Math.hypot(p.x - p0.x, p.y - p0.y) > 0.3);
  if (others[0]) for (const g of snowman(rand, 1.3)) geoms.push(place(g, others[0].x, gy(others[0].x, others[0].y), others[0].y, rand.next() * 6));
  if (others[1]) for (const g of snowPine(rand, 1.1)) geoms.push(place(g, others[1].x, gy(others[1].x, others[1].y), others[1].y));
  return { geoms, crystals, windmills: [] };
}

function xGold(rand: Rand, seed: number): TileBuild {
  const b = goldfield(rand, seed);
  // frozen starlight river + snowy canyon
  const g0 = b.geoms[0];
  const col = g0.getAttribute('color') as THREE.BufferAttribute;
  const c = new THREE.Color();
  for (let i = 0; i < col.count; i++) {
    c.setRGB(col.getX(i), col.getY(i), col.getZ(i));
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    if (hsl.h > 0.45 && hsl.h < 0.65) c.set('#bfe6ff');           // water → ice
    else if (hsl.l < 0.45) c.lerp(new THREE.Color('#eef4fd'), 0.7); // canyon → snow
    col.setXYZ(i, c.r, c.g, c.b);
  }
  const gold = b.gold ?? [];
  for (const p of spots(rand, 3, 0.25, 0.5, 0.8)) {
    // golden bells
    const y = TILE_TOP + 0.01;
    gold.push(paint(place(new THREE.CylinderGeometry(0.012, 0.035, 0.05, 8), p.x, y + 0.035, p.y), '#ffd34a', rand, 0.03));
    gold.push(paint(place(new THREE.SphereGeometry(0.012, 6, 4), p.x, y + 0.008, p.y), '#f6c33a', rand, 0.03));
  }
  for (const p of spots(rand, 2, 0.3, 0.46, 0.82)) b.geoms.push(...gift(rand, p.x, TILE_TOP + 0.005, p.y, 0.05));
  b.gold = gold;
  return b;
}

const XMAS_BUILDERS: Record<Terrain, (rand: Rand, seed: number) => TileBuild> = {
  wood: xForest, ore: xMountains, brick: xHills, wheat: xFields, sheep: xPasture, desert: xDesert, gold: xGold, sea: empty,
};

export function buildTile(t: Terrain, seed: number): TileBuild {
  if (t === 'sea') return empty();
  const rand = new Rand(seed);
  const xmas = isXmas();
  const b = (xmas ? XMAS_BUILDERS : BUILDERS)[t](rand, seed);
  b.geoms.push(...slab(rand, xmas));
  return b;
}

/** Height of a tile's ground at the plaza (where the token sits). */
export const PLAZA_Y = TILE_TOP;
