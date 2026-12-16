import * as THREE from 'three';
import { hull, roof, shade } from './pieceKit';
import { Rand, merge, paint, place } from './util';

/**
 * Christmas Wonderland piece set. Every piece keeps a large, saturated area in the owning player's
 * colour (roof, banner, tunic, sail, base trim) so ownership reads at a glance.
 */

const GINGER = '#a9642c';
const GINGER_D = '#7f4720';
const ICING = '#fbfaf6';
const GOLD = '#e8c25a';
const MINT_RED = '#c8203a';

const cache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
  const k = `x:${key}`;
  let g = cache.get(k);
  if (!g) { g = build(); cache.set(k, g); }
  return g;
}

/** Row of icing scallops (small flattened spheres) from a to b. */
function scallops(rand: Rand, a: THREE.Vector3, b: THREE.Vector3, n: number, r: number, col = ICING): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const p = a.clone().lerp(b, (i + 0.5) / n);
    out.push(paint(place(new THREE.SphereGeometry(r, 6, 4), p.x, p.y, p.z, 0, [1, 0.7, 1]), col, rand, 0.02));
  }
  return out;
}

/** Candy-striped post (alternating bands). */
function candyPost(rand: Rand, x: number, z: number, r: number, h: number, y0 = 0, bands = 6, colA = ICING, colB = MINT_RED): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let i = 0; i < bands; i++) {
    out.push(paint(place(new THREE.CylinderGeometry(r, r, h / bands, 8), x, y0 + (i + 0.5) * (h / bands), z), i % 2 ? colB : colA, rand, 0.02));
  }
  return out;
}

export function gingerHouse(color: string): THREE.BufferGeometry {
  return cached(`s${color}`, () => {
    const rand = new Rand(7);
    const roofC = shade(color, 1.0), trim = shade(color, 0.7);
    const parts: THREE.BufferGeometry[] = [
      paint(place(new THREE.BoxGeometry(0.19, 0.016, 0.16), 0, 0.008, 0), trim, rand),            // player base trim
      paint(place(new THREE.BoxGeometry(0.15, 0.1, 0.12), 0, 0.066, 0), GINGER, rand, 0.04),
      paint(place(roof(0.19, 0.095, 0.17), 0, 0.116, 0), roofC, rand, 0.03),                      // candy-coated roof
      paint(place(new THREE.BoxGeometry(0.2, 0.012, 0.012), 0, 0.212, 0), ICING, rand),            // ridge icing
      paint(place(new THREE.BoxGeometry(0.036, 0.055, 0.006), 0, 0.044, 0.062), GINGER_D, rand),   // door
      paint(place(new THREE.BoxGeometry(0.046, 0.008, 0.008), 0, 0.074, 0.064), ICING, rand),
      paint(place(new THREE.BoxGeometry(0.026, 0.026, 0.006), -0.045, 0.075, 0.062), '#ffe08a', rand),
      paint(place(new THREE.BoxGeometry(0.026, 0.026, 0.006), 0.045, 0.075, 0.062), '#ffe08a', rand),
      paint(place(new THREE.BoxGeometry(0.03, 0.06, 0.03), 0.045, 0.19, -0.03), GINGER_D, rand),   // chimney
      paint(place(new THREE.BoxGeometry(0.036, 0.012, 0.036), 0.045, 0.225, -0.03), ICING, rand),
      paint(place(new THREE.SphereGeometry(0.016, 6, 4), 0.045, 0.24, -0.03), '#3fbf6a', rand),    // gumdrop
    ];
    // icing scallops along both eaves and a player-coloured ribbon bow over the door
    for (const s of [-1, 1]) parts.push(...scallops(rand, new THREE.Vector3(-0.095, 0.118, s * 0.085), new THREE.Vector3(0.095, 0.118, s * 0.085), 6, 0.013));
    parts.push(paint(place(new THREE.BoxGeometry(0.152, 0.014, 0.004), 0, 0.03, 0.061), roofC, rand));
    parts.push(paint(place(new THREE.SphereGeometry(0.012, 6, 4), 0, 0.03, 0.065), shade(color, 1.25), rand));
    for (const s of [-1, 1]) parts.push(paint(place(new THREE.SphereGeometry(0.009, 5, 4), s * 0.05, 0.106, 0.064), s > 0 ? MINT_RED : '#3fbf6a', rand));
    return merge(parts).scale(1.35, 1.35, 1.35);
  });
}

