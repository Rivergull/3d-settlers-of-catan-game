// Keeps & Knights expansion: commodities, the barbarian fleet, city improvements,
// metropolises, knights, city walls and progress cards.
//
// game.ts calls into this module through a small set of hooks; every rule that is
// specific to the expansion lives here.
import { graphOf } from './graph';
import {
  advanceAfterRoadBuilding, grant, isBuildPhase, isFullPhase, isLandHex, isLandVertex, legalRoads, legalShips,
  legalRobberHexes, startRobber, updateLongestRoad, victoryPoints,
} from './game';
import { nextRandom, randInt, shuffle } from './rng';
import {
  CARDS, COMMODITIES, RESOURCES, hasRes, isResource, playerTradesOn, totalRes,
  type Action, type Card, type Commodity, type GameEvent, type GameState, type KeepsState, type Knight,
  type Phase, type ProgressParams, type ProgressType, type Resource, type Track,
} from './types';

// ───────────────────────────── constants ─────────────────────────────

export const BARBARIAN_STEPS = 7;
export const MAX_PROGRESS_HAND = 4;
export const MAX_WALLS = 3;
/** Knights of each level a player may own. */
export const KNIGHTS_PER_LEVEL = 2;
export const TRACK_COMMODITY: Record<Track, Commodity> = { 0: 'cloth', 1: 'coin', 2: 'paper' };
export const TRACK_NAME: Record<Track, string> = { 0: 'Trade', 1: 'Politics', 2: 'Science' };
export const TRACKS: readonly Track[] = [0, 1, 2];
/** Level names per track, index 1..5. */
export const IMPROVEMENT_NAMES: Record<Track, string[]> = {
  0: ['', 'Market', 'Guild Hall', 'Trading House', 'Bank', 'Great Exchange'],
  1: ['', 'Town Hall', 'Chapter House', 'Fortress', 'Cathedral', 'High Assembly'],
  2: ['', 'Library', 'Workshop', 'Aqueduct', 'Theatre', 'University'],
};
export const LEVEL3_ABILITY: Record<Track, string> = {
  0: 'Trade commodities with the bank at 2:1',
  1: 'Promote knights to Mighty (level 3)',
  2: 'Aqueduct: take a resource of your choice when a roll gives you nothing',
};
export const KNIGHT_NAMES = ['', 'Basic', 'Strong', 'Mighty'];

export interface ProgressInfo { name: string; track: Track; vp?: boolean; preRoll?: boolean; text: string; count: number }
export const PROGRESS: Record<ProgressType, ProgressInfo> = {
  alchemist:        { track: 2, count: 2, preRoll: true, name: 'Alchemist', text: 'Before rolling, choose the results of both production dice.' },
  inventor:         { track: 2, count: 2, name: 'Inventor', text: 'Swap two number tokens (not 2, 12, 6 or 8).' },
  irrigation:       { track: 2, count: 2, name: 'Irrigation', text: 'Take 2 grain for every field next to your buildings.' },
  mining:           { track: 2, count: 2, name: 'Mining', text: 'Take 2 ore for every mountain next to your buildings.' },
  roadBuilding:     { track: 2, count: 2, name: 'Road Building', text: 'Build 2 roads (or ships) for free.' },
  smith:            { track: 2, count: 2, name: 'Smith', text: 'Promote up to 2 of your knights for free.' },
  printer:          { track: 2, count: 1, vp: true, name: 'Printer', text: '1 victory point, revealed at once.' },
  bishop:           { track: 1, count: 2, name: 'Bishop', text: 'Move the robber and take a card from every player beside it.' },
  deserter:         { track: 1, count: 2, name: 'Deserter', text: 'A rival removes a knight; you raise one of equal rank.' },
  diplomat:         { track: 1, count: 2, name: 'Diplomat', text: 'Remove a rival’s open road.' },
  intrigue:         { track: 1, count: 2, name: 'Intrigue', text: 'Displace a rival knight on your road network.' },
  saboteur:         { track: 1, count: 2, name: 'Saboteur', text: 'Rivals with at least your VP discard half their hand.' },
  spy:              { track: 1, count: 3, name: 'Spy', text: 'Steal a progress card from a rival.' },
  warlord:          { track: 1, count: 2, name: 'Warlord', text: 'Activate all of your knights for free.' },
  constitution:     { track: 1, count: 1, vp: true, name: 'Constitution', text: '1 victory point, revealed at once.' },
  merchant:         { track: 0, count: 6, name: 'Merchant', text: 'Place the merchant by your town: 2:1 for that resource and 1 VP while you hold it.' },
  commercialHarbor: { track: 0, count: 2, name: 'Commercial Harbour', text: 'Each rival swaps a commodity for one of your resources (with the supply instead, if player trading is disabled).' },
  masterMerchant:   { track: 0, count: 2, name: 'Master Merchant', text: 'Take 2 cards from a rival with more VP.' },
  merchantFleet:    { track: 0, count: 2, name: 'Merchant Fleet', text: 'Trade one card type 2:1 with the bank this turn.' },
  resourceMonopoly: { track: 0, count: 4, name: 'Resource Monopoly', text: 'Each rival gives you up to 2 of a named resource.' },
  tradeMonopoly:    { track: 0, count: 2, name: 'Trade Monopoly', text: 'Each rival gives you 1 of a named commodity.' },
};

