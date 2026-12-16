// Keeps & Knights presentation: barbarian track, city improvements, progress-card hand,
// knight/wall actions, board pieces (knights, walls, metropolises, merchant) and event toasts.
import {
  CARDS, COMMODITIES, COSTS, RESOURCES, canAfford, isBuildPhase, isFullPhase, validate,
  type Action, type Card, type GameEvent, type GameState, type ProgressParams, type ProgressType, type Track,
} from '../engine';
import * as K from '../engine/keeps';
import type { Sfx } from '../audio/sfx';
import type { BoardScene, PickMode } from '../scene/BoardScene';
import { TILE_TOP, hexCenter, vertexPos } from '../scene/layout';
import { PLAYER_COLORS, knightGeometry, makePiece, merchantGeometry, metropolisGeometry, wallGeometry } from '../scene/pieces';
import { bindingLabel } from '../settings';
import { costHtml, type BuildMode, type Hud, type HudContext } from './hud';
import { RES_COLORS, RES_LABEL, resourceIconURL } from './icons';

export const TRACK_COLORS: Record<Track, string> = { 0: '#e0b23a', 1: '#3b6fd1', 2: '#3f9a4a' };

export interface KeepsBridge {
  state(): GameState;
  human: number;
  scene: BoardScene;
  hud: Hud;
  sfx: Sfx;
  hudRoot: HTMLElement;
  act(a: Action): void;
  setMode(m: BuildMode): void;
  mode(): BuildMode;
  busy(): boolean;
  setHint(html: string): void;
  mul(): number;
  rebuildBoard(): void;
}

const h = <T extends keyof HTMLElementTagNameMap>(tag: T, cls = '', html = ''): HTMLElementTagNameMap[T] => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html) el.innerHTML = html;
  return el;
};
const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const comIcon = (c: Card, size = 18) => `<img class="com-ico" src="${resourceIconURL(c, 32)}" style="width:${size}px;height:${size}px;background:${RES_COLORS[c]}" alt="${RES_LABEL[c]}">`;

const SHIP_SVG = '<svg viewBox="0 0 24 24"><path d="M3 15h18l-3 5H6z" fill="#2a1d14"/><path d="M12 3v11M12 4l7 9h-7M12 6l-6 7h6" fill="#c84a3a" stroke="#2a1d14" stroke-width="1.1"/></svg>';

export class KeepsUI {
  private panel: HTMLElement | null = null;
  private moveFrom = -1;
  /** Partially-chosen hexes for the Inventor. */
  private inventorFirst = -1;

  constructor(private b: KeepsBridge) {
    b.scene.syncExtras = (s) => this.sync(s);
  }

  private get s() { return this.b.state(); }

  // ───────────────────────── HUD contributions ─────────────────────────

  context(s: GameState): Partial<HudContext> {
    this.renderPanel(s);
    if (!s.keeps) return {};
    return { extraActions: this.actions(s), extraHand: [this.progressHand(s)], playerExtra: (i) => this.playerExtra(s, i) };
  }

  private playerExtra(s: GameState, i: number): string {
    const k = s.keeps!;
    const str = K.activeStrength(s, i);
    const total = K.knightsOf(s, i).reduce((a, x) => a + x.k.level, 0);
    const bits = [`<span title="Knight strength: active / total"><b>${str}</b>/${total} kn</span>`];
    if (k.defender[i]) bits.push(`<span class="badge on" title="Defender of the Isle">🛡 ×${k.defender[i]}</span>`);
    const metros = K.TRACKS.filter((t) => K.metropolisOwner(s, t) === i);
    if (metros.length) bits.push(metros.map((t) => `<span class="badge on" style="border-color:${TRACK_COLORS[t]}" title="${K.TRACK_NAME[t]} metropolis">♜ ${K.TRACK_NAME[t]}</span>`).join(''));
    if (k.merchant?.player === i) bits.push('<span class="badge on" title="Holds the merchant (+1 VP)">Merchant</span>');
    if (k.progressVP[i]) bits.push(`<span class="badge on" title="Revealed VP progress cards">★ ×${k.progressVP[i]}</span>`);
    return bits.join('');
  }

