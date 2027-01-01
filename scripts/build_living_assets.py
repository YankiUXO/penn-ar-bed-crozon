#!/usr/bin/env python3
"""
Extended Franco-Belgian BD HD-2D living-world asset builder for Penn ar Bed: Crozon.

Extends the biome atlas in public/biomes/crozon_coast/ without modifying original
props_atlas.* or losing GIDs 1..16 of tiles_albedo.webp:
  - Preserves rows 0-1 (GIDs 1..16) from HEAD:public/biomes/crozon_coast/tiles_albedo.webp
    (falling back to the current file on disk) and appends seamless GIDs 17..32 in rows 2-3.
  - Recomputes tiles_normal.webp across all 32 active tiles (leaving rows 4-7 flat slate).
  - Updates tiles_meta.json (uvOrigin: "top-left") preserving GIDs 1..16 verbatim.
  - Extracts, cleans, normalizes, and shelf-packs 36 new BD props into:
      props_ext_atlas.webp (2048x2048 RGBA, <= 1.0 MB)
      props_ext_normal.webp (1024x1024 RGB)
      props_ext_atlas.json (metadata with occluder/hasChimney/hasWindows/isSeaProp/solidRadius)
  - Builds fx_anim_sheet.webp (512x512 RGBA, 4x4 grid, <= 95 KB):
      row 0: hearth/campfire flame loop (4 frames)
      row 1: torch/brazier flame + drifting sparks loop (4 frames)
      row 2: European herring gull (wings up, mid, down, perched right)
      row 3: Atlantic breaking wave white sea surf foam splash (4 frames)
"""

from __future__ import annotations

import argparse
import io
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from process_bd_art import (  # noqa: E402
    compute_normal_map,
    compute_tile_normal_atlas,
    detect_pivot,
    edge_bleed_rgba,
    extract_white_bg_cutout,
    find_raw,
    make_seamless_tile,
    normalize_ink_contours,
    pack_shelf_atlas,
    remove_border_slivers,
    remove_interior_white_pockets,
    save_webp,
    save_webp_under_budget,
    split_2x2,
    split_2x2_props,
)

REPO_ROOT = SCRIPT_DIR.parent
BIOME_DIR = REPO_ROOT / "public" / "biomes" / "crozon_coast"
DEFAULT_RAW_DIR = Path("/home/antigravity/.gemini/jetski/brain/446fcafc3490599408cfd18419446f74")

# Row 2 (GIDs 17..24) and Row 3 (GIDs 25..32)
EXT_TILE_DEFS: list[tuple[int, str, str, bool]] = [
    (17, "cobble_alley", "cobble", True),
    (18, "cobble_plaza_flagstone", "cobble", True),
    (19, "stone_stairs_ns", "cobble", True),
    (20, "stone_stairs_ew", "cobble", True),
    (21, "quay_granite", "cobble", True),
    (22, "slipway_cobble", "cobble", True),
    (23, "shingle_pebbles", "sand", True),
    (24, "tidal_pools", "sand", True),
    (25, "coastal_grass", "turf", True),
    (26, "gorse_moor", "turf", True),
    (27, "garden_soil", "dirt", True),
    (28, "packed_lane", "dirt", True),
    (29, "cliff_strata", "rock", True),
    (30, "cliff_wet_kelp", "rock", True),
    (31, "timber_deck", "wood", True),
    (32, "ancient_paving", "rubble", True),
]

# 9 sheets × 4 props = 36 exact propIds
PROP_SHEETS: list[tuple[str, tuple[str, str, str, str]]] = [
    ("ext_props_1", ("longere_slate", "fisherman_house_tall", "cottage_gable", "boathouse_shed")),
    ("ext_props_2", ("wreck_hull_shelter", "forge_awning", "ruined_watchtower", "calvaire_breton")),
    ("ext_props_3", ("stone_well", "stone_wall_h", "stone_wall_v", "village_cart")),
    ("ext_props_4", ("street_lantern", "clothesline_post", "barrels_crates", "signpost_wood")),
    ("ext_props_5", ("beached_skiff", "fishing_nets_rack", "lobster_traps", "fish_stall")),
    ("ext_props_6", ("maritime_pine", "gnarled_apple_tree", "windswept_cypress", "woodpile_shed")),
    ("ext_props_7", ("gorse_bush", "coastal_ferns", "cliff_crag", "driftwood_log")),
    ("ext_props_8", ("sea_arch", "sea_needle", "shipwreck_ribs", "cardinal_beacon")),
    ("ext_props_9", ("reef_cluster", "kelp_bed", "parish_gravestones", "stone_bench_fence")),
]