// ───────────────────────────── setup ─────────────────────────────

export function initKeeps(s: GameState): KeepsState {
  const n = s.players.length;
  const nv = graphOf(s).vertices.length;
  const decks: ProgressType[][] = [[], [], []];
  for (const [card, info] of Object.entries(PROGRESS) as [ProgressType, ProgressInfo][]) {
    for (let i = 0; i < info.count; i++) decks[info.track].push(card);
  }
  decks.forEach((d) => shuffle(s, d));
  return {
    barbarian: 0,
    attacks: 0,
    event: null,
    red: 0,
    improvements: Array.from({ length: n }, () => [0, 0, 0]),
    metropolis: [-1, -1, -1],
    walls: new Array(nv).fill(false),
    knights: new Array(nv).fill(null),
    defender: new Array(n).fill(0),
    progress: Array.from({ length: n }, () => []),
    progressVP: new Array(n).fill(0),
    decks,
    merchant: null,
    fleet: null,
    alchemy: null,
    displaced: null,
  };
}

// ───────────────────────────── queries ─────────────────────────────

const K = (s: GameState) => s.keeps!;

export function metropolisCount(s: GameState, p: number): number {
  return K(s).metropolis.filter((v) => v >= 0 && s.buildings[v]?.player === p).length;
}
export function isMetropolis(s: GameState, v: number): boolean { return K(s).metropolis.includes(v); }
export function metropolisOwner(s: GameState, t: Track): number {
  const v = K(s).metropolis[t];
  return v >= 0 ? s.buildings[v]?.player ?? -1 : -1;
}

export function keepsVP(s: GameState, p: number): number {
  const k = K(s);
  return k.defender[p] + k.progressVP[p] + 2 * metropolisCount(s, p) + (k.merchant?.player === p ? 1 : 0);
}

export function wallCount(s: GameState, p: number): number {
  const k = K(s);
  let n = 0;
  k.walls.forEach((w, v) => { if (w && s.buildings[v]?.player === p) n++; });
  return n;
}
export function handLimitBonus(s: GameState, p: number): number { return 2 * wallCount(s, p); }

export function knightsOf(s: GameState, p: number): { v: number; k: Knight }[] {
  const out: { v: number; k: Knight }[] = [];
  K(s).knights.forEach((k, v) => { if (k && k.player === p) out.push({ v, k }); });
  return out;
}
export function knightCount(s: GameState, p: number, level?: number): number {
  return knightsOf(s, p).filter((x) => level === undefined || x.k.level === level).length;
}
/** Sum of active knight levels: what a player contributes against the barbarians. */
export function activeStrength(s: GameState, p: number): number {
  return knightsOf(s, p).reduce((a, x) => a + (x.k.active ? x.k.level : 0), 0);
}
export function barbarianStrength(s: GameState): number {
  return s.buildings.reduce((a, b) => a + (b?.city ? 1 : 0), 0);
}
export function defenseStrength(s: GameState): number {
  return s.players.reduce((a, _, p) => a + activeStrength(s, p), 0);
}
export function cityCount(s: GameState, p: number): number {
  return s.buildings.reduce((a, b) => a + (b?.city && b.player === p ? 1 : 0), 0);
}
export function progressHand(s: GameState, p: number): ProgressType[] { return K(s).progress[p]; }

export function vertexOccupiedByKnight(s: GameState, v: number): boolean { return !!s.keeps?.knights[v]; }
export function blocksRoute(s: GameState, v: number, p: number): boolean {
  const k = s.keeps?.knights[v];
  return !!k && k.player !== p;
}

export function cityBonusCommodity(_s: GameState, terrain: string): string | null {
  return terrain === 'wood' ? 'paper' : terrain === 'sheep' ? 'cloth' : terrain === 'ore' ? 'coin' : null;
}

export function tradeRatioKeeps(s: GameState, p: number, c: Card): number {
  const k = K(s);
  let r = 4;
  if (k.merchant && k.merchant.player === p && s.hexes[k.merchant.hex].terrain === c) r = 2;
  if (k.fleet && k.fleet.player === p && k.fleet.card === c) r = 2;
  if (!isResource(c) && k.improvements[p][0] >= 3) r = 2;
  return r;
}

const touchesOwnRoad = (s: GameState, p: number, v: number) =>
  graphOf(s).vertices[v].edges.some((e) => s.roads[e] === p || s.ships[e] === p);

/** Empty intersections where p may hire a new knight. */
export function legalKnightSpots(s: GameState, p: number): number[] {
  const out: number[] = [];
  const n = graphOf(s).vertices.length;
  for (let v = 0; v < n; v++) {
    if (s.buildings[v] || K(s).knights[v] || !isLandVertex(s, v)) continue;
    if (touchesOwnRoad(s, p, v)) out.push(v);
  }
  return out;
}

