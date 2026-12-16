import {
  CARDS, COMMODITIES, COSTS, RESOURCES, discardAmount, emptyRes, graphOf, hasRes, isFullPhase, isLandHex, isLandVertex,
  legalCities, legalRoads, legalRobberHexes, legalSettlements, legalShipMoves, legalShips, movableShips, otherEnd, pips,
  playableDev, playerTradesOn, resOf, roadEdge, shipEdge, stealCandidatesFor, totalRes, tradeRatio, vertexIsland, victoryPoints,
  type Action, type Card, type GameState, type ResCounts, type Resource,
} from '../engine';
import * as BK from './botKeeps';

export type Difficulty = 'Easy' | 'Normal' | 'Hard';

export interface Personality {
  id: string;
  name: string;
  title: string;
  difficulty: Difficulty;
  blurb: string;
  noise: number;            // random perturbation of utilities (0 = perfectly greedy)
  weights: ResCounts;       // card preferences
  city: number; settlement: number; road: number; dev: number;
  ship: number;             // appetite for sea routes (Tides & Isles)
  knightAggro: number;      // willingness to play knights proactively
  tradeThreshold: number;   // min value gain to accept a trade
  proposals: number;        // trade offers per turn
  lookahead: number;        // road-planning depth toward settlement spots
  keepsMilitary: number;    // Keeps & Knights: knight/defence focus
  keepsProgress: number;    // Keeps & Knights: city improvement focus
}

const w = (o: Partial<ResCounts>) => resOf({ paper: 1, cloth: 1, coin: 1, ...o });

export const PERSONALITIES: Personality[] = [
  {
    id: 'builder', name: 'Ivo', title: 'the Builder', difficulty: 'Normal',
    blurb: 'Grows cities on ore & grain. Balanced, steady trader.',
    noise: 0.12, weights: w({ wood: 0.9, brick: 0.9, sheep: 0.8, wheat: 1.25, ore: 1.3 }),
    city: 1.25, settlement: 1.0, road: 0.9, dev: 0.9, ship: 0.9, knightAggro: 0.4, tradeThreshold: 0.25, proposals: 1, lookahead: 2,
    keepsMilitary: 1.0, keepsProgress: 1.2,
  },
  {
    id: 'expansionist', name: 'Sable', title: 'the Expansionist', difficulty: 'Hard',
    blurb: 'Races for land and Longest Road. Shrewd, rarely gifts a trade.',
    noise: 0, weights: w({ wood: 1.3, brick: 1.3, sheep: 1.0, wheat: 1.1, ore: 0.8 }),
    city: 1.0, settlement: 1.3, road: 1.25, dev: 0.75, ship: 1.15, knightAggro: 0.5, tradeThreshold: 0.6, proposals: 1, lookahead: 3,
    keepsMilitary: 1.1, keepsProgress: 1.0,
  },
  {
    id: 'warlord', name: 'Grimm', title: 'the Warlord', difficulty: 'Easy',
    blurb: 'Hoards knights and harries the leader. Impulsive.',
    noise: 0.35, weights: w({ wood: 0.9, brick: 0.9, sheep: 1.15, wheat: 1.1, ore: 1.15 }),
    city: 1.0, settlement: 0.95, road: 0.8, dev: 1.5, ship: 0.8, knightAggro: 1.0, tradeThreshold: -0.2, proposals: 1, lookahead: 1,
    keepsMilitary: 1.6, keepsProgress: 0.7,
  },
  {
    id: 'merchant', name: 'Maren', title: 'the Merchant', difficulty: 'Normal',
    blurb: 'Lives on harbours and haggling. Trades often, fair to a fault.',
    noise: 0.15, weights: w({ wood: 1.0, brick: 1.0, sheep: 1.1, wheat: 1.1, ore: 1.0, cloth: 1.2, coin: 1.1 }),
    city: 1.05, settlement: 1.1, road: 1.0, dev: 0.85, ship: 1.0, knightAggro: 0.3, tradeThreshold: 0.05, proposals: 2, lookahead: 2,
    keepsMilitary: 0.8, keepsProgress: 1.3,
  },
  {
    id: 'navigator', name: 'Corvin', title: 'the Navigator', difficulty: 'Hard',
    blurb: 'Charts every channel. Ships first, questions later.',
    noise: 0.04, weights: w({ wood: 1.25, brick: 1.0, sheep: 1.25, wheat: 1.0, ore: 0.95 }),
    city: 1.05, settlement: 1.2, road: 1.0, dev: 0.8, ship: 1.5, knightAggro: 0.6, tradeThreshold: 0.45, proposals: 1, lookahead: 3,
    keepsMilitary: 1.2, keepsProgress: 1.1,
  },
];

