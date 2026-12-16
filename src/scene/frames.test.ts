import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bodyProfile, signedVolume, sweepHexRing, trimRing } from './frames';

function edgeCounts(g: THREE.BufferGeometry): Map<string, number> {
  const p = g.getAttribute('position');
  const key = (i: number) => `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
  const m = new Map<string, number>();
  for (let i = 0; i < p.count; i += 3) {
    const ks = [key(i), key(i + 1), key(i + 2)];
    for (let e = 0; e < 3; e++) {
      const a = ks[e], b = ks[(e + 1) % 3];
      if (a === b) continue;
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      m.set(k, (m.get(k) ?? 0) + 1);
    }
  }
  return m;
}

describe('solid hex frame', () => {
  for (const R of [8.4, 9.6, 11.3]) {
    it(`is watertight with outward normals at R=${R}`, () => {
      const g = sweepHexRing(bodyProfile(R));
      expect(signedVolume(g)).toBeGreaterThan(0);
      for (const c of edgeCounts(g).values()) expect(c).toBe(2);
      // top faces point up, outer wall faces point away from the centre
      const p = g.getAttribute('position'), n = g.getAttribute('normal');
      let up = 0, out = 0;
      for (let i = 0; i < p.count; i += 3) {
        const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
        const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
        if (Math.abs(y - 0.2) < 1e-4) { expect(n.getY(i)).toBeGreaterThan(0.99); up++; }
        if (Math.abs(n.getY(i)) < 0.01 && Math.hypot(x, z) > 0.866 * R + 0.4) { expect(n.getX(i) * x + n.getZ(i) * z).toBeGreaterThan(0); out++; }
      }
      expect(up).toBe(12);
      expect(out).toBe(12);
      // inner lip faces point toward the board centre (out of the solid)
      for (let i = 0; i < p.count; i += 3) {
        const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
        if (Math.abs(n.getY(i)) < 0.01 && Math.hypot(x, z) < 0.866 * R) expect(n.getX(i) * x + n.getZ(i) * z).toBeLessThan(0);
      }
    });
  }
  it('trim rings are closed solids too', () => {
    const g = trimRing(8.8, 8.9, 0.185, 0.215);
    expect(signedVolume(g)).toBeGreaterThan(0);
    for (const c of edgeCounts(g).values()) expect(c).toBe(2);
  });
});
