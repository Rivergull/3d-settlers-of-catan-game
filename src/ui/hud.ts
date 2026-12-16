import {
  CARDS, COSTS, RESOURCES, canAfford, discardAmount, emptyRes, hasRes, isBuildPhase, isFullPhase, legalCities, legalRoads,
  legalSettlements, legalShips, movableShips, pairedPartner, playableDev, playerTradesOn, totalRes, tradeRatio, victoryPoints,
  type Card, type DevCardType, type EventFace, type GameConfig, type GameState, type ResCounts, type Resource,
} from '../engine';
import type { Personality } from '../ai/bot';
import { PLAYER_COLORS } from '../scene/pieces';
import { bindingLabel, settings } from '../settings';
import { bindLookButtons, musicPicker, swatches } from '../appearance';
import { ICON_GEAR, ICON_SPEAKER, TUTORIALS } from './settingsModal';
import { DEV_DESC, DEV_LABEL, RES_COLORS, RES_LABEL, devIconURL, resourceIconURL } from './icons';

export type BuildMode = 'road' | 'settlement' | 'city' | 'ship' | 'moveShip' | 'knight' | 'activate' | 'promote' | 'wall' | 'moveKnight' | 'chase' | null;
export type Speed = 1 | 2 | 0;
export interface NewGameChoice { name: string; seed: number; players: number; config: GameConfig }
const COMMODITY_SET = ['paper', 'cloth', 'coin'] as const;

export interface HudHandlers {
  roll(): void;
  endTurn(): void;
  build(mode: BuildMode): void;
  buyDev(): void;
  playDev(t: DevCardType): void;
  openTrade(): void;
  finishRoadBuilding(): void;
  setSpeed(s: Speed): void;
  toggleMute(): void;
  openSettings(): void;
  startTutorial(id: string): void;
  resetCamera(): void;
  newGame(): void;
  uiClick?(): void;
}

export interface HudContext {
  human: number;
  personalities: (Personality | null)[];
  mode: BuildMode;
  busy: boolean;
  speed: Speed;
  sound: boolean;
  follow: boolean;
  lastAction: string[];
  hint: string;
  thinking: boolean;
  showFps: boolean;
  /** Extra action buttons contributed by expansion UIs (Keeps & Knights). */
  extraActions?: HTMLElement[];
  /** Extra hand widgets (progress cards etc). */
  extraHand?: HTMLElement[];
  /** Extra per-player stats line. */
  playerExtra?: (i: number) => string;
}

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html) el.innerHTML = html;
  return el;
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Event die faces: a barbarian ship, or a city gate in the track colour. */
const gate = (c: string) => `<svg viewBox="0 0 24 24"><path d="M5 21V10l7-6 7 6v11h-4v-6a3 3 0 0 0-6 0v6z" fill="${c}" stroke="#2a1d14" stroke-width="1.2"/></svg>`;
export const EVENT_FACE_SVG: Record<EventFace, string> = {
  ship: '<svg viewBox="0 0 24 24"><path d="M3 15h18l-3 5H6z" fill="#3a2a1e"/><path d="M12 3v11M12 4l7 9h-7M12 6l-6 7h6" fill="#e9dfc9" stroke="#3a2a1e" stroke-width="1.1"/></svg>',
  trade: gate('#e0b23a'), politics: gate('#3b6fd1'), science: gate('#3f9a4a'),
};
const cardsOf = (s: GameState): readonly Card[] => (s.keeps ? CARDS : RESOURCES);
const icon = (r: Card, size = 15) => `<img src="${resourceIconURL(r, 48)}" style="background:${RES_COLORS[r]};width:${size}px;height:${size}px" alt="${r}">`;
export const costHtml = (c: Partial<ResCounts>) => CARDS.flatMap((r) => Array(c[r] ?? 0).fill(icon(r))).join('');
export function resList(c: ResCounts, size = 22): string {
  return CARDS.filter((r) => (c[r] ?? 0) > 0).map((r) => `${c[r] > 1 ? `<b>${c[r]}×</b>` : ''}${icon(r, size)}`).join(' ') || '<i>nothing</i>';
}

export class Hud {
  private root: HTMLElement;
  private els: Record<string, HTMLElement> = {};
  private prevHand: ResCounts = emptyRes();
  private logCollapsed = false;

  constructor(root: HTMLElement, private hd: HudHandlers) {
    this.root = root;
    root.innerHTML = '';
    const brand = h('div', 'brand', 'HEXHAVEN<small>ISLAND OF SETTLERS</small>');
    const status = h('div', 'status panel');
    const controls = h('div', 'controls panel');
    const players = h('div', 'players');
    const log = h('div', 'log panel');
    const tray = h('div', 'tray');
    const hint = h('div', 'hint panel');
    const dice = h('div', 'dice-read panel');
    const toasts = h('div', 'toasts');
    const fps = h('div', 'fps');
    root.append(brand, status, controls, players, log, tray, hint, dice, toasts, fps);
    Object.assign(this.els, { status, controls, players, log, tray, hint, dice, toasts, fps });
    log.innerHTML = '<h3><span>Chronicle</span><span class="tg">–</span></h3><ul></ul>';
    log.querySelector('h3')!.addEventListener('click', () => {
      this.logCollapsed = !this.logCollapsed;
      log.classList.toggle('collapsed', this.logCollapsed);
      log.querySelector('.tg')!.textContent = this.logCollapsed ? '+' : '–';
    });
    dice.innerHTML = '<div class="die"></div><div class="die"></div><div class="sum">–</div>';
  }

  setFps(text: string) { this.els.fps.textContent = text; }

