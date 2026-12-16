import { describe, expect, it } from 'vitest';
import { GRAPH, buildGraph, edgeBetween } from './graph';
import { TOKEN_POOL, hasAdjacentRedNumbers } from './board';
import {
  SETUP_ORDER, applyAction, canPlaceRoad, createGame, legalCities, legalRoads, legalSettlements,
  tradeRatio, validate, victoryPoints,
} from './game';
import { longestRoadFor } from './longestRoad';
import { emptyRes, resOf, totalRes, type GameState } from './types';

const PLAYERS = [
  { name: 'You', isHuman: true }, { name: 'A', isHuman: false },
  { name: 'B', isHuman: false }, { name: 'C', isHuman: false },
];

/** Skip the setup phase with a deterministic placement, then return a main-phase state. */
function fastSetup(seed = 7): GameState {
  const s = createGame(seed, PLAYERS);
  while (s.phase === 'setupSettlement' || s.phase === 'setupRoad') {
    if (s.phase === 'setupSettlement') applyAction(s, { type: 'placeSettlement', vertex: legalSettlements(s, s.current, true)[0] });
    else applyAction(s, { type: 'placeRoad', edge: legalRoads(s, s.current)[0] });
  }
  return s;
}

/** Find a simple path of `n` edges whose vertices are all empty and not adjacent to buildings. */
function freePath(s: GameState, n: number): { vertices: number[]; edges: number[] } {
  const isFree = (v: number) => !s.buildings[v] && GRAPH.vertices[v].adj.every((a) => !s.buildings[a]);
  for (let start = 0; start < GRAPH.vertices.length; start++) {
    const stack: number[] = [start];
    const rec = (): boolean => {
      if (stack.length === n + 1) return true;
      const last = stack[stack.length - 1];
      for (const w of GRAPH.vertices[last].adj) {
        if (stack.includes(w) || !isFree(w)) continue;
        if (s.roads[edgeBetween(last, w)] !== -1) continue;
        stack.push(w);
        if (rec()) return true;
        stack.pop();
      }
      return false;
    };
    if (isFree(start) && rec()) {
      const edges = stack.slice(1).map((v, i) => edgeBetween(stack[i], v));
      return { vertices: [...stack], edges };
    }
  }
  throw new Error('no free path');
}

describe('canonical hex graph', () => {
  it('has 19 hexes, 54 vertices and 72 edges', () => {
    expect(GRAPH.hexes.length).toBe(19);
    expect(GRAPH.vertices.length).toBe(54);
    expect(GRAPH.edges.length).toBe(72);
  });
  it('every hex has 6 distinct vertices and edges; degrees are 2 or 3', () => {
    for (const h of GRAPH.hexes) {
      expect(new Set(h.vertices).size).toBe(6);
      expect(new Set(h.edges).size).toBe(6);
    }
    for (const v of GRAPH.vertices) {
      expect([2, 3]).toContain(v.adj.length);
      expect(v.hexes.length).toBeGreaterThanOrEqual(1);
      expect(v.hexes.length).toBeLessThanOrEqual(3);
    }
  });
  it('coast is a closed ring of 30 edges', () => {
    expect(GRAPH.coast.length).toBe(30);
    const ring = GRAPH.coast;
    for (let i = 0; i < ring.length; i++) {
      const a = GRAPH.edges[ring[i]].v, b = GRAPH.edges[ring[(i + 1) % ring.length]].v;
      expect(a.some((v) => b.includes(v))).toBe(true);
    }
  });
  it('is deterministic', () => {
    const g = buildGraph(2);
    expect(g.vertices.map((v) => v.key)).toEqual(GRAPH.vertices.map((v) => v.key));
  });
});

describe('board generation', () => {
  it('uses the standard tile, token and port pools with no adjacent 6/8 over 300 seeds', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const s = createGame(seed, PLAYERS);
      const counts: Record<string, number> = {};
      s.hexes.forEach((h) => (counts[h.terrain] = (counts[h.terrain] ?? 0) + 1));
      expect(counts).toEqual({ wood: 4, sheep: 4, wheat: 4, brick: 3, ore: 3, desert: 1 });
      const tokens = s.hexes.map((h) => h.number).filter((n): n is number => n !== null).sort((a, b) => a - b);
      expect(tokens).toEqual([...TOKEN_POOL].sort((a, b) => a - b));
      expect(hasAdjacentRedNumbers(s.hexes)).toBe(false);
      expect(s.hexes[s.robberHex].terrain).toBe('desert');
      expect(s.ports.length).toBe(9);
      const pv = s.ports.flatMap((p) => p.vertices);
      expect(new Set(pv).size).toBe(18);
      expect(s.ports.filter((p) => p.type === 'generic').length).toBe(4);
      expect(s.devDeck.length).toBe(25);
    }
  });
});