/** Vertices reachable from `from` along p's roads (through empty or own-building vertices). */
function reachable(s: GameState, p: number, from: number): number[] {
  const g = graphOf(s);
  const k = K(s);
  const seen = new Set<number>([from]);
  const out: number[] = [];
  const stack = [from];
  while (stack.length) {
    const v = stack.pop()!;
    for (const e of g.vertices[v].edges) {
      if (s.roads[e] !== p && s.ships[e] !== p) continue;
      const w = g.edges[e].v[0] === v ? g.edges[e].v[1] : g.edges[e].v[0];
      if (seen.has(w)) continue;
      seen.add(w);
      out.push(w);
      const b = s.buildings[w];
      // Travel stops at rival buildings and at any knight.
      if ((b && b.player !== p) || k.knights[w]) continue;
      stack.push(w);
    }
  }
  return out;
}

/** Where an active knight at `from` may move (empty spots, or onto a weaker rival knight). */
export function knightMoves(s: GameState, p: number, from: number): number[] {
  const k = K(s);
  const me = k.knights[from];
  if (!me || me.player !== p) return [];
  return reachable(s, p, from).filter((w) => {
    if (s.buildings[w] || !isLandVertex(s, w)) return false;
    const o = k.knights[w];
    return !o || (o.player !== p && o.level < me.level);
  });
}

export function knightCanAct(s: GameState, p: number, v: number): boolean {
  const kn = K(s).knights[v];
  return !!kn && kn.player === p && kn.active && kn.activatedTurn < s.turn;
}

export function canPromote(s: GameState, p: number, v: number): boolean {
  const kn = K(s).knights[v];
  if (!kn || kn.player !== p || kn.level >= 3 || kn.promotedTurn >= s.turn) return false;
  const next = kn.level + 1;
  if (next === 3 && K(s).improvements[p][1] < 3) return false;
  return knightCount(s, p, next) < KNIGHTS_PER_LEVEL;
}

export function robberChaseSpots(s: GameState, p: number): number[] {
  if (s.robberHex < 0 || K(s).attacks === 0) return [];
  return graphOf(s).hexes[s.robberHex].vertices.filter((v) => knightCanAct(s, p, v));
}

export function relocationSpots(s: GameState): number[] {
  const d = K(s).displaced;
  if (!d) return [];
  return reachable(s, d.player, d.from).filter((w) => !s.buildings[w] && !K(s).knights[w] && isLandVertex(s, w));
}

export function improveCost(s: GameState, p: number, t: Track): number {
  return K(s).improvements[p][t] + 1;
}
export function canImprove(s: GameState, p: number, t: Track): boolean {
  const lvl = K(s).improvements[p][t];
  if (lvl >= 5 || cityCount(s, p) === 0) return false;
  return s.players[p].resources[TRACK_COMMODITY[t]] >= lvl + 1;
}

export function legalWalls(s: GameState, p: number): number[] {
  if (wallCount(s, p) >= MAX_WALLS) return [];
  const out: number[] = [];
  s.buildings.forEach((b, v) => { if (b?.city && b.player === p && !K(s).walls[v]) out.push(v); });
  return out;
}

/** Vertices of p's cities that could host a metropolis. */
function freeCities(s: GameState, p: number): number[] {
  const out: number[] = [];
  s.buildings.forEach((b, v) => { if (b?.city && b.player === p && !isMetropolis(s, v)) out.push(v); });
  return out;
}

function vertexPipSum(s: GameState, v: number): number {
  const PIPS: Record<number, number> = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
  return graphOf(s).vertices[v].hexes.reduce((a, h) => a + (isLandHex(s, h) ? PIPS[s.hexes[h].number ?? 0] ?? 0 : 0), 0);
}

/** Open roads: a road end touching nothing of its owner's (no building, no other road). */
export function openRoads(s: GameState, exclude: number): number[] {
  const g = graphOf(s);
  const out: number[] = [];
  s.roads.forEach((o, e) => {
    if (o < 0 || o === exclude) return;
    const open = g.edges[e].v.some((v) => {
      if (s.buildings[v]?.player === o) return false;
      return !g.vertices[v].edges.some((e2) => e2 !== e && (s.roads[e2] === o || s.ships[e2] === o));
    });
    if (open) out.push(e);
  });
  return out;
}

export function merchantHexes(s: GameState, p: number): number[] {
  const g = graphOf(s);
  const out: number[] = [];
  s.hexes.forEach((h, i) => {
    if (!isLandHex(s, i) || !isResource(h.terrain as Card)) return;
    if (g.hexes[i].vertices.some((v) => s.buildings[v]?.player === p)) out.push(i);
  });
  return out;
}

export function inventorHexes(s: GameState): number[] {
  const out: number[] = [];
  s.hexes.forEach((h, i) => {
    if (!isLandHex(s, i) || h.number === null || h.number === undefined) return;
    if ([2, 12, 6, 8].includes(h.number)) return;
    out.push(i);
  });
  return out;
}

export function intrigueTargets(s: GameState, p: number): number[] {
  const out: number[] = [];
  K(s).knights.forEach((k, v) => { if (k && k.player !== p && touchesOwnRoad(s, p, v)) out.push(v); });
  return out;
}

// ───────────────────────────── validation ─────────────────────────────

const PRE_ROLL_OK = (s: GameState) => s.phase === 'preRoll';

