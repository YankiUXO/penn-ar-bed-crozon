# PENN-AR-BED : LE VOILE D'YS — V12 Developer Handoff Guide

This document gives a fresh conversation or contributor everything needed to start **V12** with zero lost context.

---

## 1. Project Identity & Scope Guardrails

- **Game:** **PENN-AR-BED : LE VOILE D'YS — Crique de Crozon** — a bleak, dark-fantasy 14th-century medieval Finistère open-world RPG in a Franco-Belgian *Bande Dessinée* (cel-shaded / hand-inked / painterly gouache) aesthetic.
  - **Aesthetic standard:** Grim, stormy Breton dark fantasy (granite, pale Armorican quartzite, slate, heather, peat, heavy sea fog). Never bright Zelda palettes; never rigid PS1 mannequins.
- **Active Repository:** `https://github.com/YankiUXO/penn-ar-bed-crozon` (`main` branch, auto-deployed to GitHub Pages via `.github/workflows/deploy-pages.yml`).
- **Live GitHub Pages URL:** `https://yankiuxo.github.io/penn-ar-bed-crozon/`
- **CRITICAL SCOPE BOUNDARY:** Do **NOT** touch the older, separate repository `YankiUXO/penn-ar-bed`.
- **Current Deployed State:** **V11 (Topographic Finistère Open World Expansion)** deployed on `main`, succeeding V10 (`ae8b7e3`) and V9 (`2e5844b`).
- **Explicitly Deferred to V12:** Blender 4.0 rigged enemies and boss (`src/scene/WraithEntities.tsx` still uses procedural meshes for *Spectre du Voile*, *Ombre d'Ys*, and *Le Sonneur Englouti d'Ys*).

---

## 2. Tech Stack, Commands & Optional Fresh-VM Tooling

- **Stack:** Vite 6 + React 18 + TypeScript 5.7 + Three.js 0.170 / React Three Fiber 8 (`@react-three/drei`) + Zustand 5 + Tailwind CSS 3.4.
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
- **Optional Blender / Audio VM tooling** (only needed if V12 edits `.glb` models or FluidSynth `.mp3` tracks — prebuilt assets are already committed in `public/`):
  ```bash
  sudo apt-get update && sudo apt-get install -y blender python3-numpy python3-pil fluidsynth fluid-soundfont-gm ffmpeg
  python3 scripts/generate_char_textures.py   # 74 1024px PBR PNGs into /tmp/pab_char_pbr_textures/
  blender -b --python scripts/blender_build_characters.py -- --render-preview
  blender -b --python scripts/blender_build_katell.py -- --render-preview
  blender -b --python scripts/blender_build_boat.py -- --render-preview
  blender -b --python scripts/blender_build_villagers.py -- --render-preview
  ```
  - Reference VM versions: Blender `4.0.2`, Node `22.23.5`, npm `12.2.2`, FluidSynth `2.3.4`, FFmpeg `6.1.1`, SoundFont `/usr/share/sounds/sf2/FluidR3_GM.sf2`.
  - Parallel Blender cache dirs: `/tmp/pab_char_pbr_opt_heroes`, `/tmp/pab_char_pbr_opt_katell`, `/tmp/pab_boat_pbr_opt`, `/tmp/pab_villagers_pbr_opt`.
  - Headless browser QA: Python Playwright + Chromium (`/opt/pyenv/shims/python3` with `playwright`). Do **not** install Node Playwright into `package.json`.

---

## 3. Architecture & File Map

### Bootstrap & Root
- `src/main.tsx` — **Async bootstrap**: awaits `loadFinistereWorldData()` before dynamic `import('./App')` so `worldColliders.ts` and all static scene placements always sample real baked DEM heights on first import (falls back cleanly to V10 core if fetch fails).
- `src/App.tsx` — Global `Tab` (Logbook), **`M` (`KeyM`, World Map)**, `Escape` (Settings → WorldMap → Logbook → Dialogue), and `Space` (skip Beacon Cutscene) bindings; mounts `<WorldMapModal />`.

