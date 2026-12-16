import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { TABLE_Y } from './layout';
import type { BorderId } from './theme';
import { Rand } from './util';

/**
 * Solid hexagonal tabletop frame.
 *
 * The frame body is a closed (r, y) profile polygon swept around the six corners of the flat-top
 * sea hexagon. Neighbouring sides share the exact corner vertices, so the miters are perfect and the
 * mesh is watertight: every edge belongs to exactly two triangles. Winding is checked through the
 * signed volume, so all normals face outward and the opaque material can use FrontSide culling.
 */

const CORNER0 = Math.PI / 6;
const TOP_Y = 0.2;
/** Decorative trim rises this far above the frame top (avoids z-fighting). */
export const TRIM_PROUD = 0.015;

/** Corner k of the frame hexagon at corner radius r (lathe convention: x = r·sin φ, z = r·cos φ). */
export function ringPoint(r: number, k: number, y = 0): THREE.Vector3 {
  const a = CORNER0 + (k * Math.PI) / 3;
  return new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a));
}

/** Point at fraction t along side k (corner k → corner k+1) at corner radius r. */
export function sidePoint(r: number, k: number, t: number, y = 0): THREE.Vector3 {
  return ringPoint(r, k, y).lerp(ringPoint(r, k + 1, y), t);
}

/** Yaw that aligns local +z with side k. */
export function sideYaw(k: number): number {
  const a = ringPoint(1, k), b = ringPoint(1, k + 1);
  return Math.atan2(b.x - a.x, b.z - a.z);
}

/** Signed volume of a triangle soup (positive when the winding is outward). */
export function signedVolume(g: THREE.BufferGeometry): number {
  const p = g.getAttribute('position');
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let v = 0;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    v += a.dot(b.clone().cross(c));
  }
  return v / 6;
}

/**
 * Sweep a closed profile around the hexagon. Returns a non-indexed, flat-shaded solid with UVs
 * (u = distance along the perimeter, v = distance along the profile; both in world units).
 */
export function sweepHexRing(profile: [number, number][]): THREE.BufferGeometry {
  const n = profile.length;
  const vAt: number[] = [0];
  for (let i = 0; i < n; i++) {
    const a = profile[i], b = profile[(i + 1) % n];
    vAt.push(vAt[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const pos: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = profile[i], b = profile[(i + 1) % n];
    for (let k = 0; k < 6; k++) {
      const A = ringPoint(a[0], k, a[1]), B = ringPoint(a[0], k + 1, a[1]);
      const C = ringPoint(b[0], k + 1, b[1]), D = ringPoint(b[0], k, b[1]);
      const uA = k * a[0], uB = (k + 1) * a[0], uC = (k + 1) * b[0], uD = k * b[0];
      const vA = vAt[i], vB = vAt[i + 1];
      pos.push(A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z, A.x, A.y, A.z, C.x, C.y, C.z, D.x, D.y, D.z);
      uv.push(uA, vA, uB, vA, uC, vB, uA, vA, uC, vB, uD, vB);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (signedVolume(g) < 0) {
    // flip every triangle (swap the 2nd and 3rd vertex) so normals point out of the solid
    const P = g.getAttribute('position') as THREE.BufferAttribute, U = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < P.count; i += 3) {
      for (const [attr, size] of [[P, 3], [U, 2]] as const) {
        for (let c = 0; c < size; c++) {
          const t = attr.array[(i + 1) * size + c];
          (attr.array as Float32Array)[(i + 1) * size + c] = attr.array[(i + 2) * size + c];
          (attr.array as Float32Array)[(i + 2) * size + c] = t;
        }
      }
    }
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Rectangular trim ring (solid) between radii r0..r1 and heights y0..y1. */
export function trimRing(r0: number, r1: number, y0: number, y1: number): THREE.BufferGeometry {
  return sweepHexRing([[r0, y0], [r1, y0], [r1, y1], [r0, y1]]);
}

/** Main body profile: an inner lip that drops below the water to the table, beveled top, splayed foot. */
export function bodyProfile(R: number): [number, number][] {
  const foot = TABLE_Y + 0.001;
  return [
    [R - 0.06, foot], [R + 1.02, foot], [R + 1.02, TABLE_Y + 0.06], [R + 0.97, 0.1],
    [R + 0.8, TOP_Y], [R + 0.06, TOP_Y], [R - 0.06, 0.12],
  ];
}

// ───────────────────────────── textures ─────────────────────────────

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, rand: Rand) => void, worldW: number, worldH: number, seed = 7): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx, new Rand(seed));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / worldW, 1 / worldH);
  t.anisotropy = 8;
  return t;
}

