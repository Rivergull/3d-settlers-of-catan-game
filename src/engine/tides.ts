/**
 * Tides & Isles scenario generators. Every map is a hex region full of sea with islands
 * placed on it; the outer ring is always open water so the frame has a coastline.
 */
import { graphFor, radiusCoords, type BoardGraph } from './graph';
import {
  BASE_TERRAIN, BASE_TOKENS, GRAND_TERRAIN, dealTokens, grandCoords, registerTides, type MapSpec,
} from './maps';
import { randInt, shuffle } from './rng';
import type { BoardHex, GameConfig, Port, PortType, Terrain } from './types';

type R = { rng: number };
const key = (q: number, r: number) => `${q},${r}`;
const dist = (q: number, r: number) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));

/** Hexes of one ring, in walking order. */
export function ringCoords(radius: number): [number, number][] {
  if (radius === 0) return [[0, 0]];
  const dirs: [number, number][] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  const out: [number, number][] = [];
  let q = -radius, r = radius; // start at direction 4 * radius
  for (let side = 0; side < 6; side++) {
    for (let i = 0; i < radius; i++) {
      out.push([q, r]);
      q += dirs[side][0]; r += dirs[side][1];
    }
  }
  return out;
}

/** Token pool of any size, drawn evenly from the classic distribution. */
function tokenPool(r: R, n: number): number[] {
  const out: number[] = [];
  while (out.length < n) out.push(...shuffle(r, [...BASE_TOKENS]));
  return out.slice(0, n);
}

/** Build a sea-filled map over `coords` with land assignments. */
function blank(coords: [number, number][]): { hexes: BoardHex[]; idx: Map<string, number>; g: BoardGraph } {
  const g = graphFor(coords);
  const idx = new Map<string, number>();
  coords.forEach(([q, r], i) => idx.set(key(q, r), i));
  return { hexes: coords.map(() => ({ terrain: 'sea' as Terrain, number: null })), idx, g };
}

const isLand = (h: BoardHex) => h.terrain !== 'sea';

/** Harbours on coastal edges of the given hexes, evenly spread by angle, never sharing a corner. */
function coastPorts(r: R, g: BoardGraph, hexes: BoardHex[], landSet: Set<number>, types: PortType[]): Port[] {
  const cand: { e: number; ang: number }[] = [];
  g.edges.forEach((ed, e) => {
    const land = ed.hexes.filter((h) => landSet.has(h));
    const sea = ed.hexes.filter((h) => !isLand(hexes[h]) || hexes[h].hidden);
    if (land.length !== 1 || (sea.length !== 1 && ed.hexes.length !== 1)) return;
    if (hexes[land[0]].terrain === 'desert') return;
    const h = g.hexes[land[0]];
    const x = Math.sqrt(3) * (h.q + h.r / 2), z = 1.5 * h.r;
    cand.push({ e, ang: Math.atan2(z, x) + (e % 7) * 1e-3 });
  });
  cand.sort((a, b) => a.ang - b.ang);
  const out: Port[] = [];
  const used = new Set<number>();
  const shuffled = shuffle(r, [...types]);
  const n = Math.min(types.length, cand.length);
  const off = randInt(r, Math.max(1, Math.floor(cand.length / Math.max(1, n))));
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < cand.length; k++) {
      const c = cand[(Math.round((i * cand.length) / n) + off + k) % cand.length];
      const [a, b] = g.edges[c.e].v;
      if (used.has(a) || used.has(b)) continue;
      // keep a corner between harbours
      if ([a, b].some((v) => g.vertices[v].adj.some((w) => used.has(w)))) continue;
      used.add(a); used.add(b);
      out.push({ edge: c.e, type: shuffled[i], vertices: [a, b] });
      break;
    }
  }
  return out;
}

function landIndices(hexes: BoardHex[]) { return hexes.map((h, i) => (isLand(h) && h.terrain !== 'desert' ? i : -1)).filter((i) => i >= 0); }

