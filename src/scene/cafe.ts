import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TABLE_Y } from './layout';
import { sharedUniforms } from './materials';
import { oakTex, tex } from './tabletops';
import type { TabletopId } from './theme';
import { Rand, paint } from './util';

/**
 * "Corner Café" dioramas: the board sits on a café table by a big mullioned window that looks onto a
 * living city street. Everything is built in metres inside a group scaled by M (board units per metre).
 *
 * Draw-call budget (≈15): static interior (1), table top (1), glass (1), static street (1), emissive
 * bulbs/windows (1), sky (1), cars ×3, pedestrians ×2, halos (1), fairy lights (1), light pools (1), snow (1).
 * No extra scene lights are added: glow is emissive colour plus additive billboard sprites.
 */

export type CafeVariant = 'day' | 'night' | 'xmas';
export type Quality = 'high' | 'medium' | 'low';
export const CAFE_IDS: TabletopId[] = ['cafeDay', 'cafeNight', 'cafeXmas'];
export const isCafe = (id: TabletopId) => CAFE_IDS.includes(id);
const VARIANT: Record<string, CafeVariant> = { cafeDay: 'day', cafeNight: 'night', cafeXmas: 'xmas' };

/** Board units per metre: the board is ~0.6 m across, like a real one on a café table. */
const M = 30;

const COUNTS: Record<Quality, { cars: number; peds: number; snow: number }> = {
  high: { cars: 12, peds: 24, snow: 2500 },
  medium: { cars: 7, peds: 14, snow: 1500 },
  low: { cars: 4, peds: 8, snow: 600 },
};

interface Shade { dir: THREE.Vector3; amb: number; dif: number; tint: THREE.Color }
const SHADE: Record<CafeVariant, Shade> = {
  day: { dir: new THREE.Vector3(-0.35, 0.75, 0.55).normalize(), amb: 0.62, dif: 0.55, tint: new THREE.Color(1.04, 1.0, 0.93) },
  night: { dir: new THREE.Vector3(0.2, 0.9, 0.3).normalize(), amb: 0.2, dif: 0.1, tint: new THREE.Color(0.6, 0.66, 1.0) },
  xmas: { dir: new THREE.Vector3(0.2, 0.9, 0.3).normalize(), amb: 0.36, dif: 0.16, tint: new THREE.Color(0.74, 0.8, 1.0) },
};

const SKY: Record<CafeVariant, { top: string; horizon: string; ground: string; stars: number; glow: string }> = {
  day: { top: '#4f8fdc', horizon: '#d6e8f2', ground: '#b9c6cc', stars: 0, glow: '#fff1cf' },
  night: { top: '#070a26', horizon: '#2b2c5e', ground: '#151630', stars: 1, glow: '#000000' },
  xmas: { top: '#141f4a', horizon: '#6b6f9e', ground: '#3a3d5e', stars: 0.35, glow: '#000000' },
};

const BUILDING = ['#b5523b', '#d9c7a3', '#8aa38b', '#c47a4a', '#6f86a6', '#e0b46a', '#a3a09a', '#9b5f4e', '#c9b9d0'];
const AWNING = ['#7a2430', '#24534a', '#2d3f66', '#a8752a', '#5a3a6a', '#3d6b3a'];
const CAR = ['#8c2f2f', '#2f4f6f', '#c9c3b5', '#3a5a40', '#5a5a5a', '#b0884a', '#1f2a33', '#7a8a99', '#6b4a5a', '#d8d2c4'];
const COAT = ['#7a3b3b', '#3b4f7a', '#556b4a', '#8a7a5a', '#2f2f35', '#a05a3a', '#5a4a6a', '#c9a24a', '#40636b', '#8c8c8c'];
const FAIRY = ['#ff4a4a', '#ffd23a', '#3ad06a', '#4aa8ff', '#ff7ad9', '#ffb050'];

type Geo = THREE.BufferGeometry;
const bx = (w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): Geo => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  return g.translate(x, y, z);
};

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _col = new THREE.Color();

