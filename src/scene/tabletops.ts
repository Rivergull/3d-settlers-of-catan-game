import * as THREE from 'three';
import { TABLE_Y } from './layout';
import type { TabletopId, ThemeId } from './theme';
import { Rand } from './util';

/** Lighting rig values the scene blends per tabletop and theme. */
export interface Lighting {
  bg: string;
  sun: string; sunI: number;
  hemiSky: string; hemiGround: string; hemiI: number;
  rim: string; rimI: number;
  fill: string; fillI: number;
  env: number; exposure: number;
  /** Fog distances (board units). */
  fogNear: number; fogFar: number;
}

export const BASE_LIGHTING: Lighting = {
  bg: '#2a1d14', sun: '#ffd49a', sunI: 3.1, hemiSky: '#bcd8ff', hemiGround: '#6b5236', hemiI: 0.75,
  rim: '#ffb27a', rimI: 0.9, fill: '#9fc2ff', fillI: 0.35, env: 0.55, exposure: 1.05, fogNear: 32, fogFar: 70,
};

const TABLE_LIGHT: Record<TabletopId, Partial<Lighting>> = {
  oak: {},
  felt: { bg: '#0f1d15', hemiGround: '#2f5a3c', rim: '#ffd2a0', rimI: 0.7 },
  slate: { bg: '#12151b', hemiGround: '#3a4250', fill: '#8fb2ff', fillI: 0.85, rim: '#a8c4ff', rimI: 0.8, sun: '#ffe2bc' },
  chart: { bg: '#2c2116', hemiGround: '#8a7048', rim: '#ffc890', rimI: 0.8 },
  hearth: { bg: '#24150d', hemiGround: '#a2542a', hemiI: 0.85, rim: '#ff9440', rimI: 1.45, fill: '#ffb070', fillI: 0.3 },
  snow: { bg: '#18202e', hemiGround: '#c9d8ee', hemiI: 0.9, fill: '#b8d4ff', fillI: 0.55 },
  // Café dioramas: the room is tens of units across and the street hundreds, so fog only hazes the far city.
  cafeDay: { bg: '#d6e8f2', sun: '#ffe6bf', sunI: 2.9, hemiSky: '#e8f2ff', hemiGround: '#8a6040', hemiI: 0.95, rim: '#ffd9a8', rimI: 0.8, fill: '#cfe3ff', fillI: 0.6, env: 0.55, exposure: 1.05, fogNear: 700, fogFar: 3600 },
  cafeNight: { bg: '#2b2c5e', sun: '#ffb56e', sunI: 2.3, hemiSky: '#55508a', hemiGround: '#6a3a1e', hemiI: 0.55, rim: '#ffa060', rimI: 1.15, fill: '#6f7fd8', fillI: 0.35, env: 0.38, exposure: 1.0, fogNear: 700, fogFar: 3600 },
  cafeXmas: { bg: '#6b6f9e', sun: '#ffc282', sunI: 2.5, hemiSky: '#8494d4', hemiGround: '#7a4a2a', hemiI: 0.7, rim: '#ff9c6a', rimI: 1.05, fill: '#a9c6ff', fillI: 0.5, env: 0.5, exposure: 1.02, fogNear: 700, fogFar: 3600 },
};

const THEME_LIGHT: Record<ThemeId, Partial<Lighting>> = {
  classic: {},
  // winter twilight: low golden sun, cool snow bounce, moonlit fill
  christmas: { sun: '#ffc07a', sunI: 2.7, hemiSky: '#9cb8ff', hemiGround: '#dce8ff', hemiI: 0.9, fill: '#a9c6ff', fillI: 0.7, rim: '#ff9c6a', rimI: 1.0, env: 0.65 },
};

export function lightingFor(t: TabletopId, th: ThemeId): Lighting {
  // A café room defines its own light (day, night, festive dusk), so it wins over the board theme.
  if (t.startsWith('cafe')) return { ...BASE_LIGHTING, ...THEME_LIGHT[th], ...TABLE_LIGHT[t] };
  return { ...BASE_LIGHTING, ...TABLE_LIGHT[t], ...THEME_LIGHT[th] };
}

// ───────────────────────────── textures ─────────────────────────────

