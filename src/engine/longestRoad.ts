import { graphOf, otherEnd } from './graph';
import * as K from './keeps';
import type { GameState } from './types';

/**
 * Exact longest trail (no edge reused) for a player via DFS edge-backtracking, over
 * roads and ships ("trade route"). A vertex with an opponent's building (or knight)
 * ends the trail. Switching between road and ship needs one of the player's own buildings.
 */
export function longestRoadFor(state: GameState, player: number): number {
  const g = graphOf(state);
  const owned: number[] = [];
  const kind = (e: number) => (state.roads[e] === player ? 1 : state.ships && state.ships[e] === player ? 2 : 0);
  for (let e = 0; e < g.edges.length; e++) if (kind(e)) owned.push(e);
  if (!owned.length) return 0;
  const used = new Set<number>();
  const blocked = (v: number) => {
    const b = state.buildings[v];
    if (b) return b.player !== player;
    return !!state.keeps && K.blocksRoute(state, v, player);
  };
  const own = (v: number) => state.buildings[v]?.player === player;
  const dfs = (v: number, prevKind: number): number => {
    let best = 0;
    for (const e of g.vertices[v].edges) {
      const k = kind(e);
      if (!k || used.has(e)) continue;
      if (prevKind && k !== prevKind && !own(v)) continue;
      used.add(e);
      const w = otherEnd(e, v, g);
      const len = 1 + (blocked(w) ? 0 : dfs(w, k));
      used.delete(e);
      if (len > best) best = len;
    }
    return best;
  };
  const starts = new Set<number>();
  owned.forEach((e) => g.edges[e].v.forEach((v) => starts.add(v)));
  let best = 0;
  for (const v of starts) best = Math.max(best, dfs(v, 0));
  return best;
}
