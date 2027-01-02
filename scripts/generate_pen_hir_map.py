#!/usr/bin/env python3
"""
Generate the living-world HD-2D Tiled map public/maps/pen_hir.tmj (80x80 tiles x 2m = 160x160m).

Layers (exact 6, matching crozon_rade.tmj & Tiled 1.10):
  1. ground     (tilelayer)    - GIDs 1..32 matching biomes/crozon_coast/tiles_meta.json
  2. elevation  (tilelayer)    - integer values 0..4 (0=sea, 1=shore/pier, 2=landing/ridge, 3=slope, 4=summit)
  3. decals     (tilelayer)    - 0=empty, subtle overlays/variants
  4. props      (objectgroup)  - oblique BD props (18 base + 36 extended = 54 allowed propIds)
  5. lights_fx  (objectgroup)  - lantern, hearth, rune, whirlpool, fog_bank, reef
  6. gameplay   (objectgroup)  - world coordinates where 1 px == 1 world meter (tilewidth=2)

Reproducible fixed seed with strict programmatic assertions:
  - Every ground GID in 1..32, decal GID in 0..32
  - Every propId in exact 18+36 allowed set
  - Solid-prop-aware BFS walkability (|de| <= 1, elev >= 1) matching runtime SOLID_PROP_RADII
  - Zero gameplay anchors inside solid prop colliders
  - Zero land anchors sitting below an adjacent higher cliff skirt (except flush stair tiles)
  - Every water anchor sits on elev == 0 with navigable clearance to piers
"""

from __future__ import annotations

import json
import math
import random
from collections import deque
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
ENTITIES_PATH = REPO_ROOT / "data" / "world" / "pen_hir.entities.json"
OUT_PATH = REPO_ROOT / "public" / "maps" / "pen_hir.tmj"

W = 80
H = 80
TILE_PX = 2  # 1 world meter == 1 Tiled pixel -> world x,z in [0, 160]

# Tile GIDs (1-based Tiled convention matching tiles_meta.json, 8x8 atlas)
GID_OCEAN = 1
GID_WET_SAND = 2
GID_CLIFF = 3
GID_COBBLE = 4
GID_HEATHER = 5
GID_PEAT = 6
GID_PIER = 7
GID_RUBBLE = 8

GID_OCEAN_FOAM = 9
GID_SAND_SHELLS = 10
GID_HEATHER_BLOOM = 11
GID_COBBLE_MOSS = 12
GID_CLIFF_LICHEN = 13
GID_PEAT_PUDDLE = 14
GID_PIER_ROPE = 15
GID_RUBBLE_RUNE = 16

GID_COBBLE_ALLEY = 17
GID_COBBLE_PLAZA = 18
GID_STAIRS_NS = 19
GID_STAIRS_EW = 20
GID_QUAY_GRANITE = 21
GID_SLIPWAY_COBBLE = 22
GID_SHINGLE_PEBBLES = 23
GID_TIDAL_POOLS = 24
GID_COASTAL_GRASS = 25
GID_GORSE_MOOR = 26
GID_GARDEN_SOIL = 27
GID_PACKED_LANE = 28
GID_CLIFF_STRATA = 29
GID_CLIFF_WET_KELP = 30
GID_TIMBER_DECK = 31
GID_ANCIENT_PAVING = 32

ALLOWED_PROP_IDS = {
    # Existing 18
    "cottage", "tavern", "chapel", "fanal", "menhir", "dolmen", "oak",
    "sea_stack", "boulder", "pier_bollard", "cairn_intact", "cairn_rubble",
    "spectral_cache", "heather_tuft", "salvage_chest", "forge_anvil",
    "sea_buoy", "hearth_fire",
    # Extended 36
    "longere_slate", "fisherman_house_tall", "cottage_gable", "boathouse_shed",
    "wreck_hull_shelter", "forge_awning", "ruined_watchtower", "calvaire_breton",
    "stone_well", "stone_wall_h", "stone_wall_v", "village_cart",
    "street_lantern", "clothesline_post", "barrels_crates", "signpost_wood",
    "beached_skiff", "fishing_nets_rack", "lobster_traps", "fish_stall",
    "maritime_pine", "gnarled_apple_tree", "windswept_cypress", "woodpile_shed",
    "gorse_bush", "coastal_ferns", "cliff_crag", "driftwood_log",
    "sea_arch", "sea_needle", "shipwreck_ribs", "cardinal_beacon",
    "reef_cluster", "kelp_bed", "parish_gravestones", "stone_bench_fence",
}

# Contract 3: Must mirror BUILDING_AABB_HALVES in src/engine/world/tiledLoader.ts verbatim
BUILDING_AABB_HALVES: dict[str, tuple[float, float]] = {
    "tavern": (3.4, 2.5),
    "longere_slate": (3.6, 2.1),
    "fisherman_house_tall": (2.3, 2.0),
    "cottage": (2.5, 2.0),
    "cottage_gable": (2.3, 2.3),
    "boathouse_shed": (3.0, 2.2),
    "forge_awning": (2.2, 1.8),
    "chapel": (3.2, 2.6),
    "fanal": (1.8, 1.8),
    "ruined_watchtower": (2.0, 2.0),
    "wreck_hull_shelter": (2.8, 1.8),
}
BUILDING_3D_IDS = set(BUILDING_AABB_HALVES.keys())

# Must mirror SOLID_PROP_RADII in src/engine/world/tiledLoader.ts identically
SOLID_PROP_RADII: dict[str, float] = {
    "tavern": 2.1,
    "longere_slate": 2.0,
    "cottage": 1.65,
    "cottage_gable": 1.65,
    "fisherman_house_tall": 1.55,
    "boathouse_shed": 1.6,
    "wreck_hull_shelter": 1.5,
    "forge_awning": 1.4,
    "chapel": 2.1,
    "fanal": 1.6,
    "ruined_watchtower": 1.8,
    "menhir": 1.25,
    "dolmen": 1.85,
    "calvaire_breton": 0.7,
    "stone_well": 1.15,
    "village_cart": 0.8,
    "beached_skiff": 1.25,
    "fish_stall": 1.35,
    "woodpile_shed": 0.7,
    "cliff_crag": 1.4,
    "boulder": 1.2,
    "forge_anvil": 0.78,
    "hearth_fire": 0.95,
    "sea_stack": 2.0,
    "sea_arch": 2.4,
    "sea_needle": 1.6,
    "shipwreck_ribs": 1.8,
    "cardinal_beacon": 0.9,
    "reef_cluster": 1.5,
}

SEA_PROP_IDS = {
    "sea_buoy", "salvage_chest", "sea_stack", "sea_arch", "sea_needle",
    "shipwreck_ribs", "cardinal_beacon", "reef_cluster", "kelp_bed",
}

SLOPE_GIDS = {GID_STAIRS_NS, GID_STAIRS_EW, GID_SLIPWAY_COBBLE}


def prop(name: str, prop_id: str, x: float, y: float, scale: float = 1.0, flip_x: bool = False) -> dict[str, Any]:
    return {
        "name": name,
        "type": "prop",
        "x": round(x, 2),
        "y": round(y, 2),
        "width": 0,
        "height": 0,
        "visible": True,
        "properties": [
            {"name": "propId", "type": "string", "value": prop_id},
            {"name": "scale", "type": "float", "value": round(scale, 2)},
            {"name": "flipX", "type": "bool", "value": flip_x},
        ],
    }


