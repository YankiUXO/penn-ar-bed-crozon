#!/usr/bin/env python3
"""
PENN-AR-BED : LE VOILE D'YS — V8 Blender 4.0 Character Pipeline: Katell la Guérisseuse
======================================================================================
Standalone Catmull-Clark SubSurf sculpting, continuous manifold humanoid + medieval
Breton herbalist garment topology, cavity AO baking, 24-bone unified armature (+ 3
socket bones), domain-aware smooth skeletal skinning, Bezier NLA animation library
(`IdleWarm`, `IdleOminous`), and glTF 2.0 (.glb) export for:

  public/models/npc_katell.glb  (~1.72m, faces +Z in glTF / -Y in Blender, soles at Y=0)

Does NOT modify any of the existing 5 V7 .glb models!

Usage:
  blender -b --python scripts/blender_build_katell.py -- [--render-preview]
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
# PATHS & CONFIGURATION
# =============================================================================
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "models")
OUT_GLB = os.path.join(OUT_DIR, "npc_katell.glb")
TEX_SRC_DIR = "/tmp/pab_char_pbr_textures"
TEX_OPT_DIR = "/tmp/pab_char_pbr_opt"
PREVIEW_DIR = "/tmp/pab_blender_previews"
PREVIEW_OUT = "/tmp/katell_preview.png"

# Crisp 512px textures keeping npc_katell.glb cleanly in the ~1.8-2.6 MB budget
ALBEDO_SIZE = 512
NORMAL_SIZE = 512
ORM_SIZE = 384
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

KATELL_CLIPS = ["IdleWarm", "IdleOminous"]

# Exact Blender -> glTF Y-Up convention matching npc_yann.glb:
#   Blender (X, Y, Z) -> glTF (X, Z, -Y)
#   fwd = -1.0 (-Y in Blender) => faces +Z forward in Three.js!
#   rgt = -1.0 (-X in Blender) => Katell's Right side is -X (viewer's left when facing her)
KATELL_SPEC = {
    "kind": "katell",
    "height": 1.72,
    "fwd": -1.0,
    "shoulder_w": 0.88,
    "chest_w": 0.89,
    "chest_d": 0.90,
    "waist_w": 0.83,
    "hip_w": 1.03,
    "limb_r": 0.84,
    "head_scale": 0.97,
}


# =============================================================================
# TEXTURE OPTIMIZATION & BLENDER 4.0 PBR MATERIAL FACTORY
# =============================================================================
def prepare_optimized_textures():
    """Reuses / optimizes @char-sculptor's 1024px PBR PNGs into crisp 512px maps."""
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
    fallback_color=(0.30, 0.28, 0.25, 1.0),
    tint_color=None,
    tint_fac=0.0,
    blend_mode="MULTIPLY",
    metallic_val=0.0,
    roughness_val=0.78,
    normal_strength=0.90,
    emissive_color=None,
    emissive_strength=0.0,
    uv_scale=(1.0, 1.0),
    uv_offset=(0.0, 0.0),
    double_sided=False,
    use_vcol_ao=True,
    normal_override_prefix=None,
    use_solid_albedo=False,
):
    """Creates a Blender 4.0 Principled BSDF material cleanly wired for glTF 2.0 + vertex AO."""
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
    out.location = (620, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (260, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # UV Mapping chain
    uv_node = nodes.new("ShaderNodeTexCoord")
    uv_node.location = (-840, 0)
    mapping = nodes.new("ShaderNodeMapping")
    mapping.location = (-640, 0)
    mapping.inputs["Location"].default_value = (uv_offset[0], uv_offset[1], 0.0)
    mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    links.new(uv_node.outputs["UV"], mapping.inputs["Vector"])

    # 1. Albedo / Base Color
    albedo_path = (None if use_solid_albedo else (tex_map.get(f"{tex_prefix}_albedo") if tex_prefix else None))
    albedo_img = _load_image_cached(albedo_path, "sRGB") if albedo_path else None

    if albedo_img is not None:
        tex_albedo = nodes.new("ShaderNodeTexImage")
        tex_albedo.image = albedo_img
        tex_albedo.location = (-390, 260)
        links.new(mapping.outputs["Vector"], tex_albedo.inputs["Vector"])
        color_out = tex_albedo.outputs["Color"]

        if tint_color is not None and tint_fac > 0.0:
            mix_tint = nodes.new("ShaderNodeMix")
            mix_tint.data_type = "RGBA"
            mix_tint.blend_type = blend_mode
            mix_tint.location = (-140, 260)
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

    # Multiply with baked Vertex Cavity AO ("Color")
    if use_vcol_ao:
        vcol = nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Color"
        vcol.location = (-160, 460)
        mix_ao = nodes.new("ShaderNodeMix")
        mix_ao.data_type = "RGBA"
        mix_ao.blend_type = "MULTIPLY"
        mix_ao.location = (60, 290)
        mix_ao.inputs["Factor"].default_value = 1.0
        links.new(color_out, _find_mix_rgba_socket(mix_ao, "A"))
        links.new(vcol.outputs["Color"], _find_mix_rgba_socket(mix_ao, "B"))
        links.new(_find_mix_rgba_out(mix_ao), bsdf.inputs["Base Color"])
    else:
        links.new(color_out, bsdf.inputs["Base Color"])

    # 2. Roughness
    rough_path = tex_map.get(f"{tex_prefix}_roughness") if tex_prefix else None
    rough_img = _load_image_cached(rough_path, "Non-Color") if rough_path else None
    if rough_img is not None and roughness_val < 0.0:
        tex_r = nodes.new("ShaderNodeTexImage")
        tex_r.image = rough_img
        tex_r.location = (-390, -30)
        links.new(mapping.outputs["Vector"], tex_r.inputs["Vector"])
        links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = max(0.05, roughness_val)

    # 3. Metallic
    metal_path = tex_map.get(f"{tex_prefix}_metallic") if tex_prefix else None
    metal_img = _load_image_cached(metal_path, "Non-Color") if metal_path else None
    if metal_img is not None and metallic_val < 0.0:
        tex_m = nodes.new("ShaderNodeTexImage")
        tex_m.image = metal_img
        tex_m.location = (-390, -280)
        links.new(mapping.outputs["Vector"], tex_m.inputs["Vector"])
        links.new(tex_m.outputs["Color"], bsdf.inputs["Metallic"])
    else:
        bsdf.inputs["Metallic"].default_value = max(0.0, metallic_val)

    # 4. Normal Map (preserve crisp painterly woven cloth, wood grain & weathered skin texture!)
    npref = normal_override_prefix if normal_override_prefix else tex_prefix
    norm_path = tex_map.get(f"{npref}_normal") if npref else None
    norm_img = _load_image_cached(norm_path, "Non-Color") if norm_path else None
    if norm_img is not None:
        tex_n = nodes.new("ShaderNodeTexImage")
        tex_n.image = norm_img
        tex_n.location = (-390, -540)
        links.new(mapping.outputs["Vector"], tex_n.inputs["Vector"])
        nmap = nodes.new("ShaderNodeNormalMap")
        nmap.location = (-70, -520)
        nmap.inputs["Strength"].default_value = normal_strength
        links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    # 5. Subtle Emissive (e.g. warm glowing herbal infusion inside clay draught cup!)
    if emissive_color is not None and emissive_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (
            emissive_color[0], emissive_color[1], emissive_color[2], 1.0
        )
        bsdf.inputs["Emission Strength"].default_value = emissive_strength

    return mat


def build_katell_materials(tex_map):
    """Builds Katell la Guérisseuse's cohesive 14th-century Breton village herbalist PBR palette."""
    return {
        # Warm weathered older woman's skin (preserves painterly pores/gouache texture from grizzled_skin_beard!)
        "katell_skin": make_pbr_material(
            "Mat_KatellSkin", tex_map, "grizzled_skin_beard",
            fallback_color=(0.54, 0.39, 0.31, 1.0),
            tint_color=(0.68, 0.52, 0.42), tint_fac=0.18, blend_mode="MIX",
            metallic_val=0.0, roughness_val=0.72, normal_strength=0.58,
            uv_scale=(1.1, 1.1),
        ),
        # Warm weathered antique-parchment medieval Breton linen wimple & coiffe veil (never stark bright white!)
        "linen_coiffe": make_pbr_material(
            "Mat_KatellCoiffe", tex_map, "marsh_peat_linen",
            fallback_color=(0.58, 0.52, 0.42, 1.0),
            use_solid_albedo=True,
            metallic_val=0.0, roughness_val=0.88, normal_strength=0.85,
            uv_scale=(2.2, 1.2), uv_offset=(0.0, 0.38), double_sided=True,
        ),
        # Weathered coarse oatmeal-flax herbalist apron
        "linen_apron": make_pbr_material(
            "Mat_KatellApron", tex_map, "marsh_peat_linen",
            fallback_color=(0.45, 0.39, 0.31, 1.0),
            use_solid_albedo=True,
            metallic_val=0.0, roughness_val=0.92, normal_strength=0.95,
            uv_scale=(1.8, 1.1), uv_offset=(0.0, 0.38), double_sided=True,
        ),
        # Heavy dark moss-charcoal knitted wool shoulder shawl
        "moss_shawl": make_pbr_material(
            "Mat_KatellMossShawl", tex_map, "marsh_peat_linen",
            fallback_color=(0.12, 0.15, 0.12, 1.0),
            tint_color=(0.54, 0.60, 0.52), tint_fac=0.74,
            metallic_val=0.0, roughness_val=0.92, normal_strength=1.12,
            uv_scale=(1.8, 0.56), uv_offset=(0.0, 0.38), double_sided=True,
        ),
        # Continuous dark-umber / desaturated plum-brown medieval wool gown
        "umber_gown": make_pbr_material(
            "Mat_KatellUmberGown", tex_map, "skald_plum_gold",
            fallback_color=(0.20, 0.15, 0.13, 1.0),
            tint_color=(0.56, 0.44, 0.36), tint_fac=0.72,
            metallic_val=0.0, roughness_val=0.86, normal_strength=0.92,
            uv_scale=(1.5, 0.62), uv_offset=(0.0, 0.32), double_sided=True,
        ),
        # Dark stitched leather potion pouches & peasant boots
        "potion_leather": make_pbr_material(
            "Mat_KatellLeather", tex_map, "oiled_brigandine",
            fallback_color=(0.16, 0.11, 0.08, 1.0),
            tint_color=(0.70, 0.62, 0.54), tint_fac=0.65,
            metallic_val=0.04, roughness_val=0.64, normal_strength=0.92,
            uv_scale=(1.6, 1.6),
        ),
        # Silver-grey hair wisps & gentle older eyebrows
        "hair_silver": make_pbr_material(
            "Mat_KatellHairSilver", tex_map, "yann_silver_beard",
            fallback_color=(0.66, 0.67, 0.68, 1.0),
            metallic_val=0.0, roughness_val=0.80, normal_strength=0.95,
            uv_scale=(1.8, 1.8),
        ),
        # Tarnished antique bronze Celtic spiral brooch & staff fittings
        "tarnished_bronze": make_pbr_material(
            "Mat_KatellBronze", tex_map, None,
            fallback_color=(0.58, 0.44, 0.22, 1.0),
            metallic_val=0.82, roughness_val=0.38, normal_strength=0.65,
            normal_override_prefix="forged_iron",
        ),
        # Gnarled weathered ash walking stick
        "weathered_wood": make_pbr_material(
            "Mat_KatellAshWood", tex_map, "weathered_wood",
            fallback_color=(0.24, 0.18, 0.13, 1.0),
            metallic_val=0.0, roughness_val=0.80, normal_strength=1.0,
            uv_scale=(1.5, 1.5),
        ),
        # Twisted hemp rope waist-belt & herb twine
        "hemp_rope": make_pbr_material(
            "Mat_KatellHempRope", tex_map, "weathered_wood",
            fallback_color=(0.44, 0.37, 0.25, 1.0),
            use_solid_albedo=True,
            metallic_val=0.0, roughness_val=0.92, normal_strength=1.05,
            uv_scale=(2.6, 2.6),
        ),
        # Dried sage & mugwort herb stems
        "dried_herbs": make_pbr_material(
            "Mat_KatellHerbs", tex_map, "marsh_peat_linen",
            fallback_color=(0.24, 0.30, 0.19, 1.0),
            use_solid_albedo=True,
            metallic_val=0.0, roughness_val=0.92, normal_strength=0.95,
            uv_scale=(2.2, 0.56), uv_offset=(0.0, 0.38),
        ),
        # Dried Breton purple heather blossoms bundled at waist & staff
        "dried_heather": make_pbr_material(
            "Mat_KatellHeather", tex_map, "marsh_peat_linen",
            fallback_color=(0.39, 0.26, 0.36, 1.0),
            use_solid_albedo=True,
            metallic_val=0.0, roughness_val=0.90, normal_strength=0.85,
            uv_scale=(2.4, 0.56), uv_offset=(0.0, 0.38),
        ),
        # Dark hand-thrown Breton stoneware clay herbal draught cup
        "dark_clay": make_pbr_material(
            "Mat_KatellClayCup", tex_map, "carved_bone_antler",
            fallback_color=(0.18, 0.13, 0.10, 1.0),
            tint_color=(0.34, 0.25, 0.20), tint_fac=0.90,
            metallic_val=0.05, roughness_val=0.52, normal_strength=0.75,
            uv_scale=(1.4, 1.4),
        ),
        # Warm steeped glowing herbal tisane inside clay cup (soft gentle warmth!)
        "herbal_broth": make_pbr_material(
            "Mat_KatellHerbalBroth", tex_map, None,
            fallback_color=(0.36, 0.58, 0.34, 1.0),
            metallic_val=0.0, roughness_val=0.22,
            emissive_color=(0.42, 0.72, 0.36), emissive_strength=0.85,
            use_vcol_ao=False,
        ),
        # Carved bone charm tied onto staff
        "carved_bone": make_pbr_material(
            "Mat_KatellBoneCharm", tex_map, "carved_bone_antler",
            fallback_color=(0.54, 0.49, 0.42, 1.0),
            metallic_val=0.0, roughness_val=0.72, normal_strength=0.95,
        ),
        # Deep shadowed eyes & subtle lip crevice (NO bright cartoon whites!)
        "eye_shadow": make_pbr_material(
            "Mat_KatellEyeShadow", tex_map, None,
            fallback_color=(0.07, 0.05, 0.04, 1.0),
            metallic_val=0.0, roughness_val=0.45, use_vcol_ao=False,
        ),
        "lip_tone": make_pbr_material(
            "Mat_KatellLipTone", tex_map, None,
            fallback_color=(0.30, 0.19, 0.16, 1.0),
            metallic_val=0.0, roughness_val=0.86, use_vcol_ao=True,
        ),
    }


# =============================================================================
# SKELETON & UNIFIED 24-BONE ARMATURE (+ 3 SOCKETS)
# =============================================================================
def compute_katell_joints(spec):
    s = spec["height"] / 1.86
    fwd = spec["fwd"]  # -1.0 (faces -Y in Blender = +Z in Three.js!)
    rgt = spec["fwd"]  # -1.0 (Katell's Right is -X, Left is +X!)
    sw = spec["shoulder_w"]

    j = {
        "s": s,
        "fwd": fwd,
        "rgt": rgt,
        "root": Vector((0.0, 0.0, 0.0)),
        "hips": Vector((0.0, 0.0, 0.945 * s)),
        "spine": Vector((0.0, 0.0, 1.070 * s)),
        "spine1": Vector((0.0, -0.005 * fwd * s, 1.225 * s)),
        "chest": Vector((0.0, -0.008 * fwd * s, 1.375 * s)),
        "neck": Vector((0.0, 0.003 * fwd * s, 1.535 * s)),
        "head": Vector((0.0, 0.012 * fwd * s, 1.628 * s)),
        "head_top": Vector((0.0, 0.006 * fwd * s, 1.852 * s)),
    }

    # Relaxed 35-deg A-pose arms for smooth, pinch-free cradling & staff-holding poses
    for tag, side in (("R", 1.0), ("L", -1.0)):
        sx = side * rgt
        j[f"sh_{tag}"] = Vector((sx * 0.050 * sw * s, -0.006 * fwd * s, 1.475 * s))
        j[f"ua_{tag}"] = Vector((sx * 0.194 * sw * s, -0.014 * fwd * s, 1.460 * s))
        j[f"fa_{tag}"] = Vector((sx * 0.354 * sw * s, -0.028 * fwd * s, 1.236 * s))
        j[f"ha_{tag}"] = Vector((sx * 0.468 * sw * s, 0.026 * fwd * s, 1.018 * s))
        j[f"ha_tip_{tag}"] = Vector((sx * 0.514 * sw * s, 0.048 * fwd * s, 0.922 * s))

        hx = sx * 0.098 * spec["hip_w"] * s
        j[f"th_{tag}"] = Vector((hx, 0.0, 0.925 * s))
        j[f"kn_{tag}"] = Vector((hx * 1.00, 0.012 * fwd * s, 0.505 * s))
        j[f"an_{tag}"] = Vector((hx * 1.02, -0.014 * fwd * s, 0.090 * s))
        j[f"ft_{tag}"] = Vector((hx * 1.02, 0.138 * fwd * s, 0.028 * s))

    # Trailing wool shawl drape chain behind shoulders
    j["cloak_top"] = Vector((0.0, -0.132 * fwd * s, 1.430 * s))
    j["cloak_mid"] = Vector((0.0, -0.185 * fwd * s, 1.120 * s))
    j["cloak_hem"] = Vector((0.0, -0.228 * fwd * s, 0.780 * s))
    j["cloak_tip"] = Vector((0.0, -0.255 * fwd * s, 0.520 * s))

    # Exact unified sockets
    j["lantern_socket"] = Vector((0.198 * rgt * spec["hip_w"] * s, 0.025 * fwd * s, 0.900 * s))
    j["weapon_socket"] = j["ha_R"].lerp(j["ha_tip_R"], 0.48)
    j["back_weapon_socket"] = Vector((0.0, -0.140 * fwd * s, 1.350 * s))
    return j


def build_armature(name, joints):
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
        if (tail - head).length < 1e-4:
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

    add_bone("LanternSocket", joints["lantern_socket"], joints["lantern_socket"] + Vector((0, 0, -0.08 * s)), "Hips", False, deform=False)
    add_bone("WeaponSocket", joints["weapon_socket"], joints["weapon_socket"] + Vector((0, 0.10 * fwd * s, 0)), "Hand_R", False, deform=False)
    add_bone("BackWeaponSocket", joints["back_weapon_socket"], joints["back_weapon_socket"] + Vector((0, -0.08 * fwd * s, 0.08 * s)), "Chest", False, deform=False)

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


# =============================================================================
# GEOMETRY, SUBSURF, UV, CAVITY AO & SKINNING UTILITIES
# =============================================================================
def assign_clean_uvs(mesh, mode="cylindrical", uv_scale=(1.0, 1.0)):
    uv_layer = mesh.uv_layers.new(name="UVMap")
    verts = mesh.vertices
    if len(verts) == 0:
        return
    xs = [v.co.x for v in verts]
    ys = [v.co.y for v in verts]
    zs = [v.co.z for v in verts]
    cx, cy = 0.5 * (min(xs) + max(xs)), 0.5 * (min(ys) + max(ys))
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
            else:
                ang = math.atan2(co.y - cy, co.x - cx)
                u = (ang / (2.0 * math.pi) + 0.5) * 1.6
                v = (co.z - zmin) / zspan
            uv_layer.data[li].uv = (u * su, v * sv)


def bake_cavity_ao(mesh, ao_bias_fn=None):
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
        ao = 0.95
        if nbr_cnt[i] > 0:
            lap = (nbr_sum[i] / nbr_cnt[i]) - v.co
            concavity = lap.dot(v.normal)
            if concavity > 0.0:
                ao -= min(0.30, concavity * 26.0)
            else:
                ao += min(0.05, -concavity * 9.0)
        if v.normal.z < -0.2:
            ao -= (-v.normal.z - 0.2) * 0.14
        if ao_bias_fn is not None:
            ao *= ao_bias_fn(v.co, v.normal)
        vert_ao[i] = max(0.28, min(1.0, ao))

    col_attr = mesh.color_attributes.get("Color")
    if col_attr is None:
        col_attr = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    for li, loop in enumerate(mesh.loops):
        a = vert_ao[loop.vertex_index]
        col_attr.data[li].color = (a, a, a, 1.0)


def finalize_mesh_object(
    name,
    bm,
    materials,
    subsurf_levels=1,
    solidify_thickness=0.0,
    solidify_offset=0.0,
    uv_mode="cylindrical",
    uv_scale=(1.0, 1.0),
    ao_bias_fn=None,
):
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
    bake_cavity_ao(mesh, ao_bias_fn=ao_bias_fn)
    return obj


def _point_seg_dist_t(p, a, b):
    ab = b - a
    l2 = ab.length_squared
    if l2 < 1e-8:
        return (p - a).length, 0.0
    t = max(0.0, min(1.0, (p - a).dot(ab) / l2))
    return (p - (a + ab * t)).length, t


def bind_and_weight_mesh(obj, arm_obj, joints, domain="BODY", rigid_bone=None):
    obj.parent = arm_obj
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj

    vgroups = {}
    for bname in DEFORM_BONES:
        vg = obj.vertex_groups.get(bname) or obj.vertex_groups.new(name=bname)
        vgroups[bname] = vg

    if rigid_bone is not None:
        all_idx = list(range(len(obj.data.vertices)))
        if all_idx:
            vgroups[rigid_bone].add(all_idx, 1.0, "REPLACE")
        return

    s = joints["s"]
    rgt = joints["rgt"]
    fwd = joints["fwd"]
    segs = {bn: (arm_obj.data.bones[bn].head_local.copy(), arm_obj.data.bones[bn].tail_local.copy()) for bn in DEFORM_BONES}

    def smooth_chain(p, chain, falloff=0.10):
        sigma = falloff * s
        return {bn: math.exp(-((_point_seg_dist_t(p, *segs[bn])[0] / sigma) ** 2) * 1.45) + 1e-6 for bn in chain}

    z_hips = joints["hips"].z
    z_chest = joints["chest"].z
    z_neck = joints["neck"].z
    z_head = joints["head"].z
    ua_x_abs = abs(joints["ua_R"].x)
    hip_x_abs = abs(joints["th_R"].x)

    for v in obj.data.vertices:
        p = v.co
        x_r = p.x * rgt
        y_f = p.y * fwd
        z = p.z

        if domain == "SHAWL":
            # Shawl wraps shoulders & collarbone firmly on Chest, trailing back down CloakTop->Mid->Hem!
            if y_f < -0.10 * s and z < z_chest + 0.02 * s:
                raw = smooth_chain(p, ["Chest", "CloakTop", "CloakMid", "CloakHem"], falloff=0.18)
            else:
                raw = smooth_chain(p, ["Spine1", "Chest", "Neck"], falloff=0.12)
                if abs(x_r) > 0.12 * s and z > z_chest - 0.04 * s:
                    tag = "R" if x_r >= 0 else "L"
                    raw[f"Shoulder_{tag}"] = 0.75 * min(1.0, (abs(x_r) - 0.12 * s) / (0.10 * s))
        elif domain == "COIFFE":
            raw = smooth_chain(p, ["Chest", "Neck", "Head"], falloff=0.10)
            if z > z_head:
                raw["Head"] = raw.get("Head", 0.0) + 6.0
            elif z < z_neck - 0.03 * s:
                raw["Chest"] = raw.get("Chest", 0.0) + 4.5
        elif domain == "GOWN":
            if z >= z_hips + 0.02 * s:
                raw = smooth_chain(p, ["Hips", "Spine", "Spine1", "Chest"], falloff=0.12)
                if z > z_chest - 0.02 * s and abs(x_r) > 0.13 * s:
                    tag = "R" if x_r >= 0 else "L"
                    raw[f"Shoulder_{tag}"] = 0.45 * min(1.0, (abs(x_r) - 0.13 * s) / (0.10 * s))
            else:
                drop = max(0.0, min(1.0, (z_hips + 0.02 * s - z) / (0.55 * s)))
                side_mix = max(-1.0, min(1.0, x_r / (0.10 * s)))
                w_r = 0.5 + 0.5 * side_mix
                w_l = 1.0 - w_r
                raw = {
                    "Hips": max(0.18, 1.0 - drop * 0.78),
                    "Thigh_R": drop * 0.70 * w_r,
                    "Thigh_L": drop * 0.70 * w_l,
                }
                if z < joints["kn_R"].z + 0.06 * s:
                    sh_f = max(0.0, min(1.0, (joints["kn_R"].z + 0.06 * s - z) / (0.35 * s)))
                    raw["Shin_R"] = sh_f * 0.42 * w_r
                    raw["Shin_L"] = sh_f * 0.42 * w_l
        else:
            # Continuous manifold BODY mesh
            d_arm_r = min(_point_seg_dist_t(p, *segs[b])[0] for b in ("UpperArm_R", "ForeArm_R", "Hand_R"))
            d_arm_l = min(_point_seg_dist_t(p, *segs[b])[0] for b in ("UpperArm_L", "ForeArm_L", "Hand_L"))
            is_arm_r = (x_r > ua_x_abs * 0.85) and (z > 0.76 * s) and (d_arm_r < 0.13 * s)
            is_arm_l = (x_r < -ua_x_abs * 0.85) and (z > 0.76 * s) and (d_arm_l < 0.13 * s)
            if is_arm_r:
                raw = smooth_chain(p, ["Chest", "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R"], falloff=0.09)
                if x_r > ua_x_abs + 0.04 * s:
                    raw.pop("Chest", None)
            elif is_arm_l:
                raw = smooth_chain(p, ["Chest", "Shoulder_L", "UpperArm_L", "ForeArm_L", "Hand_L"], falloff=0.09)
                if x_r < -(ua_x_abs + 0.04 * s):
                    raw.pop("Chest", None)
            elif z < z_hips - 0.055 * s:
                tag = "R" if x_r >= 0.0 else "L"
                raw = smooth_chain(p, ["Hips", f"Thigh_{tag}", f"Shin_{tag}", f"Foot_{tag}"], falloff=0.105)
                if z < joints[f"kn_{tag}"].z + 0.12 * s:
                    raw.pop("Hips", None)
                if z < 0.10 * s:
                    raw[f"Foot_{tag}"] = raw.get(f"Foot_{tag}", 0.0) + 4.0
            elif z >= z_neck - 0.02 * s:
                raw = smooth_chain(p, ["Chest", "Neck", "Head"], falloff=0.085)
                if z > z_head + 0.02 * s:
                    raw = {"Head": 1.0}
            else:
                raw = smooth_chain(p, ["Hips", "Spine", "Spine1", "Chest", "Neck"], falloff=0.11)
                if z < z_hips + 0.02 * s:
                    t_leg = max(0.0, min(1.0, (z_hips + 0.02 * s - z) / (0.09 * s)))
                    if x_r > 0.015 * s:
                        raw["Thigh_R"] = t_leg * 1.1 * min(1.0, x_r / (hip_x_abs * 0.8))
                    elif x_r < -0.015 * s:
                        raw["Thigh_L"] = t_leg * 1.1 * min(1.0, -x_r / (hip_x_abs * 0.8))
                if z > z_chest - 0.03 * s:
                    if x_r > 0.10 * s:
                        t_sh = min(1.0, (x_r - 0.10 * s) / (0.10 * s))
                        raw["Shoulder_R"] = raw.get("Shoulder_R", 0.0) + 1.6 * t_sh
                    elif x_r < -0.10 * s:
                        t_sh = min(1.0, (-x_r - 0.10 * s) / (0.10 * s))
                        raw["Shoulder_L"] = raw.get("Shoulder_L", 0.0) + 1.6 * t_sh

        items = sorted([(bn, w) for bn, w in raw.items() if w > 1e-4], key=lambda kv: -kv[1])[:4]
        if not items:
            items = [("Hips", 1.0)]
        tot = sum(w for _, w in items)
        for bn, w in items:
            vgroups[bn].add([v.index], w / tot, "REPLACE")


def parent_object_to_bone_world(obj, arm_obj, bone_name):
    bpy.context.view_layer.update()
    pb = arm_obj.pose.bones[bone_name]
    bone_tail_mat = arm_obj.matrix_world @ pb.matrix @ Matrix.Translation((0.0, pb.length, 0.0))
    obj.parent = arm_obj
    obj.parent_type = "BONE"
    obj.parent_bone = bone_name
    obj.matrix_parent_inverse = bone_tail_mat.inverted()
    obj.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()


def _catmull_rom_sample(ctrl_pts, n_samples=14):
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
            (2.0 * p1)
            + (-p0 + p2) * t
            + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
            + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
        ))
    return out


