#!/usr/bin/env python3
"""
PENN-AR-BED : LE VOILE D'YS — V7 Studio Character Pipeline (Blender 4.0 bpy)
=============================================================================
Procedural Catmull-Clark SubSurf sculpting, continuous manifold humanoid +
layered medieval garment topology, cavity AO baking, 24-bone unified armature
(+ 3 socket bones), domain-aware smooth skeletal skinning, Bezier NLA
animation library, and glTF 2.0 (.glb) export for all 5 V7 characters:

  1. public/models/hero_garde_menhir.glb   (1.92m, faces -Z in glTF / +Y in Blender)
  2. public/models/hero_passeur_ecume.glb  (1.86m, faces -Z in glTF / +Y in Blender)
  3. public/models/hero_barde_tisseur.glb  (1.84m, faces -Z in glTF / +Y in Blender)
  4. public/models/hero_ombrier_yeun.glb   (1.90m, faces -Z in glTF / +Y in Blender)
  5. public/models/npc_yann.glb            (1.86m, faces +Z in glTF / -Y in Blender)

Usage:
  blender -b --python scripts/blender_build_characters.py -- [--only NAME] [--render-preview]
"""

import os
import sys
import math
import json
import struct
import shutil
import argparse

import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion, Euler

try:
    from PIL import Image, ImageEnhance
    HAS_PIL = True
except ImportError:
    HAS_PIL = False

# =============================================================================
# PATHS & CONFIGURATION
# =============================================================================
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "models")
TEX_SRC_DIR = "/tmp/pab_char_pbr_textures"
TEX_OPT_DIR = "/tmp/pab_char_pbr_opt"
PREVIEW_DIR = "/tmp/pab_blender_previews"

# Texture sizing tuned so each .glb stays crisp (512px) and ~1.4-2.4 MB for fast GitHub Pages loading
ALBEDO_SIZE = 512
NORMAL_SIZE = 512
ORM_SIZE = 384
EMISSIVE_SIZE = 384
JPEG_QUALITY_ALBEDO = 86
JPEG_QUALITY_NORMAL = 88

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
    "IdleWary", "IdleTrusting", "IdleHostile",
]


# =============================================================================
# ARCHETYPE PROPORTIONS & ANATOMICAL BUILD SPECS
# =============================================================================
# Note on Blender -> glTF Y-Up export (verified empirically on Blender 4.0.2):
#   Blender (X, Y, Z) -> glTF (X, Z, -Y)
# Therefore:
#   - Heroes MUST face +Y in Blender (fwd = +1) so they face -Z in glTF/Three.js!
#     Hero's Right = +X, Hero's Left = -X.
#   - Yann MUST face -Y in Blender (fwd = -1) so he faces +Z in glTF/Three.js!
#     Yann's Right = -X (viewer's left when facing camera), Yann's Left = +X.
ARCHETYPES = {
    "hero_garde_menhir": {
        "kind": "garde",
        "height": 1.92,
        "fwd": 1.0,
        "shoulder_w": 1.18,
        "chest_w": 1.16,
        "chest_d": 1.14,
        "waist_w": 1.10,
        "hip_w": 1.08,
        "limb_r": 1.14,
        "head_scale": 1.02,
    },
    "hero_passeur_ecume": {
        "kind": "passeur",
        "height": 1.86,
        "fwd": 1.0,
        "shoulder_w": 1.02,
        "chest_w": 1.00,
        "chest_d": 0.98,
        "waist_w": 0.94,
        "hip_w": 0.98,
        "limb_r": 0.97,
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
        "waist_w": 0.86,
        "hip_w": 0.92,
        "limb_r": 0.87,
        "head_scale": 1.01,
    },
    "npc_yann": {
        "kind": "yann",
        "height": 1.86,
        "fwd": -1.0,
        "shoulder_w": 1.08,
        "chest_w": 1.09,
        "chest_d": 1.10,
        "waist_w": 1.08,
        "hip_w": 1.04,
        "limb_r": 1.04,
        "head_scale": 1.03,
    },
}


# =============================================================================
# TEXTURE OPTIMIZATION & PBR MATERIAL FACTORY
# =============================================================================
def prepare_optimized_textures():
    """Resizes 1024px source PBR PNGs into crisp 512-640px textures for compact GLBs."""
    os.makedirs(TEX_OPT_DIR, exist_ok=True)
    if not os.path.isdir(TEX_SRC_DIR):
        print(f"[WARN] Texture source dir missing: {TEX_SRC_DIR}")
        return {}

    tex_map = {}
    for fname in sorted(os.listdir(TEX_SRC_DIR)):
        if not fname.lower().endswith(".png"):
            continue
        src = os.path.join(TEX_SRC_DIR, fname)
        stem = fname[:-4]

        if stem.endswith("_albedo"):
            dst = os.path.join(TEX_OPT_DIR, stem + ".jpg")
            size, mode, fmt, q = ALBEDO_SIZE, "RGB", "JPEG", JPEG_QUALITY_ALBEDO
        elif stem.endswith("_normal"):
            dst = os.path.join(TEX_OPT_DIR, stem + ".jpg")
            size, mode, fmt, q = NORMAL_SIZE, "RGB", "JPEG", JPEG_QUALITY_NORMAL
        elif stem.endswith("_emissive"):
            dst = os.path.join(TEX_OPT_DIR, stem + ".jpg")
            size, mode, fmt, q = EMISSIVE_SIZE, "RGB", "JPEG", 90
        elif stem.endswith("_roughness") or stem.endswith("_metallic"):
            dst = os.path.join(TEX_OPT_DIR, stem + ".png")
            size, mode, fmt, q = ORM_SIZE, "L", "PNG", 90
        else:
            continue

        if HAS_PIL:
            need_gen = (not os.path.exists(dst)) or (os.path.getmtime(src) > os.path.getmtime(dst))
            if need_gen:
                img = Image.open(src).convert(mode)
                if img.size[0] != size or img.size[1] != size:
                    img = img.resize((size, size), Image.Resampling.LANCZOS)
                if fmt == "JPEG":
                    img.save(dst, format="JPEG", quality=q, optimize=True)
                else:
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

    # UV Mapping chain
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
    color_out = None

    if albedo_img is not None:
        tex_albedo = nodes.new("ShaderNodeTexImage")
        tex_albedo.image = albedo_img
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
    """Builds the cohesive dark-fantasy Breton Franco-Belgian PBR material library."""
    # Check available skin/hair texture stems produced by @char-sculptor
    skin_prefix = "grizzled_skin_beard" if "grizzled_skin_beard_albedo" in tex_map else None
    hair_dark_prefix = None
    for cand in ("hair_braid", "hair_braid_chestnut", "chestnut_hair", "grizzled_skin_beard"):
        if f"{cand}_albedo" in tex_map:
            hair_dark_prefix = cand
            break
    hair_silver_prefix = None
    for cand in ("yann_silver_beard", "silver_beard", "hair_braid_silver", "hair_braid", "wolf_pelt"):
        if f"{cand}_albedo" in tex_map:
            hair_silver_prefix = cand
            break
    yann_coat_prefix = "yann_oilskin" if "yann_oilskin_albedo" in tex_map else "wet_oilskin"

    mats = {
        "forged_iron": make_pbr_material(
            "Mat_ForgedIron", tex_map, "forged_iron",
            fallback_color=(0.24, 0.27, 0.30, 1.0), metallic_val=0.84, roughness_val=0.42,
            normal_strength=1.0, uv_scale=(2.0, 2.0),
        ),
        "dark_steel": make_pbr_material(
            "Mat_DarkSteel", tex_map, "forged_iron",
            fallback_color=(0.18, 0.20, 0.23, 1.0),
            tint_color=(0.72, 0.75, 0.80), tint_fac=0.75,
            metallic_val=0.86, roughness_val=0.38,
            normal_strength=1.0, uv_scale=(2.0, 2.0),
        ),
        "oiled_brigandine": make_pbr_material(
            "Mat_OiledBrigandine", tex_map, "oiled_brigandine",
            fallback_color=(0.18, 0.13, 0.10, 1.0), metallic_val=0.05, roughness_val=0.66,
            normal_strength=1.0, uv_scale=(1.8, 1.8),
        ),
        "dark_leather": make_pbr_material(
            "Mat_DarkLeather", tex_map, "oiled_brigandine",
            fallback_color=(0.11, 0.08, 0.06, 1.0),
            tint_color=(0.55, 0.48, 0.43), tint_fac=0.85,
            metallic_val=-1.0, roughness_val=0.62,
            normal_strength=0.9, uv_scale=(2.0, 2.0),
        ),
        "boots_leather": make_pbr_material(
            "Mat_BootsLeather", tex_map, "oiled_brigandine",
            fallback_color=(0.13, 0.10, 0.08, 1.0),
            tint_color=(0.62, 0.56, 0.50), tint_fac=0.75,
            metallic_val=-1.0, roughness_val=0.58,
            normal_strength=0.95, uv_scale=(1.6, 1.6),
        ),
        "wolf_pelt": make_pbr_material(
            "Mat_WolfPelt", tex_map, "wolf_pelt",
            fallback_color=(0.28, 0.25, 0.22, 1.0), metallic_val=0.0, roughness_val=0.88,
            normal_strength=1.15, uv_scale=(1.6, 1.6),
        ),
        "wet_oilskin": make_pbr_material(
            "Mat_WetOilskin", tex_map, "wet_oilskin",
            fallback_color=(0.11, 0.15, 0.18, 1.0), metallic_val=0.02, roughness_val=0.46,
            normal_strength=0.95, uv_scale=(1.6, 1.6), double_sided=True,
        ),
        "storm_cloak": make_pbr_material(
            "Mat_StormCloak", tex_map, "marsh_peat_linen",
            fallback_color=(0.11, 0.15, 0.18, 1.0),
            tint_color=(0.56, 0.72, 0.84), tint_fac=0.82,
            metallic_val=0.0, roughness_val=0.76,
            normal_strength=0.95, uv_scale=(1.6, 0.56), uv_offset=(0.0, 0.38), double_sided=True,
        ),
        "garde_cloak": make_pbr_material(
            "Mat_GardeCloak", tex_map, "marsh_peat_linen",
            fallback_color=(0.15, 0.16, 0.15, 1.0),
            tint_color=(0.72, 0.72, 0.68), tint_fac=0.72,
            metallic_val=0.0, roughness_val=0.86,
            normal_strength=0.95, uv_scale=(1.6, 0.56), uv_offset=(0.0, 0.38), double_sided=True,
        ),
        "skald_plum_gold": make_pbr_material(
            "Mat_SkaldPlumGold", tex_map, "skald_plum_gold",
            fallback_color=(0.20, 0.13, 0.18, 1.0), metallic_val=0.25, roughness_val=0.68,
            normal_strength=0.95, uv_scale=(1.0, 1.0), double_sided=True,
        ),
        "skald_plum_plain": make_pbr_material(
            "Mat_SkaldPlumPlain", tex_map, "skald_plum_gold",
            fallback_color=(0.18, 0.12, 0.16, 1.0),
            metallic_val=-1.0, roughness_val=0.82,
            normal_strength=0.85, uv_scale=(1.2, 0.62), uv_offset=(0.0, 0.32), double_sided=True,
        ),
        "marsh_peat_linen": make_pbr_material(
            "Mat_MarshPeatLinen", tex_map, "marsh_peat_linen",
            fallback_color=(0.13, 0.17, 0.13, 1.0), metallic_val=0.0, roughness_val=0.88,
            normal_strength=1.05, uv_scale=(1.2, 1.0), double_sided=True,
        ),
        "marsh_peat_hood": make_pbr_material(
            "Mat_MarshPeatHood", tex_map, "marsh_peat_linen",
            fallback_color=(0.13, 0.17, 0.13, 1.0), metallic_val=0.0, roughness_val=0.88,
            normal_strength=1.0, uv_scale=(1.3, 0.58), uv_offset=(0.0, 0.38), double_sided=True,
        ),
        "carved_bone_antler": make_pbr_material(
            "Mat_CarvedBoneAntler", tex_map, "carved_bone_antler",
            fallback_color=(0.50, 0.46, 0.39, 1.0), metallic_val=0.0, roughness_val=0.72,
            normal_strength=1.05, uv_scale=(1.0, 1.0),
        ),
        "dark_antler": make_pbr_material(
            "Mat_DarkAntler", tex_map, "carved_bone_antler",
            fallback_color=(0.26, 0.22, 0.18, 1.0),
            tint_color=(0.58, 0.52, 0.46), tint_fac=0.78,
            metallic_val=0.0, roughness_val=0.68,
            normal_strength=1.1, uv_scale=(1.0, 1.0),
        ),
        "runic_weapon_steel": make_pbr_material(
            "Mat_RunicWeaponSteel", tex_map, "runic_weapon_steel",
            fallback_color=(0.20, 0.24, 0.27, 1.0), metallic_val=0.86, roughness_val=0.35,
            normal_strength=1.0, emissive_strength=2.5, uv_scale=(1.0, 1.0),
        ),
        "weathered_wood": make_pbr_material(
            "Mat_WeatheredWood", tex_map, "weathered_wood",
            fallback_color=(0.22, 0.16, 0.12, 1.0), metallic_val=0.0, roughness_val=0.76,
            normal_strength=1.0, uv_scale=(1.4, 1.4),
        ),
        "briar_vine": make_pbr_material(
            "Mat_BriarVine", tex_map, "weathered_wood",
            fallback_color=(0.13, 0.15, 0.10, 1.0),
            tint_color=(0.45, 0.56, 0.38), tint_fac=0.82,
            metallic_val=-1.0, roughness_val=0.80,
            normal_strength=1.1, uv_scale=(1.6, 1.6),
        ),
        "grizzled_skin": make_pbr_material(
            "Mat_GrizzledSkin", tex_map, skin_prefix,
            fallback_color=(0.48, 0.34, 0.26, 1.0), metallic_val=0.0, roughness_val=0.74,
            normal_strength=0.65, uv_scale=(1.0, 1.0),
        ),
        "hair_chestnut": make_pbr_material(
            "Mat_HairChestnut", tex_map, hair_dark_prefix,
            fallback_color=(0.24, 0.16, 0.10, 1.0),
            metallic_val=0.0, roughness_val=0.80,
            normal_strength=1.0, uv_scale=(1.8, 1.8),
        ),
        "hair_dark": make_pbr_material(
            "Mat_HairDark", tex_map, hair_dark_prefix,
            fallback_color=(0.10, 0.08, 0.08, 1.0),
            tint_color=(0.36, 0.30, 0.30), tint_fac=0.82,
            metallic_val=0.0, roughness_val=0.76,
            normal_strength=0.95, uv_scale=(1.8, 1.8),
        ),
        "hair_silver": make_pbr_material(
            "Mat_HairSilver", tex_map, hair_silver_prefix,
            fallback_color=(0.68, 0.70, 0.72, 1.0),
            metallic_val=0.0, roughness_val=0.78,
            normal_strength=1.0, uv_scale=(1.8, 1.8),
        ),
        "yann_oilskin": make_pbr_material(
            "Mat_YannOilskin", tex_map, yann_coat_prefix,
            fallback_color=(0.26, 0.24, 0.17, 1.0),
            tint_color=(0.76, 0.72, 0.56) if yann_coat_prefix == "wet_oilskin" else None,
            tint_fac=0.85 if yann_coat_prefix == "wet_oilskin" else 0.0,
            metallic_val=0.0, roughness_val=0.58,
            normal_strength=0.95, uv_scale=(1.6, 1.6), double_sided=True,
        ),
        "trousers_slate": make_pbr_material(
            "Mat_TrousersSlate", tex_map, "marsh_peat_linen",
            fallback_color=(0.14, 0.15, 0.15, 1.0),
            tint_color=(0.62, 0.64, 0.66), tint_fac=0.75,
            metallic_val=0.0, roughness_val=0.86,
            normal_strength=0.85, uv_scale=(1.6, 0.56), uv_offset=(0.0, 0.38),
        ),
        "salt_wool": make_pbr_material(
            "Mat_SaltWool", tex_map, "marsh_peat_linen",
            fallback_color=(0.30, 0.32, 0.30, 1.0),
            tint_color=(0.88, 0.87, 0.82), tint_fac=0.35,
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
            "Mat_LinenShirt", tex_map, "marsh_peat_linen",
            fallback_color=(0.56, 0.53, 0.45, 1.0),
            tint_color=(1.0, 0.96, 0.88), tint_fac=0.0,
            metallic_val=0.0, roughness_val=0.88,
            normal_strength=0.75, uv_scale=(2.2, 2.2),
        ),
        "antique_gold": make_pbr_material(
            "Mat_AntiqueGold", tex_map, None,
            fallback_color=(0.72, 0.56, 0.24, 1.0), metallic_val=0.84, roughness_val=0.34,
            normal_strength=0.65, uv_scale=(2.0, 2.0),
            normal_override_prefix="forged_iron",
        ),
        "hood_void": make_pbr_material(
            "Mat_HoodVoid", tex_map, None,
            fallback_color=(0.03, 0.035, 0.04, 1.0), metallic_val=0.0, roughness_val=0.96,
            use_vcol_ao=False, double_sided=True,
        ),
        "eye_patch_leather": make_pbr_material(
            "Mat_EyePatchLeather", tex_map, None,
            fallback_color=(0.055, 0.045, 0.04, 1.0), metallic_val=0.04, roughness_val=0.52,
            normal_strength=0.6, normal_override_prefix="oiled_brigandine",
        ),
        "runic_cyan_glow": make_pbr_material(
            "Mat_RunicCyanGlow", tex_map, None,
            fallback_color=(0.30, 0.92, 0.88, 1.0), metallic_val=0.1, roughness_val=0.25,
            emissive_color=(0.32, 0.96, 0.90), emissive_strength=2.8,
            use_vcol_ao=False,
        ),
        "triskell_gold_glow": make_pbr_material(
            "Mat_TriskellGoldGlow", tex_map, None,
            fallback_color=(0.94, 0.82, 0.44, 1.0), metallic_val=0.65, roughness_val=0.28,
            emissive_color=(0.95, 0.80, 0.42), emissive_strength=2.3,
            use_vcol_ao=False,
        ),
        "emerald_glow": make_pbr_material(
            "Mat_EmeraldGlow", tex_map, None,
            fallback_color=(0.31, 0.94, 0.69, 1.0), metallic_val=0.0, roughness_val=0.20,
            emissive_color=(0.31, 0.94, 0.69), emissive_strength=3.6,
            use_vcol_ao=False,
        ),
    }

    # For Yann's open linen shirt, override with clean bright-weathered linen tone if marsh_peat_linen is too dark
    if "Mat_LinenShirt" in bpy.data.materials:
        m = bpy.data.materials["Mat_LinenShirt"]
        nt = m.node_tree
        for n in nt.nodes:
            if n.type == "TEX_IMAGE" and n.image and "albedo" in n.image.name:
                # Replace dark peat albedo with warm stone-linen RGB while preserving cloth normal!
                rgb = nt.nodes.new("ShaderNodeRGB")
                rgb.outputs[0].default_value = (0.58, 0.54, 0.46, 1.0)
                for link in list(nt.links):
                    if link.from_node == n:
                        to_sock = link.to_socket
                        nt.links.remove(link)
                        nt.links.new(rgb.outputs[0], to_sock)
                nt.nodes.remove(n)
                break

    return mats