  private actions(s: GameState): HTMLElement[] {
    const me = this.b.human;
    const myTurn = s.current === me && !this.b.busy();
    const build = myTurn && isBuildPhase(s);
    const full = myTurn && isFullPhase(s);
    const mode = this.b.mode();
    const mine = K.knightsOf(s, me);
    const mk = (k: string, label: string, cost: Partial<Record<Card, number>>, enabled: boolean, m: BuildMode, key: string, title: string) => {
      const btn = h('button', `act${mode === m ? ' on' : ''}`, `<span>${label}</span><span class="cost">${costHtml(cost)}</span><kbd>${key}</kbd>`);
      btn.dataset.k = k;
      btn.disabled = !enabled;
      btn.title = title;
      btn.onclick = () => this.b.setMode(mode === m ? null : m);
      return btn;
    };
    const canHire = build && canAfford(s, me, 'knight') && K.knightCount(s, me, 1) < K.KNIGHTS_PER_LEVEL && K.legalKnightSpots(s, me).length > 0;
    const canAct = build && s.players[me].resources.wheat > 0 && mine.some((x) => !x.k.active);
    const canProm = build && canAfford(s, me, 'promote') && mine.some((x) => K.canPromote(s, me, x.v));
    const canRide = full && mine.some((x) => K.knightCanAct(s, me, x.v) && K.knightMoves(s, me, x.v).length > 0);
    const canChase = full && K.robberChaseSpots(s, me).length > 0;
    const canWall = build && s.players[me].resources.brick >= 2 && K.legalWalls(s, me).length > 0;
    return [
      mk('knight', 'Knight', COSTS.knight, canHire, 'knight', `${bindingLabel('knight')} · ${K.KNIGHTS_PER_LEVEL - K.knightCount(s, me, 1)} basic left`, 'Raise a basic knight on your road network'),
      mk('activate', 'Activate', COSTS.activate, canAct, 'activate', `${mine.filter((x) => !x.k.active).length} idle`, 'Activate a knight (grain) so it defends and can act'),
      mk('promote', 'Promote', COSTS.promote, canProm, 'promote', 'rank up', 'Promote a knight (Mighty needs Politics 3)'),
      mk('moveKnight', 'Ride', {}, canRide, 'moveKnight', 'move', 'Ride an active knight along your roads; land on a weaker rival knight to drive it off'),
      mk('chase', 'Chase', {}, canChase, 'chase', 'robber', 'An active knight beside the robber chases it away (you then move it)'),
      mk('wall', 'Wall', COSTS.wall, canWall, 'wall', `${bindingLabel('cityWall')} · ${K.MAX_WALLS - K.wallCount(s, me)} left`, 'City wall: +2 hand limit'),
    ];
  }

  private progressHand(s: GameState): HTMLElement {
    const me = this.b.human;
    const k = s.keeps!;
    const box = h('div', 'progress');
    const hand = k.progress[me];
    box.innerHTML = `<div class="ph">Progress <small>${hand.length}/${K.MAX_PROGRESS_HAND}</small></div>`;
    const list = h('div', 'plist');
    const myTurn = s.current === me && !this.b.busy();
    if (!hand.length) list.appendChild(h('div', 'empty-devs', 'No progress cards — improve your cities and watch the gates.'));
    hand.forEach((card, idx) => {
      const info = K.PROGRESS[card];
      const el = h('div', 'pcardk');
      el.style.setProperty('--tc', TRACK_COLORS[info.track]);
      el.title = `${info.name} — ${info.text}`;
      el.innerHTML = `<b>${info.name}</b><span>${info.text}</span>`;
      const ok = myTurn && (info.preRoll ? s.phase === 'preRoll' : isFullPhase(s));
      const btn = h('button', '', 'Play');
      btn.disabled = !ok;
      btn.onclick = () => void this.playProgress(card);
      el.appendChild(btn);
      el.dataset.i = String(idx);
      list.appendChild(el);
    });
    box.appendChild(list);
    return box;
  }