### Config (`src/config/`)
- `src/config/finistereDem.ts` — Pure loader/sampler for `public/world/finistere_dem.bin` & `finistere_masks.png` via `${BASE_URL}world/...` (`loadFinistereWorldData`, `isDemLoaded`, zero-alloc bilinear `sampleDemHeight` & `sampleWorldMasks`, `DataTexture` helper with `flipY = false` and `NoColorSpace`). Duplicated bounds constants avoid circular deps with `crozonWorld.ts`.
- `src/config/crozonWorld.ts` — `1,280 × 1,280m` Finistère contract (`x ∈ [-560, 720]`, `z ∈ [-320, 960]`, `16×16` chunks × `80m`), water tables (`WATER_LEVEL = 0.0`, `CREEK_WATER_LEVEL = 6.75`, `YEUN_WATER_LEVEL = 22.0`), V10 inner core preservation (`CORE_MIN_X = -46`, `CORE_MAX_X = 42`, `CORE_MIN_Z = -36`, `CORE_MAX_Z = 112`, `CORE_FEATHER = 24.0`, `z <= 24.0` bit-for-bit identical, X-gated `creekZ` taper), `WORLD_REGIONS` (**9**), `LORE_STELES` (**10**), `PIERS` (**4**: `boarding`, `chapel`, `penhir`, `anse_est`), `BRIDGES` (`creek_bridge`), `CAUSEWAYS` (**3**: `yeun_west`, `yeun_north`, `yeun_east`), `DISCOVERABLE_CALVAIRES` (**4**), `FAST_TRAVEL_POINTS` (**10**), `TRAIL_POLYLINES` (**8** synced to DEM), `SEA_STACKS` (**10**: indices `0..5` Crozon Cove + `6..9` Tas de Pois), `isInsideYeunBasin`, `getCoastProximity(x, z)` (backward-compat with `(z)`).
- `src/config/chunkScatter.ts` — Deterministic per-chunk (`80×80m`) pure-TS scatter generator (zero Three.js runtime deps, LRU cache capped at `64` entries). Excludes V10 core (`pad=4`), causeways (`pad=4`), piers/bridges (`pad=8`), landmarks & steles; outputs oaks, pines, granite tors, pale-quartzite tors, ruin walls, flora tufts, and **1:1 `DynamicColliderSpec[]`** (never flora tufts).
- `src/config/worldColliders.ts` — **Single-source-of-truth** pure module shared by rendering AND physics:
  - **`COLLIDER_STATS`: `310` static colliders** (`trees: 25`, `inlandBoulders: 85`, `coastalBoulders: 101`, `muretSegments: 16` across `7` runs, `megaliths: 52`, `props: 26`, `parapets: 5`), adding V11 Brasparts 5-wall hollow chapel + altar, Pen-Hir memorial cross + cliff parapets, Roc'h Ruz cairn + watch-walls, Youdig 6 standing-stone ring pillars, 4 discoverable Calvaires, and 5 new lore steles.
  - **Dynamic chunk collider pool** (`registerChunkColliders` / `unregisterChunkColliders`, slot reuse & eviction on chunk unload, zero-alloc on queries). QA Round 2 pool sizes across teleports: hamlet `301`, cove `233`, pen_hir `140`, tas `72`, yeun `236`, brasparts `337`, roch_ruz `315`.
  - Static `4m` spatial hash grid + zero-alloc `resolvePlayerMovement` (`PLAYER_RADIUS = 0.42m`, sub-step `<= 0.25m`, 3-iteration MTV depenetration + tangential sliding) + `resolveCameraSpringArm`.
  - Tavern anchors (`COTTAGE_WEST`, `isInsideTavern`), chapel anchors (`isInsideChapel`, `isInsideBraspartsChapel`, `isInsideV10Core`).