# =============================================================================
# SKELETON JOINT LAYOUT & ARMATURE BUILDER
# =============================================================================
def compute_skeleton_joints(spec):
    """Computes exact 3D joint positions in Blender Z-up space for an archetype."""
    s = spec["height"] / 1.86
    fwd = spec["fwd"]          # +1 = faces +Y (heroes), -1 = faces -Y (Yann)
    rgt = spec["fwd"]          # +1 = Right is +X (heroes), -1 = Right is -X (Yann)
    sw = spec["shoulder_w"]

    j = {
        "s": s,
        "fwd": fwd,
        "rgt": rgt,
        "root": Vector((0.0, 0.0, 0.0)),
        "hips": Vector((0.0, 0.0, 0.955 * s)),
        "spine": Vector((0.0, 0.0, 1.080 * s)),
        "spine1": Vector((0.0, -0.005 * fwd * s, 1.235 * s)),
        "chest": Vector((0.0, -0.008 * fwd * s, 1.385 * s)),
        "neck": Vector((0.0, 0.002 * fwd * s, 1.540 * s)),
        "head": Vector((0.0, 0.012 * fwd * s, 1.630 * s)),
        "head_top": Vector((0.0, 0.008 * fwd * s, 1.855 * s)),
    }

    # Relaxed heroic ~34 deg A-pose arms (zero shoulder pinching in Idle OR Attack!)
    for tag, side in (("R", 1.0), ("L", -1.0)):
        sx = side * rgt
        j[f"sh_{tag}"] = Vector((sx * 0.052 * sw * s, -0.008 * fwd * s, 1.482 * s))
        j[f"ua_{tag}"] = Vector((sx * 0.198 * sw * s, -0.015 * fwd * s, 1.468 * s))
        j[f"fa_{tag}"] = Vector((sx * 0.362 * sw * s, -0.032 * fwd * s, 1.242 * s))
        j[f"ha_{tag}"] = Vector((sx * 0.478 * sw * s, 0.025 * fwd * s, 1.022 * s))
        j[f"ha_tip_{tag}"] = Vector((sx * 0.525 * sw * s, 0.048 * fwd * s, 0.922 * s))

        # Legs resting cleanly on Z = 0
        hx = sx * 0.102 * spec["hip_w"] * s
        j[f"th_{tag}"] = Vector((hx, 0.0, 0.935 * s))
        j[f"kn_{tag}"] = Vector((hx * 1.02, 0.014 * fwd * s, 0.510 * s))
        j[f"an_{tag}"] = Vector((hx * 1.04, -0.015 * fwd * s, 0.092 * s))
        j[f"ft_{tag}"] = Vector((hx * 1.05, 0.145 * fwd * s, 0.030 * s))

    # Sweeping asymmetric cloak chain behind back (-fwd * Y)
    j["cloak_top"] = Vector((-0.02 * rgt * s, -0.135 * fwd * s, 1.440 * s))
    j["cloak_mid"] = Vector((-0.06 * rgt * s, -0.195 * fwd * s, 1.060 * s))
    j["cloak_hem"] = Vector((-0.11 * rgt * s, -0.255 * fwd * s, 0.620 * s))
    j["cloak_tip"] = Vector((-0.16 * rgt * s, -0.320 * fwd * s, 0.240 * s))

    # Socket coordinates
    # LanternSocket on RIGHT hip (+rgt) slightly forward/outward matching cliff-menhir.jpeg
    j["lantern_socket"] = Vector((0.215 * rgt * spec["hip_w"] * s, 0.025 * fwd * s, 0.905 * s))
    # WeaponSocket centered inside right palm
    j["weapon_socket"] = j["ha_R"].lerp(j["ha_tip_R"], 0.46)
    # BackWeaponSocket on upper back
    j["back_weapon_socket"] = Vector((0.02 * rgt * s, -0.145 * fwd * s, 1.360 * s))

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

    # 24 Deform Bones (exact names required by @bd-rigs!)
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

    # 3 Non-deforming Socket Bones
    add_bone(
        "LanternSocket",
        joints["lantern_socket"],
        joints["lantern_socket"] + Vector((0, 0, -0.08 * s)),
        "Hips", False, deform=False,
    )
    # WeaponSocket points forward (+fwd * Y) along weapon blade/axis from palm grip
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
):
    """Converts a bmesh to a Blender Object, applies Solidify + Catmull-Clark SubSurf,
    ensures clean UVs, smooth shading, and geometric Cavity AO vertex colors."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for m in materials:
        obj.data.materials.append(m)

    # Pre-SubSurf UVs if none were assigned explicitly in bmesh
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

    # Ensure smooth shading across all polygons
    mesh = obj.data
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()

    # Bake geometric Cavity/Crevice AO into "Color" vertex color attribute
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
                # Cylindrical around Z with stable wrap
                ang = math.atan2(co.y - cy, co.x - cx)
                u = (ang / (2.0 * math.pi) + 0.5) * 1.6
                v = (co.z - zmin) / zspan
            uv_layer.data[li].uv = (u * su, v * sv)


def bake_cavity_ao(mesh, ao_bias_fn=None):
    """Computes smooth geometric concavity + crevice AO into BYTE_COLOR 'Color'."""
    n_verts = len(mesh.vertices)
    if n_verts == 0:
        return

    # Accumulate neighbor centroids for discrete Laplacian concavity (crevice darkening!)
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
            # If neighbor centroid lies IN FRONT of vertex normal -> concave crevice!
            concavity = lap.dot(v.normal)
            if concavity > 0.0:
                ao -= min(0.32, concavity * 28.0)
            else:
                # Subtle bright edge highlight on convex ridges
                ao += min(0.06, -concavity * 10.0)
        # Subtle downward ambient darkening near ground & underside normals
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

    # Pre-create vertex groups for all deform bones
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

    # Cache bone segments in armature/world space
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
        x_r = p.x * rgt     # positive on character's Right, negative on character's Left
        y_f = p.y * fwd     # positive toward character's Front
        z = p.z

        if domain == "CLOAK":
            raw = smooth_chain_weights(p, ["Chest", "CloakTop", "CloakMid", "CloakHem"], falloff=0.19)
            # Pin shoulder drape firmly to Chest (plus gentle shoulder follow)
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
            # Continuous coat/robe from Chest -> Waist -> flared skirt over thighs
            if z >= z_hips + 0.02 * s:
                raw = smooth_chain_weights(p, ["Hips", "Spine", "Spine1", "Chest", "Neck"], falloff=0.12)
                if z > z_chest - 0.02 * s and abs(x_r) > 0.14 * s:
                    tag = "R" if x_r >= 0 else "L"
                    raw[f"Shoulder_{tag}"] = 0.55 * min(1.0, (abs(x_r) - 0.14 * s) / (0.10 * s))
            else:
                # Below hips: smooth split weighting to Thigh_R / Thigh_L + Hips stability
                drop = max(0.0, min(1.0, (z_hips + 0.02 * s - z) / (0.48 * s)))
                side_mix = max(-1.0, min(1.0, x_r / (0.085 * s)))  # -1 left, +1 right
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
            # Unified continuous BODY mesh: classify anatomically with zero cross-limb bleed!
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
            # Arms clearly lie laterally outside torso width (x_r > ua_x_abs * 0.90) & below shoulder cap
            is_arm_r = (x_r > ua_x_abs * 0.86) and (z > 0.78 * s) and (d_arm_r < 0.14 * s)
            is_arm_l = (x_r < -ua_x_abs * 0.86) and (z > 0.78 * s) and (d_arm_l < 0.14 * s)

            if is_arm_r:
                raw = smooth_chain_weights(p, ["Chest", "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R"], falloff=0.095)
                if x_r > ua_x_abs + 0.05 * s:
                    raw.pop("Chest", None)
            elif is_arm_l:
                raw = smooth_chain_weights(p, ["Chest", "Shoulder_L", "UpperArm_L", "ForeArm_L", "Hand_L"], falloff=0.095)
                if x_r < -(ua_x_abs + 0.05 * s):
                    raw.pop("Chest", None)
            elif z < z_hips - 0.055 * s:
                # Strict left/right leg separation below crotch saddle
                if x_r >= 0.0:
                    raw = smooth_chain_weights(p, ["Hips", "Thigh_R", "Shin_R", "Foot_R"], falloff=0.105)
                    if z < joints["kn_R"].z + 0.12 * s:
                        raw.pop("Hips", None)
                    if z < 0.11 * s:
                        raw["Foot_R"] = raw.get("Foot_R", 0.0) + 4.0
                else:
                    raw = smooth_chain_weights(p, ["Hips", "Thigh_L", "Shin_L", "Foot_L"], falloff=0.105)
                    if z < joints["kn_L"].z + 0.12 * s:
                        raw.pop("Hips", None)
                    if z < 0.11 * s:
                        raw["Foot_L"] = raw.get("Foot_L", 0.0) + 4.0
            elif z >= z_neck - 0.02 * s:
                raw = smooth_chain_weights(p, ["Chest", "Neck", "Head"], falloff=0.085)
                if z > z_head + 0.02 * s:
                    raw = {"Head": 1.0}
            else:
                # Torso + smooth pelvis/hip & shoulder deltoid transition
                raw = smooth_chain_weights(p, ["Hips", "Spine", "Spine1", "Chest", "Neck"], falloff=0.115)
                if z < z_hips + 0.02 * s:
                    # Smooth groin/pelvis blend into top of Thigh_R / Thigh_L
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

        # Keep top 4 influences, strictly normalize to sum == 1.0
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
    # Compute smooth parallel-transport frame along curve
    t0 = (points[1] - points[0]).normalized()
    ref = Vector((0, 0, 1)) if abs(t0.z) < 0.92 else Vector((1, 0, 0))
    n_vec = (ref - t0 * ref.dot(t0)).normalized()
    b_vec = t0.cross(n_vec).normalized()

    for i, pt in enumerate(points):
        if i == 0:
            tang = (points[1] - points[0]).normalized()
        elif i == n_pts - 1:
            tang = (points[-1] - points[-2]).normalized()
        else:
            tang = (points[i + 1] - points[i - 1]).normalized()

        # Parallel transport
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
# 1. CONTINUOUS MANIFOLD CATMULL-CLARK SUBSURF HUMANOID BODY BUILDER
# =============================================================================
def build_continuous_humanoid_body(spec, joints, mats, mat_slots):
    """
    Builds a SINGLE TRUE QUAD-MANIFOLD HUMANOID CAGE with:
      - Half-step 16-col anatomical torso (pelvis -> waist -> ribcage -> chest -> shoulders -> neck -> sculpted cranium)
      - Seamless 10-vertex crotch-saddle branching into BOTH continuous legs -> knees -> calves -> flat-soled cuffed boots (Z=0!)
      - Seamless 10-vertex shoulder T-branching into BOTH continuous arms -> elbows -> forearms -> sculpted palms + thumbs + curled fingers!
      - Per-face material assignment (tunic, trousers, boots, bracers, gloves, skin, dark eye-cavity shadow)
      - Applied Catmull-Clark SUBSURF (levels=2) -> silky ~12k-tri organic sculpture with ZERO PS1 gaps or seams!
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

    # Material indices inside this unified mesh:
    # 0: tunic/under-shirt, 1: trousers, 2: boots, 3: bracers, 4: gloves/hands, 5: skin, 6: eye_shadow/void
    MAT_TUNIC = 0
    MAT_TROUSER = 1
    MAT_BOOT = 2
    MAT_BRACER = 3
    MAT_HAND = 4
    MAT_SKIN = 5
    MAT_SHADOW = 6

    # -------------------------------------------------------------------------
    # A. CENTRAL TORSO -> NECK -> SCULPTED HEAD (16 cols, half-step symmetric!)
    # Col angle: theta(k) = (k + 0.5) * 2*pi / 16
    #   k=3,4  -> Front center (+fwd * Y)
    #   k=11,12-> Back center  (-fwd * Y)
    #   k=15,0 -> Right flank  (+rgt * X)
    #   k=7,8  -> Left flank   (-rgt * X)
    # -------------------------------------------------------------------------
    N = 16
    torso_stations = [
        # (z, rx, ry_front, ry_back, y_off, tag, mat_idx)
        (0.915, 0.168 * hw, 0.118 * cd, 0.128 * cd, 0.000, "pelvis_bot", MAT_TROUSER),
        (0.980, 0.172 * hw, 0.118 * cd, 0.130 * cd, 0.000, "pelvis_top", MAT_TUNIC),
        (1.075, 0.150 * ww, 0.110 * cd, 0.106 * cd, 0.004, "waist",      MAT_TUNIC),
        (1.190, 0.168 * cw, 0.125 * cd, 0.118 * cd, 0.004, "rib_low",    MAT_TUNIC),
        (1.310, 0.188 * cw, 0.138 * cd, 0.126 * cd, 0.000, "chest_low",  MAT_TUNIC),
        (1.415, 0.205 * sw, 0.132 * cd, 0.124 * cd, -0.005, "chest_mid", MAT_TUNIC),
        (1.500, 0.190 * sw, 0.104 * cd, 0.108 * cd, -0.006, "sh_top",    MAT_TUNIC),
        (1.545, 0.072 * hs, 0.068 * hs, 0.072 * hs, -0.002, "neck_base", MAT_SKIN if kind in ("barde", "yann") else MAT_TUNIC),
        (1.605, 0.062 * hs, 0.060 * hs, 0.064 * hs, 0.004, "neck_top",   MAT_SKIN),
        # Sculpted Cranium Stations (anatomical jaw -> cheeks -> brow -> dome!)
        (1.640, 0.072 * hs, 0.095 * hs, 0.070 * hs, 0.015, "jaw",        MAT_SKIN),
        (1.685, 0.082 * hs, 0.102 * hs, 0.088 * hs, 0.014, "mouth",      MAT_SKIN),
        (1.730, 0.086 * hs, 0.105 * hs, 0.102 * hs, 0.012, "cheek",      MAT_SKIN),
        (1.768, 0.086 * hs, 0.102 * hs, 0.110 * hs, 0.010, "eyes",       MAT_SKIN),
        (1.805, 0.084 * hs, 0.100 * hs, 0.108 * hs, 0.008, "brow",       MAT_SKIN),
        (1.842, 0.068 * hs, 0.080 * hs, 0.088 * hs, 0.004, "crown_mid",  MAT_SKIN),
        (1.862, 0.032 * hs, 0.036 * hs, 0.040 * hs, 0.002, "crown_top",  MAT_SKIN),
    ]

    torso_rings = []
    for st_i, (z_u, rx_u, ryf_u, ryb_u, yoff_u, tag, _mi) in enumerate(torso_stations):
        ring = []
        z = z_u * s
        for k in range(N):
            ang = (k + 0.5) * (2.0 * math.pi / N)
            ca, sa = math.cos(ang), math.sin(ang)
            rx = rx_u * s
            ry = (ryf_u if sa >= 0 else ryb_u) * s

            # Sculpt realistic chest pectorals, back spine groove & anatomical face!
            x = ca * rx * rgt
            y = (sa * ry + yoff_u * s) * fwd

            if tag in ("chest_low", "chest_mid"):
                # Subtle thoracic sternum & back spine furrow
                if sa > 0.7:
                    y += 0.008 * cw * s * fwd * (1.0 - abs(ca) * 1.4)
                elif sa < -0.7:
                    y += 0.008 * s * fwd * (1.0 - abs(ca) * 1.8)  # spine dip
            elif tag == "jaw":
                # Tapered chin forward projection
                if sa > 0.65:
                    y += 0.016 * hs * s * fwd * (sa ** 2)
                if abs(ca) > 0.55 and sa > -0.2:
                    x *= 0.96
            elif tag == "mouth":
                if sa > 0.85:
                    y += 0.010 * hs * s * fwd
            elif tag == "cheek":
                # Prominent zygomatic cheekbones + nose bridge ridge at center front!
                if sa > 0.88 and abs(ca) < 0.25:
                    y += 0.018 * hs * s * fwd  # nose tip / lower bridge
                elif sa > 0.45 and 0.35 < abs(ca) < 0.78:
                    x *= 1.05
                    y += 0.006 * hs * s * fwd
            elif tag == "eyes":
                # Deep carved orbital eye sockets flanking a strong nose bridge!
                if sa > 0.88 and abs(ca) < 0.25:
                    y += 0.012 * hs * s * fwd  # nasal bridge
                elif sa > 0.50 and 0.25 <= abs(ca) <= 0.68:
                    y -= 0.015 * hs * s * fwd  # deep eye socket hollows
            elif tag == "brow":
                # Heavy heroic supraorbital brow ridge + occipital skull volume
                if sa > 0.65:
                    y += 0.013 * hs * s * fwd * (sa ** 1.5)
                elif sa < -0.5:
                    y -= 0.010 * hs * s * fwd  # occipital bulge

            ring.append(bm.verts.new((x, y, z)))
        torso_rings.append(ring)

    # Connect torso rings with quads
    torso_faces = {}  # (ring_idx, col_idx) -> BMFace
    for i in range(len(torso_rings) - 1):
        r0, r1 = torso_rings[i], torso_rings[i + 1]
        tag0, tag1 = torso_stations[i][5], torso_stations[i + 1][5]
        mat_i = torso_stations[i + 1][6]
        v0 = i / max(1, len(torso_rings) - 1)
        v1 = (i + 1) / max(1, len(torso_rings) - 1)
        for k in range(N):
            kn = (k + 1) % N
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            # Only Ombrier's shrouded inner head uses pitch-black void; Garde/Passeur/Barde use smooth organic AO brow shadow!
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

    # Cap crown smoothly (quad-friendly star cap)
    crown_center = bm.verts.new((0.0, 0.002 * fwd * s, 1.872 * s))
    top_ring = torso_rings[-1]
    for k in range(N):
        kn = (k + 1) % N
        f = bm.faces.new((top_ring[k], top_ring[kn], crown_center))
        f.material_index = MAT_SHADOW if kind == "ombrier" else MAT_SKIN
        f.smooth = True

    # -------------------------------------------------------------------------
    # B. SEAMLESS 10-VERTEX CROTCH SADDLE & CONTINUOUS LEGS -> FLAT BOOTS (Z=0!)
    # -------------------------------------------------------------------------
    pb = torso_rings[0]
    z_crotch = 0.855 * s
    c1R = bm.verts.new((0.018 * rgt * s, 0.032 * fwd * s, z_crotch))
    c1L = bm.verts.new((-0.018 * rgt * s, 0.032 * fwd * s, z_crotch))
    c2R = bm.verts.new((0.018 * rgt * s, -0.032 * fwd * s, z_crotch))
    c2L = bm.verts.new((-0.018 * rgt * s, -0.032 * fwd * s, z_crotch))

    # 3 pure center crotch quads bridging front edge (3,4) to back edge (11,12)
    for q in ((pb[3], pb[4], c1L, c1R), (c1R, c1L, c2L, c2R), (c2R, c2L, pb[11], pb[12])):
        f = bm.faces.new(q)
        f.material_index = MAT_TROUSER
        f.smooth = True

    # Exact 10-vertex ordered boundary loops (going CCW looking from +Z -> downward extrusion!)
    # Right leg loop: [12, 13, 14, 15, 0, 1, 2, 3, c1R, c2R]
    leg_r_top = [pb[12], pb[13], pb[14], pb[15], pb[0], pb[1], pb[2], pb[3], c1R, c2R]
    # Left leg loop: [4, 5, 6, 7, 8, 9, 10, 11, c2L, c1L]
    leg_l_top = [pb[4], pb[5], pb[6], pb[7], pb[8], pb[9], pb[10], pb[11], c2L, c1L]

    def build_leg_chain(start_loop, side):
        sx = side * rgt
        hx = joints[f"th_{'R' if side > 0 else 'L'}"].x
        # Determine angular direction of each of the 10 start_loop vertices around (hx, 0)
        base_angles = []
        for v in start_loop:
            dx = (v.co.x - hx) * rgt
            dy = v.co.y * fwd
            base_angles.append(math.atan2(dy, dx))

        # Anatomical leg + knee + gastrocnemius calf + cuffed boot stations
        stations = [
            # (z, cx_mul, y_off, rx, ry, mat_idx, tag)
            (0.805, 1.00, 0.002, 0.088 * lr, 0.094 * lr, MAT_TROUSER, "thigh_hi"),
            (0.675, 1.01, 0.006, 0.077 * lr, 0.082 * lr, MAT_TROUSER, "thigh_lo"),
            (0.555, 1.02, 0.012, 0.066 * lr, 0.070 * lr, MAT_TROUSER, "knee_hi"),
            (0.505, 1.02, 0.015, 0.063 * lr, 0.068 * lr, MAT_TROUSER, "knee_mid"),
            (0.455, 1.02, 0.010, 0.062 * lr, 0.066 * lr, MAT_TROUSER, "knee_lo"),
            (0.395, 1.03, -0.004, 0.073 * lr, 0.076 * lr, MAT_BOOT,   "boot_cuff_top"),
            (0.355, 1.03, -0.006, 0.066 * lr, 0.070 * lr, MAT_BOOT,   "calf_hi"),
            (0.240, 1.04, -0.012, 0.056 * lr, 0.060 * lr, MAT_BOOT,   "calf_lo"),
            (0.115, 1.04, -0.012, 0.048 * lr, 0.056 * lr, MAT_BOOT,   "ankle"),
            (0.062, 1.05, 0.025, 0.052 * lr, 0.112 * lr, MAT_BOOT,    "foot_instep"),
            (0.022, 1.05, 0.042, 0.056 * lr, 0.132 * lr, MAT_BOOT,    "foot_welt"),
            (0.000, 1.05, 0.040, 0.050 * lr, 0.124 * lr, MAT_BOOT,    "sole_edge"),
        ]

        prev_ring = start_loop
        for si, (zu, cxm, yo, rxu, ryu, mi, tag) in enumerate(stations):
            cur_ring = []
            z = zu * s
            cx = hx * cxm
            for idx_k, ang in enumerate(base_angles):
                ca, sa = math.cos(ang), math.sin(ang)
                rx, ry = rxu * s, ryu * s
                # Sculpt front boot toebox elongation vs rounded heel!
                if tag in ("foot_instep", "foot_welt", "sole_edge"):
                    if sa > 0.0:
                        ry *= 1.18  # forward toebox
                        rx *= (1.0 - 0.18 * (sa ** 2))  # natural rounded toe taper
                    else:
                        ry *= 0.72  # snug heel counter
                        rx *= 0.88
                elif tag == "boot_cuff_top":
                    # Flared boot cuff lip!
                    rx *= 1.12
                    ry *= 1.12
                elif tag == "calf_hi" and sa < -0.3:
                    # Gastrocnemius calf fullness at rear!
                    ry *= 1.12
                x = cx + ca * rx * rgt
                y = (yo * s + sa * ry) * fwd
                cur_ring.append(bm.verts.new((x, y, z)))

            v0 = si / max(1, len(stations))
            v1 = (si + 1) / max(1, len(stations))
            for k in range(10):
                kn = (k + 1) % 10
                # Ensure consistent outward normal winding
                f = bm.faces.new((prev_ring[k], prev_ring[kn], cur_ring[kn], cur_ring[k]))
                f.material_index = mi
                f.smooth = True
                u0, u1 = k / 10.0, (k + 1) / 10.0
                f.loops[0][uv_layer].uv = (u0 * 1.4, v0 * 2.0)
                f.loops[1][uv_layer].uv = (u1 * 1.4, v0 * 2.0)
                f.loops[2][uv_layer].uv = (u1 * 1.4, v1 * 2.0)
                f.loops[3][uv_layer].uv = (u0 * 1.4, v1 * 2.0)
            prev_ring = cur_ring

        # Flat sole cap at Z = 0.000
        sole_center = bm.verts.new((hx * 1.05, 0.040 * fwd * s, 0.0))
        for k in range(10):
            kn = (k + 1) % 10
            f = bm.faces.new((prev_ring[k], prev_ring[kn], sole_center))
            f.material_index = MAT_BOOT
            f.smooth = True

    build_leg_chain(leg_r_top, +1.0)
    build_leg_chain(leg_l_top, -1.0)

    # -------------------------------------------------------------------------
    # C. SEAMLESS 10-VERTEX SHOULDER T-BRANCH -> ARMS -> SCULPTED HANDS + THUMB!
    # Delete 3x2 quad patch on right flank (rows 4..5, cols 14,15,0) and left flank (rows 4..5, cols 6,7,8)
    # -------------------------------------------------------------------------
    def build_arm_branch(side):
        tag = "R" if side > 0 else "L"
        sx = side * rgt
        if side > 0:
            patch_cols = [14, 15, 0]
            # Exact ordered 10-vertex boundary loop around right shoulder opening (rows 4..6, cols 14..1)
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

        # Delete the 6 interior quads to open the manifold shoulder socket
        to_del = []
        for ri in (4, 5):
            for ci in patch_cols:
                f = torso_faces.get((ri, ci))
                if f is not None and f.is_valid:
                    to_del.append(f)
        bmesh.ops.delete(bm, geom=to_del, context="FACES_ONLY")

        # Determine stable cross-section angles for the 10-vert boundary loop around arm axis
        p_ua = joints[f"ua_{tag}"]
        p_fa = joints[f"fa_{tag}"]
        p_ha = joints[f"ha_{tag}"]
        p_tip = joints[f"ha_tip_{tag}"]

        # Reference arm frame at shoulder
        d0 = (p_fa - p_ua).normalized()
        up_ref = Vector((0, 0, 1))
        fwd_vec = d0.cross(up_ref).normalized()
        if fwd_vec.dot(Vector((0, fwd, 0))) < 0:
            fwd_vec = -fwd_vec
        up_vec = fwd_vec.cross(d0).normalized()
        if up_vec.z < 0:
            up_vec = -up_vec

        c0 = sum((v.co for v in arm_loop0), Vector((0, 0, 0))) / 10.0
        loop_angles = []
        for v in arm_loop0:
            rel = v.co - c0
            loop_angles.append(math.atan2(rel.dot(up_vec), rel.dot(fwd_vec)))

        # Arm stations: deltoid -> bicep -> 3-loop elbow -> bracer forearm -> wrist -> palm -> curled fingers!
        hand_mat = MAT_SKIN if kind == "yann" else MAT_HAND
        arm_stations = [
            # (pos, r_fwd, r_up, mat_idx, tag)
            (p_ua.lerp(p_fa, 0.14), 0.068 * lr, 0.072 * lr, MAT_TUNIC,  "deltoid"),
            (p_ua.lerp(p_fa, 0.45), 0.056 * lr, 0.058 * lr, MAT_TUNIC,  "bicep"),
            (p_ua.lerp(p_fa, 0.85), 0.050 * lr, 0.052 * lr, MAT_TUNIC,  "elbow_hi"),
            (p_fa,                  0.048 * lr, 0.050 * lr, MAT_TUNIC,  "elbow_mid"),
            (p_fa.lerp(p_ha, 0.16), 0.048 * lr, 0.050 * lr, MAT_BRACER, "elbow_lo"),
            (p_fa.lerp(p_ha, 0.48), 0.050 * lr, 0.048 * lr, MAT_BRACER, "bracer_hi"),
            (p_fa.lerp(p_ha, 0.82), 0.042 * lr, 0.038 * lr, MAT_BRACER, "bracer_lo"),
            (p_ha,                  0.036 * lr, 0.030 * lr, hand_mat,   "wrist"),
            (p_ha.lerp(p_tip, 0.44), 0.044 * lr, 0.024 * lr, hand_mat,  "palm"),
            (p_ha.lerp(p_tip, 0.78) + Vector((-0.010 * sx * s, 0.012 * fwd * s, 0)), 0.038 * lr, 0.020 * lr, hand_mat, "knuckles"),
            (p_tip + Vector((-0.022 * sx * s, 0.015 * fwd * s, 0.008 * s)), 0.024 * lr, 0.016 * lr, hand_mat, "fingertips"),
        ]

        prev_ring = arm_loop0
        palm_ring = None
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

            # Slightly flare bracer cuff edge for rich silhouette!
            flare = 1.12 if st_tag == "bracer_hi" else 1.0
            cur_ring = []
            for ang in loop_angles:
                ca, sa = math.cos(ang), math.sin(ang)
                co = pt + f_v * (ca * rf_u * flare * s) + u_v * (sa * ru_u * flare * s)
                cur_ring.append(bm.verts.new(co))

            if st_tag == "palm":
                palm_ring = (pt, f_v, u_v, tang)

            v0 = si / max(1, len(arm_stations))
            v1 = (si + 1) / max(1, len(arm_stations))
            for k in range(10):
                kn = (k + 1) % 10
                f = bm.faces.new((prev_ring[k], prev_ring[kn], cur_ring[kn], cur_ring[k]))
                f.material_index = mi
                f.smooth = True
                u0, u1 = k / 10.0, (k + 1) / 10.0
                f.loops[0][uv_layer].uv = (u0 * 1.2, v0 * 1.8)
                f.loops[1][uv_layer].uv = (u1 * 1.2, v0 * 1.8)
                f.loops[2][uv_layer].uv = (u1 * 1.2, v1 * 1.8)
                f.loops[3][uv_layer].uv = (u0 * 1.2, v1 * 1.8)
            prev_ring = cur_ring

        # Smooth rounded fingertip cap
        tip_c = bm.verts.new(
            arm_stations[-1][0] + (arm_stations[-1][0] - arm_stations[-2][0]).normalized() * (0.012 * s)
        )
        for k in range(10):
            kn = (k + 1) % 10
            f = bm.faces.new((prev_ring[k], prev_ring[kn], tip_c))
            f.material_index = hand_mat
            f.smooth = True

        # Sculpted opposable thumb integrated cleanly onto the palm!
        if palm_ring is not None:
            pt_p, f_v, u_v, tang = palm_ring
            thumb_pts = [
                pt_p + f_v * (0.022 * s) - u_v * (0.005 * s),
                pt_p + f_v * (0.044 * s) + tang * (0.026 * s) - u_v * (0.010 * s),
                pt_p + f_v * (0.046 * s) + tang * (0.052 * s) - u_v * (0.014 * s),
            ]
            _add_tube_to_bm(
                bm, thumb_pts, [0.014 * lr * s, 0.011 * lr * s, 0.008 * lr * s],
                n_seg=6, mat_index=hand_mat, uv_layer=uv_layer,
            )

    build_arm_branch(+1.0)
    build_arm_branch(-1.0)

    # Custom AO bias: gently darken armpits, crotch, neck crevice, and deep brow under-shadow
    def body_ao_bias(co, normal):
        mult = 1.0
        # Smooth organic brooding shadow under brow ridge & inside orbital sockets (ZERO harsh quad stripes!)
        if 1.725 * s < co.z < 1.805 * s and co.y * fwd > 0.055 * s:
            eye_bell = math.exp(-((co.z - 1.755 * s) / (0.032 * s)) ** 2)
            brow_depth = 0.52 if kind in ("garde", "passeur") else 0.72
            mult *= (1.0 - (1.0 - brow_depth) * eye_bell)
        # Subtle under-chin & neck shadow
        if 1.54 * s < co.z < 1.64 * s and normal.z < 0.1:
            mult *= 0.82
        # Ground contact AO near boot soles
        if co.z < 0.10 * s:
            mult *= 0.78 + 0.22 * (co.z / (0.10 * s))
        return mult

    obj = finalize_mesh_object(
        f"{spec['kind']}_BodyMesh",
        bm,
        mat_slots,
        subsurf_levels=2,
        solidify_thickness=0.0,
        ao_bias_fn=body_ao_bias,
    )
    return obj


# =============================================================================
# 2. SCULPTED LAYERED GARMENT, COAT, HOOD, CLOAK & ARMOR BUILDERS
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
):
    """
    Creates a continuous thick sculpted SubSurf garment shell (coat, brigandine,
    surcoat, druid robe, tunic skirt) with organic cloth-fold harmonics, optional
    front slit/open lapels, real SOLIDIFY thickness, and exact bottom-pinned UVs!
    `stations`: list of (z_u, rx_u, ry_front_u, ry_back_u, y_off_u, fold_mult)
    """
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    n_st = len(stations)

    # Angular span: full closed loop (0..2pi) OR open front split around angle = pi/2 (+fwd)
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
        v_norm = si / max(1, n_st - 1)  # 0 = bottom hem, 1 = collar/top!
        for k in range(col_count):
            u_norm = k / max(1, n_seg)
            ang = a_start + (a_end - a_start) * u_norm
            ca, sa = math.cos(ang), math.sin(ang)

            # Multi-harmonic gravity cloth drape folds (strongest near hem & waist gathers)
            fold = 0.0
            for fi, freq in enumerate(fold_freqs):
                fold += math.sin(ang * freq + fi * 1.7 + v_norm * 1.4) * (0.65 if fi == 0 else 0.35)
            dr = fold * fold_amp * fmult * s

            rx = rxu * s + dr
            ry = (ryfu if sa >= 0 else rybu) * s + dr

            # Optional jagged/tattered lower hem silhouette (for Ombrier!)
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

    n_quad_cols = n_seg if is_open else n_seg
    for si in range(n_st - 1):
        r0, r1 = rings[si], rings[si + 1]
        v0 = si / max(1, n_st - 1)
        v1 = (si + 1) / max(1, n_st - 1)
        if not pin_v_bottom:
            v0, v1 = v0 * 1.6, v1 * 1.6
        for k in range(n_quad_cols):
            kn = (k + 1) if is_open else ((k + 1) % n_seg)
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.material_index = 0
            f.smooth = True
            u0 = k / n_seg
            u1 = (k + 1) / n_seg
            f.loops[0][uv_layer].uv = (u0 * 2.0, v0)
            f.loops[1][uv_layer].uv = (u1 * 2.0, v0)
            f.loops[2][uv_layer].uv = (u1 * 2.0, v1)
            f.loops[3][uv_layer].uv = (u0 * 2.0, v1)

    return finalize_mesh_object(
        name, bm, [mat],
        subsurf_levels=subsurf,
        solidify_thickness=solidify * s,
        solidify_offset=0.2,
        ao_bias_fn=ao_bias_fn,
    )


