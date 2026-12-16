import * as THREE from 'three';
import { graphOf, pips, type GameState, type PortType } from '../engine';
import { drawResourceIcon, RES_COLORS, roundRect } from '../ui/icons';
import { TILE_TOP, WATER_Y, hexCenter, vertexPos } from './layout';
import { isXmas } from './theme';
import { Rand, merge, paint, place } from './util';

function parchment(ctx: CanvasRenderingContext2D, size: number) {
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.1, size / 2, size / 2, size / 2);
  g.addColorStop(0, '#fbf3df');
  g.addColorStop(1, '#e8d6ad');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const rand = new Rand(size);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(120,90,40,${rand.range(0.02, 0.07)})`;
    ctx.fillRect(rand.next() * size, rand.next() * size, rand.range(1, 3), rand.range(1, 3));
  }
}

function tokenTexture(n: number): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const red = n === 6 || n === 8;
  if (isXmas()) {
    // sugar cookie with a peppermint-striped rim and royal icing centre
    ctx.fillStyle = '#e2b676'; ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 24; i++) {
      ctx.fillStyle = i % 2 ? '#c8203a' : '#fbf7f2';
      ctx.beginPath(); ctx.moveTo(S / 2, S / 2);
      ctx.arc(S / 2, S / 2, S / 2, (i / 24) * Math.PI * 2, ((i + 1) / 24) * Math.PI * 2); ctx.fill();
    }
    const g = ctx.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2 - 22);
    g.addColorStop(0, '#fffdf8'); g.addColorStop(1, '#f1ead9');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 22, 0, Math.PI * 2); ctx.fill();
    const rand = new Rand(n);
    for (let i = 0; i < 40; i++) { ctx.fillStyle = `rgba(${rand.next() > 0.5 ? '200,32,58' : '47,138,82'},0.5)`; ctx.fillRect(S / 2 + rand.range(-80, 80), S / 2 + rand.range(-80, 80), 3, 7); }
  } else {
    parchment(ctx, S);
    ctx.strokeStyle = 'rgba(110,80,40,0.55)';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 14, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = red ? (isXmas() ? '#c0102a' : '#b3202a') : isXmas() ? '#4a2a14' : '#2d2116';
  ctx.font = `bold ${red ? 112 : 100}px Georgia, 'Times New Roman', serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(n), S / 2, S / 2 - 14);
  const p = pips(n);
  for (let i = 0; i < p; i++) {
    ctx.beginPath();
    ctx.arc(S / 2 + (i - (p - 1) / 2) * 20, S / 2 + 62, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const tokenSides: Record<string, THREE.Material> = {};
let tokenGeo: THREE.CylinderGeometry | null = null;
/** One number token (side + printed top), upright when viewed from the south. */
export function tokenMesh(n: number): THREE.Mesh {
  const side = (tokenSides[isXmas() ? 'x' : 'c'] ??= new THREE.MeshStandardMaterial({ color: isXmas() ? '#c8904e' : '#d9c49a', roughness: 0.6 }));
  if (!tokenGeo) { tokenGeo = new THREE.CylinderGeometry(0.25, 0.26, 0.05, 40); tokenGeo.groups = tokenGeo.groups.slice(0, 2); }
  const top = new THREE.MeshStandardMaterial({ map: tokenTexture(n), roughness: 0.55 });
  const m = new THREE.Mesh(tokenGeo, [side, top]);
  m.rotation.y = Math.PI / 2;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function makeTokens(s: GameState): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tokens';
  s.hexes.forEach((h, i) => {
    if (h.number === null || h.hidden || h.terrain === 'sea') return;
    const m = tokenMesh(h.number);
    const c = hexCenter(i);
    m.position.set(c.x, TILE_TOP + 0.025, c.z);
    m.userData.hex = i;
    group.add(m);
  });
  return group;
}

function signTexture(type: PortType): THREE.CanvasTexture {
  const W = 256, H = 144;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8a5a32';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 6; i++) { ctx.fillStyle = `rgba(60,30,10,${0.15 + (i % 2) * 0.1})`; ctx.fillRect(0, i * 24, W, 2); }
  ctx.fillStyle = '#f7ead0';
  roundRect(ctx, 10, 10, W - 20, H - 20, 14);
  ctx.fill();
  ctx.fillStyle = '#3a2614';
  ctx.font = 'bold 66px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const generic = type === 'generic';
  ctx.fillText(generic ? '3:1' : '2:1', generic ? W / 2 - 34 : W / 2 - 40, H / 2 + 3);
  const cx = W - 62;
  ctx.fillStyle = generic ? '#6c5a44' : RES_COLORS[type];
  ctx.beginPath(); ctx.arc(cx, H / 2, 40, 0, Math.PI * 2); ctx.fill();
  drawResourceIcon(ctx, type, cx, H / 2, 58, '#fff');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export interface PortVisual { sign: THREE.Object3D; boat: THREE.Object3D; boatBaseY: number }

/** Wooden piers bridging the two port vertices out to a docked sailboat and a billboard signpost. */
export function makePorts(s: GameState): { group: THREE.Group; visuals: PortVisual[] } {
  const group = new THREE.Group();
  group.name = 'ports';
  const rand = new Rand(555);
  const xmas = isXmas();
  const snowTop = (_x: number, y: number) => (xmas && y > 0.06 ? '#f4f8ff' : null);
  const geoms: THREE.BufferGeometry[] = [];
  const visuals: PortVisual[] = [];
  const woodMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8 });
  const signWood = new THREE.MeshStandardMaterial({ color: '#7b4f2b', roughness: 0.8, flatShading: true });
  const postMat = new THREE.MeshStandardMaterial({ color: '#6b4a2b', roughness: 0.8, flatShading: true });
  for (const port of s.ports) {
    const [va, vb] = port.vertices.map(vertexPos);
    const eh = graphOf(s).edges[port.edge].hexes;
    const hex = eh.find((x) => s.hexes[x].terrain !== 'sea') ?? eh[0];
    const c = hexCenter(hex);
    const mid = va.clone().add(vb).multiplyScalar(0.5);
    const out = mid.clone().sub(c).setY(0).normalize();
    const yaw = Math.atan2(out.x, out.z);
    const deckY = 0.05;
    // main pier running outward
    const pierStart = mid.clone().addScaledVector(out, 0.15);
    const L = 1.05;
    const pierMid = pierStart.clone().addScaledVector(out, L / 2);
    for (let i = 0; i < 10; i++) {
      const p = pierStart.clone().addScaledVector(out, (i + 0.5) * (L / 10));
      geoms.push(paint(place(new THREE.BoxGeometry(0.24, 0.025, L / 10 - 0.012), p.x, deckY, p.z, yaw), rand.pick(['#a77a4c', '#9a6d41', '#b38657']), rand, 0.06, snowTop));
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const p = pierStart.clone().addScaledVector(out, 0.1 + i * 0.3);
        const px = p.x + Math.cos(yaw) * 0.12 * side, pz = p.z - Math.sin(yaw) * 0.12 * side;
        geoms.push(paint(place(new THREE.CylinderGeometry(0.022, 0.025, 0.4, 6), px, deckY - 0.12, pz), '#6b4a2b', rand));
      }
    }
    // gangways from each port vertex to the pier head – make the 2 owning vertices explicit
    for (const v of [va, vb]) {
      const from = v.clone().setY(TILE_TOP + 0.005);
      const to = pierStart.clone().setY(deckY + 0.012);
      const d = to.clone().sub(from);
      const len = d.length();
      const m = from.clone().add(to).multiplyScalar(0.5);
      const g = new THREE.BoxGeometry(0.07, 0.018, len);
      const pitch = Math.atan2(-(to.y - from.y), Math.hypot(d.x, d.z));
      geoms.push(paint(place(g, m.x, m.y, m.z, Math.atan2(d.x, d.z), 1, pitch), '#c29a66', rand));
      geoms.push(paint(place(new THREE.CylinderGeometry(0.03, 0.035, 0.05, 8), from.x, from.y + 0.02, from.z), '#d4b07a', rand));
    }
    geoms.push(paint(place(new THREE.BoxGeometry(0.26, 0.03, 0.08), pierMid.x, deckY, pierMid.z, yaw + Math.PI / 2), '#8a5f38', rand));

    // sailboat docked alongside the pier end
    const boat = new THREE.Group();
    const hull = new THREE.BoxGeometry(0.34, 0.08, 0.13, 3, 1, 1);
    const hp = hull.getAttribute('position');
    for (let i = 0; i < hp.count; i++) {
      const x = hp.getX(i), y = hp.getY(i);
      if (x > 0.1) hp.setZ(i, hp.getZ(i) * 0.15);
      if (y < 0) { hp.setZ(i, hp.getZ(i) * 0.55); hp.setX(i, x * 0.85); }
    }
    const hullCol = port.type === 'generic' ? '#f2efe6' : RES_COLORS[port.type];
    const parts = [
      paint(hull, '#7b4b2a', rand, 0.04, (_x, y) => (y > 0.02 ? '#5a3a20' : y > -0.01 ? hullCol : null)),
      paint(place(new THREE.CylinderGeometry(0.008, 0.01, 0.42, 5), -0.02, 0.24, 0), '#5a3a20', rand),
    ];
    const sail = new THREE.BufferGeometry();
    sail.setAttribute('position', new THREE.Float32BufferAttribute([-0.01, 0.43, 0, -0.01, 0.08, 0, -0.17, 0.1, 0, -0.01, 0.43, 0, -0.17, 0.1, 0, -0.01, 0.08, 0], 3));
    const sail2 = new THREE.BufferGeometry();
    sail2.setAttribute('position', new THREE.Float32BufferAttribute([0.0, 0.38, 0, 0.13, 0.08, 0, 0.0, 0.08, 0, 0.0, 0.38, 0, 0.0, 0.08, 0, 0.13, 0.08, 0], 3));
    parts.push(paint(sail, '#fbf6ea', rand, 0.03), paint(sail2, '#efe6d2', rand, 0.03));
    const flag = new THREE.BufferGeometry();
    flag.setAttribute('position', new THREE.Float32BufferAttribute([-0.02, 0.45, 0, -0.02, 0.41, 0, -0.1, 0.43, 0, -0.02, 0.45, 0, -0.1, 0.43, 0, -0.02, 0.41, 0], 3));
    parts.push(paint(flag, '#c8403a', rand));
    if (xmas) {
      // lantern skiff: glowing lantern on a bow pole + a snowy tarp
      parts.push(paint(place(new THREE.CylinderGeometry(0.004, 0.004, 0.14, 4), 0.15, 0.08, 0), '#3a2a1c', rand));
      parts.push(paint(place(new THREE.BoxGeometry(0.03, 0.04, 0.03), 0.15, 0.16, 0), '#ffd76a', rand, 0));
      parts.push(paint(place(new THREE.BoxGeometry(0.12, 0.02, 0.1), -0.08, 0.05, 0), '#f4f8ff', rand, 0.02));
    }
    const boatMesh = new THREE.Mesh(merge(parts), woodMat);
    boatMesh.castShadow = true;
    boat.add(boatMesh);
    const boatPos = pierStart.clone().addScaledVector(out, L - 0.12);
    const perp = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    boatPos.addScaledVector(perp, 0.27);
    boat.position.set(boatPos.x, WATER_Y + 0.04, boatPos.z);
    boat.rotation.y = yaw - Math.PI / 2;
    group.add(boat);

    // billboard signpost
    const sign = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.42, 6), postMat);
    post.position.y = 0.21;
    post.castShadow = true;
    sign.add(post);
    const tex = signTexture(port.type);
    const board = new THREE.Group();
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.24, 0.025), signWood);
    back.castShadow = true;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.22), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }));
    face.position.z = 0.0135;
    board.add(back, face);
    board.position.y = 0.46;
    board.rotation.x = -0.25;
    sign.add(board);
    const sp = pierStart.clone().addScaledVector(out, 0.45).addScaledVector(perp, -0.22);
    sign.position.set(sp.x, deckY - 0.05, sp.z);
    group.add(sign);
    visuals.push({ sign, boat, boatBaseY: boat.position.y });
  }
  const pierMesh = new THREE.Mesh(merge(geoms), woodMat);
  pierMesh.castShadow = true;
  pierMesh.receiveShadow = true;
  group.add(pierMesh);
  return { group, visuals };
}
