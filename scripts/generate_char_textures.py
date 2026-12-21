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


def height_to_normal(height: np.ndarray, strength: float = 6.0) -> np.ndarray:
    """
    Converts a tileable float32 heightfield [0, 1] into an OpenGL/Blender/glTF
    tangent-space normal map (+X right, +Y up, +Z out) using wrapped Scharr derivatives.
    """
    h = height.astype(np.float32)
    tl = np.roll(np.roll(h, 1, axis=0), 1, axis=1)
    tc = np.roll(h, 1, axis=0)
    tr = np.roll(np.roll(h, 1, axis=0), -1, axis=1)
    ml = np.roll(h, 1, axis=1)
    mr = np.roll(h, -1, axis=1)
    bl = np.roll(np.roll(h, -1, axis=0), 1, axis=1)
    bc = np.roll(h, -1, axis=0)
    br = np.roll(np.roll(h, -1, axis=0), -1, axis=1)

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
            )
    hatch = np.asarray(overlay, dtype=np.float32) / 255.0
    if mask is not None:
        hatch = hatch * np.clip(mask, 0.0, 1.0)

    alb = np.asarray(albedo_img, dtype=np.float32)
    hgt = np.asarray(height_img, dtype=np.float32) / 255.0

    ink_rgb = np.array([15.0, 17.0, 20.0], dtype=np.float32)[None, None, :]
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
) -> dict:
    """Saves a complete PBR texture pack into OUT_DIR and returns paths."""
    alb_img = to_rgb_img(albedo)
    norm_arr = height_to_normal(height, strength=normal_strength)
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

    return save_material(name, alb_arr, h_arr, rough, normal_strength=7.5)


def gen_hair_braid() -> dict:
    # Dark chestnut braided hair strands (#523d28 -> #382819, zero neon/green!)
    return _gen_hair_texture("hair_braid", "#2d2014", "#523d28", "#785d40", braided=True, seed_base=11111)


def gen_yann_silver_beard() -> dict:
    # Grizzled storm-silver & iron-grey mariner beard/hair (#b4b9bc -> #6f767c)
    return _gen_hair_texture("yann_silver_beard", "#565d62", "#9aa1a6", "#cfd5d8", braided=False, seed_base=12121)


# =============================================================================
# CONTACT SHEET BUILDER FOR VISUAL VERIFICATION
# =============================================================================

def build_contact_sheets(material_names: list[str]) -> Tuple[str, str]:
    cols = 4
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
    return p_alb, p_norm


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
    ]

    all_names = []
    total_files = 0
    for name, fn in generators:
        ts = time.time()
        files = fn()
        all_names.append(name)
        total_files += len(files)
        print(f"  [OK] {name:20s} ({len(files)} maps) in {time.time() - ts:.2f}s -> {', '.join(sorted(files.keys()))}")

    p_alb, p_norm = build_contact_sheets(all_names)
    print(f"\nGenerated {total_files} 1024x1024 PBR PNGs in {OUT_DIR} in {time.time() - t0:.2f}s")
    print(f"Contact sheets: {p_alb} | {p_norm}")


if __name__ == "__main__":
    main()