def create_draped_hood(
    name,
    spec,
    joints,
    mat_outer,
    mat_void,
    style="storm",
):
    """
    Sculpts a snug, seamless medieval hood + layered collarbone shawl cowl:
      - `style='storm'`: snug overhanging Passeur rain-hood flowing straight into scarf & shoulders!
      - `style='cowl_halfback'`: soft draped Barde hood resting naturally back behind his neck & shoulders!
      - `style='marsh'`: tall pointed cavernous Ombrier marsh-hood framing bone mask with zero neck gap!
    """
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    hs = spec["head_scale"]
    sw = spec["shoulder_w"]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Part 1: Tapered layered collarbone shoulder-shawl (drapes cleanly OVER coat chest, flush inside cloak back!)
    shawl_stations = [
        (1.375, 0.228 * sw, 0.164, 0.145, -0.006, 1.0),
        (1.435, 0.220 * sw, 0.158, 0.142, -0.004, 0.8),
        (1.495, 0.184 * sw, 0.132, 0.126, -0.002, 0.7),
        (1.545, 0.120 * hs, 0.112, 0.114, 0.002, 0.8),
        (1.595, 0.108 * hs, 0.104, 0.110, 0.004, 0.6),
    ]
    n_col = 20
    shawl_rings = []
    for si, (zu, rxu, ryfu, rybu, yo, fm) in enumerate(shawl_stations):
        ring = []
        for k in range(n_col):
            ang = (k / n_col) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            fold = (math.sin(ang * 5.0 + si * 0.7) * 0.007 + math.cos(ang * 9.0) * 0.003) * fm * s
            z_drape = -0.022 * s * (1.0 - si / 4.0) * (max(0.0, sa) * 0.85 + max(0.0, -sa) * 0.65)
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

    # Part 2: Seamless Hood Cowl sweeping directly from collar up & over the cranium!
    if style == "cowl_halfback":
        # Authentic pulled-back medieval cowl folded softly behind neck & shoulders (NEVER floating!)
        n_u, n_v = 16, 8
        cgrid = []
        for iv in range(n_v):
            tv = iv / (n_v - 1)  # 0 = collar fold around neck sides -> 1 = hanging pointed hood pouch down upper back!
            row = []
            for iu in range(n_u):
                tu = iu / (n_u - 1)
                ang = (tu - 0.5) * math.pi * 1.18  # wraps behind neck from right collarbone to left collarbone
                rad_x = (0.118 + 0.045 * math.sin(tv * math.pi)) * hs * (1.0 - 0.45 * (tv ** 2))
                rad_y = (0.112 + 0.085 * tv) * hs
                pleat = math.sin(tv * math.pi * 3.0 + tu * 6.0) * 0.008 * s
                x = math.sin(ang) * rad_x * s * rgt
                y = (-math.cos(ang) * rad_y - 0.015 * tv) * s * fwd + pleat * 0.5 * fwd
                z = (1.605 - tv * 0.145 + math.sin(tv * math.pi) * 0.025 + abs(tu - 0.5) * 0.020) * s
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
        # 'storm' (Passeur) & 'marsh' (Ombrier): Snug medieval hood enclosing entire cranium & joining shawl seamlessly!
        n_arch = 16
        n_depth = 11
        hood_grid = []
        for j in range(n_depth):
            t = j / (n_depth - 1)  # 0 = overhanging front face rim, 1 = pointed tail at nape
            row = []
            for i in range(n_arch):
                u = i / (n_arch - 1)  # 0 = right collar front, 0.5 = brow peak, 1 = left collar front
                phi = (u - 0.5) * math.pi * 1.56  # sweeps full 280 deg down around cheeks right into collarbone!
                sin_p, cos_p = math.sin(phi), math.cos(phi)
                lower_t = max(0.0, -cos_p)  # >0 on lower cheek/neck edges so they tuck smoothly into shawl!

                if style == "marsh":
                    y_base = (0.148 - t * 0.305) * hs
                    # Crown stays tall & full (strictly > 1.91s over skull!), tapering back into draped peak
                    env_w = (1.0 - 0.58 * (t ** 1.65)) + 0.08 * math.sin(t * math.pi)
                    env_h = (1.0 - 0.42 * (t ** 1.75)) + 0.10 * math.sin(t * math.pi)
                    r_w = 0.122 * env_w * hs
                    r_h = 0.158 * env_h * hs
                    z_center = (1.755 - 0.055 * (t ** 1.4)) * s
                    peak_tip = 0.022 * s * math.exp(-((u - 0.5) / 0.18) ** 2) * (1.0 - t * 0.7)
                    brow_fwd = 0.022 * hs * math.exp(-((u - 0.5) / 0.24) ** 2) * (1.0 - t) ** 1.6
                    brow_drop = -0.026 * s * math.exp(-((u - 0.5) / 0.22) ** 2) * (1.0 - t) ** 2.0
                else:
                    # 'storm': Passeur snug rain-drenched medieval hood (cliff-menhir.jpeg faithful!)
                    y_base = (0.142 - t * 0.295) * hs
                    env_w = (1.0 - 0.52 * (t ** 1.75)) + 0.10 * math.sin(t * math.pi)
                    env_h = (1.0 - 0.34 * (t ** 1.85)) + 0.12 * math.sin(t * math.pi)
                    r_w = 0.116 * env_w * hs
                    r_h = 0.156 * env_h * hs
                    z_center = (1.766 - 0.048 * (t ** 1.45)) * s
                    peak_tip = 0.016 * s * math.exp(-((u - 0.5) / 0.20) ** 2) * (1.0 - t * 0.65)
                    brow_fwd = 0.020 * hs * math.exp(-((u - 0.5) / 0.26) ** 2) * (1.0 - t) ** 1.6
                    brow_drop = -0.028 * s * math.exp(-((u - 0.5) / 0.24) ** 2) * (1.0 - t) ** 2.0

                pleat = math.sin(t * math.pi * 3.5 + u * 6.0) * 0.005 * s * (1.0 - t * 0.5)
                # Tuck lower cheek edges snugly into the collarbone shawl (ZERO floating gap!)
                x = sin_p * r_w * (1.0 - 0.12 * lower_t) * s * rgt
                z = z_center + cos_p * r_h * s + peak_tip + brow_drop + pleat
                # Smoothly anchor bottom hem inside shawl collar at Z=1.555
                if lower_t > 0.0:
                    z = z * (1.0 - lower_t * 0.35) + (1.555 * s) * (lower_t * 0.35)
                z = max(1.535 * s, z)
                y = ((y_base + brow_fwd) * s - lower_t * 0.032 * s * (1.0 - t) + pleat * 0.5) * fwd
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

        # Close rear pointed hood tail cleanly behind nape
        rear_pt = bm.verts.new((0.0, (-0.175 if style != "marsh" else -0.190) * hs * fwd * s, 1.665 * s))
        for i in range(n_arch - 1):
            f = bm.faces.new((hood_grid[-1][i], hood_grid[-1][i + 1], rear_pt))
            f.material_index = 0
            f.smooth = True

    def hood_ao_bias(co, normal):
        inward = (Vector((0.0, 0.02 * fwd * s, 1.73 * s)) - co)
        if inward.length > 1e-4 and normal.dot(inward.normalized()) > 0.22 and co.z > 1.58 * s:
            return 0.28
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
):
    """
    Sculpts an asymmetric sweeping Breton storm-cloak (faithful to cliff-menhir.jpeg!),
    draping cleanly over shoulders (behind shawl with zero poke-through!), pinned by a
    Celtic bronze/gold brooch on the back-left, with billowing cloth folds & SOLIDIFY thickness.
    """
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sw = spec["shoulder_w"]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    n_u = 14
    n_v = 14

    grid = []
    for iv in range(n_v):
        v = iv / (n_v - 1)
        row = []
        for iu in range(n_u):
            u = iu / (n_u - 1)
            u_c = (u - 0.5) * 2.0

            half_w = (0.215 * sw + v * 0.265 + (v ** 2) * 0.08) * s
            sweep_x = -asymmetric_sweep * (v ** 1.35) * s
            x_local = -u_c * half_w + sweep_x

            asym_drop = 0.055 * s * v * (u - 0.3)
            tatter = 0.0
            if tattered and v > 0.72:
                tv = (v - 0.72) / 0.28
                tatter = (
                    math.sin(u * 19.0 + 0.5) * 0.055
                    + math.cos(u * 31.0 - 0.8) * 0.032
                ) * tv * s
            z = (1.495 * (1.0 - v) + hem_z_u * v) * s - asym_drop + tatter

            shoulder_wrap = math.cos(u_c * math.pi * 0.48) * 0.032 * s * (1.0 - min(1.0, v * 3.0))
            billow_back = -(0.165 + 0.145 * v + 0.115 * (v ** 1.7)) * s
            pleat = (
                math.sin(u * math.pi * 5.0 + v * 1.2) * 0.022
                + math.cos(u * math.pi * 9.0 - v * 1.8) * 0.010
            ) * (0.20 + 0.80 * v) * s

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
            u0 = iu / (n_u - 1) * 1.6
            u1 = (iu + 1) / (n_u - 1) * 1.6
            f.loops[0][uv_layer].uv = (u0, v0)
            f.loops[1][uv_layer].uv = (u1, v0)
            f.loops[2][uv_layer].uv = (u1, v1)
            f.loops[3][uv_layer].uv = (u0, v1)

    cloak_obj = finalize_mesh_object(
        name, bm, [mat_cloak],
        subsurf_levels=1,
        solidify_thickness=0.008 * s,
        solidify_offset=0.0,
    )

    bm_c = bmesh.new()
    clasp_pos = Vector((-0.095 * sw * rgt * s, -0.172 * fwd * s, 1.420 * s))
    bmesh.ops.create_cone(
        bm_c, cap_ends=True, cap_tris=False, segments=14,
        radius1=0.042 * s, radius2=0.034 * s, depth=0.014 * s,
        matrix=Matrix.Translation(clasp_pos) @ Euler((math.radians(90 * fwd), 0, math.radians(-18 * rgt))).to_matrix().to_4x4(),
    )
    clasp_obj = finalize_mesh_object(
        f"{name}_Brooch", bm_c, [mat_clasp], subsurf_levels=1, uv_mode="box",
    )
    return cloak_obj, clasp_obj


def create_lamellar_pauldron(name, spec, joints, side, mat_plate, mat_rivet, n_lames=3, heavy=False):
    """Creates contoured overlapping curved 3-lame shoulder armor pauldrons with forged rivets."""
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
        center = ua + arm_dir * (frac * 0.135 * s) + Vector((0.018 * sx * s, 0.0, (0.042 - frac * 0.030) * s))
        r_arc = (0.108 if heavy else 0.092) * (1.0 - frac * 0.12) * s
        w_lame = (0.088 if heavy else 0.074) * s

        n_a = 10
        n_w = 3
        grid = []
        for iw in range(n_w):
            tw = iw / (n_w - 1)  # 0 = inner shoulder, 1 = outer lower edge
            row = []
            for ia in range(n_a):
                ta = ia / (n_a - 1)
                ang = (ta - 0.5) * math.pi * 1.18  # wraps front -> top -> back!
                # Curved dome profile
                dome = math.sin(tw * math.pi) * 0.014 * s
                # Outward lip flare on lower edge of each lame
                lip = 0.010 * s if iw == n_w - 1 else 0.0
                px = center.x + sx * (tw * w_lame * 0.85 + (math.cos(ang) * 0.045 * s + lip))
                py = center.y + math.sin(ang) * r_arc * fwd
                pz = center.z + math.cos(ang) * r_arc * 0.62 - tw * w_lame * 0.65 + dome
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

        # Forged rivets along each lame ridge
        for ang_r in (-0.85, 0.0, 0.85):
            rp = Vector((
                center.x + sx * (0.042 * s + math.cos(ang_r) * 0.052 * s),
                center.y + math.sin(ang_r) * r_arc * 0.94 * fwd,
                center.z + math.cos(ang_r) * r_arc * 0.65 - 0.025 * s,
            ))
            ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.0075 * s, matrix=Matrix.Translation(rp))
            for v in ret["verts"]:
                for f in v.link_faces:
                    f.material_index = 1
                    f.smooth = True

    return finalize_mesh_object(
        name, bm, [mat_plate, mat_rivet],
        subsurf_levels=1,
        solidify_thickness=0.009 * s,
        solidify_offset=0.5,
    )


def create_waist_belt_and_buckle(name, spec, joints, mat_belt, mat_buckle, z_u=1.035, thick=0.032):
    """Creates a thick contoured waist belt with embossed buckle & optional side pouch."""
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    ww = spec["waist_w"]
    cd = spec["chest_d"]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    n_seg = 24
    rx = (0.168 * ww + 0.018) * s
    ryf = (0.126 * cd + 0.018) * s
    ryb = (0.124 * cd + 0.018) * s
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

    # Forged rectangular belt buckle at front center
    bpos = Vector((0.0, (ryf + 0.014 * s) * fwd, z_u * s))
    ret = bmesh.ops.create_cube(
        bm, size=1.0,
        matrix=Matrix.Translation(bpos) @ Matrix.Diagonal((0.068 * s, 0.024 * s, thick * 1.45 * s, 1.0)),
    )
    for v in ret["verts"]:
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True

    return finalize_mesh_object(
        name, bm, [mat_belt, mat_buckle],
        subsurf_levels=1, solidify_thickness=0.012 * s, solidify_offset=0.5,
    )


# =============================================================================
# 3. ALL 5 ICONIC CHARACTER OUTFIT & WEAPON SCULPTORS
# =============================================================================