  /** Dismissable top banner (e.g. "first time with this expansion?"). Buttons with data-tut call onTut. */
  banner(html: string, onTut: (id: string) => void) {
    document.querySelector('.hh-banner')?.remove();
    const b = h('div', 'hh-banner panel', `<span>${html}</span><button class="x" title="Dismiss">✕</button>`);
    b.querySelector<HTMLButtonElement>('.x')!.onclick = () => b.remove();
    b.querySelectorAll<HTMLButtonElement>('[data-tut]').forEach((x) => (x.onclick = () => { b.remove(); onTut(x.dataset.tut!); }));
    this.root.appendChild(b);
    setTimeout(() => b.remove(), 15000);
  }

  /** `event` is the Keeps & Knights event die: undefined hides it, null shows a blank face. */
  setDice(d: [number, number] | null, event?: EventFace | null) {
    let ev = this.els.dice.querySelector<HTMLElement>('.die.event');
    if (event === undefined) ev?.remove();
    else {
      if (!ev) { ev = h('div', 'die event'); this.els.dice.insertBefore(ev, this.els.dice.firstChild); }
      ev.className = `die event ${event ?? 'blank'}`;
      ev.innerHTML = event ? EVENT_FACE_SVG[event] : '';
      ev.title = event === 'ship' ? 'Event die: the barbarians advance' : event ? `Event die: ${event} gate — progress cards` : 'Event die';
    }
    this.els.dice.classList.toggle('keeps', event !== undefined);
    const faces = this.els.dice.querySelectorAll('.die:not(.event)');
    const layout: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
    faces.forEach((f, i) => {
      f.classList.toggle('red', event !== undefined && i === 1);
      f.innerHTML = '';
      const v = d?.[i] ?? 0;
      for (let c = 0; c < 9; c++) { const dot = h('i'); if (!layout[v]?.includes(c)) dot.style.visibility = 'hidden'; f.appendChild(dot); }
    });
    const sum = this.els.dice.querySelector('.sum')!;
    sum.textContent = d ? String(d[0] + d[1]) : '–';
    sum.classList.toggle('seven', !!d && d[0] + d[1] === 7);
  }

  toast(html: string, color?: string) {
    const t = h('div', 'toast panel', html);
    if (color) t.style.borderColor = color;
    this.els.toasts.appendChild(t);
    while (this.els.toasts.children.length > 4) this.els.toasts.firstChild!.remove();
    setTimeout(() => t.remove(), 3300);
  }