export function gingerCastle(color: string): THREE.BufferGeometry {
  return cached(`c${color}`, () => {
    const rand = new Rand(9);
    const col = shade(color, 1.0), dark = shade(color, 0.65);
    const parts: THREE.BufferGeometry[] = [
      paint(place(new THREE.CylinderGeometry(0.17, 0.18, 0.024, 16), 0.02, 0.012, 0), dark, rand),   // player base ring
      paint(place(new THREE.BoxGeometry(0.2, 0.12, 0.14), 0.0, 0.084, 0), GINGER, rand, 0.04),       // keep hall
      paint(place(new THREE.BoxGeometry(0.21, 0.014, 0.15), 0.0, 0.15, 0), ICING, rand),
      paint(place(new THREE.BoxGeometry(0.04, 0.06, 0.006), 0.0, 0.054, 0.071), GINGER_D, rand),
      paint(place(new THREE.BoxGeometry(0.05, 0.01, 0.008), 0.0, 0.088, 0.073), ICING, rand),
    ];
    // crenellation of iced biscuits
    for (let i = 0; i < 5; i++) parts.push(paint(place(new THREE.BoxGeometry(0.026, 0.026, 0.026), -0.08 + i * 0.04, 0.17, 0.06), ICING, rand));
    // two towers with player-coloured conical roofs and a banner
    for (const [x, h] of [[-0.11, 0.24], [0.13, 0.3]] as const) {
      parts.push(paint(place(new THREE.CylinderGeometry(0.045, 0.05, h, 10), x, h / 2 + 0.02, -0.02), GINGER, rand, 0.04));
      parts.push(paint(place(new THREE.CylinderGeometry(0.052, 0.052, 0.014, 10), x, h + 0.02, -0.02), ICING, rand));
      parts.push(paint(place(new THREE.ConeGeometry(0.06, 0.1, 10), x, h + 0.077, -0.02), col, rand, 0.03));
      parts.push(paint(place(new THREE.SphereGeometry(0.012, 6, 4), x, h + 0.132, -0.02), GOLD, rand));
      parts.push(paint(place(new THREE.BoxGeometry(0.02, 0.03, 0.005), x, h * 0.6, 0.029), '#ffe08a', rand));
      for (let i = 0; i < 3; i++) parts.push(paint(place(new THREE.TorusGeometry(0.048, 0.006, 4, 12), x, 0.07 + i * (h / 3.4), -0.02, 0, 1, Math.PI / 2), i % 2 ? MINT_RED : ICING, rand));
    }
    parts.push(paint(place(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 4), 0.13, 0.44, -0.02), '#6b4a2b', rand));
    parts.push(paint(place(new THREE.BoxGeometry(0.004, 0.045, 0.075), 0.13, 0.475, 0.02), col, rand));     // banner
    parts.push(paint(place(new THREE.BoxGeometry(0.005, 0.012, 0.076), 0.13, 0.46, 0.02), ICING, rand));
    return merge(parts).scale(1.3, 1.3, 1.3);
  });
}

export function gingerRoad(color: string): THREE.BufferGeometry {
  return cached(`r${color}`, () => {
    const rand = new Rand(11);
    const parts: THREE.BufferGeometry[] = [paint(place(new THREE.BoxGeometry(0.08, 0.03, 0.6), 0, 0.015, 0), shade(color, 0.6), rand)];
    const n = 6;
    for (let i = 0; i < n; i++) {
      const z = -0.27 + (i * 0.54) / (n - 1);
      // gingerbread brick topped with player-coloured frosting and a white piped edge
      parts.push(paint(place(new THREE.BoxGeometry(0.096, 0.022, 0.08), rand.range(-0.004, 0.004), 0.04, z, rand.range(-0.04, 0.04)), GINGER, rand, 0.04));
      parts.push(paint(place(new THREE.BoxGeometry(0.084, 0.012, 0.068), 0, 0.056, z), shade(color, rand.range(1.0, 1.12)), rand, 0.02));
    }
    // candy-cane borders running along both sides
    for (const s of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        parts.push(paint(place(new THREE.BoxGeometry(0.016, 0.022, 0.05), s * 0.052, 0.022, -0.275 + i * 0.05), i % 2 ? MINT_RED : ICING, rand, 0.02));
      }
    }
    return merge(parts).scale(1.3, 1.25, 1);
  });
}

