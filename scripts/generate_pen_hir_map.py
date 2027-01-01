#!/usr/bin/env python3
"""
Generate the compact HD-2D Tiled map public/maps/pen_hir.tmj (40x40 tiles x 4m = 160x160m).

Layers (exact 6, matching crozon_rade.tmj & Tiled 1.10):
  1. ground     (tilelayer)    - GIDs 1..16 matching biomes/crozon_coast/tiles_meta.json
  2. elevation  (tilelayer)    - integer values 0..4 (0=sea, 1=shore/pier, 2=landing/ridge, 3=slope, 4=summit)
  3. decals     (tilelayer)    - 0=empty, organic overlays/variants (GIDs 9..16)
  4. props      (objectgroup)  - oblique BD props referencing biomes/crozon_coast/props_atlas.json propId
  5. lights_fx  (objectgroup)  - lantern, hearth, rune, whirlpool, fog_bank, reef
  6. gameplay   (objectgroup)  - world coordinates where 1 px == 1 world meter (tilewidth=4)

Layout:
  - East Sheltered Landing (elev 1-2, x in [106..152], z in [92..148]):
    spawn_pen_hir, pier_pen_hir, boat_start_pen_hir, sea_lane_crozon,
    shipwreck camp cottages/hearth, NPCs malo & nolwenn, forage_pen_hir_salt.
  - East Coastal Isthmus (elev 1-2, x >= 112): connects sheltered landing to promontory flank.
  - West Exposed Tas de Pois Channel (elev 0 water, x in [6..96], z in [64..152]):
    jagged sea stacks, 2 whirlpools, 1 fog bank concealing salvage_pen_hir_abyss,
    reef hazards, and pen_hir_sea_ambush (sea_battle).
  - North-Central & NW Sheer Promontory (elev 1->2->3->4 stepped ramp, x in [16..104], z in [12..68]):
    pier_tas_pois, forage_pen_hir_heather, forage_pen_hir_peat, cairn_pen_hir,
    spectral_cache_pen_hir, stele_pen_hir_gale, pen_hir_vista, pen_hir_wayside_1,
    and summit climax pen_hir_seal.

Reproducible: fixed seed, programmatic assertions for:
  - BFS orthogonal walkability (|de| <= 1) across ALL piers -> cliffside ramp -> summit seal
  - ZERO NPC / forage / secret / stele / vista / encounter sitting below an adjacent higher cliff skirt (higher=[])
  - Exact boat berth water clearance and prop Atlas ID validity
"""

from __future__ import annotations

import json
import random
from collections import deque
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = REPO_ROOT / "public" / "maps" / "pen_hir.tmj"
PROPS_ATLAS_JSON = REPO_ROOT / "public" / "biomes" / "crozon_coast" / "props_atlas.json"

W = 40
H = 40
TILE_PX = 4  # 1 world meter == 1 Tiled pixel -> world x,z in [0, 160]

# Tile GIDs (1-based Tiled convention matching tiles_meta.json)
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


def verify_walkable(elev: list[int], start: tuple[int, int], targets: list[tuple[str, tuple[int, int]]]) -> None:
    """Assert orthogonal BFS connectivity where every step changes elevation by at most 1 and stays on land/pier (>0)."""
    seen = {start}
    q = deque([start])
    while q:
        cx, cy = q.popleft()
        ce = elev[idx(cx, cy)]
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen:
                ne = elev[idx(nx, ny)]
                if ne >= 1 and abs(ne - ce) <= 1:
                    seen.add((nx, ny))
                    q.append((nx, ny))
    for label, tgt in targets:
        if tgt not in seen:
            raise AssertionError(f"Unreachable anchor '{label}' at tile {tgt} (elev={elev[idx(*tgt)]}) from {start}")