function grain(ctx: CanvasRenderingContext2D, rand: Rand, w: number, h: number, hue: number, sat: number, light: number, lines = 90, alpha = 0.35) {
  ctx.fillStyle = `hsl(${hue},${sat}%,${light}%)`;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < lines; i++) {
    ctx.strokeStyle = `hsla(${hue + rand.range(-4, 4)},${sat}%,${light + rand.range(-12, 8)}%,${rand.range(0.1, alpha)})`;
    ctx.lineWidth = rand.range(0.6, 2.6);
    ctx.beginPath();
    const y = rand.next() * h, ph = rand.next() * 6, amp = rand.range(1, 6);
    ctx.moveTo(0, y);
    for (let x = 0; x <= w; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.01 + ph) * amp);
    ctx.stroke();
  }
}

const TEX: Record<string, () => THREE.CanvasTexture> = {
  walnut: () => canvasTex(512, 256, (ctx, r) => grain(ctx, r, 512, 256, 24, 42, 27, 110, 0.4), 3, 1.5),
  mahogany: () => canvasTex(512, 256, (ctx, r) => grain(ctx, r, 512, 256, 358, 62, 26, 90, 0.35), 3, 1.5, 11),
  driftwood: () => canvasTex(512, 256, (ctx, r) => {
    grain(ctx, r, 512, 256, 35, 6, 52, 140, 0.5);
    for (let i = 0; i < 18; i++) { ctx.fillStyle = `rgba(60,50,40,${r.range(0.08, 0.2)})`; ctx.beginPath(); ctx.ellipse(r.next() * 512, r.next() * 256, r.range(4, 12), r.range(2, 4), 0, 0, 7); ctx.fill(); }
  }, 3, 1.5, 13),
  marble: () => canvasTex(512, 512, (ctx, r) => {
    const g = ctx.createLinearGradient(0, 0, 512, 512);
    g.addColorStop(0, '#f6f1e6'); g.addColorStop(1, '#e6dccb');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 14; i++) {
      ctx.strokeStyle = `rgba(${r.range(110, 150)},${r.range(105, 135)},${r.range(100, 125)},${r.range(0.15, 0.45)})`;
      ctx.lineWidth = r.range(0.6, 2.4);
      ctx.beginPath();
      let x = r.next() * 512, y = r.next() * 512;
      ctx.moveTo(x, y);
      for (let s = 0; s < 30; s++) { x += r.range(-10, 30); y += r.range(-20, 20); ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }, 2.5, 2.5, 17),
  obsidian: () => canvasTex(256, 256, (ctx, r) => {
    ctx.fillStyle = '#121116'; ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 40; i++) { ctx.strokeStyle = `rgba(120,110,150,${r.range(0.03, 0.1)})`; ctx.lineWidth = r.range(1, 3); ctx.beginPath(); ctx.moveTo(r.next() * 256, r.next() * 256); ctx.lineTo(r.next() * 256, r.next() * 256); ctx.stroke(); }
  }, 2, 2, 19),
  candy: () => canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = '#f7f3ee'; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#c4182f';
    for (let i = -256; i < 512; i += 64) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 26, 0); ctx.lineTo(i + 26 + 256, 256); ctx.lineTo(i + 256, 256); ctx.fill(); }
    ctx.fillStyle = '#2f8a52';
    for (let i = -256; i < 512; i += 64) { ctx.beginPath(); ctx.moveTo(i + 32, 0); ctx.lineTo(i + 38, 0); ctx.lineTo(i + 38 + 256, 256); ctx.lineTo(i + 32 + 256, 256); ctx.fill(); }
  }, 0.9, 0.9, 23),
  rope: () => canvasTex(64, 64, (ctx) => {
    ctx.fillStyle = '#a9895a'; ctx.fillRect(0, 0, 64, 64);
    for (let i = -64; i < 128; i += 16) {
      const g = ctx.createLinearGradient(i, 0, i + 16, 0);
      g.addColorStop(0, '#6e5532'); g.addColorStop(0.5, '#d8bd86'); g.addColorStop(1, '#6e5532');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 14, 0); ctx.lineTo(i + 14 + 64, 64); ctx.lineTo(i + 64, 64); ctx.fill();
    }
  }, 1, 1, 29),
  jade: () => canvasTex(256, 256, (ctx, r) => {
    ctx.fillStyle = '#2c9a6c'; ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 60; i++) { ctx.fillStyle = `rgba(${r.next() > 0.5 ? '220,255,235' : '10,60,40'},${r.range(0.04, 0.14)})`; ctx.beginPath(); ctx.arc(r.next() * 256, r.next() * 256, r.range(6, 30), 0, 7); ctx.fill(); }
  }, 1, 1, 31),
};

