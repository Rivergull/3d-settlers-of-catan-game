/**
 * Canonical topology of the 19-hex island, derived purely from axial coordinates.
 * Pointy-top hexes: each hex "owns" its top (N) and bottom (S) corner, every other
 * corner is the N/S corner of a neighbour. Vertex identity is therefore exact and
 * never depends on floating-point world positions.
 */
export interface HexNode { q: number; r: number; vertices: number[]; edges: number[]; neighbors: number[] }
export interface VertexNode { key: string; q: number; r: number; dir: 'N' | 'S'; hexes: number[]; edges: number[]; adj: number[] }
export interface EdgeNode { key: string; v: [number, number]; hexes: number[] }

export interface BoardGraph {
  hexes: HexNode[];
  vertices: VertexNode[];
  edges: EdgeNode[];
  hexIndex: Map<string, number>;
  /** Coastal edges in ring order around the perimeter (30 for the standard board). */
  coast: number[];
}

const AXIAL_DIRS: [number, number][] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

/** Corner keys of hex (q,r), clockwise from the top: N, NE, SE, S, SW, NW. */
export function cornerKeys(q: number, r: number): [number, number, 'N' | 'S'][] {
  return [
    [q, r, 'N'],
    [q + 1, r - 1, 'S'],
    [q, r + 1, 'N'],
    [q, r, 'S'],
    [q - 1, r + 1, 'N'],
    [q, r - 1, 'S'],
  ];
}

export function radiusCoords(radius: number): [number, number][] {
  const out: [number, number][] = [];
  for (let r = -radius; r <= radius; r++)
    for (let q = -radius; q <= radius; q++) if (Math.abs(q + r) <= radius) out.push([q, r]);
  return out;
}

export function buildGraph(radius = 2): BoardGraph { return buildGraphFromCoords(radiusCoords(radius)); }

/** Build the canonical vertex/edge graph for any set of axial hex coordinates. */
export function buildGraphFromCoords(coords: [number, number][]): BoardGraph {
  const hexes: HexNode[] = [];
  const hexIndex = new Map<string, number>();
  for (const [q, r] of coords) {
    hexIndex.set(`${q},${r}`, hexes.length);
    hexes.push({ q, r, vertices: [], edges: [], neighbors: [] });
  }
  const vertices: VertexNode[] = [];
  const vIndex = new Map<string, number>();
  const edges: EdgeNode[] = [];
  const eIndex = new Map<string, number>();

  const vertexId = (q: number, r: number, dir: 'N' | 'S') => {
    const key = `${q},${r},${dir}`;
    let id = vIndex.get(key);
    if (id === undefined) {
      id = vertices.length;
      vIndex.set(key, id);
      vertices.push({ key, q, r, dir, hexes: [], edges: [], adj: [] });
    }
    return id;
  };

  hexes.forEach((h, hi) => {
    const vs = cornerKeys(h.q, h.r).map(([q, r, d]) => vertexId(q, r, d));
    h.vertices = vs;
    vs.forEach((v) => vertices[v].hexes.push(hi));
    for (let i = 0; i < 6; i++) {
      const a = vs[i], b = vs[(i + 1) % 6];
      const [lo, hi2] = a < b ? [a, b] : [b, a];
      const key = `${vertices[lo].key}|${vertices[hi2].key}`;
      let e = eIndex.get(key);
      if (e === undefined) {
        e = edges.length;
        eIndex.set(key, e);
        edges.push({ key, v: [lo, hi2], hexes: [] });
        vertices[lo].edges.push(e);
        vertices[hi2].edges.push(e);
        vertices[lo].adj.push(hi2);
        vertices[hi2].adj.push(lo);
      }
      edges[e].hexes.push(hi);
      h.edges.push(e);
    }
    for (const [dq, dr] of AXIAL_DIRS) {
      const n = hexIndex.get(`${h.q + dq},${h.r + dr}`);
      if (n !== undefined) h.neighbors.push(n);
    }
  });

  // Walk the perimeter cycle (edges bordered by exactly one hex).
  const coastal = edges.map((e, i) => (e.hexes.length === 1 ? i : -1)).filter((i) => i >= 0);
  const coastSet = new Set(coastal);
  const coast: number[] = [];
  if (coastal.length) {
    let cur = coastal[0];
    let prevVertex = edges[cur].v[0];
    while (coast.length < coastal.length) {
      coast.push(cur);
      const nextVertex = edges[cur].v[0] === prevVertex ? edges[cur].v[1] : edges[cur].v[0];
      const next = vertices[nextVertex].edges.find((e) => e !== cur && coastSet.has(e));
      if (next === undefined) break;
      prevVertex = nextVertex;
      cur = next;
    }
  }
  return { hexes, vertices, edges, hexIndex, coast };
}

export const GRAPH = buildGraph(2);

const cache = new Map<string, BoardGraph>();
/** Cached graph for a coordinate list (state stays plain JSON; graphs are derived). */
const byRef = new WeakMap<object, BoardGraph>();
export function graphFor(coords: [number, number][]): BoardGraph {
  const hit = byRef.get(coords);
  if (hit) return hit;
  const key = coords.map((c) => c.join(',')).join(';');
  let g = cache.get(key);
  if (!g) { g = buildGraphFromCoords(coords); cache.set(key, g); }
  byRef.set(coords, g);
  return g;
}
export function graphOf(s: { coords: [number, number][] }): BoardGraph { return graphFor(s.coords); }

export function edgeBetween(a: number, b: number, g: BoardGraph = GRAPH): number {
  const e = g.vertices[a].edges.find((x) => g.edges[x].v.includes(b));
  return e ?? -1;
}
export function otherEnd(edge: number, v: number, g: BoardGraph = GRAPH): number {
  const [a, b] = g.edges[edge].v;
  return a === v ? b : a;
}
