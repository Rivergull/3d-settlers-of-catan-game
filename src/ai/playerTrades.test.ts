import { describe, expect, it } from 'vitest';
import {
  actingPlayer, applyAction, createGame, legalRoads, legalSettlements, legalShips, playerTradesOn, validate,
  type GameConfig, type GameState,
} from '../engine';
import { loadMatch, saveMatch, type KV } from '../save';
import { PERSONALITIES, decide, freshMemory, seedBotNoise } from './bot';
import { simulateGame } from './sim';

const OFF: Partial<GameConfig> = { allowPlayerTrading: false };

/** Bots in every seat for `turns` turns; counts proposals made, player trades done and bank trades. */
function run(seed: number, turns: number, config: Partial<GameConfig>, players = 4) {
  seedBotNoise(seed);
  const pers = Array.from({ length: players }, (_, i) => PERSONALITIES[i % PERSONALITIES.length]);
  const s = createGame(seed, pers.map((p, i) => ({ name: `${p.name}${i}`, isHuman: i === 0 })), config);
  const mem = pers.map(() => freshMemory());
  let proposals = 0, playerTrades = 0, bankTrades = 0, guard = 0;
  while (s.phase !== 'gameOver' && s.turn < turns && guard++ < 200000) {
    const p = actingPlayer(s);
    const d = decide(s, p, pers[p], mem[p]);
    if (d.kind === 'propose') { proposals++; continue; }
    if (d.action.type === 'playerTrade') playerTrades++;
    if (d.action.type === 'bankTrade') bankTrades++;
    applyAction(s, d.action);
  }
  return { s, proposals, playerTrades, bankTrades };
}

const tradeOf = (s: GameState) => {
  const p = s.current, partner = (p + 1) % s.players.length;
  s.players[p].resources.wood = 1;
  s.players[partner].resources.ore = 1;
  return { type: 'playerTrade' as const, partner, give: { wood: 1 }, get: { ore: 1 } };
};

describe('allowPlayerTrading match rule', () => {
  it('defaults to on, and bots trade with each other then', () => {
    expect(playerTradesOn(createGame(1, [{ name: 'a', isHuman: true }, { name: 'b', isHuman: false }, { name: 'c', isHuman: false }]))).toBe(true);
    const total = [1, 2, 3].reduce((n, seed) => n + simulateGame(seed, 600, {}).trades, 0);
    expect(total).toBeGreaterThan(0);
  });

  it('when off, the engine rejects player-to-player trades but bank trades still work', () => {
    const r = simulateGame(4, 40, OFF);
    const s = r.state;
    s.phase = 'main';
    const trade = tradeOf(s);
    expect(validate(s, trade as never)).toBe('Player trading is disabled for this match');
    expect(() => applyAction(s, trade as never)).toThrow();
    const p = s.current;
    s.players[p].resources.brick = 4;
    expect(validate(s, { type: 'bankTrade', give: 'brick', get: 'wheat' })).toBeNull();
    // the rule belongs to the match: flipping this state's config is the only way to change it
    s.config.allowPlayerTrading = true;
    expect(validate(s, trade as never)).toBeNull();
  });

  it('when off, bots never propose (to rivals or the human) across simulated turns, in every mode', () => {
    const modes: [Partial<GameConfig>, number][] = [
      [{}, 4], [{}, 6], [{ tides: 'horizons' }, 4], [{ keeps: true }, 4], [{ tides: 'four', keeps: true }, 5],
    ];
    for (const [cfg, n] of modes) {
      for (const seed of [1, 2]) {
        const off = run(seed, 60, { ...cfg, ...OFF }, n);
        expect(off.proposals, JSON.stringify(cfg)).toBe(0);
        expect(off.playerTrades).toBe(0);
        expect(off.s.log.some((l) => / trades with /.test(l))).toBe(false);
      }
    }
    // the same harness does see proposals when the rule is on, and bank trades in both
    const on = [1, 2, 3].map((seed) => run(seed, 60, {}));
    expect(on.reduce((a, r) => a + r.proposals, 0)).toBeGreaterThan(0);
    const offBank = [1, 2, 3].reduce((a, seed) => a + run(seed, 60, OFF).bankTrades, 0);
    expect(offBank).toBeGreaterThan(0);
  });

  it('full games still finish with zero player trades', () => {
    for (const seed of [1, 2, 3]) {
      const r = simulateGame(seed, 600, OFF);
      expect(r.trades).toBe(0);
      expect(r.winner).not.toBeNull();
    }
  });

  it('Commercial Harbour swaps with the supply instead of rivals when trading is off', () => {
    const P = Array.from({ length: 4 }, (_, i) => ({ name: `P${i}`, isHuman: false }));
    const s = createGame(8, P, { keeps: true, ...OFF });
    while (s.phase === 'setupSettlement' || s.phase === 'setupRoad') {
      if (s.phase === 'setupSettlement') applyAction(s, { type: 'placeSettlement', vertex: legalSettlements(s, s.current, true)[0] });
      else { const r = legalRoads(s, s.current); applyAction(s, r.length ? { type: 'placeRoad', edge: r[0] } : { type: 'placeShip', edge: legalShips(s, s.current)[0] }); }
    }
    applyAction(s, { type: 'rollDice', forced: [6, 6], event: 'trade' });
    const p = s.current;
    s.keeps!.progress[p] = ['commercialHarbor'];
    s.players.forEach((pl, i) => { pl.resources.paper = i === p ? 0 : 2; });
    s.players[p].resources.wheat = 5;
    const rivals = s.players.map((pl) => ({ ...pl.resources }));
    const before = { ...s.players[p].resources };
    applyAction(s, { type: 'playProgress', card: 'commercialHarbor', params: {} } as never);
    s.players.forEach((pl, i) => { if (i !== p) expect(pl.resources).toEqual(rivals[i]); });
    const me = s.players[p].resources;
    const com = me.paper + me.cloth + me.coin - (before.paper + before.cloth + before.coin);
    expect(com).toBe(3);
    const res = (r: typeof me) => r.wood + r.brick + r.sheep + r.wheat + r.ore;
    expect(res(me)).toBe(res(before) - 3);
  });

  it('is saved with the match and restored by a reload', () => {
    const mem = new Map<string, string>();
    const kv: KV = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
    const { s } = run(3, 12, OFF);
    saveMatch(3, s, kv);
    const back = loadMatch(kv)!;
    expect(back.seed).toBe(3);
    expect(back.state.config.allowPlayerTrading).toBe(false);
    expect(back.state).toEqual(JSON.parse(JSON.stringify(s)));
    back.state.phase = 'main';
    expect(validate(back.state, tradeOf(back.state) as never)).toBe('Player trading is disabled for this match');
    // a restored state keeps playing to the end with bots
    seedBotNoise(3);
    const st = back.state;
    const pers = st.players.map((_, i) => PERSONALITIES[i % PERSONALITIES.length]);
    const m = pers.map(() => freshMemory());
    st.phase = s.phase;
    let g = 0;
    while (st.phase !== 'gameOver' && g++ < 200000) { const q = actingPlayer(st); const d = decide(st, q, pers[q], m[q]); if (d.kind === 'action') applyAction(st, d.action); }
    expect(st.winner).not.toBeNull();
    // finished matches are not offered for resume
    saveMatch(3, st, kv);
    expect(loadMatch(kv)).toBeNull();
  });
});
