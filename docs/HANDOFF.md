# PENN-AR-BED : LE VOILE D'YS — V13 Developer Handoff Guide

This document gives a fresh conversation or contributor everything needed to start **V13** with zero lost context.

---

## 1. Project Identity & Scope Guardrails

- **Game:** **PENN-AR-BED : LE VOILE D'YS — Crique de Crozon** — a bleak, dark-fantasy 14th-century medieval Finistère open-world RPG in a Franco-Belgian *Bande Dessinée* (cel-shaded / hand-inked / painterly gouache) aesthetic.
  - **Aesthetic standard:** Grim, stormy Breton dark fantasy (granite, pale Armorican quartzite, slate, heather, peat, heavy sea fog). Never bright Zelda palettes; never rigid PS1 mannequins.
- **Active Repository:** `https://github.com/YankiUXO/penn-ar-bed-crozon` (`main` branch, auto-deployed to GitHub Pages via `.github/workflows/deploy-pages.yml`).
- **Live GitHub Pages URL:** `https://yankiuxo.github.io/penn-ar-bed-crozon/`
- **CRITICAL SCOPE BOUNDARY:** Do **NOT** touch the older, separate repository `YankiUXO/penn-ar-bed`.
- **Current Deployed State:** **V12 ("Les Spectres d'Ys & Le Glas de Brasparts")** deployed on `main`, succeeding V11 (`4f87ab4`), V10 (`ae8b7e3`), and V9 (`2e5844b`).

---

## 2. Tech Stack, Commands & Optional Fresh-VM Tooling

- **Stack:** Vite 6 + React 18 + TypeScript 5.7 + Three.js 0.170 / React Three Fiber 8 (`@react-three/drei`) + Zustand 5 + Tailwind CSS 3.4 + self-hosted `@fontsource/{cinzel,crimson-pro,inter}`.
- **Standard commands** (run in the repo root):
  ```bash
  npm install
  npm run dev                 # serves http://localhost:5173
  npx tsc --noEmit && npm run build
  npm run preview             # serves http://localhost:4173
  ```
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
- **Optional Blender 4.0 / Audio VM tooling** (only needed when rebuilding `.glb` models or FluidSynth `.mp3` tracks — prebuilt assets are already committed in `public/`):
  ```bash
  sudo apt-get update && sudo apt-get install -y blender python3-numpy python3-pil fluidsynth fluid-soundfont-gm ffmpeg
  python3 scripts/generate_char_textures.py   # 74 1024px PBR PNGs into /tmp/pab_char_pbr_textures/
  # V10 heroes, NPCs & boat:
  blender -b --python scripts/blender_build_characters.py -- --render-preview
  blender -b --python scripts/blender_build_katell.py -- --render-preview
  blender -b --python scripts/blender_build_boat.py -- --render-preview
  blender -b --python scripts/blender_build_villagers.py -- --render-preview
  # V12 enemies, boss & Frère Ronan (isolated caches, never commit /tmp/*):
  blender -b --python scripts/blender_build_enemies.py -- --render-preview
  blender -b --python scripts/blender_build_hermit.py -- --render-preview
  ```
  - Reference VM versions: Blender `4.0.2`, Node `22.23.5`, npm `12.2.2`, FluidSynth `2.3.4`, FFmpeg `6.1.1`, SoundFont `/usr/share/sounds/sf2/FluidR3_GM.sf2`.
  - Isolated `/tmp/` caches:
    - Shared PBR stems: `/tmp/pab_char_pbr_textures/` (`74` `1024×1024` PNGs across `22` stems via `scripts/generate_char_textures.py`).
    - V10 builders: `/tmp/pab_char_pbr_opt_heroes`, `/tmp/pab_char_pbr_opt_katell`, `/tmp/pab_boat_pbr_opt`, `/tmp/pab_villagers_pbr_opt`.
    - V12 `blender_build_enemies.py`: `/tmp/pab_enemies_pbr_tex/`, `/tmp/pab_enemies_previews/`, `/tmp/pab_enemies_preview.png` (`WEBP_QUALITY=80`, 1024px albedo/normal & 512px ORM/emissive).
    - V12 `blender_build_hermit.py`: `/tmp/pab_hermit_pbr_opt/`, `/tmp/pab_hermit_previews/`, `/tmp/pab_hermit_preview.png` (reuses 7 shared stems + newly generated `face_ronan`, `face_ronan_roughness >= 188`).
  - Headless browser QA: Python Playwright + Chromium (`/opt/pyenv/shims/python3` with `playwright`). Do **not** install Node Playwright into `package.json`.

---

## 3. Architecture & File Map

