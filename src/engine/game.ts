import { graphOf, otherEnd, type BoardGraph } from './graph';
import * as K from './keeps';
import { longestRoadFor } from './longestRoad';
import { generateMap } from './maps';
import './tides';
import { nextRandom, randInt, shuffle } from './rng';
import {
  CARDS, COSTS, DEFAULT_CONFIG, RESOURCES, playerTradesOn, emptyRes, hasRes, isResource, resOf, totalRes,
  type Action, type Card, type DevCardType, type GameConfig, type GameEvent, type GameState, type Phase,
  type Player, type ResCounts, type Resource,
} from './types';

/** Snake setup order for the classic 4-player game (kept for tests/back-compat). */
export const SETUP_ORDER = [0, 1, 2, 3, 3, 2, 1, 0];
export const WIN_VP = 10;
export const BANK_SIZE = 19;

export function setupOrderFor(n: number): number[] {
  const fwd = Array.from({ length: n }, (_, i) => i);
  return [...fwd, ...fwd.slice().reverse()];
}

export function createDevDeck(grand = false): DevCardType[] {
  const k = grand ? 20 : 14, x = grand ? 3 : 2;
  return [
    ...Array<DevCardType>(k).fill('knight'),
    ...Array<DevCardType>(5).fill('vp'),
    ...Array<DevCardType>(x).fill('roadBuilding'),
    ...Array<DevCardType>(x).fill('yearOfPlenty'),
    ...Array<DevCardType>(x).fill('monopoly'),
  ];
}

const SCENARIO_VP: Record<NonNullable<GameConfig['tides']>, number> = { horizons: 14, four: 13, mist: 12 };

export function vpTargetFor(c: GameConfig): number {
  if (c.keeps) return c.tides ? 15 : 13;
  if (c.tides) return SCENARIO_VP[c.tides];
  return WIN_VP;
}

/** Normalise a requested configuration (compatibility rules between modules). */
export function normalizeConfig(c: Partial<GameConfig>, players: number): GameConfig {
  const cfg: GameConfig = { ...DEFAULT_CONFIG, ...c, players };
  cfg.grand = players > 4;
  return cfg;
}

export interface PlayerSetup { name: string; isHuman: boolean }

export function createGame(seed: number, players: PlayerSetup[], config: Partial<GameConfig> = {}): GameState {
  const cfg = normalizeConfig(config, players.length);
  const s = { rng: seed | 0 };
  const map = generateMap(s, cfg);
  const g = graphOf(map);
  const bankN = cfg.grand ? 24 : BANK_SIZE;
  const bank = resOf({ wood: bankN, brick: bankN, sheep: bankN, wheat: bankN, ore: bankN });
  if (cfg.keeps) { const c = cfg.grand ? 15 : 12; bank.paper = c; bank.cloth = c; bank.coin = c; }
  const deck = cfg.keeps ? [] : shuffle(s, createDevDeck(cfg.grand));
  const ps: Player[] = players.map((p, i) => ({
    id: i, name: p.name, isHuman: p.isHuman, resources: emptyRes(), devCards: [],
    knightsPlayed: 0, roadsLeft: 15, settlementsLeft: 5, citiesLeft: 4, shipsLeft: cfg.tides ? 15 : 0, longestRoad: 0,
  }));
  const order = setupOrderFor(ps.length);
  const st: GameState = {
    rng: s.rng,
    config: cfg,
    coords: map.coords,
    vpTarget: vpTargetFor(cfg),
    hexes: map.hexes, ports: map.ports,
    robberHex: map.robberHex,
    pirateHex: map.pirateHex,
    islands: computeIslands(g, map.hexes),
    homeIslands: ps.map(() => []),
    islandBonus: ps.map(() => []),
    islandBonusVP: map.islandBonusVP,
    setupHexes: map.setupHexes,
    mapName: map.name,
    buildings: g.vertices.map(() => null),
    roads: g.edges.map(() => -1),
    ships: g.edges.map(() => -1),
    shipBuiltTurn: g.edges.map(() => -1),
    shipMovedThisTurn: false,
    players: ps,
    bank,
    devDeck: deck,
    current: order[0],
    phase: 'setupSettlement',
    setupStep: 0, setupOrder: order, setupVertex: -1, turn: 0, dice: null,
    pendingDiscards: ps.map(() => 0), pendingGold: ps.map(() => 0), stealCandidates: [],
    robberReturn: 'main', rbReturn: 'main', goldReturn: 'main',
    freeRoads: 0, playedDevThisTurn: false,
    roller: 0, specialQueue: [], specialMode: null,
    longestRoadOwner: null, largestArmyOwner: null, winner: null,
    keeps: null,
    log: [`A new island rises from the sea: ${map.name}.`],
  };
  if (cfg.keeps) { st.keeps = K.initKeeps(st); st.robberHex = -1; }
  return st;
}

function computeIslands(g: BoardGraph, hexes: GameState['hexes']): number[] {
  const id = hexes.map(() => -1);
  let next = 0;
  hexes.forEach((h, i) => {
    if (h.terrain === 'sea' || id[i] >= 0) return;
    const stack = [i];
    id[i] = next;
    while (stack.length) {
      const c = stack.pop()!;
      for (const n of g.hexes[c].neighbors) if (id[n] < 0 && hexes[n].terrain !== 'sea') { id[n] = next; stack.push(n); }
    }
    next++;
  });
  return id;
}

