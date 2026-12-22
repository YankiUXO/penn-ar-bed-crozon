#!/usr/bin/env python3
"""
PENN-AR-BED : LE VOILE D'YS — V12 Blender 4.0 Character Pipeline: Frère Ronan
==============================================================================
Builds `public/models/npc_hermit_brasparts.glb` — *Frère Ronan*, austere Breton
hilltop hermit monk of Mont Saint-Michel de Brasparts — sharing the exact V9/V10
24 deform bones (+ 3 sockets) and `fwd = -1.0` convention (`-Y` in Blender =>
faces `+Z` in glTF/Three.js):

  - Dedicated weathered ascetic portrait `face_ronan` (no eyepatch, lined brow,
    compassionate austere eyes, silver beard fade, canonical FACE_UV_GUIDE layout,
    `face_ronan_roughness` clamped strictly >= 188) generated into
    `/tmp/pab_hermit_pbr_opt/`.
  - Reuses `/tmp/pab_char_pbr_textures/` stems: `traveler_cloak_wool`,
    `marsh_peat_linen`, `weathered_wood`, `forged_iron`, `celtic_bronze_ornate`,
    `yann_silver_beard`, `grizzled_skin_beard`.
  - Sculpted monastic tonsure fringe & flowing silver beard, rough brown-slate
    wool habit & darker scapular, lowered draped hood/cowl around shoulders,
    knotted triple-coil hemp cincture belt with Franciscan prayer knots and
    hanging brass rosary & ringed Breton Celtic cross, vertical weathered pilgrim
    staff with crooked Celtic-cross finial on `WeaponSocket`, and warm brass &
    iron storm lantern (emissive amber glass `#f5bc62`) on `LanternSocket`.
  - 3 smooth cyclic Bezier NLA clips (exact names):
      * `Idle`       (4.0s — calm vigil breathing, breeze sway & gentle lantern sway)
      * `Talk`       (3.6s — measured monastic hand gestures & nods)
      * `BellPrayer` (4.2s — reverent heart-to-sky prayer & benediction pose)

Usage:
  blender -b --python scripts/blender_build_hermit.py -- [--render-preview]
"""

import os
import sys
import math
import json
import struct
import argparse

sys.dont_write_bytecode = True
for _p in ("/usr/lib/python3/dist-packages", os.path.dirname(os.path.abspath(__file__))):
    if _p not in sys.path and os.path.isdir(_p):
        sys.path.insert(0, _p)

import numpy as np
from PIL import Image, ImageDraw

import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "models")
OUT_GLB = os.path.join(OUT_DIR, "npc_hermit_brasparts.glb")
TEX_SRC_DIR = "/tmp/pab_char_pbr_textures"
TEX_OPT_DIR = "/tmp/pab_hermit_pbr_opt"
PREVIEW_DIR = "/tmp/pab_hermit_previews"
PREVIEW_OUT = "/tmp/pab_hermit_preview.png"

ALBEDO_SIZE = 1024
NORMAL_SIZE = 1024
ORM_SIZE = 512
EXPORT_WEBP_QUALITY = 80

USED_STEMS = {
    "traveler_cloak_wool",
    "marsh_peat_linen",
    "weathered_wood",
    "forged_iron",
    "celtic_bronze_ornate",
    "yann_silver_beard",
    "grizzled_skin_beard",
}

DEFORM_BONES = [
    "Root", "Hips", "Spine", "Spine1", "Chest", "Neck", "Head",
    "Shoulder_L", "UpperArm_L", "ForeArm_L", "Hand_L",
    "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R",
    "Thigh_L", "Shin_L", "Foot_L",
    "Thigh_R", "Shin_R", "Foot_R",
    "CloakTop", "CloakMid", "CloakHem",
]

SOCKET_BONES = [
    "LanternSocket",
    "WeaponSocket",
    "BackWeaponSocket",
]

EXPECTED_CLIPS = ["Idle", "Talk", "BellPrayer"]

# Canonical FACE_UV_GUIDE landmarks matching generate_char_textures.py & blender_build_villagers.py
FACE_EYE_U_CENTER_RIGHT = 0.375
FACE_EYE_U_CENTER_LEFT = 0.625
FACE_EYE_V = 0.568
FACE_EYE_XR_UNSCALED = 0.0306
FACE_Z_EYE_UNSCALED = 1.752
FACE_W_WORLD_UNSCALED = FACE_EYE_XR_UNSCALED * 2.0 / (FACE_EYE_U_CENTER_LEFT - FACE_EYE_U_CENTER_RIGHT)
FACE_H_WORLD_UNSCALED = 0.256

HERMIT_SPEC = {
    "id": "npc_hermit_brasparts",
    "height": 1.77,
    "fwd": -1.0,
    "shoulder_w": 0.98,
    "chest_w": 0.98,
    "chest_d": 0.98,
    "waist_w": 0.95,
    "hip_w": 1.00,
    "limb_r": 0.94,
    "head_scale": 1.02,
}


def srgb_hex_to_linear(hex_str):
    h = hex_str.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        lin = c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        out.append(lin)
    return tuple(out)


# =============================================================================
# TEXTURE STAGING + DEDICATED `face_ronan` PORTRAIT (CLAMP ROUGHNESS >= 188)
# =============================================================================
def generate_face_ronan():
    """Generates weathered ascetic Breton monk portrait `face_ronan` into TEX_OPT_DIR
    using the exact canonical FACE_UV_GUIDE coordinates from generate_char_textures.py."""
    import generate_char_textures as gct

    old_out = gct.OUT_DIR
    try:
        gct.OUT_DIR = TEX_OPT_DIR
        gct._gen_bd_face_portrait(
            "face_ronan",
            seed=13707,
            shadow_hex="#554033",
            mid_hex="#8f725c",
            hi_hex="#ad9078",
            ruddy_hex="#7f5242",
            sclera_hex="#68645c",
            iris_hex="#5a6a66",       # austere calm Atlantic slate-grey eyes
            iris_rim_hex="#232b29",
            brow_dark_hex="#64696c",  # silver-slate elder brows
            brow_hi_hex="#c3c7c8",
            lip_upper_hex="#63453c",
            lip_lower_hex="#7e5a4e",
            ink_hex="#1e1714",
            age_lines=0.88,
            brow_thickness=1.20,
            brow_tilt=-0.12,          # compassionate austere angle
            hood_shadow=0.0,          # hood is lowered — keep forehead clean!
            stubble_strength=0.90,    # silver ascetic beard base
            beard_fade_hex="#63696e",
            beard_hi_hex="#c2c6c7",
            temple_fade_hex="#727476",
            temple_fade_strength=0.18,
            mustache_strength=0.94,
            scars=None,               # NO eyepatch, NO battle scars
            gentle_smile=False,
            cheek_hollow=0.40,
            hatch_alpha=0.14,
        )
    finally:
        gct.OUT_DIR = old_out

    # Resize/optimize roughness and strictly clamp >= 188 (matte weathered skin)
    paths = {}
    for suffix, size, mode in (
        ("albedo", ALBEDO_SIZE, "RGB"),
        ("normal", NORMAL_SIZE, "RGB"),
        ("roughness", ORM_SIZE, "L"),
    ):
        stem = f"face_ronan_{suffix}"
        p = os.path.join(TEX_OPT_DIR, f"{stem}.png")
        img = Image.open(p).convert(mode)
        if img.size != (size, size):
            img = img.resize((size, size), Image.Resampling.LANCZOS)
        if suffix == "roughness":
            arr = np.maximum(np.asarray(img, dtype=np.uint8), 188)
            assert int(arr.min()) >= 188, f"face_ronan_roughness min={arr.min()} < 188!"
            img = Image.fromarray(arr, mode="L")
        img.save(p, format="PNG", optimize=True)
        paths[stem] = p
    return paths


def prepare_hermit_textures():
    os.makedirs(TEX_OPT_DIR, exist_ok=True)
    if not os.path.isdir(TEX_SRC_DIR):
        raise FileNotFoundError(
            f"Missing shared character textures directory: {TEX_SRC_DIR}. "
            "Run `python3 scripts/generate_char_textures.py` first."
        )
    tex_map = {}
    for fname in sorted(os.listdir(TEX_SRC_DIR)):
        if not fname.lower().endswith(".png") or fname.startswith("_"):
            continue
        stem = fname[:-4]
        src = os.path.join(TEX_SRC_DIR, fname)
        if stem.endswith("_albedo"):
            prefix, size, mode = stem[:-7], ALBEDO_SIZE, "RGB"
        elif stem.endswith("_normal"):
            prefix, size, mode = stem[:-7], NORMAL_SIZE, "RGB"
        elif stem.endswith("_roughness"):
            prefix, size, mode = stem[:-10], ORM_SIZE, "L"
        elif stem.endswith("_metallic"):
            prefix, size, mode = stem[:-9], ORM_SIZE, "L"
        else:
            continue
        if prefix not in USED_STEMS:
            continue
        dst = os.path.join(TEX_OPT_DIR, stem + ".png")
        img = Image.open(src).convert(mode)
        if img.size != (size, size):
            img = img.resize((size, size), Image.Resampling.LANCZOS)
        if stem.startswith("face_") and stem.endswith("_roughness"):
            arr = np.maximum(np.asarray(img, dtype=np.uint8), 188)
            img = Image.fromarray(arr, mode="L")
        img.save(dst, format="PNG", optimize=True)
        tex_map[stem] = dst

    missing = sorted(USED_STEMS - {k.rsplit("_", 1)[0] for k in tex_map})
    if missing:
        raise FileNotFoundError(f"Missing required PBR texture stems in {TEX_SRC_DIR}: {missing}")

    tex_map.update(generate_face_ronan())
    return tex_map


