#!/usr/bin/env python3
"""
V11 Finistère Open World DEM, Masks, Parchment Chart & Metadata Baker.

Fetches real public AWS Mapzen Terrarium elevation tiles (zoom 12) for:
  - Crozon Peninsula & Pointe de Pen-Hir (lat 48.22..48.315, lon -4.67..-4.43)
  - Monts d'Arrée / Yeun Elez / Brasparts / Roc'h Trévézel / Roc'h Ruz
    (lat 48.31..48.43, lon -4.02..-3.82)

Tiles are cached in /tmp/pab_dem_tile_cache/. The two real patches are joined
with smooth non-linear spatial compression across the Aulne gap into the
1,280 x 1,280 m world (x ∈ [-560, 720], z ∈ [-320, 960]), feathered seamlessly
to the V10 core box (x ∈ [-46, 42], z ∈ [-36, 112], feather 24 m), sculpted
with guaranteed landmark relief, flat battle pads, Yeun Elez bog basin &
islet, deep sea channels, and slope-limited walkable trails (<= 0.35).

Outputs (public/world/):
  - finistere_dem.bin            512x512 little-endian Uint16 (524,288 bytes)
  - finistere_masks.png          512x512 RGBA lossless PNG (A >= 128)
  - finistere_parchment_map.png  1024x1024 RGB Franco-Belgian BD parchment map
  - finistere_meta.json          Provenance & verified geometry metrics
"""

from __future__ import annotations

import json
import math
import os
import sys
import urllib.request
from pathlib import Path
from typing import Dict, List, Sequence, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

# ---------------------------------------------------------------------------
# Shared World & Encoding Contract
# ---------------------------------------------------------------------------
WORLD_MIN_X = -560.0
WORLD_MAX_X = 720.0
WORLD_SIZE_X = WORLD_MAX_X - WORLD_MIN_X  # 1280.0

WORLD_MIN_Z = -320.0
WORLD_MAX_Z = 960.0
WORLD_SIZE_Z = WORLD_MAX_Z - WORLD_MIN_Z  # 1280.0

DEM_SIZE = 512
DEM_MIN_Y = -20.0
DEM_MAX_Y = 110.0
DEM_RANGE_Y = DEM_MAX_Y - DEM_MIN_Y  # 130.0

WATER_LEVEL = 0.0
CREEK_WATER_LEVEL = 6.75
YEUN_WATER_LEVEL = 22.0

CORE_MIN_X = -46.0
CORE_MAX_X = 42.0
CORE_MIN_Z = -36.0
CORE_MAX_Z = 112.0
CORE_FEATHER = 24.0

TILE_ZOOM = 12
TILE_CACHE_DIR = Path("/tmp/pab_dem_tile_cache")
TERRARIUM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "public" / "world"

# Real Finistère bounding boxes
CROZON_BBOX = (48.22, 48.315, -4.67, -4.43)  # lat_min, lat_max, lon_min, lon_max
ARREE_BBOX = (48.31, 48.43, -4.02, -3.82)

# World landmarks & features
TAS_DE_POIS = [
    (-378.0, 12.0, 10.0),
    (-418.0, -8.0, 11.0),
    (-458.0, -28.0, 9.5),
    (-496.0, -48.0, 8.5),
]
V10_SEA_STACKS = [
    (-12.5, -9.5, 3.6),
    (-17.5, -22.0, 5.5),
    (10.5, 3.5, 3.2),
    (30.0, 4.0, 4.8),
    (10.5, -38.5, 6.2),
    (-14.5, -40.0, 6.5),
]

PIER_PENHIR_BOX = (-248.0, -240.0, -20.0, -16.0)
DOCK_PENHIR = (-236.5, -18.0)

PIER_ANSE_EST_BOX = (192.0, 200.0, -26.0, -22.0)
DOCK_ANSE_EST = (188.5, -24.0)

PIER_BOARDING_BOX = (-6.5, 2.0, 15.2, 18.0)
PIER_CHAPEL_BOX = (12.6, 18.8, -14.8, -11.8)
BRIDGE_CREEK_BOX = (-6.8, -1.2, 69.0, 77.4)

CAUSEWAYS = {
    "yeun_west": [(145.0, 455.0), (205.0, 488.0), (255.0, 515.0)],
    "yeun_north": [(240.0, 385.0), (254.0, 452.0), (262.0, 508.0)],
    "yeun_east": [(275.0, 522.0), (340.0, 526.0), (405.0, 530.0)],
}

LANDMARKS: Dict[str, Tuple[float, float, float]] = {
    # (x, z, target_y)
    "penHirOverlook": (-310.0, 35.0, 38.0),
    "penHirCalvaire": (-284.0, 48.0, 36.0),
    "penHirEncounter": (-325.0, 22.0, 37.0),
    "stele_pen_hir": (-296.0, 42.0, 37.0),
    "yeunIslet": (265.0, 520.0, 23.2),
    "yeunCalvaire": (168.0, 444.0, 24.1),
    "stele_yeun_entry": (158.0, 452.0, 23.3),
    "stele_youdig": (274.0, 514.0, 22.95),
    "braspartsChapel": (235.0, 255.0, 74.0),
    "braspartsCalvaire": (216.0, 272.0, 69.0),
    "stele_brasparts": (224.0, 266.0, 71.5),
    "rochTrevezelPeak": (510.0, 330.0, 82.0),
    "rochRuzSummit": (545.0, 495.0, 92.0),
    "rochRuzEncounter": (538.0, 488.0, 89.8),
    "rochRuzCalvaire": (492.0, 472.0, 79.0),
    "stele_roch_ruz": (526.0, 480.0, 86.2),
}

# Flat pad specifications: (name, x, z, target_y, flat_radius, outer_radius)
FLAT_PADS: List[Tuple[str, float, float, float, float, float]] = [
    ("penHirOverlook", -310.0, 35.0, 38.0, 6.2, 15.0),
    ("penHirCalvaire", -284.0, 48.0, 36.0, 4.5, 13.0),
    ("penHirEncounter", -325.0, 22.0, 37.0, 10.5, 22.0),
    ("yeunIslet", 265.0, 520.0, 23.2, 8.5, 15.0),
    ("yeunCalvaire", 168.0, 444.0, 24.1, 5.2, 13.0),
    ("braspartsChapel", 235.0, 255.0, 74.0, 6.6, 16.0),
    ("braspartsCalvaire", 216.0, 272.0, 69.0, 4.8, 12.0),
    ("rochTrevezelPeak", 510.0, 330.0, 82.0, 5.2, 14.5),
    ("rochRuzEncounter", 538.0, 488.0, 89.8, 3.8, 13.0),
    ("rochRuzCalvaire", 492.0, 472.0, 79.0, 4.8, 12.5),
]

