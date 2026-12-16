import * as THREE from 'three';
import { SEA_R, TABLE_Y } from './layout';
import type { ShoreField } from './shore';
import { isXmas } from './theme';
import { Rand, jitter, merge, paint, place } from './util';

export const SUN_DIR = new THREE.Vector3(7, 6.5, 5).normalize();

export function makeRenderer(canvasParent: HTMLElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  canvasParent.appendChild(renderer.domElement);
  return renderer;
}

/** Procedural sky dome used both as the visible backdrop and (via PMREM) for reflections. */
function skyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color('#6fa8e0') }, uHorizon: { value: new THREE.Color('#ffd7a0') },
      uBottom: { value: new THREE.Color('#3b2a1e') }, uSun: { value: SUN_DIR },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 uTop, uHorizon, uBottom, uSun; varying vec3 vDir;
      void main(){
        float y = vDir.y;
        vec3 c = y > 0.0 ? mix(uHorizon, uTop, pow(y, 0.6)) : mix(uHorizon, uBottom, pow(-y, 0.4));
        float s = max(dot(normalize(vDir), uSun), 0.0);
        c += vec3(1.0, 0.85, 0.6) * (pow(s, 600.0) * 12.0 + pow(s, 12.0) * 0.35);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function makeEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  // Reflection environment: sky dome + a couple of warm softboxes, prefiltered with PMREM.
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMaterial()));
  const box = (c: string, i: number, p: THREE.Vector3, s: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }));
    m.position.copy(p); m.lookAt(0, 0, 0); envScene.add(m);
  };
  box('#fff1d6', 6, SUN_DIR.clone().multiplyScalar(30), 10);
  box('#cfe4ff', 1.5, new THREE.Vector3(-25, 20, -10), 18);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(envScene, 0.04).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();

  // Visible backdrop: warm dusky room tone that the table fades into.
  const bg = new THREE.Color('#2a1d14');
  scene.background = bg;
  scene.fog = new THREE.Fog(bg, 32, 70);

  // Lights: golden-hour sun, sky/ground fill, cool-warm rim.
  const sun = new THREE.DirectionalLight('#ffd49a', 3.1);
  sun.position.copy(SUN_DIR).multiplyScalar(20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera as THREE.OrthographicCamera;
  sc.left = -11; sc.right = 11; sc.top = 11; sc.bottom = -11; sc.near = 1; sc.far = 50;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight('#bcd8ff', '#6b5236', 0.75);
  scene.add(hemi);
  const rim = new THREE.DirectionalLight('#ffb27a', 0.9);
  rim.position.set(-8, 4, -9);
  scene.add(rim);
  const fill = new THREE.DirectionalLight('#9fc2ff', 0.35);
  fill.position.set(-6, 8, 8);
  scene.add(fill);
  return { sun, hemi, rim, fill };
}

/** Dark sea bed under the water so the translucent shoreline never shows the table. */
export function makeSeaBed(R = SEA_R): THREE.Mesh {
  const bed = new THREE.Mesh(new THREE.CircleGeometry(R + 0.1, 6, Math.PI / 6 + Math.PI / 2), new THREE.MeshStandardMaterial({ color: isXmas() ? '#0a2550' : '#0b3550', roughness: 1 }));
  bed.rotation.x = -Math.PI / 2;
  bed.position.y = TABLE_Y + 0.01;
  bed.name = 'seaBed';
  return bed;
}