function canvas(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

export function tex(c: HTMLCanvasElement, repeat: number, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  return t;
}

/** Per-pixel grain: multiplies every pixel by a random factor around 1. */
function noisePixels(ctx: CanvasRenderingContext2D, w: number, h: number, amt: number, rand: Rand, fn?: (x: number, y: number) => number) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const k = 1 + (rand.next() * 2 - 1) * amt + (fn ? fn(x, y) : 0);
      d[i] = Math.min(255, d[i] * k); d[i + 1] = Math.min(255, d[i + 1] * k); d[i + 2] = Math.min(255, d[i + 2] * k);
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function oakTex(): HTMLCanvasElement {
  const [c, ctx] = canvas(1024);
  const rand = new Rand(99);
  const plankH = 128;
  for (let y = 0; y < 1024; y += plankH) {
    const hue = 24 + rand.range(-3, 3), light = 30 + rand.range(-4, 4);
    ctx.fillStyle = `hsl(${hue}, 45%, ${light}%)`;
    ctx.fillRect(0, y, 1024, plankH);
    for (let i = 0; i < 70; i++) {
      ctx.strokeStyle = `hsla(${hue - 4}, 50%, ${light - rand.range(4, 12)}%, ${rand.range(0.15, 0.4)})`;
      ctx.lineWidth = rand.range(1, 3);
      ctx.beginPath();
      const yy = y + rand.range(4, plankH - 4);
      ctx.moveTo(0, yy);
      for (let x = 0; x <= 1024; x += 64) ctx.lineTo(x, yy + Math.sin(x * 0.01 + i) * rand.range(1, 5));
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, y, 1024, 3);
    ctx.fillRect(rand.range(100, 900), y, 3, plankH);
  }
  return c;
}

function feltTex(): HTMLCanvasElement {
  const [c, ctx] = canvas(512);
  ctx.fillStyle = '#1f6b3e';
  ctx.fillRect(0, 0, 512, 512);
  // woven canvas: alternating over/under thread blocks
  const s = 8;
  for (let y = 0; y < 512; y += s) {
    for (let x = 0; x < 512; x += s) {
      const over = ((x / s) + (y / s)) % 2 === 0;
      ctx.fillStyle = over ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
      ctx.fillRect(x, y, s, s);
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      if (over) ctx.fillRect(x, y + s - 1, s, 1); else ctx.fillRect(x + s - 1, y, 1, s);
    }
  }
  noisePixels(ctx, 512, 512, 0.12, new Rand(3));
  return c;
}

function slateTex(): HTMLCanvasElement {
  const [c, ctx] = canvas(1024);
  ctx.fillStyle = '#30343a';
  ctx.fillRect(0, 0, 1024, 1024);
  const rand = new Rand(7);
  for (let i = 0; i < 140; i++) {
    ctx.strokeStyle = `rgba(${rand.next() > 0.5 ? '160,170,185' : '10,12,16'},${rand.range(0.03, 0.09)})`;
    ctx.lineWidth = rand.range(2, 14);
    ctx.beginPath();
    const y = rand.next() * 1024;
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(300, y + rand.range(-40, 40), 700, y + rand.range(-40, 40), 1024, y + rand.range(-20, 20));
    ctx.stroke();
  }
  // tile seams (large slate slabs)
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, 0, 1024, 4); ctx.fillRect(0, 0, 4, 1024); ctx.fillRect(512, 0, 3, 1024);
  noisePixels(ctx, 1024, 1024, 0.1, rand);
  return c;
}

function parchmentTex(): HTMLCanvasElement {
  const [c, ctx] = canvas(1024);
  const g = ctx.createLinearGradient(0, 0, 1024, 1024);
  g.addColorStop(0, '#ecd8a8'); g.addColorStop(0.5, '#f3e3ba'); g.addColorStop(1, '#e2c891');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 1024);
  const rand = new Rand(11);
  for (let i = 0; i < 26; i++) {
    const x = rand.next() * 1024, y = rand.next() * 1024, r = rand.range(30, 140);
    const sg = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
    sg.addColorStop(0, 'rgba(140,95,40,0)'); sg.addColorStop(0.85, `rgba(140,95,40,${rand.range(0.05, 0.14)})`); sg.addColorStop(1, 'rgba(140,95,40,0)');
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  // faint graticule
  ctx.strokeStyle = 'rgba(110,70,30,0.18)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 1024; i += 256) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 1024); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(1024, i); ctx.stroke(); }
  noisePixels(ctx, 1024, 1024, 0.06, rand);
  return c;
}