  /** Floating panel: barbarian track + the human's city improvements. */
  private renderPanel(s: GameState) {
    this.b.hudRoot.classList.toggle('keeps-on', !!s.keeps);
    if (!s.keeps) { this.panel?.remove(); this.panel = null; return; }
    if (!this.panel || !this.panel.isConnected) {
      this.panel = h('div', 'keeps-panel panel');
      this.b.hudRoot.appendChild(this.panel);
    }
    const k = s.keeps;
    const me = this.b.human;
    const str = K.barbarianStrength(s), def = K.defenseStrength(s);
    const slots = Array.from({ length: K.BARBARIAN_STEPS + 1 }, (_, i) =>
      `<i class="${i === k.barbarian ? 'ship' : i < k.barbarian ? 'past' : ''}${i === K.BARBARIAN_STEPS ? ' land' : ''}">${i === k.barbarian ? SHIP_SVG : ''}</i>`).join('');
    const danger = k.barbarian >= 5 ? (def < str ? ' danger' : ' ready') : '';
    const myTurn = s.current === me && !this.b.busy() && isBuildPhase(s);
    const rows = K.TRACKS.map((t) => {
      const lvl = k.improvements[me][t];
      const com = K.TRACK_COMMODITY[t];
      const holder = K.metropolisOwner(s, t);
      const pips = [1, 2, 3, 4, 5].map((l) => `<i class="${l <= lvl ? 'on' : ''}${l === 3 ? ' perk' : ''}${l >= 4 ? ' metro' : ''}"></i>`).join('');
      const can = myTurn && !validate(s, { type: 'improve', track: t });
      const lead = s.players.map((_, i) => k.improvements[i][t]);
      const best = Math.max(...lead);
      return `<div class="trk" style="--tc:${TRACK_COLORS[t]}" title="${K.TRACK_NAME[t]} — level 3: ${K.LEVEL3_ABILITY[t]}. Level 4+: metropolis (+2 VP).">
        <span class="tn">${comIcon(com, 16)}${K.TRACK_NAME[t]}</span>
        <span class="lv">${pips}</span>
        <span class="bn">${lvl ? K.IMPROVEMENT_NAMES[t][lvl] : '—'}${holder >= 0 ? ` <b class="crown" style="color:${PLAYER_COLORS[holder]}" title="${esc(s.players[holder].name)} holds the metropolis">♜</b>` : ''}${best > lvl ? ` <small title="Highest rival level">top ${best}</small>` : ''}</span>
        <button class="imp" data-track="${t}" ${can ? '' : 'disabled'} title="Improve: ${lvl + 1} ${RES_LABEL[com]}">${lvl >= 5 ? 'max' : `+ ${lvl + 1}${comIcon(com, 14)}`}</button>
      </div>`;
    }).join('');
    this.panel.innerHTML = `
      <div class="barb-track${danger}" title="Barbarian fleet: on a ship face it sails one step. At the shore it attacks: cities (${str}) vs. active knights (${def}).">
        <div class="bh"><span>Barbarians</span><span class="vs"><b>${str}</b> cities <em>vs</em> <b>${def}</b> knights</span></div>
        <div class="slots">${slots}</div>
      </div>
      <div class="improve"><div class="bh"><span>City improvements</span><span class="vs">${K.cityCount(s, me) ? '' : 'needs a city'}</span></div>${rows}</div>`;
    this.panel.querySelectorAll<HTMLButtonElement>('.imp').forEach((btn) => {
      btn.onclick = () => this.b.act({ type: 'improve', track: Number(btn.dataset.track) as Track });
    });
  }

  // ───────────────────────── interaction ─────────────────────────

  private pick(m: Omit<PickMode, 'color'>) { this.b.scene.setPickMode({ ...m, color: PLAYER_COLORS[this.b.human] }); }

