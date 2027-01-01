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


def coastal_lobe(tx: float, ty: float, cx: float, cy: float, rx: float, ry: float, phase: float, a1: float = 0.14, a2: float = 0.08, a3: float = 0.05) -> float:
    dx = (tx - cx) / rx
    dy = (ty - cy) / ry
    ang = math.atan2(dy, dx)
    wobble = 1.0 + a1 * math.sin(ang * 3.0 + phase) + a2 * math.cos(ang * 5.0 - phase * 1.4) + a3 * math.sin(ang * 7.0 + phase * 0.7)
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
    # 1. GID ranges
    for i in range(W * H):
        assert 1 <= ground[i] <= 32, f"Invalid ground GID {ground[i]} at idx {i}"
        assert 0 <= decals[i] <= 32, f"Invalid decal GID {decals[i]} at idx {i}"
        assert 0 <= elev[i] <= 4, f"Invalid elev {elev[i]} at idx {i}"

    # 2. Prop IDs & no props on stair tiles & no anchor overlap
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

    # 3. Gameplay anchors vs solid prop colliders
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

    # 4. Walkable BFS blocking tiles inside solid prop colliders
    blocked_tiles = 0
    for ty in range(H):
        for tx in range(W):
            if elev[idx(tx, ty)] >= 1 and is_tile_blocked(tx, ty, colliders):
                blocked_tiles += 1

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

    # 7. Check prop spacing so buildings don't clip right on top of each other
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
            d = coastal_lobe(tx, ty, 13.8, 63.5, 15.8, 16.5, phase=0.4, a1=0.13, a2=0.07, a3=0.05)
            # Carve gentle cove notch just north of pier (x~54..60, z~100..108)
            cove_dist = ((tx - 29.0) / 4.2) ** 2 + ((ty - 51.0) / 4.0) ** 2
            if d <= 1.0 and cove_dist > 1.0:
                if d > 0.84:
                    g = rng.choice([GID_SHINGLE_PEBBLES, GID_TIDAL_POOLS, GID_WET_SAND]) if ty >= 52 else GID_CLIFF_WET_KELP
                    dec = GID_SAND_SHELLS if (g == GID_WET_SAND and rng.random() < 0.3) else 0
                else:
                    g = GID_WET_SAND if rng.random() < 0.58 else GID_SHINGLE_PEBBLES
                    dec = GID_SAND_SHELLS if rng.random() < 0.22 else 0
                set_tile(ground, elev, decals, tx, ty, g, 1, dec)

    # Ensure hamlet north headland reaches fisherman_tall_n2 (51.5, 101) & soazig (54, 108) cleanly
    for ty in range(48, 56):
        for tx in range(21, 29):
            if ((tx - 25.0) / 4.5) ** 2 + ((ty - 52.0) / 4.4) ** 2 <= 1.05:
                set_tile(ground, elev, decals, tx, ty, GID_COASTAL_GRASS if rng.random() < 0.55 else GID_GORSE_MOOR, 2, 0)

    # Elevated hamlet terrace (elev 2) — multi-lobe organic coastal turf
    for ty in range(47, 76):
        for tx in range(3, 27):
            d = coastal_lobe(tx, ty, 13.5, 63.5, 12.8, 13.6, phase=0.4, a1=0.11, a2=0.06, a3=0.04)
            if d <= 0.98:
                r = rng.random()
                if r < 0.38:
                    g = GID_COASTAL_GRASS
                elif r < 0.68:
                    g = GID_HEATHER
                elif r < 0.88:
                    g = GID_GORSE_MOOR
                else:
                    g = GID_HEATHER_BLOOM
                dec = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.18) else 0
                set_tile(ground, elev, decals, tx, ty, g, 2, dec)

    # Guarantee flat elev=2 footprint under core hamlet & apple orchard
    set_rect(ground, elev, decals, 5, 51, 25, 73, GID_COASTAL_GRASS, 2, 0)
    # Trim far corners so silhouette stays natural & scalloped
    for tx, ty in [(5, 51), (5, 52), (6, 51), (5, 72), (5, 73), (6, 73), (25, 72), (25, 73), (24, 73)]:
        set_tile(ground, elev, decals, tx, ty, GID_SHINGLE_PEBBLES, 1, 0)

    # Guarantee forage_heather_ker_ys (14,106)=(7,53) and forage_apples_ker_ys (28,144)=(14,72) stay flat elev=2 with no higher neighbor
    for ty in range(51, 56):
        for tx in range(5, 10):
            set_tile(ground, elev, decals, tx, ty, GID_HEATHER_BLOOM if (tx + ty) % 3 == 0 else GID_GORSE_MOOR, 2, 0)
    for ty in range(70, 75):
        for tx in range(11, 17):
            set_tile(ground, elev, decals, tx, ty, GID_COASTAL_GRASS if rng.random() < 0.65 else GID_GARDEN_SOIL, 2, 0)

    # Quarter 1: Placette du Puits & Calvaire around spawn_ker_ys (34, 122) -> tile (17, 61)
    for ty in range(58, 65):
        for tx in range(13, 21):
            if (tx, ty) in ((13, 58), (20, 58), (13, 64), (20, 64)):
                set_tile(ground, elev, decals, tx, ty, GID_COBBLE_ALLEY, 2, 0)
            else:
                g = GID_COBBLE_PLAZA if rng.random() < 0.78 else GID_COBBLE
                dec = GID_COBBLE_MOSS if rng.random() < 0.14 else 0
                set_tile(ground, elev, decals, tx, ty, g, 2, dec)

    # Quarter 2: Rue de l'Ancre (leading NW to tavern_door (24,114) and tight west alley)
    for ty in range(54, 60):
        for tx in range(8, 22):
            g = GID_COBBLE_ALLEY if rng.random() < 0.72 else GID_COBBLE
            dec = GID_COBBLE_MOSS if rng.random() < 0.18 else 0
            set_tile(ground, elev, decals, tx, ty, g, 2, dec)
    # Tavern courtyard apron (elev 2)
    set_rect(ground, elev, decals, 9, 55, 16, 58, GID_COBBLE_PLAZA, 2, 0)
    # North coastal lane (Venelle du Lavoir toward fisherman_tall_n2 & soazig)
    for tx, ty in [
        (16, 50), (17, 50), (18, 50), (19, 50), (20, 50), (21, 50),
        (21, 51), (22, 51), (23, 52), (24, 52), (25, 52), (26, 53), (27, 54),
        (22, 52), (22, 53), (22, 54), (23, 54), (24, 54), (25, 54),
        (14, 50), (14, 51), (14, 52), (14, 53), (15, 53),
    ]:
        set_tile(ground, elev, decals, tx, ty, GID_PACKED_LANE if ty < 52 else GID_COBBLE_ALLEY, 2, 0)
    # Expand north terrace around soazig (54,108) -> tile (27,54) so higher=[]!
    for ty in range(52, 57):
        for tx in range(25, 29):
            set_tile(ground, elev, decals, tx, ty, GID_COBBLE if tx <= 27 else GID_QUAY_GRANITE, 2, 0)

    # Quarter 3: Quai & Cale des Pêcheurs (east quay promenade + granite wall + cobble slipway!)
    set_rect(ground, elev, decals, 21, 56, 26, 67, GID_COBBLE_ALLEY, 2, 0)
    # Quay granite rim (elev=2, steps down smoothly at pier stairs & slipway!)
    for ty in range(52, 68):
        set_tile(ground, elev, decals, 26, ty, GID_QUAY_GRANITE, 2, 0)
    # Keep corentin (52,128)=(26,64) and rozenn (42,118)=(21,59) flat elev=2 with quay_granite
    for ty in range(62, 67):
        for tx in range(24, 28):
            set_tile(ground, elev, decals, tx, ty, GID_QUAY_GRANITE if tx >= 26 else GID_COBBLE, 2, 0)
    # Wait: east apron below quay (tx=27..29, ty=55..67) is elev=1 foreshore pebbles & tidal pools
    for ty in range(55, 69):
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
    # Secondary timber deck jetty & stone boat slipway (south of main pier, x=54..62, z=120..134)
    for ty in (60, 61):
        set_tile(ground, elev, decals, 27, ty, GID_SLIPWAY_COBBLE, 1, 0)
        set_tile(ground, elev, decals, 28, ty, GID_SLIPWAY_COBBLE, 1, 0)
        set_tile(ground, elev, decals, 29, ty, GID_SLIPWAY_COBBLE, 1, 0)
        set_tile(ground, elev, decals, 30, ty, GID_OCEAN, 0, GID_OCEAN_FOAM)
        set_tile(ground, elev, decals, 31, ty, GID_OCEAN, 0, 0)
    # Ensure corentin (52,128)=(26,64) has zero higher neighbor (buffer tx=27 elev=1, tx=25..26 elev=2)
    set_tile(ground, elev, decals, 27, 63, GID_QUAY_GRANITE, 2, 0)
    set_tile(ground, elev, decals, 27, 64, GID_QUAY_GRANITE, 2, 0)
    set_tile(ground, elev, decals, 27, 65, GID_QUAY_GRANITE, 2, 0)
    # Secondary small timber boat jetty at z=132..134 (ty=66..67)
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

    # Quarter 4: Venelle de la Forge & Clos de Katell (walled gardens & forge lane!)
    for ty in range(60, 69):
        for tx in range(7, 14):
            set_tile(ground, elev, decals, tx, ty, GID_PACKED_LANE if tx <= 9 else GID_COBBLE_ALLEY, 2, 0)
    for ty in range(65, 69):
        for tx in range(8, 25):
            set_tile(ground, elev, decals, tx, ty, GID_COBBLE_ALLEY if ty <= 67 else GID_PACKED_LANE, 2, 0)
    # Katell's kitchen garden & orchard soil beds
    set_rect(ground, elev, decals, 17, 69, 20, 71, GID_GARDEN_SOIL, 2, 0)
    set_rect(ground, elev, decals, 11, 70, 14, 72, GID_GARDEN_SOIL, 2, 0)
    # Packed lane connecting orchard -> square
    for ty in range(65, 74):
        set_tile(ground, elev, decals, 15, ty, GID_PACKED_LANE, 2, 0)
        set_tile(ground, elev, decals, 16, ty, GID_PACKED_LANE, 2, 0)

    # =========================================================================
    # 2. NE ISLAND — Îlot de la Chapelle (elev 1..2, sculpted parish headland)
    #    World x in [96..152], z in [12..68] -> tx in [48..76], ty in [6..34]
    # =========================================================================
    for ty in range(5, 36):
        for tx in range(46, 77):
            d = coastal_lobe(tx, ty, 61.5, 21.0, 13.8, 13.2, phase=1.7, a1=0.14, a2=0.09, a3=0.05)
            # Carve landing cove on west side around (tx=48..52, ty=23..26)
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
            d = coastal_lobe(tx, ty, 61.5, 20.6, 10.6, 10.2, phase=1.7, a1=0.12, a2=0.07, a3=0.04)
            if d <= 0.98:
                r = rng.random()
                g = GID_COASTAL_GRASS if r < 0.42 else (GID_HEATHER if r < 0.72 else GID_GORSE_MOOR)
                dec = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.22) else 0
                set_tile(ground, elev, decals, tx, ty, g, 2, dec)

    # Guarantee flat elev=2 around chapel_yann (124,34)=(62,17), fanal_gwenola (138,52)=(69,26), spectral_cache (110,26)=(55,13), cove_boat (104,48)=(52,24)
    set_rect(ground, elev, decals, 53, 12, 66, 20, GID_COASTAL_GRASS, 2, 0)
    set_rect(ground, elev, decals, 65, 22, 71, 28, GID_COASTAL_GRASS, 2, 0)
    set_rect(ground, elev, decals, 51, 22, 56, 26, GID_COBBLE_PLAZA, 2, 0)

    # Parish flagstone enclosure & walkways (ancient paving near spectral cache)
    set_rect(ground, elev, decals, 59, 15, 65, 19, GID_COBBLE_PLAZA, 2, 0)
    set_rect(ground, elev, decals, 54, 12, 57, 14, GID_ANCIENT_PAVING, 2, 0)
    # Path from landing (52,24) -> chapel (62,17) -> fanal (69,26) -> spectral cache (55,13)
    for tx, ty in [
        (52, 23), (53, 22), (54, 21), (55, 20), (56, 19), (57, 19), (58, 18), (59, 18),
        (56, 18), (56, 17), (56, 16), (56, 15), (55, 15), (55, 14),
        (63, 19), (64, 20), (65, 21), (66, 22), (66, 23), (67, 24), (67, 25), (68, 25), (68, 26), (69, 26),
        (57, 21), (58, 20), (60, 20), (61, 19),
    ]:
        for dx, dy in ((0, 0), (1, 0), (0, 1)):
            if elev[idx(tx + dx, ty + dy)] == 2:
                set_tile(ground, elev, decals, tx + dx, ty + dy, GID_COBBLE_ALLEY if (tx + dy) % 2 == 0 else GID_PACKED_LANE, 2, 0)

    # Chapel quay landing & smooth 2-tile-wide stone stairs (elev 1 -> 2)
    set_rect(ground, elev, decals, 48, 22, 50, 26, GID_QUAY_GRANITE, 1, 0)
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
    # 3. NW BLUFF — Promontoire du Menhir & Dolmen (elev 1..4 stepped crags!)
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
                g = GID_GORSE_MOOR if rng.random() < 0.52 else (GID_HEATHER if rng.random() < 0.7 else GID_RUBBLE)
                set_tile(ground, elev, decals, tx, ty, g, 2, GID_HEATHER_BLOOM if rng.random() < 0.14 else 0)

    # Mid cliff slope ring elev 3
    for ty in range(4, 24):
        for tx in range(4, 27):
            d = coastal_lobe(tx, ty, 15.2, 13.8, 10.6, 9.6, phase=2.6, a1=0.09, a2=0.05, a3=0.03)
            if d <= 0.98:
                g = GID_CLIFF_STRATA if rng.random() < 0.4 else (GID_GORSE_MOOR if rng.random() < 0.5 else GID_RUBBLE)
                set_tile(ground, elev, decals, tx, ty, g, 3, GID_CLIFF_LICHEN if (g == GID_CLIFF_STRATA and rng.random() < 0.25) else 0)

    # Summit plateau elev 4 (Menhir, Cairn, Dolmen, Boss Sonneur, Cliff Vista)
    for ty in range(5, 19):
        for tx in range(5, 26):
            if (tx, ty) in ((5, 18), (6, 18), (25, 18), (25, 5), (5, 5)):
                continue
            r = rng.random()
            g = GID_HEATHER_BLOOM if r < 0.30 else (GID_GORSE_MOOR if r < 0.62 else GID_HEATHER)
            set_tile(ground, elev, decals, tx, ty, g, 4, 0)

    # Guarantee flat elev=4 buffer around summit anchors (no higher neighbor exists above elev=4 anyway!)
    set_rect(ground, elev, decals, 6, 8, 25, 17, GID_HEATHER, 4, 0)
    # Ancient paving megalithic sanctuary plaza & ritual rings atop summit
    set_rect(ground, elev, decals, 11, 9, 17, 13, GID_ANCIENT_PAVING, 4, 0)
    set_rect(ground, elev, decals, 19, 10, 25, 16, GID_ANCIENT_PAVING, 4, 0)
    for tx, ty in [
        (8, 10), (9, 10), (10, 10), (8, 11), (8, 12), (8, 13), (8, 14),
        (9, 14), (10, 14), (11, 14), (12, 14), (13, 14), (14, 14),
        (15, 14), (16, 14), (17, 14), (18, 14), (18, 13), (18, 12), (18, 11),
        (19, 11), (20, 11), (21, 11), (22, 11), (23, 11), (24, 11),
        (20, 17), (21, 17), (22, 17), (20, 18), (21, 18), (22, 18),
    ]:
        g = GID_RUBBLE_RUNE if (tx, ty) in ((14, 11), (21, 13), (24, 11), (21, 18)) else GID_ANCIENT_PAVING
        set_tile(ground, elev, decals, tx, ty, g, 4, 0)

    # Buffer forage_peat_menhir (18,48)=(9,24) at elev=2 cleanly away from elev=3
    set_rect(ground, elev, decals, 6, 22, 12, 26, GID_PEAT, 2, 0)
    set_tile(ground, elev, decals, 9, 24, GID_PEAT_PUDDLE, 2, 0)
    set_tile(ground, elev, decals, 8, 24, GID_PEAT, 2, 0)
    set_tile(ground, elev, decals, 10, 24, GID_PEAT, 2, 0)
    # Keep row ty=22..23 elev=2/3 stepped properly (no elev=3 adjacent to (9,24)!)
    for tx in range(7, 12):
        set_tile(ground, elev, decals, tx, 23, GID_PEAT, 2, 0)
        set_tile(ground, elev, decals, tx, 22, GID_RUBBLE, 2, 0)
        set_tile(ground, elev, decals, tx, 21, GID_CLIFF_STRATA, 3, 0)

    # Explicit walkable carved stone switchback staircase from pier_menhir (60,56)=(30,28) -> elev 1->2->3->4!
    # pier_menhir (elev 1)
    set_rect(ground, elev, decals, 28, 27, 31, 29, GID_PIER, 1, 0)
    set_tile(ground, elev, decals, 31, 27, GID_PIER_ROPE, 1, 0)
    set_tile(ground, elev, decals, 30, 29, GID_TIMBER_DECK, 1, 0)
    set_tile(ground, elev, decals, 29, 28, GID_TIMBER_DECK, 1, 0)
    # Landing quay terrace (elev 1) — includes forage_salt_menhir (52,58)=(26,29) cleanly buffered from elev=2!
    set_rect(ground, elev, decals, 24, 27, 27, 31, GID_SHINGLE_PEBBLES, 1, 0)
    set_rect(ground, elev, decals, 24, 27, 27, 29, GID_QUAY_GRANITE, 1, 0)
    set_tile(ground, elev, decals, 24, 28, GID_QUAY_GRANITE, 1, 0)
    set_tile(ground, elev, decals, 24, 29, GID_QUAY_GRANITE, 1, 0)
    # Flight 1 (elev 1 -> 2, stone_stairs_ew going West along ty=26..27)
    for ty in (26, 27):
        set_tile(ground, elev, decals, 23, ty, GID_STAIRS_EW, 1, 0)
        set_tile(ground, elev, decals, 22, ty, GID_STAIRS_EW, 2, 0)
    # Ensure forage_salt_menhir (26,29) has zero higher neighbor (row ty=28 is elev=1 quay/stair, tx=25..27 elev=1)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            set_tile(ground, elev, decals, 26 + dx, 29 + dy, GID_WET_SAND if dy >= 0 else GID_QUAY_GRANITE, 1, 0)
    # Also ensure tx=24..27, ty=27..28 is elev=1 so stair (23,27) touches flat quay
    set_tile(ground, elev, decals, 24, 27, GID_QUAY_GRANITE, 1, 0)
    set_tile(ground, elev, decals, 24, 28, GID_QUAY_GRANITE, 1, 0)
    # Mid switchback bench (elev 2, leads west toward peat & north to Flight 2)
    set_rect(ground, elev, decals, 17, 25, 21, 27, GID_PACKED_LANE, 2, 0)
    for tx in range(12, 18):
        set_tile(ground, elev, decals, tx, 25, GID_PACKED_LANE, 2, 0)
        set_tile(ground, elev, decals, tx, 24, GID_PACKED_LANE, 2, 0)
    # Flight 2 (elev 2 -> 3, stone_stairs_ns going North along tx=18..19)
    for tx in (18, 19):
        set_tile(ground, elev, decals, tx, 24, GID_STAIRS_NS, 2, 0)
        set_tile(ground, elev, decals, tx, 23, GID_STAIRS_NS, 3, 0)
    # Upper switchback bench (elev 3)
    set_rect(ground, elev, decals, 16, 19, 21, 22, GID_PACKED_LANE, 3, 0)
    # Flight 3 (elev 3 -> 4, stone_stairs_ns going North along tx=16..17 into summit ancient paving!)
    for tx in (16, 17):
        set_tile(ground, elev, decals, tx, 18, GID_STAIRS_NS, 3, 0)
        set_tile(ground, elev, decals, tx, 17, GID_STAIRS_NS, 4, 0)
    # Ensure skirmish_dolmen (42,36)=(21,18) sits cleanly on elev=4 plateau with no higher neighbor
    set_rect(ground, elev, decals, 19, 17, 23, 19, GID_ANCIENT_PAVING, 4, 0)

    # Clear approach water east of pier_menhir (60,56)=(30,28) and dock (66,56)=(33,28)
    for tx in range(32, 36):
        for ty in range(25, 32):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if tx == 32 else 0)

    # =========================================================================
    # 4. PROPS LAYER (~155 hand-composed props across all 4 zones)
    # =========================================================================
    props_objects: list[dict[str, Any]] = [
        # --- HAVRE DE KER-YS: 16 DENSE BRETON BUILDINGS (tall facades on north!) ---
        prop("tavern_ancre_ys", "tavern", 24.0, 108.0, 1.0),
        prop("longere_north_w", "longere_slate", 35.0, 106.0, 0.95),
        prop("fisherman_tall_n1", "fisherman_house_tall", 44.5, 105.0, 0.96, True),
        prop("fisherman_tall_n2", "fisherman_house_tall", 51.5, 101.5, 0.90),
        prop("cottage_gable_nw", "cottage_gable", 15.5, 113.0, 0.90, True),
        prop("fisherman_tall_quay", "fisherman_house_tall", 40.5, 111.5, 0.92),
        prop("boathouse_quay_n", "boathouse_shed", 48.0, 110.5, 0.88, True),
        prop("boathouse_slipway", "boathouse_shed", 52.0, 121.5, 0.90),
        prop("cottage_west_alley", "cottage", 13.5, 122.0, 0.90, True),
        prop("forge_awning_erwan", "forge_awning", 15.0, 127.0, 0.92),
        prop("cottage_forge_s", "cottage_gable", 14.5, 136.5, 0.90),
        prop("longere_square_s", "longere_slate", 28.0, 128.0, 0.94, True),
        prop("cottage_katell", "cottage_gable", 42.0, 129.0, 0.92),
        prop("longere_south_e", "longere_slate", 44.5, 138.0, 0.90, True),
        prop("cottage_orchard", "cottage", 32.5, 138.5, 0.88),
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

        # --- Quai & Cale des Pêcheurs ---
        prop("fish_stall_quay", "fish_stall", 45.2, 120.2, 0.95),
        prop("nets_rack_pier", "fishing_nets_rack", 48.0, 114.2, 0.95),
        prop("nets_rack_south", "fishing_nets_rack", 49.0, 125.8, 0.95, True),
        prop("traps_quay_n", "lobster_traps", 46.8, 115.6, 0.90),
        prop("traps_quay_s", "lobster_traps", 50.0, 130.5, 0.95, True),
        prop("barrels_quay", "barrels_crates", 48.8, 119.2, 0.92),
        prop("skiff_slipway", "beached_skiff", 56.2, 125.5, 0.95),
        prop("skiff_north_cove", "beached_skiff", 55.8, 104.2, 0.90, True),
        prop("lantern_quay_pier", "street_lantern", 53.5, 113.8, 0.95),
        prop("lantern_quay_south", "street_lantern", 51.5, 125.2, 0.92),
        prop("bollard_ker_ys_n1", "pier_bollard", 57.5, 114.8, 0.90),
        prop("bollard_ker_ys_n2", "pier_bollard", 61.5, 114.8, 0.90),
        prop("bollard_ker_ys_s1", "pier_bollard", 65.5, 117.6, 0.92),
        prop("bollard_ker_ys_jetty", "pier_bollard", 62.2, 133.2, 0.88),
        prop("driftwood_quay_s", "driftwood_log", 55.0, 138.0, 0.95),
        prop("driftwood_cove_n", "driftwood_log", 57.0, 100.5, 0.88, True),

        # --- Venelle de la Forge & Clos de Katell ---
        prop("anvil_erwan", "forge_anvil", 18.2, 129.2, 0.98),
        prop("woodpile_forge", "woodpile_shed", 12.2, 131.8, 0.92),
        prop("lantern_forge", "street_lantern", 20.6, 130.6, 0.95),
        prop("barrels_forge", "barrels_crates", 21.8, 127.8, 0.88),
        prop("hearth_katell", "hearth_fire", 37.5, 131.8, 0.98),
        prop("woodpile_katell", "woodpile_shed", 45.8, 132.5, 0.92, True),
        prop("lantern_katell", "street_lantern", 38.8, 135.8, 0.95),
        prop("clothesline_katell", "clothesline_post", 34.8, 135.8, 0.92, True),
        # Dry-stone garden walls (wide openings so hero walks freely around!)
        prop("wall_garden_h1", "stone_wall_h", 36.5, 143.5, 0.95),
        prop("wall_garden_h2", "stone_wall_h", 39.5, 143.5, 0.95),
        prop("wall_garden_v1", "stone_wall_v", 41.2, 141.0, 0.95),
        prop("wall_orchard_h1", "stone_wall_h", 23.0, 147.2, 0.92),
        prop("wall_orchard_h2", "stone_wall_h", 26.2, 147.2, 0.92),
        prop("wall_orchard_v1", "stone_wall_v", 21.5, 145.0, 0.92),
        prop("apple_tree_1", "gnarled_apple_tree", 24.0, 144.2, 1.0),
        prop("apple_tree_2", "gnarled_apple_tree", 30.8, 145.5, 0.96, True),

        # --- Ker-Ys Organic Flora & Headland Framing ---
        prop("oak_ker_ys_nw", "oak", 14.5, 102.5, 1.02),
        prop("pine_ker_ys_w", "maritime_pine", 9.8, 118.0, 1.05),
        prop("pine_ker_ys_sw", "maritime_pine", 11.0, 142.0, 1.0, True),
        prop("oak_ker_ys_s", "oak", 35.0, 148.0, 0.98, True),
        prop("pine_ker_ys_se", "maritime_pine", 48.0, 143.5, 0.95),
        prop("gorse_ky_1", "gorse_bush", 10.5, 109.5, 0.95),
        prop("gorse_ky_2", "gorse_bush", 41.0, 99.5, 0.92, True),
        prop("gorse_ky_3", "gorse_bush", 50.0, 136.5, 0.98),
        prop("ferns_ky_1", "coastal_ferns", 18.0, 103.5, 0.95),
        prop("ferns_ky_2", "coastal_ferns", 26.5, 134.5, 0.92, True),
        prop("ferns_ky_3", "coastal_ferns", 39.0, 145.8, 0.90),
        prop("heather_ky_1", "heather_tuft", 12.2, 108.5, 0.92),
        prop("heather_ky_2", "heather_tuft", 48.0, 98.5, 0.95, True),
        prop("heather_ky_3", "heather_tuft", 29.0, 102.0, 0.90),
        prop("boulder_ky_w", "boulder", 8.5, 131.5, 0.92),
        prop("crag_ky_n", "cliff_crag", 33.0, 96.5, 0.88),

        # --- CENTRAL BAY: Rade de Crozon (open shipping lanes + rich sea rocks!) ---
        prop("sea_guardian_buoy_prop", "sea_buoy", 88.0, 62.0, 1.1),
        prop("salvage_fog_chest_prop", "salvage_chest", 120.0, 110.0, 1.0),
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

        # --- NE ISLAND: Îlot de la Chapelle ---
        prop("chapel_building", "chapel", 124.0, 28.0, 1.08),
        prop("fanal_beacon", "fanal", 140.0, 48.0, 1.1),
        prop("spectral_cache_prop", "spectral_cache", 110.0, 25.0, 0.95),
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
        prop("lantern_chapel_door", "street_lantern", 120.5, 32.8, 0.95),
        prop("lantern_fanal_path", "street_lantern", 134.5, 49.0, 0.95),
        prop("lantern_chapel_pier", "street_lantern", 96.5, 45.2, 0.92),
        prop("bollard_chapel_1", "pier_bollard", 86.0, 46.6, 0.90),
        prop("bollard_chapel_2", "pier_bollard", 91.5, 50.8, 0.90),
        prop("barrels_chapel_landing", "barrels_crates", 104.5, 43.5, 0.90),
        prop("skiff_chapel_cove", "beached_skiff", 106.5, 56.5, 0.92, True),
        prop("driftwood_chapel", "driftwood_log", 126.0, 62.5, 0.92),
        prop("gorse_chapel_1", "gorse_bush", 127.0, 53.0, 0.95),
        prop("gorse_chapel_2", "gorse_bush", 108.0, 34.0, 0.90, True),
        prop("ferns_chapel_1", "coastal_ferns", 136.0, 38.0, 0.92),
        prop("heather_chapel_1", "heather_tuft", 122.0, 58.0, 0.95),
        prop("crag_chapel_n", "cliff_crag", 136.0, 22.0, 0.92),
        prop("boulder_chapel_e", "boulder", 145.0, 34.0, 0.90, True),

        # --- NW BLUFF: Promontoire du Menhir & Dolmen ---
        prop("menhir_grand", "menhir", 28.0, 18.0, 1.22),
        prop("dolmen_arch", "dolmen", 44.0, 32.0, 1.12),
        prop("cairn_intact_prop", "cairn_intact", 18.0, 26.0, 1.0),
        prop("cairn_rubble_prop", "cairn_rubble", 48.0, 18.5, 1.02),
        prop("wall_ritual_h", "stone_wall_h", 23.5, 22.5, 0.90),
        prop("pine_bluff_w", "maritime_pine", 12.0, 34.0, 1.02),
        prop("pine_bluff_ne", "maritime_pine", 52.0, 28.0, 0.95, True),
        prop("oak_bluff_w", "oak", 12.5, 42.0, 0.96),
        prop("crag_bluff_1", "cliff_crag", 20.0, 13.5, 1.0),
        prop("crag_bluff_2", "cliff_crag", 52.5, 40.5, 0.95, True),
        prop("boulder_bluff_1", "boulder", 28.5, 44.5, 0.98),
        prop("boulder_bluff_2", "boulder", 15.0, 52.0, 0.88, True),
        prop("gorse_bluff_1", "gorse_bush", 24.0, 38.0, 0.95),
        prop("gorse_bluff_2", "gorse_bush", 38.0, 18.0, 0.90, True),
        prop("ferns_bluff_1", "coastal_ferns", 34.0, 42.0, 0.92),
        prop("ferns_bluff_2", "coastal_ferns", 14.0, 30.0, 0.92, True),
        prop("heather_bluff_1", "heather_tuft", 22.0, 42.0, 0.95),
        prop("heather_bluff_2", "heather_tuft", 38.0, 22.0, 0.90, True),
        prop("heather_bluff_3", "heather_tuft", 26.0, 51.5, 0.92),
        prop("lantern_menhir_pier", "street_lantern", 55.2, 54.0, 0.92),
        prop("bollard_menhir_1", "pier_bollard", 61.5, 54.5, 0.90),
        prop("bollard_menhir_2", "pier_bollard", 57.5, 59.2, 0.90),
        prop("driftwood_menhir_s", "driftwood_log", 49.0, 62.5, 0.92),
    ]

    # =========================================================================
    # 5. LIGHTS_FX LAYER (rich warm lanterns & hearths for night lighting!)
    # =========================================================================
    lights_fx_objects: list[dict[str, Any]] = [
        # Hamlet warm street lanterns & hearths
        fx_obj("tavern_lantern", "lantern", 21.8, 114.2, 12.0, "#f2ad4f", 1.18, 0.24),
        fx_obj("ancre_alley_lantern", "lantern", 29.8, 113.2, 10.5, "#f0a94c", 0.95, 0.20),
        fx_obj("square_nw_lantern", "lantern", 31.8, 117.5, 11.5, "#f4b256", 1.05, 0.18),
        fx_obj("square_se_lantern", "lantern", 37.5, 125.0, 11.5, "#f4b256", 1.05, 0.18),
        fx_obj("quay_pier_lantern", "lantern", 53.5, 113.8, 11.0, "#f2ad4f", 1.05, 0.22),
        fx_obj("pier_ker_ys_lantern", "lantern", 62.0, 115.5, 11.5, "#f2ad4f", 1.05, 0.20),
        fx_obj("quay_south_lantern", "lantern", 51.5, 125.2, 10.5, "#f0a94c", 0.95, 0.20),
        fx_obj("forge_lantern", "lantern", 20.6, 130.6, 10.0, "#f2a54a", 0.95, 0.22),
        fx_obj("katell_lane_lantern", "lantern", 38.8, 135.8, 10.5, "#f4b054", 1.0, 0.20),
        fx_obj("katell_hearth_light", "hearth", 37.5, 131.8, 14.5, "#ff9138", 1.38, 0.35),
        fx_obj("erwan_forge_glow", "hearth", 18.2, 129.2, 9.5, "#ff7c2c", 0.98, 0.32),

        # Chapel island & fanal beacons
        fx_obj("chapel_door_lantern", "lantern", 120.5, 32.8, 11.5, "#f0b45c", 1.08, 0.20),
        fx_obj("fanal_beacon_fire", "hearth", 140.0, 48.0, 22.0, "#ffa63f", 1.70, 0.35),
        fx_obj("fanal_path_lantern", "lantern", 134.5, 49.0, 10.5, "#f2ad4f", 0.95, 0.20),
        fx_obj("pier_chapel_lantern", "lantern", 96.5, 45.2, 10.5, "#f2ad4f", 0.98, 0.20),

        # Bay & Menhir landing
        fx_obj("buoy_lantern", "lantern", 88.0, 62.0, 11.0, "#f0a94c", 1.15, 0.28),
        fx_obj("cardinal_s_beacon", "lantern", 78.0, 126.0, 9.0, "#f5be5b", 0.85, 0.25),
        fx_obj("cardinal_ne_beacon", "lantern", 108.0, 72.0, 9.0, "#f5be5b", 0.85, 0.25),
        fx_obj("pier_menhir_lantern", "lantern", 55.2, 54.0, 10.0, "#e9ab56", 0.92, 0.22),

        # Cyan arcane runes
        fx_obj("menhir_rune_glow", "rune", 28.0, 18.0, 13.5, "#56e3dc", 1.32, 0.22),
        fx_obj("dolmen_rune_glow", "rune", 44.0, 32.0, 11.5, "#4ed5d6", 1.08, 0.25),
        fx_obj("spectral_cache_rune", "rune", 110.0, 25.0, 9.5, "#66efe8", 1.18, 0.30),
        fx_obj("boss_sonneur_rune", "rune", 48.0, 22.0, 12.0, "#42cad6", 1.12, 0.28),

        # Bay marine phenomena & hazards
        fx_obj("whirlpool_central", "whirlpool", 82.0, 84.0, 10.0, "#2c5f68", 1.0, 0.15, {"pullStrength": 0.45}),
        fx_obj("fog_bank_east", "fog_bank", 118.0, 108.0, 18.0, "#8ea3ad", 0.9, 0.1, {"conceals": "salvage_fog_chest"}),
        fx_obj("reef_south_1", "reef", 90.0, 130.0, 6.0, "#3b4c54", 1.0, 0.0, {"damage": 1}),
        fx_obj("reef_mid_north", "reef", 74.0, 56.0, 6.0, "#3b4c54", 1.0, 0.0, {"damage": 1}),
        fx_obj("reef_east_channel", "reef", 102.0, 88.0, 6.0, "#3b4c54", 1.0, 0.0, {"damage": 1}),
    ]

    # =========================================================================
    # 6. GAMEPLAY LAYER (all existing anchor names & coordinates preserved!)
    # =========================================================================
    gameplay_objects: list[dict[str, Any]] = [
        # --- SW Shore: Havre de Ker-Ys ---
        gp_obj("spawn_ker_ys", "spawn", 34.0, 122.0, 2.5, {"zoneId": "crozon_rade", "region": "hamlet"}),
        gp_obj("tavern_door", "exit", 24.0, 114.0, 3.0, {"target": "plate:yann_tavern", "plateId": "yann_tavern", "label": "Taverne L'Ancre d'Ys"}),
        gp_obj("katell_hearth", "npc", 40.0, 134.0, 3.0, {"npcId": "katell", "service": "sanctuary", "region": "hamlet"}),
        gp_obj("forge_anvil", "service", 18.0, 132.0, 3.0, {"service": "forge", "npcId": "erwan", "region": "hamlet"}),
        gp_obj("pier_ker_ys", "pier", 62.0, 116.0, 3.5, {"pierId": "pier_ker_ys", "dockX": 68.0, "dockZ": 116.0}),
        gp_obj("boat_start", "boat_spawn", 70.0, 116.0, 3.0, {"pierId": "pier_ker_ys"}),
        gp_obj("katell", "npc", 40.0, 134.0, 2.5, {"npcId": "katell", "role": "apothecary"}),
        gp_obj("erwan", "npc", 22.0, 133.0, 2.5, {"npcId": "erwan", "role": "blacksmith"}),
        gp_obj("rozenn", "npc", 42.0, 118.0, 2.5, {"npcId": "rozenn", "role": "fishwife"}),
        gp_obj("corentin", "npc", 52.0, 128.0, 2.5, {"npcId": "corentin", "role": "shipwright"}),
        gp_obj("soazig", "npc", 54.0, 108.0, 2.5, {"npcId": "soazig", "role": "smuggler"}),
        gp_obj("forage_heather_ker_ys", "forage", 14.0, 106.0, 2.5, {"resource": "heather", "label": "Bruyère marine"}),
        gp_obj("forage_apples_ker_ys", "forage", 28.0, 144.0, 2.5, {"resource": "apples", "label": "Pommes sauvages"}),

        # --- Central Bay: Rade de Crozon ---
        gp_obj("whirlpool_central", "hazard", 82.0, 84.0, 10.0, {"hazard": "whirlpool", "region": "open_sea"}),
        gp_obj("fog_bank_east", "fog_bank", 118.0, 108.0, 18.0, {"conceals": "salvage_fog_chest", "region": "open_sea"}),
        gp_obj("salvage_fog_chest", "salvage", 120.0, 110.0, 3.5, {"propId": "salvage_chest", "loot": "essence_salvage", "concealed": True}),
        gp_obj("reef_south_1", "hazard", 90.0, 130.0, 6.0, {"hazard": "reef"}),
        gp_obj("reef_mid_north", "hazard", 74.0, 56.0, 6.0, {"hazard": "reef"}),
        gp_obj("reef_east_channel", "hazard", 102.0, 88.0, 6.0, {"hazard": "reef"}),
        gp_obj("sea_guardian_buoy", "encounter", 88.0, 62.0, 5.0, {
            "encounterId": "sea_guardian",
            "target": "encounter:sea_guardian",
            "plateId": "sea_battle",
            "region": "open_sea",
        }),

        # --- NE Island: Îlot de la Chapelle ---
        gp_obj("pier_chapel", "pier", 88.0, 48.0, 3.5, {"pierId": "pier_chapel", "dockX": 82.0, "dockZ": 48.0}),
        gp_obj("cove_boat", "vista", 104.0, 48.0, 4.0, {"target": "plate:cove_boat", "plateId": "cove_boat", "region": "cove"}),
        gp_obj("chapel_yann", "npc", 124.0, 34.0, 3.0, {"npcId": "yann", "service": "boat_upgrade", "region": "cove"}),
        gp_obj("fanal_gwenola", "npc", 138.0, 52.0, 3.0, {"npcId": "gwenola", "service": "chart", "region": "cove"}),
        gp_obj("spectral_cache_chapel", "secret", 110.0, 26.0, 3.0, {
            "secretId": "spectral_cache",
            "target": "secret:spectral_cache",
            "propId": "spectral_cache",
            "region": "cove",
        }),

        # --- NW Bluff: Promontoire du Menhir & Dolmen ---
        gp_obj("pier_menhir", "pier", 60.0, 56.0, 3.5, {"pierId": "pier_menhir", "dockX": 66.0, "dockZ": 56.0}),
        gp_obj("forage_salt_menhir", "forage", 52.0, 58.0, 2.5, {"resource": "salt", "label": "Sel de falaise"}),
        gp_obj("forage_peat_menhir", "forage", 18.0, 48.0, 2.5, {"resource": "peat", "label": "Tourbe de lande"}),
        gp_obj("cliff_menhir_vista", "vista", 16.0, 20.0, 3.5, {"target": "plate:cliff_menhir", "plateId": "cliff_menhir", "region": "barrow"}),
        gp_obj("cairn_menhir", "secret", 18.0, 28.0, 3.0, {
            "secretId": "fractured_cairn",
            "target": "secret:fractured_cairn",
            "propId": "cairn_intact",
            "region": "barrow",
        }),
        gp_obj("skirmish_dolmen", "encounter", 42.0, 36.0, 4.0, {
            "encounterId": "skirmish_dolmen",
            "target": "encounter:skirmish_dolmen",
            "plateId": "dolmen_combat",
            "region": "barrow",
        }),
        gp_obj("menhir_ritual", "plate", 28.0, 22.0, 4.0, {
            "target": "plate:ritual_menhir",
            "plateId": "ritual_menhir",
            "region": "barrow",
        }),
        gp_obj("boss_sonneur", "encounter", 48.0, 22.0, 4.5, {
            "encounterId": "boss_sonneur",
            "target": "encounter:boss_sonneur",
            "plateId": "dolmen_combat",
            "boss": True,
            "region": "barrow",
        }),
    ]

    report = verify_all(
        ground, elev, decals, props_objects, gameplay_objects,
        groups=[
            ("ker_ys_from_pier", tile_of(62.0, 116.0), [
                "spawn_ker_ys", "tavern_door", "katell_hearth", "forge_anvil",
                "katell", "erwan", "rozenn", "corentin", "soazig",
                "forage_heather_ker_ys", "forage_apples_ker_ys",
            ]),
            ("ker_ys_from_spawn", tile_of(34.0, 122.0), [
                "pier_ker_ys", "tavern_door", "katell_hearth", "forge_anvil",
                "katell", "erwan", "rozenn", "corentin", "soazig",
                "forage_heather_ker_ys", "forage_apples_ker_ys",
            ]),
            ("chapel_from_pier", tile_of(88.0, 48.0), [
                "cove_boat", "chapel_yann", "fanal_gwenola", "spectral_cache_chapel",
            ]),
            ("menhir_from_pier", tile_of(60.0, 56.0), [
                "forage_salt_menhir", "forage_peat_menhir", "cliff_menhir_vista",
                "cairn_menhir", "skirmish_dolmen", "menhir_ritual", "boss_sonneur",
            ]),
        ],
        water_anchor_names={
            "boat_start", "whirlpool_central", "fog_bank_east", "salvage_fog_chest",
            "reef_south_1", "reef_mid_north", "reef_east_channel", "sea_guardian_buoy",
        },
        pier_water_starts=[
            ("pier_ker_ys", tile_of(70.0, 116.0)),
            ("pier_chapel", tile_of(80.0, 48.0)),
            ("pier_menhir", tile_of(66.0, 56.0)),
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
