# PENN-AR-BED : LE VOILE D'YS — V14 Developer Handoff Guide

This document gives a fresh conversation or contributor everything needed to start **V14** with zero lost context.

---

## 1. Project Identity & Scope Guardrails

- **Game:** **PENN-AR-BED : LE VOILE D'YS — Crique de Crozon** — a bleak, dark-fantasy 14th-century medieval Finistère open-world RPG in a Franco-Belgian *Bande Dessinée* (cel-shaded / hand-inked / painterly gouache) aesthetic.
  - **Aesthetic standard:** Grim, stormy Breton dark fantasy (granite, pale Armorican quartzite, slate, heather, peat, heavy sea fog). Never bright Zelda palettes; never rigid PS1 mannequins.
- **Active Repository:** `https://github.com/YankiUXO/penn-ar-bed-crozon` (`main` branch, auto-deployed to GitHub Pages via `.github/workflows/deploy-pages.yml`).
- **Live GitHub Pages URL:** `https://yankiuxo.github.io/penn-ar-bed-crozon/`
- **CRITICAL SCOPE BOUNDARY:** Do **NOT** touch the older, separate repository `YankiUXO/penn-ar-bed`.
- **Current Deployed State:** **V13 ("Épreuves du Voile & Pierres Maudites")** deployed on `main`, succeeding V12, V11 (`4f87ab4`), V10 (`ae8b7e3`), and V9 (`2e5844b`).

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
- `src/App.tsx` *(V13)* — Global `Tab` (Logbook), `M` (`KeyM`, World Map), `Escape` (Settings → BountyBoard → WorldMap → Logbook → Dialogue), `Space` (skip Beacon Cutscene), and **`C` (`KeyC`, FOOT mode `useExplorationCidre()`)** bindings; mounts `<WorldMapModal />`, `<BountyBoardModal />`, and routes `activeNpc === 'ronan'` to `<HermitDialogueModal />` (otherwise `<DialoguePanel />`).

