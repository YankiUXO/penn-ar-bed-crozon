# PENN-AR-BED : LE VOILE D'YS — External Assets Drop-In & Playtest Spec (V15)

This guide defines the exact drop-in specifications for creators adding **external DAW regional music** or **custom Blender GUI / Mixamo 3D character rigs**, plus the **V15 Human Playtest Checklist**.

All runtime paths resolve relative to `${import.meta.env.BASE_URL}` (`base: './'` in `vite.config.ts`) with **zero external runtime network requests**.

---

## 1. External DAW / Regional Music Drop-In Spec

`src/engine/audio/musicEngine.ts` reads `public/audio/tracks.json` once at startup and crossfades smoothly between dual audio decks as the player moves between regions, shelters, menus, and combat states. Regional slots marked `"installed": false` automatically fall back to `theme_exploration.mp3` with **zero 404 requests**.

### 1.1 Exact Filenames & `public/audio/tracks.json` Registration

Drop mastered audio files directly into `public/audio/` using these exact filenames:

| Music Context (`setMusicContext`) | Drop-In Filename | Default Fallback (when `installed: false`) | Target Loop Length | Mood & Instrumentation Direction |
| --- | --- | --- | --- | --- |
| `hamlet_tavern` | `public/audio/theme_hamlet.mp3` | `theme_exploration.mp3` | `64–96 s` | **Hameau de Ker-Ys & Taverne *L'Ancre d'Ys*** — Intimate hearth warmth against distant storm rain. Solo Celtic nylon/wire harp, muted wooden flute (*bombarde* kept distant/soft), low cello drone in D Dorian, subtle bowed-string warmth. |
| `pen_hir` | `public/audio/theme_pen_hir.mp3` | `theme_exploration.mp3` | `72–110 s` | **Pointe de Pen-Hir & Tas de Pois** — Exposed Atlantic cliffside awe and salt-whipped isolation. Wide horn/brass fifths, sweeping low strings, sparse hammered dulcimer or harpsichord arpeggios, windswept percussive swells. |
| `yeun_elez` | `public/audio/theme_yeun_elez.mp3` | `theme_exploration.mp3` | `72–110 s` | **Marais du Yeun Elez & Gouffre du Youdig** — Eerie peat-bog dread and ancient *Ankou* threshold. Sub-bass pipe organ pedal, sul-ponticello cello harmonics, distant wordless low choir sighs, sparse metallic chime accents. |
| `brasparts` | `public/audio/theme_brasparts.mp3` | `theme_exploration.mp3` | `64–96 s` | **Mont Saint-Michel de Brasparts** — Solemn highland sanctuary above the cloud deck. Sacred liturgical pipe organ chords, hushed monastic choir, warm brass/bronze resonance hinting at the summit bell. |
| `roch_ruz` | `public/audio/theme_roch_ruz.mp3` | `theme_exploration.mp3` | `72–110 s` | **Roc'h Ruz & Roc'h Trévézel (Monts d'Arrée)** — Bleak pale-quartzite summit tension and howling wind. Stark bowed bass ostinato, brittle harpsichord/cimbalom motifs, high solo violin lament, taut timpani pulses. |

Existing bundled tracks (already `"installed": true`):
- `public/audio/theme_exploration.mp3` (Crique de Crozon / menu / default fallback)
- `public/audio/theme_battle.mp3` (Standard / wayside / shrine combat & Boss Phase 1)
- `public/audio/theme_boss_phase2.mp3` (*Le Sonneur Englouti d'Ys* Phase 2)
- `public/audio/stinger_menhir.mp3`, `stinger_parry_counter.mp3`, `stinger_victory.mp3`

**How to activate a dropped-in track:**
1. Copy the mastered `.mp3` (or `.ogg` if updating the path) into `public/audio/`.
2. Open `public/audio/tracks.json` and set `"installed": true` on the matching track entry.
3. Verify in `npm run dev` / `npm run preview` by walking or fast-traveling into that region and checking the Network tab for `200 OK` and `0` console warnings.

### 1.2 Mastering & Encoding Contract

- **Integrated Loudness:** **`-14 LUFS`** (±0.5 LU) with true peak ceiling at **`-1.0 dBTP`** so crossfades with `theme_exploration.mp3` / `theme_battle.mp3` never jump in perceived loudness.
- **Sample Rate:** **`44.1 kHz`** or **`48 kHz`**, stereo (`2` channels).
- **Format & Bitrate:**
  - **Primary (universal browser support):** MP3 CBR/VBR **`128–160 kbps`** (keeps each 90s regional track around `1.4–1.8 MB`).
  - **Optional alternative:** OGG Vorbis q4–q5 (`~128–160 kbps`) if targeting Chrome/Firefox/itch desktop only (note: Safari iOS/macOS Web Audio prefers MP3).
- **Seamless Loop Requirement:**
  - Export with reverb tail wrapped back into the start of the loop (bounce 2× cycles in DAW and slice the second cycle cleanly at zero-crossings) so `audio.loop = true` produces zero clicks or dry restarts.
  - Avoid hard silence at bar 1 beat 1; trim MP3 encoder padding if noticeable (`ffmpeg -i master.wav -c:a libmp3lame -b:a 160k -ar 44100 public/audio/theme_<region>.mp3`).

---

## 2. Blender GUI / Mixamo Drop-In Rig & Animation Contract

All runtime character models load through `src/scene/characterLoader.ts` (`loadCharacterModel`, `registerCustomModelUrl`) using Three.js `GLTFLoader` with `MeshoptDecoder` support and `SkeletonUtils.clone`.

### 2.1 Facing Axes & Grounding

| Category | Model IDs (`public/models/*.glb`) | Blender Forward Axis | glTF / Three.js Forward Axis | Ground Origin |
| --- | --- | --- | --- | --- |
| **Playable Heroes (4)** | `hero_garde_menhir`, `hero_passeur_ecume`, `hero_barde_tisseur`, `hero_ombrier_yeun` | **`+Y`** (`Right = +X`, `Left = -X`) | **`-Z`** | Feet soles at `Y = 0.00m` (`|min_y| < 0.03m`) |
| **NPCs (5)** | `npc_yann`, `npc_katell`, `npc_hermit_brasparts`, `npc_tavern_keeper`, `npc_tavern_sailor` | **`-Y`** (`Right = -X`, `Left = +X`) | **`+Z`** | Feet soles at `Y = 0.00m` (Yann's eyepatch sits on `-X`) |
| **Hovering Enemies & Boss (4)** | `enemy_spectre_voile`, `enemy_ombre_ys`, `enemy_hurleur_voile` *(V15)*, `boss_sonneur_ys` | **`-Y`** | **`+Z`** | Hover base `min_y >= 0.08m` (`>= 0.10m` for legacy wraiths/boss; `>= 0.08m` enforced on all clips for `enemy_hurleur_voile`) |
| **Grounded V15 Enemies (2)** | `enemy_garde_cairn` *(V15)*, `enemy_lame_brume` *(V15)* | **`-Y`** | **`+Z`** | Grounded feet soles `min_y >= 0.00m` (`|min_y| < 0.03m` across all clips) |

### 2.2 Exact Skeleton Contract (24 Deform Bones + 3 Sockets)

Humanoids (all 4 heroes, Yann, Katell, Frère Ronan) use **24 deform bones** plus **3 non-deforming socket bones**:

**24 Deform Bones (`DEFORM_BONES`):**
```
Root
└── Hips
    ├── Spine → Spine1 → Chest
    │   ├── Neck → Head
    │   ├── Shoulder_L → UpperArm_L → ForeArm_L → Hand_L
    │   ├── Shoulder_R → UpperArm_R → ForeArm_R → Hand_R
    │   └── CloakTop → CloakMid → CloakHem
    ├── Thigh_L → Shin_L → Foot_L
    └── Thigh_R → Shin_R → Foot_R
```

**3 Required Socket Bones (`SOCKET_BONES`, `use_deform = False`):**
- **`LanternSocket`** — Parented to `Hips`, positioned cleanly outside the right hip/coat skirt (hosts the glowing Breton storm lantern & runtime light anchor).
- **`WeaponSocket`** — Parented to `Hand_R`, oriented along the active weapon shaft/blade (`PlayerRig.tsx` reads `WeaponSocket` base and tip world positions each frame to drive the V14 weapon trail ribbon and V15 `+1..+3` evolving runic weapon glow!).
- **`BackWeaponSocket`** — Parented to `Chest`, behind the upper back (hosts sheathed weapon / bardic harp when not drawn).

> **Mixamo Retargeting Note:** `characterLoader.ts` uses `findBoneFlexible` (case-insensitive / suffix matching), but for guaranteed zero-drift `WeaponSocket` trails, `LanternSocket` placement, and `BoneOverlaySlot` head-look overlays, retarget Mixamo animations onto the exact 24-bone + 3-socket armature in Blender before exporting `.glb`. **Never** bake scale != `1.0` on armature or meshes (`Ctrl+A` → Apply Rotation & Scale).

### 2.3 Required Animation Clip Names (Exact Case-Sensitive NLA Names)

- **Heroes (`hero_*.glb`, 11 clips):**
  `Idle`, `Walk`, `Run`, `BattleIdle`, `Attack`, `SkillCast`, `Parry`, `Dodge`, `Hurt`, `Ritual`, `Row`
- **Yann (`npc_yann.glb`, 4 clips):**
  `IdleWary`, `IdleTrusting`, `IdleHostile`, `TalkGesture`
- **Katell (`npc_katell.glb`, 3 clips):**
  `IdleWarm`, `IdleOminous`, `TalkWarm`
- **Frère Ronan (`npc_hermit_brasparts.glb`, 3 clips):**
  `Idle`, `Talk`, `BellPrayer`
- **Enemies (`enemy_spectre_voile.glb`, `enemy_ombre_ys.glb`, `enemy_hurleur_voile.glb`, `enemy_garde_cairn.glb`, `enemy_lame_brume.glb`, 6 clips):**
  `Idle`, `Windup`, `Strike`, `Hurt`, `Stagger`, `Death`
  *(V15 bespoke rigs built via `scripts/blender_build_enemies_v15.py`: `enemy_hurleur_voile.glb` `26` bones incl. `WeaponSocket`, emissives `Hurleur_Maw_Emissive` / `Hurleur_Runes_Emissive`; `enemy_garde_cairn.glb` `23` bones incl. `WeaponSocket`, emissives `Cairn_Eyes_Emissive` / `Cairn_Runes_Emissive`; `enemy_lame_brume.glb` `26` bones incl. `WeaponSocket`, emissives `Lame_Eyes_Emissive` / `Lame_BladeRunes_Emissive`; all with `COLOR_0` cavity AO, `image/webp` `<= 1024px`, and `EXT_meshopt_compression`.)*
- **Boss (`boss_sonneur_ys.glb`, 7 clips):**
  `Idle`, `Windup`, `Strike`, `Hurt`, `Stagger`, `Death`, `Phase2Roar`
  *(Boss Phase 2 emissive shift expects material names containing `P2Emissive`: `Boss_BellCage_P2Emissive`, `Boss_BellCracks_P2Emissive`, `Boss_Eyes_P2Emissive`, `Boss_FurnaceCore_P2Emissive`.)*

### 2.4 Materials, Textures & Export Checklist

1. **Vertex Cavity AO (`COLOR_0`):** Bake subtle dark-fantasy crevice AO into a `COLOR_0` vertex color attribute so the painterly BD shader retains hand-inked depth.
2. **Face Roughness Floor:** Keep skin/face roughness values **`>= 188 / 255` (~0.74)** to prevent plastic sheen under storm lighting.
3. **Color Spaces:** Base Color (`map`) and Emissive (`emissiveMap`) in **sRGB**; Normal, Roughness, Metalness, AO in **Non-Color / Linear** (`characterLoader.ts` enforces `SRGBColorSpace` vs `NoColorSpace` at runtime).
4. **Texture Format & Resolution:** Embed **WebP (`image/webp`)** only — max **`1024×1024`** for albedo/normal, **`512×512`** for ORM/emissive, quality `78–84`.
5. **Meshopt Compression (Recommended):** After exporting `.glb` from Blender (`Format: glTF Binary`, `Include: Selected Objects`, `Animation: NLA Tracks`, `Images: WebP`), optimize with `@gltf-transform/cli` or `gltfpack`:
   ```bash
   npx @gltf-transform/cli optimize input.glb public/models/hero_garde_menhir.glb \
     --compress meshopt --texture-compress webp --texture-size 1024
   ```
   `characterLoader.ts` already registers `MeshoptDecoder` from `three/examples/jsm/libs/meshopt_decoder.module.js` with zero external CDN fetches.
6. **Target Per-Model Budget:** Keep heroes/NPCs under `~1.2–2.2 MB` and enemies/boss under `~1.0–1.8 MB` so initial boot stays `< 10 MB` and total `dist/` stays under `30 MB`.

### 2.5 Runtime Verification via `registerCustomModelUrl`

You can hot-test a replacement `.glb` before overwriting `public/models/` by calling `registerCustomModelUrl` in dev code or browser console hook:

```ts
import { registerCustomModelUrl } from './scene/characterLoader';

// Point to a test GLB placed under public/models/test/
registerCustomModelUrl(
  'hero_garde_menhir',
  `${import.meta.env.BASE_URL}models/test/hero_garde_menhir_custom.glb`
);
```

Verify:
- Hero faces away from camera (`-Z`) in exploration and toward enemy in battle; NPCs face the player (`+Z`).
- No head-spin during idle/dialogue (`BoneOverlaySlot` intact).
- Weapon trail ribbon tracks `WeaponSocket` cleanly during `Attack` / `Parry` / melee `SkillCast`.
- `0` WebGL warnings, `0` missing clip fallbacks, `0` console errors.

---

## 3. V15 Human Playtest Checklist

Use this concise checklist during human QA sessions at **`1280×720`** (standard itch.io embed) and **`1920×1080`**.

### 3.1 Boot, Menus & Flow
- [ ] **Illustrated Loading Screen:** Appears immediately during Finistère DEM load + boot asset preload; smooth progress bar reaches 100% with zero layout flash.
- [ ] **Title Screen:** Renders over live stormy 3D Finistère backdrop with V15 crest (`Le Finistère Vivant` / `Édition V15`); **`Continuer`** shows class, Rang, Pierres X/8, Difficulty badge, and timestamp when a save exists; **`Nouvelle Expédition`** enters `ClassSelectScreen`; **`Options`** opens `SettingsModal` directly.
- [ ] **Class Select & Opening Pan:** Switching classes updates the 3D hero live; embarking triggers the ~5.5s **Opening Camera Pan** over Hameau de Ker-Ys with skippable `[Espace]` / `(A)` caption, landing smoothly behind the player.
- [ ] **Clean Diegetic HUD:** Confirm zero debug buttons (`Boss`, `Défier le Voile`, `Changer de classe`) on HUD; top-right bar stays single-line with `Carte`, `Carnet`, `Options`.

### 3.2 Controls, Layouts & Gamepad
- [ ] **AZERTY vs QWERTY:** Toggle layout in `Options`; verify movement (`ZQSD` vs `WASD`) and live HUD/Battle glyphs update immediately everywhere (`DiegeticHud`, `BattleHud`, `SettingsModal`, tutorial cards).
- [ ] **Gamepad Plug & Play:** Connect a standard Xbox/PS/Switch controller — verify glyphs auto-switch from keyboard to Gamepad (`A/B/X/Y/LB/RB/Start/Select`) on first stick/button press and switch back on key/mouse input.
- [ ] **Gamepad Exploration & Battle:** Left stick moves/rows, Right stick orbits camera comfortably, `A` interacts/confirms, `B` dodges/backs out, `LB` toggles lantern, `Y` drinks Cidre, `RB` parries, `X` casts overworld `[R]` spell, `D-pad` navigates battle menus, `Start` opens Options, `Select` opens World Map.
- [ ] **Contextual Diegetic Tutorials:** First-time tutorial cards (`movement`, `interact`, `cidre`, `boat`, `combat_defense`) appear once, auto-dismiss on action or manual dismiss, and stay remembered after reload.

### 3.3 Difficulty Modes, Combat Feel, 1–3 Enemy Synergies & VFX
- [ ] **Récit / Veilleur / Annwn:** Verify timing window scaling (+40% / 1.0x / -15%), enemy damage (-25% / 1.0x / +25%), enemy HP (1.0x / 1.0x / +25%), and earned lowest-difficulty crest on `VictoryOverlay`.
- [ ] **Bespoke V15 Enemy Rigs & 1–3 Formations:** Verify `enemy_hurleur_voile.glb` (*Chant du Voile* shield + bolster + mark), `enemy_garde_cairn.glb` (*Rempart de Cairn* single-target interception), and `enemy_lame_brume.glb` (+1 fast feint follow-up vs marked/afflicted hero) across 1-, 2-, and 3-enemy crescent formations plus Boss Phase II reinforcement (`<= 55% HP`).
- [ ] **Combat Juice:** Check `WeaponSocket` trail ribbons on attacks/skills/parry-counters, evolving `+1..+3` runic weapon glow, directional hit-stop + camera punch on heavy hits, and crisp gold/cyan parry-flash impact burst.

### 3.4 Foraging, Sanctuary Brewing/Forging, Sea Events & Overworld Secrets
- [ ] **Foraging & Sanctuary Craft:** Harvest regional forageables (heather, peat, Iroise salt, orchard apples), open `SanctuaryCraftModal` via Katell, Frère Ronan, or the Tavern Hearth, test **Repos du Sanctuaire** (100% HP + `>=1 Cidre`), brew consumables (capped at 3), and forge weapon upgrades `+1 -> +2 -> +3`.
- [ ] **Nautical Sea Events:** In `BOAT` mode, claim floating salvage buoys (`6`), navigate whirlpools (*Courant spectral*) & fog banks (*Banc de brume*), discover both hidden coves (`2`), and challenge the outer-bay **Sea Guardian Bell-Buoy** (`SEA_GUARDIAN_BUOY`). Verify markers and footer counts on the `[M]` World Map.
- [ ] **Overworld `[R]` Spell & Belt Lantern Secrets:** Cast `[R]` / `(X)` to shatter `fractured_cairn` (`4`) and reveal `spectral_cache` (`4`, also revealed by Belt Lantern proximity), and solve `standing_stones` (`3`) sequences. Verify counters in `LogbookDrawer` and `SettingsModal`.

### 3.5 Narrative, Audio & Endgame
- [ ] **Branching RPG Dialogues:** Talk to **Katell** (hamlet), **Yann** (chapel), and **Frère Ronan** (Brasparts) — verify **Entretien** trees, **Atelier & Brassage** handoff (Katell/Ronan), **Parole libre** tab, and Breton audio motifs.
- [ ] **Audio Balance:** Verify smooth music crossfades (Title/Menu → Exploration → Battle → Boss P2) and balanced storm/SFX mix.
- [ ] **Passe du Large Ending Climax:** Sail through `openSeaGate` after unlocking the passage — verify the 5.5s in-engine boat glide past ignited beacons (and golden storm-break resonance when `trueEndingArmed`), skippable with `[Espace]` / `(A)`, transitioning into `VictoryOverlay`.
- [ ] **Camera Comfort & Pacing:** Confirm zero camera clipping through tavern/chapel walls or terrain hills, smooth frame pacing on High/Medium/Low presets, and `0` console errors / `0` 404s / `0` external requests.