# =============================================================================
# MATERIAL HELPERS (EXACT Non-Color LINEAR MAPS + COLOR_0 MULTIPLY + EMISSION)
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
    name, tex_map, prefix=None,
    fallback_color=(0.30, 0.25, 0.20, 1.0),
    tint_color=None, tint_fac=0.0,
    metallic_val=0.0, roughness_val=0.80,
    normal_strength=0.90,
    uv_scale=(1.0, 1.0), uv_offset=(0.0, 0.0),
    double_sided=False, use_vcol_ao=True,
    use_solid_albedo=False, normal_override_prefix=None,
    extension="REPEAT",
    emissive_color=None, emissive_strength=0.0,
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
    uv_node.location = (-840, 0)
    mapping = nodes.new("ShaderNodeMapping")
    mapping.location = (-640, 0)
    mapping.inputs["Location"].default_value = (uv_offset[0], uv_offset[1], 0.0)
    mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    links.new(uv_node.outputs["UV"], mapping.inputs["Vector"])

    albedo_img = None if use_solid_albedo else (_load_image_cached(tex_map.get(f"{prefix}_albedo"), "sRGB") if prefix else None)
    if albedo_img is not None:
        ta = nodes.new("ShaderNodeTexImage")
        ta.image = albedo_img
        ta.extension = extension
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

    r_img = _load_image_cached(tex_map.get(f"{prefix}_roughness"), "Non-Color") if prefix else None
    if r_img is not None and roughness_val < 0.0:
        tr = nodes.new("ShaderNodeTexImage")
        tr.image = r_img
        tr.extension = extension
        tr.location = (-390, -20)
        links.new(mapping.outputs["Vector"], tr.inputs["Vector"])
        links.new(tr.outputs["Color"], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = max(0.05, roughness_val)

    m_img = _load_image_cached(tex_map.get(f"{prefix}_metallic"), "Non-Color") if prefix else None
    if m_img is not None and metallic_val < 0.0:
        tm = nodes.new("ShaderNodeTexImage")
        tm.image = m_img
        tm.extension = extension
        tm.location = (-390, -270)
        links.new(mapping.outputs["Vector"], tm.inputs["Vector"])
        links.new(tm.outputs["Color"], bsdf.inputs["Metallic"])
    else:
        bsdf.inputs["Metallic"].default_value = max(0.0, metallic_val)

    npref = normal_override_prefix or prefix
    n_img = _load_image_cached(tex_map.get(f"{npref}_normal"), "Non-Color") if npref else None
    if n_img is not None:
        tn = nodes.new("ShaderNodeTexImage")
        tn.image = n_img
        tn.extension = extension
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


def build_hermit_materials(tex_map):
    amber_lin = srgb_hex_to_linear("#f5bc62")
    skin_lin = srgb_hex_to_linear("#8f725c")
    return {
        "face": make_pbr_mat(
            "Mat_RonanFace", tex_map, "face_ronan",
            roughness_val=-1.0, normal_strength=0.72, extension="EXTEND",
        ),
        "skin": make_pbr_mat(
            "Mat_RonanSkin", tex_map, "grizzled_skin_beard",
            fallback_color=(*skin_lin, 1.0), use_solid_albedo=True,
            roughness_val=0.83, normal_strength=0.22, uv_scale=(1.4, 1.4),
        ),
        "silver_hair": make_pbr_mat(
            "Mat_RonanSilverHair", tex_map, "yann_silver_beard",
            tint_color=(0.76, 0.73, 0.69), tint_fac=0.42,
            roughness_val=0.88, normal_strength=0.62, uv_scale=(0.72, 0.72),
            double_sided=True,
        ),
        # Rough weathered brown-slate Breton monastic wool habit (avoid frayed hem & yoke seam)
        "habit_wool": make_pbr_mat(
            "Mat_RonanHabit", tex_map, "traveler_cloak_wool",
            tint_color=(0.76, 0.56, 0.44), tint_fac=0.78,
            roughness_val=0.93, normal_strength=0.66,
            uv_scale=(0.88, 0.44), uv_offset=(0.0, 0.30),
            double_sided=True,
        ),
        # Slightly darker peat-umber monastic scapular hanging front & back
        "scapular_wool": make_pbr_mat(
            "Mat_RonanScapular", tex_map, "traveler_cloak_wool",
            tint_color=(0.36, 0.29, 0.25), tint_fac=0.84,
            roughness_val=0.95, normal_strength=0.70,
            uv_scale=(0.65, 0.44), uv_offset=(0.0, 0.30),
            double_sided=True,
        ),
        # Lowered draped cowl & shoulder mantle (cool charcoal-brown wool contrast)
        "cowl_wool": make_pbr_mat(
            "Mat_RonanCowl", tex_map, "traveler_cloak_wool",
            tint_color=(0.50, 0.41, 0.35), tint_fac=0.80,
            roughness_val=0.94, normal_strength=0.68,
            uv_scale=(0.78, 0.42), uv_offset=(0.0, 0.30),
            double_sided=True,
        ),
        # Coarse unbleached oatmeal monastic linen (inner sleeve cuff peeking beneath bell sleeve)
        "inner_linen": make_pbr_mat(
            "Mat_RonanLinen", tex_map, "marsh_peat_linen",
            fallback_color=(0.24, 0.205, 0.155, 1.0), use_solid_albedo=True,
            roughness_val=0.92, normal_strength=0.94,
            uv_scale=(1.8, 0.55), uv_offset=(0.0, 0.42),
        ),
        # Rustic aged knotted hemp cincture rope belt & Franciscan prayer knots
        "hemp_rope": make_pbr_mat(
            "Mat_RonanHempRope", tex_map, "marsh_peat_linen",
            fallback_color=(0.22, 0.175, 0.115, 1.0), use_solid_albedo=True,
            roughness_val=0.94, normal_strength=1.02,
            uv_scale=(2.4, 0.55), uv_offset=(0.0, 0.25),
            normal_override_prefix="weathered_wood",
        ),
        # Worn dark espresso leather boots & grip wraps
        "boots_leather": make_pbr_mat(
            "Mat_RonanLeather", tex_map, "weathered_wood",
            fallback_color=(0.088, 0.062, 0.044, 1.0), use_solid_albedo=True,
            roughness_val=0.68, normal_strength=0.62,
            uv_scale=(1.6, 1.6),
        ),
        # Weathered ash pilgrim staff
        "staff_wood": make_pbr_mat(
            "Mat_RonanStaffWood", tex_map, "weathered_wood",
            tint_color=(0.66, 0.56, 0.46), tint_fac=0.55,
            roughness_val=0.80, normal_strength=1.08,
            uv_scale=(1.2, 0.80), uv_offset=(0.0, 0.10),
        ),
        "iron": make_pbr_mat(
            "Mat_RonanIron", tex_map, "forged_iron",
            metallic_val=-1.0, roughness_val=-1.0, normal_strength=0.95,
        ),
        # Gleaming antique Breton brass for rosary beads, Celtic cross, lantern rings & staff ferrules
        "brass": make_pbr_mat(
            "Mat_RonanBrass", tex_map, None,
            fallback_color=(0.74, 0.52, 0.20, 1.0),
            metallic_val=0.82, roughness_val=0.33,
            normal_strength=0.45, uv_scale=(2.0, 2.0),
            normal_override_prefix="forged_iron",
        ),
        # Ornate circular Triskell medallion used squarely on Frère Ronan's cowl clasp brooch
        "medallion": make_pbr_mat(
            "Mat_RonanMedallion", tex_map, "celtic_bronze_ornate",
            metallic_val=-1.0, roughness_val=-1.0, normal_strength=1.0, extension="EXTEND",
        ),
        # Warm amber storm-lantern glass (#f5bc62)
        "amber_glass": make_pbr_mat(
            "Mat_RonanAmberGlass", tex_map, None,
            fallback_color=(*amber_lin, 1.0),
            metallic_val=0.0, roughness_val=0.18,
            emissive_color=amber_lin, emissive_strength=3.8,
            use_vcol_ao=False,
        ),
        "hood_void": make_pbr_mat(
            "Mat_RonanHoodVoid", tex_map, None,
            fallback_color=(0.032, 0.028, 0.026, 1.0),
            metallic_val=0.0, roughness_val=0.96,
            use_vcol_ao=False, double_sided=True,
        ),
    }


# =============================================================================
# SKELETON & ARMATURE (EXACT V9/V10 24 DEFORM + 3 SOCKET BONES)
# =============================================================================
def compute_joints(spec):
    s = spec["height"] / 1.86
    fwd = spec["fwd"]  # -1.0 (-Y Blender => +Z glTF)
    rgt = spec["fwd"]  # -1.0 (character Right = -X Blender)
    sw = spec["shoulder_w"]
    j = {
        "s": s, "fwd": fwd, "rgt": rgt,
        "root": Vector((0.0, 0.0, 0.0)),
        "hips": Vector((0.0, 0.0, 0.945 * s)),
        "spine": Vector((0.0, 0.0, 1.070 * s)),
        "spine1": Vector((0.0, -0.005 * fwd * s, 1.225 * s)),
        "chest": Vector((0.0, -0.008 * fwd * s, 1.375 * s)),
        "neck": Vector((0.0, 0.003 * fwd * s, 1.535 * s)),
        "head": Vector((0.0, 0.012 * fwd * s, 1.628 * s)),
        "head_top": Vector((0.0, 0.006 * fwd * s, 1.852 * s)),
    }
    for tag, side in (("R", 1.0), ("L", -1.0)):
        sx = side * rgt
        j[f"sh_{tag}"] = Vector((sx * 0.052 * sw * s, -0.006 * fwd * s, 1.475 * s))
        j[f"ua_{tag}"] = Vector((sx * 0.198 * sw * s, -0.014 * fwd * s, 1.460 * s))
        j[f"fa_{tag}"] = Vector((sx * 0.358 * sw * s, -0.028 * fwd * s, 1.236 * s))
        j[f"ha_{tag}"] = Vector((sx * 0.472 * sw * s, 0.026 * fwd * s, 1.018 * s))
        j[f"ha_tip_{tag}"] = Vector((sx * 0.518 * sw * s, 0.048 * fwd * s, 0.922 * s))
        hx = sx * 0.098 * spec["hip_w"] * s
        j[f"th_{tag}"] = Vector((hx, 0.0, 0.925 * s))
        j[f"kn_{tag}"] = Vector((hx, 0.012 * fwd * s, 0.505 * s))
        j[f"an_{tag}"] = Vector((hx * 1.02, -0.014 * fwd * s, 0.090 * s))
        j[f"ft_{tag}"] = Vector((hx * 1.02, 0.138 * fwd * s, 0.028 * s))
    j["cloak_top"] = Vector((0.0, -0.145 * fwd * s, 1.390 * s))
    j["cloak_mid"] = Vector((0.0, -0.185 * fwd * s, 0.980 * s))
    j["cloak_hem"] = Vector((0.0, -0.215 * fwd * s, 0.560 * s))
    j["cloak_tip"] = Vector((0.0, -0.230 * fwd * s, 0.240 * s))
    # Clear outside wide monastic habit & scapular on right hip
    j["lantern_socket"] = Vector((0.285 * rgt * spec["hip_w"] * s, 0.055 * fwd * s, 0.945 * s))
    j["weapon_socket"] = j["ha_R"].lerp(j["ha_tip_R"], 0.48)
    j["back_weapon_socket"] = Vector((0.0, -0.155 * fwd * s, 1.350 * s))
    return j


def build_armature(name, joints):
    arm_data = bpy.data.armatures.new(f"{name}_ArmatureData")
    arm_obj = bpy.data.objects.new(f"{name}_Armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    s, fwd = joints["s"], joints["fwd"]

    def add_bone(bname, head, tail, parent=None, connected=False, deform=True):
        b = eb.new(bname)
        b.head = head.copy()
        b.tail = tail.copy() if (tail - head).length >= 1e-4 else head + Vector((0, 0, 0.08))
        b.use_deform = deform
        b.roll = 0.0
        if parent:
            b.parent = eb[parent]
            b.use_connect = connected
        return b

    add_bone("Root", joints["root"], joints["root"] + Vector((0, 0, 0.14 * s)))
    add_bone("Hips", joints["hips"], joints["spine"], "Root")
    add_bone("Spine", joints["spine"], joints["spine1"], "Hips", True)
    add_bone("Spine1", joints["spine1"], joints["chest"], "Spine", True)
    add_bone("Chest", joints["chest"], joints["neck"], "Spine1", True)
    add_bone("Neck", joints["neck"], joints["head"], "Chest", True)
    add_bone("Head", joints["head"], joints["head_top"], "Neck", True)
    for tag in ("L", "R"):
        add_bone(f"Shoulder_{tag}", joints[f"sh_{tag}"], joints[f"ua_{tag}"], "Chest")
        add_bone(f"UpperArm_{tag}", joints[f"ua_{tag}"], joints[f"fa_{tag}"], f"Shoulder_{tag}", True)
        add_bone(f"ForeArm_{tag}", joints[f"fa_{tag}"], joints[f"ha_{tag}"], f"UpperArm_{tag}", True)
        add_bone(f"Hand_{tag}", joints[f"ha_{tag}"], joints[f"ha_tip_{tag}"], f"ForeArm_{tag}", True)
        add_bone(f"Thigh_{tag}", joints[f"th_{tag}"], joints[f"kn_{tag}"], "Hips")
        add_bone(f"Shin_{tag}", joints[f"kn_{tag}"], joints[f"an_{tag}"], f"Thigh_{tag}", True)
        add_bone(f"Foot_{tag}", joints[f"an_{tag}"], joints[f"ft_{tag}"], f"Shin_{tag}", True)
    add_bone("CloakTop", joints["cloak_top"], joints["cloak_mid"], "Chest")
    add_bone("CloakMid", joints["cloak_mid"], joints["cloak_hem"], "CloakTop", True)
    add_bone("CloakHem", joints["cloak_hem"], joints["cloak_tip"], "CloakMid", True)
    add_bone("LanternSocket", joints["lantern_socket"], joints["lantern_socket"] + Vector((0, 0, -0.09 * s)), "Hips", False, deform=False)
    add_bone("WeaponSocket", joints["weapon_socket"], joints["weapon_socket"] + Vector((0, 0.10 * fwd * s, 0)), "Hand_R", False, deform=False)
    add_bone("BackWeaponSocket", joints["back_weapon_socket"], joints["back_weapon_socket"] + Vector((0, -0.08 * fwd * s, 0.08 * s)), "Chest", False, deform=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


# =============================================================================
# GEOMETRY, UV, AO, SKINNING & TUBE UTILITIES
# =============================================================================
def _face_uv_from_co(co, s, rgt):
    x_r = co.x * rgt
    u = 0.5 - x_r / (FACE_W_WORLD_UNSCALED * s)
    v = FACE_EYE_V + (co.z - FACE_Z_EYE_UNSCALED * s) / (FACE_H_WORLD_UNSCALED * s)
    return (max(0.02, min(0.98, u)), max(0.02, min(0.98, v)))


def _catmull_rom_sample(ctrl_pts, n_samples=12):
    pts = [Vector(p) for p in ctrl_pts]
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


def _add_tube(bm, points, radii, n_seg=8, oval_b=1.0, mat_index=0, cap_start=True, cap_end=True, uv_layer=None, uv_v_scale=1.0, twist_rate=0.0, flute_amp=0.0, flute_freq=4):
    n_pts = len(points)
    if n_pts < 2:
        return
    t0 = (points[1] - points[0]).normalized()
    ref = Vector((0, 0, 1)) if abs(t0.z) < 0.92 else Vector((1, 0, 0))
    n_vec = (ref - t0 * ref.dot(t0)).normalized()
    rings = []
    for i, pt in enumerate(points):
        tang = (points[min(n_pts - 1, i + 1)] - points[max(0, i - 1)]).normalized()
        n_vec = n_vec - tang * n_vec.dot(tang)
        if n_vec.length < 1e-6:
            ref = Vector((0, 0, 1)) if abs(tang.z) < 0.92 else Vector((1, 0, 0))
            n_vec = (ref - tang * ref.dot(tang)).normalized()
        else:
            n_vec.normalize()
        b_vec = tang.cross(n_vec).normalized()
        r = radii[i]
        ut = i / max(1, n_pts - 1)
        twist = twist_rate * ut
        ring = []
        for k in range(n_seg):
            ang = (k / n_seg) * 2.0 * math.pi + twist
            rf = 1.0 + flute_amp * math.sin(ang * flute_freq + ut * 5.0)
            ring.append(bm.verts.new(pt + n_vec * (math.cos(ang) * r * rf) + b_vec * (math.sin(ang) * r * oval_b * rf)))
        rings.append(ring)
    for i in range(n_pts - 1):
        v0, v1 = (i / max(1, n_pts - 1)) * uv_v_scale, ((i + 1) / max(1, n_pts - 1)) * uv_v_scale
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            try:
                f = bm.faces.new((rings[i][k], rings[i][kn], rings[i + 1][kn], rings[i + 1][k]))
                f.material_index = mat_index
                f.smooth = True
                if uv_layer is not None:
                    f.loops[0][uv_layer].uv = (k / n_seg, v0)
                    f.loops[1][uv_layer].uv = ((k + 1) / n_seg, v0)
                    f.loops[2][uv_layer].uv = ((k + 1) / n_seg, v1)
                    f.loops[3][uv_layer].uv = (k / n_seg, v1)
            except ValueError:
                pass
    if cap_start:
        c = bm.verts.new(points[0])
        for k in range(n_seg):
            try:
                f = bm.faces.new((rings[0][(k + 1) % n_seg], rings[0][k], c))
                f.material_index = mat_index
                f.smooth = True
            except ValueError:
                pass
    if cap_end:
        c = bm.verts.new(points[-1])
        for k in range(n_seg):
            try:
                f = bm.faces.new((rings[-1][k], rings[-1][(k + 1) % n_seg], c))
                f.material_index = mat_index
                f.smooth = True
            except ValueError:
                pass


def assign_clean_uvs(mesh, mode="cylindrical", uv_scale=(1.0, 1.0)):
    uv_layer = mesh.uv_layers.new(name="UVMap")
    verts = mesh.vertices
    if not verts:
        return
    xs, ys, zs = [v.co.x for v in verts], [v.co.y for v in verts], [v.co.z for v in verts]
    cx, cy = 0.5 * (min(xs) + max(xs)), 0.5 * (min(ys) + max(ys))
    zmin, zspan = min(zs), max(0.05, max(zs) - min(zs))
    su, sv = uv_scale
    for poly in mesh.polygons:
        ax, ay, az = abs(poly.normal.x), abs(poly.normal.y), abs(poly.normal.z)
        for li in poly.loop_indices:
            co = verts[mesh.loops[li].vertex_index].co
            if mode == "box":
                u, v = (co.x * 1.4, co.y * 1.4) if az >= ax and az >= ay else ((co.y * 1.4, co.z * 1.4) if ax >= ay else (co.x * 1.4, co.z * 1.4))
            else:
                u = (math.atan2(co.y - cy, co.x - cx) / (2.0 * math.pi) + 0.5) * 1.5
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
            ao += -min(0.26, conc * 22.0) if conc > 0 else min(0.04, -conc * 8.0)
        if v.normal.z < -0.2:
            ao -= (-v.normal.z - 0.2) * 0.12
        if ao_bias_fn:
            ao *= ao_bias_fn(v.co, v.normal)
        vert_ao[i] = max(0.36, min(1.0, ao))
    col_attr = mesh.color_attributes.get("Color") or mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    for li, loop in enumerate(mesh.loops):
        a = vert_ao[loop.vertex_index]
        col_attr.data[li].color = (a, a, a, 1.0)


def finalize_mesh(name, bm, materials, subsurf_levels=1, solidify_thickness=0.0, solidify_offset=-1.0, uv_mode="cylindrical", ao_bias_fn=None):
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
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    if solidify_thickness > 0.0:
        ms = obj.modifiers.new("Solidify", "SOLIDIFY")
        ms.thickness = solidify_thickness
        ms.offset = solidify_offset
        ms.use_even_offset = True
        bpy.ops.object.modifier_apply(modifier=ms.name)
    if subsurf_levels > 0:
        msub = obj.modifiers.new("Subsurf", "SUBSURF")
        msub.levels = subsurf_levels
        msub.render_levels = subsurf_levels
        msub.uv_smooth = "PRESERVE_CORNERS"
        bpy.ops.object.modifier_apply(modifier=msub.name)
    obj.select_set(False)
    mesh = obj.data
    if mesh.polygons:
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


def bind_and_weight(obj, arm_obj, joints, domain="BODY", rigid_bone=None):
    obj.parent = arm_obj
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    vgroups = {bn: obj.vertex_groups.get(bn) or obj.vertex_groups.new(name=bn) for bn in DEFORM_BONES}
    if rigid_bone is not None:
        idx = list(range(len(obj.data.vertices)))
        if idx:
            vgroups[rigid_bone].add(idx, 1.0, "REPLACE")
        return

    s, rgt, fwd = joints["s"], joints["rgt"], joints["fwd"]
    segs = {bn: (arm_obj.data.bones[bn].head_local.copy(), arm_obj.data.bones[bn].tail_local.copy()) for bn in DEFORM_BONES}

    def smooth_chain(p, chain, falloff=0.10):
        sigma = falloff * s
        return {bn: math.exp(-((_point_seg_dist(p, *segs[bn]) / sigma) ** 2) * 1.45) + 1e-6 for bn in chain}

    z_hips, z_chest, z_neck, z_head = joints["hips"].z, joints["chest"].z, joints["neck"].z, joints["head"].z
    ua_x_abs, hip_x_abs = abs(joints["ua_R"].x), abs(joints["th_R"].x)

    for v in obj.data.vertices:
        p = v.co
        x_r, y_f, z = p.x * rgt, p.y * fwd, p.z
        if domain == "COWL":
            if y_f < -0.10 * s and z < z_chest + 0.06 * s:
                raw = smooth_chain(p, ["Chest", "CloakTop", "CloakMid"], falloff=0.16)
            else:
                raw = smooth_chain(p, ["Spine1", "Chest", "Neck"], falloff=0.12)
                if z > z_neck + 0.03 * s:
                    raw["Neck"] = raw.get("Neck", 0.0) + 1.8
                if abs(x_r) > 0.12 * s and z > z_chest - 0.08 * s:
                    tag = "R" if x_r >= 0 else "L"
                    raw[f"Shoulder_{tag}"] = 0.85 * min(1.0, (abs(x_r) - 0.12 * s) / (0.10 * s))
        elif domain == "SCAPULAR_BACK":
            raw = smooth_chain(p, ["Chest", "CloakTop", "CloakMid", "CloakHem"], falloff=0.19)
            if z > z_chest + 0.04 * s:
                raw["Chest"] = raw.get("Chest", 0.0) + 3.5
        elif domain == "HABIT":
            if z >= z_hips + 0.02 * s:
                raw = smooth_chain(p, ["Hips", "Spine", "Spine1", "Chest", "Neck"], falloff=0.125)
                if z > z_chest - 0.02 * s and abs(x_r) > 0.13 * s:
                    tag = "R" if x_r >= 0 else "L"
                    raw[f"Shoulder_{tag}"] = 0.50 * min(1.0, (abs(x_r) - 0.13 * s) / (0.10 * s))
            else:
                drop = max(0.0, min(1.0, (z_hips + 0.02 * s - z) / (0.55 * s)))
                w_r = 0.5 + 0.5 * max(-1.0, min(1.0, x_r / (0.11 * s)))
                raw = {
                    "Hips": max(0.18, 1.0 - drop * 0.78),
                    "Thigh_R": drop * 0.70 * w_r,
                    "Thigh_L": drop * 0.70 * (1.0 - w_r),
                }
                if z < joints["kn_R"].z + 0.08 * s:
                    sh_f = max(0.0, min(1.0, (joints["kn_R"].z + 0.08 * s - z) / (0.36 * s)))
                    raw["Shin_R"] = sh_f * 0.42 * w_r
                    raw["Shin_L"] = sh_f * 0.42 * (1.0 - w_r)
        else:
            d_arm_r = min(_point_seg_dist(p, *segs[b]) for b in ("UpperArm_R", "ForeArm_R", "Hand_R"))
            d_arm_l = min(_point_seg_dist(p, *segs[b]) for b in ("UpperArm_L", "ForeArm_L", "Hand_L"))
            if (x_r > ua_x_abs * 0.85) and (z > 0.76 * s) and (d_arm_r < 0.135 * s):
                raw = {"Hand_R": 1.0} if _point_seg_dist(p, *segs["Hand_R"]) < 0.095 * s and (p - joints["ha_R"]).dot((joints["ha_tip_R"] - joints["ha_R"]).normalized()) > -0.01 * s else smooth_chain(p, ["Chest", "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R"], falloff=0.09)
                if x_r > ua_x_abs + 0.04 * s:
                    raw.pop("Chest", None)
            elif (x_r < -ua_x_abs * 0.85) and (z > 0.76 * s) and (d_arm_l < 0.135 * s):
                raw = {"Hand_L": 1.0} if _point_seg_dist(p, *segs["Hand_L"]) < 0.095 * s and (p - joints["ha_L"]).dot((joints["ha_tip_L"] - joints["ha_L"]).normalized()) > -0.01 * s else smooth_chain(p, ["Chest", "Shoulder_L", "UpperArm_L", "ForeArm_L", "Hand_L"], falloff=0.09)
                if x_r < -(ua_x_abs + 0.04 * s):
                    raw.pop("Chest", None)
            elif z < z_hips - 0.055 * s:
                tag = "R" if x_r >= 0 else "L"
                raw = smooth_chain(p, ["Hips", f"Thigh_{tag}", f"Shin_{tag}", f"Foot_{tag}"], falloff=0.105)
                if z < joints[f"kn_{tag}"].z + 0.12 * s:
                    raw.pop("Hips", None)
                if z < 0.10 * s:
                    raw[f"Foot_{tag}"] = raw.get(f"Foot_{tag}", 0.0) + 4.0
            elif z >= z_neck - 0.02 * s:
                raw = {"Head": 1.0} if z > z_head + 0.01 * s else smooth_chain(p, ["Chest", "Neck", "Head"], falloff=0.085)
            else:
                raw = smooth_chain(p, ["Hips", "Spine", "Spine1", "Chest", "Neck"], falloff=0.11)
                if z < z_hips + 0.02 * s:
                    t_l = max(0.0, min(1.0, (z_hips + 0.02 * s - z) / (0.09 * s)))
                    if x_r > 0.015 * s:
                        raw["Thigh_R"] = t_l * 1.1 * min(1.0, x_r / (hip_x_abs * 0.8))
                    elif x_r < -0.015 * s:
                        raw["Thigh_L"] = t_l * 1.1 * min(1.0, -x_r / (hip_x_abs * 0.8))
                if z > z_chest - 0.03 * s:
                    if x_r > 0.10 * s:
                        raw["Shoulder_R"] = raw.get("Shoulder_R", 0.0) + 1.5 * min(1.0, (x_r - 0.10 * s) / (0.10 * s))
                    elif x_r < -0.10 * s:
                        raw["Shoulder_L"] = raw.get("Shoulder_L", 0.0) + 1.5 * min(1.0, (-x_r - 0.10 * s) / (0.10 * s))

        items = sorted([(bn, w) for bn, w in raw.items() if w > 1e-4], key=lambda kv: -kv[1])[:4] or [("Hips", 1.0)]
        tot = sum(w for _, w in items)
        for bn, w in items:
            vgroups[bn].add([v.index], w / tot, "REPLACE")


def parent_to_bone_world(obj, arm_obj, bone_name):
    bpy.context.view_layer.update()
    pb = arm_obj.pose.bones[bone_name]
    bone_tail_mat = arm_obj.matrix_world @ pb.matrix @ Matrix.Translation((0.0, pb.length, 0.0))
    obj.parent = arm_obj
    obj.parent_type = "BONE"
    obj.parent_bone = bone_name
    obj.matrix_parent_inverse = bone_tail_mat.inverted()
    obj.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()


def _add_five_finger_hand(bm, uv_layer, p_wrist, f_v, u_v, tang, s, lr, mat_idx, grip_curl=0.55):
    curl_dir = (-u_v * 0.88 + f_v * 0.16).normalized()
    _add_tube(bm, [p_wrist, p_wrist + tang * (0.045 * s)], [0.025 * lr * s, 0.032 * lr * s], n_seg=8, oval_b=0.58, mat_index=mat_idx, uv_layer=uv_layer)
    th0 = p_wrist + f_v * (0.024 * lr * s) - u_v * (0.006 * s) + tang * (0.012 * s)
    th1 = th0 + f_v * (0.020 * lr * s) + tang * (0.024 * s) - u_v * (0.010 * s)
    th2 = th1 + tang * (0.022 * s) + curl_dir * (0.018 * grip_curl * s)
    _add_tube(bm, _catmull_rom_sample([th0, th1, th2], 5), [0.012 * lr * s, 0.010 * lr * s, 0.008 * lr * s, 0.007 * lr * s, 0.006 * lr * s], n_seg=6, mat_index=mat_idx, uv_layer=uv_layer)
    for f_off, length, rad in ((0.022, 0.072, 0.0098), (0.007, 0.079, 0.0102), (-0.009, 0.074, 0.0096), (-0.023, 0.060, 0.0084)):
        b0 = p_wrist + tang * (0.042 * s) + f_v * (f_off * lr * s)
        b1 = b0 + tang * (length * 0.45 * s) + curl_dir * (length * 0.18 * grip_curl * s)
        b2 = b1 + tang * (length * 0.34 * s) + curl_dir * (length * 0.48 * grip_curl * s)
        b3 = b2 + curl_dir * (length * 0.42 * grip_curl * s) - tang * (length * 0.08 * grip_curl * s)
        _add_tube(bm, _catmull_rom_sample([b0, b1, b2, b3], 6), [(rad * (1.0 - 0.32 * (k / 5.0))) * lr * s for k in range(6)], n_seg=6, mat_index=mat_idx, uv_layer=uv_layer)


# =============================================================================
# MANIFOLD 24-SEGMENT SUBSURF BODY (WITH MONASTIC BELL SLEEVES & LINEN CUFFS)
# =============================================================================
def build_hermit_body(spec, joints, mats):
    """body_mats: [habit_wool, scapular_wool(tunic-hose), boots_leather, skin, inner_linen, face]"""
    body_mats = [mats["habit_wool"], mats["scapular_wool"], mats["boots_leather"], mats["skin"], mats["inner_linen"], mats["face"]]
    s, fwd, rgt = joints["s"], joints["fwd"], joints["rgt"]
    sw, cw, cd, ww, hw, lr, hs = spec["shoulder_w"], spec["chest_w"], spec["chest_d"], spec["waist_w"], spec["hip_w"], spec["limb_r"], spec["head_scale"]
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    M_ROBE, M_HOSE, M_BOOT, M_SKIN, M_CUFF, M_FACE = 0, 1, 2, 3, 4, 5
    N = 24
    stations = [
        (0.905, 0.160 * hw, 0.112 * cd, 0.120 * cd, 0.000, "pelvis_bot", M_HOSE),
        (0.975, 0.164 * hw, 0.118 * cd, 0.122 * cd, 0.000, "pelvis_top", M_HOSE),
        (1.075, 0.144 * ww, 0.122 * cd, 0.104 * cd, 0.005, "waist",      M_ROBE),
        (1.190, 0.162 * cw, 0.134 * cd, 0.114 * cd, 0.005, "rib_low",    M_ROBE),
        (1.305, 0.178 * cw, 0.140 * cd, 0.122 * cd, 0.003, "chest_low",  M_ROBE),
        (1.410, 0.198 * sw, 0.132 * cd, 0.126 * cd, -0.004, "chest_mid", M_ROBE),
        (1.495, 0.192 * sw, 0.112 * cd, 0.114 * cd, -0.004, "sh_top",    M_ROBE),
        (1.545, 0.079 * hs, 0.071 * hs, 0.073 * hs, -0.002, "neck_base", M_SKIN),
        (1.594, 0.066 * hs, 0.061 * hs, 0.063 * hs, 0.004, "neck_top",   M_SKIN),
        (1.622, 0.056 * hs, 0.074 * hs, 0.060 * hs, 0.011, "jaw_under",  M_SKIN),
        (1.640, 0.062 * hs, 0.089 * hs, 0.068 * hs, 0.014, "chin_bot",   M_SKIN),
        (1.656, 0.068 * hs, 0.095 * hs, 0.076 * hs, 0.015, "chin_boss",  M_SKIN),
        (1.672, 0.074 * hs, 0.099 * hs, 0.084 * hs, 0.014, "labio",      M_SKIN),
        (1.685, 0.077 * hs, 0.102 * hs, 0.089 * hs, 0.014, "lips",       M_SKIN),
        (1.698, 0.079 * hs, 0.102 * hs, 0.093 * hs, 0.013, "philtrum",   M_SKIN),
        (1.713, 0.081 * hs, 0.103 * hs, 0.098 * hs, 0.012, "nose_tip",   M_SKIN),
        (1.732, 0.082 * hs, 0.102 * hs, 0.103 * hs, 0.011, "cheek",      M_SKIN),
        (1.752, 0.083 * hs, 0.099 * hs, 0.107 * hs, 0.010, "eyes",       M_SKIN),
        (1.773, 0.083 * hs, 0.101 * hs, 0.107 * hs, 0.009, "brow",       M_SKIN),
        (1.798, 0.081 * hs, 0.098 * hs, 0.104 * hs, 0.007, "forehead",   M_SKIN),
        (1.824, 0.072 * hs, 0.087 * hs, 0.094 * hs, 0.005, "crown_lo",   M_SKIN),
        (1.846, 0.053 * hs, 0.063 * hs, 0.069 * hs, 0.003, "crown_mid",  M_SKIN),
        (1.860, 0.026 * hs, 0.029 * hs, 0.033 * hs, 0.002, "crown_top",  M_SKIN),
    ]
    torso_rings = []
    for zu, rxu, ryfu, rybu, yo, tag, _mi in stations:
        ring = []
        z = zu * s
        for k in range(N):
            ang = (k + 0.5) * (2.0 * math.pi / N)
            ca, sa = math.cos(ang), math.sin(ang)
            x = ca * rxu * s * rgt
            y = (sa * (ryfu if sa >= 0 else rybu) * s + yo * s) * fwd
            if tag == "chin_boss" and sa > 0.62:
                y += 0.011 * hs * s * fwd * (sa ** 2.2)
            elif tag == "lips" and sa > 0.72 and abs(ca) < 0.26:
                y += 0.007 * hs * s * fwd
            elif tag == "nose_tip" and sa > 0.88 and abs(ca) < 0.20:
                x *= 0.76
                y += 0.025 * hs * s * fwd
            elif tag == "cheek" and sa > 0.50 and 0.34 <= abs(ca) <= 0.78:
                x *= 1.045
                y += 0.006 * hs * s * fwd
            elif tag == "eyes" and sa > 0.65 and 0.28 <= abs(ca) <= 0.52:
                y -= 0.010 * hs * s * fwd
            elif tag == "brow" and sa > 0.62:
                y += 0.009 * hs * s * fwd * (sa ** 1.4)
            ring.append(bm.verts.new((x, y, z)))
        torso_rings.append(ring)

    torso_faces = {}
    for i in range(len(torso_rings) - 1):
        r0, r1 = torso_rings[i], torso_rings[i + 1]
        st_lo, st_hi = stations[i], stations[i + 1]
        is_face = 1.622 <= st_lo[0] and st_hi[0] <= 1.848
        v0, v1 = i / (len(torso_rings) - 1), (i + 1) / (len(torso_rings) - 1)
        for k in range(N):
            kn = (k + 1) % N
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.smooth = True
            if is_face and 0 <= k <= 10:
                f.material_index = M_FACE
                for lp in f.loops:
                    lp[uv_layer].uv = _face_uv_from_co(lp.vert.co, s, rgt)
            else:
                f.material_index = st_lo[6] if st_lo[0] <= 1.50 else st_hi[6]
                f.loops[0][uv_layer].uv = (k / N * 1.5, v0 * 2.0)
                f.loops[1][uv_layer].uv = ((k + 1) / N * 1.5, v0 * 2.0)
                f.loops[2][uv_layer].uv = ((k + 1) / N * 1.5, v1 * 2.0)
                f.loops[3][uv_layer].uv = (k / N * 1.5, v1 * 2.0)
            torso_faces[(i, k)] = f

    crown_c = bm.verts.new((0.0, 0.002 * fwd * s, 1.868 * s))
    for k in range(N):
        f = bm.faces.new((torso_rings[-1][k], torso_rings[-1][(k + 1) % N], crown_c))
        f.material_index = M_SKIN
        f.smooth = True

    for side in (-1.0, 1.0):
        ear_m = Matrix.Translation((side * rgt * 0.082 * hs * s, -0.004 * fwd * s, 1.734 * s)) @ Euler((0, 0, side * rgt * -0.22)).to_matrix().to_4x4() @ Matrix.Diagonal((0.36, 0.72, 1.38, 1.0))
        ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.017 * hs * s, matrix=ear_m)
        for v in ret["verts"]:
            for f in v.link_faces:
                f.material_index = M_SKIN
                f.smooth = True

    pb = torso_rings[0]
    zc = 0.845 * s
    c1R = bm.verts.new((0.018 * rgt * s, 0.030 * fwd * s, zc))
    c1L = bm.verts.new((-0.018 * rgt * s, 0.030 * fwd * s, zc))
    c2R = bm.verts.new((0.018 * rgt * s, -0.030 * fwd * s, zc))
    c2L = bm.verts.new((-0.018 * rgt * s, -0.030 * fwd * s, zc))
    for q in ((pb[5], pb[6], c1L, c1R), (c1R, c1L, c2L, c2R), (c2R, c2L, pb[17], pb[18])):
        f = bm.faces.new(q)
        f.material_index = M_HOSE
        f.smooth = True
    leg_r_top = [pb[18], pb[19], pb[20], pb[21], pb[22], pb[23], pb[0], pb[1], pb[2], pb[3], pb[4], pb[5], c1R, c2R]
    leg_l_top = [pb[6], pb[7], pb[8], pb[9], pb[10], pb[11], pb[12], pb[13], pb[14], pb[15], pb[16], pb[17], c2L, c1L]

    for start_loop, side in ((leg_r_top, 1.0), (leg_l_top, -1.0)):
        n_l = len(start_loop)
        hx = joints[f"th_{'R' if side > 0 else 'L'}"].x
        base_angles = [math.atan2(v.co.y * fwd, (v.co.x - hx) * rgt) for v in start_loop]
        leg_st = [
            (0.790, 1.00, 0.002, 0.090 * lr, 0.092 * lr, M_HOSE, "th_hi"),
            (0.650, 1.00, 0.006, 0.080 * lr, 0.082 * lr, M_HOSE, "th_lo"),
            (0.505, 1.01, 0.012, 0.068 * lr, 0.070 * lr, M_HOSE, "knee"),
            (0.360, 1.02, -0.004, 0.066 * lr, 0.068 * lr, M_HOSE, "shin_hi"),
            (0.180, 1.02, -0.008, 0.058 * lr, 0.062 * lr, M_BOOT, "boot_hi"),
            (0.110, 1.02, -0.010, 0.056 * lr, 0.064 * lr, M_BOOT, "ankle"),
            (0.060, 1.02, 0.022, 0.064 * lr, 0.106 * lr, M_BOOT, "instep"),
            (0.022, 1.02, 0.036, 0.068 * lr, 0.118 * lr, M_BOOT, "welt"),
            (0.000, 1.02, 0.034, 0.064 * lr, 0.114 * lr, M_BOOT, "sole"),
        ]
        prev = start_loop
        for si, (zu, cxm, yo, rxu, ryu, mi, tag) in enumerate(leg_st):
            cur = []
            for ang in base_angles:
                ca, sa = math.cos(ang), math.sin(ang)
                rx, ry = rxu * s, ryu * s
                if tag in ("instep", "welt", "sole"):
                    ry *= 1.04 if sa > 0 else 0.78
                    rx *= (1.0 - 0.04 * (sa ** 2)) if sa > 0 else 0.94
                cur.append(bm.verts.new((hx * cxm + ca * rx * rgt, (yo * s + sa * ry) * fwd, zu * s)))
            v0, v1 = si / len(leg_st), (si + 1) / len(leg_st)
            for k in range(n_l):
                kn = (k + 1) % n_l
                f = bm.faces.new((prev[k], prev[kn], cur[kn], cur[k]))
                f.material_index = mi
                f.smooth = True
                f.loops[0][uv_layer].uv = (k / n_l, v0 * 2.0)
                f.loops[1][uv_layer].uv = ((k + 1) / n_l, v0 * 2.0)
                f.loops[2][uv_layer].uv = ((k + 1) / n_l, v1 * 2.0)
                f.loops[3][uv_layer].uv = (k / n_l, v1 * 2.0)
            prev = cur
        sole_c = bm.verts.new((hx * 1.02, 0.036 * fwd * s, 0.0))
        for k in range(n_l):
            f = bm.faces.new((prev[k], prev[(k + 1) % n_l], sole_c))
            f.material_index = M_BOOT
            f.smooth = True

    # Wide draped monastic sleeves tapering to turned oatmeal-linen inner cuffs & bare weathered hands
    for side in (1.0, -1.0):
        tag = "R" if side > 0 else "L"
        r_bot, r_mid, r_top = torso_rings[4], torso_rings[5], torso_rings[6]
        if side > 0:
            patch_cols, loop0 = [22, 23, 0, 1], [r_bot[22], r_bot[23], r_bot[0], r_bot[1], r_bot[2], r_mid[2], r_top[2], r_top[1], r_top[0], r_top[23], r_top[22], r_mid[22]]
        else:
            patch_cols, loop0 = [10, 11, 12, 13], [r_bot[10], r_bot[11], r_bot[12], r_bot[13], r_bot[14], r_mid[14], r_top[14], r_top[13], r_top[12], r_top[11], r_top[10], r_mid[10]]
        bmesh.ops.delete(bm, geom=[torso_faces[(ri, ci)] for ri in (4, 5) for ci in patch_cols if torso_faces[(ri, ci)].is_valid], context="FACES_ONLY")

        p_ua, p_fa, p_ha, p_tip = joints[f"ua_{tag}"], joints[f"fa_{tag}"], joints[f"ha_{tag}"], joints[f"ha_tip_{tag}"]
        d0 = (p_fa - p_ua).normalized()
        fwd_vec = d0.cross(Vector((0, 0, 1))).normalized()
        if fwd_vec.dot(Vector((0, fwd, 0))) < 0:
            fwd_vec = -fwd_vec
        up_vec = fwd_vec.cross(d0).normalized()
        if up_vec.z < 0:
            up_vec = -up_vec
        c0 = sum((v.co for v in loop0), Vector((0, 0, 0))) / len(loop0)
        loop_angles = [math.atan2((v.co - c0).dot(up_vec), (v.co - c0).dot(fwd_vec)) for v in loop0]

        arm_st = [
            (p_ua.lerp(p_fa, 0.14), 0.072 * lr, 0.076 * lr, M_ROBE),
            (p_ua.lerp(p_fa, 0.48), 0.068 * lr, 0.072 * lr, M_ROBE),
            (p_ua.lerp(p_fa, 0.85), 0.074 * lr, 0.078 * lr, M_ROBE),
            (p_fa,                  0.078 * lr, 0.082 * lr, M_ROBE),
            (p_fa.lerp(p_ha, 0.34), 0.080 * lr, 0.084 * lr, M_ROBE),
            (p_fa.lerp(p_ha, 0.72), 0.076 * lr, 0.080 * lr, M_ROBE),
            (p_fa.lerp(p_ha, 0.78), 0.056 * lr, 0.054 * lr, M_CUFF),
            (p_fa.lerp(p_ha, 0.90), 0.048 * lr, 0.046 * lr, M_CUFF),
            (p_ha,                  0.030 * lr, 0.025 * lr, M_SKIN),
        ]
        prev = loop0
        wf = None
        for si, (pt, rfu, ruu, mi) in enumerate(arm_st):
            nxt = p_tip if si == len(arm_st) - 1 else arm_st[si + 1][0]
            prv = p_ua if si == 0 else arm_st[si - 1][0]
            tang = (nxt - prv).normalized()
            f_v = (fwd_vec - tang * fwd_vec.dot(tang)).normalized()
            u_v = f_v.cross(tang).normalized()
            if u_v.z < 0:
                u_v = -u_v
            cur = [bm.verts.new(pt + f_v * (math.cos(a) * rfu * s) + u_v * (math.sin(a) * ruu * s)) for a in loop_angles]
            if si == len(arm_st) - 1:
                wf = (pt, f_v, u_v, tang)
            v0, v1 = si / len(arm_st), (si + 1) / len(arm_st)
            for k in range(len(loop0)):
                kn = (k + 1) % len(loop0)
                f = bm.faces.new((prev[k], prev[kn], cur[kn], cur[k]))
                f.material_index = mi
                f.smooth = True
                f.loops[0][uv_layer].uv = (k / len(loop0), v0)
                f.loops[1][uv_layer].uv = ((k + 1) / len(loop0), v0)
                f.loops[2][uv_layer].uv = ((k + 1) / len(loop0), v1)
                f.loops[3][uv_layer].uv = (k / len(loop0), v1)
            prev = cur
        wc = bm.verts.new(wf[0] + wf[3] * (0.008 * s))
        for k in range(len(loop0)):
            f = bm.faces.new((prev[k], prev[(k + 1) % len(loop0)], wc))
            f.material_index = M_SKIN
            f.smooth = True
        _add_five_finger_hand(bm, uv_layer, wf[0], wf[1], wf[2], wf[3], s, lr, M_SKIN, 0.80 if side > 0 else 0.24)

    return finalize_mesh("Hermit_BodyMesh", bm, body_mats, subsurf_levels=1)


# =============================================================================
# GARMENTS & PROPS: TONSURE, BEARD, HABIT, SCAPULAR, COWL, CINCTURE/ROSARY,
#                   PILGRIM STAFF, AND BRASS & IRON STORM LANTERN
# =============================================================================
def build_tonsure_and_beard(spec, joints, mats, arm_obj):
    s, fwd, rgt, hs = joints["s"], joints["fwd"], joints["rgt"], spec["head_scale"]

    # 1. Sleek tapered monastic silver-grey tonsure hair fringe hugging skull cleanly
    bm_h = bmesh.new()
    uv_h = bm_h.loops.layers.uv.new("UVMap")
    n_u, n_v = 28, 7
    grid = []
    for iv in range(n_v):
        tv = iv / (n_v - 1)
        row = []
        for iu in range(n_u):
            tu = (iu / (n_u - 1) - 0.5) * 2.0  # -1..1
            # Sweep from right temple behind outer brow across nape to left temple
            ang = math.pi + tu * (math.pi * 0.62)
            ca, sa = math.sin(ang), math.cos(ang)  # sa = -1 at nape, +1 front
            # Smoothly taper bulge down to flush at temple tips & hairline edge (no earmuffs!)
            edge_taper = math.sqrt(max(0.0, 1.0 - tu * tu)) * (math.sin(tv * math.pi) ** 0.55)
            rx = (0.081 + 0.008 * edge_taper) * hs
            ry = (0.106 + 0.009 * edge_taper) * hs * (1.0 - 0.08 * (tv ** 1.4))
            wave = (math.sin(tu * math.pi * 8.0 + tv * 1.8) * 0.0022 + math.cos(tu * math.pi * 12.0) * 0.0012) * s * edge_taper
            z_top = (1.796 - 0.028 * (abs(tu) ** 1.5)) * s
            z_bot = (1.690 + 0.024 * (abs(tu) ** 1.8)) * s
            z = z_top * (1.0 - tv) + z_bot * tv
            x = ca * (rx * s + wave) * rgt
            y = (sa * (ry * s + wave) - 0.004 * hs * s) * fwd
            row.append(bm_h.verts.new((x, y, z)))
        grid.append(row)
    for iv in range(n_v - 1):
        for iu in range(n_u - 1):
            f = bm_h.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_h].uv = (iu / (n_u - 1) * 1.2, 1.0 - iv / (n_v - 1))
            f.loops[1][uv_h].uv = ((iu + 1) / (n_u - 1) * 1.2, 1.0 - iv / (n_v - 1))
            f.loops[2][uv_h].uv = ((iu + 1) / (n_u - 1) * 1.2, 1.0 - (iv + 1) / (n_v - 1))
            f.loops[3][uv_h].uv = (iu / (n_u - 1) * 1.2, 1.0 - (iv + 1) / (n_v - 1))
    bind_and_weight(
        finalize_mesh("Hermit_TonsureHair", bm_h, [mats["silver_hair"]], subsurf_levels=0, solidify_thickness=0.0045 * s, solidify_offset=-0.2),
        arm_obj, joints, rigid_bone="Head",
    )

    # 2. Dignified rounded flowing ascetic silver beard + slim blended mustache wings
    bm_b = bmesh.new()
    uv_b = bm_b.loops.layers.uv.new("UVMap")
    nb_u, nb_v = 20, 10
    bgrid = []
    for iv in range(nb_v):
        tv = iv / (nb_v - 1)
        row = []
        for iu in range(nb_u):
            tu = (iu / (nb_u - 1) - 0.5) * 2.0
            ang = tu * 1.20
            ca = math.cos(ang)
            # Fuller rounded elder monk beard (not a sharp cone!)
            w_env = (0.090 * hs + 0.014 * math.sin(tv * math.pi * 0.9)) * (1.0 - 0.36 * (tv ** 1.8))
            d_env = 0.096 * hs + 0.026 * hs * (ca ** 2) + 0.024 * math.sin(tv * math.pi * 0.85) * (ca ** 1.3)
            tuft = (math.sin(tu * math.pi * 6.0) * 0.0038 + math.cos(tu * math.pi * 10.0) * 0.0020) * tv
            rx = math.sin(ang) * (w_env + tuft) * s * rgt
            ry = (ca * d_env + 0.008 * hs + 0.015 * (tv ** 1.5) * (ca ** 1.4) + tuft) * s * fwd
            z_top = (1.664 + (1.710 - 1.664) * (abs(tu) ** 1.45)) * s
            drop = (0.140 * (0.48 + 0.52 * (ca ** 1.25)) + abs(math.sin(tu * math.pi * 4.5)) * 0.008) * s
            row.append(bm_b.verts.new((rx, ry, z_top - tv * drop)))
        bgrid.append(row)
    for iv in range(nb_v - 1):
        for iu in range(nb_u - 1):
            f = bm_b.faces.new((bgrid[iv][iu], bgrid[iv][iu + 1], bgrid[iv + 1][iu + 1], bgrid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_b].uv = (iu / (nb_u - 1) * 1.1, 1.0 - iv / (nb_v - 1))
            f.loops[1][uv_b].uv = ((iu + 1) / (nb_u - 1) * 1.1, 1.0 - iv / (nb_v - 1))
            f.loops[2][uv_b].uv = ((iu + 1) / (nb_u - 1) * 1.1, 1.0 - (iv + 1) / (nb_v - 1))
            f.loops[3][uv_b].uv = (iu / (nb_u - 1) * 1.1, 1.0 - (iv + 1) / (nb_v - 1))

    # Slim sculpted mustache arches tucked snugly under painted nose into cheek beard
    for sx in (-1.0, 1.0):
        m_pts = _catmull_rom_sample([
            (sx * 0.007 * hs * s * rgt, 0.114 * hs * s * fwd, 1.693 * s),
            (sx * 0.025 * hs * s * rgt, 0.111 * hs * s * fwd, 1.688 * s),
            (sx * 0.045 * hs * s * rgt, 0.099 * hs * s * fwd, 1.674 * s),
            (sx * 0.062 * hs * s * rgt, 0.085 * hs * s * fwd, 1.654 * s),
        ], 7)
        _add_tube(bm_b, m_pts, [0.0055 * s, 0.0072 * s, 0.0080 * s, 0.0076 * s, 0.0070 * s, 0.0062 * s, 0.0050 * s], n_seg=6, oval_b=0.68, mat_index=0, uv_layer=uv_b)

    bind_and_weight(
        finalize_mesh("Hermit_Beard", bm_b, [mats["silver_hair"]], subsurf_levels=0, solidify_thickness=0.0075 * s, solidify_offset=0.20),
        arm_obj, joints, rigid_bone="Head",
    )


def build_monastic_habit(spec, joints, mats, arm_obj):
    """Full ankle-length rough brown-slate Breton wool habit with cinched waist & deep vertical folds."""
    s, fwd, rgt = joints["s"], joints["fwd"], joints["rgt"]
    cw, cd, ww, hw, sw = spec["chest_w"], spec["chest_d"], spec["waist_w"], spec["hip_w"], spec["shoulder_w"]

    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    # (z_unscaled, rx, ry_front, ry_back, fold_amp)
    stations = [
        (0.068, 0.256 * hw, 0.202 * cd, 0.212 * cd, 0.017),
        (0.220, 0.244 * hw, 0.192 * cd, 0.202 * cd, 0.015),
        (0.420, 0.230 * hw, 0.178 * cd, 0.188 * cd, 0.013),
        (0.640, 0.216 * hw, 0.166 * cd, 0.172 * cd, 0.010),
        (0.840, 0.202 * hw, 0.154 * cd, 0.156 * cd, 0.008),
        (0.965, 0.184 * hw, 0.145 * cd, 0.142 * cd, 0.006),
        (1.072, 0.164 * ww, 0.136 * cd, 0.124 * cd, 0.004),  # cinched tightly under hemp cincture!
        (1.190, 0.178 * cw, 0.148 * cd, 0.134 * cd, 0.005),
        (1.320, 0.194 * cw, 0.154 * cd, 0.140 * cd, 0.004),
        (1.445, 0.208 * sw, 0.138 * cd, 0.136 * cd, 0.003),
        (1.500, 0.196 * sw, 0.118 * cd, 0.120 * cd, 0.002),
    ]
    n_seg = 36
    rings = []
    for si, (zu, rxu, ryfu, rybu, famp) in enumerate(stations):
        row = []
        for k in range(n_seg):
            ang = (k / n_seg) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            fold = (
                math.sin(ang * 7.0 + 0.4) * 0.62
                + math.sin(ang * 11.0 - 1.1) * 0.26
                + math.cos(ang * 4.0 + si * 0.25) * 0.12
            ) * famp * s
            hem_jag = (math.sin(ang * 5.0) * 0.007 + math.cos(ang * 9.0) * 0.004) * s if si == 0 else 0.0
            rx = rxu * s + fold
            ry = (ryfu if sa >= 0 else rybu) * s + fold
            row.append(bm.verts.new((ca * rx * rgt, sa * ry * fwd, zu * s + hem_jag)))
        rings.append(row)

    for si in range(len(rings) - 1):
        v0, v1 = si / (len(rings) - 1), (si + 1) / (len(rings) - 1)
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            f = bm.faces.new((rings[si][k], rings[si][kn], rings[si + 1][kn], rings[si + 1][k]))
            f.material_index = 0
            f.smooth = True
            # Single clean wrap around circumference (no tight corduroy stripes!)
            f.loops[0][uv].uv = (k / n_seg, v0)
            f.loops[1][uv].uv = ((k + 1) / n_seg, v0)
            f.loops[2][uv].uv = ((k + 1) / n_seg, v1)
            f.loops[3][uv].uv = (k / n_seg, v1)

    def habit_ao(co, normal):
        ao = 1.0
        if co.z < 0.30 * s:
            ao *= 0.72 + 0.28 * max(0.0, co.z / (0.30 * s))
        if abs(co.z - 1.072 * s) < 0.06 * s:
            ao *= 0.80  # belt cinch crease shadow
        return ao

    obj = finalize_mesh(
        "Hermit_Habit", bm, [mats["habit_wool"]],
        subsurf_levels=0, solidify_thickness=0.011 * s, solidify_offset=0.25,
        ao_bias_fn=habit_ao,
    )
    bind_and_weight(obj, arm_obj, joints, domain="HABIT")


def build_scapular(spec, joints, mats, arm_obj):
    """Iconic long darker-wool monastic scapular panels draping front & back CLEAR outside habit folds."""
    s, fwd, rgt = joints["s"], joints["fwd"], joints["rgt"]
    cd = spec["chest_d"]

    # Front panel (+0.032 clearance beyond habit max vertical fold at every station!)
    bm_f = bmesh.new()
    uv_f = bm_f.loops.layers.uv.new("UVMap")
    front_st = [
        (0.160, 0.098, 0.236 * cd),
        (0.380, 0.095, 0.218 * cd),
        (0.640, 0.092, 0.198 * cd),
        (0.880, 0.088, 0.178 * cd),
        (1.072, 0.080, 0.146 * cd),  # cinched cleanly beneath cincture!
        (1.220, 0.084, 0.168 * cd),
        (1.360, 0.088, 0.172 * cd),
        (1.465, 0.086, 0.148 * cd),
    ]
    n_u = 12
    fgrid = []
    for si, (zu, hw_s, yf_s) in enumerate(front_st):
        row = []
        for iu in range(n_u):
            tu = (iu / (n_u - 1) - 0.5) * 2.0
            curve = (1.0 - 0.12 * tu * tu)
            wave = math.sin(tu * math.pi * 2.0) * 0.003 * (1.0 - si / 7.0) * s
            x = tu * hw_s * s * rgt
            y = (yf_s * curve * s + wave) * fwd
            row.append(bm_f.verts.new((x, y, zu * s)))
        fgrid.append(row)
    for si in range(len(fgrid) - 1):
        for iu in range(n_u - 1):
            f = bm_f.faces.new((fgrid[si][iu], fgrid[si][iu + 1], fgrid[si + 1][iu + 1], fgrid[si + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_f].uv = (iu / (n_u - 1) * 0.65, si / (len(fgrid) - 1))
            f.loops[1][uv_f].uv = ((iu + 1) / (n_u - 1) * 0.65, si / (len(fgrid) - 1))
            f.loops[2][uv_f].uv = ((iu + 1) / (n_u - 1) * 0.65, (si + 1) / (len(fgrid) - 1))
            f.loops[3][uv_f].uv = (iu / (n_u - 1) * 0.65, (si + 1) / (len(fgrid) - 1))
    obj_f = finalize_mesh(
        "Hermit_ScapularFront", bm_f, [mats["scapular_wool"]],
        subsurf_levels=0, solidify_thickness=0.009 * s, solidify_offset=0.85,
    )
    bind_and_weight(obj_f, arm_obj, joints, domain="HABIT")

    # Back panel (weighted to CloakTop/Mid/Hem for subtle hilltop wind sway!)
    bm_b = bmesh.new()
    uv_b = bm_b.loops.layers.uv.new("UVMap")
    back_st = [
        (0.160, 0.106, -0.246 * cd),
        (0.380, 0.102, -0.228 * cd),
        (0.640, 0.096, -0.206 * cd),
        (0.880, 0.090, -0.184 * cd),
        (1.072, 0.082, -0.140 * cd),
        (1.220, 0.088, -0.158 * cd),
        (1.360, 0.094, -0.162 * cd),
        (1.465, 0.092, -0.142 * cd),
    ]
    bgrid = []
    for si, (zu, hw_s, yb_s) in enumerate(back_st):
        row = []
        for iu in range(n_u):
            tu = (iu / (n_u - 1) - 0.5) * 2.0
            curve = (1.0 - 0.12 * tu * tu)
            wave = math.sin(tu * math.pi * 2.5 + si * 0.4) * 0.004 * (1.0 - si / 7.0) * s
            x = tu * hw_s * s * rgt
            y = (yb_s * curve * s - wave) * fwd
            row.append(bm_b.verts.new((x, y, zu * s)))
        bgrid.append(row)
    for si in range(len(bgrid) - 1):
        for iu in range(n_u - 1):
            f = bm_b.faces.new((bgrid[si][iu], bgrid[si][iu + 1], bgrid[si + 1][iu + 1], bgrid[si + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_b].uv = (iu / (n_u - 1) * 0.65, si / (len(bgrid) - 1))
            f.loops[1][uv_b].uv = ((iu + 1) / (n_u - 1) * 0.65, si / (len(bgrid) - 1))
            f.loops[2][uv_b].uv = ((iu + 1) / (n_u - 1) * 0.65, (si + 1) / (len(bgrid) - 1))
            f.loops[3][uv_b].uv = (iu / (n_u - 1) * 0.65, (si + 1) / (len(bgrid) - 1))
    obj_b = finalize_mesh(
        "Hermit_ScapularBack", bm_b, [mats["scapular_wool"]],
        subsurf_levels=0, solidify_thickness=0.009 * s, solidify_offset=0.85,
    )
    bind_and_weight(obj_b, arm_obj, joints, domain="SCAPULAR_BACK")


def build_lowered_cowl(spec, joints, mats, arm_obj):
    """Monastic shoulder cape/mozetta + deeply pleated lowered hood + ornate Triskell bronze brooch."""
    s, fwd, rgt, hs, sw = joints["s"], joints["fwd"], joints["rgt"], spec["head_scale"], spec["shoulder_w"]
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")

    # 1. Shoulder mantle / mozetta wrapping cleanly over deltoids & chest
    shawl_st = [
        (1.335, 0.244 * sw, 0.172, 0.178, -0.006, 1.0),
        (1.400, 0.236 * sw, 0.168, 0.172, -0.004, 0.90),
        (1.462, 0.214 * sw, 0.150, 0.154, -0.002, 0.80),
        (1.516, 0.146 * hs, 0.128, 0.132, 0.002, 0.85),
        (1.572, 0.118 * hs, 0.116, 0.124, 0.004, 0.65),
    ]
    n_col = 30
    rings = []
    for si, (zu, rxu, ryfu, rybu, yo, fm) in enumerate(shawl_st):
        row = []
        for k in range(n_col):
            ang = (k / n_col) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            fold = (math.sin(ang * 5.0 + si * 0.7) * 0.009 + math.cos(ang * 9.0) * 0.004) * fm * s
            z_drape = -0.036 * s * (1.0 - si / 4.0) * (max(0.0, sa) ** 1.6 * 0.9 + max(0.0, -sa) ** 1.4 * 0.95)
            x = ca * (rxu * s + fold) * rgt
            y = (sa * ((ryfu if sa >= 0 else rybu) * s + fold) + yo * s) * fwd
            row.append(bm.verts.new((x, y, zu * s + z_drape)))
        rings.append(row)
    for si in range(len(rings) - 1):
        for k in range(n_col):
            kn = (k + 1) % n_col
            f = bm.faces.new((rings[si][k], rings[si][kn], rings[si + 1][kn], rings[si + 1][k]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv].uv = (k / n_col, si / 4.0)
            f.loops[1][uv].uv = ((k + 1) / n_col, si / 4.0)
            f.loops[2][uv].uv = ((k + 1) / n_col, (si + 1) / 4.0)
            f.loops[3][uv].uv = (k / n_col, (si + 1) / 4.0)

    # 2. Thick rolled collar lip around neck front so beard drapes cleanly over it
    col_pts = [
        Vector((math.cos(k / 22.0 * 2.0 * math.pi) * 0.120 * hs * s * rgt,
                (math.sin(k / 22.0 * 2.0 * math.pi) * 0.114 - 0.006) * hs * s * fwd,
                (1.564 + 0.012 * math.sin(k / 22.0 * 4.0 * math.pi)) * s))
        for k in range(23)
    ]
    _add_tube(bm, col_pts, [0.026 * s] * 23, n_seg=7, oval_b=0.72, mat_index=0, cap_start=False, cap_end=False, uv_layer=uv, uv_v_scale=1.5)

    # 3. Generously pleated lowered hood resting down behind neck & shoulder blades
    n_u, n_v = 24, 12
    cgrid = []
    for iv in range(n_v):
        tv = iv / (n_v - 1)
        row = []
        for iu in range(n_u):
            tu = iu / (n_u - 1)
            ang = (tu - 0.5) * math.pi * 1.32
            rad_x = (0.132 + 0.056 * math.sin(tv * math.pi)) * hs * (1.0 - 0.48 * (tv ** 2.0))
            rad_y = (0.122 + 0.124 * tv) * hs
            pleat = (math.sin(tv * math.pi * 3.8 + tu * 7.5) * 0.012 + math.cos(tu * 11.0) * 0.004) * s
            x = math.sin(ang) * rad_x * s * rgt
            y = (-math.cos(ang) * rad_y - 0.028 * tv) * s * fwd + pleat * 0.45 * fwd
            z = (1.608 - tv * 0.255 + math.sin(tv * math.pi) * 0.036 + abs(tu - 0.5) * 0.022) * s
            row.append(bm.verts.new((x, y, z)))
        cgrid.append(row)
    for iv in range(n_v - 1):
        for iu in range(n_u - 1):
            f = bm.faces.new((cgrid[iv][iu], cgrid[iv][iu + 1], cgrid[iv + 1][iu + 1], cgrid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv].uv = (iu / (n_u - 1), iv / (n_v - 1))
            f.loops[1][uv].uv = ((iu + 1) / (n_u - 1), iv / (n_v - 1))
            f.loops[2][uv].uv = ((iu + 1) / (n_u - 1), (iv + 1) / (n_v - 1))
            f.loops[3][uv].uv = (iu / (n_u - 1), (iv + 1) / (n_v - 1))

    def cowl_ao(co, normal):
        inward = Vector((0.0, -0.05 * fwd * s, 1.56 * s)) - co
        if inward.length > 1e-4 and normal.dot(inward.normalized()) > 0.30 and co.z > 1.44 * s:
            return 0.46
        return 1.0

    obj = finalize_mesh(
        "Hermit_Cowl", bm, [mats["cowl_wool"], mats["hood_void"]],
        subsurf_levels=0, solidify_thickness=0.012 * s, solidify_offset=0.35,
        ao_bias_fn=cowl_ao,
    )
    bind_and_weight(obj, arm_obj, joints, domain="COWL")

    # 4. Ornate circular bronze Triskell cloak brooch clasp (centered UV [0..1] on celtic_bronze_ornate!)
    bm_br = bmesh.new()
    uv_br = bm_br.loops.layers.uv.new("UVMap")
    br_c = Vector((0.0, 0.180 * fwd * s, 1.440 * s))
    br_r = 0.036 * s
    br_t = 0.008 * s
    n_seg = 18
    front_v = []
    back_v = []
    for k in range(n_seg):
        ang = (k / n_seg) * 2.0 * math.pi
        ca, sa = math.cos(ang), math.sin(ang)
        front_v.append(bm_br.verts.new((br_c.x + ca * br_r * rgt, br_c.y + br_t * fwd, br_c.z + sa * br_r)))
        back_v.append(bm_br.verts.new((br_c.x + ca * br_r * rgt, br_c.y - br_t * fwd, br_c.z + sa * br_r)))
    fc = bm_br.verts.new((br_c.x, br_c.y + br_t * 1.25 * fwd, br_c.z))
    for k in range(n_seg):
        kn = (k + 1) % n_seg
        a0, a1 = (k / n_seg) * 2.0 * math.pi, (kn / n_seg) * 2.0 * math.pi
        f = bm_br.faces.new((front_v[k], front_v[kn], fc))
        f.material_index = 0
        f.smooth = True
        f.loops[0][uv_br].uv = (0.5 + math.cos(a0) * 0.49, 0.5 + math.sin(a0) * 0.49)
        f.loops[1][uv_br].uv = (0.5 + math.cos(a1) * 0.49, 0.5 + math.sin(a1) * 0.49)
        f.loops[2][uv_br].uv = (0.5, 0.5)
        fs = bm_br.faces.new((back_v[k], back_v[kn], front_v[kn], front_v[k]))
        fs.material_index = 0
        fs.smooth = True
        for lp in fs.loops:
            lp[uv_br].uv = (0.5, 0.96)
    brooch_obj = finalize_mesh("Hermit_CowlBrooch", bm_br, [mats["medallion"]], subsurf_levels=0)
    bind_and_weight(brooch_obj, arm_obj, joints, rigid_bone="Chest")


def _add_celtic_cross(bm, center, normal_dir, up_dir, scale_m, mat_idx):
    """Builds a sculpted ringed Breton Celtic cross centered at `center`."""
    n = normal_dir.normalized()
    u = (up_dir - n * up_dir.dot(n)).normalized()
    r = u.cross(n).normalized()
    h = 0.118 * scale_m
    w = 0.076 * scale_m
    t = 0.010 * scale_m

    def add_box(off_u, off_r, sz_u, sz_r, sz_n):
        M_rot = Matrix((
            (r.x * sz_r, u.x * sz_u, n.x * sz_n, center.x + u.x * off_u + r.x * off_r),
            (r.y * sz_r, u.y * sz_u, n.y * sz_n, center.y + u.y * off_u + r.y * off_r),
            (r.z * sz_r, u.z * sz_u, n.z * sz_n, center.z + u.z * off_u + r.z * off_r),
            (0.0, 0.0, 0.0, 1.0),
        ))
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=M_rot)
        for v in ret["verts"]:
            for f in v.link_faces:
                f.material_index = mat_idx
                f.smooth = False

    # Vertical shaft & slightly flared horizontal crossbar (upper intersection)
    cross_u = h * 0.16
    add_box(0.0, 0.0, h, 0.015 * scale_m, t)
    add_box(cross_u, 0.0, 0.015 * scale_m, w, t)
    # Flared Breton cross tips
    add_box(h * 0.50, 0.0, 0.012 * scale_m, 0.025 * scale_m, t * 1.15)
    add_box(-h * 0.50, 0.0, 0.012 * scale_m, 0.026 * scale_m, t * 1.15)
    add_box(cross_u, w * 0.50, 0.025 * scale_m, 0.012 * scale_m, t * 1.15)
    add_box(cross_u, -w * 0.50, 0.025 * scale_m, 0.012 * scale_m, t * 1.15)
    # Nimbus ring encircling the intersection
    ring_c = center + u * cross_u
    r_pts = [
        ring_c + (r * math.cos(k / 16.0 * 2.0 * math.pi) + u * math.sin(k / 16.0 * 2.0 * math.pi)) * (0.024 * scale_m)
        for k in range(17)
    ]
    _add_tube(bm, r_pts, [0.0042 * scale_m] * 17, n_seg=6, mat_index=mat_idx, cap_start=False, cap_end=False)
    # Raised central boss
    ret_b = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.009 * scale_m, matrix=Matrix.Translation(ring_c + n * (0.004 * scale_m)))
    for v in ret_b["verts"]:
        for f in v.link_faces:
            f.material_index = mat_idx
            f.smooth = True


def build_cincture_and_rosary(spec, joints, mats, arm_obj):
    """Triple-coil knotted hemp cincture belt, hanging knotted Franciscan cords,
    16-bead antique brass rosary, ringed Breton Celtic cross, and belt lantern hanger."""
    s, fwd, rgt = joints["s"], joints["fwd"], joints["rgt"]
    ww, cd, hw = spec["waist_w"], spec["chest_d"], spec["hip_w"]

    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    M_ROPE, M_BRASS, M_IRON = 0, 1, 2

    # 1. Triple-coil knotted hemp rope cincture cinched over habit & scapular
    for dz, rad_m in ((-0.018, 1.01), (0.0, 1.03), (0.018, 1.00)):
        pts = [
            Vector((
                math.cos(k / 26.0 * 2.0 * math.pi) * (0.178 * ww * rad_m) * s * rgt,
                math.sin(k / 26.0 * 2.0 * math.pi) * (0.158 * cd * rad_m) * s * fwd,
                (1.072 + dz + 0.004 * math.sin(k / 26.0 * 6.0 * math.pi)) * s,
            ))
            for k in range(27)
        ]
        _add_tube(bm, pts, [0.0145 * s] * 27, n_seg=7, mat_index=M_ROPE, cap_start=False, cap_end=False, uv_layer=uv, uv_v_scale=5.0)

    # Central-right rope knot cluster + two hanging knotted rope tails
    knot_c = Vector((0.056 * s * rgt, 0.168 * cd * s * fwd, 1.064 * s))
    ret_k = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.025 * s, matrix=Matrix.Translation(knot_c) @ Matrix.Diagonal((1.25, 0.90, 0.95, 1.0)))
    for v in ret_k["verts"]:
        for f in v.link_faces:
            f.material_index = M_ROPE
            f.smooth = True
    for tx_off, z_end, knots_z in ((0.036, 0.56, (0.94, 0.80, 0.66)), (0.078, 0.63, (0.90, 0.77, 0.69))):
        tail_pts = _catmull_rom_sample([
            (tx_off * s * rgt, 0.168 * cd * s * fwd, 1.056 * s),
            ((tx_off + 0.006) * s * rgt, 0.184 * cd * s * fwd, 0.89 * s),
            ((tx_off + 0.012) * s * rgt, 0.198 * cd * s * fwd, 0.72 * s),
            ((tx_off + 0.010) * s * rgt, 0.208 * cd * s * fwd, z_end * s),
        ], 10)
        _add_tube(bm, tail_pts, [0.011 * s * (1.0 - 0.12 * (i / 9.0)) for i in range(10)], n_seg=6, mat_index=M_ROPE, uv_layer=uv)
        for kz in knots_z:
            t_k = max(0.0, min(1.0, (1.056 - kz) / (1.056 - z_end)))
            kp = tail_pts[min(len(tail_pts) - 1, int(round(t_k * (len(tail_pts) - 1))))]
            rk = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.0175 * s, matrix=Matrix.Translation(kp) @ Matrix.Diagonal((1.05, 1.0, 1.15, 1.0)))
            for v in rk["verts"]:
                for f in v.link_faces:
                    f.material_index = M_ROPE
                    f.smooth = True

    # 2. Hanging Brass Rosary & Ornate Ringed Breton Celtic Cross (left-front hip, crystal clear of lantern!)
    ros_anchor = Vector((-0.112 * s * rgt, 0.146 * cd * s * fwd, 1.052 * s))
    ros_mid_l = Vector((-0.160 * s * rgt, 0.142 * cd * s * fwd, 0.875 * s))
    ros_bot = Vector((-0.138 * s * rgt, 0.166 * cd * s * fwd, 0.735 * s))
    ros_mid_r = Vector((-0.098 * s * rgt, 0.166 * cd * s * fwd, 0.895 * s))
    loop_pts = _catmull_rom_sample([ros_anchor, ros_mid_l, ros_bot, ros_mid_r, ros_anchor], 20)
    _add_tube(bm, loop_pts, [0.0038 * s] * len(loop_pts), n_seg=5, mat_index=M_BRASS, cap_start=False, cap_end=False)
    for bi in range(1, 17):
        pt = loop_pts[int(round(bi / 17.0 * (len(loop_pts) - 1)))]
        rad_b = 0.0095 * s if (bi % 4 == 0) else 0.0068 * s
        rb = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=rad_b, matrix=Matrix.Translation(pt))
        for v in rb["verts"]:
            for f in v.link_faces:
                f.material_index = M_BRASS
                f.smooth = True

    # Drop cord from bottom bead loop to ringed Celtic cross
    cross_top = ros_bot + Vector((0.0, 0.012 * s * fwd, -0.048 * s))
    cross_c = cross_top + Vector((0.0, 0.008 * s * fwd, -0.068 * s))
    _add_tube(bm, [ros_bot, cross_top], [0.004 * s, 0.004 * s], n_seg=5, mat_index=M_BRASS)
    for dz_b in (-0.018, -0.036):
        rb = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.0075 * s, matrix=Matrix.Translation(ros_bot + Vector((0.0, 0.006 * s * fwd, dz_b * s))))
        for v in rb["verts"]:
            for f in v.link_faces:
                f.material_index = M_BRASS
                f.smooth = True
    cross_n = Vector((-0.42 * rgt, 0.90 * fwd, 0.08)).normalized()
    _add_celtic_cross(bm, cross_c, cross_n, Vector((0.0, 0.0, 1.0)), scale_m=1.18 * s, mat_idx=M_BRASS)

    # 3. Forged-iron belt hook loop & leather strap reaching out to `LanternSocket` (right hip)
    ls = joints["lantern_socket"]
    belt_r = Vector((0.180 * ww * s * rgt, 0.048 * s * fwd, 1.062 * s))
    _add_tube(bm, _catmull_rom_sample([belt_r, belt_r.lerp(ls, 0.45) + Vector((0.025 * s * rgt, 0.0, 0.015 * s)), ls + Vector((0.0, 0.0, 0.018 * s))], 8), [0.008 * s] * 8, n_seg=6, oval_b=0.55, mat_index=M_IRON)
    hk_pts = [
        belt_r + Vector((0.0, math.cos(k / 12.0 * 2.0 * math.pi) * 0.020 * s, math.sin(k / 12.0 * 2.0 * math.pi) * 0.020 * s))
        for k in range(13)
    ]
    _add_tube(bm, hk_pts, [0.0048 * s] * 13, n_seg=5, mat_index=M_BRASS, cap_start=False, cap_end=False)

    obj = finalize_mesh(
        "Hermit_CinctureAndRosary", bm, [mats["hemp_rope"], mats["brass"], mats["iron"]],
        subsurf_levels=0, uv_mode="box",
    )
    bind_and_weight(obj, arm_obj, joints, rigid_bone="Hips")


def build_storm_lantern(joints, mats, arm_obj):
    """Warm brass & forged-iron hexagonal storm lantern hanging from `LanternSocket`."""
    s = joints["s"]
    ls = joints["lantern_socket"]
    lc = ls + Vector((0.0, 0.0, -0.095 * s))

    bm = bmesh.new()
    M_IRON, M_BRASS, M_GLASS = 0, 1, 2
    n_bars = 6

    # Stepped hexagonal forged-iron chimney cap & vent collar
    bmesh.ops.create_cone(
        bm, cap_ends=True, segments=n_bars,
        radius1=0.068 * s, radius2=0.032 * s, depth=0.044 * s,
        matrix=Matrix.Translation(lc + Vector((0, 0, 0.088 * s))),
    )
    bmesh.ops.create_cone(
        bm, cap_ends=True, segments=n_bars,
        radius1=0.036 * s, radius2=0.018 * s, depth=0.032 * s,
        matrix=Matrix.Translation(lc + Vector((0, 0, 0.120 * s))),
    )
    # Brass base oil pan + rim flange
    ret_base = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=n_bars,
        radius1=0.052 * s, radius2=0.064 * s, depth=0.034 * s,
        matrix=Matrix.Translation(lc + Vector((0, 0, -0.086 * s))),
    )
    for v in ret_base["verts"]:
        for f in v.link_faces:
            f.material_index = M_BRASS
            f.smooth = True

    # Brass suspension bail hook & stem reaching straight to LanternSocket
    _add_tube(bm, [lc + Vector((0, 0, 0.132 * s)), ls + Vector((0, 0, 0.008 * s))], [0.0055 * s, 0.0055 * s], n_seg=6, mat_index=M_BRASS)
    ring_pts = [
        lc + Vector((math.cos(k / 14.0 * 2.0 * math.pi) * 0.025 * s, 0.0, 0.146 * s + math.sin(k / 14.0 * 2.0 * math.pi) * 0.025 * s))
        for k in range(15)
    ]
    _add_tube(bm, ring_pts, [0.0046 * s] * 15, n_seg=5, mat_index=M_BRASS, cap_start=False, cap_end=False)

    # 6 forged-iron vertical cage bars + middle protective band & brass top/bottom rings
    for k in range(n_bars):
        ang = (k / n_bars) * 2.0 * math.pi
        bx, by = math.cos(ang) * 0.056 * s, math.sin(ang) * 0.056 * s
        _add_tube(bm, [lc + Vector((bx, by, -0.072 * s)), lc + Vector((bx, by, 0.072 * s))], [0.0052 * s, 0.0052 * s], n_seg=5, mat_index=M_IRON)
    for zr, mi in ((-0.068, M_BRASS), (0.002, M_IRON), (0.068, M_BRASS)):
        rr = [
            lc + Vector((math.cos(k / 16.0 * 2.0 * math.pi) * 0.058 * s, math.sin(k / 16.0 * 2.0 * math.pi) * 0.058 * s, zr * s))
            for k in range(17)
        ]
        _add_tube(bm, rr, [0.0048 * s] * 17, n_seg=5, mat_index=mi, cap_start=False, cap_end=False)

    # Warm glowing amber storm-glass cylinder/bulb core (#f5bc62)
    ret_gl = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=14,
        radius1=0.042 * s, radius2=0.044 * s, depth=0.132 * s,
        matrix=Matrix.Translation(lc),
    )
    for v in ret_gl["verts"]:
        for f in v.link_faces:
            f.material_index = M_GLASS
            f.smooth = True

    obj = finalize_mesh(
        "HermitLanternMesh", bm, [mats["iron"], mats["brass"], mats["amber_glass"]],
        subsurf_levels=0, uv_mode="box",
    )
    parent_to_bone_world(obj, arm_obj, "LanternSocket")
    return obj