/** Per-bot scratch state reset each turn – keeps trade attempts bounded. */
export interface BotMemory { turn: number; seat: number; proposals: number; bankTrades: number; actions: number; failed: number; shipPlanned: boolean }
export function freshMemory(): BotMemory { return { turn: -1, seat: -1, proposals: 0, bankTrades: 0, actions: 0, failed: 0, shipPlanned: false }; }

export type BotDecision =
  | { kind: 'action'; action: Action }
  | { kind: 'propose'; partner: number; give: ResCounts; get: ResCounts };

// ───────────────────────── helpers ─────────────────────────

let noiseSeed = 1;
export function noiseRand(): number {
  noiseSeed = (Math.imul(noiseSeed ^ (noiseSeed >>> 15), 2246822519) + 0x9e3779b9) | 0;
  return ((noiseSeed >>> 0) % 100000) / 100000;
}
export function seedBotNoise(seed: number) { noiseSeed = seed | 0 || 1; }
export function jitter(v: number, pers: Personality): number {
  return pers.noise ? v * (1 + pers.noise * (noiseRand() * 2 - 1)) : v;
}

/** Expected pips per card from a player's buildings (cities count double; gold spreads evenly). */
export function production(s: GameState, p: number): ResCounts {
  const out = emptyRes();
  const g = graphOf(s);
  s.buildings.forEach((b, v) => {
    if (!b || b.player !== p) return;
    for (const h of g.vertices[v].hexes) {
      const hex = s.hexes[h];
      const t = hex.terrain;
      if (t === 'desert' || t === 'sea' || hex.hidden || h === s.robberHex) continue;
      const pp = pips(hex.number) * (b.city ? 2 : 1);
      if (t === 'gold') { for (const r of RESOURCES) out[r] += pp / 5; continue; }
      out[t] += pp;
    }
  });
  return out;
}

function vertexPips(s: GameState, v: number): number {
  return graphOf(s).vertices[v].hexes.reduce((a, h) => a + (h === s.robberHex ? 0.3 : 1) * (isLandHex(s, h) ? pips(s.hexes[h].number) : 0), 0);
}

export function vertexScore(s: GameState, v: number, p: number, pers: Personality, prod = production(s, p)): number {
  let score = 0;
  const g = graphOf(s);
  const seen = new Set<Resource>();
  for (const h of g.vertices[v].hexes) {
    const hex = s.hexes[h];
    const t = hex.terrain;
    if (hex.hidden) { score += 0.8; continue; }          // curiosity about the mist
    if (t === 'desert' || t === 'sea') continue;
    const pip = pips(hex.number) * (h === s.robberHex ? 0.4 : 1);
    if (t === 'gold') { score += pip * 1.35; continue; }
    const scarcity = 1 + 1.0 / (1 + prod[t] / 3);
    score += pip * pers.weights[t] * scarcity;
    if (prod[t] === 0 && !seen.has(t)) score += 1.6;
    seen.add(t);
    if (s.keeps && (t === 'ore' || t === 'wood' || t === 'sheep')) score += 0.15 * pip * pers.keepsProgress;
  }
  const port = s.ports.find((pt) => pt.vertices.includes(v));
  if (port) {
    if (port.type === 'generic') score += pers.id === 'merchant' ? 2.8 : 1.8;
    else {
      const local = g.vertices[v].hexes.filter((h) => s.hexes[h].terrain === port.type)
        .reduce((a, h) => a + pips(s.hexes[h].number), 0);
      score += (pers.id === 'merchant' ? 0.5 : 0.35) * (prod[port.type] + local);
    }
  }
  // Tides: a harbour on open water is a launch point for ships (the only way off the home isle).
  if (s.config.tides && s.players[p].shipsLeft > 0 && g.vertices[v].hexes.some((h) => s.hexes[h].terrain === 'sea')) {
    const fogLeft = s.hexes.some((h) => h.hidden);
    const mine = s.buildings.some((b, u) => b?.player === p && graphOf(s).vertices[u].hexes.some((h) => s.hexes[h].terrain === 'sea'));
    if (!mine) score += (fogLeft ? 2.6 : 1.4) * pers.ship;
  }
  // Tides: first settlement on a foreign island is worth extra victory points.
  if (s.islandBonusVP > 0 && !s.phase.startsWith('setup')) {
    const isl = vertexIsland(s, v);
    if (isl >= 0 && !s.homeIslands[p].includes(isl) && !s.islandBonus[p].includes(isl)) score += 3.2 * s.islandBonusVP;
  }
  return score;
}