def equip_garde_menhir(spec, joints, mats, arm_obj):
    """
    GARDE-MENHIR (1.92m):
      - Forged-iron Breton/Norse Ridge War-Helm (SubSurf dome, riveted ridge crest,
        forged nasal guard, curved hinged cheek-guards, brooding dark brow shadow)
      - Thick sculpted dark-chestnut braided beard + swept side hair braids
      - Organic 36-tuft shaggy wolf-pelt mantle draped over wide 3-lame dark-steel pauldrons
      - Riveted espresso-umber leather brigandine + heavy belt + satchel + 4 articulated war-tassets
      - Fur-trimmed bracer & war-boot cuffs + scabbarded left-hip short-sword
      - Asymmetric sweeping war-cloak + sculpted beveled flanged Runic Warhammer (WeaponSocket)
    """
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sw, cw, cd, ww, hw, hs = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["head_scale"],
    )

    # 1. Forged-Iron Breton/Norse Ridge War-Helm (Head)
    bm_h = bmesh.new()
    uv_h = bm_h.loops.layers.uv.new("UVMap")
    # SubSurf anatomical helm dome (slightly taller & wider than cranium)
    helm_rings_spec = [
        (1.750, 0.099, 0.114, 0.122, 0.008),
        (1.785, 0.103, 0.118, 0.126, 0.006),
        (1.832, 0.097, 0.112, 0.118, 0.004),
        (1.872, 0.075, 0.086, 0.090, 0.002),
        (1.898, 0.036, 0.042, 0.044, 0.000),
    ]
    n_h = 20
    hrings = []
    for zi, (zu, rxu, ryfu, rybu, yo) in enumerate(helm_rings_spec):
        ring = []
        for k in range(n_h):
            ang = (k / n_h) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            # Flared brow brim & slight back neck-guard flare on bottom ring
            brim = 1.07 if zi == 0 else 1.0
            z_drop = -0.028 * s * max(0.0, -sa) if zi == 0 else 0.0
            # Slight pointed Viking/Breton spangenhelm brow dip at front center
            brow_dip = -0.012 * s * max(0.0, sa) ** 3 if zi == 0 else 0.0
            x = ca * rxu * hs * brim * s * rgt
            y = (sa * (ryfu if sa >= 0 else rybu) * hs * brim * s + yo * s) * fwd
            ring.append(bm_h.verts.new((x, y, zu * s + z_drop + brow_dip)))
        hrings.append(ring)

    for zi in range(len(hrings) - 1):
        r0, r1 = hrings[zi], hrings[zi + 1]
        for k in range(n_h):
            kn = (k + 1) % n_h
            f = bm_h.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.material_index = 0
            f.smooth = True
    h_apex = bm_h.verts.new((0.0, 0.0, 1.912 * s))
    for k in range(n_h):
        kn = (k + 1) % n_h
        f = bm_h.faces.new((hrings[-1][k], hrings[-1][kn], h_apex))
        f.material_index = 0
        f.smooth = True

    # Raised beveled central iron ridge crest from brow over crown to nape!
    crest_pts = _catmull_rom_sample([
        (0.0, 0.122 * hs * fwd * s, 1.758 * s),
        (0.0, 0.118 * hs * fwd * s, 1.845 * s),
        (0.0, 0.005 * fwd * s, 1.926 * s),
        (0.0, -0.116 * hs * fwd * s, 1.850 * s),
        (0.0, -0.132 * hs * fwd * s, 1.735 * s),
    ], 16)
    _add_tube_to_bm(bm_h, crest_pts, [0.016 * s] * len(crest_pts), n_seg=6, oval_b=0.65, mat_index=1, uv_layer=uv_h)

    # Riveted brow band around helm rim
    brow_pts = [
        Vector((math.cos(k / 20.0 * 2.0 * math.pi) * 0.106 * hs * s * rgt,
                (math.sin(k / 20.0 * 2.0 * math.pi) * 0.123 * hs + 0.007) * s * fwd,
                1.762 * s))
        for k in range(21)
    ]
    _add_tube_to_bm(bm_h, brow_pts, [0.011 * s] * len(brow_pts), n_seg=6, mat_index=1, cap_start=False, cap_end=False)

    # Prominent Forged Nasal Guard extending down nose bridge!
    nasal_pts = _catmull_rom_sample([
        (0.0, 0.124 * hs * fwd * s, 1.768 * s),
        (0.0, 0.132 * hs * fwd * s, 1.725 * s),
        (0.0, 0.128 * hs * fwd * s, 1.688 * s),
    ], 8)
    _add_tube_to_bm(
        bm_h, nasal_pts,
        [0.016 * s, 0.013 * s, 0.012 * s, 0.012 * s, 0.013 * s, 0.015 * s, 0.016 * s, 0.013 * s],
        n_seg=6, oval_b=0.42, mat_index=1,
    )

    # Curved Hinged Cheek-Guards flanking jaw & beard!
    for side in (-1.0, 1.0):
        sx = side * rgt
        cg_pts = _catmull_rom_sample([
            (sx * 0.104 * hs * s, 0.025 * fwd * s, 1.752 * s),
            (sx * 0.098 * hs * s, 0.056 * fwd * s, 1.698 * s),
            (sx * 0.072 * hs * s, 0.088 * fwd * s, 1.648 * s),
        ], 8)
        _add_tube_to_bm(
            bm_h, cg_pts,
            [0.028 * s, 0.032 * s, 0.034 * s, 0.033 * s, 0.030 * s, 0.026 * s, 0.022 * s, 0.016 * s],
            n_seg=8, oval_b=0.35, mat_index=0,
        )

    # Forged rivets around brow band & crest
    for k in range(10):
        ang = (k / 10.0) * 2.0 * math.pi
        rp = Vector((math.cos(ang) * 0.112 * hs * s * rgt, (math.sin(ang) * 0.128 * hs + 0.007) * s * fwd, 1.762 * s))
        ret = bmesh.ops.create_icosphere(bm_h, subdivisions=1, radius=0.006 * s, matrix=Matrix.Translation(rp))
        for v in ret["verts"]:
            for f in v.link_faces:
                f.material_index = 2
                f.smooth = True

    helm_obj = finalize_mesh_object(
        "Garde_WarHelm", bm_h, [mats["forged_iron"], mats["dark_steel"], mats["antique_gold"]],
        subsurf_levels=1, solidify_thickness=0.006 * s, solidify_offset=0.3, uv_mode="cylindrical",
    )
    bind_and_weight_mesh(helm_obj, arm_obj, joints, rigid_bone="Head")

    # Sculpted nose bridge & furrowed dark brows tucked beneath the nasal guard & brow rim
    bm_gf = bmesh.new()
    _add_tube_to_bm(bm_gf, _catmull_rom_sample([
        (0.0, 0.104 * hs * fwd * s, 1.762 * s),
        (0.0, 0.120 * hs * fwd * s, 1.724 * s),
        (0.0, 0.114 * hs * fwd * s, 1.706 * s),
    ], 6), [0.009 * s, 0.011 * s, 0.012 * s, 0.013 * s, 0.012 * s, 0.008 * s], n_seg=6, mat_index=0)
    for side in (-1.0, 1.0):
        sx = side * rgt
        _add_tube_to_bm(bm_gf, _catmull_rom_sample([
            (sx * 0.014 * hs * s, 0.106 * hs * fwd * s, 1.766 * s),
            (sx * 0.038 * hs * s, 0.104 * hs * fwd * s, 1.770 * s),
            (sx * 0.060 * hs * s, 0.088 * hs * fwd * s, 1.762 * s),
        ], 6), [0.008 * s] * 6, n_seg=5, mat_index=1)
        # Subtle recessed dark eyes deep in shadow under brow (NO white cartoon spheres!)
        ret_ge = bmesh.ops.create_icosphere(bm_gf, subdivisions=1, radius=0.0085 * s, matrix=Matrix.Translation((sx * 0.032 * hs * s, 0.092 * hs * fwd * s, 1.748 * s)))
        for v in ret_ge["verts"]:
            for f in v.link_faces:
                f.material_index = 2
                f.smooth = True
    gface_obj = finalize_mesh_object("Garde_FaceDetails", bm_gf, [mats["grizzled_skin"], mats["hair_chestnut"], mats["hood_void"]], subsurf_levels=1, uv_mode="box")
    bind_and_weight_mesh(gface_obj, arm_obj, joints, rigid_bone="Head")

    # 2. Full Lush Dark-Chestnut Beard + Twin Braided Chin-Plaits + Swept Side Hair Braids!
    bm_b = bmesh.new()
    beard_strands = [
        # Lush central beard volume covering chin & upper neck
        ([Vector((0.0, 0.098 * fwd * s, 1.675 * s)), Vector((0.0, 0.118 * fwd * s, 1.615 * s)), Vector((0.0, 0.108 * fwd * s, 1.545 * s)), Vector((0.0, 0.092 * fwd * s, 1.485 * s))], [0.048, 0.046, 0.034, 0.014], 0),
        # Full cheek-beard filling right up to the iron cheek-guards!
        ([Vector((0.064 * rgt * s, 0.068 * fwd * s, 1.695 * s)), Vector((0.056 * rgt * s, 0.094 * fwd * s, 1.635 * s)), Vector((0.028 * rgt * s, 0.104 * fwd * s, 1.575 * s))], [0.032, 0.034, 0.024], 0),
        ([Vector((-0.064 * rgt * s, 0.068 * fwd * s, 1.695 * s)), Vector((-0.056 * rgt * s, 0.094 * fwd * s, 1.635 * s)), Vector((-0.028 * rgt * s, 0.104 * fwd * s, 1.575 * s))], [0.032, 0.034, 0.024], 0),
        # Twin twisted chin-braids with bronze clasp rings!
        ([Vector((0.036 * rgt * s, 0.096 * fwd * s, 1.658 * s)), Vector((0.046 * rgt * s, 0.112 * fwd * s, 1.592 * s)), Vector((0.042 * rgt * s, 0.102 * fwd * s, 1.518 * s)), Vector((0.032 * rgt * s, 0.092 * fwd * s, 1.452 * s))], [0.026, 0.022, 0.017, 0.008], 1),
        ([Vector((-0.036 * rgt * s, 0.096 * fwd * s, 1.658 * s)), Vector((-0.046 * rgt * s, 0.112 * fwd * s, 1.592 * s)), Vector((-0.042 * rgt * s, 0.102 * fwd * s, 1.518 * s)), Vector((-0.032 * rgt * s, 0.092 * fwd * s, 1.452 * s))], [0.026, 0.022, 0.017, 0.008], 1),
        # Thick sweeping mustache
        ([Vector((0.0, 0.112 * fwd * s, 1.682 * s)), Vector((0.038 * rgt * s, 0.106 * fwd * s, 1.670 * s)), Vector((0.068 * rgt * s, 0.088 * fwd * s, 1.642 * s))], [0.018, 0.017, 0.011], 0),
        ([Vector((0.0, 0.112 * fwd * s, 1.682 * s)), Vector((-0.038 * rgt * s, 0.106 * fwd * s, 1.670 * s)), Vector((-0.068 * rgt * s, 0.088 * fwd * s, 1.642 * s))], [0.018, 0.017, 0.011], 0),
    ]
    for side in (-1.0, 1.0):
        sx = side * rgt
        beard_strands.append((
            [Vector((sx * 0.082 * s, -0.020 * fwd * s, 1.725 * s)),
             Vector((sx * 0.104 * s, -0.048 * fwd * s, 1.645 * s)),
             Vector((sx * 0.114 * s, -0.055 * fwd * s, 1.560 * s)),
             Vector((sx * 0.106 * s, -0.045 * fwd * s, 1.495 * s))],
            [0.024, 0.021, 0.016, 0.008], 1,
        ))
        beard_strands.append((
            [Vector((sx * 0.042 * s, -0.088 * fwd * s, 1.720 * s)),
             Vector((sx * 0.054 * s, -0.108 * fwd * s, 1.630 * s)),
             Vector((sx * 0.050 * s, -0.115 * fwd * s, 1.545 * s))],
            [0.028, 0.025, 0.015], 0,
        ))

    for ctrl, rads, is_braid in beard_strands:
        pts = _catmull_rom_sample(ctrl, 10)
        rs = [
            (rads[min(len(rads) - 1, int(i / 9.0 * (len(rads) - 1)))] * s)
            for i in range(10)
        ]
        _add_tube_to_bm(
            bm_b, pts, rs, n_seg=7, mat_index=0,
            twist_rate=(10.0 if is_braid else 2.5),
            flute_amp=(0.18 if is_braid else 0.08),
            flute_freq=3 if is_braid else 5,
        )
        if is_braid:
            bp = pts[-3]
            ret = bmesh.ops.create_cone(
                bm_b, cap_ends=True, segments=10,
                radius1=rs[-3] * 1.25, radius2=rs[-3] * 1.25, depth=0.018 * s,
                matrix=Matrix.Translation(bp),
            )
            for v in ret["verts"]:
                for f in v.link_faces:
                    f.material_index = 1
                    f.smooth = True

    beard_obj = finalize_mesh_object(
        "Garde_BraidedBeard", bm_b, [mats["hair_chestnut"], mats["antique_gold"]],
        subsurf_levels=1, uv_mode="cylindrical",
    )
    bind_and_weight_mesh(beard_obj, arm_obj, joints, domain="HEAD")

    # 3. Continuous Riveted Espresso-Umber Leather Brigandine + Articulated War-Tassets!
    brig_stations = [
        (0.700, 0.228 * hw, 0.168 * cd, 0.172 * cd, 0.000, 1.0),
        (0.840, 0.205 * hw, 0.150 * cd, 0.156 * cd, 0.000, 0.7),
        (0.960, 0.184 * hw, 0.132 * cd, 0.138 * cd, 0.002, 0.4),
        (1.055, 0.168 * ww, 0.124 * cd, 0.122 * cd, 0.004, 0.3),
        (1.195, 0.184 * cw, 0.138 * cd, 0.130 * cd, 0.004, 0.3),
        (1.335, 0.202 * cw, 0.148 * cd, 0.138 * cd, 0.000, 0.2),
        (1.445, 0.214 * sw, 0.140 * cd, 0.134 * cd, -0.004, 0.2),
        (1.510, 0.172 * sw, 0.114 * cd, 0.118 * cd, -0.005, 0.1),
    ]
    brig_obj = create_sculpted_garment(
        "Garde_Brigandine", spec, joints, mats["oiled_brigandine"],
        brig_stations, n_seg=24, fold_amp=0.006, open_front_angle=0.14,
        solidify=0.013, subsurf=1, domain="COAT_SKIRT",
    )
    bind_and_weight_mesh(brig_obj, arm_obj, joints, domain="COAT_SKIRT")

    # 4 Articulated Overlapping Layered Leather War-Tassets framing thighs (dolmen-combat.jpeg!)
    for side in (-1.0, 1.0):
        sx = side * rgt
        tag = "R" if side > 0 else "L"
        bm_t = bmesh.new()
        for panel_ang, y_push in ((0.42, 0.03), (-0.38, -0.03)):
            n_u, n_v = 6, 5
            grid = []
            for iv in range(n_v):
                tv = iv / (n_v - 1)
                row = []
                for iu in range(n_u):
                    tu = iu / (n_u - 1)
                    ang = panel_ang + (tu - 0.5) * 0.72
                    rad = (0.195 * hw + tv * 0.038) * s
                    px = sx * (0.045 * s + math.cos(ang) * rad * 0.85)
                    py = (math.sin(ang) * rad + y_push * s) * fwd
                    pz = (0.985 - tv * 0.345) * s
                    row.append(bm_t.verts.new((px, py, pz)))
                grid.append(row)
            for iv in range(n_v - 1):
                for iu in range(n_u - 1):
                    f = bm_t.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
                    f.material_index = 0
                    f.smooth = True
            for iu in range(1, n_u - 1):
                rp = grid[-2][iu].co + Vector((0.006 * sx * s, 0.008 * fwd * s, 0))
                ret = bmesh.ops.create_icosphere(bm_t, subdivisions=1, radius=0.007 * s, matrix=Matrix.Translation(rp))
                for v in ret["verts"]:
                    for f in v.link_faces:
                        f.material_index = 1
                        f.smooth = True
        tas_obj = finalize_mesh_object(
            f"Garde_Tasset_{tag}", bm_t, [mats["oiled_brigandine"], mats["antique_gold"]],
            subsurf_levels=1, solidify_thickness=0.011 * s, uv_mode="box",
        )
        bind_and_weight_mesh(tas_obj, arm_obj, joints, domain=f"TASSET_{tag}")

    belt_obj = create_waist_belt_and_buckle("Garde_Belt", spec, joints, mats["dark_leather"], mats["forged_iron"], z_u=1.02, thick=0.052)
    bind_and_weight_mesh(belt_obj, arm_obj, joints, rigid_bone="Hips")

    # 4. Wide Contoured Overlapping 3-Lame Dark-Steel Pauldrons!
    for side in (-1.0, 1.0):
        tag = "R" if side > 0 else "L"
        p_obj = create_lamellar_pauldron(
            f"Garde_Pauldron_{tag}", spec, joints, side,
            mats["dark_steel"], mats["antique_gold"], n_lames=3, heavy=True,
        )
        bind_and_weight_mesh(p_obj, arm_obj, joints, domain=f"PAULDRON_{tag}")

    # 5. Imposing Heroic Multi-Tuft Shaggy Wolf-Pelt Mantle draped across broad shoulders & upper back!
    bm_f = bmesh.new()
    fur_rings = [
        (1.275, 0.295 * sw, 0.175, 0.228, -0.028),
        (1.385, 0.292 * sw, 0.185, 0.218, -0.022),
        (1.495, 0.252 * sw, 0.168, 0.186, -0.012),
        (1.568, 0.152 * hs, 0.138, 0.148, -0.002),
    ]
    n_f = 22
    fr_v = []
    for fi, (zu, rxu, ryfu, rybu, yo) in enumerate(fur_rings):
        row = []
        for k in range(n_f):
            ang = (k / n_f) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            shag = (math.sin(ang * 9.0 + fi) * 0.018 + math.cos(ang * 15.0) * 0.010) * s
            z_shag = (-0.075 * max(0.0, -sa) - 0.032 * max(0.0, sa)) * s * (1.0 - fi / 3.0)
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

    # 38 overlapping curved shaggy wolf-fur locks cascading over shoulders, chest & upper back!
    for ti in range(38):
        ang = (ti / 38.0) * 2.0 * math.pi
        ca, sa = math.cos(ang), math.sin(ang)
        tier = ti % 2
        z_top = (1.555 - tier * 0.065) * s
        drop = (0.215 + 0.115 * max(0.0, -sa) + 0.045 * math.sin(ti * 2.3)) * s
        r0 = (0.165 + tier * 0.075) * sw * s
        r1 = r0 + (0.088 + 0.045 * max(0.0, -sa)) * s
        ry0 = (0.145 if sa >= 0 else 0.165) * s
        ry1 = ry0 + (0.065 if sa >= 0 else 0.098) * s
        swirl = math.sin(ti * 1.9) * 0.024 * s
        pts = _catmull_rom_sample([
            (ca * r0 * rgt, sa * ry0 * fwd, z_top),
            ((ca * (r0 + r1) * 0.52 + swirl) * rgt, (sa * (ry0 + ry1) * 0.52 - 0.015 * s) * fwd, z_top - drop * 0.45),
            ((ca * r1 + swirl * 1.6) * rgt, (sa * ry1 - 0.025 * s) * fwd, z_top - drop),
        ], 6)
        _add_tube_to_bm(
            bm_f, pts,
            [0.028 * s, 0.030 * s, 0.028 * s, 0.022 * s, 0.014 * s, 0.005 * s],
            n_seg=6, oval_b=0.58, mat_index=0,
        )

    pelt_obj = finalize_mesh_object(
        "Garde_WolfPeltMantle", bm_f, [mats["wolf_pelt"]],
        subsurf_levels=0, solidify_thickness=0.012 * s, uv_mode="cylindrical",
    )
    bind_and_weight_mesh(pelt_obj, arm_obj, joints, domain="TORSO_ARMOR")

    # 6. Fur-Trimmed War-Boot Cuffs + Left-Hip Scabbarded Short-Sword!
    for side in (-1.0, 1.0):
        tag = "R" if side > 0 else "L"
        hx = joints[f"th_{tag}"].x * 1.03
        bm_fc = bmesh.new()
        pts_ring = [
            Vector((hx + math.cos(k / 14.0 * 2.0 * math.pi) * 0.082 * spec["limb_r"] * s * rgt,
                    math.sin(k / 14.0 * 2.0 * math.pi) * 0.086 * spec["limb_r"] * s * fwd,
                    (0.405 + 0.008 * math.sin(k * 2.5)) * s))
            for k in range(15)
        ]
        _add_tube_to_bm(bm_fc, pts_ring, [0.024 * s] * len(pts_ring), n_seg=7, mat_index=0, cap_start=False, cap_end=False)
        fc_obj = finalize_mesh_object(f"Garde_BootFur_{tag}", bm_fc, [mats["wolf_pelt"]], subsurf_levels=0)
        bind_and_weight_mesh(fc_obj, arm_obj, joints, rigid_bone=f"Shin_{tag}")

    # Left-Hip Short-Sword in Scabbard (dolmen-combat.jpeg!)
    bm_sw = bmesh.new()
    hip_l = Vector((-0.205 * hw * rgt * s, -0.025 * fwd * s, 0.945 * s))
    sw_dir = Vector((-0.18 * rgt, -0.68 * fwd, -0.71)).normalized()
    scab_pts = [hip_l - sw_dir * (0.04 * s), hip_l + sw_dir * (0.56 * s)]
    _add_tube_to_bm(bm_sw, scab_pts, [0.026 * s, 0.014 * s], n_seg=8, oval_b=0.48, mat_index=0)
    hilt_pts = [hip_l - sw_dir * (0.04 * s), hip_l - sw_dir * (0.20 * s)]
    _add_tube_to_bm(bm_sw, hilt_pts, [0.015 * s, 0.014 * s], n_seg=8, mat_index=1)
    cg_perp = Vector((0.0, 0.0, 1.0)).cross(sw_dir).normalized()
    _add_tube_to_bm(bm_sw, [hip_l - sw_dir * (0.045 * s) - cg_perp * (0.075 * s), hip_l - sw_dir * (0.045 * s) + cg_perp * (0.075 * s)], [0.011 * s, 0.011 * s], n_seg=6, mat_index=2)
    hip_sw_obj = finalize_mesh_object("Garde_HipSword", bm_sw, [mats["dark_leather"], mats["weathered_wood"], mats["forged_iron"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(hip_sw_obj, arm_obj, joints, rigid_bone="Hips")

    # 7. Asymmetric Heavy War-Cloak
    cloak_obj, clasp_obj = create_sweeping_cloak(
        "Garde_WarCloak", spec, joints, mats["garde_cloak"], mats["antique_gold"],
        asymmetric_sweep=0.22, tattered=False, hem_z_u=0.28,
    )
    bind_and_weight_mesh(cloak_obj, arm_obj, joints, domain="CLOAK")
    bind_and_weight_mesh(clasp_obj, arm_obj, joints, rigid_bone="Chest")

    # 8. Sculpted Beveled Flanged Iron Runic Warhammer (held naturally forward-downward in Idle!)
    bm_w = bmesh.new()
    grip = joints["weapon_socket"]
    # Rest A-pose forward-downward grip axis -> projects heroically forward-low in Idle, sweeps overhead in Attack!
    w_axis = Vector((0.26 * rgt, 0.72 * fwd, -0.64)).normalized()
    w_side = Vector((0.0, 0.0, 1.0)).cross(w_axis).normalized()
    w_up = w_axis.cross(w_side).normalized()

    haft_pts = [grip - w_axis * (0.26 * s), grip, grip + w_axis * (0.42 * s), grip + w_axis * (0.72 * s)]
    _add_tube_to_bm(bm_w, haft_pts, [0.018 * s, 0.017 * s, 0.020 * s, 0.023 * s], n_seg=10, mat_index=0)
    _add_tube_to_bm(bm_w, [grip - w_axis * (0.12 * s), grip + w_axis * (0.12 * s)], [0.021 * s, 0.021 * s], n_seg=10, mat_index=1)
    ret_pom = bmesh.ops.create_icosphere(bm_w, subdivisions=1, radius=0.026 * s, matrix=Matrix.Translation(grip - w_axis * (0.28 * s)))
    for v in ret_pom["verts"]:
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True

    # Sleek, lethal beveled flanged Runic Warhammer head (dolmen-combat.jpeg proportions!)
    head_c = grip + w_axis * (0.69 * s)
    h_rot = Matrix((w_side, w_axis, w_up)).transposed().to_4x4()
    h_mat = Matrix.Translation(head_c) @ h_rot
    ret_hb = bmesh.ops.create_cube(bm_w, size=1.0, matrix=h_mat @ Matrix.Diagonal((0.116 * s, 0.124 * s, 0.228 * s, 1.0)))
    for v in ret_hb["verts"]:
        for f in v.link_faces:
            f.material_index = 3
            f.smooth = True
    ret_bev = bmesh.ops.bevel(bm_w, geom=list(set(e for v in ret_hb["verts"] for e in v.link_edges)), offset=0.014 * s, segments=2, affect="EDGES")
    for f in ret_bev["faces"]:
        f.material_index = 3
        f.smooth = True
    for end_s in (-1.0, 1.0):
        fm = Matrix.Translation(head_c + w_up * (end_s * 0.114 * s)) @ h_rot @ Matrix.Diagonal((0.136 * s, 0.144 * s, 0.036 * s, 1.0))
        ret_f = bmesh.ops.create_cube(bm_w, size=1.0, matrix=fm)
        for v in ret_f["verts"]:
            for f in v.link_faces:
                f.material_index = 2
                f.smooth = True
        ret_fb = bmesh.ops.bevel(bm_w, geom=list(set(e for v in ret_f["verts"] for e in v.link_edges)), offset=0.008 * s, segments=1, affect="EDGES")
        for f in ret_fb["faces"]:
            f.material_index = 2
            f.smooth = True
    # Glowing Recessed Pale-Cyan Celtic Diamond Runes on BOTH side faces of hammerhead!
    for side_s in (-1.0, 1.0):
        rc = head_c + w_side * (side_s * 0.060 * s)
        for ang_d in (0.0, 0.5 * math.pi, math.pi, 1.5 * math.pi):
            p0 = rc + w_axis * (math.cos(ang_d) * 0.038 * s) + w_up * (math.sin(ang_d) * 0.056 * s)
            p1 = rc + w_axis * (math.cos(ang_d + 0.5 * math.pi) * 0.038 * s) + w_up * (math.sin(ang_d + 0.5 * math.pi) * 0.056 * s)
            _add_tube_to_bm(bm_w, [p0, p1], [0.0062 * s, 0.0062 * s], n_seg=6, mat_index=4)
        ret_rc = bmesh.ops.create_icosphere(bm_w, subdivisions=1, radius=0.011 * s, matrix=Matrix.Translation(rc))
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
    PASSEUR D'ÉCUME (1.86m — faithful to Gemini_Generated_Gif.gif & cliff-menhir.jpeg!):
      - Deep rain-drenched sculpted medieval storm-hood + high upturned maritime storm-collar
        + wrapped salt-stained wool face-scarf across nose & jaw
      - Continuous double-breasted dark slate-navy wet oilskin longcoat with flared split
        coat-tails & tarnished brass buttons
      - 3-lame weathered leather pauldrons + crossed leather chest baldric + knotted coiled
        hemp rope sash + hanging brass nautical astrolabe
      - Asymmetric sweeping storm-cloak with circular bronze Celtic brooch
      - Permanent barbed iron whaling harpoon strapped diagonally on back (Chest)
      - Toggleable BackWeaponMesh (angled scabbard + saber hilt on BackWeaponSocket)
      - Ornate curved steel boarding saber with swept brass basket-hilt (WeaponMesh on WeaponSocket)
    """
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sw, cw, cd, ww, hw, hs = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["head_scale"],
    )

    # 1. Deep Rain-Drenched Sculpted Storm-Hood (heavy dark slate-navy storm cloth!)
    hood_obj = create_draped_hood("Passeur_StormHood", spec, joints, mats["storm_cloak"], mats["hood_void"], style="storm")
    bind_and_weight_mesh(hood_obj, arm_obj, joints, domain="HOOD")

    # Subtle furrowed dark brows & deep-set shadowed eyes peering above the wrapped face-scarf!
    bm_pf = bmesh.new()
    for side in (-1.0, 1.0):
        sx = side * rgt
        _add_tube_to_bm(bm_pf, _catmull_rom_sample([
            (sx * 0.014 * hs * s, 0.108 * hs * fwd * s, 1.770 * s),
            (sx * 0.036 * hs * s, 0.105 * hs * fwd * s, 1.776 * s),
            (sx * 0.058 * hs * s, 0.090 * hs * fwd * s, 1.768 * s),
        ], 6), [0.0068 * s] * 6, n_seg=5, mat_index=0)
        ret_pe = bmesh.ops.create_icosphere(bm_pf, subdivisions=1, radius=0.0085 * s, matrix=Matrix.Translation((sx * 0.031 * hs * s, 0.094 * hs * fwd * s, 1.752 * s)))
        for v in ret_pe["verts"]:
            for f in v.link_faces:
                f.material_index = 1
                f.smooth = True
    pface_obj = finalize_mesh_object("Passeur_FaceDetails", bm_pf, [mats["hair_dark"], mats["hood_void"]], subsurf_levels=1, uv_mode="box")
    bind_and_weight_mesh(pface_obj, arm_obj, joints, rigid_bone="Head")

    # 2. High Upturned Maritime Storm-Collar & Wrapped Salt-Stained Wool Face-Scarf!
    bm_sc = bmesh.new()
    scarf_rings = [
        (1.565, 0.106 * hs, 0.114 * hs, 0.102 * hs, 0.008),
        (1.615, 0.098 * hs, 0.115 * hs, 0.098 * hs, 0.012),
        (1.665, 0.095 * hs, 0.118 * hs, 0.092 * hs, 0.015),
        (1.716, 0.092 * hs, 0.116 * hs, 0.088 * hs, 0.016),
    ]
    n_sc = 20
    sc_v = []
    for si, (zu, rxu, ryfu, rybu, yo) in enumerate(scarf_rings):
        row = []
        for k in range(n_sc):
            ang = (k / n_sc) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            z_rise = 0.022 * s * max(0.0, sa) ** 1.6 if si >= 2 else 0.0
            fold = math.sin(ang * 4.0 + si * 1.4) * 0.005 * s
            x = ca * (rxu * s + fold) * rgt
            y = (sa * ((ryfu if sa >= 0 else rybu) * s + fold) + yo * s) * fwd
            row.append(bm_sc.verts.new((x, y, zu * s + z_rise)))
        sc_v.append(row)
    for si in range(len(sc_v) - 1):
        for k in range(n_sc):
            kn = (k + 1) % n_sc
            f = bm_sc.faces.new((sc_v[si][k], sc_v[si][kn], sc_v[si + 1][kn], sc_v[si + 1][k]))
            f.material_index = 0
            f.smooth = True
    tail_pts = _catmull_rom_sample([
        (0.032 * rgt * s, 0.112 * fwd * s, 1.590 * s),
        (0.050 * rgt * s, 0.145 * fwd * s, 1.495 * s),
        (0.028 * rgt * s, 0.152 * fwd * s, 1.380 * s),
    ], 8)
    _add_tube_to_bm(bm_sc, tail_pts, [0.024 * s, 0.026 * s, 0.028 * s, 0.028 * s, 0.026 * s, 0.024 * s, 0.020 * s, 0.015 * s], n_seg=8, oval_b=0.38, mat_index=0)
    scarf_obj = finalize_mesh_object(
        "Passeur_FaceScarf", bm_sc, [mats["salt_wool"]],
        subsurf_levels=1, solidify_thickness=0.008 * s, uv_mode="cylindrical",
    )
    bind_and_weight_mesh(scarf_obj, arm_obj, joints, domain="HOOD")

    # 3. Continuous Tailored Double-Breasted Slate-Navy Oilskin Longcoat (flared split coat-tails!)
    coat_stations = [
        (0.360, 0.295 * hw, 0.215 * cd, 0.245 * cd, -0.012, 1.35),
        (0.560, 0.258 * hw, 0.188 * cd, 0.205 * cd, -0.008, 1.05),
        (0.760, 0.222 * hw, 0.162 * cd, 0.174 * cd, -0.004, 0.80),
        (0.950, 0.182 * hw, 0.134 * cd, 0.140 * cd, 0.000, 0.45),
        (1.060, 0.162 * ww, 0.122 * cd, 0.120 * cd, 0.004, 0.30),
        (1.220, 0.180 * cw, 0.136 * cd, 0.130 * cd, 0.004, 0.30),
        (1.370, 0.198 * cw, 0.144 * cd, 0.136 * cd, 0.000, 0.25),
        (1.485, 0.205 * sw, 0.132 * cd, 0.132 * cd, -0.004, 0.20),
        (1.565, 0.125 * hs, 0.124 * hs, 0.122 * hs, 0.002, 0.25),  # High upturned maritime storm-collar!
    ]
    coat_obj = create_sculpted_garment(
        "Passeur_OilskinLongcoat", spec, joints, mats["wet_oilskin"],
        coat_stations, n_seg=24, fold_amp=0.009, open_front_angle=0.28,
        solidify=0.012, subsurf=1, domain="COAT_SKIRT",
    )
    bind_and_weight_mesh(coat_obj, arm_obj, joints, domain="COAT_SKIRT")

    # Twin rows of tarnished brass double-breasted buttons + Crossed Leather Chest Baldric!
    bm_acc = bmesh.new()
    for row_s in (-1.0, 1.0):
        for zi in range(5):
            z_b = (1.13 + zi * 0.072) * s
            x_b = row_s * 0.056 * rgt * s
            y_b = (0.142 * cd + 0.008) * fwd * s
            ret = bmesh.ops.create_icosphere(bm_acc, subdivisions=1, radius=0.0085 * s, matrix=Matrix.Translation((x_b, y_b, z_b)))
            for v in ret["verts"]:
                for f in v.link_faces:
                    f.material_index = 1
                    f.smooth = True
    baldric_pts = _catmull_rom_sample([
        (0.145 * sw * rgt * s, 0.055 * fwd * s, 1.495 * s),
        (0.055 * rgt * s, 0.155 * cd * fwd * s, 1.320 * s),
        (-0.085 * rgt * s, 0.148 * cd * fwd * s, 1.135 * s),
        (-0.175 * hw * rgt * s, 0.045 * fwd * s, 0.995 * s),
        (-0.145 * hw * rgt * s, -0.135 * fwd * s, 1.040 * s),
        (0.010 * rgt * s, -0.155 * fwd * s, 1.265 * s),
        (0.140 * sw * rgt * s, -0.095 * fwd * s, 1.470 * s),
    ], 24)
    _add_tube_to_bm(bm_acc, baldric_pts, [0.022 * s] * len(baldric_pts), n_seg=8, oval_b=0.32, mat_index=0)
    acc_obj = finalize_mesh_object("Passeur_BaldricButtons", bm_acc, [mats["dark_leather"], mats["antique_gold"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(acc_obj, arm_obj, joints, domain="TORSO_ARMOR")

    # 4. 3-Lame Weathered Leather Pauldrons (matching cliff-menhir.jpeg!)
    for side in (-1.0, 1.0):
        tag = "R" if side > 0 else "L"
        p_obj = create_lamellar_pauldron(
            f"Passeur_LeatherPauldron_{tag}", spec, joints, side,
            mats["oiled_brigandine"], mats["antique_gold"], n_lames=3, heavy=False,
        )
        bind_and_weight_mesh(p_obj, arm_obj, joints, domain=f"PAULDRON_{tag}")

    # 5. Knotted Coiled Hemp Rope Waist Sash + Hanging Brass Nautical Astrolabe!
    bm_rp = bmesh.new()
    for wrap_i in range(2):
        zw = (1.015 + wrap_i * 0.026) * s
        rpts = [
            Vector((math.cos(k / 24.0 * 2.0 * math.pi) * (0.178 * ww + 0.016) * s * rgt,
                    (math.sin(k / 24.0 * 2.0 * math.pi) * (0.138 * cd + 0.016) + 0.004) * s * fwd,
                    zw + math.sin(k / 24.0 * 6.0 * math.pi) * 0.004 * s))
            for k in range(25)
        ]
        _add_tube_to_bm(bm_rp, rpts, [0.015 * s] * len(rpts), n_seg=7, mat_index=0, twist_rate=16.0, flute_amp=0.14, flute_freq=3, cap_start=False, cap_end=False)
    knot_p = Vector((-0.115 * ww * rgt * s, 0.132 * cd * fwd * s, 1.015 * s))
    ret_k = bmesh.ops.create_icosphere(bm_rp, subdivisions=1, radius=0.028 * s, matrix=Matrix.Translation(knot_p))
    for v in ret_k["verts"]:
        for f in v.link_faces:
            f.material_index = 0
            f.smooth = True
    for dk in (-1.0, 1.0):
        _add_tube_to_bm(bm_rp, _catmull_rom_sample([
            knot_p,
            knot_p + Vector((dk * 0.025 * rgt * s, 0.022 * fwd * s, -0.115 * s)),
            knot_p + Vector((dk * 0.042 * rgt * s, 0.015 * fwd * s, -0.225 * s)),
        ], 8), [0.013 * s] * 8, n_seg=6, mat_index=0, twist_rate=10.0, flute_amp=0.14, flute_freq=3)

    astro_c = Vector((-0.195 * hw * rgt * s, 0.045 * fwd * s, 0.900 * s))
    a_pts = [
        astro_c + Vector((0.0, math.cos(k / 16.0 * 2.0 * math.pi) * 0.048 * s * fwd, math.sin(k / 16.0 * 2.0 * math.pi) * 0.048 * s))
        for k in range(17)
    ]
    _add_tube_to_bm(bm_rp, a_pts, [0.007 * s] * len(a_pts), n_seg=6, mat_index=1, cap_start=False, cap_end=False)
    _add_tube_to_bm(bm_rp, [astro_c + Vector((0, -0.044 * fwd * s, 0)), astro_c + Vector((0, 0.044 * fwd * s, 0))], [0.0045 * s, 0.0045 * s], n_seg=5, mat_index=1)
    _add_tube_to_bm(bm_rp, [astro_c + Vector((0, 0, -0.044 * s)), astro_c + Vector((0, 0, 0.044 * s))], [0.0045 * s, 0.0045 * s], n_seg=5, mat_index=1)
    sash_obj = finalize_mesh_object("Passeur_RopeAstrolabe", bm_rp, [mats["hemp_rope"], mats["antique_gold"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(sash_obj, arm_obj, joints, rigid_bone="Hips")

    # 6. Sweeping Storm-Cloak with Celtic Bronze Clasp
    cloak_obj, clasp_obj = create_sweeping_cloak(
        "Passeur_StormCloak", spec, joints, mats["storm_cloak"], mats["antique_gold"],
        asymmetric_sweep=0.28, tattered=False, hem_z_u=0.26,
    )
    bind_and_weight_mesh(cloak_obj, arm_obj, joints, domain="CLOAK")
    bind_and_weight_mesh(clasp_obj, arm_obj, joints, rigid_bone="Chest")

    # 7. Permanent Sculpted Barbed Iron Whaling Harpoon strapped diagonally across back (clear of hood!)
    bm_hp = bmesh.new()
    hp_bot = Vector((0.20 * rgt * s, -0.215 * fwd * s, 0.72 * s))
    hp_top = Vector((-0.26 * rgt * s, -0.225 * fwd * s, 1.98 * s))
    hp_dir = (hp_top - hp_bot).normalized()
    hp_perp = Vector((0, fwd, 0)).cross(hp_dir).normalized()
    _add_tube_to_bm(bm_hp, [hp_bot, hp_top - hp_dir * (0.28 * s)], [0.015 * s, 0.016 * s], n_seg=8, mat_index=0)
    head_base = hp_top - hp_dir * (0.28 * s)
    _add_tube_to_bm(bm_hp, [head_base, hp_top], [0.018 * s, 0.003 * s], n_seg=6, mat_index=1)
    for bs in (-1.0, 1.0):
        barb_pts = [hp_top - hp_dir * (0.04 * s), hp_top - hp_dir * (0.14 * s) + hp_perp * (bs * 0.055 * s), hp_top - hp_dir * (0.22 * s) + hp_perp * (bs * 0.068 * s)]
        _add_tube_to_bm(bm_hp, barb_pts, [0.010 * s, 0.008 * s, 0.003 * s], n_seg=5, mat_index=1)
    _add_tube_to_bm(bm_hp, [head_base - hp_dir * (0.08 * s), head_base + hp_dir * (0.02 * s)], [0.022 * s, 0.022 * s], n_seg=8, mat_index=2, twist_rate=12.0, flute_amp=0.14, flute_freq=4)
    harp_obj = finalize_mesh_object("Passeur_WhalingHarpoon", bm_hp, [mats["weathered_wood"], mats["forged_iron"], mats["hemp_rope"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(harp_obj, arm_obj, joints, rigid_bone="Chest")

    # 8. Toggleable BackWeaponMesh (angled back-scabbard + saber hilt over right shoulder, cliff-menhir.jpeg!)
    bm_bw = bmesh.new()
    bw_top = Vector((0.24 * rgt * s, -0.205 * fwd * s, 1.62 * s))
    bw_bot = Vector((-0.24 * rgt * s, -0.200 * fwd * s, 0.84 * s))
    bw_dir = (bw_bot - bw_top).normalized()
    bw_side = Vector((0, fwd, 0)).cross(bw_dir).normalized()
    sc_pts = _catmull_rom_sample([
        bw_top,
        bw_top.lerp(bw_bot, 0.5) + bw_side * (0.022 * s),
        bw_bot,
    ], 10)
    _add_tube_to_bm(bm_bw, sc_pts, [0.028 * s] * 8 + [0.022 * s, 0.014 * s], n_seg=8, oval_b=0.40, mat_index=0)
    hilt_top = bw_top - bw_dir * (0.17 * s)
    _add_tube_to_bm(bm_bw, [bw_top, hilt_top], [0.015 * s, 0.014 * s], n_seg=8, mat_index=1)
    guard_pts = _catmull_rom_sample([
        bw_top + bw_side * (0.045 * s),
        bw_top.lerp(hilt_top, 0.5) + bw_side * (0.072 * s),
        hilt_top + bw_side * (0.018 * s),
    ], 8)
    _add_tube_to_bm(bm_bw, guard_pts, [0.008 * s] * 8, n_seg=6, mat_index=2)
    bw_obj = finalize_mesh_object("BackWeaponMesh", bm_bw, [mats["dark_leather"], mats["oiled_brigandine"], mats["antique_gold"]], subsurf_levels=0, uv_mode="box")
    parent_object_to_bone_world(bw_obj, arm_obj, "BackWeaponSocket")

    # 9. Ornate Curved Steel Boarding Saber with Swept Brass Basket-Hilt (bold forward-outward silhouette!)
    bm_sb = bmesh.new()
    grip = joints["weapon_socket"]
    w_axis = Vector((0.36 * rgt, 0.78 * fwd, -0.51)).normalized()
    w_side = Vector((0.0, 0.0, 1.0)).cross(w_axis).normalized()
    w_up = w_axis.cross(w_side).normalized()

    p_pom = grip - w_axis * (0.12 * s)
    p_grd = grip + w_axis * (0.08 * s)
    _add_tube_to_bm(bm_sb, [p_pom, p_grd], [0.015 * s, 0.016 * s], n_seg=8, mat_index=0)
    ret_p = bmesh.ops.create_icosphere(bm_sb, subdivisions=1, radius=0.021 * s, matrix=Matrix.Translation(p_pom))
    for v in ret_p["verts"]:
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True

    for bar_s in (-0.85, 0.0, 0.85):
        b_pts = _catmull_rom_sample([
            p_grd - w_up * (0.015 * s) + w_side * (bar_s * 0.030 * s),
            grip - w_up * (0.072 * s) + w_side * (bar_s * 0.048 * s),
            p_pom - w_up * (0.018 * s) + w_side * (bar_s * 0.018 * s),
        ], 10)
        _add_tube_to_bm(bm_sb, b_pts, [0.0072 * s] * 10, n_seg=6, mat_index=1)
    _add_tube_to_bm(bm_sb, [p_grd - w_up * (0.058 * s), p_grd + w_up * (0.068 * s)], [0.0095 * s, 0.0085 * s], n_seg=6, mat_index=1)

    blade_pts = _catmull_rom_sample([
        p_grd,
        p_grd + w_axis * (0.28 * s) + w_up * (0.016 * s),
        p_grd + w_axis * (0.58 * s) + w_up * (0.058 * s),
        p_grd + w_axis * (0.86 * s) + w_up * (0.125 * s),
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
    BARDE-TISSEUR (1.84m):
      - Sculpted deeply-folded dark plum-charcoal cowl pulled half-back over 14 flowing
        curved dark hair locks & tarnished antique-gold Celtic filigree circlet!
      - Continuous layered plum-charcoal scholar's surcoat & pleated asymmetrical mantle-stole
        UV-aligned to antique-gold Celtic knotwork border (`v < 0.22`)!
      - Leather belt + twin cylindrical scroll-cases + carved wooden Breton flute at hip
      - Sweeping plum-charcoal cloak with antique-gold Celtic clasp
      - Intricately sculpted curved-pillar Breton Celtic Harp with 8 golden strings on back!
      - Gnarled twisting ash staff cradling a glowing golden-silver Celtic Triskell ring (`WeaponSocket`)!
    """
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sw, cw, cd, ww, hw, hs = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["head_scale"],
    )

    # 1. Half-back Sculpted Plum-Charcoal Cowl
    cowl_obj = create_draped_hood("Barde_PlumCowl", spec, joints, mats["skald_plum_plain"], mats["hood_void"], style="cowl_halfback")
    bind_and_weight_mesh(cowl_obj, arm_obj, joints, domain="HOOD")

    # 2. Flowing Sculpted Dark Hair Locks + Tarnished Antique-Gold Celtic Filigree Circlet!
    bm_hc = bmesh.new()
    # 14 flowing curved hair locks framing temples, cheeks, and shoulders
    for hi in range(14):
        u = hi / 13.0
        ang = (u - 0.5) * math.pi * 1.48  # left temple -> back -> right temple, leaving face cleanly framed!
        side_ang = math.pi + ang  # centered on back (-fwd), wrapping forward around cheeks
        ca, sa = math.cos(side_ang), math.sin(side_ang)
        if abs(ang) > 1.75:
            # Framing front cheek locks
            pts = _catmull_rom_sample([
                (math.copysign(0.068, ang) * hs * rgt * s, 0.065 * hs * fwd * s, 1.815 * s),
                (math.copysign(0.095, ang) * hs * rgt * s, 0.042 * hs * fwd * s, 1.710 * s),
                (math.copysign(0.098, ang) * hs * rgt * s, 0.032 * hs * fwd * s, 1.595 * s),
                (math.copysign(0.112, ang) * hs * rgt * s, 0.048 * hs * fwd * s, 1.505 * s),
            ], 10)
        else:
            wave = math.sin(hi * 1.7) * 0.018 * s
            pts = _catmull_rom_sample([
                (ca * 0.075 * hs * rgt * s, (sa * 0.088 * hs + 0.006) * fwd * s, 1.830 * s),
                ((ca * 0.098 * hs * s + wave) * rgt, (sa * 0.108 * hs - 0.008) * fwd * s, 1.725 * s),
                ((ca * 0.108 * hs * s - wave * 0.8) * rgt, (sa * 0.115 * hs - 0.018) * fwd * s, 1.605 * s),
                ((ca * 0.125 * hs * s + wave) * rgt, (sa * 0.125 * hs - 0.025) * fwd * s, 1.500 * s),
            ], 10)
        _add_tube_to_bm(bm_hc, pts, [0.022 * s * (1.0 - 0.65 * (i / 9.0)) for i in range(10)], n_seg=6, oval_b=0.55, mat_index=0)

    # Smooth dark hair crown cap fully covering upper scalp beneath antique-gold circlet!
    ret_cap = bmesh.ops.create_icosphere(
        bm_hc, subdivisions=2, radius=0.095 * hs * s,
        matrix=Matrix.Translation((0.0, -0.004 * hs * fwd * s, 1.812 * s)) @ Matrix.Diagonal((0.96, 1.14, 0.72, 1.0)),
    )
    for v in ret_cap["verts"]:
        for f in v.link_faces:
            f.material_index = 0
            f.smooth = True

    # Tarnished Antique-Gold Celtic Filigree Circlet across brow!
    circ_pts = [
        Vector((math.cos(k / 24.0 * 2.0 * math.pi) * 0.092 * hs * s * rgt,
                (math.sin(k / 24.0 * 2.0 * math.pi) * 0.109 * hs + 0.008) * s * fwd,
                (1.812 - 0.014 * max(0.0, math.sin(k / 24.0 * 2.0 * math.pi)) ** 2) * s))
        for k in range(25)
    ]
    _add_tube_to_bm(bm_hc, circ_pts, [0.0085 * s] * len(circ_pts), n_seg=6, oval_b=0.55, mat_index=1, cap_start=False, cap_end=False)
    med_p = Vector((0.0, 0.120 * hs * fwd * s, 1.800 * s))
    ret_m = bmesh.ops.create_cone(
        bm_hc, cap_ends=True, segments=12, radius1=0.017 * s, radius2=0.013 * s, depth=0.009 * s,
        matrix=Matrix.Translation(med_p) @ Euler((math.radians(90 * fwd), 0, 0)).to_matrix().to_4x4(),
    )
    for v in ret_m["verts"]:
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True
    hair_circ_obj = finalize_mesh_object("Barde_HairCirclet", bm_hc, [mats["hair_dark"], mats["antique_gold"]], subsurf_levels=1, uv_mode="cylindrical")
    bind_and_weight_mesh(hair_circ_obj, arm_obj, joints, domain="HEAD")

    # 2b. Dignified Sculpted Dark-Fantasy Facial Silhouette (aquiline nose, furrowed brows, recessed eyes, subtle lip shadow!)
    bm_bf = bmesh.new()
    _add_tube_to_bm(bm_bf, _catmull_rom_sample([
        (0.0, 0.108 * hs * fwd * s, 1.770 * s),
        (0.0, 0.129 * hs * fwd * s, 1.732 * s),
        (0.0, 0.120 * hs * fwd * s, 1.712 * s),
    ], 7), [0.0095 * s, 0.0105 * s, 0.0115 * s, 0.0125 * s, 0.013 * s, 0.011 * s, 0.0075 * s], n_seg=6, mat_index=0)
    # Subtle sculpted mouth/lip line
    _add_tube_to_bm(bm_bf, [
        Vector((-0.022 * hs * rgt * s, 0.108 * hs * fwd * s, 1.682 * s)),
        Vector((0.0,                    0.115 * hs * fwd * s, 1.684 * s)),
        Vector((0.022 * hs * rgt * s,  0.108 * hs * fwd * s, 1.682 * s)),
    ], [0.0035 * s, 0.0045 * s, 0.0035 * s], n_seg=5, mat_index=2)
    for side in (-1.0, 1.0):
        sx = side * rgt
        _add_tube_to_bm(bm_bf, _catmull_rom_sample([
            (sx * 0.014 * hs * s, 0.112 * hs * fwd * s, 1.772 * s),
            (sx * 0.036 * hs * s, 0.110 * hs * fwd * s, 1.780 * s),
            (sx * 0.058 * hs * s, 0.094 * hs * fwd * s, 1.773 * s),
        ], 6), [0.0072 * s] * 6, n_seg=5, mat_index=1)
        ret_be = bmesh.ops.create_icosphere(bm_bf, subdivisions=1, radius=0.0095 * s, matrix=Matrix.Translation((sx * 0.031 * hs * s, 0.098 * hs * fwd * s, 1.754 * s)))
        for v in ret_be["verts"]:
            for f in v.link_faces:
                f.material_index = 2
                f.smooth = True
    bface_obj = finalize_mesh_object("Barde_FaceDetails", bm_bf, [mats["grizzled_skin"], mats["hair_dark"], mats["hood_void"]], subsurf_levels=1, uv_mode="box")
    bind_and_weight_mesh(bface_obj, arm_obj, joints, rigid_bone="Head")

    # 3. Continuous Layered Scholar's Surcoat with Antique-Gold Celtic Knotwork Hem (v < 0.22!)
    surcoat_stations = [
        (0.420, 0.285 * hw, 0.205 * cd, 0.228 * cd, -0.008, 1.3),
        (0.600, 0.245 * hw, 0.175 * cd, 0.192 * cd, -0.005, 1.0),
        (0.790, 0.208 * hw, 0.148 * cd, 0.158 * cd, -0.002, 0.7),
        (0.960, 0.174 * hw, 0.126 * cd, 0.130 * cd, 0.000, 0.4),
        (1.065, 0.155 * ww, 0.116 * cd, 0.114 * cd, 0.003, 0.3),
        (1.225, 0.174 * cw, 0.130 * cd, 0.124 * cd, 0.003, 0.25),
        (1.375, 0.192 * cw, 0.138 * cd, 0.130 * cd, 0.000, 0.2),
        (1.485, 0.195 * sw, 0.124 * cd, 0.124 * cd, -0.004, 0.15),
    ]
    surcoat_obj = create_sculpted_garment(
        "Barde_ScholarSurcoat", spec, joints, mats["skald_plum_gold"],
        surcoat_stations, n_seg=24, fold_amp=0.009, open_front_angle=0.22,
        solidify=0.011, subsurf=1, pin_v_bottom=True, domain="COAT_SKIRT",
    )
    bind_and_weight_mesh(surcoat_obj, arm_obj, joints, domain="COAT_SKIRT")

    # Smooth C2 Pleated Asymmetrical Embroidered Mantle-Stole (ZERO spiky shoulder vertex!)
    bm_st = bmesh.new()
    uv_st = bm_st.loops.layers.uv.new("UVMap")
    st_spine = _catmull_rom_sample([
        (0.060 * cw * rgt * s, 0.188 * cd * fwd * s, 0.640 * s),   # hanging lower front hem (v=0 gold border!)
        (0.045 * cw * rgt * s, 0.168 * cd * fwd * s, 0.920 * s),   # hip/waist front
        (0.005 * cw * rgt * s, 0.152 * cd * fwd * s, 1.180 * s),   # mid chest diagonal
        (-0.075 * cw * rgt * s, 0.146 * cd * fwd * s, 1.380 * s),  # left collarbone front
        (-0.115 * sw * rgt * s, 0.045 * cd * fwd * s, 1.495 * s),  # smoothly over left shoulder cap
        (-0.105 * sw * rgt * s, -0.142 * cd * fwd * s, 1.390 * s), # tucked cleanly down upper back!
    ], 16)
    n_su = 7
    st_grid = []
    for iv, pt in enumerate(st_spine):
        tv = iv / (len(st_spine) - 1)
        tang = (st_spine[min(len(st_spine) - 1, iv + 1)] - st_spine[max(0, iv - 1)]).normalized()
        # Outward chest normal + lateral ribbon width
        out_n = Vector((pt.x, pt.y, 0.0)).normalized()
        side_v = tang.cross(out_n).normalized()
        w_st = (0.088 - 0.020 * tv) * s
        row = []
        for iu in range(n_su):
            tu = (iu / (n_su - 1) - 0.5) * 2.0
            pleat = math.sin(tu * math.pi * 2.0) * 0.006 * s
            co = pt + side_v * (tu * w_st) + out_n * (0.010 * s + pleat)
            row.append(bm_st.verts.new(co))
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

    # 4. Belt + Twin Leather Scroll-Cases & Carved Wooden Breton Flute at Hip!
    belt_obj = create_waist_belt_and_buckle("Barde_Belt", spec, joints, mats["dark_leather"], mats["antique_gold"], z_u=1.045, thick=0.036)
    bind_and_weight_mesh(belt_obj, arm_obj, joints, rigid_bone="Hips")

    bm_sc = bmesh.new()
    for idx_s, off_y in enumerate((-0.02, 0.04)):
        sc_p0 = Vector(((-0.188 - idx_s * 0.015) * hw * rgt * s, (off_y - 0.03) * fwd * s, 1.00 * s))
        sc_p1 = sc_p0 + Vector((-0.03 * rgt * s, -0.04 * fwd * s, -0.21 * s))
        _add_tube_to_bm(bm_sc, [sc_p0, sc_p1], [0.020 * s, 0.019 * s], n_seg=8, mat_index=0)
        _add_tube_to_bm(bm_sc, [sc_p0, sc_p0 + Vector((0, 0, -0.025 * s))], [0.023 * s, 0.023 * s], n_seg=8, mat_index=1)
    fl_p0 = Vector((-0.11 * hw * rgt * s, 0.135 * cd * fwd * s, 1.09 * s))
    fl_p1 = Vector((-0.19 * hw * rgt * s, 0.105 * cd * fwd * s, 0.78 * s))
    _add_tube_to_bm(bm_sc, [fl_p0, fl_p1], [0.010 * s, 0.008 * s], n_seg=8, mat_index=2)
    scroll_obj = finalize_mesh_object("Barde_ScrollsFlute", bm_sc, [mats["oiled_brigandine"], mats["antique_gold"], mats["weathered_wood"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(scroll_obj, arm_obj, joints, rigid_bone="Hips")

    # 5. Sweeping Plum Cloak with Gold Knotwork Border & Gold Clasp
    cloak_obj, clasp_obj = create_sweeping_cloak(
        "Barde_SkaldCloak", spec, joints, mats["skald_plum_gold"], mats["antique_gold"],
        asymmetric_sweep=0.26, tattered=False, hem_z_u=0.25, pin_v_bottom=True,
    )
    bind_and_weight_mesh(cloak_obj, arm_obj, joints, domain="CLOAK")
    bind_and_weight_mesh(clasp_obj, arm_obj, joints, rigid_bone="Chest")

    # 6. Intricately Sculpted Curved-Pillar Breton Celtic Harp with 8 Gleaming Golden Strings (on Back!)
    bm_hp = bmesh.new()
    h_origin = Vector((0.02 * rgt * s, -0.208 * fwd * s, 1.18 * s))
    h_rot = Euler((math.radians(-6 * fwd), math.radians(-22 * rgt), math.radians(4 * rgt))).to_matrix()

    def hp_pt(lx, ly, lz):
        return h_origin + h_rot @ Vector((lx * rgt * s, ly * fwd * s, lz * s))

    sb_pts = _catmull_rom_sample([
        hp_pt(-0.04, 0.0, -0.32),
        hp_pt(0.08, -0.01, -0.08),
        hp_pt(0.20, -0.02, 0.18),
        hp_pt(0.26, -0.02, 0.34),
    ], 10)
    _add_tube_to_bm(bm_hp, sb_pts, [0.038 * s * (1.0 - 0.35 * (i / 9.0)) for i in range(10)], n_seg=8, oval_b=0.72, mat_index=0)

    neck_pts = _catmull_rom_sample([
        hp_pt(0.26, -0.02, 0.34),
        hp_pt(0.10, -0.02, 0.29),
        hp_pt(-0.08, -0.02, 0.36),
        hp_pt(-0.24, -0.02, 0.44),
    ], 12)
    _add_tube_to_bm(bm_hp, neck_pts, [0.020 * s] * 12, n_seg=8, oval_b=0.60, mat_index=0)

    pil_pts = _catmull_rom_sample([
        hp_pt(-0.04, 0.0, -0.32),
        hp_pt(-0.20, -0.02, -0.12),
        hp_pt(-0.28, -0.02, 0.16),
        hp_pt(-0.24, -0.02, 0.44),
    ], 12)
    _add_tube_to_bm(bm_hp, pil_pts, [0.022 * s] * 12, n_seg=8, oval_b=0.65, mat_index=0)

    for si in range(8):
        tf = 0.14 + (si / 7.0) * 0.72
        p_top = neck_pts[int(tf * (len(neck_pts) - 1))]
        p_bot = sb_pts[int((1.0 - tf) * (len(sb_pts) - 1))]
        _add_tube_to_bm(bm_hp, [p_bot, p_top], [0.0028 * s, 0.0028 * s], n_seg=4, mat_index=1)
        ret_pin = bmesh.ops.create_icosphere(bm_hp, subdivisions=1, radius=0.006 * s, matrix=Matrix.Translation(p_top))
        for v in ret_pin["verts"]:
            for f in v.link_faces:
                f.material_index = 1

    harp_obj = finalize_mesh_object("Barde_CelticHarp", bm_hp, [mats["weathered_wood"], mats["antique_gold"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(harp_obj, arm_obj, joints, rigid_bone="Chest")

    # 7. Gnarled Twisting Ash Staff cradling a Glowing Golden-Silver Celtic Triskell Ring (WeaponSocket!)
    bm_stf = bmesh.new()
    grip = joints["weapon_socket"] + Vector((0.032 * rgt * s, 0.015 * fwd * s, 0.0))
    w_axis = Vector((0.14 * rgt, 0.90 * fwd, 0.41)).normalized()
    w_side = Vector((0.0, 0.0, 1.0)).cross(w_axis).normalized()
    w_up = w_axis.cross(w_side).normalized()

    st_ctrl = [
        grip - w_axis * (0.68 * s),
        grip - w_axis * (0.30 * s) + w_side * (0.010 * s),
        grip,
        grip + w_axis * (0.42 * s) - w_side * (0.012 * s) + w_up * (0.010 * s),
        grip + w_axis * (0.76 * s) + w_side * (0.008 * s),
    ]
    st_pts = _catmull_rom_sample(st_ctrl, 16)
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

    ring_pts = [
        ring_c + w_axis * (math.cos(k / 20.0 * 2.0 * math.pi) * 0.095 * s) + w_up * (math.sin(k / 20.0 * 2.0 * math.pi) * 0.095 * s)
        for k in range(21)
    ]
    _add_tube_to_bm(bm_stf, ring_pts, [0.009 * s] * len(ring_pts), n_seg=6, mat_index=1, cap_start=False, cap_end=False)

    for arm_i in range(3):
        a0 = arm_i * (2.0 * math.pi / 3.0)
        sp_pts = []
        for k in range(10):
            tk = k / 9.0
            rad = 0.012 * s + tk * 0.068 * s
            ang = a0 + tk * 2.4
            sp_pts.append(ring_c + w_axis * (math.cos(ang) * rad) + w_up * (math.sin(ang) * rad))
        _add_tube_to_bm(bm_stf, sp_pts, [0.0075 * s * (1.0 - 0.35 * (k / 9.0)) for k in range(10)], n_seg=5, mat_index=2)
    ret_tc = bmesh.ops.create_icosphere(bm_stf, subdivisions=1, radius=0.018 * s, matrix=Matrix.Translation(ring_c))
    for v in ret_tc["verts"]:
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True

    staff_obj = finalize_mesh_object("WeaponMesh", bm_stf, [mats["weathered_wood"], mats["antique_gold"], mats["triskell_gold_glow"]], subsurf_levels=0, uv_mode="box")
    parent_object_to_bone_world(staff_obj, arm_obj, "WeaponSocket")


def equip_ombrier_yeun(spec, joints, mats, arm_obj):
    """
    OMBRIER DU YEUN (1.90m — tall gaunt eerie marsh-druid!):
      - Deep cavernous ragged marsh-hood with pitch-black interior void
      - Crowned by 6 graceful curved tapering dark stag-antler tines entwined with hawthorn twigs!
      - Sculpted weathered carved stag-bone half-mask peering from pitch-black hood shadow
        with two tiny eerie glowing emerald pinprick eyes (#4ff0b0)!
      - Continuous tattered moss-and-peat druid robe + gnarled bog-oak root shoulder mantle
      - Rope belt with hanging bone & herb fetishes + twisted living thorny briar vines
        spiraling tightly down the left forearm!
      - Wrought-iron emerald lantern cage on LanternSocket + forged crescent hammered-iron
        ritual druid sickle on WeaponSocket!
    """
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sw, cw, cd, ww, hw, hs = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["head_scale"],
    )

    # 1. Deep Cavernous Ragged Marsh-Hood
    hood_obj = create_draped_hood("Ombrier_MarshHood", spec, joints, mats["marsh_peat_hood"], mats["hood_void"], style="marsh")
    bind_and_weight_mesh(hood_obj, arm_obj, joints, domain="HOOD")

    # 2. 6 Graceful Branching Stag-Antler Tines + Entwined Hawthorn Twigs + Proud Carved Stag-Bone Half-Mask & Emerald Eyes!
    bm_am = bmesh.new()
    # Sculpted Carved Stag-Bone Half-Mask sitting clearly PROUD (+0.022m) of the pitch-black head!
    n_mu, n_mv = 11, 7
    m_grid = []
    for iv in range(n_mv):
        tv = iv / (n_mv - 1)  # 0 = lower cheekbone/nose tip contour, 1 = curved stag-skull brow crown
        row = []
        for iu in range(n_mu):
            tu = (iu / (n_mu - 1) - 0.5) * 2.0  # -1 .. +1
            ang = tu * 1.12
            # Sculpted stag-skull bone half-mask contour flaring at cheekbones & brow!
            rx = (0.098 * (1.0 - 0.14 * (1.0 - tv))) * hs * s
            ry = (0.124 * (1.0 + 0.08 * math.cos(tu * math.pi))) * hs * s
            x = math.sin(ang) * rx * rgt
            nose_ridge = 0.024 * s * math.exp(-((tu) / 0.25) ** 2) * (1.0 - 0.30 * tv)
            eye_dip = -0.010 * s * math.exp(-((abs(tu) - 0.44) / 0.18) ** 2) * math.exp(-((tv - 0.50) / 0.22) ** 2)
            y = (math.cos(ang) * ry + nose_ridge + eye_dip + 0.012 * s) * fwd
            # Pointed cheekbone dip at outer bottom & sharp nose tip at center bottom!
            z_bot_shape = -0.016 * math.exp(-(tu / 0.28) ** 2) * (1.0 - tv)
            z = (1.682 + tv * 0.122 + z_bot_shape + 0.014 * math.exp(-(tu / 0.35) ** 2) * (tv - 0.5)) * s
            row.append(bm_am.verts.new((x, y, z)))
        m_grid.append(row)
    for iv in range(n_mv - 1):
        for iu in range(n_mu - 1):
            f = bm_am.faces.new((m_grid[iv][iu], m_grid[iv][iu + 1], m_grid[iv + 1][iu + 1], m_grid[iv + 1][iu]))
            # Carve dark recessed eye-slit voids inside the bone mask right around the emerald eyes!
            if iv in (2, 3) and iu in (2, 3, 6, 7):
                f.material_index = 4
            else:
                f.material_index = 0
            f.smooth = True

    # Two tiny eerie glowing emerald pinprick eyes (#4ff0b0!) gleaming out of the carved dark sockets!
    for side in (-1.0, 1.0):
        ep = Vector((side * 0.035 * hs * rgt * s, 0.132 * hs * fwd * s, 1.744 * s))
        ret_e = bmesh.ops.create_icosphere(bm_am, subdivisions=2, radius=0.0068 * s, matrix=Matrix.Translation(ep))
        for v in ret_e["verts"]:
            for f in v.link_faces:
                f.material_index = 2
                f.smooth = True

    # 6 Graceful Curved Tapering Dark Stag-Antler Tines (3 branching tines per side!)
    for side in (-1.0, 1.0):
        sx = side * rgt
        asym = 1.0 if side > 0 else 0.94
        main_beam = _catmull_rom_sample([
            (sx * 0.068 * s, 0.045 * fwd * s, 1.815 * s),
            (sx * 0.145 * s, 0.020 * fwd * s, 1.935 * s * asym),
            (sx * 0.235 * s, -0.025 * fwd * s, 2.065 * s * asym),
            (sx * 0.265 * s, -0.010 * fwd * s, 2.185 * s * asym),
        ], 12)
        _add_tube_to_bm(bm_am, main_beam, [0.018 * s * (1.0 - 0.80 * (i / 11.0)) for i in range(12)], n_seg=7, mat_index=1)

        brow_tine = _catmull_rom_sample([
            main_beam[3],
            main_beam[3] + Vector((sx * 0.035 * s, 0.085 * fwd * s, 0.065 * s)),
            main_beam[3] + Vector((sx * 0.045 * s, 0.135 * fwd * s, 0.145 * s)),
        ], 8)
        _add_tube_to_bm(bm_am, brow_tine, [0.012 * s * (1.0 - 0.82 * (i / 7.0)) for i in range(8)], n_seg=6, mat_index=1)

        fork_tine = _catmull_rom_sample([
            main_beam[6],
            main_beam[6] + Vector((sx * 0.065 * s, 0.040 * fwd * s, 0.080 * s)),
            main_beam[6] + Vector((sx * 0.095 * s, 0.065 * fwd * s, 0.155 * s)),
        ], 8)
        _add_tube_to_bm(bm_am, fork_tine, [0.011 * s * (1.0 - 0.82 * (i / 7.0)) for i in range(8)], n_seg=6, mat_index=1)

        twig_pts = []
        for k in range(12):
            tk = k / 11.0
            base_p = main_beam[min(10, int(tk * 10))]
            ang = tk * 4.5 * math.pi
            twig_pts.append(base_p + Vector((math.cos(ang) * 0.018 * s, math.sin(ang) * 0.018 * s, 0.0)))
        _add_tube_to_bm(bm_am, twig_pts, [0.0042 * s] * 12, n_seg=5, mat_index=3)

    mask_antler_obj = finalize_mesh_object(
        "Ombrier_AntlerMask", bm_am,
        [mats["carved_bone_antler"], mats["dark_antler"], mats["emerald_glow"], mats["briar_vine"], mats["hood_void"]],
        subsurf_levels=1, solidify_thickness=0.0, uv_mode="box",
    )
    bind_and_weight_mesh(mask_antler_obj, arm_obj, joints, rigid_bone="Head")

    # 3. Continuous Tattered Moss-and-Peat Druid Robe with Jagged Hem!
    robe_stations = [
        (0.240, 0.285 * hw, 0.210 * cd, 0.235 * cd, -0.010, 1.45),
        (0.460, 0.242 * hw, 0.180 * cd, 0.195 * cd, -0.006, 1.15),
        (0.720, 0.202 * hw, 0.150 * cd, 0.160 * cd, -0.003, 0.85),
        (0.950, 0.172 * hw, 0.128 * cd, 0.132 * cd, 0.000, 0.45),
        (1.070, 0.152 * ww, 0.118 * cd, 0.116 * cd, 0.002, 0.35),
        (1.230, 0.172 * cw, 0.132 * cd, 0.126 * cd, 0.002, 0.30),
        (1.385, 0.190 * cw, 0.138 * cd, 0.132 * cd, -0.002, 0.25),
        (1.490, 0.192 * sw, 0.124 * cd, 0.126 * cd, -0.004, 0.20),
    ]
    robe_obj = create_sculpted_garment(
        "Ombrier_DruidRobe", spec, joints, mats["marsh_peat_linen"],
        robe_stations, n_seg=24, fold_amp=0.011, open_front_angle=0.16,
        hem_tatter_amp=0.075, solidify=0.010, subsurf=1, domain="COAT_SKIRT",
    )
    bind_and_weight_mesh(robe_obj, arm_obj, joints, domain="COAT_SKIRT")

    # 4. Gnarled Bog-Oak Root Shoulder Mantle twisting across shoulders & collarbone!
    bm_rt = bmesh.new()
    for side in (-1.0, 1.0):
        sx = side * rgt
        for ri in range(4):
            y_off = (-0.08 + ri * 0.055) * s
            z_off = (0.025 - abs(ri - 1.5) * 0.018) * s
            rpts = _catmull_rom_sample([
                (sx * 0.045 * s, (0.115 * cd + y_off * 0.3) * fwd * s, 1.495 * s + z_off),
                (sx * 0.175 * sw * s, (0.045 + y_off) * fwd * s, 1.515 * s + z_off),
                (sx * 0.255 * sw * s, (-0.035 + y_off * 0.7) * fwd * s, 1.445 * s + z_off),
                (sx * 0.215 * sw * s, (-0.135 + y_off * 0.4) * fwd * s, 1.335 * s + z_off),
            ], 10)
            _add_tube_to_bm(bm_rt, rpts, [0.018 * s * (1.0 - 0.55 * (k / 9.0)) for k in range(10)], n_seg=6, mat_index=0, twist_rate=7.0, flute_amp=0.18, flute_freq=3)
    roots_obj = finalize_mesh_object("Ombrier_BogOakMantle", bm_rt, [mats["weathered_wood"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(roots_obj, arm_obj, joints, domain="TORSO_ARMOR")

    # 5. Rope Belt + Hanging Carved Bone & Dried-Herb Fetishes!
    bm_ft = bmesh.new()
    belt_pts = [
        Vector((math.cos(k / 22.0 * 2.0 * math.pi) * (0.168 * ww + 0.015) * s * rgt,
                math.sin(k / 22.0 * 2.0 * math.pi) * (0.130 * cd + 0.015) * s * fwd,
                1.040 * s))
        for k in range(23)
    ]
    _add_tube_to_bm(bm_ft, belt_pts, [0.016 * s] * len(belt_pts), n_seg=6, mat_index=0, twist_rate=14.0, flute_amp=0.14, flute_freq=3, cap_start=False, cap_end=False)
    for fi, ang_f in enumerate((-2.3, -1.9, -1.5, 0.9, 1.35)):
        bx = math.cos(ang_f) * (0.185 * ww) * s * rgt
        by = math.sin(ang_f) * (0.148 * cd) * s * fwd
        _add_tube_to_bm(bm_ft, [Vector((bx, by, 1.035 * s)), Vector((bx * 1.06, by * 1.06, (0.87 - (fi % 2) * 0.04) * s))], [0.005 * s, 0.004 * s], n_seg=5, mat_index=0)
        _add_tube_to_bm(bm_ft, [Vector((bx * 1.06, by * 1.06, (0.87 - (fi % 2) * 0.04) * s)), Vector((bx * 1.08, by * 1.08, (0.76 - (fi % 2) * 0.05) * s))], [0.011 * s, 0.005 * s], n_seg=6, mat_index=(1 if fi % 2 == 0 else 2))
    fetish_obj = finalize_mesh_object("Ombrier_BoneFetishes", bm_ft, [mats["hemp_rope"], mats["carved_bone_antler"], mats["briar_vine"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(fetish_obj, arm_obj, joints, rigid_bone="Hips")

    # 6. Twisted Living Thorny Briar Vines spiraling tightly down the LEFT forearm!
    bm_br = bmesh.new()
    p_fa_l = joints["fa_L"]
    p_ha_l = joints["ha_L"]
    arm_l_dir = (p_ha_l - p_fa_l).normalized()
    n1 = Vector((0, 0, 1)).cross(arm_l_dir).normalized()
    n2 = arm_l_dir.cross(n1).normalized()
    for strand in range(2):
        v_pts = []
        for k in range(22):
            tk = k / 21.0
            c = p_fa_l.lerp(p_ha_l, tk)
            rad = (0.054 * (1.0 - 0.25 * tk) + 0.005) * s
            ang = tk * 5.2 * math.pi + strand * math.pi
            pt = c + (n1 * math.cos(ang) + n2 * math.sin(ang)) * rad
            v_pts.append(pt)
            if k % 3 == 1:
                out_dir = (pt - c).normalized()
                _add_tube_to_bm(bm_br, [pt, pt + out_dir * (0.022 * s) + arm_l_dir * (0.010 * s)], [0.0045 * s, 0.001 * s], n_seg=4, mat_index=0)
        _add_tube_to_bm(bm_br, v_pts, [0.0065 * s] * len(v_pts), n_seg=5, mat_index=0)
    briar_obj = finalize_mesh_object("Ombrier_BriarVines", bm_br, [mats["briar_vine"]], subsurf_levels=0, uv_mode="box")
    bind_and_weight_mesh(briar_obj, arm_obj, joints, domain="ARM_L")

    # 7. Ragged Tattered Marsh-Cloak
    cloak_obj, clasp_obj = create_sweeping_cloak(
        "Ombrier_MarshCloak", spec, joints, mats["marsh_peat_linen"], mats["carved_bone_antler"],
        asymmetric_sweep=0.25, tattered=True, hem_z_u=0.22, pin_v_bottom=True,
    )
    bind_and_weight_mesh(cloak_obj, arm_obj, joints, domain="CLOAK")
    bind_and_weight_mesh(clasp_obj, arm_obj, joints, rigid_bone="Chest")

    # 8. Wrought-Iron Emerald Lantern Cage on LanternSocket!
    bm_ln = bmesh.new()
    lc = joints["lantern_socket"] + Vector((0.025 * rgt * s, 0.015 * fwd * s, -0.075 * s))
    bmesh.ops.create_cone(bm_ln, cap_ends=True, segments=6, radius1=0.058 * s, radius2=0.014 * s, depth=0.048 * s, matrix=Matrix.Translation(lc + Vector((0, 0, 0.078 * s))))
    bmesh.ops.create_cone(bm_ln, cap_ends=True, segments=6, radius1=0.040 * s, radius2=0.052 * s, depth=0.022 * s, matrix=Matrix.Translation(lc + Vector((0, 0, -0.068 * s))))
    _add_tube_to_bm(bm_ln, [lc + Vector((0, 0, 0.098 * s)), joints["lantern_socket"]], [0.005 * s, 0.005 * s], n_seg=5, mat_index=0)
    for k in range(6):
        ang = (k / 6.0) * 2.0 * math.pi
        bx, by = math.cos(ang) * 0.046 * s, math.sin(ang) * 0.046 * s
        _add_tube_to_bm(bm_ln, [lc + Vector((bx, by, -0.060 * s)), lc + Vector((bx, by, 0.060 * s))], [0.0045 * s, 0.0045 * s], n_seg=5, mat_index=0)
    ret_fl = bmesh.ops.create_icosphere(bm_ln, subdivisions=2, radius=0.026 * s, matrix=Matrix.Translation(lc) @ Matrix.Diagonal((0.85, 0.85, 1.35, 1.0)))
    for v in ret_fl["verts"]:
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True
    lantern_obj = finalize_mesh_object("OmbrierLanternMesh", bm_ln, [mats["dark_steel"], mats["emerald_glow"]], subsurf_levels=0, uv_mode="box")
    parent_object_to_bone_world(lantern_obj, arm_obj, "LanternSocket")

    # 9. Forged Crescent Hammered-Iron Ritual Druid Sickle (bold outward crescent silhouette!)
    bm_sk = bmesh.new()
    grip = joints["weapon_socket"]
    w_axis = Vector((0.28 * rgt, 0.78 * fwd, -0.56)).normalized()
    w_side = Vector((0.0, 0.0, 1.0)).cross(w_axis).normalized()
    w_up = w_axis.cross(w_side).normalized()
    # Fan crescent blade 45 deg outward toward viewer so iconic hook reads clearly!
    w_arc = (w_up * 0.65 - w_side * (0.76 * rgt)).normalized()

    hdl_pts = _catmull_rom_sample([
        grip - w_axis * (0.14 * s) - w_arc * (0.015 * s),
        grip,
        grip + w_axis * (0.16 * s) + w_arc * (0.018 * s),
        grip + w_axis * (0.28 * s) + w_arc * (0.010 * s),
    ], 10)
    _add_tube_to_bm(bm_sk, hdl_pts, [0.016 * s, 0.017 * s, 0.017 * s, 0.018 * s, 0.019 * s, 0.020 * s, 0.021 * s, 0.022 * s, 0.021 * s, 0.018 * s], n_seg=8, mat_index=0, twist_rate=4.0, flute_amp=0.10, flute_freq=4)
    _add_tube_to_bm(bm_sk, [hdl_pts[-2], hdl_pts[-1]], [0.024 * s, 0.023 * s], n_seg=8, mat_index=1)
    cr_base = hdl_pts[-1]
    sickle_pts = _catmull_rom_sample([
        cr_base,
        cr_base + w_axis * (0.14 * s) + w_arc * (0.088 * s),
        cr_base + w_axis * (0.29 * s) + w_arc * (0.068 * s),
        cr_base + w_axis * (0.37 * s) - w_arc * (0.062 * s),
        cr_base + w_axis * (0.31 * s) - w_arc * (0.210 * s),
        cr_base + w_axis * (0.16 * s) - w_arc * (0.265 * s),
    ], 16)
    s_rads = [
        (0.036 * math.sin(min(1.0, (i + 1) / 14.0) * math.pi * 0.85) + 0.009) * (1.0 - 0.82 * (i / 15.0) ** 2.2) * s
        for i in range(16)
    ]
    _add_tube_to_bm(bm_sk, sickle_pts, s_rads, n_seg=6, oval_b=0.28, mat_index=1)
    _add_tube_to_bm(bm_sk, sickle_pts[3:11], [0.005 * s] * 8, n_seg=5, mat_index=2)
    sickle_obj = finalize_mesh_object("WeaponMesh", bm_sk, [mats["weathered_wood"], mats["forged_iron"], mats["emerald_glow"]], subsurf_levels=0, uv_mode="box")
    parent_object_to_bone_world(sickle_obj, arm_obj, "WeaponSocket")


def equip_npc_yann(spec, joints, mats, arm_obj):
    """
    NPC YANN LE VEILLEUR (1.86m, faces +Z in glTF / -Y in Blender — matching yann-tavern.jpeg!):
      - Sculpted weathered seafarer head with prominent aquiline nose, furrowed brow,
        sunken expressive left eye under thick silver-grey brow
      - Curved black leather eye-patch snugly over RIGHT eye (-X in Blender, viewer's left!)
        + taut diagonal leather strap across forehead to left temple!
      - Swept silver-grey hair locks + full sculpted grizzled silver-grey beard, mustache,
        and signature thick braided chin-plait tied with leather cord!
      - Weathered wet olive-brown oilskin sea-coat with wide sculpted notched lapels & cuffs
        over a laced leather waistcoat & open rough-linen shirt collar!
    """
    s = joints["s"]
    fwd = joints["fwd"]   # -1.0 (faces -Y in Blender = +Z in glTF!)
    rgt = joints["rgt"]   # -1.0 (Yann's RIGHT is -X = viewer's left!)
    sw, cw, cd, ww, hw, hs = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["head_scale"],
    )

    # 1. Sculpted Facial Details: Prominent Weathered Nose, Ears, Sunken Left Eye & Heavy Silver Eyebrow!
    bm_f = bmesh.new()
    # Prominent weathered aquiline nose bridge & tip
    nose_pts = _catmull_rom_sample([
        (0.0, 0.106 * hs * fwd * s, 1.774 * s),
        (0.0, 0.128 * hs * fwd * s, 1.734 * s),
        (0.0, 0.122 * hs * fwd * s, 1.714 * s),
    ], 7)
    _add_tube_to_bm(bm_f, nose_pts, [0.011 * s, 0.012 * s, 0.013 * s, 0.015 * s, 0.016 * s, 0.014 * s, 0.010 * s], n_seg=7, oval_b=0.82, mat_index=0)
    # Sculpted curved ears
    for side in (-1.0, 1.0):
        ep = Vector((side * 0.088 * hs * rgt * s, -0.006 * fwd * s, 1.740 * s))
        ret_ear = bmesh.ops.create_icosphere(
            bm_f, subdivisions=1, radius=0.022 * s,
            matrix=Matrix.Translation(ep) @ Matrix.Diagonal((0.42, 0.85, 1.25, 1.0)),
        )
        for v in ret_ear["verts"]:
            for f in v.link_faces:
                f.material_index = 0
                f.smooth = True
    # Sunken dark realistic left eye (NO bright white cartoon sphere — subtle weathered dark-slate iris in shadow!)
    eye_l_pos = Vector((-0.032 * hs * rgt * s, 0.095 * hs * fwd * s, 1.758 * s))
    ret_eye = bmesh.ops.create_icosphere(bm_f, subdivisions=2, radius=0.011 * s, matrix=Matrix.Translation(eye_l_pos))
    for v in ret_eye["verts"]:
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True
    # Thick furrowed silver-grey eyebrows (left prominent, right peeking above eye-patch!)
    for side in (-1.0, 1.0):
        sx = side * rgt
        brow_pts = _catmull_rom_sample([
            (sx * 0.012 * hs * s, 0.114 * hs * fwd * s, 1.775 * s),
            (sx * 0.036 * hs * s, 0.112 * hs * fwd * s, 1.786 * s),
            (sx * 0.062 * hs * s, 0.094 * hs * fwd * s, 1.778 * s),
        ], 7)
        _add_tube_to_bm(bm_f, brow_pts, [0.0085 * s, 0.010 * s, 0.0105 * s, 0.0095 * s, 0.0085 * s, 0.007 * s, 0.005 * s], n_seg=6, mat_index=1)
    face_det_obj = finalize_mesh_object("Yann_FacialFeatures", bm_f, [mats["grizzled_skin"], mats["hair_silver"], mats["hood_void"]], subsurf_levels=1, uv_mode="box")
    bind_and_weight_mesh(face_det_obj, arm_obj, joints, rigid_bone="Head")

    # 2. Curved Black Leather Eye-Patch over RIGHT eye (+rgt = -X in Blender!) + Diagonal Forehead Strap!
    bm_ep = bmesh.new()
    # Curved oval convex leather cup snug over right orbital socket!
    n_eu, n_ev = 9, 7
    ep_grid = []
    for iv in range(n_ev):
        tv = (iv / (n_ev - 1) - 0.5) * 2.0
        row = []
        for iu in range(n_eu):
            tu = (iu / (n_eu - 1) - 0.5) * 2.0
            rad_e = math.hypot(tu, tv)
            # Soft oval rim clamping
            sc = 1.0 / max(1.0, rad_e)
            ux, vx = tu * sc, tv * sc
            bulge = math.sqrt(max(0.0, 1.0 - min(1.0, ux * ux + vx * vx)))
            px = (0.036 + ux * 0.025) * hs * rgt * s
            pz = (1.758 + vx * 0.021) * s
            py = (0.104 * hs + bulge * 0.016) * fwd * s
            row.append(bm_ep.verts.new((px, py, pz)))
        ep_grid.append(row)
    for iv in range(n_ev - 1):
        for iu in range(n_eu - 1):
            f = bm_ep.faces.new((ep_grid[iv][iu], ep_grid[iv][iu + 1], ep_grid[iv + 1][iu + 1], ep_grid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True

    # Diagonal Leather Strap hugging tightly against skull from right ear across eye-patch & forehead to left temple!
    strap_pts = _catmull_rom_sample([
        (0.082 * hs * rgt * s, 0.042 * hs * fwd * s, 1.730 * s),
        (0.038 * hs * rgt * s, 0.114 * hs * fwd * s, 1.760 * s),
        (-0.025 * hs * rgt * s, 0.105 * hs * fwd * s, 1.800 * s),
        (-0.082 * hs * rgt * s, 0.046 * hs * fwd * s, 1.812 * s),
        (-0.086 * hs * rgt * s, -0.048 * hs * fwd * s, 1.780 * s),
        (0.000,                 -0.110 * hs * fwd * s, 1.735 * s),
        (0.085 * hs * rgt * s,  -0.042 * hs * fwd * s, 1.728 * s),
        (0.082 * hs * rgt * s,  0.042 * hs * fwd * s, 1.730 * s),
    ], 28)
    _add_tube_to_bm(bm_ep, strap_pts, [0.0055 * s] * 28, n_seg=6, oval_b=0.35, mat_index=0, cap_start=False, cap_end=False)
    ep_obj = finalize_mesh_object("Yann_EyePatch", bm_ep, [mats["eye_patch_leather"]], subsurf_levels=1, solidify_thickness=0.0035 * s, uv_mode="box")
    bind_and_weight_mesh(ep_obj, arm_obj, joints, rigid_bone="Head")

    # 3. Continuous Swept Silver-Grey Hair Volume Cap + Broad Layered Locks + Full Grizzled Beard & Braided Plait!
    bm_hb = bmesh.new()
    # Continuous SubSurf swept-back hair volume shell centered on BACK of skull (-pi/2), sweeping cleanly off forehead!
    n_hu, n_hv = 16, 7
    h_grid = []
    for iv in range(n_hv):
        tv = iv / (n_hv - 1)  # 0 = lower nape collar hair, 1 = swept-back hairline above brow!
        row = []
        for iu in range(n_hu):
            tu = iu / (n_hu - 1)
            # -pi/2 is exact BACK (-fwd*Y); sweep +/- 112 deg from right temple around back to left temple!
            ang = -math.pi * 0.5 + (tu - 0.5) * math.pi * 1.24
            ca, sa = math.cos(ang), math.sin(ang)
            rx = (0.095 + 0.010 * math.sin(tv * math.pi)) * hs * s
            ry = (0.115 + 0.014 * math.sin(tv * math.pi)) * hs * s
            z_base = 1.665 + tv * 0.205
            if tv > 0.72:
                t_top = (tv - 0.72) / 0.28
                rx *= (1.0 - 0.36 * t_top)
                z_base = 1.820 + 0.056 * math.sin(t_top * math.pi * 0.65)
            wave = math.sin(tu * 12.0 + tv * 3.0) * 0.004 * s
            px = ca * (rx + wave) * rgt
            py = (sa * (ry + wave) - 0.006 * s) * fwd
            row.append(bm_hb.verts.new((px, py, z_base * s)))
        h_grid.append(row)
    for iv in range(n_hv - 1):
        for iu in range(n_hu - 1):
            f = bm_hb.faces.new((h_grid[iv][iu], h_grid[iv][iu + 1], h_grid[iv + 1][iu + 1], h_grid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True

    # Broad sculpted windswept silver-grey hair ridges layered over the hair cap (yann-tavern.jpeg!)
    for hi in range(9):
        u = hi / 8.0
        ang = (u - 0.5) * math.pi * 1.08
        side_x = math.sin(ang)
        pts = _catmull_rom_sample([
            (side_x * 0.072 * hs * rgt * s, (0.088 - abs(side_x) * 0.040) * hs * fwd * s, (1.838 - abs(side_x) * 0.032) * s),
            (side_x * 0.094 * hs * rgt * s, -0.015 * hs * fwd * s, (1.872 - abs(side_x) * 0.058) * s),
            (side_x * 0.102 * hs * rgt * s, -0.108 * hs * fwd * s, (1.798 - abs(side_x) * 0.050) * s),
            (side_x * 0.090 * hs * rgt * s, -0.118 * hs * fwd * s, (1.675 - abs(side_x) * 0.035) * s),
        ], 9)
        _add_tube_to_bm(bm_hb, pts, [0.026 * s, 0.030 * s, 0.030 * s, 0.028 * s, 0.025 * s, 0.022 * s, 0.019 * s, 0.014 * s, 0.008 * s], n_seg=6, oval_b=0.45, mat_index=0)

    # Full sculpted grizzled silver-grey beard covering cheeks & jawline!
    for side in (-1.0, 0.0, 1.0):
        sx = side * rgt
        if side == 0.0:
            b_pts = _catmull_rom_sample([
                (0.0, 0.106 * hs * fwd * s, 1.678 * s),
                (0.0, 0.124 * hs * fwd * s, 1.630 * s),
                (0.0, 0.116 * hs * fwd * s, 1.568 * s),
            ], 8)
            _add_tube_to_bm(bm_hb, b_pts, [0.048 * s, 0.052 * s, 0.050 * s, 0.046 * s, 0.040 * s, 0.034 * s, 0.028 * s, 0.022 * s], n_seg=8, oval_b=0.78, mat_index=0)
        else:
            for tier in (0, 1):
                c_pts = _catmull_rom_sample([
                    (sx * (0.084 - tier * 0.026) * hs * s, (0.032 + tier * 0.048) * hs * fwd * s, (1.728 - tier * 0.022) * s),
                    (sx * (0.078 - tier * 0.022) * hs * s, (0.072 + tier * 0.038) * hs * fwd * s, (1.658 - tier * 0.020) * s),
                    (sx * (0.040 - tier * 0.016) * hs * s, (0.102 + tier * 0.018) * hs * fwd * s, (1.592 - tier * 0.016) * s),
                ], 8)
                _add_tube_to_bm(bm_hb, c_pts, [0.026 * s, 0.030 * s, 0.032 * s, 0.030 * s, 0.028 * s, 0.024 * s, 0.018 * s, 0.012 * s], n_seg=7, oval_b=0.72, mat_index=0)
            m_pts = _catmull_rom_sample([
                (0.0, 0.118 * hs * fwd * s, 1.696 * s),
                (sx * 0.035 * hs * s, 0.114 * hs * fwd * s, 1.686 * s),
                (sx * 0.064 * hs * s, 0.094 * hs * fwd * s, 1.662 * s),
            ], 7)
            _add_tube_to_bm(bm_hb, m_pts, [0.016 * s, 0.018 * s, 0.017 * s, 0.015 * s, 0.013 * s, 0.010 * s, 0.006 * s], n_seg=6, mat_index=0)

    # Signature Thick Braided Chin-Plait hanging onto chest with dark leather tie-cord!
    plait_pts = _catmull_rom_sample([
        (0.0, 0.116 * hs * fwd * s, 1.595 * s),
        (0.0, 0.128 * hs * fwd * s, 1.525 * s),
        (0.0, 0.135 * hs * fwd * s, 1.460 * s),
        (0.0, 0.130 * hs * fwd * s, 1.415 * s),
    ], 12)
    _add_tube_to_bm(bm_hb, plait_pts, [0.025 * s * (1.0 - 0.62 * (i / 11.0)) for i in range(12)], n_seg=8, mat_index=0, twist_rate=11.0, flute_amp=0.22, flute_freq=3)
    tie_p = plait_pts[-3]
    ret_tie = bmesh.ops.create_cone(bm_hb, cap_ends=True, segments=10, radius1=0.016 * s, radius2=0.016 * s, depth=0.016 * s, matrix=Matrix.Translation(tie_p))
    for v in ret_tie["verts"]:
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True

    hair_beard_obj = finalize_mesh_object("Yann_HairAndBeard", bm_hb, [mats["hair_silver"], mats["dark_leather"]], subsurf_levels=1, uv_mode="cylindrical")
    bind_and_weight_mesh(hair_beard_obj, arm_obj, joints, domain="HEAD")

    # 4. Laced Leather Waistcoat beneath open sea-coat (front chest & belly!)
    waistcoat_stations = [
        (0.920, 0.184 * hw, 0.136 * cd, 0.134 * cd, 0.002, 0.35),
        (1.060, 0.172 * ww, 0.130 * cd, 0.124 * cd, 0.004, 0.30),
        (1.220, 0.186 * cw, 0.144 * cd, 0.132 * cd, 0.004, 0.25),
        (1.370, 0.198 * cw, 0.146 * cd, 0.134 * cd, 0.000, 0.20),
        (1.480, 0.185 * sw, 0.120 * cd, 0.126 * cd, -0.004, 0.15),
    ]
    wc_obj = create_sculpted_garment(
        "Yann_LacedWaistcoat", spec, joints, mats["oiled_brigandine"],
        waistcoat_stations, n_seg=22, fold_amp=0.004, open_front_angle=0.20,
        solidify=0.009, subsurf=1, domain="TORSO_ARMOR",
    )
    bind_and_weight_mesh(wc_obj, arm_obj, joints, domain="TORSO_ARMOR")

    belt_obj = create_waist_belt_and_buckle("Yann_Belt", spec, joints, mats["dark_leather"], mats["antique_gold"], z_u=1.02, thick=0.042)
    bind_and_weight_mesh(belt_obj, arm_obj, joints, rigid_bone="Hips")

    # 5. Weathered Wet Olive-Brown Oilskin Sea-Coat with Wide Sculpted Notched Lapels!
    ycoat_stations = [
        (0.460, 0.268 * hw, 0.200 * cd, 0.228 * cd, -0.010, 1.25),
        (0.680, 0.236 * hw, 0.176 * cd, 0.196 * cd, -0.006, 0.95),
        (0.920, 0.202 * hw, 0.156 * cd, 0.162 * cd, -0.002, 0.65),
        (1.070, 0.192 * ww, 0.152 * cd, 0.148 * cd, 0.002, 0.50),
        (1.230, 0.208 * cw, 0.162 * cd, 0.154 * cd, 0.002, 0.45),
        (1.385, 0.222 * cw, 0.164 * cd, 0.156 * cd, -0.002, 0.35),
        (1.500, 0.220 * sw, 0.148 * cd, 0.150 * cd, -0.006, 0.25),
        (1.575, 0.132 * hs, 0.118 * hs, 0.130 * hs, -0.006, 0.20),
    ]
    ycoat_obj = create_sculpted_garment(
        "Yann_OilskinSeaCoat", spec, joints, mats["yann_oilskin"],
        ycoat_stations, n_seg=24, fold_amp=0.010, open_front_angle=0.72,
        solidify=0.014, subsurf=1, domain="COAT_SKIRT",
    )
    bind_and_weight_mesh(ycoat_obj, arm_obj, joints, domain="COAT_SKIRT")

    # Wide Sculpted Notched Coat Lapels folded cleanly over chest (yann-tavern.jpeg!)
    bm_lp = bmesh.new()
    for side in (-1.0, 1.0):
        sx = side * rgt
        l_pts = [
            (Vector((sx * 0.068 * cw * s, 0.162 * cd * fwd * s, 1.165 * s)), Vector((sx * 0.125 * cw * s, 0.172 * cd * fwd * s, 1.205 * s))),
            (Vector((sx * 0.072 * cw * s, 0.166 * cd * fwd * s, 1.295 * s)), Vector((sx * 0.185 * cw * s, 0.168 * cd * fwd * s, 1.340 * s))),
            (Vector((sx * 0.074 * cw * s, 0.162 * cd * fwd * s, 1.390 * s)), Vector((sx * 0.148 * cw * s, 0.156 * cd * fwd * s, 1.405 * s))),
            (Vector((sx * 0.078 * cw * s, 0.152 * cd * fwd * s, 1.460 * s)), Vector((sx * 0.182 * sw * s, 0.140 * cd * fwd * s, 1.490 * s))),
            (Vector((sx * 0.092 * hs * s, 0.105 * hs * fwd * s, 1.550 * s)), Vector((sx * 0.145 * hs * s, 0.095 * hs * fwd * s, 1.572 * s))),
        ]
        rows = []
        for p_in, p_out in l_pts:
            p_mid = p_in.lerp(p_out, 0.5) + Vector((0, 0.012 * fwd * s, 0))
            rows.append([bm_lp.verts.new(p_in), bm_lp.verts.new(p_mid), bm_lp.verts.new(p_out)])
        for ri in range(len(rows) - 1):
            for ci in range(2):
                f = bm_lp.faces.new((rows[ri][ci], rows[ri][ci + 1], rows[ri + 1][ci + 1], rows[ri + 1][ci]))
                f.material_index = 0
                f.smooth = True

    lapel_obj = finalize_mesh_object("Yann_CoatLapels", bm_lp, [mats["yann_oilskin"]], subsurf_levels=1, solidify_thickness=0.011 * s, uv_mode="box")
    bind_and_weight_mesh(lapel_obj, arm_obj, joints, domain="TORSO_ARMOR")

    # Thick turned-back oilskin coat cuffs around both forearms
    for side in (-1.0, 1.0):
        tag = "R" if side > 0 else "L"
        p_c = joints[f"fa_{tag}"].lerp(joints[f"ha_{tag}"], 0.72)
        d_c = (joints[f"ha_{tag}"] - joints[f"fa_{tag}"]).normalized()
        bm_cf = bmesh.new()
        _add_tube_to_bm(bm_cf, [p_c - d_c * (0.045 * s), p_c + d_c * (0.045 * s)], [0.056 * s, 0.062 * s], n_seg=12, mat_index=0, cap_start=False, cap_end=False)
        cf_obj = finalize_mesh_object(f"Yann_CoatCuff_{tag}", bm_cf, [mats["yann_oilskin"]], subsurf_levels=1, solidify_thickness=0.010 * s)
        bind_and_weight_mesh(cf_obj, arm_obj, joints, rigid_bone=f"ForeArm_{tag}")


# =============================================================================
# 4. CHARACTER-SPACE QUATERNION POSE & BEZIER NLA ANIMATION ENGINE
# =============================================================================
class PoseHelper:
    """
    Applies intuitive character-space rotations cleanly to any PoseBone regardless
    of Blender bone roll or hero (+Y) vs Yann (-Y) facing!
      M_local = R_rest^T @ M_char @ R_rest
    """
    def __init__(self, arm_obj, joints):
        self.arm_obj = arm_obj
        self.joints = joints
        self.fwd = joints["fwd"]
        self.rgt = joints["rgt"]
        self.s = joints["s"]
        self.axis_R = Vector((self.rgt, 0.0, 0.0))
        self.axis_F = Vector((0.0, self.fwd, 0.0))
        self.axis_U = Vector((0.0, 0.0, 1.0))

        self.rest_rot = {}
        for pb in arm_obj.pose.bones:
            pb.rotation_mode = "QUATERNION"
            self.rest_rot[pb.name] = pb.bone.matrix_local.to_3x3().normalized()

    def reset(self):
        for pb in self.arm_obj.pose.bones:
            pb.location = (0.0, 0.0, 0.0)
            pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))
            pb.scale = (1.0, 1.0, 1.0)

    def _apply_char_mat(self, bname, M_char):
        pb = self.arm_obj.pose.bones[bname]
        R = self.rest_rot[bname]
        M_local = R.transposed() @ M_char @ R
        pb.rotation_quaternion = M_local.to_quaternion()

    def set_hips_offset(self, dx_r=0.0, dy_f=0.0, dz_u=0.0):
        """Translates Hips cleanly in character space (Right, Forward, Up)."""
        pb = self.arm_obj.pose.bones["Hips"]
        v_char = self.axis_R * (dx_r * self.s) + self.axis_F * (dy_f * self.s) + self.axis_U * (dz_u * self.s)
        R = self.rest_rot["Hips"]
        pb.location = R.transposed() @ v_char

    def torso(self, bname, lean_fwd=0.0, turn_left=0.0, lean_right=0.0):
        """Positive lean_fwd leans forward; turn_left turns left; lean_right leans right."""
        M = (
            Matrix.Rotation(turn_left, 3, self.axis_U)
            @ Matrix.Rotation(lean_right, 3, self.axis_F)
            @ Matrix.Rotation(-lean_fwd, 3, self.axis_R)
        )
        self._apply_char_mat(bname, M)

    def limb(self, bname, swing_fwd=0.0, abduct_out=0.0, twist_in=0.0):
        """
        For downward-pointing arms & legs (and cloak bones!):
          - swing_fwd > 0 swings limb FORWARD (+axis_F)
          - abduct_out > 0 swings limb OUTWARD away from centerline (auto-mirrored for _L vs _R!)
          - twist_in > 0 twists limb inward around vertical/bone axis
        """
        side = 1.0 if bname.endswith("_R") else (-1.0 if bname.endswith("_L") else 0.0)
        # Around axis_F: +angle sends -Z toward -R (Left), so -side * abduct_out always abducts OUTWARD!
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


def _create_action_nla(arm_obj, clip_name, joints, key_fn, frame_list, cyclic=True):
    """Records a smooth Bezier Action across `frame_list` and pushes it to a named NLA track."""
    act = bpy.data.actions.new(name=clip_name)
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    arm_obj.animation_data.action = act

    ph = PoseHelper(arm_obj, joints)
    for fr, phase in frame_list:
        ph.reset()
        key_fn(ph, phase)
        ph.keyframe_all(fr)

    # Smooth Bezier AUTO_CLAMPED interpolation across all fcurves (zero robotic linear snapping!)
    for fc in act.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.handle_left_type = "AUTO_CLAMPED"
            kp.handle_right_type = "AUTO_CLAMPED"
        fc.update()

    # Push to dedicated named NLA track so glTF exports exact clip name!
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = clip_name
    strip = track.strips.new(clip_name, start=1, action=act)
    strip.name = clip_name
    track.mute = False
    arm_obj.animation_data.action = None
    return act


def build_hero_animations(arm_obj, spec, joints):
    """Builds all 11 smooth Bezier skeletal animation clips required for every hero .glb!"""
    kind = spec["kind"]
    # Subtle class personality weights (Garde = heavy grounded, Passeur = agile, Barde = poised, Ombrier = eerie!)
    heavy = 1.15 if kind == "garde" else 0.92 if kind == "barde" else 1.0

    # 1. Idle (2.4s = 72 frames, proud live 3D showcase & exploration idle!)
    def pose_idle(ph, t):
        br = math.sin(t * 2.0 * math.pi)
        sw = math.sin(t * 2.0 * math.pi + 0.8)
        ph.set_hips_offset(dx_r=0.006 * sw, dz_u=-0.012 + 0.005 * br)
        ph.torso("Hips", lean_fwd=0.02, turn_left=0.06, lean_right=-0.015 * sw)
        ph.torso("Spine", lean_fwd=0.03 + 0.015 * br, turn_left=-0.02)
        ph.torso("Spine1", lean_fwd=0.02 + 0.018 * br, turn_left=-0.02)
        ph.torso("Chest", lean_fwd=-0.02 + 0.022 * br, turn_left=-0.04)
        ph.torso("Neck", lean_fwd=-0.01, turn_left=0.02)
        ph.torso("Head", lean_fwd=0.02 - 0.015 * br, turn_left=0.03 * sw)
        # Relaxed lowered arms from 34 deg A-pose (abduct_out = -0.44 pulls nicely down beside hips!)
        ph.limb("Shoulder_L", abduct_out=-0.04)
        ph.limb("UpperArm_L", swing_fwd=0.08 + 0.02 * br, abduct_out=-0.46)
        ph.limb("ForeArm_L", swing_fwd=0.28 + 0.03 * br, abduct_out=-0.05)
        ph.limb("Shoulder_R", abduct_out=-0.04)
        ph.limb("UpperArm_R", swing_fwd=0.14 + 0.02 * br, abduct_out=-0.42)
        ph.limb("ForeArm_R", swing_fwd=0.38 + 0.03 * br, abduct_out=0.04)
        # Grounded heroic stance (subtle knee bend so legs look athletic, never stiff!)
        ph.limb("Thigh_L", swing_fwd=0.06, abduct_out=0.04)
        ph.limb("Shin_L", swing_fwd=-0.10)
        ph.limb("Foot_L", swing_fwd=0.04)
        ph.limb("Thigh_R", swing_fwd=-0.04, abduct_out=0.04)
        ph.limb("Shin_R", swing_fwd=-0.06)
        ph.limb("Foot_R", swing_fwd=0.08)
        # Gentle Atlantic sea-breeze cloak sway
        ph.limb("CloakTop", swing_fwd=-0.08 - 0.03 * br)
        ph.limb("CloakMid", swing_fwd=-0.12 - 0.06 * sw)
        ph.limb("CloakHem", swing_fwd=-0.14 - 0.09 * math.sin(t * 2.0 * math.pi + 1.5))

    _create_action_nla(arm_obj, "Idle", joints, pose_idle, [(1 + i * 9, i / 8.0) for i in range(9)])

    # 2. Walk (1.0s = 30 frames, grounded realistic stride with pelvic counter-rotation!)
    def pose_walk(ph, t):
        a = t * 2.0 * math.pi
        sa, ca = math.sin(a), math.cos(a)
        bob = abs(math.cos(a)) * 0.034 - 0.028
        ph.set_hips_offset(dx_r=0.020 * sa, dz_u=bob)
        ph.torso("Hips", lean_fwd=0.06, turn_left=-0.11 * sa, lean_right=0.04 * sa)
        ph.torso("Spine", lean_fwd=0.04, turn_left=0.06 * sa)
        ph.torso("Chest", lean_fwd=0.03, turn_left=0.10 * sa)
        ph.torso("Head", lean_fwd=-0.05, turn_left=-0.05 * sa)
        # Legs: L forward at sin(a)>0, R forward at sin(a)<0
        l_th = 0.42 * sa
        r_th = -0.42 * sa
        l_kn = -max(0.06, -0.58 * ca + 0.14) if sa > -0.2 else -max(0.06, 0.25 * (-sa))
        r_kn = -max(0.06, 0.58 * ca + 0.14) if sa < 0.2 else -max(0.06, 0.25 * sa)
        ph.limb("Thigh_L", swing_fwd=l_th, abduct_out=0.02)
        ph.limb("Shin_L", swing_fwd=l_kn)
        ph.limb("Foot_L", swing_fwd=0.16 * ca - 0.05)
        ph.limb("Thigh_R", swing_fwd=r_th, abduct_out=0.02)
        ph.limb("Shin_R", swing_fwd=r_kn)
        ph.limb("Foot_R", swing_fwd=-0.16 * ca - 0.05)
        # Opposing arms
        ph.limb("UpperArm_L", swing_fwd=-0.34 * sa + 0.05, abduct_out=-0.46)
        ph.limb("ForeArm_L", swing_fwd=0.28 + 0.16 * max(0.0, -sa))
        ph.limb("UpperArm_R", swing_fwd=0.26 * sa + 0.12, abduct_out=-0.42)
        ph.limb("ForeArm_R", swing_fwd=0.38 + 0.12 * max(0.0, sa))
        # Trailing cloak
        ph.limb("CloakTop", swing_fwd=-0.22 - 0.04 * abs(sa))
        ph.limb("CloakMid", swing_fwd=-0.26 - 0.08 * math.cos(2 * a))
        ph.limb("CloakHem", swing_fwd=-0.28 - 0.10 * math.sin(2 * a))

    _create_action_nla(arm_obj, "Walk", joints, pose_walk, [(1 + i * 3, i / 10.0) for i in range(11)])

    # 3. Run (0.67s = 20 frames, athletic forward-leaning storm sprint!)
    def pose_run(ph, t):
        a = t * 2.0 * math.pi
        sa, ca = math.sin(a), math.cos(a)
        bob = abs(math.cos(a)) * 0.055 - 0.075
        ph.set_hips_offset(dx_r=0.018 * sa, dz_u=bob)
        ph.torso("Hips", lean_fwd=0.16, turn_left=-0.15 * sa)
        ph.torso("Spine", lean_fwd=0.12, turn_left=0.08 * sa)
        ph.torso("Chest", lean_fwd=0.10, turn_left=0.15 * sa)
        ph.torso("Neck", lean_fwd=-0.10)
        ph.torso("Head", lean_fwd=-0.14, turn_left=-0.06 * sa)
        ph.limb("Thigh_L", swing_fwd=0.72 * sa + 0.10)
        ph.limb("Shin_L", swing_fwd=-0.18 - 0.85 * max(0.0, -ca) - 0.35 * max(0.0, sa))
        ph.limb("Foot_L", swing_fwd=0.22 * ca)
        ph.limb("Thigh_R", swing_fwd=-0.72 * sa + 0.10)
        ph.limb("Shin_R", swing_fwd=-0.18 - 0.85 * max(0.0, ca) - 0.35 * max(0.0, -sa))
        ph.limb("Foot_R", swing_fwd=-0.22 * ca)
        ph.limb("UpperArm_L", swing_fwd=-0.68 * sa + 0.08, abduct_out=-0.42)
        ph.limb("ForeArm_L", swing_fwd=0.92 + 0.25 * max(0.0, -sa))
        ph.limb("UpperArm_R", swing_fwd=0.52 * sa + 0.16, abduct_out=-0.36)
        ph.limb("ForeArm_R", swing_fwd=0.82 + 0.20 * max(0.0, sa))
        ph.limb("CloakTop", swing_fwd=-0.52 - 0.06 * abs(sa))
        ph.limb("CloakMid", swing_fwd=-0.44 - 0.12 * math.cos(2 * a))
        ph.limb("CloakHem", swing_fwd=-0.38 - 0.16 * math.sin(2 * a))

    _create_action_nla(arm_obj, "Run", joints, pose_run, [(1 + i * 2, i / 10.0) for i in range(11)])

    # 4. BattleIdle (1.8s = 54 frames, low wide Soulsborne/FF7 combat stance!)
    def pose_battle_idle(ph, t):
        br = math.sin(t * 2.0 * math.pi)
        ph.set_hips_offset(dz_u=-0.085 + 0.012 * br)
        ph.torso("Hips", lean_fwd=0.10, turn_left=-0.28)
        ph.torso("Spine", lean_fwd=0.08 + 0.02 * br, turn_left=0.08)
        ph.torso("Chest", lean_fwd=0.06 + 0.025 * br, turn_left=0.14)
        ph.torso("Neck", lean_fwd=-0.06, turn_left=0.06)
        ph.torso("Head", lean_fwd=-0.08, turn_left=0.06)
        # Wide braced combat legs
        ph.limb("Thigh_L", swing_fwd=0.38, abduct_out=0.14)
        ph.limb("Shin_L", swing_fwd=-0.44)
        ph.limb("Foot_L", swing_fwd=0.10)
        ph.limb("Thigh_R", swing_fwd=-0.28, abduct_out=0.14)
        ph.limb("Shin_R", swing_fwd=-0.26)
        ph.limb("Foot_R", swing_fwd=0.22)
        # Weapon poised high-ready in Hand_R, off-hand warding forward!
        ph.limb("Shoulder_R", abduct_out=0.06)
        ph.limb("UpperArm_R", swing_fwd=0.52 + 0.05 * br, abduct_out=-0.14, twist_in=0.25)
        ph.limb("ForeArm_R", swing_fwd=0.88 + 0.04 * br)
        ph.limb("Shoulder_L", abduct_out=0.04)
        ph.limb("UpperArm_L", swing_fwd=0.44 - 0.04 * br, abduct_out=-0.24, twist_in=0.30)
        ph.limb("ForeArm_L", swing_fwd=0.72 + 0.04 * br)
        ph.limb("CloakTop", swing_fwd=-0.22 - 0.05 * br)
        ph.limb("CloakMid", swing_fwd=-0.20 - 0.08 * math.cos(t * 2.0 * math.pi))
        ph.limb("CloakHem", swing_fwd=-0.18 - 0.10 * br)

    _create_action_nla(arm_obj, "BattleIdle", joints, pose_battle_idle, [(1 + i * 6, i / 9.0) for i in range(10)])

    # 5. Attack (0.90s = 27 frames: weighty windup -> explosive diagonal cleave -> follow-through -> recovery!)
    def pose_attack(ph, t):
        if t < 0.34:
            # Coil back & raise weapon high overhead/right!
            u = t / 0.34
            ph.set_hips_offset(dy_f=-0.06 * u, dz_u=-0.09 - 0.03 * u)
            ph.torso("Hips", lean_fwd=0.05, turn_left=-0.52 * u)
            ph.torso("Spine", lean_fwd=-0.06 * u, turn_left=-0.22 * u)
            ph.torso("Chest", lean_fwd=-0.10 * u, turn_left=-0.30 * u)
            ph.torso("Head", lean_fwd=0.05, turn_left=0.55 * u)
            ph.limb("UpperArm_R", swing_fwd=0.52 + 1.45 * u, abduct_out=0.28 * u, twist_in=-0.35 * u)
            ph.limb("ForeArm_R", swing_fwd=0.85 + 0.35 * u)
            ph.limb("UpperArm_L", swing_fwd=0.45 + 0.35 * u, abduct_out=-0.22)
            ph.limb("ForeArm_L", swing_fwd=0.72)
            ph.limb("Thigh_L", swing_fwd=0.38 + 0.12 * u, abduct_out=0.14)
            ph.limb("Shin_L", swing_fwd=-0.46 - 0.10 * u)
            ph.limb("Thigh_R", swing_fwd=-0.32, abduct_out=0.16)
            ph.limb("Shin_R", swing_fwd=-0.32)
            ph.limb("CloakTop", swing_fwd=-0.24 - 0.18 * u)
            ph.limb("CloakMid", swing_fwd=-0.26 - 0.20 * u)
            ph.limb("CloakHem", swing_fwd=-0.24 - 0.22 * u)
        elif t < 0.62:
            # Explosive forward cleaving strike!
            u = (t - 0.34) / 0.28
            ph.set_hips_offset(dy_f=-0.06 + 0.24 * u, dz_u=-0.12 + 0.02 * u)
            ph.torso("Hips", lean_fwd=0.05 + 0.20 * u, turn_left=-0.52 + 1.05 * u)
            ph.torso("Spine", lean_fwd=-0.06 + 0.24 * u, turn_left=-0.22 + 0.48 * u)
            ph.torso("Chest", lean_fwd=-0.10 + 0.28 * u, turn_left=-0.30 + 0.65 * u)
            ph.torso("Head", lean_fwd=-0.14 * u, turn_left=0.55 - 0.90 * u)
            ph.limb("UpperArm_R", swing_fwd=1.97 - 1.78 * u, abduct_out=0.28 - 0.68 * u, twist_in=-0.35 + 1.10 * u)
            ph.limb("ForeArm_R", swing_fwd=1.20 - 0.85 * u)
            ph.limb("UpperArm_L", swing_fwd=0.80 - 1.05 * u, abduct_out=0.15 * u)
            ph.limb("ForeArm_L", swing_fwd=0.72 - 0.20 * u)
            ph.limb("Thigh_L", swing_fwd=0.50 + 0.20 * u, abduct_out=0.15)
            ph.limb("Shin_L", swing_fwd=-0.56 - 0.12 * u)
            ph.limb("Thigh_R", swing_fwd=-0.32 - 0.25 * u, abduct_out=0.14)
            ph.limb("Shin_R", swing_fwd=-0.32 + 0.15 * u)
            ph.limb("CloakTop", swing_fwd=-0.42 - 0.35 * u)
            ph.limb("CloakMid", swing_fwd=-0.46 - 0.38 * u)
            ph.limb("CloakHem", swing_fwd=-0.46 - 0.40 * u)
        else:
            # Smooth recovery to BattleIdle
            u = (t - 0.62) / 0.38
            ph.set_hips_offset(dy_f=0.18 * (1.0 - u), dz_u=-0.10 + 0.015 * u)
            ph.torso("Hips", lean_fwd=0.25 * (1.0 - u) + 0.10 * u, turn_left=0.53 * (1.0 - u) - 0.28 * u)
            ph.torso("Spine", lean_fwd=0.18 * (1.0 - u) + 0.08 * u, turn_left=0.26 * (1.0 - u) + 0.08 * u)
            ph.torso("Chest", lean_fwd=0.18 * (1.0 - u) + 0.06 * u, turn_left=0.35 * (1.0 - u) + 0.14 * u)
            ph.torso("Head", lean_fwd=-0.14 * (1.0 - u) - 0.08 * u, turn_left=-0.35 * (1.0 - u) + 0.06 * u)
            ph.limb("UpperArm_R", swing_fwd=0.19 * (1.0 - u) + 0.52 * u, abduct_out=-0.40 * (1.0 - u) - 0.14 * u, twist_in=0.75 * (1.0 - u) + 0.25 * u)
            ph.limb("ForeArm_R", swing_fwd=0.35 * (1.0 - u) + 0.88 * u)
            ph.limb("UpperArm_L", swing_fwd=-0.25 * (1.0 - u) + 0.44 * u, abduct_out=0.15 * (1.0 - u) - 0.24 * u)
            ph.limb("ForeArm_L", swing_fwd=0.52 * (1.0 - u) + 0.72 * u)
            ph.limb("Thigh_L", swing_fwd=0.70 * (1.0 - u) + 0.38 * u, abduct_out=0.14)
            ph.limb("Shin_L", swing_fwd=-0.68 * (1.0 - u) - 0.44 * u)
            ph.limb("Thigh_R", swing_fwd=-0.57 * (1.0 - u) - 0.28 * u, abduct_out=0.14)
            ph.limb("Shin_R", swing_fwd=-0.17 * (1.0 - u) - 0.26 * u)
            ph.limb("CloakTop", swing_fwd=-0.77 * (1.0 - u) - 0.22 * u)
            ph.limb("CloakMid", swing_fwd=-0.84 * (1.0 - u) - 0.20 * u)
            ph.limb("CloakHem", swing_fwd=-0.86 * (1.0 - u) - 0.18 * u)

    _create_action_nla(arm_obj, "Attack", joints, pose_attack, [(1, 0.0), (5, 0.17), (10, 0.34), (14, 0.48), (18, 0.62), (23, 0.81), (28, 1.0)], cyclic=False)

    # 6. SkillCast (1.10s = 33 frames: heroic rise & skyward power channel -> commanding forward slam/release!)
    def pose_skill(ph, t):
        if t < 0.45:
            u = t / 0.45
            ph.set_hips_offset(dz_u=-0.08 + 0.06 * u)
            ph.torso("Hips", lean_fwd=-0.06 * u)
            ph.torso("Spine", lean_fwd=-0.10 * u)
            ph.torso("Chest", lean_fwd=-0.14 * u)
            ph.torso("Head", lean_fwd=-0.12 * u)
            ph.limb("UpperArm_R", swing_fwd=0.52 + 1.65 * u, abduct_out=0.30 * u)
            ph.limb("ForeArm_R", swing_fwd=0.80 - 0.35 * u)
            ph.limb("UpperArm_L", swing_fwd=0.44 + 1.45 * u, abduct_out=0.25 * u)
            ph.limb("ForeArm_L", swing_fwd=0.70 - 0.30 * u)
            ph.limb("Thigh_L", swing_fwd=0.30, abduct_out=0.18)
            ph.limb("Shin_L", swing_fwd=-0.34)
            ph.limb("Thigh_R", swing_fwd=-0.22, abduct_out=0.18)
            ph.limb("Shin_R", swing_fwd=-0.24)
            ph.limb("CloakTop", swing_fwd=-0.30 - 0.45 * u)
            ph.limb("CloakMid", swing_fwd=-0.32 - 0.48 * u)
            ph.limb("CloakHem", swing_fwd=-0.30 - 0.50 * u)
        elif t < 0.72:
            u = (t - 0.45) / 0.27
            ph.set_hips_offset(dy_f=0.16 * u, dz_u=-0.02 - 0.14 * u)
            ph.torso("Hips", lean_fwd=-0.06 + 0.32 * u)
            ph.torso("Spine", lean_fwd=-0.10 + 0.30 * u)
            ph.torso("Chest", lean_fwd=-0.14 + 0.32 * u)
            ph.torso("Head", lean_fwd=-0.12 - 0.04 * u)
            ph.limb("UpperArm_R", swing_fwd=2.17 - 1.40 * u, abduct_out=0.30 - 0.45 * u)
            ph.limb("ForeArm_R", swing_fwd=0.45 - 0.15 * u)
            ph.limb("UpperArm_L", swing_fwd=1.89 - 1.00 * u, abduct_out=0.25 - 0.30 * u)
            ph.limb("ForeArm_L", swing_fwd=0.40 - 0.15 * u)
            ph.limb("Thigh_L", swing_fwd=0.30 + 0.32 * u, abduct_out=0.18)
            ph.limb("Shin_L", swing_fwd=-0.34 - 0.36 * u)
            ph.limb("Thigh_R", swing_fwd=-0.22 - 0.22 * u, abduct_out=0.18)
            ph.limb("Shin_R", swing_fwd=-0.24 - 0.12 * u)
            ph.limb("CloakTop", swing_fwd=-0.75 - 0.20 * u)
            ph.limb("CloakMid", swing_fwd=-0.80 - 0.15 * u)
            ph.limb("CloakHem", swing_fwd=-0.80 - 0.15 * u)
        else:
            u = (t - 0.72) / 0.28
            ph.set_hips_offset(dy_f=0.16 * (1.0 - u), dz_u=-0.16 * (1.0 - u) - 0.085 * u)
            ph.torso("Hips", lean_fwd=0.26 * (1.0 - u) + 0.10 * u, turn_left=-0.28 * u)
            ph.torso("Spine", lean_fwd=0.20 * (1.0 - u) + 0.08 * u)
            ph.torso("Chest", lean_fwd=0.18 * (1.0 - u) + 0.06 * u)
            ph.limb("UpperArm_R", swing_fwd=0.77 * (1.0 - u) + 0.52 * u, abduct_out=-0.15)
            ph.limb("ForeArm_R", swing_fwd=0.30 * (1.0 - u) + 0.88 * u)
            ph.limb("UpperArm_L", swing_fwd=0.89 * (1.0 - u) + 0.44 * u, abduct_out=-0.15)
            ph.limb("ForeArm_L", swing_fwd=0.25 * (1.0 - u) + 0.72 * u)
            ph.limb("Thigh_L", swing_fwd=0.62 * (1.0 - u) + 0.38 * u, abduct_out=0.16)
            ph.limb("Shin_L", swing_fwd=-0.70 * (1.0 - u) - 0.44 * u)
            ph.limb("Thigh_R", swing_fwd=-0.44 * (1.0 - u) - 0.28 * u, abduct_out=0.16)
            ph.limb("Shin_R", swing_fwd=-0.36 * (1.0 - u) - 0.26 * u)
            ph.limb("CloakTop", swing_fwd=-0.95 * (1.0 - u) - 0.22 * u)
            ph.limb("CloakMid", swing_fwd=-0.95 * (1.0 - u) - 0.20 * u)
            ph.limb("CloakHem", swing_fwd=-0.95 * (1.0 - u) - 0.18 * u)

    _create_action_nla(arm_obj, "SkillCast", joints, pose_skill, [(1, 0.0), (8, 0.22), (16, 0.45), (21, 0.58), (25, 0.72), (34, 1.0)], cyclic=False)

    # 7. Parry (0.55s = 16 frames: crisp diagonal weapon guard deflection!)
    def pose_parry(ph, t):
        p = math.sin(t * math.pi) ** 0.75
        ph.set_hips_offset(dy_f=-0.04 * p, dz_u=-0.085 - 0.055 * p)
        ph.torso("Hips", lean_fwd=0.12 + 0.08 * p, turn_left=-0.28 + 0.42 * p)
        ph.torso("Chest", lean_fwd=0.06 + 0.10 * p, turn_left=0.14 + 0.32 * p)
        ph.torso("Head", lean_fwd=0.06 * p, turn_left=-0.22 * p)
        ph.limb("UpperArm_R", swing_fwd=0.52 + 0.72 * p, abduct_out=-0.14 - 0.38 * p, twist_in=0.25 + 0.75 * p)
        ph.limb("ForeArm_R", swing_fwd=0.88 + 0.45 * p)
        ph.limb("UpperArm_L", swing_fwd=0.44 + 0.65 * p, abduct_out=-0.24 - 0.22 * p)
        ph.limb("ForeArm_L", swing_fwd=0.72 + 0.55 * p)
        ph.limb("Thigh_L", swing_fwd=0.46 + 0.12 * p, abduct_out=0.16)
        ph.limb("Shin_L", swing_fwd=-0.52 - 0.14 * p)
        ph.limb("Thigh_R", swing_fwd=-0.34, abduct_out=0.16)
        ph.limb("Shin_R", swing_fwd=-0.32)
        ph.limb("CloakTop", swing_fwd=-0.22 - 0.28 * p)
        ph.limb("CloakMid", swing_fwd=-0.22 - 0.34 * p)
        ph.limb("CloakHem", swing_fwd=-0.22 - 0.36 * p)

    _create_action_nla(arm_obj, "Parry", joints, pose_parry, [(1, 0.0), (5, 0.25), (9, 0.5), (13, 0.75), (17, 1.0)], cyclic=False)

    # 8. Dodge (0.55s = 16 frames: agile low evasive sidestep duck!)
    def pose_dodge(ph, t):
        p = math.sin(t * math.pi)
        ph.set_hips_offset(dx_r=-0.12 * p, dz_u=-0.085 - 0.20 * p)
        ph.torso("Hips", lean_fwd=0.15 + 0.26 * p, lean_right=-0.18 * p)
        ph.torso("Spine", lean_fwd=0.12 + 0.16 * p)
        ph.torso("Chest", lean_fwd=0.10 + 0.16 * p, turn_left=0.25 * p)
        ph.torso("Head", lean_fwd=-0.18 * p)
        ph.limb("UpperArm_R", swing_fwd=0.15 - 0.35 * p, abduct_out=-0.32)
        ph.limb("ForeArm_R", swing_fwd=0.95)
        ph.limb("UpperArm_L", swing_fwd=0.25 + 0.35 * p, abduct_out=-0.36)
        ph.limb("ForeArm_L", swing_fwd=1.05)
        ph.limb("Thigh_L", swing_fwd=0.55 + 0.45 * p, abduct_out=0.22)
        ph.limb("Shin_L", swing_fwd=-0.65 - 0.55 * p)
        ph.limb("Thigh_R", swing_fwd=-0.35 - 0.25 * p, abduct_out=0.22)
        ph.limb("Shin_R", swing_fwd=-0.40 - 0.35 * p)
        ph.limb("CloakTop", swing_fwd=-0.35 - 0.55 * p)
        ph.limb("CloakMid", swing_fwd=-0.40 - 0.55 * p)
        ph.limb("CloakHem", swing_fwd=-0.42 - 0.55 * p)

    _create_action_nla(arm_obj, "Dodge", joints, pose_dodge, [(1, 0.0), (5, 0.25), (9, 0.5), (13, 0.75), (17, 1.0)], cyclic=False)

    # 9. Hurt (0.50s = 15 frames: visceral hit recoil!)
    def pose_hurt(ph, t):
        p = math.sin(min(1.0, t / 0.65) * math.pi * 0.5) if t < 0.35 else max(0.0, 1.0 - (t - 0.35) / 0.65)
        ph.set_hips_offset(dy_f=-0.12 * p, dz_u=-0.085 - 0.05 * p)
        ph.torso("Hips", lean_fwd=-0.14 * p, turn_left=-0.25 * p)
        ph.torso("Spine", lean_fwd=-0.18 * p)
        ph.torso("Chest", lean_fwd=-0.22 * p, turn_left=-0.22 * p)
        ph.torso("Head", lean_fwd=-0.26 * p, lean_right=0.14 * p)
        ph.limb("UpperArm_R", swing_fwd=0.35 - 0.45 * p, abduct_out=0.32 * p)
        ph.limb("ForeArm_R", swing_fwd=0.55)
        ph.limb("UpperArm_L", swing_fwd=0.35 - 0.40 * p, abduct_out=0.35 * p)
        ph.limb("ForeArm_L", swing_fwd=0.45)
        ph.limb("Thigh_L", swing_fwd=0.35, abduct_out=0.14)
        ph.limb("Shin_L", swing_fwd=-0.46)
        ph.limb("Thigh_R", swing_fwd=-0.32, abduct_out=0.14)
        ph.limb("Shin_R", swing_fwd=-0.36)
        ph.limb("CloakTop", swing_fwd=-0.15 + 0.12 * p)
        ph.limb("CloakMid", swing_fwd=-0.12 + 0.10 * p)

    _create_action_nla(arm_obj, "Hurt", joints, pose_hurt, [(1, 0.0), (5, 0.25), (8, 0.45), (12, 0.75), (16, 1.0)], cyclic=False)

    # 10. Ritual (2.0s = 60 frames, faithful to ritual-menhir.jpeg: left palm pressed forward onto Menhir!)
    def pose_ritual(ph, t):
        pulse = math.sin(t * 2.0 * math.pi)
        ph.set_hips_offset(dy_f=0.04, dz_u=-0.035 + 0.008 * pulse)
        ph.torso("Hips", lean_fwd=0.07, turn_left=-0.12)
        ph.torso("Spine", lean_fwd=0.06 + 0.02 * pulse)
        ph.torso("Chest", lean_fwd=0.05 + 0.02 * pulse, turn_left=-0.10)
        ph.torso("Head", lean_fwd=-0.04, turn_left=0.12)
        # Left arm extended straight forward channeling runes into the Menhir!
        ph.limb("Shoulder_L", abduct_out=0.08)
        ph.limb("UpperArm_L", swing_fwd=1.38 + 0.05 * pulse, abduct_out=-0.18)
        ph.limb("ForeArm_L", swing_fwd=0.16 + 0.04 * pulse)
        ph.limb("Hand_L", swing_fwd=0.55)  # palm tilted outward against granite!
        # Right arm calmly lowered holding weapon at side
        ph.limb("UpperArm_R", swing_fwd=-0.05, abduct_out=-0.42)
        ph.limb("ForeArm_R", swing_fwd=0.30)
        ph.limb("Thigh_L", swing_fwd=0.22, abduct_out=0.06)
        ph.limb("Shin_L", swing_fwd=-0.26)
        ph.limb("Thigh_R", swing_fwd=-0.16, abduct_out=0.06)
        ph.limb("Shin_R", swing_fwd=-0.14)
        ph.limb("CloakTop", swing_fwd=-0.26 - 0.06 * pulse)
        ph.limb("CloakMid", swing_fwd=-0.30 - 0.09 * pulse)
        ph.limb("CloakHem", swing_fwd=-0.32 - 0.12 * pulse)

    _create_action_nla(arm_obj, "Ritual", joints, pose_ritual, [(1 + i * 10, i / 6.0) for i in range(7)])

    # 11. Row (1.6s = 48 frames, seated on boat thwart, full synchronized oar pull & recovery!)
    def pose_row(ph, t):
        # phase 0..0.5 = pull oars back (torso leans back, elbows pull back); 0.5..1.0 = reach forward!
        a = t * 2.0 * math.pi
        pull = math.cos(a)  # +1 = leaning forward reaching, -1 = leaning back pulling!
        dip = math.sin(a)   # oar lift/dip vertical arc
        # Seated cleanly down ~0.41m so thighs sit horizontally on midship boat thwart!
        ph.set_hips_offset(dy_f=0.04 * pull, dz_u=-0.415)
        ph.torso("Hips", lean_fwd=0.12 * pull)
        ph.torso("Spine", lean_fwd=0.18 * pull)
        ph.torso("Spine1", lean_fwd=0.14 * pull)
        ph.torso("Chest", lean_fwd=0.10 * pull)
        ph.torso("Head", lean_fwd=-0.18 * pull)
        # Seated legs: thighs horizontal forward (+1.48 rad), shins vertical down (-1.38 rad)
        ph.limb("Thigh_L", swing_fwd=1.48, abduct_out=0.14)
        ph.limb("Shin_L", swing_fwd=-1.36)
        ph.limb("Foot_L", swing_fwd=-0.08)
        ph.limb("Thigh_R", swing_fwd=1.48, abduct_out=0.14)
        ph.limb("Shin_R", swing_fwd=-1.36)
        ph.limb("Foot_R", swing_fwd=-0.08)
        # Synchronized double-oar pull & recovery!
        arm_fwd = 0.62 + 0.52 * pull + 0.10 * dip
        elb_flex = 0.68 - 0.42 * pull
        ph.limb("UpperArm_L", swing_fwd=arm_fwd, abduct_out=-0.16)
        ph.limb("ForeArm_L", swing_fwd=elb_flex)
        ph.limb("UpperArm_R", swing_fwd=arm_fwd, abduct_out=-0.16)
        ph.limb("ForeArm_R", swing_fwd=elb_flex)
        ph.limb("CloakTop", swing_fwd=-0.22 - 0.12 * max(0.0, pull))
        ph.limb("CloakMid", swing_fwd=-0.24)
        ph.limb("CloakHem", swing_fwd=-0.24)

    _create_action_nla(arm_obj, "Row", joints, pose_row, [(1 + i * 6, i / 8.0) for i in range(9)])


def build_yann_animations(arm_obj, joints):
    """Builds all 3 mood-reactive Bezier animation clips for npc_yann.glb!"""
    # 1. IdleWary (2.6s = 78 frames: guarded watchful harbor-warden stance!)
    def pose_wary(ph, t):
        a = t * 2.0 * math.pi
        br, scan = math.sin(a), math.sin(a * 0.5)
        ph.set_hips_offset(dz_u=-0.014 + 0.004 * br)
        ph.torso("Hips", lean_fwd=-0.02, turn_left=0.08)
        ph.torso("Spine", lean_fwd=0.02 + 0.015 * br)
        ph.torso("Chest", lean_fwd=0.03 + 0.020 * br, turn_left=-0.04)
        ph.torso("Head", lean_fwd=0.05, turn_left=0.10 * math.sin(a))
        # Guarded folded/lapel posture
        ph.limb("UpperArm_L", swing_fwd=0.22, abduct_out=-0.42, twist_in=0.20)
        ph.limb("ForeArm_L", swing_fwd=0.72 + 0.05 * br)
        ph.limb("UpperArm_R", swing_fwd=0.14, abduct_out=-0.44, twist_in=0.15)
        ph.limb("ForeArm_R", swing_fwd=0.45 + 0.04 * br)
        ph.limb("Thigh_L", swing_fwd=0.04, abduct_out=0.04)
        ph.limb("Shin_L", swing_fwd=-0.08)
        ph.limb("Thigh_R", swing_fwd=-0.04, abduct_out=0.04)
        ph.limb("Shin_R", swing_fwd=-0.06)

    _create_action_nla(arm_obj, "IdleWary", joints, pose_wary, [(1 + i * 13, i / 6.0) for i in range(7)])

    # 2. IdleTrusting (2.6s = 78 frames: warm storytelling gesture leaning gently over nautical chart!)
    def pose_trusting(ph, t):
        a = t * 2.0 * math.pi
        br, gest = math.sin(a), math.sin(a + 0.7)
        ph.set_hips_offset(dy_f=0.02, dz_u=-0.018 + 0.005 * br)
        ph.torso("Hips", lean_fwd=0.06)
        ph.torso("Spine", lean_fwd=0.07 + 0.02 * br)
        ph.torso("Chest", lean_fwd=0.06 + 0.02 * br, turn_left=0.04 * gest)
        ph.torso("Head", lean_fwd=0.04 + 0.04 * br, turn_left=-0.06 * gest)
        # Expressive gesturing hands over chart barrel (matching yann-tavern.jpeg!)
        ph.limb("UpperArm_L", swing_fwd=0.42 + 0.06 * br, abduct_out=-0.32)
        ph.limb("ForeArm_L", swing_fwd=0.68 + 0.08 * gest)
        ph.limb("UpperArm_R", swing_fwd=0.50 + 0.08 * gest, abduct_out=-0.30)
        ph.limb("ForeArm_R", swing_fwd=0.72 - 0.06 * br)
        ph.limb("Thigh_L", swing_fwd=0.06, abduct_out=0.05)
        ph.limb("Shin_L", swing_fwd=-0.10)
        ph.limb("Thigh_R", swing_fwd=-0.02, abduct_out=0.05)
        ph.limb("Shin_R", swing_fwd=-0.08)

    _create_action_nla(arm_obj, "IdleTrusting", joints, pose_trusting, [(1 + i * 13, i / 6.0) for i in range(7)])

    # 3. IdleHostile (2.0s = 60 frames: tense confrontational lean-forward glare!)
    def pose_hostile(ph, t):
        a = t * 2.0 * math.pi
        br = math.sin(a)
        ph.set_hips_offset(dy_f=0.04, dz_u=-0.045 + 0.008 * br)
        ph.torso("Hips", lean_fwd=0.10, turn_left=-0.10)
        ph.torso("Spine", lean_fwd=0.08 + 0.03 * br)
        ph.torso("Chest", lean_fwd=0.08 + 0.035 * br, turn_left=0.10)
        ph.torso("Head", lean_fwd=0.14, turn_left=-0.02)
        # Squared elbows & clenched fists!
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

    _create_action_nla(arm_obj, "IdleHostile", joints, pose_hostile, [(1 + i * 10, i / 6.0) for i in range(7)])


# =============================================================================
# 5. SCENE BUILD, GLB EXPORT, VERIFICATION & CYCLES TURNAROUND RENDERER
# =============================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 78


def build_character_scene(char_name, tex_map):
    clear_scene()
    spec = ARCHETYPES[char_name]
    kind = spec["kind"]
    mats = build_material_palette(tex_map)
    joints = compute_skeleton_joints(spec)
    arm_obj = build_armature(char_name, joints)

    # Choose continuous humanoid base material slots per character:
    # [0: tunic/under-shirt, 1: trousers, 2: boots, 3: bracers, 4: gloves/hands, 5: skin, 6: shadow_void]
    if kind == "garde":
        body_mats = [mats["oiled_brigandine"], mats["trousers_slate"], mats["boots_leather"], mats["oiled_brigandine"], mats["dark_leather"], mats["grizzled_skin"], mats["hood_void"]]
    elif kind == "passeur":
        body_mats = [mats["wet_oilskin"], mats["trousers_slate"], mats["boots_leather"], mats["dark_leather"], mats["dark_leather"], mats["grizzled_skin"], mats["hood_void"]]
    elif kind == "barde":
        body_mats = [mats["skald_plum_plain"], mats["trousers_slate"], mats["boots_leather"], mats["dark_leather"], mats["dark_leather"], mats["grizzled_skin"], mats["hood_void"]]
    elif kind == "ombrier":
        body_mats = [mats["marsh_peat_hood"], mats["marsh_peat_hood"], mats["boots_leather"], mats["marsh_peat_hood"], mats["dark_leather"], mats["hood_void"], mats["hood_void"]]
    else:
        # Yann: rough linen shirt under waistcoat, olive coat sleeves/body, bare weathered seafarer hands!
        body_mats = [mats["linen_shirt"], mats["trousers_slate"], mats["boots_leather"], mats["yann_oilskin"], mats["grizzled_skin"], mats["grizzled_skin"], mats["hood_void"]]

    # 1. Unified Continuous Manifold Catmull-Clark SubSurf Humanoid Body
    body_obj = build_continuous_humanoid_body(spec, joints, mats, body_mats)
    # For Yann, paint upper sleeves (arms outside torso) with olive oilskin material!
    if kind == "yann":
        s = joints["s"]
        ua_x = abs(joints["ua_R"].x) * 0.88
        for poly in body_obj.data.polygons:
            if poly.material_index == 0 and abs(poly.center.x) > ua_x and poly.center.z > 1.05 * s:
                poly.material_index = 3  # yann_oilskin sleeve!
    bind_and_weight_mesh(body_obj, arm_obj, joints, domain="BODY")

    # 2. Character-Specific Layered Garments, Armor, Headgear, Cloaks & Weapons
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

    # 3. Verify ZERO unskinned vertices on every Armature-deformed mesh!
    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        total_tris += sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)
        has_arm_mod = any(m.type == "ARMATURE" for m in obj.modifiers)
        if has_arm_mod:
            unskinned = sum(1 for v in mesh.vertices if len(v.groups) == 0)
            if unskinned > 0:
                raise RuntimeError(f"[{char_name}] {obj.name} has {unskinned} unskinned vertices!")

    # 4. Build Smooth Bezier NLA Skeletal Animations
    if kind == "yann":
        build_yann_animations(arm_obj, joints)
    else:
        build_hero_animations(arm_obj, spec, joints)

    # Reset pose cleanly before export (bind pose = EditBone rest pose; NLA tracks carry all clips)
    PoseHelper(arm_obj, joints).reset()
    bpy.context.view_layer.update()

    return arm_obj, joints, total_tris


def export_character_glb(char_name):
    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, f"{char_name}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=JPEG_QUALITY_ALBEDO,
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
    return out_path


def verify_glb(glb_path, char_name):
    """Parses exported .glb binary JSON to assert bones, sockets, skins, clips, size & bbox."""
    size_mb = os.path.getsize(glb_path) / (1024.0 * 1024.0)
    with open(glb_path, "rb") as f:
        header = f.read(12)
        magic, version, total_len = struct.unpack("<4sII", header)
        assert magic == b"glTF" and version == 2, f"Invalid GLB header for {glb_path}"
        jlen, jtype = struct.unpack("<II", f.read(8))
        g = json.loads(f.read(jlen).decode("utf-8"))

    node_names = {n.get("name", "") for n in g.get("nodes", [])}
    anim_names = [a.get("name", "") for a in g.get("animations", [])]
    skins = g.get("skins", [])
    meshes = g.get("meshes", [])

    missing_bones = [b for b in DEFORM_BONES + SOCKET_BONES if b not in node_names]
    expected_clips = YANN_CLIPS if char_name == "npc_yann" else HERO_CLIPS
    missing_clips = [c for c in expected_clips if c not in anim_names]

    # Compute overall mesh position bbox in glTF Y-up space
    min_y, max_y, min_z, max_z = 999.0, -999.0, 999.0, -999.0
    for m in meshes:
        for prim in m.get("primitives", []):
            pos_acc_idx = prim.get("attributes", {}).get("POSITION")
            if pos_acc_idx is not None:
                acc = g["accessors"][pos_acc_idx]
                if "min" in acc and "max" in acc:
                    min_y = min(min_y, acc["min"][1])
                    max_y = max(max_y, acc["max"][1])
                    min_z = min(min_z, acc["min"][2])
                    max_z = max(max_z, acc["max"][2])

    ok = (len(skins) >= 1) and (not missing_bones) and (not missing_clips)
    report = {
        "file": os.path.basename(glb_path),
        "size_mb": round(size_mb, 2),
        "skins": len(skins),
        "meshes": len(meshes),
        "nodes": len(node_names),
        "missing_bones": missing_bones,
        "clips": anim_names,
        "missing_clips": missing_clips,
        "bbox_y": [round(min_y, 3), round(max_y, 3)],
        "bbox_z": [round(min_z, 3), round(max_z, 3)],
        "has_weapon_mesh": "WeaponMesh" in node_names,
        "has_back_weapon_mesh": "BackWeaponMesh" in node_names,
        "ok": ok,
    }
    print(f"[VERIFY] {char_name}: {json.dumps(report)}")
    if not ok:
        raise RuntimeError(f"GLB verification failed for {char_name}: {report}")
    return report


def render_turnaround_preview(char_name, arm_obj, joints):
    """Renders Front-3/4 and Back-3/4 Cycles CPU studio renders in Idle pose to inspect silhouettes!"""
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.render.resolution_x = 512
    scene.render.resolution_y = 640
    scene.render.image_settings.file_format = "PNG"

    # Put character into Idle frame 1 so preview shows realistic relaxed arms (not rest A-pose!)
    if arm_obj.animation_data and arm_obj.animation_data.nla_tracks:
        # Temporarily mute all tracks except first (Idle / IdleWary)
        for idx, tr in enumerate(arm_obj.animation_data.nla_tracks):
            tr.mute = (idx != 0)
        scene.frame_set(1)
        bpy.context.view_layer.update()

    # Moody Breton overcast storm studio lighting
    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.14, 0.17, 0.20, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    fwd = joints["fwd"]
    rgt = joints["rgt"]

    def add_light(name, loc, energy, color, size=1.4):
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.size = size
        lobj = bpy.data.objects.new(name, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        direction = Vector((0, 0, 1.05)) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return lobj

    add_light("KeyLight", (2.2 * rgt, 2.6 * fwd, 2.8), 220.0, (0.86, 0.90, 0.96), 1.6)
    add_light("FillLight", (-2.4 * rgt, 1.8 * fwd, 1.8), 95.0, (0.95, 0.86, 0.72), 2.0)
    add_light("RimLight", (-1.4 * rgt, -2.5 * fwd, 2.5), 160.0, (0.72, 0.86, 0.98), 1.4)

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 48.0
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    target = Vector((0.0, 0.0, 1.02))
    views = [
        ("front34", Vector((1.25 * rgt, 2.75 * fwd, 1.28))),
        ("back34",  Vector((-1.35 * rgt, -2.75 * fwd, 1.32))),
    ]
    paths = []
    for vtag, cloc in views:
        cam_obj.location = cloc
        cam_obj.rotation_euler = (target - cloc).to_track_quat("-Z", "Y").to_euler()
        out_png = os.path.join(PREVIEW_DIR, f"{char_name}_{vtag}.png")
        scene.render.filepath = out_png
        bpy.ops.render.render(write_still=True)
        paths.append(out_png)
    return paths


def stitch_contact_sheet(preview_pairs, out_path="/tmp/blender_preview.png"):
    if not HAS_PIL or not preview_pairs:
        return
    cols = len(preview_pairs)
    w, h = 512, 640
    sheet = Image.new("RGB", (w * cols, h * 2), (24, 28, 32))
    for ci, (front_p, back_p) in enumerate(preview_pairs):
        if os.path.exists(front_p):
            sheet.paste(Image.open(front_p).resize((w, h)), (ci * w, 0))
        if os.path.exists(back_p):
            sheet.paste(Image.open(back_p).resize((w, h)), (ci * w, h))
    sheet.save(out_path, format="PNG")
    print(f"[PREVIEW] Saved turnaround contact sheet -> {out_path}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", type=str, default=None, help="Build only one archetype name")
    parser.add_argument("--render-preview", action="store_true", help="Render Cycles turnaround previews")
    args = parser.parse_args(argv)

    tex_map = prepare_optimized_textures()
    print(f"[BLENDER-FOUNDRY] Loaded {len(tex_map)} optimized PBR maps from {TEX_SRC_DIR}")

    targets = [args.only] if args.only else list(ARCHETYPES.keys())
    reports = []
    preview_pairs = []

    for char_name in targets:
        print(f"\n=== Building {char_name} ===")
        arm_obj, joints, total_tris = build_character_scene(char_name, tex_map)
        glb_path = export_character_glb(char_name)
        rep = verify_glb(glb_path, char_name)
        rep["tris"] = total_tris
        reports.append(rep)
        if args.render_preview:
            pair = render_turnaround_preview(char_name, arm_obj, joints)
            preview_pairs.append(tuple(pair))

    if args.render_preview and preview_pairs:
        stitch_contact_sheet(preview_pairs, "/tmp/blender_preview.png")

    print("\n=== SUMMARY ===")
    for r in reports:
        print(
            f"  {r['file']:26s} | {r['size_mb']:4.2f} MB | {r['tris']:6d} tris | "
            f"Y={r['bbox_y']} | Z={r['bbox_z']} | clips={len(r['clips'])} | ok={r['ok']}"
        )


if __name__ == "__main__":
    main()
