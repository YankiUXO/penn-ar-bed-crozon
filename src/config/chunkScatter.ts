import {
  BRIDGES,
  CAUSEWAYS,
  CHUNK_SIZE,
  LORE_STELES,
  PIERS,
  WAYSIDE_SITES,
  WORLD_LANDMARKS,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  YEUN_WATER_LEVEL,
  getTerrainHeight,
  isInsideYeunBasin,
} from './crozonWorld';
import { sampleWorldMasks, type WorldMaskSample } from './finistereDem';
import { isInsideV10Core, type DynamicColliderSpec } from './worldColliders';

// ============================================================================
// DETERMINISTIC PER-CHUNK (80x80m) FINISTÈRE SCATTER GENERATOR
// Pure TS/math (zero Three.js runtime deps). Produces 1:1 collider specs for
// every oak/pine trunk, granite/quartz tor, and ruin wall (never flora tufts).
// ============================================================================

export interface TreeScatterInstance {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  tiltX: number;
  tiltZ: number;
}

export interface TorScatterInstance {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rx: number;
  ry: number;
  rz: number;
  tint: number;
}

export interface RuinWallScatterInstance {
  x: number;
  y: number;
  z: number;
  len: number;
  h: number;
  yaw: number;
}

export interface FloraTuftScatterInstance {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  /** 0: heather, 1: gorse, 2: peat sedge/reed */
  kind: 0 | 1 | 2;
}

export interface ChunkScatterData {
  chunkKey: string;
  cx: number;
  cz: number;
  oaks: TreeScatterInstance[];
  pines: TreeScatterInstance[];
  graniteTors: TorScatterInstance[];
  quartzTors: TorScatterInstance[];
  ruinWalls: RuinWallScatterInstance[];
  floraTufts: FloraTuftScatterInstance[];
  colliderSpecs: DynamicColliderSpec[];
}

const MAX_OAKS = 10;
const MAX_PINES = 12;
const MAX_GRANITE_TORS = 10;
const MAX_QUARTZ_TORS = 10;
const MAX_RUIN_WALLS = 2;
const MAX_FLORA_TUFTS = 45;
const MAX_CACHE_ENTRIES = 64;

const LANDMARK_EXCLUSIONS: ReadonlyArray<readonly [number, number, number]> = [
  [WORLD_LANDMARKS.penHirOverlook.x, WORLD_LANDMARKS.penHirOverlook.z, 8.5],
  [WORLD_LANDMARKS.penHirEncounter.x, WORLD_LANDMARKS.penHirEncounter.z, 14.0],
  [WORLD_LANDMARKS.penHirCalvaire.x, WORLD_LANDMARKS.penHirCalvaire.z, 5.5],
  [WORLD_LANDMARKS.yeunIslet.x, WORLD_LANDMARKS.yeunIslet.z, 14.5],
  [WORLD_LANDMARKS.yeunCalvaire.x, WORLD_LANDMARKS.yeunCalvaire.z, 5.5],
  [WORLD_LANDMARKS.braspartsChapel.x, WORLD_LANDMARKS.braspartsChapel.z, 10.5],
  [WORLD_LANDMARKS.braspartsCalvaire.x, WORLD_LANDMARKS.braspartsCalvaire.z, 5.5],
  [WORLD_LANDMARKS.rochRuzSummit.x, WORLD_LANDMARKS.rochRuzSummit.z, 10.5],
  [WORLD_LANDMARKS.rochRuzEncounter.x, WORLD_LANDMARKS.rochRuzEncounter.z, 13.5],
  [WORLD_LANDMARKS.rochRuzCalvaire.x, WORLD_LANDMARKS.rochRuzCalvaire.z, 5.5],
  [WORLD_LANDMARKS.rochTrevezelPeak.x, WORLD_LANDMARKS.rochTrevezelPeak.z, 7.5],
  ...WAYSIDE_SITES.map((ws): readonly [number, number, number] => [ws.x, ws.z, 8.5]),
];

const scatterCache = new Map<string, ChunkScatterData>();
const scratchMask: WorldMaskSample = { biome: 0.5, trail: 0, bog: 0, cliff: 0 };