# ---------------------------------------------------------------------------
# Scalar & Array Math Helpers
# ---------------------------------------------------------------------------
def smoothstep_np(edge0: np.ndarray | float, edge1: np.ndarray | float, x: np.ndarray | float) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def smoothstep_scalar(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def gauss2d(dx: np.ndarray, dz: np.ndarray, rx: float, rz: float) -> np.ndarray:
    u = dx / rx
    v = dz / rz
    return np.exp(-(u * u + v * v))


def gaussian_blur_1d(arr: np.ndarray, sigma: float, axis: int) -> np.ndarray:
    if sigma <= 0.05:
        return arr
    radius = max(1, int(math.ceil(sigma * 3.0)))
    xs = np.arange(-radius, radius + 1, dtype=np.float64)
    kernel = np.exp(-0.5 * (xs / sigma) ** 2)
    kernel /= kernel.sum()
    pad_width = [(0, 0)] * arr.ndim
    pad_width[axis] = (radius, radius)
    padded = np.pad(arr, pad_width, mode="edge")
    return np.apply_along_axis(lambda m: np.convolve(m, kernel, mode="valid"), axis, padded)


def gaussian_blur_2d(arr: np.ndarray, sigma: float) -> np.ndarray:
    if sigma <= 0.05:
        return arr
    out = gaussian_blur_1d(arr, sigma, axis=0)
    out = gaussian_blur_1d(out, sigma, axis=1)
    return out


def value_noise_2d(h: int, w: int, scale: float, seed: int = 0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    gh = max(2, int(math.ceil(h / scale)) + 2)
    gw = max(2, int(math.ceil(w / scale)) + 2)
    grid = rng.random((gh, gw), dtype=np.float64)
    ys = np.linspace(0, gh - 1.001, h)
    xs = np.linspace(0, gw - 1.001, w)
    return bilinear_sample_grid(grid, xs[None, :], ys[:, None])


def fbm_2d(h: int, w: int, base_scale: float, octaves: int = 4, seed: int = 42) -> np.ndarray:
    total = np.zeros((h, w), dtype=np.float64)
    amp = 0.5
    norm = 0.0
    sc = base_scale
    for i in range(octaves):
        total += amp * value_noise_2d(h, w, max(1.5, sc), seed=seed + i * 37)
        norm += amp
        amp *= 0.5
        sc *= 0.5
    return total / norm


def bilinear_sample_grid(grid: np.ndarray, fx: np.ndarray, fz: np.ndarray) -> np.ndarray:
    gh, gw = grid.shape
    cx = np.clip(fx, 0.0, gw - 1.00001)
    cz = np.clip(fz, 0.0, gh - 1.00001)
    x0 = np.floor(cx).astype(np.int32)
    z0 = np.floor(cz).astype(np.int32)
    tx = cx - x0
    tz = cz - z0
    x1 = np.minimum(x0 + 1, gw - 1)
    z1 = np.minimum(z0 + 1, gh - 1)
    a = grid[z0, x0]
    b = grid[z0, x1]
    c = grid[z1, x0]
    d = grid[z1, x1]
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz


def sample_world_dem(dem: np.ndarray, x: np.ndarray | float, z: np.ndarray | float) -> np.ndarray:
    fx = (np.asarray(x, dtype=np.float64) - WORLD_MIN_X) / WORLD_SIZE_X * (DEM_SIZE - 1)
    fz = (np.asarray(z, dtype=np.float64) - WORLD_MIN_Z) / WORLD_SIZE_Z * (DEM_SIZE - 1)
    return bilinear_sample_grid(dem, fx, fz)


# ---------------------------------------------------------------------------
# Tile Fetching & Mosaic Assembly (Real Finistère AWS Mapzen Terrarium)
# ---------------------------------------------------------------------------
def latlon_to_tile(lat: float, lon: float, z: int = TILE_ZOOM) -> Tuple[int, int]:
    n = 2 ** z
    tx = int((lon + 180.0) / 360.0 * n)
    lat_r = math.radians(lat)
    ty = int((1.0 - math.log(math.tan(lat_r) + 1.0 / math.cos(lat_r)) / math.pi) / 2.0 * n)
    return tx, ty


def latlon_to_mosaic_px(lat: np.ndarray, lon: np.ndarray, x0: int, y0: int, z: int = TILE_ZOOM) -> Tuple[np.ndarray, np.ndarray]:
    n = float(2 ** z)
    fx = (lon + 180.0) / 360.0 * n
    lat_r = np.radians(lat)
    fy = (1.0 - np.log(np.tan(lat_r) + 1.0 / np.cos(lat_r)) / math.pi) / 2.0 * n
    return (fx - x0) * 256.0, (fy - y0) * 256.0


def fetch_terrarium_patch(
    name: str, bbox: Tuple[float, float, float, float], z: int = TILE_ZOOM
) -> Tuple[np.ndarray, dict]:
    lat_min, lat_max, lon_min, lon_max = bbox
    x0, y0 = latlon_to_tile(lat_max, lon_min, z)
    x1, y1 = latlon_to_tile(lat_min, lon_max, z)
    TILE_CACHE_DIR.mkdir(parents=True, exist_ok=True)

    rows = []
    tiles_meta = []
    for ty in range(y0, y1 + 1):
        cols = []
        for tx in range(x0, x1 + 1):
            cache_path = TILE_CACHE_DIR / f"{z}_{tx}_{ty}.png"
            url = TERRARIUM_URL.format(z=z, x=tx, y=ty)
            if not cache_path.exists() or cache_path.stat().st_size == 0:
                req = urllib.request.Request(url, headers={"User-Agent": "penn-ar-bed-dem-baker/1.0"})
                with urllib.request.urlopen(req, timeout=25) as resp:
                    cache_path.write_bytes(resp.read())
            rgb = np.asarray(Image.open(cache_path).convert("RGB"), dtype=np.float64)
            elev = (rgb[..., 0] * 256.0 + rgb[..., 1] + rgb[..., 2] / 256.0) - 32768.0
            cols.append(elev)
            tiles_meta.append({"z": z, "x": tx, "y": ty, "url": url, "cache": str(cache_path)})
        rows.append(np.concatenate(cols, axis=1))

    mosaic = np.concatenate(rows, axis=0)
    info = {
        "name": name,
        "bbox": {"latMin": lat_min, "latMax": lat_max, "lonMin": lon_min, "lonMax": lon_max},
        "tileRange": {"x0": x0, "x1": x1, "y0": y0, "y1": y1, "z": z},
        "tileCount": len(tiles_meta),
        "mosaicShape": [int(mosaic.shape[0]), int(mosaic.shape[1])],
        "elevationMinM": round(float(mosaic.min()), 2),
        "elevationMaxM": round(float(mosaic.max()), 2),
        "elevationMedianM": round(float(np.median(mosaic)), 2),
        "tiles": tiles_meta,
    }
    return mosaic, info


# ---------------------------------------------------------------------------
# Exact V10 Core Terrain Heightfield (matches crozonWorld.ts getV10CoreTerrainHeight)
# ---------------------------------------------------------------------------
def _v10_hash2(x: np.ndarray, z: np.ndarray) -> np.ndarray:
    s = np.sin(x * 127.1 + z * 311.7) * 43758.5453123
    return s - np.floor(s)


def _v10_smooth_noise(x: np.ndarray, z: np.ndarray) -> np.ndarray:
    ix = np.floor(x)
    iz = np.floor(z)
    fx = x - ix
    fz = z - iz
    ux = fx * fx * (3.0 - 2.0 * fx)
    uz = fz * fz * (3.0 - 2.0 * fz)
    a = _v10_hash2(ix, iz)
    b = _v10_hash2(ix + 1.0, iz)
    c = _v10_hash2(ix, iz + 1.0)
    d = _v10_hash2(ix + 1.0, iz + 1.0)
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz


def _v10_fbm(x: np.ndarray, z: np.ndarray) -> np.ndarray:
    return (
        _v10_smooth_noise(x * 0.08, z * 0.08) * 0.6
        + _v10_smooth_noise(x * 0.18 + 7.1, z * 0.18 - 3.4) * 0.28
        + _v10_smooth_noise(x * 0.38 - 11.2, z * 0.38 + 5.7) * 0.12
    )


def get_creek_center_z(x: np.ndarray | float) -> np.ndarray:
    return 73.2 + np.sin((np.asarray(x, dtype=np.float64) + 4.0) * 0.085) * 3.2


def get_v10_core_terrain_height(x: np.ndarray, z: np.ndarray) -> np.ndarray:
    x = np.asarray(x, dtype=np.float64)
    z = np.asarray(z, dtype=np.float64)

    # 1. Coastal Cove Heightfield (100% preserved for z <= 24.0)
    h_coast = np.full_like(x, -3.4, dtype=np.float64)
    h_coast += gauss2d(x + 11.0, z - 22.5, 16.5, 8.8) * 5.2
    h_coast += gauss2d(x + 7.5, z - 18.5, 7.5, 5.2) * 3.1
    h_coast += gauss2d(x + 24.5, z - 6.8, 10.5, 10.5) * 8.1
    h_coast += gauss2d(x + 20.5, z - 14.5, 7.2, 8.0) * 5.1
    h_coast += gauss2d(x - 23.0, z + 19.5, 10.5, 9.5) * 7.8
    h_coast += gauss2d(x - 18.2, z + 14.6, 5.0, 4.4) * 4.7

    chapel_dist = np.hypot(x - 23.0, z + 19.5)
    b_chapel = 1.0 - smoothstep_np(4.5, 7.5, chapel_dist)
    h_coast = h_coast * (1.0 - b_chapel) + 4.55 * b_chapel

    menhir_dist = np.hypot(x + 24.0, z - 6.5)
    b_menhir = 1.0 - smoothstep_np(4.2, 6.8, menhir_dist)
    h_coast = h_coast * (1.0 - b_menhir) + 4.85 * b_menhir

    west_cliff = smoothstep_np(-29.0, -45.0, x) * smoothstep_np(-35.0, 12.0, z)
    east_cliff = smoothstep_np(32.0, 48.0, x) * smoothstep_np(-32.0, 26.0, z)
    h_coast += west_cliff * 19.0 + east_cliff * 18.0

    flatness = np.maximum.reduce([
        1.0 - smoothstep_np(4.5, 8.0, chapel_dist),
        1.0 - smoothstep_np(4.5, 7.5, menhir_dist),
        gauss2d(x + 12.0, z - 21.5, 9.0, 5.0) * 0.7,
    ])
    h_coast += (_v10_fbm(x, z) - 0.48) * 2.1 * (1.0 - flatness * 0.75)
    h_coast -= gauss2d(x - 5.5, z - 2.0, 9.5, 16.0) * 1.4

    # 2. Rolling Breton Countryside Valley & Moorland (z > 24.0)
    pass_progress = smoothstep_np(24.0, 48.0, z)
    hamlet_rise = smoothstep_np(66.0, 86.0, z)
    h_inland = 4.0 + pass_progress * 4.1 + hamlet_rise * 1.1

    overlook_blend = gauss2d(x + 10.0, z - 34.5, 9.5, 7.0)
    h_inland = h_inland * (1.0 - overlook_blend * 0.72) + 4.8 * (overlook_blend * 0.72)

    pass_zone_z = smoothstep_np(24.5, 33.0, z) * (1.0 - smoothstep_np(46.0, 58.0, z))
    west_headland = smoothstep_np(-21.0, -36.0, x) * pass_zone_z
    east_headland = smoothstep_np(7.0, 24.0, x) * pass_zone_z
    h_inland += west_headland * 11.5 + east_headland * 11.5

    hamlet_dist = np.hypot(x - 0.5, z - 98.0)
    barrow_dist = np.hypot(x + 16.5, z - 54.5)
    barrow_stage_dist = np.hypot(x + 8.0, z - 56.5)
    bridge_dist = np.hypot(x + 4.0, z - 73.2)
    inland_flat = np.maximum.reduce([
        1.0 - smoothstep_np(13.0, 18.0, hamlet_dist),
        1.0 - smoothstep_np(6.0, 10.5, barrow_dist),
        1.0 - smoothstep_np(6.5, 10.5, barrow_stage_dist),
        1.0 - smoothstep_np(4.5, 8.5, bridge_dist),
        overlook_blend * 0.85,
    ])
    h_inland += (_v10_fbm(x * 0.85, z * 0.85) - 0.48) * 2.4 * (1.0 - inland_flat * 0.88)

    b_ham = 1.0 - smoothstep_np(13.5, 18.0, hamlet_dist)
    h_inland = h_inland * (1.0 - b_ham) + 9.2 * b_ham

    tavern_dist = np.hypot(x + 13.2, z - 97.5)
    b_tav = 1.0 - smoothstep_np(5.8, 8.5, tavern_dist)
    h_inland = h_inland * (1.0 - b_tav) + 9.2 * b_tav

    b_bar = 1.0 - smoothstep_np(6.5, 10.5, barrow_dist)
    h_inland = h_inland * (1.0 - b_bar) + 8.1 * b_bar

    b_bst = 1.0 - smoothstep_np(6.8, 10.5, barrow_stage_dist)
    h_inland = h_inland * (1.0 - b_bst) + 8.1 * b_bst

    approach_x = 1.0 - smoothstep_np(2.6, 5.4, np.abs(x + 4.0))
    north_grade = smoothstep_np(66.0, 68.7, z) * (1.0 - smoothstep_np(69.05, 69.8, z))
    south_grade = smoothstep_np(76.6, 77.35, z) * (1.0 - smoothstep_np(77.7, 81.5, z))
    grade_w = np.clip(approach_x * np.maximum(north_grade, south_grade), 0.0, 1.0)
    h_inland = h_inland * (1.0 - grade_w) + 8.2 * grade_w

    # Taper creek profile gently beyond |x| ∈ [36, 48] to match V11 world-config
    creek_dz = np.abs(z - get_creek_center_z(x))
    near_bridge_x = np.exp(-((x + 4.0) ** 2) / (5.5 ** 2))
    gorge_outer = 3.8 + near_bridge_x * 0.65
    creek_taper = 1.0 - smoothstep_np(36.0, 48.0, np.abs(x))
    creek_profile = (1.0 - smoothstep_np(0.85, gorge_outer, creek_dz)) * creek_taper
    h_inland -= 2.45 * creek_profile

    bridge_x_mask = 1.0 - smoothstep_np(3.65, 6.2, np.abs(x + 4.0))
    bridge_dz = np.abs(z - 73.2)
    under_bridge_carve = bridge_x_mask * (1.0 - smoothstep_np(3.72, 4.22, bridge_dz))
    max_arch_y = (
        5.85
        + 1.8 * smoothstep_np(2.65, 3.6, bridge_dz)
        + 0.55 * smoothstep_np(3.6, 4.22, bridge_dz)
    )
    target_cap = np.minimum(h_inland, max_arch_y)
    h_inland = h_inland * (1.0 - under_bridge_carve) + target_cap * under_bridge_carve

    # Note: farSouthHill, farWestHill, farEastHill removed for V11 seamless feathering
    inland_blend = smoothstep_np(24.0, 29.5, z)
    mixed = h_coast * (1.0 - inland_blend) + h_inland * inland_blend
    return np.where(z <= 24.0, h_coast, mixed)


# ---------------------------------------------------------------------------
# Spline & Trail Profile Tools
# ---------------------------------------------------------------------------
def catmull_rom_polyline(ctrl: Sequence[Tuple[float, float]], step_m: float = 2.0) -> List[Tuple[float, float]]:
    if len(ctrl) < 2:
        return list(ctrl)
    pts = [ctrl[0]] + list(ctrl) + [ctrl[-1]]
    out: List[Tuple[float, float]] = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
        seg_len = math.hypot(p2[0] - p1[0], p2[1] - p1[1])
        n_steps = max(2, int(math.ceil(seg_len / step_m)))
        for k in range(n_steps):
            t = k / n_steps
            t2 = t * t
            t3 = t2 * t
            x = 0.5 * (
                (2 * p1[0])
                + (-p0[0] + p2[0]) * t
                + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
                + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
            )
            z = 0.5 * (
                (2 * p1[1])
                + (-p0[1] + p2[1]) * t
                + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
                + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
            )
            out.append((x, z))
    out.append(ctrl[-1])
    return out


def resample_polyline(pts: Sequence[Tuple[float, float]], spacing: float = 1.5) -> Tuple[np.ndarray, np.ndarray]:
    xs = np.array([p[0] for p in pts], dtype=np.float64)
    zs = np.array([p[1] for p in pts], dtype=np.float64)
    diffs = np.hypot(np.diff(xs), np.diff(zs))
    s = np.concatenate([[0.0], np.cumsum(diffs)])
    total = float(s[-1])
    n = max(2, int(math.ceil(total / spacing)) + 1)
    s_new = np.linspace(0.0, total, n)
    return np.interp(s_new, s, xs), np.interp(s_new, s, zs)


def define_trails() -> List[dict]:
    """
    Defines all guaranteed walkable Finistère trails connecting the V10 core,
    both new piers, Yeun Elez causeway entries, Brasparts, Roc'h Trévézel, and Roc'h Ruz.
    """
    y_ker_w = float(get_v10_core_terrain_height(np.array([-13.0]), np.array([112.0]))[0])
    y_ker_e = float(get_v10_core_terrain_height(np.array([4.0]), np.array([112.0]))[0])

    return [
        {
            "name": "ker_ys_to_pen_hir",
            "ctrl": [
                (-13.0, 112.0),
                (-38.0, 126.0),
                (-78.0, 124.0),
                (-134.0, 98.0),
                (-194.0, 76.0),
                (-244.0, 58.0),
                (-284.0, 48.0),
                (-296.0, 42.0),
                (-310.0, 35.0),
                (-325.0, 22.0),
            ],
            "pins": [
                ((-13.0, 112.0), y_ker_w),
                ((-38.0, 126.0), 9.6),
                ((-78.0, 124.0), 13.0),
                ((-284.0, 48.0), 36.0),
                ((-296.0, 42.0), 37.0),
                ((-310.0, 35.0), 38.0),
                ((-325.0, 22.0), 37.0),
            ],
            "min_y": 6.0,
            "half_flat": 3.2,
            "blend_outer": 22.0,
        },
        {
            "name": "pen_hir_pier_ramp",
            # Scenic cliffside switchback: penHirCalvaire (-284,48, y=36) -> penhir pier (-248,-18, y=0.85)
            # Strictly south of z=-20 so the open Atlantic channel clamp (z<-26) never cuts the ramp!
            "ctrl": [
                (-284.0, 48.0),
                (-266.0, 32.0),
                (-254.0, 14.0),
                (-276.0, 2.0),
                (-294.0, -4.0),
                (-282.0, -14.0),
                (-264.0, -16.0),
                (-250.5, -18.0),
                (-247.0, -18.0),
            ],
            "pins": [
                ((-284.0, 48.0), 36.0),
                ((-250.5, -18.0), 1.05),
                ((-247.0, -18.0), 0.78),
            ],
            "min_y": 0.75,
            "half_flat": 3.0,
            "blend_outer": 14.0,
            "mask_stop_x_gt": -248.0,
            "carve_coast_only": True,
        },
        {
            "name": "ker_ys_to_se_crossroads",
            "ctrl": [
                (4.0, 112.0),
                (26.0, 134.0),
                (62.0, 166.0),
                (105.0, 200.0),
            ],
            "pins": [
                ((4.0, 112.0), y_ker_e),
                ((26.0, 134.0), 10.6),
                ((105.0, 200.0), 21.0),
            ],
            "min_y": 8.0,
            "half_flat": 3.2,
            "blend_outer": 22.0,
        },
        {
            "name": "se_crossroads_to_brasparts",
            # Sweeping S-climb: (105,200, y=21) -> braspartsCalvaire (216,272, y=69) -> stele (224,266, y=71.8) -> Chapel (235,255, y=74)
            "ctrl": [
                (105.0, 200.0),
                (136.0, 224.0),
                (160.0, 258.0),
                (148.0, 286.0),
                (180.0, 294.0),
                (206.0, 284.0),
                (216.0, 272.0),
                (224.0, 266.0),
                (235.0, 255.0),
            ],
            "pins": [
                ((105.0, 200.0), 21.0),
                ((216.0, 272.0), 69.0),
                ((224.0, 266.0), 71.8),
                ((235.0, 255.0), 74.0),
            ],
            "min_y": 18.0,
            "half_flat": 3.2,
            "blend_outer": 22.0,
        },
        {
            "name": "brasparts_to_anse_est",
            # Descending ridge trail north to East Cove pier (200,-24, y=0.85); len ~320m -> avg slope ~0.23
            "ctrl": [
                (235.0, 255.0),
                (260.0, 224.0),
                (264.0, 178.0),
                (244.0, 126.0),
                (232.0, 72.0),
                (226.0, 20.0),
                (216.0, -14.0),
                (202.5, -24.0),
                (199.0, -24.0),
            ],
            "pins": [
                ((235.0, 255.0), 74.0),
                ((202.5, -24.0), 1.05),
                ((199.0, -24.0), 0.78),
            ],
            "min_y": 0.75,
            "half_flat": 3.0,
            "blend_outer": 18.0,
            "mask_stop_x_lt": 200.0,
            "carve_coast_only": True,
        },
        {
            "name": "se_crossroads_to_yeun_west",
            "ctrl": [
                (105.0, 200.0),
                (102.0, 260.0),
                (118.0, 325.0),
                (148.0, 388.0),
                (168.0, 444.0),
                (158.0, 452.0),
                (145.0, 455.0),
            ],
            "pins": [
                ((105.0, 200.0), 21.0),
                ((168.0, 444.0), 24.1),
                ((158.0, 452.0), 23.3),
                ((145.0, 455.0), 22.55),
            ],
            "min_y": 19.0,
            "half_flat": 3.2,
            "blend_outer": 20.0,
        },
        {
            "name": "brasparts_to_yeun_north",
            # S-switchback down the south shoulder of Brasparts (235,255, y=74) to North Causeway (240,385, y=22.55)
            "ctrl": [
                (235.0, 255.0),
                (262.0, 286.0),
                (292.0, 304.0),
                (258.0, 318.0),
                (212.0, 330.0),
                (198.0, 352.0),
                (224.0, 370.0),
                (240.0, 385.0),
            ],
            "pins": [
                ((235.0, 255.0), 74.0),
                ((240.0, 385.0), 22.55),
            ],
            "min_y": 22.3,
            "half_flat": 3.2,
            "blend_outer": 20.0,
        },
        {
            "name": "brasparts_to_trevezel",
            # High moorland ridge east from Brasparts to Roc'h Trévézel
            "ctrl": [
                (235.0, 255.0),
                (296.0, 256.0),
                (356.0, 274.0),
                (414.0, 292.0),
                (464.0, 312.0),
                (510.0, 330.0),
            ],
            "pins": [
                ((235.0, 255.0), 74.0),
                ((510.0, 330.0), 82.0),
            ],
            "min_y": 42.0,
            "half_flat": 3.2,
            "blend_outer": 24.0,
        },
        {
            "name": "trevezel_to_roch_ruz",
            "ctrl": [
                (510.0, 330.0),
                (504.0, 368.0),
                (492.0, 412.0),
                (492.0, 472.0),
                (514.0, 475.0),
                (526.0, 480.0),
                (538.0, 488.0),
                (545.0, 495.0),
            ],
            "pins": [
                ((510.0, 330.0), 82.0),
                ((492.0, 472.0), 79.0),
                ((526.0, 480.0), 86.2),
                ((538.0, 488.0), 89.8),
                ((545.0, 495.0), 92.0),
            ],
            "min_y": 55.0,
            "half_flat": 3.2,
            "blend_outer": 20.0,
        },
        {
            "name": "yeun_east_to_roch_ruz_calvaire",
            # Grand multi-leg switchback climbing from East Causeway (405,530, y=22.55) to Roc'h Ruz Calvaire (492,472, y=79.0)
            "ctrl": [
                (405.0, 530.0),
                (438.0, 558.0),
                (482.0, 580.0),
                (496.0, 552.0),
                (458.0, 524.0),
                (442.0, 496.0),
                (468.0, 478.0),
                (492.0, 472.0),
            ],
            "pins": [
                ((405.0, 530.0), 22.55),
                ((492.0, 472.0), 79.0),
            ],
            "min_y": 22.3,
            "half_flat": 3.0,
            "blend_outer": 15.0,
        },
    ]


def build_trail_profile(
    xs: np.ndarray,
    zs: np.ndarray,
    dem: np.ndarray,
    pins: Sequence[Tuple[Tuple[float, float], float]],
    min_y: float,
    max_slope: float = 0.29,
) -> np.ndarray:
    n = len(xs)
    ds = np.hypot(np.diff(xs), np.diff(zs))
    ys = np.maximum(min_y, sample_world_dem(dem, xs, zs))

    pin_idx: Dict[int, float] = {}
    for (px, pz), py in pins:
        idx = int(np.argmin(np.hypot(xs - px, zs - pz)))
        pin_idx[idx] = py
        ys[idx] = py

    sorted_pins = sorted(pin_idx.items(), key=lambda kv: kv[0])
    if len(sorted_pins) >= 2:
        for (i0, y0), (i1, y1) in zip(sorted_pins[:-1], sorted_pins[1:]):
            if i1 > i0:
                span_ds = float(ds[i0:i1].sum())
                req_slope = abs(y1 - y0) / max(span_ds, 1e-6)
                if req_slope > max_slope:
                    raise ValueError(f"Infeasible trail pin span: dy={y1-y0:.2f}m over ds={span_ds:.1f}m (req slope {req_slope:.3f} > {max_slope})")
                t = np.linspace(0.0, 1.0, i1 - i0 + 1)
                linear = y0 + (y1 - y0) * t
                ys[i0 : i1 + 1] = ys[i0 : i1 + 1] * 0.22 + linear * 0.78

    for _ in range(80):
        sm = ys.copy()
        sm[1:-1] = 0.25 * ys[:-2] + 0.50 * ys[1:-1] + 0.25 * ys[2:]
        ys = sm
        for idx, py in pin_idx.items():
            ys[idx] = py
        for i in range(n - 1):
            lim = max_slope * float(ds[i])
            if ys[i + 1] > ys[i] + lim:
                ys[i + 1] = ys[i] + lim
            elif ys[i + 1] < ys[i] - lim:
                ys[i + 1] = ys[i] - lim
            if (i + 1) in pin_idx:
                ys[i + 1] = pin_idx[i + 1]
        for i in range(n - 2, -1, -1):
            lim = max_slope * float(ds[i])
            if ys[i] > ys[i + 1] + lim:
                ys[i] = ys[i + 1] + lim
            elif ys[i] < ys[i + 1] - lim:
                ys[i] = ys[i + 1] - lim
            if i in pin_idx:
                ys[i] = pin_idx[i]

    return np.maximum(min_y, ys)


def closest_polyline_distance_and_height(
    wx: np.ndarray,
    wz: np.ndarray,
    tx: np.ndarray,
    tz: np.ndarray,
    ty: np.ndarray,
    pad: float = 20.0,
) -> Tuple[np.ndarray, np.ndarray]:
    """Compute distance and interpolated height from grid cells within trail bbox to dense polyline."""
    h, w = wx.shape
    min_dist = np.full((h, w), 1e9, dtype=np.float64)
    best_y = np.zeros((h, w), dtype=np.float64)

    x_lo = float(tx.min()) - pad
    x_hi = float(tx.max()) + pad
    z_lo = float(tz.min()) - pad
    z_hi = float(tz.max()) + pad

    col_idx = np.where((wx[0, :] >= x_lo) & (wx[0, :] <= x_hi))[0]
    row_idx = np.where((wz[:, 0] >= z_lo) & (wz[:, 0] <= z_hi))[0]
    if len(col_idx) == 0 or len(row_idx) == 0:
        return min_dist, best_y

    c0, c1 = int(col_idx[0]), int(col_idx[-1]) + 1
    r0, r1 = int(row_idx[0]), int(row_idx[-1]) + 1
    sub_x = wx[r0:r1, c0:c1]
    sub_z = wz[r0:r1, c0:c1]
    sub_d = np.full(sub_x.shape, 1e9, dtype=np.float64)
    sub_y = np.zeros(sub_x.shape, dtype=np.float64)

    for i in range(len(tx) - 1):
        ax, az, ay = tx[i], tz[i], ty[i]
        bx, bz, by = tx[i + 1], tz[i + 1], ty[i + 1]
        abx = bx - ax
        abz = bz - az
        ab2 = abx * abx + abz * abz
        if ab2 < 1e-8:
            continue
        t = np.clip(((sub_x - ax) * abx + (sub_z - az) * abz) / ab2, 0.0, 1.0)
        dx = sub_x - (ax + abx * t)
        dz = sub_z - (az + abz * t)
        d = np.hypot(dx, dz)
        mask = d < sub_d
        if np.any(mask):
            sub_d[mask] = d[mask]
            sub_y[mask] = ay + (by - ay) * t[mask]

    min_dist[r0:r1, c0:c1] = sub_d
    best_y[r0:r1, c0:c1] = sub_y
    return min_dist, best_y


# ---------------------------------------------------------------------------
# Terrain Synthesis Pipeline
# ---------------------------------------------------------------------------
def build_terrain_dem() -> Tuple[np.ndarray, np.ndarray, dict, List[dict]]:
    # 1. Fetch real Finistère Terrarium elevation mosaics
    crozon_raw, crozon_info = fetch_terrarium_patch("crozon_pen_hir", CROZON_BBOX)
    arree_raw, arree_info = fetch_terrarium_patch("monts_d_arree", ARREE_BBOX)

    crozon_m = gaussian_blur_2d(crozon_raw, 1.0)
    arree_m = gaussian_blur_2d(arree_raw, 0.9)

    cx0, cy0 = crozon_info["tileRange"]["x0"], crozon_info["tileRange"]["y0"]
    ax0, ay0 = arree_info["tileRange"]["x0"], arree_info["tileRange"]["y0"]

    xs_1d = np.linspace(WORLD_MIN_X, WORLD_MAX_X, DEM_SIZE, dtype=np.float64)
    zs_1d = np.linspace(WORLD_MIN_Z, WORLD_MAX_Z, DEM_SIZE, dtype=np.float64)
    wx, wz = np.meshgrid(xs_1d, zs_1d)

    # 2. Sample real Crozon & Monts d'Arrée patches with smooth non-linear Aulne gap compression
    croz_lon = -4.662 + ((wx - WORLD_MIN_X) / 760.0) * 0.215
    croz_lat = 48.292 - ((wz - WORLD_MIN_Z) / WORLD_SIZE_Z) * 0.068
    cpx, cpy = latlon_to_mosaic_px(croz_lat, croz_lon, cx0, cy0)
    croz_sample = bilinear_sample_grid(crozon_m, cpx, cpy)

    arree_lon = -4.008 + ((wx - (-40.0)) / 760.0) * 0.168
    arree_lat = 48.424 - ((wz - WORLD_MIN_Z) / WORLD_SIZE_Z) * 0.105
    apx, apy = latlon_to_mosaic_px(arree_lat, arree_lon, ax0, ay0)
    arree_sample = bilinear_sample_grid(arree_m, apx, apy)

    # Rich real-DEM macro land elevation + stylized ~2.5x vertical relief exaggeration
    croz_land = np.clip(croz_sample, 0.0, 120.0)
    croz_macro = 6.0 + croz_land * 0.34
    arree_macro = 18.0 + np.clip(arree_sample - 175.0, -30.0, 220.0) * 0.28

    aulne_wobble = (fbm_2d(DEM_SIZE, DEM_SIZE, 64.0, octaves=3, seed=11) - 0.5) * 44.0
    w_arree = smoothstep_np(10.0, 185.0, wx + aulne_wobble)
    dem_real = croz_macro * (1.0 - w_arree) + arree_macro * w_arree

    # Multi-scale real high-pass ridges (drifts & erosion gullies from real Finistère terrain!)
    real_hp = (
        (croz_sample - gaussian_blur_2d(croz_sample, 10.0)) * 0.22 * (1.0 - w_arree)
        + (arree_sample - gaussian_blur_2d(arree_sample, 9.0)) * 0.24 * w_arree
    )
    real_hp = np.clip(real_hp, -9.0, 12.0)

    # Organic directional Breton ridge & heathland undulations (SW-NE Armorican strike!)
    sw_ne = fbm_2d(DEM_SIZE, DEM_SIZE, 48.0, octaves=4, seed=151)
    warp_x = (fbm_2d(DEM_SIZE, DEM_SIZE, 78.0, octaves=3, seed=177) - 0.5) * 90.0
    warp_z = (fbm_2d(DEM_SIZE, DEM_SIZE, 78.0, octaves=3, seed=193) - 0.5) * 90.0
    armorican_waves = (
        np.sin(((wx + warp_x) * 0.65 - (wz + warp_z) * 0.45) * 0.022) * 5.8
        + np.cos(((wx - warp_z * 0.6) * 0.32 + (wz + warp_x * 0.6) * 0.58) * 0.031) * 3.6
    )
    ridge_noise = (1.0 - np.abs(fbm_2d(DEM_SIZE, DEM_SIZE, 34.0, octaves=4, seed=109) * 2.0 - 1.0)) ** 1.55
    fine_noise = (fbm_2d(DEM_SIZE, DEM_SIZE, 16.0, octaves=3, seed=73) - 0.5) * 4.2

    # 3. Macro Finistère landscape — gentle rolling moors rising smoothly from Ker-Ys (~10m) to Arrée foothills (~30m)
    east_rise = smoothstep_np(95.0, 560.0, wx) * 16.0 + smoothstep_np(340.0, 680.0, wx) * 10.0
    south_moors = smoothstep_np(160.0, 760.0, wz) * 9.0 + smoothstep_np(720.0, 955.0, wz) * 18.0
    h = 10.5 + east_rise + south_moors + (dem_real - 18.0) * 0.42 + real_hp * 0.65 + armorican_waves * 0.72 + (sw_ne - 0.48) * 9.5 + fine_noise * 0.75

    # Gentle western coastal moorland behind Pen-Hir (keeps Ker-Ys apron low!)
    west_moor = smoothstep_np(-120.0, -310.0, wx) * smoothstep_np(20.0, 140.0, wz) * (1.0 - smoothstep_np(720.0, 950.0, wz))
    h += west_moor * (8.5 + ridge_noise * 5.5)

    # Far southern & eastern enclosing horizon hills
    h += smoothstep_np(760.0, 955.0, wz) * (14.0 + ridge_noise * 18.0)
    h += smoothstep_np(610.0, 720.0, wx) * smoothstep_np(120.0, 340.0, wz) * (12.0 + ridge_noise * 16.0)
    d_menez = np.hypot((wx + 185.0) * 0.85, (wz - 690.0) * 1.1)
    h += np.exp(-((d_menez / 145.0) ** 1.45)) * (22.0 + ridge_noise * 10.0)
    d_chevre = np.hypot((wx + 245.0) * 0.9, (wz - 390.0) * 1.15)
    h += np.exp(-((d_chevre / 118.0) ** 1.4)) * (14.0 + ridge_noise * 6.0)

    # --- Gentle Moorland Apron around Ker-Ys core (eliminates quarry walls outside [-46,42]x[-36,112]!) ---
    apron_dx = np.maximum.reduce([np.zeros_like(wx), CORE_MIN_X - wx, wx - CORE_MAX_X])
    apron_dz = np.maximum.reduce([np.zeros_like(wz), CORE_MIN_Z - wz, wz - CORE_MAX_Z])
    apron_dist = np.hypot(apron_dx, apron_dz)
    apron_w = (1.0 - smoothstep_np(16.0, 95.0, apron_dist)) * smoothstep_np(6.0, 26.0, wz)
    h_apron = 10.2 + smoothstep_np(24.0, 118.0, wz) * 1.6 + (sw_ne - 0.5) * 3.5 + smoothstep_np(32.0, 95.0, apron_dist) * 4.5
    h = h * (1.0 - apron_w) + h_apron * apron_w

    # --- Landmark Massifs (spatially masked, monotonically peaking at exact landmark coordinates — ZERO bowls!) ---
    ang_mod = 1.0 + (ridge_noise - 0.45) * 0.28

    # 1. Pointe de Pen-Hir dramatic promontory (cliff crest ~36-39m right at overlook (-310,35), sloping inland gently)
    pen_hir_massif = np.maximum.reduce([
        gauss2d(wx + 310.0, wz - 35.0, 58.0, 44.0),
        gauss2d(wx + 284.0, wz - 52.0, 68.0, 54.0) * 0.88,
        gauss2d(wx + 325.0, wz - 22.0, 34.0, 28.0) * 0.94,
    ])
    pen_hir_env = smoothstep_np(0.06, 0.24, pen_hir_massif)
    pen_hir_h = 10.0 + pen_hir_massif * 28.5 + (real_hp * 0.35 + ridge_noise * 2.5) * smoothstep_np(18.0, 55.0, np.hypot(wx + 310.0, wz - 35.0))
    h = h * (1.0 - pen_hir_env * 0.85) + np.maximum(h, pen_hir_h) * (pen_hir_env * 0.85)

    # 2. Mont Saint-Michel de Brasparts — TRUE iconic conical crest at (235, 255) = 74.0m overlooking Yeun Elez!
    d_bras_raw = np.hypot(wx - 235.0, wz - 255.0)
    d_bras = np.hypot((wx - 235.0) * 0.94 + (wz - 255.0) * 0.16, (wz - 255.0) * 1.02 - (wx - 235.0) * 0.12)
    bras_clear = 1.0 - smoothstep_np(65.0, 125.0, d_bras_raw)
    # Clear any high base noise inside the conical skirt so NOTHING rises above the chapel crest!
    h_bras_base = 22.0 + 4.0 * smoothstep_np(110.0, 40.0, d_bras_raw)
    bras_cone = 22.0 + 52.0 * np.exp(-((d_bras / (84.0 * ang_mod)) ** 1.32))
    bras_spur = (real_hp * 0.35 + ridge_noise * 3.2) * smoothstep_np(24.0, 68.0, d_bras_raw) * (1.0 - smoothstep_np(78.0, 130.0, d_bras_raw))
    h_bras_target = np.minimum(bras_cone + bras_spur, 73.5 - np.clip((d_bras_raw - 8.0) * 0.22, 0.0, 45.0))
    # Blend smoothly onto the cone across d <= 125m; outside 125m untouched
    h = h * (1.0 - bras_clear) + np.maximum(h_bras_base, h_bras_target) * bras_clear
    # Guarantee no nearby ridge exceeds 74.0m anywhere within 115m of Brasparts summit!
    bras_cap = 74.0 - smoothstep_np(8.0, 95.0, d_bras_raw) * 28.0
    h = np.where(d_bras_raw < 105.0, np.minimum(h, bras_cap), h)

    # 3. Roc'h Trévézel craggy quartzite crest at (510, 330) = 82.0m (no bowl!)
    d_trev_raw = np.hypot(wx - 510.0, wz - 330.0)
    d_trev = np.hypot((wx - 510.0) * 0.84 - (wz - 330.0) * 0.20, (wz - 330.0) * 1.10 + (wx - 510.0) * 0.16)
    trev_clear = 1.0 - smoothstep_np(58.0, 108.0, d_trev_raw)
    trev_cone = 34.0 + 48.0 * np.exp(-((d_trev / (84.0 * ang_mod)) ** 1.30))
    trev_spur = (real_hp * 0.45 + ridge_noise * 4.2) * smoothstep_np(22.0, 62.0, d_trev_raw) * (1.0 - smoothstep_np(72.0, 118.0, d_trev_raw))
    h_trev_target = np.minimum(trev_cone + trev_spur, 81.8 - np.clip((d_trev_raw - 8.0) * 0.24, 0.0, 42.0))
    h = h * (1.0 - trev_clear) + h_trev_target * trev_clear

    # 4. Roc'h Ruz Summit & Tor Plateau at (545, 495) = 92.0m (unique highest peak, zero clipping!)
    d_ruz_raw = np.hypot(wx - 545.0, wz - 495.0)
    d_ruz = np.hypot((wx - 545.0) * 0.86 + (wz - 495.0) * 0.20, (wz - 495.0) * 1.06 - (wx - 545.0) * 0.16)
    ruz_clear = 1.0 - smoothstep_np(68.0, 128.0, d_ruz_raw)
    ruz_cone = 36.0 + 56.0 * np.exp(-((d_ruz / (90.0 * ang_mod)) ** 1.30))
    ruz_spur = (real_hp * 0.45 + ridge_noise * 4.5) * smoothstep_np(24.0, 68.0, d_ruz_raw) * (1.0 - smoothstep_np(80.0, 132.0, d_ruz_raw))
    h_ruz_target = np.minimum(ruz_cone + ruz_spur, 91.9 - np.clip((d_ruz_raw - 6.0) * 0.22, 0.0, 48.0))
    h = h * (1.0 - ruz_clear) + h_ruz_target * ruz_clear

    # High moorland saddle strictly between Brasparts & Roc'h Trévézel (SPATIALLY MASKED — zero global floor!)
    saddle_mask = (
        np.exp(-((wz - (255.0 + (wx - 235.0) * 0.27)) / 42.0) ** 2)
        * smoothstep_np(295.0, 345.0, wx)
        * (1.0 - smoothstep_np(425.0, 470.0, wx))
    )
    h_saddle = 46.0 + saddle_mask * 12.0 + real_hp * 0.35 + ridge_noise * 3.5
    h = h * (1.0 - saddle_mask * 0.85) + np.maximum(h, h_saddle) * (saddle_mask * 0.85)

    # Secondary gentle N-S ridge linking Roc'h Trévézel (510,330) to Roc'h Ruz Calvaire (492,472)
    east_ridge_mask = (
        np.exp(-((wx - 500.0) / 36.0) ** 2)
        * smoothstep_np(345.0, 380.0, wz)
        * (1.0 - smoothstep_np(435.0, 468.0, wz))
    )
    h = h * (1.0 - east_ridge_mask * 0.72) + np.maximum(h, 58.0 + ridge_noise * 4.0) * (east_ridge_mask * 0.72)

    # --- Yeun Elez Organic Lobed Peat Bog Basin (YEUN_WATER_LEVEL = 22.0m) ---
    yw_x = (fbm_2d(DEM_SIZE, DEM_SIZE, 72.0, octaves=4, seed=211) - 0.5) * 115.0
    yw_z = (fbm_2d(DEM_SIZE, DEM_SIZE, 72.0, octaves=4, seed=251) - 0.5) * 115.0
    yeun_nx = (wx - 275.0 + yw_x) / 148.0
    yeun_nz = (wz - 548.0 + yw_z) / 138.0
    d_lobe_se = np.hypot((wx - 348.0 + yw_x * 0.4) / 78.0, (wz - 622.0 + yw_z * 0.4) / 68.0)
    d_lobe_sw = np.hypot((wx - 195.0 + yw_x * 0.4) / 72.0, (wz - 600.0 + yw_z * 0.4) / 64.0)
    yeun_r = np.minimum.reduce([np.hypot(yeun_nx, yeun_nz), d_lobe_se + 0.08, d_lobe_sw + 0.08])
    box_dist = np.maximum.reduce([
        (124.0 - wx) / 28.0, (wx - 436.0) / 28.0,
        (386.0 - wz) / 26.0, (wz - 696.0) / 26.0,
    ])
    yeun_r = np.maximum(yeun_r, 0.72 + np.maximum(0.0, box_dist) * 0.65)

    nw_bank_keep = np.maximum(
        1.0 - smoothstep_np(0.0, 44.0, np.hypot(wx - 156.0, wz - 442.0)),
        1.0 - smoothstep_np(14.0, 32.0, np.hypot(wx - 138.0, wz - 452.0)),
    )
    n_bank_keep = 1.0 - smoothstep_np(14.0, 34.0, np.hypot(wx - 240.0, wz - 376.0))
    e_bank_keep = 1.0 - smoothstep_np(16.0, 36.0, np.hypot(wx - 416.0, wz - 532.0))
    shore_keep = np.maximum.reduce([nw_bank_keep, n_bank_keep, e_bank_keep])

    yeun_rim_mask = smoothstep_np(0.76, 1.06, yeun_r) * (1.0 - smoothstep_np(1.12, 1.65, yeun_r))
    h = np.maximum(h, 24.4 * yeun_rim_mask)

    basin_w = (1.0 - smoothstep_np(0.74, 0.98, yeun_r)) * (1.0 - shore_keep * 0.96)
    for cw_name in ("yeun_west", "yeun_north", "yeun_east"):
        if cw_name == "yeun_west":
            cw_x, cw_z = resample_polyline([(168.0, 467.0), (205.0, 488.0), (242.0, 508.0)], 2.0)
        elif cw_name == "yeun_north":
            cw_x, cw_z = resample_polyline([(243.0, 405.0), (254.0, 452.0), (259.0, 492.0)], 2.0)
        else:
            cw_x, cw_z = resample_polyline([(292.0, 523.0), (340.0, 526.0), (388.0, 529.0)], 2.0)
        d_cw, _ = closest_polyline_distance_and_height(wx, wz, cw_x, cw_z, np.zeros_like(cw_x), pad=28.0)
        basin_w = np.maximum(basin_w, 1.0 - smoothstep_np(8.0, 22.0, d_cw))

    peat_noise = (fbm_2d(DEM_SIZE, DEM_SIZE, 36.0, octaves=3, seed=307) - 0.5) * 1.4
    peat_bed = np.clip(20.0 + 1.25 * smoothstep_np(0.25, 0.90, yeun_r) + peat_noise, 19.55, 21.65)
    h = h * (1.0 - basin_w) + peat_bed * basin_w

    dry_bank_mask = np.maximum.reduce([
        gauss2d(wx - 168.0, wz - 444.0, 24.0, 18.0),
        gauss2d(wx - 158.0, wz - 452.0, 18.0, 15.0),
        gauss2d(wx - 142.0, wz - 453.0, 12.0, 12.0),
        gauss2d(wx - 240.0, wz - 378.0, 16.0, 14.0),
        gauss2d(wx - 414.0, wz - 531.0, 18.0, 18.0),
    ])
    h = np.where(dry_bank_mask > 0.25, np.maximum(h, 22.65 + (dry_bank_mask - 0.25) * 1.4), h)

    d_islet = np.hypot(wx - 265.0, wz - 520.0)
    islet_noise = (fbm_2d(DEM_SIZE, DEM_SIZE, 16.0, octaves=2, seed=401) - 0.5) * 4.2
    islet_shape = 1.0 - smoothstep_np(9.0, 20.0, d_islet + islet_noise)
    islet_target = 23.2 - smoothstep_np(8.0, 14.5, d_islet) * 0.65
    h = np.where(islet_shape > 0.001, np.maximum(h * (1.0 - islet_shape) + islet_target * islet_shape, 19.6 + islet_shape * 3.55), h)
    islet_crown = 1.0 - smoothstep_np(8.5, 13.5, d_islet)
    h = h * (1.0 - islet_crown) + 23.2 * islet_crown

    for px, pz in [(145.0, 455.0), (240.0, 385.0), (405.0, 530.0), (255.0, 515.0), (262.0, 508.0), (275.0, 522.0)]:
        abut = 1.0 - smoothstep_np(3.2, 8.5, np.hypot(wx - px, wz - pz))
        h = h * (1.0 - abut) + 22.52 * abut

    # --- Expressive Breton Finistère Coastline (keeping pier land approaches dry!) ---
    cw_hi = (fbm_2d(DEM_SIZE, DEM_SIZE, 28.0, octaves=3, seed=523) - 0.5) * 16.0
    cw_lo = (fbm_2d(DEM_SIZE, DEM_SIZE, 96.0, octaves=3, seed=521) - 0.5) * 38.0
    z_coast = np.full_like(xs_1d, -16.0)
    # Keep land solid behind Pen-Hir ramp (-300..-248) north to z=-18
    z_coast += 16.0 * smoothstep_np(-265.0, -308.0, xs_1d)
    # Small Anse de Pen-Hir harbor scoop centered strictly EAST of the pier tip (-228..-180)
    z_coast += 16.0 * np.exp(-((xs_1d + 206.0) / 34.0) ** 2)
    # Ker-Ys headland shoulders
    z_coast -= 10.0 * np.exp(-((xs_1d + 102.0) / 34.0) ** 2)
    z_coast -= 10.0 * np.exp(-((xs_1d - 96.0) / 38.0) ** 2)
    z_coast -= 10.0 * np.exp(-((xs_1d + 2.0) / 44.0) ** 2)
    # Small Anse Est harbor scoop centered strictly WEST of the pier tip (155..188)
    z_coast += 14.0 * np.exp(-((xs_1d - 168.0) / 28.0) ** 2)
    # Headland around x=275 & ragged NE coast
    z_coast -= 14.0 * np.exp(-((xs_1d - 285.0) / 38.0) ** 2)
    z_coast -= smoothstep_np(335.0, 445.0, xs_1d) * 68.0
    z_coast -= smoothstep_np(450.0, 620.0, xs_1d) * 118.0
    z_coast += 28.0 * np.exp(-((xs_1d - 495.0) / 52.0) ** 2)

    z_coast_2d = z_coast[None, :] + (cw_lo * 0.40 + cw_hi * 0.65) * (1.0 - smoothstep_np(-18.0, -32.0, -np.abs(wx - 0.0)))
    z_coast_2d = np.where((wx > -520.0) & (wx < 325.0), np.maximum(z_coast_2d, -26.0), z_coast_2d)

    west_edge = (
        -338.0
        + smoothstep_np(22.0, -30.0, wz) * 95.0
        + 82.0 * np.exp(-((wz - 220.0) / 96.0) ** 2)
        - 42.0 * np.exp(-((wz - 405.0) / 88.0) ** 2)
        + 68.0 * np.exp(-((wz - 620.0) / 115.0) ** 2)
        - 58.0 * np.exp(-((wz - 855.0) / 108.0) ** 2)
        + cw_lo * 0.48 + cw_hi * 0.60
    )

    pen_hir_keep = gauss2d(wx + 318.0, wz - 32.0, 36.0, 28.0)
    # Keep the Pen-Hir pier land approach (-288..-248, -18..+50) & East Cove approach (+199..+245, -24..+60) solidly on land!
    penhir_ramp_keep = (
        smoothstep_np(-296.0, -284.0, wx) * (1.0 - smoothstep_np(-249.5, -245.5, wx))
        * smoothstep_np(-21.0, -16.0, wz) * (1.0 - smoothstep_np(52.0, 68.0, wz))
    )
    east_ramp_keep = (
        smoothstep_np(198.5, 202.0, wx) * (1.0 - smoothstep_np(244.0, 260.0, wx))
        * smoothstep_np(-27.0, -22.0, wz) * (1.0 - smoothstep_np(58.0, 74.0, wz))
    )
    ramp_keep = np.maximum(penhir_ramp_keep, east_ramp_keep)

    is_sea_north = smoothstep_np(z_coast_2d + 10.0, z_coast_2d - 6.0, wz) * (1.0 - ramp_keep)
    is_sea_west = smoothstep_np(west_edge + 15.0, west_edge - 7.0, wx) * (1.0 - np.clip(pen_hir_keep * 1.4, 0.0, 1.0)) * (1.0 - ramp_keep)
    open_atlantic = smoothstep_np(-22.0, -32.0, wz) * (1.0 - smoothstep_np(318.0, 355.0, wx))
    tas_sea = smoothstep_np(-328.0, -356.0, wx) * smoothstep_np(82.0, 38.0, wz)

    sea_mask = np.maximum.reduce([is_sea_north, is_sea_west, open_atlantic, tas_sea])
    near_pen_hir = gauss2d(wx + 318.0, wz - 32.0, 52.0, 48.0)
    sea_mask = sea_mask * (1.0 - near_pen_hir * 0.72) + smoothstep_np(0.30, 0.70, sea_mask) * (near_pen_hir * 0.72)

    sea_floor = -5.4 - np.clip(sea_mask * 4.5 + smoothstep_np(-35.0, -240.0, wz) * 4.2 + smoothstep_np(-340.0, -520.0, wx) * 2.5, 0.0, 9.5)
    sea_floor += (fbm_2d(DEM_SIZE, DEM_SIZE, 40.0, octaves=2, seed=701) - 0.5) * 1.4
    h = h * (1.0 - sea_mask) + sea_floor * sea_mask

    # Tight sheltered harbor cuts right beside pier tips (never flooding pier land approaches!)
    penhir_bay_cut = np.maximum.reduce([
        1.0 - smoothstep_np(12.0, 24.0, np.hypot(wx + 225.0, wz + 22.0)),
        1.0 - smoothstep_np(8.5, 14.5, np.hypot(wx + 234.0, wz + 18.0)),
    ]) * (1.0 - penhir_ramp_keep)
    h = np.where(penhir_bay_cut > 0.01, h * (1.0 - penhir_bay_cut) + (-5.0) * penhir_bay_cut, h)
    penhir_land_abut = gauss2d(wx + 252.0, wz + 18.0, 7.5, 7.5)
    h = h * (1.0 - penhir_land_abut * 0.9) + 1.3 * (penhir_land_abut * 0.9)
    penhir_pier_water = (
        smoothstep_np(-246.5, -242.0, wx)
        * (1.0 - smoothstep_np(-224.0, -210.0, wx))
        * (1.0 - smoothstep_np(8.0, 16.0, np.abs(wz + 18.0)))
    )
    h = h * (1.0 - penhir_pier_water) + (-4.6) * penhir_pier_water

    east_bay_cut = np.maximum.reduce([
        1.0 - smoothstep_np(12.0, 25.0, np.hypot(wx - 178.0, wz + 28.0)),
        1.0 - smoothstep_np(8.5, 14.5, np.hypot(wx - 186.0, wz + 24.0)),
    ]) * (1.0 - east_ramp_keep)
    h = np.where(east_bay_cut > 0.01, h * (1.0 - east_bay_cut) + (-5.0) * east_bay_cut, h)
    east_land_abut = gauss2d(wx - 204.5, wz + 24.0, 7.5, 7.5)
    h = h * (1.0 - east_land_abut * 0.9) + 1.3 * (east_land_abut * 0.9)
    east_pier_water = (
        smoothstep_np(198.0, 194.0, wx)
        * (1.0 - smoothstep_np(176.0, 162.0, wx))
        * (1.0 - smoothstep_np(8.0, 16.0, np.abs(wz + 24.0)))
    )
    h = h * (1.0 - east_pier_water) + (-4.6) * east_pier_water

    for tx, tz, tr in TAS_DE_POIS:
        d_tas = np.hypot(wx - tx, wz - tz)
        tas_cut = 1.0 - smoothstep_np(tr + 14.0, tr + 34.0, d_tas)
        h = np.where(tas_cut > 0.001, np.minimum(h, -5.2), h)

    core_dx = np.maximum.reduce([np.zeros_like(wx), CORE_MIN_X - wx, wx - CORE_MAX_X])
    core_dz = np.maximum.reduce([np.zeros_like(wz), CORE_MIN_Z - wz, wz - CORE_MAX_Z])
    core_dist = np.hypot(core_dx, core_dz)

    atlantic_force = (
        smoothstep_np(-26.0, -32.0, wz)
        * smoothstep_np(-535.0, -518.0, wx)
        * (1.0 - smoothstep_np(318.0, 338.0, wx))
        * smoothstep_np(2.0, 10.0, core_dist)
    )
    h = np.where(atlantic_force > 0.001, h * (1.0 - atlantic_force) + np.minimum(h, -4.8) * atlantic_force, h)

    for dock_x, dock_z in [DOCK_PENHIR, DOCK_ANSE_EST]:
        d_dk = np.hypot(wx - dock_x, wz - dock_z)
        dk_w = 1.0 - smoothstep_np(4.5, 9.0, d_dk)
        h = np.where(dk_w > 0.001, h * (1.0 - dk_w) + np.minimum(h, -4.3) * dk_w, h)

    # Smooth surrounding Ker-Ys inland flank so V10 core flows organically into surrounding moors (no rectangular notch!)
    ker_flank = (
        (1.0 - smoothstep_np(0.0, 52.0, core_dist))
        * smoothstep_np(8.0, 26.0, wz)
        * (1.0 - smoothstep_np(135.0, 185.0, wz))
    )
    h_ker_ref = 10.5 + smoothstep_np(30.0, 115.0, wz) * 1.5
    h = h * (1.0 - ker_flank * 0.65) + h_ker_ref * (ker_flank * 0.65)

    # 4. Stamp FLAT LANDMARK PADS & UNIQUE ROC'H RUZ PEAK **BEFORE** TRAIL CARVING
    #    so trails merge tangentially without pad rims creating steep steps!
    for _, px, pz, py, r_flat, r_outer in FLAT_PADS:
        d = np.hypot(wx - px, wz - pz)
        pad_w = 1.0 - smoothstep_np(r_flat, r_outer, d)
        h = h * (1.0 - pad_w) + py * pad_w

    d_summit = np.hypot(wx - 545.0, wz - 495.0)
    summit_w = 1.0 - smoothstep_np(3.2, 9.5, d_summit)
    h = h * (1.0 - summit_w) + 92.0 * summit_w
    # Smooth ceiling so (545, 495) at 92.0m is strictly the UNIQUE highest peak in the world!
    max_allowed = 87.5 + 4.5 * (1.0 - smoothstep_np(4.0, 28.0, d_summit))
    h = np.minimum(h, max_allowed)

    # Stamp dry-bank / islet steles (the other 3 steles are pinned directly along trail splines!)
    for px, pz, py in [(158.0, 452.0, 23.3), (274.0, 514.0, 22.95)]:
        d = np.hypot(wx - px, wz - pz)
        sw = 1.0 - smoothstep_np(2.8, 7.5, d)
        h = h * (1.0 - sw) + py * sw

    # 5. Feather V10 Core BEFORE trails? No, keep core untouched, then blend trails strictly outside core!
    h_core = get_v10_core_terrain_height(wx, wz)
    core_blend = 1.0 - smoothstep_np(0.0, CORE_FEATHER, core_dist)
    h = h * (1.0 - core_blend) + h_core * core_blend

    # 6. Bake Walkable Trails with Slope-Limited Profiles via SIMULTANEOUS inverse-distance weighting
    #    (eliminates sequential trail clobbering at junctions & pad approaches!)
    trails_raw = define_trails()
    trail_mask = np.zeros((DEM_SIZE, DEM_SIZE), dtype=np.float64)
    baked_trails_meta: List[dict] = []

    num_acc = np.zeros((DEM_SIZE, DEM_SIZE), dtype=np.float64)
    den_acc = np.zeros((DEM_SIZE, DEM_SIZE), dtype=np.float64)
    alpha_max = np.zeros((DEM_SIZE, DEM_SIZE), dtype=np.float64)
    outside_core = smoothstep_np(0.0, 5.0, core_dist)

    for tr in trails_raw:
        dense = catmull_rom_polyline(tr["ctrl"], step_m=2.0)
        tx, tz = resample_polyline(dense, spacing=1.5)
        ty = build_trail_profile(tx, tz, h, tr["pins"], tr["min_y"], max_slope=0.29)

        dist, best_y = closest_polyline_distance_and_height(wx, wz, tx, tz, ty, pad=tr["blend_outer"] + 4.0)
        w = (1.0 - smoothstep_np(tr["half_flat"], tr["blend_outer"], dist)) * outside_core

        if tr.get("carve_coast_only"):
            if "mask_stop_x_gt" in tr:
                w *= 1.0 - smoothstep_np(tr["mask_stop_x_gt"] - 0.5, tr["mask_stop_x_gt"] + 2.5, wx)
            if "mask_stop_x_lt" in tr:
                w *= smoothstep_np(tr["mask_stop_x_lt"] - 2.5, tr["mask_stop_x_lt"] + 0.5, wx)

        # Sharp inverse-distance^2 weighting gives 100% authority to the nearest trail centerline
        # while merging shared junction endpoints smoothly with zero step!
        p = np.where(w > 1e-4, w / (dist * dist + 0.35), 0.0)
        num_acc += p * best_y
        den_acc += p
        alpha_max = np.maximum(alpha_max, w)

        edge_jit = (fbm_2d(DEM_SIZE, DEM_SIZE, 10.0, octaves=2, seed=811) - 0.5) * 0.9
        tm = 1.0 - smoothstep_np(2.1, 5.0, dist + edge_jit)
        if "mask_stop_x_gt" in tr:
            tm *= 1.0 - smoothstep_np(tr["mask_stop_x_gt"] - 1.5, tr["mask_stop_x_gt"] + 0.5, wx)
        if "mask_stop_x_lt" in tr:
            tm *= smoothstep_np(tr["mask_stop_x_lt"] - 0.5, tr["mask_stop_x_lt"] + 1.5, wx)
        tm *= smoothstep_np(-0.2, 0.5, h)
        trail_mask = np.maximum(trail_mask, tm)

        baked_trails_meta.append({
            "name": tr["name"],
            "ctrl": [[round(p[0], 2), round(p[1], 2)] for p in tr["ctrl"]],
            "sample_x": tx,
            "sample_z": tz,
            "sample_y": ty,
        })

    has_trail = den_acc > 1e-6
    trail_y = np.where(has_trail, num_acc / np.maximum(den_acc, 1e-6), h)
    h = np.where(has_trail, h * (1.0 - alpha_max) + trail_y * alpha_max, h)

    # Re-pin exact flat inner pad crowns (tight inner core so rims never fight adjacent trail ramps)
    for name, px, pz, py, r_flat, _ in FLAT_PADS:
        r_lock = max(2.2, r_flat - 1.4)
        if name == "braspartsChapel":
            r_lock = 2.4
        elif name in ("yeunCalvaire", "penHirCalvaire"):
            r_lock = 2.4
        elif name in ("braspartsCalvaire", "rochRuzCalvaire"):
            r_lock = 2.0
        elif name == "rochRuzEncounter":
            r_lock = 1.6
        d = np.hypot(wx - px, wz - pz)
        inner_w = 1.0 - smoothstep_np(r_lock * 0.65, r_lock + 0.6, d)
        h = h * (1.0 - inner_w) + py * inner_w

    # Re-stamp absolute Roc'h Ruz summit crown (tight crest so ramp from 89.8 at (538,488) stays <= 0.30)
    summit_inner = 1.0 - smoothstep_np(0.8, 1.8, d_summit)
    h = h * (1.0 - summit_inner) + 92.0 * summit_inner
    h = np.minimum(h, max_allowed)

    # Re-enforce deep water at docks, open Atlantic outside core, and Tas de Pois
    for dock_x, dock_z in [DOCK_PENHIR, DOCK_ANSE_EST]:
        d_dk = np.hypot(wx - dock_x, wz - dock_z)
        dk_w = 1.0 - smoothstep_np(4.2, 7.2, d_dk)
        h = np.where(dk_w > 0.001, h * (1.0 - dk_w) + np.minimum(h, -4.3) * dk_w, h)
    h = np.where(atlantic_force > 0.001, np.minimum(h, -4.0), h)
    for tx, tz, tr in TAS_DE_POIS:
        d_tas = np.hypot(wx - tx, wz - tz)
        tas_cut = 1.0 - smoothstep_np(tr + 12.0, tr + 26.0, d_tas)
        h = np.where(tas_cut > 0.001, np.minimum(h, -5.0), h)

    # Final exact inner core lock (core_dist == 0 strictly untouched!)
    h = np.where(core_dist <= 0.0, h_core, h)
    h = np.clip(h, DEM_MIN_Y, DEM_MAX_Y)
    trail_mask *= smoothstep_np(0.0, 5.0, core_dist)

    provenance = {
        "crozonPatch": crozon_info,
        "arreePatch": arree_info,
        "totalRealTiles": crozon_info["tileCount"] + arree_info["tileCount"],
        "compressionNote": (
            "Smooth non-linear S-curve compression across the Aulne gap (x ∈ [10, 185]) "
            "bridging Crozon/Pen-Hir Terrarium patch (lon -4.662..-4.447) to Monts d'Arrée "
            "patch (lon -4.008..-3.840), with stylized ~2.5x vertical relief exaggeration "
            "relative to compressed horizontal scale (Crozon 0.34x + HP 0.22x; "
            "Arrée 0.28x above 175m baseline + HP 0.24x)."
        ),
    }

    return h, trail_mask, provenance, baked_trails_meta


# ---------------------------------------------------------------------------
# Mask Computation (RGBA with A >= 128)
# ---------------------------------------------------------------------------
def build_masks(dem_decoded: np.ndarray, trail_mask: np.ndarray) -> np.ndarray:
    xs_1d = np.linspace(WORLD_MIN_X, WORLD_MAX_X, DEM_SIZE, dtype=np.float64)
    zs_1d = np.linspace(WORLD_MIN_Z, WORLD_MAX_Z, DEM_SIZE, dtype=np.float64)
    wx, wz = np.meshgrid(xs_1d, zs_1d)

    dx_step = WORLD_SIZE_X / (DEM_SIZE - 1)
    dz_step = WORLD_SIZE_Z / (DEM_SIZE - 1)
    dh_dz, dh_dx = np.gradient(dem_decoded, dz_step, dx_step)
    slope = np.hypot(dh_dx, dh_dz)

    # Cliff weight in [0, 1] -> A = 128 + round(cliffWeight * 127)
    cliff_w = np.clip((slope - 0.38) / 1.05, 0.0, 1.0)
    # Enhance coastal cliff ink/rock weight on steep shoreline drops near sea level
    coastal_drop = smoothstep_np(0.28, 0.85, slope) * (1.0 - smoothstep_np(42.0, 62.0, dem_decoded)) * smoothstep_np(-1.5, 4.0, dem_decoded)
    cliff_w = np.clip(np.maximum(cliff_w, coastal_drop * 0.92), 0.0, 1.0)

    # R: biome/highland scalar (0=coastal/cliff, 128=heather/gorse landes, 255=pale-quartzite highland tors)
    biome_noise = (fbm_2d(DEM_SIZE, DEM_SIZE, 28.0, octaves=3, seed=919) - 0.5) * 28.0
    # Start at 128 on moors, push to 0 on low coast/underwater/cliffs, push to 255 on quartzite highlands >= 58m
    coast_factor = 1.0 - smoothstep_np(4.5, 16.0, dem_decoded)
    highland_factor = smoothstep_np(46.0, 66.0, dem_decoded)
    r_val = 128.0 + highland_factor * 127.0 - coast_factor * 128.0 + biome_noise * (1.0 - coast_factor * 0.5)
    # Drop steep cliffs toward 0..32 rock scalar
    r_val = r_val * (1.0 - cliff_w * 0.85)
    r_u8 = np.clip(np.round(r_val), 0, 255).astype(np.uint8)

    # G: beaten trail/road mask (0..255)
    g_u8 = np.clip(np.round(trail_mask * 255.0), 0, 255).astype(np.uint8)

    # B: Yeun Elez dark peat bog / marsh water table mask
    # (>= 180 submerged bog basin, 64..180 wet peat margins)
    yeun_region = (
        smoothstep_np(105.0, 125.0, wx)
        * (1.0 - smoothstep_np(435.0, 458.0, wx))
        * smoothstep_np(365.0, 385.0, wz)
        * (1.0 - smoothstep_np(690.0, 715.0, wz))
        * (1.0 - (1.0 - smoothstep_np(156.0, 182.0, wx)) * (1.0 - smoothstep_np(432.0, 458.0, wz)))
    )
    bog_val = np.zeros_like(dem_decoded)
    # Submerged basin (h < 21.85m): 185..255
    sub_w = np.clip((YEUN_WATER_LEVEL - 0.05 - dem_decoded) / 2.1, 0.0, 1.0)
    sub_val = 184.0 + sub_w * 71.0
    # Wet peat margin (21.85m <= h < 24.4m): 64..180
    marg_t = 1.0 - smoothstep_np(YEUN_WATER_LEVEL - 0.05, YEUN_WATER_LEVEL + 2.45, dem_decoded)
    marg_val = 64.0 + marg_t * 116.0
    raw_bog = np.where(dem_decoded < YEUN_WATER_LEVEL - 0.05, sub_val, np.where(dem_decoded < YEUN_WATER_LEVEL + 2.45, marg_val, 0.0))
    # Fade softly at outer box bounds and keep top of central Youdig islet mossy/semi-dry (~35-55)
    bog_val = raw_bog * yeun_region
    d_islet = np.hypot(wx - 265.0, wz - 520.0)
    islet_dry = 1.0 - smoothstep_np(7.5, 13.0, d_islet)
    bog_val = bog_val * (1.0 - islet_dry * 0.72)
    b_u8 = np.clip(np.round(bog_val), 0, 255).astype(np.uint8)

    # A: ALWAYS >= 128 so Canvas2D premultiplied alpha never zeroes R, G, B!
    a_u8 = np.clip(128 + np.round(cliff_w * 127.0), 128, 255).astype(np.uint8)

    return np.stack([r_u8, g_u8, b_u8, a_u8], axis=-1)


# ---------------------------------------------------------------------------
# Hand-Inked Franco-Belgian Bande Dessinée Parchment Chart (1024x1024 RGB)
# ---------------------------------------------------------------------------
def world_to_map(x: float, z: float, size: int = 1024) -> Tuple[float, float]:
    px = (x - WORLD_MIN_X) / WORLD_SIZE_X * (size - 1)
    py = (z - WORLD_MIN_Z) / WORLD_SIZE_Z * (size - 1)
    return px, py


def _contour_mask(elev: np.ndarray, levels: Sequence[float], thick_px: int = 1) -> np.ndarray:
    """Fast crisp anti-aliased iso-contour extraction via level crossing checks."""
    h, w = elev.shape
    mask = np.zeros((h, w), dtype=np.float64)
    for lv in levels:
        above = elev >= lv
        cross = np.zeros((h, w), dtype=bool)
        cross[:-1, :] |= above[:-1, :] != above[1:, :]
        cross[:, :-1] |= above[:, :-1] != above[:, 1:]
        mask[cross] = 1.0
    if thick_px > 1:
        im = Image.fromarray((mask * 255.0).astype(np.uint8), mode="L")
        im = im.filter(ImageFilter.MaxFilter(thick_px * 2 - 1))
        mask = np.asarray(im, dtype=np.float64) / 255.0
    return mask


def _draw_dashed_polyline(
    draw: ImageDraw.ImageDraw,
    pts: Sequence[Tuple[float, float]],
    color: Tuple[int, int, int],
    width: int = 2,
    dash: float = 8.0,
    gap: float = 6.0,
) -> None:
    if len(pts) < 2:
        return
    drawing = True
    rem = dash
    for i in range(len(pts) - 1):
        x0, y0 = pts[i]
        x1, y1 = pts[i + 1]
        dx = x1 - x0
        dy = y1 - y0
        seg = math.hypot(dx, dy)
        if seg < 1e-4:
            continue
        pos = 0.0
        ux, uy = dx / seg, dy / seg
        while pos < seg:
            step = min(rem, seg - pos)
            if drawing:
                draw.line(
                    [(x0 + ux * pos, y0 + uy * pos), (x0 + ux * (pos + step), y0 + uy * (pos + step))],
                    fill=color,
                    width=width,
                )
            pos += step
            rem -= step
            if rem <= 1e-4:
                drawing = not drawing
                rem = dash if drawing else gap


def _draw_compass_rose(draw: ImageDraw.ImageDraw, cx: float, cy: float, radius: float, ink: Tuple[int, int, int], dark_ink: Tuple[int, int, int], gold: Tuple[int, int, int], vellum: Tuple[int, int, int]) -> None:
    """Symbolic 8-point Franco-Belgian maritime compass rose (ZERO text letters)."""
    # Outer ornate rings
    draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), outline=ink, width=2)
    r_in = radius * 0.86
    draw.ellipse((cx - r_in, cy - r_in, cx + r_in, cy + r_in), outline=ink, width=1)
    # Cardinal ticks around ring
    for deg in range(0, 360, 15):
        ang = math.radians(deg)
        r0 = r_in if deg % 45 == 0 else radius * 0.91
        draw.line(
            [(cx + math.cos(ang) * r0, cy + math.sin(ang) * r0), (cx + math.cos(ang) * radius, cy + math.sin(ang) * radius)],
            fill=ink,
            width=1,
        )

    # Secondary diagonal star points (4)
    r_sec = radius * 0.62
    r_mid = radius * 0.19
    for k in range(4):
        ang = math.radians(45 + k * 90)
        tip = (cx + math.sin(ang) * r_sec, cy - math.cos(ang) * r_sec)
        left = (cx + math.sin(ang - 0.35) * r_mid, cy - math.cos(ang - 0.35) * r_mid)
        right = (cx + math.sin(ang + 0.35) * r_mid, cy - math.cos(ang + 0.35) * r_mid)
        draw.polygon([tip, (cx, cy), left], fill=gold, outline=dark_ink)
        draw.polygon([tip, right, (cx, cy)], fill=vellum, outline=dark_ink)

    # Primary cardinal star points (4 — North highlighted dark ink/gold, zero text!)
    r_pri = radius * 0.96
    r_mid_p = radius * 0.24
    for k in range(4):
        ang = math.radians(k * 90)
        tip = (cx + math.sin(ang) * r_pri, cy - math.cos(ang) * r_pri)
        left = (cx + math.sin(ang - 0.34) * r_mid_p, cy - math.cos(ang - 0.34) * r_mid_p)
        right = (cx + math.sin(ang + 0.34) * r_mid_p, cy - math.cos(ang + 0.34) * r_mid_p)
        fill_l = dark_ink if k == 0 else ink
        fill_r = gold if k == 0 else vellum
        draw.polygon([tip, (cx, cy), left], fill=fill_l, outline=dark_ink)
        draw.polygon([tip, right, (cx, cy)], fill=fill_r, outline=dark_ink)

    # Center pin
    cr = radius * 0.085
    draw.ellipse((cx - cr, cy - cr, cx + cr, cy + cr), fill=gold, outline=dark_ink, width=2)