def build_pilgrim_staff(joints, mats, arm_obj, staff_up_rest, grip_height_idle):
    """Weathered crooked Breton ash pilgrim staff aligned strictly VERTICAL in posed Idle Hand_R."""
    s, fwd, rgt = joints["s"], joints["fwd"], joints["rgt"]
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    M_WOOD, M_IRON, M_BRASS, M_LEATHER = 0, 1, 2, 3

    grip = joints["weapon_socket"]
    up_v = staff_up_rest.normalized()
    out_v = Vector((rgt, 0.0, 0.0))
    if abs(out_v.dot(up_v)) > 0.9:
        out_v = Vector((0.0, fwd, 0.0))
    out_v = (out_v - up_v * out_v.dot(up_v)).normalized()
    fwd_v = up_v.cross(out_v).normalized()
    if fwd_v.dot(Vector((0.0, fwd, 0.0))) < 0:
        fwd_v = -fwd_v

    # Align staff bottom ferrule right near ground (z ≈ 0.01m) in Idle pose!
    len_below = max(0.75 * s, grip_height_idle - 0.012)
    len_above = 0.72 * s
    base_pt = grip - up_v * len_below
    top_pt = grip + up_v * len_above

    # Gently gnarled ash shaft
    ctrl = [
        base_pt,
        base_pt.lerp(grip, 0.45) + out_v * (0.008 * s),
        grip,
        grip.lerp(top_pt, 0.50) - fwd_v * (0.010 * s) + out_v * (0.006 * s),
        top_pt,
    ]
    pts = _catmull_rom_sample(ctrl, 20)
    rads = [0.0155 * s + 0.0045 * s * (i / 19.0) + 0.002 * s * math.sin(i * 0.9) for i in range(20)]
    _add_tube(bm, pts, rads, n_seg=8, mat_index=M_WOOD, uv_layer=uv, uv_v_scale=3.0, twist_rate=4.5, flute_amp=0.07, flute_freq=4)

    # Forged-iron grounded bottom ferrule
    _add_tube(bm, [base_pt - up_v * (0.004 * s), base_pt + up_v * (0.078 * s)], [0.014 * s, 0.019 * s], n_seg=8, mat_index=M_IRON)
    # Leather hand-grip wrap + brass framing collars
    _add_tube(bm, [grip - up_v * (0.088 * s), grip + up_v * (0.092 * s)], [0.0215 * s, 0.0225 * s], n_seg=8, mat_index=M_LEATHER)
    for boff in (-0.095, 0.098, len_above - 0.025):
        bp0 = grip + up_v * boff
        _add_tube(bm, [bp0, bp0 + up_v * (0.024 * s)], [0.0235 * s, 0.0235 * s], n_seg=8, mat_index=M_BRASS)

    # Shepherd/pilgrim curved wooden crook + small ringed bronze Celtic cross tucked inside the crook!
    crook_ctrl = [
        top_pt,
        top_pt + up_v * (0.105 * s) - fwd_v * (0.012 * s),
        top_pt + up_v * (0.185 * s) + fwd_v * (0.048 * s),
        top_pt + up_v * (0.155 * s) + fwd_v * (0.118 * s),
        top_pt + up_v * (0.088 * s) + fwd_v * (0.108 * s),
    ]
    c_pts = _catmull_rom_sample(crook_ctrl, 14)
    _add_tube(bm, c_pts, [0.0195 * s * (1.0 - 0.42 * (i / 13.0)) for i in range(14)], n_seg=8, mat_index=M_WOOD, uv_layer=uv)
    # Small brass terminal cap on crook tip
    ret_cap = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.014 * s, matrix=Matrix.Translation(c_pts[-1]))
    for v in ret_cap["verts"]:
        for f in v.link_faces:
            f.material_index = M_BRASS
            f.smooth = True
    # Suspended tiny ringed Celtic cross inside crook arch
    cx_pos = top_pt + up_v * (0.095 * s) + fwd_v * (0.052 * s)
    _add_tube(bm, [top_pt + up_v * (0.168 * s) + fwd_v * (0.052 * s), cx_pos + up_v * (0.042 * s)], [0.003 * s, 0.003 * s], n_seg=5, mat_index=M_BRASS)
    _add_celtic_cross(bm, cx_pos, out_v, up_v, scale_m=0.72 * s, mat_idx=M_BRASS)

    obj = finalize_mesh(
        "Hermit_PilgrimStaff", bm, [mats["staff_wood"], mats["iron"], mats["brass"], mats["boots_leather"]],
        subsurf_levels=0, uv_mode="box",
    )
    parent_to_bone_world(obj, arm_obj, "WeaponSocket")
    return obj


