import * as THREE from 'three';
import type { ZoneId } from '../../config/worldContract';
import { assetCache } from './assetCache';

// ============================================================================
// PENN-AR-BED V2 — TILED `.tmj` MAP PARSER, COLLISION GRID & CLIFF BUILDER
// Parses 40x40 tiles x 4m = 160x160m maps with 6 layers:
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

const SOLID_PROP_RADII: Readonly<Record<string, number>> = {
  tavern: 2.3,
  cottage: 1.9,
  chapel: 2.1,
  fanal: 1.6,
  menhir: 1.25,
  dolmen: 1.85,
  sea_stack: 2.0,
  boulder: 1.2,
  forge_anvil: 0.9,
  hearth_fire: 0.95,
};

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
  public readonly shoreDistanceField: Float32Array;
  public readonly waterMaskTexture: THREE.DataTexture;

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
    gameplayObjects: ParsedGameplayObject[]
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

    this.propColliders = [];
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      const baseR = SOLID_PROP_RADII[p.propId];
      if (baseR !== undefined && p.elevation >= 1) {
        this.propColliders.push({ x: p.x, z: p.z, radius: baseR * Math.max(0.75, p.scale * 0.9) });
      }
    }

    this.shoreDistanceField = this.buildShoreDistanceField();
    this.waterMaskTexture = this.buildWaterMaskTexture();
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

  /** Smoothed height across walkable `|Δelev| <= 1` edges for gentle token stepping without cliff clipping. */
  public getSampledHeightM(x: number, z: number): number {
    const fx = x / this.tileSize;
    const fz = z / this.tileSize;
    const tx = Math.floor(fx);
    const tz = Math.floor(fz);
    const elev = this.getElevationAtTile(tx, tz);
    const baseH = getElevationHeightM(elev);
    if (elev === 0) return SEA_LEVEL_Y;

    const lx = fx - tx;
    const lz = fz - tz;
    const edgeBand = 0.36;
    let sum = baseH;
    let weight = 1.0;
    let minUpLift = baseH;

    const blendNeighbor = (nElev: number, edgeDist: number) => {
      if (nElev < 1 || Math.abs(nElev - elev) !== 1) return;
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

    if (lx < edgeBand) blendNeighbor(this.getElevationAtTile(tx - 1, tz), lx);
    else if (lx > 1 - edgeBand) blendNeighbor(this.getElevationAtTile(tx + 1, tz), 1 - lx);
    if (lz < edgeBand) blendNeighbor(this.getElevationAtTile(tx, tz - 1), lz);
    else if (lz > 1 - edgeBand) blendNeighbor(this.getElevationAtTile(tx, tz + 1), 1 - lz);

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

    // Keep hero outside solid large building footprints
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
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const elevNorm = Math.max(0, Math.min(255, Math.round((this.elevationData[i] / 4) * 255)));
      // Shore distance normalized across 0..5 tiles (0..20m)
      const dNorm = Math.max(0, Math.min(255, Math.round((this.shoreDistanceField[i] / 4.5) * 255)));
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

  public dispose(): void {
    this.waterMaskTexture.dispose();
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
      const isSeaProp = propId === 'sea_buoy' || propId === 'salvage_chest' || propId === 'sea_stack';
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
    gameplayObjects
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

export interface TerrainBuildResult {
  group: THREE.Group;
  dispose: () => void;
}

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
  const idx: number[] = [];

  const dPos: number[] = [];
  const dNorm: number[] = [];
  const dUv: number[] = [];
  const dCol: number[] = [];
  const dIdx: number[] = [];

  const cliffA = map.tileMetaByGid.get(3); // granite_cliff_face
  const cliffB = map.tileMetaByGid.get(13); // cliff_lichen_var
  const plankGid = map.tileMetaByGid.get(7); // pier_planks

  // Inset tile UVs by half a texel so linear filtering never bleeds neighbor cells
  const uvInset = 0.0018;
  const ts = map.tileSize;
  const w = map.widthTiles;
  const h = map.heightTiles;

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
      const yTop = getElevationHeightM(elev);

      // Continuous world-space tonal wash shared across tile corners (zero checkerboard seams!)
      const elevTint = 0.92 + elev * 0.025;
      const cornerShade = (wx: number, wz: number): [number, number, number] => {
        const w =
          Math.sin(wx * 0.19 + wz * 0.13) * 0.025 +
          Math.cos(wx * 0.09 - wz * 0.17) * 0.02;
        const c = Math.max(0.84, Math.min(1.04, elevTint + w));
        return [c, c * 0.99, c * 0.97];
      };
      const cNW = cornerShade(x0, z0);
      const cNE = cornerShade(x1, z0);
      const cSE = cornerShade(x1, z1);
      const cSW = cornerShade(x0, z1);

      const u0 = meta.uv[0] + uvInset;
      const v0 = meta.uv[1] + uvInset;
      const u1 = meta.uv[0] + meta.uv[2] - uvInset;
      const v1 = meta.uv[1] + meta.uv[3] - uvInset;

      // Top face (normal +Y): p0=NW, p1=NE, p2=SE, p3=SW -> CCW seen from above
      const topBase = pos.length / 3;
      pos.push(
        x0, yTop, z0,
        x1, yTop, z0,
        x1, yTop, z1,
        x0, yTop, z1
      );
      for (let k = 0; k < 4; k++) norm.push(0, 1, 0);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      col.push(
        cNW[0], cNW[1], cNW[2],
        cNE[0], cNE[1], cNE[2],
        cSE[0], cSE[1], cSE[2],
        cSW[0], cSW[1], cSW[2]
      );
      idx.push(topBase, topBase + 3, topBase + 2, topBase, topBase + 2, topBase + 1);

      // Optional decals layer overlay (polygonOffset, subtle gouache variation)
      const decGid = map.decalsData[i];
      if (decGid > 0) {
        const dMeta = map.tileMetaByGid.get(decGid);
        if (dMeta) {
          const du0 = dMeta.uv[0] + uvInset;
          const dv0 = dMeta.uv[1] + uvInset;
          const du1 = dMeta.uv[0] + dMeta.uv[2] - uvInset;
          const dv1 = dMeta.uv[1] + dMeta.uv[3] - uvInset;
          const dy = yTop + 0.025;
          pushQuad(
            dPos, dNorm, dUv, dCol, dIdx,
            [x0, dy, z0],
            [x1, dy, z0],
            [x1, dy, z1],
            [x0, dy, z1],
            [0, 1, 0],
            du0, dv0, du1, dv1,
            [0.92, 0.94, 0.92],
            [0.92, 0.94, 0.92]
          );
        }
      }

      // Auto-extruded stepped cliff skirts wherever a neighbor is lower
      const isPier = gid === 7 || gid === 15;
      const pickSkirtMeta = (salt: number): TileMetaEntry => {
        if (isPier && plankGid) return plankGid;
        return deterministicHash(tx, tz, salt) > 0.55 && cliffB ? cliffB : (cliffA ?? meta);
      };

      const addSkirt = (
        neighborElev: number,
        pTopL: [number, number, number],
        pTopR: [number, number, number],
        n: [number, number, number],
        shade: number,
        salt: number
      ) => {
        if (neighborElev >= elev) return;
        const yBot = neighborElev === 0 ? -1.8 : getElevationHeightM(neighborElev) - 0.1;
        const sm = pickSkirtMeta(salt);
        const su0 = sm.uv[0] + uvInset;
        const sv0 = sm.uv[1] + uvInset;
        const su1 = sm.uv[0] + sm.uv[2] - uvInset;
        const sv1 = sm.uv[1] + sm.uv[3] - uvInset;
        const topTint: [number, number, number] = isPier
          ? [0.68 * shade, 0.62 * shade, 0.54 * shade]
          : [0.84 * shade, 0.87 * shade, 0.90 * shade];
        const botTint: [number, number, number] = isPier
          ? [0.34 * shade, 0.31 * shade, 0.28 * shade]
          : [0.42 * shade, 0.46 * shade, 0.52 * shade];
        pushQuad(
          pos, norm, uv, col, idx,
          pTopL,
          pTopR,
          [pTopR[0], yBot, pTopR[2]],
          [pTopL[0], yBot, pTopL[2]],
          n,
          su0, sv0, su1, sv1,
          topTint, botTint
        );
      };

      // South face (+Z, facing the oblique camera most strongly!)
      addSkirt(map.getElevationAtTile(tx, tz + 1), [x0, yTop, z1], [x1, yTop, z1], [0, 0, 1], 1.0, 3);
      // East face (+X)
      addSkirt(map.getElevationAtTile(tx + 1, tz), [x1, yTop, z1], [x1, yTop, z0], [1, 0, 0], 0.86, 5);
      // West face (-X)
      addSkirt(map.getElevationAtTile(tx - 1, tz), [x0, yTop, z0], [x0, yTop, z1], [-1, 0, 0], 0.78, 7);
      // North face (-Z)
      addSkirt(map.getElevationAtTile(tx, tz - 1), [x1, yTop, z0], [x0, yTop, z0], [0, 0, -1], 0.72, 11);
    }
  }

  const terrainGeom = new THREE.BufferGeometry();
  terrainGeom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  terrainGeom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  terrainGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  terrainGeom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  terrainGeom.setIndex(idx);

  const terrainMat = new THREE.MeshStandardMaterial({
    map: tilesAlbedoTex,
    normalMap: tilesNormalTex,
    normalScale: new THREE.Vector2(0.85, 0.85),
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.04,
  });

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
      opacity: 0.34,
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

  return {
    group,
    dispose: () => {
      terrainGeom.dispose();
      terrainMat.dispose();
      decalGeom?.dispose();
      decalMat?.dispose();
    },
  };
}