// ───────────────────────────── geometry queries ─────────────────────────────

export const G = graphOf;
export function isLandHex(s: GameState, h: number): boolean { const x = s.hexes[h]; return x.terrain !== 'sea' && !x.hidden; }
export function isLandVertex(s: GameState, v: number): boolean { return graphOf(s).vertices[v].hexes.some((h) => isLandHex(s, h)); }
export function vertexIsland(s: GameState, v: number): number {
  const h = graphOf(s).vertices[v].hexes.find((x) => isLandHex(s, x));
  return h === undefined ? -1 : s.islands[h];
}
/** Roads need land on at least one side. */
export function roadEdge(s: GameState, e: number): boolean { return graphOf(s).edges[e].hexes.some((h) => isLandHex(s, h)); }
/** Ships need water (or fog / open sea off the map) on at least one side. */
export function shipEdge(s: GameState, e: number): boolean {
  const ed = graphOf(s).edges[e];
  return ed.hexes.length < 2 || ed.hexes.some((h) => !isLandHex(s, h));
}
export function nearPirate(s: GameState, e: number): boolean {
  return s.pirateHex >= 0 && graphOf(s).edges[e].hexes.includes(s.pirateHex);
}

// ───────────────────────────── queries ─────────────────────────────

export function victoryPoints(s: GameState, p: number, includeHidden = true): number {
  let vp = 0;
  s.buildings.forEach((b) => { if (b && b.player === p) vp += b.city ? 2 : 1; });
  if (s.longestRoadOwner === p) vp += 2;
  if (s.largestArmyOwner === p) vp += 2;
  vp += s.islandBonus[p].length * s.islandBonusVP;
  if (s.keeps) vp += K.keepsVP(s, p);
  if (includeHidden) vp += s.players[p].devCards.filter((c) => c.type === 'vp').length;
  return vp;
}

export function handLimit(s: GameState, p: number): number { return 7 + (s.keeps ? K.handLimitBonus(s, p) : 0); }

export function distanceRuleOk(s: GameState, v: number): boolean {
  if (s.buildings[v]) return false;
  return graphOf(s).vertices[v].adj.every((a) => !s.buildings[a]);
}

const isSetup = (s: GameState) => s.phase === 'setupSettlement' || s.phase === 'setupRoad';
/** Phases in which the acting player may build. */
export const isBuildPhase = (s: GameState) => s.phase === 'main' || s.phase === 'special';
/** Phases with the full action set (trade, dev cards, ship moves). Paired P2 gets most of it. */
export const isFullPhase = (s: GameState) => s.phase === 'main' || (s.phase === 'special' && s.specialMode === 'paired');

export function canPlaceSettlement(s: GameState, p: number, v: number, setup: boolean): boolean {
  if (!distanceRuleOk(s, v) || !isLandVertex(s, v)) return false;
  if (s.keeps && K.vertexOccupiedByKnight(s, v)) return false;
  const pl = s.players[p];
  if (setup) {
    const secondKeep = s.config.keeps && s.setupStep >= s.players.length;
    if (secondKeep ? pl.citiesLeft <= 0 : pl.settlementsLeft <= 0) return false;
    if (s.setupHexes) return graphOf(s).vertices[v].hexes.some((h) => s.setupHexes!.includes(h));
    return true;
  }
  if (pl.settlementsLeft <= 0) return false;
  return graphOf(s).vertices[v].edges.some((e) => s.roads[e] === p || s.ships[e] === p);
}

export function legalSettlements(s: GameState, p: number, setup = false): number[] {
  const out: number[] = [];
  const n = graphOf(s).vertices.length;
  for (let v = 0; v < n; v++) if (canPlaceSettlement(s, p, v, setup)) out.push(v);
  return out;
}

/** Can a route of `kind` be extended from vertex v (excluding edge e)? */
function routeEndAt(s: GameState, p: number, v: number, e: number, kind: 'road' | 'ship'): boolean {
  const b = s.buildings[v];
  if (b) return b.player === p;
  if (s.keeps && K.blocksRoute(s, v, p)) return false;
  const arr = kind === 'road' ? s.roads : s.ships;
  return graphOf(s).vertices[v].edges.some((e2) => e2 !== e && arr[e2] === p);
}

export function canPlaceRoad(s: GameState, p: number, e: number): boolean {
  if (s.roads[e] !== -1 || s.ships[e] !== -1 || s.players[p].roadsLeft <= 0) return false;
  if (!roadEdge(s, e)) return false;
  const g = graphOf(s);
  if (s.phase === 'setupRoad') return g.edges[e].v.includes(s.setupVertex);
  return g.edges[e].v.some((v) => routeEndAt(s, p, v, e, 'road'));
}

export function legalRoads(s: GameState, p: number): number[] {
  const out: number[] = [];
  const n = graphOf(s).edges.length;
  for (let e = 0; e < n; e++) if (canPlaceRoad(s, p, e)) out.push(e);
  return out;
}