EXT_PROP_META: dict[str, dict[str, Any]] = {
    # Sheet 1: buildings A
    "longere_slate": {
        "sizeM": [10.8, 6.2], "sway": 0.0, "castShadow": True,
        "occluder": True, "hasChimney": True, "hasWindows": True, "isSeaProp": False, "solidRadius": 2.0,
        "openHoles": False, "preserveGlow": "amber", "targetPx": 400, "pocketsMinPx": 0,
    },
    "fisherman_house_tall": {
        "sizeM": [6.4, 8.6], "sway": 0.0, "castShadow": True,
        "occluder": True, "hasChimney": True, "hasWindows": True, "isSeaProp": False, "solidRadius": 1.55,
        "openHoles": False, "preserveGlow": "amber", "targetPx": 380, "pocketsMinPx": 0,
    },
    "cottage_gable": {
        "sizeM": [7.2, 6.4], "sway": 0.0, "castShadow": True,
        "occluder": True, "hasChimney": True, "hasWindows": True, "isSeaProp": False, "solidRadius": 1.65,
        "openHoles": False, "preserveGlow": "amber", "targetPx": 360, "pocketsMinPx": 0,
    },
    "boathouse_shed": {
        "sizeM": [8.0, 6.0], "sway": 0.0, "castShadow": True,
        "occluder": True, "hasChimney": False, "hasWindows": True, "isSeaProp": False, "solidRadius": 1.6,
        "openHoles": False, "preserveGlow": "amber", "targetPx": 360, "pocketsMinPx": 0,
    },
    # Sheet 2: buildings B & structures
    "wreck_hull_shelter": {
        "sizeM": [7.4, 5.2], "sway": 0.0, "castShadow": True,
        "occluder": True, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 1.5,
        "openHoles": False, "preserveGlow": "none", "targetPx": 350, "pocketsMinPx": 0,
    },
    "forge_awning": {
        "sizeM": [6.8, 6.8], "sway": 0.0, "castShadow": True,
        "occluder": True, "hasChimney": True, "hasWindows": False, "isSeaProp": False, "solidRadius": 1.4,
        "openHoles": True, "preserveGlow": "amber", "targetPx": 360, "pocketsMinPx": 18,
    },
    "ruined_watchtower": {
        "sizeM": [6.6, 8.8], "sway": 0.0, "castShadow": True,
        "occluder": True, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 1.8,
        "openHoles": False, "preserveGlow": "none", "targetPx": 370, "pocketsMinPx": 0,
    },
    "calvaire_breton": {
        "sizeM": [3.2, 6.6], "sway": 0.0, "castShadow": True,
        "occluder": True, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.7,
        "openHoles": True, "preserveGlow": "none", "targetPx": 310, "pocketsMinPx": 12,
    },
    # Sheet 3: village square & walls
    "stone_well": {
        "sizeM": [3.2, 3.8], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.9,
        "openHoles": True, "preserveGlow": "none", "targetPx": 270, "pocketsMinPx": 14,
    },
    "stone_wall_h": {
        "sizeM": [4.8, 2.0], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": False, "preserveGlow": "none", "targetPx": 260, "pocketsMinPx": 0,
    },
    "stone_wall_v": {
        "sizeM": [3.6, 3.2], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": False, "preserveGlow": "none", "targetPx": 260, "pocketsMinPx": 0,
    },
    "village_cart": {
        "sizeM": [4.2, 2.8], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.8,
        "openHoles": True, "preserveGlow": "none", "targetPx": 270, "pocketsMinPx": 10,
    },
    # Sheet 4: street life
    "street_lantern": {
        "sizeM": [1.8, 4.4], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": True, "preserveGlow": "amber", "targetPx": 260, "pocketsMinPx": 10,
    },
    "clothesline_post": {
        "sizeM": [4.4, 3.2], "sway": 0.45, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": False, "preserveGlow": "none", "targetPx": 280, "pocketsMinPx": 0,
    },
    "barrels_crates": {
        "sizeM": [3.0, 2.4], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": False, "preserveGlow": "none", "targetPx": 240, "pocketsMinPx": 0,
    },
    "signpost_wood": {
        "sizeM": [1.8, 3.2], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": False, "preserveGlow": "none", "targetPx": 230, "pocketsMinPx": 0,
    },
    # Sheet 5: harbor & fishing
    "beached_skiff": {
        "sizeM": [5.4, 3.0], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.9,
        "openHoles": False, "preserveGlow": "none", "targetPx": 300, "pocketsMinPx": 0,
    },
    "fishing_nets_rack": {
        "sizeM": [4.6, 3.6], "sway": 0.15, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": True, "preserveGlow": "none", "targetPx": 300, "pocketsMinPx": 8,
    },
    "lobster_traps": {
        "sizeM": [3.2, 2.4], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": True, "preserveGlow": "none", "targetPx": 250, "pocketsMinPx": 8,
    },
    "fish_stall": {
        "sizeM": [4.8, 4.4], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.8,
        "openHoles": False, "preserveGlow": "none", "targetPx": 310, "pocketsMinPx": 0,
    },
    # Sheet 6: trees & garden
    "maritime_pine": {
        "sizeM": [6.8, 7.6], "sway": 0.35, "castShadow": True,
        "occluder": True, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": True, "preserveGlow": "none", "targetPx": 370, "pocketsMinPx": 10,
    },
    "gnarled_apple_tree": {
        "sizeM": [6.4, 5.8], "sway": 0.35, "castShadow": True,
        "occluder": True, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": True, "preserveGlow": "none", "targetPx": 350, "pocketsMinPx": 10,
    },
    "windswept_cypress": {
        "sizeM": [5.2, 7.8], "sway": 0.35, "castShadow": True,
        "occluder": True, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": True, "preserveGlow": "none", "targetPx": 360, "pocketsMinPx": 10,
    },
    "woodpile_shed": {
        "sizeM": [4.2, 3.6], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.7,
        "openHoles": True, "preserveGlow": "none", "targetPx": 270, "pocketsMinPx": 12,
    },
    # Sheet 7: flora & rock
    "gorse_bush": {
        "sizeM": [2.8, 2.2], "sway": 0.5, "castShadow": False,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": True, "preserveGlow": "none", "targetPx": 230, "pocketsMinPx": 8,
    },
    "coastal_ferns": {
        "sizeM": [2.6, 2.2], "sway": 0.5, "castShadow": False,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": True, "preserveGlow": "none", "targetPx": 230, "pocketsMinPx": 8,
    },
    "cliff_crag": {
        "sizeM": [6.4, 5.4], "sway": 0.0, "castShadow": True,
        "occluder": True, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 1.4,
        "openHoles": False, "preserveGlow": "none", "targetPx": 320, "pocketsMinPx": 0,
    },
    "driftwood_log": {
        "sizeM": [3.8, 2.2], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": False, "preserveGlow": "none", "targetPx": 250, "pocketsMinPx": 0,
    },
    # Sheet 8: sea rocks & wrecks
    "sea_arch": {
        "sizeM": [11.5, 8.8], "sway": 0.0, "castShadow": True,
        "occluder": True, "hasChimney": False, "hasWindows": False, "isSeaProp": True, "solidRadius": 2.4,
        "openHoles": True, "preserveGlow": "none", "targetPx": 410, "pocketsMinPx": 20,
    },
    "sea_needle": {
        "sizeM": [6.2, 10.2], "sway": 0.0, "castShadow": True,
        "occluder": True, "hasChimney": False, "hasWindows": False, "isSeaProp": True, "solidRadius": 1.6,
        "openHoles": False, "preserveGlow": "none", "targetPx": 370, "pocketsMinPx": 0,
    },
    "shipwreck_ribs": {
        "sizeM": [8.2, 5.2], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": True, "solidRadius": 1.8,
        "openHoles": True, "preserveGlow": "none", "targetPx": 340, "pocketsMinPx": 10,
    },
    "cardinal_beacon": {
        "sizeM": [3.6, 8.4], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": True, "solidRadius": 0.9,
        "openHoles": True, "preserveGlow": "none", "targetPx": 330, "pocketsMinPx": 8,
    },
    # Sheet 9: sea & parish
    "reef_cluster": {
        "sizeM": [6.2, 3.6], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": True, "solidRadius": 1.5,
        "openHoles": False, "preserveGlow": "none", "targetPx": 290, "pocketsMinPx": 0,
    },
    "kelp_bed": {
        "sizeM": [4.8, 2.8], "sway": 0.3, "castShadow": False,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": True, "solidRadius": 0.0,
        "openHoles": True, "preserveGlow": "none", "targetPx": 260, "pocketsMinPx": 8,
    },
    "parish_gravestones": {
        "sizeM": [3.8, 3.4], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": True, "preserveGlow": "none", "targetPx": 270, "pocketsMinPx": 10,
    },
    "stone_bench_fence": {
        "sizeM": [4.2, 2.8], "sway": 0.0, "castShadow": True,
        "occluder": False, "hasChimney": False, "hasWindows": False, "isSeaProp": False, "solidRadius": 0.0,
        "openHoles": True, "preserveGlow": "none", "targetPx": 270, "pocketsMinPx": 12,
    },
}


