#!/usr/bin/env python3
"""
Pass 2 BD Overhaul asset builder for Penn ar Bed: Crozon.

Idempotently reads baseline atlases/masks from `git show HEAD:...` and raw
generated 2x2 architectural trimsheets from --raw-dir, producing:
  1) Contract 1: tiles_albedo.webp (1024x512, 8x4, calmed -20% micro-contrast/sat),
     tiles_normal.webp (1024x512), tiles_meta.json.
  2) Contract 2: buildings_bd_albedo.webp (1024x1024, 4x4),
     buildings_bd_normal.webp (1024x1024, per-tile Sobel),
     buildings_bd_emissive.webp (1024x1024, #ffbe55 glass / #000000 mullions),
     buildings_trim_meta.json.
  3) P0-1 + P1-4: props_atlas.webp (1024x1024, <= 450 KB), props_normal.webp (512x512),
     props_atlas.json; props_ext_atlas.webp (1024x1024, <= 550 KB),
     props_ext_normal.webp (512x512), props_ext_atlas.json.
  4) P0-2: Clean stray B-channel streak in public/scenes/yann_tavern/fx_mask.webp
     and audit all 8 scene fx_mask.webp files without touching ocean water masks.
"""

from __future__ import annotations

import argparse
import io
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageFilter

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from process_bd_art import (  # noqa: E402
    CWEBP,
    INK_RGB,
    REPO_ROOT,
    PUBLIC_DIR,
    detect_pivot,
    edge_bleed_rgba,
    rgb_to_hsv_np,
    save_webp,
)

BIOME_DIR = PUBLIC_DIR / "biomes" / "crozon_coast"
SCENES_DIR = PUBLIC_DIR / "scenes"
DEFAULT_TRIMSHEET_RAW_DIR = Path(
    "/home/antigravity/.gemini/jetski/brain/e4be981dd7eb54696b63d50d8d6d4001"
)

# P1-4 corrected relative world scales (width_m, height_m)
P14_SIZE_OVERRIDES: dict[str, list[float]] = {
    "barrels_crates": [1.9, 1.5],
    "forge_anvil": [1.6, 1.5],
    "hearth_fire": [1.9, 1.9],
    "stone_well": [2.4, 2.8],
    "fish_stall": [3.4, 3.0],
    "beached_skiff": [3.8, 2.1],
    "sea_arch": [16.5, 13.0],
    "sea_needle": [9.0, 15.0],
}

# Contract 2 exact 4x4 grid definition: (col, row, name, sheet_prefix, quad_idx, tileable_mode, emissive)
# quad_idx: 0=TL, 1=TR, 2=BL, 3=BR
# tileable_mode: "none" | "hv_level" | "h_level"
TRIMSHEET_LAYOUT: list[tuple[int, int, str, str, int, str, bool]] = [
    # Row 0
    (0, 0, "granite_wall", "trimsheet_walls_roofs", 0, "hv_level", False),
    (1, 0, "timber_plaster_wall", "trimsheet_walls_roofs", 1, "h_level", False),
    (2, 0, "slate_roof", "trimsheet_walls_roofs", 2, "hv_level", False),
    (3, 0, "mossy_slate_roof", "trimsheet_walls_roofs", 3, "hv_level", False),
    # Row 1
    (0, 1, "stone_door", "trimsheet_doors_shutters", 0, "none", False),
    (1, 1, "timber_double_door", "trimsheet_doors_shutters", 1, "none", False),
    (2, 1, "window_shutter_blue", "trimsheet_doors_shutters", 2, "none", True),
    (3, 1, "window_shutter_ochre", "trimsheet_doors_shutters", 3, "none", True),
    # Row 2
    (0, 2, "window_tavern_mullion", "trimsheet_windows_wood", 0, "none", True),
    (1, 2, "church_lancet_window", "trimsheet_windows_wood", 1, "none", True),
    (2, 2, "wood_planks_wall", "trimsheet_windows_wood", 2, "h_level", False),
    (3, 2, "wreck_hull_planks", "trimsheet_windows_wood", 3, "h_level_strong", False),
    # Row 3
    (0, 3, "granite_plinth", "trimsheet_base_parapet", 0, "h_level", False),
    (1, 3, "chimney_masonry", "trimsheet_base_parapet", 1, "h_level", False),
    (2, 3, "chapel_stone_arch", "trimsheet_base_parapet", 2, "none", False),
    (3, 3, "iron_brazier_parapet", "trimsheet_base_parapet", 3, "h_level", False),
]

# Tight window interior bounds (x0, y0, x1, y1 in 256x256 tile space) to prevent
# warm ochre shutter or mossy granite pixels from leaking into emissive glass masks.
WINDOW_OPENING_BOUNDS: dict[str, tuple[int, int, int, int]] = {
    "window_shutter_blue": (86, 79, 170, 191),
    "window_shutter_ochre": (86, 79, 170, 191),
    "window_tavern_mullion": (58, 72, 198, 195),
    "church_lancet_window": (93, 55, 161, 216),
}


def git_show_bytes(rel_path: str, ref: str = "HEAD") -> bytes:
    """Read a tracked file directly from git ref so rebuilds are 100% idempotent."""
    proc = subprocess.run(
        ["git", "show", f"{ref}:{rel_path}"],
        cwd=REPO_ROOT,
        check=True,
        capture_output=True,
    )
    return proc.stdout


def git_show_image(rel_path: str, mode: str = "RGBA", ref: str = "HEAD") -> Image.Image:
    raw = git_show_bytes(rel_path, ref=ref)
    with Image.open(io.BytesIO(raw)) as im:
        return im.convert(mode)


def git_show_json(rel_path: str, ref: str = "HEAD") -> dict[str, Any]:
    return json.loads(git_show_bytes(rel_path, ref=ref).decode("utf-8"))