def verify_no_higher_cliff_neighbor(elev: list[int], gameplay_objects: list[dict[str, Any]]) -> None:
    """Assert ZERO NPC/forage/secret/stele/vista/encounter/spawn sits below any adjacent higher cliff skirt (8-neighborhood)."""
    checked_types = {"npc", "forage", "secret", "stele", "vista", "encounter", "spawn"}
    marine_names = {"pen_hir_sea_ambush"}
    for obj in gameplay_objects:
        if obj["type"] not in checked_types or obj["name"] in marine_names:
            continue
        tx, ty = tile_of(obj["x"], obj["y"])
        ce = elev[idx(tx, ty)]
        assert ce >= 1, f"Land anchor '{obj['name']}' sits in water (tile {(tx, ty)}, elev={ce})"
        higher = []
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                nx, ny = tx + dx, ty + dy
                if 0 <= nx < W and 0 <= ny < H:
                    ne = elev[idx(nx, ny)]
                    if ne > ce:
                        higher.append((nx, ny, ne))
        if higher:
            raise AssertionError(
                f"Anchor '{obj['name']}' ({obj['type']}) at ({obj['x']},{obj['y']}) tile {(tx, ty)} elev={ce} "
                f"sits below higher cliff skirt neighbors: {higher}"
            )


def verify_water_anchors(elev: list[int], gameplay_objects: list[dict[str, Any]]) -> None:
    water_types = {"boat_spawn", "exit_zone", "hazard", "fog_bank", "salvage"}
    water_names = {"pen_hir_sea_ambush"}
    for obj in gameplay_objects:
        if obj["type"] in water_types or obj["name"] in water_names:
            tx, ty = tile_of(obj["x"], obj["y"])
            e = elev[idx(tx, ty)]
            assert e == 0, f"Water anchor '{obj['name']}' at ({obj['x']},{obj['y']}) tile {(tx, ty)} is on land (elev={e})"


def verify_props_atlas(props_objects: list[dict[str, Any]]) -> None:
    atlas = json.loads(PROPS_ATLAS_JSON.read_text(encoding="utf-8"))
    valid_ids = {k for k in atlas.keys() if k != "uvOrigin"}
    for obj in props_objects:
        pid = next(p["value"] for p in obj["properties"] if p["name"] == "propId")
        assert pid in valid_ids, f"Unknown propId '{pid}' on prop '{obj['name']}'"


