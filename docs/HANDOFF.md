# PENN-AR-BED : LE VOILE D'YS — V16 Developer Handoff Guide

This document gives a fresh conversation or contributor everything needed to start **V16** with zero lost context.

---

## 1. Project Identity & Scope Guardrails

- **Game:** **PENN-AR-BED : LE VOILE D'YS — Crique de Crozon** — a bleak, dark-fantasy 14th-century medieval Finistère open-world RPG in a Franco-Belgian *Bande Dessinée* (cel-shaded / hand-inked / painterly gouache) aesthetic.
  - **Aesthetic standard:** Grim, stormy Breton dark fantasy (granite, pale Armorican quartzite, slate, heather, peat, heavy sea fog). Never bright Zelda palettes; never rigid PS1 mannequins.
- **Active Repository:** `https://github.com/YankiUXO/penn-ar-bed-crozon` (`main` branch, auto-deployed to GitHub Pages via `.github/workflows/deploy-pages.yml`).
- **Live GitHub Pages URL:** `https://yankiuxo.github.io/penn-ar-bed-crozon/`
- **CRITICAL SCOPE BOUNDARY:** Do **NOT** touch the older, separate repository `YankiUXO/penn-ar-bed`.
- **Current Release State:** **V15 ("Le Finistère Vivant")** on branch `v15-finistere-vivant` (PR to `main` at `ee3ac0d`), succeeding V14 (`ee3ac0d`), V13 (`88639f2`), V12 (`3c92bc5`), V11 (`4f87ab4`), V10 (`ae8b7e3`), and V9 (`2e5844b`).

---

## 2. Tech Stack, Commands & External Asset Specs

- **Stack:** Vite 6 + React 18 + TypeScript 5.7 + Three.js 0.170 (`MeshoptDecoder` bundled offline) / React Three Fiber 8 (`@react-three/drei`) + Zustand 5 + Tailwind CSS 3.4 + self-hosted `@fontsource/{cinzel,crimson-pro,inter}`.
- **Standard commands** (run in the repo root):
  ```bash
  npm install
  npm run dev                 # serves http://localhost:5173
  npx tsc --noEmit && npm run build
  npm run preview             # serves http://localhost:4173
  npm run build:itch          # builds dist/ and packs /tmp/penn-ar-bed-crozon-v15-itch.zip
  ```
