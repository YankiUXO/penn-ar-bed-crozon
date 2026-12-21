#!/usr/bin/env python3
"""
PENN-AR-BED : LE VOILE D'YS — V10 Blender 4.0 Prop Pipeline: Breton Clinker Boat
================================================================================
Generates crisp procedural Franco-Belgian painterly PBR textures into
`/tmp/pab_boat_pbr_opt/`, builds an authentic overlapping clinker-planked
(lapstrake) Breton oak rowing boat inspired by `public/art/cove-boat.jpeg`,
bakes `COLOR_0` cavity AO, exports WebP-compressed glTF 2.0 to:

  public/models/prop_breton_boat.glb

Coordinate contract (matches `src/scene/BoatEntity.tsx` after glTF Y-up export):
  +Z = Bow/Prow (z ≈ +2.42, high stem-post peaking at (0, 1.35, 2.38))
  -Z = Stern transom (z ≈ -2.18)
  +X = Port (shield at (1.02, 0.38, -0.78))
  -X = Starboard (crate at (-0.34, 0.10, -0.92), stern lantern at (-0.56, 0.78, -2.14))
  Max half-width ≈ ±1.06m, waterline y = 0, keel y ≈ -0.25m
  Rower thwart at (0, 0.26, -0.12), oarlocks at (±1.05, 0.56, 0.05)
  Named lantern glass meshes: `BowLanternGlass`, `SternLanternGlass`
  Omits stub-mast, oars (animated in BoatEntity.tsx), and rudder (animated in BoatEntity.tsx).

Usage:
  blender -b --python scripts/blender_build_boat.py -- [--render-preview]
"""

import os
import sys
import math
import json
import struct
import argparse

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "models")
OUT_GLB = os.path.join(OUT_DIR, "prop_breton_boat.glb")
TEX_DIR = "/tmp/pab_boat_pbr_opt"
PREVIEW_DIR = "/tmp/pab_boat_previews"
PREVIEW_OUT = "/tmp/pab_boat_preview.png"

EXPORT_WEBP_QUALITY = 88


# =============================================================================
# COORDINATE CONVERSION: Three.js (X, Y, Z) -> Blender (X, -Z, Y)
# So Blender export_yup=True maps (xb, yb, zb) -> glTF (xb, zb, -yb) = (tx, ty, tz)
# =============================================================================
def t2b(x, y, z):
    return Vector((float(x), float(-z), float(y)))


def b2t_tuple(v):
    return (v.x, v.z, -v.y)


# =============================================================================
# PROCEDURAL FRANCO-BELGIAN PAINTERLY PBR TEXTURES (1024px / 512px)
# =============================================================================
def _fbm_tileable(size, base_freq, octaves=4, seed=42, stretch_x=1.0, stretch_y=1.0):
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 0.5
    norm = 0.0
    for o in range(octaves):
        fx = max(1, int(round(base_freq * (2 ** o) * stretch_x)))
        fy = max(1, int(round(base_freq * (2 ** o) * stretch_y)))
        grid = rng.random((fy, fx), dtype=np.float32)
        img = Image.fromarray((grid * 255.0).astype(np.uint8), mode="L")
        # Tile 3x3 before bicubic upsample for seamless wrap
        tiled = Image.new("L", (fx * 3, fy * 3))
        for ty in range(3):
            for tx in range(3):
                tiled.paste(img, (tx * fx, ty * fy))
        up = tiled.resize((size * 3, size * 3), Image.Resampling.BICUBIC)
        crop = up.crop((size, size, size * 2, size * 2))
        acc += (np.asarray(crop, dtype=np.float32) / 255.0) * amp
        norm += amp
        amp *= 0.5
    return acc / max(1e-6, norm)


def _height_to_normal(height, strength=3.0):
    gx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    gy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    nz = np.ones_like(height)
    nx = -gx
    ny = gy  # OpenGL +Y up
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([
        np.clip((nx * inv * 0.5 + 0.5) * 255.0, 0, 255),
        np.clip((ny * inv * 0.5 + 0.5) * 255.0, 0, 255),
        np.clip((nz * inv * 0.5 + 0.5) * 255.0, 0, 255),
    ], axis=-1).astype(np.uint8)
    return Image.fromarray(rgb, mode="RGB")


def _generate_wood_set(prefix, size, base_rgb, dark_rgb, plank_count, salt_line, rivets, seed):
    y_idx, x_idx = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_warp = _fbm_tileable(size, 4, octaves=4, seed=seed, stretch_x=1.0, stretch_y=2.0)
    n_grain = _fbm_tileable(size, 8, octaves=4, seed=seed + 17, stretch_x=1.0, stretch_y=7.0)
    n_fine = _fbm_tileable(size, 18, octaves=3, seed=seed + 31, stretch_x=1.0, stretch_y=12.0)

    # Slight plank-to-plank tone & grain phase offset
    plank_id = np.floor(y_idx * plank_count).astype(np.int32)
    rng = np.random.default_rng(seed + 101)
    plank_tone = rng.uniform(-0.12, 0.12, size=plank_count).astype(np.float32)[plank_id % plank_count]
    plank_shift = rng.uniform(0.0, 1.0, size=plank_count).astype(np.float32)[plank_id % plank_count]

    # Wood fiber rings stretched horizontally along planks
    ring_phase = (y_idx * plank_count * 6.5 + n_warp * 3.8 + plank_shift * 2.0) * math.pi * 2.0
    fibers = 0.5 + 0.5 * np.sin(ring_phase)
    grain = np.clip(0.45 * fibers + 0.35 * n_grain + 0.20 * n_fine, 0.0, 1.0)

    # Plank seams + hand-inked dark caulk lines
    local_v = (y_idx * plank_count) % 1.0
    seam = np.exp(-((np.minimum(local_v, 1.0 - local_v) / 0.032) ** 2))
    ink_grain = np.clip((0.18 - fibers) * 4.5, 0.0, 1.0) * (n_fine > 0.44).astype(np.float32) * 0.45

    # Mix base & dark wood colors
    base = np.array(base_rgb, dtype=np.float32)
    dark = np.array(dark_rgb, dtype=np.float32)
    albedo = dark[None, None, :] + (base - dark)[None, None, :] * (0.32 + 0.68 * grain[:, :, None])
    albedo *= (1.0 + plank_tone[:, :, None])

    # Subtle knots & dip-pen scratches
    height = grain * 0.52 - seam * 0.72 - ink_grain * 0.18
    for ki in range(5):
        kx = rng.uniform(0.08, 0.92)
        ky = (rng.integers(0, plank_count) + rng.uniform(0.28, 0.72)) / plank_count
        rx = rng.uniform(0.025, 0.055)
        ry = rng.uniform(0.012, 0.022)
        dx = np.minimum(np.abs(x_idx - kx), 1.0 - np.abs(x_idx - kx)) / rx
        dy = (y_idx - ky) / ry
        r2 = dx * dx + dy * dy
        knot_m = np.exp(-r2 * 1.8)
        knot_ring = (0.5 + 0.5 * np.sin(np.sqrt(r2 + 1e-4) * 16.0)) * np.exp(-r2 * 0.9)
        albedo *= (1.0 - knot_m[:, :, None] * 0.34 - knot_ring[:, :, None] * 0.12)
        height -= knot_m * 0.25 + knot_ring * 0.08

    # Subtle tarred seam darkening
    albedo *= (1.0 - seam[:, :, None] * 0.68)
    albedo *= (1.0 - ink_grain[:, :, None] * 0.40)

    # Subtle lower dampness & mossy salt patina for outer hull strakes
    if salt_line:
        damp = np.clip((0.36 - (1.0 - y_idx)) / 0.36, 0.0, 1.0)
        algae = damp * np.clip((n_warp - 0.38) * 2.2, 0.0, 1.0) * 0.45
        albedo *= (1.0 - damp[:, :, None] * 0.26)
        moss_col = np.array([0.16, 0.24, 0.17], dtype=np.float32)
        albedo = albedo * (1.0 - algae[:, :, None]) + moss_col[None, None, :] * algae[:, :, None]

    # Hand-inked clinker iron rivet rows along plank bottom edges
    if rivets:
        n_riv = 14
        riv_u = (x_idx * n_riv) % 1.0
        for p in range(plank_count):
            vy_row = (p + 0.87) / plank_count
            dy = (y_idx - vy_row) * size
            dx = (riv_u - 0.5) * (size / n_riv)
            d = np.sqrt(dx * dx + dy * dy)
            rm = np.clip(1.0 - (d - 3.6) / 1.8, 0.0, 1.0)
            halo = np.clip(1.0 - (d - 5.2) / 2.2, 0.0, 1.0) * (1.0 - rm)
            riv_col = np.array([0.17, 0.19, 0.21], dtype=np.float32)
            albedo = albedo * (1.0 - halo[:, :, None] * 0.45)
            albedo = albedo * (1.0 - rm[:, :, None]) + riv_col[None, None, :] * rm[:, :, None]
            height += rm * 0.38

    albedo_u8 = np.clip(albedo * 255.0, 0, 255).astype(np.uint8)
    albedo_img = Image.fromarray(albedo_u8, mode="RGB")

    # Subtle Franco-Belgian dip-pen hatch lines
    draw = ImageDraw.Draw(albedo_img, "RGBA")
    for _ in range(180 if size >= 1024 else 80):
        px = int(rng.integers(0, size))
        py = int(rng.integers(0, size))
        ln = int(rng.integers(14, 48))
        draw.line([(px, py), (px + ln, py + int(rng.integers(-2, 3)))], fill=(18, 14, 11, 52), width=1)

    albedo_path = os.path.join(TEX_DIR, f"{prefix}_albedo.png")
    normal_path = os.path.join(TEX_DIR, f"{prefix}_normal.png")
    rough_path = os.path.join(TEX_DIR, f"{prefix}_roughness.png")

    albedo_img.save(albedo_path, format="PNG", optimize=True)
    _height_to_normal(height, strength=5.0 if size >= 1024 else 3.8).save(normal_path, format="PNG", optimize=True)

    rough = 0.72 + (1.0 - grain) * 0.18 + seam * 0.10
    if salt_line:
        damp = np.clip((0.36 - (1.0 - y_idx)) / 0.36, 0.0, 1.0)
        rough = rough * (1.0 - damp * 0.36)
    rough_img = Image.fromarray(np.clip(rough * 255.0, 65, 248).astype(np.uint8), mode="L")
    if size > 512:
        rough_img = rough_img.resize((512, 512), Image.Resampling.BILINEAR)
    rough_img.save(rough_path, format="PNG", optimize=True)

    return {
        f"{prefix}_albedo": albedo_path,
        f"{prefix}_normal": normal_path,
        f"{prefix}_roughness": rough_path,
    }


