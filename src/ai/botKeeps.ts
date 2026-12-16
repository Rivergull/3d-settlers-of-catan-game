// Keeps & Knights bot logic: defence against the barbarians, city improvements,
// walls, knight manoeuvres and progress-card play.
import {
  COSTS, RESOURCES, graphOf, isLandHex, legalRoads, legalShips, totalRes, validate, victoryPoints,
  type Action, type Card, type GameState, type ProgressParams, type ProgressType, type Resource, type Track,
} from '../engine';
import * as K from '../engine/keeps';
import { chooseRobberHex, production, type Goal, type Personality } from './bot';

export type KeepsGoalKind = 'knight' | 'activate' | 'promote' | 'wall' | 'improve';

const PIPS: Record<number, number> = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
const pip = (n: number | null | undefined) => (n ? PIPS[n] ?? 0 : 0);

/** 0 when the barbarians just left, 1 when they are about to land. */
function threat(s: GameState): number { return s.keeps!.barbarian / K.BARBARIAN_STEPS; }

/** Will the barbarians win if they landed now? */
function underDefended(s: GameState): boolean { return K.defenseStrength(s) < K.barbarianStrength(s); }

/** Cities are the engine of the expansion: commodities, improvements, metropolises. */
export function cityUrgency(s: GameState, p: number): number {
  return K.cityCount(s, p) < 2 ? 1.35 : 1.2;
}

function spotValue(s: GameState, p: number, v: number): number {
  const g = graphOf(s);
  let sc = g.vertices[v].hexes.reduce((a, h) => a + (isLandHex(s, h) ? pip(s.hexes[h].number) : 0), 0) * 0.2;
  if (s.robberHex >= 0 && g.vertices[v].hexes.includes(s.robberHex)) sc += 2;
  // Blocking a rival's road end is a bonus.
  if (g.vertices[v].edges.some((e) => s.roads[e] >= 0 && s.roads[e] !== p)) sc += 1.2;
  return sc;
}

/** How exposed p is to losing a city if the barbarians landed now (0..1). */
function lossRisk(s: GameState, p: number): number {
  const free = K.cityCount(s, p) - K.metropolisCount(s, p);
  if (free <= 0) return 0;
  if (!underDefended(s)) return 0.15;
  const cand = s.players.map((_, i) => i).filter((i) => K.cityCount(s, i) - K.metropolisCount(s, i) > 0);
  const min = Math.min(...cand.map((i) => K.activeStrength(s, i)));
  return K.activeStrength(s, p) <= min ? 1 : 0.3;
}

export function keepsGoals(s: GameState, p: number, pers: Personality): Goal[] {
  const k = s.keeps!;
  const out: Goal[] = [];
  const th = threat(s);
  const risk = lossRisk(s, p);
  const mine = K.knightsOf(s, p);
  const defNeed = th >= 0.45 && risk > 0;

  // Raise a knight.
  if (K.knightCount(s, p, 1) < K.KNIGHTS_PER_LEVEL) {
    const spots = K.legalKnightSpots(s, p);
    if (spots.length) {
      const v = spots.reduce((a, b) => (spotValue(s, p, a) >= spotValue(s, p, b) ? a : b));
      const idleAlready = mine.some((x) => !x.k.active);
      const u = (3 + (defNeed && !idleAlready ? 11 * th * risk : 2 * th) + (mine.length === 0 ? 1.5 : 0)) * pers.keepsMilitary;
      out.push({ kind: 'knight', target: v, cost: COSTS.knight, action: { type: 'hireKnight', vertex: v }, utility: u });
    }
  }
  // Activate the strongest idle knight.
  const idle = mine.filter((x) => !x.k.active).sort((a, b) => b.k.level - a.k.level)[0];
  if (idle) {
    const u = (th >= 0.4 ? 3 + 13 * th * Math.max(risk, 0.3) : 1.2) * pers.keepsMilitary;
    out.push({ kind: 'activate', target: idle.v, cost: COSTS.activate, action: { type: 'activateKnight', vertex: idle.v }, utility: u });
  }
  // Promote.
  const prom = mine.filter((x) => K.canPromote(s, p, x.v)).sort((a, b) => b.k.level - a.k.level)[0];
  if (prom) {
    const u = (2.5 + 3 * th * Math.max(risk, 0.35) + (prom.k.active ? 1 : 0)) * pers.keepsMilitary;
    out.push({ kind: 'promote', target: prom.v, cost: COSTS.promote, action: { type: 'promoteKnight', vertex: prom.v }, utility: u });
  }
  // City walls when the hand runs large.
  const walls = K.legalWalls(s, p);
  if (walls.length) {
    const cards = totalRes(s.players[p].resources);
    out.push({ kind: 'wall', target: walls[0], cost: COSTS.wall, action: { type: 'buildWall', vertex: walls[0] },
      utility: 2 + Math.max(0, cards - 5) * 0.7 });
  }
  // City improvements.
  if (K.cityCount(s, p) > 0) {
    for (const t of K.TRACKS) {
      const lvl = k.improvements[p][t];
      if (lvl >= 5) continue;
      const next = lvl + 1;
      const holder = K.metropolisOwner(s, t);
      const metro = next >= 4 && holder !== p && (holder < 0 || (next === 5 && k.improvements[holder][t] < 5));
      let u = 5.5 + 1.1 * lvl;
      if (next === 3) u += t === 1 ? 2 * pers.keepsMilitary : 2.5;
      if (metro) u += 9;
      // A rival racing for the same metropolis makes it more urgent.
      if (next >= 3 && s.players.some((_, o) => o !== p && k.improvements[o][t] >= lvl)) u += 1.5;
      out.push({ kind: 'improve', target: t, cost: { [K.TRACK_COMMODITY[t]]: next }, action: { type: 'improve', track: t },
        utility: u * pers.keepsProgress });
    }
  }
  return out;
}