  /** Handle a Keeps build mode. Returns false if nothing can be done. */
  mode(m: NonNullable<BuildMode>): boolean {
    const s = this.s;
    if (!s.keeps) return false;
    const me = this.b.human;
    const mine = K.knightsOf(s, me);
    this.moveFrom = -1;
    switch (m) {
      case 'knight':
        this.pick({ kind: 'vertex', ghost: 'knight', targets: K.legalKnightSpots(s, me), onPick: (v) => this.b.act({ type: 'hireKnight', vertex: v }) });
        return true;
      case 'activate':
        this.pick({ kind: 'vertex', ghost: 'knight', targets: mine.filter((x) => !x.k.active).map((x) => x.v), onPick: (v) => this.b.act({ type: 'activateKnight', vertex: v }) });
        return true;
      case 'promote':
        this.pick({ kind: 'vertex', ghost: 'knight', targets: mine.filter((x) => K.canPromote(s, me, x.v)).map((x) => x.v), onPick: (v) => this.b.act({ type: 'promoteKnight', vertex: v }) });
        return true;
      case 'wall':
        this.pick({ kind: 'vertex', ghost: 'wall', targets: K.legalWalls(s, me), onPick: (v) => this.b.act({ type: 'buildWall', vertex: v }) });
        return true;
      case 'moveKnight': {
        const ready = mine.filter((x) => K.knightCanAct(s, me, x.v) && K.knightMoves(s, me, x.v).length > 0).map((x) => x.v);
        this.pick({
          kind: 'vertex', ghost: 'knight', targets: ready, onPick: (from) => {
            this.moveFrom = from;
            this.b.setHint('Click a spot along your roads (a weaker rival knight there is driven off). <span style="opacity:.7">Esc to cancel</span>');
            this.pick({ kind: 'vertex', ghost: 'knight', targets: K.knightMoves(s, me, from), onPick: (to) => this.b.act({ type: 'moveKnight', from, to }) });
          },
        });
        return true;
      }
      case 'chase': {
        const spots = K.robberChaseSpots(s, me);
        if (!spots.length) return false;
        this.pick({ kind: 'vertex', ghost: 'knight', targets: spots, onPick: (v) => this.b.act({ type: 'chaseRobber', vertex: v }) });
        return true;
      }
      default:
        return false;
    }
  }

  /** Human must re-place a displaced knight. Returns true if handled. */
  setupHuman(): boolean {
    const s = this.s;
    if (s.phase !== 'knightDisplaced') return false;
    const spots = K.relocationSpots(s);
    if (!spots.length) { this.b.act({ type: 'relocateKnight', vertex: null }); return true; }
    this.b.setHint('Your knight was driven off — choose a new spot along your roads.');
    this.pick({ kind: 'vertex', ghost: 'knight', targets: spots, onPick: (v) => this.b.act({ type: 'relocateKnight', vertex: v }) });
    return true;
  }

  private choosePlayer(title: string, text: string, players: number[]): Promise<number | null> {
    const s = this.s;
    return new Promise((resolve) => {
      this.b.hud.modal((m, close) => {
        m.innerHTML = `<h2>${title}</h2><p>${text}</p>`;
        if (!players.length) m.insertAdjacentHTML('beforeend', '<p><i>No rival qualifies right now.</i></p>');
        for (const c of players) {
          const btn = h('button', 'btn victim', `<span class="sw" style="width:16px;height:16px;border-radius:50%;background:${PLAYER_COLORS[c]}"></span> ${esc(s.players[c].name)}`);
          btn.onclick = () => { close(); resolve(c); };
          m.appendChild(btn);
        }
        const btns = h('div', 'btns');
        const cancel = h('button', 'btn', 'Cancel');
        cancel.onclick = () => { close(); resolve(null); };
        btns.appendChild(cancel);
        m.appendChild(btns);
      }, false);
    });
  }

  private chooseCard(title: string, text: string, cards: readonly Card[]): Promise<Card | null> {
    return new Promise((resolve) => {
      this.b.hud.modal((m, close) => {
        m.innerHTML = `<h2>${title}</h2><p>${text}</p>`;
        const row = h('div', 'res-row');
        for (const r of cards) {
          const btn = h('button', 'res-pick', `<img src="${resourceIconURL(r, 64)}">${RES_LABEL[r]}`);
          btn.style.background = RES_COLORS[r];
          btn.onclick = () => { close(); resolve(r); };
          row.appendChild(btn);
        }
        const btns = h('div', 'btns');
        const cancel = h('button', 'btn', 'Cancel');
        cancel.onclick = () => { close(); resolve(null); };
        btns.appendChild(cancel);
        m.append(row, btns);
      });
    });
  }

