import { PERSONALITIES, decide, evaluateTrade, freshMemory, seedBotNoise, type BotMemory, type Personality } from './ai/bot';
import { Sfx } from './audio/sfx';
import { Music } from './audio/music';
import { CustomMusic } from './audio/customMusic';
import { MUSIC } from './scene/theme';
import { chooseMusic } from './appearance';
import {
  CARDS, DEFAULT_CONFIG, actingPlayer, applyAction, canPlaceRoad, canPlaceShip, createGame, emptyRes, hasRes, isBuildPhase,
  legalCities, legalRobberHexes, legalRoads, legalSettlements, legalShipMoves, legalShips, movableShips, pairedPartner, playerTradesOn, totalRes,
  validate, type Action, type DevCardType, type GameConfig, type GameEvent, type GameState, type ResCounts, type Resource,
} from './engine';
import { BoardScene, type PickMode } from './scene/BoardScene';
import { hexCenter, vertexPos } from './scene/layout';
import { PLAYER_COLORS } from './scene/pieces';
import { wait } from './scene/util';
import { Hud, resList, type BuildMode, type NewGameChoice, type Speed } from './ui/hud';
import { Tutorial } from './ui/tutorial';
import { KeepsUI } from './ui/keepsUi';
import * as K from './engine/keeps';
import { Input } from './input';
import { settings, type Settings } from './settings';
import { clearMatch, loadMatch, saveMatch } from './save';
import { TabletopCursor, type CursorBadge } from './ui/cursor';
import { openSettings, renderCustomStatus } from './ui/settingsModal';
import { RES_COLORS, RES_LABEL, DEV_LABEL, resourceIconURL } from './ui/icons';