def load_original_tiles_and_meta() -> tuple[list[Image.Image], list[dict[str, Any]]]:
    """Load exact GIDs 1..16 pixels from git HEAD (idempotent) or current tiles_albedo.webp."""
    albedo_path = BIOME_DIR / "tiles_albedo.webp"
    meta_path = BIOME_DIR / "tiles_meta.json"

    raw_bytes: bytes | None = None
    try:
        res = subprocess.run(
            ["git", "show", "HEAD:public/biomes/crozon_coast/tiles_albedo.webp"],
            cwd=REPO_ROOT,
            check=True,
            capture_output=True,
        )
        raw_bytes = res.stdout
    except (subprocess.CalledProcessError, FileNotFoundError):
        raw_bytes = None

    if raw_bytes:
        src_atlas = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
        print("  Loaded GIDs 1..16 verbatim from git HEAD:tiles_albedo.webp")
    else:
        src_atlas = Image.open(albedo_path).convert("RGB")
        print("  Loaded GIDs 1..16 from disk tiles_albedo.webp")

    base_meta_raw: str | None = None
    try:
        res_m = subprocess.run(
            ["git", "show", "HEAD:public/biomes/crozon_coast/tiles_meta.json"],
            cwd=REPO_ROOT,
            check=True,
            capture_output=True,
        )
        base_meta_raw = res_m.stdout.decode("utf-8")
    except (subprocess.CalledProcessError, FileNotFoundError):
        base_meta_raw = None

    meta_obj = json.loads(base_meta_raw) if base_meta_raw else json.loads(meta_path.read_text(encoding="utf-8"))
    base_entries = [t for t in meta_obj["tiles"] if int(t["gid"]) <= 16]
    assert len(base_entries) == 16, f"Expected 16 base tiles, found {len(base_entries)}"

    orig_tiles: list[Image.Image] = []
    for idx in range(16):
        col = idx % 8
        row = idx // 8
        orig_tiles.append(src_atlas.crop((col * 128, row * 128, (col + 1) * 128, (row + 1) * 128)))
    return orig_tiles, base_entries


