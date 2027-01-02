#!/usr/bin/env python3
"""
Generate the living-world HD-2D Tiled map public/maps/crozon_rade.tmj (80x80 tiles x 2m = 160x160m).

Layers (exact 6):
  1. ground     (tilelayer)    - GIDs 1..32 matching tiles_meta.json
  2. elevation  (tilelayer)    - integer values 0..4 (0=sea, 1=shore/pier, 2=hamlet/island, 3=slope, 4=cliff top)
  3. decals     (tilelayer)    - 0=empty, subtle overlays/variants
  4. props      (objectgroup)  - oblique BD props (18 base + 36 extended = 54 allowed propIds)
  5. lights_fx  (objectgroup)  - lantern, hearth, rune, whirlpool, fog_bank, reef
  6. gameplay   (objectgroup)  - world coordinates where 1 px == 1 world meter (tilewidth=2)

Reproducible fixed seed with strict programmatic assertions:
  - Every ground GID in 1..32, decal GID in 0..32
  - Every propId in exact 18+36 allowed set
  - Solid-prop-aware BFS walkability (|de| <= 1, elev >= 1) matching runtime SOLID_PROP_RADII
  - Zero gameplay anchors inside solid prop colliders
  - Zero land anchors sitting below an adjacent higher cliff skirt (except intentionally adjacent stair tiles)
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
ENTITIES_PATH = REPO_ROOT / "data" / "world" / "crozon_rade.entities.json"
OUT_PATH = REPO_ROOT / "public" / "maps" / "crozon_rade.tmj"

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


def coastal_lobe(tx: float, ty: float, cx: float, cy: float, rx: float, ry: float, phase: float, a1: float = 0.14, a2: float = 0.08, a3: float = 0.05) -> float:
    dx = (tx - cx) / rx
    dy = (ty - cy) / ry
    ang = math.atan2(dy, dx)
    wobble = 1.0 + a1 * math.sin(ang * 3.0 + phase) + a2 * math.cos(ang * 5.0 - phase * 1.4) + a3 * math.sin(ang * 7.0 + phase * 0.7)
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
    # 1. GID ranges
    for i in range(W * H):
        assert 1 <= ground[i] <= 32, f"Invalid ground GID {ground[i]} at idx {i}"
        assert 0 <= decals[i] <= 32, f"Invalid decal GID {decals[i]} at idx {i}"
        assert 0 <= elev[i] <= 4, f"Invalid elev {elev[i]} at idx {i}"

    # 2. Prop IDs, land/slope checks & strict 8-neighbor land buffer on every beached_skiff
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

    # 3. Gameplay anchors vs building AABBs AND solid prop circles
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

    # 4. Walkable BFS blocking ALL building AABBs AND solid prop circles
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

    # 5. No land anchor sits below an adjacent higher cliff skirt (allow flush stair/slope neighbors)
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

    # 6. Water anchors sit on elev == 0 and are sea-BFS navigable from pier docks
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

    # 7. Pairwise building AABB separation (no overlapping walls, generous alley gap)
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
    rng = random.Random(13470826)

    ground = [GID_OCEAN] * (W * H)
    elev = [0] * (W * H)
    decals = [0] * (W * H)

    # Organic sea-foam pattern across Rade de Crozon
    for ty in range(H):
        for tx in range(W):
            r = rng.random()
            if r < 0.22:
                ground[idx(tx, ty)] = GID_OCEAN_FOAM
            elif r < 0.29:
                decals[idx(tx, ty)] = GID_OCEAN_FOAM

    # =========================================================================
    # 1. SW SHORE — Havre de Ker-Ys (elev 1..2, dense Breton fishing port!)
    #    World x in [4..60], z in [94..154] -> tx in [2..30], ty in [47..77]
    # =========================================================================
    for ty in range(44, 79):
        for tx in range(1, 32):
            d = coastal_lobe(tx, ty, 13.8, 63.5, 16.0, 16.5, phase=0.4, a1=0.13, a2=0.07, a3=0.05)
            # Gentle cove notch just north of pier (x~56..60, z~100..108)
            cove_dist = ((tx - 29.6) / 3.8) ** 2 + ((ty - 51.0) / 3.8) ** 2
            if d <= 1.0 and cove_dist > 1.0:
                if d > 0.84:
                    g = rng.choice([GID_SHINGLE_PEBBLES, GID_TIDAL_POOLS, GID_WET_SAND]) if ty >= 52 else GID_CLIFF_WET_KELP
                    dec = GID_SAND_SHELLS if (g == GID_WET_SAND and rng.random() < 0.3) else 0
                else:
                    g = GID_WET_SAND if rng.random() < 0.58 else GID_SHINGLE_PEBBLES
                    dec = GID_SAND_SHELLS if rng.random() < 0.22 else 0
                set_tile(ground, elev, decals, tx, ty, g, 1, dec)

    # Ensure hamlet north headland reaches fisherman_tall_n2/cottage (51.5, 101.5), skiff_north_cove (49.4, 106.4) & soazig (54, 108)
    for ty in range(48, 56):
        for tx in range(21, 29):
            if ((tx - 25.0) / 4.6) ** 2 + ((ty - 52.0) / 4.4) ** 2 <= 1.08:
                set_tile(ground, elev, decals, tx, ty, GID_COASTAL_GRASS if fbm2(tx * 0.35, ty * 0.35, 19) < 0.58 else GID_GORSE_MOOR, 2, 0)

    # South-east shingle cove backing for skiff_slipway (57.2, 138.6) -> tile (28, 69) with 8-neighbor flat elev=1 buffer
    paint_organic_patch(
        ground, elev, decals, 28.0, 69.0, 2.8, 2.4,
        lambda tx, ty, r: (GID_SHINGLE_PEBBLES if r > 0.45 else GID_WET_SAND, 0),
        target_elev=1, seed=41, warp=0.16,
    )

    # Elevated hamlet terrace (elev 2) — organic noise-warped coastal turf (zero boxy rectangle!)
    for ty in range(47, 76):
        for tx in range(3, 27):
            d = coastal_lobe(tx, ty, 14.0, 62.6, 13.0, 13.8, phase=0.4, a1=0.10, a2=0.06, a3=0.04)
            n = (fbm2(tx * 0.25, ty * 0.25, 23) - 0.5) * 0.16
            if d + n <= 1.0:
                nv = fbm2(tx * 0.3, ty * 0.3, 29)
                if nv < 0.44:
                    g = GID_COASTAL_GRASS
                elif nv < 0.68:
                    g = GID_HEATHER
                elif nv < 0.87:
                    g = GID_GORSE_MOOR
                else:
                    g = GID_HEATHER_BLOOM
                dec = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.16) else 0
                set_tile(ground, elev, decals, tx, ty, g, 2, dec)

    # Organic core hamlet elevation floor covering buildings/orchard smoothly
    paint_organic_patch(
        ground, elev, decals, 15.2, 62.2, 11.4, 11.6,
        lambda tx, ty, r: (GID_COASTAL_GRASS if fbm2(tx * 0.32, ty * 0.32, 37) < 0.65 else GID_GORSE_MOOR, 0),
        target_elev=2, seed=43, warp=0.14,
    )

    # Guarantee forage_heather_ker_ys (14,106)=(7,53) and forage_apples_ker_ys (28,144)=(14,72) stay flat elev=2
    paint_organic_patch(
        ground, elev, decals, 7.0, 53.0, 2.8, 2.6,
        lambda tx, ty, r: (GID_HEATHER_BLOOM if (tx + ty) % 3 == 0 else GID_GORSE_MOOR, 0),
        target_elev=2, seed=47, warp=0.22,
    )
    paint_organic_patch(
        ground, elev, decals, 14.0, 72.0, 3.3, 2.6,
        lambda tx, ty, r: (GID_COASTAL_GRASS if fbm2(tx * 0.4, ty * 0.4, 51) < 0.72 else GID_HEATHER, 0),
        target_elev=2, seed=53, warp=0.20,
    )

    # Organic Quarter 1: Placette du Puits & Calvaire around spawn_ker_ys (34, 122) -> tile (17, 61)
    paint_organic_patch(
        ground, elev, decals, 16.5, 61.0, 4.4, 3.8,
        lambda tx, ty, r: (GID_COBBLE_PLAZA if r < 0.66 else GID_COBBLE_ALLEY, GID_COBBLE_MOSS if (r > 0.52 and rng.random() < 0.25) else 0),
        target_elev=2, seed=59, warp=0.24, require_elev=2,
    )

    # Organic Quarter 2: Tavern courtyard apron around (24, 114) -> tile (12, 57)
    paint_organic_patch(
        ground, elev, decals, 12.6, 56.8, 4.2, 2.7,
        lambda tx, ty, r: (GID_COBBLE_PLAZA if r < 0.58 else GID_COBBLE, 0),
        target_elev=2, seed=61, warp=0.26, require_elev=2,
    )

    # Organic Quarter 3: Quai promenade along east rim (gentle irregular cobble band, zero vertical seam!)
    for ty in range(52, 68):
        for tx in range(21, 27):
            if elev[idx(tx, ty)] != 2:
                continue
            n = fbm2(tx * 0.45, ty * 0.45, 67)
            if tx >= 26:
                set_tile(ground, elev, decals, tx, ty, GID_QUAY_GRANITE, 2, 0)
            elif tx >= 22 + (n - 0.5) * 2.2:
                g = GID_COBBLE_ALLEY if n < 0.58 else GID_COBBLE
                set_tile(ground, elev, decals, tx, ty, g, 2, GID_COBBLE_MOSS if (n > 0.72 and rng.random() < 0.35) else 0)

    # Ensure north terrace around soazig (54,108)=(27,54) and east quay around corentin (52,128)=(26,64) stay flat elev=2
    for ty in range(52, 57):
        for tx in range(25, 29):
            set_tile(ground, elev, decals, tx, ty, GID_COBBLE if tx <= 27 else GID_QUAY_GRANITE, 2, 0)
    for ty in range(62, 67):
        for tx in range(24, 28):
            set_tile(ground, elev, decals, tx, ty, GID_QUAY_GRANITE if tx >= 26 else GID_COBBLE, 2, 0)

    # Directed foot-traffic wear paths connecting Hamlet landmarks organically!
    # Tavern -> Well -> Spawn -> Fish Stall -> Pier stairs
    paint_wear_path(
        ground, elev, decals,
        [(24.0, 114.0), (30.2, 120.2), (34.0, 122.0), (45.2, 120.2), (52.0, 115.0)],
        half_width_tiles=1.9, primary_gid=GID_COBBLE_PLAZA, edge_gid=GID_COBBLE_ALLEY, seed=71, only_elev=2,
    )
    # Well -> North coastal lane -> Soazig
    paint_wear_path(
        ground, elev, decals,
        [(30.2, 120.2), (37.0, 113.0), (44.0, 108.0), (54.0, 108.0)],
        half_width_tiles=1.4, primary_gid=GID_COBBLE_ALLEY, edge_gid=GID_PACKED_LANE, seed=73, only_elev=2,
    )
    # Spawn -> Forge -> South cottages (cobble/moss edge avoids diagonal packed-lane streaking in 07)
    paint_wear_path(
        ground, elev, decals,
        [(34.0, 122.0), (24.0, 126.0), (18.0, 132.0), (16.5, 138.0)],
        half_width_tiles=1.35, primary_gid=GID_COBBLE_ALLEY, edge_gid=GID_COBBLE_MOSS, seed=79, only_elev=2,
    )
    # Spawn -> Katell hearth -> Kitchen garden / Orchard
    paint_wear_path(
        ground, elev, decals,
        [(34.0, 122.0), (37.5, 129.0), (40.0, 134.0), (34.0, 138.0), (28.0, 144.0)],
        half_width_tiles=1.35, primary_gid=GID_PACKED_LANE, edge_gid=GID_COBBLE_MOSS, seed=83, only_elev=2,
    )
    # Katell -> Corentin / South quay
    paint_wear_path(
        ground, elev, decals,
        [(40.0, 134.0), (48.0, 129.0), (52.0, 128.0)],
        half_width_tiles=1.35, primary_gid=GID_COBBLE_ALLEY, edge_gid=GID_PACKED_LANE, seed=89, only_elev=2,
    )
    # Re-stamp granite quay rim along east edge so wear path doesn't replace quay edge blocks
    for ty in range(52, 68):
        if elev[idx(26, ty)] == 2:
            set_tile(ground, elev, decals, 26, ty, GID_QUAY_GRANITE, 2, 0)

    # Organic kitchen garden & orchard soil beds (no hard brown rectangles!)
    paint_organic_patch(
        ground, elev, decals, 18.2, 70.2, 2.2, 1.9,
        lambda tx, ty, r: (GID_GARDEN_SOIL if r < 0.85 else GID_COASTAL_GRASS, 0),
        target_elev=2, seed=91, warp=0.22, require_elev=2,
    )
    paint_organic_patch(
        ground, elev, decals, 12.6, 71.2, 2.1, 1.6,
        lambda tx, ty, r: (GID_GARDEN_SOIL if r < 0.85 else GID_COASTAL_GRASS, 0),
        target_elev=2, seed=97, warp=0.22, require_elev=2,
    )

    # East apron below quay (tx=27..30, ty=55..69) foreshore pebbles & tidal pools
    for ty in range(55, 70):
        for tx in range(28, 31):
            g = GID_TIDAL_POOLS if (tx >= 29 and ty % 3 == 0) else GID_SHINGLE_PEBBLES if rng.random() < 0.65 else GID_WET_SAND
            set_tile(ground, elev, decals, tx, ty, g, 1, 0)
    for ty in range(57, 67):
        set_tile(ground, elev, decals, 27, ty, GID_SHINGLE_PEBBLES if ty > 62 else GID_QUAY_GRANITE, 1, 0)
    # Smooth stone stairs descending quay (elev=2 -> elev=1) into pier_ker_ys!
    for ty in (57, 58):
        set_tile(ground, elev, decals, 26, ty, GID_STAIRS_EW, 2, 0)
        set_tile(ground, elev, decals, 27, ty, GID_STAIRS_EW, 1, 0)
    # Main pier_ker_ys extending straight east (elev 1, pier_planks & timber_deck)
    for tx in range(28, 34):
        for ty in (57, 58):
            g = GID_PIER_ROPE if (tx in (30, 33) and ty == 57) else (GID_PIER if tx % 2 == 0 else GID_TIMBER_DECK)
            set_tile(ground, elev, decals, tx, ty, g, 1, 0)
    # Unobstructed stone boat slipway (south of main pier, x=54..60, z=120..124)
    for ty in (60, 61):
        set_tile(ground, elev, decals, 27, ty, GID_SLIPWAY_COBBLE, 1, 0)
        set_tile(ground, elev, decals, 28, ty, GID_SLIPWAY_COBBLE, 1, 0)
        set_tile(ground, elev, decals, 29, ty, GID_SLIPWAY_COBBLE, 1, 0)
        set_tile(ground, elev, decals, 30, ty, GID_OCEAN, 0, GID_OCEAN_FOAM)
        set_tile(ground, elev, decals, 31, ty, GID_OCEAN, 0, 0)
    # Keep corentin (52,128)=(26,64) flat with zero higher neighbor
    for ty in (63, 64, 65):
        set_tile(ground, elev, decals, 27, ty, GID_QUAY_GRANITE, 2, 0)
    # Guarantee full 8-neighbor flat elev=1 non-slope land around skiff_slipway (57.2, 138.6) -> tile (28, 69)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            tx, ty = 28 + dx, 69 + dy
            if elev[idx(tx, ty)] != 1 or ground[idx(tx, ty)] in SLOPE_GIDS:
                set_tile(ground, elev, decals, tx, ty, GID_SHINGLE_PEBBLES, 1, 0)
    # Secondary small timber boat jetty at z=132..136 (ty=66..67)
    for tx in (28, 29, 30, 31):
        for ty in (66, 67):
            set_tile(ground, elev, decals, tx, ty, GID_TIMBER_DECK, 1, 0)
    set_tile(ground, elev, decals, 27, 66, GID_STAIRS_EW, 1, 0)
    set_tile(ground, elev, decals, 27, 67, GID_STAIRS_EW, 1, 0)
    # Keep surrounding berth cleanly open water around pier_ker_ys (62,116)=(31,58) and dock (70,116)=(35,58)
    for tx in range(34, 38):
        for ty in range(55, 62):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if tx == 34 else 0)
    for tx in range(30, 34):
        for ty in (55, 56, 59):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, 0)
    for tx in range(32, 35):
        for ty in (65, 66, 67, 68):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if tx == 32 else 0)

    # =========================================================================
    # 2. NE ISLAND — Îlot de la Chapelle (elev 1..2, pale grass & granite slabs!)
    #    World x in [96..152], z in [12..68] -> tx in [48..76], ty in [6..34]
    # =========================================================================
    for ty in range(5, 36):
        for tx in range(46, 77):
            d = coastal_lobe(tx, ty, 61.5, 21.0, 14.0, 13.4, phase=1.7, a1=0.14, a2=0.09, a3=0.05)
            if d <= 1.0:
                if d > 0.80:
                    g = GID_CLIFF_WET_KELP if (ty < 20 or tx > 68) else (GID_SHINGLE_PEBBLES if rng.random() < 0.65 else GID_TIDAL_POOLS)
                    dec = GID_CLIFF_LICHEN if g == GID_CLIFF_WET_KELP and rng.random() < 0.3 else 0
                else:
                    g = GID_WET_SAND if rng.random() < 0.55 else GID_SHINGLE_PEBBLES
                    dec = GID_SAND_SHELLS if rng.random() < 0.25 else 0
                set_tile(ground, elev, decals, tx, ty, g, 1, dec)

    for ty in range(8, 32):
        for tx in range(51, 72):
            d = coastal_lobe(tx, ty, 61.5, 20.6, 10.8, 10.4, phase=1.7, a1=0.12, a2=0.07, a3=0.04)
            if d <= 0.98:
                nv = fbm2(tx * 0.34, ty * 0.34, 103)
                g = GID_COASTAL_GRASS if nv < 0.58 else (GID_HEATHER if nv < 0.82 else GID_GORSE_MOOR)
                dec = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.18) else 0
                set_tile(ground, elev, decals, tx, ty, g, 2, dec)

    # Organic pale coastal grass buffer for chapel_yann (62,17), fanal_gwenola (69,26), spectral_cache (55,13), cove_boat (52,24)
    paint_organic_patch(
        ground, elev, decals, 60.5, 16.5, 7.2, 5.2,
        lambda tx, ty, r: (GID_COASTAL_GRASS if fbm2(tx * 0.36, ty * 0.36, 107) < 0.7 else GID_HEATHER, 0),
        target_elev=2, seed=109, warp=0.16,
    )
    paint_organic_patch(
        ground, elev, decals, 68.2, 25.0, 3.8, 3.6,
        lambda tx, ty, r: (GID_COASTAL_GRASS if fbm2(tx * 0.4, ty * 0.4, 113) < 0.65 else GID_GORSE_MOOR, 0),
        target_elev=2, seed=115, warp=0.18,
    )
    paint_organic_patch(
        ground, elev, decals, 53.5, 24.0, 3.6, 3.2,
        lambda tx, ty, r: (GID_COASTAL_GRASS if r > 0.58 else GID_PACKED_LANE, 0),
        target_elev=2, seed=117, warp=0.22,
    )

    # Organic weathered granite slabs around chapel door (NO green-blue square or blocky landing plaza!)
    paint_organic_patch(
        ground, elev, decals, 62.0, 17.0, 3.2, 2.3,
        lambda tx, ty, r: (GID_RUBBLE if (r > 0.68 and fbm2(tx * 0.7, ty * 0.7, 121) > 0.45) else GID_COBBLE_MOSS, 0),
        target_elev=2, seed=123, warp=0.30, require_elev=2,
    )
    # Scattered ancient megalithic flagstones around spectral_cache (55,13) blended into pale grass
    for ty in range(11, 16):
        for tx in range(53, 58):
            if elev[idx(tx, ty)] == 2:
                d = math.hypot(tx - 55.0, ty - 13.0)
                if d + (fbm2(tx * 0.6, ty * 0.6, 127) - 0.5) * 1.4 <= 1.9:
                    set_tile(ground, elev, decals, tx, ty, GID_RUBBLE_RUNE if (tx, ty) == (55, 13) else GID_RUBBLE, 2, 0)

    # Winding worn coastal trail: landing (104,48) -> chapel (124,34) -> fanal (138,52) and spur -> cache (110,26)
    paint_wear_path(
        ground, elev, decals,
        [(101.0, 48.0), (112.0, 41.0), (120.0, 35.0), (124.0, 34.0), (132.0, 42.0), (138.0, 52.0)],
        half_width_tiles=1.3, primary_gid=GID_PACKED_LANE, edge_gid=GID_RUBBLE, seed=131, only_elev=2,
    )
    paint_wear_path(
        ground, elev, decals,
        [(112.0, 41.0), (111.0, 32.0), (110.0, 26.0)],
        half_width_tiles=1.05, primary_gid=GID_PACKED_LANE, edge_gid=GID_COASTAL_GRASS, seed=137, only_elev=2,
    )

    # Ensure 8-neighbor non-slope land buffer around skiff_chapel_cove (110.5, 50.5) -> tile (55, 25)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            tx, ty = 55 + dx, 25 + dy
            if elev[idx(tx, ty)] == 0 or ground[idx(tx, ty)] in SLOPE_GIDS:
                set_tile(ground, elev, decals, tx, ty, GID_WET_SAND, 1, 0)

    # Chapel quay landing & smooth stone stairs (elev 1 -> 2)
    for ty in range(22, 27):
        for tx in range(48, 51):
            set_tile(ground, elev, decals, tx, ty, GID_QUAY_GRANITE, 1, 0)
    for ty in (23, 24, 25):
        set_tile(ground, elev, decals, 49, ty, GID_STAIRS_EW, 1, 0)
        set_tile(ground, elev, decals, 50, ty, GID_STAIRS_EW, 2, 0)
    # pier_chapel extending west into bay (elev 1)
    for tx in range(42, 49):
        for ty in (23, 24, 25):
            if ty == 25 and tx < 45:
                continue
            g = GID_PIER_ROPE if (tx == 42 and ty == 23) else (GID_PIER if tx % 2 == 0 else GID_TIMBER_DECK)
            set_tile(ground, elev, decals, tx, ty, g, 1, 0)
    # Keep water berth west of pier_chapel wide open
    for tx in range(38, 42):
        for ty in range(21, 28):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if tx == 41 else 0)

    # =========================================================================
    # 3. NW BLUFF — Promontoire du Menhir & Dolmen (organic crags & gorse moor!)
    #    World x in [6..64], z in [6..66] -> tx in [3..32], ty in [3..33]
    # =========================================================================
    for ty in range(3, 35):
        for tx in range(3, 33):
            d = coastal_lobe(tx, ty, 16.5, 18.0, 14.5, 14.2, phase=2.9, a1=0.12, a2=0.07, a3=0.04)
            if d <= 1.0:
                g = GID_SHINGLE_PEBBLES if ty >= 26 else (GID_CLIFF_WET_KELP if d > 0.85 else GID_CLIFF_STRATA)
                dec = GID_SAND_SHELLS if (g == GID_SHINGLE_PEBBLES and rng.random() < 0.25) else 0
                set_tile(ground, elev, decals, tx, ty, g, 1, dec)

    # Terrace elev 2 (lower bluff bench — reaches forage_peat_menhir (18,48)=(9,24))
    for ty in range(4, 29):
        for tx in range(4, 29):
            d = coastal_lobe(tx, ty, 15.2, 16.8, 12.2, 11.8, phase=2.9, a1=0.10, a2=0.06, a3=0.04)
            if d <= 0.98:
                nv = fbm2(tx * 0.33, ty * 0.33, 149)
                g = GID_GORSE_MOOR if nv < 0.50 else (GID_HEATHER if nv < 0.80 else GID_RUBBLE)
                set_tile(ground, elev, decals, tx, ty, g, 2, GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.14) else 0)

    # Mid cliff slope ring elev 3
    for ty in range(4, 24):
        for tx in range(4, 27):
            d = coastal_lobe(tx, ty, 15.2, 13.8, 10.6, 9.6, phase=2.6, a1=0.09, a2=0.05, a3=0.03)
            if d <= 0.98:
                nv = fbm2(tx * 0.36, ty * 0.36, 151)
                g = GID_CLIFF_STRATA if nv < 0.36 else (GID_GORSE_MOOR if nv < 0.72 else GID_RUBBLE)
                set_tile(ground, elev, decals, tx, ty, g, 3, GID_CLIFF_LICHEN if (g == GID_CLIFF_STRATA and rng.random() < 0.25) else 0)

    # Organic sculpted summit plateau elev 4 (NO boxy rectangle!)
    for ty in range(4, 20):
        for tx in range(4, 27):
            d = coastal_lobe(tx, ty, 15.5, 12.6, 10.8, 6.2, phase=3.1, a1=0.10, a2=0.06, a3=0.04)
            n = (fbm2(tx * 0.3, ty * 0.3, 157) - 0.5) * 0.14
            if d + n <= 1.0:
                nv = fbm2(tx * 0.38, ty * 0.38, 163)
                g = GID_HEATHER_BLOOM if nv < 0.30 else (GID_GORSE_MOOR if nv < 0.66 else GID_HEATHER)
                set_tile(ground, elev, decals, tx, ty, g, 4, 0)

    # Ensure ALL summit anchors sit cleanly inside flat elev=4 moor (organic rounded lobes)
    for ax, ay, arx, ary in [
        (8.0, 10.0, 2.2, 2.2),   # cliff_menhir_vista (16,20)
        (9.0, 14.0, 2.4, 2.4),   # cairn_menhir (18,28)
        (14.0, 11.0, 2.8, 2.6),  # menhir_ritual (28,22)
        (21.0, 18.0, 2.4, 2.1),  # skirmish_dolmen (42,36)
        (24.0, 11.0, 2.6, 2.4),  # boss_sonneur (48,22)
    ]:
        paint_organic_patch(
            ground, elev, decals, ax, ay, arx, ary,
            lambda tx, ty, r: (GID_HEATHER if fbm2(tx * 0.45, ty * 0.45, 167) < 0.55 else GID_GORSE_MOOR, 0),
            target_elev=4, seed=173, warp=0.14,
        )
    # Connect summit anchors organically on elev=4 so skirmish_dolmen connects smoothly to main plateau
    paint_organic_patch(
        ground, elev, decals, 19.5, 14.5, 5.2, 3.6,
        lambda tx, ty, r: (GID_GORSE_MOOR if fbm2(tx * 0.42, ty * 0.42, 179) < 0.55 else GID_HEATHER_BLOOM, 0),
        target_elev=4, seed=181, warp=0.16,
    )

    # Replace blue rectangular paving with scattered ancient megalithic flagstones & ritual wear trail!
    paint_wear_path(
        ground, elev, decals,
        [(33.0, 34.0), (28.0, 24.0), (18.0, 28.0), (16.0, 20.0)],
        half_width_tiles=1.2, primary_gid=GID_PACKED_LANE, edge_gid=GID_GORSE_MOOR, seed=191, only_elev=4,
    )
    paint_wear_path(
        ground, elev, decals,
        [(28.0, 24.0), (36.0, 26.0), (42.0, 34.0), (46.0, 26.0), (48.0, 22.0)],
        half_width_tiles=1.2, primary_gid=GID_RUBBLE, edge_gid=GID_GORSE_MOOR, seed=193, only_elev=4,
    )
    # Scattered individual ancient flagstones right around Menhir (14,9..11) and Dolmen (22,16)
    for (fx, fy, rune) in [
        (14, 11, True), (13, 10, False), (15, 10, False), (14, 9, False), (12, 11, False),
        (16, 11, False), (15, 12, False), (13, 12, False),
        (21, 16, True), (22, 16, False), (22, 15, False), (23, 16, False), (20, 17, False),
        (24, 11, True), (23, 12, False), (25, 11, False), (9, 13, False), (10, 14, False),
    ]:
        if elev[idx(fx, fy)] == 4:
            set_tile(ground, elev, decals, fx, fy, GID_RUBBLE_RUNE if rune else GID_ANCIENT_PAVING, 4, 0)

    # Organic peat patch around forage_peat_menhir (18,48)=(9,24) at elev=2 cleanly away from elev=3
    paint_organic_patch(
        ground, elev, decals, 9.0, 24.0, 2.8, 2.2,
        lambda tx, ty, r: (GID_PEAT_PUDDLE if (tx, ty) == (9, 24) else GID_PEAT, 0),
        target_elev=2, seed=197, warp=0.22,
    )
    for tx in range(7, 12):
        set_tile(ground, elev, decals, tx, 23, GID_PEAT, 2, 0)
        set_tile(ground, elev, decals, tx, 22, GID_RUBBLE, 2, 0)
        set_tile(ground, elev, decals, tx, 21, GID_CLIFF_STRATA, 3, 0)

    # Explicit walkable carved stone switchback staircase from pier_menhir (60,56)=(30,28) -> elev 1->2->3->4!
    for ty in range(27, 30):
        for tx in range(28, 32):
            set_tile(ground, elev, decals, tx, ty, GID_PIER, 1, 0)
    set_tile(ground, elev, decals, 31, 27, GID_PIER_ROPE, 1, 0)
    set_tile(ground, elev, decals, 30, 29, GID_TIMBER_DECK, 1, 0)
    set_tile(ground, elev, decals, 29, 28, GID_TIMBER_DECK, 1, 0)
    # Landing quay terrace (elev 1) — includes forage_salt_menhir (52,58)=(26,29) cleanly buffered from elev=2!
    paint_organic_patch(
        ground, elev, decals, 25.8, 29.0, 2.5, 2.4,
        lambda tx, ty, r: (GID_SHINGLE_PEBBLES if r > 0.6 else GID_WET_SAND, 0),
        target_elev=1, seed=199, warp=0.16,
    )
    for ty in (27, 28):
        for tx in range(24, 28):
            set_tile(ground, elev, decals, tx, ty, GID_QUAY_GRANITE, 1, 0)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            set_tile(ground, elev, decals, 26 + dx, 29 + dy, GID_WET_SAND if dy >= 0 else GID_QUAY_GRANITE, 1, 0)
    # Flight 1 (elev 1 -> 2, stone_stairs_ew going West along ty=26..27)
    for ty in (26, 27):
        set_tile(ground, elev, decals, 23, ty, GID_STAIRS_EW, 1, 0)
        set_tile(ground, elev, decals, 22, ty, GID_STAIRS_EW, 2, 0)
    # Mid switchback bench (elev 2, organic worn path toward peat & north to Flight 2)
    paint_organic_patch(
        ground, elev, decals, 19.0, 26.0, 3.0, 1.8,
        lambda tx, ty, r: (GID_PACKED_LANE if r < 0.72 else GID_RUBBLE, 0),
        target_elev=2, seed=211, warp=0.20,
    )
    for tx in range(12, 18):
        set_tile(ground, elev, decals, tx, 25, GID_PACKED_LANE, 2, 0)
        set_tile(ground, elev, decals, tx, 24, GID_PACKED_LANE, 2, 0)
    # Flight 2 (elev 2 -> 3, stone_stairs_ns going North along tx=18..19)
    for tx in (18, 19):
        set_tile(ground, elev, decals, tx, 24, GID_STAIRS_NS, 2, 0)
        set_tile(ground, elev, decals, tx, 23, GID_STAIRS_NS, 3, 0)
    # Upper switchback bench (elev 3, organic worn bench)
    paint_organic_patch(
        ground, elev, decals, 18.2, 20.6, 2.8, 2.0,
        lambda tx, ty, r: (GID_PACKED_LANE if r < 0.70 else GID_RUBBLE, 0),
        target_elev=3, seed=223, warp=0.22,
    )
    # Keep ws_crozon_moor (24,40)=(12,20) and secret_stones_crozon triad (36,40)=(18,20) cleanly on elev=3 with zero higher cliff skirt
    set_tile(ground, elev, decals, 12, 19, GID_GORSE_MOOR, 3, 0)
    set_tile(ground, elev, decals, 13, 19, GID_GORSE_MOOR, 3, 0)
    set_tile(ground, elev, decals, 16, 19, GID_PACKED_LANE, 3, 0)
    # Flight 3 (elev 3 -> 4, stone_stairs_ns going North along tx=16..17 into summit!)
    for tx in (16, 17):
        set_tile(ground, elev, decals, tx, 18, GID_STAIRS_NS, 3, 0)
        set_tile(ground, elev, decals, tx, 17, GID_STAIRS_NS, 4, 0)

    # Clear approach water east of pier_menhir (60,56)=(30,28) and dock (66,56)=(33,28)
    for tx in range(32, 36):
        for ty in range(25, 32):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if tx == 32 else 0)

    anchors = entities["anchors"]
    encounters = entities["encounters"]
    steles = entities["steles"]
    forage_nodes = entities["forageNodes"]
    secrets = entities["secrets"]
    sea_salvage = entities["seaSalvage"]
    sea_hazards = entities["seaHazards"]
    sea_guardian_buoy = entities["seaGuardianBuoy"]
    exit_zones = entities["exitZones"]
    piers = entities["piers"]
    npcs = entities["npcs"]

    # =========================================================================
    # 4. PROPS LAYER (~158 hand-composed props across all 4 zones)
    # =========================================================================
    props_objects: list[dict[str, Any]] = [
        # --- HAVRE DE KER-YS: 16 DENSE BRETON BUILDINGS (varied silhouettes, open slipway sightline!) ---
        prop("tavern_ancre_ys", "tavern", 24.0, 108.0, 1.0),
        prop("longere_north_w", "longere_slate", 35.0, 106.0, 0.95),
        prop("fisherman_tall_n1", "fisherman_house_tall", 44.5, 105.0, 0.96, True),
        # Replace cloned twin fisherman_house_tall with cottage_gable (fixes 05!)
        prop("fisherman_tall_n2", "cottage_gable", 51.5, 101.5, 0.92),
        prop("cottage_gable_nw", "cottage_gable", 15.5, 113.0, 0.90, True),
        prop("fisherman_tall_quay", "fisherman_house_tall", 40.5, 111.5, 0.92),
        prop("boathouse_quay_n", "boathouse_shed", 47.6, 110.2, 0.88, True),
        # Move boathouse_slipway south of slipway & soazig path so sightline street->fish stall->slipway->sea is open (fixes 06!)
        prop("boathouse_slipway", "boathouse_shed", 49.6, 134.0, 0.88),
        prop("cottage_west_alley", "cottage", 13.5, 122.0, 0.90, True),
        prop("forge_awning_erwan", "forge_awning", 15.0, 127.0, 0.92),
        prop("cottage_forge_s", "cottage_gable", 14.5, 136.5, 0.90),
        prop("longere_square_s", "longere_slate", 28.0, 128.0, 0.94, True),
        prop("cottage_katell", "cottage_gable", 42.0, 129.0, 0.92),
        prop("longere_south_e", "longere_slate", 41.6, 139.2, 0.88, True),
        prop("cottage_orchard", "cottage", 32.0, 138.8, 0.88),
        prop("cottage_south_w", "cottage", 21.5, 142.5, 0.86, True),

        # --- Placette du Puits & Calvaire ---
        prop("well_ker_ys", "stone_well", 30.2, 120.2, 0.95),
        prop("calvaire_ker_ys", "calvaire_breton", 36.8, 119.2, 1.0),
        prop("signpost_square", "signpost_wood", 38.0, 123.5, 0.95),
        prop("lantern_square_nw", "street_lantern", 31.8, 117.5, 0.95),
        prop("lantern_square_se", "street_lantern", 37.5, 125.0, 0.95),
        prop("bench_square", "stone_bench_fence", 33.8, 116.5, 0.92),
        prop("cart_square", "village_cart", 26.8, 119.8, 0.92),

        # --- Rue de l'Ancre ---
        prop("clothesline_alley_1", "clothesline_post", 20.5, 116.2, 0.95),
        prop("barrels_tavern_e", "barrels_crates", 28.2, 112.0, 0.95),
        prop("barrels_tavern_w", "barrels_crates", 19.6, 111.5, 0.90, True),
        prop("lantern_tavern_door", "street_lantern", 21.8, 114.2, 0.95),
        prop("lantern_ancre_mid", "street_lantern", 29.8, 113.2, 0.92),
        prop("barrels_longere_n", "barrels_crates", 37.8, 108.8, 0.88),

        # --- Quai & Cale des Pêcheurs (clear slipway sightline + skiffs pulled safely inland!) ---
        prop("fish_stall_quay", "fish_stall", 45.2, 120.2, 0.95),
        prop("nets_rack_pier", "fishing_nets_rack", 47.6, 114.2, 0.95),
        prop("nets_rack_south", "fishing_nets_rack", 47.0, 126.4, 0.95, True),
        prop("traps_quay_n", "lobster_traps", 46.8, 115.8, 0.90),
        prop("traps_quay_s", "lobster_traps", 48.2, 130.6, 0.92, True),
        prop("barrels_quay", "barrels_crates", 48.2, 118.4, 0.90),
        prop("skiff_slipway", "beached_skiff", 57.2, 138.6, 0.94),
        prop("skiff_north_cove", "beached_skiff", 49.4, 106.4, 0.88, True),
        # Separated cleanly from soazig (54, 108)
        prop("lantern_quay_pier", "street_lantern", 49.4, 113.8, 0.95),
        prop("lantern_quay_south", "street_lantern", 51.5, 124.8, 0.92),
        prop("bollard_ker_ys_n1", "pier_bollard", 57.5, 114.8, 0.90),
        prop("bollard_ker_ys_n2", "pier_bollard", 61.5, 114.8, 0.90),
        prop("bollard_ker_ys_s1", "pier_bollard", 65.5, 117.6, 0.92),
        prop("bollard_ker_ys_jetty", "pier_bollard", 62.2, 133.2, 0.88),
        prop("driftwood_quay_s", "driftwood_log", 53.6, 141.6, 0.92),
        prop("driftwood_cove_n", "driftwood_log", 55.0, 101.8, 0.88, True),

        # --- Venelle de la Forge & Clos de Katell (connected dry-stone garden walls, zero flagstone fern!) ---
        prop("anvil_erwan", "forge_anvil", 18.2, 129.2, 0.98),
        prop("woodpile_forge", "woodpile_shed", 12.2, 131.8, 0.92),
        prop("lantern_forge", "street_lantern", 20.6, 130.6, 0.95),
        prop("barrels_forge", "barrels_crates", 21.8, 127.8, 0.88),
        prop("hearth_katell", "hearth_fire", 37.5, 131.8, 0.98),
        prop("woodpile_katell", "woodpile_shed", 45.8, 132.5, 0.92, True),
        prop("lantern_katell", "street_lantern", 38.8, 135.8, 0.95),
        prop("clothesline_katell", "clothesline_post", 31.2, 132.8, 0.90, True),
        # Non-overlapping dry-stone garden & orchard walls (4.6-4.8m spacing, clear of longere_south_e!)
        prop("wall_garden_h1", "stone_wall_h", 35.0, 145.0, 0.94),
        prop("wall_garden_h2", "stone_wall_h", 39.6, 145.0, 0.94),
        prop("wall_orchard_h1", "stone_wall_h", 22.4, 146.4, 0.92),
        prop("wall_orchard_h2", "stone_wall_h", 27.0, 146.4, 0.92),
        prop("wall_orchard_v1", "stone_wall_v", 19.8, 144.6, 0.90),
        prop("apple_tree_1", "gnarled_apple_tree", 24.0, 143.8, 1.0),
        prop("apple_tree_2", "gnarled_apple_tree", 30.8, 145.2, 0.96, True),

        # --- Ker-Ys Organic Flora & Headland Framing (ferns_ky_2 removed from flagstones!) ---
        prop("oak_ker_ys_nw", "oak", 14.5, 102.5, 1.02),
        prop("pine_ker_ys_w", "maritime_pine", 9.8, 118.0, 1.05),
        prop("pine_ker_ys_sw", "maritime_pine", 11.0, 142.0, 1.0, True),
        prop("oak_ker_ys_s", "oak", 35.0, 148.0, 0.98, True),
        prop("pine_ker_ys_se", "maritime_pine", 48.0, 143.5, 0.95),
        prop("gorse_ky_1", "gorse_bush", 10.5, 109.5, 0.95),
        prop("gorse_ky_2", "gorse_bush", 41.0, 99.5, 0.92, True),
        prop("gorse_ky_3", "gorse_bush", 50.0, 140.5, 0.98),
        prop("ferns_ky_1", "coastal_ferns", 18.0, 103.5, 0.95),
        prop("ferns_ky_3", "coastal_ferns", 39.0, 145.8, 0.90),
        prop("heather_ky_1", "heather_tuft", 12.2, 108.5, 0.92),
        prop("heather_ky_2", "heather_tuft", 48.0, 98.5, 0.95, True),
        prop("heather_ky_3", "heather_tuft", 29.0, 102.0, 0.90),
        prop("boulder_ky_w", "boulder", 8.5, 131.5, 0.92),
        prop("crag_ky_n", "cliff_crag", 33.0, 96.5, 0.88),

        # --- CENTRAL BAY: Rade de Crozon (sourced from crozon_rade.entities.json!) ---
        prop("sea_guardian_buoy_prop", "sea_buoy", float(sea_guardian_buoy["x"]), float(sea_guardian_buoy["z"]), 1.1),
        *[
            prop(f"{sid}_prop", "salvage_chest", float(sdef["x"]), float(sdef["z"]), 1.0)
            for sid, sdef in sea_salvage.items()
        ],
        prop("sea_arch_se", "sea_arch", 136.0, 134.0, 1.18),
        prop("sea_needle_s1", "sea_needle", 96.0, 137.0, 1.12),
        prop("sea_needle_e1", "sea_needle", 148.0, 82.0, 1.08, True),
        prop("sea_needle_sw", "sea_needle", 72.0, 146.0, 0.98),
        prop("sea_stack_reef_s1", "sea_stack", 90.0, 130.0, 1.12),
        prop("sea_stack_reef_s2", "sea_stack", 85.0, 133.5, 0.78, True),
        prop("sea_stack_reef_n1", "sea_stack", 74.0, 56.0, 0.95, True),
        prop("sea_stack_reef_e1", "sea_stack", 102.0, 88.0, 1.0),
        prop("sea_stack_far_se", "sea_stack", 144.0, 128.0, 1.22),
        prop("sea_stack_east_edge", "sea_stack", 152.0, 96.0, 1.05, True),
        prop("shipwreck_ribs_se", "shipwreck_ribs", 110.0, 136.0, 1.12),
        prop("shipwreck_ribs_east", "shipwreck_ribs", 134.0, 92.0, 0.96, True),
        prop("cardinal_beacon_s", "cardinal_beacon", 78.0, 126.0, 1.05),
        prop("cardinal_beacon_ne", "cardinal_beacon", 108.0, 72.0, 1.0),
        prop("reef_cluster_beacon_ne", "reef_cluster", 108.0, 72.0, 1.18),
        prop("reef_cluster_s", "reef_cluster", 92.0, 127.5, 1.05),
        prop("reef_cluster_n", "reef_cluster", 75.5, 53.5, 0.95),
        prop("reef_cluster_e", "reef_cluster", 104.5, 86.0, 1.0, True),
        prop("reef_cluster_se", "reef_cluster", 146.0, 114.0, 1.05),
        prop("kelp_bed_1", "kelp_bed", 68.0, 130.0, 1.15),
        prop("kelp_bed_2", "kelp_bed", 98.0, 108.0, 1.1, True),
        prop("kelp_bed_3", "kelp_bed", 106.0, 64.0, 1.05),
        prop("kelp_bed_4", "kelp_bed", 146.0, 68.0, 1.15, True),
        prop("kelp_bed_5", "kelp_bed", 76.0, 38.0, 1.0),
        prop("kelp_bed_6", "kelp_bed", 46.0, 74.0, 1.1, True),

        # --- NE ISLAND: Îlot de la Chapelle (austere parish island: NO urban street lanterns, low braziers!) ---
        prop("chapel_building", "chapel", 124.0, 28.0, 1.08),
        prop("fanal_beacon", "fanal", 140.0, 48.0, 1.1),
        prop("spectral_cache_prop", "spectral_cache", float(secrets["spectral_cache_chapel"]["x"]), float(secrets["spectral_cache_chapel"]["z"]) - 1.0, 0.95),
        prop("calvaire_chapel", "calvaire_breton", 116.5, 36.2, 0.96),
        prop("bench_chapel", "stone_bench_fence", 119.5, 35.8, 0.92),
        prop("gravestones_1", "parish_gravestones", 131.5, 29.5, 0.95),
        prop("gravestones_2", "parish_gravestones", 132.5, 34.0, 0.92, True),
        prop("gravestones_3", "parish_gravestones", 117.5, 27.5, 0.88),
        prop("wall_parish_h1", "stone_wall_h", 128.5, 37.5, 0.95),
        prop("wall_parish_h2", "stone_wall_h", 131.8, 37.5, 0.95),
        prop("wall_parish_h3", "stone_wall_h", 115.5, 31.8, 0.95),
        prop("wall_parish_v1", "stone_wall_v", 134.8, 31.5, 0.95),
        prop("wall_parish_v2", "stone_wall_v", 134.8, 34.8, 0.95),
        prop("cypress_chapel_1", "windswept_cypress", 118.2, 24.0, 1.0),
        prop("cypress_chapel_2", "windswept_cypress", 133.2, 25.2, 0.96, True),
        prop("pine_chapel_s", "maritime_pine", 118.0, 56.5, 1.0),
        prop("oak_chapel_s", "oak", 112.5, 55.0, 0.92, True),
        # Low iron/stone braziers replacing urban street_lanterns on chapel island
        prop("brazier_chapel_door", "hearth_fire", 120.2, 32.0, 0.68),
        prop("brazier_fanal_path", "hearth_fire", 134.4, 48.6, 0.68),
        prop("brazier_chapel_pier", "hearth_fire", 97.6, 45.2, 0.62),
        prop("bollard_chapel_1", "pier_bollard", 86.0, 46.6, 0.90),
        prop("bollard_chapel_2", "pier_bollard", 91.5, 50.8, 0.90),
        prop("barrels_chapel_landing", "barrels_crates", 104.5, 43.5, 0.90),
        # Pulled cleanly inland with 8-neighbor land buffer
        prop("skiff_chapel_cove", "beached_skiff", 110.5, 50.5, 0.90, True),
        prop("driftwood_chapel", "driftwood_log", 126.0, 59.5, 0.92),
        prop("gorse_chapel_1", "gorse_bush", 127.0, 53.0, 0.95),
        prop("gorse_chapel_2", "gorse_bush", 108.0, 34.0, 0.90, True),
        prop("ferns_chapel_1", "coastal_ferns", 136.0, 38.0, 0.92),
        prop("heather_chapel_1", "heather_tuft", 122.0, 58.0, 0.95),
        prop("crag_chapel_n", "cliff_crag", 136.0, 22.0, 0.92),
        prop("boulder_chapel_e", "boulder", 145.0, 34.0, 0.90, True),

        # --- NW BLUFF: Promontoire du Menhir & Dolmen (megalithic moor + flanking stair walls/boulders!) ---
        prop("menhir_grand", "menhir", 28.0, 18.0, 1.22),
        prop("dolmen_arch", "dolmen", 44.0, 32.0, 1.12),
        prop("cairn_intact_prop", "cairn_intact", float(secrets["cairn_menhir"]["x"]), float(secrets["cairn_menhir"]["z"]) - 2.0, 1.0),
        prop("cairn_rubble_prop", "cairn_rubble", 48.0, 18.5, 1.02),
        prop("wall_ritual_h", "stone_wall_h", 23.5, 22.5, 0.90),
        # Flanking boulders & low dry-stone retaining walls along switchback stairs (pulled clear of cliff step edges!)
        prop("wall_stair1_n", "stone_wall_h", 45.2, 50.8, 0.90),
        prop("boulder_stair1_s", "boulder", 47.2, 58.2, 0.80),
        prop("wall_stair2_w", "stone_wall_v", 34.2, 46.5, 0.88),
        prop("boulder_stair2_e", "boulder", 44.2, 47.6, 0.78, True),
        prop("wall_stair3_w", "stone_wall_v", 30.2, 36.2, 0.86),
        prop("boulder_stair3_e", "boulder", 38.8, 32.0, 0.80),
        prop("pine_bluff_w", "maritime_pine", 12.0, 34.0, 1.02),
        prop("pine_bluff_ne", "maritime_pine", 52.0, 28.0, 0.95, True),
        prop("oak_bluff_w", "oak", 12.5, 42.0, 0.96),
        prop("crag_bluff_1", "cliff_crag", 20.0, 13.5, 1.0),
        prop("crag_bluff_2", "cliff_crag", 55.2, 41.2, 0.90, True),
        prop("boulder_bluff_1", "boulder", 28.5, 44.5, 0.98),
        prop("boulder_bluff_2", "boulder", 15.0, 52.0, 0.88, True),
        prop("gorse_bluff_1", "gorse_bush", 24.0, 38.0, 0.95),
        prop("gorse_bluff_2", "gorse_bush", 38.0, 18.0, 0.90, True),
        prop("gorse_bluff_3", "gorse_bush", 22.0, 21.0, 0.94),
        prop("gorse_bluff_4", "gorse_bush", 34.0, 28.0, 0.92, True),
        prop("ferns_bluff_1", "coastal_ferns", 34.0, 42.0, 0.92),
        prop("ferns_bluff_2", "coastal_ferns", 14.0, 30.0, 0.92, True),
        prop("heather_bluff_1", "heather_tuft", 22.0, 42.0, 0.95),
        prop("heather_bluff_2", "heather_tuft", 38.0, 22.0, 0.90, True),
        prop("heather_bluff_3", "heather_tuft", 26.0, 51.5, 0.92),
        prop("heather_bluff_4", "heather_tuft", 32.0, 22.0, 0.92),
        prop("brazier_menhir_pier", "hearth_fire", 54.4, 53.6, 0.65),
        prop("bollard_menhir_1", "pier_bollard", 61.5, 54.5, 0.90),
        prop("bollard_menhir_2", "pier_bollard", 57.5, 59.2, 0.90),
        prop("driftwood_menhir_s", "driftwood_log", 48.0, 59.8, 0.92),
    ]

    # =========================================================================
    # 5. LIGHTS_FX LAYER (rich warm lanterns & hearths for night lighting!)
    # =========================================================================
    whirlpool_central = sea_hazards["whirlpool_central"]
    fog_bank_east = sea_hazards["fog_bank_east"]
    sea_lane_pen_hir = exit_zones["sea_lane_pen_hir"]

    lights_fx_objects: list[dict[str, Any]] = [
        # Hamlet warm street lanterns & hearths
        fx_obj("tavern_lantern", "lantern", 21.8, 114.2, 12.0, "#f2ad4f", 1.18, 0.24),
        fx_obj("ancre_alley_lantern", "lantern", 29.8, 113.2, 10.5, "#f0a94c", 0.95, 0.20),
        fx_obj("square_nw_lantern", "lantern", 31.8, 117.5, 11.5, "#f4b256", 1.05, 0.18),
        fx_obj("square_se_lantern", "lantern", 37.5, 125.0, 11.5, "#f4b256", 1.05, 0.18),
        fx_obj("quay_pier_lantern", "lantern", 49.4, 113.8, 11.0, "#f2ad4f", 1.05, 0.22),
        fx_obj("pier_ker_ys_lantern", "lantern", 62.0, 115.5, 11.5, "#f2ad4f", 1.05, 0.20),
        fx_obj("quay_south_lantern", "lantern", 51.5, 124.8, 10.5, "#f0a94c", 0.95, 0.20),
        fx_obj("forge_lantern", "lantern", 20.6, 130.6, 10.0, "#f2a54a", 0.95, 0.22),
        fx_obj("katell_lane_lantern", "lantern", 38.8, 135.8, 10.5, "#f4b054", 1.0, 0.20),
        fx_obj("katell_hearth_light", "hearth", 37.5, 131.8, 14.5, "#ff9138", 1.38, 0.35),
        fx_obj("erwan_forge_glow", "hearth", 18.2, 129.2, 9.5, "#ff7c2c", 0.98, 0.32),

        # Chapel island braziers & fanal beacon (warm flickering hearth fire instead of urban poles)
        fx_obj("chapel_door_brazier", "hearth", 120.2, 32.0, 11.5, "#ff9b42", 1.12, 0.28),
        fx_obj("fanal_beacon_fire", "hearth", 140.0, 48.0, 22.0, "#ffa63f", 1.70, 0.35),
        fx_obj("fanal_path_brazier", "hearth", 134.4, 48.6, 10.5, "#ff963c", 0.98, 0.28),
        fx_obj("pier_chapel_brazier", "hearth", 97.6, 45.2, 10.5, "#ff963c", 1.0, 0.28),

        # Bay & Menhir landing
        fx_obj("buoy_lantern", "lantern", float(sea_guardian_buoy["x"]), float(sea_guardian_buoy["z"]), 11.0, "#f0a94c", 1.15, 0.28),
        fx_obj("sea_lane_pen_hir_glow", "lantern", float(sea_lane_pen_hir["x"]), float(sea_lane_pen_hir["z"]), 12.0, "#f6b24d", 1.08, 0.24),
        fx_obj("cardinal_s_beacon", "lantern", 78.0, 126.0, 9.0, "#f5be5b", 0.85, 0.25),
        fx_obj("cardinal_ne_beacon", "lantern", 108.0, 72.0, 9.0, "#f5be5b", 0.85, 0.25),
        fx_obj("pier_menhir_brazier", "hearth", 54.4, 53.6, 10.0, "#ff923a", 0.95, 0.28),

        # Cyan arcane runes (monuments, steles, standing stones)
        fx_obj("menhir_rune_glow", "rune", 28.0, 18.0, 13.5, "#56e3dc", 1.32, 0.22),
        fx_obj("dolmen_rune_glow", "rune", 44.0, 32.0, 11.5, "#4ed5d6", 1.08, 0.25),
        fx_obj("spectral_cache_rune", "rune", float(secrets["spectral_cache_chapel"]["x"]), float(secrets["spectral_cache_chapel"]["z"]) - 1.0, 9.5, "#66efe8", 1.18, 0.30),
        fx_obj("boss_sonneur_rune", "rune", float(encounters["boss_sonneur"]["x"]), float(encounters["boss_sonneur"]["z"]), 12.0, "#42cad6", 1.12, 0.28),
        fx_obj("standing_stones_rune", "rune", float(secrets["secret_stones_crozon"]["x"]), float(secrets["secret_stones_crozon"]["z"]), 10.0, "#5ef4ed", 1.05, 0.22),
        *[
            fx_obj(f"{sid}_rune", "rune", float(sdef["x"]), float(sdef["z"]), 8.5, "#5ef4ed", 0.95, 0.20)
            for sid, sdef in steles.items()
        ],

        # Bay marine phenomena & hazards (sourced from crozon_rade.entities.json!)
        fx_obj(
            "whirlpool_central", "whirlpool",
            float(whirlpool_central["x"]), float(whirlpool_central["z"]),
            float(whirlpool_central["tmjRadius"]),
            whirlpool_central["color"], float(whirlpool_central["intensity"]), float(whirlpool_central["flicker"]),
            {"pullStrength": float(whirlpool_central["pullStrength"])},
        ),
        fx_obj(
            "fog_bank_east", "fog_bank",
            float(fog_bank_east["x"]), float(fog_bank_east["z"]),
            float(fog_bank_east["tmjRadius"]),
            fog_bank_east["color"], float(fog_bank_east["intensity"]), float(fog_bank_east["flicker"]),
            {"conceals": fog_bank_east["conceals"]},
        ),
        fx_obj("reef_south_1", "reef", 90.0, 130.0, 6.0, "#3b4c54", 1.0, 0.0, {"damage": 1}),
        fx_obj("reef_mid_north", "reef", 74.0, 56.0, 6.0, "#3b4c54", 1.0, 0.0, {"damage": 1}),
        fx_obj("reef_east_channel", "reef", 102.0, 88.0, 6.0, "#3b4c54", 1.0, 0.0, {"damage": 1}),
    ]

    # =========================================================================
    # 6. GAMEPLAY LAYER (100% sourced from data/world/crozon_rade.entities.json)
    # =========================================================================
    pier_ker_ys = piers["pier_ker_ys"]
    pier_chapel = piers["pier_chapel"]
    pier_menhir = piers["pier_menhir"]

    gameplay_objects: list[dict[str, Any]] = [
        # --- SW Shore: Havre de Ker-Ys ---
        gp_obj("spawn_ker_ys", "spawn", float(anchors["spawn_ker_ys"]["x"]), float(anchors["spawn_ker_ys"]["z"]), 2.5, {"zoneId": "crozon_rade", "region": "hamlet"}),
        gp_obj("tavern_door", "exit", float(anchors["tavern_door"]["x"]), float(anchors["tavern_door"]["z"]), 3.0, {"target": "plate:yann_tavern", "plateId": "yann_tavern", "label": "Taverne L'Ancre d'Ys"}),
        gp_obj("katell_hearth", "npc", float(anchors["katell_hearth"]["x"]), float(anchors["katell_hearth"]["z"]), 3.0, {"npcId": "katell", "service": "sanctuary", "region": "hamlet"}),
        gp_obj("forge_anvil", "service", float(anchors["forge_anvil"]["x"]), float(anchors["forge_anvil"]["z"]), 3.0, {"service": "forge", "npcId": "erwan", "region": "hamlet"}),
        gp_obj("pier_ker_ys", "pier", float(pier_ker_ys["x"]), float(pier_ker_ys["z"]), 3.5, {
            "pierId": "pier_ker_ys",
            "dockX": float(pier_ker_ys["dockX"]),
            "dockZ": float(pier_ker_ys["dockZ"]),
        }),
        gp_obj(pier_ker_ys["boatStartName"], "boat_spawn", float(pier_ker_ys["boatStartX"]), float(pier_ker_ys["boatStartZ"]), 3.0, {"pierId": "pier_ker_ys"}),
        *[
            gp_obj(
                ndef["tmjName"], "npc", float(ndef["x"]), float(ndef["z"]), 2.5 if ndef["region"] == "hamlet" else 3.0,
                {
                    "npcId": nid,
                    **({"role": ndef["role"]} if "role" in ndef else {}),
                    **({"service": ndef["service"]} if "service" in ndef else {}),
                    "region": ndef["region"],
                },
            )
            for nid, ndef in npcs.items()
        ],

        # --- Lore Steles (4 steles across Ker-Ys, Chapelle & Menhir) ---
        *[
            gp_obj(sid, "stele", float(sdef["x"]), float(sdef["z"]), float(sdef["radius"]), {
                "steleId": sid,
                "target": f"stele:{sid}",
                "label": sdef["label"],
                "region": sdef["region"],
            })
            for sid, sdef in steles.items()
        ],

        # --- Forage Nodes (all 7 crozon_rade nodes) ---
        *[
            gp_obj(fdef["tmjName"], "forage", float(fdef["x"]), float(fdef["z"]), float(fdef["radius"]), {
                "forageId": fid,
                "resource": fdef["resource"],
                "label": fdef["label"],
                "region": fdef["region"],
            })
            for fid, fdef in forage_nodes.items()
        ],

        # --- Central Bay: Rade de Crozon (hazards, salvage, reefs, exit_zone) ---
        gp_obj("whirlpool_central", "hazard", float(whirlpool_central["x"]), float(whirlpool_central["z"]), float(whirlpool_central["tmjRadius"]), {"hazard": "whirlpool", "region": whirlpool_central["region"]}),
        gp_obj("fog_bank_east", "fog_bank", float(fog_bank_east["x"]), float(fog_bank_east["z"]), float(fog_bank_east["tmjRadius"]), {"conceals": fog_bank_east["conceals"], "region": fog_bank_east["region"]}),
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
        gp_obj("reef_south_1", "hazard", 90.0, 130.0, 6.0, {"hazard": "reef"}),
        gp_obj("reef_mid_north", "hazard", 74.0, 56.0, 6.0, {"hazard": "reef"}),
        gp_obj("reef_east_channel", "hazard", 102.0, 88.0, 6.0, {"hazard": "reef"}),
        *[
            gp_obj(ez_id, "exit_zone", float(ez["x"]), float(ez["z"]), float(ez["radius"]), {
                "target": ez["target"],
                "label": ez["label"],
                "region": ez["region"],
            })
            for ez_id, ez in exit_zones.items()
        ],

        # --- NE Island & NW Bluff piers, vistas & ritual plates ---
        gp_obj("pier_chapel", "pier", float(pier_chapel["x"]), float(pier_chapel["z"]), 3.5, {
            "pierId": "pier_chapel",
            "dockX": float(pier_chapel["dockX"]),
            "dockZ": float(pier_chapel["dockZ"]),
        }),
        gp_obj("cove_boat", "vista", float(anchors["cove_boat_vista"]["x"]), float(anchors["cove_boat_vista"]["z"]), 4.0, {"target": "plate:cove_boat", "plateId": "cove_boat", "region": "cove"}),
        gp_obj("pier_menhir", "pier", float(pier_menhir["x"]), float(pier_menhir["z"]), 3.5, {
            "pierId": "pier_menhir",
            "dockX": float(pier_menhir["dockX"]),
            "dockZ": float(pier_menhir["dockZ"]),
        }),
        gp_obj("cliff_menhir_vista", "vista", float(anchors["cliff_menhir_vista"]["x"]), float(anchors["cliff_menhir_vista"]["z"]), 3.5, {"target": "plate:cliff_menhir", "plateId": "cliff_menhir", "region": "barrow"}),
        gp_obj("menhir_ritual", "plate", float(anchors["menhir_ritual"]["x"]), float(anchors["menhir_ritual"]["z"]), 4.0, {
            "target": "plate:ritual_menhir",
            "plateId": "ritual_menhir",
            "region": "barrow",
        }),

        # --- World Secrets (spectral cache, fractured cairn, standing stones) ---
        *[
            gp_obj(sdef["tmjName"], "secret", float(sdef["x"]), float(sdef["z"]), float(sdef["radius"]), {
                "secretId": sdef["secretId"],
                "target": f"secret:{sdef['secretId']}",
                **({"propId": sdef["propId"]} if "propId" in sdef else {}),
                **({"kind": sdef["kind"]} if "kind" in sdef else {}),
                "region": sdef["region"],
            })
            for _, sdef in secrets.items()
        ],

        # --- Encounters (dolmen, boss, sea guardian, moor wayside) ---
        *[
            gp_obj(edef["tmjName"], "encounter", float(edef["x"]), float(edef["z"]), float(edef["radius"]), {
                "encounterId": eid,
                "target": f"encounter:{eid}",
                "plateId": edef["plateId"],
                **({"boss": True} if edef.get("boss") else {}),
                "region": edef["region"],
            })
            for eid, edef in encounters.items()
        ],
    ]

    report = verify_all(
        ground, elev, decals, props_objects, gameplay_objects,
        groups=[
            ("ker_ys_from_pier", tile_of(float(pier_ker_ys["x"]), float(pier_ker_ys["z"])), [
                "spawn_ker_ys", "tavern_door", "katell_hearth", "forge_anvil",
                "katell", "erwan", "rozenn", "corentin", "soazig",
                "stele_ker_ys_quay",
                "forage_heather_ker_ys", "forage_apples_ker_ys", "fg_creek_apples",
            ]),
            ("ker_ys_from_spawn", tile_of(float(anchors["spawn_ker_ys"]["x"]), float(anchors["spawn_ker_ys"]["z"])), [
                "pier_ker_ys", "tavern_door", "katell_hearth", "forge_anvil",
                "katell", "erwan", "rozenn", "corentin", "soazig",
                "stele_ker_ys_quay",
                "forage_heather_ker_ys", "forage_apples_ker_ys", "fg_creek_apples",
            ]),
            ("chapel_from_pier", tile_of(float(pier_chapel["x"]), float(pier_chapel["z"])), [
                "cove_boat", "chapel_yann", "fanal_gwenola", "spectral_cache_chapel",
                "stele_chapel_bell", "fg_chapel_salt", "fg_chapel_heather",
            ]),
            ("menhir_from_pier", tile_of(float(pier_menhir["x"]), float(pier_menhir["z"])), [
                "forage_salt_menhir", "forage_peat_menhir", "cliff_menhir_vista",
                "cairn_menhir", "secret_stones_crozon", "stele_menhir_align", "stele_dolmen_veil",
                "ws_crozon_moor", "skirmish_dolmen", "menhir_ritual", "boss_sonneur",
            ]),
        ],
        water_anchor_names={
            "boat_start", "whirlpool_central", "fog_bank_east",
            *sea_salvage.keys(),
            "reef_south_1", "reef_mid_north", "reef_east_channel",
            sea_guardian_buoy["tmjName"],
            *exit_zones.keys(),
        },
        pier_water_starts=[
            ("pier_ker_ys", tile_of(float(pier_ker_ys["dockX"]), float(pier_ker_ys["dockZ"]))),
            ("pier_chapel", tile_of(float(pier_chapel["dockX"]), float(pier_chapel["dockZ"]))),
            ("pier_menhir", tile_of(float(pier_menhir["dockX"]), float(pier_menhir["dockZ"]))),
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
