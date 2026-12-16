import * as THREE from 'three';
import { GRAPH, graphOf, type BoardGraph, type GameState } from '../engine';

export const HEX_R = 1;
export const TILE_R = 0.965;
export const TILE_TOP = 0.12;
export const SQ3 = Math.sqrt(3);
export const WATER_Y = -0.16;
export const SAND_R = 5.05;     // circumradius of the sandy island base (corners on ±x)
export const SEA_R = 8.4;       // circumradius of the wooden sea frame
export const TABLE_Y = -0.62;

/** Graph + centring offset of the board currently on screen (set by BoardScene.buildBoard). */
let CUR: BoardGraph = GRAPH;
const OFF = { x: 0, z: 0 };
/** Board dimensions derived from the current map. */
export const dims = { seaR: SEA_R, boundsR: 7, landR: 4.6, k: 1 };

/** Flat-top hexagonal norm (corners on ±x) – matches the sea frame's shape. */
export function hexFlatNorm(x: number, z: number): number {
  const ax = Math.abs(x), az = Math.abs(z);
  return Math.max(az * 1.1547005, ax + az * 0.5773503);
}

export function currentGraph(): BoardGraph { return CUR; }

/** Point the layout at a new map: centre it on the table and size the frame around it. */
export function setLayout(s: GameState) {
  CUR = graphOf(s);
  OFF.x = 0; OFF.z = 0;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  CUR.hexes.forEach((_, i) => {
    const c = hexCenter(i);
    minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x); minZ = Math.min(minZ, c.z); maxZ = Math.max(maxZ, c.z);
  });
  OFF.x = (minX + maxX) / 2;
  OFF.z = (minZ + maxZ) / 2;
  let land = 0, all = 0;
  CUR.vertices.forEach((v, i) => {
    const p = vertexPos(i);
    const n = hexFlatNorm(p.x, p.z);
    all = Math.max(all, n);
    if (v.hexes.some((h) => s.hexes[h].terrain !== 'sea')) land = Math.max(land, n);
  });
  const hasSea = s.hexes.some((h) => h.terrain === 'sea');
  // Classic island: 4.6 land extent ↔ 8.4 frame. Seafaring maps already carry their own sea ring.
  dims.landR = land;
  dims.seaR = hasSea ? all + 0.45 : land + 3.8;
  dims.k = dims.seaR / SEA_R;
  dims.boundsR = 7 * dims.k;
}

export function hexCenter(h: number): THREE.Vector3 {
  const { q, r } = CUR.hexes[h];
  return new THREE.Vector3(SQ3 * (q + r / 2) * HEX_R - OFF.x, 0, 1.5 * r * HEX_R - OFF.z);
}
export function vertexPos(v: number): THREE.Vector3 {
  const { q, r, dir } = CUR.vertices[v];
  return new THREE.Vector3(SQ3 * (q + r / 2) * HEX_R - OFF.x, TILE_TOP, (1.5 * r + (dir === 'N' ? -1 : 1)) * HEX_R - OFF.z);
}
export function edgeInfo(e: number) {
  const [a, b] = CUR.edges[e].v;
  const pa = vertexPos(a), pb = vertexPos(b);
  const mid = pa.clone().add(pb).multiplyScalar(0.5);
  const angle = Math.atan2(pb.x - pa.x, pb.z - pa.z); // yaw so that local +z points a→b
  return { mid, angle, a: pa, b: pb };
}
/** Normalised hex distance for a pointy-top hex of circumradius 1 (1 on the boundary). */
export function hexNormPointy(x: number, z: number): number {
  const k = SQ3 / 2;
  return Math.max(Math.abs(x), Math.abs(x / 2 + z * k), Math.abs(x / 2 - z * k)) / k;
}
/** Radius multiplier for a hexagon with corners at angle 0 (measured from +z via sin/cos). */
export function hexRadiusAt(phi: number, cornerOffset: number): number {
  const seg = Math.PI / 3;
  let a = (phi - cornerOffset) % seg;
  if (a < 0) a += seg;
  return Math.cos(Math.PI / 6) / Math.cos(a - Math.PI / 6);
}
