#!/usr/bin/env python3
"""
PENN-AR-BED : LE VOILE D'YS — V12 Blender 4.0 Enemy & Boss Pipeline
================================================================================
Builds three grim, stormy 14th-century medieval Breton dark fantasy creatures
(Franco-Belgian Bande Dessinée aesthetic: inked crosshatching, damp linen folds,
grave lichen, decayed bone fissures, wet kelp, crusted barnacles, verdigris
bronze Celtic frieze, rusted anchor iron), all facing `+Z` in glTF/Three.js
(`fwd = -1.0`, `-Y` in Blender => `+Z` after `export_yup=True`), grounded with
lowest hem/base >= 0.04m, `COLOR_0` cavity AO on every primitive, `image/webp`
textures only (`EXT_texture_webp`), zero unskinned vertices, and NLA animation
tracks:

  1. public/models/enemy_spectre_voile.glb  (height ~2.45m, budget <= 2.6 MB)
     Gaunt Breton barrow wraith with parted burial-shroud coat, layered jagged
     shoulder mantle & tattered sleeves, tight hollowed Gothic hood, sculpted
     skull + hinged jaw + slitted cyan eye-flames, exposed 3D ribcage & spine,
     5-fingered curved skeletal talons, and trailing shredded hem strips.
     Clips: Idle (3.6s), Windup (1.1s), Strike (0.8s), Hurt (0.65s),
            Stagger (1.4s), Death (1.3s).

  2. public/models/enemy_ombre_ys.glb  (height ~2.30m, budget <= 2.6 MB)
     Drowned abyssal revenant draped in heavy wet kelp ribbons & salt-crusted
     diagonal burial wraps, barnacled ribcage & pitted drowned skull with
     slitted sea-cyan eyes, wielding a sweeping curved spectral scythe with
     rusted anchor-iron tang and glowing crescent blade runes (`WeaponSocket` /
     `Hand_R`).
     Clips: Idle (3.6s), Windup (1.1s), Strike (0.85s), Hurt (0.65s),
            Stagger (1.4s), Death (1.3s).

  3. public/models/boss_sonneur_ys.glb  (height ~3.35m, budget <= 4.8 MB)
     Towering monastic bell-bearer titan (*Le Sonneur Englouti d'Ys*):
     barnacle-crusted wide-flared abbey cassock & tattered mantle + bell sleeves,
     bolted rusted iron pauldrons, vambraces & oak bell-ringer shoulder yoke,
     heavy rusted anchor chains across chest & waist, cavernous iron-barred
     lantern-skull hood, exposed thoracic furnace ribcage, and colossal cracked
     verdigris cathedral bronze bell with 3D-molded Celtic frieze bands, razor-
     thin glowing fracture seams, and articulated iron clapper (`BellPivot`,
     `BellClapper`).
     Phase-2 emissive materials (`P2Emissive` substring, initially `#4cf2df`):
       Boss_BellCage_P2Emissive, Boss_BellCracks_P2Emissive,
       Boss_FurnaceCore_P2Emissive, Boss_Eyes_P2Emissive
     Clips: Idle (4.0s), Windup (1.2s), Strike (0.95s), Hurt (0.7s),
            Stagger (1.5s), Death (1.4s), Phase2Roar (1.8s).

Isolated caches:
  Textures : /tmp/pab_enemies_pbr_tex/
  Previews : /tmp/pab_enemies_previews/
  Sheet    : /tmp/pab_enemies_preview.png

Usage:
  blender -b --python scripts/blender_build_enemies.py -- [--render-preview]
"""

import os
import sys
import math
import json
import struct
import argparse

try:
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter
except ImportError:
    if "/usr/lib/python3/dist-packages" not in sys.path:
        sys.path.append("/usr/lib/python3/dist-packages")
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter

import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "models")
TEX_DIR = "/tmp/pab_enemies_pbr_tex"
PREVIEW_DIR = "/tmp/pab_enemies_previews"
PREVIEW_OUT = "/tmp/pab_enemies_preview.png"

ALBEDO_SIZE = 1024
NORMAL_SIZE = 1024
ORM_SIZE = 512
EMISSIVE_SIZE = 512

# WebP quality tuned within ~74..82 for crisp painterly BD detail & lean GLBs
WEBP_QUALITY_SPECTRE = 80
WEBP_QUALITY_OMBRE = 80
WEBP_QUALITY_BOSS = 80

FPS = 30
GROUND_MIN_Y = 0.04


# =============================================================================
# DETERMINISTIC TILEABLE NOISE & PAINTERLY PBR TEXTURE SYNTHESIS
# =============================================================================
def _tileable_value_noise(size, grid, rng):
    vals = rng.random((grid, grid), dtype=np.float32)
    ys = (np.arange(size, dtype=np.float32) / size) * grid
    xs = (np.arange(size, dtype=np.float32) / size) * grid
    y0 = np.floor(ys).astype(np.int32) % grid
    x0 = np.floor(xs).astype(np.int32) % grid
    y1 = (y0 + 1) % grid
    x1 = (x0 + 1) % grid
    fy = 0.5 - 0.5 * np.cos((ys - np.floor(ys)) * math.pi)
    fx = 0.5 - 0.5 * np.cos((xs - np.floor(xs)) * math.pi)
    v00 = vals[np.ix_(y0, x0)]
    v10 = vals[np.ix_(y0, x1)]
    v01 = vals[np.ix_(y1, x0)]
    v11 = vals[np.ix_(y1, x1)]
    top = v00 * (1.0 - fx[None, :]) + v10 * fx[None, :]
    bot = v01 * (1.0 - fx[None, :]) + v11 * fx[None, :]
    return top * (1.0 - fy[:, None]) + bot * fy[:, None]


def _fbm(size, base_grid, octaves, seed, persistence=0.54):
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    g = base_grid
    for _ in range(octaves):
        if g > size // 2:
            break
        acc += _tileable_value_noise(size, g, rng) * amp
        norm += amp
        amp *= persistence
        g *= 2
    return np.clip(acc / max(norm, 1e-6), 0.0, 1.0)


def _height_to_normal(h, strength=3.2):
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(h, 1, axis=0) - np.roll(h, -1, axis=0)) * 0.5 * strength
    nz = np.ones_like(h)
    nx, ny = -dx, dy
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5], axis=-1)
    return np.clip(rgb * 255.0, 0, 255).astype(np.uint8)


def _crosshatch(size, freq1=26, freq2=38, seed=7):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    wob = (_fbm(size, 6, 3, seed) - 0.5) * 0.055
    p1 = np.abs(np.sin((xx * freq1 + yy * freq1 * 0.85 + wob) * math.pi))
    p2 = np.abs(np.sin((xx * freq2 * 0.8 - yy * freq2 + wob) * math.pi))
    l1 = np.clip((p1 - 0.05) / 0.12, 0.0, 1.0)
    l2 = np.clip((p2 - 0.04) / 0.11, 0.0, 1.0)
    return np.minimum(l1, 0.30 + 0.70 * l2)


def _lerp_rgb(c0, c1, t):
    tt = np.clip(t, 0.0, 1.0)[..., None]
    return np.asarray(c0, dtype=np.float32) * (1.0 - tt) + np.asarray(c1, dtype=np.float32) * tt


def _save_set(tex_map, prefix, albedo, height, roughness, metallic=None, normal_strength=3.6, emissive=None):
    os.makedirs(TEX_DIR, exist_ok=True)
    pa = os.path.join(TEX_DIR, f"{prefix}_albedo.png")
    Image.fromarray(np.clip(albedo * 255.0, 0, 255).astype(np.uint8), mode="RGB").save(pa, optimize=True)
    tex_map[f"{prefix}_albedo"] = pa

    pn = os.path.join(TEX_DIR, f"{prefix}_normal.png")
    Image.fromarray(_height_to_normal(height, strength=normal_strength), mode="RGB").save(pn, optimize=True)
    tex_map[f"{prefix}_normal"] = pn

    pr = os.path.join(TEX_DIR, f"{prefix}_roughness.png")
    Image.fromarray(np.clip(roughness * 255.0, 0, 255).astype(np.uint8), mode="L").resize(
        (ORM_SIZE, ORM_SIZE), Image.Resampling.LANCZOS
    ).save(pr, optimize=True)
    tex_map[f"{prefix}_roughness"] = pr

    if metallic is not None:
        pm = os.path.join(TEX_DIR, f"{prefix}_metallic.png")
        Image.fromarray(np.clip(metallic * 255.0, 0, 255).astype(np.uint8), mode="L").resize(
            (ORM_SIZE, ORM_SIZE), Image.Resampling.LANCZOS
        ).save(pm, optimize=True)
        tex_map[f"{prefix}_metallic"] = pm

    if emissive is not None:
        pe = os.path.join(TEX_DIR, f"{prefix}_emissive.png")
        Image.fromarray(np.clip(emissive * 255.0, 0, 255).astype(np.uint8), mode="RGB").resize(
            (EMISSIVE_SIZE, EMISSIVE_SIZE), Image.Resampling.LANCZOS
        ).save(pe, optimize=True)
        tex_map[f"{prefix}_emissive"] = pe


def _ridged_cracks(size, base_grid, seed, sharpness=0.055):
    wx = (_fbm(size, base_grid, 3, seed + 11) - 0.5) * 0.11
    wy = (_fbm(size, base_grid, 3, seed + 29) - 0.5) * 0.11
    n = _fbm(size, base_grid, 5, seed)
    yy, xx = np.mgrid[0:size, 0:size]
    iy = np.mod((yy + wy * size).astype(np.int32), size)
    ix = np.mod((xx + wx * size).astype(np.int32), size)
    w = np.abs(n[iy, ix] - 0.5) * 2.0
    return np.clip(1.0 - w / sharpness, 0.0, 1.0) ** 1.65


def _add_barnacles(h, col, rough, mask_prob, seed):
    size = h.shape[0]
    rng = np.random.default_rng(seed)
    n_b = int(size * size * 0.00022 * mask_prob)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    for _ in range(max(14, n_b)):
        cx = rng.uniform(0, size)
        cy = rng.uniform(0, size)
        rad = rng.uniform(4.5, 14.0)
        dy = np.minimum(np.abs(yy - cy), size - np.abs(yy - cy))
        dx = np.minimum(np.abs(xx - cx), size - np.abs(xx - cx))
        d = np.sqrt(dx * dx + dy * dy) / rad
        ring = np.clip(1.0 - np.abs(d - 0.62) / 0.36, 0.0, 1.0)
        hole = np.clip(1.0 - d / 0.42, 0.0, 1.0)
        h = np.clip(h + (ring * 0.92 - hole * 0.55) * 0.32, 0.0, 1.0)
        col = _lerp_rgb(col, (0.48, 0.49, 0.45), ring * 0.72)
        col = _lerp_rgb(col, (0.08, 0.10, 0.10), hole * 0.88)
        rough = np.clip(rough + ring * 0.25, 0.05, 1.0)
    return h, col, rough