export function sleighBoat(color: string): THREE.BufferGeometry {
  return cached(`sh${color}`, () => {
    const rand = new Rand(13);
    const col = shade(color, 1.0);
    const parts: THREE.BufferGeometry[] = [
      paint(hull(0.46, 0.17, 0.08), col, rand, 0.03, (_x, y) => (y > 0.066 ? GOLD : null)),
      paint(place(new THREE.BoxGeometry(0.13, 0.012, 0.3), 0, 0.081, -0.01), '#8a5a32', rand, 0.04),
      // curled sleigh runners in gold
      ...[-1, 1].map((s) => paint(place(new THREE.TorusGeometry(0.06, 0.008, 4, 10, Math.PI), s * 0.07, 0.11, 0.2, Math.PI / 2, 1, 0, 0), GOLD, rand)),
      paint(place(new THREE.CylinderGeometry(0.008, 0.01, 0.34, 6), 0, 0.25, 0.0), '#6b4a2b', rand),
      // gift-wrapped square sail with a white ribbon cross and bow
      paint(place(new THREE.BoxGeometry(0.2, 0.18, 0.012), 0, 0.26, 0.0), shade(color, 1.18), rand, 0.02),
      paint(place(new THREE.BoxGeometry(0.03, 0.18, 0.016), 0, 0.26, 0.0), ICING, rand),
      paint(place(new THREE.BoxGeometry(0.2, 0.03, 0.016), 0, 0.26, 0.0), ICING, rand),
      paint(place(new THREE.SphereGeometry(0.022, 6, 4), -0.02, 0.36, 0.0, 0, [1, 0.6, 0.6]), ICING, rand),
      paint(place(new THREE.SphereGeometry(0.022, 6, 4), 0.02, 0.36, 0.0, 0, [1, 0.6, 0.6]), ICING, rand),
      // lantern on the bow
      paint(place(new THREE.CylinderGeometry(0.004, 0.004, 0.08, 4), 0, 0.12, 0.22), '#3a2a1c', rand),
      paint(place(new THREE.BoxGeometry(0.03, 0.04, 0.03), 0, 0.17, 0.22), '#ffd76a', rand, 0),
      paint(place(new THREE.ConeGeometry(0.024, 0.02, 4), 0, 0.2, 0.22), '#2b2b2b', rand),
      // stacked presents in the stern
      paint(place(new THREE.BoxGeometry(0.07, 0.05, 0.06), -0.025, 0.11, -0.15), '#3fa65a', rand),
      paint(place(new THREE.BoxGeometry(0.05, 0.04, 0.05), 0.03, 0.105, -0.13, 0.4), MINT_RED, rand),
    ];
    return merge(parts).scale(1.15, 1.15, 1.15);
  });
}

