#!/usr/bin/env python3
"""
V7 1024x1024 Seamless Franco-Belgian Dark-Fantasy Painterly PBR Texture & Normal-Map Generator
for PENN-AR-BED : LE VOILE D'YS (Blender 4.0 SubSurf SkinnedMesh Pipeline).

Outputs 1024x1024 PBR texture sets (albedo, tangent-space OpenGL normal, roughness,
plus metallic & emissive where appropriate) into /tmp/pab_char_pbr_textures/.
"""

import math
import os
import time
from typing import Callable, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT_DIR = "/tmp/pab_char_pbr_textures"
SIZE = 1024


# =============================================================================
# VECTORIZED SEAMLESS PERIODIC NOISE & TANGENT-SPACE NORMAL UTILITIES
# =============================================================================

def periodic_value_noise(size: int, period_x: int, period_y: int, rng: np.random.Generator) -> np.ndarray:
    """100% seamlessly tileable 2D quintic-interpolated value noise in [0, 1]."""
    grid = rng.random((period_y, period_x), dtype=np.float32)
    ys = np.linspace(0, period_y, size, endpoint=False, dtype=np.float32)
    xs = np.linspace(0, period_x, size, endpoint=False, dtype=np.float32)

    y0 = np.floor(ys).astype(np.int32)
    x0 = np.floor(xs).astype(np.int32)
    y1 = (y0 + 1) % period_y
    x1 = (x0 + 1) % period_x

    fy = ys - y0
    fx = xs - x0
    # Quintic fade for zero C2 normal artifacts
    sy = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0)
    sx = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0)

    c00 = grid[np.ix_(y0, x0)]
    c10 = grid[np.ix_(y0, x1)]
    c01 = grid[np.ix_(y1, x0)]
    c11 = grid[np.ix_(y1, x1)]

    top = c00 + (c10 - c00) * sx[None, :]
    bot = c01 + (c11 - c01) * sx[None, :]
    return top + (bot - top) * sy[:, None]


def tileable_fbm(
    size: int,
    base_px: int,
    base_py: int,
    octaves: int,
    seed: int,
    persistence: float = 0.5,
) -> np.ndarray:
    """Seamless multi-octave fractal Brownian motion normalized to [0, 1]."""
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    px, py = base_px, base_py
    for _ in range(octaves):
        acc += amp * periodic_value_noise(size, min(px, size), min(py, size), rng)
        norm += amp
        amp *= persistence
        px = min(size, px * 2)
        py = min(size, py * 2)
    return acc / max(norm, 1e-6)


def warp_array(arr: np.ndarray, dx: np.ndarray, dy: np.ndarray) -> np.ndarray:
    """Seamlessly domain-warps a 2D array with bilinear wrap sampling."""
    h, w = arr.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    sx = np.mod(xx + dx, float(w))
    sy = np.mod(yy + dy, float(h))
    fx = sx - np.floor(sx)
    fy = sy - np.floor(sy)
    x0 = np.floor(sx).astype(np.int32) % w
    y0 = np.floor(sy).astype(np.int32) % h
    x1 = (x0 + 1) % w
    y1 = (y0 + 1) % h
    c00 = arr[y0, x0]
    c10 = arr[y0, x1]
    c01 = arr[y1, x0]
    c11 = arr[y1, x1]
    return (c00 * (1 - fx) + c10 * fx) * (1 - fy) + (c01 * (1 - fx) + c11 * fx) * fy