/** Non-indexed position+color geometry with lighting baked into per-face colours (for unlit exterior materials). */
function bake(geom: Geo, color: THREE.ColorRepresentation, sh: Shade | null, rand?: Rand, fn?: (x: number, y: number, z: number) => THREE.ColorRepresentation | null): Geo {
  const g = geom.index ? geom.toNonIndexed() : geom;
  if (g !== geom) geom.dispose();
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const pos = g.getAttribute('position');
  const cols = new Float32Array(pos.count * 3);
  const base = new THREE.Color(color);
  for (let i = 0; i < pos.count; i += 3) {
    _a.fromBufferAttribute(pos, i); _b.fromBufferAttribute(pos, i + 1); _c.fromBufferAttribute(pos, i + 2);
    let c = base;
    if (fn) { const o = fn((_a.x + _b.x + _c.x) / 3, (_a.y + _b.y + _c.y) / 3, (_a.z + _b.z + _c.z) / 3); if (o !== null) c = _col.set(o); }
    let k = rand ? 1 + (rand.next() * 2 - 1) * 0.05 : 1;
    let tr = 1, tg = 1, tb = 1;
    if (sh) {
      _b.sub(_a); _c.sub(_a); _b.cross(_c).normalize();
      k *= sh.amb + 0.12 * Math.max(0, _b.y) + sh.dif * Math.max(0, _b.dot(sh.dir));
      tr = sh.tint.r; tg = sh.tint.g; tb = sh.tint.b;
    }
    for (let j = 0; j < 3; j++) {
      cols[(i + j) * 3] = c.r * k * tr; cols[(i + j) * 3 + 1] = c.g * k * tg; cols[(i + j) * 3 + 2] = c.b * k * tb;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

function mergeAll(list: Geo[], normals: boolean): Geo {
  const m = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  if (!m) throw new Error('café merge failed');
  if (normals) m.computeVertexNormals();
  m.computeBoundingSphere();
  return m;
}

// ───────────────────────────── shaders ─────────────────────────────

/** Additive glow sprites, instanced. BILLBOARD faces the camera; otherwise lies in the instance's XZ plane. */
function haloMaterial(opts: { billboard: boolean; twinkle: number; intensity: number; soft?: boolean }) {
  return new THREE.ShaderMaterial({
    defines: opts.billboard ? { BILLBOARD: '' } : {},
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uTime: sharedUniforms.uTime, uTwinkle: { value: opts.twinkle }, uIntensity: { value: opts.intensity }, uSoft: { value: opts.soft ? 1 : 0 } },
    vertexShader: /* glsl */ `
      uniform float uTime; uniform float uTwinkle;
      varying vec2 vUv; varying vec3 vCol; varying float vK;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vCol = instanceColor;
        #else
          vCol = vec3(1.0);
        #endif
        vec3 c = instanceMatrix[3].xyz;
        float ph = fract(sin(dot(c, vec3(12.9898, 78.233, 37.719))) * 43758.5453) * 6.2831;
        float tw = 0.5 + 0.5 * sin(uTime * (1.3 + ph * 0.35) + ph * 3.0);
        vK = mix(1.0, 0.25 + 0.75 * tw * tw, uTwinkle);
        #ifdef BILLBOARD
          mat4 m = modelViewMatrix * instanceMatrix;
          vec4 mv = m * vec4(0.0, 0.0, 0.0, 1.0);
          mv.xy += position.xy * length(m[0].xyz);
          gl_Position = projectionMatrix * mv;
        #else
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        #endif
      }`,
    fragmentShader: /* glsl */ `
      uniform float uIntensity; uniform float uSoft;
      varying vec2 vUv; varying vec3 vCol; varying float vK;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        if (d > 1.0) discard;
        float glow = exp(-d * d * 4.5) * (1.0 - d);
        float core = smoothstep(0.22, 0.0, d) * (1.0 - uSoft);
        gl_FragColor = vec4(vCol * (glow * 0.75 + core * 1.6) * uIntensity * vK, 1.0);
      }`,
  });
}

function skyMaterial(v: CafeVariant) {
  const s = SKY[v];
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color(s.top) }, uHorizon: { value: new THREE.Color(s.horizon) }, uGround: { value: new THREE.Color(s.ground) },
      uGlow: { value: new THREE.Color(s.glow) }, uStars: { value: s.stars }, uTime: sharedUniforms.uTime,
    },
    vertexShader: /* glsl */ `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uHorizon, uGround, uGlow; uniform float uStars, uTime; varying vec3 vDir;
      float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = d.y > 0.0 ? mix(uHorizon, uTop, smoothstep(0.0, 0.55, d.y)) : mix(uHorizon, uGround, smoothstep(0.0, 0.08, -d.y));
        col += uGlow * pow(max(0.0, dot(d, normalize(vec3(-0.45, 0.35, -0.8)))), 6.0) * 0.35;
        if (uStars > 0.0 && d.y > 0.04) {
          vec3 q = d * 160.0; vec3 id = floor(q); float r = h3(id);
          if (r > 0.985) {
            float f = length(fract(q) - 0.5);
            float tw = 0.65 + 0.35 * sin(uTime * (1.0 + r * 3.0) + r * 50.0);
            col += vec3(0.9, 0.92, 1.0) * smoothstep(0.22, 0.0, f) * uStars * tw * smoothstep(0.04, 0.25, d.y);
          }
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function snowPoints(count: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const rand = new Rand(4242);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = rand.range(x0, x1); pos[i * 3 + 1] = rand.range(y0, y1); pos[i * 3 + 2] = rand.range(z0, z1);
    seed[i] = rand.next();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: sharedUniforms.uTime, uScale: { value: window.innerHeight }, uY: { value: new THREE.Vector2(y0, y1 - y0) }, uM: { value: M } },
    vertexShader: /* glsl */ `
      attribute float aSeed; uniform float uTime, uScale, uM; uniform vec2 uY; varying float vA;
      void main() {
        vec3 p = position;
        p.y = uY.x + mod(p.y - uY.x - uTime * (0.55 + aSeed * 0.6), uY.y);
        p.x += sin(uTime * (0.5 + aSeed) + aSeed * 40.0) * 0.35;
        p.z += cos(uTime * (0.4 + aSeed * 0.7) + aSeed * 17.0) * 0.25;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = max(1.0, (0.035 + aSeed * 0.05) * uM * uScale / -mv.z);
        vA = smoothstep(0.0, 0.6, p.y - uY.x) * (1.0 - smoothstep(uY.y - 1.5, uY.y, p.y - uY.x));
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.12, d) * vA * 0.85;
        if (a < 0.01) discard;
        gl_FragColor = vec4(0.93, 0.96, 1.0, a);
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 1;
  pts.name = 'cafe-snow';
  return pts;
}

// ───────────────────────────── builder ─────────────────────────────

interface Glow { x: number; y: number; z: number; s: number; c: string }

/**
 * Build a café diorama for a board of frame radius R (board units). The returned group exposes
 * `userData.update(time)` to animate traffic and `userData.setScale(px)` for snow point sizing.
 */