export function iceBreaker(): THREE.BufferGeometry {
  return cached('pirate', () => {
    const rand = new Rand(17);
    const parts: THREE.BufferGeometry[] = [
      paint(hull(0.62, 0.23, 0.1), '#2b3a55', rand, 0.04, (_x, y) => (y > 0.085 ? '#cfe6ff' : null)),
      paint(place(new THREE.ConeGeometry(0.06, 0.16, 4), 0, 0.06, 0.34, 0, 1, Math.PI / 2), '#bfe4ff', rand, 0.06),   // ice ram
      paint(place(new THREE.BoxGeometry(0.18, 0.014, 0.42), 0, 0.101, -0.01), '#4a5a78', rand, 0.04),
      paint(place(new THREE.BoxGeometry(0.15, 0.07, 0.11), 0, 0.135, -0.21), '#33415e', rand),
      paint(place(new THREE.BoxGeometry(0.16, 0.02, 0.12), 0, 0.18, -0.21), ICING, rand),
    ];
    for (const [z, hgt, w] of [[0.07, 0.46, 0.28], [-0.1, 0.36, 0.22]] as const) {
      parts.push(paint(place(new THREE.CylinderGeometry(0.01, 0.012, hgt, 6), 0, 0.1 + hgt / 2, z), '#2b2b33', rand));
      parts.push(paint(place(new THREE.BoxGeometry(w, hgt * 0.55, 0.01), 0, 0.13 + hgt * 0.5, z), '#151c2c', rand, 0.04));
      parts.push(paint(place(new THREE.BoxGeometry(w + 0.01, 0.02, 0.014), 0, 0.13 + hgt * 0.77, z), ICING, rand));
    }
    // ice-blue snowflake emblem
    for (let i = 0; i < 3; i++) parts.push(paint(place(new THREE.BoxGeometry(0.11, 0.012, 0.012), 0, 0.37, 0.078, 0, 1, 0, (i * Math.PI) / 3), '#bfe4ff', rand, 0));
    // icicles along the gunwale
    for (let i = 0; i < 8; i++) for (const s of [-1, 1]) parts.push(paint(place(new THREE.ConeGeometry(0.008, 0.04, 4), s * 0.1, 0.07, -0.22 + i * 0.06, 0, 1, Math.PI), '#e6f4ff', rand));
    parts.push(paint(place(new THREE.BoxGeometry(0.004, 0.05, 0.07), 0, 0.6, 0.09), '#7fc8ff', rand));
    return merge(parts).scale(1.25, 1.25, 1.25);
  });
}

export function nutcracker(color: string, level: number, active: boolean): THREE.BufferGeometry {
  return cached(`k${color}${level}${active}`, () => {
    const rand = new Rand(19 + level);
    const tunic = active ? shade(color, 1.08) : shade(color, 0.6);
    const parts: THREE.BufferGeometry[] = [
      paint(place(new THREE.CylinderGeometry(0.1, 0.11, 0.03, 12), 0, 0.015, 0), shade(color, 0.55), rand),
      ...[-1, 1].map((s) => paint(place(new THREE.BoxGeometry(0.03, 0.08, 0.035), s * 0.022, 0.07, 0), '#1d1d24', rand)),     // boots/legs
      paint(place(new THREE.BoxGeometry(0.08, 0.075, 0.055), 0, 0.145, 0), tunic, rand, 0.03),                                 // tunic
      paint(place(new THREE.BoxGeometry(0.084, 0.012, 0.058), 0, 0.118, 0), ICING, rand),                                       // belt
      paint(place(new THREE.BoxGeometry(0.012, 0.06, 0.004), 0, 0.15, 0.029), GOLD, rand),                                     // buttons strip
      ...[-1, 1].map((s) => paint(place(new THREE.BoxGeometry(0.028, 0.012, 0.05), s * 0.052, 0.18, 0), GOLD, rand)),          // epaulets
      ...[-1, 1].map((s) => paint(place(new THREE.BoxGeometry(0.02, 0.065, 0.02), s * 0.053, 0.14, 0), tunic, rand)),          // arms
      paint(place(new THREE.BoxGeometry(0.055, 0.05, 0.05), 0, 0.21, 0), '#f1d2b0', rand, 0.02),                              // face
      paint(place(new THREE.BoxGeometry(0.058, 0.016, 0.052), 0, 0.19, 0.002), ICING, rand),                                  // beard
      ...[-1, 1].map((s) => paint(place(new THREE.BoxGeometry(0.008, 0.008, 0.004), s * 0.012, 0.222, 0.026), '#1d1d24', rand)),
      paint(place(new THREE.CylinderGeometry(0.03, 0.028, 0.07, 10), 0, 0.27, 0), '#1d1d24', rand),                          // shako
      paint(place(new THREE.BoxGeometry(0.026, 0.026, 0.006), 0, 0.27, 0.03), GOLD, rand),                                    // hat plate
    ];
    // rank: plumes on the shako
    for (let i = 0; i < level; i++) parts.push(paint(place(new THREE.ConeGeometry(0.01, 0.05, 5), (i - (level - 1) / 2) * 0.018, 0.325, 0), active ? MINT_RED : '#7a5a5a', rand));
    if (active) {
      // raised sabre + golden halo ring on the base
      parts.push(paint(place(new THREE.BoxGeometry(0.008, 0.13, 0.016), 0.065, 0.24, 0.02, 0, 1, 0, -0.15), '#e7eef6', rand, 0));
      parts.push(paint(place(new THREE.BoxGeometry(0.03, 0.008, 0.016), 0.058, 0.175, 0.02), GOLD, rand));
      parts.push(paint(place(new THREE.TorusGeometry(0.115, 0.01, 4, 20), 0, 0.034, 0, 0, 1, Math.PI / 2), '#ffe27a', rand, 0));
    } else {
      parts.push(paint(place(new THREE.BoxGeometry(0.008, 0.11, 0.016), 0.06, 0.1, 0.02), '#9aa3ad', rand, 0));
    }
    return merge(parts).scale(1.25, 1.25, 1.25);
  });
}

