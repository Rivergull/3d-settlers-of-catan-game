import * as THREE from 'three';

export function shade(hex: string, k: number): THREE.Color {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return new THREE.Color().setHSL(hsl.h, hsl.s, THREE.MathUtils.clamp(hsl.l * k, 0, 1));
}

/** Triangular prism roof along local x. */
export function roof(w: number, h: number, d: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0); shape.lineTo(d / 2, 0); shape.lineTo(0, h); shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  g.translate(0, 0, -w / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

/** Top-view hull outline (pointed bow toward +z) extruded upward. */
export function hull(len: number, beam: number, h: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, len / 2);
  s.quadraticCurveTo(beam / 2, len * 0.2, beam / 2, -len * 0.25);
  s.lineTo(beam * 0.36, -len / 2);
  s.lineTo(-beam * 0.36, -len / 2);
  s.lineTo(-beam / 2, -len * 0.25);
  s.quadraticCurveTo(-beam / 2, len * 0.2, 0, len / 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 5 });
  g.rotateX(Math.PI / 2);   // shape xy → xz, extrude along -y
  g.translate(0, h, 0);
  // taper the keel so it reads as a boat, not a slab
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) < h * 0.5) { pos.setX(i, pos.getX(i) * 0.62); pos.setZ(i, pos.getZ(i) * 0.86); }
  return g.index ? g.toNonIndexed() : g;
}