function validateProgress(s: GameState, p: number, card: ProgressType, x: ProgressParams = {}): string | null {
  const k = K(s);
  const info = PROGRESS[card];
  if (!info) return 'Unknown card';
  if (!k.progress[p].includes(card)) return 'You do not hold that card';
  if (info.preRoll) { if (!PRE_ROLL_OK(s)) return 'Play before rolling'; }
  else if (!isFullPhase(s)) return 'Not now';
  const others = s.players.map((_, i) => i).filter((i) => i !== p);
  switch (card) {
    case 'alchemist': {
      const d = x.dice;
      if (!d || d.some((n) => !Number.isInteger(n) || n < 1 || n > 6)) return 'Choose two dice';
      return null;
    }
    case 'inventor': {
      const h = x.hexes;
      const ok = inventorHexes(s);
      if (!h || h[0] === h[1] || !ok.includes(h[0]) || !ok.includes(h[1])) return 'Pick two swappable numbers';
      return null;
    }
    case 'irrigation': case 'mining': return null;
    case 'roadBuilding':
      return legalRoads(s, p).length || legalShips(s, p).length ? null : 'Nowhere to build';
    case 'smith':
      return knightsOf(s, p).some((n) => canPromote(s, p, n.v)) ? null : 'No knight can be promoted';
    case 'bishop':
      if (k.attacks === 0 || s.robberHex < 0) return 'The robber is not yet ashore';
      if (x.hex === undefined || s.hexes[x.hex]?.terrain === 'sea' || !legalRobberHexes(s).includes(x.hex)) return 'Pick a land hex';
      return null;
    case 'deserter':
      if (x.target === undefined || x.target === p || !s.players[x.target]) return 'Pick a rival';
      return knightCount(s, x.target) > 0 ? null : 'That rival has no knights';
    case 'diplomat':
      return x.edge !== undefined && openRoads(s, p).includes(x.edge) ? null : 'Pick a rival’s open road';
    case 'intrigue':
      return x.vertex !== undefined && intrigueTargets(s, p).includes(x.vertex) ? null : 'Pick a rival knight on your roads';
    case 'saboteur': return null;
    case 'spy':
      if (x.target === undefined || x.target === p || !s.players[x.target]) return 'Pick a rival';
      return k.progress[x.target].length > 0 ? null : 'That rival holds no progress cards';
    case 'warlord':
      return knightsOf(s, p).some((n) => !n.k.active) ? null : 'All knights already active';
    case 'merchant':
      return x.hex !== undefined && merchantHexes(s, p).includes(x.hex) ? null : 'Pick a resource hex beside your town';
    case 'commercialHarbor': return null;
    case 'masterMerchant':
      if (x.target === undefined || x.target === p || !s.players[x.target]) return 'Pick a rival';
      if (victoryPoints(s, x.target, false) <= victoryPoints(s, p, false)) return 'Target must have more VP';
      return totalRes(s.players[x.target].resources) > 0 ? null : 'That rival has no cards';
    case 'merchantFleet':
      return x.resource && CARDS.includes(x.resource) ? null : 'Pick a card type';
    case 'resourceMonopoly':
      return x.resource && isResource(x.resource) ? null : 'Pick a resource';
    case 'tradeMonopoly':
      return x.resource && (COMMODITIES as readonly string[]).includes(x.resource) ? null : 'Pick a commodity';
    default:
      void others;
      return 'Cannot play that card';
  }
}

export function validateKeeps(s: GameState, a: Action): string | null | undefined {
  const k = K(s);
  const p = s.current;
  const pl = s.players[p];
  switch (a.type) {
    case 'hireKnight':
      if (!isBuildPhase(s)) return 'Not now';
      if (!hasRes(pl.resources, { sheep: 1, ore: 1 })) return 'Need wool + ore';
      if (knightCount(s, p, 1) >= KNIGHTS_PER_LEVEL) return 'No basic knights left';
      return legalKnightSpots(s, p).includes(a.vertex) ? null : 'Knights stand on your roads';
    case 'activateKnight': {
      if (!isBuildPhase(s)) return 'Not now';
      const kn = k.knights[a.vertex];
      if (!kn || kn.player !== p || kn.active) return 'Pick an inactive knight of yours';
      return pl.resources.wheat >= 1 ? null : 'Need grain';
    }
    case 'promoteKnight':
      if (!isBuildPhase(s)) return 'Not now';
      if (!hasRes(pl.resources, { sheep: 1, ore: 1 })) return 'Need wool + ore';
      if (!canPromote(s, p, a.vertex)) {
        const kn = k.knights[a.vertex];
        if (kn && kn.level === 2 && k.improvements[p][1] < 3) return 'Mighty knights need Politics 3';
        return 'That knight cannot be promoted';
      }
      return null;
    case 'moveKnight':
      if (!isFullPhase(s)) return 'Not now';
      if (!knightCanAct(s, p, a.from)) return 'That knight cannot act yet';
      return knightMoves(s, p, a.from).includes(a.to) ? null : 'Knights move along your roads';
    case 'chaseRobber':
      if (!isFullPhase(s)) return 'Not now';
      return robberChaseSpots(s, p).includes(a.vertex) ? null : 'Needs an active knight beside the robber';
    case 'relocateKnight': {
      if (s.phase !== 'knightDisplaced' || !k.displaced) return 'Not now';
      const spots = relocationSpots(s);
      if (a.vertex === null) return spots.length === 0 ? null : 'Pick a spot for your knight';
      return spots.includes(a.vertex) ? null : 'Pick a spot along your roads';
    }
    case 'buildWall':
      if (!isBuildPhase(s)) return 'Not now';
      if (pl.resources.brick < 2) return 'Need 2 brick';
      return legalWalls(s, p).includes(a.vertex) ? null : 'Walls go under your cities (max 3)';
    case 'improve':
      if (!isBuildPhase(s)) return 'Not now';
      if (!TRACKS.includes(a.track)) return 'Bad track';
      if (cityCount(s, p) === 0) return 'Improvements need a city';
      if (k.improvements[p][a.track] >= 5) return 'Fully improved';
      return canImprove(s, p, a.track) ? null : `Need ${improveCost(s, p, a.track)} ${TRACK_COMMODITY[a.track]}`;
    case 'playProgress':
      return validateProgress(s, p, a.card, a.params);
    default:
      return undefined;
  }
}

