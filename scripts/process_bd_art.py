#!/usr/bin/env python3
"""
Reproducible Franco-Belgian BD 2.5D/HD-2D asset processor for Penn ar Bed: Crozon.

Replaces the legacy Blender asset scripts with a fast PIL + numpy + cwebp pipeline:
  - White-background floodfill alpha cutout extraction with trapped-hole opening,
    glow/rune preservation, #0d1114 ink contour normalization, and 4px RGB edge-bleed
    dilation (prevents dark/white bilinear fringes in WebGL).
  - Bottom-center contact pivot detection.
  - Sobel height-to-normal map generator (*_normal.webp).
  - HSV/color-key fx_mask.webp generator (R=cyan runes, G=amber glow, B=water ripples, A=wind sway).
  - 8x8 tile atlas builder (tiles_albedo.webp, tiles_normal.webp, tiles_meta.json).
  - Shelf-packed props atlas builder (props_atlas.webp <= 1.0 MB, props_normal.webp, props_atlas.json).
  - 3x2 character combat sheet smart gutter splitter + ground-aligned manifest exporter.
  - NPC portrait & token extractor.
  - WebP compression via /usr/bin/cwebp + initial boot-budget & total public/ audit.
"""

from __future__ import annotations

import argparse
import json
import math
import subprocess
import tempfile
from collections import deque
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageFilter

REPO_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DIR = REPO_ROOT / "public"
DEFAULT_RAW_DIR = Path("/home/antigravity/.gemini/jetski/brain/6671d52fd7cc9d2c7b8cd357042b6af2")
CWEBP = "/usr/bin/cwebp"

INK_RGB = np.array([13.0, 17.0, 20.0], dtype=np.float32)  # #0d1114

# Tile definitions (1-based Tiled GID indices matching tiles_meta.json & crozon_rade.tmj)
TILE_DEFS = [
    (1, "ocean_seabed", "water", False),
    (2, "wet_sand", "sand", True),
    (3, "granite_cliff_face", "rock", True),
    (4, "harbor_cobble", "cobble", True),
    (5, "heather_turf", "turf", True),
    (6, "peat_trail", "dirt", True),
    (7, "pier_planks", "wood", True),
    (8, "mossy_rubble", "rubble", True),
    (9, "ocean_foam_var", "water", False),
    (10, "wet_sand_shells", "sand", True),
    (11, "heather_bloom_var", "turf", True),
    (12, "cobble_moss_var", "cobble", True),
    (13, "cliff_lichen_var", "rock", True),
    (14, "peat_puddles_var", "dirt", True),
    (15, "pier_rope_var", "wood", True),
    (16, "rubble_rune_var", "rubble", True),
]

# Prop semantic metadata: sizeM = [widthMeters, heightMeters], sway intensity, castShadow
PROP_META: dict[str, dict[str, Any]] = {
    "cottage": {"sizeM": [6.8, 5.8], "sway": 0.0, "castShadow": True, "openHoles": False, "preserveGlow": "none", "targetPx": 460},
    "tavern": {"sizeM": [9.0, 7.8], "sway": 0.0, "castShadow": True, "openHoles": False, "preserveGlow": "amber", "targetPx": 520},
    "chapel": {"sizeM": [7.8, 8.2], "sway": 0.0, "castShadow": True, "openHoles": True, "preserveGlow": "none", "targetPx": 500},
    "fanal": {"sizeM": [5.6, 8.4], "sway": 0.02, "castShadow": True, "openHoles": True, "preserveGlow": "amber", "targetPx": 500},
    "menhir": {"sizeM": [3.8, 6.8], "sway": 0.0, "castShadow": True, "openHoles": False, "preserveGlow": "cyan", "targetPx": 460},
    "dolmen": {"sizeM": [7.6, 6.2], "sway": 0.0, "castShadow": True, "openHoles": True, "preserveGlow": "cyan", "targetPx": 500},
    "oak": {"sizeM": [7.2, 6.8], "sway": 0.35, "castShadow": True, "openHoles": True, "preserveGlow": "none", "targetPx": 500},
    "sea_stack": {"sizeM": [6.2, 7.0], "sway": 0.0, "castShadow": True, "openHoles": False, "preserveGlow": "none", "targetPx": 460},
    "boulder": {"sizeM": [4.0, 3.0], "sway": 0.0, "castShadow": True, "openHoles": False, "preserveGlow": "none", "targetPx": 360},
    "pier_bollard": {"sizeM": [1.5, 2.0], "sway": 0.0, "castShadow": True, "openHoles": False, "preserveGlow": "none", "targetPx": 280},
    "cairn_intact": {"sizeM": [4.8, 4.0], "sway": 0.0, "castShadow": True, "openHoles": False, "preserveGlow": "none", "targetPx": 420},
    "cairn_rubble": {"sizeM": [5.2, 3.2], "sway": 0.0, "castShadow": True, "openHoles": False, "preserveGlow": "none", "targetPx": 420},
    "spectral_cache": {"sizeM": [2.8, 2.4], "sway": 0.05, "castShadow": True, "openHoles": False, "preserveGlow": "cyan", "targetPx": 360},
    "heather_tuft": {"sizeM": [2.4, 2.0], "sway": 0.55, "castShadow": False, "openHoles": True, "preserveGlow": "none", "targetPx": 320},
    "salvage_chest": {"sizeM": [2.4, 2.0], "sway": 0.0, "castShadow": True, "openHoles": False, "preserveGlow": "none", "targetPx": 320},
    "forge_anvil": {"sizeM": [2.6, 2.4], "sway": 0.0, "castShadow": True, "openHoles": True, "preserveGlow": "none", "targetPx": 340},
    "sea_buoy": {"sizeM": [2.6, 3.6], "sway": 0.25, "castShadow": True, "openHoles": True, "preserveGlow": "amber", "targetPx": 360},
    "hearth_fire": {"sizeM": [2.8, 2.8], "sway": 0.45, "castShadow": False, "openHoles": True, "preserveGlow": "amber", "targetPx": 360},
}


def find_raw(raw_dir: Path, prefix: str) -> Path:
    matches = sorted(raw_dir.glob(f"{prefix}_*.jpg")) + sorted(raw_dir.glob(f"{prefix}_*.png"))
    if not matches:
        raise FileNotFoundError(f"Could not find raw image matching {prefix}_* in {raw_dir}")
    return matches[-1]


def save_webp(img: Image.Image, out_path: Path, quality: int = 82, sharp_yuv: bool = False, alpha_q: int = 90) -> int:
    """Encode PIL Image to WebP using /usr/bin/cwebp with deterministic flags."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
        tmp_png = Path(tf.name)
    try:
        img.save(tmp_png, format="PNG")
        cmd = [CWEBP, "-quiet", "-m", "6", "-q", str(quality)]
        if img.mode == "RGBA":
            cmd += ["-alpha_q", str(alpha_q)]
        if sharp_yuv:
            cmd += ["-sharp_yuv"]
        cmd += [str(tmp_png), "-o", str(out_path)]
        subprocess.run(cmd, check=True)
    finally:
        tmp_png.unlink(missing_ok=True)
    return out_path.stat().st_size


def rgb_to_hsv_np(rgb_u8: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Return H in [0..360), S in [0..1], V in [0..1]."""
    arr = rgb_u8.astype(np.float32) / 255.0
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    cmax = np.maximum(np.maximum(r, g), b)
    cmin = np.minimum(np.minimum(r, g), b)
    delta = cmax - cmin

    h = np.zeros_like(cmax)
    nz = delta > 1e-6
    rm = nz & (cmax == r)
    gm = nz & (cmax == g)
    bm = nz & (cmax == b)
    h[rm] = (60.0 * ((g[rm] - b[rm]) / delta[rm])) % 360.0
    h[gm] = (60.0 * ((b[gm] - r[gm]) / delta[gm] + 2.0)) % 360.0
    h[bm] = (60.0 * ((r[bm] - g[bm]) / delta[bm] + 4.0)) % 360.0

    s = np.where(cmax > 1e-6, delta / np.maximum(cmax, 1e-6), 0.0)
    return h, s, cmax


def edge_bleed_rgba(rgba: np.ndarray, passes: int = 4, alpha_thresh: int = 16) -> np.ndarray:
    """Dilate RGB color values outward into transparent texels to eliminate bilinear fringes in WebGL."""
    out = rgba.copy()
    rgb = out[..., :3].astype(np.float32)
    valid = out[..., 3] > alpha_thresh

    for _ in range(passes):
        # 8-neighbor average of valid pixels into invalid neighbors
        acc_rgb = np.zeros_like(rgb)
        acc_w = np.zeros(valid.shape, dtype=np.float32)
        h, w = valid.shape
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                weight = 1.0 if (dx == 0 or dy == 0) else 0.7
                sy0 = max(0, -dy)
                sy1 = h - max(0, dy)
                sx0 = max(0, -dx)
                sx1 = w - max(0, dx)
                ty0 = max(0, dy)
                ty1 = h - max(0, -dy)
                tx0 = max(0, dx)
                tx1 = w - max(0, -dx)
                nv = valid[sy0:sy1, sx0:sx1]
                acc_rgb[ty0:ty1, tx0:tx1] += rgb[sy0:sy1, sx0:sx1] * (nv[..., None] * weight)
                acc_w[ty0:ty1, tx0:tx1] += nv * weight

        fill_mask = (~valid) & (acc_w > 0)
        if not np.any(fill_mask):
            break
        rgb[fill_mask] = acc_rgb[fill_mask] / acc_w[fill_mask, None]
        valid = valid | fill_mask

    out[..., :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    return out


def normalize_ink_contours(rgb_u8: np.ndarray, strength: float = 0.35) -> np.ndarray:
    """Subtly harmonize dark ink contours toward canonical #0d1114."""
    arr = rgb_u8.astype(np.float32)
    lum = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]
    ink_mask = np.clip((48.0 - lum) / 34.0, 0.0, 1.0) * strength
    arr = arr * (1.0 - ink_mask[..., None]) + INK_RGB[None, None, :] * ink_mask[..., None]
    return np.clip(arr, 0, 255).astype(np.uint8)


