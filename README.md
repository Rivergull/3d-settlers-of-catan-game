# Hexhaven — 3D island-settlers board game (1 human vs 3–5 bots)

**Play:** double-click `hexhaven-3d.html`. It is fully self-contained (Three.js, code, CSS, textures and audio are all generated/inlined; no network, no server).

## What's in the box
- **Base game** for 4 players on the classic 19-hex isle.
- **Grand Table** (5–6 players): 30-hex board, 11 ports, 28 tokens, 34-card dev deck, 24-card bank. Between turns either the
  *Paired Players* rule (the 3rd player clockwise of the roller takes a P2 turn: build, bank/port trade, sail and play a
  card; no player trades) or the classic *Special Build Phase*.
- **Tides & Isles** (seafaring): ships, ship moves, the pirate, gold fields, fog reveals, island bonuses and the Longest
  Trade Route. Three scenarios: *New Horizons* (14 VP), *Archipelago of Four* (13 VP) and *The Mistlands* (12 VP).
- **Keeps & Knights** (13 VP, 15 with Tides & Isles): commodities, a third (event) die, the barbarian fleet, knights
  (raise/activate/promote/ride/chase/displace), city walls, Trade/Politics/Science improvements with level-3 perks and
  metropolises, the Defender of the Isle, and 47 progress cards (max 4 in hand; VP cards are revealed at once).
- All expansions combine freely in the **New Game** screen; the VP target and board size adapt and every bot plays every
  combination.
- **Interactive tutorials** (Basics, Grand Table, Tides & Isles, Keeps & Knights) with spotlight overlays, plus a
  first-time banner per expansion.
- **Settings**: audio sliders on Web Audio buses, a rebindable keymap (conflicts swap), tutorials, bot speed, follow camera,
  custom cursor, pan sensitivity, FPS readout and quality preset. Saved in `localStorage`.
- **Appearance** (Settings → Appearance, all live mid-game): 5 tabletops (Tavern Oak, Emerald Gaming Felt, Starlit Slate &
  Brass, Cartographer's Desk, Cozy Fireside Stone) plus a Wonderland snowy quilt, each with its own light rig, and 5 board
  borders (Classic Walnut & Brass, Carved Ivory Marble & Gold, Forged Obsidian & Copper, Weathered Driftwood & Rope, Royal
  Jade & Mahogany) plus a Wonderland frosted candy-cane frame. The frame is one watertight swept solid, so it stays opaque
  from every angle and at every board size.
- **Christmas Wonderland theme** (Settings or New Game): gingerbread houses and castles, candy-cane roads, sleigh-boats,
  nutcracker knights, biscuit walls, a gingerbread cathedral metropolis, a grumpy snowman robber, an ice-breaker pirate, a
  toy-sack peddler merchant, snowy tiles, sapphire ice-floe sea, sugar-cookie tokens, lantern skiffs, snow-dusted dice,
  frosted HUD, falling snow and sleigh-bell / celesta accents. Player colours stay on roofs, banners, tunics and sails.
- **Procedural music** (Settings → Audio or the ♪ button): Holiday Theme, Chill Lo-Fi and Chill Café Shop, or Off. All
  synthesised live with a lookahead scheduler, warm filtering, delay/reverb, swing and humanisation, with 0.8 s crossfades
  and no audio files.

## Controls
Drag to orbit, right-drag to pan, scroll to zoom. **WASD / arrows** pan (camera-relative, eased, faster when zoomed
out), **Q/E** rotate, **Home/V** reset view. **R/Space** roll or end turn · **T** trade · **1** road · **2** settlement ·
**3** city · **4** dev card · **5** ship · **6** knight · **7** wall · **F** bot speed · **Esc** cancel / settings. All keys are
rebindable in Settings.

## Play online
Every push to `main` runs `.github/workflows/pages.yml`, which tests and builds the game and publishes the
self-contained build as the site's `index.html` on GitHub Pages:
<https://rivergull.github.io/3d-settlers-of-catan-game/>. You can also download `hexhaven-3d.html` and open it offline.

## Develop
```bash
npm install
npm run dev      # Vite dev server
npm test         # Vitest: rules for every expansion + headless bot games for every combination
npm run build    # tsc + vite-plugin-singlefile -> dist/index.html -> hexhaven-3d.html
```

## Layout
| Folder | Contents |
| --- | --- |
| `src/engine/` | Pure deterministic rules on an axial hex graph built from coordinates (any board size). `maps.ts` (classic/grand boards), `tides.ts` (seafaring scenarios), `keeps.ts` (Keeps & Knights), `game.ts` (turn flow, validation, events), `longestRoad.ts` (roads + ships). Tests: `engine`, `grand`, `tides`, `keeps`. |
| `src/ai/` | Utility-scored bots: Ivo (Builder), Sable (Expansionist), Grimm (Warlord), Maren (Merchant), Corvin (Navigator). `botKeeps.ts` adds defence, improvements and progress-card play. `sim.test.ts` plays full bot games for base, 5–6 players, each seafaring scenario, Keeps alone and all three combined. |
| `src/scene/` | `frames.ts` (solid swept borders), `tabletops.ts`, `theme.ts`, `xmasPieces.ts`, `snow.ts`. Procedural low-poly tiles, shoreline distance field driving island + ocean shaders, ships, pirate, fog banks, gold fields, knights, walls, metropolises, merchant, keyboard camera, ghosts and raycast picking. |
| `src/audio/` | Web Audio synthesis on master / SFX / UI / ambient buses; `music.ts` is the procedural music engine. |
| `src/ui/` | HUD, New Game modal, settings, tutorials, custom tabletop cursor, Keeps panels (barbarian track, improvements, progress hand, event die). |
| `src/controller.ts` | Glues engine ↔ AI ↔ scene ↔ HUD; bot pacing (1× / 2× / Instant). |