function hashChunkSeed(cx: number, cz: number): number {
  let h = Math.imul(cx + 1024, 374761393) ^ Math.imul(cz + 1024, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function distToSegSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    const ex = px - ax;
    const ez = pz - az;
    return ex * ex + ez * ez;
  }
  let t = ((px - ax) * dx + (pz - az) * dz) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const ex = px - (ax + t * dx);
  const ez = pz - (az + t * dz);
  return ex * ex + ez * ez;
}

function isNearCauseway(x: number, z: number, pad: number): boolean {
  const padSq = pad * pad;
  for (let i = 0; i < CAUSEWAYS.length; i++) {
    const pts = CAUSEWAYS[i].points;
    for (let j = 0; j < pts.length - 1; j++) {
      if (distToSegSq(x, z, pts[j][0], pts[j][1], pts[j + 1][0], pts[j + 1][1]) <= padSq) {
        return true;
      }
    }
  }
  return false;
}

function isNearPierOrBridge(x: number, z: number, pad: number): boolean {
  for (let i = 0; i < PIERS.length; i++) {
    const p = PIERS[i];
    if (x >= p.minX - pad && x <= p.maxX + pad && z >= p.minZ - pad && z <= p.maxZ + pad) {
      return true;
    }
  }
  for (let i = 0; i < BRIDGES.length; i++) {
    const b = BRIDGES[i];
    if (x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad) {
      return true;
    }
  }
  return false;
}

function isExcludedByLandmarkOrCore(x: number, z: number): boolean {
  if (isInsideV10Core(x, z, 4.0)) return true;
  if (isNearCauseway(x, z, 4.0)) return true;
  if (isNearPierOrBridge(x, z, 8.0)) return true;

  for (let i = 0; i < LANDMARK_EXCLUSIONS.length; i++) {
    const [lx, lz, lr] = LANDMARK_EXCLUSIONS[i];
    const dx = x - lx;
    const dz = z - lz;
    if (dx * dx + dz * dz < lr * lr) return true;
  }

  for (let i = 0; i < LORE_STELES.length; i++) {
    const st = LORE_STELES[i];
    const dx = x - st.x;
    const dz = z - st.z;
    if (dx * dx + dz * dz < 16.0) return true;
  }

  return false;
}

function isTooCloseToSolid(
  x: number,
  z: number,
  minDist: number,
  oaks: ReadonlyArray<TreeScatterInstance>,
  pines: ReadonlyArray<TreeScatterInstance>,
  graniteTors: ReadonlyArray<TorScatterInstance>,
  quartzTors: ReadonlyArray<TorScatterInstance>,
  ruinWalls: ReadonlyArray<RuinWallScatterInstance>
): boolean {
  const minSq = minDist * minDist;
  for (let i = 0; i < oaks.length; i++) {
    const dx = x - oaks[i].x;
    const dz = z - oaks[i].z;
    if (dx * dx + dz * dz < minSq) return true;
  }
  for (let i = 0; i < pines.length; i++) {
    const dx = x - pines[i].x;
    const dz = z - pines[i].z;
    if (dx * dx + dz * dz < minSq) return true;
  }
  for (let i = 0; i < graniteTors.length; i++) {
    const dx = x - graniteTors[i].x;
    const dz = z - graniteTors[i].z;
    if (dx * dx + dz * dz < minSq) return true;
  }
  for (let i = 0; i < quartzTors.length; i++) {
    const dx = x - quartzTors[i].x;
    const dz = z - quartzTors[i].z;
    if (dx * dx + dz * dz < minSq) return true;
  }
  for (let i = 0; i < ruinWalls.length; i++) {
    const dx = x - ruinWalls[i].x;
    const dz = z - ruinWalls[i].z;
    if (dx * dx + dz * dz < (minDist + 2.5) * (minDist + 2.5)) return true;
  }
  return false;
}

export function clearScatterCache(): void {
  scatterCache.clear();
}

/**
 * Generates deterministic scatter instances and 1:1 DynamicColliderSpec entries for an 80x80m chunk.
 * Open ocean chunks produce empty arrays with zero cost downstream.
 */