// ───────────────────────────── mutation ─────────────────────────────

function payCards(s: GameState, p: number, cost: Partial<Record<Card, number>>) {
  for (const c of CARDS) {
    const n = cost[c] ?? 0;
    if (!n) continue;
    s.players[p].resources[c] -= n;
    s.bank[c] += n;
  }
}

function moveCard(s: GameState, from: number, to: number, c: Card, n = 1): number {
  const amt = Math.min(n, s.players[from].resources[c]);
  s.players[from].resources[c] -= amt;
  s.players[to].resources[c] += amt;
  return amt;
}

function randomCard(s: GameState, p: number, filter?: (c: Card) => boolean): Card | null {
  const pool: Card[] = [];
  for (const c of CARDS) {
    if (filter && !filter(c)) continue;
    for (let i = 0; i < s.players[p].resources[c]; i++) pool.push(c);
  }
  return pool.length ? pool[Math.floor(nextRandom(s) * pool.length)] : null;
}

function drawProgress(s: GameState, p: number, t: Track, ev: GameEvent[]): boolean {
  const k = K(s);
  const deck = k.decks[t];
  if (!deck.length) return false;
  if (k.progress[p].length >= MAX_PROGRESS_HAND) {
    s.log.push(`${s.players[p].name}'s progress hand is full.`);
    return false;
  }
  const card = deck.pop()!;
  ev.push({ type: 'progressDrawn', player: p, track: t });
  if (PROGRESS[card].vp) {
    k.progressVP[p]++;
    ev.push({ type: 'progressPlayed', player: p, card });
    s.log.push(`${s.players[p].name} reveals ${PROGRESS[card].name}: +1 VP!`);
  } else {
    k.progress[p].push(card);
    s.log.push(`${s.players[p].name} draws a ${TRACK_NAME[t]} progress card.`);
  }
  return true;
}

/** Remove one city (the weakest, never a metropolis) from p after a lost attack. */
function pillage(s: GameState, p: number): number {
  const cities = freeCities(s, p);
  if (!cities.length) return -1;
  const v = cities.reduce((a, b) => (vertexPipSum(s, a) <= vertexPipSum(s, b) ? a : b));
  const pl = s.players[p];
  K(s).walls[v] = false;
  pl.citiesLeft++;
  if (pl.settlementsLeft > 0) {
    s.buildings[v] = { player: p, city: false };
    pl.settlementsLeft--;
  } else s.buildings[v] = null;
  return v;
}

function barbarianAttack(s: GameState, ev: GameEvent[]) {
  const k = K(s);
  const strength = barbarianStrength(s);
  const def = s.players.map((_, p) => activeStrength(s, p));
  const defense = def.reduce((a, b) => a + b, 0);
  const repelled = defense >= strength;
  let players: number[] = [];
  s.log.push(`The barbarians land! Strength ${strength} vs. defense ${defense}.`);
  if (repelled) {
    const max = Math.max(...def);
    if (max > 0) {
      players = def.map((d, i) => (d === max ? i : -1)).filter((i) => i >= 0);
      if (players.length === 1) {
        k.defender[players[0]]++;
        s.log.push(`${s.players[players[0]].name} is named Defender of the Isle (+1 VP).`);
      } else {
        for (const q of players) {
          const best = TRACKS.reduce((a, b) => (k.improvements[q][b] > k.improvements[q][a] ? b : a), (randInt(s, 3)) as Track);
          drawProgress(s, q, best, ev);
        }
        s.log.push('The defenders share the glory: each draws a progress card.');
      }
    } else s.log.push('The isle stands — there was nothing to plunder.');
  } else {
    const cand = s.players.map((_, i) => i).filter((i) => freeCities(s, i).length > 0);
    if (cand.length) {
      const min = Math.min(...cand.map((i) => def[i]));
      players = cand.filter((i) => def[i] === min);
      for (const q of players) {
        const v = pillage(s, q);
        if (v >= 0) s.log.push(`${s.players[q].name}'s city is sacked!`);
      }
    }
  }
  ev.push({ type: 'attack', strength, cities: repelled ? 0 : players.length, repelled, players });
  // All knights return home exhausted.
  for (const kn of k.knights) if (kn) kn.active = false;
  k.barbarian = 0;
  k.attacks++;
  if (k.attacks === 1 && s.robberHex < 0) {
    const desert = s.hexes.findIndex((h, i) => h.terrain === 'desert' && isLandHex(s, i));
    const land = desert >= 0 ? desert : s.hexes.findIndex((_, i) => isLandHex(s, i));
    if (land >= 0) {
      s.robberHex = land;
      ev.push({ type: 'robber', from: -1, to: land });
      s.log.push('The robber comes ashore in the barbarians’ wake.');
    }
  }
  ev.push({ type: 'barbarian', position: 0 });
  updateLongestRoad(s, ev);
}

