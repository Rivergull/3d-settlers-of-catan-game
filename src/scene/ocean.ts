import * as THREE from 'three';
import { SEA_R, WATER_Y, hexRadiusAt } from './layout';
import { sharedUniforms } from './materials';
import { isXmas } from './theme';

/** Polar grid shaped as a hexagon (corners where hexRadiusAt peaks) so it fits the frame exactly. */
export function hexPolarGrid(R: number, inner: number, rings: number, segs: number, cornerOffset: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = inner + (1 - inner) * (i / rings);
    for (let j = 0; j <= segs; j++) {
      const phi = (j / segs) * Math.PI * 2;
      const r = R * t * hexRadiusAt(phi, cornerOffset);
      pos.push(Math.sin(phi) * r, 0, Math.cos(phi) * r);
    }
  }
  const w = segs + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * w + j, b = a + 1, c = a + w, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g.toNonIndexed();
}

/** Stylised low-poly ocean: faceted waves, depth gradient, foam hugging the island & frame. */
export function makeOcean(sunDir: THREE.Vector3, detail = 1, seaR = SEA_R, shore: THREE.Texture | null = null): THREE.Mesh {
  const k = seaR / SEA_R;
  const geom = hexPolarGrid(seaR - 0.05, 0, Math.round(44 * detail * k), Math.round(120 * detail * Math.max(1, k * 0.8)), Math.PI / 6);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uSun: { value: sunDir.clone().normalize() },
      // wintry sapphire for the Christmas theme, tropical teal otherwise
      uShallow: { value: new THREE.Color(isXmas() ? '#4f9fd8' : '#45d0c4') },
      uDeep: { value: new THREE.Color(isXmas() ? '#0a2a62' : '#0d4f80') },
      uSky: { value: new THREE.Color(isXmas() ? '#dceaff' : '#bfe0ff') },
      uSunCol: { value: new THREE.Color(isXmas() ? '#ffd29a' : '#ffe0b0') },
      uFoam: { value: new THREE.Color(isXmas() ? '#e4f2ff' : '#f7fcff') },
      uSeaR: { value: seaR },
      uShore: { value: shore },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vW;
      void main() {
        vec3 p = position;
        float w = sin(p.x * 1.3 + uTime * 1.1) * 0.035 + sin(p.z * 1.7 - uTime * 0.9) * 0.03
                + sin((p.x + p.z) * 3.1 + uTime * 1.9) * 0.012;
        p.y += w;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vW = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uSun; uniform vec3 uShallow; uniform vec3 uDeep; uniform vec3 uSky; uniform vec3 uSunCol; uniform vec3 uFoam;
      uniform float uSeaR; uniform sampler2D uShore;
      varying vec3 vW;
      // flat-top hex norm (corners on ±x), 1 on the boundary
      float hexFlat(vec2 p) { p = abs(p); return max(p.y * 1.1547005, p.x + p.y * 0.5773503); }
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
        if (n.y < 0.0) n = -n;
        vec3 v = normalize(cameraPosition - vW);
        float hx = hexFlat(vW.xz);
        // distance-to-land field (R8, d in [-1,5]) spanning the frame square
        float d = texture2D(uShore, vW.xz / (2.0 * uSeaR) + 0.5).r * 6.0 - 1.0;
        float distShore = d - 0.7;
        float distFrame = (uSeaR - 0.05) - hx;
        float depth = clamp(distShore / 2.6, 0.0, 1.0);
        vec3 base = mix(uShallow, uDeep, smoothstep(0.0, 1.0, depth));
        float diff = max(dot(n, uSun), 0.0);
        vec3 h = normalize(uSun + v);
        float spec = pow(max(dot(n, h), 0.0), 90.0) * 1.6;
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        vec3 col = base * (0.55 + 0.6 * diff) + uSky * fres * 0.45 + uSunCol * spec;
        // shoreline foam: animated lapping band with noise breakup
        float ang = atan(vW.z, vW.x);
        float lap = 0.06 * sin(uTime * 1.4 + ang * 9.0) + 0.04 * sin(uTime * 0.9 - ang * 15.0);
        float nz = vnoise(vW.xz * 5.0 + uTime * 0.25);
        float foam = smoothstep(0.32 + lap, 0.05 + lap, distShore) * smoothstep(0.25, 0.6, nz + 0.35);
        float ring2 = smoothstep(0.05, 0.0, abs(distShore - 0.55 - 0.15 * sin(uTime * 0.8 + ang * 3.0))) * 0.5 * nz;
        float frameFoam = smoothstep(0.14, 0.0, distFrame) * smoothstep(0.45, 0.8, nz);
        col = mix(col, uFoam, clamp(foam + ring2 + frameFoam * 0.6, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.y = WATER_Y;
  mesh.name = 'ocean';
  mesh.userData.detail = detail;
  return mesh;
}

/** Drifting ice floes scattered over open water (Christmas theme). */
export function makeIceFloes(seaR: number, waterAt: (x: number, z: number) => boolean, seed = 77): THREE.Group {
  const g = new THREE.Group();
  g.name = 'iceFloes';
  const mat = new THREE.MeshStandardMaterial({ color: '#eef6ff', roughness: 0.35, metalness: 0, flatShading: true, envMapIntensity: 1.1 });
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const want = Math.round(10 * (seaR / SEA_R) ** 2);
  for (let tries = 0; tries < 400 && g.children.length < want; tries++) {
    const a = rnd() * Math.PI * 2, d = rnd() * (seaR - 0.6);
    const x = Math.sin(a) * d, z = Math.cos(a) * d;
    if (!waterAt(x, z) || d > (seaR - 0.9) * hexRadiusAt(a, Math.PI / 6)) continue;
    if (g.children.some((c) => Math.hypot(c.position.x - x, c.position.z - z) < 0.9)) continue;
    const r = 0.12 + rnd() * 0.18;
    const geo = new THREE.CylinderGeometry(r, r * 1.1, 0.05, 5 + Math.floor(rnd() * 3));
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) { const k = 0.75 + rnd() * 0.5; pos.setX(i, pos.getX(i) * k); pos.setZ(i, pos.getZ(i) * k); }
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, WATER_Y + 0.01, z);
    m.rotation.y = rnd() * 6;
    m.receiveShadow = true;
    m.userData.ph = rnd() * 6;
    m.userData.drift = new THREE.Vector2(rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.04);
    g.add(m);
  }
  return g;
}
