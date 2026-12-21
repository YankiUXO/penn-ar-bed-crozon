#!/usr/bin/env python3
"""
PENN-AR-BED : LE VOILE D'YS — V9 Studio Character Pipeline (Blender 4.0 bpy)
=============================================================================
High-craft procedural Catmull-Clark SubSurf sculpting, true sculpted faces with
canonical 1024px portrait UV mapping, 5-fingered gripping hands, fold-over cuffed
boots with stitched soles & ankle straps, concept-art-faithful Breton outfits,
embedded hip lanterns, baked vertex cavity AO (COLOR_0), 24-bone unified armature
(+ 3 socket bones), class-unique Bezier NLA animation libraries (11 clips per
hero, 4 clips for Yann), 1024px WebP glTF 2.0 export, and 4-view Cycles previews.

  1. public/models/hero_garde_menhir.glb   (1.92m, faces -Z in glTF / +Y in Blender)
  2. public/models/hero_passeur_ecume.glb  (1.86m, faces -Z in glTF / +Y in Blender)
  3. public/models/hero_barde_tisseur.glb  (1.84m, faces -Z in glTF / +Y in Blender)
  4. public/models/hero_ombrier_yeun.glb   (1.90m, faces -Z in glTF / +Y in Blender)
  5. public/models/npc_yann.glb            (1.86m, faces +Z in glTF / -Y in Blender)

Usage:
  blender -b --python scripts/blender_build_characters.py -- [--only NAME] [--render-preview] [--format WEBP|JPEG]
"""

import os
import sys
import math
import json
import struct
import argparse

import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion, Euler

try:
    from PIL import Image
    HAS_PIL = True
except ImportError:
    HAS_PIL = False

# =============================================================================
# PATHS & CONFIGURATION (isolated from @katell-blender cache/previews!)
# =============================================================================
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "models")
TEX_SRC_DIR = "/tmp/pab_char_pbr_textures"
TEX_OPT_DIR = "/tmp/pab_char_pbr_opt_heroes"
PREVIEW_DIR = "/tmp/pab_blender_previews_heroes"

# V9 1024px WebP packing targets (~3.5-5.5 MB crisp GLBs, no double-lossy pass!)
ALBEDO_SIZE = 1024
NORMAL_SIZE = 1024
ORM_SIZE = 512
EMISSIVE_SIZE = 512
DEFAULT_EXPORT_FORMAT = "WEBP"
EXPORT_IMAGE_QUALITY = 88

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

HERO_CLIPS = [
    "Idle", "Walk", "Run", "BattleIdle", "Attack", "SkillCast",
    "Parry", "Dodge", "Hurt", "Ritual", "Row",
]

YANN_CLIPS = [
    "IdleWary", "IdleTrusting", "IdleHostile", "TalkGesture",
]

# =============================================================================
# ARCHETYPE PROPORTIONS & ANATOMICAL BUILD SPECS
# =============================================================================
# Blender (X, Y, Z) -> glTF (X, Z, -Y):
#   - Heroes face +Y in Blender (fwd = +1) -> -Z in Three.js. Right = +X, Left = -X.
#   - Yann faces -Y in Blender (fwd = -1) -> +Z in Three.js. Right = -X (viewer-left), Left = +X.
ARCHETYPES = {
    "hero_garde_menhir": {
        "kind": "garde",
        "height": 1.92,
        "fwd": 1.0,
        "shoulder_w": 1.19,
        "chest_w": 1.17,
        "chest_d": 1.15,
        "waist_w": 1.09,
        "hip_w": 1.08,
        "limb_r": 1.15,
        "head_scale": 1.00,
    },
    "hero_passeur_ecume": {
        "kind": "passeur",
        "height": 1.86,
        "fwd": 1.0,
        "shoulder_w": 1.04,
        "chest_w": 1.01,
        "chest_d": 0.99,
        "waist_w": 0.94,
        "hip_w": 0.98,
        "limb_r": 0.98,
        "head_scale": 1.00,
    },
    "hero_barde_tisseur": {
        "kind": "barde",
        "height": 1.84,
        "fwd": 1.0,
        "shoulder_w": 0.96,
        "chest_w": 0.94,
        "chest_d": 0.93,
        "waist_w": 0.90,
        "hip_w": 0.96,
        "limb_r": 0.92,
        "head_scale": 0.99,
    },
    "hero_ombrier_yeun": {
        "kind": "ombrier",
        "height": 1.90,
        "fwd": 1.0,
        "shoulder_w": 0.94,
        "chest_w": 0.90,
        "chest_d": 0.90,
        "waist_w": 0.85,
        "hip_w": 0.91,
        "limb_r": 0.87,
        "head_scale": 1.00,
    },
    "npc_yann": {
        "kind": "yann",
        "height": 1.86,
        "fwd": -1.0,
        "shoulder_w": 1.09,
        "chest_w": 1.10,
        "chest_d": 1.11,
        "waist_w": 1.08,
        "hip_w": 1.04,
        "limb_r": 1.04,
        "head_scale": 1.02,
    },
}


# =============================================================================
# TEXTURE OPTIMIZATION & PBR MATERIAL FACTORY
# =============================================================================
def prepare_optimized_textures():
    """Resizes source 1024px PBR PNGs into lossless PNG staging cache (no double-lossy before WebP/JPEG export)."""
    os.makedirs(TEX_OPT_DIR, exist_ok=True)
    if not os.path.isdir(TEX_SRC_DIR):
        print(f"[WARN] Texture source dir missing: {TEX_SRC_DIR}")
        return {}

    tex_map = {}
    for fname in sorted(os.listdir(TEX_SRC_DIR)):
        if not fname.lower().endswith(".png") or fname.startswith("_contact"):
            continue
        src = os.path.join(TEX_SRC_DIR, fname)
        stem = fname[:-4]

        if stem.endswith("_albedo"):
            size, mode = ALBEDO_SIZE, "RGB"
        elif stem.endswith("_normal"):
            size, mode = NORMAL_SIZE, "RGB"
        elif stem.endswith("_emissive"):
            size, mode = EMISSIVE_SIZE, "RGB"
        elif stem.endswith("_roughness") or stem.endswith("_metallic"):
            size, mode = ORM_SIZE, "L"
        else:
            continue

        dst = os.path.join(TEX_OPT_DIR, stem + ".png")
        if HAS_PIL:
            is_face_rough = stem.startswith("face_") and stem.endswith("_roughness")
            need_gen = is_face_rough or (not os.path.exists(dst)) or (os.path.getmtime(src) > os.path.getmtime(dst))
            if need_gen:
                img = Image.open(src).convert(mode)
                if img.size[0] != size or img.size[1] != size:
                    img = img.resize((size, size), Image.Resampling.LANCZOS)
                if is_face_rough:
                    # Keep eye apertures softly satin (>=0.74) instead of glossy mirror (~0.28)
                    img = img.point(lambda p: max(188, p))
                img.save(dst, format="PNG", optimize=True)
            tex_map[stem] = dst
        else:
            tex_map[stem] = src

    return tex_map


def _find_mix_rgba_socket(mix_node, name):
    for inp in mix_node.inputs:
        if inp.name == name and inp.type == "RGBA":
            return inp
    raise RuntimeError(f"Could not find RGBA input '{name}' on ShaderNodeMix")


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