def extract_sea_foam_cutout(img: Image.Image) -> Image.Image:
    """
    Extract white/pale-cyan Atlantic wave foam crests from a flat dark blue-slate (#18303b)
    studio background with smooth translucent spray alpha and spill un-multiplication.
    """
    rgb = np.array(img.convert("RGB"), dtype=np.float32)
    h, w, _ = rgb.shape
    border = np.concatenate([rgb[0, :], rgb[-1, :], rgb[:, 0], rgb[:, -1]], axis=0)
    bg_rgb = np.median(border, axis=0)
    bg_lum = float(0.299 * bg_rgb[0] + 0.587 * bg_rgb[1] + 0.114 * bg_rgb[2])

    diff = rgb - bg_rgb[None, None, :]
    dist = np.sqrt(np.sum(diff * diff, axis=2))
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]

    # Foam droplets and icy crest highlights are substantially brighter than #18303b.
    # Dark #0d1114 ink accents that outline the wave crest are slightly darker than #18303b
    # but sit right next to bright foam!
    bright_alpha = np.clip((dist - 16.0) / 70.0, 0.0, 1.0)
    lum_alpha = np.clip((lum - (bg_lum + 8.0)) / 56.0, 0.0, 1.0)
    alpha = np.maximum(bright_alpha * 0.85, lum_alpha)

    # Preserve dark ink contours immediately bordering opaque foam body
    is_foam = lum > (bg_lum + 38.0)
    near_foam = is_foam.copy()
    for _ in range(3):
        p = np.pad(near_foam, 1, mode="constant", constant_values=False)
        near_foam = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    is_ink = (lum < bg_lum - 12.0) & near_foam
    alpha = np.where(is_ink, np.maximum(alpha, 0.92), alpha)

    # Softly remove faint background JPEG noise
    alpha[alpha < 0.08] = 0.0
    # Boost core bright foam pixels to crisp opacity
    core = lum > (bg_lum + 82.0)
    alpha = np.where(core, np.clip(alpha * 1.25, 0.0, 1.0), alpha)

    # Un-multiply dark blue-slate spill from semi-transparent bright foam edges
    fg = rgb.copy()
    semi = (alpha > 0.05) & (alpha < 0.95) & (~is_ink)
    if np.any(semi):
        a_s = np.maximum(alpha[semi], 0.25)[:, None]
        fg_s = (rgb[semi] - (1.0 - alpha[semi, None]) * bg_rgb[None, :]) / a_s
        fg[semi] = np.clip(fg_s, 0.0, 255.0)

    rgba = np.dstack([
        np.clip(fg, 0, 255).astype(np.uint8),
        np.clip(alpha * 255.0, 0, 255).astype(np.uint8),
    ])

    # Trim tightly around foam plume
    ys, xs = np.nonzero(rgba[..., 3] > 20)
    if len(xs) > 0:
        pad = 3
        x0 = max(0, int(xs.min()) - pad)
        y0 = max(0, int(ys.min()) - pad)
        x1 = min(w, int(xs.max()) + 1 + pad)
        y1 = min(h, int(ys.max()) + 1 + pad)
        rgba = rgba[y0:y1, x0:x1]

    rgba = edge_bleed_rgba(rgba, passes=4, alpha_thresh=16)
    return Image.fromarray(rgba, mode="RGBA")