  render(s: GameState, ctx: HudContext) {
    const me = ctx.human;
    const cur = s.current;
    // status
    const pc = PLAYER_COLORS[cur];
    const phaseText: Record<string, string> = {
      setupSettlement: 'placing a settlement', setupRoad: 'placing a road', preRoll: 'about to roll', discard: 'discarding',
      robber: 'moving the robber or pirate', steal: 'choosing a victim', main: 'trading & building', roadBuilding: 'building free roads', gameOver: 'victorious',
      goldPick: 'choosing gold', special: s.specialMode === 'paired' ? 'taking the paired turn' : 'special building', knightMove: 'moving a knight',
      knightDisplaced: 'relocating a knight',
    };
    if (!s.config.tides) phaseText.robber = 'moving the robber';
    const who = cur === me ? 'Your turn' : `${esc(s.players[cur].name)}`;
    this.els.status.innerHTML = `<span class="dot" style="color:${pc};background:${pc}"></span>
      <span>${who} <span class="${ctx.thinking ? 'thinking' : ''}" style="color:var(--muted);font-weight:500">— ${phaseText[s.phase]}</span></span>
      <span class="turn">${s.phase.startsWith('setup') ? 'Setup' : `Round ${Math.ceil(s.turn / s.players.length)}`} · ${s.vpTarget} VP</span>`;

    // controls
    this.els.controls.innerHTML = '';
    const seg = h('div', 'seg');
    ([[1, '1×'], [2, '2×'], [0, 'Instant']] as [Speed, string][]).forEach(([v, l]) => {
      const b = h('button', ctx.speed === v ? 'on' : '', l);
      b.title = 'Bot speed';
      b.onclick = () => this.hd.setSpeed(v);
      seg.appendChild(b);
    });
    const mk = (label: string, title: string, fn: () => void, off = false) => {
      const b = h('button', `icon-btn${off ? ' off' : ''}`, label); b.title = title; b.onclick = fn; return b;
    };
    const mute = mk(ICON_SPEAKER(!ctx.sound), ctx.sound ? 'Mute' : 'Unmute', () => this.hd.toggleMute());
    mute.classList.toggle('muted', !ctx.sound);
    const note = mk('♪', 'Background music', () => this.musicPopover(note));
    note.classList.toggle('off', settings.get().music === 'off');
    const gear = mk(`${ICON_GEAR} Settings`, `Settings (${bindingLabel('openSettings')})`, () => this.hd.openSettings());
    this.els.controls.append(seg, mute, note,
      mk('View', `Reset camera (${bindingLabel('resetCamera')})`, () => this.hd.resetCamera()),
      mk('?', 'Rules, controls & tutorials', () => this.help()),
      gear,
      mk('New', 'New game', () => this.hd.newGame()));
    this.els.fps.classList.toggle('off', !ctx.showFps);

    // players
    this.els.players.innerHTML = '';
    const n = s.players.length;
    this.els.players.classList.toggle('compact', n > 4);
    const special = s.phase === 'special';
    s.players.forEach((p, i) => {
      const pers = ctx.personalities[i];
      const vp = victoryPoints(s, i, i === me || s.phase === 'gameOver');
      const card = h('div', `pcard panel${i === cur ? ' active' : ''}`);
      const devCount = s.keeps ? (s.keeps.progress[i]?.length ?? 0) : p.devCards.length;
      let pair = '';
      if (s.config.grand && n > 4 && !s.phase.startsWith('setup')) {
        if (i === s.roller) pair = '<span class="pair p1" title="Player 1: rolled this round">P1</span>';
        else if (special && i === cur) pair = `<span class="pair p2" title="${s.specialMode === 'paired' ? 'Player 2: paired turn' : 'Special build phase'}">${s.specialMode === 'paired' ? 'P2' : 'SB'}</span>`;
        else if (!special && s.config.turnRule === 'paired' && i === pairedPartner(s, s.roller)) pair = '<span class="pair next" title="Takes the paired turn after this roll">P2</span>';
      }
      const route = s.config.tides ? 'route' : 'road';
      const stats = [
        `<span><b>${totalRes(p.resources)}</b> cards</span>`,
        `<span><b>${devCount}</b> ${s.keeps ? 'prog' : 'dev'}</span>`,
        s.keeps ? '' : `<span><b>${p.knightsPlayed}</b> kn</span>`,
        `<span><b>${p.longestRoad}</b> ${route}</span>`,
        s.config.tides ? `<span><b>${15 - p.shipsLeft}</b> ships</span>` : '',
        ctx.playerExtra?.(i) ?? '',
      ].join('');
      const badges = [
        `<span class="badge ${s.longestRoadOwner === i ? 'on' : ''}">${s.config.tides ? 'Trade Route' : 'Longest Road'}</span>`,
        s.keeps ? '' : `<span class="badge ${s.largestArmyOwner === i ? 'on' : ''}">Largest Army</span>`,
        s.islandBonus[i].length ? `<span class="badge on">Isles ×${s.islandBonus[i].length}</span>` : '',
      ].join('');
      card.innerHTML = `
        <div class="row">
          <div class="sw" style="background:${PLAYER_COLORS[i]}">${esc(p.name[0])}</div>
          <div><div class="nm">${esc(p.name)}${pair}<span class="chip ${pers ? pers.difficulty : 'You'}">${pers ? pers.difficulty : 'You'}</span></div>
          <div class="tt">${pers ? esc(pers.title) : 'Human player'}</div></div>
          <div class="vp">${vp}<small>VP</small></div>
        </div>
        <div class="stats">${stats}</div>
        <div class="badges">${badges}</div>
        ${pers && n <= 4 ? `<div class="last">${esc(ctx.lastAction[i] || pers.blurb)}</div>` : ''}`;
      this.els.players.appendChild(card);
    });

    // log
    const ul = this.els.log.querySelector('ul')!;
    const names = s.players.map((p, i) => [p.name, PLAYER_COLORS[i]] as const);
    ul.innerHTML = s.log.slice(-70).map((line) => {
      let t = esc(line);
      for (const [n, c] of names) t = t.split(esc(n)).join(`<b style="color:${c}">${esc(n)}</b>`);
      return `<li class="${line.startsWith('—') ? 'sep' : ''}">${t}</li>`;
    }).join('');
    ul.scrollTop = ul.scrollHeight;

    // tray: hand + dev cards + actions
    this.els.tray.innerHTML = '';
    const hand = h('div', 'hand panel');
    const res = s.players[me].resources;
    hand.classList.toggle('wide', !!s.keeps);
    for (const r of cardsOf(s)) {
      const c = h('div', `card${res[r] === 0 ? ' zero' : ''}${(COMMODITY_SET as readonly string[]).includes(r) ? ' com' : ''}${res[r] > this.prevHand[r] ? ' bump' : ''}`);
      c.style.background = `linear-gradient(160deg, ${RES_COLORS[r]}, ${shadeHex(RES_COLORS[r], -0.35)})`;
      c.innerHTML = `<img src="${resourceIconURL(r, 64)}" alt=""><div class="lbl">${RES_LABEL[r]}</div><div class="cnt">${res[r]}</div>`;
      c.title = `${RES_LABEL[r]}: ${res[r]}`;
      hand.appendChild(c);
    }
    this.prevHand = { ...res };
    const devs = h('div', 'devs');
    const groups = new Map<string, { type: DevCardType; n: number; fresh: boolean }>();
    for (const d of s.players[me].devCards) {
      const fresh = d.boughtTurn >= s.turn && d.type !== 'vp';
      const key = `${d.type}${fresh ? '-new' : ''}`;
      const g = groups.get(key) ?? { type: d.type, n: 0, fresh };
      g.n++;
      groups.set(key, g);
    }
    const myTurn = cur === me && !ctx.busy;
    for (const g of groups.values()) {
      const el = h('div', `dev${g.fresh ? ' new' : ''}`);
      el.title = `${DEV_LABEL[g.type]} — ${DEV_DESC[g.type]}`;
      el.innerHTML = `<img src="${devIconURL(g.type, 64, '#ffd98e')}" alt=""><div class="lbl">${DEV_LABEL[g.type]}</div>${g.n > 1 ? `<div class="cnt">${g.n}</div>` : ''}`;
      if (g.type !== 'vp' && !g.fresh) {
        const b = h('button', '', 'Play');
        b.disabled = !(myTurn && (s.phase === 'preRoll' || isFullPhase(s)) && playableDev(s, me, g.type));
        b.onclick = () => this.hd.playDev(g.type);
        el.appendChild(b);
      }
      devs.appendChild(el);
    }
    if (!groups.size && !s.keeps) devs.appendChild(h('div', 'empty-devs', 'No development cards'));
    if (!s.keeps) hand.appendChild(devs);
    for (const x of ctx.extraHand ?? []) hand.appendChild(x);

    const actions = h('div', `actions panel${s.keeps ? ' two-row' : ''}`);
    const main = myTurn && isBuildPhase(s);
    const full = myTurn && isFullPhase(s);
    const mkAct = (k: string, label: string, cost: Partial<ResCounts>, enabled: boolean, on: boolean, fn: () => void, key: string) => {
      const b = h('button', `act${on ? ' on' : ''}`, `<span>${label}</span><span class="cost">${costHtml(cost)}</span><kbd>${key}</kbd>`);
      b.dataset.k = k;
      b.disabled = !enabled;
      b.onclick = fn;
      return b;
    };
    const pl = s.players[me];
    const toggle = (m: BuildMode) => () => this.hd.build(ctx.mode === m ? null : m);
    actions.append(
      mkAct('road', 'Road', COSTS.road, main && canAfford(s, me, 'road') && legalRoads(s, me).length > 0, ctx.mode === 'road', toggle('road'), `${bindingLabel('buildRoad')} · ${pl.roadsLeft} left`),
      mkAct('settlement', 'Settlement', COSTS.settlement, main && canAfford(s, me, 'settlement') && legalSettlements(s, me).length > 0, ctx.mode === 'settlement', toggle('settlement'), `${bindingLabel('buildSettlement')} · ${pl.settlementsLeft} left`),
      mkAct('city', 'City', COSTS.city, main && canAfford(s, me, 'city') && legalCities(s, me).length > 0, ctx.mode === 'city', toggle('city'), `${bindingLabel('buildCity')} · ${pl.citiesLeft} left`),
    );
    if (s.config.tides) {
      actions.append(
        mkAct('ship', 'Ship', COSTS.ship, main && canAfford(s, me, 'ship') && legalShips(s, me).length > 0, ctx.mode === 'ship', toggle('ship'), `${bindingLabel('buildShip')} · ${pl.shipsLeft} left`),
        mkAct('moveShip', 'Sail', {}, full && movableShips(s, me).length > 0, ctx.mode === 'moveShip', toggle('moveShip'), s.shipMovedThisTurn ? 'moved' : '1 / turn'),
      );
    }
    if (!s.keeps)
      actions.append(mkAct('dev', 'Dev Card', COSTS.dev, main && canAfford(s, me, 'dev') && s.devDeck.length > 0, false, () => this.hd.buyDev(), `${bindingLabel('devCard')} · ${s.devDeck.length} left`));
    for (const x of ctx.extraActions ?? []) actions.appendChild(x);
    actions.append(mkAct('trade', 'Trade', {}, full && totalRes(res) > 0, false, () => this.hd.openTrade(), s.phase === 'special' ? 'bank only' : bindingLabel('trade')));
    let primary: HTMLButtonElement;
    if (s.phase === 'roadBuilding' && cur === me) {
      primary = h('button', 'primary', 'Done');
      primary.disabled = ctx.busy;
      primary.onclick = () => this.hd.finishRoadBuilding();
    } else if (s.phase === 'special' && cur === me) {
      primary = h('button', 'primary', `${s.specialMode === 'paired' ? 'End Paired Turn' : 'Done Building'} <kbd style="font-size:10px;opacity:.6">${bindingLabel('rollEnd')}</kbd>`);
      primary.dataset.k = 'end';
      primary.disabled = ctx.busy;
      primary.onclick = () => this.hd.endTurn();
    } else if (s.phase === 'preRoll' || cur !== me || s.phase.startsWith('setup')) {
      primary = h('button', 'primary pulse', `Roll Dice <kbd style="font-size:10px;opacity:.6">${bindingLabel('rollEnd')}</kbd>`);
      primary.dataset.k = 'roll';
      primary.disabled = !(myTurn && s.phase === 'preRoll');
      primary.onclick = () => this.hd.roll();
    } else {
      primary = h('button', 'primary', `End Turn <kbd style="font-size:10px;opacity:.6">${bindingLabel('rollEnd')}</kbd>`);
      primary.dataset.k = 'end';
      primary.disabled = !main;
      primary.onclick = () => this.hd.endTurn();
    }
    actions.appendChild(primary);
    this.els.tray.append(hand, actions);
    this.els.hint.innerHTML = ctx.hint;
  }

