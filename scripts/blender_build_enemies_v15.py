#!/usr/bin/env python3
"""
PENN-AR-BED : LE VOILE D'YS — V15 Blender 4.0 Dedicated Enemy Archetype Pipeline
================================================================================
Builds three bespoke, grim, stormy 14th-century medieval Breton dark-fantasy
enemy archetypes in Franco-Belgian Bande Dessinée style (stormy granite, pale
Armorican quartzite, slate, peat, sea-mist, verdigris bronze, wet oilskin &
kelp — inked crosshatching, zero cartoonish palettes, zero PS1 mannequins):

  1. public/models/enemy_hurleur_voile.glb   (*Hurleur du Voile*, hover >= 0.08m, ~2.45m)
     Tall gaunt spectral chanter shrouded in tattered storm-violet/slate robes,
     crowned with fluted bronze resonance prongs, flanking floating bronze-and-bone
     acoustic censers/bell-horns, hollow glowing pale-cyan/amber chant maw &
     runic ribs, wielding a curved bone-and-bronze resonance horn-censer.

  2. public/models/enemy_garde_cairn.glb     (*Garde-Cairn*, grounded >= 0.00m, ~2.52m)
     Hulking animated Armorican granite & lichen sentinel built from lashed
     chiseled cairn monolith slabs, glowing peat-amber rune fissures & recessed
     capstone visor, heavy runic dolmen-shield slab strapped to left forearm,
     and massive banded granite menhir war-maul in right hand.

  3. public/models/enemy_lame_brume.glb      (*Lame-Brume*, grounded >= 0.00m, ~2.06m)
     Lean, predatory sea-mist duelist in ragged drenched oilskin coat & wet
     kelp-mantle, salt-bleached half-mask & hooded cowl, eerie pale-teal mist
     eyes, wind-whipped tattered scarf tails, and twin curved corroded bronze/
     iron sea-blades (right boarding sabre + left reverse-grip sea-dirk).

Strict Contract (`docs/EXTERNAL_ASSETS_SPEC.md`):
  - Facing: `-Y` in Blender (`fwd = -1.0`, `rgt = -1.0`) => `+Z` in glTF/Three.js.
  - Grounding: `min_y >= 0.00m` for grounded `garde_cairn` & `lame_brume`;
    `min_y >= 0.08m` hover for `hurleur_voile`. Scale always `1.0`.
  - `COLOR_0` vertex cavity AO on every mesh primitive.
  - Exact 6 case-sensitive NLA clips on every GLB:
      `Idle`, `Windup`, `Strike`, `Hurt`, `Stagger`, `Death`
  - Embedded `image/webp` textures only (max 1024px albedo/normal, 512px ORM/emissive).
  - Optimized with `EXT_meshopt_compression` + WebP via `/tmp/gltf_transform`.

Isolated caches (never committed):
  Textures : /tmp/pab_v15_enemies_pbr_tex/
  Raw GLBs : /tmp/pab_v15_enemies_raw/
  Previews : /tmp/pab_v15_enemy_previews/

Usage:
  blender -b --python scripts/blender_build_enemies_v15.py -- [--render-preview] [--only hurleur|cairn|lame]
"""

import os
import sys
import math
import json
import struct
import shutil
import subprocess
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
RAW_DIR = "/tmp/pab_v15_enemies_raw"
TEX_DIR = "/tmp/pab_v15_enemies_pbr_tex"
PREVIEW_DIR = "/tmp/pab_v15_enemy_previews"
GLTF_TRANSFORM_BIN = "/tmp/gltf_transform/node_modules/.bin/gltf-transform"

ALBEDO_SIZE = 1024
NORMAL_SIZE = 1024
ORM_SIZE = 512
EMISSIVE_SIZE = 512

WEBP_QUALITY = 80
FPS = 30
REQUIRED_CLIPS = ["Idle", "Windup", "Strike", "Hurt", "Stagger", "Death"]

# Linear RGB emissive accents matching grim Breton dark-fantasy palette
HURLEUR_CYAN_AMBER_LIN = (0.34, 0.86, 0.78)
CAIRN_AMBER_LIN = (0.88, 0.42, 0.06)
LAME_TEAL_LIN = (0.18, 0.90, 0.94)


# =============================================================================
# DETERMINISTIC TILEABLE NOISE & PAINTERLY FRANCO-BELGIAN BD PBR TEXTURES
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


def _ridged_cracks(size, base_grid, seed, sharpness=0.055):
    wx = (_fbm(size, base_grid, 3, seed + 11) - 0.5) * 0.11
    wy = (_fbm(size, base_grid, 3, seed + 29) - 0.5) * 0.11
    n = _fbm(size, base_grid, 5, seed)
    yy, xx = np.mgrid[0:size, 0:size]
    iy = np.mod((yy + wy * size).astype(np.int32), size)
    ix = np.mod((xx + wx * size).astype(np.int32), size)
    w = np.abs(n[iy, ix] - 0.5) * 2.0
    return np.clip(1.0 - w / sharpness, 0.0, 1.0) ** 1.65


def _height_to_normal(h, strength=3.4):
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