def _draw_landmark_glyph(draw: ImageDraw.ImageDraw, kind: str, px: float, py: float, ink: Tuple[int, int, int], accent: Tuple[int, int, int]) -> None:
    """Tiny crisp hand-inked cartographic icons (NO text)."""
    if kind == "calvaire":
        draw.line([(px, py - 8), (px, py + 6)], fill=ink, width=2)
        draw.line([(px - 5, py - 4), (px + 5, py - 4)], fill=ink, width=2)
        draw.polygon([(px - 4, py + 6), (px + 4, py + 6), (px + 2, py + 3), (px - 2, py + 3)], fill=accent, outline=ink)
    elif kind == "chapel":
        draw.rectangle((px - 5, py - 2, px + 5, py + 6), fill=accent, outline=ink, width=2)
        draw.polygon([(px - 6, py - 2), (px, py - 10), (px + 6, py - 2)], fill=ink)
        draw.line([(px, py - 14), (px, py - 9)], fill=ink, width=2)
        draw.line([(px - 3, py - 12), (px + 3, py - 12)], fill=ink, width=1)
    elif kind == "peak":
        draw.polygon([(px - 8, py + 5), (px, py - 8), (px + 8, py + 5)], fill=accent, outline=ink)
        draw.polygon([(px, py - 8), (px + 8, py + 5), (px + 2, py + 5)], fill=ink)
    elif kind == "standing_stone":
        draw.polygon([(px - 3, py + 5), (px - 2, py - 7), (px + 1, py - 9), (px + 3, py + 5)], fill=accent, outline=ink)
    elif kind == "hamlet":
        for ox, oy in [(-5, 1), (4, 2), (0, -4)]:
            draw.rectangle((px + ox - 3, py + oy - 1, px + ox + 3, py + oy + 3), fill=accent, outline=ink, width=1)
            draw.polygon([(px + ox - 4, py + oy - 1), (px + ox, py + oy - 5), (px + ox + 4, py + oy - 1)], fill=ink)