function finish(r: R, name: string, coords: [number, number][], hexes: BoardHex[], g: BoardGraph, ports: Port[],
  setupHexes: number[] | null, pirateHex: number, bonus: number): MapSpec {
  const land = landIndices(hexes);
  dealTokens(r, g, hexes, land, tokenPool(r, land.length));
  const desert = hexes.findIndex((h) => h.terrain === 'desert' && !h.hidden);
  return { coords, hexes, ports, robberHex: desert, pirateHex, setupHexes, islandBonusVP: bonus, name };
}

const PORT_SET = (grand: boolean): PortType[] => grand
  ? ['generic', 'generic', 'generic', 'generic', 'generic', 'wood', 'brick', 'sheep', 'wheat', 'ore', 'sheep']
  : ['generic', 'generic', 'generic', 'generic', 'wood', 'brick', 'sheep', 'wheat', 'ore'];

// ───────────────────────── New Horizons ─────────────────────────
/** Home island in the middle, a moat of sea, and gold-rich islets around the rim. */
function horizons(r: R, cfg: GameConfig): MapSpec {
  const grand = cfg.players > 4;
  const R0 = grand ? 3 : 2;
  const RAD = R0 + 3;
  const coords = radiusCoords(RAD);
  const { hexes, idx, g } = blank(coords);
  const home = grand ? grandCoords() : radiusCoords(2);
  const homeTerr = shuffle(r, grand ? [...GRAND_TERRAIN] : [...BASE_TERRAIN]);
  const homeIdx = home.map(([q, rr]) => idx.get(key(q, rr))!);
  homeIdx.forEach((h, i) => (hexes[h].terrain = homeTerr[i]));
  // outer islets on ring RAD-1 : runs of land separated by sea
  const ring = ringCoords(RAD - 1);
  const shift = randInt(r, ring.length);
  const nIslets = grand ? 6 : 5;
  const seg = Math.floor(ring.length / nIslets);
  const isletTerr: Terrain[] = shuffle(r, ['gold', 'gold', ...(grand ? ['gold'] as Terrain[] : []),
    'wood', 'brick', 'sheep', 'wheat', 'ore', 'ore', 'wheat', 'sheep', 'brick', 'wood', 'sheep', 'wheat', 'ore']);
  const rest = isletTerr.filter((x) => x !== 'gold');
  const nGold = grand ? 3 : 2;
  let ti = 0;
  for (let k = 0; k < nIslets; k++) {
    const len = 2 + (k % 2);
    for (let j = 0; j < len && j < seg - 1; j++) {
      const [q, rr] = ring[(shift + k * seg + j) % ring.length];
      hexes[idx.get(key(q, rr))!].terrain = j === 1 && k < nGold ? 'gold' : rest[ti++ % rest.length];
    }
  }
  const pirate = idx.get(key(...ringCoords(R0 + 1)[randInt(r, 6 * (R0 + 1))]))!;
  const ports = coastPorts(r, g, hexes, new Set(homeIdx), PORT_SET(grand));
  return finish(r, 'New Horizons', coords, hexes, g, ports, homeIdx, pirate, 2);
}

// ───────────────────────── Archipelago of Four ─────────────────────────
/** Grow separate islands from seeds; islands never touch each other. */
function growIslands(r: R, hexes: BoardHex[], g: BoardGraph, idx: Map<string, number>, seeds: [number, number][], size: number, maxDist: number): number[][] {
  const owner = hexes.map(() => -1);
  const islands: number[][] = seeds.map(() => []);
  const free = (h: number, me: number) => {
    const { q, r: rr } = g.hexes[h];
    if (owner[h] !== -1 || dist(q, rr) > maxDist) return false;
    return g.hexes[h].neighbors.every((n) => owner[n] === -1 || owner[n] === me);
  };
  seeds.forEach(([q, rr], i) => { const h = idx.get(key(q, rr))!; owner[h] = i; islands[i].push(h); });
  for (let round = 0; round < size * 4; round++) {
    let grew = false;
    islands.forEach((isl, i) => {
      if (isl.length >= size) return;
      const frontier = [...new Set(isl.flatMap((h) => g.hexes[h].neighbors))].filter((n) => free(n, i));
      if (!frontier.length) return;
      const pick = frontier[randInt(r, frontier.length)];
      owner[pick] = i; isl.push(pick); grew = true;
    });
    if (!grew) break;
  }
  return islands;
}

