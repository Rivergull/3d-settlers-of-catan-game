export const RESOURCES = ['wood', 'brick', 'sheep', 'wheat', 'ore'] as const;
export type Resource = (typeof RESOURCES)[number];
/** Keeps & Knights commodities (always present in hands, zero otherwise). */
export const COMMODITIES = ['paper', 'cloth', 'coin'] as const;
export type Commodity = (typeof COMMODITIES)[number];
export type Card = Resource | Commodity;
export const CARDS: readonly Card[] = [...RESOURCES, ...COMMODITIES];
export type Terrain = Resource | 'desert' | 'gold' | 'sea';
export type ResCounts = Record<Card, number>;
export type DevCardType = 'knight' | 'vp' | 'roadBuilding' | 'yearOfPlenty' | 'monopoly';
export type PortType = Resource | 'generic';

export interface DevCard { type: DevCardType; boughtTurn: number }

export interface Player {
  id: number;
  name: string;
  isHuman: boolean;
  resources: ResCounts;
  devCards: DevCard[];
  knightsPlayed: number;
  roadsLeft: number;
  settlementsLeft: number;
  citiesLeft: number;
  shipsLeft: number;
  longestRoad: number;
}

export interface Building { player: number; city: boolean }

export interface BoardHex {
  terrain: Terrain;
  number: number | null;
  /** Fog (Tides "Mistlands"): terrain/number are hidden until explored. */
  hidden?: boolean;
}
export interface Port { edge: number; type: PortType; vertices: [number, number] }

export type Phase =
  | 'setupSettlement' | 'setupRoad'
  | 'preRoll' | 'discard' | 'robber' | 'steal' | 'goldPick' | 'main' | 'roadBuilding'
  | 'special'            // 5–6 players: paired turn / special build phase
  | 'knightMove' | 'knightDisplaced'
  | 'gameOver';

export type ProgressType =
  // science (green)
  | 'alchemist' | 'inventor' | 'irrigation' | 'mining' | 'roadBuilding' | 'smith' | 'printer'
  // politics (blue)
  | 'bishop' | 'deserter' | 'diplomat' | 'intrigue' | 'saboteur' | 'spy' | 'warlord' | 'constitution'
  // trade (yellow)
  | 'merchant' | 'commercialHarbor' | 'masterMerchant' | 'merchantFleet' | 'resourceMonopoly' | 'tradeMonopoly';
/** 0 = Trade (cloth, yellow), 1 = Politics (coin, blue), 2 = Science (paper, green). */
export type Track = 0 | 1 | 2;
export type EventFace = 'ship' | 'trade' | 'politics' | 'science';

export interface Knight { player: number; level: 1 | 2 | 3; active: boolean; activatedTurn: number; promotedTurn: number }

export interface KeepsState {
  barbarian: number;               // 0..7 spaces sailed
  attacks: number;                 // completed barbarian attacks (robber activates after the first)
  event: EventFace | null;
  red: number;
  improvements: number[][];        // [player][track] 0..5
  metropolis: number[];            // vertex holding each track's metropolis, -1
  walls: boolean[];                // per vertex
  knights: (Knight | null)[];      // per vertex
  defender: number[];              // "Defender of the Isle" VP tokens per player
  progress: ProgressType[][];      // hands
  progressVP: number[];            // revealed VP progress cards per player
  decks: ProgressType[][];         // by track
  merchant: { hex: number; player: number } | null;
  fleet: { player: number; card: Card } | null;   // merchant fleet 2:1 for the current turn
  alchemy: [number, number] | null;
  /** Knight that must be relocated after displacement (vertex = old spot). */
  displaced: { player: number; level: 1 | 2 | 3; active: boolean; from: number; ret: Phase } | null;
}

export interface GameState {
  rng: number;
  config: GameConfig;
  coords: [number, number][];
  vpTarget: number;
  hexes: BoardHex[];
  ports: Port[];
  robberHex: number;                 // -1 = off board (Keeps, before the first barbarian attack)
  pirateHex: number;                 // -1 = no pirate (non-Tides)
  islands: number[];                 // island id per hex (-1 for water)
  homeIslands: number[][];           // per player: islands they started on
  islandBonus: number[][];           // per player: islands they've earned the bonus on
  islandBonusVP: number;
  setupHexes: number[] | null;       // hexes setup buildings must touch (null = any land)
  mapName: string;
  buildings: (Building | null)[];    // by vertex index
  roads: number[];                   // by edge index, -1 = empty
  ships: number[];                   // by edge index, -1 = empty
  shipBuiltTurn: number[];           // by edge index
  shipMovedThisTurn: boolean;
  players: Player[];
  bank: ResCounts;
  devDeck: DevCardType[];
  current: number;
  phase: Phase;
  setupStep: number;
  setupOrder: number[];
  setupVertex: number;
  turn: number;
  dice: [number, number] | null;
  pendingDiscards: number[];
  pendingGold: number[];
  stealCandidates: number[];
  robberReturn: Phase;
  rbReturn: Phase;                   // where Road Building returns to
  goldReturn: Phase;                 // where gold picks return to
  freeRoads: number;
  playedDevThisTurn: boolean;
  roller: number;                    // seat whose roll started the current round
  specialQueue: number[];
  specialMode: 'paired' | 'sbp' | null;
  longestRoadOwner: number | null;
  largestArmyOwner: number | null;
  winner: number | null;
  keeps: KeepsState | null;
  log: string[];
}

export interface ProgressParams {
  target?: number; resource?: Card; hex?: number; vertex?: number; edge?: number;
  dice?: [number, number]; hexes?: [number, number];
}