def fx_obj(
    name: str,
    fx_type: str,
    x: float,
    y: float,
    radius: float,
    color: str = "#f0a94c",
    intensity: float = 1.0,
    flicker: float = 0.2,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    props: list[dict[str, Any]] = [
        {"name": "color", "type": "string", "value": color},
        {"name": "radius", "type": "float", "value": round(radius, 2)},
        {"name": "intensity", "type": "float", "value": round(intensity, 2)},
        {"name": "flicker", "type": "float", "value": round(flicker, 2)},
    ]
    if extra:
        for k, v in extra.items():
            ptype = "bool" if isinstance(v, bool) else "float" if isinstance(v, float) else "int" if isinstance(v, int) else "string"
            props.append({"name": k, "type": ptype, "value": v})
    return {
        "name": name,
        "type": fx_type,
        "x": round(x, 2),
        "y": round(y, 2),
        "width": round(radius * 2, 2),
        "height": round(radius * 2, 2),
        "visible": True,
        "properties": props,
    }


def gp_obj(
    name: str,
    obj_type: str,
    x: float,
    y: float,
    radius: float = 3.0,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    props: list[dict[str, Any]] = []
    if extra:
        for k, v in extra.items():
            ptype = "bool" if isinstance(v, bool) else "float" if isinstance(v, float) else "int" if isinstance(v, int) else "string"
            props.append({"name": k, "type": ptype, "value": v})
    return {
        "name": name,
        "type": obj_type,
        "x": round(x, 2),
        "y": round(y, 2),
        "width": round(radius * 2, 2),
        "height": round(radius * 2, 2),
        "visible": True,
        "properties": props,
    }


def idx(tx: int, ty: int) -> int:
    return ty * W + tx


def tile_of(wx: float, wz: float) -> tuple[int, int]:
    return int(wx // TILE_PX), int(wz // TILE_PX)


def set_tile(ground: list[int], elev: list[int], decals: list[int], tx: int, ty: int, g: int, e: int, d: int = 0) -> None:
    if 0 <= tx < W and 0 <= ty < H:
        i = idx(tx, ty)
        ground[i] = g
        elev[i] = e
        decals[i] = d


def set_rect(
    ground: list[int], elev: list[int], decals: list[int],
    x0: int, y0: int, x1: int, y1: int, g: int, e: int, d: int = 0,
) -> None:
    for ty in range(y0, y1 + 1):
        for tx in range(x0, x1 + 1):
            set_tile(ground, elev, decals, tx, ty, g, e, d)


def _hash2(ix: int, iy: int, seed: int = 17) -> float:
    n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFFFFFF) / 4294967295.0


def _noise2(x: float, y: float, seed: int = 17) -> float:
    ix, iy = math.floor(x), math.floor(y)
    fx, fy = x - ix, y - iy
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)
    a = _hash2(ix, iy, seed)
    b = _hash2(ix + 1, iy, seed)
    c = _hash2(ix, iy + 1, seed)
    d = _hash2(ix + 1, iy + 1, seed)
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy


def fbm2(x: float, y: float, seed: int = 17) -> float:
    return (
        0.55 * _noise2(x, y, seed)
        + 0.30 * _noise2(x * 2.07 + 13.1, y * 2.07 + 7.9, seed + 5)
        + 0.15 * _noise2(x * 4.13 + 5.7, y * 4.13 + 19.3, seed + 11)
    )


def paint_organic_patch(
    ground: list[int], elev: list[int], decals: list[int],
    cx: float, cy: float, rx: float, ry: float,
    g_fn, target_elev: int, seed: int = 31, warp: float = 0.28,
    require_elev: int | None = None,
) -> None:
    x0 = max(0, int(math.floor(cx - rx * 1.4)))
    x1 = min(W - 1, int(math.ceil(cx + rx * 1.4)))
    y0 = max(0, int(math.floor(cy - ry * 1.4)))
    y1 = min(H - 1, int(math.ceil(cy + ry * 1.4)))
    for ty in range(y0, y1 + 1):
        for tx in range(x0, x1 + 1):
            if require_elev is not None and elev[idx(tx, ty)] != require_elev:
                continue
            dx = (tx - cx) / max(0.5, rx)
            dy = (ty - cy) / max(0.5, ry)
            n = (fbm2(tx * 0.28, ty * 0.28, seed) - 0.5) * 2.0 * warp
            if math.hypot(dx, dy) + n <= 1.0:
                if ground[idx(tx, ty)] in SLOPE_GIDS:
                    continue
                g, d = g_fn(tx, ty, math.hypot(dx, dy) + n)
                set_tile(ground, elev, decals, tx, ty, g, target_elev, d)


def paint_wear_path(
    ground: list[int], elev: list[int], decals: list[int],
    pts_world: list[tuple[float, float]], half_width_tiles: float,
    primary_gid: int, edge_gid: int, seed: int = 53,
    only_elev: int | None = None,
) -> None:
    pts = [(wx / TILE_PX, wz / TILE_PX) for wx, wz in pts_world]
    for i in range(len(pts) - 1):
        x0, y0 = pts[i]
        x1, y1 = pts[i + 1]
        steps = max(2, int(math.hypot(x1 - x0, y1 - y0) * 2.5))
        for s in range(steps + 1):
            t = s / steps
            px = x0 + (x1 - x0) * t
            py = y0 + (y1 - y0) * t
            r = int(math.ceil(half_width_tiles + 1.2))
            for dy in range(-r, r + 1):
                for dx in range(-r, r + 1):
                    tx, ty = int(round(px + dx)), int(round(py + dy))
                    if not (0 <= tx < W and 0 <= ty < H):
                        continue
                    ce = elev[idx(tx, ty)]
                    if ce == 0 or (only_elev is not None and ce != only_elev):
                        continue
                    if ground[idx(tx, ty)] in SLOPE_GIDS:
                        continue
                    d = math.hypot(tx - px, ty - py) + (fbm2(tx * 0.45, ty * 0.45, seed) - 0.5) * 0.72
                    if d <= half_width_tiles * 0.72:
                        set_tile(ground, elev, decals, tx, ty, primary_gid, ce, 0)
                    elif d <= half_width_tiles:
                        set_tile(ground, elev, decals, tx, ty, edge_gid, ce, 0)


def coastal_lobe(tx: float, ty: float, cx: float, cy: float, rx: float, ry: float, phase: float, a1: float = 0.13, a2: float = 0.08, a3: float = 0.04) -> float:
    dx = (tx - cx) / rx
    dy = (ty - cy) / ry
    ang = math.atan2(dy, dx)
    wobble = 1.0 + a1 * math.sin(ang * 3.0 + phase) + a2 * math.cos(ang * 5.0 - phase * 1.3) + a3 * math.sin(ang * 7.0 + phase * 0.6)
    return (dx * dx + dy * dy) / (wobble * wobble)


def build_colliders(
    elev: list[int], props_objects: list[dict[str, Any]]
) -> tuple[list[tuple[float, float, float, str]], list[tuple[float, float, float, float, str, str]]]:
    circle_colliders: list[tuple[float, float, float, str]] = []
    aabb_colliders: list[tuple[float, float, float, float, str, str]] = []
    for p in props_objects:
        pid = next(pr["value"] for pr in p["properties"] if pr["name"] == "propId")
        scale = float(next(pr["value"] for pr in p["properties"] if pr["name"] == "scale"))
        tx, ty = tile_of(p["x"], p["y"])
        if not (0 <= tx < W and 0 <= ty < H and elev[idx(tx, ty)] >= 1):
            continue
        if pid in BUILDING_3D_IDS:
            hw, hd = BUILDING_AABB_HALVES[pid]
            k = max(0.85, scale * 0.96)
            aabb_colliders.append((p["x"], p["y"], hw * k, hd * k, p["name"], pid))
            continue
        base_r = SOLID_PROP_RADII.get(pid)
        if base_r is None:
            continue
        r = base_r * max(0.75, scale * 0.9)
        circle_colliders.append((p["x"], p["y"], r, p["name"]))
    return circle_colliders, aabb_colliders


def is_tile_blocked(
    tx: int, ty: int,
    circle_colliders: list[tuple[float, float, float, str]],
    aabb_colliders: list[tuple[float, float, float, float, str, str]],
) -> bool:
    cx = tx * TILE_PX + TILE_PX * 0.5
    cz = ty * TILE_PX + TILE_PX * 0.5
    for bx, bz, hw, hd, _, _ in aabb_colliders:
        if abs(cx - bx) < hw and abs(cz - bz) < hd:
            return True
    for px, pz, r, _ in circle_colliders:
        if (cx - px) ** 2 + (cz - pz) ** 2 < r * r:
            return True
    return False


def verify_all(
    ground: list[int],
    elev: list[int],
    decals: list[int],
    props_objects: list[dict[str, Any]],
    gameplay_objects: list[dict[str, Any]],
    groups: list[tuple[str, tuple[int, int], list[str]]],
    water_anchor_names: set[str],
    pier_water_starts: list[tuple[str, tuple[int, int]]],
) -> dict[str, Any]:
    for i in range(W * H):
        assert 1 <= ground[i] <= 32, f"Invalid ground GID {ground[i]} at idx {i}"
        assert 0 <= decals[i] <= 32, f"Invalid decal GID {decals[i]} at idx {i}"
        assert 0 <= elev[i] <= 4, f"Invalid elev {elev[i]} at idx {i}"

    prop_names = set()
    skiffs_checked = 0
    for p in props_objects:
        assert p["name"] not in prop_names, f"Duplicate prop name {p['name']}"
        prop_names.add(p["name"])
        pid = next(pr["value"] for pr in p["properties"] if pr["name"] == "propId")
        assert pid in ALLOWED_PROP_IDS, f"Unknown propId '{pid}' on '{p['name']}'"
        tx, ty = tile_of(p["x"], p["y"])
        assert 0 <= tx < W and 0 <= ty < H, f"Prop '{p['name']}' out of bounds"
        if pid not in SEA_PROP_IDS:
            assert elev[idx(tx, ty)] >= 1, f"Land prop '{p['name']}' ({pid}) sits in water at ({p['x']},{p['y']}) tile ({tx},{ty})"
            assert ground[idx(tx, ty)] not in SLOPE_GIDS, f"Prop '{p['name']}' ({pid}) sits on sloped stair/slipway tile ({tx},{ty})"
        if pid == "beached_skiff":
            skiffs_checked += 1
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    nx, ny = tx + dx, ty + dy
                    assert 0 <= nx < W and 0 <= ny < H, f"Skiff '{p['name']}' too close to map edge at ({tx},{ty})"
                    assert elev[idx(nx, ny)] == elev[idx(tx, ty)], (
                        f"Skiff '{p['name']}' ({p['x']},{p['y']}) tile ({tx},{ty}) elev={elev[idx(tx, ty)]} "
                        f"sits near elevation drop at ({nx},{ny}) elev={elev[idx(nx, ny)]}"
                    )
                    assert ground[idx(nx, ny)] not in SLOPE_GIDS, (
                        f"Skiff '{p['name']}' ({p['x']},{p['y']}) tile ({tx},{ty}) touches stair/slipway at ({nx},{ny})"
                    )

    circle_colliders, aabb_colliders = build_colliders(elev, props_objects)
    gp_by_name = {o["name"]: o for o in gameplay_objects}

    for obj in gameplay_objects:
        if obj["name"] in water_anchor_names:
            continue
        ox, oz = obj["x"], obj["y"]
        tx, ty = tile_of(ox, oz)
        assert elev[idx(tx, ty)] >= 1, f"Land anchor '{obj['name']}' in water at ({ox},{oz}) tile ({tx},{ty})"
        for bx, bz, hw, hd, bname, _ in aabb_colliders:
            assert not (abs(ox - bx) < hw + 0.30 and abs(oz - bz) < hd + 0.30), (
                f"Anchor '{obj['name']}' ({ox},{oz}) inside/too close to building AABB '{bname}' ({bx},{bz}) half=({hw:.2f},{hd:.2f})"
            )
        for px, pz, r, pname in circle_colliders:
            dist = math.hypot(ox - px, oz - pz)
            assert dist >= r + 0.35, (
                f"Anchor '{obj['name']}' ({ox},{oz}) too close to solid prop '{pname}' ({px},{pz}) r={r:.2f} (dist={dist:.2f})"
            )

    blocked_tiles = sum(
        1 for ty in range(H) for tx in range(W)
        if elev[idx(tx, ty)] >= 1 and is_tile_blocked(tx, ty, circle_colliders, aabb_colliders)
    )

    bfs_results = {}
    for group_name, start, target_names in groups:
        assert elev[idx(*start)] >= 1, f"BFS start {group_name} {start} is in water"
        assert not is_tile_blocked(start[0], start[1], circle_colliders, aabb_colliders), (
            f"BFS start {group_name} {start} is blocked by prop/building"
        )
        seen = {start}
        q = deque([start])
        while q:
            cx, cy = q.popleft()
            ce = elev[idx(cx, cy)]
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen:
                    ne = elev[idx(nx, ny)]
                    if ne >= 1 and abs(ne - ce) <= 1 and not is_tile_blocked(nx, ny, circle_colliders, aabb_colliders):
                        seen.add((nx, ny))
                        q.append((nx, ny))
        for tname in target_names:
            tgt = gp_by_name[tname]
            tt = tile_of(tgt["x"], tgt["y"])
            if tt not in seen:
                raise AssertionError(
                    f"[{group_name}] Unreachable anchor '{tname}' ({tgt['x']},{tgt['y']}) tile {tt} "
                    f"elev={elev[idx(*tt)]} blocked={is_tile_blocked(tt[0], tt[1], circle_colliders, aabb_colliders)} from {start}"
                )
        bfs_results[group_name] = len(seen)

    checked_types = {"npc", "forage", "secret", "stele", "vista", "encounter", "spawn", "service", "exit", "plate"}
    for obj in gameplay_objects:
        if obj["type"] not in checked_types or obj["name"] in water_anchor_names:
            continue
        tx, ty = tile_of(obj["x"], obj["y"])
        ce = elev[idx(tx, ty)]
        higher = []
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                nx, ny = tx + dx, ty + dy
                if 0 <= nx < W and 0 <= ny < H:
                    ne = elev[idx(nx, ny)]
                    if ne > ce and ground[idx(nx, ny)] not in SLOPE_GIDS:
                        higher.append((nx, ny, ne, ground[idx(nx, ny)]))
        if higher:
            raise AssertionError(
                f"Anchor '{obj['name']}' ({obj['type']}) at ({obj['x']},{obj['y']}) tile {(tx, ty)} elev={ce} "
                f"sits below higher cliff neighbors: {higher}"
            )

    water_seen_by_pier: dict[str, set[tuple[int, int]]] = {}
    for pname, wstart in pier_water_starts:
        assert elev[idx(*wstart)] == 0, f"Pier dock {pname} {wstart} not in water"
        seen = {wstart}
        q = deque([wstart])
        while q:
            cx, cy = q.popleft()
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen and elev[idx(nx, ny)] == 0:
                    seen.add((nx, ny))
                    q.append((nx, ny))
        water_seen_by_pier[pname] = seen

    ref_pier = pier_water_starts[0][0]
    for obj in gameplay_objects:
        if obj["name"] in water_anchor_names:
            tt = tile_of(obj["x"], obj["y"])
            assert elev[idx(*tt)] == 0, f"Water anchor '{obj['name']}' sits on land tile {tt}"
            assert tt in water_seen_by_pier[ref_pier], f"Water anchor '{obj['name']}' {tt} unreachable by boat from {ref_pier}"
    for pname, wstart in pier_water_starts[1:]:
        assert wstart in water_seen_by_pier[ref_pier], f"Dock '{pname}' {wstart} disconnected by sea from {ref_pier}"

    for i in range(len(aabb_colliders)):
        for j in range(i + 1, len(aabb_colliders)):
            x1, z1, hw1, hd1, n1, _ = aabb_colliders[i]
            x2, z2, hw2, hd2, n2, _ = aabb_colliders[j]
            gx = abs(x1 - x2) - (hw1 + hw2)
            gz = abs(z1 - z2) - (hd1 + hd2)
            if gx < 0.0 and gz < 0.0:
                raise AssertionError(f"Building AABBs overlap: '{n1}' vs '{n2}' (gx={gx:.2f}m, gz={gz:.2f}m)")
            sep = max(gx, gz)
            assert sep >= 0.85, f"Buildings '{n1}' and '{n2}' leave too narrow alley gap ({sep:.2f}m)"

    return {
        "building_aabbs": len(aabb_colliders),
        "solid_circle_colliders": len(circle_colliders),
        "skiffs_buffered_8n": skiffs_checked,
        "blocked_tiles": blocked_tiles,
        "bfs_reachable": bfs_results,
        "sea_reachable_from_main_dock": len(water_seen_by_pier[ref_pier]),
    }


def build_map() -> tuple[dict[str, Any], dict[str, Any]]:
    entities = json.loads(ENTITIES_PATH.read_text(encoding="utf-8"))
    rng = random.Random(13470914)

    ground = [GID_OCEAN] * (W * H)
    elev = [0] * (W * H)
    decals = [0] * (W * H)

    # Stormy Atlantic sea-foam variation across the Tas de Pois channel
    for ty in range(H):
        for tx in range(W):
            r = rng.random()
            if r < 0.26:
                ground[idx(tx, ty)] = GID_OCEAN_FOAM
            elif r < 0.34:
                decals[idx(tx, ty)] = GID_OCEAN_FOAM

    # =========================================================================
    # 1. NORTH-CENTRAL & NW SHEER PROMONTORY (organic elev 1 -> 2 -> 3 -> 4)
    #    World x in [10..112], z in [6..66] -> tx in [5..56], ty in [3..33]
    # =========================================================================
    for ty in range(4, 34):
        for tx in range(5, 56):
            d = coastal_lobe(tx, ty, 30.0, 17.5, 24.5, 14.5, phase=0.9, a1=0.11, a2=0.07, a3=0.04)
            if d <= 1.0:
                if ty >= 26:
                    g = GID_SHINGLE_PEBBLES if rng.random() < 0.6 else GID_TIDAL_POOLS
                    dec = GID_SAND_SHELLS if rng.random() < 0.25 else 0
                else:
                    g = GID_CLIFF_WET_KELP if d > 0.85 else GID_CLIFF_STRATA
                    dec = GID_CLIFF_LICHEN if (g == GID_CLIFF_STRATA and rng.random() < 0.32) else 0
                set_tile(ground, elev, decals, tx, ty, g, 1, dec)

    # Lower headland bench (elev 2)
    for ty in range(4, 29):
        for tx in range(7, 53):
            d = coastal_lobe(tx, ty, 29.6, 16.0, 21.8, 12.2, phase=0.9, a1=0.09, a2=0.06, a3=0.04)
            if d <= 0.98:
                nv = fbm2(tx * 0.31, ty * 0.31, 307)
                g = GID_GORSE_MOOR if nv < 0.44 else (GID_HEATHER if nv < 0.72 else GID_RUBBLE)
                dec = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.18) else 0
                set_tile(ground, elev, decals, tx, ty, g, 2, dec)

    # Mid cliff slope ring (elev 3)
    for ty in range(4, 24):
        for tx in range(9, 50):
            d = coastal_lobe(tx, ty, 29.2, 13.5, 19.2, 9.8, phase=1.1, a1=0.08, a2=0.05, a3=0.03)
            if d <= 0.98:
                nv = fbm2(tx * 0.34, ty * 0.34, 311)
                g = GID_CLIFF_STRATA if nv < 0.38 else (GID_GORSE_MOOR if nv < 0.72 else GID_RUBBLE)
                dec = GID_CLIFF_LICHEN if (g == GID_CLIFF_STRATA and rng.random() < 0.25) else 0
                set_tile(ground, elev, decals, tx, ty, g, 3, dec)

    # Organic sculpted summit plateau (elev 4) — broad windswept headland overlooking Tas de Pois
    for ty in range(4, 18):
        for tx in range(11, 49):
            d = coastal_lobe(tx, ty, 29.8, 10.6, 18.8, 6.2, phase=1.3, a1=0.09, a2=0.05, a3=0.03)
            n = (fbm2(tx * 0.28, ty * 0.28, 313) - 0.5) * 0.14
            if d + n <= 1.0:
                nv = fbm2(tx * 0.35, ty * 0.35, 317)
                g = GID_GORSE_MOOR if nv < 0.42 else (GID_HEATHER_BLOOM if nv < 0.68 else GID_HEATHER)
                dec = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.14) else 0
                set_tile(ground, elev, decals, tx, ty, g, 4, dec)

    # Organic flat elev=4 lobes guaranteeing ALL summit anchors stay clear of lower cliff edges
    for ax, ay, arx, ary in [
        (15.0, 9.0, 2.4, 2.2),   # cairn (30,18)
        (15.0, 15.0, 2.6, 2.2),  # vista (30,30)
        (23.0, 11.0, 4.2, 3.2),  # seal (46,22)
        (29.0, 7.0, 2.8, 2.4),   # peat (58,14)
        (31.0, 13.0, 2.8, 2.4),  # stele (62,26)
        (39.0, 15.0, 2.6, 2.2),  # wayside (78,30)
        (41.0, 7.0, 2.8, 2.4),   # cache (82,14)
        (45.0, 13.0, 3.0, 2.6),  # heather (90,26)
        (47.0, 9.0, 2.8, 2.6),   # watchtower (94,18)
    ]:
        paint_organic_patch(
            ground, elev, decals, ax, ay, arx, ary,
            lambda tx, ty, r: (GID_GORSE_MOOR if fbm2(tx * 0.4, ty * 0.4, 331) < 0.62 else GID_HEATHER_BLOOM, 0),
            target_elev=4, seed=337, warp=0.14,
        )
    # Connect summit ridges organically along the headland spine
    paint_wear_path(
        ground, elev, decals,
        [(30.0, 18.0), (30.0, 30.0), (46.0, 22.0), (62.0, 26.0), (78.0, 30.0), (90.0, 26.0), (94.0, 18.0)],
        half_width_tiles=1.45, primary_gid=GID_PACKED_LANE, edge_gid=GID_RUBBLE, seed=347, only_elev=4,
    )
    paint_wear_path(
        ground, elev, decals,
        [(46.0, 22.0), (58.0, 14.0), (82.0, 14.0), (78.0, 30.0)],
        half_width_tiles=1.15, primary_gid=GID_RUBBLE, edge_gid=GID_GORSE_MOOR, seed=349, only_elev=4,
    )
    # Scattered ancient megalithic flagstones around seal (23,11), stele (31,13), cache (41,7) — NO blue boxes!
    for (fx, fy, rune) in [
        (23, 10, True), (23, 8, True), (22, 10, False), (24, 10, False), (21, 11, False),
        (25, 11, False), (22, 12, False), (24, 12, False), (23, 13, False),
        (31, 13, True), (30, 12, False), (32, 12, False), (31, 11, False),
        (41, 7, True), (40, 7, False), (42, 7, False), (41, 8, False),
        (39, 14, True), (38, 15, False), (40, 15, False),
    ]:
        if elev[idx(fx, fy)] == 4:
            set_tile(ground, elev, decals, fx, fy, GID_RUBBLE_RUNE if rune else GID_ANCIENT_PAVING, 4, 0)

    # Organic peat patch around forage_pen_hir_peat (58,14)=(29,7)
    paint_organic_patch(
        ground, elev, decals, 29.0, 7.0, 2.3, 1.8,
        lambda tx, ty, r: (GID_PEAT_PUDDLE if (tx, ty) == (29, 7) else GID_PEAT, 0),
        target_elev=4, seed=353, warp=0.25, require_elev=4,
    )
    # Organic mossy rubble floor around ruined watchtower (94,18)=(47,9)
    paint_organic_patch(
        ground, elev, decals, 47.0, 9.6, 2.6, 2.4,
        lambda tx, ty, r: (GID_COBBLE_MOSS if r < 0.58 else GID_RUBBLE, 0),
        target_elev=4, seed=359, warp=0.26, require_elev=4,
    )

    # Carved stone switchback staircase from pier_tas_pois (74,66)=(37,33) -> elev 1->2->3->4!
    for ty in range(30, 35):
        for tx in range(35, 39):
            set_tile(ground, elev, decals, tx, ty, GID_PIER, 1, 0)
    set_tile(ground, elev, decals, 35, 34, GID_PIER_ROPE, 1, 0)
    set_tile(ground, elev, decals, 38, 31, GID_PIER_ROPE, 1, 0)
    set_tile(ground, elev, decals, 36, 32, GID_TIMBER_DECK, 1, 0)
    set_tile(ground, elev, decals, 37, 33, GID_TIMBER_DECK, 1, 0)
    # Organic beach quay landing (elev 1)
    paint_organic_patch(
        ground, elev, decals, 36.5, 28.0, 3.0, 1.8,
        lambda tx, ty, r: (GID_QUAY_GRANITE if r < 0.68 else GID_SHINGLE_PEBBLES, 0),
        target_elev=1, seed=367, warp=0.16,
    )
    # Flight 1 (elev 1 -> 2, stone_stairs_ns going North along tx=36..37)
    for tx in (36, 37):
        set_tile(ground, elev, decals, tx, 26, GID_STAIRS_NS, 1, 0)
        set_tile(ground, elev, decals, tx, 25, GID_STAIRS_NS, 2, 0)
    # Lower switchback bench (elev 2) — east side connects cleanly to coastal isthmus!
    paint_organic_patch(
        ground, elev, decals, 40.0, 23.0, 4.6, 1.9,
        lambda tx, ty, r: (GID_PACKED_LANE if r < 0.72 else GID_RUBBLE, 0),
        target_elev=2, seed=373, warp=0.20,
    )
    # Flight 2 (elev 2 -> 3, stone_stairs_ns going North along tx=40..41)
    for tx in (40, 41):
        set_tile(ground, elev, decals, tx, 21, GID_STAIRS_NS, 2, 0)
        set_tile(ground, elev, decals, tx, 20, GID_STAIRS_NS, 3, 0)
    # Mid switchback bench (elev 3)
    paint_organic_patch(
        ground, elev, decals, 39.5, 18.6, 3.0, 1.4,
        lambda tx, ty, r: (GID_PACKED_LANE if r < 0.72 else GID_RUBBLE, 0),
        target_elev=3, seed=379, warp=0.18,
    )
    # Flight 3 (elev 3 -> 4, stone_stairs_ns going North along tx=38..39)
    for tx in (38, 39):
        set_tile(ground, elev, decals, tx, 17, GID_STAIRS_NS, 3, 0)
        set_tile(ground, elev, decals, tx, 16, GID_STAIRS_NS, 4, 0)

    # Clear boat approach south of pier_tas_pois (74,66)=(37,33) and dock (74,74)=(37,37)
    for tx in range(32, 43):
        for ty in range(35, 42):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if ty == 35 else 0)

    # =========================================================================
    # 2. EAST SHELTERED LANDING — Wild Shipwreck Salvage Camp (elev 1..2)
    #    Zero boxy cobble squares or straight vertical seam! (fixes 19!)
    # =========================================================================
    for ty in range(44, 76):
        for tx in range(51, 78):
            d = coastal_lobe(tx, ty, 65.0, 60.0, 12.8, 14.6, phase=2.2, a1=0.12, a2=0.07, a3=0.04)
            if d <= 1.0:
                if d > 0.84:
                    g = GID_SHINGLE_PEBBLES if rng.random() < 0.6 else GID_TIDAL_POOLS
                    dec = GID_SAND_SHELLS if rng.random() < 0.25 else 0
                else:
                    g = GID_WET_SAND if rng.random() < 0.55 else GID_SHINGLE_PEBBLES
                    dec = GID_SAND_SHELLS if rng.random() < 0.25 else 0
                set_tile(ground, elev, decals, tx, ty, g, 1, dec)

    # Elevated wild salvage camp ridge (elev 2) — organic noise-warped edge, clipped clear of south salt spit!
    for ty in range(46, 67):
        for tx in range(54, 76):
            d = coastal_lobe(tx, ty, 65.2, 56.8, 10.8, 9.6, phase=2.2, a1=0.10, a2=0.06, a3=0.03)
            n = (fbm2(tx * 0.28, ty * 0.28, 383) - 0.5) * 0.14
            if d + n <= 1.0:
                nv = fbm2(tx * 0.34, ty * 0.34, 389)
                g = GID_COASTAL_GRASS if nv < 0.44 else (GID_HEATHER if nv < 0.72 else GID_GORSE_MOOR)
                dec = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.16) else 0
                set_tile(ground, elev, decals, tx, ty, g, 2, dec)

    # Guarantee flat elev=2 organically around spawn (61,59), malo (57,63), nolwenn (71,53), fanal (72,51), skiff_camp_1 (62,53)
    paint_organic_patch(
        ground, elev, decals, 64.2, 57.6, 9.6, 7.6,
        lambda tx, ty, r: (GID_COASTAL_GRASS if fbm2(tx * 0.35, ty * 0.35, 397) < 0.58 else GID_GORSE_MOOR, 0),
        target_elev=2, seed=401, warp=0.14,
    )
    paint_organic_patch(
        ground, elev, decals, 58.0, 62.8, 3.2, 2.8,
        lambda tx, ty, r: (GID_COASTAL_GRASS if fbm2(tx * 0.4, ty * 0.4, 405) < 0.6 else GID_GORSE_MOOR, 0),
        target_elev=2, seed=407, warp=0.16,
    )
    # Trim far south edge above salt spit so ty>=66 slopes gently down to elev=1
    for tx in range(54, 76):
        if elev[idx(tx, 66)] > 1 and tx not in (62, 63):
            set_tile(ground, elev, decals, tx, 66, GID_SHINGLE_PEBBLES, 1, 0)
        if elev[idx(tx, 67)] > 1:
            set_tile(ground, elev, decals, tx, 67, GID_WET_SAND, 1, 0)

    # Organic packed-earth & gravel salvage camp clearing around central campfire (128, 122) — NO vertical cobble seam!
    paint_organic_patch(
        ground, elev, decals, 63.6, 60.4, 5.2, 4.0,
        lambda tx, ty, r: (GID_PACKED_LANE if r < 0.62 else (GID_RUBBLE if fbm2(tx * 0.55, ty * 0.55, 409) > 0.5 else GID_COBBLE_MOSS), 0),
        target_elev=2, seed=419, warp=0.28, require_elev=2,
    )
    # Winding dirt wear paths across salvage camp
    paint_wear_path(
        ground, elev, decals,
        [(108.0, 118.0), (122.0, 118.0), (128.0, 122.0), (135.0, 115.0), (142.0, 106.0)],
        half_width_tiles=1.5, primary_gid=GID_PACKED_LANE, edge_gid=GID_RUBBLE, seed=421, only_elev=2,
    )
    paint_wear_path(
        ground, elev, decals,
        [(122.0, 118.0), (114.0, 126.0), (120.0, 128.0), (125.0, 132.0)],
        half_width_tiles=1.35, primary_gid=GID_PACKED_LANE, edge_gid=GID_COASTAL_GRASS, seed=431, only_elev=2,
    )
    # Sparse weathered cobblestones ONLY right behind the quay stairs head (no hard vertical seam!)
    paint_organic_patch(
        ground, elev, decals, 56.2, 59.0, 2.0, 2.8,
        lambda tx, ty, r: (GID_COBBLE_MOSS if r < 0.72 else GID_RUBBLE, 0),
        target_elev=2, seed=433, warp=0.26, require_elev=2,
    )

    # Path down to south salt spit uses smooth stone stairs (2 -> 1)!
    for tx in (62, 63):
        set_tile(ground, elev, decals, tx, 66, GID_STAIRS_NS, 2, 0)
        set_tile(ground, elev, decals, tx, 67, GID_STAIRS_NS, 1, 0)
    # South salt-harvesting sand spit (elev 1, organic lobes + 8-neighbor land buffer for skiff_camp_2!)
    paint_organic_patch(
        ground, elev, decals, 62.5, 70.5, 4.4, 3.3,
        lambda tx, ty, r: (GID_TIDAL_POOLS if (ty >= 72 and tx % 2 == 0) else (GID_WET_SAND if r < 0.78 else GID_SHINGLE_PEBBLES), GID_SAND_SHELLS if (tx + ty) % 3 == 0 else 0),
        target_elev=1, seed=439, warp=0.18,
    )
    for tx in range(58, 69):
        if elev[idx(tx, 68)] > 1:
            set_tile(ground, elev, decals, tx, 68, GID_SHINGLE_PEBBLES, 1, 0)
        if elev[idx(tx, 69)] > 1:
            set_tile(ground, elev, decals, tx, 69, GID_WET_SAND, 1, 0)
    # Ensure 8-neighbor non-slope land around skiff_camp_2 (120.5, 138.5) -> tile (60, 69)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            tx, ty = 60 + dx, 69 + dy
            if elev[idx(tx, ty)] == 0 or ground[idx(tx, ty)] in SLOPE_GIDS:
                set_tile(ground, elev, decals, tx, ty, GID_WET_SAND, 1, 0)

    # Quay & stone stairs descending west to pier_pen_hir (102,118)=(51,59)
    for ty in range(55, 63):
        set_tile(ground, elev, decals, 55, ty, GID_QUAY_GRANITE, 2, 0)
    for ty in (58, 59, 60):
        set_tile(ground, elev, decals, 55, ty, GID_STAIRS_EW, 2, 0)
        set_tile(ground, elev, decals, 54, ty, GID_STAIRS_EW, 1, 0)
    # Slipway cobble just south of pier_pen_hir (ty=61..62)
    for ty in (61, 62):
        set_tile(ground, elev, decals, 54, ty, GID_SLIPWAY_COBBLE, 1, 0)
        set_tile(ground, elev, decals, 53, ty, GID_SLIPWAY_COBBLE, 1, 0)
        set_tile(ground, elev, decals, 52, ty, GID_SLIPWAY_COBBLE, 1, 0)
    # Main pier_pen_hir jetty extending west (elev 1)
    for tx in range(48, 54):
        for ty in (58, 59, 60):
            if ty == 60 and tx < 50:
                continue
            g = GID_PIER_ROPE if (tx in (48, 51) and ty == 58) else (GID_PIER if tx % 2 == 0 else GID_TIMBER_DECK)
            set_tile(ground, elev, decals, tx, ty, g, 1, 0)
    # Ensure open water berth & approach to sea_lane_crozon (92,138)=(46,69)
    for tx in range(42, 48):
        for ty in range(55, 74):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if tx == 47 else 0)
    for tx in range(48, 52):
        for ty in range(61, 72):
            if elev[idx(tx, ty)] > 0 and ground[idx(tx, ty)] == GID_SLIPWAY_COBBLE:
                continue
            if tx <= 50 and ty >= 62:
                set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, 0)

    # =========================================================================
    # 3. EAST COASTAL ISTHMUS (connects East Landing -> Promontory East Flank)
    #    Keeps x >= 104 (tx >= 52) so West Tas de Pois channel remains wide open!
    # =========================================================================
    isthmus_spine = [
        (65, 48), (65, 46), (65, 44), (65, 42), (64, 40), (64, 38), (63, 36),
        (62, 34), (61, 32), (59, 30), (57, 28), (55, 26), (52, 25), (49, 24),
        (46, 23), (44, 23),
    ]
    spine_pts: list[tuple[int, int]] = []
    for k in range(len(isthmus_spine) - 1):
        x0, y0 = isthmus_spine[k]
        x1, y1 = isthmus_spine[k + 1]
        steps = max(abs(x1 - x0), abs(y1 - y0))
        for s in range(steps + 1):
            t = s / max(1, steps)
            spine_pts.append((round(x0 + (x1 - x0) * t), round(y0 + (y1 - y0) * t)))

    for tx, ty in spine_pts:
        for dy in range(-2, 3):
            for dx in range(-2, 3):
                nx, ny = tx + dx, ty + dy
                if 0 <= nx < W and 0 <= ny < H and elev[idx(nx, ny)] == 0:
                    g = GID_CLIFF_WET_KELP if (abs(dx) == 2 or abs(dy) == 2) else GID_CLIFF_STRATA
                    set_tile(ground, elev, decals, nx, ny, g, 1, GID_CLIFF_LICHEN if rng.random() < 0.25 else 0)
    for tx, ty in spine_pts:
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if abs(dx) + abs(dy) <= 1:
                    nx, ny = tx + dx, ty + dy
                    if 0 <= nx < W and 0 <= ny < H and elev[idx(nx, ny)] <= 2:
                        g = GID_PACKED_LANE if (dx == 0 and dy == 0) else (GID_GORSE_MOOR if rng.random() < 0.5 else GID_RUBBLE)
                        set_tile(ground, elev, decals, nx, ny, g, 2, 0)

    # Guarantee forage_pen_hir_heather (90,26)=(45,13) is cleanly on elev=4 with zero higher neighbor
    paint_organic_patch(
        ground, elev, decals, 45.0, 13.0, 2.3, 1.8,
        lambda tx, ty, r: (GID_HEATHER_BLOOM, 0),
        target_elev=4, seed=443, warp=0.22,
    )

    anchors = entities["anchors"]
    encounters = entities["encounters"]
    steles = entities["steles"]
    forage_nodes = entities["forageNodes"]
    secrets = entities["secrets"]
    sea_salvage = entities["seaSalvage"]
    sea_hazards = entities["seaHazards"]
    exit_zones = entities["exitZones"]
    piers = entities["piers"]
    npcs = entities["npcs"]

    pier_pen_hir = piers["pier_pen_hir"]
    pier_tas_pois = piers["pier_tas_pois"]
    whirlpool_tp_1 = sea_hazards["whirlpool_tas_pois_1"]
    whirlpool_tp_2 = sea_hazards["whirlpool_tas_pois_2"]
    fog_bank_ph = sea_hazards["fog_bank_pen_hir"]
    sea_lane_crozon = exit_zones["sea_lane_crozon"]

    # =========================================================================
    # 4. GAMEPLAY LAYER (100% sourced from data/world/pen_hir.entities.json)
    # =========================================================================
    gameplay_objects: list[dict[str, Any]] = [
        # --- East Sheltered Landing ---
        gp_obj("spawn_pen_hir", "spawn", float(anchors["spawn_pen_hir"]["x"]), float(anchors["spawn_pen_hir"]["z"]), 2.5, {"zoneId": "pen_hir", "region": "pen_hir"}),
        gp_obj("pier_pen_hir", "pier", float(pier_pen_hir["x"]), float(pier_pen_hir["z"]), 3.5, {
            "pierId": "pier_pen_hir",
            "dockX": float(pier_pen_hir["dockX"]),
            "dockZ": float(pier_pen_hir["dockZ"]),
        }),
        gp_obj(pier_pen_hir["boatStartName"], "boat_spawn", float(pier_pen_hir["boatStartX"]), float(pier_pen_hir["boatStartZ"]), 3.0, {"pierId": "pier_pen_hir"}),
        *[
            gp_obj(ez_id, "exit_zone", float(ez["x"]), float(ez["z"]), float(ez["radius"]), {
                "target": ez["target"],
                "label": ez["label"],
                "region": ez["region"],
            })
            for ez_id, ez in exit_zones.items()
        ],
        *[
            gp_obj(
                ndef["tmjName"], "npc", float(ndef["x"]), float(ndef["z"]), 2.5,
                {
                    "npcId": nid,
                    **({"role": ndef["role"]} if "role" in ndef else {}),
                    **({"service": ndef["service"]} if "service" in ndef else {}),
                    "region": ndef["region"],
                },
            )
            for nid, ndef in npcs.items()
        ],

        # --- West Exposed Tas de Pois Channel (elev 0 water) ---
        gp_obj("whirlpool_tas_pois_1", "hazard", float(whirlpool_tp_1["x"]), float(whirlpool_tp_1["z"]), float(whirlpool_tp_1["tmjRadius"]), {"hazard": "whirlpool", "region": whirlpool_tp_1["region"]}),
        gp_obj("whirlpool_tas_pois_2", "hazard", float(whirlpool_tp_2["x"]), float(whirlpool_tp_2["z"]), float(whirlpool_tp_2["tmjRadius"]), {"hazard": "whirlpool", "region": whirlpool_tp_2["region"]}),
        gp_obj("fog_bank_pen_hir", "fog_bank", float(fog_bank_ph["x"]), float(fog_bank_ph["z"]), float(fog_bank_ph["tmjRadius"]), {"conceals": fog_bank_ph["conceals"], "region": fog_bank_ph["region"]}),
        *[
            gp_obj(sid, "salvage", float(sdef["x"]), float(sdef["z"]), float(sdef["radius"]), {
                "salvageId": sid,
                "propId": "salvage_chest",
                "loot": "essence_salvage",
                "concealed": bool(sdef["concealed"]),
                "region": sdef["region"],
            })
            for sid, sdef in sea_salvage.items()
        ],
        gp_obj("reef_tas_pois_1", "hazard", 18.0, 84.0, 6.0, {"hazard": "reef"}),
        gp_obj("reef_tas_pois_2", "hazard", 22.0, 102.0, 6.0, {"hazard": "reef"}),
        gp_obj("reef_tas_pois_3", "hazard", 42.0, 122.0, 6.0, {"hazard": "reef"}),
        gp_obj("reef_tas_pois_4", "hazard", 76.0, 96.0, 6.0, {"hazard": "reef"}),

        # --- North-Central & NW Sheer Promontory ---
        gp_obj("pier_tas_pois", "pier", float(pier_tas_pois["x"]), float(pier_tas_pois["z"]), 3.5, {
            "pierId": "pier_tas_pois",
            "dockX": float(pier_tas_pois["dockX"]),
            "dockZ": float(pier_tas_pois["dockZ"]),
        }),
        *[
            gp_obj(fdef["tmjName"], "forage", float(fdef["x"]), float(fdef["z"]), float(fdef["radius"]), {
                "forageId": fid,
                "resource": fdef["resource"],
                "label": fdef["label"],
                "region": fdef["region"],
            })
            for fid, fdef in forage_nodes.items()
        ],
        *[
            gp_obj(sdef["tmjName"], "secret", float(sdef["x"]), float(sdef["z"]), float(sdef["radius"]), {
                "secretId": sdef["secretId"],
                "target": f"secret:{sdef['secretId']}",
                "propId": sdef["propId"],
                "region": sdef["region"],
            })
            for _, sdef in secrets.items()
        ],
        *[
            gp_obj(sid, "stele", float(sdef["x"]), float(sdef["z"]), float(sdef["radius"]), {
                "steleId": sid,
                "target": f"stele:{sid}",
                "label": sdef["label"],
                "region": sdef["region"],
            })
            for sid, sdef in steles.items()
        ],
        gp_obj("pen_hir_vista", "vista", float(anchors["pen_hir_vista"]["x"]), float(anchors["pen_hir_vista"]["z"]), 3.5, {
            "target": "plate:pen_hir_cliffs",
            "plateId": "pen_hir_cliffs",
            "region": "pen_hir",
        }),
        *[
            gp_obj(edef["tmjName"], "encounter", float(edef["x"]), float(edef["z"]), float(edef["radius"]), {
                "encounter": eid,
                "encounterId": eid,
                "target": f"encounter:{eid}",
                "plateId": edef["plateId"],
                **({"boss": True} if edef.get("boss") else {}),
                "region": edef["region"],
            })
            for eid, edef in encounters.items()
        ],
    ]

    # =========================================================================
    # 5. PROPS LAYER — Differentiated rugged shipwreck salvage camp (NO urban clones!)
    # =========================================================================
    props_objects: list[dict[str, Any]] = [
        # --- East Sheltered Landing: Wreckers' Salvage Camp (hulls, driftwood, crags, low fires!) ---
        prop("wreck_shelter_n", "wreck_hull_shelter", 125.0, 111.0, 0.96),
        prop("wreck_shelter_s", "wreck_hull_shelter", 136.0, 126.5, 0.94, True),
        # Replaced cloned cottage_gable_camp with rugged outcrop + driftwood timbers!
        prop("crag_camp_ne", "cliff_crag", 134.0, 111.5, 0.95),
        prop("driftwood_camp_pile", "driftwood_log", 135.5, 115.2, 1.05, True),
        prop("boathouse_camp", "boathouse_shed", 114.8, 112.4, 0.90, True),
        prop("forge_awning_camp", "forge_awning", 119.5, 129.0, 0.92),
        prop("fanal_nolwenn", "fanal", 145.5, 102.0, 1.12),
        prop("hearth_camp", "hearth_fire", 128.0, 122.0, 1.05),
        # Low driftwood campfires / braziers replacing urban wrought-iron street_lanterns
        prop("brazier_pier_ph", "hearth_fire", 109.2, 114.6, 0.68),
        prop("brazier_nolwenn", "hearth_fire", 138.8, 104.8, 0.68),
        prop("anvil_wreck", "forge_anvil", 122.5, 127.8, 0.95),
        prop("woodpile_camp", "woodpile_shed", 139.0, 118.5, 0.90),
        prop("signpost_camp", "signpost_wood", 117.5, 118.2, 0.92),
        prop("barrels_camp_1", "barrels_crates", 120.5, 113.5, 0.92),
        prop("barrels_camp_2", "barrels_crates", 131.0, 124.2, 0.90, True),
        prop("barrels_camp_3", "barrels_crates", 111.8, 122.2, 0.92),
        prop("nets_rack_camp_1", "fishing_nets_rack", 116.0, 122.0, 0.95),
        prop("traps_camp_1", "lobster_traps", 111.5, 114.8, 0.92),
        prop("traps_camp_2", "lobster_traps", 135.5, 122.5, 0.92, True),
        # Pulled skiff_camp_1 cleanly inland (was overhanging NW cliff!) & checked skiff_camp_2 with 8-neighbor land buffer
        prop("skiff_camp_1", "beached_skiff", 123.5, 105.5, 0.90),
        prop("skiff_camp_2", "beached_skiff", 120.5, 138.5, 0.92, True),
        prop("driftwood_spit_1", "driftwood_log", 133.5, 141.0, 1.0),
        prop("driftwood_spit_2", "driftwood_log", 114.5, 140.5, 0.96, True),
        prop("driftwood_camp_w", "driftwood_log", 116.5, 106.8, 0.98),
        prop("boulder_camp_n", "boulder", 129.0, 106.2, 0.95),
        prop("boulder_camp_e", "boulder", 141.5, 115.0, 0.88, True),
        prop("bollard_pen_hir_1", "pier_bollard", 98.5, 116.5, 0.90),
        prop("bollard_pen_hir_2", "pier_bollard", 103.5, 120.5, 0.90),
        prop("bollard_pen_hir_3", "pier_bollard", 100.6, 120.5, 0.88),
        # Rugged windbreak walls hugging the camp wreck
        prop("wall_camp_h1", "stone_wall_h", 137.0, 130.5, 0.95),
        prop("wall_camp_h2", "stone_wall_h", 140.2, 130.5, 0.95),
        prop("wall_camp_v1", "stone_wall_v", 142.5, 124.0, 0.95),
        prop("wall_camp_v2", "stone_wall_v", 142.5, 127.5, 0.95),
        prop("pine_camp_e", "maritime_pine", 144.5, 116.5, 1.0),
        prop("oak_landing_e", "oak", 144.0, 124.5, 0.94, True),
        prop("pine_camp_n", "maritime_pine", 135.5, 98.0, 0.96, True),
        prop("gorse_camp_1", "gorse_bush", 139.5, 112.0, 0.92),
        prop("gorse_camp_2", "gorse_bush", 128.0, 133.5, 0.95, True),
        prop("ferns_camp_1", "coastal_ferns", 141.5, 121.0, 0.92),
        prop("ferns_camp_2", "coastal_ferns", 118.5, 106.0, 0.90, True),
        prop("heather_landing_1", "heather_tuft", 136.5, 116.5, 0.92),
        prop("heather_landing_2", "heather_tuft", 122.0, 134.0, 0.90, True),
        prop("boulder_wreck_w", "boulder", 111.5, 131.5, 0.90),

        # --- East Coastal Isthmus (rugged moor path linking camp -> headland) ---
        prop("cairn_rubble_isthmus", "cairn_rubble", 131.0, 74.0, 0.95),
        prop("crag_isthmus_1", "cliff_crag", 134.0, 82.0, 0.92),
        prop("crag_isthmus_2", "cliff_crag", 124.0, 62.0, 0.90, True),
        prop("pine_isthmus", "maritime_pine", 126.0, 86.0, 0.96),
        prop("gorse_isthmus_1", "gorse_bush", 127.0, 70.0, 0.95),
        prop("gorse_isthmus_2", "gorse_bush", 119.0, 56.0, 0.92, True),
        prop("ferns_isthmus", "coastal_ferns", 122.0, 64.0, 0.90),
        prop("heather_isthmus_1", "heather_tuft", 116.0, 54.0, 0.95),
        prop("boulder_isthmus", "boulder", 112.0, 50.0, 0.90, True),

        # --- West Exposed Tas de Pois Channel (exact dramatic sea-rock chain!) ---
        prop("sea_ambush_buoy", "sea_buoy", float(encounters["pen_hir_sea_ambush"]["x"]), float(encounters["pen_hir_sea_ambush"]["z"]), 1.15),
        prop("salvage_abyss_chest", "salvage_chest", float(sea_salvage["salvage_pen_hir_abyss"]["x"]), float(sea_salvage["salvage_pen_hir_abyss"]["z"]), 1.0),
        prop("sea_arch_tp", "sea_arch", 32.0, 108.0, 1.25),
        prop("sea_needle_tp_1", "sea_needle", 14.0, 92.0, 1.28),
        prop("sea_needle_tp_2", "sea_needle", 26.0, 118.0, 1.16, True),
        prop("sea_needle_tp_3", "sea_needle", 12.0, 132.0, 1.22),
        prop("sea_stack_tp_1", "sea_stack", 18.0, 84.0, 1.32),
        prop("sea_stack_tp_2", "sea_stack", 22.0, 102.0, 1.18),
        prop("sea_stack_tp_3", "sea_stack", 42.0, 122.0, 1.14, True),
        prop("sea_stack_tp_4", "sea_stack", 76.0, 96.0, 1.05),
        prop("sea_stack_tp_5", "sea_stack", 16.0, 148.0, 1.22, True),
        prop("shipwreck_ribs_tp", "shipwreck_ribs", 52.0, 144.0, 1.15),
        prop("cardinal_beacon_tp", "cardinal_beacon", 84.0, 126.0, 1.08),
        prop("reef_cluster_beacon_tp", "reef_cluster", 84.0, 126.0, 1.16),
        prop("reef_cluster_tp_1", "reef_cluster", 20.0, 76.0, 1.1),
        prop("reef_cluster_tp_2", "reef_cluster", 38.0, 116.0, 1.0, True),
        prop("reef_cluster_tp_3", "reef_cluster", 74.0, 100.0, 1.05),
        prop("kelp_bed_tp_1", "kelp_bed", 28.0, 94.0, 1.15),
        prop("kelp_bed_tp_2", "kelp_bed", 52.0, 82.0, 1.1, True),
        prop("kelp_bed_tp_3", "kelp_bed", 70.0, 116.0, 1.12),
        prop("kelp_bed_tp_4", "kelp_bed", 34.0, 142.0, 1.15, True),

        # --- North-Central & NW Sheer Promontory (ruined watchtower + summit seal + stair boulders!) ---
        prop("watchtower_pen_hir", "ruined_watchtower", 94.0, 18.0, 1.08),
        prop("calvaire_promontory", "calvaire_breton", 68.0, 26.5, 0.96),
        prop("dolmen_seal_arch", "dolmen", 46.0, 17.0, 1.20),
        prop("menhir_seal_w", "menhir", 38.0, 23.0, 1.16),
        prop("menhir_seal_e", "menhir", 53.0, 23.0, 1.12, True),
        prop("stele_menhir_gale", "menhir", float(steles["stele_pen_hir_gale"]["x"]), float(steles["stele_pen_hir_gale"]["z"]) - 4.0, 1.05, True),
        prop("cairn_pen_hir_prop", "cairn_intact", float(secrets["cairn_pen_hir"]["x"]), float(secrets["cairn_pen_hir"]["z"]), 1.05),
        prop("spectral_cache_ph_prop", "spectral_cache", float(secrets["spectral_cache_pen_hir"]["x"]), float(secrets["spectral_cache_pen_hir"]["z"]), 0.98),
        prop("cairn_rubble_wayside", "cairn_rubble", 75.5, 25.5, 1.0),
        prop("wall_tower_h", "stone_wall_h", 92.0, 23.0, 0.95),
        # Flanking boulders & dry-stone edges beside switchback stairs
        prop("boulder_ph_stair1_w", "boulder", 69.2, 51.5, 0.85),
        prop("boulder_ph_stair1_e", "boulder", 77.5, 51.5, 0.82, True),
        prop("boulder_ph_stair2_e", "boulder", 85.2, 42.0, 0.85),
        prop("pine_promontory_1", "maritime_pine", 70.0, 16.5, 1.0),
        prop("pine_promontory_2", "maritime_pine", 36.0, 12.5, 0.96, True),
        prop("cypress_promontory", "windswept_cypress", 97.0, 26.5, 0.95),
        prop("oak_promontory_e", "oak", 102.0, 32.0, 0.92),
        prop("crag_promontory_w", "cliff_crag", 22.0, 24.0, 1.05),
        prop("crag_promontory_s", "cliff_crag", 56.0, 42.0, 0.98, True),
        prop("crag_promontory_n", "cliff_crag", 44.0, 11.5, 0.95),
        prop("boulder_promontory_s", "boulder", 54.0, 36.5, 0.96),
        prop("boulder_promontory_e", "boulder", 95.5, 34.0, 0.92, True),
        prop("gorse_summit_1", "gorse_bush", 38.0, 34.0, 0.95),
        prop("gorse_summit_2", "gorse_bush", 66.0, 12.5, 0.92, True),
        prop("gorse_summit_3", "gorse_bush", 84.0, 34.5, 0.95),
        prop("ferns_summit_1", "coastal_ferns", 26.0, 26.0, 0.92),
        prop("ferns_summit_2", "coastal_ferns", 72.0, 32.0, 0.92, True),
        prop("heather_summit_1", "heather_tuft", 42.0, 32.0, 0.95),
        prop("heather_summit_2", "heather_tuft", 74.0, 13.5, 0.92, True),
        prop("heather_summit_3", "heather_tuft", 86.0, 29.0, 0.95),
        prop("brazier_tas_pois_pier", "hearth_fire", 70.5, 57.5, 0.66),
        prop("brazier_watchtower", "hearth_fire", 90.0, 19.8, 0.66),
        prop("bollard_tas_pois_1", "pier_bollard", 71.5, 62.5, 0.90),
        prop("bollard_tas_pois_2", "pier_bollard", 77.2, 66.5, 0.90),
        prop("driftwood_tp_cove", "driftwood_log", 67.5, 56.5, 0.90),
    ]

    # =========================================================================
    # 6. LIGHTS_FX LAYER
    # =========================================================================
    lights_fx_objects: list[dict[str, Any]] = [
        # Warm amber campfires, braziers, fanal, watchtower & buoy beacons
        fx_obj("camp_hearth_light", "hearth", 128.0, 122.0, 15.5, "#ff9138", 1.45, 0.36),
        fx_obj("camp_forge_glow", "hearth", 122.5, 127.8, 9.0, "#ff7c2c", 0.95, 0.32),
        fx_obj("pier_pen_hir_brazier", "hearth", 109.2, 114.6, 11.5, "#ff973e", 1.08, 0.30),
        fx_obj("nolwenn_brazier", "hearth", 138.8, 104.8, 10.5, "#ff973e", 1.0, 0.28),
        fx_obj("fanal_nolwenn_fire", "hearth", 145.5, 102.0, 22.0, "#ffa63f", 1.70, 0.34),
        fx_obj("watchtower_brazier", "hearth", 90.0, 19.8, 11.0, "#ff963c", 1.05, 0.28),
        fx_obj("sea_lane_buoy_glow", "lantern", float(sea_lane_crozon["x"]), float(sea_lane_crozon["z"]), 12.0, "#f6b24d", 1.08, 0.24),
        fx_obj("cardinal_tp_beacon", "lantern", 84.0, 126.0, 9.5, "#f5be5b", 0.90, 0.25),
        fx_obj("sea_ambush_lantern", "lantern", float(encounters["pen_hir_sea_ambush"]["x"]), float(encounters["pen_hir_sea_ambush"]["z"]), 11.5, "#f0a94c", 1.15, 0.28),
        fx_obj("pier_tas_pois_brazier", "hearth", 70.5, 57.5, 10.5, "#ff943a", 0.98, 0.28),

        # Cyan arcane runes across summit & spectral cache
        fx_obj("seal_dolmen_rune", "rune", 46.0, 19.0, 14.0, "#56e3dc", 1.35, 0.24),
        fx_obj("seal_menhir_w_rune", "rune", 38.0, 23.0, 10.0, "#4ed5d6", 1.1, 0.26),
        fx_obj("stele_gale_rune", "rune", float(steles["stele_pen_hir_gale"]["x"]), float(steles["stele_pen_hir_gale"]["z"]) - 2.0, 10.0, "#5ef4ed", 1.15, 0.22),
        fx_obj("spectral_cache_ph_rune", "rune", float(secrets["spectral_cache_pen_hir"]["x"]), float(secrets["spectral_cache_pen_hir"]["z"]), 9.5, "#66efe8", 1.18, 0.30),
        fx_obj("wayside_rune_glow", "rune", float(encounters["pen_hir_wayside_1"]["x"]), float(encounters["pen_hir_wayside_1"]["z"]) - 1.0, 10.0, "#42cad6", 1.0, 0.25),

        # Tas de Pois marine hazards & drifting fog bank (sourced from pen_hir.entities.json!)
        fx_obj(
            "whirlpool_tas_pois_1", "whirlpool",
            float(whirlpool_tp_1["x"]), float(whirlpool_tp_1["z"]),
            float(whirlpool_tp_1["tmjRadius"]),
            whirlpool_tp_1["color"], float(whirlpool_tp_1["intensity"]), float(whirlpool_tp_1["flicker"]),
            {"pullStrength": float(whirlpool_tp_1["pullStrength"])},
        ),
        fx_obj(
            "whirlpool_tas_pois_2", "whirlpool",
            float(whirlpool_tp_2["x"]), float(whirlpool_tp_2["z"]),
            float(whirlpool_tp_2["tmjRadius"]),
            whirlpool_tp_2["color"], float(whirlpool_tp_2["intensity"]), float(whirlpool_tp_2["flicker"]),
            {"pullStrength": float(whirlpool_tp_2["pullStrength"])},
        ),
        fx_obj(
            "fog_bank_pen_hir", "fog_bank",
            float(fog_bank_ph["x"]), float(fog_bank_ph["z"]),
            float(fog_bank_ph["tmjRadius"]),
            fog_bank_ph["color"], float(fog_bank_ph["intensity"]), float(fog_bank_ph["flicker"]),
            {"conceals": fog_bank_ph["conceals"]},
        ),
        fx_obj("reef_tas_pois_1", "reef", 18.0, 84.0, 6.0, "#3b4c54", 1.0, 0.0, {"damage": 1}),
        fx_obj("reef_tas_pois_2", "reef", 22.0, 102.0, 6.0, "#3b4c54", 1.0, 0.0, {"damage": 1}),
        fx_obj("reef_tas_pois_3", "reef", 42.0, 122.0, 6.0, "#3b4c54", 1.0, 0.0, {"damage": 1}),
        fx_obj("reef_tas_pois_4", "reef", 76.0, 96.0, 6.0, "#3b4c54", 1.0, 0.0, {"damage": 1}),
    ]

    land_targets = [
        "spawn_pen_hir", "malo", "nolwenn", "forage_pen_hir_salt",
        "pier_tas_pois", "forage_pen_hir_peat", "forage_pen_hir_heather",
        "cairn_pen_hir", "spectral_cache_pen_hir", "stele_pen_hir_gale",
        "pen_hir_vista", "pen_hir_wayside_1", "pen_hir_seal",
    ]
    report = verify_all(
        ground, elev, decals, props_objects, gameplay_objects,
        groups=[
            ("from_pier_pen_hir", tile_of(float(pier_pen_hir["x"]), float(pier_pen_hir["z"])), land_targets),
            ("from_pier_tas_pois", tile_of(float(pier_tas_pois["x"]), float(pier_tas_pois["z"])), land_targets),
        ],
        water_anchor_names={
            pier_pen_hir["boatStartName"], *exit_zones.keys(),
            *sea_hazards.keys(), *sea_salvage.keys(),
            "reef_tas_pois_1", "reef_tas_pois_2", "reef_tas_pois_3", "reef_tas_pois_4",
            "pen_hir_sea_ambush",
        },
        pier_water_starts=[
            ("pier_pen_hir", tile_of(float(pier_pen_hir["dockX"]), float(pier_pen_hir["dockZ"]))),
            ("pier_tas_pois", tile_of(float(pier_tas_pois["dockX"]), float(pier_tas_pois["dockZ"]))),
        ],
    )

    tmj = {
        "compressionlevel": -1,
        "height": H,
        "infinite": False,
        "layers": [
            {"id": 1, "name": "ground", "type": "tilelayer", "width": W, "height": H, "x": 0, "y": 0, "opacity": 1, "visible": True, "data": ground},
            {"id": 2, "name": "elevation", "type": "tilelayer", "width": W, "height": H, "x": 0, "y": 0, "opacity": 1, "visible": True, "data": elev},
            {"id": 3, "name": "decals", "type": "tilelayer", "width": W, "height": H, "x": 0, "y": 0, "opacity": 1, "visible": True, "data": decals},
            {"id": 4, "name": "props", "type": "objectgroup", "draworder": "topdown", "x": 0, "y": 0, "opacity": 1, "visible": True, "objects": props_objects},
            {"id": 5, "name": "lights_fx", "type": "objectgroup", "draworder": "topdown", "x": 0, "y": 0, "opacity": 1, "visible": True, "objects": lights_fx_objects},
            {"id": 6, "name": "gameplay", "type": "objectgroup", "draworder": "topdown", "x": 0, "y": 0, "opacity": 1, "visible": True, "objects": gameplay_objects},
        ],
        "nextlayerid": 7,
        "nextobjectid": len(props_objects) + len(lights_fx_objects) + len(gameplay_objects) + 1,
        "orientation": "orthogonal",
        "renderorder": "right-down",
        "tiledversion": "1.10.2",
        "tileheight": TILE_PX,
        "tilesets": [
            {
                "firstgid": 1,
                "name": "crozon_coast",
                "image": "../biomes/crozon_coast/tiles_albedo.webp",
                "imagewidth": 1024,
                "imageheight": 512,
                "tilewidth": 128,
                "tileheight": 128,
                "tilecount": 32,
                "columns": 8,
                "spacing": 0,
                "margin": 0,
            }
        ],
        "tilewidth": TILE_PX,
        "type": "map",
        "version": "1.10",
        "width": W,
    }
    return tmj, report


def main() -> None:
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmj, report = build_map()
    OUT_PATH.write_text(json.dumps(tmj, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    size = OUT_PATH.stat().st_size
    ground_used = sorted(set(tmj["layers"][0]["data"]))
    props_used = sorted({next(p["value"] for p in o["properties"] if p["name"] == "propId") for o in tmj["layers"][3]["objects"]})
    print(
        f"Wrote {OUT_PATH} ({size:,} bytes) — {W}x{H}x{TILE_PX}m, {len(tmj['layers'])} layers, "
        f"{len(tmj['layers'][3]['objects'])} props ({len(props_used)} distinct), "
        f"{len(tmj['layers'][4]['objects'])} lights_fx, "
        f"{len(tmj['layers'][5]['objects'])} gameplay anchors"
    )
    print(f"Ground GIDs used ({len(ground_used)}): {ground_used}")
    print(f"Assertions PASSED: {json.dumps(report)}")


if __name__ == "__main__":
    main()