def height_to_normal(height: np.ndarray, strength: float = 6.0, wrap: bool = True) -> np.ndarray:
    """
    Converts a float32 heightfield [0, 1] into an OpenGL/Blender/glTF
    tangent-space normal map (+X right, +Y up, +Z out) using Scharr derivatives.
    Uses wrapped sampling for tileable materials and edge clamping for portraits/medallions.
    """
    h = height.astype(np.float32)
    if wrap:
        tl = np.roll(np.roll(h, 1, axis=0), 1, axis=1)
        tc = np.roll(h, 1, axis=0)
        tr = np.roll(np.roll(h, 1, axis=0), -1, axis=1)
        ml = np.roll(h, 1, axis=1)
        mr = np.roll(h, -1, axis=1)
        bl = np.roll(np.roll(h, -1, axis=0), 1, axis=1)
        bc = np.roll(h, -1, axis=0)
        br = np.roll(np.roll(h, -1, axis=0), -1, axis=1)
    else:
        p = np.pad(h, 1, mode="edge")
        tl, tc, tr = p[:-2, :-2], p[:-2, 1:-1], p[:-2, 2:]
        ml, mr = p[1:-1, :-2], p[1:-1, 2:]
        bl, bc, br = p[2:, :-2], p[2:, 1:-1], p[2:, 2:]

    dx = (3.0 * tr + 10.0 * mr + 3.0 * br - 3.0 * tl - 10.0 * ml - 3.0 * bl) / 32.0
    dy = (3.0 * bl + 10.0 * bc + 3.0 * br - 3.0 * tl - 10.0 * tc - 3.0 * tr) / 32.0

    # OpenGL tangent-space: u increases right (+x_img), v increases UP (-y_img)
    nx = -dx * strength
    ny = dy * strength
    nz = np.ones_like(h, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)

    rgb = np.empty((h.shape[0], h.shape[1], 3), dtype=np.uint8)
    rgb[..., 0] = np.clip((nx * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    rgb[..., 1] = np.clip((ny * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    rgb[..., 2] = np.clip((nz * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    return rgb


def hex_to_rgb(h: str) -> np.ndarray:
    h = h.lstrip("#")
    return np.array([int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)], dtype=np.float32)


def lerp_rgb(c0: str, c1: str, t: np.ndarray) -> np.ndarray:
    a = hex_to_rgb(c0)[None, None, :]
    b = hex_to_rgb(c1)[None, None, :]
    w = np.clip(t, 0.0, 1.0)[..., None]
    return a + (b - a) * w


def to_rgb_img(arr: np.ndarray) -> Image.Image:
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")


def to_gray_img(arr: np.ndarray) -> Image.Image:
    return Image.fromarray(np.clip(arr * 255.0, 0, 255).astype(np.uint8), mode="L")


def draw_wrapped_pil(size: int, fn: Callable[[int, int], None], wrap_x: bool = True, wrap_y: bool = True) -> None:
    xs = (-size, 0, size) if wrap_x else (0,)
    ys = (-size, 0, size) if wrap_y else (0,)
    for ox in xs:
        for oy in ys:
            fn(ox, oy)


def add_bd_pen_hatching(
    albedo_img: Image.Image,
    height_img: Image.Image,
    seed: int,
    count: int = 340,
    alpha: float = 0.28,
    min_len: int = 24,
    max_len: int = 62,
    mask: Optional[np.ndarray] = None,
    wrap: bool = True,
    ink_rgb_tuple: Tuple[float, float, float] = (15.0, 17.0, 20.0),
) -> Tuple[np.ndarray, np.ndarray]:
    """Draws fine diagonal Franco-Belgian dip-pen cross-hatching lines, optionally masked to creases."""
    rng = np.random.default_rng(seed)
    overlay = Image.new("L", (SIZE, SIZE), 0)
    od = ImageDraw.Draw(overlay)
    for _ in range(count):
        cx = float(rng.uniform(0, SIZE))
        cy = float(rng.uniform(0, SIZE))
        n_lines = int(rng.integers(3, 7))
        length = float(rng.uniform(min_len, max_len))
        ang = -0.78 + float(rng.uniform(-0.18, 0.18))
        if rng.random() < 0.25:
            ang = 0.72 + float(rng.uniform(-0.16, 0.16))
        dx = math.cos(ang) * length
        dy = math.sin(ang) * length
        spacing = float(rng.uniform(5.0, 8.5))
        for k in range(n_lines):
            x0 = cx + k * spacing * 0.85
            y0 = cy + k * spacing * 0.45
            draw_wrapped_pil(
                SIZE,
                lambda ox, oy, x0=x0, y0=y0: od.line(
                    [(x0 + ox, y0 + oy), (x0 + dx + ox, y0 + dy + oy)],
                    fill=int(rng.integers(140, 235)),
                    width=1 if rng.random() > 0.25 else 2,
                ),
                wrap_x=wrap,
                wrap_y=wrap,
            )
    hatch = np.asarray(overlay, dtype=np.float32) / 255.0
    if mask is not None:
        hatch = hatch * np.clip(mask, 0.0, 1.0)

    alb = np.asarray(albedo_img, dtype=np.float32)
    hgt = np.asarray(height_img, dtype=np.float32) / 255.0

    ink_rgb = np.array(ink_rgb_tuple, dtype=np.float32)[None, None, :]
    w = (hatch * alpha)[..., None]
    alb = alb * (1.0 - w) + ink_rgb * w
    hgt = np.clip(hgt - hatch * 0.06, 0.0, 1.0)
    return alb, hgt


def save_material(
    name: str,
    albedo: np.ndarray,
    height: np.ndarray,
    roughness: np.ndarray,
    normal_strength: float = 7.0,
    metallic: Optional[np.ndarray] = None,
    emissive: Optional[np.ndarray] = None,
    wrap_normal: bool = True,
    sharpen_albedo: float = 0.35,
) -> dict:
    """Saves a complete PBR texture pack into OUT_DIR and returns paths."""
    alb_img = to_rgb_img(albedo)
    if sharpen_albedo > 0.0:
        pct = int(round(sharpen_albedo * 100.0))
        alb_img = alb_img.filter(ImageFilter.UnsharpMask(radius=1.15, percent=pct, threshold=3))
    norm_arr = height_to_normal(height, strength=normal_strength, wrap=wrap_normal)
    norm_img = Image.fromarray(norm_arr, mode="RGB")
    rough_img = to_gray_img(np.clip(roughness, 0.0, 1.0))

    files = {}
    for suffix, img in [("albedo", alb_img), ("normal", norm_img), ("roughness", rough_img)]:
        p = os.path.join(OUT_DIR, f"{name}_{suffix}.png")
        img.save(p, compress_level=4)
        files[suffix] = p

    if metallic is not None:
        p = os.path.join(OUT_DIR, f"{name}_metallic.png")
        to_gray_img(np.clip(metallic, 0.0, 1.0)).save(p, compress_level=4)
        files["metallic"] = p

    if emissive is not None:
        p = os.path.join(OUT_DIR, f"{name}_emissive.png")
        to_rgb_img(emissive).save(p, compress_level=4)
        files["emissive"] = p

    return files


# =============================================================================
# 1. FORGED IRON — Hammered medieval steel plates, rivets, wear & crevice ink
# =============================================================================

def gen_forged_iron() -> dict:
    rng = np.random.default_rng(10101)
    macro = tileable_fbm(SIZE, 4, 4, 4, seed=101)
    micro = tileable_fbm(SIZE, 32, 32, 3, seed=102)

    # Blacksmith hammer dimples via tiled radial indentations
    dimples = np.ones((SIZE, SIZE), dtype=np.float32) * 0.56
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    for _ in range(160):
        cx = float(rng.uniform(0, SIZE))
        cy = float(rng.uniform(0, SIZE))
        rad = float(rng.uniform(18.0, 44.0))
        dx = np.minimum(np.abs(xx - cx), SIZE - np.abs(xx - cx))
        dy = np.minimum(np.abs(yy - cy), SIZE - np.abs(yy - cy))
        d2 = (dx * dx + dy * dy) / (rad * rad)
        dent = np.clip(1.0 - d2, 0.0, 1.0)
        dimples -= dent * dent * float(rng.uniform(0.05, 0.12))
    dimples = np.clip(dimples, 0.25, 0.72)

    base_alb = lerp_rgb("#454e56", "#68737c", macro * 0.55 + (dimples - 0.35) * 0.9 + micro * 0.18)
    base_h = np.clip(dimples * 0.65 + macro * 0.2 + micro * 0.15, 0.0, 1.0)
    rough = 0.36 + (1.0 - dimples) * 0.14 + (1.0 - macro) * 0.06
    metal = 0.80 + macro * 0.08 - (1.0 - dimples) * 0.05

    # Paint armor plate seams, edge wear highlights, scratches & embossed forged rivets
    alb_img = to_rgb_img(base_alb)
    h_img = to_gray_img(base_h)
    r_img = to_gray_img(rough)
    m_img = to_gray_img(metal)
    ad, hd, rd, md = ImageDraw.Draw(alb_img), ImageDraw.Draw(h_img), ImageDraw.Draw(r_img), ImageDraw.Draw(m_img)

    # 2x4 overlapping riveted armor plate courses
    rows, cols = 4, 2
    rh, cw = SIZE // rows, SIZE // cols
    crevice_mask = np.zeros((SIZE, SIZE), dtype=np.float32)
    cm_img = Image.new("L", (SIZE, SIZE), 0)
    cmd = ImageDraw.Draw(cm_img)

    for r in range(rows):
        y0 = r * rh
        offset = (r % 2) * (cw // 2)
        # Horizontal plate overlap seam
        ad.line([(0, y0), (SIZE, y0)], fill=(20, 24, 28), width=7)
        ad.line([(0, y0 + 5), (SIZE, y0 + 5)], fill=(122, 134, 144), width=3)  # bright steel edge wear
        hd.line([(0, y0), (SIZE, y0)], fill=28, width=8)
        hd.line([(0, y0 + 6), (SIZE, y0 + 6)], fill=215, width=4)
        rd.line([(0, y0), (SIZE, y0)], fill=int(0.56 * 255), width=9)
        md.line([(0, y0), (SIZE, y0)], fill=int(0.58 * 255), width=7)
        cmd.rectangle([0, max(0, y0 - 26), SIZE, min(SIZE, y0 + 26)], fill=220)

        for c in range(-1, cols + 1):
            x0 = (c * cw + offset) % SIZE
            ad.line([(x0, y0), (x0, y0 + rh)], fill=(22, 26, 30), width=6)
            ad.line([(x0 + 4, y0 + 4), (x0 + 4, y0 + rh - 4)], fill=(116, 128, 138), width=2)
            hd.line([(x0, y0), (x0, y0 + rh)], fill=34, width=6)
            rd.line([(x0, y0), (x0, y0 + rh)], fill=int(0.55 * 255), width=7)
            cmd.rectangle([max(0, x0 - 20), y0, min(SIZE, x0 + 20), y0 + rh], fill=200)

            # Rivets along top/bottom of each iron plate
            for rx_off in (36, cw // 2, cw - 36):
                rx = (x0 + rx_off) % SIZE
                for ry in (y0 + 28, y0 + rh - 28):
                    def draw_rivet(ox: int, oy: int, rx=rx, ry=ry) -> None:
                        x, y = rx + ox, ry + oy
                        ad.ellipse([x - 13, y - 13, x + 13, y + 13], fill=(22, 26, 30))
                        ad.ellipse([x - 10, y - 10, x + 10, y + 10], fill=(92, 102, 110))
                        ad.ellipse([x - 7, y - 8, x + 3, y + 2], fill=(138, 148, 156))
                        hd.ellipse([x - 13, y - 13, x + 13, y + 13], fill=40)
                        hd.ellipse([x - 10, y - 10, x + 10, y + 10], fill=232)
                        hd.ellipse([x - 5, y - 5, x + 5, y + 5], fill=252)
                        rd.ellipse([x - 10, y - 10, x + 10, y + 10], fill=int(0.32 * 255))
                        md.ellipse([x - 10, y - 10, x + 10, y + 10], fill=int(0.88 * 255))
                    draw_wrapped_pil(SIZE, draw_rivet)

    # Fine battle scratches & worn steel nicks
    for _ in range(180):
        sx = float(rng.uniform(0, SIZE))
        sy = float(rng.uniform(0, SIZE))
        sl = float(rng.uniform(18, 78))
        sa = float(rng.uniform(-0.8, 0.8))
        ex, ey = sx + math.cos(sa) * sl, sy + math.sin(sa) * sl
        bright = rng.random() > 0.35
        col = (126, 138, 148) if bright else (28, 32, 36)
        draw_wrapped_pil(
            SIZE,
            lambda ox, oy, sx=sx, sy=sy, ex=ex, ey=ey, col=col: (
                ad.line([(sx + ox, sy + oy), (ex + ox, ey + oy)], fill=col, width=1),
                hd.line([(sx + ox, sy + oy), (ex + ox, ey + oy)], fill=62 if not bright else 195, width=1),
            ),
        )

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=1.1))
    crevice_mask = np.asarray(cm_img.filter(ImageFilter.GaussianBlur(radius=8)), dtype=np.float32) / 255.0
    crevice_mask = np.clip(crevice_mask * 0.85 + 0.15, 0.0, 1.0)
    alb_arr, h_arr = add_bd_pen_hatching(alb_img, h_img, seed=103, count=360, alpha=0.30, mask=crevice_mask)
    rough_arr = np.clip(np.asarray(r_img, dtype=np.float32) / 255.0, 0.34, 0.54)
    metal_arr = np.clip(np.asarray(m_img, dtype=np.float32) / 255.0, 0.72, 0.90)

    return save_material("forged_iron", alb_arr, h_arr, rough_arr, normal_strength=7.5, metallic=metal_arr)


# =============================================================================
# 2. OILED BRIGANDINE — Espresso-umber stitched leather plates & tarnished brass rivets
# =============================================================================

def gen_oiled_brigandine() -> dict:
    rng = np.random.default_rng(20202)
    macro = tileable_fbm(SIZE, 4, 4, 4, seed=201)
    pebble = tileable_fbm(SIZE, 64, 64, 3, seed=202)
    creases = tileable_fbm(SIZE, 8, 3, 4, seed=203)
    fold_ridge = np.abs(creases * 2.0 - 1.0)

    # Rich dark espresso-umber leather (#34271f -> #4a382c, ZERO bright orange!)
    alb = lerp_rgb("#34271f", "#4a382c", macro * 0.55 + pebble * 0.25 + fold_ridge * 0.22)
    # Darken worn fold valleys slightly
    alb *= (0.86 + 0.18 * fold_ridge)[..., None]

    height = np.clip(0.52 + pebble * 0.14 + fold_ridge * 0.16 + macro * 0.08, 0.0, 1.0)
    rough = np.clip(0.58 + (1.0 - fold_ridge) * 0.16 + pebble * 0.06, 0.55, 0.78)
    metal = np.zeros((SIZE, SIZE), dtype=np.float32)

    alb_img = to_rgb_img(alb)
    h_img = to_gray_img(height)
    r_img = to_gray_img(rough)
    m_img = to_gray_img(metal)
    ad, hd, rd, md = ImageDraw.Draw(alb_img), ImageDraw.Draw(h_img), ImageDraw.Draw(r_img), ImageDraw.Draw(m_img)

    # 4x4 stitched leather brigandine armor panels
    cols, rows = 4, 4
    cw, rh = SIZE // cols, SIZE // rows
    for r in range(rows):
        for c in range(cols):
            x0, y0 = c * cw, r * rh
            x1, y1 = x0 + cw, y0 + rh

            # Subtle per-plate oiled tint variation (stays strictly dark espresso-umber)
            tint = int(rng.integers(-6, 7))
            # Baked AO perimeter shading inside each leather panel
            ad.rectangle([x0, y0, x1, y1], outline=(16, 12, 10), width=10)
            ad.rectangle([x0 + 6, y0 + 6, x1 - 6, y1 - 6], outline=(32 + tint, 24 + tint, 19 + tint), width=5)
            ad.line([(x0 + 9, y0 + 9), (x1 - 9, y0 + 9)], fill=(90, 72, 58), width=2)  # worn top bevel
            ad.line([(x0 + 9, y0 + 9), (x0 + 9, y1 - 9)], fill=(86, 68, 54), width=2)

            hd.rectangle([x0, y0, x1, y1], outline=24, width=10)
            hd.rectangle([x0 + 8, y0 + 8, x1 - 8, y1 - 8], outline=186, width=4)
            rd.rectangle([x0, y0, x1, y1], outline=int(0.84 * 255), width=10)

            # Waxed linen cross-stitching along panel borders
            for sx in range(x0 + 22, x1 - 18, 18):
                for sy in (y0 + 18, y1 - 18):
                    ad.line([(sx - 4, sy - 3), (sx + 4, sy + 3)], fill=(142, 124, 98), width=2)
                    ad.line([(sx + 4, sy - 3), (sx - 4, sy + 3)], fill=(134, 116, 90), width=2)
                    hd.line([(sx - 4, sy - 3), (sx + 4, sy + 3)], fill=215, width=2)
            for sy in range(y0 + 34, y1 - 24, 18):
                for sx in (x0 + 18, x1 - 18):
                    ad.line([(sx - 2, sy - 4), (sx + 2, sy + 4)], fill=(138, 120, 94), width=2)
                    hd.line([(sx - 2, sy - 4), (sx + 2, sy + 4)], fill=210, width=2)

            # 4 dark tarnished antique-brass rivets per brigandine plate
            for rx in (x0 + 46, x1 - 46):
                for ry in (y0 + 46, y1 - 46):
                    # Dark leather compression halo (AO)
                    ad.ellipse([rx - 15, ry - 15, rx + 15, ry + 15], fill=(20, 15, 12))
                    # Tarnished antique brass stud dome
                    ad.ellipse([rx - 11, ry - 11, rx + 11, ry + 11], fill=(122, 96, 52))
                    ad.ellipse([rx - 8, ry - 8, rx + 4, ry + 4], fill=(168, 138, 80))
                    ad.ellipse([rx - 11, ry - 11, rx + 11, ry + 11], outline=(18, 13, 10), width=2)
                    hd.ellipse([rx - 14, ry - 14, rx + 14, ry + 14], fill=42)
                    hd.ellipse([rx - 11, ry - 11, rx + 11, ry + 11], fill=232)
                    hd.ellipse([rx - 5, ry - 5, rx + 5, ry + 5], fill=254)
                    rd.ellipse([rx - 11, ry - 11, rx + 11, ry + 11], fill=int(0.40 * 255))
                    md.ellipse([rx - 11, ry - 11, rx + 11, ry + 11], fill=int(0.74 * 255))

    # Leather wear scuffs
    for _ in range(130):
        sx, sy = float(rng.uniform(0, SIZE)), float(rng.uniform(0, SIZE))
        sl = float(rng.uniform(20, 68))
        sa = float(rng.uniform(-1.0, 1.0))
        ex, ey = sx + math.cos(sa) * sl, sy + math.sin(sa) * sl
        col = (84, 66, 52) if rng.random() > 0.45 else (28, 20, 16)
        draw_wrapped_pil(
            SIZE,
            lambda ox, oy, sx=sx, sy=sy, ex=ex, ey=ey, col=col: ad.line(
                [(sx + ox, sy + oy), (ex + ox, ey + oy)], fill=col, width=2
            ),
        )

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=1.0))
    alb_arr, h_arr = add_bd_pen_hatching(alb_img, h_img, seed=204, count=280, alpha=0.22)
    rough_arr = np.asarray(r_img, dtype=np.float32) / 255.0
    metal_arr = np.asarray(m_img, dtype=np.float32) / 255.0

    return save_material("oiled_brigandine", alb_arr, h_arr, rough_arr, normal_strength=8.0, metallic=metal_arr)


# =============================================================================
# 3. WOLF PELT — Dense layered painterly grey-brown shaggy fur strands + directional normal
# =============================================================================

def gen_wolf_pelt() -> dict:
    rng = np.random.default_rng(30303)
    undercoat = tileable_fbm(SIZE, 6, 4, 4, seed=301)
    fine_noise = tileable_fbm(SIZE, 48, 12, 3, seed=302)

    # Dark charcoal-taupe underfur base (#322d27 -> #575046)
    base_alb = lerp_rgb("#2e2924", "#5c5449", undercoat * 0.72 + fine_noise * 0.28)
    base_h = np.clip(0.28 + undercoat * 0.2 + fine_noise * 0.14, 0.0, 1.0)

    alb_img = to_rgb_img(base_alb)
    h_img = to_gray_img(base_h)
    ad, hd = ImageDraw.Draw(alb_img), ImageDraw.Draw(h_img)

    # 22 staggered rows of overlapping shaggy tapered wolf-fur tufts (top-to-bottom shingle layering!)
    rows = 22
    tufts_per_row = 18
    for r in range(rows):
        base_y = (r / rows) * SIZE
        for t in range(tufts_per_row):
            tx = ((t + (r % 2) * 0.5) / tufts_per_row) * SIZE + float(rng.uniform(-22, 22))
            ty = base_y + float(rng.uniform(-16, 16))
            tw = float(rng.uniform(28, 52))
            tl = float(rng.uniform(86, 152))
            lean = float(rng.uniform(-24, 24))
            roll = rng.random()

            # Wolf pelt palette: #4a443c -> #7b7265 with ash-silver tips and deep ink roots
            if roll < 0.34:
                root_col, mid_col, tip_col = (34, 30, 27), (86, 80, 72), (132, 124, 112)
            elif roll < 0.70:
                root_col, mid_col, tip_col = (44, 38, 32), (108, 99, 86), (148, 139, 124)
            else:
                root_col, mid_col, tip_col = (28, 26, 24), (70, 65, 58), (110, 103, 94)

            def draw_tuft(ox: int, oy: int, tx=tx, ty=ty, tw=tw, tl=tl, lean=lean,
                          root_col=root_col, mid_col=mid_col, tip_col=tip_col) -> None:
                x0, y0 = tx + ox, ty + oy
                # Deep dark-ink drop shadow under fur tuft
                sh_poly = [
                    (x0 - tw * 0.54, y0 + 6),
                    (x0 - tw * 0.24 + lean * 0.45, y0 + tl * 0.66),
                    (x0 + lean, y0 + tl + 10),
                    (x0 + tw * 0.28 + lean * 0.45, y0 + tl * 0.62),
                    (x0 + tw * 0.54, y0 + 6),
                ]
                ad.polygon(sh_poly, fill=(20, 18, 16))
                hd.polygon(sh_poly, fill=35)

                # Main shaggy tuft base-to-mid
                poly_main = [
                    (x0 - tw * 0.48, y0),
                    (x0 - tw * 0.22 + lean * 0.48, y0 + tl * 0.62),
                    (x0 + lean, y0 + tl),
                    (x0 + tw * 0.22 + lean * 0.48, y0 + tl * 0.62),
                    (x0 + tw * 0.48, y0),
                ]
                ad.polygon(poly_main, fill=mid_col)
                hd.polygon(poly_main, fill=165)

                # Dark fur root blend near top of tuft
                poly_root = [
                    (x0 - tw * 0.44, y0),
                    (x0 - tw * 0.28 + lean * 0.2, y0 + tl * 0.3),
                    (x0 + tw * 0.28 + lean * 0.2, y0 + tl * 0.3),
                    (x0 + tw * 0.44, y0),
                ]
                ad.polygon(poly_root, fill=root_col)

                # Frosted ash-taupe tapered lower highlight center
                poly_tip = [
                    (x0 - tw * 0.26 + lean * 0.25, y0 + tl * 0.36),
                    (x0 + lean * 0.96, y0 + tl * 0.94),
                    (x0 + tw * 0.26 + lean * 0.25, y0 + tl * 0.36),
                ]
                ad.polygon(poly_tip, fill=tip_col)
                hd.polygon(poly_tip, fill=232)

                # Crisp Franco-Belgian ink outline on tuft flanks
                ad.line([(x0 - tw * 0.46, y0 + 4), (x0 + lean, y0 + tl), (x0 + tw * 0.46, y0 + 4)], fill=(24, 21, 19), width=2)

            draw_wrapped_pil(SIZE, draw_tuft)

    # 2,800 individual directional guard hairs & ink accents for crisp shaggy fur micro-relief
    for _ in range(2800):
        x = float(rng.uniform(0, SIZE))
        y = float(rng.uniform(0, SIZE))
        length = float(rng.uniform(22, 62))
        drift = float(rng.uniform(-10, 10))
        bright = rng.random() > 0.52
        col = (158, 150, 136) if bright else (26, 23, 20)
        hval = 238 if bright else 52
        w = 1 if rng.random() > 0.3 else 2
        draw_wrapped_pil(
            SIZE,
            lambda ox, oy, x=x, y=y, length=length, drift=drift, col=col, hval=hval, w=w: (
                ad.line([(x + ox, y + oy), (x + drift + ox, y + length + oy)], fill=col, width=w),
                hd.line([(x + ox, y + oy), (x + drift + ox, y + length + oy)], fill=hval, width=w),
            ),
        )

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=1.0))
    alb_arr = np.asarray(alb_img, dtype=np.float32)
    h_arr = np.asarray(h_img, dtype=np.float32) / 255.0
    rough_arr = np.clip(0.83 + (1.0 - h_arr) * 0.12, 0.82, 0.95)

    return save_material("wolf_pelt", alb_arr, h_arr, rough_arr, normal_strength=9.5)


# =============================================================================
# 4. WET OILSKIN — Heavy salt-stained slate-navy waxed maritime canvas (+ Yann olive variant)
# =============================================================================

def _gen_oilskin_variant(name: str, dark_hex: str, light_hex: str, seed_base: int) -> dict:
    rng = np.random.default_rng(seed_base)
    macro = tileable_fbm(SIZE, 4, 3, 4, seed=seed_base + 1)
    folds_raw = tileable_fbm(SIZE, 10, 2, 4, seed=seed_base + 2)
    damp_patches = tileable_fbm(SIZE, 5, 5, 4, seed=seed_base + 3)

    # Coarse waxed maritime sailcloth warp/weft micro-weave
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    weave_x = np.sin(xx * (2.0 * math.pi / 6.0))
    weave_y = np.sin(yy * (2.0 * math.pi / 6.0))
    weave = 0.5 + 0.25 * weave_x + 0.25 * weave_y

    fold_wave = np.sin(folds_raw * math.pi * 4.0) * 0.5 + 0.5
    alb = lerp_rgb(dark_hex, light_hex, macro * 0.45 + fold_wave * 0.42 + weave * 0.13)

    # Subtle dried sea-salt spray tide crust near lower hem (v < 0.24 => bottom py > 0.76*SIZE)
    v_bot = np.clip((yy.astype(np.float32) / SIZE - 0.68) / 0.32, 0.0, 1.0)
    salt_noise = tileable_fbm(SIZE, 14, 14, 4, seed=seed_base + 4)
    salt_mask = v_bot * np.clip((salt_noise - 0.52) * 2.4, 0.0, 1.0) * 0.38
    salt_col = np.array([152.0, 162.0, 164.0], dtype=np.float32)[None, None, :]
    alb = alb * (1.0 - salt_mask[..., None]) + salt_col * salt_mask[..., None]

    # Rain-darkened wet sheen puddles => genuine damp oilskin roughness 0.34..0.56!
    wetness = np.clip((damp_patches - 0.35) * 1.45, 0.0, 1.0)
    alb *= (1.0 - wetness * 0.14)[..., None]
    rough = np.clip(0.55 - wetness * 0.21 + salt_mask * 0.25, 0.34, 0.58)
    height = np.clip(0.45 + fold_wave * 0.32 + weave * 0.12 + macro * 0.10, 0.0, 1.0)

    alb_img = to_rgb_img(alb)
    h_img = to_gray_img(height)
    r_img = to_gray_img(rough)
    ad, hd, rd = ImageDraw.Draw(alb_img), ImageDraw.Draw(h_img), ImageDraw.Draw(r_img)

    # Bold double-welted stitched mariner coat seams + horizontal yoke seam
    for sx in (192, 512, 832):
        ad.line([(sx, 0), (sx, SIZE)], fill=(14, 18, 22), width=6)
        ad.line([(sx + 5, 0), (sx + 5, SIZE)], fill=(74, 88, 96), width=2)
        hd.line([(sx, 0), (sx, SIZE)], fill=30, width=7)
        rd.line([(sx, 0), (sx, SIZE)], fill=int(0.62 * 255), width=8)
        for sy in range(10, SIZE, 20):
            ad.line([(sx - 10, sy), (sx - 10, sy + 10)], fill=(154, 152, 138), width=2)
            ad.line([(sx + 10, sy), (sx + 10, sy + 10)], fill=(154, 152, 138), width=2)
            hd.line([(sx - 10, sy), (sx - 10, sy + 10)], fill=222, width=2)
            hd.line([(sx + 10, sy), (sx + 10, sy + 10)], fill=222, width=2)

    for sy in (340, 720):
        ad.line([(0, sy), (SIZE, sy)], fill=(15, 19, 23), width=5)
        hd.line([(0, sy), (SIZE, sy)], fill=38, width=6)
        for sx in range(8, SIZE, 20):
            ad.line([(sx, sy - 9), (sx + 10, sy - 9)], fill=(146, 144, 130), width=2)
            hd.line([(sx, sy - 9), (sx + 10, sy - 9)], fill=216, width=2)

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=1.1))
    crease_mask = np.clip(1.0 - fold_wave, 0.0, 1.0)
    alb_arr, h_arr = add_bd_pen_hatching(alb_img, h_img, seed=seed_base + 5, count=300, alpha=0.22, mask=crease_mask)
    rough_arr = np.asarray(r_img, dtype=np.float32) / 255.0

    return save_material(name, alb_arr, h_arr, rough_arr, normal_strength=6.5)


def gen_wet_oilskin() -> dict:
    return _gen_oilskin_variant("wet_oilskin", "#212c34", "#32414c", seed_base=40404)


def gen_yann_oilskin() -> dict:
    return _gen_oilskin_variant("yann_oilskin", "#383227", "#534a3a", seed_base=41414)


# =============================================================================
# 5. SKALD PLUM GOLD — Dark aubergine wool + tarnished antique-gold Celtic knotwork (v < 0.22!)
# =============================================================================

