import * as THREE from 'three';
import { contactShadowTexture } from './materials';
import { hull, roof, shade } from './pieceKit';
import { isXmas } from './theme';
import * as X from './xmasPieces';
import { Rand, merge, paint, place } from './util';

export const PLAYER_COLORS = ['#2f74d0', '#c8403a', '#8f5bd6', '#e58a26', '#17a398', '#d0508f'];
export const PLAYER_COLOR_NAMES = ['Azure', 'Crimson', 'Violet', 'Amber', 'Teal', 'Rose'];

const cache = new Map<string, THREE.BufferGeometry>();

export function settlementGeometry(color: string): THREE.BufferGeometry {
  if (isXmas()) return X.gingerHouse(color);

  const key = `s${color}`;
  if (cache.has(key)) return cache.get(key)!;
  const rand = new Rand(7);
  const body = shade(color, 1), roofC = shade(color, 0.62);
  const parts = [
    paint(place(new THREE.BoxGeometry(0.16, 0.11, 0.13), 0, 0.055, 0), body, rand, 0.03),
    paint(place(roof(0.19, 0.09, 0.16), 0, 0.11, 0), roofC, rand, 0.03),
    paint(place(new THREE.BoxGeometry(0.03, 0.07, 0.03), 0.045, 0.17, -0.03), '#8d8a84', rand),
    paint(place(new THREE.BoxGeometry(0.035, 0.055, 0.005), 0, 0.028, 0.066), '#4a3020', rand),
    paint(place(new THREE.BoxGeometry(0.025, 0.025, 0.005), -0.045, 0.065, 0.066), '#ffe9a8', rand),
    paint(place(new THREE.BoxGeometry(0.18, 0.012, 0.15), 0, 0.006, 0), shade(color, 0.5), rand),
  ];
  const g = merge(parts).scale(1.35, 1.35, 1.35);
  cache.set(key, g);
  return g;
}