# =============================================================================
# CHARACTER-SPACE POSE & 3 CYCLIC BEZIER NLA CLIPS (`Idle`, `Talk`, `BellPrayer`)
# =============================================================================
class PoseHelper:
    def __init__(self, arm_obj, joints):
        self.arm_obj = arm_obj
        self.fwd, self.rgt, self.s = joints["fwd"], joints["rgt"], joints["s"]
        self.axis_R = Vector((self.rgt, 0.0, 0.0))
        self.axis_F = Vector((0.0, self.fwd, 0.0))
        self.axis_U = Vector((0.0, 0.0, 1.0))
        self.rest_rot = {}
        for pb in arm_obj.pose.bones:
            pb.rotation_mode = "QUATERNION"
            self.rest_rot[pb.name] = pb.bone.matrix_local.to_3x3().normalized()

    def reset(self):
        for pb in self.arm_obj.pose.bones:
            pb.location = (0, 0, 0)
            pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
            pb.scale = (1, 1, 1)

    def _apply(self, bname, M_char):
        pb = self.arm_obj.pose.bones[bname]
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

    def lantern_sway(self, pitch_fwd=0.0, roll_right=0.0):
        self._apply("LanternSocket", Matrix.Rotation(roll_right, 3, self.axis_F) @ Matrix.Rotation(-pitch_fwd, 3, self.axis_R))

    def keyframe_all(self, frame):
        for bn in DEFORM_BONES:
            pb = self.arm_obj.pose.bones[bn]
            pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
            if bn == "Hips":
                pb.keyframe_insert(data_path="location", frame=frame)
        self.arm_obj.pose.bones["LanternSocket"].keyframe_insert(data_path="rotation_quaternion", frame=frame)


