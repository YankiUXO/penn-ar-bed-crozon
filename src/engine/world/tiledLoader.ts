import * as THREE from 'three';
import type { ZoneId } from '../../config/worldContract';
import { assetCache } from './assetCache';

// ============================================================================
// PENN-AR-BED V2 — TILED `.tmj` MAP PARSER, COLLISION GRID & CLIFF BUILDER
// Parses tiled maps (40x40x4m legacy or 80x80x2m = 160x160m) with 6 layers:
//   ground, elevation, decals, props, lights_fx, gameplay
// Uses top-left UV coordinates (`flipY = false` on textures).
// ============================================================================

export const SEA_LEVEL_Y = 0.0;

/** Elevation integer (0..4) -> physical height in meters above sea level. */
const ELEVATION_HEIGHTS_M: readonly number[] = [-1.5, 0.6, 2.4, 4.4, 6.6];

export function getElevationHeightM(elev: number): number {
  const idx = Math.max(0, Math.min(ELEVATION_HEIGHTS_M.length - 1, Math.round(elev)));
  return ELEVATION_HEIGHTS_M[idx];
}

export interface TileMetaEntry {
  gid: number;
  id: string;
  group: string;
  walkable: boolean;
  col: number;
  row: number;
  uv: [number, number, number, number];
}

export interface TilesMetaJson {
  biome: string;
  atlasSize: [number, number];
  tileSize: number;
  columns: number;
  rows: number;
  uvOrigin: 'top-left';
  tiles: TileMetaEntry[];
}

export interface PropAtlasEntry {
  uv: [number, number, number, number];
  sizeM: [number, number];
  pivotY: number;
  sway: number;
  castShadow: boolean;
  occluder?: boolean;
  hasChimney?: boolean;
  hasWindows?: boolean;
  isSeaProp?: boolean;
  solidRadius?: number;
}

export interface PropsAtlasJson {
  uvOrigin: 'top-left';
  [propId: string]: PropAtlasEntry | 'top-left';
}

export interface ParsedProp {
  id: string;
  name: string;
  propId: string;
  x: number;
  z: number;
  y: number;
  scale: number;
  flipX: boolean;
  elevation: number;
}

export type LightFxKind =
  | 'lantern'
  | 'hearth'
  | 'rune'
  | 'whirlpool'
  | 'fog_bank'
  | 'reef';

export interface ParsedLightFx {
  id: string;
  name: string;
  kind: LightFxKind;
  x: number;
  z: number;
  width: number;
  height: number;
  color: string;
  radius: number;
  intensity: number;
  flicker: number;
  pullStrength: number;
  damage: number;
  conceals?: string;
}

export type GameplayObjectType =
  | 'spawn'
  | 'exit'
  | 'exit_zone'
  | 'stele'
  | 'npc'
  | 'service'
  | 'forage'
  | 'secret'
  | 'encounter'
  | 'pier'
  | 'boat_spawn'
  | 'boat_start'
  | 'hazard'
  | 'whirlpool'
  | 'fog_bank'
  | 'reef'
  | 'salvage'
  | 'vista'
  | 'ritual'
  | 'plate'
  | 'forge'
  | 'hearth';

export interface ParsedGameplayObject {
  id: string;
  name: string;
  type: GameplayObjectType;
  x: number;
  z: number;
  width: number;
  height: number;
  properties: Record<string, string | number | boolean>;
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
  visible?: boolean;
  properties?: TmjProperty[];
}