  private chooseDice(): Promise<[number, number] | null> {
    return new Promise((resolve) => {
      this.b.hud.modal((m, close) => {
        let w = 3, r = 3;
        m.innerHTML = '<h2>Alchemist</h2><p>Set the production dice. The <b style="color:#ff7a6a">red die</b> also decides progress-card draws; the event die is still rolled.</p>';
        const row = h('div', 'alch');
        const out = h('div', 'alch-sum');
        const mkRow = (label: string, red: boolean, get: () => number, set: (n: number) => void) => {
          const d = h('div', `alch-row${red ? ' red' : ''}`, `<span>${label}</span>`);
          for (let n = 1; n <= 6; n++) {
            const b = h('button', `alch-die${get() === n ? ' on' : ''}`, String(n));
            b.onclick = () => { set(n); d.querySelectorAll('.alch-die').forEach((x, i) => x.classList.toggle('on', i + 1 === n)); upd(); };
            d.appendChild(b);
          }
          return d;
        };
        const upd = () => { out.innerHTML = `Total <b>${w + r}</b>${w + r === 7 ? ' — <span style="color:#ff7a6a">the robber!</span>' : ''}`; };
        row.append(mkRow('White', false, () => w, (n) => { w = n; }), mkRow('Red', true, () => r, (n) => { r = n; }));
        const btns = h('div', 'btns');
        const cancel = h('button', 'btn', 'Cancel');
        cancel.onclick = () => { close(); resolve(null); };
        const ok = h('button', 'btn gold', 'Set dice');
        ok.onclick = () => { close(); resolve([w, r]); };
        btns.append(cancel, ok);
        m.append(row, out, btns);
        upd();
      });
    });
  }

  private async playProgress(card: ProgressType) {
    const s = this.s;
    const me = this.b.human;
    if (this.b.busy() || s.current !== me) return;
    const info = K.PROGRESS[card];
    const play = (params: ProgressParams = {}) => {
      const a: Action = { type: 'playProgress', card, params };
      const err = validate(this.s, a);
      if (err) { this.b.hud.toast(err); this.b.sfx.deny(); return; }
      this.b.act(a);
    };
    const rivals = s.players.map((_, i) => i).filter((i) => i !== me);
    const hexPick = (targets: number[], hint: string, then: (hx: number) => void) => {
      if (!targets.length) { this.b.hud.toast('No legal target right now.'); this.b.sfx.deny(); return; }
      this.b.setHint(`${hint} <span style="opacity:.7">Esc to cancel</span>`);
      this.pick({ kind: 'hex', ghost: 'robber', targets, onPick: then });
    };
    switch (card) {
      case 'alchemist': { const d = await this.chooseDice(); if (d) play({ dice: d }); return; }
      case 'inventor': {
        const ok = K.inventorHexes(s);
        this.inventorFirst = -1;
        hexPick(ok, '<b>Inventor:</b> click the first number token to swap.', (a) => {
          this.inventorFirst = a;
          hexPick(ok.filter((x) => x !== a), '<b>Inventor:</b> now click the token to swap it with.', (b2) => play({ hexes: [a, b2] }));
        });
        return;
      }
      case 'bishop':
        hexPick(s.hexes.map((_, i) => i).filter((i) => !validate(s, { type: 'playProgress', card, params: { hex: i } })),
          '<b>Bishop:</b> move the robber — you take a card from every rival beside it.', (hx) => play({ hex: hx }));
        return;
      case 'merchant':
        hexPick(K.merchantHexes(s, me), '<b>Merchant:</b> place him on a resource hex beside your town.', (hx) => play({ hex: hx }));
        return;
      case 'diplomat': {
        const roads = K.openRoads(s, me);
        if (!roads.length) { this.b.hud.toast('No open rival roads.'); return; }
        this.b.setHint('<b>Diplomat:</b> click a rival’s open road to remove it. <span style="opacity:.7">Esc to cancel</span>');
        this.pick({ kind: 'edge', ghost: 'road', targets: roads, onPick: (e) => play({ edge: e }) });
        return;
      }
      case 'intrigue': {
        const t = K.intrigueTargets(s, me);
        if (!t.length) { this.b.hud.toast('No rival knight on your roads.'); return; }
        this.b.setHint('<b>Intrigue:</b> click a rival knight on your roads to displace it.');
        this.pick({ kind: 'vertex', ghost: 'knight', targets: t, onPick: (v) => play({ vertex: v }) });
        return;
      }
      case 'deserter': {
        const t = await this.choosePlayer('Deserter', 'Which rival loses a knight? You raise one of the same rank.', rivals.filter((o) => K.knightCount(s, o) > 0));
        if (t !== null) play({ target: t });
        return;
      }
      case 'spy': {
        const t = await this.choosePlayer('Spy', 'Steal a progress card from…', rivals.filter((o) => s.keeps!.progress[o].length > 0));
        if (t !== null) play({ target: t });
        return;
      }
      case 'masterMerchant': {
        const t = await this.choosePlayer('Master Merchant', 'Take 2 cards from a rival with more victory points.', rivals.filter((o) => !validate(s, { type: 'playProgress', card, params: { target: o } })));
        if (t !== null) play({ target: t });
        return;
      }
      case 'merchantFleet': { const c = await this.chooseCard('Merchant Fleet', 'Choose a card you may trade 2:1 with the bank for the rest of this turn.', CARDS); if (c) play({ resource: c }); return; }
      case 'resourceMonopoly': { const c = await this.chooseCard('Resource Monopoly', 'Each rival hands you up to 2 of…', RESOURCES); if (c) play({ resource: c }); return; }
      case 'tradeMonopoly': { const c = await this.chooseCard('Trade Monopoly', 'Each rival hands you 1 of…', COMMODITIES); if (c) play({ resource: c }); return; }
      default:
        void info;
        play();
    }
  }

