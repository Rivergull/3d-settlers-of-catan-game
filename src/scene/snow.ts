import * as THREE from 'three';
import { sharedUniforms } from './materials';

/** GPU-animated falling snow: each flake's fall, wrap-around and sway are computed in the vertex shader. */
export function makeSnow(radius: number, count = 1800): THREE.Points {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  let s = 12345;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * radius;
    pos[i * 3] = Math.sin(a) * d;
    pos[i * 3 + 1] = rnd() * 9;
    pos[i * 3 + 2] = Math.cos(a) * d;
    seed[i] = rnd();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: sharedUniforms.uTime, uScale: { value: window.innerHeight / 2 } },
    vertexShader: /* glsl */ `
      attribute float aSeed; uniform float uTime; uniform float uScale; varying float vA;
      void main() {
        vec3 p = position;
        float speed = 0.35 + aSeed * 0.45;
        p.y = mod(p.y - uTime * speed, 9.0) - 0.5;
        p.x += sin(uTime * (0.6 + aSeed) + aSeed * 40.0) * 0.25;
        p.z += cos(uTime * (0.5 + aSeed * 0.7) + aSeed * 17.0) * 0.25;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (0.035 + aSeed * 0.04) * uScale / -mv.z;
        vA = smoothstep(-0.5, 0.2, p.y) * (1.0 - smoothstep(7.0, 8.5, p.y));
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.15, d) * vA * 0.9;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(0.96, 0.98, 1.0), a);
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.name = 'snow';
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  return pts;
}
