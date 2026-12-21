# PENN-AR-BED : LE VOILE D'YS — V9 Developer Handoff Guide

This document gives a fresh conversation or contributor everything needed to continue **V9** with zero lost context.

---

## 1. Project Identity & Scope Guardrails

- **Game:** **PENN-AR-BED : LE VOILE D'YS — Crique de Crozon** — a bleak, dark-fantasy 14th-century medieval Finistère RPG Vertical Slice in a Franco-Belgian *Bande Dessinée* (cel-shaded / hand-inked / painterly gouache) aesthetic.
  - **Aesthetic standard:** Grim, stormy Breton dark fantasy (granite, slate, heather, peat, heavy sea fog). Never bright Zelda palettes; never rigid PS1 mannequins.
- **Active Repository:** `https://github.com/YankiUXO/penn-ar-bed-crozon` (`main` branch, auto-deployed to GitHub Pages via `.github/workflows/deploy-pages.yml`).
- **Live GitHub Pages URL:** `https://yankiuxo.github.io/penn-ar-bed-crozon/`
- **CRITICAL SCOPE BOUNDARY:** Do **NOT** touch the older, separate repository `YankiUXO/penn-ar-bed`.
- **Current Deployed State:** **V8 (Breton Countryside Expansion)** deployed cleanly at commit `7e433862c352d907f1d0d59affde6e107a1cd3b3` (Actions run `50829491620`, `conclusion: "success"`).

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
- **Optional VM asset-generation tools** (only needed if V9 builds/edits Blender `.glb` models or FluidSynth `.mp3` tracks — prebuilt assets are already committed in `public/`):
  ```bash
  sudo apt-get update && sudo apt-get install -y blender fluidsynth fluid-soundfont-gm ffmpeg
  python3 scripts/generate_char_textures.py   # regenerates 45 1024px PBR PNGs into /tmp/pab_char_pbr_textures/
  ```
  - Installed reference versions in V8: Blender `4.0.2`, FluidSynth `2.3.4`, FFmpeg `6.1.1`.
  - SoundFont path: `/usr/share/sounds/sf2/FluidR3_GM.sf2`.

---

## 3. Architecture & File Map

### Config (`src/config/`)
- `src/config/classes.ts` — 4 playable Breton classes (*Garde-Menhir*, *Passeur d'Écume*, *Barde-Tisseur*, *Ombrier du Yeun*), stats, skills, Yann trust/suspicion seeds.
- `src/config/crozonWorld.ts` — `170 × 200` analytical terrain (`getTerrainHeight`, `getWalkableHeight`), `WORLD_LANDMARKS`, `BRIDGES`, `PIERS`, `SEA_STACKS`, `LORE_STELES` (5), `WORLD_REGIONS`, `getWorldRegion`, `getCoastProximity`, `getCreekCenterZ`, `WATER_LEVEL` (`0.0`), `CREEK_WATER_LEVEL` (`6.75`).
- `src/config/relics.ts` — 5 *Relics d'Ys* (including V8's `torc_tumulus`: `+1` starting Élan in every battle).

### State & Events (`src/state/`)
- `src/state/gameStore.ts` — Zustand store + mutable `runtimeState` for 60fps positions/camera/battle choreography (`activeNpc`, Katell state/heal, region discovery banners, `barrowCleared`, `fastTravelToCoveOverlook`, `startBattle('barrow' | 'breach' | 'boss')`).
- `src/state/eventBus.ts` — Typed event bus (`REGION_DISCOVERED`, `KATELL_HEALED`, battle/ritual/audio cues).

### AI Dialogue (`src/ai/`)
- `src/ai/yannMemory.ts` — *Yann le Veilleur* persona, secrets, episodic memory, trust/suspicion state.
- `src/ai/katellMemory.ts` — *Katell la Guérisseuse* herbalist persona, class remarks, Carnet rumors, mood (`warm` / `ominous`).
- `src/ai/llmBridge.ts` — Hybrid Gemini Live + offline French local brain (`sendToYann`, `sendToKatell`).

