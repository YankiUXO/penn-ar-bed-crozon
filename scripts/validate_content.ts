#!/usr/bin/env npx tsx
/**
 * Data-Driven World & Map Content Validator (Phase 0.4)
 *
 * Validates every playable zone declared in `src/config/worldContract.ts`
 * against its Tiled `.tmj` map (`public/maps/<zone>.tmj`), its shared entity
 * source of truth (`data/world/<zone>.entities.json`), tile metadata
 * (`public/biomes/crozon_coast/tiles_meta.json`), and all gameplay contracts:
 *   - `src/config/worldContract.ts` (ZONES, ENCOUNTER_SITES, LORE_STELES, FAST_TRAVEL_POINTS)
 *   - `src/config/seaEvents.ts`     (SEA_SALVAGE_NODES, SEA_HAZARDS, HIDDEN_COVES, SEA_GUARDIAN_BUOY)
 *   - `src/config/foraging.ts`      (FORAGE_NODES)
 *   - `src/config/worldSecrets.ts`  (WORLD_SECRETS + standing_stones offsets)
 *   - `src/config/npcProfiles.ts`   (NPC_PROFILES)
 *
 * Mirrors `src/engine/world/tiledLoader.ts` walkability, navigability,
 * building AABB, solid-prop collider, and canonical ID resolution semantics
 * without requiring Three.js or a browser DOM.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ENCOUNTER_SITES,
  FAST_TRAVEL_POINTS,
  LORE_STELES,
  ZONES,
  type ZoneDef,
  type ZoneId,
} from '../src/config/worldContract.ts';
import {
  HIDDEN_COVES,
  SEA_GUARDIAN_BUOY,
  SEA_HAZARDS,
  SEA_SALVAGE_NODES,
} from '../src/config/seaEvents.ts';
import { FORAGE_NODES } from '../src/config/foraging.ts';
import {
  WORLD_SECRETS,
  getStandingStoneWorldPosition,
} from '../src/config/worldSecrets.ts';
import { NPC_PROFILES } from '../src/config/npcProfiles.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

// Mirror tiledLoader.ts collider & canonical-ID constants verbatim
const BUILDING_AABB_HALVES: Readonly<Record<string, readonly [number, number]>> = {
  tavern: [3.4, 2.5],
  longere_slate: [3.6, 2.1],
  fisherman_house_tall: [2.3, 2.0],
  cottage: [2.5, 2.0],
  cottage_gable: [2.3, 2.3],
  boathouse_shed: [3.0, 2.2],
  forge_awning: [2.2, 1.8],
  chapel: [3.2, 2.6],
  fanal: [1.8, 1.8],
  ruined_watchtower: [2.0, 2.0],
  wreck_hull_shelter: [2.8, 1.8],
};

const SOLID_PROP_RADII: Readonly<Record<string, number>> = {
  tavern: 2.1,
  longere_slate: 2.0,
  cottage: 1.65,
  cottage_gable: 1.65,
  fisherman_house_tall: 1.55,
  boathouse_shed: 1.6,
  wreck_hull_shelter: 1.5,
  forge_awning: 1.4,
  chapel: 2.1,
  fanal: 1.6,
  ruined_watchtower: 1.8,
  menhir: 1.25,
  dolmen: 1.85,
  calvaire_breton: 0.7,
  stone_well: 1.15,
  village_cart: 0.8,
  beached_skiff: 1.25,
  fish_stall: 1.35,
  woodpile_shed: 0.7,
  cliff_crag: 1.4,
  boulder: 1.2,
  forge_anvil: 0.78,
  hearth_fire: 0.95,
  sea_stack: 2.0,
  sea_arch: 2.4,
  sea_needle: 1.6,
  shipwreck_ribs: 1.8,
  cardinal_beacon: 0.9,
  reef_cluster: 1.5,
};

const TMJ_FORAGE_ID_MAP: Readonly<Record<string, string>> = {
  forage_heather_ker_ys: 'fg_ker_ys_heather',
  forage_apples_ker_ys: 'fg_ker_ys_apples',
  forage_salt_menhir: 'fg_menhir_salt',
  forage_peat_menhir: 'fg_menhir_peat',
  forage_pen_hir_salt: 'forage_pen_hir_salt',
  forage_pen_hir_heather: 'forage_pen_hir_heather',
  forage_pen_hir_peat: 'forage_pen_hir_peat',
};

const TMJ_SECRET_ID_MAP: Readonly<Record<string, string>> = {
  cairn_menhir: 'cairn_menhir',
  fractured_cairn: 'cairn_menhir',
  spectral_cache_chapel: 'spectral_cache_chapel',
  spectral_cache: 'spectral_cache_chapel',
  cairn_pen_hir: 'cairn_pen_hir',
  spectral_cache_pen_hir: 'spectral_cache_pen_hir',
};

const TMJ_SALVAGE_ID_MAP: Readonly<Record<string, string>> = {
  salvage_fog_chest: 'salvage_fog_chest',
  salvage_pen_hir_abyss: 'salvage_pen_hir_abyss',
  salvage_abyss_chest: 'salvage_pen_hir_abyss',
};

const COORD_EPSILON = 0.01;

interface TileMetaEntry {
  gid: number;
  id: string;
  group: string;
  walkable: boolean;
}

interface TilesMetaJson {
  tiles: TileMetaEntry[];
}

interface TmjProperty {
  name: string;
  type?: string;
  value: string | number | boolean;
}

interface TmjObject {
  id?: number;
  name?: string;
  type?: string;
  class?: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  properties?: TmjProperty[];
}

interface TmjLayer {
  name: string;
  type: string;
  data?: number[];
  objects?: TmjObject[];
}

interface TmjDocument {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  layers: TmjLayer[];
}

interface SharedEntitiesJson {
  zoneId: ZoneId;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  anchors: Record<string, { x: number; z: number; facing?: number; label?: string }>;
  encounters: Record<
    string,
    { tmjName: string; x: number; z: number; plateId: string; isWater?: boolean }
  >;
  steles: Record<string, { x: number; z: number }>;
  forageNodes: Record<string, { tmjName: string; x: number; z: number }>;
  secrets: Record<string, { tmjName: string; secretId: string; x: number; z: number }>;
  seaSalvage: Record<string, { x: number; z: number }>;
  seaHazards: Record<string, { kind: string; x: number; z: number }>;
  seaGuardianBuoy?: { id: string; tmjName: string; encounterId: string; x: number; z: number };
  hiddenCoves: Record<string, { x: number; z: number; discoveryRadius: number }>;
  exitZones: Record<string, { x: number; z: number; target: string }>;
  piers: Record<string, { x: number; z: number; dockX: number; dockZ: number }>;
  fastTravel: Record<string, { x: number; z: number }>;
  npcs: Record<string, { tmjName: string; anchorId: string; x: number; z: number }>;
}

interface ParsedTmj {
  width: number;
  height: number;
  tileSize: number;
  widthM: number;
  heightM: number;
  ground: number[];
  elevation: number[];
  decals: number[];
  props: Array<{
    name: string;
    propId: string;
    x: number;
    z: number;
    scale: number;
    elevation: number;
  }>;
  lightsFx: Array<{
    name: string;
    kind: string;
    x: number;
    z: number;
    props: Record<string, string | number | boolean>;
  }>;
  gameplay: Array<{
    name: string;
    type: string;
    x: number;
    z: number;
    props: Record<string, string | number | boolean>;
  }>;
  buildingColliders: Array<{ x: number; z: number; halfW: number; halfD: number; name: string }>;
  propColliders: Array<{ x: number; z: number; radius: number; name: string }>;
}

interface ValidationResult {
  errors: string[];
  warnings: string[];
  summaryLines: string[];
}

function readProps(props?: TmjProperty[]): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!props) return out;
  for (const p of props) out[p.name] = p.value;
  return out;
}

function resolveCanonicalForageId(name: string, propId?: string): string {
  if (propId) return propId;
  return TMJ_FORAGE_ID_MAP[name] ?? name;
}

function resolveCanonicalSecretId(name: string, secretProp?: string): string {
  return (
    TMJ_SECRET_ID_MAP[name] ??
    (secretProp ? TMJ_SECRET_ID_MAP[secretProp] ?? secretProp : name)
  );
}

function resolveCanonicalSalvageId(name: string, salvageProp?: string): string {
  return (
    TMJ_SALVAGE_ID_MAP[name] ??
    (salvageProp ? TMJ_SALVAGE_ID_MAP[salvageProp] ?? salvageProp : name)
  );
}

function coordsAligned(ax: number, az: number, bx: number, bz: number): boolean {
  return Math.hypot(ax - bx, az - bz) <= COORD_EPSILON;
}

function loadJson<T>(absPath: string): T {
  return JSON.parse(fs.readFileSync(absPath, 'utf-8')) as T;
}

function parseTmj(doc: TmjDocument): ParsedTmj {
  const width = doc.width;
  const height = doc.height;
  const tileSize = doc.tilewidth;
  const widthM = width * tileSize;
  const heightM = height * tileSize;

  const getTileLayer = (name: string): number[] => {
    const layer = doc.layers.find((l) => l.name === name && l.type === 'tilelayer');
    return layer?.data ?? [];
  };
  const getObjLayer = (name: string): TmjObject[] => {
    const layer = doc.layers.find((l) => l.name === name && l.type === 'objectgroup');
    return layer?.objects ?? [];
  };

  const ground = getTileLayer('ground');
  const elevation = getTileLayer('elevation');
  const decals = getTileLayer('decals');

  const elevAt = (x: number, z: number): number => {
    const tx = Math.floor(x / tileSize);
    const tz = Math.floor(z / tileSize);
    if (tx < 0 || tz < 0 || tx >= width || tz >= height) return 0;
    return elevation[tz * width + tx] ?? 0;
  };

  const props: ParsedTmj['props'] = [];
  const buildingColliders: ParsedTmj['buildingColliders'] = [];
  const propColliders: ParsedTmj['propColliders'] = [];

  for (const raw of getObjLayer('props')) {
    const p = readProps(raw.properties);
    const propId = String(p.propId ?? raw.type ?? '');
    const scale = typeof p.scale === 'number' ? p.scale : 1.0;
    const e = elevAt(raw.x, raw.y);
    const name = raw.name ?? propId;
    props.push({ name, propId, x: raw.x, z: raw.y, scale, elevation: e });

    if (e < 1) continue;
    const halves = BUILDING_AABB_HALVES[propId];
    if (halves) {
      const k = Math.max(0.85, scale * 0.96);
      buildingColliders.push({
        x: raw.x,
        z: raw.y,
        halfW: halves[0] * k,
        halfD: halves[1] * k,
        name,
      });
      continue;
    }
    const baseR = SOLID_PROP_RADII[propId];
    if (baseR !== undefined) {
      propColliders.push({
        x: raw.x,
        z: raw.y,
        radius: baseR * Math.max(0.75, scale * 0.9),
        name,
      });
    }
  }

  const lightsFx = getObjLayer('lights_fx').map((raw) => ({
    name: raw.name ?? '',
    kind: raw.type ?? raw.class ?? '',
    x: raw.x,
    z: raw.y,
    props: readProps(raw.properties),
  }));

  const gameplay = getObjLayer('gameplay').map((raw) => ({
    name: raw.name ?? '',
    type: raw.type ?? raw.class ?? '',
    x: raw.x,
    z: raw.y,
    props: readProps(raw.properties),
  }));

  return {
    width,
    height,
    tileSize,
    widthM,
    heightM,
    ground,
    elevation,
    decals,
    props,
    lightsFx,
    gameplay,
    buildingColliders,
    propColliders,
  };
}

function isWalkableFoot(
  map: ParsedTmj,
  tileMetaByGid: Map<number, TileMetaEntry>,
  x: number,
  z: number
): { ok: boolean; reason?: string } {
  if (x < 2 || z < 2 || x >= map.widthM - 2 || z >= map.heightM - 2) {
    return { ok: false, reason: `out of foot bounds (${x}, ${z})` };
  }
  const tx = Math.floor(x / map.tileSize);
  const tz = Math.floor(z / map.tileSize);
  const idx = tz * map.width + tx;
  const elev = map.elevation[idx] ?? 0;
  if (elev <= 0) {
    return { ok: false, reason: `tile (${tx},${tz}) has elevation=${elev} (water)` };
  }
  const gid = map.ground[idx] ?? 0;
  const meta = tileMetaByGid.get(gid);
  if (!meta) {
    return { ok: false, reason: `tile (${tx},${tz}) has unknown ground GID ${gid}` };
  }
  if (!meta.walkable) {
    return { ok: false, reason: `tile (${tx},${tz}) GID ${gid} (${meta.id}) is not walkable` };
  }
  for (const b of map.buildingColliders) {
    if (Math.abs(x - b.x) < b.halfW && Math.abs(z - b.z) < b.halfD) {
      return { ok: false, reason: `inside building AABB '${b.name}' at (${b.x},${b.z})` };
    }
  }
  for (const c of map.propColliders) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < c.radius) {
      return { ok: false, reason: `inside solid prop '${c.name}' (d=${d.toFixed(2)} < r=${c.radius.toFixed(2)})` };
    }
  }
  return { ok: true };
}

function isNavigableBoat(
  map: ParsedTmj,
  tileMetaByGid: Map<number, TileMetaEntry>,
  x: number,
  z: number
): { ok: boolean; reason?: string } {
  if (x < 3 || z < 3 || x >= map.widthM - 3 || z >= map.heightM - 3) {
    return { ok: false, reason: `out of boat bounds (${x}, ${z})` };
  }
  const tx = Math.floor(x / map.tileSize);
  const tz = Math.floor(z / map.tileSize);
  const idx = tz * map.width + tx;
  const elev = map.elevation[idx] ?? 0;
  if (elev !== 0) {
    return { ok: false, reason: `tile (${tx},${tz}) has elevation=${elev} (expected 0 water)` };
  }
  const gid = map.ground[idx] ?? 0;
  const meta = tileMetaByGid.get(gid);
  if (!meta || meta.group !== 'water') {
    return { ok: false, reason: `tile (${tx},${tz}) GID ${gid} is not a water tile` };
  }
  return { ok: true };
}

function computeSeaReachable(map: ParsedTmj, startTile: [number, number]): Set<string> {
  const seen = new Set<string>();
  const [sx, sz] = startTile;
  if (map.elevation[sz * map.width + sx] !== 0) return seen;
  const key = (x: number, z: number) => `${x},${z}`;
  const queue: Array<[number, number]> = [[sx, sz]];
  seen.add(key(sx, sz));
  while (queue.length > 0) {
    const [cx, cz] = queue.shift()!;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= map.width || nz >= map.height) continue;
      const k = key(nx, nz);
      if (!seen.has(k) && map.elevation[nz * map.width + nx] === 0) {
        seen.add(k);
        queue.push([nx, nz]);
      }
    }
  }
  return seen;
}

function computeFootReachable(
  map: ParsedTmj,
  tileMetaByGid: Map<number, TileMetaEntry>,
  starts: Array<[number, number]>
): Set<string> {
  const seen = new Set<string>();
  const key = (x: number, z: number) => `${x},${z}`;
  const isTileWalkable = (tx: number, tz: number): boolean => {
    if (tx < 0 || tz < 0 || tx >= map.width || tz >= map.height) return false;
    const idx = tz * map.width + tx;
    const elev = map.elevation[idx] ?? 0;
    if (elev < 1) return false;
    const meta = tileMetaByGid.get(map.ground[idx] ?? 0);
    if (!meta || !meta.walkable) return false;
    const cx = tx * map.tileSize + map.tileSize * 0.5;
    const cz = tz * map.tileSize + map.tileSize * 0.5;
    for (const b of map.buildingColliders) {
      if (Math.abs(cx - b.x) < b.halfW && Math.abs(cz - b.z) < b.halfD) return false;
    }
    for (const c of map.propColliders) {
      if (Math.hypot(cx - c.x, cz - c.z) < c.radius) return false;
    }
    return true;
  };

  const queue: Array<[number, number]> = [];
  for (const [sx, sz] of starts) {
    if (!isTileWalkable(sx, sz)) continue;
    const k = key(sx, sz);
    if (!seen.has(k)) {
      seen.add(k);
      queue.push([sx, sz]);
    }
  }

  while (queue.length > 0) {
    const [cx, cz] = queue.shift()!;
    const ce = map.elevation[cz * map.width + cx] ?? 0;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = cx + dx;
      const nz = cz + dz;
      const k = key(nx, nz);
      if (seen.has(k) || !isTileWalkable(nx, nz)) continue;
      const ne = map.elevation[nz * map.width + nx] ?? 0;
      if (Math.abs(ne - ce) <= 1) {
        seen.add(k);
        queue.push([nx, nz]);
      }
    }
  }
  return seen;
}

function validateZone(
  zone: ZoneDef,
  tileMetaByGid: Map<number, TileMetaEntry>,
  res: ValidationResult
): void {
  const prefix = `[${zone.id}]`;
  const tmjPath = path.join(REPO_ROOT, 'public', zone.mapFile);
  const entitiesPath = path.join(REPO_ROOT, 'data', 'world', `${zone.id}.entities.json`);

  if (!fs.existsSync(tmjPath)) {
    res.errors.push(`${prefix} Missing TMJ file: ${tmjPath}`);
    return;
  }
  if (!fs.existsSync(entitiesPath)) {
    res.errors.push(`${prefix} Missing shared entity source of truth: ${entitiesPath}`);
    return;
  }

  const tmjDoc = loadJson<TmjDocument>(tmjPath);
  const entities = loadJson<SharedEntitiesJson>(entitiesPath);
  const map = parseTmj(tmjDoc);

  // 1. Layers & dimensions
  const expectedLayers = ['ground', 'elevation', 'decals', 'props', 'lights_fx', 'gameplay'];
  for (const lname of expectedLayers) {
    if (!tmjDoc.layers.some((l) => l.name === lname)) {
      res.errors.push(`${prefix} Missing required layer '${lname}' in ${zone.mapFile}`);
    }
  }
  const expectedW = zone.bounds.maxX - zone.bounds.minX;
  const expectedH = zone.bounds.maxZ - zone.bounds.minZ;
  if (map.widthM !== expectedW || map.heightM !== expectedH) {
    res.errors.push(
      `${prefix} Map dimensions ${map.widthM}x${map.heightM}m do not match zone.bounds ${expectedW}x${expectedH}m`
    );
  }
  if (
    entities.bounds.minX !== zone.bounds.minX ||
    entities.bounds.maxX !== zone.bounds.maxX ||
    entities.bounds.minZ !== zone.bounds.minZ ||
    entities.bounds.maxZ !== zone.bounds.maxZ
  ) {
    res.errors.push(`${prefix} Shared JSON bounds mismatch worldContract zone.bounds`);
  }

  // 2. Tile integrity check
  const totalTiles = map.width * map.height;
  if (map.ground.length !== totalTiles || map.elevation.length !== totalTiles) {
    res.errors.push(`${prefix} Tile layer data length mismatch (expected ${totalTiles})`);
  } else {
    for (let i = 0; i < totalTiles; i++) {
      const gid = map.ground[i];
      const elev = map.elevation[i];
      const meta = tileMetaByGid.get(gid);
      if (!meta) {
        res.errors.push(`${prefix} Invalid ground GID ${gid} at tile index ${i}`);
        break;
      }
      if (elev === 0 && meta.walkable) {
        res.errors.push(`${prefix} Sea tile idx ${i} has walkable ground GID ${gid} (${meta.id})`);
        break;
      }
      if (elev >= 1 && !meta.walkable) {
        res.errors.push(`${prefix} Land tile idx ${i} (elev=${elev}) has non-walkable GID ${gid} (${meta.id})`);
        break;
      }
    }
  }

  // Index gameplay objects
  const gpByName = new Map<string, ParsedTmj['gameplay'][number]>();
  for (const o of map.gameplay) {
    if (gpByName.has(o.name)) {
      res.errors.push(`${prefix} Duplicate gameplay object name '${o.name}' in ${zone.mapFile}`);
    }
    gpByName.set(o.name, o);
  }
  const fxByName = new Map<string, ParsedTmj['lightsFx'][number]>();
  for (const fx of map.lightsFx) {
    fxByName.set(fx.name, fx);
  }

  // 3. Piers, Spawns, Sea BFS & Foot BFS
  const pierObjs = map.gameplay.filter((o) => o.type === 'pier');
  const spawnObjs = map.gameplay.filter((o) => o.type === 'spawn');
  if (pierObjs.length === 0) {
    res.errors.push(`${prefix} No pier gameplay object found in ${zone.mapFile}`);
  }
  if (spawnObjs.length === 0) {
    res.errors.push(`${prefix} No spawn gameplay object found in ${zone.mapFile}`);
  }
  let seaReachable = new Set<string>();
  const footStarts: Array<[number, number]> = [];
  for (const sp of spawnObjs) {
    footStarts.push([Math.floor(sp.x / map.tileSize), Math.floor(sp.z / map.tileSize)]);
  }
  for (const p of pierObjs) {
    footStarts.push([Math.floor(p.x / map.tileSize), Math.floor(p.z / map.tileSize)]);
    const landCheck = isWalkableFoot(map, tileMetaByGid, p.x, p.z);
    if (!landCheck.ok) {
      res.errors.push(`${prefix} Pier '${p.name}' at (${p.x},${p.z}) not walkable: ${landCheck.reason}`);
    }
    const dockX = typeof p.props.dockX === 'number' ? p.props.dockX : NaN;
    const dockZ = typeof p.props.dockZ === 'number' ? p.props.dockZ : NaN;
    const waterCheck = isNavigableBoat(map, tileMetaByGid, dockX, dockZ);
    if (!waterCheck.ok) {
      res.errors.push(`${prefix} Pier '${p.name}' dock (${dockX},${dockZ}) not navigable: ${waterCheck.reason}`);
    } else if (seaReachable.size === 0) {
      seaReachable = computeSeaReachable(map, [
        Math.floor(dockX / map.tileSize),
        Math.floor(dockZ / map.tileSize),
      ]);
    } else {
      const k = `${Math.floor(dockX / map.tileSize)},${Math.floor(dockZ / map.tileSize)}`;
      if (!seaReachable.has(k)) {
        res.errors.push(`${prefix} Pier '${p.name}' dock (${dockX},${dockZ}) disconnected by sea from primary pier`);
      }
    }
  }
  const footReachable = computeFootReachable(map, tileMetaByGid, footStarts);

  const checkWaterPoint = (label: string, x: number, z: number) => {
    const nav = isNavigableBoat(map, tileMetaByGid, x, z);
    if (!nav.ok) {
      res.errors.push(`${prefix} Water entity '${label}' (${x},${z}) invalid: ${nav.reason}`);
      return;
    }
    const k = `${Math.floor(x / map.tileSize)},${Math.floor(z / map.tileSize)}`;
    if (seaReachable.size > 0 && !seaReachable.has(k)) {
      res.errors.push(`${prefix} Water entity '${label}' (${x},${z}) unreachable by boat from pier docks`);
    }
  };

  const checkLandPoint = (label: string, x: number, z: number) => {
    const walk = isWalkableFoot(map, tileMetaByGid, x, z);
    if (!walk.ok) {
      res.errors.push(`${prefix} Land entity '${label}' (${x},${z}) invalid: ${walk.reason}`);
      return;
    }
    const k = `${Math.floor(x / map.tileSize)},${Math.floor(z / map.tileSize)}`;
    if (footReachable.size > 0 && !footReachable.has(k)) {
      res.errors.push(`${prefix} Land entity '${label}' (${x},${z}) unreachable on foot from piers/spawns`);
    }
  };

  // 4. Exit zones (every playable zone must have a navigable exit_zone to another playable zone)
  const exitZoneObjs = map.gameplay.filter((o) => o.type === 'exit_zone');
  if (exitZoneObjs.length === 0) {
    res.errors.push(`${prefix} No 'exit_zone' sea-lane buoy found in ${zone.mapFile}`);
  }
  for (const [ezId, ezDef] of Object.entries(entities.exitZones)) {
    const obj = gpByName.get(ezId);
    if (!obj || obj.type !== 'exit_zone') {
      res.errors.push(`${prefix} Missing exit_zone '${ezId}' in ${zone.mapFile}`);
      continue;
    }
    if (!coordsAligned(obj.x, obj.z, ezDef.x, ezDef.z)) {
      res.errors.push(`${prefix} exit_zone '${ezId}' coord mismatch: tmj=(${obj.x},${obj.z}) json=(${ezDef.x},${ezDef.z})`);
    }
    const targetZoneId = String(obj.props.target ?? '') as ZoneId;
    if (!ZONES[targetZoneId]?.playable) {
      res.errors.push(`${prefix} exit_zone '${ezId}' targets non-playable/unknown zone '${targetZoneId}'`);
    }
    checkWaterPoint(ezId, obj.x, obj.z);
  }

  // 5. Lore Steles (worldContract.LORE_STELES)
  const zoneSteles = LORE_STELES.filter((s) => s.zoneId === zone.id);
  for (const stele of zoneSteles) {
    const obj = map.gameplay.find(
      (o) => o.type === 'stele' && (o.name === stele.id || String(o.props.steleId ?? '') === stele.id)
    );
    if (!obj) {
      res.errors.push(`${prefix} Missing LoreStele '${stele.id}' in ${zone.mapFile}`);
      continue;
    }
    if (!coordsAligned(obj.x, obj.z, stele.x, stele.z)) {
      res.errors.push(`${prefix} LoreStele '${stele.id}' coord mismatch: tmj=(${obj.x},${obj.z}) contract=(${stele.x},${stele.z})`);
    }
    const jsonStele = entities.steles[stele.id];
    if (!jsonStele || !coordsAligned(jsonStele.x, jsonStele.z, stele.x, stele.z)) {
      res.errors.push(`${prefix} LoreStele '${stele.id}' missing or misaligned in ${zone.id}.entities.json`);
    }
    checkLandPoint(`stele:${stele.id}`, obj.x, obj.z);
  }

  // 6. Encounter Sites (worldContract.ENCOUNTER_SITES playableInSlice)
  const zoneEncounters = ENCOUNTER_SITES.filter((e) => e.zoneId === zone.id && e.playableInSlice);
  for (const enc of zoneEncounters) {
    const obj = map.gameplay.find(
      (o) =>
        o.type === 'encounter' &&
        (String(o.props.encounterId ?? '') === enc.id ||
          String(o.props.encounter ?? '') === enc.id ||
          o.name === enc.id)
    );
    if (!obj) {
      res.errors.push(`${prefix} Missing playable EncounterSite '${enc.id}' in ${zone.mapFile}`);
      continue;
    }
    if (!coordsAligned(obj.x, obj.z, enc.x, enc.z)) {
      res.errors.push(`${prefix} EncounterSite '${enc.id}' coord mismatch: tmj=(${obj.x},${obj.z}) contract=(${enc.x},${enc.z})`);
    }
    const jsonEnc = entities.encounters[enc.id];
    if (!jsonEnc || !coordsAligned(jsonEnc.x, jsonEnc.z, enc.x, enc.z)) {
      res.errors.push(`${prefix} EncounterSite '${enc.id}' missing or misaligned in ${zone.id}.entities.json`);
    }
    if (enc.plateId === 'sea_battle') {
      checkWaterPoint(`encounter:${enc.id}`, obj.x, obj.z);
    } else {
      checkLandPoint(`encounter:${enc.id}`, obj.x, obj.z);
    }
  }

  // 7. Fast-Travel Points (worldContract.FAST_TRAVEL_POINTS playableInSlice)
  const zoneFastTravel = FAST_TRAVEL_POINTS.filter((ft) => ft.zoneId === zone.id && ft.playableInSlice);
  for (const ft of zoneFastTravel) {
    const jsonFt = entities.fastTravel[ft.id];
    if (!jsonFt || !coordsAligned(jsonFt.x, jsonFt.z, ft.x, ft.z)) {
      res.errors.push(`${prefix} FastTravel '${ft.id}' missing or misaligned in ${zone.id}.entities.json`);
    }
    checkLandPoint(`fastTravel:${ft.id}`, ft.x, ft.z);
  }

  // 8. NPC Profiles (npcProfiles.NPC_PROFILES playableInSlice)
  const zoneNpcs = Object.values(NPC_PROFILES).filter((n) => n.zoneId === zone.id && n.playableInSlice);
  for (const npc of zoneNpcs) {
    const directObj = map.gameplay.find(
      (o) => o.type === 'npc' && String(o.props.npcId ?? '') === npc.id
    );
    const anchor = npc.anchorId ? zone.anchors[npc.anchorId] : undefined;
    if (!anchor) {
      res.errors.push(`${prefix} NPC '${npc.id}' missing anchor '${npc.anchorId}' in ZONES.${zone.id}.anchors`);
    }
    if (directObj) {
      if (anchor && !coordsAligned(directObj.x, directObj.z, anchor.x, anchor.z)) {
        res.errors.push(`${prefix} NPC '${npc.id}' coord mismatch: tmj=(${directObj.x},${directObj.z}) anchor=(${anchor.x},${anchor.z})`);
      }
      checkLandPoint(`npc:${npc.id}`, directObj.x, directObj.z);
    } else if (npc.insidePlateId) {
      const plateEntry = map.gameplay.find(
        (o) =>
          (o.type === 'exit' || o.type === 'plate' || o.type === 'vista') &&
          String(o.props.plateId ?? '') === npc.insidePlateId
      );
      if (!plateEntry) {
        res.errors.push(
          `${prefix} Interior NPC '${npc.id}' expects plate '${npc.insidePlateId}', but no entry exists in ${zone.mapFile}`
        );
      } else {
        if (anchor && !coordsAligned(plateEntry.x, plateEntry.z, anchor.x, anchor.z)) {
          res.errors.push(
            `${prefix} Interior NPC '${npc.id}' anchor (${anchor.x},${anchor.z}) misaligned with plate entry (${plateEntry.x},${plateEntry.z})`
          );
        }
        checkLandPoint(`npc-plate:${npc.id}`, plateEntry.x, plateEntry.z);
      }
    } else {
      res.errors.push(`${prefix} Missing NPC '${npc.id}' in ${zone.mapFile}`);
    }
  }

  // 9. Forage Nodes (foraging.FORAGE_NODES)
  const zoneForage = FORAGE_NODES.filter((f) => f.zoneId === zone.id);
  const tmjForageByCanonical = new Map<string, ParsedTmj['gameplay'][number]>();
  for (const o of map.gameplay) {
    if (o.type !== 'forage') continue;
    const cid = resolveCanonicalForageId(
      o.name,
      typeof o.props.forageId === 'string' ? o.props.forageId : undefined
    );
    tmjForageByCanonical.set(cid, o);
  }
  for (const fn of zoneForage) {
    const obj = tmjForageByCanonical.get(fn.id);
    if (!obj) {
      res.errors.push(`${prefix} Missing ForageNode '${fn.id}' in ${zone.mapFile}`);
      continue;
    }
    const jsonForage = entities.forageNodes[fn.id];
    if (!jsonForage || !coordsAligned(obj.x, obj.z, jsonForage.x, jsonForage.z)) {
      res.errors.push(
        `${prefix} ForageNode '${fn.id}' coord mismatch between tmj=(${obj.x},${obj.z}) and ${zone.id}.entities.json`
      );
    }
    if (!coordsAligned(obj.x, obj.z, fn.x, fn.z)) {
      res.errors.push(
        `${prefix} ForageNode '${fn.id}' coord mismatch: tmj=(${obj.x},${obj.z}) foraging.ts=(${fn.x},${fn.z})`
      );
    }
    checkLandPoint(`forage:${fn.id}`, obj.x, obj.z);
  }

  // 10. World Secrets (worldSecrets.WORLD_SECRETS + standing_stones offsets)
  const zoneSecrets = WORLD_SECRETS.filter((s) => s.zoneId === zone.id);
  const tmjSecretByCanonical = new Map<string, ParsedTmj['gameplay'][number]>();
  for (const o of map.gameplay) {
    if (o.type !== 'secret') continue;
    const cid = resolveCanonicalSecretId(
      o.name,
      typeof o.props.secretId === 'string' ? o.props.secretId : undefined
    );
    tmjSecretByCanonical.set(cid, o);
  }
  for (const sec of zoneSecrets) {
    const obj = tmjSecretByCanonical.get(sec.id);
    if (!obj) {
      res.errors.push(`${prefix} Missing WorldSecret '${sec.id}' in ${zone.mapFile}`);
      continue;
    }
    const jsonSec = entities.secrets[sec.id];
    if (!jsonSec || !coordsAligned(obj.x, obj.z, jsonSec.x, jsonSec.z)) {
      res.errors.push(
        `${prefix} WorldSecret '${sec.id}' coord mismatch between tmj=(${obj.x},${obj.z}) and ${zone.id}.entities.json`
      );
    }
    if (!coordsAligned(obj.x, obj.z, sec.x, sec.z)) {
      res.errors.push(
        `${prefix} WorldSecret '${sec.id}' coord mismatch: tmj=(${obj.x},${obj.z}) worldSecrets.ts=(${sec.x},${sec.z})`
      );
    }
    checkLandPoint(`secret:${sec.id}`, obj.x, obj.z);
    if (sec.kind === 'standing_stones') {
      for (const idx of [0, 1, 2] as const) {
        const pos = getStandingStoneWorldPosition(sec, idx);
        checkLandPoint(`secret:${sec.id}:stone_${idx}`, pos.x, pos.z);
      }
    }
  }

  // 11. Sea Salvage Nodes (seaEvents.SEA_SALVAGE_NODES)
  const zoneSalvage = SEA_SALVAGE_NODES.filter((s) => s.zoneId === zone.id);
  const tmjSalvageByCanonical = new Map<string, ParsedTmj['gameplay'][number]>();
  for (const o of map.gameplay) {
    if (o.type !== 'salvage') continue;
    const cid = resolveCanonicalSalvageId(
      o.name,
      typeof o.props.salvageId === 'string' ? o.props.salvageId : undefined
    );
    tmjSalvageByCanonical.set(cid, o);
  }
  for (const salv of zoneSalvage) {
    const obj = tmjSalvageByCanonical.get(salv.id);
    if (!obj) {
      res.errors.push(`${prefix} Missing SeaSalvageNode '${salv.id}' in ${zone.mapFile}`);
      continue;
    }
    if (!coordsAligned(obj.x, obj.z, salv.x, salv.z)) {
      res.errors.push(
        `${prefix} SeaSalvageNode '${salv.id}' coord mismatch: tmj=(${obj.x},${obj.z}) seaEvents.ts=(${salv.x},${salv.z})`
      );
    }
    const jsonSalv = entities.seaSalvage[salv.id];
    if (!jsonSalv || !coordsAligned(jsonSalv.x, jsonSalv.z, salv.x, salv.z)) {
      res.errors.push(`${prefix} SeaSalvageNode '${salv.id}' missing or misaligned in ${zone.id}.entities.json`);
    }
    checkWaterPoint(`salvage:${salv.id}`, obj.x, obj.z);
  }

  // 12. Sea Hazards (seaEvents.SEA_HAZARDS -> gameplay + lights_fx)
  const zoneHazards = SEA_HAZARDS.filter((h) => h.zoneId === zone.id);
  for (const haz of zoneHazards) {
    const gpObj = gpByName.get(haz.id);
    if (!gpObj) {
      res.errors.push(`${prefix} Missing SeaHazard '${haz.id}' in gameplay layer of ${zone.mapFile}`);
    } else if (!coordsAligned(gpObj.x, gpObj.z, haz.x, haz.z)) {
      res.errors.push(
        `${prefix} SeaHazard '${haz.id}' gameplay coord mismatch: tmj=(${gpObj.x},${gpObj.z}) seaEvents.ts=(${haz.x},${haz.z})`
      );
    }
    const fxObj = fxByName.get(haz.id);
    if (!fxObj) {
      res.errors.push(`${prefix} Missing SeaHazard '${haz.id}' in lights_fx layer of ${zone.mapFile}`);
    } else if (!coordsAligned(fxObj.x, fxObj.z, haz.x, haz.z)) {
      res.errors.push(
        `${prefix} SeaHazard '${haz.id}' lights_fx coord mismatch: tmj=(${fxObj.x},${fxObj.z}) seaEvents.ts=(${haz.x},${haz.z})`
      );
    }
    const jsonHaz = entities.seaHazards[haz.id];
    if (!jsonHaz || !coordsAligned(jsonHaz.x, jsonHaz.z, haz.x, haz.z)) {
      res.errors.push(`${prefix} SeaHazard '${haz.id}' missing or misaligned in ${zone.id}.entities.json`);
    }
    checkWaterPoint(`hazard:${haz.id}`, haz.x, haz.z);
  }

  // 13. Sea Guardian Buoy (seaEvents.SEA_GUARDIAN_BUOY)
  if (SEA_GUARDIAN_BUOY.zoneId === zone.id) {
    const buoyObj = map.gameplay.find(
      (o) => o.type === 'encounter' && String(o.props.encounterId ?? '') === 'sea_guardian'
    );
    if (!buoyObj) {
      res.errors.push(`${prefix} Missing SEA_GUARDIAN_BUOY encounter in ${zone.mapFile}`);
    } else if (!coordsAligned(buoyObj.x, buoyObj.z, SEA_GUARDIAN_BUOY.x, SEA_GUARDIAN_BUOY.z)) {
      res.errors.push(
        `${prefix} SEA_GUARDIAN_BUOY coord mismatch: tmj=(${buoyObj.x},${buoyObj.z}) seaEvents.ts=(${SEA_GUARDIAN_BUOY.x},${SEA_GUARDIAN_BUOY.z})`
      );
    }
    if (
      !entities.seaGuardianBuoy ||
      !coordsAligned(
        entities.seaGuardianBuoy.x,
        entities.seaGuardianBuoy.z,
        SEA_GUARDIAN_BUOY.x,
        SEA_GUARDIAN_BUOY.z
      )
    ) {
      res.errors.push(`${prefix} SEA_GUARDIAN_BUOY missing or misaligned in ${zone.id}.entities.json`);
    }
    checkWaterPoint('sea_guardian_buoy', SEA_GUARDIAN_BUOY.x, SEA_GUARDIAN_BUOY.z);
  }

  // 14. Hidden Coves (seaEvents.HIDDEN_COVES)
  const zoneCoves = HIDDEN_COVES.filter((c) => c.zoneId === zone.id);
  for (const cove of zoneCoves) {
    const jsonCove = entities.hiddenCoves[cove.id];
    if (!jsonCove || !coordsAligned(jsonCove.x, jsonCove.z, cove.x, cove.z)) {
      res.errors.push(`${prefix} HiddenCove '${cove.id}' missing or misaligned in ${zone.id}.entities.json`);
    }
    // Verify cove is discoverable within its discoveryRadius from reachable sea water
    let minWaterDist = Infinity;
    for (let tz = 0; tz < map.height; tz++) {
      for (let tx = 0; tx < map.width; tx++) {
        if (map.elevation[tz * map.width + tx] !== 0) continue;
        if (seaReachable.size > 0 && !seaReachable.has(`${tx},${tz}`)) continue;
        const wx = (tx + 0.5) * map.tileSize;
        const wz = (tz + 0.5) * map.tileSize;
        const d = Math.hypot(wx - cove.x, wz - cove.z);
        if (d < minWaterDist) minWaterDist = d;
      }
    }
    if (minWaterDist > cove.discoveryRadius) {
      res.errors.push(
        `${prefix} HiddenCove '${cove.id}' (${cove.x},${cove.z}) unreachable by boat: nearest water is ${minWaterDist.toFixed(1)}m > discoveryRadius ${cove.discoveryRadius}m`
      );
    }
  }

  // 15. Zone Anchors alignment with shared JSON
  const anchorEntries = Object.entries(zone.anchors);
  for (const [aid, anchor] of anchorEntries) {
    if (!anchor) continue;
    const jsonAnchor = entities.anchors[aid];
    if (!jsonAnchor || !coordsAligned(jsonAnchor.x, jsonAnchor.z, anchor.x, anchor.z)) {
      res.errors.push(`${prefix} Anchor '${aid}' misaligned with ${zone.id}.entities.json`);
    }
    if (
      anchor.x < zone.bounds.minX ||
      anchor.x > zone.bounds.maxX ||
      anchor.z < zone.bounds.minZ ||
      anchor.z > zone.bounds.maxZ
    ) {
      res.errors.push(`${prefix} Anchor '${aid}' (${anchor.x},${anchor.z}) outside zone bounds`);
    }
  }

  res.summaryLines.push(
    `  ✓ ${zone.id.padEnd(12)} | ${map.width}x${map.height}x${map.tileSize}m | ` +
      `anchors=${anchorEntries.length} npcs=${zoneNpcs.length} steles=${zoneSteles.length} ` +
      `forage=${zoneForage.length} secrets=${zoneSecrets.length} encounters=${zoneEncounters.length} ` +
      `salvage=${zoneSalvage.length} hazards=${zoneHazards.length} coves=${zoneCoves.length} ` +
      `piers=${pierObjs.length} exits=${exitZoneObjs.length}`
  );
}

function main(): void {
  const tilesMetaPath = path.join(REPO_ROOT, 'public', 'biomes', 'crozon_coast', 'tiles_meta.json');
  const tilesMeta = loadJson<TilesMetaJson>(tilesMetaPath);
  const tileMetaByGid = new Map<number, TileMetaEntry>();
  for (const t of tilesMeta.tiles) {
    tileMetaByGid.set(t.gid, t);
  }

  const playableZones = Object.values(ZONES).filter((z) => z.playable);
  const result: ValidationResult = {
    errors: [],
    warnings: [],
    summaryLines: [],
  };

  for (const zone of playableZones) {
    validateZone(zone, tileMetaByGid, result);
  }

  console.log('=== Penn-ar-Bed Content Validation ===');
  for (const line of result.summaryLines) {
    console.log(line);
  }

  if (result.warnings.length > 0) {
    console.warn(`\nWarnings (${result.warnings.length}):`);
    for (const w of result.warnings) console.warn(`  ⚠ ${w}`);
  }

  if (result.errors.length > 0) {
    console.error(`\nErrors (${result.errors.length}):`);
    for (const e of result.errors) console.error(`  ✗ ${e}`);
  }

  console.log(
    `\nSummary: ${playableZones.length} playable zones checked, ${result.errors.length} errors, ${result.warnings.length} warnings.`
  );

  if (result.errors.length > 0 || result.warnings.length > 0) {
    process.exit(1);
  }
}

main();