def extract_white_bg_cutout(
    img: Image.Image,
    open_holes: bool = False,
    preserve_glow: str = "none",  # "none" | "cyan" | "amber"
    trim: bool = True,
    pad: int = 4,
) -> Image.Image:
    """
    Extract crisp alpha cutout from a flat near-white studio background using:
      1) Border floodfill of near-white low-saturation background pixels.
      2) Optional trapped pure-white hole removal for lattices/foliage/arches.
      3) Soft anti-aliased fringe un-multiplication (with cyan/amber glow preservation).
      4) #0d1114 ink contour normalization.
      5) 4px RGB edge-bleed dilation.
    """
    rgb = np.array(img.convert("RGB"), dtype=np.uint8)
    h, w, _ = rgb.shape
    f = rgb.astype(np.float32)

    # Estimate background color from extreme border pixels
    border = np.concatenate([f[0, :], f[-1, :], f[:, 0], f[:, -1]], axis=0)
    bg_rgb = np.median(border, axis=0)

    lum = 0.299 * f[..., 0] + 0.587 * f[..., 1] + 0.114 * f[..., 2]
    cmax = np.max(f, axis=2)
    cmin = np.min(f, axis=2)
    sat = np.where(cmax > 1.0, (cmax - cmin) / np.maximum(cmax, 1.0), 0.0)
    dist_bg = np.sqrt(np.sum((f - bg_rgb[None, None, :]) ** 2, axis=2))

    # Candidate background pixels: very bright and nearly neutral white/grey
    bg_cand = (dist_bg < 44.0) & (lum > 224.0) & (sat < 0.11)

    # Also treat faint cyan/amber halos on white as penetrable if preserve_glow != none
    if preserve_glow == "cyan":
        cyan_glow = (f[..., 2] - f[..., 0] > 14) & (f[..., 1] - f[..., 0] > 10) & (lum > 180)
        bg_cand = bg_cand | (cyan_glow & (lum > 228))
    elif preserve_glow == "amber":
        amber_glow = (f[..., 0] - f[..., 2] > 14) & (lum > 218)
        bg_cand = bg_cand | (amber_glow & (lum > 236))

    # 4-connected BFS floodfill from all border pixels
    is_bg = np.zeros((h, w), dtype=bool)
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

    # Optional pure-white trapped-hole punch for open-lattice props (trees, arches, flame curls, cages)
    if open_holes:
        pure_white = (~is_bg) & (lum > 243.0) & (sat < 0.045) & (dist_bg < 16.0)
        is_bg = is_bg | pure_white
    else:
        # Even for characters/solid props, punch strictly pure #fcfcfc trapped pockets (e.g. between arm & waist)
        ultra_white = (~is_bg) & (lum > 250.0) & (sat < 0.025) & (dist_bg < 8.0)
        # Filter tiny 1-3px specular dots via simple erosion/check: only remove components >= 12 px
        visited = np.zeros((h, w), dtype=bool)
        ys, xs = np.nonzero(ultra_white)
        for sy, sx in zip(ys.tolist(), xs.tolist()):
            if visited[sy, sx]:
                continue
            comp = [(sy, sx)]
            visited[sy, sx] = True
            idx = 0
            while idx < len(comp):
                py, px = comp[idx]
                idx += 1
                for ny, nx in ((py - 1, px), (py + 1, px), (py, px - 1), (py, px + 1)):
                    if 0 <= ny < h and 0 <= nx < w and ultra_white[ny, nx] and not visited[ny, nx]:
                        visited[ny, nx] = True
                        comp.append((ny, nx))
            if len(comp) >= 18:
                for py, px in comp:
                    is_bg[py, px] = True

    alpha = np.where(is_bg, 0.0, 1.0).astype(np.float32)

    # Anti-aliased fringe un-multiplication in a 2px band bordering the background
    bg_dilated = is_bg.copy()
    for _ in range(2):
        p = np.pad(bg_dilated, 1, mode="constant", constant_values=True)
        bg_dilated = (
            p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
        )
    fringe = (~is_bg) & bg_dilated
    # Dark ink edges stay opaque; bright neutral fringe becomes smoothly transparent
    fringe_neutral = fringe & (sat < 0.14) & (lum > 140.0)
    if np.any(fringe_neutral):
        a_est = np.clip((244.0 - lum[fringe_neutral]) / 120.0, 0.0, 1.0)
        alpha[fringe_neutral] = a_est
        # Un-multiply white background spill to kill bright halo!
        a_safe = np.maximum(a_est, 0.25)[:, None]
        fg = (f[fringe_neutral] - (1.0 - a_est[:, None]) * bg_rgb[None, :]) / a_safe
        f[fringe_neutral] = np.clip(fg, 0.0, 255.0)

    # Special soft luminous fringe preservation for cyan rune wisps / amber lantern glow
    if preserve_glow == "cyan":
        glow_band = (f[..., 2] - f[..., 0] > 18) & (f[..., 1] - f[..., 0] > 12) & (lum > 175) & bg_dilated
        if np.any(glow_band):
            chroma = np.maximum(f[glow_band, 2] - f[glow_band, 0], f[glow_band, 1] - f[glow_band, 0])
            a_g = np.clip(chroma / 85.0, 0.15, 0.85)
            alpha[glow_band] = np.maximum(alpha[glow_band], a_g)
            fg = (f[glow_band] - (1.0 - a_g[:, None]) * bg_rgb[None, :]) / np.maximum(a_g[:, None], 0.25)
            f[glow_band] = np.clip(fg, 0.0, 255.0)
    elif preserve_glow == "amber":
        glow_band = (f[..., 0] - f[..., 2] > 20) & (lum > 185) & bg_dilated
        if np.any(glow_band):
            chroma = f[glow_band, 0] - f[glow_band, 2]
            a_g = np.clip(chroma / 100.0, 0.15, 0.85)
            alpha[glow_band] = np.maximum(alpha[glow_band], a_g)
            fg = (f[glow_band] - (1.0 - a_g[:, None]) * bg_rgb[None, :]) / np.maximum(a_g[:, None], 0.25)
            f[glow_band] = np.clip(fg, 0.0, 255.0)

    # Drop isolated tiny dust specks (alpha < 0.08)
    alpha[alpha < 0.08] = 0.0

    # Harmonize ink contours
    rgb_norm = normalize_ink_contours(np.clip(f, 0, 255).astype(np.uint8), strength=0.35)
    rgba = np.dstack([rgb_norm, np.clip(alpha * 255.0, 0, 255).astype(np.uint8)])

    # Trim tightly before edge bleed
    if trim:
        ys, xs = np.nonzero(rgba[..., 3] > 20)
        if len(xs) > 0:
            x0 = max(0, int(xs.min()) - pad)
            y0 = max(0, int(ys.min()) - pad)
            x1 = min(w, int(xs.max()) + 1 + pad)
            y1 = min(h, int(ys.max()) + 1 + pad)
            rgba = rgba[y0:y1, x0:x1]

    rgba = edge_bleed_rgba(rgba, passes=4, alpha_thresh=18)
    return Image.fromarray(rgba, mode="RGBA")


def detect_pivot(cutout: Image.Image) -> tuple[float, float]:
    """Detect bottom-center contact pivot normalized to [0..1]."""
    alpha = np.array(cutout.split()[-1], dtype=np.float32)
    h, w = alpha.shape
    ys, xs = np.nonzero(alpha > 32)
    if len(ys) == 0:
        return 0.5, 0.98
    y_max = int(ys.max())
    band_top = max(0, y_max - max(4, int(0.12 * h)))
    band_ys, band_xs = np.nonzero(alpha[band_top : y_max + 1, :] > 32)
    pivot_x = float(np.mean(band_xs) / max(1, w)) if len(band_xs) else 0.5
    pivot_y = float((y_max + 1) / max(1, h))
    return round(pivot_x, 3), round(pivot_y, 3)


def compute_normal_map(rgb_or_rgba: Image.Image, strength: float = 2.6, blur_radius: float = 0.7) -> Image.Image:
    """Generate tangent-space OpenGL normal map via Sobel gradients on ink-recessed height."""
    has_alpha = rgb_or_rgba.mode == "RGBA"
    arr = np.array(rgb_or_rgba, dtype=np.float32)
    rgb = arr[..., :3]
    lum = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]) / 255.0

    # Smooth slightly to suppress JPEG ringing before Sobel
    gray_img = Image.fromarray(np.clip(lum * 255.0, 0, 255).astype(np.uint8), mode="L")
    if blur_radius > 0:
        gray_img = gray_img.filter(ImageFilter.GaussianBlur(radius=blur_radius))
    hmap = np.array(gray_img, dtype=np.float32) / 255.0

    # Toroidal wrap for tile sheets, clamp for prop atlases
    mode = "edge" if has_alpha else "wrap"
    p = np.pad(hmap, 1, mode=mode)
    dx = (p[:-2, 2:] + 2 * p[1:-1, 2:] + p[2:, 2:]) - (p[:-2, :-2] + 2 * p[1:-1, :-2] + p[2:, :-2])
    dy = (p[2:, :-2] + 2 * p[2:, 1:-1] + p[2:, 2:]) - (p[:-2, :-2] + 2 * p[:-2, 1:-1] + p[:-2, 2:])

    nx = -dx * strength
    ny = dy * strength  # OpenGL +Y up
    nz = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len

    n_rgb = np.dstack([
        np.clip((nx * 0.5 + 0.5) * 255.0, 0, 255),
        np.clip((ny * 0.5 + 0.5) * 255.0, 0, 255),
        np.clip((nz * 0.5 + 0.5) * 255.0, 0, 255),
    ]).astype(np.uint8)

    if has_alpha:
        # Flat tangent normal (128, 128, 255) outside opaque sprite islands
        alpha = arr[..., 3]
        flat = alpha < 28
        n_rgb[flat] = [128, 128, 255]

    return Image.fromarray(n_rgb, mode="RGB")