def generate_enemy_textures():
    """Generates rich painterly Franco-Belgian BD PBR maps in /tmp/pab_enemies_pbr_tex/."""
    os.makedirs(TEX_DIR, exist_ok=True)
    tex_map = {}
    S = ALBEDO_SIZE
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    weave = 0.5 + 0.25 * np.sin(xx * S * 0.48 * math.pi) + 0.25 * np.sin(yy * S * 0.48 * math.pi)
    hatch = _crosshatch(S, 28, 40, 104)

    # 1. Spectre damp burial shroud (cool ash-slate linen, deep damp folds, lichen & BD ink)
    n1 = _fbm(S, 5, 6, 101)
    n2 = _fbm(S, 14, 5, 102)
    streaks = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 14.0 + n1 * 4.2)
    col = _lerp_rgb((0.068, 0.085, 0.098), (0.215, 0.242, 0.248), n1 * 0.60 + streaks * 0.26 + n2 * 0.14)
    lichen = np.clip((_fbm(S, 10, 4, 105) - 0.58) / 0.16, 0.0, 1.0)
    col = _lerp_rgb(col, (0.22, 0.28, 0.18), lichen * 0.68)
    ink_m = np.clip((0.54 - n1 * 0.7 - streaks * 0.3) / 0.28, 0.0, 1.0) * (1.0 - hatch)
    col *= (1.0 - ink_m[..., None] * 0.55)
    hem_damp = np.clip((0.30 - yy) / 0.30, 0.0, 1.0)
    col *= (1.0 - hem_damp[..., None] * 0.36)
    h = np.clip(0.45 + 0.28 * (n1 - 0.5) + 0.18 * (weave - 0.5) + 0.20 * (n2 - 0.5) + 0.14 * streaks * 0.5, 0.0, 1.0)
    rough = np.clip(0.86 - 0.16 * hem_damp + 0.10 * (n2 - 0.5), 0.52, 0.98)
    _save_set(tex_map, "barrow_shroud", col, h, rough, normal_strength=4.2)

    # 2. Spectre inner dark slate-umber tattered lining (avoids stark warm-brown square contrast)
    ln = _fbm(S, 6, 5, 111)
    lf = _fbm(S, 18, 4, 112)
    lcol = _lerp_rgb((0.062, 0.064, 0.068), (0.145, 0.140, 0.128), ln * 0.62 + lf * 0.38)
    lcol *= (1.0 - np.clip((0.50 - ln) / 0.25, 0.0, 1.0)[..., None] * (1.0 - _crosshatch(S, 30, 42, 113))[..., None] * 0.50)
    lh = np.clip(0.50 + 0.34 * (ln - 0.5) + 0.22 * (lf - 0.5) + 0.12 * (weave - 0.5), 0.0, 1.0)
    lrough = np.clip(0.90 + 0.08 * (lf - 0.5), 0.72, 0.99)
    _save_set(tex_map, "barrow_lining", lcol, lh, lrough, normal_strength=3.6)

    # 3. Decayed ossuary bone (Spectre & Boss)
    bn = _fbm(S, 7, 6, 121)
    cr = _ridged_cracks(S, 6, 122, sharpness=0.062)
    bcol = _lerp_rgb((0.26, 0.23, 0.185), (0.60, 0.555, 0.465), bn * 0.72 + _fbm(S, 18, 4, 123) * 0.28)
    bcol = _lerp_rgb(bcol, (0.06, 0.055, 0.05), cr * 0.90)
    bcol *= (1.0 - np.clip((0.46 - bn) / 0.26, 0.0, 1.0)[..., None] * (1.0 - hatch)[..., None] * 0.42)
    bh = np.clip(0.58 + 0.28 * (bn - 0.5) - 0.48 * cr, 0.0, 1.0)
    brough = np.clip(0.74 + 0.16 * (1.0 - bn) + 0.10 * cr, 0.44, 0.96)
    _save_set(tex_map, "decayed_bone", bcol, bh, brough, normal_strength=4.2)

    # 4. Drowned barnacled bone (Ombre)
    dn = _fbm(S, 8, 6, 131)
    dcr = _ridged_cracks(S, 7, 132, sharpness=0.068)
    dcol = _lerp_rgb((0.18, 0.24, 0.23), (0.46, 0.52, 0.49), dn)
    dcol = _lerp_rgb(dcol, (0.05, 0.08, 0.08), dcr * 0.88)
    dh = np.clip(0.55 + 0.26 * (dn - 0.5) - 0.44 * dcr, 0.0, 1.0)
    drough = np.clip(0.58 + 0.18 * (1.0 - dn), 0.30, 0.88)
    dh, dcol, drough = _add_barnacles(dh, dcol, drough, mask_prob=1.0, seed=133)
    _save_set(tex_map, "drowned_bone", dcol, dh, drough, normal_strength=4.6)

    # 5. Ombre storm-soaked indigo-slate burial wraps
    on1 = _fbm(S, 5, 6, 141)
    on2 = _fbm(S, 14, 5, 142)
    ocol = _lerp_rgb((0.068, 0.098, 0.128), (0.19, 0.252, 0.285), on1)
    salt = np.clip((_fbm(S, 12, 4, 143) - 0.60) / 0.18, 0.0, 1.0)
    ocol = _lerp_rgb(ocol, (0.42, 0.47, 0.46), salt * 0.62)
    oinv = np.clip((0.52 - on1) / 0.26, 0.0, 1.0) * (1.0 - _crosshatch(S, 26, 38, 144))
    ocol *= (1.0 - oinv[..., None] * 0.52)
    oh = np.clip(0.50 + 0.32 * (on1 - 0.5) + 0.16 * (weave - 0.5) + 0.14 * salt, 0.0, 1.0)
    orough = np.clip(0.56 - 0.22 * (1.0 - salt) + 0.22 * (on2 - 0.5), 0.24, 0.88)
    _save_set(tex_map, "drowned_shroud", ocol, oh, orough, normal_strength=4.0)

    # 6. Ombre slick wet abyssal kelp ribbons
    kn1 = _fbm(S, 6, 6, 151)
    vein = np.abs(np.sin((xx * 9.0 + kn1 * 1.4) * math.pi)) ** 0.45
    rib = np.clip(np.sin((yy * 18.0 + kn1 * 2.5) * math.pi) * 0.5 + 0.5, 0.0, 1.0)
    kcol = _lerp_rgb((0.048, 0.112, 0.088), (0.185, 0.295, 0.215), kn1 * 0.50 + vein * 0.50)
    kcol = _lerp_rgb(kcol, (0.30, 0.38, 0.30), np.clip((kn1 - 0.64) / 0.20, 0.0, 1.0) * 0.58)
    kh = np.clip(0.45 + 0.34 * vein + 0.16 * rib + 0.14 * (kn1 - 0.5), 0.0, 1.0)
    krough = np.clip(0.20 + 0.18 * (1.0 - vein) + 0.08 * kn1, 0.14, 0.44)
    _save_set(tex_map, "wet_kelp", kcol, kh, krough, normal_strength=4.4)

    # 7. Rusted anchor iron
    rn1 = _fbm(S, 7, 6, 161)
    rn2 = _fbm(S, 16, 5, 162)
    rust_m = np.clip((rn1 * 0.66 + rn2 * 0.34 - 0.48) / 0.26, 0.0, 1.0)
    icol = _lerp_rgb((0.115, 0.130, 0.145), (0.225, 0.242, 0.258), rn2)
    icol = _lerp_rgb(icol, (0.23, 0.125, 0.075), rust_m * 0.80)
    icol = _lerp_rgb(icol, (0.31, 0.165, 0.090), np.clip((rust_m - 0.60) / 0.32, 0.0, 1.0) * 0.48)
    ih = np.clip(0.55 + 0.28 * (rn2 - 0.5) - 0.24 * rust_m, 0.0, 1.0)
    irough = np.clip(0.32 + 0.50 * rust_m + 0.08 * (rn2 - 0.5), 0.22, 0.94)
    imet = np.clip(0.94 - 0.66 * rust_m, 0.18, 0.97)
    _save_set(tex_map, "anchor_iron", icol, ih, irough, metallic=imet, normal_strength=4.2)

    # 8. Ombre spectral scythe blade + crisp vertical crescent Breton runes
    sn = _fbm(S, 9, 5, 171)
    scol = _lerp_rgb((0.088, 0.112, 0.135), (0.27, 0.33, 0.36), sn)
    edge_bevel = np.clip(1.0 - np.abs(xx - 0.50) / 0.22, 0.0, 1.0)
    scol = _lerp_rgb(scol, (0.42, 0.52, 0.55), edge_bevel * 0.55)
    rune_img = Image.new("L", (EMISSIVE_SIZE, EMISSIVE_SIZE), 0)
    dr = ImageDraw.Draw(rune_img)
    for ry in range(28, EMISSIVE_SIZE - 28, 44):
        xc = int(EMISSIVE_SIZE * (0.50 + 0.06 * math.sin(ry * 0.03)))
        dr.line((xc - 28, ry, xc + 28, ry), fill=240, width=4)
        dr.line((xc - 22, ry, xc - 4, ry + 18), fill=220, width=3)
        dr.line((xc + 4, ry, xc + 22, ry - 15), fill=200, width=3)
        dr.ellipse((xc - 7, ry - 7, xc + 7, ry + 7), outline=250, width=2)
    rune_blur = np.asarray(rune_img.filter(ImageFilter.GaussianBlur(radius=4.0)), dtype=np.float32) / 255.0
    rune_core = np.asarray(rune_img.filter(ImageFilter.GaussianBlur(radius=0.8)), dtype=np.float32) / 255.0
    rm = np.clip(rune_core + rune_blur * 0.52, 0.0, 1.0)
    rune_rgb = _lerp_rgb((0.0, 0.0, 0.0), (0.298, 0.949, 0.875), rm)
    rune_rgb = _lerp_rgb(rune_rgb, (0.78, 1.0, 0.96), rune_core * 0.58)
    rm_s = np.asarray(Image.fromarray((rm * 255).astype(np.uint8)).resize((S, S)), dtype=np.float32) / 255.0
    sh = np.clip(0.54 + 0.22 * (sn - 0.5) - 0.16 * rm_s, 0.0, 1.0)
    srough = np.clip(0.28 + 0.24 * (1.0 - edge_bevel) + 0.10 * (sn - 0.5), 0.16, 0.68)
    smet = np.clip(0.92 - 0.12 * (1.0 - edge_bevel), 0.72, 0.96)
    _save_set(tex_map, "scythe_blade", scol, sh, srough, metallic=smet, normal_strength=3.0, emissive=rune_rgb)

    # 9. Boss drenched barnacled monastic abbey cassock
    mn1 = _fbm(S, 5, 6, 181)
    mn2 = _fbm(S, 15, 5, 182)
    mfolds = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 12.0 + mn1 * 2.2)
    mcol = _lerp_rgb((0.064, 0.058, 0.052), (0.175, 0.152, 0.126), mn1 * 0.58 + mfolds * 0.42)
    mink = np.clip((0.54 - mfolds * 0.7 - mn1 * 0.3) / 0.24, 0.0, 1.0) * (1.0 - _crosshatch(S, 28, 38, 183))
    mcol *= (1.0 - mink[..., None] * 0.56)
    hem_salt = np.clip((0.36 - yy) / 0.36, 0.0, 1.0) * np.clip((mn2 - 0.34) / 0.30, 0.0, 1.0)
    mcol = _lerp_rgb(mcol, (0.36, 0.40, 0.38), hem_salt * 0.56)
    mh = np.clip(0.45 + 0.30 * mfolds + 0.22 * (mn1 - 0.5) + 0.14 * (weave - 0.5), 0.0, 1.0)
    mrough = np.clip(0.84 - 0.22 * np.clip((0.36 - yy) / 0.36, 0.0, 1.0) + 0.12 * (mn2 - 0.5), 0.42, 0.96)
    mh, mcol, mrough = _add_barnacles(mh, mcol, mrough, mask_prob=0.62, seed=184)
    _save_set(tex_map, "monk_cassock", mcol, mh, mrough, normal_strength=4.2)

    # 10. Boss tattered abbey mantle & hood (dark indigo-umber damp heavy wool)
    tn1 = _fbm(S, 6, 6, 191)
    tcol = _lerp_rgb((0.075, 0.084, 0.104), (0.205, 0.192, 0.172), tn1)
    tcol = _lerp_rgb(tcol, (0.19, 0.27, 0.23), np.clip((_fbm(S, 10, 4, 192) - 0.56) / 0.22, 0.0, 1.0) * 0.54)
    tink = np.clip((0.50 - tn1) / 0.25, 0.0, 1.0) * (1.0 - _crosshatch(S, 28, 40, 193))
    tcol *= (1.0 - tink[..., None] * 0.52)
    th = np.clip(0.50 + 0.30 * (tn1 - 0.5) + 0.18 * (weave - 0.5), 0.0, 1.0)
    trough = np.clip(0.82 - 0.16 * np.clip((0.32 - yy) / 0.32, 0.0, 1.0), 0.48, 0.96)
    _save_set(tex_map, "monk_mantle", tcol, th, trough, normal_strength=3.8)

    # 11. Boss colossal verdigris bronze cathedral bell with crisp Celtic frieze bands!
    bn1 = _fbm(S, 7, 6, 201)
    bn2 = _fbm(S, 18, 5, 202)
    verd = np.clip((bn1 * 0.68 + np.clip((yy - 0.54) * 0.75, 0.0, 0.42) - 0.40) / 0.24, 0.0, 1.0)
    frieze_mask = np.zeros((S, S), dtype=np.float32)
    for vc, bh_f, n_knots in ((0.22, 0.070, 12), (0.72, 0.064, 10)):
        in_band = np.clip(1.0 - np.abs(yy - vc) / bh_f, 0.0, 1.0)
        border = (np.abs(np.abs(yy - vc) - bh_f * 0.86) < 0.011).astype(np.float32)
        u_ph = xx * n_knots * 2.0 * math.pi
        dy_n = (yy - vc) / bh_f
        braid1 = np.clip(1.0 - np.abs(dy_n - 0.42 * np.sin(u_ph)) / 0.18, 0.0, 1.0)
        braid2 = np.clip(1.0 - np.abs(dy_n + 0.42 * np.sin(u_ph)) / 0.18, 0.0, 1.0)
        boss_dot = np.clip(1.0 - np.sqrt((np.mod(xx * n_knots, 1.0) - 0.5) ** 2 * 4.0 + dy_n ** 2) / 0.28, 0.0, 1.0)
        carve = np.maximum(border, np.maximum(np.maximum(braid1, braid2) * (in_band > 0.08), boss_dot * (in_band > 0.15)))
        frieze_mask = np.maximum(frieze_mask, carve)

    cracks_b = _ridged_cracks(S, 5, 203, sharpness=0.044)
    b_col = _lerp_rgb((0.24, 0.19, 0.115), (0.52, 0.41, 0.23), bn2 * 0.62 + frieze_mask * 0.38)
    b_col = _lerp_rgb(b_col, (0.145, 0.32, 0.275), verd * 0.84 * (1.0 - frieze_mask * 0.65))
    b_col = _lerp_rgb(b_col, (0.25, 0.46, 0.39), np.clip((verd - 0.62) / 0.28, 0.0, 1.0) * 0.55)
    b_col = _lerp_rgb(b_col, (0.04, 0.06, 0.06), cracks_b * 0.90)
    b_h = np.clip(0.42 + 0.20 * (bn2 - 0.5) + 0.42 * frieze_mask - 0.38 * cracks_b, 0.0, 1.0)
    b_rough = np.clip(0.28 + 0.48 * verd * (1.0 - frieze_mask * 0.55) + 0.14 * cracks_b, 0.18, 0.88)
    b_met = np.clip(0.95 - 0.64 * verd * (1.0 - frieze_mask * 0.48) - 0.42 * cracks_b, 0.20, 0.97)
    _save_set(tex_map, "celtic_verdigris_bell", b_col, b_h, b_rough, metallic=b_met, normal_strength=5.2)

    # 12. Boss salt-bleached blackened oak bell-ringer yoke timber
    wn1 = _fbm(S, 6, 5, 211)
    grain = 0.5 + 0.5 * np.sin((yy * 32.0 + wn1 * 4.0) * math.pi)
    wcol = _lerp_rgb((0.075, 0.062, 0.050), (0.215, 0.175, 0.135), grain * 0.55 + wn1 * 0.45)
    wcol *= (1.0 - np.clip((0.46 - grain) / 0.28, 0.0, 1.0)[..., None] * 0.42)
    wh = np.clip(0.50 + 0.34 * (grain - 0.5) + 0.18 * (wn1 - 0.5), 0.0, 1.0)
    wrough = np.clip(0.76 + 0.18 * (1.0 - grain), 0.50, 0.96)
    _save_set(tex_map, "yoke_timber", wcol, wh, wrough, normal_strength=4.2)

    # 13. Cyan veined fissure emissive map (512x512)
    ES = EMISSIVE_SIZE
    ef = _fbm(ES, 5, 5, 221)
    ec = _ridged_cracks(ES, 6, 222, sharpness=0.14)
    eglow = np.clip(0.36 + 0.46 * ef + 0.55 * ec, 0.0, 1.0)
    e_rgb = _lerp_rgb((0.06, 0.44, 0.44), (0.298, 0.949, 0.875), eglow)
    e_rgb = _lerp_rgb(e_rgb, (0.80, 1.0, 0.96), np.clip((ec - 0.42) / 0.42, 0.0, 1.0) * 0.72)
    pe = os.path.join(TEX_DIR, "cyan_fissure_emissive.png")
    Image.fromarray(np.clip(e_rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB").save(pe, optimize=True)
    tex_map["cyan_fissure_emissive"] = pe

    print(f"[TEXTURES] Generated {len(tex_map)} painterly PBR maps in {TEX_DIR}")
    return tex_map


# =============================================================================
# BLENDER 4.0 MATERIAL NODE GRAPH (NON-COLOR LINEAR, SRGB ALBEDO/EMISSIVE)
# =============================================================================
def _find_mix_rgba_socket(mix_node, name):
    for inp in mix_node.inputs:
        if inp.name == name and inp.type == "RGBA":
            return inp
    raise RuntimeError(f"Missing RGBA input '{name}'")


def _find_mix_rgba_out(mix_node):
    for out in mix_node.outputs:
        if out.type == "RGBA":
            return out
    return mix_node.outputs[2]


def _load_image_cached(path, colorspace="sRGB"):
    if not path or not os.path.exists(path):
        return None
    name = os.path.basename(path)
    img = bpy.data.images.get(name)
    if img is None:
        img = bpy.data.images.load(path, check_existing=True)
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        img.colorspace_settings.name = "Non-Color" if colorspace != "sRGB" else "sRGB"
    try:
        img.pack()
    except Exception:
        pass
    return img


def make_pbr_mat(
    name, tex_map, prefix=None,
    fallback_color=(0.25, 0.24, 0.22, 1.0),
    tint_color=None, tint_fac=0.0,
    metallic_val=0.0, roughness_val=0.82,
    normal_strength=1.0,
    uv_scale=(1.0, 1.0), uv_offset=(0.0, 0.0),
    double_sided=False, use_vcol_ao=True,
    emissive_color=None, emissive_strength=0.0, emissive_tex_key=None,
):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (640, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (260, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    uv_node = nodes.new("ShaderNodeTexCoord")
    uv_node.location = (-860, 0)
    mapping = nodes.new("ShaderNodeMapping")
    mapping.location = (-660, 0)
    mapping.inputs["Location"].default_value = (uv_offset[0], uv_offset[1], 0.0)
    mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    links.new(uv_node.outputs["UV"], mapping.inputs["Vector"])

    albedo_img = _load_image_cached(tex_map.get(f"{prefix}_albedo"), "sRGB") if prefix else None
    if albedo_img is not None:
        ta = nodes.new("ShaderNodeTexImage")
        ta.image = albedo_img
        ta.location = (-400, 260)
        links.new(mapping.outputs["Vector"], ta.inputs["Vector"])
        col_out = ta.outputs["Color"]
        if tint_color is not None and tint_fac > 0.0:
            mt = nodes.new("ShaderNodeMix")
            mt.data_type = "RGBA"
            mt.blend_type = "MULTIPLY"
            mt.location = (-160, 260)
            mt.inputs["Factor"].default_value = tint_fac
            _find_mix_rgba_socket(mt, "B").default_value = (*tint_color, 1.0)
            links.new(col_out, _find_mix_rgba_socket(mt, "A"))
            col_out = _find_mix_rgba_out(mt)
    else:
        rgb = nodes.new("ShaderNodeRGB")
        rgb.outputs[0].default_value = fallback_color
        rgb.location = (-240, 260)
        col_out = rgb.outputs[0]

    if use_vcol_ao:
        vc = nodes.new("ShaderNodeVertexColor")
        vc.layer_name = "Color"
        vc.location = (-160, 470)
        ma = nodes.new("ShaderNodeMix")
        ma.data_type = "RGBA"
        ma.blend_type = "MULTIPLY"
        ma.location = (60, 290)
        ma.inputs["Factor"].default_value = 1.0
        links.new(col_out, _find_mix_rgba_socket(ma, "A"))
        links.new(vc.outputs["Color"], _find_mix_rgba_socket(ma, "B"))
        links.new(_find_mix_rgba_out(ma), bsdf.inputs["Base Color"])
    else:
        links.new(col_out, bsdf.inputs["Base Color"])

    r_img = _load_image_cached(tex_map.get(f"{prefix}_roughness"), "Non-Color") if prefix else None
    if r_img is not None and roughness_val < 0.0:
        tr = nodes.new("ShaderNodeTexImage")
        tr.image = r_img
        tr.location = (-400, -20)
        links.new(mapping.outputs["Vector"], tr.inputs["Vector"])
        links.new(tr.outputs["Color"], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = max(0.05, roughness_val)

    m_img = _load_image_cached(tex_map.get(f"{prefix}_metallic"), "Non-Color") if prefix else None
    if m_img is not None and metallic_val < 0.0:
        tm = nodes.new("ShaderNodeTexImage")
        tm.image = m_img
        tm.location = (-400, -270)
        links.new(mapping.outputs["Vector"], tm.inputs["Vector"])
        links.new(tm.outputs["Color"], bsdf.inputs["Metallic"])
    else:
        bsdf.inputs["Metallic"].default_value = max(0.0, metallic_val)

    n_img = _load_image_cached(tex_map.get(f"{prefix}_normal"), "Non-Color") if prefix else None
    if n_img is not None:
        tn = nodes.new("ShaderNodeTexImage")
        tn.image = n_img
        tn.location = (-400, -520)
        links.new(mapping.outputs["Vector"], tn.inputs["Vector"])
        nm = nodes.new("ShaderNodeNormalMap")
        nm.location = (-70, -500)
        nm.inputs["Strength"].default_value = normal_strength
        links.new(tn.outputs["Color"], nm.inputs["Color"])
        links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    em_sock = bsdf.inputs.get("Emission Color") or bsdf.inputs.get("Emission")
    em_str = bsdf.inputs.get("Emission Strength")
    e_img = _load_image_cached(tex_map.get(emissive_tex_key), "sRGB") if emissive_tex_key else None
    if em_sock is not None and (e_img is not None or (emissive_color is not None and emissive_strength > 0.0)):
        if e_img is not None:
            te = nodes.new("ShaderNodeTexImage")
            te.image = e_img
            te.location = (-160, -280)
            links.new(mapping.outputs["Vector"], te.inputs["Vector"])
            links.new(te.outputs["Color"], em_sock)
        else:
            em_sock.default_value = (*emissive_color, 1.0)
        if em_str is not None:
            em_str.default_value = emissive_strength if emissive_strength > 0.0 else 2.2

    return mat


def make_emissive_mat(name, tex_map=None, tex_key=None, color_lin=(0.072, 0.888, 0.740), strength=2.4, double_sided=True):
    return make_pbr_mat(
        name,
        tex_map or {},
        prefix=None,
        fallback_color=(*color_lin, 1.0),
        metallic_val=0.0,
        roughness_val=0.22,
        double_sided=double_sided,
        use_vcol_ao=False,
        emissive_color=color_lin,
        emissive_strength=strength,
        emissive_tex_key=tex_key,
    )


# sRGB #4cf2df -> linear RGB
CYAN_LIN = (0.072, 0.888, 0.740)


# =============================================================================
# GEOMETRY, UV, CAVITY AO & SKINNING UTILITIES
# =============================================================================
def _catmull_rom(ctrl_pts, n_samples=12):
    pts = [Vector(p) for p in ctrl_pts]
    if len(pts) < 2:
        return pts
    ext = [pts[0] + (pts[0] - pts[1])] + pts + [pts[-1] + (pts[-1] - pts[-2])]
    out = []
    segs = len(pts) - 1
    for i in range(n_samples):
        u = i / max(1, n_samples - 1) * segs
        idx = min(segs - 1, int(u))
        t = u - idx
        p0, p1, p2, p3 = ext[idx], ext[idx + 1], ext[idx + 2], ext[idx + 3]
        t2, t3 = t * t, t * t * t
        out.append(0.5 * (
            2.0 * p1
            + (-p0 + p2) * t
            + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
            + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
        ))
    return out


def _add_tube(bm, points, radii, n_seg=8, oval_b=1.0, mat_index=0, cap_start=True, cap_end=True, uv_layer=None, uv_v_scale=1.0, uv_u_scale=1.0, closed=False):
    n_pts = len(points)
    if n_pts < 2:
        return
    t0 = (points[1] - points[0]).normalized()
    ref = Vector((0, 0, 1)) if abs(t0.z) < 0.90 else Vector((1, 0, 0))
    n_vec = (ref - t0 * ref.dot(t0)).normalized()
    rings = []
    for i, pt in enumerate(points):
        p_prev = points[(i - 1) % n_pts] if closed else points[max(0, i - 1)]
        p_next = points[(i + 1) % n_pts] if closed else points[min(n_pts - 1, i + 1)]
        tang = (p_next - p_prev)
        tang = t0 if tang.length < 1e-6 else tang.normalized()
        n_vec = n_vec - tang * n_vec.dot(tang)
        if n_vec.length < 1e-6:
            ref = Vector((0, 0, 1)) if abs(tang.z) < 0.90 else Vector((1, 0, 0))
            n_vec = (ref - tang * ref.dot(tang)).normalized()
        else:
            n_vec.normalize()
        b_vec = tang.cross(n_vec).normalized()
        r = radii[i]
        ring = [
            bm.verts.new(
                pt
                + n_vec * (math.cos(k / n_seg * 2.0 * math.pi) * r)
                + b_vec * (math.sin(k / n_seg * 2.0 * math.pi) * r * oval_b)
            )
            for k in range(n_seg)
        ]
        rings.append(ring)

    seg_count = n_pts if closed else (n_pts - 1)
    for i in range(seg_count):
        inext = (i + 1) % n_pts
        v0 = (i / max(1, seg_count)) * uv_v_scale
        v1 = ((i + 1) / max(1, seg_count)) * uv_v_scale
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            try:
                f = bm.faces.new((rings[i][k], rings[i][kn], rings[inext][kn], rings[inext][k]))
                f.material_index = mat_index
                f.smooth = True
                if uv_layer is not None:
                    f.loops[0][uv_layer].uv = (k / n_seg * uv_u_scale, v0)
                    f.loops[1][uv_layer].uv = ((k + 1) / n_seg * uv_u_scale, v0)
                    f.loops[2][uv_layer].uv = ((k + 1) / n_seg * uv_u_scale, v1)
                    f.loops[3][uv_layer].uv = (k / n_seg * uv_u_scale, v1)
            except ValueError:
                pass
    if not closed and cap_start:
        c = bm.verts.new(points[0])
        for k in range(n_seg):
            try:
                f = bm.faces.new((rings[0][(k + 1) % n_seg], rings[0][k], c))
                f.material_index = mat_index
                f.smooth = True
                if uv_layer is not None:
                    for lp in f.loops:
                        lp[uv_layer].uv = (0.5, 0.05)
            except ValueError:
                pass
    if not closed and cap_end:
        c = bm.verts.new(points[-1])
        for k in range(n_seg):
            try:
                f = bm.faces.new((rings[-1][k], rings[-1][(k + 1) % n_seg], c))
                f.material_index = mat_index
                f.smooth = True
                if uv_layer is not None:
                    for lp in f.loops:
                        lp[uv_layer].uv = (0.5, 0.95)
            except ValueError:
                pass


def _add_ribbon(bm, uv_layer, center_pts, widths, twist_fn=None, mat_index=0, seed=0.0, jag_tip=True, uv_v_scale=1.2, uv_u_scale=1.0, ref_normal=None):
    n = len(center_pts)
    if n < 2:
        return
    rows = []
    for i, pt in enumerate(center_pts):
        tv = i / max(1, n - 1)
        tang = (center_pts[min(n - 1, i + 1)] - center_pts[max(0, i - 1)]).normalized()
        if ref_normal is not None:
            side = ref_normal.cross(tang)
        else:
            ref = Vector((1, 0, 0)) if abs(tang.x) < 0.85 else Vector((0, 1, 0))
            side = tang.cross(ref)
        side = Vector((1, 0, 0)) if side.length < 1e-5 else side.normalized()
        norm = side.cross(tang).normalized()
        tw = twist_fn(tv) if twist_fn else (0.38 * math.sin(tv * 4.0 + seed))
        cs, sn = math.cos(tw), math.sin(tw)
        side_r = side * cs + norm * sn
        norm_r = -side * sn + norm * cs
        w = widths[i]
        camber = w * 0.18 * math.sin(tv * math.pi * 1.4 + seed)
        p_l = pt - side_r * (w * 0.5) + norm_r * camber
        p_m = pt - norm_r * (camber * 0.35)
        p_r = pt + side_r * (w * 0.5) + norm_r * camber
        if jag_tip and i == n - 1:
            p_m = p_m + tang * (w * 0.55)
        rows.append((bm.verts.new(p_l), bm.verts.new(p_m), bm.verts.new(p_r)))

    for i in range(n - 1):
        v0 = (1.0 - i / max(1, n - 1)) * uv_v_scale
        v1 = (1.0 - (i + 1) / max(1, n - 1)) * uv_v_scale
        for c in range(2):
            try:
                f = bm.faces.new((rows[i][c], rows[i][c + 1], rows[i + 1][c + 1], rows[i + 1][c]))
                f.material_index = mat_index
                f.smooth = True
                u0 = c * 0.5 * uv_u_scale
                u1 = (c + 1) * 0.5 * uv_u_scale
                f.loops[0][uv_layer].uv = (u0, v0)
                f.loops[1][uv_layer].uv = (u1, v0)
                f.loops[2][uv_layer].uv = (u1, v1)
                f.loops[3][uv_layer].uv = (u0, v1)
            except ValueError:
                pass


def _add_barnacle_cluster(bm, uv_layer, center, normal, scale, mat_index, rng):
    n = normal.normalized()
    ref = Vector((0, 0, 1)) if abs(n.z) < 0.85 else Vector((1, 0, 0))
    t1 = ref.cross(n).normalized()
    t2 = n.cross(t1).normalized()
    for bi in range(int(rng.integers(3, 5))):
        ang = bi / 4.0 * 2.0 * math.pi + rng.uniform(-0.3, 0.3)
        off = (t1 * math.cos(ang) + t2 * math.sin(ang)) * (scale * rng.uniform(0.0, 0.85))
        rad = scale * rng.uniform(0.45, 0.90)
        ht = scale * rng.uniform(0.40, 0.80)
        bc = center + off - n * (scale * 0.14)
        ns = 6
        ring_b = [bm.verts.new(bc + (t1 * math.cos(k / ns * 2 * math.pi) + t2 * math.sin(k / ns * 2 * math.pi)) * rad) for k in range(ns)]
        ring_t = [bm.verts.new(bc + n * ht + (t1 * math.cos(k / ns * 2 * math.pi) + t2 * math.sin(k / ns * 2 * math.pi)) * (rad * 0.44)) for k in range(ns)]
        pit = bm.verts.new(bc + n * (ht * 0.55))
        for k in range(ns):
            kn = (k + 1) % ns
            f = bm.faces.new((ring_b[k], ring_b[kn], ring_t[kn], ring_t[k]))
            f.material_index = mat_index
            f.smooth = False
            for lp in f.loops:
                lp[uv_layer].uv = (k / ns, 0.6)
            f2 = bm.faces.new((ring_t[k], ring_t[kn], pit))
            f2.material_index = mat_index
            f2.smooth = False
            for lp in f2.loops:
                lp[uv_layer].uv = (0.5, 0.1)


def _add_chain_between(bm, uv_layer, ctrl_pts, n_links, link_r, wire_r, mat_index):
    pts = _catmull_rom(ctrl_pts, max(n_links, 4))
    for i, p in enumerate(pts):
        p0 = pts[max(0, i - 1)]
        p1 = pts[min(len(pts) - 1, i + 1)]
        tang = (p1 - p0).normalized()
        ref = Vector((0, 1, 0)) if abs(tang.y) < 0.88 else Vector((1, 0, 0))
        u1 = (ref - tang * ref.dot(tang)).normalized()
        u2 = tang.cross(u1).normalized()
        if i % 2 == 1:
            u1, u2 = u2, -u1
        lpts = [p + tang * (math.cos(k / 8 * 2.0 * math.pi) * link_r * 1.28) + u1 * (math.sin(k / 8 * 2.0 * math.pi) * link_r * 0.72) for k in range(8)]
        _add_tube(bm, lpts, [wire_r] * 8, n_seg=5, mat_index=mat_index, closed=True, uv_layer=uv_layer)


def assign_clean_uvs(mesh, mode="cylindrical", uv_scale=(1.0, 1.0)):
    uv_layer = mesh.uv_layers.new(name="UVMap")
    verts = mesh.vertices
    if not verts:
        return
    xs = [v.co.x for v in verts]
    ys = [v.co.y for v in verts]
    zs = [v.co.z for v in verts]
    cx, cy = 0.5 * (min(xs) + max(xs)), 0.5 * (min(ys) + max(ys))
    zmin, zspan = min(zs), max(0.05, max(zs) - min(zs))
    su, sv = uv_scale
    for poly in mesh.polygons:
        ax, ay, az = abs(poly.normal.x), abs(poly.normal.y), abs(poly.normal.z)
        for li in poly.loop_indices:
            co = verts[mesh.loops[li].vertex_index].co
            if mode == "box":
                u, v = (co.x * 1.3, co.y * 1.3) if az >= ax and az >= ay else ((co.y * 1.3, co.z * 1.3) if ax >= ay else (co.x * 1.3, co.z * 1.3))
            else:
                u = (math.atan2(co.y - cy, co.x - cx) / (2.0 * math.pi) + 0.5) * 1.6
                v = (co.z - zmin) / zspan
            uv_layer.data[li].uv = (u * su, v * sv)


def bake_cavity_ao(mesh, ao_bias_fn=None):
    n_verts = len(mesh.vertices)
    if not n_verts:
        return
    nbr_sum = [Vector((0, 0, 0)) for _ in range(n_verts)]
    nbr_cnt = [0] * n_verts
    for e in mesh.edges:
        i0, i1 = e.vertices[0], e.vertices[1]
        nbr_sum[i0] += mesh.vertices[i1].co
        nbr_sum[i1] += mesh.vertices[i0].co
        nbr_cnt[i0] += 1
        nbr_cnt[i1] += 1
    vert_ao = [1.0] * n_verts
    for i, v in enumerate(mesh.vertices):
        ao = 0.96
        if nbr_cnt[i]:
            conc = ((nbr_sum[i] / nbr_cnt[i]) - v.co).dot(v.normal)
            ao += -min(0.34, conc * 25.0) if conc > 0 else min(0.05, -conc * 8.0)
        if v.normal.z < -0.18:
            ao -= (-v.normal.z - 0.18) * 0.15
        if ao_bias_fn:
            ao *= ao_bias_fn(v.co, v.normal)
        vert_ao[i] = max(0.28, min(1.0, ao))
    col_attr = mesh.color_attributes.get("Color") or mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    for li, loop in enumerate(mesh.loops):
        a = vert_ao[loop.vertex_index]
        col_attr.data[li].color = (a, a, a, 1.0)


def finalize_mesh(name, bm, materials, subsurf_levels=0, solidify_thickness=0.0, solidify_mat_offset=0, uv_mode="cylindrical", ao_bias_fn=None, smooth_all=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for m in materials:
        obj.data.materials.append(m)
    if not mesh.uv_layers:
        assign_clean_uvs(mesh, mode=uv_mode)
    if solidify_thickness > 0.0 or subsurf_levels > 0:
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        if solidify_thickness > 0.0:
            ms = obj.modifiers.new("Solidify", "SOLIDIFY")
            ms.thickness = solidify_thickness
            ms.use_even_offset = True
            if solidify_mat_offset > 0:
                ms.material_offset = solidify_mat_offset
            bpy.ops.object.modifier_apply(modifier=ms.name)
        if subsurf_levels > 0:
            msub = obj.modifiers.new("Subsurf", "SUBSURF")
            msub.levels = subsurf_levels
            msub.render_levels = subsurf_levels
            msub.uv_smooth = "PRESERVE_CORNERS"
            bpy.ops.object.modifier_apply(modifier=msub.name)
        obj.select_set(False)
    mesh = obj.data
    if smooth_all and mesh.polygons:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()
    bake_cavity_ao(mesh, ao_bias_fn=ao_bias_fn)
    return obj


def _point_seg_dist(p, a, b):
    ab = b - a
    l2 = ab.length_squared
    if l2 < 1e-8:
        return (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / l2))
    return (p - (a + ab * t)).length


def bind_rigid(obj, arm_obj, bone_name):
    obj.parent = arm_obj
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    vg = obj.vertex_groups.get(bone_name) or obj.vertex_groups.new(name=bone_name)
    idx = list(range(len(obj.data.vertices)))
    if idx:
        vg.add(idx, 1.0, "REPLACE")


def bind_chain(obj, arm_obj, bones, falloff=0.22):
    obj.parent = arm_obj
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    vgroups = {bn: obj.vertex_groups.get(bn) or obj.vertex_groups.new(name=bn) for bn in bones}
    segs = {bn: (arm_obj.data.bones[bn].head_local.copy(), arm_obj.data.bones[bn].tail_local.copy()) for bn in bones}
    for v in obj.data.vertices:
        p = v.co
        raw = {bn: math.exp(-((_point_seg_dist(p, *segs[bn]) / falloff) ** 2) * 1.4) + 1e-6 for bn in bones}
        items = sorted(raw.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(w for _, w in items)
        for bn, w in items:
            vgroups[bn].add([v.index], w / tot, "REPLACE")


# =============================================================================
# SHARED SCULPTED ANATOMY: GOTHIC SKULL, JAW, RIBCAGE, SLEEVED TALON ARMS, HOOD
# =============================================================================
def build_skull_and_jaw(name_prefix, skull_center, s, fwd, rgt, mat_bone, mat_eye, arm_obj, eye_scale=1.0, jaw_scale=1.0, barnacles=False):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    cr_r = 0.126 * s
    ret = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=cr_r)
    for v in ret["verts"]:
        p = v.co
        nx, ny, nz = p.x / cr_r, p.y / cr_r, p.z / cr_r
        yf = ny * fwd
        xr = nx * rgt
        sx, sz = 0.87, 1.13
        sy = 1.05 if yf < 0 else 0.98
        if nz > 0.35:
            sz += 0.06 * math.exp(-((xr * 3.4) ** 2))
        # Fierce prominent Gothic brow ridge sloping menacingly downward toward nose!
        brow_z = 0.14 - 0.08 * math.exp(-((xr * 3.2) ** 2))
        brow = math.exp(-(((nz - brow_z) / 0.15) ** 2)) * max(0.0, yf) ** 1.4
        sy += 0.28 * brow
        temp = math.exp(-(((nz - 0.10) / 0.28) ** 2)) * math.exp(-(((yf - 0.08) / 0.38) ** 2)) * max(0.0, abs(xr) - 0.45)
        sx -= 0.18 * temp
        cheek = math.exp(-(((nz + 0.18) / 0.15) ** 2)) * math.exp(-(((abs(xr) - 0.56) / 0.22) ** 2)) * max(0.0, yf)
        sx += 0.22 * cheek
        sy += 0.18 * cheek
        if nz < -0.18:
            t_low = min(1.0, (-0.18 - nz) / 0.72)
            sx *= (1.0 - 0.32 * t_low)
            if yf > 0.2:
                sy += 0.16 * t_low * (1.0 - abs(xr) * 0.68)
            else:
                sy *= (1.0 - 0.42 * t_low)
                sz *= (1.0 - 0.18 * t_low)
        if yf > 0.35:
            for ex in (-0.33, 0.33):
                d_eye = math.sqrt(((xr - ex) / 0.24) ** 2 + ((nz - 0.00) / 0.21) ** 2)
                if d_eye < 1.15:
                    sy -= 0.38 * math.exp(-(d_eye ** 2) * 2.0)
            d_nose = math.sqrt((xr / 0.14) ** 2 + ((nz + 0.24) / 0.22) ** 2)
            if d_nose < 1.0:
                sy -= 0.32 * (1.0 - d_nose) ** 1.4
        v.co = skull_center + Vector((p.x * sx, p.y * sy, p.z * sz))

    for ti in range(-3, 4):
        tx = ti * 0.0145 * s * rgt
        tz = skull_center.z - 0.110 * s + abs(ti) * 0.002 * s
        ty = skull_center.y + (0.100 - abs(ti) * 0.009) * s * fwd
        tm = Matrix.Translation((tx, ty, tz)) @ Matrix.Diagonal((0.010 * s, 0.011 * s, 0.023 * s, 1.0))
        bmesh.ops.create_cube(bm, size=1.0, matrix=tm)

    if barnacles:
        rng = np.random.default_rng(77)
        for b_dir in (Vector((0.76 * rgt, -0.30 * fwd, 0.62)), Vector((-0.70 * rgt, 0.20 * fwd, 0.68))):
            bn = b_dir.normalized()
            _add_barnacle_cluster(bm, uv, skull_center + bn * (cr_r * 0.94), bn, 0.019 * s, 0, rng)

    for f in bm.faces:
        f.material_index = 0
        f.smooth = True
    cranium_obj = finalize_mesh(
        f"{name_prefix}_Skull", bm, [mat_bone], subsurf_levels=0, uv_mode="cylindrical",
        ao_bias_fn=lambda co, n: 0.44 if (co - skull_center).y * fwd > 0.03 * s and abs(co.z - skull_center.z) < 0.05 * s else 1.0,
    )
    bind_rigid(cranium_obj, arm_obj, "Head")

    # Separate Hinged Mandible (rigid to Jaw bone)
    bm_j = bmesh.new()
    uv_j = bm_j.loops.layers.uv.new("UVMap")
    j_pts = _catmull_rom([
        skull_center + Vector((0.072 * jaw_scale * s * rgt, 0.008 * s * fwd, -0.044 * s)),
        skull_center + Vector((0.060 * jaw_scale * s * rgt, 0.036 * s * fwd, -0.140 * s)),
        skull_center + Vector((0.034 * jaw_scale * s * rgt, 0.098 * s * fwd, -0.166 * s)),
        skull_center + Vector((0.0, 0.114 * jaw_scale * s * fwd, -0.170 * s)),
        skull_center + Vector((-0.034 * jaw_scale * s * rgt, 0.098 * s * fwd, -0.166 * s)),
        skull_center + Vector((-0.060 * jaw_scale * s * rgt, 0.036 * s * fwd, -0.140 * s)),
        skull_center + Vector((-0.072 * jaw_scale * s * rgt, 0.008 * s * fwd, -0.044 * s)),
    ], 15)
    _add_tube(bm_j, j_pts, [0.0165 * s * (0.9 + 0.42 * math.sin(i / 14.0 * math.pi)) for i in range(15)], n_seg=7, oval_b=1.35, mat_index=0, uv_layer=uv_j)
    for ti in range(-2, 3):
        tx = ti * 0.014 * s * rgt
        tz = skull_center.z - 0.146 * s
        ty = skull_center.y + (0.098 - abs(ti) * 0.008) * jaw_scale * s * fwd
        bmesh.ops.create_cube(bm_j, size=1.0, matrix=Matrix.Translation((tx, ty, tz)) @ Matrix.Diagonal((0.009 * s, 0.010 * s, 0.019 * s, 1.0)))
    jaw_obj = finalize_mesh(f"{name_prefix}_Jaw", bm_j, [mat_bone], subsurf_levels=0, uv_mode="box")
    bind_rigid(jaw_obj, arm_obj, "Jaw")

    # Menacing slitted angled eye-flames (never cute round dots!)
    bm_e = bmesh.new()
    for side in (-1.0, 1.0):
        ec = skull_center + Vector((side * 0.039 * s * rgt, 0.094 * s * fwd, -0.004 * s))
        em = (
            Matrix.Translation(ec)
            @ Euler((0.12 * fwd, side * 0.36 * rgt, side * 0.18 * rgt)).to_matrix().to_4x4()
            @ Matrix.Diagonal((0.026 * eye_scale * s, 0.014 * eye_scale * s, 0.011 * eye_scale * s, 1.0))
        )
        bmesh.ops.create_icosphere(bm_e, subdivisions=2, radius=1.0, matrix=em)
        # Sharp spectral flame wisp sweeping outward/upward like scowling ember trails
        w_pts = _catmull_rom([
            ec + Vector((side * 0.010 * s * rgt, 0.0, 0.003 * s)),
            ec + Vector((side * 0.028 * s * rgt, -0.012 * s * fwd, 0.020 * s)),
            ec + Vector((side * 0.044 * s * rgt, -0.030 * s * fwd, 0.044 * s)),
        ], 5)
        _add_tube(bm_e, w_pts, [0.009 * eye_scale * s, 0.007 * eye_scale * s, 0.0045 * eye_scale * s, 0.0025 * eye_scale * s, 0.001 * eye_scale * s], n_seg=5)
    eyes_obj = finalize_mesh(f"{name_prefix}_Eyes", bm_e, [mat_eye], subsurf_levels=0, uv_mode="box")
    bind_rigid(eyes_obj, arm_obj, "Head")


def build_ribcage_and_spine(name_prefix, joints, s, fwd, rgt, rib_width, rib_depth, n_ribs, mat_bone, arm_obj, barnacles=False, broken_mask=None):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    z_top = joints["neck"].z - 0.02 * s
    z_bot = joints["hips"].z - 0.04 * s
    for i in range(11):
        tv = i / 10.0
        z = z_bot + (z_top - z_bot) * tv
        yo = (-0.088 - 0.022 * math.sin(tv * math.pi)) * s * fwd
        sp = Vector((0.0, yo, z))
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation(sp) @ Matrix.Diagonal((0.048 * s, 0.040 * s, 0.034 * s, 1.0)))
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation(sp + Vector((0.0, -0.048 * s * fwd, -0.006 * s))) @ Matrix.Diagonal((0.015 * s, 0.042 * s, 0.022 * s, 1.0)))

    st_top = Vector((0.0, 0.120 * rib_depth * s * fwd, joints["chest"].z + 0.075 * s))
    st_bot = Vector((0.0, 0.130 * rib_depth * s * fwd, joints["spine1"].z + 0.02 * s))
    _add_tube(bm, [st_top, st_top.lerp(st_bot, 0.35), st_top.lerp(st_bot, 0.78), st_bot],
              [0.038 * s, 0.028 * s, 0.024 * s, 0.013 * s], n_seg=6, oval_b=0.42, mat_index=0, uv_layer=uv)

    for side in (-1.0, 1.0):
        cl_pts = _catmull_rom([
            st_top + Vector((side * 0.022 * s * rgt, -0.005 * s * fwd, 0.012 * s)),
            Vector((side * 0.118 * rib_width * s * rgt, 0.056 * rib_depth * s * fwd, joints["chest"].z + 0.11 * s)),
            joints[f"ua_{'R' if side > 0 else 'L'}"] + Vector((0.0, 0.02 * s * fwd, 0.015 * s)),
        ], 8)
        _add_tube(bm, cl_pts, [0.018 * s] * 8, n_seg=6, oval_b=0.72, mat_index=0, uv_layer=uv)

    rng = np.random.default_rng(42)
    z_rib_hi = joints["chest"].z + 0.068 * s
    z_rib_lo = joints["spine"].z + 0.050 * s
    for ri in range(n_ribs):
        tv = ri / max(1, n_ribs - 1)
        zr = z_rib_hi + (z_rib_lo - z_rib_hi) * tv
        env = 0.86 + 0.22 * math.sin(tv * math.pi * 0.92) - 0.14 * (tv ** 2)
        floating = ri >= n_ribs - 2
        for side in (-1.0, 1.0):
            end_frac = 0.62 if (broken_mask and (ri, side) in broken_mask) else (0.74 if floating else 1.0)
            rx_max = 0.174 * rib_width * env * s
            ry_f = 0.136 * rib_depth * env * s
            p0 = Vector((side * 0.022 * s * rgt, -0.088 * s * fwd, zr + 0.018 * s))
            p1 = Vector((side * rx_max * 0.88 * rgt, -0.064 * s * fwd, zr + 0.004 * s))
            p2 = Vector((side * rx_max * rgt, 0.028 * rib_depth * s * fwd, zr - 0.036 * s))
            p3 = Vector((side * (0.020 * s if not floating else rx_max * 0.44) * rgt, (ry_f if not floating else ry_f * 0.74) * fwd, zr - 0.064 * s))
            pts = _catmull_rom([p0, p1, p2, p3], 10)
            if end_frac < 0.99:
                pts = pts[:max(3, int(len(pts) * end_frac))]
            r_rib = 0.0155 * s * (1.0 - 0.16 * tv)
            _add_tube(bm, pts, [r_rib * (0.9 + 0.25 * math.sin(k / max(1, len(pts) - 1) * math.pi)) for k in range(len(pts))], n_seg=6, oval_b=1.45, mat_index=0, uv_layer=uv)
            if barnacles and ri in (0, 2, 4) and side == (1.0 if ri != 2 else -1.0):
                bpt = pts[4]
                _add_barnacle_cluster(bm, uv, bpt, (bpt - Vector((0, 0, zr))).normalized(), 0.020 * s, 0, rng)

    for f in bm.faces:
        f.material_index = 0
    obj = finalize_mesh(f"{name_prefix}_RibcageSpine", bm, [mat_bone], subsurf_levels=0, uv_mode="cylindrical")
    bind_chain(obj, arm_obj, ["Hips", "Spine", "Spine1", "Chest", "Neck"], falloff=0.22 * s)
    return obj


def _add_skeletal_talon_hand(bm, uv_layer, p_wrist, f_v, u_v, tang, s, scale_lr, grip_curl=0.58, talon_len=1.45):
    curl = (-u_v * 0.88 + f_v * 0.18).normalized()
    palm_tip = p_wrist + tang * (0.068 * scale_lr * s)
    _add_tube(bm, [p_wrist, palm_tip], [0.030 * scale_lr * s, 0.042 * scale_lr * s], n_seg=6, oval_b=0.52, mat_index=0, uv_layer=uv_layer)
    th0 = p_wrist + f_v * (0.030 * scale_lr * s) - u_v * (0.008 * s) + tang * (0.018 * s)
    th1 = th0 + f_v * (0.030 * scale_lr * s) + tang * (0.036 * talon_len * s) - u_v * (0.012 * s)
    th2 = th1 + tang * (0.034 * talon_len * s) + curl * (0.038 * grip_curl * talon_len * s)
    _add_tube(bm, _catmull_rom([th0, th1, th2], 5),
              [0.014 * scale_lr * s, 0.0115 * scale_lr * s, 0.009 * scale_lr * s, 0.0065 * scale_lr * s, 0.0025 * scale_lr * s],
              n_seg=5, mat_index=0, uv_layer=uv_layer)
    for f_off, fl, rad in ((0.028, 0.118, 0.0112), (0.010, 0.136, 0.0122), (-0.010, 0.126, 0.0112), (-0.028, 0.104, 0.0098)):
        L = fl * talon_len * s
        b0 = palm_tip - tang * (0.006 * s) + f_v * (f_off * scale_lr * s)
        b1 = b0 + tang * (L * 0.42) + curl * (L * 0.16 * grip_curl)
        b2 = b1 + tang * (L * 0.34) + curl * (L * 0.48 * grip_curl)
        b3 = b2 + curl * (L * 0.52 * grip_curl) - tang * (L * 0.12 * grip_curl)
        pts = _catmull_rom([b0, b1, b2, b3], 6)
        _add_tube(bm, pts, [rad * scale_lr * s * (1.0 - 0.78 * (k / 5.0) ** 1.35) for k in range(6)], n_seg=5, mat_index=0, uv_layer=uv_layer)


def build_skeletal_arms(name_prefix, joints, s, fwd, rgt, mat_bone, mat_sleeve, arm_obj, arm_scale=1.0, grip_r=0.58, grip_l=0.48, talon_len=1.42, sleeve_drop=0.22):
    """Gaunt humerus + double forearm bones + talons emerging from tattered dark cloth sleeves!"""
    for tag, side in (("R", 1.0), ("L", -1.0)):
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new("UVMap")
        p_ua, p_fa, p_ha = joints[f"ua_{tag}"], joints[f"fa_{tag}"], joints[f"ha_{tag}"]
        _add_tube(bm, [p_ua, p_ua.lerp(p_fa, 0.5), p_fa],
                  [0.039 * arm_scale * s, 0.028 * arm_scale * s, 0.036 * arm_scale * s], n_seg=6, mat_index=0, uv_layer=uv)
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.036 * arm_scale * s, matrix=Matrix.Translation(p_fa))
        d_fore = (p_ha - p_fa).normalized()
        f_v = d_fore.cross(Vector((0, 0, 1)))
        f_v = Vector((0, fwd, 0)) if f_v.length < 1e-4 else f_v.normalized()
        if f_v.dot(Vector((0, fwd, 0))) < 0:
            f_v = -f_v
        u_v = f_v.cross(d_fore).normalized()
        if u_v.z < 0:
            u_v = -u_v
        for off_s in (-0.015, 0.015):
            off = f_v * (off_s * arm_scale * s)
            _add_tube(bm, [p_fa + off * 0.8, p_fa.lerp(p_ha, 0.5) + off * 1.25, p_ha + off * 0.72],
                      [0.020 * arm_scale * s, 0.016 * arm_scale * s, 0.020 * arm_scale * s], n_seg=5, mat_index=0, uv_layer=uv)
        _add_skeletal_talon_hand(bm, uv, p_ha, f_v, u_v, d_fore, s, arm_scale, grip_curl=grip_r if side > 0 else grip_l, talon_len=talon_len)
        for f in bm.faces:
            f.material_index = 0
        obj = finalize_mesh(f"{name_prefix}_Arm_{tag}", bm, [mat_bone], subsurf_levels=0, uv_mode="cylindrical")
        bind_chain(obj, arm_obj, [f"Shoulder_{tag}", f"UpperArm_{tag}", f"ForeArm_{tag}", f"Hand_{tag}"], falloff=0.18 * s)

        # Tattered hanging burial/monastic sleeve over upper arm & elbow (eliminates stick-arm look!)
        bm_sl = bmesh.new()
        uv_sl = bm_sl.loops.layers.uv.new("UVMap")
        d_up = (p_fa - p_ua).normalized()
        f_u = d_up.cross(Vector((0, 0, 1)))
        f_u = Vector((0, fwd, 0)) if f_u.length < 1e-4 else f_u.normalized()
        u_u = f_u.cross(d_up).normalized()
        if u_u.z < 0:
            u_u = -u_u
        n_c, n_l = 12, 6
        rings = []
        for il in range(n_l):
            tl = il / (n_l - 1)
            cp = p_ua.lerp(p_fa, tl * 1.02) + Vector((0, 0, -sleeve_drop * 0.25 * tl * s))
            rad_f = (0.092 + 0.044 * tl) * arm_scale * s
            rad_u = (0.096 + 0.072 * (tl ** 1.3)) * arm_scale * s
            row = []
            for ic in range(n_c):
                ang = ic / n_c * 2.0 * math.pi
                sa, ca = math.sin(ang), math.cos(ang)
                # Droop bottom underside dramatically into jagged hanging monastic sleeve!
                droop = max(0.0, -sa) * sleeve_drop * (tl ** 1.3) * s * (0.72 + 0.48 * abs(math.sin(ang * 3.0)))
                row.append(bm_sl.verts.new(cp + f_u * (ca * rad_f) + u_u * (sa * rad_u) - Vector((0, 0, droop))))
            rings.append(row)
        for il in range(n_l - 1):
            for ic in range(n_c):
                icn = (ic + 1) % n_c
                f = bm_sl.faces.new((rings[il][ic], rings[il][icn], rings[il + 1][icn], rings[il + 1][ic]))
                f.material_index = 0
                f.smooth = True
                f.loops[0][uv_sl].uv = (ic / n_c, 1.0 - il / (n_l - 1))
                f.loops[1][uv_sl].uv = ((ic + 1) / n_c, 1.0 - il / (n_l - 1))
                f.loops[2][uv_sl].uv = ((ic + 1) / n_c, 1.0 - (il + 1) / (n_l - 1))
                f.loops[3][uv_sl].uv = (ic / n_c, 1.0 - (il + 1) / (n_l - 1))
        sl_obj = finalize_mesh(f"{name_prefix}_Sleeve_{tag}", bm_sl, [mat_sleeve], subsurf_levels=0, solidify_thickness=0.011 * s)
        bind_chain(sl_obj, arm_obj, [f"Shoulder_{tag}", f"UpperArm_{tag}", f"ForeArm_{tag}"], falloff=0.22 * s)


def build_gothic_hood(name, head_center, neck_pt, s, fwd, rgt, mat_shroud, mat_lining, arm_obj, width_m=0.98, height_m=1.06, deep_fwd=1.22, peak_back=1.42):
    """Snug, menacing peaked Gothic cowl dipping low over the skull brow with darker inner lining."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    n_u = 18
    st = [
        (0.168 * deep_fwd, 0.132 * width_m, 0.162 * height_m, -0.015),  # overhanging sharp shadow brim!
        (0.095 * deep_fwd, 0.146 * width_m, 0.184 * height_m, 0.002),
        (0.000,            0.150 * width_m, 0.198 * height_m, 0.005),
        (-0.105,           0.138 * width_m, 0.196 * height_m, -0.015),
        (-0.215 * peak_back, 0.092 * width_m, 0.162 * height_m, -0.045),
        (-0.325 * peak_back, 0.036 * width_m, 0.104 * height_m, -0.088),
    ]
    rings = []
    for si, (yo, rx, rz, z_off) in enumerate(st):
        row = []
        tv = si / (len(st) - 1)
        for iu in range(n_u):
            tu = iu / (n_u - 1)
            ang = (tu - 0.5) * 2.0 * (0.80 * math.pi)
            sa, ca = math.sin(ang), math.cos(ang)
            peak = 0.072 * height_m * (max(0.0, ca) ** 3.8) * (1.0 - 0.22 * tv)
            # Pointed cowl overhang dipping right over the brow at front center
            brow_dip = -0.022 * (max(0.0, ca) ** 2.6) if si == 0 else 0.0
            fray = (0.010 * math.sin(tu * 14.0 * math.pi) if si == 0 else 0.0)
            x = sa * rx * s * rgt
            y = head_center.y + (yo + fray * 0.4) * s * fwd
            z = head_center.z + (ca * rz + peak + z_off + brow_dip) * s - 0.01 * s
            if abs(tu - 0.5) > 0.36 and si <= 2:
                z = max(neck_pt.z - 0.07 * s, z)
                x *= 0.86
            row.append(bm.verts.new((x, y, z)))
        rings.append(row)

    for si in range(len(rings) - 1):
        for iu in range(n_u - 1):
            f = bm.faces.new((rings[si][iu], rings[si][iu + 1], rings[si + 1][iu + 1], rings[si + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv].uv = (iu / (n_u - 1) * 1.4, si / (len(rings) - 1))
            f.loops[1][uv].uv = ((iu + 1) / (n_u - 1) * 1.4, si / (len(rings) - 1))
            f.loops[2][uv].uv = ((iu + 1) / (n_u - 1) * 1.4, (si + 1) / (len(rings) - 1))
            f.loops[3][uv].uv = (iu / (n_u - 1) * 1.4, (si + 1) / (len(rings) - 1))

    tip_v = bm.verts.new((0.0, head_center.y - 0.43 * peak_back * s * fwd, head_center.z - 0.05 * s))
    for iu in range(n_u - 1):
        f = bm.faces.new((rings[-1][iu], rings[-1][iu + 1], tip_v))
        f.material_index = 0
        f.smooth = True
        for lp in f.loops:
            lp[uv].uv = (0.5, 0.98)

    mats = [mat_shroud, mat_lining] if mat_lining != mat_shroud else [mat_shroud]
    obj = finalize_mesh(
        name, bm, mats, subsurf_levels=1, solidify_thickness=0.014 * s,
        solidify_mat_offset=1 if len(mats) > 1 else 0,
        ao_bias_fn=lambda co, n: 0.42 if (co - head_center).y * fwd > 0.04 * s and co.z > head_center.z - 0.06 * s and n.y * fwd < 0.0 else 1.0,
    )
    bind_chain(obj, arm_obj, ["Chest", "Neck", "Head"], falloff=0.22 * s)
    return obj


def build_inner_void_skirt(name, z_top, z_bot, rx_t, ry_t, rx_b, ry_b, fwd, rgt, mat_lining, arm_obj, bones):
    """Dark shadowed inner grave-cloth core below ribcage eliminating awkward floating-void gaps."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    n_u, n_v = 18, 7
    rings = []
    for iv in range(n_v):
        tv = iv / (n_v - 1)
        z = z_top - (z_top - z_bot) * tv
        rx = rx_t + (rx_b - rx_t) * (tv ** 1.2)
        ry = ry_t + (ry_b - ry_t) * (tv ** 1.2)
        row = []
        for iu in range(n_u):
            ang = iu / n_u * 2.0 * math.pi
            fold = 0.018 * math.sin(ang * 9.0) * tv
            jag = 0.14 * abs(math.sin(ang * 4.5)) * (tv ** 2.6)
            row.append(bm.verts.new((math.cos(ang) * (rx + fold) * rgt, (math.sin(ang) * (ry + fold) - 0.04 * tv) * fwd, max(z_bot, z + jag))))
        rings.append(row)
    for iv in range(n_v - 1):
        for iu in range(n_u):
            iun = (iu + 1) % n_u
            f = bm.faces.new((rings[iv][iu], rings[iv][iun], rings[iv + 1][iun], rings[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv].uv = (iu / n_u * 1.5, 1.0 - iv / (n_v - 1))
            f.loops[1][uv].uv = ((iu + 1) / n_u * 1.5, 1.0 - iv / (n_v - 1))
            f.loops[2][uv].uv = ((iu + 1) / n_u * 1.5, 1.0 - (iv + 1) / (n_v - 1))
            f.loops[3][uv].uv = (iu / n_u * 1.5, 1.0 - (iv + 1) / (n_v - 1))
    obj = finalize_mesh(name, bm, [mat_lining], subsurf_levels=0, solidify_thickness=0.010,
                        ao_bias_fn=lambda co, n: 0.45)
    bind_chain(obj, arm_obj, bones, falloff=0.38)
    return obj


# =============================================================================
# CHARACTER-SPACE POSE & NLA TRACK ANIMATION ENGINE
# =============================================================================
class PoseHelper:
    def __init__(self, arm_obj, s, fwd=-1.0):
        self.arm_obj = arm_obj
        self.s = s
        self.fwd = fwd
        self.rgt = fwd
        self.axis_R = Vector((self.rgt, 0.0, 0.0))
        self.axis_F = Vector((0.0, self.fwd, 0.0))
        self.axis_U = Vector((0.0, 0.0, 1.0))
        self.rest_rot = {pb.name: pb.bone.matrix_local.to_3x3().normalized() for pb in arm_obj.pose.bones}
        for pb in arm_obj.pose.bones:
            pb.rotation_mode = "QUATERNION"

    def reset(self):
        for pb in self.arm_obj.pose.bones:
            pb.location = (0, 0, 0)
            pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
            pb.scale = (1, 1, 1)

    def _apply(self, bname, M_char):
        pb = self.arm_obj.pose.bones.get(bname)
        if pb is None:
            return
        R = self.rest_rot[bname]
        pb.rotation_quaternion = (R.transposed() @ M_char @ R).to_quaternion()

    def set_hips_offset(self, dx_r=0.0, dy_f=0.0, dz_u=0.0):
        pb = self.arm_obj.pose.bones["Hips"]
        v_char = self.axis_R * (dx_r * self.s) + self.axis_F * (dy_f * self.s) + self.axis_U * (dz_u * self.s)
        pb.location = self.rest_rot["Hips"].transposed() @ v_char

    def torso(self, bname, lean_fwd=0.0, turn_left=0.0, lean_right=0.0):
        self._apply(bname, Matrix.Rotation(turn_left, 3, self.axis_U) @ Matrix.Rotation(lean_right, 3, self.axis_F) @ Matrix.Rotation(-lean_fwd, 3, self.axis_R))

    def limb(self, bname, swing_fwd=0.0, abduct_out=0.0, twist_in=0.0):
        side = 1.0 if bname.endswith("_R") else (-1.0 if bname.endswith("_L") else 0.0)
        self._apply(bname, Matrix.Rotation(swing_fwd, 3, self.axis_R) @ Matrix.Rotation(-side * abduct_out, 3, self.axis_F) @ Matrix.Rotation(side * twist_in, 3, self.axis_U))

    def jaw_open(self, rad):
        self._apply("Jaw", Matrix.Rotation(rad, 3, self.axis_R))

    def keyframe_all(self, frame, deform_bones):
        for bn in deform_bones:
            pb = self.arm_obj.pose.bones.get(bn)
            if pb is None:
                continue
            pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
            if bn == "Hips":
                pb.keyframe_insert(data_path="location", frame=frame)


def create_action_nla(arm_obj, clip_name, duration_s, s, deform_bones, key_fn, n_keys=17, fwd=-1.0):
    act = bpy.data.actions.new(name=clip_name)
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    arm_obj.animation_data.action = act
    ph = PoseHelper(arm_obj, s, fwd=fwd)
    total_frames = max(2, int(round(duration_s * FPS)))
    for i in range(n_keys):
        t = i / (n_keys - 1)
        fr = 1.0 + t * total_frames
        ph.reset()
        key_fn(ph, t)
        ph.keyframe_all(fr, deform_bones)
    for fc in act.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.handle_left_type = "AUTO_CLAMPED"
            kp.handle_right_type = "AUTO_CLAMPED"
        fc.update()
    tr = arm_obj.animation_data.nla_tracks.new()
    tr.name = clip_name
    st = tr.strips.new(clip_name, start=1, action=act)
    st.name = clip_name
    st.frame_end = 1.0 + total_frames
    tr.mute = False
    arm_obj.animation_data.action = None
    return act


def enforce_ground_clearance(arm_obj, clip_name, min_y=GROUND_MIN_Y):
    tr = arm_obj.animation_data.nla_tracks.get(clip_name)
    if tr is None or not tr.strips:
        return
    st = tr.strips[0]
    act = st.action
    prev_mutes = [(t, t.mute) for t in arm_obj.animation_data.nla_tracks]
    for t, _ in prev_mutes:
        t.mute = True
    arm_obj.animation_data.action = act

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    dg = bpy.context.evaluated_depsgraph_get()
    worst_z = 999.0
    f0, f1 = int(st.frame_start), int(math.ceil(st.frame_end))
    samples = sorted(set([f0, f1] + list(range(f0, f1 + 1, max(1, (f1 - f0) // 6)))))
    for fr in samples:
        bpy.context.scene.frame_set(fr)
        bpy.context.view_layer.update()
        for obj in meshes:
            ev = obj.evaluated_get(dg)
            me = ev.to_mesh()
            mw = ev.matrix_world
            for v in me.vertices:
                wz = (mw @ v.co).z
                if wz < worst_z:
                    worst_z = wz
            ev.to_mesh_clear()
    if worst_z < min_y:
        lift = (min_y - worst_z) + 0.025
        R_h = arm_obj.pose.bones["Hips"].bone.matrix_local.to_3x3().normalized()
        local_lift = R_h.transposed() @ Vector((0.0, 0.0, lift))
        for axis_i in range(3):
            fc = act.fcurves.find('pose.bones["Hips"].location', index=axis_i)
            if fc is not None:
                for kp in fc.keyframe_points:
                    kp.co.y += local_lift[axis_i]
                    kp.handle_left.y += local_lift[axis_i]
                    kp.handle_right.y += local_lift[axis_i]
                fc.update()
        print(f"  [GROUND] {arm_obj.name}/{clip_name}: minZ {worst_z:.3f}m -> lifted +{lift:.3f}m")

    arm_obj.animation_data.action = None
    for t, m in prev_mutes:
        t.mute = m


def _add_edit_bone(eb, bname, head, tail, parent=None, connected=False, deform=True):
    b = eb.new(bname)
    b.head = head.copy()
    b.tail = tail.copy() if (tail - head).length >= 1e-4 else head + Vector((0, 0, 0.08))
    b.use_deform = deform
    b.roll = 0.0
    if parent:
        b.parent = eb[parent]
        b.use_connect = connected
    return b


# =============================================================================
# CREATURE 1: SPECTRE DU VOILE (`enemy_spectre_voile.glb`, height ~2.45m)
# =============================================================================
SPECTRE_DEFORM = [
    "Root", "Hips", "Spine", "Spine1", "Chest", "Neck", "Head", "Jaw",
    "Shoulder_L", "UpperArm_L", "ForeArm_L", "Hand_L",
    "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R",
    "ShroudFront_L", "ShroudFront_R",
    "ShroudBackTop", "ShroudBackMid", "ShroudBackHem",
    "Mantle_L", "Mantle_R",
]
SPECTRE_SOCKETS = ["WeaponSocket"]


def build_spectre(tex_map, render_preview=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 109

    s = 1.0
    fwd, rgt = -1.0, -1.0

    mats = {
        "shroud": make_pbr_mat("Spectre_Shroud", tex_map, "barrow_shroud", roughness_val=-1.0, normal_strength=1.22, double_sided=True),
        "lining": make_pbr_mat("Spectre_Lining", tex_map, "barrow_lining", roughness_val=-1.0, normal_strength=1.10, double_sided=True),
        "bone": make_pbr_mat("Spectre_Bone", tex_map, "decayed_bone", roughness_val=-1.0, normal_strength=1.25),
        "iron": make_pbr_mat("Spectre_RustIron", tex_map, "anchor_iron", metallic_val=-1.0, roughness_val=-1.0, normal_strength=1.15),
        "eyes": make_emissive_mat("Spectre_Eyes_Emissive", tex_map, "cyan_fissure_emissive", color_lin=CYAN_LIN, strength=2.8),
    }

    j = {
        "root": Vector((0, 0, 0.0)),
        "hips": Vector((0, 0.02 * fwd, 1.16)),
        "spine": Vector((0, 0.01 * fwd, 1.35)),
        "spine1": Vector((0, -0.01 * fwd, 1.54)),
        "chest": Vector((0, 0.02 * fwd, 1.74)),
        "neck": Vector((0, 0.05 * fwd, 1.94)),
        "head": Vector((0, 0.08 * fwd, 2.04)),
        "head_top": Vector((0, 0.06 * fwd, 2.30)),
        "jaw": Vector((0, 0.06 * fwd, 2.00)),
    }
    for tag, side in (("R", 1.0), ("L", -1.0)):
        sx = side * rgt
        j[f"sh_{tag}"] = Vector((sx * 0.09, 0.02 * fwd, 1.88))
        j[f"ua_{tag}"] = Vector((sx * 0.27, 0.02 * fwd, 1.83))
        j[f"fa_{tag}"] = Vector((sx * 0.42, 0.16 * fwd, 1.48))
        j[f"ha_{tag}"] = Vector((sx * 0.40, 0.40 * fwd, 1.24))
        j[f"ha_tip_{tag}"] = Vector((sx * 0.40, 0.52 * fwd, 1.14))

    arm_data = bpy.data.armatures.new("Spectre_ArmatureData")
    arm_obj = bpy.data.objects.new("enemy_spectre_voile_Armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    _add_edit_bone(eb, "Root", j["root"], Vector((0, 0, 0.22)))
    _add_edit_bone(eb, "Hips", j["hips"], j["spine"], "Root")
    _add_edit_bone(eb, "Spine", j["spine"], j["spine1"], "Hips", True)
    _add_edit_bone(eb, "Spine1", j["spine1"], j["chest"], "Spine", True)
    _add_edit_bone(eb, "Chest", j["chest"], j["neck"], "Spine1", True)
    _add_edit_bone(eb, "Neck", j["neck"], j["head"], "Chest", True)
    _add_edit_bone(eb, "Head", j["head"], j["head_top"], "Neck", True)
    _add_edit_bone(eb, "Jaw", j["jaw"], j["jaw"] + Vector((0, 0.09 * fwd, -0.10)), "Head")
    for tag, side in (("L", -1.0), ("R", 1.0)):
        _add_edit_bone(eb, f"Shoulder_{tag}", j[f"sh_{tag}"], j[f"ua_{tag}"], "Chest")
        _add_edit_bone(eb, f"UpperArm_{tag}", j[f"ua_{tag}"], j[f"fa_{tag}"], f"Shoulder_{tag}", True)
        _add_edit_bone(eb, f"ForeArm_{tag}", j[f"fa_{tag}"], j[f"ha_{tag}"], f"UpperArm_{tag}", True)
        _add_edit_bone(eb, f"Hand_{tag}", j[f"ha_{tag}"], j[f"ha_tip_{tag}"], f"ForeArm_{tag}", True)
        _add_edit_bone(eb, f"ShroudFront_{tag}", Vector((side * rgt * 0.20, 0.13 * fwd, 1.22)), Vector((side * rgt * 0.30, 0.09 * fwd, 0.24)), "Hips")
        _add_edit_bone(eb, f"Mantle_{tag}", Vector((side * rgt * 0.24, -0.02 * fwd, 1.88)), Vector((side * rgt * 0.44, -0.08 * fwd, 1.28)), "Chest")
    _add_edit_bone(eb, "ShroudBackTop", Vector((0, -0.14 * fwd, 1.80)), Vector((0, -0.22 * fwd, 1.32)), "Chest")
    _add_edit_bone(eb, "ShroudBackMid", Vector((0, -0.22 * fwd, 1.32)), Vector((0, -0.32 * fwd, 0.74)), "ShroudBackTop", True)
    _add_edit_bone(eb, "ShroudBackHem", Vector((0, -0.32 * fwd, 0.74)), Vector((0, -0.44 * fwd, 0.16)), "ShroudBackMid", True)
    ws = j["ha_R"].lerp(j["ha_tip_R"], 0.5)
    _add_edit_bone(eb, "WeaponSocket", ws, ws + Vector((0, 0.12 * fwd, 0)), "Hand_R", False, deform=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    skull_c = j["head"] + Vector((0.0, 0.03 * fwd, 0.08))
    build_skull_and_jaw("Spectre", skull_c, 1.08, fwd, rgt, mats["bone"], mats["eyes"], arm_obj, eye_scale=1.18, jaw_scale=0.96)
    build_ribcage_and_spine("Spectre", j, 1.02, fwd, rgt, rib_width=0.98, rib_depth=0.96, n_ribs=7, mat_bone=mats["bone"], arm_obj=arm_obj,
                            broken_mask={(3, -1.0), (5, 1.0)})
    build_skeletal_arms("Spectre", j, 1.02, fwd, rgt, mats["bone"], mats["shroud"], arm_obj, arm_scale=0.96, grip_r=0.58, grip_l=0.54, talon_len=1.58, sleeve_drop=0.26)
    build_gothic_hood("Spectre_Hood", skull_c, j["neck"], 1.12, fwd, rgt, mats["shroud"], mats["lining"], arm_obj, width_m=0.98, height_m=1.08, deep_fwd=1.24, peak_back=1.45)

    # Dark inner burial-linen lower skirt (fills gap beneath ribcage seamlessly!)
    build_inner_void_skirt("Spectre_InnerShroud", 1.24, 0.24, 0.16, 0.13, 0.28, 0.24, fwd, rgt, mats["lining"], arm_obj,
                           ["Hips", "ShroudFront_L", "ShroudFront_R", "ShroudBackMid", "ShroudBackHem"])

    # Parted tattered burial-shroud coat (Z >= 0.14m!)
    bm_coat = bmesh.new()
    uv_c = bm_coat.loops.layers.uv.new("UVMap")
    n_u, n_v = 26, 12
    grid = []
    for iv in range(n_v):
        tv = iv / (n_v - 1)
        z_base = 1.92 - tv * 1.72
        rx = 0.25 + 0.18 * (tv ** 1.1) + 0.05 * math.sin(tv * math.pi)
        ryf = 0.19 + 0.07 * tv
        ryb = 0.20 + 0.28 * (tv ** 1.3)
        row = []
        for iu in range(n_u):
            tu = iu / (n_u - 1)
            open_half = 0.11 + 0.14 * min(1.0, tv * 1.4)
            ang = open_half * math.pi + tu * (2.0 - 2.0 * open_half) * math.pi
            sa, ca = math.sin(ang), math.cos(ang)
            fold = 0.032 * math.sin(tu * 12.0 * math.pi) * (0.25 + 0.75 * tv)
            jag = (0.12 + 0.16 * abs(math.sin(tu * 8.5 * math.pi + 0.5))) * (tv ** 2.6)
            z = max(0.14, z_base + jag)
            row.append(bm_coat.verts.new((sa * (rx + fold) * rgt, (ca * (ryf if ca >= 0 else ryb) + fold * 0.6 - 0.10 * (tv ** 1.6)) * fwd, z)))
        grid.append(row)
    for iv in range(n_v - 1):
        for iu in range(n_u - 1):
            f = bm_coat.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_c].uv = (iu / (n_u - 1) * 2.2, 1.0 - iv / (n_v - 1))
            f.loops[1][uv_c].uv = ((iu + 1) / (n_u - 1) * 2.2, 1.0 - iv / (n_v - 1))
            f.loops[2][uv_c].uv = ((iu + 1) / (n_u - 1) * 2.2, 1.0 - (iv + 1) / (n_v - 1))
            f.loops[3][uv_c].uv = (iu / (n_u - 1) * 2.2, 1.0 - (iv + 1) / (n_v - 1))
    coat_obj = finalize_mesh("Spectre_ShroudCoat", bm_coat, [mats["shroud"]], subsurf_levels=1, solidify_thickness=0.014,
                             ao_bias_fn=lambda co, n: 0.58 if co.z > 1.72 else 1.0)
    bind_chain(coat_obj, arm_obj, ["Chest", "Spine1", "Hips", "ShroudFront_L", "ShroudFront_R", "ShroudBackTop", "ShroudBackMid", "ShroudBackHem"], falloff=0.34)

    # Layered jagged shoulder mantle (clean offset spacing — ZERO clipping!)
    bm_m = bmesh.new()
    uv_m = bm_m.loops.layers.uv.new("UVMap")
    for layer_idx, (z_top, z_bot, r_off, open_h) in enumerate(((1.93, 1.50, 0.045, 0.16), (1.88, 1.30, 0.088, 0.25))):
        nu_m, nv_m = 22, 6
        mg = []
        for iv in range(nv_m):
            tv = iv / (nv_m - 1)
            row = []
            for iu in range(nu_m):
                tu = iu / (nu_m - 1)
                ang = open_h * math.pi + tu * (2.0 - 2.0 * open_h) * math.pi
                sa, ca = math.sin(ang), math.cos(ang)
                rx = 0.23 + r_off + 0.22 * tv + 0.04 * abs(sa)
                ry = 0.19 + r_off * 0.8 + 0.13 * tv
                jag = (0.14 * abs(math.sin(tu * 8.0 * math.pi + layer_idx * 1.4))) * (tv ** 2.0)
                row.append(bm_m.verts.new((sa * rx * rgt, (ca * ry - 0.06 * tv) * fwd, z_top - (z_top - z_bot) * tv + jag)))
            mg.append(row)
        for iv in range(nv_m - 1):
            for iu in range(nu_m - 1):
                f = bm_m.faces.new((mg[iv][iu], mg[iv][iu + 1], mg[iv + 1][iu + 1], mg[iv + 1][iu]))
                f.material_index = 0 if layer_idx == 1 else 1
                f.smooth = True
                f.loops[0][uv_m].uv = (iu / (nu_m - 1) * 1.8, 1.0 - iv / (nv_m - 1))
                f.loops[1][uv_m].uv = ((iu + 1) / (nu_m - 1) * 1.8, 1.0 - iv / (nv_m - 1))
                f.loops[2][uv_m].uv = ((iu + 1) / (nu_m - 1) * 1.8, 1.0 - (iv + 1) / (nv_m - 1))
                f.loops[3][uv_m].uv = (iu / (nu_m - 1) * 1.8, 1.0 - (iv + 1) / (nv_m - 1))
    mantle_obj = finalize_mesh("Spectre_Mantle", bm_m, [mats["shroud"], mats["lining"]], subsurf_levels=1, solidify_thickness=0.012)
    bind_chain(mantle_obj, arm_obj, ["Chest", "Mantle_L", "Mantle_R", "ShroudBackTop", "UpperArm_L", "UpperArm_R"], falloff=0.28)

    # Trailing curled shredded burial hem strips (broad undulating ribbons, Z >= 0.11m!)
    bm_st = bmesh.new()
    uv_st = bm_st.loops.layers.uv.new("UVMap")
    for k in range(8):
        ang = (0.34 + 1.32 * (k / 7.0)) * math.pi
        sa, ca = math.sin(ang), math.cos(ang)
        z_end = 0.11 + 0.12 * abs(math.sin(k * 1.9))
        p0 = Vector((sa * 0.28 * rgt, ca * 0.22 * fwd, 1.02 + 0.08 * (k % 2)))
        p1 = Vector((sa * 0.40 * rgt, (ca * 0.34 - 0.12) * fwd, 0.58))
        p2 = Vector((sa * (0.48 + 0.05 * math.sin(k)) * rgt, (ca * 0.44 - 0.28) * fwd, z_end))
        pts = _catmull_rom([p0, p1, p2], 10)
        w = [0.145 * (1.0 - 0.72 * (i / 9.0)) + 0.018 for i in range(10)]
        _add_ribbon(bm_st, uv_st, pts, w, mat_index=k % 2, seed=k * 1.3)
    strips_obj = finalize_mesh("Spectre_HemStrips", bm_st, [mats["shroud"], mats["lining"]], subsurf_levels=0, solidify_thickness=0.008)
    bind_chain(strips_obj, arm_obj, ["Hips", "ShroudFront_L", "ShroudFront_R", "ShroudBackMid", "ShroudBackHem"], falloff=0.36)

    # Rusted funerary iron cloak clasp & ragged waist chain
    bm_fe = bmesh.new()
    uv_fe = bm_fe.loops.layers.uv.new("UVMap")
    clasp_c = Vector((0.0, 0.175 * fwd, 1.89))
    _add_tube(bm_fe, [clasp_c + Vector((math.cos(k / 12 * 2 * math.pi) * 0.055, 0.0, math.sin(k / 12 * 2 * math.pi) * 0.055)) for k in range(12)],
              [0.010] * 12, n_seg=6, closed=True, uv_layer=uv_fe)
    _add_chain_between(bm_fe, uv_fe, [(-0.22 * rgt, 0.16 * fwd, 1.24), (0.0, 0.20 * fwd, 1.13), (0.22 * rgt, 0.16 * fwd, 1.24)], 10, 0.022, 0.006, 0)
    iron_obj = finalize_mesh("Spectre_FuneraryIron", bm_fe, [mats["iron"]], subsurf_levels=0, uv_mode="box")
    bind_chain(iron_obj, arm_obj, ["Chest", "Spine1", "Hips"], falloff=0.25)

    def anim_idle(ph, t):
        a = t * 2.0 * math.pi
        br, sw = math.sin(a), math.sin(a * 2.0 + 0.6)
        ph.set_hips_offset(dx_r=0.04 * sw, dy_f=0.03 * math.cos(a), dz_u=0.06 * br)
        ph.torso("Spine", lean_fwd=0.10 + 0.03 * br, lean_right=0.03 * sw)
        ph.torso("Spine1", lean_fwd=0.07 + 0.02 * br)
        ph.torso("Chest", lean_fwd=0.06 + 0.03 * br, turn_left=0.05 * sw)
        ph.torso("Head", lean_fwd=-0.04 + 0.04 * br, turn_left=-0.06 * sw)
        ph.jaw_open(0.08 + 0.04 * max(0.0, br))
        for tag, ph_off in (("R", 0.0), ("L", 1.2)):
            s2 = math.sin(a + ph_off)
            ph.limb(f"UpperArm_{tag}", swing_fwd=0.34 + 0.08 * s2, abduct_out=0.08 + 0.05 * br)
            ph.limb(f"ForeArm_{tag}", swing_fwd=0.46 + 0.08 * s2, abduct_out=-0.16)
            ph.limb(f"Hand_{tag}", swing_fwd=0.16 * s2)
        ph.limb("ShroudBackTop", swing_fwd=-0.06 + 0.06 * br)
        ph.limb("ShroudBackMid", swing_fwd=-0.08 + 0.10 * math.sin(a + 0.9))
        ph.limb("ShroudBackHem", swing_fwd=-0.10 + 0.14 * math.sin(a + 1.8))

    def anim_windup(ph, t):
        e = math.sin(min(1.0, t * 1.15) * math.pi * 0.5)
        ph.set_hips_offset(dy_f=-0.14 * e, dz_u=0.14 * e)
        ph.torso("Spine", lean_fwd=-0.18 * e, turn_left=-0.18 * e)
        ph.torso("Chest", lean_fwd=-0.22 * e, turn_left=-0.20 * e)
        ph.torso("Head", lean_fwd=-0.24 * e)
        ph.jaw_open(0.50 * e)
        ph.limb("UpperArm_R", swing_fwd=0.65 * e, abduct_out=0.72 * e, twist_in=-0.35 * e)
        ph.limb("ForeArm_R", swing_fwd=-0.25 * e, abduct_out=0.18 * e)
        ph.limb("UpperArm_L", swing_fwd=0.48 * e, abduct_out=0.62 * e)
        ph.limb("ForeArm_L", swing_fwd=0.20 * e, abduct_out=0.15 * e)
        ph.limb("ShroudBackMid", swing_fwd=0.22 * e)
        ph.limb("ShroudBackHem", swing_fwd=0.30 * e)

    def anim_strike(ph, t):
        lunge = math.sin(min(1.0, t * 2.1) * math.pi * 0.5) if t < 0.45 else max(0.0, 1.0 - (t - 0.45) / 0.55)
        ph.set_hips_offset(dy_f=0.28 * lunge, dz_u=-0.04 * lunge)
        ph.torso("Spine", lean_fwd=0.34 * lunge, turn_left=0.32 * lunge)
        ph.torso("Chest", lean_fwd=0.30 * lunge, turn_left=0.38 * lunge)
        ph.torso("Head", lean_fwd=-0.18 * lunge)
        ph.jaw_open(0.45 * lunge)
        ph.limb("UpperArm_R", swing_fwd=1.25 * lunge, abduct_out=-0.42 * lunge, twist_in=0.45 * lunge)
        ph.limb("ForeArm_R", swing_fwd=0.68 * lunge)
        ph.limb("UpperArm_L", swing_fwd=0.95 * lunge, abduct_out=-0.25 * lunge)
        ph.limb("ForeArm_L", swing_fwd=0.55 * lunge)
        ph.limb("ShroudBackTop", swing_fwd=-0.24 * lunge)
        ph.limb("ShroudBackMid", swing_fwd=-0.34 * lunge)
        ph.limb("ShroudBackHem", swing_fwd=-0.38 * lunge)

    def anim_hurt(ph, t):
        k = math.sin(t * math.pi)
        ph.set_hips_offset(dy_f=-0.20 * k, dz_u=0.05 * k)
        ph.torso("Spine", lean_fwd=-0.28 * k, lean_right=0.14 * k)
        ph.torso("Chest", lean_fwd=-0.20 * k, turn_left=0.24 * k)
        ph.torso("Head", lean_fwd=-0.26 * k, turn_left=0.35 * k)
        ph.jaw_open(0.36 * k)
        ph.limb("UpperArm_R", swing_fwd=0.42 * k, abduct_out=0.54 * k)
        ph.limb("UpperArm_L", swing_fwd=0.52 * k, abduct_out=0.44 * k)
        ph.limb("ShroudBackMid", swing_fwd=0.24 * k)

    def anim_stagger(ph, t):
        a = t * 2.0 * math.pi
        reel = math.sin(a)
        ph.set_hips_offset(dx_r=0.08 * reel, dz_u=-0.06 + 0.04 * math.cos(a * 2.0))
        ph.torso("Spine", lean_fwd=0.28, lean_right=0.12 * reel)
        ph.torso("Chest", lean_fwd=0.24, turn_left=0.16 * reel)
        ph.torso("Head", lean_fwd=0.32 + 0.08 * math.sin(a * 2.0), lean_right=-0.10 * reel)
        ph.jaw_open(0.24 + 0.08 * abs(reel))
        ph.limb("UpperArm_R", swing_fwd=0.22 + 0.14 * reel, abduct_out=0.28)
        ph.limb("ForeArm_R", swing_fwd=0.12)
        ph.limb("UpperArm_L", swing_fwd=0.18 - 0.14 * reel, abduct_out=0.30)
        ph.limb("ForeArm_L", swing_fwd=0.18)

    def anim_death(ph, t):
        shriek = math.sin(min(1.0, t / 0.35) * math.pi * 0.5) if t < 0.35 else max(0.0, 1.0 - (t - 0.35) / 0.25)
        collapse = max(0.0, min(1.0, (t - 0.28) / 0.72)) ** 1.3
        ph.set_hips_offset(dy_f=-0.18 * shriek - 0.10 * collapse, dz_u=0.14 * shriek - 0.06 * collapse)
        ph.torso("Spine", lean_fwd=-0.38 * shriek + 0.44 * collapse)
        ph.torso("Chest", lean_fwd=-0.32 * shriek + 0.38 * collapse, lean_right=0.18 * collapse)
        ph.torso("Head", lean_fwd=-0.42 * shriek + 0.48 * collapse)
        ph.jaw_open(0.62 * shriek + 0.34 * collapse)
        ph.limb("UpperArm_R", swing_fwd=0.72 * shriek - 0.10 * collapse, abduct_out=0.88 * shriek + 0.38 * collapse)
        ph.limb("UpperArm_L", swing_fwd=0.72 * shriek - 0.08 * collapse, abduct_out=0.88 * shriek + 0.34 * collapse)
        ph.limb("ShroudBackTop", swing_fwd=-0.22 * shriek + 0.18 * collapse)
        ph.limb("ShroudBackMid", swing_fwd=-0.30 * shriek + 0.26 * collapse)

    clips = [
        ("Idle", 3.6, anim_idle, 19),
        ("Windup", 1.1, anim_windup, 11),
        ("Strike", 0.8, anim_strike, 11),
        ("Hurt", 0.65, anim_hurt, 9),
        ("Stagger", 1.4, anim_stagger, 13),
        ("Death", 1.3, anim_death, 13),
    ]
    for cn, dur, fn, nk in clips:
        create_action_nla(arm_obj, cn, dur, s, SPECTRE_DEFORM, fn, n_keys=nk, fwd=fwd)
        enforce_ground_clearance(arm_obj, cn, GROUND_MIN_Y)

    rep = export_and_verify("enemy_spectre_voile", arm_obj, SPECTRE_DEFORM + SPECTRE_SOCKETS, [c[0] for c in clips], WEBP_QUALITY_SPECTRE)
    if render_preview:
        os.makedirs(PREVIEW_DIR, exist_ok=True)
        p = os.path.join(PREVIEW_DIR, "spectre.png")
        render_preview_shot(p, (1.45 * rgt, 3.60 * fwd, 1.48), (0.0, 0.0, 1.24), frame=14, lens=36.0, accent_col=(0.30, 0.95, 0.88))
        rep["preview"] = p
    return rep


# =============================================================================
# CREATURE 2: OMBRE D'YS (`enemy_ombre_ys.glb`, height ~2.30m)
# =============================================================================
OMBRE_DEFORM = [
    "Root", "Hips", "Spine", "Spine1", "Chest", "Neck", "Head", "Jaw",
    "Shoulder_L", "UpperArm_L", "ForeArm_L", "Hand_L",
    "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R",
    "ShroudFront_L", "ShroudFront_R",
    "ShroudBackTop", "ShroudBackMid", "ShroudBackHem",
    "Kelp_L", "Kelp_R", "KelpBack",
]
OMBRE_SOCKETS = ["WeaponSocket"]


def build_ombre_scythe(arm_obj, j, fwd, rgt, mats):
    """Iconic long curved spectral scythe angled diagonally so the sweeping
    crescent blade & glowing cyan runes silhouette unmistakably from front/3/4!"""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    p_grip = j["weapon_socket"]
    # Tilt shaft outward-upward-back cleanly; blade sweeps INWARD/FORWARD/DOWN above shoulder!
    shaft_dir = Vector((0.36 * rgt, -0.06 * fwd, 0.93)).normalized()
    p_bot = p_grip - shaft_dir * 0.92
    p_top = p_grip + shaft_dir * 1.16
    shaft_pts = _catmull_rom([
        p_bot,
        p_grip - shaft_dir * 0.35 + Vector((0.02 * rgt, 0.01 * fwd, 0.0)),
        p_grip,
        p_grip + shaft_dir * 0.55 - Vector((0.03 * rgt, 0.01 * fwd, 0.0)),
        p_top,
    ], 14)
    _add_tube(bm, shaft_pts, [0.022 + 0.004 * math.sin(i * 1.1) for i in range(14)], n_seg=7, mat_index=0, uv_layer=uv, uv_v_scale=3.0)

    # Blade sweeps dramatically ACROSS overhead (toward character Left + slightly forward) so front view shows full crescent!
    b_up = shaft_dir
    b_fwd = Vector((-0.86 * rgt, 0.44 * fwd, 0.14))
    b_fwd = (b_fwd - b_up * b_fwd.dot(b_up)).normalized()
    b_side = b_up.cross(b_fwd).normalized()

    # Rusted anchor-iron tang collar & fluke spike
    tang_pts = _catmull_rom([p_top - b_up * 0.16, p_top, p_top + b_fwd * 0.15], 6)
    _add_tube(bm, tang_pts, [0.036, 0.044, 0.038, 0.034, 0.030, 0.025], n_seg=6, mat_index=0, uv_layer=uv)
    fl_pts = _catmull_rom([p_top - b_fwd * 0.02, p_top - b_fwd * 0.16 + b_up * 0.06, p_top - b_fwd * 0.28 - b_up * 0.05], 6)
    _add_tube(bm, fl_pts, [0.028, 0.022, 0.016, 0.012, 0.008, 0.003], n_seg=5, mat_index=0, uv_layer=uv)
    for hf in (-0.42, -0.22, -0.05):
        cp = p_top + b_up * hf
        _add_tube(bm, [cp + (b_fwd * math.cos(k / 10 * 2 * math.pi) + b_side * math.sin(k / 10 * 2 * math.pi)) * 0.035 for k in range(10)],
                  [0.009] * 10, n_seg=5, closed=True, mat_index=0, uv_layer=uv)
    # Wet kelp streamer hanging from scythe tang
    _add_ribbon(bm, uv, _catmull_rom([
        p_top - b_up * 0.10 - b_fwd * 0.02,
        p_top - b_up * 0.42 - b_fwd * 0.10 + b_side * 0.06,
        p_top - b_up * 0.78 - b_fwd * 0.18 - b_side * 0.04,
    ], 8), [0.068, 0.074, 0.064, 0.052, 0.040, 0.028, 0.018, 0.010], mat_index=3, seed=2.4)

    # Massive sweeping crescent scythe blade (~1.14m span!)
    n_arc = 16
    blade_rings = []
    for i in range(n_arc):
        t = i / (n_arc - 1)
        spine = p_top + b_fwd * (0.04 + 1.12 * t) + b_up * (0.06 + 0.16 * math.sin(t * math.pi * 0.85) - 0.56 * (t ** 2.0))
        width = 0.165 * math.sin((0.18 + 0.82 * (1.0 - t)) * math.pi * 0.5) * (1.0 - 0.82 * (t ** 2.5)) + 0.012
        thick = 0.017 * (1.0 - 0.65 * t)
        edge_dir = (-b_up * 0.90 - b_fwd * (0.30 * t)).normalized()
        mid_p = spine + edge_dir * (width * 0.44)
        edge_p = spine + edge_dir * width
        blade_rings.append((
            bm.verts.new(spine + b_side * thick),
            bm.verts.new(mid_p + b_side * (thick * 0.55)),
            bm.verts.new(edge_p),
            bm.verts.new(mid_p - b_side * (thick * 0.55)),
            bm.verts.new(spine - b_side * thick),
        ))
    for i in range(n_arc - 1):
        v0, v1 = i / (n_arc - 1), (i + 1) / (n_arc - 1)
        r0, r1 = blade_rings[i], blade_rings[i + 1]
        for k in range(5):
            kn = (k + 1) % 5
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.material_index = 1
            f.smooth = True
            f.loops[0][uv].uv = (k / 4.0, v0)
            f.loops[1][uv].uv = (kn / 4.0, v0)
            f.loops[2][uv].uv = (kn / 4.0, v1)
            f.loops[3][uv].uv = (k / 4.0, v1)

    # Glowing cyan crescent rune bands proud on BOTH faces of blade!
    for sgn in (1.0, -1.0):
        pts_rune = []
        for i in range(1, n_arc - 2):
            t = i / (n_arc - 1)
            spine = p_top + b_fwd * (0.04 + 1.12 * t) + b_up * (0.06 + 0.16 * math.sin(t * math.pi * 0.85) - 0.56 * (t ** 2.0))
            width = 0.165 * math.sin((0.18 + 0.82 * (1.0 - t)) * math.pi * 0.5) * (1.0 - 0.82 * (t ** 2.5)) + 0.012
            edge_dir = (-b_up * 0.90 - b_fwd * (0.30 * t)).normalized()
            pts_rune.append(spine + edge_dir * (width * 0.44) + b_side * (sgn * (0.016 * (1.0 - 0.65 * t) + 0.003)))
        _add_ribbon(bm, uv, pts_rune, [0.056 * (1.0 - 0.42 * (i / max(1, len(pts_rune) - 1))) for i in range(len(pts_rune))],
                    mat_index=2, jag_tip=False, twist_fn=lambda tv: 0.0, ref_normal=b_side * sgn, uv_v_scale=1.0, uv_u_scale=1.0)

    scythe_obj = finalize_mesh("Ombre_SpectralScythe", bm, [mats["iron"], mats["blade"], mats["blade_runes"], mats["kelp"]], subsurf_levels=0)
    bind_rigid(scythe_obj, arm_obj, "Hand_R")
    return scythe_obj


def build_ombre(tex_map, render_preview=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 109

    s = 1.0
    fwd, rgt = -1.0, -1.0

    mats = {
        "shroud": make_pbr_mat("Ombre_Shroud", tex_map, "drowned_shroud", roughness_val=-1.0, normal_strength=1.20, double_sided=True),
        "kelp": make_pbr_mat("Ombre_Kelp", tex_map, "wet_kelp", roughness_val=-1.0, normal_strength=1.30, double_sided=True),
        "bone": make_pbr_mat("Ombre_Bone", tex_map, "drowned_bone", roughness_val=-1.0, normal_strength=1.28),
        "iron": make_pbr_mat("Ombre_AnchorIron", tex_map, "anchor_iron", metallic_val=-1.0, roughness_val=-1.0, normal_strength=1.18),
        "blade": make_pbr_mat("Ombre_ScytheBlade", tex_map, "scythe_blade", metallic_val=-1.0, roughness_val=-1.0, normal_strength=1.10),
        "blade_runes": make_emissive_mat("Ombre_ScytheRunes_Emissive", tex_map, "scythe_blade_emissive", color_lin=CYAN_LIN, strength=2.9),
        "eyes": make_emissive_mat("Ombre_Eyes_Emissive", tex_map, "cyan_fissure_emissive", color_lin=CYAN_LIN, strength=2.8),
    }

    j = {
        "root": Vector((0, 0, 0.0)),
        "hips": Vector((0, 0.01 * fwd, 1.08)),
        "spine": Vector((0, 0.00 * fwd, 1.27)),
        "spine1": Vector((0, -0.02 * fwd, 1.46)),
        "chest": Vector((0, 0.01 * fwd, 1.66)),
        "neck": Vector((0, 0.05 * fwd, 1.86)),
        "head": Vector((0, 0.09 * fwd, 1.96)),
        "head_top": Vector((0, 0.07 * fwd, 2.22)),
        "jaw": Vector((0, 0.07 * fwd, 1.92)),
    }
    for tag, side in (("R", 1.0), ("L", -1.0)):
        sx = side * rgt
        j[f"sh_{tag}"] = Vector((sx * 0.09, 0.01 * fwd, 1.80))
        j[f"ua_{tag}"] = Vector((sx * 0.27, 0.02 * fwd, 1.75))
        j[f"fa_{tag}"] = Vector((sx * 0.42, 0.16 * fwd, 1.44))
        j[f"ha_{tag}"] = Vector((sx * 0.42, 0.36 * fwd, 1.20))
        j[f"ha_tip_{tag}"] = Vector((sx * 0.42, 0.48 * fwd, 1.12))
    j["weapon_socket"] = j["ha_R"].lerp(j["ha_tip_R"], 0.48)

    arm_data = bpy.data.armatures.new("Ombre_ArmatureData")
    arm_obj = bpy.data.objects.new("enemy_ombre_ys_Armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    _add_edit_bone(eb, "Root", j["root"], Vector((0, 0, 0.20)))
    _add_edit_bone(eb, "Hips", j["hips"], j["spine"], "Root")
    _add_edit_bone(eb, "Spine", j["spine"], j["spine1"], "Hips", True)
    _add_edit_bone(eb, "Spine1", j["spine1"], j["chest"], "Spine", True)
    _add_edit_bone(eb, "Chest", j["chest"], j["neck"], "Spine1", True)
    _add_edit_bone(eb, "Neck", j["neck"], j["head"], "Chest", True)
    _add_edit_bone(eb, "Head", j["head"], j["head_top"], "Neck", True)
    _add_edit_bone(eb, "Jaw", j["jaw"], j["jaw"] + Vector((0, 0.09 * fwd, -0.09)), "Head")
    for tag, side in (("L", -1.0), ("R", 1.0)):
        _add_edit_bone(eb, f"Shoulder_{tag}", j[f"sh_{tag}"], j[f"ua_{tag}"], "Chest")
        _add_edit_bone(eb, f"UpperArm_{tag}", j[f"ua_{tag}"], j[f"fa_{tag}"], f"Shoulder_{tag}", True)
        _add_edit_bone(eb, f"ForeArm_{tag}", j[f"fa_{tag}"], j[f"ha_{tag}"], f"UpperArm_{tag}", True)
        _add_edit_bone(eb, f"Hand_{tag}", j[f"ha_{tag}"], j[f"ha_tip_{tag}"], f"ForeArm_{tag}", True)
        _add_edit_bone(eb, f"ShroudFront_{tag}", Vector((side * rgt * 0.20, 0.12 * fwd, 1.14)), Vector((side * rgt * 0.28, 0.09 * fwd, 0.24)), "Hips")
        _add_edit_bone(eb, f"Kelp_{tag}", Vector((side * rgt * 0.28, 0.04 * fwd, 1.68)), Vector((side * rgt * 0.42, -0.08 * fwd, 0.70)), "Chest")
    _add_edit_bone(eb, "ShroudBackTop", Vector((0, -0.14 * fwd, 1.72)), Vector((0, -0.22 * fwd, 1.22)), "Chest")
    _add_edit_bone(eb, "ShroudBackMid", Vector((0, -0.22 * fwd, 1.22)), Vector((0, -0.32 * fwd, 0.66)), "ShroudBackTop", True)
    _add_edit_bone(eb, "ShroudBackHem", Vector((0, -0.32 * fwd, 0.66)), Vector((0, -0.44 * fwd, 0.16)), "ShroudBackMid", True)
    _add_edit_bone(eb, "KelpBack", Vector((0, -0.18 * fwd, 1.46)), Vector((0, -0.36 * fwd, 0.42)), "Chest")
    _add_edit_bone(eb, "WeaponSocket", j["weapon_socket"], j["weapon_socket"] + Vector((0, 0.12 * fwd, 0)), "Hand_R", False, deform=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    skull_c = j["head"] + Vector((0.0, 0.03 * fwd, 0.07))
    build_skull_and_jaw("Ombre", skull_c, 1.04, fwd, rgt, mats["bone"], mats["eyes"], arm_obj, eye_scale=1.15, jaw_scale=0.95, barnacles=True)
    build_ribcage_and_spine("Ombre", j, 0.96, fwd, rgt, rib_width=0.98, rib_depth=0.96, n_ribs=7, mat_bone=mats["bone"], arm_obj=arm_obj, barnacles=True)
    build_skeletal_arms("Ombre", j, 0.96, fwd, rgt, mats["bone"], mats["shroud"], arm_obj, arm_scale=0.96, grip_r=0.84, grip_l=0.52, talon_len=1.46, sleeve_drop=0.22)
    build_gothic_hood("Ombre_Hood", skull_c, j["neck"], 1.08, fwd, rgt, mats["shroud"], mats["kelp"], arm_obj, width_m=1.02, height_m=1.00, deep_fwd=1.16, peak_back=1.55)

    # Dark inner drenched burial wrap core (eliminates floating ribcage gap!)
    build_inner_void_skirt("Ombre_InnerWrap", 1.24, 0.22, 0.17, 0.13, 0.28, 0.24, fwd, rgt, mats["shroud"], arm_obj,
                           ["Hips", "ShroudFront_L", "ShroudFront_R", "ShroudBackMid", "ShroudBackHem"])

    # Salt-crusted burial wraps & tattered skirt (snug diagonal linen strips instead of chunky donuts!)
    bm_wr = bmesh.new()
    uv_wr = bm_wr.loops.layers.uv.new("UVMap")
    n_u, n_v = 24, 11
    grid = []
    for iv in range(n_v):
        tv = iv / (n_v - 1)
        z_base = 1.76 - tv * 1.56
        rx = 0.24 + 0.16 * (tv ** 1.1)
        ryf = 0.18 + 0.06 * tv
        ryb = 0.20 + 0.26 * (tv ** 1.3)
        row = []
        for iu in range(n_u):
            tu = iu / (n_u - 1)
            open_h = 0.13 + 0.15 * min(1.0, tv * 1.3)
            ang = open_h * math.pi + tu * (2.0 - 2.0 * open_h) * math.pi
            sa, ca = math.sin(ang), math.cos(ang)
            fold = 0.026 * math.sin(tu * 11.0 * math.pi + tv * 2.4)
            jag = (0.12 + 0.16 * abs(math.sin(tu * 7.5 * math.pi))) * (tv ** 2.4)
            row.append(bm_wr.verts.new((sa * (rx + fold) * rgt, (ca * (ryf if ca >= 0 else ryb) - 0.08 * (tv ** 1.5)) * fwd, max(0.14, z_base + jag))))
        grid.append(row)
    for iv in range(n_v - 1):
        for iu in range(n_u - 1):
            f = bm_wr.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_wr].uv = (iu / (n_u - 1) * 2.0, 1.0 - iv / (n_v - 1))
            f.loops[1][uv_wr].uv = ((iu + 1) / (n_u - 1) * 2.0, 1.0 - iv / (n_v - 1))
            f.loops[2][uv_wr].uv = ((iu + 1) / (n_u - 1) * 2.0, 1.0 - (iv + 1) / (n_v - 1))
            f.loops[3][uv_wr].uv = (iu / (n_u - 1) * 2.0, 1.0 - (iv + 1) / (n_v - 1))
    # Snug overlapping flat mummy-wrap bandage ribbons across waist
    for idx_b, (zw, tilt) in enumerate(((1.18, 0.06), (1.06, -0.07), (0.94, 0.05))):
        pts_b = [Vector((math.cos(k / 16 * 2 * math.pi) * 0.185, math.sin(k / 16 * 2 * math.pi) * 0.148, zw + tilt * math.cos(k / 16 * 2 * math.pi))) for k in range(17)]
        _add_ribbon(bm_wr, uv_wr, pts_b, [0.095] * 17, twist_fn=lambda tv: 0.0, mat_index=0, jag_tip=False,
                    ref_normal=Vector((0, 0, 1)), uv_v_scale=2.0, uv_u_scale=0.6)
    wraps_obj = finalize_mesh("Ombre_BurialWraps", bm_wr, [mats["shroud"]], subsurf_levels=1, solidify_thickness=0.012)
    bind_chain(wraps_obj, arm_obj, ["Chest", "Spine1", "Hips", "ShroudFront_L", "ShroudFront_R", "ShroudBackTop", "ShroudBackMid", "ShroudBackHem"], falloff=0.34)

    # Slick undulating wet abyssal kelp ribbons draped broadly around shoulders & curling off hem
    bm_kp = bmesh.new()
    uv_kp = bm_kp.loops.layers.uv.new("UVMap")
    for k in range(10):
        ang = (0.20 + 1.60 * (k / 9.0)) * math.pi
        sa, ca = math.sin(ang), math.cos(ang)
        z_top = 1.80 if k in (1, 2, 7, 8) else 1.68
        z_end = 0.11 + 0.16 * ((k * 3) % 5) / 4.0
        pts = _catmull_rom([
            (sa * 0.24 * rgt, ca * 0.17 * fwd, z_top),
            (sa * 0.36 * rgt, (ca * 0.24 - 0.06) * fwd, 1.15),
            (sa * 0.44 * rgt, (ca * 0.36 - 0.18) * fwd, 0.56),
            (sa * (0.50 + 0.06 * math.sin(k)) * rgt, (ca * 0.46 - 0.26) * fwd, z_end),
        ], 12)
        w = [0.082 + 0.048 * math.sin(i / 11.0 * math.pi) - 0.06 * (i / 11.0) ** 2 for i in range(12)]
        _add_ribbon(bm_kp, uv_kp, pts, w, twist_fn=lambda tv, kk=k: 0.9 * math.sin(tv * 4.8 + kk), mat_index=0, seed=k * 0.9)
    _add_ribbon(bm_kp, uv_kp, _catmull_rom([
        (-0.24 * rgt, 0.06 * fwd, 1.82),
        (-0.08 * rgt, 0.16 * fwd, 1.54),
        (0.14 * rgt, 0.18 * fwd, 1.22),
        (0.28 * rgt, 0.10 * fwd, 0.90),
    ], 10), [0.085] * 10, twist_fn=lambda tv: 0.35 * tv, mat_index=0)
    kelp_obj = finalize_mesh("Ombre_WetKelp", bm_kp, [mats["kelp"]], subsurf_levels=0, solidify_thickness=0.008)
    bind_chain(kelp_obj, arm_obj, ["Chest", "Hips", "Kelp_L", "Kelp_R", "KelpBack", "ShroudBackMid", "ShroudBackHem"], falloff=0.36)

    # Rusted anchor shackles on both wrists
    bm_shk = bmesh.new()
    uv_shk = bm_shk.loops.layers.uv.new("UVMap")
    for tag in ("R", "L"):
        pw = j[f"ha_{tag}"]
        _add_tube(bm_shk, [pw + Vector((math.cos(k / 10 * 2 * math.pi) * 0.048, math.sin(k / 10 * 2 * math.pi) * 0.048, 0.0)) for k in range(10)],
                  [0.015] * 10, n_seg=6, closed=True, mat_index=0, uv_layer=uv_shk)
    _add_chain_between(bm_shk, uv_shk, [j["ha_L"], j["ha_L"] + Vector((0.04 * rgt, 0.04 * fwd, -0.22)), j["ha_L"] + Vector((0.02 * rgt, -0.02 * fwd, -0.44))], 8, 0.025, 0.007, 0)
    shk_obj = finalize_mesh("Ombre_AnchorShackles", bm_shk, [mats["iron"]], subsurf_levels=0, uv_mode="box")
    bind_chain(shk_obj, arm_obj, ["Hand_L", "ForeArm_L", "Hand_R", "ForeArm_R"], falloff=0.22)

    build_ombre_scythe(arm_obj, j, fwd, rgt, mats)

    def anim_idle(ph, t):
        a = t * 2.0 * math.pi
        br, sw = math.sin(a), math.sin(a * 2.0 + 0.4)
        ph.set_hips_offset(dx_r=0.05 * math.sin(a), dy_f=0.03 * math.cos(a), dz_u=0.06 * br)
        ph.torso("Spine", lean_fwd=0.10 + 0.03 * br, lean_right=0.04 * sw)
        ph.torso("Chest", lean_fwd=0.08 + 0.03 * br, turn_left=-0.05 + 0.04 * br)
        ph.torso("Head", lean_fwd=-0.06 + 0.04 * br, turn_left=0.06 * sw)
        ph.jaw_open(0.08 + 0.04 * max(0.0, br))
        ph.limb("UpperArm_R", swing_fwd=0.18 + 0.05 * br, abduct_out=0.08)
        ph.limb("ForeArm_R", swing_fwd=0.34 + 0.05 * math.sin(a + 0.5))
        ph.limb("UpperArm_L", swing_fwd=0.30 - 0.08 * br, abduct_out=0.10)
        ph.limb("ForeArm_L", swing_fwd=0.40, abduct_out=-0.16)
        ph.limb("Kelp_L", swing_fwd=-0.06 + 0.10 * math.sin(a + 0.8), abduct_out=0.08 * br)
        ph.limb("Kelp_R", swing_fwd=-0.06 - 0.10 * math.sin(a + 1.2), abduct_out=0.08 * br)
        ph.limb("KelpBack", swing_fwd=-0.10 + 0.14 * math.sin(a + 1.6))

    def anim_windup(ph, t):
        e = math.sin(min(1.0, t * 1.15) * math.pi * 0.5)
        ph.set_hips_offset(dx_r=0.10 * e, dy_f=-0.14 * e, dz_u=0.12 * e)
        ph.torso("Spine", lean_fwd=-0.14 * e, turn_left=-0.32 * e)
        ph.torso("Chest", lean_fwd=-0.18 * e, turn_left=-0.36 * e)
        ph.torso("Head", lean_fwd=-0.18 * e, turn_left=0.32 * e)
        ph.jaw_open(0.46 * e)
        ph.limb("UpperArm_R", swing_fwd=0.88 * e, abduct_out=0.68 * e, twist_in=-0.42 * e)
        ph.limb("ForeArm_R", swing_fwd=0.32 * e)
        ph.limb("Hand_R", swing_fwd=-0.26 * e)
        ph.limb("UpperArm_L", swing_fwd=0.40 * e, abduct_out=0.44 * e)
        ph.limb("KelpBack", swing_fwd=0.22 * e)

    def anim_strike(ph, t):
        lunge = math.sin(min(1.0, t * 2.1) * math.pi * 0.5) if t < 0.45 else max(0.0, 1.0 - (t - 0.45) / 0.55)
        ph.set_hips_offset(dx_r=-0.12 * lunge, dy_f=0.26 * lunge, dz_u=-0.04 * lunge)
        ph.torso("Spine", lean_fwd=0.32 * lunge, turn_left=0.42 * lunge)
        ph.torso("Chest", lean_fwd=0.28 * lunge, turn_left=0.48 * lunge)
        ph.torso("Head", lean_fwd=-0.16 * lunge, turn_left=-0.26 * lunge)
        ph.jaw_open(0.42 * lunge)
        ph.limb("UpperArm_R", swing_fwd=1.22 * lunge, abduct_out=-0.52 * lunge, twist_in=0.58 * lunge)
        ph.limb("ForeArm_R", swing_fwd=0.56 * lunge)
        ph.limb("Hand_R", swing_fwd=0.32 * lunge)
        ph.limb("UpperArm_L", swing_fwd=0.48 * lunge, abduct_out=0.40 * lunge)
        ph.limb("KelpBack", swing_fwd=-0.34 * lunge)

    def anim_hurt(ph, t):
        k = math.sin(t * math.pi)
        ph.set_hips_offset(dy_f=-0.20 * k, dz_u=0.05 * k)
        ph.torso("Spine", lean_fwd=-0.26 * k, lean_right=-0.14 * k)
        ph.torso("Chest", lean_fwd=-0.20 * k, turn_left=-0.22 * k)
        ph.torso("Head", lean_fwd=-0.24 * k, turn_left=-0.30 * k)
        ph.jaw_open(0.32 * k)
        ph.limb("UpperArm_R", swing_fwd=0.18 * k, abduct_out=0.54 * k)
        ph.limb("UpperArm_L", swing_fwd=0.46 * k, abduct_out=0.44 * k)

    def anim_stagger(ph, t):
        a = t * 2.0 * math.pi
        rl = math.sin(a)
        ph.set_hips_offset(dx_r=0.08 * rl, dz_u=-0.05 + 0.04 * math.cos(a * 2.0))
        ph.torso("Spine", lean_fwd=0.26, lean_right=0.14 * rl)
        ph.torso("Chest", lean_fwd=0.22, turn_left=0.18 * rl)
        ph.torso("Head", lean_fwd=0.30 + 0.08 * math.sin(a * 2.0))
        ph.jaw_open(0.22)
        ph.limb("UpperArm_R", swing_fwd=0.08 + 0.10 * rl, abduct_out=0.34)
        ph.limb("ForeArm_R", swing_fwd=0.12)
        ph.limb("UpperArm_L", swing_fwd=0.20 - 0.14 * rl, abduct_out=0.28)

    def anim_death(ph, t):
        shriek = math.sin(min(1.0, t / 0.35) * math.pi * 0.5) if t < 0.35 else max(0.0, 1.0 - (t - 0.35) / 0.25)
        col = max(0.0, min(1.0, (t - 0.28) / 0.72)) ** 1.3
        ph.set_hips_offset(dy_f=-0.16 * shriek - 0.08 * col, dz_u=0.12 * shriek - 0.04 * col)
        ph.torso("Spine", lean_fwd=-0.34 * shriek + 0.42 * col)
        ph.torso("Chest", lean_fwd=-0.30 * shriek + 0.34 * col, lean_right=-0.16 * col)
        ph.torso("Head", lean_fwd=-0.38 * shriek + 0.44 * col)
        ph.jaw_open(0.56 * shriek + 0.28 * col)
        ph.limb("UpperArm_R", swing_fwd=0.60 * shriek - 0.16 * col, abduct_out=0.76 * shriek + 0.42 * col)
        ph.limb("UpperArm_L", swing_fwd=0.68 * shriek - 0.10 * col, abduct_out=0.84 * shriek + 0.32 * col)

    clips = [
        ("Idle", 3.6, anim_idle, 19),
        ("Windup", 1.1, anim_windup, 11),
        ("Strike", 0.85, anim_strike, 11),
        ("Hurt", 0.65, anim_hurt, 9),
        ("Stagger", 1.4, anim_stagger, 13),
        ("Death", 1.3, anim_death, 13),
    ]
    for cn, dur, fn, nk in clips:
        create_action_nla(arm_obj, cn, dur, s, OMBRE_DEFORM, fn, n_keys=nk, fwd=fwd)
        enforce_ground_clearance(arm_obj, cn, GROUND_MIN_Y)

    rep = export_and_verify("enemy_ombre_ys", arm_obj, OMBRE_DEFORM + OMBRE_SOCKETS, [c[0] for c in clips], WEBP_QUALITY_OMBRE)
    if render_preview:
        os.makedirs(PREVIEW_DIR, exist_ok=True)
        p = os.path.join(PREVIEW_DIR, "ombre.png")
        render_preview_shot(p, (1.55 * rgt, 4.35 * fwd, 1.56), (0.05 * rgt, 0.0, 1.38), frame=16, lens=32.0, accent_col=(0.24, 0.88, 0.86))
        rep["preview"] = p
    return rep


# =============================================================================
# CREATURE 3: BOSS LE SONNEUR ENGLOUTI D'YS (`boss_sonneur_ys.glb`, height ~3.35m)
# =============================================================================
BOSS_DEFORM = [
    "Root", "Hips", "Spine", "Spine1", "Chest", "Neck", "Head", "Jaw",
    "Shoulder_L", "UpperArm_L", "ForeArm_L", "Hand_L",
    "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R",
    "CassockFront_L", "CassockFront_R",
    "CassockBackTop", "CassockBackMid", "CassockBackHem",
    "Mantle_L", "Mantle_R", "ChainSway",
    "BellPivot", "BellClapper",
]
BOSS_SOCKETS = ["LanternSocket", "WeaponSocket", "BackWeaponSocket"]


def build_boss_cathedral_bell(arm_obj, j, fwd, rgt, mats):
    """Colossal cracked verdigris bronze cathedral bell with embossed 3D Celtic frieze
    beads, razor-sharp branched fracture seams (`Boss_BellCracks_P2Emissive`), and
    heavy articulated iron clapper (`BellClapper`)."""
    bell_top = j["bell_pivot"]
    bell_h = 0.96
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")

    prof = [
        (0.00, 0.045), (0.03, 0.148), (0.10, 0.218), (0.19, 0.238),
        (0.24, 0.256),  # embossed upper Celtic frieze band bead!
        (0.29, 0.242), (0.44, 0.255), (0.60, 0.288), (0.72, 0.336),
        (0.79, 0.402),  # embossed lower frieze band bead!
        (0.84, 0.398), (0.89, 0.432), (0.96, 0.424), (1.00, 0.388),
        (0.92, 0.344), (0.62, 0.238), (0.24, 0.198), (0.14, 0.060),
    ]
    n_seg = 32
    rings = []
    for hf, rr in prof:
        z = bell_top.z - hf * bell_h
        rings.append([bm.verts.new((bell_top.x + math.cos(k / n_seg * 2.0 * math.pi) * rr, bell_top.y + math.sin(k / n_seg * 2.0 * math.pi) * rr, z)) for k in range(n_seg)])
    for si in range(len(rings) - 1):
        v0 = 1.0 - min(1.0, prof[si][0])
        v1 = 1.0 - min(1.0, prof[si + 1][0])
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            f = bm.faces.new((rings[si][k], rings[si][kn], rings[si + 1][kn], rings[si + 1][k]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv].uv = (k / n_seg * 2.0, v0)
            f.loops[1][uv].uv = ((k + 1) / n_seg * 2.0, v0)
            f.loops[2][uv].uv = ((k + 1) / n_seg * 2.0, v1)
            f.loops[3][uv].uv = (k / n_seg * 2.0, v1)

    for ang in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
        lp = [bell_top + Vector((math.cos(ang) * 0.07, math.sin(ang) * 0.07, -0.02)),
              bell_top + Vector((math.cos(ang) * 0.14, math.sin(ang) * 0.14, 0.08)),
              bell_top + Vector((0.0, 0.0, 0.14))]
        _add_tube(bm, _catmull_rom(lp, 7), [0.028] * 7, n_seg=6, mat_index=0, uv_layer=uv)
    # Embossed thin bronze bead molding rings framing the carved frieze bands
    for hf, rr in ((0.18, 0.240), (0.29, 0.248), (0.74, 0.352), (0.85, 0.412)):
        zc = bell_top.z - hf * bell_h
        _add_tube(bm, [Vector((bell_top.x + math.cos(k / 32 * 2 * math.pi) * rr, bell_top.y + math.sin(k / 32 * 2 * math.pi) * rr, zc)) for k in range(32)],
                  [0.011] * 32, n_seg=5, closed=True, mat_index=0, uv_layer=uv)

    bell_obj = finalize_mesh("Boss_CathedralBell", bm, [mats["bronze_bell"]], subsurf_levels=0)
    bind_rigid(bell_obj, arm_obj, "BellPivot")

    # Razor-thin jagged branched fracture fissures inlaid tight on bell exterior (`Boss_BellCracks_P2Emissive`!)
    def outer_r(hf):
        for pi in range(12):
            if prof[pi][0] <= hf <= prof[pi + 1][0]:
                u = (hf - prof[pi][0]) / max(1e-5, prof[pi + 1][0] - prof[pi][0])
                return prof[pi][1] + (prof[pi + 1][1] - prof[pi][1]) * u
        return 0.25

    bm_ck = bmesh.new()
    uv_ck = bm_ck.loops.layers.uv.new("UVMap")
    crack_specs = [
        (math.pi * 1.48, 0.26, 0.96, 0.085, 1.0),
        (math.pi * 1.24, 0.42, 0.95, -0.075, 0.72),
        (math.pi * 1.76, 0.36, 0.92, 0.068, 0.72),
        (math.pi * 0.48, 0.30, 0.94, -0.070, 0.85),
    ]
    for base_ang, h0, h1, zig_amp, w_sc in crack_specs:
        steps = 12
        pts_c = []
        for i in range(steps):
            t = i / (steps - 1)
            hf = h0 + (h1 - h0) * t
            rr = outer_r(hf) + 0.003
            ang = base_ang + zig_amp * math.sin(t * 17.0 + base_ang) * (0.4 + 0.6 * math.cos(t * 6.0))
            pts_c.append(Vector((bell_top.x + math.cos(ang) * rr, bell_top.y + math.sin(ang) * rr, bell_top.z - hf * bell_h)))
        rads = [(0.0022 + 0.0052 * (math.sin(i / (steps - 1) * math.pi) ** 0.7)) * w_sc for i in range(steps)]
        _add_tube(bm_ck, pts_c, rads, n_seg=4, mat_index=0, uv_layer=uv_ck)
        # Sharp side lightning fork branch!
        b_idx = 5
        bf_h0 = h0 + (h1 - h0) * (b_idx / (steps - 1))
        bf_ang0 = base_ang + zig_amp * math.sin((b_idx / (steps - 1)) * 17.0 + base_ang)
        f_pts = []
        for fi in range(5):
            ft = fi / 4.0
            hf = bf_h0 + ft * 0.19
            ang = bf_ang0 + ft * (0.24 if zig_amp > 0 else -0.24) + 0.04 * math.sin(ft * 9.0)
            rr = outer_r(hf) + 0.003
            f_pts.append(Vector((bell_top.x + math.cos(ang) * rr, bell_top.y + math.sin(ang) * rr, bell_top.z - hf * bell_h)))
        _add_tube(bm_ck, f_pts, [0.0042 * w_sc, 0.0034 * w_sc, 0.0026 * w_sc, 0.0018 * w_sc, 0.0010 * w_sc], n_seg=4, mat_index=0, uv_layer=uv_ck)
    cracks_obj = finalize_mesh("Boss_BellCracks", bm_ck, [mats["bell_cracks"]], subsurf_levels=0, uv_mode="box")
    bind_rigid(cracks_obj, arm_obj, "BellPivot")

    # Heavy articulated iron clapper (`BellClapper` bone!)
    bm_cl = bmesh.new()
    uv_cl = bm_cl.loops.layers.uv.new("UVMap")
    cp_top = bell_top - Vector((0.0, 0.0, 0.16))
    cp_ball = bell_top - Vector((0.0, 0.0, bell_h * 0.96))
    cp_tip = bell_top - Vector((0.0, 0.0, bell_h * 1.12))
    _add_tube(bm_cl, [cp_top, cp_ball], [0.034, 0.044], n_seg=8, mat_index=0, uv_layer=uv_cl)
    bmesh.ops.create_icosphere(bm_cl, subdivisions=2, radius=0.112, matrix=Matrix.Translation(cp_ball) @ Matrix.Diagonal((1.0, 1.0, 1.24, 1.0)))
    _add_tube(bm_cl, [cp_ball, cp_tip], [0.050, 0.015], n_seg=6, mat_index=0, uv_layer=uv_cl)
    clapper_obj = finalize_mesh("Boss_BellClapper", bm_cl, [mats["iron"]], subsurf_levels=0, uv_mode="cylindrical")
    bind_rigid(clapper_obj, arm_obj, "BellClapper")


def build_boss(tex_map, render_preview=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 121

    s = 1.0
    fwd, rgt = -1.0, -1.0

    mats = {
        "robe": make_pbr_mat("Boss_MonkRobe", tex_map, "monk_cassock", roughness_val=-1.0, normal_strength=1.25, double_sided=True),
        "mantle": make_pbr_mat("Boss_Mantle", tex_map, "monk_mantle", roughness_val=-1.0, normal_strength=1.20, double_sided=True),
        "kelp": make_pbr_mat("Boss_Kelp", tex_map, "wet_kelp", roughness_val=-1.0, normal_strength=1.22, double_sided=True),
        "bone": make_pbr_mat("Boss_Bone", tex_map, "decayed_bone", roughness_val=-1.0, normal_strength=1.25),
        "iron": make_pbr_mat("Boss_RustedIron", tex_map, "anchor_iron", metallic_val=-1.0, roughness_val=-1.0, normal_strength=1.25),
        "yoke_wood": make_pbr_mat("Boss_YokeTimber", tex_map, "yoke_timber", roughness_val=-1.0, normal_strength=1.22),
        "bronze_bell": make_pbr_mat("Boss_BronzeBell", tex_map, "celtic_verdigris_bell", metallic_val=-1.0, roughness_val=-1.0, normal_strength=1.42, double_sided=True),
        # Phase-2 Crimson Swap Emissive Materials (`P2Emissive`, initially cyan `#4cf2df`)
        "cage_emissive": make_emissive_mat("Boss_BellCage_P2Emissive", tex_map, "cyan_fissure_emissive", color_lin=CYAN_LIN, strength=2.6),
        "bell_cracks": make_emissive_mat("Boss_BellCracks_P2Emissive", tex_map, "cyan_fissure_emissive", color_lin=CYAN_LIN, strength=3.2),
        "furnace_core": make_emissive_mat("Boss_FurnaceCore_P2Emissive", tex_map, "cyan_fissure_emissive", color_lin=CYAN_LIN, strength=2.9),
        "eyes": make_emissive_mat("Boss_Eyes_P2Emissive", tex_map, "cyan_fissure_emissive", color_lin=CYAN_LIN, strength=3.2),
    }

    j = {
        "root": Vector((0, 0, 0.0)),
        "hips": Vector((0, 0.00 * fwd, 1.48)),
        "spine": Vector((0, 0.00 * fwd, 1.78)),
        "spine1": Vector((0, -0.02 * fwd, 2.08)),
        "chest": Vector((0, 0.02 * fwd, 2.38)),
        "neck": Vector((0, 0.08 * fwd, 2.74)),
        "head": Vector((0, 0.14 * fwd, 2.86)),
        "head_top": Vector((0, 0.12 * fwd, 3.22)),
        "jaw": Vector((0, 0.12 * fwd, 2.80)),
    }
    for tag, side in (("R", 1.0), ("L", -1.0)):
        sx = side * rgt
        j[f"sh_{tag}"] = Vector((sx * 0.16, 0.02 * fwd, 2.60))
        j[f"ua_{tag}"] = Vector((sx * 0.48, 0.02 * fwd, 2.52))
        j[f"fa_{tag}"] = Vector((sx * 0.68, 0.18 * fwd, 2.00))
        j[f"ha_{tag}"] = Vector((sx * 0.72, 0.40 * fwd, 1.56))
        j[f"ha_tip_{tag}"] = Vector((sx * 0.72, 0.52 * fwd, 1.42))
    j["bell_pivot"] = j["ha_R"] + Vector((0.02 * rgt, 0.05 * fwd, -0.05))
    j["bell_clapper"] = j["bell_pivot"] - Vector((0.0, 0.0, 0.16))
    j["lantern_socket"] = j["head"] + Vector((0.0, 0.02 * fwd, 0.04))
    j["weapon_socket"] = j["bell_pivot"]
    j["back_weapon_socket"] = Vector((0.0, -0.28 * fwd, 2.48))

    arm_data = bpy.data.armatures.new("Boss_ArmatureData")
    arm_obj = bpy.data.objects.new("boss_sonneur_ys_Armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    _add_edit_bone(eb, "Root", j["root"], Vector((0, 0, 0.28)))
    _add_edit_bone(eb, "Hips", j["hips"], j["spine"], "Root")
    _add_edit_bone(eb, "Spine", j["spine"], j["spine1"], "Hips", True)
    _add_edit_bone(eb, "Spine1", j["spine1"], j["chest"], "Spine", True)
    _add_edit_bone(eb, "Chest", j["chest"], j["neck"], "Spine1", True)
    _add_edit_bone(eb, "Neck", j["neck"], j["head"], "Chest", True)
    _add_edit_bone(eb, "Head", j["head"], j["head_top"], "Neck", True)
    _add_edit_bone(eb, "Jaw", j["jaw"], j["jaw"] + Vector((0, 0.14 * fwd, -0.14)), "Head")
    for tag, side in (("L", -1.0), ("R", 1.0)):
        _add_edit_bone(eb, f"Shoulder_{tag}", j[f"sh_{tag}"], j[f"ua_{tag}"], "Chest")
        _add_edit_bone(eb, f"UpperArm_{tag}", j[f"ua_{tag}"], j[f"fa_{tag}"], f"Shoulder_{tag}", True)
        _add_edit_bone(eb, f"ForeArm_{tag}", j[f"fa_{tag}"], j[f"ha_{tag}"], f"UpperArm_{tag}", True)
        _add_edit_bone(eb, f"Hand_{tag}", j[f"ha_{tag}"], j[f"ha_tip_{tag}"], f"ForeArm_{tag}", True)
        _add_edit_bone(eb, f"CassockFront_{tag}", Vector((side * rgt * 0.30, 0.26 * fwd, 1.46)), Vector((side * rgt * 0.48, 0.28 * fwd, 0.24)), "Hips")
        _add_edit_bone(eb, f"Mantle_{tag}", Vector((side * rgt * 0.38, -0.02 * fwd, 2.58)), Vector((side * rgt * 0.66, -0.12 * fwd, 1.82)), "Chest")
    _add_edit_bone(eb, "CassockBackTop", Vector((0, -0.24 * fwd, 2.38)), Vector((0, -0.34 * fwd, 1.62)), "Chest")
    _add_edit_bone(eb, "CassockBackMid", Vector((0, -0.34 * fwd, 1.62)), Vector((0, -0.44 * fwd, 0.86)), "CassockBackTop", True)
    _add_edit_bone(eb, "CassockBackHem", Vector((0, -0.44 * fwd, 0.86)), Vector((0, -0.54 * fwd, 0.16)), "CassockBackMid", True)
    _add_edit_bone(eb, "ChainSway", Vector((0, 0.26 * fwd, 2.15)), Vector((0, 0.30 * fwd, 1.38)), "Chest")
    _add_edit_bone(eb, "BellPivot", j["bell_pivot"], j["bell_pivot"] - Vector((0, 0, 0.48)), "Hand_R", False)
    _add_edit_bone(eb, "BellClapper", j["bell_clapper"], j["bell_clapper"] - Vector((0, 0, 0.82)), "BellPivot", False)
    _add_edit_bone(eb, "LanternSocket", j["lantern_socket"], j["lantern_socket"] + Vector((0, 0, -0.12)), "Head", False, deform=False)
    _add_edit_bone(eb, "WeaponSocket", j["weapon_socket"], j["weapon_socket"] + Vector((0, 0.14 * fwd, 0)), "BellPivot", False, deform=False)
    _add_edit_bone(eb, "BackWeaponSocket", j["back_weapon_socket"], j["back_weapon_socket"] + Vector((0, -0.12 * fwd, 0.12)), "Chest", False, deform=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    skull_c = j["head"] + Vector((0.0, 0.05 * fwd, 0.10))
    build_skull_and_jaw("Boss", skull_c, 1.36, fwd, rgt, mats["bone"], mats["eyes"], arm_obj, eye_scale=1.26, jaw_scale=1.08, barnacles=True)

    # Cavernous iron-barred lantern-skull cage + recessed inner flame core (`Boss_BellCage_P2Emissive`)
    bm_cg = bmesh.new()
    uv_cg = bm_cg.loops.layers.uv.new("UVMap")
    cr_x, cr_y, cr_z = 0.24, 0.25, 0.28
    for zh, rr in ((skull_c.z - 0.16, 0.90), (skull_c.z + 0.04, 1.02), (skull_c.z + 0.22, 0.88)):
        pts = [Vector((math.cos(k / 18 * 2 * math.pi) * cr_x * rr, skull_c.y + math.sin(k / 18 * 2 * math.pi) * cr_y * rr, zh)) for k in range(18)]
        _add_tube(bm_cg, pts, [0.015] * 18, n_seg=6, closed=True, mat_index=0, uv_layer=uv_cg)
    for k in range(8):
        ang = k / 8.0 * 2.0 * math.pi + 0.39
        sa, ca = math.sin(ang), math.cos(ang)
        pts = [
            Vector((sa * cr_x * 0.88, skull_c.y + ca * cr_y * 0.88, skull_c.z - 0.20)),
            Vector((sa * cr_x * 1.04, skull_c.y + ca * cr_y * 1.04, skull_c.z + 0.04)),
            Vector((sa * cr_x * 0.82, skull_c.y + ca * cr_y * 0.82, skull_c.z + 0.28)),
            Vector((0.0, skull_c.y, skull_c.z + 0.37)),
        ]
        _add_tube(bm_cg, _catmull_rom(pts, 9), [0.012] * 9, n_seg=5, mat_index=0, uv_layer=uv_cg)
    _add_tube(bm_cg, [Vector((0.0, skull_c.y + math.cos(k / 10 * 2 * math.pi) * 0.055, skull_c.z + 0.41 + math.sin(k / 10 * 2 * math.pi) * 0.055)) for k in range(10)],
              [0.014] * 10, n_seg=5, closed=True, mat_index=0, uv_layer=uv_cg)
    cage_obj = finalize_mesh("Boss_LanternSkullCage", bm_cg, [mats["iron"]], subsurf_levels=0, uv_mode="box")
    bind_rigid(cage_obj, arm_obj, "Head")

    # Recessed atmospheric lantern core tucked strictly inside skull/cranium behind eye sockets
    bm_lf = bmesh.new()
    bmesh.ops.create_icosphere(bm_lf, subdivisions=2, radius=1.0,
                               matrix=Matrix.Translation(skull_c + Vector((0.0, -0.05 * fwd, 0.00))) @ Matrix.Diagonal((0.075, 0.075, 0.13, 1.0)))
    lf_obj = finalize_mesh("Boss_LanternCore", bm_lf, [mats["cage_emissive"]], subsurf_levels=0, uv_mode="cylindrical")
    bind_rigid(lf_obj, arm_obj, "Head")

    # Massive furnace ribcage + inner blazing cyan furnace core (`Boss_FurnaceCore_P2Emissive`)
    build_ribcage_and_spine("Boss", j, 1.40, fwd, rgt, rib_width=1.24, rib_depth=1.20, n_ribs=7, mat_bone=mats["bone"], arm_obj=arm_obj, barnacles=True)
    bm_fc = bmesh.new()
    fc_c = Vector((0.0, 0.03 * fwd, 2.18))
    bmesh.ops.create_icosphere(bm_fc, subdivisions=2, radius=1.0, matrix=Matrix.Translation(fc_c) @ Matrix.Diagonal((0.18, 0.14, 0.28, 1.0)))
    for side in (-1.0, 1.0):
        for ri, zr in enumerate((2.34, 2.18, 2.02)):
            vp = _catmull_rom([
                fc_c + Vector((side * 0.06 * rgt, 0.08 * fwd, zr - 2.18)),
                Vector((side * (0.20 - 0.02 * ri) * rgt, 0.15 * fwd, zr - 0.02)),
                Vector((side * (0.28 - 0.03 * ri) * rgt, 0.06 * fwd, zr - 0.06)),
            ], 6)
            _add_tube(bm_fc, vp, [0.024, 0.020, 0.017, 0.014, 0.010, 0.004], n_seg=5)
    fc_obj = finalize_mesh("Boss_FurnaceCore", bm_fc, [mats["furnace_core"]], subsurf_levels=0, uv_mode="cylindrical")
    bind_chain(fc_obj, arm_obj, ["Spine1", "Chest"], falloff=0.28)

    # Beefy monastic skeletal arms + hanging bell sleeves + bolted iron pauldrons & forearm vambraces!
    build_skeletal_arms("Boss", j, 1.28, fwd, rgt, mats["bone"], mats["robe"], arm_obj, arm_scale=1.34, grip_r=0.88, grip_l=0.52, talon_len=1.30, sleeve_drop=0.38)
    bm_wk = bmesh.new()
    uv_wk = bm_wk.loops.layers.uv.new("UVMap")
    for tag, side in (("R", 1.0), ("L", -1.0)):
        # Heavy forearm rusted-iron vambrace cuff & wrist shackle
        pf, ph_p = j[f"fa_{tag}"], j[f"ha_{tag}"]
        for frac, rr, w_b in ((0.42, 0.095, 0.026), (0.68, 0.088, 0.024), (0.98, 0.092, 0.028)):
            cp = pf.lerp(ph_p, frac)
            _add_tube(bm_wk, [cp + Vector((math.cos(k / 12 * 2 * math.pi) * rr, math.sin(k / 12 * 2 * math.pi) * rr, 0.0)) for k in range(12)],
                      [w_b] * 12, n_seg=6, closed=True, mat_index=0, uv_layer=uv_wk)
        # Bolted iron shoulder pauldron dome!
        p_ua = j[f"ua_{tag}"]
        pm = Matrix.Translation(p_ua + Vector((side * 0.03 * rgt, 0.0, 0.08))) @ Euler((0.0, side * 0.42 * rgt, 0.0)).to_matrix().to_4x4() @ Matrix.Diagonal((0.20, 0.22, 0.14, 1.0))
        rp = bmesh.ops.create_icosphere(bm_wk, subdivisions=2, radius=1.0, matrix=pm)
        for v in rp["verts"]:
            if v.co.z < p_ua.z + 0.02:
                v.co.z = p_ua.z + 0.02
    shk_obj = finalize_mesh("Boss_IronArmour", bm_wk, [mats["iron"]], subsurf_levels=0, uv_mode="box")
    bind_chain(shk_obj, arm_obj, ["Shoulder_L", "UpperArm_L", "ForeArm_L", "Hand_L", "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R"], falloff=0.28)

    # Snug towering abbey hood framing the iron-barred skull cage
    build_gothic_hood("Boss_AbbeyHood", skull_c, j["neck"], 1.50, fwd, rgt, mats["mantle"], mats["robe"], arm_obj, width_m=1.04, height_m=1.10, deep_fwd=1.00, peak_back=1.42)

    # Recessed dark inner abbey skirt (eliminates floating empty void under ribcage!)
    build_inner_void_skirt("Boss_InnerCassock", 1.56, 0.16, 0.34, 0.26, 0.62, 0.48, fwd, rgt, mats["robe"], arm_obj,
                           ["Hips", "CassockFront_L", "CassockFront_R", "CassockBackMid", "CassockBackHem"])

    # Heavy wide-flared barnacled monastic abbey cassock (imposing cathedral silhouette!)
    bm_cs = bmesh.new()
    uv_cs = bm_cs.loops.layers.uv.new("UVMap")
    n_u, n_v = 30, 12
    grid = []
    for iv in range(n_v):
        tv = iv / (n_v - 1)
        z_base = 2.66 - tv * 2.52
        rx = 0.46 + 0.40 * (tv ** 1.15)
        ryf = 0.34 + 0.28 * (tv ** 1.1)
        ryb = 0.36 + 0.38 * (tv ** 1.2)
        row = []
        for iu in range(n_u):
            tu = iu / (n_u - 1)
            open_h = 0.14 if tv < 0.44 else (0.14 + 0.04 * (tv - 0.44))
            ang = open_h * math.pi + tu * (2.0 - 2.0 * open_h) * math.pi
            sa, ca = math.sin(ang), math.cos(ang)
            fold = 0.052 * math.sin(tu * 13.0 * math.pi) * (0.2 + 0.8 * tv) + 0.020 * math.cos(tu * 19.0 * math.pi) * tv
            jag = (0.06 + 0.10 * abs(math.sin(tu * 11.0 * math.pi + 0.4))) * (tv ** 3.2)
            row.append(bm_cs.verts.new((sa * (rx + fold) * rgt, (ca * (ryf if ca >= 0 else ryb) + fold * 0.6) * fwd, max(0.07, z_base + jag))))
        grid.append(row)
    for iv in range(n_v - 1):
        for iu in range(n_u - 1):
            f = bm_cs.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_cs].uv = (iu / (n_u - 1) * 2.4, 1.0 - iv / (n_v - 1))
            f.loops[1][uv_cs].uv = ((iu + 1) / (n_u - 1) * 2.4, 1.0 - iv / (n_v - 1))
            f.loops[2][uv_cs].uv = ((iu + 1) / (n_u - 1) * 2.4, 1.0 - (iv + 1) / (n_v - 1))
            f.loops[3][uv_cs].uv = (iu / (n_u - 1) * 2.4, 1.0 - (iv + 1) / (n_v - 1))
    cassock_obj = finalize_mesh("Boss_AbbeyCassock", bm_cs, [mats["robe"]], subsurf_levels=1, solidify_thickness=0.024)
    bind_chain(cassock_obj, arm_obj, ["Chest", "Spine1", "Hips", "CassockFront_L", "CassockFront_R", "CassockBackTop", "CassockBackMid", "CassockBackHem"], falloff=0.48)

    # Tattered abbey shoulder mantle + heavy wet kelp drapes
    bm_mt = bmesh.new()
    uv_mt = bm_mt.loops.layers.uv.new("UVMap")
    nu_m, nv_m = 24, 7
    mg = []
    for iv in range(nv_m):
        tv = iv / (nv_m - 1)
        row = []
        for iu in range(nu_m):
            tu = iu / (nu_m - 1)
            ang = 0.16 * math.pi + tu * 1.68 * math.pi
            sa, ca = math.sin(ang), math.cos(ang)
            rx = 0.48 + 0.36 * tv
            ry = 0.34 + 0.24 * tv
            jag = 0.18 * abs(math.sin(tu * 9.0 * math.pi)) * (tv ** 2.0)
            row.append(bm_mt.verts.new((sa * rx * rgt, (ca * ry - 0.08 * tv) * fwd, 2.70 - 0.96 * tv + jag)))
        mg.append(row)
    for iv in range(nv_m - 1):
        for iu in range(nu_m - 1):
            f = bm_mt.faces.new((mg[iv][iu], mg[iv][iu + 1], mg[iv + 1][iu + 1], mg[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_mt].uv = (iu / (nu_m - 1) * 2.0, 1.0 - iv / (nv_m - 1))
            f.loops[1][uv_mt].uv = ((iu + 1) / (nu_m - 1) * 2.0, 1.0 - iv / (nv_m - 1))
            f.loops[2][uv_mt].uv = ((iu + 1) / (nu_m - 1) * 2.0, 1.0 - (iv + 1) / (nv_m - 1))
            f.loops[3][uv_mt].uv = (iu / (nu_m - 1) * 2.0, 1.0 - (iv + 1) / (nv_m - 1))
    for k in range(8):
        ang = (0.28 + 1.44 * (k / 7.0)) * math.pi
        sa, ca = math.sin(ang), math.cos(ang)
        z_end = 0.14 + 0.26 * (k % 3)
        pts = _catmull_rom([
            (sa * 0.58 * rgt, ca * 0.36 * fwd, 2.02),
            (sa * 0.72 * rgt, (ca * 0.44 - 0.10) * fwd, 1.18),
            (sa * 0.84 * rgt, (ca * 0.52 - 0.20) * fwd, z_end),
        ], 10)
        _add_ribbon(bm_mt, uv_mt, pts, [0.11 * (1.0 - 0.72 * (i / 9.0)) + 0.02 for i in range(10)], mat_index=1, seed=k * 1.4)
    mantle_obj = finalize_mesh("Boss_AbbeyMantle", bm_mt, [mats["mantle"], mats["kelp"]], subsurf_levels=0, solidify_thickness=0.016)
    bind_chain(mantle_obj, arm_obj, ["Chest", "Mantle_L", "Mantle_R", "CassockBackTop", "CassockBackMid"], falloff=0.45)

    # Massive squared-off bolted oak & iron bell-ringer yoke beam seated firmly behind shoulders!
    bm_yk = bmesh.new()
    uv_yk = bm_yk.loops.layers.uv.new("UVMap")
    yoke_pts = _catmull_rom([
        (-0.78 * rgt, -0.14 * fwd, 2.66),
        (-0.42 * rgt, -0.14 * fwd, 2.74),
        (0.0, -0.22 * fwd, 2.76),
        (0.42 * rgt, -0.14 * fwd, 2.74),
        (0.78 * rgt, -0.14 * fwd, 2.66),
    ], 17)
    _add_tube(bm_yk, yoke_pts, [0.105 + 0.018 * math.cos((i / 16 - 0.5) * math.pi) for i in range(17)], n_seg=4, oval_b=0.72, mat_index=0, uv_layer=uv_yk, uv_v_scale=2.2)
    for idx in (1, 4, 8, 12, 15):
        yp = yoke_pts[idx]
        _add_tube(bm_yk, [yp + Vector((0.0, math.cos(k / 4 * 2 * math.pi + 0.78) * 0.12, math.sin(k / 4 * 2 * math.pi + 0.78) * 0.115)) for k in range(4)],
                  [0.024] * 4, n_seg=5, closed=True, mat_index=1, uv_layer=uv_yk)
        bmesh.ops.create_cube(bm_yk, size=1.0, matrix=Matrix.Translation(yp + Vector((0.0, 0.115 * fwd, 0.0))) @ Matrix.Diagonal((0.052, 0.048, 0.052, 1.0)))
    for sx in (-1.0, 1.0):
        yc = yoke_pts[0 if sx < 0 else -1] - Vector((0.0, 0.0, 0.13))
        _add_tube(bm_yk, [yc + Vector((math.cos(k / 12 * 2 * math.pi) * 0.088, 0.0, math.sin(k / 12 * 2 * math.pi) * 0.088)) for k in range(12)],
                  [0.024] * 12, n_seg=6, closed=True, mat_index=1, uv_layer=uv_yk)
    for f in bm_yk.faces:
        if f.material_index == 0 and any(v.co.z > 2.90 for v in f.verts):
            f.material_index = 1
    yoke_obj = finalize_mesh("Boss_BellRingerYoke", bm_yk, [mats["yoke_wood"], mats["iron"]], subsurf_levels=0, uv_mode="box", smooth_all=False)
    bind_rigid(yoke_obj, arm_obj, "Chest")

    # Heavy rusted anchor chains across chest, waist, & wrist
    bm_ch = bmesh.new()
    uv_ch = bm_ch.loops.layers.uv.new("UVMap")
    _add_chain_between(bm_ch, uv_ch, [(-0.46 * rgt, 0.24 * fwd, 2.62), (-0.12 * rgt, 0.38 * fwd, 2.16), (0.36 * rgt, 0.30 * fwd, 1.56)], 16, 0.048, 0.016, 0)
    _add_chain_between(bm_ch, uv_ch, [(0.46 * rgt, 0.24 * fwd, 2.62), (0.12 * rgt, 0.40 * fwd, 2.12), (-0.36 * rgt, 0.30 * fwd, 1.56)], 16, 0.048, 0.016, 0)
    belt_c = [Vector((math.cos(k / 20 * 2 * math.pi) * 0.48, math.sin(k / 20 * 2 * math.pi) * 0.40, 1.52)) for k in range(20)]
    _add_chain_between(bm_ch, uv_ch, belt_c + [belt_c[0]], 26, 0.050, 0.017, 0)
    _add_chain_between(bm_ch, uv_ch, [(-0.30 * rgt, 0.40 * fwd, 1.52), (0.0, 0.48 * fwd, 1.08), (0.30 * rgt, 0.40 * fwd, 1.52)], 13, 0.046, 0.015, 0)
    _add_chain_between(bm_ch, uv_ch, [j["ha_L"], j["ha_L"] + Vector((0.06 * rgt, 0.08 * fwd, -0.45)), j["ha_L"] + Vector((0.02 * rgt, 0.02 * fwd, -0.92))], 12, 0.044, 0.015, 0)
    chain_obj = finalize_mesh("Boss_AnchorChains", bm_ch, [mats["iron"]], subsurf_levels=0, uv_mode="box")
    bind_chain(chain_obj, arm_obj, ["Chest", "Spine1", "Hips", "ChainSway", "Hand_L"], falloff=0.38)

    build_boss_cathedral_bell(arm_obj, j, fwd, rgt, mats)

    def anim_idle(ph, t):
        a = t * 2.0 * math.pi
        br, sway = math.sin(a), math.sin(a + 0.5)
        ph.set_hips_offset(dx_r=0.04 * sway, dz_u=0.03 * br)
        ph.torso("Spine", lean_fwd=0.06 + 0.02 * br)
        ph.torso("Chest", lean_fwd=0.05 + 0.025 * br, turn_left=0.04 * sway)
        ph.torso("Head", lean_fwd=0.04 + 0.03 * br, turn_left=-0.05 * sway)
        ph.jaw_open(0.08 + 0.04 * max(0.0, br))
        ph.limb("UpperArm_R", swing_fwd=0.14 + 0.04 * br, abduct_out=0.12)
        ph.limb("ForeArm_R", swing_fwd=0.22 + 0.04 * sway)
        ph.limb("UpperArm_L", swing_fwd=0.22 - 0.04 * br, abduct_out=0.08)
        ph.limb("ForeArm_L", swing_fwd=0.36, abduct_out=-0.16)
        ph.limb("BellPivot", swing_fwd=0.06 * math.sin(a * 2.0), abduct_out=0.08 * math.cos(a))
        ph.limb("BellClapper", swing_fwd=-0.10 * math.sin(a * 2.0 + 0.7), abduct_out=-0.14 * math.cos(a + 0.7))
        ph.limb("ChainSway", swing_fwd=0.05 * math.sin(a * 2.0 + 0.4))
        ph.limb("CassockBackMid", swing_fwd=-0.04 + 0.04 * br)

    def anim_windup(ph, t):
        e = math.sin(min(1.0, t * 1.15) * math.pi * 0.5)
        ph.set_hips_offset(dx_r=0.12 * e, dy_f=-0.18 * e, dz_u=0.08 * e)
        ph.torso("Spine", lean_fwd=-0.16 * e, turn_left=-0.26 * e)
        ph.torso("Chest", lean_fwd=-0.20 * e, turn_left=-0.30 * e)
        ph.torso("Head", lean_fwd=-0.22 * e, turn_left=0.24 * e)
        ph.jaw_open(0.50 * e)
        ph.limb("UpperArm_R", swing_fwd=1.08 * e, abduct_out=0.56 * e)
        ph.limb("ForeArm_R", swing_fwd=0.45 * e)
        ph.limb("BellPivot", swing_fwd=-0.52 * e, abduct_out=0.22 * e)
        ph.limb("BellClapper", swing_fwd=0.45 * e)
        ph.limb("UpperArm_L", swing_fwd=0.42 * e, abduct_out=0.58 * e)
        ph.limb("ChainSway", swing_fwd=-0.22 * e)

    def anim_strike(ph, t):
        slam = math.sin(min(1.0, t / 0.42) * math.pi * 0.5) if t < 0.42 else max(0.0, 1.0 - (t - 0.42) / 0.58)
        clap_hit = math.sin(t * 4.5 * math.pi) * (1.0 - t * 0.4)
        ph.set_hips_offset(dx_r=-0.10 * slam, dy_f=0.30 * slam, dz_u=-0.06 * slam)
        ph.torso("Spine", lean_fwd=0.30 * slam, turn_left=0.30 * slam)
        ph.torso("Chest", lean_fwd=0.28 * slam, turn_left=0.36 * slam)
        ph.torso("Head", lean_fwd=-0.16 * slam)
        ph.jaw_open(0.52 * slam)
        ph.limb("UpperArm_R", swing_fwd=1.22 * slam, abduct_out=-0.28 * slam)
        ph.limb("ForeArm_R", swing_fwd=0.58 * slam)
        ph.limb("BellPivot", swing_fwd=0.46 * slam, abduct_out=-0.12 * slam)
        ph.limb("BellClapper", swing_fwd=-0.52 * clap_hit)
        ph.limb("UpperArm_L", swing_fwd=0.62 * slam, abduct_out=0.38 * slam)
        ph.limb("ChainSway", swing_fwd=0.28 * slam)

    def anim_hurt(ph, t):
        k = math.sin(t * math.pi)
        ph.set_hips_offset(dy_f=-0.22 * k, dz_u=0.04 * k)
        ph.torso("Spine", lean_fwd=-0.22 * k, lean_right=0.14 * k)
        ph.torso("Chest", lean_fwd=-0.18 * k, turn_left=0.18 * k)
        ph.torso("Head", lean_fwd=-0.22 * k, turn_left=0.24 * k)
        ph.jaw_open(0.36 * k)
        ph.limb("UpperArm_R", swing_fwd=0.24 * k, abduct_out=0.38 * k)
        ph.limb("BellPivot", swing_fwd=-0.26 * k, abduct_out=0.28 * k)
        ph.limb("BellClapper", swing_fwd=0.34 * math.sin(t * 3.0 * math.pi))
        ph.limb("UpperArm_L", swing_fwd=0.42 * k, abduct_out=0.42 * k)

    def anim_stagger(ph, t):
        a = t * 2.0 * math.pi
        rl = math.sin(a)
        ph.set_hips_offset(dx_r=0.09 * rl, dz_u=-0.06 + 0.03 * math.cos(a * 2.0))
        ph.torso("Spine", lean_fwd=0.22, lean_right=0.10 * rl)
        ph.torso("Chest", lean_fwd=0.18, turn_left=0.14 * rl)
        ph.torso("Head", lean_fwd=0.26 + 0.06 * math.sin(a * 2.0))
        ph.jaw_open(0.24)
        ph.limb("UpperArm_R", swing_fwd=0.16, abduct_out=0.24)
        ph.limb("BellPivot", abduct_out=0.22 * rl, swing_fwd=0.14 * math.cos(a))
        ph.limb("BellClapper", abduct_out=-0.28 * rl)
        ph.limb("UpperArm_L", swing_fwd=0.22 - 0.12 * rl, abduct_out=0.26)

    def anim_death(ph, t):
        roar = math.sin(min(1.0, t / 0.36) * math.pi * 0.5) if t < 0.36 else max(0.0, 1.0 - (t - 0.36) / 0.24)
        col = max(0.0, min(1.0, (t - 0.30) / 0.70)) ** 1.3
        ph.set_hips_offset(dy_f=-0.16 * roar - 0.08 * col, dz_u=0.08 * roar - 0.04 * col)
        ph.torso("Spine", lean_fwd=-0.30 * roar + 0.36 * col)
        ph.torso("Chest", lean_fwd=-0.28 * roar + 0.32 * col, lean_right=0.16 * col)
        ph.torso("Head", lean_fwd=-0.36 * roar + 0.42 * col)
        ph.jaw_open(0.62 * roar + 0.30 * col)
        ph.limb("UpperArm_R", swing_fwd=0.68 * roar + 0.08 * col, abduct_out=0.56 * roar + 0.30 * col)
        ph.limb("BellPivot", swing_fwd=-0.32 * roar + 0.20 * col, abduct_out=0.26 * col)
        ph.limb("BellClapper", swing_fwd=0.35 * math.sin(t * 5.0 * math.pi))
        ph.limb("UpperArm_L", swing_fwd=0.72 * roar - 0.08 * col, abduct_out=0.74 * roar + 0.30 * col)

    def anim_phase2_roar(ph, t):
        rise = math.sin(min(1.0, t / 0.30) * math.pi * 0.5) if t < 0.78 else max(0.0, 1.0 - (t - 0.78) / 0.22)
        toll = math.sin(t * 6.0 * math.pi) * rise
        ph.set_hips_offset(dz_u=0.10 * rise, dy_f=-0.08 * rise)
        ph.torso("Spine", lean_fwd=-0.28 * rise)
        ph.torso("Chest", lean_fwd=-0.30 * rise, turn_left=0.10 * toll)
        ph.torso("Head", lean_fwd=-0.42 * rise)
        ph.jaw_open(0.72 * rise)
        ph.limb("UpperArm_R", swing_fwd=0.88 * rise, abduct_out=0.52 * rise)
        ph.limb("ForeArm_R", swing_fwd=0.38 * rise)
        ph.limb("BellPivot", swing_fwd=0.38 * toll, abduct_out=0.26 * toll)
        ph.limb("BellClapper", swing_fwd=-0.52 * toll, abduct_out=-0.42 * toll)
        ph.limb("UpperArm_L", swing_fwd=0.76 * rise, abduct_out=0.82 * rise)
        ph.limb("ChainSway", swing_fwd=-0.24 * rise + 0.14 * toll)

    clips = [
        ("Idle", 4.0, anim_idle, 21),
        ("Windup", 1.2, anim_windup, 13),
        ("Strike", 0.95, anim_strike, 13),
        ("Hurt", 0.7, anim_hurt, 9),
        ("Stagger", 1.5, anim_stagger, 15),
        ("Death", 1.4, anim_death, 15),
        ("Phase2Roar", 1.8, anim_phase2_roar, 19),
    ]
    for cn, dur, fn, nk in clips:
        create_action_nla(arm_obj, cn, dur, s, BOSS_DEFORM, fn, n_keys=nk, fwd=fwd)
        enforce_ground_clearance(arm_obj, cn, GROUND_MIN_Y)

    rep = export_and_verify("boss_sonneur_ys", arm_obj, BOSS_DEFORM + BOSS_SOCKETS, [c[0] for c in clips], WEBP_QUALITY_BOSS)
    if render_preview:
        os.makedirs(PREVIEW_DIR, exist_ok=True)
        p = os.path.join(PREVIEW_DIR, "boss.png")
        render_preview_shot(p, (2.25 * rgt, 5.20 * fwd, 2.02), (0.0, 0.0, 1.66), frame=16, lens=35.0, accent_col=(0.30, 0.95, 0.88))
        rep["preview"] = p
    return rep


# =============================================================================
# EXPORT, GLTF2 JSON VERIFICATION & CYCLES PREVIEW RENDERING
# =============================================================================
def export_and_verify(asset_id, arm_obj, expected_bones, expected_clips, webp_quality):
    out_glb = os.path.join(OUT_DIR, f"{asset_id}.glb")
    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        total_tris += sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
        if any(m.type == "ARMATURE" for m in obj.modifiers):
            unskinned = sum(1 for v in obj.data.vertices if len(v.groups) == 0)
            if unskinned > 0:
                raise RuntimeError(f"[{asset_id}] {obj.name} has {unskinned} unskinned verts!")

    dg = bpy.context.evaluated_depsgraph_get()
    PoseHelper(arm_obj, 1.0).reset()
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    z_min, z_max = 999.0, -999.0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        ev = obj.evaluated_get(dg)
        me = ev.to_mesh()
        for v in me.vertices:
            wz = (ev.matrix_world @ v.co).z
            z_min = min(z_min, wz)
            z_max = max(z_max, wz)
        ev.to_mesh_clear()

    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=webp_quality,
        export_skins=True,
        export_all_influences=False,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_anim_slide_to_zero=True,
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=True,
        export_nla_strips=True,
        export_colors=True,
        export_attributes=True,
    )

    size_mb = os.path.getsize(out_glb) / (1024.0 * 1024.0)
    with open(out_glb, "rb") as f:
        magic, version, _ = struct.unpack("<4sII", f.read(12))
        assert magic == b"glTF" and version == 2
        jlen, _ = struct.unpack("<II", f.read(8))
        g = json.loads(f.read(jlen).decode("utf-8"))

    node_names = {n.get("name", "") for n in g.get("nodes", [])}
    missing_bones = [b for b in expected_bones if b not in node_names]
    anim_names = [a.get("name", "") for a in g.get("animations", [])]
    missing_clips = [c for c in expected_clips if c not in anim_names]
    mat_names = sorted({m.get("name", "") for m in g.get("materials", [])})
    img_mimes = sorted({im.get("mimeType", "") for im in g.get("images", [])})
    has_color0 = all("COLOR_0" in p.get("attributes", {}) for m in g.get("meshes", []) for p in m.get("primitives", []))
    webp_only = (img_mimes == ["image/webp"]) if img_mimes else True

    rep = {
        "file": os.path.basename(out_glb),
        "size_mb": round(size_mb, 3),
        "webp_q": webp_quality,
        "tris": total_tris,
        "bones": len(expected_bones),
        "missing_bones": missing_bones,
        "clips": anim_names,
        "missing_clips": missing_clips,
        "materials": mat_names,
        "p2_emissive_mats": [mn for mn in mat_names if "P2Emissive" in mn],
        "images": len(g.get("images", [])),
        "image_mimes": img_mimes,
        "webp_only": webp_only,
        "has_color0": has_color0,
        "pose_y_range": [round(z_min, 3), round(z_max, 3)],
        "ok": (not missing_bones) and (not missing_clips) and has_color0 and webp_only and (z_min >= GROUND_MIN_Y - 0.002),
    }
    print(f"[VERIFY] {asset_id}: {json.dumps(rep)}")
    if not rep["ok"]:
        raise RuntimeError(f"Enemy verification failed for {asset_id}: {rep}")
    return rep


def render_preview_shot(out_path, cam_loc, cam_tgt, frame=14, lens=36.0, accent_col=(0.30, 0.95, 0.88)):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.render.resolution_x = 580
    scene.render.resolution_y = 700
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("EnemyPreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.042, 0.052, 0.066, 1.0)
        bg.inputs["Strength"].default_value = 1.0

    for name, loc, energy, color, sz in (
        ("KeyStorm", (-2.6, -3.6, 3.9), 360.0, (0.84, 0.90, 0.98), 2.2),
        ("FillMuted", (2.8, -2.2, 2.3), 160.0, (0.78, 0.70, 0.60), 2.6),
        ("RimCyan", (1.4, 3.2, 3.1), 320.0, accent_col, 1.8),
        ("FloorBounce", (0.0, -2.6, 0.4), 85.0, (0.36, 0.50, 0.52), 2.0),
    ):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy, ld.color, ld.size = energy, color, sz
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = (Vector(cam_tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    bm_g = bmesh.new()
    bmesh.ops.create_grid(bm_g, x_segments=4, y_segments=4, size=2.6)
    mg = bpy.data.meshes.new("PreviewGround")
    bm_g.to_mesh(mg)
    bm_g.free()
    go = bpy.data.objects.new("PreviewGround", mg)
    bpy.context.collection.objects.link(go)
    gmat = bpy.data.materials.new("PreviewGroundMat")
    gmat.use_nodes = True
    bsdf = gmat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.055, 0.062, 0.070, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.88
    go.data.materials.append(gmat)

    cd = bpy.data.cameras.new("EnemyCam")
    cd.lens = lens
    co = bpy.data.objects.new("EnemyCam", cd)
    bpy.context.collection.objects.link(co)
    scene.camera = co
    co.location = cam_loc
    co.rotation_euler = (Vector(cam_tgt) - Vector(cam_loc)).to_track_quat("-Z", "Y").to_euler()

    arm_obj = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    tr = arm_obj.animation_data.nla_tracks.get("Idle") if arm_obj.animation_data else None
    if tr and tr.strips:
        for t in arm_obj.animation_data.nla_tracks:
            t.mute = True
        arm_obj.animation_data.action = tr.strips[0].action
    scene.frame_set(frame)
    bpy.context.view_layer.update()
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--render-preview", action="store_true")
    args = parser.parse_args(argv)

    tex_map = generate_enemy_textures()
    r1 = build_spectre(tex_map, render_preview=args.render_preview)
    r2 = build_ombre(tex_map, render_preview=args.render_preview)
    r3 = build_boss(tex_map, render_preview=args.render_preview)
    total_mb = r1["size_mb"] + r2["size_mb"] + r3["size_mb"]
    print(f"[ENEMIES] Combined GLB size: {total_mb:.3f} MB ({r1['size_mb']:.2f} + {r2['size_mb']:.2f} + {r3['size_mb']:.2f})")

    if args.render_preview:
        w, h = 580, 700
        sheet = Image.new("RGB", (w * 3, h), (16, 18, 22))
        for idx, rep in enumerate((r1, r2, r3)):
            p = rep.get("preview")
            if p and os.path.exists(p):
                im = Image.open(p).convert("RGB").resize((w, h))
                dr = ImageDraw.Draw(im)
                label = f"{rep['file']}  ({rep['size_mb']:.2f} MB | {rep['tris']} tris | Y:{rep['pose_y_range'][0]:.2f}..{rep['pose_y_range'][1]:.2f}m)"
                dr.rectangle((0, 0, w, 26), fill=(12, 14, 18))
                dr.text((10, 7), label, fill=(210, 225, 222))
                sheet.paste(im, (idx * w, 0))
        sheet.save(PREVIEW_OUT, format="PNG")
        print(f"[PREVIEW] Saved 3-up enemy preview sheet -> {PREVIEW_OUT}")


if __name__ == "__main__":
    main()
