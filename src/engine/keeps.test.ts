import { describe, expect, it } from 'vitest';
import { graphOf } from './graph';
import {
  actingPlayer, applyAction, createGame, handLimit, legalRoads, legalSettlements, legalShips, tradeRatio, validate, victoryPoints,
} from './game';
import * as K from './keeps';
import { emptyRes, resOf, type GameState } from './types';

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
/** Roll a quiet number (no 7) with the given event face and land in main. */
function roll(s: GameState, event: 'ship' | 'trade' | 'politics' | 'science' = 'trade', dice: [number, number] = [6, 6]) {
  applyAction(s, { type: 'rollDice', forced: dice, event });
  while (s.phase === 'goldPick') {
    const p = actingPlayer(s);
    applyAction(s, { type: 'goldPick', player: p, cards: resOf({ wood: s.pendingGold[p] }) });
  }
}
function game(seed = 5, cfg = {}) {
  const s = createGame(seed, P, { keeps: true, ...cfg });
  setup(s);
  return s;
}

describe('Keeps & Knights', () => {
  it('sets up with a city, commodities in the bank, no dev deck, and the robber offshore', () => {
    const s = game();
    expect(s.vpTarget).toBe(13);
    expect(createGame(1, P, { keeps: true, tides: 'horizons' }).vpTarget).toBe(15);
    expect(s.devDeck.length).toBe(0);
    expect(s.robberHex).toBe(-1);
    for (let p = 0; p < 4; p++) expect(K.cityCount(s, p)).toBe(1);
    expect(s.bank.paper + s.players.reduce((a, pl) => a + pl.resources.paper, 0)).toBe(12);
    expect(s.keeps!.decks.map((d) => d.length).reduce((a, b) => a + b)).toBe(47);
    expect(validate(s, { type: 'buyDev' })).not.toBeNull();
  });

  it('advances the barbarians on ship faces and sacks the weakest city when undefended', () => {
    const s = game();
    s.keeps!.barbarian = 6;
    const before = s.players.map((_, p) => K.cityCount(s, p));
    roll(s, 'ship');
    expect(s.keeps!.barbarian).toBe(0);
    expect(s.keeps!.attacks).toBe(1);
    // nobody had knights: everyone with an unprotected city loses one
    s.players.forEach((_, p) => expect(K.cityCount(s, p)).toBe(before[p] - 1));
    expect(s.robberHex).toBeGreaterThanOrEqual(0);
  });

  it('names a single strongest defender when the attack is repelled', () => {
    const s = game();
    const k = s.keeps!;
    const p = 2;
    const spots = K.legalKnightSpots(s, p);
    k.knights[spots[0]] = { player: p, level: 3, active: true, activatedTurn: 0, promotedTurn: 0 };
    k.knights[spots[1]] = { player: p, level: 2, active: true, activatedTurn: 0, promotedTurn: 0 };
    k.barbarian = 6;
    const vp = victoryPoints(s, p);
    roll(s, 'ship');
    expect(k.defender[p]).toBe(1);
    expect(victoryPoints(s, p)).toBe(vp + 1);
    expect(k.knights.filter(Boolean).every((x) => !x!.active)).toBe(true);
  });

  it('hires, activates, promotes and moves knights; knights block rival roads and displace weaker knights', () => {
    const s = game(9);
    roll(s);
    const p = s.current;
    const pl = s.players[p];
    pl.resources = { ...emptyRes(), sheep: 6, ore: 6, wheat: 3, wood: 4, brick: 4 };
    // lengthen the road so the knight has room to ride
    for (let i = 0; i < 2; i++) applyAction(s, { type: 'placeRoad', edge: legalRoads(s, p)[0] });
    const v = K.legalKnightSpots(s, p)[0];
    applyAction(s, { type: 'hireKnight', vertex: v });
    expect(s.keeps!.knights[v]).toMatchObject({ player: p, level: 1, active: false });
    expect(validate(s, { type: 'promoteKnight', vertex: v })).not.toBeNull(); // not on the turn it was raised
    applyAction(s, { type: 'activateKnight', vertex: v });
    expect(validate(s, { type: 'moveKnight', from: v, to: K.legalKnightSpots(s, p).find((x) => x !== v) ?? v })).not.toBeNull();
    // settlements cannot be placed on a knight
    expect(legalSettlements(s, p).includes(v)).toBe(false);
    // next own turn: promote, then move
    for (let i = 0; i < 4; i++) { applyAction(s, { type: 'endTurn' }); roll(s); }
    expect(s.current).toBe(p);
    applyAction(s, { type: 'promoteKnight', vertex: v });
    expect(s.keeps!.knights[v]!.level).toBe(2);
    expect(validate(s, { type: 'promoteKnight', vertex: v })).not.toBeNull(); // Mighty needs Politics 3 (and once a turn)
    const moves = K.knightMoves(s, p, v);
    expect(moves.length).toBeGreaterThan(0);
    // put a weaker rival knight there: moving onto it displaces it
    const rival = (p + 1) % 4;
    const to = moves[0];
    s.keeps!.knights[to] = { player: rival, level: 1, active: false, activatedTurn: 0, promotedTurn: 0 };
    expect(K.blocksRoute(s, to, p)).toBe(true);
    expect(K.knightMoves(s, p, v)).toContain(to);
    applyAction(s, { type: 'moveKnight', from: v, to });
    expect(s.keeps!.knights[to]!.player).toBe(p);
    expect(s.keeps!.knights[to]!.active).toBe(false);
    // the rival had no road there, so their knight was removed outright
    expect(s.phase).toBe('main');
    expect(K.knightCount(s, rival)).toBe(0);
  });

  it('improves cities with commodities, grants level-3 abilities and the metropolis', () => {
    const s = game(13);
    roll(s);
    const p = s.current;
    const pl = s.players[p];
    pl.resources = { ...emptyRes(), cloth: 15, coin: 3, paper: 6 };
    expect(validate(s, { type: 'improve', track: 0 })).toBeNull();
    applyAction(s, { type: 'improve', track: 0 });
    applyAction(s, { type: 'improve', track: 0 });
    expect(tradeRatio(s, p, 'cloth')).toBe(4);
    applyAction(s, { type: 'improve', track: 0 });
    expect(tradeRatio(s, p, 'cloth')).toBe(2);
    expect(tradeRatio(s, p, 'coin')).toBe(2);
    const vp = victoryPoints(s, p);
    applyAction(s, { type: 'improve', track: 0 });
    expect(K.metropolisOwner(s, 0)).toBe(p);
    expect(victoryPoints(s, p)).toBe(vp + 2);
    expect(pl.resources.cloth).toBe(15 - 1 - 2 - 3 - 4);
    // a metropolis city cannot be sacked
    s.keeps!.barbarian = 6;
    const cities = K.cityCount(s, p);
    applyAction(s, { type: 'endTurn' });
    roll(s, 'ship');
    expect(K.cityCount(s, p)).toBe(cities);
  });

  it('draws progress cards when the red die is at most level + 1, holding at most 4', () => {
    const s = game(17);
    const p = s.current;
    s.keeps!.improvements[p][2] = 2;
    s.keeps!.decks[2] = ['mining', 'irrigation', 'smith', 'inventor', 'alchemist', 'mining'];
    roll(s, 'science', [3, 4]); // red 4 > 3
    expect(s.keeps!.progress[p].length).toBe(0);
    applyAction(s, { type: 'endTurn' });
    roll(s, 'science', [5, 3]);
    expect(s.keeps!.progress[p]).toEqual(['mining']);
    s.keeps!.progress[p] = ['smith', 'smith', 'smith', 'smith'];
    applyAction(s, { type: 'endTurn' });
    roll(s, 'science', [5, 1]);
    expect(s.keeps!.progress[p].length).toBe(4);
  });

  it('reveals VP progress cards at once and resolves progress plays', () => {
    const s = game(19);
    const p = s.current;
    s.keeps!.improvements[p][1] = 1;
    s.keeps!.decks[1] = ['constitution'];
    const vp = victoryPoints(s, p);
    roll(s, 'politics', [5, 1]);
    expect(victoryPoints(s, p)).toBe(vp + 1);
    expect(s.keeps!.progress[p].length).toBe(0);
    // resource monopoly
    s.keeps!.progress[p] = ['resourceMonopoly', 'merchantFleet', 'alchemist'];
    s.players.forEach((pl, i) => { if (i !== p) pl.resources.ore = 3; });
    s.players[p].resources.ore = 0;
    applyAction(s, { type: 'playProgress', card: 'resourceMonopoly', params: { resource: 'ore' } });
    expect(s.players[p].resources.ore).toBe(6);
    applyAction(s, { type: 'playProgress', card: 'merchantFleet', params: { resource: 'ore' } });
    expect(tradeRatio(s, p, 'ore')).toBe(2);
    expect(validate(s, { type: 'playProgress', card: 'alchemist', params: { dice: [3, 3] } })).not.toBeNull(); // only before rolling
    for (let i = 0; i < 4; i++) { applyAction(s, { type: 'endTurn' }); if (s.current !== p) roll(s); }
    expect(tradeRatio(s, p, 'ore')).toBe(4);
    applyAction(s, { type: 'playProgress', card: 'alchemist', params: { dice: [2, 3] } });
    applyAction(s, { type: 'rollDice' });
    expect(s.dice).toEqual([2, 3]);
  });

  it('walls raise the hand limit; the aqueduct pays on empty rolls', () => {
    const s = game(23);
    roll(s);
    const p = s.current;
    s.players[p].resources = { ...emptyRes(), brick: 4 };
    const v = K.legalWalls(s, p)[0];
    applyAction(s, { type: 'buildWall', vertex: v });
    expect(handLimit(s, p)).toBe(9);
    s.keeps!.improvements[p][2] = 3;
    // find a total that pays nobody's settlement for player p
    const g = graphOf(s);
    const mine = new Set<number>();
    s.buildings.forEach((b, u) => { if (b?.player === p) g.vertices[u].hexes.forEach((h) => { if (s.hexes[h].number) mine.add(s.hexes[h].number!); }); });
    const quiet = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12].find((n) => !mine.has(n))!;
    applyAction(s, { type: 'endTurn' });
    applyAction(s, { type: 'rollDice', forced: [quiet - Math.min(6, quiet - 1), Math.min(6, quiet - 1)], event: 'ship' });
    expect(s.phase).toBe('goldPick');
    expect(actingPlayer(s)).toBe(p);
  });
});
