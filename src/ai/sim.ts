import { actingPlayer, applyAction, createGame, validate, victoryPoints, type GameConfig, type GameState } from '../engine';
import { PERSONALITIES, decide, evaluateTrade, freshMemory, seedBotNoise, type Personality } from './bot';

export interface SimResult { seed: number; winner: number | null; turns: number; actions: number; vps: number[]; trades: number; state: GameState }

/** Plays a complete all-bot game headlessly. Every action passes through the engine's validator. */
export function simulateGame(seed: number, maxTurns = 600, config: Partial<GameConfig> = {}, players = 4): SimResult {
  seedBotNoise(seed);
  const order = [0, 1, 2, 3, 4, 0];
  const pers: Personality[] = Array.from({ length: players }, (_, i) => PERSONALITIES[order[i] ?? i % PERSONALITIES.length]);
  if (players === 4) pers[3] = PERSONALITIES[0];
  const s = createGame(seed, pers.map((p, i) => ({ name: `${p.name}${i}`, isHuman: false })), config);
  const mem = pers.map(() => freshMemory());
  let actions = 0, trades = 0;
  while (s.phase !== 'gameOver' && s.turn < maxTurns) {
    const p = actingPlayer(s);
    const d = decide(s, p, pers[p], mem[p]);
    if (d.kind === 'propose') {
      const v = evaluateTrade(s, d.partner, pers[d.partner], p, d.get, d.give);
      if (v.accept) {
        const a = { type: 'playerTrade' as const, partner: d.partner, give: d.give, get: d.get };
        if (!validate(s, a)) { applyAction(s, a); trades++; }
      }
      continue;
    }
    try {
      applyAction(s, d.action); // throws on any illegal move
    } catch (e) {
      throw new Error(`seed ${seed} turn ${s.turn} phase ${s.phase} p${p}: ${(e as Error).message}`);
    }
    actions++;
    if (actions > 300000) throw new Error('runaway game');
  }
  return { seed, winner: s.winner, turns: s.turn, actions, trades, vps: s.players.map((_, i) => victoryPoints(s, i)), state: s };
}
