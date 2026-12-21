#!/usr/bin/env python3
"""
PENN-AR-BED : LE VOILE D'YS — V10 Blender 4.0 Character Pipeline: Tavern Patrons
================================================================================
Builds two richly sculpted, rigged, WebP-compressed V9-contract Breton villagers
sharing the exact 24 deform bones (+ 3 sockets) and `fwd = -1.0` convention
(`-Y` in Blender => faces `+Z` in glTF/Three.js):

  1. public/models/npc_tavern_sailor.glb
     Weathered Breton fisherman (`face_passeur`, no eyepatch) in knit wool watch cap,
     coarse oatmeal linen tunic, oiled dark-slate wool vest with shoulder straps, thick
     wool neck scarf, rope belt, cuffed leather boots, and grizzled beard.
     Smooth cyclic Bezier `WarmHands` (4.0s) clip: seated pose (hips ≈ 0.52m for 0.48m
     oak stool, knees bent, boots flat at Y ≈ 0), leaning forward warming/rubbing hands.

  2. public/models/npc_tavern_keeper.glb
     Sturdy Breton innkeeper (`face_barde`, no eyepatch) in rolled-sleeve linen shirt,
     heavy leather waistcoat, full front canvas/leather apron with neck strap, snug belt
     with bronze medallion & 3 forged iron cellar keys, sculpted upright oak cider tankard
     aligned directly in posed Hand_R frame (`WeaponSocket`).
     Smooth cyclic Bezier `IdleTend` (4.5s) clip: relaxed stance, left hand on hip,
     periodic friendly tankard lift/swirl, warm nodding & breathing.

Reuses `/tmp/pab_char_pbr_textures/` staged into `/tmp/pab_villagers_pbr_opt/`,
clamping `face_*_roughness >= 188`.

Usage:
  blender -b --python scripts/blender_build_villagers.py -- [--render-preview]
"""

import os
import sys
import math
import json
import struct
import argparse

import numpy as np
from PIL import Image

import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "models")
TEX_SRC_DIR = "/tmp/pab_char_pbr_textures"
TEX_OPT_DIR = "/tmp/pab_villagers_pbr_opt"
PREVIEW_DIR = "/tmp/pab_villagers_previews"
PREVIEW_OUT = "/tmp/pab_villagers_preview.png"

ALBEDO_SIZE = 1024
NORMAL_SIZE = 1024
ORM_SIZE = 512
EXPORT_WEBP_QUALITY = 80