export function leader(s: GameState): { player: number; vp: number } {
  let best = { player: 0, vp: -1 };
  s.players.forEach((_, i) => {
    const vp = victoryPoints(s, i, false);
    if (vp > best.vp) best = { player: i, vp };
  });
  return best;
}

export function missing(have: ResCounts, cost: Partial<ResCounts>): ResCounts {
  const m = emptyRes();
  for (const r of CARDS) m[r] = Math.max(0, (cost[r] ?? 0) - have[r]);
  return m;
}

// ───────────────────────── setup ─────────────────────────

function chooseSetupSettlement(s: GameState, p: number, pers: Personality): number {
  const prod = production(s, p);
  const g = graphOf(s);
  let best = -1, bestScore = -Infinity;
  for (const v of legalSettlements(s, p, true)) {
    let sc = jitter(vertexScore(s, v, p, pers, prod), pers);
    sc += 0.1 * g.vertices[v].adj.length;
    if (s.config.tides) {
      // Coastal footholds let ships set out early.
      const coastal = g.vertices[v].hexes.some((h) => !isLandHex(s, h)) || g.vertices[v].hexes.length < 3;
      if (coastal) sc += 0.6 * pers.ship;
    }
    if (sc > bestScore) { bestScore = sc; best = v; }
  }
  return best;
}

/** Best settlement target reachable from the network through this new road/ship. */
/** Per-decision memo of vertex scores (state is not mutated while a bot decides). */
let memo: { s: GameState | null; p: number; prod: ResCounts | null; v: Map<number, number> } = { s: null, p: -1, prod: null, v: new Map() };
function beginMemo(s: GameState, p: number) { memo = { s, p, prod: null, v: new Map() }; }
function memoProd(s: GameState, p: number): ResCounts {
  if (memo.s === s && memo.p === p) return (memo.prod ??= production(s, p));
  return production(s, p);
}
function memoVertex(s: GameState, v: number, p: number, pers: Personality, prod: ResCounts): number {
  if (memo.s !== s || memo.p !== p) return vertexScore(s, v, p, pers, prod);
  let x = memo.v.get(v);
  if (x === undefined) { x = vertexScore(s, v, p, pers, prod); memo.v.set(v, x); }
  return x;
}

function routeTargetScore(s: GameState, p: number, edge: number, pers: Personality, kind: 'road' | 'ship'): number {
  const prod = memoProd(s, p);
  const g = graphOf(s);
  const [a, b] = g.edges[edge].v;
  const arr = kind === 'road' ? s.roads : s.ships;
  const connected = (v: number) => s.buildings[v]?.player === p || g.vertices[v].edges.some((e) => e !== edge && arr[e] === p);
  const start = connected(a) && !connected(b) ? b : connected(b) && !connected(a) ? a : b;
  const depth = kind === 'ship' ? pers.lookahead + 3 : pers.lookahead;
  const decay = kind === 'ship' ? 0.32 : 0.6;
  const okEdge = kind === 'ship' ? (e: number) => shipEdge(s, e) : (e: number) => roadEdge(s, e);
  let best = 0;
  // Breadth-first so each vertex is scored at its shortest distance.
  const dist = new Map<number, number>([[start, 0]]);
  const queue = [start];
  while (queue.length) {
    const v = queue.shift()!;
    const d = dist.get(v)!;
    const b2 = s.buildings[v];
    if (b2 && b2.player !== p) continue;
    if (!b2 && isLandVertex(s, v) && g.vertices[v].adj.every((x) => !s.buildings[x]))
      best = Math.max(best, memoVertex(s, v, p, pers, prod) / (1 + decay * d));
    if (kind === 'ship') {
      // Exploring fog is valuable in itself.
      if (g.vertices[v].hexes.some((h) => s.hexes[h].hidden)) best = Math.max(best, 4 / (1 + decay * d));
    }
    if (d >= depth) continue;
    for (const e of g.vertices[v].edges) {
      if ((s.roads[e] !== -1 && s.roads[e] !== p) || (s.ships[e] !== -1 && s.ships[e] !== p)) continue;
      if (!okEdge(e)) continue;
      const w2 = otherEnd(e, v, g);
      if (dist.has(w2)) continue;
      dist.set(w2, d + 1);
      queue.push(w2);
    }
  }
  return best;
}