def _create_action_nla(arm_obj, clip_name, joints, key_fn, frame_list):
    act = bpy.data.actions.new(name=clip_name)
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    arm_obj.animation_data.action = act
    ph = PoseHelper(arm_obj, joints)
    for fr, phase in frame_list:
        ph.reset()
        key_fn(ph, phase)
        ph.keyframe_all(fr)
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
    tr.mute = False
    arm_obj.animation_data.action = None
    return act


def _apply_idle_base_arm_r(ph, br=0.0, sway=0.0):
    """Places Hand_R clearly forward & outside hip lantern to hold vertical pilgrim staff."""
    ph.limb("Shoulder_R", abduct_out=0.0)
    ph.limb("UpperArm_R", swing_fwd=0.26 + 0.015 * br, abduct_out=0.04, twist_in=0.14)
    ph.limb("ForeArm_R", swing_fwd=0.68 + 0.015 * sway, abduct_out=-0.04)
    ph.limb("Hand_R", swing_fwd=-0.04)


def compute_staff_pose_info(arm_obj, joints):
    ph = PoseHelper(arm_obj, joints)
    ph.reset()
    ph.torso("Hips", lean_fwd=0.02)
    ph.torso("Spine", lean_fwd=0.03)
    ph.torso("Spine1", lean_fwd=0.03)
    ph.torso("Chest", lean_fwd=0.02)
    _apply_idle_base_arm_r(ph)
    bpy.context.view_layer.update()
    pb = arm_obj.pose.bones["Hand_R"]
    R_delta = (pb.matrix.to_3x3() @ pb.bone.matrix_local.to_3x3().transposed()).normalized()
    up_rest = (R_delta.transposed() @ Vector((0.0, 0.0, 1.0))).normalized()
    ws_world = arm_obj.matrix_world @ (pb.matrix @ (pb.bone.matrix_local.inverted() @ joints["weapon_socket"]))
    ls_world = arm_obj.matrix_world @ arm_obj.pose.bones["LanternSocket"].head
    sep = (ws_world - ls_world).length
    print(f"[LAYOUT] Hand_R/WeaponSocket world={tuple(round(v, 3) for v in ws_world)} | LanternSocket={tuple(round(v, 3) for v in ls_world)} | sep={sep:.3f}m")
    ph.reset()
    bpy.context.view_layer.update()
    return up_rest, ws_world.z