export function onRollEvent(s: GameState, ev: GameEvent[]) {
  const k = K(s);
  if (k.event === 'ship') {
    k.barbarian++;
    ev.push({ type: 'barbarian', position: k.barbarian });
    s.log.push(`The barbarian fleet sails closer (${k.barbarian}/${BARBARIAN_STEPS}).`);
    if (k.barbarian >= BARBARIAN_STEPS) barbarianAttack(s, ev);
  }
}

/** Progress draws: event face = track; a player draws if the red die ≤ level + 1. */
export function afterRoll(s: GameState, ev: GameEvent[]) {
  const k = K(s);
  if (!k.event || k.event === 'ship') return;
  const t: Track = k.event === 'trade' ? 0 : k.event === 'politics' ? 1 : 2;
  const n = s.players.length;
  for (let i = 0; i < n; i++) {
    const p = (s.current + i) % n;
    const lvl = k.improvements[p][t];
    if (lvl >= 1 && k.red <= lvl + 1) drawProgress(s, p, t, ev);
  }
}

/** Aqueduct (Science 3): a production roll that gives you nothing lets you pick a resource. */
export function afterProduction(s: GameState, received: Set<number>, _ev: GameEvent[]) {
  const k = K(s);
  s.players.forEach((_, p) => {
    if (k.improvements[p][2] >= 3 && !received.has(p) && s.pendingGold[p] === 0) {
      s.pendingGold[p] = 1;
      s.log.push(`${s.players[p].name}'s aqueduct provides.`);
    }
  });
}

export function onTurnStart(s: GameState) {
  const k = K(s);
  k.fleet = null;
  k.alchemy = null;
}

export function actingOverride(s: GameState): number | null {
  if (s.phase === 'knightDisplaced' && s.keeps?.displaced) return s.keeps.displaced.player;
  return null;
}

function takeMetropolis(s: GameState, p: number, t: Track, ev: GameEvent[]) {
  const k = K(s);
  const lvl = k.improvements[p][t];
  if (lvl < 4) return;
  const holder = metropolisOwner(s, t);
  if (holder === p) return;
  if (holder >= 0 && !(lvl === 5 && k.improvements[holder][t] < 5)) return;
  const cities = freeCities(s, p);
  if (!cities.length) return;
  const v = cities.reduce((a, b) => (vertexPipSum(s, a) >= vertexPipSum(s, b) ? a : b));
  const from = k.metropolis[t];
  k.metropolis[t] = v;
  ev.push({ type: 'metropolis', player: p, track: t, vertex: v, from });
  s.log.push(`${s.players[p].name} raises the ${TRACK_NAME[t]} metropolis${holder >= 0 ? ` from ${s.players[holder].name}` : ''}! (+2 VP)`);
}

function displaceKnight(s: GameState, v: number, ev: GameEvent[]) {
  const k = K(s);
  const kn = k.knights[v]!;
  k.knights[v] = null;
  k.displaced = { player: kn.player, level: kn.level, active: kn.active, from: v, ret: s.phase };
  ev.push({ type: 'knight', player: kn.player, vertex: v, what: 'displaced' });
  if (relocationSpots(s).length === 0) {
    s.log.push(`${s.players[kn.player].name}'s knight has nowhere to go and leaves the field.`);
    ev.push({ type: 'knight', player: kn.player, vertex: v, what: 'removed' });
    k.displaced = null;
    return;
  }
  s.phase = 'knightDisplaced';
}

function newKnight(s: GameState, p: number, level: 1 | 2 | 3, active = false): Knight {
  return { player: p, level, active, activatedTurn: s.turn, promotedTurn: s.turn };
}