export function canPlaceShip(s: GameState, p: number, e: number, ignoreEdge = -1): boolean {
  if (!s.config.tides) return false;
  if (s.roads[e] !== -1 || s.ships[e] !== -1 || s.players[p].shipsLeft <= 0) return false;
  if (!shipEdge(s, e) || nearPirate(s, e)) return false;
  const g = graphOf(s);
  if (s.phase === 'setupRoad') return g.edges[e].v.includes(s.setupVertex);
  const saved = ignoreEdge >= 0 ? s.ships[ignoreEdge] : -1;
  if (ignoreEdge >= 0) s.ships[ignoreEdge] = -1;
  const ok = g.edges[e].v.some((v) => routeEndAt(s, p, v, e, 'ship'));
  if (ignoreEdge >= 0) s.ships[ignoreEdge] = saved;
  return ok;
}

export function legalShips(s: GameState, p: number): number[] {
  if (!s.config.tides) return [];
  const out: number[] = [];
  const n = graphOf(s).edges.length;
  for (let e = 0; e < n; e++) if (canPlaceShip(s, p, e)) out.push(e);
  return out;
}

/** A ship may move if it ends an open route: one of its ends holds no own building and no other own ship. */
export function shipIsOpen(s: GameState, p: number, e: number): boolean {
  const g = graphOf(s);
  return g.edges[e].v.some((v) => {
    const b = s.buildings[v];
    if (b && b.player === p) return false;
    return !g.vertices[v].edges.some((e2) => e2 !== e && s.ships[e2] === p);
  });
}

export function movableShips(s: GameState, p: number): number[] {
  if (!s.config.tides || s.shipMovedThisTurn) return [];
  const out: number[] = [];
  s.ships.forEach((o, e) => {
    if (o === p && s.shipBuiltTurn[e] !== s.turn && !nearPirate(s, e) && shipIsOpen(s, p, e)) out.push(e);
  });
  return out;
}

export function legalShipMoves(s: GameState, p: number, from: number): number[] {
  if (s.ships[from] !== p) return [];
  const out: number[] = [];
  const n = graphOf(s).edges.length;
  s.ships[from] = -1;
  s.players[p].shipsLeft++;
  for (let e = 0; e < n; e++) if (e !== from && canPlaceShip(s, p, e)) out.push(e);
  s.players[p].shipsLeft--;
  s.ships[from] = p;
  return out;
}

export function legalCities(s: GameState, p: number): number[] {
  if (s.players[p].citiesLeft <= 0) return [];
  const out: number[] = [];
  s.buildings.forEach((b, v) => { if (b && b.player === p && !b.city) out.push(v); });
  return out;
}

/** Robber targets (land) plus pirate targets (sea, Tides only). */
export function legalRobberHexes(s: GameState): number[] {
  const out: number[] = [];
  s.hexes.forEach((h, i) => {
    if (h.hidden) return;
    if (h.terrain === 'sea') { if (s.pirateHex >= 0 && i !== s.pirateHex) out.push(i); }
    else if (i !== s.robberHex) out.push(i);
  });
  return out;
}

export function stealCandidatesFor(s: GameState, hex: number, thief: number): number[] {
  const set = new Set<number>();
  const g = graphOf(s);
  if (s.hexes[hex].terrain === 'sea') {
    for (const e of g.hexes[hex].edges) {
      const o = s.ships[e];
      if (o >= 0 && o !== thief && totalRes(s.players[o].resources) > 0) set.add(o);
    }
  } else {
    for (const v of g.hexes[hex].vertices) {
      const b = s.buildings[v];
      if (b && b.player !== thief && totalRes(s.players[b.player].resources) > 0) set.add(b.player);
    }
  }
  return [...set].sort((a, b) => a - b);
}

export function tradeRatio(s: GameState, p: number, r: Card): number {
  let ratio = 4;
  if (isResource(r)) {
    for (const port of s.ports) {
      const owns = port.vertices.some((v) => s.buildings[v]?.player === p);
      if (!owns) continue;
      if (port.type === r) ratio = Math.min(ratio, 2);
      else if (port.type === 'generic') ratio = Math.min(ratio, 3);
    }
  }
  if (s.keeps) ratio = Math.min(ratio, K.tradeRatioKeeps(s, p, r));
  return ratio;
}

export function canAfford(s: GameState, p: number, what: keyof typeof COSTS): boolean {
  return hasRes(s.players[p].resources, COSTS[what]);
}

export function playableDev(s: GameState, p: number, type: DevCardType): boolean {
  if (type === 'vp' || s.playedDevThisTurn || p !== s.current) return false;
  return s.players[p].devCards.some((c) => c.type === type && c.boughtTurn < s.turn);
}

export function discardAmount(s: GameState, p: number): number {
  const t = totalRes(s.players[p].resources);
  return t > handLimit(s, p) ? Math.floor(t / 2) : 0;
}

// ───────────────────────────── validation ─────────────────────────────

const devPhase = (s: GameState) => s.phase === 'preRoll' || s.phase === 'main' || (s.phase === 'special' && s.specialMode === 'paired');