def _generate_rope_set(prefix, size=512, seed=211):
    y_idx, x_idx = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_f = _fbm_tileable(size, 10, octaves=3, seed=seed, stretch_x=2.0, stretch_y=5.0)
    # 3-strand diagonal helical twist
    strand_p = (x_idx * 4.0 + y_idx * 6.0) * math.pi * 2.0
    strand = 0.5 + 0.5 * np.sin(strand_p)
    crevice = np.power(np.clip(strand, 0.0, 1.0), 0.55)
    fiber_p = (x_idx * 24.0 - y_idx * 10.0 + n_f * 2.0) * math.pi * 2.0
    fiber = 0.5 + 0.5 * np.sin(fiber_p)

    h = crevice * 0.72 + fiber * 0.22 + n_f * 0.06
    c_hi = np.array([0.56, 0.47, 0.33], dtype=np.float32)
    c_lo = np.array([0.24, 0.19, 0.12], dtype=np.float32)
    albedo = c_lo[None, None, :] + (c_hi - c_lo)[None, None, :] * np.clip(0.18 + 0.82 * h[:, :, None], 0.0, 1.0)
    ink = np.clip((0.24 - crevice) * 3.8, 0.0, 1.0) * 0.65
    albedo *= (1.0 - ink[:, :, None])

    albedo_path = os.path.join(TEX_DIR, f"{prefix}_albedo.png")
    normal_path = os.path.join(TEX_DIR, f"{prefix}_normal.png")
    rough_path = os.path.join(TEX_DIR, f"{prefix}_roughness.png")
    Image.fromarray(np.clip(albedo * 255.0, 0, 255).astype(np.uint8), mode="RGB").save(albedo_path, format="PNG", optimize=True)
    _height_to_normal(h, strength=6.2).save(normal_path, format="PNG", optimize=True)
    rough = 0.86 + (1.0 - crevice) * 0.12
    Image.fromarray(np.clip(rough * 255.0, 160, 252).astype(np.uint8), mode="L").save(rough_path, format="PNG", optimize=True)
    return {
        f"{prefix}_albedo": albedo_path,
        f"{prefix}_normal": normal_path,
        f"{prefix}_roughness": rough_path,
    }


