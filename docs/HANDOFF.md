# PENN-AR-BED : LE VOILE D'YS — V2 HD-2D Developer Handoff Guide

This document describes the **V2 HD-2D Reboot (*« La Veille de Crozon »* Vertical Slice)** on branch `v2-hd2d-reboot` (V15 3D TPS archived intact on `main` and tagged `v15-3d-legacy`).

---

## 1. Architecture Summary

- **Paradigm:** Single WebGL2 `<Canvas>` running **pure vanilla Three.js** (`@react-three/fiber` & `@react-three/drei` removed) with two resident scenes toggled in `0 ms` through a **`250 ms` ink-wash page-turn transition**:
  1. **Oblique Narrow-FOV HD-2D World (`Hd2dWorldScene.ts`):** `fov: 28°`, pitch `42°`, zero pointer-lock (`ZQSD`/`WASD` + Gamepad + mouse click), driven by **6-layer Tiled `.tmj` JSON maps** (`ground`, `elevation` `0..4` auto-extruding Breton granite cliff skirts, `decals`, `props`, `lights_fx`, `gameplay`). Props & characters render via `InstancedMesh` / sprites with `alphaTest: 0.5`, `depthWrite: true`, `transparent: false`, edge-bleed dilation, and matching `customDepthMaterial` for real dynamic lantern silhouettes.
  2. **Animated 2.5D Franco-Belgian BD Plates (`Plate25dScene.ts`):** Full-bleed illustrated plates (`base.webp` + `fx_mask.webp` + `scene.json`) for interiors (`yann_tavern`), vistas (`cove_boat`, `cliff_menhir`), rituals (`ritual_menhir`), and combat (`dolmen_combat`, `sea_battle`) — zero double-inking Sobel / crosshatching in `bdPostPass.ts`.
- **Core Loop (*Dredge × Darkest Dungeon*):** Compact `160×160 m` Havre de Ker-Ys ↔ Rade de Crozon expeditions with **Veil Pressure (`Crachin`/`Grain`/`Glas`)**, **Lantern Oil**, **Hull Pips + Bilge Water + Swell Cadence Combo (`×1..×3`)**, **Unbanked Expedition Hold**, **Soft Shipwreck (`50%` unbanked loss; XP/Relics/Rank/Cards/Upgrades always safe)**, and **6 Havre Upgrades** (`oakHull`, `stormOars`, `prowLantern`, `expandedHold`, `apothecarySatchel`, `lighthouseLit`).
- **3× Snappier Reactive Combat (`battleController.ts`):** ~`5.5–6.5 s` rounds, instant parry cancel, **Break-Chain (`+1 PA`)**, wired weapon forge `atkMultiplierBonus` (`+15%/+30%/+45%`), **Tactical Retreat** (`+20` Veil, `-25%` unbanked cargo), **offshore `sea_battle` plate** (no land teleport), ink-and-gold impact frames, and flat zero-submenu command bar (`BattleHud.tsx`).
- **Unified Multi-NPC & *Monkey Island* Roast System (`NpcDialogueModal.tsx` + `roastDeck.ts` + `roastLlmEngine.ts`):**
  - **9 Vertical Slice Breton NPCs** (`yann`, `katell`, `gwenole`, `erwan`, `soazig`, `loic`, `rozenn`, `corentin`, `gwenola`, plus post-slice `ronan`), driven by `NPC_PROFILES` JSON (`1 portrait + 1 profile`).
  - **45 curated Comeback Cards** (`8` starter + `37` unlockable), Face meter (`-3..+3`), `1×/duel` `SangFroidQte` *Coup de Panache* joker, 1 duel per NPC per expedition cycle, concrete rewards (`Verbe Tranchant` `+1` Turn-1 AP, `-20/-25%` discounts, Portolan secret pins) and maluses (`Risée du Port`, `+20%` surcharges).
  - **Hybrid LLM Orchestration (`src/ai/roastLlmEngine.ts`):** Batch banter refresh on return from expedition (plus offline default with `0` external requests). Supports `offline | proxy | gemini | openai_compatible | anthropic | ollama`, strict `6500 ms` `AbortController` timeout, `x-goog-api-key` header (zero `?key=` URL params), strict JSON schema sanitization, and a deployable Cloudflare Worker in `workers/roast-proxy/`.

---

## 2. Commands

```bash
npm install
npm run dev          # http://localhost:5173
npx tsc --noEmit && npm run build
npm run preview      # http://localhost:4173
npm run build:itch   # builds dist/ and writes /tmp/penn-ar-bed-crozon-v2-hd2d-itch.zip
```

**Asset pipeline (`python3-pil`, `python3-numpy`, `webp`):**
```bash
/usr/bin/python3 scripts/process_bd_art.py       # cutout matte, 4px edge-bleed, seamless tiles, periodic normals, fx_mask, atlas, cwebp
/usr/bin/python3 scripts/generate_crozon_map.py  # regenerates public/maps/crozon_rade.tmj (40×40×4m, 6 layers)
```

**Cloudflare Worker Roast Proxy:** See `workers/roast-proxy/README.md` (`wrangler secret put GEMINI_API_KEY && wrangler deploy`).

