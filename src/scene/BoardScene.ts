import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GRAPH, graphOf, isLandHex, pips, type GameState } from '../engine';
import { ShoreField } from './shore';
import { DICE_TRAY_POS, DiceTray } from './dice';
import type { Texture } from 'three';
import { makePorts, makeTokens, tokenMesh, type PortVisual } from './dressing';
import { SUN_DIR, makeEnvironment, makeIsland, makeRenderer, makeSeaBed } from './environment';
import { disposeTree, makeBorderFrame } from './frames';
import { lightingFor, makeTabletop } from './tabletops';
import { isCafe, makeCafe } from './cafe';
import { makeSnow } from './snow';
import { setThemeFlag, type BorderId, type TabletopId, type ThemeId } from './theme';
import { TABLE_Y, TILE_TOP, WATER_Y, dims, edgeInfo, hexCenter, setLayout, vertexPos } from './layout';
import { makeGhostMaterial, makeTerrainMaterial, sharedUniforms } from './materials';
import { makeIceFloes, makeOcean } from './ocean';
import { PLAYER_COLORS, cityGeometry, knightGeometry, makePiece, pirateGeometry, robberGeometry, roadGeometry, settlementGeometry, shipGeometry, wallGeometry } from './pieces';
import { buildTile } from './terrain';
import { Rand, easeInOut, easeOutBack, easeOutBounce, merge, paint, place, tween, updateTweens } from './util';

const UP = new THREE.Vector3(0, 1, 0);
const NO_AXIS = { x: 0, z: 0, rot: 0, zoom: 0 };

export type GhostKind = 'settlement' | 'city' | 'road' | 'robber' | 'ship' | 'pirate' | 'knight' | 'wall';
export interface PickMode {
  kind: 'vertex' | 'edge' | 'hex';
  targets: number[];
  ghost: GhostKind;
  color: string;
  onPick: (id: number) => void;
  /** Per-target ghost override (mixed road/ship or robber/pirate picks). */
  ghostFor?: (id: number) => GhostKind;
}

interface GhostItem { root: THREE.Object3D; mesh: THREE.Mesh; hit: THREE.Mesh; id: number; baseY: number; phase: number }
interface Popup { el: HTMLElement; pos: THREE.Vector3; t0: number }