export function biscuitWall(color: string): THREE.BufferGeometry {
  return cached(`w${color}`, () => {
    const rand = new Rand(23);
    const parts: THREE.BufferGeometry[] = [];
    const n = 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, r = 0.27;
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      if (i % 2 === 0) {
        parts.push(...candyPost(rand, x, z, 0.026, 0.1, 0, 5));
        parts.push(paint(place(new THREE.SphereGeometry(0.03, 6, 4), x, 0.1, z, 0, [1, 0.6, 1]), ICING, rand));
      } else {
        parts.push(paint(place(new THREE.BoxGeometry(0.15, 0.06, 0.035), x, 0.03, z, a), '#d9a560', rand, 0.04));       // iced biscuit
        parts.push(paint(place(new THREE.BoxGeometry(0.152, 0.012, 0.038), x, 0.064, z, a), ICING, rand));
      }
    }
    parts.push(paint(place(new THREE.BoxGeometry(0.07, 0.016, 0.01), 0, 0.045, 0.29), shade(color, 1), rand));
    return merge(parts);
  });
}

export function gingerCathedral(trackColor: string): THREE.BufferGeometry {
  return cached(`m${trackColor}`, () => {
    const rand = new Rand(29);
    const parts: THREE.BufferGeometry[] = [
      paint(place(new THREE.BoxGeometry(0.08, 0.2, 0.08), -0.1, 0.1, -0.05), GINGER, rand, 0.04),
      paint(place(new THREE.BoxGeometry(0.088, 0.012, 0.088), -0.1, 0.2, -0.05), ICING, rand),
      paint(place(new THREE.ConeGeometry(0.06, 0.13, 4), -0.1, 0.27, -0.05, Math.PI / 4), trackColor, rand),
      paint(place(new THREE.BoxGeometry(0.03, 0.05, 0.004), -0.1, 0.13, -0.008), '#ffe08a', rand),
    ];
    // golden star on top
    for (let i = 0; i < 5; i++) parts.push(paint(place(new THREE.ConeGeometry(0.014, 0.04, 4), -0.1 + Math.sin((i / 5) * Math.PI * 2) * 0.016, 0.37 + Math.cos((i / 5) * Math.PI * 2) * 0.016, -0.05, 0, 1, 0, -(i / 5) * Math.PI * 2), GOLD, rand, 0));
    parts.push(paint(place(new THREE.SphereGeometry(0.014, 6, 4), -0.1, 0.37, -0.05), GOLD, rand, 0));
    return merge(parts).scale(1.3, 1.3, 1.3);
  });
}

