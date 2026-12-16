import * as THREE from 'three';
import type { GameConfig, GameState } from '../engine';

import { hexCenter, vertexPos } from '../scene/layout';

/** What a step points at: a HUD element, a world position (projected every frame), or nothing. */
type Target =
  | { el: string; pad?: number }
  | { world: (s: GameState) => THREE.Vector3 | null; r?: number }
  | null;

interface Step {
  title: string;
  body: string;
  target?: Target;
  diagram?: string;
}

interface Module {
  id: string;
  title: string;
  needs?: Partial<GameConfig> & { players?: number };
  steps: Step[];
}

/** Minimal surface of the controller the tutorial needs. */
interface Host {
  s: GameState;
  scene: { screenOf(p: THREE.Vector3): { x: number; y: number }; camera: THREE.Camera };
  newGame(seed: number, name?: string, config?: Partial<GameConfig>, players?: number): void;
}

// ───────────────────────── tiny SVG diagrams ─────────────────────────

const HEX = (cx: number, cy: number, r: number, fill: string, stroke = '#3a2614') => {
  const pts = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
  return `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
};
const svg = (w: number, h: number, body: string) => `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
const token = (x: number, y: number, n: number) => `<circle cx="${x}" cy="${y}" r="11" fill="#f2e3c2" stroke="#8a6a3a"/><text x="${x}" y="${y + 4}" font-size="12" font-weight="700" text-anchor="middle" fill="${n === 6 || n === 8 ? '#b8322a' : '#2b1d10'}" font-family="Georgia">${n}</text>`;
const house = (x: number, y: number, c: string) => `<path d="M${x - 7},${y + 6} v-8 l7,-6 l7,6 v8 z" fill="${c}" stroke="#1c130d" stroke-width="1.2"/>`;

const D = {
  produce: svg(220, 110, `${HEX(60, 55, 34, '#5f8f3e')}${HEX(119, 55, 34, '#c97a4e')}${HEX(89, 4, 34, '#e2b53c')}${token(60, 55, 6)}${token(119, 55, 9)}
    ${house(89, 36, '#2f74d0')}<text x="160" y="50" font-size="12" fill="#f6ecd9" font-family="Georgia">roll 6 →</text><text x="160" y="68" font-size="12" fill="#f6ecd9" font-family="Georgia">+1 lumber</text>`),
  distance: svg(220, 90, `<line x1="20" y1="45" x2="200" y2="45" stroke="#c29a66" stroke-width="5"/>${[20, 80, 140, 200].map((x) => `<circle cx="${x}" cy="45" r="6" fill="#3a2614"/>`).join('')}
    ${house(20, 30, '#2f74d0')}${house(140, 30, '#2f74d0')}<text x="80" y="76" font-size="12" text-anchor="middle" fill="#ff8a7a" font-family="Georgia">✕ too close</text><text x="140" y="76" font-size="12" text-anchor="middle" fill="#9fe39a" font-family="Georgia">✓ 2 edges</text>`),
  seven: svg(220, 90, `<rect x="20" y="20" width="44" height="44" rx="8" fill="#f7ead0"/><rect x="72" y="20" width="44" height="44" rx="8" fill="#f7ead0"/>
    ${[[34, 34], [50, 50], [42, 42]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="#2b1d10"/>`).join('')}${[[84, 32], [104, 32], [84, 52], [104, 52]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="#2b1d10"/>`).join('')}
    <text x="135" y="40" font-size="13" fill="#ff8a7a" font-family="Georgia">= 7</text><text x="135" y="60" font-size="11" fill="#f6ecd9" font-family="Georgia">discard, rob, steal</text>`),
  paired: svg(220, 120, `${Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI * 2 * i) / 6 - Math.PI / 2;
    const x = 110 + Math.cos(a) * 44, y = 60 + Math.sin(a) * 44;
    const c = ['#2f74d0', '#c8403a', '#8f5bd6', '#e58a26', '#17a398', '#d0508f'][i];
    return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="13" fill="${c}"/>${i === 0 ? `<text x="${x}" y="${y + 4}" font-size="10" text-anchor="middle" fill="#fff" font-weight="700">P1</text>` : ''}${i === 3 ? `<text x="${x}" y="${y + 4}" font-size="10" text-anchor="middle" fill="#fff" font-weight="700">P2</text>` : ''}`;
  }).join('')}<path d="M110,30 Q160,60 110,90" stroke="#e8c27a" stroke-width="2" fill="none" marker-end="url(#ar)"/>
    <defs><marker id="ar" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#e8c27a"/></marker></defs>`),
  ship: svg(220, 100, `<rect x="0" y="0" width="220" height="100" fill="#1b5f8a" rx="10"/>${HEX(40, 50, 32, '#5f8f3e')}${HEX(180, 50, 32, '#e2b53c')}
    <path d="M72,50 L148,50" stroke="#2f74d0" stroke-width="6" stroke-dasharray="14 6"/>${house(40, 34, '#2f74d0')}<text x="110" y="85" font-size="11" text-anchor="middle" fill="#dff3ff" font-family="Georgia">ships: lumber + wool</text>`),
  pirate: svg(220, 90, `<rect x="0" y="0" width="220" height="90" fill="#1b5f8a" rx="10"/><path d="M70,58 h60 l-10,12 h-40 z" fill="#2b2220"/><rect x="98" y="18" width="3" height="40" fill="#3b2a1c"/>
    <rect x="82" y="22" width="36" height="24" fill="#16141a"/><circle cx="100" cy="33" r="5" fill="#efe6d2"/><text x="150" y="40" font-size="11" fill="#dff3ff" font-family="Georgia">blocks ships</text><text x="150" y="56" font-size="11" fill="#dff3ff" font-family="Georgia">steals cargo</text>`),
  barbarians: svg(220, 70, `${Array.from({ length: 8 }, (_, i) => `<circle cx="${18 + i * 26}" cy="34" r="9" fill="${i === 7 ? '#b8322a' : i < 3 ? '#e8c27a' : '#5a4330'}"/>`).join('')}
    <text x="110" y="62" font-size="11" text-anchor="middle" fill="#f6ecd9" font-family="Georgia">ship faces sail the barbarians toward the island</text>`),
  tracks: svg(220, 90, `${[['#c9a23a', 'Trade · cloth'], ['#4a6fb5', 'Politics · coin'], ['#4f9a6a', 'Science · paper']].map(([c, l], r) =>
    `${Array.from({ length: 5 }, (_, i) => `<rect x="${12 + i * 22}" y="${10 + r * 26}" width="18" height="18" rx="4" fill="${i < 2 + r % 2 ? c : 'rgba(255,255,255,.12)'}"/>`).join('')}<text x="128" y="${24 + r * 26}" font-size="11" fill="#f6ecd9" font-family="Georgia">${l}</text>`).join('')}`),
  fog: svg(220, 90, `<rect x="0" y="0" width="220" height="90" fill="#1b5f8a" rx="10"/>${HEX(70, 45, 32, '#5f8f3e')}${HEX(150, 45, 32, '#f4f1ea', '#b9b2a6')}
    <text x="150" y="49" font-size="18" text-anchor="middle" fill="#8a8378" font-family="Georgia">?</text><text x="110" y="84" font-size="11" text-anchor="middle" fill="#dff3ff" font-family="Georgia">reveal → 1 free resource</text>`),
};