export function keepsPhaseDecision(s: GameState, p: number, _pers: Personality): Action | null {
  const k = s.keeps!;
  if (s.phase === 'knightDisplaced' && k.displaced?.player === p) {
    const spots = K.relocationSpots(s);
    if (!spots.length) return { type: 'relocateKnight', vertex: null };
    const v = spots.reduce((a, b) => (spotValue(s, p, a) >= spotValue(s, p, b) ? a : b));
    return { type: 'relocateKnight', vertex: v };
  }
  return null;
}

/** Expected cards p gets from a given dice total. */
function yieldFor(s: GameState, p: number, total: number): number {
  const g = graphOf(s);
  let n = 0;
  s.buildings.forEach((b, v) => {
    if (!b || b.player !== p) return;
    for (const h of g.vertices[v].hexes) {
      const hex = s.hexes[h];
      if (hex.number !== total || h === s.robberHex || !isLandHex(s, h) || hex.terrain === 'desert') continue;
      n += b.city ? 2 : 1;
    }
  });
  return n;
}

export function preRollAction(s: GameState, p: number, _pers: Personality): Action | null {
  const k = s.keeps!;
  if (k.progress[p].includes('alchemist') && !k.alchemy) {
    let best = 0, total = 0;
    for (let t = 2; t <= 12; t++) {
      if (t === 7) continue;
      const y = yieldFor(s, p, t);
      if (y > best) { best = y; total = t; }
    }
    if (best >= 2) {
      const red = Math.max(1, total - 6);
      const a: Action = { type: 'playProgress', card: 'alchemist', params: { dice: [total - red, red] } };
      if (!validate(s, a)) return a;
    }
  }
  return null;
}

function rivals(s: GameState, p: number): number[] { return s.players.map((_, i) => i).filter((i) => i !== p); }

