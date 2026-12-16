import type { GameState } from './engine';

/**
 * The match in progress, kept in localStorage so a page refresh resumes it with the rules it
 * was started with (expansions, turn rule, player-trading rule all live in `state.config`).
 */
export interface SavedMatch { v: 1; seed: number; state: GameState }

export const SAVE_KEY = 'hexhaven.match.v1';

/** Minimal storage interface so tests can pass an in-memory stub. */
export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
const store = (): KV | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export function saveMatch(seed: number, state: GameState, kv: KV | null = store()) {
  if (!kv) return;
  try { kv.setItem(SAVE_KEY, JSON.stringify({ v: 1, seed, state } satisfies SavedMatch)); } catch { /* quota / disabled storage */ }
}

/** The saved match, if there is one that is well-formed and not finished. */
export function loadMatch(kv: KV | null = store()): SavedMatch | null {
  if (!kv) return null;
  try {
    const m = JSON.parse(kv.getItem(SAVE_KEY) || 'null') as SavedMatch | null;
    if (!m || m.v !== 1 || !m.state || !Array.isArray(m.state.players) || !m.state.config || !Array.isArray(m.state.hexes)) return null;
    if (m.state.phase === 'gameOver') return null;
    return m;
  } catch { return null; }
}

export function clearMatch(kv: KV | null = store()) {
  try { kv?.removeItem(SAVE_KEY); } catch { /* ignore */ }
}