- **External Assets & Playtest Guide:** See [`docs/EXTERNAL_ASSETS_SPEC.md`](./EXTERNAL_ASSETS_SPEC.md) for the complete drop-in specification for external DAW regional music (`public/audio/tracks.json`, `-14 LUFS`, 44.1/48 kHz, 128–160 kbps MP3), Blender/Mixamo humanoid & V15 enemy rig/animation contracts, `registerCustomModelUrl` hot-testing, and the V15 Human Playtest Checklist.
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
  blender -b --python scripts/blender_build_enemies_v15.py -- --render-preview
  blender -b --python scripts/blender_build_hermit.py -- --render-preview
  # Re-compress GLBs with EXT_meshopt_compression + WebP (via /tmp install of @gltf-transform/cli, never in package.json)
  ```
  - Reference VM versions: Blender `4.0.2`, Node `22.23.5`, npm `12.2.2`, FluidSynth `2.3.4`, FFmpeg `6.1.1`, SoundFont `/usr/share/sounds/sf2/FluidR3_GM.sf2`.
  - Headless browser QA: Python Playwright + Chromium (`/opt/pyenv/shims/python3` with `playwright`). Do **not** install Node Playwright into `package.json`.

---

## 3. Architecture & File Map

### Bootstrap, Bundling, Scripts, Fonts & Root
- `index.html` *(V12)* — Zero external font/CDN `<link>` tags; **`0` external network requests** at runtime.
- `vite.config.ts` *(V14)* — `base: './'` plus deterministic `manualChunks` splitting:
  - **`boot`** (`8.47 kB` / `3.83 kB` gz): isolates Vite `preload-helper`, `src/config/finistereDem.ts`, and `src/ui/LoadingScreen.tsx` so `index-*.js` (`1.95 kB`) **never** statically imports `game-core`, `game-ui`, `worldColliders.ts`, or `App.tsx` before `await loadFinistereWorldData()` finishes!
  - **`App`** (`125.35 kB`), **`game-core`** (`340.56 kB`), **`game-world`** (`278.88 kB`), **`game-ui`** (`270.12 kB`), **`game-battle`** (`256.68 kB`), **`game-characters`** (`35.49 kB`), **`vendor-r3f`** (`130.92 kB`), **`vendor-react`** (`171.94 kB`), **`vendor-three`** (`756.37 kB`).
- `src/index.css` *(V12)* — Self-hosted `@fontsource` `latin-*.css` imports before `@tailwind base;`: **Cinzel** (`500`, `600`, `700`, `800`), **Crimson Pro** (`400`, `600`, `400-italic`), **Inter** (`400`, `500`, `600`). Covers `U+0000-00FF`, `U+0152-0153` (`Œ`/`œ`), and `U+2000-206F`.
- `src/main.tsx` *(V14)* — Mounts `<LoadingScreen />` immediately during V11 async DEM bootstrap (`await loadFinistereWorldData()` strictly before dynamic `import('./App')`).
- `src/App.tsx` *(V15)* — Orchestrates the complete indie RPG lifecycle: `LoadingScreen` boot handoff (`preloadBootAssets`) → `TitleScreen` → `ClassSelectScreen` → `opening_pan` → `playing` → `ending_climax` → `VictoryOverlay`. Mounts `<SanctuaryCraftModal />`, wires `Escape` / Gamepad `B` to `closeSanctuaryCraft()`, gates `Tab`/`M`/`C`/Gamepad `SELECT`/`DPAD_UP` while crafting is open, and preserves explicit `activeNpc` (`'yann' | 'katell' | 'ronan'`) modal routing and dynamic `musicEngine.setMusicContext(...)`.
- `scripts/pack_itch.mjs` *(V15)* — Pure-Node (zero extra deps) itch.io archive packager invoked by `npm run build:itch`, writing `/tmp/penn-ar-bed-crozon-v15-itch.zip` with exact size breakdown.
- `scripts/blender_build_enemies_v15.py` *(NEW, V15)* — Reproducible Blender 4.0.2 procedural sculpt, painterly BD PBR texture baker, rig, 6-clip NLA animator, `@gltf-transform/cli` optimizer (`EXT_meshopt_compression` + `EXT_texture_webp` + `KHR_mesh_quantization`), JSON verifier, and Cycles 3×3 preview renderer for `enemy_hurleur_voile.glb`, `enemy_garde_cairn.glb`, and `enemy_lame_brume.glb`.

### Config (`src/config/`)
- `src/config/finistereDem.ts` — Pure loader/sampler for `public/world/finistere_dem.bin` & `finistere_masks.png` via `${BASE_URL}world/...` (`flipY = false`, `NoColorSpace`). Isolated in `boot` chunk.
- `src/config/crozonWorld.ts` *(V13)* — `1,280 × 1,280m` Finistère contract (`x ∈ [-560, 720]`, `z ∈ [-320, 960]`, `16×16` chunks × `80m`), water tables (`WATER_LEVEL = 0.0`, `CREEK_WATER_LEVEL = 6.75`, `YEUN_WATER_LEVEL = 22.0`), V10 inner core preservation (`if (z <= 24.0) return hCoast;`), `WORLD_REGIONS` (**9**), `LORE_STELES` (**10**), `PIERS` (**4**), `BRIDGES` (`creek_bridge`), `CAUSEWAYS` (**3**), `DISCOVERABLE_CALVAIRES` (**4**), `FAST_TRAVEL_POINTS` (**10**), `TRAIL_POLYLINES` (**8**), `SEA_STACKS` (**10**), and `WAYSIDE_SITES` (**8**: 4 `pierre_maudite` + 4 `petit_dolmen`).
- `src/config/chunkScatter.ts` *(V13)* — Deterministic per-chunk (`80×80m`) pure-TS scatter generator (LRU cache `64`) with 1:1 `DynamicColliderSpec[]` and wayside exclusions.
- `src/config/worldColliders.ts` *(V13)* — Single-source-of-truth pure module: **`COLLIDER_STATS.total === 320`** static colliders, dynamic chunk collider pool, `4m` spatial hash grid, zero-alloc `resolvePlayerMovement` & `resolveCameraSpringArm`.
- `src/config/foraging.ts` *(NEW, V15)* — 4 regional Breton materials (`FORAGE_MATERIALS`: moorland heather, Breton peat, Iroise salt crystal, orchard russet apples), `ESSENCE_YS_META` (`ESSENCE_YS_MAX = 99`), **`28` `FORAGE_NODES`** distributed across all biomes, DEM grounding helper `getForageNodePosition`, and `sanitizeMaterialInventory`.
- `src/config/forging.ts` *(NEW, V15)* — **`4` `BREW_RECIPES`** for sanctuary consumable brewing (capped at `3` stock each), **`+0..+3` `WEAPON_UPGRADE_TIERS`** (`+22 ATK / +26 Break` at `+3`), per-class `CLASS_WEAPON_FORGE_CONFIG` titles & runic glow palettes, `getWeaponUpgradeStats`, `canAffordCosts`, `deductCraftCosts`, and `sanitizeWeaponUpgradeTier`.
- `src/config/seaEvents.ts` *(NEW, V15)* — **`6` `SEA_SALVAGE_NODES`** (floating buoys & Ys chests), **`7` `SEA_HAZARDS`** (`4` spectral whirlpools + `3` drifting fog banks via `getFogBankPosition` & zero-GC `evaluateSeaHazardsAt`), **`2` `HIDDEN_COVES`** (`cove_cloches_noyees`, `cove_fanal_eteint`), and the outer-bay **`SEA_GUARDIAN_BUOY`** encounter at `(-12, -158)`.
- `src/config/worldSecrets.ts` *(NEW, V15)* — **`11` `WORLD_SECRETS`** across Finistère: **`4` `spectral_cache`** (revealed by Belt Lantern proximity or `[R]` pulse), **`4` `fractured_cairn`** (shattered by `[R]` overworld spell), and **`3` `standing_stones`** (3-menhir ordered glyph attunement puzzles) with DEM grounding helpers (`getWorldSecretPosition`, `getStandingStoneWorldPosition`).
- `src/config/difficulty.ts` *(V14)* — 3 difficulty modes: `recit` (`+40%` timing, `-25%` enemy dmg), `veilleur` (default), `annwn` (`-15%` timing, `+25%` enemy HP/dmg, `0.35` boss slow-mo).
- `src/config/yannDialogue.ts`, `src/config/katellDialogue.ts`, `src/config/hermitDialogue.ts` — Crafted offline branching RPG dialogue trees for Yann, Katell, and Frère Ronan.
- `src/config/consumables.ts`, `src/config/progression.ts`, `src/config/relics.ts` (`9` relics + `4` afflictions), `src/config/bounties.ts`, `src/config/classes.ts`.

### State, Persistence & Local AI (`src/state/`, `src/ai/`)
- `src/state/saveSystem.ts` *(V15)* — `localStorage` persistence under **`SAVE_KEY = 'pab_v15_save'`** (`SAVE_VERSION = 15`) with seamless auto-migration from **`LEGACY_V14_SAVE_KEY = 'pab_v14_save'`**, **`LEGACY_V13_SAVE_KEY = 'pab_v13_save'`**, and **`LEGACY_V12_SAVE_KEY = 'pab_v12_save'`** (initializing all V15 foraging/forging/sea/secret fields cleanly, clamping `hp` to `[1, maxHp]`, and normalizing legacy `art/*.jpeg` logbook paths to `.webp`). `clearSavedExpedition()` removes all **4** keys (`pab_v15_save`, `pab_v14_save`, `pab_v13_save`, `pab_v12_save`).
- `src/state/gameStore.ts` *(V15)* — Adds V15 foraging (`forageMaterials`, `essenceYs`, `harvestedForageIds`, `harvestForageNode`), sanctuary crafting (`sanctuaryCraftOpen`, `sanctuaryCraftSource`, `openSanctuaryCraft`, `closeSanctuaryCraft`, `restAtSanctuary`, `brewConsumable`, `weaponUpgradeTier`, `forgeWeaponUpgrade`), sea events (`claimedSeaSalvageIds`, `discoveredCoveIds`, `seaGuardianCleared`, `claimSeaSalvage`, `discoverHiddenCove`, `triggerSeaGuardianBattle`), overworld `[R]` spell & secrets (`revealedSecretIds`, `unlockedSecretIds`, `standingStoneProgress`, `triggerOverworldSpell`, `revealSpectralCache`, `collectSpectralCache`, `attuneStandingStone`), dynamic 1–3 enemy formations & synergy state (`shieldHp`, `bolsteredTurns`, `guardingAllyId`, `guardedById`, `playerMarkedTurns`, `bossReinforcementSummoned`, `getBattleEnemySlotOffset`), and zero-GC `runtimeState` fields (`overworldSpellPulseTimer/X/Z/Kind`, `seaFogDensity`, `seaWhirlpoolStrength`, 3-slot battle anims).
- `src/state/eventBus.ts`, `src/ai/yannMemory.ts`, `src/ai/katellMemory.ts`, `src/ai/llmBridge.ts`.

### Engines (`src/engine/`)
- `src/engine/battle/battleController.ts` *(V15)* — Supports **dynamic 1-, 2-, and 3-enemy formations** (`getBattleEnemySlotOffset`, `enemyPopupTarget: 'enemy0' | 'enemy1' | 'enemy2'`), enemy synergies (**Hurleur du Voile** `chant_bolster` shielding allies + bolstering `+20%` damage + marking player; **Garde-Cairn** `guard_stance` intercepting single-target hero attacks/skills with `"INTERCEPTION !"` and breaking cleanly on Break/defeat; **Lame-Brume** appending `+1` fast feint follow-up beat vs marked/afflicted hero), **Boss Phase II reinforcement** (`<= 55% HP` summons slot-2 `lame_brume` *Écho du Glas*), weapon `+1..+3` `atkBonus` & `breakBonus` scaling, and `sea_guardian` victory/Essence rewards alongside V14 difficulty scaling, hit-stop, camera punch, and parry flash.
- `src/engine/battle/useBattleCamera.ts` *(V15)* — Dynamic 1–3 enemy slot framing (widened crescent framing for 3-enemy packs, tighter solo elite framing) alongside V14 `TITLE_ORBIT`, `OPENING_PAN`, `ENDING_CLIMAX`, and hit-stop punch.
- `src/engine/nautical/useBoatController.ts` *(V15)* — Zero-GC `evaluateSeaHazardsAt` whirlpool pull/swirl/stamina/water-intake & fog-bank drag/sway, `runtimeState.seaFogDensity` / `seaWhirlpoolStrength` updates (cleanly reset on exit), automatic `HIDDEN_COVES` discovery, and `[E]`/Gamepad `(A)` interaction for `SEA_SALVAGE_NODES` and `SEA_GUARDIAN_BUOY` alongside piers and the 5.5s Passe du Large Ending Climax.
- `src/engine/tps/useTpsController.ts` *(V15)* — Wires `[R]` / Gamepad `(X)` overworld exploration spell (`triggerOverworldSpell`), ~10 Hz Belt Lantern proximity reveal for `spectral_cache`, Tavern Hearth `openSanctuaryCraft('tavern')`, and zero-GC `[E]`/Gamepad `(A)` interactions for `FORAGE_NODES`, revealed `spectral_cache`, intact `fractured_cairn` (`[R]` hint), and `standing_stones` attunement.
- `src/engine/input/inputManager.ts` *(V14)* — W3C Gamepad API + AZERTY/QWERTY layout (`pab_v14_keyboard_layout`, default `'azerty'`) + `useInputPrompts()`.
- `src/engine/audio/musicEngine.ts` *(V14)* — `public/audio/tracks.json` manifest reader + dual-deck equal-power crossfader (zero 404s).
- `src/engine/audio/soundEngine.ts` *(V14)* — Procedural SFX, Breton character motifs (`yann`/`katell`/`ronan`), `playVoiceClip` hook, parry-flash & hit-stop accents.
- `src/engine/shaders/bdMaterials.ts`, `src/engine/shaders/BdPostProcess.tsx`.

### 3D Scene (`src/scene/`)
- `src/scene/characterLoader.ts` *(V15)* — Self-hosted `MeshoptDecoder`; lazy-loads all 3 new V15 enemy GLBs (`enemy_hurleur_voile`, `enemy_garde_cairn`, `enemy_lame_brume`) strictly on demand while `preloadBootAssets` keeps only the 4 core GLBs on boot (`< 10 MB`).
- `src/scene/FinistereForageables.tsx` *(NEW, V15)* — Renders all 28 unharvested `FORAGE_NODES` grounded via `getForageNodePosition` with 4 low-poly BD cluster meshes (moorland heather, Breton peat stacks, hexagonal Iroise salt prisms, iron-hooped apple baskets), angular diamond glints (`< 20m`), `96m` culling, zero spheres, zero `useFrame` allocs, full GPU disposal.
- `src/scene/SeaEvents.tsx` *(NEW, V15)* — Renders `SEA_SALVAGE_NODES` (6 bobbing buoys/chests), `SEA_HAZARDS` (4 vortex shader whirlpools + 3 drifting BD mist banks), `HIDDEN_COVES` (2 coastal granite lantern pillars igniting on discovery), and `SEA_GUARDIAN_BUOY` (bell-buoy with counter-swinging bronze bell & teal-amber resonance ring).
- `src/scene/WorldSecrets.tsx` *(NEW, V15)* — Renders all 11 `WORLD_SECRETS` (4 `spectral_cache` stepping-runes + rising reliquary chests, 4 `fractured_cairn` granite mounds collapsing to rubble when shattered, 3 `standing_stones` 3-menhir glyph puzzles) plus the ground-aligned angular 12-sided `[R]` exploration spell pulse ring.
- `src/scene/PlayerRig.tsx` *(V15)* — Preserves `BoneOverlaySlot` & read-only `WeaponSocket` binding; anchors an evolving `+1..+3` runic weapon glow (custom BD sheath shader, 1–3 counter-rotating hexagonal rune bands, Tier-3 diamond tip sigil; zero spheres, zero `useFrame` allocs, full disposal).
- `src/scene/WraithEntities.tsx` *(V15)* — Maps `hurleur_voile` / `garde_cairn` / `lame_brume` to the 3 bespoke V15 Blender GLBs, positions 1–3 enemies via `getBattleEnemySlotOffset`, and renders diegetic BD 3D synergy cues (hexagonal ward ring for `shieldHp`, amber stance ring + diamond guard sigil for `guardingAllyId`/`guardedById`, violet crest for `bolsteredTurns`).
- `src/scene/GameCanvas.tsx` *(V15)* — Mounts `<FinistereForageables />`, `<SeaEvents />`, and `<WorldSecrets />`; decays `overworldSpellPulseTimer` and sea-hazard fields safely outside active states.
- `src/scene/BattleVfxStage.tsx`, `src/scene/HermitNpc.tsx`, `src/scene/TavernPatrons.tsx`, `src/scene/CrozonCountryside.tsx`, `src/scene/FinistereLandmarks.tsx`, `src/scene/BretonWildlife.tsx`, `src/scene/FinistereTerrain.tsx`, `src/scene/FinistereScatter.tsx`, `src/scene/CrozonCove.tsx`, `src/scene/CrozonFloraAndRocks.tsx`, `src/scene/BoatEntity.tsx`, `src/scene/KatellNpc.tsx`, `src/scene/YannNpc.tsx`, `src/scene/characterMeshes.ts`, `src/scene/characterTextures.ts`.

### UI (`src/ui/`)
- `src/ui/SanctuaryCraftModal.tsx` *(NEW, V15)* — Accessible from Katell (*Foyer de Katell*), Frère Ronan (*Ermitage de Frère Ronan*), and Tavern Hearth (*Âtre de L'Ancre d'Ys*). Features **Repos du Sanctuaire** (`100% PV` + `>=1 Cidre` guaranteed), *Essence d'Ys* + 4 forage material counters, **Brassage** tab (`4` recipes capped at `3`), **Forge Runique** tab (`+0..+3` ladder + *Forge d'Ys accomplie* crest), and full Keyboard + Gamepad navigation at `1280×720` zero overflow.
- `src/ui/TitleScreen.tsx` & `src/ui/LoadingScreen.tsx` *(V15)* — Updated to V15 crests (`Finistère, XIVe siècle · Le Finistère Vivant`, `Édition V15 · 100% Hors-Ligne`, `Le Finistère Vivant · V15`).
- `src/ui/BattleHud.tsx` *(V15)* — Responsive 1–3 enemy status cards & dynamic popup anchors (`50%`, `35%/65%`, `25%/50%/75%`), synergy badges (`Bouclier +X`, `Exalté Xt`, `Protégé`, `Garde-Cairn`), intent previews (`Soutien`, `Garde`, `X coups · Feinte`), hero `Marqué · Xt` pill, active `+1..+3` weapon forge badge, and Sea-Guardian / `+X Essence d'Ys` rewards.
- `src/ui/DialoguePanel.tsx` & `src/ui/HermitDialogueModal.tsx` *(V15)* — Adds **Atelier & Brassage** handoff button for Katell and Frère Ronan (`closeDialogue()` → `openSanctuaryCraft(...)`) and routes sanctuary heal/blessing buttons through `restAtSanctuary`.
- `src/ui/WorldMapModal.tsx` *(V15)* — Adds `SEA_SALVAGE_NODES`, `SEA_GUARDIAN_BUOY`, and `HIDDEN_COVES` map markers + fog-of-war holes, compact V15 legend, and footer counters (`Épaves X/6`, `Criques X/2`, `Secrets X/11`).
- `src/ui/DiegeticHud.tsx` *(V15)* — Adds `[R]` exploration spell indicator pill (live glyph, class spell name, ready/cooldown `%`) in `FOOT` mode, cyan `[R]` cairn hint badge, and sailing sea-hazard indicators (*Courant spectral* / *Banc de brume*) in `BOAT` mode while keeping zero debug buttons and a single-line top-right bar.
- `src/ui/LogbookDrawer.tsx` *(V15)* — Adds **Besace & Forge** strip (*Essence d'Ys*, 4 forage materials, weapon title `+0..+3`) plus *Secrets du Finistère (`X/11`)* and *Criques cachées (`X/2`)* counters.
- `src/ui/SettingsModal.tsx` *(V15)* — Displays V15 Save summary (`Arme +X`, *Essence d'Ys*, *Secrets `X/11`*, *Criques `X/2`*, *Vigie d'Ys*) and two-click 4-key Reset (`v15`/`v14`/`v13`/`v12`).
- `src/ui/ClassSelectScreen.tsx`, `src/ui/VictoryOverlay.tsx`, `src/ui/BountyBoardModal.tsx`, `src/ui/SangFroidQte.tsx`, `src/ui/MenhirQteOverlay.tsx`.

### Packaged Public Assets (`public/` & `dist/`)
- **Total `dist/` size:** **`24,246,147` B (`24.25 MB` / `23.12 MiB`)**, `66` files (right on the `~24 MB` target, well within `30–35 MB` budget).
- **itch.io zip archive (`/tmp/penn-ar-bed-crozon-v15-itch.zip`):** **`17,437,770` B (`17.44 MB` / `16.63 MiB`)**, `66` files.
- **Fresh initial boot payload (`vite preview`):** **`8,913,654` B (`8.91 MB` / `8.50 MiB`)** uncompressed across `26` HTTP responses (`< 10 MB` budget!) — only `4` core GLBs (`hero_garde_menhir.glb`, `npc_katell.glb`, `npc_yann.glb`, `prop_breton_boat.glb`), DEM/masks, boot WebPs, self-hosted fonts, and JS/CSS bundles.
- **`public/art/` (`1,073,454` B / `1.07 MB`):** 5 sharp-YUV `1600×900` WebPs (`cliff-menhir.webp` 210 KB, `cove-boat.webp` 211 KB, `dolmen-combat.webp` 241 KB, `ritual-menhir.webp` 172 KB, `yann-tavern.webp` 240 KB; `0` `.jpeg` files).
- **`public/models/` (`15,143,376` B / `15.14 MB`):** All **16** GLBs WebP-repacked + `EXT_meshopt_compression`:
  - **Heroes (4):** `hero_garde_menhir.glb` (1.99 MB), `hero_passeur_ecume.glb` (1.53 MB), `hero_barde_tisseur.glb` (1.42 MB), `hero_ombrier_yeun.glb` (1.20 MB).
  - **NPCs & Boat (6):** `npc_katell.glb` (1.36 MB), `npc_yann.glb` (1.14 MB), `npc_hermit_brasparts.glb` (0.91 MB), `npc_tavern_keeper.glb` (0.78 MB), `npc_tavern_sailor.glb` (0.73 MB), `prop_breton_boat.glb` (0.70 MB).
  - **Enemies & Boss (6 — incl. 3 NEW bespoke V15 Blender 4.0 rigs totaling `1,560,204` B / `1.49 MB`):**
    - `boss_sonneur_ys.glb` (`810,536` B / `0.81 MB`)
    - `enemy_garde_cairn.glb` *(NEW, V15)* — **`540,028` B (`0.515 MB`)** (`23` bones, `5,736` tris, grounded `>= 0.00m`, 6 clips)
    - `enemy_ombre_ys.glb` (`532,248` B / `0.53 MB`)
    - `enemy_hurleur_voile.glb` *(NEW, V15)* — **`532,220` B (`0.508 MB`)** (`26` bones, `14,630` tris, hover `>= 0.08m`, 6 clips)
    - `enemy_lame_brume.glb` *(NEW, V15)* — **`487,956` B (`0.465 MB`)** (`26` bones, `10,274` tris, grounded `>= 0.00m`, 6 clips)
    - `enemy_spectre_voile.glb` (`487,760` B / `0.49 MB`)
- **`public/audio/` (`3,668,997` B / `3.67 MB`):** 6 FluidSynth MP3 tracks/stingers + `tracks.json` manifest (zero-404 regional drop-in spec).
- **`public/world/` (`1,423,140` B / `1.42 MB`):** `finistere_dem.bin`, `finistere_masks.png`, `finistere_parchment_map.png`, `finistere_meta.json`.
- **Self-hosted Fonts (`dist/assets/`):** `10` `.woff2` + `10` `.woff` (`422,840` B / `412.9 KiB`).

---

## 4. `pab_v15_save` Persistence Schema (`SAVE_VERSION = 15`)

Stored in `window.localStorage['pab_v15_save']` via `src/state/saveSystem.ts` (strictly validated on load; invalid payloads return `null`). If `pab_v15_save` is absent, **`loadSavedExpedition()` automatically migrates `pab_v14_save` → `pab_v15_save`, `pab_v13_save` → `pab_v15_save`, OR `pab_v12_save` → `pab_v15_save`** (initializing all V15 fields to clean defaults, clamping `hp` to `[1, maxHp]`, and normalizing legacy `art/*.jpeg` logbook entries to `.webp`) and persists immediately.

- **Metadata, difficulty & input:** `version: 15`, `savedAt: number`, `classId: ClassId`, `difficulty: DifficultyId`, `lowestDifficultyUsed: DifficultyId`, `keyboardLayout: KeyboardLayout`, `seenTutorials: TutorialId[]`, `mode: 'FOOT' | 'BOAT'`, `player: { x, y, z, yaw }`, `boat: { x, z, yaw, waterLevel }`, `hp`, `maxHp`, `stamina`, `lanternOn`.
- **Progression & waysides:** `xp`, `rank` (`1..6`), `consumables` (`0..3` per item), `purifiedWaysides: WaysideSiteId[]` (`0..8`), `xpClaimedBounties: BountyId[]`.
- **V15 Foraging, Forging, Sea Events & World Secrets:** `forageMaterials: MaterialInventory`, `essenceYs: number` (`0..99`), `harvestedForageIds: string[]` (`0..28`), `weaponUpgradeTier: 0 | 1 | 2 | 3`, `claimedSeaSalvageIds: SeaSalvageId[]` (`0..6`), `discoveredCoveIds: HiddenCoveId[]` (`0..2`), `seaGuardianCleared: boolean`, `unlockedSecretIds: string[]` (`0..11`).
- **Story, seals & collections:** `menhirActivated`, `wraithsSpawned`, `banishedWraiths`, `bossDefeated`, `arrivedByBoat`, `waterloggedBoat`, `openSeaUnlocked`, `breachCleared`, `barrowCleared`, `penHirCleared`, `yeunElezCleared`, `rochRuzCleared`, `storyWeatherStage`, `bountyBoardRead`, `acceptedBounties`, `hermitMet`, `braspartsBellRung`, `trueEndingArmed`, `inventory`, `relics`, `readSteles`, `discoveredRegions`, `discoveredFastTravel`, `logbook`, `yann`, `dialogueHistory`, `katellDialogueHistory`, `katellMood`.
- **Reset:** Two-click `Réinitialiser` → `Confirmer la suppression` in `SettingsModal` clears **all four** keys (`pab_v15_save`, `pab_v14_save`, `pab_v13_save`, `pab_v12_save`) via `clearSaveAndReset()`.

---

## 5. World Geography & Coordinate Contract (`1,280 × 1,280m`)

- **Bounds:** `x ∈ [-560, 720]`, `z ∈ [-320, 960]` (`16×16` chunks × `80m`).
- **Water Tables:** `WATER_LEVEL = 0.0` (Atlantic Ocean), `CREEK_WATER_LEVEL = 6.75` (*Ruisseau de Ker-Ys*), `YEUN_WATER_LEVEL = 22.0` (*Yeun Elez* peat basin).
- **V10 Core Preservation Box:** `x ∈ [-46, 42]`, `z ∈ [-36, 112]` (`CORE_FEATHER = 24m` ring). All points `z <= 24.0` inside the core remain bit-for-bit identical.
- **9 `WORLD_REGIONS`:** `hamlet` (Hameau de Ker-Ys), `creek` (Pont du Ruisseau), `barrow` (Tumulus des Landes), `cove` (Crique de Crozon), `open_sea` (Passe du Large), `pen_hir` (Pointe de Pen-Hir), `yeun_elez` (Marais du Yeun Elez), `brasparts` (Mont Saint-Michel de Brasparts), `roch_ruz` (Roc'h Ruz & Trévézel).
- **Collections:** `10` `LORE_STELES`, `10` `FAST_TRAVEL_POINTS`, `8` `WAYSIDE_SITES`, `8` synced `TRAIL_POLYLINES`, `10` `SEA_STACKS`, `9` `RELIC_LIST`, **`28` `FORAGE_NODES`**, **`6` `SEA_SALVAGE_NODES`**, **`7` `SEA_HAZARDS`** (4 whirlpools + 3 fog banks), **`2` `HIDDEN_COVES`**, **`1` `SEA_GUARDIAN_BUOY`**, **`11` `WORLD_SECRETS`** (4 spectral caches + 4 fractured cairns + 3 standing-stone puzzles), and `320` static colliders (`COLLIDER_STATS.total === 320`).

---

## 6. Critical Engineering Invariants & Pitfalls (Do Not Regress!)

1. **Tailwind v3 Opacity Steps Only:** Use only valid 5%-step suffixes (`/65`, `/70`, `/75`, `/80`, `/85`, `/90`, `/95`) or bracket syntax (`/[0.82]`).
2. **Self-Hosted Fonts & Decoders Only:** Never add external CDN `<link>` tags or remote WASM/decoder URLs; keep `@fontsource` imports and Three.js bundled `MeshoptDecoder` so runtime makes `0` external requests.
3. **`finistere_masks.png` Alpha Encoding & `flipY`:** Keep mask alpha strictly `>= 128` (`128 + round(cliffWeight * 127)`), `flipY = false`, and `NoColorSpace` on the `DataTexture`.
4. **Async DEM Bootstrap & `boot` Chunk Isolation:** Always await `loadFinistereWorldData()` in `src/main.tsx` before dynamic `import('./App')`, AND keep `finistereDem.ts` + `LoadingScreen.tsx` isolated in the `boot` chunk in `vite.config.ts` so `index-*.js` never statically evaluates `worldColliders.ts` before DEM loads.
5. **Coastal Cove & Creek Preservation:** Keep `if (z <= 24.0) return hCoast;` inside `getV10CoreTerrainHeight` and `creekZ = 73.2 + sin((x + 4.0) * 0.085) * 3.2` synced between `crozonWorld.ts` and `bdMaterials.ts`.
6. **No Head-Spin Bug (`BoneOverlaySlot`):** Never mutate `.rotation.[xyz] +=` on animated `SkinnedMesh` bones after `mixer.update(dt)`. Always use `BoneOverlaySlot` helpers in `src/scene/characterLoader.ts` and keep `WeaponSocket` reads strictly read-only.
7. **Explicit `activeNpc` Branching:** Never assume `activeNpc !== 'katell'` means `'yann'`; always branch explicitly for `'yann'`, `'katell'`, and `'ronan'`.
8. **GitHub Pages `BASE_URL`:** `vite.config.ts` sets `base: './'`. Always load `public/` assets via `${import.meta.env.BASE_URL}...`.
9. **GLSL ES `smoothstep`:** Never write `smoothstep(hi, lo, x)` in shaders. Use strictly ascending edges `(1.0 - smoothstep(lo, hi, x))`.
10. **Single-Source-of-Truth Collision & Geometry:** Static specs in `src/config/worldColliders.ts`, dynamic chunk specs in `src/config/chunkScatter.ts`, zero allocations in `useFrame` & query hot paths, guarded `geo.index ? geo.toNonIndexed() : geo.clone()`, zero floating `SphereGeometry` VFX, `NoColorSpace` on linear PBR maps, `SRGBColorSpace` on `map`/`emissiveMap`, full disposal on unmount.
11. **Blender 4.0 & FluidSynth Contracts:** Heroes/Yann/Katell/Ronan keep exact 24 deform bones + 3 sockets (`LanternSocket`, `WeaponSocket`, `BackWeaponSocket`); heroes face `-Z`, NPCs/enemies/boss face `+Z` (`-Y` in Blender, Yann eyepatch `-X`), all 5 enemy GLBs share exact 6 clips (`Idle`, `Windup`, `Strike`, `Hurt`, `Stagger`, `Death`), `face_*_roughness >= 188`, cavity AO in `COLOR_0`, `image/webp` only (`<= 1024px`). FluidSynth: keep `synth.reverb.width = 0.90`.
12. **Repo Hygiene & QA:** Run `npx tsc --noEmit && npm run build && npm run build:itch` and restore `tsconfig.tsbuildinfo` if modified. Never commit `scripts/__pycache__/`, `/tmp/*`, `.env`, or Node Playwright deps. Verify via Python Playwright (`swiftshader`) with `0` console errors/warnings, `0` pageerrors, `0` failed requests, `0` external requests on both `vite preview` and `vite dev`.

---

## 7. V15 QA Verification Snapshot

- **Build & Packaging (`npx tsc --noEmit && npm run build && npm run build:itch`):** exit `0` (`11.42s`, `1673` modules transformed; `tsconfig.tsbuildinfo` clean).
  - `dist/` total: **`24,246,147` B (`24.25 MB` / `23.12 MiB`)**, `66` files — right on the `~24 MB` target (well within `30–35 MB` budget).
  - Chunking: `index-*.js` `1.95 kB`, `boot-*.js` `8.47 kB`, `game-characters` `35.49 kB`, `App-*.js` `125.35 kB`, `game-battle` `256.68 kB`, `game-ui` `270.12 kB`, `game-world` `278.88 kB`, `game-core` `340.56 kB`, `vendor-r3f` `130.92 kB`, `vendor-react` `171.94 kB`, `vendor-three` `756.37 kB`. Verified `index-*.js` imports **ONLY** `boot`, `vendor-react`, and `vendor-three` (zero static import of `worldColliders.ts`).
  - `/tmp/penn-ar-bed-crozon-v15-itch.zip`: **`17,437,770` B (`17.44 MB` / `16.63 MiB`)**, `66` files, `unzip -t` clean.
- **Static Hygiene & Invariants:**
  - Branch `v15-finistere-vivant`, `main` untouched at `ee3ac0d`.
  - `if (z <= 24.0) return hCoast;` intact (`src/config/crozonWorld.ts:859`); **`COLLIDER_STATS.total === 320`** verified live.
  - `0` inverted GLSL `smoothstep(hi, lo, x)` calls; `0` unguarded `.toNonIndexed()` calls; `0` `SphereGeometry` additions in V15 scene files; `0` non-5%-step Tailwind v3 opacities; `0` external font/CDN/decoder URLs; `BoneOverlaySlot` intact; explicit `activeNpc` (`'yann'`, `'katell'`, `'ronan'`) branching intact; `0` `scripts/__pycache__/`, `0` Node Playwright / `@gltf-transform` deps in `package.json`, `0` `.jpeg` files in `public/art/`.
- **Blender 4.0 Enemy Rig Verification (`scripts/blender_build_enemies_v15.py`, `ALL_OK=True`):**
  - `enemy_hurleur_voile.glb` (`532,220` B / `0.508 MB`, `26` bones incl. `WeaponSocket`, `14,630` tris, `27/27` `COLOR_0`, hover `>= 0.08m`), `enemy_garde_cairn.glb` (`540,028` B / `0.515 MB`, `23` bones incl. `WeaponSocket`, `5,736` tris, `23/23` `COLOR_0`, grounded `>= 0.00m`), `enemy_lame_brume.glb` (`487,956` B / `0.465 MB`, `26` bones incl. `WeaponSocket`, `10,274` tris, `22/22` `COLOR_0`, grounded `>= 0.00m`) — all `13` embedded `image/webp` textures `<= 1024px`, `EXT_meshopt_compression` + `EXT_texture_webp` + `KHR_mesh_quantization`, exact 6 clips (`Idle`, `Windup`, `Strike`, `Hurt`, `Stagger`, `Death`), visually audited across 9 Cycles renders.
- **`vite preview` (`:4173`) Runtime (`1280×720`, SwiftShader):** **`errors=0`, `warnings=0`, `pageerrors=0`, `failed=0`, `external=0`** (verified across full QA suite + final post-badge-bump smoke check).
  - **Fresh boot HTTP payload:** **`8,913,654` B (`8.91 MB` / `8.50 MiB`)** uncompressed across `26` HTTP responses (`< 10 MB` budget). **ONLY `4` core GLBs loaded on boot** (`hero_garde_menhir.glb`, `npc_katell.glb`, `npc_yann.glb`, `prop_breton_boat.glb`); `0` lazy GLBs fetched (including all 3 new V15 enemy GLBs).
  - Self-hosted fonts `['Cinzel', 'Crimson Pro', 'Inter']` loaded; `LoadingScreen` (`Le Finistère Vivant · V15`), `TitleScreen` (`Finistère, XIVe siècle · Le Finistère Vivant` / `Édition V15 · 100% Hors-Ligne`, `1280×720` zero overflow), `ClassSelectScreen`, `Opening Pan` (`Space` skip), and clean `DiegeticHud` (`0` debug buttons, `31px` non-wrapping top bar, `[R] ONDE DE GRANIT • PRÊT` pill) all **PASS**.
  - **Save Auto-Migration & 4-Key Reset:** `pab_v14_save` → `pab_v15_save` and `pab_v13_save` → `pab_v15_save` (incl. `.jpeg` → `.webp` normalization & `hp` clamp) **PASS**; two-click Reset clears all 4 keys (`pab_v15_save`, `pab_v14_save`, `pab_v13_save`, `pab_v12_save`) **PASS**.
- **`vite dev` (`:5173`) Runtime (`1280×720`, SwiftShader):** **`errors=0`, `warnings=0`, `pageerrors=0`, `failed=0`, `external=0`** across `293` requests (all `3` new Blender enemy GLBs verified `200 OK`).
  - **Dynamic 1/2/3-Enemy Combat & Synergies:** 1-enemy solo elite (`Garde-Cairn (Élite)` HP `132`), 2-enemy pair (`Lame-Brume` + `Hurleur du Voile`), 3-enemy crescent pack (`Garde-Cairn` + `Hurleur du Voile` + `Lame-Brume` with pre-linked guard, `Protégé`/`Garde-Cairn` badges, `3 coups · Feinte` bonus, verified `INTERCEPTION !` redirecting single-target damage), and Boss Phase II reinforcement (`<= 55% HP` summons slot-2 `Écho du Glas` `lame_brume`).
  - **Foraging, Sanctuary Brewing & Forging (`+1..+3`):** All 4 regional materials harvested (`28` nodes), Katell & Frère Ronan **Atelier & Brassage** → `SanctuaryCraftModal`, **Repos du Sanctuaire** (`100%` HP + `cidre_ker_ys >= 1`), brewing capped at `3`, weapon forged `+1 → +2 → +3` (`+22 ATK / +26 Break`) with evolving Tier `+3` runic glow on `WeaponSocket`.
  - **Nautical Sea Events & World Map:** `BOAT` salvage claim (`salvage_cove_drift`), hidden cove discovery (`cove_cloches_noyees`), live whirlpool (`seaWhirlpoolStrength: 0.955`, `COURANT SPECTRAL`) & fog bank (`seaFogDensity: 0.509`), `SEA_GUARDIAN_BUOY` 3-enemy encounter restoring `BOAT` mode, and `WorldMapModal` V15 markers & footer (`ÉPAVES`, `CRIQUES`, `SECRETS`).
  - **Overworld `[R]` Spell, Secrets, Standing Stones, Logbook & Settings:** `[R]` reveals `spectral_cache` and shatters `fractured_cairn` with angular shockwave ring; `standing_stones` wrong-order reset & correct `[1, 0, 2]` completion; `LogbookDrawer` (*Besace & Forge*, secrets/coves) and `SettingsModal` V15 summary all **PASS** at `1280×720` zero overflow.
- **Visual Audit (`16` screenshots inspected in `/tmp/pab_v15_qa/`):** All verified crisp, grounded, legible, zero overflow, zero broken geometry.

---

## 8. V16 Roadmap

- **External DAW Regional Music Stems:** Master and register dedicated regional themes (`theme_hamlet.mp3`, `theme_pen_hir.mp3`, `theme_yeun_elez.mp3`, `theme_brasparts.mp3`, `theme_roch_ruz.mp3`) in `public/audio/tracks.json` (`-14 LUFS`, seamless loops) per [`docs/EXTERNAL_ASSETS_SPEC.md`](./EXTERNAL_ASSETS_SPEC.md).
- **Spoken Breton / French Voice Clips:** Record and hook atmospheric character voice barks & key narrative lines into `soundEngine.playVoiceClip(...)` for Yann, Katell, Frère Ronan, and *Le Sonneur Englouti d'Ys*.
- **itch.io Public Release & Human Playtest Pass:** Publish `/tmp/penn-ar-bed-crozon-v15-itch.zip` to itch.io (`1280×720` embed + Fullscreen) and run a full human playtest pass across Section 3 of [`docs/EXTERNAL_ASSETS_SPEC.md`](./EXTERNAL_ASSETS_SPEC.md) (mouse/keyboard + physical Gamepad + combat timing tuning).