/** Returns null when the action is legal for the acting player, otherwise a reason. */
export function validate(s: GameState, a: Action): string | null {
  const p = s.current;
  const pl = s.players[p];
  const ph = s.phase;
  if (ph === 'gameOver') return 'Game is over';
  switch (a.type) {
    case 'placeSettlement':
      if (ph === 'setupSettlement') return canPlaceSettlement(s, p, a.vertex, true) ? null : 'Illegal settlement spot';
      if (!isBuildPhase(s)) return 'Not now';
      if (!canAfford(s, p, 'settlement')) return 'Cannot afford settlement';
      return canPlaceSettlement(s, p, a.vertex, false) ? null : 'Illegal settlement spot';
    case 'placeRoad':
      if (ph === 'setupRoad' || ph === 'roadBuilding') return canPlaceRoad(s, p, a.edge) ? null : 'Illegal road';
      if (!isBuildPhase(s)) return 'Not now';
      if (!canAfford(s, p, 'road')) return 'Cannot afford road';
      return canPlaceRoad(s, p, a.edge) ? null : 'Illegal road';
    case 'placeShip':
      if (ph === 'setupRoad' || ph === 'roadBuilding') return canPlaceShip(s, p, a.edge) ? null : 'Illegal ship';
      if (!isBuildPhase(s)) return 'Not now';
      if (!canAfford(s, p, 'ship')) return 'Cannot afford ship';
      return canPlaceShip(s, p, a.edge) ? null : 'Illegal ship';
    case 'moveShip':
      if (!isFullPhase(s)) return 'Not now';
      if (!movableShips(s, p).includes(a.from)) return 'That ship cannot move';
      return legalShipMoves(s, p, a.from).includes(a.to) ? null : 'Illegal destination';
    case 'buildCity':
      if (!isBuildPhase(s)) return 'Not now';
      if (!canAfford(s, p, 'city')) return 'Cannot afford city';
      return legalCities(s, p).includes(a.vertex) ? null : 'Must upgrade your own settlement';
    case 'rollDice':
      return ph === 'preRoll' ? null : 'Not now';
    case 'discard': {
      if (ph !== 'discard') return 'Not now';
      const owed = s.pendingDiscards[a.player];
      if (!owed) return 'Nothing to discard';
      if (totalRes(a.cards) !== owed) return `Must discard exactly ${owed}`;
      if (CARDS.some((r) => (a.cards[r] ?? 0) < 0)) return 'Negative discard';
      return hasRes(s.players[a.player].resources, a.cards) ? null : 'Not enough cards';
    }
    case 'goldPick': {
      if (ph !== 'goldPick') return 'Not now';
      const owed = s.pendingGold[a.player];
      if (!owed) return 'Nothing to pick';
      if (totalRes(a.cards) !== owed) return `Pick exactly ${owed}`;
      if (CARDS.some((r) => (a.cards[r] ?? 0) < 0 || (!isResource(r) && (a.cards[r] ?? 0) > 0))) return 'Resources only';
      return hasRes(s.bank, a.cards) ? null : 'Bank lacks those resources';
    }
    case 'moveRobber':
      if (ph !== 'robber') return 'Not now';
      return legalRobberHexes(s).includes(a.hex) ? null : 'Robber must move to a different hex';
    case 'steal':
      if (ph !== 'steal') return 'Not now';
      if (a.victim === null) return s.stealCandidates.length === 0 ? null : 'Must choose a victim';
      return s.stealCandidates.includes(a.victim) ? null : 'Invalid victim';
    case 'buyDev':
      if (s.keeps) return 'Keeps & Knights uses progress cards';
      if (!isBuildPhase(s)) return 'Not now';
      if (!s.devDeck.length) return 'Deck empty';
      return canAfford(s, p, 'dev') ? null : 'Cannot afford development card';
    case 'playKnight':
      if (!devPhase(s)) return 'Not now';
      return playableDev(s, p, 'knight') ? null : 'Cannot play a knight';
    case 'playRoadBuilding':
      if (!devPhase(s)) return 'Not now';
      return playableDev(s, p, 'roadBuilding') ? null : 'Cannot play Road Building';
    case 'playYearOfPlenty': {
      if (!devPhase(s)) return 'Not now';
      if (!playableDev(s, p, 'yearOfPlenty')) return 'Cannot play Year of Plenty';
      const need = emptyRes();
      a.resources.forEach((r) => need[r]++);
      return hasRes(s.bank, need) ? null : 'Bank lacks those resources';
    }
    case 'playMonopoly':
      if (!devPhase(s)) return 'Not now';
      return playableDev(s, p, 'monopoly') ? null : 'Cannot play Monopoly';
    case 'finishRoadBuilding':
      return ph === 'roadBuilding' ? null : 'Not now';
    case 'bankTrade': {
      if (!isFullPhase(s)) return 'Not now';
      if (a.give === a.get) return 'Pick different cards';
      const ratio = tradeRatio(s, p, a.give);
      if (pl.resources[a.give] < ratio) return `Need ${ratio} ${a.give}`;
      return s.bank[a.get] > 0 ? null : 'Bank is out of that card';
    }
    case 'playerTrade': {
      if (!playerTradesOn(s)) return 'Player trading is disabled for this match';
      if (ph !== 'main') return 'Not now';
      if (a.partner === p || !s.players[a.partner]) return 'Bad partner';
      if (totalRes(a.give) === 0 || totalRes(a.get) === 0) return 'Trades must exchange cards both ways';
      if (CARDS.some((r) => (a.give[r] ?? 0) < 0 || (a.get[r] ?? 0) < 0 || ((a.give[r] ?? 0) > 0 && (a.get[r] ?? 0) > 0))) return 'Invalid trade';
      if (!hasRes(pl.resources, a.give)) return 'You lack those cards';
      return hasRes(s.players[a.partner].resources, a.get) ? null : 'Partner lacks those cards';
    }
    case 'endTurn':
      return ph === 'main' || ph === 'special' ? null : 'Not now';
    default: {
      if (!s.keeps) return 'Not available';
      const r = K.validateKeeps(s, a);
      return r === undefined ? 'Unknown action' : r;
    }
  }
}

