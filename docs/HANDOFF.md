# PENN-AR-BED : LE VOILE D'YS — V2 HD-2D Developer Handoff Guide

This document describes the **V2 HD-2D Reboot (*« La Veille de Crozon »* + *« Pointe de Pen-Hir »* Extension)** on branch `v2-hd2d-reboot` (V15 3D TPS archived intact on `main` and tagged `v15-3d-legacy`).

---

## 1. Architecture Summary

- **Paradigm:** Single WebGL2 `<Canvas>` running **pure vanilla Three.js** (`@react-three/fiber` & `@react-three/drei` removed) with two resident scenes toggled in `0 ms` through a **`250 ms` ink-wash page-turn transition**, plus **race-free dynamic multi-zone switching** (`crozon_rade ↔ pen_hir` with full `.dispose()` cleanup and LRU VRAM plateau under `128 MB`):
  1. **Oblique Narrow-FOV HD-2D World (`Hd2dWorldScene.ts`):** `fov: 28°`, pitch `42°`, zero pointer-lock (`ZQSD`/`WASD` + Gamepad + mouse click), driven by **6-layer Tiled `.tmj` JSON maps** (`ground`, `elevation` `0..4` auto-extruding Breton granite cliff skirts, `decals`, `props`, `lights_fx`, `gameplay`). Outdoor NPCs, forage, secrets, hazards, whirlpools (`vec4 uWhirlpools[2]`), `stele`, and `exit_zone` beacon buoys are dynamically spawned & filtered by `map.zoneId`.
  2. **Animated 2.5D Franco-Belgian BD Plates (`Plate25dScene.ts`):** Full-bleed illustrated plates (`base.webp` + `fx_mask.webp` + `scene.json`) for interiors (`yann_tavern`), vistas (`cove_boat`, `cliff_menhir`, `pen_hir_cliffs`), rituals (`ritual_menhir`), and clean empty combat arenas (`dolmen_combat`, `sea_battle`, `pen_hir_combat`).