def build_hermit_anims(arm_obj, joints):
    """Creates exact 3 cyclic Bezier NLA clips:
      - `Idle`       (4.0s = 121 frames @ 30fps)
      - `Talk`       (3.6s = 109 frames @ 30fps)
      - `BellPrayer` (4.2s = 127 frames @ 30fps)
    """
    def pose_idle(ph, t):
        a = t * 2.0 * math.pi
        br = math.sin(a)
        sw = math.sin(a + 0.6)
        breeze = math.sin(a * 2.0 + 0.3)

        ph.set_hips_offset(dx_r=0.006 * sw, dz_u=0.002 + 0.003 * br)
        ph.torso("Hips", lean_fwd=0.02, turn_left=0.02 * sw, lean_right=0.008 * sw)
        ph.torso("Spine", lean_fwd=0.03 + 0.012 * br)
        ph.torso("Spine1", lean_fwd=0.03 + 0.014 * br)
        ph.torso("Chest", lean_fwd=0.02 + 0.016 * br, turn_left=-0.018 * sw)
        ph.torso("Neck", lean_fwd=0.01)
        ph.torso("Head", lean_fwd=-0.01 + 0.022 * br, turn_left=0.055 * math.sin(a - 0.2), lean_right=0.016 * sw)

        ph.limb("Thigh_L", swing_fwd=0.015, abduct_out=0.025)
        ph.limb("Shin_L", swing_fwd=-0.015)
        ph.limb("Thigh_R", swing_fwd=-0.012, abduct_out=0.025)
        ph.limb("Shin_R", swing_fwd=-0.012)

        _apply_idle_base_arm_r(ph, br=br, sway=sw)
        # Left hand resting calmly near left waist/rosary (tucked gracefully inward!)
        ph.limb("Shoulder_L", abduct_out=-0.06)
        ph.limb("UpperArm_L", swing_fwd=0.14 + 0.02 * br, abduct_out=-0.42, twist_in=0.26)
        ph.limb("ForeArm_L", swing_fwd=0.92 + 0.03 * br, abduct_out=-0.26, twist_in=0.28)
        ph.limb("Hand_L", swing_fwd=-0.12 + 0.04 * br)

        ph.limb("CloakTop", swing_fwd=-0.04 - 0.025 * breeze)
        ph.limb("CloakMid", swing_fwd=-0.06 - 0.045 * math.sin(a * 2.0 + 0.9))
        ph.limb("CloakHem", swing_fwd=-0.05 - 0.060 * math.sin(a * 2.0 + 1.6))
        ph.lantern_sway(pitch_fwd=0.055 * math.sin(a + 0.8), roll_right=0.070 * math.sin(a + 0.1))

    def pose_talk(ph, t):
        a = t * 2.0 * math.pi
        br = math.sin(a)
        g1 = math.sin(a * 2.0)
        g2 = math.sin(a * 3.0 + 0.6)
        nod = math.sin(a * 2.0 - 0.4)

        ph.set_hips_offset(dx_r=0.009 * br, dz_u=0.002 + 0.003 * br)
        ph.torso("Hips", lean_fwd=0.03, turn_left=0.03 * br)
        ph.torso("Spine", lean_fwd=0.045 + 0.014 * g1, turn_left=-0.03 * g1)
        ph.torso("Spine1", lean_fwd=0.040 + 0.016 * br, turn_left=0.05 * g1)
        ph.torso("Chest", lean_fwd=0.030 + 0.018 * br, turn_left=0.06 * g1)
        ph.torso("Neck", lean_fwd=0.01)
        ph.torso("Head", lean_fwd=0.02 + 0.055 * nod, turn_left=0.08 * math.sin(a + 0.3), lean_right=0.032 * g1)

        ph.limb("Thigh_L", swing_fwd=0.015, abduct_out=0.025)
        ph.limb("Shin_L", swing_fwd=-0.015)
        ph.limb("Thigh_R", swing_fwd=-0.012, abduct_out=0.025)
        ph.limb("Shin_R", swing_fwd=-0.012)

        _apply_idle_base_arm_r(ph, br=br * 0.8, sway=g1 * 0.6)
        # Measured forward monastic speech gesture (palm open toward listener, close to torso!)
        lift = 0.5 + 0.5 * g1
        ph.limb("Shoulder_L", abduct_out=-0.04)
        ph.limb("UpperArm_L", swing_fwd=0.46 + 0.22 * lift, abduct_out=-0.38, twist_in=0.22)
        ph.limb("ForeArm_L", swing_fwd=0.88 - 0.14 * g2, abduct_out=-0.22, twist_in=-0.22 * lift)
        ph.limb("Hand_L", swing_fwd=-0.24 - 0.10 * lift, abduct_out=0.06 * g2)

        ph.limb("CloakTop", swing_fwd=-0.05 - 0.03 * g1)
        ph.limb("CloakMid", swing_fwd=-0.07 - 0.05 * math.sin(a * 2.0 + 0.8))
        ph.limb("CloakHem", swing_fwd=-0.06 - 0.065 * math.sin(a * 2.0 + 1.5))
        ph.lantern_sway(pitch_fwd=0.065 * math.sin(a + 0.5), roll_right=0.085 * g1)

    def pose_bell_prayer(ph, t):
        a = t * 2.0 * math.pi
        wave = 0.5 - 0.5 * math.cos(a)  # smooth 0 -> 1 -> 0 reverent arc
        br = math.sin(a)
        breeze = math.sin(a * 2.0)

        ph.set_hips_offset(dx_r=0.004 * br, dz_u=0.001 + 0.003 * br)
        ph.torso("Hips", lean_fwd=0.02 + 0.02 * wave)
        ph.torso("Spine", lean_fwd=0.04 + 0.085 * wave)
        ph.torso("Spine1", lean_fwd=0.04 + 0.090 * wave + 0.015 * br)
        ph.torso("Chest", lean_fwd=0.03 + 0.065 * wave + 0.018 * br)
        ph.torso("Neck", lean_fwd=0.03 + 0.05 * wave - 0.05 * math.sin(a - 0.6))
        # Deep reverent head bow then solemn gaze up toward the bell sanctuary
        head_pitch = 0.18 * wave - 0.18 * max(0.0, math.sin(a - 1.1))
        ph.torso("Head", lean_fwd=head_pitch, turn_left=0.03 * math.sin(a), lean_right=0.018 * br)

        ph.limb("Thigh_L", swing_fwd=0.015, abduct_out=0.025)
        ph.limb("Shin_L", swing_fwd=-0.015)
        ph.limb("Thigh_R", swing_fwd=-0.012, abduct_out=0.025)
        ph.limb("Shin_R", swing_fwd=-0.012)

        # Steady pilgrim staff held close during prayer
        ph.limb("Shoulder_R", abduct_out=0.0)
        ph.limb("UpperArm_R", swing_fwd=0.25 + 0.04 * wave, abduct_out=0.04, twist_in=0.14)
        ph.limb("ForeArm_R", swing_fwd=0.70 + 0.05 * wave, abduct_out=-0.06)
        ph.limb("Hand_R", swing_fwd=-0.04)

        # Left hand drawn reverently OVER heart/chest/Triskell brooch!
        ph.limb("Shoulder_L", abduct_out=-0.08)
        ph.limb("UpperArm_L", swing_fwd=0.42 + 0.24 * wave, abduct_out=-0.52 - 0.08 * wave, twist_in=0.32)
        ph.limb("ForeArm_L", swing_fwd=1.22 + 0.18 * wave, abduct_out=-0.34, twist_in=0.35)
        ph.limb("Hand_L", swing_fwd=-0.16, abduct_out=-0.08 * wave)

        ph.limb("CloakTop", swing_fwd=-0.05 - 0.04 * wave - 0.02 * breeze)
        ph.limb("CloakMid", swing_fwd=-0.08 - 0.05 * wave - 0.04 * math.sin(a * 2.0 + 0.8))
        ph.limb("CloakHem", swing_fwd=-0.07 - 0.06 * wave - 0.055 * math.sin(a * 2.0 + 1.5))
        ph.lantern_sway(pitch_fwd=0.090 * math.sin(a + 0.7), roll_right=0.065 * math.sin(a + 0.2))

    # 30 fps: Idle 4.0s (121f), Talk 3.6s (109f), BellPrayer 4.2s (127f)
    acts = {
        "Idle": _create_action_nla(arm_obj, "Idle", joints, pose_idle, [(1 + i * 6, i / 20.0) for i in range(21)]),
        "Talk": _create_action_nla(arm_obj, "Talk", joints, pose_talk, [(1 + i * 6, i / 18.0) for i in range(19)]),
        "BellPrayer": _create_action_nla(arm_obj, "BellPrayer", joints, pose_bell_prayer, [(1 + i * 6, i / 21.0) for i in range(22)]),
    }
    return acts