// ───────────────────────── modules ─────────────────────────

const firstHex = (pred: (s: GameState, i: number) => boolean) => (s: GameState) => {
  const i = s.hexes.findIndex((_, k) => pred(s, k));
  return i >= 0 ? hexCenter(i).setY(0.15) : null;
};
const firstBuilding = (s: GameState) => {
  const v = s.buildings.findIndex((b) => b);
  if (v >= 0) return vertexPos(v);
  return hexCenter(0).setY(0.15);
};

const MODULES: Module[] = [
  {
    id: 'base', title: 'Basics',
    steps: [
      { title: 'Welcome to Hexhaven', body: 'Settle the island, trade with rivals and be the first to reach the <b>victory point target</b> on your own turn. This tour takes a minute — use <b>Next</b>, <b>Back</b> or <b>Skip</b> any time.', target: { el: '.status' } },
      { title: 'Hexes produce', body: 'Each land hex shows a number. When the dice total matches it, every settlement touching that hex earns 1 card (cities earn 2). Red 6 and 8 roll most often.', target: { world: firstHex((s, i) => s.hexes[i].number === 6 || s.hexes[i].number === 8), r: 70 }, diagram: D.produce },
      { title: 'Your hand', body: 'Your resource cards collect here: lumber, brick, wool, grain and ore.', target: { el: '.hand' } },
      { title: 'Building', body: 'Roads (lumber + brick) extend your network. Settlements (+wool +grain) score 1 VP; upgrade to a city (3 ore + 2 grain) for 2 VP and double income. Hotkeys are shown on each button.', target: { el: '.actions' } },
      { title: 'The distance rule', body: 'Settlements need at least two road edges between them and must touch one of your roads.', diagram: D.distance },
      { title: 'Rolling a 7', body: 'No hex produces. Anyone holding more than 7 cards discards half, then the roller moves the robber to block a hex and steals a card from a neighbour.', diagram: D.seven },
      { title: 'Trading', body: 'Trade 4:1 with the bank, 3:1 or 2:1 at harbours you settle, or propose deals to the bots — they each have their own taste.', target: { el: '[data-k="trade"]' } },
      { title: 'Camera & settings', body: '<b>WASD/arrows</b> pan, <b>Q/E</b> rotate, drag to orbit and scroll to zoom. The gear opens audio, key bindings, graphics and these tutorials.', target: { el: '.controls' } },
    ],
  },
  {
    id: 'grand', title: 'Grand Table (5–6 players)', needs: { players: 6, turnRule: 'paired' },
    steps: [
      { title: 'A bigger island', body: 'The Grand Table adds a 30-hex island with two deserts, 11 harbours and a deeper development deck for 5 or 6 settlers.', target: { world: () => new THREE.Vector3(0, 0.1, 0), r: 140 } },
      { title: 'Paired Players', body: 'After the roller (<b>P1</b>) finishes, the player <b>three seats on</b> (<b>P2</b>) takes a paired turn: build, trade with the bank or harbours, sail a ship and play one card — but no trading with players and no dice.', diagram: D.paired },
      { title: 'P1 & P2 badges', body: 'Player cards show who rolled (<b>P1</b>) and who takes the paired turn (<b>P2</b>). A paired turn can win the game!', target: { el: '.players' } },
      { title: 'Special Build Phase', body: 'Prefer the classic rule? In <b>New Game</b> pick <b>Special Build</b>: after each turn every other player may build (no trades, no cards).', target: { el: '.status' } },
    ],
  },
  {
    id: 'tides', title: 'Tides & Isles (seafaring)', needs: { tides: 'horizons' },
    steps: [
      { title: 'Islands and open sea', body: 'Seafaring maps scatter land across the sea. Settling an island you did not start on earns <b>bonus VP</b> (New Horizons, Archipelago).', target: { world: firstHex((s, i) => s.hexes[i].terrain === 'sea'), r: 60 } },
      { title: 'Ships', body: 'A ship costs <b>lumber + wool</b> and sits on a sea edge or along a coast — never between two land hexes. Ships chain from your buildings; roads and ships only connect through your own settlement or city.', target: { el: '[data-k="ship"]' }, diagram: D.ship },
      { title: 'Sailing', body: 'Once per turn you may <b>Sail</b> the ship at the open end of a route to a new berth — not one built this turn, not one linking two buildings, not one beside the pirate.', target: { el: '[data-k="moveShip"]' } },
      { title: 'Gold fields', body: 'A gold hex lets you <b>choose</b> any resource for each card it would pay.', target: { world: firstHex((s, i) => s.hexes[i].terrain === 'gold'), r: 60 } },
      { title: 'The pirate', body: 'On a 7 (or a knight) you may move the robber <i>or</i> the pirate. The pirate blocks ship building and sailing around its hex and steals from adjacent ship owners.', diagram: D.pirate },
      { title: 'The Mistlands', body: 'In The Mistlands, cloud banks hide the map. Build a road or ship beside one to reveal it — discovering land pays you 1 of its resource.', diagram: D.fog },
      { title: 'Longest Trade Route', body: 'Roads and ships together form your trade route; switching between them needs one of your buildings. 5+ segments claims 2 VP.', target: { el: '.players' } },
    ],
  },
  {
    id: 'keeps', title: 'Keeps & Knights', needs: { keeps: true },
    steps: [
      { title: 'Cities make commodities', body: 'Cities on forest, pasture and mountains yield 1 resource + 1 <b>commodity</b>: paper, cloth or coin. Your second setup building is already a city!', target: { el: '.hand' } },
      { title: 'Three dice', body: 'The event die shows a <b>ship</b> (barbarians advance) or a coloured <b>gate</b>. On a gate, everyone whose improvement in that colour meets the red die draws a progress card.', target: { el: '.dice-read' } },
      { title: 'The barbarian fleet', body: 'When the barbarians land, compare all <b>active knight</b> strength with the number of cities. Win and the top defender gains a VP; lose and the weakest defenders lose a city.', target: { el: '.barb-track' }, diagram: D.barbarians },
      { title: 'Knights', body: 'Hire (wool + ore), activate (grain) and promote knights. Active knights defend, chase the robber and can displace weaker rivals.', target: { el: '[data-k="knight"]' } },
      { title: 'City improvements', body: 'Spend commodities on Trade, Politics and Science. Level 3 unlocks a perk; level 4 raises a <b>metropolis</b> worth 2 extra VP that the barbarians can never sack.', target: { el: '.improve' }, diagram: D.tracks },
      { title: 'Walls & progress cards', body: 'City walls (2 brick) raise your hand limit by 2. Progress cards replace development cards — up to 4 in hand; VP cards are revealed at once.', target: { el: '.progress' } },
    ],
  },
];