def gen_skald_plum_gold() -> dict:
    macro = tileable_fbm(SIZE, 4, 4, 4, seed=501)
    folds = tileable_fbm(SIZE, 8, 3, 4, seed=502)
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]

    # Tactile medieval herringbone wool twill weave
    zig = np.abs(((xx % 16) - 8))
    twill = np.sin((yy + zig * 1.5) * (2.0 * math.pi / 8.0)) * 0.5 + 0.5

    # Dark aubergine-charcoal wool (#33242e -> #473340)
    alb = lerp_rgb("#33242e", "#473340", macro * 0.48 + folds * 0.34 + twill * 0.18)
    height = np.clip(0.42 + folds * 0.24 + twill * 0.16, 0.0, 1.0)
    rough = np.clip(0.80 + (1.0 - folds) * 0.12 - twill * 0.03, 0.76, 0.94)
    metal = np.zeros((SIZE, SIZE), dtype=np.float32)

    alb_img = to_rgb_img(alb)
    h_img = to_gray_img(height)
    r_img = to_gray_img(rough)
    m_img = to_gray_img(metal)
    ad, hd, rd, md = ImageDraw.Draw(alb_img), ImageDraw.Draw(h_img), ImageDraw.Draw(r_img), ImageDraw.Draw(m_img)

    # Subtle woven damask diamond lattice across main plum wool upper field (v >= 0.22 => py < 799)
    for dy in range(48, 760, 96):
        for dx in range(48, SIZE, 96):
            pts = [(dx, dy - 26), (dx + 26, dy), (dx, dy + 26), (dx - 26, dy)]
            ad.polygon(pts, outline=(86, 64, 74))
            hd.polygon(pts, outline=158)

    # ORNATE TARNISHED ANTIQUE-GOLD CELTIC KNOTWORK BORDER EMBROIDERY AT BOTTOM UV BAND (v < 0.22 => py in [800..1023]!)
    band_top = 808
    band_bot = 1004
    band_cy = (band_top + band_bot) // 2  # ~906

    # Deep dark-velvet embroidered border backing strip
    ad.rectangle([0, band_top, SIZE, band_bot], fill=(26, 17, 25))
    hd.rectangle([0, band_top, SIZE, band_bot], fill=132)
    rd.rectangle([0, band_top, SIZE, band_bot], fill=int(0.74 * 255))

    gold_hi = (198, 162, 86)
    gold_mid = (181, 145, 72)   # #b59148
    gold_dark = (122, 94, 42)
    ink = (18, 13, 16)

    # Outer double antique-gold piping rails with crisp dark-ink outlines
    for py, w_gold in [(band_top + 12, 8), (band_top + 28, 4), (band_bot - 28, 4), (band_bot - 12, 8)]:
        ad.line([(0, py), (SIZE, py)], fill=ink, width=w_gold + 6)
        ad.line([(0, py), (SIZE, py)], fill=gold_mid if w_gold > 4 else gold_dark, width=w_gold)
        ad.line([(0, py - 1), (SIZE, py - 1)], fill=gold_hi, width=2)
        hd.line([(0, py), (SIZE, py)], fill=232, width=w_gold + 2)
        rd.line([(0, py), (SIZE, py)], fill=int(0.40 * 255), width=w_gold + 2)
        md.line([(0, py), (SIZE, py)], fill=int(0.66 * 255), width=w_gold + 2)

    # Intricate interlaced Celtic braid & spiral knotwork repeating seamlessly 8 times across 1024px (step = 128px)
    step = 128
    samples = 48
    for ribbon_phase, ribbon_col in [(0.0, gold_mid), (math.pi, gold_hi)]:
        pts = []
        for s in range(samples * 8 + 1):
            x = (s / (samples * 8)) * SIZE
            theta = (x / step) * math.pi * 2.0 + ribbon_phase
            y = band_cy + math.sin(theta) * 34.0
            pts.append((x, y))
        ad.line(pts, fill=ink, width=18, joint="curve")
        ad.line(pts, fill=ribbon_col, width=11, joint="curve")
        hd.line(pts, fill=244, width=12, joint="curve")
        rd.line(pts, fill=int(0.38 * 255), width=12, joint="curve")
        md.line(pts, fill=int(0.68 * 255), width=12, joint="curve")

    # Interlocking Celtic diamond medallions & spiral bosses centered in every knot bay
    for i in range(8):
        cx = i * step + step // 2
        d_pts = [(cx, band_cy - 44), (cx + 38, band_cy), (cx, band_cy + 44), (cx - 38, band_cy), (cx, band_cy - 44)]
        ad.line(d_pts, fill=ink, width=10, joint="curve")
        ad.line(d_pts, fill=gold_mid, width=5, joint="curve")
        hd.line(d_pts, fill=238, width=6, joint="curve")
        rd.line(d_pts, fill=int(0.40 * 255), width=6, joint="curve")
        md.line(d_pts, fill=int(0.65 * 255), width=6, joint="curve")

        # Embossed gold Triskell-spiral center boss
        ad.ellipse([cx - 17, band_cy - 17, cx + 17, band_cy + 17], fill=ink)
        ad.ellipse([cx - 13, band_cy - 13, cx + 13, band_cy + 13], fill=gold_mid)
        ad.ellipse([cx - 7, band_cy - 7, cx + 7, band_cy + 7], fill=gold_hi)
        hd.ellipse([cx - 14, band_cy - 14, cx + 14, band_cy + 14], fill=250)
        rd.ellipse([cx - 14, band_cy - 14, cx + 14, band_cy + 14], fill=int(0.36 * 255))
        md.ellipse([cx - 14, band_cy - 14, cx + 14, band_cy + 14], fill=int(0.70 * 255))

        # Flanking tiny antique-gold seed pearls
        for ox in (-52, 52):
            px = (cx + ox) % SIZE
            ad.ellipse([px - 7, band_cy - 7, px + 7, band_cy + 7], fill=gold_hi, outline=ink, width=2)
            hd.ellipse([px - 6, band_cy - 6, px + 6, band_cy + 6], fill=242)
            md.ellipse([px - 6, band_cy - 6, px + 6, band_cy + 6], fill=int(0.65 * 255))

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=0.9))
    upper_mask = (yy < band_top).astype(np.float32) * np.clip(1.0 - folds, 0.0, 1.0)
    alb_arr, h_arr = add_bd_pen_hatching(alb_img, h_img, seed=503, count=260, alpha=0.22, mask=upper_mask)
    rough_arr = np.asarray(r_img, dtype=np.float32) / 255.0
    metal_arr = np.asarray(m_img, dtype=np.float32) / 255.0

    return save_material("skald_plum_gold", alb_arr, h_arr, rough_arr, normal_strength=7.0, metallic=metal_arr)


# =============================================================================
# 6. MARSH PEAT LINEN — Damp peat-and-moss coarse linen, bog mud hem & pen cross-hatching
# =============================================================================

def gen_marsh_peat_linen() -> dict:
    rng = np.random.default_rng(60606)
    macro = tileable_fbm(SIZE, 5, 5, 5, seed=601)
    moss = tileable_fbm(SIZE, 9, 9, 4, seed=602)
    folds = tileable_fbm(SIZE, 9, 3, 4, seed=603)

    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    # Coarse uneven hand-loomed medieval burlap warp & weft
    warp = np.sin(xx * (2.0 * math.pi / 9.0) + macro * 2.2) * 0.5 + 0.5
    weft = np.sin(yy * (2.0 * math.pi / 9.0) - macro * 1.8) * 0.5 + 0.5
    burlap = 0.5 * warp + 0.5 * weft

    # Damp dark peat-and-moss linen (#242b23 -> #384235)
    alb = lerp_rgb("#242b23", "#384235", macro * 0.52 + burlap * 0.28 + folds * 0.20)
    # Subtle muted coastal lichen-moss patches
    moss_m = np.clip((moss - 0.58) * 2.5, 0.0, 1.0) * 0.42
    moss_col = hex_to_rgb("#48573d")[None, None, :]
    alb = alb * (1.0 - moss_m[..., None]) + moss_col * moss_m[..., None]

    # Mud-spattered & damp peat hem along bottom (v < 0.26 => py > 0.74*SIZE)
    hem_grad = np.clip((yy.astype(np.float32) / SIZE - 0.68) / 0.32, 0.0, 1.0)
    mud_noise = tileable_fbm(SIZE, 16, 16, 4, seed=604)
    mud_m = np.clip(hem_grad * (0.65 + mud_noise * 0.8), 0.0, 0.88)
    mud_col = hex_to_rgb("#1c1813")[None, None, :]
    alb = alb * (1.0 - mud_m[..., None]) + mud_col * mud_m[..., None]

    height = np.clip(0.40 + burlap * 0.24 + folds * 0.22 + moss_m * 0.14, 0.0, 1.0)
    rough = np.clip(0.84 + (1.0 - folds) * 0.11 - mud_m * 0.14, 0.82, 0.96)

    alb_img = to_rgb_img(alb)
    h_img = to_gray_img(height)
    ad, hd = ImageDraw.Draw(alb_img), ImageDraw.Draw(h_img)

    # Frayed loose marsh threads & ragged mud-caked tears
    for _ in range(420):
        x = float(rng.uniform(0, SIZE))
        y = float(rng.uniform(0, SIZE))
        length = float(rng.uniform(28, 86))
        drift = float(rng.uniform(-16, 16))
        col = (20, 24, 19) if rng.random() > 0.42 else (76, 86, 68)
        draw_wrapped_pil(
            SIZE,
            lambda ox, oy, x=x, y=y, length=length, drift=drift, col=col: (
                ad.line([(x + ox, y + oy), (x + drift + ox, y + length + oy)], fill=col, width=2),
                hd.line([(x + ox, y + oy), (x + drift + ox, y + length + oy)], fill=185 if col[0] > 40 else 65, width=2),
            ),
        )

    # Subtle hand-stitched weathered Ogham / Celtic druid rune stitchery band above mud hem
    ry = 760
    for rx in range(40, SIZE - 24, 64):
        st_col = (112, 128, 108)
        ad.line([(rx, ry - 24), (rx, ry + 24)], fill=st_col, width=3)
        ad.line([(rx, ry - 12), (rx + 14, ry - 22)], fill=st_col, width=3)
        ad.line([(rx, ry + 4), (rx - 14, ry - 6)], fill=st_col, width=3)
        ad.line([(rx, ry + 8), (rx + 14, ry + 20)], fill=st_col, width=3)
        hd.line([(rx, ry - 24), (rx, ry + 24)], fill=225, width=3)

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=0.9))
    crease_mask = np.clip(1.0 - folds * 0.85, 0.15, 1.0)
    alb_arr, h_arr = add_bd_pen_hatching(alb_img, h_img, seed=605, count=420, alpha=0.32, mask=crease_mask)

    return save_material("marsh_peat_linen", alb_arr, h_arr, rough, normal_strength=7.8)


# =============================================================================
# 7. CARVED BONE & ANTLER — Weathered antique ivory -> dark stag antler tips, grooves & cracks
# =============================================================================

def gen_carved_bone_antler() -> dict:
    rng = np.random.default_rng(70707)
    macro = tileable_fbm(SIZE, 4, 4, 4, seed=701)
    # Organic longitudinal fluted antler/bone grooves (stretched vertically!)
    grooves_raw = tileable_fbm(SIZE, 28, 4, 4, seed=702)
    warp_x = (tileable_fbm(SIZE, 6, 4, 3, seed=703) - 0.5) * 34.0
    grooves = warp_array(grooves_raw, warp_x, np.zeros_like(warp_x))
    pores = tileable_fbm(SIZE, 64, 64, 3, seed=704)

    yy, _ = np.mgrid[0:SIZE, 0:SIZE]
    # Top of image (v -> 1.0, antler tips) darkens toward #4c4438; lower bone base stays antique ivory #8f8776
    tip_grad = np.clip(1.0 - (yy.astype(np.float32) / SIZE) * 1.15, 0.0, 1.0)
    alb = lerp_rgb("#8f8776", "#4c4438", tip_grad * 0.78 + (1.0 - grooves) * 0.30 + (1.0 - macro) * 0.18)

    # Dark marrow/cavity pores
    pore_mask = np.clip((0.30 - pores) * 4.5, 0.0, 1.0)
    alb *= (1.0 - pore_mask * 0.55)[..., None]

    height = np.clip(0.46 + grooves * 0.36 + macro * 0.14 - pore_mask * 0.32, 0.0, 1.0)
    rough = np.clip(0.58 + (1.0 - grooves) * 0.20 + pore_mask * 0.16, 0.56, 0.88)

    alb_img = to_rgb_img(alb)
    h_img = to_gray_img(height)
    ad, hd = ImageDraw.Draw(alb_img), ImageDraw.Draw(h_img)

    # Organic longitudinal fluted grooves & hairline ink fracture cracks
    for _ in range(95):
        x = float(rng.uniform(0, SIZE))
        y = float(rng.uniform(0, SIZE))
        segs = int(rng.integers(5, 11))
        pts = [(x, y)]
        for _ in range(segs):
            x += float(rng.uniform(-9, 9))
            y += float(rng.uniform(18, 46))
            pts.append((x, y))
        is_crack = rng.random() < 0.38
        col = (28, 24, 20) if is_crack else (68, 60, 50)
        w = 2 if is_crack else 3
        h_val = 20 if is_crack else 74
        draw_wrapped_pil(
            SIZE,
            lambda ox, oy, pts=pts, col=col, w=w, h_val=h_val: (
                ad.line([(px + ox, py + oy) for px, py in pts], fill=col, width=w),
                hd.line([(px + ox, py + oy) for px, py in pts], fill=h_val, width=w + 1),
            ),
        )

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=1.0))
    alb_arr, h_arr = add_bd_pen_hatching(alb_img, h_img, seed=705, count=220, alpha=0.22)

    return save_material("carved_bone_antler", alb_arr, h_arr, rough, normal_strength=8.5)


# =============================================================================
# 8. RUNIC WEAPON STEEL — Dark forged Damascus steel + glowing pale-cyan Celtic Triskell & runes
# =============================================================================

def gen_runic_weapon_steel() -> dict:
    rng = np.random.default_rng(80808)
    # Forged watered Damascus steel bands via domain-warped periodic sine folds
    w1 = tileable_fbm(SIZE, 4, 4, 4, seed=801)
    w2 = tileable_fbm(SIZE, 8, 8, 4, seed=802)
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    phase = (xx / SIZE) * math.pi * 10.0 + (yy / SIZE) * math.pi * 4.0 + w1 * 7.5 + w2 * 3.8
    damascus = np.sin(phase) * 0.5 + 0.5
    micro = tileable_fbm(SIZE, 48, 48, 3, seed=803)

    alb = lerp_rgb("#313940", "#58636d", damascus * 0.56 + w1 * 0.28 + micro * 0.16)
    height = np.clip(0.56 + damascus * 0.16 + micro * 0.10, 0.0, 1.0)
    rough = np.clip(0.30 + (1.0 - damascus) * 0.16 + micro * 0.05, 0.28, 0.50)
    metal = np.clip(0.82 + damascus * 0.10, 0.80, 0.92)

    alb_img = to_rgb_img(alb)
    h_img = to_gray_img(height)
    r_img = to_gray_img(rough)
    m_img = to_gray_img(metal)
    em_img = Image.new("RGB", (SIZE, SIZE), (0, 0, 0))
    ad, hd, rd, md, ed = (
        ImageDraw.Draw(alb_img),
        ImageDraw.Draw(h_img),
        ImageDraw.Draw(r_img),
        ImageDraw.Draw(m_img),
        ImageDraw.Draw(em_img),
    )

    # Fine forge scratches
    for _ in range(140):
        sx, sy = float(rng.uniform(0, SIZE)), float(rng.uniform(0, SIZE))
        sl = float(rng.uniform(22, 85))
        sa = float(rng.uniform(-0.7, 0.7))
        ex, ey = sx + math.cos(sa) * sl, sy + math.sin(sa) * sl
        col = (118, 128, 136) if rng.random() > 0.4 else (24, 28, 32)
        draw_wrapped_pil(SIZE, lambda ox, oy, sx=sx, sy=sy, ex=ex, ey=ey, col=col: ad.line([(sx + ox, sy + oy), (ex + ox, ey + oy)], fill=col, width=1))

    # Helper that carves deeply recessed channels into steel AND fills them with pale-cyan runic glow!
    def carve_rune_polyline(pts, width_outer: int = 16, width_core: int = 6) -> None:
        ad.line(pts, fill=(14, 26, 30), width=width_outer + 6, joint="curve")
        ad.line(pts, fill=(64, 212, 204), width=width_outer - 2, joint="curve")
        ad.line(pts, fill=(190, 255, 250), width=width_core, joint="curve")
        hd.line(pts, fill=14, width=width_outer + 4, joint="curve")
        rd.line(pts, fill=int(0.24 * 255), width=width_outer, joint="curve")
        md.line(pts, fill=int(0.15 * 255), width=width_outer, joint="curve")
        ed.line(pts, fill=(56, 224, 212), width=width_outer + 4, joint="curve")
        ed.line(pts, fill=(198, 255, 250), width=width_core + 2, joint="curve")

    cx, cy = SIZE // 2, SIZE // 2

    # Central concentric engraved Celtic diamond rune frame (dolmen-combat.jpeg warhammer face!)
    for rad in (228, 154):
        dpts = [(cx, cy - rad), (cx + rad, cy), (cx, cy + rad), (cx - rad, cy), (cx, cy - rad)]
        carve_rune_polyline(dpts, width_outer=14, width_core=5)

    # Central engraved Celtic Triskell spiral medallion inside the diamond!
    for arm in range(3):
        a0 = arm * (2.0 * math.pi / 3.0) - math.pi * 0.5
        spts = []
        for k in range(32):
            t = k / 31.0
            # Arch outward then curl into classic Breton Triskell spiral
            if t < 0.45:
                r = (t / 0.45) * 92.0
                ang = a0 + t * 0.9
            else:
                u = (t - 0.45) / 0.55
                curl_cx = math.cos(a0 + 0.55) * 62.0
                curl_cy = math.sin(a0 + 0.55) * 62.0
                curl_r = 34.0 * (1.0 - u * 0.72)
                curl_a = a0 + 0.55 + u * math.pi * 2.15
                spts.append((cx + curl_cx + math.cos(curl_a) * curl_r, cy + curl_cy + math.sin(curl_a) * curl_r))
                continue
            spts.append((cx + math.cos(ang) * r, cy + math.sin(ang) * r))
        carve_rune_polyline(spts, width_outer=11, width_core=4)

    # Top & bottom engraved angular Breton runic bands + corner chevron glyphs
    for ry in (112, SIZE - 112):
        zig_pts = []
        for x in range(0, SIZE + 64, 64):
            dy = -26 if (x // 64) % 2 == 0 else 26
            zig_pts.append((x, ry + dy))
        carve_rune_polyline(zig_pts, width_outer=12, width_core=4)

    # Soft bloom halo on emissive map around crisp rune cores
    em_blur = em_img.filter(ImageFilter.GaussianBlur(radius=6.0))
    em_arr = np.clip(
        np.asarray(em_img, dtype=np.float32) * 0.85 + np.asarray(em_blur, dtype=np.float32) * 0.65,
        0.0,
        255.0,
    )

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=1.0))
    alb_arr, h_arr = add_bd_pen_hatching(alb_img, h_img, seed=804, count=220, alpha=0.18)
    rough_arr = np.asarray(r_img, dtype=np.float32) / 255.0
    metal_arr = np.asarray(m_img, dtype=np.float32) / 255.0

    return save_material(
        "runic_weapon_steel",
        alb_arr,
        h_arr,
        rough_arr,
        normal_strength=8.5,
        metallic=metal_arr,
        emissive=em_arr,
    )


# =============================================================================
# 9. WEATHERED WOOD — Dark bog-oak & ash wood grain, ink splits & riveted brass wrap bands
# =============================================================================