  // ───────────────────────── modals ─────────────────────────

  modal(build: (m: HTMLElement, close: () => void) => void, dismissable = false): () => void {
    const back = h('div', 'backdrop');
    const m = h('div', 'modal');
    back.appendChild(m);
    const close = () => back.remove();
    if (dismissable) back.addEventListener('click', (e) => { if (e.target === back) close(); });
    build(m, close);
    document.body.appendChild(back);
    return close;
  }

  help() {
    this.modal((m, close) => {
      m.innerHTML = `<h2>How to play</h2>
      <div class="help-grid">
        <div><b>Goal:</b> first to <b>10 victory points</b> on their own turn wins.</div>
        <div><b>Setup:</b> place 2 settlements + roads (snake order). Your 2nd settlement pays its neighbours.</div>
        <div><b>Each turn:</b> roll 2 dice — every hex with that number pays adjacent settlements 1 card, cities 2.</div>
        <div><b>Roll a 7:</b> anyone with &gt;7 cards discards half; move the robber and steal a card.</div>
        <div><b>Build:</b> Road (lumber+brick), Settlement (lumber+brick+wool+grain), City (3 ore+2 grain), Dev card (ore+wool+grain).</div>
        <div><b>Distance rule:</b> settlements need 2 edges between them and must touch your road.</div>
        <div><b>Trade:</b> 4:1 with the bank, 3:1/2:1 at ports you own, or haggle with the bots.</div>
        <div><b>Awards:</b> Longest Road (5+) and Largest Army (3+ knights) are worth 2 VP each.</div>
        <div><b>Camera:</b> drag to orbit, right-drag to pan, scroll to zoom.</div>
        <div><b>Keys:</b> ${bindingLabel('panUp')}${bindingLabel('panLeft')}${bindingLabel('panDown')}${bindingLabel('panRight')} pan · ${bindingLabel('rotateLeft')}/${bindingLabel('rotateRight')} rotate · ${bindingLabel('rollEnd')} roll/end · ${bindingLabel('trade')} trade · ${bindingLabel('buildRoad')}–${bindingLabel('devCard')} build · ${bindingLabel('openSettings')} settings. Rebind in Settings.</div>
      </div><div class="sub">Interactive tutorials</div><div class="tut-grid" style="margin-top:8px">${TUTORIALS.map((t) => `<button class="tut-pick" data-tut="${t.id}"><b>${t.title}</b><span>${t.blurb}</span><em class="tut-start">Start ▸</em></button>`).join('')}</div>
      <div class="btns"><button class="btn gold" data-dismiss>Got it</button></div>`;
      m.querySelector('[data-dismiss]')!.addEventListener('click', close);
      m.querySelectorAll<HTMLButtonElement>('[data-tut]').forEach((b) => (b.onclick = () => { close(); this.hd.startTutorial(b.dataset.tut!); }));
    }, true);
  }