export function cityGeometry(color: string): THREE.BufferGeometry {
  if (isXmas()) return X.gingerCastle(color);

  const key = `c${color}`;
  if (cache.has(key)) return cache.get(key)!;
  const rand = new Rand(9);
  const body = shade(color, 1), dark = shade(color, 0.62), base = shade(color, 0.5);
  const parts: THREE.BufferGeometry[] = [
    paint(place(new THREE.BoxGeometry(0.28, 0.025, 0.18), 0.02, 0.0125, 0), base, rand),
    // pitched hall
    paint(place(new THREE.BoxGeometry(0.17, 0.11, 0.14), -0.04, 0.08, 0), body, rand, 0.03),
    paint(place(roof(0.19, 0.08, 0.17), -0.04, 0.135, 0), dark, rand, 0.03),
    paint(place(new THREE.BoxGeometry(0.035, 0.055, 0.005), -0.06, 0.05, 0.071), '#4a3020', rand),
    // watchtower
    paint(place(new THREE.BoxGeometry(0.1, 0.25, 0.1), 0.085, 0.15, 0), body, rand, 0.03),
    paint(place(new THREE.BoxGeometry(0.115, 0.02, 0.115), 0.085, 0.27, 0), dark, rand),
  ];
  for (const [dx, dz] of [[-1, -1], [-1, 1], [1, -1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
    parts.push(paint(place(new THREE.BoxGeometry(0.026, 0.03, 0.026), 0.085 + dx * 0.044, 0.295, dz * 0.044), body, rand));
  }
  for (const y of [0.13, 0.2]) parts.push(paint(place(new THREE.BoxGeometry(0.02, 0.03, 0.005), 0.085, y, 0.051), '#ffe9a8', rand));
  const g = merge(parts).scale(1.3, 1.3, 1.3);
  cache.set(key, g);
  return g;
}

export function roadGeometry(color: string): THREE.BufferGeometry {
  if (isXmas()) return X.gingerRoad(color);

  const key = `r${color}`;
  if (cache.has(key)) return cache.get(key)!;
  const rand = new Rand(11);
  const parts: THREE.BufferGeometry[] = [paint(place(new THREE.BoxGeometry(0.075, 0.03, 0.6), 0, 0.015, 0), shade(color, 0.55), rand)];
  const n = 6;
  for (let i = 0; i < n; i++) {
    const z = -0.27 + (i * 0.54) / (n - 1);
    const plank = new THREE.BoxGeometry(0.1, 0.028, 0.082);
    parts.push(paint(place(plank, rand.range(-0.006, 0.006), 0.044, z, rand.range(-0.06, 0.06)), shade(color, rand.range(0.9, 1.08)), rand, 0.03));
  }
  const g = merge(parts).scale(1.3, 1.25, 1);
  cache.set(key, g);
  return g;
}

/** Player ship: lacquered hull, mast and a sail in the player colour (along local z like roads). */
export function shipGeometry(color: string): THREE.BufferGeometry {
  if (isXmas()) return X.sleighBoat(color);

  const key = `sh${color}`;
  if (cache.has(key)) return cache.get(key)!;
  const rand = new Rand(13);
  const parts: THREE.BufferGeometry[] = [
    paint(hull(0.46, 0.16, 0.07), shade(color, 0.55), rand, 0.03),
    paint(place(new THREE.BoxGeometry(0.12, 0.012, 0.3), 0, 0.071, -0.01), '#a77a4c', rand, 0.04),
    paint(place(new THREE.CylinderGeometry(0.008, 0.01, 0.34, 6), 0, 0.24, 0.02), '#6b4a2b', rand),
    paint(place(new THREE.BoxGeometry(0.2, 0.17, 0.008), 0, 0.25, 0.02), shade(color, 1.15), rand, 0.03, (_x, y) => (y > 0.32 ? shade(color, 1.35) : null)),
    paint(place(new THREE.BoxGeometry(0.004, 0.035, 0.05), 0, 0.42, 0.04), shade(color, 0.8), rand),
    paint(place(new THREE.BoxGeometry(0.12, 0.05, 0.08), 0, 0.095, -0.15), shade(color, 0.7), rand, 0.03),
  ];
  const g = merge(parts).scale(1.15, 1.15, 1.15);
  cache.set(key, g);
  return g;
}

/** The pirate: a black-sailed raider with a bone-white emblem. */
export function pirateGeometry(): THREE.BufferGeometry {
  if (isXmas()) return X.iceBreaker();

  const key = 'pirate';
  if (cache.has(key)) return cache.get(key)!;
  const rand = new Rand(17);
  const parts: THREE.BufferGeometry[] = [
    paint(hull(0.62, 0.22, 0.09), '#2b2220', rand, 0.04),
    paint(place(new THREE.BoxGeometry(0.17, 0.014, 0.42), 0, 0.091, -0.01), '#5a4330', rand, 0.04),
    paint(place(new THREE.BoxGeometry(0.15, 0.07, 0.11), 0, 0.125, -0.21), '#3a2c26', rand),
  ];
  for (const [z, hgt, w] of [[0.07, 0.46, 0.28], [-0.1, 0.36, 0.22]] as const) {
    parts.push(paint(place(new THREE.CylinderGeometry(0.01, 0.012, hgt, 6), 0, 0.09 + hgt / 2, z), '#3b2a1c', rand));
    parts.push(paint(place(new THREE.BoxGeometry(w, hgt * 0.55, 0.01), 0, 0.12 + hgt * 0.5, z), '#16141a', rand, 0.04));
  }
  // emblem: skull + crossed bones on the main sail
  parts.push(paint(place(new THREE.BoxGeometry(0.05, 0.045, 0.012), 0, 0.38, 0.078), '#efe6d2', rand, 0));
  for (const s of [-1, 1]) parts.push(paint(place(new THREE.BoxGeometry(0.1, 0.012, 0.012), 0, 0.33, 0.078, 0, 1, 0, s * 0.6), '#efe6d2', rand, 0));
  parts.push(paint(place(new THREE.BoxGeometry(0.004, 0.05, 0.07), 0, 0.58, 0.09), '#c8403a', rand));
  const g = merge(parts).scale(1.25, 1.25, 1.25);
  cache.set(key, g);
  return g;
}

/** Keeps & Knights knight token: a shield-and-helm disc whose crest grows with rank. */
export function knightGeometry(color: string, level: number, active: boolean): THREE.BufferGeometry {
  if (isXmas()) return X.nutcracker(color, level, active);

  const key = `k${color}${level}${active}`;
  if (cache.has(key)) return cache.get(key)!;
  const rand = new Rand(19 + level);
  const body = active ? shade(color, 1.05) : shade(color, 0.55);
  const metal = active ? '#dfe3e8' : '#8a8d92';
  const parts: THREE.BufferGeometry[] = [
    paint(place(new THREE.CylinderGeometry(0.11, 0.12, 0.035, 10), 0, 0.0175, 0), shade(color, 0.5), rand),
    paint(place(new THREE.CylinderGeometry(0.05, 0.07, 0.14, 8), 0, 0.105, 0), body, rand, 0.03),
    paint(place(new THREE.SphereGeometry(0.045, 8, 6), 0, 0.2, 0), metal, rand, 0.03),
    paint(place(new THREE.BoxGeometry(0.06, 0.012, 0.012), 0, 0.2, 0.04), '#222', rand),
    // shield
    paint(place(new THREE.CylinderGeometry(0.055, 0.055, 0.012, 6), 0.0, 0.11, 0.07, 0, 1, Math.PI / 2), body, rand),
  ];
  for (let i = 0; i < level; i++) parts.push(paint(place(new THREE.ConeGeometry(0.014, 0.06, 5), (i - (level - 1) / 2) * 0.03, 0.26, 0), active ? '#e8c27a' : '#8a7a5a', rand));
  if (level === 3) parts.push(paint(place(new THREE.TorusGeometry(0.035, 0.006, 4, 10), 0, 0.245, 0, 0, 1, Math.PI / 2), '#e8c27a', rand));
  const g = merge(parts).scale(1.25, 1.25, 1.25);
  cache.set(key, g);
  return g;
}

/** Stone city wall ring (sits under a city). */
export function wallGeometry(color: string): THREE.BufferGeometry {
  if (isXmas()) return X.biscuitWall(color);

  const key = `w${color}`;
  if (cache.has(key)) return cache.get(key)!;
  const rand = new Rand(23);
  const parts: THREE.BufferGeometry[] = [];
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 0.27;
    parts.push(paint(place(new THREE.BoxGeometry(0.16, 0.06, 0.04), Math.sin(a) * r, 0.03, Math.cos(a) * r, a), rand.pick(['#a39a8c', '#b1a898', '#958c7f']), rand, 0.05));
    if (i % 2 === 0) parts.push(paint(place(new THREE.BoxGeometry(0.04, 0.03, 0.045), Math.sin(a) * r, 0.075, Math.cos(a) * r, a), '#a39a8c', rand));
  }
  parts.push(paint(place(new THREE.BoxGeometry(0.06, 0.012, 0.012), 0, 0.064, 0.27), shade(color, 1), rand));
  const g = merge(parts);
  cache.set(key, g);
  return g;
}

/** Metropolis crown (gold tower + pennant in track colour) added atop a city. */
export function metropolisGeometry(trackColor: string): THREE.BufferGeometry {
  if (isXmas()) return X.gingerCathedral(trackColor);

  const key = `m${trackColor}`;
  if (cache.has(key)) return cache.get(key)!;
  const rand = new Rand(29);
  const parts: THREE.BufferGeometry[] = [
    paint(place(new THREE.CylinderGeometry(0.045, 0.055, 0.22, 8), -0.1, 0.11, -0.05), '#e8d6a8', rand, 0.03),
    paint(place(new THREE.ConeGeometry(0.065, 0.11, 8), -0.1, 0.275, -0.05), '#d4a64a', rand),
    paint(place(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 4), -0.1, 0.37, -0.05), '#6b4a2b', rand),
    paint(place(new THREE.BoxGeometry(0.004, 0.035, 0.06), -0.1, 0.41, -0.02), trackColor, rand),
  ];
  const g = merge(parts).scale(1.3, 1.3, 1.3);
  cache.set(key, g);
  return g;
}