/** Height and colour of the sandy base as a function of distance from the land edge. */
const BEACH: { d: number; y: number; col: string }[] = [
  { d: -9, y: 0, col: '#e6cf98' },
  { d: 0.36, y: 0, col: '#e6cf98' },
  { d: 0.48, y: -0.015, col: '#ead6a4' },
  { d: 0.64, y: -0.12, col: '#d8bb82' },
  { d: 0.8, y: -0.24, col: '#b89a68' },
  { d: 1.0, y: -0.5, col: '#8c7350' },
];
const SNOW_BEACH = ['#f4f8ff', '#f4f8ff', '#eef4fc', '#d9e5f4', '#b9c9de', '#8a9bb5'];
function beachAt(d: number): { y: number; col: string } {
  const r = beachRaw(d);
  if (!isXmas()) return r;
  const i = BEACH.findIndex((b) => b.col === r.col);
  return { y: r.y, col: SNOW_BEACH[Math.max(0, i)] };
}
function beachRaw(d: number): { y: number; col: string } {
  for (let i = 1; i < BEACH.length; i++) {
    if (d <= BEACH[i].d) {
      const a = BEACH[i - 1], b = BEACH[i];
      const t = (d - a.d) / (b.d - a.d);
      return { y: a.y + (b.y - a.y) * t, col: b.col };
    }
  }
  return { y: -0.5, col: '#8c7350' };
}

/**
 * Sandy, irregular island base(s) with beveled beaches and a rocky rim, generated from the
 * shore distance field so any archipelago gets natural coastlines.
 */
export function makeIsland(field: ShoreField, R: number, seed = 1234): THREE.Mesh {
  const rand = new Rand(seed);
  const step = 0.11;
  const n = Math.ceil((2 * R) / step);
  const pos: number[] = [];
  const cols: number[] = [];
  const col = new THREE.Color();
  const D: number[] = new Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) D[j * (n + 1) + i] = field.dist(-R + i * step, -R + j * step);
  const pt = (i: number, j: number) => {
    const d = D[j * (n + 1) + i];
    const b = beachAt(d);
    return { x: -R + i * step, y: b.y, z: -R + j * step, d, col: b.col };
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i, j + 1), d = pt(i + 1, j + 1);
      const ds = [a.d, b.d, c.d, d.d];
      if (Math.max(...ds) < -0.14 || Math.min(...ds) > 1.0) continue;
      for (const tri of [[a, c, b], [b, c, d]]) {
        const far = tri.reduce((m, p) => (p.d > m.d ? p : m));
        col.set(far.col).multiplyScalar(1 + (rand.next() - 0.5) * 0.08);
        for (const p of tri) { pos.push(p.x, p.y, p.z); cols.push(col.r, col.g, col.b); }
      }
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geom.setAttribute('aSway', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3), 1));
  const extra: THREE.BufferGeometry[] = [geom];
  // rocky rim boulders, beach grass tufts and driftwood scattered by rejection sampling
  let rocks = 0, tufts = 0;
  const area = (2 * R) * (2 * R);
  const tries = Math.round(area * 14);
  const maxRocks = Math.round(area * 0.28), maxTufts = Math.round(area * 0.16);
  for (let k = 0; k < tries && (rocks < maxRocks || tufts < maxTufts); k++) {
    const x = rand.range(-R, R), z = rand.range(-R, R);
    const d = field.dist(x, z);
    if (d > 0.5 && d < 0.85 && rocks < maxRocks) {
      const s = rand.range(0.05, 0.16);
      const rock = jitter(new THREE.DodecahedronGeometry(s, 0), s * 0.25, k);
      extra.push(paint(place(rock, x, beachAt(d).y + s * 0.3, z, rand.next() * 6, [1, 0.7, 1]),
        isXmas() ? rand.pick(['#cfe2f5', '#e6f2ff', '#b8d2ec']) : rand.pick(['#8d8a83', '#9d9890', '#7e7a74', '#a89c88']), rand, 0.1));
      rocks++;
    } else if (d > 0.12 && d < 0.34 && tufts < maxTufts) {
      if (rand.next() > 0.5) extra.push(paint(place(new THREE.ConeGeometry(0.02, 0.09, 4), x, 0.045, z, rand.next() * 6, 1, rand.range(-0.3, 0.3)), isXmas() ? '#2f6440' : '#a7b25a', rand, 0.1));
      else extra.push(paint(place(new THREE.CylinderGeometry(0.012, 0.015, 0.18, 5), x, 0.012, z, rand.next() * 6, 1, 0, Math.PI / 2), '#a58a6a', rand));
      tufts++;
    }
  }
  const mesh = new THREE.Mesh(merge(extra), new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 }));
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = 'island';
  return mesh;
}