  confirmOffer(fromName: string, color: string, youGive: ResCounts, youGet: ResCounts, canAccept: boolean): Promise<boolean> {
    return new Promise((resolve) => {
      this.modal((m, close) => {
        m.innerHTML = `<h2 style="color:${color}">${esc(fromName)} proposes a trade</h2>
          <div class="offer-line">You give: ${resList(youGive)}</div>
          <div class="offer-line">You get: ${resList(youGet)}</div>
          ${canAccept ? '' : '<p>You don\'t have the cards for this deal.</p>'}
          <div class="btns"><button class="btn" data-a="no">Decline</button><button class="btn gold" data-a="yes" ${canAccept ? '' : 'disabled'}>Accept</button></div>`;
        m.querySelector('[data-a="no"]')!.addEventListener('click', () => { close(); resolve(false); });
        m.querySelector('[data-a="yes"]')!.addEventListener('click', () => { close(); resolve(true); });
      });
    });
  }

  private stepperRow(container: HTMLElement, values: ResCounts, max: (r: Card) => number, onChange: () => void, cards: readonly Card[] = RESOURCES) {
    const row = h('div', `res-row${cards.length > 5 ? ' wide' : ''}`);
    for (const r of cards) {
      const st = h('div', 'stepper');
      const face = h('div', 'face');
      face.style.background = `linear-gradient(160deg, ${RES_COLORS[r]}, ${shadeHex(RES_COLORS[r], -0.35)})`;
      const draw = () => { face.innerHTML = `<img src="${resourceIconURL(r, 64)}"><span class="have">${max(r) >= 99 ? '' : `/${max(r)}`}</span><span class="n">${values[r]}</span>`; };
      draw();
      const pm = h('div', 'pm');
      const minus = h('button', '', '−'), plus = h('button', '', '+');
      minus.onclick = () => { if (values[r] > 0) { values[r]--; draw(); onChange(); } };
      plus.onclick = () => { if (values[r] < max(r)) { values[r]++; draw(); onChange(); } };
      pm.append(minus, plus);
      st.append(face, pm);
      row.appendChild(st);
    }
    container.appendChild(row);
  }

  discard(s: GameState, p: number): Promise<ResCounts> {
    const need = discardAmount(s, p);
    const have = s.players[p].resources;
    return new Promise((resolve) => {
      this.modal((m, close) => {
        const pick = emptyRes();
        m.innerHTML = `<h2>The robber strikes!</h2><p>You hold ${totalRes(have)} cards. Choose <b>${need}</b> to discard.</p>`;
        const btn = h('button', 'btn gold', `Discard 0/${need}`) as HTMLButtonElement;
        btn.disabled = true;
        this.stepperRow(m, pick, (r) => have[r], () => {
          const n = totalRes(pick);
          btn.textContent = `Discard ${n}/${need}`;
          btn.disabled = n !== need;
        }, cardsOf(s));
        const btns = h('div', 'btns');
        btns.appendChild(btn);
        m.appendChild(btns);
        btn.onclick = () => { close(); resolve(pick); };
      });
    });
  }

  chooseResources(title: string, text: string, count: number, bank: ResCounts): Promise<Resource[]> {
    return new Promise((resolve) => {
      this.modal((m, close) => {
        const picks: Resource[] = [];
        m.innerHTML = `<h2>${title}</h2><p>${text}</p>`;
        const row = h('div', 'res-row');
        const chosen = h('div', 'offer-line');
        const ok = h('button', 'btn gold', 'Confirm') as HTMLButtonElement;
        ok.disabled = true;
        const refresh = () => {
          chosen.innerHTML = picks.length ? `Chosen: ${picks.map((r) => icon(r, 24)).join(' ')}` : 'Chosen: —';
          ok.disabled = picks.length !== count;
        };
        for (const r of RESOURCES) {
          const b = h('button', 'res-pick', `<img src="${resourceIconURL(r, 64)}">${RES_LABEL[r]}`) as HTMLButtonElement;
          b.style.background = RES_COLORS[r];
          b.disabled = bank[r] <= 0;
          b.onclick = () => {
            if (picks.length >= count) picks.shift();
            picks.push(r);
            refresh();
          };
          row.appendChild(b);
        }
        const clear = h('button', 'btn', 'Clear');
        clear.onclick = () => { picks.length = 0; refresh(); };
        const btns = h('div', 'btns');
        btns.append(clear, ok);
        m.append(row, chosen, btns);
        refresh();
        ok.onclick = () => { close(); resolve([...picks]); };
      });
    });
  }