def gen_weathered_wood() -> dict:
    rng = np.random.default_rng(90909)
    # Organic vertical wood fibers with domain-warped growth rings
    warp = (tileable_fbm(SIZE, 4, 3, 4, seed=901) - 0.5) * 48.0
    grain_raw = tileable_fbm(SIZE, 36, 4, 4, seed=902)
    grain = warp_array(grain_raw, warp, np.zeros_like(warp))
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    rings = np.sin((xx / SIZE) * math.pi * 24.0 + warp * 0.25 + grain * 4.5) * 0.5 + 0.5
    fiber = grain * 0.6 + rings * 0.4

    # Dark weathered bog-oak (#3b2d22 -> #524032)
    alb = lerp_rgb("#3b2d22", "#524032", fiber)
    height = np.clip(0.45 + fiber * 0.34, 0.0, 1.0)
    rough = np.clip(0.70 + (1.0 - fiber) * 0.18, 0.66, 0.88)
    metal = np.zeros((SIZE, SIZE), dtype=np.float32)

    alb_img = to_rgb_img(alb)
    h_img = to_gray_img(height)
    r_img = to_gray_img(rough)
    m_img = to_gray_img(metal)
    ad, hd, rd, md = ImageDraw.Draw(alb_img), ImageDraw.Draw(h_img), ImageDraw.Draw(r_img), ImageDraw.Draw(m_img)

    # Organic dark wood knots
    for _ in range(7):
        kx, ky = float(rng.uniform(80, SIZE - 80)), float(rng.uniform(80, SIZE - 80))
        rx, ry = float(rng.uniform(14, 24)), float(rng.uniform(36, 62))
        for ring in (1.0, 0.68, 0.38):
            ad.ellipse([kx - rx * ring, ky - ry * ring, kx + rx * ring, ky + ry * ring], outline=(24, 16, 11), width=3)
            hd.ellipse([kx - rx * ring, ky - ry * ring, kx + rx * ring, ky + ry * ring], outline=58, width=3)

    # Sharp vertical inked desiccation cracks
    for _ in range(28):
        x, y = float(rng.uniform(0, SIZE)), float(rng.uniform(0, SIZE))
        pts = [(x, y)]
        for _ in range(int(rng.integers(5, 10))):
            x += float(rng.uniform(-5, 5))
            y += float(rng.uniform(24, 54))
            pts.append((x, y))
        draw_wrapped_pil(
            SIZE,
            lambda ox, oy, pts=pts: (
                ad.line([(px + ox, py + oy) for px, py in pts], fill=(18, 12, 8), width=3),
                hd.line([(px + ox, py + oy) for px, py in pts], fill=18, width=4),
            ),
        )

    # Riveted tarnished antique-brass wrap bands (near v ~ 0.14 & v ~ 0.86 for haft/staff collars!)
    for by in (128, SIZE - 128):
        ad.rectangle([0, by - 26, SIZE, by + 26], fill=(116, 92, 48))
        ad.line([(0, by - 26), (SIZE, by - 26)], fill=(20, 15, 10), width=5)
        ad.line([(0, by + 26), (SIZE, by + 26)], fill=(20, 15, 10), width=5)
        ad.line([(0, by - 20), (SIZE, by - 20)], fill=(166, 136, 78), width=3)
        hd.rectangle([0, by - 25, SIZE, by + 25], fill=210)
        hd.line([(0, by - 26), (SIZE, by - 26)], fill=34, width=5)
        hd.line([(0, by + 26), (SIZE, by + 26)], fill=34, width=5)
        rd.rectangle([0, by - 25, SIZE, by + 25], fill=int(0.38 * 255))
        md.rectangle([0, by - 25, SIZE, by + 25], fill=int(0.76 * 255))
        for rx in range(48, SIZE, 96):
            ad.ellipse([rx - 8, by - 8, rx + 8, by + 8], fill=(162, 132, 74), outline=(22, 16, 10), width=2)
            hd.ellipse([rx - 8, by - 8, rx + 8, by + 8], fill=248)

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=1.0))
    alb_arr, h_arr = add_bd_pen_hatching(alb_img, h_img, seed=903, count=240, alpha=0.22)
    rough_arr = np.asarray(r_img, dtype=np.float32) / 255.0
    metal_arr = np.asarray(m_img, dtype=np.float32) / 255.0

    return save_material("weathered_wood", alb_arr, h_arr, rough_arr, normal_strength=7.5, metallic=metal_arr)


# =============================================================================
# 10. GRIZZLED SKIN + HAIR BRAID (CHESTNUT) + YANN SILVER BEARD
# =============================================================================

def gen_grizzled_skin_beard() -> dict:
    rng = np.random.default_rng(101010)
    macro = tileable_fbm(SIZE, 5, 5, 4, seed=1001)
    pores = tileable_fbm(SIZE, 96, 96, 3, seed=1002)
    mottle = tileable_fbm(SIZE, 12, 12, 4, seed=1003)

    # Gritty desaturated medieval parchment-gouache skin (#8d6852 -> #593e2e, ZERO pale white or orange!)
    alb = lerp_rgb("#593e2e", "#8d6852", macro * 0.56 + mottle * 0.28 + pores * 0.16)

    # Subtle weathered wind-chapped ruddy-umber cheek & brow tinting
    ruddy = np.clip((mottle - 0.55) * 2.2, 0.0, 1.0) * 0.22
    ruddy_col = hex_to_rgb("#7c4738")[None, None, :]
    alb = alb * (1.0 - ruddy[..., None]) + ruddy_col * ruddy[..., None]

    # Lower jaw dark-umber stubble band (bottom 28% of UV)
    yy, _ = np.mgrid[0:SIZE, 0:SIZE]
    stubble_zone = np.clip((yy.astype(np.float32) / SIZE - 0.68) / 0.32, 0.0, 1.0)
    stubble_dots = (rng.random((SIZE, SIZE)) > 0.72).astype(np.float32) * stubble_zone
    alb *= (1.0 - stubble_dots * 0.34)[..., None]

    height = np.clip(0.50 + pores * 0.16 + macro * 0.10 - stubble_dots * 0.05, 0.0, 1.0)
    rough = np.clip(0.64 + (1.0 - macro) * 0.12 + pores * 0.06 + stubble_zone * 0.08, 0.62, 0.84)

    alb_img = to_rgb_img(alb)
    h_img = to_gray_img(height)
    ad, hd = ImageDraw.Draw(alb_img), ImageDraw.Draw(h_img)

    # Weathered Franco-Belgian inked brow/cheekbone creases
    for _ in range(44):
        sx = float(rng.uniform(0, SIZE))
        sy = float(rng.uniform(40, SIZE * 0.66))
        sl = float(rng.uniform(36, 96))
        curve = float(rng.uniform(-16, 16))
        pts = [(sx, sy), (sx + sl * 0.5, sy + curve), (sx + sl, sy + float(rng.uniform(-6, 6)))]
        draw_wrapped_pil(
            SIZE,
            lambda ox, oy, pts=pts: (
                ad.line([(px + ox, py + oy) for px, py in pts], fill=(56, 36, 26), width=2),
                hd.line([(px + ox, py + oy) for px, py in pts], fill=82, width=3),
            ),
        )

    # Subtle weathered scars
    for _ in range(5):
        sx, sy = float(rng.uniform(100, SIZE - 100)), float(rng.uniform(120, SIZE - 260))
        sl = float(rng.uniform(44, 88))
        sa = float(rng.uniform(-0.6, 0.8))
        ex, ey = sx + math.cos(sa) * sl, sy + math.sin(sa) * sl
        ad.line([(sx, sy), (ex, ey)], fill=(154, 118, 96), width=4)
        ad.line([(sx + 1, sy + 1), (ex + 1, ey + 1)], fill=(64, 38, 28), width=2)
        hd.line([(sx, sy), (ex, ey)], fill=62, width=4)

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=1.0))
    alb_arr, h_arr = add_bd_pen_hatching(alb_img, h_img, seed=1004, count=140, alpha=0.14)

    return save_material("grizzled_skin_beard", alb_arr, h_arr, rough, normal_strength=4.8)


def _gen_hair_texture(
    name: str,
    dark_hex: str,
    mid_hex: str,
    hi_hex: str,
    braided: bool,
    seed_base: int,
) -> dict:
    rng = np.random.default_rng(seed_base)
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)

    if braided:
        # Seamless 8-column interlocking herringbone braid plaits!
        cols = 8
        col_w = SIZE / cols
        col_u = (xx % col_w) / col_w  # 0..1 across one braid
        half_side = (col_u >= 0.5).astype(np.float32)
        local_u = np.where(col_u < 0.5, col_u * 2.0, (1.0 - col_u) * 2.0)  # 0 at edge -> 1 at center seam
        chevron_y = (yy / 56.0 + local_u * 0.55 + half_side * 0.5) % 1.0
        plait_ridge = np.sin(chevron_y * math.pi)
        edge_groove = np.clip(np.sin(col_u * math.pi), 0.0, 1.0)
        center_groove = 1.0 - np.exp(-((col_u - 0.5) / 0.055) ** 2) * 0.65
        base_wave = plait_ridge * edge_groove * center_groove
        strand_tex = tileable_fbm(SIZE, 48, 8, 3, seed=seed_base + 1)
        t = np.clip(base_wave * 0.72 + strand_tex * 0.28, 0.0, 1.0)
    else:
        # Sweeping bundled flowing hair / beard locks
        warp = (tileable_fbm(SIZE, 6, 3, 4, seed=seed_base + 1) - 0.5) * 32.0
        locks = np.sin((xx / SIZE) * math.pi * 24.0 + warp * 0.14) * 0.5 + 0.5
        strands = warp_array(tileable_fbm(SIZE, 64, 6, 3, seed=seed_base + 2), warp, np.zeros_like(warp))
        t = np.clip(locks * 0.55 + strands * 0.45, 0.0, 1.0)

    alb = lerp_rgb(dark_hex, mid_hex, np.clip(t * 1.25, 0.0, 1.0))
    hi_m = np.clip((t - 0.62) * 2.6, 0.0, 1.0)
    alb = alb * (1.0 - hi_m[..., None] * 0.65) + hex_to_rgb(hi_hex)[None, None, :] * (hi_m[..., None] * 0.65)

    height = np.clip(0.28 + t * 0.64, 0.0, 1.0)
    rough = np.clip(0.68 + (1.0 - t) * 0.16, 0.66, 0.86)

    alb_img = to_rgb_img(alb)
    h_img = to_gray_img(height)
    ad, hd = ImageDraw.Draw(alb_img), ImageDraw.Draw(h_img)

    hi_tup = tuple(int(v) for v in hex_to_rgb(hi_hex))
    dk_tup = tuple(int(v * 0.58) for v in hex_to_rgb(dark_hex))

    # Crisp Franco-Belgian individual ink hair fibers & highlight strands
    for _ in range(2200):
        x = float(rng.uniform(0, SIZE))
        y = float(rng.uniform(0, SIZE))
        length = float(rng.uniform(44, 128))
        sway = float(rng.uniform(-12, 12))
        bright = rng.random() > 0.55
        col = hi_tup if bright else dk_tup
        hv = 232 if bright else 46
        draw_wrapped_pil(
            SIZE,
            lambda ox, oy, x=x, y=y, length=length, sway=sway, col=col, hv=hv: (
                ad.line([(x + ox, y + oy), (x + sway * 0.5 + ox, y + length * 0.5 + oy), (x + sway + ox, y + length + oy)], fill=col, width=1),
                hd.line([(x + ox, y + oy), (x + sway + ox, y + length + oy)], fill=hv, width=1),
            ),
        )

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=0.8))
    alb_arr = np.asarray(alb_img, dtype=np.float32)
    h_arr = np.asarray(h_img, dtype=np.float32) / 255.0

    return save_material(name, alb_arr, h_arr, rough, normal_strength=8.2, sharpen_albedo=0.42)


def gen_hair_braid() -> dict:
    # Dark chestnut braided hair strands (#523d28 -> #382819, zero neon/green!)
    return _gen_hair_texture("hair_braid", "#2d2014", "#523d28", "#785d40", braided=True, seed_base=11111)


def gen_yann_silver_beard() -> dict:
    # Grizzled storm-silver & iron-grey mariner beard/hair (#b4b9bc -> #6f767c)
    return _gen_hair_texture("yann_silver_beard", "#565d62", "#9aa1a6", "#cfd5d8", braided=False, seed_base=12121)


# =============================================================================
# 11. UV-ALIGNED FRANCO-BELGIAN PORTRAIT FACE MAPS (face_garde/passeur/barde/yann/katell)
# =============================================================================
# Shared canonical UV coordinate guide (OpenGL/Blender UV: u=0 left -> 1 right, v=0 bottom -> 1 top):
#   Face centerline (nose bridge / philtrum / lips / chin): u = 0.500
#   Forehead / upper brow skin:                            v = 0.680 .. 0.940
#   Eyebrow arch span (viewer-left / viewer-right):        u = [0.300, 0.455] / [0.545, 0.700], arch peak v = 0.635
#   Glabella (frown furrow between brows):                 u = [0.475, 0.525], v = [0.585, 0.635]
#   Eye centers (deep-set dark-fantasy shadowed eyes):     (u = 0.375, v = 0.568) & (u = 0.625, v = 0.568)
#     - Eye aperture each eye:                             u_half = 0.056, v_half = 0.022
#       viewer-left eye bbox:  u in [0.319, 0.431], v in [0.546, 0.590]
#       viewer-right eye bbox: u in [0.569, 0.681], v in [0.546, 0.590]
#   Nose bridge highlight ridge:                           u in [0.478, 0.522], v in [0.425, 0.595]
#   Nose tip center:                                       (u = 0.500, v = 0.415)
#   Nostril wings outer span:                              u in [0.432, 0.568], v in [0.388, 0.430]
#   Nostril openings:                                      (u = 0.470, v = 0.398) & (u = 0.530, v = 0.398)
#   Cheekbone ruddy plane centers:                         (u = 0.280, v = 0.440) & (u = 0.720, v = 0.440)
#   Mouth centerline / lips:                               u in [0.408, 0.592], center (u = 0.500, v = 0.305)
#     - Upper lip: v in [0.305, 0.332]; lower lip: v in [0.274, 0.305]
#   Chin highlight mound:                                  (u = 0.500, v = 0.195)
#   Beard/stubble fade zone (male portraits):              v < 0.355 (dense below v = 0.240)
#   Under-chin / neck AO shadow:                           v < 0.120

FACE_UV_GUIDE = {
    "center_u": 0.500,
    "left_brow": {"u": (0.300, 0.455), "peak": (0.365, 0.635)},
    "right_brow": {"u": (0.545, 0.700), "peak": (0.635, 0.635)},
    "left_eye_center": (0.375, 0.568),
    "right_eye_center": (0.625, 0.568),
    "eye_half_size": (0.056, 0.022),
    "nose_bridge_v": (0.425, 0.595),
    "nose_tip": (0.500, 0.415),
    "nostrils": ((0.470, 0.398), (0.530, 0.398)),
    "mouth_center": (0.500, 0.305),
    "mouth_u": (0.408, 0.592),
    "chin": (0.500, 0.195),
}


def _uv_to_px(u: float, v: float) -> Tuple[float, float]:
    return (u * SIZE, (1.0 - v) * SIZE)


def _gauss_2d(xx: np.ndarray, yy: np.ndarray, u: float, v: float, su: float, sv: float, angle: float = 0.0) -> np.ndarray:
    cx, cy = _uv_to_px(u, v)
    dx = (xx - cx) / (su * SIZE)
    dy = (yy - cy) / (sv * SIZE)
    if angle != 0.0:
        ca, sa = math.cos(angle), math.sin(angle)
        dx, dy = dx * ca + dy * sa, -dx * sa + dy * ca
    return np.exp(-0.5 * (dx * dx + dy * dy)).astype(np.float32)


def _sample_catmull(pts: list, samples_per_seg: int = 10) -> list:
    """Smooth Catmull-Rom spline interpolation through control points."""
    if len(pts) < 2:
        return list(pts)
    ext = [pts[0]] + list(pts) + [pts[-1]]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for s in range(samples_per_seg):
            t = s / float(samples_per_seg)
            t2 = t * t
            t3 = t2 * t
            x = 0.5 * (
                (2.0 * p1[0])
                + (-p0[0] + p2[0]) * t
                + (2.0 * p0[0] - 5.0 * p1[0] + 4.0 * p2[0] - p3[0]) * t2
                + (-p0[0] + 3.0 * p1[0] - 3.0 * p2[0] + p3[0]) * t3
            )
            y = 0.5 * (
                (2.0 * p1[1])
                + (-p0[1] + p2[1]) * t
                + (2.0 * p0[1] - 5.0 * p1[1] + 4.0 * p2[1] - p3[1]) * t2
                + (-p0[1] + 3.0 * p1[1] - 3.0 * p2[1] + p3[1]) * t3
            )
            out.append((x, y))
    out.append(pts[-1])
    return out


def _draw_tapered_stroke(
    rgba_draw: ImageDraw.ImageDraw,
    h_draw: Optional[ImageDraw.ImageDraw],
    ctrl_pts: list,
    rgb: Tuple[int, int, int],
    max_width: float,
    alpha: float = 0.85,
    taper_pow: float = 0.72,
    h_val: Optional[int] = None,
    wobble: float = 0.0,
    rng: Optional[np.random.Generator] = None,
    samples_per_seg: int = 14,
) -> None:
    """Draws an unbroken Franco-Belgian variable-width tapered dip-pen/brush ribbon polygon."""
    pts = _sample_catmull(ctrl_pts, samples_per_seg=samples_per_seg)
    n = len(pts)
    if n < 2:
        return
    a_u8 = int(np.clip(alpha * 255.0, 0, 255))
    col = (int(rgb[0]), int(rgb[1]), int(rgb[2]), a_u8)

    if wobble > 0.0 and rng is not None and n > 2:
        wpts = [pts[0]]
        for i in range(1, n - 1):
            wpts.append((pts[i][0] + float(rng.uniform(-wobble, wobble)), pts[i][1] + float(rng.uniform(-wobble, wobble))))
        wpts.append(pts[-1])
        pts = wpts

    # Build left and right edge offsets along smooth local unit normals for a zero-gap ribbon
    left_side = []
    right_side = []
    for i in range(n):
        t = i / float(n - 1)
        half_w = max(0.45, 0.5 * max_width * (math.sin(t * math.pi) ** taper_pow))
        p_prev = pts[max(0, i - 1)]
        p_next = pts[min(n - 1, i + 1)]
        tx = p_next[0] - p_prev[0]
        ty = p_next[1] - p_prev[1]
        tlen = math.hypot(tx, ty)
        if tlen < 1e-5:
            nx, ny = 0.0, 1.0
        else:
            nx, ny = -ty / tlen, tx / tlen
        px, py = pts[i]
        left_side.append((px + nx * half_w, py + ny * half_w))
        right_side.append((px - nx * half_w, py - ny * half_w))

    ribbon_poly = left_side + right_side[::-1]
    rgba_draw.polygon(ribbon_poly, fill=col)
    if max_width <= 2.4:
        rgba_draw.line(pts, fill=col, width=1)
    if h_draw is not None and h_val is not None:
        h_draw.polygon(ribbon_poly, fill=h_val)
        if max_width <= 2.4:
            h_draw.line(pts, fill=h_val, width=1)


