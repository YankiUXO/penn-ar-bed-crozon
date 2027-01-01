#!/usr/bin/env python3
"""
Generate the compact HD-2D Tiled map public/maps/crozon_rade.tmj (40x40 tiles x 4m = 160x160m).

Layers (exact 6):
  1. ground     (tilelayer)    - GIDs 1..16 matching tiles_meta.json
  2. elevation  (tilelayer)    - integer values 0..4 (0=sea, 1=shore/pier, 2=hamlet/island, 3=slope, 4=cliff top)
  3. decals     (tilelayer)    - 0=empty, organic overlays/variants (GIDs 9..16)
  4. props      (objectgroup)  - oblique BD props referencing props_atlas.json propId
  5. lights_fx  (objectgroup)  - lantern, hearth, rune, whirlpool, fog_bank, reef
  6. gameplay   (objectgroup)  - world coordinates where 1 px == 1 world meter (tilewidth=4)

Reproducible: uses a fixed seed and asserts walkable orthogonal elevation continuity (|de| <= 1)
from pier_menhir to menhir_ritual, skirmish_dolmen, cairn_menhir, and boss_sonneur.
"""

from __future__ import annotations

import json
import random
from collections import deque
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = REPO_ROOT / "public" / "maps" / "crozon_rade.tmj"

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