interface TmjLayer {
  name: string;
  type: 'tilelayer' | 'objectgroup' | string;
  width?: number;
  height?: number;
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

interface PropCollider {
  x: number;
  z: number;
  radius: number;
}

export interface BuildingCollider {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  propId: string;
}

/** Contract 3: Exact half-extents [halfW, halfD] (meters) for low-poly 3D Breton buildings. */
export const BUILDING_AABB_HALVES: Readonly<Record<string, readonly [number, number]>> = {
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

export const BUILDING_3D_IDS: ReadonlySet<string> = new Set(Object.keys(BUILDING_AABB_HALVES));

export const SOLID_PROP_RADII: Readonly<Record<string, number>> = {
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

export const SEA_PROP_IDS: ReadonlySet<string> = new Set([
  'sea_buoy',
  'salvage_chest',
  'sea_stack',
  'sea_arch',
  'sea_needle',
  'shipwreck_ribs',
  'cardinal_beacon',
  'reef_cluster',
  'kelp_bed',
]);

const GID_STONE_STAIRS_NS = 19;
const GID_STONE_STAIRS_EW = 20;
const GID_QUAY_GRANITE = 21;
const GID_SLIPWAY_COBBLE = 22;
const GID_CLIFF_STRATA = 29;
const GID_CLIFF_WET_KELP = 30;
const GID_TIMBER_DECK = 31;

/** Maps TMJ forage names to canonical `foraging.ts` IDs. */
const TMJ_FORAGE_ID_MAP: Readonly<Record<string, string>> = {
  forage_heather_ker_ys: 'fg_ker_ys_heather',
  forage_apples_ker_ys: 'fg_ker_ys_apples',
  forage_salt_menhir: 'fg_menhir_salt',
  forage_peat_menhir: 'fg_menhir_peat',
  forage_pen_hir_salt: 'forage_pen_hir_salt',
  forage_pen_hir_heather: 'forage_pen_hir_heather',
  forage_pen_hir_peat: 'forage_pen_hir_peat',
};

/** Maps TMJ secret names/secretIds to canonical `worldSecrets.ts` IDs. */
const TMJ_SECRET_ID_MAP: Readonly<Record<string, string>> = {
  cairn_menhir: 'cairn_menhir',
  fractured_cairn: 'cairn_menhir',
  spectral_cache_chapel: 'spectral_cache_chapel',
  spectral_cache: 'spectral_cache_chapel',
  cairn_pen_hir: 'cairn_pen_hir',
  spectral_cache_pen_hir: 'spectral_cache_pen_hir',
};

/** Maps TMJ salvage names to canonical `seaEvents.ts` IDs. */
const TMJ_SALVAGE_ID_MAP: Readonly<Record<string, string>> = {
  salvage_fog_chest: 'salvage_fog_chest',
  salvage_pen_hir_abyss: 'salvage_pen_hir_abyss',
  salvage_abyss_chest: 'salvage_pen_hir_abyss',
};

function readProps(props?: TmjProperty[]): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!props) return out;
  for (let i = 0; i < props.length; i++) {
    out[props[i].name] = props[i].value;
  }
  return out;
}

function deterministicHash(tx: number, tz: number, salt: number): number {
  let n = tx * 374761393 + tz * 668265263 + salt * 1442695041;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

export function resolveCanonicalForageId(name: string): string {
  return TMJ_FORAGE_ID_MAP[name] ?? name;
}

export function resolveCanonicalSecretId(name: string, secretProp?: string): string {
  return TMJ_SECRET_ID_MAP[name] ?? (secretProp ? TMJ_SECRET_ID_MAP[secretProp] ?? secretProp : name);
}

export function resolveCanonicalSalvageId(name: string, salvageProp?: string): string {
  return (
    TMJ_SALVAGE_ID_MAP[name] ??
    (salvageProp ? TMJ_SALVAGE_ID_MAP[salvageProp] ?? salvageProp : name)
  );
}

export class ParsedMapData {
  public readonly zoneId: ZoneId;
  public readonly widthTiles: number;
  public readonly heightTiles: number;
  public readonly tileSize: number;
  public readonly widthM: number;
  public readonly heightM: number;
  public readonly groundData: Int32Array;
  public readonly elevationData: Uint8Array;
  public readonly decalsData: Int32Array;
  public readonly tileMetaByGid: Map<number, TileMetaEntry>;
  public readonly props: ParsedProp[];
  public readonly lightsFx: ParsedLightFx[];
  public readonly gameplayObjects: ParsedGameplayObject[];
  public readonly propColliders: PropCollider[];
  public readonly buildingColliders: BuildingCollider[];
  public readonly tileAtlasCols: number;
  public readonly tileAtlasRows: number;
  public readonly shoreDistanceField: Float32Array;
  public readonly waterMaskTexture: THREE.DataTexture;
  public readonly groundDataTexture: THREE.DataTexture;

  constructor(
    zoneId: ZoneId,
    widthTiles: number,
    heightTiles: number,
    tileSize: number,
    groundData: Int32Array,
    elevationData: Uint8Array,
    decalsData: Int32Array,
    tileMetaByGid: Map<number, TileMetaEntry>,
    props: ParsedProp[],
    lightsFx: ParsedLightFx[],
    gameplayObjects: ParsedGameplayObject[],
    tileAtlasCols = 8,
    tileAtlasRows = 4
  ) {
    this.zoneId = zoneId;
    this.widthTiles = widthTiles;
    this.heightTiles = heightTiles;
    this.tileSize = tileSize;
    this.widthM = widthTiles * tileSize;
    this.heightM = heightTiles * tileSize;
    this.groundData = groundData;
    this.elevationData = elevationData;
    this.decalsData = decalsData;
    this.tileMetaByGid = tileMetaByGid;
    this.props = props;
    this.lightsFx = lightsFx;
    this.gameplayObjects = gameplayObjects;
    this.tileAtlasCols = Math.max(1, tileAtlasCols);
    this.tileAtlasRows = Math.max(1, tileAtlasRows);

    this.propColliders = [];
    this.buildingColliders = [];
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (p.elevation < 1) continue;
      const halves = BUILDING_AABB_HALVES[p.propId];
      if (halves && BUILDING_3D_IDS.has(p.propId)) {
        const k = Math.max(0.85, p.scale * 0.96);
        this.buildingColliders.push({
          x: p.x,
          z: p.z,
          halfW: halves[0] * k,
          halfD: halves[1] * k,
          propId: p.propId,
        });
        continue;
      }
      const baseR = SOLID_PROP_RADII[p.propId];
      if (baseR !== undefined) {
        this.propColliders.push({ x: p.x, z: p.z, radius: baseR * Math.max(0.75, p.scale * 0.9) });
      }
    }

    this.shoreDistanceField = this.buildShoreDistanceField();
    this.waterMaskTexture = this.buildWaterMaskTexture();
    this.groundDataTexture = this.buildGroundDataTexture();
  }

  private tileIndex(tx: number, tz: number): number {
    return tz * this.widthTiles + tx;
  }

  public getTileCoords(x: number, z: number): { tx: number; tz: number } {
    return {
      tx: Math.floor(x / this.tileSize),
      tz: Math.floor(z / this.tileSize),
    };
  }

  public getElevationAtTile(tx: number, tz: number): number {
    if (tx < 0 || tz < 0 || tx >= this.widthTiles || tz >= this.heightTiles) {
      return 0;
    }
    return this.elevationData[this.tileIndex(tx, tz)];
  }

  public getTileElevation(x: number, z: number): number {
    const tx = Math.floor(x / this.tileSize);
    const tz = Math.floor(z / this.tileSize);
    return this.getElevationAtTile(tx, tz);
  }

  public getGroundGidAtTile(tx: number, tz: number): number {
    if (tx < 0 || tz < 0 || tx >= this.widthTiles || tz >= this.heightTiles) {
      return 1;
    }
    return this.groundData[this.tileIndex(tx, tz)];
  }

  public getHeightM(x: number, z: number): number {
    return getElevationHeightM(this.getTileElevation(x, z));
  }

  /**
   * Returns [yNW, yNE, ySE, ySW, sloped] for a land tile.
   * For carved stone stairs (`19` N/S, `20` E/W) and slipways (`22` N/S or E/W),
   * tilts smoothly toward orthogonal `|Δelev| === 1` neighbors (and into sea level
   * for slipways touching water), meeting consecutive slope tiles at their midpoint.
   */
  public getSlopeCornerHeights(
    tx: number,
    tz: number
  ): [number, number, number, number, boolean] {
    const elev = this.getElevationAtTile(tx, tz);
    const baseY = getElevationHeightM(elev);
    if (elev === 0) return [SEA_LEVEL_Y, SEA_LEVEL_Y, SEA_LEVEL_Y, SEA_LEVEL_Y, false];

    const gid = this.getGroundGidAtTile(tx, tz);
    if (gid !== GID_STONE_STAIRS_NS && gid !== GID_STONE_STAIRS_EW && gid !== GID_SLIPWAY_COBBLE) {
      return [baseY, baseY, baseY, baseY, false];
    }

    const isSlipway = gid === GID_SLIPWAY_COBBLE;
    const isSlopeOnAxis = (nGid: number, axis: 'ns' | 'ew'): boolean => {
      if (nGid === GID_SLIPWAY_COBBLE) return true;
      return axis === 'ns' ? nGid === GID_STONE_STAIRS_NS : nGid === GID_STONE_STAIRS_EW;
    };

    const resolveAxis = (
      axis: 'ns' | 'ew',
      nxNeg: number,
      nzNeg: number,
      nxPos: number,
      nzPos: number
    ): { yNeg: number; yPos: number; sloped: boolean; delta: number; touchesWater: boolean } => {
      const eNeg = this.getElevationAtTile(nxNeg, nzNeg);
      const ePos = this.getElevationAtTile(nxPos, nzPos);
      const gNeg = this.getGroundGidAtTile(nxNeg, nzNeg);
      const gPos = this.getGroundGidAtTile(nxPos, nzPos);

      let yNeg = baseY;
      let yPos = baseY;
      let touchesWater = false;

      if (eNeg >= 1 && Math.abs(eNeg - elev) === 1) {
        const ny = getElevationHeightM(eNeg);
        yNeg = isSlopeOnAxis(gNeg, axis) ? 0.5 * (baseY + ny) : ny;
      } else if (isSlipway && eNeg === 0 && elev === 1) {
        yNeg = -0.14;
        touchesWater = true;
      }

      if (ePos >= 1 && Math.abs(ePos - elev) === 1) {
        const ny = getElevationHeightM(ePos);
        yPos = isSlopeOnAxis(gPos, axis) ? 0.5 * (baseY + ny) : ny;
      } else if (isSlipway && ePos === 0 && elev === 1) {
        yPos = -0.14;
        touchesWater = true;
      }

      const delta = Math.abs(yPos - yNeg) + Math.abs(yNeg - baseY) + Math.abs(yPos - baseY);
      return { yNeg, yPos, sloped: delta > 0.01, delta, touchesWater };
    };

    if (gid === GID_STONE_STAIRS_NS) {
      const ns = resolveAxis('ns', tx, tz - 1, tx, tz + 1);
      if (ns.sloped) return [ns.yNeg, ns.yNeg, ns.yPos, ns.yPos, true];
      return [baseY, baseY, baseY, baseY, false];
    }

    if (gid === GID_STONE_STAIRS_EW) {
      const ew = resolveAxis('ew', tx - 1, tz, tx + 1, tz);
      if (ew.sloped) return [ew.yNeg, ew.yPos, ew.yPos, ew.yNeg, true];
      return [baseY, baseY, baseY, baseY, false];
    }

    // Slipway cobble (22): check both axes; prefer water-bound axis, else larger delta.
    const ns = resolveAxis('ns', tx, tz - 1, tx, tz + 1);
    const ew = resolveAxis('ew', tx - 1, tz, tx + 1, tz);
    if (ns.sloped && ew.sloped) {
      const useEw = (ew.touchesWater && !ns.touchesWater) || (ew.touchesWater === ns.touchesWater && ew.delta > ns.delta);
      return useEw
        ? [ew.yNeg, ew.yPos, ew.yPos, ew.yNeg, true]
        : [ns.yNeg, ns.yNeg, ns.yPos, ns.yPos, true];
    }
    if (ew.sloped) return [ew.yNeg, ew.yPos, ew.yPos, ew.yNeg, true];
    if (ns.sloped) return [ns.yNeg, ns.yNeg, ns.yPos, ns.yPos, true];
    return [baseY, baseY, baseY, baseY, false];
  }

  /** Smoothed height across walkable `|Δelev| <= 1` edges and exact linear slope on stairs/slipways. */
  public getSampledHeightM(x: number, z: number): number {
    const fx = x / this.tileSize;
    const fz = z / this.tileSize;
    const tx = Math.floor(fx);
    const tz = Math.floor(fz);
    const elev = this.getElevationAtTile(tx, tz);
    const baseH = getElevationHeightM(elev);
    if (elev === 0) return SEA_LEVEL_Y;

    const lx = Math.max(0, Math.min(1, fx - tx));
    const lz = Math.max(0, Math.min(1, fz - tz));

    const [yNW, yNE, ySE, ySW, sloped] = this.getSlopeCornerHeights(tx, tz);
    if (sloped) {
      const yN = yNW + (yNE - yNW) * lx;
      const yS = ySW + (ySE - ySW) * lx;
      return yN + (yS - yN) * lz;
    }

    const edgeBand = 0.36;
    let sum = baseH;
    let weight = 1.0;
    let minUpLift = baseH;

    const blendNeighbor = (
      nx: number,
      nz: number,
      edgeDist: number,
      side: 'w' | 'e' | 'n' | 's'
    ) => {
      const nElev = this.getElevationAtTile(nx, nz);
      if (nElev < 1 || Math.abs(nElev - elev) !== 1) return;
      const [nyNW, nyNE, nySE, nySW, nSloped] = this.getSlopeCornerHeights(nx, nz);
      // Skip artificial step blending when neighboring stairs/slipway already meet this tile edge flush
      if (nSloped) {
        const edgeAvg =
          side === 'w'
            ? 0.5 * (nyNE + nySE)
            : side === 'e'
              ? 0.5 * (nyNW + nySW)
              : side === 'n'
                ? 0.5 * (nySW + nySE)
                : 0.5 * (nyNW + nyNE);
        if (Math.abs(edgeAvg - baseH) < 0.08) return;
      }
      const t = Math.max(0, Math.min(1, 1 - edgeDist / edgeBand));
      const smooth = t * t * (3 - 2 * t);
      const nh = getElevationHeightM(nElev);
      // Bias slightly higher when approaching an upward step so sprite feet clear the skirt edge
      const w = smooth * (nElev > elev ? 0.92 : 0.42);
      sum += nh * w;
      weight += w;
      if (nElev > elev && edgeDist < 0.20) {
        minUpLift = Math.max(minUpLift, baseH + (nh - baseH) * smooth * 0.65);
      }
    };

    if (lx < edgeBand) blendNeighbor(tx - 1, tz, lx, 'w');
    else if (lx > 1 - edgeBand) blendNeighbor(tx + 1, tz, 1 - lx, 'e');
    if (lz < edgeBand) blendNeighbor(tx, tz - 1, lz, 'n');
    else if (lz > 1 - edgeBand) blendNeighbor(tx, tz + 1, 1 - lz, 's');

    return Math.max(sum / weight, minUpLift);
  }

  public getSurfaceType(x: number, z: number): 'wood' | 'stone' | 'mud' {
    const tx = Math.floor(x / this.tileSize);
    const tz = Math.floor(z / this.tileSize);
    const gid = this.getGroundGidAtTile(tx, tz);
    const meta = this.tileMetaByGid.get(gid);
    if (!meta) return 'mud';
    if (meta.group === 'wood') return 'wood';
    if (meta.group === 'cobble' || meta.group === 'rock' || meta.group === 'rubble') return 'stone';
    return 'mud';
  }

  public isWalkableFoot(x: number, z: number, fromX?: number, fromZ?: number): boolean {
    if (x < 2 || z < 2 || x >= this.widthM - 2 || z >= this.heightM - 2) {
      return false;
    }
    const tx = Math.floor(x / this.tileSize);
    const tz = Math.floor(z / this.tileSize);
    const elev = this.getElevationAtTile(tx, tz);
    if (elev <= 0) return false;

    const gid = this.getGroundGidAtTile(tx, tz);
    const meta = this.tileMetaByGid.get(gid);
    if (meta && !meta.walkable) return false;

    if (fromX !== undefined && fromZ !== undefined) {
      const fElev = this.getTileElevation(fromX, fromZ);
      if (fElev >= 1 && Math.abs(elev - fElev) > 1) {
        return false;
      }
    }

    // Keep hero and strolling NPCs cleanly outside 3D building AABB walls & roofs
    for (let i = 0; i < this.buildingColliders.length; i++) {
      const b = this.buildingColliders[i];
      if (Math.abs(x - b.x) < b.halfW && Math.abs(z - b.z) < b.halfD) {
        return false;
      }
    }

    // Keep hero outside solid non-building prop footprints
    for (let i = 0; i < this.propColliders.length; i++) {
      const c = this.propColliders[i];
      const dx = x - c.x;
      const dz = z - c.z;
      if (dx * dx + dz * dz < c.radius * c.radius) {
        return false;
      }
    }

    return true;
  }

  public isNavigableBoat(x: number, z: number): boolean {
    if (x < 3 || z < 3 || x >= this.widthM - 3 || z >= this.heightM - 3) {
      return false;
    }
    const tx = Math.floor(x / this.tileSize);
    const tz = Math.floor(z / this.tileSize);
    const elev = this.getElevationAtTile(tx, tz);
    return elev === 0;
  }

  public findFirstGameplayObject(type: GameplayObjectType): ParsedGameplayObject | undefined {
    return this.gameplayObjects.find((o) => o.type === type);
  }

  public getGameplayObjectsByType(type: GameplayObjectType): ParsedGameplayObject[] {
    return this.gameplayObjects.filter((o) => o.type === type);
  }

  public getGameplayObjectByName(name: string): ParsedGameplayObject | undefined {
    return this.gameplayObjects.find((o) => o.name === name);
  }

  private buildShoreDistanceField(): Float32Array {
    const w = this.widthTiles;
    const h = this.heightTiles;
    const dist = new Float32Array(w * h);
    const INF = 99;
    for (let i = 0; i < w * h; i++) {
      dist[i] = this.elevationData[i] >= 1 ? 0 : INF;
    }
    // Forward pass (chamfer 1 / 1.414)
    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        const idx = z * w + x;
        let d = dist[idx];
        if (x > 0) d = Math.min(d, dist[idx - 1] + 1);
        if (z > 0) d = Math.min(d, dist[idx - w] + 1);
        if (x > 0 && z > 0) d = Math.min(d, dist[idx - w - 1] + 1.414);
        if (x < w - 1 && z > 0) d = Math.min(d, dist[idx - w + 1] + 1.414);
        dist[idx] = d;
      }
    }
    // Backward pass
    for (let z = h - 1; z >= 0; z--) {
      for (let x = w - 1; x >= 0; x--) {
        const idx = z * w + x;
        let d = dist[idx];
        if (x < w - 1) d = Math.min(d, dist[idx + 1] + 1);
        if (z < h - 1) d = Math.min(d, dist[idx + w] + 1);
        if (x < w - 1 && z < h - 1) d = Math.min(d, dist[idx + w + 1] + 1.414);
        if (x > 0 && z < h - 1) d = Math.min(d, dist[idx + w - 1] + 1.414);
        dist[idx] = d;
      }
    }
    return dist;
  }

  private buildWaterMaskTexture(): THREE.DataTexture {
    const w = this.widthTiles;
    const h = this.heightTiles;
    const n = w * h;
    // Two gentle separable 3-tap passes round sharp 90° tile-corner foam steps while keeping land anchored at 0
    let src = new Float32Array(this.shoreDistanceField);
    let tmp = new Float32Array(n);
    for (let pass = 0; pass < 2; pass++) {
      for (let z = 0; z < h; z++) {
        const row = z * w;
        for (let x = 0; x < w; x++) {
          const i = row + x;
          if (this.elevationData[i] >= 1) {
            tmp[i] = 0;
            continue;
          }
          const l = x > 0 ? src[i - 1] : src[i];
          const r = x < w - 1 ? src[i + 1] : src[i];
          tmp[i] = l * 0.25 + src[i] * 0.5 + r * 0.25;
        }
      }
      for (let z = 0; z < h; z++) {
        const row = z * w;
        for (let x = 0; x < w; x++) {
          const i = row + x;
          if (this.elevationData[i] >= 1) {
            src[i] = 0;
            continue;
          }
          const u = z > 0 ? tmp[i - w] : tmp[i];
          const d = z < h - 1 ? tmp[i + w] : tmp[i];
          src[i] = u * 0.25 + tmp[i] * 0.5 + d * 0.25;
        }
      }
    }

    const data = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      const elevNorm = Math.max(0, Math.min(255, Math.round((this.elevationData[i] / 4) * 255)));
      // Shore distance normalized across 0..2.5 tiles (0..5.0m) so coastal foam hugs granite tightly
      const dNorm = Math.max(0, Math.min(255, Math.round((src[i] / 2.5) * 255)));
      data[i * 4 + 0] = elevNorm;
      data[i * 4 + 1] = dNorm;
      data[i * 4 + 2] = 0;
      data[i * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    tex.flipY = false;
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  private buildGroundDataTexture(): THREE.DataTexture {
    const w = this.widthTiles;
    const h = this.heightTiles;
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      data[i * 4 + 0] = Math.max(0, Math.min(255, this.groundData[i]));
      data[i * 4 + 1] = Math.max(0, Math.min(255, this.decalsData[i]));
      data[i * 4 + 2] = Math.max(0, Math.min(255, this.elevationData[i]));
      data[i * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    tex.flipY = false;
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  public dispose(): void {
    this.waterMaskTexture.dispose();
    this.groundDataTexture.dispose();
  }
}

export async function loadTiledMap(
  zoneId: ZoneId,
  mapPath: string,
  tilesMetaPath: string
): Promise<ParsedMapData> {
  const [tmj, tilesMeta] = await Promise.all([
    assetCache.loadJson<TmjDocument>(mapPath),
    assetCache.loadJson<TilesMetaJson>(tilesMetaPath),
  ]);

  const tileMetaByGid = new Map<number, TileMetaEntry>();
  for (let i = 0; i < tilesMeta.tiles.length; i++) {
    const t = tilesMeta.tiles[i];
    tileMetaByGid.set(t.gid, t);
  }

  const w = tmj.width;
  const h = tmj.height;
  const tileSize = tmj.tilewidth || 4;
  const count = w * h;

  const groundData = new Int32Array(count);
  const elevationData = new Uint8Array(count);
  const decalsData = new Int32Array(count);
  const props: ParsedProp[] = [];
  const lightsFx: ParsedLightFx[] = [];
  const gameplayObjects: ParsedGameplayObject[] = [];

  const elevLayer = tmj.layers.find((l) => l.name === 'elevation' && l.type === 'tilelayer');
  if (elevLayer?.data) {
    for (let i = 0; i < Math.min(count, elevLayer.data.length); i++) {
      elevationData[i] = Math.max(0, Math.min(4, Math.round(elevLayer.data[i] || 0)));
    }
  }

  const groundLayer = tmj.layers.find((l) => l.name === 'ground' && l.type === 'tilelayer');
  if (groundLayer?.data) {
    for (let i = 0; i < Math.min(count, groundLayer.data.length); i++) {
      groundData[i] = groundLayer.data[i] || 1;
    }
  }

  const decalsLayer = tmj.layers.find((l) => l.name === 'decals' && l.type === 'tilelayer');
  if (decalsLayer?.data) {
    for (let i = 0; i < Math.min(count, decalsLayer.data.length); i++) {
      decalsData[i] = decalsLayer.data[i] || 0;
    }
  }

  const propsLayer = tmj.layers.find((l) => l.name === 'props' && l.type === 'objectgroup');
  if (propsLayer?.objects) {
    for (let i = 0; i < propsLayer.objects.length; i++) {
      const o = propsLayer.objects[i];
      if (o.visible === false) continue;
      const p = readProps(o.properties);
      const tx = Math.max(0, Math.min(w - 1, Math.floor(o.x / tileSize)));
      const tz = Math.max(0, Math.min(h - 1, Math.floor(o.y / tileSize)));
      const elev = elevationData[tz * w + tx];
      const propId = String(p.propId ?? o.name ?? 'boulder');
      const isSeaProp = SEA_PROP_IDS.has(propId);
      const y = isSeaProp && elev === 0 ? SEA_LEVEL_Y : getElevationHeightM(elev);
      props.push({
        id: String(o.id ?? `prop_${i}`),
        name: o.name ?? `${propId}_${i}`,
        propId,
        x: o.x,
        z: o.y,
        y,
        scale: typeof p.scale === 'number' ? p.scale : 1,
        flipX: Boolean(p.flipX),
        elevation: elev,
      });
    }
  }

  const lightsLayer = tmj.layers.find((l) => l.name === 'lights_fx' && l.type === 'objectgroup');
  if (lightsLayer?.objects) {
    for (let i = 0; i < lightsLayer.objects.length; i++) {
      const o = lightsLayer.objects[i];
      if (o.visible === false) continue;
      const p = readProps(o.properties);
      const rawKind = (o.type || o.class || 'lantern') as LightFxKind;
      lightsFx.push({
        id: String(o.id ?? `light_${i}`),
        name: o.name ?? `fx_${i}`,
        kind: rawKind,
        x: o.x,
        z: o.y,
        width: o.width ?? 10,
        height: o.height ?? 10,
        color: String(p.color ?? '#f2ad4f'),
        radius: typeof p.radius === 'number' ? p.radius : 12,
        intensity: typeof p.intensity === 'number' ? p.intensity : 1,
        flicker: typeof p.flicker === 'number' ? p.flicker : 0.2,
        pullStrength: typeof p.pullStrength === 'number' ? p.pullStrength : 0.4,
        damage: typeof p.damage === 'number' ? p.damage : 1,
        conceals: typeof p.conceals === 'string' ? p.conceals : undefined,
      });
    }
  }

  const gameplayLayer = tmj.layers.find((l) => l.name === 'gameplay' && l.type === 'objectgroup');
  if (gameplayLayer?.objects) {
    for (let i = 0; i < gameplayLayer.objects.length; i++) {
      const o = gameplayLayer.objects[i];
      if (o.visible === false) continue;
      const rawType = (o.type || o.class || 'vista') as GameplayObjectType;
      gameplayObjects.push({
        id: String(o.id ?? `gp_${i}`),
        name: o.name ?? `obj_${i}`,
        type: rawType,
        x: o.x,
        z: o.y,
        width: o.width ?? 5,
        height: o.height ?? 5,
        properties: readProps(o.properties),
      });
    }
  }

  return new ParsedMapData(
    zoneId,
    w,
    h,
    tileSize,
    groundData,
    elevationData,
    decalsData,
    tileMetaByGid,
    props,
    lightsFx,
    gameplayObjects,
    tilesMeta.columns || 8,
    tilesMeta.rows || 4
  );
}

// ============================================================================
// MERGED TERRAIN + AUTO-EXTRUDED STEPPED BRETON GRANITE CLIFF SKIRTS
// ============================================================================

function pushQuad(
  pos: number[],
  norm: number[],
  uv: number[],
  col: number[],
  idx: number[],
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  n: [number, number, number],
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  cTop: [number, number, number],
  cBot: [number, number, number]
): void {
  const base = pos.length / 3;
  // p0=TL, p1=TR, p2=BR, p3=BL (counter-clockwise when viewed from front/above)
  pos.push(
    p0[0], p0[1], p0[2],
    p1[0], p1[1], p1[2],
    p2[0], p2[1], p2[2],
    p3[0], p3[1], p3[2]
  );
  for (let k = 0; k < 4; k++) {
    norm.push(n[0], n[1], n[2]);
  }
  // flipY = false convention: top edge samples v0, bottom edge samples v1
  uv.push(
    u0, v0,
    u1, v0,
    u1, v1,
    u0, v1
  );
  col.push(
    cTop[0], cTop[1], cTop[2],
    cTop[0], cTop[1], cTop[2],
    cBot[0], cBot[1], cBot[2],
    cBot[0], cBot[1], cBot[2]
  );
  // CCW outward winding
  idx.push(base, base + 3, base + 2, base, base + 2, base + 1);
}

export interface TerrainAtmosphereParams {
  rainWetness?: number;
  timeSec?: number;
  cloudStrength?: number;
  fogColor?: THREE.Color;
  fogDensity?: number;
  fogHeightFalloff?: number;
}

export interface TerrainBuildResult {
  group: THREE.Group;
  setRainWetness: (w: number) => void;
  setAtmosphereUniforms: (params: TerrainAtmosphereParams) => void;
  dispose: () => void;
}

const CRISP_MASONRY_GIDS = new Set([7, 15, 19, 20, 21, 22, 31]);

export function buildMapTerrainGroup(
  map: ParsedMapData,
  tilesAlbedoTex: THREE.Texture,
  tilesNormalTex: THREE.Texture
): TerrainBuildResult {
  const group = new THREE.Group();
  group.name = `terrain_${map.zoneId}`;

  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const tCoord: number[] = [];
  const idx: number[] = [];

  const dPos: number[] = [];
  const dNorm: number[] = [];
  const dUv: number[] = [];
  const dCol: number[] = [];
  const dIdx: number[] = [];

  const cliffFaceMeta = map.tileMetaByGid.get(3); // granite_cliff_face
  const cliffLichenMeta = map.tileMetaByGid.get(13); // cliff_lichen_var
  const cliffStrataMeta = map.tileMetaByGid.get(GID_CLIFF_STRATA); // cliff_strata (29)
  const cliffKelpMeta = map.tileMetaByGid.get(GID_CLIFF_WET_KELP); // cliff_wet_kelp (30)
  const quayMeta = map.tileMetaByGid.get(GID_QUAY_GRANITE); // quay_granite (21)
  const plankMeta = map.tileMetaByGid.get(7); // pier_planks

  const ts = map.tileSize;
  const w = map.widthTiles;
  const h = map.heightTiles;

  const isHardMasonryOrSlopeAt = (qx: number, qz: number): boolean => {
    const e = map.getElevationAtTile(qx, qz);
    if (e === 0) return false;
    const g = map.getGroundGidAtTile(qx, qz);
    return (
      g === 7 || g === 15 || g === GID_TIMBER_DECK ||
      g === GID_QUAY_GRANITE || g === 4 || g === GID_SLIPWAY_COBBLE ||
      g === GID_STONE_STAIRS_NS || g === GID_STONE_STAIRS_EW
    );
  };

  // Watertight beveled cliff bottom offset keyed strictly by quantized world corner (ctx, ctz) and tier elevation
  const computeBevelBottom = (
    topPt: [number, number, number],
    yBot: number,
    elev: number
  ): [number, number, number] => {
    const drop = Math.max(0, topPt[1] - yBot);
    if (drop <= 0.01) return [topPt[0], yBot, topPt[2]];
    const ctx = Math.round(topPt[0] / ts);
    const ctz = Math.round(topPt[2] / ts);

    // Stay vertical/flush whenever a corner meets any pier, quay, cobble rim, or stair tile
    if (
      isHardMasonryOrSlopeAt(ctx - 1, ctz - 1) ||
      isHardMasonryOrSlopeAt(ctx, ctz - 1) ||
      isHardMasonryOrSlopeAt(ctx, ctz) ||
      isHardMasonryOrSlopeAt(ctx - 1, ctz)
    ) {
      return [topPt[0], yBot, topPt[2]];
    }

    let sumX = 0;
    let sumZ = 0;
    if (map.getElevationAtTile(ctx - 1, ctz - 1) >= elev) { sumX += 1; sumZ += 1; }
    if (map.getElevationAtTile(ctx, ctz - 1) >= elev) { sumX -= 1; sumZ += 1; }
    if (map.getElevationAtTile(ctx, ctz) >= elev) { sumX -= 1; sumZ -= 1; }
    if (map.getElevationAtTile(ctx - 1, ctz) >= elev) { sumX += 1; sumZ -= 1; }

    const dirX = Math.max(-1, Math.min(1, sumX));
    const dirZ = Math.max(-1, Math.min(1, sumZ));
    const outward = Math.min(0.75, 0.26 * drop);
    const jx = (deterministicHash(ctx, ctz, 71) - 0.5) * 0.20;
    const jz = (deterministicHash(ctx, ctz, 97) - 0.5) * 0.20;
    return [
      topPt[0] + dirX * outward + jx,
      yBot,
      topPt[2] + dirZ * outward + jz,
    ];
  };

  const computeQuadNormal = (
    pTopL: [number, number, number],
    pTopR: [number, number, number],
    pBotL: [number, number, number],
    fallback: [number, number, number]
  ): [number, number, number] => {
    // e1 = down along skirt (p3 - p0), e2 = right along top (p1 - p0)
    const e1x = pBotL[0] - pTopL[0];
    const e1y = pBotL[1] - pTopL[1];
    const e1z = pBotL[2] - pTopL[2];
    const e2x = pTopR[0] - pTopL[0];
    const e2y = pTopR[1] - pTopL[1];
    const e2z = pTopR[2] - pTopL[2];
    const rx = e1y * e2z - e1z * e2y;
    const ry = e1z * e2x - e1x * e2z;
    const rz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(rx, ry, rz);
    if (len < 1e-5) return fallback;
    return [rx / len, ry / len, rz / len];
  };

  for (let tz = 0; tz < h; tz++) {
    for (let tx = 0; tx < w; tx++) {
      const i = tz * w + tx;
      const elev = map.elevationData[i];
      if (elev === 0) continue; // Water tiles are rendered by the live stormy sea shader!

      const gid = map.groundData[i];
      const meta = map.tileMetaByGid.get(gid) ?? map.tileMetaByGid.get(2);
      if (!meta) continue;

      const x0 = tx * ts;
      const x1 = x0 + ts;
      const z0 = tz * ts;
      const z1 = z0 + ts;
      const [yNW, yNE, ySE, ySW, sloped] = map.getSlopeCornerHeights(tx, tz);

      // Compute exact surface normal for top quad (NW, NE, SE, SW)
      let nx = 0;
      let ny = 1;
      let nz = 0;
      if (sloped) {
        const ax = 0;
        const ay = ySW - yNW;
        const az = ts;
        const bx = ts;
        const by = yNE - yNW;
        const bz = 0;
        const rx = ay * bz - az * by;
        const ry = az * bx - ax * bz;
        const rz = ax * by - ay * bx;
        const len = Math.hypot(rx, ry, rz) || 1;
        nx = rx / len;
        ny = ry / len;
        nz = rz / len;
      }

      // Continuous world-space tonal wash shared across tile corners (zero checkerboard seams!)
      const elevTint = 0.94 + elev * 0.022;
      const cornerShade = (wx: number, wz: number): [number, number, number] => {
        const wave =
          Math.sin(wx * 0.19 + wz * 0.13) * 0.022 +
          Math.cos(wx * 0.09 - wz * 0.17) * 0.018;
        const c = Math.max(0.88, Math.min(1.06, elevTint + wave));
        return [c, c * 0.995, c * 0.985];
      };
      const cNW = cornerShade(x0, z0);
      const cNE = cornerShade(x1, z0);
      const cSE = cornerShade(x1, z1);
      const cSW = cornerShade(x0, z1);

      const uInset = meta.uv[2] * 0.02;
      const vInset = meta.uv[3] * 0.02;
      const u0 = meta.uv[0] + uInset;
      const v0 = meta.uv[1] + vInset;
      const u1 = meta.uv[0] + meta.uv[2] - uInset;
      const v1 = meta.uv[1] + meta.uv[3] - vInset;

      // Top face (normal +Y or ramp normal): p0=NW, p1=NE, p2=SE, p3=SW -> CCW seen from above
      const topBase = pos.length / 3;
      pos.push(
        x0, yNW, z0,
        x1, yNE, z0,
        x1, ySE, z1,
        x0, ySW, z1
      );
      for (let k = 0; k < 4; k++) {
        norm.push(nx, ny, nz);
        tCoord.push(tx, tz);
      }
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      col.push(
        cNW[0], cNW[1], cNW[2],
        cNE[0], cNE[1], cNE[2],
        cSE[0], cSE[1], cSE[2],
        cSW[0], cSW[1], cSW[2]
      );
      idx.push(topBase, topBase + 3, topBase + 2, topBase, topBase + 2, topBase + 1);

      // Optional decals layer overlay (skip crisp masonry / sloped stair tiles)
      const decGid = map.decalsData[i];
      if (decGid > 0 && !sloped && !CRISP_MASONRY_GIDS.has(gid)) {
        const dMeta = map.tileMetaByGid.get(decGid);
        if (dMeta) {
          const duInset = dMeta.uv[2] * 0.02;
          const dvInset = dMeta.uv[3] * 0.02;
          const du0 = dMeta.uv[0] + duInset;
          const dv0 = dMeta.uv[1] + dvInset;
          const du1 = dMeta.uv[0] + dMeta.uv[2] - duInset;
          const dv1 = dMeta.uv[1] + dMeta.uv[3] - dvInset;
          const dy = yNW + 0.025;
          pushQuad(
            dPos, dNorm, dUv, dCol, dIdx,
            [x0, dy, z0],
            [x1, dy, z0],
            [x1, dy, z1],
            [x0, dy, z1],
            [0, 1, 0],
            du0, dv0, du1, dv1,
            [0.94, 0.95, 0.94],
            [0.94, 0.95, 0.94]
          );
        }
      }

      // Auto-extruded stepped cliff/quay/pier skirts wherever a neighbor edge sits lower
      const isPier = gid === 7 || gid === 15 || gid === GID_TIMBER_DECK;
      const isQuay = (gid === GID_QUAY_GRANITE || gid === 4 || gid === GID_SLIPWAY_COBBLE) && elev <= 2;

      const pickUpperCliffMeta = (salt: number): TileMetaEntry => {
        const r = deterministicHash(tx, tz, salt);
        if (cliffStrataMeta && r < 0.44) return cliffStrataMeta;
        if (cliffLichenMeta && r > 0.78) return cliffLichenMeta;
        return cliffFaceMeta ?? cliffStrataMeta ?? meta;
      };

      const pushSkirtBand = (
        sm: TileMetaEntry,
        pTopL: [number, number, number],
        pTopR: [number, number, number],
        pBotL: [number, number, number],
        pBotR: [number, number, number],
        n: [number, number, number],
        topTint: [number, number, number],
        botTint: [number, number, number]
      ) => {
        const suInset = sm.uv[2] * 0.02;
        const svInset = sm.uv[3] * 0.02;
        const su0 = sm.uv[0] + suInset;
        const sv0 = sm.uv[1] + svInset;
        const su1 = sm.uv[0] + sm.uv[2] - suInset;
        const sv1 = sm.uv[1] + sm.uv[3] - svInset;
        pushQuad(
          pos, norm, uv, col, idx,
          pTopL, pTopR, pBotR, pBotL,
          n,
          su0, sv0, su1, sv1,
          topTint, botTint
        );
        for (let k = 0; k < 4; k++) tCoord.push(tx, tz);
      };

      const addSkirt = (
        nTx: number,
        nTz: number,
        pTopL: [number, number, number],
        pTopR: [number, number, number],
        n: [number, number, number],
        shade: number,
        salt: number,
        neighborEdgeY: (ny: [number, number, number, number, boolean]) => [number, number]
      ) => {
        const neighborElev = map.getElevationAtTile(nTx, nTz);
        let nLowMin: number;
        if (neighborElev === 0) {
          nLowMin = -1.8;
        } else {
          const [nL, nR] = neighborEdgeY(map.getSlopeCornerHeights(nTx, nTz));
          nLowMin = Math.min(nL, nR);
        }
        const maxTop = Math.max(pTopL[1], pTopR[1]);
        if (neighborElev >= elev && maxTop <= nLowMin + 0.03) return;
        const yBot = neighborElev === 0 ? -1.8 : nLowMin - 0.1;
        if (maxTop <= yBot + 0.02) return;

        const botL = Math.min(yBot, pTopL[1]);
        const botR = Math.min(yBot, pTopR[1]);

        if (isPier && plankMeta) {
          pushSkirtBand(
            plankMeta,
            pTopL, pTopR,
            [pTopL[0], botL, pTopL[2]], [pTopR[0], botR, pTopR[2]],
            n,
            [0.72 * shade, 0.65 * shade, 0.56 * shade],
            [0.36 * shade, 0.32 * shade, 0.28 * shade]
          );
          return;
        }
        if (isQuay && quayMeta) {
          pushSkirtBand(
            quayMeta,
            pTopL, pTopR,
            [pTopL[0], botL, pTopL[2]], [pTopR[0], botR, pTopR[2]],
            n,
            [0.88 * shade, 0.89 * shade, 0.90 * shade],
            [0.44 * shade, 0.47 * shade, 0.50 * shade]
          );
          return;
        }

        // Exterior rock cliff skirt: bevel outward 15-25° with watertight shared-corner offsets
        const pBotL = computeBevelBottom(pTopL, botL, elev);
        const pBotR = computeBevelBottom(pTopR, botR, elev);
        const tiltN = computeQuadNormal(pTopL, pTopR, pBotL, n);

        if (neighborElev === 0 && cliffKelpMeta) {
          const kelpTop = 0.72;
          if (Math.min(pTopL[1], pTopR[1]) > kelpTop + 0.35) {
            // Two-tier beveled coastal cliff face: wet barnacle/kelp waterline + stratified granite above
            const tL = (pTopL[1] - kelpTop) / Math.max(0.01, pTopL[1] - botL);
            const tR = (pTopR[1] - kelpTop) / Math.max(0.01, pTopR[1] - botR);
            const pMidL: [number, number, number] = [
              pTopL[0] + (pBotL[0] - pTopL[0]) * tL,
              kelpTop,
              pTopL[2] + (pBotL[2] - pTopL[2]) * tL,
            ];
            const pMidR: [number, number, number] = [
              pTopR[0] + (pBotR[0] - pTopR[0]) * tR,
              kelpTop,
              pTopR[2] + (pBotR[2] - pTopR[2]) * tR,
            ];
            const upperMeta = pickUpperCliffMeta(salt);
            pushSkirtBand(
              upperMeta, pTopL, pTopR, pMidL, pMidR, tiltN,
              [0.88 * shade, 0.90 * shade, 0.92 * shade],
              [0.64 * shade, 0.68 * shade, 0.72 * shade]
            );
            pushSkirtBand(
              cliffKelpMeta, pMidL, pMidR, pBotL, pBotR, tiltN,
              [0.74 * shade, 0.80 * shade, 0.76 * shade],
              [0.32 * shade, 0.38 * shade, 0.36 * shade]
            );
          } else {
            pushSkirtBand(
              cliffKelpMeta, pTopL, pTopR, pBotL, pBotR, tiltN,
              [0.78 * shade, 0.82 * shade, 0.79 * shade],
              [0.34 * shade, 0.40 * shade, 0.38 * shade]
            );
          }
          return;
        }

        const upperMeta = pickUpperCliffMeta(salt);
        pushSkirtBand(
          upperMeta, pTopL, pTopR, pBotL, pBotR, tiltN,
          [0.86 * shade, 0.89 * shade, 0.92 * shade],
          [0.45 * shade, 0.49 * shade, 0.55 * shade]
        );
      };

      // South face (+Z, facing the oblique camera most strongly!)
      addSkirt(
        tx, tz + 1,
        [x0, ySW, z1], [x1, ySE, z1], [0, 0, 1], 1.0, 3,
        ([nyNW, nyNE]) => [nyNW, nyNE]
      );
      // East face (+X)
      addSkirt(
        tx + 1, tz,
        [x1, ySE, z1], [x1, yNE, z0], [1, 0, 0], 0.86, 5,
        ([nyNW, , , nySW]) => [nySW, nyNW]
      );
      // West face (-X)
      addSkirt(
        tx - 1, tz,
        [x0, yNW, z0], [x0, ySW, z1], [-1, 0, 0], 0.78, 7,
        ([, nyNE, nySE]) => [nyNE, nySE]
      );
      // North face (-Z)
      addSkirt(
        tx, tz - 1,
        [x1, yNE, z0], [x0, yNW, z0], [0, 0, -1], 0.72, 11,
        ([, , nySE, nySW]) => [nySE, nySW]
      );
    }
  }

  const terrainGeom = new THREE.BufferGeometry();
  terrainGeom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  terrainGeom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  terrainGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  terrainGeom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  terrainGeom.setAttribute('aTileCoord', new THREE.Float32BufferAttribute(tCoord, 2));
  terrainGeom.setIndex(idx);

  const terrainMat = new THREE.MeshStandardMaterial({
    map: tilesAlbedoTex,
    normalMap: tilesNormalTex,
    normalScale: new THREE.Vector2(0.85, 0.85),
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.04,
  });

  const wetnessUniform = { value: 0.0 };
  const timeUniform = { value: 0.0 };
  const cloudStrengthUniform = { value: 0.38 };
  const fogHeightBaseUniform = { value: 0.0 };
  const fogHeightFalloffUniform = { value: 0.22 };
  const fogStrengthUniform = { value: 0.0 };
  const fogColorUniform = {
    value: new THREE.Color(map.zoneId === 'pen_hir' ? '#6c7882' : '#8ea3b0'),
  };
  const biomeTintVec =
    map.zoneId === 'pen_hir'
      ? new THREE.Vector3(1.04, 0.96, 0.88)
      : new THREE.Vector3(0.96, 0.99, 1.03);
  const mapTilesVec = new THREE.Vector2(w, h);
  const tileGridVec = new THREE.Vector2(map.tileAtlasCols, map.tileAtlasRows);

  terrainMat.customProgramCacheKey = () => 'hd2d-terrain-splat-v5';
  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uGroundTex = { value: map.groundDataTexture };
    shader.uniforms.uMapTiles = { value: mapTilesVec };
    shader.uniforms.uTileGrid = { value: tileGridVec };
    shader.uniforms.uTileSize = { value: ts };
    shader.uniforms.uRainWetness = wetnessUniform;
    shader.uniforms.uTime = timeUniform;
    shader.uniforms.uCloudStrength = cloudStrengthUniform;
    shader.uniforms.uFogHeightBase = fogHeightBaseUniform;
    shader.uniforms.uFogHeightFalloff = fogHeightFalloffUniform;
    shader.uniforms.uFogStrength = fogStrengthUniform;
    shader.uniforms.uFogColor = fogColorUniform;
    shader.uniforms.uBiomeTint = { value: biomeTintVec };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec2 aTileCoord;
varying vec3 vTerrainWorldPos;
varying vec3 vTerrainWorldNormal;
varying vec2 vTerrainTileCoord;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 _terrainWp = modelMatrix * vec4(transformed, 1.0);
vTerrainWorldPos = _terrainWp.xyz;
vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
vTerrainTileCoord = aTileCoord;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uGroundTex;
uniform vec2 uMapTiles;
uniform vec2 uTileGrid;
uniform float uTileSize;
uniform float uRainWetness;
uniform float uTime;
uniform float uCloudStrength;
uniform float uFogHeightBase;
uniform float uFogHeightFalloff;
uniform float uFogStrength;
uniform vec3 uFogColor;
uniform vec3 uBiomeTint;
varying vec3 vTerrainWorldPos;
varying vec3 vTerrainWorldNormal;
varying vec2 vTerrainTileCoord;

float _tHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float _tNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(_tHash21(i), _tHash21(i + vec2(1.0, 0.0)), u.x),
    mix(_tHash21(i + vec2(0.0, 1.0)), _tHash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float _tFbm2(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  v += a * _tNoise2(p);
  p = p * 2.03 + vec2(17.1, 31.7);
  a *= 0.5;
  v += a * _tNoise2(p);
  p = p * 2.01 + vec2(5.9, 13.3);
  a *= 0.5;
  v += a * _tNoise2(p);
  return v;
}

bool _isHardMasonryTile(float g) {
  return (
    abs(g - 7.0) < 0.5 ||
    abs(g - 15.0) < 0.5 ||
    abs(g - 19.0) < 0.5 ||
    abs(g - 20.0) < 0.5 ||
    abs(g - 31.0) < 0.5
  );
}

bool _isSoftQuayTile(float g) {
  return abs(g - 21.0) < 0.5 || abs(g - 22.0) < 0.5;
}

bool _isSlopeTile(float g) {
  return abs(g - 19.0) < 0.5 || abs(g - 20.0) < 0.5 || abs(g - 22.0) < 0.5;
}

bool _isHardWetTile(float g) {
  return (
    abs(g - 2.0) < 0.5 || abs(g - 4.0) < 0.5 || abs(g - 7.0) < 0.5 ||
    abs(g - 8.0) < 0.5 || abs(g - 10.0) < 0.5 || abs(g - 12.0) < 0.5 ||
    abs(g - 14.0) < 0.5 || abs(g - 15.0) < 0.5 || abs(g - 16.0) < 0.5 ||
    abs(g - 17.0) < 0.5 || abs(g - 18.0) < 0.5 || abs(g - 19.0) < 0.5 ||
    abs(g - 20.0) < 0.5 || abs(g - 21.0) < 0.5 || abs(g - 22.0) < 0.5 ||
    abs(g - 23.0) < 0.5 || abs(g - 24.0) < 0.5 || abs(g - 31.0) < 0.5 ||
    abs(g - 32.0) < 0.5
  );
}

vec4 _sampleGroundData(vec2 tileCoord) {
  vec2 clamped = clamp(tileCoord, vec2(0.0), uMapTiles - vec2(1.0));
  return texture2D(uGroundTex, (clamped + 0.5) / uMapTiles);
}

vec4 _sampleAtlasTile(sampler2D atlasTex, float gid, vec2 localUv, vec2 ddx, vec2 ddy) {
  float maxIdx = max(0.0, uTileGrid.x * uTileGrid.y - 1.0);
  float idx = clamp(gid - 1.0, 0.0, maxIdx);
  float col = mod(idx, uTileGrid.x);
  float row = floor(idx / uTileGrid.x);
  vec2 cellSize = vec2(1.0) / uTileGrid;
  vec2 inset = cellSize * 0.024;
  vec2 span = cellSize - 2.0 * inset;
  vec2 cellUv = vec2(col, row) * cellSize + inset + clamp(localUv, 0.0, 1.0) * span;
#if __VERSION__ >= 300
  return textureGrad(atlasTex, cellUv, ddx, ddy);
#else
  return texture2D(atlasTex, cellUv);
#endif
}

vec2 _puddleRippleLayer(vec2 xz, float timeVal) {
  vec2 cell = floor(xz);
  vec2 local = fract(xz) - 0.5;
  float h1 = _tHash21(cell);
  float h2 = _tHash21(cell + vec2(37.2, 11.9));
  vec2 jitter = (vec2(h1, h2) - 0.5) * 0.34;
  vec2 dv = local - jitter;
  float d = length(dv);
  float phase = fract(timeVal * 0.55 + h1 * 1.7 + h2 * 0.9);
  float ringPos = phase * 0.44;
  float env = smoothstep(0.0, 0.08, phase) * (1.0 - phase);
  float ring = sin((d - ringPos) * 44.0) * exp(-abs(d - ringPos) * 28.0) * env;
  return (dv / max(d, 0.02)) * ring;
}`
      )
      .replace(
        '#include <map_fragment>',
        `float _terrainWetAmt = 0.0;
vec2 _terrainRippleGrad = vec2(0.0);
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D(map, vMapUv);
  vec2 wp = vTerrainWorldPos.xz / uTileSize;
  vec2 _cellSize = vec2(1.0) / uTileGrid;
  vec2 _cellSpan = _cellSize * (1.0 - 0.048);
  vec2 gradX = dFdx(wp) * _cellSpan;
  vec2 gradY = dFdy(wp) * _cellSpan;
  if (vTerrainWorldNormal.y > 0.5) {
    vec2 baseTile = floor(vTerrainTileCoord + 0.5);
    vec2 localUv = clamp(wp - baseTile, 0.0, 1.0);
    vec4 baseData = _sampleGroundData(baseTile);
    float baseGid = floor(baseData.r * 255.0 + 0.5);
    float baseElev = floor(baseData.b * 255.0 + 0.5);

    if (baseGid >= 1.0 && !_isHardMasonryTile(baseGid)) {
      bool isSoftQuay = _isSoftQuayTile(baseGid);
      float n1 = _tFbm2(vTerrainWorldPos.xz * 0.36) - 0.5;
      float n2 = _tFbm2(vTerrainWorldPos.xz * 0.36 + vec2(19.7, 7.3)) - 0.5;
      float fine = _tNoise2(vTerrainWorldPos.xz * 1.15) - 0.5;
      float warpAmp = isSoftQuay ? 0.24 : 0.42;
      vec2 shifted = wp + vec2(n1, n2) * warpAmp + vec2(fine, -fine) * (isSoftQuay ? 0.05 : 0.08) - 0.5;
      vec2 t0 = floor(shifted);
      vec2 f = smoothstep(0.12, 0.88, fract(shifted));

      vec4 d00 = _sampleGroundData(t0);
      vec4 d10 = _sampleGroundData(t0 + vec2(1.0, 0.0));
      vec4 d01 = _sampleGroundData(t0 + vec2(0.0, 1.0));
      vec4 d11 = _sampleGroundData(t0 + vec2(1.0, 1.0));

      float g00 = floor(d00.r * 255.0 + 0.5);
      float g10 = floor(d10.r * 255.0 + 0.5);
      float g01 = floor(d01.r * 255.0 + 0.5);
      float g11 = floor(d11.r * 255.0 + 0.5);

      float e00 = floor(d00.b * 255.0 + 0.5);
      float e10 = floor(d10.b * 255.0 + 0.5);
      float e01 = floor(d01.b * 255.0 + 0.5);
      float e11 = floor(d11.b * 255.0 + 0.5);

      if (abs(e00 - baseElev) > 0.5 || _isHardMasonryTile(g00) || g00 < 1.0) g00 = baseGid;
      if (abs(e10 - baseElev) > 0.5 || _isHardMasonryTile(g10) || g10 < 1.0) g10 = baseGid;
      if (abs(e01 - baseElev) > 0.5 || _isHardMasonryTile(g01) || g01 < 1.0) g01 = baseGid;
      if (abs(e11 - baseElev) > 0.5 || _isHardMasonryTile(g11) || g11 < 1.0) g11 = baseGid;

      vec4 c00 = _sampleAtlasTile(map, g00, localUv, gradX, gradY);
      vec4 c10 = (abs(g10 - g00) < 0.5) ? c00 : _sampleAtlasTile(map, g10, localUv, gradX, gradY);
      vec4 c01 = (abs(g01 - g00) < 0.5) ? c00 : ((abs(g01 - g10) < 0.5) ? c10 : _sampleAtlasTile(map, g01, localUv, gradX, gradY));
      vec4 c11 = (abs(g11 - g00) < 0.5) ? c00 : ((abs(g11 - g10) < 0.5) ? c10 : ((abs(g11 - g01) < 0.5) ? c01 : _sampleAtlasTile(map, g11, localUv, gradX, gradY)));

      float l00 = dot(c00.rgb, vec3(0.299, 0.587, 0.114));
      float l10 = dot(c10.rgb, vec3(0.299, 0.587, 0.114));
      float l01 = dot(c01.rgb, vec3(0.299, 0.587, 0.114));
      float l11 = dot(c11.rgb, vec3(0.299, 0.587, 0.114));

      // Luminance/crevice-modulated splat weights let dirt & grass creep naturally into dark joints
      float w00 = (1.0 - f.x) * (1.0 - f.y) * (0.72 + l00 * 0.56);
      float w10 = f.x * (1.0 - f.y) * (0.72 + l10 * 0.56);
      float w01 = (1.0 - f.x) * f.y * (0.72 + l01 * 0.56);
      float w11 = f.x * f.y * (0.72 + l11 * 0.56);
      float wSum = max(0.0001, w00 + w10 + w01 + w11);
      vec4 splatted = (c00 * w00 + c10 * w10 + c01 * w01 + c11 * w11) / wSum;

      if (isSoftQuay) {
        vec4 coreQuay = _sampleAtlasTile(map, baseGid, localUv, gradX, gradY);
        float edgeDist = min(min(localUv.x, 1.0 - localUv.x), min(localUv.y, 1.0 - localUv.y));
        float edgeCreep = (1.0 - smoothstep(0.0, 0.34, edgeDist)) * 0.62;
        sampledDiffuseColor = mix(coreQuay, splatted, edgeCreep);
      } else {
        sampledDiffuseColor = splatted;
      }
    } else if (baseGid >= 1.0) {
      sampledDiffuseColor = _sampleAtlasTile(map, baseGid, localUv, gradX, gradY);
    }

    // Subtle macro gouache tonal variation so broad lawns/cobbles feel hand-painted
    float macro = _tFbm2(vTerrainWorldPos.xz * 0.085);
    sampledDiffuseColor.rgb *= mix(vec3(0.93, 0.94, 0.96), vec3(1.06, 1.04, 1.01), macro);

    // Soft step-edge ambient occlusion next to elevation jumps (softened near stairs/slipways)
    if (baseElev >= 1.0) {
      vec4 dW = _sampleGroundData(baseTile + vec2(-1.0, 0.0));
      vec4 dE = _sampleGroundData(baseTile + vec2(1.0, 0.0));
      vec4 dN = _sampleGroundData(baseTile + vec2(0.0, -1.0));
      vec4 dS = _sampleGroundData(baseTile + vec2(0.0, 1.0));
      float eW = floor(dW.b * 255.0 + 0.5);
      float eE = floor(dE.b * 255.0 + 0.5);
      float eN = floor(dN.b * 255.0 + 0.5);
      float eS = floor(dS.b * 255.0 + 0.5);
      float gW = floor(dW.r * 255.0 + 0.5);
      float gE = floor(dE.r * 255.0 + 0.5);
      float gN = floor(dN.r * 255.0 + 0.5);
      float gS = floor(dS.r * 255.0 + 0.5);

      float edgeAo = 1.0;
      if (eW > baseElev && !_isSlopeTile(gW)) edgeAo *= mix(0.68, 1.0, smoothstep(0.0, 0.36, localUv.x));
      else if (eW < baseElev && !_isSlopeTile(gW) && !_isSlopeTile(baseGid)) edgeAo *= mix(0.88, 1.0, smoothstep(0.0, 0.16, localUv.x));

      if (eE > baseElev && !_isSlopeTile(gE)) edgeAo *= mix(0.68, 1.0, smoothstep(0.0, 0.36, 1.0 - localUv.x));
      else if (eE < baseElev && !_isSlopeTile(gE) && !_isSlopeTile(baseGid)) edgeAo *= mix(0.88, 1.0, smoothstep(0.0, 0.16, 1.0 - localUv.x));

      if (eN > baseElev && !_isSlopeTile(gN)) edgeAo *= mix(0.68, 1.0, smoothstep(0.0, 0.36, localUv.y));
      else if (eN < baseElev && !_isSlopeTile(gN) && !_isSlopeTile(baseGid)) edgeAo *= mix(0.88, 1.0, smoothstep(0.0, 0.16, localUv.y));

      if (eS > baseElev && !_isSlopeTile(gS)) edgeAo *= mix(0.68, 1.0, smoothstep(0.0, 0.36, 1.0 - localUv.y));
      else if (eS < baseElev && !_isSlopeTile(gS) && !_isSlopeTile(baseGid)) edgeAo *= mix(0.88, 1.0, smoothstep(0.0, 0.16, 1.0 - localUv.y));

      sampledDiffuseColor.rgb *= edgeAo;
    }

    // Rain-slicked puddle modulation + expanding raindrop ripple rings
    float puddleNoise = _tFbm2(vTerrainWorldPos.xz * 0.34 + vec2(7.1, 2.9));
    float puddleMask = smoothstep(0.32, 0.74, puddleNoise);
    float hardSurface = _isHardWetTile(baseGid) ? 1.0 : 0.45;
    float innateWet = (abs(baseGid - 24.0) < 0.5 || abs(baseGid - 14.0) < 0.5) ? 0.55 * puddleMask : 0.0;
    _terrainWetAmt = clamp(max(innateWet, uRainWetness * (0.45 + 0.55 * puddleMask) * hardSurface), 0.0, 1.0);
    sampledDiffuseColor.rgb *= mix(1.0, 0.78, _terrainWetAmt * 0.75);

    if (uRainWetness > 0.05 && _isHardWetTile(baseGid) && puddleMask > 0.25) {
      float ripStrength = uRainWetness * smoothstep(0.25, 0.70, puddleMask);
      vec2 r1 = _puddleRippleLayer(vTerrainWorldPos.xz * 0.92, uTime);
      vec2 r2 = _puddleRippleLayer(vTerrainWorldPos.xz * 0.68 + vec2(4.3, 9.1), uTime + 0.43);
      _terrainRippleGrad = (r1 + r2 * 0.75) * ripStrength;
      sampledDiffuseColor.rgb += vec3(0.045, 0.052, 0.062) * max(0.0, length(_terrainRippleGrad) - 0.12);
    }
  } else {
    _terrainWetAmt = uRainWetness * 0.35;
    sampledDiffuseColor.rgb *= mix(1.0, 0.80, _terrainWetAmt);
  }

  // Subtle zone biome tint (cooler slate on crozon_rade, rust/dark ochre rock mood on pen_hir)
  sampledDiffuseColor.rgb *= uBiomeTint;

  // Moving cloud shadow gobos drifting gently over land
  vec2 _cloudUv = vTerrainWorldPos.xz * 0.022 + vec2(uTime * 0.028, uTime * 0.015);
  float _cloudVal = _tFbm2(_cloudUv);
  float _cloudShade = mix(1.0, 0.72, smoothstep(0.36, 0.78, _cloudVal) * clamp(uCloudStrength, 0.0, 1.0));
  sampledDiffuseColor.rgb *= _cloudShade;

  diffuseColor *= sampledDiffuseColor;
#endif`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.20, _terrainWetAmt * 0.88);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (dot(_terrainRippleGrad, _terrainRippleGrad) > 1e-5) {
  vec3 _ripView = mat3(viewMatrix) * vec3(_terrainRippleGrad.x * 0.18, 0.0, _terrainRippleGrad.y * 0.18);
  normal = normalize(normal + _ripView);
}`
      )
      .replace(
        '#include <opaque_fragment>',
        `float _hFogAmt = exp(-max(0.0, vTerrainWorldPos.y - uFogHeightBase) * max(0.05, uFogHeightFalloff)) * clamp(uFogStrength, 0.0, 0.42);
outgoingLight = mix(outgoingLight, uFogColor, _hFogAmt);
#include <opaque_fragment>`
      );
  };

  const terrainMesh = new THREE.Mesh(terrainGeom, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.castShadow = true;
  terrainMesh.name = 'hd2d_terrain_merged';
  group.add(terrainMesh);

  let decalGeom: THREE.BufferGeometry | null = null;
  let decalMat: THREE.MeshStandardMaterial | null = null;
  if (dIdx.length > 0) {
    decalGeom = new THREE.BufferGeometry();
    decalGeom.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
    decalGeom.setAttribute('normal', new THREE.Float32BufferAttribute(dNorm, 3));
    decalGeom.setAttribute('uv', new THREE.Float32BufferAttribute(dUv, 2));
    decalGeom.setAttribute('color', new THREE.Float32BufferAttribute(dCol, 3));
    decalGeom.setIndex(dIdx);

    decalMat = new THREE.MeshStandardMaterial({
      map: tilesAlbedoTex,
      normalMap: tilesNormalTex,
      normalScale: new THREE.Vector2(0.55, 0.55),
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const decalMesh = new THREE.Mesh(decalGeom, decalMat);
    decalMesh.receiveShadow = true;
    decalMesh.renderOrder = 2;
    decalMesh.name = 'hd2d_decals_merged';
    group.add(decalMesh);
  }

  const setRainWetness = (wetness: number) => {
    wetnessUniform.value = Math.max(0, Math.min(1, Number.isFinite(wetness) ? wetness : 0));
  };

  return {
    group,
    setRainWetness,
    setAtmosphereUniforms: (params: TerrainAtmosphereParams) => {
      if (params.rainWetness !== undefined) {
        setRainWetness(params.rainWetness);
      }
      if (params.timeSec !== undefined && Number.isFinite(params.timeSec)) {
        timeUniform.value = params.timeSec;
      }
      if (params.cloudStrength !== undefined && Number.isFinite(params.cloudStrength)) {
        cloudStrengthUniform.value = Math.max(0, Math.min(1, params.cloudStrength));
      }
      if (params.fogColor !== undefined) {
        fogColorUniform.value.copy(params.fogColor);
      }
      if (params.fogDensity !== undefined && Number.isFinite(params.fogDensity)) {
        const mapped = params.fogDensity <= 0.05 ? params.fogDensity * 38.0 : params.fogDensity;
        fogStrengthUniform.value = Math.max(0, Math.min(0.42, mapped));
      }
      if (params.fogHeightFalloff !== undefined && Number.isFinite(params.fogHeightFalloff)) {
        fogHeightFalloffUniform.value = Math.max(0.05, Math.min(1.5, params.fogHeightFalloff));
      }
    },
    dispose: () => {
      terrainGeom.dispose();
      terrainMat.dispose();
      decalGeom?.dispose();
      decalMat?.dispose();
    },
  };
}