def _paint_wash_ell(
    arr: np.ndarray,
    xx: np.ndarray,
    yy: np.ndarray,
    u: float,
    v: float,
    su: float,
    sv: float,
    rgb_hex: str,
    strength: float,
    angle: float = 0.0,
) -> np.ndarray:
    g = _gauss_2d(xx, yy, u, v, su, sv, angle=angle) * strength
    col = hex_to_rgb(rgb_hex)[None, None, :]
    return arr * (1.0 - g[..., None]) + col * g[..., None]


def _gen_bd_face_portrait(
    name: str,
    seed: int,
    shadow_hex: str,
    mid_hex: str,
    hi_hex: str,
    ruddy_hex: str,
    sclera_hex: str,
    iris_hex: str,
    iris_rim_hex: str,
    brow_dark_hex: str,
    brow_hi_hex: str,
    lip_upper_hex: str,
    lip_lower_hex: str,
    ink_hex: str,
    age_lines: float = 0.5,
    brow_thickness: float = 1.0,
    brow_tilt: float = 0.0,
    hood_shadow: float = 0.0,
    stubble_strength: float = 0.0,
    beard_fade_hex: str = "#2f2219",
    beard_hi_hex: str = "#524032",
    temple_fade_hex: Optional[str] = None,
    temple_fade_strength: float = 0.0,
    mustache_strength: float = 0.0,
    scars: Optional[list] = None,
    gentle_smile: bool = False,
    cheek_hollow: float = 0.25,
    hatch_alpha: float = 0.14,
) -> dict:
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    uu = xx / SIZE
    vv = 1.0 - (yy / SIZE)

    macro = tileable_fbm(SIZE, 4, 4, 4, seed=seed + 1)
    pores = tileable_fbm(SIZE, 96, 96, 3, seed=seed + 2)
    mottle = tileable_fbm(SIZE, 10, 10, 4, seed=seed + 3)

    # Broad anatomical gouache chiaroscuro planes (strong BD sculpting: brow overhang, nose flanks, hollow cheeks)
    plane_lift = (
        0.50
        + 0.19 * _gauss_2d(xx, yy, 0.500, 0.770, 0.22, 0.105)   # forehead dome
        + 0.15 * _gauss_2d(xx, yy, 0.365, 0.642, 0.105, 0.028, angle=0.06)   # left brow ridge
        + 0.15 * _gauss_2d(xx, yy, 0.635, 0.642, 0.105, 0.028, angle=-0.06)  # right brow ridge
        + 0.18 * _gauss_2d(xx, yy, 0.500, 0.505, 0.028, 0.105)  # nose bridge plane
        + 0.22 * _gauss_2d(xx, yy, 0.500, 0.420, 0.036, 0.028)  # rounded nose tip highlight
        + 0.10 * _gauss_2d(xx, yy, 0.450, 0.405, 0.024, 0.022)  # left nostril wing
        + 0.10 * _gauss_2d(xx, yy, 0.550, 0.405, 0.024, 0.022)  # right nostril wing
        + 0.18 * _gauss_2d(xx, yy, 0.305, 0.460, 0.105, 0.058, angle=-0.22)  # left zygomatic cheekbone
        + 0.18 * _gauss_2d(xx, yy, 0.695, 0.460, 0.105, 0.058, angle=0.22)   # right zygomatic cheekbone
        + 0.12 * _gauss_2d(xx, yy, 0.500, 0.285, 0.060, 0.020)  # lower lip pillow
        + 0.15 * _gauss_2d(xx, yy, 0.500, 0.195, 0.088, 0.052)  # chin boss
        - 0.28 * _gauss_2d(xx, yy, 0.375, 0.578, 0.088, 0.048)  # deep left eye socket
        - 0.28 * _gauss_2d(xx, yy, 0.625, 0.578, 0.088, 0.048)  # deep right eye socket
        - 0.16 * _gauss_2d(xx, yy, 0.436, 0.492, 0.032, 0.072, angle=-0.10)  # left nose flank shadow
        - 0.16 * _gauss_2d(xx, yy, 0.564, 0.492, 0.032, 0.072, angle=0.10)   # right nose flank shadow
        - 0.12 * _gauss_2d(xx, yy, 0.500, 0.362, 0.018, 0.028)  # philtrum trough
        - cheek_hollow * 0.46 * _gauss_2d(xx, yy, 0.260, 0.338, 0.095, 0.088, angle=0.28)
        - cheek_hollow * 0.46 * _gauss_2d(xx, yy, 0.740, 0.338, 0.095, 0.088, angle=-0.28)
        - 0.24 * _gauss_2d(xx, yy, 0.500, 0.025, 0.44, 0.095)   # under-chin / neck AO
    )
    plane_lift = np.clip(plane_lift + (macro - 0.5) * 0.11 + (mottle - 0.5) * 0.07, 0.0, 1.0)

    alb = lerp_rgb(shadow_hex, mid_hex, np.clip(plane_lift * 1.18, 0.0, 1.0))
    hi_mask = np.clip((plane_lift - 0.56) * 2.25, 0.0, 1.0)
    alb = alb * (1.0 - hi_mask[..., None] * 0.68) + hex_to_rgb(hi_hex)[None, None, :] * (hi_mask[..., None] * 0.68)

    # Soft painterly gouache color washes (wind-chapped ruddy cheekbones, nose tip, brow tint, cool jaw shadow)
    alb = _paint_wash_ell(alb, xx, yy, 0.295, 0.445, 0.105, 0.058, ruddy_hex, 0.30, angle=-0.18)
    alb = _paint_wash_ell(alb, xx, yy, 0.705, 0.445, 0.105, 0.058, ruddy_hex, 0.30, angle=0.18)
    alb = _paint_wash_ell(alb, xx, yy, 0.500, 0.415, 0.048, 0.032, ruddy_hex, 0.34)
    # Soft cool umber shadow beneath cheekbones, brow overhang, nose base & jaw
    alb = _paint_wash_ell(alb, xx, yy, 0.375, 0.592, 0.082, 0.036, shadow_hex, 0.42)
    alb = _paint_wash_ell(alb, xx, yy, 0.625, 0.592, 0.082, 0.036, shadow_hex, 0.42)
    alb = _paint_wash_ell(alb, xx, yy, 0.500, 0.388, 0.058, 0.018, shadow_hex, 0.46)
    alb = _paint_wash_ell(alb, xx, yy, 0.500, 0.258, 0.054, 0.015, shadow_hex, 0.48)
    alb = _paint_wash_ell(alb, xx, yy, 0.436, 0.495, 0.024, 0.068, shadow_hex, 0.34, angle=-0.12)
    alb = _paint_wash_ell(alb, xx, yy, 0.564, 0.495, 0.024, 0.068, shadow_hex, 0.34, angle=0.12)
    # Soft highlight dabs on nose tip & bridge (NO ruler-straight vertical line!)
    alb = _paint_wash_ell(alb, xx, yy, 0.500, 0.422, 0.018, 0.016, hi_hex, 0.45)
    alb = _paint_wash_ell(alb, xx, yy, 0.500, 0.508, 0.014, 0.048, hi_hex, 0.30)

    # Organic watercolor skin mottling
    mottle_w = np.clip((mottle - 0.50) * 1.9, 0.0, 1.0) * 0.14
    alb = alb * (1.0 - mottle_w[..., None]) + hex_to_rgb(ruddy_hex)[None, None, :] * mottle_w[..., None]

    socket_ao = np.clip(
        _gauss_2d(xx, yy, 0.375, 0.580, 0.088, 0.048) + _gauss_2d(xx, yy, 0.625, 0.580, 0.088, 0.048),
        0.0,
        1.0,
    )

    if hood_shadow > 0.0:
        cowl = np.clip((vv - 0.68) / 0.28, 0.0, 1.0)
        side_cowl = np.clip((np.abs(uu - 0.5) - 0.28) / 0.22, 0.0, 1.0) * 0.65
        cowl_m = np.clip(cowl + side_cowl * np.clip((vv - 0.38) / 0.45, 0.0, 1.0), 0.0, 1.0) * hood_shadow
        alb *= (1.0 - cowl_m * 0.52)[..., None]

    edge_ao = np.clip((np.abs(uu - 0.5) - 0.35) / 0.15, 0.0, 1.0) * 0.30
    neck_ao = np.clip((0.15 - vv) / 0.15, 0.0, 1.0) * 0.44
    alb *= (1.0 - np.clip(edge_ao + neck_ao, 0.0, 0.56))[..., None]

    # Buzzed temple / undercut hairline fade (e.g., Garde-Menhir)
    if temple_fade_hex and temple_fade_strength > 0.0:
        tf_side = np.clip((np.abs(uu - 0.5) - 0.30) / 0.12, 0.0, 1.0)
        tf_top = np.clip((vv - 0.56) / 0.16, 0.0, 1.0)
        tf_crown = np.clip((vv - 0.84) / 0.11, 0.0, 1.0) * 0.82
        tf_noise = tileable_fbm(SIZE, 48, 48, 3, seed=seed + 19)
        tf_m = np.clip((tf_side * tf_top + tf_crown) * (0.62 + 0.52 * tf_noise), 0.0, 1.0) * temple_fade_strength
        alb = alb * (1.0 - tf_m[..., None]) + hex_to_rgb(temple_fade_hex)[None, None, :] * tf_m[..., None]

    # Cohesive horseshoe beard + jaw + connected sideburn base wash (no floating cheek clouds!)
    beard_env = np.zeros((SIZE, SIZE), dtype=np.float32)
    if stubble_strength > 0.0:
        # Smooth continuous horseshoe from upper-temple sideburns curving down along jaw into chin
        jaw_curve = 0.255 + ((np.abs(uu - 0.5) / 0.28) ** 2.2) * 0.34
        lower_jaw = np.clip((jaw_curve + 0.095 - vv) / 0.11, 0.0, 1.0) * np.clip(1.30 - np.abs(uu - 0.5) / 0.37, 0.0, 1.0)
        # Carve clean cheekbones inside the horseshoe (so sideburns connect seamlessly around jaw edge!)
        mid_face_clear = (
            _gauss_2d(xx, yy, 0.500, 0.455, 0.205, 0.145)
            + 0.90 * _gauss_2d(xx, yy, 0.500, 0.300, 0.082, 0.032)
        )
        beard_env = np.clip(lower_jaw * (1.0 - np.clip(mid_face_clear, 0.0, 1.0)), 0.0, 1.0)
        # Flow-oriented beard fiber noise
        fine_hair = tileable_fbm(SIZE, 120, 24, 3, seed=seed + 4)
        base_fill = np.clip(beard_env * (0.48 + 0.52 * fine_hair) * stubble_strength, 0.0, 0.88)
        b_col = lerp_rgb(beard_fade_hex, beard_hi_hex, fine_hair * 0.85)
        alb = alb * (1.0 - base_fill[..., None]) + b_col * base_fill[..., None]

    # Painted lips (muted desaturated dark-fantasy tones)
    up_lip = _gauss_2d(xx, yy, 0.500, 0.319, 0.066, 0.015) * np.clip((vv - 0.302) / 0.010, 0.0, 1.0)
    cupid = 1.0 - 0.38 * _gauss_2d(xx, yy, 0.500, 0.333, 0.015, 0.008)
    up_lip = np.clip(up_lip * cupid, 0.0, 1.0)
    lo_lip = _gauss_2d(xx, yy, 0.500, 0.289, 0.058, 0.015) * np.clip((0.306 - vv) / 0.010, 0.0, 1.0)
    alb = alb * (1.0 - up_lip[..., None] * 0.72) + hex_to_rgb(lip_upper_hex)[None, None, :] * (up_lip[..., None] * 0.72)
    alb = alb * (1.0 - lo_lip[..., None] * 0.70) + hex_to_rgb(lip_lower_hex)[None, None, :] * (lo_lip[..., None] * 0.70)
    # Soft natural highlight dab in center of lower lip
    alb = _paint_wash_ell(alb, xx, yy, 0.500, 0.288, 0.026, 0.007, hi_hex, 0.28)

    # Height & roughness sculpted base
    height = np.clip(0.30 + plane_lift * 0.58 + (pores - 0.5) * 0.06, 0.0, 1.0)
    rough = np.clip(0.64 + (1.0 - plane_lift) * 0.14 + (pores - 0.5) * 0.05, 0.54, 0.86)
    rough -= 0.08 * _gauss_2d(xx, yy, 0.500, 0.418, 0.032, 0.024)
    rough -= 0.07 * lo_lip
    rough = np.clip(rough, 0.48, 0.88)

    alb_img = to_rgb_img(alb).convert("RGBA")
    h_img = to_gray_img(height)
    r_img = to_gray_img(rough)
    # Paint organic tapered dip-pen ink on a dedicated RGBA overlay for clean alpha blending
    ink_layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    idraw = ImageDraw.Draw(ink_layer)
    hd = ImageDraw.Draw(h_img)
    rd = ImageDraw.Draw(r_img)

    ink_rgb = tuple(int(c) for c in hex_to_rgb(ink_hex))
    soft_ink_rgb = tuple(int(c * 0.58 + s * 0.42) for c, s in zip(ink_rgb, hex_to_rgb(shadow_hex)))
    sclera_rgb = tuple(int(c) for c in hex_to_rgb(sclera_hex))
    iris_rgb = tuple(int(c) for c in hex_to_rgb(iris_hex))
    iris_rim_rgb = tuple(int(c) for c in hex_to_rgb(iris_rim_hex))
    brow_dk_rgb = tuple(int(c) for c in hex_to_rgb(brow_dark_hex))
    brow_hi_rgb = tuple(int(c) for c in hex_to_rgb(brow_hi_hex))
    beard_dk_rgb = tuple(int(c) for c in hex_to_rgb(beard_fade_hex))
    beard_hi_rgb = tuple(int(c) for c in hex_to_rgb(beard_hi_hex))
    hi_rgb = tuple(int(c) for c in hex_to_rgb(hi_hex))

    # --- HEAVY-LIDDED DARK-FANTASY EYES (NO cartoon whites, NO wide stare, NO mechanical spokes!) ---
    for side in (-1, 1):
        eu = 0.500 + side * 0.125  # 0.375 & 0.625
        ev = 0.568
        ecx, ecy = _uv_to_px(eu, ev)
        half_w = 0.056 * SIZE  # ~57 px half-width
        half_h = 0.019 * SIZE  # hooded ~39 px tall aperture (more stoic dark-fantasy proportion!)

        outer_x = ecx + side * half_w
        inner_x = ecx - side * (half_w * 0.94)
        inner_y = ecy + 4.5
        outer_y = ecy - (3.0 if gentle_smile else 0.5)

        upper_ctrl = [
            (inner_x, inner_y),
            (ecx - side * half_w * 0.42, ecy - half_h * 0.95),
            (ecx + side * half_w * 0.10, ecy - half_h * 0.98),
            (outer_x, outer_y),
        ]
        lower_ctrl = [
            (outer_x, outer_y),
            (ecx + side * half_w * 0.46, ecy + half_h * 0.86),
            (ecx - side * half_w * 0.04, ecy + half_h * 0.94),
            (ecx - side * half_w * 0.56, ecy + half_h * 0.72),
            (inner_x, inner_y),
        ]
        upper_pts = _sample_catmull(upper_ctrl, 12)
        lower_pts = _sample_catmull(lower_ctrl, 12)
        eye_poly = upper_pts + lower_pts[1:-1]

        eye_layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        el_draw = ImageDraw.Draw(eye_layer)
        el_draw.polygon(eye_poly, fill=sclera_rgb + (255,))

        # Soft mottled dark-fantasy iris (partially tucked behind upper lid!)
        iris_r = 22
        iris_cy = ecy - 4  # tucked naturally under heavy upper lid
        el_draw.ellipse([ecx - iris_r, iris_cy - iris_r, ecx + iris_r, iris_cy + iris_r], fill=iris_rim_rgb + (255,))
        el_draw.ellipse([ecx - iris_r + 3, iris_cy - iris_r + 3, ecx + iris_r - 3, iris_cy + iris_r - 3], fill=iris_rgb + (255,))
        # Soft blurred inner iris ring (NO sharp wheel spokes!)
        ring_layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        rld = ImageDraw.Draw(ring_layer)
        rld.ellipse([ecx - 13, iris_cy - 13, ecx + 13, iris_cy + 13], fill=(min(255, iris_rgb[0] + 22), min(255, iris_rgb[1] + 20), min(255, iris_rgb[2] + 16), 115))
        ring_layer = ring_layer.filter(ImageFilter.GaussianBlur(radius=3.5))
        eye_layer.alpha_composite(ring_layer)
        el_draw = ImageDraw.Draw(eye_layer)
        el_draw.ellipse([ecx - 9, iris_cy - 9, ecx + 9, iris_cy + 9], fill=(14, 13, 14, 255))
        # Restrained muted pinprick glint
        el_draw.ellipse([ecx - 8, iris_cy - 9, ecx - 3, iris_cy - 4], fill=(172, 166, 154, 165))

        # Deep cast shadow from upper eyelid & dark outer corners
        corner_sh = Image.new("L", (SIZE, SIZE), 0)
        cs_d = ImageDraw.Draw(corner_sh)
        cs_d.ellipse([outer_x - 28, ecy - 28, outer_x + 28, ecy + 28], fill=165)
        cs_d.ellipse([inner_x - 22, ecy - 24, inner_x + 22, ecy + 24], fill=135)
        cs_d.rectangle([ecx - 72, ecy - 34, ecx + 72, ecy - 4], fill=190)
        cs_arr = np.asarray(corner_sh.filter(ImageFilter.GaussianBlur(radius=8.0)), dtype=np.float32) / 255.0

        mask_img = Image.new("L", (SIZE, SIZE), 0)
        ImageDraw.Draw(mask_img).polygon(eye_poly, fill=255)
        mask_soft = mask_img.filter(ImageFilter.GaussianBlur(radius=1.0))
        eye_np = np.asarray(eye_layer, dtype=np.float32)
        eye_np[..., :3] = eye_np[..., :3] * (1.0 - cs_arr[..., None] * 0.66) + np.array(ink_rgb)[None, None, :] * (cs_arr[..., None] * 0.42)
        eye_comp = Image.fromarray(np.clip(eye_np, 0, 255).astype(np.uint8), mode="RGBA")
        alb_img.paste(eye_comp, (0, 0), mask_soft)
        rd.polygon(eye_poly, fill=int(0.28 * 255))
        hd.polygon(eye_poly, fill=104)

        # Tapered organic upper lash line, lower waterline & hooded eyelid fold
        _draw_tapered_stroke(idraw, hd, upper_ctrl, ink_rgb, max_width=7.2, alpha=0.95, h_val=42)
        _draw_tapered_stroke(idraw, None, lower_ctrl, soft_ink_rgb, max_width=2.6, alpha=0.68)
        lid_ctrl = [(px, py - 14 - (3 if idx in (1, 2) else 0)) for idx, (px, py) in enumerate(upper_ctrl)]
        _draw_tapered_stroke(idraw, hd, lid_ctrl, soft_ink_rgb, max_width=3.6, alpha=0.72, h_val=64)

        # Under-eye pouch / weathered tear-trough
        bag_ctrl = [
            (ecx - side * half_w * 0.72, ecy + half_h + 11),
            (ecx, ecy + half_h + 17),
            (ecx + side * half_w * 0.58, ecy + half_h + 11),
        ]
        _draw_tapered_stroke(idraw, hd, bag_ctrl, soft_ink_rgb, max_width=1.8 + age_lines * 1.9, alpha=0.58, h_val=82)

        # Organic curved crow's feet (gentle upward for Katell, deeper curved lines for Yann)
        n_crows = int(2 + age_lines * 3.5)
        for ci in range(n_crows):
            ang = (-0.34 + ci * 0.24) if not gentle_smile else (-0.48 + ci * 0.22)
            clen = 20.0 + age_lines * 32.0 + (ci % 2) * 8.0
            cx0 = outer_x + side * 6.0
            cy0 = outer_y + (ci - 1) * 5.0
            cmid = (cx0 + side * math.cos(ang) * clen * 0.52, cy0 + math.sin(ang) * clen * 0.42 + (2.0 if not gentle_smile else -2.0))
            cx1 = cx0 + side * math.cos(ang) * clen
            cy1 = cy0 + math.sin(ang) * clen
            _draw_tapered_stroke(idraw, hd, [(cx0, cy0), cmid, (cx1, cy1)], soft_ink_rgb, max_width=1.8 + age_lines * 1.4, alpha=0.56 + age_lines * 0.18, h_val=76)

        # --- EYEBROWS (lush painterly feathered curved brow ridge!) ---
        inner_b = _uv_to_px(0.500 + side * 0.044, 0.620 - brow_tilt * 0.017)
        arch_b = _uv_to_px(0.500 + side * 0.132, 0.640 + (0.008 if gentle_smile else 0.0))
        outer_b = _uv_to_px(0.500 + side * 0.205, 0.614 + brow_tilt * 0.010)
        b_pts = _sample_catmull([inner_b, arch_b, outer_b], 16)
        # Soft shaded brow mass underneath hairs
        _draw_tapered_stroke(idraw, hd, [inner_b, arch_b, outer_b], brow_dk_rgb, max_width=14.0 * brow_thickness, alpha=0.55, taper_pow=0.85, h_val=138)
        for bi, (bx, by) in enumerate(b_pts):
            t = bi / max(1, len(b_pts) - 1)
            thick = (1.0 - 0.58 * (t ** 1.3)) * 18.0 * brow_thickness
            for _ in range(4):
                ox = float(rng.uniform(-4.5, 4.5))
                oy = float(rng.uniform(-thick * 0.50, thick * 0.50))
                dx_h = side * float(rng.uniform(11, 22))
                dy_h = float(rng.uniform(-7, 4)) if t < 0.32 else float(rng.uniform(-3, 9))
                col = brow_hi_rgb if rng.random() > 0.55 else brow_dk_rgb
                _draw_tapered_stroke(
                    idraw,
                    hd,
                    [(bx + ox, by + oy), (bx + ox + dx_h * 0.5, by + oy + dy_h * 0.4), (bx + ox + dx_h, by + oy + dy_h)],
                    col,
                    max_width=2.8 if brow_thickness > 1.0 else 2.2,
                    alpha=0.78,
                    h_val=182 if col == brow_hi_rgb else 118,
                    samples_per_seg=4,
                )

    # --- SOFT ORGANIC FOREHEAD & GLABELLA CREASES (broken curved dip-pen strokes, ZERO straight wires!) ---
    for gx_u, tilt_u in ((0.484, -0.004), (0.516, 0.004)):
        g_ctrl = [_uv_to_px(gx_u, 0.596), _uv_to_px(gx_u + tilt_u * 0.5, 0.620), _uv_to_px(gx_u + tilt_u, 0.648)]
        _draw_tapered_stroke(idraw, hd, g_ctrl, soft_ink_rgb, max_width=2.4 + age_lines * 1.4, alpha=0.65, h_val=68)

    n_flines = 2 + int(age_lines * 2.5)
    for fi in range(n_flines):
        fv = 0.688 + fi * 0.029
        span = 0.145 - fi * 0.015
        # Break each forehead crease into slightly offset natural organic arcs
        for seg_side in (-1, 1):
            u0 = 0.500 + seg_side * (0.008 + float(rng.uniform(0.0, 0.012)))
            um = 0.500 + seg_side * (span * 0.55)
            u1 = 0.500 + seg_side * span
            f_ctrl = [
                _uv_to_px(u0, fv - (0.005 if not gentle_smile else 0.001)),
                _uv_to_px(um, fv + 0.006 + float(rng.uniform(-0.002, 0.002))),
                _uv_to_px(u1, fv - 0.007),
            ]
            _draw_tapered_stroke(
                idraw,
                hd,
                f_ctrl,
                soft_ink_rgb,
                max_width=(1.6 + age_lines * 1.6) * (1.0 - fi * 0.12),
                alpha=0.45 + age_lines * 0.25,
                h_val=80,
                wobble=0.8,
                rng=rng,
            )

    # --- SCULPTED NOSE INK CONTOUR & SOFT NOSTRILS ---
    for side in (-1, 1):
        n_ctrl = [
            _uv_to_px(0.500 + side * 0.044, 0.556),
            _uv_to_px(0.500 + side * 0.035, 0.495),
            _uv_to_px(0.500 + side * 0.047, 0.440),
        ]
        _draw_tapered_stroke(idraw, hd, n_ctrl, soft_ink_rgb, max_width=2.8, alpha=0.58, h_val=92)
        ala_ctrl = [
            _uv_to_px(0.500 + side * 0.050, 0.430),
            _uv_to_px(0.500 + side * 0.068, 0.405),
            _uv_to_px(0.500 + side * 0.054, 0.388),
            _uv_to_px(0.500 + side * 0.020, 0.394),
        ]
        _draw_tapered_stroke(idraw, hd, ala_ctrl, ink_rgb, max_width=4.0, alpha=0.86, h_val=50)
        nx_p, ny_p = _uv_to_px(0.500 + side * 0.030, 0.398)
        idraw.ellipse([nx_p - 12, ny_p - 6, nx_p + 12, ny_p + 6], fill=ink_rgb + (238,))
        hd.ellipse([nx_p - 12, ny_p - 6, nx_p + 12, ny_p + 6], fill=18)

    nt_ctrl = [_uv_to_px(0.470, 0.392), _uv_to_px(0.500, 0.384), _uv_to_px(0.530, 0.392)]
    _draw_tapered_stroke(idraw, hd, nt_ctrl, soft_ink_rgb, max_width=3.6, alpha=0.72, h_val=64)

    # Nasolabial curved smile/weathering creases
    for side in (-1, 1):
        nl_ctrl = [
            _uv_to_px(0.500 + side * 0.066, 0.406),
            _uv_to_px(0.500 + side * (0.105 if gentle_smile else 0.098), 0.340),
            _uv_to_px(0.500 + side * (0.128 if gentle_smile else 0.120), 0.256),
        ]
        _draw_tapered_stroke(idraw, hd, nl_ctrl, soft_ink_rgb, max_width=2.2 + age_lines * 1.9, alpha=0.58 + age_lines * 0.18, h_val=72)

    # --- MOUTH LINE & SOFT CORNER ACCENTS ---
    lift = 0.011 if gentle_smile else -0.004
    m_ctrl = [
        _uv_to_px(0.410, 0.305 + lift),
        _uv_to_px(0.456, 0.305 + lift * 0.2),
        _uv_to_px(0.500, 0.301),
        _uv_to_px(0.544, 0.305 + lift * 0.2),
        _uv_to_px(0.590, 0.305 + lift),
    ]
    _draw_tapered_stroke(idraw, hd, m_ctrl, ink_rgb, max_width=4.8, alpha=0.90, h_val=34)
    ul_sh = [_uv_to_px(0.460, 0.264), _uv_to_px(0.500, 0.258), _uv_to_px(0.540, 0.264)]
    _draw_tapered_stroke(idraw, hd, ul_sh, soft_ink_rgb, max_width=3.6, alpha=0.58, h_val=68)

    # --- COHESIVE LAYERED MUSTACHE, SIDEBURN & BEARD LOCKS (painterly curved tapered strokes!) ---
    if mustache_strength > 0.0:
        n_m = int(260 * mustache_strength)
        for i in range(n_m):
            side = -1 if (i % 2 == 0) else 1
            t = float(rng.uniform(0.0, 1.0))
            mu = 0.500 + side * (0.006 + t * 0.105)
            mv = 0.348 - (t ** 1.25) * 0.044 + float(rng.uniform(-0.010, 0.010))
            p0 = _uv_to_px(mu, mv)
            sweep = side * (16.0 + t * 28.0)
            drop = 22.0 + t * 34.0 + float(rng.uniform(-6, 10))
            m_lock = [p0, (p0[0] + sweep * 0.45, p0[1] + drop * 0.42), (p0[0] + sweep * 0.85, p0[1] + drop)]
            col = beard_hi_rgb if rng.random() > 0.48 else beard_dk_rgb
            _draw_tapered_stroke(idraw, hd, m_lock, col, max_width=3.8 if mustache_strength > 0.7 else 2.6, alpha=0.72, h_val=172 if col == beard_hi_rgb else 112, samples_per_seg=5)

    if stubble_strength > 0.15:
        n_b = int(780 * stubble_strength)
        for _ in range(n_b):
            bu = float(rng.uniform(0.14, 0.86))
            bv = float(rng.uniform(0.03, 0.54))
            iy = int(np.clip((1.0 - bv) * SIZE, 0, SIZE - 1))
            ix = int(np.clip(bu * SIZE, 0, SIZE - 1))
            if beard_env[iy, ix] < 0.24:
                continue
            p0 = _uv_to_px(bu, bv)
            # Flow locks inward slightly toward chin center + downward with gravity
            inward = (0.500 - bu) * 58.0
            length = float(rng.uniform(26.0, 62.0)) * (0.55 + 0.45 * beard_env[iy, ix])
            b_lock = [
                p0,
                (p0[0] + inward * 0.32 + float(rng.uniform(-5, 5)), p0[1] + length * 0.52),
                (p0[0] + inward * 0.65 + float(rng.uniform(-6, 6)), p0[1] + length),
            ]
            col = beard_hi_rgb if rng.random() > 0.52 else beard_dk_rgb
            _draw_tapered_stroke(idraw, hd, b_lock, col, max_width=4.2 if stubble_strength > 0.7 else 2.4, alpha=0.58 * float(beard_env[iy, ix]) + 0.18, h_val=176 if col == beard_hi_rgb else 110, samples_per_seg=5)

    # --- ORGANIC HEALED SCARS (tapered jagged tissue, NEVER crossing an open eyeball!) ---
    if scars:
        scar_hi = (min(255, hi_rgb[0] + 24), min(255, hi_rgb[1] + 10), min(255, hi_rgb[2] + 6))
        for ctrl_uv, s_w in scars:
            pts_px = [_uv_to_px(u, v) for u, v in ctrl_uv]
            pts_sh = [(px + 2.5, py + 1.5) for px, py in pts_px]
            _draw_tapered_stroke(idraw, hd, pts_sh, soft_ink_rgb, max_width=s_w * 1.45, alpha=0.62, h_val=54, wobble=1.1, rng=rng)
            _draw_tapered_stroke(idraw, None, pts_px, scar_hi, max_width=s_w * 1.05, alpha=0.72, wobble=1.0, rng=rng)

    # Softly composite tapered ink layer onto gouache skin base
    ink_soft = ink_layer.filter(ImageFilter.GaussianBlur(radius=0.35))
    alb_img.alpha_composite(ink_soft)
    alb_rgb = alb_img.convert("RGB")

    # Delicate Franco-Belgian dip-pen cross-hatching tucked strictly into temples, hollow cheeks, sockets & jaw
    hatch_mask = np.clip(
        np.clip((np.abs(uu - 0.5) - 0.25) / 0.18, 0.0, 1.0)
        + socket_ao * 0.50
        + cheek_hollow * _gauss_2d(xx, yy, 0.26, 0.34, 0.09, 0.08)
        + cheek_hollow * _gauss_2d(xx, yy, 0.74, 0.34, 0.09, 0.08)
        + np.clip((0.18 - vv) / 0.16, 0.0, 1.0) * 0.62,
        0.0,
        1.0,
    )
    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=1.4))
    alb_arr, h_arr = add_bd_pen_hatching(
        alb_rgb,
        h_img,
        seed=seed + 9,
        count=210,
        alpha=hatch_alpha,
        min_len=16,
        max_len=40,
        mask=hatch_mask,
        wrap=False,
        ink_rgb_tuple=tuple(float(c) for c in ink_rgb),
    )
    rough_arr = np.asarray(r_img, dtype=np.float32) / 255.0

    return save_material(
        name,
        alb_arr,
        h_arr,
        rough_arr,
        normal_strength=6.2,
        wrap_normal=False,
        sharpen_albedo=0.18,
    )