interface RouteChoice { edge: number; score: number; kind: 'road' | 'ship' }

function bestRoute(s: GameState, p: number, pers: Personality, kinds: ('road' | 'ship')[] = ['road', 'ship']): RouteChoice | null {
  let best: RouteChoice | null = null;
  const g = graphOf(s);
  const myLen = s.players[p].longestRoad;
  const otherMax = Math.max(0, ...s.players.filter((_, i) => i !== p).map((pl) => pl.longestRoad));
  const consider = (e: number, kind: 'road' | 'ship') => {
    let sc = routeTargetScore(s, p, e, pers, kind) * (kind === 'ship' ? pers.ship : 1);
    // Mistlands: touching a fog bank reveals it (and pays a resource on land).
    if (g.edges[e].hexes.some((h) => s.hexes[h].hidden)) sc += 6;
    if (s.longestRoadOwner !== p && myLen >= 3 && myLen + 2 >= otherMax) {
      const arr = kind === 'road' ? s.roads : s.ships;
      const extendsEnd = g.edges[e].v.some((v) => g.vertices[v].edges.filter((x) => arr[x] === p).length === 1);
      if (extendsEnd) sc += 2.5 * pers.road;
    }
    sc = jitter(sc, pers);
    if (!best || sc > best.score) best = { edge: e, score: sc, kind };
  };
  if (kinds.includes('road') && s.players[p].roadsLeft > 0) for (const e of legalRoads(s, p)) consider(e, 'road');
  if (kinds.includes('ship') && s.players[p].shipsLeft > 0) for (const e of legalShips(s, p)) consider(e, 'ship');
  return best;
}

/** Relocate a dead-end ship toward a better target (once per turn). */
function planShipMove(s: GameState, p: number, pers: Personality): Action | null {
  const ships = movableShips(s, p);
  if (!ships.length) return null;
  let best: { from: number; to: number; gain: number } | null = null;
  for (const from of ships) {
    const here = routeTargetScore(s, p, from, pers, 'ship');
    const dests = legalShipMoves(s, p, from);
    if (!dests.length) continue;
    // Evaluate with the ship lifted so it does not count as its own connection.
    s.ships[from] = -1;
    for (const to of dests) {
      const sc = routeTargetScore(s, p, to, pers, 'ship');
      const gain = sc - here;
      if (!best || gain > best.gain) best = { from, to, gain };
    }
    s.ships[from] = p;
  }
  return best && best.gain > 2.2 ? { type: 'moveShip', from: best.from, to: best.to } : null;
}

// ───────────────────────── robber & pirate ─────────────────────────