def extract_flame_cutout(img: Image.Image) -> Image.Image:
    """
    Extract stylized BD flame sprites from pure white without letting border floodfill
    leak up into the open pale cream-yellow inner flame core (where R - B >> 12).
    """
    rgb = np.array(img.convert("RGB"), dtype=np.uint8)
    h, w, _ = rgb.shape
    f = rgb.astype(np.float32)
    border = np.concatenate([f[0, :], f[-1, :], f[:, 0], f[:, -1]], axis=0)
    bg_rgb = np.median(border, axis=0)

    lum = 0.299 * f[..., 0] + 0.587 * f[..., 1] + 0.114 * f[..., 2]
    cmax = np.max(f, axis=2)
    cmin = np.min(f, axis=2)
    sat = np.where(cmax > 1.0, (cmax - cmin) / np.maximum(cmax, 1.0), 0.0)
    dist_bg = np.sqrt(np.sum((f - bg_rgb[None, None, :]) ** 2, axis=2))
    warmth = f[..., 0] - f[..., 2]

    # Strictly neutral bright white only: keep warm cream cores (R-B >= 14) fully opaque!
    bg_cand = (dist_bg < 34.0) & (lum > 236.0) & (sat < 0.065) & (warmth < 14.0)

    is_bg = np.zeros((h, w), dtype=bool)
    from collections import deque
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            if bg_cand[y, x] and not is_bg[y, x]:
                is_bg[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if bg_cand[y, x] and not is_bg[y, x]:
                is_bg[y, x] = True
                q.append((y, x))
    while q:
        cy, cx = q.popleft()
        if cy > 0 and not is_bg[cy - 1, cx] and bg_cand[cy - 1, cx]:
            is_bg[cy - 1, cx] = True
            q.append((cy - 1, cx))
        if cy + 1 < h and not is_bg[cy + 1, cx] and bg_cand[cy + 1, cx]:
            is_bg[cy + 1, cx] = True
            q.append((cy + 1, cx))
        if cx > 0 and not is_bg[cy, cx - 1] and bg_cand[cy, cx - 1]:
            is_bg[cy, cx - 1] = True
            q.append((cy, cx - 1))
        if cx + 1 < w and not is_bg[cy, cx + 1] and bg_cand[cy, cx + 1]:
            is_bg[cy, cx + 1] = True
            q.append((cy, cx + 1))

    alpha = np.where(is_bg, 0.0, 1.0).astype(np.float32)

    # Smooth 2px anti-aliased edge un-multiplication
    bg_dilated = is_bg.copy()
    for _ in range(2):
        p = np.pad(bg_dilated, 1, mode="constant", constant_values=True)
        bg_dilated = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    fringe = (~is_bg) & bg_dilated & (sat < 0.14) & (lum > 180.0) & (warmth < 24.0)
    if np.any(fringe):
        a_est = np.clip((248.0 - lum[fringe]) / 96.0, 0.0, 1.0)
        alpha[fringe] = a_est
        a_safe = np.maximum(a_est, 0.25)[:, None]
        fg = (f[fringe] - (1.0 - a_est[:, None]) * bg_rgb[None, :]) / a_safe
        f[fringe] = np.clip(fg, 0.0, 255.0)

    alpha[alpha < 0.08] = 0.0
    rgb_norm = normalize_ink_contours(np.clip(f, 0, 255).astype(np.uint8), strength=0.30)
    rgba = np.dstack([rgb_norm, np.clip(alpha * 255.0, 0, 255).astype(np.uint8)])
    rgba = trim_rgba_np(rgba, pad=2)
    rgba = edge_bleed_rgba(rgba, passes=4, alpha_thresh=18)
    return Image.fromarray(rgba, mode="RGBA")


def trim_rgba_np(rgba: np.ndarray, pad: int = 4) -> np.ndarray:
    h, w, _ = rgba.shape
    ys, xs = np.nonzero(rgba[..., 3] > 20)
    if len(xs) == 0:
        return rgba
    x0 = max(0, int(xs.min()) - pad)
    y0 = max(0, int(ys.min()) - pad)
    x1 = min(w, int(xs.max()) + 1 + pad)
    y1 = min(h, int(ys.max()) + 1 + pad)
    return rgba[y0:y1, x0:x1]


def trim_rgba(cutout: Image.Image, pad: int = 4) -> Image.Image:
    return Image.fromarray(trim_rgba_np(np.array(cutout, dtype=np.uint8), pad=pad), mode="RGBA")


def build_tiles(raw_dir: Path, preview_dir: Path | None) -> tuple[int, int]:
    print("\n=== 1. Extending Biome Tile Atlas to 32 active GIDs (Rows 0-3) ===")
    orig_tiles, orig_meta = load_original_tiles_and_meta()

    q1 = split_2x2(Image.open(find_raw(raw_dir, "ext_tiles_1")))
    q2 = split_2x2(Image.open(find_raw(raw_dir, "ext_tiles_2")))
    q3 = split_2x2(Image.open(find_raw(raw_dir, "ext_tiles_3")))
    q4 = split_2x2(Image.open(find_raw(raw_dir, "ext_tiles_4")))
    plaza_tile = Image.open(find_raw(raw_dir, "tile_plaza_flagstone"))

    raw_ext = [
        q1[0], plaza_tile, q1[2], q1[3],  # 17..20
        q2[0], q2[1], q2[2], q2[3],       # 21..24
        q3[0], q3[1], q3[2], q3[3],       # 25..28
        q4[0], q4[1], q4[2], q4[3],       # 29..32
    ]

    atlas = Image.new("RGB", (1024, 1024), (28, 34, 38))
    all_tiles: list[Image.Image] = list(orig_tiles)
    for idx, t in enumerate(orig_tiles):
        col = idx % 8
        row = idx // 8
        atlas.paste(t, (col * 128, row * 128))

    tiles_meta: list[dict[str, Any]] = list(orig_meta)
    for offset, (src_q, (gid, name, group, walkable)) in enumerate(zip(raw_ext, EXT_TILE_DEFS)):
        idx = 16 + offset
        horiz_only = name == "timber_deck"
        if name in ("stone_stairs_ns", "stone_stairs_ew"):
            bf = 0.16
        elif name in ("cobble_plaza_flagstone", "quay_granite"):
            bf = 0.18
        else:
            bf = 0.22
        tile_im = make_seamless_tile(src_q, target=128, blend_frac=bf, horizontal_only=horiz_only)
        tile_im = Image.fromarray(normalize_ink_contours(np.array(tile_im, dtype=np.uint8), strength=0.18), mode="RGB")
        all_tiles.append(tile_im)
        col = idx % 8
        row = idx // 8
        atlas.paste(tile_im, (col * 128, row * 128))
        tiles_meta.append({
            "gid": gid,
            "id": name,
            "group": group,
            "walkable": walkable,
            "col": col,
            "row": row,
            "uv": [round(col / 8.0, 4), round(row / 8.0, 4), 0.125, 0.125],
        })

    # Verify rows 0-1 in the composed RGB atlas match original pixels identically
    orig_top = np.array(Image.new("RGB", (1024, 256)), dtype=np.uint8)
    for idx, t in enumerate(orig_tiles):
        col = idx % 8
        row = idx // 8
        orig_top[row * 128:(row + 1) * 128, col * 128:(col + 1) * 128] = np.array(t, dtype=np.uint8)
    composed_top = np.array(atlas.crop((0, 0, 1024, 256)), dtype=np.uint8)
    assert np.array_equal(orig_top, composed_top), "Rows 0-1 were altered before encoding!"

    # Encode tiles_albedo.webp with lossless first check? Check budget!
    albedo_path = BIOME_DIR / "tiles_albedo.webp"
    # High quality sharp_yuv keeps ink & rows 0-1 virtually lossless at ~115 KB.
    # Let's check exact PSNR against original rows 0-1 after encode!
    albedo_bytes = save_webp(atlas, albedo_path, quality=88, sharp_yuv=True)
    reloaded_top = np.array(Image.open(albedo_path).convert("RGB").crop((0, 0, 1024, 256)), dtype=np.float32)
    diff = np.mean((reloaded_top - orig_top.astype(np.float32)) ** 2)
    psnr = 99.0 if diff < 1e-6 else float(10.0 * np.log10((255.0 ** 2) / diff))
    print(f"  tiles_albedo.webp={albedo_bytes/1024:6.1f} KB (rows 0-1 PSNR vs HEAD: {psnr:.1f} dB)")

    normal_im = compute_tile_normal_atlas(all_tiles, tile_size=128, strength=2.0, blur_radius=0.7)
    norm_bytes = save_webp(normal_im, BIOME_DIR / "tiles_normal.webp", quality=80)
    print(f"  tiles_normal.webp={norm_bytes/1024:6.1f} KB (32 active tiles, rows 4-7 slate)")

    meta_json = {
        "biome": "crozon_coast",
        "atlasSize": [1024, 1024],
        "tileSize": 128,
        "columns": 8,
        "rows": 8,
        "uvOrigin": "top-left",
        "tiles": tiles_meta,
    }
    (BIOME_DIR / "tiles_meta.json").write_text(json.dumps(meta_json, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # Optional 2x2 seamless tiling check sheet
    if preview_dir is not None:
        preview_dir.mkdir(parents=True, exist_ok=True)
        grid = Image.new("RGB", (4 * 264, 4 * 264), (16, 22, 26))
        for i, t in enumerate(all_tiles[16:]):
            gx = (i % 4) * 264 + 4
            gy = (i // 4) * 264 + 4
            for ty in range(2):
                for tx in range(2):
                    grid.paste(t, (gx + tx * 128, gy + ty * 128))
        grid.save(preview_dir / "tiles_ext_2x2_check.png")

    return albedo_bytes, norm_bytes


def build_props_ext_atlas(raw_dir: Path, preview_dir: Path | None) -> tuple[int, int]:
    print("\n=== 2. Extracting & Packing 36 Extended BD Props Atlas (2048x2048 RGBA <= 1.0 MB) ===")
    raw_props: dict[str, Image.Image] = {}
    for sheet_prefix, names in PROP_SHEETS:
        sheet = Image.open(find_raw(raw_dir, sheet_prefix))
        quads = split_2x2_props(sheet)
        for name, q in zip(names, quads):
            raw_props[name] = q

    # Clean baked static pale-grey smoke puff above forge_awning chimney (live engine draws animated smoke)
    fa_arr = np.array(raw_props["forge_awning"].convert("RGB"), dtype=np.uint8)
    fa_lum = 0.299 * fa_arr[..., 0] + 0.587 * fa_arr[..., 1] + 0.114 * fa_arr[..., 2]
    smoke_mask = np.zeros(fa_lum.shape, dtype=bool)
    smoke_mask[:85, 290:] = fa_lum[:85, 290:] > 175.0
    fa_arr[smoke_mask] = [255, 255, 255]
    raw_props["forge_awning"] = Image.fromarray(fa_arr, mode="RGB")

    assert len(raw_props) == 36, f"Expected 36 props, got {len(raw_props)}"
    assert set(raw_props.keys()) == set(EXT_PROP_META.keys()), "Prop key mismatch!"

    cutouts: dict[str, Image.Image] = {}
    pivots: dict[str, float] = {}
    for prop_id, raw_im in raw_props.items():
        meta = EXT_PROP_META[prop_id]
        cut = extract_white_bg_cutout(
            raw_im,
            open_holes=bool(meta["openHoles"]),
            preserve_glow=str(meta["preserveGlow"]),
            trim=False,
            pad=0,
        )
        pmin = int(meta.get("pocketsMinPx", 0))
        if pmin > 0:
            cut = remove_interior_white_pockets(cut, min_px=pmin)
        cut = remove_border_slivers(cut, border_px=10, max_frac=0.04)
        cut = trim_rgba(cut, pad=4)

        target_px = int(meta["targetPx"])
        ratio = target_px / float(max(cut.width, cut.height))
        nw = max(32, int(round(cut.width * ratio)))
        nh = max(32, int(round(cut.height * ratio)))
        cut = cut.resize((nw, nh), Image.Resampling.LANCZOS)
        cut = Image.fromarray(edge_bleed_rgba(np.array(cut, dtype=np.uint8), passes=3, alpha_thresh=18), mode="RGBA")
        _, py = detect_pivot(cut)
        pivots[prop_id] = py
        cutouts[prop_id] = cut

    atlas, rects = pack_shelf_atlas(cutouts, atlas_size=2048, pad=8)

    atlas_path = BIOME_DIR / "props_ext_atlas.webp"
    a_bytes, used_q = save_webp_under_budget(
        atlas,
        atlas_path,
        max_bytes=1000 * 1024,
        qualities=((84, 86), (80, 82), (76, 78), (72, 74), (68, 72), (64, 70), (60, 68)),
    )
    assert a_bytes <= 1024 * 1024, f"props_ext_atlas.webp exceeds 1.0 MB ({a_bytes} bytes)"

    normal_full = compute_normal_map(atlas, strength=2.6, blur_radius=0.8)
    normal_1k = normal_full.resize((1024, 1024), Image.Resampling.LANCZOS)
    n_bytes = save_webp(normal_1k, BIOME_DIR / "props_ext_normal.webp", quality=78)

    atlas_meta: dict[str, Any] = {"uvOrigin": "top-left"}
    for prop_id in EXT_PROP_META:
        x, y, tw, th = rects[prop_id]
        meta = EXT_PROP_META[prop_id]
        atlas_meta[prop_id] = {
            "uv": [round(x / 2048.0, 5), round(y / 2048.0, 5), round(tw / 2048.0, 5), round(th / 2048.0, 5)],
            "sizeM": meta["sizeM"],
            "pivotY": pivots[prop_id],
            "sway": meta["sway"],
            "castShadow": meta["castShadow"],
            "occluder": meta["occluder"],
            "hasChimney": meta["hasChimney"],
            "hasWindows": meta["hasWindows"],
            "isSeaProp": meta["isSeaProp"],
            "solidRadius": meta["solidRadius"],
        }

    (BIOME_DIR / "props_ext_atlas.json").write_text(json.dumps(atlas_meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"  props_ext_atlas.webp={a_bytes/1024:6.1f} KB (q={used_q}), props_ext_normal.webp={n_bytes/1024:5.1f} KB, {len(rects)} props packed")

    # Save dark-teal background visual QC sheet so white traps/fringes stand out immediately
    if preview_dir is not None:
        preview_dir.mkdir(parents=True, exist_ok=True)
        bg = Image.new("RGBA", atlas.size, (34, 62, 74, 255))
        bg.alpha_composite(atlas)
        bg.convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS).save(preview_dir / "props_ext_on_teal.png")

    return a_bytes, n_bytes


def place_in_cell(
    cutout: Image.Image,
    cell_size: int,
    scale: float,
    align: str = "bottom",
    bottom_margin: int = 6,
) -> Image.Image:
    nw = max(4, int(round(cutout.width * scale)))
    nh = max(4, int(round(cutout.height * scale)))
    if nw > cell_size - 6:
        r = (cell_size - 6) / float(nw)
        nw, nh = int(round(nw * r)), int(round(nh * r))
    if nh > cell_size - (bottom_margin + 4):
        r = (cell_size - (bottom_margin + 4)) / float(nh)
        nw, nh = int(round(nw * r)), int(round(nh * r))
    resized = cutout.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (cell_size, cell_size), (0, 0, 0, 0))
    ox = (cell_size - nw) // 2
    oy = (cell_size - bottom_margin - nh) if align == "bottom" else (cell_size - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return Image.fromarray(edge_bleed_rgba(np.array(canvas, dtype=np.uint8), passes=4, alpha_thresh=18), mode="RGBA")


def build_fx_anim_sheet(raw_dir: Path, preview_dir: Path | None) -> int:
    print("\n=== 3. Building 4x4 FX Animation Sheet (512x512 RGBA <= 95 KB) ===")
    cell = 128
    sheet = Image.new("RGBA", (cell * 4, cell * 4), (0, 0, 0, 0))

    # Row 0: hearth flame loop (4 frames, amber core strictly preserved)
    hearth_quads = split_2x2_props(Image.open(find_raw(raw_dir, "fx_hearth_fire")))
    hearth_cuts = [extract_flame_cutout(q) for q in hearth_quads]
    h_max = max(max(c.width, c.height) for c in hearth_cuts)
    h_scale = (cell * 0.90) / float(max(1, h_max))
    for col, c in enumerate(hearth_cuts):
        sheet.paste(place_in_cell(c, cell, h_scale, align="bottom", bottom_margin=6), (col * cell, 0))

    # Row 1: torch/brazier flame + sparks loop (keep tiny detached sparks & opaque warm core)
    torch_quads = split_2x2_props(Image.open(find_raw(raw_dir, "fx_torch_fire")))
    torch_cuts = [extract_flame_cutout(q) for q in torch_quads]
    t_max = max(max(c.width, c.height) for c in torch_cuts)
    t_scale = (cell * 0.88) / float(max(1, t_max))
    for col, c in enumerate(torch_cuts):
        sheet.paste(place_in_cell(c, cell, t_scale, align="bottom", bottom_margin=6), (col * cell, cell))

    # Row 2: seagulls (0=up, 1=mid, 2=down, 3=perched right). NEVER open_holes=True!
    gull_quads = split_2x2_props(Image.open(find_raw(raw_dir, "fx_seagulls")))
    gull_cuts = [
        trim_rgba(remove_border_slivers(extract_white_bg_cutout(q, open_holes=False, preserve_glow="none", trim=False, pad=0), 8, 0.02), 2)
        for q in gull_quads
    ]
    fly_max = max(max(c.width, c.height) for c in gull_cuts[:3])
    fly_scale = (cell * 0.88) / float(max(1, fly_max))
    for col in range(3):
        sheet.paste(place_in_cell(gull_cuts[col], cell, fly_scale, align="center", bottom_margin=4), (col * cell, cell * 2))
    perch = gull_cuts[3]
    perch_scale = (cell * 0.78) / float(max(1, max(perch.width, perch.height)))
    sheet.paste(place_in_cell(perch, cell, perch_scale, align="bottom", bottom_margin=8), (3 * cell, cell * 2))

    # Row 3: breaking Atlantic white sea surf foam crests extracted from flat #18303b
    foam_quads = split_2x2(Image.open(find_raw(raw_dir, "fx_sea_foam")))
    foam_cuts = [extract_sea_foam_cutout(q) for q in foam_quads]
    f_max = max(max(c.width, c.height) for c in foam_cuts)
    f_scale = (cell * 0.92) / float(max(1, f_max))
    for col, c in enumerate(foam_cuts):
        sheet.paste(place_in_cell(c, cell, f_scale, align="bottom", bottom_margin=6), (col * cell, cell * 3))

    out_path = BIOME_DIR / "fx_anim_sheet.webp"
    fx_bytes, used_q = save_webp_under_budget(
        sheet,
        out_path,
        max_bytes=95 * 1024,
        qualities=((86, 88), (82, 84), (78, 80), (74, 78), (70, 74), (66, 70)),
    )
    assert fx_bytes <= 95 * 1024, f"fx_anim_sheet.webp exceeds 95 KB ({fx_bytes} bytes)"
    print(f"  fx_anim_sheet.webp={fx_bytes/1024:6.1f} KB (q={used_q}, 512x512 RGBA)")

    if preview_dir is not None:
        preview_dir.mkdir(parents=True, exist_ok=True)
        bg = Image.new("RGBA", sheet.size, (32, 58, 70, 255))
        bg.alpha_composite(sheet)
        bg.convert("RGB").save(preview_dir / "fx_anim_on_teal.png")

    return fx_bytes


def verify_outputs() -> None:
    print("\n=== 4. Verification Summary ===")
    tiles_meta = json.loads((BIOME_DIR / "tiles_meta.json").read_text(encoding="utf-8"))
    props_meta = json.loads((BIOME_DIR / "props_ext_atlas.json").read_text(encoding="utf-8"))
    prop_keys = [k for k in props_meta.keys() if k != "uvOrigin"]
    required_fields = {
        "uv", "sizeM", "pivotY", "sway", "castShadow",
        "occluder", "hasChimney", "hasWindows", "isSeaProp", "solidRadius",
    }
    for k in prop_keys:
        missing = required_fields - set(props_meta[k].keys())
        assert not missing, f"Prop {k} missing fields: {missing}"

    assert len(tiles_meta["tiles"]) == 32, f"Expected 32 tiles, got {len(tiles_meta['tiles'])}"
    assert len(prop_keys) == 36, f"Expected 36 props, got {len(prop_keys)}"
    assert tiles_meta["uvOrigin"] == "top-left"
    assert props_meta["uvOrigin"] == "top-left"

    files = [
        "tiles_albedo.webp", "tiles_normal.webp", "tiles_meta.json",
        "props_ext_atlas.webp", "props_ext_normal.webp", "props_ext_atlas.json",
        "fx_anim_sheet.webp",
    ]
    for fn in files:
        p = BIOME_DIR / fn
        im_info = ""
        if fn.endswith(".webp"):
            with Image.open(p) as im:
                im_info = f" ({im.size[0]}x{im.size[1]} {im.mode})"
        print(f"  {fn:24s}: {p.stat().st_size / 1024:7.1f} KB{im_info}")
    print(f"  Active tiles : {len(tiles_meta['tiles'])}")
    print(f"  Ext props    : {len(prop_keys)}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build extended living-world HD-2D assets")
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR)
    parser.add_argument("--preview-dir", type=Path, default=DEFAULT_RAW_DIR / "scratch" / "qc_previews")
    args = parser.parse_args()

    build_tiles(args.raw_dir, args.preview_dir)
    build_props_ext_atlas(args.raw_dir, args.preview_dir)
    build_fx_anim_sheet(args.raw_dir, args.preview_dir)
    verify_outputs()


if __name__ == "__main__":
    main()