def generate_fx_mask(plate_img: Image.Image, kind: str, weather: str, out_size: tuple[int, int] = (800, 450)) -> Image.Image:
    """
    Generate RGBA shader FX mask for a 2.5D BD plate:
      R = cyan rune emissive peaks
      G = warm amber lantern / hearth / candle peaks
      B = water ripple mask (or rain window region for interior)
      A = wind sway / atmospheric drift mask
    """
    small = plate_img.convert("RGB").resize(out_size, Image.Resampling.BILINEAR)
    rgb = np.array(small, dtype=np.uint8)
    h_deg, sat, val = rgb_to_hsv_np(rgb)
    yy, xx = np.mgrid[0 : out_size[1], 0 : out_size[0]].astype(np.float32)
    yn = yy / float(out_size[1])
    xn = xx / float(out_size[0])

    # R: cyan runes / arcane wisps
    cyan_hue = np.clip(1.0 - np.abs(h_deg - 182.0) / 28.0, 0.0, 1.0)
    rune = np.clip(cyan_hue * np.clip((sat - 0.24) / 0.35, 0.0, 1.0) * np.clip((val - 0.48) / 0.35, 0.0, 1.0) * 1.4, 0.0, 1.0)

    # G: warm amber lantern / hearth / candle peaks
    amber_hue = np.clip(1.0 - np.abs(h_deg - 34.0) / 24.0, 0.0, 1.0)
    amber = np.clip(amber_hue * np.clip((sat - 0.30) / 0.35, 0.0, 1.0) * np.clip((val - 0.60) / 0.30, 0.0, 1.0) * 1.5, 0.0, 1.0)

    # B: water ripple mask (or rain-on-glass pane for yann_tavern)
    if weather == "rain_glass":
        # Window pane left side of yann_tavern
        in_win = (xn > 0.11) & (xn < 0.25) & (yn > 0.16) & (yn < 0.43)
        cool_glass = (h_deg > 175.0) & (h_deg < 235.0) & (val > 0.25)
        water = np.where(in_win & cool_glass, 0.9, 0.0).astype(np.float32)
    elif weather == "storm_sea":
        teal_water = np.clip(1.0 - np.abs(h_deg - 188.0) / 36.0, 0.0, 1.0)
        water = np.clip(teal_water * np.clip((yn - 0.36) / 0.25, 0.0, 1.0) * (1.0 - rune * 0.8), 0.0, 1.0)
    elif kind == "vista":
        teal_water = np.clip(1.0 - np.abs(h_deg - 190.0) / 34.0, 0.0, 1.0)
        water = np.clip(teal_water * np.clip((yn - 0.40) / 0.20, 0.0, 1.0) * np.clip((xn - 0.42) / 0.15, 0.0, 1.0), 0.0, 1.0)
    else:
        water = np.zeros_like(rune)

    # A: wind sway mask (vegetation / heather / cloaks / mist edges)
    if kind == "interior":
        sway = np.clip(amber * 0.45, 0.0, 0.6)
    else:
        olive_hue = np.clip(1.0 - np.abs(h_deg - 82.0) / 36.0, 0.0, 1.0) * np.clip((sat - 0.12) / 0.25, 0.0, 1.0)
        heather_hue = np.clip(1.0 - np.abs(h_deg - 312.0) / 34.0, 0.0, 1.0) * np.clip((sat - 0.12) / 0.25, 0.0, 1.0)
        sky_mist = np.clip((1.0 - yn * 1.4), 0.0, 1.0) * np.clip((0.25 - sat) / 0.20, 0.0, 1.0)
        sway = np.clip(np.maximum(olive_hue * 0.85, heather_hue * 0.9) + sky_mist * 0.3, 0.0, 1.0)

    # Smooth softly so shaders sample smoothly without blocky pixels
    mask_rgba = np.dstack([
        np.clip(rune * 255.0, 0, 255),
        np.clip(amber * 255.0, 0, 255),
        np.clip(water * 255.0, 0, 255),
        np.clip(sway * 255.0, 0, 255),
    ]).astype(np.uint8)
    mask_img = Image.fromarray(mask_rgba, mode="RGBA").filter(ImageFilter.GaussianBlur(radius=1.2))
    return mask_img