function four(r: R, cfg: GameConfig): MapSpec {
  const grand = cfg.players > 4;
  const RAD = grand ? 6 : 5;
  const coords = radiusCoords(RAD);
  const { hexes, idx, g } = blank(coords);
  const nIsl = grand ? 6 : 4;
  const ring = ringCoords(3);
  const shift = randInt(r, ring.length);
  const seeds: [number, number][] = Array.from({ length: nIsl }, (_, i) => ring[(Math.round((i * ring.length) / nIsl) + shift) % ring.length]);
  const size = grand ? 6 : 6;
  const islands = growIslands(r, hexes, g, idx, seeds, size, RAD - 1);
  void nIsl;
  const all = islands.flat();
  const pool = shuffle(r, grand ? [...GRAND_TERRAIN].slice(0, all.length) : [...BASE_TERRAIN, 'wood', 'sheep', 'wheat', 'gold', 'brick', 'ore'].slice(0, all.length) as Terrain[]);
  // keep at most one desert per map edge-case: replace extra deserts with gold
  let deserts = 0;
  all.forEach((h, i) => {
    let t = pool[i % pool.length];
    if (t === 'desert' && ++deserts > 1) t = 'gold';
    hexes[h].terrain = t;
  });
  const sea = hexes.map((h, i) => (h.terrain === 'sea' && dist(g.hexes[i].q, g.hexes[i].r) <= 1 ? i : -1)).filter((i) => i >= 0);
  const pirate = sea.length ? sea[randInt(r, sea.length)] : hexes.findIndex((h) => h.terrain === 'sea');
  const ports = coastPorts(r, g, hexes, new Set(all), PORT_SET(grand));
  return finish(r, 'Archipelago of Four', coords, hexes, g, ports, null, pirate, 2);
}

// ───────────────────────── The Mistlands ─────────────────────────
/** Home island; everything beyond is hidden in fog until a road or ship reaches it. */
function mist(r: R, cfg: GameConfig): MapSpec {
  const grand = cfg.players > 4;
  const R0 = grand ? 3 : 2;
  const RAD = R0 + 3;
  const coords = radiusCoords(RAD);
  const { hexes, idx, g } = blank(coords);
  const home = grand ? grandCoords() : radiusCoords(2);
  const homeTerr = shuffle(r, grand ? [...GRAND_TERRAIN] : [...BASE_TERRAIN]);
  const homeIdx = home.map(([q, rr]) => idx.get(key(q, rr))!);
  const homeSet = new Set(homeIdx);
  homeIdx.forEach((h, i) => (hexes[h].terrain = homeTerr[i]));
  // a revealed ring of shallows around home, then fog out to the open-sea rim
  const fogged = hexes.map((_, i) => i).filter((i) => {
    if (homeSet.has(i)) return false;
    const d = dist(g.hexes[i].q, g.hexes[i].r);
    if (d >= RAD) return false;
    return !g.hexes[i].neighbors.some((n) => homeSet.has(n));
  });
  const nLand = Math.round(fogged.length * 0.55);
  const landTerr: Terrain[] = [];
  const cycle: Terrain[] = ['wood', 'sheep', 'wheat', 'brick', 'ore', 'gold', 'wood', 'sheep', 'wheat', 'ore', 'brick', 'desert'];
  while (landTerr.length < nLand) landTerr.push(...cycle);
  const order = shuffle(r, [...fogged]);
  order.forEach((h, i) => {
    hexes[h].hidden = true;
    hexes[h].terrain = i < nLand ? landTerr[i] : 'sea';
  });
  const open = hexes.map((h, i) => (h.terrain === 'sea' && !h.hidden && !homeSet.has(i) ? i : -1)).filter((i) => i >= 0);
  const pirate = open[randInt(r, open.length)];
  const ports = coastPorts(r, g, hexes, homeSet, PORT_SET(grand));
  return finish(r, 'The Mistlands', coords, hexes, g, ports, homeIdx, pirate, 0);
}

registerTides('horizons', horizons);
registerTides('four', four);
registerTides('mist', mist);
export const TIDES_LOADED = true;