  chooseVictim(s: GameState, candidates: number[]): Promise<number> {
    return new Promise((resolve) => {
      this.modal((m, close) => {
        m.innerHTML = '<h2>Steal a card</h2><p>Choose whose card the robber takes.</p>';
        for (const c of candidates) {
          const b = h('button', 'btn victim', `<span class="sw" style="width:16px;height:16px;border-radius:50%;background:${PLAYER_COLORS[c]}"></span>
            <span style="flex:1">${esc(s.players[c].name)}</span><span>${totalRes(s.players[c].resources)} cards · ${victoryPoints(s, c, false)} VP</span>`);
          b.onclick = () => { close(); resolve(c); };
          m.appendChild(b);
        }
      });
    });
  }

  /**
   * Trade window. Bank tab executes immediately via onBank; the player tab asks
   * `evaluate` for each bot's verdict and lets the user close a deal via onDeal.
   */
  trade(
    s: GameState, me: number,
    onBank: (give: Card, get: Card) => void,
    evaluate: (give: ResCounts, get: ResCounts) => { player: number; accept: boolean; reason: string }[],
    onDeal: (partner: number, give: ResCounts, get: ResCounts) => void,
  ) {
    const cards = cardsOf(s);
    const noPlayers = !playerTradesOn(s);
    const bankOnly = s.phase !== 'main' || noPlayers;
    this.modal((m, close) => {
      let tab: 'bank' | 'players' = 'bank';
      const draw = () => {
        m.innerHTML = `<h2>Trade</h2>${noPlayers ? '<p class="note">Player trading is disabled for this match: bank &amp; harbour trades only.</p>' : bankOnly ? '<p class="note">Paired turn: bank &amp; harbour trades only.</p>' : ''}`;
        m.classList.toggle('wide', cards.length > 5);
        const tabs = h('div', 'tabs');
        for (const [k, l] of (bankOnly ? [['bank', 'Bank & Ports']] : [['bank', 'Bank & Ports'], ['players', 'Offer to Rivals']]) as ['bank' | 'players', string][]) {
          const b = h('button', tab === k ? 'on' : '', l);
          b.onclick = () => { tab = k; draw(); };
          tabs.appendChild(b);
        }
        m.appendChild(tabs);
        const have = s.players[me].resources;
        if (tab === 'bank') {
          let give: Card | null = null, get: Card | null = null;
          m.appendChild(h('div', 'sub', 'You give'));
          const giveRow = h('div', `res-row${cards.length > 5 ? ' wide' : ''}`);
          const getRow = h('div', `res-row${cards.length > 5 ? ' wide' : ''}`);
          const go = h('button', 'btn gold', 'Trade') as HTMLButtonElement;
          const refresh = () => {
            giveRow.querySelectorAll('.res-pick').forEach((b) => b.classList.toggle('sel', (b as HTMLElement).dataset.r === give));
            getRow.querySelectorAll('.res-pick').forEach((b) => b.classList.toggle('sel', (b as HTMLElement).dataset.r === get));
            go.disabled = !give || !get || give === get;
            go.innerHTML = give && get ? `Trade ${tradeRatio(s, me, give)} ${RES_LABEL[give]} → 1 ${RES_LABEL[get]}` : 'Trade';
          };
          for (const r of cards) {
            const ratio = tradeRatio(s, me, r);
            const b = h('button', 'res-pick', `<span class="ratio">${ratio}:1</span><img src="${resourceIconURL(r, 64)}">${have[r]} held`) as HTMLButtonElement;
            b.dataset.r = r;
            b.style.background = RES_COLORS[r];
            b.disabled = have[r] < ratio;
            b.onclick = () => { give = r; refresh(); };
            giveRow.appendChild(b);
            const g = h('button', 'res-pick', `<img src="${resourceIconURL(r, 64)}">${RES_LABEL[r]}`) as HTMLButtonElement;
            g.dataset.r = r;
            g.style.background = RES_COLORS[r];
            g.disabled = s.bank[r] <= 0;
            g.onclick = () => { get = r; refresh(); };
            getRow.appendChild(g);
          }
          m.append(giveRow, h('div', 'sub', 'You receive'), getRow);
          const btns = h('div', 'btns');
          const done = h('button', 'btn', 'Close'); done.dataset.dismiss = '';
          done.onclick = close;
          btns.append(done, go);
          m.appendChild(btns);
          go.onclick = () => { if (give && get) { onBank(give, get); draw(); } };
          refresh();
        } else {
          const give = emptyRes(), get = emptyRes();
          m.appendChild(h('div', 'sub', 'You give'));
          const resp = h('div', 'responses');
          const ask = h('button', 'btn gold', 'Propose') as HTMLButtonElement;
          const upd = () => { ask.disabled = totalRes(give) === 0 || totalRes(get) === 0 || CARDS.some((r) => give[r] > 0 && get[r] > 0); resp.innerHTML = ''; };
          this.stepperRow(m, give, (r) => have[r], upd, cards);
          m.appendChild(h('div', 'sub', 'You want'));
          this.stepperRow(m, get, () => 99, upd, cards);
          const btns = h('div', 'btns');
          const done = h('button', 'btn', 'Close'); done.dataset.dismiss = '';
          done.onclick = close;
          btns.append(done, ask);
          m.append(resp, btns);
          upd();
          ask.onclick = () => {
            resp.innerHTML = '';
            for (const v of evaluate({ ...give }, { ...get })) {
              const row = h('div', `resp${v.accept ? ' yes' : ''}`, `<span class="sw" style="background:${PLAYER_COLORS[v.player]}"></span>
                <b>${esc(s.players[v.player].name)}</b><span class="say">“${esc(v.reason)}”</span>`);
              if (v.accept) {
                const b = h('button', 'btn gold', 'Deal');
                b.style.padding = '5px 12px';
                b.onclick = () => { onDeal(v.player, { ...give }, { ...get }); close(); };
                row.appendChild(b);
              }
              resp.appendChild(row);
            }
          };
        }
      };
      draw();
    }, true);
  }