def make_pbr_material(
    mat_name,
    tex_map,
    tex_prefix=None,
    fallback_color=(0.25, 0.25, 0.25, 1.0),
    tint_color=None,
    tint_fac=0.0,
    metallic_val=0.0,
    roughness_val=0.72,
    normal_strength=0.95,
    emissive_color=None,
    emissive_strength=0.0,
    uv_scale=(1.0, 1.0),
    uv_offset=(0.0, 0.0),
    double_sided=False,
    use_vcol_ao=True,
    normal_override_prefix=None,
    extension="REPEAT",
):
    """Creates a Blender 4.0 Principled BSDF material cleanly wired for glTF 2.0."""
    existing = bpy.data.materials.get(mat_name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=mat_name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (600, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (250, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    uv_node = nodes.new("ShaderNodeTexCoord")
    uv_node.location = (-820, 0)
    mapping = nodes.new("ShaderNodeMapping")
    mapping.location = (-620, 0)
    mapping.inputs["Location"].default_value = (uv_offset[0], uv_offset[1], 0.0)
    mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    links.new(uv_node.outputs["UV"], mapping.inputs["Vector"])

    # 1. Albedo / Base Color
    albedo_path = tex_map.get(f"{tex_prefix}_albedo") if tex_prefix else None
    albedo_img = _load_image_cached(albedo_path, "sRGB") if albedo_path else None
    if albedo_img is not None:
        tex_albedo = nodes.new("ShaderNodeTexImage")
        tex_albedo.image = albedo_img
        tex_albedo.extension = extension
        tex_albedo.location = (-380, 260)
        links.new(mapping.outputs["Vector"], tex_albedo.inputs["Vector"])
        color_out = tex_albedo.outputs["Color"]

        if tint_color is not None and tint_fac > 0.0:
            mix_tint = nodes.new("ShaderNodeMix")
            mix_tint.data_type = "RGBA"
            mix_tint.blend_type = "MULTIPLY"
            mix_tint.location = (-130, 260)
            mix_tint.inputs["Factor"].default_value = tint_fac
            _find_mix_rgba_socket(mix_tint, "B").default_value = (
                tint_color[0], tint_color[1], tint_color[2], 1.0
            )
            links.new(color_out, _find_mix_rgba_socket(mix_tint, "A"))
            color_out = _find_mix_rgba_out(mix_tint)
    else:
        col_node = nodes.new("ShaderNodeRGB")
        col_node.outputs[0].default_value = fallback_color
        col_node.location = (-220, 260)
        color_out = col_node.outputs[0]

    # Multiply with baked Vertex Cavity AO ("Color" attribute)
    if use_vcol_ao:
        vcol = nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Color"
        vcol.location = (-160, 460)
        mix_ao = nodes.new("ShaderNodeMix")
        mix_ao.data_type = "RGBA"
        mix_ao.blend_type = "MULTIPLY"
        mix_ao.location = (55, 290)
        mix_ao.inputs["Factor"].default_value = 1.0
        links.new(color_out, _find_mix_rgba_socket(mix_ao, "A"))
        links.new(vcol.outputs["Color"], _find_mix_rgba_socket(mix_ao, "B"))
        links.new(_find_mix_rgba_out(mix_ao), bsdf.inputs["Base Color"])
    else:
        links.new(color_out, bsdf.inputs["Base Color"])

    # 2. Roughness
    rough_path = tex_map.get(f"{tex_prefix}_roughness") if tex_prefix else None
    rough_img = _load_image_cached(rough_path, "Non-Color") if rough_path else None
    if rough_img is not None:
        tex_r = nodes.new("ShaderNodeTexImage")
        tex_r.image = rough_img
        tex_r.extension = extension
        tex_r.location = (-380, -30)
        links.new(mapping.outputs["Vector"], tex_r.inputs["Vector"])
        links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = roughness_val

    # 3. Metallic
    metal_path = tex_map.get(f"{tex_prefix}_metallic") if tex_prefix else None
    metal_img = _load_image_cached(metal_path, "Non-Color") if metal_path else None
    if metal_img is not None and metallic_val >= 0.0:
        tex_m = nodes.new("ShaderNodeTexImage")
        tex_m.image = metal_img
        tex_m.extension = extension
        tex_m.location = (-380, -290)
        links.new(mapping.outputs["Vector"], tex_m.inputs["Vector"])
        links.new(tex_m.outputs["Color"], bsdf.inputs["Metallic"])
    else:
        bsdf.inputs["Metallic"].default_value = max(0.0, metallic_val)

    # 4. Normal Map
    npref = normal_override_prefix if normal_override_prefix else tex_prefix
    norm_path = tex_map.get(f"{npref}_normal") if npref else None
    norm_img = _load_image_cached(norm_path, "Non-Color") if norm_path else None
    if norm_img is not None:
        tex_n = nodes.new("ShaderNodeTexImage")
        tex_n.image = norm_img
        tex_n.extension = extension
        tex_n.location = (-380, -560)
        links.new(mapping.outputs["Vector"], tex_n.inputs["Vector"])
        nmap = nodes.new("ShaderNodeNormalMap")
        nmap.location = (-70, -540)
        nmap.inputs["Strength"].default_value = normal_strength
        links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    # 5. Emissive Map or Solid Glow
    emis_path = tex_map.get(f"{tex_prefix}_emissive") if tex_prefix else None
    emis_img = _load_image_cached(emis_path, "sRGB") if emis_path else None
    if emis_img is not None:
        tex_e = nodes.new("ShaderNodeTexImage")
        tex_e.image = emis_img
        tex_e.extension = extension
        tex_e.location = (-380, -820)
        links.new(mapping.outputs["Vector"], tex_e.inputs["Vector"])
        links.new(tex_e.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = max(1.8, emissive_strength)
    elif emissive_color is not None and emissive_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (
            emissive_color[0], emissive_color[1], emissive_color[2], 1.0
        )
        bsdf.inputs["Emission Strength"].default_value = emissive_strength

    return mat


def build_material_palette(tex_map):
    """Builds the cohesive V9 Franco-Belgian dark-fantasy Breton PBR material library."""
    mats = {
        "forged_iron": make_pbr_material(
            "Mat_ForgedIron", tex_map, "forged_iron",
            fallback_color=(0.24, 0.27, 0.30, 1.0), metallic_val=0.84, roughness_val=0.40,
            normal_strength=1.05, uv_scale=(2.0, 2.0),
        ),
        "dark_steel": make_pbr_material(
            "Mat_DarkSteel", tex_map, "forged_iron",
            fallback_color=(0.18, 0.20, 0.23, 1.0),
            tint_color=(0.72, 0.75, 0.80), tint_fac=0.72,
            metallic_val=0.86, roughness_val=0.38,
            normal_strength=1.0, uv_scale=(2.0, 2.0),
        ),
        "oiled_brigandine": make_pbr_material(
            "Mat_OiledBrigandine", tex_map, "oiled_brigandine",
            fallback_color=(0.18, 0.13, 0.10, 1.0), metallic_val=0.05, roughness_val=0.64,
            normal_strength=1.05, uv_scale=(1.8, 1.8),
        ),
        "garde_brigandine": make_pbr_material(
            "Mat_GardeBrigandine", tex_map, "garde_brigandine",
            fallback_color=(0.22, 0.14, 0.09, 1.0), metallic_val=0.14, roughness_val=0.60,
            normal_strength=1.18, uv_scale=(1.35, 1.35), double_sided=True,
        ),
        "dark_leather": make_pbr_material(
            "Mat_DarkLeather", tex_map, "oiled_brigandine",
            fallback_color=(0.11, 0.08, 0.06, 1.0),
            tint_color=(0.55, 0.48, 0.43), tint_fac=0.85,
            metallic_val=-1.0, roughness_val=0.60,
            normal_strength=0.95, uv_scale=(2.0, 2.0),
        ),
        "boots_leather": make_pbr_material(
            "Mat_BootsLeather", tex_map, "oiled_brigandine",
            fallback_color=(0.13, 0.10, 0.08, 1.0),
            tint_color=(0.64, 0.56, 0.49), tint_fac=0.72,
            metallic_val=-1.0, roughness_val=0.56,
            normal_strength=1.0, uv_scale=(1.7, 1.7),
        ),
        "wolf_pelt": make_pbr_material(
            "Mat_WolfPelt", tex_map, "wolf_pelt",
            fallback_color=(0.30, 0.27, 0.24, 1.0), metallic_val=0.0, roughness_val=0.88,
            normal_strength=1.1, uv_scale=(0.90, 0.90),
        ),
        "wet_oilskin": make_pbr_material(
            "Mat_WetOilskin", tex_map, "wet_oilskin",
            fallback_color=(0.11, 0.15, 0.18, 1.0), metallic_val=0.02, roughness_val=0.48,
            normal_strength=1.0, uv_scale=(1.6, 1.6), double_sided=True,
        ),
        "traveler_cloak_wool": make_pbr_material(
            "Mat_TravelerCloakWool", tex_map, "traveler_cloak_wool",
            fallback_color=(0.17, 0.19, 0.16, 1.0), metallic_val=0.0, roughness_val=0.86,
            normal_strength=1.18, uv_scale=(1.0, 1.0), double_sided=True,
        ),
        "traveler_hood_wool": make_pbr_material(
            "Mat_TravelerHoodWool", tex_map, "traveler_cloak_wool",
            fallback_color=(0.17, 0.19, 0.16, 1.0), metallic_val=0.0, roughness_val=0.86,
            normal_strength=1.10, uv_scale=(1.1, 0.62), uv_offset=(0.0, 0.34), double_sided=True,
        ),
        "celtic_bronze_ornate": make_pbr_material(
            "Mat_CelticBronzeOrnate", tex_map, "celtic_bronze_ornate",
            fallback_color=(0.62, 0.49, 0.24, 1.0), metallic_val=0.78, roughness_val=0.40,
            normal_strength=1.25, uv_scale=(1.0, 1.0), extension="EXTEND",
        ),
        "skald_plum_gold": make_pbr_material(
            "Mat_SkaldPlumGold", tex_map, "skald_plum_gold",
            fallback_color=(0.20, 0.13, 0.18, 1.0), metallic_val=0.25, roughness_val=0.68,
            normal_strength=0.98, uv_scale=(1.0, 1.0), double_sided=True,
        ),
        "skald_plum_plain": make_pbr_material(
            "Mat_SkaldPlumPlain", tex_map, "skald_plum_gold",
            fallback_color=(0.18, 0.12, 0.16, 1.0),
            metallic_val=-1.0, roughness_val=0.82,
            normal_strength=0.88, uv_scale=(1.2, 0.62), uv_offset=(0.0, 0.32), double_sided=True,
        ),
        "marsh_peat_linen": make_pbr_material(
            "Mat_MarshPeatLinen", tex_map, "marsh_peat_linen",
            fallback_color=(0.13, 0.17, 0.13, 1.0), metallic_val=0.0, roughness_val=0.88,
            normal_strength=1.08, uv_scale=(1.2, 1.0), double_sided=True,
        ),
        "marsh_peat_hood": make_pbr_material(
            "Mat_MarshPeatHood", tex_map, "marsh_peat_linen",
            fallback_color=(0.13, 0.17, 0.13, 1.0), metallic_val=0.0, roughness_val=0.88,
            normal_strength=1.04, uv_scale=(1.3, 0.58), uv_offset=(0.0, 0.38), double_sided=True,
        ),
        "carved_bone_antler": make_pbr_material(
            "Mat_CarvedBoneAntler", tex_map, "carved_bone_antler",
            fallback_color=(0.50, 0.46, 0.39, 1.0), metallic_val=0.0, roughness_val=0.72,
            normal_strength=1.08, uv_scale=(1.0, 1.0),
        ),
        "dark_antler": make_pbr_material(
            "Mat_DarkAntler", tex_map, "carved_bone_antler",
            fallback_color=(0.26, 0.22, 0.18, 1.0),
            tint_color=(0.58, 0.52, 0.46), tint_fac=0.78,
            metallic_val=0.0, roughness_val=0.68,
            normal_strength=1.12, uv_scale=(1.0, 1.0),
        ),
        "runic_weapon_steel": make_pbr_material(
            "Mat_RunicWeaponSteel", tex_map, "runic_weapon_steel",
            fallback_color=(0.20, 0.24, 0.27, 1.0), metallic_val=0.86, roughness_val=0.35,
            normal_strength=1.05, emissive_strength=2.6, uv_scale=(1.0, 1.0),
        ),
        "weathered_wood": make_pbr_material(
            "Mat_WeatheredWood", tex_map, "weathered_wood",
            fallback_color=(0.22, 0.16, 0.12, 1.0), metallic_val=0.0, roughness_val=0.76,
            normal_strength=1.02, uv_scale=(1.4, 1.4),
        ),
        "briar_vine": make_pbr_material(
            "Mat_BriarVine", tex_map, "weathered_wood",
            fallback_color=(0.13, 0.15, 0.10, 1.0),
            tint_color=(0.45, 0.56, 0.38), tint_fac=0.82,
            metallic_val=-1.0, roughness_val=0.80,
            normal_strength=1.12, uv_scale=(1.6, 1.6),
        ),
        "grizzled_skin": make_pbr_material(
            "Mat_GrizzledSkin", tex_map, "grizzled_skin_beard",
            fallback_color=(0.48, 0.34, 0.26, 1.0), metallic_val=0.0, roughness_val=0.72,
            normal_strength=0.60, uv_scale=(1.0, 1.0),
        ),
        # Dedicated canonical 1024px portrait materials (edge-clamped!)
        "face_garde": make_pbr_material(
            "Mat_Face_garde", tex_map, "face_garde",
            fallback_color=(0.48, 0.34, 0.26, 1.0), metallic_val=0.0, roughness_val=0.72,
            normal_strength=0.68, uv_scale=(1.0, 1.0), extension="EXTEND",
        ),
        "face_passeur": make_pbr_material(
            "Mat_Face_passeur", tex_map, "face_passeur",
            fallback_color=(0.44, 0.32, 0.25, 1.0), metallic_val=0.0, roughness_val=0.72,
            normal_strength=0.66, uv_scale=(1.0, 1.0), extension="EXTEND",
        ),
        "face_barde": make_pbr_material(
            "Mat_Face_barde", tex_map, "face_barde",
            fallback_color=(0.50, 0.36, 0.28, 1.0), metallic_val=0.0, roughness_val=0.70,
            normal_strength=0.64, uv_scale=(1.0, 1.0), extension="EXTEND",
        ),
        "face_yann": make_pbr_material(
            "Mat_Face_yann", tex_map, "face_yann",
            fallback_color=(0.48, 0.35, 0.27, 1.0), metallic_val=0.0, roughness_val=0.74,
            normal_strength=0.72, uv_scale=(1.0, 1.0), extension="EXTEND",
        ),
        "garde_undercut": make_pbr_material(
            "Mat_GardeUndercut", tex_map, "hair_braid",
            fallback_color=(0.24, 0.17, 0.11, 1.0),
            tint_color=(0.74, 0.62, 0.50), tint_fac=0.65,
            metallic_val=0.0, roughness_val=0.88,
            normal_strength=0.72, uv_scale=(2.6, 2.6),
        ),
        "hair_chestnut": make_pbr_material(
            "Mat_HairChestnut", tex_map, "hair_braid",
            fallback_color=(0.28, 0.18, 0.10, 1.0), metallic_val=0.0, roughness_val=0.82,
            normal_strength=0.68, uv_scale=(1.2, 1.2),
        ),
        "hair_dark": make_pbr_material(
            "Mat_HairDark", tex_map, "hair_braid",
            fallback_color=(0.10, 0.08, 0.08, 1.0),
            tint_color=(0.36, 0.30, 0.30), tint_fac=0.82,
            metallic_val=0.0, roughness_val=0.80,
            normal_strength=0.65, uv_scale=(1.3, 1.3),
        ),
        "hair_silver": make_pbr_material(
            "Mat_HairSilver", tex_map, "yann_silver_beard",
            fallback_color=(0.68, 0.70, 0.72, 1.0), metallic_val=0.0, roughness_val=0.82,
            normal_strength=0.58, uv_scale=(1.2, 1.2),
        ),
        "yann_whipstitch_coat": make_pbr_material(
            "Mat_YannWhipstitchCoat", tex_map, "yann_whipstitch_coat",
            fallback_color=(0.30, 0.27, 0.19, 1.0), metallic_val=0.0, roughness_val=0.62,
            normal_strength=1.10, uv_scale=(1.45, 1.45), double_sided=True,
        ),
        "trousers_slate": make_pbr_material(
            "Mat_TrousersSlate", tex_map, "marsh_peat_linen",
            fallback_color=(0.14, 0.15, 0.15, 1.0),
            tint_color=(0.60, 0.62, 0.64), tint_fac=0.75,
            metallic_val=0.0, roughness_val=0.86,
            normal_strength=0.88, uv_scale=(1.6, 0.56), uv_offset=(0.0, 0.38),
        ),
        "garde_sleeve": make_pbr_material(
            "Mat_GardeSleeve", tex_map, "marsh_peat_linen",
            fallback_color=(0.24, 0.25, 0.21, 1.0),
            tint_color=(0.94, 0.90, 0.78), tint_fac=0.35,
            metallic_val=0.0, roughness_val=0.88,
            normal_strength=0.92, uv_scale=(1.6, 0.56), uv_offset=(0.0, 0.38),
        ),
        "salt_wool": make_pbr_material(
            "Mat_SaltWool", tex_map, "marsh_peat_linen",
            fallback_color=(0.24, 0.25, 0.22, 1.0),
            tint_color=(0.86, 0.85, 0.78), tint_fac=0.40,
            metallic_val=0.0, roughness_val=0.90,
            normal_strength=1.0, uv_scale=(1.8, 0.56), uv_offset=(0.0, 0.38),
        ),
        "hemp_rope": make_pbr_material(
            "Mat_HempRope", tex_map, "weathered_wood",
            fallback_color=(0.40, 0.34, 0.23, 1.0),
            tint_color=(0.95, 0.86, 0.66), tint_fac=0.50,
            metallic_val=0.0, roughness_val=0.90,
            normal_strength=1.1, uv_scale=(3.0, 3.0),
        ),
        "linen_shirt": make_pbr_material(
            "Mat_LinenShirt", tex_map, None,
            fallback_color=(0.40, 0.37, 0.31, 1.0),
            metallic_val=0.0, roughness_val=0.90,
            normal_strength=0.72, uv_scale=(2.2, 2.2),
            normal_override_prefix="marsh_peat_linen",
        ),
        "antique_gold": make_pbr_material(
            "Mat_AntiqueGold", tex_map, None,
            fallback_color=(0.72, 0.56, 0.24, 1.0), metallic_val=0.84, roughness_val=0.34,
            normal_strength=0.65, uv_scale=(2.0, 2.0),
            normal_override_prefix="forged_iron",
        ),
        "brass_lantern": make_pbr_material(
            "Mat_BrassLantern", tex_map, None,
            fallback_color=(0.66, 0.50, 0.22, 1.0), metallic_val=0.80, roughness_val=0.36,
            normal_strength=0.55, uv_scale=(2.0, 2.0),
            normal_override_prefix="forged_iron",
        ),
        "hood_void": make_pbr_material(
            "Mat_HoodVoid", tex_map, None,
            fallback_color=(0.025, 0.030, 0.035, 1.0), metallic_val=0.0, roughness_val=0.96,
            use_vcol_ao=False, double_sided=True,
        ),
        "eye_patch_leather": make_pbr_material(
            "Mat_EyePatchLeather", tex_map, None,
            fallback_color=(0.028, 0.022, 0.020, 1.0), metallic_val=0.02, roughness_val=0.68,
            normal_strength=0.45, normal_override_prefix="oiled_brigandine",
        ),
        "runic_cyan_glow": make_pbr_material(
            "Mat_RunicCyanGlow", tex_map, None,
            fallback_color=(0.30, 0.92, 0.88, 1.0), metallic_val=0.1, roughness_val=0.25,
            emissive_color=(0.32, 0.96, 0.90), emissive_strength=3.0,
            use_vcol_ao=False,
        ),
        "amber_lantern_glow": make_pbr_material(
            "Mat_AmberLanternGlow", tex_map, None,
            fallback_color=(1.0, 0.76, 0.30, 1.0), metallic_val=0.0, roughness_val=0.20,
            emissive_color=(1.0, 0.68, 0.20), emissive_strength=4.2,
            use_vcol_ao=False,
        ),
        "triskell_gold_glow": make_pbr_material(
            "Mat_TriskellGoldGlow", tex_map, None,
            fallback_color=(0.94, 0.82, 0.44, 1.0), metallic_val=0.65, roughness_val=0.28,
            emissive_color=(0.95, 0.80, 0.42), emissive_strength=2.5,
            use_vcol_ao=False,
        ),
        "emerald_glow": make_pbr_material(
            "Mat_EmeraldGlow", tex_map, None,
            fallback_color=(0.31, 0.94, 0.69, 1.0), metallic_val=0.0, roughness_val=0.20,
            emissive_color=(0.31, 0.94, 0.69), emissive_strength=3.8,
            use_vcol_ao=False,
        ),
    }
    return mats


# =============================================================================
# SKELETON JOINT LAYOUT & ARMATURE BUILDER
# =============================================================================
def compute_skeleton_joints(spec):
    """Computes exact 3D joint positions in Blender Z-up space (~7.5-head heroic proportions)."""
    s = spec["height"] / 1.86
    fwd = spec["fwd"]          # +1 = faces +Y (heroes), -1 = faces -Y (Yann)
    rgt = spec["fwd"]          # +1 = Right is +X (heroes), -1 = Right is -X (Yann)
    sw = spec["shoulder_w"]

    j = {
        "s": s,
        "fwd": fwd,
        "rgt": rgt,
        "root": Vector((0.0, 0.0, 0.0)),
        "hips": Vector((0.0, 0.0, 0.960 * s)),
        "spine": Vector((0.0, 0.0, 1.085 * s)),
        "spine1": Vector((0.0, -0.004 * fwd * s, 1.240 * s)),
        "chest": Vector((0.0, -0.007 * fwd * s, 1.390 * s)),
        "neck": Vector((0.0, 0.002 * fwd * s, 1.545 * s)),
        "head": Vector((0.0, 0.012 * fwd * s, 1.632 * s)),
        "head_top": Vector((0.0, 0.006 * fwd * s, 1.862 * s)),
    }

    for tag, side in (("R", 1.0), ("L", -1.0)):
        sx = side * rgt
        j[f"sh_{tag}"] = Vector((sx * 0.052 * sw * s, -0.008 * fwd * s, 1.486 * s))
        j[f"ua_{tag}"] = Vector((sx * 0.200 * sw * s, -0.015 * fwd * s, 1.470 * s))
        j[f"fa_{tag}"] = Vector((sx * 0.365 * sw * s, -0.032 * fwd * s, 1.244 * s))
        j[f"ha_{tag}"] = Vector((sx * 0.482 * sw * s, 0.025 * fwd * s, 1.024 * s))
        j[f"ha_tip_{tag}"] = Vector((sx * 0.530 * sw * s, 0.048 * fwd * s, 0.922 * s))

        hx = sx * 0.104 * spec["hip_w"] * s
        j[f"th_{tag}"] = Vector((hx, 0.0, 0.938 * s))
        j[f"kn_{tag}"] = Vector((hx * 1.02, 0.016 * fwd * s, 0.512 * s))
        j[f"an_{tag}"] = Vector((hx * 1.04, -0.015 * fwd * s, 0.094 * s))
        j[f"ft_{tag}"] = Vector((hx * 1.05, 0.148 * fwd * s, 0.030 * s))

    j["cloak_top"] = Vector((-0.02 * rgt * s, -0.140 * fwd * s, 1.445 * s))
    j["cloak_mid"] = Vector((-0.05 * rgt * s, -0.200 * fwd * s, 1.060 * s))
    j["cloak_hem"] = Vector((-0.10 * rgt * s, -0.262 * fwd * s, 0.610 * s))
    j["cloak_tip"] = Vector((-0.15 * rgt * s, -0.328 * fwd * s, 0.240 * s))

    # LanternSocket placed clearly OUTSIDE the right hip/tasset/coat skirt!
    j["lantern_socket"] = Vector((0.258 * rgt * spec["hip_w"] * s, 0.032 * fwd * s, 0.925 * s))
    j["weapon_socket"] = j["ha_R"].lerp(j["ha_tip_R"], 0.42)
    j["back_weapon_socket"] = Vector((0.02 * rgt * s, -0.150 * fwd * s, 1.365 * s))
    return j


def build_armature(name, joints):
    """Creates the exact unified 24-bone Armature + 3 non-deform socket bones."""
    arm_data = bpy.data.armatures.new(f"{name}_ArmatureData")
    arm_obj = bpy.data.objects.new(f"{name}_Armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones
    s = joints["s"]
    fwd = joints["fwd"]

    def add_bone(bname, head, tail, parent_name=None, connected=False, deform=True):
        b = eb.new(bname)
        b.head = head.copy()
        diff = tail - head
        if diff.length < 1e-4:
            tail = head + Vector((0, 0, 0.08))
        b.tail = tail.copy()
        b.use_deform = deform
        b.roll = 0.0
        if parent_name:
            b.parent = eb[parent_name]
            b.use_connect = connected
        return b

    add_bone("Root", joints["root"], joints["root"] + Vector((0, 0, 0.14 * s)), None, False)
    add_bone("Hips", joints["hips"], joints["spine"], "Root", False)
    add_bone("Spine", joints["spine"], joints["spine1"], "Hips", True)
    add_bone("Spine1", joints["spine1"], joints["chest"], "Spine", True)
    add_bone("Chest", joints["chest"], joints["neck"], "Spine1", True)
    add_bone("Neck", joints["neck"], joints["head"], "Chest", True)
    add_bone("Head", joints["head"], joints["head_top"], "Neck", True)

    for tag in ("L", "R"):
        add_bone(f"Shoulder_{tag}", joints[f"sh_{tag}"], joints[f"ua_{tag}"], "Chest", False)
        add_bone(f"UpperArm_{tag}", joints[f"ua_{tag}"], joints[f"fa_{tag}"], f"Shoulder_{tag}", True)
        add_bone(f"ForeArm_{tag}", joints[f"fa_{tag}"], joints[f"ha_{tag}"], f"UpperArm_{tag}", True)
        add_bone(f"Hand_{tag}", joints[f"ha_{tag}"], joints[f"ha_tip_{tag}"], f"ForeArm_{tag}", True)

        add_bone(f"Thigh_{tag}", joints[f"th_{tag}"], joints[f"kn_{tag}"], "Hips", False)
        add_bone(f"Shin_{tag}", joints[f"kn_{tag}"], joints[f"an_{tag}"], f"Thigh_{tag}", True)
        add_bone(f"Foot_{tag}", joints[f"an_{tag}"], joints[f"ft_{tag}"], f"Shin_{tag}", True)

    add_bone("CloakTop", joints["cloak_top"], joints["cloak_mid"], "Chest", False)
    add_bone("CloakMid", joints["cloak_mid"], joints["cloak_hem"], "CloakTop", True)
    add_bone("CloakHem", joints["cloak_hem"], joints["cloak_tip"], "CloakMid", True)

    add_bone(
        "LanternSocket",
        joints["lantern_socket"],
        joints["lantern_socket"] + Vector((0, 0, -0.08 * s)),
        "Hips", False, deform=False,
    )
    add_bone(
        "WeaponSocket",
        joints["weapon_socket"],
        joints["weapon_socket"] + Vector((0, 0.10 * fwd * s, 0)),
        "Hand_R", False, deform=False,
    )
    add_bone(
        "BackWeaponSocket",
        joints["back_weapon_socket"],
        joints["back_weapon_socket"] + Vector((0, -0.08 * fwd * s, 0.08 * s)),
        "Chest", False, deform=False,
    )

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


# =============================================================================
# GEOMETRY, SUBSURF, UV, CAVITY AO & SKINNING UTILITIES
# =============================================================================
def finalize_mesh_object(
    name,
    bm,
    materials,
    subsurf_levels=2,
    solidify_thickness=0.0,
    solidify_offset=0.0,
    uv_mode="cylindrical",
    uv_scale=(1.0, 1.0),
    ao_bias_fn=None,
    skip_ao=False,
):
    """Converts bmesh to Object, applies Solidify + SubSurf, ensures UVs, smooth shading, and Cavity AO."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for m in materials:
        obj.data.materials.append(m)

    if len(mesh.uv_layers) == 0:
        assign_clean_uvs(mesh, mode=uv_mode, uv_scale=uv_scale)

    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)

    if solidify_thickness > 0.0:
        mod_sol = obj.modifiers.new("Solidify", "SOLIDIFY")
        mod_sol.thickness = solidify_thickness
        mod_sol.offset = solidify_offset
        mod_sol.use_even_offset = True
        bpy.ops.object.modifier_apply(modifier=mod_sol.name)

    if subsurf_levels > 0:
        mod_sub = obj.modifiers.new("Subsurf", "SUBSURF")
        mod_sub.levels = subsurf_levels
        mod_sub.render_levels = subsurf_levels
        mod_sub.uv_smooth = "PRESERVE_CORNERS"
        bpy.ops.object.modifier_apply(modifier=mod_sub.name)

    obj.select_set(False)

    mesh = obj.data
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()

    if not skip_ao:
        bake_cavity_ao(mesh, ao_bias_fn=ao_bias_fn)
    return obj


def assign_clean_uvs(mesh, mode="cylindrical", uv_scale=(1.0, 1.0)):
    """Generates clean seam-friendly UVs without external UI ops."""
    uv_layer = mesh.uv_layers.new(name="UVMap")
    verts = mesh.vertices
    if len(verts) == 0:
        return

    xs = [v.co.x for v in verts]
    ys = [v.co.y for v in verts]
    zs = [v.co.z for v in verts]
    cx = 0.5 * (min(xs) + max(xs))
    cy = 0.5 * (min(ys) + max(ys))
    zmin, zmax = min(zs), max(zs)
    zspan = max(0.05, zmax - zmin)
    su, sv = uv_scale

    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            co = verts[mesh.loops[li].vertex_index].co
            if mode == "box":
                if az >= ax and az >= ay:
                    u, v = co.x * 1.4, co.y * 1.4
                elif ax >= ay:
                    u, v = co.y * 1.4, co.z * 1.4
                else:
                    u, v = co.x * 1.4, co.z * 1.4
            elif mode == "planar_y":
                u = (co.x - cx) * 1.4 + 0.5
                v = (co.z - zmin) / zspan
            else:
                ang = math.atan2(co.y - cy, co.x - cx)
                u = (ang / (2.0 * math.pi) + 0.5) * 1.6
                v = (co.z - zmin) / zspan
            uv_layer.data[li].uv = (u * su, v * sv)


def bake_cavity_ao(mesh, ao_bias_fn=None):
    """Computes smooth geometric concavity + crevice AO into BYTE_COLOR 'Color'."""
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
        ao = 0.94
        if nbr_cnt[i] > 0:
            avg = nbr_sum[i] / nbr_cnt[i]
            lap = avg - v.co
            concavity = lap.dot(v.normal)
            if concavity > 0.0:
                ao -= min(0.30, concavity * 26.0)
            else:
                ao += min(0.06, -concavity * 10.0)
        if v.normal.z < -0.2:
            ao -= (-v.normal.z - 0.2) * 0.14
        if ao_bias_fn is not None:
            ao *= ao_bias_fn(v.co, v.normal)
        vert_ao[i] = max(0.24, min(1.0, ao))

    col_attr = mesh.color_attributes.get("Color")
    if col_attr is None:
        col_attr = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    for li, loop in enumerate(mesh.loops):
        a = vert_ao[loop.vertex_index]
        col_attr.data[li].color = (a, a, a, 1.0)


def _point_seg_dist_t(p, a, b):
    ab = b - a
    l2 = ab.length_squared
    if l2 < 1e-8:
        return (p - a).length, 0.0
    t = max(0.0, min(1.0, (p - a).dot(ab) / l2))
    proj = a + ab * t
    return (p - proj).length, t


def bind_and_weight_mesh(obj, arm_obj, joints, domain="BODY", rigid_bone=None):
    """Binds `obj` to `arm_obj` with smooth, anatomically-isolated vertex weights (max 4, sum=1)."""
    obj.parent = arm_obj
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj

    vgroups = {}
    for bname in DEFORM_BONES:
        vg = obj.vertex_groups.get(bname)
        if vg is None:
            vg = obj.vertex_groups.new(name=bname)
        vgroups[bname] = vg

    if rigid_bone is not None:
        all_idx = list(range(len(obj.data.vertices)))
        if all_idx:
            vgroups[rigid_bone].add(all_idx, 1.0, "REPLACE")
        return

    s = joints["s"]
    rgt = joints["rgt"]
    fwd = joints["fwd"]

    segs = {}
    for bname in DEFORM_BONES:
        b = arm_obj.data.bones[bname]
        segs[bname] = (b.head_local.copy(), b.tail_local.copy())

    def smooth_chain_weights(p, chain, falloff=0.095):
        raw = {}
        sigma = falloff * s
        for bn in chain:
            a, b = segs[bn]
            d, _ = _point_seg_dist_t(p, a, b)
            raw[bn] = math.exp(-((d / sigma) ** 2) * 1.45) + 1e-6
        return raw

    z_hips = joints["hips"].z
    z_chest = joints["chest"].z
    z_neck = joints["neck"].z
    z_head = joints["head"].z
    ua_x_abs = abs(joints["ua_R"].x)
    hip_x_abs = abs(joints["th_R"].x)

    for v in obj.data.vertices:
        p = v.co
        x_r = p.x * rgt
        z = p.z

        if domain == "CLOAK":
            raw = smooth_chain_weights(p, ["Chest", "CloakTop", "CloakMid", "CloakHem"], falloff=0.19)
            if z > z_chest + 0.04 * s:
                raw["Chest"] = raw.get("Chest", 0.0) + 4.0
                if x_r > 0.14 * s:
                    raw["Shoulder_R"] = 1.2 * min(1.0, (x_r - 0.14 * s) / (0.12 * s))
                elif x_r < -0.14 * s:
                    raw["Shoulder_L"] = 1.2 * min(1.0, (-x_r - 0.14 * s) / (0.12 * s))
        elif domain == "HOOD":
            raw = smooth_chain_weights(p, ["Chest", "Neck", "Head"], falloff=0.11)
            if z > z_head + 0.01 * s:
                raw["Head"] = raw.get("Head", 0.0) + 5.0
            elif z < z_neck - 0.04 * s:
                raw["Chest"] = raw.get("Chest", 0.0) + 4.5
        elif domain == "HEAD":
            if z >= z_head - 0.02 * s:
                raw = {"Head": 1.0}
            else:
                t = max(0.0, min(1.0, (z - (z_neck - 0.02 * s)) / (0.09 * s)))
                raw = {"Head": t, "Neck": 1.0 - t}
        elif domain == "COAT_SKIRT":
            if z >= z_hips + 0.02 * s:
                raw = smooth_chain_weights(p, ["Hips", "Spine", "Spine1", "Chest", "Neck"], falloff=0.12)
                if z > z_chest - 0.02 * s and abs(x_r) > 0.14 * s:
                    tag = "R" if x_r >= 0 else "L"
                    raw[f"Shoulder_{tag}"] = 0.55 * min(1.0, (abs(x_r) - 0.14 * s) / (0.10 * s))
            else:
                drop = max(0.0, min(1.0, (z_hips + 0.02 * s - z) / (0.48 * s)))
                side_mix = max(-1.0, min(1.0, x_r / (0.085 * s)))
                w_r = 0.5 + 0.5 * side_mix
                w_l = 1.0 - w_r
                raw = {
                    "Hips": max(0.08, 1.0 - drop * 0.86),
                    "Thigh_R": drop * 0.82 * w_r,
                    "Thigh_L": drop * 0.82 * w_l,
                }
                if z < joints["kn_R"].z + 0.06 * s:
                    shin_f = max(0.0, min(1.0, (joints["kn_R"].z + 0.06 * s - z) / (0.28 * s)))
                    raw["Shin_R"] = shin_f * 0.45 * w_r
                    raw["Shin_L"] = shin_f * 0.45 * w_l
        elif domain == "TORSO_ARMOR":
            raw = smooth_chain_weights(p, ["Hips", "Spine", "Spine1", "Chest"], falloff=0.11)
            if z > z_chest - 0.04 * s and abs(x_r) > 0.14 * s:
                tag = "R" if x_r >= 0 else "L"
                raw[f"Shoulder_{tag}"] = 0.9 * min(1.0, (abs(x_r) - 0.14 * s) / (0.12 * s))
                if abs(x_r) > ua_x_abs:
                    raw[f"UpperArm_{tag}"] = 0.65 * min(1.0, (abs(x_r) - ua_x_abs) / (0.12 * s))
        elif domain == "PAULDRON_L":
            raw = smooth_chain_weights(p, ["Chest", "Shoulder_L", "UpperArm_L"], falloff=0.11)
        elif domain == "PAULDRON_R":
            raw = smooth_chain_weights(p, ["Chest", "Shoulder_R", "UpperArm_R"], falloff=0.11)
        elif domain == "ARM_L":
            raw = smooth_chain_weights(p, ["Shoulder_L", "UpperArm_L", "ForeArm_L", "Hand_L"], falloff=0.095)
        elif domain == "ARM_R":
            raw = smooth_chain_weights(p, ["Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R"], falloff=0.095)
        elif domain == "TASSET_L":
            drop = max(0.0, min(1.0, (z_hips - z) / (0.34 * s)))
            raw = {"Hips": 1.0 - 0.68 * drop, "Thigh_L": 0.68 * drop}
        elif domain == "TASSET_R":
            drop = max(0.0, min(1.0, (z_hips - z) / (0.34 * s)))
            raw = {"Hips": 1.0 - 0.68 * drop, "Thigh_R": 0.68 * drop}
        elif domain == "LEG_L":
            raw = smooth_chain_weights(p, ["Hips", "Thigh_L", "Shin_L", "Foot_L"], falloff=0.105)
        elif domain == "LEG_R":
            raw = smooth_chain_weights(p, ["Hips", "Thigh_R", "Shin_R", "Foot_R"], falloff=0.105)
        else:
            d_arm_r = min(
                _point_seg_dist_t(p, *segs["UpperArm_R"])[0],
                _point_seg_dist_t(p, *segs["ForeArm_R"])[0],
                _point_seg_dist_t(p, *segs["Hand_R"])[0],
            )
            d_arm_l = min(
                _point_seg_dist_t(p, *segs["UpperArm_L"])[0],
                _point_seg_dist_t(p, *segs["ForeArm_L"])[0],
                _point_seg_dist_t(p, *segs["Hand_L"])[0],
            )
            is_arm_r = (x_r > ua_x_abs * 0.86) and (z > 0.78 * s) and (d_arm_r < 0.145 * s)
            is_arm_l = (x_r < -ua_x_abs * 0.86) and (z > 0.78 * s) and (d_arm_l < 0.145 * s)

            if is_arm_r:
                raw = smooth_chain_weights(p, ["Chest", "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R"], falloff=0.095)
                if x_r > ua_x_abs + 0.05 * s:
                    raw.pop("Chest", None)
                if _point_seg_dist_t(p, *segs["Hand_R"])[0] < 0.09 * s and z < joints["ha_R"].z + 0.015 * s:
                    raw = {"Hand_R": 1.0}
            elif is_arm_l:
                raw = smooth_chain_weights(p, ["Chest", "Shoulder_L", "UpperArm_L", "ForeArm_L", "Hand_L"], falloff=0.095)
                if x_r < -(ua_x_abs + 0.05 * s):
                    raw.pop("Chest", None)
                if _point_seg_dist_t(p, *segs["Hand_L"])[0] < 0.09 * s and z < joints["ha_L"].z + 0.015 * s:
                    raw = {"Hand_L": 1.0}
            elif z < z_hips - 0.055 * s:
                if x_r >= 0.0:
                    raw = smooth_chain_weights(p, ["Hips", "Thigh_R", "Shin_R", "Foot_R"], falloff=0.105)
                    if z < joints["kn_R"].z + 0.12 * s:
                        raw.pop("Hips", None)
                    if z < 0.115 * s:
                        raw["Foot_R"] = raw.get("Foot_R", 0.0) + 4.0
                else:
                    raw = smooth_chain_weights(p, ["Hips", "Thigh_L", "Shin_L", "Foot_L"], falloff=0.105)
                    if z < joints["kn_L"].z + 0.12 * s:
                        raw.pop("Hips", None)
                    if z < 0.115 * s:
                        raw["Foot_L"] = raw.get("Foot_L", 0.0) + 4.0
            elif z >= z_neck - 0.02 * s:
                raw = smooth_chain_weights(p, ["Chest", "Neck", "Head"], falloff=0.085)
                if z > z_head + 0.02 * s:
                    raw = {"Head": 1.0}
            else:
                raw = smooth_chain_weights(p, ["Hips", "Spine", "Spine1", "Chest", "Neck"], falloff=0.115)
                if z < z_hips + 0.02 * s:
                    t_leg = max(0.0, min(1.0, (z_hips + 0.02 * s - z) / (0.095 * s)))
                    if x_r > 0.015 * s:
                        raw["Thigh_R"] = t_leg * 1.2 * min(1.0, x_r / (hip_x_abs * 0.8))
                    elif x_r < -0.015 * s:
                        raw["Thigh_L"] = t_leg * 1.2 * min(1.0, -x_r / (hip_x_abs * 0.8))
                if z > z_chest - 0.03 * s:
                    if x_r > 0.11 * s:
                        t_sh = min(1.0, (x_r - 0.11 * s) / (0.11 * s))
                        raw["Shoulder_R"] = raw.get("Shoulder_R", 0.0) + 1.8 * t_sh
                        raw["UpperArm_R"] = raw.get("UpperArm_R", 0.0) + 0.7 * (t_sh ** 2)
                    elif x_r < -0.11 * s:
                        t_sh = min(1.0, (-x_r - 0.11 * s) / (0.11 * s))
                        raw["Shoulder_L"] = raw.get("Shoulder_L", 0.0) + 1.8 * t_sh
                        raw["UpperArm_L"] = raw.get("UpperArm_L", 0.0) + 0.7 * (t_sh ** 2)

        items = sorted([(bn, w) for bn, w in raw.items() if w > 1e-4], key=lambda kv: -kv[1])[:4]
        if not items:
            items = [("Hips", 1.0)]
        total = sum(w for _, w in items)
        for bn, w in items:
            vgroups[bn].add([v.index], w / total, "REPLACE")


def parent_object_to_bone_world(obj, arm_obj, bone_name):
    """Parents an object in world-space cleanly onto a Socket Bone with zero offset drift."""
    bpy.context.view_layer.update()
    pb = arm_obj.pose.bones[bone_name]
    bone_tail_mat = arm_obj.matrix_world @ pb.matrix @ Matrix.Translation((0.0, pb.length, 0.0))
    obj.parent = arm_obj
    obj.parent_type = "BONE"
    obj.parent_bone = bone_name
    obj.matrix_parent_inverse = bone_tail_mat.inverted()
    obj.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()


# =============================================================================
# ORGANIC bmesh SCULPTING FACTORIES
# =============================================================================
def _add_tube_to_bm(
    bm,
    points,
    radii,
    n_seg=10,
    oval_b=1.0,
    mat_index=0,
    cap_start=True,
    cap_end=True,
    twist_rate=0.0,
    flute_amp=0.0,
    flute_freq=5,
    uv_layer=None,
):
    """Adds a smooth organic curved tapered tube along 3D polyline `points` into `bm`."""
    n_pts = len(points)
    if n_pts < 2:
        return []

    rings = []
    t0 = (points[1] - points[0]).normalized()
    ref = Vector((0, 0, 1)) if abs(t0.z) < 0.92 else Vector((1, 0, 0))
    n_vec = (ref - t0 * ref.dot(t0)).normalized()

    for i, pt in enumerate(points):
        if i == 0:
            tang = (points[1] - points[0]).normalized()
        elif i == n_pts - 1:
            tang = (points[-1] - points[-2]).normalized()
        else:
            tang = (points[i + 1] - points[i - 1]).normalized()

        n_vec = (n_vec - tang * n_vec.dot(tang))
        if n_vec.length < 1e-6:
            ref = Vector((0, 0, 1)) if abs(tang.z) < 0.92 else Vector((1, 0, 0))
            n_vec = (ref - tang * ref.dot(tang)).normalized()
        else:
            n_vec.normalize()
        b_vec = tang.cross(n_vec).normalized()

        r = radii[i]
        u_t = i / max(1, n_pts - 1)
        twist = twist_rate * u_t
        ring = []
        for k in range(n_seg):
            ang = (k / n_seg) * 2.0 * math.pi + twist
            rf = 1.0 + flute_amp * math.sin(ang * flute_freq + u_t * 6.0)
            ca, sa = math.cos(ang), math.sin(ang)
            co = pt + (n_vec * (ca * r * rf) + b_vec * (sa * r * oval_b * rf))
            ring.append(bm.verts.new(co))
        rings.append(ring)

    faces = []
    for i in range(n_pts - 1):
        r0, r1 = rings[i], rings[i + 1]
        v0 = i / max(1, n_pts - 1)
        v1 = (i + 1) / max(1, n_pts - 1)
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            try:
                f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
                f.material_index = mat_index
                f.smooth = True
                if uv_layer is not None:
                    u0, u1 = k / n_seg, (k + 1) / n_seg
                    f.loops[0][uv_layer].uv = (u0, v0)
                    f.loops[1][uv_layer].uv = (u1, v0)
                    f.loops[2][uv_layer].uv = (u1, v1)
                    f.loops[3][uv_layer].uv = (u0, v1)
                faces.append(f)
            except ValueError:
                pass

    if cap_start and len(rings[0]) >= 3:
        try:
            c = bm.verts.new(points[0])
            for k in range(n_seg):
                kn = (k + 1) % n_seg
                f = bm.faces.new((rings[0][kn], rings[0][k], c))
                f.material_index = mat_index
                f.smooth = True
        except ValueError:
            pass
    if cap_end and len(rings[-1]) >= 3:
        try:
            c = bm.verts.new(points[-1])
            for k in range(n_seg):
                kn = (k + 1) % n_seg
                f = bm.faces.new((rings[-1][k], rings[-1][kn], c))
                f.material_index = mat_index
                f.smooth = True
        except ValueError:
            pass

    return faces


def _catmull_rom_sample(ctrl_pts, n_samples=16):
    """Smooth Catmull-Rom interpolation across control points."""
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
        v = 0.5 * (
            (2.0 * p1)
            + (-p0 + p2) * t
            + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
            + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
        )
        out.append(v)
    return out


# =============================================================================
# 1. CONTINUOUS HUMANOID BODY + TRUE SCULPTED FACE + 5-FINGERED HANDS
# =============================================================================
def _face_arc_uv(co, s, hs, fwd, rgt):
    """
    Canonical cylindrical-arc UV projection onto the 1024px `face_*` texture guide (#8):
      - theta = 0 at character front centerline (+fwd*Y)
      - theta < 0 = viewer-left (character's RIGHT eye -> Yann eyepatch & scar!)
      - theta > 0 = viewer-right (character's LEFT eye -> Garde cheek scar!)
      - Eye centers: (u = 0.375 / 0.625, v = 0.568) -> ~±19.5° azimuth, z ≈ 1.748*s
    """
    x_r = co.x * rgt
    y_f = co.y * fwd
    y_rel = max(1e-4, y_f - 0.012 * s)
    theta = math.atan2(-x_r, y_rel)
    u = 0.5 + theta / 2.72
    z_norm = 1.632 * s + (co.z - 1.632 * s) / max(0.75, hs)
    v = (z_norm - 1.588 * s) / (0.282 * s)
    return u, v


def _gauss(val, center, sigma):
    d = (val - center) / sigma
    return math.exp(-d * d)


def _sculpt_and_map_head_face(body_obj, spec, joints, face_mat_idx, undercut_mat_idx, has_face_tex=True, is_garde=False):
    """
    Post-SubSurf anatomical face sculpting & canonical UV mapping on BodyMesh:
    Sculpts brow ridge, recessed orbital sockets, upper/lower eyelids, nose bridge/wings/nostrils,
    cheekbones, upper/lower lips, mouth seam, philtrum & chin directly into high-res SubSurf mesh!
    """
    mesh = body_obj.data
    s = joints["s"]
    hs = spec["head_scale"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]

    uv_layer = mesh.uv_layers.get("UVMap")
    if uv_layer is None:
        uv_layer = mesh.uv_layers.new(name="UVMap")

    # Classify face vertices once & sculpt organic facial planes
    face_vert_uv = {}
    for v in mesh.vertices:
        co = v.co
        y_f = co.y * fwd
        if co.z < 1.592 * s or co.z > 1.872 * s:
            continue
        if y_f <= 0.008 * s:
            continue

        u, vv = _face_arc_uv(co, s, hs, fwd, rgt)
        if 0.02 <= u <= 0.98 and 0.06 <= vv <= 0.96:
            face_vert_uv[v.index] = (u, vv)

            if not has_face_tex:
                continue

            # Subtle, clean anatomical relief along local front-radial vector (zero spiky pinching!)
            x_r = co.x * rgt
            out_dir = Vector((x_r * rgt * 0.55, fwd * 0.92, 0.0)).normalized()
            disp = 0.0

            # 1. Supraorbital brow ridge
            brow_env = _gauss(vv, 0.642, 0.036) * _gauss(u, 0.500, 0.215)
            disp += 0.0085 * hs * s * brow_env

            # 2. Recessed eye sockets + subtle upper/lower eyelid folds + eyeball dome inside aperture!
            for eu in (0.375, 0.625):
                sock = _gauss(u, eu, 0.072) * _gauss(vv, 0.568, 0.044)
                disp -= 0.0110 * hs * s * sock
                # Eyelid aperture eyeball convexity
                ball = _gauss(u, eu, 0.044) * _gauss(vv, 0.568, 0.018)
                disp += 0.0055 * hs * s * ball
                # Upper & lower eyelid crease folds
                up_lid = _gauss(u, eu, 0.056) * _gauss(vv, 0.592, 0.011)
                lo_lid = _gauss(u, eu, 0.052) * _gauss(vv, 0.545, 0.010)
                disp += (0.0038 * up_lid + 0.0026 * lo_lid) * hs * s

            # 3. Defined nose bridge, rounded tip, flared outer wings & slight nostril hollows
            bridge_mask = max(0.0, min(1.0, (0.615 - vv) / 0.050)) * max(0.0, min(1.0, (vv - 0.390) / 0.040))
            bridge_t = max(0.0, min(1.0, (0.600 - vv) / 0.185))
            bridge = _gauss(u, 0.500, 0.026 + 0.012 * bridge_t) * bridge_mask
            disp += (0.009 + 0.017 * bridge_t) * hs * s * bridge
            # Tip
            tip = _gauss(u, 0.500, 0.036) * _gauss(vv, 0.416, 0.026)
            disp += 0.0115 * hs * s * tip
            # Outer nasal wings
            for wu in (0.456, 0.544):
                disp += 0.0068 * hs * s * _gauss(u, wu, 0.022) * _gauss(vv, 0.405, 0.020)
            # Nostrils recessed lightly underneath
            for nu in (0.470, 0.530):
                disp -= 0.0048 * hs * s * _gauss(u, nu, 0.014) * _gauss(vv, 0.393, 0.011)

            # 4. Zygomatic cheekbones
            for cu in (0.295, 0.705):
                disp += 0.0062 * hs * s * _gauss(u, cu, 0.078) * _gauss(vv, 0.475, 0.048)

            # 5. Philtrum, sculpted upper/lower lips, mouth seam, mentolabial fold & chin boss
            mouth_w = _gauss(u, 0.500, 0.068)
            disp += 0.0055 * hs * s * _gauss(u, 0.500, 0.058) * _gauss(vv, 0.320, 0.012)  # upper lip
            disp -= 0.0036 * hs * s * mouth_w * _gauss(vv, 0.305, 0.007)                    # mouth parting
            disp += 0.0072 * hs * s * _gauss(u, 0.500, 0.055) * _gauss(vv, 0.287, 0.013)  # lower lip
            disp -= 0.0045 * hs * s * _gauss(u, 0.500, 0.062) * _gauss(vv, 0.246, 0.020)  # chin hollow
            disp += 0.0085 * hs * s * _gauss(u, 0.500, 0.066) * _gauss(vv, 0.195, 0.032)  # chin boss

            # Smooth taper off at patch outer perimeter so seam with skull/neck is invisible
            edge_u = min(1.0, min(u - 0.02, 0.98 - u) / 0.10)
            edge_v = min(1.0, min(vv - 0.06, 0.96 - vv) / 0.08)
            v.co = co + out_dir * (disp * max(0.0, edge_u) * max(0.0, edge_v))

    # Assign MAT_FACE + exact canonical UV island ONLY on clean interior front face polygons
    for poly in mesh.polygons:
        if all(vi in face_vert_uv for vi in poly.vertices):
            u_vals = [face_vert_uv[vi][0] for vi in poly.vertices]
            v_vals = [face_vert_uv[vi][1] for vi in poly.vertices]
            u_avg = sum(u_vals) / len(u_vals)
            v_avg = sum(v_vals) / len(v_vals)
            if 0.08 <= u_avg <= 0.92 and 0.10 <= v_avg <= 0.94:
                if has_face_tex:
                    poly.material_index = face_mat_idx
                    for li in poly.loop_indices:
                        vi = mesh.loops[li].vertex_index
                        uu, vv = face_vert_uv[vi]
                        uv_layer.data[li].uv = (max(0.005, min(0.995, uu)), max(0.005, min(0.995, vv)))
        elif is_garde:
            # Keep undercut material strictly behind temple face-fade border so zero stair-step shows in front!
            c = poly.center
            if c.z > 1.720 * s and c.y * fwd < 0.010 * s:
                poly.material_index = undercut_mat_idx

    mesh.update()


def _add_sculpted_ear(bm, side, s, hs, fwd, rgt, mat_idx):
    """Builds a solid contoured sculpted ear shell flush against the side of the cranium (zero wire-loop gap)."""
    sx = side * rgt
    cx = sx * 0.089 * hs * s
    cy = -0.008 * fwd * s
    cz = 1.738 * s
    rot = (
        Matrix.Translation((cx, cy, cz))
        @ Euler((math.radians(-6.0 * fwd), math.radians(10.0 * sx), math.radians(-14.0 * sx))).to_matrix().to_4x4()
    )
    ret = bmesh.ops.create_icosphere(
        bm, subdivisions=2, radius=0.023 * hs * s,
        matrix=rot @ Matrix.Diagonal((0.40, 0.72, 1.24, 1.0)),
    )
    # Sculpt inner concha hollow & slightly fuller upper helix rim + soft lower lobe
    for v in ret["verts"]:
        local = rot.inverted() @ v.co
        # Lateral outer face
        if local.x * sx > 0.0:
            rn = math.hypot(local.y / (0.016 * hs * s), (local.z + 0.002 * s) / (0.024 * hs * s))
            if rn < 0.62:
                # Subtle recessed inner ear concha
                local.x -= sx * 0.0042 * hs * s * (1.0 - (rn / 0.62) ** 2)
            elif local.z > -0.008 * s:
                # Gently raised outer helix edge
                local.x += sx * 0.0020 * hs * s
        # Slightly narrow lower ear lobe
        if local.z < -0.008 * s:
            local.y *= 0.80
        v.co = rot @ local
        for f in v.link_faces:
            f.material_index = mat_idx
            f.smooth = True


def _add_jaw_beard_shell(bm, s, hs, fwd, rgt, mat_idx, length_drop=0.068, chin_fwd=0.118, cheek_hi=1.706, fullness=1.0, uv_layer=None):
    """Sculpts a cohesive contoured jaw-wrapping beard envelope from sideburns -> cheeks -> chin (NO floating cheek tubes!)."""
    n_u, n_v = 13, 6
    grid = []
    for iv in range(n_v):
        tv = iv / (n_v - 1)  # 0 = upper cheek/jawline rim, 1 = lower cascading beard edge
        row = []
        for iu in range(n_u):
            tu = (iu / (n_u - 1) - 0.5) * 2.0  # -1..+1 (-1=right sideburn, 0=chin center, +1=left sideburn)
            ang = tu * 1.28  # wraps ~146 deg ear-to-ear cleanly along jaw contour
            ca, sa = math.cos(ang), math.sin(ang)
            # Snug against sculpted jaw at tv=0, fuller rounded drape toward tv=1
            w_env = (0.094 * hs + 0.014 * fullness * math.sin(tv * math.pi)) * (1.0 - 0.36 * (tv ** 1.5))
            d_env = (0.098 * hs + (chin_fwd - 0.098) * hs * (ca ** 2) + 0.018 * fullness * math.sin(tv * math.pi))
            # Organic ridged beard strands running vertically down
            tuft = (math.sin(tu * math.pi * 6.0) * 0.0045 + math.cos(tu * math.pi * 10.0) * 0.002) * tv * fullness
            rx = math.sin(ang) * (w_env + tuft) * s * rgt
            ry = (ca * d_env + 0.008 * hs + tuft) * s * fwd
            # Upper rim follows sideburn -> cheek dip -> lower lip (leaving upper lip & nose cleanly exposed!)
            z_top = (1.648 + (cheek_hi - 1.648) * (abs(tu) ** 1.55)) * s
            # Lower rim tapers organically to fuller central chin point
            drop = (length_drop * (0.48 + 0.52 * (ca ** 1.4)) + abs(math.sin(tu * math.pi * 5.0)) * 0.008) * s
            z = z_top - tv * drop
            row.append(bm.verts.new((rx, ry, z)))
        grid.append(row)

    for iv in range(n_v - 1):
        for iu in range(n_u - 1):
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f.material_index = mat_idx
            f.smooth = True
            if uv_layer is not None:
                f.loops[0][uv_layer].uv = (iu / (n_u - 1) * 1.4, 1.0 - iv / (n_v - 1))
                f.loops[1][uv_layer].uv = ((iu + 1) / (n_u - 1) * 1.4, 1.0 - iv / (n_v - 1))
                f.loops[2][uv_layer].uv = ((iu + 1) / (n_u - 1) * 1.4, 1.0 - (iv + 1) / (n_v - 1))
                f.loops[3][uv_layer].uv = (iu / (n_u - 1) * 1.4, 1.0 - (iv + 1) / (n_v - 1))

    # Tuck upper rim gently inward toward skull edge so zero hollow lip shows from above
    for iu in range(n_u):
        v_top = grid[0][iu]
        v_top.co.x *= 0.90
        v_top.co.y -= 0.008 * hs * fwd * s


def _add_five_finger_hand(bm, pt_palm, f_v, u_v, tang, side, s, lr, mat_idx, grip_curl=0.72, uv_layer=None):
    """
    Replaces mitten paddles with 5 individually articulated sculpted fingers:
      - Opposable 2-phalanx thumb
      - 4 distinct 3-phalanx fingers (Index, Middle, Ring, Pinky) curled naturally
        (`grip_curl=0.88` for weapon-gripping right hand, `0.36` for relaxed left/Yann hands!)
    """
    # Note: f_v points forward (+fwd), u_v points outward/up (dorsal/back of hand), tang points distally toward fingertips.
    # For gripping inward toward palm center, fingers curl toward (-u_v * 0.90 + f_v * 0.15) on outer palm!
    curl_dir = (-u_v * 0.88 + f_v * 0.18).normalized()

    # Opposable thumb (anterior +f_v edge of palm)
    th_base = pt_palm + f_v * (0.025 * lr * s) - u_v * (0.008 * lr * s) + tang * (0.004 * s)
    th_p1 = th_base + f_v * (0.022 * lr * s) + tang * (0.024 * s) - u_v * (0.012 * s)
    th_p2 = th_p1 + f_v * (0.008 * lr * s) + tang * (0.024 * s) - u_v * (0.018 * grip_curl * s)
    th_p3 = th_p2 + tang * (0.016 * s) + curl_dir * (0.018 * grip_curl * s)
    _add_tube_to_bm(
        bm, _catmull_rom_sample([th_base, th_p1, th_p2, th_p3], 7),
        [0.0125 * lr * s, 0.0110 * lr * s, 0.0098 * lr * s, 0.0090 * lr * s, 0.0080 * lr * s, 0.0070 * lr * s, 0.0056 * lr * s],
        n_seg=6, mat_index=mat_idx, uv_layer=uv_layer,
    )

    # 4 individually spaced fingers across knuckle ridge (Index, Middle, Ring, Pinky)
    finger_specs = [
        # (f_offset, length_mul, radius_mul, curl_mul, splay)
        (0.024,  1.00, 1.00, 0.96,  0.14),   # Index
        (0.008,  1.08, 1.02, 1.02,  0.03),   # Middle
        (-0.008, 1.00, 0.96, 1.06, -0.06),   # Ring
        (-0.023, 0.80, 0.86, 1.12, -0.16),   # Pinky
    ]
    knuckle_line = pt_palm + tang * (0.042 * s)
    for f_off, lmul, rmul, cmul, splay in finger_specs:
        c_amt = grip_curl * cmul
        lat = f_v * (f_off * lr * s)
        b0 = knuckle_line + lat + u_v * (0.002 * s)
        dir1 = (tang * math.cos(0.45 * c_amt) + curl_dir * math.sin(0.45 * c_amt) + f_v * splay * (1.0 - 0.5 * c_amt)).normalized()
        p1 = b0 + dir1 * (0.030 * lmul * s)
        dir2 = (tang * math.cos(1.18 * c_amt) + curl_dir * math.sin(1.18 * c_amt)).normalized()
        p2 = p1 + dir2 * (0.024 * lmul * s)
        dir3 = (tang * math.cos(1.82 * c_amt) + curl_dir * math.sin(1.82 * c_amt)).normalized()
        p3 = p2 + dir3 * (0.019 * lmul * s)
        r0 = 0.0088 * lr * rmul * s
        _add_tube_to_bm(
            bm, _catmull_rom_sample([b0, p1, p2, p3], 8),
            [r0, r0 * 0.92, r0 * 0.96, r0 * 0.84, r0 * 0.80, r0 * 0.72, r0 * 0.64, r0 * 0.48],
            n_seg=6, mat_index=mat_idx, uv_layer=uv_layer,
        )


def build_continuous_humanoid_body(spec, joints, mats, mat_slots):
    """
    Single true quad-manifold humanoid cage + post-SubSurf sculpted canonical face +
    3D ears + 5-fingered gripping hands + fold-over cuffed boots with stitched soles!
    mat_slots = [0:tunic, 1:trousers, 2:boots, 3:bracers, 4:hands/gloves, 5:skin, 6:shadow, 7:face, 8:undercut]
    """
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sw = spec["shoulder_w"]
    cw = spec["chest_w"]
    cd = spec["chest_d"]
    ww = spec["waist_w"]
    hw = spec["hip_w"]
    lr = spec["limb_r"]
    hs = spec["head_scale"]
    kind = spec["kind"]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    MAT_TUNIC, MAT_TROUSER, MAT_BOOT, MAT_BRACER, MAT_HAND, MAT_SKIN, MAT_SHADOW, MAT_FACE, MAT_UNDERCUT = range(9)

    N = 16
    torso_stations = [
        (0.915, 0.168 * hw, 0.118 * cd, 0.128 * cd, 0.000, "pelvis_bot", MAT_TROUSER),
        (0.985, 0.172 * hw, 0.118 * cd, 0.130 * cd, 0.000, "pelvis_top", MAT_TUNIC),
        (1.078, 0.150 * ww, 0.110 * cd, 0.106 * cd, 0.004, "waist",      MAT_TUNIC),
        (1.195, 0.170 * cw, 0.128 * cd, 0.120 * cd, 0.004, "rib_low",    MAT_TUNIC),
        (1.315, 0.192 * cw, 0.142 * cd, 0.128 * cd, 0.000, "chest_low",  MAT_TUNIC),
        (1.422, 0.208 * sw, 0.134 * cd, 0.126 * cd, -0.005, "chest_mid", MAT_TUNIC),
        (1.505, 0.190 * sw, 0.106 * cd, 0.110 * cd, -0.006, "sh_top",    MAT_TUNIC),
        (1.548, 0.072 * hs, 0.068 * hs, 0.072 * hs, -0.002, "neck_base", MAT_SKIN if kind in ("barde", "yann", "garde") else MAT_TUNIC),
        (1.608, 0.060 * hs, 0.060 * hs, 0.064 * hs, 0.004, "neck_top",   MAT_SKIN),
        # Sculpted Cranium Stations (heroic wider temples/brow/jaw — zero egghead!)
        (1.638, 0.075 * hs, 0.095 * hs, 0.070 * hs, 0.015, "jaw",        MAT_SKIN),
        (1.682, 0.084 * hs, 0.100 * hs, 0.090 * hs, 0.014, "mouth",      MAT_SKIN),
        (1.724, 0.091 * hs, 0.103 * hs, 0.104 * hs, 0.012, "cheek",      MAT_SKIN),
        (1.758, 0.093 * hs, 0.101 * hs, 0.112 * hs, 0.010, "eyes",       MAT_SKIN),
        (1.792, 0.092 * hs, 0.099 * hs, 0.110 * hs, 0.008, "brow",       MAT_SKIN),
        (1.826, 0.076 * hs, 0.084 * hs, 0.092 * hs, 0.004, "crown_mid",  MAT_SKIN),
        (1.848, 0.036 * hs, 0.040 * hs, 0.044 * hs, 0.002, "crown_top",  MAT_SKIN),
    ]

    torso_rings = []
    for z_u, rx_u, ryf_u, ryb_u, yoff_u, tag, _mi in torso_stations:
        ring = []
        z = z_u * s
        for k in range(N):
            ang = (k + 0.5) * (2.0 * math.pi / N)
            ca, sa = math.cos(ang), math.sin(ang)
            rx = rx_u * s
            ry = (ryf_u if sa >= 0 else ryb_u) * s
            x = ca * rx * rgt
            y = (sa * ry + yoff_u * s) * fwd

            if tag in ("chest_low", "chest_mid"):
                # Sculpted pectorals + sternum groove + back spine furrow
                if sa > 0.45:
                    pec = math.sin(min(1.0, abs(ca) / 0.72) * math.pi)
                    y += 0.012 * cw * s * fwd * pec * (sa ** 1.4)
                elif sa < -0.7:
                    y += 0.009 * s * fwd * (1.0 - abs(ca) * 1.8)
            elif tag == "sh_top":
                # Subtle clavicles & trapezius slope
                if sa > 0.55 and 0.18 < abs(ca) < 0.78:
                    z += 0.006 * s
                    y += 0.007 * s * fwd
            elif tag == "jaw":
                if sa > 0.65:
                    y += 0.012 * hs * s * fwd * (sa ** 2)
                if abs(ca) > 0.55 and sa > -0.2:
                    x *= 0.94
            elif tag == "cheek":
                if sa > 0.45 and 0.35 < abs(ca) < 0.78:
                    x *= 1.04
                    y += 0.005 * hs * s * fwd
            elif tag == "brow":
                if sa < -0.5:
                    y -= 0.010 * hs * s * fwd  # occipital fullness

            ring.append(bm.verts.new((x, y, z)))
        torso_rings.append(ring)

    torso_faces = {}
    for i in range(len(torso_rings) - 1):
        r0, r1 = torso_rings[i], torso_rings[i + 1]
        tag1 = torso_stations[i + 1][5]
        mat_i = torso_stations[i + 1][6]
        v0 = i / max(1, len(torso_rings) - 1)
        v1 = (i + 1) / max(1, len(torso_rings) - 1)
        for k in range(N):
            kn = (k + 1) % N
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            face_mat = mat_i
            if kind == "ombrier" and tag1 in ("jaw", "mouth", "cheek", "eyes", "brow", "crown_mid", "crown_top"):
                face_mat = MAT_SHADOW
            f.material_index = face_mat
            f.smooth = True
            u0, u1 = k / N, (k + 1) / N
            f.loops[0][uv_layer].uv = (u0 * 1.6, v0 * 2.2)
            f.loops[1][uv_layer].uv = (u1 * 1.6, v0 * 2.2)
            f.loops[2][uv_layer].uv = (u1 * 1.6, v1 * 2.2)
            f.loops[3][uv_layer].uv = (u0 * 1.6, v1 * 2.2)
            torso_faces[(i, k)] = f

    crown_center = bm.verts.new((0.0, 0.002 * fwd * s, 1.872 * s))
    top_ring = torso_rings[-1]
    for k in range(N):
        kn = (k + 1) % N
        f = bm.faces.new((top_ring[k], top_ring[kn], crown_center))
        f.material_index = MAT_SHADOW if kind == "ombrier" else MAT_SKIN
        f.smooth = True

    # Seamless 10-vertex crotch saddle & legs -> fold-over cuffed boots with stitched sole welt at Z=0!
    pb = torso_rings[0]
    z_crotch = 0.858 * s
    c1R = bm.verts.new((0.018 * rgt * s, 0.032 * fwd * s, z_crotch))
    c1L = bm.verts.new((-0.018 * rgt * s, 0.032 * fwd * s, z_crotch))
    c2R = bm.verts.new((0.018 * rgt * s, -0.032 * fwd * s, z_crotch))
    c2L = bm.verts.new((-0.018 * rgt * s, -0.032 * fwd * s, z_crotch))
    for q in ((pb[3], pb[4], c1L, c1R), (c1R, c1L, c2L, c2R), (c2R, c2L, pb[11], pb[12])):
        f = bm.faces.new(q)
        f.material_index = MAT_TROUSER
        f.smooth = True

    leg_r_top = [pb[12], pb[13], pb[14], pb[15], pb[0], pb[1], pb[2], pb[3], c1R, c2R]
    leg_l_top = [pb[4], pb[5], pb[6], pb[7], pb[8], pb[9], pb[10], pb[11], c2L, c1L]

    def build_leg_chain(start_loop, side):
        hx = joints[f"th_{'R' if side > 0 else 'L'}"].x
        base_angles = [math.atan2(v.co.y * fwd, (v.co.x - hx) * rgt) for v in start_loop]
        stations = [
            (0.808, 1.00, 0.002, 0.090 * lr, 0.096 * lr, MAT_TROUSER, "thigh_hi"),
            (0.678, 1.01, 0.007, 0.078 * lr, 0.083 * lr, MAT_TROUSER, "thigh_lo"),
            (0.556, 1.02, 0.014, 0.066 * lr, 0.071 * lr, MAT_TROUSER, "knee_hi"),
            (0.506, 1.02, 0.018, 0.063 * lr, 0.070 * lr, MAT_TROUSER, "knee_mid"),
            (0.456, 1.02, 0.010, 0.061 * lr, 0.066 * lr, MAT_TROUSER, "knee_lo"),
            # Distinct fold-over cuffed leather boot lip!
            (0.402, 1.03, -0.003, 0.076 * lr, 0.080 * lr, MAT_BOOT,   "boot_cuff_hi"),
            (0.352, 1.03, -0.005, 0.079 * lr, 0.082 * lr, MAT_BOOT,   "boot_cuff_lip"),
            (0.332, 1.03, -0.006, 0.064 * lr, 0.068 * lr, MAT_BOOT,   "boot_shaft_in"),
            (0.242, 1.04, -0.013, 0.058 * lr, 0.064 * lr, MAT_BOOT,   "calf_hi"),
            (0.118, 1.04, -0.012, 0.049 * lr, 0.057 * lr, MAT_BOOT,   "ankle"),
            (0.064, 1.05, 0.026, 0.053 * lr, 0.114 * lr, MAT_BOOT,    "foot_instep"),
            (0.026, 1.05, 0.044, 0.060 * lr, 0.136 * lr, MAT_BOOT,    "foot_welt"),
            (0.000, 1.05, 0.042, 0.054 * lr, 0.129 * lr, MAT_BOOT,    "sole_edge"),
        ]
        prev_ring = start_loop
        for si, (zu, cxm, yo, rxu, ryu, mi, tag) in enumerate(stations):
            cur_ring = []
            z = zu * s
            cx = hx * cxm
            for ang in base_angles:
                ca, sa = math.cos(ang), math.sin(ang)
                rx, ry = rxu * s, ryu * s
                if tag in ("foot_instep", "foot_welt", "sole_edge"):
                    if sa > 0.0:
                        ry *= 1.18
                        rx *= (1.0 - 0.16 * (sa ** 2))
                    else:
                        ry *= 0.72
                        rx *= 0.88
                elif tag == "knee_mid" and sa > 0.5:
                    ry *= 1.08  # patella knee cap definition
                elif tag == "calf_hi" and sa < -0.3:
                    ry *= 1.16  # sculpted gastrocnemius calf
                x = cx + ca * rx * rgt
                y = (yo * s + sa * ry) * fwd
                cur_ring.append(bm.verts.new((x, y, z)))

            v0 = si / max(1, len(stations))
            v1 = (si + 1) / max(1, len(stations))
            for k in range(10):
                kn = (k + 1) % 10
                f = bm.faces.new((prev_ring[k], prev_ring[kn], cur_ring[kn], cur_ring[k]))
                f.material_index = mi
                f.smooth = True
                f.loops[0][uv_layer].uv = (k / 10.0 * 1.4, v0 * 2.0)
                f.loops[1][uv_layer].uv = ((k + 1) / 10.0 * 1.4, v0 * 2.0)
                f.loops[2][uv_layer].uv = ((k + 1) / 10.0 * 1.4, v1 * 2.0)
                f.loops[3][uv_layer].uv = (k / 10.0 * 1.4, v1 * 2.0)
            prev_ring = cur_ring

        sole_center = bm.verts.new((hx * 1.05, 0.042 * fwd * s, 0.0))
        for k in range(10):
            kn = (k + 1) % 10
            f = bm.faces.new((prev_ring[k], prev_ring[kn], sole_center))
            f.material_index = MAT_BOOT
            f.smooth = True

    build_leg_chain(leg_r_top, +1.0)
    build_leg_chain(leg_l_top, -1.0)

    # Seamless 10-vertex shoulder T-branch -> arms -> palm -> 5 individually sculpted fingers!
    palm_frames = {}

    def build_arm_branch(side):
        tag = "R" if side > 0 else "L"
        if side > 0:
            patch_cols = [14, 15, 0]
            r_bot, r_mid, r_top = torso_rings[4], torso_rings[5], torso_rings[6]
            arm_loop0 = [
                r_bot[14], r_bot[15], r_bot[0], r_bot[1],
                r_mid[1], r_top[1], r_top[0], r_top[15], r_top[14], r_mid[14],
            ]
        else:
            patch_cols = [6, 7, 8]
            r_bot, r_mid, r_top = torso_rings[4], torso_rings[5], torso_rings[6]
            arm_loop0 = [
                r_bot[6], r_bot[7], r_bot[8], r_bot[9],
                r_mid[9], r_top[9], r_top[8], r_top[7], r_top[6], r_mid[6],
            ]

        to_del = []
        for ri in (4, 5):
            for ci in patch_cols:
                f = torso_faces.get((ri, ci))
                if f is not None and f.is_valid:
                    to_del.append(f)
        bmesh.ops.delete(bm, geom=to_del, context="FACES_ONLY")

        p_ua = joints[f"ua_{tag}"]
        p_fa = joints[f"fa_{tag}"]
        p_ha = joints[f"ha_{tag}"]
        p_tip = joints[f"ha_tip_{tag}"]

        d0 = (p_fa - p_ua).normalized()
        fwd_vec = d0.cross(Vector((0, 0, 1))).normalized()
        if fwd_vec.dot(Vector((0, fwd, 0))) < 0:
            fwd_vec = -fwd_vec
        up_vec = fwd_vec.cross(d0).normalized()
        if up_vec.z < 0:
            up_vec = -up_vec

        c0 = sum((v.co for v in arm_loop0), Vector((0, 0, 0))) / 10.0
        loop_angles = [math.atan2((v.co - c0).dot(up_vec), (v.co - c0).dot(fwd_vec)) for v in arm_loop0]

        hand_mat = MAT_SKIN if kind == "yann" else MAT_HAND
        upper_mat = MAT_TUNIC
        elbow_mat = MAT_BRACER
        arm_stations = [
            (p_ua.lerp(p_fa, 0.14), 0.072 * lr, 0.076 * lr, upper_mat, "deltoid"),
            (p_ua.lerp(p_fa, 0.45), 0.056 * lr, 0.059 * lr, upper_mat, "bicep"),
            (p_ua.lerp(p_fa, 0.85), 0.050 * lr, 0.052 * lr, upper_mat, "elbow_hi"),
            (p_fa,                  0.049 * lr, 0.051 * lr, upper_mat, "elbow_mid"),
            (p_fa.lerp(p_ha, 0.16), 0.050 * lr, 0.050 * lr, elbow_mat, "elbow_lo"),
            (p_fa.lerp(p_ha, 0.48), 0.052 * lr, 0.049 * lr, elbow_mat, "bracer_hi"),
            (p_fa.lerp(p_ha, 0.84), 0.043 * lr, 0.039 * lr, elbow_mat, "bracer_lo"),
            (p_ha,                  0.036 * lr, 0.029 * lr, hand_mat,  "wrist"),
            (p_ha.lerp(p_tip, 0.34), 0.041 * lr, 0.022 * lr, hand_mat, "palm"),
            (p_ha.lerp(p_tip, 0.56), 0.040 * lr, 0.018 * lr, hand_mat, "knuckles"),
        ]

        prev_ring = arm_loop0
        for si, (pt, rf_u, ru_u, mi, st_tag) in enumerate(arm_stations):
            if si == 0:
                tang = (arm_stations[1][0] - p_ua).normalized()
            elif si < len(arm_stations) - 1:
                tang = (arm_stations[si + 1][0] - arm_stations[si - 1][0]).normalized()
            else:
                tang = (arm_stations[-1][0] - arm_stations[-2][0]).normalized()

            f_v = (fwd_vec - tang * fwd_vec.dot(tang)).normalized()
            u_v = f_v.cross(tang).normalized()
            if u_v.z < 0:
                u_v = -u_v

            flare = 1.13 if st_tag == "bracer_hi" else 1.0
            cur_ring = []
            for ang in loop_angles:
                ca, sa = math.cos(ang), math.sin(ang)
                cur_ring.append(bm.verts.new(pt + f_v * (ca * rf_u * flare * s) + u_v * (sa * ru_u * flare * s)))

            if st_tag == "palm":
                palm_frames[tag] = (pt.copy(), f_v.copy(), u_v.copy(), tang.copy(), side)

            v0 = si / max(1, len(arm_stations))
            v1 = (si + 1) / max(1, len(arm_stations))
            for k in range(10):
                kn = (k + 1) % 10
                f = bm.faces.new((prev_ring[k], prev_ring[kn], cur_ring[kn], cur_ring[k]))
                f.material_index = mi
                f.smooth = True
                f.loops[0][uv_layer].uv = (k / 10.0 * 1.2, v0 * 1.8)
                f.loops[1][uv_layer].uv = ((k + 1) / 10.0 * 1.2, v0 * 1.8)
                f.loops[2][uv_layer].uv = ((k + 1) / 10.0 * 1.2, v1 * 1.8)
                f.loops[3][uv_layer].uv = (k / 10.0 * 1.2, v1 * 1.8)
            prev_ring = cur_ring

        kn_c = bm.verts.new(arm_stations[-1][0] + (arm_stations[-1][0] - arm_stations[-2][0]).normalized() * (0.008 * s))
        for k in range(10):
            kn = (k + 1) % 10
            f = bm.faces.new((prev_ring[k], prev_ring[kn], kn_c))
            f.material_index = hand_mat
            f.smooth = True

    build_arm_branch(+1.0)
    build_arm_branch(-1.0)

    # Keep SubSurf(2) ONLY on the seamless core body + sculpted face (~12k tris total instead of 44k!)
    obj = finalize_mesh_object(
        f"{kind}_BodyMesh",
        bm,
        mat_slots,
        subsurf_levels=2,
        solidify_thickness=0.0,
        skip_ao=True,
    )

    _sculpt_and_map_head_face(
        obj, spec, joints,
        face_mat_idx=MAT_FACE,
        undercut_mat_idx=MAT_UNDERCUT,
        has_face_tex=(kind != "ombrier"),
        is_garde=(kind == "garde"),
    )

    def body_ao_bias(co, normal):
        mult = 1.0
        if 1.62 * s < co.z < 1.85 * s and co.y * fwd > 0.03 * s and kind != "ombrier":
            if 1.72 * s < co.z < 1.78 * s:
                mult *= 0.90 + 0.10 * max(0.0, normal.z)
            return max(0.84, mult)
        if 1.54 * s < co.z < 1.63 * s and normal.z < 0.1:
            mult *= 0.84
        if co.z < 0.10 * s:
            mult *= 0.78 + 0.22 * (co.z / (0.10 * s))
        return mult

    bake_cavity_ao(obj.data, ao_bias_fn=body_ao_bias)
    obj["_pab_palm_frames"] = True
    # Store palm frames on a module-level cache so attach_fingers_and_ears can build crisp low-poly attachments!
    _LAST_PALM_FRAMES.clear()
    _LAST_PALM_FRAMES.update(palm_frames)
    return obj


_LAST_PALM_FRAMES = {}


def attach_fingers_and_ears(arm_obj, spec, joints, body_mats):
    """Attaches crisp sculpted 5-fingered gripping hands & solid contoured ears outside SubSurf(2)."""
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    lr = spec["limb_r"]
    hs = spec["head_scale"]
    kind = spec["kind"]
    hand_mat_obj = body_mats[5] if kind == "yann" else body_mats[4]
    skin_mat_obj = body_mats[5]

    for tag, (pt_p, f_v, u_v, tang, side) in _LAST_PALM_FRAMES.items():
        bm_f = bmesh.new()
        uv_f = bm_f.loops.layers.uv.new("UVMap")
        if kind == "yann":
            grip = 0.30
        elif side > 0:
            grip = 0.86
        else:
            grip = 0.38
        _add_five_finger_hand(bm_f, pt_p, f_v, u_v, tang, side, s, lr, 0, grip_curl=grip, uv_layer=uv_f)
        f_obj = finalize_mesh_object(f"{kind}_HandFingers_{tag}", bm_f, [hand_mat_obj], subsurf_levels=0, uv_mode="box")
        bind_and_weight_mesh(f_obj, arm_obj, joints, rigid_bone=f"Hand_{tag}")

    if kind != "ombrier":
        bm_e = bmesh.new()
        _add_sculpted_ear(bm_e, +1.0, s, hs, fwd, rgt, 0)
        _add_sculpted_ear(bm_e, -1.0, s, hs, fwd, rgt, 0)
        e_obj = finalize_mesh_object(f"{kind}_Ears", bm_e, [skin_mat_obj], subsurf_levels=0, uv_mode="box")
        bind_and_weight_mesh(e_obj, arm_obj, joints, rigid_bone="Head")


# =============================================================================
# 2. SCULPTED LAYERED GARMENT, HOOD, CLOAK, BROOCH, BELT & LANTERN BUILDERS
# =============================================================================
def create_sculpted_garment(
    name,
    spec,
    joints,
    mat,
    stations,
    n_seg=24,
    fold_amp=0.008,
    fold_freqs=(5, 9),
    open_front_angle=0.0,
    hem_tatter_amp=0.0,
    solidify=0.011,
    subsurf=2,
    pin_v_bottom=True,
    domain="COAT_SKIRT",
    ao_bias_fn=None,
    uv_rep_u=2.0,
):
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    n_st = len(stations)

    is_open = open_front_angle > 1e-3
    if is_open:
        a_start = math.pi * 0.5 + open_front_angle * 0.5
        a_end = math.pi * 2.5 - open_front_angle * 0.5
        col_count = n_seg + 1
    else:
        a_start = 0.0
        a_end = math.pi * 2.0
        col_count = n_seg

    rings = []
    for si, (zu, rxu, ryfu, rybu, yo, fmult) in enumerate(stations):
        ring = []
        v_norm = si / max(1, n_st - 1)
        for k in range(col_count):
            u_norm = k / max(1, n_seg)
            ang = a_start + (a_end - a_start) * u_norm
            ca, sa = math.cos(ang), math.sin(ang)

            fold = 0.0
            for fi, freq in enumerate(fold_freqs):
                fold += math.sin(ang * freq + fi * 1.7 + v_norm * 1.4) * (0.65 if fi == 0 else 0.35)
            dr = fold * fold_amp * fmult * s

            rx = rxu * s + dr
            ry = (ryfu if sa >= 0 else rybu) * s + dr

            z_off = 0.0
            if hem_tatter_amp > 0.0 and v_norm < 0.25:
                t_hem = 1.0 - v_norm / 0.25
                z_off = (
                    math.sin(ang * 7.0 + 0.4) * 0.55
                    + math.cos(ang * 13.0 - 1.1) * 0.45
                ) * hem_tatter_amp * t_hem * s

            x = ca * rx * rgt
            y = (sa * ry + yo * s) * fwd
            z = zu * s + z_off
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    for si in range(n_st - 1):
        r0, r1 = rings[si], rings[si + 1]
        v0 = si / max(1, n_st - 1)
        v1 = (si + 1) / max(1, n_st - 1)
        if not pin_v_bottom:
            v0, v1 = v0 * 1.6, v1 * 1.6
        for k in range(n_seg):
            kn = (k + 1) if is_open else ((k + 1) % n_seg)
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.material_index = 0
            f.smooth = True
            u0 = k / n_seg * uv_rep_u
            u1 = (k + 1) / n_seg * uv_rep_u
            f.loops[0][uv_layer].uv = (u0, v0)
            f.loops[1][uv_layer].uv = (u1, v0)
            f.loops[2][uv_layer].uv = (u1, v1)
            f.loops[3][uv_layer].uv = (u0, v1)

    return finalize_mesh_object(
        name, bm, [mat],
        subsurf_levels=subsurf,
        solidify_thickness=solidify * s,
        solidify_offset=0.2,
        ao_bias_fn=ao_bias_fn,
    )


def create_draped_hood(name, spec, joints, mat_outer, mat_void, style="storm"):
    """Sculpts a rich multi-fold medieval hood + collarbone shawl cowl."""
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    hs = spec["head_scale"]
    sw = spec["shoulder_w"]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    shawl_stations = [
        (1.390, 0.212 * sw, 0.156, 0.144, -0.006, 1.0),
        (1.445, 0.206 * sw, 0.150, 0.140, -0.004, 0.85),
        (1.498, 0.178 * sw, 0.128, 0.124, -0.002, 0.75),
        (1.548, 0.120 * hs, 0.112, 0.114, 0.002, 0.85),
        (1.596, 0.108 * hs, 0.104, 0.110, 0.004, 0.65),
    ]
    n_col = 22
    shawl_rings = []
    for si, (zu, rxu, ryfu, rybu, yo, fm) in enumerate(shawl_stations):
        ring = []
        for k in range(n_col):
            ang = (k / n_col) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            fold = (math.sin(ang * 5.0 + si * 0.8) * 0.009 + math.cos(ang * 9.0) * 0.004) * fm * s
            z_drape = -0.025 * s * (1.0 - si / 4.0) * (max(0.0, sa) * 0.85 + max(0.0, -sa) * 0.65)
            x = ca * (rxu * s + fold) * rgt
            y = (sa * ((ryfu if sa >= 0 else rybu) * s + fold) + yo * s) * fwd
            ring.append(bm.verts.new((x, y, zu * s + z_drape)))
        shawl_rings.append(ring)

    for si in range(len(shawl_rings) - 1):
        r0, r1 = shawl_rings[si], shawl_rings[si + 1]
        for k in range(n_col):
            kn = (k + 1) % n_col
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_layer].uv = (k / n_col * 1.6, si / 4.0)
            f.loops[1][uv_layer].uv = ((k + 1) / n_col * 1.6, si / 4.0)
            f.loops[2][uv_layer].uv = ((k + 1) / n_col * 1.6, (si + 1) / 4.0)
            f.loops[3][uv_layer].uv = (k / n_col * 1.6, (si + 1) / 4.0)

    if style == "cowl_halfback":
        n_u, n_v = 18, 9
        cgrid = []
        for iv in range(n_v):
            tv = iv / (n_v - 1)
            row = []
            for iu in range(n_u):
                tu = iu / (n_u - 1)
                ang = (tu - 0.5) * math.pi * 1.24
                rad_x = (0.122 + 0.048 * math.sin(tv * math.pi)) * hs * (1.0 - 0.42 * (tv ** 2))
                rad_y = (0.116 + 0.090 * tv) * hs
                pleat = (math.sin(tv * math.pi * 3.5 + tu * 7.0) * 0.011 + math.cos(tu * 11.0) * 0.004) * s
                x = math.sin(ang) * rad_x * s * rgt
                y = (-math.cos(ang) * rad_y - 0.018 * tv) * s * fwd + pleat * 0.5 * fwd
                z = (1.608 - tv * 0.155 + math.sin(tv * math.pi) * 0.028 + abs(tu - 0.5) * 0.020) * s
                row.append(bm.verts.new((x, y, z)))
            cgrid.append(row)
        for iv in range(n_v - 1):
            for iu in range(n_u - 1):
                f = bm.faces.new((cgrid[iv][iu], cgrid[iv][iu + 1], cgrid[iv + 1][iu + 1], cgrid[iv + 1][iu]))
                f.material_index = 0
                f.smooth = True
                f.loops[0][uv_layer].uv = (iu / (n_u - 1) * 1.4, iv / (n_v - 1))
                f.loops[1][uv_layer].uv = ((iu + 1) / (n_u - 1) * 1.4, iv / (n_v - 1))
                f.loops[2][uv_layer].uv = ((iu + 1) / (n_u - 1) * 1.4, (iv + 1) / (n_v - 1))
                f.loops[3][uv_layer].uv = (iu / (n_u - 1) * 1.4, (iv + 1) / (n_v - 1))
    else:
        n_arch, n_depth = 18, 12
        hood_grid = []
        for j in range(n_depth):
            t = j / (n_depth - 1)
            row = []
            for i in range(n_arch):
                u = i / (n_arch - 1)
                phi = (u - 0.5) * math.pi * 1.56
                sin_p, cos_p = math.sin(phi), math.cos(phi)
                lower_t = max(0.0, -cos_p)
                if style == "marsh":
                    y_base = (0.146 - t * 0.312) * hs
                    env_w = (1.0 - 0.56 * (t ** 1.6)) + 0.09 * math.sin(t * math.pi)
                    env_h = (1.0 - 0.38 * (t ** 1.7)) + 0.12 * math.sin(t * math.pi)
                    r_w = 0.128 * env_w * hs
                    r_h = 0.156 * env_h * hs
                    z_center = (1.750 - 0.052 * (t ** 1.4)) * s
                    peak_tip = 0.032 * s * math.exp(-((u - 0.5) / 0.17) ** 2) * (1.0 - t * 0.65)
                    brow_fwd = 0.028 * hs * math.exp(-((u - 0.5) / 0.24) ** 2) * (1.0 - t) ** 1.6
                    brow_drop = -0.028 * s * math.exp(-((u - 0.5) / 0.22) ** 2) * (1.0 - t) ** 2.0
                    jag = math.sin(u * 23.0) * 0.012 * s * (1.0 - t) ** 1.5
                else:
                    # Passeur storm hood: snug overhanging traveler hood hugging brow (cliff-menhir.jpeg!)
                    y_base = (0.118 - t * 0.285) * hs
                    env_w = (1.0 - 0.52 * (t ** 1.75)) + 0.10 * math.sin(t * math.pi)
                    env_h = (1.0 - 0.32 * (t ** 1.85)) + 0.10 * math.sin(t * math.pi)
                    r_w = 0.114 * env_w * hs
                    r_h = 0.128 * env_h * hs
                    z_center = (1.734 - 0.040 * (t ** 1.45)) * s
                    peak_tip = 0.018 * s * math.exp(-((u - 0.5) / 0.22) ** 2) * (1.0 - t * 0.65)
                    brow_fwd = 0.046 * hs * math.exp(-((u - 0.5) / 0.28) ** 2) * (1.0 - t) ** 1.5
                    brow_drop = -0.034 * s * math.exp(-((u - 0.5) / 0.26) ** 2) * (1.0 - t) ** 1.8
                    jag = 0.0

                pleat = (math.sin(t * math.pi * 4.0 + u * 7.0) * 0.007 + math.cos(t * math.pi * 2.0 - u * 5.0) * 0.003) * s * (1.0 - t * 0.45)
                x = sin_p * r_w * (1.0 - 0.10 * lower_t) * s * rgt
                z = max(1.535 * s, z_center + cos_p * r_h * s + peak_tip + brow_drop + pleat)
                if lower_t > 0.0:
                    z = z * (1.0 - lower_t * 0.35) + (1.555 * s) * (lower_t * 0.35)
                y = ((y_base + brow_fwd) * s + jag - lower_t * 0.030 * s * (1.0 - t) + pleat * 0.5) * fwd
                if t > 0.72:
                    z -= (t - 0.72) * 0.15 * s * max(0.0, cos_p)
                row.append(bm.verts.new((x, y, z)))
            hood_grid.append(row)

        for j in range(n_depth - 1):
            for i in range(n_arch - 1):
                f = bm.faces.new((hood_grid[j][i], hood_grid[j][i + 1], hood_grid[j + 1][i + 1], hood_grid[j + 1][i]))
                f.material_index = 0
                f.smooth = True
                f.loops[0][uv_layer].uv = (i / (n_arch - 1) * 1.4, 0.20 + j / (n_depth - 1) * 0.80)
                f.loops[1][uv_layer].uv = ((i + 1) / (n_arch - 1) * 1.4, 0.20 + j / (n_depth - 1) * 0.80)
                f.loops[2][uv_layer].uv = ((i + 1) / (n_arch - 1) * 1.4, 0.20 + (j + 1) / (n_depth - 1) * 0.80)
                f.loops[3][uv_layer].uv = (i / (n_arch - 1) * 1.4, 0.20 + (j + 1) / (n_depth - 1) * 0.80)

        rear_pt = bm.verts.new((0.0, (-0.180 if style != "marsh" else -0.198) * hs * fwd * s, 1.662 * s))
        for i in range(n_arch - 1):
            f = bm.faces.new((hood_grid[-1][i], hood_grid[-1][i + 1], rear_pt))
            f.material_index = 0
            f.smooth = True

    def hood_ao_bias(co, normal):
        inward = (Vector((0.0, 0.02 * fwd * s, 1.73 * s)) - co)
        if inward.length > 1e-4 and normal.dot(inward.normalized()) > 0.24 and co.z > 1.58 * s:
            return 0.34 if style != "storm" else 0.48
        return 1.0

    return finalize_mesh_object(
        name, bm, [mat_outer, mat_void],
        subsurf_levels=1,
        solidify_thickness=0.011 * s,
        solidify_offset=0.25,
        ao_bias_fn=hood_ao_bias,
    )


def create_sweeping_cloak(
    name,
    spec,
    joints,
    mat_cloak,
    mat_clasp,
    asymmetric_sweep=0.24,
    tattered=False,
    hem_z_u=0.24,
    pin_v_bottom=False,
    ornate_brooch=False,
    brooch_pos=None,
):
    """Sculpts an asymmetric sweeping cloak + optional ornate circular Celtic bronze brooch with planar UV."""
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sw = spec["shoulder_w"]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    n_u, n_v = 16, 16

    grid = []
    for iv in range(n_v):
        v = iv / (n_v - 1)
        row = []
        for iu in range(n_u):
            u = iu / (n_u - 1)
            u_c = (u - 0.5) * 2.0
            half_w = (0.218 * sw + v * 0.275 + (v ** 2) * 0.09) * s
            sweep_x = -asymmetric_sweep * (v ** 1.32) * s
            x_local = -u_c * half_w + sweep_x

            asym_drop = 0.055 * s * v * (u - 0.3)
            tatter = 0.0
            if tattered and v > 0.68:
                tv = (v - 0.68) / 0.32
                tatter = (
                    math.sin(u * 21.0 + 0.5) * 0.062
                    + math.cos(u * 35.0 - 0.9) * 0.036
                ) * tv * s
            z = (1.500 * (1.0 - v) + hem_z_u * v) * s - asym_drop + tatter

            shoulder_wrap = math.cos(u_c * math.pi * 0.48) * 0.034 * s * (1.0 - min(1.0, v * 3.0))
            billow_back = -(0.168 + 0.145 * v + 0.118 * (v ** 1.7)) * s
            pleat = (
                math.sin(u * math.pi * 5.0 + v * 1.3) * 0.024
                + math.cos(u * math.pi * 9.0 - v * 1.9) * 0.011
            ) * (0.18 + 0.82 * v) * s

            y_local = billow_back + shoulder_wrap + pleat
            row.append(bm.verts.new((x_local * rgt, y_local * fwd, z)))
        grid.append(row)

    for iv in range(n_v - 1):
        for iu in range(n_u - 1):
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            if pin_v_bottom:
                v0 = 1.0 - iv / (n_v - 1)
                v1 = 1.0 - (iv + 1) / (n_v - 1)
            else:
                v0 = iv / (n_v - 1) * 1.4
                v1 = (iv + 1) / (n_v - 1) * 1.4
            u0 = iu / (n_u - 1) * (1.0 if pin_v_bottom else 1.5)
            u1 = (iu + 1) / (n_u - 1) * (1.0 if pin_v_bottom else 1.5)
            f.loops[0][uv_layer].uv = (u0, v0)
            f.loops[1][uv_layer].uv = (u1, v0)
            f.loops[2][uv_layer].uv = (u1, v1)
            f.loops[3][uv_layer].uv = (u0, v1)

    cloak_obj = finalize_mesh_object(
        name, bm, [mat_cloak],
        subsurf_levels=1,
        solidify_thickness=0.0085 * s,
        solidify_offset=0.0,
    )

    bm_c = bmesh.new()
    uv_c = bm_c.loops.layers.uv.new("UVMap")
    cp = brooch_pos if brooch_pos is not None else Vector((-0.075 * sw * rgt * s, -0.180 * fwd * s, 1.415 * s))
    rad = (0.056 if ornate_brooch else 0.042) * s
    depth = (0.018 if ornate_brooch else 0.014) * s
    rot_m = Euler((math.radians(90 * fwd), 0, math.radians(-10 * rgt if not ornate_brooch else 0.0))).to_matrix().to_4x4()
    bmesh.ops.create_cone(
        bm_c, cap_ends=True, cap_tris=False, segments=24 if ornate_brooch else 14,
        radius1=rad, radius2=rad * 0.90, depth=depth,
        matrix=Matrix.Translation(cp) @ rot_m,
    )
    # Exact planar circular UV [0..1]x[0..1] mapped cleanly onto the outward brooch face!
    for f in bm_c.faces:
        f.material_index = 0
        f.smooth = True
        for lp in f.loops:
            rel = lp.vert.co - cp
            # Viewer looking at character's back sees +rgt on viewer-right!
            # Check: Hero (fwd=+1, rgt=+1), cam at -Y looking +Y -> viewer-right is +X -> +rel.x*rgt!
            uu = 0.5 + (rel.x * rgt) / (rad * 2.02)
            vv = 0.5 + rel.z / (rad * 2.02)
            lp[uv_c].uv = (max(0.01, min(0.99, uu)), max(0.01, min(0.99, vv)))

    if ornate_brooch:
        # Beveled bronze bezel ring around medallion + two leather shoulder-pin straps!
        rim_pts = [
            cp + Vector((math.cos(k / 24.0 * 2.0 * math.pi) * rad * 0.98 * rgt,
                         -0.004 * fwd * s,
                         math.sin(k / 24.0 * 2.0 * math.pi) * rad * 0.98))
            for k in range(25)
        ]
        _add_tube_to_bm(bm_c, rim_pts, [0.0072 * s] * 25, n_seg=6, mat_index=0, cap_start=False, cap_end=False)

    clasp_obj = finalize_mesh_object(
        f"{name}_Brooch", bm_c, [mat_clasp], subsurf_levels=0,
    )
    return cloak_obj, clasp_obj


def create_lamellar_pauldron(name, spec, joints, side, mat_plate, mat_rivet, n_lames=3, heavy=False):
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sx = side * rgt
    ua = joints[f"ua_{'R' if side > 0 else 'L'}"]
    fa = joints[f"fa_{'R' if side > 0 else 'L'}"]
    arm_dir = (fa - ua).normalized()

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    for li in range(n_lames):
        frac = li / max(1, n_lames)
        center = ua + arm_dir * (frac * 0.140 * s) + Vector((0.020 * sx * s, 0.0, (0.044 - frac * 0.032) * s))
        r_arc = (0.110 if heavy else 0.095) * (1.0 - frac * 0.10) * s
        w_lame = (0.088 if heavy else 0.076) * s

        n_a, n_w = 12, 3
        grid = []
        for iw in range(n_w):
            tw = iw / (n_w - 1)
            row = []
            for ia in range(n_a):
                ta = ia / (n_a - 1)
                ang = (ta - 0.5) * math.pi * 1.22
                dome = math.sin(tw * math.pi) * 0.014 * s
                lip = 0.011 * s if iw == n_w - 1 else 0.0
                px = center.x + sx * (tw * w_lame * 0.85 + (math.cos(ang) * 0.045 * s + lip))
                py = center.y + math.sin(ang) * r_arc * fwd
                pz = center.z + math.cos(ang) * r_arc * 0.62 - tw * w_lame * 0.66 + dome
                row.append(bm.verts.new((px, py, pz)))
            grid.append(row)

        for iw in range(n_w - 1):
            for ia in range(n_a - 1):
                f = bm.faces.new((grid[iw][ia], grid[iw][ia + 1], grid[iw + 1][ia + 1], grid[iw + 1][ia]))
                f.material_index = 0
                f.smooth = True
                f.loops[0][uv_layer].uv = (ia / (n_a - 1), iw / (n_w - 1))
                f.loops[1][uv_layer].uv = ((ia + 1) / (n_a - 1), iw / (n_w - 1))
                f.loops[2][uv_layer].uv = ((ia + 1) / (n_a - 1), (iw + 1) / (n_w - 1))
                f.loops[3][uv_layer].uv = (ia / (n_a - 1), (iw + 1) / (n_w - 1))

        for ang_r in (-0.95, -0.35, 0.35, 0.95):
            rp = Vector((
                center.x + sx * (0.046 * s + math.cos(ang_r) * 0.052 * s),
                center.y + math.sin(ang_r) * r_arc * 0.95 * fwd,
                center.z + math.cos(ang_r) * r_arc * 0.64 - 0.025 * s,
            ))
            ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.0075 * s, matrix=Matrix.Translation(rp))
            for v in ret["verts"]:
                for f in v.link_faces:
                    f.material_index = 1
                    f.smooth = True

    return finalize_mesh_object(
        name, bm, [mat_plate, mat_rivet],
        subsurf_levels=1,
        solidify_thickness=0.0095 * s,
        solidify_offset=0.5,
    )


def create_waist_belt_and_buckle(name, spec, joints, mat_belt, mat_buckle, z_u=1.035, thick=0.036):
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    ww = spec["waist_w"]
    cd = spec["chest_d"]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    n_seg = 24
    rx = (0.172 * ww + 0.020) * s
    ryf = (0.128 * cd + 0.020) * s
    ryb = (0.126 * cd + 0.020) * s
    z0 = (z_u - thick * 0.5) * s
    z1 = (z_u + thick * 0.5) * s

    r_bot, r_top = [], []
    for k in range(n_seg):
        ang = (k / n_seg) * 2.0 * math.pi
        ca, sa = math.cos(ang), math.sin(ang)
        x = ca * rx * rgt
        y = (sa * (ryf if sa >= 0 else ryb) + 0.004 * s) * fwd
        r_bot.append(bm.verts.new((x, y, z0)))
        r_top.append(bm.verts.new((x, y, z1)))

    for k in range(n_seg):
        kn = (k + 1) % n_seg
        f = bm.faces.new((r_bot[k], r_bot[kn], r_top[kn], r_top[k]))
        f.material_index = 0
        f.smooth = True
        f.loops[0][uv_layer].uv = (k / n_seg * 3.0, 0.0)
        f.loops[1][uv_layer].uv = ((k + 1) / n_seg * 3.0, 0.0)
        f.loops[2][uv_layer].uv = ((k + 1) / n_seg * 3.0, 1.0)
        f.loops[3][uv_layer].uv = (k / n_seg * 3.0, 1.0)

    bpos = Vector((0.0, (ryf + 0.015 * s) * fwd, z_u * s))
    ret = bmesh.ops.create_cube(
        bm, size=1.0,
        matrix=Matrix.Translation(bpos) @ Matrix.Diagonal((0.072 * s, 0.024 * s, thick * 1.48 * s, 1.0)),
    )
    for v in ret["verts"]:
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True

    return finalize_mesh_object(
        name, bm, [mat_belt, mat_buckle],
        subsurf_levels=1, solidify_thickness=0.013 * s, solidify_offset=0.5,
    )


def create_boot_straps(name_prefix, spec, joints, mat_leather, mat_buckle, arm_obj):
    """Adds crisp leather ankle straps with metal buckles around both cuffed boots."""
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    lr = spec["limb_r"]
    for side in (-1.0, 1.0):
        tag = "R" if side > 0 else "L"
        hx = joints[f"th_{tag}"].x * 1.04
        bm = bmesh.new()
        pts = [
            Vector((hx + math.cos(k / 16.0 * 2.0 * math.pi) * 0.056 * lr * s * rgt,
                    (math.sin(k / 16.0 * 2.0 * math.pi) * 0.064 * lr - 0.012) * s * fwd,
                    0.124 * s))
            for k in range(17)
        ]
        _add_tube_to_bm(bm, pts, [0.0085 * s] * 17, n_seg=6, oval_b=0.42, mat_index=0, cap_start=False, cap_end=False)
        bp = Vector((hx + side * rgt * 0.058 * lr * s, -0.008 * fwd * s, 0.124 * s))
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation(bp) @ Matrix.Diagonal((0.014 * s, 0.024 * s, 0.024 * s, 1.0)))
        for v in ret["verts"]:
            for f in v.link_faces:
                f.material_index = 1
                f.smooth = True
        st_obj = finalize_mesh_object(f"{name_prefix}_{tag}", bm, [mat_leather, mat_buckle], subsurf_levels=0, uv_mode="box")
        bind_and_weight_mesh(st_obj, arm_obj, joints, rigid_bone=f"Shin_{tag}")


def create_hip_lantern(name, joints, mat_frame, mat_trim, mat_glow, arm_obj, n_bars=6):
    """Builds a crisp sculpted wrought-iron / brass glowing hip oil-lantern on LanternSocket."""
    s = joints["s"]
    ls = joints["lantern_socket"]
    # Lantern hangs cleanly right beneath the belt socket ring!
    lc = ls + Vector((0.0, 0.0, -0.068 * s))

    bm = bmesh.new()
    # Stepped dome cap
    bmesh.ops.create_cone(
        bm, cap_ends=True, segments=n_bars,
        radius1=0.056 * s, radius2=0.024 * s, depth=0.036 * s,
        matrix=Matrix.Translation(lc + Vector((0, 0, 0.068 * s))),
    )
    bmesh.ops.create_cone(
        bm, cap_ends=True, segments=n_bars,
        radius1=0.026 * s, radius2=0.012 * s, depth=0.024 * s,
        matrix=Matrix.Translation(lc + Vector((0, 0, 0.092 * s))),
    )
    # Bottom oil pan
    ret_base = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=n_bars,
        radius1=0.042 * s, radius2=0.052 * s, depth=0.024 * s,
        matrix=Matrix.Translation(lc + Vector((0, 0, -0.066 * s))),
    )
    for v in ret_base["verts"]:
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True

    # Hanging wire hook ring to LanternSocket
    _add_tube_to_bm(bm, [lc + Vector((0, 0, 0.100 * s)), ls + Vector((0, 0, 0.018 * s))], [0.0055 * s, 0.0055 * s], n_seg=6, mat_index=1)
    ring_pts = [
        lc + Vector((math.cos(k / 14.0 * 2.0 * math.pi) * 0.022 * s, 0.0, 0.106 * s + math.sin(k / 14.0 * 2.0 * math.pi) * 0.022 * s))
        for k in range(15)
    ]
    _add_tube_to_bm(bm, ring_pts, [0.0045 * s] * 15, n_seg=5, mat_index=1, cap_start=False, cap_end=False)

    # Cage bars & rim rings
    for k in range(n_bars):
        ang = (k / n_bars) * 2.0 * math.pi
        bx, by = math.cos(ang) * 0.045 * s, math.sin(ang) * 0.045 * s
        _add_tube_to_bm(bm, [lc + Vector((bx, by, -0.058 * s)), lc + Vector((bx, by, 0.056 * s))], [0.0046 * s, 0.0046 * s], n_seg=5, mat_index=0)
    for zr in (-0.054, 0.052):
        rr = [
            lc + Vector((math.cos(k / (n_bars * 2) * 2.0 * math.pi) * 0.047 * s,
                         math.sin(k / (n_bars * 2) * 2.0 * math.pi) * 0.047 * s,
                         zr * s))
            for k in range(n_bars * 2 + 1)
        ]
        _add_tube_to_bm(bm, rr, [0.0045 * s] * len(rr), n_seg=5, mat_index=1, cap_start=False, cap_end=False)

    # Glowing faceted glass/flame core inside cage!
    ret_fl = bmesh.ops.create_icosphere(
        bm, subdivisions=2, radius=0.030 * s,
        matrix=Matrix.Translation(lc) @ Matrix.Diagonal((0.92, 0.92, 1.38, 1.0)),
    )
    for v in ret_fl["verts"]:
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True

    lantern_obj = finalize_mesh_object(
        name, bm, [mat_frame, mat_trim, mat_glow],
        subsurf_levels=0, uv_mode="box",
    )
    parent_object_to_bone_world(lantern_obj, arm_obj, "LanternSocket")
    return lantern_obj


def add_leather_pouch(bm, pos, size_xyz, fwd, rgt, mat_leather, mat_brass, flap_out_sign=1.0):
    """Adds a stitched rounded leather belt pouch with brass buckle button."""
    sx, sy, sz = size_xyz
    rot = Matrix.Translation(pos) @ Matrix.Diagonal((sx, sy, sz, 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=rot)
    for v in ret["verts"]:
        for f in v.link_faces:
            f.material_index = mat_leather
            f.smooth = True
    edges = list(set(e for v in ret["verts"] for e in v.link_edges))
    ret_b = bmesh.ops.bevel(bm, geom=edges, offset=min(sx, sy, sz) * 0.24, segments=2, affect="EDGES")
    for f in ret_b["faces"]:
        f.material_index = mat_leather
        f.smooth = True
    # Brass flap clasp button
    bp = pos + Vector((0.5 * sx * flap_out_sign * rgt, 0.0, 0.08 * sz))
    ret_cl = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=min(sx, sy) * 0.16, matrix=Matrix.Translation(bp))
    for v in ret_cl["verts"]:
        for f in v.link_faces:
            f.material_index = mat_brass
            f.smooth = True


# =============================================================================
# 3. ALL 5 ICONIC V9 CHARACTER OUTFIT & WEAPON SCULPTORS
# =============================================================================

def equip_garde_menhir(spec, joints, mats, arm_obj):
    """
    GARDE-MENHIR (1.92m — faithful to dolmen-combat.jpeg!):
      - BARE-HEADED (NO war-helm, NO back cloak!)
      - Undercut shaved sides + thick swept braided warrior topknot/bun + trimmed warrior beard/mustache
      - Thick multi-layered shaggy wolf-fur mantle (66 overlapping sculpted curved locks + collar base)
      - Heavy studded espresso-brown leather brigandine (`garde_brigandine`) + crossed diagonal harness straps
      - Wide multi-strap sword-belt + stitched belt pouch + 4-panel studded leather tasset skirt
      - 3-tier overlapping riveted leather pauldrons + fur-cuffed bracers + fur-trimmed cuffed war-boots
      - Scabbarded short-sword at left hip + embedded iron/brass amber lantern (`GardeLanternMesh`)
      - Sculpted beveled cyan-runic iron warhammer (`WeaponMesh`)
    """
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sw, cw, cd, ww, hw, hs, lr = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["head_scale"], spec["limb_r"],
    )

    # 1. Swept Braided Warrior Topknot/Bun + Full Crown Hair Cap + Cohesive Warrior Beard!
    bm_hb = bmesh.new()
    uv_hb = bm_hb.loops.layers.uv.new("UVMap")
    # Snug scalp cap under swept locks so bare crown dome NEVER pokes through!
    ret_gcap = bmesh.ops.create_icosphere(
        bm_hb, subdivisions=2, radius=0.088 * hs * s,
        matrix=Matrix.Translation((0.0, -0.010 * hs * fwd * s, 1.806 * s)) @ Matrix.Diagonal((0.88, 1.18, 0.62, 1.0)),
    )
    for v in ret_gcap["verts"]:
        for f in v.link_faces:
            f.material_index = 0
            f.smooth = True
    for hi in range(15):
        tu = (hi / 14.0 - 0.5) * 2.0
        x0 = tu * 0.070 * hs * rgt * s
        x1 = tu * 0.056 * hs * rgt * s
        x2 = tu * 0.018 * hs * rgt * s
        z_arch = (1.842 + (1.0 - tu * tu) * 0.024) * s
        pts = _catmull_rom_sample([
            (x0, (0.086 - abs(tu) * 0.042) * hs * fwd * s, (1.802 - abs(tu) * 0.016) * s),
            (x1, 0.008 * hs * fwd * s, z_arch),
            (x2, -0.078 * hs * fwd * s, (1.836 - abs(tu) * 0.012) * s),
            (x2 * 0.6, -0.120 * hs * fwd * s, 1.798 * s),
        ], 9)
        _add_tube_to_bm(
            bm_hb, pts,
            [0.018 * s, 0.022 * s, 0.024 * s, 0.023 * s, 0.021 * s, 0.019 * s, 0.017 * s, 0.015 * s, 0.011 * s],
            n_seg=6, oval_b=0.52, mat_index=0, uv_layer=uv_hb,
        )

    bun_c = Vector((0.0, -0.120 * hs * fwd * s, 1.796 * s))
    ret_bun = bmesh.ops.create_icosphere(
        bm_hb, subdivisions=2, radius=0.044 * hs * s,
        matrix=Matrix.Translation(bun_c) @ Matrix.Diagonal((0.96, 1.12, 0.92, 1.0)),
    )
    for v in ret_bun["verts"]:
        for f in v.link_faces:
            f.material_index = 0
            f.smooth = True
    tie_pts = [
        Vector((math.cos(k / 16.0 * 2.0 * math.pi) * 0.035 * s * rgt,
                -0.096 * hs * fwd * s,
                1.796 * s + math.sin(k / 16.0 * 2.0 * math.pi) * 0.035 * s))
        for k in range(17)
    ]
    _add_tube_to_bm(bm_hb, tie_pts, [0.0085 * s] * 17, n_seg=6, mat_index=1, cap_start=False, cap_end=False)
    tail_pts = _catmull_rom_sample([
        (0.0, -0.134 * hs * fwd * s, 1.790 * s),
        (0.0, -0.152 * hs * fwd * s, 1.738 * s),
        (0.0, -0.144 * hs * fwd * s, 1.680 * s),
    ], 10)
    _add_tube_to_bm(
        bm_hb, tail_pts,
        [0.024 * s * (1.0 - 0.56 * (i / 9.0)) for i in range(10)],
        n_seg=7, mat_index=0, twist_rate=11.0, flute_amp=0.22, flute_freq=3, uv_layer=uv_hb,
    )
    ret_bead = bmesh.ops.create_cone(
        bm_hb, cap_ends=True, segments=10,
        radius1=0.015 * s, radius2=0.014 * s, depth=0.018 * s,
        matrix=Matrix.Translation(tail_pts[-3]),
    )
    for v in ret_bead["verts"]:
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True

    _add_jaw_beard_shell(
        bm_hb, s, hs, fwd, rgt, mat_idx=0,
        length_drop=0.064, chin_fwd=0.114, cheek_hi=1.688, fullness=0.82, uv_layer=uv_hb,
    )
    for side in (-1.0, 1.0):
        sx = side * rgt
        m_pts = _catmull_rom_sample([
            (sx * 0.004 * hs * s, 0.110 * hs * fwd * s, 1.682 * s),
            (sx * 0.026 * hs * s, 0.104 * hs * fwd * s, 1.676 * s),
            (sx * 0.044 * hs * s, 0.088 * hs * fwd * s, 1.660 * s),
        ], 6)
        _add_tube_to_bm(bm_hb, m_pts, [0.0065 * s, 0.0075 * s, 0.0072 * s, 0.0065 * s, 0.0056 * s, 0.0042 * s], n_seg=5, oval_b=0.68, mat_index=0, uv_layer=uv_hb)

    chin_pts = _catmull_rom_sample([
        (0.0, 0.114 * hs * fwd * s, 1.622 * s),
        (0.0, 0.120 * hs * fwd * s, 1.584 * s),
        (0.0, 0.114 * hs * fwd * s, 1.548 * s),
    ], 8)
    _add_tube_to_bm(
        bm_hb, chin_pts,
        [0.026 * s, 0.024 * s, 0.022 * s, 0.019 * s, 0.016 * s, 0.013 * s, 0.010 * s, 0.007 * s],
        n_seg=7, oval_b=0.80, mat_index=0, twist_rate=8.0, flute_amp=0.18, flute_freq=3, uv_layer=uv_hb,
    )
    ret_cb = bmesh.ops.create_cone(
        bm_hb, cap_ends=True, segments=10,
        radius1=0.013 * s, radius2=0.013 * s, depth=0.012 * s,
        matrix=Matrix.Translation(chin_pts[-2]),
    )
    for v in ret_cb["verts"]:
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True

    hair_beard_obj = finalize_mesh_object(
        "Garde_HairAndBeard", bm_hb,
        [mats["hair_chestnut"], mats["dark_leather"], mats["antique_gold"]],
        subsurf_levels=1, uv_mode="cylindrical",
    )
    bind_and_weight_mesh(hair_beard_obj, arm_obj, joints, domain="HEAD")

    # 2. Heavy Studded Espresso-Brown Leather Brigandine (`garde_brigandine`)
    brig_stations = [
        (0.840, 0.205 * hw, 0.150 * cd, 0.156 * cd, 0.000, 0.55),
        (0.960, 0.184 * hw, 0.132 * cd, 0.138 * cd, 0.002, 0.35),
        (1.060, 0.168 * ww, 0.126 * cd, 0.122 * cd, 0.004, 0.25),
        (1.198, 0.186 * cw, 0.142 * cd, 0.132 * cd, 0.004, 0.22),
        (1.340, 0.205 * cw, 0.152 * cd, 0.142 * cd, 0.000, 0.20),
        (1.450, 0.216 * sw, 0.144 * cd, 0.136 * cd, -0.004, 0.18),
        (1.512, 0.172 * sw, 0.116 * cd, 0.120 * cd, -0.005, 0.10),
    ]
    brig_obj = create_sculpted_garment(
        "Garde_Brigandine", spec, joints, mats["garde_brigandine"],
        brig_stations, n_seg=24, fold_amp=0.005, open_front_angle=0.10,
        solidify=0.013, subsurf=1, domain="COAT_SKIRT", uv_rep_u=2.0,
    )
    bind_and_weight_mesh(brig_obj, arm_obj, joints, domain="COAT_SKIRT")

    # Crossed Diagonal Chest/Back Leather Harness Straps with Iron Buckles & Brass Rivets!
    bm_hr = bmesh.new()
    for sx in (-1.0, 1.0):
        pts_h = _catmull_rom_sample([
            (sx * 0.135 * sw * rgt * s, 0.092 * cd * fwd * s, 1.485 * s),
            (sx * 0.032 * rgt * s, 0.164 * cd * fwd * s, 1.320 * s),
            (-sx * 0.095 * rgt * s, 0.152 * cd * fwd * s, 1.130 * s),
            (-sx * 0.178 * hw * rgt * s, 0.035 * fwd * s, 1.015 * s),
            (-sx * 0.145 * hw * rgt * s, -0.142 * fwd * s, 1.060 * s),
            (0.015 * sx * rgt * s, -0.160 * fwd * s, 1.265 * s),
            (sx * 0.130 * sw * rgt * s, -0.112 * fwd * s, 1.472 * s),
        ], 26)
        _add_tube_to_bm(bm_hr, pts_h, [0.022 * s] * len(pts_h), n_seg=8, oval_b=0.32, mat_index=0)
        # Rivets along front/back strap
        for idx in (4, 8, 18, 22):
            rp = pts_h[idx]
            ret_r = bmesh.ops.create_icosphere(bm_hr, subdivisions=1, radius=0.0068 * s, matrix=Matrix.Translation(rp))
            for v in ret_r["verts"]:
                for f in v.link_faces:
                    f.material_index = 2
                    f.smooth = True
    # Central chest harness iron ring/buckle + back buckle
    for yf_b, z_b in ((0.168 * cd, 1.290), (-0.164, 1.265)):
        ret_bk = bmesh.ops.create_cube(
            bm_hr, size=1.0,
            matrix=Matrix.Translation((0.0, yf_b * fwd * s, z_b * s)) @ Matrix.Diagonal((0.056 * s, 0.022 * s, 0.056 * s, 1.0)),
        )
        for v in ret_bk["verts"]:
            for f in v.link_faces:
                f.material_index = 1
                f.smooth = True
    harness_obj = finalize_mesh_object("Garde_ChestHarness", bm_hr, [mats["dark_leather"], mats["forged_iron"], mats["antique_gold"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(harness_obj, arm_obj, joints, domain="TORSO_ARMOR")

    # 4-Panel Articulated Studded Leather Tasset Skirt (`garde_brigandine`, dolmen-combat.jpeg!)
    for side in (-1.0, 1.0):
        sx = side * rgt
        tag = "R" if side > 0 else "L"
        bm_t = bmesh.new()
        uv_t = bm_t.loops.layers.uv.new("UVMap")
        # Front & Back thigh panels wrapping cleanly across thighs with crisp martial center split (dolmen-combat.jpeg!)
        for panel_ang, y_push in ((0.90, 0.018), (-0.88, -0.020)):
            n_u, n_v = 7, 6
            grid = []
            for iv in range(n_v):
                tv = iv / (n_v - 1)  # 0 = top waist belt, 1 = bottom knee flare
                row = []
                for iu in range(n_u):
                    tu = iu / (n_u - 1)
                    ang = panel_ang + (tu - 0.5) * 1.06
                    rad = (0.194 * hw + tv * 0.048) * s
                    px = sx * (0.040 * s + math.cos(ang) * rad * 0.90)
                    py = (math.sin(ang) * rad * 0.92 + y_push * s) * fwd
                    pz = (0.985 - tv * 0.355) * s
                    row.append(bm_t.verts.new((px, py, pz)))
                grid.append(row)
            for iv in range(n_v - 1):
                for iu in range(n_u - 1):
                    f = bm_t.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
                    f.material_index = 0
                    f.smooth = True
                    f.loops[0][uv_t].uv = (iu / (n_u - 1), 1.0 - iv / (n_v - 1))
                    f.loops[1][uv_t].uv = ((iu + 1) / (n_u - 1), 1.0 - iv / (n_v - 1))
                    f.loops[2][uv_t].uv = ((iu + 1) / (n_u - 1), 1.0 - (iv + 1) / (n_v - 1))
                    f.loops[3][uv_t].uv = (iu / (n_u - 1), 1.0 - (iv + 1) / (n_v - 1))
            for iu in range(1, n_u - 1):
                rp = grid[-2][iu].co + Vector((0.006 * sx * s, 0.012 * math.copysign(1.0, panel_ang) * fwd * s, 0.0))
                ret = bmesh.ops.create_icosphere(bm_t, subdivisions=1, radius=0.0075 * s, matrix=Matrix.Translation(rp))
                for v in ret["verts"]:
                    for f in v.link_faces:
                        f.material_index = 1
                        f.smooth = True
        tas_obj = finalize_mesh_object(
            f"Garde_Tasset_{tag}", bm_t, [mats["garde_brigandine"], mats["antique_gold"]],
            subsurf_levels=1, solidify_thickness=0.012 * s,
        )
        bind_and_weight_mesh(tas_obj, arm_obj, joints, domain=f"TASSET_{tag}")

    belt_obj = create_waist_belt_and_buckle("Garde_Belt", spec, joints, mats["dark_leather"], mats["antique_gold"], z_u=1.015, thick=0.056)
    bind_and_weight_mesh(belt_obj, arm_obj, joints, rigid_bone="Hips")
    belt2_obj = create_waist_belt_and_buckle("Garde_BeltLower", spec, joints, mats["oiled_brigandine"], mats["dark_steel"], z_u=0.955, thick=0.028)
    bind_and_weight_mesh(belt2_obj, arm_obj, joints, rigid_bone="Hips")

    bm_pch = bmesh.new()
    add_leather_pouch(
        bm_pch, Vector((0.185 * hw * rgt * s, -0.110 * fwd * s, 0.945 * s)),
        (0.088 * s, 0.095 * s, 0.112 * s), fwd, rgt, mat_leather=0, mat_brass=1, flap_out_sign=1.0,
    )
    add_leather_pouch(
        bm_pch, Vector((-0.145 * hw * rgt * s, -0.130 * fwd * s, 0.955 * s)),
        (0.072 * s, 0.072 * s, 0.092 * s), fwd, rgt, mat_leather=0, mat_brass=1, flap_out_sign=-1.0,
    )
    pch_obj = finalize_mesh_object("Garde_BeltPouches", bm_pch, [mats["oiled_brigandine"], mats["antique_gold"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(pch_obj, arm_obj, joints, rigid_bone="Hips")

    # 3. 3-Tier Overlapping Riveted Leather Pauldrons (`garde_brigandine` + brass rivets!)
    for side in (-1.0, 1.0):
        tag = "R" if side > 0 else "L"
        p_obj = create_lamellar_pauldron(
            f"Garde_Pauldron_{tag}", spec, joints, side,
            mats["garde_brigandine"], mats["antique_gold"], n_lames=3, heavy=True,
        )
        bind_and_weight_mesh(p_obj, arm_obj, joints, domain=f"PAULDRON_{tag}")

    # 4. Lush Continuous Shaggy Wolf-Pelt Mantle wrapping collarbones, shoulders & back V-chevron!
    bm_f = bmesh.new()
    fur_rings = [
        (1.300, 0.286 * sw, 0.174, 0.230, -0.020),
        (1.392, 0.282 * sw, 0.176, 0.214, -0.016),
        (1.482, 0.242 * sw, 0.158, 0.178, -0.010),
        (1.548, 0.138 * hs, 0.122, 0.136, -0.004),
    ]
    n_f = 24
    fr_v = []
    for fi, (zu, rxu, ryfu, rybu, yo) in enumerate(fur_rings):
        row = []
        for k in range(n_f):
            ang = (k / n_f) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            shag = (math.sin(ang * 9.0 + fi * 1.1) * 0.016 + math.cos(ang * 15.0) * 0.008) * s
            v_back = max(0.0, -sa) ** 1.4
            v_front = max(0.0, sa) ** 1.6
            z_shag = (-0.115 * v_back - 0.028 * v_front) * s * (1.0 - 0.35 * (fi / 3.0))
            x = ca * (rxu * s + shag) * rgt
            y = (sa * ((ryfu if sa >= 0 else rybu) * s + shag) + yo * s) * fwd
            row.append(bm_f.verts.new((x, y, zu * s + z_shag)))
        fr_v.append(row)
    for fi in range(len(fr_v) - 1):
        for k in range(n_f):
            kn = (k + 1) % n_f
            f = bm_f.faces.new((fr_v[fi][k], fr_v[fi][kn], fr_v[fi + 1][kn], fr_v[fi + 1][k]))
            f.material_index = 0
            f.smooth = True

    pelt_base_obj = finalize_mesh_object(
        "Garde_WolfPeltBase", bm_f, [mats["wolf_pelt"]],
        subsurf_levels=1, solidify_thickness=0.011 * s, uv_mode="cylindrical",
    )
    bind_and_weight_mesh(pelt_base_obj, arm_obj, joints, domain="TORSO_ARMOR")

    bm_locks = bmesh.new()
    for ti in range(68):
        ang = (ti / 68.0) * 2.0 * math.pi
        ca, sa = math.cos(ang), math.sin(ang)
        tier = ti % 3
        v_back = max(0.0, -sa) ** 1.3
        v_front = max(0.0, sa) ** 1.5
        z_top = (1.546 - tier * 0.052 - 0.022 * v_front) * s
        drop = (0.145 + 0.175 * v_back + 0.036 * math.sin(ti * 2.7)) * s
        r0 = (0.146 + tier * 0.046) * sw * s
        r1 = r0 + (0.056 + 0.046 * v_back + 0.015 * math.cos(ti * 1.7)) * s
        ry0 = (0.134 if sa >= 0 else 0.156) * s
        ry1 = ry0 + (0.044 if sa >= 0 else 0.092 + 0.030 * v_back) * s
        swirl = math.sin(ti * 2.1) * 0.024 * s
        pts = _catmull_rom_sample([
            (ca * r0 * rgt, sa * ry0 * fwd, z_top),
            ((ca * (r0 + r1) * 0.52 + swirl) * rgt, (sa * (ry0 + ry1) * 0.52 - 0.014 * s) * fwd, z_top - drop * 0.48),
            ((ca * r1 + swirl * 1.6) * rgt, (sa * ry1 - 0.024 * s) * fwd, z_top - drop),
        ], 6)
        w0 = (0.025 + 0.008 * math.sin(ti * 3.1)) * s
        _add_tube_to_bm(
            bm_locks, pts,
            [w0 * 0.72, w0 * 1.05, w0 * 0.94, w0 * 0.68, w0 * 0.38, 0.004 * s],
            n_seg=6, oval_b=0.50, mat_index=0,
        )
    pelt_obj = finalize_mesh_object(
        "Garde_WolfPeltMantle", bm_locks, [mats["wolf_pelt"]],
        subsurf_levels=0, solidify_thickness=0.0, uv_mode="cylindrical",
    )
    bind_and_weight_mesh(pelt_obj, arm_obj, joints, domain="TORSO_ARMOR")

    # 5. Fur Wrist Cuffs on Laced Bracers + Fur-Trimmed War-Boot Cuffs + Ankle Straps!
    for side in (-1.0, 1.0):
        tag = "R" if side > 0 else "L"
        # Fur cuff at elbow top of bracer (dolmen-combat.jpeg!)
        p_el = joints[f"fa_{tag}"].lerp(joints[f"ha_{tag}"], 0.16)
        d_arm = (joints[f"ha_{tag}"] - joints[f"fa_{tag}"]).normalized()
        n1 = Vector((0, 0, 1)).cross(d_arm).normalized()
        n2 = d_arm.cross(n1).normalized()
        bm_wf = bmesh.new()
        r_ring = [p_el + (n1 * math.cos(k / 14.0 * 2.0 * math.pi) + n2 * math.sin(k / 14.0 * 2.0 * math.pi)) * (0.056 * lr * s) for k in range(15)]
        _add_tube_to_bm(bm_wf, r_ring, [0.019 * s] * 15, n_seg=6, mat_index=0, cap_start=False, cap_end=False)
        wf_obj = finalize_mesh_object(f"Garde_BracerFur_{tag}", bm_wf, [mats["wolf_pelt"]], subsurf_levels=0)
        bind_and_weight_mesh(wf_obj, arm_obj, joints, rigid_bone=f"ForeArm_{tag}")

        # Fur cuff around war-boot top
        hx = joints[f"th_{tag}"].x * 1.03
        bm_fc = bmesh.new()
        pts_ring = [
            Vector((hx + math.cos(k / 16.0 * 2.0 * math.pi) * 0.084 * lr * s * rgt,
                    math.sin(k / 16.0 * 2.0 * math.pi) * 0.088 * lr * s * fwd,
                    (0.405 + 0.009 * math.sin(k * 2.5)) * s))
            for k in range(17)
        ]
        _add_tube_to_bm(bm_fc, pts_ring, [0.025 * s] * 17, n_seg=7, mat_index=0, cap_start=False, cap_end=False)
        fc_obj = finalize_mesh_object(f"Garde_BootFur_{tag}", bm_fc, [mats["wolf_pelt"]], subsurf_levels=0)
        bind_and_weight_mesh(fc_obj, arm_obj, joints, rigid_bone=f"Shin_{tag}")

    create_boot_straps("Garde_BootStrap", spec, joints, mats["dark_leather"], mats["antique_gold"], arm_obj)

    # 6. Scabbarded Short-Sword at Left Hip (dolmen-combat.jpeg!)
    bm_sw = bmesh.new()
    hip_l = Vector((-0.218 * hw * rgt * s, -0.020 * fwd * s, 0.945 * s))
    sw_dir = Vector((-0.20 * rgt, -0.68 * fwd, -0.71)).normalized()
    _add_tube_to_bm(bm_sw, [hip_l - sw_dir * (0.04 * s), hip_l + sw_dir * (0.58 * s)], [0.027 * s, 0.015 * s], n_seg=8, oval_b=0.46, mat_index=0)
    _add_tube_to_bm(bm_sw, [hip_l + sw_dir * (0.52 * s), hip_l + sw_dir * (0.60 * s)], [0.018 * s, 0.012 * s], n_seg=8, oval_b=0.46, mat_index=2)
    _add_tube_to_bm(bm_sw, [hip_l - sw_dir * (0.04 * s), hip_l - sw_dir * (0.21 * s)], [0.015 * s, 0.014 * s], n_seg=8, mat_index=1)
    cg_perp = Vector((0.0, 0.0, 1.0)).cross(sw_dir).normalized()
    _add_tube_to_bm(bm_sw, [hip_l - sw_dir * (0.045 * s) - cg_perp * (0.078 * s), hip_l - sw_dir * (0.045 * s) + cg_perp * (0.078 * s)], [0.011 * s, 0.011 * s], n_seg=6, mat_index=2)
    ret_sp = bmesh.ops.create_icosphere(bm_sw, subdivisions=1, radius=0.020 * s, matrix=Matrix.Translation(hip_l - sw_dir * (0.22 * s)))
    for v in ret_sp["verts"]:
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True
    hip_sw_obj = finalize_mesh_object("Garde_HipSword", bm_sw, [mats["dark_leather"], mats["weathered_wood"], mats["forged_iron"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(hip_sw_obj, arm_obj, joints, rigid_bone="Hips")

    # 7. Embedded Wrought-Iron & Brass Amber Lantern on LanternSocket!
    create_hip_lantern(
        "GardeLanternMesh", joints,
        mats["dark_steel"], mats["brass_lantern"], mats["amber_lantern_glow"], arm_obj, n_bars=6,
    )

    # 8. Sculpted Beveled Cyan-Runic Iron Warhammer (dolmen-combat.jpeg!)
    bm_w = bmesh.new()
    grip = joints["weapon_socket"]
    w_axis = Vector((0.26 * rgt, 0.72 * fwd, -0.64)).normalized()
    w_side = Vector((0.0, 0.0, 1.0)).cross(w_axis).normalized()
    w_up = w_axis.cross(w_side).normalized()

    haft_pts = [grip - w_axis * (0.28 * s), grip, grip + w_axis * (0.42 * s), grip + w_axis * (0.74 * s)]
    _add_tube_to_bm(bm_w, haft_pts, [0.018 * s, 0.017 * s, 0.020 * s, 0.024 * s], n_seg=10, mat_index=0)
    _add_tube_to_bm(bm_w, [grip - w_axis * (0.14 * s), grip + w_axis * (0.13 * s)], [0.0215 * s, 0.0215 * s], n_seg=10, mat_index=1)
    # Iron pommel + cyan stone tip
    ret_pom = bmesh.ops.create_cone(
        bm_w, cap_ends=True, segments=8, radius1=0.028 * s, radius2=0.012 * s, depth=0.055 * s,
        matrix=Matrix.Translation(grip - w_axis * (0.30 * s)) @ Matrix((w_side, w_up, -w_axis)).transposed().to_4x4(),
    )
    for v in ret_pom["verts"]:
        for f in v.link_faces:
            f.material_index = 4
            f.smooth = True

    head_c = grip + w_axis * (0.70 * s)
    h_rot = Matrix((w_side, w_axis, w_up)).transposed().to_4x4()
    h_mat = Matrix.Translation(head_c) @ h_rot
    ret_hb = bmesh.ops.create_cube(bm_w, size=1.0, matrix=h_mat @ Matrix.Diagonal((0.122 * s, 0.130 * s, 0.240 * s, 1.0)))
    for v in ret_hb["verts"]:
        for f in v.link_faces:
            f.material_index = 3
            f.smooth = True
    ret_bev = bmesh.ops.bevel(bm_w, geom=list(set(e for v in ret_hb["verts"] for e in v.link_edges)), offset=0.0085 * s, segments=1, affect="EDGES")
    for f in ret_bev["faces"]:
        f.material_index = 3
        f.smooth = False
    for end_s in (-1.0, 1.0):
        fm = Matrix.Translation(head_c + w_up * (end_s * 0.118 * s)) @ h_rot @ Matrix.Diagonal((0.142 * s, 0.150 * s, 0.038 * s, 1.0))
        ret_f = bmesh.ops.create_cube(bm_w, size=1.0, matrix=fm)
        for v in ret_f["verts"]:
            for f in v.link_faces:
                f.material_index = 2
                f.smooth = False
        ret_fb = bmesh.ops.bevel(bm_w, geom=list(set(e for v in ret_f["verts"] for e in v.link_edges)), offset=0.006 * s, segments=1, affect="EDGES")
        for f in ret_fb["faces"]:
            f.material_index = 2
            f.smooth = False
    # Glowing recessed pale-cyan Celtic diamond runes on both side faces
    for side_s in (-1.0, 1.0):
        rc = head_c + w_side * (side_s * 0.063 * s)
        for ang_d in (0.0, 0.5 * math.pi, math.pi, 1.5 * math.pi):
            p0 = rc + w_axis * (math.cos(ang_d) * 0.042 * s) + w_up * (math.sin(ang_d) * 0.060 * s)
            p1 = rc + w_axis * (math.cos(ang_d + 0.5 * math.pi) * 0.042 * s) + w_up * (math.sin(ang_d + 0.5 * math.pi) * 0.060 * s)
            _add_tube_to_bm(bm_w, [p0, p1], [0.0065 * s, 0.0065 * s], n_seg=6, mat_index=4)
        ret_rc = bmesh.ops.create_icosphere(bm_w, subdivisions=1, radius=0.012 * s, matrix=Matrix.Translation(rc))
        for v in ret_rc["verts"]:
            for f in v.link_faces:
                f.material_index = 4
                f.smooth = True

    weap_obj = finalize_mesh_object(
        "WeaponMesh", bm_w,
        [mats["weathered_wood"], mats["dark_leather"], mats["forged_iron"], mats["runic_weapon_steel"], mats["runic_cyan_glow"]],
        subsurf_levels=0, uv_mode="box",
    )
    parent_object_to_bone_world(weap_obj, arm_obj, "WeaponSocket")


def equip_passeur_ecume(spec, joints, mats, arm_obj):
    """
    PASSEUR D'ÉCUME (1.86m — faithful to cliff-menhir.jpeg, ritual-menhir.jpeg, cove-boat.jpeg!):
      - Stormy peat/slate-olive heavy wool hooded cloak (`traveler_cloak_wool`) with frayed tattered hem
        & prominent ornate circular bronze Celtic sun-wheel/triskelion brooch (`celtic_bronze_ornate`) on back!
      - NO clunky back harpoon — clean iconic cliff-menhir.jpeg silhouette!
      - 3-tier riveted weathered leather pauldrons over dark gambeson/tunic & rolled linen under-sleeves
      - Diagonal leather baldric strap carrying toggleable `BackWeaponMesh` (scabbard + saber over right shoulder)
      - Heavy buckled belt + twin stitched leather pouches + rounded leather waterskin/flask at left/rear hip
      - Embedded brass-framed glowing oil-lantern (`PasseurLanternMesh` on `LanternSocket`)
      - Drawn ornate curved steel boarding saber (`WeaponMesh` on `WeaponSocket`)
    """
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sw, cw, cd, ww, hw, hs, lr = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["head_scale"], spec["limb_r"],
    )

    # 1. Deep Weathered Peat/Slate-Olive Hooded Cowl (`traveler_hood_wool`)
    hood_obj = create_draped_hood("Passeur_StormHood", spec, joints, mats["traveler_hood_wool"], mats["hood_void"], style="storm")
    bind_and_weight_mesh(hood_obj, arm_obj, joints, domain="HOOD")

    # Smooth dark hair cap under hood brow (zero stubby corner pegs!)
    bm_ph = bmesh.new()
    ret_pc = bmesh.ops.create_icosphere(
        bm_ph, subdivisions=2, radius=0.095 * hs * s,
        matrix=Matrix.Translation((0.0, 0.008 * hs * fwd * s, 1.798 * s)) @ Matrix.Diagonal((0.97, 1.07, 0.60, 1.0)),
    )
    for v in ret_pc["verts"]:
        for f in v.link_faces:
            f.material_index = 0
            f.smooth = True
    phair_obj = finalize_mesh_object("Passeur_HairFringe", bm_ph, [mats["hair_dark"]], subsurf_levels=0, uv_mode="cylindrical")
    bind_and_weight_mesh(phair_obj, arm_obj, joints, rigid_bone="Head")

    # 2. Layered Maritime Neck-Scarf / Cowl tucked below chin (keeps sculpted face_passeur clearly visible!)
    bm_sc = bmesh.new()
    scarf_rings = [
        (1.545, 0.116 * hs, 0.120 * hs, 0.112 * hs, 0.006),
        (1.585, 0.104 * hs, 0.114 * hs, 0.102 * hs, 0.008),
        (1.622, 0.096 * hs, 0.108 * hs, 0.096 * hs, 0.010),
    ]
    n_sc = 22
    sc_v = []
    for si, (zu, rxu, ryfu, rybu, yo) in enumerate(scarf_rings):
        row = []
        for k in range(n_sc):
            ang = (k / n_sc) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            fold = math.sin(ang * 5.0 + si * 1.4) * 0.006 * s
            x = ca * (rxu * s + fold) * rgt
            y = (sa * ((ryfu if sa >= 0 else rybu) * s + fold) + yo * s) * fwd
            row.append(bm_sc.verts.new((x, y, zu * s)))
        sc_v.append(row)
    for si in range(len(sc_v) - 1):
        for k in range(n_sc):
            kn = (k + 1) % n_sc
            f = bm_sc.faces.new((sc_v[si][k], sc_v[si][kn], sc_v[si + 1][kn], sc_v[si + 1][k]))
            f.material_index = 0
            f.smooth = True
    scarf_obj = finalize_mesh_object("Passeur_NeckScarf", bm_sc, [mats["salt_wool"]], subsurf_levels=1, solidify_thickness=0.0085 * s, uv_mode="cylindrical")
    bind_and_weight_mesh(scarf_obj, arm_obj, joints, domain="HOOD")

    # 3. Rugged Dark Leather Gambeson / Coat (`oiled_brigandine` upper/mid + slate wool under-tunic skirt!)
    tunic_stations = [
        (0.540, 0.256 * hw, 0.188 * cd, 0.205 * cd, -0.006, 1.15),
        (0.730, 0.220 * hw, 0.160 * cd, 0.172 * cd, -0.003, 0.80),
        (0.945, 0.182 * hw, 0.132 * cd, 0.138 * cd, 0.000, 0.45),
        (1.060, 0.162 * ww, 0.122 * cd, 0.120 * cd, 0.004, 0.30),
        (1.220, 0.182 * cw, 0.138 * cd, 0.130 * cd, 0.004, 0.28),
        (1.375, 0.200 * cw, 0.146 * cd, 0.136 * cd, 0.000, 0.24),
        (1.490, 0.206 * sw, 0.134 * cd, 0.132 * cd, -0.004, 0.18),
    ]
    coat_obj = create_sculpted_garment(
        "Passeur_GambesonCoat", spec, joints, mats["oiled_brigandine"],
        tunic_stations, n_seg=24, fold_amp=0.008, open_front_angle=0.22,
        solidify=0.012, subsurf=1, domain="COAT_SKIRT",
    )
    bind_and_weight_mesh(coat_obj, arm_obj, joints, domain="COAT_SKIRT")

    # Rolled rough-linen under-sleeves peeking between leather pauldrons and laced bracers (cliff-menhir.jpeg!)
    for side in (-1.0, 1.0):
        tag = "R" if side > 0 else "L"
        p_ua = joints[f"ua_{tag}"]
        p_fa = joints[f"fa_{tag}"]
        bm_ls = bmesh.new()
        pts_ls = [p_ua.lerp(p_fa, 0.42), p_ua.lerp(p_fa, 0.92), p_fa.lerp(joints[f"ha_{tag}"], 0.18)]
        _add_tube_to_bm(bm_ls, pts_ls, [0.064 * lr * s, 0.058 * lr * s, 0.056 * lr * s], n_seg=12, mat_index=0, cap_start=False, cap_end=False)
        ls_obj = finalize_mesh_object(f"Passeur_LinenSleeve_{tag}", bm_ls, [mats["linen_shirt"]], subsurf_levels=1, solidify_thickness=0.006 * s)
        bind_and_weight_mesh(ls_obj, arm_obj, joints, domain=f"ARM_{tag}")

    # Diagonal Leather Baldric Strap + Chest Harness Tie (anchors back sword & brooch!)
    bm_acc = bmesh.new()
    baldric_pts = _catmull_rom_sample([
        (0.148 * sw * rgt * s, 0.058 * fwd * s, 1.498 * s),
        (0.055 * rgt * s, 0.158 * cd * fwd * s, 1.320 * s),
        (-0.088 * rgt * s, 0.150 * cd * fwd * s, 1.135 * s),
        (-0.180 * hw * rgt * s, 0.045 * fwd * s, 0.995 * s),
        (-0.145 * hw * rgt * s, -0.142 * fwd * s, 1.045 * s),
        (0.012 * rgt * s, -0.168 * fwd * s, 1.270 * s),
        (0.144 * sw * rgt * s, -0.105 * fwd * s, 1.475 * s),
    ], 24)
    _add_tube_to_bm(bm_acc, baldric_pts, [0.024 * s] * len(baldric_pts), n_seg=8, oval_b=0.34, mat_index=0)
    # Shoulder brooch tie-cords radiating across upper back
    for sx in (-1.0, 1.0):
        tc_pts = _catmull_rom_sample([
            (-0.035 * sw * rgt * s, -0.178 * fwd * s, 1.410 * s),
            (sx * 0.085 * sw * rgt * s, -0.148 * fwd * s, 1.468 * s),
            (sx * 0.145 * sw * rgt * s, 0.020 * fwd * s, 1.492 * s),
        ], 10)
        _add_tube_to_bm(bm_acc, tc_pts, [0.010 * s] * 10, n_seg=6, oval_b=0.5, mat_index=0)
    # Brass chest buckle on baldric
    ret_bb = bmesh.ops.create_cube(
        bm_acc, size=1.0,
        matrix=Matrix.Translation((0.020 * rgt * s, 0.166 * cd * fwd * s, 1.280 * s)) @ Matrix.Diagonal((0.044 * s, 0.018 * s, 0.044 * s, 1.0)),
    )
    for v in ret_bb["verts"]:
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True
    acc_obj = finalize_mesh_object("Passeur_BaldricStraps", bm_acc, [mats["dark_leather"], mats["antique_gold"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(acc_obj, arm_obj, joints, domain="TORSO_ARMOR")

    # 4. 3-Tier Riveted Weathered Leather Pauldrons (cliff-menhir.jpeg!)
    for side in (-1.0, 1.0):
        tag = "R" if side > 0 else "L"
        p_obj = create_lamellar_pauldron(
            f"Passeur_LeatherPauldron_{tag}", spec, joints, side,
            mats["oiled_brigandine"], mats["antique_gold"], n_lames=3, heavy=False,
        )
        bind_and_weight_mesh(p_obj, arm_obj, joints, domain=f"PAULDRON_{tag}")

    # 5. Heavy Buckled Sword-Belt + Stitched Leather Pouches + Rounded Leather Waterskin/Flask!
    belt_obj = create_waist_belt_and_buckle("Passeur_Belt", spec, joints, mats["dark_leather"], mats["antique_gold"], z_u=1.025, thick=0.048)
    bind_and_weight_mesh(belt_obj, arm_obj, joints, rigid_bone="Hips")

    bm_eq = bmesh.new()
    # Left-side stitched satchel pouch
    add_leather_pouch(
        bm_eq, Vector((-0.190 * hw * rgt * s, -0.055 * fwd * s, 0.945 * s)),
        (0.088 * s, 0.105 * s, 0.118 * s), fwd, rgt, mat_leather=0, mat_brass=1, flap_out_sign=-1.0,
    )
    # Rear-right pouch
    add_leather_pouch(
        bm_eq, Vector((0.115 * hw * rgt * s, -0.148 * fwd * s, 0.950 * s)),
        (0.082 * s, 0.068 * s, 0.096 * s), fwd, rgt, mat_leather=0, mat_brass=1, flap_out_sign=1.0,
    )
    # Rounded leather waterskin / flask hanging beside rear-left hip (cove-boat.jpeg!)
    fl_c = Vector((-0.098 * hw * rgt * s, -0.158 * fwd * s, 0.895 * s))
    ret_fl = bmesh.ops.create_icosphere(
        bm_eq, subdivisions=2, radius=0.062 * s,
        matrix=Matrix.Translation(fl_c) @ Matrix.Diagonal((0.92, 0.56, 1.18, 1.0)),
    )
    for v in ret_fl["verts"]:
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True
    _add_tube_to_bm(bm_eq, [fl_c + Vector((0, 0, 0.062 * s)), fl_c + Vector((0, 0, 0.105 * s))], [0.015 * s, 0.012 * s], n_seg=8, mat_index=3)
    _add_tube_to_bm(bm_eq, [fl_c + Vector((0, 0, 0.095 * s)), fl_c + Vector((-0.012 * rgt * s, 0.025 * fwd * s, 0.145 * s))], [0.005 * s, 0.005 * s], n_seg=5, mat_index=1)
    eq_obj = finalize_mesh_object("Passeur_BeltPouchesFlask", bm_eq, [mats["oiled_brigandine"], mats["antique_gold"], mats["dark_leather"], mats["weathered_wood"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(eq_obj, arm_obj, joints, rigid_bone="Hips")

    # 6. Tattered Stormy Peat/Slate-Olive Wool Cloak + Ornate Circular Bronze Celtic Brooch!
    cloak_obj, clasp_obj = create_sweeping_cloak(
        "Passeur_StormCloak", spec, joints,
        mats["traveler_cloak_wool"], mats["celtic_bronze_ornate"],
        asymmetric_sweep=0.28, tattered=True, hem_z_u=0.26, pin_v_bottom=True,
        ornate_brooch=True,
        brooch_pos=Vector((-0.072 * sw * rgt * s, -0.186 * fwd * s, 1.404 * s)),
    )
    bind_and_weight_mesh(cloak_obj, arm_obj, joints, domain="CLOAK")
    bind_and_weight_mesh(clasp_obj, arm_obj, joints, rigid_bone="Chest")

    # 7. Embedded Brass-Framed Glowing Oil-Lantern on LanternSocket (cliff-menhir.jpeg!)
    create_hip_lantern(
        "PasseurLanternMesh", joints,
        mats["brass_lantern"], mats["dark_steel"], mats["amber_lantern_glow"], arm_obj, n_bars=6,
    )

    # 8. Boot Ankle Straps
    create_boot_straps("Passeur_BootStrap", spec, joints, mats["dark_leather"], mats["antique_gold"], arm_obj)

    # 9. Toggleable BackWeaponMesh (angled scabbard + sword/saber hilt over right shoulder, cliff-menhir.jpeg!)
    bm_bw = bmesh.new()
    bw_top = Vector((0.23 * rgt * s, -0.212 * fwd * s, 1.63 * s))
    bw_bot = Vector((-0.24 * rgt * s, -0.206 * fwd * s, 0.86 * s))
    bw_dir = (bw_bot - bw_top).normalized()
    bw_side = Vector((0, fwd, 0)).cross(bw_dir).normalized()
    sc_pts = _catmull_rom_sample([
        bw_top,
        bw_top.lerp(bw_bot, 0.5) + bw_side * (0.018 * s),
        bw_bot,
    ], 10)
    _add_tube_to_bm(bm_bw, sc_pts, [0.028 * s] * 8 + [0.022 * s, 0.014 * s], n_seg=8, oval_b=0.40, mat_index=0)
    # Brass chape at scabbard tip & throat band
    _add_tube_to_bm(bm_bw, [sc_pts[-2], sc_pts[-1]], [0.024 * s, 0.015 * s], n_seg=8, oval_b=0.42, mat_index=2)
    _add_tube_to_bm(bm_bw, [bw_top, bw_top + bw_dir * (0.045 * s)], [0.031 * s, 0.031 * s], n_seg=8, oval_b=0.42, mat_index=2)
    hilt_top = bw_top - bw_dir * (0.18 * s)
    _add_tube_to_bm(bm_bw, [bw_top, hilt_top], [0.015 * s, 0.014 * s], n_seg=8, mat_index=1)
    # Straight/swept cross-guard & pommel echoing cliff-menhir.jpeg
    _add_tube_to_bm(bm_bw, [bw_top - bw_side * (0.095 * s), bw_top + bw_side * (0.095 * s)], [0.009 * s, 0.009 * s], n_seg=6, mat_index=2)
    ret_bp = bmesh.ops.create_icosphere(bm_bw, subdivisions=1, radius=0.024 * s, matrix=Matrix.Translation(hilt_top))
    for v in ret_bp["verts"]:
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True
    bw_obj = finalize_mesh_object("BackWeaponMesh", bm_bw, [mats["dark_leather"], mats["oiled_brigandine"], mats["forged_iron"]], subsurf_levels=0, uv_mode="box")
    parent_object_to_bone_world(bw_obj, arm_obj, "BackWeaponSocket")

    # 10. Drawn Ornate Curved Boarding Saber (WeaponMesh on WeaponSocket!)
    bm_sb = bmesh.new()
    grip = joints["weapon_socket"]
    w_axis = Vector((0.36 * rgt, 0.78 * fwd, -0.51)).normalized()
    w_side = Vector((0.0, 0.0, 1.0)).cross(w_axis).normalized()
    w_up = w_axis.cross(w_side).normalized()

    p_pom = grip - w_axis * (0.12 * s)
    p_grd = grip + w_axis * (0.08 * s)
    _add_tube_to_bm(bm_sb, [p_pom, p_grd], [0.015 * s, 0.016 * s], n_seg=8, mat_index=0)
    ret_p = bmesh.ops.create_icosphere(bm_sb, subdivisions=1, radius=0.022 * s, matrix=Matrix.Translation(p_pom))
    for v in ret_p["verts"]:
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True
    for bar_s in (-0.85, 0.0, 0.85):
        b_pts = _catmull_rom_sample([
            p_grd - w_up * (0.015 * s) + w_side * (bar_s * 0.030 * s),
            grip - w_up * (0.074 * s) + w_side * (bar_s * 0.050 * s),
            p_pom - w_up * (0.018 * s) + w_side * (bar_s * 0.018 * s),
        ], 10)
        _add_tube_to_bm(bm_sb, b_pts, [0.0074 * s] * 10, n_seg=6, mat_index=1)
    _add_tube_to_bm(bm_sb, [p_grd - w_up * (0.060 * s), p_grd + w_up * (0.072 * s)], [0.010 * s, 0.009 * s], n_seg=6, mat_index=1)
    blade_pts = _catmull_rom_sample([
        p_grd,
        p_grd + w_axis * (0.28 * s) + w_up * (0.016 * s),
        p_grd + w_axis * (0.58 * s) + w_up * (0.060 * s),
        p_grd + w_axis * (0.88 * s) + w_up * (0.128 * s),
    ], 14)
    blade_r = [
        (0.036 * (1.0 - 0.14 * (i / 13.0)) if i < 11 else 0.030 * (1.0 - (i - 10) / 3.2)) * s
        for i in range(14)
    ]
    _add_tube_to_bm(bm_sb, blade_pts, blade_r, n_seg=6, oval_b=0.26, mat_index=2)
    saber_obj = finalize_mesh_object("WeaponMesh", bm_sb, [mats["dark_leather"], mats["antique_gold"], mats["forged_iron"]], subsurf_levels=0, uv_mode="box")
    parent_object_to_bone_world(saber_obj, arm_obj, "WeaponSocket")


def equip_barde_tisseur(spec, joints, mats, arm_obj):
    """
    BARDE-TISSEUR (1.84m — upgraded V9 plum-charcoal & antique-gold Celtic scholar!):
      - Sculpted face with `face_barde`, 20 layered flowing hair locks + Celtic filigree circlet
      - Multi-fold half-back cowl, richly pleated surcoat & embroidered stole (`skald_plum_gold`)
      - Belt + twin scroll-cases + wooden Breton flute + stitched leather pouch
      - Detailed curved-pillar Celtic Harp with 8 golden strings & tuning pegs on back
      - Embedded brass-framed amber lantern (`BardeLanternMesh`) + ash Triskell staff (`WeaponMesh`)
    """
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sw, cw, cd, ww, hw, hs = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["head_scale"],
    )

    cowl_obj = create_draped_hood("Barde_PlumCowl", spec, joints, mats["skald_plum_plain"], mats["hood_void"], style="cowl_halfback")
    bind_and_weight_mesh(cowl_obj, arm_obj, joints, domain="HOOD")

    # 20 symmetric layered flowing curved dark hair locks strictly around sides & back (ZERO face occlusion!)
    bm_hc = bmesh.new()
    for hi in range(20):
        u = hi / 19.0
        # Centered on exact back (ang_center = -pi/2), sweeping +/- 104 deg to behind/beside temples!
        ang = -math.pi * 0.5 + (u - 0.5) * math.pi * 1.15
        ca, sa = math.cos(ang), math.sin(ang)
        wave = math.sin(hi * 1.8) * 0.012 * s
        pts = _catmull_rom_sample([
            (ca * 0.082 * hs * rgt * s, (sa * 0.094 * hs + 0.002) * fwd * s, 1.818 * s),
            ((ca * 0.102 * hs * s + wave) * rgt, (sa * 0.112 * hs - 0.010) * fwd * s, 1.720 * s),
            ((ca * 0.112 * hs * s - wave * 0.6) * rgt, (sa * 0.120 * hs - 0.022) * fwd * s, 1.600 * s),
            ((ca * 0.128 * hs * s + wave) * rgt, (sa * 0.132 * hs - 0.032) * fwd * s, 1.490 * s),
        ], 10)
        _add_tube_to_bm(bm_hc, pts, [0.024 * s * (1.0 - 0.58 * (i / 9.0)) for i in range(10)], n_seg=6, oval_b=0.52, mat_index=0)

    # Full crown hair cap covering upper & back scalp seamlessly beneath circlet!
    ret_cap = bmesh.ops.create_icosphere(
        bm_hc, subdivisions=2, radius=0.099 * hs * s,
        matrix=Matrix.Translation((0.0, -0.006 * hs * fwd * s, 1.798 * s)) @ Matrix.Diagonal((0.99, 1.15, 0.78, 1.0)),
    )
    for v in ret_cap["verts"]:
        for f in v.link_faces:
            f.material_index = 0
            f.smooth = True

    circ_pts = [
        Vector((math.cos(k / 28.0 * 2.0 * math.pi) * 0.098 * hs * s * rgt,
                (math.sin(k / 28.0 * 2.0 * math.pi) * 0.112 * hs + 0.008) * s * fwd,
                (1.810 - 0.014 * max(0.0, math.sin(k / 28.0 * 2.0 * math.pi)) ** 2) * s))
        for k in range(29)
    ]
    _add_tube_to_bm(bm_hc, circ_pts, [0.0082 * s] * 29, n_seg=6, oval_b=0.55, mat_index=1, cap_start=False, cap_end=False)
    for b_pos in (Vector((0.0, 0.122 * hs * fwd * s, 1.796 * s)), Vector((0.094 * hs * rgt * s, 0.048 * hs * fwd * s, 1.806 * s)), Vector((-0.094 * hs * rgt * s, 0.048 * hs * fwd * s, 1.806 * s))):
        ret_m = bmesh.ops.create_cone(
            bm_hc, cap_ends=True, segments=12, radius1=0.016 * s if b_pos.x == 0 else 0.011 * s, radius2=0.012 * s if b_pos.x == 0 else 0.008 * s, depth=0.008 * s,
            matrix=Matrix.Translation(b_pos) @ Euler((math.radians(90 * fwd), 0, 0)).to_matrix().to_4x4(),
        )
        for v in ret_m["verts"]:
            for f in v.link_faces:
                f.material_index = 1
                f.smooth = True
    hair_circ_obj = finalize_mesh_object("Barde_HairCirclet", bm_hc, [mats["hair_dark"], mats["antique_gold"]], subsurf_levels=1, uv_mode="cylindrical")
    bind_and_weight_mesh(hair_circ_obj, arm_obj, joints, domain="HEAD")

    surcoat_stations = [
        (0.420, 0.286 * hw, 0.206 * cd, 0.230 * cd, -0.008, 1.35),
        (0.600, 0.246 * hw, 0.176 * cd, 0.194 * cd, -0.005, 1.0),
        (0.790, 0.208 * hw, 0.148 * cd, 0.158 * cd, -0.002, 0.7),
        (0.960, 0.174 * hw, 0.126 * cd, 0.130 * cd, 0.000, 0.4),
        (1.065, 0.155 * ww, 0.116 * cd, 0.114 * cd, 0.003, 0.3),
        (1.225, 0.174 * cw, 0.130 * cd, 0.124 * cd, 0.003, 0.25),
        (1.375, 0.192 * cw, 0.138 * cd, 0.130 * cd, 0.000, 0.2),
        (1.485, 0.195 * sw, 0.124 * cd, 0.124 * cd, -0.004, 0.15),
    ]
    surcoat_obj = create_sculpted_garment(
        "Barde_ScholarSurcoat", spec, joints, mats["skald_plum_gold"],
        surcoat_stations, n_seg=26, fold_amp=0.010, open_front_angle=0.22,
        solidify=0.011, subsurf=1, pin_v_bottom=True, domain="COAT_SKIRT",
    )
    bind_and_weight_mesh(surcoat_obj, arm_obj, joints, domain="COAT_SKIRT")

    bm_st = bmesh.new()
    uv_st = bm_st.loops.layers.uv.new("UVMap")
    st_spine = _catmull_rom_sample([
        (0.060 * cw * rgt * s, 0.188 * cd * fwd * s, 0.640 * s),
        (0.045 * cw * rgt * s, 0.168 * cd * fwd * s, 0.920 * s),
        (0.005 * cw * rgt * s, 0.152 * cd * fwd * s, 1.180 * s),
        (-0.075 * cw * rgt * s, 0.146 * cd * fwd * s, 1.380 * s),
        (-0.115 * sw * rgt * s, 0.045 * cd * fwd * s, 1.498 * s),
        (-0.105 * sw * rgt * s, -0.146 * cd * fwd * s, 1.390 * s),
    ], 16)
    n_su = 7
    st_grid = []
    for iv, pt in enumerate(st_spine):
        tv = iv / (len(st_spine) - 1)
        tang = (st_spine[min(len(st_spine) - 1, iv + 1)] - st_spine[max(0, iv - 1)]).normalized()
        out_n = Vector((pt.x, pt.y, 0.0)).normalized()
        side_v = tang.cross(out_n).normalized()
        w_st = (0.090 - 0.020 * tv) * s
        row = []
        for iu in range(n_su):
            tu = (iu / (n_su - 1) - 0.5) * 2.0
            pleat = math.sin(tu * math.pi * 2.0) * 0.0065 * s
            row.append(bm_st.verts.new(pt + side_v * (tu * w_st) + out_n * (0.011 * s + pleat)))
        st_grid.append(row)
    for iv in range(len(st_grid) - 1):
        for iu in range(n_su - 1):
            f = bm_st.faces.new((st_grid[iv][iu], st_grid[iv][iu + 1], st_grid[iv + 1][iu + 1], st_grid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_st].uv = (iu / (n_su - 1) * 0.45, iv / (len(st_grid) - 1))
            f.loops[1][uv_st].uv = ((iu + 1) / (n_su - 1) * 0.45, iv / (len(st_grid) - 1))
            f.loops[2][uv_st].uv = ((iu + 1) / (n_su - 1) * 0.45, (iv + 1) / (len(st_grid) - 1))
            f.loops[3][uv_st].uv = (iu / (n_su - 1) * 0.45, (iv + 1) / (len(st_grid) - 1))
    stole_obj = finalize_mesh_object("Barde_EmbroideredStole", bm_st, [mats["skald_plum_gold"]], subsurf_levels=1, solidify_thickness=0.007 * s)
    bind_and_weight_mesh(stole_obj, arm_obj, joints, domain="TORSO_ARMOR")

    belt_obj = create_waist_belt_and_buckle("Barde_Belt", spec, joints, mats["dark_leather"], mats["antique_gold"], z_u=1.045, thick=0.038)
    bind_and_weight_mesh(belt_obj, arm_obj, joints, rigid_bone="Hips")

    bm_sc = bmesh.new()
    for idx_s, off_y in enumerate((-0.025, 0.038)):
        sc_p0 = Vector(((-0.192 - idx_s * 0.014) * hw * rgt * s, (off_y - 0.03) * fwd * s, 1.00 * s))
        sc_p1 = sc_p0 + Vector((-0.028 * rgt * s, -0.04 * fwd * s, -0.22 * s))
        _add_tube_to_bm(bm_sc, [sc_p0, sc_p1], [0.021 * s, 0.020 * s], n_seg=8, mat_index=0)
        _add_tube_to_bm(bm_sc, [sc_p0, sc_p0 + Vector((0, 0, -0.026 * s))], [0.024 * s, 0.024 * s], n_seg=8, mat_index=1)
        _add_tube_to_bm(bm_sc, [sc_p1, sc_p1 + Vector((0, 0, 0.020 * s))], [0.023 * s, 0.023 * s], n_seg=8, mat_index=1)
    fl_p0 = Vector((-0.115 * hw * rgt * s, 0.135 * cd * fwd * s, 1.09 * s))
    fl_p1 = Vector((-0.195 * hw * rgt * s, 0.105 * cd * fwd * s, 0.77 * s))
    _add_tube_to_bm(bm_sc, [fl_p0, fl_p1], [0.0105 * s, 0.0085 * s], n_seg=8, mat_index=2)
    add_leather_pouch(bm_sc, Vector((0.125 * hw * rgt * s, -0.145 * fwd * s, 0.96 * s)), (0.075 * s, 0.068 * s, 0.095 * s), fwd, rgt, 0, 1, 1.0)
    scroll_obj = finalize_mesh_object("Barde_ScrollsFlute", bm_sc, [mats["oiled_brigandine"], mats["antique_gold"], mats["weathered_wood"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(scroll_obj, arm_obj, joints, rigid_bone="Hips")

    cloak_obj, clasp_obj = create_sweeping_cloak(
        "Barde_SkaldCloak", spec, joints, mats["skald_plum_gold"], mats["antique_gold"],
        asymmetric_sweep=0.26, tattered=False, hem_z_u=0.25, pin_v_bottom=True,
        brooch_pos=Vector((0.02 * sw * rgt * s, 0.145 * cd * fwd * s, 1.448 * s)),
    )
    bind_and_weight_mesh(cloak_obj, arm_obj, joints, domain="CLOAK")
    bind_and_weight_mesh(clasp_obj, arm_obj, joints, rigid_bone="Chest")

    # Closed-frame curved-pillar Breton Celtic Harp positioned cleanly behind cloak!
    bm_hp = bmesh.new()
    h_origin = Vector((0.02 * rgt * s, -0.308 * fwd * s, 1.22 * s))
    h_rot = Euler((math.radians(-6 * fwd), math.radians(-16 * rgt), math.radians(0 * rgt))).to_matrix()

    def hp_pt(lx, ly, lz):
        return h_origin + h_rot @ Vector((lx * rgt * s, ly * fwd * s, lz * s))

    sb_pts = _catmull_rom_sample([hp_pt(-0.04, 0.0, -0.32), hp_pt(0.08, 0.0, -0.08), hp_pt(0.20, 0.0, 0.18), hp_pt(0.26, 0.0, 0.34)], 10)
    _add_tube_to_bm(bm_hp, sb_pts, [0.039 * s * (1.0 - 0.35 * (i / 9.0)) for i in range(10)], n_seg=8, oval_b=0.72, mat_index=0)
    neck_pts = _catmull_rom_sample([hp_pt(0.26, 0.0, 0.34), hp_pt(0.10, 0.0, 0.29), hp_pt(-0.08, 0.0, 0.36), hp_pt(-0.24, 0.0, 0.44)], 12)
    _add_tube_to_bm(bm_hp, neck_pts, [0.020 * s] * 12, n_seg=8, oval_b=0.60, mat_index=0)
    pil_pts = _catmull_rom_sample([hp_pt(-0.04, 0.0, -0.32), hp_pt(-0.20, 0.0, -0.12), hp_pt(-0.28, 0.0, 0.16), hp_pt(-0.24, 0.0, 0.44)], 12)
    _add_tube_to_bm(bm_hp, pil_pts, [0.023 * s] * 12, n_seg=8, oval_b=0.65, mat_index=0)
    # Brass base foot cap where soundbox & pillar join cleanly!
    ret_ft = bmesh.ops.create_icosphere(bm_hp, subdivisions=1, radius=0.036 * s, matrix=Matrix.Translation(hp_pt(-0.04, 0.0, -0.32)))
    for v in ret_ft["verts"]:
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True
    for si in range(8):
        tf = 0.14 + (si / 7.0) * 0.72
        p_top = neck_pts[int(tf * (len(neck_pts) - 1))]
        p_bot = sb_pts[int((1.0 - tf) * (len(sb_pts) - 1))]
        _add_tube_to_bm(bm_hp, [p_bot, p_top], [0.0029 * s, 0.0029 * s], n_seg=4, mat_index=1)
        ret_pin = bmesh.ops.create_icosphere(bm_hp, subdivisions=1, radius=0.0068 * s, matrix=Matrix.Translation(p_top))
        for v in ret_pin["verts"]:
            for f in v.link_faces:
                f.material_index = 1
    harp_obj = finalize_mesh_object("Barde_CelticHarp", bm_hp, [mats["weathered_wood"], mats["antique_gold"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(harp_obj, arm_obj, joints, rigid_bone="Chest")

    create_hip_lantern("BardeLanternMesh", joints, mats["brass_lantern"], mats["antique_gold"], mats["amber_lantern_glow"], arm_obj, n_bars=6)
    create_boot_straps("Barde_BootStrap", spec, joints, mats["dark_leather"], mats["antique_gold"], arm_obj)

    # Gnarled Ash Staff with Glowing Golden Celtic Triskell Ring (WeaponSocket!)
    bm_stf = bmesh.new()
    grip = joints["weapon_socket"]
    w_axis = Vector((0.14 * rgt, 0.90 * fwd, 0.41)).normalized()
    w_side = Vector((0.0, 0.0, 1.0)).cross(w_axis).normalized()
    w_up = w_axis.cross(w_side).normalized()
    st_pts = _catmull_rom_sample([
        grip - w_axis * (0.68 * s),
        grip - w_axis * (0.30 * s) + w_side * (0.010 * s),
        grip,
        grip + w_axis * (0.42 * s) - w_side * (0.012 * s) + w_up * (0.010 * s),
        grip + w_axis * (0.76 * s) + w_side * (0.008 * s),
    ], 16)
    _add_tube_to_bm(bm_stf, st_pts, [0.015 * s + 0.006 * s * (i / 15.0) for i in range(16)], n_seg=8, mat_index=0, twist_rate=6.0, flute_amp=0.10, flute_freq=4)
    for boff in (-0.12, 0.14, 0.70):
        bp0 = grip + w_axis * (boff * s)
        _add_tube_to_bm(bm_stf, [bp0, bp0 + w_axis * (0.032 * s)], [0.022 * s, 0.022 * s], n_seg=8, mat_index=1)
    cradle_base = st_pts[-1]
    ring_c = cradle_base + w_axis * (0.140 * s)
    for fs in (-1.0, 1.0):
        fork_pts = _catmull_rom_sample([
            cradle_base,
            cradle_base + w_axis * (0.06 * s) + w_up * (fs * 0.085 * s),
            ring_c + w_axis * (0.03 * s) + w_up * (fs * 0.115 * s),
            ring_c + w_axis * (0.11 * s) + w_up * (fs * 0.070 * s),
        ], 10)
        _add_tube_to_bm(bm_stf, fork_pts, [0.016 * s * (1.0 - 0.55 * (i / 9.0)) for i in range(10)], n_seg=6, mat_index=0)
    ring_pts = [ring_c + w_axis * (math.cos(k / 20.0 * 2.0 * math.pi) * 0.095 * s) + w_up * (math.sin(k / 20.0 * 2.0 * math.pi) * 0.095 * s) for k in range(21)]
    _add_tube_to_bm(bm_stf, ring_pts, [0.009 * s] * 21, n_seg=6, mat_index=1, cap_start=False, cap_end=False)
    for arm_i in range(3):
        a0 = arm_i * (2.0 * math.pi / 3.0)
        sp_pts = [ring_c + w_axis * (math.cos(a0 + (k / 9.0) * 2.4) * (0.012 + (k / 9.0) * 0.068) * s) + w_up * (math.sin(a0 + (k / 9.0) * 2.4) * (0.012 + (k / 9.0) * 0.068) * s) for k in range(10)]
        _add_tube_to_bm(bm_stf, sp_pts, [0.0075 * s * (1.0 - 0.35 * (k / 9.0)) for k in range(10)], n_seg=5, mat_index=2)
    ret_tc = bmesh.ops.create_icosphere(bm_stf, subdivisions=1, radius=0.018 * s, matrix=Matrix.Translation(ring_c))
    for v in ret_tc["verts"]:
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True
    staff_obj = finalize_mesh_object("WeaponMesh", bm_stf, [mats["weathered_wood"], mats["antique_gold"], mats["triskell_gold_glow"]], subsurf_levels=0, uv_mode="box")
    parent_object_to_bone_world(staff_obj, arm_obj, "WeaponSocket")


def equip_ombrier_yeun(spec, joints, mats, arm_obj):
    """OMBRIER DU YEUN (1.90m — gaunt eerie marsh-druid with carved stag-bone mask & emerald eyes!)."""
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sw, cw, cd, ww, hw, hs = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["head_scale"],
    )

    hood_obj = create_draped_hood("Ombrier_MarshHood", spec, joints, mats["marsh_peat_hood"], mats["hood_void"], style="marsh")
    bind_and_weight_mesh(hood_obj, arm_obj, joints, domain="HOOD")

    bm_am = bmesh.new()
    # Intricately sculpted rounded stag-bone half-mask with smooth carved oval eye cavities (NO square polygons!)
    n_mu, n_mv = 15, 9
    m_grid = []
    for iv in range(n_mv):
        tv = iv / (n_mv - 1)
        row = []
        for iu in range(n_mu):
            tu = (iu / (n_mu - 1) - 0.5) * 2.0
            ang = tu * 1.12
            # Natural rounded stag-skull taper toward upper temples & narrow pointed snout bottom
            taper_top = 1.0 - 0.14 * max(0.0, tv - 0.55) / 0.45
            taper_bot = 1.0 - 0.24 * (1.0 - tv) ** 1.3
            rx = 0.098 * taper_top * taper_bot * hs * s
            ry = (0.124 * (1.0 + 0.08 * math.cos(tu * math.pi))) * hs * s
            x = math.sin(ang) * rx * rgt
            nose_ridge = 0.028 * s * math.exp(-(tu / 0.22) ** 2) * (1.0 - 0.28 * tv)
            brow_ridge = 0.015 * s * math.exp(-((tv - 0.78) / 0.15) ** 2) * math.cos(tu * 1.2)
            eye_dip = -0.016 * s * math.exp(-((abs(tu) - 0.43) / 0.16) ** 2) * math.exp(-((tv - 0.50) / 0.18) ** 2)
            y = (math.cos(ang) * ry + nose_ridge + brow_ridge + eye_dip + 0.014 * s) * fwd
            z_bot_shape = -0.024 * math.exp(-(tu / 0.28) ** 2) * (1.0 - tv)
            z_top_arch = 0.018 * math.cos(tu * math.pi * 0.5) * tv
            z = (1.682 + tv * 0.120 + z_bot_shape + z_top_arch) * s
            row.append(bm_am.verts.new((x, y, z)))
        m_grid.append(row)
    for iv in range(n_mv - 1):
        for iu in range(n_mu - 1):
            f = bm_am.faces.new((m_grid[iv][iu], m_grid[iv][iu + 1], m_grid[iv + 1][iu + 1], m_grid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True

    # Smooth carved oval dark eye-socket depressions + tiny glowing emerald pinprick eyes!
    for side in (-1.0, 1.0):
        sx = side * rgt
        sock_p = Vector((sx * 0.036 * hs * s, 0.122 * hs * fwd * s, 1.744 * s))
        rot_s = Matrix.Translation(sock_p) @ Euler((0, 0, math.radians(-16.0 * sx))).to_matrix().to_4x4() @ Matrix.Diagonal((0.020 * s, 0.011 * s, 0.014 * s, 1.0))
        ret_sk = bmesh.ops.create_icosphere(bm_am, subdivisions=2, radius=1.0, matrix=rot_s)
        for v in ret_sk["verts"]:
            for f in v.link_faces:
                f.material_index = 4
                f.smooth = True
        ep = Vector((sx * 0.036 * hs * s, 0.132 * hs * fwd * s, 1.744 * s))
        ret_e = bmesh.ops.create_icosphere(bm_am, subdivisions=2, radius=0.0068 * s, matrix=Matrix.Translation(ep))
        for v in ret_e["verts"]:
            for f in v.link_faces:
                f.material_index = 2
                f.smooth = True

    # 6 Organic Gnarled Stag-Antler Tines anchored cleanly out of upper skull sides!
    for side in (-1.0, 1.0):
        sx = side * rgt
        asym = 1.0 if side > 0 else 0.93
        main_beam = _catmull_rom_sample([
            (sx * 0.088 * s, 0.002 * fwd * s, 1.815 * s),
            (sx * 0.162 * s, 0.005 * fwd * s, 1.946 * s * asym),
            (sx * 0.248 * s, -0.026 * fwd * s, 2.075 * s * asym),
            (sx * 0.278 * s, -0.010 * fwd * s, 2.198 * s * asym),
        ], 12)
        _add_tube_to_bm(bm_am, main_beam, [0.019 * s * (1.0 - 0.80 * (i / 11.0)) for i in range(12)], n_seg=7, mat_index=1, flute_amp=0.08, flute_freq=4)
        brow_tine = _catmull_rom_sample([main_beam[3], main_beam[3] + Vector((sx * 0.036 * s, 0.088 * fwd * s, 0.068 * s)), main_beam[3] + Vector((sx * 0.046 * s, 0.140 * fwd * s, 0.152 * s))], 8)
        _add_tube_to_bm(bm_am, brow_tine, [0.0125 * s * (1.0 - 0.82 * (i / 7.0)) for i in range(8)], n_seg=6, mat_index=1)
        fork_tine = _catmull_rom_sample([main_beam[6], main_beam[6] + Vector((sx * 0.068 * s, 0.042 * fwd * s, 0.084 * s)), main_beam[6] + Vector((sx * 0.100 * s, 0.068 * fwd * s, 0.162 * s))], 8)
        _add_tube_to_bm(bm_am, fork_tine, [0.0115 * s * (1.0 - 0.82 * (i / 7.0)) for i in range(8)], n_seg=6, mat_index=1)
        twig_pts = [main_beam[min(10, int((k / 11.0) * 10))] + Vector((math.cos(k / 11.0 * 4.5 * math.pi) * 0.019 * s, math.sin(k / 11.0 * 4.5 * math.pi) * 0.019 * s, 0.0)) for k in range(12)]
        _add_tube_to_bm(bm_am, twig_pts, [0.0044 * s] * 12, n_seg=5, mat_index=3)

    mask_antler_obj = finalize_mesh_object(
        "Ombrier_AntlerMask", bm_am,
        [mats["carved_bone_antler"], mats["dark_antler"], mats["emerald_glow"], mats["briar_vine"], mats["hood_void"]],
        subsurf_levels=1, solidify_thickness=0.0, uv_mode="box",
    )
    bind_and_weight_mesh(mask_antler_obj, arm_obj, joints, rigid_bone="Head")

    robe_stations = [
        (0.230, 0.290 * hw, 0.214 * cd, 0.240 * cd, -0.010, 1.50),
        (0.455, 0.244 * hw, 0.182 * cd, 0.198 * cd, -0.006, 1.18),
        (0.715, 0.204 * hw, 0.152 * cd, 0.162 * cd, -0.003, 0.88),
        (0.950, 0.172 * hw, 0.128 * cd, 0.132 * cd, 0.000, 0.45),
        (1.070, 0.152 * ww, 0.118 * cd, 0.116 * cd, 0.002, 0.35),
        (1.230, 0.172 * cw, 0.132 * cd, 0.126 * cd, 0.002, 0.30),
        (1.385, 0.190 * cw, 0.138 * cd, 0.132 * cd, -0.002, 0.25),
        (1.490, 0.192 * sw, 0.124 * cd, 0.126 * cd, -0.004, 0.20),
    ]
    robe_obj = create_sculpted_garment(
        "Ombrier_DruidRobe", spec, joints, mats["marsh_peat_linen"],
        robe_stations, n_seg=26, fold_amp=0.012, open_front_angle=0.16,
        hem_tatter_amp=0.088, solidify=0.010, subsurf=1, domain="COAT_SKIRT",
    )
    bind_and_weight_mesh(robe_obj, arm_obj, joints, domain="COAT_SKIRT")

    bm_rt = bmesh.new()
    for side in (-1.0, 1.0):
        sx = side * rgt
        for ri in range(5):
            y_off = (-0.085 + ri * 0.044) * s
            z_off = (0.028 - abs(ri - 2.0) * 0.016) * s
            rpts = _catmull_rom_sample([
                (sx * 0.044 * s, (0.116 * cd + y_off * 0.3) * fwd * s, 1.498 * s + z_off),
                (sx * 0.176 * sw * s, (0.045 + y_off) * fwd * s, 1.518 * s + z_off),
                (sx * 0.260 * sw * s, (-0.036 + y_off * 0.7) * fwd * s, 1.448 * s + z_off),
                (sx * 0.218 * sw * s, (-0.138 + y_off * 0.4) * fwd * s, 1.335 * s + z_off),
            ], 10)
            _add_tube_to_bm(bm_rt, rpts, [0.019 * s * (1.0 - 0.55 * (k / 9.0)) for k in range(10)], n_seg=6, mat_index=0, twist_rate=7.5, flute_amp=0.20, flute_freq=3)
    roots_obj = finalize_mesh_object("Ombrier_BogOakMantle", bm_rt, [mats["weathered_wood"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(roots_obj, arm_obj, joints, domain="TORSO_ARMOR")

    bm_ft = bmesh.new()
    belt_pts = [Vector((math.cos(k / 24.0 * 2.0 * math.pi) * (0.170 * ww + 0.016) * s * rgt, math.sin(k / 24.0 * 2.0 * math.pi) * (0.132 * cd + 0.016) * s * fwd, 1.042 * s)) for k in range(25)]
    _add_tube_to_bm(bm_ft, belt_pts, [0.017 * s] * 25, n_seg=6, mat_index=0, twist_rate=14.0, flute_amp=0.14, flute_freq=3, cap_start=False, cap_end=False)
    for fi, ang_f in enumerate((-2.35, -1.95, -1.52, 0.85, 1.32, 1.75)):
        bx = math.cos(ang_f) * (0.188 * ww) * s * rgt
        by = math.sin(ang_f) * (0.150 * cd) * s * fwd
        _add_tube_to_bm(bm_ft, [Vector((bx, by, 1.038 * s)), Vector((bx * 1.06, by * 1.06, (0.86 - (fi % 2) * 0.04) * s))], [0.005 * s, 0.004 * s], n_seg=5, mat_index=0)
        _add_tube_to_bm(bm_ft, [Vector((bx * 1.06, by * 1.06, (0.86 - (fi % 2) * 0.04) * s)), Vector((bx * 1.08, by * 1.08, (0.74 - (fi % 2) * 0.05) * s))], [0.012 * s, 0.005 * s], n_seg=6, mat_index=(1 if fi % 2 == 0 else 2))
    fetish_obj = finalize_mesh_object("Ombrier_BoneFetishes", bm_ft, [mats["hemp_rope"], mats["carved_bone_antler"], mats["briar_vine"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(fetish_obj, arm_obj, joints, rigid_bone="Hips")

    bm_br = bmesh.new()
    p_fa_l, p_ha_l = joints["fa_L"], joints["ha_L"]
    arm_l_dir = (p_ha_l - p_fa_l).normalized()
    n1 = Vector((0, 0, 1)).cross(arm_l_dir).normalized()
    n2 = arm_l_dir.cross(n1).normalized()
    for strand in range(2):
        v_pts = []
        for k in range(24):
            tk = k / 23.0
            c = p_fa_l.lerp(p_ha_l, tk)
            rad = (0.054 * (1.0 - 0.25 * tk) + 0.006) * s
            ang = tk * 5.6 * math.pi + strand * math.pi
            pt = c + (n1 * math.cos(ang) + n2 * math.sin(ang)) * rad
            v_pts.append(pt)
            if k % 3 == 1:
                out_dir = (pt - c).normalized()
                _add_tube_to_bm(bm_br, [pt, pt + out_dir * (0.024 * s) + arm_l_dir * (0.010 * s)], [0.0046 * s, 0.001 * s], n_seg=4, mat_index=0)
        _add_tube_to_bm(bm_br, v_pts, [0.0068 * s] * 24, n_seg=5, mat_index=0)
    briar_obj = finalize_mesh_object("Ombrier_BriarVines", bm_br, [mats["briar_vine"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(briar_obj, arm_obj, joints, domain="ARM_L")

    cloak_obj, clasp_obj = create_sweeping_cloak(
        "Ombrier_MarshCloak", spec, joints, mats["marsh_peat_linen"], mats["carved_bone_antler"],
        asymmetric_sweep=0.16, tattered=True, hem_z_u=0.26, pin_v_bottom=True,
    )
    bind_and_weight_mesh(cloak_obj, arm_obj, joints, domain="CLOAK")
    bind_and_weight_mesh(clasp_obj, arm_obj, joints, rigid_bone="Chest")

    create_hip_lantern("OmbrierLanternMesh", joints, mats["dark_steel"], mats["forged_iron"], mats["emerald_glow"], arm_obj, n_bars=6)
    create_boot_straps("Ombrier_BootStrap", spec, joints, mats["hemp_rope"], mats["carved_bone_antler"], arm_obj)

    bm_sk = bmesh.new()
    grip = joints["weapon_socket"]
    w_axis = Vector((0.40 * rgt, 0.78 * fwd, -0.48)).normalized()
    w_side = Vector((0.0, 0.0, 1.0)).cross(w_axis).normalized()
    w_up = w_axis.cross(w_side).normalized()
    w_arc = (w_up * 0.65 - w_side * (0.76 * rgt)).normalized()
    hdl_pts = _catmull_rom_sample([grip - w_axis * (0.14 * s) - w_arc * (0.015 * s), grip, grip + w_axis * (0.16 * s) + w_arc * (0.018 * s), grip + w_axis * (0.28 * s) + w_arc * (0.010 * s)], 10)
    _add_tube_to_bm(bm_sk, hdl_pts, [0.016 * s, 0.017 * s, 0.017 * s, 0.018 * s, 0.019 * s, 0.020 * s, 0.021 * s, 0.022 * s, 0.021 * s, 0.018 * s], n_seg=8, mat_index=0, twist_rate=4.0, flute_amp=0.10, flute_freq=4)
    _add_tube_to_bm(bm_sk, [hdl_pts[-2], hdl_pts[-1]], [0.024 * s, 0.023 * s], n_seg=8, mat_index=1)
    cr_base = hdl_pts[-1]
    sickle_pts = _catmull_rom_sample([cr_base, cr_base + w_axis * (0.14 * s) + w_arc * (0.088 * s), cr_base + w_axis * (0.29 * s) + w_arc * (0.068 * s), cr_base + w_axis * (0.37 * s) - w_arc * (0.062 * s), cr_base + w_axis * (0.31 * s) - w_arc * (0.210 * s), cr_base + w_axis * (0.16 * s) - w_arc * (0.265 * s)], 16)
    s_rads = [(0.036 * math.sin(min(1.0, (i + 1) / 14.0) * math.pi * 0.85) + 0.009) * (1.0 - 0.82 * (i / 15.0) ** 2.2) * s for i in range(16)]
    _add_tube_to_bm(bm_sk, sickle_pts, s_rads, n_seg=6, oval_b=0.28, mat_index=1)
    _add_tube_to_bm(bm_sk, sickle_pts[3:11], [0.0052 * s] * 8, n_seg=5, mat_index=2)
    sickle_obj = finalize_mesh_object("WeaponMesh", bm_sk, [mats["weathered_wood"], mats["forged_iron"], mats["emerald_glow"]], subsurf_levels=0, uv_mode="box")
    parent_object_to_bone_world(sickle_obj, arm_obj, "WeaponSocket")


def equip_npc_yann(spec, joints, mats, arm_obj):
    """
    NPC YANN LE VEILLEUR (1.86m, faces +Z in glTF / -Y in Blender — faithful to yann-tavern.jpeg!):
      - Sculpted older sailor face with canonical `face_yann` map (scar on viewer-left `-X`!)
      - Curved stitched black leather eyepatch snugly over RIGHT eye (`-X` in Blender = viewer's left!)
        with taut diagonal leather forehead strap!
      - Swept-back silver-grey layered hair locks + thick sculpted silver eyebrows
      - Lush grizzled silver-grey beard ending in leather-tied braided chin-plait
      - Heavy high-collared olive-brown oilskin greatcoat (`yann_whipstitch_coat`) with wide notched lapels,
        thick folded cuffs, laced leather waistcoat, open rough-linen shirt collar & bare 5-finger hands!
    """
    s = joints["s"]
    fwd = joints["fwd"]   # -1.0 (faces -Y in Blender = +Z in glTF)
    rgt = joints["rgt"]   # -1.0 (Yann's RIGHT is -X = viewer's left!)
    sw, cw, cd, ww, hw, hs = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["head_scale"],
    )

    # 1. Refined weathered silver-grey eyebrow tufts hugging brow ridge
    bm_br = bmesh.new()
    for side in (-1.0, 1.0):
        sx = side * rgt
        brow_pts = _catmull_rom_sample([
            (sx * 0.015 * hs * s, 0.106 * hs * fwd * s, 1.766 * s),
            (sx * 0.036 * hs * s, 0.103 * hs * fwd * s, 1.772 * s),
            (sx * 0.056 * hs * s, 0.088 * hs * fwd * s, 1.766 * s),
        ], 7)
        _add_tube_to_bm(bm_br, brow_pts, [0.0042 * s, 0.0056 * s, 0.0062 * s, 0.0056 * s, 0.0046 * s, 0.0038 * s, 0.0028 * s], n_seg=6, oval_b=0.65, mat_index=0)
    brow_obj = finalize_mesh_object("Yann_Eyebrows", bm_br, [mats["hair_silver"]], subsurf_levels=1, uv_mode="box")
    bind_and_weight_mesh(brow_obj, arm_obj, joints, rigid_bone="Head")

    # 2. Closed Convex Matte Black Leather Eye-Patch over RIGHT eye (+rgt = -X in Blender = viewer's left!)
    # Built as a solid flattened dome (ZERO Solidify degenerate-normal spikes!)
    bm_ep = bmesh.new()
    ep_center = Vector((0.033 * hs * rgt * s, 0.098 * hs * fwd * s, 1.747 * s))
    ep_mat = (
        Matrix.Translation(ep_center)
        @ Euler((0.0, 0.0, math.radians(-16.0 * rgt))).to_matrix().to_4x4()
        @ Matrix.Diagonal((0.030 * hs * s, 0.015 * hs * s, 0.024 * s, 1.0))
    )
    ret_ep = bmesh.ops.create_icosphere(bm_ep, subdivisions=3, radius=1.0, matrix=ep_mat)
    for v in ret_ep["verts"]:
        for f in v.link_faces:
            f.material_index = 0
            f.smooth = True

    # Raised stitched rim cord hugging the eyepatch equator
    rim_ep = [
        ep_center + Vector((math.cos(k / 20.0 * 2.0 * math.pi) * 0.029 * hs * rgt * s,
                            0.002 * hs * fwd * s,
                            math.sin(k / 20.0 * 2.0 * math.pi) * 0.023 * s))
        for k in range(21)
    ]
    _add_tube_to_bm(bm_ep, rim_ep, [0.0028 * s] * 21, n_seg=5, mat_index=1, cap_start=False, cap_end=False)

    # Strap rides snugly around the outside of forehead/temples from inner-upper rim to outer-lower rim (ZERO skin clipping!)
    upper_strap = _catmull_rom_sample([
        (0.022 * hs * rgt * s, 0.110 * hs * fwd * s, 1.756 * s),
        (0.004 * hs * rgt * s, 0.116 * hs * fwd * s, 1.772 * s),
        (-0.026 * hs * rgt * s, 0.114 * hs * fwd * s, 1.792 * s),
        (-0.082 * hs * rgt * s, 0.060 * hs * fwd * s, 1.806 * s),
        (-0.094 * hs * rgt * s, -0.044 * hs * fwd * s, 1.776 * s),
        (0.000,                  -0.116 * hs * fwd * s, 1.735 * s),
        (0.092 * hs * rgt * s,   -0.040 * hs * fwd * s, 1.724 * s),
        (0.088 * hs * rgt * s,    0.044 * hs * fwd * s, 1.728 * s),
        (0.056 * hs * rgt * s,    0.100 * hs * fwd * s, 1.738 * s),
    ], 32)
    _add_tube_to_bm(bm_ep, upper_strap, [0.0046 * s] * 32, n_seg=6, oval_b=0.38, mat_index=0, cap_start=True, cap_end=True)
    ep_obj = finalize_mesh_object("Yann_EyePatch", bm_ep, [mats["eye_patch_leather"], mats["dark_leather"]], subsurf_levels=0, solidify_thickness=0.0, uv_mode="box")
    bind_and_weight_mesh(ep_obj, arm_obj, joints, rigid_bone="Head")

    # 3. Snug Rounded Silver-Grey Hair Volume + Broad Overlapping Swept Locks (NO floating bucket or caterpillar spikes!)
    bm_hb = bmesh.new()
    uv_yhb = bm_hb.loops.layers.uv.new("UVMap")
    # Snug sculpted cranial hair cap tilted backward off forehead (exposes brow & diagonal eyepatch strap!)
    cap_mat = (
        Matrix.Translation((0.0, -0.016 * hs * fwd * s, 1.786 * s))
        @ Euler((math.radians(-14.0 * fwd), 0.0, 0.0)).to_matrix().to_4x4()
        @ Matrix.Diagonal((0.099 * hs * s, 0.114 * hs * s, 0.092 * hs * s, 1.0))
    )
    ret_hc = bmesh.ops.create_icosphere(bm_hb, subdivisions=3, radius=1.0, matrix=cap_mat)
    for v in ret_hc["verts"]:
        # Gently sweep nape down & keep front hairline smoothly rounded behind forehead
        if v.co.y * fwd > 0.058 * hs * s and v.co.z < 1.805 * s:
            v.co.y -= (v.co.y * fwd - 0.058 * hs * s) * 0.65 * fwd
        wave = math.sin(v.co.x * 95.0 + v.co.z * 28.0) * 0.0028 * s
        v.co += (v.co - Vector((0.0, 0.0, 1.76 * s))).normalized() * wave
        for f in v.link_faces:
            f.material_index = 0
            f.smooth = True

    # Subtle broad flat overlapping swept-back silver hair strands blending seamlessly over the cap!
    for hi in range(13):
        u = hi / 12.0
        tu = (u - 0.5) * 2.0
        x0 = tu * 0.072 * hs * rgt * s
        pts = _catmull_rom_sample([
            (x0, (0.068 - abs(tu) * 0.052) * hs * fwd * s, (1.820 - abs(tu) * 0.042) * s),
            (tu * 0.088 * hs * rgt * s, -0.018 * hs * fwd * s, (1.858 - abs(tu) * 0.058) * s),
            (tu * 0.092 * hs * rgt * s, -0.104 * hs * fwd * s, (1.792 - abs(tu) * 0.046) * s),
            (tu * 0.082 * hs * rgt * s, -0.114 * hs * fwd * s, (1.682 - abs(tu) * 0.030) * s),
        ], 9)
        _add_tube_to_bm(bm_hb, pts, [0.014 * s, 0.022 * s, 0.024 * s, 0.024 * s, 0.022 * s, 0.020 * s, 0.017 * s, 0.012 * s, 0.006 * s], n_seg=6, oval_b=0.28, mat_index=0, uv_layer=uv_yhb)

    # Cohesive contoured jaw-wrapping silver-grey beard shell hugging cheeks & jaw tightly!
    _add_jaw_beard_shell(
        bm_hb, s, hs, fwd, rgt, mat_idx=0,
        length_drop=0.094, chin_fwd=0.116, cheek_hi=1.696, fullness=1.02, uv_layer=uv_yhb,
    )
    for side in (-1.0, 1.0):
        sx = side * rgt
        m_pts = _catmull_rom_sample([
            (sx * 0.004 * hs * s, 0.112 * hs * fwd * s, 1.685 * s),
            (sx * 0.030 * hs * s, 0.105 * hs * fwd * s, 1.678 * s),
            (sx * 0.052 * hs * s, 0.088 * hs * fwd * s, 1.658 * s),
        ], 7)
        _add_tube_to_bm(bm_hb, m_pts, [0.0072 * s, 0.009 * s, 0.009 * s, 0.008 * s, 0.007 * s, 0.0056 * s, 0.004 * s], n_seg=6, oval_b=0.65, mat_index=0, uv_layer=uv_yhb)

    plait_pts = _catmull_rom_sample([
        (0.0, 0.112 * hs * fwd * s, 1.592 * s),
        (0.0, 0.126 * hs * fwd * s, 1.518 * s),
        (0.0, 0.138 * hs * fwd * s, 1.448 * s),
        (0.0, 0.132 * hs * fwd * s, 1.404 * s),
    ], 12)
    _add_tube_to_bm(bm_hb, plait_pts, [0.025 * s * (1.0 - 0.58 * (i / 11.0)) for i in range(12)], n_seg=8, mat_index=0, twist_rate=11.0, flute_amp=0.20, flute_freq=3, uv_layer=uv_yhb)
    ret_tie = bmesh.ops.create_cone(bm_hb, cap_ends=True, segments=10, radius1=0.017 * s, radius2=0.017 * s, depth=0.018 * s, matrix=Matrix.Translation(plait_pts[-3]))
    for v in ret_tie["verts"]:
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True
    hair_beard_obj = finalize_mesh_object("Yann_HairAndBeard", bm_hb, [mats["hair_silver"], mats["dark_leather"]], subsurf_levels=1, uv_mode="cylindrical")
    bind_and_weight_mesh(hair_beard_obj, arm_obj, joints, domain="HEAD")

    # 4. Laced Leather Waistcoat beneath open greatcoat + Belt & Pouch!
    waistcoat_stations = [
        (0.920, 0.184 * hw, 0.136 * cd, 0.134 * cd, 0.002, 0.35),
        (1.060, 0.172 * ww, 0.130 * cd, 0.124 * cd, 0.004, 0.30),
        (1.220, 0.186 * cw, 0.144 * cd, 0.132 * cd, 0.004, 0.25),
        (1.370, 0.198 * cw, 0.146 * cd, 0.134 * cd, 0.000, 0.20),
        (1.480, 0.185 * sw, 0.120 * cd, 0.126 * cd, -0.004, 0.15),
    ]
    wc_obj = create_sculpted_garment(
        "Yann_LacedWaistcoat", spec, joints, mats["oiled_brigandine"],
        waistcoat_stations, n_seg=22, fold_amp=0.004, open_front_angle=0.22,
        solidify=0.009, subsurf=1, domain="TORSO_ARMOR",
    )
    bind_and_weight_mesh(wc_obj, arm_obj, joints, domain="TORSO_ARMOR")

    belt_obj = create_waist_belt_and_buckle("Yann_Belt", spec, joints, mats["dark_leather"], mats["antique_gold"], z_u=1.02, thick=0.044)
    bind_and_weight_mesh(belt_obj, arm_obj, joints, rigid_bone="Hips")
    bm_yp = bmesh.new()
    add_leather_pouch(bm_yp, Vector((-0.182 * hw * rgt * s, 0.03 * fwd * s, 0.94 * s)), (0.082 * s, 0.088 * s, 0.104 * s), fwd, rgt, 0, 1, -1.0)
    yp_obj = finalize_mesh_object("Yann_BeltPouch", bm_yp, [mats["dark_leather"], mats["antique_gold"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(yp_obj, arm_obj, joints, rigid_bone="Hips")

    # 5. Heavy High-Collared Olive-Brown Oilskin Greatcoat (`yann_whipstitch_coat`) + Wide Notched Lapels!
    ycoat_stations = [
        (0.450, 0.272 * hw, 0.204 * cd, 0.232 * cd, -0.010, 1.25),
        (0.675, 0.238 * hw, 0.178 * cd, 0.198 * cd, -0.006, 0.95),
        (0.920, 0.202 * hw, 0.158 * cd, 0.164 * cd, -0.002, 0.65),
        (1.070, 0.192 * ww, 0.154 * cd, 0.150 * cd, 0.002, 0.50),
        (1.230, 0.210 * cw, 0.164 * cd, 0.156 * cd, 0.002, 0.45),
        (1.385, 0.224 * cw, 0.166 * cd, 0.158 * cd, -0.002, 0.35),
        (1.500, 0.222 * sw, 0.150 * cd, 0.152 * cd, -0.006, 0.25),
        (1.578, 0.136 * hs, 0.120 * hs, 0.134 * hs, -0.006, 0.20),
    ]
    ycoat_obj = create_sculpted_garment(
        "Yann_OilskinGreatcoat", spec, joints, mats["yann_whipstitch_coat"],
        ycoat_stations, n_seg=24, fold_amp=0.010, open_front_angle=0.72,
        solidify=0.014, subsurf=1, domain="COAT_SKIRT",
    )
    bind_and_weight_mesh(ycoat_obj, arm_obj, joints, domain="COAT_SKIRT")

    bm_lp = bmesh.new()
    for side in (-1.0, 1.0):
        sx = side * rgt
        l_pts = [
            (Vector((sx * 0.068 * cw * s, 0.164 * cd * fwd * s, 1.160 * s)), Vector((sx * 0.130 * cw * s, 0.174 * cd * fwd * s, 1.202 * s))),
            (Vector((sx * 0.072 * cw * s, 0.168 * cd * fwd * s, 1.292 * s)), Vector((sx * 0.190 * cw * s, 0.170 * cd * fwd * s, 1.342 * s))),
            (Vector((sx * 0.074 * cw * s, 0.164 * cd * fwd * s, 1.390 * s)), Vector((sx * 0.154 * cw * s, 0.158 * cd * fwd * s, 1.406 * s))),
            (Vector((sx * 0.078 * cw * s, 0.154 * cd * fwd * s, 1.462 * s)), Vector((sx * 0.188 * sw * s, 0.142 * cd * fwd * s, 1.494 * s))),
            (Vector((sx * 0.094 * hs * s, 0.106 * hs * fwd * s, 1.552 * s)), Vector((sx * 0.150 * hs * s, 0.098 * hs * fwd * s, 1.576 * s))),
        ]
        rows = []
        for p_in, p_out in l_pts:
            p_mid = p_in.lerp(p_out, 0.5) + Vector((0, 0.013 * fwd * s, 0))
            rows.append([bm_lp.verts.new(p_in), bm_lp.verts.new(p_mid), bm_lp.verts.new(p_out)])
        for ri in range(len(rows) - 1):
            for ci in range(2):
                f = bm_lp.faces.new((rows[ri][ci], rows[ri][ci + 1], rows[ri + 1][ci + 1], rows[ri + 1][ci]))
                f.material_index = 0
                f.smooth = True
    lapel_obj = finalize_mesh_object("Yann_CoatLapels", bm_lp, [mats["yann_whipstitch_coat"]], subsurf_levels=1, solidify_thickness=0.012 * s, uv_mode="box")
    bind_and_weight_mesh(lapel_obj, arm_obj, joints, domain="TORSO_ARMOR")

    for side in (-1.0, 1.0):
        tag = "R" if side > 0 else "L"
        p_c = joints[f"fa_{tag}"].lerp(joints[f"ha_{tag}"], 0.72)
        d_c = (joints[f"ha_{tag}"] - joints[f"fa_{tag}"]).normalized()
        bm_cf = bmesh.new()
        _add_tube_to_bm(bm_cf, [p_c - d_c * (0.048 * s), p_c + d_c * (0.048 * s)], [0.057 * s, 0.064 * s], n_seg=12, mat_index=0, cap_start=False, cap_end=False)
        cf_obj = finalize_mesh_object(f"Yann_CoatCuff_{tag}", bm_cf, [mats["yann_whipstitch_coat"]], subsurf_levels=1, solidify_thickness=0.011 * s)
        bind_and_weight_mesh(cf_obj, arm_obj, joints, rigid_bone=f"ForeArm_{tag}")

    create_boot_straps("Yann_BootStrap", spec, joints, mats["dark_leather"], mats["antique_gold"], arm_obj)


# =============================================================================
# 4. CLASS-UNIQUE BEZIER NLA ANIMATION LIBRARIES (16-28 keyframes, AUTO_CLAMPED)
# =============================================================================
class PoseHelper:
    """Applies intuitive character-space rotations cleanly regardless of bone roll or hero (+Y) vs Yann (-Y) facing."""
    def __init__(self, arm_obj, joints):
        self.arm_obj = arm_obj
        self.joints = joints
        self.fwd = joints["fwd"]
        self.rgt = joints["rgt"]
        self.s = joints["s"]
        self.axis_R = Vector((self.rgt, 0.0, 0.0))
        self.axis_F = Vector((0.0, self.fwd, 0.0))
        self.axis_U = Vector((0.0, 0.0, 1.0))
        self.rest_rot = {pb.name: pb.bone.matrix_local.to_3x3().normalized() for pb in arm_obj.pose.bones}
        for pb in arm_obj.pose.bones:
            pb.rotation_mode = "QUATERNION"

    def reset(self):
        for pb in self.arm_obj.pose.bones:
            pb.location = (0.0, 0.0, 0.0)
            pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))
            pb.scale = (1.0, 1.0, 1.0)

    def _apply_char_mat(self, bname, M_char):
        pb = self.arm_obj.pose.bones[bname]
        R = self.rest_rot[bname]
        pb.rotation_quaternion = (R.transposed() @ M_char @ R).to_quaternion()

    def set_hips_offset(self, dx_r=0.0, dy_f=0.0, dz_u=0.0):
        pb = self.arm_obj.pose.bones["Hips"]
        v_char = self.axis_R * (dx_r * self.s) + self.axis_F * (dy_f * self.s) + self.axis_U * (dz_u * self.s)
        pb.location = self.rest_rot["Hips"].transposed() @ v_char

    def torso(self, bname, lean_fwd=0.0, turn_left=0.0, lean_right=0.0):
        M = (
            Matrix.Rotation(turn_left, 3, self.axis_U)
            @ Matrix.Rotation(lean_right, 3, self.axis_F)
            @ Matrix.Rotation(-lean_fwd, 3, self.axis_R)
        )
        self._apply_char_mat(bname, M)

    def limb(self, bname, swing_fwd=0.0, abduct_out=0.0, twist_in=0.0):
        side = 1.0 if bname.endswith("_R") else (-1.0 if bname.endswith("_L") else 0.0)
        M = (
            Matrix.Rotation(swing_fwd, 3, self.axis_R)
            @ Matrix.Rotation(-side * abduct_out, 3, self.axis_F)
            @ Matrix.Rotation(side * twist_in, 3, self.axis_U)
        )
        self._apply_char_mat(bname, M)

    def keyframe_all(self, frame):
        for bname in DEFORM_BONES:
            pb = self.arm_obj.pose.bones[bname]
            pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
            if bname == "Hips":
                pb.keyframe_insert(data_path="location", frame=frame)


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

    track = arm_obj.animation_data.nla_tracks.new()
    track.name = clip_name
    strip = track.strips.new(clip_name, start=1, action=act)
    strip.name = clip_name
    track.mute = False
    arm_obj.animation_data.action = None
    return act


def _sample_frames(total_frames, n_keys):
    """Generates evenly spaced (frame, phase) pairs in [1..total_frames+1] for smooth Bezier loops/one-shots."""
    return [(1 + int(round(i * total_frames / (n_keys - 1))), i / (n_keys - 1)) for i in range(n_keys)]


def _grounded_foot_ankle(sa, ca, is_run=False):
    """Realistic heel-strike -> flat-foot stance -> toe-off ankle pitch (radians) synced to stride sin(a)."""
    if is_run:
        # Toe-off kick when pushing back (sa < 0, ca < 0), dorsiflexion before heel/midfoot strike (sa > 0)
        return 0.28 * ca - 0.16 * max(0.0, -sa)
    # Heel-strike dorsiflexion (+), flat midstance (0), crisp toe-off plantarflexion (-)
    heel_strike = 0.24 * max(0.0, sa) * max(0.0, ca + 0.35)
    toe_off = -0.32 * max(0.0, -sa) * max(0.0, -ca + 0.30)
    swing_clear = 0.18 * max(0.0, -ca) * (0.4 + 0.6 * max(0.0, sa))
    return heel_strike + toe_off + swing_clear


def build_hero_animations(arm_obj, spec, joints):
    """Builds 4 genuinely distinct class-unique 11-clip Bezier animation libraries (16-28 keyframes each!)."""
    kind = spec["kind"]
    # Class personality parameters
    CFG = {
        "garde":   dict(stance_z=-0.042, lean=0.06, hunch=0.05, walk_str=0.38, walk_bob=0.042, run_str=0.66, run_lean=0.22, sway=0.028, bidle_z=-0.115, bidle_w=0.19, r_arm_abd=-0.36, l_arm_abd=-0.42),
        "passeur": dict(stance_z=-0.014, lean=0.03, hunch=0.01, walk_str=0.44, walk_bob=0.032, run_str=0.78, run_lean=0.26, sway=0.020, bidle_z=-0.088, bidle_w=0.15, r_arm_abd=-0.42, l_arm_abd=-0.46),
        "barde":   dict(stance_z=-0.008, lean=-0.01, hunch=-0.02, walk_str=0.42, walk_bob=0.026, run_str=0.70, run_lean=0.14, sway=0.018, bidle_z=-0.052, bidle_w=0.12, r_arm_abd=-0.40, l_arm_abd=-0.45),
        "ombrier": dict(stance_z=-0.034, lean=0.11, hunch=0.12, walk_str=0.40, walk_bob=0.022, run_str=0.74, run_lean=0.30, sway=0.024, bidle_z=-0.105, bidle_w=0.16, r_arm_abd=-0.38, l_arm_abd=-0.42),
    }[kind]

    # 1. Idle (2.4s = 72 fr, 17 keyframes)
    def pose_idle(ph, t):
        a = t * 2.0 * math.pi
        br, sw = math.sin(a), math.sin(a + 0.85)
        ph.set_hips_offset(dx_r=0.008 * sw, dz_u=CFG["stance_z"] + 0.006 * br)
        if kind == "garde":
            ph.torso("Hips", lean_fwd=0.04, turn_left=0.08, lean_right=-0.018 * sw)
            ph.torso("Spine", lean_fwd=0.05 + 0.018 * br, turn_left=-0.03)
            ph.torso("Chest", lean_fwd=0.02 + 0.024 * br, turn_left=-0.05)
            ph.torso("Head", lean_fwd=-0.03 - 0.012 * br, turn_left=0.03 * sw)
            ph.limb("UpperArm_L", swing_fwd=0.12 + 0.02 * br, abduct_out=CFG["l_arm_abd"])
            ph.limb("ForeArm_L", swing_fwd=0.42 + 0.03 * br)
            ph.limb("UpperArm_R", swing_fwd=0.18 + 0.02 * br, abduct_out=CFG["r_arm_abd"])
            ph.limb("ForeArm_R", swing_fwd=0.48 + 0.04 * br)
            ph.limb("Thigh_L", swing_fwd=0.14, abduct_out=0.09)
            ph.limb("Shin_L", swing_fwd=-0.20)
            ph.limb("Foot_L", swing_fwd=0.06)
            ph.limb("Thigh_R", swing_fwd=-0.06, abduct_out=0.09)
            ph.limb("Shin_R", swing_fwd=-0.12)
            ph.limb("Foot_R", swing_fwd=0.14)
        elif kind == "passeur":
            ph.torso("Hips", lean_fwd=0.02, turn_left=-0.06, lean_right=0.014 * sw)
            ph.torso("Spine", lean_fwd=0.03 + 0.015 * br, turn_left=0.03)
            ph.torso("Chest", lean_fwd=-0.01 + 0.020 * br, turn_left=0.04)
            ph.torso("Head", lean_fwd=0.02 - 0.015 * br, turn_left=-0.04 * sw)
            ph.limb("UpperArm_L", swing_fwd=0.08 + 0.02 * br, abduct_out=CFG["l_arm_abd"])
            ph.limb("ForeArm_L", swing_fwd=0.30 + 0.03 * br)
            ph.limb("UpperArm_R", swing_fwd=0.14 + 0.02 * br, abduct_out=CFG["r_arm_abd"])
            ph.limb("ForeArm_R", swing_fwd=0.36 + 0.03 * br)
            ph.limb("Thigh_L", swing_fwd=0.07, abduct_out=0.04)
            ph.limb("Shin_L", swing_fwd=-0.11)
            ph.limb("Foot_L", swing_fwd=0.04)
            ph.limb("Thigh_R", swing_fwd=-0.05, abduct_out=0.05)
            ph.limb("Shin_R", swing_fwd=-0.07)
            ph.limb("Foot_R", swing_fwd=0.09)
        elif kind == "barde":
            ph.torso("Hips", lean_fwd=-0.01, turn_left=0.04, lean_right=-0.012 * sw)
            ph.torso("Spine", lean_fwd=0.00 + 0.014 * br, turn_left=-0.02)
            ph.torso("Chest", lean_fwd=-0.04 + 0.020 * br, turn_left=-0.03)
            ph.torso("Head", lean_fwd=0.03 - 0.014 * br, turn_left=0.05 * sw)
            ph.limb("UpperArm_L", swing_fwd=0.06 + 0.02 * br, abduct_out=CFG["l_arm_abd"])
            ph.limb("ForeArm_L", swing_fwd=0.26 + 0.04 * br)
            ph.limb("UpperArm_R", swing_fwd=0.20 + 0.03 * br, abduct_out=-0.38)
            ph.limb("ForeArm_R", swing_fwd=0.52 + 0.04 * br)
            ph.limb("Thigh_L", swing_fwd=0.05, abduct_out=0.03)
            ph.limb("Shin_L", swing_fwd=-0.08)
            ph.limb("Foot_L", swing_fwd=0.03)
            ph.limb("Thigh_R", swing_fwd=-0.03, abduct_out=0.03)
            ph.limb("Shin_R", swing_fwd=-0.05)
            ph.limb("Foot_R", swing_fwd=0.06)
        else:  # ombrier: eerie hunched marsh stalker sway
            ph.torso("Hips", lean_fwd=0.09, turn_left=0.05 * sw)
            ph.torso("Spine", lean_fwd=0.08 + 0.022 * br)
            ph.torso("Chest", lean_fwd=0.09 + 0.025 * br, turn_left=-0.06)
            ph.torso("Neck", lean_fwd=-0.08)
            ph.torso("Head", lean_fwd=-0.08 + 0.03 * math.sin(a * 0.5), turn_left=0.09 * sw)
            ph.limb("UpperArm_L", swing_fwd=0.24 + 0.03 * br, abduct_out=CFG["l_arm_abd"])
            ph.limb("ForeArm_L", swing_fwd=0.56 + 0.05 * br)
            ph.limb("UpperArm_R", swing_fwd=0.28 + 0.03 * br, abduct_out=CFG["r_arm_abd"])
            ph.limb("ForeArm_R", swing_fwd=0.52 + 0.04 * br)
            ph.limb("Thigh_L", swing_fwd=0.14, abduct_out=0.06)
            ph.limb("Shin_L", swing_fwd=-0.22)
            ph.limb("Foot_L", swing_fwd=0.08)
            ph.limb("Thigh_R", swing_fwd=-0.06, abduct_out=0.06)
            ph.limb("Shin_R", swing_fwd=-0.14)
            ph.limb("Foot_R", swing_fwd=0.14)
        ph.limb("CloakTop", swing_fwd=-0.08 - 0.03 * br)
        ph.limb("CloakMid", swing_fwd=-0.12 - 0.06 * sw)
        ph.limb("CloakHem", swing_fwd=-0.14 - 0.09 * math.sin(a + 1.5))

    _create_action_nla(arm_obj, "Idle", joints, pose_idle, _sample_frames(72, 17))

    # 2. Walk (1.0s = 30 fr, 17 keyframes — phase-locked: L foot forward at sin(a) > 0!)
    def pose_walk(ph, t):
        a = t * 2.0 * math.pi
        sa, ca = math.sin(a), math.cos(a)
        bob = abs(ca) * CFG["walk_bob"] - (CFG["walk_bob"] * 0.85 - CFG["stance_z"] * 0.5)
        ph.set_hips_offset(dx_r=CFG["sway"] * sa, dz_u=bob)
        ph.torso("Hips", lean_fwd=CFG["lean"] + 0.03, turn_left=-0.13 * sa, lean_right=0.05 * sa)
        ph.torso("Spine", lean_fwd=CFG["hunch"] + 0.03, turn_left=0.07 * sa)
        ph.torso("Chest", lean_fwd=CFG["hunch"] * 0.6 + 0.02, turn_left=0.12 * sa)
        ph.torso("Head", lean_fwd=-(CFG["lean"] + CFG["hunch"]) * 0.85, turn_left=-0.05 * sa)
        st = CFG["walk_str"]
        l_th = st * sa + (0.08 if kind == "ombrier" else 0.0)
        r_th = -st * sa + (0.08 if kind == "ombrier" else 0.0)
        l_kn = -max(0.08, (-0.64 * ca + 0.16) if sa > -0.15 else (0.28 * (-sa) + 0.08))
        r_kn = -max(0.08, (0.64 * ca + 0.16) if sa < 0.15 else (0.28 * sa + 0.08))
        ph.limb("Thigh_L", swing_fwd=l_th, abduct_out=0.04 if kind == "garde" else 0.02)
        ph.limb("Shin_L", swing_fwd=l_kn)
        ph.limb("Foot_L", swing_fwd=_grounded_foot_ankle(sa, ca, is_run=False))
        ph.limb("Thigh_R", swing_fwd=r_th, abduct_out=0.04 if kind == "garde" else 0.02)
        ph.limb("Shin_R", swing_fwd=r_kn)
        ph.limb("Foot_R", swing_fwd=_grounded_foot_ankle(-sa, -ca, is_run=False))
        arm_sw = 0.28 if kind == "garde" else 0.36 if kind == "passeur" else 0.32
        ph.limb("UpperArm_L", swing_fwd=-arm_sw * sa + 0.08, abduct_out=CFG["l_arm_abd"])
        ph.limb("ForeArm_L", swing_fwd=(0.40 if kind == "ombrier" else 0.30) + 0.18 * max(0.0, -sa))
        ph.limb("UpperArm_R", swing_fwd=(arm_sw * 0.72) * sa + 0.14, abduct_out=CFG["r_arm_abd"])
        ph.limb("ForeArm_R", swing_fwd=(0.46 if kind == "barde" else 0.38) + 0.14 * max(0.0, sa))
        ph.limb("CloakTop", swing_fwd=-0.22 - 0.05 * abs(sa))
        ph.limb("CloakMid", swing_fwd=-0.26 - 0.08 * math.cos(2 * a))
        ph.limb("CloakHem", swing_fwd=-0.28 - 0.10 * math.sin(2 * a))

    _create_action_nla(arm_obj, "Walk", joints, pose_walk, _sample_frames(30, 17))

    # 3. Run (0.667s = 20 fr, 17 keyframes — phase-locked: L foot forward at sin(a) > 0!)
    def pose_run(ph, t):
        a = t * 2.0 * math.pi
        sa, ca = math.sin(a), math.cos(a)
        bob = abs(ca) * 0.058 - (0.082 if kind == "garde" else 0.068)
        ph.set_hips_offset(dx_r=CFG["sway"] * 0.85 * sa, dz_u=bob)
        ph.torso("Hips", lean_fwd=CFG["run_lean"] * 0.65, turn_left=-0.16 * sa, lean_right=0.04 * sa)
        ph.torso("Spine", lean_fwd=CFG["run_lean"] * 0.45, turn_left=0.09 * sa)
        ph.torso("Chest", lean_fwd=CFG["run_lean"] * 0.38, turn_left=0.16 * sa)
        ph.torso("Neck", lean_fwd=-CFG["run_lean"] * 0.45)
        ph.torso("Head", lean_fwd=-CFG["run_lean"] * 0.55, turn_left=-0.06 * sa)
        rs = CFG["run_str"]
        ph.limb("Thigh_L", swing_fwd=rs * sa + 0.12)
        ph.limb("Shin_L", swing_fwd=-0.18 - 0.88 * max(0.0, -ca) - 0.38 * max(0.0, sa))
        ph.limb("Foot_L", swing_fwd=_grounded_foot_ankle(sa, ca, is_run=True))
        ph.limb("Thigh_R", swing_fwd=-rs * sa + 0.12)
        ph.limb("Shin_R", swing_fwd=-0.18 - 0.88 * max(0.0, ca) - 0.38 * max(0.0, -sa))
        ph.limb("Foot_R", swing_fwd=_grounded_foot_ankle(-sa, -ca, is_run=True))
        ph.limb("UpperArm_L", swing_fwd=-0.70 * sa + 0.10, abduct_out=CFG["l_arm_abd"] + 0.04)
        ph.limb("ForeArm_L", swing_fwd=0.95 + 0.25 * max(0.0, -sa))
        ph.limb("UpperArm_R", swing_fwd=0.52 * sa + 0.18, abduct_out=CFG["r_arm_abd"] + 0.06)
        ph.limb("ForeArm_R", swing_fwd=0.86 + 0.22 * max(0.0, sa))
        ph.limb("CloakTop", swing_fwd=-0.52 - 0.08 * abs(sa))
        ph.limb("CloakMid", swing_fwd=-0.46 - 0.12 * math.cos(2 * a))
        ph.limb("CloakHem", swing_fwd=-0.40 - 0.16 * math.sin(2 * a))

    _create_action_nla(arm_obj, "Run", joints, pose_run, _sample_frames(20, 17))

    # 4. BattleIdle (1.8s = 54 fr, 17 keyframes — class-unique combat stance!)
    def pose_battle_idle(ph, t):
        br = math.sin(t * 2.0 * math.pi)
        ph.set_hips_offset(dz_u=CFG["bidle_z"] + 0.012 * br)
        if kind == "garde":
            ph.torso("Hips", lean_fwd=0.14, turn_left=-0.34)
            ph.torso("Spine", lean_fwd=0.10 + 0.025 * br, turn_left=0.10)
            ph.torso("Chest", lean_fwd=0.08 + 0.03 * br, turn_left=0.16)
            ph.torso("Head", lean_fwd=-0.10, turn_left=0.08)
            ph.limb("UpperArm_R", swing_fwd=0.38 + 0.05 * br, abduct_out=-0.10, twist_in=0.20)
            ph.limb("ForeArm_R", swing_fwd=0.68 + 0.05 * br)
            ph.limb("UpperArm_L", swing_fwd=0.54 - 0.04 * br, abduct_out=-0.16, twist_in=0.35)
            ph.limb("ForeArm_L", swing_fwd=0.86 + 0.04 * br)
            ph.limb("Thigh_L", swing_fwd=0.46, abduct_out=CFG["bidle_w"])
            ph.limb("Shin_L", swing_fwd=-0.52)
            ph.limb("Foot_L", swing_fwd=0.10)
            ph.limb("Thigh_R", swing_fwd=-0.32, abduct_out=CFG["bidle_w"])
            ph.limb("Shin_R", swing_fwd=-0.30)
            ph.limb("Foot_R", swing_fwd=0.24)
        elif kind == "passeur":
            ph.torso("Hips", lean_fwd=0.08, turn_left=-0.42)
            ph.torso("Spine", lean_fwd=0.06 + 0.02 * br, turn_left=0.14)
            ph.torso("Chest", lean_fwd=0.05 + 0.02 * br, turn_left=0.18)
            ph.torso("Head", lean_fwd=-0.06, turn_left=0.10)
            ph.limb("UpperArm_R", swing_fwd=0.66 + 0.06 * br, abduct_out=-0.18, twist_in=0.30)
            ph.limb("ForeArm_R", swing_fwd=0.72 + 0.04 * br)
            ph.limb("UpperArm_L", swing_fwd=0.34 - 0.05 * br, abduct_out=-0.08, twist_in=0.18)
            ph.limb("ForeArm_L", swing_fwd=0.92 + 0.05 * br)
            ph.limb("Thigh_L", swing_fwd=0.42, abduct_out=CFG["bidle_w"])
            ph.limb("Shin_L", swing_fwd=-0.46)
            ph.limb("Foot_L", swing_fwd=0.08)
            ph.limb("Thigh_R", swing_fwd=-0.30, abduct_out=CFG["bidle_w"])
            ph.limb("Shin_R", swing_fwd=-0.24)
            ph.limb("Foot_R", swing_fwd=0.20)
        elif kind == "barde":
            ph.torso("Hips", lean_fwd=0.04, turn_left=-0.22)
            ph.torso("Spine", lean_fwd=0.03 + 0.015 * br, turn_left=0.06)
            ph.torso("Chest", lean_fwd=0.02 + 0.02 * br, turn_left=0.10)
            ph.torso("Head", lean_fwd=-0.03, turn_left=0.06)
            ph.limb("UpperArm_R", swing_fwd=0.58 + 0.05 * br, abduct_out=-0.16, twist_in=0.20)
            ph.limb("ForeArm_R", swing_fwd=0.98 + 0.04 * br)
            ph.limb("UpperArm_L", swing_fwd=0.48 - 0.04 * br, abduct_out=-0.20, twist_in=0.25)
            ph.limb("ForeArm_L", swing_fwd=0.64 + 0.04 * br)
            ph.limb("Thigh_L", swing_fwd=0.28, abduct_out=CFG["bidle_w"])
            ph.limb("Shin_L", swing_fwd=-0.32)
            ph.limb("Foot_L", swing_fwd=0.06)
            ph.limb("Thigh_R", swing_fwd=-0.20, abduct_out=CFG["bidle_w"])
            ph.limb("Shin_R", swing_fwd=-0.20)
            ph.limb("Foot_R", swing_fwd=0.14)
        else:  # ombrier: crouched predatory sickle guard
            ph.torso("Hips", lean_fwd=0.18, turn_left=-0.30)
            ph.torso("Spine", lean_fwd=0.16 + 0.025 * br, turn_left=0.10)
            ph.torso("Chest", lean_fwd=0.14 + 0.03 * br, turn_left=0.14)
            ph.torso("Head", lean_fwd=-0.18, turn_left=0.08)
            ph.limb("UpperArm_R", swing_fwd=0.44 + 0.06 * br, abduct_out=0.04, twist_in=0.22)
            ph.limb("ForeArm_R", swing_fwd=0.92 + 0.05 * br)
            ph.limb("UpperArm_L", swing_fwd=0.62 - 0.04 * br, abduct_out=-0.16, twist_in=0.32)
            ph.limb("ForeArm_L", swing_fwd=0.80 + 0.04 * br)
            ph.limb("Thigh_L", swing_fwd=0.44, abduct_out=CFG["bidle_w"])
            ph.limb("Shin_L", swing_fwd=-0.52)
            ph.limb("Foot_L", swing_fwd=0.12)
            ph.limb("Thigh_R", swing_fwd=-0.30, abduct_out=CFG["bidle_w"])
            ph.limb("Shin_R", swing_fwd=-0.34)
            ph.limb("Foot_R", swing_fwd=0.22)
        ph.limb("CloakTop", swing_fwd=-0.22 - 0.05 * br)
        ph.limb("CloakMid", swing_fwd=-0.20 - 0.08 * math.cos(t * 2.0 * math.pi))
        ph.limb("CloakHem", swing_fwd=-0.18 - 0.10 * br)

    _create_action_nla(arm_obj, "BattleIdle", joints, pose_battle_idle, _sample_frames(54, 17))

    # 5. Attack (0.90s = 27 fr, 21 keyframes — class-unique signatures!)
    def pose_attack(ph, t):
        if kind == "garde":
            # Two-hand-assisted overhead seismic Warhammer cleave!
            if t < 0.38:
                u = t / 0.38
                ph.set_hips_offset(dy_f=-0.08 * u, dz_u=-0.115 + 0.03 * u)
                ph.torso("Hips", lean_fwd=0.06, turn_left=-0.36 * u)
                ph.torso("Spine", lean_fwd=-0.18 * u, turn_left=-0.18 * u)
                ph.torso("Chest", lean_fwd=-0.24 * u, turn_left=-0.24 * u)
                ph.torso("Head", lean_fwd=0.16 * u, turn_left=0.42 * u)
                ph.limb("UpperArm_R", swing_fwd=0.38 + 2.05 * u, abduct_out=0.06 * u, twist_in=-0.25 * u)
                ph.limb("ForeArm_R", swing_fwd=0.68 + 0.45 * u)
                ph.limb("UpperArm_L", swing_fwd=0.54 + 1.80 * u, abduct_out=-0.16 - 0.12 * u)
                ph.limb("ForeArm_L", swing_fwd=0.86 + 0.25 * u)
            elif t < 0.60:
                u = (t - 0.38) / 0.22
                ph.set_hips_offset(dy_f=-0.08 + 0.30 * u, dz_u=-0.085 - 0.12 * u)
                ph.torso("Hips", lean_fwd=0.06 + 0.34 * u, turn_left=-0.36 + 0.72 * u)
                ph.torso("Spine", lean_fwd=-0.18 + 0.48 * u, turn_left=-0.18 + 0.38 * u)
                ph.torso("Chest", lean_fwd=-0.24 + 0.56 * u, turn_left=-0.24 + 0.44 * u)
                ph.torso("Head", lean_fwd=-0.20 * u, turn_left=0.42 - 0.62 * u)
                ph.limb("UpperArm_R", swing_fwd=2.43 - 2.15 * u, abduct_out=0.06 - 0.36 * u, twist_in=-0.25 + 0.75 * u)
                ph.limb("ForeArm_R", swing_fwd=1.13 - 0.75 * u)
                ph.limb("UpperArm_L", swing_fwd=2.34 - 1.98 * u, abduct_out=-0.28 + 0.08 * u)
                ph.limb("ForeArm_L", swing_fwd=1.11 - 0.68 * u)
            else:
                u = (t - 0.60) / 0.40
                ph.set_hips_offset(dy_f=0.22 * (1.0 - u), dz_u=-0.205 * (1.0 - u) - 0.115 * u)
                ph.torso("Hips", lean_fwd=0.40 * (1.0 - u) + 0.14 * u, turn_left=0.36 * (1.0 - u) - 0.34 * u)
                ph.torso("Spine", lean_fwd=0.30 * (1.0 - u) + 0.10 * u, turn_left=0.20 * (1.0 - u) + 0.10 * u)
                ph.torso("Chest", lean_fwd=0.32 * (1.0 - u) + 0.08 * u, turn_left=0.20 * (1.0 - u) + 0.16 * u)
                ph.limb("UpperArm_R", swing_fwd=0.28 * (1.0 - u) + 0.38 * u, abduct_out=-0.30 * (1.0 - u) - 0.10 * u)
                ph.limb("ForeArm_R", swing_fwd=0.38 * (1.0 - u) + 0.68 * u)
                ph.limb("UpperArm_L", swing_fwd=0.36 * (1.0 - u) + 0.54 * u, abduct_out=-0.20 * (1.0 - u) - 0.16 * u)
                ph.limb("ForeArm_L", swing_fwd=0.43 * (1.0 - u) + 0.86 * u)
            ph.limb("Thigh_L", swing_fwd=0.48 + 0.18 * math.sin(t * math.pi), abduct_out=0.19)
            ph.limb("Shin_L", swing_fwd=-0.54 - 0.18 * math.sin(t * math.pi))
            ph.limb("Thigh_R", swing_fwd=-0.34 - 0.14 * math.sin(t * math.pi), abduct_out=0.19)
            ph.limb("Shin_R", swing_fwd=-0.32)
        elif kind == "passeur":
            # Swift diagonal maritime fencing slash!
            if t < 0.28:
                u = t / 0.28
                ph.set_hips_offset(dy_f=-0.05 * u, dz_u=-0.088 - 0.04 * u)
                ph.torso("Hips", lean_fwd=0.06, turn_left=-0.62 * u)
                ph.torso("Chest", lean_fwd=-0.06 * u, turn_left=-0.38 * u)
                ph.torso("Head", turn_left=0.72 * u)
                ph.limb("UpperArm_R", swing_fwd=0.66 + 0.92 * u, abduct_out=0.44 * u, twist_in=-0.45 * u)
                ph.limb("ForeArm_R", swing_fwd=0.72 + 0.30 * u)
                ph.limb("UpperArm_L", swing_fwd=0.34 - 0.25 * u, abduct_out=0.22 * u)
            elif t < 0.56:
                u = (t - 0.28) / 0.28
                ph.set_hips_offset(dy_f=-0.05 + 0.32 * u, dz_u=-0.128)
                ph.torso("Hips", lean_fwd=0.06 + 0.24 * u, turn_left=-0.62 + 1.32 * u)
                ph.torso("Chest", lean_fwd=-0.06 + 0.28 * u, turn_left=-0.38 + 0.94 * u)
                ph.torso("Head", turn_left=0.72 - 1.15 * u)
                ph.limb("UpperArm_R", swing_fwd=1.58 - 1.24 * u, abduct_out=0.44 - 0.92 * u, twist_in=-0.45 + 1.35 * u)
                ph.limb("ForeArm_R", swing_fwd=1.02 - 0.72 * u)
                ph.limb("UpperArm_L", swing_fwd=0.09 - 0.55 * u, abduct_out=0.32 * u)
            else:
                u = (t - 0.56) / 0.44
                ph.set_hips_offset(dy_f=0.27 * (1.0 - u), dz_u=-0.128 * (1.0 - u) - 0.088 * u)
                ph.torso("Hips", lean_fwd=0.30 * (1.0 - u) + 0.08 * u, turn_left=0.70 * (1.0 - u) - 0.42 * u)
                ph.torso("Chest", lean_fwd=0.22 * (1.0 - u) + 0.05 * u, turn_left=0.56 * (1.0 - u) + 0.18 * u)
                ph.limb("UpperArm_R", swing_fwd=0.34 * (1.0 - u) + 0.66 * u, abduct_out=-0.48 * (1.0 - u) - 0.18 * u)
                ph.limb("ForeArm_R", swing_fwd=0.30 * (1.0 - u) + 0.72 * u)
                ph.limb("UpperArm_L", swing_fwd=-0.46 * (1.0 - u) + 0.34 * u, abduct_out=0.32 * (1.0 - u) - 0.08 * u)
            ph.limb("Thigh_L", swing_fwd=0.42 + 0.32 * math.sin(t * math.pi), abduct_out=0.15)
            ph.limb("Shin_L", swing_fwd=-0.48 - 0.22 * math.sin(t * math.pi))
            ph.limb("Thigh_R", swing_fwd=-0.30 - 0.30 * math.sin(t * math.pi), abduct_out=0.15)
            ph.limb("Shin_R", swing_fwd=-0.24)
        elif kind == "barde":
            # Sweeping lyrical Triskell staff arc strike!
            s_arc = math.sin(t * math.pi)
            ph.set_hips_offset(dy_f=0.18 * s_arc, dz_u=-0.052 - 0.05 * s_arc)
            ph.torso("Hips", lean_fwd=0.14 * s_arc, turn_left=-0.52 * math.sin(t * math.pi * 1.4 - 0.4))
            ph.torso("Chest", lean_fwd=0.12 * s_arc, turn_left=0.68 * math.sin(t * math.pi * 1.5 - 0.6))
            ph.limb("UpperArm_R", swing_fwd=0.58 + 1.15 * math.sin(t * math.pi * 1.1), abduct_out=-0.16 + 0.55 * math.cos(t * math.pi))
            ph.limb("ForeArm_R", swing_fwd=0.98 - 0.58 * s_arc)
            ph.limb("UpperArm_L", swing_fwd=0.48 + 0.62 * s_arc, abduct_out=0.22 * s_arc)
            ph.limb("ForeArm_L", swing_fwd=0.64 + 0.20 * s_arc)
            ph.limb("Thigh_L", swing_fwd=0.30 + 0.28 * s_arc, abduct_out=0.12)
            ph.limb("Shin_L", swing_fwd=-0.34 - 0.20 * s_arc)
            ph.limb("Thigh_R", swing_fwd=-0.22 - 0.18 * s_arc, abduct_out=0.12)
            ph.limb("Shin_R", swing_fwd=-0.22)
        else:  # ombrier: vicious hooking crescent-sickle rip!
            if t < 0.30:
                u = t / 0.30
                ph.set_hips_offset(dy_f=-0.06 * u, dz_u=-0.105 - 0.08 * u)
                ph.torso("Hips", lean_fwd=0.22, turn_left=-0.55 * u)
                ph.torso("Chest", lean_fwd=0.24, turn_left=-0.32 * u)
                ph.limb("UpperArm_R", swing_fwd=0.44 + 0.90 * u, abduct_out=0.48 * u, twist_in=-0.5 * u)
                ph.limb("ForeArm_R", swing_fwd=0.92 - 0.20 * u)
                ph.limb("UpperArm_L", swing_fwd=0.62 + 0.25 * u, abduct_out=-0.10)
            elif t < 0.58:
                u = (t - 0.30) / 0.28
                ph.set_hips_offset(dy_f=-0.06 + 0.34 * u, dz_u=-0.185 + 0.04 * u)
                ph.torso("Hips", lean_fwd=0.30, turn_left=-0.55 + 1.25 * u)
                ph.torso("Chest", lean_fwd=0.30, turn_left=-0.32 + 0.92 * u)
                ph.limb("UpperArm_R", swing_fwd=1.34 - 0.65 * u, abduct_out=0.48 - 1.12 * u, twist_in=-0.5 + 1.45 * u)
                ph.limb("ForeArm_R", swing_fwd=0.72 + 0.62 * u)
                ph.limb("UpperArm_L", swing_fwd=0.87 - 1.05 * u, abduct_out=0.25 * u)
            else:
                u = (t - 0.58) / 0.42
                ph.set_hips_offset(dy_f=0.28 * (1.0 - u), dz_u=-0.145 * (1.0 - u) - 0.105 * u)
                ph.torso("Hips", lean_fwd=0.30 * (1.0 - u) + 0.18 * u, turn_left=0.70 * (1.0 - u) - 0.30 * u)
                ph.torso("Chest", lean_fwd=0.30 * (1.0 - u) + 0.14 * u, turn_left=0.60 * (1.0 - u) + 0.14 * u)
                ph.limb("UpperArm_R", swing_fwd=0.69 * (1.0 - u) + 0.44 * u, abduct_out=-0.64 * (1.0 - u) + 0.04 * u)
                ph.limb("ForeArm_R", swing_fwd=1.34 * (1.0 - u) + 0.92 * u)
            ph.limb("Thigh_L", swing_fwd=0.44 + 0.30 * math.sin(t * math.pi), abduct_out=0.16)
            ph.limb("Shin_L", swing_fwd=-0.52 - 0.24 * math.sin(t * math.pi))
            ph.limb("Thigh_R", swing_fwd=-0.30 - 0.25 * math.sin(t * math.pi), abduct_out=0.16)
            ph.limb("Shin_R", swing_fwd=-0.34)
        ph.limb("CloakTop", swing_fwd=-0.30 - 0.45 * math.sin(t * math.pi))
        ph.limb("CloakMid", swing_fwd=-0.34 - 0.48 * math.sin(t * math.pi))
        ph.limb("CloakHem", swing_fwd=-0.36 - 0.50 * math.sin(t * math.pi))

    _create_action_nla(arm_obj, "Attack", joints, pose_attack, _sample_frames(27, 21))

    # 6. SkillCast (1.10s = 33 fr, 21 keyframes — class-unique signature!)
    def pose_skill(ph, t):
        if kind == "garde":
            # Seismic earth-shattering two-hand slam!
            rise = math.sin(min(1.0, t / 0.45) * math.pi * 0.5) if t < 0.45 else max(0.0, 1.0 - (t - 0.45) / 0.25)
            slam = 0.0 if t < 0.45 else (min(1.0, (t - 0.45) / 0.22) if t < 0.67 else max(0.0, 1.0 - (t - 0.67) / 0.33))
            ph.set_hips_offset(dy_f=0.22 * slam, dz_u=-0.08 + 0.08 * rise - 0.24 * slam)
            ph.torso("Hips", lean_fwd=-0.12 * rise + 0.44 * slam)
            ph.torso("Spine", lean_fwd=-0.16 * rise + 0.30 * slam)
            ph.torso("Chest", lean_fwd=-0.20 * rise + 0.32 * slam)
            ph.limb("UpperArm_R", swing_fwd=0.4 + 2.15 * rise - 0.1 * slam, abduct_out=0.14 * rise - 0.22 * slam)
            ph.limb("ForeArm_R", swing_fwd=0.75 - 0.40 * rise - 0.30 * slam)
            ph.limb("UpperArm_L", swing_fwd=0.4 + 2.05 * rise, abduct_out=0.12 * rise - 0.20 * slam)
            ph.limb("ForeArm_L", swing_fwd=0.70 - 0.35 * rise - 0.25 * slam)
            ph.limb("Thigh_L", swing_fwd=0.34 + 0.48 * slam, abduct_out=0.20)
            ph.limb("Shin_L", swing_fwd=-0.38 - 0.62 * slam)
            ph.limb("Thigh_R", swing_fwd=-0.26 - 0.36 * slam, abduct_out=0.20)
            ph.limb("Shin_R", swing_fwd=-0.26 - 0.28 * slam)
        elif kind == "passeur":
            # Lunging tempest saber thrust!
            coil = math.sin(min(1.0, t / 0.38) * math.pi * 0.5) if t < 0.38 else max(0.0, 1.0 - (t - 0.38) / 0.16)
            lunge = 0.0 if t < 0.38 else (min(1.0, (t - 0.38) / 0.20) if t < 0.58 else max(0.0, 1.0 - (t - 0.58) / 0.42))
            ph.set_hips_offset(dy_f=-0.10 * coil + 0.36 * lunge, dz_u=-0.08 - 0.16 * lunge)
            ph.torso("Hips", lean_fwd=0.30 * lunge, turn_left=-0.52 * coil + 0.48 * lunge)
            ph.torso("Chest", lean_fwd=0.26 * lunge, turn_left=-0.28 * coil + 0.38 * lunge)
            ph.limb("UpperArm_R", swing_fwd=0.55 - 0.45 * coil + 1.15 * lunge, abduct_out=-0.18)
            ph.limb("ForeArm_R", swing_fwd=0.75 + 0.50 * coil - 0.68 * lunge)
            ph.limb("UpperArm_L", swing_fwd=0.30 - 0.55 * lunge, abduct_out=0.32 * lunge)
            ph.limb("Thigh_L", swing_fwd=0.38 + 0.58 * lunge, abduct_out=0.14)
            ph.limb("Shin_L", swing_fwd=-0.42 - 0.62 * lunge)
            ph.limb("Thigh_R", swing_fwd=-0.28 - 0.54 * lunge, abduct_out=0.14)
            ph.limb("Shin_R", swing_fwd=-0.24 + 0.14 * lunge)
        elif kind == "barde":
            # Skyward resonant chord flourish!
            p = math.sin(t * math.pi) ** 0.78
            sw = math.sin(t * 2.0 * math.pi)
            ph.set_hips_offset(dz_u=-0.04 + 0.06 * p)
            ph.torso("Hips", lean_fwd=-0.08 * p, turn_left=0.28 * sw)
            ph.torso("Chest", lean_fwd=-0.18 * p, turn_left=-0.20 * sw)
            ph.torso("Head", lean_fwd=-0.24 * p)
            ph.limb("UpperArm_R", swing_fwd=0.58 + 1.75 * p, abduct_out=0.32 * p)
            ph.limb("ForeArm_R", swing_fwd=0.98 - 0.72 * p)
            ph.limb("UpperArm_L", swing_fwd=0.48 + 1.32 * p, abduct_out=0.36 * p)
            ph.limb("ForeArm_L", swing_fwd=0.64 - 0.35 * p)
            ph.limb("Thigh_L", swing_fwd=0.20, abduct_out=0.12)
            ph.limb("Shin_L", swing_fwd=-0.22)
            ph.limb("Thigh_R", swing_fwd=-0.16, abduct_out=0.12)
            ph.limb("Shin_R", swing_fwd=-0.18)
        else:  # ombrier: crooked ritual earth-conjuration!
            p = math.sin(t * math.pi) ** 0.72
            ph.set_hips_offset(dz_u=-0.10 - 0.18 * p)
            ph.torso("Hips", lean_fwd=0.24 + 0.22 * p, turn_left=0.18 * math.sin(t * 2.0 * math.pi))
            ph.torso("Chest", lean_fwd=0.22 + 0.18 * p)
            ph.limb("UpperArm_L", swing_fwd=0.62 + 1.05 * p, abduct_out=0.25 * p)
            ph.limb("ForeArm_L", swing_fwd=0.78 - 0.60 * p)
            ph.limb("UpperArm_R", swing_fwd=0.44 + 0.90 * p, abduct_out=0.30 * p)
            ph.limb("ForeArm_R", swing_fwd=0.90 - 0.55 * p)
            ph.limb("Thigh_L", swing_fwd=0.46 + 0.32 * p, abduct_out=0.22)
            ph.limb("Shin_L", swing_fwd=-0.54 - 0.42 * p)
            ph.limb("Thigh_R", swing_fwd=-0.30 - 0.20 * p, abduct_out=0.22)
            ph.limb("Shin_R", swing_fwd=-0.36 - 0.25 * p)
        ph.limb("CloakTop", swing_fwd=-0.32 - 0.52 * math.sin(t * math.pi))
        ph.limb("CloakMid", swing_fwd=-0.36 - 0.54 * math.sin(t * math.pi))
        ph.limb("CloakHem", swing_fwd=-0.36 - 0.54 * math.sin(t * math.pi))

    _create_action_nla(arm_obj, "SkillCast", joints, pose_skill, _sample_frames(33, 21))

    # 7. Parry (0.55s = 17 fr, 17 keyframes)
    def pose_parry(ph, t):
        p = math.sin(t * math.pi) ** 0.72
        ph.set_hips_offset(dy_f=-0.04 * p, dz_u=CFG["bidle_z"] - 0.055 * p)
        turn = 0.52 if kind == "passeur" else 0.34 if kind == "garde" else 0.42
        ph.torso("Hips", lean_fwd=0.10 + 0.09 * p, turn_left=-0.26 + turn * p)
        ph.torso("Chest", lean_fwd=0.06 + 0.10 * p, turn_left=0.14 + (turn * 0.75) * p)
        ph.torso("Head", lean_fwd=0.06 * p, turn_left=-0.22 * p)
        if kind == "ombrier":
            # Briar-forearm cross ward!
            ph.limb("UpperArm_L", swing_fwd=0.78 + 0.55 * p, abduct_out=-0.42 * p, twist_in=0.55 * p)
            ph.limb("ForeArm_L", swing_fwd=1.05 + 0.40 * p)
            ph.limb("UpperArm_R", swing_fwd=0.38 + 0.35 * p, abduct_out=-0.22)
            ph.limb("ForeArm_R", swing_fwd=0.88 + 0.25 * p)
        else:
            ph.limb("UpperArm_R", swing_fwd=0.52 + 0.80 * p, abduct_out=-0.14 - 0.42 * p, twist_in=0.25 + 0.78 * p)
            ph.limb("ForeArm_R", swing_fwd=0.88 + 0.48 * p)
            ph.limb("UpperArm_L", swing_fwd=0.44 + 0.68 * p, abduct_out=-0.22 - 0.24 * p)
            ph.limb("ForeArm_L", swing_fwd=0.72 + 0.56 * p)
        ph.limb("Thigh_L", swing_fwd=0.46 + 0.12 * p, abduct_out=CFG["bidle_w"])
        ph.limb("Shin_L", swing_fwd=-0.52 - 0.14 * p)
        ph.limb("Thigh_R", swing_fwd=-0.34, abduct_out=CFG["bidle_w"])
        ph.limb("Shin_R", swing_fwd=-0.32)
        ph.limb("CloakTop", swing_fwd=-0.22 - 0.28 * p)
        ph.limb("CloakMid", swing_fwd=-0.22 - 0.34 * p)
        ph.limb("CloakHem", swing_fwd=-0.22 - 0.36 * p)

    _create_action_nla(arm_obj, "Parry", joints, pose_parry, _sample_frames(17, 17))

    # 8. Dodge (0.55s = 17 fr, 17 keyframes — class-unique evasion!)
    def pose_dodge(ph, t):
        p = math.sin(t * math.pi)
        dx = -0.18 if kind == "passeur" else -0.12 if kind == "garde" else -0.15
        dz = -0.26 if kind == "ombrier" else -0.18 if kind == "garde" else -0.21
        spin = 0.72 * math.sin(t * math.pi * 2.0) if kind == "barde" else 0.28 * p
        ph.set_hips_offset(dx_r=dx * p, dz_u=CFG["bidle_z"] + dz * p)
        ph.torso("Hips", lean_fwd=0.14 + 0.28 * p, lean_right=-0.22 * p, turn_left=spin * 0.5)
        ph.torso("Spine", lean_fwd=0.12 + 0.16 * p)
        ph.torso("Chest", lean_fwd=0.10 + 0.16 * p, turn_left=spin)
        ph.torso("Head", lean_fwd=-0.18 * p)
        ph.limb("UpperArm_R", swing_fwd=0.15 - 0.38 * p, abduct_out=-0.32)
        ph.limb("ForeArm_R", swing_fwd=0.95)
        ph.limb("UpperArm_L", swing_fwd=0.25 + 0.38 * p, abduct_out=-0.36)
        ph.limb("ForeArm_L", swing_fwd=1.05)
        ph.limb("Thigh_L", swing_fwd=0.55 + 0.48 * p, abduct_out=0.22)
        ph.limb("Shin_L", swing_fwd=-0.65 - 0.58 * p)
        ph.limb("Thigh_R", swing_fwd=-0.35 - 0.26 * p, abduct_out=0.22)
        ph.limb("Shin_R", swing_fwd=-0.40 - 0.36 * p)
        ph.limb("CloakTop", swing_fwd=-0.35 - 0.55 * p)
        ph.limb("CloakMid", swing_fwd=-0.40 - 0.55 * p)
        ph.limb("CloakHem", swing_fwd=-0.42 - 0.55 * p)

    _create_action_nla(arm_obj, "Dodge", joints, pose_dodge, _sample_frames(17, 17))

    # 9. Hurt (0.50s = 15 fr, 16 keyframes)
    def pose_hurt(ph, t):
        p = math.sin(min(1.0, t / 0.35) * math.pi * 0.5) if t < 0.35 else max(0.0, 1.0 - (t - 0.35) / 0.65)
        ph.set_hips_offset(dy_f=-0.12 * p, dz_u=CFG["bidle_z"] - 0.055 * p)
        ph.torso("Hips", lean_fwd=-0.14 * p, turn_left=-0.26 * p)
        ph.torso("Spine", lean_fwd=-0.18 * p)
        ph.torso("Chest", lean_fwd=-0.24 * p, turn_left=-0.22 * p)
        ph.torso("Head", lean_fwd=-0.28 * p, lean_right=0.14 * p)
        ph.limb("UpperArm_R", swing_fwd=0.35 - 0.48 * p, abduct_out=0.34 * p)
        ph.limb("ForeArm_R", swing_fwd=0.55)
        ph.limb("UpperArm_L", swing_fwd=0.35 - 0.42 * p, abduct_out=0.36 * p)
        ph.limb("ForeArm_L", swing_fwd=0.45)
        ph.limb("Thigh_L", swing_fwd=0.36, abduct_out=0.15)
        ph.limb("Shin_L", swing_fwd=-0.48)
        ph.limb("Thigh_R", swing_fwd=-0.32, abduct_out=0.15)
        ph.limb("Shin_R", swing_fwd=-0.36)
        ph.limb("CloakTop", swing_fwd=-0.15 + 0.12 * p)
        ph.limb("CloakMid", swing_fwd=-0.12 + 0.10 * p)

    _create_action_nla(arm_obj, "Hurt", joints, pose_hurt, _sample_frames(15, 16))

    # 10. Ritual (2.0s = 60 fr, 17 keyframes — faithful to ritual-menhir.jpeg!)
    def pose_ritual(ph, t):
        pulse = math.sin(t * 2.0 * math.pi)
        ph.set_hips_offset(dy_f=0.04, dz_u=CFG["stance_z"] - 0.02 + 0.008 * pulse)
        ph.torso("Hips", lean_fwd=0.07, turn_left=-0.12)
        ph.torso("Spine", lean_fwd=0.06 + 0.02 * pulse)
        ph.torso("Chest", lean_fwd=0.05 + 0.02 * pulse, turn_left=-0.10)
        ph.torso("Head", lean_fwd=-0.04, turn_left=0.12)
        ph.limb("Shoulder_L", abduct_out=0.08)
        ph.limb("UpperArm_L", swing_fwd=1.38 + 0.05 * pulse, abduct_out=-0.18)
        ph.limb("ForeArm_L", swing_fwd=0.16 + 0.04 * pulse)
        ph.limb("Hand_L", swing_fwd=0.55)
        ph.limb("UpperArm_R", swing_fwd=-0.05, abduct_out=-0.42)
        ph.limb("ForeArm_R", swing_fwd=0.30)
        ph.limb("Thigh_L", swing_fwd=0.22, abduct_out=0.06)
        ph.limb("Shin_L", swing_fwd=-0.26)
        ph.limb("Thigh_R", swing_fwd=-0.16, abduct_out=0.06)
        ph.limb("Shin_R", swing_fwd=-0.14)
        ph.limb("CloakTop", swing_fwd=-0.26 - 0.06 * pulse)
        ph.limb("CloakMid", swing_fwd=-0.30 - 0.09 * pulse)
        ph.limb("CloakHem", swing_fwd=-0.32 - 0.12 * pulse)

    _create_action_nla(arm_obj, "Ritual", joints, pose_ritual, _sample_frames(60, 17))

    # 11. Row (1.6s = 48 fr, 17 keyframes — seated boat thwart double-oar pull!)
    def pose_row(ph, t):
        a = t * 2.0 * math.pi
        pull = math.cos(a)
        dip = math.sin(a)
        ph.set_hips_offset(dy_f=0.04 * pull, dz_u=-0.415)
        ph.torso("Hips", lean_fwd=0.12 * pull)
        ph.torso("Spine", lean_fwd=0.18 * pull)
        ph.torso("Spine1", lean_fwd=0.14 * pull)
        ph.torso("Chest", lean_fwd=0.10 * pull)
        ph.torso("Head", lean_fwd=-0.18 * pull)
        ph.limb("Thigh_L", swing_fwd=1.48, abduct_out=0.14)
        ph.limb("Shin_L", swing_fwd=-1.36)
        ph.limb("Foot_L", swing_fwd=-0.08)
        ph.limb("Thigh_R", swing_fwd=1.48, abduct_out=0.14)
        ph.limb("Shin_R", swing_fwd=-1.36)
        ph.limb("Foot_R", swing_fwd=-0.08)
        arm_fwd = 0.62 + 0.52 * pull + 0.10 * dip
        elb_flex = 0.68 - 0.42 * pull
        ph.limb("UpperArm_L", swing_fwd=arm_fwd, abduct_out=-0.16)
        ph.limb("ForeArm_L", swing_fwd=elb_flex)
        ph.limb("UpperArm_R", swing_fwd=arm_fwd, abduct_out=-0.16)
        ph.limb("ForeArm_R", swing_fwd=elb_flex)
        ph.limb("CloakTop", swing_fwd=-0.22 - 0.12 * max(0.0, pull))
        ph.limb("CloakMid", swing_fwd=-0.24)
        ph.limb("CloakHem", swing_fwd=-0.24)

    _create_action_nla(arm_obj, "Row", joints, pose_row, _sample_frames(48, 17))


def build_yann_animations(arm_obj, joints):
    """Builds all 4 mood- & dialogue-reactive Bezier animation clips for npc_yann.glb (17-25 keyframes!)."""
    def pose_wary(ph, t):
        a = t * 2.0 * math.pi
        br = math.sin(a)
        ph.set_hips_offset(dz_u=-0.014 + 0.004 * br)
        ph.torso("Hips", lean_fwd=-0.02, turn_left=0.08)
        ph.torso("Spine", lean_fwd=0.02 + 0.015 * br)
        ph.torso("Chest", lean_fwd=0.03 + 0.020 * br, turn_left=-0.04)
        ph.torso("Head", lean_fwd=0.05, turn_left=0.10 * math.sin(a))
        ph.limb("UpperArm_L", swing_fwd=0.22, abduct_out=-0.42, twist_in=0.20)
        ph.limb("ForeArm_L", swing_fwd=0.72 + 0.05 * br)
        ph.limb("UpperArm_R", swing_fwd=0.14, abduct_out=-0.44, twist_in=0.15)
        ph.limb("ForeArm_R", swing_fwd=0.45 + 0.04 * br)
        ph.limb("Thigh_L", swing_fwd=0.04, abduct_out=0.04)
        ph.limb("Shin_L", swing_fwd=-0.08)
        ph.limb("Thigh_R", swing_fwd=-0.04, abduct_out=0.04)
        ph.limb("Shin_R", swing_fwd=-0.06)

    _create_action_nla(arm_obj, "IdleWary", joints, pose_wary, _sample_frames(78, 17))

    def pose_trusting(ph, t):
        a = t * 2.0 * math.pi
        br, gest = math.sin(a), math.sin(a + 0.7)
        ph.set_hips_offset(dy_f=0.02, dz_u=-0.018 + 0.005 * br)
        ph.torso("Hips", lean_fwd=0.06)
        ph.torso("Spine", lean_fwd=0.07 + 0.02 * br)
        ph.torso("Chest", lean_fwd=0.06 + 0.02 * br, turn_left=0.04 * gest)
        ph.torso("Head", lean_fwd=0.04 + 0.04 * br, turn_left=-0.06 * gest)
        ph.limb("UpperArm_L", swing_fwd=0.42 + 0.06 * br, abduct_out=-0.32)
        ph.limb("ForeArm_L", swing_fwd=0.68 + 0.08 * gest)
        ph.limb("UpperArm_R", swing_fwd=0.50 + 0.08 * gest, abduct_out=-0.30)
        ph.limb("ForeArm_R", swing_fwd=0.72 - 0.06 * br)
        ph.limb("Thigh_L", swing_fwd=0.06, abduct_out=0.05)
        ph.limb("Shin_L", swing_fwd=-0.10)
        ph.limb("Thigh_R", swing_fwd=-0.02, abduct_out=0.05)
        ph.limb("Shin_R", swing_fwd=-0.08)

    _create_action_nla(arm_obj, "IdleTrusting", joints, pose_trusting, _sample_frames(78, 17))

    def pose_hostile(ph, t):
        a = t * 2.0 * math.pi
        br = math.sin(a)
        ph.set_hips_offset(dy_f=0.04, dz_u=-0.045 + 0.008 * br)
        ph.torso("Hips", lean_fwd=0.10, turn_left=-0.10)
        ph.torso("Spine", lean_fwd=0.08 + 0.03 * br)
        ph.torso("Chest", lean_fwd=0.08 + 0.035 * br, turn_left=0.10)
        ph.torso("Head", lean_fwd=0.14, turn_left=-0.02)
        ph.limb("Shoulder_L", abduct_out=0.08)
        ph.limb("UpperArm_L", swing_fwd=0.16, abduct_out=-0.26)
        ph.limb("ForeArm_L", swing_fwd=0.58 + 0.06 * br)
        ph.limb("Shoulder_R", abduct_out=0.08)
        ph.limb("UpperArm_R", swing_fwd=0.22, abduct_out=-0.24)
        ph.limb("ForeArm_R", swing_fwd=0.64 + 0.06 * br)
        ph.limb("Thigh_L", swing_fwd=0.18, abduct_out=0.10)
        ph.limb("Shin_L", swing_fwd=-0.22)
        ph.limb("Thigh_R", swing_fwd=-0.14, abduct_out=0.10)
        ph.limb("Shin_R", swing_fwd=-0.16)

    _create_action_nla(arm_obj, "IdleHostile", joints, pose_hostile, _sample_frames(60, 17))

    # 4. TalkGesture (3.2s = 96 fr, 25 keyframes — expressive map-pointing storytelling matching yann-tavern.jpeg!)
    def pose_talk(ph, t):
        a = t * 2.0 * math.pi
        nod = math.sin(a * 2.0)
        point = max(0.0, math.sin(a)) ** 0.8
        sweep = math.sin(a - 0.8)
        ph.set_hips_offset(dx_r=0.014 * sweep, dy_f=0.035 + 0.015 * point, dz_u=-0.020 + 0.006 * nod)
        ph.torso("Hips", lean_fwd=0.08 + 0.03 * point, turn_left=0.08 * sweep)
        ph.torso("Spine", lean_fwd=0.09 + 0.04 * point)
        ph.torso("Chest", lean_fwd=0.07 + 0.04 * point, turn_left=-0.12 * sweep)
        ph.torso("Head", lean_fwd=-0.02 + 0.07 * nod, turn_left=0.10 * sweep, lean_right=0.05 * math.cos(a))
        # Right hand reaches & points decisively onto the nautical chart barrel!
        ph.limb("UpperArm_R", swing_fwd=0.52 + 0.54 * point, abduct_out=-0.24 - 0.14 * sweep, twist_in=0.18)
        ph.limb("ForeArm_R", swing_fwd=0.72 - 0.34 * point)
        ph.limb("Hand_R", swing_fwd=0.18 * point)
        # Left hand rests steadying / opens in storytelling emphasis
        ph.limb("UpperArm_L", swing_fwd=0.36 + 0.24 * max(0.0, -sweep), abduct_out=-0.30)
        ph.limb("ForeArm_L", swing_fwd=0.66 + 0.22 * math.sin(a + 1.2))
        ph.limb("Thigh_L", swing_fwd=0.07, abduct_out=0.05)
        ph.limb("Shin_L", swing_fwd=-0.12)
        ph.limb("Thigh_R", swing_fwd=-0.03, abduct_out=0.05)
        ph.limb("Shin_R", swing_fwd=-0.08)

    _create_action_nla(arm_obj, "TalkGesture", joints, pose_talk, _sample_frames(96, 25))


# =============================================================================
# 5. SCENE BUILD, GLB EXPORT, VERIFICATION & 4-VIEW CYCLES PREVIEW RENDERER
# =============================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 96


def build_character_scene(char_name, tex_map):
    clear_scene()
    spec = ARCHETYPES[char_name]
    kind = spec["kind"]
    mats = build_material_palette(tex_map)
    joints = compute_skeleton_joints(spec)
    arm_obj = build_armature(char_name, joints)

    # [0:tunic, 1:trousers, 2:boots, 3:bracers, 4:hands/gloves, 5:skin, 6:shadow, 7:face, 8:undercut]
    if kind == "garde":
        body_mats = [mats["garde_sleeve"], mats["trousers_slate"], mats["boots_leather"], mats["oiled_brigandine"], mats["dark_leather"], mats["grizzled_skin"], mats["hood_void"], mats["face_garde"], mats["garde_undercut"]]
    elif kind == "passeur":
        body_mats = [mats["wet_oilskin"], mats["trousers_slate"], mats["boots_leather"], mats["dark_leather"], mats["dark_leather"], mats["grizzled_skin"], mats["hood_void"], mats["face_passeur"], mats["hair_dark"]]
    elif kind == "barde":
        body_mats = [mats["skald_plum_plain"], mats["trousers_slate"], mats["boots_leather"], mats["dark_leather"], mats["dark_leather"], mats["grizzled_skin"], mats["hood_void"], mats["face_barde"], mats["hair_dark"]]
    elif kind == "ombrier":
        body_mats = [mats["marsh_peat_hood"], mats["marsh_peat_hood"], mats["boots_leather"], mats["marsh_peat_hood"], mats["dark_leather"], mats["hood_void"], mats["hood_void"], mats["hood_void"], mats["hood_void"]]
    else:
        body_mats = [mats["linen_shirt"], mats["trousers_slate"], mats["boots_leather"], mats["yann_whipstitch_coat"], mats["grizzled_skin"], mats["grizzled_skin"], mats["hood_void"], mats["face_yann"], mats["hair_silver"]]

    body_obj = build_continuous_humanoid_body(spec, joints, mats, body_mats)
    if kind == "yann":
        s = joints["s"]
        ua_x = abs(joints["ua_R"].x) * 0.88
        for poly in body_obj.data.polygons:
            if poly.material_index == 0 and abs(poly.center.x) > ua_x and poly.center.z > 1.05 * s:
                poly.material_index = 3  # yann_whipstitch_coat sleeve!
    bind_and_weight_mesh(body_obj, arm_obj, joints, domain="BODY")
    attach_fingers_and_ears(arm_obj, spec, joints, body_mats)

    if kind == "garde":
        equip_garde_menhir(spec, joints, mats, arm_obj)
    elif kind == "passeur":
        equip_passeur_ecume(spec, joints, mats, arm_obj)
    elif kind == "barde":
        equip_barde_tisseur(spec, joints, mats, arm_obj)
    elif kind == "ombrier":
        equip_ombrier_yeun(spec, joints, mats, arm_obj)
    else:
        equip_npc_yann(spec, joints, mats, arm_obj)

    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        total_tris += sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)
        if any(m.type == "ARMATURE" for m in obj.modifiers):
            unskinned = sum(1 for v in mesh.vertices if len(v.groups) == 0)
            if unskinned > 0:
                raise RuntimeError(f"[{char_name}] {obj.name} has {unskinned} unskinned vertices!")

    if kind == "yann":
        build_yann_animations(arm_obj, joints)
    else:
        build_hero_animations(arm_obj, spec, joints)

    PoseHelper(arm_obj, joints).reset()
    bpy.context.view_layer.update()
    return arm_obj, joints, total_tris


def export_character_glb(char_name, img_format=DEFAULT_EXPORT_FORMAT):
    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, f"{char_name}.glb")
    kwargs = dict(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format=img_format,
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
    if img_format == "WEBP":
        kwargs["export_image_quality"] = EXPORT_IMAGE_QUALITY
        kwargs["export_image_add_webp"] = False
        kwargs["export_image_webp_fallback"] = False
    else:
        kwargs["export_jpeg_quality"] = EXPORT_IMAGE_QUALITY

    try:
        bpy.ops.export_scene.gltf(**kwargs)
    except TypeError as exc:
        print(f"[WARN] Export kwarg fallback ({exc}); retrying minimal WEBP/JPEG flags")
        kwargs.pop("export_image_quality", None)
        kwargs.pop("export_image_add_webp", None)
        kwargs.pop("export_image_webp_fallback", None)
        bpy.ops.export_scene.gltf(**kwargs)
    return out_path


def verify_glb(glb_path, char_name):
    size_mb = os.path.getsize(glb_path) / (1024.0 * 1024.0)
    with open(glb_path, "rb") as f:
        magic, version, _total_len = struct.unpack("<4sII", f.read(12))
        assert magic == b"glTF" and version == 2, f"Invalid GLB header for {glb_path}"
        jlen, _jtype = struct.unpack("<II", f.read(8))
        g = json.loads(f.read(jlen).decode("utf-8"))

    node_names = {n.get("name", "") for n in g.get("nodes", [])}
    anim_names = [a.get("name", "") for a in g.get("animations", [])]
    skins = g.get("skins", [])
    meshes = g.get("meshes", [])
    images = g.get("images", [])
    img_mimes = sorted({im.get("mimeType", "?") for im in images})
    exts_used = g.get("extensionsUsed", [])

    missing_bones = [b for b in DEFORM_BONES + SOCKET_BONES if b not in node_names]
    expected_clips = YANN_CLIPS if char_name == "npc_yann" else HERO_CLIPS
    missing_clips = [c for c in expected_clips if c not in anim_names]

    has_color0 = False
    min_y, max_y, min_z, max_z = 999.0, -999.0, 999.0, -999.0
    for m in meshes:
        for prim in m.get("primitives", []):
            attrs = prim.get("attributes", {})
            if "COLOR_0" in attrs:
                has_color0 = True
            pos_acc_idx = attrs.get("POSITION")
            if pos_acc_idx is not None:
                acc = g["accessors"][pos_acc_idx]
                if "min" in acc and "max" in acc:
                    min_y = min(min_y, acc["min"][1])
                    max_y = max(max_y, acc["max"][1])
                    min_z = min(min_z, acc["min"][2])
                    max_z = max(max_z, acc["max"][2])

    ok = (len(skins) >= 1) and (not missing_bones) and (not missing_clips) and has_color0 and (abs(min_y) < 0.03)
    report = {
        "file": os.path.basename(glb_path),
        "size_mb": round(size_mb, 2),
        "skins": len(skins),
        "meshes": len(meshes),
        "images": len(images),
        "img_mimes": img_mimes,
        "exts_used": exts_used,
        "has_color0": has_color0,
        "missing_bones": missing_bones,
        "clips": anim_names,
        "missing_clips": missing_clips,
        "bbox_y": [round(min_y, 3), round(max_y, 3)],
        "bbox_z": [round(min_z, 3), round(max_z, 3)],
        "has_weapon_mesh": "WeaponMesh" in node_names,
        "has_back_weapon_mesh": "BackWeaponMesh" in node_names,
        "lantern_nodes": sorted([n for n in node_names if "lantern" in n.lower()]),
        "ok": ok,
    }
    print(f"[VERIFY] {char_name}: {json.dumps(report)}")
    if not ok:
        raise RuntimeError(f"GLB verification failed for {char_name}: {report}")
    return report


def render_turnaround_preview(char_name, arm_obj, joints):
    """Renders 4 Cycles CPU studio shots: front, back, front-3/4, and tight face close-up!"""
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.render.image_settings.file_format = "PNG"

    if arm_obj.animation_data and arm_obj.animation_data.nla_tracks:
        for idx, tr in enumerate(arm_obj.animation_data.nla_tracks):
            tr.mute = (idx != 0)
        scene.frame_set(1)
        bpy.context.view_layer.update()

    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.16, 0.19, 0.22, 1.0)
        bg.inputs["Strength"].default_value = 0.90

    fwd = joints["fwd"]
    rgt = joints["rgt"]
    s = joints["s"]

    def add_light(name, loc, energy, color, size=1.4, tgt=(0, 0, 1.05)):
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.size = size
        lobj = bpy.data.objects.new(name, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        direction = Vector(tgt) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return lobj

    add_light("KeyLight", (2.0 * rgt, 2.7 * fwd, 2.6), 240.0, (0.90, 0.92, 0.96), 1.6)
    add_light("FillLight", (-2.2 * rgt, 2.0 * fwd, 1.8), 115.0, (0.96, 0.87, 0.74), 2.0)
    add_light("RimLight", (-1.3 * rgt, -2.5 * fwd, 2.5), 185.0, (0.76, 0.88, 1.0), 1.4)
    add_light("FaceFill", (0.90 * rgt, 1.65 * fwd, 2.08 * s), 30.0, (0.98, 0.94, 0.88), 1.6, tgt=(0, 0, 1.72 * s))

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    views = [
        ("front", 480, 640, 44.0, Vector((0.0, 3.25 * fwd, 1.12 * s)), Vector((0.0, 0.0, 0.98 * s))),
        ("back",  480, 640, 44.0, Vector((0.0, -3.25 * fwd, 1.15 * s)), Vector((0.0, 0.0, 1.00 * s))),
        ("q34",   480, 640, 44.0, Vector((1.55 * rgt, 2.95 * fwd, 1.24 * s)), Vector((0.0, 0.0, 0.99 * s))),
        ("face",  512, 512, 85.0, Vector((0.0, 1.04 * fwd, 1.73 * s)), Vector((0.0, 0.02 * fwd, 1.72 * s))),
    ]
    paths = {}
    for vtag, rx, ry, lens, cloc, target in views:
        scene.render.resolution_x = rx
        scene.render.resolution_y = ry
        cam_data.lens = lens
        cam_obj.location = cloc
        cam_obj.rotation_euler = (target - cloc).to_track_quat("-Z", "Y").to_euler()
        out_png = os.path.join(PREVIEW_DIR, f"{char_name}_{vtag}.png")
        scene.render.filepath = out_png
        bpy.ops.render.render(write_still=True)
        paths[vtag] = out_png
    return paths


def stitch_contact_sheet(all_paths, out_path=os.path.join(PREVIEW_DIR, "_all_contact.png")):
    if not HAS_PIL or not all_paths:
        return
    cols = len(all_paths)
    w, h = 480, 640
    fh = 480
    sheet = Image.new("RGB", (w * cols, h * 3 + fh), (24, 28, 32))
    for ci, pmap in enumerate(all_paths):
        for ri, key in enumerate(("front", "back", "q34")):
            p = pmap.get(key)
            if p and os.path.exists(p):
                sheet.paste(Image.open(p).resize((w, h)), (ci * w, ri * h))
        pf = pmap.get("face")
        if pf and os.path.exists(pf):
            sheet.paste(Image.open(pf).resize((w, fh)), (ci * w, h * 3))
    sheet.save(out_path, format="PNG")
    print(f"[PREVIEW] Saved 4-view contact sheet -> {out_path}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", type=str, default=None, help="Build only one archetype name")
    parser.add_argument("--render-preview", action="store_true", help="Render Cycles 4-view + face previews")
    parser.add_argument("--format", type=str, default=DEFAULT_EXPORT_FORMAT, choices=["WEBP", "JPEG"])
    args = parser.parse_args(argv)

    tex_map = prepare_optimized_textures()
    print(f"[BLENDER-FOUNDRY-V9] Loaded {len(tex_map)} optimized PBR maps from {TEX_SRC_DIR} -> {TEX_OPT_DIR}")

    targets = [args.only] if args.only else list(ARCHETYPES.keys())
    reports = []
    all_previews = []

    for char_name in targets:
        print(f"\n=== Building {char_name} (V9, {args.format}) ===")
        arm_obj, joints, total_tris = build_character_scene(char_name, tex_map)
        glb_path = export_character_glb(char_name, img_format=args.format)
        rep = verify_glb(glb_path, char_name)
        rep["tris"] = total_tris
        reports.append(rep)
        if args.render_preview:
            all_previews.append(render_turnaround_preview(char_name, arm_obj, joints))

    if args.render_preview and len(all_previews) > 1:
        stitch_contact_sheet(all_previews)

    print("\n=== SUMMARY ===")
    for r in reports:
        print(
            f"  {r['file']:26s} | {r['size_mb']:4.2f} MB | {r['tris']:6d} tris | "
            f"Y={r['bbox_y']} | Z={r['bbox_z']} | mimes={r['img_mimes']} | clips={len(r['clips'])} | ok={r['ok']}"
        )


if __name__ == "__main__":
    main()
