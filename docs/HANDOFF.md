# PENN-AR-BED : LE VOILE D'YS — V11 Developer Handoff Guide

This document gives a fresh conversation or contributor everything needed to continue **V11** with zero lost context.

---

## 1. Project Identity & Scope Guardrails

- **Game:** **PENN-AR-BED : LE VOILE D'YS — Crique de Crozon** — a bleak, dark-fantasy 14th-century medieval Finistère RPG Vertical Slice in a Franco-Belgian *Bande Dessinée* (cel-shaded / hand-inked / painterly gouache) aesthetic.
  - **Aesthetic standard:** Grim, stormy Breton dark fantasy (granite, slate, heather, peat, heavy sea fog). Never bright Zelda palettes; never rigid PS1 mannequins.
- **Active Repository:** `https://github.com/YankiUXO/penn-ar-bed-crozon` (`main` branch, auto-deployed to GitHub Pages via `.github/workflows/deploy-pages.yml`).
- **Live GitHub Pages URL:** `https://yankiuxo.github.io/penn-ar-bed-crozon/`
- **CRITICAL SCOPE BOUNDARY:** Do **NOT** touch the older, separate repository `YankiUXO/penn-ar-bed`.
- **Current Deployed State:** **V10 (Environment Craft, Enterable Breton Tavern "L'Ancre d'Ys", Blender Boat GLB & Living World Overhaul)** deployed on `main` (succeeding V9 `2e5844b`).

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
- **Optional VM asset-generation tools** (only needed if V11 edits Blender `.glb` models or FluidSynth `.mp3` tracks — prebuilt assets are already committed in `public/`):
  ```bash
  sudo apt-get update && sudo apt-get install -y blender python3-numpy python3-pil fluidsynth fluid-soundfont-gm ffmpeg
  python3 scripts/generate_char_textures.py   # regenerates 74 1024px PBR PNGs (22 stems) into /tmp/pab_char_pbr_textures/
  blender -b --python scripts/blender_build_characters.py -- --render-preview
  blender -b --python scripts/blender_build_katell.py -- --render-preview
  blender -b --python scripts/blender_build_boat.py -- --render-preview
  blender -b --python scripts/blender_build_villagers.py -- --render-preview
  ```
  - Reference VM versions verified in V10: Blender `4.0.2`, `/usr/bin/python3` `numpy` `1.26.4` + `PIL` `10.2.0` (`python3` in PATH may be pyenv without numpy/PIL), FluidSynth `2.3.4`, FFmpeg `6.1.1`.
  - Parallel Blender cache/preview dirs (to avoid collisions when running scripts concurrently): `/tmp/pab_char_pbr_opt_heroes` + `/tmp/pab_blender_previews_heroes`, `/tmp/pab_char_pbr_opt_katell` + `/tmp/pab_blender_previews_katell` (plus `/tmp/katell_preview.png`), `/tmp/pab_boat_pbr_opt` + `/tmp/pab_boat_preview.png`, `/tmp/pab_villagers_pbr_opt` + `/tmp/pab_villagers_preview.png`.
  - SoundFont path: `/usr/share/sounds/sf2/FluidR3_GM.sf2`.
  - Headless browser QA: Python Playwright + Chromium (`/opt/pyenv/shims/python3` with `playwright`). Do **not** install Node Playwright into `package.json`.

---

## 3. Architecture & File Map

