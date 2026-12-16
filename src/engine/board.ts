// Back-compat re-exports for the original board module.
import { GRAPH } from './graph';
import { BASE_PORTS, BASE_TERRAIN, BASE_TOKENS, hasAdjacentRed } from './maps';
import type { BoardHex } from './types';

export const TERRAIN_POOL = BASE_TERRAIN;
export const TOKEN_POOL = BASE_TOKENS;
export const PORT_POOL = BASE_PORTS;
export function hasAdjacentRedNumbers(hexes: BoardHex[]): boolean { return hasAdjacentRed(GRAPH, hexes); }