// ───────────────────────────── mutation ─────────────────────────────

export function pay(s: GameState, p: number, cost: Partial<ResCounts>) {
  for (const r of CARDS) {
    const n = cost[r] ?? 0;
    if (!n) continue;
    s.players[p].resources[r] -= n;
    s.bank[r] += n;
  }
}

/** Give one card from the bank if available. */
export function grant(s: GameState, p: number, r: Card, n = 1): number {
  const amt = Math.min(n, s.bank[r]);
  if (amt <= 0) return 0;
  s.bank[r] -= amt;
  s.players[p].resources[r] += amt;
  return amt;
}

export function updateLongestRoad(s: GameState, ev: GameEvent[]) {
  const lens = s.players.map((_, i) => longestRoadFor(s, i));
  lens.forEach((l, i) => (s.players[i].longestRoad = l));
  const max = Math.max(...lens);
  const holder = s.longestRoadOwner;
  let next: number | null;
  if (holder !== null && lens[holder] === max && max >= 5) next = holder;
  else {
    const top = lens.map((l, i) => (l === max ? i : -1)).filter((i) => i >= 0);
    next = max >= 5 && top.length === 1 ? top[0] : null;
  }
  if (next !== holder) {
    s.longestRoadOwner = next;
    ev.push({ type: 'award', kind: 'longestRoad', player: next });
    const label = s.config.tides ? 'Longest Trade Route' : 'Longest Road';
    s.log.push(next === null ? `${label} is up for grabs.` : `${s.players[next].name} takes ${label} (${max}).`);
  }
}

function updateLargestArmy(s: GameState, p: number, ev: GameEvent[]) {
  const k = s.players[p].knightsPlayed;
  const holder = s.largestArmyOwner;
  if (k >= 3 && holder !== p && (holder === null || k > s.players[holder].knightsPlayed)) {
    s.largestArmyOwner = p;
    ev.push({ type: 'award', kind: 'largestArmy', player: p });
    s.log.push(`${s.players[p].name} takes Largest Army (${k}).`);
  }
}

export function checkWin(s: GameState, ev: GameEvent[]) {
  if (s.phase === 'gameOver' || isSetup(s)) return;
  if (victoryPoints(s, s.current) >= s.vpTarget) {
    s.winner = s.current;
    s.phase = 'gameOver';
    ev.push({ type: 'win', player: s.current });
    s.log.push(`${s.players[s.current].name} wins with ${victoryPoints(s, s.current)} VP!`);
  }
}

const KEEPS_COMMODITY: Partial<Record<string, Card>> = { wood: 'paper', sheep: 'cloth', ore: 'coin' };

function produce(s: GameState, total: number, ev: GameEvent[]) {
  const g = graphOf(s);
  const received = new Set<number>();
  // Gather grants per card type so the bank-shortage rule is applied per type.
  const grants = new Map<Card, { player: number; amount: number; vertex: number; hex: number }[]>();
  const add = (c: Card, x: { player: number; amount: number; vertex: number; hex: number }) => {
    let l = grants.get(c); if (!l) grants.set(c, (l = [])); l.push(x);
  };
  g.hexes.forEach((h, hi) => {
    const hex = s.hexes[hi];
    if (hex.number !== total || hi === s.robberHex || hex.hidden) return;
    const t = hex.terrain;
    if (t === 'desert' || t === 'sea') return;
    for (const v of h.vertices) {
      const b = s.buildings[v];
      if (!b) continue;
      if (t === 'gold') { s.pendingGold[b.player] += b.city ? 2 : 1; received.add(b.player); continue; }
      const com = s.keeps && b.city ? KEEPS_COMMODITY[t] : undefined;
      if (com) { add(t, { player: b.player, amount: 1, vertex: v, hex: hi }); add(com, { player: b.player, amount: 1, vertex: v, hex: hi }); }
      else add(t, { player: b.player, amount: b.city ? 2 : 1, vertex: v, hex: hi });
    }
  });
  for (const c of CARDS) {
    const list = grants.get(c);
    if (!list) continue;
    const need = list.reduce((a, x) => a + x.amount, 0);
    const recipients = new Set(list.map((x) => x.player));
    if (need > s.bank[c] && recipients.size > 1) {
      s.log.push(`The bank is short of ${c}; nobody receives any.`);
      continue;
    }
    for (const x of list) {
      const amt = grant(s, x.player, c, x.amount);
      if (amt <= 0) continue;
      received.add(x.player);
      ev.push({ type: 'produce', player: x.player, resource: c, amount: amt, vertex: x.vertex, hex: x.hex });
    }
  }
  // Gold can never ask for more than the bank holds.
  const bankRes = RESOURCES.reduce((a, r) => a + s.bank[r], 0);
  let left = bankRes;
  s.pendingGold = s.pendingGold.map((n) => { const k = Math.min(n, left); left -= k; return k; });
  if (s.keeps) K.afterProduction(s, received, ev);
}

/** After a roll (or a reveal), enter the gold-pick phase if anyone is owed gold. */
function maybeGold(s: GameState, returnTo: Phase) {
  if (s.pendingGold.some((n) => n > 0)) { s.goldReturn = returnTo; s.phase = 'goldPick'; }
  else s.phase = returnTo;
}

