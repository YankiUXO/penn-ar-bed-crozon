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
    "stone_well": 0.9,
    "village_cart": 0.8,
    "beached_skiff": 0.9,
    "fish_stall": 0.8,
    "woodpile_shed": 0.7,
    "cliff_crag": 1.4,
    "boulder": 1.2,
    "forge_anvil": 0.9,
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


def coastal_lobe(tx: float, ty: float, cx: float, cy: float, rx: float, ry: float, phase: float, a1: float = 0.13, a2: float = 0.08, a3: float = 0.04) -> float:
    dx = (tx - cx) / rx
    dy = (ty - cy) / ry
    ang = math.atan2(dy, dx)
    wobble = 1.0 + a1 * math.sin(ang * 3.0 + phase) + a2 * math.cos(ang * 5.0 - phase * 1.3) + a3 * math.sin(ang * 7.0 + phase * 0.6)
    return (dx * dx + dy * dy) / (wobble * wobble)


def build_colliders(elev: list[int], props_objects: list[dict[str, Any]]) -> list[tuple[float, float, float, str]]:
    colliders: list[tuple[float, float, float, str]] = []
    for p in props_objects:
        pid = next(pr["value"] for pr in p["properties"] if pr["name"] == "propId")
        scale = float(next(pr["value"] for pr in p["properties"] if pr["name"] == "scale"))
        base_r = SOLID_PROP_RADII.get(pid)
        if base_r is None:
            continue
        tx, ty = tile_of(p["x"], p["y"])
        if 0 <= tx < W and 0 <= ty < H and elev[idx(tx, ty)] >= 1:
            r = base_r * max(0.75, scale * 0.9)
            colliders.append((p["x"], p["y"], r, p["name"]))
    return colliders