describe('setup', () => {
  it('follows the snake order and pays out for the second settlement', () => {
    const s = createGame(3, PLAYERS);
    const order: number[] = [];
    while (s.phase === 'setupSettlement' || s.phase === 'setupRoad') {
      if (s.phase === 'setupSettlement') {
        order.push(s.current);
        const v = legalSettlements(s, s.current, true)[0];
        const before = totalRes(s.players[s.current].resources);
        const pl = s.current;
        applyAction(s, { type: 'placeSettlement', vertex: v });
        const nonDesert = GRAPH.vertices[v].hexes.filter((h) => s.hexes[h].terrain !== 'desert').length;
        expect(totalRes(s.players[pl].resources) - before).toBe(order.length > 4 ? nonDesert : 0);
      } else {
        const far = GRAPH.edges.findIndex((e) => !e.v.includes(s.setupVertex));
        expect(validate(s, { type: 'placeRoad', edge: far })).not.toBeNull();
        applyAction(s, { type: 'placeRoad', edge: legalRoads(s, s.current)[0] });
      }
    }
    expect(order).toEqual(SETUP_ORDER);
    expect(s.phase).toBe('preRoll');
    expect(s.current).toBe(0);
  });
});

describe('distance rule', () => {
  it('forbids settlements adjacent to any building', () => {
    const s = createGame(11, PLAYERS);
    applyAction(s, { type: 'placeSettlement', vertex: 20 });
    applyAction(s, { type: 'placeRoad', edge: legalRoads(s, 0)[0] });
    for (const a of GRAPH.vertices[20].adj) {
      expect(validate(s, { type: 'placeSettlement', vertex: a })).toBe('Illegal settlement spot');
    }
    expect(validate(s, { type: 'placeSettlement', vertex: 20 })).not.toBeNull();
  });
  it('requires a connecting road in the main phase', () => {
    const s = fastSetup();
    applyAction(s, { type: 'rollDice', forced: [2, 2] });
    s.players[0].resources = resOf({ wood: 5, brick: 5, sheep: 5, wheat: 5 });
    const legal = legalSettlements(s, 0);
    for (const v of legal) expect(GRAPH.vertices[v].edges.some((e) => s.roads[e] === 0)).toBe(true);
    const unconnected = GRAPH.vertices.findIndex((vv, i) => !s.buildings[i] && vv.adj.every((a) => !s.buildings[a]) && !vv.edges.some((e) => s.roads[e] === 0));
    expect(validate(s, { type: 'placeSettlement', vertex: unconnected })).toBe('Illegal settlement spot');
  });
});