- **Playable Content (`v2-hd2d-reboot`):**
  - **2 Playable HD-2D Zones (`160×160 m` each):** **Rade de Crozon** (Havre de Ker-Ys, Îlot de la Chapelle, Promontoire du Menhir) & **Pointe de Pen-Hir** (East landing, Chenal des Tas de Pois with 2 whirlpools & fog bank, cliffside ramp, summit seal `pen_hir_seal` awarding `ecaille_pen_hir` & unlocking the `'yeun_elez'` post-slice preview).
  - **4 Playable Hero Classes (`VERTICAL_SLICE_CLASS_IDS`):** `garde-menhir`, `passeur-ecume`, `barde-tisseur` (`[R]` *Accord d'Apaisement*: `-12` Veil calm, zero free heal), and `ombrier-yeun` (`[R]` *Foulée du Voile*: instant spectral cache reveal + `+1` Essence bonus).
  - **Core Loop (*Dredge × Darkest Dungeon*):** Veil Pressure (`Crachin`/`Grain`/`Glas` with fractional carry-over decay), Lantern Oil, Hull Pips + Bilge Water + Swell Cadence Combo (`×1..×3`), Unbanked Expedition Hold, Soft Shipwreck (`50%` unbanked loss; XP/Relics/Rank/Cards/Upgrades always safe), and 6 Havre Upgrades.
  - **3× Snappier Reactive Combat (`battleController.ts`):** ~`5.5–6.5 s` rounds, instant parry cancel, **Break-Chain (`+1 PA`)**, wired weapon forge `atkMultiplierBonus` (`+15%/+30%/+45%`), **Tactical Retreat**, arena badges (`DOLMEN` / `EN MER` / `PEN-HIR`), `PEN_HIR_INTENT_POOLS`, and flat zero-submenu command bar (`BattleHud.tsx`).
  - **Unified Multi-NPC & *Monkey Island* Roast System:** **11 Breton NPCs** (`yann`, `katell`, `gwenole`, `erwan`, `soazig`, `loic`, `rozenn`, `corentin`, `gwenola`, **`malo`**, **`nolwenn`**, plus post-slice `ronan`) and **51 unique Comeback Cards** (`8` starter + `43` unlockable).
  - **Hybrid LLM Orchestration (`src/ai/roastLlmEngine.ts` + `workers/roast-proxy/`):** Default `offline` (`0` external requests). Supports `offline | proxy | gemini | openai_compatible | anthropic | ollama`, `VITE_ROAST_PROXY_URL` (`DEFAULT_ROAST_PROXY_URL`), `6500 ms` `AbortController`, `x-goog-api-key` header (zero `?key=`), hardened bracket-tag stripping, and a zero-dependency Cloudflare Worker proxy (`16 KiB` body cap, `3200` `maxOutputTokens`, 11-NPC batch ready).

---

## 2. Commands

```bash
npm install
npm run dev          # http://localhost:5173
npx tsc --noEmit && npm run build
npm run preview      # http://localhost:4173
npm run build:itch   # builds dist/ and writes /tmp/penn-ar-bed-crozon-v2-hd2d-itch.zip
```

**Deployed Cloudflare Worker URL (baked as `DEFAULT_ROAST_PROXY_URL` fallback, `offline` still default):**
- `https://penn-ar-bed-roast-proxy.yann-kergourlay.workers.dev` (`GEMINI_API_KEY` stored as Cloudflare `secret_text`)

**Optional build-time Worker URL override:**
```bash
VITE_ROAST_PROXY_URL="https://penn-ar-bed-roast-proxy.<compte>.workers.dev" npm run build
```

**Asset pipelines (`python3-pil`, `python3-numpy`, `webp`):**
```bash
/usr/bin/python3 scripts/process_bd_art.py       # cutout matte, 4px edge-bleed, seamless tiles, periodic normals, fx_mask, atlas, cwebp
/usr/bin/python3 scripts/build_pass2_assets.py   # Pass 2 BD trimsheet, repacked atlases, rigged boat parts, BD markers
/usr/bin/python3 scripts/generate_crozon_map.py  # regenerates public/maps/crozon_rade.tmj (80×80×2m, 6 layers)
/usr/bin/python3 scripts/generate_pen_hir_map.py # regenerates public/maps/pen_hir.tmj (80×80×2m, 6 layers)
```

**Cloudflare Worker Roast Proxy (`workers/roast-proxy/`):**
```bash
cd workers/roast-proxy
npm run check            # TypeScript strict check
npm run deploy:dry-run   # Dry-run Wrangler bundle
npm run secret:gemini    # Stores GEMINI_API_KEY server-side
npm run deploy           # Publishes live Worker
```

---

## 3. Key Files & Directories

- **Master Plan & Design Docs (`docs/`):**
  - [`docs/ROADMAP.md`](./ROADMAP.md): Full Master Development Plan (**Phases 0 → 6**), audit bug reconciliation, modular refactoring targets, asset pipelines, and Definition of Done per phase.
  - [`docs/GAME_DESIGN_BIBLE.md`](./GAME_DESIGN_BIBLE.md): Locked RPG vision (10–20h+ solo-hero Finistère RPG, 5 Breton domains & 3 postures/class, 1→30+ leveling & talent trees, Écus/inns/equipment economy, reworked verbal jousts + Gemini, 65% land / 35% sea & tides, 5 Acts & factions).
- **Contracts & Content (`src/config/`):** `worldContract.ts`, `npcProfiles.ts`, `roastDeck.ts` (`51` unique cards), `classes.ts` (`4` playable), `progression.ts` (`[0, 120, 300, 550, 880, 1300]`), `forging.ts` (`+15%/+30%/+45%`), `foraging.ts`, `worldSecrets.ts`, `bounties.ts`, `seaEvents.ts`, `atmosphere.ts`.
- **State & Audio (`src/state/`, `src/engine/audio/`):** `gameStore.ts` (`travelToZone`, `completePenHirSeal`, fractional `veilPressureAccum`), `saveSystem.ts` (`SAVE_KEY = 'pab_v2_hd2d_save'`, `SAVE_VERSION = 20`), `eventBus.ts`, `soundEngine.ts`, `musicEngine.ts`.
- **World, Render & AI (`src/engine/world/`, `src/engine/render/`, `src/ai/`):** `assetCache.ts` (zone-aware prefetch + LRU `128 MB`), `tiledLoader.ts`, `hd2dController.ts`, `bdPostPass.ts`, `Building3dFactory.ts`, `WorldLivingActors.ts`, `WorldAtmosphereFx.ts`, `Hd2dWorldScene.ts`, `Plate25dScene.ts`, `GameViewport.tsx` (multi-zone swapper), `roastLlmEngine.ts`.
- **Cloudflare Worker (`workers/roast-proxy/`):** `package.json`, `wrangler.toml`, `README.md`, `src/index.ts`.
- **Assets (`public/`):** `biomes/crozon_coast/`, `maps/{crozon_rade,pen_hir}.tmj`, `scenes/{yann_tavern,cove_boat,cliff_menhir,ritual_menhir,dolmen_combat,sea_battle,pen_hir_cliffs,pen_hir_combat}/`, `characters/{garde-menhir,passeur-ecume,barde-tisseur,ombrier-yeun,garde_cairn,hurleur_voile,lame_brume,boss_sonneur_ys,boat}/`, `npcs/{yann,katell,gwenole,erwan,soazig,loic,rozenn,corentin,gwenola,malo,nolwenn}/`, `world/finistere_parchment_map.png`, `audio/`, `art/`.

---

## 4. Next Development Steps

All upcoming work is tracked sequentially in [`docs/ROADMAP.md`](./ROADMAP.md):
- **Immediate next milestone:** **Phase 0** (audit bug reconciliation, `vitest` + content contract validator, multi-slot saves, and modular refactors of `battleController.ts`, `soundEngine.ts`, and `gameStore.ts`).
- **Core vertical polish (Phases 1–4):** Combat overhaul (mechanics + animations + VFX + 2.5D sea), leveling 1→30+ / talent trees / Écus economy, reworked verbal jousts + default Gemini Worker, and full Act I (Crozon peninsula) visual/audio overhaul.
- **Grand Finistère expansion & Release (Phases 5–6):** Navigable Iroise Sea, ship evolution, tide cycle, Acts II–V (Islands, Huelgoat/Landévennec, Yeun Elez, Monts d'Arrée, Ruins of Ys), multiple endings, and Endgame.
- **V15 Archive:** Preserved untouched on git tag `v15-3d-legacy`.