  // ───────────────────────── board pieces ─────────────────────────

  sync(s: GameState) {
    const scene = this.b.scene;
    const want = new Set<string>();
    if (s.keeps) {
      const k = s.keeps;
      k.knights.forEach((kn, v) => {
        if (!kn) return;
        const key = `k${v}`;
        want.add(key);
        const sig = `${kn.player}${kn.level}${kn.active}`;
        if (scene.extras.get(key)?.userData.sig === sig) return;
        const obj = makePiece(knightGeometry(PLAYER_COLORS[kn.player], kn.level, kn.active), 0.3);
        obj.position.copy(vertexPos(v));
        obj.rotation.y = (((v * 53) % 9) - 4) * 0.12;
        obj.userData.sig = sig;
        scene.addExtra(key, obj);
      });
      k.walls.forEach((w, v) => {
        const b = s.buildings[v];
        if (!w || !b) return;
        const key = `w${v}`;
        want.add(key);
        const sig = `${b.player}`;
        if (scene.extras.get(key)?.userData.sig === sig) return;
        const obj = makePiece(wallGeometry(PLAYER_COLORS[b.player]), 0.75);
        obj.position.copy(vertexPos(v)).setY(vertexPos(v).y - 0.01);
        obj.userData.sig = sig;
        scene.addExtra(key, obj);
      });
      K.TRACKS.forEach((t) => {
        const v = k.metropolis[t];
        if (v < 0 || !s.buildings[v]) return;
        const key = `m${t}`;
        want.add(key);
        const sig = `${v}`;
        if (scene.extras.get(key)?.userData.sig === sig) return;
        const obj = makePiece(metropolisGeometry(TRACK_COLORS[t]), 0.2);
        obj.position.copy(vertexPos(v));
        obj.rotation.y = t * 2.1;
        obj.userData.sig = sig;
        scene.addExtra(key, obj);
      });
      if (k.merchant) {
        want.add('merchant');
        const sig = `${k.merchant.hex}`;
        if (scene.extras.get('merchant')?.userData.sig !== sig) {
          const obj = makePiece(merchantGeometry(), 0.3);
          obj.position.copy(hexCenter(k.merchant.hex));
          obj.position.x += 0.42; obj.position.z -= 0.28; obj.position.y = TILE_TOP;
          obj.userData.sig = sig;
          scene.addExtra('merchant', obj);
        }
      }
    }
    for (const key of [...scene.extras.keys()]) if (!want.has(key)) scene.removeExtra(key);
  }

  // ───────────────────────── events ─────────────────────────