export function chooseRobberHex(s: GameState, p: number, pers: Personality): number {
  const lead = leader(s);
  const g = graphOf(s);
  let best = -1, bestScore = -Infinity;
  for (const hi of legalRobberHexes(s)) {
    let sc = 0;
    if (s.hexes[hi].terrain === 'sea') {
      const victims = new Set<number>();
      for (const e of g.hexes[hi].edges) {
        const o = s.ships[e];
        if (o < 0) continue;
        if (o === p) sc -= 4;
        else { sc += (4 + 0.8 * victoryPoints(s, o, false)) * (o === lead.player ? 1.6 : 1); victims.add(o); }
      }
      for (const o of victims) if (totalRes(s.players[o].resources) > 0) sc += 3;
      // Freeing our own ships from the pirate is worth a lot.
      if (s.pirateHex >= 0) {
        const mine = g.hexes[s.pirateHex].edges.filter((e) => s.ships[e] === p).length;
        sc += 3.5 * mine;
      }
      if (!victims.size) sc -= 3;
    } else {
      const pip = pips(s.hexes[hi].number);
      for (const v of g.hexes[hi].vertices) {
        const b = s.buildings[v];
        if (!b) continue;
        const mult = b.city ? 2 : 1;
        if (b.player === p) sc -= pip * mult * 3;
        else {
          const vp = victoryPoints(s, b.player, false);
          sc += pip * mult * (1 + 0.3 * vp) * (b.player === lead.player ? 1.5 : 1);
          if (totalRes(s.players[b.player].resources) > 0) sc += 0.8;
        }
      }
      if (s.hexes[hi].terrain === 'desert') sc -= 1;
    }
    sc = jitter(sc, pers);
    if (sc > bestScore) { bestScore = sc; best = hi; }
  }
  return best;
}

function chooseVictim(s: GameState): number | null {
  if (!s.stealCandidates.length) return null;
  return [...s.stealCandidates].sort((a, b) =>
    victoryPoints(s, b, false) - victoryPoints(s, a, false) ||
    totalRes(s.players[b].resources) - totalRes(s.players[a].resources))[0];
}

// ───────────────────────── goals ─────────────────────────

export type GoalKind = 'city' | 'settlement' | 'road' | 'ship' | 'dev' | BK.KeepsGoalKind;
export interface Goal { kind: GoalKind; utility: number; target: number; cost: Partial<ResCounts>; action: Action }

function goals(s: GameState, p: number, pers: Personality): Goal[] {
  const have = s.players[p].resources;
  const out: Goal[] = [];
  const vp = victoryPoints(s, p);
  const late = vp >= s.vpTarget - 3 ? 1.2 : 1;
  const prod = production(s, p);
  const cities = legalCities(s, p);
  if (cities.length) {
    const v = cities.reduce((a, b) => (vertexPips(s, a) >= vertexPips(s, b) ? a : b));
    out.push({ kind: 'city', target: v, cost: COSTS.city, action: { type: 'buildCity', vertex: v },
      utility: (9 + 0.7 * vertexPips(s, v)) * pers.city * late * (s.keeps ? BK.cityUrgency(s, p) : 1) });
  }
  const spots = s.players[p].settlementsLeft > 0 ? legalSettlements(s, p) : [];
  if (spots.length) {
    const v = spots.reduce((a, b) => (vertexScore(s, a, p, pers, prod) >= vertexScore(s, b, p, pers, prod) ? a : b));
    out.push({ kind: 'settlement', target: v, cost: COSTS.settlement, action: { type: 'placeSettlement', vertex: v },
      utility: (9 + 0.6 * vertexScore(s, v, p, pers, prod)) * pers.settlement * late });
  }
  const needLand = spots.length === 0 && s.players[p].settlementsLeft > 0;
  const road = bestRoute(s, p, pers, ['road']);
  if (road && road.score > 0.5)
    out.push({ kind: 'road', target: road.edge, cost: COSTS.road, action: { type: 'placeRoad', edge: road.edge },
      utility: (needLand ? 7.5 : 2.5) * pers.road + 0.25 * road.score });
  if (s.config.tides) {
    const ship = bestRoute(s, p, pers, ['ship']);
    if (ship && ship.score > 0.5)
      out.push({ kind: 'ship', target: ship.edge, cost: COSTS.ship, action: { type: 'placeShip', edge: ship.edge },
        // While mist remains, charting it is a standing priority (new land + reveal rewards).
        utility: (needLand ? 7.5 : s.hexes.some((h) => h.hidden) ? 4.4 : 2.8) * pers.ship + 0.3 * ship.score });
  }
  if (s.devDeck.length && !s.keeps) out.push({ kind: 'dev', target: -1, cost: COSTS.dev, action: { type: 'buyDev' }, utility: 5.2 * pers.dev });
  if (s.keeps) out.push(...BK.keepsGoals(s, p, pers));
  for (const g of out) {
    const miss = totalRes(missing(have, g.cost));
    g.utility = jitter(g.utility - 1.6 * miss, pers);
  }
  return out.sort((a, b) => b.utility - a.utility);
}