### Config (`src/config/`)
- `src/config/classes.ts` — 4 playable Breton classes (*Garde-Menhir*, *Passeur d'Écume* with updated `weaponLabel: "Sabre d'Abordage & Astrolabe"`, *Barde-Tisseur*, *Ombrier du Yeun*), stats, skills (`Harpon des Abysses` battle skill preserved), Yann trust/suspicion seeds.
- `src/config/crozonWorld.ts` — `170 × 200` analytical terrain (`getTerrainHeight`, `getWalkableHeight`; flat `9.20m` inland pad under `L'Ancre d'Ys` Tavern at `(-13.2, 97.5)` inside `z > 24.0`; `z <= 24.0` coastal cove preserved bit-for-bit!), `getBridgeDeckY(bridge, z)`, `WORLD_LANDMARKS`, `BRIDGES`, `PIERS`, `SEA_STACKS`, `LORE_STELES` (5), `WORLD_REGIONS`, `getWorldRegion`, `getCoastProximity`, `getCreekCenterZ`, `WATER_LEVEL` (`0.0`), `CREEK_WATER_LEVEL` (`6.75`).
- `src/config/worldColliders.ts` — **Single-source-of-truth** pure module (zero circular deps, zero runtime Three.js deps) shared by rendering AND physics:
  - Exports `INLAND_TREE_SPECS` (14), `HERO_TREE_SPECS` (11), deterministic `getInlandBoulderTransforms()` (85) & `getCoastalBoulderTransforms()` (101, flat paving flagstones excluded), `INLAND_MURET_RUNS` (3), `COASTAL_MURET_RUNS` (2), `BARROW_STANDING_STONES` (8), `BARROW_TRILITHON`, Dolmen specs/transforms, lane/trail/building/prop anchors, `isInsideChapel`, `isInsideTavern`, and Tavern world anchors (`COTTAGE_WEST` expanded to `6.4×8.2×3.35`, `TAVERN_HEARTH_WORLD`, `TAVERN_CHART_TABLE_WORLD`, `TAVERN_PATRON_SAILOR_WORLD`, `TAVERN_PATRON_KEEPER_WORLD`).
  - `COLLIDER_STATS`: **`281` total colliders** (`trees: 25`, `inlandBoulders: 85`, `coastalBoulders: 101`, `muretSegments: 13` across `5` runs, `megaliths: 33`, `props: 22`, `parapets: 2`).
  - Hollow 5-wall Tavern perimeter OBBs (`lx ∈ [-0.85, +0.85]` open doorway at `lz = +3.89`) + 5 non-camera-blocking interior colliders (`tavern_fireplace`, `tavern_chart_table`, `tavern_bar_counter`, `tavern_patron_sailor`, `tavern_patron_keeper`).
  - Static `4m` spatial hash grid + zero-allocation `resolvePlayerMovement` (`PLAYER_RADIUS = 0.42m`, sub-step `<= 0.25m`, 3-iteration MTV depenetration + tangential sliding + terrain/water/creek/slope checks — prevents tunneling even on 3.2m `Ruée de Brume` dashes) + zero-allocation `resolveCameraSpringArm`.
- `src/config/relics.ts` — 5 *Relics d'Ys* (including `torc_tumulus`: `+1` starting Élan in every battle).

### State & Events (`src/state/`)
- `src/state/gameStore.ts` — Zustand store + mutable `runtimeState` for 60fps positions/camera/battle choreography (`activeNpc`, Katell state/heal, region discovery banners cleared immediately on `startBattle`, `barrowCleared`, `fastTravelToCoveOverlook`, `startBattle('barrow' | 'breach' | 'boss')`, `openDialogueWithYann`, `openDialogueWithKatell`, plus Tavern actions `restAtTavernHearth`, `inspectTavernSeaChart`, `talkToTavernPatron`).
- `src/state/eventBus.ts` — Typed event bus (`REGION_DISCOVERED`, `KATELL_HEALED`, battle/ritual/audio cues).

### AI Dialogue (`src/ai/`)
- `src/ai/yannMemory.ts` — *Yann le Veilleur* persona, secrets, episodic memory, trust/suspicion state.
- `src/ai/katellMemory.ts` — *Katell la Guérisseuse* herbalist persona, class remarks, Carnet rumors, mood (`warm` / `ominous`).
- `src/ai/llmBridge.ts` — Hybrid Gemini Live + offline French local brain (`sendToYann`, `sendToKatell`).

### Engines (`src/engine/`)
- `src/engine/tps/useTpsController.ts` — Exploration movement wired to zero-alloc `resolvePlayerMovement` and `resolveCameraSpringArm`, `insideTavern` camera pull-in (`maxDistance = 2.45`, local bounds clamp `|lx| <= 2.65, lz ∈ [-3.35, 3.42]`, ceiling clamp `p.y + 2.68`), Tavern `[E]` prompts (`tavern_hearth`, `tavern_sea_chart`, `tavern_sailor`, `tavern_keeper`), spatial audio (`insideTavern` flag) & region discovery triggers (~10 Hz).
- `src/engine/nautical/useBoatController.ts` — Breton boat 4-point buoyancy, wind/current drift, rowing cadence QTE.
- `src/engine/battle/battleController.ts` — *Expedition 33* / *FF7*-inspired reactive turn-based combat with parry/dodge timing, slow-motion hit-stop, and 2-phase boss (*Le Sonneur Englouti d'Ys*).
- `src/engine/battle/useBattleCamera.ts` — Camera director for `CLASS_SELECT`, `RITUAL_QTE`, `DIALOGUE` (Yann & Katell), `BATTLE`, and the 4.2s `BEACON_CUTSCENE`.
- `src/engine/audio/musicEngine.ts` — Seamless loop & crossfade player for the 6 FluidSynth studio MP3s.
- `src/engine/audio/soundEngine.ts` — Procedural SFX + `updateSpatialAmbience(x, z, insideTavern)` with dedicated lowpass `rainBus` (`12000 Hz / 1.0` outdoors → `480 Hz / 0.28` indoors, coastal gale attenuated `×0.35`, hearth boosted `1.0`), `hearthDist = min(hamlet, tavern)`, and scheduled distant crow/seagull wildlife calls (`scheduleWildlifeCalls`, 8–15s outdoors).
- `src/engine/shaders/bdMaterials.ts` — Cel-shaded/inked toon materials, seamless 9-course irregular Breton granite fieldstone/rubble masonry (`createMasonryTexture`), world-space painterly terrain shader, multi-band painterly gouache & hand-inked ocean (`createBretonSeaShaderMaterial`) and creek (`createCreekStreamShaderMaterial`, zero `step()` stripes, preserved `0.22×` under-bridge arch shadow & tunnel occlusion), sky dome.
- `src/engine/shaders/BdPostProcess.tsx` — Pen-and-ink Sobel edge outlines (`5`-tap cross `specGuard` preventing dark pixels around glowing eyes), shadow cross-hatching, and continuous 13-tap 3-ring Gaussian selective painterly bloom (eliminates Ombrier's 4-pixel diamond eye speckle).

### 3D Scene (`src/scene/`)
- `src/scene/GameCanvas.tsx` — R3F `<Canvas>` entry mounting world, `<BretonWildlife />`, rigs, NPCs, `<TavernPatrons />`, combat, VFX, and post-processing (`far: 280`).
- `src/scene/CrozonCove.tsx` — `170 × 200` terrain mesh, curved *Ruisseau de Ker-Ys* stream ribbon, Atlantic ocean plane (`z < 26`), upgraded `RuinedChapel` (normalized gable UVs, molded plinth, staggered quoins, 2-tier battered buttresses, 7-stone radial voussoir porch arch + keystone, oak trusses w/ iron tie-rods, feathered radial `doorSpill`), Menhir, Dolmen, Drowned Spires of Ys, `BretonStormRain` (hides drops & splashes inside Tavern/Chapel), `DiegeticMicroLife` (32 floating yellow diamond embers removed; 16 boat spray bursts kept).
- `src/scene/CrozonCountryside.tsx` — *Hameau de Ker-Ys* featuring the bespoke enterable Breton Tavern **`BretonTavern` ("L'Ancre d'Ys")** at `COTTAGE_WEST` (`y = 9.20`, planked oak floor top `9.22`, `L'ANCRE D'YS` sign, feathered `doorSpill`, exterior-flush voussoirs, dual-sided leaded diamond-pane amber/storm-glass windows, roaring stone fireplace w/ heroic-scale masonry, candlelit matte Finistère sea-chart table, oak bar counter/barrels, tied dried fish/garlic & fishing nets, wall sconces, log-shed, chimney smoke), upgraded `BretonCottage` (East Herbalist Cottage & SW Ruined Barn w/ normalized gable UVs, quoins, buttresses, voussoir lintels, eaves purlins, bargeboards), Mossy Stone Arch Bridge, *Tumulus des Landes*, lore steles (floating yellow diamond motes removed), 14 inland trees, 1,200 GPU wind-animated flora tufts (Tavern interior & 2.5m doorstep excluded).
- `src/scene/CrozonFloraAndRocks.tsx` — Coastal gnarled oaks/pines, grass/fern/heather tufts, cleaved mossy Dolmen, 3 coastal steles & Calvaire (floating yellow diamond motes removed), shared `buildTreesFromSpecs`.
- `src/scene/characterLoader.ts` — `GLTFLoader` + `configureCharacterMaterialTextures` + `pab_v9_pbr_ink_hybrid_v1` + `preloadAllCharacterModels()` (9 models incl. patrons) + `loadPropModel(modelFile)` + `BoneOverlaySlot` zero-accumulation helpers.
- `src/scene/TavernPatrons.tsx` — Ambient rigged Blender patrons inside *"L'Ancre d'Ys"*: seated fisherman (`npc_tavern_sailor.glb`, `WarmHands` on 3-legged splayed oak stool) and innkeeper (`npc_tavern_keeper.glb`, `IdleTend` with cider tankard) with zero-alloc `BoneOverlaySlot` `Head`/`Neck` glances when `dist < 5.5m`.
- `src/scene/BretonWildlife.tsx` — 2 GPU-flapped `InstancedMesh` flocks (2 draw calls, zero `useFrame` allocs, fog-aware): 11 Breton crows/ravens (`15–26m` over Tumulus & Hameau) and 9 coastal seagulls (`11–22m` over Crique de Crozon).
- `src/scene/BoatEntity.tsx` — Loads sculpted clinker-planked `prop_breton_boat.glb` with animated emissive flicker on `BowLanternGlass`/`SternLanternGlass`, sleek extruded oars, curved rudder blade, 4-point buoyancy, wake/splash pools, and seated rigged hero rower.
- `src/scene/PlayerRig.tsx`, `src/scene/YannNpc.tsx` (diamond beacon removed), `src/scene/KatellNpc.tsx` (multi-layered herb sprig clusters, diamond beacon removed), `src/scene/WraithEntities.tsx`, `src/scene/BattleVfxStage.tsx`, `src/scene/characterMeshes.ts`, `src/scene/characterTextures.ts`.

### UI (`src/ui/`)
- `src/ui/ClassSelectScreen.tsx` (updated Passeur silhouette copy to sabre & astrolabe), `src/ui/DiegeticHud.tsx` (region banner guarded to `FOOT`/`BOAT`; `#e0913d` tavern square marker on `CoastalMinimap`), `src/ui/BattleHud.tsx` (`cinematicTitle` shifted to `top-[174px] md:top-[186px]` when `!letterboxActive` for zero Enemy HP/Brisure overlap), `src/ui/DialoguePanel.tsx`, `src/ui/SangFroidQte.tsx`, `src/ui/MenhirQteOverlay.tsx`, `src/ui/LogbookDrawer.tsx`, `src/ui/SettingsModal.tsx`, `src/ui/VictoryOverlay.tsx`.

### Asset Pipelines (`scripts/`) & Packaged Public Assets (`public/`)
- `scripts/generate_char_textures.py` — Generates **74 verified 1024×1024 PBR PNGs across 22 stems** (+ 4 contact sheets) into `/tmp/pab_char_pbr_textures/`.
- `scripts/blender_build_characters.py` — Builds the 4 concept-art heroes + Yann (`EXT_texture_webp`, quality `88`).
- `scripts/blender_build_katell.py` — Builds *Katell la Guérisseuse* (`EXT_texture_webp`, quality `88`).
- `scripts/blender_build_boat.py` — Builds the sculpted clinker-planked Breton boat (`EXT_texture_webp`, quality `88`, 1024px procedural PBR wood/iron/brass/rope/shield textures, named `BowLanternGlass`/`SternLanternGlass`).
- `scripts/blender_build_villagers.py` — Builds the 2 ambient tavern patrons (`EXT_texture_webp`, quality `80`, exact 27-bone V9 armature contract, `face_passeur`/`face_barde` without eyepatch, `WarmHands` seated & `IdleTend` tankard clips).
- `scripts/compose_score.py` — FluidSynth + FluidR3_GM + FFmpeg orchestral score renderer.
- `public/models/` (**31 MB total across 9 GLBs**, all `EXT_texture_webp` verified 0 warnings in Chromium `GLTFLoader`):
  | File | Size | Tris | WebP Images | Height / Frame (`Y`) | Clips |
  | --- | --- | --- | --- | --- | --- |
  | `hero_garde_menhir.glb` | `5.6M` (`5,782,280` B) | `66,596` | 32 | `[0, 1.943]` | 11 (`Idle`, `Walk`, `Run`, `BattleIdle`, `Attack`, `SkillCast`, `Parry`, `Dodge`, `Hurt`, `Ritual`, `Row`) |
  | `hero_passeur_ecume.glb` | `4.4M` (`4,570,636` B) | `52,256` | 31 | `[0, 1.868]` | 11 (same hero contract) |
  | `hero_barde_tisseur.glb` | `4.1M` (`4,286,092` B) | `54,816` | 24 | `[0, 1.849]` | 11 (same hero contract) |
  | `hero_ombrier_yeun.glb` | `3.3M` (`3,417,268` B) | `48,120` | 16 | `[0, 2.245]` | 11 (same hero contract) |
  | `npc_katell.glb` | `4.2M` (`4,391,752` B) | `47,040` | 21 | `[0, 1.743]` | 3 (`IdleWarm`, `IdleOminous`, `TalkWarm`) |
  | `npc_yann.glb` | `3.4M` (`3,477,824` B) | `43,720` | 20 | `[0, 1.880]` | 4 (`IdleWary`, `IdleTrusting`, `IdleHostile`, `TalkGesture`) |
  | `npc_tavern_keeper.glb` | `2.1M` (`2,167,236` B) | `24,332` | 16 | `[0.002, 1.832]` | 1 (`IdleTend`, 4.5s cyclic) |
  | `npc_tavern_sailor.glb` | `1.9M` (`1,978,000` B) | `20,464` | 16 | `[0.003, 1.393]` (seated hip `0.523`) | 1 (`WarmHands`, 4.0s cyclic) |
  | `prop_breton_boat.glb` | `1.8M` (`1,851,956` B) | `19,260` | 12 | `[-0.34, 1.407]` (`+Z` bow) | Static prop (`BowLanternGlass`, `SternLanternGlass`) |
- `public/audio/` (3.6 MB total): `theme_exploration.mp3`, `theme_battle.mp3`, `theme_boss_phase2.mp3`, `stinger_menhir.mp3`, `stinger_parry_counter.mp3`, `stinger_victory.mp3`.
- `public/art/` (16 MB total): `cliff-menhir.jpeg`, `cove-boat.jpeg`, `dolmen-combat.jpeg`, `ritual-menhir.jpeg`, `yann-tavern.jpeg`.

---

## 4. World Geography & Coordinate Contract (`170 × 200`, `z: -72..+128`)

### Inland Countryside (`z > 24`)
| Landmark | Coordinates `(x, y, z)` | Notes |
| --- | --- | --- |
| `playerSpawn` | `(-2.0, 9.2, 100.5)` | *Hameau de Ker-Ys* green & Live 3D Showcase |
| `hamletHearth` | `(2.2, 9.2, 95.8)` | Crackling stone firepit & steaming cauldron |
| `katellPos` | `(4.4, 9.2, 94.8)` | *Katell la Guérisseuse* (`npc_katell.glb`) |
| `cottageWest` (*L'Ancre d'Ys*) | `(-13.2, 9.20..9.22, 97.5)` | Enterable Breton Tavern (`6.4×8.2×3.35`, `rotY = π/2 − 0.14`, doorway `lx ∈ [-0.85, +0.85]` at `lz = +3.89`, oak floor top `9.22m`, Sailor & Keeper patrons, Hearth Rest `[E]`, Sea-Chart `[E]`) |
| `hamletSignpost` | `(-4.2, 9.2, 89.2)` | `[E]` fast-travel to `coveOverlook` |
| `creekBridge` | `(-4.0, 8.2..8.48, 73.2)` | `BRIDGES[0]`: `x ∈ [-6.8, -1.2]`, `z ∈ [69.0, 77.4]`, arched `getBridgeDeckY` (`8.20m` flush ends → `8.48m` crown), parapets at `x = -6.12 / -1.88` |
| *Ruisseau de Ker-Ys* | `getCreekCenterZ(x)` | `73.2 + sin((x + 4.0) * 0.085) * 3.2` (`=== 73.20` at `x = -4.0`), water at `y = 6.75m`, narrowed to `2.28m` half-width inside arch |
| `barrowTumulus` | `(-16.5, 8.1, 54.5)` | Battle clearing at `(-8.0, 56.5, yaw 1.35)`, eastern portal `(-10.8, 54.5)` |
| `coveOverlook` | `(-10.0, 4.8, 34.5)` | Dramatic Atlantic reveal crest |
| `coveBeachSpawn` | `(-13.5, 1.8, 22.0)` | Entry onto Crozon Cove beach |

### Coastal Cove (`z <= 24` — preserved bit-for-bit!)
| Landmark | Coordinates `(x, y, z)` |
| --- | --- |
| `menhir` | `(-24.0, 4.9, 6.5)` |
| `spectralBreach` | `(-15.5, 2.25, 14.2)` |
| `boardingPierTip` | `(1.2, 0.85, 16.5)` |
| `boatInitialPos` | `(3.6, 0.0, 15.0)` |
| `chapelPierTip` | `(13.8, 0.85, -13.2)` |
| `chapelDockBoatPos` | `(11.2, 0.0, -12.0)` |
| `chapelCenter` | `(24.5, 4.6, -21.5)` |
| `chapelDoor` | `(22.4, 4.55, -19.6)` |
| `chapelAltar` | `(25.4, 4.6, -22.3)` |
| `yannPos` | `(20.6, 4.55, -17.6)` |
| `openSeaGate` | `(-2.0, 0.0, -42.0)` |

- **Regions (`WorldRegionId`):** `'hamlet'` (`z >= 84`), `'creek'` (`64 <= z < 84`), `'barrow'` (`42 <= z < 64`), `'cove'` (`-36 < z < 42`), `'open_sea'` (`z <= -36`).
- **5 Lore Steles:** `stele_hamlet (-7.2, 95.6)`, `stele_barrow (-11.5, 58.0)`, `stele_shipwreck (-7.6, 22.4)`, `stele_calvaire (-16.8, 20.6)`, `stele_menhir (-21.2, 8.6)`.

---

## 5. Critical Engineering Invariants & Pitfalls (Do Not Regress!)

1. **Coastal Cove Preservation:**
   - Keep `if (z <= 24.0) return hCoast;` in `getTerrainHeight` untouched so the coastal cove stays bit-for-bit identical.
2. **No Head-Spin Bug (`BoneOverlaySlot`):**
   - NEVER write `.rotation.[xyz] +=` on animated `SkinnedMesh` bones after `mixer.update(dt)`. Always use `BoneOverlaySlot` helpers in `src/scene/characterLoader.ts` (`restoreBoneOverlay` before `mixer.update`, snapshot post-mixer quaternion, multiply strictly clamped local Euler).
3. **GitHub Pages `BASE_URL`:**
   - `vite.config.ts` sets `base: './'`. ALWAYS load public assets with `${import.meta.env.BASE_URL}...`.
4. **GLSL ES `smoothstep`:**
   - Never write `smoothstep(hi, lo, x)` (undefined behavior on WebGL/SwiftShader). Always write `(1.0 - smoothstep(lo, hi, x))`.
   - Keep `creekZ` formula `73.2 + sin((x + 4.0) * 0.085) * 3.2` synced between `crozonWorld.ts` and `bdMaterials.ts`.
5. **Single-Source-of-Truth Collision & Geometry:**
   - Always edit trees, boulders, murets, megaliths, and props in `src/config/worldColliders.ts` rather than hardcoding placements in scene files. Keep `resolvePlayerMovement` and `resolveCameraSpringArm` zero-allocation.
6. **Three.js / R3F Hygiene:**
   - Guard `geo.index ? geo.toNonIndexed() : geo`, conditionally omit `undefined` `map` / `bumpMap` keys, keep zero object allocations inside `useFrame`, and dispose created geometries/textures/materials on unmount.
   - Keep PBR maps (`normalMap`/`roughnessMap`/`metalnessMap`/`aoMap`) in `NoColorSpace`; only `map`/`emissiveMap` use `SRGBColorSpace`.
   - Avoid tiny floating sphere particles (`BdPostProcess` Sobel outlines turn them into dots).
7. **Blender 4.0 Character Contract:**
   - Exact 24 unified deform bones (`Root`, `Hips`, `Spine`, `Spine1`, `Chest`, `Neck`, `Head`, `Shoulder_L/R`, `UpperArm_L/R`, `ForeArm_L/R`, `Hand_L/R`, `Thigh_L/R`, `Shin_L/R`, `Foot_L/R`, `CloakTop`, `CloakMid`, `CloakHem`) + 3 non-deform socket bones (`LanternSocket`, `WeaponSocket`, `BackWeaponSocket`).
   - Heroes face `-Z` in glTF (`fwd = +1.0` in Blender); Yann & Katell face `+Z` in glTF (`fwd = -1.0` in Blender; Yann's eyepatch is on `-X` right eye = viewer-left). Soles cleanly at `Y = 0`, baked vertex cavity AO in `COLOR_0`.
   - Clamp `face_*_roughness >= 188` (`0.74`) when staging textures to prevent milky eye glare. Never commit `/tmp/*` or `tsconfig.tsbuildinfo`.
8. **FluidSynth Audio Contract:**
   - Keep `synth.reverb.width = 0.90` (never `14.0`).
9. **QA & Deploy Workflow:**
   - Confirm `npx tsc --noEmit && npm run build` exits `0`.
   - Verify via headless Python Playwright (`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`) achieving **`0` console errors, `0` console warnings, `0` pageerrors, `0` failed requests** on both `vite preview` and `vite dev`.
   - Restore `tsconfig.tsbuildinfo` if dirtied by `tsc -b`, commit cleanly (no `/tmp/*` or `scripts/__pycache__/`), push to `origin main`, and watch **Deploy GitHub Pages** until `conclusion: "success"`.

---

## 6. Minor Optional Polish Notes for V11

- **Blender Rigged Enemies & Boss (`src/scene/WraithEntities.tsx`):** The 6 humans + 2 tavern patrons + Breton boat are now sculpted Blender 4.0 GLBs, whereas *Spectre du Voile*, *Ombre d'Ys*, and the climax boss *Le Sonneur Englouti d'Ys* still use procedural meshes.
- **Quest Loop & Encounter Depth:** Expand beyond the 3 current battles + Menhir QTE + 1 boat trip (e.g., tavern bounty/rumor errands, secondary coastal encounters, or multi-stage boss choreography).
- **Audio & Material Polish:** Layer optional Breton voice snippets / richer spatial SFX inside the Tavern & Chapel, and continue tuning character close-up gouache lighting and `RuinedChapel` / hillside rock transitions.
