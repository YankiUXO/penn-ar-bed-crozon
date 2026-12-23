# PENN-AR-BED : LE VOILE D'YS — V15 Developer Handoff Guide

This document gives a fresh conversation or contributor everything needed to start **V15** with zero lost context.

---

## 1. Project Identity & Scope Guardrails

- **Game:** **PENN-AR-BED : LE VOILE D'YS — Crique de Crozon** — a bleak, dark-fantasy 14th-century medieval Finistère open-world RPG in a Franco-Belgian *Bande Dessinée* (cel-shaded / hand-inked / painterly gouache) aesthetic.
  - **Aesthetic standard:** Grim, stormy Breton dark fantasy (granite, pale Armorican quartzite, slate, heather, peat, heavy sea fog). Never bright Zelda palettes; never rigid PS1 mannequins.
- **Active Repository:** `https://github.com/YankiUXO/penn-ar-bed-crozon` (`main` branch, auto-deployed to GitHub Pages via `.github/workflows/deploy-pages.yml`).
- **Live GitHub Pages URL:** `https://yankiuxo.github.io/penn-ar-bed-crozon/`
- **CRITICAL SCOPE BOUNDARY:** Do **NOT** touch the older, separate repository `YankiUXO/penn-ar-bed`.
- **Current Release State:** **V14 ("L'Éveil du Veilleur")** on branch `v14-eveil-du-veilleur` (PR to `main` at `88639f2`), succeeding V13 (`88639f2`), V12, V11 (`4f87ab4`), V10 (`ae8b7e3`), and V9 (`2e5844b`).

---

## 2. Tech Stack, Commands & External Asset Specs

- **Stack:** Vite 6 + React 18 + TypeScript 5.7 + Three.js 0.170 (`MeshoptDecoder` bundled offline) / React Three Fiber 8 (`@react-three/drei`) + Zustand 5 + Tailwind CSS 3.4 + self-hosted `@fontsource/{cinzel,crimson-pro,inter}`.
- **Standard commands** (run in the repo root):
  ```bash
  npm install
  npm run dev                 # serves http://localhost:5173
  npx tsc --noEmit && npm run build
  npm run preview             # serves http://localhost:4173
  npm run build:itch          # builds dist/ and packs /tmp/penn-ar-bed-crozon-v14-itch.zip
  ```