def gen_face_garde() -> dict:
    # Bare-headed braided topknot Breton warrior (matches Gemini_Generated_Image (6).jpeg)
    return _gen_bd_face_portrait(
        "face_garde",
        seed=13101,
        shadow_hex="#543828",
        mid_hex="#8c674f",
        hi_hex="#ac8669",
        ruddy_hex="#844a3a",
        sclera_hex="#696258",
        iris_hex="#4e4b3d",
        iris_rim_hex="#23221c",
        brow_dark_hex="#2c1e15",
        brow_hi_hex="#5a412c",
        lip_upper_hex="#5e3c32",
        lip_lower_hex="#7d5346",
        ink_hex="#1c1512",
        age_lines=0.52,
        brow_thickness=1.22,
        brow_tilt=0.45,
        stubble_strength=0.80,
        beard_fade_hex="#2d2016",
        beard_hi_hex="#563e2b",
        temple_fade_hex="#33251a",
        temple_fade_strength=0.68,
        mustache_strength=0.72,
        scars=[([(0.680, 0.522), (0.715, 0.486), (0.742, 0.450)], 3.0)],
        cheek_hollow=0.28,
        hatch_alpha=0.14,
    )


def gen_face_passeur() -> dict:
    # Gaunt watchful hooded mariner (matches Gemini_Generated_Image1.jpeg & boat rower)
    return _gen_bd_face_portrait(
        "face_passeur",
        seed=13202,
        shadow_hex="#4c3b32",
        mid_hex="#856e5e",
        hi_hex="#a08875",
        ruddy_hex="#764e42",
        sclera_hex="#62635e",
        iris_hex="#485d5d",
        iris_rim_hex="#202a2a",
        brow_dark_hex="#2b2420",
        brow_hi_hex="#52463c",
        lip_upper_hex="#5b4139",
        lip_lower_hex="#78564b",
        ink_hex="#171412",
        age_lines=0.42,
        brow_thickness=0.98,
        brow_tilt=0.35,
        hood_shadow=0.72,
        stubble_strength=0.46,
        beard_fade_hex="#2e2a26",
        beard_hi_hex="#524c46",
        mustache_strength=0.30,
        cheek_hollow=0.46,
        hatch_alpha=0.17,
    )


def gen_face_barde() -> dict:
    # Intense poetic Breton chronicler / skald
    return _gen_bd_face_portrait(
        "face_barde",
        seed=13303,
        shadow_hex="#533a2d",
        mid_hex="#91705a",
        hi_hex="#ac8c73",
        ruddy_hex="#834d3e",
        sclera_hex="#6a625a",
        iris_hex="#5c4430",
        iris_rim_hex="#271b11",
        brow_dark_hex="#312018",
        brow_hi_hex="#64442f",
        lip_upper_hex="#654138",
        lip_lower_hex="#86584b",
        ink_hex="#1e1512",
        age_lines=0.48,
        brow_thickness=0.92,
        brow_tilt=-0.10,
        stubble_strength=0.52,
        beard_fade_hex="#38251a",
        beard_hi_hex="#664532",
        mustache_strength=0.55,
        cheek_hollow=0.30,
        hatch_alpha=0.13,
    )