# =============================================================================
# EXPORT, GLTF2 VERIFICATION & 6-PANEL COMPOSITE DIAGNOSTIC PREVIEW
# =============================================================================
def _export_and_verify(spec, arm_obj, joints):
    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        total_tris += sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
        if any(m.type == "ARMATURE" for m in obj.modifiers):
            unskinned = sum(1 for v in obj.data.vertices if len(v.groups) == 0)
            if unskinned > 0:
                raise RuntimeError(f"[{spec['id']}] {obj.name} has {unskinned} unskinned verts!")

    # Measure grounded bounds in Idle frame 1
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for tr in arm_obj.animation_data.nla_tracks:
        tr.mute = (tr.name != "Idle")
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    z_min_pose, z_max_pose = 999.0, -999.0
    staff_z_min = 999.0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        ev = obj.evaluated_get(depsgraph)
        me = ev.to_mesh()
        for v in me.vertices:
            wz = (ev.matrix_world @ v.co).z
            z_min_pose = min(z_min_pose, wz)
            z_max_pose = max(z_max_pose, wz)
            if obj.name == "Hermit_PilgrimStaff":
                staff_z_min = min(staff_z_min, wz)
        ev.to_mesh_clear()

    for tr in arm_obj.animation_data.nla_tracks:
        tr.mute = False
    PoseHelper(arm_obj, joints).reset()
    bpy.context.view_layer.update()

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

    size_mb = os.path.getsize(OUT_GLB) / (1024.0 * 1024.0)
    with open(OUT_GLB, "rb") as f:
        magic, version, _ = struct.unpack("<4sII", f.read(12))
        assert magic == b"glTF" and version == 2
        jlen, _ = struct.unpack("<II", f.read(8))
        g = json.loads(f.read(jlen).decode("utf-8"))

    node_names = {n.get("name", "") for n in g.get("nodes", [])}
    missing_bones = [b for b in DEFORM_BONES + SOCKET_BONES if b not in node_names]
    anim_names = [a.get("name", "") for a in g.get("animations", [])]
    missing_clips = [c for c in EXPECTED_CLIPS if c not in anim_names]
    img_mimes = sorted(set(im.get("mimeType", "") for im in g.get("images", [])))
    has_color0 = all("COLOR_0" in p.get("attributes", {}) for m in g.get("meshes", []) for p in m.get("primitives", []))
    glass_mats = [m for m in g.get("materials", []) if "AmberGlass" in m.get("name", "")]
    has_emissive_glass = bool(glass_mats and sum(glass_mats[0].get("emissiveFactor", [0, 0, 0])) > 0.5)

    # Confirm staged face_ronan_roughness strictly >= 188
    r_arr = np.asarray(Image.open(os.path.join(TEX_OPT_DIR, "face_ronan_roughness.png")).convert("L"), dtype=np.uint8)
    face_rough_min = int(r_arr.min())

    rep = {
        "file": os.path.basename(OUT_GLB),
        "size_mb": round(size_mb, 3),
        "tris": total_tris,
        "bones_expected": len(DEFORM_BONES) + len(SOCKET_BONES),
        "missing_bones": missing_bones,
        "images": len(g.get("images", [])),
        "image_mimes": img_mimes,
        "extensions_used": g.get("extensionsUsed", []),
        "clips": anim_names,
        "missing_clips": missing_clips,
        "has_color0": has_color0,
        "has_emissive_glass": has_emissive_glass,
        "face_ronan_rough_min": face_rough_min,
        "pose_y_range": [round(z_min_pose, 3), round(z_max_pose, 3)],
        "staff_idle_y_min": round(staff_z_min, 3),
        "ok": (
            (not missing_bones)
            and (not missing_clips)
            and (len(anim_names) == 3)
            and (img_mimes == ["image/webp"])
            and has_color0
            and has_emissive_glass
            and (face_rough_min >= 188)
        ),
    }
    print(f"[VERIFY] {spec['id']}: {json.dumps(rep)}")
    if not rep["ok"]:
        raise RuntimeError(f"Hermit verification failed: {rep}")
    return rep


