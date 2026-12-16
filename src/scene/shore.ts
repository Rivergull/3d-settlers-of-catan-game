import * as THREE from 'three';
import type { GameState } from '../engine';
import { hexCenter, hexNormPointy } from './layout';
import { noise2 } from './util';

/**
 * Signed distance (world units) from the edge of the sandy land mass: negative under tiles,
 * ~0 at tile borders, growing out to sea. Built from the union of revealed land hexes with a
 * smooth minimum so coastlines read as one organic island instead of scalloped tiles.
 */
export class ShoreField {
  private centers: { x: number; z: number }[] = [];
  /** Beach width scale (seafaring maps use narrower beaches so ships can berth at the coast). */
  readonly scale: number;
  constructor(s: GameState) {
    this.scale = s.hexes.some((h) => h.terrain === 'sea' || h.hidden) ? 0.55 : 1;
    s.hexes.forEach((h, i) => {
      if (h.terrain === 'sea' || h.hidden) return;
      const c = hexCenter(i);
      this.centers.push({ x: c.x, z: c.z });
    });
  }
  get empty() { return this.centers.length === 0; }
  dist(x: number, z: number): number {
    const k = 0.45;
    let res = 1e9;
    let acc = 0;
    // exponential smooth-min over nearby hexes
    for (const c of this.centers) {
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz > 16) continue;
      const d = (hexNormPointy(dx, dz) - 1) * 0.866;
      res = Math.min(res, d);
      acc += Math.exp(-d / k);
    }
    if (res > 1e8) return 4;
    const smooth = acc > 0 ? -k * Math.log(acc) : res;
    // smooth-min may pull slightly inside; keep tile borders near zero and add a gentle wobble
    return (Math.max(smooth, res - 0.25) + 0.06 * noise2(x * 1.3 + 7, z * 1.3 + 3, 91)) / this.scale;
  }
  /** Encode the field into a texture spanning [-R, R]² (R8: d ∈ [-1, 5]). */
  texture(R: number, size = 256): THREE.DataTexture {
    const data = new Uint8Array(size * size);
    for (let j = 0; j < size; j++) {
      const z = -R + (2 * R * (j + 0.5)) / size;
      for (let i = 0; i < size; i++) {
        const x = -R + (2 * R * (i + 0.5)) / size;
        const d = this.empty ? 5 : this.dist(x, z);
        data[j * size + i] = Math.max(0, Math.min(255, Math.round(((d + 1) / 6) * 255)));
      }
    }
    const t = new THREE.DataTexture(data, size, size, THREE.RedFormat, THREE.UnsignedByteType);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.needsUpdate = true;
    return t;
  }
}