def gen_face_yann() -> dict:
    # Battle-worn elder Breton sea captain (matches Gemini_Generated_Image (5).jpeg — scars stop around eye opening!)
    return _gen_bd_face_portrait(
        "face_yann",
        seed=13404,
        shadow_hex="#4d362a",
        mid_hex="#8a6954",
        hi_hex="#a5856e",
        ruddy_hex="#804736",
        sclera_hex="#625e55",
        iris_hex="#505b60",
        iris_rim_hex="#202528",
        brow_dark_hex="#666d72",
        brow_hi_hex="#b5bcc0",
        lip_upper_hex="#593c33",
        lip_lower_hex="#734f44",
        ink_hex="#191310",
        age_lines=1.00,
        brow_thickness=1.34,
        brow_tilt=0.55,
        stubble_strength=0.92,
        beard_fade_hex="#585f65",
        beard_hi_hex="#b4babf",
        mustache_strength=1.00,
        scars=[
            ([(0.344, 0.688), (0.352, 0.648), (0.356, 0.614)], 3.8),  # old brow-ridge notch above eye
            ([(0.362, 0.528), (0.370, 0.494), (0.378, 0.464)], 3.4),  # continuation beneath lower lid (skips eye!)
            ([(0.268, 0.468), (0.318, 0.432), (0.366, 0.402)], 3.0),  # diagonal cheekbone battle scar
        ],
        cheek_hollow=0.46,
        hatch_alpha=0.18,
    )


def gen_face_katell() -> dict:
    # Warm weathered older Breton healer — gentle smile lines, zero stubble, soft sepia BD ink
    return _gen_bd_face_portrait(
        "face_katell",
        seed=13505,
        shadow_hex="#644636",
        mid_hex="#9c7861",
        hi_hex="#b6957d",
        ruddy_hex="#915747",
        sclera_hex="#6f665c",
        iris_hex="#50594d",
        iris_rim_hex="#232821",
        brow_dark_hex="#5d544c",
        brow_hi_hex="#9d948c",
        lip_upper_hex="#784b44",
        lip_lower_hex="#956258",
        ink_hex="#2c1d17",
        age_lines=0.72,
        brow_thickness=0.76,
        brow_tilt=-0.16,
        stubble_strength=0.0,
        mustache_strength=0.0,
        gentle_smile=True,
        cheek_hollow=0.22,
        hatch_alpha=0.09,
    )


# =============================================================================
# 12. GARDE BRIGANDINE — Studded/riveted espresso-brown lamellar panels (Gemini_Generated_Image (6).jpeg)
# =============================================================================

def gen_garde_brigandine() -> dict:
    rng = np.random.default_rng(14141)
    macro = tileable_fbm(SIZE, 4, 4, 4, seed=1401)
    pebble = tileable_fbm(SIZE, 72, 72, 3, seed=1402)
    grain_v = tileable_fbm(SIZE, 16, 4, 4, seed=1403)

    # Rich dark espresso-brown leather (#2b1d15 -> #543b2b)
    alb = lerp_rgb("#2b1d15", "#543b2b", macro * 0.45 + pebble * 0.25 + grain_v * 0.30)
    height = np.clip(0.46 + pebble * 0.14 + grain_v * 0.12 + macro * 0.08, 0.0, 1.0)
    rough = np.clip(0.56 + (1.0 - grain_v) * 0.16 + pebble * 0.06, 0.50, 0.78)
    metal = np.zeros((SIZE, SIZE), dtype=np.float32)

    alb_img = to_rgb_img(alb)
    h_img = to_gray_img(height)
    r_img = to_gray_img(rough)
    m_img = to_gray_img(metal)
    ad, hd, rd, md = ImageDraw.Draw(alb_img), ImageDraw.Draw(h_img), ImageDraw.Draw(r_img), ImageDraw.Draw(m_img)

    # 8 vertical studded leather strips x 2 staggered overlapping courses (ideal for torso AND tassets!)
    cols = 8
    rows = 2
    cw = SIZE // cols  # 128
    rh = SIZE // rows  # 512

    cm_img = Image.new("L", (SIZE, SIZE), 0)
    cmd = ImageDraw.Draw(cm_img)

    for r in range(rows):
        y0 = r * rh
        y1 = y0 + rh
        # Horizontal stitched leather welt band dividing courses
        ad.rectangle([0, y0, SIZE, y0 + 26], fill=(38, 25, 18))
        ad.line([(0, y0), (SIZE, y0)], fill=(14, 10, 8), width=7)
        ad.line([(0, y0 + 26), (SIZE, y0 + 26)], fill=(14, 10, 8), width=6)
        ad.line([(0, y0 + 5), (SIZE, y0 + 5)], fill=(102, 76, 56), width=2)
        hd.rectangle([0, y0, SIZE, y0 + 26], fill=198)
        hd.line([(0, y0), (SIZE, y0)], fill=20, width=8)
        hd.line([(0, y0 + 26), (SIZE, y0 + 26)], fill=22, width=7)
        cmd.rectangle([0, y0, SIZE, min(SIZE, y0 + 54)], fill=220)

        for c in range(cols):
            x0 = c * cw
            x1 = x0 + cw
            # Alternating subtle oiled hide tone between strips
            delta = 7 if (c + r) % 2 == 0 else -5
            ad.rectangle([x0 + 4, y0 + 28, x1 - 4, y1 - 4], outline=(32 + delta, 22 + delta, 16 + delta), width=5)
            # Crisp dark-ink strip border + worn bevel highlight
            ad.line([(x0, y0 + 26), (x0, y1)], fill=(14, 9, 7), width=6)
            ad.line([(x0 + 5, y0 + 30), (x0 + 5, y1 - 6)], fill=(104, 78, 58), width=2)
            hd.line([(x0, y0 + 26), (x0, y1)], fill=24, width=7)
            hd.line([(x0 + 6, y0 + 30), (x0 + 6, y1 - 6)], fill=196, width=3)
            rd.line([(x0, y0 + 26), (x0, y1)], fill=int(0.84 * 255), width=8)
            cmd.rectangle([x0, y0, min(SIZE, x0 + 18), y1], fill=195)

            # Vertical waxed-linen running stitch along inside edge of each leather strip
            for sy in range(y0 + 38, y1 - 12, 18):
                for sx in (x0 + 13, x1 - 13):
                    ad.line([(sx, sy), (sx, sy + 9)], fill=(142, 120, 92), width=2)
                    hd.line([(sx, sy), (sx, sy + 9)], fill=208, width=2)

            # Tight vertical twin lanes of antique iron & brass dome studs (matching dolmen-combat art!)
            is_brass = (c % 2 == 1)
            for rx in (x0 + 38, x1 - 38):
                for ry in range(y0 + 62, y1 - 32, 62):
                    # Dark leather dimple shadow around stud
                    ad.ellipse([rx - 14, ry - 14, rx + 14, ry + 14], fill=(17, 11, 8))
                    if is_brass:
                        base_c, hi_c, m_val = (132, 102, 54), (192, 158, 92), 0.80
                    else:
                        base_c, hi_c, m_val = (92, 96, 102), (146, 152, 160), 0.84
                    ad.ellipse([rx - 10, ry - 10, rx + 10, ry + 10], fill=base_c, outline=(16, 12, 9), width=2)
                    ad.ellipse([rx - 7, ry - 8, rx + 2, ry + 1], fill=hi_c)
                    hd.ellipse([rx - 13, ry - 13, rx + 13, ry + 13], fill=34)
                    hd.ellipse([rx - 10, ry - 10, rx + 10, ry + 10], fill=232)
                    hd.ellipse([rx - 4, ry - 5, rx + 3, ry + 2], fill=254)
                    rd.ellipse([rx - 10, ry - 10, rx + 10, ry + 10], fill=int(0.34 * 255))
                    md.ellipse([rx - 10, ry - 10, rx + 10, ry + 10], fill=int(m_val * 255))

    # Cross-laced leather thongs down two major side joints (x = 256 and x = 768)
    for lx in (256, 768):
        ad.rectangle([lx - 18, 0, lx + 18, SIZE], fill=(18, 12, 9))
        hd.rectangle([lx - 18, 0, lx + 18, SIZE], fill=26)
        for ly in range(42, SIZE, 52):
            # Brass eyelets
            for ex in (lx - 14, lx + 14):
                ad.ellipse([ex - 5, ly - 5, ex + 5, ly + 5], fill=(142, 110, 56), outline=(14, 10, 8), width=1)
                md.ellipse([ex - 5, ly - 5, ex + 5, ly + 5], fill=int(0.76 * 255))
                rd.ellipse([ex - 5, ly - 5, ex + 5, ly + 5], fill=int(0.38 * 255))
            # Crisscross rawhide leather lacing
            ad.line([(lx - 13, ly), (lx + 13, ly + 26)], fill=(18, 12, 9), width=8)
            ad.line([(lx - 13, ly), (lx + 13, ly + 26)], fill=(118, 86, 56), width=4)
            ad.line([(lx + 13, ly), (lx - 13, ly + 26)], fill=(18, 12, 9), width=8)
            ad.line([(lx + 13, ly), (lx - 13, ly + 26)], fill=(134, 98, 64), width=4)
            hd.line([(lx - 13, ly), (lx + 13, ly + 26)], fill=230, width=5)
            hd.line([(lx + 13, ly), (lx - 13, ly + 26)], fill=242, width=5)

    # Scratches & cross-hatched leather grain
    for _ in range(160):
        sx, sy = float(rng.uniform(0, SIZE)), float(rng.uniform(0, SIZE))
        sl = float(rng.uniform(18, 60))
        sa = float(rng.uniform(-0.9, 0.9))
        ex, ey = sx + math.cos(sa) * sl, sy + math.sin(sa) * sl
        col = (94, 70, 50) if rng.random() > 0.45 else (24, 16, 12)
        draw_wrapped_pil(SIZE, lambda ox, oy, sx=sx, sy=sy, ex=ex, ey=ey, col=col: ad.line([(sx + ox, sy + oy), (ex + ox, ey + oy)], fill=col, width=1))

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=0.9))
    cmask = np.clip(np.asarray(cm_img.filter(ImageFilter.GaussianBlur(radius=10)), dtype=np.float32) / 255.0 * 0.75 + 0.25, 0.0, 1.0)
    alb_arr, h_arr = add_bd_pen_hatching(alb_img, h_img, seed=1404, count=360, alpha=0.28, mask=cmask)
    rough_arr = np.asarray(r_img, dtype=np.float32) / 255.0
    metal_arr = np.asarray(m_img, dtype=np.float32) / 255.0

    return save_material("garde_brigandine", alb_arr, h_arr, rough_arr, normal_strength=8.8, metallic=metal_arr, sharpen_albedo=0.42)


# =============================================================================
# 13. YANN WHIPSTITCH COAT — Olive-brown heavy greatcoat with bold dark-ink hand-whipstitched seams
# =============================================================================

def gen_yann_whipstitch_coat() -> dict:
    rng = np.random.default_rng(15151)
    macro = tileable_fbm(SIZE, 4, 3, 4, seed=1501)
    folds_raw = tileable_fbm(SIZE, 8, 2, 4, seed=1502)
    damp = tileable_fbm(SIZE, 5, 5, 4, seed=1503)

    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    # Heavy waxed wool/sailcloth weave
    warp = np.sin(xx * (2.0 * math.pi / 7.0) + macro * 1.2)
    weft = np.sin(yy * (2.0 * math.pi / 7.0) - macro * 1.2)
    weave = 0.5 + 0.25 * warp + 0.25 * weft
    fold_wave = np.sin(folds_raw * math.pi * 4.5) * 0.5 + 0.5

    # Olive-brown weathered greatcoat palette from Gemini_Generated_Image (5).jpeg
    alb = lerp_rgb("#3b3529", "#6c624d", macro * 0.44 + fold_wave * 0.38 + weave * 0.18)

    # Dried sea-salt spray streaks & shoulder fade
    salt_n = tileable_fbm(SIZE, 14, 10, 4, seed=1504)
    salt_hem = np.clip((yy / SIZE - 0.66) / 0.34, 0.0, 1.0)
    salt_m = np.clip(salt_hem * np.clip((salt_n - 0.46) * 2.2, 0.0, 1.0) * 0.42 + np.clip((salt_n - 0.68) * 2.0, 0.0, 1.0) * 0.18, 0.0, 0.48)
    alb = alb * (1.0 - salt_m[..., None]) + np.array([154.0, 152.0, 138.0])[None, None, :] * salt_m[..., None]

    # Subtle rain-darkened oilskin patina
    wet = np.clip((damp - 0.42) * 1.4, 0.0, 1.0)
    alb *= (1.0 - wet * 0.12)[..., None]
    rough = np.clip(0.76 - wet * 0.24 + salt_m * 0.20 + (1.0 - fold_wave) * 0.08, 0.46, 0.88)
    height = np.clip(0.42 + fold_wave * 0.32 + weave * 0.14 + macro * 0.12, 0.0, 1.0)

    alb_img = to_rgb_img(alb)
    h_img = to_gray_img(height)
    r_img = to_gray_img(rough)
    ad, hd, rd = ImageDraw.Draw(alb_img), ImageDraw.Draw(h_img), ImageDraw.Draw(r_img)

    # Signature bold dark-ink hand-whipstitched vertical panel seams (x = 170, 512, 854)
    def draw_whipstitch_line(p0: Tuple[float, float], p1: Tuple[float, float], horiz: bool = False) -> None:
        x0, y0 = p0
        x1, y1 = p1
        # Deep folded seam channel & highlight ridge
        ad.line([p0, p1], fill=(18, 15, 11), width=8)
        ad.line([(x0 + (0 if horiz else 6), y0 + (6 if horiz else 0)), (x1 + (0 if horiz else 6), y1 + (6 if horiz else 0))], fill=(122, 110, 88), width=2)
        hd.line([p0, p1], fill=28, width=9)
        rd.line([p0, p1], fill=int(0.82 * 255), width=10)
        # Chunky uneven orthogonal hand-whipstitches crossing the seam!
        span = int(abs(x1 - x0) if horiz else abs(y1 - y0))
        step = 24
        for s in range(10, span - 10, step):
            jit = float(rng.uniform(-3.0, 3.0))
            slen = float(rng.uniform(13.0, 18.0))
            if horiz:
                sx, sy = x0 + s + jit, y0
                st_a, st_b = (sx - 2, sy - slen), (sx + 3, sy + slen)
            else:
                sx, sy = x0, y0 + s + jit
                st_a, st_b = (sx - slen, sy - 2), (sx + slen, sy + 3)
            # Bold dark-ink stitch shadow then warm waxed-linen cord
            ad.line([st_a, st_b], fill=(15, 12, 9), width=7)
            ad.line([st_a, st_b], fill=(144, 128, 98), width=3)
            hd.line([st_a, st_b], fill=236, width=4)

    for sx in (170, 512, 854):
        draw_whipstitch_line((sx, 0), (sx, SIZE), horiz=False)
    for sy in (260, 680):
        draw_whipstitch_line((0, sy), (SIZE, sy), horiz=True)

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=0.9))
    crease_mask = np.clip(1.0 - fold_wave * 0.85, 0.15, 1.0)
    alb_arr, h_arr = add_bd_pen_hatching(alb_img, h_img, seed=1505, count=380, alpha=0.30, mask=crease_mask)
    rough_arr = np.asarray(r_img, dtype=np.float32) / 255.0

    return save_material("yann_whipstitch_coat", alb_arr, h_arr, rough_arr, normal_strength=7.8, sharpen_albedo=0.45)


# =============================================================================
# 14. TRAVELER CLOAK WOOL — Tattered stormy peat/slate-olive heavy wool (Gemini_Generated_Image1.jpeg)
# =============================================================================