### Config (`src/config/`)
- `src/config/finistereDem.ts` — Pure loader/sampler for `public/world/finistere_dem.bin` & `finistere_masks.png` via `${BASE_URL}world/...` (`flipY = false`, `NoColorSpace`). Duplicated bounds constants avoid circular deps with `crozonWorld.ts` *(unchanged from V11)*.
- `src/config/crozonWorld.ts` *(V13)* — `1,280 × 1,280m` Finistère contract (`x ∈ [-560, 720]`, `z ∈ [-320, 960]`, `16×16` chunks × `80m`), water tables (`WATER_LEVEL = 0.0`, `CREEK_WATER_LEVEL = 6.75`, `YEUN_WATER_LEVEL = 22.0`), V10 inner core preservation box (`z <= 24.0` bit-for-bit intact), `WORLD_REGIONS` (**9**), `LORE_STELES` (**10**), `PIERS` (**4**), `BRIDGES` (`creek_bridge`), `CAUSEWAYS` (**3**), `DISCOVERABLE_CALVAIRES` (**4**), `FAST_TRAVEL_POINTS` (**10**), `TRAIL_POLYLINES` (**8** synced to DEM), `SEA_STACKS` (**10**). V13 appends **`WAYSIDE_SITES` (8 sites: 4 `pierre_maudite` + 4 `petit_dolmen`, `ringRadius: 5.0`, `xpReward`, `enemies`, `dropConsumables`, `afflictionId`)**, `WaysideSiteId`, `WaysideSiteKind`, `EnemyArchetypeId` (`+= 'hurleur_voile' | 'garde_cairn' | 'lame_brume'`), and `getWaysideSiteById`.
- `src/config/chunkScatter.ts` *(V13)* — Deterministic per-chunk (`80×80m`) pure-TS scatter generator (zero Three.js runtime deps, LRU cache `64` entries) outputting props + **1:1 `DynamicColliderSpec[]`**. Appends `[ws.x, ws.z, 8.5]` exclusions for all 8 `WAYSIDE_SITES`.
- `src/config/worldColliders.ts` *(V13)* — Single-source-of-truth pure module shared by rendering & physics:
  - **`COLLIDER_STATS`: `320` static colliders** (V12's `312` + `8` new V13 megalith circle colliders `wayside_${site.id}`, `r = 1.45m` for `petit_dolmen` / `0.95m` for `pierre_maudite`, `blocksCamera: true`, plus `6.5m` random boulder clearing around wayside sites/`ws_crozon_moor`).
  - Exports `TAVERN_BOUNTY_BOARD_LOCAL` / `_WORLD`, `BRASPARTS_HERMIT_LOCAL` / `_WORLD`, and `BRASPARTS_BELL_PULL_LOCAL` / `_WORLD`.
  - Dynamic chunk collider pool (`registerChunkColliders` / `unregisterChunkColliders`), static `4m` spatial hash grid, zero-alloc `resolvePlayerMovement` (`PLAYER_RADIUS = 0.42m`), `resolveCameraSpringArm`, `isInsideTavern`, `isInsideChapel`, `isInsideBraspartsChapel`, `isInsideV10Core`.
- `src/config/consumables.ts` *(NEW, V13)* — Exports `ConsumableId` (`'cidre_ker_ys' | 'baume_tourbe' | 'huile_lanterne' | 'sel_iroise'`), `ConsumableInventory`, `CONSUMABLE_MAX_CARRY = 3`, `LANTERN_HEAL_MAX_CHARGES = 2`, `BASE_CONSUMABLE_STOCK = { cidre_ker_ys: 2, baume_tourbe: 1, huile_lanterne: 1, sel_iroise: 1 }`, `CONSUMABLES_CATALOG`, `CONSUMABLE_LIST`, `createBaseConsumables`, `restockConsumablesToBase`, `addConsumable`, `sanitizeConsumables`.
- `src/config/progression.ts` *(NEW, V13)* — Exports `MAX_RANK = 6`, `RANK_XP_THRESHOLDS = [0, 90, 210, 360, 540, 750]`, `XP_REWARDS`, `RankProgressInfo`, `computeRankFromXp`, `getRankHpMultiplier` (`+8%/rank`), `getRankAtkMultiplier` (`+6%/rank`), `getRankProgress`, `ClassMasteryDef`, and **`CLASS_MASTERIES`** (4 Rank-5 class masteries: *Cœur de Menhir*, *Souffle du Suroît*, *Cantique du Sanctuaire*, *Faucheur de l'Annwn*).
- `src/config/relics.ts` *(V13)* — **9 *Relics d'Ys*** (`RELIC_LIST`, length `9`, including `echo_saint_michel` `+15%` max HP / `+25%` skill damage) plus **`AfflictionId`, `AfflictionDef`, `AFFLICTIONS_CATALOG`** (`brulure_sel`, `froid_marais`, `carapace_quartz`, `voile_airain`) with relic & consumable counter synergies (`compas_amers` `+18%` battle QTE widening, `echo_saint_michel` Boss P2 *Voile d'Airain* shatter).
- `src/config/bounties.ts` *(V12)* — `BountyId`, `BountyStatus`, `BOUNTIES_CATALOG`, `BOUNTY_LIST`, `countFinistereSeals`, `getBountyStatus`.
- `src/config/hermitDialogue.ts` *(V12)* — Zero-LLM branching dialogue tree for Frère Ronan.
- `src/config/classes.ts` *(V13)* — 4 playable Breton classes (*Garde-Menhir*, *Passeur d'Écume*, *Barde-Tisseur*, *Ombrier du Yeun*). Extends `battleSkills` to 3-tuple with `unlockRank?: number` and 4 Rank-3 skills: `seisme-alignements`, `vague-iroise`, `requiem-ys`, `moisson-seuil`.

### State, Persistence & Local AI (`src/state/`, `src/ai/`)
- `src/state/saveSystem.ts` *(V13)* — `localStorage` persistence under **`SAVE_KEY = 'pab_v13_save'`** (`SAVE_VERSION = 13`) with seamless auto-migration from **`LEGACY_V12_SAVE_KEY = 'pab_v12_save'`**. Exports `SaveDataV13`, `SaveSummary` (with `rank`, `xp`, `purifiedWaysidesCount`), `computeEffectiveMaxHp(classId, relics, rank = 1)`, `saveExpeditionToStorage`, `loadSavedExpedition`, `getSaveSummary`, `clearSavedExpedition` (clears both keys), `formatSaveTimestamp`.
- `src/state/gameStore.ts` *(V13)* — Adds `wayside` encounter & staging (`site.x + cos*5.2`, `site.z - sin*5.2`), `'consumable'` cinematic kind, `WaysideSiteId` prompts, enemy `archetypeId`/`armorKind`/`armorActive`, `BattleState` V13 fields (`waysideSiteId`, `encounterTier`, `lanternHealChargesLeft`, `playerAfflictions`, `lanternOilBoostTurns`, `lastVictoryRewards`), telegraph V13 fields (`feintBeat`, `feintStutterActive`, `strikeFlashActive`, `tierLabel`), `runtimeState.waysideAmbushGraceTimer` (`3.0s`), `xp`, `rank`, `consumables`, `purifiedWaysides`, `xpClaimedBounties`, `activeRankUpBanner`. Persistent HP carry-through (no auto-full-heal on combat entry/victory), sharp tier scaling, first-clear XP/drops/bounties (`+20 XP` steles/Brasparts/bounties), nearest-sanctuary defeat respawn (`75% PV`, full stamina, base restock, zero XP/relic loss), `startWaysideBattle`, `grantXp`, `useExplorationCidre`, `consumeBattleItem`, `restAtSanctuary` (delegated by Katell/Tavern/Frère Ronan; `fastTravelTo` stays non-healing/non-restocking).
- `src/state/eventBus.ts` *(V13)* — Adds `'RANK_UP'`, `'CONSUMABLE_USED'`, and `'WAYSIDE_PURIFIED'` alongside V12/V10 events.
- `src/ai/yannMemory.ts`, `src/ai/katellMemory.ts`, `src/ai/llmBridge.ts` *(unchanged from V12)*.

### Engines (`src/engine/`)
- `src/engine/tps/useTpsController.ts` *(V13)* — Decays `waysideAmbushGraceTimer`, triggers `< 5.0m` ambush on unpurified `WAYSIDE_SITES` (skirting outside `5.0m` shows opt-in `[E]` prompt without ambush; purified sites allow opt-in replay without XP), updates Tavern Hearth & Katell prompt sublabels (`Vitalité & provisions`).
- `src/engine/nautical/useBoatController.ts` *(unchanged from V12)*.
- `src/engine/battle/battleController.ts` *(V13)* — Adds `HURLEUR_INTENTS`, `GARDE_CAIRN_INTENTS`, `LAME_BRUME_INTENTS` + `beatTempos` feint stutter (`progress = 0.45`, `0.34s` pause, `1.22×` snap + `playFeintStutterCue` / `strikeFlashActive` / `playStrikeImpactCue`). Per-tier defense timing & micro-slowmo (`wayside` ~200ms parry / ~360ms dodge, `shrine` ~145ms / ~260ms, `boss` P1/P2 ~120ms / ~215ms) + tightened Attack QTE (`0.115` / `0.095` / `0.092` tolerance, `compas_amers` `+18%`, `huile_lanterne` `+22%`, `froid_marais` `-10%`). Enforces Rank ATK/Break scaling, Rank-3 gating & all 4 Rank-3 skills, all 4 Rank-5 masteries, regional afflictions (`brulure_sel` DoT/weakened guard, `froid_marais` `-1` Élan regen, `carapace_quartz` `-45%` DR), Boss P2 `voile_airain` (`-40%` DR, halved with 4+ relics, shattered +`65` Break with `echo_saint_michel`), Lanterne d'Ys `2`-charge cap, `chooseConsumable(id)` (`1.15s` cinematic), and non-mutating `lastVictoryRewards` preview in `enterVictory()`.
- `src/engine/battle/useBattleCamera.ts` *(V13)* — Adds `'seisme-alignements'`, `'vague-iroise'`, `'requiem-ys'` to `isRangedOrAoeSkill`, frames `'consumable'` (`sel_iroise` targets enemy).
- `src/engine/audio/soundEngine.ts` *(V13)* — Adds `playFeintStutterCue()`, `playStrikeImpactCue(isCrimson)`, `playConsumableUse(id)`, `playRankUpFanfare()`, `playWaysidePurified()` and binds `RANK_UP`, `CONSUMABLE_USED`, `WAYSIDE_PURIFIED`.
- `src/engine/shaders/bdMaterials.ts`, `src/engine/shaders/BdPostProcess.tsx`, `src/engine/audio/musicEngine.ts`.

### 3D Scene (`src/scene/`)
- `src/scene/characterLoader.ts` *(unchanged from V12)*.
- `src/scene/WraithEntities.tsx` *(V13)* — Adds 8 distance-culled (`> 95m`, `FOOT`-only) unpurified wayside `OverworldGuardians`, `BattleWraithRig` archetype visuals (`hurleur_voile`, `garde_cairn`, `lame_brume` reusing existing GLBs with distinct tints/emissives/scales), and amber `0xf59e0b` pulsing telegraph halo/lightning during `feintStutterActive`.
- `src/scene/HermitNpc.tsx`, `src/scene/GameCanvas.tsx`, `src/scene/PlayerRig.tsx`, `src/scene/YannNpc.tsx` *(unchanged from V12)*.
- `src/scene/CrozonCountryside.tsx` *(V13)* — Adds `ws_crozon_moor` flora exclusion and `<WaysideCursedSites>` rendering 4 tapered `pierre_maudite` runestones + 4 mossy trilithon `petit_dolmen` monuments with inked outlines, terrain-hugging `5m` cursed violet-cyan GLSL rings (switching to calm moss-gold base glow when purified), `> 110m` culling, guarded `.toNonIndexed()`, and full disposal.
- `src/scene/FinistereLandmarks.tsx`, `src/scene/BretonWildlife.tsx` *(unchanged from V12)*.
- `src/scene/BattleVfxStage.tsx` *(V13)* — **Fixed all 6 pre-existing inverted GLSL `smoothstep(hi, lo, x)` calls** (old L870/L877/L924/L967/L969/L1010 → strictly ascending `1.0 - smoothstep(lo, hi, x)`). Added `consumable` aura burst (`sel_iroise` target sparks) and pre-allocated zero-GC full-disposal bespoke VFX for all 4 Rank-3 skills (`seisme-alignements`, `vague-iroise`, `requiem-ys`, `moisson-seuil`), fixing 4 `yaw` → `stageYaw` references during QA.
- `src/scene/FinistereTerrain.tsx`, `src/scene/FinistereScatter.tsx`, `src/scene/CrozonCove.tsx` *(unchanged from V11)*.
- `src/scene/CrozonFloraAndRocks.tsx`, `src/scene/TavernPatrons.tsx`, `src/scene/BoatEntity.tsx`, `src/scene/KatellNpc.tsx`, `src/scene/characterMeshes.ts`, `src/scene/characterTextures.ts`.

### UI (`src/ui/`)
- `src/ui/BattleHud.tsx` *(V13)* — Regional affliction/armor badges w/ relic counter highlights (`voile_airain` 4+ relic attenuation), `Huile de Lanterne` boost pill, telegraph `tierLabel` + amber `FEINTE · RETARD` badge/45% tick + `strikeFlashActive` border flash, compact 5-command menu (`1–5`) w/ Lanterne `2/2` charges, 3-skill submenu (Rank-3 lock / `3/Z` hotkey + Rank-5 mastery badge), Provisions submenu (`1–4`, `x/3`), Victory rewards & Defeat respawn banners, Rank-Up toast (`top-[228px]` w/ non-redundant eyebrow), untruncated relic chips (`whitespace-nowrap`).
- `src/ui/DiegeticHud.tsx` *(V13)* — `Rang X` badge + XP bar, `[C] Cidre` quick-use button, Rank-Up banner, 8 `WAYSIDE_SITES` minimap markers, `C` controls hint, and single-line `flex-nowrap` / `whitespace-nowrap` top-right action bar (`31px` height across `Boss`, `Défier le Voile`, `Carte`, `Carnet`).
- `src/ui/LogbookDrawer.tsx` *(V13)* — Adds `Rang, XP & Maîtrise` card (`Rang X / 6`, XP bar, `Pierres & Dolmens: X/8`, Rank-3/Rank-5 unlock status) and `Besace de Provisions` card (`x/3`, `Boire` button on `cidre_ker_ys`).
- `src/ui/WorldMapModal.tsx` *(V13)* — Plots all 8 `WAYSIDE_SITES` markers (violet-cyan cursed / moss-gold purified + hover tooltips + legend) and adds `Rang X` / `Pierres X/8` header pills.
- `src/ui/ClassSelectScreen.tsx` *(V13)* — Compact R3/R5 strip in class card and saved `Rang X` / `Pierres X/8` badges inside Resume card (exact `720px` fit, zero overflow at `1280×720`).
- `src/ui/SettingsModal.tsx` *(V13)* — Displays `Rang X` & `Pierres X/8` in Save summary + `C` / `1–5` controls reference; keeps manual `Sauvegarder` and two-click `Réinitialiser` → `Confirmer la suppression`.
- `src/ui/HermitDialogueModal.tsx` & `src/ui/DialoguePanel.tsx` *(V13)* — Frère Ronan wired to `blessFromHermitRonan()` (`Soin complet & Provisions`); Katell heal label updated (`100% PV & Provisions`).
- `src/ui/BountyBoardModal.tsx`, `src/ui/VictoryOverlay.tsx`, `src/ui/SangFroidQte.tsx`, `src/ui/MenhirQteOverlay.tsx` *(unchanged from V12)*.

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

## 4. `pab_v13_save` Persistence Schema (`SAVE_VERSION = 13`)

Stored in `window.localStorage['pab_v13_save']` via `src/state/saveSystem.ts` (strictly validated on load; invalid payloads return `null`). If `pab_v13_save` is absent, **`loadSavedExpedition()` automatically migrates `pab_v12_save` → `pab_v13_save`** (`rank: 1`, `xp: 0`, `hp` clamped to `[1, maxHp]`, `createBaseConsumables()`, `purifiedWaysides: []`, `xpClaimedBounties: []`) and persists the migrated payload immediately.

- **Metadata & player:** `version: 13`, `savedAt: number` (epoch ms), `classId: ClassId`, `mode: 'FOOT' | 'BOAT'`, `player: { x, y, z, yaw }`, `boat: { x, z, yaw, waterLevel }`, `hp`, `maxHp` (`computeEffectiveMaxHp(classId, relics, rank)`), `stamina`, `lanternOn`.
- **V13 progression & waysides:** `xp: number`, `rank: number` (`1..6`), `consumables: ConsumableInventory` (`0..3` per item), `purifiedWaysides: WaysideSiteId[]` (`0..8`), `xpClaimedBounties: BountyId[]`.
- **Story & seals:** `menhirActivated`, `wraithsSpawned`, `banishedWraiths`, `bossDefeated`, `arrivedByBoat`, `waterloggedBoat`, `openSeaUnlocked`, `breachCleared`, `barrowCleared`, `penHirCleared`, `yeunElezCleared`, `rochRuzCleared`, `storyWeatherStage`, `bountyBoardRead`, `acceptedBounties`, `hermitMet`, `braspartsBellRung`, `trueEndingArmed`.
- **Collections & NPC memory:** `inventory: string[]`, `relics: RelicId[]`, `readSteles: LoreSteleId[]`, `discoveredRegions: WorldRegionId[]`, `discoveredFastTravel: FastTravelId[]`, `logbook: LogbookEntry[]`, `yann: YannState`, `dialogueHistory: DialogueMessage[]`, `katellDialogueHistory: DialogueMessage[]`, `katellMood: 'warm' | 'ominous'`.
- **Save triggers:** Automatic on story/progression milestones, wayside purification, defeat respawn, sanctuary restock, `openDialogueWithHermit`, throttled movement saves (`8.0s`), plus manual `Sauvegarder` in Settings. `resetSlice()` preserves saved storage; only two-click `Réinitialiser` → `Confirmer la suppression` removes **both** `pab_v13_save` and `pab_v12_save` via `clearSaveAndReset()`.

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

## 7. V13 QA Verification Snapshot

- **`npx tsc --noEmit && npm run build`:** exit `0` (`12.82s`, `1658` modules transformed; `dist/` rebuilt cleanly; `tsconfig.tsbuildinfo` restored).
- **Asset Budget (`~0 B` added binary assets):** Zero changes to `public/world/*` (`1,423,140` B), `public/models/*` (`38,244,104` B), `public/audio/*` (`3,666,497` B), `public/art/*` (`15,880,799` B). Bundled fonts unchanged (`10` `.woff2` + `10` `.woff` = `422,840` B).
- **Static Hygiene & Invariants:** Zero changes to `public/*`, `src/config/finistereDem.ts`, `src/scene/FinistereTerrain.tsx`, `src/main.tsx`, `package.json`, `package-lock.json`. `if (z <= 24.0) return hCoast;` intact in `src/config/crozonWorld.ts`; **`COLLIDER_STATS.total === 320`**, `WAYSIDE_SITES.length === 8`. Zero `scripts/__pycache__/`, `0` inverted GLSL `smoothstep` calls across `BattleVfxStage.tsx`/`CrozonCountryside.tsx`/`WraithEntities.tsx` (all 6 pre-existing calls fixed), `0` non-5%-step Tailwind opacity modifiers (incl. bracket syntax), `0` unguarded `.toNonIndexed()`, `0` external font/asset URLs.
- **`vite preview` (`:4173`) Runtime:** Clean zero-reload pass (`290` reqs) — **`errors=0`, `warnings=0`, `pageerrors=0`, `failed=0`, `external=0`**. Fonts `['Cinzel', 'Crimson Pro', 'Inter']` loaded (`Œ` verified in `CHŒUR`). `pab_v12_save` → `pab_v13_save` auto-migration (`version: 13`, `rank: 1`, `xp: 0`, `hp` clamped `999 → 140`, base consumables, empty `purifiedWaysides`/`xpClaimedBounties`), `ClassSelectScreen` Resume card (`scrollHeight: 720 / clientHeight: 720`, zero overflow), topbar single-line heights (`31px` all 4 buttons), manual `Sauvegarder`, and two-click `Réinitialiser` → `Confirmer la suppression` (clears both keys) all PASS.
- **`vite dev` (`:5173`) Runtime:** Combat Part 2 (`361` reqs) & final VFX/UI pass (`361` reqs) — **`errors=0`, `warnings=0`, `pageerrors=0`, `failed=0`, `external=0`**. (Early reload-induced `net::ERR_ABORTED` on aborted Vite dev requests eliminated by removing unnecessary reloads.)
- **Gameplay & Visual Audit (24/24 screenshots inspected in `/tmp/pab_v13_qa_shots/`):**
  - *Wayside sites:* `ws_crozon_moor` skirting at `6.0m` shows `[E]` prompt with NO ambush; `3.5m` triggers rune-ring ambush (`lame_brume`, `hurleur_voile`). Purified `ws_penhir_west_road` shows calm moss-gold base ring, no guardian, no ambush at `4.0m`, opt-in `[E]` replay prompt.
  - *Timing, feints & archetypes:* `garde_cairn` (`carapace_quartz` active) feint stutter freezes cleanly at `progress: 0.45` with amber 3D telegraph halo/lightning AND HUD `FEINTE · RETARD` badge (`ÉPREUVE · CAIRN`, `parrySpan: 0.1838`, `dodgeSpan: 0.263`).
  - *Regional afflictions & Boss P2:* `pen_hir` (`brulure_sel` mitigated by `tourbe_yeun`), `yeun_elez` (`froid_marais` mitigated by `torc_tumulus`, QTE `tol: 0.095`), `roch_ruz` (both `carapace_quartz` mitigated by `ecaille_pen_hir`), Boss P2 `voile_airain` attenuated w/ 4 relics (`118/340` HP) and shattered (`armorActive: false`, `breakGauge: 80`) w/ `echo_saint_michel`.
  - *Consumables, progression & sanctuaries:* Lanterne d'Ys charge cap `2 → 1 → 0`; persistent HP (`62/140` after victory, no auto-heal); `[5]` Provisions submenu & battle Cidre (`2 → 1`); exploration `[C]` Cidre (`62 → 125` HP); Logbook `Rang, XP & Maîtrise` (`Rang 5/6`, `600/750 XP`, `Cœur de Menhir`) & `Besace de Provisions` (`Boire` button); `grantXp` Rank 1→2 (`maxHp 140 → 151`, banner); Victory rewards banner (`+45 XP`, `Rang 1 → Rang 2`, drops, `151/151` conserved); Calvaire Fast Travel non-healing/non-restocking (`50 HP`, `0` cidre); Katell/Tavern/Frère Ronan sanctuary restock (`140/140`, base `{2,1,1,1}`); Defeat respawn (`75%` = `105/140`, base `{2,1,1,1}`, zero XP/relic loss).
  - *Bespoke Rank-3 VFX:* All 4 (`seisme-alignements`, `vague-iroise`, `requiem-ys`, `moisson-seuil`) inspected at `PLAYER_ANIM` peak with crisp WebGL rendering and zero errors.
  - *World Map:* `8/8` purple wayside dots verified by pixel clustering (`2/8` moss-gold when purified + `PIERRES 2/8` header pill).
- **4 Build/UI Bugs Caught & Fixed During V13 QA:**
  1. `src/scene/BattleVfxStage.tsx` (L3620, L3728, L3888, L3893): fixed 4 TS2304 `yaw` → `stageYaw` references.
  2. `src/ui/DiegeticHud.tsx` (L1121–L1183): added `flex-nowrap` / `whitespace-nowrap shrink-0` so `Défier le Voile` no longer wraps onto 3 lines (uniform `31px` button row).
  3. `src/ui/BattleHud.tsx` (L573–L595): shifted non-VICTORY/DEFEAT Rank-Up banner from `top-[194px]` → `top-[228px]` (clears target hint & Boss P2 card) and removed redundant `"RANG X ATTEINT"` eyebrow duplication.
  4. `src/ui/BattleHud.tsx` (L1445–L1464): widened relic chip wrapper to `max-w-[460px]` and replaced `truncate max-w-[130px]` with `whitespace-nowrap` so `Médaillon de Sainte-Marine` renders untruncated.

---

## 8. V14 Roadmap

- **Deferred Audio & Narrative Polish:**
  - **Full Breton Voice Acting:** Spoken Breton/French dialogue lines and atmospheric chants for Yann, Katell, Frère Ronan, and *Le Sonneur Englouti d'Ys*.
  - **New FluidSynth Regional Music Tracks:** Dedicated themes for Pointe de Pen-Hir, Marais du Yeun Elez, Mont Saint-Michel de Brasparts, and Roc'h Ruz.
- **Deferred 3D Content:**
  - **New Blender Enemy GLBs:** Dedicated sculpted rigs for `hurleur_voile`, `garde_cairn`, and `lame_brume` (currently reusing `enemy_spectre_voile` / `enemy_ombre_ys` with distinct tints/scales/emissives).