// ───────────────────────────── styles ─────────────────────────────

interface Style {
  body: () => THREE.MeshStandardMaterial;
  trim: () => THREE.MeshStandardMaterial;
  /** Inlay ring radii offsets from R (null = no inlay). */
  inlay: [number, number] | null;
  decorate?: (g: THREE.Group, R: number, trim: THREE.Material, rand: Rand) => void;
}

const opaque = (p: THREE.MeshPhysicalMaterialParameters) =>
  new THREE.MeshPhysicalMaterial({ transparent: false, opacity: 1, depthWrite: true, depthTest: true, side: THREE.FrontSide, ...p });

const metal = (color: string, roughness = 0.3) => opaque({ color, metalness: 0.92, roughness, envMapIntensity: 1.4 });

/** Merge standard (indexed or not) geometries after normalising attributes. */
function mergeStd(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const list = geoms.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    if (!n.getAttribute('uv')) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.getAttribute('position').count * 2), 2));
    if (!n.getAttribute('normal')) n.computeVertexNormals();
    for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
    return n;
  });
  const out = mergeGeometries(list)!;
  for (const g of geoms) g.dispose();
  return out;
}

function addMesh(g: THREE.Group, geom: THREE.BufferGeometry, mat: THREE.Material, name: string, shadow = true) {
  const m = new THREE.Mesh(geom, mat);
  m.name = name;
  m.castShadow = shadow;
  m.receiveShadow = true;
  g.add(m);
  return m;
}

/** Studs/rivets: small domed cylinders spaced along every side at corner radius r. */
function studs(R: number, r: number, perSide: number, size: number, y: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 6; k++) {
    for (let i = 0; i < perSide; i++) {
      const p = sidePoint(r, k, (i + 0.5) / perSide, y);
      const s = new THREE.SphereGeometry(size, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
      s.translate(p.x, p.y - size * 0.15, p.z);
      parts.push(s);
    }
  }
  void R;
  return mergeStd(parts);
}