  /** Quick music picker anchored under the ♪ button. */
  private musicPopover(btn: HTMLElement) {
    const old = document.querySelector('.music-pop');
    old?.remove();
    if (old) return;
    const pop = h('div', 'music-pop');
    const r = btn.getBoundingClientRect();
    pop.style.top = `${r.bottom + 6}px`;
    pop.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
    const draw = () => {
      const custom = settings.get().music === 'custom';
      pop.innerHTML = '<div class="mp-h">Music</div>' + musicPicker(settings.get().music) +
        (custom ? '<button class="btn mp-custom">Custom source settings…</button>' : '');
      bindLookButtons(pop, () => { draw(); this.hd.uiClick?.(); });
      pop.querySelector<HTMLButtonElement>('.mp-custom')?.addEventListener('click', () => { pop.remove(); this.hd.openSettings(); });
    };
    draw();
    document.body.appendChild(pop);
    const away = (e: PointerEvent) => { if (!pop.contains(e.target as Node) && e.target !== btn) { pop.remove(); window.removeEventListener('pointerdown', away, true); } };
    window.addEventListener('pointerdown', away, true);
  }

  /**
   * New Game setup: player count, expansions (combinable), turn rule, seed. Shows the resulting
   * victory target and rival line-up live, and offers the matching quick tutorials.
   */
  showNewGame(
    personalities: Personality[], initial: NewGameChoice,
    onStart: (c: NewGameChoice) => void, onTutorial: (id: string) => void, seen: string[],
  ) {
    document.querySelector('.start')?.remove();
    const wrap = h('div', 'start');
    const m = h('div', 'modal newgame');
    const c: NewGameChoice = { ...initial, config: { ...initial.config } };
    wrap.appendChild(m);
    document.body.appendChild(wrap);
    const vpFor = (cfg: GameConfig) => cfg.keeps ? (cfg.tides ? 15 : 13) : cfg.tides ? ({ horizons: 14, four: 13, mist: 12 } as const)[cfg.tides] : 10;
    const draw = () => {
      const cfg = c.config;
      const bots = personalities.slice(0, c.players - 1);
      const mods = [cfg.tides ? 'tides' : '', cfg.keeps ? 'keeps' : '', c.players > 4 ? 'grand' : ''].filter(Boolean);
      const unseen = mods.filter((x) => !seen.includes(x));
      const scen = (id: string, name: string, blurb: string) => `<button class="opt${cfg.tides === id ? ' on' : ''}" data-scen="${id}"><b>${name}</b><span>${blurb}</span></button>`;
      m.innerHTML = `<h1>HEXHAVEN</h1><div class="tag">Settle the island. Trade, build, and outwit your rivals.</div>
        <div class="ng-grid">
          <section>
            <h3>Table</h3>
            <div class="seg big">${[4, 5, 6].map((n) => `<button data-players="${n}" class="${c.players === n ? 'on' : ''}">${n} players</button>`).join('')}</div>
            <div class="rule ${c.players > 4 ? '' : 'dim'}"><span>Grand Table turns</span>
              <div class="seg">${(['paired', 'sbp'] as const).map((r) => `<button data-rule="${r}" class="${cfg.turnRule === r ? 'on' : ''}" ${c.players > 4 ? '' : 'disabled'}>${r === 'paired' ? 'Paired Players' : 'Special Build'}</button>`).join('')}</div></div>
            <div class="rule"><span title="Bank 4:1 and harbour trades always work">Allow Player-to-Player Trading</span>
              <div class="seg">${([true, false] as const).map((v) => `<button data-ptrade="${v ? 1 : 0}" class="${(cfg.allowPlayerTrading !== false) === v ? 'on' : ''}">${v ? 'On' : 'Off'}</button>`).join('')}</div></div>
            ${cfg.allowPlayerTrading === false ? '<div class="ng-note">No offers to or from rivals this match. Bank &amp; harbour trades still work.</div>' : ''}
            <div class="ng-theme"><span>Board theme</span>${swatches('theme', settings.get().theme, true)}</div>
            <label class="nm-row">Your name <input id="pname" value="${esc(c.name)}" maxlength="14"></label>
            <label class="nm-row">Island seed <input id="pseed" value="${c.seed}"></label>
          </section>
          <section>
            <h3>Tides &amp; Isles <small>seafaring</small></h3>
            <div class="opts">
              <button class="opt${cfg.tides === null ? ' on' : ''}" data-scen=""><b>Off</b><span>Classic single island</span></button>
              ${scen('horizons', 'New Horizons', 'Home isle + gold-rich outer islets. +2 VP per new island.')}
              ${scen('four', 'Archipelago of Four', 'Four islands, two homes each. +2 VP per new island.')}
              ${scen('mist', 'The Mistlands', 'Sail into the fog — every revealed land pays out.')}
            </div>
          </section>
          <section>
            <h3>Keeps &amp; Knights <small>cities &amp; barbarians</small></h3>
            <button class="opt toggle${cfg.keeps ? ' on' : ''}" data-keeps><b>${cfg.keeps ? 'On' : 'Off'}</b><span>Commodities, city improvements, knights, walls, progress cards and the barbarian fleet.</span></button>
            <div class="vpgoal">Victory at <b>${vpFor(cfg)} VP</b></div>
            ${unseen.length ? `<div class="first-time">First time with ${unseen.map((x) => TUTORIALS.find((t) => t.id === x)?.title ?? x).join(' &amp; ')}? ${unseen.map((x) => `<button class="link" data-tut="${x}">Quick tutorial</button>`).join(' ')}</div>` : ''}
          </section>
        </div>
        <div class="rivals r${bots.length}">${bots.map((p, i) => `<div class="rival"><div class="nm"><span class="sw" style="background:${PLAYER_COLORS[i + 1]}"></span>${esc(p.name)}
          <span class="chip ${p.difficulty}" style="font-size:9px;padding:2px 6px;border-radius:5px">${p.difficulty}</span></div>
          <div class="tt" style="font-size:12px;color:var(--gold)">${esc(p.title)}</div><p>${esc(p.blurb)}</p></div>`).join('')}</div>
        <div class="ng-foot"><button class="btn" data-tut="base">How to play</button><button class="primary go">Set Sail</button></div>`;
      const read = () => {
        c.name = (m.querySelector('#pname') as HTMLInputElement).value.trim() || 'Wanderer';
        const sd = parseInt((m.querySelector('#pseed') as HTMLInputElement).value, 10);
        if (Number.isFinite(sd)) c.seed = sd;
      };
      m.querySelectorAll<HTMLButtonElement>('[data-players]').forEach((b) => (b.onclick = () => { read(); c.players = +b.dataset.players!; draw(); }));
      m.querySelectorAll<HTMLButtonElement>('[data-rule]').forEach((b) => (b.onclick = () => { read(); c.config.turnRule = b.dataset.rule as 'paired' | 'sbp'; draw(); }));
      m.querySelectorAll<HTMLButtonElement>('[data-ptrade]').forEach((b) => (b.onclick = () => { read(); c.config.allowPlayerTrading = b.dataset.ptrade === '1'; draw(); }));
      m.querySelectorAll<HTMLButtonElement>('[data-scen]').forEach((b) => (b.onclick = () => { read(); c.config.tides = (b.dataset.scen || null) as GameConfig['tides']; draw(); }));
      bindLookButtons(m, () => { read(); draw(); });
      m.querySelector<HTMLButtonElement>('[data-keeps]')!.onclick = () => { read(); c.config.keeps = !c.config.keeps; draw(); };
      m.querySelectorAll<HTMLButtonElement>('[data-tut]').forEach((b) => (b.onclick = () => { read(); onTutorial(b.dataset.tut!); }));
      const go = () => { read(); wrap.remove(); onStart(c); };
      m.querySelector<HTMLButtonElement>('.go')!.onclick = go;
      m.querySelector('#pname')!.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') go(); });
    };
    draw();
  }