export function startRobber(s: GameState, returnTo: Phase) {
  // Keeps: robber and pirate stay ashore until the barbarians first land.
  if (s.keeps && s.keeps.attacks === 0) { s.phase = returnTo; return; }
  s.robberReturn = returnTo;
  s.phase = 'robber';
}

export function advanceAfterRoadBuilding(s: GameState) {
  const p = s.current;
  const canRoad = s.players[p].roadsLeft > 0 && legalRoads(s, p).length > 0;
  const canShip = s.players[p].shipsLeft > 0 && legalShips(s, p).length > 0;
  if (s.freeRoads <= 0 || (!canRoad && !canShip)) {
    s.freeRoads = 0;
    s.phase = s.rbReturn;
  }
}

/** Reveal fog hexes touched by a newly placed route piece. */
function revealAround(s: GameState, p: number, e: number, ev: GameEvent[]) {
  if (isSetup(s)) return;
  for (const h of graphOf(s).edges[e].hexes) {
    const hex = s.hexes[h];
    if (!hex.hidden) continue;
    hex.hidden = false;
    ev.push({ type: 'reveal', hex: h, player: p });
    const t = hex.terrain;
    if (isResource(t as Card)) {
      if (grant(s, p, t as Card) > 0) ev.push({ type: 'produce', player: p, resource: t as Card, amount: 1, vertex: -1, hex: h });
      s.log.push(`${s.players[p].name} discovers ${t} in the mist.`);
    } else if (t === 'gold') {
      s.pendingGold[p] += 1;
      s.log.push(`${s.players[p].name} discovers a gold field in the mist!`);
    } else s.log.push(`${s.players[p].name} charts ${t === 'sea' ? 'open water' : 'a barren dune'} in the mist.`);
  }
}

function afterRoutePiece(s: GameState, p: number, e: number, ev: GameEvent[], kind: 'road' | 'ship') {
  const name = s.players[p].name;
  revealAround(s, p, e, ev);
  updateLongestRoad(s, ev);
  if (s.phase === 'setupRoad') {
    s.setupStep++;
    if (s.setupStep >= s.setupOrder.length) {
      s.phase = 'preRoll';
      s.current = 0;
      s.roller = 0;
      s.turn = 1;
      ev.push({ type: 'turn', player: 0 });
      s.log.push(`Setup complete. ${s.players[0].name}'s turn.`);
    } else {
      s.current = s.setupOrder[s.setupStep];
      s.phase = 'setupSettlement';
    }
    return;
  }
  const back: Phase = s.phase;
  if (s.phase === 'roadBuilding') {
    s.freeRoads--;
    s.log.push(`${name} builds a free ${kind}.`);
    if (s.pendingGold.some((n) => n > 0)) { s.goldReturn = 'roadBuilding'; s.phase = 'goldPick'; return; }
    advanceAfterRoadBuilding(s);
    return;
  }
  s.log.push(`${name} builds a ${kind}.`);
  maybeGold(s, back);
}

function beginTurn(s: GameState, p: number, ev: GameEvent[], special: 'paired' | 'sbp' | null) {
  s.current = p;
  s.playedDevThisTurn = false;
  s.shipMovedThisTurn = false;
  if (special) {
    s.phase = 'special';
    ev.push({ type: 'turn', player: p, special });
    s.log.push(`— ${s.players[p].name} (${special === 'paired' ? 'paired turn' : 'special build'}) —`);
  } else {
    s.turn++;
    s.roller = p;
    s.dice = null;
    s.phase = 'preRoll';
    if (s.keeps) K.onTurnStart(s);
    ev.push({ type: 'turn', player: p });
    s.log.push(`— ${s.players[p].name} —`);
  }
}

/** Seat that takes the paired turn after `roller` (third player clockwise, inclusive). */
export function pairedPartner(s: GameState, roller: number): number {
  const n = s.players.length;
  return (roller + Math.floor(n / 2)) % n;
}

function endTurn(s: GameState, ev: GameEvent[]) {
  const n = s.players.length;
  if (s.phase === 'main' && s.config.grand && n > 4) {
    s.specialMode = s.config.turnRule;
    s.specialQueue = s.config.turnRule === 'paired'
      ? [pairedPartner(s, s.roller)]
      : Array.from({ length: n - 1 }, (_, i) => (s.roller + 1 + i) % n);
  }
  if (s.phase === 'special') s.specialQueue.shift();
  if (s.specialQueue.length) { beginTurn(s, s.specialQueue[0], ev, s.specialMode); return; }
  s.specialMode = null;
  beginTurn(s, (s.roller + 1) % n, ev, null);
}