def save_webp_lossless(img: Image.Image, out_path: Path) -> int:
    """Encode PIL Image losslessly via /usr/bin/cwebp (exact #000000 / mask zeros)."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
        tmp_png = Path(tf.name)
    try:
        img.save(tmp_png, format="PNG")
        subprocess.run(
            [CWEBP, "-quiet", "-lossless", "-z", "9", str(tmp_png), "-o", str(out_path)],
            check=True,
        )
    finally:
        tmp_png.unlink(missing_ok=True)
    return out_path.stat().st_size


def measure_stats(img: Image.Image, is_rgba: bool = False) -> dict[str, float]:
    arr = np.array(img.convert("RGBA" if is_rgba else "RGB"), dtype=np.float32)
    rgb = arr[..., :3]
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    cmax = rgb.max(axis=2)
    cmin = rgb.min(axis=2)
    sat = np.where(cmax > 1.0, (cmax - cmin) / np.maximum(cmax, 1.0), 0.0)
    if is_rgba:
        mask = arr[..., 3] > 20
        fill = float(mask.mean() * 100.0)
        lv = lum[mask]
        sv = sat[mask]
    else:
        fill = 100.0
        lv = lum.ravel()
        sv = sat.ravel()
    p5, p50, p95 = np.percentile(lv, [5, 50, 95])
    return {
        "fill": fill,
        "p5": float(p5),
        "p50": float(p50),
        "p95": float(p95),
        "sat_mean": float(sv.mean()),
        "sat_p50": float(np.median(sv)),
    }


def hsv_to_rgb_np(h_deg: np.ndarray, s: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Convert H in [0..360), S in [0..1], V in [0..1] to float RGB in [0..1]."""
    h = (h_deg % 360.0) / 60.0
    c = v * s
    x = c * (1.0 - np.abs((h % 2.0) - 1.0))
    m = v - c
    r = np.zeros_like(h)
    g = np.zeros_like(h)
    b = np.zeros_like(h)
    i0 = (h >= 0) & (h < 1)
    i1 = (h >= 1) & (h < 2)
    i2 = (h >= 2) & (h < 3)
    i3 = (h >= 3) & (h < 4)
    i4 = (h >= 4) & (h < 5)
    i5 = (h >= 5) & (h < 6)
    r[i0], g[i0], b[i0] = c[i0], x[i0], 0.0
    r[i1], g[i1], b[i1] = x[i1], c[i1], 0.0
    r[i2], g[i2], b[i2] = 0.0, c[i2], x[i2]
    r[i3], g[i3], b[i3] = 0.0, x[i3], c[i3]
    r[i4], g[i4], b[i4] = x[i4], 0.0, c[i4]
    r[i5], g[i5], b[i5] = c[i5], 0.0, x[i5]
    return np.dstack([r + m, g + m, b + m])


def remap_bd_tone(
    img_rgb_or_rgba: Image.Image,
    target_p5: float = 16.0,
    gamma: float = 1.24,
    black_toe: float = 0.03,
    sat_target_mean: float | None = 0.29,
    sat_max_gain: float = 1.65,
    ink_strength: float = 0.52,
    warm_shadow_protect: bool = True,
    preserve_emissive: bool = True,
) -> Image.Image:
    """
    Remap washed-out sprite/architecture tonal curves toward canonical
    Franco-Belgian #0d1114 BD ink matching yann-tavern.webp (p5 ~14-18, sat ~0.28-0.30).

    Preserves cyan arcane runes and warm amber flames/lit window glass panes.
    """
    has_alpha = img_rgb_or_rgba.mode == "RGBA"
    arr = np.array(img_rgb_or_rgba, dtype=np.float32)
    orig_rgb_u8 = np.clip(arr[..., :3], 0, 255).astype(np.uint8)
    rgb = arr[..., :3] / 255.0
    if has_alpha:
        alpha = arr[..., 3]
        valid = alpha > 20.0
    else:
        alpha = None
        valid = np.ones(rgb.shape[:2], dtype=bool)

    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    h_deg, sat, val = rgb_to_hsv_np(orig_rgb_u8)

    # Emissive glow protection mask (cyan runes + warm amber flames/windows)
    glow_w = np.zeros_like(lum)
    if preserve_emissive:
        cyan_w = (
            np.clip(1.0 - np.abs(h_deg - 182.0) / 30.0, 0.0, 1.0)
            * np.clip((sat - 0.20) / 0.24, 0.0, 1.0)
            * np.clip((val - 0.42) / 0.28, 0.0, 1.0)
        )
        amber_w = (
            np.clip(1.0 - np.abs(h_deg - 34.0) / 24.0, 0.0, 1.0)
            * np.clip((sat - 0.34) / 0.28, 0.0, 1.0)
            * np.clip((val - 0.56) / 0.24, 0.0, 1.0)
        )
        # Keep pure bright flame cores protected too
        flame_core = (
            np.clip(1.0 - np.abs(h_deg - 46.0) / 18.0, 0.0, 1.0)
            * np.clip((sat - 0.16) / 0.25, 0.0, 1.0)
            * np.clip((val - 0.78) / 0.18, 0.0, 1.0)
        )
        glow_w = np.clip(np.maximum(np.maximum(cyan_w, amber_w), flame_core), 0.0, 1.0)

    # 1) Measure non-emissive luminance percentiles to anchor p5 exactly to target_p5
    sample_mask = valid & (glow_w < 0.25)
    if sample_mask.sum() < 100:
        sample_mask = valid
    p5_cur = float(np.percentile(lum[sample_mask] * 255.0, 5))
    # Map [black_point .. 255] -> [0 .. 1], solving black_point softly so p5 lands near target_p5
    p5_norm = max(0.01, p5_cur / 255.0)
    t_norm = target_p5 / 255.0
    # After black-toe lift and gamma, solve toe bp such that ((p5_norm - bp)/(1 - bp))^gamma ~ t_norm
    inv_t = t_norm ** (1.0 / gamma)
    bp = (p5_norm - inv_t) / max(1e-4, 1.0 - inv_t)
    bp = float(np.clip(bp, -0.02, 0.16))

    rgb_c = np.clip((rgb - bp) / max(1e-4, 1.0 - bp), 0.0, 1.0)
    rgb_c = np.power(rgb_c, gamma)
    # Soft floor near #0d1114 toe so pure black still reads as ink charcoal, never crushed void
    toe_rgb = (INK_RGB / 255.0) * black_toe * 10.0
    rgb_c = np.clip(rgb_c * (1.0 - 0.035) + toe_rgb[None, None, :] * 0.035, 0.0, 1.0)

    # 2) Harmonize saturation toward Franco-Belgian target mean (smooth roll-off)
    if sat_target_mean is not None:
        rgb_c_u8 = np.clip(rgb_c * 255.0, 0, 255).astype(np.uint8)
        hc, sc, vc = rgb_to_hsv_np(rgb_c_u8)
        cur_sat = float(sc[sample_mask].mean()) if sample_mask.any() else 0.25
        if cur_sat > 1e-4 and sat_target_mean > cur_sat:
            gain = min(sat_max_gain, sat_target_mean / cur_sat)
            # Soft shoulder roll-off avoids over-saturating already vivid hues
            sc_new = np.clip(sc * gain / (1.0 + 0.18 * sc * (gain - 1.0)), 0.0, 0.96)
            # Slight warm/cool richness floor: keep very dark ink nearly neutral
            ink_damp = np.clip((vc - 0.08) / 0.18, 0.35, 1.0)
            sc_blend = sc * (1.0 - ink_damp) + sc_new * ink_damp
            rgb_c = hsv_to_rgb_np(hc, sc_blend, vc)
        elif cur_sat > 1e-4 and sat_target_mean < cur_sat:
            gain = sat_target_mean / cur_sat
            rgb_c = hsv_to_rgb_np(hc, np.clip(sc * gain, 0.0, 1.0), vc)

    # 3) Pull deep contours toward canonical #0d1114 cool-charcoal ink
    lum_c = (0.299 * rgb_c[..., 0] + 0.587 * rgb_c[..., 1] + 0.114 * rgb_c[..., 2]) * 255.0
    ink_mask = np.clip((52.0 - lum_c) / 36.0, 0.0, 1.0) * ink_strength
    if warm_shadow_protect:
        # Avoid muddying rich warm wood/amber shadows slightly less
        ink_mask = ink_mask * (1.0 - glow_w * 0.95)
    ink_f = INK_RGB / 255.0
    rgb_c = rgb_c * (1.0 - ink_mask[..., None]) + ink_f[None, None, :] * ink_mask[..., None]

    # 4) Blend original bright emissive pixels back (keep runes & flames radiant!)
    rgb_out = rgb_c * (1.0 - glow_w[..., None]) + rgb * glow_w[..., None]
    out_u8 = np.clip(rgb_out * 255.0, 0, 255).astype(np.uint8)

    if has_alpha:
        rgba = np.dstack([out_u8, np.clip(alpha, 0, 255).astype(np.uint8)])
        return Image.fromarray(rgba, mode="RGBA")
    return Image.fromarray(out_u8, mode="RGB")


