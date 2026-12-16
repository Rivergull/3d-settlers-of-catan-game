import { describe, expect, it } from 'vitest';
import { graphOf } from './graph';
import { hasAdjacentRed } from './maps';
import { applyAction, createGame, legalRoads, legalSettlements, pairedPartner, setupOrderFor } from './game';
import type { GameState } from './types';

const six = Array.from({ length: 6 }, (_, i) => ({ name: `P${i}`, isHuman: i === 0 }));

function setupDone(s: GameState) {
  while (s.phase === 'setupSettlement' || s.phase === 'setupRoad') {
    if (s.phase === 'setupSettlement') applyAction(s, { type: 'placeSettlement', vertex: legalSettlements(s, s.current, true)[0] });
    else applyAction(s, { type: 'placeRoad', edge: legalRoads(s, s.current)[0] });
  }
}

describe('Grand Table (5–6 players)', () => {
  it('builds a 30-hex board with 2 deserts, 28 tokens, 11 ports and no adjacent 6/8', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const s = createGame(seed, six);
      expect(s.hexes.length).toBe(30);
      expect(s.hexes.filter((h) => h.terrain === 'desert').length).toBe(2);
      expect(s.hexes.filter((h) => h.number !== null).length).toBe(28);
      expect(s.ports.length).toBe(11);
      expect(hasAdjacentRed(graphOf(s), s.hexes)).toBe(false);
      const ports = new Set(s.ports.flatMap((p) => p.vertices));
      expect(ports.size).toBe(22); // no two ports share a corner
    }
  });

  it('has a 34-card dev deck, a 24-card bank and a 12-step snake setup', () => {
    const s = createGame(3, six);
    expect(s.devDeck.length).toBe(34);
    expect(s.devDeck.filter((c) => c === 'knight').length).toBe(20);
    expect(s.bank.wood).toBe(24);
    expect(s.setupOrder).toEqual(setupOrderFor(6));
    expect(s.setupOrder.length).toBe(12);
  });

  it('runs a paired turn: P2 is three seats on, may bank trade but not trade with players or roll', () => {
    const s = createGame(5, six, { turnRule: 'paired' });
    setupDone(s);
    expect(s.current).toBe(0);
    applyAction(s, { type: 'rollDice', forced: [3, 3] });
    if (s.phase !== 'main') return; // a 7 would need discards; forced 6 avoids it
    applyAction(s, { type: 'endTurn' });
    expect(s.phase).toBe('special');
    expect(s.current).toBe(pairedPartner(s, 0));
    expect(s.current).toBe(3);
    s.players[3].resources.wood = 4;
    expect(applyAction(s, { type: 'bankTrade', give: 'wood', get: 'ore' })).toBeTruthy();
    s.players[3].resources.brick = 1;
    expect(() => applyAction(s, { type: 'playerTrade', partner: 1, give: { ...s.players[3].resources, wood: 0, brick: 1, ore: 0 }, get: { ...s.players[1].resources } })).toThrow();
    expect(() => applyAction(s, { type: 'rollDice' })).toThrow();
    applyAction(s, { type: 'endTurn' });
    expect(s.current).toBe(1);
    expect(s.phase).toBe('preRoll');
  });

  it('special build phase lets every other player build in order', () => {
    const s = createGame(8, six, { turnRule: 'sbp' });
    setupDone(s);
    applyAction(s, { type: 'rollDice', forced: [4, 4] });
    applyAction(s, { type: 'endTurn' });
    const seen: number[] = [];
    while (s.phase === 'special') {
      seen.push(s.current);
      s.players[s.current].resources.wood = 4;
      expect(() => applyAction(s, { type: 'bankTrade', give: 'wood', get: 'ore' })).toThrow();
      applyAction(s, { type: 'endTurn' });
    }
    expect(seen).toEqual([1, 2, 3, 4, 5]);
    expect(s.current).toBe(1);
  });
});