def generate_v15_textures():
    """Generates painterly Franco-Belgian BD PBR maps for all 3 V15 enemies."""
    os.makedirs(TEX_DIR, exist_ok=True)
    tex_map = {}
    S = ALBEDO_SIZE
    ES = EMISSIVE_SIZE
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    weave = 0.5 + 0.25 * np.sin(xx * S * 0.46 * math.pi) + 0.25 * np.sin(yy * S * 0.46 * math.pi)
    hatch = _crosshatch(S, 28, 40, 301)

    # -------------------------------------------------------------------------
    # HURLEUR DU VOILE TEXTURES
    # -------------------------------------------------------------------------
    # 1. Storm-violet / slate liturgical choir robe (grim desaturated twilight slate, BD ink pleats)
    n1 = _fbm(S, 5, 6, 311)
    n2 = _fbm(S, 14, 5, 312)
    pleats = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 16.0 + n1 * 3.4)
    col = _lerp_rgb((0.088, 0.076, 0.118), (0.245, 0.218, 0.305), n1 * 0.56 + pleats * 0.28 + n2 * 0.16)
    # Pale sea-mist salt & lichen frost along tattered edges
    frost = np.clip((_fbm(S, 10, 4, 313) - 0.60) / 0.18, 0.0, 1.0)
    col = _lerp_rgb(col, (0.36, 0.38, 0.42), frost * 0.52)
    # Subtle faded tarnished bronze liturgical embroidery stripe near hem (yy ~ 0.16)
    trim = np.clip(1.0 - np.abs(yy - 0.17) / 0.028, 0.0, 1.0) * (0.55 + 0.45 * np.sin(xx * 24.0 * math.pi))
    col = _lerp_rgb(col, (0.34, 0.28, 0.18), trim * 0.68)
    ink = np.clip((0.54 - n1 * 0.65 - pleats * 0.35) / 0.28, 0.0, 1.0) * (1.0 - hatch)
    col *= (1.0 - ink[..., None] * 0.56)
    hem_damp = np.clip((0.26 - yy) / 0.26, 0.0, 1.0)
    col *= (1.0 - hem_damp[..., None] * 0.34)
    h = np.clip(0.46 + 0.26 * (n1 - 0.5) + 0.20 * pleats * 0.6 + 0.16 * (weave - 0.5) + 0.18 * trim, 0.0, 1.0)
    rough = np.clip(0.86 - 0.16 * hem_damp + 0.08 * (n2 - 0.5) - 0.25 * trim, 0.48, 0.98)
    _save_set(tex_map, "hurleur_robe", col, h, rough, normal_strength=4.2)

    # 2. Hurleur dark slate-indigo inner lining
    ln = _fbm(S, 6, 5, 321)
    lf = _fbm(S, 16, 4, 322)
    lcol = _lerp_rgb((0.055, 0.052, 0.072), (0.140, 0.132, 0.168), ln * 0.65 + lf * 0.35)
    lcol *= (1.0 - np.clip((0.50 - ln) / 0.26, 0.0, 1.0)[..., None] * (1.0 - _crosshatch(S, 30, 42, 323))[..., None] * 0.48)
    lh = np.clip(0.50 + 0.30 * (ln - 0.5) + 0.16 * (weave - 0.5), 0.0, 1.0)
    lrough = np.clip(0.90 + 0.08 * (lf - 0.5), 0.72, 0.99)
    _save_set(tex_map, "hurleur_lining", lcol, lh, lrough, normal_strength=3.6)

    # 3. Hurleur weathered acoustic ossuary bone (cool ash-ivory with dark inked rune fractures)
    bn = _fbm(S, 7, 6, 331)
    bcr = _ridged_cracks(S, 6, 332, sharpness=0.058)
    bcol = _lerp_rgb((0.26, 0.25, 0.24), (0.62, 0.59, 0.52), bn * 0.72 + _fbm(S, 18, 4, 333) * 0.28)
    bcol = _lerp_rgb(bcol, (0.06, 0.055, 0.07), bcr * 0.88)
    bcol *= (1.0 - np.clip((0.46 - bn) / 0.26, 0.0, 1.0)[..., None] * (1.0 - hatch)[..., None] * 0.42)
    bh = np.clip(0.58 + 0.26 * (bn - 0.5) - 0.46 * bcr, 0.0, 1.0)
    brough = np.clip(0.72 + 0.16 * (1.0 - bn) + 0.10 * bcr, 0.44, 0.95)
    _save_set(tex_map, "hurleur_bone", bcol, bh, brough, normal_strength=4.2)

    # 4. Hurleur tarnished verdigris liturgical bronze (censers, horn-staff, crown resonance prongs)
    zn1 = _fbm(S, 7, 6, 341)
    zn2 = _fbm(S, 18, 5, 342)
    verd = np.clip((zn1 * 0.65 + np.clip((yy - 0.48) * 0.7, 0.0, 0.4) - 0.40) / 0.24, 0.0, 1.0)
    flute = 0.5 + 0.5 * np.sin(xx * 20.0 * math.pi)
    zcol = _lerp_rgb((0.22, 0.175, 0.105), (0.48, 0.39, 0.22), zn2 * 0.64 + flute * 0.36)
    zcol = _lerp_rgb(zcol, (0.14, 0.30, 0.27), verd * 0.80)
    zcol = _lerp_rgb(zcol, (0.24, 0.44, 0.38), np.clip((verd - 0.62) / 0.28, 0.0, 1.0) * 0.50)
    zh = np.clip(0.46 + 0.22 * (zn2 - 0.5) + 0.22 * flute - 0.14 * verd, 0.0, 1.0)
    zrough = np.clip(0.30 + 0.46 * verd + 0.08 * (zn2 - 0.5), 0.18, 0.88)
    zmet = np.clip(0.94 - 0.62 * verd, 0.22, 0.97)
    _save_set(tex_map, "hurleur_bronze", zcol, zh, zrough, metallic=zmet, normal_strength=4.6)

    # 5. Hurleur chant-maw & runic rib glow (pale spectral cyan blending into warm ritual amber veins)
    ef = _fbm(ES, 5, 5, 351)
    ec = _ridged_cracks(ES, 6, 352, sharpness=0.14)
    eg = np.clip(0.38 + 0.44 * ef + 0.52 * ec, 0.0, 1.0)
    e_rgb = _lerp_rgb((0.12, 0.54, 0.56), (0.58, 0.96, 0.90), eg)
    e_rgb = _lerp_rgb(e_rgb, (0.98, 0.76, 0.38), np.clip((ec - 0.34) / 0.46, 0.0, 1.0) * 0.78)
    pe = os.path.join(TEX_DIR, "hurleur_emissive.png")
    Image.fromarray(np.clip(e_rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB").save(pe, optimize=True)
    tex_map["hurleur_emissive"] = pe

    # -------------------------------------------------------------------------
    # GARDE-CAIRN TEXTURES
    # -------------------------------------------------------------------------
    # 6. Armorican granite & pale quartzite monolith slabs with Breton lichen & peat fissures
    gn1 = _fbm(S, 5, 6, 411)
    gn2 = _fbm(S, 16, 5, 412)
    speck = _fbm(S, 48, 3, 413)
    gcr = _ridged_cracks(S, 5, 414, sharpness=0.064)
    # Stratified Armorican grey-blue granite + pale weathered quartzite highlights
    gcol = _lerp_rgb((0.155, 0.162, 0.168), (0.425, 0.418, 0.392), gn1 * 0.58 + gn2 * 0.24 + speck * 0.18)
    quartz = np.clip((gn1 * 0.7 + speck * 0.3 - 0.62) / 0.20, 0.0, 1.0)
    gcol = _lerp_rgb(gcol, (0.56, 0.55, 0.50), quartz * 0.55)
    # Grim Breton grey-sage & ochre crustose lichen patches
    lichen1 = np.clip((_fbm(S, 9, 5, 415) - 0.58) / 0.15, 0.0, 1.0)
    lichen2 = np.clip((_fbm(S, 12, 4, 416) - 0.65) / 0.14, 0.0, 1.0)
    gcol = _lerp_rgb(gcol, (0.24, 0.29, 0.21), lichen1 * 0.72)
    gcol = _lerp_rgb(gcol, (0.42, 0.36, 0.21), lichen2 * 0.56)
    # Deep inked rock fractures + peat grime
    gcol = _lerp_rgb(gcol, (0.055, 0.052, 0.048), gcr * 0.90)
    gink = np.clip((0.46 - gn1) / 0.26, 0.0, 1.0) * (1.0 - _crosshatch(S, 24, 34, 417))
    gcol *= (1.0 - gink[..., None] * 0.44)
    gh = np.clip(0.52 + 0.30 * (gn1 - 0.5) + 0.18 * (gn2 - 0.5) + 0.10 * (speck - 0.5) - 0.50 * gcr + 0.08 * lichen1, 0.0, 1.0)
    grough = np.clip(0.82 + 0.12 * (1.0 - quartz) + 0.08 * gcr - 0.10 * speck, 0.58, 0.98)
    _save_set(tex_map, "cairn_granite", gcol, gh, grough, normal_strength=5.2)

    # 7. Carved runic dolmen shield & menhir capstone slab (with megalithic chevron/spiral reliefs)
    dn1 = _fbm(S, 6, 6, 421)
    dcr = _ridged_cracks(S, 6, 422, sharpness=0.058)
    carve_img = Image.new("L", (S, S), 0)
    dc = ImageDraw.Draw(carve_img)
    # Megalithic rectangular border frame & Gavrinis-style nested arches / chevrons
    dc.rectangle((56, 56, S - 56, S - 56), outline=210, width=14)
    dc.rectangle((92, 92, S - 92, S - 92), outline=160, width=8)
    cx, cy = S // 2, S // 2
    for rr in (70, 125, 185, 245):
        dc.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), outline=220, width=10)
    for ang_deg in range(0, 360, 45):
        ar = math.radians(ang_deg)
        dc.line((cx + int(math.cos(ar) * 75), cy + int(math.sin(ar) * 75),
                 cx + int(math.cos(ar) * 280), cy + int(math.sin(ar) * 280)), fill=190, width=9)
    carve = np.asarray(carve_img.filter(ImageFilter.GaussianBlur(radius=2.2)), dtype=np.float32) / 255.0
    dcol = _lerp_rgb((0.18, 0.185, 0.185), (0.47, 0.455, 0.415), dn1 * 0.72 + _fbm(S, 20, 4, 423) * 0.28)
    dlic = np.clip((_fbm(S, 10, 4, 424) - 0.56) / 0.18, 0.0, 1.0)
    dcol = _lerp_rgb(dcol, (0.25, 0.30, 0.20), dlic * 0.64)
    dcol = _lerp_rgb(dcol, (0.06, 0.055, 0.05), np.maximum(dcr, carve * 0.72))
    dh = np.clip(0.56 + 0.26 * (dn1 - 0.5) - 0.42 * dcr - 0.38 * carve, 0.0, 1.0)
    drough = np.clip(0.84 + 0.10 * dcr + 0.08 * carve, 0.62, 0.98)
    _save_set(tex_map, "cairn_dolmen", dcol, dh, drough, normal_strength=5.4)

    # 8. Forged dark iron bindings & wet peat-hemp lashings
    rn1 = _fbm(S, 7, 6, 431)
    rn2 = _fbm(S, 16, 5, 432)
    rust = np.clip((rn1 * 0.64 + rn2 * 0.36 - 0.46) / 0.26, 0.0, 1.0)
    icol = _lerp_rgb((0.105, 0.112, 0.118), (0.215, 0.220, 0.225), rn2)
    icol = _lerp_rgb(icol, (0.24, 0.135, 0.075), rust * 0.82)
    ih = np.clip(0.54 + 0.26 * (rn2 - 0.5) - 0.22 * rust, 0.0, 1.0)
    irough = np.clip(0.36 + 0.48 * rust, 0.24, 0.94)
    imet = np.clip(0.92 - 0.64 * rust, 0.20, 0.96)
    _save_set(tex_map, "cairn_iron", icol, ih, irough, metallic=imet, normal_strength=4.2)

    # 9. Peat-dyed coarse heather cloth / braided lashing cord
    pn1 = _fbm(S, 6, 5, 441)
    cord = 0.5 + 0.5 * np.sin((xx * 26.0 + yy * 14.0 + pn1 * 2.0) * math.pi)
    pcol = _lerp_rgb((0.105, 0.085, 0.064), (0.255, 0.205, 0.145), pn1 * 0.58 + cord * 0.42)
    pcol *= (1.0 - np.clip((0.50 - pn1) / 0.26, 0.0, 1.0)[..., None] * (1.0 - hatch)[..., None] * 0.48)
    ph = np.clip(0.48 + 0.28 * cord + 0.20 * (pn1 - 0.5), 0.0, 1.0)
    prough = np.clip(0.88 + 0.08 * (1.0 - cord), 0.72, 0.99)
    _save_set(tex_map, "cairn_peat_cloth", pcol, ph, prough, normal_strength=4.4)

    # 10. Cairn peat-amber rune fissure emissive (512x512)
    af = _fbm(ES, 5, 5, 451)
    ac = _ridged_cracks(ES, 6, 452, sharpness=0.14)
    ag = np.clip(0.34 + 0.46 * af + 0.56 * ac, 0.0, 1.0)
    a_rgb = _lerp_rgb((0.46, 0.16, 0.02), (0.94, 0.62, 0.16), ag)
    a_rgb = _lerp_rgb(a_rgb, (1.0, 0.90, 0.56), np.clip((ac - 0.36) / 0.46, 0.0, 1.0) * 0.74)
    pa = os.path.join(TEX_DIR, "cairn_amber_emissive.png")
    Image.fromarray(np.clip(a_rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB").save(pa, optimize=True)
    tex_map["cairn_amber_emissive"] = pa

    # -------------------------------------------------------------------------
    # LAME-BRUME TEXTURES
    # -------------------------------------------------------------------------
    # 11. Drenched waxed Breton sea-oilskin (dark storm slate-pine, painterly rain streaks, salt hem, BD ink)
    on1 = _fbm(S, 5, 6, 511)
    on2 = _fbm(S, 14, 5, 512)
    rain_streaks = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 16.0 + on1 * 3.8)
    ocol = _lerp_rgb((0.068, 0.095, 0.106), (0.195, 0.248, 0.258), on1 * 0.56 + on2 * 0.24 + rain_streaks * 0.20)
    salt = np.clip((_fbm(S, 11, 4, 513) - 0.58) / 0.18, 0.0, 1.0) * np.clip((0.44 - yy) / 0.44, 0.0, 1.0)
    ocol = _lerp_rgb(ocol, (0.42, 0.46, 0.44), salt * 0.68)
    oink = np.clip((0.54 - on1 * 0.7 - rain_streaks * 0.3) / 0.28, 0.0, 1.0) * (1.0 - _crosshatch(S, 28, 40, 514))
    ocol *= (1.0 - oink[..., None] * 0.58)
    oh = np.clip(0.48 + 0.28 * (on1 - 0.5) + 0.18 * (weave - 0.5) + 0.18 * (on2 - 0.5) + 0.12 * rain_streaks * 0.5, 0.0, 1.0)
    # Matte weathered Breton canvas-oilskin: damp satin folds (0.58..0.92), zero plastic latex shine!
    orough = np.clip(0.76 - 0.14 * rain_streaks + 0.18 * salt + 0.10 * (on2 - 0.5), 0.56, 0.94)
    _save_set(tex_map, "lame_oilskin", ocol, oh, orough, normal_strength=4.5)

    # 12. Wet sea-kelp mantle & ragged mist-grey tattered scarf cloth
    kn1 = _fbm(S, 6, 6, 521)
    vein = np.abs(np.sin((xx * 10.0 + kn1 * 1.5) * math.pi)) ** 0.48
    kcol = _lerp_rgb((0.062, 0.118, 0.112), (0.210, 0.295, 0.270), kn1 * 0.54 + vein * 0.46)
    kcol = _lerp_rgb(kcol, (0.34, 0.42, 0.41), np.clip((kn1 - 0.62) / 0.22, 0.0, 1.0) * 0.54)
    kh = np.clip(0.46 + 0.30 * vein + 0.18 * (kn1 - 0.5) + 0.12 * (weave - 0.5), 0.0, 1.0)
    krough = np.clip(0.30 + 0.26 * (1.0 - vein) + 0.10 * kn1, 0.20, 0.68)
    _save_set(tex_map, "lame_kelp_scarf", kcol, kh, krough, normal_strength=4.2)

    # 13. Corroded bronze-iron sea-blade metal (pitted dark forged steel + verdigris salt patina)
    mn1 = _fbm(S, 8, 6, 531)
    mn2 = _fbm(S, 18, 5, 532)
    corr = np.clip((mn1 * 0.65 + mn2 * 0.35 - 0.50) / 0.24, 0.0, 1.0)
    edge_shine = np.clip(1.0 - np.abs(xx - 0.50) / 0.20, 0.0, 1.0)
    mcol = _lerp_rgb((0.11, 0.13, 0.145), (0.30, 0.34, 0.36), mn2 * 0.6 + edge_shine * 0.4)
    mcol = _lerp_rgb(mcol, (0.22, 0.20, 0.13), corr * 0.55)
    mcol = _lerp_rgb(mcol, (0.14, 0.31, 0.28), np.clip((corr - 0.45) / 0.40, 0.0, 1.0) * 0.72)
    mh = np.clip(0.54 + 0.22 * (mn2 - 0.5) - 0.22 * corr, 0.0, 1.0)
    mrough = np.clip(0.24 + 0.48 * corr - 0.10 * edge_shine, 0.15, 0.88)
    mmet = np.clip(0.95 - 0.52 * corr, 0.30, 0.98)
    _save_set(tex_map, "lame_seablade", mcol, mh, mrough, metallic=mmet, normal_strength=3.8)

    # 14. Salt-bleached bone-driftwood mask & dark weathered sea-boots leather
    ln1 = _fbm(S, 7, 5, 541)
    lcr = _ridged_cracks(S, 7, 542, sharpness=0.065)
    mlcol = _lerp_rgb((0.18, 0.175, 0.165), (0.44, 0.43, 0.39), ln1)
    mlcol = _lerp_rgb(mlcol, (0.06, 0.07, 0.075), lcr * 0.84)
    mlh = np.clip(0.54 + 0.24 * (ln1 - 0.5) - 0.40 * lcr, 0.0, 1.0)
    mlrough = np.clip(0.76 + 0.14 * (1.0 - ln1) + 0.08 * lcr, 0.56, 0.96)
    _save_set(tex_map, "lame_mask", mlcol, mlh, mlrough, normal_strength=4.0)

    # 15. Lame-Brume eerie pale-teal mist eyes & blade edge rune emissive (512x512)
    tf = _fbm(ES, 6, 5, 551)
    tc = _ridged_cracks(ES, 7, 552, sharpness=0.14)
    tg = np.clip(0.36 + 0.44 * tf + 0.54 * tc, 0.0, 1.0)
    t_rgb = _lerp_rgb((0.08, 0.50, 0.56), (0.46, 0.96, 0.99), tg)
    t_rgb = _lerp_rgb(t_rgb, (0.86, 1.0, 1.0), np.clip((tc - 0.40) / 0.42, 0.0, 1.0) * 0.72)
    pt = os.path.join(TEX_DIR, "lame_teal_emissive.png")
    Image.fromarray(np.clip(t_rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB").save(pt, optimize=True)
    tex_map["lame_teal_emissive"] = pt

    print(f"[TEXTURES] Generated {len(tex_map)} V15 painterly PBR maps in {TEX_DIR}")
    return tex_map


# =============================================================================
# BLENDER 4.0 MATERIAL NODE GRAPH (SRGB ALBEDO/EMISSIVE, NON-COLOR LINEAR PBR)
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


def make_emissive_mat(name, tex_map=None, tex_key=None, color_lin=(0.18, 0.90, 0.92), strength=2.6, double_sided=True):
    return make_pbr_mat(
        name,
        tex_map or {},
        prefix=None,
        fallback_color=(*color_lin, 1.0),
        metallic_val=0.0,
        roughness_val=0.22,
        double_sided=double_sided,
        use_vcol_ao=True,  # keeps COLOR_0 active on emissive primitives too!
        emissive_color=color_lin,
        emissive_strength=strength,
        emissive_tex_key=tex_key,
    )


# =============================================================================
# GEOMETRY, SCULPTING, UV, CAVITY AO & SKINNING UTILITIES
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
        tang = p_next - p_prev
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
        tw = twist_fn(tv) if twist_fn else (0.34 * math.sin(tv * 4.0 + seed))
        cs, sn = math.cos(tw), math.sin(tw)
        side_r = side * cs + norm * sn
        norm_r = -side * sn + norm * cs
        w = widths[i]
        camber = w * 0.16 * math.sin(tv * math.pi * 1.4 + seed)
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
        lpts = [
            p + tang * (math.cos(k / 8 * 2.0 * math.pi) * link_r * 1.25)
              + u1 * (math.sin(k / 8 * 2.0 * math.pi) * link_r * 0.72)
            for k in range(8)
        ]
        _add_tube(bm, lpts, [wire_r] * 8, n_seg=5, mat_index=mat_index, closed=True, uv_layer=uv_layer)


def _add_carved_monolith(bm, center, dims, rot_euler=(0.0, 0.0, 0.0), seed=1, mat_index=0, subdivisions=2, crag=0.14, taper_top=0.88, flat_bottom=False):
    """Creates a chiseled, faceted Armorican granite monolith slab (NOT a rigid cube!)."""
    ret = bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=1.0)
    verts = ret["verts"]
    rot_m = Euler(rot_euler).to_matrix()
    sx, sy, sz = dims[0] * 0.5, dims[1] * 0.5, dims[2] * 0.5
    s1, s2, s3 = seed * 1.73, seed * 3.17, seed * 5.41
    for v in verts:
        p = v.co
        # Superellipsoid squaring for chiseled standing-stone planes while keeping beveled edges
        ax, ay, az = abs(p.x), abs(p.y), abs(p.z)
        m_inf = max(ax, ay, az, 1e-5)
        # Blend sphere -> beveled stone slab
        sq = Vector((
            math.copysign(ax ** 0.62, p.x),
            math.copysign(ay ** 0.62, p.y),
            math.copysign(az ** 0.62, p.z),
        ))
        sq /= max(abs(sq.x), abs(sq.y), abs(sq.z), 1e-5)
        p_b = p.lerp(sq, 0.68)
        # Natural megalith taper & chiseled rock facets
        tz = (p_b.z + 1.0) * 0.5  # 0 bottom .. 1 top
        taper = 1.0 + (taper_top - 1.0) * tz
        rock = (
            math.sin(p_b.x * 3.8 + s1) * math.cos(p_b.z * 4.4 + s2) * 0.55
            + math.sin(p_b.y * 5.2 - p_b.z * 3.1 + s3) * 0.45
            + math.cos((p_b.x + p_b.y) * 6.5 + s2) * 0.25
        )
        # Stratified horizontal granite ledge chips
        strata = 0.05 * math.sin(p_b.z * 9.0 + s1)
        scale_r = 1.0 + crag * rock + strata
        lx = p_b.x * sx * taper * scale_r
        ly = p_b.y * sy * taper * scale_r
        lz = p_b.z * sz * (1.0 + crag * 0.45 * rock)
        if flat_bottom and lz < -sz * 0.72:
            lz = -sz * 0.86
        v.co = Vector(center) + (rot_m @ Vector((lx, ly, lz)))
    vert_set = set(verts)
    for f in bm.faces:
        if f.verts[0] in vert_set:
            f.material_index = mat_index
            f.smooth = False  # crisp chiseled stone facets!
    return verts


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
                u, v = (
                    (co.x * 1.3, co.y * 1.3)
                    if az >= ax and az >= ay
                    else ((co.y * 1.3, co.z * 1.3) if ax >= ay else (co.x * 1.3, co.z * 1.3))
                )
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
            ao += -min(0.36, conc * 26.0) if conc > 0 else min(0.05, -conc * 8.0)
        if v.normal.z < -0.18:
            ao -= (-v.normal.z - 0.18) * 0.16
        if ao_bias_fn:
            ao *= ao_bias_fn(v.co, v.normal)
        vert_ao[i] = max(0.28, min(1.0, ao))
    col_attr = mesh.color_attributes.get("Color") or mesh.color_attributes.new(
        name="Color", type="BYTE_COLOR", domain="CORNER"
    )
    mesh.color_attributes.active_color = col_attr
    for li, loop in enumerate(mesh.loops):
        a = vert_ao[loop.vertex_index]
        col_attr.data[li].color = (a, a, a, 1.0)


def finalize_mesh(name, bm, materials, subsurf_levels=0, solidify_thickness=0.0, solidify_mat_offset=0, uv_mode="cylindrical", ao_bias_fn=None, smooth_all=True, uv_scale=(1.0, 1.0)):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for m in materials:
        obj.data.materials.append(m)
    if not mesh.uv_layers:
        assign_clean_uvs(mesh, mode=uv_mode, uv_scale=uv_scale)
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
# CHARACTER-SPACE POSE & NLA ANIMATION ENGINE
# =============================================================================
class PoseHelper:
    def __init__(self, arm_obj, s=1.0, fwd=-1.0):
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
        self._apply(
            bname,
            Matrix.Rotation(turn_left, 3, self.axis_U)
            @ Matrix.Rotation(lean_right, 3, self.axis_F)
            @ Matrix.Rotation(-lean_fwd, 3, self.axis_R),
        )

    def limb(self, bname, swing_fwd=0.0, abduct_out=0.0, twist_in=0.0):
        side = 1.0 if bname.endswith("_R") else (-1.0 if bname.endswith("_L") else 0.0)
        self._apply(
            bname,
            Matrix.Rotation(swing_fwd, 3, self.axis_R)
            @ Matrix.Rotation(-side * abduct_out, 3, self.axis_F)
            @ Matrix.Rotation(side * twist_in, 3, self.axis_U),
        )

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


def enforce_ground_clearance(arm_obj, clip_name, min_y=0.0):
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
        lift = (min_y - worst_z) + 0.015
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


# =============================================================================
# ARCHETYPE 1: HURLEUR DU VOILE (`enemy_hurleur_voile.glb`, hover >= 0.08m)
# =============================================================================
HURLEUR_DEFORM = [
    "Root", "Hips", "Spine", "Spine1", "Chest", "Neck", "Head", "Jaw",
    "Shoulder_L", "UpperArm_L", "ForeArm_L", "Hand_L",
    "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R",
    "RobeFront_L", "RobeFront_R",
    "RobeBackTop", "RobeBackMid", "RobeBackHem",
    "Mantle_L", "Mantle_R",
    "Censer_L", "Censer_R",
]
HURLEUR_SOCKETS = ["WeaponSocket"]


def _add_acoustic_censer(bm, uv, top_pt, scale, mat_bronze, mat_bone, mat_emissive):
    """Builds a sculpted pierced bronze-and-bone resonance bell-horn censer."""
    # Upper suspension ring + bone collar
    _add_tube(bm, [top_pt + Vector((0, math.cos(k / 10 * 2 * math.pi) * 0.022 * scale, math.sin(k / 10 * 2 * math.pi) * 0.022 * scale)) for k in range(10)],
              [0.005 * scale] * 10, n_seg=5, closed=True, mat_index=mat_bronze, uv_layer=uv)
    # Flared bronze acoustic bell-cap & lower resonance horn rim
    prof = [
        (0.00, 0.018), (0.04, 0.044), (0.08, 0.072), (0.12, 0.076),
        (0.15, 0.062), (0.28, 0.066), (0.35, 0.095), (0.40, 0.082),
    ]
    n_s = 14
    rings = []
    for hf, rr in prof:
        z = top_pt.z - hf * scale
        rings.append([bm.verts.new((top_pt.x + math.cos(k / n_s * 2 * math.pi) * rr * scale,
                                    top_pt.y + math.sin(k / n_s * 2 * math.pi) * rr * scale, z)) for k in range(n_s)])
    for i in (0, 1, 2, 5, 6):  # leave open cage window between rings 3..5!
        for k in range(n_s):
            kn = (k + 1) % n_s
            f = bm.faces.new((rings[i][k], rings[i][kn], rings[i + 1][kn], rings[i + 1][k]))
            f.material_index = mat_bronze
            f.smooth = True
            f.loops[0][uv].uv = (k / n_s, prof[i][0] * 2.0)
            f.loops[1][uv].uv = ((k + 1) / n_s, prof[i][0] * 2.0)
            f.loops[2][uv].uv = ((k + 1) / n_s, prof[i + 1][0] * 2.0)
            f.loops[3][uv].uv = (k / n_s, prof[i + 1][0] * 2.0)
    # 6 vertical bone-and-bronze acoustic cage ribs bridging the glowing core
    for k in range(6):
        ang = k / 6.0 * 2.0 * math.pi
        ca, sa = math.cos(ang), math.sin(ang)
        pts = _catmull_rom([
            top_pt + Vector((ca * 0.064 * scale, sa * 0.064 * scale, -0.10 * scale)),
            top_pt + Vector((ca * 0.088 * scale, sa * 0.088 * scale, -0.21 * scale)),
            top_pt + Vector((ca * 0.072 * scale, sa * 0.072 * scale, -0.32 * scale)),
        ], 6)
        _add_tube(bm, pts, [0.0085 * scale] * 6, n_seg=5, mat_index=mat_bone if k % 2 == 0 else mat_bronze, uv_layer=uv)
    # Glowing inner resonance core
    ret = bmesh.ops.create_icosphere(
        bm, subdivisions=2, radius=1.0,
        matrix=Matrix.Translation(top_pt + Vector((0, 0, -0.21 * scale))) @ Matrix.Diagonal((0.044 * scale, 0.044 * scale, 0.078 * scale, 1.0))
    )
    vset = set(ret["verts"])
    for f in bm.faces:
        if f.verts[0] in vset:
            f.material_index = mat_emissive
            f.smooth = True
    # Hanging bronze clapper spike below horn
    _add_tube(bm, [top_pt + Vector((0, 0, -0.32 * scale)), top_pt + Vector((0, 0, -0.49 * scale))],
              [0.014 * scale, 0.004 * scale], n_seg=6, mat_index=mat_bronze, uv_layer=uv)


def build_hurleur_voile(tex_map, render_preview=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 109

    s = 1.0
    fwd, rgt = -1.0, -1.0

    mats = {
        "robe": make_pbr_mat("Hurleur_StormRobe", tex_map, "hurleur_robe", roughness_val=-1.0, normal_strength=1.22, double_sided=True),
        "lining": make_pbr_mat("Hurleur_Lining", tex_map, "hurleur_lining", roughness_val=-1.0, normal_strength=1.10, double_sided=True),
        "bone": make_pbr_mat("Hurleur_Bone", tex_map, "hurleur_bone", roughness_val=-1.0, normal_strength=1.24),
        "bronze": make_pbr_mat("Hurleur_Bronze", tex_map, "hurleur_bronze", metallic_val=-1.0, roughness_val=-1.0, normal_strength=1.32, double_sided=True),
        "maw_emissive": make_emissive_mat("Hurleur_Maw_Emissive", tex_map, "hurleur_emissive", color_lin=HURLEUR_CYAN_AMBER_LIN, strength=3.0),
        "runes_emissive": make_emissive_mat("Hurleur_Runes_Emissive", tex_map, "hurleur_emissive", color_lin=HURLEUR_CYAN_AMBER_LIN, strength=2.6),
    }

    j = {
        "root": Vector((0, 0, 0.0)),
        "hips": Vector((0, 0.02 * fwd, 1.18)),
        "spine": Vector((0, 0.01 * fwd, 1.38)),
        "spine1": Vector((0, -0.01 * fwd, 1.58)),
        "chest": Vector((0, 0.02 * fwd, 1.80)),
        "neck": Vector((0, 0.06 * fwd, 2.01)),
        "head": Vector((0, 0.10 * fwd, 2.11)),
        "head_top": Vector((0, 0.07 * fwd, 2.38)),
        "jaw": Vector((0, 0.08 * fwd, 2.06)),
    }
    for tag, side in (("R", 1.0), ("L", -1.0)):
        sx = side * rgt
        j[f"sh_{tag}"] = Vector((sx * 0.09, 0.02 * fwd, 1.94))
        j[f"ua_{tag}"] = Vector((sx * 0.27, 0.02 * fwd, 1.89))
        j[f"fa_{tag}"] = Vector((sx * 0.44, 0.14 * fwd, 1.54))
        j[f"ha_{tag}"] = Vector((sx * 0.44, 0.36 * fwd, 1.36 if side > 0 else 1.48))
        j[f"ha_tip_{tag}"] = Vector((sx * 0.44, 0.48 * fwd, 1.28 if side > 0 else 1.46))
        j[f"censer_{tag}"] = Vector((sx * 0.50, 0.14 * fwd, 1.94))
    j["weapon_socket"] = j["ha_R"].lerp(j["ha_tip_R"], 0.48)

    arm_data = bpy.data.armatures.new("Hurleur_ArmatureData")
    arm_obj = bpy.data.objects.new("enemy_hurleur_voile_Armature", arm_data)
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
    _add_edit_bone(eb, "Jaw", j["jaw"], j["jaw"] + Vector((0, 0.10 * fwd, -0.11)), "Head")
    for tag, side in (("L", -1.0), ("R", 1.0)):
        _add_edit_bone(eb, f"Shoulder_{tag}", j[f"sh_{tag}"], j[f"ua_{tag}"], "Chest")
        _add_edit_bone(eb, f"UpperArm_{tag}", j[f"ua_{tag}"], j[f"fa_{tag}"], f"Shoulder_{tag}", True)
        _add_edit_bone(eb, f"ForeArm_{tag}", j[f"fa_{tag}"], j[f"ha_{tag}"], f"UpperArm_{tag}", True)
        _add_edit_bone(eb, f"Hand_{tag}", j[f"ha_{tag}"], j[f"ha_tip_{tag}"], f"ForeArm_{tag}", True)
        _add_edit_bone(eb, f"RobeFront_{tag}", Vector((side * rgt * 0.19, 0.13 * fwd, 1.24)), Vector((side * rgt * 0.28, 0.08 * fwd, 0.26)), "Hips")
        _add_edit_bone(eb, f"Mantle_{tag}", Vector((side * rgt * 0.24, -0.02 * fwd, 1.94)), Vector((side * rgt * 0.44, -0.08 * fwd, 1.32)), "Chest")
        _add_edit_bone(eb, f"Censer_{tag}", j[f"censer_{tag}"], j[f"censer_{tag}"] - Vector((0, 0, 0.44)), "Chest")
    _add_edit_bone(eb, "RobeBackTop", Vector((0, -0.14 * fwd, 1.86)), Vector((0, -0.22 * fwd, 1.36)), "Chest")
    _add_edit_bone(eb, "RobeBackMid", Vector((0, -0.22 * fwd, 1.36)), Vector((0, -0.32 * fwd, 0.78)), "RobeBackTop", True)
    _add_edit_bone(eb, "RobeBackHem", Vector((0, -0.32 * fwd, 0.78)), Vector((0, -0.44 * fwd, 0.20)), "RobeBackMid", True)
    _add_edit_bone(eb, "WeaponSocket", j["weapon_socket"], j["weapon_socket"] + Vector((0, 0.12 * fwd, 0)), "Hand_R", False, deform=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    # 1. Elongated Gaunt Chanter Skull-Mask + Fluted Bronze Resonance Crown Prongs
    skull_c = j["head"] + Vector((0.0, 0.03 * fwd, 0.08))
    bm_sk = bmesh.new()
    uv_sk = bm_sk.loops.layers.uv.new("UVMap")
    cr_r = 0.132
    ret = bmesh.ops.create_icosphere(bm_sk, subdivisions=3, radius=cr_r)
    for v in ret["verts"]:
        p = v.co
        nx, ny, nz = p.x / cr_r, p.y / cr_r, p.z / cr_r
        yf = ny * fwd
        xr = nx * rgt
        sx, sz = 0.82, 1.24  # gaunt elongated liturgical mask silhouette!
        sy = 1.06 if yf < 0 else 1.04
        # Fierce downward-sloping gothic brow ridge & hollow gaunt cheeks
        brow_z = 0.15 - 0.09 * math.exp(-((xr * 3.2) ** 2))
        brow = math.exp(-(((nz - brow_z) / 0.14) ** 2)) * max(0.0, yf) ** 1.4
        sy += 0.34 * brow
        cheek = math.exp(-(((nz + 0.15) / 0.15) ** 2)) * math.exp(-(((abs(xr) - 0.54) / 0.20) ** 2)) * max(0.0, yf)
        sx += 0.24 * cheek
        sy += 0.20 * cheek
        if nz < -0.14:
            t_low = min(1.0, (-0.14 - nz) / 0.78)
            sx *= (1.0 - 0.30 * t_low)
            if yf > 0.22:
                # Deep hollowed screaming chant-maw cavity
                maw_d = abs(xr) / 0.46
                if maw_d < 1.0:
                    sy -= 0.48 * (1.0 - maw_d ** 2) * t_low
        if yf > 0.32:
            for ex in (-0.32, 0.32):
                d_eye = math.sqrt(((xr - ex) / 0.24) ** 2 + ((nz - 0.00) / 0.19) ** 2)
                if d_eye < 1.15:
                    sy -= 0.44 * math.exp(-(d_eye ** 2) * 2.1)
            d_nose = math.sqrt((xr / 0.12) ** 2 + ((nz + 0.20) / 0.22) ** 2)
            if d_nose < 1.0:
                sy -= 0.36 * (1.0 - d_nose) ** 1.4
        v.co = skull_c + Vector((p.x * sx, p.y * sy, p.z * sz))
    # Sculpted upper fangs/teeth framing the gaping chant-maw
    for ti in range(-3, 4):
        tx = ti * 0.015 * rgt
        tz = skull_c.z - 0.114 + abs(ti) * 0.003
        ty = skull_c.y + (0.105 - abs(ti) * 0.009) * fwd
        bmesh.ops.create_cube(bm_sk, size=1.0, matrix=Matrix.Translation((tx, ty, tz)) @ Matrix.Diagonal((0.009, 0.010, 0.026, 1.0)))
    for f in bm_sk.faces:
        f.material_index = 0
        f.smooth = True

    # Fluted bronze tuning-fork resonance crown halo & temple horn-prongs!
    halo_pts = [
        skull_c + Vector((math.sin(ang) * 0.215 * rgt, (-0.03 + 0.04 * math.cos(ang)) * fwd, 0.04 + math.cos(ang) * 0.225))
        for ang in [(-0.72 + 1.44 * (k / 14.0)) * math.pi for k in range(15)]
    ]
    _add_tube(bm_sk, halo_pts, [0.011 + 0.005 * math.sin(k / 14.0 * math.pi) for k in range(15)], n_seg=6, mat_index=1, uv_layer=uv_sk)
    for k, (ang_deg, plen) in enumerate(((-64, 0.16), (-36, 0.24), (0, 0.28), (36, 0.24), (64, 0.16))):
        ar = math.radians(ang_deg)
        base_p = skull_c + Vector((math.sin(ar) * 0.20 * rgt, -0.02 * fwd, 0.04 + math.cos(ar) * 0.21))
        tip_p = base_p + Vector((math.sin(ar) * plen * 0.72 * rgt, -0.05 * fwd, math.cos(ar) * plen))
        mid_p = base_p.lerp(tip_p, 0.5) + Vector((0, 0.03 * fwd, 0.02))
        _add_tube(bm_sk, _catmull_rom([base_p, mid_p, tip_p], 6), [0.013, 0.011, 0.009, 0.007, 0.0045, 0.002], n_seg=5, mat_index=1, uv_layer=uv_sk)
    skull_obj = finalize_mesh(
        "Hurleur_SkullCrown", bm_sk, [mats["bone"], mats["bronze"]], subsurf_levels=0, uv_mode="cylindrical",
        ao_bias_fn=lambda co, n: 0.42 if (co - skull_c).y * fwd > 0.03 and abs(co.z - skull_c.z) < 0.06 else 1.0,
    )
    bind_rigid(skull_obj, arm_obj, "Head")

    # 2. Hinged Gaunt Screaming Mandible (`Jaw` bone)
    bm_j = bmesh.new()
    uv_j = bm_j.loops.layers.uv.new("UVMap")
    j_pts = _catmull_rom([
        skull_c + Vector((0.068 * rgt, 0.010 * fwd, -0.048)),
        skull_c + Vector((0.058 * rgt, 0.040 * fwd, -0.162)),
        skull_c + Vector((0.032 * rgt, 0.104 * fwd, -0.198)),
        skull_c + Vector((0.0, 0.118 * fwd, -0.208)),
        skull_c + Vector((-0.032 * rgt, 0.104 * fwd, -0.198)),
        skull_c + Vector((-0.058 * rgt, 0.040 * fwd, -0.162)),
        skull_c + Vector((-0.068 * rgt, 0.010 * fwd, -0.048)),
    ], 15)
    _add_tube(bm_j, j_pts, [0.0155 * (0.9 + 0.42 * math.sin(i / 14.0 * math.pi)) for i in range(15)], n_seg=7, oval_b=1.40, mat_index=0, uv_layer=uv_j)
    for ti in range(-2, 3):
        tx = ti * 0.014 * rgt
        tz = skull_c.z - 0.172
        ty = skull_c.y + (0.098 - abs(ti) * 0.008) * fwd
        bmesh.ops.create_cube(bm_j, size=1.0, matrix=Matrix.Translation((tx, ty, tz)) @ Matrix.Diagonal((0.008, 0.009, 0.022, 1.0)))
    # Bronze chin-clasp acoustic tuning bar on mandible
    _add_tube(bm_j, [skull_c + Vector((0.0, 0.118 * fwd, -0.212)), skull_c + Vector((0.0, 0.112 * fwd, -0.264))],
              [0.011, 0.004], n_seg=5, mat_index=1, uv_layer=uv_j)
    jaw_obj = finalize_mesh("Hurleur_Jaw", bm_j, [mats["bone"], mats["bronze"]], subsurf_levels=0, uv_mode="box")
    bind_rigid(jaw_obj, arm_obj, "Jaw")

    # 3. Hollow Glowing Pale-Cyan/Amber Chant Maw Throat & Fierce Angled Slit Eyes (`Hurleur_Maw_Emissive`)
    bm_em = bmesh.new()
    # Wide glowing hollow chant-maw resonance core framed inside open jaws
    bmesh.ops.create_icosphere(
        bm_em, subdivisions=2, radius=1.0,
        matrix=Matrix.Translation(skull_c + Vector((0.0, 0.064 * fwd, -0.128))) @ Matrix.Diagonal((0.052, 0.048, 0.072, 1.0))
    )
    for side in (-1.0, 1.0):
        ec = skull_c + Vector((side * 0.039 * rgt, 0.098 * fwd, 0.002))
        em_m = (
            Matrix.Translation(ec)
            @ Euler((0.12 * fwd, side * 0.44 * rgt, side * 0.22 * rgt)).to_matrix().to_4x4()
            @ Matrix.Diagonal((0.030, 0.012, 0.0075, 1.0))  # razor-sharp scowling eye slits!
        )
        bmesh.ops.create_icosphere(bm_em, subdivisions=2, radius=1.0, matrix=em_m)
        w_pts = _catmull_rom([
            ec + Vector((side * 0.014 * rgt, 0.0, 0.004)),
            ec + Vector((side * 0.034 * rgt, -0.012 * fwd, 0.022)),
            ec + Vector((side * 0.056 * rgt, -0.032 * fwd, 0.050)),
        ], 5)
        _add_tube(bm_em, w_pts, [0.007, 0.0055, 0.004, 0.0022, 0.001], n_seg=5)
    maw_obj = finalize_mesh("Hurleur_MawEyes", bm_em, [mats["maw_emissive"]], subsurf_levels=0, uv_mode="box")
    bind_rigid(maw_obj, arm_obj, "Head")

    # 4. Exposed Runic Ribcage, Vertebrae & Glowing Resonance Thoracic Core
    bm_rb = bmesh.new()
    uv_rb = bm_rb.loops.layers.uv.new("UVMap")
    z_top, z_bot = j["neck"].z - 0.02, j["hips"].z - 0.03
    for i in range(10):
        tv = i / 9.0
        z = z_bot + (z_top - z_bot) * tv
        sp = Vector((0.0, (-0.085 - 0.02 * math.sin(tv * math.pi)) * fwd, z))
        bmesh.ops.create_cube(bm_rb, size=1.0, matrix=Matrix.Translation(sp) @ Matrix.Diagonal((0.044, 0.038, 0.032, 1.0)))
    # Sternum tuning-pipe plaque (bronze-rimmed)
    st_top = Vector((0.0, 0.118 * fwd, j["chest"].z + 0.075))
    st_bot = Vector((0.0, 0.126 * fwd, j["spine1"].z + 0.02))
    _add_tube(bm_rb, [st_top, st_top.lerp(st_bot, 0.5), st_bot], [0.036, 0.026, 0.012], n_seg=6, oval_b=0.42, mat_index=0, uv_layer=uv_rb)
    for ri in range(7):
        tv = ri / 6.0
        zr = (j["chest"].z + 0.068) + ((j["spine"].z + 0.06) - (j["chest"].z + 0.068)) * tv
        env = 0.86 + 0.22 * math.sin(tv * math.pi * 0.92) - 0.14 * (tv ** 2)
        floating = ri >= 5
        for side in (-1.0, 1.0):
            rx_max, ry_f = 0.168 * env, 0.132 * env
            pts = _catmull_rom([
                Vector((side * 0.020 * rgt, -0.084 * fwd, zr + 0.016)),
                Vector((side * rx_max * 0.88 * rgt, -0.060 * fwd, zr + 0.002)),
                Vector((side * rx_max * rgt, 0.026 * fwd, zr - 0.034)),
                Vector((side * (0.018 if not floating else rx_max * 0.44) * rgt, (ry_f if not floating else ry_f * 0.72) * fwd, zr - 0.060)),
            ], 9)
            r_rib = 0.0145 * (1.0 - 0.16 * tv)
            _add_tube(bm_rb, pts, [r_rib] * 9, n_seg=6, oval_b=1.4, mat_index=0, uv_layer=uv_rb)
    rib_obj = finalize_mesh("Hurleur_Ribcage", bm_rb, [mats["bone"]], subsurf_levels=0, uv_mode="cylindrical")
    bind_chain(rib_obj, arm_obj, ["Hips", "Spine", "Spine1", "Chest", "Neck"], falloff=0.22)

    # Glowing inner runic rib resonance core (`Hurleur_Runes_Emissive`)
    bm_rc = bmesh.new()
    rc_c = Vector((0.0, 0.03 * fwd, 1.66))
    bmesh.ops.create_icosphere(bm_rc, subdivisions=2, radius=1.0, matrix=Matrix.Translation(rc_c) @ Matrix.Diagonal((0.105, 0.088, 0.20, 1.0)))
    for side in (-1.0, 1.0):
        for ri, zr in enumerate((1.78, 1.66, 1.54)):
            vp = _catmull_rom([
                Vector((side * 0.04 * rgt, 0.09 * fwd, zr)),
                Vector((side * (0.14 - 0.01 * ri) * rgt, 0.11 * fwd, zr - 0.025)),
                Vector((side * (0.17 - 0.015 * ri) * rgt, 0.03 * fwd, zr - 0.05)),
            ], 6)
            _add_tube(bm_rc, vp, [0.012, 0.010, 0.0085, 0.007, 0.005, 0.002], n_seg=5)
    rc_obj = finalize_mesh("Hurleur_RunicCore", bm_rc, [mats["runes_emissive"]], subsurf_levels=0, uv_mode="cylindrical")
    bind_chain(rc_obj, arm_obj, ["Spine", "Spine1", "Chest"], falloff=0.22)

    # 5. Gaunt Skeletal Arms + Elongated Talons + Sweeping Tattered Choir Sleeves
    for tag, side in (("R", 1.0), ("L", -1.0)):
        bm_a = bmesh.new()
        uv_a = bm_a.loops.layers.uv.new("UVMap")
        p_ua, p_fa, p_ha = j[f"ua_{tag}"], j[f"fa_{tag}"], j[f"ha_{tag}"]
        _add_tube(bm_a, [p_ua, p_ua.lerp(p_fa, 0.5), p_fa], [0.036, 0.025, 0.033], n_seg=6, mat_index=0, uv_layer=uv_a)
        d_fore = (p_ha - p_fa).normalized()
        f_v = d_fore.cross(Vector((0, 0, 1)))
        f_v = Vector((0, fwd, 0)) if f_v.length < 1e-4 else f_v.normalized()
        if f_v.dot(Vector((0, fwd, 0))) < 0:
            f_v = -f_v
        u_v = f_v.cross(d_fore).normalized()
        if u_v.z < 0:
            u_v = -u_v
        for off_s in (-0.013, 0.013):
            off = f_v * off_s
            _add_tube(bm_a, [p_fa + off * 0.8, p_fa.lerp(p_ha, 0.5) + off * 1.2, p_ha + off * 0.72],
                      [0.018, 0.014, 0.018], n_seg=5, mat_index=0, uv_layer=uv_a)
        # Elongated gaunt skeletal fingers
        palm_tip = p_ha + d_fore * 0.066
        _add_tube(bm_a, [p_ha, palm_tip], [0.028, 0.038], n_seg=6, oval_b=0.50, mat_index=0, uv_layer=uv_a)
        curl = (-u_v * 0.88 + f_v * 0.18).normalized()
        g_c = 0.74 if side > 0 else 0.42
        for f_off, fl, rad in ((0.026, 0.145, 0.010), (0.009, 0.165, 0.011), (-0.009, 0.155, 0.010), (-0.026, 0.130, 0.009)):
            b0 = palm_tip - d_fore * 0.005 + f_v * f_off
            b1 = b0 + d_fore * (fl * 0.44) + curl * (fl * 0.14 * g_c)
            b2 = b1 + d_fore * (fl * 0.34) + curl * (fl * 0.44 * g_c)
            b3 = b2 + curl * (fl * 0.46 * g_c)
            _add_tube(bm_a, _catmull_rom([b0, b1, b2, b3], 5),
                      [rad * (1.0 - 0.78 * (k / 4.0) ** 1.3) for k in range(5)], n_seg=5, mat_index=0, uv_layer=uv_a)
        arm_m = finalize_mesh(f"Hurleur_Arm_{tag}", bm_a, [mats["bone"]], subsurf_levels=0, uv_mode="cylindrical")
        bind_chain(arm_m, arm_obj, [f"Shoulder_{tag}", f"UpperArm_{tag}", f"ForeArm_{tag}", f"Hand_{tag}"], falloff=0.18)

        # Long dramatic tattered choir sleeve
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
            cp = p_ua.lerp(p_fa, tl * 1.06) + Vector((0, 0, -0.09 * tl))
            rad_f = 0.088 + 0.048 * tl
            rad_u = 0.092 + 0.082 * (tl ** 1.3)
            row = []
            for ic in range(n_c):
                ang = ic / n_c * 2.0 * math.pi
                sa, ca = math.sin(ang), math.cos(ang)
                droop = max(0.0, -sa) * 0.34 * (tl ** 1.3) * (0.72 + 0.46 * abs(math.sin(ang * 3.0)))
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
        sl_obj = finalize_mesh(f"Hurleur_Sleeve_{tag}", bm_sl, [mats["robe"]], subsurf_levels=0, solidify_thickness=0.011)
        bind_chain(sl_obj, arm_obj, [f"Shoulder_{tag}", f"UpperArm_{tag}", f"ForeArm_{tag}"], falloff=0.22)

    # 6. High-Collared Tattered Choir Hood (swept open slightly to show bronze crown prongs!)
    bm_hd = bmesh.new()
    uv_hd = bm_hd.loops.layers.uv.new("UVMap")
    n_u = 18
    st = [
        (0.11, 0.165, 0.190, -0.025),
        (0.02, 0.185, 0.215, 0.002),
        (-0.09, 0.175, 0.220, -0.008),
        (-0.20, 0.130, 0.192, -0.036),
        (-0.33, 0.068, 0.138, -0.082),
        (-0.46, 0.024, 0.080, -0.135),
    ]
    rings = []
    for si, (yo, rx, rz, z_off) in enumerate(st):
        row = []
        tv = si / (len(st) - 1)
        for iu in range(n_u):
            tu = iu / (n_u - 1)
            ang = (tu - 0.5) * 2.0 * (0.76 * math.pi)
            sa, ca = math.sin(ang), math.cos(ang)
            peak = 0.082 * (max(0.0, ca) ** 3.4) * (1.0 - 0.25 * tv)
            x = sa * rx * rgt
            y = skull_c.y + yo * fwd
            z = skull_c.z + ca * rz + peak + z_off
            if abs(tu - 0.5) > 0.34 and si <= 2:
                z = max(j["neck"].z - 0.07, z)
            row.append(bm_hd.verts.new((x, y, z)))
        rings.append(row)
    for si in range(len(rings) - 1):
        for iu in range(n_u - 1):
            f = bm_hd.faces.new((rings[si][iu], rings[si][iu + 1], rings[si + 1][iu + 1], rings[si + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_hd].uv = (iu / (n_u - 1) * 1.4, si / (len(rings) - 1))
            f.loops[1][uv_hd].uv = ((iu + 1) / (n_u - 1) * 1.4, si / (len(rings) - 1))
            f.loops[2][uv_hd].uv = ((iu + 1) / (n_u - 1) * 1.4, (si + 1) / (len(rings) - 1))
            f.loops[3][uv_hd].uv = (iu / (n_u - 1) * 1.4, (si + 1) / (len(rings) - 1))
    hood_obj = finalize_mesh("Hurleur_ChoirHood", bm_hd, [mats["robe"], mats["lining"]], subsurf_levels=1, solidify_thickness=0.013, solidify_mat_offset=1)
    bind_chain(hood_obj, arm_obj, ["Chest", "Neck", "Head"], falloff=0.24)

    # 7. Dark Pleated Inner Void Skirt + Bronze Waist Chain + Tall Parted Storm-Violet/Slate Choir Robe
    bm_in = bmesh.new()
    uv_in = bm_in.loops.layers.uv.new("UVMap")
    n_ui, n_vi = 22, 8
    irings = []
    for iv in range(n_vi):
        tv = iv / (n_vi - 1)
        z = 1.30 - (1.30 - 0.22) * tv
        rx = 0.16 + 0.13 * (tv ** 1.15)
        ry = 0.13 + 0.11 * (tv ** 1.15)
        row = []
        for iu in range(n_ui):
            ang = iu / n_ui * 2.0 * math.pi
            pleat = 0.022 * math.sin(ang * 8.0) * (0.25 + 0.75 * tv)
            jag = 0.14 * abs(math.sin(ang * 5.5 + 0.4)) * (tv ** 2.3)
            row.append(bm_in.verts.new((math.cos(ang) * (rx + pleat) * rgt, (math.sin(ang) * (ry + pleat) - 0.04 * tv) * fwd, max(0.18, z + jag))))
        irings.append(row)
    for iv in range(n_vi - 1):
        for iu in range(n_ui):
            iun = (iu + 1) % n_ui
            f = bm_in.faces.new((irings[iv][iu], irings[iv][iun], irings[iv + 1][iun], irings[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_in].uv = (iu / n_ui * 1.8, 1.0 - iv / (n_vi - 1))
            f.loops[1][uv_in].uv = ((iu + 1) / n_ui * 1.8, 1.0 - iv / (n_vi - 1))
            f.loops[2][uv_in].uv = ((iu + 1) / n_ui * 1.8, 1.0 - (iv + 1) / (n_vi - 1))
            f.loops[3][uv_in].uv = (iu / n_ui * 1.8, 1.0 - (iv + 1) / (n_vi - 1))
    # Bronze liturgical chain draped across the lower ribs/waist
    _add_chain_between(bm_in, uv_in, [(-0.22 * rgt, 0.16 * fwd, 1.32), (0.0, 0.21 * fwd, 1.18), (0.22 * rgt, 0.16 * fwd, 1.32)], 11, 0.024, 0.007, 1)
    inner_obj = finalize_mesh("Hurleur_InnerSkirt", bm_in, [mats["lining"], mats["bronze"]], subsurf_levels=0, solidify_thickness=0.010, ao_bias_fn=lambda co, n: 0.52)
    bind_chain(inner_obj, arm_obj, ["Hips", "RobeFront_L", "RobeFront_R", "RobeBackMid", "RobeBackHem"], falloff=0.38)

    bm_rbc = bmesh.new()
    uv_rc = bm_rbc.loops.layers.uv.new("UVMap")
    n_u, n_v = 26, 12
    grid = []
    for iv in range(n_v):
        tv = iv / (n_v - 1)
        z_base = 1.98 - tv * 1.76
        rx = 0.24 + 0.20 * (tv ** 1.15) + 0.04 * math.sin(tv * math.pi)
        ryf = 0.18 + 0.08 * tv
        ryb = 0.20 + 0.30 * (tv ** 1.3)
        row = []
        for iu in range(n_u):
            tu = iu / (n_u - 1)
            open_half = 0.13 + 0.14 * min(1.0, tv * 1.35)
            ang = open_half * math.pi + tu * (2.0 - 2.0 * open_half) * math.pi
            sa, ca = math.sin(ang), math.cos(ang)
            fold = 0.032 * math.sin(tu * 14.0 * math.pi) * (0.25 + 0.75 * tv)
            jag = (0.10 + 0.18 * abs(math.sin(tu * 9.0 * math.pi + 0.6))) * (tv ** 2.5)
            z = max(0.16, z_base + jag)
            row.append(bm_rbc.verts.new((sa * (rx + fold) * rgt, (ca * (ryf if ca >= 0 else ryb) + fold * 0.5 - 0.10 * (tv ** 1.6)) * fwd, z)))
        grid.append(row)
    for iv in range(n_v - 1):
        for iu in range(n_u - 1):
            f = bm_rbc.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_rc].uv = (iu / (n_u - 1) * 2.2, 1.0 - iv / (n_v - 1))
            f.loops[1][uv_rc].uv = ((iu + 1) / (n_u - 1) * 2.2, 1.0 - iv / (n_v - 1))
            f.loops[2][uv_rc].uv = ((iu + 1) / (n_u - 1) * 2.2, 1.0 - (iv + 1) / (n_v - 1))
            f.loops[3][uv_rc].uv = (iu / (n_u - 1) * 2.2, 1.0 - (iv + 1) / (n_v - 1))
    # Trailing tattered ribbon tails (hovering cleanly >= 0.14m)
    for k in range(8):
        ang = (0.30 + 1.40 * (k / 7.0)) * math.pi
        sa, ca = math.sin(ang), math.cos(ang)
        z_end = 0.15 + 0.14 * abs(math.sin(k * 1.8))
        pts = _catmull_rom([
            (sa * 0.27 * rgt, ca * 0.21 * fwd, 1.06 + 0.08 * (k % 2)),
            (sa * 0.39 * rgt, (ca * 0.33 - 0.10) * fwd, 0.60),
            (sa * (0.48 + 0.05 * math.sin(k)) * rgt, (ca * 0.44 - 0.26) * fwd, z_end),
        ], 9)
        w = [0.13 * (1.0 - 0.72 * (i / 8.0)) + 0.018 for i in range(9)]
        _add_ribbon(bm_rbc, uv_rc, pts, w, mat_index=k % 2, seed=k * 1.4)
    robe_obj = finalize_mesh("Hurleur_Robe", bm_rbc, [mats["robe"], mats["lining"]], subsurf_levels=0, solidify_thickness=0.013)
    bind_chain(robe_obj, arm_obj, ["Chest", "Spine1", "Hips", "RobeFront_L", "RobeFront_R", "RobeBackTop", "RobeBackMid", "RobeBackHem"], falloff=0.35)

    # Layered asymmetric choir shoulder stole & liturgical mantle
    bm_mt = bmesh.new()
    uv_mt = bm_mt.loops.layers.uv.new("UVMap")
    nu_m, nv_m = 22, 6
    mg = []
    for iv in range(nv_m):
        tv = iv / (nv_m - 1)
        row = []
        for iu in range(nu_m):
            tu = iu / (nu_m - 1)
            ang = 0.18 * math.pi + tu * 1.64 * math.pi
            sa, ca = math.sin(ang), math.cos(ang)
            rx = 0.27 + 0.24 * tv + 0.04 * abs(sa)
            ry = 0.21 + 0.14 * tv
            jag = 0.14 * abs(math.sin(tu * 8.0 * math.pi + 0.8)) * (tv ** 2.0)
            row.append(bm_mt.verts.new((sa * rx * rgt, (ca * ry - 0.06 * tv) * fwd, 1.98 - 0.56 * tv + jag)))
        mg.append(row)
    for iv in range(nv_m - 1):
        for iu in range(nu_m - 1):
            f = bm_mt.faces.new((mg[iv][iu], mg[iv][iu + 1], mg[iv + 1][iu + 1], mg[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_mt].uv = (iu / (nu_m - 1) * 1.8, 1.0 - iv / (nv_m - 1))
            f.loops[1][uv_mt].uv = ((iu + 1) / (nu_m - 1) * 1.8, 1.0 - iv / (nv_m - 1))
            f.loops[2][uv_mt].uv = ((iu + 1) / (nu_m - 1) * 1.8, 1.0 - (iv + 1) / (nv_m - 1))
            f.loops[3][uv_mt].uv = (iu / (nu_m - 1) * 1.8, 1.0 - (iv + 1) / (nv_m - 1))
    mantle_obj = finalize_mesh("Hurleur_Mantle", bm_mt, [mats["robe"]], subsurf_levels=0, solidify_thickness=0.012)
    bind_chain(mantle_obj, arm_obj, ["Chest", "Mantle_L", "Mantle_R", "RobeBackTop", "UpperArm_L", "UpperArm_R"], falloff=0.28)

    # 8. Flanking Floating Bronze-and-Bone Resonance Censers (`Censer_L` / `Censer_R`)
    for tag, side in (("L", -1.0), ("R", 1.0)):
        bm_cn = bmesh.new()
        uv_cn = bm_cn.loops.layers.uv.new("UVMap")
        cp = j[f"censer_{tag}"]
        # Curved bronze/bone shoulder suspension bracket & short chain
        br_pts = _catmull_rom([
            Vector((side * 0.22 * rgt, -0.02 * fwd, 1.96)),
            Vector((side * 0.36 * rgt, -0.01 * fwd, 2.08)),
            cp + Vector((0, 0, 0.04)),
        ], 7)
        _add_tube(bm_cn, br_pts, [0.014, 0.012, 0.011, 0.010, 0.009, 0.008, 0.007], n_seg=6, mat_index=0, uv_layer=uv_cn)
        _add_acoustic_censer(bm_cn, uv_cn, cp, scale=0.88, mat_bronze=0, mat_bone=1, mat_emissive=2)
        cn_obj = finalize_mesh(f"Hurleur_Censer_{tag}", bm_cn, [mats["bronze"], mats["bone"], mats["runes_emissive"]], subsurf_levels=0, uv_mode="box")
        bind_rigid(cn_obj, arm_obj, f"Censer_{tag}")

    # 9. Hand-Held Bone-and-Bronze Resonance Bell-Horn Staff (`Hand_R` / `WeaponSocket`)
    bm_st = bmesh.new()
    uv_st = bm_st.loops.layers.uv.new("UVMap")
    p_g = j["weapon_socket"]
    st_dir = Vector((0.20 * rgt, 0.14 * fwd, 0.96)).normalized()
    p_bot = p_g - st_dir * 0.72
    p_top = p_g + st_dir * 0.94
    shaft = _catmull_rom([p_bot, p_g - st_dir * 0.25, p_g, p_g + st_dir * 0.45 + Vector((0.03 * rgt, 0.02 * fwd, 0)), p_top], 12)
    _add_tube(bm_st, shaft, [0.016 + 0.004 * math.sin(i * 0.9) for i in range(12)], n_seg=7, mat_index=1, uv_layer=uv_st)
    # Bronze resonance collar rings along staff
    for frac in (-0.35, 0.08, 0.65, 0.92):
        rp = p_g + st_dir * frac
        _add_tube(bm_st, [rp + Vector((math.cos(k / 10 * 2 * math.pi) * 0.028, math.sin(k / 10 * 2 * math.pi) * 0.028, 0)) for k in range(10)],
                  [0.007] * 10, n_seg=5, closed=True, mat_index=0, uv_layer=uv_st)
    # Curved tuning-horn bell finial & hanging mini resonance censer at staff tip!
    for sgn in (-1.0, 1.0):
        prong = _catmull_rom([
            p_top - st_dir * 0.04,
            p_top + Vector((sgn * 0.14 * rgt, 0.04 * fwd, 0.10)),
            p_top + Vector((sgn * 0.11 * rgt, 0.12 * fwd, 0.26)),
        ], 7)
        _add_tube(bm_st, prong, [0.016, 0.014, 0.012, 0.010, 0.008, 0.005, 0.002], n_seg=6, mat_index=0, uv_layer=uv_st)
    _add_acoustic_censer(bm_st, uv_st, p_top + Vector((0.0, 0.08 * fwd, 0.04)), scale=0.68, mat_bronze=0, mat_bone=1, mat_emissive=2)
    staff_obj = finalize_mesh("Hurleur_ResonanceStaff", bm_st, [mats["bronze"], mats["bone"], mats["maw_emissive"]], subsurf_levels=0, uv_mode="box")
    bind_rigid(staff_obj, arm_obj, "Hand_R")

    # 10. Expressive 6 NLA Animation Clips
    def anim_idle(ph, t):
        a = t * 2.0 * math.pi
        br, sw = math.sin(a), math.sin(a * 2.0 + 0.5)
        ph.set_hips_offset(dx_r=0.04 * sw, dy_f=0.02 * math.cos(a), dz_u=0.07 * br)
        ph.torso("Spine", lean_fwd=0.06 + 0.03 * br, lean_right=0.03 * sw)
        ph.torso("Chest", lean_fwd=0.04 + 0.03 * br, turn_left=0.05 * sw)
        ph.torso("Head", lean_fwd=-0.06 + 0.05 * br, turn_left=-0.06 * sw)
        ph.jaw_open(0.14 + 0.09 * (0.5 + 0.5 * br))
        ph.limb("UpperArm_R", swing_fwd=0.22 + 0.06 * br, abduct_out=0.14 + 0.04 * sw)
        ph.limb("ForeArm_R", swing_fwd=0.38 + 0.06 * math.sin(a + 0.6))
        ph.limb("UpperArm_L", swing_fwd=0.38 - 0.08 * br, abduct_out=0.22 + 0.06 * br)
        ph.limb("ForeArm_L", swing_fwd=0.42 + 0.08 * sw, abduct_out=-0.12)
        ph.limb("Censer_L", swing_fwd=0.08 * math.sin(a + 0.8), abduct_out=0.10 * math.cos(a))
        ph.limb("Censer_R", swing_fwd=-0.08 * math.sin(a + 1.4), abduct_out=0.10 * math.sin(a))
        ph.limb("RobeBackMid", swing_fwd=-0.06 + 0.10 * math.sin(a + 0.9))
        ph.limb("RobeBackHem", swing_fwd=-0.08 + 0.14 * math.sin(a + 1.8))

    def anim_windup(ph, t):
        e = math.sin(min(1.0, t * 1.15) * math.pi * 0.5)
        ph.set_hips_offset(dy_f=-0.14 * e, dz_u=0.18 * e)
        ph.torso("Spine", lean_fwd=-0.22 * e)
        ph.torso("Chest", lean_fwd=-0.26 * e)
        ph.torso("Head", lean_fwd=-0.34 * e)
        ph.jaw_open(0.62 * e)
        ph.limb("UpperArm_R", swing_fwd=0.72 * e, abduct_out=0.78 * e)
        ph.limb("ForeArm_R", swing_fwd=0.28 * e)
        ph.limb("UpperArm_L", swing_fwd=0.64 * e, abduct_out=0.84 * e)
        ph.limb("ForeArm_L", swing_fwd=0.18 * e)
        ph.limb("Censer_L", abduct_out=0.36 * e, swing_fwd=-0.18 * e)
        ph.limb("Censer_R", abduct_out=0.36 * e, swing_fwd=-0.18 * e)
        ph.limb("RobeBackHem", swing_fwd=0.28 * e)

    def anim_strike(ph, t):
        shriek = math.sin(min(1.0, t * 2.2) * math.pi * 0.5) if t < 0.44 else max(0.0, 1.0 - (t - 0.44) / 0.56)
        ph.set_hips_offset(dy_f=0.26 * shriek, dz_u=0.04 * shriek)
        ph.torso("Spine", lean_fwd=0.36 * shriek, turn_left=0.14 * shriek)
        ph.torso("Chest", lean_fwd=0.34 * shriek, turn_left=0.18 * shriek)
        ph.torso("Head", lean_fwd=-0.22 * shriek)
        ph.jaw_open(0.72 * shriek)
        ph.limb("UpperArm_R", swing_fwd=1.18 * shriek, abduct_out=-0.16 * shriek)
        ph.limb("ForeArm_R", swing_fwd=0.46 * shriek)
        ph.limb("UpperArm_L", swing_fwd=1.06 * shriek, abduct_out=0.26 * shriek)
        ph.limb("ForeArm_L", swing_fwd=0.36 * shriek)
        ph.limb("Censer_L", swing_fwd=0.42 * shriek, abduct_out=0.28 * shriek)
        ph.limb("Censer_R", swing_fwd=0.42 * shriek, abduct_out=0.28 * shriek)
        ph.limb("RobeBackMid", swing_fwd=-0.34 * shriek)
        ph.limb("RobeBackHem", swing_fwd=-0.42 * shriek)

    def anim_hurt(ph, t):
        k = math.sin(t * math.pi)
        ph.set_hips_offset(dy_f=-0.20 * k, dz_u=0.06 * k)
        ph.torso("Spine", lean_fwd=-0.28 * k, lean_right=0.14 * k)
        ph.torso("Chest", lean_fwd=-0.22 * k, turn_left=0.22 * k)
        ph.torso("Head", lean_fwd=-0.26 * k, turn_left=0.32 * k)
        ph.jaw_open(0.40 * k)
        ph.limb("UpperArm_R", swing_fwd=0.34 * k, abduct_out=0.58 * k)
        ph.limb("UpperArm_L", swing_fwd=0.48 * k, abduct_out=0.52 * k)
        ph.limb("Censer_L", abduct_out=0.40 * k, swing_fwd=-0.28 * k)
        ph.limb("Censer_R", abduct_out=-0.20 * k, swing_fwd=0.32 * k)

    def anim_stagger(ph, t):
        a = t * 2.0 * math.pi
        rl = math.sin(a)
        ph.set_hips_offset(dx_r=0.08 * rl, dz_u=-0.04 + 0.04 * math.cos(a * 2.0))
        ph.torso("Spine", lean_fwd=0.28, lean_right=0.12 * rl)
        ph.torso("Chest", lean_fwd=0.24, turn_left=0.16 * rl)
        ph.torso("Head", lean_fwd=0.32 + 0.08 * math.sin(a * 2.0), lean_right=-0.10 * rl)
        ph.jaw_open(0.28 + 0.08 * abs(rl))
        ph.limb("UpperArm_R", swing_fwd=0.18 + 0.14 * rl, abduct_out=0.30)
        ph.limb("UpperArm_L", swing_fwd=0.18 - 0.14 * rl, abduct_out=0.32)
        ph.limb("Censer_L", abduct_out=0.24 * rl)
        ph.limb("Censer_R", abduct_out=-0.24 * rl)

    def anim_death(ph, t):
        wail = math.sin(min(1.0, t / 0.34) * math.pi * 0.5) if t < 0.34 else max(0.0, 1.0 - (t - 0.34) / 0.24)
        col = max(0.0, min(1.0, (t - 0.28) / 0.72)) ** 1.3
        ph.set_hips_offset(dy_f=-0.16 * wail - 0.08 * col, dz_u=0.16 * wail - 0.04 * col)
        ph.torso("Spine", lean_fwd=-0.38 * wail + 0.42 * col)
        ph.torso("Chest", lean_fwd=-0.34 * wail + 0.38 * col, lean_right=0.18 * col)
        ph.torso("Head", lean_fwd=-0.46 * wail + 0.48 * col)
        ph.jaw_open(0.70 * wail + 0.36 * col)
        ph.limb("UpperArm_R", swing_fwd=0.78 * wail - 0.12 * col, abduct_out=0.90 * wail + 0.38 * col)
        ph.limb("UpperArm_L", swing_fwd=0.78 * wail - 0.10 * col, abduct_out=0.90 * wail + 0.36 * col)
        ph.limb("Censer_L", abduct_out=0.45 * wail + 0.24 * col)
        ph.limb("Censer_R", abduct_out=0.45 * wail + 0.24 * col)

    clips = [
        ("Idle", 3.6, anim_idle, 19),
        ("Windup", 1.1, anim_windup, 11),
        ("Strike", 0.85, anim_strike, 11),
        ("Hurt", 0.65, anim_hurt, 9),
        ("Stagger", 1.4, anim_stagger, 13),
        ("Death", 1.3, anim_death, 13),
    ]
    for cn, dur, fn, nk in clips:
        create_action_nla(arm_obj, cn, dur, s, HURLEUR_DEFORM, fn, n_keys=nk, fwd=fwd)
        enforce_ground_clearance(arm_obj, cn, min_y=0.10)

    rep = export_optimize_verify(
        "enemy_hurleur_voile", arm_obj, HURLEUR_DEFORM + HURLEUR_SOCKETS,
        [c[0] for c in clips], min_y_contract=0.08
    )
    if render_preview:
        render_enemy_previews("hurleur", rgt, fwd, cam_dist=4.15, cam_z=1.50, tgt_z=1.28, accent_col=(0.45, 0.88, 0.84))
    return rep


# =============================================================================
# ARCHETYPE 2: GARDE-CAIRN (`enemy_garde_cairn.glb`, grounded >= 0.00m)
# =============================================================================
CAIRN_DEFORM = [
    "Root", "Hips", "Spine", "Spine1", "Chest", "Neck", "Head",
    "Shoulder_L", "UpperArm_L", "ForeArm_L", "Hand_L",
    "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R",
    "Thigh_L", "Shin_L", "Foot_L",
    "Thigh_R", "Shin_R", "Foot_R",
    "Loincloth",
]
CAIRN_SOCKETS = ["WeaponSocket"]


def build_garde_cairn(tex_map, render_preview=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 115

    s = 1.0
    fwd, rgt = -1.0, -1.0

    mats = {
        "granite": make_pbr_mat("Cairn_Granite", tex_map, "cairn_granite", roughness_val=-1.0, normal_strength=1.35),
        "dolmen": make_pbr_mat("Cairn_DolmenCarved", tex_map, "cairn_dolmen", roughness_val=-1.0, normal_strength=1.42),
        "iron": make_pbr_mat("Cairn_IronLash", tex_map, "cairn_iron", metallic_val=-1.0, roughness_val=-1.0, normal_strength=1.20),
        "peat_cloth": make_pbr_mat("Cairn_PeatCloth", tex_map, "cairn_peat_cloth", roughness_val=-1.0, normal_strength=1.20, double_sided=True),
        "runes": make_emissive_mat("Cairn_Runes_Emissive", tex_map, "cairn_amber_emissive", color_lin=CAIRN_AMBER_LIN, strength=2.9),
        "eyes": make_emissive_mat("Cairn_Eyes_Emissive", tex_map, "cairn_amber_emissive", color_lin=CAIRN_AMBER_LIN, strength=3.3),
    }

    # Broad hulking cairn sentinel proportions (~2.52m tall, grounded feet at Z = 0.00m!)
    j = {
        "root": Vector((0, 0, 0.0)),
        "hips": Vector((0, 0.00 * fwd, 1.04)),
        "spine": Vector((0, 0.01 * fwd, 1.28)),
        "spine1": Vector((0, 0.02 * fwd, 1.54)),
        "chest": Vector((0, 0.05 * fwd, 1.84)),
        "neck": Vector((0, 0.10 * fwd, 2.06)),
        "head": Vector((0, 0.14 * fwd, 2.16)),
        "head_top": Vector((0, 0.12 * fwd, 2.46)),
    }
    for tag, side in (("R", 1.0), ("L", -1.0)):
        sx = side * rgt
        j[f"sh_{tag}"] = Vector((sx * 0.22, 0.03 * fwd, 1.94))
        j[f"ua_{tag}"] = Vector((sx * 0.50, 0.04 * fwd, 1.88))
        j[f"fa_{tag}"] = Vector((sx * 0.66, 0.16 * fwd, 1.40))
        j[f"ha_{tag}"] = Vector((sx * 0.64, 0.34 * fwd, 1.00 if side > 0 else 1.12))
        j[f"ha_tip_{tag}"] = Vector((sx * 0.64, 0.44 * fwd, 0.88 if side > 0 else 1.06))
        j[f"th_{tag}"] = Vector((sx * 0.24, 0.00 * fwd, 1.00))
        j[f"kn_{tag}"] = Vector((sx * 0.28, 0.06 * fwd, 0.54))
        j[f"ft_{tag}"] = Vector((sx * 0.30, 0.02 * fwd, 0.12))
        j[f"ft_tip_{tag}"] = Vector((sx * 0.30, 0.22 * fwd, 0.04))
    j["weapon_socket"] = j["ha_R"].lerp(j["ha_tip_R"], 0.45)

    arm_data = bpy.data.armatures.new("Cairn_ArmatureData")
    arm_obj = bpy.data.objects.new("enemy_garde_cairn_Armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    _add_edit_bone(eb, "Root", j["root"], Vector((0, 0, 0.24)))
    _add_edit_bone(eb, "Hips", j["hips"], j["spine"], "Root")
    _add_edit_bone(eb, "Spine", j["spine"], j["spine1"], "Hips", True)
    _add_edit_bone(eb, "Spine1", j["spine1"], j["chest"], "Spine", True)
    _add_edit_bone(eb, "Chest", j["chest"], j["neck"], "Spine1", True)
    _add_edit_bone(eb, "Neck", j["neck"], j["head"], "Chest", True)
    _add_edit_bone(eb, "Head", j["head"], j["head_top"], "Neck", True)
    for tag, side in (("L", -1.0), ("R", 1.0)):
        _add_edit_bone(eb, f"Shoulder_{tag}", j[f"sh_{tag}"], j[f"ua_{tag}"], "Chest")
        _add_edit_bone(eb, f"UpperArm_{tag}", j[f"ua_{tag}"], j[f"fa_{tag}"], f"Shoulder_{tag}", True)
        _add_edit_bone(eb, f"ForeArm_{tag}", j[f"fa_{tag}"], j[f"ha_{tag}"], f"UpperArm_{tag}", True)
        _add_edit_bone(eb, f"Hand_{tag}", j[f"ha_{tag}"], j[f"ha_tip_{tag}"], f"ForeArm_{tag}", True)
        _add_edit_bone(eb, f"Thigh_{tag}", j[f"th_{tag}"], j[f"kn_{tag}"], "Hips")
        _add_edit_bone(eb, f"Shin_{tag}", j[f"kn_{tag}"], j[f"ft_{tag}"], f"Thigh_{tag}", True)
        _add_edit_bone(eb, f"Foot_{tag}", j[f"ft_{tag}"], j[f"ft_tip_{tag}"], f"Shin_{tag}", True)
    _add_edit_bone(eb, "Loincloth", Vector((0, 0.14 * fwd, 1.00)), Vector((0, 0.16 * fwd, 0.34)), "Hips")
    _add_edit_bone(eb, "WeaponSocket", j["weapon_socket"], j["weapon_socket"] + Vector((0, 0.14 * fwd, 0)), "Hand_R", False, deform=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    # 1. Capstone Monolith Head + Recessed Peat-Amber Visor Slit
    hc = j["head"] + Vector((0, 0.02 * fwd, 0.09))
    bm_h = bmesh.new()
    _add_carved_monolith(bm_h, hc, (0.34, 0.32, 0.36), rot_euler=(0.06 * fwd, 0.0, 0.04), seed=11, mat_index=0, subdivisions=2, crag=0.14, taper_top=0.82)
    # Brow visor overhang capstone
    _add_carved_monolith(bm_h, hc + Vector((0, 0.06 * fwd, 0.11)), (0.36, 0.24, 0.13), rot_euler=(0.14 * fwd, 0.0, 0.0), seed=12, mat_index=1, subdivisions=2, crag=0.13, taper_top=0.92)
    # Craggy mini cairn stones stacked on top of crown
    _add_carved_monolith(bm_h, hc + Vector((-0.06 * rgt, -0.02 * fwd, 0.21)), (0.16, 0.14, 0.09), rot_euler=(0.0, 0.18, 0.2), seed=13, mat_index=0, subdivisions=1, crag=0.16)
    _add_carved_monolith(bm_h, hc + Vector((0.08 * rgt, -0.04 * fwd, 0.19)), (0.14, 0.13, 0.08), rot_euler=(0.1, -0.22, -0.1), seed=14, mat_index=0, subdivisions=1, crag=0.16)
    head_obj = finalize_mesh("Cairn_CapstoneHead", bm_h, [mats["granite"], mats["dolmen"]], subsurf_levels=0, uv_mode="box", smooth_all=False)
    bind_rigid(head_obj, arm_obj, "Head")

    # Glowing amber rune visor eyes tucked under brow slab
    bm_he = bmesh.new()
    for side in (-1.0, 1.0):
        ec = hc + Vector((side * 0.065 * rgt, 0.145 * fwd, 0.025))
        em = Matrix.Translation(ec) @ Euler((0, side * 0.20 * rgt, 0)).to_matrix().to_4x4() @ Matrix.Diagonal((0.044, 0.018, 0.014, 1.0))
        bmesh.ops.create_icosphere(bm_he, subdivisions=1, radius=1.0, matrix=em)
    # Vertical forehead rune fissure
    _add_tube(bm_he, [hc + Vector((0, 0.155 * fwd, 0.03)), hc + Vector((0, 0.162 * fwd, 0.14))], [0.009, 0.005], n_seg=5)
    he_obj = finalize_mesh("Cairn_VisorEyes", bm_he, [mats["eyes"]], subsurf_levels=0, uv_mode="box")
    bind_rigid(he_obj, arm_obj, "Head")

    # 2. Hulking Stacked Cairn Torso (Solid Interlocking Monolith Slabs — Zero Floating Waist Gap!)
    bm_t = bmesh.new()
    # Pelvis boulder
    _add_carved_monolith(bm_t, j["hips"] + Vector((0, 0, -0.02)), (0.62, 0.44, 0.38), seed=21, mat_index=0, subdivisions=2, crag=0.13, taper_top=0.94)
    # Lower midriff stacked cairn block bridging pelvis to spine1 solidly
    _add_carved_monolith(bm_t, j["spine"] + Vector((0, 0.01 * fwd, 0.06)), (0.64, 0.48, 0.44), rot_euler=(0.04 * fwd, 0.0, -0.03), seed=22, mat_index=0, subdivisions=2, crag=0.14, taper_top=1.06)
    # Interlocking stone flank wedges & spinal keystone bridging midriff -> chest (creates natural narrow amber fissure crevices!)
    _add_carved_monolith(bm_t, Vector((0, -0.08 * fwd, 1.54)), (0.50, 0.36, 0.36), seed=27, mat_index=0, subdivisions=2, crag=0.15)
    _add_carved_monolith(bm_t, Vector((-0.24 * rgt, 0.05 * fwd, 1.54)), (0.28, 0.34, 0.30), rot_euler=(0.0, 0.14, 0.12), seed=28, mat_index=0, subdivisions=2, crag=0.15)
    _add_carved_monolith(bm_t, Vector((0.24 * rgt, 0.05 * fwd, 1.54)), (0.28, 0.34, 0.30), rot_euler=(0.0, -0.14, -0.12), seed=29, mat_index=0, subdivisions=2, crag=0.15)
    # Massive carved chest dolmen monolith
    _add_carved_monolith(bm_t, j["chest"] + Vector((0, 0.04 * fwd, -0.04)), (0.98, 0.60, 0.56), rot_euler=(0.08 * fwd, 0.0, 0.02), seed=23, mat_index=1, subdivisions=2, crag=0.14, taper_top=1.06)
    # Towering craggy hunchback cairn monolith ridge behind neck (iconic silhouette!)
    _add_carved_monolith(bm_t, Vector((0, -0.22 * fwd, 2.08)), (0.62, 0.38, 0.52), rot_euler=(-0.18 * fwd, 0.0, 0.04), seed=24, mat_index=0, subdivisions=2, crag=0.17, taper_top=0.72)
    _add_carved_monolith(bm_t, Vector((-0.24 * rgt, -0.20 * fwd, 2.02)), (0.34, 0.28, 0.36), rot_euler=(-0.14 * fwd, 0.24, 0.1), seed=25, mat_index=0, subdivisions=2, crag=0.16, taper_top=0.76)
    _add_carved_monolith(bm_t, Vector((0.24 * rgt, -0.20 * fwd, 2.00)), (0.34, 0.28, 0.34), rot_euler=(-0.14 * fwd, -0.22, -0.1), seed=26, mat_index=0, subdivisions=2, crag=0.16, taper_top=0.78)
    torso_obj = finalize_mesh("Cairn_TorsoMonoliths", bm_t, [mats["granite"], mats["dolmen"]], subsurf_levels=0, uv_mode="box", smooth_all=False)
    bind_chain(torso_obj, arm_obj, ["Hips", "Spine", "Spine1", "Chest"], falloff=0.34)

    # Iron binding straps & braided peat-hemp lashings holding the cairn torso together!
    bm_ls = bmesh.new()
    uv_ls = bm_ls.loops.layers.uv.new("UVMap")
    for z_band, rx, ry, mi in ((1.14, 0.34, 0.25, 0), (1.46, 0.37, 0.27, 1), (1.78, 0.50, 0.32, 0)):
        pts = [Vector((math.cos(k / 20 * 2 * math.pi) * rx, math.sin(k / 20 * 2 * math.pi) * ry + 0.03 * fwd, z_band)) for k in range(20)]
        _add_tube(bm_ls, pts, [0.022 if mi == 0 else 0.018] * 20, n_seg=6, closed=True, mat_index=mi, uv_layer=uv_ls)
    # Diagonal iron-and-rope cross-harness straps over chest
    for sgn in (-1.0, 1.0):
        c_pts = _catmull_rom([
            Vector((sgn * 0.36 * rgt, 0.22 * fwd, 2.08)),
            Vector((sgn * 0.12 * rgt, 0.33 * fwd, 1.78)),
            Vector((-sgn * 0.28 * rgt, 0.27 * fwd, 1.38)),
            Vector((-sgn * 0.32 * rgt, -0.22 * fwd, 1.44)),
        ], 12)
        _add_tube(bm_ls, c_pts, [0.020] * 12, n_seg=6, oval_b=0.45, mat_index=0, uv_layer=uv_ls)
    lash_obj = finalize_mesh("Cairn_TorsoLashings", bm_ls, [mats["iron"], mats["peat_cloth"]], subsurf_levels=0, uv_mode="box")
    bind_chain(lash_obj, arm_obj, ["Hips", "Spine", "Spine1", "Chest"], falloff=0.32)

    # Glowing peat-amber rune fissures peeking through narrow stone seams (`Cairn_Runes_Emissive`)
    bm_rn = bmesh.new()
    # Recessed amber core peeking strictly through the carved central fissure between side stones
    bmesh.ops.create_icosphere(bm_rn, subdivisions=2, radius=1.0, matrix=Matrix.Translation((0, 0.14 * fwd, 1.54)) @ Matrix.Diagonal((0.12, 0.10, 0.10, 1.0)))
    # Carved Breton chevron & standing-stone vertical runes inlaid tightly on chest monolith
    for pts_r in (
        [(0, 0.34 * fwd, 1.98), (0, 0.355 * fwd, 1.76), (0, 0.33 * fwd, 1.56)],
        [(-0.18 * rgt, 0.32 * fwd, 1.90), (0, 0.355 * fwd, 1.80), (0.18 * rgt, 0.32 * fwd, 1.90)],
        [(-0.15 * rgt, 0.315 * fwd, 1.70), (0, 0.350 * fwd, 1.62), (0.15 * rgt, 0.315 * fwd, 1.70)],
    ):
        _add_tube(bm_rn, _catmull_rom(pts_r, 8), [0.009] * 8, n_seg=5)
    runes_obj = finalize_mesh("Cairn_ChestRunes", bm_rn, [mats["runes"]], subsurf_levels=0, uv_mode="box")
    bind_chain(runes_obj, arm_obj, ["Spine", "Spine1", "Chest"], falloff=0.28)

    # Tattered peat-dyed burlap kilt flaps between legs
    bm_kl = bmesh.new()
    uv_kl = bm_kl.loops.layers.uv.new("UVMap")
    for k, (xo, yo, z_end) in enumerate(((0.0, 0.21, 0.34), (-0.15, 0.16, 0.42), (0.15, 0.16, 0.40), (0.0, -0.20, 0.36))):
        pts = _catmull_rom([(xo * rgt, yo * fwd, 1.00), (xo * 1.1 * rgt, (yo + 0.04) * fwd, 0.66), (xo * 1.15 * rgt, (yo + 0.02) * fwd, z_end)], 8)
        _add_ribbon(bm_kl, uv_kl, pts, [0.16, 0.16, 0.15, 0.14, 0.13, 0.11, 0.09, 0.06], twist_fn=lambda tv: 0.0, mat_index=0, ref_normal=Vector((0, fwd if yo > 0 else -fwd, 0)))
    kilt_obj = finalize_mesh("Cairn_PeatKilt", bm_kl, [mats["peat_cloth"]], subsurf_levels=0, solidify_thickness=0.014)
    bind_chain(kilt_obj, arm_obj, ["Hips", "Loincloth"], falloff=0.32)

    # 3. Massive Craggy Granite Arms & Legs (grounded soles cleanly at Z = 0.005m!)
    for tag, side in (("R", 1.0), ("L", -1.0)):
        sx = side * rgt
        bm_a = bmesh.new()
        uv_a = bm_a.loops.layers.uv.new("UVMap")
        p_ua, p_fa, p_ha = j[f"ua_{tag}"], j[f"fa_{tag}"], j[f"ha_{tag}"]
        # Craggy boulder shoulder pauldron
        _add_carved_monolith(bm_a, p_ua + Vector((sx * 0.04, 0.0, 0.08)), (0.44, 0.42, 0.34), rot_euler=(0.0, side * 0.32 * rgt, 0.0), seed=31 if side > 0 else 32, mat_index=0, subdivisions=2, crag=0.17, taper_top=0.80)
        # Upper arm granite block
        _add_carved_monolith(bm_a, p_ua.lerp(p_fa, 0.52), (0.26, 0.25, 0.44), rot_euler=(0.14 * fwd, side * 0.18 * rgt, 0.0), seed=33 if side > 0 else 34, mat_index=0, subdivisions=2, crag=0.14)
        # Heavy banded stone forearm + iron strap cuff
        _add_carved_monolith(bm_a, p_fa.lerp(p_ha, 0.48), (0.24, 0.24, 0.42), rot_euler=(0.28 * fwd, 0.0, 0.0), seed=35 if side > 0 else 36, mat_index=0, subdivisions=2, crag=0.14)
        # Iron forearm lash rings
        for frac in (0.35, 0.72):
            cp = p_fa.lerp(p_ha, frac)
            _add_tube(bm_a, [cp + Vector((math.cos(k / 12 * 2 * math.pi) * 0.135, math.sin(k / 12 * 2 * math.pi) * 0.135, 0)) for k in range(12)],
                      [0.018] * 12, n_seg=5, closed=True, mat_index=1, uv_layer=uv_a)
        # Chiseled boulder fist
        _add_carved_monolith(bm_a, p_ha + Vector((0, 0.04 * fwd, -0.04)), (0.21, 0.22, 0.21), seed=37 if side > 0 else 38, mat_index=0, subdivisions=1, crag=0.12)
        arm_m = finalize_mesh(f"Cairn_Arm_{tag}", bm_a, [mats["granite"], mats["iron"]], subsurf_levels=0, uv_mode="box", smooth_all=False)
        bind_chain(arm_m, arm_obj, [f"Shoulder_{tag}", f"UpperArm_{tag}", f"ForeArm_{tag}", f"Hand_{tag}"], falloff=0.26)

        # Heavy columnar stone legs + flat-bottomed granite slab feet at Z = 0.005m!
        bm_l = bmesh.new()
        uv_l = bm_l.loops.layers.uv.new("UVMap")
        p_th, p_kn, p_ft = j[f"th_{tag}"], j[f"kn_{tag}"], j[f"ft_{tag}"]
        _add_carved_monolith(bm_l, p_th.lerp(p_kn, 0.50), (0.30, 0.30, 0.48), seed=41 if side > 0 else 42, mat_index=0, subdivisions=2, crag=0.14, taper_top=1.08)
        # Knee capstone plate
        _add_carved_monolith(bm_l, p_kn + Vector((0, 0.11 * fwd, 0.02)), (0.22, 0.14, 0.20), seed=43 if side > 0 else 44, mat_index=1, subdivisions=1, crag=0.12)
        _add_carved_monolith(bm_l, p_kn.lerp(p_ft, 0.50), (0.27, 0.28, 0.44), seed=45 if side > 0 else 46, mat_index=0, subdivisions=2, crag=0.14, taper_top=0.92)
        # Grounded heavy granite slab foot (flat bottom squarely at Z = 0.005m!)
        foot_c = Vector((p_ft.x, p_ft.y + 0.07 * fwd, 0.095))
        verts_f = _add_carved_monolith(bm_l, foot_c, (0.30, 0.42, 0.18), seed=47 if side > 0 else 48, mat_index=0, subdivisions=2, crag=0.10, taper_top=0.84, flat_bottom=True)
        for vf in verts_f:
            if vf.co.z < 0.005:
                vf.co.z = 0.005
        leg_m = finalize_mesh(f"Cairn_Leg_{tag}", bm_l, [mats["granite"], mats["dolmen"]], subsurf_levels=0, uv_mode="box", smooth_all=False)
        bind_chain(leg_m, arm_obj, ["Hips", f"Thigh_{tag}", f"Shin_{tag}", f"Foot_{tag}"], falloff=0.25)

    # 4. Left Forearm: Heavy Runic Dolmen-Shield Slab (`ForeArm_L`, angled proudly forward-left!)
    bm_sh = bmesh.new()
    uv_sh = bm_sh.loops.layers.uv.new("UVMap")
    sh_c = j["fa_L"].lerp(j["ha_L"], 0.46) + Vector((-0.14 * rgt, 0.14 * fwd, -0.02))
    sh_euler = (0.10 * fwd, 0.06 * rgt, 0.68 * rgt)
    _add_carved_monolith(bm_sh, sh_c, (0.16, 0.58, 1.08), rot_euler=sh_euler, seed=51, mat_index=0, subdivisions=2, crag=0.11, taper_top=0.90)
    sh_rot = Euler(sh_euler).to_matrix()
    for zb in (-0.30, 0.28):
        b_pts = [sh_c + sh_rot @ Vector((-0.085 * rgt, y_o, zb)) for y_o in (-0.28, -0.14, 0.0, 0.14, 0.28)]
        _add_tube(bm_sh, b_pts, [0.020] * 5, n_seg=6, mat_index=1, uv_layer=uv_sh)
    # Glowing amber concentric megalithic rune sigil inlaid tight on outer shield face!
    out_n = sh_rot @ Vector((-1.0 * rgt, 0.0, 0.0))
    for rr in (0.10, 0.18):
        ring_p = [sh_c + out_n * 0.088 + sh_rot @ Vector((0.0, math.cos(k / 16 * 2 * math.pi) * rr, math.sin(k / 16 * 2 * math.pi) * rr * 1.24)) for k in range(16)]
        _add_tube(bm_sh, ring_p, [0.009] * 16, n_seg=5, closed=True, mat_index=2, uv_layer=uv_sh)
    _add_tube(bm_sh, [sh_c + out_n * 0.088 + sh_rot @ Vector((0, 0, -0.34)), sh_c + out_n * 0.088 + sh_rot @ Vector((0, 0, 0.36))],
              [0.010, 0.010], n_seg=5, mat_index=2, uv_layer=uv_sh)
    shield_obj = finalize_mesh("Cairn_DolmenShield", bm_sh, [mats["dolmen"], mats["iron"], mats["runes"]], subsurf_levels=0, uv_mode="box", smooth_all=False)
    bind_rigid(shield_obj, arm_obj, "ForeArm_L")

    # 5. Right Hand: Massive Banded Granite War-Maul / Menhir Pillar (`Hand_R` / `WeaponSocket`)
    bm_ml = bmesh.new()
    uv_ml = bm_ml.loops.layers.uv.new("UVMap")
    p_g = j["weapon_socket"]
    m_dir = Vector((0.26 * rgt, 0.34 * fwd, 0.90)).normalized()
    p_bot = p_g - m_dir * 0.56
    p_top = p_g + m_dir * 0.96
    _add_tube(bm_ml, [p_bot, p_g, p_top], [0.036, 0.042, 0.048], n_seg=8, mat_index=1, uv_layer=uv_ml)
    for frac, rad in ((-0.54, 0.056), (-0.12, 0.052), (0.35, 0.055), (0.68, 0.062)):
        cp = p_g + m_dir * frac
        _add_tube(bm_ml, [cp + Vector((math.cos(k / 10 * 2 * math.pi) * rad, math.sin(k / 10 * 2 * math.pi) * rad, 0)) for k in range(10)],
                  [0.014] * 10, n_seg=5, closed=True, mat_index=1, uv_layer=uv_ml)
    m_rot = m_dir.to_track_quat("Z", "Y").to_euler()
    head_c = p_top + m_dir * 0.06
    _add_carved_monolith(bm_ml, head_c, (0.38, 0.40, 0.66), rot_euler=m_rot, seed=61, mat_index=0, subdivisions=2, crag=0.15, taper_top=0.84)
    m_mat = m_rot.to_matrix()
    for zb in (-0.18, 0.16):
        ring_m = [head_c + m_mat @ Vector((math.cos(k / 14 * 2 * math.pi) * 0.195, math.sin(k / 14 * 2 * math.pi) * 0.205, zb)) for k in range(14)]
        _add_tube(bm_ml, ring_m, [0.020] * 14, n_seg=5, closed=True, mat_index=1, uv_layer=uv_ml)
    # Recessed jagged amber rune cracks flush on the granite maul faces (NOT sticking out like cage rods!)
    for k_side in range(4):
        ang = k_side * math.pi * 0.5 + 0.35
        r_pts = [
            head_c + m_mat @ Vector((
                math.cos(ang + 0.10 * math.sin(i * 1.9)) * (0.178 - 0.018 * (i / 5.0)),
                math.sin(ang + 0.10 * math.sin(i * 1.9)) * (0.186 - 0.018 * (i / 5.0)),
                -0.16 + 0.075 * i,
            ))
            for i in range(6)
        ]
        _add_tube(bm_ml, r_pts, [0.004, 0.007, 0.008, 0.007, 0.006, 0.003], n_seg=4, mat_index=2, uv_layer=uv_ml)
    maul_obj = finalize_mesh("Cairn_GraniteMaul", bm_ml, [mats["dolmen"], mats["iron"], mats["runes"]], subsurf_levels=0, uv_mode="box", smooth_all=False)
    bind_rigid(maul_obj, arm_obj, "Hand_R")

    # 6. Expressive Grounded 6 NLA Animation Clips
    def anim_idle(ph, t):
        a = t * 2.0 * math.pi
        br, sw = math.sin(a), math.sin(a + 0.6)
        ph.set_hips_offset(dx_r=0.022 * sw, dz_u=0.008 * br)
        ph.torso("Spine", lean_fwd=0.06 + 0.025 * br)
        ph.torso("Chest", lean_fwd=0.05 + 0.025 * br, turn_left=0.04 * sw)
        ph.torso("Head", lean_fwd=-0.04 + 0.03 * br, turn_left=-0.04 * sw)
        # Firmly planted stone legs (soles flat on ground!)
        ph.limb("Thigh_L", swing_fwd=0.04, abduct_out=0.03)
        ph.limb("Shin_L", swing_fwd=-0.06)
        ph.limb("Foot_L", swing_fwd=0.02)
        ph.limb("Thigh_R", swing_fwd=0.03, abduct_out=0.03)
        ph.limb("Shin_R", swing_fwd=-0.05)
        ph.limb("Foot_R", swing_fwd=0.02)
        # Shield held defensively forward-left, maul poised heavy right
        ph.limb("UpperArm_L", swing_fwd=0.30 + 0.04 * br, abduct_out=0.08)
        ph.limb("ForeArm_L", swing_fwd=0.42, abduct_out=-0.18)
        ph.limb("UpperArm_R", swing_fwd=0.16 + 0.04 * br, abduct_out=0.16)
        ph.limb("ForeArm_R", swing_fwd=0.32 + 0.04 * sw)

    def anim_windup(ph, t):
        e = math.sin(min(1.0, t * 1.15) * math.pi * 0.5)
        ph.set_hips_offset(dx_r=0.08 * e, dy_f=-0.10 * e, dz_u=-0.04 * e)
        ph.torso("Spine", lean_fwd=-0.12 * e, turn_left=-0.34 * e)
        ph.torso("Chest", lean_fwd=-0.16 * e, turn_left=-0.38 * e)
        ph.torso("Head", lean_fwd=-0.12 * e, turn_left=0.34 * e)
        # Brace wide on legs
        ph.limb("Thigh_L", swing_fwd=0.22 * e, abduct_out=0.10 * e)
        ph.limb("Shin_L", swing_fwd=-0.30 * e)
        ph.limb("Foot_L", swing_fwd=0.10 * e)
        ph.limb("Thigh_R", swing_fwd=-0.10 * e, abduct_out=0.10 * e)
        ph.limb("Shin_R", swing_fwd=-0.14 * e)
        # Hoist massive granite maul high back-right; brace shield across front!
        ph.limb("UpperArm_R", swing_fwd=1.22 * e, abduct_out=0.62 * e, twist_in=-0.30 * e)
        ph.limb("ForeArm_R", swing_fwd=0.46 * e)
        ph.limb("UpperArm_L", swing_fwd=0.52 * e, abduct_out=-0.12 * e)
        ph.limb("ForeArm_L", swing_fwd=0.62 * e, abduct_out=-0.34 * e)

    def anim_strike(ph, t):
        slam = math.sin(min(1.0, t / 0.42) * math.pi * 0.5) if t < 0.42 else max(0.0, 1.0 - (t - 0.42) / 0.58)
        ph.set_hips_offset(dx_r=-0.08 * slam, dy_f=0.20 * slam, dz_u=-0.06 * slam)
        ph.torso("Spine", lean_fwd=0.34 * slam, turn_left=0.36 * slam)
        ph.torso("Chest", lean_fwd=0.30 * slam, turn_left=0.42 * slam)
        ph.torso("Head", lean_fwd=-0.18 * slam, turn_left=-0.20 * slam)
        ph.limb("Thigh_L", swing_fwd=0.32 * slam, abduct_out=0.08 * slam)
        ph.limb("Shin_L", swing_fwd=-0.42 * slam)
        ph.limb("Foot_L", swing_fwd=0.14 * slam)
        ph.limb("Thigh_R", swing_fwd=-0.16 * slam)
        ph.limb("Shin_R", swing_fwd=-0.12 * slam)
        # Crushing downward maul smash!
        ph.limb("UpperArm_R", swing_fwd=1.12 * slam, abduct_out=-0.26 * slam, twist_in=0.42 * slam)
        ph.limb("ForeArm_R", swing_fwd=0.54 * slam)
        ph.limb("Hand_R", swing_fwd=0.36 * slam)
        ph.limb("UpperArm_L", swing_fwd=0.14 * slam, abduct_out=0.44 * slam)
        ph.limb("ForeArm_L", swing_fwd=0.36 * slam)

    def anim_hurt(ph, t):
        k = math.sin(t * math.pi)
        ph.set_hips_offset(dy_f=-0.14 * k, dz_u=-0.03 * k)
        ph.torso("Spine", lean_fwd=-0.20 * k, lean_right=0.12 * k)
        ph.torso("Chest", lean_fwd=-0.16 * k, turn_left=0.18 * k)
        ph.torso("Head", lean_fwd=-0.22 * k, turn_left=0.22 * k)
        ph.limb("UpperArm_L", swing_fwd=0.62 * k, abduct_out=-0.18 * k)
        ph.limb("ForeArm_L", swing_fwd=0.72 * k)
        ph.limb("UpperArm_R", swing_fwd=-0.10 * k, abduct_out=0.42 * k)

    def anim_stagger(ph, t):
        a = t * 2.0 * math.pi
        rl = math.sin(a)
        ph.set_hips_offset(dx_r=0.07 * rl, dz_u=-0.06 + 0.03 * math.cos(a * 2.0))
        ph.torso("Spine", lean_fwd=0.24, lean_right=0.10 * rl)
        ph.torso("Chest", lean_fwd=0.20, turn_left=0.14 * rl)
        ph.torso("Head", lean_fwd=0.26 + 0.06 * math.sin(a * 2.0))
        ph.limb("Thigh_L", swing_fwd=0.20, abduct_out=0.10)
        ph.limb("Shin_L", swing_fwd=-0.30)
        ph.limb("Thigh_R", swing_fwd=0.18, abduct_out=0.10)
        ph.limb("Shin_R", swing_fwd=-0.28)
        ph.limb("UpperArm_R", swing_fwd=0.08 + 0.10 * rl, abduct_out=0.28)
        ph.limb("UpperArm_L", swing_fwd=0.14 - 0.12 * rl, abduct_out=0.36)

    def anim_death(ph, t):
        shud = math.sin(min(1.0, t / 0.30) * math.pi)
        col = max(0.0, min(1.0, (t - 0.22) / 0.78)) ** 1.35
        ph.set_hips_offset(dy_f=-0.08 * shud + 0.06 * col, dz_u=-0.24 * col)
        ph.torso("Spine", lean_fwd=-0.16 * shud + 0.44 * col)
        ph.torso("Chest", lean_fwd=-0.14 * shud + 0.38 * col, lean_right=0.14 * col)
        ph.torso("Head", lean_fwd=-0.22 * shud + 0.48 * col)
        ph.limb("Thigh_L", swing_fwd=0.52 * col, abduct_out=0.14 * col)
        ph.limb("Shin_L", swing_fwd=-0.76 * col)
        ph.limb("Foot_L", swing_fwd=0.24 * col)
        ph.limb("Thigh_R", swing_fwd=0.46 * col, abduct_out=0.14 * col)
        ph.limb("Shin_R", swing_fwd=-0.68 * col)
        ph.limb("Foot_R", swing_fwd=0.22 * col)
        ph.limb("UpperArm_R", swing_fwd=0.24 * shud + 0.22 * col, abduct_out=0.42 * col)
        ph.limb("UpperArm_L", swing_fwd=0.30 * shud + 0.26 * col, abduct_out=0.48 * col)

    clips = [
        ("Idle", 3.8, anim_idle, 19),
        ("Windup", 1.15, anim_windup, 11),
        ("Strike", 0.90, anim_strike, 11),
        ("Hurt", 0.65, anim_hurt, 9),
        ("Stagger", 1.45, anim_stagger, 13),
        ("Death", 1.35, anim_death, 13),
    ]
    for cn, dur, fn, nk in clips:
        create_action_nla(arm_obj, cn, dur, s, CAIRN_DEFORM, fn, n_keys=nk, fwd=fwd)
        enforce_ground_clearance(arm_obj, cn, min_y=0.00)

    rep = export_optimize_verify(
        "enemy_garde_cairn", arm_obj, CAIRN_DEFORM + CAIRN_SOCKETS,
        [c[0] for c in clips], min_y_contract=0.00
    )
    if render_preview:
        render_enemy_previews("garde_cairn", rgt, fwd, cam_dist=4.55, cam_z=1.55, tgt_z=1.26, accent_col=(0.94, 0.62, 0.22))
    return rep


# =============================================================================
# ARCHETYPE 3: LAME-BRUME (`enemy_lame_brume.glb`, grounded >= 0.00m)
# =============================================================================
LAME_DEFORM = [
    "Root", "Hips", "Spine", "Spine1", "Chest", "Neck", "Head",
    "Shoulder_L", "UpperArm_L", "ForeArm_L", "Hand_L",
    "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R",
    "Thigh_L", "Shin_L", "Foot_L",
    "Thigh_R", "Shin_R", "Foot_R",
    "CoatTail_L", "CoatTail_R",
    "Scarf_L", "Scarf_R",
]
LAME_SOCKETS = ["WeaponSocket"]


def _build_curved_seablade(name, arm_obj, bone_name, p_grip, blade_dir, edge_dir, blade_len, blade_w, mats, reverse=False):
    """Builds a sculpted curved corroded bronze/iron sea-blade with knuckle guard & glowing teal edge rune."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    b_dir = blade_dir.normalized()
    e_dir = (edge_dir - b_dir * edge_dir.dot(b_dir)).normalized()
    s_dir = b_dir.cross(e_dir).normalized()

    # Wrapped grip & pommel spike
    p_pom = p_grip - b_dir * 0.16
    p_grd = p_grip + b_dir * 0.11
    _add_tube(bm, [p_pom, p_grip, p_grd], [0.020, 0.017, 0.022], n_seg=7, mat_index=1, uv_layer=uv)
    # Corroded bronze sea-sabre knuckle bow & hooked crossguard
    grd_pts = _catmull_rom([
        p_grd - e_dir * 0.06,
        p_grd + e_dir * 0.06,
        p_grip + e_dir * 0.09,
        p_pom + e_dir * 0.04,
    ], 9)
    _add_tube(bm, grd_pts, [0.013, 0.015, 0.012, 0.011, 0.010, 0.010, 0.010, 0.011, 0.012], n_seg=6, mat_index=0, uv_layer=uv)

    # Sweeping curved single-edged Breton sea-blade with wicked clipped tip
    n_arc = 14
    rings = []
    for i in range(n_arc):
        t = i / (n_arc - 1)
        curve = 0.16 * (t ** 1.9) * (-1.0 if reverse else 1.0)
        spine = p_grd + b_dir * (blade_len * t) + e_dir * (curve * blade_len)
        w = blade_w * (0.86 + 0.36 * math.sin(t * math.pi * 0.85)) * (1.0 - 0.88 * (t ** 3.2)) + 0.004
        th = 0.011 * (1.0 - 0.68 * t)
        mid = spine + e_dir * (w * 0.45)
        edge = spine + e_dir * w
        rings.append((
            bm.verts.new(spine + s_dir * th),
            bm.verts.new(mid + s_dir * (th * 0.55)),
            bm.verts.new(edge),
            bm.verts.new(mid - s_dir * (th * 0.55)),
            bm.verts.new(spine - s_dir * th),
        ))
    for i in range(n_arc - 1):
        v0, v1 = i / (n_arc - 1), (i + 1) / (n_arc - 1)
        r0, r1 = rings[i], rings[i + 1]
        for k in range(5):
            kn = (k + 1) % 5
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv].uv = (k / 4.0, v0)
            f.loops[1][uv].uv = (kn / 4.0, v0)
            f.loops[2][uv].uv = (kn / 4.0, v1)
            f.loops[3][uv].uv = (k / 4.0, v1)

    # Eerie pale-teal mist-rune strip gleaming along fuller on both blade faces!
    for sgn in (1.0, -1.0):
        r_pts = []
        for i in range(1, n_arc - 2):
            t = i / (n_arc - 1)
            curve = 0.16 * (t ** 1.9) * (-1.0 if reverse else 1.0)
            spine = p_grd + b_dir * (blade_len * t) + e_dir * (curve * blade_len)
            w = blade_w * (0.86 + 0.36 * math.sin(t * math.pi * 0.85)) * (1.0 - 0.88 * (t ** 3.2)) + 0.004
            th = 0.011 * (1.0 - 0.68 * t)
            r_pts.append(spine + e_dir * (w * 0.38) + s_dir * (sgn * (th * 0.72 + 0.002)))
        _add_ribbon(bm, uv, r_pts, [0.016 * (1.0 - 0.45 * (i / max(1, len(r_pts) - 1))) for i in range(len(r_pts))],
                    mat_index=2, jag_tip=False, twist_fn=lambda tv: 0.0, ref_normal=s_dir * sgn)

    obj = finalize_mesh(name, bm, [mats["blade"], mats["mask"], mats["blade_runes"]], subsurf_levels=0)
    bind_rigid(obj, arm_obj, bone_name)
    return obj


def build_lame_brume(tex_map, render_preview=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 97

    s = 1.0
    fwd, rgt = -1.0, -1.0

    mats = {
        "oilskin": make_pbr_mat("Lame_Oilskin", tex_map, "lame_oilskin", roughness_val=-1.0, normal_strength=1.22, double_sided=True),
        "kelp": make_pbr_mat("Lame_KelpScarf", tex_map, "lame_kelp_scarf", roughness_val=-1.0, normal_strength=1.28, double_sided=True),
        "blade": make_pbr_mat("Lame_SeaBlade", tex_map, "lame_seablade", metallic_val=-1.0, roughness_val=-1.0, normal_strength=1.20),
        "mask": make_pbr_mat("Lame_MaskLeather", tex_map, "lame_mask", roughness_val=-1.0, normal_strength=1.20),
        "eyes": make_emissive_mat("Lame_Eyes_Emissive", tex_map, "lame_teal_emissive", color_lin=LAME_TEAL_LIN, strength=3.1),
        "blade_runes": make_emissive_mat("Lame_BladeRunes_Emissive", tex_map, "lame_teal_emissive", color_lin=LAME_TEAL_LIN, strength=2.6),
    }

    # Lean hunched prowling duelist proportions (~2.06m tall, grounded boots at Z = 0.00m!)
    j = {
        "root": Vector((0, 0, 0.0)),
        "hips": Vector((0, -0.02 * fwd, 0.94)),
        "spine": Vector((0, 0.03 * fwd, 1.14)),
        "spine1": Vector((0, 0.09 * fwd, 1.34)),
        "chest": Vector((0, 0.16 * fwd, 1.54)),
        "neck": Vector((0, 0.23 * fwd, 1.72)),
        "head": Vector((0, 0.28 * fwd, 1.80)),
        "head_top": Vector((0, 0.26 * fwd, 2.04)),
    }
    for tag, side in (("R", 1.0), ("L", -1.0)):
        sx = side * rgt
        j[f"sh_{tag}"] = Vector((sx * 0.10, 0.16 * fwd, 1.64))
        j[f"ua_{tag}"] = Vector((sx * 0.25, 0.16 * fwd, 1.60))
        j[f"fa_{tag}"] = Vector((sx * 0.38, 0.26 * fwd, 1.24))
        j[f"ha_{tag}"] = Vector((sx * 0.36, 0.48 * fwd, 1.04 if side > 0 else 1.12))
        j[f"ha_tip_{tag}"] = Vector((sx * 0.36, 0.58 * fwd, 0.98 if side > 0 else 1.08))
        # Wide predatory prowling stance!
        j[f"th_{tag}"] = Vector((sx * 0.15, (-0.02 + 0.03 * side) * fwd, 0.92))
        j[f"kn_{tag}"] = Vector((sx * 0.21, (0.14 + 0.06 * side) * fwd, 0.48))
        j[f"ft_{tag}"] = Vector((sx * 0.24, (-0.04 + 0.10 * side) * fwd, 0.09))
        j[f"ft_tip_{tag}"] = Vector((sx * 0.24, (0.16 + 0.10 * side) * fwd, 0.03))
    j["weapon_socket"] = j["ha_R"].lerp(j["ha_tip_R"], 0.45)

    arm_data = bpy.data.armatures.new("Lame_ArmatureData")
    arm_obj = bpy.data.objects.new("enemy_lame_brume_Armature", arm_data)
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
    for tag, side in (("L", -1.0), ("R", 1.0)):
        _add_edit_bone(eb, f"Shoulder_{tag}", j[f"sh_{tag}"], j[f"ua_{tag}"], "Chest")
        _add_edit_bone(eb, f"UpperArm_{tag}", j[f"ua_{tag}"], j[f"fa_{tag}"], f"Shoulder_{tag}", True)
        _add_edit_bone(eb, f"ForeArm_{tag}", j[f"fa_{tag}"], j[f"ha_{tag}"], f"UpperArm_{tag}", True)
        _add_edit_bone(eb, f"Hand_{tag}", j[f"ha_{tag}"], j[f"ha_tip_{tag}"], f"ForeArm_{tag}", True)
        _add_edit_bone(eb, f"Thigh_{tag}", j[f"th_{tag}"], j[f"kn_{tag}"], "Hips")
        _add_edit_bone(eb, f"Shin_{tag}", j[f"kn_{tag}"], j[f"ft_{tag}"], f"Thigh_{tag}", True)
        _add_edit_bone(eb, f"Foot_{tag}", j[f"ft_{tag}"], j[f"ft_tip_{tag}"], f"Shin_{tag}", True)
        _add_edit_bone(eb, f"CoatTail_{tag}", Vector((side * rgt * 0.16, -0.06 * fwd, 0.96)), Vector((side * rgt * 0.26, -0.28 * fwd, 0.24)), "Hips")
        _add_edit_bone(eb, f"Scarf_{tag}", Vector((side * rgt * 0.10, 0.08 * fwd, 1.66)), Vector((side * rgt * 0.26, -0.64 * fwd, 1.38)), "Chest")
    _add_edit_bone(eb, "WeaponSocket", j["weapon_socket"], j["weapon_socket"] + Vector((0, 0.12 * fwd, 0)), "Hand_R", False, deform=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    # 1. Head: Sharp Weathered Bone/Driftwood Brigand Mask + Draped Cloth Face-Wrap + Fierce Pale-Teal Mist Eyes + Jagged Oilskin Hood
    hc = j["head"] + Vector((0, 0.03 * fwd, 0.06))
    bm_hd = bmesh.new()
    uv_hd = bm_hd.loops.layers.uv.new("UVMap")
    ret = bmesh.ops.create_icosphere(bm_hd, subdivisions=3, radius=0.118)
    for v in ret["verts"]:
        p = v.co
        nx, ny, nz = p.x / 0.118, p.y / 0.118, p.z / 0.118
        yf, xr = ny * fwd, nx * rgt
        sx, sy, sz = 0.84, 1.05, 1.14
        # Sculpted gaunt angular mask with fierce furrowed brow & hollow eye sockets
        if yf > 0.22:
            brow_z = 0.14 - 0.08 * math.exp(-((xr * 3.0) ** 2))
            brow = math.exp(-(((nz - brow_z) / 0.14) ** 2))
            sy += 0.28 * brow
            # Sharp nose-bridge keel & angular cheekbones
            nose_ridge = math.exp(-((xr / 0.16) ** 2)) * math.exp(-(((nz + 0.08) / 0.28) ** 2))
            sy += 0.18 * nose_ridge
            cheek = math.exp(-(((nz + 0.14) / 0.15) ** 2)) * math.exp(-(((abs(xr) - 0.50) / 0.22) ** 2))
            sx += 0.16 * cheek
            sy += 0.14 * cheek
            for ex in (-0.31, 0.31):
                d_e = math.sqrt(((xr - ex) / 0.23) ** 2 + ((nz - 0.01) / 0.18) ** 2)
                if d_e < 1.12:
                    sy -= 0.42 * math.exp(-(d_e ** 2) * 2.3)
        if nz < -0.18:
            t_low = min(1.0, (-0.18 - nz) / 0.72)
            sx *= (1.0 - 0.28 * t_low)
        v.co = hc + Vector((p.x * sx, p.y * sy, p.z * sz))
    for f in bm_hd.faces:
        f.material_index = 0
        f.smooth = True

    # Sculpted pleated triangular brigand cloth face-wrap / muffler draping cleanly from nose-bridge to collar (replaces torus rings!)
    nu_m, nv_m = 16, 6
    mg = []
    for iv in range(nv_m):
        tv = iv / (nv_m - 1)
        row = []
        for iu in range(nu_m):
            tu = iu / (nu_m - 1)
            ang = (tu - 0.5) * 1.55 * math.pi
            sa, ca = math.sin(ang), math.cos(ang)
            # Pointed triangular bandana dip at front center!
            v_dip = -0.105 * (max(0.0, ca) ** 2.2) * tv
            pleat = 0.008 * math.sin(tv * 16.0 + tu * 4.0)
            rx = (0.112 + 0.032 * tv) + pleat
            ry = (0.122 + 0.036 * tv) + pleat
            z = (hc.z - 0.018) - 0.125 * tv + v_dip
            row.append(bm_hd.verts.new((sa * rx * rgt, hc.y + ca * ry * fwd, z)))
        mg.append(row)
    for iv in range(nv_m - 1):
        for iu in range(nu_m - 1):
            f = bm_hd.faces.new((mg[iv][iu], mg[iv][iu + 1], mg[iv + 1][iu + 1], mg[iv + 1][iu]))
            f.material_index = 1
            f.smooth = True
            f.loops[0][uv_hd].uv = (iu / (nu_m - 1), 1.0 - iv / (nv_m - 1))
            f.loops[1][uv_hd].uv = ((iu + 1) / (nu_m - 1), 1.0 - iv / (nv_m - 1))
            f.loops[2][uv_hd].uv = ((iu + 1) / (nu_m - 1), 1.0 - (iv + 1) / (nv_m - 1))
            f.loops[3][uv_hd].uv = (iu / (nu_m - 1), 1.0 - (iv + 1) / (nv_m - 1))
    head_obj = finalize_mesh("Lame_MaskedHead", bm_hd, [mats["mask"], mats["kelp"]], subsurf_levels=0, uv_mode="cylindrical")
    bind_rigid(head_obj, arm_obj, "Head")

    # Eerie pale-teal mist slit eyes + trailing spectral mist eye-wisps (`Lame_Eyes_Emissive`)
    bm_e = bmesh.new()
    for side in (-1.0, 1.0):
        ec = hc + Vector((side * 0.036 * rgt, 0.100 * fwd, 0.012))
        em = Matrix.Translation(ec) @ Euler((0.10 * fwd, side * 0.46 * rgt, side * 0.22 * rgt)).to_matrix().to_4x4() @ Matrix.Diagonal((0.027, 0.011, 0.007, 1.0))
        bmesh.ops.create_icosphere(bm_e, subdivisions=2, radius=1.0, matrix=em)
        w_pts = _catmull_rom([ec + Vector((side * 0.012 * rgt, 0, 0.003)), ec + Vector((side * 0.034 * rgt, -0.018 * fwd, 0.020)), ec + Vector((side * 0.058 * rgt, -0.045 * fwd, 0.042))], 5)
        _add_tube(bm_e, w_pts, [0.006, 0.0048, 0.0032, 0.0018, 0.0008], n_seg=5)
    eye_obj = finalize_mesh("Lame_MistEyes", bm_e, [mats["eyes"]], subsurf_levels=0, uv_mode="box")
    bind_rigid(eye_obj, arm_obj, "Head")

    # Sharp-peaked, jagged-brimmed drenched oilskin sea-hood pulled low over brow
    bm_cowl = bmesh.new()
    uv_cw = bm_cowl.loops.layers.uv.new("UVMap")
    n_u = 18
    st = [
        (0.185, 0.136, 0.156, -0.006),
        (0.088, 0.154, 0.180, 0.008),
        (-0.020, 0.152, 0.188, 0.006),
        (-0.145, 0.128, 0.174, -0.014),
        (-0.295, 0.074, 0.132, -0.052),
        (-0.440, 0.022, 0.074, -0.098),
    ]
    rings = []
    for si, (yo, rx, rz, z_off) in enumerate(st):
        row = []
        tv = si / (len(st) - 1)
        for iu in range(n_u):
            tu = iu / (n_u - 1)
            ang = (tu - 0.5) * 2.0 * (0.80 * math.pi)
            sa, ca = math.sin(ang), math.cos(ang)
            peak = 0.072 * (max(0.0, ca) ** 3.4) * (1.0 - 0.22 * tv)
            brow_dip = -0.032 * (max(0.0, ca) ** 2.6) if si == 0 else 0.0
            row.append(bm_cowl.verts.new((sa * rx * rgt, hc.y + yo * fwd, hc.z + ca * rz + peak + z_off + brow_dip)))
        rings.append(row)
    for si in range(len(rings) - 1):
        for iu in range(n_u - 1):
            f = bm_cowl.faces.new((rings[si][iu], rings[si][iu + 1], rings[si + 1][iu + 1], rings[si + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_cw].uv = (iu / (n_u - 1) * 1.4, si / (len(rings) - 1))
            f.loops[1][uv_cw].uv = ((iu + 1) / (n_u - 1) * 1.4, si / (len(rings) - 1))
            f.loops[2][uv_cw].uv = ((iu + 1) / (n_u - 1) * 1.4, (si + 1) / (len(rings) - 1))
            f.loops[3][uv_cw].uv = (iu / (n_u - 1) * 1.4, (si + 1) / (len(rings) - 1))
    hood_obj = finalize_mesh("Lame_OilskinHood", bm_cowl, [mats["oilskin"]], subsurf_levels=1, solidify_thickness=0.012)
    bind_chain(hood_obj, arm_obj, ["Chest", "Neck", "Head"], falloff=0.20)

    # 2. Tailored Pleated Drenched Oilskin Corsair Jerkin + Asymmetric Lapels + Snug Buckled Waist Belt & Baldric
    bm_bd = bmesh.new()
    uv_bd = bm_bd.loops.layers.uv.new("UVMap")
    # Sculpted pleated coat bodice grid (replaces smooth glossy sausage tube!)
    nu_b, nv_b = 22, 11
    spine_curve = _catmull_rom([j["hips"] - Vector((0, 0, 0.04)), j["spine"], j["spine1"], j["chest"], j["neck"]], nv_b)
    rx_prof = [0.185, 0.168, 0.158, 0.162, 0.178, 0.198, 0.218, 0.236, 0.242, 0.212, 0.132]
    ry_prof = [0.148, 0.136, 0.128, 0.132, 0.144, 0.158, 0.172, 0.180, 0.176, 0.152, 0.108]
    bg = []
    for iv in range(nv_b):
        tv = iv / (nv_b - 1)
        cp = spine_curve[iv]
        row = []
        for iu in range(nu_b):
            ang = iu / nu_b * 2.0 * math.pi
            sa, ca = math.sin(ang), math.cos(ang)
            # Crisp corsair double-breasted coat folds & broad angular shoulder tailoring
            fold = 0.011 * math.sin(ang * 7.0 + tv * 2.2) + 0.008 * math.cos(ang * 11.0 - tv * 3.0)
            lapel = 0.022 * math.exp(-(((ang - 0.18) / 0.35) ** 2)) * (0.2 + 0.8 * tv) if tv > 0.35 else 0.0
            row.append(bm_bd.verts.new((cp.x + sa * (rx_prof[iv] + fold) * rgt, cp.y + (ca * (ry_prof[iv] + fold + lapel)) * fwd, cp.z)))
        bg.append(row)
    for iv in range(nv_b - 1):
        for iu in range(nu_b):
            iun = (iu + 1) % nu_b
            f = bm_bd.faces.new((bg[iv][iu], bg[iv][iun], bg[iv + 1][iun], bg[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_bd].uv = (iu / nu_b * 1.8, iv / (nv_b - 1) * 1.5)
            f.loops[1][uv_bd].uv = ((iu + 1) / nu_b * 1.8, iv / (nv_b - 1) * 1.5)
            f.loops[2][uv_bd].uv = ((iu + 1) / nu_b * 1.8, (iv + 1) / (nv_b - 1) * 1.5)
            f.loops[3][uv_bd].uv = (iu / nu_b * 1.8, (iv + 1) / (nv_b - 1) * 1.5)
    # Snug heavy weathered leather waist belt & corroded bronze buckle hugging the waist!
    w_cp = spine_curve[2]
    _add_tube(bm_bd, [Vector((math.cos(k / 18 * 2 * math.pi) * 0.168, w_cp.y + math.sin(k / 18 * 2 * math.pi) * 0.138, w_cp.z)) for k in range(18)],
              [0.024] * 18, n_seg=6, oval_b=0.55, closed=True, mat_index=1, uv_layer=uv_bd)
    bmesh.ops.create_cube(bm_bd, size=1.0, matrix=Matrix.Translation((0.0, w_cp.y + 0.150 * fwd, w_cp.z)) @ Matrix.Diagonal((0.068, 0.024, 0.062, 1.0)))
    # Snug diagonal leather baldric strap smoothly interpolated across the coat front!
    band_pts = []
    for k in range(13):
        tk = k / 12.0
        fv = 2.0 + tk * 6.8
        i0 = min(nv_b - 2, int(fv))
        fr = fv - i0
        cp = spine_curve[i0].lerp(spine_curve[i0 + 1], fr)
        rx_i = rx_prof[i0] * (1.0 - fr) + rx_prof[i0 + 1] * fr
        ry_i = ry_prof[i0] * (1.0 - fr) + ry_prof[i0 + 1] * fr
        ang = (-0.42 + 0.96 * tk) * math.pi * 0.45
        band_pts.append(Vector((cp.x + math.sin(ang) * (rx_i + 0.010) * rgt, cp.y + math.cos(ang) * (ry_i + 0.016) * fwd, cp.z)))
    _add_tube(bm_bd, band_pts, [0.018] * 13, n_seg=6, oval_b=0.38, mat_index=1, uv_layer=uv_bd)
    torso_obj = finalize_mesh("Lame_OilskinTorso", bm_bd, [mats["oilskin"], mats["mask"]], subsurf_levels=0, uv_mode="cylindrical")
    bind_chain(torso_obj, arm_obj, ["Hips", "Spine", "Spine1", "Chest", "Neck"], falloff=0.22)

    # Flared split tattered corsair longcoat tails (full 3/4 wrap open in front, jagged storm hem!)
    bm_ct = bmesh.new()
    uv_ct = bm_ct.loops.layers.uv.new("UVMap")
    for side in (-1.0, 1.0):
        nu_c, nv_c = 12, 9
        cg = []
        for iv in range(nv_c):
            tv = iv / (nv_c - 1)
            row = []
            for iu in range(nu_c):
                tu = iu / (nu_c - 1)
                ang = (0.18 + tu * 0.80) * math.pi * side
                sa, ca = math.sin(ang), math.cos(ang)
                fold = 0.024 * math.sin(tu * 8.0 * math.pi) * tv
                rx = 0.185 + 0.175 * tv + fold
                ry = 0.150 + 0.220 * tv + fold * 0.6
                jag = 0.13 * abs(math.sin(tu * 6.5 * math.pi + side)) * (tv ** 2.1)
                z = max(0.16, 1.00 - 0.82 * tv + jag)
                row.append(bm_ct.verts.new((sa * rx * rgt, (ca * ry - 0.16 * (tv ** 1.4)) * fwd, z)))
            cg.append(row)
        for iv in range(nv_c - 1):
            for iu in range(nu_c - 1):
                f = bm_ct.faces.new((cg[iv][iu], cg[iv][iu + 1], cg[iv + 1][iu + 1], cg[iv + 1][iu]))
                f.material_index = 0
                f.smooth = True
                f.loops[0][uv_ct].uv = (iu / (nu_c - 1) * 1.4, 1.0 - iv / (nv_c - 1))
                f.loops[1][uv_ct].uv = ((iu + 1) / (nu_c - 1) * 1.4, 1.0 - iv / (nv_c - 1))
                f.loops[2][uv_ct].uv = ((iu + 1) / (nu_c - 1) * 1.4, 1.0 - (iv + 1) / (nv_c - 1))
                f.loops[3][uv_ct].uv = (iu / (nu_c - 1) * 1.4, 1.0 - (iv + 1) / (nv_c - 1))
    tails_obj = finalize_mesh("Lame_CoatTails", bm_ct, [mats["oilskin"]], subsurf_levels=1, solidify_thickness=0.011)
    bind_chain(tails_obj, arm_obj, ["Hips", "CoatTail_L", "CoatTail_R", "Thigh_L", "Thigh_R"], falloff=0.30)

    # 3. Layered Asymmetric Wet Kelp-Mantle, Storm Capelet & Wind-Whipped Tattered Scarf Tails (`Scarf_L`, `Scarf_R`)
    bm_km = bmesh.new()
    uv_km = bm_km.loops.layers.uv.new("UVMap")
    # Layered ragged shoulder mantle draping down over both shoulders & upper chest
    nu_k, nv_k = 24, 7
    kg = []
    for iv in range(nv_k):
        tv = iv / (nv_k - 1)
        row = []
        for iu in range(nu_k):
            tu = iu / (nu_k - 1)
            ang = 0.14 * math.pi + tu * 1.72 * math.pi
            sa, ca = math.sin(ang), math.cos(ang)
            asym = 1.0 + 0.32 * (1.0 if sa < 0 else -0.22)
            fold = 0.022 * math.sin(tu * 11.0 * math.pi) * tv
            rx = 0.22 + 0.24 * tv * asym + fold
            ry = 0.16 + 0.17 * tv + fold * 0.5
            jag = 0.14 * abs(math.sin(tu * 9.5 * math.pi + 0.5)) * (tv ** 1.8)
            row.append(bm_km.verts.new((sa * rx * rgt, (j["chest"].y * fwd + ca * ry - 0.10 * tv) * fwd, 1.74 - 0.50 * tv * asym + jag)))
        kg.append(row)
    for iv in range(nv_k - 1):
        for iu in range(nu_k - 1):
            f = bm_km.faces.new((kg[iv][iu], kg[iv][iu + 1], kg[iv + 1][iu + 1], kg[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_km].uv = (iu / (nu_k - 1) * 1.8, 1.0 - iv / (nv_k - 1))
            f.loops[1][uv_km].uv = ((iu + 1) / (nu_k - 1) * 1.8, 1.0 - iv / (nv_k - 1))
            f.loops[2][uv_km].uv = ((iu + 1) / (nu_k - 1) * 1.8, 1.0 - (iv + 1) / (nv_k - 1))
            f.loops[3][uv_km].uv = (iu / (nu_k - 1) * 1.8, 1.0 - (iv + 1) / (nv_k - 1))
    # Layered tattered sea-mist scarf tails curling organically back & down (NOT stiff rods!)
    for side, z_drop, y_len, seed_s, w0 in ((-1.0, 0.36, 0.84, 1.1, 0.135), (1.0, 0.48, 0.72, 2.7, 0.115), (-0.45, 0.56, 0.62, 4.2, 0.095)):
        s_pts = _catmull_rom([
            (side * 0.10 * rgt, 0.10 * fwd, 1.66),
            (side * 0.22 * rgt, -0.14 * fwd, 1.56),
            (side * 0.30 * rgt, -0.44 * fwd, 1.40 - z_drop * 0.5),
            (side * 0.36 * rgt, -y_len * fwd, 1.32 - z_drop),
        ], 12)
        sw = [w0 * (1.0 - 0.62 * (i / 11.0)) + 0.020 for i in range(12)]
        _add_ribbon(bm_km, uv_km, s_pts, sw, twist_fn=lambda tv, ss=seed_s: 0.72 * math.sin(tv * 4.2 + ss), mat_index=0, seed=seed_s)
    # Wet kelp ribbons trailing off left shoulder & chest
    for kk in range(5):
        k_pts = _catmull_rom([
            ((-0.24 - 0.03 * kk) * rgt, (0.12 - 0.06 * kk) * fwd, 1.62),
            ((-0.34 - 0.04 * kk) * rgt, (0.06 - 0.08 * kk) * fwd, 1.24),
            ((-0.38 - 0.05 * kk) * rgt, (-0.06 - 0.08 * kk) * fwd, 0.84 + 0.07 * (kk % 2)),
        ], 8)
        _add_ribbon(bm_km, uv_km, k_pts, [0.068 * (1.0 - 0.62 * (i / 7.0)) + 0.014 for i in range(8)], mat_index=0, seed=kk * 1.5)
    kelp_obj = finalize_mesh("Lame_KelpMantleScarf", bm_km, [mats["kelp"]], subsurf_levels=0, solidify_thickness=0.010)
    bind_chain(kelp_obj, arm_obj, ["Chest", "Neck", "Scarf_L", "Scarf_R", "UpperArm_L", "UpperArm_R"], falloff=0.28)

    # 4. Wrinkled Oilskin Corsair Sleeves w/ Flared Gauntlet Cuffs + Pleated Breeches & Grounded Cuffed Sea-Boots!
    for tag, side in (("R", 1.0), ("L", -1.0)):
        bm_a = bmesh.new()
        uv_a = bm_a.loops.layers.uv.new("UVMap")
        p_ua, p_fa, p_ha, p_ht = j[f"ua_{tag}"], j[f"fa_{tag}"], j[f"ha_{tag}"], j[f"ha_tip_{tag}"]
        # Wrinkled billowing sleeve tapering into cuffed leather bracer (NO smooth tube!)
        arm_pts = _catmull_rom([p_ua, p_ua.lerp(p_fa, 0.45), p_fa, p_fa.lerp(p_ha, 0.55), p_ha], 11)
        arm_r = [0.088, 0.084, 0.076, 0.082, 0.074, 0.066, 0.070, 0.056, 0.052, 0.048, 0.042]
        _add_tube(bm_a, arm_pts, arm_r, n_seg=10, oval_b=0.92, mat_index=0, uv_layer=uv_a)
        # Flared leather corsair gauntlet cuff & wrapped fist
        cuff_p0, cuff_p1 = p_fa.lerp(p_ha, 0.36), p_fa.lerp(p_ha, 0.52)
        _add_tube(bm_a, [cuff_p0, cuff_p1, p_ha, p_ht], [0.076, 0.060, 0.052, 0.036], n_seg=9, mat_index=1, uv_layer=uv_a)
        arm_m = finalize_mesh(f"Lame_Arm_{tag}", bm_a, [mats["oilskin"], mats["mask"]], subsurf_levels=0, uv_mode="cylindrical")
        bind_chain(arm_m, arm_obj, [f"Shoulder_{tag}", f"UpperArm_{tag}", f"ForeArm_{tag}", f"Hand_{tag}"], falloff=0.20)

        # Pleated corsair breeches + wide folded-cuff leather sea-boots planted solidly at Z = 0.005m!
        bm_l = bmesh.new()
        uv_l = bm_l.loops.layers.uv.new("UVMap")
        p_th, p_kn, p_ft, p_ftip = j[f"th_{tag}"], j[f"kn_{tag}"], j[f"ft_{tag}"], j[f"ft_tip_{tag}"]
        thigh_pts = _catmull_rom([p_th, p_th.lerp(p_kn, 0.5), p_kn], 7)
        _add_tube(bm_l, thigh_pts, [0.118, 0.112, 0.104, 0.098, 0.092, 0.084, 0.078], n_seg=10, mat_index=0, uv_layer=uv_l)
        # Folded pirate/Breton sea-boot bucket cuff below knee!
        cuff_top = p_kn + Vector((0, 0, 0.03))
        cuff_bot = p_kn.lerp(p_ft, 0.38)
        _add_tube(bm_l, [cuff_top, cuff_top.lerp(cuff_bot, 0.4), cuff_bot, p_kn.lerp(p_ft, 0.72), p_ft],
                  [0.096, 0.090, 0.076, 0.068, 0.062], n_seg=10, mat_index=1, uv_layer=uv_l)
        # Sculpted heavy leather boot vamp & flat grounded sole cleanly at Z = 0.005m!
        boot_pts = _catmull_rom([
            Vector((p_ft.x, p_ft.y - 0.06 * fwd, 0.056)),
            Vector((p_ft.x, p_ft.y + 0.06 * fwd, 0.052)),
            Vector((p_ft.x, p_ftip.y + 0.05 * fwd, 0.042)),
        ], 7)
        _add_tube(bm_l, boot_pts, [0.060, 0.062, 0.058, 0.054, 0.048, 0.038, 0.024], n_seg=9, oval_b=0.72, mat_index=1, uv_layer=uv_l)
        for v in bm_l.verts:
            if v.co.z < 0.005:
                v.co.z = 0.005
        leg_m = finalize_mesh(f"Lame_Leg_{tag}", bm_l, [mats["oilskin"], mats["mask"]], subsurf_levels=0, uv_mode="cylindrical")
        bind_chain(leg_m, arm_obj, ["Hips", f"Thigh_{tag}", f"Shin_{tag}", f"Foot_{tag}"], falloff=0.22)

    # 5. Twin Broad Curved Corroded Bronze/Iron Sea-Blades (Right Boarding Sabre + Left Reverse-Grip Sea-Falchion!)
    _build_curved_seablade(
        "Lame_SeaBlade_R", arm_obj, "Hand_R",
        p_grip=j["weapon_socket"],
        blade_dir=Vector((0.46 * rgt, 0.72 * fwd, 0.52)),
        edge_dir=Vector((0.20 * rgt, 0.35 * fwd, -0.92)),
        blade_len=0.98, blade_w=0.096, mats=mats, reverse=False,
    )
    _build_curved_seablade(
        "Lame_SeaBlade_L", arm_obj, "Hand_L",
        p_grip=j["ha_L"].lerp(j["ha_tip_L"], 0.45),
        blade_dir=Vector((-0.64 * rgt, 0.62 * fwd, -0.44)),  # dramatic outward-forward curved off-hand blade silhouette!
        edge_dir=Vector((-0.30 * rgt, 0.42 * fwd, -0.85)),
        blade_len=0.84, blade_w=0.086, mats=mats, reverse=True,
    )

    # 6. Expressive Predatory Duelist 6 NLA Animation Clips (Grounded Feet!)
    def anim_idle(ph, t):
        a = t * 2.0 * math.pi
        br, sw = math.sin(a), math.sin(a + 0.8)
        ph.set_hips_offset(dx_r=0.032 * sw, dy_f=0.02 * br, dz_u=0.010 * math.cos(a))
        ph.torso("Spine", lean_fwd=0.14 + 0.04 * br, lean_right=0.04 * sw)
        ph.torso("Chest", lean_fwd=0.10 + 0.03 * br, turn_left=-0.08 + 0.06 * sw)
        ph.torso("Head", lean_fwd=-0.16 + 0.04 * br, turn_left=0.08 - 0.06 * sw)
        # Planted prowling knees with flat grounded sea-boots!
        ph.limb("Thigh_L", swing_fwd=0.06, abduct_out=0.05)
        ph.limb("Shin_L", swing_fwd=-0.09)
        ph.limb("Foot_L", swing_fwd=0.03)
        ph.limb("Thigh_R", swing_fwd=0.08, abduct_out=0.05)
        ph.limb("Shin_R", swing_fwd=-0.11)
        ph.limb("Foot_R", swing_fwd=0.03)
        ph.limb("UpperArm_R", swing_fwd=0.22 + 0.08 * br, abduct_out=0.24)
        ph.limb("ForeArm_R", swing_fwd=0.38 + 0.06 * sw)
        ph.limb("UpperArm_L", swing_fwd=0.40 - 0.08 * br, abduct_out=0.28)
        ph.limb("ForeArm_L", swing_fwd=0.30, abduct_out=-0.16)
        ph.limb("Scarf_L", swing_fwd=-0.12 + 0.16 * math.sin(a * 2.0), abduct_out=0.10 * br)
        ph.limb("Scarf_R", swing_fwd=-0.10 + 0.16 * math.sin(a * 2.0 + 1.1), abduct_out=0.10 * sw)
        ph.limb("CoatTail_L", swing_fwd=-0.08 + 0.10 * math.sin(a + 0.5))
        ph.limb("CoatTail_R", swing_fwd=-0.08 + 0.10 * math.sin(a + 1.5))

    def anim_windup(ph, t):
        e = math.sin(min(1.0, t * 1.18) * math.pi * 0.5)
        ph.set_hips_offset(dx_r=0.08 * e, dy_f=-0.14 * e, dz_u=-0.10 * e)
        ph.torso("Spine", lean_fwd=0.28 * e, turn_left=-0.42 * e)
        ph.torso("Chest", lean_fwd=0.22 * e, turn_left=-0.46 * e)
        ph.torso("Head", lean_fwd=-0.34 * e, turn_left=0.52 * e)
        # Deep coiled panther crouch
        ph.limb("Thigh_L", swing_fwd=0.38 * e, abduct_out=0.12 * e)
        ph.limb("Shin_L", swing_fwd=-0.54 * e)
        ph.limb("Foot_L", swing_fwd=0.16 * e)
        ph.limb("Thigh_R", swing_fwd=0.20 * e, abduct_out=0.10 * e)
        ph.limb("Shin_R", swing_fwd=-0.34 * e)
        ph.limb("Foot_R", swing_fwd=0.14 * e)
        # Coil right blade low-back, left blade cocked wide-high
        ph.limb("UpperArm_R", swing_fwd=-0.46 * e, abduct_out=0.68 * e, twist_in=-0.45 * e)
        ph.limb("ForeArm_R", swing_fwd=0.22 * e)
        ph.limb("UpperArm_L", swing_fwd=0.74 * e, abduct_out=0.46 * e)
        ph.limb("ForeArm_L", swing_fwd=0.42 * e)
        ph.limb("Scarf_L", swing_fwd=-0.30 * e, abduct_out=0.24 * e)
        ph.limb("Scarf_R", swing_fwd=-0.24 * e, abduct_out=0.20 * e)

    def anim_strike(ph, t):
        lunge = math.sin(min(1.0, t / 0.40) * math.pi * 0.5) if t < 0.40 else max(0.0, 1.0 - (t - 0.40) / 0.60)
        scissor = math.sin(min(1.0, max(0.0, (t - 0.14) / 0.36)) * math.pi)
        ph.set_hips_offset(dx_r=-0.10 * lunge, dy_f=0.28 * lunge, dz_u=-0.06 * lunge)
        ph.torso("Spine", lean_fwd=0.38 * lunge, turn_left=0.46 * lunge)
        ph.torso("Chest", lean_fwd=0.32 * lunge, turn_left=0.54 * lunge)
        ph.torso("Head", lean_fwd=-0.28 * lunge, turn_left=-0.34 * lunge)
        ph.limb("Thigh_L", swing_fwd=0.42 * lunge, abduct_out=0.10 * lunge)
        ph.limb("Shin_L", swing_fwd=-0.56 * lunge)
        ph.limb("Foot_L", swing_fwd=0.16 * lunge)
        ph.limb("Thigh_R", swing_fwd=-0.22 * lunge)
        ph.limb("Shin_R", swing_fwd=-0.12 * lunge)
        # Twin-blade predatory cross-slash!
        ph.limb("UpperArm_R", swing_fwd=1.28 * lunge, abduct_out=-0.42 * lunge, twist_in=0.52 * lunge)
        ph.limb("ForeArm_R", swing_fwd=0.58 * lunge)
        ph.limb("UpperArm_L", swing_fwd=0.96 * scissor, abduct_out=-0.24 * scissor, twist_in=0.42 * scissor)
        ph.limb("ForeArm_L", swing_fwd=0.48 * scissor)
        ph.limb("Scarf_L", swing_fwd=-0.42 * lunge, abduct_out=0.34 * lunge)
        ph.limb("Scarf_R", swing_fwd=-0.38 * lunge, abduct_out=0.28 * lunge)
        ph.limb("CoatTail_L", swing_fwd=-0.36 * lunge)
        ph.limb("CoatTail_R", swing_fwd=-0.36 * lunge)

    def anim_hurt(ph, t):
        k = math.sin(t * math.pi)
        ph.set_hips_offset(dy_f=-0.20 * k, dz_u=-0.02 * k)
        ph.torso("Spine", lean_fwd=-0.24 * k, lean_right=-0.16 * k)
        ph.torso("Chest", lean_fwd=-0.18 * k, turn_left=-0.24 * k)
        ph.torso("Head", lean_fwd=-0.20 * k, turn_left=-0.34 * k)
        ph.limb("UpperArm_R", swing_fwd=0.46 * k, abduct_out=-0.16 * k)
        ph.limb("ForeArm_R", swing_fwd=0.62 * k)
        ph.limb("UpperArm_L", swing_fwd=0.52 * k, abduct_out=0.38 * k)
        ph.limb("Scarf_L", swing_fwd=0.32 * k)
        ph.limb("Scarf_R", swing_fwd=0.28 * k)

    def anim_stagger(ph, t):
        a = t * 2.0 * math.pi
        rl = math.sin(a)
        ph.set_hips_offset(dx_r=0.09 * rl, dz_u=-0.08 + 0.04 * math.cos(a * 2.0))
        ph.torso("Spine", lean_fwd=0.32, lean_right=0.14 * rl)
        ph.torso("Chest", lean_fwd=0.26, turn_left=0.20 * rl)
        ph.torso("Head", lean_fwd=0.28 + 0.08 * math.sin(a * 2.0))
        ph.limb("Thigh_L", swing_fwd=0.28, abduct_out=0.12)
        ph.limb("Shin_L", swing_fwd=-0.42)
        ph.limb("Thigh_R", swing_fwd=0.24, abduct_out=0.12)
        ph.limb("Shin_R", swing_fwd=-0.38)
        ph.limb("UpperArm_R", swing_fwd=0.10 + 0.14 * rl, abduct_out=0.44)
        ph.limb("UpperArm_L", swing_fwd=0.12 - 0.14 * rl, abduct_out=0.46)

    def anim_death(ph, t):
        jolt = math.sin(min(1.0, t / 0.28) * math.pi)
        col = max(0.0, min(1.0, (t - 0.22) / 0.78)) ** 1.3
        ph.set_hips_offset(dy_f=-0.14 * jolt - 0.06 * col, dz_u=-0.28 * col)
        ph.torso("Spine", lean_fwd=-0.28 * jolt + 0.48 * col, lean_right=0.22 * col)
        ph.torso("Chest", lean_fwd=-0.24 * jolt + 0.42 * col, turn_left=0.30 * col)
        ph.torso("Head", lean_fwd=-0.30 * jolt + 0.46 * col)
        ph.limb("Thigh_L", swing_fwd=0.62 * col, abduct_out=0.16 * col)
        ph.limb("Shin_L", swing_fwd=-0.88 * col)
        ph.limb("Foot_L", swing_fwd=0.26 * col)
        ph.limb("Thigh_R", swing_fwd=0.52 * col, abduct_out=0.14 * col)
        ph.limb("Shin_R", swing_fwd=-0.76 * col)
        ph.limb("Foot_R", swing_fwd=0.24 * col)
        ph.limb("UpperArm_R", swing_fwd=0.34 * jolt + 0.12 * col, abduct_out=0.56 * col)
        ph.limb("UpperArm_L", swing_fwd=0.38 * jolt + 0.18 * col, abduct_out=0.62 * col)
        ph.limb("Scarf_L", swing_fwd=0.30 * col)
        ph.limb("Scarf_R", swing_fwd=0.26 * col)

    clips = [
        ("Idle", 3.2, anim_idle, 19),
        ("Windup", 0.95, anim_windup, 11),
        ("Strike", 0.75, anim_strike, 11),
        ("Hurt", 0.60, anim_hurt, 9),
        ("Stagger", 1.35, anim_stagger, 13),
        ("Death", 1.25, anim_death, 13),
    ]
    for cn, dur, fn, nk in clips:
        create_action_nla(arm_obj, cn, dur, s, LAME_DEFORM, fn, n_keys=nk, fwd=fwd)
        enforce_ground_clearance(arm_obj, cn, min_y=0.00)

    rep = export_optimize_verify(
        "enemy_lame_brume", arm_obj, LAME_DEFORM + LAME_SOCKETS,
        [c[0] for c in clips], min_y_contract=0.00
    )
    if render_preview:
        render_enemy_previews("lame_brume", rgt, fwd, cam_dist=3.90, cam_z=1.34, tgt_z=1.08, accent_col=(0.30, 0.92, 0.96))
    return rep


# =============================================================================
# EXPORT, GLTF-TRANSFORM OPTIMIZE (MESHOPT + WEBP) & FULL JSON VERIFICATION
# =============================================================================
def inspect_glb(glb_path, expected_bones, expected_clips, min_y_contract):
    size_bytes = os.path.getsize(glb_path)
    size_mb = size_bytes / (1024.0 * 1024.0)
    with open(glb_path, "rb") as f:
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
    exts_used = sorted(g.get("extensionsUsed", []))
    exts_req = sorted(g.get("extensionsRequired", []))

    prims = [p for m in g.get("meshes", []) for p in m.get("primitives", [])]
    has_color0 = bool(prims) and all("COLOR_0" in p.get("attributes", {}) for p in prims)
    webp_only = (img_mimes == ["image/webp"]) if img_mimes else True
    has_meshopt = "EXT_meshopt_compression" in exts_used

    # Compute overall vertex Y bounds from POSITION accessors (note meshopt quantized accessors also have min/max in quantized space if KHR_mesh_quantization is used — we also record Blender rest pose bounds!)
    return {
        "file": os.path.basename(glb_path),
        "bytes": size_bytes,
        "size_mb": round(size_mb, 3),
        "bones": len(expected_bones),
        "missing_bones": missing_bones,
        "clips": anim_names,
        "missing_clips": missing_clips,
        "materials": mat_names,
        "images": len(g.get("images", [])),
        "image_mimes": img_mimes,
        "webp_only": webp_only,
        "has_color0": has_color0,
        "prim_count": len(prims),
        "extensions_used": exts_used,
        "extensions_required": exts_req,
        "has_meshopt": has_meshopt,
    }


def export_optimize_verify(asset_id, arm_obj, expected_bones, expected_clips, min_y_contract=0.0):
    os.makedirs(RAW_DIR, exist_ok=True)
    os.makedirs(OUT_DIR, exist_ok=True)
    raw_glb = os.path.join(RAW_DIR, f"{asset_id}_raw.glb")
    out_glb = os.path.join(OUT_DIR, f"{asset_id}.glb")

    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        if tuple(round(v, 5) for v in obj.scale) != (1.0, 1.0, 1.0):
            raise RuntimeError(f"[{asset_id}] {obj.name} has non-unit scale {obj.scale}!")
        total_tris += sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
        if any(m.type == "ARMATURE" for m in obj.modifiers):
            unskinned = sum(1 for v in obj.data.vertices if len(v.groups) == 0)
            if unskinned > 0:
                raise RuntimeError(f"[{asset_id}] {obj.name} has {unskinned} unskinned verts!")
    if tuple(round(v, 5) for v in arm_obj.scale) != (1.0, 1.0, 1.0):
        raise RuntimeError(f"[{asset_id}] Armature has non-unit scale {arm_obj.scale}!")

    # Mute NLA tracks temporarily to measure true rest-pose bounds (not stacked NLA tracks!)
    prev_mutes = []
    if arm_obj.animation_data:
        prev_mutes = [(t, t.mute) for t in arm_obj.animation_data.nla_tracks]
        for t, _ in prev_mutes:
            t.mute = True
        arm_obj.animation_data.action = None
    dg = bpy.context.evaluated_depsgraph_get()
    PoseHelper(arm_obj, 1.0).reset()
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    xs, ys, zs = [], [], []
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        ev = obj.evaluated_get(dg)
        me = ev.to_mesh()
        for v in me.vertices:
            w = ev.matrix_world @ v.co
            xs.append(w.x)
            ys.append(w.y)
            zs.append(w.z)
        ev.to_mesh_clear()
    z_min, z_max = min(zs), max(zs)
    x_span = max(xs) - min(xs)
    y_span = max(ys) - min(ys)
    for t, m in prev_mutes:
        t.mute = m

    bpy.ops.export_scene.gltf(
        filepath=raw_glb,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=WEBP_QUALITY,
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

    # Optimize with @gltf-transform/cli (EXT_meshopt_compression + WebP <= 1024px)
    if os.path.exists(GLTF_TRANSFORM_BIN):
        cmd = [
            GLTF_TRANSFORM_BIN, "optimize", raw_glb, out_glb,
            "--compress", "meshopt",
            "--texture-compress", "webp",
            "--texture-size", "1024",
            "--no-simplify",
            "--no-weld",
            "--no-join",
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            # Retry without --no-join / --no-weld flags if CLI version differs
            cmd_fallback = [
                GLTF_TRANSFORM_BIN, "optimize", raw_glb, out_glb,
                "--compress", "meshopt",
                "--texture-compress", "webp",
                "--texture-size", "1024",
                "--simplify", "false",
            ]
            res2 = subprocess.run(cmd_fallback, capture_output=True, text=True)
            if res2.returncode != 0:
                raise RuntimeError(f"gltf-transform optimize failed:\n{res.stderr}\n{res2.stderr}")
    else:
        shutil.copy2(raw_glb, out_glb)
        print(f"  [WARN] {GLTF_TRANSFORM_BIN} not found; copied raw GLB without meshopt!")

    rep = inspect_glb(out_glb, expected_bones, expected_clips, min_y_contract)
    rep["raw_size_mb"] = round(os.path.getsize(raw_glb) / (1024.0 * 1024.0), 3)
    rep["tris"] = total_tris
    rep["rest_bounds_m"] = {
        "width_x": round(x_span, 3),
        "depth_z": round(y_span, 3),
        "min_y": round(z_min, 3),
        "max_y": round(z_max, 3),
    }
    rep["ok"] = (
        (not rep["missing_bones"])
        and (not rep["missing_clips"])
        and rep["has_color0"]
        and rep["webp_only"]
        and rep["has_meshopt"]
        and (z_min >= min_y_contract - 0.002)
    )
    print(f"[VERIFY] {asset_id}: {json.dumps(rep)}")
    if not rep["ok"]:
        raise RuntimeError(f"V15 Enemy verification failed for {asset_id}: {rep}")
    return rep


# =============================================================================
# CYCLES MULTI-ANGLE PREVIEW RENDERING (IDLE FRONT 3/4, STRIKE ACTION, BACK 3/4)
# =============================================================================
def _setup_preview_scene(cam_tgt, accent_col):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.render.resolution_x = 560
    scene.render.resolution_y = 680
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("V15EnemyPreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.042, 0.052, 0.066, 1.0)
        bg.inputs["Strength"].default_value = 1.0

    for name, loc, energy, color, sz in (
        ("KeyStorm", (-2.6, -3.6, 3.9), 380.0, (0.86, 0.92, 0.98), 2.2),
        ("FillMuted", (2.8, -2.2, 2.3), 175.0, (0.80, 0.72, 0.62), 2.6),
        ("RimAccent", (1.5, 3.3, 3.1), 340.0, accent_col, 1.8),
        ("BackFill", (-1.8, 3.4, 2.6), 210.0, (0.72, 0.78, 0.88), 2.4),
        ("FloorBounce", (0.0, -2.6, 0.4), 85.0, (0.36, 0.48, 0.50), 2.0),
    ):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy, ld.color, ld.size = energy, color, sz
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = (Vector(cam_tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    bm_g = bmesh.new()
    bmesh.ops.create_grid(bm_g, x_segments=4, y_segments=4, size=3.0)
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
    cd.lens = 35.0
    co = bpy.data.objects.new("EnemyCam", cd)
    bpy.context.collection.objects.link(co)
    scene.camera = co
    return co


def render_enemy_previews(slug, rgt, fwd, cam_dist=4.1, cam_z=1.45, tgt_z=1.22, accent_col=(0.30, 0.95, 0.88)):
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    cam_tgt = (0.0, 0.0, tgt_z)
    co = _setup_preview_scene(cam_tgt, accent_col)
    scene = bpy.context.scene
    arm_obj = next(o for o in bpy.data.objects if o.type == "ARMATURE")

    shots = [
        (f"{slug}_idle.png", "Idle", 16, (cam_dist * 0.36 * rgt, cam_dist * 0.94 * fwd, cam_z)),
        (f"{slug}_strike.png", "Strike", 11, (cam_dist * 0.48 * rgt, cam_dist * 0.88 * fwd, cam_z)),
        (f"{slug}_back.png", "Idle", 16, (-cam_dist * 0.44 * rgt, -cam_dist * 0.90 * fwd, cam_z + 0.08)),
    ]
    for fname, clip_name, fr, cam_loc in shots:
        tr = arm_obj.animation_data.nla_tracks.get(clip_name) if arm_obj.animation_data else None
        if tr and tr.strips:
            for t in arm_obj.animation_data.nla_tracks:
                t.mute = True
            arm_obj.animation_data.action = tr.strips[0].action
        co.location = cam_loc
        co.rotation_euler = (Vector(cam_tgt) - Vector(cam_loc)).to_track_quat("-Z", "Y").to_euler()
        scene.frame_set(fr)
        bpy.context.view_layer.update()
        out_p = os.path.join(PREVIEW_DIR, fname)
        scene.render.filepath = out_p
        bpy.ops.render.render(write_still=True)


def build_contact_sheet(reports):
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    w, h = 560, 680
    slugs = [("hurleur", "Hurleur du Voile"), ("garde_cairn", "Garde-Cairn"), ("lame_brume", "Lame-Brume")]
    cols = [("idle", "Idle (Front 3/4)"), ("strike", "Strike Pose"), ("back", "Back 3/4")]
    sheet = Image.new("RGB", (w * 3, h * 3), (14, 16, 20))
    for r_idx, (slug, title) in enumerate(slugs):
        rep = reports.get(slug, {})
        for c_idx, (pose, plabel) in enumerate(cols):
            p = os.path.join(PREVIEW_DIR, f"{slug}_{pose}.png")
            if os.path.exists(p):
                im = Image.open(p).convert("RGB").resize((w, h))
                dr = ImageDraw.Draw(im)
                dr.rectangle((0, 0, w, 28), fill=(12, 14, 18))
                mb = rep.get("size_mb", 0.0)
                tris = rep.get("tris", 0)
                yb = rep.get("rest_bounds_m", {})
                txt = f"{title} — {plabel} | {mb:.2f}MB | {tris} tris | Y:{yb.get('min_y',0):.2f}..{yb.get('max_y',0):.2f}m"
                dr.text((10, 8), txt, fill=(212, 224, 220))
                sheet.paste(im, (c_idx * w, r_idx * h))
    out_sheet = os.path.join(PREVIEW_DIR, "v15_enemies_sheet.png")
    sheet.save(out_sheet, format="PNG")
    print(f"[PREVIEW] Saved 3x3 V15 enemy sheet -> {out_sheet}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--render-preview", action="store_true")
    parser.add_argument("--only", choices=["hurleur", "cairn", "lame"], default=None)
    args = parser.parse_args(argv)

    tex_map = generate_v15_textures()
    reports = {}
    if args.only in (None, "hurleur"):
        reports["hurleur"] = build_hurleur_voile(tex_map, render_preview=args.render_preview)
    if args.only in (None, "cairn"):
        reports["garde_cairn"] = build_garde_cairn(tex_map, render_preview=args.render_preview)
    if args.only in (None, "lame"):
        reports["lame_brume"] = build_lame_brume(tex_map, render_preview=args.render_preview)

    total_mb = sum(r["size_mb"] for r in reports.values())
    print(f"[V15 ENEMIES] Built {len(reports)} GLBs, combined optimized size: {total_mb:.3f} MB")

    if args.render_preview and len(reports) == 3:
        build_contact_sheet(reports)


if __name__ == "__main__":
    main()