function playProgress(s: GameState, p: number, card: ProgressType, x: ProgressParams, ev: GameEvent[]) {
  const k = K(s);
  const pl = s.players[p];
  const name = pl.name;
  k.progress[p].splice(k.progress[p].indexOf(card), 1);
  ev.push({ type: 'progressPlayed', player: p, card });
  s.log.push(`${name} plays ${PROGRESS[card].name}.`);
  const g = graphOf(s);
  const rivals = s.players.map((_, i) => i).filter((i) => i !== p);
  const terrainBonus = (terrain: Resource) => {
    const hexes = new Set<number>();
    s.buildings.forEach((b, v) => {
      if (b?.player !== p) return;
      for (const h of g.vertices[v].hexes) if (s.hexes[h].terrain === terrain && isLandHex(s, h)) hexes.add(h);
    });
    const got = grant(s, p, terrain, 2 * hexes.size);
    if (got) ev.push({ type: 'produce', player: p, resource: terrain, amount: got, vertex: -1, hex: -1 });
    s.log.push(`${name} gains ${got} ${terrain}.`);
  };
  switch (card) {
    case 'alchemist':
      k.alchemy = [x.dice![0], x.dice![1]];
      break;
    case 'inventor': {
      const [a, b] = x.hexes!;
      const t = s.hexes[a].number;
      s.hexes[a].number = s.hexes[b].number;
      s.hexes[b].number = t;
      break;
    }
    case 'irrigation': terrainBonus('wheat'); break;
    case 'mining': terrainBonus('ore'); break;
    case 'roadBuilding':
      s.freeRoads = 2;
      s.rbReturn = s.phase;
      s.phase = 'roadBuilding';
      advanceAfterRoadBuilding(s);
      break;
    case 'smith': {
      let n = 0;
      const order = knightsOf(s, p).sort((a, b) => b.k.level - a.k.level);
      for (const kn of order) {
        if (n >= 2) break;
        if (!canPromote(s, p, kn.v)) continue;
        kn.k.level = (kn.k.level + 1) as 1 | 2 | 3;
        kn.k.promotedTurn = s.turn;
        ev.push({ type: 'knight', player: p, vertex: kn.v, what: 'promote' });
        n++;
      }
      break;
    }
    case 'bishop': {
      const from = s.robberHex;
      s.robberHex = x.hex!;
      ev.push({ type: 'robber', from, to: x.hex! });
      const victims = new Set<number>();
      for (const v of g.hexes[x.hex!].vertices) { const b = s.buildings[v]; if (b && b.player !== p) victims.add(b.player); }
      for (const o of victims) {
        const c = randomCard(s, o);
        if (!c) continue;
        moveCard(s, o, p, c);
        ev.push({ type: 'steal', thief: p, victim: o, resource: c });
      }
      break;
    }
    case 'deserter': {
      const t = x.target!;
      const theirs = knightsOf(s, t).sort((a, b) => a.k.level - b.k.level || Number(a.k.active) - Number(b.k.active));
      const gone = theirs[0];
      k.knights[gone.v] = null;
      ev.push({ type: 'knight', player: t, vertex: gone.v, what: 'removed' });
      s.log.push(`One of ${s.players[t].name}'s knights deserts.`);
      let lvl = gone.k.level;
      while (lvl > 1 && knightCount(s, p, lvl) >= KNIGHTS_PER_LEVEL) lvl = (lvl - 1) as 1 | 2 | 3;
      if (lvl === 3 && k.improvements[p][1] < 3) lvl = 2;
      const spots = legalKnightSpots(s, p);
      if (spots.length && knightCount(s, p, lvl) < KNIGHTS_PER_LEVEL) {
        const v = x.vertex !== undefined && spots.includes(x.vertex) ? x.vertex : spots[0];
        k.knights[v] = newKnight(s, p, lvl);
        ev.push({ type: 'knight', player: p, vertex: v, what: 'hire' });
      }
      break;
    }
    case 'diplomat': {
      const e = x.edge!;
      const o = s.roads[e];
      s.roads[e] = -1;
      s.players[o].roadsLeft++;
      s.log.push(`${s.players[o].name}'s road is dismantled.`);
      updateLongestRoad(s, ev);
      break;
    }
    case 'intrigue':
      displaceKnight(s, x.vertex!, ev);
      break;
    case 'saboteur': {
      const mine = victoryPoints(s, p, false);
      for (const o of rivals) {
        if (victoryPoints(s, o, false) < mine) continue;
        let n = Math.floor(totalRes(s.players[o].resources) / 2);
        const lost = n;
        while (n-- > 0) {
          const c = CARDS.reduce((a, b) => (s.players[o].resources[b] > s.players[o].resources[a] ? b : a));
          s.players[o].resources[c]--; s.bank[c]++;
        }
        if (lost) ev.push({ type: 'discard', player: o, count: lost });
      }
      break;
    }
    case 'spy': {
      const hand = k.progress[x.target!];
      const i = randInt(s, hand.length);
      const [c] = hand.splice(i, 1);
      if (k.progress[p].length < MAX_PROGRESS_HAND) k.progress[p].push(c);
      else k.decks[PROGRESS[c].track].unshift(c);
      s.log.push(`${name} steals a progress card from ${s.players[x.target!].name}.`);
      break;
    }
    case 'warlord':
      for (const kn of knightsOf(s, p)) if (!kn.k.active) {
        kn.k.active = true; kn.k.activatedTurn = s.turn;
        ev.push({ type: 'knight', player: p, vertex: kn.v, what: 'activate' });
      }
      break;
    case 'merchant':
      k.merchant = { hex: x.hex!, player: p };
      ev.push({ type: 'merchant', player: p, hex: x.hex! });
      break;
    case 'commercialHarbor':
      if (!playerTradesOn(s)) {
        // Player trading is disabled for this match: swap with the supply instead of rivals.
        for (let k = 0; k < rivals.length; k++) {
          const pool = COMMODITIES.filter((c) => s.bank[c] > 0);
          if (!pool.length) break;
          const res = RESOURCES.reduce((a, b) => (pl.resources[b] > pl.resources[a] ? b : a));
          if (pl.resources[res] <= 0) break;
          const com = pool[Math.floor(nextRandom(s) * pool.length)];
          pl.resources[res]--; s.bank[res]++;
          s.bank[com]--; pl.resources[com]++;
        }
        break;
      }
      for (const o of rivals) {
        const com = randomCard(s, o, (c) => !isResource(c));
        if (!com) continue;
        const res = RESOURCES.reduce((a, b) => (pl.resources[b] > pl.resources[a] ? b : a));
        if (pl.resources[res] <= 0) break;
        moveCard(s, o, p, com);
        moveCard(s, p, o, res);
      }
      break;
    case 'masterMerchant':
      for (let i = 0; i < 2; i++) {
        const c = randomCard(s, x.target!);
        if (c) { moveCard(s, x.target!, p, c); ev.push({ type: 'steal', thief: p, victim: x.target!, resource: c }); }
      }
      break;
    case 'merchantFleet':
      k.fleet = { player: p, card: x.resource! };
      break;
    case 'resourceMonopoly':
    case 'tradeMonopoly': {
      const per = card === 'resourceMonopoly' ? 2 : 1;
      let got = 0;
      for (const o of rivals) got += moveCard(s, o, p, x.resource!, per);
      s.log.push(`${name} collects ${got} ${x.resource}.`);
      break;
    }
    default:
      break;
  }
}