### Bootstrap, Fonts & Root
- `index.html` *(V12)* — Removed all 3 external Google Fonts `<link>` tags; **`0` external network requests** at runtime.
- `src/index.css` *(V12)* — Self-hosted `@fontsource` `latin-*.css` imports before `@tailwind base;`: **Cinzel** (`500`, `600`, `700`, `800`), **Crimson Pro** (`400`, `600`, `400-italic`), **Inter** (`400`, `500`, `600`). Covers `U+0000-00FF` (French accents & guillemets), `U+0152-0153` (`Œ`/`œ`, verified in `CHŒUR`), and `U+2000-206F` (`’`, `—`, `–`, `…`). Relative `url(./*.woff2)` paths bundle cleanly under `base: './'`.
- `src/main.tsx` — **Async bootstrap** *(unchanged from V11)*: awaits `loadFinistereWorldData()` before dynamic `import('./App')` so `worldColliders.ts` and all static scene placements always sample real baked DEM heights on first import (falls back cleanly to V10 core if fetch fails).
- `src/App.tsx` *(V12)* — Global `Tab` (Logbook), `M` (`KeyM`, World Map), `Escape` (Settings → BountyBoard → WorldMap → Logbook → Dialogue), and `Space` (skip Beacon Cutscene) bindings; mounts `<WorldMapModal />`, `<BountyBoardModal />`, and routes `activeNpc === 'ronan'` to `<HermitDialogueModal />` (otherwise `<DialoguePanel />`).