/** Apply a validated action. Throws on illegal input, so callers can never corrupt state. */
export function applyAction(s: GameState, a: Action): GameEvent[] {
  const err = validate(s, a);
  if (err) throw new Error(`Illegal action ${a.type}: ${err}`);
  const ev: GameEvent[] = [];
  const p = s.current;
  const pl = s.players[p];
  const name = pl.name;
  const g = graphOf(s);

  switch (a.type) {
    case 'placeSettlement': {
      const setup = s.phase === 'setupSettlement';
      const asCity = setup && s.config.keeps && s.setupStep >= s.players.length;
      if (!setup) pay(s, p, COSTS.settlement);
      s.buildings[a.vertex] = { player: p, city: asCity };
      if (asCity) pl.citiesLeft--; else pl.settlementsLeft--;
      ev.push({ type: 'build', player: p, kind: asCity ? 'city' : 'settlement', at: a.vertex });
      s.log.push(`${name} builds a ${asCity ? 'city' : 'settlement'}.`);
      const isl = vertexIsland(s, a.vertex);
      if (setup) {
        s.setupVertex = a.vertex;
        s.phase = 'setupRoad';
        if (isl >= 0 && !s.homeIslands[p].includes(isl)) s.homeIslands[p].push(isl);
        if (s.setupStep >= s.players.length) {
          for (const h of g.vertices[a.vertex].hexes) {
            const t = s.hexes[h].terrain;
            if (!isResource(t as Card) || s.hexes[h].hidden) continue;
            if (grant(s, p, t as Card) > 0) ev.push({ type: 'produce', player: p, resource: t as Card, amount: 1, vertex: a.vertex, hex: h });
          }
        }
      } else if (s.islandBonusVP > 0 && isl >= 0 && !s.homeIslands[p].includes(isl) && !s.islandBonus[p].includes(isl)) {
        s.islandBonus[p].push(isl);
        ev.push({ type: 'islandBonus', player: p, island: isl });
        s.log.push(`${name} settles a new island: +${s.islandBonusVP} VP!`);
      }
      updateLongestRoad(s, ev); // a settlement can split an opponent's road
      break;
    }
    case 'placeRoad': {
      if (isBuildPhase(s)) pay(s, p, COSTS.road);
      s.roads[a.edge] = p;
      pl.roadsLeft--;
      ev.push({ type: 'build', player: p, kind: 'road', at: a.edge });
      afterRoutePiece(s, p, a.edge, ev, 'road');
      break;
    }
    case 'placeShip': {
      if (isBuildPhase(s)) pay(s, p, COSTS.ship);
      s.ships[a.edge] = p;
      s.shipBuiltTurn[a.edge] = s.turn;
      pl.shipsLeft--;
      ev.push({ type: 'build', player: p, kind: 'ship', at: a.edge });
      afterRoutePiece(s, p, a.edge, ev, 'ship');
      break;
    }
    case 'moveShip': {
      s.ships[a.from] = -1;
      s.ships[a.to] = p;
      s.shipBuiltTurn[a.to] = s.shipBuiltTurn[a.from];
      s.shipBuiltTurn[a.from] = -1;
      s.shipMovedThisTurn = true;
      ev.push({ type: 'shipMove', player: p, from: a.from, to: a.to });
      s.log.push(`${name} sails a ship to a new berth.`);
      revealAround(s, p, a.to, ev);
      updateLongestRoad(s, ev);
      maybeGold(s, s.phase);
      break;
    }
    case 'buildCity':
      pay(s, p, COSTS.city);
      s.buildings[a.vertex] = { player: p, city: true };
      pl.citiesLeft--;
      pl.settlementsLeft++;
      ev.push({ type: 'build', player: p, kind: 'city', at: a.vertex });
      s.log.push(`${name} upgrades to a city.`);
      break;
    case 'rollDice': {
      const d: [number, number] = a.forced ?? s.keeps?.alchemy ?? [1 + randInt(s, 6), 1 + randInt(s, 6)];
      if (s.keeps) s.keeps.alchemy = null;
      s.dice = d;
      const total = d[0] + d[1];
      if (s.keeps) {
        const faces = ['ship', 'ship', 'ship', 'trade', 'politics', 'science'] as const;
        s.keeps.event = a.event ?? faces[randInt(s, 6)];
        s.keeps.red = d[1];
      }
      ev.push({ type: 'roll', dice: d, total, event: s.keeps?.event ?? undefined });
      s.log.push(`${name} rolls ${total}.`);
      if (s.keeps) {
        K.onRollEvent(s, ev);
        if ((s.phase as Phase) === 'gameOver') break;
      }
      if (total === 7) {
        s.pendingDiscards = s.players.map((_, i) => discardAmount(s, i));
        if (s.pendingDiscards.some((n) => n > 0)) s.phase = 'discard';
        else startRobber(s, 'main');
      } else {
        produce(s, total, ev);
        maybeGold(s, 'main');
      }
      if (s.keeps) K.afterRoll(s, ev);
      break;
    }
    case 'discard': {
      for (const r of CARDS) {
        const n = a.cards[r] ?? 0;
        s.players[a.player].resources[r] -= n;
        s.bank[r] += n;
      }
      const n = totalRes(a.cards);
      s.pendingDiscards[a.player] = 0;
      ev.push({ type: 'discard', player: a.player, count: n });
      s.log.push(`${s.players[a.player].name} discards ${n} cards.`);
      if (s.pendingDiscards.every((x) => x === 0)) startRobber(s, 'main');
      break;
    }
    case 'goldPick': {
      for (const r of RESOURCES) grant(s, a.player, r, a.cards[r]);
      const picked = RESOURCES.filter((r) => a.cards[r] > 0);
      s.pendingGold[a.player] = 0;
      for (const r of picked) ev.push({ type: 'produce', player: a.player, resource: r, amount: a.cards[r], vertex: -1, hex: -1 });
      s.log.push(`${s.players[a.player].name} takes gold as ${picked.join(' + ')}.`);
      if (s.pendingGold.every((x) => x === 0)) {
        s.phase = s.goldReturn;
        if (s.phase === 'roadBuilding') advanceAfterRoadBuilding(s);
      }
      break;
    }
    case 'moveRobber': {
      const pirate = s.hexes[a.hex].terrain === 'sea';
      const from = pirate ? s.pirateHex : s.robberHex;
      if (pirate) s.pirateHex = a.hex; else s.robberHex = a.hex;
      ev.push({ type: 'robber', from, to: a.hex, pirate });
      s.log.push(`${name} moves the ${pirate ? 'pirate' : 'robber'}.`);
      s.stealCandidates = stealCandidatesFor(s, a.hex, p);
      s.phase = 'steal';
      break;
    }
    case 'steal': {
      let res: Card | null = null;
      if (a.victim !== null) {
        const vr = s.players[a.victim].resources;
        const pool: Card[] = [];
        CARDS.forEach((r) => { for (let i = 0; i < vr[r]; i++) pool.push(r); });
        if (pool.length) {
          res = pool[Math.floor(nextRandom(s) * pool.length)];
          vr[res]--;
          pl.resources[res]++;
        }
        s.log.push(`${name} steals a card from ${s.players[a.victim].name}.`);
        ev.push({ type: 'steal', thief: p, victim: a.victim, resource: res });
      }
      s.stealCandidates = [];
      s.phase = s.robberReturn;
      break;
    }
    case 'buyDev': {
      pay(s, p, COSTS.dev);
      const card = s.devDeck.pop()!;
      pl.devCards.push({ type: card, boughtTurn: s.turn });
      ev.push({ type: 'devBought', player: p });
      s.log.push(`${name} buys a development card.`);
      break;
    }
    case 'playKnight':
    case 'playRoadBuilding':
    case 'playYearOfPlenty':
    case 'playMonopoly': {
      const type: DevCardType = a.type === 'playKnight' ? 'knight' : a.type === 'playRoadBuilding' ? 'roadBuilding'
        : a.type === 'playYearOfPlenty' ? 'yearOfPlenty' : 'monopoly';
      const idx = pl.devCards.findIndex((c) => c.type === type && c.boughtTurn < s.turn);
      pl.devCards.splice(idx, 1);
      s.playedDevThisTurn = true;
      ev.push({ type: 'devPlayed', player: p, card: type });
      if (a.type === 'playKnight') {
        pl.knightsPlayed++;
        s.log.push(`${name} plays a Knight.`);
        updateLargestArmy(s, p, ev);
        startRobber(s, s.phase);
      } else if (a.type === 'playRoadBuilding') {
        s.log.push(`${name} plays Road Building.`);
        s.freeRoads = 2;
        s.rbReturn = s.phase;
        s.phase = 'roadBuilding';
        advanceAfterRoadBuilding(s);
      } else if (a.type === 'playYearOfPlenty') {
        for (const r of a.resources) { s.bank[r]--; pl.resources[r]++; }
        s.log.push(`${name} plays Year of Plenty.`);
      } else {
        let taken = 0;
        s.players.forEach((o, i) => {
          if (i === p) return;
          taken += o.resources[a.resource];
          pl.resources[a.resource] += o.resources[a.resource];
          o.resources[a.resource] = 0;
        });
        s.log.push(`${name} plays Monopoly on ${a.resource} and takes ${taken}.`);
      }
      break;
    }
    case 'finishRoadBuilding':
      s.freeRoads = 0;
      s.phase = s.rbReturn;
      break;
    case 'bankTrade': {
      const ratio = tradeRatio(s, p, a.give);
      pl.resources[a.give] -= ratio; s.bank[a.give] += ratio;
      pl.resources[a.get]++; s.bank[a.get]--;
      ev.push({ type: 'trade', player: p, partner: 'bank', give: resOf({ [a.give]: ratio }), get: resOf({ [a.get]: 1 }) });
      s.log.push(`${name} trades ${ratio} ${a.give} for 1 ${a.get} (${ratio}:1).`);
      break;
    }
    case 'playerTrade': {
      const o = s.players[a.partner];
      for (const r of CARDS) {
        const gv = a.give[r] ?? 0, gt = a.get[r] ?? 0;
        pl.resources[r] += gt - gv;
        o.resources[r] += gv - gt;
      }
      ev.push({ type: 'trade', player: p, partner: a.partner, give: a.give, get: a.get });
      s.log.push(`${name} trades with ${o.name}.`);
      break;
    }
    case 'endTurn':
      endTurn(s, ev);
      break;
    default:
      K.applyKeeps(s, a, ev);
  }
  checkWin(s, ev);
  if (s.log.length > 400) s.log.splice(0, s.log.length - 400);
  return ev;
}

export function cloneState(s: GameState): GameState { return structuredClone(s); }

/** Which player must act next (discards and gold picks can be owed by anyone). */
export function actingPlayer(s: GameState): number {
  if (s.phase === 'discard') {
    const i = s.pendingDiscards.findIndex((n) => n > 0);
    if (i >= 0) return i;
  }
  if (s.phase === 'goldPick') {
    const i = s.pendingGold.findIndex((n) => n > 0);
    if (i >= 0) return i;
  }
  if (s.keeps) { const k = K.actingOverride(s); if (k !== null) return k; }
  return s.current;
}

export { otherEnd };
export type { Resource };