### Engines (`src/engine/`)
- `src/engine/tps/useTpsController.ts` — Exploration movement, expanded bounds (`x ∈ [-68, +68], z ∈ [-42, +118]`), colliders, `BRIDGES` walkability, `[E]` interactions, spatial audio & region discovery triggers (~10 Hz).
- `src/engine/nautical/useBoatController.ts` — Breton boat 4-point buoyancy, wind/current drift, rowing cadence QTE.
- `src/engine/battle/battleController.ts` — *Expedition 33* / *FF7*-inspired reactive turn-based combat with parry/dodge timing, slow-motion hit-stop, and 2-phase boss (*Le Sonneur Englouti d'Ys*).
- `src/engine/battle/useBattleCamera.ts` — Camera director for `CLASS_SELECT`, `RITUAL_QTE`, `DIALOGUE` (Yann & Katell), `BATTLE`, and the 4.2s `BEACON_CUTSCENE`.
- `src/engine/audio/musicEngine.ts` — Seamless loop & crossfade player for the 6 FluidSynth studio MP3s.
- `src/engine/audio/soundEngine.ts` — Procedural SFX + `updateSpatialAmbience(x, z)` crossfading hamlet hearth, highland creek, and Atlantic surf/gales.
- `src/engine/shaders/bdMaterials.ts` — Cel-shaded/inked toon materials, world-space painterly terrain shader with inland-to-coast biome grading, ocean & creek stream shaders (`createCreekStreamShaderMaterial`), sky dome.
- `src/engine/shaders/BdPostProcess.tsx` — Pen-and-ink Sobel edge outlines, shadow cross-hatching, and selective painterly bloom.

### 3D Scene (`src/scene/`)
- `src/scene/GameCanvas.tsx` — R3F `<Canvas>` entry mounting world, rigs, NPCs, combat, VFX, and post-processing (`far: 280`).
- `src/scene/CrozonCove.tsx` — `170 × 200` terrain mesh (centered at `z = 28`), curved *Ruisseau de Ker-Ys* stream ribbon, Atlantic ocean plane (scoped to `z < 26`), Ruined Chapel, Menhir, Dolmen, Drowned Spires of Ys, dynamic inland-to-coast fog/rain, shadow frustum tracking, mounts `<CrozonCountryside />`.
- `src/scene/CrozonCountryside.tsx` — *Hameau de Ker-Ys* (3 mossy granite cottages, crackling stone hearth & cauldron, well, cart, crossroads signpost, *murets*), Mossy Stone Arch Bridge, *Tumulus des Landes* & 8 megaliths + western trilithon arch, `stele_hamlet` & `stele_barrow`, 14 gnarled inland trees, 1,200 GPU wind-animated flora tufts.
- `src/scene/CrozonFloraAndRocks.tsx` — Coastal gnarled oaks/pines, grass/fern/heather tufts, cleaved mossy Dolmen, 3 coastal steles, and shared tree builder (`buildTreesFromSpecs`).
- `src/scene/characterLoader.ts` — `GLTFLoader` + Painterly PBR-Ink enhancer + `preloadAllCharacterModels()` + `BoneOverlaySlot` zero-accumulation helpers.
- `src/scene/PlayerRig.tsx`, `src/scene/YannNpc.tsx`, `src/scene/KatellNpc.tsx` — Rigged Blender `SkinnedMesh` hosts with `THREE.AnimationMixer` and bounded `BoneOverlaySlot` Look-At IK.
- `src/scene/BoatEntity.tsx` — Moored/sailable Breton barque.
- `src/scene/WraithEntities.tsx` — *Spectre du Voile*, dual-layer *Ombre d'Ys*, and *Le Sonneur Englouti d'Ys*.
- `src/scene/BattleVfxStage.tsx` — 8 bespoke 3D runic spell spectacles and combat impacts.
- `src/scene/characterMeshes.ts`, `src/scene/characterTextures.ts` — Legacy procedural helpers retained by scene dependencies.

### UI (`src/ui/`)
- `src/ui/ClassSelectScreen.tsx` — Class cards + right-side Live 3D Showcase viewport.
- `src/ui/DiegeticHud.tsx` — Dark-iron HUD, top bearing compass, gothic *Dark Souls*-style Region Discovery Banner, player-centered scrolling full-world `170 × 200` circular minimap, `X/5` relics.
- `src/ui/BattleHud.tsx` — Reactive turn-based commands, Élan pips, parry/dodge prompts.
- `src/ui/DialoguePanel.tsx` — Cinematic 3D dialogue layout for both Yann and Katell (upper 56% open, Katell herbal full-heal button, hybrid AI text input).
- `src/ui/SangFroidQte.tsx`, `src/ui/MenhirQteOverlay.tsx` — Tension & runic alignment QTE overlays.
- `src/ui/LogbookDrawer.tsx`, `src/ui/SettingsModal.tsx`, `src/ui/VictoryOverlay.tsx` — *Carnet de Bord* (`X/5` steles/relics), graphics quality (`low`/`medium`/`high`) & audio settings, victory screen.

### Asset Pipelines (`scripts/`) & Packaged Public Assets (`public/`)
- `scripts/generate_char_textures.py` — Generates 45 1024px painterly PBR texture/normal PNGs into `/tmp/pab_char_pbr_textures/`.
- `scripts/blender_build_characters.py` — Builds the 4 heroes + Yann (`hero_*.glb`, `npc_yann.glb`).
- `scripts/blender_build_katell.py` — Builds *Katell la Guérisseuse* (`npc_katell.glb`, `46,882 tris`).
- `scripts/compose_score.py` — FluidSynth + FluidR3_GM + FFmpeg orchestral score renderer.
- `public/models/` (18 MB total): `hero_garde_menhir.glb` (`4.0M`), `hero_passeur_ecume.glb` (`2.9M`), `hero_barde_tisseur.glb` (`2.9M`), `hero_ombrier_yeun.glb` (`2.6M`), `npc_yann.glb` (`2.5M`), `npc_katell.glb` (`2.7M`).
- `public/audio/` (3.6 MB total): `theme_exploration.mp3`, `theme_battle.mp3`, `theme_boss_phase2.mp3`, `stinger_menhir.mp3`, `stinger_parry_counter.mp3`, `stinger_victory.mp3`.
- `public/art/` (16 MB total): `cliff-menhir.jpeg`, `cove-boat.jpeg`, `dolmen-combat.jpeg`, `ritual-menhir.jpeg`, `yann-tavern.jpeg` (matching the 7 Project Resource uploads).

---

## 4. World Geography & Coordinate Contract (`170 × 200`, `z: -72..+128`)

### Inland Countryside (`z > 24`)
| Landmark | Coordinates `(x, y, z)` | Notes |
| --- | --- | --- |
| `playerSpawn` | `(-2.0, 9.2, 100.5)` | *Hameau de Ker-Ys* green & Live 3D Showcase |
| `hamletHearth` | `(2.2, 9.2, 95.8)` | Crackling stone firepit & steaming cauldron |
| `katellPos` | `(4.4, 9.2, 94.8)` | *Katell la Guérisseuse* (`npc_katell.glb`) |
| `hamletSignpost` | `(-4.2, 9.2, 89.2)` | `[E]` fast-travel to `coveOverlook` |
| `creekBridge` | `(-4.0, 8.2, 73.2)` | `BRIDGES[0]`: `x ∈ [-6.8, -1.2]`, `z ∈ [69.0, 77.4]`, `deckY: 8.2` |
| *Ruisseau de Ker-Ys* | `getCreekCenterZ(x)` | `73.2 + sin(x * 0.085) * 3.2`, water at `y = 6.75m` |
| `barrowTumulus` | `(-16.5, 8.1, 54.5)` | Battle clearing at `(-8.0, 56.5, yaw 1.35)` |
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
- **5 Relics d'Ys:** Includes V8's `torc_tumulus` (*Torc du Tumulus*: `+1` starting Élan at battle start).

---

## 5. Critical Engineering Invariants & Pitfalls (Do Not Regress!)

1. **No Head-Spin Bug (`BoneOverlaySlot`):**
   - NEVER write `.rotation.[xyz] +=` on animated `SkinnedMesh` bones after `mixer.update(dt)` — unkeyed/paused bones accumulate rotations at 60 FPS (*Exorcist* spinning head/cloak bug).
   - Always use `BoneOverlaySlot` helpers in `src/scene/characterLoader.ts` (`restoreBoneOverlay` before `mixer.update`, snapshot post-mixer quaternion, multiply strictly clamped local Euler).
2. **GitHub Pages `BASE_URL`:**
   - `vite.config.ts` sets `base: './'`. ALWAYS load public assets with `${import.meta.env.BASE_URL}...` — never hardcoded `/models/`, `/audio/`, or `/art/`.
3. **GLSL ES `smoothstep`:**
   - Never write `smoothstep(hi, lo, x)` (undefined behavior on WebGL/SwiftShader — caused white ocean flood). Always write `(1.0 - smoothstep(lo, hi, x))`.
4. **Three.js / R3F Hygiene:**
   - Guard `geo.index ? geo.toNonIndexed() : geo`.
   - Conditionally omit `undefined` `map` / `bumpMap` keys on materials.
   - Zero object allocations inside `useFrame`.
   - Dispose created geometries, textures, and materials on unmount.
   - Avoid tiny floating sphere particles (e.g., breath puffs) — `BdPostProcess` Sobel depth outlines turn them into grey floating dots.
5. **Camera Framing & Lighting:**
   - Always verify terrain clearance and player-vs-camera separation in `useBattleCamera.ts` (for Katell dialogue, player stands at `(1.4, 97.6)` and camera settles near `(2.85, 10.64, 96.45)` so the hero never clips into the lens).
   - Keep `CLASS_SELECT` showcase hero unobstructed in the open right ~45% clear of left UI cards.
   - Offset the belt lantern `PointLight` outward/downward (`intensity ~1.65`) to avoid orange washout on PBR armor.
6. **Blender 4.0 Character Contract:**
   - Exact 24 unified deform bones: `Root`, `Hips`, `Spine`, `Spine1`, `Chest`, `Neck`, `Head`, `Shoulder_L/R`, `UpperArm_L/R`, `ForeArm_L/R`, `Hand_L/R`, `Thigh_L/R`, `Shin_L/R`, `Foot_L/R`, `CloakTop`, `CloakMid`, `CloakHem`.
   - Exact 3 sockets: `LanternSocket`, `WeaponSocket`, `BackWeaponSocket`.
   - Soles cleanly at `Y = 0`, facing **`+Z`** in Three.js, baked vertex cavity AO in `COLOR_0`.
   - Keep generated temporary PNG textures in `/tmp/pab_char_pbr_textures/` (do **not** commit `/tmp` artifacts).
7. **FluidSynth Audio Contract:**
   - Keep `synth.reverb.width = 0.90` (never `14.0`, which causes stereo phase inversion).
8. **QA & Deploy Workflow:**
   - Confirm `npx tsc --noEmit && npm run build` exits `0`.
   - Run headless Playwright QA against `http://localhost:5173` checking **`0` console errors, `0` console warnings, `0` WebGL/shader/GLB/audio errors**, and visually inspect screenshots (wait enough RAF frames for cameras to settle under SwiftShader).
   - Commit cleanly (no `/tmp` files or stray `tsconfig.tsbuildinfo`), push to `origin main`, and run `gh run watch` on **Deploy GitHub Pages** until `conclusion: "success"`.