def gen_traveler_cloak_wool() -> dict:
    rng = np.random.default_rng(16161)
    macro = tileable_fbm(SIZE, 4, 3, 4, seed=1601)
    folds_raw = tileable_fbm(SIZE, 8, 2, 4, seed=1602)
    weather = tileable_fbm(SIZE, 10, 10, 4, seed=1603)

    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    # Coarse fulled wool herringbone twill
    zig = np.abs((xx % 14.0) - 7.0)
    twill = np.sin((yy + zig * 1.4) * (2.0 * math.pi / 7.5)) * 0.5 + 0.5
    # Flowing sinusoidal drape folds warped gently by macro noise (matches Passeur's billowing cloak!)
    fold_wave = np.sin((xx / SIZE) * math.pi * 10.0 + (folds_raw - 0.5) * 4.2 + np.sin((yy / SIZE) * math.pi * 2.0) * 0.9) * 0.5 + 0.5

    # Stormy peat / slate-olive wool (#20231d -> #4c5042) matching Passeur's cloak!
    alb = lerp_rgb("#20231d", "#4c5042", macro * 0.36 + fold_wave * 0.44 + twill * 0.20)
    # Deepen fold troughs softly for genuine painterly watercolor depth
    alb *= (0.76 + 0.28 * fold_wave)[..., None]

    # Damp mud & peat weathering climbing unevenly up from bottom hem (v < 0.28 => py > 0.72*SIZE)
    hem_wave = 0.62 + 0.08 * np.sin((xx / SIZE) * math.pi * 6.0) + (weather - 0.5) * 0.14
    hem_t = np.clip((yy / SIZE - hem_wave) / 0.34, 0.0, 1.0)
    mud_n = tileable_fbm(SIZE, 16, 12, 4, seed=1604)
    mud_m = np.clip(hem_t * (0.58 + mud_n * 0.88), 0.0, 0.92)
    alb = alb * (1.0 - mud_m[..., None]) + hex_to_rgb("#181611")[None, None, :] * mud_m[..., None]

    # Subtle weathered salt/lichen dust along shoulder ridges
    dust = np.clip((weather - 0.60) * 2.1, 0.0, 1.0) * (1.0 - hem_t) * 0.24
    alb = alb * (1.0 - dust[..., None]) + hex_to_rgb("#6c6e5e")[None, None, :] * dust[..., None]

    height = np.clip(0.36 + fold_wave * 0.38 + twill * 0.14 + macro * 0.12 - mud_m * 0.08, 0.0, 1.0)
    rough = np.clip(0.86 + (1.0 - fold_wave) * 0.09 - mud_m * 0.24, 0.60, 0.96)

    alb_img = to_rgb_img(alb).convert("RGBA")
    ink_layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    idraw = ImageDraw.Draw(ink_layer)
    h_img = to_gray_img(height)
    r_img = to_gray_img(rough)
    hd, rd = ImageDraw.Draw(h_img), ImageDraw.Draw(r_img)

    # Gently bowed reinforced shoulder-mantle stitch seam around v ~ 0.78 (py ~ 225)
    mantle_ctrl = [
        (0, 224),
        (SIZE * 0.25, 236),
        (SIZE * 0.50, 218),
        (SIZE * 0.75, 236),
        (SIZE, 224),
    ]
    _draw_tapered_stroke(idraw, hd, mantle_ctrl, (14, 15, 12), max_width=5.0, alpha=0.80, taper_pow=0.15, h_val=42)
    m_pts = _sample_catmull(mantle_ctrl, 24)
    for i in range(4, len(m_pts) - 4, 5):
        mx, my = m_pts[i]
        idraw.line([(mx - 1, my - 9), (mx + 2, my - 1)], fill=(122, 118, 102, 210), width=2)
        hd.line([(mx - 1, my - 9), (mx + 2, my - 1)], fill=214, width=2)

    # Flowing curved Franco-Belgian dip-pen drape crease lines (never dead straight!)
    for fx in (96, 212, 344, 468, 598, 728, 864, 962):
        pts = [(float(fx + rng.uniform(-16, 16)), float(rng.uniform(24, 140)))]
        cur_x = pts[0][0]
        for step_y in range(210, 930, 140):
            cur_x += float(rng.uniform(-24, 24))
            pts.append((cur_x, float(step_y + rng.uniform(-18, 18))))
        _draw_tapered_stroke(idraw, hd, pts, (14, 16, 13), max_width=4.6, alpha=0.72, h_val=34, samples_per_seg=10)

    alb_img.alpha_composite(ink_layer)
    alb_rgb = alb_img.convert("RGB")
    ad = ImageDraw.Draw(alb_rgb)

    # Tattered fringe threads & irregular ragged hem weathering (py in [770..1023])
    for _ in range(420):
        tx = float(rng.uniform(0, SIZE))
        ty = float(rng.uniform(760, SIZE - 12))
        tlen = float(rng.uniform(44, 154))
        drift = float(rng.uniform(-18, 18))
        is_dark = rng.random() > 0.36
        col = (12, 13, 10) if is_dark else (60, 62, 50)
        hv = 26 if is_dark else 168
        ad.line([(tx, ty), (tx + drift * 0.5, min(SIZE - 1, ty + tlen * 0.5)), (tx + drift, min(SIZE - 1, ty + tlen))], fill=col, width=2 if is_dark else 1)
        hd.line([(tx, ty), (tx + drift, min(SIZE - 1, ty + tlen))], fill=hv, width=2)

    for tx in range(24, SIZE - 12, 48):
        jx = tx + float(rng.uniform(-18, 18))
        th = float(rng.uniform(42, 132))
        w_n = float(rng.uniform(5, 11))
        ad.polygon([(jx - w_n, SIZE), (jx + float(rng.uniform(-4, 4)), SIZE - th), (jx + w_n, SIZE)], fill=(12, 12, 10))
        hd.polygon([(jx - w_n, SIZE), (jx, SIZE - th), (jx + w_n, SIZE)], fill=12)

    h_img = h_img.filter(ImageFilter.GaussianBlur(radius=0.9))
    crease_mask = np.clip(1.0 - fold_wave * 0.85, 0.20, 1.0)
    alb_arr, h_arr = add_bd_pen_hatching(alb_rgb, h_img, seed=1605, count=420, alpha=0.34, mask=crease_mask)
    rough_arr = np.asarray(r_img, dtype=np.float32) / 255.0

    return save_material("traveler_cloak_wool", alb_arr, h_arr, rough_arr, normal_strength=8.2, sharpen_albedo=0.45)


# =============================================================================
# 15. CELTIC BRONZE ORNATE — Embossed antique bronze sun-wheel / triskelion relief
# =============================================================================

def gen_celtic_bronze_ornate() -> dict:
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    cx = SIZE * 0.5
    cy = SIZE * 0.5
    dx = xx - cx
    dy = yy - cy
    rr = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    hammer = tileable_fbm(SIZE, 16, 16, 4, seed=1701)
    patina_n = tileable_fbm(SIZE, 12, 12, 4, seed=1702)

    # Sculpted radial repoussé bronze heightfield!
    h = np.full((SIZE, SIZE), 0.22 + hammer * 0.08, dtype=np.float32)

    def ring_band(r_center: float, half_w: float, amp: float) -> np.ndarray:
        return np.exp(-0.5 * ((rr - r_center) / (half_w * 0.58)) ** 2).astype(np.float32) * amp

    # Outer rope rim (r=455), bevel bezel (r=416), inner collar (r=285), central boss (r=48)
    outer_rim = ring_band(456.0, 18.0, 0.42)
    rope_beads = ring_band(456.0, 14.0, 0.22) * (0.5 + 0.5 * np.cos(ang * 48.0))
    bezel = ring_band(416.0, 22.0, 0.36) * (0.86 + 0.14 * np.cos(ang * 24.0))
    inner_collar = ring_band(282.0, 24.0, 0.46)
    center_boss = np.exp(-0.5 * (rr / 46.0) ** 2).astype(np.float32) * 0.52

    # 12-spoke Celtic sun-wheel lattice in outer bay (r in [302..394])
    bay_mask = np.clip((rr - 294.0) / 14.0, 0.0, 1.0) * np.clip((400.0 - rr) / 14.0, 0.0, 1.0)
    spokes = np.exp(-0.5 * (np.sin(ang * 6.0) * rr / 13.5) ** 2).astype(np.float32)
    interlace_wave = np.exp(-0.5 * ((rr - (348.0 + np.sin(ang * 12.0) * 26.0)) / 9.5) ** 2).astype(np.float32)
    sun_wheel = bay_mask * np.clip(np.maximum(spokes, interlace_wave * 0.85), 0.0, 1.0) * 0.44

    # Raised relief discs for embossed 3-arm Breton Triskelion rendered via PIL then blurred for smooth cast bevel
    trisk_img = Image.new("L", (SIZE, SIZE), 0)
    td = ImageDraw.Draw(trisk_img)
    for arm in range(3):
        a0 = arm * (2.0 * math.pi / 3.0) - math.pi * 0.5
        spts = []
        for k in range(44):
            t = k / 43.0
            if t < 0.46:
                rad = 26.0 + (t / 0.46) * 188.0
                a = a0 + t * 1.15
                spts.append((cx + math.cos(a) * rad, cy + math.sin(a) * rad))
            else:
                u = (t - 0.46) / 0.54
                curl_cx = cx + math.cos(a0 + 0.62) * 144.0
                curl_cy = cy + math.sin(a0 + 0.62) * 144.0
                curl_r = 76.0 * (1.0 - u * 0.72)
                curl_a = a0 + 0.62 + u * math.pi * 2.25
                spts.append((curl_cx + math.cos(curl_a) * curl_r, curl_cy + math.sin(curl_a) * curl_r))
        td.line(spts, fill=255, width=32, joint="curve")
    # Small flanking embossed pellets in triskelion bays
    for arm in range(3):
        pa = arm * (2.0 * math.pi / 3.0) + math.pi * 0.17
        px = cx + math.cos(pa) * 188.0
        py = cy + math.sin(pa) * 188.0
        td.ellipse([px - 20, py - 20, px + 20, py + 20], fill=240)
    trisk_blur = trisk_img.filter(ImageFilter.GaussianBlur(radius=4.5))
    trisk_arr = np.asarray(trisk_blur, dtype=np.float32) / 255.0
    inner_disk = np.clip((264.0 - rr) / 14.0, 0.0, 1.0)
    trisk_relief = trisk_arr * inner_disk * 0.52

    relief = np.clip(outer_rim + rope_beads + bezel + inner_collar + center_boss + sun_wheel + trisk_relief, 0.0, 0.76)
    h = np.clip(h + relief, 0.0, 1.0)

    # Rich antique tarnished bronze albedo with oxidized verdigris inside recessed bays
    raised_t = np.clip((h - 0.30) / 0.58, 0.0, 1.0)
    alb = lerp_rgb("#2b2013", "#8a6a38", np.clip(raised_t * 1.15, 0.0, 1.0))
    burnish = np.clip((h - 0.64) / 0.28, 0.0, 1.0)
    alb = alb * (1.0 - burnish[..., None] * 0.78) + hex_to_rgb("#d4b16a")[None, None, :] * (burnish[..., None] * 0.78)

    # Subtle coastal verdigris patina clinging to low recessed grooves
    recess_m = np.clip((0.36 - h) / 0.18, 0.0, 1.0) * np.clip((patina_n - 0.42) * 2.1, 0.0, 1.0) * 0.55
    alb = alb * (1.0 - recess_m[..., None]) + hex_to_rgb("#3e594d")[None, None, :] * recess_m[..., None]

    # Sharp dark-ink BD contour accents along rings & triskelion edges
    alb_img = to_rgb_img(alb)
    ad = ImageDraw.Draw(alb_img)
    ink_col = (20, 15, 10)
    for r_ring in (474, 438, 396, 304, 260):
        ad.ellipse([cx - r_ring, cy - r_ring, cx + r_ring, cy + r_ring], outline=ink_col, width=4)
    # 12 engraved tick accents on outer bezel
    for i in range(24):
        a = i * (2.0 * math.pi / 24.0)
        ad.line(
            [(cx + math.cos(a) * 402, cy + math.sin(a) * 402), (cx + math.cos(a) * 432, cy + math.sin(a) * 432)],
            fill=ink_col,
            width=3,
        )

    # Crisp metallic/roughness contrast between burnished bronze ridges & oxidized recesses
    rough = np.clip(0.76 - raised_t * 0.44 - burnish * 0.10 + recess_m * 0.18, 0.24, 0.84)
    metal = np.clip(0.42 + raised_t * 0.44 + burnish * 0.08 - recess_m * 0.28, 0.22, 0.94)

    alb_arr = np.asarray(alb_img, dtype=np.float32)
    return save_material(
        "celtic_bronze_ornate",
        alb_arr,
        h,
        rough,
        normal_strength=10.5,
        metallic=metal,
        wrap_normal=False,
        sharpen_albedo=0.45,
    )


# =============================================================================
# CONTACT SHEET BUILDER FOR VISUAL VERIFICATION
# =============================================================================

def build_contact_sheets(material_names: list[str]) -> Tuple[str, str, str, str]:
    cols = 5
    rows = math.ceil(len(material_names) / cols)
    tile = 256
    pad = 12
    label_h = 26
    w = cols * (tile + pad) + pad
    h = rows * (tile + label_h + pad) + pad

    alb_sheet = Image.new("RGB", (w, h), (18, 22, 26))
    norm_sheet = Image.new("RGB", (w, h), (18, 22, 26))
    ad = ImageDraw.Draw(alb_sheet)
    nd = ImageDraw.Draw(norm_sheet)

    for idx, name in enumerate(material_names):
        r, c = divmod(idx, cols)
        x = pad + c * (tile + pad)
        y = pad + r * (tile + label_h + pad)

        a_img = Image.open(os.path.join(OUT_DIR, f"{name}_albedo.png")).resize((tile, tile), Image.Resampling.LANCZOS)
        n_img = Image.open(os.path.join(OUT_DIR, f"{name}_normal.png")).resize((tile, tile), Image.Resampling.LANCZOS)

        # Overlay emissive preview slightly on runic_weapon_steel albedo tile
        em_path = os.path.join(OUT_DIR, f"{name}_emissive.png")
        if os.path.exists(em_path):
            e_img = Image.open(em_path).resize((tile, tile), Image.Resampling.LANCZOS)
            a_arr = np.clip(np.asarray(a_img, dtype=np.float32) + np.asarray(e_img, dtype=np.float32) * 0.75, 0, 255)
            a_img = Image.fromarray(a_arr.astype(np.uint8), mode="RGB")

        alb_sheet.paste(a_img, (x, y))
        norm_sheet.paste(n_img, (x, y))
        ad.text((x + 6, y + tile + 5), name, fill=(224, 218, 200))
        nd.text((x + 6, y + tile + 5), f"{name}_normal", fill=(185, 205, 255))

    p_alb = os.path.join(OUT_DIR, "_contact_albedo.png")
    p_norm = os.path.join(OUT_DIR, "_contact_normals.png")
    alb_sheet.save(p_alb, optimize=True)
    norm_sheet.save(p_norm, optimize=True)

    # High-res 5-portrait face contact sheet + clean UV guide overlay copy
    face_names = [n for n in material_names if n.startswith("face_")]
    ftile = 384
    fw = len(face_names) * (ftile + pad) + pad
    fh = ftile + label_h + pad * 2
    f_sheet = Image.new("RGB", (fw, fh), (18, 22, 26))
    fg_sheet = Image.new("RGB", (fw, fh), (18, 22, 26))
    fd = ImageDraw.Draw(f_sheet)
    fgd = ImageDraw.Draw(fg_sheet)

    for idx, name in enumerate(face_names):
        x = pad + idx * (ftile + pad)
        y = pad
        f_img = Image.open(os.path.join(OUT_DIR, f"{name}_albedo.png")).resize((ftile, ftile), Image.Resampling.LANCZOS)
        f_sheet.paste(f_img, (x, y))
        fg_sheet.paste(f_img, (x, y))
        fd.text((x + 8, y + ftile + 6), name, fill=(232, 224, 206))
        fgd.text((x + 8, y + ftile + 6), f"{name} (UV guide)", fill=(160, 228, 216))

        # Overlay canonical UV feature boxes strictly on the guide sheet
        def uv_xy(u: float, v: float) -> Tuple[int, int]:
            return (int(x + u * ftile), int(y + (1.0 - v) * ftile))

        fgd.line([uv_xy(0.5, 0.0), uv_xy(0.5, 1.0)], fill=(120, 220, 210), width=1)
        for eu, ev in (FACE_UV_GUIDE["left_eye_center"], FACE_UV_GUIDE["right_eye_center"]):
            uh, vh = FACE_UV_GUIDE["eye_half_size"]
            fgd.rectangle([uv_xy(eu - uh, ev + vh), uv_xy(eu + uh, ev - vh)], outline=(255, 210, 90), width=1)
        nx, ny = uv_xy(*FACE_UV_GUIDE["nose_tip"])
        fgd.ellipse([nx - 4, ny - 4, nx + 4, ny + 4], outline=(255, 120, 120), width=1)
        fgd.line([uv_xy(FACE_UV_GUIDE["mouth_u"][0], FACE_UV_GUIDE["mouth_center"][1]), uv_xy(FACE_UV_GUIDE["mouth_u"][1], FACE_UV_GUIDE["mouth_center"][1])], fill=(120, 240, 140), width=1)

    p_faces = os.path.join(OUT_DIR, "_contact_faces.png")
    p_faces_uv = os.path.join(OUT_DIR, "_contact_faces_uv_guide.png")
    f_sheet.save(p_faces, optimize=True)
    fg_sheet.save(p_faces_uv, optimize=True)
    return p_alb, p_norm, p_faces, p_faces_uv


def main() -> None:
    t0 = time.time()
    os.makedirs(OUT_DIR, exist_ok=True)

    generators = [
        ("forged_iron", gen_forged_iron),
        ("oiled_brigandine", gen_oiled_brigandine),
        ("wolf_pelt", gen_wolf_pelt),
        ("wet_oilskin", gen_wet_oilskin),
        ("yann_oilskin", gen_yann_oilskin),
        ("skald_plum_gold", gen_skald_plum_gold),
        ("marsh_peat_linen", gen_marsh_peat_linen),
        ("carved_bone_antler", gen_carved_bone_antler),
        ("runic_weapon_steel", gen_runic_weapon_steel),
        ("weathered_wood", gen_weathered_wood),
        ("grizzled_skin_beard", gen_grizzled_skin_beard),
        ("hair_braid", gen_hair_braid),
        ("yann_silver_beard", gen_yann_silver_beard),
        # New V9 dedicated hero/NPC portrait, armor, garment & brooch sets
        ("face_garde", gen_face_garde),
        ("face_passeur", gen_face_passeur),
        ("face_barde", gen_face_barde),
        ("face_yann", gen_face_yann),
        ("face_katell", gen_face_katell),
        ("garde_brigandine", gen_garde_brigandine),
        ("yann_whipstitch_coat", gen_yann_whipstitch_coat),
        ("traveler_cloak_wool", gen_traveler_cloak_wool),
        ("celtic_bronze_ornate", gen_celtic_bronze_ornate),
    ]

    all_names = []
    total_files = 0
    for name, fn in generators:
        ts = time.time()
        files = fn()
        for suffix, path in files.items():
            with Image.open(path) as im:
                assert im.size == (SIZE, SIZE), f"{path} unexpected size {im.size}"
        all_names.append(name)
        total_files += len(files)
        print(f"  [OK] {name:22s} ({len(files)} maps) in {time.time() - ts:.2f}s -> {', '.join(sorted(files.keys()))}")

    p_alb, p_norm, p_faces, p_faces_uv = build_contact_sheets(all_names)
    print(f"\nGenerated {total_files} verified {SIZE}x{SIZE} PBR PNGs across {len(all_names)} stems in {OUT_DIR} in {time.time() - t0:.2f}s")
    print(f"Contact sheets: {p_alb} | {p_norm} | {p_faces} | {p_faces_uv}")


if __name__ == "__main__":
    main()