export function applyKeeps(s: GameState, a: Action, ev: GameEvent[]): boolean {
  const k = K(s);
  const p = s.current;
  const pl = s.players[p];
  const name = pl.name;
  switch (a.type) {
    case 'hireKnight':
      payCards(s, p, { sheep: 1, ore: 1 });
      k.knights[a.vertex] = newKnight(s, p, 1);
      ev.push({ type: 'build', player: p, kind: 'knight', at: a.vertex });
      ev.push({ type: 'knight', player: p, vertex: a.vertex, what: 'hire' });
      s.log.push(`${name} raises a knight.`);
      updateLongestRoad(s, ev); // a knight can cut a rival's road
      return true;
    case 'activateKnight': {
      payCards(s, p, { wheat: 1 });
      const kn = k.knights[a.vertex]!;
      kn.active = true; kn.activatedTurn = s.turn;
      ev.push({ type: 'knight', player: p, vertex: a.vertex, what: 'activate' });
      s.log.push(`${name} activates a knight.`);
      return true;
    }
    case 'promoteKnight': {
      payCards(s, p, { sheep: 1, ore: 1 });
      const kn = k.knights[a.vertex]!;
      kn.level = (kn.level + 1) as 1 | 2 | 3;
      kn.promotedTurn = s.turn;
      ev.push({ type: 'knight', player: p, vertex: a.vertex, what: 'promote' });
      s.log.push(`${name} promotes a knight to ${KNIGHT_NAMES[kn.level]}.`);
      return true;
    }
    case 'moveKnight': {
      const kn = k.knights[a.from]!;
      const victim = k.knights[a.to];
      k.knights[a.from] = null;
      kn.active = false;
      if (victim) {
        s.log.push(`${name}'s knight drives off ${s.players[victim.player].name}'s knight!`);
        displaceKnight(s, a.to, ev);
      } else s.log.push(`${name}'s knight rides out.`);
      k.knights[a.to] = kn;
      ev.push({ type: 'knight', player: p, vertex: a.to, what: 'move', from: a.from });
      updateLongestRoad(s, ev);
      return true;
    }
    case 'chaseRobber': {
      const kn = k.knights[a.vertex]!;
      kn.active = false;
      ev.push({ type: 'knight', player: p, vertex: a.vertex, what: 'move', from: a.vertex });
      s.log.push(`${name}'s knight chases the robber away.`);
      startRobber(s, s.phase);
      return true;
    }
    case 'relocateKnight': {
      const d = k.displaced!;
      if (a.vertex !== null) {
        k.knights[a.vertex] = { player: d.player, level: d.level, active: d.active, activatedTurn: s.turn, promotedTurn: s.turn };
        ev.push({ type: 'knight', player: d.player, vertex: a.vertex, what: 'move', from: d.from });
      } else ev.push({ type: 'knight', player: d.player, vertex: d.from, what: 'removed' });
      s.phase = d.ret as Phase;
      k.displaced = null;
      updateLongestRoad(s, ev);
      return true;
    }
    case 'buildWall':
      payCards(s, p, { brick: 2 });
      k.walls[a.vertex] = true;
      ev.push({ type: 'build', player: p, kind: 'wall', at: a.vertex });
      s.log.push(`${name} builds a city wall.`);
      return true;
    case 'improve': {
      const lvl = k.improvements[p][a.track] + 1;
      payCards(s, p, { [TRACK_COMMODITY[a.track]]: lvl });
      k.improvements[p][a.track] = lvl;
      ev.push({ type: 'improve', player: p, track: a.track, level: lvl });
      s.log.push(`${name} builds a ${IMPROVEMENT_NAMES[a.track][lvl]} (${TRACK_NAME[a.track]} ${lvl}).`);
      takeMetropolis(s, p, a.track, ev);
      return true;
    }
    case 'playProgress':
      playProgress(s, p, a.card, a.params ?? {}, ev);
      return true;
    default:
      return false;
  }
}