def _add_tube_to_bm(bm, points, radii, n_seg=8, oval_b=1.0, mat_index=0, cap_start=True, cap_end=True, twist_rate=0.0, flute_amp=0.0, flute_freq=4, uv_layer=None):
    n_pts = len(points)
    if n_pts < 2:
        return
    t0 = (points[1] - points[0]).normalized()
    ref = Vector((0, 0, 1)) if abs(t0.z) < 0.92 else Vector((1, 0, 0))
    n_vec = (ref - t0 * ref.dot(t0)).normalized()
    b_vec = t0.cross(n_vec).normalized()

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
            rf = 1.0 + flute_amp * math.sin(ang * flute_freq + ut * 6.0)
            co = pt + n_vec * (math.cos(ang) * r * rf) + b_vec * (math.sin(ang) * r * oval_b * rf)
            ring.append(bm.verts.new(co))
        rings.append(ring)

    for i in range(n_pts - 1):
        r0, r1 = rings[i], rings[i + 1]
        v0, v1 = i / max(1, n_pts - 1), (i + 1) / max(1, n_pts - 1)
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            try:
                f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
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


# =============================================================================
# 1. CONTINUOUS SUBSURF MANIFOLD BODY + GRACEFUL BRETON WISE-WOMAN HEAD
# =============================================================================
def build_katell_body(spec, joints, mats):
    """Single 100%-quad manifold SubSurf Level 2 humanoid body with gown sleeves,
    booted feet resting flat at Z=0, articulated bare hands, and warm sculpted face."""
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sw, cw, cd, ww, hw, lr, hs = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["limb_r"], spec["head_scale"],
    )

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    # 0: gown/sleeves, 1: boots/under-legs, 2: bare weathered hands & face skin, 3: sleeve linen cuff
    MAT_GOWN, MAT_BOOT, MAT_SKIN, MAT_CUFF = 0, 1, 2, 3

    N = 16
    torso_stations = [
        (0.905, 0.165 * hw, 0.112 * cd, 0.125 * cd, 0.000, "pelvis_bot", MAT_GOWN),
        (0.975, 0.168 * hw, 0.114 * cd, 0.126 * cd, 0.000, "pelvis_top", MAT_GOWN),
        (1.075, 0.140 * ww, 0.104 * cd, 0.102 * cd, 0.003, "waist",      MAT_GOWN),
        (1.190, 0.160 * cw, 0.122 * cd, 0.114 * cd, 0.004, "rib_low",    MAT_GOWN),
        (1.305, 0.180 * cw, 0.138 * cd, 0.122 * cd, 0.002, "chest_low",  MAT_GOWN),
        (1.410, 0.196 * sw, 0.126 * cd, 0.120 * cd, -0.004, "chest_mid", MAT_GOWN),
        (1.492, 0.182 * sw, 0.100 * cd, 0.104 * cd, -0.005, "sh_top",    MAT_GOWN),
        (1.542, 0.064 * hs, 0.060 * hs, 0.064 * hs, -0.002, "neck_base", MAT_SKIN),
        (1.602, 0.056 * hs, 0.054 * hs, 0.058 * hs, 0.004, "neck_top",   MAT_SKIN),
        # Graceful older Breton woman's sculpted head (soft jaw, defined cheekbones, brow & occiput!)
        (1.638, 0.062 * hs, 0.088 * hs, 0.064 * hs, 0.015, "jaw",        MAT_SKIN),
        (1.682, 0.075 * hs, 0.096 * hs, 0.084 * hs, 0.014, "mouth",      MAT_SKIN),
        (1.726, 0.081 * hs, 0.101 * hs, 0.098 * hs, 0.012, "cheek",      MAT_SKIN),
        (1.764, 0.082 * hs, 0.098 * hs, 0.106 * hs, 0.010, "eyes",       MAT_SKIN),
        (1.800, 0.080 * hs, 0.096 * hs, 0.104 * hs, 0.008, "brow",       MAT_SKIN),
        (1.838, 0.065 * hs, 0.076 * hs, 0.084 * hs, 0.004, "crown_mid",  MAT_SKIN),
        (1.858, 0.030 * hs, 0.034 * hs, 0.038 * hs, 0.002, "crown_top",  MAT_SKIN),
    ]

    torso_rings = []
    for (zu, rxu, ryfu, rybu, yo, tag, _mi) in torso_stations:
        ring = []
        z = zu * s
        for k in range(N):
            ang = (k + 0.5) * (2.0 * math.pi / N)
            ca, sa = math.cos(ang), math.sin(ang)
            rx = rxu * s
            ry = (ryfu if sa >= 0 else rybu) * s
            x = ca * rx * rgt
            y = (sa * ry + yo * s) * fwd
            if tag == "jaw" and sa > 0.65:
                y += 0.012 * hs * s * fwd * (sa ** 2)
            elif tag == "cheek":
                if sa > 0.88 and abs(ca) < 0.25:
                    y += 0.016 * hs * s * fwd
                elif sa > 0.45 and 0.35 < abs(ca) < 0.78:
                    x *= 1.05
                    y += 0.006 * hs * s * fwd
            elif tag == "eyes":
                if sa > 0.88 and abs(ca) < 0.25:
                    y += 0.011 * hs * s * fwd
                elif sa > 0.50 and 0.25 <= abs(ca) <= 0.68:
                    y -= 0.014 * hs * s * fwd  # gentle carved orbital hollows
            elif tag == "brow":
                if sa > 0.65:
                    y += 0.009 * hs * s * fwd * (sa ** 1.5)
                elif sa < -0.5:
                    y -= 0.010 * hs * s * fwd
            ring.append(bm.verts.new((x, y, z)))
        torso_rings.append(ring)

    torso_faces = {}
    for i in range(len(torso_rings) - 1):
        r0, r1 = torso_rings[i], torso_rings[i + 1]
        mi = torso_stations[i + 1][6]
        v0, v1 = i / (len(torso_rings) - 1), (i + 1) / (len(torso_rings) - 1)
        for k in range(N):
            kn = (k + 1) % N
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.material_index = mi
            f.smooth = True
            f.loops[0][uv_layer].uv = (k / N * 1.5, v0 * 2.0)
            f.loops[1][uv_layer].uv = ((k + 1) / N * 1.5, v0 * 2.0)
            f.loops[2][uv_layer].uv = ((k + 1) / N * 1.5, v1 * 2.0)
            f.loops[3][uv_layer].uv = (k / N * 1.5, v1 * 2.0)
            torso_faces[(i, k)] = f

    crown_c = bm.verts.new((0.0, 0.002 * fwd * s, 1.868 * s))
    for k in range(N):
        f = bm.faces.new((torso_rings[-1][k], torso_rings[-1][(k + 1) % N], crown_c))
        f.material_index = MAT_SKIN
        f.smooth = True

    # Seamless 10-vertex Crotch Saddle + Continuous Legs & Sturdy Peasant Boots at Z = 0.000!
    pb = torso_rings[0]
    zc = 0.845 * s
    c1R = bm.verts.new((0.016 * rgt * s, 0.030 * fwd * s, zc))
    c1L = bm.verts.new((-0.016 * rgt * s, 0.030 * fwd * s, zc))
    c2R = bm.verts.new((0.016 * rgt * s, -0.030 * fwd * s, zc))
    c2L = bm.verts.new((-0.016 * rgt * s, -0.030 * fwd * s, zc))
    for q in ((pb[3], pb[4], c1L, c1R), (c1R, c1L, c2L, c2R), (c2R, c2L, pb[11], pb[12])):
        f = bm.faces.new(q)
        f.material_index = MAT_GOWN
        f.smooth = True

    leg_r_top = [pb[12], pb[13], pb[14], pb[15], pb[0], pb[1], pb[2], pb[3], c1R, c2R]
    leg_l_top = [pb[4], pb[5], pb[6], pb[7], pb[8], pb[9], pb[10], pb[11], c2L, c1L]

    def build_leg(start_loop, side):
        hx = joints[f"th_{'R' if side > 0 else 'L'}"].x
        base_angles = [math.atan2(v.co.y * fwd, (v.co.x - hx) * rgt) for v in start_loop]
        stations = [
            (0.790, 1.00, 0.002, 0.082 * lr, 0.086 * lr, MAT_GOWN, "th_hi"),
            (0.650, 1.00, 0.006, 0.072 * lr, 0.076 * lr, MAT_GOWN, "th_lo"),
            (0.505, 1.01, 0.012, 0.058 * lr, 0.062 * lr, MAT_GOWN, "knee"),
            (0.320, 1.02, -0.006, 0.054 * lr, 0.058 * lr, MAT_BOOT, "calf"),
            (0.115, 1.02, -0.012, 0.044 * lr, 0.052 * lr, MAT_BOOT, "ankle"),
            (0.058, 1.02, 0.024, 0.048 * lr, 0.104 * lr, MAT_BOOT, "instep"),
            (0.020, 1.02, 0.038, 0.051 * lr, 0.122 * lr, MAT_BOOT, "welt"),
            (0.000, 1.02, 0.036, 0.046 * lr, 0.116 * lr, MAT_BOOT, "sole"),
        ]
        prev = start_loop
        for si, (zu, cxm, yo, rxu, ryu, mi, tag) in enumerate(stations):
            cur = []
            z, cx = zu * s, hx * cxm
            for ang in base_angles:
                ca, sa = math.cos(ang), math.sin(ang)
                rx, ry = rxu * s, ryu * s
                if tag in ("instep", "welt", "sole"):
                    if sa > 0:
                        ry *= 1.16
                        rx *= (1.0 - 0.18 * (sa ** 2))
                    else:
                        ry *= 0.72
                        rx *= 0.88
                cur.append(bm.verts.new((cx + ca * rx * rgt, (yo * s + sa * ry) * fwd, z)))
            v0, v1 = si / len(stations), (si + 1) / len(stations)
            for k in range(10):
                kn = (k + 1) % 10
                f = bm.faces.new((prev[k], prev[kn], cur[kn], cur[k]))
                f.material_index = mi
                f.smooth = True
                f.loops[0][uv_layer].uv = (k / 10.0, v0 * 2.0)
                f.loops[1][uv_layer].uv = ((k + 1) / 10.0, v0 * 2.0)
                f.loops[2][uv_layer].uv = ((k + 1) / 10.0, v1 * 2.0)
                f.loops[3][uv_layer].uv = (k / 10.0, v1 * 2.0)
            prev = cur
        sole_c = bm.verts.new((hx * 1.02, 0.036 * fwd * s, 0.0))
        for k in range(10):
            f = bm.faces.new((prev[k], prev[(k + 1) % 10], sole_c))
            f.material_index = MAT_BOOT
            f.smooth = True

    build_leg(leg_r_top, +1.0)
    build_leg(leg_l_top, -1.0)

    # Seamless 10-vertex Shoulder T-Branch -> Tailored Medieval Gown Sleeves -> Linen Cuffs -> Bare Hands!
    def build_arm(side):
        tag = "R" if side > 0 else "L"
        sx = side * rgt
        r_bot, r_mid, r_top = torso_rings[4], torso_rings[5], torso_rings[6]
        if side > 0:
            patch_cols = [14, 15, 0]
            loop0 = [r_bot[14], r_bot[15], r_bot[0], r_bot[1], r_mid[1], r_top[1], r_top[0], r_top[15], r_top[14], r_mid[14]]
        else:
            patch_cols = [6, 7, 8]
            loop0 = [r_bot[6], r_bot[7], r_bot[8], r_bot[9], r_mid[9], r_top[9], r_top[8], r_top[7], r_top[6], r_mid[6]]

        to_del = [torso_faces[(ri, ci)] for ri in (4, 5) for ci in patch_cols if (ri, ci) in torso_faces and torso_faces[(ri, ci)].is_valid]
        bmesh.ops.delete(bm, geom=to_del, context="FACES_ONLY")

        p_ua, p_fa, p_ha, p_tip = joints[f"ua_{tag}"], joints[f"fa_{tag}"], joints[f"ha_{tag}"], joints[f"ha_tip_{tag}"]
        d0 = (p_fa - p_ua).normalized()
        fwd_vec = d0.cross(Vector((0, 0, 1))).normalized()
        if fwd_vec.dot(Vector((0, fwd, 0))) < 0:
            fwd_vec = -fwd_vec
        up_vec = fwd_vec.cross(d0).normalized()
        if up_vec.z < 0:
            up_vec = -up_vec
        c0 = sum((v.co for v in loop0), Vector((0, 0, 0))) / 10.0
        loop_angles = [math.atan2((v.co - c0).dot(up_vec), (v.co - c0).dot(fwd_vec)) for v in loop0]

        arm_stations = [
            (p_ua.lerp(p_fa, 0.14), 0.064 * lr, 0.068 * lr, MAT_GOWN, "deltoid"),
            (p_ua.lerp(p_fa, 0.46), 0.056 * lr, 0.058 * lr, MAT_GOWN, "bicep"),
            (p_ua.lerp(p_fa, 0.85), 0.052 * lr, 0.054 * lr, MAT_GOWN, "elb_hi"),
            (p_fa,                  0.050 * lr, 0.052 * lr, MAT_GOWN, "elb_mid"),
            (p_fa.lerp(p_ha, 0.25), 0.052 * lr, 0.050 * lr, MAT_GOWN, "fore_hi"),
            (p_fa.lerp(p_ha, 0.72), 0.048 * lr, 0.046 * lr, MAT_GOWN, "fore_lo"),
            (p_fa.lerp(p_ha, 0.88), 0.052 * lr, 0.048 * lr, MAT_CUFF, "linen_cuff"),
            (p_ha,                  0.032 * lr, 0.026 * lr, MAT_SKIN, "wrist"),
            (p_ha.lerp(p_tip, 0.45), 0.040 * lr, 0.022 * lr, MAT_SKIN, "palm"),
            (p_ha.lerp(p_tip, 0.78) + Vector((-0.010 * sx * s, 0.012 * fwd * s, 0)), 0.034 * lr, 0.018 * lr, MAT_SKIN, "knuckles"),
            (p_tip + Vector((-0.020 * sx * s, 0.015 * fwd * s, 0.008 * s)), 0.022 * lr, 0.014 * lr, MAT_SKIN, "tips"),
        ]

        prev = loop0
        palm_frame = None
        for si, (pt, rfu, ruu, mi, st_tag) in enumerate(arm_stations):
            tang = (arm_stations[min(len(arm_stations) - 1, si + 1)][0] - (p_ua if si == 0 else arm_stations[si - 1][0])).normalized()
            f_v = (fwd_vec - tang * fwd_vec.dot(tang)).normalized()
            u_v = f_v.cross(tang).normalized()
            if u_v.z < 0:
                u_v = -u_v
            cur = [bm.verts.new(pt + f_v * (math.cos(a) * rfu * s) + u_v * (math.sin(a) * ruu * s)) for a in loop_angles]
            if st_tag == "palm":
                palm_frame = (pt, f_v, u_v, tang)
            v0, v1 = si / len(arm_stations), (si + 1) / len(arm_stations)
            for k in range(10):
                kn = (k + 1) % 10
                f = bm.faces.new((prev[k], prev[kn], cur[kn], cur[k]))
                f.material_index = mi
                f.smooth = True
                f.loops[0][uv_layer].uv = (k / 10.0, v0 * 1.6)
                f.loops[1][uv_layer].uv = ((k + 1) / 10.0, v0 * 1.6)
                f.loops[2][uv_layer].uv = ((k + 1) / 10.0, v1 * 1.6)
                f.loops[3][uv_layer].uv = (k / 10.0, v1 * 1.6)
            prev = cur
        tip_c = bm.verts.new(arm_stations[-1][0] + (arm_stations[-1][0] - arm_stations[-2][0]).normalized() * (0.010 * s))
        for k in range(10):
            f = bm.faces.new((prev[k], prev[(k + 1) % 10], tip_c))
            f.material_index = MAT_SKIN
            f.smooth = True
        if palm_frame:
            pt_p, f_v, u_v, tang = palm_frame
            _add_tube_to_bm(bm, [
                pt_p + f_v * (0.020 * s) - u_v * (0.004 * s),
                pt_p + f_v * (0.040 * s) + tang * (0.024 * s) - u_v * (0.008 * s),
                pt_p + f_v * (0.042 * s) + tang * (0.046 * s) - u_v * (0.012 * s),
            ], [0.012 * lr * s, 0.010 * lr * s, 0.007 * lr * s], n_seg=6, mat_index=MAT_SKIN, uv_layer=uv_layer)

    build_arm(+1.0)
    build_arm(-1.0)

    def body_ao_bias(co, normal):
        mult = 1.0
        # Gentle organic warm-shadowed orbital eye sockets (kindly dark-fantasy look, zero harsh bands!)
        if 1.725 * s < co.z < 1.795 * s and co.y * fwd > 0.055 * s:
            eye_bell = math.exp(-((co.z - 1.754 * s) / (0.028 * s)) ** 2)
            mult *= (1.0 - 0.28 * eye_bell)
        if 1.54 * s < co.z < 1.64 * s and normal.z < 0.1:
            mult *= 0.85
        if co.z < 0.10 * s:
            mult *= 0.80 + 0.20 * (co.z / (0.10 * s))
        return mult

    return finalize_mesh_object(
        "Katell_BodyMesh", bm,
        [mats["umber_gown"], mats["potion_leather"], mats["katell_skin"], mats["linen_coiffe"]],
        subsurf_levels=2, solidify_thickness=0.0, ao_bias_fn=body_ao_bias,
    )


