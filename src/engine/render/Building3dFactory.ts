import * as THREE from 'three';
import {
  BUILDING_3D_IDS,
  BUILDING_AABB_HALVES,
  type ParsedMapData,
  type ParsedProp,
} from '../world/tiledLoader';

// ============================================================================
// PENN-AR-BED V2 — LOW-POLY 3D BRETON ARCHITECTURE BUILDER (PASS 2 BD OVERHAUL)
// Builds all 11 Breton architectural silhouettes into ONE merged BufferGeometry
// + ONE EdgesGeometry ink-outline mesh (`#0d1114`, 32° threshold) for minimal
// draw calls, using the 4×4 top-left trimsheet (`flipY = false`).
// ============================================================================

export interface BuildingsTrimMetaJson {
  uvOrigin: 'top-left';
  atlasSize: [number, number];
  grid: [number, number];
  tileSize: number;
  tiles: Record<
    string,
    { col: number; row: number; uv: [number, number, number, number]; emissive: boolean }
  >;
}

export interface BuildingAnchor {
  x: number;
  y: number;
  z: number;
  propId: string;
}

export interface Building3dUniforms {
  heroPos: THREE.Vector3;
  heroOccludeActive: number;
  npcFocusPos: THREE.Vector3;
  npcOccludeActive: number;
  fogColor: THREE.Color;
  fogDensity: number;
  fogHeightBase: number;
  fogHeightFalloff: number;
}

export interface Building3dCollection {
  group: THREE.Group;
  chimneyAnchors: BuildingAnchor[];
  beaconAnchors: BuildingAnchor[];
  doorAnchors: BuildingAnchor[];
  update(params: {
    windowGlow: number;
    heroPos: THREE.Vector3;
    heroOccludeActive: boolean;
    npcFocusPos?: THREE.Vector3 | null;
    fogColor: THREE.Color;
    fogDensity: number;
    fogHeightFalloff: number;
    fogHeightBase?: number;
  }): void;
  dispose(): void;
}

type Vec3 = readonly [number, number, number];
type TileUvRect = readonly [number, number, number, number];

const PLINTH_BURIAL_M = 0.55;
const UV_INSET = 0.004;
const DECAL_OFFSET = 0.032;
const EDGE_THRESHOLD_DEG = 32;

const TILE_FALLBACK: Record<string, TileUvRect> = {
  granite_wall: [0.0, 0.0, 0.25, 0.25],
  timber_plaster_wall: [0.25, 0.0, 0.25, 0.25],
  slate_roof: [0.5, 0.0, 0.25, 0.25],
  mossy_slate_roof: [0.75, 0.0, 0.25, 0.25],
  stone_door: [0.0, 0.25, 0.25, 0.25],
  timber_double_door: [0.25, 0.25, 0.25, 0.25],
  window_shutter_blue: [0.5, 0.25, 0.25, 0.25],
  window_shutter_ochre: [0.75, 0.25, 0.25, 0.25],
  window_tavern_mullion: [0.0, 0.5, 0.25, 0.25],
  church_lancet_window: [0.25, 0.5, 0.25, 0.25],
  wood_planks_wall: [0.5, 0.5, 0.25, 0.25],
  wreck_hull_planks: [0.75, 0.5, 0.25, 0.25],
  granite_plinth: [0.0, 0.75, 0.25, 0.25],
  chimney_masonry: [0.25, 0.75, 0.25, 0.25],
  chapel_stone_arch: [0.5, 0.75, 0.25, 0.25],
  iron_brazier_parapet: [0.75, 0.75, 0.25, 0.25],
};

// Sub-rect crops [u0, v0, uW, vH] inside each tile to frame openings cleanly on walls
const DECAL_CROPS: Record<string, TileUvRect> = {
  stone_door: [0.12, 0.08, 0.76, 0.91],
  timber_double_door: [0.1, 0.12, 0.8, 0.87],
  window_shutter_blue: [0.06, 0.14, 0.88, 0.72],
  window_shutter_ochre: [0.06, 0.14, 0.88, 0.72],
  window_tavern_mullion: [0.06, 0.16, 0.88, 0.68],
  church_lancet_window: [0.18, 0.04, 0.64, 0.9],
  chapel_stone_arch: [0.12, 0.06, 0.76, 0.93],
};