  async present(ev: GameEvent): Promise<void> {
    const s = this.s;
    const b = this.b;
    const name = (p: number) => `<b>${esc(s.players[p].name)}</b>`;
    const pop = (v: number, html: string, p: number) => b.scene.popup(vertexPos(v).setY(0.55), html, PLAYER_COLORS[p]);
    switch (ev.type) {
      case 'build':
        this.sync(s);
        if (ev.kind === 'knight') { b.sfx.stone(); pop(ev.at, 'Knight!', ev.player); }
        if (ev.kind === 'wall') { b.sfx.stone(); pop(ev.at, 'Wall', ev.player); }
        break;
      case 'barbarian':
        if (ev.position > 0) {
          if (ev.position >= 5) b.sfx.horn();
          b.hud.toast(`The barbarian fleet sails closer — <b>${ev.position}/${K.BARBARIAN_STEPS}</b>`);
        }
        break;
      case 'attack': {
        b.sfx.horn();
        await new Promise((r) => setTimeout(r, 300 * b.mul()));
        b.sfx.clash();
        const who = ev.players.map((p) => name(p)).join(', ');
        if (ev.repelled) b.hud.toast(ev.players.length === 1 ? `Barbarians repelled (${ev.strength} cities)! ${who} is <b>Defender of the Isle</b> (+1 VP)` : ev.players.length ? `Barbarians repelled! ${who} share the glory` : 'The barbarians find nothing to plunder');
        else b.hud.toast(`<b style="color:#ff7a6a">The barbarians win!</b> ${who || 'Nobody'} lose${ev.players.length === 1 ? 's' : ''} a city`);
        b.scene.syncPieces(s);
        break;
      }
      case 'progressDrawn':
        b.sfx.flip();
        if (ev.player === b.human) {
          const last = s.keeps!.progress[ev.player].at(-1);
          if (last) b.hud.toast(`You draw <b style="color:${TRACK_COLORS[ev.track]}">${K.PROGRESS[last].name}</b>`, TRACK_COLORS[ev.track]);
        }
        break;
      case 'progressPlayed': {
        b.sfx.flip();
        const info = K.PROGRESS[ev.card];
        b.hud.toast(info.vp ? `${name(ev.player)} reveals <b>${info.name}</b>: +1 VP` : `${name(ev.player)} plays <b>${info.name}</b>`, TRACK_COLORS[info.track]);
        if (ev.card === 'inventor') b.rebuildBoard();
        break;
      }
      case 'knight':
        this.sync(s);
        if (ev.what === 'activate') { b.sfx.chime(); pop(ev.vertex, 'Ready!', ev.player); }
        else if (ev.what === 'promote') { b.sfx.stone(); pop(ev.vertex, K.KNIGHT_NAMES[s.keeps!.knights[ev.vertex]?.level ?? 1], ev.player); }
        else if (ev.what === 'move' && ev.from !== ev.vertex) b.sfx.thud();
        else if (ev.what === 'displaced') b.hud.toast(`${name(ev.player)}'s knight is driven off!`, PLAYER_COLORS[ev.player]);
        else if (ev.what === 'removed') b.hud.toast(`${name(ev.player)} loses a knight`, PLAYER_COLORS[ev.player]);
        break;
      case 'improve': {
        b.sfx.chime();
        const t = ev.track;
        b.hud.toast(`${name(ev.player)} builds a <b style="color:${TRACK_COLORS[t]}">${K.IMPROVEMENT_NAMES[t][ev.level]}</b> (${K.TRACK_NAME[t]} ${ev.level})`, TRACK_COLORS[t]);
        if (ev.player === b.human && ev.level === 3) b.hud.toast(`Unlocked: ${K.LEVEL3_ABILITY[t]}`, TRACK_COLORS[t]);
        break;
      }
      case 'metropolis':
        b.sfx.fanfare();
        this.sync(s);
        b.hud.toast(`${name(ev.player)} raises the <b style="color:${TRACK_COLORS[ev.track]}">${K.TRACK_NAME[ev.track]} metropolis</b> (+2 VP)`, TRACK_COLORS[ev.track]);
        pop(ev.vertex, 'Metropolis!', ev.player);
        break;
      case 'merchant':
        b.sfx.coin();
        this.sync(s);
        b.scene.popup(hexCenter(ev.hex).setY(0.6), 'Merchant', PLAYER_COLORS[ev.player]);
        break;
      default:
        break;
    }
  }
}