export function makeCafe(id: TabletopId, R: number, quality: Quality): THREE.Group {
  const v = VARIANT[id] ?? 'day';
  const xmas = v === 'xmas', dark = v !== 'day';
  const sh = SHADE[v];
  const counts = COUNTS[quality];
  const rand = new Rand(v === 'day' ? 11 : v === 'night' ? 23 : 37);

  const root = new THREE.Group();
  root.name = 'tabletop';
  root.userData.id = id;
  const g = new THREE.Group();
  g.scale.setScalar(M);
  g.position.y = TABLE_Y;
  root.add(g);

  // Room metrics (metres). Walls sit beyond the camera's maximum orbit (≈1.1·k m), scaled with the board.
  const hx = (R + 6.5) / M, hz = (R + 4.2) / M;
  const wallZ = -5.5 * R / M, sideX = 7 * R / M, backZ = 7 * R / M;
  const floorY = -0.76, ceilY = 2.1;
  const wx = Math.min(sideX - 0.45, 1.55), sillY = -0.3, topY = 1.75, transY = topY - 0.38;
  const depth = backZ - wallZ, zc = (backZ + wallZ) / 2;

  const I: Geo[] = [], E: Geo[] = [], G: Geo[] = [];
  const addI = (geo: Geo, col: THREE.ColorRepresentation, fn?: (x: number, y: number, z: number) => THREE.ColorRepresentation | null) => I.push(paint(geo, col, rand, 0.035, fn));
  const addE = (geo: Geo, col: THREE.ColorRepresentation, fn?: (x: number, y: number, z: number) => THREE.ColorRepresentation | null) => E.push(bake(geo, col, sh, rand, fn));
  const addG = (geo: Geo, col: THREE.ColorRepresentation) => G.push(bake(geo, col, null));
  const halos: Glow[] = [], fairies: Glow[] = [], pools: Glow[] = [];

  // ── café table (textured top + merged apron/legs)
  const oak = oakTex();
  const topMap = tex(oak, 1);
  topMap.repeat.set((2 * hx) / 0.78, (2 * hz) / 0.78);
  const bumpMap = tex(oak, 1, false);
  bumpMap.repeat.copy(topMap.repeat);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(2 * hx, 2 * hz).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: topMap, bumpMap, bumpScale: 0.6, color: '#f6d2a8', roughness: 0.55, envMapIntensity: 0.45 }));
  top.receiveShadow = true;
  top.name = 'cafe-table';
  g.add(top);
  addI(bx(2 * hx + 0.02, 0.035, 2 * hz + 0.02, 0, -0.0185, 0), '#6b3f22');
  addI(bx(2 * hx - 0.1, 0.07, 2 * hz - 0.1, 0, -0.07, 0), '#4e2c16');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) addI(bx(0.06, 0.72, 0.06, sx * (hx - 0.09), floorY + 0.36, sz * (hz - 0.09)), '#4a2a15');

  // ── chairs: low-poly, empty, angled, pulled out from the left and right ends (below the board silhouette)
  const chair = (x: number, z: number, yaw: number, col = '#7a4a28') => {
    const sy = 0.46;
    const parts = [
      bx(0.44, 0.04, 0.42, 0, sy, 0),
      ...[-1, 1].flatMap((a) => [-1, 1].map((b) => bx(0.035, sy, 0.035, a * 0.19, sy / 2, b * 0.18))),
      bx(0.035, 0.5, 0.035, -0.19, sy + 0.25, -0.19), bx(0.035, 0.5, 0.035, 0.19, sy + 0.25, -0.19),
      ...[0, 1, 2].map((i) => bx(0.4, 0.05, 0.02, 0, sy + 0.2 + i * 0.12, -0.19)),
    ];
    for (const p of parts) { p.rotateY(yaw); p.translate(x, floorY, z); addI(p, col); }
  };
  const cx = hx + 0.3;
  chair(cx, 0.1, -Math.PI / 2 + 0.42);
  chair(-cx, -0.12, Math.PI / 2 + 0.36);

  // ── mug & saucer, well clear of the border
  const mx = -(R + 3.3) / M, mz = (R * 0.55) / M;
  addI(new THREE.CylinderGeometry(0.075, 0.064, 0.012, 24).translate(mx, 0.006, mz), xmas ? '#f4efe8' : '#efe9de');
  const stripes = (x: number, y: number) => (Math.floor((y - 0.012) / 0.016) % 2 === 0 ? '#c4202f' : '#f6f1ea');
  addI(new THREE.CylinderGeometry(0.042, 0.037, 0.09, 20, 6, true).translate(mx, 0.057, mz), '#f2ede4', xmas ? stripes : undefined);
  addI(new THREE.CylinderGeometry(0.0395, 0.0395, 0.002, 20).translate(mx, 0.094, mz), '#4a2a14');
  addI(new THREE.CylinderGeometry(0.036, 0.036, 0.004, 16).translate(mx, 0.014, mz), '#e8e2d6');
  addI(new THREE.TorusGeometry(0.024, 0.0075, 6, 12, Math.PI).rotateZ(Math.PI / 2).translate(mx - 0.041, 0.06, mz), xmas ? '#c4202f' : '#f2ede4');
  addI(bx(0.11, 0.004, 0.012, mx + 0.03, 0.014, mz + 0.05, 0.5), '#b9b4ab'); // spoon

  // ── floor planks, walls, wainscoting, ceiling
  const planks = Math.ceil(depth / 0.14);
  for (let i = 0; i < planks; i++) addI(bx(2 * sideX, 0.02, 0.14, 0, floorY - 0.01, wallZ + 0.07 + i * 0.14), i % 2 ? '#7a4a2b' : '#6a3f24');
  const wallCol = '#dccbad', wainCol = '#2e4a3b', railCol = '#6b4026';
  const wain = 0.95;
  for (const sx of [-1, 1]) {
    addI(bx(0.05, ceilY - floorY - wain, depth, sx * sideX, (ceilY + floorY + wain) / 2, zc), wallCol);
    addI(bx(0.06, wain, depth, sx * (sideX - 0.005), floorY + wain / 2, zc), wainCol);
    addI(bx(0.09, 0.045, depth, sx * (sideX - 0.02), floorY + wain, zc), railCol);
    for (let z = wallZ + 0.35; z < backZ - 0.2; z += 0.42) addI(bx(0.075, wain - 0.12, 0.03, sx * (sideX - 0.01), floorY + wain / 2, z), '#294234');
    // framed prints
    for (const z of [wallZ + depth * 0.3, wallZ + depth * 0.62]) {
      addI(bx(0.03, 0.52, 0.42, sx * (sideX - 0.03), 1.0, z), '#3a2a1a');
      addI(bx(0.02, 0.42, 0.32, sx * (sideX - 0.045), 1.0, z), rand.pick(['#c9a56a', '#7d9fb0', '#b8795a', '#a3b58a']));
    }
  }
  addI(bx(2 * sideX, ceilY - floorY - wain, 0.05, 0, (ceilY + floorY + wain) / 2, backZ), wallCol);
  addI(bx(2 * sideX, wain, 0.06, 0, floorY + wain / 2, backZ - 0.005), wainCol);
  addI(bx(2 * sideX, 0.045, 0.09, 0, floorY + wain, backZ - 0.02), railCol);
  addI(bx(2 * sideX, 0.05, depth, 0, ceilY + 0.025, zc), '#ece0c8');
  for (let x = -sideX + 0.4; x < sideX; x += 0.8) addI(bx(0.1, 0.09, depth, x, ceilY - 0.045, zc), '#5a3a22');

  // window wall with a big opening
  const wt = 0.25, wzc = wallZ - wt / 2;
  addI(bx(sideX - wx, ceilY - floorY, wt, -(sideX + wx) / 2, (ceilY + floorY) / 2, wzc), wallCol);
  addI(bx(sideX - wx, ceilY - floorY, wt, (sideX + wx) / 2, (ceilY + floorY) / 2, wzc), wallCol);
  addI(bx(2 * wx, ceilY - topY, wt, 0, (ceilY + topY) / 2, wzc), wallCol);
  addI(bx(2 * wx, sillY - floorY, wt, 0, (sillY + floorY) / 2, wzc), wainCol);
  for (const sx of [-1, 1]) {
    addI(bx(sideX - wx, wain, 0.03, sx * (sideX + wx) / 2, floorY + wain / 2, wallZ + 0.015), wainCol);
    addI(bx(sideX - wx, 0.045, 0.07, sx * (sideX + wx) / 2, floorY + wain, wallZ + 0.03), railCol);
  }
  // mullioned frame
  const fc = '#1f3a2e', fy = (sillY + topY) / 2, fh = topY - sillY;
  addI(bx(0.09, fh + 0.09, 0.14, -wx, fy, wallZ - 0.06), fc);
  addI(bx(0.09, fh + 0.09, 0.14, wx, fy, wallZ - 0.06), fc);
  addI(bx(2 * wx + 0.09, 0.09, 0.14, 0, topY, wallZ - 0.06), fc);
  addI(bx(2 * wx + 0.24, 0.05, 0.32, 0, sillY - 0.02, wallZ + 0.04), '#6b4026');
  for (let i = 1; i < 4; i++) addI(bx(0.045, fh, 0.07, -wx + (2 * wx * i) / 4, fy, wallZ - 0.1), fc);
  addI(bx(2 * wx, 0.045, 0.07, 0, transY, wallZ - 0.1), fc);
  for (let i = 1; i < 8; i++) if (i % 2) addI(bx(0.03, topY - transY, 0.06, -wx + (2 * wx * i) / 8, (topY + transY) / 2, wallZ - 0.1), fc);

  const glass = new THREE.Mesh(new THREE.PlaneGeometry(2 * wx, fh).translate(0, fy, wallZ - 0.1),
    new THREE.MeshBasicMaterial({ color: v === 'day' ? '#d6ecf4' : v === 'night' ? '#26334f' : '#a9bede', transparent: true, opacity: v === 'day' ? 0.1 : 0.2, depthWrite: false, side: THREE.DoubleSide }));
  glass.renderOrder = 2;
  glass.name = 'cafe-glass';
  g.add(glass);

  // back counter, espresso machine, chalk menu, shelves
  addI(bx(2.0, 1.0, 0.6, 0, floorY + 0.5, backZ - 0.32), '#5a3520');
  addI(bx(2.06, 0.04, 0.66, 0, floorY + 1.02, backZ - 0.32), '#d4c6ad');
  addI(bx(0.5, 0.42, 0.34, 0.45, floorY + 1.25, backZ - 0.3), '#b0b2b4');
  addI(bx(0.42, 0.06, 0.3, 0.45, floorY + 1.49, backZ - 0.3), '#7a2a24');
  for (let i = 0; i < 5; i++) addI(new THREE.CylinderGeometry(0.035, 0.03, 0.08, 10).translate(-0.6 + i * 0.12, floorY + 1.08, backZ - 0.2), '#f0ebe2');
  addI(bx(1.2, 0.7, 0.02, -0.35, floorY + 1.85, backZ - 0.03), '#1d2420');
  for (let i = 0; i < 6; i++) addI(bx(0.4 + rand.next() * 0.5, 0.018, 0.005, -0.5 + rand.range(-0.05, 0.05), floorY + 2.08 - i * 0.09, backZ - 0.042), '#e8e4da');
  for (const sx of [-1, 1]) {
    addI(bx(0.6, 0.03, 0.22, sx * 1.35, floorY + 1.6, backZ - 0.12), '#6b4026');
    for (let i = 0; i < 4; i++) addI(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 10).translate(sx * 1.35 - 0.2 + i * 0.13, floorY + 1.69, backZ - 0.12), rand.pick(['#c9a24e', '#7a4a2a', '#4e7a5a', '#d8cfbf']));
  }
  // two small side tables in the back corners
  for (const sx of [-1, 1]) {
    const tx = sx * (sideX - 0.55), tz = backZ - 1.05;
    addI(new THREE.CylinderGeometry(0.32, 0.32, 0.035, 20).translate(tx, floorY + 0.74, tz), '#7a4a28');
    addI(new THREE.CylinderGeometry(0.03, 0.03, 0.72, 8).translate(tx, floorY + 0.37, tz), '#2a2a2a');
    addI(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 12).translate(tx, floorY + 0.015, tz), '#2a2a2a');
    chair(tx, tz + 0.5, Math.PI + 0.3 * sx, '#6e4224');
    chair(tx - sx * 0.5, tz - 0.1, sx * Math.PI / 2 - 0.2, '#6e4224');
  }

  // pendant lamps hang above the camera's orbit zone
  const lampY = 1.35, kk = R / 8.4;
  for (const lx of [-0.55 * kk, 0, 0.55 * kk]) {
    addI(bx(0.008, ceilY - lampY, 0.008, lx, (ceilY + lampY) / 2, 0), '#1b1b1b');
    addI(new THREE.CylinderGeometry(0.03, 0.17, 0.18, 14, 1, true).translate(lx, lampY - 0.09, 0), '#b08a3e');
    addG(new THREE.SphereGeometry(0.045, 10, 8).translate(lx, lampY - 0.15, 0), dark ? '#ffcf86' : '#fff0d0');
    halos.push({ x: lx, y: lampY - 0.17, z: 0, s: dark ? 1.1 : 0.6, c: dark ? '#ffb260' : '#ffe2b0' });
  }

  // corner: Christmas tree, or a potted fig
  const tx0 = -sideX + 0.42, tz0 = wallZ + 0.42;
  if (xmas) {
    addI(new THREE.CylinderGeometry(0.16, 0.13, 0.22, 10).translate(tx0, floorY + 0.11, tz0), '#8a2a24');
    addI(new THREE.CylinderGeometry(0.04, 0.05, 0.25, 6).translate(tx0, floorY + 0.3, tz0), '#4a2e1a');
    const tiers = [[0.46, 0.55, 0.42], [0.37, 0.48, 0.72], [0.27, 0.42, 0.98], [0.16, 0.36, 1.22]];
    for (const [r, h, y] of tiers) addI(new THREE.ConeGeometry(r, h, 9).translate(tx0, floorY + y + h / 2, tz0), '#1f5a32');
    addG(new THREE.OctahedronGeometry(0.06).translate(tx0, floorY + 1.62, tz0), '#ffe27a');
    halos.push({ x: tx0, y: floorY + 1.62, z: tz0, s: 0.75, c: '#ffd860' });
    for (let i = 0; i < 44; i++) {
      const t = i / 44, a = t * Math.PI * 9, y = 0.45 + t * 1.1, rr = 0.44 * (1 - t * 0.78) + 0.02;
      fairies.push({ x: tx0 + Math.sin(a) * rr, y: floorY + y, z: tz0 + Math.cos(a) * rr, s: 0.07, c: FAIRY[i % FAIRY.length] });
    }
  } else {
    addI(new THREE.CylinderGeometry(0.17, 0.13, 0.34, 10).translate(tx0, floorY + 0.17, tz0), '#b8653a');
    addI(new THREE.CylinderGeometry(0.02, 0.03, 0.6, 6).translate(tx0, floorY + 0.6, tz0), '#5a3a22');
    for (let i = 0; i < 7; i++) addI(new THREE.IcosahedronGeometry(0.2 + rand.next() * 0.1, 0).translate(tx0 + rand.range(-0.18, 0.18), floorY + 0.95 + rand.range(0, 0.45), tz0 + rand.range(-0.18, 0.18)), '#3f6e34');
  }
  // second plant by the right edge of the window
  addI(new THREE.CylinderGeometry(0.13, 0.1, 0.28, 10).translate(sideX - 0.35, floorY + 0.14, wallZ + 0.35), '#3a4a5a');
  for (let i = 0; i < 6; i++) addI(new THREE.ConeGeometry(0.05, 0.6, 4).rotateZ(rand.range(-0.4, 0.4)).rotateX(rand.range(-0.4, 0.4)).translate(sideX - 0.35, floorY + 0.55, wallZ + 0.35), '#4c7a3a');

  // Christmas window dressing: garland, fairy lights, wreath
  if (xmas) {
    const gy = topY + 0.08, gz = wallZ + 0.06;
    for (let i = 0; i <= 90; i++) {
      const t = i / 90, x = -wx - 0.08 + t * (2 * wx + 0.16), y = gy - 0.13 * Math.abs(Math.sin(t * Math.PI * 3));
      addI(new THREE.IcosahedronGeometry(0.05 + rand.next() * 0.02, 0).translate(x + rand.range(-0.02, 0.02), y + rand.range(-0.02, 0.02), gz + rand.range(-0.02, 0.03)), rand.next() > 0.5 ? '#1d5230' : '#24633a');
      if (i % 9 === 4) addI(new THREE.IcosahedronGeometry(0.03, 1).translate(x, y - 0.06, gz + 0.03), i % 18 === 4 ? '#c4202f' : '#d8b24a');
      if (i % 2 === 0) fairies.push({ x, y: y - 0.03, z: gz + 0.05, s: 0.06, c: FAIRY[(i / 2) % FAIRY.length] });
    }
    // warm-white string around the frame
    for (let i = 0; i < 26; i++) for (const sx of [-1, 1]) fairies.push({ x: sx * (wx + 0.07), y: sillY + 0.05 + (i / 25) * (fh - 0.1), z: wallZ + 0.03, s: 0.05, c: '#ffd9a0' });
    for (let i = 0; i < 30; i++) fairies.push({ x: -wx + (i / 29) * 2 * wx, y: sillY + 0.03, z: wallZ + 0.14, s: 0.05, c: '#ffd9a0' });
    // wreath on the centre mullion
    const wy = transY - 0.32, wz = wallZ - 0.04;
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2;
      addI(new THREE.IcosahedronGeometry(0.045, 0).translate(Math.cos(a) * 0.17, wy + Math.sin(a) * 0.17, wz + rand.range(0, 0.02)), i % 2 ? '#1d5230' : '#24633a');
      if (i % 5 === 2) addI(new THREE.IcosahedronGeometry(0.018, 0).translate(Math.cos(a) * 0.2, wy + Math.sin(a) * 0.2, wz + 0.04), '#c4202f');
    }
    addI(bx(0.12, 0.07, 0.03, 0, wy - 0.18, wz + 0.05, 0), '#b81c2a');
    addI(bx(0.03, 0.14, 0.02, -0.03, wy - 0.26, wz + 0.05).rotateZ(0), '#b81c2a');
  }

  // ── the street (exterior, lighting baked into vertex colours)
  const wallOut = wallZ - wt, curbN = wallOut - 3.0, curbF = curbN - 7.0, facade = curbF - 3.0;
  const swY = floorY - 1.05, roadY = swY - 0.15, XS = 60;
  // the café sits a few steps above the street: plinth under the window wall
  addE(bx(2 * XS, floorY - swY + 0.02, wt, 0, (floorY + swY) / 2, wzc), '#8a7f72');
  addE(bx(2 * XS, 0.3, 3.0, 0, swY - 0.15, (wallOut + curbN) / 2), '#a9a49c');
  addE(bx(2 * XS, 0.3, 3.0, 0, swY - 0.15, (curbF + facade) / 2), '#a9a49c');
  for (let x = -40; x <= 40; x += 1.5) {
    addE(bx(0.03, 0.006, 3.0, x, swY + 0.003, (wallOut + curbN) / 2), '#8c877f');
    addE(bx(0.03, 0.006, 3.0, x + 0.75, swY + 0.003, (curbF + facade) / 2), '#8c877f');
  }
  addE(bx(2 * XS, 0.18, 0.22, 0, swY - 0.08, curbN + 0.11), '#cbc6bd');
  addE(bx(2 * XS, 0.18, 0.22, 0, swY - 0.08, curbF - 0.11), '#cbc6bd');
  addE(bx(2 * XS, 0.1, 7.0, 0, roadY - 0.05, (curbN + curbF) / 2), '#3d3f44');
  const mid = (curbN + curbF) / 2;
  for (let x = -XS; x < XS; x += 6) addE(bx(3, 0.012, 0.12, x, roadY + 0.006, mid), '#e6dcb8');
  addE(bx(2 * XS, 0.012, 0.1, 0, roadY + 0.006, curbN - 0.4), '#d8d6cf');
  addE(bx(2 * XS, 0.012, 0.1, 0, roadY + 0.006, curbF + 0.4), '#d8d6cf');
  for (let z = curbN - 0.8; z > curbF + 0.6; z -= 1.0) addE(bx(3.0, 0.014, 0.5, -9, roadY + 0.007, z), '#e2e0da');
  if (xmas) {
    for (const z of [curbN - 0.25, curbF + 0.25]) for (let x = -XS; x < XS; x += 2.5) addE(bx(2.6, 0.05 + rand.next() * 0.07, 0.32 + rand.next() * 0.12, x + rand.range(-0.3, 0.3), roadY + 0.04, z), '#eef3fb');
    for (const z of [wallOut - 0.35, facade + 0.4]) for (let x = -XS; x < XS; x += 2.0) addE(bx(2.1, 0.06 + rand.next() * 0.08, 0.6 + rand.next() * 0.3, x, swY + 0.04, z), '#f2f6fc');
  }

  // buildings across the street
  for (let x = -XS; x < XS;) {
    const w = rand.range(6, 10), floors = 3 + Math.floor(rand.next() * 3), h = 3.6 + (floors - 1) * 3.2 + 0.6;
    const bxc = x + w / 2, col = rand.pick(BUILDING);
    addE(bx(w - 0.06, h, 10, bxc, swY + h / 2, facade - 5), col);
    addE(bx(w, 0.35, 0.5, bxc, swY + h - 0.2, facade + 0.1), '#e6dfd2');
    addE(bx(w, 0.18, 0.35, bxc, swY + 3.55, facade + 0.08), '#d8d0c2');
    if (xmas) {
      addE(bx(w - 0.06, 0.2, 10, bxc, swY + h + 0.1, facade - 5), '#f4f7fc');
      addE(bx(w, 0.08, 0.5, bxc, swY + h + 0.0, facade + 0.12), '#f4f7fc');
      addE(bx(w, 0.06, 0.35, bxc, swY + 3.67, facade + 0.08), '#f4f7fc');
    }
    // shopfront
    const sw = w * 0.58, sx0 = bxc - w * 0.12;
    const shopLit = dark && rand.next() < 0.85;
    const shopGeo = bx(sw, 2.0, 0.05, sx0, swY + 1.55, facade + 0.03);
    if (shopLit) addG(shopGeo, rand.next() > 0.3 ? '#ffd29a' : '#ffe9c8'); else addE(shopGeo, dark ? '#1c2331' : '#3d5265', (_x, y) => (y > swY + 2.0 ? (dark ? '#232c3d' : '#6f8799') : null));
    addE(bx(sw + 0.14, 0.12, 0.1, sx0, swY + 0.5, facade + 0.05), '#3a2f28');
    addE(bx(1.0, 2.3, 0.05, bxc + w * 0.32, swY + 1.15, facade + 0.03), '#3a2a1c');
    const aw = rand.pick(AWNING);
    addE(bx(sw + 0.4, 0.06, 1.2, sx0, 0, 0.6).rotateX(-0.28).translate(0, swY + 2.95, facade), aw, (_x, _y, z) => (Math.floor((_x - sx0) / 0.45) % 2 === 0 ? aw : '#efe6d6'));
    addE(bx(w * 0.8, 0.45, 0.08, bxc, swY + 3.25, facade + 0.05), '#2b2a2e');
    if (xmas) {
      addE(bx(sw + 0.4, 0.05, 1.15, sx0, 0, 0.62).rotateX(-0.28).translate(0, swY + 3.0, facade), '#f4f7fc');
      for (let i = 0; i <= 12; i++) fairies.push({ x: sx0 - sw / 2 + (i / 12) * sw, y: swY + 2.62 - 0.08 * Math.abs(Math.sin(i * 0.8)), z: facade + 0.18, s: 0.22, c: FAIRY[(i + Math.floor(x)) % FAIRY.length] });
    }
    // upper windows
    const cols = Math.max(2, Math.floor((w - 0.8) / 1.7));
    for (let f = 1; f < floors; f++) {
      const wy = swY + 3.6 + (f - 1) * 3.2 + 1.5;
      for (let c = 0; c < cols; c++) {
        const wxp = bxc - w / 2 + (w / cols) * (c + 0.5);
        const geo = bx(0.95, 1.45, 0.05, wxp, wy, facade + 0.03);
        const lit = dark && rand.next() < (xmas ? 0.68 : 0.55);
        if (lit) addG(geo, rand.next() < 0.75 ? (rand.next() < 0.5 ? '#ffc46b' : '#ffb04e') : '#b8d0ff');
        else addE(geo, dark ? '#161c2a' : '#46596b', (_x, y) => (y > wy + 0.2 ? (dark ? '#1d2536' : '#7d96a8') : null));
        addE(bx(1.1, 0.07, 0.16, wxp, wy - 0.77, facade + 0.07), '#ddd6c8');
        if (xmas) addE(bx(1.08, 0.06, 0.15, wxp, wy - 0.71, facade + 0.08), '#f4f7fc');
        if (xmas && lit && rand.next() < 0.3) addG(bx(0.5, 0.5, 0.02, wxp, wy, facade + 0.06), '#e8c25a');
      }
    }
    x += w;
  }

  // streetlamps (+ halos and light pools after dark), trees and planters
  const lamp = (x: number, z: number, armDir: number) => {
    addE(new THREE.CylinderGeometry(0.06, 0.09, 4.3, 7).translate(x, swY + 2.15, z), '#2b2f33');
    addE(new THREE.CylinderGeometry(0.16, 0.2, 0.3, 7).translate(x, swY + 0.15, z), '#2b2f33');
    addE(bx(0.06, 0.06, 0.7, x, swY + 4.25, z + armDir * 0.32), '#2b2f33');
    addE(new THREE.ConeGeometry(0.28, 0.25, 6).translate(x, swY + 4.32, z + armDir * 0.65), '#2b2f33');
    const lx = x, ly = swY + 4.1, lz = z + armDir * 0.65;
    const bulb = new THREE.CylinderGeometry(0.12, 0.08, 0.2, 6).translate(lx, ly, lz);
    if (dark) addG(bulb, '#ffe3a8'); else addE(bulb, '#f2ead6');
    if (xmas) addE(new THREE.ConeGeometry(0.29, 0.08, 6).translate(lx, swY + 4.47, lz), '#f4f7fc');
    if (dark) { halos.push({ x: lx, y: ly - 0.05, z: lz, s: 2.6, c: '#ffcf86' }); pools.push({ x: lx, y: (Math.abs(z - curbN) < 1 ? swY : swY) + 0.015, z: lz + armDir * 0.6, s: 7, c: '#7a5a30' }); }
  };
  for (let x = -42; x <= 42; x += 14) { lamp(x + 3, curbN + 0.45, -1); lamp(x + 10, curbF - 0.45, 1); }
  for (let x = -38; x <= 38; x += 14) {
    const tz = curbF - 1.1;
    addE(bx(1.1, 0.06, 1.1, x, swY + 0.03, tz), '#5a4632');
    addE(new THREE.CylinderGeometry(0.1, 0.14, 2.4, 6).translate(x, swY + 1.2, tz), '#4e3a28');
    const leaf = xmas ? '#2c5a3a' : dark ? '#3c5a34' : '#5c8a3e';
    addE(new THREE.IcosahedronGeometry(1.3, 0).translate(x, swY + 3.2, tz), leaf);
    addE(new THREE.IcosahedronGeometry(0.9, 0).translate(x + 0.5, swY + 4.1, tz - 0.2), leaf);
    if (xmas) {
      addE(new THREE.IcosahedronGeometry(1.0, 0).scale(1.1, 0.35, 1.1).translate(x, swY + 4.05, tz), '#f4f7fc');
      addE(new THREE.IcosahedronGeometry(0.7, 0).scale(1.1, 0.35, 1.1).translate(x + 0.5, swY + 4.75, tz - 0.2), '#f4f7fc');
      for (let i = 0; i < 10; i++) { const a = i * 2.4; fairies.push({ x: x + Math.sin(a) * 1.25, y: swY + 2.6 + (i % 5) * 0.32, z: tz + Math.cos(a) * 1.25, s: 0.2, c: i % 2 ? '#ffd9a0' : '#ff5a5a' }); }
    }
  }
  for (const px of [-5.5, 6.5, -16, 17]) {
    const pz = wallOut - 0.45;
    addE(bx(1.4, 0.55, 0.55, px, swY + 0.275, pz), '#6b4a30');
    for (let i = 0; i < 3; i++) addE(new THREE.IcosahedronGeometry(0.32, 0).translate(px - 0.4 + i * 0.4, swY + 0.75, pz), xmas ? '#2c5a3a' : '#4c7a3a');
    if (xmas) addE(bx(1.42, 0.1, 0.57, px, swY + 0.6, pz), '#f4f7fc');
  }

  // ── merge statics
  const interiorMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, envMapIntensity: 0.35, side: THREE.DoubleSide });
  const interior = new THREE.Mesh(mergeAll(I, true), interiorMat);
  interior.name = 'cafe-interior';
  const exterior = new THREE.Mesh(mergeAll(E, false), new THREE.MeshBasicMaterial({ vertexColors: true }));
  exterior.name = 'cafe-street';
  const emissive = new THREE.Mesh(mergeAll(G, false), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  emissive.name = 'cafe-glow';
  const sky = new THREE.Mesh(new THREE.SphereGeometry(110, 32, 16), skyMaterial(v));
  sky.name = 'cafe-sky';
  sky.renderOrder = -1;
  g.add(interior, exterior, emissive, sky);

  // ── instanced glows
  const quad = () => new THREE.PlaneGeometry(1, 1);
  const glowMesh = (list: Glow[], mat: THREE.ShaderMaterial, geo: Geo, name: string, order: number) => {
    if (!list.length) { geo.dispose(); mat.dispose(); return null; }
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((h, i) => {
      _m4.makeScale(h.s, h.s, h.s).setPosition(h.x, h.y, h.z);
      m.setMatrixAt(i, _m4);
      m.setColorAt(i, _col.set(h.c));
    });
    m.frustumCulled = false;
    m.renderOrder = order;
    m.name = name;
    g.add(m);
    return m;
  };
  glowMesh(halos, haloMaterial({ billboard: true, twinkle: 0, intensity: dark ? 0.9 : 0.35 }), quad(), 'cafe-halos', 3);
  glowMesh(fairies, haloMaterial({ billboard: true, twinkle: 1, intensity: 1.25 }), quad(), 'cafe-fairy', 3);
  glowMesh(pools, haloMaterial({ billboard: false, twinkle: 0, intensity: 0.55, soft: true }), quad().rotateX(-Math.PI / 2), 'cafe-pools', 1);

  // ── traffic: instanced car bodies (tinted per instance), fixed-colour parts, light lenses
  const carBody = mergeAll([
    bake(bx(4.1, 0.62, 1.72, 0, 0.61, 0), '#ffffff', sh),
    bake(bx(1.75, 0.07, 1.58, -0.15, 1.54, 0), '#ffffff', sh),
    ...[-1, 1].flatMap((s) => [bake(bx(0.08, 0.6, 0.06, -0.15 + s * 0.88, 1.22, 0.76), '#ffffff', sh), bake(bx(0.08, 0.6, 0.06, -0.15 + s * 0.88, 1.22, -0.76), '#ffffff', sh)]),
  ], false);
  const cabin = new THREE.BoxGeometry(2.0, 0.6, 1.52);
  { const p = cabin.getAttribute('position'); for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setX(i, p.getX(i) * 0.78); }
  cabin.translate(-0.15, 1.22, 0);
  const partList = [
    bake(cabin, dark ? '#0e131c' : '#2a3a4a', sh),
    ...[-1.32, 1.32].flatMap((x) => [-0.8, 0.8].map((z) => bake(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 10).rotateX(Math.PI / 2).translate(x, 0.32, z), '#151515', sh))),
    bake(bx(0.12, 0.2, 1.72, 2.08, 0.44, 0), '#2a2a2a', sh), bake(bx(0.12, 0.2, 1.72, -2.08, 0.44, 0), '#2a2a2a', sh),
  ];
  if (xmas) partList.push(bake(bx(1.6, 0.09, 1.44, -0.15, 1.62, 0), '#f4f7fc', sh), bake(bx(1.0, 0.035, 1.5, 1.45, 0.94, 0), '#f4f7fc', sh));
  const carParts = mergeAll(partList, false);
  const carLights = mergeAll([
    ...[-0.6, 0.6].map((z) => bake(bx(0.04, 0.13, 0.32, 2.08, 0.72, z), '#fff6dc', null)),
    ...[-0.62, 0.62].map((z) => bake(bx(0.04, 0.12, 0.28, -2.08, 0.76, z), '#ff2a2a', null)),
  ], false);
  const nCars = counts.cars;
  const carMats = [new THREE.MeshBasicMaterial({ vertexColors: true }), new THREE.MeshBasicMaterial({ vertexColors: true }),
    new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, color: dark ? '#ffffff' : '#8a8a8a' })];
  const cars = [new THREE.InstancedMesh(carBody, carMats[0], nCars), new THREE.InstancedMesh(carParts, carMats[1], nCars), new THREE.InstancedMesh(carLights, carMats[2], nCars)];
  cars.forEach((m, i) => { m.frustumCulled = false; m.name = ['cafe-cars', 'cafe-car-parts', 'cafe-car-lights'][i]; g.add(m); });
  const CAR_L = 48;
  const carX0 = new Float32Array(nCars), carV = new Float32Array(nCars), carZ = new Float32Array(nCars);
  const nearN = Math.ceil(nCars / 2);
  for (let i = 0; i < nCars; i++) {
    const near = i < nearN, k = near ? i : i - nearN, n = near ? nearN : nCars - nearN;
    const spacing = (2 * CAR_L) / Math.max(1, n);
    carX0[i] = -CAR_L + spacing * (k + 0.5 + rand.range(-0.2, 0.2));
    carV[i] = near ? 8.5 : -9.5;
    carZ[i] = near ? curbN - 1.75 : curbN - 5.25;
    cars[0].setColorAt(i, _col.set(rand.pick(CAR)));
  }
  let carGlow: THREE.InstancedMesh | null = null;
  if (dark) {
    carGlow = new THREE.InstancedMesh(quad(), haloMaterial({ billboard: true, twinkle: 0, intensity: 0.9 }), nCars * 4);
    for (let i = 0; i < nCars; i++) for (let j = 0; j < 4; j++) carGlow.setColorAt(i * 4 + j, _col.set(j < 2 ? '#fff2d8' : '#ff3030'));
    carGlow.frustumCulled = false;
    carGlow.renderOrder = 3;
    carGlow.name = 'cafe-car-glow';
    g.add(carGlow);
  }

  // ── pedestrians: coat (tinted per instance) + head/legs/shoes
  const pedBody = mergeAll([
    bake(new THREE.CylinderGeometry(0.17, 0.21, 0.62, 7).translate(0, 1.16, 0), '#ffffff', sh),
    bake(bx(0.1, 0.56, 0.1, 0, 1.12, 0.24), '#ffffff', sh), bake(bx(0.1, 0.56, 0.1, 0, 1.12, -0.24), '#ffffff', sh),
  ], false);
  const restList = [
    bake(new THREE.IcosahedronGeometry(0.115, 1).translate(0, 1.6, 0), '#e2b48e', sh),
    bake(bx(0.16, 0.84, 0.13, 0, 0.42, 0.09), '#2c3040', sh), bake(bx(0.16, 0.84, 0.13, 0, 0.42, -0.09), '#2c3040', sh),
    bake(bx(0.26, 0.08, 0.14, 0.04, 0.04, 0.09), '#1a1a1a', sh), bake(bx(0.26, 0.08, 0.14, 0.04, 0.04, -0.09), '#1a1a1a', sh),
  ];
  restList.push(xmas ? bake(new THREE.ConeGeometry(0.11, 0.22, 7).translate(0, 1.78, 0), '#c4202f', sh) : bake(new THREE.IcosahedronGeometry(0.118, 1).scale(1, 0.5, 1).translate(0, 1.66, 0), '#3a2a20', sh));
  const pedRest = mergeAll(restList, false);
  const nPeds = counts.peds;
  const peds = [new THREE.InstancedMesh(pedBody, new THREE.MeshBasicMaterial({ vertexColors: true }), nPeds), new THREE.InstancedMesh(pedRest, new THREE.MeshBasicMaterial({ vertexColors: true }), nPeds)];
  peds.forEach((m, i) => { m.frustumCulled = false; m.name = i ? 'cafe-peds-rest' : 'cafe-peds'; g.add(m); });
  const PED_L = 40;
  const pX0 = new Float32Array(nPeds), pV = new Float32Array(nPeds), pZ = new Float32Array(nPeds), pPh = new Float32Array(nPeds);
  for (let i = 0; i < nPeds; i++) {
    // Both directions stroll the far sidewalk (the near one is too close to the glass to read well).
    const dir = i % 2 === 0 ? 1 : -1;
    const z0 = facade + 0.9, z1 = curbF - 0.7;
    const lane = dir > 0 ? 0.28 : 0.72;
    pZ[i] = z0 + (z1 - z0) * (lane + rand.range(-0.12, 0.12));
    pV[i] = dir * rand.range(1.0, 1.55);
    pX0[i] = rand.range(-PED_L, PED_L);
    pPh[i] = rand.range(0, Math.PI * 2);
    peds[0].setColorAt(i, _col.set(rand.pick(COAT)));
  }

  // ── exterior snow
  let snow: THREE.Points | null = null;
  if (xmas) {
    snow = snowPoints(counts.snow, -26, 26, roadY, roadY + 11, facade - 1, wallOut - 0.3);
    g.add(snow);
  }

  // Nothing in the diorama is pickable; the board's own raycast only targets ghost hit meshes anyway.
  root.traverse((o) => { o.raycast = noRaycast; });

  const wrap = (x: number, L: number) => ((((x + L) % (2 * L)) + 2 * L) % (2 * L)) - L;
  root.userData.update = (time: number) => {
    for (let i = 0; i < nCars; i++) {
      const x = wrap(carX0[i] + carV[i] * time, CAR_L), dir = carV[i] > 0 ? 1 : -1;
      _m4.makeRotationY(dir > 0 ? 0 : Math.PI).setPosition(x, roadY, carZ[i]);
      cars[0].setMatrixAt(i, _m4); cars[1].setMatrixAt(i, _m4); cars[2].setMatrixAt(i, _m4);
      if (carGlow) {
        for (let j = 0; j < 4; j++) {
          const front = j < 2, s = front ? 1.1 : 0.55;
          _m4.makeScale(s, s, s).setPosition(x + dir * (front ? 2.15 : -2.15), roadY + (front ? 0.72 : 0.76), carZ[i] + (j % 2 ? 0.6 : -0.6) * dir);
          carGlow.setMatrixAt(i * 4 + j, _m4);
        }
      }
    }
    for (const m of cars) m.instanceMatrix.needsUpdate = true;
    if (carGlow) carGlow.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < nPeds; i++) {
      const x = wrap(pX0[i] + pV[i] * time, PED_L), ph = time * Math.abs(pV[i]) * 4.2 + pPh[i];
      _o.position.set(x, swY + Math.abs(Math.sin(ph)) * 0.045, pZ[i]);
      _o.rotation.set(Math.sin(ph) * 0.03, pV[i] > 0 ? 0 : Math.PI, 0);
      _o.updateMatrix();
      peds[0].setMatrixAt(i, _o.matrix); peds[1].setMatrixAt(i, _o.matrix);
    }
    peds[0].instanceMatrix.needsUpdate = true;
    peds[1].instanceMatrix.needsUpdate = true;
  };
  root.userData.setScale = (px: number) => { if (snow) (snow.material as THREE.ShaderMaterial).uniforms.uScale.value = px; };
  root.userData.update(0);
  return root;
}

const _m4 = new THREE.Matrix4();
const _o = new THREE.Object3D();
function noRaycast() { /* diorama is decoration only */ }