### Config (`src/config/`)
- `src/config/finistereDem.ts` — Pure loader/sampler for `public/world/finistere_dem.bin` & `finistere_masks.png` via `${BASE_URL}world/...` (`flipY = false`, `NoColorSpace`). Duplicated bounds constants avoid circular deps with `crozonWorld.ts` *(unchanged from V11)*.
- `src/config/crozonWorld.ts` — `1,280 × 1,280m` Finistère contract (`x ∈ [-560, 720]`, `z ∈ [-320, 960]`, `16×16` chunks × `80m`), water tables (`WATER_LEVEL = 0.0`, `CREEK_WATER_LEVEL = 6.75`, `YEUN_WATER_LEVEL = 22.0`), V10 inner core preservation box, `WORLD_REGIONS` (**9**), `LORE_STELES` (**10**), `PIERS` (**4**), `BRIDGES` (`creek_bridge`), `CAUSEWAYS` (**3**), `DISCOVERABLE_CALVAIRES` (**4**), `FAST_TRAVEL_POINTS` (**10**), `TRAIL_POLYLINES` (**8** synced to DEM), `SEA_STACKS` (**10**) *(unchanged from V11)*.
- `src/config/chunkScatter.ts` — Deterministic per-chunk (`80×80m`) pure-TS scatter generator (zero Three.js runtime deps, LRU cache `64` entries) outputting props + **1:1 `DynamicColliderSpec[]`** *(unchanged from V11)*.
- `src/config/worldColliders.ts` *(V12)* — Single-source-of-truth pure module shared by rendering & physics:
  - **`COLLIDER_STATS`: `312` static colliders** (V11's `310` + `2` new V12 props: OBB `'tavern_bounty_board'` `{ halfW: 0.14, halfD: 0.62, explicitTopY: 9.2 + 2.3, blocksCamera: false }` and circle `'npc_hermit_ronan'` `{ r: 0.65, height: 1.8, blocksCamera: false }`).
  - Exports `TAVERN_BOUNTY_BOARD_LOCAL` / `_WORLD`, `BRASPARTS_HERMIT_LOCAL` / `_WORLD`, and `BRASPARTS_BELL_PULL_LOCAL` / `_WORLD`.
  - Dynamic chunk collider pool (`registerChunkColliders` / `unregisterChunkColliders`), static `4m` spatial hash grid, zero-alloc `resolvePlayerMovement` (`PLAYER_RADIUS = 0.42m`), `resolveCameraSpringArm`, `isInsideTavern`, `isInsideChapel`, `isInsideBraspartsChapel`, `isInsideV10Core`.
- `src/config/relics.ts` *(V12)* — **9 *Relics d'Ys*** (`RELIC_LIST`, length `9`):
  - V10 (5): `torc_tumulus`, `eclat_menhir`, `goutte_annwn`, `medaillon_sainte_marine`, `compas_amers`.
  - V11 (3): `ecaille_pen_hir`, `tourbe_yeun`, `quartz_roch_ruz`.
  - **`echo_saint_michel`** *(V12, 9th relic)*: `+15%` max HP (full heal on grant) and `+25%` Runic Skill damage in all battles; earned by breaking all 3 Finistère seals (Pen-Hir, Youdig, Roc'h Ruz) and ringing the Brasparts Sanctuary Bell.
- `src/config/bounties.ts` *(NEW, V12)* — Exports `BountyId` (`'bounty_pen_hir' | 'bounty_yeun_elez' | 'bounty_roch_ruz' | 'quest_brasparts'`), `BountyStatus` (`'locked' | 'available' | 'active' | 'ready' | 'completed'`), `BountyDef`, `BountyProgressState`, `BOUNTIES_CATALOG`, `BOUNTY_LIST` (4 entries anchored to `WORLD_LANDMARKS`), `countFinistereSeals(state)`, and `getBountyStatus(id, state)`.
- `src/config/hermitDialogue.ts` *(NEW, V12)* — Zero-LLM branching dialogue tree for Frère Ronan (`HermitNodeId`: `'root' | 'seals_status' | 'ys_lore' | 'class_counsel' | 'relics_reflection' | 'bell_blessing'`, `buildHermitDialogueContext(state)` with 4 unique class greetings and dynamic seal/relic/bell reactions).
- `src/config/classes.ts` — 4 playable Breton classes (*Garde-Menhir*, *Passeur d'Écume*, *Barde-Tisseur*, *Ombrier du Yeun*).

### State, Persistence & Local AI (`src/state/`, `src/ai/`)
- `src/state/saveSystem.ts` *(NEW, V12)* — `localStorage` persistence under **`SAVE_KEY = 'pab_v12_save'`** (`SAVE_VERSION = 12`). Exports `SaveDataV12`, `SaveSummary`, `computeEffectiveMaxHp(classId, relics)`, `saveExpeditionToStorage(store, runtime)`, `loadSavedExpedition()`, `getSaveSummary()`, `clearSavedExpedition()`, and `formatSaveTimestamp(ms)`. Uses type-only import from `gameStore` to avoid circular dependencies, strict schema/bounds/enum validation, and safe `try/catch` guards.
- `src/state/gameStore.ts` *(V12)* — Extends `BattleEnemyAnim` (`+= 'hurt' | 'roar'`), `InteractPrompt['id']` (`+= 'tavern_bounty_board' | 'hermit_ronan' | 'brasparts_bell'`), `activeNpc: 'yann' | 'katell' | 'ronan'`, `runtimeState` (`braspartsBellPulseTimer`, `lastSavedPlayerPos`). Adds `breachCleared`, `bountyBoardOpen`, `bountyBoardRead`, `acceptedBounties`, `hermitMet`, `braspartsBellRung`, `braspartsBellCutsceneActive`, `trueEndingArmed`, `lastSavedAt`, plus actions `toggleBountyBoard`, `acceptBounty`, `acceptAllBounties`, `openDialogueWithHermit`, `setBraspartsBellCutsceneActive`, `ringBraspartsBell`, `saveExpedition`, `resumeSavedExpedition`, `clearSaveAndReset`. Auto-saves across all 16 milestones + `openDialogueWithHermit`; `resetSlice()` preserves `pab_v12_save`; `grantRelic('echo_saint_michel')` recomputes `maxHp` & heals full.
- `src/state/eventBus.ts` *(V12)* — Adds `'BRASPARTS_BELL_RUNG'`, `'BOUNTY_ACCEPTED'`, and `'GAME_SAVED'` events alongside `BOAT_DOCKED`, `CALVAIRE_DISCOVERED`, and `FAST_TRAVEL`.
- `src/ai/yannMemory.ts`, `src/ai/katellMemory.ts`, `src/ai/llmBridge.ts` *(V12)* — Extend `YannWorldFlags` & `KatellPromptParams` with `penHirCleared`, `yeunElezCleared`, `rochRuzCleared`, `hermitMet`, `braspartsBellRung`, `discoveredRegions`; add `KATELL_RUMORS_CATALOG.brasparts` and dynamic Breton local-brain reactions in `sendToYann` / `sendToKatell`.

### Engines (`src/engine/`)
- `src/engine/tps/useTpsController.ts` *(V12)* — Pauses inputs/camera on `bountyBoardOpen || braspartsBellCutsceneActive`; adds `isInsideBraspartsChapel` camera pull-in; decays `braspartsBellPulseTimer`; wires `[E]` interact prompts for `tavern_bounty_board`, `hermit_ronan`, and `brasparts_bell`; adds once-per-session atmospheric shrine proximity toasts (`dist < 14m`, no ambush) for all 5 shrines; fixes `"Gardien de Brine"` → `"Gardien de Saumure"`; adds `8.0s` throttled player auto-save (`> 3.5m`).
- `src/engine/nautical/useBoatController.ts` *(V12)* — 4-pier docking, coastal auto-discovery, localized `openSeaGate` `(-2, -42)` victory check, modal guards (`bountyBoardOpen || braspartsBellCutsceneActive`), and `8.0s` throttled boat auto-save (`> 4.0m`).
- `src/engine/battle/battleController.ts` *(V12)* — Exports regional intent pools `PEN_HIR_INTENT_POOLS`, `YEUN_ELEZ_INTENT_POOLS`, `ROCH_RUZ_INTENT_POOLS` (`resolveEnemyIntentDef`), applies `+25%` `echo_saint_michel` Battle Skill multiplier (`triggerPlayerCinematicImpact`), triggers `hurt` (`0.55s`) on non-lethal non-breaking hits and `roar` (`1.6s`) on Boss Phase II.
- `src/engine/battle/useBattleCamera.ts` *(V12)* — Adds `4.8s` `BRASPARTS_BELL_CUTSCENE` arc (`clampToGround = false`, FOV `52 → 44`) sweeping past the bell & Frère Ronan toward Yeun Elez / Monts d'Arrée, `2.25m` front-3/4 `activeNpc === 'ronan'` dialogue close-up, and snaps camera immediately on `stageCenter` change / `> 25m` jump across consecutive regional encounters.
- `src/engine/audio/soundEngine.ts` *(V12)* — Adds `playBraspartsSanctuaryBell()` (3 bronze tolls at `0.0s, 1.35s, 2.75s` with fifth choir harmonic to `sfxReverbSend`, bound to `BRASPARTS_BELL_RUNG`) and `playMutedBellCreak()` (dynamic import from `ringBraspartsBell()` to avoid circular TDZ with `useGameStore`), alongside `bogGain`, `insideShelter`, `rainBus`, hearth proximity, and crow/seagull calls.
- `src/engine/shaders/bdMaterials.ts`, `src/engine/shaders/BdPostProcess.tsx`, `src/engine/audio/musicEngine.ts`.

### 3D Scene (`src/scene/`)
- `src/scene/characterLoader.ts` *(V12)* — Adds `'enemy_spectre_voile' | 'enemy_ombre_ys' | 'boss_sonneur_ys' | 'npc_hermit_brasparts'` to `CharacterModelId`; keeps `pab_v9_pbr_ink_hybrid_v1` & `NoColorSpace` linear PBR; extends `LoadedCharacterInstance` with `p2EmissiveRecords` & `baseColorRecords`; exports `preloadEnemyAndHermitModels()`.
- `src/scene/WraithEntities.tsx` *(V12)* — Replaced procedural wraith/boss geometry (`~4,761` → `1,672` lines) with the 3 rigged Blender 4.0 GLBs driving embedded clips (`Idle`, `Windup`, `Strike`, `Hurt`, `Stagger`, `Death`, `Phase2Roar`) with `0.18s` crossfades. Preserves battle VFX hooks (reticle, grave-mist vortex, telegraph halo + 12 spikes, lightning/slash arcs, stagger halo, Veil Mark, spiral dissolve, hit-flash recoil), swaps Boss Phase-2 emissives to softened molten crimson across all 4 `P2Emissive` mats + crimson light & 2 shockwave rings, applies regional tints/emissives/scale (`pen_hir`, `yeun_elez`, `roch_ruz`), and places **5 distance-culled (`> 95m`) overworld shrine guardians** (Dolmen scaled `0.8`, Tumulus, Pen-Hir, Youdig, Roc'h Ruz; vanish when purified).
- `src/scene/HermitNpc.tsx` *(NEW, V12)* & `src/scene/GameCanvas.tsx` *(V12)* — Mounts `npc_hermit_brasparts` at `BRASPARTS_HERMIT_WORLD` inside `<Suspense>`, seated on `getTerrainHeight`, using `BoneOverlaySlot` on `Neck`/`Head`, `Idle`/`Talk`/`BellPrayer` crossfades, `> 110m` cull, and warm storm lantern `PointLight` on `LanternSocket`.
- `src/scene/PlayerRig.tsx` & `src/scene/YannNpc.tsx` *(V12)* — Explicit `activeNpc === 'ronan'` (`BRASPARTS_HERMIT_WORLD` look target) and `activeNpc === 'yann'` branches (eliminates fallback to Yann during Ronan dialogue).
- `src/scene/CrozonCountryside.tsx` *(V12)* — Adds carved oak **Tableau des Avis** inside *L'Ancre d'Ys* at `TAVERN_BOUNTY_BOARD_LOCAL` (rotated `-Math.PI * 0.5`) with iron corner straps, `SRGBColorSpace` procedural `CanvasTexture` (4 pinned notices + wax seals), candle ledge, and disposal.
- `src/scene/FinistereLandmarks.tsx` *(V12)* — Adds braided hemp **Brasparts Sanctuary Bell** pull rope, wrought-iron guide ring, oak handle, golden-cyan seal aura at `BRASPARTS_BELL_PULL_LOCAL`, heavy `±0.68 rad` bell swing driven by `runtimeState.braspartsBellPulseTimer`, and 3 expanding golden-cyan acoustic shockwave rings from the clocher-mur arch.
- `src/scene/BretonWildlife.tsx` *(V12)* — Preserves exact **2-draw-call `InstancedMesh`** architecture (`crowsRef`, `gullsRef`, zero `useFrame` allocs, `frustumCulled={false}`): **27 crows/ravens** (6 + 5 core, +8 Brasparts, +8 Roc'h Ruz/Trévézel) and **19 seagulls** (5 + 4 core, +10 Pen-Hir/Tas de Pois).
- `src/scene/BattleVfxStage.tsx` *(V12)* — Fixed line `650` inside `buildJaggedSpireGeometry`: `const flatGeo = geo.index ? geo.toNonIndexed() : geo.clone();`.
- `src/scene/FinistereTerrain.tsx`, `src/scene/FinistereScatter.tsx`, `src/scene/CrozonCove.tsx` *(unchanged from V11)*.
- `src/scene/CrozonFloraAndRocks.tsx`, `src/scene/TavernPatrons.tsx`, `src/scene/BoatEntity.tsx`, `src/scene/KatellNpc.tsx`, `src/scene/characterMeshes.ts`, `src/scene/characterTextures.ts`.

### UI (`src/ui/`)
- `src/ui/BountyBoardModal.tsx` *(NEW, V12)* — *Tableau des Avis* modal for accepting regional bounties & tracking Brasparts seal progress (fits cleanly inside `1280×720` with zero clipping/truncation).
- `src/ui/HermitDialogueModal.tsx` *(NEW, V12)* — Frère Ronan branching dialogue UI (no LLM calls, no orphan `»` punctuation).
- `src/ui/VictoryOverlay.tsx` *(V12)* — Dual-tier ending screen: Standard Ending (hints remaining seals to unlock *Fin Véritable*) vs **`Fin Véritable · Le Glas de Brasparts`** (`9/9` relics, `9/9` regions, untruncated class title, both CTAs fit `1280×720`).
- `src/ui/LogbookDrawer.tsx` *(V12)* — Upgraded to **3 tabs**: `Quêtes & Avis`, `Reliques & Stèles`, `Chroniques`.
- `src/ui/WorldMapModal.tsx` *(V12)* — Adds accepted regional bounty wax pins (visible even before region discovery) plus Frère Ronan / Brasparts Sanctuary Bell pins alongside 9 regions, steles, and 10 fast-travel points.
- `src/ui/ClassSelectScreen.tsx` *(V12)* — Adds **Resume card** above the fold (`pab_v12_save` summary, `CONTINUER`, `NOUVELLE EXPÉDITION`).
- `src/ui/SettingsModal.tsx` *(V12)* — Adds Save status panel with manual **`Sauvegarder`** and two-click **`Réinitialiser` → `Confirmer la suppression`**.
- `src/ui/DialoguePanel.tsx`, `src/ui/BattleHud.tsx`, `src/ui/DiegeticHud.tsx` *(V12)* — `activeNpc === 'ronan'` guard in `DialoguePanel.tsx` + repo-wide **Tailwind v3 5%-step opacity cleanup** (zero dropped non-5% modifiers).
- `src/ui/SangFroidQte.tsx`, `src/ui/MenhirQteOverlay.tsx`.

### Packaged Public Assets (`public/`)
- `public/world/` (`1.42 MB` / `1,423,140` B): `finistere_dem.bin`, `finistere_masks.png`, `finistere_parchment_map.png`, `finistere_meta.json`.
- `public/models/` (**`38.24 MB` / `38,244,104` B across `13` `EXT_texture_webp` GLBs**):
  - **V10 (9 GLBs, `31,923,044` B / `30.44 MiB`):** `hero_garde_menhir.glb` (`5.78M`), `hero_passeur_ecume.glb` (`4.57M`), `hero_barde_tisseur.glb` (`4.29M`), `hero_ombrier_yeun.glb` (`3.42M`), `npc_katell.glb` (`4.39M`), `npc_yann.glb` (`3.48M`), `npc_tavern_keeper.glb` (`2.17M`), `npc_tavern_sailor.glb` (`1.98M`), `prop_breton_boat.glb` (`1.85M`).
  - **V12 (4 new GLBs, `6,321,060` B / `6.03 MiB`, all `image/webp` only + `COLOR_0: true` + `+Z` glTF facing):**
    | File | Size | Tris | Bones | Clips | Notes / Materials |
    | --- | --- | --- | --- | --- | --- |
    | `enemy_spectre_voile.glb` | `1,071,584` B (`1.02 MiB`) | `17,690` | `24` | `6` (`Idle`, `Windup`, `Strike`, `Hurt`, `Stagger`, `Death`) | `13` WebP images; `pose_y_range [0.112, 2.454]m`; `Spectre_{Bone,Eyes_Emissive,Lining,RustIron,Shroud}` |
    | `enemy_ombre_ys.glb` | `1,143,772` B (`1.09 MiB`) | `16,940` | `25` | `6` (`Idle`, `Windup`, `Strike`, `Hurt`, `Stagger`, `Death`) | `17` WebP images; `pose_y_range [0.150, 2.574]m`; `Ombre_{AnchorIron,Bone,Eyes_Emissive,Kelp,ScytheBlade,ScytheRunes_Emissive,Shroud}` |
    | `boss_sonneur_ys.glb` | `1,878,576` B (`1.79 MiB`) | `28,094` | `29` | `7` (`Idle`, `Windup`, `Strike`, `Hurt`, `Stagger`, `Death`, `Phase2Roar`) | `22` WebP images; `pose_y_range [0.110, 3.435]m`; `7` opaque mats + **`4` separate `P2Emissive` mats** (`Boss_BellCage_P2Emissive`, `Boss_BellCracks_P2Emissive`, `Boss_Eyes_P2Emissive`, `Boss_FurnaceCore_P2Emissive`, cyan `#4cf2df` → molten crimson `#ff2a38`) |
    | `npc_hermit_brasparts.glb` | `2,227,128` B (`2.12 MiB`) | `23,052` | `27` (`24` deform + `3` sockets) | `3` (`Idle`, `Talk`, `BellPrayer`) | `17` WebP images; `pose_y_range [-0.001, 1.945]m`; `LanternSocket` pendulum sway, `Mat_RonanAmberGlass` (`#f5bc62`, `emissive_strength=3.8`), `Mat_RonanBrass`, `Mat_RonanMedallion` |
- **Bundled Self-Hosted Fonts (`dist/assets/`, V12):** `10` `.woff2` (`189,292` B / `184.9 KiB`: Cinzel `60.7 KB`, Crimson Pro `56.2 KB`, Inter `72.4 KB`) + `10` `.woff` fallbacks emitted by Vite (`233,548` B / `228.1 KiB`) = `422,840` B (`412.9 KiB`). **Combined V12 added asset payload (4 GLBs + fonts): `6,743,900` B (`6.43 MiB` / `6.74 MB`).**
- `public/audio/` (`3.67 MB` / `3,666,497` B): 6 FluidSynth MP3 tracks/stingers.
- `public/art/` (`15.88 MB` / `15,880,799` B): 5 BD concept/loading JPEGs.

---

## 4. `pab_v12_save` Persistence Schema (`SAVE_VERSION = 12`)

Stored in `window.localStorage['pab_v12_save']` via `src/state/saveSystem.ts` (strictly validated on load; invalid/version-mismatched payloads return `null`):

- **Metadata & player:** `version: 12`, `savedAt: number` (epoch ms), `classId: ClassId`, `mode: 'FOOT' | 'BOAT'`, `player: { x, y, z, yaw }`, `boat: { x, z, yaw, waterLevel }`, `hp`, `maxHp`, `stamina`, `lanternOn`.
- **Story & seals:** `menhirActivated`, `wraithsSpawned`, `banishedWraiths`, `bossDefeated`, `arrivedByBoat`, `waterloggedBoat`, `openSeaUnlocked`, `breachCleared`, `barrowCleared`, `penHirCleared`, `yeunElezCleared`, `rochRuzCleared`, `storyWeatherStage`.
- **V12 quests & ending:** `bountyBoardRead`, `acceptedBounties: BountyId[]`, `hermitMet`, `braspartsBellRung`, `trueEndingArmed`.
- **Collections & NPC memory:** `inventory: string[]`, `relics: RelicId[]`, `readSteles: LoreSteleId[]`, `discoveredRegions: WorldRegionId[]`, `discoveredFastTravel: FastTravelId[]`, `logbook: LogbookEntry[]`, `yann: YannState`, `dialogueHistory: DialogueMessage[]`, `katellDialogueHistory: DialogueMessage[]`, `katellMood: 'warm' | 'ominous'`.
- **Save triggers:** Automatic on 16 story/progression milestones + `openDialogueWithHermit`, plus `8.0s` throttled movement saves (`> 3.5m` on foot, `> 4.0m` in boat), plus manual `Sauvegarder` in Settings. `resetSlice()` preserves `pab_v12_save`; only two-click `Réinitialiser` → `Confirmer la suppression` removes it via `clearSaveAndReset()`.

---

## 5. World Geography & Coordinate Contract (`1,280 × 1,280m`)

- **Bounds:** `x ∈ [-560, 720]`, `z ∈ [-320, 960]` (`16×16` chunks × `80m`).
- **Water Tables:** `WATER_LEVEL = 0.0` (Atlantic Ocean), `CREEK_WATER_LEVEL = 6.75` (*Ruisseau de Ker-Ys*), `YEUN_WATER_LEVEL = 22.0` (*Yeun Elez* peat basin).
- **V10 Core Preservation Box:** `x ∈ [-46, 42]`, `z ∈ [-36, 112]` (`CORE_FEATHER = 24m` ring). All points `z <= 24.0` inside the core remain bit-for-bit identical.

### 9 Discoverable Regions (`WORLD_REGIONS`)
| `WorldRegionId` | Title | Location / Notes |
| --- | --- | --- |
| `hamlet` | Hameau de Ker-Ys | Start spawn `(-2.0, 9.2, 100.5)`, Katell, Tavern *L'Ancre d'Ys* `(-13.2, 9.2, 97.5)` + *Tableau des Avis* |
| `creek` | Pont du Ruisseau de Ker-Ys | Stone arch bridge `(-4.0, 8.2..8.48, 73.2)`, `getCreekCenterZ(x) = 73.2 + sin((x + 4.0) * 0.085) * 3.2` |
| `barrow` | Tumulus des Landes | Standing stone cromlech `(-16.5, 8.1, 54.5)`, clearing `(-8.0, 56.5)`, overworld shrine guardian |
| `cove` | Crique de Crozon | Overlook `(-10, 4.8, 34.5)`, Menhir `(-24, 4.9, 6.5)`, Dolmen `(-15.5, 2.25, 14.2)` (guardian `0.8×`), boarding pier `(1.2, 0.85, 16.5)`, chapel pier `(13.8, 0.85, -13.2)`, Chapel `(24.5, 4.6, -21.5)`, Yann `(20.6, 4.55, -17.6)` |
| `open_sea` | Passe du Large | Localized `openSeaGate` `(-2.0, 0.0, -42.0)` triggers Victory (dual-tier) when `openSeaUnlocked` |
| `pen_hir` | Pointe de Pen-Hir | Overlook `(-310, 38.0, 35)`, encounter/guardian `(-325, 37.0, 22)`, `penhir` pier `(-240, 0.85, -18)`, **4 Tas de Pois** stacks (`SEA_STACKS[6..9]`) |
| `yeun_elez` | Marais du Yeun Elez | Peat basin `x ∈ [115, 445], z ∈ [375, 705]`, `22.0m` bog water, **3 oak causeways** (`22.55m`), Youdig islet `(265, 23.2, 520)` + guardian |
| `brasparts` | Mont Saint-Michel de Brasparts | Summit chapel `(235, 74.0, 255)`, **Frère Ronan** (`BRASPARTS_HERMIT_WORLD`), **Sanctuary Bell Pull** (`BRASPARTS_BELL_PULL_WORLD`), east pier `anse_est` `(192, 0.85, -24)` |
| `roch_ruz` | Roc'h Ruz & Trévézel | Pale-quartzite tors: Roc'h Trévézel `(510, 82.0, 330)`, Roc'h Ruz `(545, 92.0, 495)`, encounter/guardian `(538, 89.5, 488)` |

### Key Open-World Collections
- **10 `LORE_STELES`:** 5 V10 + 5 V11 (`stele_pen_hir`, `stele_yeun_entry`, `stele_youdig`, `stele_brasparts`, `stele_roch_ruz`).
- **10 `FAST_TRAVEL_POINTS`:** `hamlet_signpost`, `cove_overlook`, 4 piers, 4 discoverable Calvaires.
- **8 synced `TRAIL_POLYLINES`** + **10 `SEA_STACKS`** (`uSeaStacks[10]`).

---

## 6. Critical Engineering Invariants & Pitfalls (Do Not Regress!)

1. **Tailwind v3 Opacity Steps Only:** Use only valid 5%-step suffixes (`/65`, `/70`, `/75`, `/80`, `/85`, `/90`, `/95`) or bracket syntax (`/[0.82]`).
2. **Self-Hosted Fonts Only:** Never re-introduce external Google Fonts `<link>` tags; keep `@fontsource` `latin-*.css` imports so French accents & `Œ`/`œ` stay bundled offline with `0` external requests.
3. **`finistere_masks.png` Alpha Encoding & `flipY`:** Keep mask alpha strictly `>= 128` (`128 + round(cliffWeight * 127)`), `flipY = false`, and `NoColorSpace` on the `DataTexture`.
4. **Async DEM Bootstrap:** Always await `loadFinistereWorldData()` in `src/main.tsx` before dynamic `import('./App')`.
5. **Coastal Cove & Creek Preservation:** Keep `if (z <= 24.0) return hCoast;` inside `getV10CoreTerrainHeight` and `creekZ = 73.2 + sin((x + 4.0) * 0.085) * 3.2` synced between `crozonWorld.ts` and `bdMaterials.ts`.
6. **No Head-Spin Bug (`BoneOverlaySlot`):** Never mutate `.rotation.[xyz] +=` on animated `SkinnedMesh` bones after `mixer.update(dt)`. Always use `BoneOverlaySlot` helpers in `src/scene/characterLoader.ts`.
7. **Explicit `activeNpc` Branching:** Never assume `activeNpc !== 'katell'` means `'yann'`; always branch explicitly for `'yann'`, `'katell'`, and `'ronan'`.
8. **GitHub Pages `BASE_URL`:** `vite.config.ts` sets `base: './'`. Always load `public/` assets via `${import.meta.env.BASE_URL}...`.
9. **GLSL ES `smoothstep`:** Never write `smoothstep(hi, lo, x)` in new/edited shaders. Use strictly ascending edges `(1.0 - smoothstep(lo, hi, x))`.
10. **Single-Source-of-Truth Collision & Geometry:** Static specs in `src/config/worldColliders.ts`, dynamic chunk specs in `src/config/chunkScatter.ts`, zero allocations in `useFrame` & query hot paths, guarded `geo.index ? geo.toNonIndexed() : geo.clone()`, `NoColorSpace` on linear PBR maps, `SRGBColorSpace` on `map`/`emissiveMap`, full disposal on unmount.
11. **Blender 4.0 & FluidSynth Contracts:** Heroes/Yann/Katell/Ronan keep exact 24 deform bones + 3 sockets (`LanternSocket`, `WeaponSocket`, `BackWeaponSocket`); heroes face `-Z`, NPCs/enemies/boss face `+Z` (Yann eyepatch `-X`), `face_*_roughness >= 188`, cavity AO in `COLOR_0`, `image/webp` only. FluidSynth: keep `synth.reverb.width = 0.90`.
12. **Repo Hygiene & QA:** Run `npx tsc --noEmit && npm run build` and restore `tsconfig.tsbuildinfo` if modified. Never commit `scripts/__pycache__/`, `/tmp/*`, `.env`, or Node Playwright deps. Verify via Python Playwright (`swiftshader`) with `0` console errors/warnings, `0` pageerrors, `0` failed requests, `0` external requests on both `vite preview` and `vite dev`.

---

## 7. V12 QA Verification Snapshot

- **`npx tsc --noEmit && npm run build`:** exit `0` (`13.16s`, `dist/` rebuilt cleanly; `tsconfig.tsbuildinfo` restored).
- **Asset Budget (`<= 13 MB`):** 4 new V12 GLBs (`6,321,060` B / `6.03 MiB`) + self-hosted fonts (`10` `.woff2` `189,292` B + `10` `.woff` `233,548` B = `422,840` B / `412.9 KiB`) = **`6,743,900` B (`6.43 MiB` / `6.74 MB`)** combined.
- **Hygiene & Protected Files:** Zero changes to `public/world/*`, `src/config/crozonWorld.ts`, `src/config/finistereDem.ts`, `src/scene/FinistereTerrain.tsx`, `src/main.tsx`. Zero `scripts/__pycache__/`, `0` external font refs, `0` unguarded `.toNonIndexed()`, `0` non-5% Tailwind opacity modifiers, `0` new inverted `smoothstep` calls.
- **`vite preview` (`:4173`) Runtime:** Run 1 (`394` reqs), Run 2 (`584` reqs), Run 3 (`289` reqs) — **`errors=0`, `warnings=0`, `pageerrors=0`, `failed=0`, `external=0`**. Fonts `['Cinzel', 'Crimson Pro', 'Inter']` loaded (`Œ` verified in `CHŒUR`). Embark, `pab_v12_save` creation, Resume card, manual `Sauvegarder`, and two-click `Réinitialiser` → `Confirmer la suppression` all PASS.
- **`vite dev` (`:5173`) Runtime:** Batch A (`372` reqs) & Batch D (`377` reqs) — **`errors=0`, `warnings=0`, `pageerrors=0`, `failed=0`, `external=0`** (affected shots `11`/`12` cleanly re-captured after one mid-run HMR hook reload).
- **Gameplay & Visual Audit (17/17 screenshots inspected in `/tmp/pab_v12_qa_shots/`):** All 3 regional intent pools matched; `BretonWildlife` = `2` `instancedMesh` draw calls; `ringBraspartsBell()` muted at `0/3` seals and grants `echo_saint_michel` (`maxHp 140 → 161`, `+25%` skill damage, `storm_break`) at `3/3` seals; Yann & Katell local-brain Breton replies verified; dual-tier endings (`1/3` hint vs *Fin Véritable* `9/9` relics, `9/9` regions), Boss P1 & softened crimson P2, Frère Ronan grounded 3D + dialogue, Tavern Board 3D + modal, Logbook `Quêtes & Avis`, World Map wax pins, Resume card & Settings controls all PASS.
- **5 Visual/Camera Bugs Caught & Fixed During V12 QA:**
  1. `src/ui/BountyBoardModal.tsx`: vertical clipping & truncated region sublabels at `1280×720`.
  2. `src/engine/battle/useBattleCamera.ts`: underground lerp across consecutive regional encounters (now snaps on `stageCenter` change / `> 25m`).
  3. `src/engine/tps/useTpsController.ts:840`: `"Gardien de Brine"` → `"Gardien de Saumure"`.
  4. `src/scene/WraithEntities.tsx:1062`: softened Boss P2 molten crimson emissive bloom peak.
  5. `src/ui/ClassSelectScreen.tsx`, `src/ui/VictoryOverlay.tsx`, `src/ui/HermitDialogueModal.tsx`: `1280×720` sidebar/Resume overflow, True Ending class-title truncation & vertical overflow, and orphan closing `»`.

---

## 8. V13 Roadmap & Pre-Existing Minor Tech Debt

- **Deferred Gameplay Progression:**
  - **XP, Leveling & Gear Trees:** Experience curves, class skill/talent branches, and equippable weapons/armor/charms beyond the 9 *Relics d'Ys*.
  - **Battle Consumables:** Field & combat items (herbal draughts, sea-salt wards, lantern oil charges, peat poultices).
- **Deferred Audio & Narrative Polish:**
  - **Full Breton Voice Acting:** Spoken Breton/French dialogue lines and atmospheric chants for Yann, Katell, Frère Ronan, and *Le Sonneur Englouti d'Ys*.
  - **New FluidSynth Regional Music Tracks:** Dedicated themes for Pointe de Pen-Hir, Marais du Yeun Elez, Mont Saint-Michel de Brasparts, and Roc'h Ruz.
- **Pre-Existing Untouched GLSL Tech Debt (spotted during V12 QA):**
  - `src/scene/BattleVfxStage.tsx:870,877,924,967,969,1010` contain 6 pre-existing inverted `smoothstep(hi, lo, x)` calls (`uProgress + 0.06 > uProgress - 0.05`, `0.62 > 0.20`, `1.0 > 0.55`, `uProgress + 0.25 > uProgress - 0.12`, `1.0 > 0.85`, `1.0 > 0.22`). Untouched in V12; rewrite to ascending `(1.0 - smoothstep(lo, hi, x))` if Battle VFX shaders are modified in V13.