export type Action =
  | { type: 'placeSettlement'; vertex: number }
  | { type: 'placeRoad'; edge: number }
  | { type: 'placeShip'; edge: number }
  | { type: 'moveShip'; from: number; to: number }
  | { type: 'buildCity'; vertex: number }
  | { type: 'rollDice'; forced?: [number, number]; event?: EventFace }
  | { type: 'discard'; player: number; cards: ResCounts }
  | { type: 'goldPick'; player: number; cards: ResCounts }
  | { type: 'moveRobber'; hex: number }
  | { type: 'steal'; victim: number | null }
  | { type: 'buyDev' }
  | { type: 'playKnight' }
  | { type: 'playRoadBuilding' }
  | { type: 'playYearOfPlenty'; resources: [Resource, Resource] }
  | { type: 'playMonopoly'; resource: Resource }
  | { type: 'finishRoadBuilding' }
  | { type: 'bankTrade'; give: Card; get: Card }
  | { type: 'playerTrade'; partner: number; give: ResCounts; get: ResCounts }
  | { type: 'hireKnight'; vertex: number }
  | { type: 'activateKnight'; vertex: number }
  | { type: 'promoteKnight'; vertex: number }
  | { type: 'moveKnight'; from: number; to: number }
  | { type: 'chaseRobber'; vertex: number }
  | { type: 'relocateKnight'; vertex: number | null }
  | { type: 'buildWall'; vertex: number }
  | { type: 'improve'; track: Track }
  | { type: 'playProgress'; card: ProgressType; params?: ProgressParams }
  | { type: 'endTurn' };

export type GameEvent =
  | { type: 'roll'; dice: [number, number]; total: number; event?: EventFace }
  | { type: 'produce'; player: number; resource: Card; amount: number; vertex: number; hex: number }
  | { type: 'build'; player: number; kind: 'road' | 'settlement' | 'city' | 'ship' | 'knight' | 'wall'; at: number }
  | { type: 'shipMove'; player: number; from: number; to: number }
  | { type: 'robber'; from: number; to: number; pirate?: boolean }
  | { type: 'steal'; thief: number; victim: number; resource: Card | null }
  | { type: 'discard'; player: number; count: number }
  | { type: 'devBought'; player: number }
  | { type: 'devPlayed'; player: number; card: DevCardType }
  | { type: 'trade'; player: number; partner: number | 'bank'; give: ResCounts; get: ResCounts }
  | { type: 'award'; kind: 'longestRoad' | 'largestArmy'; player: number | null }
  | { type: 'reveal'; hex: number; player: number }
  | { type: 'islandBonus'; player: number; island: number }
  | { type: 'barbarian'; position: number }
  | { type: 'attack'; strength: number; cities: number; repelled: boolean; players: number[] }
  | { type: 'progressDrawn'; player: number; track: Track }
  | { type: 'progressPlayed'; player: number; card: ProgressType }
  | { type: 'knight'; player: number; vertex: number; what: 'hire' | 'activate' | 'promote' | 'move' | 'displaced' | 'removed'; from?: number }
  | { type: 'improve'; player: number; track: Track; level: number }
  | { type: 'metropolis'; player: number; track: Track; vertex: number; from: number }
  | { type: 'merchant'; player: number; hex: number }
  | { type: 'turn'; player: number; special?: 'paired' | 'sbp' }
  | { type: 'win'; player: number };

export const COSTS: Record<'road' | 'settlement' | 'city' | 'dev' | 'ship' | 'knight' | 'activate' | 'promote' | 'wall', Partial<ResCounts>> = {
  ship: { wood: 1, sheep: 1 },
  knight: { sheep: 1, ore: 1 },
  activate: { wheat: 1 },
  promote: { sheep: 1, ore: 1 },
  wall: { brick: 2 },
  road: { wood: 1, brick: 1 },
  settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 },
  city: { wheat: 2, ore: 3 },
  dev: { sheep: 1, wheat: 1, ore: 1 },
};

export function emptyRes(): ResCounts { return { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, paper: 0, cloth: 0, coin: 0 }; }
export function resOf(p: Partial<ResCounts>): ResCounts { return { ...emptyRes(), ...p }; }
export function totalRes(r: ResCounts): number { let t = 0; for (const k of CARDS) t += r[k] ?? 0; return t; }
export function hasRes(have: ResCounts, need: Partial<ResCounts>): boolean {
  return CARDS.every((k) => (have[k] ?? 0) >= (need[k] ?? 0));
}
export function isResource(c: Card): c is Resource { return (RESOURCES as readonly string[]).includes(c); }

export type TidesScenario = 'horizons' | 'four' | 'mist';
export interface GameConfig {
  players: number;
  /** 5–6 player "Grand Table" extension (larger board, extra cards, paired turns). */
  grand: boolean;
  turnRule: 'paired' | 'sbp';
  /** Tides & Isles seafaring expansion scenario, or null. */
  tides: TidesScenario | null;
  /** Keeps & Knights expansion. */
  keeps: boolean;
  /**
   * Match rule chosen in the New Game dialog: allow card trades between players. Bank and
   * harbour trades are always allowed. Stored in the state, so a resumed match keeps it.
   */
  allowPlayerTrading: boolean;
}
export const DEFAULT_CONFIG: GameConfig = { players: 4, grand: false, turnRule: 'paired', tides: null, keeps: false, allowPlayerTrading: true };
/** Whether this match allows player-to-player trades (missing = allowed, for older states). */
export const playerTradesOn = (s: { config: Partial<GameConfig> }) => s.config.allowPlayerTrading !== false;
export function pips(n: number | null): number { return n == null ? 0 : 6 - Math.abs(7 - n); }
