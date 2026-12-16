import { graphFor, radiusCoords, type BoardGraph } from './graph';
import { randInt, shuffle } from './rng';
import type { BoardHex, GameConfig, Port, PortType, Terrain } from './types';

export interface MapSpec {
  coords: [number, number][];
  hexes: BoardHex[];
  ports: Port[];
  robberHex: number;
  pirateHex: number;
  /** Hex indices players may settle next to during setup (null = anywhere on land). */
  setupHexes: number[] | null;
  islandBonusVP: number;
  name: string;
}

export const BASE_TERRAIN: Terrain[] = [
  ...Array<Terrain>(4).fill('wood'), ...Array<Terrain>(4).fill('sheep'), ...Array<Terrain>(4).fill('wheat'),
  ...Array<Terrain>(3).fill('brick'), ...Array<Terrain>(3).fill('ore'), 'desert',
];
export const BASE_TOKENS = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
export const GRAND_TERRAIN: Terrain[] = [
  ...Array<Terrain>(6).fill('wood'), ...Array<Terrain>(6).fill('sheep'), ...Array<Terrain>(6).fill('wheat'),
  ...Array<Terrain>(5).fill('brick'), ...Array<Terrain>(5).fill('ore'), 'desert', 'desert',
];
export const GRAND_TOKENS = [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12];
export const BASE_PORTS: PortType[] = ['generic', 'generic', 'generic', 'generic', 'wood', 'brick', 'sheep', 'wheat', 'ore'];
export const GRAND_PORTS: PortType[] = [...BASE_PORTS, 'generic', 'sheep'];

/** 3-4-5-6-5-4-3 rows: the 30-hex Grand Table island. */
export function grandCoords(): [number, number][] {
  const out: [number, number][] = [];
  for (let r = -3; r <= 3; r++) for (let q = -3; q <= 2; q++) if (q + r >= -3 && q + r <= 2) out.push([q, r]);
  return out;
}

export const isLandTerrain = (t: Terrain) => t !== 'sea';

export function hasAdjacentRed(g: BoardGraph, hexes: BoardHex[]): boolean {
  return g.hexes.some((h, i) => {
    const n = hexes[i].number;
    if (n !== 6 && n !== 8) return false;
    return h.neighbors.some((j) => hexes[j].number === 6 || hexes[j].number === 8);
  });
}

/** Deal tokens onto the given land hexes, re-shuffling until no 6/8 touch. */
export function dealTokens(s: { rng: number }, g: BoardGraph, hexes: BoardHex[], targets: number[], pool: number[]) {
  for (let attempt = 0; attempt < 20000; attempt++) {
    const tokens = shuffle(s, [...pool]);
    targets.forEach((h, i) => (hexes[h].number = tokens[i] ?? null));
    if (!hasAdjacentRed(g, hexes)) return;
  }
}

/** Evenly spaced ports on a closed coast ring (never sharing a vertex when the ring is ≥ 2·n). */
export function ringPorts(s: { rng: number }, g: BoardGraph, ring: number[], types: PortType[]): Port[] {
  const n = types.length;
  const shuffled = shuffle(s, [...types]);
  const offset = randInt(s, Math.max(1, Math.floor(ring.length / n)));
  const out: Port[] = [];
  for (let i = 0; i < n; i++) {
    const edge = ring[(Math.round((i * ring.length) / n) + offset) % ring.length];
    out.push({ edge, type: shuffled[i], vertices: [...g.edges[edge].v] as [number, number] });
  }
  return out;
}

function classicMap(s: { rng: number }, coords: [number, number][], terrainPool: Terrain[], tokens: number[], ports: PortType[], name: string): MapSpec {
  const g = graphFor(coords);
  const terrains = shuffle(s, [...terrainPool]);
  const hexes: BoardHex[] = terrains.map((t) => ({ terrain: t, number: null }));
  const targets = hexes.map((h, i) => (h.terrain === 'desert' ? -1 : i)).filter((i) => i >= 0);
  dealTokens(s, g, hexes, targets, tokens);
  return {
    coords, hexes, name,
    ports: ringPorts(s, g, g.coast, ports),
    robberHex: hexes.findIndex((h) => h.terrain === 'desert'),
    pirateHex: -1, setupHexes: null, islandBonusVP: 0,
  };
}

export type TidesGenerator = (s: { rng: number }, config: GameConfig) => MapSpec;
const tidesGenerators: Partial<Record<NonNullable<GameConfig['tides']>, TidesGenerator>> = {};
export function registerTides(id: NonNullable<GameConfig['tides']>, gen: TidesGenerator) { tidesGenerators[id] = gen; }

export function generateMap(s: { rng: number }, config: GameConfig): MapSpec {
  if (config.tides) {
    const gen = tidesGenerators[config.tides];
    if (!gen) throw new Error(`Unknown Tides scenario ${config.tides}`);
    return gen(s, config);
  }
  if (config.grand && config.players > 4) return classicMap(s, grandCoords(), GRAND_TERRAIN, GRAND_TOKENS, GRAND_PORTS, 'Grand Table');
  return classicMap(s, radiusCoords(2), BASE_TERRAIN, BASE_TOKENS, BASE_PORTS, 'Classic Isle');
}
