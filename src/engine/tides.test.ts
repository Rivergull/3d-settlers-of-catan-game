import { describe, expect, it } from 'vitest';
import { graphOf } from './graph';
import {
  applyAction, canPlaceShip, createGame, legalRoads, legalSettlements, legalShips, movableShips, shipEdge, victoryPoints,
} from './game';
import { longestRoadFor } from './longestRoad';
import { emptyRes, type GameState } from './types';

const P = Array.from({ length: 4 }, (_, i) => ({ name: `P${i}`, isHuman: false }));
function setup(s: GameState) {
  while (s.phase === 'setupSettlement' || s.phase === 'setupRoad') {
    if (s.phase === 'setupSettlement') applyAction(s, { type: 'placeSettlement', vertex: legalSettlements(s, s.current, true)[0] });
    else {
      const r = legalRoads(s, s.current);
      applyAction(s, r.length ? { type: 'placeRoad', edge: r[0] } : { type: 'placeShip', edge: legalShips(s, s.current)[0] });
    }
  }
}

describe('Tides & Isles', () => {
  it('generates all three scenarios for 4 and 6 players with VP targets 14/13/12', () => {
    for (const [sc, vp] of [['horizons', 14], ['four', 13], ['mist', 12]] as const) for (const n of [4, 6]) {
      const s = createGame(11, Array.from({ length: n }, (_, i) => ({ name: `${i}`, isHuman: false })), { tides: sc });
      expect(s.vpTarget).toBe(vp);
      expect(s.hexes[s.pirateHex].terrain).toBe('sea');
      expect(s.players[0].shipsLeft).toBe(15);
      expect(legalSettlements(s, 0, true).length).toBeGreaterThan(20);
      if (sc === 'horizons') expect(s.hexes.filter((h) => h.terrain === 'gold').length).toBeGreaterThanOrEqual(2);
      if (sc === 'mist') expect(s.hexes.some((h) => h.hidden)).toBe(true);
    }
  });

  it('never places ships between two land hexes, and connects routes only through own buildings', () => {
    const s = createGame(21, P, { tides: 'horizons' });
    setup(s);
    const g = graphOf(s);
    for (let p = 0; p < 4; p++) for (const e of legalShips(s, p)) {
      expect(shipEdge(s, e)).toBe(true);
      expect(g.edges[e].hexes.filter((h) => s.hexes[h].terrain !== 'sea').length).toBeLessThan(2);
    }
    // a ship cannot hang off the end of a road (no building at the junction)
    const p = 0;
    const roadEnd = s.roads.findIndex((o) => o === p);
    const [a, b] = g.edges[roadEnd].v;
    const tip = s.buildings[a]?.player === p ? b : a;
    for (const e of g.vertices[tip].edges) if (e !== roadEnd && s.ships[e] === -1 && !s.buildings[tip]) {
      const viaShip = g.edges[e].v.some((v) => v !== tip && (s.buildings[v]?.player === p || g.vertices[v].edges.some((x) => s.ships[x] === p)));
      if (!viaShip) expect(canPlaceShip(s, p, e)).toBe(false);
    }
  });

  it('moves an open ship once per turn but not one built this turn', () => {
    const s = createGame(31, P, { tides: 'horizons' });
    setup(s);
    applyAction(s, { type: 'rollDice', forced: [4, 4] });
    while (s.phase !== 'main') applyAction(s, { type: 'endTurn' });
    const p = s.current;
    s.players[p].resources = { ...emptyRes(), wood: 5, sheep: 5 };
    const e = legalShips(s, p)[0];
    applyAction(s, { type: 'placeShip', edge: e });
    expect(movableShips(s, p)).not.toContain(e);
    applyAction(s, { type: 'endTurn' });
    // fast-forward to p's next turn
    let guard = 0;
    while (!(s.current === p && (s.phase as string) === 'preRoll') && guard++ < 50) {
      if ((s.phase as string) === 'preRoll') applyAction(s, { type: 'rollDice', forced: [3, 3] });
      else applyAction(s, { type: 'endTurn' });
    }
    applyAction(s, { type: 'rollDice', forced: [3, 3] });
    if (s.phase !== 'main') return;
    const mv = movableShips(s, p);
    expect(mv).toContain(e);
  });

  it('gold pays a choice and fog reveals pay a resource', () => {
    const s = createGame(41, P, { tides: 'mist' });
    setup(s);
    const g = graphOf(s);
    // place a ship next to a fog hex directly
    const fogEdge = g.edges.findIndex((ed, e) => ed.hexes.some((h) => s.hexes[h].hidden) && canPlaceShip({ ...s, phase: 'main' } as GameState, s.current, e));
    if (fogEdge >= 0) {
      applyAction(s, { type: 'rollDice', forced: [3, 3] });
      if (s.phase === 'main') {
        s.players[s.current].resources = { ...emptyRes(), wood: 2, sheep: 2 };
        const ev = applyAction(s, { type: 'placeShip', edge: fogEdge });
        expect(ev.some((x) => x.type === 'reveal')).toBe(true);
      }
    }
    // gold: force a production on a gold hex
    const s2 = createGame(42, P, { tides: 'horizons' });
    setup(s2);
    const gi = s2.hexes.findIndex((h) => h.terrain === 'gold');
    const v = graphOf(s2).hexes[gi].vertices[0];
    s2.buildings[v] = { player: 1, city: false };
    const n = s2.hexes[gi].number!;
    const a = Math.min(6, n - 1);
    applyAction(s2, { type: 'rollDice', forced: [a, n - a] });
    if (n !== 7) {
      expect(s2.phase).toBe('goldPick');
      expect(s2.pendingGold[1]).toBeGreaterThan(0);
      applyAction(s2, { type: 'goldPick', player: 1, cards: { ...emptyRes(), ore: s2.pendingGold[1] } });
    }
  });

  it('counts trade routes over roads + ships joined at own buildings', () => {
    const s = createGame(51, P, { tides: 'four' });
    setup(s);
    expect(longestRoadFor(s, 0)).toBeGreaterThanOrEqual(1);
    expect(victoryPoints(s, 0)).toBe(2);
  });
});