const HUMAN = 0;
const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class Controller {
  s!: GameState;
  private seed = 1;
  private pers: (Personality | null)[] = [null, ...PERSONALITIES.slice(0, 3)];
  private mem: BotMemory[] = [0, 1, 2, 3].map(() => freshMemory());
  private persist = false;
  private saveTimer: ReturnType<typeof setTimeout> | 0 = 0;
  private choice: NewGameChoice = { name: 'Wanderer', seed: 1, players: 4, config: { ...DEFAULT_CONFIG } };
  /** First leg of a two-step pick (ship to move). */
  private moveFrom = -1;
  tutorial!: Tutorial;
  readonly keeps: KeepsUI;
  /** Test hook: let the AI play the human seat too. */
  autopilot = false;
  private isBot(p: number) { return p !== HUMAN || this.autopilot; }
  private persOf(p: number): Personality { return this.pers[p] ?? PERSONALITIES[0]; }
  private speed: Speed = 1;
  private mode: BuildMode = null;
  private busy = false;
  private pumping = false;
  private lastAction = ['', '', '', ''];
  private hint = '';
  private generation = 0;
  readonly sfx = new Sfx();
  readonly music = new Music();
  readonly custom = new CustomMusic();
  readonly hud: Hud;
  readonly input = new Input();
  readonly cursor = new TabletopCursor();

  constructor(readonly scene: BoardScene, hudRoot: HTMLElement) {
    this.hud = new Hud(hudRoot, {
      roll: () => this.humanAct({ type: 'rollDice' }),
      endTurn: () => this.humanAct({ type: 'endTurn' }),
      build: (m) => this.setMode(m),
      buyDev: () => this.humanAct({ type: 'buyDev' }),
      playDev: (t) => void this.playDev(t),
      openTrade: () => this.openTrade(),
      finishRoadBuilding: () => this.humanAct({ type: 'finishRoadBuilding' }),
      setSpeed: (sp) => settings.set({ speed: sp }),
      toggleMute: () => settings.set({ muted: !settings.get().muted }),
      openSettings: () => this.openSettings(),
      startTutorial: (id) => this.startTutorial(id),
      resetCamera: () => this.scene.resetCamera(),
      newGame: () => this.showStart(),
      uiClick: () => this.sfx.click(),
    });
    // Live-apply persisted settings.
    this.sfx.onUnlock = (ctx) => {
      this.music.attach(ctx);
      // Resume a saved custom link after the first user gesture (autoplay policy).
      const st = settings.get();
      if (st.music === 'custom' && st.customUrl && !this.custom.hasSource) this.custom.load(st.customUrl);
    };
    this.custom.onStatus = renderCustomStatus;
    settings.subscribe((st) => {
      this.speed = st.speed;
      this.sfx.setVolumes(st);
      this.sfx.festive = st.theme === 'christmas';
      this.music.setVolumes(st);
      // Custom sources and procedural tracks are mutually exclusive: the generator crossfades out.
      this.music.setMode(st.music === 'custom' ? 'off' : st.music);
      this.custom.setVolume(st.muted ? 0 : st.master * st.musicVol);
      this.custom.setLoop(st.customLoop);
      this.custom.setActive(st.music === 'custom');
      this.scene.setAppearance({ tabletop: st.tabletop, border: st.border, theme: st.theme, snow: st.snow });
      document.body.classList.toggle('theme-xmas', st.theme === 'christmas');
      this.scene.cameraFollow = st.follow;
      this.scene.panSensitivity = st.panSensitivity;
      this.scene.applyQuality(st.quality);
      this.cursor.setEnabled(st.customCursor);
      if (this.s) this.refresh();
    });
    this.scene.input = this.input;
    this.tutorial = new Tutorial(this);
    this.keeps = new KeepsUI({
      state: () => this.s, human: HUMAN, scene: this.scene, hud: this.hud, sfx: this.sfx, hudRoot,
      act: (a) => this.humanAct(a),
      setMode: (m) => this.setMode(m),
      mode: () => this.mode,
      busy: () => this.busy,
      setHint: (html) => { this.hint = html; this.refresh(); },
      mul: () => this.mul,
      rebuildBoard: () => this.scene.buildBoard(this.s, this.seed),
    });
    this.keepsMode = (m) => this.keeps.mode(m);
    this.presentKeeps = (ev) => this.keeps.present(ev);
    this.cursor.ghostHover = () => this.scene.hoveringGhost;
    this.cursor.keyPanning = () => this.scene.keyPanning;
    this.scene.onDragChange = (d) => this.cursor.setDragging(d);
    this.scene.onMissClick = () => { this.cursor.blocked(); this.sfx.deny(); };
    const click = (k: string) => (document.querySelector(`[data-k="${k}"]`) as HTMLButtonElement | null)?.click();
    this.input.handlers = {
      resetCamera: () => this.scene.resetCamera(),
      buildRoad: () => click('road'),
      buildSettlement: () => click('settlement'),
      buildCity: () => click('city'),
      devCard: () => click('dev'),
      buildShip: () => click('ship'),
      knight: () => click('knight'),
      cityWall: () => click('wall'),
      trade: () => click('trade'),
      rollEnd: () => { if (document.querySelector('[data-k="roll"]:not(:disabled)')) click('roll'); else click('end'); },
      toggleSpeed: () => { const order: Speed[] = [1, 2, 0]; settings.set({ speed: order[(order.indexOf(this.speed) + 1) % 3] }); this.hud.toast(`Bot speed: ${this.speed === 0 ? 'Instant' : this.speed + '×'}`); },
      openSettings: () => { if (this.mode) this.setMode(null); else this.openSettings(); },
    };
    // Browser autoplay policy: audio (SFX + music) starts on the first click or key press.
    window.addEventListener('pointerdown', () => this.sfx.unlock(), { capture: true });
    window.addEventListener('keydown', () => this.sfx.unlock(), { capture: true });
    this.scene.renderer.domElement.addEventListener('contextmenu', (e) => { e.preventDefault(); if (this.mode) this.setMode(null); });
    setInterval(() => { const st = this.scene.stats; this.hud.setFps(`${st.fps} fps · ${st.calls} draws · ${(st.triangles / 1000).toFixed(0)}k tris`); }, 1000);
  }

  openSettings(tab?: string) { this.sfx.click(); openSettings(this.input, (id) => this.startTutorial(id), tab, this.custom); }

  startTutorial(id: string) {
    this.tutorial.start(id);
    const seen = settings.get().seenTutorials;
    if (!seen[id]) settings.set({ seenTutorials: { ...seen, [id]: true } });
  }

  /** Floating badge next to the cursor for the current interaction mode. */
  private cursorBadge(): CursorBadge {
    if (!this.s || this.s.current !== HUMAN) return null;
    const m = this.mode;
    if (m === 'road' || m === 'settlement' || m === 'city' || m === 'ship' || m === 'knight' || m === 'wall') return m;
    if (m === 'moveShip') return 'ship';
    if (m === 'activate' || m === 'promote' || m === 'moveKnight' || m === 'chase') return 'knight';
    const ph = this.s.phase;
    if (ph === 'setupSettlement') return this.s.config.keeps && this.s.setupStep >= this.s.players.length ? 'city' : 'settlement';
    if (ph === 'setupRoad' || ph === 'roadBuilding') return 'road';
    if (ph === 'robber') return 'robber';
    return null;
  }

  private get mul() { return this.speed === 0 ? 0 : this.speed === 2 ? 0.5 : 1; }
  private get botDelay() { return this.speed === 0 ? 0 : this.speed === 2 ? 280 : 650; }

  showStart() {
    this.scene.setPickMode(null);
    this.choice.seed = Math.floor(Math.random() * 1e6);
    this.choice.config.turnRule = settings.get().fiveSixRule;
    this.choice.config.allowPlayerTrading = settings.get().allowPlayerTrading;
    this.hud.showNewGame(PERSONALITIES, this.choice, (c) => {
      this.sfx.unlock();
      this.choice = c;
      const remember: Partial<Settings> = {};
      if (c.config.turnRule !== settings.get().fiveSixRule) remember.fiveSixRule = c.config.turnRule;
      if (c.config.allowPlayerTrading !== settings.get().allowPlayerTrading) remember.allowPlayerTrading = c.config.allowPlayerTrading;
      if (Object.keys(remember).length) settings.set(remember);
      this.newGame(c.seed, c.name, c.config, c.players, true);
      const mods = [c.config.tides ? 'tides' : '', c.config.keeps ? 'keeps' : '', c.players > 4 ? 'grand' : ''].filter(Boolean);
      const unseen = mods.filter((x) => !settings.get().seenTutorials[x]);
      if (unseen.length) this.hud.banner(`First time with this expansion? <button class="link" data-tut="${unseen[0]}">Start the quick tutorial</button>`, (id) => this.startTutorial(id));
    }, (id) => this.startTutorial(id), Object.keys(settings.get().seenTutorials));
  }

  /**
   * Start a match. `persist` marks a real match from the New Game dialog: it is saved after every
   * action so a reload resumes it. Other boards (the backdrop behind the start screen, tutorial
   * set-ups) are not saved.
   */
  newGame(seed: number, name = 'Wanderer', config: Partial<GameConfig> = {}, players = 4, persist = false) {
    const bots = PERSONALITIES.slice(0, players - 1);
    const state = createGame(seed, [
      { name, isHuman: true },
      ...bots.map((p) => ({ name: p.name, isHuman: false })),
    ], config);
    this.begin(seed, state, persist);
  }

  /** Resume the match saved in localStorage, if any. Returns false when there is none. */
  resume(): boolean {
    const m = loadMatch();
    if (!m) return false;
    try {
      this.begin(m.seed, m.state, true);
    } catch (e) {
      console.warn('Saved match could not be restored', e);
      clearMatch();
      return false;
    }
    const off = !playerTradesOn(this.s) ? ' Player trading is disabled for this match.' : '';
    this.hud.toast(`Resumed your match.${off}`);
    return true;
  }

  private begin(seed: number, state: GameState, persist: boolean) {
    this.generation++;
    document.querySelectorAll('.backdrop').forEach((b) => b.remove()); // stale game-over / choice modals
    this.seed = seed;
    seedBotNoise(seed);
    this.pers = [null, ...PERSONALITIES.slice(0, state.players.length - 1)];
    this.s = state;
    this.persist = persist;
    if (persist) saveMatch(seed, state); else clearMatch();
    this.mem = this.s.players.map(() => freshMemory());
    this.lastAction = this.s.players.map(() => '');
    this.mode = null;
    this.moveFrom = -1;
    this.busy = false;
    this.pumping = false;
    this.scene.buildBoard(this.s, seed);
    this.hud.setDice(null, this.s.keeps ? null : undefined);
    this.refresh();
    void this.pump();
  }

  // ───────────────────────── core loop ─────────────────────────

  /** Coalesce saves so Instant bot speed doesn't serialise the state on every action. */
  private save() {
    if (!this.persist || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = 0;
      if (this.persist) { if (this.s.phase === 'gameOver') clearMatch(); else saveMatch(this.seed, this.s); }
    }, 200);
  }

  private refresh() {
    const cur = this.s.current;
    const thinking = !this.s.players[actingPlayer(this.s)].isHuman && this.s.phase !== 'gameOver';
    this.hud.render(this.s, {
      human: HUMAN, personalities: this.pers, mode: this.mode, busy: this.busy || cur !== HUMAN,
      speed: this.speed, sound: !settings.get().muted, follow: this.scene.cameraFollow,
      lastAction: this.lastAction, hint: this.hint, thinking, showFps: settings.get().showFps,
      ...this.keeps.context(this.s),
    });
    this.cursor.setBadge(this.cursorBadge());
  }

  /** Apply an action through the engine, then present its events. */
  private async perform(a: Action) {
    const err = validate(this.s, a);
    if (err) { this.hud.toast(err); this.sfx.deny(); return false; }
    const actor = a.type === 'discard' || a.type === 'goldPick' ? a.player : this.s.current;
    const ev = applyAction(this.s, a);
    this.save();
    this.describe(actor, a);
    this.busy = true;
    this.refresh();
    await this.present(ev);
    this.busy = false;
    this.refresh();
    return true;
  }

  private humanAct(a: Action) {
    if (this.busy || actingPlayer(this.s) !== HUMAN) return;
    this.sfx.click();
    this.setMode(null, false);
    void this.perform(a).then(() => this.pump());
  }

  /** Drive bots and set up human interaction until it's the human's move. */
  private async pump() {
    if (this.pumping) return;
    this.pumping = true;
    const gen = this.generation;
    let steps = 0;
    try {
      while (gen === this.generation && this.s.phase !== 'gameOver') {
        const s = this.s;
        // Discards can be owed by several players at once.
        if (s.phase === 'discard' || s.phase === 'goldPick') {
          const owed = s.phase === 'discard' ? s.pendingDiscards : s.pendingGold;
          const owing = owed.map((n, i) => (n > 0 ? i : -1)).filter((i) => i >= 0);
          const bot = owing.find((i) => this.isBot(i));
          if (bot !== undefined) {
            const d = decide(s, bot, this.persOf(bot), this.mem[bot]);
            if (d.kind === 'action') await this.perform(d.action);
            continue;
          }
          if (s.phase === 'discard') {
            this.hint = 'The robber strikes — choose cards to discard.';
            this.refresh();
            const cards = await this.hud.discard(s, HUMAN);
            if (gen !== this.generation) return;
            await this.perform({ type: 'discard', player: HUMAN, cards });
          } else {
            const n = s.pendingGold[HUMAN];
            this.hint = 'Gold! Choose your resources.';
            this.refresh();
            const picks = await this.hud.chooseResources('Gold field', `Choose <b>${n}</b> resource${n > 1 ? 's' : ''} from the bank.`, n, s.bank);
            if (gen !== this.generation) return;
            const cards = emptyRes();
            picks.forEach((r) => cards[r]++);
            await this.perform({ type: 'goldPick', player: HUMAN, cards });
          }
          continue;
        }
        const actor = actingPlayer(s);
        if (this.isBot(actor)) {
          this.hint = '';
          this.refresh();
          await wait(this.botDelay);
          if (gen !== this.generation) return;
          if (this.speed === 0 && ++steps % 8 === 0) await wait(0); // keep the UI breathing in Instant mode
          await this.botStep(actor);
          continue;
        }
        // Human's move: configure interaction and yield.
        this.setupHuman();
        return;
      }
      if (gen === this.generation && this.s.phase === 'gameOver') {
        this.hint = '';
        this.refresh();
        this.scene.setPickMode(null);
        const st = this.s;
        setTimeout(() => { if (gen === this.generation && st === this.s) this.hud.showGameOver(st, HUMAN, () => this.showStart()); }, 900 * this.mul + 200);
      }
    } finally {
      if (gen === this.generation) this.pumping = false;
    }
  }

  private async botStep(p: number) {
    const s = this.s;
    const d = decide(s, p, this.persOf(p), this.mem[p]);
    if (d.kind === 'action') {
      if (validate(s, d.action)) {
        // Should never happen (sim-tested); fail safe instead of soft-locking.
        console.warn('Bot proposed illegal action', d.action, validate(s, d.action));
        await this.perform(s.phase === 'main' || s.phase === 'special' ? { type: 'endTurn' } : s.phase === 'roadBuilding' ? { type: 'finishRoadBuilding' } : { type: 'rollDice' });
        return;
      }
      await this.perform(d.action);
      return;
    }
    // Trade proposal (max 1 per bot turn, enforced in the AI memory).
    const name = s.players[p].name;
    let accepted = false;
    if (d.partner === HUMAN && !this.autopilot) {
      const can = hasRes(s.players[HUMAN].resources, d.get);
      this.sfx.chime();
      accepted = await this.hud.confirmOffer(name, PLAYER_COLORS[p], d.get, d.give, can);
    } else {
      accepted = evaluateTrade(s, d.partner, this.persOf(d.partner), p, d.get, d.give).accept;
      this.hud.toast(`${name} offers ${s.players[d.partner].name} ${resList(d.give, 18)} for ${resList(d.get, 18)} — ${accepted ? 'accepted' : 'declined'}`, PLAYER_COLORS[p]);
    }
    // The house rule may have been switched off while the offer was on screen.
    if (accepted && !playerTradesOn(this.s)) { this.hud.toast('Trading between players is off: offer withdrawn.', PLAYER_COLORS[p]); accepted = false; }
    if (accepted) await this.perform({ type: 'playerTrade', partner: d.partner, give: d.give, get: d.get });
    else this.lastAction[p] = `Trade offer to ${s.players[d.partner].name} declined.`;
  }

  /** Pick targets for a route piece: roads and (Tides) ships in one go. */
  private routePick(hint: string) {
    const s = this.s;
    const roads = legalRoads(s, HUMAN);
    const ships = legalShips(s, HUMAN);
    const shipSet = new Set(ships);
    this.hint = hint;
    this.scene.setPickMode({
      kind: 'edge', targets: [...new Set([...roads, ...ships])], ghost: 'road', color: PLAYER_COLORS[HUMAN],
      ghostFor: (e) => (shipSet.has(e) && !roads.includes(e) ? 'ship' : 'road'),
      onPick: (e) => this.humanAct(canPlaceRoad(s, HUMAN, e) && !(shipSet.has(e) && this.preferShip(e)) ? { type: 'placeRoad', edge: e } : { type: 'placeShip', edge: e }),
    });
  }

  /** On a coastal edge where both fit, prefer a ship when the edge touches no land route of ours. */
  private preferShip(e: number): boolean {
    return canPlaceShip(this.s, HUMAN, e) && !legalRoads(this.s, HUMAN).includes(e);
  }

  private setupHuman() {
    const s = this.s;
    const color = PLAYER_COLORS[HUMAN];
    const pick = (m: Omit<PickMode, 'color'>) => this.scene.setPickMode({ ...m, color });
    const n = s.players.length;
    switch (s.phase) {
      case 'setupSettlement': {
        const second = s.setupStep >= n;
        const city = s.config.keeps && second;
        this.hint = `Place your <b>${second ? 'second' : 'first'} ${city ? 'city' : 'settlement'}</b>${second ? ' — it pays out its neighbouring hexes' : ''}.`;
        pick({ kind: 'vertex', targets: legalSettlements(s, HUMAN, true), ghost: city ? 'city' : 'settlement', onPick: (v) => this.humanAct({ type: 'placeSettlement', vertex: v }) });
        break;
      }
      case 'setupRoad':
        this.routePick(s.config.tides ? 'Place a <b>road</b> or <b>ship</b> next to your new building.' : 'Place a <b>road</b> next to your new settlement.');
        break;
      case 'robber':
        this.hint = s.pirateHex >= 0 ? 'Move the <b>robber</b> (land) or the <b>pirate</b> (sea).' : 'Move the <b>robber</b> to a new hex.';
        pick({ kind: 'hex', targets: legalRobberHexes(s), ghost: 'robber', ghostFor: (h) => (s.hexes[h].terrain === 'sea' ? 'pirate' : 'robber'), onPick: (h) => this.humanAct({ type: 'moveRobber', hex: h }) });
        break;
      case 'steal':
        this.scene.setPickMode(null);
        if (s.stealCandidates.length <= 1) {
          const v = s.stealCandidates[0] ?? null;
          void this.perform({ type: 'steal', victim: v }).then(() => this.pump());
        } else {
          this.hint = 'Choose a player to steal from.';
          void this.hud.chooseVictim(s, s.stealCandidates).then((v) => this.perform({ type: 'steal', victim: v })).then(() => this.pump());
        }
        break;
      case 'roadBuilding':
        this.routePick(`Road Building: place <b>${s.freeRoads}</b> free ${s.config.tides ? 'road/ship' : 'road'}${s.freeRoads > 1 ? 's' : ''}.`);
        break;
      case 'preRoll':
        this.scene.setPickMode(null);
        this.hint = 'Your turn — <b>roll the dice</b>' + (s.keeps ? '.' : ' (or play a Knight first).');
        break;
      case 'main':
        this.scene.setPickMode(null);
        this.hint = 'Trade and build, then <b>end your turn</b>.';
        break;
      case 'knightDisplaced':
        if (this.keeps.setupHuman()) return;
        break;
      case 'special':
        this.scene.setPickMode(null);
        this.hint = s.specialMode === 'paired'
          ? `<b>Paired turn</b> — ${esc(s.players[s.roller].name)} rolled; you may build, bank-trade${s.config.tides ? ', sail a ship' : ''} and play a card.`
          : '<b>Special build phase</b> — build if you can, then click Done.';
        break;
    }
    this.refresh();
  }

  private setMode(m: BuildMode, redraw = true) {
    const s = this.s;
    if (m && (this.busy || s.current !== HUMAN || !isBuildPhase(s))) return;
    this.mode = m;
    this.moveFrom = -1;
    const color = PLAYER_COLORS[HUMAN];
    const back = () => this.setMode(null);
    if (m === 'road') this.scene.setPickMode({ kind: 'edge', ghost: 'road', color, targets: legalRoads(s, HUMAN), onPick: (e) => this.humanAct({ type: 'placeRoad', edge: e }) });
    else if (m === 'ship') this.scene.setPickMode({ kind: 'edge', ghost: 'ship', color, targets: legalShips(s, HUMAN), onPick: (e) => this.humanAct({ type: 'placeShip', edge: e }) });
    else if (m === 'settlement') this.scene.setPickMode({ kind: 'vertex', ghost: 'settlement', color, targets: legalSettlements(s, HUMAN), onPick: (v) => this.humanAct({ type: 'placeSettlement', vertex: v }) });
    else if (m === 'city') this.scene.setPickMode({ kind: 'vertex', ghost: 'city', color, targets: legalCities(s, HUMAN), onPick: (v) => this.humanAct({ type: 'buildCity', vertex: v }) });
    else if (m === 'moveShip') {
      this.scene.setPickMode({
        kind: 'edge', ghost: 'ship', color, targets: movableShips(s, HUMAN), onPick: (from) => {
          this.moveFrom = from;
          this.hint = 'Now choose where the ship sails to. <span style="opacity:.7">Esc to cancel</span>';
          this.scene.setPickMode({ kind: 'edge', ghost: 'ship', color, targets: legalShipMoves(s, HUMAN, from), onPick: (to) => this.humanAct({ type: 'moveShip', from, to }) });
          this.refresh();
        },
      });
    } else if (m && this.keepsMode) { if (!this.keepsMode(m)) back(); }
    else if (isBuildPhase(s) || s.phase === 'preRoll') this.scene.setPickMode(null);
    const label: Partial<Record<NonNullable<BuildMode>, string>> = { moveShip: 'Click one of your open ships to sail it', knight: 'Click a spot on your roads to raise a <b>knight</b>', activate: 'Click an idle knight to <b>activate</b> it', promote: 'Click a knight to <b>promote</b> it', wall: 'Click a city to build a <b>wall</b>', moveKnight: 'Click an active knight to <b>ride</b> out', chase: 'Click an active knight beside the robber to <b>chase</b> it' };
    if (m) this.hint = `${label[m] ?? `Click a glowing spot to build a <b>${m}</b>`}. <span style="opacity:.7">Esc / right-click to cancel</span>`;
    else if (s.current === HUMAN && isBuildPhase(s)) { this.setupHuman(); return; }
    if (redraw) this.refresh();
  }

  /** Keeps & Knights pick modes (installed by the Keeps UI). */
  keepsMode?: (m: NonNullable<BuildMode>) => boolean;

  private async playDev(t: DevCardType) {
    if (this.busy || this.s.current !== HUMAN) return;
    if (t === 'knight') return this.humanAct({ type: 'playKnight' });
    if (t === 'roadBuilding') return this.humanAct({ type: 'playRoadBuilding' });
    if (t === 'yearOfPlenty') {
      const r = await this.hud.chooseResources('Year of Plenty', 'Take any two resources from the bank.', 2, this.s.bank);
      return this.humanAct({ type: 'playYearOfPlenty', resources: [r[0], r[1]] });
    }
    if (t === 'monopoly') {
      const r = await this.hud.chooseResources('Monopoly', 'Name a resource. Every rival hands you all of theirs.', 1, { ...emptyRes(), wood: 1, brick: 1, sheep: 1, wheat: 1, ore: 1 });
      return this.humanAct({ type: 'playMonopoly', resource: r[0] });
    }
  }

  private openTrade() {
    const s = this.s;
    if (this.busy || s.current !== HUMAN || !(s.phase === 'main' || (s.phase === 'special' && s.specialMode === 'paired'))) return;
    this.setMode(null);
    this.hud.trade(this.s, HUMAN,
      (give, get) => { void this.perform({ type: 'bankTrade', give, get }); },
      (give, get) => s.players.map((_, p) => p).filter((p) => p !== HUMAN).map((p) => ({ player: p, ...evaluateTrade(this.s, p, this.pers[p]!, HUMAN, get, give) })),
      (partner, give, get) => { void this.perform({ type: 'playerTrade', partner, give, get }); },
    );
  }

  // ───────────────────────── presentation ─────────────────────────

  private describe(p: number, a: Action) {
    if (this.s.players[p]?.isHuman) return;
    const map: Partial<Record<Action['type'], string>> = {
      placeSettlement: 'Founded a new settlement.', placeRoad: 'Laid a road.', buildCity: 'Raised a city!', buyDev: 'Bought a development card.',
      playKnight: 'Sent out a Knight.', moveRobber: 'Moved the robber.', bankTrade: 'Traded with the bank.', playerTrade: 'Struck a trade.',
      playMonopoly: 'Declared a Monopoly!', playYearOfPlenty: 'Enjoyed a Year of Plenty.', playRoadBuilding: 'Began Road Building.',
      placeShip: 'Launched a ship.', moveShip: 'Sailed a ship onward.', goldPick: 'Panned for gold.',
      hireKnight: 'Raised a knight.', activateKnight: 'Readied a knight.', promoteKnight: 'Promoted a knight.', moveKnight: 'Sent a knight riding.',
      chaseRobber: 'Chased off the robber.', buildWall: 'Built a city wall.', improve: 'Improved a city.', playProgress: 'Played a progress card.',
    };
    if (map[a.type]) this.lastAction[p] = map[a.type]!;
  }

  private async present(events: GameEvent[]) {
    const gen = this.generation;
    const m = this.mul;
    const produced: GameEvent[] = [];
    let rolled = false;
    for (const ev of events) {
      if (gen !== this.generation) return; // a new game replaced this one mid-presentation
      switch (ev.type) {
        case 'roll': {
          rolled = true;
          this.hud.setDice(null);
          if (m === 0) this.sfx.diceRoll();
          this.sfx.accent('roll');
          await this.scene.rollDice(ev.dice, 1150 * m, () => this.sfx.diceHit());
          this.hud.setDice(ev.dice, this.s.keeps ? ev.event ?? null : undefined);
          if (ev.total === 7) this.hud.toast(`<b>${this.s.players[this.s.current].name}</b> rolled a <b style="color:#ff7a6a">7</b> — the robber stirs!`);
          break;
        }
        case 'produce':
          produced.push(ev);
          break;
        case 'build': {
          const color = PLAYER_COLORS[ev.player];
          if (ev.kind === 'road' || ev.kind === 'settlement' || ev.kind === 'city' || ev.kind === 'ship') this.sfx.accent('build');
          if (ev.kind === 'road') await this.scene.placeRoad(ev.at, ev.player, 600 * m, () => this.sfx.thud());
          else if (ev.kind === 'ship') await this.scene.placeShip(ev.at, ev.player, 650 * m, () => this.sfx.splash());
          else if (ev.kind === 'settlement' || ev.kind === 'city') await this.scene.placeBuilding(ev.at, ev.player, ev.kind === 'city', 750 * m, () => this.sfx.thud());
          else if (this.presentKeeps) await this.presentKeeps(ev);
          if (ev.kind === 'city') this.scene.popup(vertexPos(ev.at).setY(0.5), 'City!', color);
          break;
        }
        case 'robber':
          this.sfx.rumble();
          if (ev.pirate) await this.scene.movePirate(ev.to, 1000 * m);
          else await this.scene.moveRobber(ev.to, 1000 * m);
          break;
        case 'shipMove':
          this.sfx.splash();
          await this.scene.moveShip(ev.from, ev.to, ev.player, 900 * m);
          break;
        case 'reveal':
          this.sfx.chime();
          await this.scene.revealHex(this.s, ev.hex, 1100 * m);
          this.scene.popup(hexCenter(ev.hex).setY(0.6), this.s.hexes[ev.hex].terrain === 'sea' ? 'Open sea' : 'Land ho!', PLAYER_COLORS[ev.player]);
          break;
        case 'islandBonus': {
          this.sfx.fanfare();
          this.hud.toast(`<b>${esc(this.s.players[ev.player].name)}</b> settles a new island: <b>+${this.s.islandBonusVP} VP</b>`, PLAYER_COLORS[ev.player]);
          break;
        }
        case 'steal': {
          this.sfx.flip();
          const thief = this.s.players[ev.thief].name, victim = this.s.players[ev.victim].name;
          const showRes = (ev.thief === HUMAN || ev.victim === HUMAN) && ev.resource;
          this.hud.toast(`${thief} stole ${showRes ? `<img src="${resourceIconURL(ev.resource!, 32)}" style="width:18px;vertical-align:-4px;border-radius:50%;background:${RES_COLORS[ev.resource!]}"> ${RES_LABEL[ev.resource!]}` : 'a card'} from ${victim}`, PLAYER_COLORS[ev.thief]);
          break;
        }
        case 'discard':
          this.hud.toast(`${this.s.players[ev.player].name} discarded ${ev.count} cards`, PLAYER_COLORS[ev.player]);
          break;
        case 'devBought':
          this.sfx.flip();
          this.sfx.accent('card');
          if (ev.player === HUMAN) {
            const c = this.s.players[HUMAN].devCards.at(-1)!;
            this.hud.toast(`You drew: <b>${DEV_LABEL[c.type]}</b>`);
          }
          break;
        case 'devPlayed':
          this.sfx.flip();
          this.hud.toast(`${this.s.players[ev.player].name} played <b>${DEV_LABEL[ev.card]}</b>`, PLAYER_COLORS[ev.player]);
          await wait(250 * m);
          break;
        case 'trade':
          this.sfx.chime();
          if (ev.partner !== 'bank') this.hud.toast(`${this.s.players[ev.player].name} ⇄ ${this.s.players[ev.partner].name}: ${resList(ev.give, 18)} for ${resList(ev.get, 18)}`, PLAYER_COLORS[ev.player]);
          break;
        case 'award':
          this.sfx.chime();
          {
            const lbl = ev.kind === 'longestRoad' ? (this.s.config.tides ? 'Longest Trade Route' : 'Longest Road') : 'Largest Army';
            this.hud.toast(ev.player === null ? `${lbl} is up for grabs` : `<b>${this.s.players[ev.player].name}</b> claims ${lbl} (+2 VP)`, ev.player === null ? undefined : PLAYER_COLORS[ev.player]);
          }
          break;
        case 'turn':
          if (ev.player === HUMAN) this.sfx.chime();
          if (ev.special === 'paired') this.hud.toast(`Paired turn: <b>${esc(this.s.players[ev.player].name)}</b> (P2) builds &amp; bank-trades`, PLAYER_COLORS[ev.player]);
          break;
        case 'win':
          this.sfx.fanfare();
          this.sfx.accent('victory');
          break;
        default:
          if (this.presentKeeps) await this.presentKeeps(ev);
          break;
      }
    }
    if (this.s.keeps && gen === this.generation) this.scene.syncExtras?.(this.s);
    if (produced.length) {
      if (rolled) this.scene.glowHexes([...new Set(produced.map((e) => (e as { hex: number }).hex).filter((h) => h >= 0))]);
      this.sfx.coin();
      this.sfx.accent('collect');
      // aggregate per vertex+resource for tidy popups
      const agg = new Map<string, { v: number; p: number; r: string; n: number }>();
      for (const e of produced) {
        if (e.type !== 'produce') continue;
        const k = `${e.vertex}|${e.resource}`;
        const a = agg.get(k) ?? { v: e.vertex, p: e.player, r: e.resource, n: 0 };
        a.n += e.amount;
        agg.set(k, a);
      }
      let i = 0;
      for (const a of agg.values()) {
        const pos = (a.v >= 0 ? vertexPos(a.v) : this.anchorFor(a.p)).setY(0.45 + (i++ % 2) * 0.12);
        const r = a.r as keyof typeof RES_COLORS;
        this.scene.popup(pos, `+${a.n}<img src="${resourceIconURL(r, 40)}" style="background:${RES_COLORS[r]}">`, PLAYER_COLORS[a.p]);
      }
      await wait(500 * m);
    }
  }

  /** Somewhere sensible to float a popup for a player (their first building). */
  private anchorFor(p: number) {
    const v = this.s.buildings.findIndex((b) => b?.player === p);
    return v >= 0 ? vertexPos(v) : hexCenter(0);
  }

  /** Keeps & Knights event presenter (installed by the Keeps UI). */
  presentKeeps?: (ev: GameEvent) => Promise<void>;

  // ───────────────────────── debug / test hooks ─────────────────────────
  debug() {
    return {
      state: () => this.s,
      stats: () => this.scene.stats,
      music: () => this.music.stats,
      custom: () => this.custom.info,
      look: () => ({ ...this.scene.look }),
      settings: (patch?: Record<string, unknown>) => { if (patch) settings.set(patch as never); return settings.get(); },
      vertexScreen: (v: number) => this.scene.vertexScreen(v),
      edgeScreen: (e: number) => this.scene.edgeScreen(e),
      hexScreen: (h: number) => this.scene.hexScreen(h),
      hexCenter,
      legalSettlements: () => legalSettlements(this.s, HUMAN, this.s.phase === 'setupSettlement'),
      legalRoads: () => legalRoads(this.s, HUMAN),
      setSpeed: (sp: Speed) => { this.speed = sp; },
      busy: () => this.busy,
      give: (r: Partial<ResCounts>) => { for (const k of CARDS) this.s.players[HUMAN].resources[k] += r[k] ?? 0; this.refresh(); },
      newGame: (seed: number, config: Partial<GameConfig> = {}, players = 4) => { document.querySelector('.start')?.remove(); this.newGame(seed, 'Wanderer', config, players); },
      legalShips: () => legalShips(this.s, HUMAN),
      act: (a: Action) => this.humanAct(a),
      paired: () => pairedPartner(this.s, this.s.roller),
      tutorial: () => this.tutorial,
      scene: () => this.scene,
      /** Headlessly fast-forward with bots in every seat, then redraw the board. */
      advance: (turns: number) => {
        const end = this.s.turn + turns;
        let guard = 0;
        while (this.s.phase !== 'gameOver' && this.s.turn < end && guard++ < 20000) {
          const p = actingPlayer(this.s);
          const d = decide(this.s, p, this.persOf(p), this.mem[p]);
          if (d.kind === 'action' && !validate(this.s, d.action)) applyAction(this.s, d.action);
          else if (d.kind === 'action') break;
        }
        this.save();
        this.scene.setPickMode(null);
        this.scene.buildBoard(this.s, this.seed);
        this.hud.setDice(this.s.dice, this.s.keeps ? this.s.keeps.event : undefined);
        this.generation++;
        this.busy = false; this.pumping = false;
        this.refresh();
        void this.pump();
        return { turn: this.s.turn, phase: this.s.phase };
      },
      vertexWorld: (v: number) => { const p = vertexPos(v); return { x: p.x, y: p.y, z: p.z }; },
      keepsSpots: () => (this.s.keeps ? K.legalKnightSpots(this.s, HUMAN) : []),
      inventorHexes: () => (this.s.keeps ? K.inventorHexes(this.s) : []),
      autopilot: (on = true) => { this.autopilot = on; if (on) void this.pump(); },
      camera: (px: number, py: number, pz: number, tx: number, tz: number) => { this.scene.camera.position.set(px, py, pz); this.scene.controls.target.set(tx, 0, tz); this.scene.controls.update(); },
      cam: () => { const c = this.scene.camera.position, t = this.scene.controls.target; return { cx: c.x, cy: c.y, cz: c.z, tx: t.x, tz: t.z }; },
      totalCards: () => this.s.players.map((p) => totalRes(p.resources)),
    };
  }
}