export function toyPeddler(): THREE.BufferGeometry {
  return cached('merchant', () => {
    const rand = new Rand(31);
    const parts: THREE.BufferGeometry[] = [
      paint(place(new THREE.ConeGeometry(0.075, 0.2, 10), 0, 0.1, 0), '#b3202a', rand, 0.03),
      paint(place(new THREE.CylinderGeometry(0.077, 0.077, 0.016, 10), 0, 0.01, 0), ICING, rand),
      paint(place(new THREE.SphereGeometry(0.038, 8, 6), 0, 0.22, 0), '#f1d2b0', rand, 0.02),
      paint(place(new THREE.ConeGeometry(0.035, 0.05, 8), 0, 0.2, 0.02, 0, 1, Math.PI), ICING, rand),     // beard
      paint(place(new THREE.ConeGeometry(0.04, 0.09, 8), 0, 0.29, -0.005, 0, 1, -0.3), '#b3202a', rand),   // cap
      paint(place(new THREE.SphereGeometry(0.014, 6, 4), 0, 0.33, -0.03), ICING, rand),
      paint(place(new THREE.SphereGeometry(0.06, 8, 6), 0.075, 0.08, -0.04, 0, [1, 1.15, 1]), '#8a5a32', rand, 0.04),  // toy sack
      paint(place(new THREE.BoxGeometry(0.03, 0.03, 0.03), 0.07, 0.15, -0.04, 0.5), '#3fa65a', rand),
      paint(place(new THREE.ConeGeometry(0.015, 0.05, 5), 0.09, 0.15, -0.03), GOLD, rand),
    ];
    return merge(parts).scale(1.3, 1.3, 1.3);
  });
}

export function grumpySnowman(): THREE.BufferGeometry {
  const rand = new Rand(3);
  const snow = '#f4f8ff';
  const parts: THREE.BufferGeometry[] = [
    paint(place(new THREE.IcosahedronGeometry(0.12, 1), 0, 0.11, 0), snow, rand, 0.03),
    paint(place(new THREE.IcosahedronGeometry(0.088, 1), 0, 0.27, 0), snow, rand, 0.03),
    paint(place(new THREE.IcosahedronGeometry(0.064, 1), 0, 0.39, 0), snow, rand, 0.03),
    paint(place(new THREE.TorusGeometry(0.066, 0.016, 4, 12), 0, 0.335, 0, 0, 1, Math.PI / 2), '#3a2a4a', rand),    // dark scarf
    paint(place(new THREE.BoxGeometry(0.024, 0.07, 0.012), 0.04, 0.3, 0.06, 0, 1, 0, 0.2), '#3a2a4a', rand),
    paint(place(new THREE.ConeGeometry(0.012, 0.06, 5), 0, 0.39, 0.085, 0, 1, Math.PI / 2), '#e8742a', rand),       // carrot nose
    ...[-1, 1].map((s) => paint(place(new THREE.BoxGeometry(0.016, 0.012, 0.01), s * 0.024, 0.412, 0.057), '#ff5a3c', rand, 0)),   // glaring eyes
    ...[-1, 1].map((s) => paint(place(new THREE.BoxGeometry(0.03, 0.006, 0.01), s * 0.024, 0.428, 0.055, 0, 1, 0, s * -0.4), '#14121a', rand, 0)),  // angry brows
    paint(place(new THREE.TorusGeometry(0.022, 0.004, 3, 8, Math.PI), 0, 0.35, 0.058, 0, 1, 0, 0), '#14121a', rand, 0),  // frown
    paint(place(new THREE.CylinderGeometry(0.07, 0.07, 0.01, 12), 0, 0.445, 0), '#14121a', rand),                   // top hat
    paint(place(new THREE.CylinderGeometry(0.045, 0.048, 0.08, 12), 0, 0.49, 0), '#14121a', rand),
    paint(place(new THREE.CylinderGeometry(0.049, 0.049, 0.014, 12), 0, 0.46, 0), '#7a1c2a', rand),
    ...[0, 1, 2].map((i) => paint(place(new THREE.SphereGeometry(0.01, 5, 3), 0, 0.22 + i * 0.04, 0.085 - Math.abs(i - 1) * 0.004), '#14121a', rand, 0)),
    ...[-1, 1].map((s) => paint(place(new THREE.CylinderGeometry(0.006, 0.004, 0.14, 4), s * 0.12, 0.3, 0, 0, 1, 0, s * 1.0), '#5a3a22', rand)),     // stick arms
  ];
  return merge(parts);
}
