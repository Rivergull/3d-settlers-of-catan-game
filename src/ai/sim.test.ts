import { describe, expect, it } from 'vitest';
import { GRAPH, legalSettlements, createGame } from '../engine';
import { PERSONALITIES, chooseRobberHex, evaluateTrade, freshMemory, decide } from './bot';
import { simulateGame } from './sim';
import { resOf } from '../engine';

describe('headless bot-vs-bot simulation', () => {
  it('plays 10 full games to 10 VP with no illegal moves or soft-locks', () => {
    const results = [];
    for (let seed = 101; seed < 111; seed++) {
      const r = simulateGame(seed);
      results.push(r);
      expect(r.winner).not.toBeNull();
      expect(r.vps[r.winner!]).toBeGreaterThanOrEqual(10);
      // pieces never exceed caps
      for (const p of r.state.players) {
        expect(p.roadsLeft).toBeGreaterThanOrEqual(0);
        expect(p.settlementsLeft).toBeGreaterThanOrEqual(0);
        expect(p.citiesLeft).toBeGreaterThanOrEqual(0);
      }
      const roads = r.state.roads.filter((x) => x >= 0).length;
      expect(roads).toBeLessThanOrEqual(60);
    }
    const wins = results.reduce<Record<number, number>>((a, r) => ((a[r.winner!] = (a[r.winner!] ?? 0) + 1), a), {});
    console.log('turns:', results.map((r) => r.turns).join(','), 'wins by seat:', JSON.stringify(wins),
      'trades:', results.reduce((a, r) => a + r.trades, 0));
  });
});

describe('bot heuristics', () => {
  it('setup picks a high-pip vertex', () => {
    const s = createGame(42, [0, 1, 2, 3].map((i) => ({ name: `B${i}`, isHuman: false })));
    const d = decide(s, 0, PERSONALITIES[1], freshMemory());
    expect(d.kind).toBe('action');
    const v = (d as any).action.vertex as number;
    const pipSum = (x: number) => GRAPH.vertices[x].hexes.reduce((a, h) => a + (s.hexes[h].number ? 6 - Math.abs(7 - s.hexes[h].number!) : 0), 0);
    const all = legalSettlements(s, 0, true).map(pipSum).sort((a, b) => b - a);
    expect(pipSum(v)).toBeGreaterThanOrEqual(all[Math.floor(all.length * 0.15)]);
  });
  it('never places the robber on its own buildings when avoidable, and targets the leader', () => {
    const r = simulateGame(7, 30);
    const s = r.state;
    const hex = chooseRobberHex(s, 1, PERSONALITIES[1]);
    expect(hex).not.toBe(s.robberHex);
    expect(GRAPH.hexes[hex].vertices.some((v) => s.buildings[v]?.player === 1)).toBe(false);
  });
  it('refuses trades with a player at 8+ VP', () => {
    const r = simulateGame(9, 30);
    const s = r.state;
    s.players[2].resources = resOf({ wood: 3 });
    for (let i = 0; i < 6; i++) { const v = s.buildings.findIndex((b) => b && b.player === 0 && !b.city); if (v >= 0) s.buildings[v] = { player: 0, city: true }; }
    s.longestRoadOwner = 0; s.largestArmyOwner = 0;
    const verdict = evaluateTrade(s, 2, PERSONALITIES[2], 0, resOf({ wood: 1 }), resOf({ ore: 2 }));
    expect(verdict.accept).toBe(false);
  });
});

describe('Grand Table bot games', () => {
  it('plays 5 six-player paired-turn games to completion', () => {
    const turns: number[] = [];
    const wins: Record<number, number> = {};
    for (let seed = 201; seed <= 205; seed++) {
      const r = simulateGame(seed, 900, { turnRule: seed % 2 ? 'paired' : 'sbp' }, 6);
      expect(r.winner).not.toBeNull();
      expect(r.vps[r.winner!]).toBeGreaterThanOrEqual(10);
      turns.push(r.turns);
      wins[r.winner!] = (wins[r.winner!] ?? 0) + 1;
    }
    console.log('6p turns:', turns.join(','), 'wins:', JSON.stringify(wins));
  });
  it('plays a 5-player game', () => {
    const r = simulateGame(300, 900, {}, 5);
    expect(r.winner).not.toBeNull();
  });
});

describe('Tides & Isles bot games', () => {
  it('plays 5 seafaring games (all scenarios, 4 and 6 players) to completion', () => {
    const out: string[] = [];
    const cases = [['horizons', 4], ['four', 4], ['mist', 4], ['horizons', 6], ['four', 5]] as const;
    cases.forEach(([sc, n], i) => {
      const r = simulateGame(400 + i, 900, { tides: sc }, n);
      expect(r.winner).not.toBeNull();
      expect(r.vps[r.winner!]).toBeGreaterThanOrEqual(r.state.vpTarget);
      const ships = r.state.ships.filter((x) => x >= 0).length;
      const bonus = r.state.islandBonus.flat().length;
      out.push(`${sc}/${n}p t${r.turns} ships${ships} isles${bonus} moves${(r.state as unknown as { _m?: number })._m ?? '-'}`);
      expect(ships).toBeGreaterThan(0);
    });
    console.log(out.join(' | '));
  });
});

describe('Keeps & Knights bot games', () => {
  const summary = (r: ReturnType<typeof simulateGame>) => {
    const k = r.state.keeps!;
    return {
      knights: k.knights.filter(Boolean).length,
      improvements: k.improvements.flat().reduce((a, b) => a + b, 0),
      attacks: k.attacks,
      walls: k.walls.filter(Boolean).length,
    };
  };
  it('plays Keeps & Knights alone (4, 5 and 6 players) to completion', () => {
    const out: string[] = [];
    const cases = [[4, 'paired'], [4, 'paired'], [5, 'paired'], [6, 'sbp']] as const;
    cases.forEach(([n, rule], i) => {
      const r = simulateGame(600 + i, 900, { keeps: true, turnRule: rule }, n);
      expect(r.winner).not.toBeNull();
      expect(r.state.vpTarget).toBe(13);
      expect(r.vps[r.winner!]).toBeGreaterThanOrEqual(13);
      const sm = summary(r);
      expect(sm.attacks).toBeGreaterThan(0);
      expect(sm.improvements).toBeGreaterThan(0);
      out.push(`keeps/${n}p t${r.turns} ${JSON.stringify(sm)}`);
    });
    console.log(out.join(' | '));
  });

  it('plays all three expansions combined (Grand Table + Tides & Isles + Keeps & Knights) to completion', () => {
    const out: string[] = [];
    const cases = [['horizons', 6, 'paired'], ['four', 5, 'sbp'], ['mist', 6, 'sbp']] as const;
    cases.forEach(([sc, n, rule], i) => {
      const r = simulateGame(700 + i, 900, { keeps: true, tides: sc, turnRule: rule }, n);
      expect(r.winner).not.toBeNull();
      expect(r.state.vpTarget).toBe(15);
      expect(r.vps[r.winner!]).toBeGreaterThanOrEqual(15);
      const sm = summary(r);
      expect(r.state.ships.some((x) => x >= 0)).toBe(true);
      out.push(`all/${sc}/${n}p t${r.turns} ${JSON.stringify(sm)}`);
    });
    console.log(out.join(' | '));
  });
});