/** How valuable a single card of `r` is to player p right now. */
export function cardValue(s: GameState, p: number, r: Card, pers: Personality, goal?: Goal): number {
  const have = s.players[p].resources;
  const prod = production(s, p);
  let v = 1 + 0.8 / (1 + prod[r] / 3);
  v *= pers.weights[r];
  if (goal) {
    const need = goal.cost[r] ?? 0;
    if (have[r] < need) v += 2;
    else if (have[r] >= need + 2) v -= 0.4;
  }
  return v;
}

function planBankTrade(s: GameState, p: number, goal: Goal): Action | null {
  const have = s.players[p].resources;
  const cost = goal.cost;
  const miss = missing(have, cost);
  const want = CARDS.find((r) => miss[r] > 0 && s.bank[r] > 0);
  if (!want) return null;
  const tradesNeeded = totalRes(miss);
  const surplus = emptyRes();
  for (const r of CARDS) surplus[r] = Math.max(0, have[r] - (cost[r] ?? 0));
  // Commodities are worth far more as city improvements than at 4:1.
  if (s.keeps) for (const r of COMMODITIES) if (tradeRatio(s, p, r) > 2) surplus[r] = 0;
  let capacity = 0;
  for (const r of CARDS) capacity += Math.floor(surplus[r] / tradeRatio(s, p, r));
  if (capacity < tradesNeeded) return null;
  const give = CARDS
    .filter((r) => surplus[r] >= tradeRatio(s, p, r))
    .sort((a, b) => surplus[b] / tradeRatio(s, p, b) - surplus[a] / tradeRatio(s, p, a))[0];
  return give ? { type: 'bankTrade', give, get: want } : null;
}

function planProposal(s: GameState, p: number, goal: Goal): BotDecision | null {
  if (!playerTradesOn(s)) return null;
  const have = s.players[p].resources;
  const cost = goal.cost;
  const miss = missing(have, cost);
  const missTotal = totalRes(miss);
  if (missTotal === 0 || missTotal > 2) return null;
  const want = CARDS.find((r) => miss[r] > 0)!;
  const offerable = CARDS.filter((r) => have[r] - (cost[r] ?? 0) >= 1 && r !== want)
    .sort((a, b) => (have[b] - (cost[b] ?? 0)) - (have[a] - (cost[a] ?? 0)));
  if (!offerable.length) return null;
  const lead = leader(s);
  const partners = s.players.map((_, i) => i)
    .filter((i) => i !== p && s.players[i].resources[want] > 0)
    .filter((i) => !(i === lead.player && lead.vp >= s.vpTarget - 2))
    .sort((a, b) => victoryPoints(s, a, false) - victoryPoints(s, b, false));
  if (!partners.length) return null;
  return { kind: 'propose', partner: partners[0], give: resOf({ [offerable[0]]: 1 }), get: resOf({ [want]: 1 }) };
}

// ───────────────────────── trade evaluation ─────────────────────────

export interface TradeVerdict { accept: boolean; reason: string }

/** Bot `bot` is offered `botGets` in exchange for `botGives` by player `from`. */
export function evaluateTrade(
  s: GameState, bot: number, pers: Personality, from: number, botGives: ResCounts, botGets: ResCounts,
): TradeVerdict {
  if (!hasRes(s.players[bot].resources, botGives)) return { accept: false, reason: "I don't have those cards." };
  const fromVp = victoryPoints(s, from, false);
  const lead = leader(s);
  if (fromVp >= s.vpTarget - 2) return { accept: false, reason: "You're too close to winning — no deals." };
  if (from === lead.player && fromVp - victoryPoints(s, bot, false) >= 3 && pers.difficulty !== 'Easy')
    return { accept: false, reason: 'I won\'t feed the leader.' };
  const goal = goals(s, bot, pers)[0];
  let gain = 0;
  for (const r of CARDS) {
    gain += (botGets[r] ?? 0) * cardValue(s, bot, r, pers, goal);
    gain -= (botGives[r] ?? 0) * cardValue(s, bot, r, pers, goal);
  }
  const ratio = totalRes(botGets) / Math.max(1, totalRes(botGives));
  if (ratio < 0.5) return { accept: false, reason: 'That is far too lopsided.' };
  if (gain > pers.tradeThreshold) return { accept: true, reason: gain > 2 ? 'Gladly — that is just what I need!' : 'Fair enough, deal.' };
  return { accept: false, reason: gain > -1 ? 'Not quite worth it to me.' : 'No — I need those myself.' };
}