---

## 3. Key Files & Directories

- **Contracts & Content (`src/config/`):** `worldContract.ts`, `npcProfiles.ts`, `roastDeck.ts`, `classes.ts` (`VERTICAL_SLICE_CLASS_IDS = ['garde-menhir', 'passeur-ecume']`), `progression.ts` (`[0, 120, 300, 550, 880, 1300]`), `forging.ts` (`+15%/+30%/+45%`), `foraging.ts`, `worldSecrets.ts`, `bounties.ts`, `seaEvents.ts`.
- **State & Audio (`src/state/`, `src/engine/audio/`):** `gameStore.ts` (`EXPLORATION_FOOT | EXPLORATION_BOAT | SCENE_25D | BATTLE_25D`), `saveSystem.ts` (`SAVE_KEY = 'pab_v2_hd2d_save'`, `SAVE_VERSION = 20`), `eventBus.ts`, `soundEngine.ts` (`setAmbienceMix`, Roast/Hull/Impact SFX), `musicEngine.ts`.
- **World, Render & AI (`src/engine/world/`, `src/engine/render/`, `src/ai/`):** `assetCache.ts`, `tiledLoader.ts`, `hd2dController.ts`, `bdPostPass.ts`, `Hd2dWorldScene.ts`, `Plate25dScene.ts`, `GameViewport.tsx`, `roastLlmEngine.ts`.
- **Combat & UI (`src/engine/battle/`, `src/ui/`):** `battleController.ts`, `NpcDialogueModal.tsx`, `BattleHud.tsx`, `DiegeticHud.tsx`, `SanctuaryCraftModal.tsx`, `WorldMapModal.tsx`, `LogbookDrawer.tsx`, `SettingsModal.tsx`, `ClassSelectScreen.tsx`, `SangFroidQte.tsx`, `MenhirQteOverlay.tsx`, `TitleScreen.tsx`, `LoadingScreen.tsx`, `BountyBoardModal.tsx`, `VictoryOverlay.tsx`.
- **Assets (`public/`):** `biomes/crozon_coast/`, `maps/crozon_rade.tmj`, `scenes/{yann_tavern,cove_boat,cliff_menhir,ritual_menhir,dolmen_combat,sea_battle}/`, `characters/{garde-menhir,passeur-ecume,garde_cairn,hurleur_voile,lame_brume,boss_sonneur_ys,boat}/`, `npcs/{yann,katell,gwenole,erwan,soazig,loic,rozenn,corentin,gwenola}/`, `world/finistere_parchment_map.png`, `audio/`, `art/`.

---

## 4. Expanding the Game (Zero Procedural 3D Code)

- **Add a new NPC:** Drop `public/npcs/<id>/{portrait.webp,token.webp}` and add 1 entry to `NPC_PROFILES` in `src/config/npcProfiles.ts` (+ place anchor in `.tmj`).
- **Add a new island / village / biome:** Copy `crozon_rade.tmj` in Tiled (6 layers), drop biome kit (`tiles_albedo/normal.webp`, `props_atlas/normal.webp`, `props_atlas.json`), register the `ZoneId` in `src/config/worldContract.ts` and `unlockedSeaLanes`.
- **Add a new interior / combat plate:** Add `public/scenes/<id>/{base.webp,fx_mask.webp,scene.json}` (`combatSlots` or `hotspots`) and link from a Tiled `exit` / `encounter`.

---

## 5. V2 HD-2D QA Snapshot

- **Build & Packaging:** `npx tsc --noEmit && npm run build && npm run build:itch` → **exit `0`** (`dist/` **`11.43 MB`**, `/tmp/penn-ar-bed-crozon-v2-hd2d-itch.zip` **`10.16 MB`**, `unzip -t` clean).
- **Boot Payload (`vite preview` `:4173`):** **`3.183 MB`** across `35` HTTP responses (well below `3.8 MB` budget; `errors=0`, `warnings=0`, `pageerrors=0`, `failed=0`, `external=0` on both `vite preview` and `vite dev`).
- **Static & Security Checks:** `0` inverted GLSL `smoothstep`, `0` non-5%-step Tailwind opacities, `0` external CDN/font/WASM URLs, `0` `?key=` params in `src/ai/`/`workers/`, `0` `requestPointerLock`, `0` `SphereGeometry`, `0` retired imports.
- **V15 Archive:** Preserved untouched on `main` and git tag `v15-3d-legacy`.

---

## 6. Next Steps (Post-Slice Expansion)

1. Unlock **Pointe de Pen-Hir**, **Marais du Yeun Elez**, **Mont Saint-Michel de Brasparts**, and **Roc'h Ruz** as compact `.tmj` dioramas + 2.5D combat/ritual plates.
2. Reactivate `barde-tisseur` and `ombrier-yeun` (add their 2D `token.webp` + `combat_sheet.webp`).
3. Deploy `workers/roast-proxy/` to Cloudflare Workers (`GEMINI_API_KEY` secret) and wire custom regional music stems (`public/audio/tracks.json`).
4. Run a human playtest pass (gamepad + keyboard, `1280×720` itch.io embed & `1920×1080`) on combat timing, Roast economy, and sailing feel.