export function generateChunkScatter(cx: number, cz: number): ChunkScatterData {
  const chunkKey = `${cx}_${cz}`;
  const cached = scatterCache.get(chunkKey);
  if (cached) return cached;

  const minX = WORLD_MIN_X + cx * CHUNK_SIZE;
  const minZ = WORLD_MIN_Z + cz * CHUNK_SIZE;

  const oaks: TreeScatterInstance[] = [];
  const pines: TreeScatterInstance[] = [];
  const graniteTors: TorScatterInstance[] = [];
  const quartzTors: TorScatterInstance[] = [];
  const ruinWalls: RuinWallScatterInstance[] = [];
  const floraTufts: FloraTuftScatterInstance[] = [];
  const colliderSpecs: DynamicColliderSpec[] = [];

  // Quick 5x5 land probe so pure open-ocean chunks exit immediately
  let hasDryLand = false;
  for (let sz = 0; sz <= 4 && !hasDryLand; sz++) {
    for (let sx = 0; sx <= 4; sx++) {
      const px = minX + (sx * 0.25) * CHUNK_SIZE;
      const pz = minZ + (sz * 0.25) * CHUNK_SIZE;
      if (getTerrainHeight(px, pz) >= 0.65) {
        hasDryLand = true;
        break;
      }
    }
  }

  if (hasDryLand) {
    const rng = mulberry32(hashChunkSeed(cx, cz));

    // 1. Ruin wall segments (weathered dry-stone remnants on landes/slopes)
    for (let attempt = 0; attempt < 28 && ruinWalls.length < MAX_RUIN_WALLS; attempt++) {
      const x = minX + 6 + rng() * (CHUNK_SIZE - 12);
      const z = minZ + 6 + rng() * (CHUNK_SIZE - 12);
      if (isExcludedByLandmarkOrCore(x, z)) continue;

      const y = getTerrainHeight(x, z);
      if (y < 4.0 || y > 70.0) continue;
      if (isInsideYeunBasin(x, z) && y < YEUN_WATER_LEVEL + 0.85) continue;

      sampleWorldMasks(x, z, scratchMask);
      if (scratchMask.trail > 0.18 || scratchMask.cliff > 0.35 || scratchMask.bog > 0.22) continue;
      if (scratchMask.biome < 0.2 || scratchMask.biome > 0.85) continue;

      const len = 3.4 + rng() * 2.8;
      const yaw = rng() * Math.PI;
      const halfLen = len * 0.5;
      const ax = x - Math.cos(yaw) * halfLen;
      const az = z - Math.sin(yaw) * halfLen;
      const bx = x + Math.cos(yaw) * halfLen;
      const bz = z + Math.sin(yaw) * halfLen;
      // Ensure neither wall endpoint intrudes onto a trail, core, or causeway
      if (isExcludedByLandmarkOrCore(ax, az) || isExcludedByLandmarkOrCore(bx, bz)) continue;
      sampleWorldMasks(ax, az, scratchMask);
      if (scratchMask.trail > 0.18) continue;
      sampleWorldMasks(bx, bz, scratchMask);
      if (scratchMask.trail > 0.18) continue;
      if (isTooCloseToSolid(x, z, 6.5, oaks, pines, graniteTors, quartzTors, ruinWalls)) continue;

      const h = 0.95 + rng() * 0.6;
      ruinWalls.push({ x, y, z, len, h, yaw });
      colliderSpecs.push({
        kind: 'segment',
        category: 'muret',
        label: `chunk_${chunkKey}_wall_${ruinWalls.length - 1}`,
        ax,
        az,
        bx,
        bz,
        r: 0.42,
        heightAboveGround: h,
        blocksCamera: h > 1.3,
      });
    }

    // 2. Gnarled Breton oaks (sheltered landes & valley margins)
    for (let attempt = 0; attempt < 95 && oaks.length < MAX_OAKS; attempt++) {
      const x = minX + 3 + rng() * (CHUNK_SIZE - 6);
      const z = minZ + 3 + rng() * (CHUNK_SIZE - 6);
      if (isExcludedByLandmarkOrCore(x, z)) continue;

      const y = getTerrainHeight(x, z);
      if (y < 2.0 || y > 54.0) continue;
      if (isInsideYeunBasin(x, z) && y < YEUN_WATER_LEVEL + 0.35) continue;

      sampleWorldMasks(x, z, scratchMask);
      if (scratchMask.trail > 0.18 || scratchMask.cliff > 0.55 || scratchMask.bog > 0.3) continue;
      if (scratchMask.biome < 0.22 || scratchMask.biome > 0.75) continue;
      if (isTooCloseToSolid(x, z, 4.6, oaks, pines, graniteTors, quartzTors, ruinWalls)) continue;

      const scale = 0.92 + rng() * 0.56;
      const yaw = rng() * Math.PI * 2;
      const tiltX = (rng() - 0.5) * 0.12;
      const tiltZ = (rng() - 0.5) * 0.12;
      oaks.push({ x, y, z, scale, yaw, tiltX, tiltZ });
      colliderSpecs.push({
        kind: 'circle',
        category: 'tree',
        label: `chunk_${chunkKey}_oak_${oaks.length - 1}`,
        x,
        z,
        r: 0.52 * scale,
        heightAboveGround: 6.2 * scale,
        blocksCamera: true,
      });
    }

    // 3. Wind-bent coastal & moorland pines
    for (let attempt = 0; attempt < 110 && pines.length < MAX_PINES; attempt++) {
      const x = minX + 3 + rng() * (CHUNK_SIZE - 6);
      const z = minZ + 3 + rng() * (CHUNK_SIZE - 6);
      if (isExcludedByLandmarkOrCore(x, z)) continue;

      const y = getTerrainHeight(x, z);
      if (y < 2.5 || y > 64.0) continue;
      if (isInsideYeunBasin(x, z) && y < YEUN_WATER_LEVEL + 0.35) continue;

      sampleWorldMasks(x, z, scratchMask);
      if (scratchMask.trail > 0.18 || scratchMask.cliff > 0.55 || scratchMask.bog > 0.25) continue;
      if (scratchMask.biome > 0.8) continue;
      if (isTooCloseToSolid(x, z, 4.2, oaks, pines, graniteTors, quartzTors, ruinWalls)) continue;

      const scale = 0.88 + rng() * 0.62;
      const yaw = rng() * Math.PI * 2;
      const tiltX = (rng() - 0.5) * 0.14;
      const tiltZ = 0.04 + (rng() - 0.3) * 0.12; // subtle Atlantic suroît wind lean
      pines.push({ x, y, z, scale, yaw, tiltX, tiltZ });
      colliderSpecs.push({
        kind: 'circle',
        category: 'tree',
        label: `chunk_${chunkKey}_pine_${pines.length - 1}`,
        x,
        z,
        r: 0.42 * scale,
        heightAboveGround: 6.2 * scale,
        blocksCamera: true,
      });
    }

    // 4. Granite tors (coastal cliffs, landes & mid-elevation outcrops)
    for (let attempt = 0; attempt < 95 && graniteTors.length < MAX_GRANITE_TORS; attempt++) {
      const x = minX + 2.5 + rng() * (CHUNK_SIZE - 5);
      const z = minZ + 2.5 + rng() * (CHUNK_SIZE - 5);
      if (isExcludedByLandmarkOrCore(x, z)) continue;

      const y = getTerrainHeight(x, z);
      if (y < 0.8) continue;
      if (isInsideYeunBasin(x, z) && y < YEUN_WATER_LEVEL + 0.35) continue;

      sampleWorldMasks(x, z, scratchMask);
      if (scratchMask.trail > 0.18 || scratchMask.cliff > 0.78 || scratchMask.bog > 0.45) continue;
      if (scratchMask.biome > 0.74) continue;
      if (isTooCloseToSolid(x, z, 3.8, oaks, pines, graniteTors, quartzTors, ruinWalls)) continue;

      const s = 0.75 + rng() * 1.65;
      const sx = s * (1.05 + rng() * 0.6);
      const sy = s * (0.65 + rng() * 0.75);
      const sz = s * (0.9 + rng() * 0.55);
      const rx = (rng() - 0.5) * 0.25;
      const ry = rng() * Math.PI * 2;
      const rz = (rng() - 0.5) * 0.25;
      const tint = 0.85 + rng() * 0.3;
      graniteTors.push({ x, y: y + sy * 0.12, z, sx, sy, sz, rx, ry, rz, tint });
      const heightApprox = sy * 1.15;
      colliderSpecs.push({
        kind: 'circle',
        category: 'boulder',
        label: `chunk_${chunkKey}_gtor_${graniteTors.length - 1}`,
        x,
        z,
        r: Math.max(sx, sz) * 0.55,
        heightAboveGround: heightApprox,
        blocksCamera: heightApprox > 1.3,
        explicitTopY: y + heightApprox,
      });
    }

    // 5. Pale-quartzite highland tors (Brasparts, Roc'h Trévézel & Roc'h Ruz)
    for (let attempt = 0; attempt < 95 && quartzTors.length < MAX_QUARTZ_TORS; attempt++) {
      const x = minX + 2.5 + rng() * (CHUNK_SIZE - 5);
      const z = minZ + 2.5 + rng() * (CHUNK_SIZE - 5);
      if (isExcludedByLandmarkOrCore(x, z)) continue;

      const y = getTerrainHeight(x, z);
      if (y < 18.0) continue;
      if (isInsideYeunBasin(x, z) && y < YEUN_WATER_LEVEL + 0.35) continue;

      sampleWorldMasks(x, z, scratchMask);
      if (scratchMask.trail > 0.18 || scratchMask.cliff > 0.78 || scratchMask.bog > 0.35) continue;
      if (scratchMask.biome < 0.65 && y < 48.0) continue;
      if (isTooCloseToSolid(x, z, 4.0, oaks, pines, graniteTors, quartzTors, ruinWalls)) continue;

      const s = 0.9 + rng() * 1.85;
      const sx = s * (1.0 + rng() * 0.55);
      const sy = s * (0.85 + rng() * 0.95);
      const sz = s * (0.85 + rng() * 0.5);
      const rx = (rng() - 0.5) * 0.28;
      const ry = rng() * Math.PI * 2;
      const rz = (rng() - 0.5) * 0.28;
      const tint = 0.88 + rng() * 0.24;
      quartzTors.push({ x, y: y + sy * 0.18, z, sx, sy, sz, rx, ry, rz, tint });
      const heightApprox = sy * 1.25;
      colliderSpecs.push({
        kind: 'circle',
        category: 'boulder',
        label: `chunk_${chunkKey}_qtor_${quartzTors.length - 1}`,
        x,
        z,
        r: Math.max(sx, sz) * 0.58,
        heightAboveGround: heightApprox,
        blocksCamera: heightApprox > 1.3,
        explicitTopY: y + heightApprox,
      });
    }

    // 6. Heather, gorse & peat sedge/reed tufts (no colliders!)
    for (let attempt = 0; attempt < 220 && floraTufts.length < MAX_FLORA_TUFTS; attempt++) {
      const x = minX + 1.5 + rng() * (CHUNK_SIZE - 3);
      const z = minZ + 1.5 + rng() * (CHUNK_SIZE - 3);
      if (isExcludedByLandmarkOrCore(x, z)) continue;

      const y = getTerrainHeight(x, z);
      if (y < 0.8) continue;

      sampleWorldMasks(x, z, scratchMask);
      if (scratchMask.trail > 0.18 || scratchMask.cliff > 0.55) continue;

      const inYeun = isInsideYeunBasin(x, z);
      let kind: 0 | 1 | 2;
      if (inYeun && y < YEUN_WATER_LEVEL + 0.35) {
        // Allow peat sedge/reed tufts strictly along wet margins, not deep submerged bog
        if (scratchMask.bog >= 0.25 && scratchMask.bog <= 0.78 && y >= YEUN_WATER_LEVEL - 0.15) {
          kind = 2;
        } else {
          continue;
        }
      } else if (scratchMask.bog >= 0.25) {
        kind = 2;
      } else if (scratchMask.biome < 0.42 || (y < 24.0 && rng() < 0.52)) {
        kind = 1; // coastal golden gorse
      } else {
        kind = rng() < 0.68 ? 0 : 1; // purple Breton heather & gorse mix
      }

      const scale = 0.65 + rng() * 0.75;
      const yaw = rng() * Math.PI * 2;
      floraTufts.push({ x, y, z, scale, yaw, kind });
    }
  }

  const data: ChunkScatterData = {
    chunkKey,
    cx,
    cz,
    oaks,
    pines,
    graniteTors,
    quartzTors,
    ruinWalls,
    floraTufts,
    colliderSpecs,
  };

  if (scatterCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = scatterCache.keys().next().value;
    if (oldestKey !== undefined) {
      scatterCache.delete(oldestKey);
    }
  }
  scatterCache.set(chunkKey, data);
  return data;
}
