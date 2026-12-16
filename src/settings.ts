/** Persistent user settings (localStorage) with live subscribers. */
import type { BorderId, MusicId, TabletopId, ThemeId } from './scene/theme';
export type Quality = 'high' | 'medium' | 'low';
export type ActionId =
  | 'panUp' | 'panDown' | 'panLeft' | 'panRight' | 'rotateLeft' | 'rotateRight' | 'resetCamera'
  | 'buildRoad' | 'buildSettlement' | 'buildCity' | 'devCard' | 'buildShip' | 'knight' | 'cityWall'
  | 'trade' | 'rollEnd' | 'toggleSpeed' | 'openSettings';

export const ACTIONS: { id: ActionId; label: string; group: string }[] = [
  { id: 'panUp', label: 'Pan forward', group: 'Camera' },
  { id: 'panDown', label: 'Pan back', group: 'Camera' },
  { id: 'panLeft', label: 'Pan left', group: 'Camera' },
  { id: 'panRight', label: 'Pan right', group: 'Camera' },
  { id: 'rotateLeft', label: 'Rotate left', group: 'Camera' },
  { id: 'rotateRight', label: 'Rotate right', group: 'Camera' },
  { id: 'resetCamera', label: 'Reset camera', group: 'Camera' },
  { id: 'buildRoad', label: 'Build road', group: 'Build' },
  { id: 'buildSettlement', label: 'Build settlement', group: 'Build' },
  { id: 'buildCity', label: 'Build city', group: 'Build' },
  { id: 'devCard', label: 'Dev / progress card', group: 'Build' },
  { id: 'buildShip', label: 'Build / move ship (Tides)', group: 'Build' },
  { id: 'knight', label: 'Knights (Keeps)', group: 'Build' },
  { id: 'cityWall', label: 'City wall (Keeps)', group: 'Build' },
  { id: 'trade', label: 'Trade', group: 'Turn' },
  { id: 'rollEnd', label: 'Roll dice / end turn', group: 'Turn' },
  { id: 'toggleSpeed', label: 'Toggle bot speed', group: 'Turn' },
  { id: 'openSettings', label: 'Open settings / cancel', group: 'Turn' },
];

export type Bindings = Record<ActionId, [string | null, string | null]>;
export const DEFAULT_BINDINGS: Bindings = {
  panUp: ['KeyW', 'ArrowUp'], panDown: ['KeyS', 'ArrowDown'], panLeft: ['KeyA', 'ArrowLeft'], panRight: ['KeyD', 'ArrowRight'],
  rotateLeft: ['KeyQ', null], rotateRight: ['KeyE', null], resetCamera: ['Home', 'KeyV'],
  buildRoad: ['Digit1', null], buildSettlement: ['Digit2', null], buildCity: ['Digit3', null], devCard: ['Digit4', null],
  buildShip: ['Digit5', null], knight: ['Digit6', null], cityWall: ['Digit7', null],
  trade: ['KeyT', null], rollEnd: ['KeyR', 'Space'], toggleSpeed: ['KeyF', null], openSettings: ['Escape', null],
};

export interface Settings {
  master: number; sfx: number; ui: number; ambient: number; muted: boolean;
  speed: 0 | 1 | 2; follow: boolean; customCursor: boolean; panSensitivity: number; showFps: boolean; quality: Quality;
  fiveSixRule: 'paired' | 'sbp';
  /** Last "Allow Player-to-Player Trading" choice in the New Game dialog (the rule itself lives in each match). */
  allowPlayerTrading: boolean;
  bindings: Bindings;
  seenTutorials: Record<string, boolean>;
  /** Appearance */
  tabletop: TabletopId; border: BorderId; theme: ThemeId; snow: boolean;
  /** Switch tabletop/border (and music, unless picked by hand) together with the board theme. */
  themePresets: boolean;
  /** Tabletop/border in use before the Wonderland presets replaced them (restored on switching back). */
  prevLook: { tabletop: TabletopId; border: BorderId } | null;
  /** Background music */
  music: MusicId; musicVol: number; musicTouched: boolean; prevMusic: MusicId | null;
  /** Custom music source (YouTube / direct URL) and whether it loops. */
  customUrl: string; customLoop: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  master: 0.8, sfx: 0.8, ui: 0.6, ambient: 0.35, muted: false,
  speed: 1, follow: true, customCursor: true, panSensitivity: 1, showFps: false, quality: 'high',
  fiveSixRule: 'paired',
  allowPlayerTrading: true,
  bindings: structuredClone(DEFAULT_BINDINGS),
  seenTutorials: {},
  tabletop: 'oak', border: 'walnut', theme: 'classic', snow: true, themePresets: true, prevLook: null,
  music: 'cafe', musicVol: 0.55, musicTouched: false, prevMusic: null,
  customUrl: '', customLoop: true,
};

const KEY = 'hexhaven.settings.v1';
type Listener = (s: Settings) => void;

class Store {
  data: Settings;
  private listeners: Listener[] = [];
  constructor() {
    let saved: Partial<Settings> = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* corrupt or unavailable storage */ }
    // Older builds kept a live "playerTrades" setting: carry its value over as the New Game default.
    const legacy = saved as Partial<Settings> & { playerTrades?: boolean };
    if (legacy.allowPlayerTrading === undefined && typeof legacy.playerTrades === 'boolean') saved.allowPlayerTrading = legacy.playerTrades;
    delete legacy.playerTrades;
    this.data = { ...structuredClone(DEFAULT_SETTINGS), ...saved };
    this.data.bindings = { ...structuredClone(DEFAULT_BINDINGS), ...(saved.bindings ?? {}) };
  }
  get(): Settings { return this.data; }
  set(patch: Partial<Settings>) {
    Object.assign(this.data, patch);
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* storage may be disabled for file:// */ }
    for (const l of this.listeners) l(this.data);
  }
  subscribe(l: Listener) { this.listeners.push(l); l(this.data); }
}
export const settings = new Store();

/** Human-readable label for a KeyboardEvent.code. */
export function keyLabel(code: string | null): string {
  if (!code) return '—';
  const map: Record<string, string> = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Space', Escape: 'Esc', Enter: 'Enter',
    Backspace: 'Bksp', Tab: 'Tab', ShiftLeft: 'Shift', ShiftRight: 'RShift', ControlLeft: 'Ctrl', ControlRight: 'RCtrl',
    AltLeft: 'Alt', AltRight: 'RAlt', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn', Backquote: '`',
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
  };
  if (map[code]) return map[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num' + code.slice(6);
  return code;
}

export function bindingLabel(id: ActionId): string {
  const [a, b] = settings.get().bindings[id];
  return a ? keyLabel(a) : b ? keyLabel(b) : '';
}

export function actionForCode(code: string): ActionId | null {
  const b = settings.get().bindings;
  for (const a of ACTIONS) if (b[a.id][0] === code || b[a.id][1] === code) return a.id;
  return null;
}

/** Assign `code` to action slot; if another slot holds it, swap. Returns the displaced action (if any). */
export function rebind(id: ActionId, slot: 0 | 1, code: string): ActionId | null {
  const b = structuredClone(settings.get().bindings);
  const old = b[id][slot];
  let displaced: ActionId | null = null;
  for (const a of ACTIONS) {
    for (const k of [0, 1] as const) {
      if (b[a.id][k] === code && !(a.id === id && k === slot)) { b[a.id][k] = old; displaced = a.id; }
    }
  }
  b[id][slot] = code;
  settings.set({ bindings: b });
  return displaced;
}