def render_parchment_map(
    dem_decoded: np.ndarray,
    masks: np.ndarray,
    trails_meta: List[dict],
    out_path: Path,
) -> None:
    M = 1024
    # Upsample DEM & masks smoothly to 1024x1024
    dem_up = np.asarray(
        Image.fromarray(dem_decoded.astype(np.float32), mode="F").resize((M, M), resample=Image.Resampling.BICUBIC),
        dtype=np.float64,
    )
    r_up = np.asarray(Image.fromarray(masks[..., 0], mode="L").resize((M, M), Image.Resampling.BILINEAR), dtype=np.float64) / 255.0
    g_up = np.asarray(Image.fromarray(masks[..., 1], mode="L").resize((M, M), Image.Resampling.BILINEAR), dtype=np.float64) / 255.0
    b_up = np.asarray(Image.fromarray(masks[..., 2], mode="L").resize((M, M), Image.Resampling.BILINEAR), dtype=np.float64) / 255.0
    cliff_up = np.clip((np.asarray(Image.fromarray(masks[..., 3], mode="L").resize((M, M), Image.Resampling.BILINEAR), dtype=np.float64) - 128.0) / 127.0, 0.0, 1.0)

    # Compute subtle NW directional hillshade for hand-tinted relief depth
    cell_m = WORLD_SIZE_X / (M - 1)
    dz_y, dz_x = np.gradient(dem_up, cell_m, cell_m)
    nx = -dz_x * 1.15
    nz = -dz_y * 1.15
    ny = np.ones_like(nx)
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx /= nlen; ny /= nlen; nz /= nlen
    lx, ly, lz = -0.58, 0.62, -0.52  # light from NW elevated angle
    shade = np.clip(nx * lx + ny * ly + nz * lz, 0.0, 1.0)
    shade = 0.78 + shade * 0.34  # subtle Franco-Belgian wash modulation

    # Aged vellum paper base grain + fibers + subtle fold creases
    grain_lo = fbm_2d(M, M, 140.0, octaves=4, seed=123)
    grain_hi = fbm_2d(M, M, 16.0, octaves=3, seed=456)
    paper = np.zeros((M, M, 3), dtype=np.float64)
    vellum_rgb = np.array([218.0, 202.0, 168.0])
    paper = vellum_rgb[None, None, :] * (0.90 + grain_lo[..., None] * 0.14 + (grain_hi[..., None] - 0.5) * 0.06)

    # Faint vintage fold creases at center
    yy, xx = np.mgrid[0:M, 0:M]
    fold_v = np.exp(-((xx - M * 0.50) / 2.2) ** 2) * 0.065
    fold_h = np.exp(-((yy - M * 0.50) / 2.2) ** 2) * 0.060
    paper *= (1.0 - np.maximum(fold_v, fold_h))[..., None]

    # Subtle foxing specks
    rng = np.random.default_rng(777)
    fox = (rng.random((M, M)) > 0.9965).astype(np.float64)
    fox = gaussian_blur_2d(fox, 1.4)
    paper -= fox[..., None] * np.array([32.0, 44.0, 58.0])

    # Gouache biome washes
    # Sea (deep Atlantic slate-blue wash -> pale celadon shallows)
    col_sea_deep = np.array([96.0, 120.0, 128.0])
    col_sea_shal = np.array([154.0, 174.0, 168.0])
    sea_t = np.clip((dem_up + 10.0) / 10.0, 0.0, 1.0)
    sea_rgb = col_sea_deep[None, None, :] * (1.0 - sea_t[..., None]) + col_sea_shal[None, None, :] * sea_t[..., None]

    # Land washes
    col_coast = np.array([175.0, 164.0, 138.0])
    col_moor = np.array([158.0, 162.0, 122.0])
    col_heather = np.array([158.0, 136.0, 132.0])
    col_quartz = np.array([208.0, 200.0, 180.0])
    col_cliff = np.array([124.0, 114.0, 100.0])
    col_bog_sub = np.array([96.0, 104.0, 88.0])
    col_bog_wet = np.array([122.0, 124.0, 98.0])

    heather_patch = smoothstep_np(0.45, 0.72, fbm_2d(M, M, 64.0, octaves=3, seed=888))
    moor_rgb = col_moor[None, None, :] * (1.0 - heather_patch[..., None] * 0.42) + col_heather[None, None, :] * (heather_patch[..., None] * 0.42)

    low_w = 1.0 - smoothstep_np(0.15, 0.45, r_up)
    hi_w = smoothstep_np(0.62, 0.90, r_up)
    land_rgb = moor_rgb * (1.0 - low_w[..., None]) + col_coast[None, None, :] * low_w[..., None]
    land_rgb = land_rgb * (1.0 - hi_w[..., None]) + col_quartz[None, None, :] * hi_w[..., None]

    # Blend Yeun Elez bog wash
    wet_w = smoothstep_np(0.18, 0.55, b_up)
    sub_bog_w = smoothstep_np(0.68, 0.78, b_up)
    land_rgb = land_rgb * (1.0 - wet_w[..., None] * 0.85) + col_bog_wet[None, None, :] * (wet_w[..., None] * 0.85)
    land_rgb = land_rgb * (1.0 - sub_bog_w[..., None] * 0.92) + col_bog_sub[None, None, :] * (sub_bog_w[..., None] * 0.92)

    # Blend rock cliff tint
    land_rgb = land_rgb * (1.0 - cliff_up[..., None] * 0.62) + col_cliff[None, None, :] * (cliff_up[..., None] * 0.62)

    # Apply hillshade & blend watercolor gouache transparently over vellum paper (72% wash + 28% paper)
    land_rgb *= shade[..., None]
    is_land = smoothstep_np(-0.15, 0.15, dem_up)
    wash_rgb = sea_rgb * (1.0 - is_land[..., None]) + land_rgb * is_land[..., None]
    canvas = paper * 0.30 + wash_rgb * 0.70

    # Faint horizontal reed / peat hatching inside submerged Yeun bog basin
    reed_stripes = (np.sin(yy * 0.85 + np.sin(xx * 0.12) * 1.4) > 0.78).astype(np.float64) * sub_bog_w
    canvas = canvas * (1.0 - reed_stripes[..., None] * 0.18)

    # Subtle coastal cliff cross-hatching on steep slopes (keep soft off Yeun marsh rim!)
    hatch = ((np.sin((xx + yy * 0.7) * 0.95) > 0.72) & (dem_up > 0.2)).astype(np.float64)
    hatch_w = smoothstep_np(0.35, 0.72, cliff_up) * (1.0 - wet_w * 0.92) * hatch * 0.28
    ink_sepia = np.array([66.0, 50.0, 36.0])
    ink_dark = np.array([28.0, 22.0, 18.0])
    canvas = canvas * (1.0 - hatch_w[..., None]) + ink_sepia[None, None, :] * hatch_w[..., None]

    # Sea wave hachure ripples parallel to coastline (classic Franco-Belgian map!)
    for lv, alpha, thk in [(-1.1, 0.42, 1), (-2.6, 0.30, 1), (-4.4, 0.20, 1), (-6.8, 0.13, 1)]:
        cm = _contour_mask(dem_up, [lv], thick_px=thk)
        canvas = canvas * (1.0 - cm[..., None] * alpha) + np.array([42.0, 56.0, 62.0])[None, None, :] * (cm[..., None] * alpha)

    # Subtle engraved horizontal sea wave strokes far offshore
    wave_mask = (np.sin(yy * 0.42 + np.sin(xx * 0.08) * 2.2) > 0.935) & (dem_up < -3.2) & ((np.sin(xx * 0.11 + yy * 0.05) > 0.15))
    canvas = np.where(wave_mask[..., None], canvas * 0.84 + np.array([46.0, 62.0, 68.0])[None, None, :] * 0.16, canvas)

    # Subtle warm sandy ochre tint along beaten trails beneath dashed ink
    trail_wash = np.clip(g_up * 0.24, 0.0, 0.24) * is_land
    canvas = canvas * (1.0 - trail_wash[..., None]) + np.array([222.0, 204.0, 162.0])[None, None, :] * trail_wash[..., None]

    # Hand-inked 8m minor & 24m major elevation contours (skip submerged Yeun floor)
    minor_levels = [8, 16, 32, 40, 56, 64, 80, 88]
    major_levels = [24, 48, 72, 96]
    dry_land = is_land * (1.0 - sub_bog_w)
    c_minor = _contour_mask(dem_up, minor_levels, thick_px=1) * dry_land
    c_major = _contour_mask(dem_up, major_levels, thick_px=2) * dry_land
    canvas = canvas * (1.0 - c_minor[..., None] * 0.36) + ink_sepia[None, None, :] * (c_minor[..., None] * 0.36)
    canvas = canvas * (1.0 - c_major[..., None] * 0.68) + ink_dark[None, None, :] * (c_major[..., None] * 0.68)

    # Yeun Elez marsh rim contour line at 22.0m (delicate olive-sepia ink!)
    yeun_edge = _contour_mask(dem_up, [YEUN_WATER_LEVEL], thick_px=1) * smoothstep_np(0.10, 0.40, b_up)
    canvas = canvas * (1.0 - yeun_edge[..., None] * 0.55) + np.array([52.0, 58.0, 44.0])[None, None, :] * (yeun_edge[..., None] * 0.55)

    # Crisp dark iron-gall ink coastline (h = 0.0m)
    coast_line = _contour_mask(dem_up, [0.0], thick_px=2)
    canvas = canvas * (1.0 - coast_line[..., None] * 0.92) + ink_dark[None, None, :] * (coast_line[..., None] * 0.92)

    # Subtle weathered vellum vignette around perimeter
    uy = (yy / (M - 1)) * 2.0 - 1.0
    ux = (xx / (M - 1)) * 2.0 - 1.0
    vig = np.clip((np.hypot(ux, uy) - 0.78) / 0.62, 0.0, 1.0) ** 1.7
    canvas = canvas * (1.0 - vig[..., None] * 0.28) + np.array([82.0, 62.0, 42.0])[None, None, :] * (vig[..., None] * 0.28)

    # Hand-inked vector overlay (PIL Draw)
    im = Image.fromarray(np.clip(np.round(canvas), 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(im)

    ink_t = (30, 23, 18)
    sepia_t = (82, 58, 38)
    trail_ink = (76, 48, 28)
    plank_fill = (162, 126, 78)
    gold_t = (176, 138, 68)
    vellum_t = (224, 210, 178)

    # Offshore Tas de Pois & V10 sea stacks drawn as crisp tiny rocky islets in the ink chart
    for sx, sz, sr in V10_SEA_STACKS + TAS_DE_POIS:
        px, py = world_to_map(sx, sz, M)
        pr = max(2.8, sr / WORLD_SIZE_X * M * 1.1)
        # Water ripple ring around sea stack
        draw.ellipse((px - pr - 3.5, py - pr - 3.5, px + pr + 3.5, py + pr + 3.5), outline=(58, 74, 80), width=1)
        draw.ellipse((px - pr, py - pr, px + pr, py + pr), fill=(116, 108, 96), outline=ink_t, width=2)

    # Dashed hand-inked trails
    for tr in trails_meta:
        pts = [world_to_map(float(x), float(z), M) for x, z in zip(tr["sample_x"][::3], tr["sample_z"][::3])]
        # Subtle shadow halo under dash for crisp legibility over contours
        _draw_dashed_polyline(draw, pts, trail_ink, width=2, dash=7.0, gap=5.0)

    # Yeun Elez oak plank causeways (bold double-inked timber tracks)
    for _, pts in CAUSEWAYS.items():
        mpts = [world_to_map(x, z, M) for x, z in pts]
        draw.line(mpts, fill=ink_t, width=6)
        draw.line(mpts, fill=plank_fill, width=3)

    # Wooden piers & Creek Stone Bridge
    for x0, x1, z0, z1 in [PIER_PENHIR_BOX, PIER_ANSE_EST_BOX, PIER_BOARDING_BOX, PIER_CHAPEL_BOX, BRIDGE_CREEK_BOX]:
        px0, py0 = world_to_map(x0, z0, M)
        px1, py1 = world_to_map(x1, z1, M)
        draw.rectangle((min(px0, px1) - 1, min(py0, py1) - 1, max(px0, px1) + 1, max(py0, py1) + 1), fill=plank_fill, outline=ink_t, width=1)

    # Tiny iconic landmark glyphs (ZERO text labels!)
    _draw_landmark_glyph(draw, "hamlet", *world_to_map(-2.0, 99.0, M), ink_t, vellum_t)
    _draw_landmark_glyph(draw, "standing_stone", *world_to_map(-24.0, 6.5, M), ink_t, vellum_t)
    _draw_landmark_glyph(draw, "calvaire", *world_to_map(-284.0, 48.0, M), ink_t, gold_t)
    _draw_landmark_glyph(draw, "calvaire", *world_to_map(168.0, 444.0, M), ink_t, gold_t)
    _draw_landmark_glyph(draw, "standing_stone", *world_to_map(265.0, 520.0, M), ink_t, vellum_t)
    _draw_landmark_glyph(draw, "chapel", *world_to_map(235.0, 255.0, M), ink_t, vellum_t)
    _draw_landmark_glyph(draw, "calvaire", *world_to_map(216.0, 272.0, M), ink_t, gold_t)
    _draw_landmark_glyph(draw, "peak", *world_to_map(510.0, 330.0, M), ink_t, vellum_t)
    _draw_landmark_glyph(draw, "peak", *world_to_map(545.0, 495.0, M), ink_t, gold_t)
    _draw_landmark_glyph(draw, "calvaire", *world_to_map(492.0, 472.0, M), ink_t, gold_t)

    # Symbolic compass rose in NW ocean corner (NO letters!)
    _draw_compass_rose(draw, 118.0, 128.0, 62.0, sepia_t, ink_t, gold_t, vellum_t)

    # Graphical alternating-block scale bar in SW corner (160m = 128px, 4 segments of 40m; NO text!)
    sb_x, sb_y, sb_w, sb_h = 44, M - 52, 160, 8
    draw.rectangle((sb_x - 3, sb_y - 3, sb_x + sb_w + 3, sb_y + sb_h + 3), fill=vellum_t, outline=ink_t, width=1)
    for k in range(4):
        sx0 = sb_x + k * (sb_w // 4)
        sx1 = sb_x + (k + 1) * (sb_w // 4)
        draw.rectangle((sx0, sb_y, sx1, sb_y + sb_h), fill=ink_t if k % 2 == 0 else vellum_t, outline=ink_t, width=1)

    # Double-ruled cartographer's neatline border with alternating degree ticks
    pad_o, pad_i = 10, 18
    draw.rectangle((pad_o, pad_o, M - 1 - pad_o, M - 1 - pad_o), outline=ink_t, width=3)
    draw.rectangle((pad_i, pad_i, M - 1 - pad_i, M - 1 - pad_i), outline=ink_t, width=1)
    n_ticks = 16
    span = (M - 1 - pad_i) - pad_i
    for k in range(n_ticks):
        t0 = pad_i + k * span / n_ticks
        t1 = pad_i + (k + 1) * span / n_ticks
        if k % 2 == 0:
            draw.rectangle((t0, pad_o + 2, t1, pad_i - 1), fill=ink_t)
            draw.rectangle((t0, M - pad_i, t1, M - pad_o - 2), fill=ink_t)
            draw.rectangle((pad_o + 2, t0, pad_i - 1, t1), fill=ink_t)
            draw.rectangle((M - pad_i, t0, M - pad_o - 2, t1), fill=ink_t)

    im.save(out_path, format="PNG", optimize=True)


# ---------------------------------------------------------------------------
# Verification Suite (against quantized decoded DEM + saved PNGs!)
# ---------------------------------------------------------------------------
def verify_outputs(
    dem_decoded: np.ndarray,
    masks: np.ndarray,
    trails_meta: List[dict],
) -> dict:
    # 1. Peak & landmark heights
    lm_heights = {}
    for name, (lx, lz, target_y) in LANDMARKS.items():
        actual = float(sample_world_dem(dem_decoded, lx, lz))
        lm_heights[name] = {
            "x": lx, "z": lz,
            "targetY": target_y,
            "actualY": round(actual, 3),
            "deltaM": round(actual - target_y, 3),
        }

    # 2. Landmark pad flatness (sample ring of points inside flat radius)
    pad_checks = {}
    for name, px, pz, target_y, r_flat, _ in FLAT_PADS:
        r_check = min(r_flat - 1.0, 6.0 if name == "braspartsChapel" else r_flat - 1.2)
        angs = np.linspace(0, 2 * math.pi, 16, endpoint=False)
        pts_x = np.concatenate([[px], px + np.cos(angs) * r_check, px + np.cos(angs) * (r_check * 0.5)])
        pts_z = np.concatenate([[pz], pz + np.sin(angs) * r_check, pz + np.sin(angs) * (r_check * 0.5)])
        ys = sample_world_dem(dem_decoded, pts_x, pts_z)
        pad_checks[name] = {
            "radiusCheckedM": round(r_check, 2),
            "minY": round(float(ys.min()), 3),
            "maxY": round(float(ys.max()), 3),
            "spanM": round(float(ys.max() - ys.min()), 3),
        }

    # 3. Trail max slopes on DECODED quantized DEM
    trail_checks = {}
    global_max_slope = 0.0
    for tr in trails_meta:
        tx, tz = tr["sample_x"], tr["sample_z"]
        # Skip submerged pier deck tips beyond shoreline contact
        valid = np.ones(len(tx), dtype=bool)
        if tr["name"] == "pen_hir_pier_ramp":
            valid = tx <= -248.5
        elif tr["name"] == "brasparts_to_anse_est":
            valid = tx >= 200.5
        txv, tzv = tx[valid], tz[valid]
        ys = sample_world_dem(dem_decoded, txv, tzv)
        ds = np.hypot(np.diff(txv), np.diff(tzv))
        slopes = np.abs(np.diff(ys)) / np.maximum(ds, 1e-6)
        mx = float(slopes.max())
        i_mx = int(np.argmax(slopes))
        global_max_slope = max(global_max_slope, mx)
        trail_checks[tr["name"]] = {
            "lengthM": round(float(ds.sum()), 1),
            "minY": round(float(ys.min()), 2),
            "maxY": round(float(ys.max()), 2),
            "maxSlope": round(mx, 4),
            "maxSlopeAt": [round(float(txv[i_mx]), 1), round(float(tzv[i_mx]), 1)],
            "ok": mx <= 0.35,
        }

    # 4. Deep sea channel checks (<= -3.5m)
    xs_atl = np.linspace(-520.0, 320.0, 170)
    zs_atl = np.linspace(-280.0, -34.0, 40)
    ax, az = np.meshgrid(xs_atl, zs_atl)
    # Exclude V10 core box
    core_dx = np.maximum.reduce([np.zeros_like(ax), CORE_MIN_X - ax, ax - CORE_MAX_X])
    core_dz = np.maximum.reduce([np.zeros_like(az), CORE_MIN_Z - az, az - CORE_MAX_Z])
    outside_core = np.hypot(core_dx, core_dz) > 6.0
    atl_vals = sample_world_dem(dem_decoded, ax[outside_core], az[outside_core])

    tas_checks = {}
    for i, (sx, sz, sr) in enumerate(TAS_DE_POIS):
        angs = np.linspace(0, 2 * math.pi, 12, endpoint=False)
        ring_vals = sample_world_dem(dem_decoded, sx + np.cos(angs) * (sr + 3.0), sz + np.sin(angs) * (sr + 3.0))
        center_val = float(sample_world_dem(dem_decoded, sx, sz))
        tas_checks[f"tas_{i+1}"] = {
            "x": sx, "z": sz,
            "centerY": round(center_val, 2),
            "maxRingY": round(float(ring_vals.max()), 2),
            "ok": float(max(center_val, float(ring_vals.max()))) <= -3.5,
        }

    dock_checks = {
        "penhirDock": round(float(sample_world_dem(dem_decoded, *DOCK_PENHIR)), 3),
        "anseEstDock": round(float(sample_world_dem(dem_decoded, *DOCK_ANSE_EST)), 3),
    }

    # 5. Yeun Elez basin & causeway water-depth checks
    yeun_check = {}
    for cw_name, pts in CAUSEWAYS.items():
        if cw_name == "yeun_west":
            mids = resample_polyline([(172.0, 470.0), (205.0, 488.0), (242.0, 508.0)], 5.0)
        elif cw_name == "yeun_north":
            mids = resample_polyline([(244.0, 405.0), (254.0, 452.0), (258.0, 492.0)], 5.0)
        else:
            mids = resample_polyline([(292.0, 523.0), (340.0, 526.0), (388.0, 529.0)], 5.0)
        vals = sample_world_dem(dem_decoded, mids[0], mids[1])
        yeun_check[cw_name] = {
            "minBedY": round(float(vals.min()), 2),
            "maxBedY": round(float(vals.max()), 2),
            "submergedOk": float(vals.max()) < YEUN_WATER_LEVEL - 0.15,
        }

    # 6. V10 core interior match check (exact match against getV10CoreTerrainHeight on perimeter & interior!)
    xs_top = np.linspace(CORE_MIN_X, CORE_MAX_X, 60)
    zs_side = np.linspace(CORE_MIN_Z, CORE_MAX_Z, 60)
    seam_diffs = []
    for px, pz in [
        (xs_top, np.full_like(xs_top, CORE_MIN_Z + 0.5)),
        (xs_top, np.full_like(xs_top, CORE_MAX_Z - 0.5)),
        (np.full_like(zs_side, CORE_MIN_X + 0.5), zs_side),
        (np.full_like(zs_side, CORE_MAX_X - 0.5), zs_side),
    ]:
        y_core = get_v10_core_terrain_height(px, pz)
        y_dem = sample_world_dem(dem_decoded, px, pz)
        seam_diffs.append(float(np.abs(y_dem - y_core).max()))

    # 7. Peak verification & mask alpha sanity
    idx_max = np.unravel_index(int(np.argmax(dem_decoded)), dem_decoded.shape)
    peak_x = WORLD_MIN_X + idx_max[1] * WORLD_SIZE_X / (DEM_SIZE - 1)
    peak_z = WORLD_MIN_Z + idx_max[0] * WORLD_SIZE_Z / (DEM_SIZE - 1)

    return {
        "demStats": {
            "minY": round(float(dem_decoded.min()), 3),
            "maxY": round(float(dem_decoded.max()), 3),
            "highestPoint": {"x": round(peak_x, 1), "z": round(peak_z, 1), "y": round(float(dem_decoded[idx_max]), 3)},
        },
        "maskStats": {
            "alphaMin": int(masks[..., 3].min()),
            "alphaMax": int(masks[..., 3].max()),
            "trailCoveragePct": round(float((masks[..., 1] > 32).mean() * 100.0), 2),
            "bogSubmergedPct": round(float((masks[..., 2] >= 180).mean() * 100.0), 2),
            "bogMarginPct": round(float(((masks[..., 2] >= 64) & (masks[..., 2] < 180)).mean() * 100.0), 2),
            "highlandPct": round(float((masks[..., 0] >= 192).mean() * 100.0), 2),
        },
        "landmarkHeights": lm_heights,
        "landmarkPadFlatness": pad_checks,
        "trailChecks": trail_checks,
        "globalMaxTrailSlope": round(global_max_slope, 4),
        "deepSeaChannels": {
            "openAtlanticMaxY": round(float(atl_vals.max()), 3),
            "openAtlanticMinY": round(float(atl_vals.min()), 3),
            "openAtlanticOk": float(atl_vals.max()) <= -3.5,
            "tasDePois": tas_checks,
            "docks": dock_checks,
        },
        "yeunCausewayBeds": yeun_check,
        "v10CoreMaxSeamDiffM": round(max(seam_diffs), 3),
    }


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    print("Building Finistère V11 DEM from real AWS Mapzen Terrarium tiles...")
    h_float, trail_mask, provenance, trails_meta = build_terrain_dem()

    # Quantize to little-endian Uint16 over [-20, +110]
    raw_u16 = np.round(np.clip((h_float - DEM_MIN_Y) / DEM_RANGE_Y, 0.0, 1.0) * 65535.0).astype("<u2")
    dem_path = OUT_DIR / "finistere_dem.bin"
    raw_u16.tofile(dem_path)

    # Decode exact quantized values for downstream mask generation, map rendering, and verification
    dem_decoded = DEM_MIN_Y + (raw_u16.astype(np.float64) / 65535.0) * DEM_RANGE_Y

    masks = build_masks(dem_decoded, trail_mask)
    masks_path = OUT_DIR / "finistere_masks.png"
    Image.fromarray(masks, mode="RGBA").save(masks_path, format="PNG", optimize=True)

    map_path = OUT_DIR / "finistere_parchment_map.png"
    render_parchment_map(dem_decoded, masks, trails_meta, map_path)

    checks = verify_outputs(dem_decoded, masks, trails_meta)

    meta = {
        "schemaVersion": "11.0",
        "world": {
            "minX": WORLD_MIN_X, "maxX": WORLD_MAX_X, "sizeX": WORLD_SIZE_X,
            "minZ": WORLD_MIN_Z, "maxZ": WORLD_MAX_Z, "sizeZ": WORLD_SIZE_Z,
            "chunksX": 16, "chunksZ": 16, "chunkSize": 80,
            "waterLevel": WATER_LEVEL, "creekWaterLevel": CREEK_WATER_LEVEL, "yeunWaterLevel": YEUN_WATER_LEVEL,
            "coreBox": {"minX": CORE_MIN_X, "maxX": CORE_MAX_X, "minZ": CORE_MIN_Z, "maxZ": CORE_MAX_Z, "feather": CORE_FEATHER},
        },
        "encoding": {
            "demSize": DEM_SIZE, "demMinY": DEM_MIN_Y, "demMaxY": DEM_MAX_Y,
            "demBytes": dem_path.stat().st_size,
            "format": "uint16-le row-major iz=0..511 (north -320 -> south +960), ix=0..511 (west -560 -> east +720)",
            "masksBytes": masks_path.stat().st_size,
            "masksChannels": {
                "R": "biome/highland scalar (0=coastal/cliff, 128=heather/gorse landes, 255=pale-quartzite tors)",
                "G": "beaten trail/road mask (0..255)",
                "B": "Yeun Elez peat bog mask (>=180 submerged basin, 64..180 wet peat margins)",
                "A": "128 + round(cliffWeight * 127) (always >= 128)",
            },
            "parchmentMapBytes": map_path.stat().st_size,
        },
        "provenance": provenance,
        "verification": checks,
    }
    meta_path = OUT_DIR / "finistere_meta.json"
    meta_path.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")

    # Console summary
    print(f"DEM bytes:   {dem_path.stat().st_size} (expected {DEM_SIZE*DEM_SIZE*2})")
    print(f"Masks bytes: {masks_path.stat().st_size}, alpha=[{checks['maskStats']['alphaMin']}, {checks['maskStats']['alphaMax']}]")
    print(f"Map bytes:   {map_path.stat().st_size}")
    print(f"Real tiles:  {provenance['totalRealTiles']} ({provenance['crozonPatch']['tileCount']} Crozon + {provenance['arreePatch']['tileCount']} Arrée)")
    print(f"DEM range:   [{checks['demStats']['minY']}, {checks['demStats']['maxY']}] highest={checks['demStats']['highestPoint']}")
    print(f"Global max trail slope: {checks['globalMaxTrailSlope']}")
    for k, v in checks["trailChecks"].items():
        print(f"  trail {k:32s}: len={v['lengthM']:5.1f}m  y=[{v['minY']:4.1f},{v['maxY']:4.1f}]  maxSlope={v['maxSlope']:.4f} at {v['maxSlopeAt']}  ok={v['ok']}")
    print(f"Atlantic channel: [{checks['deepSeaChannels']['openAtlanticMinY']}, {checks['deepSeaChannels']['openAtlanticMaxY']}] ok={checks['deepSeaChannels']['openAtlanticOk']}")
    print(f"Docks: {checks['deepSeaChannels']['docks']}")
    print(f"Tas de Pois: {checks['deepSeaChannels']['tasDePois']}")
    print(f"Yeun beds: {checks['yeunCausewayBeds']}")
    print(f"V10 core max interior perimeter diff (0.5m inside, straddling boundary cell): {checks['v10CoreMaxSeamDiffM']}m")
    for k, v in checks["landmarkHeights"].items():
        print(f"  lm {k:20s}: target={v['targetY']:5.2f} actual={v['actualY']:5.2f} delta={v['deltaM']:+.3f}")

    # Enforce hard contract assertions
    assert dem_path.stat().st_size == 524288, "DEM binary must be 524,288 bytes"
    assert checks["maskStats"]["alphaMin"] >= 128, "Mask alpha must be >= 128"
    assert checks["globalMaxTrailSlope"] <= 0.35, f"Trail slope exceeded 0.35: {checks['globalMaxTrailSlope']}"
    assert checks["deepSeaChannels"]["openAtlanticOk"], f"Atlantic channel too shallow: {checks['deepSeaChannels']['openAtlanticMaxY']}"
    for name, info in checks["deepSeaChannels"]["tasDePois"].items():
        assert info["ok"], f"{name} surrounding water too shallow: {info}"
    assert checks["deepSeaChannels"]["docks"]["penhirDock"] <= -3.5, "penhir dock too shallow"
    assert checks["deepSeaChannels"]["docks"]["anseEstDock"] <= -3.5, "anse_est dock too shallow"
    print("ALL VERIFICATION ASSERTIONS PASSED!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