function deterministicHash(x: number, z: number, salt: number): number {
  const ix = Math.round(x * 13.7);
  const iz = Math.round(z * 19.3);
  let n = ix * 374761393 + iz * 668265263 + salt * 1442695041;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function getTileRect(meta: BuildingsTrimMetaJson, name: string): TileUvRect {
  const entry = meta.tiles[name];
  if (entry?.uv) return entry.uv;
  return TILE_FALLBACK[name] ?? [0, 0, 0.25, 0.25];
}

function cropTileRect(
  tile: TileUvRect,
  crop?: TileUvRect,
  inset = UV_INSET
): { uL: number; uR: number; vT: number; vB: number } {
  const [tu, tv, tw, th] = tile;
  if (!crop) {
    return {
      uL: tu + inset,
      uR: tu + tw - inset,
      vT: tv + inset,
      vB: tv + th - inset,
    };
  }
  const [cu, cv, cw, ch] = crop;
  return {
    uL: tu + cu * tw + inset * 0.5,
    uR: tu + (cu + cw) * tw - inset * 0.5,
    vT: tv + cv * th + inset * 0.5,
    vB: tv + (cv + ch) * th - inset * 0.5,
  };
}

function vSub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vCross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function vDot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vLen(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

function vNorm(a: Vec3): Vec3 {
  const l = vLen(a);
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
}

function vLerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function bilerp(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, s: number, t: number): Vec3 {
  // s: 0 (left) -> 1 (right), t: 0 (bottom) -> 1 (top)
  const bot = vLerp(p0, p1, s);
  const top = vLerp(p3, p2, s);
  return vLerp(bot, top, t);
}

interface BuildingTransform {
  x: number;
  y: number;
  z: number;
  cosY: number;
  sinY: number;
  sx: number; // +1 or -1 architectural feature mirror (never scales vertex winding!)
  propId: string;
}

class MergedBuildingBuilder {
  public readonly positions: number[] = [];
  public readonly normals: number[] = [];
  public readonly uvs: number[] = [];
  public readonly shellPositions: number[] = [];
  public readonly chimneyAnchors: BuildingAnchor[] = [];
  public readonly beaconAnchors: BuildingAnchor[] = [];
  public readonly doorAnchors: BuildingAnchor[] = [];
  public triangleCount = 0;

  private readonly trimMeta: BuildingsTrimMetaJson;
  private xf: BuildingTransform = {
    x: 0,
    y: 0,
    z: 0,
    cosY: 1,
    sinY: 0,
    sx: 1,
    propId: '',
  };

  constructor(trimMeta: BuildingsTrimMetaJson) {
    this.trimMeta = trimMeta;
  }

  public beginBuilding(xf: BuildingTransform): void {
    this.xf = xf;
  }

  private toWorld(p: Vec3): Vec3 {
    const lx = p[0];
    const ly = p[1];
    const lz = p[2];
    const { x, y, z, cosY, sinY } = this.xf;
    return [x + lx * cosY + lz * sinY, y + ly, z - lx * sinY + lz * cosY];
  }

  private dirToWorld(d: Vec3): Vec3 {
    const { cosY, sinY } = this.xf;
    return vNorm([d[0] * cosY + d[2] * sinY, d[1], -d[0] * sinY + d[2] * cosY]);
  }

  public addChimneyAnchor(lx: number, ly: number, lz: number): void {
    const w = this.toWorld([lx, ly, lz]);
    this.chimneyAnchors.push({ x: w[0], y: w[1], z: w[2], propId: this.xf.propId });
  }

  public addBeaconAnchor(lx: number, ly: number, lz: number): void {
    const w = this.toWorld([lx, ly, lz]);
    this.beaconAnchors.push({ x: w[0], y: w[1], z: w[2], propId: this.xf.propId });
  }

  public addDoorAnchor(lx: number, ly: number, lz: number): void {
    const w = this.toWorld([lx, ly, lz]);
    this.doorAnchors.push({ x: w[0], y: w[1], z: w[2], propId: this.xf.propId });
  }

  private pushTriRaw(
    wp0: Vec3,
    wp1: Vec3,
    wp2: Vec3,
    uv0: readonly [number, number],
    uv1: readonly [number, number],
    uv2: readonly [number, number],
    wn0: Vec3,
    wn1: Vec3,
    wn2: Vec3,
    includeInShell: boolean
  ): void {
    this.positions.push(
      wp0[0], wp0[1], wp0[2],
      wp1[0], wp1[1], wp1[2],
      wp2[0], wp2[1], wp2[2]
    );
    this.normals.push(
      wn0[0], wn0[1], wn0[2],
      wn1[0], wn1[1], wn1[2],
      wn2[0], wn2[1], wn2[2]
    );
    this.uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
    if (includeInShell) {
      this.shellPositions.push(
        wp0[0], wp0[1], wp0[2],
        wp1[0], wp1[1], wp1[2],
        wp2[0], wp2[1], wp2[2]
      );
    }
    this.triangleCount += 1;
  }

  /**
   * Emits a triangle with guaranteed CCW outward winding relative to `expectedNormal`.
   */
  public addTri(
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    uv0: readonly [number, number],
    uv1: readonly [number, number],
    uv2: readonly [number, number],
    expectedNormal: Vec3,
    includeInShell = true
  ): void {
    const wp0 = this.toWorld(p0);
    const wp1 = this.toWorld(p1);
    const wp2 = this.toWorld(p2);
    const wExp = this.dirToWorld(expectedNormal);
    let n = vNorm(vCross(vSub(wp1, wp0), vSub(wp2, wp0)));
    if (vDot(n, wExp) < 0) {
      n = [-n[0], -n[1], -n[2]];
      this.pushTriRaw(wp0, wp2, wp1, uv0, uv2, uv1, n, n, n, includeInShell);
    } else {
      this.pushTriRaw(wp0, wp1, wp2, uv0, uv1, uv2, n, n, n, includeInShell);
    }
  }

  /**
   * Emits a quad with guaranteed CCW outward winding relative to `expectedNormal`.
   * Corner order facing outside: p0=BL, p1=BR, p2=TR, p3=TL.
   * UV top-left (`flipY=false`): top (p2,p3) -> vT, bottom (p0,p1) -> vB.
   */
  public addQuadUv(
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    p3: Vec3,
    uL: number,
    vT: number,
    uR: number,
    vB: number,
    expectedNormal?: Vec3,
    includeInShell = true,
    smoothNormals?: readonly [Vec3, Vec3, Vec3, Vec3]
  ): void {
    const wp0 = this.toWorld(p0);
    const wp1 = this.toWorld(p1);
    const wp2 = this.toWorld(p2);
    const wp3 = this.toWorld(p3);
    const geoN = vNorm(vCross(vSub(wp1, wp0), vSub(wp2, wp0)));
    const wExp = expectedNormal ? this.dirToWorld(expectedNormal) : geoN;
    const flip = vDot(geoN, wExp) < 0;
    const flatN: Vec3 = flip ? [-geoN[0], -geoN[1], -geoN[2]] : geoN;

    const n0 = smoothNormals ? this.dirToWorld(smoothNormals[0]) : flatN;
    const n1 = smoothNormals ? this.dirToWorld(smoothNormals[1]) : flatN;
    const n2 = smoothNormals ? this.dirToWorld(smoothNormals[2]) : flatN;
    const n3 = smoothNormals ? this.dirToWorld(smoothNormals[3]) : flatN;

    const uv0: [number, number] = [uL, vB];
    const uv1: [number, number] = [uR, vB];
    const uv2: [number, number] = [uR, vT];
    const uv3: [number, number] = [uL, vT];

    if (flip) {
      this.pushTriRaw(wp0, wp2, wp1, uv0, uv2, uv1, n0, n2, n1, includeInShell);
      this.pushTriRaw(wp0, wp3, wp2, uv0, uv3, uv2, n0, n3, n2, includeInShell);
    } else {
      this.pushTriRaw(wp0, wp1, wp2, uv0, uv1, uv2, n0, n1, n2, includeInShell);
      this.pushTriRaw(wp0, wp2, wp3, uv0, uv2, uv3, n0, n2, n3, includeInShell);
    }
  }

  /**
   * Subdivides a quad into non-bleeding tiled bays inside one atlas tile.
   * For partial height/width tails, uses the matching sub-region of the tile
   * so masonry courses stay consistent in scale across every wall.
   */
  public addTiledQuad(
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    p3: Vec3,
    tileName: string,
    bayW = 2.6,
    bayH = 2.5,
    expectedNormal?: Vec3,
    includeInShell = true,
    crop?: TileUvRect
  ): void {
    const widthM = Math.max(0.1, 0.5 * (vLen(vSub(p1, p0)) + vLen(vSub(p2, p3))));
    const heightM = Math.max(0.1, 0.5 * (vLen(vSub(p3, p0)) + vLen(vSub(p2, p1))));
    const cols = Math.max(1, Math.min(4, Math.ceil(widthM / Math.max(0.8, bayW) - 0.22)));
    const rows = Math.max(1, Math.min(3, Math.ceil(heightM / Math.max(0.8, bayH) - 0.22)));

    const rect = cropTileRect(getTileRect(this.trimMeta, tileName), crop, UV_INSET);
    const du = rect.uR - rect.uL;
    const dv = rect.vB - rect.vT;
    const fracU = cols === 1 && widthM < bayW ? Math.max(0.32, widthM / bayW) : 1.0;
    const fracV = rows === 1 && heightM < bayH ? Math.max(0.32, heightM / bayH) : 1.0;
    const uEnd = rect.uL + du * fracU;
    // Anchor partial-height wall/plinth courses to the top/bottom sensibly
    const vStart = rect.vB - dv * fracV;

    for (let r = 0; r < rows; r++) {
      const t0 = r / rows;
      const t1 = (r + 1) / rows;
      for (let c = 0; c < cols; c++) {
        const s0 = c / cols;
        const s1 = (c + 1) / cols;
        const q0 = bilerp(p0, p1, p2, p3, s0, t0);
        const q1 = bilerp(p0, p1, p2, p3, s1, t0);
        const q2 = bilerp(p0, p1, p2, p3, s1, t1);
        const q3 = bilerp(p0, p1, p2, p3, s0, t1);
        this.addQuadUv(q0, q1, q2, q3, rect.uL, vStart, uEnd, rect.vB, expectedNormal, includeInShell);
      }
    }
  }

  /**
   * Adds a tiled triangular gable wall with stone courses aligned to the wall below.
   */
  public addGableTri(
    pL: Vec3,
    pR: Vec3,
    pTop: Vec3,
    tileName: string,
    expectedNormal: Vec3,
    bayW = 2.6,
    bayH = 2.5
  ): void {
    const rect = cropTileRect(getTileRect(this.trimMeta, tileName), undefined, UV_INSET);
    const widthM = Math.max(0.1, vLen(vSub(pR, pL)));
    const mid = vLerp(pL, pR, 0.5);
    const heightM = Math.max(0.1, vLen(vSub(pTop, mid)));
    const fracU = Math.min(1.0, Math.max(0.4, widthM / (bayW * 1.4)));
    const fracV = Math.min(1.0, Math.max(0.35, heightM / bayH));
    const uMid = 0.5 * (rect.uL + rect.uR);
    const uSpan = 0.5 * (rect.uR - rect.uL) * fracU;
    const vTop = rect.vB - (rect.vB - rect.vT) * fracV;
    this.addTri(
      pL,
      pR,
      pTop,
      [uMid - uSpan, rect.vB],
      [uMid + uSpan, rect.vB],
      [uMid, vTop],
      expectedNormal,
      true
    );
  }

  /**
   * Adds a solid axis-aligned box with optional bottom face skip.
   */
  public addBox(
    cx: number,
    y0: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    sideTile: string,
    topTile = sideTile,
    options?: {
      bayW?: number;
      bayH?: number;
      skipBottom?: boolean;
      skipTop?: boolean;
      skipFront?: boolean;
      skipBack?: boolean;
      skipLeft?: boolean;
      skipRight?: boolean;
      frontTile?: string;
      backTile?: string;
      leftTile?: string;
      rightTile?: string;
      bottomTile?: string;
      includeInShell?: boolean;
    }
  ): void {
    const x0 = cx - w * 0.5;
    const x1 = cx + w * 0.5;
    const z0 = cz - d * 0.5;
    const z1 = cz + d * 0.5;
    const y1 = y0 + h;
    const bw = options?.bayW ?? 2.6;
    const bh = options?.bayH ?? 2.5;
    const inShell = options?.includeInShell ?? true;

    if (!options?.skipFront) {
      this.addTiledQuad(
        [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
        options?.frontTile ?? sideTile, bw, bh, [0, 0, 1], inShell
      );
    }
    if (!options?.skipBack) {
      this.addTiledQuad(
        [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0],
        options?.backTile ?? sideTile, bw, bh, [0, 0, -1], inShell
      );
    }
    if (!options?.skipRight) {
      this.addTiledQuad(
        [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1],
        options?.rightTile ?? sideTile, bw, bh, [1, 0, 0], inShell
      );
    }
    if (!options?.skipLeft) {
      this.addTiledQuad(
        [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0],
        options?.leftTile ?? sideTile, bw, bh, [-1, 0, 0], inShell
      );
    }
    if (!options?.skipTop) {
      this.addTiledQuad(
        [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0],
        topTile, bw, bh, [0, 1, 0], inShell
      );
    }
    if (!options?.skipBottom) {
      this.addTiledQuad(
        [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
        options?.bottomTile ?? sideTile, bw, bh, [0, -1, 0], inShell
      );
    }
  }

  /**
   * Adds a pitched gable roof with eaves overhang & closed soffit strips.
   * ridgeAxis='x' means ridge runs along X (front/back slopes face +Z/-Z, gables at ±X).
   * ridgeAxis='z' means ridge runs along Z (slopes face ±X, gables at +Z/-Z).
   */
  public addGableRoof(
    cx: number,
    baseY: number,
    cz: number,
    spanW: number,
    spanD: number,
    ridgeH: number,
    tileName: string,
    ridgeAxis: 'x' | 'z',
    eaveOverhang = 0.28,
    gableOverhang = 0.2
  ): void {
    const hw = spanW * 0.5;
    const hd = spanD * 0.5;
    const rY = baseY + ridgeH;

    if (ridgeAxis === 'x') {
      const x0 = cx - hw - gableOverhang;
      const x1 = cx + hw + gableOverhang;
      const zF = cz + hd + eaveOverhang;
      const zB = cz - hd - eaveOverhang;
      // Compute eave drop matching roof pitch
      const slopeRatio = ridgeH / Math.max(0.2, hd);
      const eaveY = baseY - eaveOverhang * slopeRatio * 0.85;
      const nFront: Vec3 = [0, hd, ridgeH];
      const nBack: Vec3 = [0, hd, -ridgeH];
      // Front slope (+Z)
      this.addTiledQuad(
        [x0, eaveY, zF], [x1, eaveY, zF], [x1, rY, cz], [x0, rY, cz],
        tileName, 2.5, 2.2, nFront, true
      );
      // Back slope (-Z)
      this.addTiledQuad(
        [x1, eaveY, zB], [x0, eaveY, zB], [x0, rY, cz], [x1, rY, cz],
        tileName, 2.5, 2.2, nBack, true
      );
      // Underside soffits so camera never sees hollow roof eaves from below
      this.addQuadUv(
        [x0, eaveY, zB], [x1, eaveY, zB], [x1, eaveY, zF], [x0, eaveY, zF],
        ...(() => {
          const r = cropTileRect(getTileRect(this.trimMeta, 'wood_planks_wall'));
          return [r.uL, r.vT, r.uR, r.vB] as const;
        })(),
        [0, -1, 0],
        false
      );
      // Closed roof end bargeboards/gables
      this.addGableTri([x1, eaveY, zF], [x1, eaveY, zB], [x1, rY, cz], 'wood_planks_wall', [1, 0, 0], 2.4, 2.4);
      this.addGableTri([x0, eaveY, zB], [x0, eaveY, zF], [x0, rY, cz], 'wood_planks_wall', [-1, 0, 0], 2.4, 2.4);
      // Ridge stone/slate coping beam
      this.addBox(cx, rY - 0.06, cz, x1 - x0 + 0.06, 0.16, 0.22, 'granite_plinth', 'granite_plinth', {
        skipBottom: true,
        bayW: 2.5,
        bayH: 1.5,
      });
    } else {
      const z0 = cz - hd - gableOverhang;
      const z1 = cz + hd + gableOverhang;
      const xR = cx + hw + eaveOverhang;
      const xL = cx - hw - eaveOverhang;
      const slopeRatio = ridgeH / Math.max(0.2, hw);
      const eaveY = baseY - eaveOverhang * slopeRatio * 0.85;
      // Right slope (+X)
      this.addTiledQuad(
        [xR, eaveY, z1], [xR, eaveY, z0], [cx, rY, z0], [cx, rY, z1],
        tileName, 2.5, 2.2, [ridgeH, hw, 0], true
      );
      // Left slope (-X)
      this.addTiledQuad(
        [xL, eaveY, z0], [xL, eaveY, z1], [cx, rY, z1], [cx, rY, z0],
        tileName, 2.5, 2.2, [-ridgeH, hw, 0], true
      );
      // Underside soffit
      this.addQuadUv(
        [xL, eaveY, z0], [xR, eaveY, z0], [xR, eaveY, z1], [xL, eaveY, z1],
        ...(() => {
          const r = cropTileRect(getTileRect(this.trimMeta, 'wood_planks_wall'));
          return [r.uL, r.vT, r.uR, r.vB] as const;
        })(),
        [0, -1, 0],
        false
      );
      // Closed gable ends
      this.addGableTri([xL, eaveY, z1], [xR, eaveY, z1], [cx, rY, z1], 'wood_planks_wall', [0, 0, 1], 2.4, 2.4);
      this.addGableTri([xR, eaveY, z0], [xL, eaveY, z0], [cx, rY, z0], 'wood_planks_wall', [0, 0, -1], 2.4, 2.4);
      // Ridge coping beam
      this.addBox(cx, rY - 0.06, cz, 0.22, 0.16, z1 - z0 + 0.06, 'granite_plinth', 'granite_plinth', {
        skipBottom: true,
        bayW: 2.5,
        bayH: 1.5,
      });
    }
  }

  /**
   * Adds a sturdy masonry chimney with flared crown cap and registers a smoke anchor.
   */
  public addChimney(cx: number, y0: number, cz: number, w: number, h: number, d: number): void {
    this.addBox(cx, y0, cz, w, h, d, 'chimney_masonry', 'granite_plinth', {
      skipBottom: true,
      bayW: 1.6,
      bayH: 1.8,
    });
    // Flared cap cornice
    this.addBox(cx, y0 + h, cz, w + 0.12, 0.14, d + 0.12, 'granite_plinth', 'granite_plinth', {
      bayW: 1.6,
      bayH: 1.2,
    });
    // Dark flue opening rim
    this.addBox(cx, y0 + h + 0.14, cz, w * 0.6, 0.11, d * 0.6, 'granite_plinth', 'granite_plinth', {
      skipBottom: true,
      bayW: 1.2,
      bayH: 1.2,
    });
    this.addChimneyAnchor(cx, y0 + h + 0.28, cz);
  }

  /**
   * Adds a proud architectural decal quad (door or glowing mullioned window).
   * Excluded from shell edges to preserve clean architectural BD inkwork.
   */
  public addOpeningDecal(
    face: 'front' | 'back' | 'left' | 'right',
    facePos: number,
    uCenter: number,
    yBottom: number,
    w: number,
    h: number,
    tileName: string,
    crop?: TileUvRect
  ): void {
    const hw = w * 0.5;
    const rect = cropTileRect(getTileRect(this.trimMeta, tileName), crop ?? DECAL_CROPS[tileName], UV_INSET);
    const y0 = yBottom;
    const y1 = yBottom + h;
    if (face === 'front') {
      const z = facePos + DECAL_OFFSET;
      this.addQuadUv([uCenter - hw, y0, z], [uCenter + hw, y0, z], [uCenter + hw, y1, z], [uCenter - hw, y1, z], rect.uL, rect.vT, rect.uR, rect.vB, [0, 0, 1], false);
    } else if (face === 'back') {
      const z = facePos - DECAL_OFFSET;
      this.addQuadUv([uCenter + hw, y0, z], [uCenter - hw, y0, z], [uCenter - hw, y1, z], [uCenter + hw, y1, z], rect.uL, rect.vT, rect.uR, rect.vB, [0, 0, -1], false);
    } else if (face === 'right') {
      const x = facePos + DECAL_OFFSET;
      this.addQuadUv([x, y0, uCenter + hw], [x, y0, uCenter - hw], [x, y1, uCenter - hw], [x, y1, uCenter + hw], rect.uL, rect.vT, rect.uR, rect.vB, [1, 0, 0], false);
    } else {
      const x = facePos - DECAL_OFFSET;
      this.addQuadUv([x, y0, uCenter - hw], [x, y0, uCenter + hw], [x, y1, uCenter + hw], [x, y1, uCenter - hw], rect.uL, rect.vT, rect.uR, rect.vB, [-1, 0, 0], false);
    }
  }

  /**
   * Emits a tapered N-sided masonry frustum with top-left UV tiling.
   */
  public addOctagonFrustum(
    cx: number,
    y0: number,
    cz: number,
    rBot: number,
    rTop: number,
    h: number,
    tileName: string,
    sides = 8,
    smooth = false,
    yTopOffsets?: readonly number[],
    capTop = false,
    capTile = 'granite_plinth',
    bayH = 2.4
  ): void {
    const rect = cropTileRect(getTileRect(this.trimMeta, tileName), undefined, UV_INSET);
    const du = rect.uR - rect.uL;
    const dv = rect.vB - rect.vT;
    const rows = Math.max(1, Math.round(h / bayH));
    const vStart = rows === 1 && h < bayH ? rect.vB - dv * Math.max(0.35, h / bayH) : rect.vT;

    for (let i = 0; i < sides; i++) {
      const a0 = ((i + 0.5) / sides) * Math.PI * 2;
      const a1 = ((i + 1.5) / sides) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);
      const topDy0 = yTopOffsets ? yTopOffsets[i % yTopOffsets.length] : 0;
      const topDy1 = yTopOffsets ? yTopOffsets[(i + 1) % yTopOffsets.length] : 0;
      const avgMid = 0.5 * (a0 + a1);
      const slope = (rBot - rTop) / Math.max(0.2, h);
      const expN: Vec3 = [Math.cos(avgMid), slope, Math.sin(avgMid)];

      const pBL: Vec3 = [cx + c1 * rBot, y0, cz + s1 * rBot];
      const pBR: Vec3 = [cx + c0 * rBot, y0, cz + s0 * rBot];
      const pTR: Vec3 = [cx + c0 * rTop, y0 + h + topDy0, cz + s0 * rTop];
      const pTL: Vec3 = [cx + c1 * rTop, y0 + h + topDy1, cz + s1 * rTop];

      // Each facet wraps half a tile horizontally so stone blocks stay compact
      const uHalf = rect.uL + du * 0.65;
      for (let r = 0; r < rows; r++) {
        const t0 = r / rows;
        const t1 = (r + 1) / rows;
        const q0 = bilerp(pBL, pBR, pTR, pTL, 0, t0);
        const q1 = bilerp(pBL, pBR, pTR, pTL, 1, t0);
        const q2 = bilerp(pBL, pBR, pTR, pTL, 1, t1);
        const q3 = bilerp(pBL, pBR, pTR, pTL, 0, t1);
        const sn = smooth
          ? ([
              [c1, slope, s1],
              [c0, slope, s0],
              [c0, slope, s0],
              [c1, slope, s1],
            ] as const)
          : undefined;
        this.addQuadUv(q0, q1, q2, q3, rect.uL, vStart, uHalf, rect.vB, expN, true, sn);
      }

      if (capTop) {
        const cr = cropTileRect(getTileRect(this.trimMeta, capTile), undefined, UV_INSET);
        const uC = 0.5 * (cr.uL + cr.uR);
        const vC = 0.5 * (cr.vT + cr.vB);
        this.addTri(
          [cx, y0 + h, cz],
          pTL,
          pTR,
          [uC, vC],
          [cr.uL, cr.vB],
          [cr.uR, cr.vB],
          [0, 1, 0],
          true
        );
      }
    }
  }

  public addBuriedPlinth(w: number, d: number, topH: number, cx = 0, cz = 0): void {
    this.addBox(cx, -PLINTH_BURIAL_M, cz, w, PLINTH_BURIAL_M + topH, d, 'granite_plinth', 'granite_plinth', {
      skipBottom: true,
      skipTop: true,
      bayW: 2.5,
      bayH: 1.5,
    });
  }

  public addPlinthTopCap(w: number, d: number, y: number, cx = 0, cz = 0): void {
    const hw = w * 0.5;
    const hd = d * 0.5;
    this.addTiledQuad(
      [cx - hw, y, cz + hd], [cx + hw, y, cz + hd], [cx + hw, y, cz - hd], [cx - hw, y, cz - hd],
      'granite_plinth', 2.4, 2.4, [0, 1, 0], true
    );
  }

  public toGeometries(): { mergedGeom: THREE.BufferGeometry; edgesGeom: THREE.EdgesGeometry } {
    const mergedGeom = new THREE.BufferGeometry();
    mergedGeom.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    mergedGeom.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    mergedGeom.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    mergedGeom.computeBoundingSphere();

    const shellGeom = new THREE.BufferGeometry();
    shellGeom.setAttribute('position', new THREE.Float32BufferAttribute(this.shellPositions, 3));
    const edgesGeom = new THREE.EdgesGeometry(shellGeom, EDGE_THRESHOLD_DEG);
    shellGeom.dispose();

    return { mergedGeom, edgesGeom };
  }
}

// ============================================================================
// INDIVIDUAL BRETON ARCHITECTURAL BUILDERS (11 TYPES)
// Every base wall aligns tightly to `BUILDING_AABB_HALVES` * k so hero/NPC
// collision matches visible stonework with modest realistic eaves overhangs.
// ============================================================================

function buildTavern(b: MergedBuildingBuilder, halfW: number, halfD: number, sx: number): void {
  const W = halfW * 2; // ~6.8m
  const D = halfD * 2; // ~5.0m
  const plinthH = 0.48;
  const gH = 2.65;
  const uH = 2.35;
  const jetty = 0.28;
  const uW = W + jetty * 2;
  const uD = D + jetty * 2;
  const eaveY = plinthH + gH + uH;
  const ridgeH = 2.25;

  b.addBuriedPlinth(W + 0.14, D + 0.14, plinthH);
  // Granite ground floor
  b.addBox(0, plinthH, 0, W, gH, D, 'granite_wall', 'granite_wall', {
    skipBottom: true,
    skipTop: true,
    bayW: 2.4,
    bayH: 2.5,
  });
  // Jettied half-timber upper floor (with bottom soffit around overhang)
  b.addBox(0, plinthH + gH, 0, uW, uH, uD, 'timber_plaster_wall', 'timber_plaster_wall', {
    skipTop: true,
    bottomTile: 'wood_planks_wall',
    bayW: 2.4,
    bayH: 2.4,
  });
  // Upper gable triangles in half-timber
  b.addGableTri([uW * 0.5, eaveY, uD * 0.5], [uW * 0.5, eaveY, -uD * 0.5], [uW * 0.5, eaveY + ridgeH, 0], 'timber_plaster_wall', [1, 0, 0], 2.5, 2.3);
  b.addGableTri([-uW * 0.5, eaveY, -uD * 0.5], [-uW * 0.5, eaveY, uD * 0.5], [-uW * 0.5, eaveY + ridgeH, 0], 'timber_plaster_wall', [-1, 0, 0], 2.5, 2.3);

  // Steep slate roof
  b.addGableRoof(0, eaveY, 0, uW, uD, ridgeH, 'slate_roof', 'x', 0.34, 0.24);

  // Front pitched dormer window facing +Z
  const dormX = -1.25 * sx;
  const dormW = 1.65;
  const dormD = 1.55;
  const dormZ = uD * 0.5 - 0.55;
  b.addBox(dormX, eaveY + 0.08, dormZ, dormW, 1.38, dormD, 'timber_plaster_wall', 'slate_roof', {
    skipBottom: true,
    skipTop: true,
    skipBack: true,
    bayW: 1.8,
    bayH: 1.8,
  });
  b.addGableRoof(dormX, eaveY + 1.46, dormZ + 0.05, dormW, dormD + 0.1, 0.72, 'slate_roof', 'z', 0.14, 0.18);
  b.addOpeningDecal('front', dormZ + dormD * 0.5, dormX, eaveY + 0.35, 1.05, 0.9, 'window_tavern_mullion');

  // Twin masonry chimneys (one large main flue, one smaller gable flue)
  b.addChimney(W * 0.34 * sx, eaveY + 0.45, -0.35, 0.92, ridgeH + 0.9, 0.86);
  b.addChimney(-W * 0.38 * sx, eaveY + 0.35, 0.35, 0.74, ridgeH + 0.45, 0.74);

  // Front porch step
  const doorX = 0.0;
  b.addBox(doorX, -0.18, D * 0.5 + 0.32, 2.2, 0.5, 0.65, 'granite_plinth', 'granite_plinth', {
    skipBottom: true,
    bayW: 2.0,
    bayH: 1.2,
  });

  // Ground floor double tavern door + mullioned windows
  b.addOpeningDecal('front', D * 0.5, doorX, plinthH - 0.02, 1.72, 2.05, 'timber_double_door');
  b.addOpeningDecal('front', D * 0.5, -2.05 * sx, plinthH + 0.58, 1.68, 1.32, 'window_tavern_mullion');
  b.addOpeningDecal('front', D * 0.5, 2.05 * sx, plinthH + 0.58, 1.68, 1.32, 'window_tavern_mullion');
  // Upper timber-plaster floor glowing tavern windows
  b.addOpeningDecal('front', uD * 0.5, -2.1 * sx, plinthH + gH + 0.52, 1.62, 1.24, 'window_tavern_mullion');
  b.addOpeningDecal('front', uD * 0.5, 0.0, plinthH + gH + 0.52, 1.68, 1.24, 'window_tavern_mullion');
  b.addOpeningDecal('front', uD * 0.5, 2.1 * sx, plinthH + gH + 0.52, 1.62, 1.24, 'window_tavern_mullion');
  // Side & rear windows
  b.addOpeningDecal('right', uW * 0.5, 0.1, plinthH + gH + 0.55, 1.35, 1.15, 'window_shutter_ochre');
  b.addOpeningDecal('left', -uW * 0.5, -0.1, plinthH + gH + 0.55, 1.35, 1.15, 'window_shutter_ochre');
  b.addOpeningDecal('back', -D * 0.5, -1.6 * sx, plinthH + 0.65, 1.38, 1.18, 'window_shutter_blue');
  b.addOpeningDecal('back', -uD * 0.5, 1.6 * sx, plinthH + gH + 0.55, 1.48, 1.2, 'window_tavern_mullion');

  // Hanging iron tavern sign stub projecting from front jetty corner
  const signX = 1.65 * sx;
  b.addBox(signX, plinthH + gH - 0.12, D * 0.5 + 0.45, 0.1, 0.1, 0.92, 'granite_plinth', 'granite_plinth');
  b.addBox(signX, plinthH + gH - 0.72, D * 0.5 + 0.72, 0.08, 0.56, 0.68, 'wood_planks_wall', 'granite_plinth', {
    bayW: 1.0,
    bayH: 1.0,
  });

  b.addDoorAnchor(doorX, 0, halfD + 0.8);
}

function buildChapel(b: MergedBuildingBuilder, halfW: number, halfD: number, sx: number): void {
  const W = halfW * 2; // ~6.4m
  const D = halfD * 2; // ~5.2m
  const plinthH = 0.55;
  const wallH = 3.65;
  const eaveY = plinthH + wallH;
  const ridgeH = 2.95;

  b.addBuriedPlinth(W + 0.2, D + 0.2, plinthH);
  // Granite nave walls
  b.addBox(0, plinthH, 0, W, wallH, D, 'granite_wall', 'granite_wall', {
    skipBottom: true,
    skipTop: true,
    bayW: 2.3,
    bayH: 2.4,
  });
  // Gable walls on ±X
  b.addGableTri([W * 0.5, eaveY, D * 0.5], [W * 0.5, eaveY, -D * 0.5], [W * 0.5, eaveY + ridgeH, 0], 'granite_wall', [1, 0, 0], 2.4, 2.4);
  b.addGableTri([-W * 0.5, eaveY, -D * 0.5], [-W * 0.5, eaveY, D * 0.5], [-W * 0.5, eaveY + ridgeH, 0], 'granite_wall', [-1, 0, 0], 2.4, 2.4);

  // Steep mossy Breton slate roof
  b.addGableRoof(0, eaveY, 0, W, D, ridgeH, 'mossy_slate_roof', 'x', 0.28, 0.22);

  // Stepped granite buttresses (front, back, and corners)
  const buttXs = [-W * 0.36, W * 0.36];
  for (const bx of buttXs) {
    // South (+Z)
    b.addBox(bx, -0.35, D * 0.5 + 0.2, 0.58, 2.25, 0.44, 'granite_plinth', 'granite_plinth', { skipBottom: true });
    b.addBox(bx, 1.9, D * 0.5 + 0.13, 0.48, 1.55, 0.3, 'granite_wall', 'granite_plinth', { skipBottom: true });
    // North (-Z)
    b.addBox(bx, -0.35, -D * 0.5 - 0.2, 0.58, 2.25, 0.44, 'granite_plinth', 'granite_plinth', { skipBottom: true });
    b.addBox(bx, 1.9, -D * 0.5 - 0.13, 0.48, 1.55, 0.3, 'granite_wall', 'granite_plinth', { skipBottom: true });
  }

  // Projecting South portal gable housing `chapel_stone_arch`
  const pW = 2.65;
  const pD = 0.72;
  const pH = 3.25;
  b.addBox(0, -0.3, D * 0.5 + pD * 0.5, pW, pH + 0.3, pD, 'granite_wall', 'granite_plinth', {
    skipBottom: true,
    skipTop: true,
    skipBack: true,
    bayW: 2.2,
    bayH: 2.4,
  });
  b.addGableRoof(0, pH, D * 0.5 + pD * 0.5 - 0.05, pW, pD + 0.35, 1.05, 'mossy_slate_roof', 'z', 0.16, 0.16);
  b.addOpeningDecal('front', D * 0.5 + pD, 0, 0.08, 2.15, 2.75, 'chapel_stone_arch');

  // Bell-cote gable (clocher-mur) rising on the West/East ridge end with open bell arch & stone cross
  const bcX = (-W * 0.5 + 0.34) * sx;
  const bcBaseY = eaveY + ridgeH - 0.35;
  // Two piers flanking open bell embrasure
  b.addBox(bcX, bcBaseY, -0.58, 0.52, 1.68, 0.44, 'granite_wall', 'granite_plinth', { skipBottom: true });
  b.addBox(bcX, bcBaseY, 0.58, 0.52, 1.68, 0.44, 'granite_wall', 'granite_plinth', { skipBottom: true });
  // Lintel + triangular bell-cote cap
  b.addBox(bcX, bcBaseY + 1.68, 0, 0.62, 0.36, 1.72, 'granite_plinth', 'granite_plinth', { skipBottom: true });
  b.addBox(bcX, bcBaseY + 2.04, 0, 0.52, 0.42, 0.92, 'granite_wall', 'granite_plinth', { skipBottom: true });
  // Dark bronze bell suspended inside opening
  b.addBox(bcX, bcBaseY + 0.96, 0, 0.36, 0.48, 0.36, 'granite_plinth', 'granite_plinth');
  // Stone cross finial crowning the clocher-mur
  b.addBox(bcX, bcBaseY + 2.46, 0, 0.18, 0.96, 0.18, 'granite_plinth', 'granite_plinth', { skipBottom: true });
  b.addBox(bcX, bcBaseY + 2.94, 0, 0.18, 0.18, 0.68, 'granite_plinth', 'granite_plinth');

  // Glowing Gothic lancet windows along nave and apse
  b.addOpeningDecal('front', D * 0.5, -1.95 * sx, plinthH + 0.65, 1.12, 2.25, 'church_lancet_window');
  b.addOpeningDecal('front', D * 0.5, 1.95 * sx, plinthH + 0.65, 1.12, 2.25, 'church_lancet_window');
  b.addOpeningDecal('back', -D * 0.5, -1.65 * sx, plinthH + 0.65, 1.12, 2.25, 'church_lancet_window');
  b.addOpeningDecal('back', -D * 0.5, 1.65 * sx, plinthH + 0.65, 1.12, 2.25, 'church_lancet_window');
  b.addOpeningDecal('right', W * 0.5, 0, plinthH + 0.85, 1.32, 2.6, 'church_lancet_window');
  b.addOpeningDecal('left', -W * 0.5, 0, plinthH + 0.85, 1.24, 2.4, 'church_lancet_window');

  b.addDoorAnchor(0, 0, halfD + 0.8 + pD * 0.6);
}

function buildLongereSlate(b: MergedBuildingBuilder, halfW: number, halfD: number, sx: number): void {
  const W = halfW * 2; // ~7.2m
  const D = halfD * 2; // ~4.2m
  const plinthH = 0.42;
  const wallH = 2.65;
  const eaveY = plinthH + wallH;
  const ridgeH = 2.15;

  b.addBuriedPlinth(W + 0.12, D + 0.12, plinthH);
  b.addBox(0, plinthH, 0, W, wallH, D, 'granite_wall', 'granite_wall', {
    skipBottom: true,
    skipTop: true,
    bayW: 2.4,
    bayH: 2.5,
  });
  b.addGableTri([W * 0.5, eaveY, D * 0.5], [W * 0.5, eaveY, -D * 0.5], [W * 0.5, eaveY + ridgeH, 0], 'granite_wall', [1, 0, 0], 2.4, 2.4);
  b.addGableTri([-W * 0.5, eaveY, -D * 0.5], [-W * 0.5, eaveY, D * 0.5], [-W * 0.5, eaveY + ridgeH, 0], 'granite_wall', [-1, 0, 0], 2.4, 2.4);

  b.addGableRoof(0, eaveY, 0, W, D, ridgeH, 'slate_roof', 'x', 0.28, 0.22);

  // Classic longère central chimney + gable end chimney (slim Breton stacks)
  b.addChimney(-0.45 * sx, eaveY + 0.65, -0.05, 0.58, ridgeH + 0.48, 0.54);
  b.addChimney(W * 0.43 * sx, eaveY + 0.15, 0.0, 0.62, ridgeH + 0.62, 0.6);

  const doorX = -1.2 * sx;
  b.addOpeningDecal('front', D * 0.5, doorX, plinthH - 0.02, 1.38, 1.98, 'stone_door');
  // 3 blue-shuttered front bays
  b.addOpeningDecal('front', D * 0.5, -2.55 * sx, plinthH + 0.68, 1.18, 1.16, 'window_shutter_blue');
  b.addOpeningDecal('front', D * 0.5, 0.65 * sx, plinthH + 0.68, 1.24, 1.16, 'window_shutter_blue');
  b.addOpeningDecal('front', D * 0.5, 2.45 * sx, plinthH + 0.68, 1.24, 1.16, 'window_shutter_blue');
  // Rear & side windows
  b.addOpeningDecal('back', -D * 0.5, -1.7 * sx, plinthH + 0.68, 1.22, 1.14, 'window_shutter_blue');
  b.addOpeningDecal('back', -D * 0.5, 1.7 * sx, plinthH + 0.68, 1.22, 1.14, 'window_shutter_blue');
  b.addOpeningDecal('left', -W * 0.5, 0, plinthH + 0.68, 1.16, 1.14, 'window_shutter_blue');

  b.addDoorAnchor(doorX, 0, halfD + 0.8);
}

function buildFishermanHouseTall(b: MergedBuildingBuilder, halfW: number, halfD: number, sx: number): void {
  const W = halfW * 2; // ~4.6m
  const D = halfD * 2; // ~4.0m
  const plinthH = 0.45;
  const gH = 2.4;
  const uH = 2.3;
  const eaveY = plinthH + gH + uH;
  const ridgeH = 2.35;

  b.addBuriedPlinth(W + 0.12, D + 0.12, plinthH);
  // Two-story harbor granite townhouse
  b.addBox(0, plinthH, 0, W, gH + uH, D, 'granite_wall', 'granite_wall', {
    skipBottom: true,
    skipTop: true,
    bayW: 2.3,
    bayH: 2.35,
  });
  // Thin granite string-course belt between floors
  b.addBox(0, plinthH + gH - 0.08, 0, W + 0.12, 0.16, D + 0.12, 'granite_plinth', 'granite_plinth', {
    skipBottom: true,
    skipTop: true,
    bayW: 2.4,
    bayH: 1.0,
  });
  b.addGableTri([W * 0.5, eaveY, D * 0.5], [W * 0.5, eaveY, -D * 0.5], [W * 0.5, eaveY + ridgeH, 0], 'granite_wall', [1, 0, 0], 2.3, 2.3);
  b.addGableTri([-W * 0.5, eaveY, -D * 0.5], [-W * 0.5, eaveY, D * 0.5], [-W * 0.5, eaveY + ridgeH, 0], 'granite_wall', [-1, 0, 0], 2.3, 2.3);

  b.addGableRoof(0, eaveY, 0, W, D, ridgeH, 'slate_roof', 'x', 0.28, 0.2);

  // Twin gable chimneys (classic Breton coastal townhouse profile)
  b.addChimney(-W * 0.42, eaveY + 0.2, 0, 0.72, ridgeH + 0.85, 0.72);
  b.addChimney(W * 0.42, eaveY + 0.2, 0, 0.72, ridgeH + 0.85, 0.72);

  // Small projecting attic hoist beam on front (+Z)
  b.addBox(0, eaveY - 0.25, D * 0.5 + 0.34, 0.2, 0.2, 0.7, 'wood_planks_wall', 'wood_planks_wall');

  const doorX = -0.95 * sx;
  b.addOpeningDecal('front', D * 0.5, doorX, plinthH - 0.02, 1.32, 1.98, 'stone_door');
  b.addOpeningDecal('front', D * 0.5, 1.0 * sx, plinthH + 0.62, 1.24, 1.18, 'window_shutter_ochre');
  b.addOpeningDecal('front', D * 0.5, -1.0 * sx, plinthH + gH + 0.52, 1.24, 1.18, 'window_shutter_ochre');
  b.addOpeningDecal('front', D * 0.5, 1.0 * sx, plinthH + gH + 0.52, 1.24, 1.18, 'window_shutter_ochre');
  // Side & rear windows
  b.addOpeningDecal('back', -D * 0.5, 0, plinthH + gH + 0.52, 1.24, 1.18, 'window_shutter_ochre');
  b.addOpeningDecal('right', W * 0.5, 0, plinthH + gH + 0.52, 1.16, 1.14, 'window_shutter_ochre');
  b.addOpeningDecal('left', -W * 0.5, 0, plinthH + 0.62, 1.16, 1.14, 'window_shutter_ochre');

  b.addDoorAnchor(doorX, 0, halfD + 0.8);
}

function buildCottage(b: MergedBuildingBuilder, halfW: number, halfD: number, sx: number): void {
  const W = halfW * 2; // ~5.0m
  const D = halfD * 2; // ~4.0m
  const plinthH = 0.4;
  const wallH = 2.48;
  const eaveY = plinthH + wallH;
  const ridgeH = 2.12;

  b.addBuriedPlinth(W + 0.12, D + 0.12, plinthH);
  b.addBox(0, plinthH, 0, W, wallH, D, 'granite_wall', 'granite_wall', {
    skipBottom: true,
    skipTop: true,
    bayW: 2.4,
    bayH: 2.4,
  });
  b.addGableTri([W * 0.5, eaveY, D * 0.5], [W * 0.5, eaveY, -D * 0.5], [W * 0.5, eaveY + ridgeH, 0], 'granite_wall', [1, 0, 0], 2.3, 2.3);
  b.addGableTri([-W * 0.5, eaveY, -D * 0.5], [-W * 0.5, eaveY, D * 0.5], [-W * 0.5, eaveY + ridgeH, 0], 'granite_wall', [-1, 0, 0], 2.3, 2.3);

  b.addGableRoof(0, eaveY, 0, W, D, ridgeH, 'mossy_slate_roof', 'x', 0.28, 0.22);

  // Sturdy end chimney
  b.addChimney(W * 0.42 * sx, eaveY + 0.15, 0, 0.78, ridgeH + 0.88, 0.78);

  const doorX = -0.95 * sx;
  b.addBox(doorX, -0.15, D * 0.5 + 0.28, 1.48, 0.42, 0.58, 'granite_plinth', 'granite_plinth', {
    skipBottom: true,
    bayW: 1.5,
    bayH: 1.0,
  });
  b.addOpeningDecal('front', D * 0.5, doorX, plinthH - 0.02, 1.32, 1.92, 'stone_door');
  b.addOpeningDecal('front', D * 0.5, 1.08 * sx, plinthH + 0.62, 1.24, 1.18, 'window_shutter_blue');
  b.addOpeningDecal('back', -D * 0.5, 0.3 * sx, plinthH + 0.62, 1.22, 1.15, 'window_shutter_blue');
  b.addOpeningDecal('left', -W * 0.5, 0, plinthH + 0.62, 1.16, 1.14, 'window_shutter_blue');

  b.addDoorAnchor(doorX, 0, halfD + 0.8);
}

function buildCottageGable(b: MergedBuildingBuilder, halfW: number, halfD: number, sx: number): void {
  const W = halfW * 2; // ~4.6m
  const D = halfD * 2; // ~4.6m
  const plinthH = 0.42;
  const wallH = 2.65;
  const eaveY = plinthH + wallH;
  const ridgeH = 2.38;

  b.addBuriedPlinth(W + 0.12, D + 0.12, plinthH);
  b.addBox(0, plinthH, 0, W, wallH, D, 'granite_wall', 'granite_wall', {
    skipBottom: true,
    skipTop: true,
    bayW: 2.3,
    bayH: 2.5,
  });
  // Gable facing south (+Z) and north (-Z)
  b.addGableTri([-W * 0.5, eaveY, D * 0.5], [W * 0.5, eaveY, D * 0.5], [0, eaveY + ridgeH, D * 0.5], 'granite_wall', [0, 0, 1], 2.3, 2.3);
  b.addGableTri([W * 0.5, eaveY, -D * 0.5], [-W * 0.5, eaveY, -D * 0.5], [0, eaveY + ridgeH, -D * 0.5], 'granite_wall', [0, 0, -1], 2.3, 2.3);

  b.addGableRoof(0, eaveY, 0, W, D, ridgeH, 'slate_roof', 'z', 0.28, 0.22);

  // Side masonry chimney rising through roof flank
  b.addChimney(W * 0.42 * sx, eaveY - 0.1, -0.45, 0.78, ridgeH + 0.9, 0.78);

  // Front stone porch step & small timber lean-to hood
  const doorX = -0.68 * sx;
  b.addBox(doorX, -0.18, D * 0.5 + 0.34, 1.62, 0.48, 0.68, 'granite_plinth', 'granite_plinth', {
    skipBottom: true,
  });
  b.addTiledQuad(
    [doorX - 0.85, plinthH + 1.98, D * 0.5 + 0.66],
    [doorX + 0.85, plinthH + 1.98, D * 0.5 + 0.66],
    [doorX + 0.85, plinthH + 2.38, D * 0.5],
    [doorX - 0.85, plinthH + 2.38, D * 0.5],
    'mossy_slate_roof',
    2.0,
    1.5,
    [0, 0.7, 0.7],
    true
  );

  b.addOpeningDecal('front', D * 0.5, doorX, plinthH - 0.02, 1.32, 1.92, 'stone_door');
  b.addOpeningDecal('front', D * 0.5, 1.1 * sx, plinthH + 0.65, 1.22, 1.16, 'window_shutter_ochre');
  // Attic gable glowing window facing south!
  b.addOpeningDecal('front', D * 0.5, 0, eaveY + 0.22, 1.18, 1.12, 'window_shutter_ochre');
  b.addOpeningDecal('right', W * 0.5, 0.6, plinthH + 0.62, 1.18, 1.14, 'window_shutter_ochre');
  b.addOpeningDecal('left', -W * 0.5, 0.2, plinthH + 0.62, 1.18, 1.14, 'window_shutter_ochre');

  b.addDoorAnchor(doorX, 0, halfD + 0.8);
}

function buildBoathouseShed(b: MergedBuildingBuilder, halfW: number, halfD: number, sx: number): void {
  const W = halfW * 2; // ~6.0m
  const D = halfD * 2; // ~4.4m
  const plinthH = 0.58;
  const wallH = 2.45;
  const eaveY = plinthH + wallH;
  const ridgeH = 1.65;

  b.addBuriedPlinth(W + 0.14, D + 0.14, plinthH);
  // Weathered timber-plank boathouse walls
  b.addBox(0, plinthH, 0, W, wallH, D, 'wood_planks_wall', 'wood_planks_wall', {
    skipBottom: true,
    skipTop: true,
    bayW: 2.5,
    bayH: 2.4,
  });
  b.addGableTri([W * 0.5, eaveY, D * 0.5], [W * 0.5, eaveY, -D * 0.5], [W * 0.5, eaveY + ridgeH, 0], 'wood_planks_wall', [1, 0, 0], 2.4, 2.2);
  b.addGableTri([-W * 0.5, eaveY, -D * 0.5], [-W * 0.5, eaveY, D * 0.5], [-W * 0.5, eaveY + ridgeH, 0], 'wood_planks_wall', [-1, 0, 0], 2.4, 2.2);

  // Low weathered mossy slate roof
  b.addGableRoof(0, eaveY, 0, W, D, ridgeH, 'mossy_slate_roof', 'x', 0.3, 0.24);

  // Timber corner post accents
  for (const cx of [-W * 0.49, W * 0.49]) {
    for (const cz of [-D * 0.49, D * 0.49]) {
      b.addBox(cx, plinthH, cz, 0.22, wallH, 0.22, 'granite_plinth', 'granite_plinth', {
        skipBottom: true,
        skipTop: true,
      });
    }
  }

  // Wide double boathouse doors facing south/quay (+Z)
  const doorX = -0.35 * sx;
  b.addOpeningDecal('front', D * 0.5, doorX, plinthH - 0.02, 2.58, 2.15, 'timber_double_door');
  // Small glowing lantern window bay on front & side
  b.addOpeningDecal('front', D * 0.5, 1.95 * sx, plinthH + 0.85, 1.05, 0.96, 'window_shutter_blue');
  b.addOpeningDecal('right', W * 0.5, 0, plinthH + 0.85, 1.08, 0.98, 'window_shutter_blue');
  b.addOpeningDecal('back', -D * 0.5, 0.8 * sx, plinthH + 0.85, 1.08, 0.98, 'window_shutter_blue');

  b.addDoorAnchor(doorX, 0, halfD + 0.8);
}

function buildForgeAwning(b: MergedBuildingBuilder, halfW: number, halfD: number, sx: number): void {
  const W = halfW * 2; // ~4.4m
  const D = halfD * 2; // ~3.6m
  const plinthH = 0.36;

  // Buried stone pad beneath open forge floor
  b.addBuriedPlinth(W + 0.16, D + 0.16, plinthH);
  b.addPlinthTopCap(W + 0.16, D + 0.16, plinthH);

  // Rear masonry windbreak wall (-Z)
  const rearH = 2.68;
  b.addBox(0, plinthH, -D * 0.5 + 0.28, W, rearH, 0.56, 'granite_wall', 'granite_plinth', {
    skipBottom: true,
    bayW: 2.2,
    bayH: 2.3,
  });
  // Half side stone windbreak wall on hearth side
  b.addBox(-W * 0.5 + 0.26, plinthH, -0.35, 0.52, rearH * 0.82, D * 0.65, 'granite_wall', 'granite_plinth', {
    skipBottom: true,
    bayW: 2.2,
    bayH: 2.0,
  });

  // Massive open-front stone hearth block + glowing fire recess
  const hX = -0.9 * sx;
  b.addBox(hX, plinthH, -D * 0.5 + 0.98, 1.95, 1.05, 1.15, 'chimney_masonry', 'granite_plinth', {
    skipBottom: true,
    bayW: 1.8,
    bayH: 1.4,
  });
  // Hood narrowing into tall thick forge chimney
  b.addBox(hX, plinthH + 1.95, -D * 0.5 + 0.86, 1.65, 0.85, 1.08, 'chimney_masonry', 'granite_plinth', {
    skipBottom: true,
    bayW: 1.8,
    bayH: 1.2,
  });
  b.addChimney(hX, plinthH + 2.8, -D * 0.5 + 0.82, 1.08, 1.75, 0.98);
  // Warm amber glowing ember bed inside hearth mouth (mullion-free single pane crop)
  b.addQuadUv(
    [hX - 0.54, plinthH + 1.06, -D * 0.5 + 1.592],
    [hX + 0.54, plinthH + 1.06, -D * 0.5 + 1.592],
    [hX + 0.54, plinthH + 1.7, -D * 0.5 + 1.592],
    [hX - 0.54, plinthH + 1.7, -D * 0.5 + 1.592],
    0.75 + 0.352 * 0.25,
    0.25 + 0.324 * 0.25,
    0.75 + 0.384 * 0.25,
    0.25 + 0.376 * 0.25,
    [0, 0, 1],
    false
  );

  // Sturdy oak corner posts supporting sloped lean-to awning roof
  const postFrontY = plinthH + 2.15;
  b.addBox(-W * 0.5 + 0.22, plinthH, D * 0.5 - 0.22, 0.26, 2.15, 0.26, 'wood_planks_wall', 'granite_plinth', {
    skipBottom: true,
    skipTop: true,
  });
  b.addBox(W * 0.5 - 0.22, plinthH, D * 0.5 - 0.22, 0.26, 2.15, 0.26, 'wood_planks_wall', 'granite_plinth', {
    skipBottom: true,
    skipTop: true,
  });
  // Front beam lintel spanning between posts
  b.addBox(0, postFrontY - 0.14, D * 0.5 - 0.22, W, 0.22, 0.26, 'wood_planks_wall', 'wood_planks_wall');

  // Sloped lean-to timber/slate awning roof (higher at rear -Z, sloping down to front +Z)
  const rBackY = plinthH + rearH + 0.35;
  const rFrontY = postFrontY - 0.08;
  const xL = -W * 0.5 - 0.24;
  const xR = W * 0.5 + 0.24;
  const zB = -D * 0.5 - 0.22;
  const zF = D * 0.5 + 0.3;
  b.addTiledQuad([xL, rFrontY, zF], [xR, rFrontY, zF], [xR, rBackY, zB], [xL, rBackY, zB], 'mossy_slate_roof', 2.2, 2.2, [0, 0.94, 0.34], true);
  // Underside awning ceiling
  b.addTiledQuad([xL, rFrontY - 0.06, zB], [xR, rFrontY - 0.06, zB], [xR, rFrontY - 0.06, zF], [xL, rFrontY - 0.06, zF], 'wood_planks_wall', 2.2, 2.2, [0, -1, 0], false);
  // Right side open gable wedge trim mapped strictly inside `wood_planks_wall`
  b.addGableTri(
    [W * 0.5, rFrontY, D * 0.5 - 0.22],
    [W * 0.5, rFrontY, -D * 0.5 + 0.28],
    [W * 0.5, rBackY, -D * 0.5 + 0.28],
    'wood_planks_wall',
    [1, 0, 0],
    2.4,
    2.2
  );
}

function buildFanal(b: MergedBuildingBuilder, halfW: number, halfD: number): void {
  const baseR = Math.min(halfW, halfD) * 0.98; // ~1.76m
  const plinthH = 0.65;
  const shaftH = 5.65;
  const parapetY = plinthH + shaftH;
  const crownH = 1.45;

  // Buried octagonal granite plinth
  b.addOctagonFrustum(0, -PLINTH_BURIAL_M, 0, baseR * 1.14, baseR * 1.04, PLINTH_BURIAL_M + plinthH, 'granite_plinth', 8, false, undefined, false, 'granite_plinth', 1.6);
  // Battered tapering granite watch-tower shaft
  b.addOctagonFrustum(0, plinthH, 0, baseR * 1.02, baseR * 0.78, shaftH, 'granite_wall', 8, true, undefined, false, 'granite_plinth', 2.1);

  // Corbelled crenellated crown wrapping `iron_brazier_parapet`
  const rParapet = baseR * 0.92;
  b.addOctagonFrustum(0, parapetY - 0.22, 0, baseR * 0.8, rParapet * 1.02, 0.34, 'granite_plinth', 8, false, undefined, true, 'granite_plinth', 1.2);
  b.addOctagonFrustum(0, parapetY + 0.12, 0, rParapet, rParapet, crownH, 'iron_brazier_parapet', 8, false, undefined, true, 'granite_plinth', 1.6);

  // Elevated iron fire brazier pedestal + basket with glowing ember top
  const bBaseY = parapetY + 0.12 + crownH * 0.22;
  b.addBox(0, bBaseY, 0, 1.38, 0.65, 1.38, 'granite_plinth', 'granite_plinth', { skipBottom: true });
  b.addBox(0, bBaseY + 0.65, 0, 1.18, 0.42, 1.18, 'chimney_masonry', 'chimney_masonry', {
    skipBottom: true,
    skipTop: true,
    bayW: 1.2,
    bayH: 1.2,
  });
  b.addQuadUv(
    [-0.59, bBaseY + 1.07, 0.59],
    [0.59, bBaseY + 1.07, 0.59],
    [0.59, bBaseY + 1.07, -0.59],
    [-0.59, bBaseY + 1.07, -0.59],
    0.75 + 0.352 * 0.25,
    0.25 + 0.324 * 0.25,
    0.75 + 0.384 * 0.25,
    0.25 + 0.376 * 0.25,
    [0, 1, 0],
    true
  );

  // Arched base doorway + narrow tower slit lights facing south (+Z)
  b.addOpeningDecal('front', baseR * 0.95, 0, 0.22, 1.16, 1.88, 'stone_door');
  b.addOpeningDecal('front', baseR * 0.81, 0, plinthH + 2.85, 0.76, 1.02, 'window_shutter_ochre');
  b.addOpeningDecal('right', baseR * 0.81, 0, plinthH + 3.65, 0.72, 0.96, 'window_shutter_ochre');

  // Beacon fire anchor centered above the brazier basket
  b.addBeaconAnchor(0, parapetY + crownH + 0.35, 0);
}

function buildRuinedWatchtower(b: MergedBuildingBuilder, halfW: number, halfD: number, sx: number): void {
  const baseR = Math.min(halfW, halfD) * 0.96; // ~1.92m
  const plinthH = 0.6;
  const shaftH = 4.65;
  // Jagged broken battlement heights across 8 facets
  const ruinTopOffsets = [0.65, 1.35, 0.25, -0.35, 0.85, 1.55, 0.42, -0.15];
  if (sx < 0) ruinTopOffsets.reverse();

  // Buried weathered plinth
  b.addOctagonFrustum(0, -PLINTH_BURIAL_M, 0, baseR * 1.12, baseR * 1.02, PLINTH_BURIAL_M + plinthH, 'granite_plinth', 8, false, undefined, false, 'granite_plinth', 1.6);
  // Battered granite shaft with jagged broken crown
  b.addOctagonFrustum(0, plinthH, 0, baseR, baseR * 0.84, shaftH, 'granite_wall', 8, false, ruinTopOffsets, false, 'mossy_slate_roof', 2.1);

  // Mossy recessed top shelf inside broken battlements
  b.addOctagonFrustum(0, plinthH + shaftH - 0.5, 0, baseR * 0.78, baseR * 0.78, 0.14, 'mossy_slate_roof', 8, false, undefined, true, 'mossy_slate_roof', 1.4);

  // Crumbled parapet merlons & broken corbel ledges on surviving arcs
  b.addBox(-baseR * 0.58 * sx, plinthH + shaftH + 0.65, -baseR * 0.35, 0.78, 0.78, 0.68, 'iron_brazier_parapet', 'granite_plinth', {
    skipBottom: true,
    bayW: 1.4,
    bayH: 1.4,
  });
  b.addBox(baseR * 0.54 * sx, plinthH + shaftH + 0.25, baseR * 0.28, 0.7, 0.92, 0.7, 'granite_plinth', 'mossy_slate_roof', {
    skipBottom: true,
    bayW: 1.4,
    bayH: 1.4,
  });
  b.addBox(-baseR * 0.24 * sx, plinthH + shaftH + 0.85, -baseR * 0.62, 0.66, 0.58, 0.62, 'granite_wall', 'mossy_slate_roof', {
    skipBottom: true,
    bayW: 1.2,
    bayH: 1.2,
  });
  b.addBox(baseR * 0.18 * sx, plinthH + shaftH - 0.32, -baseR * 0.68, 0.88, 0.44, 0.56, 'granite_plinth', 'mossy_slate_roof', {
    skipBottom: true,
  });

  // Weathered buttress ruin stubs + fallen granite rubble blocks at base
  b.addBox(-baseR * 0.9 * sx, -0.35, baseR * 0.38, 0.78, 2.35, 0.72, 'granite_plinth', 'mossy_slate_roof', {
    skipBottom: true,
  });
  b.addBox(baseR * 0.94 * sx, -0.35, -baseR * 0.22, 0.64, 1.55, 0.68, 'granite_wall', 'mossy_slate_roof', {
    skipBottom: true,
  });

  // Base arched entrance
  b.addOpeningDecal('front', baseR * 0.92, 0, 0.22, 1.38, 2.08, 'chapel_stone_arch');
}

function buildWreckHullShelter(b: MergedBuildingBuilder, halfW: number, halfD: number, sx: number): void {
  const W = halfW * 2; // ~5.6m (hull length along X)
  const D = halfD * 2; // ~3.6m (hull beam along Z)
  const plinthH = 0.38;
  const hullH = 2.9;

  // Low granite foundation plinth anchoring the beached hull
  b.addBuriedPlinth(W + 0.14, D + 0.12, plinthH);
  b.addPlinthTopCap(W + 0.1, D + 0.08, plinthH);

  // Authentic arched upturned clinker ship hull (3 length bays × 7 curved arch segments)
  const lenSegs = 3;
  const arcSegs = 7;
  const rect = cropTileRect(getTileRect(b['trimMeta'], 'wreck_hull_planks'), undefined, UV_INSET);
  const hw = W * 0.52;
  const hd = D * 0.52;

  const hullPt = (uLen: number, vArc: number): Vec3 => {
    // uLen in [-1, 1], vArc in [0, 1] across arch from -Z to +Z
    const taperZ = 1.0 - 0.32 * uLen * uLen; // pinched bow & stern
    const taperY = 1.0 - 0.16 * uLen * uLen;
    const ang = Math.PI * (1.0 - vArc); // PI (-Z) -> PI/2 (top keel) -> 0 (+Z)
    const x = uLen * hw;
    const z = Math.cos(ang) * hd * taperZ;
    const y = plinthH + Math.pow(Math.sin(ang), 0.92) * hullH * taperY;
    return [x, y, z];
  };

  const hullNorm = (uLen: number, vArc: number): Vec3 => {
    const ang = Math.PI * (1.0 - vArc);
    return vNorm([uLen * 0.22, Math.sin(ang) * 0.92 + 0.14, Math.cos(ang)]);
  };

  for (let i = 0; i < lenSegs; i++) {
    const u0 = -1 + (2 * i) / lenSegs;
    const u1 = -1 + (2 * (i + 1)) / lenSegs;
    for (let j = 0; j < arcSegs; j++) {
      const a0 = j / arcSegs;
      const a1 = (j + 1) / arcSegs;
      const p0 = hullPt(u0, a1);
      const p1 = hullPt(u1, a1);
      const p2 = hullPt(u1, a0);
      const p3 = hullPt(u0, a0);
      const n0 = hullNorm(u0, a1);
      const n1 = hullNorm(u1, a1);
      const n2 = hullNorm(u1, a0);
      const n3 = hullNorm(u0, a0);
      const midN = hullNorm(0.5 * (u0 + u1), 0.5 * (a0 + a1));
      b.addQuadUv(p0, p1, p2, p3, rect.uL, rect.vT, rect.uR, rect.vB, midN, true, [n0, n1, n2, n3]);
    }
  }

  // Closed timber gable bulkheads with planar horizontal `wood_planks_wall` UVs (no pinched fan)
  const cr = cropTileRect(getTileRect(b['trimMeta'], 'wood_planks_wall'), undefined, UV_INSET);
  const duCr = cr.uR - cr.uL;
  const dvCr = cr.vB - cr.vT;
  const endHalfZ = hd * 0.68;
  const endMaxY = hullH * 0.84;
  const planarEndUv = (pt: Vec3): [number, number] => {
    const su = Math.max(0, Math.min(1, 0.5 + pt[2] / (2 * endHalfZ)));
    const sv = Math.max(0, Math.min(1, 1 - (pt[1] - plinthH) / endMaxY));
    return [cr.uL + su * duCr, cr.vT + sv * dvCr];
  };

  for (const endSign of [-1, 1] as const) {
    const uEnd = endSign;
    const centerPt: Vec3 = [uEnd * hw, plinthH, 0];
    const cUv = planarEndUv(centerPt);
    for (let j = 0; j < arcSegs; j++) {
      const pA = hullPt(uEnd, j / arcSegs);
      const pB = hullPt(uEnd, (j + 1) / arcSegs);
      b.addTri(centerPt, pA, pB, cUv, planarEndUv(pA), planarEndUv(pB), [endSign, 0, 0], true);
    }
    // Exposed timber gable framing: horizontal tie-beam + vertical sternpost + small upper cap
    const fx = uEnd * (hw + 0.06);
    b.addBox(fx, plinthH + 0.92, 0, 0.14, 0.18, endHalfZ * 1.72, 'granite_plinth', 'wood_planks_wall', {
      bayW: 2.0,
      bayH: 1.0,
    });
    b.addBox(fx, plinthH, 0, 0.16, hullH * 0.84, 0.18, 'granite_plinth', 'wood_planks_wall', {
      skipBottom: true,
      bayW: 1.0,
      bayH: 2.0,
    });
  }

  // Two protruding weathered rib strakes arching across the hull waist for crisp BD silhouette
  for (const uRib of [-0.34, 0.34] as const) {
    const xRib = uRib * hw;
    const ribTopY = plinthH + hullH * (1.0 - 0.16 * uRib * uRib) + 0.04;
    const ribZ = hd * (1.0 - 0.32 * uRib * uRib) * 0.98;
    b.addBox(xRib, ribTopY - 0.14, 0, 0.18, 0.2, ribZ * 0.72, 'granite_plinth', 'wood_planks_wall');
  }

  // Heavy upturned keel ridge timber running full length of hull crest
  b.addBox(0, plinthH + hullH - 0.12, 0, W * 1.02, 0.28, 0.26, 'granite_plinth', 'wood_planks_wall', {
    bayW: 2.2,
    bayH: 1.0,
  });

  // Recessed timber entrance porch + pitched moss-slate hood on south (+Z) flank
  const doorX = -0.35 * sx;
  b.addBox(doorX, -0.25, D * 0.5 - 0.08, 1.92, 2.0, 0.88, 'wood_planks_wall', 'mossy_slate_roof', {
    skipBottom: true,
    bayW: 1.8,
    bayH: 1.8,
  });
  b.addGableRoof(doorX, 1.75, D * 0.5 - 0.04, 1.92, 0.98, 0.52, 'mossy_slate_roof', 'z', 0.14, 0.16);
  b.addOpeningDecal('front', D * 0.5 + 0.36, doorX, plinthH - 0.02, 1.34, 1.7, 'timber_double_door');
  // Small glowing survivor porthole beside doorway
  b.addOpeningDecal('front', D * 0.44, 1.25 * sx, plinthH + 0.68, 0.86, 0.82, 'window_shutter_ochre');

  // Squat stone survivor chimney flue protruding from rear shoulder
  b.addChimney(1.35 * sx, plinthH + 1.35, -D * 0.25, 0.58, 2.05, 0.58);

  b.addDoorAnchor(doorX, 0, halfD + 0.8);
}

// ============================================================================
// SHARED SHADERS (BAYER 4×4 OCCLUSION + HEIGHT-STRATIFIED SHORE FOG)
// ============================================================================

const BAYER_AND_OCCLUDE_GLSL = /* glsl */ `
float bldgBayer4x4(vec2 p) {
  int x = int(mod(floor(p.x), 4.0));
  int y = int(mod(floor(p.y), 4.0));
  int idx = y * 4 + x;
  float m = 0.0;
  if (idx == 0) m = 0.0; else if (idx == 1) m = 8.0; else if (idx == 2) m = 2.0; else if (idx == 3) m = 10.0;
  else if (idx == 4) m = 12.0; else if (idx == 5) m = 4.0; else if (idx == 6) m = 14.0; else if (idx == 7) m = 6.0;
  else if (idx == 8) m = 3.0; else if (idx == 9) m = 11.0; else if (idx == 10) m = 1.0; else if (idx == 11) m = 9.0;
  else if (idx == 12) m = 15.0; else if (idx == 13) m = 7.0; else if (idx == 14) m = 13.0; else m = 5.0;
  return (m + 0.5) / 16.0;
}

float bldgOccludeFadeForTarget(vec3 targetPos, vec3 fragPos) {
  float occDz = fragPos.z - targetPos.z;
  if (occDz > 0.5 && occDz < 12.5) {
    // Follow the ~37.5° oblique camera sightline (tan(37.5°) ≈ 0.7673)
    float rayY = (targetPos.y + 1.15) + occDz * 0.7673;
    float occDx = abs(fragPos.x - targetPos.x);
    float occDy = abs(fragPos.y - rayY);
    if (occDx < 2.4 && occDy < 2.2) {
      float radial = length(vec2(occDx / 2.4, occDy / 2.2));
      float zFade = smoothstep(0.5, 1.6, occDz) * (1.0 - smoothstep(9.0, 12.5, occDz));
      float mask = (1.0 - smoothstep(0.32, 1.0, radial)) * zFade;
      return mix(1.0, 0.10, mask);
    }
  }
  return 1.0;
}
`;

export function build3dBuildings(
  map: ParsedMapData,
  trimMeta: BuildingsTrimMetaJson,
  albedoTex: THREE.Texture,
  normalTex: THREE.Texture,
  emissiveTex: THREE.Texture
): Building3dCollection {
  if (trimMeta.uvOrigin === 'top-left') {
    if (albedoTex.flipY) {
      albedoTex.flipY = false;
      albedoTex.needsUpdate = true;
    }
    if (normalTex.flipY) {
      normalTex.flipY = false;
      normalTex.needsUpdate = true;
    }
    if (emissiveTex.flipY) {
      emissiveTex.flipY = false;
      emissiveTex.needsUpdate = true;
    }
  }

  const builder = new MergedBuildingBuilder(trimMeta);
  let buildingCount = 0;

  for (let i = 0; i < map.props.length; i++) {
    const p: ParsedProp = map.props[i];
    if (!BUILDING_3D_IDS.has(p.propId)) continue;
    const baseHalves = BUILDING_AABB_HALVES[p.propId];
    if (!baseHalves) continue;

    // Match tiledLoader.ts collider scaling (`k = max(0.85, p.scale * 0.96)`) so visible walls
    // align cleanly with physics AABBs without interpenetrating neighboring houses.
    const k = Math.max(0.85, p.scale * 0.96);
    const halfW = baseHalves[0] * k;
    const halfD = baseHalves[1] * k;

    // Subtle organic yaw only on freestanding rustic silhouettes to keep village streets aligned
    const allowOrganicYaw =
      p.propId === 'cottage' ||
      p.propId === 'cottage_gable' ||
      p.propId === 'wreck_hull_shelter';
    const yaw = allowOrganicYaw ? (deterministicHash(p.x, p.z, 71) - 0.5) * 0.045 : 0;

    builder.beginBuilding({
      x: p.x,
      y: p.y,
      z: p.z,
      cosY: Math.cos(yaw),
      sinY: Math.sin(yaw),
      sx: p.flipX ? -1 : 1,
      propId: p.propId,
    });

    const sx = p.flipX ? -1 : 1;
    switch (p.propId) {
      case 'tavern':
        buildTavern(builder, halfW, halfD, sx);
        break;
      case 'chapel':
        buildChapel(builder, halfW, halfD, sx);
        break;
      case 'longere_slate':
        buildLongereSlate(builder, halfW, halfD, sx);
        break;
      case 'fisherman_house_tall':
        buildFishermanHouseTall(builder, halfW, halfD, sx);
        break;
      case 'cottage':
        buildCottage(builder, halfW, halfD, sx);
        break;
      case 'cottage_gable':
        buildCottageGable(builder, halfW, halfD, sx);
        break;
      case 'boathouse_shed':
        buildBoathouseShed(builder, halfW, halfD, sx);
        break;
      case 'forge_awning':
        buildForgeAwning(builder, halfW, halfD, sx);
        break;
      case 'fanal':
        buildFanal(builder, halfW, halfD);
        break;
      case 'ruined_watchtower':
        buildRuinedWatchtower(builder, halfW, halfD, sx);
        break;
      case 'wreck_hull_shelter':
        buildWreckHullShelter(builder, halfW, halfD, sx);
        break;
      default:
        break;
    }
    buildingCount += 1;
  }

  const group = new THREE.Group();
  group.name = 'buildings_3d_group';
  group.userData = { buildingCount, triangleCount: builder.triangleCount };

  if (buildingCount === 0 || builder.triangleCount === 0) {
    return {
      group,
      chimneyAnchors: [],
      beaconAnchors: [],
      doorAnchors: [],
      update: () => {},
      dispose: () => {},
    };
  }

  const uniforms: {
    uHeroPos: { value: THREE.Vector3 };
    uHeroOccludeActive: { value: number };
    uNpcFocusPos: { value: THREE.Vector3 };
    uNpcOccludeActive: { value: number };
    uFogColor: { value: THREE.Color };
    uFogStrength: { value: number };
    uFogHeightBase: { value: number };
    uFogHeightFalloff: { value: number };
    uLitGlow: { value: number };
  } = {
    uHeroPos: { value: new THREE.Vector3() },
    uHeroOccludeActive: { value: 0 },
    uNpcFocusPos: { value: new THREE.Vector3() },
    uNpcOccludeActive: { value: 0 },
    uFogColor: { value: new THREE.Color('#2a343d') },
    uFogStrength: { value: 0 }, // stays 0 until live atmosphere sample arrives
    uFogHeightBase: { value: 0 },
    uFogHeightFalloff: { value: 0.22 },
    uLitGlow: { value: 0 },
  };

  const material = new THREE.MeshStandardMaterial({
    map: albedoTex,
    normalMap: normalTex,
    normalScale: new THREE.Vector2(0.85, 0.85),
    emissiveMap: emissiveTex,
    emissive: new THREE.Color('#ffae48'),
    emissiveIntensity: 0,
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.FrontSide,
  });

  material.customProgramCacheKey = () => 'hd2d-building3d-v2';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHeroPos = uniforms.uHeroPos;
    shader.uniforms.uHeroOccludeActive = uniforms.uHeroOccludeActive;
    shader.uniforms.uNpcFocusPos = uniforms.uNpcFocusPos;
    shader.uniforms.uNpcOccludeActive = uniforms.uNpcOccludeActive;
    shader.uniforms.uFogColor = uniforms.uFogColor;
    shader.uniforms.uFogStrength = uniforms.uFogStrength;
    shader.uniforms.uFogHeightBase = uniforms.uFogHeightBase;
    shader.uniforms.uFogHeightFalloff = uniforms.uFogHeightFalloff;
    shader.uniforms.uLitGlow = uniforms.uLitGlow;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBldgWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vBldgWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uHeroPos;
uniform float uHeroOccludeActive;
uniform vec3 uNpcFocusPos;
uniform float uNpcOccludeActive;
uniform vec3 uFogColor;
uniform float uFogStrength;
uniform float uFogHeightBase;
uniform float uFogHeightFalloff;
uniform float uLitGlow;
varying vec3 vBldgWorldPos;
${BAYER_AND_OCCLUDE_GLSL}`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
#ifdef USE_EMISSIVEMAP
  vec3 _winMaskSample = texture2D(emissiveMap, vEmissiveMapUv).rgb;
  float _winMask = smoothstep(0.06, 0.35, max(_winMaskSample.r, max(_winMaskSample.g, _winMaskSample.b)));
  if (_winMask > 0.001) {
    // Cool-darken painted amber glass panes into reflective slate-blue windows during daylight
    float _glassLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    vec3 _dayGlass = vec3(0.020, 0.034, 0.050) + vec3(0.048, 0.075, 0.105) * clamp(_glassLuma * 1.4, 0.0, 1.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, _dayGlass, _winMask * (1.0 - clamp(uLitGlow, 0.0, 1.0)));
  }
#endif`
      )
      .replace(
        '#include <alphatest_fragment>',
        `#include <alphatest_fragment>
float _bldgFadeVis = 1.0;
if (uHeroOccludeActive > 0.5) {
  _bldgFadeVis = min(_bldgFadeVis, bldgOccludeFadeForTarget(uHeroPos, vBldgWorldPos));
}
if (uNpcOccludeActive > 0.5) {
  _bldgFadeVis = min(_bldgFadeVis, bldgOccludeFadeForTarget(uNpcFocusPos, vBldgWorldPos));
}
if (_bldgFadeVis < 0.999 && bldgBayer4x4(gl_FragCoord.xy) > _bldgFadeVis) discard;`
      )
      .replace(
        '#include <opaque_fragment>',
        `float _bldgHFog = exp(-max(0.0, vBldgWorldPos.y - uFogHeightBase) * max(0.05, uFogHeightFalloff)) * clamp(uFogStrength, 0.0, 0.42);
outgoingLight = mix(outgoingLight, uFogColor, _bldgHFog);
#include <opaque_fragment>`
      );
  };

  // Matching Bayer occlusion on inked edges so roof ridge outlines never float across hero/NPC
  const edgesMat = new THREE.LineBasicMaterial({
    color: '#0d1114',
    transparent: true,
    opacity: 0.62,
    fog: true,
  });
  edgesMat.customProgramCacheKey = () => 'hd2d-building3d-edges-v1';
  edgesMat.onBeforeCompile = (shader) => {
    shader.uniforms.uHeroPos = uniforms.uHeroPos;
    shader.uniforms.uHeroOccludeActive = uniforms.uHeroOccludeActive;
    shader.uniforms.uNpcFocusPos = uniforms.uNpcFocusPos;
    shader.uniforms.uNpcOccludeActive = uniforms.uNpcOccludeActive;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBldgWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vBldgWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uHeroPos;
uniform float uHeroOccludeActive;
uniform vec3 uNpcFocusPos;
uniform float uNpcOccludeActive;
varying vec3 vBldgWorldPos;
${BAYER_AND_OCCLUDE_GLSL}`
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
float _edgeFadeVis = 1.0;
if (uHeroOccludeActive > 0.5) {
  _edgeFadeVis = min(_edgeFadeVis, bldgOccludeFadeForTarget(uHeroPos, vBldgWorldPos));
}
if (uNpcOccludeActive > 0.5) {
  _edgeFadeVis = min(_edgeFadeVis, bldgOccludeFadeForTarget(uNpcFocusPos, vBldgWorldPos));
}
if (_edgeFadeVis < 0.999 && bldgBayer4x4(gl_FragCoord.xy) > _edgeFadeVis) discard;`
      );
  };

  const { mergedGeom, edgesGeom } = builder.toGeometries();

  const mesh = new THREE.Mesh(mergedGeom, material);
  mesh.name = 'buildings_3d_merged';
  mesh.castShadow = true; // solid architectural shadow (no Bayer discard in depth pass)
  mesh.receiveShadow = true;
  group.add(mesh);

  const edgesMesh = new THREE.LineSegments(edgesGeom, edgesMat);
  edgesMesh.name = 'buildings_3d_edges';
  edgesMesh.renderOrder = 1;
  group.add(edgesMesh);

  return {
    group,
    chimneyAnchors: builder.chimneyAnchors,
    beaconAnchors: builder.beaconAnchors,
    doorAnchors: builder.doorAnchors,
    update: (params) => {
      const litGlow = THREE.MathUtils.smoothstep(params.windowGlow, 0.22, 0.78);
      uniforms.uLitGlow.value = litGlow;
      material.emissiveIntensity = litGlow * 2.5;
      uniforms.uHeroPos.value.copy(params.heroPos);
      uniforms.uHeroOccludeActive.value = params.heroOccludeActive ? 1.0 : 0.0;
      if (params.npcFocusPos) {
        uniforms.uNpcFocusPos.value.copy(params.npcFocusPos);
        uniforms.uNpcOccludeActive.value = 1.0;
      } else {
        uniforms.uNpcOccludeActive.value = 0.0;
      }
      uniforms.uFogColor.value.copy(params.fogColor);
      const mappedFog =
        params.fogDensity <= 0.05 ? params.fogDensity * 38.0 : params.fogDensity;
      uniforms.uFogStrength.value = Math.max(0, Math.min(0.42, mappedFog));
      uniforms.uFogHeightFalloff.value = Math.max(0.05, Math.min(1.5, params.fogHeightFalloff));
      if (params.fogHeightBase !== undefined && Number.isFinite(params.fogHeightBase)) {
        uniforms.uFogHeightBase.value = params.fogHeightBase;
      }
    },
    dispose: () => {
      mergedGeom.dispose();
      edgesGeom.dispose();
      material.dispose();
      edgesMat.dispose();
    },
  };
}