describe('robber', () => {
  it('requires discarding half (rounded down) above 7 cards, then moving and stealing', () => {
    const s = fastSetup();
    s.players.forEach((p) => (p.resources = emptyRes()));
    s.players[1].resources = resOf({ wood: 3, brick: 3, ore: 3 }); // 9 → discard 4
    s.players[2].resources = resOf({ wheat: 7 });                  // 7 → none
    s.players[3].resources = resOf({ sheep: 8 });                  // 8 → discard 4
    applyAction(s, { type: 'rollDice', forced: [3, 4] });
    expect(s.phase).toBe('discard');
    expect(s.pendingDiscards).toEqual([0, 4, 0, 4]);
    expect(validate(s, { type: 'discard', player: 1, cards: resOf({ wood: 3 }) })).toMatch(/exactly 4/);
    expect(validate(s, { type: 'discard', player: 2, cards: resOf({ wheat: 1 }) })).toBe('Nothing to discard');
    applyAction(s, { type: 'discard', player: 1, cards: resOf({ wood: 3, ore: 1 }) });
    expect(s.phase).toBe('discard');
    applyAction(s, { type: 'discard', player: 3, cards: resOf({ sheep: 4 }) });
    expect(s.phase).toBe('robber');
    expect(totalRes(s.players[1].resources)).toBe(5);
    expect(validate(s, { type: 'moveRobber', hex: s.robberHex })).toMatch(/different/);
    // Move onto a hex with an opponent who has cards.
    const target = GRAPH.hexes.findIndex((h, i) => i !== s.robberHex && h.vertices.some((v) => s.buildings[v] && s.buildings[v]!.player !== 0 && totalRes(s.players[s.buildings[v]!.player].resources) > 0));
    applyAction(s, { type: 'moveRobber', hex: target });
    expect(s.phase).toBe('steal');
    expect(s.stealCandidates.length).toBeGreaterThan(0);
    const victim = s.stealCandidates[0];
    const before = totalRes(s.players[victim].resources);
    applyAction(s, { type: 'steal', victim });
    expect(totalRes(s.players[victim].resources)).toBe(before - 1);
    expect(totalRes(s.players[0].resources)).toBe(1);
    expect(s.phase).toBe('main');
  });
  it('blocks production on the robber hex', () => {
    const s = fastSetup();
    s.players.forEach((p) => (p.resources = emptyRes()));
    const hex = GRAPH.hexes.findIndex((h, i) => s.hexes[i].number !== null && h.vertices.some((v) => s.buildings[v]));
    s.robberHex = hex;
    const n = s.hexes[hex].number!;
    // Clear other hexes with the same number to isolate the effect.
    s.hexes.forEach((h, i) => { if (i !== hex && h.number === n) h.number = null; });
    applyAction(s, { type: 'rollDice', forced: n <= 6 ? [1, n - 1] : [6, n - 6] });
    expect(s.players.reduce((a, p) => a + totalRes(p.resources), 0)).toBe(0);
  });
});

describe('longest road', () => {
  it('counts loops and forks exactly', () => {
    const s = createGame(1, PLAYERS);
    // A full hex ring = 6-edge loop.
    GRAPH.hexes[9].edges.forEach((e) => (s.roads[e] = 0));
    expect(longestRoadFor(s, 0)).toBe(6);
    // Add a spur from a ring vertex: the trail can go around the loop and out the spur.
    const ringV = GRAPH.hexes[9].vertices[0];
    const spur = GRAPH.vertices[ringV].edges.find((e) => !GRAPH.hexes[9].edges.includes(e))!;
    s.roads[spur] = 0;
    expect(longestRoadFor(s, 0)).toBe(7);
  });
  it('a fork counts only the longest branch pair', () => {
    const s = createGame(1, PLAYERS);
    const center = GRAPH.vertices.findIndex((v) => v.adj.length === 3 && v.hexes.length === 3);
    // three branches of length 2, 2 and 1 from a degree-3 vertex
    const branch = (first: number, len: number) => {
      let prev = center, cur = first;
      s.roads[edgeBetween(prev, cur)] = 0;
      for (let i = 1; i < len; i++) {
        const nxt = GRAPH.vertices[cur].adj.find((w) => w !== prev && s.roads[edgeBetween(cur, w)] === -1)!;
        s.roads[edgeBetween(cur, nxt)] = 0;
        prev = cur; cur = nxt;
      }
    };
    const [a, b, c] = GRAPH.vertices[center].adj;
    branch(a, 2); branch(b, 2); branch(c, 1);
    expect(longestRoadFor(s, 0)).toBe(4);
  });
  it('is split by an opponent settlement and the award is recalculated', () => {
    const s = fastSetup(5);
    const path = freePath(s, 6);
    path.edges.forEach((e) => (s.roads[e] = 1));
    s.players[1].roadsLeft -= 6;
    // trigger recalculation via a legal road placement by player 1
    s.current = 1;
    s.phase = 'main';
    s.dice = [1, 2];
    s.players[1].resources = resOf({ wood: 1, brick: 1 });
    const extend = legalRoads(s, 1).find((e) => !path.edges.includes(e) && GRAPH.edges[e].v.includes(path.vertices[0]))
      ?? legalRoads(s, 1)[0];
    applyAction(s, { type: 'placeRoad', edge: extend });
    expect(s.longestRoadOwner).toBe(1);
    expect(s.players[1].longestRoad).toBeGreaterThanOrEqual(6);
    // Player 2 gets a road touching the middle vertex and builds a settlement there.
    const mid = path.vertices[3];
    const side = GRAPH.vertices[mid].edges.find((e) => s.roads[e] === -1)!;
    s.roads[side] = 2;
    s.current = 2;
    s.players[2].resources = resOf({ wood: 1, brick: 1, sheep: 1, wheat: 1 });
    applyAction(s, { type: 'placeSettlement', vertex: mid });
    expect(s.players[1].longestRoad).toBeLessThan(5);
    expect(s.longestRoadOwner).toBeNull();
  });
});