def compute_tile_normal_atlas(tiles: list[Image.Image], tile_size: int = 128, strength: float = 2.0, blur_radius: float = 0.7) -> Image.Image:
    """Compute tangent-space Sobel normal map independently per tile with periodic np.roll wrapping."""
    atlas_n = Image.new("RGB", (tile_size * 8, tile_size * 8), (128, 128, 255))
    for idx, tile_im in enumerate(tiles):
        rgb = np.array(tile_im.convert("RGB"), dtype=np.float32)
        lum = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]) / 255.0
        # Periodic Gaussian blur via tiled pad so blur never pulls from neighboring tiles
        gray = Image.fromarray(np.clip(lum * 255.0, 0, 255).astype(np.uint8), mode="L")
        tiled = np.tile(np.array(gray, dtype=np.uint8), (3, 3))
        blurred_tiled = np.array(Image.fromarray(tiled, mode="L").filter(ImageFilter.GaussianBlur(radius=blur_radius)), dtype=np.float32) / 255.0
        hmap = blurred_tiled[tile_size : tile_size * 2, tile_size : tile_size * 2]

        # Periodic Sobel using np.roll (zero neighbor-tile bleed!)
        tl = np.roll(np.roll(hmap, 1, axis=0), 1, axis=1)
        t_ = np.roll(hmap, 1, axis=0)
        tr = np.roll(np.roll(hmap, 1, axis=0), -1, axis=1)
        l_ = np.roll(hmap, 1, axis=1)
        r_ = np.roll(hmap, -1, axis=1)
        bl = np.roll(np.roll(hmap, -1, axis=0), 1, axis=1)
        b_ = np.roll(hmap, -1, axis=0)
        br = np.roll(np.roll(hmap, -1, axis=0), -1, axis=1)

        dx = (tr + 2.0 * r_ + br) - (tl + 2.0 * l_ + bl)
        dy = (bl + 2.0 * b_ + br) - (tl + 2.0 * t_ + tr)
        nx = -dx * strength
        ny = dy * strength
        nz = np.ones_like(nx)
        inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
        n_rgb = np.dstack([
            np.clip((nx * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((ny * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((nz * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
        ]).astype(np.uint8)
        col = idx % 8
        row = idx // 8
        atlas_n.paste(Image.fromarray(n_rgb, mode="RGB"), (col * tile_size, row * tile_size))
    return atlas_n


def make_seamless_tile(quadrant: Image.Image, target: int = 128, blend_frac: float = 0.22, horizontal_only: bool = False) -> Image.Image:
    """
    Build a seamlessly tileable BD terrain tile:
      1) Trim outer AI quadrant border inset.
      2) Gentle low-frequency illumination leveling so opposite edges share mean brightness.
      3) Toroidal cosine half-shift cross-fade across outer edge band so zero dark trench seams appear.
    """
    w, h = quadrant.size
    inset = max(6, min(w, h) // 48)
    cropped = quadrant.crop((inset, inset, w - inset, h - inset)).convert("RGB")
    arr = np.array(cropped, dtype=np.float32)

    # Low-frequency lighting equalizer (removes corner darkening without washing out ink lines)
    mean_rgb = np.mean(arr, axis=(0, 1), keepdims=True)
    low = np.array(cropped.filter(ImageFilter.GaussianBlur(radius=max(12, min(arr.shape[:2]) // 8))), dtype=np.float32)
    arr = arr - (low - mean_rgb) * 0.55
    arr = np.clip(arr, 0.0, 255.0)

    ch, cw, _ = arr.shape
    # Toroidal seam blend: construct wrapped shifted copy and fade smoothly near border
    rolled_x = np.roll(arr, cw // 2, axis=1)
    ux = np.linspace(-1.0, 1.0, cw, dtype=np.float32)
    # 0 in center, smooth cosine ramp to 1 at left/right edges over blend_frac
    wx = np.clip((np.abs(ux) - (1.0 - blend_frac * 2.0)) / max(1e-4, blend_frac * 2.0), 0.0, 1.0)
    wx = 0.5 - 0.5 * np.cos(wx * math.pi)
    if horizontal_only:
        weight = wx[None, :, None]
        arr = arr * (1.0 - weight) + rolled_x * weight
    else:
        rolled_y = np.roll(arr, ch // 2, axis=0)
        rolled_xy = np.roll(rolled_x, ch // 2, axis=0)
        uy = np.linspace(-1.0, 1.0, ch, dtype=np.float32)
        wy = np.clip((np.abs(uy) - (1.0 - blend_frac * 2.0)) / max(1e-4, blend_frac * 2.0), 0.0, 1.0)
        wy = 0.5 - 0.5 * np.cos(wy * math.pi)
        # First equalize vertical seam via rolled_y, then horizontal seam via rolled_x (corners smoothly blended)
        w2x = wx[None, :, None]
        w2y = wy[:, None, None]
        w_corner = w2x * w2y
        w_only_x = w2x * (1.0 - w2y)
        w_only_y = w2y * (1.0 - w2x)
        w_center = (1.0 - w2x) * (1.0 - w2y)
        # Variance-preserving blend (avoids muddy mid-tones in stone cracks!)
        blended = arr * w_center + rolled_x * w_only_x + rolled_y * w_only_y + rolled_xy * w_corner
        arr = np.clip(blended, 0.0, 255.0)

    # Tiny post-sharpen? Keep LANCZOS clean so #0d1114 ink lines stay razor crisp
    out = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")
    return out.resize((target, target), Image.Resampling.LANCZOS)


def split_2x2(img: Image.Image) -> list[Image.Image]:
    w, h = img.size
    mx, my = w // 2, h // 2
    return [
        img.crop((0, 0, mx, my)),
        img.crop((mx, 0, w, my)),
        img.crop((0, my, mx, h)),
        img.crop((mx, my, w, h)),
    ]


def split_2x2_props(img: Image.Image) -> list[Image.Image]:
    """Adaptive valley split for white-background 2x2 prop sheets so overlapping tips never create slivers."""
    rgb = np.array(img.convert("RGB"), dtype=np.float32)
    h, w, _ = rgb.shape
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    sat = (np.max(rgb, axis=2) - np.min(rgb, axis=2)) / np.maximum(np.max(rgb, axis=2), 1.0)
    ink = ((lum < 232.0) | (sat > 0.08)).astype(np.float32)

    y_split = find_min_valley(np.mean(ink, axis=1), int(h * 0.42), int(h * 0.58))
    quads: list[Image.Image] = []
    for y0, y1 in ((0, y_split), (y_split, h)):
        x_split = find_min_valley(np.mean(ink[y0:y1, :], axis=0), int(w * 0.42), int(w * 0.58))
        quads.append(img.crop((0, y0, x_split, y1)))
        quads.append(img.crop((x_split, y0, w, y1)))
    return quads


def remove_border_slivers(cutout: Image.Image, border_px: int = 8, max_frac: float = 0.03) -> Image.Image:
    """Drop tiny disconnected opaque fragments hugging the crop boundary (stray slivers from neighbor cells)."""
    arr = np.array(cutout, dtype=np.uint8)
    alpha = arr[..., 3] > 20
    h, w = alpha.shape
    visited = np.zeros((h, w), dtype=bool)
    comps: list[tuple[list[tuple[int, int]], bool]] = []
    ys, xs = np.nonzero(alpha)
    total = len(xs)
    if total == 0:
        return cutout

    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if visited[sy, sx]:
            continue
        comp = [(sy, sx)]
        visited[sy, sx] = True
        touches_border = sy < border_px or sy >= h - border_px or sx < border_px or sx >= w - border_px
        idx = 0
        while idx < len(comp):
            py, px = comp[idx]
            idx += 1
            for ny, nx in ((py - 1, px), (py + 1, px), (py, px - 1), (py, px + 1)):
                if 0 <= ny < h and 0 <= nx < w and alpha[ny, nx] and not visited[ny, nx]:
                    visited[ny, nx] = True
                    if ny < border_px or ny >= h - border_px or nx < border_px or nx >= w - border_px:
                        touches_border = True
                    comp.append((ny, nx))
        comps.append((comp, touches_border))

    removed = False
    for comp, touches_border in comps:
        if touches_border and len(comp) < total * max_frac:
            for py, px in comp:
                arr[py, px, 3] = 0
            removed = True

    if removed:
        ys2, xs2 = np.nonzero(arr[..., 3] > 20)
        if len(xs2) > 0:
            pad = 4
            x0 = max(0, int(xs2.min()) - pad)
            y0 = max(0, int(ys2.min()) - pad)
            x1 = min(w, int(xs2.max()) + 1 + pad)
            y1 = min(h, int(ys2.max()) + 1 + pad)
            arr = arr[y0:y1, x0:x1]
        arr = edge_bleed_rgba(arr, passes=3, alpha_thresh=18)
    return Image.fromarray(arr, mode="RGBA")


def find_min_valley(profile: np.ndarray, lo: int, hi: int) -> int:
    lo = max(1, lo)
    hi = min(len(profile) - 2, hi)
    window = profile[lo : hi + 1]
    min_val = np.min(window)
    # Pick midpoint of the widest flat white valley so weapons get max breathing room
    zeros = np.nonzero(window <= min_val + 0.002)[0]
    return int(lo + zeros[len(zeros) // 2])


def split_grid_3x2(sheet: Image.Image) -> list[Image.Image]:
    """
    Split a 3x2 character sprite sheet on pure white using adaptive valley gutter detection:
    first split rows horizontally around H/2, then split each row's 3 poses independently.
    """
    rgb = np.array(sheet.convert("RGB"), dtype=np.float32)
    h, w, _ = rgb.shape
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    sat = (np.max(rgb, axis=2) - np.min(rgb, axis=2)) / np.maximum(np.max(rgb, axis=2), 1.0)
    ink = ((lum < 228.0) | (sat > 0.10)).astype(np.float32)

    row_proj = np.mean(ink, axis=1)
    y_split = find_min_valley(row_proj, int(h * 0.40), int(h * 0.62))

    cells: list[Image.Image] = []
    for y0, y1 in ((0, y_split), (y_split, h)):
        band = ink[y0:y1, :]
        col_proj = np.mean(band, axis=0)
        x1 = find_min_valley(col_proj, int(w * 0.24), int(w * 0.42))
        x2 = find_min_valley(col_proj, int(w * 0.57), int(w * 0.77))
        cells.append(sheet.crop((0, y0, x1, y1)))
        cells.append(sheet.crop((x1, y0, x2, y1)))
        cells.append(sheet.crop((x2, y0, w, y1)))
    return cells


def pack_shelf_atlas(items: dict[str, Image.Image], atlas_size: int = 2048, pad: int = 8) -> tuple[Image.Image, dict[str, tuple[int, int, int, int]]]:
    """Deterministic tallest-first shelf packer with padding inside atlas_size x atlas_size."""
    scale = 1.0
    for _ in range(12):
        atlas = Image.new("RGBA", (atlas_size, atlas_size), (0, 0, 0, 0))
        rects: dict[str, tuple[int, int, int, int]] = {}
        ordered = sorted(items.items(), key=lambda kv: -kv[1].height)
        x = pad
        y = pad
        shelf_h = 0
        fits = True
        for key, im in ordered:
            tw = max(16, int(round(im.width * scale)))
            th = max(16, int(round(im.height * scale)))
            if x + tw + pad > atlas_size:
                x = pad
                y += shelf_h + pad
                shelf_h = 0
            if y + th + pad > atlas_size:
                fits = False
                break
            resized = im if scale == 1.0 else im.resize((tw, th), Image.Resampling.LANCZOS)
            # Re-bleed resized edges slightly for zero bilinear seam
            r_arr = edge_bleed_rgba(np.array(resized, dtype=np.uint8), passes=2, alpha_thresh=18)
            atlas.paste(Image.fromarray(r_arr, mode="RGBA"), (x, y))
            rects[key] = (x, y, tw, th)
            x += tw + pad
            shelf_h = max(shelf_h, th)
        if fits:
            return atlas, rects
        scale *= 0.90
    raise RuntimeError("Could not pack props atlas within 2048x2048")


# =============================================================================
# Pipeline Stages
# =============================================================================

def process_scenes(raw_dir: Path) -> None:
    print("\n=== 1. Processing 6 Animated 2.5D BD Plates ===")
    scenes_cfg = [
        {
            "id": "yann_tavern",
            "src": PUBLIC_DIR / "art" / "yann-tavern.webp",
            "kind": "interior",
            "palette": ["#1c1714", "#4d3c2d", "#8d745a", "#f2a649", "#5c7587"],
            "weather": "rain_glass",
            "lights": [
                {"x": 0.81, "y": 0.50, "color": "#ff9038", "radius": 0.24, "flicker": 0.35},
                {"x": 0.46, "y": 0.47, "color": "#ffc266", "radius": 0.14, "flicker": 0.30},
                {"x": 0.69, "y": 0.63, "color": "#f6b24d", "radius": 0.14, "flicker": 0.25},
                {"x": 0.28, "y": 0.38, "color": "#f6b24d", "radius": 0.10, "flicker": 0.25},
            ],
            "hotspots": [
                {"id": "npc:gwenole", "label": "Gwenole l'Aubergiste", "poly": [[0.49, 0.33], [0.59, 0.33], [0.59, 0.48], [0.49, 0.48]], "action": "npc:gwenole"},
                {"id": "npc:loic", "label": "Loïc le Sonneur-Ivre", "poly": [[0.04, 0.40], [0.27, 0.40], [0.27, 0.68], [0.04, 0.68]], "action": "npc:loic"},
                {"id": "service:contracts", "label": "Tableau des Contrats", "poly": [[0.38, 0.24], [0.48, 0.24], [0.48, 0.43], [0.38, 0.43]], "action": "service:contracts"},
                {"id": "service:forge", "label": "Âtre & Enclume", "poly": [[0.73, 0.33], [0.91, 0.33], [0.91, 0.63], [0.73, 0.63]], "action": "service:forge"},
                {"id": "service:chart", "label": "Table des Cartes", "poly": [[0.44, 0.61], [0.68, 0.61], [0.68, 0.77], [0.44, 0.77]], "action": "service:chart"},
                {"id": "exit:crozon_rade", "label": "Sortir vers Havre de Ker-Ys", "poly": [[0.11, 0.16], [0.26, 0.16], [0.26, 0.43], [0.11, 0.43]], "action": "exit:crozon_rade"},
            ],
        },
        {
            "id": "cove_boat",
            "src": PUBLIC_DIR / "art" / "cove-boat.webp",
            "kind": "vista",
            "palette": ["#162026", "#374b52", "#6c7f80", "#f2b254", "#8db4b0"],
            "weather": "storm_sea",
            "lights": [
                {"x": 0.54, "y": 0.45, "color": "#ffbd59", "radius": 0.16, "flicker": 0.25},
                {"x": 0.40, "y": 0.94, "color": "#f6a945", "radius": 0.12, "flicker": 0.30},
                {"x": 0.71, "y": 0.25, "color": "#f2c478", "radius": 0.13, "flicker": 0.15},
            ],
            "hotspots": [
                {"id": "npc:yann", "label": "Yann le Veilleur", "poly": [[0.41, 0.45], [0.56, 0.45], [0.56, 0.69], [0.41, 0.69]], "action": "npc:yann"},
                {"id": "exit:crozon_rade", "label": "Retourner à la Rade", "poly": [[0.03, 0.58], [0.33, 0.58], [0.33, 0.94], [0.03, 0.94]], "action": "exit:crozon_rade"},
            ],
        },
        {
            "id": "cliff_menhir",
            "src": PUBLIC_DIR / "art" / "cliff-menhir.webp",
            "kind": "vista",
            "palette": ["#1a2228", "#43535c", "#74837d", "#58e8df", "#f0b454"],
            "weather": "coastal_mist",
            "lights": [
                {"x": 0.21, "y": 0.39, "color": "#58e8df", "radius": 0.20, "flicker": 0.22},
                {"x": 0.37, "y": 0.61, "color": "#ffb84d", "radius": 0.10, "flicker": 0.25},
            ],
        },
        {
            "id": "ritual_menhir",
            "src": PUBLIC_DIR / "art" / "ritual-menhir.webp",
            "kind": "ritual",
            "palette": ["#171e24", "#3d4c54", "#6e616b", "#5bf2eb", "#ffb64c"],
            "weather": "veil_surge",
            "lights": [
                {"x": 0.21, "y": 0.36, "color": "#5bf2eb", "radius": 0.22, "flicker": 0.35},
                {"x": 0.28, "y": 0.44, "color": "#72fff8", "radius": 0.13, "flicker": 0.45},
                {"x": 0.67, "y": 0.36, "color": "#4ed6d9", "radius": 0.20, "flicker": 0.30},
                {"x": 0.38, "y": 0.58, "color": "#ffb64c", "radius": 0.10, "flicker": 0.22},
            ],
        },
        {
            "id": "dolmen_combat",
            "src": find_raw(raw_dir, "dolmen_combat_empty"),
            "kind": "combat",
            "palette": ["#141a1d", "#33423f", "#687061", "#5ef4ed", "#8da199"],
            "weather": "dolmen_mist",
            "lights": [
                {"x": 0.41, "y": 0.47, "color": "#4ed5d6", "radius": 0.14, "flicker": 0.24},
                {"x": 0.62, "y": 0.36, "color": "#5ef4ed", "radius": 0.17, "flicker": 0.28},
                {"x": 0.69, "y": 0.56, "color": "#64e8e0", "radius": 0.10, "flicker": 0.25},
                {"x": 0.86, "y": 0.68, "color": "#52e4dc", "radius": 0.13, "flicker": 0.26},
            ],
            "combatSlots": {
                "hero": [0.24, 0.79],
                "enemies": [[0.62, 0.73], [0.49, 0.68], [0.73, 0.76]],
            },
        },
        {
            "id": "sea_battle",
            "src": find_raw(raw_dir, "sea_battle_plate"),
            "kind": "combat",
            "palette": ["#10181f", "#27434d", "#5c7578", "#52e4dc", "#ffb84c"],
            "weather": "storm_sea",
            "lights": [
                {"x": 0.28, "y": 0.42, "color": "#ffb84c", "radius": 0.18, "flicker": 0.28},
                {"x": 0.64, "y": 0.31, "color": "#52e4dc", "radius": 0.18, "flicker": 0.28},
                {"x": 0.87, "y": 0.34, "color": "#48cad4", "radius": 0.15, "flicker": 0.25},
            ],
            "combatSlots": {
                "hero": [0.24, 0.78],
                "enemies": [[0.72, 0.66], [0.58, 0.58], [0.85, 0.62]],
            },
        },
    ]

    for cfg in scenes_cfg:
        out_dir = PUBLIC_DIR / "scenes" / cfg["id"]
        out_dir.mkdir(parents=True, exist_ok=True)
        im = Image.open(cfg["src"]).convert("RGB")
        if im.size != (1600, 900):
            im = im.resize((1600, 900), Image.Resampling.LANCZOS)
        b_bytes = save_webp(im, out_dir / "base.webp", quality=82, sharp_yuv=True)

        fx = generate_fx_mask(im, cfg["kind"], cfg["weather"], out_size=(800, 450))
        m_bytes = save_webp(fx, out_dir / "fx_mask.webp", quality=80, alpha_q=80)

        meta: dict[str, Any] = {
            "id": cfg["id"],
            "kind": cfg["kind"],
            "palette": cfg["palette"],
            "weather": cfg["weather"],
            "base": "base.webp",
            "fxMask": "fx_mask.webp",
            "lights": cfg["lights"],
        }
        if "hotspots" in cfg:
            meta["hotspots"] = cfg["hotspots"]
        if "combatSlots" in cfg:
            meta["combatSlots"] = cfg["combatSlots"]
        (out_dir / "scene.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"  scene/{cfg['id']:14s}: base={b_bytes/1024:6.1f} KB, fx_mask={m_bytes/1024:5.1f} KB")


def process_biome_tiles(raw_dir: Path) -> None:
    print("\n=== 2. Building Crozon Biome Tile Atlas (1024x1024, 8x8 x 128px) ===")
    out_dir = PUBLIC_DIR / "biomes" / "crozon_coast"
    out_dir.mkdir(parents=True, exist_ok=True)

    q1 = split_2x2(Image.open(find_raw(raw_dir, "crozon_tiles_1")))
    q2 = split_2x2(Image.open(find_raw(raw_dir, "crozon_tiles_2")))
    q3 = split_2x2(Image.open(find_raw(raw_dir, "crozon_tiles_3")))
    q4 = split_2x2(Image.open(find_raw(raw_dir, "crozon_tiles_4")))

    raw_tiles = [
        q1[0], q1[1], q1[2], q1[3],  # 1..4: ocean, wet_sand, cliff, cobble
        q2[0], q2[1], q2[2], q2[3],  # 5..8: heather, peat, pier, rubble
        q3[0], q3[1], q3[2], q3[3],  # 9..12: variants
        q4[0], q4[1], q4[2], q4[3],  # 13..16: variants
    ]

    atlas = Image.new("RGB", (1024, 1024), (28, 34, 38))
    seamless_tiles: list[Image.Image] = []
    tiles_meta: list[dict[str, Any]] = []
    for idx, (src_q, (gid, name, group, walkable)) in enumerate(zip(raw_tiles, TILE_DEFS)):
        horiz_only = group == "wood"
        bf = 0.16 if group == "water" else 0.24
        tile_im = make_seamless_tile(src_q, target=128, blend_frac=bf, horizontal_only=horiz_only)
        # Subtle #0d1114 ink harmony
        tile_im = Image.fromarray(normalize_ink_contours(np.array(tile_im, dtype=np.uint8), strength=0.18), mode="RGB")
        seamless_tiles.append(tile_im)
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

    # Pre-fill slots 17..64 subtly with dark slate so mipmaps near edges never show magenta/bright noise
    albedo_bytes = save_webp(atlas, out_dir / "tiles_albedo.webp", quality=82, sharp_yuv=True)
    normal_im = compute_tile_normal_atlas(seamless_tiles, tile_size=128, strength=2.0, blur_radius=0.7)
    norm_bytes = save_webp(normal_im, out_dir / "tiles_normal.webp", quality=80)

    meta_json = {
        "biome": "crozon_coast",
        "atlasSize": [1024, 1024],
        "tileSize": 128,
        "columns": 8,
        "rows": 8,
        "uvOrigin": "top-left",
        "tiles": tiles_meta,
    }
    (out_dir / "tiles_meta.json").write_text(json.dumps(meta_json, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"  tiles_albedo.webp={albedo_bytes/1024:6.1f} KB, tiles_normal.webp={norm_bytes/1024:6.1f} KB, {len(tiles_meta)} active GIDs")


def process_props_atlas(raw_dir: Path) -> None:
    print("\n=== 3. Extracting & Packing 18 BD Props Atlas (2048x2048 RGBA <= 1.0 MB) ===")
    out_dir = PUBLIC_DIR / "biomes" / "crozon_coast"
    out_dir.mkdir(parents=True, exist_ok=True)

    pb = split_2x2_props(Image.open(find_raw(raw_dir, "crozon_props_buildings")))
    pm = split_2x2_props(Image.open(find_raw(raw_dir, "crozon_props_megaliths")))
    pn = split_2x2_props(Image.open(find_raw(raw_dir, "crozon_props_nature")))
    ph = split_2x2_props(Image.open(find_raw(raw_dir, "crozon_props_harbor")))

    raw_props: dict[str, Image.Image] = {
        "cottage": pb[0],
        "tavern": pb[1],
        "chapel": pb[2],
        "fanal": pb[3],
        "menhir": pm[0],
        "dolmen": pm[1],
        "cairn_intact": pm[2],
        "cairn_rubble": pm[3],
        "oak": pn[0],
        "sea_stack": pn[1],
        "boulder": pn[2],
        "heather_tuft": pn[3],
        "pier_bollard": ph[0],
        "salvage_chest": ph[1],
        "forge_anvil": ph[2],
        "sea_buoy": ph[3],
        "spectral_cache": Image.open(find_raw(raw_dir, "prop_spectral_cache")),
        "hearth_fire": Image.open(find_raw(raw_dir, "prop_hearth_fire")),
    }

    cutouts: dict[str, Image.Image] = {}
    pivots: dict[str, float] = {}
    for prop_id, raw_im in raw_props.items():
        meta = PROP_META[prop_id]
        cut = extract_white_bg_cutout(
            raw_im,
            open_holes=bool(meta["openHoles"]),
            preserve_glow=str(meta["preserveGlow"]),
            trim=False,
            pad=0,
        )
        cut = remove_border_slivers(cut, border_px=10, max_frac=0.04)
        # Final tight trim around cleaned prop
        c_arr = np.array(cut, dtype=np.uint8)
        ys_c, xs_c = np.nonzero(c_arr[..., 3] > 20)
        if len(xs_c) > 0:
            x0, y0 = max(0, int(xs_c.min()) - 4), max(0, int(ys_c.min()) - 4)
            x1, y1 = min(cut.width, int(xs_c.max()) + 5), min(cut.height, int(ys_c.max()) + 5)
            cut = Image.fromarray(c_arr[y0:y1, x0:x1], mode="RGBA")
        # Scale down so largest dimension equals targetPx (gives crisp uniform density inside 2048x2048)
        target_px = int(meta["targetPx"])
        ratio = target_px / float(max(cut.width, cut.height))
        nw = max(32, int(round(cut.width * ratio)))
        nh = max(32, int(round(cut.height * ratio)))
        cut = cut.resize((nw, nh), Image.Resampling.LANCZOS)
        cut_arr = edge_bleed_rgba(np.array(cut, dtype=np.uint8), passes=3, alpha_thresh=18)
        cut = Image.fromarray(cut_arr, mode="RGBA")
        _, py = detect_pivot(cut)
        pivots[prop_id] = py
        cutouts[prop_id] = cut

    atlas, rects = pack_shelf_atlas(cutouts, atlas_size=2048, pad=10)

    # Auto-fit under 1.0 MB while keeping crisp ink lines
    atlas_path = out_dir / "props_atlas.webp"
    used_q = 82
    a_bytes = save_webp(atlas, atlas_path, quality=82, sharp_yuv=False, alpha_q=86)
    for q, aq in ((78, 82), (74, 80), (70, 78)):
        if a_bytes <= 980 * 1024:
            break
        used_q = q
        a_bytes = save_webp(atlas, atlas_path, quality=q, sharp_yuv=False, alpha_q=aq)

    # Normal map at 1024x1024 for fast shader sampling & lean boot budget
    normal_full = compute_normal_map(atlas, strength=2.6, blur_radius=0.8)
    normal_1k = normal_full.resize((1024, 1024), Image.Resampling.LANCZOS)
    n_bytes = save_webp(normal_1k, out_dir / "props_normal.webp", quality=78)

    atlas_meta: dict[str, Any] = {"uvOrigin": "top-left"}
    for prop_id in PROP_META:
        x, y, tw, th = rects[prop_id]
        meta = PROP_META[prop_id]
        atlas_meta[prop_id] = {
            "uv": [round(x / 2048.0, 5), round(y / 2048.0, 5), round(tw / 2048.0, 5), round(th / 2048.0, 5)],
            "sizeM": meta["sizeM"],
            "pivotY": pivots[prop_id],
            "sway": meta["sway"],
            "castShadow": meta["castShadow"],
        }
    (out_dir / "props_atlas.json").write_text(json.dumps(atlas_meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"  props_atlas.webp={a_bytes/1024:6.1f} KB (q={used_q}), props_normal.webp={n_bytes/1024:5.1f} KB, {len(rects)} props packed")


def fit_pose_to_cell(cutout: Image.Image, cell_w: int = 256, cell_h: int = 256, bottom_margin: int = 10, max_fill: float = 0.90) -> Image.Image:
    """Fit cutout proportionally onto a ground-aligned transparent cell."""
    canvas = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
    usable_w = cell_w * max_fill
    usable_h = (cell_h - bottom_margin) * max_fill
    scale = min(usable_w / max(1, cutout.width), usable_h / max(1, cutout.height))
    nw = max(8, int(round(cutout.width * scale)))
    nh = max(8, int(round(cutout.height * scale)))
    resized = cutout.resize((nw, nh), Image.Resampling.LANCZOS)
    ox = (cell_w - nw) // 2
    oy = cell_h - bottom_margin - nh
    canvas.paste(resized, (ox, oy), resized)
    bleed = edge_bleed_rgba(np.array(canvas, dtype=np.uint8), passes=3, alpha_thresh=18)
    return Image.fromarray(bleed, mode="RGBA")


def process_characters(raw_dir: Path) -> None:
    print("\n=== 4. Processing 6 BD Character Combat Sheets + Tokens + Boat ===")
    chars = [
        ("garde-menhir", "hero_garde_menhir_sheet", "right", ["idle", "windup", "strike", "parry", "dodge", "hurt"], [1.6, 2.2], [2.4, 3.2], "cyan"),
        ("passeur-ecume", "hero_passeur_ecume_sheet", "right", ["idle", "windup", "strike", "parry", "dodge", "hurt"], [1.6, 2.2], [2.4, 3.2], "none"),
        ("garde_cairn", "enemy_garde_cairn_sheet", "left", ["idle", "windup", "strike", "hurt", "stagger", "death"], [2.0, 2.6], [3.0, 3.8], "cyan"),
        ("hurleur_voile", "enemy_hurleur_voile_sheet", "left", ["idle", "windup", "strike", "hurt", "stagger", "death"], [1.8, 2.4], [2.6, 3.4], "cyan"),
        ("lame_brume", "enemy_lame_brume_sheet", "left", ["idle", "windup", "strike", "hurt", "stagger", "death"], [1.7, 2.3], [2.6, 3.4], "cyan"),
        ("boss_sonneur_ys", "boss_sonneur_ys_sheet", "left", ["idle", "windup", "strike", "hurt", "stagger", "death"], [2.8, 3.8], [4.2, 5.2], "cyan"),
    ]

    cell_w, cell_h = 256, 256  # 3x2 sheet -> 768x512 crisp WebP!
    for char_id, raw_prefix, facing, pose_names, tok_size, cmb_size, glow in chars:
        out_dir = PUBLIC_DIR / "characters" / char_id
        out_dir.mkdir(parents=True, exist_ok=True)
        raw_sheet = Image.open(find_raw(raw_dir, raw_prefix))
        raw_cells = split_grid_3x2(raw_sheet)

        cutouts = [
            extract_white_bg_cutout(c, open_holes=False, preserve_glow=glow, trim=True, pad=4)
            for c in raw_cells
        ]
        # Scale all poses relative to the unit's tallest pose so death/dodge stay true to scale!
        max_dim = max(max(c.width, c.height) for c in cutouts)
        uniform_scale = (min(cell_w, cell_h) * 0.90) / float(max(1, max_dim))

        sheet_out = Image.new("RGBA", (cell_w * 3, cell_h * 2), (0, 0, 0, 0))
        poses_meta: dict[str, Any] = {}
        for i, (cut, pname) in enumerate(zip(cutouts, pose_names)):
            col = i % 3
            row = i // 3
            nw = max(8, int(round(cut.width * uniform_scale)))
            nh = max(8, int(round(cut.height * uniform_scale)))
            # Guard against extreme wide weapon overshoot clipping cell edge
            if nw > cell_w - 8:
                r = (cell_w - 8) / float(nw)
                nw, nh = int(round(nw * r)), int(round(nh * r))
            if nh > cell_h - 14:
                r = (cell_h - 14) / float(nh)
                nw, nh = int(round(nw * r)), int(round(nh * r))
            pose_canvas = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
            resized = cut.resize((nw, nh), Image.Resampling.LANCZOS)
            ox = (cell_w - nw) // 2
            oy = cell_h - 10 - nh
            pose_canvas.paste(resized, (ox, oy), resized)
            pose_arr = edge_bleed_rgba(np.array(pose_canvas, dtype=np.uint8), passes=3, alpha_thresh=18)
            sheet_out.paste(Image.fromarray(pose_arr, mode="RGBA"), (col * cell_w, row * cell_h))
            poses_meta[pname] = {
                "uv": [round(col / 3.0, 5), round(row / 2.0, 5), round(1.0 / 3.0, 5), 0.5]
            }

        s_bytes = save_webp(sheet_out, out_dir / "combat_sheet.webp", quality=88, alpha_q=90)
        tok_img = fit_pose_to_cell(cutouts[0], cell_w=256, cell_h=256, bottom_margin=8, max_fill=0.92)
        t_bytes = save_webp(tok_img, out_dir / "token.webp", quality=88, alpha_q=90)

        manifest = {
            "id": char_id,
            "uvOrigin": "top-left",
            "facing": facing,
            "tokenSizeM": tok_size,
            "combatSizeM": cmb_size,
            "poses": poses_meta,
        }
        (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"  char/{char_id:16s}: token={t_bytes/1024:5.1f} KB, combat_sheet={s_bytes/1024:6.1f} KB")

    # Breton rowboat token (facing right, lantern at prow)
    boat_dir = PUBLIC_DIR / "characters" / "boat"
    boat_dir.mkdir(parents=True, exist_ok=True)
    boat_cut = extract_white_bg_cutout(
        Image.open(find_raw(raw_dir, "boat_token_raw")),
        open_holes=True,
        preserve_glow="amber",
        trim=True,
        pad=6,
    )
    boat_tok = fit_pose_to_cell(boat_cut, cell_w=256, cell_h=256, bottom_margin=24, max_fill=0.94)
    b_bytes = save_webp(boat_tok, boat_dir / "token.webp", quality=88, alpha_q=90)
    print(f"  char/boat            : token={b_bytes/1024:5.1f} KB")


def process_npcs(raw_dir: Path) -> None:
    print("\n=== 5. Processing 9 Breton NPC Portraits (512x512) & Tokens (256x256) ===")
    p1 = split_2x2(Image.open(find_raw(raw_dir, "npc_portraits_1")))
    p2 = split_2x2(Image.open(find_raw(raw_dir, "npc_portraits_2")))
    p_gwenola = Image.open(find_raw(raw_dir, "npc_portrait_gwenola"))

    t1 = split_2x2(Image.open(find_raw(raw_dir, "npc_tokens_1")))
    t2 = split_2x2(Image.open(find_raw(raw_dir, "npc_tokens_2")))
    t_gwenola = Image.open(find_raw(raw_dir, "npc_token_gwenola"))

    npcs = [
        ("yann", p1[0], t1[0], "none"),
        ("katell", p1[1], t1[1], "none"),
        ("gwenole", p1[2], t1[2], "none"),
        ("erwan", p1[3], t1[3], "none"),
        ("soazig", p2[0], t2[0], "none"),
        ("loic", p2[1], t2[1], "none"),
        ("rozenn", p2[2], t2[2], "none"),
        ("corentin", p2[3], t2[3], "none"),
        ("gwenola", p_gwenola, t_gwenola, "amber"),
    ]

    for npc_id, p_raw, t_raw, glow in npcs:
        out_dir = PUBLIC_DIR / "npcs" / npc_id
        out_dir.mkdir(parents=True, exist_ok=True)
        # Crop tiny 3px off quadrant edge to avoid neighbor bleed, then resize crisp to 512x512
        pw, ph = p_raw.size
        p_crop = p_raw.crop((3, 3, pw - 3, ph - 3)).convert("RGB").resize((512, 512), Image.Resampling.LANCZOS)
        p_crop = Image.fromarray(normalize_ink_contours(np.array(p_crop, dtype=np.uint8), strength=0.20), mode="RGB")
        p_bytes = save_webp(p_crop, out_dir / "portrait.webp", quality=88, sharp_yuv=True)

        t_cut = extract_white_bg_cutout(t_raw, open_holes=False, preserve_glow=glow, trim=True, pad=4)
        t_tok = fit_pose_to_cell(t_cut, cell_w=256, cell_h=256, bottom_margin=8, max_fill=0.92)
        t_bytes = save_webp(t_tok, out_dir / "token.webp", quality=88, alpha_q=90)
        print(f"  npc/{npc_id:10s}: portrait={p_bytes/1024:5.1f} KB, token={t_bytes/1024:5.1f} KB")


def audit_budgets() -> None:
    print("\n=== 6. Boot Payload & Total public/ Budget Audit ===")
    boot_paths = [
        *sorted((PUBLIC_DIR / "biomes" / "crozon_coast").glob("*")),
        PUBLIC_DIR / "maps" / "crozon_rade.tmj",
        *sorted((PUBLIC_DIR / "scenes" / "yann_tavern").glob("*")),
        PUBLIC_DIR / "characters" / "garde-menhir" / "token.webp",
        PUBLIC_DIR / "characters" / "passeur-ecume" / "token.webp",
        PUBLIC_DIR / "characters" / "boat" / "token.webp",
    ]
    for npc_id in ("yann", "katell", "erwan", "soazig", "rozenn", "corentin", "gwenola"):
        boot_paths.append(PUBLIC_DIR / "npcs" / npc_id / "token.webp")

    boot_total = 0
    for p in boot_paths:
        if p.exists():
            sz = p.stat().st_size
            boot_total += sz
        else:
            print(f"  [WARN] Missing boot asset: {p}")

    props_sz = (PUBLIC_DIR / "biomes" / "crozon_coast" / "props_atlas.webp").stat().st_size
    pub_total = sum(p.stat().st_size for p in PUBLIC_DIR.rglob("*") if p.is_file())
    new_dirs = ["biomes", "scenes", "characters", "npcs", "maps"]
    new_total = sum(
        p.stat().st_size
        for d in new_dirs
        if (PUBLIC_DIR / d).exists()
        for p in (PUBLIC_DIR / d).rglob("*")
        if p.is_file()
    )

    print(f"  props_atlas.webp : {props_sz / (1024*1024):.3f} MB  (limit <= 1.000 MB)")
    print(f"  Initial boot sum : {boot_total / (1024*1024):.3f} MB  (limit <  3.800 MB)")
    print(f"  New HD-2D assets : {new_total / (1024*1024):.3f} MB")
    print(f"  Total public/    : {pub_total / (1024*1024):.3f} MB  (limit < 24.000 MB)")

    assert props_sz <= 1024 * 1024, f"props_atlas.webp exceeds 1.0 MB ({props_sz} bytes)"
    assert boot_total < 3.8 * 1024 * 1024, f"Initial boot exceeds 3.8 MB ({boot_total} bytes)"
    assert pub_total < 24.0 * 1024 * 1024, f"Total public/ exceeds 24 MB ({pub_total} bytes)"
    print("  ALL PAYLOAD BUDGETS PASSED!")


def remove_interior_white_pockets(cutout: Image.Image, min_px: int = 10) -> Image.Image:
    """Punch strictly pure-white background pockets trapped inside harps, ropes, arms, or chains."""
    rgba = np.array(cutout, dtype=np.uint8)
    rgb = rgba[..., :3].astype(np.float32)
    alpha = rgba[..., 3]
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    cmax = np.max(rgb, axis=2)
    cmin = np.min(rgb, axis=2)
    sat = np.where(cmax > 1.0, (cmax - cmin) / np.maximum(cmax, 1.0), 0.0)
    cand = (alpha > 20) & (lum > 240.0) & (sat < 0.055)
    h, w = cand.shape
    visited = np.zeros((h, w), dtype=bool)
    ys, xs = np.nonzero(cand)
    punched = False
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if visited[sy, sx]:
            continue
        comp = [(sy, sx)]
        visited[sy, sx] = True
        idx = 0
        while idx < len(comp):
            py, px = comp[idx]
            idx += 1
            for ny, nx in ((py - 1, px), (py + 1, px), (py, px - 1), (py, px + 1)):
                if 0 <= ny < h and 0 <= nx < w and cand[ny, nx] and not visited[ny, nx]:
                    visited[ny, nx] = True
                    comp.append((ny, nx))
        if len(comp) >= min_px:
            for py, px in comp:
                rgba[py, px, 3] = 0
            punched = True
    if punched:
        rgba = edge_bleed_rgba(rgba, passes=3, alpha_thresh=18)
    return Image.fromarray(rgba, mode="RGBA")


def save_webp_under_budget(
    img: Image.Image,
    out_path: Path,
    max_bytes: int,
    qualities: tuple[tuple[int, int], ...] = ((88, 90), (84, 86), (80, 82), (76, 78), (72, 74)),
    sharp_yuv: bool = False,
) -> tuple[int, int]:
    """Encode WebP picking the highest quality that satisfies max_bytes."""
    last_sz = 0
    last_q = qualities[-1][0]
    for q, aq in qualities:
        last_sz = save_webp(img, out_path, quality=q, sharp_yuv=sharp_yuv, alpha_q=aq)
        last_q = q
        if last_sz <= max_bytes:
            return last_sz, q
    return last_sz, last_q


def process_pen_hir(raw_dir: Path) -> None:
    print("\n=== Processing Pen-Hir Extension Assets (2 Plates, 2 Heroes, 2 NPCs) ===")

    # 1. Two Animated 2.5D BD Plates (1600x900 base + 800x450 fx_mask + scene.json)
    pen_hir_scenes = [
        {
            "id": "pen_hir_cliffs",
            "raw": "pen_hir_cliffs_raw",
            "kind": "vista",
            "palette": ["#161e24", "#394952", "#6c7a76", "#58e8df", "#ffb84d"],
            "weather": "coastal_mist",
            "lights": [
                {"x": 0.137, "y": 0.543, "color": "#58e8df", "radius": 0.19, "flicker": 0.24},
                {"x": 0.890, "y": 0.446, "color": "#ffb84d", "radius": 0.16, "flicker": 0.30},
                {"x": 0.555, "y": 0.370, "color": "#7ec4c8", "radius": 0.18, "flicker": 0.12},
            ],
            "hotspots": [
                {
                    "id": "npc:nolwenn",
                    "label": "Nolwenn la Vigie de l'Iroise",
                    "poly": [[0.77, 0.28], [0.92, 0.28], [0.92, 0.56], [0.77, 0.56]],
                    "action": "npc:nolwenn",
                },
                {
                    "id": "exit:pen_hir",
                    "label": "Sentier des Falaises de Pen-Hir",
                    "poly": [[0.06, 0.66], [0.36, 0.66], [0.36, 0.96], [0.06, 0.96]],
                    "action": "exit:pen_hir",
                },
            ],
        },
        {
            "id": "pen_hir_combat",
            "raw": "pen_hir_combat_raw",
            "kind": "combat",
            "palette": ["#131b20", "#2f434a", "#66746c", "#5ef4ed", "#ffb84d"],
            "weather": "storm_sea",
            "lights": [
                {"x": 0.160, "y": 0.401, "color": "#5ef4ed", "radius": 0.16, "flicker": 0.25},
                {"x": 0.655, "y": 0.320, "color": "#52e4dc", "radius": 0.21, "flicker": 0.28},
                {"x": 0.830, "y": 0.450, "color": "#5ef4ed", "radius": 0.14, "flicker": 0.24},
                {"x": 0.926, "y": 0.509, "color": "#ffb84d", "radius": 0.16, "flicker": 0.32},
            ],
            "combatSlots": {
                "hero": [0.24, 0.79],
                "enemies": [[0.62, 0.73], [0.49, 0.68], [0.73, 0.76]],
            },
        },
    ]

    for cfg in pen_hir_scenes:
        out_dir = PUBLIC_DIR / "scenes" / cfg["id"]
        out_dir.mkdir(parents=True, exist_ok=True)
        im = Image.open(find_raw(raw_dir, cfg["raw"])).convert("RGB")
        if im.size != (1600, 900):
            im = im.resize((1600, 900), Image.Resampling.LANCZOS)
        b_bytes = save_webp(im, out_dir / "base.webp", quality=82, sharp_yuv=True)

        # Vista/combat fx_mask: boost localized cyan rune (R) & amber lantern (G) peaks cleanly
        fx = generate_fx_mask(im, "combat" if cfg["id"] == "pen_hir_combat" else "vista", cfg["weather"], out_size=(800, 450))
        small_rgb = np.array(im.resize((800, 450), Image.Resampling.BILINEAR), dtype=np.uint8)
        h_deg, sat, val = rgb_to_hsv_np(small_rgb)
        yy, xx = np.mgrid[0:450, 0:800].astype(np.float32)
        yn, xn = yy / 450.0, xx / 800.0
        fx_arr = np.array(fx, dtype=np.uint8).astype(np.float32)

        # Crisp localized rune glow (slightly softer sat threshold for pale etched cyan on granite)
        cyan_hue = np.clip(1.0 - np.abs(h_deg - 178.0) / 30.0, 0.0, 1.0)
        rune_core = cyan_hue * np.clip((sat - 0.16) / 0.24, 0.0, 1.0) * np.clip((val - 0.44) / 0.30, 0.0, 1.0)
        if cfg["id"] == "pen_hir_cliffs":
            # Restrict rune boost tightly to left standing stone so waves stay in B channel
            rune_roi = np.clip((0.20 - xn) / 0.04, 0.0, 1.0) * np.clip((xn - 0.08) / 0.03, 0.0, 1.0) * np.clip((yn - 0.40) / 0.05, 0.0, 1.0) * np.clip((0.68 - yn) / 0.05, 0.0, 1.0)
            rune_core = rune_core * rune_roi
            # Ensure central Tas de Pois bay water sparkles in B channel
            teal_water = np.clip(1.0 - np.abs(h_deg - 190.0) / 38.0, 0.0, 1.0)
            in_bay = np.clip((yn - 0.34) / 0.16, 0.0, 1.0) * np.clip((xn - 0.28) / 0.10, 0.0, 1.0) * np.clip((0.78 - xn) / 0.08, 0.0, 1.0)
            bay_water = np.clip(teal_water * in_bay * (1.0 - rune_core * 0.8), 0.0, 1.0)
            fx_arr[..., 2] = np.clip(np.maximum(fx_arr[..., 2], bay_water * 255.0), 0, 255)
        else:
            # Combat plate: keep runes strictly on the two menhirs + upper Tas de Pois stack
            left_m = (xn > 0.11) & (xn < 0.21) & (yn > 0.24) & (yn < 0.56)
            stack_m = (xn > 0.55) & (xn < 0.78) & (yn > 0.18) & (yn < 0.48)
            right_m = (xn > 0.79) & (xn < 0.87) & (yn > 0.32) & (yn < 0.58)
            rune_core = rune_core * (left_m | stack_m | right_m).astype(np.float32)

        fx_arr[..., 0] = np.clip(np.maximum(fx_arr[..., 0], rune_core * 240.0), 0, 255)

        # Crisp localized amber lantern glow
        amber_hue = np.clip(1.0 - np.abs(h_deg - 34.0) / 26.0, 0.0, 1.0)
        amber_core = amber_hue * np.clip((sat - 0.26) / 0.30, 0.0, 1.0) * np.clip((val - 0.55) / 0.28, 0.0, 1.0)
        fx_arr[..., 1] = np.clip(np.maximum(fx_arr[..., 1], amber_core * 255.0), 0, 255)
        fx = Image.fromarray(fx_arr.astype(np.uint8), mode="RGBA").filter(ImageFilter.GaussianBlur(radius=0.9))

        m_bytes = save_webp(fx, out_dir / "fx_mask.webp", quality=80, alpha_q=80)
        meta: dict[str, Any] = {
            "id": cfg["id"],
            "uvOrigin": "top-left",
            "kind": cfg["kind"],
            "palette": cfg["palette"],
            "weather": cfg["weather"],
            "base": "base.webp",
            "fxMask": "fx_mask.webp",
            "lights": cfg["lights"],
        }
        if "hotspots" in cfg:
            meta["hotspots"] = cfg["hotspots"]
        if "combatSlots" in cfg:
            meta["combatSlots"] = cfg["combatSlots"]
        (out_dir / "scene.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"  scene/{cfg['id']:16s}: base={b_bytes/1024:6.1f} KB, fx_mask={m_bytes/1024:5.1f} KB")

    # 2. Two Reactivated Hero Sprite Packs (768x512 3x2 sheet <= 90 KB, 256x256 token <= 25 KB)
    heroes = [
        ("barde-tisseur", "hero_barde_tisseur_sheet_raw", "right", ["idle", "windup", "strike", "parry", "dodge", "hurt"], [1.6, 2.2], [2.4, 3.2], "cyan"),
        ("ombrier-yeun", "hero_ombrier_yeun_sheet_v2_raw", "right", ["idle", "windup", "strike", "parry", "dodge", "hurt"], [1.6, 2.2], [2.4, 3.2], "cyan"),
    ]
    cell_w, cell_h = 256, 256
    for char_id, raw_prefix, facing, pose_names, tok_size, cmb_size, glow in heroes:
        out_dir = PUBLIC_DIR / "characters" / char_id
        out_dir.mkdir(parents=True, exist_ok=True)
        raw_sheet = Image.open(find_raw(raw_dir, raw_prefix))
        raw_cells = split_grid_3x2(raw_sheet)

        cutouts = []
        for c in raw_cells:
            cut = extract_white_bg_cutout(c, open_holes=False, preserve_glow=glow, trim=True, pad=4)
            cut = remove_interior_white_pockets(cut, min_px=10)
            cut = remove_border_slivers(cut, border_px=6, max_frac=0.025)
            cutouts.append(cut)

        max_dim = max(max(c.width, c.height) for c in cutouts)
        uniform_scale = (min(cell_w, cell_h) * 0.90) / float(max(1, max_dim))

        sheet_out = Image.new("RGBA", (cell_w * 3, cell_h * 2), (0, 0, 0, 0))
        poses_meta: dict[str, Any] = {}
        for i, (cut, pname) in enumerate(zip(cutouts, pose_names)):
            col = i % 3
            row = i // 3
            nw = max(8, int(round(cut.width * uniform_scale)))
            nh = max(8, int(round(cut.height * uniform_scale)))
            if nw > cell_w - 8:
                r = (cell_w - 8) / float(nw)
                nw, nh = int(round(nw * r)), int(round(nh * r))
            if nh > cell_h - 14:
                r = (cell_h - 14) / float(nh)
                nw, nh = int(round(nw * r)), int(round(nh * r))
            pose_canvas = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
            resized = cut.resize((nw, nh), Image.Resampling.LANCZOS)
            ox = (cell_w - nw) // 2
            oy = cell_h - 10 - nh
            pose_canvas.paste(resized, (ox, oy), resized)
            pose_arr = edge_bleed_rgba(np.array(pose_canvas, dtype=np.uint8), passes=4, alpha_thresh=18)
            sheet_out.paste(Image.fromarray(pose_arr, mode="RGBA"), (col * cell_w, row * cell_h))
            poses_meta[pname] = {
                "uv": [round(col / 3.0, 5), round(row / 2.0, 5), round(1.0 / 3.0, 5), 0.5]
            }

        s_bytes, s_q = save_webp_under_budget(sheet_out, out_dir / "combat_sheet.webp", 90 * 1024)
        tok_img = fit_pose_to_cell(cutouts[0], cell_w=256, cell_h=256, bottom_margin=8, max_fill=0.92)
        t_bytes, t_q = save_webp_under_budget(tok_img, out_dir / "token.webp", 25 * 1024)

        manifest = {
            "id": char_id,
            "uvOrigin": "top-left",
            "facing": facing,
            "tokenSizeM": tok_size,
            "combatSizeM": cmb_size,
            "poses": poses_meta,
        }
        (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"  char/{char_id:16s}: token={t_bytes/1024:5.1f} KB (q={t_q}), combat_sheet={s_bytes/1024:6.1f} KB (q={s_q})")
        assert t_bytes <= 25 * 1024, f"{char_id} token exceeds 25 KB ({t_bytes} bytes)"
        assert s_bytes <= 90 * 1024, f"{char_id} combat_sheet exceeds 90 KB ({s_bytes} bytes)"

    # 3. Two New Pen-Hir Breton NPCs (512x512 portrait <= 85 KB, 256x256 token <= 18 KB)
    pen_hir_npcs = [
        ("malo", "npc_portrait_malo_raw", "npc_token_malo_raw", "none"),
        ("nolwenn", "npc_portrait_nolwenn_raw", "npc_token_nolwenn_raw", "amber"),
    ]
    for npc_id, p_raw_prefix, t_raw_prefix, glow in pen_hir_npcs:
        out_dir = PUBLIC_DIR / "npcs" / npc_id
        out_dir.mkdir(parents=True, exist_ok=True)
        p_raw = Image.open(find_raw(raw_dir, p_raw_prefix))
        pw, ph = p_raw.size
        p_crop = p_raw.crop((3, 3, pw - 3, ph - 3)).convert("RGB").resize((512, 512), Image.Resampling.LANCZOS)
        p_crop = Image.fromarray(normalize_ink_contours(np.array(p_crop, dtype=np.uint8), strength=0.20), mode="RGB")
        p_bytes, p_q = save_webp_under_budget(
            p_crop,
            out_dir / "portrait.webp",
            85 * 1024,
            qualities=((88, 90), (84, 86), (80, 82), (76, 78), (72, 74)),
            sharp_yuv=True,
        )

        t_raw = Image.open(find_raw(raw_dir, t_raw_prefix))
        t_cut = extract_white_bg_cutout(t_raw, open_holes=False, preserve_glow=glow, trim=True, pad=4)
        t_cut = remove_interior_white_pockets(t_cut, min_px=12)
        t_cut = remove_border_slivers(t_cut, border_px=6, max_frac=0.025)
        t_tok = fit_pose_to_cell(t_cut, cell_w=256, cell_h=256, bottom_margin=8, max_fill=0.92)
        t_bytes, t_q = save_webp_under_budget(
            t_tok,
            out_dir / "token.webp",
            18 * 1024,
            qualities=((88, 90), (84, 86), (80, 82), (76, 78), (72, 74), (66, 70)),
        )
        print(f"  npc/{npc_id:10s}: portrait={p_bytes/1024:5.1f} KB (q={p_q}), token={t_bytes/1024:5.1f} KB (q={t_q})")
        assert p_bytes <= 85 * 1024, f"{npc_id} portrait exceeds 85 KB ({p_bytes} bytes)"
        assert t_bytes <= 18 * 1024, f"{npc_id} token exceeds 18 KB ({t_bytes} bytes)"


def main() -> None:
    parser = argparse.ArgumentParser(description="Process Franco-Belgian BD assets for Penn ar Bed: Crozon")
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR, help="Directory containing generated raw sheets")
    parser.add_argument("--pen-hir-only", action="store_true", help="Only process Pen-Hir extension plates, heroes, and NPCs")
    parser.add_argument("--pen-hir-raw-dir", type=Path, default=None, help="Directory containing raw Pen-Hir generated images")
    parser.add_argument("--audit-only", action="store_true", help="Only print payload budget audit")
    args = parser.parse_args()

    if args.pen_hir_only:
        raw_dir = args.pen_hir_raw_dir or args.raw_dir
        process_pen_hir(raw_dir)
    elif not args.audit_only:
        process_scenes(args.raw_dir)
        process_biome_tiles(args.raw_dir)
        process_props_atlas(args.raw_dir)
        process_characters(args.raw_dir)
        process_npcs(args.raw_dir)
    audit_budgets()


if __name__ == "__main__":
    main()
