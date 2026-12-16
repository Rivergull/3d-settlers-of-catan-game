import * as THREE from 'three';

export const sharedUniforms = {
  uTime: { value: 0 },
  uRobber: { value: new THREE.Vector3(0, 0, 0) },              // x, z, strength
  uGlow: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] }, // x, z, intensity (two tiles per number)
};

const HEX_FN = /* glsl */ `
  float hexN(vec2 d) {
    d /= 0.985;
    const float k = 0.8660254;
    return max(abs(d.x), max(abs(d.x * 0.5 + d.y * k), abs(d.x * 0.5 - d.y * k))) / k;
  }`;

/**
 * Flat-shaded vertex-coloured terrain material with:
 *  - wind sway driven by the per-vertex `aSway` attribute (wheat, pine tops)
 *  - a desaturated, cool "shadow" over the robber's hex
 *  - an animated golden glow over freshly rolled hexes
 */
export function makeTerrainMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.86, metalness: 0, envMapIntensity: 0.6 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sharedUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aSway;
        uniform float uTime;
        varying vec3 vWorldP;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wp0 = modelMatrix * vec4(transformed, 1.0);
        float wv = sin(uTime * 1.7 + wp0.x * 2.3 + wp0.z * 1.7) * 0.6 + sin(uTime * 2.9 + wp0.x * 4.1 - wp0.z * 2.0) * 0.4;
        transformed.x += aSway * wv * 0.028;
        transformed.z += aSway * wv * 0.016;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        uniform vec3 uRobber;
        uniform vec3 uGlow[4];
        varying vec3 vWorldP;
        ${HEX_FN}`)
      .replace('#include <opaque_fragment>', `
        {
          float rb = (1.0 - smoothstep(0.86, 1.0, hexN(vWorldP.xz - uRobber.xy))) * uRobber.z;
          float lum = dot(outgoingLight, vec3(0.3, 0.59, 0.11));
          outgoingLight = mix(outgoingLight, vec3(lum) * vec3(0.42, 0.4, 0.55), rb * 0.8);
          for (int i = 0; i < 4; i++) {
            float n = hexN(vWorldP.xz - uGlow[i].xy);
            float inside = 1.0 - smoothstep(0.9, 1.0, n);
            float rim = smoothstep(0.6, 0.97, n) * inside;
            float wave = 0.5 + 0.5 * sin(vWorldP.y * 40.0 - uTime * 7.0);
            outgoingLight += vec3(1.0, 0.72, 0.28) * uGlow[i].z * (inside * (0.18 + 0.2 * wave) + rim * 0.9);
          }
        }
        #include <opaque_fragment>`);
  };
  return m;
}

/** Holographic placement ghost: fresnel rim, scanlines, additive glow. */
export function makeGhostMaterial(color: THREE.ColorRepresentation, hover = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: sharedUniforms.uTime, uHover: { value: hover ? 1 : 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying vec3 vW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uTime; uniform float uHover;
      varying vec3 vN; varying vec3 vV; varying vec3 vW;
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
        float scan = 0.5 + 0.5 * sin(vW.y * 120.0 - uTime * 5.0);
        float pulse = 0.75 + 0.25 * sin(uTime * 3.0);
        float a = clamp((0.42 + 0.5 * fres + 0.1 * scan) * mix(pulse, 1.25, uHover), 0.0, 0.95);
        vec3 c = mix(uColor * 1.25, vec3(1.0), fres * 0.6 + 0.3 * uHover) + vec3(0.15) * scan;
        gl_FragColor = vec4(c, a);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}

let blobTex: THREE.CanvasTexture | null = null;
/** Soft radial contact-shadow texture placed under every piece. */
export function contactShadowTexture(): THREE.CanvasTexture {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(0,0,0,0.75)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.35)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}