def compute_tile_normal_grid(
    tiles: list[Image.Image],
    cols: int,
    rows: int,
    tile_size: int,
    strength: float = 1.65,
    blur_radius: float = 0.7,
    periodic_flags: list[bool] | None = None,
) -> Image.Image:
    """Compute per-tile tangent-space Sobel normal map with zero cross-tile bleed."""
    atlas_n = Image.new("RGB", (cols * tile_size, rows * tile_size), (128, 128, 255))
    for idx, tile_im in enumerate(tiles):
        is_periodic = True if periodic_flags is None else periodic_flags[idx]
        rgb = np.array(tile_im.convert("RGB"), dtype=np.float32)
        lum = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]) / 255.0
        gray = Image.fromarray(np.clip(lum * 255.0, 0, 255).astype(np.uint8), mode="L")
        if is_periodic:
            tiled = np.tile(np.array(gray, dtype=np.uint8), (3, 3))
            blurred_tiled = (
                np.array(
                    Image.fromarray(tiled, mode="L").filter(
                        ImageFilter.GaussianBlur(radius=blur_radius)
                    ),
                    dtype=np.float32,
                )
                / 255.0
            )
            hmap = blurred_tiled[tile_size : tile_size * 2, tile_size : tile_size * 2]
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
        else:
            if blur_radius > 0:
                gray = gray.filter(ImageFilter.GaussianBlur(radius=blur_radius))
            hmap = np.array(gray, dtype=np.float32) / 255.0
            p = np.pad(hmap, 1, mode="edge")
            dx = (p[:-2, 2:] + 2.0 * p[1:-1, 2:] + p[2:, 2:]) - (
                p[:-2, :-2] + 2.0 * p[1:-1, :-2] + p[2:, :-2]
            )
            dy = (p[2:, :-2] + 2.0 * p[2:, 1:-1] + p[2:, 2:]) - (
                p[:-2, :-2] + 2.0 * p[:-2, 1:-1] + p[:-2, 2:]
            )

        nx = -dx * strength
        ny = dy * strength  # OpenGL +Y up
        nz = np.ones_like(nx)
        inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
        n_rgb = np.dstack(
            [
                np.clip((nx * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
                np.clip((ny * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
                np.clip((nz * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
            ]
        ).astype(np.uint8)
        col = idx % cols
        row = idx // cols
        atlas_n.paste(Image.fromarray(n_rgb, mode="RGB"), (col * tile_size, row * tile_size))
    return atlas_n


def compute_prop_normal_halfres(atlas_1024: Image.Image, target_size: int = 512, strength: float = 2.6) -> Image.Image:
    """Compute Sobel normal map at 1024x1024 (flat outside alpha), downsample cleanly and renormalize."""
    arr = np.array(atlas_1024.convert("RGBA"), dtype=np.float32)
    rgb = arr[..., :3]
    alpha = arr[..., 3]
    lum = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]) / 255.0
    gray = Image.fromarray(np.clip(lum * 255.0, 0, 255).astype(np.uint8), mode="L").filter(
        ImageFilter.GaussianBlur(radius=0.8)
    )
    hmap = np.array(gray, dtype=np.float32) / 255.0
    p = np.pad(hmap, 1, mode="edge")
    dx = (p[:-2, 2:] + 2.0 * p[1:-1, 2:] + p[2:, 2:]) - (
        p[:-2, :-2] + 2.0 * p[1:-1, :-2] + p[2:, :-2]
    )
    dy = (p[2:, :-2] + 2.0 * p[2:, 1:-1] + p[2:, 2:]) - (
        p[:-2, :-2] + 2.0 * p[:-2, 1:-1] + p[:-2, 2:]
    )
    nx = -dx * strength
    ny = dy * strength
    nz = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len

    # Flatten outside opaque islands before downsampling
    flat = alpha < 28
    nx[flat] = 0.0
    ny[flat] = 0.0
    nz[flat] = 1.0

    n_full = np.dstack(
        [
            np.clip((nx * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((ny * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((nz * 0.5 + 0.5) * 255.0, 0, 255),
        ]
    ).astype(np.uint8)
    n_half_im = Image.fromarray(n_full, mode="RGB").resize(
        (target_size, target_size), Image.Resampling.BILINEAR
    )
    a_half = np.array(
        Image.fromarray(alpha.astype(np.uint8), mode="L").resize(
            (target_size, target_size), Image.Resampling.BILINEAR
        ),
        dtype=np.float32,
    )
    nh = (np.array(n_half_im, dtype=np.float32) / 255.0) * 2.0 - 1.0
    nh[a_half < 20] = [0.0, 0.0, 1.0]
    lens = np.sqrt(np.sum(nh * nh, axis=2, keepdims=True) + 1e-8)
    nh = nh / lens
    out_u8 = np.clip((nh * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    return Image.fromarray(out_u8, mode="RGB")


# =============================================================================
# MaxRects Best-Short-Side-Fit Bin Packer
# =============================================================================

def _rect_intersects(a: tuple[int, int, int, int], b: tuple[int, int, int, int]) -> bool:
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    return ax < bx + bw and ax + aw > bx and ay < by + bh and ay + ah > by


def _rect_contains(outer: tuple[int, int, int, int], inner: tuple[int, int, int, int]) -> bool:
    ox, oy, ow, oh = outer
    ix, iy, iw, ih = inner
    return ix >= ox and iy >= oy and ix + iw <= ox + ow and iy + ih <= oy + oh


def maxrects_pack(
    sizes: list[tuple[str, int, int]],
    atlas_size: int = 1024,
    pad: int = 4,
) -> dict[str, tuple[int, int, int, int]] | None:
    """
    Pack (key, w, h) rectangles inside atlas_size x atlas_size with minimum `pad`
    pixels between neighbors and outer border using MaxRects Best-Short-Side-Fit.
    """
    # Reserve pad/2 around each item, plus outer margin pad/2 so neighbor gap >= pad.
    half_pad = pad // 2
    usable_w = atlas_size - pad
    usable_h = atlas_size - pad
    free_rects: list[tuple[int, int, int, int]] = [(half_pad, half_pad, usable_w, usable_h)]
    placed: dict[str, tuple[int, int, int, int]] = {}

    # Order largest area first, tie-break by max side
    ordered = sorted(sizes, key=lambda item: (-(item[1] * item[2]), -max(item[1], item[2])))

    for key, rw, rh in ordered:
        bw = rw + pad
        bh = rh + pad
        best_idx = -1
        best_short = 10**9
        best_long = 10**9
        best_pos = (0, 0)
        for idx, (fx, fy, fw, fh) in enumerate(free_rects):
            if bw <= fw and bh <= fh:
                left_h = fw - bw
                left_v = fh - bh
                short_side = min(left_h, left_v)
                long_side = max(left_h, left_v)
                if short_side < best_short or (short_side == best_short and long_side < best_long):
                    best_short = short_side
                    best_long = long_side
                    best_idx = idx
                    best_pos = (fx, fy)
        if best_idx < 0:
            return None
        px, py = best_pos
        new_node = (px, py, bw, bh)
        placed[key] = (px + half_pad, py + half_pad, rw, rh)

        # Split free rectangles intersecting new_node
        next_free: list[tuple[int, int, int, int]] = []
        for fr in free_rects:
            if not _rect_intersects(fr, new_node):
                next_free.append(fr)
                continue
            fx, fy, fw, fh = fr
            nx, ny, nw, nh = new_node
            if nx > fx:
                next_free.append((fx, fy, nx - fx, fh))
            if nx + nw < fx + fw:
                next_free.append((nx + nw, fy, (fx + fw) - (nx + nw), fh))
            if ny > fy:
                next_free.append((fx, fy, fw, ny - fy))
            if ny + nh < fy + fh:
                next_free.append((fx, ny + nh, fw, (fy + fh) - (ny + nh)))

        # Prune contained rectangles
        pruned: list[tuple[int, int, int, int]] = []
        for i, ri in enumerate(next_free):
            contained = False
            for j, rj in enumerate(next_free):
                if i != j and _rect_contains(rj, ri):
                    contained = True
                    break
            if not contained:
                pruned.append(ri)
        free_rects = pruned

    return placed


def pack_props_maxrects(
    items: dict[str, Image.Image],
    atlas_size: int = 1024,
    pad: int = 4,
) -> tuple[Image.Image, dict[str, tuple[int, int, int, int]], float]:
    """Binary-search largest uniform scale factor fitting all items cleanly into atlas_size."""
    lo, hi = 0.25, 1.0
    best_scale = 0.25
    best_rects: dict[str, tuple[int, int, int, int]] | None = None

    for _ in range(18):
        mid = (lo + hi) * 0.5
        sizes = [
            (k, max(8, int(round(im.width * mid))), max(8, int(round(im.height * mid))))
            for k, im in items.items()
        ]
        res = maxrects_pack(sizes, atlas_size=atlas_size, pad=pad)
        if res is not None:
            best_scale = mid
            best_rects = res
            lo = mid
        else:
            hi = mid

    if best_rects is None:
        raise RuntimeError(f"Could not pack {len(items)} props into {atlas_size}x{atlas_size}")

    # Paste resized props onto canvas, bleeding RGB within a 2px margin per sprite (no overlap!)
    canvas = np.zeros((atlas_size, atlas_size, 4), dtype=np.uint8)
    final_rects: dict[str, tuple[int, int, int, int]] = {}
    bleed_margin = max(1, pad // 2)
    for key, (px, py, tw, th) in best_rects.items():
        resized = items[key].resize((tw, th), Image.Resampling.LANCZOS)
        # Pad sprite by bleed_margin so edge-bleed fills bilinear guard border without touching neighbors
        padded = np.zeros((th + 2 * bleed_margin, tw + 2 * bleed_margin, 4), dtype=np.uint8)
        padded[bleed_margin : bleed_margin + th, bleed_margin : bleed_margin + tw] = np.array(
            resized, dtype=np.uint8
        )
        padded = edge_bleed_rgba(padded, passes=bleed_margin + 2, alpha_thresh=18)
        # Only write padded alpha inside exact sprite rect; keep guard border RGB-only (alpha=0)
        y0, x0 = py - bleed_margin, px - bleed_margin
        y1, x1 = y0 + padded.shape[0], x0 + padded.shape[1]
        cy0, cx0 = max(0, y0), max(0, x0)
        cy1, cx1 = min(atlas_size, y1), min(atlas_size, x1)
        sub = padded[cy0 - y0 : cy1 - y0, cx0 - x0 : cx1 - x0]
        # Blend only where destination alpha is 0 or inside this sprite
        dst = canvas[cy0:cy1, cx0:cx1]
        write_mask = (sub[..., 3] > 0) | (dst[..., 3] == 0)
        # Guard RGB only fills empty background slots
        dst[write_mask, :3] = sub[write_mask, :3]
        alpha_mask = sub[..., 3] > 0
        dst[alpha_mask, 3] = sub[alpha_mask, 3]
        canvas[cy0:cy1, cx0:cx1] = dst
        final_rects[key] = (px, py, tw, th)

    return Image.fromarray(canvas, mode="RGBA"), final_rects, best_scale


# =============================================================================
# Stage 1: Tiles Atlas (Contract 1)
# =============================================================================

def calm_tile(tile_im: Image.Image, contrast_mul: float = 0.80, sat_mul: float = 0.80) -> Image.Image:
    """
    Calm background terrain tile micro-noise contrast and saturation by -20%
    while protecting crisp deep #0d1114 ink lines from lifting to grey or crushing.
    """
    rgb = np.array(tile_im.convert("RGB"), dtype=np.float32)
    h, w, _ = rgb.shape

    # Periodic Gaussian low-pass to isolate high-frequency micro-noise per tile
    tiled = np.tile(rgb.astype(np.uint8), (3, 3, 1))
    low_tiled = np.array(
        Image.fromarray(tiled, mode="RGB").filter(ImageFilter.GaussianBlur(radius=2.0)),
        dtype=np.float32,
    )
    low = low_tiled[h : 2 * h, w : 2 * w]
    hf = rgb - low
    mean_rgb = rgb.mean(axis=(0, 1), keepdims=True)

    # Reduce both micro-noise HF and overall midtone spread by 20%
    calmed = mean_rgb + (low - mean_rgb) * contrast_mul + hf * contrast_mul

    # Reduce saturation by 20%
    calmed_u8 = np.clip(calmed, 0, 255).astype(np.uint8)
    hd, sat, val = rgb_to_hsv_np(calmed_u8)
    sat_calmed = np.clip(sat * sat_mul, 0.0, 1.0)
    out = hsv_to_rgb_np(hd, sat_calmed, val) * 255.0

    # Protect dark ink contours (lum < 50) strongly so linework stays crisp without lifting or crushing
    lum_orig = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    ink_keep = np.clip((52.0 - lum_orig) / 30.0, 0.0, 1.0) * 0.96
    out = out * (1.0 - ink_keep[..., None]) + rgb * ink_keep[..., None]

    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB")


def build_tiles_atlas() -> dict[str, Any]:
    print("\n=== Stage 1: Tiles Atlas (1024x512, 8x4, -20% calm) ===")
    src_atlas = git_show_image("public/biomes/crozon_coast/tiles_albedo.webp", mode="RGB")
    src_meta = git_show_json("public/biomes/crozon_coast/tiles_meta.json")

    cols, rows, tile_sz = 8, 4, 128
    tiles_orig: list[Image.Image] = []
    tiles_calm: list[Image.Image] = []

    out_meta_tiles: list[dict[str, Any]] = []
    src_by_gid = {t["gid"]: t for t in src_meta["tiles"]}

    for gid in range(1, 33):
        t = src_by_gid[gid]
        c_old, r_old = int(t["col"]), int(t["row"])
        crop = src_atlas.crop(
            (c_old * tile_sz, r_old * tile_sz, (c_old + 1) * tile_sz, (r_old + 1) * tile_sz)
        )
        tiles_orig.append(crop)
        tiles_calm.append(calm_tile(crop, contrast_mul=0.76, sat_mul=0.79))

        col = (gid - 1) % cols
        row = (gid - 1) // cols
        out_meta_tiles.append(
            {
                "gid": gid,
                "id": t["id"],
                "group": t["group"],
                "walkable": t["walkable"],
                "col": col,
                "row": row,
                "uv": [col / 8.0, row / 4.0, 0.125, 0.25],
            }
        )

    out_albedo = Image.new("RGB", (cols * tile_sz, rows * tile_sz))
    for idx, tim in enumerate(tiles_calm):
        out_albedo.paste(tim, ((idx % cols) * tile_sz, (idx // cols) * tile_sz))

    # Measure micro-noise reduction (std of Laplacian-like residual)
    orig_top = np.array(src_atlas.crop((0, 0, 1024, 512)), dtype=np.float32)
    new_arr = np.array(out_albedo, dtype=np.float32)
    orig_stats = measure_stats(src_atlas.crop((0, 0, 1024, 512)), is_rgba=False)
    new_stats = measure_stats(out_albedo, is_rgba=False)
    orig_hf = np.std(orig_top - np.array(Image.fromarray(orig_top.astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.0)), dtype=np.float32))
    new_hf = np.std(new_arr - np.array(out_albedo.filter(ImageFilter.GaussianBlur(2.0)), dtype=np.float32))

    out_normal = compute_tile_normal_grid(
        tiles_calm, cols=cols, rows=rows, tile_size=tile_sz, strength=1.65, blur_radius=0.7
    )

    alb_bytes = save_webp(out_albedo, BIOME_DIR / "tiles_albedo.webp", quality=86, sharp_yuv=True)
    nrm_bytes = save_webp(out_normal, BIOME_DIR / "tiles_normal.webp", quality=84, sharp_yuv=False)

    out_meta = {
        "biome": src_meta.get("biome", "crozon_coast"),
        "atlasSize": [1024, 512],
        "tileSize": 128,
        "columns": 8,
        "rows": 4,
        "uvOrigin": "top-left",
        "tiles": out_meta_tiles,
    }
    meta_path = BIOME_DIR / "tiles_meta.json"
    meta_path.write_text(json.dumps(out_meta, indent=2) + "\n", encoding="utf-8")

    print(
        f"  tiles_albedo.webp: {alb_bytes} B | orig p5={orig_stats['p5']:.1f} sat={orig_stats['sat_mean']:.3f} hf={orig_hf:.2f}"
        f" -> new p5={new_stats['p5']:.1f} sat={new_stats['sat_mean']:.3f} hf={new_hf:.2f}"
        f" (sat {(new_stats['sat_mean']/orig_stats['sat_mean']-1)*100:+.1f}%, hf {(new_hf/orig_hf-1)*100:+.1f}%)"
    )
    print(f"  tiles_normal.webp: {nrm_bytes} B | tiles_meta.json: {meta_path.stat().st_size} B")
    return {
        "albedo_bytes": alb_bytes,
        "normal_bytes": nrm_bytes,
        "stats": new_stats,
        "orig_stats": orig_stats,
        "hf_delta_pct": float((new_hf / orig_hf - 1.0) * 100.0),
    }


# =============================================================================
# Stage 2: Architectural BD Trimsheet (Contract 2)
# =============================================================================

def find_latest_sheet(raw_dir: Path, prefix: str) -> Path:
    matches = sorted(raw_dir.glob(f"{prefix}_*.jpg")) + sorted(raw_dir.glob(f"{prefix}_*.png"))
    if not matches:
        raise FileNotFoundError(f"Missing generated trimsheet matching {prefix}_* in {raw_dir}")
    return matches[-1]


def level_tile_illumination(tile_im: Image.Image, mode: str) -> Image.Image:
    """Gentle low-frequency illumination leveling without washing out crisp #0d1114 ink."""
    if mode == "none":
        return tile_im
    arr = np.array(tile_im.convert("RGB"), dtype=np.float32)
    h, w, _ = arr.shape
    mean_rgb = arr.mean(axis=(0, 1), keepdims=True)
    if mode == "hv_level":
        low = np.array(
            tile_im.convert("RGB").filter(ImageFilter.GaussianBlur(radius=28)),
            dtype=np.float32,
        )
        arr = arr - (low - mean_rgb) * 0.48
    elif mode in ("h_level", "h_level_strong"):
        # Level only horizontally (preserves vertical gradients like damp plinth moss & chimney soot)
        col_mean = arr.mean(axis=0, keepdims=True)
        row_1d = Image.fromarray(np.clip(np.repeat(col_mean, 8, axis=0), 0, 255).astype(np.uint8), mode="RGB")
        col_low = np.array(row_1d.filter(ImageFilter.GaussianBlur(radius=24)), dtype=np.float32)[4:5, :, :]
        strength = 0.90 if mode == "h_level_strong" else 0.45
        arr = arr - (col_low - mean_rgb) * strength
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")


def extract_window_emissive(tile_im: Image.Image, name: str) -> Image.Image:
    """
    Build crisp RGB emissive mask for a window cell: pure #000000 everywhere except
    lit amber glass panes glowing #ffbe55, strictly preserving dark #0d1114 mullions,
    diamond lead cames, stone tracery, and shutters as pure #000000!
    """
    arr = np.array(tile_im.convert("RGB"), dtype=np.float32)
    h, w, _ = arr.shape
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    # Restrict strictly to the interior glass opening so shutters/moss never glow
    x0, y0, x1, y1 = WINDOW_OPENING_BOUNDS[name]
    roi = np.zeros((h, w), dtype=bool)
    roi[y0:y1, x0:x1] = True

    # Identify warm amber glass panes vs dark mullions/frames/stone
    warm = r - b
    # Stone mortar is warm-ish grey with low (r-b) ~15-35; lit glass has (r-b) > 52 and high brightness
    glass_score = (
        np.clip((lum - 118.0) / 56.0, 0.0, 1.0)
        * np.clip((warm - 52.0) / 48.0, 0.0, 1.0)
        * np.clip((g - 110.0) / 48.0, 0.0, 1.0)
    )
    # Sharpen transition cleanly so mullions stay razor-crisp pure #000000
    glass_mask = np.where(roi, np.clip((glass_score - 0.18) / 0.52, 0.0, 1.0), 0.0)

    # Extra kill on dark leaded cames & thick mullions (lum < 108 -> hard 0)
    mullion_kill = lum < 112.0
    glass_mask[mullion_kill] = 0.0

    # Extra kill on brownish oak frame bars where r - b is moderate and saturation is lower than lit glass
    frame_kill = (lum < 148.0) & (warm < 78.0)
    glass_mask[frame_kill] = 0.0

    # Map cleanly to canonical #ffbe55 (255, 190, 85)
    target_color = np.array([255.0, 190.0, 85.0], dtype=np.float32)
    em_rgb = glass_mask[..., None] * target_color[None, None, :]
    return Image.fromarray(np.clip(em_rgb, 0, 255).astype(np.uint8), mode="RGB")


def build_buildings_trimsheet(raw_dir: Path) -> dict[str, Any]:
    print("\n=== Stage 2: Architectural BD Trimsheet (1024x1024, 4x4) ===")
    sheet_cache: dict[str, Image.Image] = {}
    for _, _, _, prefix, _, _, _ in TRIMSHEET_LAYOUT:
        if prefix not in sheet_cache:
            path = find_latest_sheet(raw_dir, prefix)
            sheet_cache[prefix] = Image.open(path).convert("RGB")
            print(f"  loaded {prefix}: {path.name} ({sheet_cache[prefix].size})")

    tile_sz = 256
    albedo_atlas = Image.new("RGB", (1024, 1024), (13, 17, 20))
    emissive_atlas = Image.new("RGB", (1024, 1024), (0, 0, 0))
    tiles_for_normal: list[Image.Image] = [Image.new("RGB", (tile_sz, tile_sz))] * 16
    periodic_flags: list[bool] = [False] * 16
    meta_tiles: dict[str, dict[str, Any]] = {}

    # Preserve pre-tone-remap raw window tiles for crisp emissive extraction
    for col, row, name, prefix, qidx, tmode, is_em in TRIMSHEET_LAYOUT:
        sheet = sheet_cache[prefix]
        sw, sh = sheet.size
        mx, my = sw // 2, sh // 2
        # Clean inner-seam inset (4px) and outer inset (2px) to prevent any cross-quadrant bleed
        inner, outer = 4, 2
        qboxes = [
            (outer, outer, mx - inner, my - inner),
            (mx + inner, outer, sw - outer, my - inner),
            (outer, my + inner, mx - inner, sh - outer),
            (mx + inner, my + inner, sw - outer, sh - outer),
        ]
        q_im = sheet.crop(qboxes[qidx]).resize((tile_sz, tile_sz), Image.Resampling.LANCZOS)
        q_raw_for_em = q_im.copy()
        q_leveled = level_tile_illumination(q_im, tmode)

        # Harmonize toward yann-tavern #0d1114 ink (p5 ~16, keeping architectural grey stone honest
        # rather than artificially neon while enriching timber, shutters, moss, and amber glass!)
        q_toned = remap_bd_tone(
            q_leveled,
            target_p5=15.5,
            gamma=1.18,
            black_toe=0.025,
            sat_target_mean=None,  # compute per-tile gentle boost below
            ink_strength=0.55,
            preserve_emissive=True,
        )
        # Gentle chromatic unification (+18% sat, capped smoothly) so stone stays coastal & shutters pop
        qt_arr = np.array(q_toned, dtype=np.uint8)
        hd, sat, val = rgb_to_hsv_np(qt_arr)
        sat_boost = 1.18 if tmode != "none" else 1.15
        sat_new = np.clip(sat * sat_boost / (1.0 + 0.16 * sat * (sat_boost - 1.0)), 0.0, 0.94)
        # Restore crisp un-tinted emissive amber glass hues in window cells
        if is_em:
            em_tmp = extract_window_emissive(q_raw_for_em, name)
            em_mask = (np.array(em_tmp, dtype=np.float32).max(axis=2) / 255.0)
            q_rgb = hsv_to_rgb_np(hd, sat_new, val) * 255.0
            raw_f = np.array(q_raw_for_em, dtype=np.float32)
            # Keep glowing glass bright & warm, preserving crisp dark mullions
            q_rgb = q_rgb * (1.0 - em_mask[..., None]) + raw_f * em_mask[..., None]
            q_final = Image.fromarray(np.clip(q_rgb, 0, 255).astype(np.uint8), mode="RGB")
            emissive_atlas.paste(em_tmp, (col * tile_sz, row * tile_sz))
        else:
            q_final = Image.fromarray(
                np.clip(hsv_to_rgb_np(hd, sat_new, val) * 255.0, 0, 255).astype(np.uint8),
                mode="RGB",
            )

        albedo_atlas.paste(q_final, (col * tile_sz, row * tile_sz))
        idx = row * 4 + col
        tiles_for_normal[idx] = q_final
        periodic_flags[idx] = tmode == "hv_level"

        meta_tiles[name] = {
            "col": col,
            "row": row,
            "uv": [col / 4.0, row / 4.0, 0.25, 0.25],
            "emissive": is_em,
        }

    normal_atlas = compute_tile_normal_grid(
        tiles_for_normal,
        cols=4,
        rows=4,
        tile_size=tile_sz,
        strength=2.2,
        blur_radius=0.7,
        periodic_flags=periodic_flags,
    )

    alb_bytes = save_webp(albedo_atlas, BIOME_DIR / "buildings_bd_albedo.webp", quality=88, sharp_yuv=True)
    nrm_bytes = save_webp(normal_atlas, BIOME_DIR / "buildings_bd_normal.webp", quality=86, sharp_yuv=False)
    # Lossless WebP ensures pure #000000 outside window panes and razor-sharp #000000 mullions!
    em_bytes = save_webp_lossless(emissive_atlas, BIOME_DIR / "buildings_bd_emissive.webp")

    trim_meta = {
        "uvOrigin": "top-left",
        "atlasSize": [1024, 1024],
        "grid": [4, 4],
        "tileSize": 256,
        "tiles": meta_tiles,
    }
    meta_path = BIOME_DIR / "buildings_trim_meta.json"
    meta_path.write_text(json.dumps(trim_meta, indent=2) + "\n", encoding="utf-8")

    st = measure_stats(albedo_atlas, is_rgba=False)
    em_arr = np.array(emissive_atlas, dtype=np.uint8)
    em_nonzero_px = int((em_arr.max(axis=2) > 0).sum())
    # Verify non-window cells are 100% pure #000000
    window_cells = {(2, 1), (3, 1), (0, 2), (1, 2)}
    stray_em = 0
    for r in range(4):
        for c in range(4):
            if (c, r) not in window_cells:
                sub = em_arr[r * 256 : (r + 1) * 256, c * 256 : (c + 1) * 256]
                stray_em += int((sub.max(axis=2) > 0).sum())

    print(
        f"  buildings_bd_albedo.webp: {alb_bytes} B | p5={st['p5']:.1f} p50={st['p50']:.1f} p95={st['p95']:.1f} sat={st['sat_mean']:.3f}"
    )
    print(f"  buildings_bd_normal.webp: {nrm_bytes} B")
    print(f"  buildings_bd_emissive.webp: {em_bytes} B | lit_px={em_nonzero_px} stray_non_window_px={stray_em}")
    print(f"  buildings_trim_meta.json: {meta_path.stat().st_size} B")
    return {
        "albedo_bytes": alb_bytes,
        "normal_bytes": nrm_bytes,
        "emissive_bytes": em_bytes,
        "stats": st,
        "emissive_lit_px": em_nonzero_px,
        "emissive_stray_px": stray_em,
    }


# =============================================================================
# Stage 3: Repack & Unify Props Atlases (P0-1 + P1-4)
# =============================================================================

def rebuild_prop_atlas(
    name: str,
    webp_rel: str,
    json_rel: str,
    normal_name: str,
    max_bytes: int,
    target_sat: float = 0.29,
) -> dict[str, Any]:
    print(f"\n=== Stage 3 ({name}): Repack 2048->1024 + BD Ink Unification ===")
    src_img = git_show_image(webp_rel, mode="RGBA")
    src_json = git_show_json(json_rel)
    sw, sh = src_img.size

    orig_stats = measure_stats(src_img, is_rgba=True)
    orig_bytes = len(git_show_bytes(webp_rel))

    items: dict[str, Image.Image] = {}
    meta_by_key: dict[str, dict[str, Any]] = {}
    for key, val in src_json.items():
        if key == "uvOrigin":
            continue
        u, v, w, h = val["uv"]
        x0 = max(0, int(round(u * sw)))
        y0 = max(0, int(round(v * sh)))
        x1 = min(sw, int(round((u + w) * sw)))
        y1 = min(sh, int(round((v + h) * sh)))
        crop = src_img.crop((x0, y0, x1, y1))

        # Tightly trim fully transparent outer border before repacking
        a = np.array(crop.split()[-1], dtype=np.uint8)
        ys, xs = np.nonzero(a > 12)
        if len(xs) > 0:
            crop = crop.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))

        items[key] = crop
        meta_by_key[key] = dict(val)

    # Pack into 1024x1024 with pad=4 px
    atlas_raw, rects, pack_scale = pack_props_maxrects(items, atlas_size=1024, pad=4)

    # Remap tonal curve globally on the packed atlas so all props share exact unified ink stats!
    atlas_toned = remap_bd_tone(
        atlas_raw,
        target_p5=15.8,
        gamma=1.22,
        black_toe=0.025,
        sat_target_mean=target_sat,
        sat_max_gain=1.95,
        ink_strength=0.58,
        preserve_emissive=True,
    )
    # Clean RGB bleed into transparent borders after tone remap so bilinear fringes stay dark-ink clean
    arr_t = np.array(atlas_toned, dtype=np.uint8)
    arr_t = edge_bleed_rgba(arr_t, passes=2, alpha_thresh=18)
    atlas_final = Image.fromarray(arr_t, mode="RGBA")

    # Compute crisp 512x512 tangent normal map (renormalized after downsample)
    normal_final = compute_prop_normal_halfres(atlas_final, target_size=512, strength=2.6)

    # Encode WebP, lowering quality gently only if exceeding max_bytes budget
    out_webp = BIOME_DIR / f"{name}.webp"
    out_norm = BIOME_DIR / normal_name
    chosen_q = 82
    out_bytes = 0
    for q in (84, 80, 76, 72, 68):
        chosen_q = q
        out_bytes = save_webp(atlas_final, out_webp, quality=q, sharp_yuv=True, alpha_q=92)
        if out_bytes <= max_bytes:
            break
    nrm_bytes = save_webp(normal_final, out_norm, quality=82, sharp_yuv=False)

    # Build updated JSON preserving EVERY propId key & metadata flag + P1-4 scales
    out_json: dict[str, Any] = {"uvOrigin": "top-left"}
    for key in meta_by_key:
        entry = dict(meta_by_key[key])
        px, py, tw, th = rects[key]
        entry["uv"] = [
            round(px / 1024.0, 5),
            round(py / 1024.0, 5),
            round(tw / 1024.0, 5),
            round(th / 1024.0, 5),
        ]
        # Recompute bottom-center pivotY from final packed sprite
        sub = atlas_final.crop((px, py, px + tw, py + th))
        _, piv_y = detect_pivot(sub)
        entry["pivotY"] = piv_y
        if key in P14_SIZE_OVERRIDES:
            entry["sizeM"] = list(P14_SIZE_OVERRIDES[key])
        out_json[key] = entry

    out_json_path = BIOME_DIR / f"{name}.json"
    out_json_path.write_text(json.dumps(out_json, indent=2) + "\n", encoding="utf-8")

    new_stats = measure_stats(atlas_final, is_rgba=True)
    # Check pairwise bbox overlaps just to guarantee packing integrity
    rect_list = list(rects.items())
    overlaps = 0
    for i in range(len(rect_list)):
        k1, (x1, y1, w1, h1) = rect_list[i]
        for j in range(i + 1, len(rect_list)):
            k2, (x2, y2, w2, h2) = rect_list[j]
            if x1 < x2 + w2 and x1 + w1 > x2 and y1 < y2 + h2 and y1 + h1 > y2:
                overlaps += 1

    print(
        f"  {name}.webp: {len(items)} props | scale={pack_scale:.3f} | q={chosen_q} | "
        f"{orig_bytes} B -> {out_bytes} B (budget <= {max_bytes} B) | overlaps={overlaps}"
    )
    print(
        f"    orig: fill={orig_stats['fill']:.1f}% p5={orig_stats['p5']:.1f} p50={orig_stats['p50']:.1f} p95={orig_stats['p95']:.1f} sat={orig_stats['sat_mean']:.3f}"
    )
    print(
        f"    new : fill={new_stats['fill']:.1f}% p5={new_stats['p5']:.1f} p50={new_stats['p50']:.1f} p95={new_stats['p95']:.1f} sat={new_stats['sat_mean']:.3f}"
    )
    print(f"  {normal_name}: 512x512, {nrm_bytes} B")
    return {
        "count": len(items),
        "scale": pack_scale,
        "quality": chosen_q,
        "orig_bytes": orig_bytes,
        "bytes": out_bytes,
        "normal_bytes": nrm_bytes,
        "orig_stats": orig_stats,
        "stats": new_stats,
        "overlaps": overlaps,
    }


# =============================================================================
# Stage 4: Clean yann_tavern/fx_mask.webp & Audit All 8 Scene Masks (P0-2)
# =============================================================================

def clean_and_audit_fx_masks() -> list[dict[str, Any]]:
    print("\n=== Stage 4: P0-2 fx_mask.webp Clean & Audit ===")
    results: list[dict[str, Any]] = []
    for mask_path in sorted(SCENES_DIR.glob("*/fx_mask.webp")):
        scene_id = mask_path.parent.name
        rel_path = f"public/scenes/{scene_id}/fx_mask.webp"
        orig_img = git_show_image(rel_path, mode="RGBA")
        arr = np.array(orig_img, dtype=np.uint8)
        h, w, _ = arr.shape
        R, G, B, A = arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3]

        before_b100_a0 = int(((B > 100) & (A == 0)).sum())
        before_g100_a0 = int(((G > 100) & (A == 0)).sum())
        before_r100_a0 = int(((R > 100) & (A == 0)).sum())
        before_g100_tot = int((G > 100).sum())
        before_b100_tot = int((B > 100).sum())
        before_r100_tot = int((R > 100).sum())

        cleaned = False
        zeroed_px = 0
        out_bytes = mask_path.stat().st_size

        if scene_id == "yann_tavern":
            yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
            yn = yy / float(h)
            xn = xx / float(w)
            # Zero stray horizontal rain/water streak in tavern wall/beam below window
            streak_box = (yn >= 0.41) & (yn <= 0.46) & (xn >= 0.08) & (xn <= 0.42)
            stray_b = (B > 80) & (A < 10)
            kill_mask = (streak_box & (B > 0)) | stray_b
            zeroed_px = int((kill_mask & (B > 0)).sum())
            arr[kill_mask, 2] = 0
            out_im = Image.fromarray(arr, mode="RGBA")
            # Lossless ensures exact 0s on killed streak and preserves all 2,954 G>100 hearth/lantern pixels identically
            out_bytes = save_webp_lossless(out_im, mask_path)
            cleaned = True
            R, G, B, A = arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3]

        after_b100_a0 = int(((B > 100) & (A == 0)).sum())
        after_g100_a0 = int(((G > 100) & (A == 0)).sum())
        after_r100_a0 = int(((R > 100) & (A == 0)).sum())
        after_g100_tot = int((G > 100).sum())

        bbox_str = "-"
        if before_b100_a0 > 0:
            orig_arr = np.array(orig_img, dtype=np.uint8)
            ys, xs = np.nonzero((orig_arr[..., 2] > 100) & (orig_arr[..., 3] == 0))
            bbox_str = f"x={xs.min()/w:.2f}..{xs.max()/w:.2f}, y={ys.min()/h:.2f}..{ys.max()/h:.2f}"

        print(
            f"  {scene_id:16s} | B>100&A=0: {before_b100_a0:5d}->{after_b100_a0:5d} "
            f"| G>100&A=0: {before_g100_a0:3d} (tot {before_g100_tot:4d}->{after_g100_tot:4d}) "
            f"| R>100&A=0: {before_r100_a0:3d} (tot {before_r100_tot:3d}) "
            f"| cleaned={cleaned} (zeroed={zeroed_px}) | B_bbox={bbox_str}"
        )
        results.append(
            {
                "scene": scene_id,
                "before_b100_a0": before_b100_a0,
                "after_b100_a0": after_b100_a0,
                "before_b100_tot": before_b100_tot,
                "before_g100_a0": before_g100_a0,
                "before_g100_tot": before_g100_tot,
                "after_g100_tot": after_g100_tot,
                "before_r100_a0": before_r100_a0,
                "before_r100_tot": before_r100_tot,
                "cleaned": cleaned,
                "zeroed_px": zeroed_px,
                "bytes": out_bytes,
                "b_bbox": bbox_str,
            }
        )
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description="Build Pass 2 BD Overhaul assets.")
    parser.add_argument(
        "--raw-dir",
        type=Path,
        default=DEFAULT_TRIMSHEET_RAW_DIR,
        help="Directory containing generated trimsheet_*.jpg 2x2 sheets.",
    )
    args = parser.parse_args()

    build_tiles_atlas()
    build_buildings_trimsheet(args.raw_dir)
    rebuild_prop_atlas(
        name="props_atlas",
        webp_rel="public/biomes/crozon_coast/props_atlas.webp",
        json_rel="public/biomes/crozon_coast/props_atlas.json",
        normal_name="props_normal.webp",
        max_bytes=450 * 1024,
        target_sat=0.33,
    )
    rebuild_prop_atlas(
        name="props_ext_atlas",
        webp_rel="public/biomes/crozon_coast/props_ext_atlas.webp",
        json_rel="public/biomes/crozon_coast/props_ext_atlas.json",
        normal_name="props_ext_normal.webp",
        max_bytes=550 * 1024,
        target_sat=0.34,
    )
    clean_and_audit_fx_masks()
    print("\nDone! Inspect all generated WebP files visually before committing.")


if __name__ == "__main__":
    main()