  /** Final standings with columns for the expansions in play. */
  private rankTable(s: GameState, rows: { p: GameState['players'][number]; i: number; vp: number }[]): string {
    const cols: [string, (i: number) => string][] = [
      ['Settl.', (i) => String(s.buildings.filter((b) => b && b.player === i && !b.city).length)],
      ['Cities', (i) => String(s.buildings.filter((b) => b && b.player === i && b.city).length)],
      [s.config.tides ? 'Route' : 'Road', (i) => `${s.longestRoadOwner === i ? '★ ' : ''}${s.players[i].longestRoad}`],
    ];
    if (s.config.tides) cols.push(['Ships', (i) => String(15 - s.players[i].shipsLeft)], ['Isles', (i) => String(s.islandBonus[i].length)]);
    if (s.keeps) {
      const k = s.keeps;
      cols.push(
        ['Knights', (i) => String(k.knights.reduce((a, kn) => a + (kn && kn.player === i ? kn.level : 0), 0))],
        ['Metro', (i) => String(k.metropolis.filter((v) => v >= 0 && s.buildings[v]?.player === i).length)],
        ['Defender', (i) => String(k.defender[i])],
        ['Progress VP', (i) => String(k.progressVP[i])],
      );
    } else cols.push(['VP cards', (i) => String(s.players[i].devCards.filter((c) => c.type === 'vp').length)], ['Army', (i) => `${s.largestArmyOwner === i ? '★ ' : ''}${s.players[i].knightsPlayed}`]);
    return `<tr><th>Player</th><th>VP</th>${cols.map(([h]) => `<th>${h}</th>`).join('')}</tr>` +
      rows.map(({ p, i, vp }) => `<tr><td><b style="color:${PLAYER_COLORS[i]}">${esc(p.name)}</b></td><td><b>${vp}</b></td>${cols.map(([, f]) => `<td>${f(i)}</td>`).join('')}</tr>`).join('');
  }

  showGameOver(s: GameState, me: number, onAgain: () => void) {
    const w = s.winner!;
    this.modal((m, close) => {
      const rows = s.players.map((p, i) => ({ p, i, vp: victoryPoints(s, i) })).sort((a, b) => b.vp - a.vp);
      m.innerHTML = `<h2 style="color:${PLAYER_COLORS[w]}">${w === me ? 'Victory!' : `${esc(s.players[w].name)} wins`}</h2>
        <p>${w === me ? 'The island bows to its new ruler.' : 'The island has chosen another ruler. Try again?'}</p>
        <table class="rank">${this.rankTable(s, rows)}</table>
        <div class="btns"><button class="btn" data-a="view">View board</button><button class="btn gold" data-a="again">Play again</button></div>`;
      m.querySelector('[data-a="view"]')!.addEventListener('click', close);
      m.querySelector('[data-a="again"]')!.addEventListener('click', () => { close(); onAgain(); });
    });
  }
}

function shadeHex(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(Math.min(255, Math.max(0, k < 0 ? c * (1 + k) : c + (255 - c) * k)));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

export { hasRes };