- `src/config/relics.ts` — **8 *Relics d'Ys*** (`RELIC_LIST`):
  - `torc_tumulus`: `+1` starting Élan (PA) in every battle.
  - `eclat_menhir`: Breaking an enemy releases a seismic wave dealing `28` damage to all foes.
  - `goutte_annwn`: Each Perfect Dodge grants `+1` bonus Élan (PA).
  - `medaillon_sainte_marine`: Counter-Attack after Perfect Parry heals `+15%` max HP.
  - `compas_amers`: `+25%` wider boat rowing & Sang-Froid QTE sweet spots.
  - **`ecaille_pen_hir`** *(V11)*: `+18%` Break gauge damage against all enemies (applied in `battleController.ts` on normal/skill hits & counters).
  - **`tourbe_yeun`** *(V11)*: Grants `24` spectral Shield at the start of every battle.
  - **`quartz_roch_ruz`** *(V11)*: `+20%` damage on every Perfect QTE crit hit.
- `src/config/classes.ts` — 4 playable Breton classes (*Garde-Menhir*, *Passeur d'Écume*, *Barde-Tisseur*, *Ombrier du Yeun*).

### State & Events (`src/state/`)
- `src/state/gameStore.ts` — Zustand store + mutable `runtimeState`: adds `worldMapOpen`, `discoveredFastTravel` (initial `['hamlet_signpost', 'pier_boarding']`), `yeunElezCleared`, regional shrines (`shrine_pen_hir`, `shrine_yeun_elez`, `shrine_roch_ruz`), `fastTravelTo(id)`, `toggleWorldMap(open?)`, `discoverFastTravel(id)`, `startBattle(arg: boolean | BattleEncounterKind)`.
- `src/state/eventBus.ts` — Expands `BOAT_DOCKED.pier` to `PierId`; adds `CALVAIRE_DISCOVERED` and `FAST_TRAVEL` events.

### Engines (`src/engine/`)
- `src/engine/tps/useTpsController.ts` — Exploration controller wired to static + pooled dynamic colliders, 4-pier boat boarding (`4.5m`–`4.8m` dock reach), auto-discovery of `pier_penhir` / `pier_anse_est` (`< 14m`) and 4 Calvaires (`[E] ... — Carte du Monde`), Tavern camera pull-in & prompts, regional battle encounters (`pen_hir`, `yeun_elez`, `roch_ruz`).
- `src/engine/nautical/useBoatController.ts` — 4-pier docking (`9.0m` radius: `boarding`, `chapel`, `penhir`, `anse_est`), coastal auto-discovery (`pier_penhir` `< 28m`, `brasparts` `< 45m`, `pier_anse_est` `< 28m`), and **localized `openSeaGate` victory check** at `(-2, -42)` so sailing freely along Pen-Hir / Anse Est coastlines stays in `BOAT` mode when `openSeaUnlocked = true`.
- `src/engine/battle/battleController.ts` — Reactive turn-based combat updated with `ecaille_pen_hir` (`1.18×` break gain), `quartz_roch_ruz` (`1.2×` crit hit dmg), and `tourbe_yeun` (`24` starting shield).
- `src/engine/audio/soundEngine.ts` — Adds `bogGain` (eerie hushed Yeun Elez peat-bog low drone & distant sigh) and `insideShelter` dampening alongside V10 `rainBus`, hearth proximity, and scheduled crow/seagull calls.
- `src/engine/shaders/bdMaterials.ts` — 5-biome painterly terrain shader driven by `finistere_masks.png` (`R` biome, `G` trail, `B` Yeun bog, `A` cliff >= 128; softened cliff crosshatching), **`createYeunBogWaterShaderMaterial()`** for the `22.0m` dark peat basin, updated **`createBretonSeaShaderMaterial`** with **`uSeaStacks[10]`** (includes Tas de Pois foam collars and broken-up open-ocean wave rhythm), creek shader, toon/ink/masonry/wood/sky shaders.
- `src/engine/shaders/BdPostProcess.tsx`, `src/engine/battle/useBattleCamera.ts`, `src/engine/audio/musicEngine.ts`.

### 3D Scene (`src/scene/`)
- `src/scene/GameCanvas.tsx` — R3F `<Canvas>` camera updated to `near: 0.35, far: 1600` for open-world vistas without Z-fighting.
- `src/scene/FinistereTerrain.tsx` — `16×16` chunked LOD terrain (`80m` chunks, `LOD0 < 145m` w/ `160m` hyst, `LOD1 < 360m` w/ `385m` hyst, `LOD2` beyond, `SKIRT_DROP = 4.5m`, max `4` chunk rebuilds/frame, teleport jump snap `> 40m`). Preserves exact V10 road/branch spline blending inside the core box.
- `src/scene/FinistereLandmarks.tsx` — Builds permanent V11 regional architecture: Pointe de Pen-Hir memorial cross (vertex-gradient weathered stone) & cliff parapets; Yeun Elez dark peat bog water sheet (`22.0m`), 3 lantern-lit oak causeways (`22.55m`), Youdig islet standing-stone ring, drifting wisps & low mist; Mont Saint-Michel de Brasparts hollow 5-wall summit chapel (`74.0m`) & altar overlooking the Yeun; Roc'h Ruz summit pale-quartzite cairn shrine & watch-walls; 4 discoverable Calvaires; 5 new slope-conforming lore steles & encounter rings (all `.toNonIndexed()` calls guarded!).
- `src/scene/FinistereScatter.tsx` — Pooled `InstancedMesh` streaming around player/boat chunk (`VISUAL_RING_RADIUS = 3`, `FLORA_RING_RADIUS = 2`, `COLLIDER_RING_RADIUS = 1`, nearest-first offset sort): caps `420` oaks, `480` pines, `420` granite tors, `360` pale-quartzite tors, `140` ruin walls, `1,800` flora tufts. Registers/unregisters dynamic chunk colliders on ring enter/exit.
- `src/scene/CrozonCove.tsx` — Mounts `<FinistereTerrain />`, `<FinistereLandmarks />`, `<FinistereScatter />`; upgrades Atlantic ocean to watertight non-uniform rectilinear grid (`±1400m` horizon, `2.0m` inner cells, snapped in `4m` increments on focus); adds dynamic 3-stage weather + inland-to-coast + **`fogYeun`** sightlines (`fog near 65..95 / far 540..760` storm break, `24 / 165` squall); renders all 4 wooden piers (`boarding`, `chapel`, `penhir`, `anse_est`); `DrownedSpiresOfYs` backlight plane artifact eliminated in V11.
- `src/scene/CrozonCountryside.tsx`, `src/scene/CrozonFloraAndRocks.tsx`, `src/scene/TavernPatrons.tsx`, `src/scene/BretonWildlife.tsx`, `src/scene/BoatEntity.tsx`, `src/scene/characterLoader.ts`, `src/scene/PlayerRig.tsx`, `src/scene/YannNpc.tsx`, `src/scene/KatellNpc.tsx`, `src/scene/WraithEntities.tsx` *(procedural — Blender upgrade deferred to V12)*, `src/scene/BattleVfxStage.tsx`, `src/scene/characterMeshes.ts`, `src/scene/characterTextures.ts`.

### UI (`src/ui/`)
- `src/ui/WorldMapModal.tsx` — `[M]` full-world Finistère parchment chart (`1024×1024` `finistere_parchment_map.png` + `512×512` fog-of-war canvas), region pins/leaders for all 9 regions, lore steles, relic counters (`RELIC_LIST`), fast-travel click actions for all 10 discovered `FAST_TRAVEL_POINTS`, Escape-to-close.
- `src/ui/DiegeticHud.tsx` — Scrolling full-world parchment minimap (`finistere_parchment_map.png`, north-up, click opens `[M]` World Map), `[M] Carte` button, region-aware objective hints, clean compass/objective spacing; all panel opacity suffixes strictly valid Tailwind v3 5%-step values.
- `src/ui/VictoryOverlay.tsx` — Updated to reference full `RELIC_LIST` (8 relics) and valid Tailwind v3 `/85` opacity.
- `src/ui/ClassSelectScreen.tsx`, `src/ui/BattleHud.tsx`, `src/ui/DialoguePanel.tsx`, `src/ui/SangFroidQte.tsx`, `src/ui/MenhirQteOverlay.tsx`, `src/ui/LogbookDrawer.tsx`, `src/ui/SettingsModal.tsx`.

### Packaged Public Assets (`public/`)
- `public/world/` (`1.4 MB` total): `finistere_dem.bin`, `finistere_masks.png`, `finistere_parchment_map.png`, `finistere_meta.json`.
- `public/models/` (`31 MB` across 9 `EXT_texture_webp` GLBs, unchanged from V10): `hero_garde_menhir.glb` (`5.6M`), `hero_passeur_ecume.glb` (`4.4M`), `hero_barde_tisseur.glb` (`4.1M`), `hero_ombrier_yeun.glb` (`3.3M`), `npc_katell.glb` (`4.2M`), `npc_yann.glb` (`3.4M`), `npc_tavern_keeper.glb` (`2.1M`), `npc_tavern_sailor.glb` (`1.9M`), `prop_breton_boat.glb` (`1.8M`).
- `public/audio/` (`3.6 MB`): 6 FluidSynth MP3 tracks/stingers.
- `public/art/` (`16 MB`): 5 BD concept/loading JPEGs.

---

## 4. World Geography & Coordinate Contract (`1,280 × 1,280m`)

- **Bounds:** `x ∈ [-560, 720]`, `z ∈ [-320, 960]` (`16×16` chunks × `80m`).
- **Water Tables:** `WATER_LEVEL = 0.0` (Atlantic Ocean), `CREEK_WATER_LEVEL = 6.75` (*Ruisseau de Ker-Ys*), `YEUN_WATER_LEVEL = 22.0` (*Yeun Elez* peat basin).
- **V10 Core Preservation Box:** `x ∈ [-46, 42]`, `z ∈ [-36, 112]` (`CORE_FEATHER = 24m` ring). All points `z <= 24.0` inside the core remain bit-for-bit identical.

### 9 Discoverable Regions (`WORLD_REGIONS`)
| `WorldRegionId` | Title | Location / Notes |
| --- | --- | --- |
| `hamlet` | Hameau de Ker-Ys | V10 start, spawn `(-2.0, 9.2, 100.5)`, Katell, enterable Tavern *L'Ancre d'Ys* `(-13.2, 9.2, 97.5)` |
| `creek` | Pont du Ruisseau de Ker-Ys | Stone arch bridge `(-4.0, 8.2..8.48, 73.2)`, `getCreekCenterZ(x) = 73.2 + sin((x + 4.0) * 0.085) * 3.2` |
| `barrow` | Tumulus des Landes | Standing stone cromlech `(-16.5, 8.1, 54.5)`, clearing `(-8.0, 56.5)` |
| `cove` | Crique de Crozon | Overlook `(-10, 4.8, 34.5)`, Menhir `(-24, 4.9, 6.5)`, Dolmen `(-15.5, 2.25, 14.2)`, boarding pier `(1.2, 0.85, 16.5)`, chapel pier `(13.8, 0.85, -13.2)`, Chapel `(24.5, 4.6, -21.5)`, Yann `(20.6, 4.55, -17.6)` |
| `open_sea` | Passe du Large | Localized `openSeaGate` `(-2.0, 0.0, -42.0)` triggers Victory when `openSeaUnlocked` |
| `pen_hir` *(V11)* | Pointe de Pen-Hir | Overlook `(-310, 38.0, 35)`, encounter `(-325, 37.0, 22)`, `penhir` pier `(-240, 0.85, -18)`, **4 Tas de Pois** stacks (`SEA_STACKS[6..9]`, `x: -378..-496`) |
| `yeun_elez` *(V11)* | Marais du Yeun Elez | Peat basin `x ∈ [115, 445], z ∈ [375, 705]`, `22.0m` bog water, **3 oak causeways** (`yeun_west`, `yeun_north`, `yeun_east`, `22.55m`), Youdig islet `(265, 23.2, 520)`, wisps & mist |
| `brasparts` *(V11)* | Mont Saint-Michel de Brasparts | Conical summit chapel **`(235, 74.0, 255)`** overlooking Yeun Elez & all 3 causeways; east pier `anse_est` at `(192, 0.85, -24)` |
| `roch_ruz` *(V11)* | Roc'h Ruz & Trévézel | Pale-quartzite tors: Roc'h Trévézel peak **`(510, 82.0, 330)`**, Roc'h Ruz summit **`(545, 92.0, 495)`**, encounter `(538, 89.5, 488)` |

### Key Open-World Collections
- **10 `LORE_STELES`:** 5 V10 (`stele_hamlet`, `stele_barrow`, `stele_shipwreck`, `stele_calvaire`, `stele_menhir`) + 5 V11 (`stele_pen_hir`, `stele_yeun_entry`, `stele_youdig`, `stele_brasparts`, `stele_roch_ruz`).
- **10 `FAST_TRAVEL_POINTS`:** `hamlet_signpost`, `cove_overlook`, 4 piers (`pier_boarding`, `pier_chapel`, `pier_penhir`, `pier_anse_est`), and **4 discoverable Calvaires** (`calvaire_pen_hir`, `calvaire_yeun`, `calvaire_brasparts`, `calvaire_roch_ruz`).
- **8 synced `TRAIL_POLYLINES`:** `ker_ys_to_pen_hir`, `pen_hir_pier_ramp`, `ker_ys_to_brasparts`, `brasparts_to_east_pier`, `crossroads_to_yeun_west`, `brasparts_to_yeun_north`, `brasparts_to_roch_ruz`, `yeun_east_to_roch_ruz` (all dry & walkable; DEM spline max slope `0.328`, pier-deck approach `0.891` vs `1.45` physics limit).
- **10 `SEA_STACKS`:** Indices `0..5` (V10 Crozon Cove) + indices `6..9` (Tas de Pois off Pen-Hir), passed directly to `uSeaStacks[10]` in ocean shader.

---

## 5. Critical Engineering Invariants & Pitfalls (Do Not Regress!)

1. **Tailwind v3 Opacity Steps Only:**
   - Tailwind 3.4 silently drops non-5%-step arbitrary alpha suffixes like `/68`, `/78`, `/82`, `/92` (breaking panel backgrounds against bright sky). Use only valid 5%-step suffixes (`/65`, `/70`, `/75`, `/80`, `/85`, `/90`, `/95`) or bracket syntax (`/[0.82]`).
2. **`finistere_masks.png` Alpha Encoding & `flipY`:**
   - Keep mask alpha strictly `>= 128` (`128 + round(cliffWeight * 127)`) so browsers never zero out RGB channels via premultiplied alpha. Always keep `flipY = false` and `NoColorSpace` on the `DataTexture`.
3. **Async DEM Bootstrap:**
   - Always await `loadFinistereWorldData()` in `src/main.tsx` before dynamic `import('./App')` so static colliders in `worldColliders.ts` sample real baked DEM heights instead of returning `0`.
4. **Coastal Cove & Creek Preservation:**
   - Keep `if (z <= 24.0) return hCoast;` inside `getV10CoreTerrainHeight` untouched.
   - Keep `creekZ` formula `73.2 + sin((x + 4.0) * 0.085) * 3.2` synced between `crozonWorld.ts` and `bdMaterials.ts` (X-gated at the outer core feather).
5. **No Head-Spin Bug (`BoneOverlaySlot`):**
   - Never mutate `.rotation.[xyz] +=` on animated `SkinnedMesh` bones after `mixer.update(dt)`. Always use `BoneOverlaySlot` helpers in `src/scene/characterLoader.ts`.
6. **GitHub Pages `BASE_URL`:**
   - `vite.config.ts` sets `base: './'`. Always load `public/` assets (`world/`, `models/`, `audio/`, `art/`) via `${import.meta.env.BASE_URL}...`.
7. **GLSL ES `smoothstep`:**
   - Never write `smoothstep(hi, lo, x)` (undefined on WebGL/SwiftShader). Always use strictly ascending edges `(1.0 - smoothstep(lo, hi, x))`.
8. **Single-Source-of-Truth Collision & Geometry:**
   - Keep all static specs in `src/config/worldColliders.ts` and dynamic chunk specs in `src/config/chunkScatter.ts`. Keep `resolvePlayerMovement`, `resolveCameraSpringArm`, and dynamic pool queries zero-allocation.
9. **Three.js / R3F Hygiene:**
   - Always guard `geo.index ? geo.toNonIndexed() : geo` before calling `.toNonIndexed()` (unindexed geometries emit Three.js warnings).
   - Conditionally omit `undefined` `map` / `bumpMap` keys; avoid tiny floating sphere particles (`BdPostProcess` Sobel outlines turn them into dots); keep zero allocations inside `useFrame`; dispose geometries/textures/materials on unmount.
   - Keep PBR maps in `NoColorSpace`; only `map` / `emissiveMap` use `SRGBColorSpace`.
10. **Blender 4.0 & FluidSynth Contracts:**
    - Exact 24 deform bones + 3 sockets (`LanternSocket`, `WeaponSocket`, `BackWeaponSocket`); heroes face `-Z`, Yann & Katell face `+Z` (Yann eyepatch `-X`), `face_*_roughness >= 188`, soles at `Y = 0`, cavity AO in `COLOR_0`.
    - FluidSynth: keep `synth.reverb.width = 0.90`.
11. **Repo Hygiene & QA:**
    - Verify `npx tsc --noEmit && npm run build` exits `0`, restoring `tsconfig.tsbuildinfo` if modified (`git checkout -- tsconfig.tsbuildinfo`).
    - Never commit `scripts/__pycache__/`, `/tmp/*`, `.env`, or Node Playwright deps.
    - Verify via Python Playwright (`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`) with **`0` console errors, `0` console warnings, `0` pageerrors, `0` failed requests** on both `vite preview` and `vite dev`.

---

## 6. V11 QA Round 2 Verification Snapshot

- **`npx tsc --noEmit && npm run build`:** exit `0` (`dist/assets/App-FQDUcJDs.js`, `index-HzhFrPqS.css`).
- **`vite preview` (`:4173`) & `vite dev` (`:5173`):** `0` console errors, **`0` console warnings**, `0` pageerrors, `0` failed requests; `world/finistere_dem.bin`, `finistere_masks.png`, `finistere_parchment_map.png` (`1024×1024`) all HTTP `200`.
- **Functional & geometry checks (all PASS):** keyboard walk + tavern interior, `[M]` World Map fast-travel (`calvaire_roch_ruz` → `(494.6, 79.24, 473.6)`), `Escape` closes modal, coastal boat sailing stays in `BOAT` until localized `openSeaGate (-2, -42)` triggers `VICTORY`, 28 chunk-boundary seam probes (`maxStep05mOverall: 0.395m`, zero seam issues), all 3 regional battles (`pen_hir`, `yeun_elez`, `roch_ruz`) mount 2 enemies & exit cleanly, all 8 synced trails dry & walkable, softened cliff hatching & ocean wave breakup, dark-iron HUD/map panels crisp against `storm_break` sky.

---

## 7. V12 Roadmap & Known Minor Items

- **Blender Rigged Enemies & Boss (`src/scene/WraithEntities.tsx`):** **Deferred from V11 to V12.** Replace procedural meshes for *Spectre du Voile*, *Ombre d'Ys*, and the 2-phase boss *Le Sonneur Englouti d'Ys* with sculpted, rigged Blender 4.0 `EXT_texture_webp` GLBs following the V9/V10 armature & ink-hybrid contract.
- **Quest Loop, Multi-Stage Bounties & Regional Content:** Build deeper multi-stage quests/bounties linking *L'Ancre d'Ys* tavern rumors, Pen-Hir, Yeun Elez, Brasparts chapel, and Roc'h Ruz, plus richer regional NPCs or shrine events.
- **Optional Breton Voice Snippets & Audio Depth:** Layer brief Breton voice stingers/chants and richer spatial acoustics inside Brasparts chapel, Pen-Hir cliffs, and the Yeun Elez causeways.
- **Minor Pre-existing Tech Debt (V10):**
  - `src/scene/BattleVfxStage.tsx:650` contains an unguarded `geo.toNonIndexed()` call (did not trigger during V11 exploration/boot QA, but should be guarded as `geo.index ? geo.toNonIndexed() : geo` if edited in V12).
  - `index.html:12-17` retains pre-existing V10 Google Fonts links (`5` external requests to `fonts.googleapis.com` / `fonts.gstatic.com`); `0` external requests were added by V11.