describe('development cards', () => {
  function withCard(type: 'knight' | 'yearOfPlenty' | 'monopoly' | 'roadBuilding' | 'vp') {
    const s = fastSetup();
    applyAction(s, { type: 'rollDice', forced: [2, 2] });
    s.players[0].resources = resOf({ sheep: 2, wheat: 2, ore: 2 });
    s.devDeck.push(type);
    applyAction(s, { type: 'buyDev' });
    return s;
  }
  it('cannot play a card on the turn it was bought', () => {
    const s = withCard('knight');
    expect(validate(s, { type: 'playKnight' })).toBe('Cannot play a knight');
    s.turn++; // simulate a later turn of the same player
    expect(validate(s, { type: 'playKnight' })).toBeNull();
  });
  it('allows at most one non-VP card per turn', () => {
    const s = withCard('yearOfPlenty');
    s.players[0].devCards.push({ type: 'monopoly', boughtTurn: 0 });
    s.turn++;
    applyAction(s, { type: 'playYearOfPlenty', resources: ['ore', 'wheat'] });
    expect(validate(s, { type: 'playMonopoly', resource: 'ore' })).toBe('Cannot play Monopoly');
    applyAction(s, { type: 'endTurn' });
    expect(s.playedDevThisTurn).toBe(false);
  });
  it('counts VP cards toward victory but hides them publicly', () => {
    const s = withCard('vp');
    expect(victoryPoints(s, 0, true) - victoryPoints(s, 0, false)).toBe(1);
  });
  it('knights award Largest Army at 3', () => {
    const s = fastSetup();
    s.players[0].knightsPlayed = 2;
    s.players[0].devCards.push({ type: 'knight', boughtTurn: 0 });
    applyAction(s, { type: 'playKnight' });
    expect(s.largestArmyOwner).toBe(0);
    expect(s.phase).toBe('robber');
    expect(s.robberReturn).toBe('preRoll');
  });
});

describe('caps, trading and building', () => {
  it('enforces piece caps', () => {
    const s = fastSetup();
    applyAction(s, { type: 'rollDice', forced: [2, 2] });
    s.players[0].resources = resOf({ wood: 9, brick: 9, wheat: 9, ore: 9, sheep: 9 });
    s.players[0].roadsLeft = 0;
    expect(legalRoads(s, 0)).toEqual([]);
    s.players[0].citiesLeft = 0;
    expect(legalCities(s, 0)).toEqual([]);
    s.players[0].settlementsLeft = 0;
    expect(legalSettlements(s, 0)).toEqual([]);
  });
  it('city upgrades return the settlement piece and add a VP', () => {
    const s = fastSetup();
    applyAction(s, { type: 'rollDice', forced: [2, 2] });
    s.players[0].resources = resOf({ wheat: 2, ore: 3 });
    const v = legalCities(s, 0)[0];
    const vp = victoryPoints(s, 0);
    applyAction(s, { type: 'buildCity', vertex: v });
    expect(victoryPoints(s, 0)).toBe(vp + 1);
    expect(s.players[0].settlementsLeft).toBe(4);
    expect(s.players[0].citiesLeft).toBe(3);
  });
  it('uses 4:1 by default and port ratios when owned', () => {
    const s = fastSetup();
    const port = s.ports.find((p) => p.type !== 'generic')!;
    const r = port.type as 'wood';
    expect(tradeRatio(s, 0, r)).toBeGreaterThanOrEqual(2);
    s.buildings[port.vertices[0]] = { player: 0, city: false };
    expect(tradeRatio(s, 0, r)).toBe(2);
  });
  it('roads must connect and cannot pass through opponent buildings', () => {
    const s = fastSetup();
    applyAction(s, { type: 'rollDice', forced: [2, 2] });
    for (const e of legalRoads(s, 0)) expect(canPlaceRoad(s, 0, e)).toBe(true);
    const far = GRAPH.edges.findIndex((ed, i) => s.roads[i] === -1 && ed.v.every((v) => !s.buildings[v] && GRAPH.vertices[v].edges.every((x) => s.roads[x] !== 0)));
    expect(canPlaceRoad(s, 0, far)).toBe(false);
  });
});