const STYLES: Record<BorderId, Style> = {
  walnut: {
    body: () => opaque({ map: TEX.walnut(), color: '#c08a5c', roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.4, flatShading: true }),
    trim: () => metal('#d4a64a', 0.28),
    inlay: [0.4, 0.47],
    decorate: (g, R, trim) => {
      const caps: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 6; k++) {
        const p = ringPoint(R + 0.43, k, TOP_Y);
        const c = new THREE.CylinderGeometry(0.09, 0.1, 0.04, 6);
        c.translate(p.x, TOP_Y + TRIM_PROUD - 0.005, p.z);
        caps.push(c);
      }
      addMesh(g, mergeStd(caps), trim, 'frameCaps');
    },
  },
  marble: {
    body: () => opaque({ map: TEX.marble(), roughness: 0.18, clearcoat: 0.6, clearcoatRoughness: 0.15, flatShading: true }),
    trim: () => metal('#e2b84f', 0.22),
    inlay: [0.4, 0.46],
    decorate: (g, R, trim) => {
      const parts = [trimRing(R + 0.74, R + 0.8, TOP_Y - 0.02, TOP_Y + TRIM_PROUD), trimRing(R + 0.04, R + 0.1, TOP_Y - 0.02, TOP_Y + TRIM_PROUD)];
      for (let k = 0; k < 6; k++) {
        const p = ringPoint(R + 0.43, k, TOP_Y);
        const s = new THREE.SphereGeometry(0.075, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
        s.scale(1, 0.5, 1);
        s.translate(p.x, TOP_Y + 0.004, p.z);
        parts.push(s);
      }
      addMesh(g, mergeStd(parts), trim, 'frameFillets');
    },
  },
  obsidian: {
    body: () => opaque({ map: TEX.obsidian(), color: '#ffffff', roughness: 0.12, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, flatShading: true, envMapIntensity: 1.6 }),
    trim: () => metal('#c8723f', 0.32),
    inlay: [0.42, 0.48],
    decorate: (g, R, trim) => {
      const parts: THREE.BufferGeometry[] = [];
      // forged corner brackets: a chevron of two plates hugging each mitered corner + a boss
      for (let k = 0; k < 6; k++) {
        const tc = 0.3 / (R + 0.43);
        for (const [kk, t] of [[k, tc], [(k + 5) % 6, 1 - tc]] as const) {
          const p = sidePoint(R + 0.43, kk, t, TOP_Y);
          const b = new THREE.BoxGeometry(0.52, 0.035, 0.56);
          b.rotateY(sideYaw(kk));
          b.translate(p.x, TOP_Y + TRIM_PROUD - 0.0175, p.z);
          parts.push(b);
        }
        const c = ringPoint(R + 0.43, k, TOP_Y);
        const boss = new THREE.CylinderGeometry(0.1, 0.12, 0.06, 8);
        boss.translate(c.x, TOP_Y + 0.02, c.z);
        parts.push(boss);
      }
      parts.push(studs(R, R + 0.2, 9, 0.032, TOP_Y), studs(R, R + 0.68, 9, 0.032, TOP_Y));
      addMesh(g, mergeStd(parts), trim, 'frameBrackets');
    },
  },
  driftwood: {
    body: () => opaque({ map: TEX.driftwood(), color: '#b9b6b0', roughness: 0.92, flatShading: true }),
    trim: () => metal('#a8743a', 0.4),
    inlay: null,
    decorate: (g, R, trim) => {
      // braided rope coiled along the outer edge: two twisted strands on a rounded-hexagon path
      const pts: THREE.Vector3[] = [];
      const rr = R + 0.86;
      for (let k = 0; k < 6; k++) {
        for (let i = 0; i <= 8; i++) pts.push(sidePoint(rr, k, 0.04 + (0.92 * i) / 8, TOP_Y - 0.035));
      }
      const path = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
      const len = path.getLength();
      const ropeTex = TEX.rope();
      ropeTex.repeat.set(len / 0.11, 1);
      const ropeMat = opaque({ map: ropeTex, roughness: 0.95 });
      for (const ph of [0, Math.PI]) {
        const strand = new THREE.CatmullRomCurve3(
          Array.from({ length: 900 }, (_, i) => {
            const t = i / 900;
            const p = path.getPointAt(t);
            const tan = path.getTangentAt(t);
            const side = new THREE.Vector3(tan.z, 0, -tan.x).normalize();
            const a = t * len / 0.09 * Math.PI * 2 / 6 + ph;
            return p.addScaledVector(side, Math.cos(a) * 0.022).add(new THREE.Vector3(0, Math.sin(a) * 0.022, 0));
          }), true);
        addMesh(g, new THREE.TubeGeometry(strand, 1800, 0.034, 6, true), ropeMat, 'frameRope');
      }
      addMesh(g, studs(R, R + 0.18, 7, 0.04, TOP_Y), trim, 'frameStuds');
    },
  },
  jade: {
    body: () => opaque({ map: TEX.mahogany(), color: '#e06a5a', roughness: 0.25, clearcoat: 0.9, clearcoatRoughness: 0.12, flatShading: true }),
    trim: () => metal('#e2b84f', 0.22),
    inlay: null,
    decorate: (g, R, trim, rand) => {
      const jadeMat = opaque({ map: TEX.jade(), roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08, sheen: 0.3, envMapIntensity: 1.3 });
      const panels: THREE.BufferGeometry[] = [];
      const frames: THREE.BufferGeometry[] = [trimRing(R + 0.74, R + 0.79, TOP_Y - 0.02, TOP_Y + TRIM_PROUD), trimRing(R + 0.06, R + 0.11, TOP_Y - 0.02, TOP_Y + TRIM_PROUD)];
      for (let k = 0; k < 6; k++) {
        const yaw = sideYaw(k);
        for (const t of [0.27, 0.73]) {
          const p = sidePoint(R + 0.43, k, t, TOP_Y);
          const L = R * 0.36;
          const pan = new RoundedBoxGeometry(0.4, 0.06, L, 2, 0.025);
          pan.rotateY(yaw);
          pan.translate(p.x, TOP_Y + 0.012, p.z);
          panels.push(pan);
          const fr = new THREE.BoxGeometry(0.46, 0.03, L + 0.06);
          fr.rotateY(yaw);
          fr.translate(p.x, TOP_Y, p.z);
          frames.push(fr);
        }
      }
      void rand;
      addMesh(g, mergeStd(panels), jadeMat, 'frameJade');
      addMesh(g, mergeStd(frames), trim, 'frameGold');
    },
  },
  candy: {
    body: () => opaque({ map: TEX.candy(), roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.2, flatShading: true }),
    trim: () => metal('#e2b84f', 0.25),
    inlay: null,
    decorate: (g, R, trim) => {
      // thick frosting cap with drips over the inner lip
      const frost = opaque({ color: '#fbfdff', roughness: 0.75, sheen: 1, sheenColor: new THREE.Color('#cfe4ff'), flatShading: true });
      addMesh(g, sweepHexRing([[R + 0.03, TOP_Y - 0.03], [R + 0.83, TOP_Y - 0.03], [R + 0.83, TOP_Y + 0.02], [R + 0.7, TOP_Y + 0.045], [R + 0.15, TOP_Y + 0.045], [R + 0.03, TOP_Y + 0.02]]), frost, 'frameFrost');
      const drops: THREE.BufferGeometry[] = [];
      const rand = new Rand(41);
      for (let k = 0; k < 6; k++) {
        for (let i = 0; i < 10; i++) {
          const p = sidePoint(R + 0.06, k, (i + rand.range(0.2, 0.8)) / 10, TOP_Y - 0.02);
          const h = rand.range(0.05, 0.14);
          const d = new THREE.CapsuleGeometry(0.03, h, 3, 6);
          d.translate(p.x, TOP_Y - 0.02 - h / 2, p.z);
          drops.push(d);
        }
      }
      addMesh(g, mergeStd(drops), frost, 'frameDrips');
      // peppermint bosses at the corners with gold rims
      const mint = opaque({ map: peppermintTex(), roughness: 0.25, clearcoat: 1 });
      const discs: THREE.BufferGeometry[] = [], rims: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 6; k++) {
        const p = ringPoint(R + 0.43, k, TOP_Y);
        const d = new THREE.CylinderGeometry(0.16, 0.16, 0.06, 24);
        d.translate(p.x, TOP_Y + 0.06, p.z);
        discs.push(d);
        const ring = new THREE.TorusGeometry(0.16, 0.015, 6, 24);
        ring.rotateX(Math.PI / 2);
        ring.translate(p.x, TOP_Y + 0.06, p.z);
        rims.push(ring);
      }
      addMesh(g, mergeStd(discs), mint, 'frameMints');
      addMesh(g, mergeStd(rims), trim, 'frameMintRims');
    },
  },
};