def _generate_iron_set(prefix, size=512, seed=313):
    n_peen = _fbm_tileable(size, 10, octaves=4, seed=seed)
    n_rust = _fbm_tileable(size, 6, octaves=4, seed=seed + 19)
    n_fine = _fbm_tileable(size, 22, octaves=2, seed=seed + 41)
    rng = np.random.default_rng(seed + 77)

    base = np.array([0.23, 0.25, 0.27], dtype=np.float32)
    hi = np.array([0.36, 0.39, 0.42], dtype=np.float32)
    rust = np.array([0.34, 0.20, 0.11], dtype=np.float32)

    albedo = base[None, None, :] + (hi - base)[None, None, :] * (n_peen[:, :, None] * 0.8 + n_fine[:, :, None] * 0.2)
    rust_m = np.clip((n_rust - 0.60) * 3.0, 0.0, 1.0) * 0.55
    albedo = albedo * (1.0 - rust_m[:, :, None]) + rust[None, None, :] * rust_m[:, :, None]

    albedo_img = Image.fromarray(np.clip(albedo * 255.0, 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(albedo_img, "RGBA")
    for _ in range(95):
        px, py = int(rng.integers(0, size)), int(rng.integers(0, size))
        ang = rng.uniform(0, math.pi * 2.0)
        ln = rng.uniform(8, 28)
        draw.line([(px, py), (px + math.cos(ang) * ln, py + math.sin(ang) * ln)], fill=(120, 130, 138, 60), width=1)

    h = n_peen * 0.62 + n_fine * 0.28 - rust_m * 0.18
    rough = 0.38 + (1.0 - n_peen) * 0.20 + rust_m * 0.42
    metal = 0.88 - rust_m * 0.72

    albedo_path = os.path.join(TEX_DIR, f"{prefix}_albedo.png")
    normal_path = os.path.join(TEX_DIR, f"{prefix}_normal.png")
    rough_path = os.path.join(TEX_DIR, f"{prefix}_roughness.png")
    metal_path = os.path.join(TEX_DIR, f"{prefix}_metallic.png")
    albedo_img.save(albedo_path, format="PNG", optimize=True)
    _height_to_normal(h, strength=3.6).save(normal_path, format="PNG", optimize=True)
    Image.fromarray(np.clip(rough * 255.0, 60, 248).astype(np.uint8), mode="L").save(rough_path, format="PNG", optimize=True)
    Image.fromarray(np.clip(metal * 255.0, 15, 245).astype(np.uint8), mode="L").save(metal_path, format="PNG", optimize=True)
    return {
        f"{prefix}_albedo": albedo_path,
        f"{prefix}_normal": normal_path,
        f"{prefix}_roughness": rough_path,
        f"{prefix}_metallic": metal_path,
    }


def generate_boat_textures():
    os.makedirs(TEX_DIR, exist_ok=True)
    tex_map = {}
    tex_map.update(_generate_wood_set(
        "boat_oak_hull", 1024,
        base_rgb=(0.48, 0.37, 0.27), dark_rgb=(0.21, 0.15, 0.105),
        plank_count=6, salt_line=True, rivets=True, seed=11,
    ))
    tex_map.update(_generate_wood_set(
        "boat_plank_deck", 1024,
        base_rgb=(0.56, 0.44, 0.31), dark_rgb=(0.28, 0.21, 0.14),
        plank_count=5, salt_line=False, rivets=False, seed=47,
    ))
    tex_map.update(_generate_rope_set("boat_hemp_rope", 512, seed=211))
    tex_map.update(_generate_iron_set("boat_forged_iron", 512, seed=313))
    print(f"[BOAT] Generated {len(tex_map)} procedural PBR textures in {TEX_DIR}")
    return tex_map


# =============================================================================
# BLENDER 4.0 PBR MATERIAL BUILDERS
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
    img.colorspace_settings.name = colorspace
    try:
        img.pack()
    except Exception:
        pass
    return img


def make_pbr_mat(
    name,
    tex_map,
    prefix=None,
    fallback_color=(0.35, 0.27, 0.19, 1.0),
    tint_color=None,
    tint_fac=0.0,
    metallic_val=0.0,
    roughness_val=0.78,
    normal_strength=1.0,
    uv_scale=(1.0, 1.0),
    double_sided=False,
    use_vcol_ao=True,
    emissive_color=None,
    emissive_strength=0.0,
):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (620, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (260, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    uv_node = nodes.new("ShaderNodeTexCoord")
    uv_node.location = (-840, 0)
    mapping = nodes.new("ShaderNodeMapping")
    mapping.location = (-640, 0)
    mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    links.new(uv_node.outputs["UV"], mapping.inputs["Vector"])

    albedo_img = _load_image_cached(tex_map.get(f"{prefix}_albedo"), "sRGB") if prefix else None
    if albedo_img is not None:
        ta = nodes.new("ShaderNodeTexImage")
        ta.image = albedo_img
        ta.location = (-390, 260)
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

    rough_img = _load_image_cached(tex_map.get(f"{prefix}_roughness"), "Non-Color") if prefix else None
    if rough_img is not None and roughness_val < 0.0:
        tr = nodes.new("ShaderNodeTexImage")
        tr.image = rough_img
        tr.location = (-390, -20)
        links.new(mapping.outputs["Vector"], tr.inputs["Vector"])
        links.new(tr.outputs["Color"], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = max(0.05, roughness_val)

    metal_img = _load_image_cached(tex_map.get(f"{prefix}_metallic"), "Non-Color") if prefix else None
    if metal_img is not None and metallic_val < 0.0:
        tm = nodes.new("ShaderNodeTexImage")
        tm.image = metal_img
        tm.location = (-390, -270)
        links.new(mapping.outputs["Vector"], tm.inputs["Vector"])
        links.new(tm.outputs["Color"], bsdf.inputs["Metallic"])
    else:
        bsdf.inputs["Metallic"].default_value = max(0.0, metallic_val)

    norm_img = _load_image_cached(tex_map.get(f"{prefix}_normal"), "Non-Color") if prefix else None
    if norm_img is not None:
        tn = nodes.new("ShaderNodeTexImage")
        tn.image = norm_img
        tn.location = (-390, -520)
        links.new(mapping.outputs["Vector"], tn.inputs["Vector"])
        nm = nodes.new("ShaderNodeNormalMap")
        nm.location = (-70, -500)
        nm.inputs["Strength"].default_value = normal_strength
        links.new(tn.outputs["Color"], nm.inputs["Color"])
        links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    if emissive_color is not None and emissive_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emissive_color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emissive_strength

    return mat


def build_boat_materials(tex_map):
    return {
        "hull_oak": make_pbr_mat(
            "Mat_BoatHullOak", tex_map, "boat_oak_hull",
            metallic_val=0.0, roughness_val=-1.0, normal_strength=1.18,
            uv_scale=(1.0, 1.0), double_sided=False,
        ),
        "hull_dark": make_pbr_mat(
            "Mat_BoatHullDark", tex_map, "boat_oak_hull",
            tint_color=(0.62, 0.56, 0.50), tint_fac=0.82,
            metallic_val=0.0, roughness_val=-1.0, normal_strength=1.08,
            uv_scale=(1.3, 1.0), double_sided=False,
        ),
        "plank_deck": make_pbr_mat(
            "Mat_BoatDeckPlank", tex_map, "boat_plank_deck",
            metallic_val=0.0, roughness_val=-1.0, normal_strength=1.05,
            uv_scale=(1.0, 1.0), double_sided=False,
        ),
        "crate_oak": make_pbr_mat(
            "Mat_BoatCrateOak", tex_map, "boat_plank_deck",
            tint_color=(0.78, 0.68, 0.56), tint_fac=0.72,
            metallic_val=0.0, roughness_val=-1.0, normal_strength=1.02,
            uv_scale=(1.2, 1.0),
        ),
        "shield_wood": make_pbr_mat(
            "Mat_BoatShieldWood", tex_map, "boat_plank_deck",
            tint_color=(0.56, 0.64, 0.68), tint_fac=0.85,
            metallic_val=0.0, roughness_val=-1.0, normal_strength=1.08,
            uv_scale=(1.4, 1.1),
        ),
        "hemp_rope": make_pbr_mat(
            "Mat_BoatHempRope", tex_map, "boat_hemp_rope",
            metallic_val=0.0, roughness_val=-1.0, normal_strength=1.22,
            uv_scale=(1.0, 1.0),
        ),
        "forged_iron": make_pbr_mat(
            "Mat_BoatForgedIron", tex_map, "boat_forged_iron",
            metallic_val=-1.0, roughness_val=-1.0, normal_strength=1.0,
            uv_scale=(1.0, 1.0),
        ),
        "aged_brass": make_pbr_mat(
            "Mat_BoatAgedBrass", tex_map, None,
            fallback_color=(0.58, 0.42, 0.18, 1.0),
            metallic_val=0.86, roughness_val=0.34,
        ),
        "bow_glass": make_pbr_mat(
            "Mat_BowLanternGlass", tex_map, None,
            fallback_color=(0.98, 0.72, 0.28, 1.0),
            metallic_val=0.0, roughness_val=0.22,
            use_vcol_ao=False,
            emissive_color=(1.0, 0.66, 0.20), emissive_strength=2.6,
        ),
        "stern_glass": make_pbr_mat(
            "Mat_SternLanternGlass", tex_map, None,
            fallback_color=(0.96, 0.68, 0.25, 1.0),
            metallic_val=0.0, roughness_val=0.22,
            use_vcol_ao=False,
            emissive_color=(1.0, 0.62, 0.18), emissive_strength=2.4,
        ),
        "dark_leather": make_pbr_mat(
            "Mat_BoatLeather", tex_map, None,
            fallback_color=(0.14, 0.095, 0.068, 1.0),
            metallic_val=0.02, roughness_val=0.68,
        ),
    }


# =============================================================================
# HULL SHAPE PARAMETERIZATION (EXACT MATCH TO `BoatEntity.tsx`!)
# =============================================================================
# Three.js sections: z in [-2.18 .. +2.42], y = height (waterline=0), x = ±halfW
_HULL_SECTIONS = [
    (-2.18, 0.64, 0.58, 0.54, 0.22, 0.36, -0.16),
    (-1.45, 0.88, 0.51, 0.76, 0.16, 0.48, -0.22),
    (-0.62, 1.04, 0.47, 0.92, 0.12, 0.58, -0.25),
    ( 0.25, 1.06, 0.48, 0.94, 0.13, 0.58, -0.25),
    ( 1.12, 0.88, 0.56, 0.74, 0.20, 0.44, -0.19),
    ( 1.85, 0.48, 0.68, 0.36, 0.32, 0.20, -0.07),
    ( 2.38, 0.06, 0.86, 0.045, 0.46, 0.035, 0.08),
]


def _catmull_interp_1d(vals, u):
    n = len(vals)
    s = max(0.0, min(n - 1 - 1e-6, u * (n - 1)))
    i = int(s)
    t = s - i
    p0 = vals[max(0, i - 1)]
    p1 = vals[i]
    p2 = vals[min(n - 1, i + 1)]
    p3 = vals[min(n - 1, i + 2)]
    t2, t3 = t * t, t * t * t
    return 0.5 * (
        2.0 * p1
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
    )


def sample_hull_section_at_z(z_target):
    """Returns (halfW, topY, midW, midY, botW, botY) at any z in [-2.18, 2.38]."""
    zs = [s[0] for s in _HULL_SECTIONS]
    z_c = max(zs[0], min(zs[-1], z_target))
    # Invert monotonic z spline via binary search
    lo, hi = 0.0, 1.0
    for _ in range(18):
        mid = 0.5 * (lo + hi)
        if _catmull_interp_1d(zs, mid) < z_c:
            lo = mid
        else:
            hi = mid
    u = 0.5 * (lo + hi)
    return tuple(_catmull_interp_1d([s[c] for s in _HULL_SECTIONS], u) for c in range(1, 7))


def hull_profile_point(z_target, frac_v, side=1.0):
    """Smooth rounded bilge cross-section point (tx, ty) for frac_v in [0..1] (0=keel bottom, 1=sheer gunwale)."""
    hw, ty, mw, my, bw, by = sample_hull_section_at_z(z_target)
    if frac_v <= 0.0:
        return (0.0, by)
    # Quadratic Bezier from (0, by) -> control at bilge turn -> (hw, ty)
    # Blend through botW/midW/hw nicely
    t = max(0.0, min(1.0, frac_v))
    if t < 0.35:
        u = t / 0.35
        x = bw * math.sin(u * math.pi * 0.5)
        y = by + (my - by) * 0.34 * (u ** 1.7)
    else:
        u = (t - 0.35) / 0.65
        # Smooth cubic from (bw, by+0.34*(my-by)) through (mw, my) to (hw, ty)
        x0, y0 = bw, by + (my - by) * 0.34
        x = (1 - u) ** 2 * x0 + 2 * (1 - u) * u * (mw * 1.04) + u * u * hw
        y = (1 - u) ** 2 * y0 + 2 * (1 - u) * u * (my + 0.02) + u * u * ty
    return (side * x, y)


def floor_top_y(z_target):
    _, _, _, _, _, by = sample_hull_section_at_z(z_target)
    return by + 0.075


# =============================================================================
# GEOMETRY, UV, CAVITY AO HELPERS
# =============================================================================
def _catmull_rom_pts(ctrl_pts, n_samples=16):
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


def _add_tube(bm, uv_layer, points, radii, n_seg=8, oval_b=1.0, mat_index=0, cap_start=True, cap_end=True, uv_v_scale=1.0, uv_u_scale=1.0, smooth=True):
    n_pts = len(points)
    if n_pts < 2:
        return
    t0 = (points[1] - points[0]).normalized()
    ref = Vector((0, 0, 1)) if abs(t0.z) < 0.90 else Vector((1, 0, 0))
    n_vec = (ref - t0 * ref.dot(t0)).normalized()
    rings = []
    arc = [0.0]
    for i in range(1, n_pts):
        arc.append(arc[-1] + (points[i] - points[i - 1]).length)
    total_len = max(1e-4, arc[-1])

    for i, pt in enumerate(points):
        tang = (points[min(n_pts - 1, i + 1)] - points[max(0, i - 1)]).normalized()
        n_vec = n_vec - tang * n_vec.dot(tang)
        if n_vec.length < 1e-6:
            ref = Vector((0, 0, 1)) if abs(tang.z) < 0.90 else Vector((1, 0, 0))
            n_vec = (ref - tang * ref.dot(tang)).normalized()
        else:
            n_vec.normalize()
        b_vec = tang.cross(n_vec).normalized()
        r = radii[i]
        ring = []
        for k in range(n_seg):
            ang = (k / n_seg) * 2.0 * math.pi
            co = pt + n_vec * (math.cos(ang) * r) + b_vec * (math.sin(ang) * r * oval_b)
            ring.append(bm.verts.new(co))
        rings.append(ring)

    for i in range(n_pts - 1):
        r0, r1 = rings[i], rings[i + 1]
        v0, v1 = (arc[i] / total_len) * uv_v_scale, (arc[i + 1] / total_len) * uv_v_scale
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            try:
                f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
                f.material_index = mat_index
                f.smooth = smooth
                f.loops[0][uv_layer].uv = (k / n_seg * uv_u_scale, v0)
                f.loops[1][uv_layer].uv = ((k + 1) / n_seg * uv_u_scale, v0)
                f.loops[2][uv_layer].uv = ((k + 1) / n_seg * uv_u_scale, v1)
                f.loops[3][uv_layer].uv = (k / n_seg * uv_u_scale, v1)
            except ValueError:
                pass
    if cap_start:
        c = bm.verts.new(points[0])
        for k in range(n_seg):
            try:
                f = bm.faces.new((rings[0][(k + 1) % n_seg], rings[0][k], c))
                f.material_index = mat_index
                f.smooth = smooth
            except ValueError:
                pass
    if cap_end:
        c = bm.verts.new(points[-1])
        for k in range(n_seg):
            try:
                f = bm.faces.new((rings[-1][k], rings[-1][(k + 1) % n_seg], c))
                f.material_index = mat_index
                f.smooth = smooth
            except ValueError:
                pass


def _add_beveled_box(bm, uv_layer, size_xyz, matrix, mat_index=0, bevel_w=0.008, uv_scale=1.2):
    """Adds a solid box with subtle chamfered edges and box-projected UVs into `bm`."""
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    scale_m = Matrix.Diagonal((size_xyz[0], size_xyz[1], size_xyz[2], 1.0))
    bmesh.ops.transform(bm, matrix=scale_m, verts=verts)

    edges = list({e for v in verts for e in v.link_edges})
    faces = list({f for v in verts for f in v.link_faces})
    if bevel_w > 0.0:
        b_res = bmesh.ops.bevel(
            bm, geom=edges, offset=min(bevel_w, min(size_xyz) * 0.22),
            segments=1, profile=0.5, affect="EDGES", clamp_overlap=True,
        )
        all_v = {v for v in (set(verts) | set(b_res.get("verts", []))) if v.is_valid}
        faces = list({f for v in all_v for f in v.link_faces if f.is_valid})
        verts = list(all_v)

    # Box-project UVs in local space before world transform
    for f in faces:
        f.material_index = mat_index
        f.smooth = False
        f.normal_update()
        ax, ay, az = abs(f.normal.x), abs(f.normal.y), abs(f.normal.z)
        for lp in f.loops:
            co = lp.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * uv_scale, co.y * uv_scale
            elif ax >= ay:
                u, v = co.y * uv_scale, co.z * uv_scale
            else:
                u, v = co.x * uv_scale, co.z * uv_scale
            lp[uv_layer].uv = (u, v)

    bmesh.ops.transform(bm, matrix=matrix, verts=verts)
    return verts


def _bake_cavity_ao(mesh, ao_bias_fn=None):
    n_verts = len(mesh.vertices)
    if n_verts == 0:
        return
    nbr_sum = [Vector((0.0, 0.0, 0.0)) for _ in range(n_verts)]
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
        if nbr_cnt[i] > 0:
            lap = (nbr_sum[i] / nbr_cnt[i]) - v.co
            concavity = lap.dot(v.normal)
            if concavity > 0.0:
                ao -= min(0.30, concavity * 18.0)
            else:
                ao += min(0.04, -concavity * 6.0)
        if v.normal.z < -0.2:
            ao -= (-v.normal.z - 0.2) * 0.14
        if ao_bias_fn is not None:
            ao *= ao_bias_fn(v.co, v.normal)
        vert_ao[i] = max(0.30, min(1.0, ao))

    col_attr = mesh.color_attributes.get("Color")
    if col_attr is None:
        col_attr = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    for li, loop in enumerate(mesh.loops):
        a = vert_ao[loop.vertex_index]
        col_attr.data[li].color = (a, a, a, 1.0)


def _finalize_obj(name, bm, materials, ao_bias_fn=None, recalc_normals=True):
    if recalc_normals:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for m in materials:
        obj.data.materials.append(m)
    mesh.update()
    _bake_cavity_ao(mesh, ao_bias_fn=ao_bias_fn)
    return obj


# =============================================================================
# 1. CLINKER-PLANKED (LAPSTRAKE) HULL, KEEL, PROW, TRANSOM, RIBS, THWARTS & GUNWALES
# =============================================================================
def build_clinker_hull(mats):
    """Builds 6 overlapping clinker strake courses per side with exterior lapstep,
    interior hull wall thickness, beveled keel, curved Breton stem-post sweeping to
    (0, 1.35, 2.38), and transom with stern pintles."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    # 0: hull_oak, 1: hull_dark, 2: plank_deck, 3: forged_iron
    N_Z = 30
    N_STRAKES = 6
    WALL_T = 0.036
    LAP_STEP = 0.024

    zs = [-2.18 + (2.38 - (-2.18)) * (i / (N_Z - 1)) for i in range(N_Z)]

    # Build 6 overlapping lapstrake planks per side with solid outer, bottom-lap, top-edge, and inner shell
    for side in (1.0, -1.0):
        for s_idx in range(N_STRAKES):
            f_lo = s_idx / N_STRAKES
            f_hi = (s_idx + 1) / N_STRAKES
            # Each strake overlaps slightly downward past previous course
            overlap_f = max(0.0, f_lo - 0.020) if s_idx > 0 else 0.0
            v_lo = s_idx / N_STRAKES
            v_hi = (s_idx + 1) / N_STRAKES

            ring_outer_lo, ring_outer_hi = [], []
            ring_inner_lo, ring_inner_hi = [], []
            for iz, z_t in enumerate(zs):
                # Tapering step near the stem-post so planks rabbet cleanly into prow
                stem_taper = 1.0 - max(0.0, (z_t - 1.75) / 0.63) * 0.72
                lap_out = (LAP_STEP * (0.55 + 0.45 * (s_idx / (N_STRAKES - 1)))) * stem_taper
                lap_in_shift = 0.008 * stem_taper

                x_lo, y_lo = hull_profile_point(z_t, overlap_f, side)
                x_hi, y_hi = hull_profile_point(z_t, f_hi, side)

                # Outward normal approximation in XY section
                dx = x_hi - x_lo
                dy = y_hi - y_lo
                ln = max(1e-4, math.hypot(dx, dy))
                nx, ny = (dy / ln) * side, (-dx / ln) * side
                # Ensure normal points outward (+side for x, slightly downward for lower hull)
                if nx * side < 0 and abs(ny) < 0.85:
                    nx, ny = -nx, -ny

                # Outer face flares outward along bottom edge (classic clinker overlap shadow!)
                xo0 = x_lo + nx * (lap_out + 0.012)
                yo0 = y_lo + ny * (lap_out + 0.012)
                xo1 = x_hi + nx * lap_in_shift
                yo1 = y_hi + ny * lap_in_shift

                # Inner face runs smoothly inside the overlapping steps
                xi0 = x_lo - nx * WALL_T
                yi0 = y_lo - ny * WALL_T
                xi1 = x_hi - nx * WALL_T
                yi1 = y_hi - ny * WALL_T

                # Keep garboard strake meeting center keel cleanly at x=0
                if s_idx == 0:
                    xo0 = side * max(0.012, abs(xo0) * 0.0)
                    xi0 = side * max(0.004, abs(xi0) * 0.0)
                    yo0 = y_lo
                    yi0 = y_lo + WALL_T * 0.9

                ring_outer_lo.append(bm.verts.new(t2b(xo0, yo0, z_t)))
                ring_outer_hi.append(bm.verts.new(t2b(xo1, yo1, z_t)))
                ring_inner_lo.append(bm.verts.new(t2b(xi0, yi0, z_t)))
                ring_inner_hi.append(bm.verts.new(t2b(xi1, yi1, z_t)))

            for iz in range(N_Z - 1):
                u0 = iz / (N_Z - 1) * 2.4
                u1 = (iz + 1) / (N_Z - 1) * 2.4

                # Outer plank surface
                q_out = (
                    (ring_outer_lo[iz], ring_outer_lo[iz + 1], ring_outer_hi[iz + 1], ring_outer_hi[iz])
                    if side > 0
                    else (ring_outer_hi[iz], ring_outer_hi[iz + 1], ring_outer_lo[iz + 1], ring_outer_lo[iz])
                )
                f = bm.faces.new(q_out)
                f.material_index = 0
                f.smooth = True
                f.loops[0][uv].uv = (u0, v_lo if side > 0 else v_hi)
                f.loops[1][uv].uv = (u1, v_lo if side > 0 else v_hi)
                f.loops[2][uv].uv = (u1, v_hi if side > 0 else v_lo)
                f.loops[3][uv].uv = (u0, v_hi if side > 0 else v_lo)

                # Inner plank surface (recessed warm dark oak inside boat)
                q_in = (
                    (ring_inner_hi[iz], ring_inner_hi[iz + 1], ring_inner_lo[iz + 1], ring_inner_lo[iz])
                    if side > 0
                    else (ring_inner_lo[iz], ring_inner_lo[iz + 1], ring_inner_hi[iz + 1], ring_inner_hi[iz])
                )
                f_in = bm.faces.new(q_in)
                f_in.material_index = 2
                f_in.smooth = True
                f_in.loops[0][uv].uv = (u0, v_hi)
                f_in.loops[1][uv].uv = (u1, v_hi)
                f_in.loops[2][uv].uv = (u1, v_lo)
                f_in.loops[3][uv].uv = (u0, v_lo)

                # Crisp underside clinker lap step lip (catches overhang AO & light!)
                q_lip = (
                    (ring_inner_lo[iz], ring_inner_lo[iz + 1], ring_outer_lo[iz + 1], ring_outer_lo[iz])
                    if side > 0
                    else (ring_outer_lo[iz], ring_outer_lo[iz + 1], ring_inner_lo[iz + 1], ring_inner_lo[iz])
                )
                f_lip = bm.faces.new(q_lip)
                f_lip.material_index = 1
                f_lip.smooth = False
                for lp in f_lip.loops:
                    lp[uv].uv = (u0, v_lo)

                # Top strake seam cap (visible under gunwale on top course)
                if s_idx == N_STRAKES - 1:
                    q_top = (
                        (ring_outer_hi[iz], ring_outer_hi[iz + 1], ring_inner_hi[iz + 1], ring_inner_hi[iz])
                        if side > 0
                        else (ring_inner_hi[iz], ring_inner_hi[iz + 1], ring_outer_hi[iz + 1], ring_outer_hi[iz])
                    )
                    f_top = bm.faces.new(q_top)
                    f_top.material_index = 1
                    f_top.smooth = False

    # Heavy oak outer keel spine running stern -> bow
    keel_pts = []
    keel_rads = []
    for i in range(28):
        z_t = -2.18 + (2.38 - (-2.18)) * (i / 27.0)
        _, by = hull_profile_point(z_t, 0.0, 1.0)
        keel_pts.append(t2b(0.0, by - 0.032, z_t))
        keel_rads.append(0.052)
    _add_tube(bm, uv, keel_pts, keel_rads, n_seg=8, oval_b=0.72, mat_index=1, uv_v_scale=3.0, smooth=False)

    # Curved high Breton prow stem-post sweeping gracefully from keel up to (0, 1.35, 2.38)
    stem_ctrl = [
        t2b(0.0, -0.02, 1.98),
        t2b(0.0, 0.14, 2.18),
        t2b(0.0, 0.44, 2.34),
        t2b(0.0, 0.86, 2.42),
        t2b(0.0, 1.24, 2.40),
        t2b(0.0, 1.36, 2.35),
    ]
    stem_pts = _catmull_rom_pts(stem_ctrl, 18)
    stem_rings = []
    for i, pt in enumerate(stem_pts):
        u = i / (len(stem_pts) - 1)
        tang = (stem_pts[min(len(stem_pts) - 1, i + 1)] - stem_pts[max(0, i - 1)]).normalized()
        right = Vector((1.0, 0.0, 0.0))
        fwd_n = tang.cross(right).normalized()
        hw = 0.068 * (1.0 - 0.24 * u)
        hd = 0.088 * (1.0 - 0.22 * u)
        # Beveled octagonal timber cross-section
        c = 0.65
        prof = [
            (-hw, -hd * c), (-hw * c, -hd), (hw * c, -hd), (hw, -hd * c),
            (hw, hd * c), (hw * c, hd), (-hw * c, hd), (-hw, hd * c),
        ]
        ring = [bm.verts.new(pt + right * px + fwd_n * py) for px, py in prof]
        stem_rings.append(ring)
    for i in range(len(stem_rings) - 1):
        r0, r1 = stem_rings[i], stem_rings[i + 1]
        v0, v1 = i / (len(stem_rings) - 1) * 1.4, (i + 1) / (len(stem_rings) - 1) * 1.4
        for k in range(8):
            kn = (k + 1) % 8
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.material_index = 1
            f.smooth = False
            f.loops[0][uv].uv = (k / 8.0, v0)
            f.loops[1][uv].uv = ((k + 1) / 8.0, v0)
            f.loops[2][uv].uv = ((k + 1) / 8.0, v1)
            f.loops[3][uv].uv = (k / 8.0, v1)
    # Cap stem-post peak
    cap_c = bm.verts.new(stem_pts[-1] + Vector((0, 0, 0.015)))
    for k in range(8):
        f = bm.faces.new((stem_rings[-1][k], stem_rings[-1][(k + 1) % 8], cap_c))
        f.material_index = 1
    # Forged iron stem-band collar wrapping prow head
    _add_beveled_box(bm, uv, (0.125, 0.16, 0.048), Matrix.Translation(t2b(0.0, 1.24, 2.395)), mat_index=3, bevel_w=0.005)
    _add_beveled_box(bm, uv, (0.135, 0.175, 0.045), Matrix.Translation(t2b(0.0, 0.88, 2.415)), mat_index=3, bevel_w=0.005)

    # Solid smooth contour-fitted stern transom closing z = -2.18 cleanly + thick beveled stern post
    transom_rows = 12
    z_tr = -2.18
    t_front, t_back = [], []
    for ir in range(transom_rows):
        fr = ir / (transom_rows - 1)
        x_edge, y_edge = hull_profile_point(z_tr, fr, 1.0)
        x_edge = max(0.03, x_edge - 0.015)
        n_cols = 8
        row_f, row_b = [], []
        for ic in range(n_cols):
            ux = (ic / (n_cols - 1)) * 2.0 - 1.0
            tx = ux * x_edge
            row_f.append(bm.verts.new(t2b(tx, y_edge, z_tr + 0.042)))
            row_b.append(bm.verts.new(t2b(tx, y_edge, z_tr - 0.022)))
        t_front.append(row_f)
        t_back.append(row_b)
    for ir in range(transom_rows - 1):
        v0, v1 = ir / (transom_rows - 1), (ir + 1) / (transom_rows - 1)
        for ic in range(len(t_front[0]) - 1):
            u0, u1 = ic / (len(t_front[0]) - 1), (ic + 1) / (len(t_front[0]) - 1)
            f_in = bm.faces.new((t_front[ir][ic], t_front[ir][ic + 1], t_front[ir + 1][ic + 1], t_front[ir + 1][ic]))
            f_in.material_index = 2
            f_in.smooth = False
            f_in.loops[0][uv].uv = (u0, v0)
            f_in.loops[1][uv].uv = (u1, v0)
            f_in.loops[2][uv].uv = (u1, v1)
            f_in.loops[3][uv].uv = (u0, v1)
            f_out = bm.faces.new((t_back[ir][ic + 1], t_back[ir][ic], t_back[ir + 1][ic], t_back[ir + 1][ic + 1]))
            f_out.material_index = 0
            f_out.smooth = False
            f_out.loops[0][uv].uv = (u1, v0)
            f_out.loops[1][uv].uv = (u0, v0)
            f_out.loops[2][uv].uv = (u0, v1)
            f_out.loops[3][uv].uv = (u1, v1)
        # Side caps along curved transom edges
        for edge_ic in (0, len(t_front[0]) - 1):
            q = (
                (t_back[ir][0], t_front[ir][0], t_front[ir + 1][0], t_back[ir + 1][0])
                if edge_ic == 0
                else (t_front[ir][-1], t_back[ir][-1], t_back[ir + 1][-1], t_front[ir + 1][-1])
            )
            fs = bm.faces.new(q)
            fs.material_index = 1
    # Top edge cap of transom
    for ic in range(len(t_front[-1]) - 1):
        ft = bm.faces.new((t_front[-1][ic], t_front[-1][ic + 1], t_back[-1][ic + 1], t_back[-1][ic]))
        ft.material_index = 1
    # Transom outer knee cap & vertical sternpost
    _add_beveled_box(bm, uv, (0.13, 0.13, 0.78), Matrix.Translation(t2b(0.0, 0.22, -2.20)), mat_index=1, bevel_w=0.01)
    # Forged iron rudder pintles/gudgeon straps on sternpost (matches animated rudderRef in BoatEntity.tsx)
    for py_p in (0.42, 0.05):
        _add_beveled_box(bm, uv, (0.155, 0.12, 0.048), Matrix.Translation(t2b(0.0, py_p, -2.215)), mat_index=3, bevel_w=0.004)
        _add_beveled_box(bm, uv, (0.048, 0.055, 0.068), Matrix.Translation(t2b(0.0, py_p, -2.27)), mat_index=3, bevel_w=0.004)

    # Heavy molded gunwale rim capping port & starboard sheer lines + rubbing strake
    for side in (1.0, -1.0):
        gw_pts = []
        rub_pts = []
        for i in range(30):
            z_t = -2.18 + (2.38 - (-2.18)) * (i / 29.0)
            gx, gy = hull_profile_point(z_t, 1.0, side)
            gw_pts.append(t2b(gx + side * 0.004, gy + 0.032, z_t))
            rub_pts.append(t2b(gx + side * 0.048, gy - 0.005, z_t))
        _add_tube(bm, uv, gw_pts, [0.058] * len(gw_pts), n_seg=8, oval_b=0.72, mat_index=1, uv_v_scale=3.0, smooth=False)
        _add_tube(bm, uv, rub_pts, [0.026] * len(rub_pts), n_seg=6, oval_b=0.85, mat_index=1, uv_v_scale=3.0, smooth=False)

    # Stern transom top cap rail
    _add_beveled_box(bm, uv, (1.36, 0.11, 0.068), Matrix.Translation(t2b(0.0, 0.612, -2.18)), mat_index=1, bevel_w=0.008)

    # Forged iron oarlocks / thole-pins at exact BoatEntity.tsx coordinates (±1.05, 0.56, 0.05)
    for side in (1.0, -1.0):
        ox = side * 1.05
        # Bolted wooden oarlock pad block sitting on gunwale
        _add_beveled_box(bm, uv, (0.095, 0.24, 0.048), Matrix.Translation(t2b(ox, 0.535, 0.05)), mat_index=1, bevel_w=0.006)
        # Forged iron socket ring & U-shaped horn oarlock / twin thole pins
        _add_tube(bm, uv, [t2b(ox, 0.54, 0.05), t2b(ox, 0.61, 0.05)], [0.026, 0.024], n_seg=8, mat_index=3, smooth=True)
        for dz_pin in (-0.055, 0.055):
            _add_tube(bm, uv, [t2b(ox, 0.55, 0.05 + dz_pin), t2b(ox, 0.675, 0.05 + dz_pin)], [0.015, 0.012], n_seg=6, mat_index=3, smooth=True)

    # 7 curved interior oak hull ribs / frames
    rib_zs = [-1.80, -1.24, -0.66, -0.08, 0.50, 1.08, 1.62]
    for rz in rib_zs:
        rib_pts = []
        for k in range(17):
            u = (k / 16.0) * 2.0 - 1.0  # -1..+1
            side = 1.0 if u >= 0 else -1.0
            frac = abs(u) * 0.96
            rx, ry = hull_profile_point(rz, frac, side)
            # Tuck cleanly inside inner hull shell
            rib_pts.append(t2b(rx * 0.91, ry + 0.048, rz))
        _add_tube(bm, uv, rib_pts, [0.036] * len(rib_pts), n_seg=6, oval_b=0.82, mat_index=1, uv_v_scale=1.8, smooth=False)

    # Slatted oak floor duckboards (7 longitudinal slats following hull floor contour)
    batten_zs = [-1.52, -0.78, -0.02, 0.74, 1.44]
    for bz in batten_zs:
        bw = sample_hull_section_at_z(bz)[4] * 1.18
        by = floor_top_y(bz) - 0.028
        _add_beveled_box(bm, uv, (bw, 0.062, 0.030), Matrix.Translation(t2b(0.0, by, bz)), mat_index=1, bevel_w=0.005)
    for px_idx in range(-3, 4):
        fx_frac = px_idx / 3.2
        z_lo_p = -1.78 if abs(px_idx) <= 2 else -1.48
        z_hi_p = 1.68 if abs(px_idx) <= 1 else (1.48 if abs(px_idx) == 2 else 1.12)
        n_seg_p = 9
        z_vals = [z_lo_p + (z_hi_p - z_lo_p) * (i / (n_seg_p - 1)) for i in range(n_seg_p)]
        for i in range(n_seg_p - 1):
            z0, z1 = z_vals[i], z_vals[i + 1]
            zm = 0.5 * (z0 + z1)
            ym = floor_top_y(zm)
            y0, y1 = floor_top_y(z0), floor_top_y(z1)
            pitch = math.atan2(y1 - y0, z1 - z0)
            max_bw = min(sample_hull_section_at_z(z0)[4], sample_hull_section_at_z(z1)[4]) * 0.76
            slat_w = max(0.068, (sample_hull_section_at_z(0.0)[4] * 1.48) / 8.0)
            cx = fx_frac * max(0.05, max_bw - slat_w * 0.5)
            mat_p = Matrix.Translation(t2b(cx, ym, zm)) @ Euler((pitch, 0.0, 0.0)).to_matrix().to_4x4()
            _add_beveled_box(bm, uv, (slat_w, (z1 - z0) + 0.008, 0.028), mat_p, mat_index=2, bevel_w=0.004, uv_scale=0.95)

    def _inner_hw_at(z_q, y_q):
        # Sample hull curve and find inner width at height y_q
        best_x = 0.25
        for k in range(1, 28):
            f = k / 27.0
            hx, hy = hull_profile_point(z_q, f, 1.0)
            if hy >= y_q:
                best_x = hx
                break
            best_x = hx
        return max(0.18, best_x - WALL_T - 0.032)

    # 3 chamfered plank thwarts + 6 curved oak hanging knees (exact inner hull fit!)
    thwarts = [
        (-1.66, 0.28, 0.42),   # Aft bench
        (-0.12, 0.26, 0.44),   # Rower thwart — exact BoatEntity.tsx (0, 0.26, -0.12)!
        ( 1.18, 0.30, 0.38),   # Fore thwart
    ]
    for tz, ty, td in thwarts:
        pw_list = []
        for dz_off in (-td * 0.26, td * 0.26):
            zp = tz + dz_off
            z_edge_narrow = zp + (td * 0.23 if dz_off > 0 else -td * 0.23)
            hw_p = min(_inner_hw_at(zp, ty - 0.025), _inner_hw_at(z_edge_narrow, ty - 0.025))
            pw_list.append(hw_p)
            _add_beveled_box(
                bm, uv, (hw_p * 2.0, td * 0.46, 0.056),
                Matrix.Translation(t2b(0.0, ty, zp)),
                mat_index=2, bevel_w=0.008, uv_scale=0.9,
            )
        tw = min(pw_list) * 2.0
        # Curved hanging knees bolting thwart ends to hull interior
        for side in (1.0, -1.0):
            hx_in = side * (tw * 0.44)
            kx_out, ky_top = hull_profile_point(tz, 0.88, side)
            knee_pts = [
                t2b(hx_in - side * 0.14, ty - 0.02, tz),
                t2b(hx_in, ty - 0.01, tz),
                t2b(kx_out * 0.90, ty + 0.08, tz),
                t2b(kx_out * 0.89, ky_top - 0.02, tz),
            ]
            _add_tube(bm, uv, _catmull_rom_pts(knee_pts, 8), [0.028] * 8, n_seg=6, oval_b=1.35, mat_index=1, smooth=False)

    def hull_ao_bias(co, nrm):
        t_y = -co.y  # Three.js Z
        t_h = co.z   # Three.js Y
        ao = 1.0
        if t_h < 0.05:
            ao *= 0.80 + 0.20 * max(0.0, (t_h + 0.25) / 0.30)
        if abs(co.x) < 0.85 and t_h < 0.30:
            ao *= 0.90
        if nrm.z < -0.35:
            ao *= 0.88
        return ao

    return _finalize_obj(
        "Boat_ClinkerHull", bm,
        [mats["hull_oak"], mats["hull_dark"], mats["plank_deck"], mats["forged_iron"]],
        ao_bias_fn=hull_ao_bias,
        recalc_normals=False,  # explicit outward normals already clean on strakes & boxes!
    )


# =============================================================================
# 2. SCULPTED PROPS: ROPE COIL, LASHINGS, CRATE, BUCKET, BUCKLE SHIELD
# =============================================================================
def build_boat_props(mats):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    # 0: hemp_rope, 1: crate_oak, 2: forged_iron, 3: shield_wood, 4: plank_deck, 5: aged_brass, 6: dark_leather

    # A. Coiled wet hemp rope on forward floorboards at (0.14, floor, 1.42) — strictly inside hull strakes!
    rc_x, rc_y, rc_z = 0.14, floor_top_y(1.42) + 0.040, 1.42
    coil_pts = []
    turns = 3.4
    n_c = 76
    for i in range(n_c):
        u = i / (n_c - 1)
        ang = u * turns * 2.0 * math.pi
        layer = int(u * 2.1)
        r = 0.075 + 0.105 * ((u * 2.1) % 1.0)
        if layer >= 1:
            r = 0.165 - 0.075 * (u - 0.48) / 0.52
        px = rc_x + math.cos(ang) * r
        pz = rc_z + math.sin(ang) * r
        py = max(rc_y, floor_top_y(pz) + 0.042) + layer * 0.042 + math.sin(ang * 2.0) * 0.004
        coil_pts.append(t2b(px, py, pz))
    # Trailing rope end draping strictly INSIDE forward hull along floorboards to stem knee
    tail_end = coil_pts[-1]
    coil_pts.extend(_catmull_rom_pts([
        tail_end,
        t2b(0.08, floor_top_y(1.66) + 0.055, 1.66),
        t2b(0.04, floor_top_y(1.90) + 0.085, 1.90),
        t2b(0.01, 0.44, 2.22),
    ], 12)[1:])
    _add_tube(bm, uv, coil_pts, [0.025] * len(coil_pts), n_seg=7, mat_index=0, uv_v_scale=7.5, smooth=True)

    # Gunwale hemp lashing loops (placed cleanly clear of shield face)
    for (side, z_l) in ((1.0, 1.08), (-1.0, -1.24), (1.0, -1.36)):
        gx, gy = hull_profile_point(z_l, 1.0, side)
        for w_i in range(3):
            zo = z_l + (w_i - 1) * 0.045
            loop_pts = [
                t2b(gx - side * 0.068, gy - 0.03, zo),
                t2b(gx - side * 0.065, gy + 0.072, zo),
                t2b(gx + side * 0.076, gy + 0.070, zo),
                t2b(gx + side * 0.084, gy - 0.04, zo),
                t2b(gx - side * 0.02, gy - 0.06, zo),
            ]
            _add_tube(bm, uv, _catmull_rom_pts(loop_pts, 12), [0.014] * 12, n_seg=6, mat_index=0, uv_v_scale=2.2)

    # Draped mooring line coiled along stern-port gunwale inside curve
    moor_pts = _catmull_rom_pts([
        t2b(0.95, 0.56, -0.78),
        t2b(0.92, 0.34, -0.96),
        t2b(0.84, 0.44, -1.18),
        t2b(0.76, 0.58, -1.42),
    ], 14)
    _add_tube(bm, uv, moor_pts, [0.015] * 14, n_seg=6, mat_index=0, uv_v_scale=2.8)

    # B. Slatted oak provision cargo crate with iron corner brackets at (-0.34, 0.10, -0.92)
    crate_h = 0.40
    crate_y_floor = floor_top_y(-0.92)
    crate_m = Matrix.Translation(t2b(-0.34, crate_y_floor + crate_h * 0.5, -0.92)) @ Euler((0.0, 0.0, -0.14)).to_matrix().to_4x4()
    cw, cd, ch = 0.46, 0.52, crate_h
    # Core inner dark recessed panel block
    _add_beveled_box(bm, uv, (cw - 0.05, cd - 0.05, ch - 0.04), crate_m, mat_index=4, bevel_w=0.005, uv_scale=1.2)
    # 4 sturdy vertical corner posts
    for sx in (-1, 1):
        for sy in (-1, 1):
            pm = crate_m @ Matrix.Translation((sx * (cw * 0.5 - 0.032), sy * (cd * 0.5 - 0.032), 0.0))
            _add_beveled_box(bm, uv, (0.064, 0.064, ch), pm, mat_index=1, bevel_w=0.006)
    # Horizontal side slats (front/back & left/right)
    for sz in (-0.125, 0.0, 0.125):
        for sx in (-1, 1):
            sm = crate_m @ Matrix.Translation((sx * (cw * 0.5 - 0.016), 0.0, sz))
            _add_beveled_box(bm, uv, (0.030, cd, 0.105), sm, mat_index=1, bevel_w=0.005)
        for sy in (-1, 1):
            sm = crate_m @ Matrix.Translation((0.0, sy * (cd * 0.5 - 0.016), sz))
            _add_beveled_box(bm, uv, (cw, 0.030, 0.105), sm, mat_index=1, bevel_w=0.005)
    # Slatted lid + 2 top battens
    for lx in (-0.15, 0.0, 0.15):
        lm = crate_m @ Matrix.Translation((lx, 0.0, ch * 0.5 + 0.014))
        _add_beveled_box(bm, uv, (0.142, cd + 0.02, 0.026), lm, mat_index=1, bevel_w=0.004)
    for by in (-0.16, 0.16):
        bm_l = crate_m @ Matrix.Translation((0.0, by, ch * 0.5 + 0.033))
        _add_beveled_box(bm, uv, (cw + 0.018, 0.052, 0.018), bm_l, mat_index=4, bevel_w=0.004)
    # Forged iron corner L-brackets + brass rivets
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-ch * 0.42, ch * 0.42):
                bx_m = crate_m @ Matrix.Translation((sx * (cw * 0.5 + 0.003), sy * (cd * 0.5 - 0.048), sz))
                _add_beveled_box(bm, uv, (0.012, 0.095, 0.034), bx_m, mat_index=2, bevel_w=0.002)
                by_m = crate_m @ Matrix.Translation((sx * (cw * 0.5 - 0.048), sy * (cd * 0.5 + 0.003), sz))
                _add_beveled_box(bm, uv, (0.095, 0.012, 0.034), by_m, mat_index=2, bevel_w=0.002)

    # C. Coopered wooden bailing bucket beside starboard fore bench at (0.34, floor, 0.72)
    bkt_x, bkt_z = 0.36, 0.68
    bkt_y0 = floor_top_y(bkt_z) + 0.015
    bkt_c = t2b(bkt_x, bkt_y0, bkt_z)
    n_st = 12
    bh = 0.27
    rb, rt = 0.115, 0.148
    for k in range(n_st):
        ang = (k / n_st) * 2.0 * math.pi
        rm = 0.5 * (rb + rt)
        tilt = math.atan2(rt - rb, bh)
        st_m = (
            Matrix.Translation(bkt_c + Vector((math.cos(ang) * rm, math.sin(ang) * rm, bh * 0.5)))
            @ Euler((0.0, 0.0, ang)).to_matrix().to_4x4()
            @ Euler((0.0, tilt, 0.0)).to_matrix().to_4x4()
        )
        _add_beveled_box(bm, uv, (0.018, 0.068, bh), st_m, mat_index=4, bevel_w=0.003)
    # Recessed bucket base disc
    ret_db = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=12, radius1=rb - 0.008, radius2=rb - 0.008, depth=0.022,
        matrix=Matrix.Translation(bkt_c + Vector((0, 0, 0.024))),
    )
    for v in ret_db["verts"]:
        for f in v.link_faces:
            f.material_index = 4
            f.smooth = False
    # 2 forged iron bucket hoops
    for h_f in (0.24, 0.78):
        hr = rb + (rt - rb) * h_f + 0.010
        h_pts = [bkt_c + Vector((math.cos(k / 16.0 * 2.0 * math.pi) * hr, math.sin(k / 16.0 * 2.0 * math.pi) * hr, bh * h_f)) for k in range(17)]
        _add_tube(bm, uv, h_pts, [0.008] * 17, n_seg=6, oval_b=2.1, mat_index=2, cap_start=False, cap_end=False)
    # Bucket rope bail handle draped over rim
    bail_pts = _catmull_rom_pts([
        bkt_c + Vector((-rt, 0.0, bh - 0.01)),
        bkt_c + Vector((-rt * 0.75, 0.08, bh + 0.14)),
        bkt_c + Vector((0.0, 0.11, bh + 0.18)),
        bkt_c + Vector((rt * 0.75, 0.08, bh + 0.14)),
        bkt_c + Vector((rt, 0.0, bh - 0.01)),
    ], 14)
    _add_tube(bm, uv, bail_pts, [0.010] * 14, n_seg=6, mat_index=0, uv_v_scale=2.5)

    # D. Lashed round Breton buckler shield hanging on exterior port gunwale at (1.02, 0.38, -0.78)
    sh_c = t2b(1.065, 0.37, -0.78)
    # Local shield frame: face normal points outward along +X (port), tilted matching hull flare
    sh_m = (
        Matrix.Translation(sh_c)
        @ Euler((0.0, math.radians(-14.0), 0.0)).to_matrix().to_4x4()
    )
    sh_r = 0.355
    # 7 beveled vertical plank boards trimmed cleanly to circular radius
    n_boards = 7
    bw_s = (sh_r * 2.0) / n_boards
    for bi in range(n_boards):
        yc = -sh_r + (bi + 0.5) * bw_s
        half_len = math.sqrt(max(0.01, sh_r * sh_r - yc * yc)) * 1.98
        bm_p = sh_m @ Matrix.Translation((0.0, yc, 0.0))
        _add_beveled_box(bm, uv, (0.044, bw_s - 0.004, half_len), bm_p, mat_index=3, bevel_w=0.005, uv_scale=1.6)
    # Concentric riveted forged-iron shield rim
    rim_pts = [sh_m @ Vector((0.006, math.cos(k / 24.0 * 2.0 * math.pi) * sh_r, math.sin(k / 24.0 * 2.0 * math.pi) * sh_r)) for k in range(25)]
    _add_tube(bm, uv, rim_pts, [0.025] * 25, n_seg=8, oval_b=1.35, mat_index=2, cap_start=False, cap_end=False, uv_v_scale=4.0)
    # 16 round-head iron rivets around shield rim
    for ri in range(16):
        ang = (ri / 16.0) * 2.0 * math.pi
        rv_p = sh_m @ Vector((0.032, math.cos(ang) * (sh_r - 0.015), math.sin(ang) * (sh_r - 0.015)))
        ret_rv = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.011, matrix=Matrix.Translation(rv_p))
        for v in ret_rv["verts"]:
            for f in v.link_faces:
                f.material_index = 5
                f.smooth = True
    # Forged-iron cross straps spanning the face
    _add_beveled_box(bm, uv, (0.018, sh_r * 1.92, 0.048), sh_m @ Matrix.Translation((0.026, 0.0, 0.0)), mat_index=2, bevel_w=0.003)
    _add_beveled_box(bm, uv, (0.018, 0.048, sh_r * 1.92), sh_m @ Matrix.Translation((0.026, 0.0, 0.0)), mat_index=2, bevel_w=0.003)
    # Hammered domed central shield boss + flanged ring with rivets
    boss_m = sh_m @ Matrix.Translation((0.034, 0.0, 0.0)) @ Euler((0.0, math.pi * 0.5, 0.0)).to_matrix().to_4x4()
    ret_fl = bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=0.115, radius2=0.115, depth=0.014, matrix=boss_m)
    for v in ret_fl["verts"]:
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True
    ret_bs = bmesh.ops.create_uvsphere(
        bm, u_segments=14, v_segments=8, radius=0.088,
        matrix=sh_m @ Matrix.Translation((0.032, 0.0, 0.0)) @ Matrix.Diagonal((0.72, 1.0, 1.0, 1.0)),
    )
    for v in ret_bs["verts"]:
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True
    for ri in range(6):
        ang = (ri / 6.0) * 2.0 * math.pi + 0.2
        rv_p = sh_m @ Vector((0.042, math.cos(ang) * 0.102, math.sin(ang) * 0.102))
        ret_rv = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.009, matrix=Matrix.Translation(rv_p))
        for v in ret_rv["verts"]:
            for f in v.link_faces:
                f.material_index = 5
                f.smooth = True
    # Leather backing straps & braided lashing cord tying shield to gunwale!
    for dy_s in (-0.11, 0.11):
        lash_pts = _catmull_rom_pts([
            sh_m @ Vector((0.018, dy_s, sh_r - 0.04)),
            t2b(0.99, 0.57, -0.78 - dy_s),
            t2b(0.92, 0.54, -0.78 - dy_s),
            t2b(0.95, 0.44, -0.78 - dy_s),
        ], 10)
        _add_tube(bm, uv, lash_pts, [0.011] * 10, n_seg=6, mat_index=0, uv_v_scale=1.8)

    return _finalize_obj(
        "Boat_DeckProps", bm,
        [mats["hemp_rope"], mats["crate_oak"], mats["forged_iron"], mats["shield_wood"], mats["plank_deck"], mats["aged_brass"], mats["dark_leather"]],
        recalc_normals=True,
    )


# =============================================================================
# 3. WROUGHT-IRON & AGED-BRASS CAGED LANTERNS (WITH NAMED GLASS MESHES!)
# =============================================================================
def _build_cage_lantern(name, glass_name, center_b, bracket_pts, scale, mat_iron, mat_brass, mat_glass):
    bm_frame = bmesh.new()
    uv_f = bm_frame.loops.layers.uv.new("UVMap")
    # 0: iron, 1: brass

    # Supporting forged-iron bracket / stanchion curving from prow or stern transom
    _add_tube(bm_frame, uv_f, _catmull_rom_pts(bracket_pts, 12), [0.018 * scale] * 12, n_seg=7, mat_index=0, uv_v_scale=2.0)

    # Top suspension ring
    r_ring = 0.026 * scale
    ring_c = center_b + Vector((0, 0, 0.175 * scale))
    ring_pts = [ring_c + Vector((math.cos(k / 12.0 * 2.0 * math.pi) * r_ring, 0.0, math.sin(k / 12.0 * 2.0 * math.pi) * r_ring)) for k in range(13)]
    _add_tube(bm_frame, uv_f, ring_pts, [0.007 * scale] * 13, n_seg=6, mat_index=0, cap_start=False, cap_end=False)

    # Chimney vent & hexagonal fluted roof hood
    ret_ch = bmesh.ops.create_cone(
        bm_frame, cap_ends=True, segments=6, radius1=0.044 * scale, radius2=0.032 * scale, depth=0.048 * scale,
        matrix=Matrix.Translation(center_b + Vector((0, 0, 0.145 * scale))),
    )
    for v in ret_ch["verts"]:
        for f in v.link_faces:
            f.material_index = 0
    ret_hd = bmesh.ops.create_cone(
        bm_frame, cap_ends=True, segments=6, radius1=0.128 * scale, radius2=0.046 * scale, depth=0.088 * scale,
        matrix=Matrix.Translation(center_b + Vector((0, 0, 0.088 * scale))),
    )
    for v in ret_hd["verts"]:
        for f in v.link_faces:
            f.material_index = 0
    # Brass collar band below hood
    ret_cb = bmesh.ops.create_cone(
        bm_frame, cap_ends=True, segments=6, radius1=0.106 * scale, radius2=0.112 * scale, depth=0.022 * scale,
        matrix=Matrix.Translation(center_b + Vector((0, 0, 0.042 * scale))),
    )
    for v in ret_cb["verts"]:
        for f in v.link_faces:
            f.material_index = 1

    # 6 wrought-iron protective cage ribs + central waist band
    for k in range(6):
        ang = (k / 6.0) * 2.0 * math.pi + math.pi / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        rib_pts = [
            center_b + Vector((ca * 0.098 * scale, sa * 0.098 * scale, 0.042 * scale)),
            center_b + Vector((ca * 0.102 * scale, sa * 0.102 * scale, -0.040 * scale)),
            center_b + Vector((ca * 0.088 * scale, sa * 0.088 * scale, -0.118 * scale)),
        ]
        _add_tube(bm_frame, uv_f, rib_pts, [0.008 * scale] * 3, n_seg=6, mat_index=0)
    waist_pts = [center_b + Vector((math.cos(k / 12.0 * 2.0 * math.pi) * 0.099 * scale, math.sin(k / 12.0 * 2.0 * math.pi) * 0.099 * scale, -0.038 * scale)) for k in range(13)]
    _add_tube(bm_frame, uv_f, waist_pts, [0.007 * scale] * 13, n_seg=5, mat_index=0, cap_start=False, cap_end=False)

    # Aged-brass reservoir base + stepped bottom finial
    ret_bs = bmesh.ops.create_cone(
        bm_frame, cap_ends=True, segments=6, radius1=0.082 * scale, radius2=0.098 * scale, depth=0.052 * scale,
        matrix=Matrix.Translation(center_b + Vector((0, 0, -0.138 * scale))),
    )
    for v in ret_bs["verts"]:
        for f in v.link_faces:
            f.material_index = 1
    ret_fn = bmesh.ops.create_cone(
        bm_frame, cap_ends=True, segments=6, radius1=0.012 * scale, radius2=0.044 * scale, depth=0.045 * scale,
        matrix=Matrix.Translation(center_b + Vector((0, 0, -0.180 * scale))),
    )
    for v in ret_fn["verts"]:
        for f in v.link_faces:
            f.material_index = 1

    frame_obj = _finalize_obj(name, bm_frame, [mat_iron, mat_brass], recalc_normals=True)

    # Named glass mesh (`BowLanternGlass` / `SternLanternGlass`) for runtime flicker in BoatEntity.tsx!
    bm_gl = bmesh.new()
    ret_gl = bmesh.ops.create_cone(
        bm_gl, cap_ends=True, segments=6, radius1=0.072 * scale, radius2=0.085 * scale, depth=0.160 * scale,
        matrix=Matrix.Translation(center_b + Vector((0, 0, -0.038 * scale))),
    )
    for v in ret_gl["verts"]:
        for f in v.link_faces:
            f.material_index = 0
            f.smooth = False
    glass_obj = _finalize_obj(glass_name, bm_gl, [mat_glass], recalc_normals=True)
    # Remove vertex color AO on glass so emissive stays crisp and clean
    if "Color" in glass_obj.data.color_attributes:
        glass_obj.data.color_attributes.remove(glass_obj.data.color_attributes["Color"])
    return frame_obj, glass_obj


# =============================================================================
# 4. BUILD, EXPORT, VERIFY & 2-ANGLE CYCLES PREVIEW
# =============================================================================
def build_and_export(render_preview=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    tex_map = generate_boat_textures()
    mats = build_boat_materials(tex_map)

    hull_obj = build_clinker_hull(mats)
    props_obj = build_boat_props(mats)

    # Bow lantern exact BoatEntity.tsx anchor: (0, 1.15, 2.18) hanging from stem-post peak!
    bow_frame, bow_glass = _build_cage_lantern(
        "BowLanternFrame", "BowLanternGlass",
        t2b(0.0, 1.15, 2.18),
        [t2b(0.0, 1.24, 2.38), t2b(0.0, 1.38, 2.34), t2b(0.0, 1.37, 2.22), t2b(0.0, 1.32, 2.18)],
        scale=1.0, mat_iron=mats["forged_iron"], mat_brass=mats["aged_brass"], mat_glass=mats["bow_glass"],
    )

    # Stern lantern exact BoatEntity.tsx anchor: (-0.56, 0.78, -2.14)
    stern_frame, stern_glass = _build_cage_lantern(
        "SternLanternFrame", "SternLanternGlass",
        t2b(-0.56, 0.78, -2.22),
        [t2b(-0.56, 0.56, -2.14), t2b(-0.56, 0.94, -2.14), t2b(-0.56, 1.00, -2.20), t2b(-0.56, 0.93, -2.22)],
        scale=0.78, mat_iron=mats["forged_iron"], mat_brass=mats["aged_brass"], mat_glass=mats["stern_glass"],
    )

    # Verify tri count before export
    total_tris = 0
    for obj in (hull_obj, props_obj, bow_frame, bow_glass, stern_frame, stern_glass):
        total_tris += sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)

    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=EXPORT_WEBP_QUALITY,
        export_colors=True,
        export_attributes=True,
    )

    # Automated glTF Binary Verification
    size_mb = os.path.getsize(OUT_GLB) / (1024.0 * 1024.0)
    with open(OUT_GLB, "rb") as f:
        magic, version, _ = struct.unpack("<4sII", f.read(12))
        assert magic == b"glTF" and version == 2
        jlen, _ = struct.unpack("<II", f.read(8))
        g = json.loads(f.read(jlen).decode("utf-8"))

    node_names = sorted(n.get("name", "") for n in g.get("nodes", []))
    img_mimes = sorted(set(im.get("mimeType", "") for im in g.get("images", [])))
    min_pt = [999.0, 999.0, 999.0]
    max_pt = [-999.0, -999.0, -999.0]
    for m in g.get("meshes", []):
        for prim in m.get("primitives", []):
            pi = prim.get("attributes", {}).get("POSITION")
            if pi is not None and "min" in g["accessors"][pi]:
                acc = g["accessors"][pi]
                for ax in range(3):
                    min_pt[ax] = min(min_pt[ax], acc["min"][ax])
                    max_pt[ax] = max(max_pt[ax], acc["max"][ax])

    rep = {
        "file": os.path.basename(OUT_GLB),
        "size_mb": round(size_mb, 2),
        "tris": total_tris,
        "meshes": len(g.get("meshes", [])),
        "images": len(g.get("images", [])),
        "image_mimes": img_mimes,
        "nodes": node_names,
        "has_bow_glass": "BowLanternGlass" in node_names,
        "has_stern_glass": "SternLanternGlass" in node_names,
        "bbox_min": [round(v, 3) for v in min_pt],
        "bbox_max": [round(v, 3) for v in max_pt],
    }
    print(f"[VERIFY] prop_breton_boat: {json.dumps(rep)}")

    if render_preview:
        render_boat_preview()


def render_boat_preview():
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 28
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.render.resolution_x = 720
    scene.render.resolution_y = 540
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("BoatPreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.14, 0.18, 0.21, 1.0)
        bg.inputs["Strength"].default_value = 0.9

    def add_light(name, loc_t, energy, color, size=3.0):
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.size = size
        lobj = bpy.data.objects.new(name, ldata)
        bpy.context.collection.objects.link(lobj)
        loc = t2b(*loc_t)
        lobj.location = loc
        lobj.rotation_euler = (t2b(0, 0.35, 0) - loc).to_track_quat("-Z", "Y").to_euler()

    add_light("KeySun", (4.8, 5.2, 4.0), 420.0, (0.94, 0.93, 0.88), 3.2)
    add_light("FillSky", (-5.0, 4.0, -2.5), 210.0, (0.68, 0.80, 0.92), 3.6)
    add_light("WarmRim", (0.5, 2.5, -5.2), 180.0, (1.0, 0.82, 0.56), 2.5)

    cam_data = bpy.data.cameras.new("BoatCam")
    cam_obj = bpy.data.objects.new("BoatCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    shots = [
        ("bow34",   (3.6, 2.1, 4.3),  (0.0, 0.32, 0.1),  34.0),
        ("stern34", (3.5, 2.3, -4.4), (0.0, 0.28, -0.2), 34.0),
    ]
    paths = []
    for tag, loc_t, tgt_t, lens in shots:
        cam_data.lens = lens
        loc = t2b(*loc_t)
        tgt = t2b(*tgt_t)
        cam_obj.location = loc
        cam_obj.rotation_euler = (tgt - loc).to_track_quat("-Z", "Y").to_euler()
        p = os.path.join(PREVIEW_DIR, f"boat_{tag}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths.append(p)

    sheet = Image.new("RGB", (720 * 2, 540), (24, 30, 34))
    for i, p in enumerate(paths):
        sheet.paste(Image.open(p).resize((720, 540)), (i * 720, 0))
    sheet.save(PREVIEW_OUT, format="PNG")
    print(f"[PREVIEW] Saved 2-angle boat preview -> {PREVIEW_OUT}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--render-preview", action="store_true")
    args = parser.parse_args(argv)
    build_and_export(render_preview=args.render_preview)


if __name__ == "__main__":
    main()