USED_STEMS = {
    "face_passeur",
    "face_barde",
    "grizzled_skin_beard",
    "yann_silver_beard",
    "hair_braid",
    "wet_oilskin",
    "traveler_cloak_wool",
    "marsh_peat_linen",
    "yann_whipstitch_coat",
    "weathered_wood",
    "forged_iron",
    "celtic_bronze_ornate",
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

# Canonical FACE_UV_GUIDE landmarks matching generate_char_textures.py & blender_build_katell.py
FACE_EYE_U_CENTER_RIGHT = 0.375
FACE_EYE_U_CENTER_LEFT = 0.625
FACE_EYE_V = 0.568
FACE_EYE_XR_UNSCALED = 0.0306
FACE_Z_EYE_UNSCALED = 1.752
FACE_W_WORLD_UNSCALED = FACE_EYE_XR_UNSCALED * 2.0 / (FACE_EYE_U_CENTER_LEFT - FACE_EYE_U_CENTER_RIGHT)
FACE_H_WORLD_UNSCALED = 0.256

SAILOR_SPEC = {
    "id": "npc_tavern_sailor",
    "height": 1.76,
    "fwd": -1.0,
    "shoulder_w": 1.07,
    "chest_w": 1.08,
    "chest_d": 1.06,
    "waist_w": 1.02,
    "hip_w": 1.04,
    "limb_r": 1.06,
    "head_scale": 1.00,
    "clip": "WarmHands",
}

KEEPER_SPEC = {
    "id": "npc_tavern_keeper",
    "height": 1.80,
    "fwd": -1.0,
    "shoulder_w": 1.15,
    "chest_w": 1.16,
    "chest_d": 1.16,
    "waist_w": 1.15,
    "hip_w": 1.10,
    "limb_r": 1.13,
    "head_scale": 1.01,
    "clip": "IdleTend",
}


# =============================================================================
# TEXTURE STAGING (CLAMP `face_*_roughness >= 188`)
# =============================================================================
def prepare_villager_textures():
    os.makedirs(TEX_OPT_DIR, exist_ok=True)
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
        if img.size[0] != size or img.size[1] != size:
            img = img.resize((size, size), Image.Resampling.LANCZOS)

        if stem.startswith("face_") and stem.endswith("_roughness"):
            arr = np.maximum(np.asarray(img, dtype=np.uint8), 188)
            img = Image.fromarray(arr, mode="L")

        img.save(dst, format="PNG", optimize=True)
        tex_map[stem] = dst
    return tex_map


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
    out.location = (620, 0)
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
    return mat


def build_sailor_materials(tex_map):
    return {
        "face": make_pbr_mat(
            "Mat_SailorFace", tex_map, "face_passeur",
            roughness_val=-1.0, normal_strength=0.72, extension="EXTEND",
        ),
        "skin": make_pbr_mat(
            "Mat_SailorSkin", tex_map, "grizzled_skin_beard",
            fallback_color=(0.24, 0.145, 0.105, 1.0), use_solid_albedo=True,
            roughness_val=0.82, normal_strength=0.28, uv_scale=(1.4, 1.4),
        ),
        "linen_tunic": make_pbr_mat(
            "Mat_SailorLinen", tex_map, "marsh_peat_linen",
            fallback_color=(0.125, 0.112, 0.080, 1.0), use_solid_albedo=True,
            roughness_val=0.92, normal_strength=0.94,
            uv_scale=(1.8, 0.50), uv_offset=(0.0, 0.42),
        ),
        "oil_vest": make_pbr_mat(
            "Mat_SailorOilVest", tex_map, "wet_oilskin",
            tint_color=(0.76, 0.84, 0.94), tint_fac=0.45,
            roughness_val=-1.0, normal_strength=1.08, uv_scale=(1.4, 1.4),
            double_sided=True,
        ),
        "trousers": make_pbr_mat(
            "Mat_SailorTrousers", tex_map, "traveler_cloak_wool",
            tint_color=(0.48, 0.50, 0.49), tint_fac=0.82,
            roughness_val=0.90, normal_strength=0.90,
            uv_scale=(1.4, 0.60), uv_offset=(0.0, 0.34),
        ),
        "watch_cap": make_pbr_mat(
            "Mat_SailorCap", tex_map, "traveler_cloak_wool",
            tint_color=(0.78, 0.36, 0.24), tint_fac=0.72,
            roughness_val=0.94, normal_strength=1.12,
            uv_scale=(1.8, 0.55), uv_offset=(0.0, 0.38), double_sided=True,
        ),
        "neck_scarf": make_pbr_mat(
            "Mat_SailorScarf", tex_map, "traveler_cloak_wool",
            tint_color=(0.46, 0.52, 0.44), tint_fac=0.68,
            roughness_val=-1.0, normal_strength=1.05,
            uv_scale=(1.0, 0.72), uv_offset=(0.0, 0.24), double_sided=True,
        ),
        "beard": make_pbr_mat(
            "Mat_SailorBeard", tex_map, "yann_silver_beard",
            tint_color=(0.50, 0.44, 0.38), tint_fac=0.82,
            roughness_val=0.86, normal_strength=1.05, uv_scale=(1.4, 1.4),
        ),
        "boots": make_pbr_mat(
            "Mat_SailorBoots", tex_map, "yann_whipstitch_coat",
            tint_color=(0.36, 0.24, 0.17), tint_fac=0.82,
            roughness_val=0.66, normal_strength=0.98, uv_scale=(1.6, 1.6),
        ),
        "rope_belt": make_pbr_mat(
            "Mat_SailorRope", tex_map, "weathered_wood",
            fallback_color=(0.30, 0.24, 0.14, 1.0), use_solid_albedo=True,
            roughness_val=0.93, normal_strength=1.05, uv_scale=(2.2, 0.52), uv_offset=(0.0, 0.24),
        ),
    }


def build_keeper_materials(tex_map):
    return {
        "face": make_pbr_mat(
            "Mat_KeeperFace", tex_map, "face_barde",
            roughness_val=-1.0, normal_strength=0.72, extension="EXTEND",
        ),
        "skin": make_pbr_mat(
            "Mat_KeeperSkin", tex_map, "grizzled_skin_beard",
            fallback_color=(0.25, 0.145, 0.10, 1.0), use_solid_albedo=True,
            roughness_val=0.82, normal_strength=0.26, uv_scale=(1.4, 1.4),
        ),
        "linen_shirt": make_pbr_mat(
            "Mat_KeeperShirt", tex_map, "marsh_peat_linen",
            fallback_color=(0.165, 0.130, 0.092, 1.0), use_solid_albedo=True,
            roughness_val=0.91, normal_strength=0.92,
            uv_scale=(1.8, 0.50), uv_offset=(0.0, 0.42),
        ),
        "waistcoat": make_pbr_mat(
            "Mat_KeeperWaistcoat", tex_map, "yann_whipstitch_coat",
            tint_color=(0.48, 0.30, 0.21), tint_fac=0.78,
            roughness_val=0.78, normal_strength=1.04, uv_scale=(1.5, 1.5),
            double_sided=True,
        ),
        "apron": make_pbr_mat(
            "Mat_KeeperApron", tex_map, "traveler_cloak_wool",
            tint_color=(0.46, 0.35, 0.25), tint_fac=0.78,
            roughness_val=0.89, normal_strength=0.98,
            uv_scale=(1.2, 0.65), uv_offset=(0.0, 0.32), double_sided=True,
        ),
        "trousers": make_pbr_mat(
            "Mat_KeeperTrousers", tex_map, "traveler_cloak_wool",
            tint_color=(0.40, 0.42, 0.44), tint_fac=0.84,
            roughness_val=0.90, normal_strength=0.88,
            uv_scale=(1.4, 0.60), uv_offset=(0.0, 0.34),
        ),
        "hair_beard": make_pbr_mat(
            "Mat_KeeperHair", tex_map, "hair_braid",
            tint_color=(0.56, 0.44, 0.34), tint_fac=0.58,
            roughness_val=0.84, normal_strength=1.02, uv_scale=(1.5, 1.4),
        ),
        "leather": make_pbr_mat(
            "Mat_KeeperLeather", tex_map, "yann_whipstitch_coat",
            tint_color=(0.30, 0.20, 0.14), tint_fac=0.84,
            roughness_val=0.64, normal_strength=0.96, uv_scale=(1.6, 1.6),
        ),
        "iron": make_pbr_mat(
            "Mat_KeeperIron", tex_map, "forged_iron",
            metallic_val=-1.0, roughness_val=-1.0, normal_strength=0.95,
        ),
        "bronze": make_pbr_mat(
            "Mat_KeeperBronze", tex_map, "celtic_bronze_ornate",
            metallic_val=-1.0, roughness_val=-1.0, normal_strength=1.0, extension="EXTEND",
        ),
        "oak_tankard": make_pbr_mat(
            "Mat_KeeperTankardOak", tex_map, "weathered_wood",
            roughness_val=0.72, normal_strength=1.05,
            uv_scale=(1.2, 0.56), uv_offset=(0.0, 0.22),
        ),
        "cider_foam": make_pbr_mat(
            "Mat_KeeperCiderFoam", tex_map, None,
            fallback_color=(0.78, 0.60, 0.28, 1.0),
            roughness_val=0.45, use_vcol_ao=False,
        ),
    }


# =============================================================================
# SKELETON & ARMATURE (EXACT V9 24 DEFORM + 3 SOCKET BONES)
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
    j["cloak_top"] = Vector((0.0, -0.135 * fwd * s, 1.410 * s))
    j["cloak_mid"] = Vector((0.0, -0.175 * fwd * s, 1.120 * s))
    j["cloak_hem"] = Vector((0.0, -0.205 * fwd * s, 0.840 * s))
    j["cloak_tip"] = Vector((0.0, -0.220 * fwd * s, 0.620 * s))
    j["lantern_socket"] = Vector((0.205 * rgt * spec["hip_w"] * s, 0.025 * fwd * s, 0.900 * s))
    j["weapon_socket"] = j["ha_R"].lerp(j["ha_tip_R"], 0.48)
    j["back_weapon_socket"] = Vector((0.0, -0.145 * fwd * s, 1.350 * s))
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
    add_bone("LanternSocket", joints["lantern_socket"], joints["lantern_socket"] + Vector((0, 0, -0.08 * s)), "Hips", False, deform=False)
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
        out.append(0.5 * (2.0 * p1 + (-p0 + p2) * t + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2 + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3))
    return out


def _add_tube(bm, points, radii, n_seg=8, oval_b=1.0, mat_index=0, cap_start=True, cap_end=True, uv_layer=None, uv_v_scale=1.0):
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
        ring = [bm.verts.new(pt + n_vec * (math.cos(k / n_seg * 2.0 * math.pi) * r) + b_vec * (math.sin(k / n_seg * 2.0 * math.pi) * r * oval_b)) for k in range(n_seg)]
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


def finalize_mesh(name, bm, materials, subsurf_levels=1, solidify_thickness=0.0, uv_mode="cylindrical", ao_bias_fn=None):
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
        if domain == "CLOAK":
            raw = smooth_chain(p, ["Chest", "CloakTop", "CloakMid", "CloakHem"], falloff=0.16)
        elif domain == "APRON":
            if z >= z_hips + 0.02 * s:
                raw = smooth_chain(p, ["Hips", "Spine", "Spine1", "Chest"], falloff=0.12)
            else:
                drop = max(0.0, min(1.0, (z_hips + 0.02 * s - z) / (0.50 * s)))
                w_r = 0.5 + 0.5 * max(-1.0, min(1.0, x_r / (0.12 * s)))
                raw = {"Hips": max(0.22, 1.0 - drop * 0.72), "Thigh_R": drop * 0.65 * w_r, "Thigh_L": drop * 0.65 * (1.0 - w_r)}
        elif domain == "TORSO":
            raw = smooth_chain(p, ["Hips", "Spine", "Spine1", "Chest", "Neck"], falloff=0.12)
            if z > z_chest - 0.03 * s:
                if x_r > 0.12 * s:
                    raw["Shoulder_R"] = raw.get("Shoulder_R", 0.0) + 1.2 * min(1.0, (x_r - 0.12 * s) / (0.09 * s))
                elif x_r < -0.12 * s:
                    raw["Shoulder_L"] = raw.get("Shoulder_L", 0.0) + 1.2 * min(1.0, (-x_r - 0.12 * s) / (0.09 * s))
        else:
            d_arm_r = min(_point_seg_dist(p, *segs[b]) for b in ("UpperArm_R", "ForeArm_R", "Hand_R"))
            d_arm_l = min(_point_seg_dist(p, *segs[b]) for b in ("UpperArm_L", "ForeArm_L", "Hand_L"))
            if (x_r > ua_x_abs * 0.85) and (z > 0.76 * s) and (d_arm_r < 0.13 * s):
                raw = {"Hand_R": 1.0} if _point_seg_dist(p, *segs["Hand_R"]) < 0.095 * s and (p - joints["ha_R"]).dot((joints["ha_tip_R"] - joints["ha_R"]).normalized()) > -0.01 * s else smooth_chain(p, ["Chest", "Shoulder_R", "UpperArm_R", "ForeArm_R", "Hand_R"], falloff=0.09)
                if x_r > ua_x_abs + 0.04 * s:
                    raw.pop("Chest", None)
            elif (x_r < -ua_x_abs * 0.85) and (z > 0.76 * s) and (d_arm_l < 0.13 * s):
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


def _add_jaw_beard_shell(bm, uv_layer, s, hs, fwd, rgt, mat_idx, length_drop=0.072, chin_fwd=0.118, cheek_hi=1.706, fullness=1.0):
    n_u, n_v = 13, 6
    grid = []
    for iv in range(n_v):
        tv = iv / (n_v - 1)
        row = []
        for iu in range(n_u):
            tu = (iu / (n_u - 1) - 0.5) * 2.0
            ang = tu * 1.28
            ca = math.cos(ang)
            w_env = (0.094 * hs + 0.014 * fullness * math.sin(tv * math.pi)) * (1.0 - 0.36 * (tv ** 1.5))
            d_env = 0.098 * hs + (chin_fwd - 0.098) * hs * (ca ** 2) + 0.018 * fullness * math.sin(tv * math.pi)
            tuft = (math.sin(tu * math.pi * 6.0) * 0.0045 + math.cos(tu * math.pi * 10.0) * 0.002) * tv * fullness
            rx = math.sin(ang) * (w_env + tuft) * s * rgt
            ry = (ca * d_env + 0.008 * hs + tuft) * s * fwd
            z_top = (1.648 + (cheek_hi - 1.648) * (abs(tu) ** 1.55)) * s
            drop = (length_drop * (0.48 + 0.52 * (ca ** 1.4)) + abs(math.sin(tu * math.pi * 5.0)) * 0.008) * s
            row.append(bm.verts.new((rx, ry, z_top - tv * drop)))
        grid.append(row)
    for iv in range(n_v - 1):
        for iu in range(n_u - 1):
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f.material_index = mat_idx
            f.smooth = True
            f.loops[0][uv_layer].uv = (iu / (n_u - 1) * 1.4, 1.0 - iv / (n_v - 1))
            f.loops[1][uv_layer].uv = ((iu + 1) / (n_u - 1) * 1.4, 1.0 - iv / (n_v - 1))
            f.loops[2][uv_layer].uv = ((iu + 1) / (n_u - 1) * 1.4, 1.0 - (iv + 1) / (n_v - 1))
            f.loops[3][uv_layer].uv = (iu / (n_u - 1) * 1.4, 1.0 - (iv + 1) / (n_v - 1))
    for iu in range(n_u):
        grid[0][iu].co.x *= 0.90
        grid[0][iu].co.y -= 0.008 * hs * fwd * s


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
# SHARED MANIFOLD 24-SEGMENT SUBSURF BODY BUILDER
# =============================================================================
def build_male_body(spec, joints, body_mats, name, bare_forearms=False, hand_grip_r=0.45, hand_grip_l=0.45):
    """body_mats: [shirt/tunic, trousers, boots, skin, cuff, face]"""
    s, fwd, rgt = joints["s"], joints["fwd"], joints["rgt"]
    sw, cw, cd, ww, hw, lr, hs = spec["shoulder_w"], spec["chest_w"], spec["chest_d"], spec["waist_w"], spec["hip_w"], spec["limb_r"], spec["head_scale"]
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    M_SHIRT, M_TROUS, M_BOOT, M_SKIN, M_CUFF, M_FACE = 0, 1, 2, 3, 4, 5
    N = 24
    stations = [
        (0.905, 0.165 * hw, 0.115 * cd, 0.125 * cd, 0.000, "pelvis_bot", M_TROUS),
        (0.975, 0.168 * hw, 0.120 * cd, 0.126 * cd, 0.000, "pelvis_top", M_TROUS),
        (1.075, 0.148 * ww, 0.126 * cd, 0.106 * cd, 0.005, "waist",      M_SHIRT),
        (1.190, 0.166 * cw, 0.138 * cd, 0.116 * cd, 0.005, "rib_low",    M_SHIRT),
        (1.305, 0.184 * cw, 0.144 * cd, 0.124 * cd, 0.003, "chest_low",  M_SHIRT),
        (1.410, 0.204 * sw, 0.136 * cd, 0.128 * cd, -0.004, "chest_mid", M_SHIRT),
        (1.495, 0.198 * sw, 0.114 * cd, 0.116 * cd, -0.004, "sh_top",    M_SHIRT),
        (1.545, 0.080 * hs, 0.072 * hs, 0.074 * hs, -0.002, "neck_base", M_SKIN),
        (1.594, 0.068 * hs, 0.062 * hs, 0.064 * hs, 0.004, "neck_top",   M_SKIN),
        (1.622, 0.058 * hs, 0.075 * hs, 0.060 * hs, 0.011, "jaw_under",  M_SKIN),
        (1.640, 0.064 * hs, 0.090 * hs, 0.068 * hs, 0.014, "chin_bot",   M_SKIN),
        (1.656, 0.070 * hs, 0.096 * hs, 0.076 * hs, 0.015, "chin_boss",  M_SKIN),
        (1.672, 0.075 * hs, 0.099 * hs, 0.084 * hs, 0.014, "labio",      M_SKIN),
        (1.685, 0.078 * hs, 0.102 * hs, 0.089 * hs, 0.014, "lips",       M_SKIN),
        (1.698, 0.080 * hs, 0.102 * hs, 0.093 * hs, 0.013, "philtrum",   M_SKIN),
        (1.713, 0.082 * hs, 0.103 * hs, 0.098 * hs, 0.012, "nose_tip",   M_SKIN),
        (1.732, 0.083 * hs, 0.102 * hs, 0.103 * hs, 0.011, "cheek",      M_SKIN),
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
                y += 0.024 * hs * s * fwd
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
        is_face = 1.622 <= st_lo[0] and st_hi[0] <= 1.825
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
                # Use lower station material so shoulders (sh_top -> neck_base) stay fully clothed in M_SHIRT!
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
        f.material_index = M_TROUS
        f.smooth = True
    leg_r_top = [pb[18], pb[19], pb[20], pb[21], pb[22], pb[23], pb[0], pb[1], pb[2], pb[3], pb[4], pb[5], c1R, c2R]
    leg_l_top = [pb[6], pb[7], pb[8], pb[9], pb[10], pb[11], pb[12], pb[13], pb[14], pb[15], pb[16], pb[17], c2L, c1L]

    for start_loop, side in ((leg_r_top, 1.0), (leg_l_top, -1.0)):
        n_l = len(start_loop)
        hx = joints[f"th_{'R' if side > 0 else 'L'}"].x
        base_angles = [math.atan2(v.co.y * fwd, (v.co.x - hx) * rgt) for v in start_loop]
        leg_st = [
            (0.790, 1.00, 0.002, 0.098 * lr, 0.100 * lr, M_TROUS, "th_hi"),
            (0.650, 1.00, 0.006, 0.088 * lr, 0.090 * lr, M_TROUS, "th_lo"),
            (0.505, 1.01, 0.012, 0.072 * lr, 0.076 * lr, M_TROUS, "knee"),
            (0.390, 1.02, -0.004, 0.078 * lr, 0.082 * lr, M_BOOT, "boot_cuff_hi"),
            (0.340, 1.02, -0.005, 0.076 * lr, 0.080 * lr, M_BOOT, "boot_cuff_lo"),
            (0.275, 1.02, -0.006, 0.066 * lr, 0.070 * lr, M_BOOT, "calf"),
            (0.115, 1.02, -0.010, 0.056 * lr, 0.064 * lr, M_BOOT, "ankle"),
            (0.062, 1.02, 0.022, 0.064 * lr, 0.108 * lr, M_BOOT, "instep"),
            (0.022, 1.02, 0.036, 0.068 * lr, 0.120 * lr, M_BOOT, "welt"),
            (0.000, 1.02, 0.034, 0.064 * lr, 0.116 * lr, M_BOOT, "sole"),
        ]
        prev = start_loop
        for si, (zu, cxm, yo, rxu, ryu, mi, tag) in enumerate(leg_st):
            cur = []
            for ang in base_angles:
                ca, sa = math.cos(ang), math.sin(ang)
                rx, ry = rxu * s, ryu * s
                if tag in ("instep", "welt", "sole"):
                    # Broad chunky rounded-square medieval boot toes (never pointy!)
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

        if bare_forearms:
            arm_st = [
                (p_ua.lerp(p_fa, 0.14), 0.068 * lr, 0.072 * lr, M_SHIRT),
                (p_ua.lerp(p_fa, 0.50), 0.060 * lr, 0.062 * lr, M_SHIRT),
                (p_ua.lerp(p_fa, 0.85), 0.058 * lr, 0.060 * lr, M_SHIRT),
                (p_fa,                  0.063 * lr, 0.065 * lr, M_CUFF),
                (p_fa.lerp(p_ha, 0.22), 0.064 * lr, 0.066 * lr, M_CUFF),
                (p_fa.lerp(p_ha, 0.30), 0.044 * lr, 0.042 * lr, M_SKIN),
                (p_fa.lerp(p_ha, 0.72), 0.039 * lr, 0.037 * lr, M_SKIN),
                (p_ha,                  0.030 * lr, 0.024 * lr, M_SKIN),
            ]
        else:
            arm_st = [
                (p_ua.lerp(p_fa, 0.14), 0.066 * lr, 0.070 * lr, M_SHIRT),
                (p_ua.lerp(p_fa, 0.48), 0.058 * lr, 0.060 * lr, M_SHIRT),
                (p_ua.lerp(p_fa, 0.85), 0.054 * lr, 0.056 * lr, M_SHIRT),
                (p_fa,                  0.052 * lr, 0.054 * lr, M_SHIRT),
                (p_fa.lerp(p_ha, 0.28), 0.054 * lr, 0.052 * lr, M_SHIRT),
                (p_fa.lerp(p_ha, 0.74), 0.048 * lr, 0.046 * lr, M_SHIRT),
                (p_fa.lerp(p_ha, 0.88), 0.052 * lr, 0.050 * lr, M_CUFF),
                (p_ha,                  0.030 * lr, 0.024 * lr, M_SKIN),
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
        _add_five_finger_hand(bm, uv_layer, wf[0], wf[1], wf[2], wf[3], s, lr, M_SKIN, hand_grip_r if side > 0 else hand_grip_l)

    return finalize_mesh(name, bm, body_mats, subsurf_levels=1)


# =============================================================================
# SAILOR GARMENTS (SNUG WATCH CAP, FULL OILED VEST, SCARF, ROPE BELT, BEARD)
# =============================================================================
def equip_sailor(spec, joints, mats, arm_obj):
    s, fwd, rgt = joints["s"], joints["fwd"], joints["rgt"]
    cw, cd, ww, hw, hs = spec["chest_w"], spec["chest_d"], spec["waist_w"], spec["hip_w"], spec["head_scale"]

    # 1. Snug low-profile rolled-brim Breton knit beanie sitting closer to the brow
    bm_cap = bmesh.new()
    uv_c = bm_cap.loops.layers.uv.new("UVMap")
    cap_st = [
        (1.748, 0.100 * hs, 0.118 * hs, 0.126 * hs, 0.008),
        (1.776, 0.108 * hs, 0.126 * hs, 0.132 * hs, 0.006),
        (1.798, 0.102 * hs, 0.118 * hs, 0.126 * hs, 0.002),
        (1.826, 0.092 * hs, 0.104 * hs, 0.118 * hs, -0.008),
        (1.856, 0.070 * hs, 0.078 * hs, 0.096 * hs, -0.022),
        (1.874, 0.036 * hs, 0.044 * hs, 0.058 * hs, -0.036),
    ]
    n_seg = 22
    rings = []
    for si, (zu, rx, ryf, ryb, yo) in enumerate(cap_st):
        row = []
        for k in range(n_seg):
            ang = (k / n_seg) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            rib = (1.0 + 0.020 * math.sin(ang * 14.0)) if si <= 1 else 1.0
            row.append(bm_cap.verts.new((ca * rx * s * rib * rgt, (sa * (ryf if sa >= 0 else ryb) * rib + yo) * s * fwd, zu * s)))
        rings.append(row)
    for si in range(len(rings) - 1):
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            f = bm_cap.faces.new((rings[si][k], rings[si][kn], rings[si + 1][kn], rings[si + 1][k]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_c].uv = (k / n_seg * 2.0, si / 5.0)
            f.loops[1][uv_c].uv = ((k + 1) / n_seg * 2.0, si / 5.0)
            f.loops[2][uv_c].uv = ((k + 1) / n_seg * 2.0, (si + 1) / 5.0)
            f.loops[3][uv_c].uv = (k / n_seg * 2.0, (si + 1) / 5.0)
    top_c = bm_cap.verts.new((0.0, -0.044 * fwd * s, 1.882 * s))
    for k in range(n_seg):
        f = bm_cap.faces.new((rings[-1][k], rings[-1][(k + 1) % n_seg], top_c))
        f.material_index = 0
        f.smooth = True
    bind_and_weight(finalize_mesh("Sailor_WatchCap", bm_cap, [mats["watch_cap"]], subsurf_levels=1, solidify_thickness=0.009), arm_obj, joints, rigid_bone="Head")

    # 2. Lush grizzled salt-and-pepper fisherman beard
    bm_bd = bmesh.new()
    uv_bd = bm_bd.loops.layers.uv.new("UVMap")
    _add_jaw_beard_shell(bm_bd, uv_bd, s, hs, fwd, rgt, 0, length_drop=0.086, chin_fwd=0.120, cheek_hi=1.704, fullness=1.15)
    bind_and_weight(finalize_mesh("Sailor_Beard", bm_bd, [mats["beard"]], subsurf_levels=1, solidify_thickness=0.010), arm_obj, joints, rigid_bone="Head")

    # 3. Oiled slate wool vest covering full shoulders & back with open front placket
    bm_v = bmesh.new()
    uv_v = bm_v.loops.layers.uv.new("UVMap")
    v_st = [
        (0.95, 0.180 * hw, 0.132 * cd, 0.136 * cd),
        (1.07, 0.160 * ww, 0.138 * cd, 0.118 * cd),
        (1.20, 0.178 * cw, 0.152 * cd, 0.128 * cd),
        (1.34, 0.194 * cw, 0.158 * cd, 0.136 * cd),
        (1.485, 0.196 * spec["shoulder_w"], 0.122 * cd, 0.120 * cd),
    ]
    n_vs = 20
    vr = []
    for zu, rx, ryf, ryb in v_st:
        row = []
        for k in range(n_vs):
            ang = (k / (n_vs - 1)) * 1.84 * math.pi + 0.08 * math.pi
            ca, sa = math.sin(ang), math.cos(ang)
            row.append(bm_v.verts.new((ca * rx * s * rgt, (sa * (ryf if sa >= 0 else ryb)) * s * fwd, zu * s)))
        vr.append(row)
    for si in range(len(vr) - 1):
        for k in range(n_vs - 1):
            f = bm_v.faces.new((vr[si][k], vr[si][k + 1], vr[si + 1][k + 1], vr[si + 1][k]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_v].uv = (k / (n_vs - 1) * 1.6, si / 4.0)
            f.loops[1][uv_v].uv = ((k + 1) / (n_vs - 1) * 1.6, si / 4.0)
            f.loops[2][uv_v].uv = ((k + 1) / (n_vs - 1) * 1.6, (si + 1) / 4.0)
            f.loops[3][uv_v].uv = (k / (n_vs - 1) * 1.6, (si + 1) / 4.0)
    bind_and_weight(finalize_mesh("Sailor_OilVest", bm_v, [mats["oil_vest"]], subsurf_levels=1, solidify_thickness=0.015), arm_obj, joints, domain="TORSO")

    # 4. Snug twisted hemp rope waist belt + knotted ends
    bm_bl = bmesh.new()
    uv_bl = bm_bl.loops.layers.uv.new("UVMap")
    b_pts = [Vector((math.cos(k / 20.0 * 2.0 * math.pi) * 0.165 * ww * s * rgt, math.sin(k / 20.0 * 2.0 * math.pi) * 0.145 * cd * s * fwd, 1.072 * s)) for k in range(21)]
    _add_tube(bm_bl, b_pts, [0.016 * s] * 21, n_seg=7, mat_index=0, cap_start=False, cap_end=False, uv_layer=uv_bl, uv_v_scale=4.0)
    for dx_t in (-0.016, 0.020):
        _add_tube(bm_bl, _catmull_rom_sample([
            (dx_t * s * rgt, 0.146 * cd * s * fwd, 1.068 * s),
            (dx_t * 1.5 * s * rgt, 0.160 * cd * s * fwd, 0.96 * s),
            (dx_t * 1.9 * s * rgt, 0.166 * cd * s * fwd, 0.87 * s),
        ], 6), [0.014 * s, 0.012 * s, 0.010 * s, 0.010 * s, 0.008 * s, 0.007 * s], n_seg=6, mat_index=0, uv_layer=uv_bl)
    bind_and_weight(finalize_mesh("Sailor_RopeBelt", bm_bl, [mats["rope_belt"]], subsurf_levels=0), arm_obj, joints, rigid_bone="Hips")

    # 5. Thick knitted Breton neck scarf tucked snugly against back (zero protruding flap!)
    bm_sc = bmesh.new()
    uv_sc = bm_sc.loops.layers.uv.new("UVMap")
    sc_pts = [Vector((math.cos(k / 18.0 * 2.0 * math.pi) * 0.114 * s * rgt, (math.sin(k / 18.0 * 2.0 * math.pi) * 0.106 - 0.004) * s * fwd, (1.518 + 0.010 * math.sin(k / 18.0 * 4.0 * math.pi)) * s)) for k in range(19)]
    _add_tube(bm_sc, sc_pts, [0.046 * s] * 19, n_seg=8, oval_b=0.72, mat_index=0, cap_start=False, cap_end=False, uv_layer=uv_sc, uv_v_scale=2.5)
    g_n, g_m = 6, 7
    grid = []
    for iv in range(g_m):
        tv = iv / (g_m - 1)
        row = []
        for iu in range(g_n):
            tu = (iu / (g_n - 1) - 0.5) * 2.0
            hw_s = 0.068 * (1.0 - 0.15 * tv)
            # Tuck right onto the upper spine/vest back (no rearward jut!)
            row.append(bm_sc.verts.new((tu * hw_s * s * rgt, (-0.116 - 0.014 * tv) * s * fwd, (1.46 - 0.24 * tv) * s)))
        grid.append(row)
    for iv in range(g_m - 1):
        for iu in range(g_n - 1):
            f = bm_sc.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_sc].uv = (iu / (g_n - 1), 1.0 - iv / (g_m - 1))
            f.loops[1][uv_sc].uv = ((iu + 1) / (g_n - 1), 1.0 - iv / (g_m - 1))
            f.loops[2][uv_sc].uv = ((iu + 1) / (g_n - 1), 1.0 - (iv + 1) / (g_m - 1))
            f.loops[3][uv_sc].uv = (iu / (g_n - 1), 1.0 - (iv + 1) / (g_m - 1))
    bind_and_weight(finalize_mesh("Sailor_WoolScarf", bm_sc, [mats["neck_scarf"]], subsurf_levels=1, solidify_thickness=0.009), arm_obj, joints, domain="CLOAK")


# =============================================================================
# KEEPER GARMENTS (WAISTCOAT, APRON + STRAP, SNUG BELT + KEYS, UPRIGHT TANKARD)
# =============================================================================
def equip_keeper(spec, joints, mats, arm_obj, tankard_up_rest):
    s, fwd, rgt = joints["s"], joints["fwd"], joints["rgt"]
    cw, cd, ww, hw, hs = spec["chest_w"], spec["chest_d"], spec["waist_w"], spec["hip_w"], spec["head_scale"]

    # 1. Fuller swept medieval dark-brown hair cap & trimmed beard
    bm_hb = bmesh.new()
    uv_hb = bm_hb.loops.layers.uv.new("UVMap")
    _add_jaw_beard_shell(bm_hb, uv_hb, s, hs, fwd, rgt, 0, length_drop=0.056, chin_fwd=0.114, cheek_hi=1.706, fullness=0.96)
    h_st = [
        (1.716, 0.095 * hs, 0.090 * hs, 0.118 * hs, -0.012),
        (1.758, 0.098 * hs, 0.096 * hs, 0.122 * hs, -0.008),
        (1.800, 0.099 * hs, 0.106 * hs, 0.122 * hs, -0.002),
        (1.842, 0.088 * hs, 0.098 * hs, 0.112 * hs, 0.000),
        (1.876, 0.056 * hs, 0.068 * hs, 0.074 * hs, 0.002),
    ]
    n_h = 20
    hr = []
    for zu, rx, ryf, ryb, yo in h_st:
        row = []
        for k in range(n_h):
            ang = (k / n_h) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            if sa > 0.42 and zu < 1.81:
                row.append(bm_hb.verts.new((ca * rx * s * rgt, (sa * ryf * 0.92 + yo) * s * fwd, (zu + 0.068 * (sa - 0.42)) * s)))
            else:
                row.append(bm_hb.verts.new((ca * rx * s * rgt, (sa * (ryf if sa >= 0 else ryb) + yo) * s * fwd, zu * s)))
        hr.append(row)
    for si in range(len(hr) - 1):
        for k in range(n_h):
            kn = (k + 1) % n_h
            f = bm_hb.faces.new((hr[si][k], hr[si][kn], hr[si + 1][kn], hr[si + 1][k]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_hb].uv = (k / n_h * 1.6, si / 4.0)
            f.loops[1][uv_hb].uv = ((k + 1) / n_h * 1.6, si / 4.0)
            f.loops[2][uv_hb].uv = ((k + 1) / n_h * 1.6, (si + 1) / 4.0)
            f.loops[3][uv_hb].uv = (k / n_h * 1.6, (si + 1) / 4.0)
    hc = bm_hb.verts.new((0.0, 0.002 * fwd * s, 1.890 * s))
    for k in range(n_h):
        f = bm_hb.faces.new((hr[-1][k], hr[-1][(k + 1) % n_h], hc))
        f.material_index = 0
        f.smooth = True
    bind_and_weight(finalize_mesh("Keeper_HairBeard", bm_hb, [mats["hair_beard"]], subsurf_levels=1), arm_obj, joints, rigid_bone="Head")

    # 2. Stout buttoned leather waistcoat covering shoulders cleanly + snug rolled kerchief collar
    bm_wc = bmesh.new()
    uv_wc = bm_wc.loops.layers.uv.new("UVMap")
    wc_st = [
        (0.95, 0.184 * hw, 0.140 * cd, 0.140 * cd),
        (1.07, 0.166 * ww, 0.148 * cd, 0.122 * cd),
        (1.20, 0.182 * cw, 0.156 * cd, 0.130 * cd),
        (1.33, 0.198 * cw, 0.160 * cd, 0.136 * cd),
        (1.485, 0.200 * spec["shoulder_w"], 0.122 * cd, 0.122 * cd),
    ]
    n_ws = 22
    wr = []
    for zu, rx, ryf, ryb in wc_st:
        row = []
        for k in range(n_ws):
            ang = (k / (n_ws - 1)) * 1.88 * math.pi + 0.06 * math.pi
            ca, sa = math.sin(ang), math.cos(ang)
            row.append(bm_wc.verts.new((ca * rx * s * rgt, (sa * (ryf if sa >= 0 else ryb)) * s * fwd, zu * s)))
        wr.append(row)
    for si in range(len(wr) - 1):
        for k in range(n_ws - 1):
            f = bm_wc.faces.new((wr[si][k], wr[si][k + 1], wr[si + 1][k + 1], wr[si + 1][k]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_wc].uv = (k / (n_ws - 1) * 1.6, si / 4.0)
            f.loops[1][uv_wc].uv = ((k + 1) / (n_ws - 1) * 1.6, si / 4.0)
            f.loops[2][uv_wc].uv = ((k + 1) / (n_ws - 1) * 1.6, (si + 1) / 4.0)
            f.loops[3][uv_wc].uv = (k / (n_ws - 1) * 1.6, (si + 1) / 4.0)
    # Snug rolled collar / tavern kerchief wrapping neck base cleanly
    kc_pts = [Vector((math.cos(k / 18.0 * 2.0 * math.pi) * 0.112 * s * rgt, (math.sin(k / 18.0 * 2.0 * math.pi) * 0.104 - 0.004) * s * fwd, (1.518 + 0.008 * math.sin(k / 18.0 * 4.0 * math.pi)) * s)) for k in range(19)]
    _add_tube(bm_wc, kc_pts, [0.036 * s] * 19, n_seg=8, oval_b=0.72, mat_index=1, cap_start=False, cap_end=False, uv_layer=uv_wc, uv_v_scale=2.2)
    bind_and_weight(finalize_mesh("Keeper_Waistcoat", bm_wc, [mats["waistcoat"], mats["apron"]], subsurf_levels=1, solidify_thickness=0.014), arm_obj, joints, domain="TORSO")

    # 3. Heavy tavern apron hugging chest/waist smoothly + straps tucked seamlessly into shoulders
    bm_ap = bmesh.new()
    uv_ap = bm_ap.loops.layers.uv.new("UVMap")
    ap_st = [
        (0.46, 0.212 * hw, 0.168 * cd, 0.88),
        (0.68, 0.198 * hw, 0.160 * cd, 0.92),
        (0.88, 0.188 * hw, 0.156 * cd, 0.96),
        (1.06, 0.168 * ww, 0.158 * cd, 0.84),
        (1.24, 0.132 * cw, 0.164 * cd, 0.62),
        (1.37, 0.104 * cw, 0.162 * cd, 0.48),
    ]
    n_au = 13
    ar = []
    for zu, rx, ryf, arc in ap_st:
        row = []
        for iu in range(n_au):
            tu = (iu / (n_au - 1) - 0.5) * 2.0
            ang = tu * 1.12 * arc
            row.append(bm_ap.verts.new((math.sin(ang) * rx * s * rgt, (math.cos(ang) * ryf + 0.010) * s * fwd, zu * s)))
        ar.append(row)
    for si in range(len(ar) - 1):
        for iu in range(n_au - 1):
            f = bm_ap.faces.new((ar[si][iu], ar[si][iu + 1], ar[si + 1][iu + 1], ar[si + 1][iu]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_ap].uv = (iu / (n_au - 1), si / 5.0)
            f.loops[1][uv_ap].uv = ((iu + 1) / (n_au - 1), si / 5.0)
            f.loops[2][uv_ap].uv = ((iu + 1) / (n_au - 1), (si + 1) / 5.0)
            f.loops[3][uv_ap].uv = (iu / (n_au - 1), (si + 1) / 5.0)
    # Apron shoulder straps tucked cleanly OVER & INTO shoulders beneath kerchief!
    for sx in (-1.0, 1.0):
        _add_tube(bm_ap, _catmull_rom_sample([
            (sx * 0.056 * cw * s * rgt, 0.156 * cd * s * fwd, 1.355 * s),
            (sx * 0.072 * cw * s * rgt, 0.125 * cd * s * fwd, 1.445 * s),
            (sx * 0.082 * cw * s * rgt, 0.025 * cd * s * fwd, 1.498 * s),
            (sx * 0.072 * cw * s * rgt, -0.095 * cd * s * fwd, 1.460 * s),
        ], 10), [0.013 * s] * 10, n_seg=6, oval_b=0.55, mat_index=0, uv_layer=uv_ap)
    bind_and_weight(finalize_mesh("Keeper_Apron", bm_ap, [mats["apron"]], subsurf_levels=1, solidify_thickness=0.011), arm_obj, joints, domain="APRON")

    # Apron back sash tail weighted to CloakTop/Mid/Hem
    bm_st = bmesh.new()
    g_n, g_m = 6, 7
    grid = []
    for iv in range(g_m):
        tv = iv / (g_m - 1)
        row = []
        for iu in range(g_n):
            tu = (iu / (g_n - 1) - 0.5) * 2.0
            row.append(bm_st.verts.new((tu * (0.064 + 0.026 * tv) * s * rgt, (-0.148 - 0.024 * tv) * s * fwd, (1.12 - 0.42 * tv) * s)))
        grid.append(row)
    for iv in range(g_m - 1):
        for iu in range(g_n - 1):
            f = bm_st.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f.material_index = 0
            f.smooth = True
    bind_and_weight(finalize_mesh("Keeper_ApronSash", bm_st, [mats["apron"]], subsurf_levels=1, solidify_thickness=0.008), arm_obj, joints, domain="CLOAK")

    # 4. Snug broad leather belt hugging waist/apron + flat rectangular wrought-iron buckle + 3 cellar keys
    bm_bl = bmesh.new()
    uv_bl = bm_bl.loops.layers.uv.new("UVMap")
    belt_pts = [Vector((math.cos(k / 24.0 * 2.0 * math.pi) * 0.166 * ww * s * rgt, math.sin(k / 24.0 * 2.0 * math.pi) * 0.156 * cd * s * fwd, 1.048 * s)) for k in range(25)]
    _add_tube(bm_bl, belt_pts, [0.022 * s] * 25, n_seg=6, oval_b=0.40, mat_index=0, cap_start=False, cap_end=False, uv_layer=uv_bl, uv_v_scale=4.0)
    # Flat rectangular wrought-iron belt buckle flush against belt front (no protruding knob!)
    bk_y = 0.161 * cd * s * fwd
    bk_z = 1.048 * s
    for (bx_off, bz_off, bw, bd, bh) in (
        (-0.022,  0.0,   0.008, 0.011, 0.044),
        ( 0.022,  0.0,   0.008, 0.011, 0.044),
        ( 0.0,    0.018, 0.052, 0.011, 0.008),
        ( 0.0,   -0.018, 0.052, 0.011, 0.008),
        ( 0.0,    0.0,   0.005, 0.012, 0.036),
    ):
        bm_bk = Matrix.Translation((bx_off * s * rgt, bk_y, bk_z + bz_off * s)) @ Matrix.Diagonal((bw * s, bd * s, bh * s, 1.0))
        ret_bk = bmesh.ops.create_cube(bm_bl, size=1.0, matrix=bm_bk)
        for v in ret_bk["verts"]:
            for f in v.link_faces:
                f.material_index = 1
                f.smooth = False
    kr_c = Vector((-0.172 * ww * s * rgt, 0.032 * s * fwd, 1.012 * s))
    kr_pts = [kr_c + Vector((0.0, math.cos(k / 12.0 * 2.0 * math.pi) * 0.025 * s, math.sin(k / 12.0 * 2.0 * math.pi) * 0.025 * s)) for k in range(13)]
    _add_tube(bm_bl, kr_pts, [0.0045 * s] * 13, n_seg=5, mat_index=1, cap_start=False, cap_end=False)
    for dx_k, ang_k, klen in ((-0.008, 0.16, 0.13), (0.0, 0.02, 0.155), (0.008, -0.14, 0.115)):
        k_top = kr_c + Vector((dx_k * s, 0.0, -0.022 * s))
        k_dir = Vector((math.sin(ang_k) * 0.3, math.sin(ang_k) * 0.85, -1.0)).normalized()
        k_bot = k_top + k_dir * (klen * s)
        _add_tube(bm_bl, [k_top, k_bot], [0.006 * s, 0.005 * s], n_seg=5, mat_index=1)
        w_m = Matrix.Translation(k_bot - k_dir * (0.018 * s) + Vector((0.014 * s * rgt, 0.0, 0.0)))
        ret_w = bmesh.ops.create_cube(bm_bl, size=0.022 * s, matrix=w_m @ Matrix.Diagonal((1.1, 0.35, 1.25, 1.0)))
        for v in ret_w["verts"]:
            for f in v.link_faces:
                f.material_index = 1
    bind_and_weight(finalize_mesh("Keeper_BeltAndKeys", bm_bl, [mats["leather"], mats["iron"]], subsurf_levels=0, uv_mode="box"), arm_obj, joints, rigid_bone="Hips")

    # 5. Sculpted coopered oak & iron-hooped cider tankard aligned UPRIGHT in posed Hand_R!
    bm_tk = bmesh.new()
    uv_tk = bm_tk.loops.layers.uv.new("UVMap")
    grip_c = joints["weapon_socket"]
    tk_up = tankard_up_rest.normalized()
    tk_out = Vector((rgt, 0.0, 0.0))
    if abs(tk_out.dot(tk_up)) > 0.9:
        tk_out = Vector((0.0, fwd, 0.0))
    tk_out = (tk_out - tk_up * tk_out.dot(tk_up)).normalized()
    tk_fwd = tk_up.cross(tk_out).normalized()
    if tk_fwd.dot(Vector((0.0, fwd, 0.0))) < 0:
        tk_fwd = -tk_fwd
    tk_center = grip_c + tk_fwd * (0.088 * s)
    tk_h = 0.165 * s
    tk_base = tk_center - tk_up * (tk_h * 0.45)

    n_ts = 14
    t_prof = [(0.0, 0.056), (0.05, 0.062), (0.50, 0.058), (0.95, 0.052), (1.0, 0.054), (0.86, 0.044)]
    rings = []
    for hf, rr in t_prof:
        row = [bm_tk.verts.new(tk_base + tk_up * (hf * tk_h) + (tk_out * math.cos(k / n_ts * 2.0 * math.pi) + tk_fwd * math.sin(k / n_ts * 2.0 * math.pi)) * (rr * s)) for k in range(n_ts)]
        rings.append(row)
    for si in range(len(rings) - 1):
        for k in range(n_ts):
            kn = (k + 1) % n_ts
            f = bm_tk.faces.new((rings[si][k], rings[si][kn], rings[si + 1][kn], rings[si + 1][k]))
            f.material_index = 0
            f.smooth = True
            f.loops[0][uv_tk].uv = (k / n_ts, 0.2 + si * 0.12)
            f.loops[1][uv_tk].uv = ((k + 1) / n_ts, 0.2 + si * 0.12)
            f.loops[2][uv_tk].uv = ((k + 1) / n_ts, 0.2 + (si + 1) * 0.12)
            f.loops[3][uv_tk].uv = (k / n_ts, 0.2 + (si + 1) * 0.12)
    bc = bm_tk.verts.new(tk_base)
    for k in range(n_ts):
        f = bm_tk.faces.new((rings[0][(k + 1) % n_ts], rings[0][k], bc))
        f.material_index = 0
    for hf, rr in ((0.20, 0.062), (0.82, 0.055)):
        hp = [tk_base + tk_up * (hf * tk_h) + (tk_out * math.cos(k / 16.0 * 2.0 * math.pi) + tk_fwd * math.sin(k / 16.0 * 2.0 * math.pi)) * ((rr + 0.004) * s) for k in range(17)]
        _add_tube(bm_tk, hp, [0.008 * s] * 17, n_seg=5, oval_b=1.8, mat_index=1, cap_start=False, cap_end=False)
    h_pts = _catmull_rom_sample([
        tk_base + tk_up * (tk_h * 0.84) - tk_fwd * (0.048 * s),
        tk_base + tk_up * (tk_h * 0.78) - tk_fwd * (0.095 * s),
        tk_base + tk_up * (tk_h * 0.24) - tk_fwd * (0.095 * s),
        tk_base + tk_up * (tk_h * 0.18) - tk_fwd * (0.052 * s),
    ], 10)
    _add_tube(bm_tk, h_pts, [0.011 * s] * 10, n_seg=6, oval_b=0.72, mat_index=0)
    fc = bm_tk.verts.new(tk_base + tk_up * (tk_h * 0.90))
    fr = [bm_tk.verts.new(tk_base + tk_up * (tk_h * 0.86) + (tk_out * math.cos(k / n_ts * 2.0 * math.pi) + tk_fwd * math.sin(k / n_ts * 2.0 * math.pi)) * (0.046 * s)) for k in range(n_ts)]
    for k in range(n_ts):
        f = bm_tk.faces.new((fr[k], fr[(k + 1) % n_ts], fc))
        f.material_index = 2
        f.smooth = True

    tank_obj = finalize_mesh("Keeper_OakTankard", bm_tk, [mats["oak_tankard"], mats["iron"], mats["cider_foam"]], subsurf_levels=1)
    parent_to_bone_world(tank_obj, arm_obj, "WeaponSocket")


# =============================================================================
# CHARACTER-SPACE POSE & SMOOTH CYCLIC BEZIER NLA CLIPS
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

    def keyframe_all(self, frame):
        for bn in DEFORM_BONES:
            pb = self.arm_obj.pose.bones[bn]
            pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
            if bn == "Hips":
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
    tr = arm_obj.animation_data.nla_tracks.new()
    tr.name = clip_name
    st = tr.strips.new(clip_name, start=1, action=act)
    st.name = clip_name
    tr.mute = False
    arm_obj.animation_data.action = None
    return act


def compute_keeper_tankard_up_rest(arm_obj, joints):
    """Computes exact rest-space up vector for Keeper's oak tankard so it stands UPRIGHT in IdleTend!"""
    ph = PoseHelper(arm_obj, joints)
    ph.reset()
    ph.torso("Hips", lean_fwd=0.02)
    ph.torso("Spine", lean_fwd=0.02)
    ph.torso("Spine1", lean_fwd=0.02)
    ph.torso("Chest", lean_fwd=0.01)
    ph.limb("Shoulder_R", abduct_out=0.0)
    ph.limb("UpperArm_R", swing_fwd=0.34, abduct_out=-0.34, twist_in=0.18)
    ph.limb("ForeArm_R", swing_fwd=0.78)
    bpy.context.view_layer.update()
    pb = arm_obj.pose.bones["Hand_R"]
    R_delta = (pb.matrix.to_3x3() @ pb.bone.matrix_local.to_3x3().transposed()).normalized()
    up_rest = (R_delta.transposed() @ Vector((0.0, 0.0, 1.0))).normalized()
    ph.reset()
    bpy.context.view_layer.update()
    return up_rest


def build_sailor_anim(arm_obj, joints):
    """Smooth 4.0s (121 frames @ 30fps, 21 keys) cyclic Bezier `WarmHands` seated clip:
    Hips seated at Y ≈ 0.54m (resting cleanly on 0.48m stool top), thighs horizontal,
    boots flat at Y ≈ 0.00m, hands drawn together warming & rubbing before the fire."""
    def pose_warm_hands(ph, t):
        a = t * 2.0 * math.pi
        br = math.sin(a)
        rub = math.sin(a * 4.0)
        sw = math.sin(a * 2.0 + 0.5)
        ph.set_hips_offset(dx_r=0.006 * sw, dy_f=0.010, dz_u=-0.392 + 0.004 * br)
        ph.torso("Hips", lean_fwd=0.03)
        ph.torso("Spine", lean_fwd=0.12 + 0.018 * br)
        ph.torso("Spine1", lean_fwd=0.11 + 0.020 * br)
        ph.torso("Chest", lean_fwd=0.08 + 0.022 * br, turn_left=0.025 * sw)
        ph.torso("Neck", lean_fwd=-0.05)
        ph.torso("Head", lean_fwd=-0.09 + 0.030 * br, turn_left=0.045 * sw)

        # Seated legs: horizontal thighs, vertical shins, boots planted flat on floor!
        ph.limb("Thigh_R", swing_fwd=1.52, abduct_out=0.09)
        ph.limb("Shin_R", swing_fwd=-1.48)
        ph.limb("Foot_R", swing_fwd=-0.04)
        ph.limb("Thigh_L", swing_fwd=1.52, abduct_out=0.09)
        ph.limb("Shin_L", swing_fwd=-1.48)
        ph.limb("Foot_L", swing_fwd=-0.04)

        # Both hands brought closely together warming & rubbing before the fireplace!
        ph.limb("Shoulder_R", abduct_out=-0.08)
        ph.limb("UpperArm_R", swing_fwd=0.64 + 0.03 * rub, abduct_out=-0.56, twist_in=0.28)
        ph.limb("ForeArm_R", swing_fwd=0.88 + 0.08 * rub, abduct_out=-0.26, twist_in=0.26)
        ph.limb("Hand_R", swing_fwd=-0.10 + 0.08 * rub)

        ph.limb("Shoulder_L", abduct_out=-0.08)
        ph.limb("UpperArm_L", swing_fwd=0.64 - 0.03 * rub, abduct_out=-0.56, twist_in=0.28)
        ph.limb("ForeArm_L", swing_fwd=0.88 - 0.08 * rub, abduct_out=-0.26, twist_in=0.26)
        ph.limb("Hand_L", swing_fwd=-0.10 - 0.08 * rub)

        ph.limb("CloakTop", swing_fwd=0.06 + 0.015 * br)
        ph.limb("CloakMid", swing_fwd=0.04 + 0.02 * math.sin(a + 0.8))
        ph.limb("CloakHem", swing_fwd=0.02 + 0.02 * math.sin(a + 1.5))

    _create_action_nla(arm_obj, "WarmHands", joints, pose_warm_hands, [(1 + i * 6, i / 20.0) for i in range(21)])


def build_keeper_anim(arm_obj, joints):
    """Smooth 4.5s (136 frames @ 30fps, 19 keys) cyclic Bezier `IdleTend` standing clip:
    Relaxed wide tavern stance, left hand resting on apron waist, right holding upright cider tankard."""
    def pose_idle_tend(ph, t):
        a = t * 2.0 * math.pi
        br = math.sin(a)
        shift = math.sin(a + 0.4)
        lift = max(0.0, math.sin(a - 0.3)) ** 2
        swirl = math.sin(a * 3.0) * lift
        nod = math.sin(a * 2.0)

        ph.set_hips_offset(dx_r=0.014 * shift, dz_u=0.008 + 0.004 * br)
        ph.torso("Hips", lean_fwd=0.02, turn_left=0.04 * shift, lean_right=0.018 * shift)
        ph.torso("Spine", lean_fwd=0.02 + 0.015 * br, turn_left=-0.03 * shift)
        ph.torso("Spine1", lean_fwd=0.02 + 0.014 * br)
        ph.torso("Chest", lean_fwd=0.01 + 0.018 * br, turn_left=0.05 * lift + 0.03 * shift)
        ph.torso("Neck", lean_fwd=0.01)
        ph.torso("Head", lean_fwd=0.03 + 0.038 * nod, turn_left=0.06 * shift, lean_right=0.026 * br)

        ph.limb("Thigh_L", swing_fwd=0.025, abduct_out=0.04)
        ph.limb("Shin_L", swing_fwd=-0.03)
        ph.limb("Thigh_R", swing_fwd=-0.02, abduct_out=0.04)
        ph.limb("Shin_R", swing_fwd=-0.025)

        # Left hand resting naturally inward against hip/apron waist
        ph.limb("Shoulder_L", abduct_out=-0.04)
        ph.limb("UpperArm_L", swing_fwd=0.08 + 0.02 * br, abduct_out=-0.42, twist_in=0.14)
        ph.limb("ForeArm_L", swing_fwd=0.68 + 0.04 * shift, abduct_out=-0.16)

        # Right hand holding upright oak cider tankard with periodic warm swirl/toast lift
        ph.limb("Shoulder_R", abduct_out=0.01 * lift)
        ph.limb("UpperArm_R", swing_fwd=0.34 + 0.18 * lift + 0.03 * br, abduct_out=-0.34 + 0.04 * lift, twist_in=0.18)
        ph.limb("ForeArm_R", swing_fwd=0.78 + 0.18 * lift + 0.04 * swirl, twist_in=0.10 * swirl)
        ph.limb("Hand_R", swing_fwd=-0.18 * lift, abduct_out=0.05 * swirl)

        ph.limb("CloakTop", swing_fwd=-0.04 - 0.02 * shift)
        ph.limb("CloakMid", swing_fwd=-0.06 - 0.04 * math.sin(a + 0.8))
        ph.limb("CloakHem", swing_fwd=-0.05 - 0.05 * math.sin(a + 1.6))

    _create_action_nla(arm_obj, "IdleTend", joints, pose_idle_tend, [(1 + i * 7.5, i / 18.0) for i in range(19)])


# =============================================================================
# BUILD, EXPORT, VERIFY & SIDE-BY-SIDE PREVIEW
# =============================================================================
def _export_and_verify(spec, arm_obj, joints, expected_clip):
    out_glb = os.path.join(OUT_DIR, f"{spec['id']}.glb")
    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        total_tris += sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
        if any(m.type == "ARMATURE" for m in obj.modifiers):
            unskinned = sum(1 for v in obj.data.vertices if len(v.groups) == 0)
            if unskinned > 0:
                raise RuntimeError(f"[{spec['id']}] {obj.name} has {unskinned} unskinned verts!")

    depsgraph = bpy.context.evaluated_depsgraph_get()
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    z_min_pose, z_max_pose = 999.0, -999.0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        ev = obj.evaluated_get(depsgraph)
        me = ev.to_mesh()
        for v in me.vertices:
            wz = (ev.matrix_world @ v.co).z
            z_min_pose = min(z_min_pose, wz)
            z_max_pose = max(z_max_pose, wz)
        ev.to_mesh_clear()
    hip_y_pose = (arm_obj.matrix_world @ arm_obj.pose.bones["Hips"].head).z

    PoseHelper(arm_obj, joints).reset()
    bpy.context.view_layer.update()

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

    size_mb = os.path.getsize(out_glb) / (1024.0 * 1024.0)
    with open(out_glb, "rb") as f:
        magic, version, _ = struct.unpack("<4sII", f.read(12))
        assert magic == b"glTF" and version == 2
        jlen, _ = struct.unpack("<II", f.read(8))
        g = json.loads(f.read(jlen).decode("utf-8"))

    node_names = {n.get("name", "") for n in g.get("nodes", [])}
    missing_bones = [b for b in DEFORM_BONES + SOCKET_BONES if b not in node_names]
    anim_names = [a.get("name", "") for a in g.get("animations", [])]
    img_mimes = sorted(set(im.get("mimeType", "") for im in g.get("images", [])))
    has_color0 = all("COLOR_0" in p.get("attributes", {}) for m in g.get("meshes", []) for p in m.get("primitives", []))

    rep = {
        "file": os.path.basename(out_glb),
        "size_mb": round(size_mb, 2),
        "tris": total_tris,
        "bones_expected": len(DEFORM_BONES) + len(SOCKET_BONES),
        "missing_bones": missing_bones,
        "images": len(g.get("images", [])),
        "image_mimes": img_mimes,
        "clips": anim_names,
        "has_color0": has_color0,
        "pose_y_range": [round(z_min_pose, 3), round(z_max_pose, 3)],
        "pose_hip_y": round(hip_y_pose, 3),
        "ok": (not missing_bones) and (expected_clip in anim_names) and has_color0,
    }
    print(f"[VERIFY] {spec['id']}: {json.dumps(rep)}")
    if not rep["ok"]:
        raise RuntimeError(f"Villager verification failed: {rep}")
    return rep


def _render_single_preview(arm_obj, joints, out_path, cam_loc, cam_tgt, frame=1, lens=40.0):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 28
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.render.resolution_x = 560
    scene.render.resolution_y = 640
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("VillagerPreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.14, 0.13, 0.12, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    fwd, rgt = joints["fwd"], joints["rgt"]
    for name, loc, energy, color, sz in (
        ("KeyHearth", (2.1 * rgt, 2.5 * fwd, 2.1), 240.0, (1.0, 0.84, 0.62), 1.6),
        ("FillCool", (-2.2 * rgt, 1.8 * fwd, 2.2), 130.0, (0.76, 0.84, 0.96), 2.0),
        ("RimBack", (-1.1 * rgt, -2.6 * fwd, 2.2), 150.0, (0.85, 0.82, 0.78), 1.4),
    ):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy, ld.color, ld.size = energy, color, sz
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = (Vector(cam_tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    cd = bpy.data.cameras.new("VillagerCam")
    cd.lens = lens
    co = bpy.data.objects.new("VillagerCam", cd)
    bpy.context.collection.objects.link(co)
    scene.camera = co
    co.location = cam_loc
    co.rotation_euler = (Vector(cam_tgt) - Vector(cam_loc)).to_track_quat("-Z", "Y").to_euler()

    scene.frame_set(frame)
    bpy.context.view_layer.update()
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)


def build_sailor(tex_map, render_preview=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 121
    mats = build_sailor_materials(tex_map)
    joints = compute_joints(SAILOR_SPEC)
    arm_obj = build_armature("npc_tavern_sailor", joints)
    body = build_male_body(
        SAILOR_SPEC, joints,
        [mats["linen_tunic"], mats["trousers"], mats["boots"], mats["skin"], mats["linen_tunic"], mats["face"]],
        "Sailor_BodyMesh", bare_forearms=False, hand_grip_r=0.34, hand_grip_l=0.34,
    )
    bind_and_weight(body, arm_obj, joints, domain="BODY")
    equip_sailor(SAILOR_SPEC, joints, mats, arm_obj)
    build_sailor_anim(arm_obj, joints)
    _export_and_verify(SAILOR_SPEC, arm_obj, joints, "WarmHands")
    if render_preview:
        os.makedirs(PREVIEW_DIR, exist_ok=True)
        p = os.path.join(PREVIEW_DIR, "sailor.png")
        _render_single_preview(arm_obj, joints, p, (1.15 * joints["rgt"], 2.30 * joints["fwd"], 1.15), (0.0, 0.15 * joints["fwd"], 0.72), frame=16, lens=38.0)
        return p
    return None


def build_keeper(tex_map, render_preview=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 136
    mats = build_keeper_materials(tex_map)
    joints = compute_joints(KEEPER_SPEC)
    arm_obj = build_armature("npc_tavern_keeper", joints)
    tankard_up_rest = compute_keeper_tankard_up_rest(arm_obj, joints)
    body = build_male_body(
        KEEPER_SPEC, joints,
        [mats["linen_shirt"], mats["trousers"], mats["leather"], mats["skin"], mats["linen_shirt"], mats["face"]],
        "Keeper_BodyMesh", bare_forearms=True, hand_grip_r=0.82, hand_grip_l=0.38,
    )
    bind_and_weight(body, arm_obj, joints, domain="BODY")
    equip_keeper(KEEPER_SPEC, joints, mats, arm_obj, tankard_up_rest)
    build_keeper_anim(arm_obj, joints)
    _export_and_verify(KEEPER_SPEC, arm_obj, joints, "IdleTend")
    if render_preview:
        os.makedirs(PREVIEW_DIR, exist_ok=True)
        p = os.path.join(PREVIEW_DIR, "keeper.png")
        _render_single_preview(arm_obj, joints, p, (1.15 * joints["rgt"], 2.60 * joints["fwd"], 1.24), (0.0, 0.0, 0.90), frame=45, lens=40.0)
        return p
    return None


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--render-preview", action="store_true")
    args = parser.parse_args(argv)
    tex_map = prepare_villager_textures()
    print(f"[VILLAGERS] Staged {len(tex_map)} PBR maps (face_*_roughness clamped >= 188) in {TEX_OPT_DIR}")
    p_s = build_sailor(tex_map, render_preview=args.render_preview)
    p_k = build_keeper(tex_map, render_preview=args.render_preview)
    if args.render_preview and p_s and p_k:
        sheet = Image.new("RGB", (560 * 2, 640), (24, 22, 20))
        sheet.paste(Image.open(p_s).resize((560, 640)), (0, 0))
        sheet.paste(Image.open(p_k).resize((560, 640)), (560, 0))
        sheet.save(PREVIEW_OUT, format="PNG")
        print(f"[PREVIEW] Saved side-by-side villagers preview -> {PREVIEW_OUT}")


if __name__ == "__main__":
    main()