def build_map() -> dict[str, Any]:
    rng = random.Random(13470826)  # Year-flavored Breton seed

    ground = [GID_OCEAN] * (W * H)
    elev = [0] * (W * H)
    decals = [0] * (W * H)

    # Organic sea-foam variation across the central bay (Rade de Crozon)
    for ty in range(H):
        for tx in range(W):
            if rng.random() < 0.24:
                ground[idx(tx, ty)] = GID_OCEAN_FOAM
            elif rng.random() < 0.08:
                decals[idx(tx, ty)] = GID_OCEAN_FOAM

    # =========================================================================
    # 1. SW SHORE — Havre de Ker-Ys (elev 1-2, world x in [8..56], z in [96..152])
    #    Tile coords: tx in [2..13], ty in [24..37]
    # =========================================================================
    for ty in range(23, 39):
        for tx in range(1, 15):
            # Rounded bay coastline curving toward SE
            dx = (tx - 6.8) / 7.2
            dy = (ty - 32.0) / 8.0
            dist = dx * dx + dy * dy
            if dist <= 1.05:
                e = 1
                g = GID_WET_SAND if rng.random() < 0.72 else GID_SAND_SHELLS
                d = GID_SAND_SHELLS if (g == GID_WET_SAND and rng.random() < 0.25) else 0
                set_tile(ground, elev, decals, tx, ty, g, e, d)

    # Elevated hamlet terrace (elev 2)
    for ty in range(25, 38):
        for tx in range(2, 13):
            dx = (tx - 6.6) / 6.1
            dy = (ty - 32.2) / 6.8
            if dx * dx + dy * dy <= 0.96:
                g = GID_HEATHER if rng.random() < 0.7 else GID_HEATHER_BLOOM
                d = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.22) else 0
                set_tile(ground, elev, decals, tx, ty, g, 2, d)

    # Harbor cobblestone plaza (elev 2, center around tavern/spawn/forge/quay)
    for ty in range(27, 35):
        for tx in range(4, 13):
            if (tx, ty) in ((4, 27), (12, 34)):
                continue
            g = GID_COBBLE if rng.random() < 0.78 else GID_COBBLE_MOSS
            d = GID_COBBLE_MOSS if (g == GID_COBBLE and rng.random() < 0.16) else 0
            e = 2 if tx <= 11 else 1
            set_tile(ground, elev, decals, tx, ty, g, e, d)

    # Quay seawall & beach edge step-down (elev 1)
    for ty in range(27, 33):
        set_tile(ground, elev, decals, 12, ty, GID_COBBLE, 1, GID_COBBLE_MOSS if ty % 2 == 0 else 0)
        set_tile(ground, elev, decals, 13, ty, GID_WET_SAND, 1, GID_SAND_SHELLS if ty == 32 else 0)

    # Peat paths linking forge, hearth, apple grove, and north moor
    for tx, ty in [
        (4, 32), (4, 33), (5, 33), (6, 33),
        (7, 33), (8, 33), (9, 33), (10, 33),
        (7, 34), (7, 35), (7, 36),
        (5, 28), (5, 27), (4, 27), (3, 27), (3, 26),
    ]:
        g = GID_PEAT if rng.random() < 0.7 else GID_PEAT_PUDDLE
        set_tile(ground, elev, decals, tx, ty, g, 2, 0)

    # Ensure Ker-Ys pier extends straight east into water (elev 1, pier_planks)
    for tx in (12, 13, 14, 15, 16):
        for ty in (28, 29):
            g = GID_PIER_ROPE if (tx in (14, 16) and ty == 28) else GID_PIER
            set_tile(ground, elev, decals, tx, ty, g, 1, 0)
    # Keep surrounding berth cleanly open water
    for tx in (17, 18):
        for ty in (27, 28, 29, 30):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if tx == 17 else 0)

    # =========================================================================
    # 2. NE ISLAND — Îlot de la Chapelle (elev 1-2, world x in [98..148], z in [16..68])
    #    Tile coords: tx in [24..37], ty in [4..16]
    # =========================================================================
    for ty in range(4, 18):
        for tx in range(23, 38):
            dx = (tx - 30.8) / 6.8
            dy = (ty - 10.6) / 6.5
            dist = dx * dx + dy * dy
            if dist <= 1.0:
                g = GID_CLIFF if dist > 0.78 else (GID_WET_SAND if rng.random() < 0.75 else GID_SAND_SHELLS)
                set_tile(ground, elev, decals, tx, ty, g, 1, GID_CLIFF_LICHEN if g == GID_CLIFF and rng.random() < 0.3 else 0)

    for ty in range(5, 16):
        for tx in range(25, 36):
            dx = (tx - 30.6) / 5.2
            dy = (ty - 10.4) / 4.9
            if dx * dx + dy * dy <= 0.96:
                g = GID_HEATHER if rng.random() < 0.68 else GID_HEATHER_BLOOM
                d = GID_HEATHER_BLOOM if (g == GID_HEATHER and rng.random() < 0.25) else 0
                set_tile(ground, elev, decals, tx, ty, g, 2, d)

    # Chapel cobblestone forecourt & flagstone path to fanal & spectral cache
    for tx, ty in [
        (26, 11), (26, 12), (27, 11), (27, 10), (28, 10), (29, 9), (30, 9), (31, 9), (31, 8),
        (32, 9), (32, 10), (33, 11), (34, 12), (34, 13),
        (28, 8), (27, 7), (27, 6),
    ]:
        g = GID_RUBBLE_RUNE if (tx, ty) in ((31, 8), (27, 6)) else GID_COBBLE_MOSS if rng.random() < 0.3 else GID_COBBLE
        set_tile(ground, elev, decals, tx, ty, g, 2, 0)

    # Chapel landing terrace & pier_chapel extending west into bay
    set_tile(ground, elev, decals, 25, 11, GID_COBBLE, 1, 0)
    set_tile(ground, elev, decals, 25, 12, GID_COBBLE, 1, 0)
    for tx in (21, 22, 23, 24):
        for ty in (11, 12):
            g = GID_PIER_ROPE if (tx == 21 and ty == 11) else GID_PIER
            set_tile(ground, elev, decals, tx, ty, g, 1, 0)
    for tx in (19, 20):
        for ty in (10, 11, 12, 13):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if tx == 20 else 0)

    # =========================================================================
    # 3. NW BLUFF — Promontoire du Menhir & Dolmen (elev 1-4 stepped cliffs)
    #    World x in [10..62], z in [12..64] -> tx in [2..15], ty in [3..15]
    # =========================================================================
    # Base rocky coastal shelf (elev 1)
    for ty in range(3, 17):
        for tx in range(2, 16):
            dx = (tx - 8.2) / 7.1
            dy = (ty - 9.0) / 6.9
            if dx * dx + dy * dy <= 1.02:
                g = GID_WET_SAND if ty >= 13 else GID_CLIFF
                d = GID_SAND_SHELLS if g == GID_WET_SAND and rng.random() < 0.3 else (GID_CLIFF_LICHEN if rng.random() < 0.35 else 0)
                set_tile(ground, elev, decals, tx, ty, g, 1, d)

    # Terrace elev 2 (lower bluff bench)
    for ty in range(3, 15):
        for tx in range(2, 14):
            dx = (tx - 7.6) / 6.1
            dy = (ty - 8.4) / 6.0
            if dx * dx + dy * dy <= 0.98:
                g = GID_HEATHER if rng.random() < 0.6 else GID_RUBBLE
                set_tile(ground, elev, decals, tx, ty, g, 2, GID_HEATHER_BLOOM if rng.random() < 0.18 else 0)

    # Slope ring elev 3 (mid cliff ramp)
    for ty in range(3, 12):
        for tx in range(3, 13):
            dx = (tx - 7.6) / 5.2
            dy = (ty - 6.8) / 4.8
            if dx * dx + dy * dy <= 0.96:
                g = GID_CLIFF if rng.random() < 0.45 else GID_RUBBLE
                set_tile(ground, elev, decals, tx, ty, g, 3, GID_CLIFF_LICHEN if rng.random() < 0.25 else 0)

    # Summit plateau elev 4 (Menhir, Cairn, Dolmen, Boss Sonneur)
    for ty in range(3, 9):
        for tx in range(3, 13):
            if (tx, ty) in ((3, 8), (12, 8), (12, 3)):
                continue
            g = GID_HEATHER_BLOOM if rng.random() < 0.38 else GID_HEATHER
            set_tile(ground, elev, decals, tx, ty, g, 4, 0)

    # Ancient rune-etched stone circle / paths atop summit (elev 4)
    for tx, ty in [
        (4, 6), (4, 5), (5, 5), (6, 5), (7, 5), (8, 5), (9, 5), (10, 5), (11, 5),
        (7, 4), (7, 6), (10, 6), (10, 7), (11, 6), (11, 7), (6, 7), (7, 7),
    ]:
        g = GID_RUBBLE_RUNE if (tx, ty) in ((7, 5), (10, 6), (11, 5)) else GID_RUBBLE
        set_tile(ground, elev, decals, tx, ty, g, 4, 0)

    # Explicit walkable stone stair ramp from pier_menhir (14,13) -> elev 1 -> 2 -> 3 -> 4!
    ramp_tiles = [
        # pier_menhir (elev 1)
        (15, 13, GID_PIER_ROPE, 1),
        (14, 13, GID_PIER, 1),
        (15, 14, GID_PIER, 1),
        (14, 14, GID_PIER, 1),
        # beach landing (elev 1)
        (13, 13, GID_COBBLE, 1),
        (12, 13, GID_COBBLE, 1),
        (13, 14, GID_WET_SAND, 1),
        # stair step 1->2
        (11, 13, GID_RUBBLE, 2),
        (11, 12, GID_PEAT, 2),
        (10, 12, GID_PEAT, 2),
        (9, 12, GID_PEAT, 2),
        # stair step 2->3 (smooth orthogonal transitions)
        (9, 11, GID_RUBBLE, 3),
        (8, 11, GID_RUBBLE, 3),
        (8, 10, GID_PEAT, 3),
        (8, 9, GID_RUBBLE, 3),
        # stair step 3->4 (opens onto summit trail between menhir & dolmen)
        (8, 8, GID_RUBBLE_RUNE, 4),
        (7, 8, GID_RUBBLE, 4),
        (6, 8, GID_PEAT, 4),
        (5, 8, GID_PEAT, 3),
        (5, 10, GID_PEAT, 3),
        (5, 11, GID_PEAT, 2),
    ]
    for tx, ty, g, e in ramp_tiles:
        set_tile(ground, elev, decals, tx, ty, g, e, 0)

    # Ensure approach water east of pier_menhir is clear
    for tx in (16, 17):
        for ty in (12, 13, 14, 15):
            set_tile(ground, elev, decals, tx, ty, GID_OCEAN, 0, GID_OCEAN_FOAM if tx == 16 else 0)

    # Verify strict walkability on all three landmasses!
    verify_walkable(
        elev,
        start=(16, 28),  # pier_ker_ys tip
        targets=[
            ("spawn_ker_ys", (8, 30)),
            ("tavern_door", (6, 28)),
            ("katell_hearth", (10, 33)),
            ("forge_anvil", (4, 33)),
            ("rozenn", (10, 29)),
            ("corentin", (13, 32)),
            ("soazig", (13, 27)),
            ("forage_heather", (3, 26)),
            ("forage_apples", (7, 36)),
        ],
    )
    verify_walkable(
        elev,
        start=(21, 11),  # pier_chapel tip
        targets=[
            ("cove_boat", (26, 12)),
            ("chapel_yann", (31, 8)),
            ("fanal_gwenola", (34, 13)),
            ("spectral_cache_chapel", (27, 6)),
        ],
    )
    verify_walkable(
        elev,
        start=(15, 13),  # pier_menhir tip
        targets=[
            ("forage_salt", (13, 14)),
            ("forage_peat", (4, 12)),
            ("cairn_menhir", (4, 7)),
            ("skirmish_dolmen", (10, 9)),
            ("menhir_ritual", (7, 5)),
            ("boss_sonneur", (11, 5)),
        ],
    )
    # Wait: make sure skirmish_dolmen at (42, 36) -> tile (10, 9) sits on walkable terrain (elev 3 or 4)
    # Let's make (10,9) and (11,9) smooth rubble at elev 3/4 (already verified above).

    # =========================================================================
    # 4. PROPS LAYER (world pixel coords: x,z in [0..160])
    # =========================================================================
    props_objects: list[dict[str, Any]] = [
        # Ker-Ys Hamlet (cozy cluster framed cleanly around spawn_ker_ys (34, 122))
        prop("tavern_ancre_ys", "tavern", 24.0, 108.0, 1.05),
        prop("cottage_quay", "cottage", 40.0, 111.0, 0.88),
        prop("cottage_katell", "cottage", 42.0, 128.0, 0.94),
        prop("cottage_west", "cottage", 14.0, 120.0, 0.9, True),
        prop("cottage_south", "cottage", 30.0, 142.0, 0.92),
        prop("hearth_katell", "hearth_fire", 37.0, 130.0, 1.0),
        prop("anvil_erwan", "forge_anvil", 18.0, 129.0, 1.0),
        prop("oak_ker_ys_nw", "oak", 14.0, 104.0, 1.05),
        prop("oak_ker_ys_s", "oak", 24.0, 148.0, 1.0, True),
        prop("heather_ker_ys_1", "heather_tuft", 13.0, 108.0, 0.9),
        prop("heather_ker_ys_2", "heather_tuft", 48.0, 138.0, 1.0, True),
        prop("heather_ker_ys_3", "heather_tuft", 29.0, 116.0, 0.85),
        prop("boulder_ker_ys_w", "boulder", 11.0, 134.0, 0.95),
        prop("bollard_ker_ys_n", "pier_bollard", 56.0, 113.0, 0.9),
        prop("bollard_ker_ys_s", "pier_bollard", 64.0, 119.0, 0.95),
        prop("bollard_ker_ys_mid", "pier_bollard", 45.0, 121.0, 0.88),

        # Central Bay — Rade de Crozon
        prop("sea_guardian_buoy_prop", "sea_buoy", 88.0, 62.0, 1.1),
        prop("salvage_fog_chest_prop", "salvage_chest", 120.0, 110.0, 1.0),
        prop("sea_stack_reef_s1", "sea_stack", 90.0, 130.0, 1.15),
        prop("sea_stack_reef_s2", "sea_stack", 95.0, 134.0, 0.8, True),
        prop("sea_stack_reef_n1", "sea_stack", 74.0, 56.0, 0.95, True),
        prop("sea_stack_reef_e1", "sea_stack", 102.0, 88.0, 1.0),
        prop("sea_stack_far_se", "sea_stack", 138.0, 136.0, 1.25),
        prop("sea_stack_far_sw", "sea_stack", 78.0, 146.0, 0.9),
        prop("sea_stack_east_edge", "sea_stack", 150.0, 88.0, 1.05, True),

        # NE Island — Îlot de la Chapelle
        prop("chapel_building", "chapel", 124.0, 28.0, 1.1),
        prop("fanal_beacon", "fanal", 140.0, 48.0, 1.1),
        prop("spectral_cache_prop", "spectral_cache", 110.0, 25.0, 0.95),
        prop("oak_chapel_s", "oak", 114.0, 56.0, 0.95, True),
        prop("boulder_chapel_n", "boulder", 134.0, 24.0, 0.9),
        prop("heather_chapel_1", "heather_tuft", 122.0, 58.0, 1.0),
        prop("heather_chapel_2", "heather_tuft", 104.0, 38.0, 0.85, True),
        prop("bollard_chapel_1", "pier_bollard", 87.0, 45.0, 0.9),
        prop("bollard_chapel_2", "pier_bollard", 96.0, 51.0, 0.9),

        # NW Bluff — Promontoire du Menhir & Dolmen
        prop("menhir_grand", "menhir", 28.0, 18.0, 1.25),
        prop("dolmen_arch", "dolmen", 44.0, 32.0, 1.15),
        prop("cairn_intact_prop", "cairn_intact", 18.0, 26.0, 1.0),
        prop("cairn_rubble_prop", "cairn_rubble", 48.0, 19.0, 1.05),
        prop("oak_bluff_w", "oak", 12.0, 38.0, 1.0),
        prop("oak_bluff_ne", "oak", 54.0, 28.0, 0.9, True),
        prop("boulder_bluff_1", "boulder", 32.0, 46.0, 1.05),
        prop("boulder_bluff_2", "boulder", 16.0, 52.0, 0.85, True),
        prop("heather_bluff_1", "heather_tuft", 22.0, 42.0, 1.0),
        prop("heather_bluff_2", "heather_tuft", 38.0, 22.0, 0.9, True),
        prop("heather_bluff_3", "heather_tuft", 26.0, 52.0, 0.95),
        prop("bollard_menhir_1", "pier_bollard", 60.0, 53.0, 0.9),
        prop("bollard_menhir_2", "pier_bollard", 55.0, 59.0, 0.9),
    ]

    # =========================================================================
    # 5. LIGHTS_FX LAYER
    # =========================================================================
    lights_fx_objects: list[dict[str, Any]] = [
        fx_obj("tavern_lantern", "lantern", 24.0, 112.0, 12.0, "#f2ad4f", 1.15, 0.25),
        fx_obj("pier_ker_ys_lantern", "lantern", 62.0, 115.0, 11.0, "#f2ad4f", 1.0, 0.2),
        fx_obj("katell_hearth_light", "hearth", 37.0, 130.0, 14.0, "#ff9138", 1.35, 0.35),
        fx_obj("erwan_forge_glow", "hearth", 18.0, 129.0, 9.0, "#ff7c2c", 0.9, 0.3),
        fx_obj("chapel_door_lantern", "lantern", 124.0, 32.0, 11.0, "#f0b45c", 1.05, 0.2),
        fx_obj("fanal_beacon_fire", "hearth", 140.0, 48.0, 20.0, "#ffa63f", 1.65, 0.35),
        fx_obj("pier_chapel_lantern", "lantern", 88.0, 48.0, 10.0, "#f2ad4f", 0.95, 0.2),
        fx_obj("buoy_lantern", "lantern", 88.0, 62.0, 10.0, "#f0a94c", 1.1, 0.28),
        fx_obj("pier_menhir_lantern", "lantern", 60.0, 56.0, 9.0, "#e9ab56", 0.85, 0.2),

        # Cyan arcane runes
        fx_obj("menhir_rune_glow", "rune", 28.0, 18.0, 13.0, "#56e3dc", 1.3, 0.22),
        fx_obj("dolmen_rune_glow", "rune", 44.0, 32.0, 11.0, "#4ed5d6", 1.05, 0.25),
        fx_obj("spectral_cache_rune", "rune", 110.0, 25.0, 9.0, "#66efe8", 1.15, 0.3),
        fx_obj("boss_sonneur_rune", "rune", 48.0, 22.0, 12.0, "#42cad6", 1.1, 0.28),

        # Bay marine phenomena & hazards
        fx_obj("whirlpool_central", "whirlpool", 82.0, 84.0, 10.0, "#2c5f68", 1.0, 0.15, {"pullStrength": 0.45}),
        fx_obj("fog_bank_east", "fog_bank", 118.0, 108.0, 18.0, "#8ea3ad", 0.9, 0.1, {"conceals": "salvage_fog_chest"}),
        fx_obj("reef_south_1", "reef", 90.0, 130.0, 6.0, "#3b4c54", 1.0, 0.0, {"damage": 1}),
        fx_obj("reef_mid_north", "reef", 74.0, 56.0, 6.0, "#3b4c54", 1.0, 0.0, {"damage": 1}),
        fx_obj("reef_east_channel", "reef", 102.0, 88.0, 6.0, "#3b4c54", 1.0, 0.0, {"damage": 1}),
    ]

    # =========================================================================
    # 6. GAMEPLAY LAYER (anchors in world meters: 1 px == 1 m)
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
    print(f"Wrote {OUT_PATH} ({size:,} bytes) — {len(tmj['layers'])} layers, "
          f"{len(tmj['layers'][3]['objects'])} props, "
          f"{len(tmj['layers'][4]['objects'])} lights_fx, "
          f"{len(tmj['layers'][5]['objects'])} gameplay anchors")
    for obj in tmj["layers"][5]["objects"]:
        print(f"  [{obj['type']:10s}] {obj['name']:24s} -> ({obj['x']:5.1f}, {obj['y']:5.1f})")


if __name__ == "__main__":
    main()