- **External Assets & Playtest Guide:** See [`docs/EXTERNAL_ASSETS_SPEC.md`](./EXTERNAL_ASSETS_SPEC.md) for the complete drop-in specification for external DAW regional music (`public/audio/tracks.json`, `-14 LUFS`, 44.1/48 kHz, 128–160 kbps MP3), Blender/Mixamo 24-deform-bone + 3-socket rig & animation contract, `registerCustomModelUrl` hot-testing, and the V14 Human Playtest Checklist.
- **Reproducible Real-DEM Baker (build-time only — zero runtime network calls!):**
  ```bash
  sudo apt-get install -y python3-numpy python3-pil
  /usr/bin/python3 scripts/build_finistere_dem.py
  ```
  - Reference VM versions: `/usr/bin/python3` with `numpy 1.26.4` + `PIL 10.2.0` (`python3` in PATH may be pyenv without numpy/PIL).
  - Pulls/caches **21 real AWS Mapzen Terrarium z12 PNG tiles** (`12` Crozon/Pen-Hir + `9` Monts d'Arrée) under `/tmp/pab_dem_tile_cache/` (never commit `/tmp/*`):
    - **Crozon / Pen-Hir patch:** `lat [48.22, 48.315]`, `lon [-4.67, -4.43]`, `z=12, x=1994..1997, y=1418..1420` (`768×1024`, `-10.71m..113.33m`).
    - **Monts d'Arrée patch:** `lat [48.31, 48.43]`, `lon [-4.02, -3.82]`, `z=12, x=2002..2004, y=1416..1418` (`768×768`, `43.6m..379.34m`).
  - Smooth non-linear S-curve compression across the Aulne gap (`x ∈ [10, 185]`) with stylized **~2.5× vertical relief exaggeration** relative to the compressed horizontal scale (`Crozon 0.34× + HP 0.22×`; `Arrée 0.28× above 175m baseline + HP 0.24×`).
  - Writes 4 prebaked assets directly into `public/world/` (committed in git, zero runtime DEM fetch):
    | File | Size | Format / Purpose |
    | --- | --- | --- |
    | `finistere_dem.bin` | `524,288` B | `512×512` `uint16-le` row-major (`iz=0..511` north `-320` → south `+960`, `ix=0..511` west `-560` → east `+720`), `DEM_MIN_Y = -20.0`, `DEM_MAX_Y = 110.0` |
    | `finistere_masks.png` | `168,854` B | `512×512` RGBA (`R`: biome scalar `0` coastal / `128` landes / `255` pale-quartzite tors; `G`: beaten trail mask; `B`: Yeun Elez bog mask `>= 180` submerged, `64..180` wet margins; `A`: `128 + round(cliffWeight * 127)`, **always `>= 128`**) |
    | `finistere_parchment_map.png` | `714,696` B | `1024×1024` zero-text Franco-Belgian BD parchment chart (shared by minimap & `[M]` World Map) |
    | `finistere_meta.json` | `15,302` B | Schema `11.0` world contract, encoding spec, tile provenance & compression note |
- **Optional Blender 4.0 / Audio / glTF-Transform VM Tooling** (only needed when rebuilding `.glb` models or FluidSynth `.mp3` tracks — prebuilt WebP/meshopt assets are already committed in `public/`):
  ```bash
  sudo apt-get update && sudo apt-get install -y blender python3-numpy python3-pil fluidsynth fluid-soundfont-gm ffmpeg
  python3 scripts/generate_char_textures.py   # 74 1024px PBR PNGs into /tmp/pab_char_pbr_textures/
  blender -b --python scripts/blender_build_characters.py -- --render-preview
  blender -b --python scripts/blender_build_katell.py -- --render-preview
  blender -b --python scripts/blender_build_boat.py -- --render-preview
  blender -b --python scripts/blender_build_villagers.py -- --render-preview
  blender -b --python scripts/blender_build_enemies.py -- --render-preview
  blender -b --python scripts/blender_build_hermit.py -- --render-preview
  # Re-compress GLBs with EXT_meshopt_compression + WebP (via /tmp install of @gltf-transform/cli, never in package.json)
  ```
  - Reference VM versions: Blender `4.0.2`, Node `22.23.5`, npm `12.2.2`, FluidSynth `2.3.4`, FFmpeg `6.1.1`, SoundFont `/usr/share/sounds/sf2/FluidR3_GM.sf2`.
  - Headless browser QA: Python Playwright + Chromium (`/opt/pyenv/shims/python3` with `playwright`). Do **not** install Node Playwright into `package.json`.

---

## 3. Architecture & File Map

### Bootstrap, Bundling, Fonts & Root
- `index.html` *(V12)* — Zero external font/CDN `<link>` tags; **`0` external network requests** at runtime.
- `vite.config.ts` *(V14)* — `base: './'` plus deterministic `manualChunks` splitting:
  - **`boot`** (`8.47 kB` / `3.84 kB` gz): isolates Vite `preload-helper`, `src/config/finistereDem.ts`, and `src/ui/LoadingScreen.tsx` so `index-*.js` (`1.95 kB`) **never** statically imports `game-core`, `game-ui`, `worldColliders.ts`, or `App.tsx` before `await loadFinistereWorldData()` finishes!
  - **`App`** (`85.93 kB`), **`game-core`** (`294.28 kB`), **`game-world`** (`269.86 kB`), **`game-battle`** (`245.52 kB`), **`game-ui`** (`233.61 kB`), **`game-characters`** (`30.01 kB`), **`vendor-r3f`** (`130.92 kB`), **`vendor-react`** (`171.20 kB`), **`vendor-three`** (`756.37 kB`).
- `src/index.css` *(V12)* — Self-hosted `@fontsource` `latin-*.css` imports before `@tailwind base;`: **Cinzel** (`500`, `600`, `700`, `800`), **Crimson Pro** (`400`, `600`, `400-italic`), **Inter** (`400`, `500`, `600`). Covers `U+0000-00FF`, `U+0152-0153` (`Œ`/`œ`), and `U+2000-206F`.
- `src/main.tsx` *(V14)* — Mounts `<LoadingScreen />` immediately during V11 async DEM bootstrap (`await loadFinistereWorldData()` strictly before dynamic `import('./App')`).
- `src/App.tsx` *(V14)* — Orchestrates the complete indie RPG lifecycle: `LoadingScreen` boot handoff (`preloadBootAssets`) → `TitleScreen` → `ClassSelectScreen` → `opening_pan` → `playing` → `ending_climax` → `VictoryOverlay`. Wires global Keyboard (`Tab`, `M`, `C`, `Escape`, `Space` skip) + Gamepad (`A` skip, `Start` options, `Select` map, `DPAD_UP` logbook, `B` back) bindings, explicit `activeNpc` (`'yann' | 'katell' | 'ronan'`) modal routing, and dynamic `musicEngine.setMusicContext(...)` transitions.
- `scripts/pack_itch.mjs` *(NEW, V14)* — Pure-Node (zero extra deps) itch.io archive packager invoked by `npm run build:itch`, writing `/tmp/penn-ar-bed-crozon-v14-itch.zip` with exact size breakdown.

### Config (`src/config/`)
- `src/config/finistereDem.ts` — Pure loader/sampler for `public/world/finistere_dem.bin` & `finistere_masks.png` via `${BASE_URL}world/...` (`flipY = false`, `NoColorSpace`). Isolated in `boot` chunk.
- `src/config/crozonWorld.ts` *(V13)* — `1,280 × 1,280m` Finistère contract (`x ∈ [-560, 720]`, `z ∈ [-320, 960]`, `16×16` chunks × `80m`), water tables (`WATER_LEVEL = 0.0`, `CREEK_WATER_LEVEL = 6.75`, `YEUN_WATER_LEVEL = 22.0`), V10 inner core preservation (`if (z <= 24.0) return hCoast;`), `WORLD_REGIONS` (**9**), `LORE_STELES` (**10**), `PIERS` (**4**), `BRIDGES` (`creek_bridge`), `CAUSEWAYS` (**3**), `DISCOVERABLE_CALVAIRES` (**4**), `FAST_TRAVEL_POINTS` (**10**), `TRAIL_POLYLINES` (**8**), `SEA_STACKS` (**10**), and `WAYSIDE_SITES` (**8**: 4 `pierre_maudite` + 4 `petit_dolmen`).
- `src/config/chunkScatter.ts` *(V13)* — Deterministic per-chunk (`80×80m`) pure-TS scatter generator (LRU cache `64`) with 1:1 `DynamicColliderSpec[]` and wayside exclusions.
- `src/config/worldColliders.ts` *(V13)* — Single-source-of-truth pure module: **`COLLIDER_STATS.total === 320`** static colliders, dynamic chunk collider pool, `4m` spatial hash grid, zero-alloc `resolvePlayerMovement` & `resolveCameraSpringArm`.
- `src/config/difficulty.ts` *(NEW, V14)* — 3 difficulty modes:
  - **`recit`** (*Récit*): `timingMultiplier: 1.4` (`+40%`), `enemyDamageMultiplier: 0.75` (`-25%`), `enemyHpMultiplier: 1.0`, `bossSlowMoScale: 1.0`.
  - **`veilleur`** (*Veilleur*, default V13 balance): `1.0 / 1.0 / 1.0 / 1.0`.
  - **`annwn`** (*Annwn*): `timingMultiplier: 0.85` (`-15%`), `enemyDamageMultiplier: 1.25` (`+25%`), `enemyHpMultiplier: 1.25` (`+25%`), `bossSlowMoScale: 0.35`.
  - Exports `DIFFICULTIES`, `DIFFICULTY_LIST`, `isDifficultyId`, `getDifficultyConfig`, `pickLowerDifficulty`.
- `src/config/yannDialogue.ts` *(NEW, V14)* — Crafted offline branching RPG dialogue tree for Yann le Veilleur (class-specific openings & bond branches, trust/mood/suspicion/secret progression, integrated Sang-Froid QTE nodes, Finistère seal & wayside awareness, `.webp` logbook art refs).
- `src/config/katellDialogue.ts` *(NEW, V14)* — Crafted offline branching RPG dialogue tree for Katell la Guérisseuse (class-specific greetings & ash readings, sanctuary restock branch, mood transitions, Sang-Froid verse QTE, provisions lore, `.webp` logbook art refs).
- `src/config/hermitDialogue.ts` *(V12)* — Zero-LLM branching dialogue tree for Frère Ronan.
- `src/config/consumables.ts`, `src/config/progression.ts`, `src/config/relics.ts` (`9` relics + `4` afflictions), `src/config/bounties.ts`, `src/config/classes.ts` *(V14: `.webp` art refs; 4 playable Breton classes w/ Rank-3 skills & Rank-5 masteries)*.

### State, Persistence & Local AI (`src/state/`, `src/ai/`)
- `src/state/saveSystem.ts` *(V14)* — `localStorage` persistence under **`SAVE_KEY = 'pab_v14_save'`** (`SAVE_VERSION = 14`) with seamless auto-migration from both **`LEGACY_V13_SAVE_KEY = 'pab_v13_save'`** and **`LEGACY_V12_SAVE_KEY = 'pab_v12_save'`** (also normalizing legacy `art/*.jpeg` logbook paths to `.webp`). `clearSavedExpedition()` removes all 3 keys (`pab_v14_save`, `pab_v13_save`, `pab_v12_save`).
- `src/state/gameStore.ts` *(V14)* — Adds `screenPhase` (`'title' | 'class_select' | 'opening_pan' | 'playing'`), `difficulty` & `lowestDifficultyUsed` (tracks lowest difficulty used during run for Victory crest), `keyboardLayout` (`'azerty' | 'qwerty'`), `seenTutorials` & `activeTutorialId` (`'movement' | 'interact' | 'cidre' | 'boat' | 'combat_defense'`), `endingClimaxActive`, `skipOpeningPan` / `finishOpeningPan` / `startEndingClimax` / `skipEndingClimax` / `finishEndingClimax`, Yann & Katell tree node states + `selectYannChoice` / `selectKatellChoice` / `completeDialogueQte`, and zero-GC `runtimeState` fields (`weaponTrailActive`, `weaponTrailColor`, `weaponTrailIntensity`, `weaponSocketBasePos`, `weaponSocketTipPos`, `hitStopTimer`, `cameraPunchIntensity/DirX/DirZ`, `parryFlashTimer`).
- `src/state/eventBus.ts`, `src/ai/yannMemory.ts`, `src/ai/katellMemory.ts`, `src/ai/llmBridge.ts` *(V14: `.webp` art refs; powers the secondary `Parole libre` tab)*.

### Engines (`src/engine/`)
- `src/engine/input/inputManager.ts` *(NEW, V14)* — Standard W3C Gamepad API (`navigator.getGamepads()`, `0.18` radial deadzone, zero-GC `pollGamepadFrame()` w/ same-frame guard, rising-edge `subscribeGamepadButtons`), AZERTY/QWERTY keyboard layout (`pab_v14_keyboard_layout`, default `'azerty'`), and live auto-switching glyphs via `useInputPrompts()` (`useSyncExternalStore`) + `getActionGlyph`.
- `src/engine/tps/useTpsController.ts` *(V14)* — Full AZERTY/QWERTY + Gamepad exploration controls, gated by `screenPhase === 'playing'` & `!endingClimaxActive`, triggers first-time tutorials (`movement`, `interact`, `cidre`), and drives regional `musicEngine.setMusicContext(...)` across all Finistère biomes.
- `src/engine/nautical/useBoatController.ts` *(V14)* — AZERTY/QWERTY + Gamepad sailing controls, `'boat'` tutorial trigger, and 5.5s in-engine **Passe du Large Ending Climax** boat glide (`startEndingClimax()` → glide past beacons toward Drowned Spires of Ys → `finishEndingClimax()`).
- `src/engine/battle/battleController.ts` *(V14)* — Applies difficulty `timingMultiplier`, `enemyDamageMultiplier`, `enemyHpMultiplier`, and `bossSlowMoScale`; drives `WeaponSocket` trail activation, hit-stop (`hitStopTimer`), directional camera punch, parry flash burst (`parryFlashTimer`), and `'combat_defense'` tutorial trigger alongside all V13 feints/afflictions/consumables/ranks.
- `src/engine/battle/useBattleCamera.ts` *(V14)* — Adds `TITLE_ORBIT` stormy Crozon Cove orbit, skippable 5.5s `OPENING_PAN` Bezier sweep into Hameau de Ker-Ys, 5.5s `ENDING_CLIMAX` nautical sweep (enhanced framing for `trueEndingArmed`), and zero-GC hit-stop camera punch + parry snap.
- `src/engine/audio/musicEngine.ts` *(V14)* — Reads `public/audio/tracks.json` manifest once on audio unlock (`installed: false` entries fall back cleanly to `theme_exploration.mp3` with **0 404s**) and runs a dual-deck equal-power crossfader (`setMusicContext`) across `menu`, `hamlet_tavern`, `cove`, `pen_hir`, `yeun_elez`, `brasparts`, `roch_ruz`, `battle`, and `boss_phase2`.
- `src/engine/audio/soundEngine.ts` *(V14)* — Adds stylized procedural Breton character motifs (`playCharacterMotif` for Yann, Katell, Frère Ronan), `playVoiceClip` hook, `playParryFlashAccent`, and `playHitStopPunch`.
- `src/engine/shaders/bdMaterials.ts`, `src/engine/shaders/BdPostProcess.tsx`.

### 3D Scene (`src/scene/`)
- `src/scene/characterLoader.ts` *(V14)* — Self-hosted `MeshoptDecoder` (`three/examples/jsm/libs/meshopt_decoder.module.js`, zero external fetches); exports `preloadBootAssets(classId, onProgress)` (preloading only selected hero + `npc_katell`, `npc_yann`, `prop_breton_boat`), `preloadModelOnDemand`, `isModelLoaded`, `registerCustomModelUrl`, and `BoneOverlaySlot` helpers.
- `src/scene/PlayerRig.tsx` *(V14)* — Read-only `WeaponSocket` binding (preserving `BoneOverlaySlot`, zero bone `.rotation` mutation after `mixer.update`), per-class blade base/tip calibration, zero-GC per-frame export into `runtimeState.weaponSocketBasePos`/`weaponSocketTipPos`, and `hitStopTimer` timeScale freeze.
- `src/scene/BattleVfxStage.tsx` *(V14)* — Pre-allocated zero-GC 20-slot `WeaponSocket`-anchored weapon trail ribbon (`DynamicDrawUsage` quad ring buffer + strictly-ascending-`smoothstep` BD ink-energy shader) and crisp `parryFlashTimer`-driven parry flash impact burst (billboard starburst + angular hex shock ring, zero spheres, full disposal).
- `src/scene/GameCanvas.tsx` *(V14)* — Single per-frame `pollGamepadFrame()`, safe non-battle VFX timer decay, and Ending Climax golden storm-break resonance lighting & exposure lift for `trueEndingArmed`.
- `src/scene/HermitNpc.tsx`, `src/scene/WraithEntities.tsx`, `src/scene/TavernPatrons.tsx` *(V14)* — Lazy proximity/state-gated GLB loading (`HermitNpc` ≤ 135m or Ronan dialogue/bell; `OverworldGuardian` active `FOOT`/`playing` + ≤ 95m; `TavernPatrons` `screenPhase === 'playing'` + ≤ 45m from Tavern) keeping fresh boot strictly `< 10 MB`.
- `src/scene/CrozonCountryside.tsx`, `src/scene/FinistereLandmarks.tsx`, `src/scene/BretonWildlife.tsx`, `src/scene/FinistereTerrain.tsx`, `src/scene/FinistereScatter.tsx`, `src/scene/CrozonCove.tsx`, `src/scene/CrozonFloraAndRocks.tsx`, `src/scene/BoatEntity.tsx`, `src/scene/KatellNpc.tsx`, `src/scene/YannNpc.tsx`, `src/scene/characterMeshes.ts`, `src/scene/characterTextures.ts`.

### UI (`src/ui/`)
- `src/ui/LoadingScreen.tsx` *(NEW, V14)* — Illustrated BD loading frame (`cliff-menhir.webp`), Breton flavor lines, live progress bar & phase label (isolated in `boot` chunk).
- `src/ui/TitleScreen.tsx` *(NEW, V14)* — Atmospheric Title Screen over live stormy 3D Finistère (`cove-boat.webp` crest), `Continuer` card (class, region, `Rang X`, `Pierres X/8`, Difficulty badge, timestamp), `Nouvelle Expédition`, `Options`, full Keyboard + Gamepad nav.
- `src/ui/ClassSelectScreen.tsx` *(V14)* — Step 2 flow (`Retour au titre`, 3-mode Difficulty selector, live 3D lazy hero preview, Gamepad support, exact `720px` zero-overflow fit).
- `src/ui/DiegeticHud.tsx` *(V14)* — Clean HUD with **zero debug buttons** (`Boss`, `Défier le Voile`, `Changer de classe` removed); single-line top-right action bar (`Carte`, `Carnet`, audio toggles, `Options`); dismissible contextual first-time diegetic tutorial cards with live glyphs; skippable narrative letterbox captions for `opening_pan` and `ending_climax` (with non-breaking guillemets and golden *Fin Véritable* variant).
- `src/ui/BattleHud.tsx` *(V14)* — Live AZERTY/QWERTY + Gamepad glyphs & full Gamepad controls, active Difficulty badge (`Récit`/`Veilleur`/`Annwn`), `combat_defense` tutorial trigger, and parry-flash border feedback.
- `src/ui/DialoguePanel.tsx` & `src/ui/HermitDialogueModal.tsx` *(V14)* — Primary crafted branching RPG trees (`Entretien` tab w/ class tags, mood/trust/secrets, Sang-Froid QTEs, explicit `activeNpc` branching) + secondary `Parole libre` tab; Breton character audio motifs on Yann, Katell & Ronan line changes; `.webp` art refs.
- `src/ui/SettingsModal.tsx` *(V14)* — 3 Difficulty Modes, live AZERTY ↔ QWERTY toggle, `Retour au titre` & `Changer de classe` expedition actions, Difficulty in Save summary, dynamic Keyboard/Gamepad legend, and two-click Reset clearing all 3 save keys.
- `src/ui/VictoryOverlay.tsx`, `src/ui/LogbookDrawer.tsx`, `src/ui/WorldMapModal.tsx`, `src/ui/BountyBoardModal.tsx`, `src/ui/SangFroidQte.tsx`, `src/ui/MenhirQteOverlay.tsx` *(V14: `.webp` art refs, live glyphs, earned `lowestDifficultyUsed` crest + `Rang X` + `Pierres X/8` in VictoryOverlay)*.

### Packaged Public Assets & V14 Asset Diet (`public/` & `dist/`)
- **Total `dist/` size:** **`~62 MB` (V13) → `22,527,207` B (`22.53 MB` / `21.48 MiB`)** (-63.7%!).
- **itch.io zip archive (`/tmp/penn-ar-bed-crozon-v14-itch.zip`):** **`16.42 MB` (`15.66 MiB`)**, `63` files.
- **Fresh initial boot payload (`vite preview`):** **`8,580,048` B (`8.58 MB` / `8.18 MiB`)** uncompressed (`< 10 MB` budget!) — only `4` core GLBs (`hero_garde_menhir.glb`, `npc_katell.glb`, `npc_yann.glb`, `prop_breton_boat.glb`), DEM/masks, boot WebPs, self-hosted fonts, and JS/CSS bundles.
- **`public/art/` (`1,073,454` B / `1.07 MB`, down `-93.3%` from `15.88 MB`):** 5 sharp-YUV `1600×900` WebPs (`cliff-menhir.webp` 210 KB, `cove-boat.webp` 211 KB, `dolmen-combat.webp` 241 KB, `ritual-menhir.webp` 172 KB, `yann-tavern.webp` 240 KB; `0` `.jpeg` files left).
- **`public/models/` (`13,583,172` B / `13.58 MB`, down `-64.5%` from `38.24 MB`):** All 13 GLBs WebP-repacked + `EXT_meshopt_compression` (100% 24 deform bones + 3 sockets, 100% `COLOR_0`, 100% animation clips, 100% material names incl. all 4 Boss `P2Emissive` mats):
  - Heroes: `hero_garde_menhir.glb` (1.99 MB), `hero_passeur_ecume.glb` (1.53 MB), `hero_barde_tisseur.glb` (1.42 MB), `hero_ombrier_yeun.glb` (1.20 MB).
  - NPCs & Boat: `npc_katell.glb` (1.36 MB), `npc_yann.glb` (1.14 MB), `npc_hermit_brasparts.glb` (0.91 MB), `npc_tavern_keeper.glb` (0.78 MB), `npc_tavern_sailor.glb` (0.73 MB), `prop_breton_boat.glb` (0.70 MB).
  - Enemies & Boss: `boss_sonneur_ys.glb` (0.81 MB), `enemy_ombre_ys.glb` (0.53 MB), `enemy_spectre_voile.glb` (0.49 MB).
- **`public/audio/` (`3,668,997` B / `3.67 MB`):** 6 FluidSynth MP3 tracks/stingers + `tracks.json` manifest (zero-404 regional drop-in spec).
- **`public/world/` (`1,423,140` B / `1.42 MB`):** `finistere_dem.bin`, `finistere_masks.png`, `finistere_parchment_map.png`, `finistere_meta.json`.
- **Self-hosted Fonts (`dist/assets/`):** `10` `.woff2` + `10` `.woff` (`422,840` B / `412.9 KiB`).

---

## 4. `pab_v14_save` Persistence Schema (`SAVE_VERSION = 14`)

Stored in `window.localStorage['pab_v14_save']` via `src/state/saveSystem.ts` (strictly validated on load; invalid payloads return `null`). If `pab_v14_save` is absent, **`loadSavedExpedition()` automatically migrates `pab_v13_save` → `pab_v14_save` OR `pab_v12_save` → `pab_v14_save`** (defaulting `difficulty: 'veilleur'`, `lowestDifficultyUsed: 'veilleur'`, `keyboardLayout: 'azerty'`, `seenTutorials: []`, clamping `hp` to `[1, maxHp]`, and normalizing legacy `art/*.jpeg` logbook entries to `.webp`) and persists immediately.

- **Metadata, difficulty & input:** `version: 14`, `savedAt: number`, `classId: ClassId`, `difficulty: DifficultyId`, `lowestDifficultyUsed: DifficultyId`, `keyboardLayout: KeyboardLayout`, `seenTutorials: TutorialId[]`, `mode: 'FOOT' | 'BOAT'`, `player: { x, y, z, yaw }`, `boat: { x, z, yaw, waterLevel }`, `hp`, `maxHp`, `stamina`, `lanternOn`.
- **Progression & waysides:** `xp`, `rank` (`1..6`), `consumables` (`0..3` per item), `purifiedWaysides: WaysideSiteId[]` (`0..8`), `xpClaimedBounties: BountyId[]`.
- **Story, seals & collections:** `menhirActivated`, `wraithsSpawned`, `banishedWraiths`, `bossDefeated`, `arrivedByBoat`, `waterloggedBoat`, `openSeaUnlocked`, `breachCleared`, `barrowCleared`, `penHirCleared`, `yeunElezCleared`, `rochRuzCleared`, `storyWeatherStage`, `bountyBoardRead`, `acceptedBounties`, `hermitMet`, `braspartsBellRung`, `trueEndingArmed`, `inventory`, `relics`, `readSteles`, `discoveredRegions`, `discoveredFastTravel`, `logbook`, `yann`, `dialogueHistory`, `katellDialogueHistory`, `katellMood`.
- **Reset:** Two-click `Réinitialiser` → `Confirmer la suppression` in `SettingsModal` clears **all three** keys (`pab_v14_save`, `pab_v13_save`, `pab_v12_save`) via `clearSaveAndReset()`.

---

## 5. World Geography & Coordinate Contract (`1,280 × 1,280m`)

- **Bounds:** `x ∈ [-560, 720]`, `z ∈ [-320, 960]` (`16×16` chunks × `80m`).
- **Water Tables:** `WATER_LEVEL = 0.0` (Atlantic Ocean), `CREEK_WATER_LEVEL = 6.75` (*Ruisseau de Ker-Ys*), `YEUN_WATER_LEVEL = 22.0` (*Yeun Elez* peat basin).
- **V10 Core Preservation Box:** `x ∈ [-46, 42]`, `z ∈ [-36, 112]` (`CORE_FEATHER = 24m` ring). All points `z <= 24.0` inside the core remain bit-for-bit identical.
- **9 `WORLD_REGIONS`:** `hamlet` (Hameau de Ker-Ys), `creek` (Pont du Ruisseau), `barrow` (Tumulus des Landes), `cove` (Crique de Crozon), `open_sea` (Passe du Large), `pen_hir` (Pointe de Pen-Hir), `yeun_elez` (Marais du Yeun Elez), `brasparts` (Mont Saint-Michel de Brasparts), `roch_ruz` (Roc'h Ruz & Trévézel).
- **Collections:** `10` `LORE_STELES`, `10` `FAST_TRAVEL_POINTS`, `8` `WAYSIDE_SITES`, `8` synced `TRAIL_POLYLINES`, `10` `SEA_STACKS`, `9` `RELIC_LIST`, `320` static colliders (`COLLIDER_STATS.total === 320`).

---

## 6. Critical Engineering Invariants & Pitfalls (Do Not Regress!)

1. **Tailwind v3 Opacity Steps Only:** Use only valid 5%-step suffixes (`/65`, `/70`, `/75`, `/80`, `/85`, `/90`, `/95`) or bracket syntax (`/[0.82]`).
2. **Self-Hosted Fonts & Decoders Only:** Never add external CDN `<link>` tags or remote WASM/decoder URLs; keep `@fontsource` imports and Three.js bundled `MeshoptDecoder` so runtime makes `0` external requests.
3. **`finistere_masks.png` Alpha Encoding & `flipY`:** Keep mask alpha strictly `>= 128` (`128 + round(cliffWeight * 127)`), `flipY = false`, and `NoColorSpace` on the `DataTexture`.
4. **Async DEM Bootstrap & `boot` Chunk Isolation:** Always await `loadFinistereWorldData()` in `src/main.tsx` before dynamic `import('./App')`, AND keep `finistereDem.ts` + `LoadingScreen.tsx` isolated in the `boot` chunk in `vite.config.ts` so `index-*.js` never statically evaluates `worldColliders.ts` before DEM loads.
5. **Coastal Cove & Creek Preservation:** Keep `if (z <= 24.0) return hCoast;` inside `getV10CoreTerrainHeight` and `creekZ = 73.2 + sin((x + 4.0) * 0.085) * 3.2` synced between `crozonWorld.ts` and `bdMaterials.ts`.
6. **No Head-Spin Bug (`BoneOverlaySlot`):** Never mutate `.rotation.[xyz] +=` on animated `SkinnedMesh` bones after `mixer.update(dt)`. Always use `BoneOverlaySlot` helpers in `src/scene/characterLoader.ts`.
7. **Explicit `activeNpc` Branching:** Never assume `activeNpc !== 'katell'` means `'yann'`; always branch explicitly for `'yann'`, `'katell'`, and `'ronan'`.
8. **GitHub Pages `BASE_URL`:** `vite.config.ts` sets `base: './'`. Always load `public/` assets via `${import.meta.env.BASE_URL}...`.
9. **GLSL ES `smoothstep`:** Never write `smoothstep(hi, lo, x)` in shaders. Use strictly ascending edges `(1.0 - smoothstep(lo, hi, x))`.
10. **Single-Source-of-Truth Collision & Geometry:** Static specs in `src/config/worldColliders.ts`, dynamic chunk specs in `src/config/chunkScatter.ts`, zero allocations in `useFrame` & query hot paths, guarded `geo.index ? geo.toNonIndexed() : geo.clone()`, `NoColorSpace` on linear PBR maps, `SRGBColorSpace` on `map`/`emissiveMap`, full disposal on unmount.
11. **Blender 4.0 & FluidSynth Contracts:** Heroes/Yann/Katell/Ronan keep exact 24 deform bones + 3 sockets (`LanternSocket`, `WeaponSocket`, `BackWeaponSocket`); heroes face `-Z`, NPCs/enemies/boss face `+Z` (Yann eyepatch `-X`), `face_*_roughness >= 188`, cavity AO in `COLOR_0`, `image/webp` only. FluidSynth: keep `synth.reverb.width = 0.90`.
12. **Repo Hygiene & QA:** Run `npx tsc --noEmit && npm run build && npm run build:itch` and restore `tsconfig.tsbuildinfo` if modified. Never commit `scripts/__pycache__/`, `/tmp/*`, `.env`, or Node Playwright deps. Verify via Python Playwright (`swiftshader`) with `0` console errors/warnings, `0` pageerrors, `0` failed requests, `0` external requests on both `vite preview` and `vite dev`.

---

## 7. V14 QA Verification Snapshot

- **Build & Packaging (`npx tsc --noEmit && npm run build && npm run build:itch`):** exit `0` (`10.68s`, `1665` modules transformed; `tsconfig.tsbuildinfo` restored).
  - `dist/` total: **`22,527,207` B (`22.53 MB` / `21.48 MiB`)** — down `-63.7%` from V13's `~62 MB`.
  - Chunking: `index-*.js` `1.95 kB`, `boot-*.js` `8.47 kB`, `App-*.js` `85.93 kB`, `game-ui` `233.61 kB`, `game-battle` `245.52 kB`, `game-world` `269.86 kB`, `game-core` `294.28 kB`. Verified `index-*.js` imports ONLY `boot`, `vendor-react`, and `vendor-three` (zero static import of `worldColliders.ts`).
  - `/tmp/penn-ar-bed-crozon-v14-itch.zip`: **`16.42 MB` (`15.66 MiB`)**, `63` files, `unzip -t` clean.
- **Static Hygiene & Invariants:** `main` untouched at `88639f2`; `if (z <= 24.0) return hCoast;` intact; **`COLLIDER_STATS.total === 320`**; `0` `art/*.jpeg` refs in `src/` and `0` `.jpeg` files in `public/art/`; `0` non-5%-step Tailwind opacities; `0` inverted GLSL `smoothstep` calls; `0` unguarded `.toNonIndexed()` calls; `0` external URLs; `BoneOverlaySlot` intact; explicit `activeNpc` branching verified; zero `scripts/__pycache__/` or Node Playwright deps.
- **`vite preview` (`:4173`) Runtime:** **`errors=0`, `warnings=0`, `pageerrors=0`, `failed=0`, `external=0`** across `512` requests.
  - **Fresh boot payload:** **`8,580,048` B (`8.58 MB` / `8.18 MiB`)** uncompressed (`< 10 MB` budget). Only `4` core GLBs fetched (`hero_garde_menhir.glb`, `npc_katell.glb`, `npc_yann.glb`, `prop_breton_boat.glb`); `0` lazy GLBs fetched on boot (`enemy_spectre_voile`, `enemy_ombre_ys`, `boss_sonneur_ys`, `npc_hermit_brasparts`, `npc_tavern_keeper`, `npc_tavern_sailor`, unselected heroes).
  - Self-hosted fonts `['Cinzel', 'Crimson Pro', 'Inter']` loaded (`Œ` verified in `CHŒUR`).
  - `LoadingScreen`, `TitleScreen` (fresh & saved `Continuer`, `scrollHeight: 720 / clientHeight: 720`), `ClassSelectScreen` (`Retour au titre`, difficulty selector, lazy `hero_passeur_ecume.glb` load, `720/720`), `Opening Pan` (`Space` skip), clean `DiegeticHud` (`0` debug buttons, `31px` single-line top bar, first-time tutorial show & dismiss), live Gamepad glyph switching (`View`/`[LB]`/`[Y]`/`Stick G` ↔ `[F]`/`[C]`/`ZQSD`), `SettingsModal` (`AZERTY` ↔ `QWERTY` live sync, difficulty switch, `Retour au titre` / `Changer de classe`), `pab_v12_save` → `pab_v14_save` & `pab_v13_save` → `pab_v14_save` auto-migration (incl. `.jpeg` → `.webp` normalization & `hp` clamp), and two-click Reset clearing all 3 keys (`pab_v14_save`, `pab_v13_save`, `pab_v12_save`) all **PASS**.
- **`vite dev` (`:5173`) Runtime:** **`errors=0`, `warnings=0`, `pageerrors=0`, `failed=0`, `external=0`** across `276` (Part 1) + `280` (Part 2B) requests.
  - **Dialogues & Lazy Hermit:** Katell (`Entretien` + class greeting + node transition + `Parole libre` tab), Yann (`Entretien` + class opening + trust `5 → 15` & mood `guarded → intrigued` + Sang-Froid QTE flow + `Parole libre`), Frère Ronan (`HermitDialogueModal` + lazy `npc_hermit_brasparts.glb` load).
  - **Combat, Difficulty & VFX:** Difficulty scaling verified (`veilleur`: HP `68` / guarded hit `6`; `recit`: HP `68` / guarded hit `5` `-25%`; `annwn`: HP `85` `+25%` / guarded hit `8` `+25%`, Boss Annwn HP `425` `+25%`); `BattleHud` difficulty badges & live Gamepad glyphs (`A`/`X`/`B`/`LB`/`Y`/`Croix`); `WeaponSocket`-anchored weapon trail ribbon mid-swing; golden BD parry flash starburst + angular hex shock ring + hit-stop; lazy `enemy_spectre_voile.glb`, `enemy_ombre_ys.glb`, and `boss_sonneur_ys.glb` verified on demand.
  - **Endings & Multi-Biome Audio:** Both Standard and `trueEndingArmed` (*Fin Véritable* golden storm-break) in-engine *Passe du Large* Ending Climaxes + `VictoryOverlay.tsx` (`Mode Veilleur` / `Rang 4` / `3 / 8` and `Fin Véritable` / `Mode Annwn` / `Rang 6` / `8/8`); `tracks.json` `200 OK` + all 9 music contexts switched with `0` 404s + character motifs (`yann`/`katell`/`ronan`) cleanly triggered.
- **Visual Audit (`24` screenshots inspected in `/tmp/pab_v14_qa_shots/`):** Every screen (`01`–`23` + `22_v2`) inspected at `1280×720` with crisp Franco-Belgian BD readability and zero layout overflow.
- **3 Issues Caught & Fixed During V14 QA:**
  1. `vite.config.ts`: Isolated `preload-helper`, `src/config/finistereDem.ts`, and `src/ui/LoadingScreen.tsx` into a dedicated `boot` chunk so production `index-*.js` never statically imports `worldColliders.ts` before `await loadFinistereWorldData()`.
  2. `src/scene/characterLoader.ts` & `src/scene/TavernPatrons.tsx`: Deferred `npc_tavern_keeper.glb` & `npc_tavern_sailor.glb` (`1.51 MB`) out of `preloadBootAssets` and gated `TavernPatrons` lazily to `playing` + ≤ 45m, bringing uncompressed fresh boot payload from `10.93 MB` → **`8.58 MB`** (`< 10 MB`).
  3. `src/ui/DiegeticHud.tsx`: Widened `endingClimaxActive` caption (`max-w-4xl`) and used non-breaking spaces (`«\u00a0…\u00a0»`) so the closing `»` in the *Fin Véritable* climax heading stays cleanly on one line.

---

## 8. V15 Roadmap

- **External DAW Regional Music Drop-In:** Master and register dedicated themes for `hamlet_tavern`, `pen_hir`, `yeun_elez`, `brasparts`, and `roch_ruz` in `public/audio/tracks.json` per [`docs/EXTERNAL_ASSETS_SPEC.md`](./EXTERNAL_ASSETS_SPEC.md).
- **Spoken Breton / French Voice Acting:** Hook recorded voice lines into `soundEngine.playVoiceClip(...)` for Yann, Katell, Frère Ronan, and *Le Sonneur Englouti d'Ys*.
- **Dedicated Blender Enemy Rigs:** Sculpt bespoke GLB rigs for `hurleur_voile`, `garde_cairn`, and `lame_brume` (currently reusing `enemy_spectre_voile` / `enemy_ombre_ys` with distinct tints/emissives/scales).
- **itch.io Release & Human Playtest Pass:** Publish `/tmp/penn-ar-bed-crozon-v14-itch.zip` to itch.io (`1280×720` embed + Fullscreen) and run through Section 3 of `docs/EXTERNAL_ASSETS_SPEC.md`.