// ───────────────────────── discard & gold ─────────────────────────

export function chooseDiscard(s: GameState, p: number, pers: Personality): ResCounts {
  const n = discardAmount(s, p);
  const hand = { ...s.players[p].resources };
  const out = emptyRes();
  const goal = goals(s, p, pers)[0];
  for (let i = 0; i < n; i++) {
    const r = CARDS.filter((x) => hand[x] > 0)
      .sort((a, b) => (cardValue(s, p, a, pers, goal) - hand[a] * 0.35) - (cardValue(s, p, b, pers, goal) - hand[b] * 0.35))[0];
    hand[r]--; out[r]++;
  }
  return out;
}

/** Pick gold resources by need: what the top goal is missing, otherwise the scarcest income. */
export function chooseGold(s: GameState, p: number, pers: Personality): ResCounts {
  const n = s.pendingGold[p];
  const out = emptyRes();
  const have = { ...s.players[p].resources };
  const goal = goals(s, p, pers).find((g) => g.kind !== 'dev') ?? goals(s, p, pers)[0];
  const prod = production(s, p);
  for (let i = 0; i < n; i++) {
    const avail = RESOURCES.filter((r) => s.bank[r] - out[r] > 0);
    if (!avail.length) break;
    const m = goal ? missing(have, goal.cost) : emptyRes();
    const r = avail.find((x) => m[x] > 0) ?? avail.sort((a, b) => prod[a] - prod[b] || cardValue(s, p, b, pers) - cardValue(s, p, a, pers))[0];
    out[r]++; have[r]++;
  }
  // The engine requires exactly n cards; if the bank ran dry, n was already reduced.
  return out;
}

// ───────────────────────── main entry ─────────────────────────

function knightWorthIt(s: GameState, p: number, pers: Personality): boolean {
  if (!playableDev(s, p, 'knight')) return false;
  const g = graphOf(s);
  const robbed = s.robberHex >= 0 && g.hexes[s.robberHex].vertices.some((v) => s.buildings[v]?.player === p) && pips(s.hexes[s.robberHex].number) >= 3;
  if (robbed) return true;
  const pirated = s.pirateHex >= 0 && g.hexes[s.pirateHex].edges.some((e) => s.ships[e] === p) && movableShips(s, p).length === 0;
  if (pirated) return true;
  const k = s.players[p].knightsPlayed + 1;
  const holder = s.largestArmyOwner;
  if (k >= 3 && holder !== p && (holder === null || k > s.players[holder].knightsPlayed)) return true;
  return pers.knightAggro >= 1 && noiseRand() < 0.7;
}

function chooseYearOfPlenty(s: GameState, p: number, goal: Goal | undefined): [Resource, Resource] {
  const have = { ...s.players[p].resources };
  const picks: Resource[] = [];
  for (let i = 0; i < 2; i++) {
    const cost = goal ? goal.cost : COSTS.city;
    const m = missing(have, cost);
    let r = RESOURCES.find((x) => m[x] > 0 && s.bank[x] > picks.filter((y) => y === x).length);
    if (!r) r = RESOURCES.filter((x) => s.bank[x] > picks.filter((y) => y === x).length).sort((a, b) => s.bank[b] - s.bank[a])[0];
    picks.push(r);
    have[r]++;
  }
  return [picks[0], picks[1]];
}