def _setup_preview_scene(joints):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 28
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.render.resolution_x = 560
    scene.render.resolution_y = 640
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("HermitPreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.14, 0.15, 0.18, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    fwd, rgt = joints["fwd"], joints["rgt"]
    for name, loc, energy, color, sz in (
        ("KeyHill", (2.0 * rgt, 2.5 * fwd, 2.4), 260.0, (1.0, 0.90, 0.74), 1.6),
        ("FillMist", (-2.2 * rgt, 1.9 * fwd, 2.0), 145.0, (0.76, 0.85, 0.98), 2.1),
        ("RimBack", (-1.1 * rgt, -2.5 * fwd, 2.2), 185.0, (0.90, 0.86, 0.80), 1.4),
    ):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy, ld.color, ld.size = energy, color, sz
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = (Vector((0.0, 0.0, 1.0)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    # Warm point light tucked inside lantern for dramatic preview glow
    ls = joints["lantern_socket"]
    pl = bpy.data.lights.new("LanternGlow", type="POINT")
    pl.energy = 12.0
    pl.color = srgb_hex_to_linear("#f5bc62")
    pl.shadow_soft_size = 0.08
    po = bpy.data.objects.new("LanternGlow", pl)
    bpy.context.collection.objects.link(po)
    po.location = ls + Vector((0.0, 0.0, -0.09))

    cd = bpy.data.cameras.new("HermitCam")
    co = bpy.data.objects.new("HermitCam", cd)
    bpy.context.collection.objects.link(co)
    scene.camera = co
    return co, cd


def render_preview_sheet(arm_obj, joints):
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    co, cd = _setup_preview_scene(joints)
    scene = bpy.context.scene
    fwd, rgt = joints["fwd"], joints["rgt"]

    views = [
        ("idle_front", "Idle", 1, (0.85 * rgt, 2.75 * fwd, 1.15), (0.0, 0.0, 0.90), 38.0, "Idle Front 3/4"),
        ("face_close", "Idle", 1, (0.28 * rgt, 0.82 * fwd, 1.66), (0.0, 0.06 * fwd, 1.62), 62.0, "Face Ronan Close-up"),
        ("back_threeq", "Idle", 1, (-1.10 * rgt, -2.55 * fwd, 1.24), (0.0, 0.0, 0.94), 38.0, "Rear 3/4 (Lowered Cowl)"),
        ("talk_pose", "Talk", 19, (0.95 * rgt, 2.70 * fwd, 1.18), (0.0, 0.0, 0.94), 38.0, "Talk Gesture (f19)"),
        ("prayer_pose", "BellPrayer", 55, (0.95 * rgt, 2.75 * fwd, 1.18), (0.0, 0.0, 0.96), 38.0, "BellPrayer (f55)"),
        ("waist_detail", "Idle", 1, (0.38 * rgt, 1.12 * fwd, 0.94), (0.05 * rgt, 0.08 * fwd, 0.84), 52.0, "Lantern, Rosary & Cross"),
    ]

    tiles = []
    for key, clip_name, frame, loc, tgt, lens, label in views:
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = (tr.name != clip_name)
        scene.frame_set(frame)
        bpy.context.view_layer.update()
        cd.lens = lens
        co.location = loc
        co.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        out_p = os.path.join(PREVIEW_DIR, f"{key}.png")
        scene.render.filepath = out_p
        bpy.ops.render.render(write_still=True)
        tiles.append((out_p, label))

    # Restore NLA tracks unmuted
    for tr in arm_obj.animation_data.nla_tracks:
        tr.mute = False

    w, h = 560, 640
    sheet = Image.new("RGB", (w * 3, h * 2), (22, 22, 26))
    draw = ImageDraw.Draw(sheet)
    for idx, (p, label) in enumerate(tiles):
        im = Image.open(p).convert("RGB").resize((w, h), Image.Resampling.LANCZOS)
        ox, oy = (idx % 3) * w, (idx // 3) * h
        sheet.paste(im, (ox, oy))
        draw.rectangle([ox + 8, oy + 8, ox + 260, oy + 34], fill=(16, 18, 22))
        draw.text((ox + 16, oy + 15), label, fill=(240, 226, 198))
    sheet.save(PREVIEW_OUT, format="PNG")
    print(f"[PREVIEW] Saved 6-panel Frère Ronan preview sheet -> {PREVIEW_OUT}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--render-preview", action="store_true")
    args = parser.parse_args(argv)

    tex_map = prepare_hermit_textures()
    print(f"[HERMIT] Staged {len(tex_map)} PBR maps (incl. face_ronan, roughness >= 188) in {TEX_OPT_DIR}")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 127

    mats = build_hermit_materials(tex_map)
    joints = compute_joints(HERMIT_SPEC)
    arm_obj = build_armature(HERMIT_SPEC["id"], joints)

    staff_up_rest, grip_h_idle = compute_staff_pose_info(arm_obj, joints)

    body = build_hermit_body(HERMIT_SPEC, joints, mats)
    bind_and_weight(body, arm_obj, joints, domain="BODY")
    build_tonsure_and_beard(HERMIT_SPEC, joints, mats, arm_obj)
    build_monastic_habit(HERMIT_SPEC, joints, mats, arm_obj)
    build_scapular(HERMIT_SPEC, joints, mats, arm_obj)
    build_lowered_cowl(HERMIT_SPEC, joints, mats, arm_obj)
    build_cincture_and_rosary(HERMIT_SPEC, joints, mats, arm_obj)
    build_storm_lantern(joints, mats, arm_obj)
    build_pilgrim_staff(joints, mats, arm_obj, staff_up_rest, grip_h_idle)

    build_hermit_anims(arm_obj, joints)
    _export_and_verify(HERMIT_SPEC, arm_obj, joints)

    if args.render_preview:
        render_preview_sheet(arm_obj, joints)


if __name__ == "__main__":
    main()