def is_tile_blocked(tx: int, ty: int, colliders: list[tuple[float, float, float, str]]) -> bool:
    cx = tx * TILE_PX + TILE_PX * 0.5
    cz = ty * TILE_PX + TILE_PX * 0.5
    for px, pz, r, _ in colliders:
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

    colliders = build_colliders(elev, props_objects)
    gp_by_name = {o["name"]: o for o in gameplay_objects}

    for obj in gameplay_objects:
        if obj["name"] in water_anchor_names:
            continue
        ox, oz = obj["x"], obj["y"]
        tx, ty = tile_of(ox, oz)
        assert elev[idx(tx, ty)] >= 1, f"Land anchor '{obj['name']}' in water at ({ox},{oz}) tile ({tx},{ty})"
        for px, pz, r, pname in colliders:
            dist = math.hypot(ox - px, oz - pz)
            assert dist >= r + 0.35, (
                f"Anchor '{obj['name']}' ({ox},{oz}) too close to solid prop '{pname}' ({px},{pz}) r={r:.2f} (dist={dist:.2f})"
            )

    blocked_tiles = sum(
        1 for ty in range(H) for tx in range(W)
        if elev[idx(tx, ty)] >= 1 and is_tile_blocked(tx, ty, colliders)
    )

    bfs_results = {}
    for group_name, start, target_names in groups:
        assert elev[idx(*start)] >= 1, f"BFS start {group_name} {start} is in water"
        assert not is_tile_blocked(start[0], start[1], colliders), f"BFS start {group_name} {start} is blocked by prop"
        seen = {start}
        q = deque([start])
        while q:
            cx, cy = q.popleft()
            ce = elev[idx(cx, cy)]
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen:
                    ne = elev[idx(nx, ny)]
                    if ne >= 1 and abs(ne - ce) <= 1 and not is_tile_blocked(nx, ny, colliders):
                        seen.add((nx, ny))
                        q.append((nx, ny))
        for tname in target_names:
            tgt = gp_by_name[tname]
            tt = tile_of(tgt["x"], tgt["y"])
            if tt not in seen:
                raise AssertionError(
                    f"[{group_name}] Unreachable anchor '{tname}' ({tgt['x']},{tgt['y']}) tile {tt} "
                    f"elev={elev[idx(*tt)]} blocked={is_tile_blocked(tt[0], tt[1], colliders)} from {start}"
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

    building_ids = {
        "tavern", "longere_slate", "fisherman_house_tall", "cottage_gable",
        "cottage", "boathouse_shed", "wreck_hull_shelter", "forge_awning",
        "chapel", "fanal", "ruined_watchtower",
    }
    bprops = [
        (p["name"], p["x"], p["y"], next(pr["value"] for pr in p["properties"] if pr["name"] == "propId"))
        for p in props_objects
        if next(pr["value"] for pr in p["properties"] if pr["name"] == "propId") in building_ids
    ]
    for i in range(len(bprops)):
        for j in range(i + 1, len(bprops)):
            n1, x1, y1, _ = bprops[i]
            n2, x2, y2, _ = bprops[j]
            d = math.hypot(x1 - x2, y1 - y2)
            assert d >= 4.2, f"Buildings '{n1}' and '{n2}' too close ({d:.2f}m)"

    return {
        "solid_colliders": len(colliders),
        "blocked_tiles": blocked_tiles,
        "bfs_reachable": bfs_results,
        "sea_reachable_from_main_dock": len(water_seen_by_pier[ref_pier]),
        "buildings": len(bprops),
    }


def build_map() -> tuple[dict[str, Any], dict[str, Any]]:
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
    # 1. NORTH-CENTRAL & NW SHEER PROMONTORY (elev 1 -> 2 -> 3 -> 4)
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
                r = rng.random()
                g = GID_GORSE_MOOR if r < 0.44 else (GID_HEATHER if r < 0.72 else GID_RUBBLE)
                dec = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.2) else 0
                set_tile(ground, elev, decals, tx, ty, g, 2, dec)

    # Mid cliff slope ring (elev 3)
    for ty in range(4, 24):
        for tx in range(9, 50):
            d = coastal_lobe(tx, ty, 29.2, 13.5, 19.2, 9.8, phase=1.1, a1=0.08, a2=0.05, a3=0.03)
            if d <= 0.98:
                r = rng.random()
                g = GID_CLIFF_STRATA if r < 0.38 else (GID_GORSE_MOOR if r < 0.72 else GID_RUBBLE)
                dec = GID_CLIFF_LICHEN if (g == GID_CLIFF_STRATA and rng.random() < 0.25) else 0
                set_tile(ground, elev, decals, tx, ty, g, 3, dec)

    # Summit plateau (elev 4) — broad windswept headland overlooking Tas de Pois
    for ty in range(4, 18):
        for tx in range(11, 47):
            if (tx, ty) in ((11, 4), (11, 17), (12, 17), (46, 4), (46, 17)):
                continue
            r = rng.random()
            g = GID_GORSE_MOOR if r < 0.40 else (GID_HEATHER_BLOOM if r < 0.68 else GID_HEATHER)
            dec = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.16) else 0
            set_tile(ground, elev, decals, tx, ty, g, 4, dec)

    # Guarantee flat elev=4 plateau covering ALL summit anchors (sculpted corners, no boxy rectangle!)
    for ty in range(6, 17):
        for tx in range(13, 47):
            # Sculpt organic Atlantic headland corners well clear of anchors:
            # cairn(15,9), vista(15,15), seal(23,11), peat(29,7), stele(31,13), cache(41,7), wayside(39,15), heather(45,13)
            if (tx, ty) in (
                (13, 6), (14, 6), (15, 6), (13, 7), (14, 7), (13, 8),
                (13, 12), (13, 13), (13, 11),
                (46, 6), (45, 6), (46, 7), (46, 8), (46, 9), (46, 16), (45, 16), (44, 16),
                (43, 16), (34, 16), (35, 16), (25, 16), (26, 16), (18, 16), (19, 16),
            ):
                continue
            set_tile(ground, elev, decals, tx, ty, GID_GORSE_MOOR, 4, 0)
    # Ancient megalithic paving trails & seal sanctuary atop summit (elev 4)
    set_rect(ground, elev, decals, 20, 8, 26, 13, GID_ANCIENT_PAVING, 4, 0)
    set_rect(ground, elev, decals, 38, 6, 42, 8, GID_ANCIENT_PAVING, 4, 0)
    for tx, ty in [
        (14, 9), (15, 9), (16, 9), (17, 9), (18, 9), (19, 9),
        (15, 10), (15, 11), (15, 12), (15, 13), (15, 14), (15, 15),
        (26, 11), (27, 11), (28, 11), (29, 11), (30, 11), (31, 11), (32, 11),
        (33, 12), (34, 13), (35, 14), (36, 14), (37, 14), (38, 14), (39, 14), (40, 14),
        (31, 12), (31, 13), (39, 13), (39, 12), (39, 11), (39, 10), (39, 9),
        (28, 7), (29, 7), (30, 7), (31, 7),
        (41, 13), (42, 13), (43, 13), (44, 13), (45, 13),
    ]:
        rune = (tx, ty) in ((23, 10), (23, 8), (31, 13), (41, 7), (39, 14))
        set_tile(ground, elev, decals, tx, ty, GID_RUBBLE_RUNE if rune else GID_ANCIENT_PAVING, 4, 0)

    # Peat patch around forage_pen_hir_peat (58,14)=(29,7)
    set_rect(ground, elev, decals, 27, 6, 31, 8, GID_PEAT, 4, 0)
    set_tile(ground, elev, decals, 29, 7, GID_PEAT_PUDDLE, 4, 0)
    # Ruined watchtower headland overlook (elev=4, around (96, 18)=(48, 9))
    set_rect(ground, elev, decals, 44, 8, 49, 14, GID_COBBLE_MOSS, 4, 0)

    # Carved stone switchback staircase from pier_tas_pois (74,66)=(37,33) -> elev 1->2->3->4!
    # pier_tas_pois (elev 1)
    set_rect(ground, elev, decals, 35, 30, 38, 34, GID_PIER, 1, 0)
    set_tile(ground, elev, decals, 35, 34, GID_PIER_ROPE, 1, 0)
    set_tile(ground, elev, decals, 38, 31, GID_PIER_ROPE, 1, 0)
    set_tile(ground, elev, decals, 36, 32, GID_TIMBER_DECK, 1, 0)
    set_tile(ground, elev, decals, 37, 33, GID_TIMBER_DECK, 1, 0)
    # Beach quay landing (elev 1)
    set_rect(ground, elev, decals, 34, 27, 39, 29, GID_QUAY_GRANITE, 1, 0)
    set_tile(ground, elev, decals, 33, 28, GID_SHINGLE_PEBBLES, 1, 0)
    set_tile(ground, elev, decals, 40, 28, GID_SHINGLE_PEBBLES, 1, 0)
    # Flight 1 (elev 1 -> 2, stone_stairs_ns going North along tx=36..37)
    for tx in (36, 37):
        set_tile(ground, elev, decals, tx, 26, GID_STAIRS_NS, 1, 0)
        set_tile(ground, elev, decals, tx, 25, GID_STAIRS_NS, 2, 0)
    # Lower switchback bench (elev 2) — east side connects cleanly to coastal isthmus!
    set_rect(ground, elev, decals, 36, 22, 44, 24, GID_PACKED_LANE, 2, 0)
    # Flight 2 (elev 2 -> 3, stone_stairs_ns going North along tx=40..41)
    for tx in (40, 41):
        set_tile(ground, elev, decals, tx, 21, GID_STAIRS_NS, 2, 0)
        set_tile(ground, elev, decals, tx, 20, GID_STAIRS_NS, 3, 0)
    # Mid switchback bench (elev 3)
    set_rect(ground, elev, decals, 37, 18, 42, 19, GID_PACKED_LANE, 3, 0)
    # Flight 3 (elev 3 -> 4, stone_stairs_ns going North along tx=38..39)
    for tx in (38, 39):
        set_tile(ground, elev, decals, tx, 17, GID_STAIRS_NS, 3, 0)
        set_tile(ground, elev, decals, tx, 16, GID_STAIRS_NS, 4, 0)

    # Clear boat approach south of pier_tas_pois (74,66)=(37,33) and dock (74,74)=(37,37)
    for tx in range(32, 43):
        for ty in range(35, 42):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if ty == 35 else 0)

    # =========================================================================
    # 2. EAST SHELTERED LANDING — Shipwreck Salvage Camp (elev 1..2)
    #    World x in [104..154], z in [92..148] -> tx in [52..77], ty in [46..74]
    # =========================================================================
    for ty in range(44, 76):
        for tx in range(51, 78):
            d = coastal_lobe(tx, ty, 65.0, 60.0, 12.6, 14.5, phase=2.2, a1=0.12, a2=0.07, a3=0.04)
            if d <= 1.0:
                if d > 0.84:
                    g = GID_SHINGLE_PEBBLES if rng.random() < 0.6 else GID_TIDAL_POOLS
                    dec = GID_SAND_SHELLS if rng.random() < 0.25 else 0
                else:
                    g = GID_WET_SAND if rng.random() < 0.55 else GID_SHINGLE_PEBBLES
                    dec = GID_SAND_SHELLS if rng.random() < 0.25 else 0
                set_tile(ground, elev, decals, tx, ty, g, 1, dec)

    # Elevated salvage camp terrace (elev 2) — clipped at ty<=67 so south salt spit (ty=71) has higher=[]!
    for ty in range(47, 68):
        for tx in range(54, 76):
            d = coastal_lobe(tx, ty, 65.2, 57.5, 10.6, 9.8, phase=2.2, a1=0.10, a2=0.06, a3=0.03)
            if d <= 0.98:
                r = rng.random()
                g = GID_COASTAL_GRASS if r < 0.42 else (GID_HEATHER if r < 0.72 else GID_GORSE_MOOR)
                dec = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.2) else 0
                set_tile(ground, elev, decals, tx, ty, g, 2, dec)

    # Guarantee flat elev=2 footprint under shipwreck camp, malo (114,126)=(57,63), nolwenn (142,106)=(71,53)
    set_rect(ground, elev, decals, 55, 49, 74, 65, GID_COASTAL_GRASS, 2, 0)
    # Trim far south corners to keep rounded camp edge above salt spit
    set_tile(ground, elev, decals, 55, 65, GID_SHINGLE_PEBBLES, 1, 0)
    set_tile(ground, elev, decals, 74, 65, GID_SHINGLE_PEBBLES, 1, 0)

    # Camp plaza, cobble alleys & packed lanes
    set_rect(ground, elev, decals, 58, 56, 68, 62, GID_COBBLE_PLAZA, 2, 0)
    set_rect(ground, elev, decals, 55, 57, 60, 61, GID_COBBLE_ALLEY, 2, 0)
    set_rect(ground, elev, decals, 56, 61, 59, 64, GID_COBBLE_ALLEY, 2, 0)
    set_rect(ground, elev, decals, 67, 51, 73, 55, GID_COBBLE_ALLEY, 2, 0)
    for tx, ty in [
        (63, 55), (64, 54), (65, 53), (66, 53), (67, 53),
        (61, 63), (61, 64), (62, 64), (62, 65),
    ]:
        set_tile(ground, elev, decals, tx, ty, GID_PACKED_LANE, 2, 0)
    # Ensure path down to salt spit (tx=61..63, ty=66..68) uses smooth stone stairs (2 -> 1)!
    for tx in (62, 63):
        set_tile(ground, elev, decals, tx, 66, GID_STAIRS_NS, 2, 0)
        set_tile(ground, elev, decals, tx, 67, GID_STAIRS_NS, 1, 0)
    # South salt-harvesting sand spit (elev 1, buffered from elev=2 at ty=68..73!)
    for tx in range(59, 67):
        for ty in range(68, 74):
            g = GID_TIDAL_POOLS if (ty >= 72 and tx % 2 == 0) else GID_WET_SAND
            set_tile(ground, elev, decals, tx, ty, g, 1, GID_SAND_SHELLS if (tx + ty) % 3 == 0 else 0)
    # Guarantee (63,71) forage_pen_hir_salt has zero elev=2 neighbor
    for tx in range(58, 69):
        if elev[idx(tx, 68)] > 1:
            set_tile(ground, elev, decals, tx, 68, GID_SHINGLE_PEBBLES, 1, 0)
        if elev[idx(tx, 69)] > 1:
            set_tile(ground, elev, decals, tx, 69, GID_WET_SAND, 1, 0)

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
    # Interpolate dense 3-tile-wide spine + rocky cliff apron (elev 1)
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
    set_rect(ground, elev, decals, 43, 12, 47, 15, GID_HEATHER_BLOOM, 4, 0)

    # =========================================================================
    # 4. GAMEPLAY LAYER (all existing anchor names & coordinates preserved!)
    # =========================================================================
    gameplay_objects: list[dict[str, Any]] = [
        # --- East Sheltered Landing ---
        gp_obj("spawn_pen_hir", "spawn", 122.0, 118.0, 2.5, {"zoneId": "pen_hir", "region": "pen_hir"}),
        gp_obj("pier_pen_hir", "pier", 102.0, 118.0, 3.5, {"pierId": "pier_pen_hir", "dockX": 92.0, "dockZ": 118.0}),
        gp_obj("boat_start_pen_hir", "boat_spawn", 92.0, 118.0, 3.0, {"pierId": "pier_pen_hir"}),
        gp_obj("sea_lane_crozon", "exit_zone", 92.0, 138.0, 6.0, {
            "target": "crozon_rade",
            "label": "Cap vers la Rade de Crozon",
            "region": "open_sea",
        }),
        gp_obj("malo", "npc", 114.0, 126.0, 2.5, {"npcId": "malo", "role": "wrecker", "region": "pen_hir"}),
        gp_obj("nolwenn", "npc", 142.0, 106.0, 2.5, {"npcId": "nolwenn", "role": "lookout", "service": "chart", "region": "pen_hir"}),
        gp_obj("forage_pen_hir_salt", "forage", 126.0, 142.0, 2.5, {"resource": "salt", "label": "Sel des Tas de Pois"}),

        # --- West Exposed Tas de Pois Channel (elev 0 water) ---
        gp_obj("whirlpool_tas_pois_1", "hazard", 58.0, 102.0, 10.0, {"hazard": "whirlpool", "region": "open_sea"}),
        gp_obj("whirlpool_tas_pois_2", "hazard", 28.0, 126.0, 10.0, {"hazard": "whirlpool", "region": "open_sea"}),
        gp_obj("fog_bank_pen_hir", "fog_bank", 64.0, 134.0, 18.0, {"conceals": "salvage_pen_hir_abyss", "region": "open_sea"}),
        gp_obj("salvage_pen_hir_abyss", "salvage", 66.0, 136.0, 3.5, {
            "propId": "salvage_chest",
            "loot": "essence_salvage",
            "concealed": True,
        }),
        gp_obj("reef_tas_pois_1", "hazard", 18.0, 84.0, 6.0, {"hazard": "reef"}),
        gp_obj("reef_tas_pois_2", "hazard", 22.0, 102.0, 6.0, {"hazard": "reef"}),
        gp_obj("reef_tas_pois_3", "hazard", 42.0, 122.0, 6.0, {"hazard": "reef"}),
        gp_obj("reef_tas_pois_4", "hazard", 76.0, 96.0, 6.0, {"hazard": "reef"}),
        gp_obj("pen_hir_sea_ambush", "encounter", 42.0, 86.0, 5.0, {
            "encounter": "pen_hir_sea_ambush",
            "encounterId": "pen_hir_sea_ambush",
            "target": "encounter:pen_hir_sea_ambush",
            "plateId": "sea_battle",
            "region": "open_sea",
        }),

        # --- North-Central & NW Sheer Promontory ---
        gp_obj("pier_tas_pois", "pier", 74.0, 66.0, 3.5, {"pierId": "pier_tas_pois", "dockX": 74.0, "dockZ": 74.0}),
        gp_obj("forage_pen_hir_peat", "forage", 58.0, 14.0, 2.5, {"resource": "peat", "label": "Tourbe de Pen-Hir"}),
        gp_obj("forage_pen_hir_heather", "forage", 90.0, 26.0, 2.5, {"resource": "heather", "label": "Bruyère des embruns"}),
        gp_obj("cairn_pen_hir", "secret", 30.0, 18.0, 3.0, {
            "secretId": "cairn_pen_hir",
            "target": "secret:cairn_pen_hir",
            "propId": "cairn_intact",
            "region": "pen_hir",
        }),
        gp_obj("spectral_cache_pen_hir", "secret", 82.0, 14.0, 3.0, {
            "secretId": "spectral_cache_pen_hir",
            "target": "secret:spectral_cache_pen_hir",
            "propId": "spectral_cache",
            "region": "pen_hir",
        }),
        gp_obj("stele_pen_hir_gale", "stele", 62.0, 26.0, 3.0, {
            "steleId": "stele_pen_hir_gale",
            "target": "stele:stele_pen_hir_gale",
            "region": "pen_hir",
        }),
        gp_obj("pen_hir_vista", "vista", 30.0, 30.0, 3.5, {
            "target": "plate:pen_hir_cliffs",
            "plateId": "pen_hir_cliffs",
            "region": "pen_hir",
        }),
        gp_obj("pen_hir_wayside_1", "encounter", 78.0, 30.0, 4.0, {
            "encounter": "pen_hir_wayside_1",
            "encounterId": "pen_hir_wayside_1",
            "target": "encounter:pen_hir_wayside_1",
            "plateId": "pen_hir_combat",
            "region": "pen_hir",
        }),
        gp_obj("pen_hir_seal", "encounter", 46.0, 22.0, 4.5, {
            "encounter": "pen_hir_seal",
            "encounterId": "pen_hir_seal",
            "target": "encounter:pen_hir_seal",
            "plateId": "pen_hir_combat",
            "boss": True,
            "region": "pen_hir",
        }),
    ]

    # =========================================================================
    # 5. PROPS LAYER (~115 richly composed Atlantic cliff & salvage camp props)
    # =========================================================================
    props_objects: list[dict[str, Any]] = [
        # --- East Sheltered Landing: Dense Shipwreck Salvage Camp ---
        prop("wreck_shelter_n", "wreck_hull_shelter", 125.0, 111.0, 0.96),
        prop("wreck_shelter_s", "wreck_hull_shelter", 136.0, 126.5, 0.94, True),
        prop("cottage_gable_camp", "cottage_gable", 133.5, 112.0, 0.92),
        prop("boathouse_camp", "boathouse_shed", 114.5, 112.5, 0.90, True),
        prop("forge_awning_camp", "forge_awning", 119.5, 129.0, 0.92),
        prop("fanal_nolwenn", "fanal", 145.5, 102.0, 1.12),
        prop("hearth_camp", "hearth_fire", 128.0, 122.0, 1.0),
        prop("anvil_wreck", "forge_anvil", 122.5, 127.8, 0.95),
        prop("woodpile_camp", "woodpile_shed", 139.0, 118.5, 0.90),
        prop("signpost_camp", "signpost_wood", 117.5, 118.2, 0.92),
        prop("bench_camp", "stone_bench_fence", 130.5, 116.8, 0.92),
        prop("barrels_camp_1", "barrels_crates", 120.5, 113.5, 0.92),
        prop("barrels_camp_2", "barrels_crates", 131.0, 124.2, 0.90, True),
        prop("barrels_camp_3", "barrels_crates", 111.8, 122.2, 0.92),
        prop("nets_rack_camp_1", "fishing_nets_rack", 116.0, 122.0, 0.95),
        prop("nets_rack_camp_2", "fishing_nets_rack", 131.5, 129.5, 0.92, True),
        prop("traps_camp_1", "lobster_traps", 111.5, 114.5, 0.92),
        prop("traps_camp_2", "lobster_traps", 135.5, 122.5, 0.92, True),
        prop("clothesline_camp", "clothesline_post", 138.0, 115.0, 0.90),
        prop("skiff_camp_1", "beached_skiff", 110.5, 108.5, 0.92),
        prop("skiff_camp_2", "beached_skiff", 119.0, 138.5, 0.94, True),
        prop("driftwood_spit_1", "driftwood_log", 133.5, 141.0, 0.95),
        prop("driftwood_spit_2", "driftwood_log", 114.5, 140.5, 0.90, True),
        prop("lantern_pier_ph", "street_lantern", 108.5, 114.8, 0.95),
        prop("lantern_camp_mid", "street_lantern", 125.0, 116.5, 0.95),
        prop("lantern_camp_s", "street_lantern", 124.5, 124.5, 0.92),
        prop("lantern_nolwenn", "street_lantern", 139.0, 105.0, 0.95),
        prop("bollard_pen_hir_1", "pier_bollard", 98.5, 116.5, 0.90),
        prop("bollard_pen_hir_2", "pier_bollard", 103.5, 120.5, 0.90),
        prop("bollard_pen_hir_3", "pier_bollard", 100.6, 120.5, 0.88),
        # Low dry-stone windbreak walls around the salvage camp
        prop("wall_camp_h1", "stone_wall_h", 137.0, 130.5, 0.95),
        prop("wall_camp_h2", "stone_wall_h", 140.2, 130.5, 0.95),
        prop("wall_camp_v1", "stone_wall_v", 142.5, 124.0, 0.95),
        prop("wall_camp_v2", "stone_wall_v", 142.5, 127.5, 0.95),
        prop("wall_camp_h3", "stone_wall_h", 128.0, 106.5, 0.92),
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
        # sea_arch (1), sea_needle (3), sea_stack (5), shipwreck_ribs (1), reef_cluster (3), kelp_bed (4), cardinal_beacon (1)
        prop("sea_ambush_buoy", "sea_buoy", 42.0, 86.0, 1.15),
        prop("salvage_abyss_chest", "salvage_chest", 66.0, 136.0, 1.0),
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
        prop("reef_cluster_tp_1", "reef_cluster", 20.0, 76.0, 1.1),
        prop("reef_cluster_tp_2", "reef_cluster", 38.0, 116.0, 1.0, True),
        prop("reef_cluster_tp_3", "reef_cluster", 74.0, 100.0, 1.05),
        prop("kelp_bed_tp_1", "kelp_bed", 28.0, 94.0, 1.15),
        prop("kelp_bed_tp_2", "kelp_bed", 52.0, 82.0, 1.1, True),
        prop("kelp_bed_tp_3", "kelp_bed", 70.0, 116.0, 1.12),
        prop("kelp_bed_tp_4", "kelp_bed", 34.0, 142.0, 1.15, True),

        # --- North-Central & NW Sheer Promontory (ruined watchtower + summit seal!) ---
        prop("watchtower_pen_hir", "ruined_watchtower", 94.0, 18.0, 1.08),
        prop("calvaire_promontory", "calvaire_breton", 68.0, 26.5, 0.96),
        prop("dolmen_seal_arch", "dolmen", 46.0, 17.0, 1.20),
        prop("menhir_seal_w", "menhir", 38.0, 23.0, 1.16),
        prop("menhir_seal_e", "menhir", 53.0, 23.0, 1.12, True),
        prop("stele_menhir_gale", "menhir", 62.0, 22.0, 1.05, True),
        prop("cairn_pen_hir_prop", "cairn_intact", 30.0, 18.0, 1.05),
        prop("spectral_cache_ph_prop", "spectral_cache", 82.0, 14.0, 0.98),
        prop("cairn_rubble_wayside", "cairn_rubble", 75.5, 25.5, 1.0),
        prop("wall_tower_h", "stone_wall_h", 92.0, 23.0, 0.95),
        prop("pine_promontory_1", "maritime_pine", 70.0, 16.5, 1.0),
        prop("pine_promontory_2", "maritime_pine", 36.0, 12.5, 0.96, True),
        prop("cypress_promontory", "windswept_cypress", 98.5, 22.0, 0.95),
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
        prop("lantern_tas_pois_pier", "street_lantern", 70.5, 57.5, 0.95),
        prop("lantern_watchtower", "street_lantern", 90.0, 19.5, 0.92),
        prop("bollard_tas_pois_1", "pier_bollard", 71.5, 62.5, 0.90),
        prop("bollard_tas_pois_2", "pier_bollard", 77.2, 66.5, 0.90),
        prop("driftwood_tp_cove", "driftwood_log", 67.5, 56.5, 0.90),
    ]

    # =========================================================================
    # 6. LIGHTS_FX LAYER
    # =========================================================================
    lights_fx_objects: list[dict[str, Any]] = [
        # Warm amber camp, jetty, fanal, watchtower & buoy beacons
        fx_obj("camp_hearth_light", "hearth", 128.0, 122.0, 14.5, "#ff9138", 1.38, 0.35),
        fx_obj("camp_forge_glow", "hearth", 122.5, 127.8, 9.0, "#ff7c2c", 0.95, 0.32),
        fx_obj("pier_pen_hir_lantern", "lantern", 108.5, 114.8, 11.5, "#f2ad4f", 1.05, 0.22),
        fx_obj("camp_mid_lantern", "lantern", 125.0, 116.5, 11.0, "#f4b256", 1.05, 0.20),
        fx_obj("camp_south_lantern", "lantern", 124.5, 124.5, 10.0, "#f0a94c", 0.95, 0.20),
        fx_obj("nolwenn_lantern", "lantern", 139.0, 105.0, 10.5, "#f2ad4f", 1.0, 0.20),
        fx_obj("fanal_nolwenn_fire", "hearth", 145.5, 102.0, 22.0, "#ffa63f", 1.70, 0.34),
        fx_obj("watchtower_lantern", "lantern", 90.0, 19.5, 11.0, "#f2ad4f", 1.0, 0.22),
        fx_obj("sea_lane_buoy_glow", "lantern", 92.0, 138.0, 12.0, "#f6b24d", 1.08, 0.24),
        fx_obj("cardinal_tp_beacon", "lantern", 84.0, 126.0, 9.5, "#f5be5b", 0.90, 0.25),
        fx_obj("sea_ambush_lantern", "lantern", 42.0, 86.0, 11.5, "#f0a94c", 1.15, 0.28),
        fx_obj("pier_tas_pois_lantern", "lantern", 70.5, 57.5, 10.5, "#e9ab56", 0.95, 0.22),

        # Cyan arcane runes across summit & spectral cache
        fx_obj("seal_dolmen_rune", "rune", 46.0, 19.0, 14.0, "#56e3dc", 1.35, 0.24),
        fx_obj("seal_menhir_w_rune", "rune", 38.0, 23.0, 10.0, "#4ed5d6", 1.1, 0.26),
        fx_obj("stele_gale_rune", "rune", 62.0, 24.0, 10.0, "#5ef4ed", 1.15, 0.22),
        fx_obj("spectral_cache_ph_rune", "rune", 82.0, 14.0, 9.5, "#66efe8", 1.18, 0.30),
        fx_obj("wayside_rune_glow", "rune", 78.0, 29.0, 10.0, "#42cad6", 1.0, 0.25),

        # Tas de Pois marine hazards & drifting fog bank
        fx_obj("whirlpool_tas_pois_1", "whirlpool", 58.0, 102.0, 10.0, "#2c5f68", 1.0, 0.16, {"pullStrength": 0.48}),
        fx_obj("whirlpool_tas_pois_2", "whirlpool", 28.0, 126.0, 10.0, "#244e59", 1.05, 0.18, {"pullStrength": 0.52}),
        fx_obj("fog_bank_pen_hir", "fog_bank", 64.0, 134.0, 18.0, "#8ea3ad", 0.92, 0.10, {"conceals": "salvage_pen_hir_abyss"}),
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
            ("from_pier_pen_hir", tile_of(102.0, 118.0), land_targets),
            ("from_pier_tas_pois", tile_of(74.0, 66.0), land_targets),
        ],
        water_anchor_names={
            "boat_start_pen_hir", "sea_lane_crozon", "whirlpool_tas_pois_1",
            "whirlpool_tas_pois_2", "fog_bank_pen_hir", "salvage_pen_hir_abyss",
            "reef_tas_pois_1", "reef_tas_pois_2", "reef_tas_pois_3", "reef_tas_pois_4",
            "pen_hir_sea_ambush",
        },
        pier_water_starts=[
            ("pier_pen_hir", tile_of(92.0, 118.0)),
            ("pier_tas_pois", tile_of(74.0, 74.0)),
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
                "imageheight": 1024,
                "tilewidth": 128,
                "tileheight": 128,
                "tilecount": 64,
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