function flagstoneTex(): HTMLCanvasElement {
  const [c, ctx] = canvas(1024);
  ctx.fillStyle = '#3a2f28'; // mortar
  ctx.fillRect(0, 0, 1024, 1024);
  const rand = new Rand(13);
  const rows = [0, 190, 400, 560, 780, 1024];
  for (let r = 0; r < rows.length - 1; r++) {
    let x = -rand.range(0, 120);
    while (x < 1024) {
      const w = rand.range(150, 290);
      const y0 = rows[r] + 9, y1 = rows[r + 1] - 9;
      const hue = 25 + rand.range(-8, 10), light = 44 + rand.range(-9, 9), sat = 12 + rand.range(-4, 8);
      ctx.fillStyle = `hsl(${hue},${sat}%,${light}%)`;
      const j = () => rand.range(-8, 8);
      for (const off of [0, 1024, -1024]) {
        ctx.beginPath();
        ctx.moveTo(x + 9 + j(), y0 + j());
        ctx.lineTo(x + w - 9 + j(), y0 + j());
        ctx.lineTo(x + w - 9 + j(), y1 + j());
        ctx.lineTo(x + 9 + j(), y1 + j());
        ctx.closePath();
        ctx.save(); ctx.translate(off, 0); ctx.fill(); ctx.restore();
      }
      x += w;
    }
  }
  noisePixels(ctx, 1024, 1024, 0.1, rand);
  return c;
}

function quiltTex(): HTMLCanvasElement {
  const [c, ctx] = canvas(512);
  ctx.fillStyle = '#eef3fb';
  ctx.fillRect(0, 0, 512, 512);
  const rand = new Rand(17);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const cx = x * 128 + 64, cy = y * 128 + 64;
      const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 90);
      g.addColorStop(0, '#ffffff'); g.addColorStop(1, (x + y) % 2 ? '#bccfec' : '#dbe6f6');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(cx, cy - 64); ctx.lineTo(cx + 64, cy); ctx.lineTo(cx, cy + 64); ctx.lineTo(cx - 64, cy); ctx.closePath(); ctx.fill();
    }
  }
  ctx.strokeStyle = 'rgba(70,105,170,0.7)';
  ctx.setLineDash([7, 5]);
  ctx.lineWidth = 3;
  for (let i = -512; i < 1024; i += 128) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 512, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i + 512, 0); ctx.lineTo(i, 512); ctx.stroke();
  }
  ctx.setLineDash([]);
  for (let i = 0; i < 400; i++) { ctx.fillStyle = `rgba(255,255,255,${rand.range(0.4, 1)})`; ctx.fillRect(rand.next() * 512, rand.next() * 512, 2, 2); }
  noisePixels(ctx, 512, 512, 0.04, rand);
  return c;
}

// ───────────────────────────── decals ─────────────────────────────