# =============================================================================
# 2. KATELL'S SIGNATURE 14th-CENTURY BRETON HERBALIST GARMENTS & PROPS
# =============================================================================
def equip_katell(spec, joints, mats, arm_obj):
    s = joints["s"]
    fwd = joints["fwd"]  # -1.0
    rgt = joints["rgt"]  # -1.0
    sw, cw, cd, ww, hw, hs = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["head_scale"],
    )

    # Compute exact Hand_L and Hand_R world rotations in IdleWarm frame 1 so the
    # gnarled ash walking stick stands 100% VERTICALLY UPRIGHT resting near ground
    # and the dark-clay herbal draught cup sits 100% LEVEL in her right palm!
    ph_ref = PoseHelper(arm_obj, joints)
    ph_ref.reset()
    ph_ref.torso("Hips", lean_fwd=0.02, turn_left=0.04)
    ph_ref.torso("Spine", lean_fwd=0.03)
    ph_ref.torso("Spine1", lean_fwd=0.03)
    ph_ref.torso("Chest", lean_fwd=0.02, turn_left=-0.03)
    ph_ref.limb("Shoulder_L", abduct_out=-0.03)
    ph_ref.limb("UpperArm_L", swing_fwd=0.22, abduct_out=-0.42)
    ph_ref.limb("ForeArm_L", swing_fwd=0.52)
    ph_ref.limb("Shoulder_R", abduct_out=-0.02)
    ph_ref.limb("UpperArm_R", swing_fwd=0.34, abduct_out=-0.44, twist_in=0.22)
    ph_ref.limb("ForeArm_R", swing_fwd=0.74)
    bpy.context.view_layer.update()
    # Pose-to-rest delta rotation for Hand_L and Hand_R:
    # A rest-space vector v_rest moves under pose to (M_pose @ M_rest^-1) @ v_rest!
    pb_hl = arm_obj.pose.bones["Hand_L"]
    pb_hr = arm_obj.pose.bones["Hand_R"]
    R_delta_L = (pb_hl.matrix.to_3x3() @ pb_hl.bone.matrix_local.to_3x3().transposed()).normalized()
    R_delta_R = (pb_hr.matrix.to_3x3() @ pb_hr.bone.matrix_local.to_3x3().transposed()).normalized()
    hand_L_idle_pos = (arm_obj.matrix_world @ pb_hl.matrix).translation.copy()
    ph_ref.reset()
    bpy.context.view_layer.update()

    # -------------------------------------------------------------------------
    # A. EXPRESSIVE KINDLY ELDER BRETON WOMAN'S FACE, EYELIDS & PARTED SILVER HAIR!
    # -------------------------------------------------------------------------
    bm_f = bmesh.new()
    # Sculpted gentle aquiline nose with subtle nostrils
    _add_tube_to_bm(bm_f, _catmull_rom_sample([
        (0.0, 0.104 * hs * fwd * s, 1.766 * s),
        (0.0, 0.125 * hs * fwd * s, 1.728 * s),
        (0.0, 0.116 * hs * fwd * s, 1.710 * s),
    ], 7), [0.008 * s, 0.009 * s, 0.010 * s, 0.0115 * s, 0.0125 * s, 0.0105 * s, 0.007 * s], n_seg=7, mat_index=0)
    for side in (-1.0, 1.0):
        ret_ns = bmesh.ops.create_icosphere(
            bm_f, subdivisions=1, radius=0.0075 * s,
            matrix=Matrix.Translation((side * 0.010 * hs * rgt * s, 0.114 * hs * fwd * s, 1.716 * s)),
        )
        for v in ret_ns["verts"]:
            for f in v.link_faces:
                f.material_index = 0
                f.smooth = True

    # Sculpted warm lips (upper & lower lip contour for kindly weathered expression!)
    _add_tube_to_bm(bm_f, [
        Vector((-0.022 * hs * rgt * s, 0.102 * hs * fwd * s, 1.685 * s)),
        Vector((0.0,                    0.113 * hs * fwd * s, 1.686 * s)),
        Vector((0.022 * hs * rgt * s,  0.102 * hs * fwd * s, 1.685 * s)),
    ], [0.0038 * s, 0.0062 * s, 0.0038 * s], n_seg=6, mat_index=3)
    _add_tube_to_bm(bm_f, [
        Vector((-0.019 * hs * rgt * s, 0.103 * hs * fwd * s, 1.678 * s)),
        Vector((0.0,                    0.113 * hs * fwd * s, 1.677 * s)),
        Vector((0.019 * hs * rgt * s,  0.103 * hs * fwd * s, 1.678 * s)),
    ], [0.0035 * s, 0.0065 * s, 0.0035 * s], n_seg=6, mat_index=3)

    # Expressive Deep-Set Dark Eyes framed by Sculpted Upper/Lower Eyelid Folds & Delicate Silver Brows!
    for side in (-1.0, 1.0):
        sx = side * rgt
        # Warm recessed dark eye (clearly readable, never a tiny pinhole or cartoon white!)
        ret_e = bmesh.ops.create_icosphere(
            bm_f, subdivisions=2, radius=0.0105 * s,
            matrix=Matrix.Translation((sx * 0.030 * hs * s, 0.098 * hs * fwd * s, 1.750 * s)) @ Matrix.Diagonal((1.15, 0.85, 0.85, 1.0)),
        )
        for v in ret_e["verts"]:
            for f in v.link_faces:
                f.material_index = 2
                f.smooth = True
        # Sculpted upper eyelid fold shading eye gracefully!
        _add_tube_to_bm(bm_f, _catmull_rom_sample([
            (sx * 0.015 * hs * s, 0.103 * hs * fwd * s, 1.754 * s),
            (sx * 0.031 * hs * s, 0.108 * hs * fwd * s, 1.760 * s),
            (sx * 0.048 * hs * s, 0.098 * hs * fwd * s, 1.754 * s),
        ], 7), [0.0042 * s, 0.0055 * s, 0.0060 * s, 0.0058 * s, 0.0055 * s, 0.0048 * s, 0.0038 * s], n_seg=5, mat_index=0)
        # Subtle lower eyelid pouch (warm older woman character!)
        _add_tube_to_bm(bm_f, _catmull_rom_sample([
            (sx * 0.017 * hs * s, 0.102 * hs * fwd * s, 1.744 * s),
            (sx * 0.031 * hs * s, 0.106 * hs * fwd * s, 1.741 * s),
            (sx * 0.046 * hs * s, 0.097 * hs * fwd * s, 1.745 * s),
        ], 6), [0.0035 * s, 0.0045 * s, 0.0048 * s, 0.0046 * s, 0.0040 * s, 0.0032 * s], n_seg=5, mat_index=0)
        # Delicate arched silver-grey eyebrows sitting naturally along brow ridge
        _add_tube_to_bm(bm_f, _catmull_rom_sample([
            (sx * 0.014 * hs * s, 0.109 * hs * fwd * s, 1.767 * s),
            (sx * 0.034 * hs * s, 0.109 * hs * fwd * s, 1.775 * s),
            (sx * 0.055 * hs * s, 0.094 * hs * fwd * s, 1.768 * s),
        ], 6), [0.0045 * s, 0.0052 * s, 0.0050 * s, 0.0046 * s, 0.0040 * s, 0.0030 * s], n_seg=5, mat_index=1)

        # Smooth center-parted silver-grey hair waves framing forehead & temples neatly under the linen coif!
        for w_i in range(3):
            w_pts = _catmull_rom_sample([
                (sx * (0.008 + w_i * 0.010) * hs * s, (0.096 - w_i * 0.012) * hs * fwd * s, (1.825 - w_i * 0.006) * s),
                (sx * (0.058 + w_i * 0.008) * hs * s, (0.082 - w_i * 0.016) * hs * fwd * s, (1.802 - w_i * 0.010) * s),
                (sx * (0.084 + w_i * 0.004) * hs * s, (0.046 - w_i * 0.022) * hs * fwd * s, (1.752 - w_i * 0.014) * s),
                (sx * (0.082 + w_i * 0.002) * hs * s, (0.010 - w_i * 0.020) * hs * fwd * s, (1.695 - w_i * 0.012) * s),
            ], 9)
            _add_tube_to_bm(bm_f, w_pts, [0.016 * s * (1.0 - 0.35 * (k / 8.0)) for k in range(9)], n_seg=6, oval_b=0.45, mat_index=1)

    face_obj = finalize_mesh_object(
        "Katell_FaceAndWisps", bm_f,
        [mats["katell_skin"], mats["hair_silver"], mats["eye_shadow"], mats["lip_tone"]],
        subsurf_levels=1, uv_mode="box",
    )
    bind_and_weight_mesh(face_obj, arm_obj, joints, rigid_bone="Head")

    # -------------------------------------------------------------------------
    # B. SNUG, AUTHENTIC 14th-CENTURY BRETON LINEN WIMPLE & FULL DRAPED COIFFE VEIL!
    # -------------------------------------------------------------------------
    bm_cf = bmesh.new()
    uv_cf = bm_cf.loops.layers.uv.new("UVMap")

    # Part 1: Softly pleated curved linen wimple cradling beneath chin & jawline into the shawl!
    wimple_stations = [
        (1.475, 0.142 * hs, 0.125 * hs, 0.120 * hs, 0.002),
        (1.535, 0.098 * hs, 0.095 * hs, 0.090 * hs, 0.005),
        (1.592, 0.080 * hs, 0.085 * hs, 0.082 * hs, 0.008),
        (1.638, 0.084 * hs, 0.095 * hs, 0.086 * hs, 0.010),
        (1.678, 0.088 * hs, 0.072 * hs, 0.086 * hs, 0.004),  # rises up around jaw sides, dips cleanly beneath chin!
    ]
    n_wc = 22
    w_rings = []
    for si, (zu, rxu, ryfu, rybu, yo) in enumerate(wimple_stations):
        row = []
        for k in range(n_wc):
            ang = (k / n_wc) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            # Soft chin cradle dip in front (+sa) so wimple hugs neatly below chin & rises along cheeks!
            z_dip = -0.044 * s * (max(0.0, sa) ** 1.4) if si == 4 else (-0.018 * s * max(0.0, sa) if si == 3 else 0.0)
            fold = (math.sin(ang * 6.0 + si * 0.9) * 0.004 + math.cos(ang * 10.0) * 0.002) * s
            x = ca * (rxu * s + fold) * rgt
            y = (sa * ((ryfu if sa >= 0 else rybu) * s + fold) + yo * s) * fwd
            row.append(bm_cf.verts.new((x, y, zu * s + z_dip)))
        w_rings.append(row)
    for si in range(len(w_rings) - 1):
        for k in range(n_wc):
            kn = (k + 1) % n_wc
            f = bm_cf.faces.new((w_rings[si][k], w_rings[si][kn], w_rings[si + 1][kn], w_rings[si + 1][k]))
            f.material_index = 0
            f.smooth = True

    # Part 2: Snug Medieval Breton Linen Coiffe Veil — hugs crown/temples cleanly & drapes FULL WIDTH down back!
    n_arch = 18
    n_depth = 13
    coif_grid = []
    for j in range(n_depth):
        t = j / (n_depth - 1)  # 0 = crisp folded front linen brow-band -> 1 = soft full-width draped linen veil over upper back!
        row = []
        for i in range(n_arch):
            u = i / (n_arch - 1)  # 0 = right jaw/shoulder, 0.5 = center crown/spine, 1 = left jaw/shoulder
            phi = (u - 0.5) * math.pi * 1.28  # wraps snugly right down past cheeks & ears!
            sin_p, cos_p = math.sin(phi), math.cos(phi)

            if t <= 0.58:
                # Snug skull-hugging medieval coif over hair & crown (ZERO giant hollow bonnet halo!)
                tk = t / 0.58
                y_local = (0.082 - tk * 0.215) * hs
                r_w = (0.095 + 0.012 * math.sin(tk * math.pi)) * hs
                r_h = (0.114 + 0.012 * math.sin(tk * math.pi)) * hs
                z_c = (1.762 - 0.025 * tk) * s
                pleat = math.sin(u * math.pi * 6.0 + tk * 2.5) * 0.003 * s
                x = sin_p * (r_w * s + pleat) * rgt
                z = z_c + cos_p * (r_h * s + pleat)
                y = (y_local * s + pleat * 0.4) * fwd
            else:
                # Continuous full-width soft pleated linen veil cascading down behind nape onto the mossy shawl (ZERO rabbit-ear split!)
                tv = (t - 0.58) / 0.42
                u_c = (u - 0.5) * 2.0
                # Smooth blend from curved occiput arch into graceful flowing rear veil sheet!
                half_w = (0.105 + 0.068 * tv) * hs * s
                pleat = (math.sin(u * math.pi * 7.0) * 0.009 + math.cos(u * math.pi * 11.0) * 0.004) * tv * s
                x = u_c * half_w * rgt
                z = (1.762 - 0.025 + cos_p * 0.114 * hs * (1.0 - tv * 0.85)) * s - tv * 0.340 * s
                # Gently rounded lower hem (slightly longer in center!)
                z -= math.cos(u_c * math.pi * 0.45) * 0.045 * tv * s
                y = ((-0.133 * hs - 0.042 * tv) * s + pleat) * fwd

            row.append(bm_cf.verts.new((x, y, z)))
        coif_grid.append(row)

    for j in range(n_depth - 1):
        for i in range(n_arch - 1):
            f = bm_cf.faces.new((coif_grid[j][i], coif_grid[j][i + 1], coif_grid[j + 1][i + 1], coif_grid[j + 1][i]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_cf].uv = (i / (n_arch - 1) * 1.4, j / (n_depth - 1))
            f.loops[1][uv_cf].uv = ((i + 1) / (n_arch - 1) * 1.4, j / (n_depth - 1))
            f.loops[2][uv_cf].uv = ((i + 1) / (n_arch - 1) * 1.4, (j + 1) / (n_depth - 1))
            f.loops[3][uv_cf].uv = (i / (n_arch - 1) * 1.4, (j + 1) / (n_depth - 1))

    # Crisp folded Breton linen brow band framing her forehead & parted silver wisps!
    rim_pts = [coif_grid[0][i].co + Vector((0, 0.005 * fwd * s, 0)) for i in range(1, n_arch - 1)]
    _add_tube_to_bm(bm_cf, rim_pts, [0.0075 * s] * len(rim_pts), n_seg=6, oval_b=0.55, mat_index=0)

    def coiffe_ao(co, normal):
        inward = Vector((0.0, 0.01 * fwd * s, 1.74 * s)) - co
        if inward.length > 1e-4 and normal.dot(inward.normalized()) > 0.22 and co.z > 1.62 * s:
            return 0.62
        if co.z < 1.54 * s and co.y * fwd > 0.0:
            return 0.78
        return 1.0

    coiffe_obj = finalize_mesh_object(
        "Katell_BretonCoiffe", bm_cf, [mats["linen_coiffe"]],
        subsurf_levels=1, solidify_thickness=0.007 * s, solidify_offset=0.25, ao_bias_fn=coiffe_ao,
    )
    bind_and_weight_mesh(coiffe_obj, arm_obj, joints, domain="COIFFE")

    # -------------------------------------------------------------------------
    # C. CONTINUOUS SUBSURF LONG MEDIEVAL DARK-UMBER WOOL GOWN!
    # -------------------------------------------------------------------------
    bm_g = bmesh.new()
    uv_g = bm_g.loops.layers.uv.new("UVMap")
    gown_stations = [
        (0.068, 0.355 * hw, 0.262 * cd, 0.305 * cd, -0.016, 1.85),
        (0.280, 0.312 * hw, 0.232 * cd, 0.262 * cd, -0.012, 1.55),
        (0.520, 0.265 * hw, 0.198 * cd, 0.218 * cd, -0.008, 1.25),
        (0.760, 0.218 * hw, 0.162 * cd, 0.175 * cd, -0.004, 0.90),
        (0.955, 0.178 * hw, 0.130 * cd, 0.136 * cd, 0.000, 0.45),
        (1.065, 0.152 * ww, 0.116 * cd, 0.114 * cd, 0.003, 0.30),
        (1.220, 0.170 * cw, 0.132 * cd, 0.124 * cd, 0.004, 0.25),
        (1.365, 0.188 * cw, 0.142 * cd, 0.130 * cd, 0.000, 0.20),
        (1.480, 0.186 * sw, 0.118 * cd, 0.122 * cd, -0.004, 0.15),
    ]
    n_g = 28
    g_rings = []
    for si, (zu, rxu, ryfu, rybu, yo, fm) in enumerate(gown_stations):
        row = []
        vn = si / (len(gown_stations) - 1)
        for k in range(n_g):
            ang = (k / n_g) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            fold = (math.sin(ang * 8.0 + vn * 1.1) * 0.013 + math.cos(ang * 13.0 - vn * 1.5) * 0.006) * fm * s
            x = ca * (rxu * s + fold) * rgt
            y = (sa * ((ryfu if sa >= 0 else rybu) * s + fold) + yo * s) * fwd
            row.append(bm_g.verts.new((x, y, zu * s)))
        g_rings.append(row)
    for si in range(len(g_rings) - 1):
        v0, v1 = si / (len(g_rings) - 1), (si + 1) / (len(g_rings) - 1)
        for k in range(n_g):
            kn = (k + 1) % n_g
            f = bm_g.faces.new((g_rings[si][k], g_rings[si][kn], g_rings[si + 1][kn], g_rings[si + 1][k]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_g].uv = (k / n_g * 2.0, v0)
            f.loops[1][uv_g].uv = ((k + 1) / n_g * 2.0, v0)
            f.loops[2][uv_g].uv = ((k + 1) / n_g * 2.0, v1)
            f.loops[3][uv_g].uv = (k / n_g * 2.0, v1)

    gown_obj = finalize_mesh_object(
        "Katell_UmberGown", bm_g, [mats["umber_gown"]],
        subsurf_levels=1, solidify_thickness=0.010 * s, solidify_offset=0.25,
    )
    bind_and_weight_mesh(gown_obj, arm_obj, joints, domain="GOWN")

    # -------------------------------------------------------------------------
    # D. WEATHERED COARSE LINEN HERBALIST'S APRON WITH GATHERED PLEATS!
    # -------------------------------------------------------------------------
    bm_ap = bmesh.new()
    uv_ap = bm_ap.loops.layers.uv.new("UVMap")
    ap_stations = [
        (0.220, 0.332 * hw, 0.264 * cd, 0.008, 1.48, 1.50),
        (0.470, 0.286 * hw, 0.228 * cd, 0.008, 1.42, 1.25),
        (0.735, 0.234 * hw, 0.186 * cd, 0.008, 1.32, 0.90),
        (0.955, 0.190 * hw, 0.150 * cd, 0.008, 1.22, 0.55),
        (1.045, 0.166 * ww, 0.135 * cd, 0.008, 1.12, 0.35),
    ]
    n_au = 16
    ap_grid = []
    for si, (zu, rxu, ryu, yo, span, fm) in enumerate(ap_stations):
        row = []
        for iu in range(n_au):
            tu = iu / (n_au - 1)
            ang = math.pi * 0.5 + (tu - 0.5) * span
            ca, sa = math.cos(ang), math.sin(ang)
            pleat = math.sin(tu * math.pi * 7.0) * 0.009 * fm * s
            x = ca * (rxu * s + pleat * 0.4) * rgt
            y = (sa * (ryu * s + pleat) + yo * s) * fwd
            row.append(bm_ap.verts.new((x, y, zu * s)))
        ap_grid.append(row)
    for si in range(len(ap_grid) - 1):
        v0, v1 = si / (len(ap_grid) - 1), (si + 1) / (len(ap_grid) - 1)
        for iu in range(n_au - 1):
            f = bm_ap.faces.new((ap_grid[si][iu], ap_grid[si][iu + 1], ap_grid[si + 1][iu + 1], ap_grid[si + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_ap].uv = (iu / (n_au - 1) * 1.3, v0)
            f.loops[1][uv_ap].uv = ((iu + 1) / (n_au - 1) * 1.3, v0)
            f.loops[2][uv_ap].uv = ((iu + 1) / (n_au - 1) * 1.3, v1)
            f.loops[3][uv_ap].uv = (iu / (n_au - 1) * 1.3, v1)

    def apron_ao(co, normal):
        if co.z < 0.50 * s:
            return 0.72 + 0.28 * max(0.0, (co.z - 0.20 * s) / (0.30 * s))
        return 1.0

    apron_obj = finalize_mesh_object(
        "Katell_HerbalistApron", bm_ap, [mats["linen_apron"]],
        subsurf_levels=1, solidify_thickness=0.007 * s, solidify_offset=0.5, ao_bias_fn=apron_ao,
    )
    bind_and_weight_mesh(apron_obj, arm_obj, joints, domain="GOWN")

    # -------------------------------------------------------------------------
    # E. HEAVY DRAPED MOSS-CHARCOAL KNITTED WOOL SHOULDER SHAWL + CELTIC BROOCH!
    # Wraps generously over shoulders & upper arms, crosses gracefully at front V-collar!
    # -------------------------------------------------------------------------
    bm_sh = bmesh.new()
    uv_sh = bm_sh.loops.layers.uv.new("UVMap")
    sh_stations = [
        (1.135, 0.305 * sw, 0.172 * cd, 0.252 * cd, -0.020, 1.45),
        (1.260, 0.298 * sw, 0.178 * cd, 0.218 * cd, -0.015, 1.15),
        (1.378, 0.275 * sw, 0.172 * cd, 0.185 * cd, -0.010, 0.80),
        (1.472, 0.232 * sw, 0.148 * cd, 0.152 * cd, -0.004, 0.55),
        (1.525, 0.128 * hs, 0.118 * hs, 0.120 * hs, 0.002, 0.35),
    ]
    n_sh = 26
    sh_rings = []
    for si, (zu, rxu, ryfu, rybu, yo, fm) in enumerate(sh_stations):
        row = []
        vn = si / (len(sh_stations) - 1)
        for k in range(n_sh):
            ang = (k / n_sh) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            # Sweeping pointed drape down back (-sa), graceful sloped shoulder cap over upper arms (|ca|), and front crossed V-wrap (+sa)!
            back_point = -0.340 * s * (max(0.0, -sa) ** 1.65) * ((1.0 - vn) ** 1.15)
            side_drape = -0.085 * s * (abs(ca) ** 1.4) * (1.0 - vn)
            front_v = -0.045 * s * (max(0.0, sa) ** 1.8) * (1.0 - vn)
            # Soft graceful U-scoop at front collarbone where bronze Celtic spiral brooch pins the shawl!
            collar_v = -0.024 * s * (max(0.0, sa) ** 1.6) * (vn ** 1.8)
            fold = (math.sin(ang * 8.0 + vn * 1.4) * 0.012 + math.cos(ang * 13.0) * 0.005) * fm * s
            x = ca * (rxu * s + fold) * rgt
            y = (sa * ((ryfu if sa >= 0 else rybu) * s + fold) + yo * s) * fwd
            row.append(bm_sh.verts.new((x, y, zu * s + back_point + side_drape + front_v + collar_v)))
        sh_rings.append(row)
    for si in range(len(sh_rings) - 1):
        v0, v1 = si / (len(sh_rings) - 1), (si + 1) / (len(sh_rings) - 1)
        for k in range(n_sh):
            kn = (k + 1) % n_sh
            f = bm_sh.faces.new((sh_rings[si][k], sh_rings[si][kn], sh_rings[si + 1][kn], sh_rings[si + 1][k]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_sh].uv = (k / n_sh * 2.0, v0)
            f.loops[1][uv_sh].uv = ((k + 1) / n_sh * 2.0, v0)
            f.loops[2][uv_sh].uv = ((k + 1) / n_sh * 2.0, v1)
            f.loops[3][uv_sh].uv = (k / n_sh * 2.0, v1)

    shawl_obj = finalize_mesh_object(
        "Katell_WoolShawl", bm_sh, [mats["moss_shawl"]],
        subsurf_levels=1, solidify_thickness=0.011 * s, solidify_offset=0.25,
    )
    bind_and_weight_mesh(shawl_obj, arm_obj, joints, domain="SHAWL")

    # Tarnished Bronze Celtic Spiral Brooch pinning the front V-collar of the wool shawl!
    bm_br = bmesh.new()
    br_c = Vector((0.0, 0.156 * cd * fwd * s, 1.435 * s))
    br_rot = Euler((math.radians(-78 * fwd), 0.0, 0.0)).to_matrix().to_4x4()
    bmesh.ops.create_cone(
        bm_br, cap_ends=True, segments=16, radius1=0.032 * s, radius2=0.026 * s, depth=0.010 * s,
        matrix=Matrix.Translation(br_c) @ br_rot,
    )
    sp_pts = []
    for k in range(18):
        tk = k / 17.0
        rad = 0.004 * s + tk * 0.022 * s
        ang = tk * 4.2 * math.pi
        sp_pts.append(br_c + Vector((math.cos(ang) * rad * rgt, 0.008 * fwd * s, math.sin(ang) * rad)))
    _add_tube_to_bm(bm_br, sp_pts, [0.0038 * s] * len(sp_pts), n_seg=5, mat_index=0)
    brooch_obj = finalize_mesh_object("Katell_CelticBrooch", bm_br, [mats["tarnished_bronze"]], subsurf_levels=1, uv_mode="box")
    bind_and_weight_mesh(brooch_obj, arm_obj, joints, rigid_bone="Chest")

    # -------------------------------------------------------------------------
    # F. TWISTED HEMP ROPE BELT + HANGING DRIED HEATHER/HERB BUNDLES + LEATHER POTION POUCHES!
    # -------------------------------------------------------------------------
    bm_blt = bmesh.new()
    for wi in range(2):
        zw = (1.028 + wi * 0.022) * s
        b_pts = [
            Vector((math.cos(k / 24.0 * 2.0 * math.pi) * (0.168 * ww + 0.015) * s * rgt,
                    (math.sin(k / 24.0 * 2.0 * math.pi) * (0.132 * cd + 0.017) + 0.004) * s * fwd,
                    zw))
            for k in range(25)
        ]
        _add_tube_to_bm(bm_blt, b_pts, [0.013 * s] * len(b_pts), n_seg=6, mat_index=0, twist_rate=14.0, flute_amp=0.14, flute_freq=3, cap_start=False, cap_end=False)

    for pi, (ang_p, rad_p, drop_p) in enumerate(((0.22, 0.044, 0.135), (-0.28, 0.036, 0.115))):
        px = math.cos(ang_p) * (0.194 * hw) * s * rgt
        py = math.sin(ang_p) * (0.158 * cd) * s * fwd
        top_p = Vector((px, py, 1.025 * s))
        bag_c = Vector((px * 1.08, py * 1.08, (1.025 - drop_p) * s))
        _add_tube_to_bm(bm_blt, [top_p, bag_c + Vector((0, 0, rad_p * s))], [0.005 * s, 0.005 * s], n_seg=5, mat_index=0)
        ret_bag = bmesh.ops.create_icosphere(
            bm_blt, subdivisions=2, radius=rad_p * s,
            matrix=Matrix.Translation(bag_c) @ Matrix.Diagonal((0.80, 0.92, 1.25, 1.0)),
        )
        for v in ret_bag["verts"]:
            for f in v.link_faces:
                f.material_index = 1
                f.smooth = True
        ret_cl = bmesh.ops.create_cone(
            bm_blt, cap_ends=True, segments=8, radius1=rad_p * 0.45 * s, radius2=rad_p * 0.52 * s, depth=0.016 * s,
            matrix=Matrix.Translation(bag_c + Vector((0, 0, rad_p * 1.15 * s))),
        )
        for v in ret_cl["verts"]:
            for f in v.link_faces:
                f.material_index = 4

    for hi, ang_h in enumerate((math.pi - 0.32, math.pi + 0.05, math.pi + 0.40)):
        hx = math.cos(ang_h) * (0.198 * hw) * s * rgt
        hy = math.sin(ang_h) * (0.158 * cd) * s * fwd
        tie_pt = Vector((hx * 1.06, hy * 1.06, 0.960 * s))
        _add_tube_to_bm(bm_blt, [Vector((hx, hy, 1.030 * s)), tie_pt], [0.0045 * s, 0.0045 * s], n_seg=5, mat_index=0)
        ret_tw = bmesh.ops.create_cone(bm_blt, cap_ends=True, segments=8, radius1=0.018 * s, radius2=0.018 * s, depth=0.014 * s, matrix=Matrix.Translation(tie_pt))
        for v in ret_tw["verts"]:
            for f in v.link_faces:
                f.material_index = 0
        for sp_i in range(5):
            sa = (sp_i / 5.0) * 2.0 * math.pi + hi
            spr_len = (0.165 + 0.035 * (sp_i % 2)) * s
            p_end = tie_pt + Vector((math.cos(sa) * 0.036 * s, math.sin(sa) * 0.036 * s, -spr_len))
            _add_tube_to_bm(bm_blt, [tie_pt, tie_pt.lerp(p_end, 0.5) + Vector((math.cos(sa) * 0.012 * s, 0, 0)), p_end], [0.006 * s, 0.005 * s, 0.003 * s], n_seg=5, mat_index=2)
            if (sp_i + hi) % 2 == 0:
                ret_fl = bmesh.ops.create_icosphere(
                    bm_blt, subdivisions=1, radius=0.015 * s,
                    matrix=Matrix.Translation(p_end + Vector((0, 0, 0.015 * s))) @ Matrix.Diagonal((0.8, 0.8, 1.4, 1.0)),
                )
                for v in ret_fl["verts"]:
                    for f in v.link_faces:
                        f.material_index = 3
                        f.smooth = True

    belt_props_obj = finalize_mesh_object(
        "Katell_BeltPouchesHerbs", bm_blt,
        [mats["hemp_rope"], mats["potion_leather"], mats["dried_herbs"], mats["dried_heather"], mats["tarnished_bronze"]],
        subsurf_levels=0, uv_mode="box",
    )
    bind_and_weight_mesh(belt_props_obj, arm_obj, joints, rigid_bone="Hips")

    # -------------------------------------------------------------------------
    # G. TALL UPRIGHT GNARLED ASH HERB-GATHERER'S WALKING STICK (EXACT IDLE-ALIGNED!)
    # -------------------------------------------------------------------------
    bm_st = bmesh.new()
    grip_l = joints["ha_L"].lerp(joints["ha_tip_L"], 0.44)
    # Exact inverse-pose axis so in IdleWarm the walking stick stands 100% UPRIGHT resting gently on the ground!
    desired_world_staff_up = Vector((-0.04 * rgt, 0.05 * fwd, 1.0)).normalized()
    st_axis = (R_delta_L.transposed() @ desired_world_staff_up).normalized()
    st_side = (R_delta_L.transposed() @ Vector((rgt, 0.0, 0.0))).normalized()
    st_perp = st_axis.cross(st_side).normalized()

    # Exact bottom length from idle hand height straight down to ground Z=0.02!
    len_down = max(0.75 * s, hand_L_idle_pos.z - 0.02)
    len_up = 0.54 * s
    staff_ctrl = [
        grip_l - st_axis * len_down,
        grip_l - st_axis * (len_down * 0.48) + st_side * (0.012 * s),
        grip_l,
        grip_l + st_axis * (len_up * 0.58) - st_side * (0.014 * s),
        grip_l + st_axis * len_up + st_perp * (0.022 * s),
        grip_l + st_axis * (len_up - 0.04 * s) + st_perp * (0.092 * s) + st_side * (0.014 * s),
    ]
    staff_pts = _catmull_rom_sample(staff_ctrl, 18)
    _add_tube_to_bm(bm_st, staff_pts, [0.014 * s + 0.005 * s * math.sin(i / 17.0 * math.pi) for i in range(18)], n_seg=7, mat_index=0, twist_rate=7.0, flute_amp=0.12, flute_freq=4)
    _add_tube_to_bm(bm_st, [grip_l - st_axis * (0.09 * s), grip_l + st_axis * (0.09 * s)], [0.020 * s, 0.020 * s], n_seg=8, mat_index=1)
    crook_tie = staff_pts[-3]
    for ci, off_s in enumerate((-0.022, 0.0, 0.022)):
        p_d = crook_tie - st_axis * (0.14 * s) + st_side * (off_s * s) + st_perp * (0.024 * s)
        _add_tube_to_bm(bm_st, [crook_tie, p_d], [0.004 * s, 0.003 * s], n_seg=4, mat_index=2)
        ret_ch = bmesh.ops.create_icosphere(bm_st, subdivisions=1, radius=0.013 * s, matrix=Matrix.Translation(p_d) @ Matrix.Diagonal((0.7, 0.7, 1.5, 1.0)))
        for v in ret_ch["verts"]:
            for f in v.link_faces:
                f.material_index = 4 if ci == 1 else 3
                f.smooth = True

    staff_obj = finalize_mesh_object(
        "Katell_AshWalkingStick", bm_st,
        [mats["weathered_wood"], mats["potion_leather"], mats["hemp_rope"], mats["dried_heather"], mats["carved_bone"]],
        subsurf_levels=0, uv_mode="box",
    )
    bind_and_weight_mesh(staff_obj, arm_obj, joints, rigid_bone="Hand_L")

    # -------------------------------------------------------------------------
    # H. LEVEL DARK-CLAY HERBAL DRAUGHT CUP CRADLED UPRIGHT IN RIGHT PALM (WeaponSocket!)
    # -------------------------------------------------------------------------
    bm_cp = bmesh.new()
    grip_r = joints["weapon_socket"]
    # Exact inverse-pose vertical axis so in IdleWarm the stoneware cup sits 100% LEVEL & UPRIGHT in her palm!
    cup_up = (R_delta_R.transposed() @ Vector((0.0, 0.0, 1.0))).normalized()
    cup_s1 = (R_delta_R.transposed() @ Vector((rgt, 0.0, 0.0))).normalized()
    cup_s2 = cup_up.cross(cup_s1).normalized()
    cup_base = grip_r + cup_up * (0.006 * s)

    cup_profile = [
        (0.000, 0.032),
        (0.012, 0.046),
        (0.038, 0.058),
        (0.070, 0.060),
        (0.095, 0.055),
        (0.106, 0.059),
        (0.098, 0.049),
        (0.064, 0.047),
    ]
    n_cr = 14
    c_rings = []
    for h_u, r_u in cup_profile:
        row = []
        for k in range(n_cr):
            ang = (k / n_cr) * 2.0 * math.pi
            co = cup_base + cup_up * (h_u * s) + (cup_s1 * math.cos(ang) + cup_s2 * math.sin(ang)) * (r_u * s)
            row.append(bm_cp.verts.new(co))
        c_rings.append(row)
    for si in range(len(c_rings) - 1):
        for k in range(n_cr):
            kn = (k + 1) % n_cr
            f = bm_cp.faces.new((c_rings[si][k], c_rings[si][kn], c_rings[si + 1][kn], c_rings[si + 1][k]))
            f.material_index = 0
            f.smooth = True
    c_bot = bm_cp.verts.new(cup_base)
    for k in range(n_cr):
        f = bm_cp.faces.new((c_rings[0][(k + 1) % n_cr], c_rings[0][k], c_bot))
        f.material_index = 0
        f.smooth = True
    broth_c = bm_cp.verts.new(cup_base + cup_up * (0.080 * s))
    broth_ring = [bm_cp.verts.new(cup_base + cup_up * (0.078 * s) + (cup_s1 * math.cos(k / n_cr * 2.0 * math.pi) + cup_s2 * math.sin(k / n_cr * 2.0 * math.pi)) * (0.049 * s)) for k in range(n_cr)]
    for k in range(n_cr):
        f = bm_cp.faces.new((broth_ring[k], broth_ring[(k + 1) % n_cr], broth_c))
        f.material_index = 1
        f.smooth = True

    cup_obj = finalize_mesh_object("Katell_HerbalDraughtCup", bm_cp, [mats["dark_clay"], mats["herbal_broth"]], subsurf_levels=1, uv_mode="box")
    parent_object_to_bone_world(cup_obj, arm_obj, "WeaponSocket")


# =============================================================================
# 3. CHARACTER-SPACE QUATERNION POSE & SMOOTH BEZIER NLA CLIPS
# =============================================================================
class PoseHelper:
    def __init__(self, arm_obj, joints):
        self.arm_obj = arm_obj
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

    def _apply(self, bname, M_char):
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
        self._apply(bname, M)

    def limb(self, bname, swing_fwd=0.0, abduct_out=0.0, twist_in=0.0):
        side = 1.0 if bname.endswith("_R") else (-1.0 if bname.endswith("_L") else 0.0)
        M = (
            Matrix.Rotation(swing_fwd, 3, self.axis_R)
            @ Matrix.Rotation(-side * abduct_out, 3, self.axis_F)
            @ Matrix.Rotation(side * twist_in, 3, self.axis_U)
        )
        self._apply(bname, M)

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


def build_katell_animations(arm_obj, joints):
    """Exports exact `IdleWarm` (3.2s) and `IdleOminous` (2.8s) Bezier NLA clips."""
    # 1. IdleWarm (3.2s = 96 frames @ 30fps: gentle breathing, warm slight nod & cradling herbal draught!)
    def pose_warm(ph, t):
        a = t * 2.0 * math.pi
        br = math.sin(a)
        nod = math.sin(a * 2.0 + 0.5)
        sw = math.sin(a + 1.1)
        ph.set_hips_offset(dx_r=0.005 * sw, dz_u=-0.012 + 0.004 * br)
        ph.torso("Hips", lean_fwd=0.02, turn_left=0.04)
        ph.torso("Spine", lean_fwd=0.03 + 0.012 * br)
        ph.torso("Spine1", lean_fwd=0.03 + 0.015 * br)
        ph.torso("Chest", lean_fwd=0.02 + 0.018 * br, turn_left=-0.03 + 0.02 * sw)
        ph.torso("Neck", lean_fwd=0.02)
        ph.torso("Head", lean_fwd=0.04 + 0.032 * nod, turn_left=0.04 * sw, lean_right=0.03 * br)
        # Left hand resting calmly on tall upright gnarled ash walking stick beside her!
        ph.limb("Shoulder_L", abduct_out=-0.03)
        ph.limb("UpperArm_L", swing_fwd=0.22 + 0.015 * br, abduct_out=-0.42)
        ph.limb("ForeArm_L", swing_fwd=0.52 + 0.015 * br)
        # Right hand gently cradling & softly offering her warm herbal draught cup!
        ph.limb("Shoulder_R", abduct_out=-0.02)
        ph.limb("UpperArm_R", swing_fwd=0.34 + 0.03 * br, abduct_out=-0.44, twist_in=0.22)
        ph.limb("ForeArm_R", swing_fwd=0.74 + 0.05 * sw)
        # Grounded gentle stance
        ph.limb("Thigh_L", swing_fwd=0.04, abduct_out=0.02)
        ph.limb("Shin_L", swing_fwd=-0.07)
        ph.limb("Thigh_R", swing_fwd=-0.03, abduct_out=0.02)
        ph.limb("Shin_R", swing_fwd=-0.05)
        # Gentle hearth-breeze shawl drape sway
        ph.limb("CloakTop", swing_fwd=-0.04 - 0.02 * br)
        ph.limb("CloakMid", swing_fwd=-0.06 - 0.04 * sw)
        ph.limb("CloakHem", swing_fwd=-0.06 - 0.05 * math.sin(a + 1.8))

    _create_action_nla(arm_obj, "IdleWarm", joints, pose_warm, [(1 + i * 12, i / 8.0) for i in range(9)])

    # 2. IdleOminous (2.8s = 84 frames @ 30fps: leaning slightly forward with cautious warning gesture!)
    def pose_ominous(ph, t):
        a = t * 2.0 * math.pi
        br = math.sin(a)
        warn = math.sin(a + 0.6)
        ph.set_hips_offset(dy_f=0.025, dz_u=-0.024 + 0.006 * br)
        ph.torso("Hips", lean_fwd=0.06, turn_left=-0.05)
        ph.torso("Spine", lean_fwd=0.08 + 0.018 * br)
        ph.torso("Spine1", lean_fwd=0.07 + 0.020 * br)
        ph.torso("Chest", lean_fwd=0.06 + 0.024 * br, turn_left=0.04)
        ph.torso("Neck", lean_fwd=0.04)
        # Lowered brooding gaze with slow solemn warning head shake
        ph.torso("Head", lean_fwd=0.08 + 0.02 * br, turn_left=0.09 * warn, lean_right=-0.025 * br)
        # Left hand tightening grip forward on walking stick
        ph.limb("Shoulder_L", abduct_out=-0.02)
        ph.limb("UpperArm_L", swing_fwd=0.36 + 0.03 * br, abduct_out=-0.38)
        ph.limb("ForeArm_L", swing_fwd=0.64 + 0.03 * br)
        # Right hand lifting slightly in a hushed cautionary warning gesture while steadying cup
        ph.limb("Shoulder_R", abduct_out=0.02)
        ph.limb("UpperArm_R", swing_fwd=0.46 + 0.06 * warn, abduct_out=-0.36, twist_in=0.28)
        ph.limb("ForeArm_R", swing_fwd=0.84 + 0.08 * br)
        ph.limb("Thigh_L", swing_fwd=0.10, abduct_out=0.03)
        ph.limb("Shin_L", swing_fwd=-0.14)
        ph.limb("Thigh_R", swing_fwd=-0.08, abduct_out=0.03)
        ph.limb("Shin_R", swing_fwd=-0.10)
        ph.limb("CloakTop", swing_fwd=-0.08 - 0.03 * br)
        ph.limb("CloakMid", swing_fwd=-0.10 - 0.05 * warn)
        ph.limb("CloakHem", swing_fwd=-0.10 - 0.07 * br)

    _create_action_nla(arm_obj, "IdleOminous", joints, pose_ominous, [(1 + i * 12, i / 7.0) for i in range(8)])


# =============================================================================
# 4. BUILD, EXPORT, VERIFY & CYCLES TURNAROUND RENDER
# =============================================================================
def build_and_export(render_preview=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 96

    tex_map = prepare_optimized_textures()
    print(f"[KATELL] Loaded {len(tex_map)} optimized PBR maps from {TEX_SRC_DIR}")

    mats = build_katell_materials(tex_map)
    joints = compute_katell_joints(KATELL_SPEC)
    arm_obj = build_armature("npc_katell", joints)

    body_obj = build_katell_body(KATELL_SPEC, joints, mats)
    bind_and_weight_mesh(body_obj, arm_obj, joints, domain="BODY")
    equip_katell(KATELL_SPEC, joints, mats, arm_obj)

    # Assert ZERO unskinned vertices on any Armature-deformed mesh!
    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        total_tris += sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)
        if any(m.type == "ARMATURE" for m in obj.modifiers):
            unskinned = sum(1 for v in mesh.vertices if len(v.groups) == 0)
            if unskinned > 0:
                raise RuntimeError(f"[npc_katell] {obj.name} has {unskinned} unskinned vertices!")

    build_katell_animations(arm_obj, joints)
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

    # Automated glTF Binary Verification
    size_mb = os.path.getsize(OUT_GLB) / (1024.0 * 1024.0)
    with open(OUT_GLB, "rb") as f:
        magic, version, _ = struct.unpack("<4sII", f.read(12))
        assert magic == b"glTF" and version == 2
        jlen, _ = struct.unpack("<II", f.read(8))
        g = json.loads(f.read(jlen).decode("utf-8"))

    node_names = {n.get("name", "") for n in g.get("nodes", [])}
    anim_names = [a.get("name", "") for a in g.get("animations", [])]
    missing_bones = [b for b in DEFORM_BONES + SOCKET_BONES if b not in node_names]
    missing_clips = [c for c in KATELL_CLIPS if c not in anim_names]

    min_y, max_y, min_z, max_z = 999.0, -999.0, 999.0, -999.0
    for m in g.get("meshes", []):
        for prim in m.get("primitives", []):
            pi = prim.get("attributes", {}).get("POSITION")
            if pi is not None and "min" in g["accessors"][pi]:
                acc = g["accessors"][pi]
                min_y = min(min_y, acc["min"][1])
                max_y = max(max_y, acc["max"][1])
                min_z = min(min_z, acc["min"][2])
                max_z = max(max_z, acc["max"][2])

    rep = {
        "file": os.path.basename(OUT_GLB),
        "size_mb": round(size_mb, 2),
        "tris": total_tris,
        "skins": len(g.get("skins", [])),
        "meshes": len(g.get("meshes", [])),
        "missing_bones": missing_bones,
        "clips": anim_names,
        "missing_clips": missing_clips,
        "bbox_y": [round(min_y, 3), round(max_y, 3)],
        "bbox_z": [round(min_z, 3), round(max_z, 3)],
        "ok": (len(g.get("skins", [])) >= 1) and not missing_bones and not missing_clips,
    }
    print(f"[VERIFY] npc_katell: {json.dumps(rep)}")
    if not rep["ok"]:
        raise RuntimeError(f"Katell GLB verification failed: {rep}")

    if render_preview:
        render_katell_preview(arm_obj, joints)


def render_katell_preview(arm_obj, joints):
    """Renders 3-panel Cycles turnaround (Front 3/4 + Face/Hearth Close-Up + Back 3/4) to /tmp/katell_preview.png."""
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 28
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.render.resolution_x = 512
    scene.render.resolution_y = 640
    scene.render.image_settings.file_format = "PNG"

    # Evaluate IdleWarm frame 1 so preview shows realistic cradling & walking-stick posture!
    if arm_obj.animation_data and arm_obj.animation_data.nla_tracks:
        for idx, tr in enumerate(arm_obj.animation_data.nla_tracks):
            tr.mute = (idx != 0)
        scene.frame_set(1)
        bpy.context.view_layer.update()

    world = bpy.data.worlds.new("KatellPreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.14, 0.16, 0.19, 1.0)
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
        lobj.rotation_euler = (Vector((0, 0, 1.05)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    # Warm hearth key from right-front + cool overcast Breton sky fill + slate rim!
    add_light("HearthKey", (2.1 * rgt, 2.5 * fwd, 2.3), 240.0, (1.0, 0.85, 0.66), 1.5)
    add_light("SkyFill", (-2.2 * rgt, 2.0 * fwd, 2.4), 130.0, (0.78, 0.86, 0.96), 2.0)
    add_light("BackRim", (-1.3 * rgt, -2.5 * fwd, 2.4), 165.0, (0.75, 0.85, 0.96), 1.4)

    cam_data = bpy.data.cameras.new("KatellCam")
    cam_data.lens = 50.0
    cam_obj = bpy.data.objects.new("KatellCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    shots = [
        ("front34", Vector((1.15 * rgt, 2.60 * fwd, 1.22)), Vector((0.0, 0.0, 0.92)), 48.0),
        ("closeup", Vector((0.55 * rgt, 1.25 * fwd, 1.46)), Vector((0.0, 0.0, 1.38)), 56.0),
        ("back34",  Vector((-1.25 * rgt, -2.55 * fwd, 1.24)), Vector((0.0, 0.0, 0.94)), 48.0),
    ]
    paths = []
    for tag, loc, tgt, lens in shots:
        cam_data.lens = lens
        cam_obj.location = loc
        cam_obj.rotation_euler = (tgt - loc).to_track_quat("-Z", "Y").to_euler()
        out_p = os.path.join(PREVIEW_DIR, f"npc_katell_{tag}.png")
        scene.render.filepath = out_p
        bpy.ops.render.render(write_still=True)
        paths.append(out_p)

    if HAS_PIL:
        sheet = Image.new("RGB", (512 * 3, 640), (24, 28, 32))
        for idx, p in enumerate(paths):
            sheet.paste(Image.open(p).resize((512, 640)), (idx * 512, 0))
        sheet.save(PREVIEW_OUT, format="PNG")
        print(f"[PREVIEW] Saved Katell 3-panel turnaround -> {PREVIEW_OUT}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--render-preview", action="store_true")
    args = parser.parse_args(argv)
    build_and_export(render_preview=args.render_preview)


if __name__ == "__main__":
    main()