def build_map() -> dict[str, Any]:
    rng = random.Random(13470914)  # Stormy Breton Pointe de Pen-Hir seed

    ground = [GID_OCEAN] * (W * H)
    elev = [0] * (W * H)
    decals = [0] * (W * H)

    # Organic sea-foam pattern across the Atlantic / Tas de Pois channel
    for ty in range(H):
        for tx in range(W):
            r = rng.random()
            if r < 0.28:
                ground[idx(tx, ty)] = GID_OCEAN_FOAM
            elif r < 0.37:
                decals[idx(tx, ty)] = GID_OCEAN_FOAM

    # =========================================================================
    # 1. NORTH-CENTRAL & NW SHEER PROMONTORY (elev 1 -> 2 -> 3 -> 4)
    #    World x in [12..108], z in [8..68] -> tx in [3..27], ty in [2..17]
    # =========================================================================
    # Base rocky coastal shelf (elev 1) — clean sea border at ty>=3 so no stray north teeth protrude
    for ty in range(3, 17):
        for tx in range(3, 28):
            dx = (tx - 15.0) / 11.8
            dy = (ty - 9.0) / 7.2
            if dx * dx + dy * dy <= 1.02:
                g = GID_WET_SAND if ty >= 14 else GID_CLIFF
                d = GID_SAND_SHELLS if (g == GID_WET_SAND and rng.random() < 0.32) else (GID_CLIFF_LICHEN if rng.random() < 0.34 else 0)
                set_tile(ground, elev, decals, tx, ty, g, 1, d)

    # Lower headland bench (elev 2)
    for ty in range(3, 15):
        for tx in range(4, 27):
            dx = (tx - 14.8) / 10.6
            dy = (ty - 8.2) / 5.9
            if dx * dx + dy * dy <= 0.98:
                g = GID_HEATHER if rng.random() < 0.56 else GID_RUBBLE
                d = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.24) else 0
                set_tile(ground, elev, decals, tx, ty, g, 2, d)

    # Mid cliff slope ring (elev 3)
    for ty in range(3, 12):
        for tx in range(5, 25):
            dx = (tx - 14.6) / 9.5
            dy = (ty - 6.8) / 4.8
            if dx * dx + dy * dy <= 0.98:
                g = GID_CLIFF if rng.random() < 0.44 else GID_RUBBLE
                d = GID_CLIFF_LICHEN if (g == GID_CLIFF and rng.random() < 0.28) else 0
                set_tile(ground, elev, decals, tx, ty, g, 3, d)

    # Summit plateau (elev 4) — broad flat granite/heather promontory overlooking Tas de Pois
    for ty in range(3, 9):
        for tx in range(6, 23):
            if (tx, ty) in ((6, 3), (6, 8), (22, 8), (22, 3)):
                continue
            g = GID_HEATHER_BLOOM if rng.random() < 0.42 else GID_HEATHER
            d = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.18) else 0
            set_tile(ground, elev, decals, tx, ty, g, 4, d)

    # Ancient rune-etched granite trails & summit seal circle (elev 4)
    summit_stones = [
        (7, 4), (7, 5), (7, 6), (7, 7),
        (8, 5), (9, 5), (10, 5), (11, 5), (12, 5), (13, 5), (14, 5), (15, 6),
        (10, 4), (11, 4), (12, 4), (10, 6), (11, 6), (12, 6),
        (14, 3), (14, 4), (16, 6), (17, 6), (18, 6), (19, 6), (19, 7), (18, 7),
        (20, 4), (20, 5), (20, 6), (20, 3), (21, 6), (22, 6),
    ]
    for tx, ty in summit_stones:
        rune = (tx, ty) in ((11, 5), (11, 4), (15, 6), (20, 3), (19, 7))
        set_tile(ground, elev, decals, tx, ty, GID_RUBBLE_RUNE if rune else GID_RUBBLE, 4, 0)

    # Stepped cliffside stair ramp from pier_tas_pois (18..19, 14..16) -> elev 1 -> 2 -> 3 -> 4
    ramp_tiles = [
        # pier_tas_pois extending south into Tas de Pois channel (elev 1)
        (18, 16, GID_PIER_ROPE, 1),
        (19, 16, GID_PIER, 1),
        (18, 15, GID_PIER, 1),
        (19, 15, GID_PIER_ROPE, 1),
        (18, 14, GID_COBBLE, 1),
        (19, 14, GID_COBBLE, 1),
        (20, 14, GID_WET_SAND, 1),
        (17, 14, GID_WET_SAND, 1),
        # beach landing step 1 -> 2
        (18, 13, GID_COBBLE_MOSS, 1),
        (19, 13, GID_COBBLE, 1),
        (18, 12, GID_RUBBLE, 2),
        (19, 12, GID_PEAT, 2),
        (20, 12, GID_PEAT, 2),
        (21, 12, GID_PEAT, 2),
        # switchback 2 -> 3
        (21, 11, GID_RUBBLE, 3),
        (20, 11, GID_RUBBLE, 3),
        (19, 11, GID_PEAT, 3),
        (19, 10, GID_RUBBLE, 3),
        (20, 10, GID_PEAT, 3),
        # climb 3 -> 4 opening straight into wayside_1 (19, 7)
        (19, 9, GID_RUBBLE, 3),
        (19, 8, GID_RUBBLE_RUNE, 4),
        (18, 8, GID_RUBBLE, 4),
        (20, 8, GID_PEAT, 4),
        # second west switchback edge so ramp silhouette reads wide & natural
        (17, 10, GID_RUBBLE, 3),
        (17, 11, GID_CLIFF, 2),
    ]
    for tx, ty, g, e in ramp_tiles:
        set_tile(ground, elev, decals, tx, ty, g, e, 0)

    # Clear boat approach south of pier_tas_pois
    for tx in (16, 17, 18, 19, 20, 21):
        for ty in (17, 18, 19, 20):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if ty == 17 else 0)

    # =========================================================================
    # 2. EAST SHELTERED LANDING (elev 1-2, world x in [106..152], z in [92..148])
    #    Tile coords: tx in [26..38], ty in [23..37]
    # =========================================================================
    for ty in range(23, 38):
        for tx in range(26, 39):
            dx = (tx - 32.5) / 6.3
            dy = (ty - 30.2) / 7.2
            dist = dx * dx + dy * dy
            if dist <= 1.02:
                e = 1
                g = GID_WET_SAND if rng.random() < 0.72 else GID_SAND_SHELLS
                d = GID_SAND_SHELLS if (g == GID_WET_SAND and rng.random() < 0.25) else 0
                set_tile(ground, elev, decals, tx, ty, g, e, d)

    # Elevated village terrace (elev 2) — clipped at ty <= 33 so south sand spit (ty=35) has higher=[]!
    for ty in range(24, 34):
        for tx in range(27, 38):
            dx = (tx - 32.6) / 5.2
            dy = (ty - 28.8) / 4.8
            if dx * dx + dy * dy <= 0.98:
                g = GID_HEATHER if rng.random() < 0.68 else GID_HEATHER_BLOOM
                d = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.24) else 0
                set_tile(ground, elev, decals, tx, ty, g, 2, d)

    # Ensure Malo's shipwreck camp corner (28,31), Nolwenn (35,26), and fanal_nolwenn (36,25) sit squarely on elev 2
    for ty in (25, 26, 27, 28, 29, 30, 31, 32):
        for tx in (28, 29, 30, 31, 32, 33, 34, 35, 36):
            if (tx, ty) in ((28, 25), (36, 32)):
                continue
            g = GID_COBBLE if (29 <= tx <= 34 and 27 <= ty <= 31) else (GID_HEATHER if rng.random() < 0.6 else GID_PEAT)
            d = GID_COBBLE_MOSS if (g == GID_COBBLE and rng.random() < 0.22) else 0
            set_tile(ground, elev, decals, tx, ty, g, 2, d)

    # South salt-harvesting sand spit (elev 1, completely buffered from elev 2!)
    for tx in (30, 31, 32):
        for ty in (34, 35, 36):
            set_tile(ground, elev, decals, tx, ty, GID_WET_SAND, 1, GID_SAND_SHELLS if (tx + ty) % 2 == 0 else 0)
    # Guarantee (31, 35) has zero elev 2 neighbors (ty=34 is elev 1)
    for tx in (29, 30, 31, 32, 33):
        if elev[idx(tx, 34)] > 1:
            set_tile(ground, elev, decals, tx, 34, GID_WET_SAND, 1, 0)

    # Harbor cobblestone path linking spawn -> pier_pen_hir -> malo -> nolwenn -> south salt spit
    for tx, ty in [
        (28, 28), (28, 29), (28, 30), (28, 31),
        (29, 29), (30, 29), (31, 29), (32, 28), (33, 27), (34, 26), (35, 26),
        (31, 30), (31, 31), (31, 32), (31, 33),
    ]:
        set_tile(ground, elev, decals, tx, ty, GID_COBBLE if ty <= 32 else GID_PEAT, 2, 0)
    set_tile(ground, elev, decals, 31, 34, GID_WET_SAND, 1, 0)

    # East-to-West pier_pen_hir jetty extending straight west into sheltered channel (elev 1)
    for tx in (24, 25, 26, 27):
        for ty in (28, 29):
            g = GID_PIER_ROPE if (tx in (24, 26) and ty == 28) else GID_PIER
            set_tile(ground, elev, decals, tx, ty, g, 1, 0)
    # Guarantee open water berth & approach to sea_lane_crozon (x=92, z=138 -> tx=23, ty=34)
    for tx in (21, 22, 23):
        for ty in (27, 28, 29, 30, 31, 32, 33, 34, 35, 36):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if tx == 23 else 0)
    for tx in (24, 25):
        for ty in (30, 31, 32, 33, 34, 35):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if ty == 30 else 0)

    # =========================================================================
    # 3. EAST COASTAL ISTHMUS (connects East Landing -> Promontory East Flank)
    #    Keeps x >= 104 (tx >= 26) so West Tas de Pois channel remains wide open!
    # =========================================================================
    isthmus_spine = [
        (33, 24), (33, 23), (33, 22), (33, 21), (32, 20), (32, 19), (32, 18),
        (31, 17), (31, 16), (30, 15), (29, 14), (28, 13), (27, 13), (26, 12),
        (25, 12), (24, 12), (23, 12), (22, 12),
    ]
    for tx, ty in isthmus_spine:
        # Outer rocky shore apron (elev 1) so cliffs step gracefully to sea
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = tx + dx, ty + dy
            if 0 <= nx < W and 0 <= ny < H and elev[idx(nx, ny)] == 0:
                set_tile(ground, elev, decals, nx, ny, GID_CLIFF, 1, GID_CLIFF_LICHEN if rng.random() < 0.3 else 0)
    for tx, ty in isthmus_spine:
        set_tile(ground, elev, decals, tx, ty, GID_PEAT if rng.random() < 0.65 else GID_RUBBLE, 2, 0)

    # Double-check east cliff ramp doesn't create harsh |de|>1 next to pier_tas_pois
    # Note: (26,12)-(22,12) feeds directly into (21,12) elev 2 ramp!

    # =========================================================================
    # 4. GAMEPLAY LAYER (world meters: 1 px == 1 m)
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

    # Strict programmatic assertions!
    land_targets = [
        ("spawn_pen_hir", tile_of(122.0, 118.0)),
        ("malo", tile_of(114.0, 126.0)),
        ("nolwenn", tile_of(142.0, 106.0)),
        ("forage_pen_hir_salt", tile_of(126.0, 142.0)),
        ("pier_tas_pois", tile_of(74.0, 66.0)),
        ("forage_pen_hir_peat", tile_of(58.0, 14.0)),
        ("forage_pen_hir_heather", tile_of(90.0, 26.0)),
        ("cairn_pen_hir", tile_of(30.0, 18.0)),
        ("spectral_cache_pen_hir", tile_of(82.0, 14.0)),
        ("stele_pen_hir_gale", tile_of(62.0, 26.0)),
        ("pen_hir_vista", tile_of(30.0, 30.0)),
        ("pen_hir_wayside_1", tile_of(78.0, 30.0)),
        ("pen_hir_seal", tile_of(46.0, 22.0)),
    ]
    verify_walkable(elev, start=tile_of(102.0, 118.0), targets=land_targets)
    verify_walkable(elev, start=tile_of(74.0, 66.0), targets=land_targets)
    verify_no_higher_cliff_neighbor(elev, gameplay_objects)
    verify_water_anchors(elev, gameplay_objects)

    # =========================================================================
    # 5. PROPS LAYER (world pixel coords: x,z in [0..160])
    # =========================================================================
    props_objects: list[dict[str, Any]] = [
        # East Sheltered Landing — shipwreck camp, cottages, lookout fanal
        prop("cottage_camp_n", "cottage", 130.0, 110.0, 0.94),
        prop("cottage_camp_s", "cottage", 138.0, 128.0, 0.90, True),
        prop("hearth_camp", "hearth_fire", 128.0, 122.0, 1.0),
        prop("anvil_wreck", "forge_anvil", 118.0, 130.0, 0.95),
        prop("fanal_nolwenn", "fanal", 146.0, 102.0, 1.15),
        prop("oak_landing_e", "oak", 144.0, 118.0, 0.95, True),
        prop("boulder_wreck_w", "boulder", 114.0, 130.0, 0.9),
        prop("heather_landing_1", "heather_tuft", 136.0, 116.0, 0.95),
        prop("heather_landing_2", "heather_tuft", 122.0, 134.0, 0.9, True),
        prop("bollard_pen_hir_1", "pier_bollard", 98.0, 113.0, 0.92),
        prop("bollard_pen_hir_2", "pier_bollard", 107.0, 119.0, 0.9),
        prop("bollard_pen_hir_3", "pier_bollard", 98.0, 119.0, 0.88),
        prop("cairn_rubble_isthmus", "cairn_rubble", 130.0, 74.0, 0.92),
        prop("heather_isthmus_1", "heather_tuft", 118.0, 58.0, 0.95),

        # West Exposed Tas de Pois Channel — dramatic sea-stack chain + ambush buoy + fog chest
        prop("sea_ambush_buoy", "sea_buoy", 42.0, 86.0, 1.15),
        prop("salvage_abyss_chest", "salvage_chest", 66.0, 136.0, 1.0),
        prop("sea_stack_tp_1", "sea_stack", 18.0, 84.0, 1.35),
        prop("sea_stack_tp_1b", "sea_stack", 13.0, 88.0, 0.85, True),
        prop("sea_stack_tp_2", "sea_stack", 22.0, 102.0, 1.2),
        prop("sea_stack_tp_3", "sea_stack", 42.0, 122.0, 1.15, True),
        prop("sea_stack_tp_4", "sea_stack", 76.0, 96.0, 1.05),
        prop("sea_stack_far_w", "sea_stack", 8.0, 118.0, 1.28, True),
        prop("sea_stack_far_sw", "sea_stack", 14.0, 146.0, 1.1),
        prop("sea_stack_far_s", "sea_stack", 48.0, 148.0, 0.95, True),

        # North-Central & NW Promontory — Tas de Pois pier, wayside stones, summit seal
        prop("bollard_tas_pois_1", "pier_bollard", 73.0, 62.0, 0.9),
        prop("bollard_tas_pois_2", "pier_bollard", 79.0, 66.0, 0.9),
        prop("cairn_pen_hir_prop", "cairn_intact", 30.0, 18.0, 1.05),
        prop("spectral_cache_ph_prop", "spectral_cache", 82.0, 14.0, 0.98),
        prop("stele_menhir_gale", "menhir", 62.0, 22.0, 1.05, True),
        prop("dolmen_seal_arch", "dolmen", 46.0, 17.0, 1.22),
        prop("menhir_seal_w", "menhir", 38.0, 23.0, 1.18),
        prop("menhir_seal_e", "menhir", 53.0, 23.0, 1.12, True),
        prop("cairn_rubble_wayside", "cairn_rubble", 76.0, 26.0, 1.0),
        prop("oak_promontory_w", "oak", 70.0, 18.0, 0.95),
        prop("boulder_promontory_s", "boulder", 54.0, 38.0, 1.02),
        prop("boulder_promontory_e", "boulder", 94.0, 34.0, 0.92, True),
        prop("heather_summit_1", "heather_tuft", 38.0, 34.0, 1.0),
        prop("heather_summit_2", "heather_tuft", 74.0, 14.0, 0.95, True),
        prop("heather_summit_3", "heather_tuft", 86.0, 30.0, 1.0),
    ]
    verify_props_atlas(props_objects)

    # =========================================================================
    # 6. LIGHTS_FX LAYER
    # =========================================================================
    lights_fx_objects: list[dict[str, Any]] = [
        # Warm amber camp, jetty, fanal & buoy beacons
        fx_obj("camp_hearth_light", "hearth", 128.0, 122.0, 14.0, "#ff9138", 1.35, 0.35),
        fx_obj("pier_pen_hir_lantern", "lantern", 102.0, 116.0, 11.0, "#f2ad4f", 1.0, 0.22),
        fx_obj("fanal_nolwenn_fire", "hearth", 146.0, 102.0, 20.0, "#ffa63f", 1.65, 0.34),
        fx_obj("sea_lane_buoy_glow", "lantern", 92.0, 138.0, 12.0, "#f6b24d", 1.05, 0.24),
        fx_obj("sea_ambush_lantern", "lantern", 42.0, 86.0, 11.0, "#f0a94c", 1.15, 0.28),
        fx_obj("pier_tas_pois_lantern", "lantern", 74.0, 66.0, 10.0, "#e9ab56", 0.92, 0.22),

        # Cyan arcane runes across summit & spectral cache
        fx_obj("seal_dolmen_rune", "rune", 46.0, 19.0, 14.0, "#56e3dc", 1.35, 0.24),
        fx_obj("seal_menhir_w_rune", "rune", 38.0, 23.0, 10.0, "#4ed5d6", 1.1, 0.26),
        fx_obj("stele_gale_rune", "rune", 62.0, 24.0, 10.0, "#5ef4ed", 1.15, 0.22),
        fx_obj("spectral_cache_ph_rune", "rune", 82.0, 14.0, 9.0, "#66efe8", 1.18, 0.30),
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

    return {
        "compressionlevel": -1,
        "height": H,
        "infinite": False,
        "layers": [
            {
                "id": 1,
                "name": "ground",
                "type": "tilelayer",
                "width": W,
                "height": H,
                "x": 0,
                "y": 0,
                "opacity": 1,
                "visible": True,
                "data": ground,
            },
            {
                "id": 2,
                "name": "elevation",
                "type": "tilelayer",
                "width": W,
                "height": H,
                "x": 0,
                "y": 0,
                "opacity": 1,
                "visible": True,
                "data": elev,
            },
            {
                "id": 3,
                "name": "decals",
                "type": "tilelayer",
                "width": W,
                "height": H,
                "x": 0,
                "y": 0,
                "opacity": 1,
                "visible": True,
                "data": decals,
            },
            {
                "id": 4,
                "name": "props",
                "type": "objectgroup",
                "draworder": "topdown",
                "x": 0,
                "y": 0,
                "opacity": 1,
                "visible": True,
                "objects": props_objects,
            },
            {
                "id": 5,
                "name": "lights_fx",
                "type": "objectgroup",
                "draworder": "topdown",
                "x": 0,
                "y": 0,
                "opacity": 1,
                "visible": True,
                "objects": lights_fx_objects,
            },
            {
                "id": 6,
                "name": "gameplay",
                "type": "objectgroup",
                "draworder": "topdown",
                "x": 0,
                "y": 0,
                "opacity": 1,
                "visible": True,
                "objects": gameplay_objects,
            },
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


def main() -> None:
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmj = build_map()
    OUT_PATH.write_text(json.dumps(tmj, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    size = OUT_PATH.stat().st_size
    print(
        f"Wrote {OUT_PATH} ({size:,} bytes) — {len(tmj['layers'])} layers, "
        f"{len(tmj['layers'][3]['objects'])} props, "
        f"{len(tmj['layers'][4]['objects'])} lights_fx, "
        f"{len(tmj['layers'][5]['objects'])} gameplay anchors"
    )
    print("BFS walkability (|de|<=1), higher=[], water anchors, and props atlas checks ALL PASSED!")
    for obj in tmj["layers"][5]["objects"]:
        tx, ty = tile_of(obj["x"], obj["y"])
        e = tmj["layers"][1]["data"][idx(tx, ty)]
        print(f"  [{obj['type']:10s}] {obj['name']:24s} -> ({obj['x']:5.1f}, {obj['y']:5.1f})  tile=({tx:2d},{ty:2d}) elev={e}")


if __name__ == "__main__":
    main()
