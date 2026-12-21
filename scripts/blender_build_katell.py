#!/usr/bin/env python3
"""
PENN-AR-BED : LE VOILE D'YS — V9 Blender 4.0 Character Pipeline: Katell la Guérisseuse
======================================================================================
Standalone Catmull-Clark SubSurf sculpting, continuous 24-segment manifold humanoid with
sculpted older Breton woman's portrait mapped cleanly to 1024px `face_katell` PBR maps,
articulated 5-fingered hands cradling the stoneware herbal cup and gripping the gnarled
ash walking staff, medieval Breton linen coiffe/wimple pleats, moss-charcoal wool shawl
(`traveler_cloak_wool`) pinned by the embossed bronze Celtic triskelion brooch
(`celtic_bronze_ornate`), dark-umber gown, stitched herbalist apron pocket, buckled
leather apothecary pouches, fuller dried sage/mugwort/purple-heather bundles, cavity AO
baking, exact 24-bone unified armature (+ 3 sockets), smooth Bezier NLA clips
(`IdleWarm`, `IdleOminous`, `TalkWarm`), and 1024px WebP glTF 2.0 (.glb) export:

  public/models/npc_katell.glb  (~1.72m, faces +Z in glTF / -Y in Blender, soles at Y=0)

Does NOT modify any hero/yann GLB, src/, or /tmp/pab_char_pbr_textures/!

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
# PATHS & CONFIGURATION (isolated dirs so parallel hero builds never collide)
# =============================================================================
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "models")
OUT_GLB = os.path.join(OUT_DIR, "npc_katell.glb")
TEX_SRC_DIR = "/tmp/pab_char_pbr_textures"
TEX_OPT_DIR = "/tmp/pab_char_pbr_opt_katell"
PREVIEW_DIR = "/tmp/pab_blender_previews_katell"
PREVIEW_OUT = "/tmp/katell_preview.png"
CLOSEUP_OUT = "/tmp/katell_face_closeup.png"

# Crisp 1024px albedo/normal + 512px ORM staged as lossless PNG and encoded once to WebP
ALBEDO_SIZE = 1024
NORMAL_SIZE = 1024
ORM_SIZE = 512
EXPORT_WEBP_QUALITY = 88

# Only optimize/stage the texture stems actually referenced by Katell
KATELL_TEX_STEMS = {
    "face_katell",
    "celtic_bronze_ornate",
    "traveler_cloak_wool",
    "marsh_peat_linen",
    "skald_plum_gold",
    "yann_whipstitch_coat",
    "yann_silver_beard",
    "weathered_wood",
    "carved_bone_antler",
    "forged_iron",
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

KATELL_CLIPS = ["IdleWarm", "IdleOminous", "TalkWarm"]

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

# Canonical `face_katell` UV coordinate constants (from board #8 UV guide)
# Blender/glTF UV: u left->right (viewer-left is Katell's Right = +x_r), v bottom->top
FACE_EYE_U_CENTER_RIGHT = 0.375  # viewer-left eye = Katell's right (+x_r)
FACE_EYE_U_CENTER_LEFT = 0.625   # viewer-right eye = Katell's left (-x_r)
FACE_EYE_V = 0.568
FACE_EYE_XR_UNSCALED = 0.0306    # exact k=4 / k=7 x_r at N=24 (head rx ~ 0.080)
FACE_Z_EYE_UNSCALED = 1.752
FACE_W_WORLD_UNSCALED = FACE_EYE_XR_UNSCALED * 2.0 / (FACE_EYE_U_CENTER_LEFT - FACE_EYE_U_CENTER_RIGHT)  # 0.2448
FACE_H_WORLD_UNSCALED = 0.256    # nose tip 1.713 -> v=0.416, mouth 1.685 -> v=0.306, chin 1.656 -> v=0.193, brow 1.773 -> v=0.650


# =============================================================================
# TEXTURE OPTIMIZATION & BLENDER 4.0 PBR MATERIAL FACTORY
# =============================================================================
def prepare_optimized_textures():
    """Stages Katell's 1024px PBR PNGs cleanly in TEX_OPT_DIR (lossless PNG to avoid
    double lossy compression before Blender encodes WEBP into the final GLB)."""
    os.makedirs(TEX_OPT_DIR, exist_ok=True)
    if not os.path.isdir(TEX_SRC_DIR):
        print(f"[WARN] Texture source dir missing: {TEX_SRC_DIR}")
        return {}

    tex_map = {}
    for fname in sorted(os.listdir(TEX_SRC_DIR)):
        if not fname.lower().endswith(".png") or fname.startswith("_"):
            continue
        src = os.path.join(TEX_SRC_DIR, fname)
        stem = fname[:-4]

        base_prefix = None
        if stem.endswith("_albedo"):
            base_prefix = stem[:-7]
            size, mode = ALBEDO_SIZE, "RGB"
        elif stem.endswith("_normal"):
            base_prefix = stem[:-7]
            size, mode = NORMAL_SIZE, "RGB"
        elif stem.endswith("_roughness"):
            base_prefix = stem[:-10]
            size, mode = ORM_SIZE, "L"
        elif stem.endswith("_metallic"):
            base_prefix = stem[:-9]
            size, mode = ORM_SIZE, "L"
        else:
            continue

        if base_prefix not in KATELL_TEX_STEMS:
            continue

        dst = os.path.join(TEX_OPT_DIR, stem + ".png")
        if HAS_PIL:
            need_gen = (not os.path.exists(dst)) or (os.path.getmtime(src) > os.path.getmtime(dst))
            if need_gen:
                img = Image.open(src).convert(mode)
                if img.size[0] != size or img.size[1] != size:
                    img = img.resize((size, size), Image.Resampling.LANCZOS)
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
    extension="REPEAT",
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
        tex_albedo.extension = extension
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
        tex_r.extension = extension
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
        tex_m.extension = extension
        tex_m.location = (-390, -280)
        links.new(mapping.outputs["Vector"], tex_m.inputs["Vector"])
        links.new(tex_m.outputs["Color"], bsdf.inputs["Metallic"])
    else:
        bsdf.inputs["Metallic"].default_value = max(0.0, metallic_val)

    # 4. Normal Map (preserve crisp painterly woven cloth, wood grain & portrait relief!)
    npref = normal_override_prefix if normal_override_prefix else tex_prefix
    norm_path = tex_map.get(f"{npref}_normal") if npref else None
    norm_img = _load_image_cached(norm_path, "Non-Color") if norm_path else None
    if norm_img is not None:
        tex_n = nodes.new("ShaderNodeTexImage")
        tex_n.image = norm_img
        tex_n.extension = extension
        tex_n.location = (-390, -540)
        links.new(mapping.outputs["Vector"], tex_n.inputs["Vector"])
        nmap = nodes.new("ShaderNodeNormalMap")
        nmap.location = (-70, -520)
        nmap.inputs["Strength"].default_value = normal_strength
        links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    # 5. Subtle Emissive (warm steeped herbal infusion inside clay draught cup)
    if emissive_color is not None and emissive_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (
            emissive_color[0], emissive_color[1], emissive_color[2], 1.0
        )
        bsdf.inputs["Emission Strength"].default_value = emissive_strength

    return mat


def build_katell_materials(tex_map):
    """Builds Katell la Guérisseuse's cohesive V9 Franco-Belgian 14th-century Breton palette."""
    return {
        # Dedicated 1024px painted portrait with edge-clamped normals (zero cartoon white eyes!)
        "katell_face": make_pbr_material(
            "Mat_KatellFace", tex_map, "face_katell",
            fallback_color=(0.24, 0.12, 0.08, 1.0),
            metallic_val=0.0, roughness_val=0.72, normal_strength=0.68,
            uv_scale=(1.0, 1.0), uv_offset=(0.0, 0.0),
            double_sided=False, extension="EXTEND",
        ),
        # Seamless color-matched skin for hands, ears, neck & jaw sides (matches face_katell cheek linear RGB!)
        "katell_skin": make_pbr_material(
            "Mat_KatellSkin", tex_map, "grizzled_skin_beard",
            fallback_color=(0.245, 0.128, 0.082, 1.0),
            use_solid_albedo=True,
            metallic_val=0.0, roughness_val=0.74, normal_strength=0.22,
            uv_scale=(1.4, 1.4),
        ),
        # Warm antique-parchment medieval Breton linen wimple & coiffe (calibrated darker so never blinding white!)
        "linen_coiffe": make_pbr_material(
            "Mat_KatellCoiffe", tex_map, "marsh_peat_linen",
            fallback_color=(0.295, 0.245, 0.188, 1.0),
            use_solid_albedo=True,
            metallic_val=0.0, roughness_val=0.90, normal_strength=0.72,
            uv_scale=(2.0, 0.50), uv_offset=(0.0, 0.40), double_sided=True,
        ),
        # Weathered coarse oatmeal-flax herbalist apron
        "linen_apron": make_pbr_material(
            "Mat_KatellApron", tex_map, "marsh_peat_linen",
            fallback_color=(0.220, 0.176, 0.132, 1.0),
            use_solid_albedo=True,
            metallic_val=0.0, roughness_val=0.93, normal_strength=0.92,
            uv_scale=(1.8, 0.50), uv_offset=(0.0, 0.40), double_sided=True,
        ),
        # Slightly darker linen for stitched apron pocket contrast
        "linen_pocket": make_pbr_material(
            "Mat_KatellApronPocket", tex_map, "marsh_peat_linen",
            fallback_color=(0.168, 0.130, 0.096, 1.0),
            use_solid_albedo=True,
            metallic_val=0.0, roughness_val=0.94, normal_strength=0.95,
            uv_scale=(2.2, 0.50), uv_offset=(0.0, 0.40), double_sided=True,
        ),
        # Thick dark moss-charcoal knitted wool shoulder shawl using V9 `traveler_cloak_wool`!
        # Oriented so v=0 fray & curved dip-pen drape folds land right at the lower shawl hem.
        "moss_shawl": make_pbr_material(
            "Mat_KatellMossShawl", tex_map, "traveler_cloak_wool",
            fallback_color=(0.11, 0.14, 0.11, 1.0),
            tint_color=(0.74, 0.88, 0.72), tint_fac=0.45,
            metallic_val=0.0, roughness_val=-1.0, normal_strength=1.12,
            uv_scale=(1.0, 1.0), uv_offset=(0.0, 0.0), double_sided=True,
        ),
        # Continuous dark-umber / desaturated plum-brown medieval wool gown (strictly above gold border!)
        "umber_gown": make_pbr_material(
            "Mat_KatellUmberGown", tex_map, "skald_plum_gold",
            fallback_color=(0.16, 0.12, 0.10, 1.0),
            tint_color=(0.62, 0.48, 0.36), tint_fac=0.66,
            metallic_val=0.0, roughness_val=0.88, normal_strength=0.94,
            uv_scale=(1.4, 0.56), uv_offset=(0.0, 0.35), double_sided=True,
        ),
        # Hand-whipstitched dark chestnut leather apothecary pouches, staff grip & peasant boots!
        "potion_leather": make_pbr_material(
            "Mat_KatellLeather", tex_map, "yann_whipstitch_coat",
            fallback_color=(0.15, 0.10, 0.07, 1.0),
            tint_color=(0.44, 0.30, 0.21), tint_fac=0.72,
            metallic_val=0.03, roughness_val=0.64, normal_strength=1.0,
            uv_scale=(1.8, 1.8),
        ),
        # Silver-grey parted hair wisps framing forehead & temples beneath coiffe
        "hair_silver": make_pbr_material(
            "Mat_KatellHairSilver", tex_map, "yann_silver_beard",
            fallback_color=(0.62, 0.63, 0.64, 1.0),
            tint_color=(0.86, 0.86, 0.84), tint_fac=0.35,
            metallic_val=0.0, roughness_val=0.80, normal_strength=0.95,
            uv_scale=(1.6, 1.4),
        ),
        # Ornate embossed bronze Celtic sun-wheel & triskelion brooch (`celtic_bronze_ornate` planar UV!)
        "brooch_ornate": make_pbr_material(
            "Mat_KatellBroochOrnate", tex_map, "celtic_bronze_ornate",
            fallback_color=(0.56, 0.42, 0.20, 1.0),
            metallic_val=-1.0, roughness_val=-1.0, normal_strength=1.05,
            uv_scale=(1.0, 1.0), uv_offset=(0.0, 0.0),
            double_sided=False, extension="EXTEND",
        ),
        # Tarnished antique bronze hardware (brooch rim/pin, pouch buckles, staff ferrule & rings)
        "tarnished_bronze": make_pbr_material(
            "Mat_KatellBronze", tex_map, None,
            fallback_color=(0.46, 0.34, 0.16, 1.0),
            metallic_val=0.84, roughness_val=0.38, normal_strength=0.65,
            normal_override_prefix="forged_iron",
        ),
        # Gnarled weathered ash walking stick (strictly inside bark region, zero barrel brass stripes!)
        "weathered_wood": make_pbr_material(
            "Mat_KatellAshWood", tex_map, "weathered_wood",
            fallback_color=(0.20, 0.14, 0.10, 1.0),
            metallic_val=0.0, roughness_val=0.82, normal_strength=1.05,
            uv_scale=(1.1, 0.56), uv_offset=(0.0, 0.22),
        ),
        # Twisted hemp rope waist-belt & herb twine
        "hemp_rope": make_pbr_material(
            "Mat_KatellHempRope", tex_map, "weathered_wood",
            fallback_color=(0.30, 0.24, 0.15, 1.0),
            use_solid_albedo=True,
            metallic_val=0.0, roughness_val=0.93, normal_strength=1.0,
            uv_scale=(2.2, 0.56), uv_offset=(0.0, 0.22),
        ),
        # Dried sage & mugwort herb stems/leaves
        "dried_herbs": make_pbr_material(
            "Mat_KatellHerbs", tex_map, "marsh_peat_linen",
            fallback_color=(0.17, 0.24, 0.14, 1.0),
            use_solid_albedo=True,
            metallic_val=0.0, roughness_val=0.92, normal_strength=0.95,
            uv_scale=(2.2, 0.50), uv_offset=(0.0, 0.40),
            double_sided=True,
        ),
        # Dried Breton purple heather blossoms bundled at waist, apron & staff
        "dried_heather": make_pbr_material(
            "Mat_KatellHeather", tex_map, "marsh_peat_linen",
            fallback_color=(0.34, 0.19, 0.30, 1.0),
            use_solid_albedo=True,
            metallic_val=0.0, roughness_val=0.90, normal_strength=0.85,
            uv_scale=(2.4, 0.50), uv_offset=(0.0, 0.40),
        ),
        # Hand-thrown dark Breton stoneware clay herbal draught cup & salve phial
        "dark_clay": make_pbr_material(
            "Mat_KatellClayCup", tex_map, "carved_bone_antler",
            fallback_color=(0.16, 0.11, 0.08, 1.0),
            tint_color=(0.32, 0.22, 0.16), tint_fac=0.88,
            metallic_val=0.05, roughness_val=0.52, normal_strength=0.45,
            uv_scale=(1.4, 1.4),
        ),
        # Warm steeped glowing herbal infusion inside clay draught cup
        "herbal_broth": make_pbr_material(
            "Mat_KatellHerbalBroth", tex_map, None,
            fallback_color=(0.32, 0.55, 0.26, 1.0),
            metallic_val=0.0, roughness_val=0.20,
            emissive_color=(0.48, 0.80, 0.34), emissive_strength=0.92,
            use_vcol_ao=False,
        ),
        # Carved Breton bone charm tied onto staff crook
        "carved_bone": make_pbr_material(
            "Mat_KatellBoneCharm", tex_map, "carved_bone_antler",
            fallback_color=(0.50, 0.45, 0.37, 1.0),
            metallic_val=0.0, roughness_val=0.70, normal_strength=0.95,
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

    # Relaxed 35-deg A-pose arms for pinch-free cup cradling & staff gripping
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
        ao = 0.96
        if nbr_cnt[i] > 0:
            lap = (nbr_sum[i] / nbr_cnt[i]) - v.co
            concavity = lap.dot(v.normal)
            if concavity > 0.0:
                ao -= min(0.28, concavity * 24.0)
            else:
                ao += min(0.04, -concavity * 8.0)
        if v.normal.z < -0.2:
            ao -= (-v.normal.z - 0.2) * 0.12
        if ao_bias_fn is not None:
            ao *= ao_bias_fn(v.co, v.normal)
        vert_ao[i] = max(0.32, min(1.0, ao))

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
            if y_f < -0.10 * s and z < z_chest + 0.02 * s:
                raw = smooth_chain(p, ["Chest", "CloakTop", "CloakMid", "CloakHem"], falloff=0.18)
            else:
                raw = smooth_chain(p, ["Spine1", "Chest", "Neck"], falloff=0.12)
                if abs(x_r) > 0.11 * s and z > z_chest - 0.12 * s:
                    tag = "R" if x_r >= 0 else "L"
                    raw[f"Shoulder_{tag}"] = 1.05 * min(1.0, (abs(x_r) - 0.11 * s) / (0.09 * s))
                    if abs(x_r) > 0.18 * s and z < z_chest + 0.08 * s:
                        raw[f"UpperArm_{tag}"] = 1.15 * min(1.0, (abs(x_r) - 0.18 * s) / (0.08 * s))
        elif domain == "COIFFE":
            raw = smooth_chain(p, ["Chest", "Neck", "Head"], falloff=0.10)
            if z > z_head + 0.02 * s:
                raw["Head"] = raw.get("Head", 0.0) + 6.5
            elif z < z_neck - 0.02 * s:
                raw["Chest"] = raw.get("Chest", 0.0) + 5.0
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
            d_arm_r = min(_point_seg_dist_t(p, *segs[b])[0] for b in ("UpperArm_R", "ForeArm_R", "Hand_R"))
            d_arm_l = min(_point_seg_dist_t(p, *segs[b])[0] for b in ("UpperArm_L", "ForeArm_L", "Hand_L"))
            is_arm_r = (x_r > ua_x_abs * 0.85) and (z > 0.76 * s) and (d_arm_r < 0.13 * s)
            is_arm_l = (x_r < -ua_x_abs * 0.85) and (z > 0.76 * s) and (d_arm_l < 0.13 * s)
            if is_arm_r:
                d_hand = _point_seg_dist_t(p, *segs["Hand_R"])[0]
                if d_hand < 0.095 * s and (p - joints["ha_R"]).dot((joints["ha_tip_R"] - joints["ha_R"]).normalized()) > -0.01 * s:
                    raw = {"Hand_R": 1.0}
                else:
                    raw = smooth_chain(p, ["Chest", "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R"], falloff=0.09)
                    if x_r > ua_x_abs + 0.04 * s:
                        raw.pop("Chest", None)
            elif is_arm_l:
                d_hand = _point_seg_dist_t(p, *segs["Hand_L"])[0]
                if d_hand < 0.095 * s and (p - joints["ha_L"]).dot((joints["ha_tip_L"] - joints["ha_L"]).normalized()) > -0.01 * s:
                    raw = {"Hand_L": 1.0}
                else:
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
                if z > z_head + 0.01 * s:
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


def _add_tube_to_bm(bm, points, radii, n_seg=8, oval_b=1.0, mat_index=0, cap_start=True, cap_end=True, twist_rate=0.0, flute_amp=0.0, flute_freq=4, uv_layer=None, uv_v_scale=1.0):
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
        v0, v1 = (i / max(1, n_pts - 1)) * uv_v_scale, ((i + 1) / max(1, n_pts - 1)) * uv_v_scale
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
# 1. CONTINUOUS 24-SEGMENT SUBSURF BODY + SCULPTED `face_katell` PORTRAIT HEAD
# =============================================================================
def _face_uv_from_co(co, s, rgt):
    """Exact calibrated UV projection matching board #8 canonical `face_katell` guide."""
    x_r = co.x * rgt
    u = 0.5 - x_r / (FACE_W_WORLD_UNSCALED * s)
    v = FACE_EYE_V + (co.z - FACE_Z_EYE_UNSCALED * s) / (FACE_H_WORLD_UNSCALED * s)
    return (max(0.02, min(0.98, u)), max(0.02, min(0.98, v)))


def _cup_profile_radius(h_u):
    pts = [
        (0.000, 0.032), (0.012, 0.047), (0.030, 0.056),
        (0.045, 0.059), (0.062, 0.061), (0.080, 0.059),
        (0.096, 0.055), (0.108, 0.060),
    ]
    if h_u <= pts[0][0]:
        return pts[0][1]
    for i in range(len(pts) - 1):
        h0, r0 = pts[i]
        h1, r1 = pts[i + 1]
        if h0 <= h_u <= h1:
            t = (h_u - h0) / max(1e-6, h1 - h0)
            return r0 + (r1 - r0) * t
    return pts[-1][1]


def _add_sculpted_five_finger_hand(bm, p_wrist, p_tip, f_v, u_v, tang, side, s, lr, mat_skin, uv_layer, hand_ctx, fwd, rgt):
    """Builds a lush anatomical sculpted palm + opposable thumb + 4 individually curved
    fingers directly in exact IdleWarm world prop space, then transforms cleanly back
    around `Hand_R` / `Hand_L` so the fingers physically hug the clay cup and ash staff
    with zero gap, zero clipping, and zero drift across all 3 animation clips!"""
    tag = "R" if side > 0 else "L"
    R_d = hand_ctx[f"R_delta_{tag}"]
    R_inv = R_d.transposed()
    ha_idle = hand_ctx[f"ha_{tag}_idle"]
    ha_rest = p_wrist

    def to_rest(p_idle):
        return R_inv @ (p_idle - ha_idle) + ha_rest

    if side > 0:
        # RIGHT HAND: Warmly cradles the rounded stoneware clay cup from beneath & front!
        cup_b = hand_ctx["cup_base_idle"]
        F_w = Vector((0.0, fwd, 0.0))
        R_w = Vector((rgt, 0.0, 0.0))
        U_w = Vector((0.0, 0.0, 1.0))

        # Sculpted fleshy palm bridging wrist right under the foot of the stoneware cup
        p_palm_pts = _catmull_rom_sample([
            ha_idle - U_w * (0.006 * s),
            ha_idle.lerp(cup_b - U_w * (0.010 * s), 0.52),
            cup_b - U_w * (0.011 * s) + F_w * (0.006 * s),
        ], 5)
        palm_rads = [0.025 * s, 0.032 * s, 0.034 * s, 0.032 * s, 0.028 * s]
        _add_tube_to_bm(bm, [to_rest(p) for p in p_palm_pts], palm_rads, n_seg=8, oval_b=0.62, mat_index=mat_skin, uv_layer=uv_layer)

        # 4 sculpted rounded fingers fanning under cup foot & curling snugly UP the front/inner belly!
        # Azimuth: 0° = +F_w (front toward player), -90° = -R_w (inner-left side)
        finger_specs = [
            # (az_deg, h_tip_u, r_base, r_tip)
            (-8.0,  0.056, 0.0112, 0.0080),   # index (front)
            (-36.0, 0.062, 0.0118, 0.0084),   # middle (front-inner)
            (-64.0, 0.054, 0.0112, 0.0079),   # ring (inner)
            (-92.0, 0.043, 0.0098, 0.0072),   # pinky (inner curve)
        ]
        for az_deg, h_tip_u, rb, rt in finger_specs:
            az = math.radians(az_deg)
            rad_dir = (F_w * math.cos(az) + R_w * math.sin(az)).normalized()
            p0 = cup_b - U_w * (0.010 * s) + rad_dir * (0.018 * s)
            p1 = cup_b + U_w * (0.001 * s) + rad_dir * ((_cup_profile_radius(0.004) + rb * 0.62) * s)
            p2 = cup_b + U_w * (h_tip_u * 0.52 * s) + rad_dir * ((_cup_profile_radius(h_tip_u * 0.52) + rb * 0.52) * s)
            p3 = cup_b + U_w * (h_tip_u * s) + rad_dir * ((_cup_profile_radius(h_tip_u) + rt * 0.52) * s)
            pts_idle = _catmull_rom_sample([p0, p1, p2, p3], 7)
            rads = [(rb + (rt - rb) * (i / 6.0)) * s for i in range(7)]
            _add_tube_to_bm(bm, [to_rest(p) for p in pts_idle], rads, n_seg=6, mat_index=mat_skin, uv_layer=uv_layer)

        # Opposable thumb wrapping gently upward along back-outer curve (opposite fingers, clear of handle!)
        th_az = math.radians(118.0)
        th_dir = (F_w * math.cos(th_az) + R_w * math.sin(th_az)).normalized()
        t0 = ha_idle + R_w * (0.014 * s) + U_w * (0.000 * s)
        t1 = cup_b + U_w * (0.006 * s) + th_dir * ((_cup_profile_radius(0.006) + 0.008) * s)
        t2 = cup_b + U_w * (0.030 * s) + th_dir * ((_cup_profile_radius(0.030) + 0.007) * s)
        t3 = cup_b + U_w * (0.050 * s) + th_dir * ((_cup_profile_radius(0.050) + 0.006) * s)
        _add_tube_to_bm(bm, [to_rest(p) for p in _catmull_rom_sample([t0, t1, t2, t3], 7)], [(0.0128 - 0.0036 * (i / 6.0)) * s for i in range(7)], n_seg=6, mat_index=mat_skin, uv_layer=uv_layer)
    else:
        # LEFT HAND: Firm warm older herbalist's grip wrapped tightly around the ash staff leather grip!
        st_grip = hand_ctx["staff_grip_idle"]
        st_up = hand_ctx["staff_up_idle"]
        # Radial basis perpendicular to staff shaft
        F_w = Vector((0.0, fwd, 0.0))
        st_fwd = (F_w - st_up * F_w.dot(st_up)).normalized()
        st_in = (Vector((rgt, 0.0, 0.0)) - st_up * Vector((rgt, 0.0, 0.0)).dot(st_up)).normalized()  # toward Katell's body
        st_out = -st_in
        r_grip = 0.020 * s

        # Palm wrapping smoothly across back-inner half of leather grip from wrist
        p_palm_pts = _catmull_rom_sample([
            ha_idle,
            ha_idle.lerp(st_grip + st_in * (r_grip + 0.011 * s) - st_fwd * (0.012 * s), 0.55),
            st_grip + st_out * (0.004 * s) - st_fwd * (r_grip + 0.010 * s),
        ], 5)
        _add_tube_to_bm(bm, [to_rest(p) for p in p_palm_pts], [0.024 * s, 0.030 * s, 0.032 * s, 0.029 * s, 0.024 * s], n_seg=8, oval_b=0.60, mat_index=mat_skin, uv_layer=uv_layer)

        # 4 rounded fingers stacked along staff shaft wrapping tightly across outer & front faces!
        for dh, rb, rt in (
            (0.028, 0.0110, 0.0082),   # index (top)
            (0.009, 0.0114, 0.0084),   # middle
            (-0.010, 0.0108, 0.0080),  # ring
            (-0.027, 0.0096, 0.0072),  # pinky (bottom)
        ):
            c_h = st_grip + st_up * (dh * s)
            arc_pts = []
            for k in range(6):
                # Sweep from back-outer (-70°) through outer (0°) and front (+90°) to inner-front (+145°)!
                ang = math.radians(-70.0 + k * (215.0 / 5.0))
                dir_a = (st_out * math.cos(ang) + st_fwd * math.sin(ang)).normalized()
                rf = rb + (rt - rb) * (k / 5.0)
                arc_pts.append(c_h + dir_a * (r_grip + rf * 0.65 * s))
            _add_tube_to_bm(bm, [to_rest(p) for p in arc_pts], [(rb + (rt - rb) * (i / 5.0)) * s for i in range(6)], n_seg=6, mat_index=mat_skin, uv_layer=uv_layer)

        # Opposable thumb locking cleanly opposite the fingers along inner-front!
        th_pts = []
        for k in range(6):
            ang = math.radians(-115.0 - k * (110.0 / 5.0))
            dir_a = (st_out * math.cos(ang) + st_fwd * math.sin(ang)).normalized()
            c_h = st_grip + st_up * ((0.016 + k * 0.0038) * s)
            rf = 0.0124 - 0.0034 * (k / 5.0)
            th_pts.append(c_h + dir_a * (r_grip + rf * 0.65 * s))
        _add_tube_to_bm(bm, [to_rest(p) for p in th_pts], [(0.0124 - 0.0034 * (i / 5.0)) * s for i in range(6)], n_seg=6, mat_index=mat_skin, uv_layer=uv_layer)


def build_katell_body(spec, joints, mats, hand_ctx):
    """Single 24-segment manifold SubSurf humanoid body with sculpted older Breton portrait
    UV-mapped directly onto `face_katell`, sculpted ears, articulated 5-fingered hands,
    gown sleeves, linen cuffs, and grounded medieval leather boots at Z=0."""
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    sw, cw, cd, ww, hw, lr, hs = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["limb_r"], spec["head_scale"],
    )

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    # 0: gown/sleeves, 1: boots, 2: skin (neck/ears/hands/back head), 3: sleeve linen cuff, 4: dedicated face_katell!
    MAT_GOWN, MAT_BOOT, MAT_SKIN, MAT_CUFF, MAT_FACE = 0, 1, 2, 3, 4

    N = 24
    torso_stations = [
        (0.905, 0.165 * hw, 0.112 * cd, 0.125 * cd, 0.000, "pelvis_bot", MAT_GOWN),
        (0.975, 0.168 * hw, 0.114 * cd, 0.126 * cd, 0.000, "pelvis_top", MAT_GOWN),
        (1.075, 0.140 * ww, 0.104 * cd, 0.102 * cd, 0.003, "waist",      MAT_GOWN),
        (1.190, 0.160 * cw, 0.122 * cd, 0.114 * cd, 0.004, "rib_low",    MAT_GOWN),
        (1.305, 0.180 * cw, 0.138 * cd, 0.122 * cd, 0.002, "chest_low",  MAT_GOWN),
        (1.410, 0.196 * sw, 0.126 * cd, 0.120 * cd, -0.004, "chest_mid", MAT_GOWN),
        (1.492, 0.182 * sw, 0.100 * cd, 0.104 * cd, -0.005, "sh_top",    MAT_GOWN),
        (1.542, 0.062 * hs, 0.058 * hs, 0.062 * hs, -0.002, "neck_base", MAT_SKIN),
        (1.592, 0.053 * hs, 0.051 * hs, 0.055 * hs, 0.004, "neck_top",   MAT_SKIN),
        # High-precision sculpted Breton healer's head matching #8 `face_katell` landmarks!
        (1.622, 0.054 * hs, 0.072 * hs, 0.058 * hs, 0.011, "jaw_under",  MAT_SKIN),
        (1.640, 0.060 * hs, 0.088 * hs, 0.066 * hs, 0.014, "chin_bot",   MAT_SKIN),
        (1.656, 0.066 * hs, 0.095 * hs, 0.074 * hs, 0.015, "chin_boss",  MAT_SKIN),
        (1.672, 0.073 * hs, 0.098 * hs, 0.082 * hs, 0.014, "labio",      MAT_SKIN),
        (1.685, 0.076 * hs, 0.101 * hs, 0.088 * hs, 0.014, "lips",       MAT_SKIN),
        (1.698, 0.079 * hs, 0.101 * hs, 0.092 * hs, 0.013, "philtrum",   MAT_SKIN),
        (1.713, 0.081 * hs, 0.102 * hs, 0.097 * hs, 0.012, "nose_tip",   MAT_SKIN),
        (1.732, 0.082 * hs, 0.101 * hs, 0.102 * hs, 0.011, "cheek",      MAT_SKIN),
        (1.752, 0.082 * hs, 0.098 * hs, 0.106 * hs, 0.010, "eyes",       MAT_SKIN),
        (1.773, 0.082 * hs, 0.100 * hs, 0.106 * hs, 0.009, "brow",       MAT_SKIN),
        (1.798, 0.080 * hs, 0.097 * hs, 0.103 * hs, 0.007, "forehead",   MAT_SKIN),
        (1.824, 0.071 * hs, 0.086 * hs, 0.093 * hs, 0.005, "crown_lo",   MAT_SKIN),
        (1.846, 0.052 * hs, 0.062 * hs, 0.068 * hs, 0.003, "crown_mid",  MAT_SKIN),
        (1.860, 0.025 * hs, 0.028 * hs, 0.032 * hs, 0.002, "crown_top",  MAT_SKIN),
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
            # Sculpt anatomical portrait contours directly in the continuous quad mesh!
            if tag == "chin_bot" and sa > 0.65:
                y += 0.007 * hs * s * fwd * (sa ** 2)
                if abs(ca) < 0.25:
                    x *= 0.86
            elif tag == "chin_boss" and sa > 0.62:
                y += 0.011 * hs * s * fwd * (sa ** 2.2)
                if abs(ca) < 0.26:
                    x *= 0.90
            elif tag == "labio" and sa > 0.72:
                if abs(ca) < 0.28:
                    y -= 0.004 * hs * s * fwd  # soft labiomental crease below lower lip
            elif tag == "lips" and sa > 0.72:
                if abs(ca) < 0.26:
                    y += 0.008 * hs * s * fwd  # gentle warm sculpted lips
                elif 0.26 <= abs(ca) < 0.45:
                    y -= 0.002 * hs * s * fwd  # soft smile corner dimples
            elif tag == "philtrum" and sa > 0.75:
                if abs(ca) < 0.20:
                    y += 0.004 * hs * s * fwd
            elif tag == "nose_tip":
                if sa > 0.88 and abs(ca) < 0.20:
                    # Sculpted gentle nose tip (k=5, k=6) + slight inward bridge pinch!
                    x *= 0.74
                    y += 0.023 * hs * s * fwd
                elif sa > 0.72 and 0.22 <= abs(ca) < 0.48:
                    # Outer nose wings transitioning gracefully into warm older cheeks
                    y += 0.009 * hs * s * fwd
            elif tag == "cheek":
                if sa > 0.88 and abs(ca) < 0.20:
                    x *= 0.78
                    y += 0.017 * hs * s * fwd  # mid nose bridge
                elif sa > 0.50 and 0.34 <= abs(ca) <= 0.78:
                    x *= 1.045
                    y += 0.007 * hs * s * fwd  # gentle warm cheekbones
            elif tag == "eyes":
                if sa > 0.88 and abs(ca) < 0.20:
                    x *= 0.80
                    y += 0.012 * hs * s * fwd  # nasal root
                elif sa > 0.65 and 0.28 <= abs(ca) <= 0.52:
                    y -= 0.011 * hs * s * fwd  # gentle orbital hollow (k=4, k=7 exact!)
                elif sa > 0.52 and 0.52 < abs(ca) <= 0.72:
                    y -= 0.004 * hs * s * fwd
            elif tag == "brow":
                if sa > 0.62:
                    y += 0.008 * hs * s * fwd * (sa ** 1.4)  # gentle brow ridge framing eyes
                elif sa < -0.5:
                    y -= 0.008 * hs * s * fwd
            elif tag == "forehead" and sa < -0.45:
                y -= 0.010 * hs * s * fwd
            ring.append(bm.verts.new((x, y, z)))
        torso_rings.append(ring)

    torso_faces = {}
    for i in range(len(torso_rings) - 1):
        r0, r1 = torso_rings[i], torso_rings[i + 1]
        st_lo, st_hi = torso_stations[i], torso_stations[i + 1]
        mi_base = st_hi[6]
        v0, v1 = i / (len(torso_rings) - 1), (i + 1) / (len(torso_rings) - 1)
        is_face_band = (1.622 <= st_lo[0] and st_hi[0] <= 1.825)
        for k in range(N):
            kn = (k + 1) % N
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.smooth = True
            # Assign dedicated `face_katell` portrait material across the full front hemisphere (k=0..10)!
            if is_face_band and (0 <= k <= 10):
                f.material_index = MAT_FACE
                for lp in f.loops:
                    lp[uv_layer].uv = _face_uv_from_co(lp.vert.co, s, rgt)
            else:
                f.material_index = mi_base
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

    # Sculpted ears tucked subtly beside temples (partially peeking beneath silver hair/coiffe)
    for side in (-1.0, 1.0):
        sx = side * rgt
        ear_m = (
            Matrix.Translation((sx * 0.080 * hs * s, -0.004 * fwd * s, 1.734 * s))
            @ Euler((0.0, 0.0, sx * -0.22)).to_matrix().to_4x4()
            @ Matrix.Diagonal((0.36, 0.72, 1.38, 1.0))
        )
        ret_ear = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.017 * hs * s, matrix=ear_m)
        for v in ret_ear["verts"]:
            for f in v.link_faces:
                f.material_index = MAT_SKIN
                f.smooth = True

    # Seamless 14-vertex Crotch Saddle + Continuous Legs & Sturdy Peasant Boots at Z = 0.000!
    pb = torso_rings[0]
    zc = 0.845 * s
    c1R = bm.verts.new((0.016 * rgt * s, 0.030 * fwd * s, zc))
    c1L = bm.verts.new((-0.016 * rgt * s, 0.030 * fwd * s, zc))
    c2R = bm.verts.new((0.016 * rgt * s, -0.030 * fwd * s, zc))
    c2L = bm.verts.new((-0.016 * rgt * s, -0.030 * fwd * s, zc))
    for q in ((pb[5], pb[6], c1L, c1R), (c1R, c1L, c2L, c2R), (c2R, c2L, pb[17], pb[18])):
        f = bm.faces.new(q)
        f.material_index = MAT_GOWN
        f.smooth = True

    leg_r_top = [pb[18], pb[19], pb[20], pb[21], pb[22], pb[23], pb[0], pb[1], pb[2], pb[3], pb[4], pb[5], c1R, c2R]
    leg_l_top = [pb[6], pb[7], pb[8], pb[9], pb[10], pb[11], pb[12], pb[13], pb[14], pb[15], pb[16], pb[17], c2L, c1L]

    def build_leg(start_loop, side):
        n_l = len(start_loop)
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
            f.material_index = MAT_BOOT
            f.smooth = True

    build_leg(leg_r_top, +1.0)
    build_leg(leg_l_top, -1.0)

    # Seamless 12-vertex Shoulder T-Branch -> Gown Sleeves -> Linen Cuffs -> 5-Fingered Hands!
    def build_arm(side):
        tag = "R" if side > 0 else "L"
        r_bot, r_mid, r_top = torso_rings[4], torso_rings[5], torso_rings[6]
        if side > 0:
            patch_cols = [22, 23, 0, 1]
            loop0 = [
                r_bot[22], r_bot[23], r_bot[0], r_bot[1], r_bot[2],
                r_mid[2], r_top[2], r_top[1], r_top[0], r_top[23], r_top[22], r_mid[22],
            ]
        else:
            patch_cols = [10, 11, 12, 13]
            loop0 = [
                r_bot[10], r_bot[11], r_bot[12], r_bot[13], r_bot[14],
                r_mid[14], r_top[14], r_top[13], r_top[12], r_top[11], r_top[10], r_mid[10],
            ]

        n_l = len(loop0)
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
        c0 = sum((v.co for v in loop0), Vector((0, 0, 0))) / n_l
        loop_angles = [math.atan2((v.co - c0).dot(up_vec), (v.co - c0).dot(fwd_vec)) for v in loop0]

        arm_stations = [
            (p_ua.lerp(p_fa, 0.14), 0.062 * lr, 0.066 * lr, MAT_GOWN, "deltoid"),
            (p_ua.lerp(p_fa, 0.46), 0.055 * lr, 0.057 * lr, MAT_GOWN, "bicep"),
            (p_ua.lerp(p_fa, 0.85), 0.051 * lr, 0.053 * lr, MAT_GOWN, "elb_hi"),
            (p_fa,                  0.049 * lr, 0.051 * lr, MAT_GOWN, "elb_mid"),
            (p_fa.lerp(p_ha, 0.25), 0.051 * lr, 0.049 * lr, MAT_GOWN, "fore_hi"),
            (p_fa.lerp(p_ha, 0.72), 0.047 * lr, 0.045 * lr, MAT_GOWN, "fore_lo"),
            (p_fa.lerp(p_ha, 0.87), 0.051 * lr, 0.048 * lr, MAT_CUFF, "linen_cuff"),
            (p_ha,                  0.028 * lr, 0.022 * lr, MAT_SKIN, "wrist"),
        ]

        prev = loop0
        wrist_frame = None
        for si, (pt, rfu, ruu, mi, st_tag) in enumerate(arm_stations):
            next_pt = p_tip if si == len(arm_stations) - 1 else arm_stations[si + 1][0]
            prev_pt = p_ua if si == 0 else arm_stations[si - 1][0]
            tang = (next_pt - prev_pt).normalized()
            f_v = (fwd_vec - tang * fwd_vec.dot(tang)).normalized()
            u_v = f_v.cross(tang).normalized()
            if u_v.z < 0:
                u_v = -u_v
            cur = [bm.verts.new(pt + f_v * (math.cos(a) * rfu * s) + u_v * (math.sin(a) * ruu * s)) for a in loop_angles]
            if st_tag == "wrist":
                wrist_frame = (pt, f_v, u_v, tang)
            v0, v1 = si / len(arm_stations), (si + 1) / len(arm_stations)
            for k in range(n_l):
                kn = (k + 1) % n_l
                f = bm.faces.new((prev[k], prev[kn], cur[kn], cur[k]))
                f.material_index = mi
                f.smooth = True
                f.loops[0][uv_layer].uv = (k / n_l, v0 * 0.92)
                f.loops[1][uv_layer].uv = ((k + 1) / n_l, v0 * 0.92)
                f.loops[2][uv_layer].uv = ((k + 1) / n_l, v1 * 0.92)
                f.loops[3][uv_layer].uv = (k / n_l, v1 * 0.92)
            prev = cur

        # Close wrist stump cleanly under sculpted 5-fingered hand
        wrist_c = bm.verts.new(arm_stations[-1][0] + wrist_frame[3] * (0.008 * s))
        for k in range(n_l):
            f = bm.faces.new((prev[k], prev[(k + 1) % n_l], wrist_c))
            f.material_index = MAT_SKIN
            f.smooth = True

        # Replace V8 mittens with exact IdleWarm prop-space sculpted 5-fingered hands!
        pt_w, f_v, u_v, tang = wrist_frame
        _add_sculpted_five_finger_hand(
            bm, pt_w, p_tip, f_v, u_v, tang, side, s, lr, MAT_SKIN, uv_layer,
            hand_ctx, fwd, rgt,
        )

    build_arm(+1.0)
    build_arm(-1.0)

    def body_ao_bias(co, normal):
        mult = 1.0
        # Gentle subtle orbital shading ONLY (face_katell texture already carries warm portrait depth!)
        if 1.735 * s < co.z < 1.780 * s and co.y * fwd > 0.060 * s:
            eye_bell = math.exp(-((co.z - 1.754 * s) / (0.022 * s)) ** 2)
            mult *= (1.0 - 0.08 * eye_bell)
        # Keep lower chin/throat softly shaded inside wimple
        if 1.54 * s < co.z < 1.645 * s and normal.z < 0.0:
            mult *= 0.90
        if co.z < 0.10 * s:
            mult *= 0.78 + 0.22 * (co.z / (0.10 * s))
        return mult

    return finalize_mesh_object(
        "Katell_BodyMesh", bm,
        [mats["umber_gown"], mats["potion_leather"], mats["katell_skin"], mats["linen_coiffe"], mats["katell_face"]],
        subsurf_levels=1, solidify_thickness=0.0, ao_bias_fn=body_ao_bias,
    )


# =============================================================================
# 2. KATELL'S SIGNATURE 14th-CENTURY BRETON HERBALIST GARMENTS & PROPS
# =============================================================================
def compute_hand_ctx(arm_obj, joints):
    """Computes exact IdleWarm frame-1 hand/prop transforms so sculpted 5-fingered hands,
    stoneware cup, and upright ash walking stick align to 0.0 mm across all 3 clips."""
    s = joints["s"]
    fwd = joints["fwd"]
    rgt = joints["rgt"]
    ph_ref = PoseHelper(arm_obj, joints)
    ph_ref.reset()
    ph_ref.torso("Hips", lean_fwd=0.02, turn_left=0.03)
    ph_ref.torso("Spine", lean_fwd=0.025)
    ph_ref.torso("Spine1", lean_fwd=0.025)
    ph_ref.torso("Chest", lean_fwd=0.015, turn_left=-0.02)
    ph_ref.limb("Shoulder_L", abduct_out=-0.03)
    ph_ref.limb("UpperArm_L", swing_fwd=0.22, abduct_out=-0.40)
    ph_ref.limb("ForeArm_L", swing_fwd=0.52)
    ph_ref.limb("Shoulder_R", abduct_out=-0.02)
    ph_ref.limb("UpperArm_R", swing_fwd=0.35, abduct_out=-0.42, twist_in=0.20)
    ph_ref.limb("ForeArm_R", swing_fwd=0.76)
    bpy.context.view_layer.update()

    pb_hl = arm_obj.pose.bones["Hand_L"]
    pb_hr = arm_obj.pose.bones["Hand_R"]
    R_delta_L = (pb_hl.matrix.to_3x3() @ pb_hl.bone.matrix_local.to_3x3().transposed()).normalized()
    R_delta_R = (pb_hr.matrix.to_3x3() @ pb_hr.bone.matrix_local.to_3x3().transposed()).normalized()
    ha_L_idle = (arm_obj.matrix_world @ pb_hl.matrix).translation.copy()
    ha_R_idle = (arm_obj.matrix_world @ pb_hr.matrix).translation.copy()

    grip_r_rest = joints["weapon_socket"]
    cup_up_rest = (R_delta_R.transposed() @ Vector((0.0, 0.0, 1.0))).normalized()
    cup_base_rest = grip_r_rest + cup_up_rest * (0.016 * s)
    cup_base_idle = R_delta_R @ (cup_base_rest - joints["ha_R"]) + ha_R_idle

    grip_l_rest = joints["ha_L"].lerp(joints["ha_tip_L"], 0.44)
    staff_up_idle = Vector((-0.03 * rgt, 0.04 * fwd, 1.0)).normalized()
    staff_grip_idle = R_delta_L @ (grip_l_rest - joints["ha_L"]) + ha_L_idle

    ph_ref.reset()
    bpy.context.view_layer.update()
    return {
        "R_delta_L": R_delta_L,
        "R_delta_R": R_delta_R,
        "ha_L_idle": ha_L_idle,
        "ha_R_idle": ha_R_idle,
        "cup_up_rest": cup_up_rest,
        "cup_base_rest": cup_base_rest,
        "cup_base_idle": cup_base_idle,
        "staff_up_idle": staff_up_idle,
        "staff_grip_idle": staff_grip_idle,
    }


def equip_katell(spec, joints, mats, arm_obj, hand_ctx):
    s = joints["s"]
    fwd = joints["fwd"]  # -1.0
    rgt = joints["rgt"]  # -1.0
    sw, cw, cd, ww, hw, hs = (
        spec["shoulder_w"], spec["chest_w"], spec["chest_d"],
        spec["waist_w"], spec["hip_w"], spec["head_scale"],
    )

    R_delta_L = hand_ctx["R_delta_L"]
    R_delta_R = hand_ctx["R_delta_R"]
    hand_L_idle_pos = hand_ctx["ha_L_idle"]

    # -------------------------------------------------------------------------
    # A. SOFT LAYERED SILVER-GREY HAIR FRAMING FOREHEAD & TEMPLES UNDER COIFFE!
    #    (Sweeps cleanly from crown part past temples with ZERO dark forehead gap!)
    # -------------------------------------------------------------------------
    bm_hr = bmesh.new()
    uv_hr = bm_hr.loops.layers.uv.new("UVMap")
    for side in (-1.0, 1.0):
        sx = side * rgt
        for w_i in range(6):
            dt = w_i * 0.0052
            rad_h = (0.014 - w_i * 0.0011) * s
            # Slight overlap across center part (-0.006) eliminates center seam line!
            x_part = -0.006 if w_i == 0 else (-0.002 + w_i * 0.0038)
            z_off = 0.004 - w_i * 0.0042
            w_pts = _catmull_rom_sample([
                (sx * x_part * hs * s,                    (0.088 - dt * 0.8) * hs * fwd * s, (1.832 + z_off) * s),
                (sx * (0.032 + w_i * 0.005) * hs * s,     (0.090 - dt * 1.0) * hs * fwd * s, (1.816 + z_off) * s),
                (sx * (0.068 + w_i * 0.004) * hs * s,     (0.065 - dt * 1.1) * hs * fwd * s, (1.792 + z_off * 1.2) * s),
                (sx * (0.084 + w_i * 0.002) * hs * s,     (0.024 - dt * 1.1) * hs * fwd * s, (1.745 + z_off) * s),
                (sx * (0.080 + w_i * 0.001) * hs * s,     (-0.024 - dt) * hs * fwd * s,      (1.690 + z_off) * s),
            ], 10)
            _add_tube_to_bm(
                bm_hr, w_pts,
                [rad_h * (1.0 - 0.30 * (k / 9.0)) for k in range(10)],
                n_seg=6, oval_b=0.45, mat_index=0, uv_layer=uv_hr, uv_v_scale=1.6,
            )
    hair_obj = finalize_mesh_object("Katell_SilverHairWisps", bm_hr, [mats["hair_silver"]], subsurf_levels=1, uv_mode="box")
    bind_and_weight_mesh(hair_obj, arm_obj, joints, rigid_bone="Head")

    # -------------------------------------------------------------------------
    # B. SOFT CLOSE-FITTING 14th-CENTURY BRETON LINEN WIMPLE & ROUNDED COIFFE VEIL!
    #    (Tucks cleanly INSIDE shawl collar -> zero peeking skin & zero brooch poke!)
    # -------------------------------------------------------------------------
    bm_cf = bmesh.new()
    uv_cf = bm_cf.loops.layers.uv.new("UVMap")

    wimple_stations = [
        (1.460, 0.156 * hs, 0.118 * hs, 0.114 * hs, 0.002),
        (1.502, 0.128 * hs, 0.098 * hs, 0.096 * hs, 0.004),
        (1.545, 0.078 * hs, 0.072 * hs, 0.068 * hs, 0.006),
        (1.588, 0.067 * hs, 0.065 * hs, 0.063 * hs, 0.008),
        (1.622, 0.073 * hs, 0.070 * hs, 0.068 * hs, 0.010),
        (1.652, 0.080 * hs, 0.067 * hs, 0.072 * hs, 0.006),
    ]
    n_wc = 26
    w_rings = []
    for si, (zu, rxu, ryfu, rybu, yo) in enumerate(wimple_stations):
        row = []
        for k in range(n_wc):
            ang = (k / n_wc) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            z_dip = 0.0
            if si == 5:
                z_dip = -0.036 * s * (max(0.0, sa) ** 1.3) + 0.038 * s * (abs(ca) ** 1.5)
            elif si == 4:
                z_dip = -0.018 * s * (max(0.0, sa) ** 1.4) + 0.018 * s * (abs(ca) ** 1.6)
            h_pleat = math.sin(si * 2.6) * 0.0024 * s * (1.0 if 1 <= si <= 4 else 0.3)
            v_pleat = (math.sin(ang * 9.0 + si * 0.7) * 0.0020 + math.cos(ang * 14.0) * 0.0012) * s
            x = ca * (rxu * s + v_pleat + h_pleat) * rgt
            y = (sa * ((ryfu if sa >= 0 else rybu) * s + v_pleat + h_pleat) + yo * s) * fwd
            row.append(bm_cf.verts.new((x, y, zu * s + z_dip)))
        w_rings.append(row)
    for si in range(len(w_rings) - 1):
        v0, v1 = si / (len(w_rings) - 1), (si + 1) / (len(w_rings) - 1)
        for k in range(n_wc):
            kn = (k + 1) % n_wc
            f = bm_cf.faces.new((w_rings[si][k], w_rings[si][kn], w_rings[si + 1][kn], w_rings[si + 1][k]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_cf].uv = (k / n_wc * 1.8, v0)
            f.loops[1][uv_cf].uv = ((k + 1) / n_wc * 1.8, v0)
            f.loops[2][uv_cf].uv = ((k + 1) / n_wc * 1.8, v1)
            f.loops[3][uv_cf].uv = (k / n_wc * 1.8, v1)

    # Part 2: Smoothly rounded snug Breton Linen Coiffe clearing crown/scalp completely!
    n_arch = 22
    n_depth = 16
    coif_grid = []
    for j in range(n_depth):
        t = j / (n_depth - 1)
        row = []
        for i in range(n_arch):
            u = i / (n_arch - 1)
            phi = (u - 0.5) * math.pi * 1.38
            sin_p, cos_p = math.sin(phi), math.cos(phi)

            if t <= 0.56:
                tk = t / 0.56
                # Clears skull top (1.868*s) cleanly with natural rounded linen curve!
                y_local = (0.074 - tk * 0.205) * hs
                r_w = (0.095 + 0.008 * math.sin(tk * math.pi)) * hs
                r_h = (0.114 + 0.008 * math.sin(tk * math.pi)) * hs
                z_c = (1.768 - 0.022 * (tk ** 1.6)) * s
                pleat = math.sin(u * math.pi * 8.0 + tk * 2.2) * 0.0020 * s
                x = sin_p * (r_w * s + pleat) * rgt
                z = z_c + cos_p * (r_h * s + pleat)
                y = (y_local * s + pleat * 0.3) * fwd
            else:
                tv = (t - 0.56) / 0.44
                u_c = (u - 0.5) * 2.0
                ease = 1.0 - math.cos(tv * math.pi * 0.5)
                half_w = (0.095 + 0.078 * tv) * hs * s
                pleat = (math.sin(u * math.pi * 9.0) * 0.008 + math.cos(u * math.pi * 13.0) * 0.003) * tv * s
                x = (sin_p * 0.095 * hs * s * (1.0 - ease) + u_c * half_w * ease) * rgt
                z = (1.746 + cos_p * 0.114 * hs * (1.0 - tv * 0.88)) * s - (tv ** 1.15) * 0.330 * s
                z -= math.cos(u_c * math.pi * 0.46) * 0.048 * tv * s
                y = ((-0.131 * hs - 0.062 * (tv ** 0.9)) * s + pleat) * fwd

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

    # Delicate thin folded Breton brow-band hem framing forehead & silver wisps
    rim_pts = [coif_grid[0][i].co + Vector((0, 0.002 * fwd * s, 0)) for i in range(1, n_arch - 1)]
    _add_tube_to_bm(bm_cf, rim_pts, [0.0046 * s] * len(rim_pts), n_seg=6, oval_b=0.52, mat_index=0)

    def coiffe_ao(co, normal):
        inward = Vector((0.0, 0.01 * fwd * s, 1.74 * s)) - co
        if inward.length > 1e-4 and normal.dot(inward.normalized()) > 0.22 and co.z > 1.62 * s:
            return 0.78
        if co.z < 1.54 * s and co.y * fwd > 0.0:
            return 0.86
        return 1.0

    coiffe_obj = finalize_mesh_object(
        "Katell_BretonCoiffe", bm_cf, [mats["linen_coiffe"]],
        subsurf_levels=1, solidify_thickness=0.0036 * s, solidify_offset=0.25, ao_bias_fn=coiffe_ao,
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
    n_g = 32
    g_rings = []
    for si, (zu, rxu, ryfu, rybu, yo, fm) in enumerate(gown_stations):
        row = []
        vn = si / (len(gown_stations) - 1)
        for k in range(n_g):
            ang = (k / n_g) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            fold = (math.sin(ang * 9.0 + vn * 1.1) * 0.013 + math.cos(ang * 14.0 - vn * 1.5) * 0.006) * fm * s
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
        subsurf_levels=1, solidify_thickness=0.009 * s, solidify_offset=0.25,
    )
    bind_and_weight_mesh(gown_obj, arm_obj, joints, domain="GOWN")

    # -------------------------------------------------------------------------
    # D. WEATHERED OATMEAL-FLAX HERBALIST'S APRON + STITCHED POCKET & HERB SPRIG!
    # -------------------------------------------------------------------------
    bm_ap = bmesh.new()
    uv_ap = bm_ap.loops.layers.uv.new("UVMap")
    # Mat 0: apron, Mat 1: stitched pocket, Mat 2: hemp stitch cord, Mat 3: dried herbs, Mat 4: dried heather
    ap_stations = [
        (0.215, 0.336 * hw, 0.258 * cd, 0.008, 1.48, 1.50),
        (0.470, 0.289 * hw, 0.222 * cd, 0.008, 1.42, 1.25),
        (0.735, 0.236 * hw, 0.180 * cd, 0.008, 1.32, 0.90),
        (0.955, 0.192 * hw, 0.146 * cd, 0.008, 1.22, 0.55),
        (1.045, 0.168 * ww, 0.132 * cd, 0.008, 1.12, 0.35),
    ]
    n_au = 18
    ap_grid = []
    for si, (zu, rxu, ryu, yo, span, fm) in enumerate(ap_stations):
        row = []
        for iu in range(n_au):
            tu = iu / (n_au - 1)
            ang = math.pi * 0.5 + (tu - 0.5) * span
            ca, sa = math.cos(ang), math.sin(ang)
            pleat = math.sin(tu * math.pi * 8.0) * 0.0085 * fm * s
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
            f.loops[0][uv_ap].uv = (iu / (n_au - 1) * 1.4, v0)
            f.loops[1][uv_ap].uv = ((iu + 1) / (n_au - 1) * 1.4, v0)
            f.loops[2][uv_ap].uv = ((iu + 1) / (n_au - 1) * 1.4, v1)
            f.loops[3][uv_ap].uv = (iu / (n_au - 1) * 1.4, v1)

    # Stitched front-right herbalist apron pocket + whipstitch border + tucked sprig of sage & heather!
    pk_grid = []
    for pj in range(5):
        tz = pj / 4.0
        z_p = (0.715 + tz * 0.145) * s
        row = []
        for pi in range(6):
            tx = pi / 5.0
            ang = math.pi * 0.5 + (-0.28 + tx * 0.44)
            ca, sa = math.cos(ang), math.sin(ang)
            rx_p = (0.242 - tz * 0.025) * hw * s
            ry_p = (0.194 - tz * 0.018) * cd * s
            bulge = math.sin(tx * math.pi) * (1.0 - 0.35 * tz) * 0.018 * s
            x = ca * rx_p * rgt
            y = (sa * (ry_p + bulge) + 0.014 * s) * fwd
            row.append(bm_ap.verts.new((x, y, z_p)))
        pk_grid.append(row)
    for pj in range(4):
        for pi in range(5):
            f = bm_ap.faces.new((pk_grid[pj][pi], pk_grid[pj][pi + 1], pk_grid[pj + 1][pi + 1], pk_grid[pj + 1][pi]))
            f.material_index = 1
            f.smooth = True
            f.loops[0][uv_ap].uv = (pi / 5.0, pj / 4.0)
            f.loops[1][uv_ap].uv = ((pi + 1) / 5.0, pj / 4.0)
            f.loops[2][uv_ap].uv = ((pi + 1) / 5.0, (pj + 1) / 4.0)
            f.loops[3][uv_ap].uv = (pi / 5.0, (pj + 1) / 4.0)
    # Whipstitch cord rim along pocket top & edges
    rim_top = [v.co + Vector((0, 0.004 * fwd * s, 0)) for v in pk_grid[-1]]
    _add_tube_to_bm(bm_ap, rim_top, [0.0042 * s] * len(rim_top), n_seg=5, mat_index=2)
    rim_l = [pk_grid[j][0].co + Vector((0, 0.003 * fwd * s, 0)) for j in range(5)]
    rim_r = [pk_grid[j][-1].co + Vector((0, 0.003 * fwd * s, 0)) for j in range(5)]
    rim_b = [v.co + Vector((0, 0.003 * fwd * s, 0)) for v in pk_grid[0]]
    for edge_pts in (rim_l, rim_r, rim_b):
        _add_tube_to_bm(bm_ap, edge_pts, [0.0032 * s] * len(edge_pts), n_seg=4, mat_index=2)
    # Dried sage/heather sprig peeking cheerfully out of pocket!
    pk_in = pk_grid[-1][2].co + Vector((0.0, -0.004 * fwd * s, -0.015 * s))
    for si, (dx_s, dz_s, is_fl) in enumerate(((-0.012, 0.068, False), (0.004, 0.082, True), (0.018, 0.064, True))):
        p_end = pk_in + Vector((dx_s * rgt * s, 0.010 * fwd * s, dz_s * s))
        _add_tube_to_bm(bm_ap, [pk_in, pk_in.lerp(p_end, 0.5), p_end], [0.0038 * s, 0.0032 * s, 0.0022 * s], n_seg=5, mat_index=3)
        if is_fl:
            ret_f = bmesh.ops.create_icosphere(
                bm_ap, subdivisions=1, radius=0.011 * s,
                matrix=Matrix.Translation(p_end) @ Matrix.Diagonal((0.8, 0.7, 1.5, 1.0)),
            )
            for v in ret_f["verts"]:
                for f in v.link_faces:
                    f.material_index = 4
                    f.smooth = True

    def apron_ao(co, normal):
        if co.z < 0.50 * s:
            return 0.84 + 0.16 * max(0.0, (co.z - 0.20 * s) / (0.30 * s))
        return 1.0

    apron_obj = finalize_mesh_object(
        "Katell_HerbalistApron", bm_ap,
        [mats["linen_apron"], mats["linen_pocket"], mats["hemp_rope"], mats["dried_herbs"], mats["dried_heather"]],
        subsurf_levels=1, solidify_thickness=0.006 * s, solidify_offset=0.5, ao_bias_fn=apron_ao,
    )
    bind_and_weight_mesh(apron_obj, arm_obj, joints, domain="GOWN")

    # -------------------------------------------------------------------------
    # E. THICK DARK MOSS-CHARCOAL WOOL SHOULDER SHAWL (`traveler_cloak_wool`)
    #    Wider shoulder envelope covers raised right arm in TalkWarm; front hem clears belt!
    # -------------------------------------------------------------------------
    bm_sh = bmesh.new()
    uv_sh = bm_sh.loops.layers.uv.new("UVMap")
    sh_stations = [
        (1.168, 0.362 * sw, 0.188 * cd, 0.264 * cd, -0.020, 1.45),
        (1.278, 0.354 * sw, 0.194 * cd, 0.228 * cd, -0.015, 1.15),
        (1.388, 0.318 * sw, 0.184 * cd, 0.192 * cd, -0.010, 0.80),
        (1.488, 0.264 * sw, 0.158 * cd, 0.162 * cd, -0.004, 0.55),
        (1.518, 0.126 * hs, 0.106 * hs, 0.108 * hs, 0.003, 0.30),
    ]
    n_sh = 30
    sh_rings = []
    for si, (zu, rxu, ryfu, rybu, yo, fm) in enumerate(sh_stations):
        row = []
        vn = si / (len(sh_stations) - 1)
        for k in range(n_sh):
            ang = (k / n_sh) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            back_point = -0.340 * s * (max(0.0, -sa) ** 1.65) * ((1.0 - vn) ** 1.15)
            side_drape = -0.088 * s * (abs(ca) ** 1.35) * (1.0 - vn)
            front_v = -0.044 * s * (max(0.0, sa) ** 1.75) * (1.0 - vn)
            collar_v = -0.024 * s * (max(0.0, sa) ** 1.6) * (vn ** 1.8)
            fold = (math.sin(ang * 9.0 + vn * 1.3) * 0.011 + math.cos(ang * 14.0) * 0.0045) * fm * s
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

    # Capture bottom hem points BEFORE freeing bm_sh so delicate tassels are NOT inflated by Solidify!
    hem_ring_pts = [v.co.copy() for v in sh_rings[0]]

    shawl_obj = finalize_mesh_object(
        "Katell_WoolShawl", bm_sh, [mats["moss_shawl"]],
        subsurf_levels=1, solidify_thickness=0.009 * s, solidify_offset=0.25,
    )
    bind_and_weight_mesh(shawl_obj, arm_obj, joints, domain="SHAWL")

    # Delicate feathery knotted wool fringe tassels (separate un-solidified mesh -> crisp silhouette & low tris!)
    bm_fr = bmesh.new()
    uv_fr = bm_fr.loops.layers.uv.new("UVMap")
    for k in range(n_sh):
        p0 = hem_ring_pts[k]
        p_mid = p0.lerp(hem_ring_pts[(k + 1) % n_sh], 0.5)
        for base_p, seed in ((p0, k), (p_mid, k + 17)):
            flen = (0.036 + 0.015 * math.sin(seed * 2.7)) * s
            sway_out = Vector((base_p.x, base_p.y, 0.0)).normalized() * (0.005 * s)
            p_end = base_p + sway_out + Vector((0.0, 0.0, -flen))
            _add_tube_to_bm(bm_fr, [base_p + Vector((0, 0, 0.004 * s)), p_end], [0.0036 * s, 0.0014 * s], n_seg=4, oval_b=0.65, mat_index=0, uv_layer=uv_fr, uv_v_scale=0.18)
    fringe_obj = finalize_mesh_object("Katell_ShawlFringe", bm_fr, [mats["moss_shawl"]], subsurf_levels=0)
    bind_and_weight_mesh(fringe_obj, arm_obj, joints, domain="SHAWL")

    # Ornate Embossed Bronze Celtic Triskelion Brooch (`celtic_bronze_ornate`, planar circular UV!)
    # Compute exact front shawl surface Y at z = 1.430*s so brooch sits flush with zero floating/burying!
    front_sh_pts = [v.co for v in shawl_obj.data.vertices if abs(v.co.x) < 0.025 * s and v.co.y * fwd > 0.08 * s and abs(v.co.z - 1.430 * s) < 0.022 * s]
    if front_sh_pts:
        br_yf = max(p.y * fwd for p in front_sh_pts)
    else:
        br_yf = 0.165 * cd * s
    br_c = Vector((0.0, (br_yf + 0.005 * s) * fwd, 1.430 * s))
    br_rad = 0.039 * s
    # Slight upward tilt matching front sternum slope
    br_normal = Vector((0.0, 0.96 * fwd, 0.28)).normalized()
    br_right = Vector((rgt, 0.0, 0.0))
    br_up = br_right.cross(br_normal).normalized()
    if br_up.z < 0:
        br_up = -br_up

    bm_br = bmesh.new()
    uv_br = bm_br.loops.layers.uv.new("UVMap")
    # Mat 0: ornate embossed triskelion face, Mat 1: tarnished antique bronze bevel rim & pin!
    n_br = 28
    # Build beveled coin-like medallion facing forward with planar circular UV on front disk!
    ring_back = []
    ring_edge = []
    ring_face = []
    for k in range(n_br):
        ang = (k / n_br) * 2.0 * math.pi
        ca, sa = math.cos(ang), math.sin(ang)
        radial = br_right * ca + br_up * sa
        ring_back.append(bm_br.verts.new(br_c + radial * (br_rad * 1.00) - br_normal * (0.004 * s)))
        ring_edge.append(bm_br.verts.new(br_c + radial * (br_rad * 1.03) + br_normal * (0.003 * s)))
        ring_face.append(bm_br.verts.new(br_c + radial * (br_rad * 0.95) + br_normal * (0.008 * s)))
    c_front = bm_br.verts.new(br_c + br_normal * (0.011 * s))  # subtle antique dome!
    c_back = bm_br.verts.new(br_c - br_normal * (0.004 * s))

    for k in range(n_br):
        kn = (k + 1) % n_br
        # Back cap (bronze)
        fb = bm_br.faces.new((ring_back[kn], ring_back[k], c_back))
        fb.material_index = 1
        # Outer rim band (bronze)
        fr1 = bm_br.faces.new((ring_back[k], ring_back[kn], ring_edge[kn], ring_edge[k]))
        fr1.material_index = 1
        fr1.smooth = True
        fr2 = bm_br.faces.new((ring_edge[k], ring_edge[kn], ring_face[kn], ring_face[k]))
        fr2.material_index = 1
        fr2.smooth = True
        # Ornate embossed Celtic triskelion face with exact planar circular UV!
        ff = bm_br.faces.new((ring_face[k], ring_face[kn], c_front))
        ff.material_index = 0
        ff.smooth = True
        for lp in ff.loops:
            rel = lp.vert.co - br_c
            # viewer-left is +br_right, so u = 0.5 - dot(br_right)/R * 0.45 -> matches non-mirrored triskelion!
            u = 0.5 - (rel.dot(br_right) / br_rad) * 0.47
            v = 0.5 + (rel.dot(br_up) / br_rad) * 0.47
            lp[uv_br].uv = (u, v)

    # Classic medieval bronze penannular clasp pin piercing horizontally behind the brooch
    pin_pts = [
        br_c - br_right * (br_rad * 1.48) - br_normal * (0.002 * s),
        br_c + br_right * (br_rad * 1.56) - br_normal * (0.002 * s),
    ]
    _add_tube_to_bm(bm_br, pin_pts, [0.0038 * s, 0.0018 * s], n_seg=6, mat_index=1)
    # Small ball finial on pin head
    ret_fin = bmesh.ops.create_icosphere(bm_br, subdivisions=1, radius=0.0055 * s, matrix=Matrix.Translation(pin_pts[0]))
    for v in ret_fin["verts"]:
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True

    brooch_obj = finalize_mesh_object(
        "Katell_CelticBrooch", bm_br,
        [mats["brooch_ornate"], mats["tarnished_bronze"]],
        subsurf_levels=0,
    )
    bind_and_weight_mesh(brooch_obj, arm_obj, joints, rigid_bone="Chest")

    # -------------------------------------------------------------------------
    # F. TWISTED HEMP ROPE BELT + KNOT/TAILS + STITCHED BUCKLED POUCHES + FULLER HERB BUNDLES!
    # -------------------------------------------------------------------------
    bm_blt = bmesh.new()
    # 0: hemp rope, 1: stitched leather, 2: dried herbs, 3: dried heather, 4: tarnished bronze, 5: stoneware phial
    for wi in range(2):
        zw = (1.028 + wi * 0.022) * s
        b_pts = [
            Vector((math.cos(k / 28.0 * 2.0 * math.pi) * (0.168 * ww + 0.017) * s * rgt,
                    (math.sin(k / 28.0 * 2.0 * math.pi) * (0.132 * cd + 0.019) + 0.004) * s * fwd,
                    zw))
            for k in range(29)
        ]
        _add_tube_to_bm(bm_blt, b_pts, [0.013 * s] * len(b_pts), n_seg=6, mat_index=0, twist_rate=14.0, flute_amp=0.14, flute_freq=3, cap_start=False, cap_end=False)

    # Draped front-side hemp rope knot & twin knotted hanging rope tails
    kn_c = Vector((0.068 * ww * rgt * s, (0.136 * cd + 0.024) * fwd * s, 1.032 * s))
    ret_kn = bmesh.ops.create_icosphere(bm_blt, subdivisions=1, radius=0.020 * s, matrix=Matrix.Translation(kn_c) @ Matrix.Diagonal((1.15, 0.85, 0.95, 1.0)))
    for v in ret_kn["verts"]:
        for f in v.link_faces:
            f.material_index = 0
            f.smooth = True
    for ti, (dx_t, dz_t) in enumerate(((-0.022, -0.22), (0.024, -0.17))):
        t_pts = _catmull_rom_sample([
            kn_c,
            kn_c + Vector((dx_t * 0.6 * rgt * s, 0.018 * fwd * s, dz_t * 0.48 * s)),
            kn_c + Vector((dx_t * rgt * s, 0.026 * fwd * s, dz_t * s)),
        ], 7)
        _add_tube_to_bm(bm_blt, t_pts, [0.0085 * s - 0.0012 * s * (i / 6.0) for i in range(7)], n_seg=5, mat_index=0, twist_rate=6.0)

    # Stitched buckled leather apothecary pouches hanging snugly from belt loops on right hip!
    for pi, (ang_p, w_p, h_p, d_p, drop_p) in enumerate(((0.18, 0.056, 0.072, 0.036, 0.140), (-0.28, 0.044, 0.060, 0.030, 0.118))):
        px = math.cos(ang_p) * (0.194 * hw) * s * rgt
        py = math.sin(ang_p) * (0.158 * cd) * s * fwd
        out_dir = Vector((math.cos(ang_p) * rgt, math.sin(ang_p) * fwd, 0.0)).normalized()
        side_dir = Vector((-out_dir.y, out_dir.x, 0.0)).normalized()
        top_p = Vector((px, py, 1.028 * s))
        bag_c = Vector((px * 1.08, py * 1.08, (1.025 - drop_p) * s))
        # Twin leather belt hanger straps
        for so in (-0.014, 0.014):
            _add_tube_to_bm(bm_blt, [top_p + side_dir * (so * s), bag_c + side_dir * (so * s) + Vector((0, 0, h_p * 0.72 * s))], [0.0055 * s, 0.0055 * s], n_seg=5, mat_index=1)
        # Sculpted rounded leather pouch body
        bag_m = Matrix((
            (side_dir.x * w_p * s, out_dir.x * d_p * s, 0.0, bag_c.x),
            (side_dir.y * w_p * s, out_dir.y * d_p * s, 0.0, bag_c.y),
            (0.0,                  0.0,                 h_p * s, bag_c.z),
            (0.0,                  0.0,                 0.0, 1.0),
        ))
        ret_bag = bmesh.ops.create_icosphere(bm_blt, subdivisions=2, radius=1.0, matrix=bag_m)
        for v in ret_bag["verts"]:
            if v.co.z > bag_c.z + h_p * 0.65 * s:
                v.co.x = bag_c.x + (v.co.x - bag_c.x) * 0.78
                v.co.y = bag_c.y + (v.co.y - bag_c.y) * 0.78
            for f in v.link_faces:
                f.material_index = 1
                f.smooth = True
        # Folded leather flap over top front + tarnished bronze clasp buckle!
        flap_c = bag_c + out_dir * (d_p * 0.85 * s) + Vector((0, 0, h_p * 0.42 * s))
        flap_m = Matrix((
            (side_dir.x * w_p * 0.90 * s, out_dir.x * 0.012 * s, 0.0, flap_c.x),
            (side_dir.y * w_p * 0.90 * s, out_dir.y * 0.012 * s, 0.0, flap_c.y),
            (0.0,                         0.0,                   h_p * 0.42 * s, flap_c.z),
            (0.0,                         0.0,                   0.0, 1.0),
        ))
        ret_fl = bmesh.ops.create_icosphere(bm_blt, subdivisions=1, radius=1.0, matrix=flap_m)
        for v in ret_fl["verts"]:
            for f in v.link_faces:
                f.material_index = 1
                f.smooth = True
        cl_c = flap_c + out_dir * (0.013 * s) - Vector((0, 0, h_p * 0.30 * s))
        ret_cl = bmesh.ops.create_cone(
            bm_blt, cap_ends=True, segments=8, radius1=0.012 * s, radius2=0.012 * s, depth=0.008 * s,
            matrix=Matrix.Translation(cl_c) @ out_dir.to_track_quat("Z", "Y").to_matrix().to_4x4(),
        )
        for v in ret_cl["verts"]:
            for f in v.link_faces:
                f.material_index = 4

    # Small hanging corked stoneware apothecary phial between pouches
    ph_ang = -0.05
    ph_c = Vector((math.cos(ph_ang) * (0.214 * hw) * s * rgt, math.sin(ph_ang) * (0.172 * cd) * s * fwd, 0.905 * s))
    _add_tube_to_bm(bm_blt, [Vector((ph_c.x * 0.94, ph_c.y * 0.94, 1.028 * s)), ph_c + Vector((0, 0, 0.032 * s))], [0.004 * s, 0.004 * s], n_seg=4, mat_index=0)
    ret_ph = bmesh.ops.create_icosphere(bm_blt, subdivisions=1, radius=0.022 * s, matrix=Matrix.Translation(ph_c) @ Matrix.Diagonal((0.9, 0.9, 1.35, 1.0)))
    for v in ret_ph["verts"]:
        for f in v.link_faces:
            f.material_index = 5
            f.smooth = True
    ret_ck = bmesh.ops.create_cone(bm_blt, cap_ends=True, segments=8, radius1=0.009 * s, radius2=0.011 * s, depth=0.018 * s, matrix=Matrix.Translation(ph_c + Vector((0, 0, 0.036 * s))))
    for v in ret_ck["verts"]:
        for f in v.link_faces:
            f.material_index = 0

    # Fuller dried sage, mugwort & purple-heather herb bundles hung on left hip!
    for hi, ang_h in enumerate((math.pi - 0.36, math.pi + 0.02, math.pi + 0.38)):
        hx = math.cos(ang_h) * (0.198 * hw) * s * rgt
        hy = math.sin(ang_h) * (0.158 * cd) * s * fwd
        tie_pt = Vector((hx * 1.08, hy * 1.08, 0.956 * s))
        _add_tube_to_bm(bm_blt, [Vector((hx, hy, 1.030 * s)), tie_pt], [0.0048 * s, 0.0048 * s], n_seg=5, mat_index=0)
        # Double-wrap twine knot collar
        ret_tw = bmesh.ops.create_cone(bm_blt, cap_ends=True, segments=10, radius1=0.022 * s, radius2=0.020 * s, depth=0.018 * s, matrix=Matrix.Translation(tie_pt))
        for v in ret_tw["verts"]:
            for f in v.link_faces:
                f.material_index = 0
        for sp_i in range(8):
            sa = (sp_i / 8.0) * 2.0 * math.pi + hi * 0.9
            rad_spread = (0.026 + 0.018 * (sp_i % 2)) * s
            spr_len = (0.175 + 0.048 * ((sp_i + hi) % 3) * 0.5) * s
            p_mid = tie_pt + Vector((math.cos(sa) * rad_spread * 0.55, math.sin(sa) * rad_spread * 0.55, -spr_len * 0.48))
            p_end = tie_pt + Vector((math.cos(sa) * rad_spread, math.sin(sa) * rad_spread, -spr_len))
            _add_tube_to_bm(bm_blt, [tie_pt, p_mid, p_end], [0.0068 * s, 0.0056 * s, 0.0030 * s], n_seg=5, mat_index=2)
            # Layered dried sage leaves mid-stem
            leaf_c = p_mid + Vector((math.cos(sa) * 0.010 * s, math.sin(sa) * 0.010 * s, 0.0))
            ret_lf = bmesh.ops.create_icosphere(
                bm_blt, subdivisions=1, radius=0.014 * s,
                matrix=Matrix.Translation(leaf_c) @ Matrix.Diagonal((0.65, 1.15, 1.75, 1.0)),
            )
            for v in ret_lf["verts"]:
                for f in v.link_faces:
                    f.material_index = 2
                    f.smooth = True
            # Rich purple Breton heather blossom clusters on ends
            if (sp_i + hi) % 2 == 0:
                for bi in range(2):
                    fl_off = Vector((0.0, 0.0, (0.010 + bi * 0.022) * s))
                    ret_bl = bmesh.ops.create_icosphere(
                        bm_blt, subdivisions=1, radius=(0.016 - bi * 0.002) * s,
                        matrix=Matrix.Translation(p_end + fl_off) @ Matrix.Diagonal((0.85, 0.85, 1.45, 1.0)),
                    )
                    for v in ret_bl["verts"]:
                        for f in v.link_faces:
                            f.material_index = 3
                            f.smooth = True

    belt_props_obj = finalize_mesh_object(
        "Katell_BeltPouchesHerbs", bm_blt,
        [mats["hemp_rope"], mats["potion_leather"], mats["dried_herbs"], mats["dried_heather"], mats["tarnished_bronze"], mats["dark_clay"]],
        subsurf_levels=0, uv_mode="box",
    )
    bind_and_weight_mesh(belt_props_obj, arm_obj, joints, rigid_bone="Hips")

    # -------------------------------------------------------------------------
    # G. TALL UPRIGHT GNARLED ASH WALKING STICK WITH BONE CHARM & BRASS FERRULE
    #    (Grip sits cleanly inside sculpted 5-fingered Hand_L curl!)
    # -------------------------------------------------------------------------
    bm_st = bmesh.new()
    uv_st = bm_st.loops.layers.uv.new("UVMap")
    grip_l = joints["ha_L"].lerp(joints["ha_tip_L"], 0.44)
    desired_world_staff_up = hand_ctx["staff_up_idle"]
    st_axis = (R_delta_L.transposed() @ desired_world_staff_up).normalized()
    st_side = (R_delta_L.transposed() @ Vector((rgt, 0.0, 0.0))).normalized()
    st_perp = st_axis.cross(st_side).normalized()

    # Shortened so ferrule bottom clears Y=0 cleanly in IdleWarm, IdleOminous, AND TalkWarm!
    len_down = max(0.72 * s, hand_L_idle_pos.z - 0.068)
    len_up = 0.56 * s
    staff_ctrl = [
        grip_l - st_axis * len_down,
        grip_l - st_axis * (len_down * 0.50) + st_side * (0.011 * s),
        grip_l,
        grip_l + st_axis * (len_up * 0.58) - st_side * (0.013 * s),
        grip_l + st_axis * len_up + st_perp * (0.024 * s),
        grip_l + st_axis * (len_up - 0.042 * s) + st_perp * (0.098 * s) + st_side * (0.014 * s),
    ]
    staff_pts = _catmull_rom_sample(staff_ctrl, 20)
    # Explicit bark UV (uv_v_scale=0.90 maps cleanly inside weathered_wood's pure bark band via material offset!)
    _add_tube_to_bm(bm_st, staff_pts, [0.0145 * s + 0.005 * s * math.sin(i / 19.0 * math.pi) for i in range(20)], n_seg=8, mat_index=0, twist_rate=7.5, flute_amp=0.11, flute_freq=4, uv_layer=uv_st, uv_v_scale=0.90)
    # Tarnished bronze ground ferrule cap protecting tip of ash walking stick
    _add_tube_to_bm(bm_st, [staff_pts[0], staff_pts[1]], [0.0155 * s, 0.0168 * s], n_seg=8, mat_index=5, uv_layer=uv_st, uv_v_scale=0.40)
    # Wrapped dark leather grip + bronze collar bands
    _add_tube_to_bm(bm_st, [grip_l - st_axis * (0.088 * s), grip_l + st_axis * (0.088 * s)], [0.020 * s, 0.020 * s], n_seg=8, mat_index=1, uv_layer=uv_st, uv_v_scale=0.50)
    for b_off in (-0.092, 0.092):
        _add_tube_to_bm(bm_st, [grip_l + st_axis * (b_off * s - 0.008 * s), grip_l + st_axis * (b_off * s + 0.008 * s)], [0.0215 * s, 0.0215 * s], n_seg=8, mat_index=5, uv_layer=uv_st, uv_v_scale=0.20)
    # Hanging twine with carved Breton bone charm & dried heather sprigs beneath staff crook
    crook_tie = staff_pts[-3]
    for ci, (off_s, d_len) in enumerate(((-0.022, 0.145), (0.0, 0.165), (0.022, 0.135))):
        p_d = crook_tie - st_axis * (d_len * s) + st_side * (off_s * s) + st_perp * (0.026 * s)
        _add_tube_to_bm(bm_st, [crook_tie, p_d], [0.0038 * s, 0.0028 * s], n_seg=4, mat_index=2, uv_layer=uv_st, uv_v_scale=0.40)
        if ci == 1:
            ch_m = Matrix.Translation(p_d) @ st_perp.to_track_quat("Z", "Y").to_matrix().to_4x4() @ Matrix.Diagonal((1.0, 1.45, 0.40, 1.0))
            ret_ch = bmesh.ops.create_icosphere(bm_st, subdivisions=1, radius=0.017 * s, matrix=ch_m)
            for v in ret_ch["verts"]:
                for f in v.link_faces:
                    f.material_index = 4
                    f.smooth = True
        else:
            ret_fl = bmesh.ops.create_icosphere(bm_st, subdivisions=1, radius=0.014 * s, matrix=Matrix.Translation(p_d) @ Matrix.Diagonal((0.75, 0.75, 1.55, 1.0)))
            for v in ret_fl["verts"]:
                for f in v.link_faces:
                    f.material_index = 3
                    f.smooth = True

    staff_obj = finalize_mesh_object(
        "Katell_AshWalkingStick", bm_st,
        [mats["weathered_wood"], mats["potion_leather"], mats["hemp_rope"], mats["dried_heather"], mats["carved_bone"], mats["tarnished_bronze"]],
        subsurf_levels=0,
    )
    bind_and_weight_mesh(staff_obj, arm_obj, joints, rigid_bone="Hand_L")

    # -------------------------------------------------------------------------
    # H. HAND-THROWN STONEWARE CLAY HERBAL DRAUGHT CUP + WARM INFUSION + HERB LEAF!
    #    (Cradled cleanly upright in sculpted 5-fingered Hand_R on WeaponSocket!)
    # -------------------------------------------------------------------------
    bm_cp = bmesh.new()
    cup_up = hand_ctx["cup_up_rest"]
    cup_s1 = (R_delta_R.transposed() @ Vector((rgt, 0.0, 0.0))).normalized()
    cup_s2 = cup_up.cross(cup_s1).normalized()
    cup_base = hand_ctx["cup_base_rest"]

    cup_profile = [
        (0.000, 0.032),
        (0.012, 0.047),
        (0.030, 0.056),
        (0.045, 0.059),
        (0.062, 0.061),
        (0.080, 0.059),
        (0.096, 0.055),
        (0.108, 0.060),
        (0.100, 0.049),
        (0.066, 0.047),
    ]
    n_cr = 18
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
    # Subtle rustic ear-handle on inner cup side
    h_pts = _catmull_rom_sample([
        cup_base + cup_up * (0.088 * s) + cup_s1 * (0.054 * s),
        cup_base + cup_up * (0.082 * s) + cup_s1 * (0.082 * s),
        cup_base + cup_up * (0.052 * s) + cup_s1 * (0.084 * s),
        cup_base + cup_up * (0.036 * s) + cup_s1 * (0.055 * s),
    ], 8)
    _add_tube_to_bm(bm_cp, h_pts, [0.0072 * s] * 8, n_seg=6, oval_b=0.72, mat_index=0)
    # Warm steeped glowing herbal infusion disk
    broth_c = bm_cp.verts.new(cup_base + cup_up * (0.084 * s))
    broth_ring = [bm_cp.verts.new(cup_base + cup_up * (0.082 * s) + (cup_s1 * math.cos(k / n_cr * 2.0 * math.pi) + cup_s2 * math.sin(k / n_cr * 2.0 * math.pi)) * (0.049 * s)) for k in range(n_cr)]
    for k in range(n_cr):
        f = bm_cp.faces.new((broth_ring[k], broth_ring[(k + 1) % n_cr], broth_c))
        f.material_index = 1
        f.smooth = True
    # Small floating herbal leaf garnish on the broth surface
    leaf_m = (
        Matrix.Translation(cup_base + cup_up * (0.085 * s) + cup_s1 * (0.012 * s))
        @ cup_up.to_track_quat("Z", "Y").to_matrix().to_4x4()
        @ Matrix.Diagonal((1.4, 0.75, 0.18, 1.0))
    )
    ret_lf = bmesh.ops.create_icosphere(bm_cp, subdivisions=1, radius=0.012 * s, matrix=leaf_m)
    for v in ret_lf["verts"]:
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True

    cup_obj = finalize_mesh_object(
        "Katell_HerbalDraughtCup", bm_cp,
        [mats["dark_clay"], mats["herbal_broth"], mats["dried_herbs"]],
        subsurf_levels=1, uv_mode="box",
    )
    parent_object_to_bone_world(cup_obj, arm_obj, "WeaponSocket")


# =============================================================================
# 3. CHARACTER-SPACE QUATERNION POSE & SMOOTH 17-19 KEYFRAME BEZIER NLA CLIPS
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
    """Exports exact `IdleWarm` (3.2s, 17 keys), `IdleOminous` (2.67s, 17 keys),
    and `TalkWarm` (3.6s, 19 keys) smooth Bezier NLA loops."""
    # 1. IdleWarm: 3.2s = 97 frames (1..97), 17 keyframes every 6 frames!
    def pose_warm(ph, t):
        a = t * 2.0 * math.pi
        br = math.sin(a)
        nod = math.sin(a * 2.0 + 0.4)
        sw = math.sin(a + 1.0)
        ph.set_hips_offset(dx_r=0.005 * sw, dz_u=-0.011 + 0.004 * br)
        ph.torso("Hips", lean_fwd=0.02, turn_left=0.03)
        ph.torso("Spine", lean_fwd=0.025 + 0.012 * br)
        ph.torso("Spine1", lean_fwd=0.025 + 0.015 * br)
        ph.torso("Chest", lean_fwd=0.015 + 0.018 * br, turn_left=-0.02 + 0.020 * sw)
        ph.torso("Neck", lean_fwd=0.018 + 0.010 * br)
        ph.torso("Head", lean_fwd=0.035 + 0.028 * nod, turn_left=0.038 * sw, lean_right=0.026 * br)
        # Left hand resting peacefully on upright gnarled ash walking stick
        ph.limb("Shoulder_L", abduct_out=-0.03)
        ph.limb("UpperArm_L", swing_fwd=0.22 + 0.012 * br, abduct_out=-0.40)
        ph.limb("ForeArm_L", swing_fwd=0.52 + 0.014 * br)
        # Right hand gently cradling warm herbal draught cup with subtle welcoming rise
        ph.limb("Shoulder_R", abduct_out=-0.02)
        ph.limb("UpperArm_R", swing_fwd=0.35 + 0.028 * br, abduct_out=-0.42, twist_in=0.20)
        ph.limb("ForeArm_R", swing_fwd=0.76 + 0.042 * sw)
        # Grounded gentle stance
        ph.limb("Thigh_L", swing_fwd=0.04, abduct_out=0.02)
        ph.limb("Shin_L", swing_fwd=-0.06)
        ph.limb("Thigh_R", swing_fwd=-0.03, abduct_out=0.02)
        ph.limb("Shin_R", swing_fwd=-0.05)
        # Phase-lagged hearth-breeze shawl drape wave
        ph.limb("CloakTop", swing_fwd=-0.04 - 0.02 * br)
        ph.limb("CloakMid", swing_fwd=-0.06 - 0.042 * math.sin(a + 0.7))
        ph.limb("CloakHem", swing_fwd=-0.06 - 0.056 * math.sin(a + 1.6))

    _create_action_nla(arm_obj, "IdleWarm", joints, pose_warm, [(1 + i * 6, i / 16.0) for i in range(17)])

    # 2. IdleOminous: 2.67s = 81 frames (1..81), 17 keyframes every 5 frames!
    def pose_ominous(ph, t):
        a = t * 2.0 * math.pi
        br = math.sin(a)
        warn = math.sin(a + 0.6)
        ph.set_hips_offset(dy_f=0.022, dz_u=-0.022 + 0.005 * br)
        ph.torso("Hips", lean_fwd=0.055, turn_left=-0.05)
        ph.torso("Spine", lean_fwd=0.075 + 0.018 * br)
        ph.torso("Spine1", lean_fwd=0.070 + 0.020 * br)
        ph.torso("Chest", lean_fwd=0.055 + 0.022 * br, turn_left=0.04 + 0.015 * warn)
        ph.torso("Neck", lean_fwd=0.045)
        # Lowered brooding brow with slow solemn warning sway
        ph.torso("Head", lean_fwd=0.095 + 0.022 * br, turn_left=0.095 * warn, lean_right=-0.03 * br)
        # Guarded tighter grip slightly advancing ash walking stick
        ph.limb("Shoulder_L", abduct_out=-0.02)
        ph.limb("UpperArm_L", swing_fwd=0.31 + 0.025 * br, abduct_out=-0.38)
        ph.limb("ForeArm_L", swing_fwd=0.58 + 0.028 * br)
        # Right hand steadying cup slightly lower/inward in hushed warning posture
        ph.limb("Shoulder_R", abduct_out=0.02)
        ph.limb("UpperArm_R", swing_fwd=0.44 + 0.045 * warn, abduct_out=-0.38, twist_in=0.26)
        ph.limb("ForeArm_R", swing_fwd=0.82 + 0.060 * br)
        ph.limb("Thigh_L", swing_fwd=0.09, abduct_out=0.025)
        ph.limb("Shin_L", swing_fwd=-0.12)
        ph.limb("Thigh_R", swing_fwd=-0.07, abduct_out=0.025)
        ph.limb("Shin_R", swing_fwd=-0.09)
        ph.limb("CloakTop", swing_fwd=-0.07 - 0.028 * br)
        ph.limb("CloakMid", swing_fwd=-0.10 - 0.050 * math.sin(a + 0.8))
        ph.limb("CloakHem", swing_fwd=-0.11 - 0.072 * math.sin(a + 1.8))

    _create_action_nla(arm_obj, "IdleOminous", joints, pose_ominous, [(1 + i * 5, i / 16.0) for i in range(17)])

    # 3. TalkWarm: 3.6s = 109 frames (1..109), 19 keyframes every 6 frames!
    #    Expressive warm cup offering gesture & reassuring open hand/torso motion for DIALOGUE mode!
    def pose_talk_warm(ph, t):
        a = t * 2.0 * math.pi
        br = math.sin(a)
        offer = 0.5 - 0.5 * math.cos(a)  # smooth 0 -> 1 -> 0 offering envelope
        cadence = math.sin(a * 2.0)
        reassure = math.sin(a * 2.0 - 0.5)
        ph.set_hips_offset(dx_r=0.008 * math.sin(a), dy_f=0.012 * offer, dz_u=-0.010 + 0.005 * br)
        ph.torso("Hips", lean_fwd=0.02 + 0.018 * offer, turn_left=0.02 * cadence)
        ph.torso("Spine", lean_fwd=0.03 + 0.025 * offer, turn_left=-0.03 * offer)
        ph.torso("Spine1", lean_fwd=0.03 + 0.022 * offer)
        ph.torso("Chest", lean_fwd=0.02 + 0.022 * br, turn_left=-0.05 * offer + 0.035 * cadence)
        ph.torso("Neck", lean_fwd=0.01 + 0.014 * offer)
        # Warm attentive eye-contact with gentle reassuring nods & kindly head tilts
        ph.torso("Head", lean_fwd=0.02 + 0.042 * cadence, turn_left=0.055 * br, lean_right=0.048 * reassure)
        # Left hand holds ash staff slightly angled outward in relaxed inviting dialogue posture
        ph.limb("Shoulder_L", abduct_out=-0.01 + 0.02 * offer)
        ph.limb("UpperArm_L", swing_fwd=0.20 + 0.05 * offer + 0.02 * reassure, abduct_out=-0.38 - 0.03 * offer)
        ph.limb("ForeArm_L", swing_fwd=0.50 + 0.07 * offer + 0.03 * cadence)
        # Right hand smoothly extends & presents the steaming herbal cup warmly forward!
        # Slight negative Hand_R pitch counter-tilts the cup so the broth stays nicely level!
        ph.limb("Shoulder_R", abduct_out=0.03 * offer)
        ph.limb("UpperArm_R", swing_fwd=0.38 + 0.24 * offer + 0.03 * cadence, abduct_out=-0.40 + 0.08 * offer, twist_in=0.18)
        ph.limb("ForeArm_R", swing_fwd=0.72 + 0.08 * offer + 0.04 * br)
        ph.limb("Hand_R", swing_fwd=-0.28 * offer, twist_in=-0.06 * offer)
        ph.limb("Thigh_L", swing_fwd=0.045, abduct_out=0.02)
        ph.limb("Shin_L", swing_fwd=-0.07)
        ph.limb("Thigh_R", swing_fwd=-0.035, abduct_out=0.02)
        ph.limb("Shin_R", swing_fwd=-0.05)
        ph.limb("CloakTop", swing_fwd=-0.04 - 0.024 * offer)
        ph.limb("CloakMid", swing_fwd=-0.06 - 0.045 * math.sin(a + 0.9))
        ph.limb("CloakHem", swing_fwd=-0.07 - 0.062 * math.sin(a + 1.7))

    _create_action_nla(arm_obj, "TalkWarm", joints, pose_talk_warm, [(1 + i * 6, i / 18.0) for i in range(19)])


# =============================================================================
# 4. BUILD, EXPORT, VERIFY & CYCLES TURNAROUND + CLOSE-UP RENDER
# =============================================================================
def _check_staff_grounding(arm_obj):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    staff = bpy.data.objects.get("Katell_AshWalkingStick")
    if staff is None or not arm_obj.animation_data:
        return {}
    out = {}
    tracks = list(arm_obj.animation_data.nla_tracks)
    for idx, tr in enumerate(tracks):
        for j, o in enumerate(tracks):
            o.mute = (j != idx)
        zmins = []
        for fr in (1, 25, 49, 73):
            bpy.context.scene.frame_set(fr)
            bpy.context.view_layer.update()
            ev = staff.evaluated_get(depsgraph)
            me = ev.to_mesh()
            zmins.append(min((ev.matrix_world @ v.co).z for v in me.vertices))
            ev.to_mesh_clear()
        out[tr.name] = [round(min(zmins), 3), round(max(zmins), 3)]
    for tr in tracks:
        tr.mute = False
    return out


def build_and_export(render_preview=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 109

    tex_map = prepare_optimized_textures()
    print(f"[KATELL] Staged {len(tex_map)} lossless 1024px PBR PNGs in {TEX_OPT_DIR}")

    mats = build_katell_materials(tex_map)
    joints = compute_katell_joints(KATELL_SPEC)
    arm_obj = build_armature("npc_katell", joints)

    hand_ctx = compute_hand_ctx(arm_obj, joints)
    body_obj = build_katell_body(KATELL_SPEC, joints, mats, hand_ctx)
    bind_and_weight_mesh(body_obj, arm_obj, joints, domain="BODY")
    equip_katell(KATELL_SPEC, joints, mats, arm_obj, hand_ctx)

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
    staff_z_range = _check_staff_grounding(arm_obj)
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
    img_mimes = sorted(set(im.get("mimeType", "") for im in g.get("images", [])))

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

    has_color0 = all(
        "COLOR_0" in prim.get("attributes", {})
        for m in g.get("meshes", [])
        for prim in m.get("primitives", [])
    )

    rep = {
        "file": os.path.basename(OUT_GLB),
        "size_mb": round(size_mb, 2),
        "tris": total_tris,
        "skins": len(g.get("skins", [])),
        "meshes": len(g.get("meshes", [])),
        "images": len(g.get("images", [])),
        "image_mimes": img_mimes,
        "has_color0": has_color0,
        "missing_bones": missing_bones,
        "clips": anim_names,
        "missing_clips": missing_clips,
        "bbox_y": [round(min_y, 3), round(max_y, 3)],
        "bbox_z": [round(min_z, 3), round(max_z, 3)],
        "staff_z_per_clip": staff_z_range,
        "ok": (len(g.get("skins", [])) >= 1) and not missing_bones and not missing_clips and has_color0,
    }
    print(f"[VERIFY] npc_katell: {json.dumps(rep)}")
    if not rep["ok"]:
        raise RuntimeError(f"Katell GLB verification failed: {rep}")

    if render_preview:
        render_katell_preview(arm_obj, joints)


def render_katell_preview(arm_obj, joints):
    """Renders:
      1) /tmp/katell_preview.png — 4-panel turnaround (Front 3/4 IdleWarm, Front 3/4 TalkWarm, Side IdleWarm, Back 3/4 IdleWarm)
      2) /tmp/katell_face_closeup.png — 2-panel high-res close-up (Face/Coiffe/Brooch + Hands/Cup/Staff/Belt/Pocket)
    """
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

    world = bpy.data.worlds.new("KatellPreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.14, 0.16, 0.19, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    fwd = joints["fwd"]
    rgt = joints["rgt"]

    def add_light(name, loc, energy, color, size=1.5):
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.size = size
        lobj = bpy.data.objects.new(name, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        lobj.rotation_euler = (Vector((0, 0, 1.05)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    # Balanced warm hearth key + cool Breton sky fill + slate rim (prevents blowing out parchment linen!)
    add_light("HearthKey", (2.1 * rgt, 2.5 * fwd, 2.3), 195.0, (1.0, 0.86, 0.68), 1.6)
    add_light("SkyFill", (-2.2 * rgt, 2.0 * fwd, 2.4), 120.0, (0.78, 0.86, 0.96), 2.0)
    add_light("BackRim", (-1.3 * rgt, -2.5 * fwd, 2.4), 160.0, (0.75, 0.85, 0.96), 1.4)

    cam_data = bpy.data.cameras.new("KatellCam")
    cam_obj = bpy.data.objects.new("KatellCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    def set_clip(clip_name, frame):
        if arm_obj.animation_data and arm_obj.animation_data.nla_tracks:
            for tr in arm_obj.animation_data.nla_tracks:
                tr.mute = (tr.name != clip_name)
        scene.frame_set(frame)
        bpy.context.view_layer.update()

    # 1. Full 4-panel turnaround sheet
    turn_shots = [
        ("front34_idle", "IdleWarm", 1,  Vector((1.05 * rgt, 2.55 * fwd, 1.15)), Vector((0.0, 0.0, 0.88)), 44.0),
        ("front34_talk", "TalkWarm", 55, Vector((0.95 * rgt, 2.45 * fwd, 1.18)), Vector((0.0, 0.0, 0.94)), 44.0),
        ("side_idle",    "IdleWarm", 1,  Vector((2.75 * rgt, 0.15 * fwd, 1.05)), Vector((0.0, 0.0, 0.88)), 44.0),
        ("back34_idle",  "IdleWarm", 1,  Vector((-1.25 * rgt, -2.50 * fwd, 1.22)), Vector((0.0, 0.0, 0.90)), 44.0),
    ]
    turn_paths = []
    for tag, clip, fr, loc, tgt, lens in turn_shots:
        set_clip(clip, fr)
        cam_data.lens = lens
        cam_obj.location = loc
        cam_obj.rotation_euler = (tgt - loc).to_track_quat("-Z", "Y").to_euler()
        out_p = os.path.join(PREVIEW_DIR, f"npc_katell_{tag}.png")
        scene.render.filepath = out_p
        bpy.ops.render.render(write_still=True)
        turn_paths.append(out_p)

    # 2. High-res 3-panel close-up QA sheet (Face/Coiffe/Brooch + Right Hand/Cup + Left Hand/Staff/Belt/Pocket)
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.cycles.samples = 32
    close_shots = [
        ("face_brooch",     "IdleWarm", 1,  Vector((0.18 * rgt, 0.90 * fwd, 1.54)), Vector((0.0, 0.0, 1.46)), 58.0),
        ("hands_cup_talk",  "TalkWarm", 55, Vector((0.46 * rgt, 0.96 * fwd, 1.08)), Vector((0.14 * rgt, 0.34 * fwd, 1.04)), 56.0),
        ("hands_staff_blt", "IdleWarm", 1,  Vector((-0.34 * rgt, 1.24 * fwd, 1.04)), Vector((-0.06 * rgt, 0.08 * fwd, 0.94)), 50.0),
    ]
    close_paths = []
    for tag, clip, fr, loc, tgt, lens in close_shots:
        set_clip(clip, fr)
        cam_data.lens = lens
        cam_obj.location = loc
        cam_obj.rotation_euler = (tgt - loc).to_track_quat("-Z", "Y").to_euler()
        out_p = os.path.join(PREVIEW_DIR, f"npc_katell_{tag}.png")
        scene.render.filepath = out_p
        bpy.ops.render.render(write_still=True)
        close_paths.append(out_p)

    if HAS_PIL:
        sheet = Image.new("RGB", (512 * 4, 640), (24, 28, 32))
        for idx, p in enumerate(turn_paths):
            sheet.paste(Image.open(p).resize((512, 640)), (idx * 512, 0))
        sheet.save(PREVIEW_OUT, format="PNG")
        print(f"[PREVIEW] Saved Katell 4-panel turnaround -> {PREVIEW_OUT}")

        csheet = Image.new("RGB", (512 * 3, 512), (24, 28, 32))
        for idx, p in enumerate(close_paths):
            csheet.paste(Image.open(p).resize((512, 512)), (idx * 512, 0))
        csheet.save(CLOSEUP_OUT, format="PNG")
        print(f"[PREVIEW] Saved Katell 3-panel close-up -> {CLOSEUP_OUT}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--render-preview", action="store_true")
    args = parser.parse_args(argv)
    build_and_export(render_preview=args.render_preview)


if __name__ == "__main__":
    main()