function peppermintTex(): THREE.CanvasTexture {
  const t = canvasTex(128, 128, (ctx) => {
    ctx.fillStyle = '#fbf7f2'; ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#c4182f';
    for (let i = 0; i < 8; i++) {
      ctx.beginPath(); ctx.moveTo(64, 64);
      ctx.arc(64, 64, 64, (i / 8) * Math.PI * 2, (i / 8 + 1 / 16) * Math.PI * 2);
      ctx.fill();
    }
  }, 1, 1);
  t.repeat.set(1, 1);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Build the frame group for a border style at sea radius R. */
export function makeBorderFrame(R: number, style: BorderId = 'walnut'): THREE.Group {
  const st = STYLES[style] ?? STYLES.walnut;
  const g = new THREE.Group();
  g.name = 'seaFrame';
  g.userData.style = style;
  const bodyMat = st.body();
  const trimMat = st.trim();
  addMesh(g, sweepHexRing(bodyProfile(R)), bodyMat, 'frameBody');
  if (st.inlay) addMesh(g, trimRing(R + st.inlay[0], R + st.inlay[1], TOP_Y - 0.015, TOP_Y + TRIM_PROUD), trimMat, 'frameInlay', false);
  st.decorate?.(g, R, trimMat, new Rand(5));
  return g;
}

/** Dispose every geometry, material and texture under an object. */
export function disposeTree(o: THREE.Object3D) {
  const seen = new Set<unknown>();
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh && !(c as THREE.Points).isPoints) return;
    if (!seen.has(m.geometry)) { seen.add(m.geometry); m.geometry.dispose(); }
    if ((c as THREE.InstancedMesh).isInstancedMesh) (c as THREE.InstancedMesh).dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      if (seen.has(mat)) continue;
      seen.add(mat);
      for (const v of Object.values(mat)) if (v && (v as THREE.Texture).isTexture && !seen.has(v)) { seen.add(v); (v as THREE.Texture).dispose(); }
      mat.dispose();
    }
  });
}