/** Spotlight tutorial overlay: dims the screen around a HUD element or projected 3D point. */
export class Tutorial {
  private layer: HTMLElement | null = null;
  private mod: Module | null = null;
  private i = 0;
  private raf = 0;
  private hiddenStart: HTMLElement | null = null;
  private onKey = (e: KeyboardEvent) => {
    if (!this.layer) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.stop(); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.go(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); this.go(-1); }
  };

  constructor(private host: Host) {}

  get active() { return !!this.layer; }
  get step() { return this.i; }
  get moduleId() { return this.mod?.id ?? null; }

  start(id: string) {
    const mod = MODULES.find((m) => m.id === id) ?? MODULES[0];
    this.stop();
    document.querySelector('.backdrop')?.remove();
    // From the start screen, show a matching demo board behind the tour.
    const start = document.querySelector<HTMLElement>('.start');
    if (start) {
      start.style.display = 'none';
      this.hiddenStart = start;
      const s = this.host.s;
      const need = mod.needs;
      const mismatch = need && ((need.players && s.players.length !== need.players) || (need.tides && !s.config.tides) || (need.keeps && !s.config.keeps));
      if (mismatch) this.host.newGame(4242, 'Wanderer', { ...need }, need.players ?? 4);
    }
    this.mod = mod;
    this.i = 0;
    const layer = document.createElement('div');
    layer.className = 'tut-layer';
    layer.innerHTML = '<div class="tut-spot"></div><div class="tut-card panel"></div>';
    document.body.appendChild(layer);
    this.layer = layer;
    window.addEventListener('keydown', this.onKey, true);
    this.render();
    const loop = () => { this.place(); this.raf = requestAnimationFrame(loop); };
    loop();
  }

  stop() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKey, true);
    this.layer?.remove();
    this.layer = null;
    this.mod = null;
    if (this.hiddenStart) { this.hiddenStart.style.display = ''; this.hiddenStart = null; }
  }

  private go(d: number) {
    if (!this.mod) return;
    const n = this.i + d;
    if (n >= this.mod.steps.length) { this.stop(); return; }
    this.i = Math.max(0, n);
    this.render();
  }

  private render() {
    if (!this.layer || !this.mod) return;
    const st = this.mod.steps[this.i];
    const card = this.layer.querySelector<HTMLElement>('.tut-card')!;
    const last = this.i === this.mod.steps.length - 1;
    card.innerHTML = `<div class="tut-head"><span class="tut-mod">${this.mod.title}</span><span class="tut-count">${this.i + 1} / ${this.mod.steps.length}</span></div>
      <h3>${st.title}</h3><p>${st.body}</p>${st.diagram ? `<div class="tut-diagram">${st.diagram}</div>` : ''}
      <div class="tut-dots">${this.mod.steps.map((_, k) => `<i class="${k === this.i ? 'on' : ''}"></i>`).join('')}</div>
      <div class="tut-btns"><button class="btn" data-t="skip">Skip</button><span style="flex:1"></span>
      <button class="btn" data-t="back" ${this.i === 0 ? 'disabled' : ''}>Back</button><button class="btn gold" data-t="next">${last ? 'Finish' : 'Next'}</button></div>`;
    card.querySelector<HTMLButtonElement>('[data-t="skip"]')!.onclick = () => this.stop();
    card.querySelector<HTMLButtonElement>('[data-t="back"]')!.onclick = () => this.go(-1);
    card.querySelector<HTMLButtonElement>('[data-t="next"]')!.onclick = () => this.go(1);
    card.classList.remove('pop');
    void card.offsetWidth;
    card.classList.add('pop');
    this.place();
  }

  /** Position the spotlight hole and the card next to it. */
  private place() {
    if (!this.layer || !this.mod) return;
    const st = this.mod.steps[this.i];
    const spot = this.layer.querySelector<HTMLElement>('.tut-spot')!;
    const card = this.layer.querySelector<HTMLElement>('.tut-card')!;
    let rect: { x: number; y: number; w: number; h: number; round: boolean } | null = null;
    const t = st.target;
    if (t && 'el' in t) {
      const el = document.querySelector(t.el);
      const r = el?.getBoundingClientRect();
      if (r && r.width > 0) { const p = t.pad ?? 8; rect = { x: r.left - p, y: r.top - p, w: r.width + 2 * p, h: r.height + 2 * p, round: false }; }
    } else if (t && 'world' in t) {
      const w = t.world(this.host.s);
      if (w) {
        const sp = this.host.scene.screenOf(w);
        const r = t.r ?? 60;
        rect = { x: sp.x - r, y: sp.y - r, w: 2 * r, h: 2 * r, round: true };
      }
    }
    const W = window.innerWidth, H = window.innerHeight;
    if (rect) {
      spot.style.display = 'block';
      Object.assign(spot.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px`, borderRadius: rect.round ? '50%' : '14px' });
      this.layer.classList.remove('nospot');
    } else {
      spot.style.display = 'none';
      this.layer.classList.add('nospot');
    }
    const cw = card.offsetWidth || 360, ch = card.offsetHeight || 220;
    let x = W / 2 - cw / 2, y = H / 2 - ch / 2;
    if (rect) {
      const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
      // prefer the side with the most room
      const room = { right: W - (rect.x + rect.w), left: rect.x, below: H - (rect.y + rect.h), above: rect.y };
      const best = (Object.entries(room) as [keyof typeof room, number][]).sort((a, b) => b[1] - a[1])[0][0];
      if (best === 'right') { x = rect.x + rect.w + 18; y = cy - ch / 2; }
      else if (best === 'left') { x = rect.x - cw - 18; y = cy - ch / 2; }
      else if (best === 'below') { x = cx - cw / 2; y = rect.y + rect.h + 18; }
      else { x = cx - cw / 2; y = rect.y - ch - 18; }
    }
    card.style.left = `${Math.max(12, Math.min(W - cw - 12, x))}px`;
    card.style.top = `${Math.max(12, Math.min(H - ch - 12, y))}px`;
  }
}

export const TUTORIAL_MODULES = MODULES.map((m) => ({ id: m.id, title: m.title, steps: m.steps.length }));