function paramsFor(s: GameState, p: number, card: ProgressType, pers: Personality): ProgressParams | null {
  const k = s.keeps!;
  const g = graphOf(s);
  const prod = production(s, p);
  const myVP = victoryPoints(s, p, false);
  const touchCount = (terrain: Resource) => {
    const hs = new Set<number>();
    s.buildings.forEach((b, v) => { if (b?.player === p) for (const h of g.vertices[v].hexes) if (s.hexes[h].terrain === terrain && isLandHex(s, h)) hs.add(h); });
    return hs.size;
  };
  switch (card) {
    case 'irrigation': return touchCount('wheat') >= 1 ? {} : null;
    case 'mining': return touchCount('ore') >= 1 ? {} : null;
    case 'roadBuilding':
      return (legalRoads(s, p).length || legalShips(s, p).length) && s.players[p].roadsLeft + s.players[p].shipsLeft >= 2 ? {} : null;
    case 'smith': return K.knightsOf(s, p).some((x) => K.canPromote(s, p, x.v)) ? {} : null;
    case 'warlord': {
      const idle = K.knightsOf(s, p).filter((x) => !x.k.active).length;
      return idle >= 2 || (idle >= 1 && threat(s) >= 0.6) ? {} : null;
    }
    case 'bishop': {
      if (k.attacks === 0 || s.robberHex < 0) return null;
      const h = chooseRobberHex(s, p, pers);
      return h >= 0 && s.hexes[h].terrain !== 'sea' ? { hex: h } : null;
    }
    case 'deserter': {
      const t = rivals(s, p).filter((o) => K.knightCount(s, o) > 0).sort((a, b) => K.activeStrength(s, b) - K.activeStrength(s, a))[0];
      return t === undefined ? null : { target: t, vertex: K.legalKnightSpots(s, p)[0] };
    }
    case 'diplomat': {
      const roads = K.openRoads(s, p);
      if (!roads.length) return null;
      const lr = s.longestRoadOwner;
      const e = roads.find((x) => s.roads[x] === lr) ?? roads[0];
      return { edge: e };
    }
    case 'intrigue': {
      const t = K.intrigueTargets(s, p);
      return t.length ? { vertex: t[0] } : null;
    }
    case 'saboteur': {
      const hurt = rivals(s, p).filter((o) => victoryPoints(s, o, false) >= myVP)
        .reduce((a, o) => a + Math.floor(totalRes(s.players[o].resources) / 2), 0);
      return hurt >= 3 ? {} : null;
    }
    case 'spy': {
      const t = rivals(s, p).filter((o) => k.progress[o].length > 0).sort((a, b) => k.progress[b].length - k.progress[a].length)[0];
      return t === undefined || k.progress[p].length >= K.MAX_PROGRESS_HAND ? null : { target: t };
    }
    case 'merchant': {
      if (k.merchant?.player === p) return null;
      const hs = K.merchantHexes(s, p);
      if (!hs.length) return null;
      const h = hs.reduce((a, b) => (prod[s.hexes[a].terrain as Resource] >= prod[s.hexes[b].terrain as Resource] ? a : b));
      return { hex: h };
    }
    case 'commercialHarbor': {
      const coms = rivals(s, p).filter((o) => s.players[o].resources.paper + s.players[o].resources.cloth + s.players[o].resources.coin > 0).length;
      const res = RESOURCES.reduce((a, r) => a + s.players[p].resources[r], 0);
      return coms >= 2 && res >= coms ? {} : null;
    }
    case 'masterMerchant': {
      const t = rivals(s, p).filter((o) => victoryPoints(s, o, false) > myVP && totalRes(s.players[o].resources) > 0)
        .sort((a, b) => totalRes(s.players[b].resources) - totalRes(s.players[a].resources))[0];
      return t === undefined ? null : { target: t };
    }
    case 'merchantFleet': {
      const have = s.players[p].resources;
      const c = (Object.keys(have) as Card[]).reduce((a, b) => (have[b] > have[a] ? b : a));
      return have[c] >= 4 ? { resource: c } : null;
    }
    case 'resourceMonopoly': {
      const r = RESOURCES.map((x) => ({ x, n: rivals(s, p).reduce((a, o) => a + Math.min(2, s.players[o].resources[x]), 0) }))
        .sort((a, b) => b.n - a.n)[0];
      return r.n >= 3 ? { resource: r.x } : null;
    }
    case 'tradeMonopoly': {
      const r = (['paper', 'cloth', 'coin'] as const).map((x) => ({ x, n: rivals(s, p).filter((o) => s.players[o].resources[x] > 0).length }))
        .sort((a, b) => b.n - a.n)[0];
      return r.n >= 2 ? { resource: r.x } : null;
    }
    case 'inventor': {
      const ok = K.inventorHexes(s);
      const touches = (h: number) => g.hexes[h].vertices.some((v) => s.buildings[v]?.player === p);
      let best: [number, number] | null = null, gain = 1.5;
      for (const a of ok) if (touches(a)) for (const b of ok) {
        if (touches(b)) continue;
        const d = pip(s.hexes[b].number) - pip(s.hexes[a].number);
        if (d > gain) { gain = d; best = [a, b]; }
      }
      return best ? { hexes: best } : null;
    }
    default:
      return null;
  }
}

/** Progress cards and knight manoeuvres during the main phase. */
export function progressAction(s: GameState, p: number, pers: Personality): Action | null {
  const k = s.keeps!;
  // Chase the robber off our own land.
  if (s.robberHex >= 0 && graphOf(s).hexes[s.robberHex].vertices.some((v) => s.buildings[v]?.player === p)) {
    const chase = K.robberChaseSpots(s, p)[0];
    if (chase !== undefined) {
      const a: Action = { type: 'chaseRobber', vertex: chase };
      if (!validate(s, a)) return a;
    }
  }
  for (const card of [...new Set(k.progress[p])]) {
    if (K.PROGRESS[card].preRoll) continue;
    const params = paramsFor(s, p, card, pers);
    if (!params) continue;
    const a: Action = { type: 'playProgress', card, params };
    if (!validate(s, a)) return a;
  }
  return null;
}

export type { Track };