/** Compass rose with 16 points, rings and N mark. */
function compassRose(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, ink: string, fillA: string, fillB: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(1.5, r * 0.012);
  for (const rr of [1, 0.92, 0.38]) { ctx.beginPath(); ctx.arc(0, 0, r * rr, 0, Math.PI * 2); ctx.stroke(); }
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const l = i % 4 === 0 ? 0.86 : 0.89;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * l, Math.sin(a) * r * l); ctx.lineTo(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92); ctx.stroke();
  }
  const star = (n: number, len: number, w: number, off: number) => {
    for (let i = 0; i < n; i++) {
      const a = off + (i / n) * Math.PI * 2 - Math.PI / 2;
      for (const side of [0, 1]) {
        ctx.fillStyle = side ? fillA : fillB;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * r * len, Math.sin(a) * r * len);
        const b = a + (side ? w : -w);
        ctx.lineTo(Math.cos(b) * r * len * 0.28, Math.sin(b) * r * len * 0.28);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }
  };
  star(8, 0.62, 0.35, Math.PI / 8);
  star(4, 0.95, 0.3, 0);
  ctx.fillStyle = ink;
  ctx.font = `bold ${r * 0.2}px Georgia, serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('N', 0, -r * 1.12);
  ctx.restore();
}

interface DecalCtx { ctx: CanvasRenderingContext2D; S: number; D: number; R: number; px: (x: number, z: number) => [number, number]; k: number }

const DECALS: Partial<Record<TabletopId, (d: DecalCtx) => void>> = {
  felt: ({ ctx, R, px, k }) => {
    // stitched double seam around the playing area
    for (const [rr, dash] of [[R + 1.55, [14, 9]], [R + 1.8, [14, 9]]] as const) {
      ctx.strokeStyle = 'rgba(236, 214, 150, 0.75)';
      ctx.lineWidth = 3;
      ctx.setLineDash(dash.map((v) => v * k));
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        const [x, y] = px(Math.sin(a) * rr, Math.cos(a) * rr);
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 6 * k;
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = Math.PI / 6 + (i * Math.PI) / 3, rr = R + 1.68;
      const [x, y] = px(Math.sin(a) * rr, Math.cos(a) * rr);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
  },
  slate: ({ ctx, R, px, k }) => {
    const brass = 'rgba(214, 172, 86, 0.85)';
    const spots: [number, number, number][] = [[-(R + 3.4), -(R * 0.55), 2.1], [R + 3.0, -(R * 0.75), 1.6], [-(R + 2.6), R * 0.7, 1.4]];
    for (const [x, z, r] of spots) {
      const [cx, cy] = px(x, z);
      const rp = r * k * 60;
      compassRose(ctx, cx, cy, rp, brass, 'rgba(214,172,86,0.55)', 'rgba(120,90,40,0.35)');
    }
    // brass constellation etchings
    const rand = new Rand(5);
    ctx.fillStyle = brass; ctx.strokeStyle = 'rgba(214,172,86,0.35)'; ctx.lineWidth = 1.5;
    for (let c = 0; c < 6; c++) {
      const a = rand.next() * Math.PI * 2, d = R + rand.range(2.5, 6);
      let [x, y] = px(Math.sin(a) * d, Math.cos(a) * d);
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let s = 0; s < 4; s++) {
        x += rand.range(-50, 50) * k; y += rand.range(-50, 50) * k;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    for (let i = 0; i < 160; i++) {
      const a = rand.next() * Math.PI * 2, d = R + rand.range(1.6, 9);
      const [x, y] = px(Math.sin(a) * d, Math.cos(a) * d);
      ctx.beginPath(); ctx.arc(x, y, rand.range(1, 3.2), 0, 7); ctx.fill();
    }
  },
  chart: ({ ctx, R, px, k }) => {
    const ink = 'rgba(96, 58, 26, 0.8)';
    const hubs: [number, number][] = [[-(R + 3.2), -(R * 0.5)], [R + 3.4, -(R * 0.7)], [-(R + 2.4), R * 0.75]];
    // rhumb lines: 32 rays from each wind rose
    for (const [x, z] of hubs) {
      const [cx, cy] = px(x, z);
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2;
        ctx.strokeStyle = i % 4 === 0 ? 'rgba(96,58,26,0.4)' : i % 2 ? 'rgba(40,110,70,0.28)' : 'rgba(170,40,30,0.3)';
        ctx.lineWidth = i % 4 === 0 ? 2 : 1.2;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * 3000, cy + Math.sin(a) * 3000); ctx.stroke();
      }
      compassRose(ctx, cx, cy, 1.7 * k * 60, ink, 'rgba(170,40,30,0.75)', 'rgba(240,225,190,0.9)');
    }
    // cartouche + sea glyphs
    ctx.fillStyle = ink;
    ctx.font = `italic ${46 * k}px Georgia, serif`;
    ctx.textAlign = 'center';
    const [tx, ty] = px(R * 0.15, R + 2.8);
    ctx.fillText('Mare Hexagonum', tx, ty);
    ctx.font = `italic ${26 * k}px Georgia, serif`;
    ctx.fillText('— terra incognita —', tx, ty + 36 * k);
    const rand = new Rand(9);
    ctx.strokeStyle = 'rgba(60,90,110,0.5)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 40; i++) {
      const a = rand.next() * Math.PI * 2, d = R + rand.range(1.7, 8);
      const [x, y] = px(Math.sin(a) * d, Math.cos(a) * d);
      ctx.beginPath();
      for (let s = 0; s < 3; s++) ctx.arc(x + s * 14 * k, y, 7 * k, Math.PI, 0);
      ctx.stroke();
    }
  },
  hearth: ({ ctx, R, px, k }) => {
    // warm firelight pool spilling over the stones from one side
    const [cx, cy] = px(-(R + 7), R * 0.3);
    const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 12 * k * 60);
    g.addColorStop(0, 'rgba(255,150,60,0.45)'); g.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  },
  snow: ({ ctx, R, px, k }) => {
    // soft drifts heaped against the frame
    const rand = new Rand(21);
    for (let i = 0; i < 260; i++) {
      const a = rand.next() * Math.PI * 2, d = R + 1.0 + Math.abs(rand.range(0, 1.4)) ** 1.6;
      const [x, y] = px(Math.sin(a) * d * 0.95, Math.cos(a) * d * 0.95);
      const r = rand.range(20, 60) * k;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    }
  },
};

const VIGNETTE: Partial<Record<TabletopId, number>> = { oak: 0.35, felt: 0.65, slate: 0.5, chart: 0.5, hearth: 0.45, snow: 0.3 };

/** Table plane + optional decal for a tabletop style at sea radius R. */
export function makeTabletop(id: TabletopId, R: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'tabletop';
  g.userData.id = id;
  const spec: Partial<Record<TabletopId, { c: () => HTMLCanvasElement; rep: number; rough: number; bump: number; tint?: string; sheen?: boolean }>> = {
    oak: { c: oakTex, rep: 6, rough: 0.62, bump: 0.6 },
    felt: { c: feltTex, rep: 40, rough: 1, bump: 1.2, sheen: true },
    slate: { c: slateTex, rep: 10, rough: 0.55, bump: 0.8 },
    chart: { c: parchmentTex, rep: 5, rough: 0.85, bump: 0.3 },
    hearth: { c: flagstoneTex, rep: 12, rough: 0.9, bump: 3 },
    snow: { c: quiltTex, rep: 10, rough: 0.95, bump: 1.4, sheen: true },
  };
  const s = spec[id] ?? spec.oak!;
  const cv = s.c();
  const map = tex(cv, s.rep);
  const bump = tex(cv, s.rep, false);
  const matParams: THREE.MeshPhysicalMaterialParameters = { map, bumpMap: bump, bumpScale: s.bump, roughness: s.rough, metalness: 0, envMapIntensity: 0.4 };
  if (s.sheen) Object.assign(matParams, { sheen: 0.6, sheenRoughness: 0.8, sheenColor: new THREE.Color(id === 'felt' ? '#7fd9a0' : '#ffffff') });
  const mat = new THREE.MeshPhysicalMaterial(matParams);
  const uVig = { value: new THREE.Vector3(R + 2.2, R + 18, VIGNETTE[id] ?? 0.4) };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uVig = uVig;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vTableXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTableXZ = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uVig;\nvarying vec2 vTableXZ;')
      .replace('#include <opaque_fragment>', 'outgoingLight *= 1.0 - uVig.z * smoothstep(uVig.x, uVig.y, length(vTableXZ));\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'tabletop-vig';
  const table = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), mat);
  table.rotation.x = -Math.PI / 2;
  table.position.y = TABLE_Y;
  table.receiveShadow = true;
  table.name = 'table';
  g.add(table);

  const draw = DECALS[id];
  if (draw) {
    const D = 2 * (R + 10);
    const S = 2048;
    const [c, ctx] = canvas(S);
    const kk = (S / D) / 60; // decal pixels per world unit, normalised so k = 1 at 60 px/unit
    const px = (x: number, z: number): [number, number] => [(x / D + 0.5) * S, (z / D + 0.5) * S];
    draw({ ctx, S, D, R, px, k: kk });
    // fade the decal edge so it never shows a hard border
    ctx.globalCompositeOperation = 'destination-in';
    const fade = ctx.createRadialGradient(S / 2, S / 2, S * 0.36, S / 2, S / 2, S * 0.5);
    fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, S, S);
    const dt = new THREE.CanvasTexture(c);
    dt.colorSpace = THREE.SRGBColorSpace;
    dt.anisotropy = 8;
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(D, D), new THREE.MeshStandardMaterial({
      map: dt, transparent: true, depthWrite: false, roughness: id === 'slate' ? 0.35 : 0.8, metalness: id === 'slate' ? 0.6 : 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    decal.rotation.x = -Math.PI / 2;
    decal.position.y = TABLE_Y + 0.004;
    decal.receiveShadow = true;
    decal.name = 'tableDecal';
    g.add(decal);
  }
  return g;
}