export class BoardScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private boardGroup = new THREE.Group();
  private pieceGroup = new THREE.Group();
  private ghostGroup = new THREE.Group();
  private windmills: THREE.Object3D[] = [];
  private ports: PortVisual[] = [];
  private buildings = new Map<number, { obj: THREE.Group; city: boolean; player: number }>();
  private roads = new Map<number, THREE.Group>();
  private robber: THREE.Group;
  private robberHex = -1;
  private pirate: THREE.Group;
  private pirateHex = -1;
  private ships = new Map<number, THREE.Group>();
  private fog = new Map<number, THREE.Group>();
  private bobbers: { obj: THREE.Object3D; y: number; ph: number }[] = [];
  private state: GameState | null = null;
  private seed = 1;
  private goldMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.95, roughness: 0.22, emissive: '#5a3a00', emissiveIntensity: 0.35, envMapIntensity: 1.8 });
  private fogMat = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 1, flatShading: true, transparent: true, opacity: 0.94, envMapIntensity: 0.6 });
  readonly dice: DiceTray;
  private ghosts: GhostItem[] = [];
  private ghostMat: THREE.ShaderMaterial = makeGhostMaterial('#fff');
  private ghostHoverMat: THREE.ShaderMaterial = makeGhostMaterial('#fff', true);
  private mode: PickMode | null = null;
  private hovered: GhostItem | null = null;
  hoveringGhost = false;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private downAt: { x: number; y: number } | null = null;
  private popups: Popup[] = [];
  private glow = { hexes: [] as number[], t0: -1e9 };
  private robberShade = { from: 0, to: 1, t0: 0 };
  private terrainMat = makeTerrainMaterial();
  private crystalMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.85, roughness: 0.18, emissive: '#3a3a8a', emissiveIntensity: 0.35, envMapIntensity: 1.6 });
  private frames = 0;
  private fpsT0 = performance.now();
  fps = 0;
  cameraFollow = true;
  onHoverChange?: (id: number | null) => void;
  /** Click on the board while a pick mode is active but no legal target was hit. */
  onMissClick?: () => void;
  onDragChange?: (dragging: boolean) => void;
  /** Keyboard pan source (camera-relative); set by the controller. */
  input?: { axis(): { x: number; z: number; rot: number; zoom: number } };
  panSensitivity = 1;
  /** Max distance of the orbit target from the board centre. */
  boundsR = 7;
  private panVel = new THREE.Vector3();
  private rotVel = 0;
  private zoomVel = 0;
  private readonly kc = { fwd: new THREE.Vector3(), right: new THREE.Vector3(), next: new THREE.Vector3(), off: new THREE.Vector3() };
  private lastFrame = performance.now();
  private dragging = false;
  private ocean!: THREE.Mesh;
  private oceanDetail = 1;
  private seaGroup = new THREE.Group();
  private shoreTex: Texture | null = null;
  private layoutKey = '';
  private sun!: THREE.DirectionalLight;
  private lights!: { hemi: THREE.HemisphereLight; rim: THREE.DirectionalLight; fill: THREE.DirectionalLight };
  private tableGroup = new THREE.Group();
  private frameGroup = new THREE.Group();
  private frameKey = '';
  private tableKey = '';
  private quality: 'high' | 'medium' | 'low' = 'high';
  /** Per-frame animation hook of the current tabletop (café traffic), if any. */
  private tableUpdate: ((time: number) => void) | null = null;
  private tableScale: ((px: number) => void) | null = null;
  private floes: THREE.Group | null = null;
  private snow: THREE.Points | null = null;
  /** Current look: tabletop, border, theme and falling snow. */
  readonly look: { tabletop: TabletopId; border: BorderId; theme: ThemeId; snow: boolean } = { tabletop: 'oak', border: 'walnut', theme: 'classic', snow: true };

  constructor(private container: HTMLElement, private popupLayer: HTMLElement) {
    this.renderer = makeRenderer(container);
    this.camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 200);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.resetCamera();
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 28;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = 1.2;
    this.controls.screenSpacePanning = false;
    this.controls.addEventListener('change', () => {
      const t = this.controls.target;
      t.y = 0;
      const r = Math.hypot(t.x, t.z);
      if (r > this.boundsR) { t.x *= this.boundsR / r; t.z *= this.boundsR / r; }
    });

    const env = makeEnvironment(this.renderer, this.scene);
    this.sun = env.sun;
    this.lights = { hemi: env.hemi, rim: env.rim, fill: env.fill };
    this.ocean = makeOcean(SUN_DIR);
    this.scene.add(this.tableGroup, this.frameGroup, this.seaGroup, this.ocean);
    this.rebuildTable();
    this.dice = new DiceTray(DICE_TRAY_POS);
    this.scene.add(this.dice.group, this.boardGroup, this.pieceGroup, this.ghostGroup);

    this.robber = makePiece(robberGeometry(), 0.42);
    (this.robber.children[0] as THREE.Mesh).material = new THREE.MeshPhysicalMaterial({ vertexColors: true, flatShading: true, roughness: 0.38, clearcoat: 0.8, clearcoatRoughness: 0.2 });
    this.scene.add(this.robber);
    this.robber.visible = false;
    this.pirate = makePiece(pirateGeometry(), 0.6);
    (this.pirate.children[1] as THREE.Mesh).visible = false;
    this.pirate.visible = false;
    this.scene.add(this.pirate);

    const el = this.renderer.domElement;
    el.addEventListener('pointermove', (e) => this.onPointerMove(e));
    el.addEventListener('pointerdown', (e) => { this.downAt = { x: e.clientX, y: e.clientY }; });
    window.addEventListener('pointermove', (e) => {
      if (!this.downAt || this.dragging) return;
      if (Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 6) { this.dragging = true; this.onDragChange?.(true); }
    });
    window.addEventListener('pointerup', () => { if (this.dragging) { this.dragging = false; this.onDragChange?.(false); } });
    el.addEventListener('pointerup', (e) => this.onPointerUp(e));
    window.addEventListener('resize', () => this.resize());
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  resetCamera() {
    const k = this.boundsR / 7;
    this.camera.position.set(1.6 * k, 13.5 * k, 12.5 * k);
    this.controls.target.set(1.4 * k, 0, 0.9 * k);
    this.panVel.set(0, 0, 0);
    this.rotVel = 0;
    this.zoomVel = 0;
    this.controls.update();
  }

  /** True while keyboard panning/rotation is moving the camera. */
  get keyPanning() { return this.panVel.lengthSq() > 0.01 || Math.abs(this.rotVel) > 0.05 || Math.abs(this.zoomVel) > 0.05; }

  /** Graphics preset: shadow resolution, pixel-ratio cap, ocean mesh detail. */
  applyQuality(q: 'high' | 'medium' | 'low') {
    const cfg = { high: { shadow: 2048, pr: 2, ocean: 1 }, medium: { shadow: 1024, pr: 1.5, ocean: 0.65 }, low: { shadow: 512, pr: 1, ocean: 0.4 } }[q];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, cfg.pr));
    if (this.sun.shadow.mapSize.x !== cfg.shadow) {
      this.sun.shadow.mapSize.set(cfg.shadow, cfg.shadow);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    if (this.oceanDetail !== cfg.ocean) {
      this.oceanDetail = cfg.ocean;
      this.rebuildOcean();
    }
    this.quality = q;
    this.rebuildTable();
    this.updateSnowScale();

  }

  /** Frame-rate independent, camera-relative keyboard panning with eased velocity. */
  private updateKeyboardCamera(dt: number) {
    const ax = this.input?.axis() ?? NO_AXIS;
    const fwd = this.kc.fwd, right = this.kc.right, t = this.controls.target, pos = this.camera.position;
    this.camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    right.crossVectors(fwd, UP).normalize();
    const dist = pos.distanceTo(t);
    const speed = 6.5 * this.panSensitivity * THREE.MathUtils.clamp(dist / 14, 0.35, 2.2);
    const want = fwd.multiplyScalar(ax.z).addScaledVector(right, ax.x);
    if (want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(speed);
    const pressing = ax.x !== 0 || ax.z !== 0;
    this.panVel.lerp(want, 1 - Math.exp(-dt * (pressing ? 9 : 6)));
    if (this.panVel.lengthSq() < 1e-5 && !pressing) this.panVel.set(0, 0, 0);
    const wantRot = ax.rot * 1.6;
    this.rotVel += (wantRot - this.rotVel) * (1 - Math.exp(-dt * 8));
    if (Math.abs(this.rotVel) < 1e-3 && !ax.rot) this.rotVel = 0;
    // Zoom velocity is in log-distance units/sec, so speed scales with distance and is frame-rate independent.
    const wantZoom = ax.zoom * 1.35 * Math.sqrt(this.panSensitivity);
    this.zoomVel += (wantZoom - this.zoomVel) * (1 - Math.exp(-dt * (ax.zoom ? 10 : 7)));
    if (Math.abs(this.zoomVel) < 1e-3 && !ax.zoom) this.zoomVel = 0;
    if (this.panVel.lengthSq() === 0 && this.rotVel === 0 && this.zoomVel === 0) return;
    if (this.panVel.lengthSq() > 0) {
      const next = this.kc.next.copy(t).addScaledVector(this.panVel, dt);
      const r = Math.hypot(next.x, next.z);
      if (r > this.boundsR) { next.x *= this.boundsR / r; next.z *= this.boundsR / r; }
      const applied = next.sub(t);
      t.add(applied);
      pos.add(applied);
    }
    const off = this.kc.off.subVectors(pos, t);
    if (this.rotVel) off.applyAxisAngle(UP, this.rotVel * dt);
    if (this.zoomVel) {
      const d = off.length();
      const nd = THREE.MathUtils.clamp(d * Math.exp(-this.zoomVel * dt), this.controls.minDistance, this.controls.maxDistance);
      if (d > 1e-6) off.multiplyScalar(nd / d);
      if (nd === this.controls.minDistance || nd === this.controls.maxDistance) this.zoomVel *= 0.5;
    }
    pos.copy(t).add(off);
  }

  private resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.updateSnowScale();
  }

  private updateSnowScale() {
    const h = window.innerHeight * this.renderer.getPixelRatio();
    const px = h / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.tableScale?.(px);
    if (this.snow) (this.snow.material as THREE.ShaderMaterial).uniforms.uScale.value = px;
  }

  // ───────────────────────── appearance ─────────────────────────

  /**
   * Apply tabletop / border / theme / snow live. Only the parts that changed are rebuilt, and every
   * replaced geometry, material and texture is disposed. Game state is untouched.
   */
  setAppearance(next: Partial<BoardScene['look']>) {
    const prev = { ...this.look };
    Object.assign(this.look, next);
    const L = this.look;
    if (L.theme !== prev.theme) {
      setThemeFlag(L.theme);
      const rm = this.robber.children[0] as THREE.Mesh;
      rm.geometry.dispose();
      rm.geometry = robberGeometry();
      (this.pirate.children[0] as THREE.Mesh).geometry = pirateGeometry();
      this.dice.setFestive(L.theme === 'christmas');
      this.windmills = [];
      if (this.state) {
        this.rebuildSea(this.state, 1234);
        this.buildBoard(this.state, this.seed);
      } else {
        this.rebuildOcean();
      }
    }
    if (L.tabletop !== prev.tabletop) this.rebuildTable();
    if (L.border !== prev.border) this.rebuildFrame();
    this.applyLighting();
    this.syncSnow();
  }

  private applyLighting() {
    const l = lightingFor(this.look.tabletop, this.look.theme);
    const bg = this.scene.background as THREE.Color;
    bg.set(l.bg);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.set(l.bg);
    fog.near = l.fogNear;
    fog.far = l.fogFar;
    // The café street needs a deep frustum; the plain tabletops keep a tight one for depth precision.
    const cafe = isCafe(this.look.tabletop);
    const near = cafe ? 0.25 : 0.1, far = cafe ? 4200 : 200;
    if (this.camera.near !== near || this.camera.far !== far) { this.camera.near = near; this.camera.far = far; this.camera.updateProjectionMatrix(); }
    this.sun.color.set(l.sun); this.sun.intensity = l.sunI;
    this.lights.hemi.color.set(l.hemiSky); this.lights.hemi.groundColor.set(l.hemiGround); this.lights.hemi.intensity = l.hemiI;
    this.lights.rim.color.set(l.rim); this.lights.rim.intensity = l.rimI;
    this.lights.fill.color.set(l.fill); this.lights.fill.intensity = l.fillI;
    this.scene.environmentIntensity = l.env;
    this.renderer.toneMappingExposure = l.exposure;
  }

  private syncSnow() {
    const want = this.look.theme === 'christmas' && this.look.snow;
    if (want && !this.snow) {
      this.snow = makeSnow(dims.seaR + 5);
      this.scene.add(this.snow);
      this.updateSnowScale();
    } else if (!want && this.snow) {
      this.scene.remove(this.snow);
      disposeTree(this.snow);
      this.snow = null;
    }
  }

  private rebuildTable() {
    const cafe = isCafe(this.look.tabletop);
    const key = `${this.look.tabletop}:${dims.seaR.toFixed(2)}${cafe ? ':' + this.quality : ''}`;
    if (key === this.tableKey) return;
    this.tableKey = key;
    for (const c of [...this.tableGroup.children]) { this.tableGroup.remove(c); disposeTree(c); }
    const t = cafe ? makeCafe(this.look.tabletop, dims.seaR, this.quality) : makeTabletop(this.look.tabletop, dims.seaR);
    this.tableUpdate = (t.userData.update as ((time: number) => void) | undefined) ?? null;
    this.tableScale = (t.userData.setScale as ((px: number) => void) | undefined) ?? null;
    this.tableGroup.add(t);
    this.updateSnowScale();
  }

  private rebuildFrame() {
    const key = `${this.look.border}:${dims.seaR.toFixed(3)}`;
    if (key === this.frameKey) return;
    this.frameKey = key;
    for (const c of [...this.frameGroup.children]) { this.frameGroup.remove(c); disposeTree(c); }
    this.frameGroup.add(makeBorderFrame(dims.seaR, this.look.border));
  }

  // ───────────────────────── board construction ─────────────────────────

  private rebuildOcean() {
    this.scene.remove(this.ocean);
    this.ocean.geometry.dispose();
    (this.ocean.material as THREE.Material).dispose();
    this.ocean = makeOcean(SUN_DIR, this.oceanDetail, dims.seaR, this.shoreTex);
    this.scene.add(this.ocean);
  }

  /** Frame, sandy base, ocean and dice tray sized for the current map (cheap enough to redo on fog reveals). */
  rebuildSea(s: GameState, seed: number) {
    disposeTree(this.seaGroup);
    this.seaGroup.clear();
    this.floes = null;
    const field = new ShoreField(s);
    this.shoreTex?.dispose();
    this.shoreTex = field.texture(dims.seaR);
    this.seaGroup.add(makeSeaBed(dims.seaR));
    this.rebuildFrame();
    this.rebuildTable();
    if (!field.empty) this.seaGroup.add(makeIsland(field, Math.min(dims.seaR, dims.landR + 1.4), seed));
    if (this.look.theme === 'christmas') {
      this.floes = makeIceFloes(dims.seaR, (x, z) => field.empty || field.dist(x, z) > 1.1);
      this.seaGroup.add(this.floes);
    }
    if (this.snow) { this.scene.remove(this.snow); disposeTree(this.snow); this.snow = null; this.syncSnow(); }
    this.rebuildOcean();
    this.dice.group.position.set(dims.seaR + 1.5, TABLE_Y, 3.6 * dims.k);
  }

  buildBoard(s: GameState, seed: number) {
    setLayout(s);
    const key = `${s.coords.length}:${dims.seaR.toFixed(2)}:${s.hexes.map((h) => (h.terrain === 'sea' || h.hidden ? 0 : 1)).join('')}`;
    if (key !== this.layoutKey) {
      this.layoutKey = key;
      this.rebuildSea(s, 1234);
      this.boundsR = dims.boundsR;
      this.controls.maxDistance = 28 * dims.k;
      this.resetCamera();
    }
    // free GPU resources of the previous island (shared materials are kept)
    this.boardGroup.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        if (mat === this.terrainMat || mat === this.crystalMat || mat === this.goldMat || mat === this.fogMat) continue;
        (mat as THREE.MeshStandardMaterial).map?.dispose();
        mat.dispose();
      }
    });
    this.boardGroup.clear();
    this.windmills = [];
    this.fog.clear();
    this.state = s;
    this.seed = seed;
    const geoms: THREE.BufferGeometry[] = [];
    const crystals: THREE.BufferGeometry[] = [];
    const gold: THREE.BufferGeometry[] = [];
    s.hexes.forEach((h, i) => {
      const c = hexCenter(i);
      if (h.hidden) { this.boardGroup.add(this.makeFog(i)); return; }
      if (h.terrain === 'sea') return;
      const t = buildTile(h.terrain, (seed * 31 + i * 977) | 0);
      for (const g of t.geoms) geoms.push(g.translate(c.x, 0, c.z));
      for (const g of t.crystals) crystals.push(g.translate(c.x, 0, c.z));
      for (const g of t.gold ?? []) gold.push(g.translate(c.x, 0, c.z));
      for (const w of t.windmills) this.windmills.push(this.makeWindmill(c.x + w.x, w.y, c.z + w.z, w.ry));
    });
    if (geoms.length) {
      const terrain = new THREE.Mesh(merge(geoms), this.terrainMat);
      terrain.castShadow = terrain.receiveShadow = true;
      terrain.name = 'terrain';
      this.boardGroup.add(terrain);
    }
    if (crystals.length) {
      const cm = new THREE.Mesh(merge(crystals), this.crystalMat);
      cm.castShadow = true;
      this.boardGroup.add(cm);
    }
    if (gold.length) {
      const gm = new THREE.Mesh(merge(gold), this.goldMat);
      gm.castShadow = true;
      this.boardGroup.add(gm);
    }
    this.boardGroup.add(makeTokens(s));
    const ports = makePorts(s);
    this.ports = ports.visuals;
    this.boardGroup.add(ports.group, ...this.windmills);
    this.pieceGroup.clear();
    this.buildings.clear();
    this.roads.clear();
    this.ships.clear();
    this.extras.clear();
    this.bobbers = [];
    this.robberHex = -1;
    this.pirateHex = -1;
    this.robber.visible = false;
    this.pirate.visible = false;
    this.syncPieces(s);
  }

  /** Drifting cloud bank over an unexplored hex. */
  private makeFog(h: number): THREE.Group {
    const g = new THREE.Group();
    const c = hexCenter(h);
    g.position.set(c.x, 0, c.z);
    const rand = new Rand(h * 131 + 7);
    const parts: THREE.BufferGeometry[] = [];
    const disc = new THREE.CylinderGeometry(0.98, 1.0, 0.12, 6);
    parts.push(place(disc, 0, 0.0, 0));
    for (let i = 0; i < 11; i++) {
      const a = rand.next() * Math.PI * 2, d = rand.range(0, 0.62);
      const r = rand.range(0.2, 0.36);
      const puff = new THREE.IcosahedronGeometry(r, 0);
      parts.push(place(puff, Math.sin(a) * d, 0.08 + rand.range(0, 0.2), Math.cos(a) * d, rand.next() * 6, [1, 0.62, 1]));
    }
    const geo = merge(parts.map((p) => paint(p, '#ffffff', rand, 0.04)));
    const m = new THREE.Mesh(geo, this.fogMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.renderOrder = 2;
    g.add(m);
    g.userData.phase = rand.next() * 6;
    this.fog.set(h, g);
    return g;
  }

  /** Mist parts and the tile rises out of the sea. */
  async revealHex(s: GameState, h: number, dur: number) {
    this.state = s;
    const cloud = this.fog.get(h);
    this.fog.delete(h);
    const hex = s.hexes[h];
    const c = hexCenter(h);
    let tile: THREE.Group | null = null;
    if (hex.terrain !== 'sea') {
      tile = new THREE.Group();
      const b = buildTile(hex.terrain, (this.seed * 31 + h * 977) | 0);
      if (b.geoms.length) tile.add(Object.assign(new THREE.Mesh(merge(b.geoms), this.terrainMat), { castShadow: true, receiveShadow: true }));
      if (b.crystals.length) tile.add(new THREE.Mesh(merge(b.crystals), this.crystalMat));
      if (b.gold?.length) tile.add(new THREE.Mesh(merge(b.gold), this.goldMat));
      for (const w of b.windmills) tile.add(this.makeWindmill(w.x, w.y, w.z, w.ry));
      if (hex.number !== null) { const tk = tokenMesh(hex.number); tk.position.set(0, TILE_TOP + 0.025, 0); tile.add(tk); }
      tile.position.set(c.x, -0.6, c.z);
      this.boardGroup.add(tile);
      tile.traverse((o) => { if (o.userData.blades) this.windmills.push(o); });
    }
    if (dur > 0) {
      this.focus(c);
      await tween(dur, (t) => {
        if (cloud) {
          const k = easeInOut(Math.min(1, t * 1.4));
          cloud.scale.set(1 + k * 0.6, 1 + k * 1.4, 1 + k * 0.6);
          cloud.position.y = k * 0.5;
          this.fogMat.opacity = 0.94;
          cloud.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.visible = k < 0.98; });
        }
        if (tile) tile.position.y = -0.6 + 0.6 * easeOutBack(THREE.MathUtils.clamp((t - 0.25) / 0.75, 0, 1));
      });
    }
    if (cloud) { this.boardGroup.remove(cloud); cloud.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); }
    if (tile) tile.position.y = 0;
    if (hex.terrain !== 'sea') this.rebuildSea(s, 1234);
  }

  private makeWindmill(x: number, y: number, z: number, ry: number): THREE.Object3D {
    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    holder.rotation.y = ry;
    const blades = new THREE.Group();
    blades.position.z = 0.02;
    const rand = new Rand(Math.floor(x * 1000));
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const spar = place(new THREE.BoxGeometry(0.008, 0.15, 0.006), 0, 0.075, 0);
      const sail = place(new THREE.BoxGeometry(0.035, 0.11, 0.003), 0.02, 0.09, 0);
      spar.rotateZ(a); sail.rotateZ(a);
      parts.push(paint(spar, '#6b4a2b', rand), paint(sail, '#f3ead8', rand, 0.03));
    }
    parts.push(paint(place(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 6), 0, 0, 0, 0, 1, Math.PI / 2), '#6b4a2b', rand));
    const bladeMesh = new THREE.Mesh(merge(parts), this.terrainMat);
    bladeMesh.castShadow = true;
    blades.add(bladeMesh);
    holder.add(blades);
    holder.userData.blades = blades;
    return holder;
  }

  // ───────────────────────── pieces ─────────────────────────

  /** Bring the rendered pieces in line with the state without animation. */
  syncPieces(s: GameState) {
    s.buildings.forEach((b, v) => {
      const cur = this.buildings.get(v);
      if (!b) { if (cur) { this.pieceGroup.remove(cur.obj); this.buildings.delete(v); } return; }
      if (!cur || cur.city !== b.city || cur.player !== b.player) void this.placeBuilding(v, b.player, b.city, 0);
    });
    s.roads.forEach((p, e) => {
      const cur = this.roads.get(e);
      if (p < 0) { if (cur) { this.pieceGroup.remove(cur); this.roads.delete(e); } return; }
      if (!cur) void this.placeRoad(e, p, 0);
    });
    s.ships?.forEach((p, e) => {
      const cur = this.ships.get(e);
      if (p < 0) { if (cur) { this.pieceGroup.remove(cur); this.ships.delete(e); this.bobbers = this.bobbers.filter((b) => b.obj !== cur); } return; }
      if (cur && cur.userData.player !== p) { this.pieceGroup.remove(cur); this.ships.delete(e); }
      if (!this.ships.has(e)) void this.placeShip(e, p, 0);
    });
    if (this.robberHex !== s.robberHex) void this.moveRobber(s.robberHex, 0);
    if (this.pirateHex !== s.pirateHex) void this.movePirate(s.pirateHex, 0);
    this.syncExtras?.(s);
  }

  /** Expansion piece layers (Keeps & Knights knights, walls, metropolises). */
  syncExtras?: (s: GameState) => void;
  readonly extras = new Map<string, THREE.Object3D>();
  addExtra(key: string, obj: THREE.Object3D) { this.removeExtra(key); this.extras.set(key, obj); this.pieceGroup.add(obj); }
  removeExtra(key: string) { const o = this.extras.get(key); if (o) { this.pieceGroup.remove(o); this.extras.delete(key); } }
  get pieces() { return this.pieceGroup; }

  /** Where a ship floats on an edge: nudged off the coast into open water. */
  shipPose(e: number): { pos: THREE.Vector3; angle: number } {
    const info = edgeInfo(e);
    const pos = info.mid.clone();
    const s = this.state;
    if (s) {
      const g = graphOf(s);
      const land = g.edges[e].hexes.filter((h) => isLandHex(s, h));
      const sea = g.edges[e].hexes.filter((h) => !isLandHex(s, h));
      if (land.length === 1) {
        const away = pos.clone().sub(hexCenter(land[0])).setY(0).normalize();
        pos.addScaledVector(away, sea.length ? 0.42 : 0.42);
      }
    }
    pos.y = WATER_Y - 0.01;
    return { pos, angle: info.angle };
  }

  async placeShip(e: number, player: number, dur: number, onLand?: () => void) {
    const { pos, angle } = this.shipPose(e);
    const obj = makePiece(shipGeometry(PLAYER_COLORS[player]), 0.5);
    obj.children[1].visible = false;
    obj.position.copy(pos);
    obj.rotation.y = angle;
    obj.userData.player = player;
    this.pieceGroup.add(obj);
    this.ships.set(e, obj);
    const bob = { obj, y: pos.y, ph: e * 1.7 };
    if (dur > 0) {
      this.focus(pos);
      let landed = false;
      await tween(dur, (t) => {
        const b = easeOutBounce(t);
        obj.position.y = pos.y + (1 - b) * 1.1;
        obj.rotation.z = (1 - t) * 0.4;
        if (!landed && t > 0.36) { landed = true; onLand?.(); }
      });
    } else onLand?.();
    this.bobbers.push(bob);
  }

  async moveShip(from: number, to: number, player: number, dur: number) {
    const obj = this.ships.get(from);
    if (!obj) { await this.placeShip(to, player, dur); return; }
    this.ships.delete(from);
    this.ships.set(to, obj);
    const bob = this.bobbers.find((b) => b.obj === obj);
    const a = obj.position.clone(), r0 = obj.rotation.y;
    const { pos, angle } = this.shipPose(to);
    let dr = angle - r0;
    while (dr > Math.PI / 2) dr -= Math.PI;
    while (dr < -Math.PI / 2) dr += Math.PI;
    if (bob) bob.y = pos.y;
    if (dur > 0) {
      this.focus(pos);
      const mid = a.clone().lerp(pos, 0.5);
      await tween(dur, (t) => {
        const k = easeInOut(t);
        // gentle arc through open water
        obj.position.set(a.x + (pos.x - a.x) * k, pos.y + Math.sin(Math.PI * k) * 0.08, a.z + (pos.z - a.z) * k);
        obj.position.x += (mid.x - (a.x + pos.x) / 2) * Math.sin(Math.PI * k);
        obj.rotation.y = r0 + dr * k;
        obj.rotation.z = Math.sin(Math.PI * k * 2) * 0.12;
      });
    }
    obj.position.copy(pos);
    obj.rotation.set(0, r0 + dr, 0);
  }

  async movePirate(hex: number, dur: number) {
    if (hex < 0) { this.pirate.visible = false; this.pirateHex = hex; return; }
    const to = hexCenter(hex).setY(WATER_Y - 0.01);
    const first = this.pirateHex < 0 || dur <= 0;
    this.pirateHex = hex;
    this.pirate.visible = true;
    if (first) { this.pirate.position.copy(to); this.pirate.rotation.y = 0.6; return; }
    const from = this.pirate.position.clone();
    this.focus(to);
    const yaw0 = this.pirate.rotation.y;
    const yaw1 = Math.atan2(to.x - from.x, to.z - from.z);
    await tween(dur, (t) => {
      const k = easeInOut(t);
      this.pirate.position.lerpVectors(from, to, k);
      this.pirate.position.y = to.y + Math.sin(Math.PI * k) * 0.06;
      this.pirate.rotation.y = yaw0 + (yaw1 - yaw0) * Math.min(1, t * 3);
      this.pirate.rotation.z = Math.sin(Math.PI * k * 3) * 0.1;
    });
    this.pirate.rotation.z = 0;
  }

  async placeBuilding(v: number, player: number, city: boolean, dur: number, onLand?: () => void) {
    const old = this.buildings.get(v);
    const color = PLAYER_COLORS[player];
    const obj = makePiece(city ? cityGeometry(color) : settlementGeometry(color), city ? 0.56 : 0.46);
    const p = vertexPos(v);
    obj.position.copy(p);
    obj.rotation.y = (((v * 37) % 7) - 3) * 0.1;
    this.pieceGroup.add(obj);
    this.buildings.set(v, { obj, city, player });
    if (old) this.pieceGroup.remove(old.obj);
    if (dur > 0) {
      this.focus(p);
      let landed = false;
      await tween(dur, (t) => {
        const b = easeOutBounce(t);
        obj.position.y = p.y + (1 - b) * 1.6;
        obj.children[1].scale.setScalar(0.4 + 0.6 * b);
        if (!landed && t > 0.36) { landed = true; onLand?.(); }
      });
    } else onLand?.();
  }

  async placeRoad(e: number, player: number, dur: number, onLand?: () => void) {
    const info = edgeInfo(e);
    const obj = makePiece(roadGeometry(PLAYER_COLORS[player]), 0.5);
    (obj.children[1] as THREE.Mesh).scale.set(0.4, 1.4, 1);
    obj.position.set(info.mid.x, TILE_TOP - 0.008, info.mid.z);
    obj.rotation.y = info.angle;
    this.pieceGroup.add(obj);
    this.roads.set(e, obj);
    if (dur > 0) {
      this.focus(info.mid);
      let landed = false;
      const y0 = obj.position.y;
      await tween(dur * 0.8, (t) => {
        const b = easeOutBounce(t);
        obj.position.y = y0 + (1 - b) * 1.2;
        obj.rotation.z = (1 - t) * 0.5;
        if (!landed && t > 0.36) { landed = true; onLand?.(); }
      });
    } else onLand?.();
  }

  async moveRobber(hex: number, dur: number) {
    if (hex < 0) {
      this.robber.visible = false;
      this.robberHex = hex;
      sharedUniforms.uRobber.value.set(999, 999, 0);
      this.robberShade = { from: 0, to: 0, t0: performance.now() };
      return;
    }
    this.robber.visible = true;
    const to = hexCenter(hex).setY(TILE_TOP + 0.05);
    const c = hexCenter(hex);
    sharedUniforms.uRobber.value.set(c.x, c.z, sharedUniforms.uRobber.value.z);
    this.robberShade = { from: dur > 0 ? 0 : 1, to: 1, t0: performance.now() };
    if (this.robberHex < 0 || dur <= 0) {
      this.robber.position.copy(to);
      this.robberHex = hex;
      sharedUniforms.uRobber.value.z = 1;
      return;
    }
    const from = this.robber.position.clone();
    this.robberHex = hex;
    this.focus(to);
    await tween(dur, (t) => {
      const k = easeInOut(t);
      this.robber.position.lerpVectors(from, to, k);
      this.robber.position.y = from.y + (to.y - from.y) * k + Math.sin(Math.PI * k) * 1.8;
      this.robber.rotation.y = k * Math.PI * 2;
      this.robber.children[1].visible = t > 0.9 || t < 0.05;
    });
  }

  rollDice(values: [number, number], dur: number, onBounce: () => void) {
    return this.dice.roll(values, dur, onBounce);
  }

  /** Golden pulse over the hexes that just produced. */
  glowHexes(hexes: number[]) {
    this.glow = { hexes: hexes.slice(0, 4), t0: performance.now() };
    hexes.slice(0, 4).forEach((h, i) => {
      const c = hexCenter(h);
      sharedUniforms.uGlow.value[i].set(c.x, c.z, 0);
    });
  }

  popup(world: THREE.Vector3, html: string, color = '#fff') {
    const el = document.createElement('div');
    el.className = 'popup';
    el.innerHTML = html;
    el.style.color = color;
    this.popupLayer.appendChild(el);
    this.popups.push({ el, pos: world.clone(), t0: performance.now() });
  }

  /** Gently pan the camera toward an event (subtle; keeps the user's zoom/angle). */
  focus(p: THREE.Vector3, dur = 700) {
    if (!this.cameraFollow) return;
    const t0 = this.controls.target.clone();
    const goal = t0.clone().lerp(new THREE.Vector3(p.x, 0, p.z), 0.25);
    const camOffset = this.camera.position.clone().sub(t0);
    void tween(dur, (t) => {
      const k = easeInOut(t);
      this.controls.target.lerpVectors(t0, goal, k);
      this.camera.position.copy(this.controls.target).add(camOffset);
    });
  }

  // ───────────────────────── picking ─────────────────────────

  setPickMode(mode: PickMode | null) {
    this.mode = mode;
    this.ghostGroup.clear();
    this.ghosts = [];
    this.hovered = null;
    this.hoveringGhost = false;
    this.renderer.domElement.style.cursor = '';
    if (!mode) return;
    this.ghostMat.uniforms.uColor.value.set(mode.color);
    this.ghostHoverMat.uniforms.uColor.value.set(mode.color);
    const geomOf = (k: GhostKind) => k === 'settlement' ? settlementGeometry('#ffffff') : k === 'city' ? cityGeometry('#ffffff')
      : k === 'road' ? roadGeometry('#ffffff') : k === 'ship' ? shipGeometry('#ffffff') : k === 'pirate' ? pirateGeometry()
        : k === 'knight' ? knightGeometry('#ffffff', 1, true) : k === 'wall' ? wallGeometry('#ffffff') : robberGeometry();
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const ringGeo = new THREE.RingGeometry(0.13, 0.19, 28);
    for (const id of mode.targets) {
      const root = new THREE.Group();
      const kind = mode.ghostFor?.(id) ?? mode.ghost;
      const mesh = new THREE.Mesh(geomOf(kind), this.ghostMat);
      mesh.renderOrder = 5;
      root.add(mesh);
      let hit: THREE.Mesh;
      let base: THREE.Vector3;
      if (mode.kind === 'vertex') {
        base = vertexPos(id);
        hit = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), hitMat);
        hit.position.y = 0.08;
      } else if (mode.kind === 'edge') {
        const info = edgeInfo(id);
        if (kind === 'ship') {
          const pose = this.shipPose(id);
          base = pose.pos.clone().setY(WATER_Y + 0.02);
          root.rotation.y = pose.angle;
        } else {
          base = info.mid.clone().setY(TILE_TOP);
          root.rotation.y = info.angle;
        }
        hit = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.25, 0.56), hitMat);
      } else {
        base = hexCenter(id).setY(kind === 'pirate' ? WATER_Y + 0.02 : TILE_TOP + 0.06);
        hit = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.6, 6), hitMat);
        hit.position.y = 0.2;
      }
      const ring = new THREE.Mesh(ringGeo, this.ghostMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.012;
      if (mode.kind === 'edge') ring.scale.set(1, 2.6, 1);
      root.add(ring, hit);
      root.position.copy(base);
      hit.userData.ghost = this.ghosts.length;
      this.ghostGroup.add(root);
      this.ghosts.push({ root, mesh, hit, id, baseY: base.y, phase: Math.random() * 6 });
    }
  }

  private pick(e: PointerEvent): GhostItem | null {
    if (!this.ghosts.length) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.ghosts.map((g) => g.hit), false);
    return hits.length ? this.ghosts[hits[0].object.userData.ghost as number] : null;
  }

  private onPointerMove(e: PointerEvent) {
    const g = this.pick(e);
    if (g === this.hovered) return;
    if (this.hovered) { this.hovered.mesh.material = this.ghostMat; this.hovered.root.scale.setScalar(1); }
    this.hovered = g;
    if (g) { g.mesh.material = this.ghostHoverMat; g.root.scale.setScalar(1.18); }
    this.renderer.domElement.style.cursor = g ? 'pointer' : '';
    this.hoveringGhost = !!g;
    this.onHoverChange?.(g ? g.id : null);
  }

  private onPointerUp(e: PointerEvent) {
    const d = this.downAt;
    this.downAt = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || e.button !== 0) return;
    const g = this.pick(e);
    if (!g && this.mode) this.onMissClick?.();
    if (g && this.mode) {
      const m = this.mode;
      this.setPickMode(null);
      m.onPick(g.id);
    }
  }

  // ───────────────────────── projection helpers (UI + tests) ─────────────────────────

  screenOf(p: THREE.Vector3): { x: number; y: number } {
    const v = p.clone().project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }
  vertexScreen(v: number) { return this.screenOf(vertexPos(v).add(new THREE.Vector3(0, 0.08, 0))); }
  edgeScreen(e: number) { return this.screenOf(edgeInfo(e).mid.setY(TILE_TOP + 0.05)); }
  hexScreen(h: number) { return this.screenOf(hexCenter(h).setY(TILE_TOP + 0.2)); }
  shipScreen(e: number) { return this.screenOf(this.shipPose(e).pos.setY(0.05)); }
  get stats() {
    const i = this.renderer.info;
    return { fps: this.fps, calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length ?? 0 };
  }

  // ───────────────────────── frame loop ─────────────────────────

  private frame(now: number) {
    const time = now / 1000;
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.updateKeyboardCamera(dt);
    sharedUniforms.uTime.value = time;
    this.tableUpdate?.(time);
    updateTweens(now);
    // ghost bobbing
    for (const g of this.ghosts) g.root.position.y = g.baseY + 0.05 + Math.sin(time * 2.4 + g.phase) * 0.035;
    // ships bob on the swell, pirate rolls, mist drifts
    for (const b of this.bobbers) { b.obj.position.y = b.y + Math.sin(time * 1.4 + b.ph) * 0.015; b.obj.rotation.z = Math.sin(time * 1.1 + b.ph) * 0.05; }
    if (this.pirate.visible) this.pirate.position.y = WATER_Y - 0.01 + Math.sin(time * 1.2) * 0.02;
    for (const f of this.fog.values()) { f.rotation.y = Math.sin(time * 0.15 + f.userData.phase) * 0.25; f.position.y = Math.sin(time * 0.6 + f.userData.phase) * 0.02; }
    if (this.floes) for (const f of this.floes.children) { f.position.y = WATER_Y + 0.012 + Math.sin(time * 1.1 + f.userData.ph) * 0.012; f.rotation.y += dt * 0.03 * (f.userData.ph > 3 ? 1 : -1); }
    // windmills
    for (const w of this.windmills) (w.userData.blades as THREE.Object3D).rotation.z = time * 1.6;
    // signs face the camera (yaw only), boats bob on the swell
    for (const p of this.ports) {
      p.sign.rotation.y = Math.atan2(this.camera.position.x - p.sign.position.x, this.camera.position.z - p.sign.position.z);
      const b = p.boat;
      b.position.y = p.boatBaseY + Math.sin(time * 1.3 + b.position.x) * 0.02;
      b.rotation.z = Math.sin(time * 1.1 + b.position.z) * 0.05;
    }
    // roll glow decay
    const gt = (now - this.glow.t0) / 1000;
    const gi = gt < 0.25 ? gt / 0.25 : Math.max(0, 1 - (gt - 0.25) / 2.4);
    for (let i = 0; i < 4; i++) sharedUniforms.uGlow.value[i].z = i < this.glow.hexes.length ? gi : 0;
    // robber shade fade-in
    const rt = Math.min(1, (now - this.robberShade.t0) / 900);
    sharedUniforms.uRobber.value.z = this.robberShade.from + (this.robberShade.to - this.robberShade.from) * rt;
    // HTML popups
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      const t = (now - p.t0) / 1700;
      if (t >= 1) { p.el.remove(); this.popups.splice(i, 1); continue; }
      const s = this.screenOf(p.pos);
      p.el.style.transform = `translate(-50%, -50%) translate(${s.x}px, ${s.y - 20 - easeOutBack(Math.min(1, t * 1.6)) * 46}px)`;
      p.el.style.opacity = String(t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25);
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.frames++;
    if (now - this.fpsT0 > 1000) { this.fps = Math.round((this.frames * 1000) / (now - this.fpsT0)); this.frames = 0; this.fpsT0 = now; }
  }
}

export { GRAPH, WATER_Y };
