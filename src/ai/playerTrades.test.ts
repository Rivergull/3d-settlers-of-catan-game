import { describe, expect, it } from 'vitest';
import { validate } from '../engine';
import { simulateGame } from './sim';

describe('trading between players can be turned off', () => {
  it('bots trade with each other when it is on', () => {
    const total = [1, 2, 3].reduce((n, seed) => n + simulateGame(seed, 600, { playerTrades: true }).trades, 0);
    expect(total).toBeGreaterThan(0);
  });

  it('with it off, full games finish with zero player trades and the engine refuses them', () => {
    for (const seed of [1, 2, 3]) {
      const r = simulateGame(seed, 600, { playerTrades: false });
      expect(r.trades).toBe(0);
      expect(r.winner).not.toBeNull();
      expect(r.state.log.some((l) => / trades with /.test(l))).toBe(false);
    }
    const r = simulateGame(4, 40, { playerTrades: false });
    const s = r.state;
    s.phase = 'main';
    const p = s.current, partner = (p + 1) % s.players.length;
    s.players[p].resources.wood = 1;
    s.players[partner].resources.ore = 1;
    const trade = { type: 'playerTrade' as const, partner, give: { wood: 1 }, get: { ore: 1 } };
    expect(validate(s, trade as never)).toBe('Trading between players is turned off');
    s.config.playerTrades = true;
    expect(validate(s, trade as never)).toBeNull();
  });
});