/** Keeps & Knights merchant: a robed trader with a bulging sack. */
export function merchantGeometry(): THREE.BufferGeometry {
  if (isXmas()) return X.toyPeddler();

  if (cache.has('merchant')) return cache.get('merchant')!;
  const rand = new Rand(31);
  const parts: THREE.BufferGeometry[] = [
    paint(place(new THREE.ConeGeometry(0.075, 0.2, 8), 0, 0.1, 0), '#c8963e', rand, 0.04),
    paint(place(new THREE.SphereGeometry(0.04, 8, 6), 0, 0.225, 0), '#e9c9a0', rand, 0.02),
    paint(place(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 10), 0, 0.255, 0), '#7a2f2a', rand),
    paint(place(new THREE.CylinderGeometry(0.022, 0.03, 0.04, 8), 0, 0.28, 0), '#7a2f2a', rand),
    paint(place(new THREE.SphereGeometry(0.05, 7, 5), 0.07, 0.07, -0.03), '#e0cfa6', rand, 0.04),
  ];
  const g = merge(parts).scale(1.3, 1.3, 1.3);
  cache.set('merchant', g);
  return g;
}

export function robberGeometry(): THREE.BufferGeometry {
  if (isXmas()) return X.grumpySnowman();

  const pts = [
    [0, 0], [0.13, 0], [0.13, 0.03], [0.1, 0.045], [0.085, 0.1], [0.095, 0.17], [0.08, 0.24], [0.055, 0.28],
    [0.07, 0.31], [0.075, 0.36], [0.06, 0.41], [0.03, 0.44], [0, 0.45],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 10);
  const rand = new Rand(3);
  const parts = [paint(g, '#2a2630', rand, 0.06, (_x, y) => (y < 0.04 ? '#1b181f' : null))];
  // glowing eyes inside the hood
  for (const s of [-1, 1]) parts.push(paint(place(new THREE.BoxGeometry(0.014, 0.01, 0.01), s * 0.022, 0.355, 0.068), '#ff5a3c', rand, 0));
  return merge(parts);
}

const materials = new Map<string, THREE.Material>();
export function pieceMaterial(): THREE.Material {
  let m = materials.get('piece');
  if (!m) {
    m = new THREE.MeshPhysicalMaterial({ vertexColors: true, flatShading: true, roughness: 0.42, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.35, envMapIntensity: 0.9 });
    materials.set('piece', m);
  }
  return m;
}

/** A piece + a soft contact shadow blob, as one group. */
export function makePiece(geom: THREE.BufferGeometry, shadowScale = 0.36): THREE.Group {
  const g = new THREE.Group();
  const mesh = new THREE.Mesh(geom, pieceMaterial());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(shadowScale, shadowScale),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false, opacity: 0.55 }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.004;
  blob.renderOrder = 1;
  g.add(blob);
  return g;
}