export function decide(s: GameState, p: number, pers: Personality, mem: BotMemory): BotDecision {
  if (mem.turn !== s.turn || mem.seat !== s.current) {
    mem.turn = s.turn; mem.seat = s.current; mem.proposals = 0; mem.bankTrades = 0; mem.actions = 0; mem.failed = 0; mem.shipPlanned = false;
  }
  mem.actions++;
  beginMemo(s, p);
  const act = (action: Action): BotDecision => ({ kind: 'action', action });
  if (s.keeps) { const k = BK.keepsPhaseDecision(s, p, pers); if (k) return act(k); }
  switch (s.phase) {
    case 'setupSettlement':
      return act({ type: 'placeSettlement', vertex: chooseSetupSettlement(s, p, pers) });
    case 'setupRoad': {
      const r = bestRoute(s, p, { ...pers, lookahead: 2 });
      if (r) return act(r.kind === 'ship' ? { type: 'placeShip', edge: r.edge } : { type: 'placeRoad', edge: r.edge });
      const any = legalRoads(s, p)[0];
      return act(any !== undefined ? { type: 'placeRoad', edge: any } : { type: 'placeShip', edge: legalShips(s, p)[0] });
    }
    case 'discard':
      return act({ type: 'discard', player: p, cards: chooseDiscard(s, p, pers) });
    case 'goldPick':
      return act({ type: 'goldPick', player: p, cards: chooseGold(s, p, pers) });
    case 'robber':
      return act({ type: 'moveRobber', hex: chooseRobberHex(s, p, pers) });
    case 'steal':
      return act({ type: 'steal', victim: chooseVictim(s) });
    case 'roadBuilding': {
      const r = bestRoute(s, p, pers);
      return act(r ? (r.kind === 'ship' ? { type: 'placeShip', edge: r.edge } : { type: 'placeRoad', edge: r.edge }) : { type: 'finishRoadBuilding' });
    }
    case 'preRoll':
      if (knightWorthIt(s, p, pers)) return act({ type: 'playKnight' });
      if (s.keeps) { const k = BK.preRollAction(s, p, pers); if (k) return act(k); }
      return act({ type: 'rollDice' });
    case 'main':
    case 'special':
      break;
    default:
      return act({ type: 'endTurn' });
  }
  if (mem.actions > 40) return act({ type: 'endTurn' }); // hard safety valve
  const full = isFullPhase(s);          // paired P2 / normal turn: trades, dev cards, ship moves
  const canPropose = s.phase === 'main';

  const gs = goals(s, p, pers);
  const top = gs[0];

  if (full && !s.playedDevThisTurn && !s.keeps) {
    if (knightWorthIt(s, p, pers) && pers.knightAggro >= 0.5) return act({ type: 'playKnight' });
    if (playableDev(s, p, 'roadBuilding') && (s.players[p].roadsLeft + s.players[p].shipsLeft) >= 2 && bestRoute(s, p, pers)) return act({ type: 'playRoadBuilding' });
    if (playableDev(s, p, 'monopoly')) {
      const totals = RESOURCES.map((r) => ({ r, n: s.players.reduce((a, pl, i) => a + (i === p ? 0 : pl.resources[r]), 0) }))
        .sort((a, b) => b.n - a.n);
      if (totals[0].n >= 4) return act({ type: 'playMonopoly', resource: totals[0].r });
    }
    if (playableDev(s, p, 'yearOfPlenty')) {
      const m = top ? totalRes(missing(s.players[p].resources, top.cost)) : 2;
      if (m >= 1 && m <= 2) return act({ type: 'playYearOfPlenty', resources: chooseYearOfPlenty(s, p, top) });
    }
  }
  if (s.keeps && full) { const k = BK.progressAction(s, p, pers); if (k) return act(k); }
  if (full && s.config.tides && !s.shipMovedThisTurn && !mem.shipPlanned) {
    mem.shipPlanned = true;
    const mv = planShipMove(s, p, pers);
    if (mv) return act(mv);
  }

  if (!top) return act({ type: 'endTurn' });
  const have = s.players[p].resources;
  if (hasRes(have, top.cost)) return act(top.action);

  if (full && mem.bankTrades < 4) {
    const t = planBankTrade(s, p, top);
    if (t) { mem.bankTrades++; return act(t); }
  }
  if (canPropose && mem.proposals < pers.proposals) {
    const prop = planProposal(s, p, top);
    if (prop) { mem.proposals++; return prop; }
  }
  // Secondary builds that don't eat into the top goal's missing resources.
  for (const g of gs.slice(1)) {
    if (!hasRes(have, g.cost)) continue;
    const conflicts = CARDS.some((r) => (g.cost[r] ?? 0) > 0 && have[r] - (g.cost[r] ?? 0) < (top.cost[r] ?? 0));
    if (!conflicts || g.utility > top.utility - 3 || totalRes(have) > 7) return act(g.action);
  }
  return act({ type: 'endTurn' });
}

export { stealCandidatesFor };
