import {
  BRIDGES,
  CORE_MAX_X,
  CORE_MAX_Z,
  CORE_MIN_X,
  CORE_MIN_Z,
  DISCOVERABLE_CALVAIRES,
  LORE_STELES,
  PIERS,
  PierId,
  WAYSIDE_SITES,
  WORLD_LANDMARKS,
  YEUN_WATER_LEVEL,
  getCreekCenterZ,
  getTerrainHeight,
  getWalkableHeight,
  isInsideYeunBasin,
} from './crozonWorld';

// ============================================================================
// SHARED WORLD TOPOLOGY, TREE SPECS, MURET RUNS & LANDMARK CONSTANTS
// Single source of truth imported by rendering AND physics (zero circular deps).
// ============================================================================

export interface HeroTreeSpec {
  x: number;
  z: number;
  species: 'oak' | 'pine';
  scale: number;
  windYaw: number;
  seed: number;
}

export interface BoulderTransform {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rx: number;
  ry: number;
  rz: number;
  cr: number;
  cg: number;
  cb: number;
}

export interface StandingStoneSpec {
  dx: number;
  dz: number;
  h: number;
  rx: number;
  rz: number;
  ry: number;
  seed: number;
}

export const PLAYER_RADIUS = 0.42;
const CAMERA_PADDING = 0.28;
const GRID_CELL_SIZE = 4.0;
const SUBSTEP_MAX = 0.25;
const DEPEN_ITERATIONS = 3;

// Country lane winding North: Hameau de Ker-Ys -> Signpost -> Stone Arch Bridge -> Barrow Moor -> Coastal Overlook -> Beach
export const COUNTRY_LANE_POINTS: ReadonlyArray<readonly [number, number]> = [
  [-2.0, 100.5],
  [-3.2, 94.5],
  [-4.2, 89.2],
  [-4.0, 81.5],
  [-4.0, 73.2],
  [-4.5, 65.0],
  [-7.2, 57.5],
  [-9.0, 47.0],
  [-10.0, 34.5],
  [-12.2, 26.5],
];

// Coastal dirt trail waypoints (shared topology with CrozonCove terrain shader)
export const TRAIL_POINTS: ReadonlyArray<readonly [number, number]> = [
  [-5.8, 16.8],
  [-9.5, 19.8],
  [-13.5, 21.8],
  [-15.2, 18.0],
  [-17.2, 14.2],
  [-20.4, 11.2],
  [-23.2, 7.8],
];

// Hamlet & Barrow anchors
export const BARROW_BATTLE_STAGE = { x: -8.0, z: 56.5 } as const;
export const BARROW_PORTAL = { x: -10.8, z: 54.5 } as const;
export const COTTAGE_WEST = { x: -13.2, z: 97.5, rotationY: Math.PI * 0.5 - 0.14, width: 6.4, depth: 8.2, wallHeight: 3.35 } as const;
export const TAVERN_HEARTH_LOCAL = { lx: 0.0, lz: -2.05 } as const;
export const TAVERN_CHART_TABLE_LOCAL = { lx: -1.65, lz: 0.55 } as const;
export const TAVERN_BAR_COUNTER_LOCAL = { lx: 2.15, lz: 1.35 } as const;
export const TAVERN_PATRON_SAILOR_LOCAL = { lx: 1.05, lz: -2.15, localYaw: -2.42 } as const;
export const TAVERN_PATRON_KEEPER_LOCAL = { lx: 1.55, lz: 0.55, localYaw: -Math.PI * 0.5 } as const;
export const TAVERN_BOUNTY_BOARD_LOCAL = { lx: 2.62, lz: -0.78 } as const;

const TAVERN_COS = Math.cos(COTTAGE_WEST.rotationY);
const TAVERN_SIN = Math.sin(COTTAGE_WEST.rotationY);

export function isInsideTavern(x: number, z: number): boolean {
  const dx = x - COTTAGE_WEST.x;
  const dz = z - COTTAGE_WEST.z;
  const lx = dx * TAVERN_COS - dz * TAVERN_SIN;
  const lz = dx * TAVERN_SIN + dz * TAVERN_COS;
  return Math.abs(lx) < 3.05 && Math.abs(lz) < 3.95;
}

export const COTTAGE_EAST = { x: 11.8, z: 95.0, rotationY: -Math.PI * 0.5 - 0.16, width: 5.8, depth: 7.8, wallHeight: 3.25 } as const;
export const BARN_SOUTHWEST = { x: -9.5, z: 109.0, rotationY: 0.44, width: 5.2, depth: 6.8, wallHeight: 2.95 } as const;
export const VILLAGE_WELL = { x: 6.8, z: 102.0 } as const;
export const PEASANT_CART = { x: -9.0, z: 91.5 } as const;

// Coastal battle stages & landmark anchors
export const BATTLE_STAGE_MENHIR = { x: -23.5, z: 10.5 } as const;
export const BATTLE_STAGE_DOLMEN = { x: -10.8, z: 19.2 } as const;
export const SHIPWRECK_POS = { x: -4.2, z: 23.8, rotationY: -0.68 } as const;
export const CALVAIRE_POS = { x: -16.8, z: 20.6 } as const;

// Precomputed orientation of the Ruined Breton Chapel (local +Z faces Yann & front doorway)
export const CHAPEL_FACING_YAW = Math.atan2(
  WORLD_LANDMARKS.yannPos.x - WORLD_LANDMARKS.chapelCenter.x,
  WORLD_LANDMARKS.yannPos.z - WORLD_LANDMARKS.chapelCenter.z
);
const CHAPEL_COS = Math.cos(CHAPEL_FACING_YAW);
const CHAPEL_SIN = Math.sin(CHAPEL_FACING_YAW);

export function isInsideChapel(x: number, z: number): boolean {
  const dx = x - WORLD_LANDMARKS.chapelCenter.x;
  const dz = z - WORLD_LANDMARKS.chapelCenter.z;
  const lx = dx * CHAPEL_COS - dz * CHAPEL_SIN;
  const lz = dx * CHAPEL_SIN + dz * CHAPEL_COS;
  return Math.abs(lx) < 2.3 && lz > -3.1 && lz < 3.2;
}

/**
 * Returns true when (x, z) lies inside the V10 handcrafted inner core box (optionally padded).
 */
export function isInsideV10Core(x: number, z: number, pad = 0): boolean {
  return (
    x >= CORE_MIN_X - pad &&
    x <= CORE_MAX_X + pad &&
    z >= CORE_MIN_Z - pad &&
    z <= CORE_MAX_Z + pad
  );
}

// Mont Saint-Michel de Brasparts summit chapel (local +Z doorway faces SW toward braspartsCalvaire)
export const BRASPARTS_CHAPEL_FACING_YAW = Math.atan2(
  WORLD_LANDMARKS.braspartsCalvaire.x - WORLD_LANDMARKS.braspartsChapel.x,
  WORLD_LANDMARKS.braspartsCalvaire.z - WORLD_LANDMARKS.braspartsChapel.z
);
const BRASPARTS_CHAPEL_COS = Math.cos(BRASPARTS_CHAPEL_FACING_YAW);
const BRASPARTS_CHAPEL_SIN = Math.sin(BRASPARTS_CHAPEL_FACING_YAW);

export function isInsideBraspartsChapel(x: number, z: number): boolean {
  const dx = x - WORLD_LANDMARKS.braspartsChapel.x;
  const dz = z - WORLD_LANDMARKS.braspartsChapel.z;
  const lx = dx * BRASPARTS_CHAPEL_COS - dz * BRASPARTS_CHAPEL_SIN;
  const lz = dx * BRASPARTS_CHAPEL_SIN + dz * BRASPARTS_CHAPEL_COS;
  return Math.abs(lx) < 2.55 && lz > -3.45 && lz < 3.55;
}

export const BRASPARTS_HERMIT_LOCAL = { lx: 1.65, lz: 4.25 } as const;
export const BRASPARTS_BELL_PULL_LOCAL = { lx: -1.18, lz: 2.75 } as const;

// Pointe de Pen-Hir memorial cross & coastal cliff parapet segments (leaves NW path to encounter clear)
export const PEN_HIR_CROSS_POS = { x: -313.8, z: 34.2 } as const;
export const PEN_HIR_PARAPET_RUNS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [
    [-308.0, 44.5],
    [-316.0, 42.5],
    [-320.5, 37.5],
    [-321.5, 32.5],
  ],
];

// Roc'h Ruz summit quartz cairn & crumbled stone watch-wall segments
export const ROCH_RUZ_CAIRN_POS = { x: 547.8, z: 497.2 } as const;
export const ROCH_RUZ_WALL_RUNS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [
    [541.0, 501.0],
    [547.0, 502.5],
    [552.5, 499.0],
  ],
  [
    [550.5, 491.5],
    [546.0, 486.5],
  ],
];

// Yeun Elez Youdig islet standing stone ring (6 pillars with clear openings for all 3 causeways & stele)
export const YEUN_ISLET_RING_STONES: ReadonlyArray<StandingStoneSpec> = [
  { dx: Math.cos(-2.25) * 9.2, dz: Math.sin(-2.25) * 9.2, h: 3.1, rx: 0.56, rz: 0.44, ry: 0.4, seed: 501 },
  { dx: Math.cos(-1.2) * 9.2, dz: Math.sin(-1.2) * 9.2, h: 3.4, rx: 0.6, rz: 0.46, ry: -0.5, seed: 509 },
  { dx: Math.cos(0.82) * 9.2, dz: Math.sin(0.82) * 9.2, h: 2.9, rx: 0.54, rz: 0.42, ry: 1.1, seed: 517 },
  { dx: Math.cos(1.52) * 9.2, dz: Math.sin(1.52) * 9.2, h: 3.55, rx: 0.62, rz: 0.48, ry: 0.12, seed: 525 },
  { dx: Math.cos(2.22) * 9.2, dz: Math.sin(2.22) * 9.2, h: 2.8, rx: 0.52, rz: 0.42, ry: -0.78, seed: 533 },
  { dx: Math.cos(2.92) * 9.2, dz: Math.sin(2.92) * 9.2, h: 3.25, rx: 0.58, rz: 0.44, ry: 0.88, seed: 541 },
];

// 14 Inland gnarled Breton oaks & pines (Hamlet, Creek Hollow, Barrow & Overlook)
export const INLAND_TREE_SPECS: ReadonlyArray<HeroTreeSpec> = [
  // 5 Ancient Breton Oaks sheltering the edges of Hameau de Ker-Ys (z: 86..113)
  { x: -19.5, z: 103.5, species: 'oak', scale: 1.32, windYaw: 0.35, seed: 301 },
  { x: 18.8, z: 102.0, species: 'oak', scale: 1.24, windYaw: 0.42, seed: 313 },
  { x: 14.5, z: 87.0, species: 'oak', scale: 1.18, windYaw: 0.48, seed: 327 },
  { x: -16.8, z: 89.0, species: 'oak', scale: 1.26, windYaw: 0.38, seed: 339 },
  { x: 3.5, z: 112.5, species: 'oak', scale: 1.34, windYaw: 0.44, seed: 353 },
  // 5 Sheltered Wooded Creek Valley Oaks & Pines flanking Ruisseau de Ker-Ys (z: 64..83)
  { x: -14.8, z: 79.8, species: 'oak', scale: 1.28, windYaw: 0.4, seed: 367 },
  { x: 7.2, z: 79.2, species: 'oak', scale: 1.22, windYaw: 0.45, seed: 379 },
  { x: -15.5, z: 64.5, species: 'pine', scale: 1.24, windYaw: 0.42, seed: 391 },
  { x: 8.8, z: 66.8, species: 'oak', scale: 1.16, windYaw: 0.5, seed: 403 },
  { x: 20.5, z: 82.0, species: 'pine', scale: 1.36, windYaw: 0.46, seed: 419 },
  // 4 Wind-Bent Moorland Pines & Oaks framing the Barrow Ridge & Coastal Overlook Pass (z: 34..62)
  { x: -29.5, z: 55.0, species: 'pine', scale: 1.38, windYaw: 0.42, seed: 433 },
  { x: 5.5, z: 53.5, species: 'oak', scale: 1.14, windYaw: 0.46, seed: 449 },
  { x: -21.8, z: 39.5, species: 'pine', scale: 1.3, windYaw: 0.4, seed: 461 },
  { x: 3.2, z: 38.0, species: 'pine', scale: 1.26, windYaw: 0.48, seed: 479 },
];

// 11 Coastal Hero Trees
export const HERO_TREE_SPECS: ReadonlyArray<HeroTreeSpec> = [
  { x: -19.6, z: 16.8, species: 'oak', scale: 1.24, windYaw: 0.42, seed: 11 },
  { x: -16.8, z: 10.8, species: 'oak', scale: 1.12, windYaw: 0.56, seed: 23 },
  { x: -12.6, z: 14.0, species: 'oak', scale: 0.96, windYaw: 0.48, seed: 37 },
  { x: -21.2, z: 23.6, species: 'pine', scale: 1.22, windYaw: 0.38, seed: 47 },
  { x: -29.2, z: 11.2, species: 'oak', scale: 1.28, windYaw: 0.34, seed: 59 },
  { x: -26.8, z: 1.8, species: 'pine', scale: 1.14, windYaw: 0.46, seed: 71 },
  { x: -36.8, z: 14.2, species: 'pine', scale: 1.42, windYaw: 0.4, seed: 83 },
  { x: -37.2, z: -1.5, species: 'pine', scale: 1.36, windYaw: 0.44, seed: 97 },
  { x: 27.6, z: -17.2, species: 'pine', scale: 1.12, windYaw: 0.46, seed: 109 },
  { x: 21.0, z: -24.4, species: 'oak', scale: 1.04, windYaw: 0.36, seed: 127 },
  { x: 41.0, z: 12.0, species: 'pine', scale: 1.48, windYaw: 0.5, seed: 139 },
];

// All 5 Dry-Stone Muret Wall Runs (3 inland + 2 coastal)
export const INLAND_MURET_RUNS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [
    [-12.2, 89.2],
    [-9.2, 87.8],
    [-7.6, 82.8],
    [-7.4, 78.6],
  ],
  [
    [8.4, 89.4],
    [2.6, 87.6],
    [-0.4, 83.2],
    [-0.8, 78.6],
  ],
  [
    [-3.5, 108.8],
    [2.2, 108.2],
    [8.5, 106.4],
  ],
];

export const COASTAL_MURET_RUNS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [
    [-18.0, 22.0],
    [-19.8, 19.8],
    [-21.4, 17.6],
    [-22.2, 15.8],
  ],
  [
    [21.4, -13.6],
    [23.6, -14.6],
    [25.6, -15.8],
  ],
];

// Dolmen Monument Specs (WORLD_LANDMARKS.spectralBreach rotated 0.58 rad)
export const DOLMEN_ROTATION_Y = 0.58;
export const DOLMEN_OFFERING_SPECS: ReadonlyArray<{ rx: number; ry: number; rz: number; seed: number }> = [
  { rx: 0.92, ry: 0.56, rz: 0.74, seed: 101 },
  { rx: 1.04, ry: 0.68, rz: 0.84, seed: 109 },
  { rx: 0.76, ry: 0.48, rz: 0.68, seed: 117 },
  { rx: 0.86, ry: 0.54, rz: 0.72, seed: 125 },
  { rx: 0.74, ry: 0.62, rz: 0.64, seed: 133 },
];
export const DOLMEN_OFFERING_TRANSFORMS: ReadonlyArray<{
  pos: readonly [number, number, number];
  rot: readonly [number, number, number];
}> = [
  { pos: [-2.55, 0.12, 0.85], rot: [0.06, 0.45, -0.08] },
  { pos: [2.62, 0.16, 0.68], rot: [-0.04, -0.58, 0.06] },
  { pos: [-2.05, 0.05, -1.38], rot: [0.08, 1.32, 0.04] },
  { pos: [2.15, 0.08, -1.28], rot: [-0.05, -1.15, -0.05] },
  { pos: [2.32, 0.14, 1.72], rot: [0.04, -0.42, 0.08] },
];

// Barrow Megalithic Stone Circle (8 tall standing stones) & Western Trilithon Arch
export const BARROW_STANDING_STONES: ReadonlyArray<StandingStoneSpec> = [
  { dx: 3.4, dz: -9.8, h: 3.25, rx: 0.62, rz: 0.46, ry: 0.42, seed: 201 },
  { dx: -2.8, dz: -10.8, h: 3.65, rx: 0.68, rz: 0.5, ry: -0.18, seed: 211 },
  { dx: -6.8, dz: -8.6, h: 2.95, rx: 0.58, rz: 0.48, ry: 0.75, seed: 223 },
  { dx: -10.6, dz: 2.8, h: 3.45, rx: 0.66, rz: 0.52, ry: 1.48, seed: 233 },
  { dx: -9.2, dz: 7.4, h: 3.1, rx: 0.6, rz: 0.48, ry: -0.64, seed: 241 },
  { dx: -2.4, dz: 10.6, h: 3.55, rx: 0.66, rz: 0.5, ry: 0.15, seed: 251 },
  { dx: 4.2, dz: 9.8, h: 2.85, rx: 0.56, rz: 0.46, ry: -0.45, seed: 263 },
  { dx: 11.4, dz: -4.2, h: 3.35, rx: 0.62, rz: 0.48, ry: 1.18, seed: 271 },
];

export const BARROW_TRILITHON = {
  triX: -10.2,
  triZ: -4.4,
  rotationY: 0.68,
  pillarOffsetX: 1.18,
  pillarRadius: 0.48,
  height: 3.6,
} as const;

// ============================================================================
// DETERMINISTIC PRNG & ROAD/MURET DISTANCE HELPERS
// ============================================================================

function createRng(seedInit: number): () => number {
  let seed = Math.floor(Math.abs(seedInit * 16807) + 911) % 2147483647;
  if (seed <= 0) seed += 2147483646;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function distToSegment2D(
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
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function getDistanceToPolylineRuns(
  x: number,
  z: number,
  runs: ReadonlyArray<ReadonlyArray<readonly [number, number]>>
): number {
  let minD = 999;
  for (let r = 0; r < runs.length; r++) {
    const pts = runs[r];
    for (let i = 0; i < pts.length - 1; i++) {
      const d = distToSegment2D(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (d < minD) minD = d;
    }
  }
  return minD;
}

function getDistanceToCountryLane(x: number, z: number): number {
  let minD = 999;
  for (let i = 0; i < COUNTRY_LANE_POINTS.length - 1; i++) {
    const [ax, az] = COUNTRY_LANE_POINTS[i];
    const [bx, bz] = COUNTRY_LANE_POINTS[i + 1];
    const d = distToSegment2D(x, z, ax, az, bx, bz);
    if (d < minD) minD = d;
  }
  const barrowSpur = distToSegment2D(x, z, -7.2, 57.5, BARROW_PORTAL.x, BARROW_PORTAL.z);
  return Math.min(minD, barrowSpur);
}

function getDistanceToTrail(x: number, z: number): number {
  let minD = 999;
  for (let i = 0; i < TRAIL_POINTS.length - 1; i++) {
    const [ax, az] = TRAIL_POINTS[i];
    const [bx, bz] = TRAIL_POINTS[i + 1];
    const d = distToSegment2D(x, z, ax, az, bx, bz);
    if (d < minD) minD = d;
  }
  const chapelRampDist = distToSegment2D(x, z, 17.4, -13.4, 21.2, -17.8);
  const pierApproach = distToSegment2D(x, z, -13.5, 22.0, -5.8, 16.8);
  return Math.min(minD, chapelRampDist, pierApproach);
}

function isNearPiers(x: number, z: number, pad: number): boolean {
  for (const p of PIERS) {
    if (x >= p.minX - pad && x <= p.maxX + pad && z >= p.minZ - pad && z <= p.maxZ + pad) {
      return true;
    }
  }
  return false;
}

// ============================================================================
// DETERMINISTIC BOULDER TRANSFORMS (shared 1:1 between rendering & physics!)
// Excludes flat paving flagstones (`laneFlagList` / `flagstoneList`) completely.
// ============================================================================

let cachedInlandBoulders: BoulderTransform[] | null = null;
let cachedCoastalBoulders: BoulderTransform[] | null = null;

export function getInlandBoulderTransforms(): ReadonlyArray<BoulderTransform> {
  if (cachedInlandBoulders) return cachedInlandBoulders;
  const rng = createRng(820261);
  const bridgeDef = BRIDGES[0];
  const arr: BoulderTransform[] = [];

  for (let i = 0; i < 650 && arr.length < 85; i++) {
    const x = -42 + rng() * 82;
    const z = 30 + rng() * 84;
    if (z < 28.0 || z > 116.5 || x < -52 || x > 52) continue;
    // Creek water channel exclusion
    if (Math.abs(z - getCreekCenterZ(x)) < 4.5) continue;
    // Bridge & approach exclusion
    if (
      bridgeDef &&
      x >= bridgeDef.minX - 2.8 &&
      x <= bridgeDef.maxX + 2.8 &&
      z >= bridgeDef.minZ - 2.8 &&
      z <= bridgeDef.maxZ + 2.8
    ) {
      continue;
    }
    // Hamlet square, buildings, hearth, NPCs, props
    if (Math.hypot(x - WORLD_LANDMARKS.playerSpawn.x, z - WORLD_LANDMARKS.playerSpawn.z) < 5.9) continue;
    if (Math.hypot(x - WORLD_LANDMARKS.hamletHearth.x, z - WORLD_LANDMARKS.hamletHearth.z) < 5.8) continue;
    if (Math.hypot(x - WORLD_LANDMARKS.katellPos.x, z - WORLD_LANDMARKS.katellPos.z) < 4.8) continue;
    if (Math.hypot(x - WORLD_LANDMARKS.hamletSignpost.x, z - WORLD_LANDMARKS.hamletSignpost.z) < 3.6) continue;
    if (Math.hypot(x - COTTAGE_WEST.x, z - COTTAGE_WEST.z) < 7.6) continue;
    if (Math.hypot(x - COTTAGE_EAST.x, z - COTTAGE_EAST.z) < 7.2) continue;
    if (Math.hypot(x - BARN_SOUTHWEST.x, z - BARN_SOUTHWEST.z) < 6.6) continue;
    if (Math.hypot(x - VILLAGE_WELL.x, z - VILLAGE_WELL.z) < 4.0) continue;
    if (Math.hypot(x - PEASANT_CART.x, z - PEASANT_CART.z) < 4.2) continue;
    // Barrow mound, eastern portal & battle clearing
    if (Math.hypot(x - WORLD_LANDMARKS.barrowTumulus.x, z - WORLD_LANDMARKS.barrowTumulus.z) < 7.8) continue;
    if (Math.hypot(x - BARROW_PORTAL.x, z - BARROW_PORTAL.z) < 3.2) continue;
    if (Math.hypot(x - BARROW_BATTLE_STAGE.x, z - BARROW_BATTLE_STAGE.z) < 5.9) continue;
    // Wayside cursed stone clearing (keeps ws_crozon_moor and any inland wayside clear)
    let nearWayside = false;
    for (let w = 0; w < WAYSIDE_SITES.length; w++) {
      if (Math.hypot(x - WAYSIDE_SITES[w].x, z - WAYSIDE_SITES[w].z) < 6.5) {
        nearWayside = true;
        break;
      }
    }
    if (nearWayside) continue;
    // Country lane clearance (keeps boulders cleanly off road even at max boulder radius)
    if (getDistanceToCountryLane(x, z) < 2.65) continue;
    // Keep away from Lore Steles
    let nearStele = false;
    for (let s = 0; s < LORE_STELES.length; s++) {
      if (Math.hypot(x - LORE_STELES[s].x, z - LORE_STELES[s].z) < 2.95) {
        nearStele = true;
        break;
      }
    }
    if (nearStele) continue;
    // Keep clear of tree trunks & muret walls
    let nearTree = false;
    for (let t = 0; t < INLAND_TREE_SPECS.length; t++) {
      if (Math.hypot(x - INLAND_TREE_SPECS[t].x, z - INLAND_TREE_SPECS[t].z) < 2.1) {
        nearTree = true;
        break;
      }
    }
    if (nearTree) continue;
    if (getDistanceToPolylineRuns(x, z, INLAND_MURET_RUNS) < 1.35) continue;
    // Keep clear of standing stones & trilithon
    let nearStanding = false;
    for (let k = 0; k < BARROW_STANDING_STONES.length; k++) {
      const sxw = WORLD_LANDMARKS.barrowTumulus.x + BARROW_STANDING_STONES[k].dx;
      const szw = WORLD_LANDMARKS.barrowTumulus.z + BARROW_STANDING_STONES[k].dz;
      if (Math.hypot(x - sxw, z - szw) < 1.8) {
        nearStanding = true;
        break;
      }
    }
    if (nearStanding) continue;
    if (
      Math.hypot(
        x - (WORLD_LANDMARKS.barrowTumulus.x + BARROW_TRILITHON.triX),
        z - (WORLD_LANDMARKS.barrowTumulus.z + BARROW_TRILITHON.triZ)
      ) < 3.4
    ) {
      continue;
    }

    const y = getTerrainHeight(x, z);
    if (y < 2.5 || y > 15.5) continue;
    const s = 0.55 + rng() * 1.05;
    arr.push({
      x,
      y: y + s * 0.05,
      z,
      sx: s * (1.05 + rng() * 0.55),
      sy: s * (0.58 + rng() * 0.42),
      sz: s * (0.95 + rng() * 0.48),
      rx: (rng() - 0.5) * 0.24,
      ry: rng() * Math.PI * 2,
      rz: (rng() - 0.5) * 0.24,
      cr: 0.9 + rng() * 0.18,
      cg: 0.9 + rng() * 0.18,
      cb: 0.9 + rng() * 0.18,
    });
  }

  cachedInlandBoulders = arr;
  return cachedInlandBoulders;
}

export function getCoastalBoulderTransforms(): ReadonlyArray<BoulderTransform> {
  if (cachedCoastalBoulders) return cachedCoastalBoulders;
  const rng = createRng(520261);
  const arr: BoulderTransform[] = [];

  for (let i = 0; i < 650 && arr.length < 115; i++) {
    const x = -38 + rng() * 76;
    const z = -30 + rng() * 62;
    if (Math.hypot(x - WORLD_LANDMARKS.playerSpawn.x, z - WORLD_LANDMARKS.playerSpawn.z) < 2.8) continue;
    if (Math.hypot(x - WORLD_LANDMARKS.menhir.x, z - WORLD_LANDMARKS.menhir.z) < 3.1) continue;
    if (Math.hypot(x - WORLD_LANDMARKS.spectralBreach.x, z - WORLD_LANDMARKS.spectralBreach.z) < 4.1) continue;
    if (Math.hypot(x - WORLD_LANDMARKS.chapelCenter.x, z - WORLD_LANDMARKS.chapelCenter.z) < 6.4) continue;
    if (Math.hypot(x - WORLD_LANDMARKS.yannPos.x, z - WORLD_LANDMARKS.yannPos.z) < 3.2) continue;
    if (Math.hypot(x - WORLD_LANDMARKS.coveBeachSpawn.x, z - WORLD_LANDMARKS.coveBeachSpawn.z) < 2.8) continue;
    if (Math.hypot(x - WORLD_LANDMARKS.coveOverlook.x, z - WORLD_LANDMARKS.coveOverlook.z) < 2.8) continue;
    if (Math.hypot(x - SHIPWRECK_POS.x, z - SHIPWRECK_POS.z) < 3.4) continue;
    if (Math.hypot(x - CALVAIRE_POS.x, z - CALVAIRE_POS.z) < 2.2) continue;
    let nearStele = false;
    for (let s = 0; s < LORE_STELES.length; s++) {
      if (Math.hypot(x - LORE_STELES[s].x, z - LORE_STELES[s].z) < 2.1) {
        nearStele = true;
        break;
      }
    }
    if (nearStele) continue;
    if (Math.hypot(x - BATTLE_STAGE_MENHIR.x, z - BATTLE_STAGE_MENHIR.z) < 4.6) continue;
    if (Math.hypot(x - BATTLE_STAGE_DOLMEN.x, z - BATTLE_STAGE_DOLMEN.z) < 4.6) continue;
    if (getDistanceToTrail(x, z) < 2.45) continue;
    if (getDistanceToCountryLane(x, z) < 2.45) continue;
    if (isNearPiers(x, z, 2.2)) continue;
    let nearTree = false;
    for (let t = 0; t < HERO_TREE_SPECS.length; t++) {
      if (Math.hypot(x - HERO_TREE_SPECS[t].x, z - HERO_TREE_SPECS[t].z) < 2.1) {
        nearTree = true;
        break;
      }
    }
    if (nearTree) continue;
    if (getDistanceToPolylineRuns(x, z, COASTAL_MURET_RUNS) < 1.35) continue;

    const y = getTerrainHeight(x, z);
    if (y < -0.15 || y > 11.5) continue;
    const nearShoreOrCrest = y < 2.0 || y > 4.6;
    if (!nearShoreOrCrest && rng() > 0.28) continue;

    const s = 0.52 + rng() * 0.95;
    arr.push({
      x,
      y: y + s * 0.06,
      z,
      sx: s * (1.05 + rng() * 0.52),
      sy: s * (0.62 + rng() * 0.42),
      sz: s * (0.95 + rng() * 0.46),
      rx: (rng() - 0.5) * 0.26,
      ry: rng() * Math.PI * 2,
      rz: (rng() - 0.5) * 0.26,
      cr: 0.9 + rng() * 0.18,
      cg: 0.9 + rng() * 0.18,
      cb: 0.9 + rng() * 0.18,
    });
  }

  cachedCoastalBoulders = arr;
  return cachedCoastalBoulders;
}

// ============================================================================
// COLLIDER PRIMITIVES & STATIC SPATIAL HASH GRID (4m cells, zero runtime alloc)
// ============================================================================

export type ColliderCategory = 'tree' | 'boulder' | 'muret' | 'megalith' | 'prop' | 'parapet';

interface BaseCollider {
  category: ColliderCategory;
  label: string;
  topY: number;
  blocksCamera: boolean;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface CircleCollider extends BaseCollider {
  kind: 'circle';
  x: number;
  z: number;
  r: number;
}

export interface SegmentCollider extends BaseCollider {
  kind: 'segment';
  ax: number;
  az: number;
  bx: number;
  bz: number;
  r: number;
}

export interface ObbCollider extends BaseCollider {
  kind: 'obb';
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  cos: number;
  sin: number;
}

export type StaticCollider = CircleCollider | SegmentCollider | ObbCollider;

export type DynamicColliderSpec =
  | {
      kind: 'circle';
      category: ColliderCategory;
      label: string;
      x: number;
      z: number;
      r: number;
      heightAboveGround: number;
      blocksCamera: boolean;
      explicitTopY?: number;
    }
  | {
      kind: 'segment';
      category: ColliderCategory;
      label: string;
      ax: number;
      az: number;
      bx: number;
      bz: number;
      r: number;
      heightAboveGround: number;
      blocksCamera: boolean;
      explicitTopY?: number;
    }
  | {
      kind: 'obb';
      category: ColliderCategory;
      label: string;
      x: number;
      z: number;
      halfW: number;
      halfD: number;
      yaw: number;
      heightAboveGround: number;
      blocksCamera: boolean;
      explicitTopY?: number;
    };

export interface MoveResult {
  x: number;
  y: number;
  z: number;
  blocked: boolean;
  onStructure: boolean;
  onPier: boolean;
  onBridge: boolean;
  pierId: PierId | null;
}

export interface ColliderStats {
  trees: number;
  inlandBoulders: number;
  coastalBoulders: number;
  muretSegments: number;
  muretRuns: number;
  megaliths: number;
  props: number;
  parapets: number;
  total: number;
}

const ALL_COLLIDERS: Array<StaticCollider | null> = [];
const SPATIAL_GRID = new Map<number, number[]>();
const FREE_SLOTS: number[] = [];
const CHUNK_COLLIDER_SLOTS = new Map<string, number[]>();
let activeDynamicColliderCount = 0;

function localToWorld(
  ox: number,
  oz: number,
  yaw: number,
  lx: number,
  lz: number
): [number, number] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [ox + lx * c + lz * s, oz - lx * s + lz * c];
}

const [tHearthX, tHearthZ] = localToWorld(
  COTTAGE_WEST.x,
  COTTAGE_WEST.z,
  COTTAGE_WEST.rotationY,
  TAVERN_HEARTH_LOCAL.lx,
  TAVERN_HEARTH_LOCAL.lz
);
export const TAVERN_HEARTH_WORLD = { x: tHearthX, z: tHearthZ } as const;

const [tChartX, tChartZ] = localToWorld(
  COTTAGE_WEST.x,
  COTTAGE_WEST.z,
  COTTAGE_WEST.rotationY,
  TAVERN_CHART_TABLE_LOCAL.lx,
  TAVERN_CHART_TABLE_LOCAL.lz
);
export const TAVERN_CHART_TABLE_WORLD = { x: tChartX, z: tChartZ } as const;

const [tSailorX, tSailorZ] = localToWorld(
  COTTAGE_WEST.x,
  COTTAGE_WEST.z,
  COTTAGE_WEST.rotationY,
  TAVERN_PATRON_SAILOR_LOCAL.lx,
  TAVERN_PATRON_SAILOR_LOCAL.lz
);
export const TAVERN_PATRON_SAILOR_WORLD = { x: tSailorX, z: tSailorZ } as const;

const [tKeeperX, tKeeperZ] = localToWorld(
  COTTAGE_WEST.x,
  COTTAGE_WEST.z,
  COTTAGE_WEST.rotationY,
  TAVERN_PATRON_KEEPER_LOCAL.lx,
  TAVERN_PATRON_KEEPER_LOCAL.lz
);
export const TAVERN_PATRON_KEEPER_WORLD = { x: tKeeperX, z: tKeeperZ } as const;

const [tBoardX, tBoardZ] = localToWorld(
  COTTAGE_WEST.x,
  COTTAGE_WEST.z,
  COTTAGE_WEST.rotationY,
  TAVERN_BOUNTY_BOARD_LOCAL.lx,
  TAVERN_BOUNTY_BOARD_LOCAL.lz
);
export const TAVERN_BOUNTY_BOARD_WORLD = { x: tBoardX, z: tBoardZ } as const;

const [bHermitX, bHermitZ] = localToWorld(
  WORLD_LANDMARKS.braspartsChapel.x,
  WORLD_LANDMARKS.braspartsChapel.z,
  BRASPARTS_CHAPEL_FACING_YAW,
  BRASPARTS_HERMIT_LOCAL.lx,
  BRASPARTS_HERMIT_LOCAL.lz
);
export const BRASPARTS_HERMIT_WORLD = { x: bHermitX, z: bHermitZ } as const;

const [bBellPullX, bBellPullZ] = localToWorld(
  WORLD_LANDMARKS.braspartsChapel.x,
  WORLD_LANDMARKS.braspartsChapel.z,
  BRASPARTS_CHAPEL_FACING_YAW,
  BRASPARTS_BELL_PULL_LOCAL.lx,
  BRASPARTS_BELL_PULL_LOCAL.lz
);
export const BRASPARTS_BELL_PULL_WORLD = { x: bBellPullX, z: bBellPullZ } as const;

function makeCircleCollider(
  category: ColliderCategory,
  label: string,
  x: number,
  z: number,
  r: number,
  heightAboveGround: number,
  blocksCamera: boolean,
  explicitTopY?: number
): CircleCollider {
  const topY = explicitTopY ?? getTerrainHeight(x, z) + heightAboveGround;
  return {
    kind: 'circle',
    category,
    label,
    x,
    z,
    r,
    topY,
    blocksCamera,
    minX: x - r,
    maxX: x + r,
    minZ: z - r,
    maxZ: z + r,
  };
}

function makeSegmentCollider(
  category: ColliderCategory,
  label: string,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  r: number,
  heightAboveGround: number,
  blocksCamera: boolean,
  explicitTopY?: number
): SegmentCollider {
  const topY = explicitTopY ?? Math.max(getTerrainHeight(ax, az), getTerrainHeight(bx, bz)) + heightAboveGround;
  return {
    kind: 'segment',
    category,
    label,
    ax,
    az,
    bx,
    bz,
    r,
    topY,
    blocksCamera,
    minX: Math.min(ax, bx) - r,
    maxX: Math.max(ax, bx) + r,
    minZ: Math.min(az, bz) - r,
    maxZ: Math.max(az, bz) + r,
  };
}

function makeObbCollider(
  category: ColliderCategory,
  label: string,
  x: number,
  z: number,
  halfW: number,
  halfD: number,
  yaw: number,
  heightAboveGround: number,
  blocksCamera: boolean,
  explicitTopY?: number
): ObbCollider {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const extX = Math.abs(halfW * cos) + Math.abs(halfD * sin);
  const extZ = Math.abs(halfW * sin) + Math.abs(halfD * cos);
  const topY = explicitTopY ?? getTerrainHeight(x, z) + heightAboveGround;
  return {
    kind: 'obb',
    category,
    label,
    x,
    z,
    halfW,
    halfD,
    cos,
    sin,
    topY,
    blocksCamera,
    minX: x - extX,
    maxX: x + extX,
    minZ: z - extZ,
    maxZ: z + extZ,
  };
}

function addCircle(
  category: ColliderCategory,
  label: string,
  x: number,
  z: number,
  r: number,
  heightAboveGround: number,
  blocksCamera: boolean,
  explicitTopY?: number
): void {
  ALL_COLLIDERS.push(makeCircleCollider(category, label, x, z, r, heightAboveGround, blocksCamera, explicitTopY));
}

function addSegment(
  category: ColliderCategory,
  label: string,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  r: number,
  heightAboveGround: number,
  blocksCamera: boolean
): void {
  ALL_COLLIDERS.push(makeSegmentCollider(category, label, ax, az, bx, bz, r, heightAboveGround, blocksCamera));
}

function addObb(
  category: ColliderCategory,
  label: string,
  x: number,
  z: number,
  halfW: number,
  halfD: number,
  yaw: number,
  heightAboveGround: number,
  blocksCamera: boolean,
  explicitTopY?: number
): void {
  ALL_COLLIDERS.push(makeObbCollider(category, label, x, z, halfW, halfD, yaw, heightAboveGround, blocksCamera, explicitTopY));
}

function cellKey(cx: number, cz: number): number {
  return (cx + 2048) * 4096 + (cz + 2048);
}

function insertIntoSpatialGrid(idx: number, col: StaticCollider): void {
  const minCx = Math.floor(col.minX / GRID_CELL_SIZE);
  const maxCx = Math.floor(col.maxX / GRID_CELL_SIZE);
  const minCz = Math.floor(col.minZ / GRID_CELL_SIZE);
  const maxCz = Math.floor(col.maxZ / GRID_CELL_SIZE);
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const key = cellKey(cx, cz);
      let bucket = SPATIAL_GRID.get(key);
      if (!bucket) {
        bucket = [];
        SPATIAL_GRID.set(key, bucket);
      }
      bucket.push(idx);
    }
  }
}

function removeFromSpatialGrid(idx: number, col: StaticCollider): void {
  const minCx = Math.floor(col.minX / GRID_CELL_SIZE);
  const maxCx = Math.floor(col.maxX / GRID_CELL_SIZE);
  const minCz = Math.floor(col.minZ / GRID_CELL_SIZE);
  const maxCz = Math.floor(col.maxZ / GRID_CELL_SIZE);
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const key = cellKey(cx, cz);
      const bucket = SPATIAL_GRID.get(key);
      if (!bucket) continue;
      for (let b = 0; b < bucket.length; b++) {
        if (bucket[b] === idx) {
          const last = bucket.length - 1;
          bucket[b] = bucket[last];
          bucket.pop();
          break;
        }
      }
      if (bucket.length === 0) {
        SPATIAL_GRID.delete(key);
      }
    }
  }
}

function buildStaticWorldColliders(): ColliderStats {
  // 1. 25 Tree Trunk Circle Colliders (14 inland + 11 coastal)
  for (let i = 0; i < INLAND_TREE_SPECS.length; i++) {
    const t = INLAND_TREE_SPECS[i];
    const r = (t.species === 'oak' ? 0.52 : 0.42) * t.scale;
    addCircle('tree', `inland_tree_${i}`, t.x, t.z, r, 6.2 * t.scale, true);
  }
  for (let i = 0; i < HERO_TREE_SPECS.length; i++) {
    const t = HERO_TREE_SPECS[i];
    const r = (t.species === 'oak' ? 0.52 : 0.42) * t.scale;
    addCircle('tree', `coastal_tree_${i}`, t.x, t.z, r, 6.2 * t.scale, true);
  }

  // 2. Solid Cleaved Boulders (NO flat flagstones!)
  const inlandBoulders = getInlandBoulderTransforms();
  for (let i = 0; i < inlandBoulders.length; i++) {
    const b = inlandBoulders[i];
    const r = Math.max(b.sx, b.sz) * 0.56;
    const heightApprox = b.sy * 0.54 + 0.36 * b.sy;
    const topY = b.y + b.sy * 0.54;
    addCircle('boulder', `inland_boulder_${i}`, b.x, b.z, r, heightApprox, heightApprox > 1.3, topY);
  }
  const coastalBoulders = getCoastalBoulderTransforms();
  for (let i = 0; i < coastalBoulders.length; i++) {
    const b = coastalBoulders[i];
    const r = Math.max(b.sx, b.sz) * 0.56;
    const heightApprox = b.sy * 0.52 + 0.34 * b.sy;
    const topY = b.y + b.sy * 0.52;
    addCircle('boulder', `coastal_boulder_${i}`, b.x, b.z, r, heightApprox, heightApprox > 1.3, topY);
  }

  // 3. Megaliths & Ruins
  // 3A. Monumental Dolmen (WORLD_LANDMARKS.spectralBreach, rotated 0.58 rad)
  const breach = WORLD_LANDMARKS.spectralBreach;
  const [dLx, dLz] = localToWorld(breach.x, breach.z, DOLMEN_ROTATION_Y, -1.44, -0.06);
  addCircle('megalith', 'dolmen_orthostat_left', dLx, dLz, 0.64, 2.6, true);
  const [dRx, dRz] = localToWorld(breach.x, breach.z, DOLMEN_ROTATION_Y, 1.48, 0.08);
  addCircle('megalith', 'dolmen_orthostat_right', dRx, dRz, 0.66, 2.9, true);
  const [dBx, dBz] = localToWorld(breach.x, breach.z, DOLMEN_ROTATION_Y, -0.06, -1.52);
  addObb('megalith', 'dolmen_backstone', dBx, dBz, 1.05, 0.42, DOLMEN_ROTATION_Y + 0.12, 1.45, true);
  for (let i = 0; i < DOLMEN_OFFERING_SPECS.length; i++) {
    const spec = DOLMEN_OFFERING_SPECS[i];
    const tf = DOLMEN_OFFERING_TRANSFORMS[i];
    const [ox, oz] = localToWorld(breach.x, breach.z, DOLMEN_ROTATION_Y, tf.pos[0], tf.pos[2]);
    const r = Math.max(spec.rx, spec.rz) * 0.72;
    addCircle('megalith', `dolmen_offering_${i}`, ox, oz, r, spec.ry * 1.45, spec.ry * 1.8 > 1.3);
  }

  // 3B. Barrow Tumulus (turf mound r=5.0m keeps eastern portal (-10.8, 54.5) open!), portal orthostats, 8 standing stones, trilithon
  const barrow = WORLD_LANDMARKS.barrowTumulus;
  addCircle('megalith', 'barrow_mound', barrow.x, barrow.z, 5.0, 3.35, true);
  addCircle('megalith', 'barrow_portal_north', barrow.x + 5.15, barrow.z - 1.08, 0.46, 2.1, true);
  addCircle('megalith', 'barrow_portal_south', barrow.x + 5.15, barrow.z + 1.08, 0.46, 2.1, true);
  for (let i = 0; i < BARROW_STANDING_STONES.length; i++) {
    const st = BARROW_STANDING_STONES[i];
    addCircle(
      'megalith',
      `barrow_stone_${i}`,
      barrow.x + st.dx,
      barrow.z + st.dz,
      Math.max(st.rx, st.rz) * 0.85,
      st.h,
      true
    );
  }
  for (let s = 0; s < 2; s++) {
    const side = s === 0 ? -1 : 1;
    const [plx, plz] = localToWorld(0, 0, BARROW_TRILITHON.rotationY, side * BARROW_TRILITHON.pillarOffsetX, 0);
    addCircle(
      'megalith',
      `barrow_trilithon_${s}`,
      barrow.x + BARROW_TRILITHON.triX + plx,
      barrow.z + BARROW_TRILITHON.triZ + plz,
      BARROW_TRILITHON.pillarRadius,
      BARROW_TRILITHON.height,
      true
    );
  }

  // 3C. Runic Menhir
  addCircle('megalith', 'menhir', WORLD_LANDMARKS.menhir.x, WORLD_LANDMARKS.menhir.z, 1.25, 5.6, true);

  // 3D. Ruined Chapel Perimeter Walls (front doorway open!) & Altar
  const cc = WORLD_LANDMARKS.chapelCenter;
  const chapelWalls: Array<{ label: string; lx: number; lz: number; hw: number; hd: number }> = [
    { label: 'chapel_wall_left', lx: -2.04, lz: 0, hw: 0.21, hd: 3.3 },
    { label: 'chapel_wall_right', lx: 2.04, lz: 0, hw: 0.21, hd: 3.3 },
    { label: 'chapel_wall_back', lx: 0, lz: -3.09, hw: 2.25, hd: 0.21 },
    { label: 'chapel_wall_front_left', lx: -1.55, lz: 3.09, hw: 0.7, hd: 0.21 },
    { label: 'chapel_wall_front_right', lx: 1.55, lz: 3.09, hw: 0.7, hd: 0.21 },
  ];
  for (const cw of chapelWalls) {
    const [wx, wz] = localToWorld(cc.x, cc.z, CHAPEL_FACING_YAW, cw.lx, cw.lz);
    addObb('megalith', cw.label, wx, wz, cw.hw, cw.hd, CHAPEL_FACING_YAW, 3.4, true);
  }
  addCircle('megalith', 'chapel_altar', WORLD_LANDMARKS.chapelAltar.x, WORLD_LANDMARKS.chapelAltar.z, 0.72, 1.15, false);

  // 3E. All Lore Steles (5 V10 + 5 V11 Finistère)
  for (let i = 0; i < LORE_STELES.length; i++) {
    const st = LORE_STELES[i];
    addCircle('megalith', st.id, st.x, st.z, 0.45, 1.4, false);
  }

  // 3E2. V13 Wayside Cursed Stones & Miniature Dolmens (8 static megalith colliders)
  for (let i = 0; i < WAYSIDE_SITES.length; i++) {
    const site = WAYSIDE_SITES[i];
    const r = site.kind === 'petit_dolmen' ? 1.45 : 0.95;
    const height = site.kind === 'petit_dolmen' ? 2.4 : 3.1;
    addCircle('megalith', `wayside_${site.id}`, site.x, site.z, r, height, true);
  }

  // 3F. V11 Finistère Permanent Landmarks
  // Mont Saint-Michel de Brasparts hollow 5-wall chapel (open SW doorway toward Calvaire) & altar
  const bc = WORLD_LANDMARKS.braspartsChapel;
  const braspartsWalls: ReadonlyArray<{ label: string; lx: number; lz: number; hw: number; hd: number }> = [
    { label: 'brasparts_wall_left', lx: -2.6, lz: 0, hw: 0.24, hd: 3.65 },
    { label: 'brasparts_wall_right', lx: 2.6, lz: 0, hw: 0.24, hd: 3.65 },
    { label: 'brasparts_wall_back', lx: 0, lz: -3.43, hw: 2.84, hd: 0.24 },
    { label: 'brasparts_wall_front_left', lx: -1.87, lz: 3.43, hw: 0.97, hd: 0.24 },
    { label: 'brasparts_wall_front_right', lx: 1.87, lz: 3.43, hw: 0.97, hd: 0.24 },
  ];
  for (const bw of braspartsWalls) {
    const [wx, wz] = localToWorld(bc.x, bc.z, BRASPARTS_CHAPEL_FACING_YAW, bw.lx, bw.lz);
    addObb('megalith', bw.label, wx, wz, bw.hw, bw.hd, BRASPARTS_CHAPEL_FACING_YAW, 3.8, true);
  }
  const [bAltarX, bAltarZ] = localToWorld(bc.x, bc.z, BRASPARTS_CHAPEL_FACING_YAW, 0, -2.15);
  addCircle('megalith', 'brasparts_altar', bAltarX, bAltarZ, 0.78, 1.2, false);
  addCircle('prop', 'npc_hermit_ronan', BRASPARTS_HERMIT_WORLD.x, BRASPARTS_HERMIT_WORLD.z, 0.65, 1.8, false);

  // Pointe de Pen-Hir lookout memorial cross & cliff parapet segments
  addCircle('megalith', 'pen_hir_memorial_cross', PEN_HIR_CROSS_POS.x, PEN_HIR_CROSS_POS.z, 1.1, 5.5, true);

  // Roc'h Ruz summit quartz cairn shrine
  addCircle('megalith', 'roch_ruz_cairn', ROCH_RUZ_CAIRN_POS.x, ROCH_RUZ_CAIRN_POS.z, 1.35, 3.4, true);

  // Yeun Elez Youdig islet standing stone ring pillars
  for (let i = 0; i < YEUN_ISLET_RING_STONES.length; i++) {
    const st = YEUN_ISLET_RING_STONES[i];
    addCircle(
      'megalith',
      `yeun_ring_stone_${i}`,
      WORLD_LANDMARKS.yeunIslet.x + st.dx,
      WORLD_LANDMARKS.yeunIslet.z + st.dz,
      Math.max(st.rx, st.rz) * 0.85,
      st.h,
      true
    );
  }

  // 4. Buildings & Solid Props
  // 4A. Enterable Tavern "L'Ancre d'Ys" (COTTAGE_WEST hollow perimeter leaving 1.70m doorway open at lx ∈ [-0.85, +0.85], lz = +3.89)
  const tavernWalls: ReadonlyArray<{ label: string; lx: number; lz: number; hw: number; hd: number }> = [
    { label: 'tavern_wall_left', lx: -2.99, lz: 0, hw: 0.22, hd: 4.10 },
    { label: 'tavern_wall_right', lx: 2.99, lz: 0, hw: 0.22, hd: 4.10 },
    { label: 'tavern_wall_back', lx: 0, lz: -3.89, hw: 3.20, hd: 0.22 },
    { label: 'tavern_wall_front_left', lx: -2.025, lz: 3.89, hw: 1.175, hd: 0.22 },
    { label: 'tavern_wall_front_right', lx: 2.025, lz: 3.89, hw: 1.175, hd: 0.22 },
  ];
  for (const tw of tavernWalls) {
    const [wx, wz] = localToWorld(COTTAGE_WEST.x, COTTAGE_WEST.z, COTTAGE_WEST.rotationY, tw.lx, tw.lz);
    addObb('prop', tw.label, wx, wz, tw.hw, tw.hd, COTTAGE_WEST.rotationY, 3.8, true, 9.2 + 3.8);
  }
  const [tfx, tfz] = localToWorld(COTTAGE_WEST.x, COTTAGE_WEST.z, COTTAGE_WEST.rotationY, 0, -3.35);
  addObb('prop', 'tavern_fireplace', tfx, tfz, 1.15, 0.52, COTTAGE_WEST.rotationY, 2.8, false, 9.2 + 2.8);
  const [tbx, tbz] = localToWorld(
    COTTAGE_WEST.x,
    COTTAGE_WEST.z,
    COTTAGE_WEST.rotationY,
    TAVERN_CHART_TABLE_LOCAL.lx,
    TAVERN_CHART_TABLE_LOCAL.lz
  );
  addObb('prop', 'tavern_chart_table', tbx, tbz, 0.72, 0.52, COTTAGE_WEST.rotationY, 1.1, false, 9.2 + 1.1);
  const [tbarx, tbarz] = localToWorld(
    COTTAGE_WEST.x,
    COTTAGE_WEST.z,
    COTTAGE_WEST.rotationY,
    TAVERN_BAR_COUNTER_LOCAL.lx,
    TAVERN_BAR_COUNTER_LOCAL.lz
  );
  addObb('prop', 'tavern_bar_counter', tbarx, tbarz, 0.55, 1.15, COTTAGE_WEST.rotationY, 1.2, false, 9.2 + 1.2);
  addCircle('prop', 'tavern_patron_sailor', TAVERN_PATRON_SAILOR_WORLD.x, TAVERN_PATRON_SAILOR_WORLD.z, 0.52, 1.4, false, 9.2 + 1.4);
  addCircle('prop', 'tavern_patron_keeper', TAVERN_PATRON_KEEPER_WORLD.x, TAVERN_PATRON_KEEPER_WORLD.z, 0.55, 1.8, false, 9.2 + 1.8);
  addObb(
    'prop',
    'tavern_bounty_board',
    TAVERN_BOUNTY_BOARD_WORLD.x,
    TAVERN_BOUNTY_BOARD_WORLD.z,
    0.14,
    0.62,
    COTTAGE_WEST.rotationY,
    2.3,
    false,
    9.2 + 2.3
  );

  addObb('prop', 'cottage_east', COTTAGE_EAST.x, COTTAGE_EAST.z, COTTAGE_EAST.width * 0.5, COTTAGE_EAST.depth * 0.5, COTTAGE_EAST.rotationY, 5.8, true);
  addObb('prop', 'barn_southwest', BARN_SOUTHWEST.x, BARN_SOUTHWEST.z, BARN_SOUTHWEST.width * 0.5, BARN_SOUTHWEST.depth * 0.5, BARN_SOUTHWEST.rotationY, 5.2, true);
  addCircle('prop', 'hamlet_hearth', WORLD_LANDMARKS.hamletHearth.x, WORLD_LANDMARKS.hamletHearth.z, 1.25, 1.4, false);
  addCircle('prop', 'village_well', VILLAGE_WELL.x, VILLAGE_WELL.z, 1.35, 2.8, true);
  addCircle('prop', 'peasant_cart', PEASANT_CART.x, PEASANT_CART.z, 1.65, 1.35, false);
  addCircle('prop', 'hamlet_signpost', WORLD_LANDMARKS.hamletSignpost.x, WORLD_LANDMARKS.hamletSignpost.z, 0.45, 2.8, false);
  addCircle('prop', 'calvaire', CALVAIRE_POS.x, CALVAIRE_POS.z, 0.85, 3.0, true);
  for (let i = 0; i < DISCOVERABLE_CALVAIRES.length; i++) {
    const cal = DISCOVERABLE_CALVAIRES[i];
    addCircle('prop', cal.id, cal.x, cal.z, 0.9, 3.4, true);
  }
  addObb('prop', 'shipwreck', SHIPWRECK_POS.x, SHIPWRECK_POS.z, 1.15, 2.15, SHIPWRECK_POS.rotationY, 1.35, false);
  addCircle('prop', 'npc_yann', WORLD_LANDMARKS.yannPos.x, WORLD_LANDMARKS.yannPos.z, 0.72, 1.9, false);
  addCircle('prop', 'yann_chart_barrel', WORLD_LANDMARKS.yannPos.x + 0.84, WORLD_LANDMARKS.yannPos.z + 0.44, 0.55, 1.1, false);
  addCircle('prop', 'npc_katell', WORLD_LANDMARKS.katellPos.x, WORLD_LANDMARKS.katellPos.z, 0.72, 1.75, false);
  addObb(
    'prop',
    'katell_herb_rack',
    WORLD_LANDMARKS.katellPos.x + 1.05,
    WORLD_LANDMARKS.katellPos.z - 0.62,
    0.66,
    0.28,
    -0.42,
    1.45,
    false
  );

  // 5. Dry-Stone Muret Wall Runs & V11 Summit Watch-Walls (2D capsule segments, r = 0.42m)
  let muretSegCount = 0;
  const registerMuretRuns = (
    prefix: string,
    runs: ReadonlyArray<ReadonlyArray<readonly [number, number]>>,
    wallHeight = 0.95,
    blocksCamera = false
  ) => {
    for (let r = 0; r < runs.length; r++) {
      const pts = runs[r];
      for (let i = 0; i < pts.length - 1; i++) {
        addSegment(
          'muret',
          `${prefix}_${r}_${i}`,
          pts[i][0],
          pts[i][1],
          pts[i + 1][0],
          pts[i + 1][1],
          0.42,
          wallHeight,
          blocksCamera
        );
        muretSegCount++;
      }
    }
  };
  registerMuretRuns('inland_muret', INLAND_MURET_RUNS);
  registerMuretRuns('coastal_muret', COASTAL_MURET_RUNS);
  registerMuretRuns('roch_ruz_wall', ROCH_RUZ_WALL_RUNS, 1.35, false);

  // 6. Bridge Stone Parapets & Pen-Hir Coastal Parapet Segments
  const bridgeTopY = (BRIDGES[0]?.deckY ?? 8.2) + 1.48;
  addObb('parapet', 'bridge_parapet_west', (-6.95 + -6.12) * 0.5, (68.85 + 77.55) * 0.5, (6.95 - 6.12) * 0.5, (77.55 - 68.85) * 0.5, 0, 1.2, true, bridgeTopY);
  addObb('parapet', 'bridge_parapet_east', (-1.88 + -1.05) * 0.5, (68.85 + 77.55) * 0.5, (1.88 - 1.05) * 0.5, (77.55 - 68.85) * 0.5, 0, 1.2, true, bridgeTopY);
  for (let r = 0; r < PEN_HIR_PARAPET_RUNS.length; r++) {
    const pts = PEN_HIR_PARAPET_RUNS[r];
    for (let i = 0; i < pts.length - 1; i++) {
      addSegment(
        'parapet',
        `pen_hir_parapet_${r}_${i}`,
        pts[i][0],
        pts[i][1],
        pts[i + 1][0],
        pts[i + 1][1],
        0.45,
        1.15,
        false
      );
    }
  }

  // Populate static spatial hash grid
  for (let i = 0; i < ALL_COLLIDERS.length; i++) {
    const col = ALL_COLLIDERS[i];
    if (col) insertIntoSpatialGrid(i, col);
  }

  let megaliths = 0;
  let props = 0;
  let parapets = 0;
  for (let i = 0; i < ALL_COLLIDERS.length; i++) {
    const col = ALL_COLLIDERS[i];
    if (!col) continue;
    if (col.category === 'megalith') megaliths++;
    else if (col.category === 'prop') props++;
    else if (col.category === 'parapet') parapets++;
  }

  return {
    trees: INLAND_TREE_SPECS.length + HERO_TREE_SPECS.length,
    inlandBoulders: inlandBoulders.length,
    coastalBoulders: coastalBoulders.length,
    muretSegments: muretSegCount,
    muretRuns: INLAND_MURET_RUNS.length + COASTAL_MURET_RUNS.length + ROCH_RUZ_WALL_RUNS.length,
    megaliths,
    props,
    parapets,
    total: ALL_COLLIDERS.length,
  };
}

export const COLLIDER_STATS: ColliderStats = buildStaticWorldColliders();
export const WORLD_COLLIDERS: ReadonlyArray<StaticCollider | null> = ALL_COLLIDERS;

// ============================================================================
// DYNAMIC CHUNK COLLIDER POOL (zero-alloc on queries, slot reuse on eviction)
// ============================================================================

let VISITED_STAMPS = new Int32Array(Math.max(1, ALL_COLLIDERS.length));
let currentQueryStamp = 1;

function ensureStampCapacity(needed: number): void {
  if (needed <= VISITED_STAMPS.length) return;
  let nextLen = VISITED_STAMPS.length * 2;
  while (nextLen < needed) nextLen *= 2;
  const grown = new Int32Array(nextLen);
  grown.set(VISITED_STAMPS);
  VISITED_STAMPS = grown;
}

function buildDynamicCollider(spec: DynamicColliderSpec): StaticCollider {
  if (spec.kind === 'circle') {
    return makeCircleCollider(
      spec.category,
      spec.label,
      spec.x,
      spec.z,
      spec.r,
      spec.heightAboveGround,
      spec.blocksCamera,
      spec.explicitTopY
    );
  }
  if (spec.kind === 'segment') {
    return makeSegmentCollider(
      spec.category,
      spec.label,
      spec.ax,
      spec.az,
      spec.bx,
      spec.bz,
      spec.r,
      spec.heightAboveGround,
      spec.blocksCamera,
      spec.explicitTopY
    );
  }
  return makeObbCollider(
    spec.category,
    spec.label,
    spec.x,
    spec.z,
    spec.halfW,
    spec.halfD,
    spec.yaw,
    spec.heightAboveGround,
    spec.blocksCamera,
    spec.explicitTopY
  );
}

/**
 * Registers dynamic colliders for a streamed chunk (idempotent if chunkKey already loaded).
 */
export function registerChunkColliders(
  chunkKey: string,
  specs: ReadonlyArray<DynamicColliderSpec>
): void {
  if (CHUNK_COLLIDER_SLOTS.has(chunkKey)) return;
  const slots: number[] = new Array(specs.length);
  for (let i = 0; i < specs.length; i++) {
    const col = buildDynamicCollider(specs[i]);
    let idx: number;
    if (FREE_SLOTS.length > 0) {
      idx = FREE_SLOTS.pop()!;
      ALL_COLLIDERS[idx] = col;
    } else {
      idx = ALL_COLLIDERS.length;
      ALL_COLLIDERS.push(col);
      ensureStampCapacity(ALL_COLLIDERS.length);
    }
    VISITED_STAMPS[idx] = 0;
    insertIntoSpatialGrid(idx, col);
    slots[i] = idx;
    activeDynamicColliderCount++;
  }
  CHUNK_COLLIDER_SLOTS.set(chunkKey, slots);
}

/**
 * Evicts a chunk's dynamic colliders and returns their pool slots for reuse.
 */
export function unregisterChunkColliders(chunkKey: string): void {
  const slots = CHUNK_COLLIDER_SLOTS.get(chunkKey);
  if (!slots) return;
  for (let i = 0; i < slots.length; i++) {
    const idx = slots[i];
    const col = ALL_COLLIDERS[idx];
    if (col) {
      removeFromSpatialGrid(idx, col);
      ALL_COLLIDERS[idx] = null;
      FREE_SLOTS.push(idx);
      activeDynamicColliderCount--;
    }
  }
  CHUNK_COLLIDER_SLOTS.delete(chunkKey);
}

export function getActiveDynamicColliderCount(): number {
  return activeDynamicColliderCount;
}

// ============================================================================
// ZERO-ALLOCATION MTV DEPENETRATION & SMOOTH TANGENTIAL SLIDING SOLVER
// ============================================================================

const scratchPos = { x: 0, z: 0 };

function nextStamp(): number {
  currentQueryStamp++;
  if (currentQueryStamp >= 0x7fffffff) {
    VISITED_STAMPS.fill(0);
    currentQueryStamp = 1;
  }
  return currentQueryStamp;
}

function depenetratePointAgainstCollider(
  col: StaticCollider,
  radius: number
): boolean {
  let px = scratchPos.x;
  let pz = scratchPos.z;

  if (col.kind === 'circle') {
    const dx = px - col.x;
    const dz = pz - col.z;
    const minDist = col.r + radius;
    const distSq = dx * dx + dz * dz;
    if (distSq >= minDist * minDist) return false;
    const dist = Math.sqrt(distSq);
    if (dist > 1e-6) {
      const push = minDist - dist;
      scratchPos.x = px + (dx / dist) * push;
      scratchPos.z = pz + (dz / dist) * push;
    } else {
      scratchPos.x = px + minDist;
    }
    return true;
  }

  if (col.kind === 'segment') {
    const abx = col.bx - col.ax;
    const abz = col.bz - col.az;
    const lenSq = abx * abx + abz * abz;
    let t = 0;
    if (lenSq > 1e-6) {
      t = ((px - col.ax) * abx + (pz - col.az) * abz) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }
    const cx = col.ax + abx * t;
    const cz = col.az + abz * t;
    const dx = px - cx;
    const dz = pz - cz;
    const minDist = col.r + radius;
    const distSq = dx * dx + dz * dz;
    if (distSq >= minDist * minDist) return false;
    const dist = Math.sqrt(distSq);
    if (dist > 1e-6) {
      const push = minDist - dist;
      scratchPos.x = px + (dx / dist) * push;
      scratchPos.z = pz + (dz / dist) * push;
    } else {
      const segLen = Math.sqrt(lenSq) || 1;
      scratchPos.x = px + (-abz / segLen) * minDist;
      scratchPos.z = pz + (abx / segLen) * minDist;
    }
    return true;
  }

  // OBB (handles rotated cottages/barn/chapel/rack/shipwreck AND axis-aligned bridge parapets)
  const dx = px - col.x;
  const dz = pz - col.z;
  const lx = dx * col.cos - dz * col.sin;
  const lz = dx * col.sin + dz * col.cos;

  let clx = lx;
  if (clx < -col.halfW) clx = -col.halfW;
  else if (clx > col.halfW) clx = col.halfW;

  let clz = lz;
  if (clz < -col.halfD) clz = -col.halfD;
  else if (clz > col.halfD) clz = col.halfD;

  const dlx = lx - clx;
  const dlz = lz - clz;
  const distSq = dlx * dlx + dlz * dlz;

  if (distSq > 1e-9) {
    if (distSq >= radius * radius) return false;
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    const nlx = dlx / dist;
    const nlz = dlz / dist;
    // Rotate normal back from OBB local frame to world (+Y yaw inverse)
    scratchPos.x = px + (nlx * col.cos + nlz * col.sin) * push;
    scratchPos.z = pz + (-nlx * col.sin + nlz * col.cos) * push;
    return true;
  }

  // Point center is strictly inside the box: push out through nearest face
  const penX = col.halfW - Math.abs(lx) + radius;
  const penZ = col.halfD - Math.abs(lz) + radius;
  let nlx = 0;
  let nlz = 0;
  let push = 0;
  if (penX < penZ) {
    nlx = lx >= 0 ? 1 : -1;
    push = penX;
  } else {
    nlz = lz >= 0 ? 1 : -1;
    push = penZ;
  }
  scratchPos.x = px + (nlx * col.cos + nlz * col.sin) * push;
  scratchPos.z = pz + (-nlx * col.sin + nlz * col.cos) * push;
  return true;
}

function depenetrateAgainstWorld(radius: number): boolean {
  let anyHit = false;
  for (let iter = 0; iter < DEPEN_ITERATIONS; iter++) {
    let hitThisPass = false;
    const stamp = nextStamp();
    const minCx = Math.floor((scratchPos.x - radius - 0.5) / GRID_CELL_SIZE);
    const maxCx = Math.floor((scratchPos.x + radius + 0.5) / GRID_CELL_SIZE);
    const minCz = Math.floor((scratchPos.z - radius - 0.5) / GRID_CELL_SIZE);
    const maxCz = Math.floor((scratchPos.z + radius + 0.5) / GRID_CELL_SIZE);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = SPATIAL_GRID.get(cellKey(cx, cz));
        if (!bucket) continue;
        for (let b = 0; b < bucket.length; b++) {
          const idx = bucket[b];
          if (VISITED_STAMPS[idx] === stamp) continue;
          VISITED_STAMPS[idx] = stamp;
          const col = ALL_COLLIDERS[idx];
          if (!col) continue;
          if (depenetratePointAgainstCollider(col, radius)) {
            hitThisPass = true;
            anyHit = true;
          }
        }
      }
    }
    if (!hitThisPass) break;
  }
  return anyHit;
}

function clampWorldBounds(): boolean {
  let clamped = false;
  if (scratchPos.x < -548) {
    scratchPos.x = -548;
    clamped = true;
  } else if (scratchPos.x > 708) {
    scratchPos.x = 708;
    clamped = true;
  }
  if (scratchPos.z < -308) {
    scratchPos.z = -308;
    clamped = true;
  } else if (scratchPos.z > 948) {
    scratchPos.z = 948;
    clamped = true;
  }
  return clamped;
}

function isTerrainStepAllowed(
  prevX: number,
  prevZ: number,
  prevH: number,
  prevOnStructure: boolean,
  nx: number,
  nz: number
): boolean {
  const next = getWalkableHeight(nx, nz);
  const nextOnStructure = next.onPier || next.onBridge;

  // Prevent walking into deep Atlantic water across the entire Finistère map unless on a pier/bridge
  if (!nextOnStructure && next.height < 0.15) return false;

  // Yeun Elez submerged peat bog: forces player onto oak causeways or dry islet
  if (!nextOnStructure && isInsideYeunBasin(nx, nz) && next.height < YEUN_WATER_LEVEL - 0.12) {
    return false;
  }

  // Keep player on bridge or mossy banks rather than wading waist-deep into the V10 creek
  if (!next.onBridge && nx >= -48 && nx <= 48 && nz > 64 && nz < 82) {
    const creekDist = Math.abs(nz - getCreekCenterZ(nx));
    if (creekDist < 2.05 && next.height < 6.85) return false;
  }

  // Natural slope blocking (replaces old 16.5m cap so trails & ridges climb smoothly to 92m summits)
  const inV10Cove = nz <= 35 && nx >= -50 && nx <= 48;
  const maxSlope = inV10Cove ? 1.65 : 1.45;
  const stepDist = Math.hypot(nx - prevX, nz - prevZ);
  if (!nextOnStructure && !prevOnStructure && stepDist > 0.001) {
    const slope = (next.height - prevH) / stepDist;
    if (slope > maxSlope) return false;
  } else if (Math.abs(next.height - prevH) > 1.35) {
    return false;
  }

  return true;
}

export function isPointInsideAnyCollider(
  x: number,
  z: number,
  radius = PLAYER_RADIUS
): StaticCollider | null {
  const stamp = nextStamp();
  const minCx = Math.floor((x - radius - 0.5) / GRID_CELL_SIZE);
  const maxCx = Math.floor((x + radius + 0.5) / GRID_CELL_SIZE);
  const minCz = Math.floor((z - radius - 0.5) / GRID_CELL_SIZE);
  const maxCz = Math.floor((z + radius + 0.5) / GRID_CELL_SIZE);

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const bucket = SPATIAL_GRID.get(cellKey(cx, cz));
      if (!bucket) continue;
      for (let b = 0; b < bucket.length; b++) {
        const idx = bucket[b];
        if (VISITED_STAMPS[idx] === stamp) continue;
        VISITED_STAMPS[idx] = stamp;
        const col = ALL_COLLIDERS[idx];
        if (!col) continue;
        scratchPos.x = x;
        scratchPos.z = z;
        if (depenetratePointAgainstCollider(col, radius)) {
          return col;
        }
      }
    }
  }
  return null;
}

/**
 * Resolves player horizontal movement with sub-stepping (>0.25m, zero tunneling),
 * 3-iteration MTV depenetration against the 4m spatial hash grid, smooth tangential
 * sliding, and terrain/water/cliff constraints. Writes directly into `out` (zero allocs).
 */
export function resolvePlayerMovement(
  curX: number,
  curZ: number,
  deltaX: number,
  deltaZ: number,
  out: MoveResult
): MoveResult {
  let x = curX;
  let z = curZ;
  let walk = getWalkableHeight(x, z);
  let onStructure = walk.onPier || walk.onBridge;
  let blocked = false;

  const totalDist = Math.hypot(deltaX, deltaZ);
  if (totalDist < 1e-6) {
    out.x = x;
    out.y = walk.height;
    out.z = z;
    out.blocked = false;
    out.onStructure = onStructure;
    out.onPier = walk.onPier;
    out.onBridge = walk.onBridge;
    out.pierId = walk.pierId;
    return out;
  }

  const steps = Math.max(1, Math.ceil(totalDist / SUBSTEP_MAX));
  const sx = deltaX / steps;
  const sz = deltaZ / steps;

  for (let i = 0; i < steps; i++) {
    const prevX = x;
    const prevZ = z;
    const prevH = walk.height;
    const prevStruct = onStructure;

    scratchPos.x = prevX + sx;
    scratchPos.z = prevZ + sz;

    if (clampWorldBounds()) blocked = true;
    if (depenetrateAgainstWorld(PLAYER_RADIUS)) blocked = true;
    if (clampWorldBounds()) blocked = true;

    if (isTerrainStepAllowed(prevX, prevZ, prevH, prevStruct, scratchPos.x, scratchPos.z)) {
      x = scratchPos.x;
      z = scratchPos.z;
    } else {
      blocked = true;
      // Smooth axis fallback when blocked by cliff/water/creek edge
      let slid = false;
      scratchPos.x = prevX + sx;
      scratchPos.z = prevZ;
      clampWorldBounds();
      depenetrateAgainstWorld(PLAYER_RADIUS);
      clampWorldBounds();
      if (isTerrainStepAllowed(prevX, prevZ, prevH, prevStruct, scratchPos.x, scratchPos.z)) {
        x = scratchPos.x;
        z = scratchPos.z;
        slid = true;
      }

      if (!slid) {
        scratchPos.x = prevX;
        scratchPos.z = prevZ + sz;
        clampWorldBounds();
        depenetrateAgainstWorld(PLAYER_RADIUS);
        clampWorldBounds();
        if (isTerrainStepAllowed(prevX, prevZ, prevH, prevStruct, scratchPos.x, scratchPos.z)) {
          x = scratchPos.x;
          z = scratchPos.z;
        }
      }
    }

    walk = getWalkableHeight(x, z);
    onStructure = walk.onPier || walk.onBridge;
  }

  out.x = x;
  out.y = walk.height;
  out.z = z;
  out.blocked = blocked;
  out.onStructure = onStructure;
  out.onPier = walk.onPier;
  out.onBridge = walk.onBridge;
  out.pierId = walk.pierId;
  return out;
}

// ============================================================================
// ZERO-ALLOCATION TPS CAMERA SPRING-ARM COLLISION SOLVER
// ============================================================================

function rayCircle2D(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  cx: number,
  cz: number,
  r: number
): number {
  const fx = ox - cx;
  const fz = oz - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-8) return 2;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - r * r;
  if (c <= 0) return 0; // ray origin already inside expanded circle
  const disc = b * b - 4 * a * c;
  if (disc < 0) return 2;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : 2;
}

function rayObb2D(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  col: ObbCollider,
  pad: number
): number {
  const relOx = ox - col.x;
  const relOz = oz - col.z;
  const lOx = relOx * col.cos - relOz * col.sin;
  const lOz = relOx * col.sin + relOz * col.cos;
  const lDx = dx * col.cos - dz * col.sin;
  const lDz = dx * col.sin + dz * col.cos;
  const hw = col.halfW + pad;
  const hd = col.halfD + pad;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(lDx) < 1e-8) {
    if (lOx < -hw || lOx > hw) return 2;
  } else {
    let t1 = (-hw - lOx) / lDx;
    let t2 = (hw - lOx) / lDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return 2;
  }

  if (Math.abs(lDz) < 1e-8) {
    if (lOz < -hd || lOz > hd) return 2;
  } else {
    let t1 = (-hd - lOz) / lDz;
    let t2 = (hd - lOz) / lDz;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return 2;
  }

  return tMin;
}

/**
 * Probes terrain height, walkable decks, buildings, chapel walls, bridge parapets,
 * large boulders (height > 1.3m), and thick tree trunks along the camera spring arm.
 * Writes unobstructed camera coordinates directly into `outVec` (zero allocs).
 */
export function resolveCameraSpringArm(
  anchorX: number,
  anchorY: number,
  anchorZ: number,
  desiredX: number,
  desiredY: number,
  desiredZ: number,
  outVec: { x: number; y: number; z: number }
): { x: number; y: number; z: number } {
  const dx = desiredX - anchorX;
  const dy = desiredY - anchorY;
  const dz = desiredZ - anchorZ;
  const rayLen = Math.hypot(dx, dy, dz);

  if (rayLen < 0.05) {
    outVec.x = desiredX;
    outVec.y = Math.max(desiredY, getTerrainHeight(desiredX, desiredZ) + 0.72, 0.85);
    outVec.z = desiredZ;
    return outVec;
  }

  const minT = Math.min(1, 0.85 / rayLen);
  let bestT = 1.0;

  // 1. Ray-cast against spatial hash grid colliders that block the camera
  const stamp = nextStamp();
  const minCx = Math.floor((Math.min(anchorX, desiredX) - CAMERA_PADDING - 0.6) / GRID_CELL_SIZE);
  const maxCx = Math.floor((Math.max(anchorX, desiredX) + CAMERA_PADDING + 0.6) / GRID_CELL_SIZE);
  const minCz = Math.floor((Math.min(anchorZ, desiredZ) - CAMERA_PADDING - 0.6) / GRID_CELL_SIZE);
  const maxCz = Math.floor((Math.max(anchorZ, desiredZ) + CAMERA_PADDING + 0.6) / GRID_CELL_SIZE);

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const bucket = SPATIAL_GRID.get(cellKey(cx, cz));
      if (!bucket) continue;
      for (let b = 0; b < bucket.length; b++) {
        const idx = bucket[b];
        if (VISITED_STAMPS[idx] === stamp) continue;
        VISITED_STAMPS[idx] = stamp;

        const col = ALL_COLLIDERS[idx];
        if (!col || !col.blocksCamera) continue;

        let tHit = 2;
        if (col.kind === 'circle') {
          tHit = rayCircle2D(anchorX, anchorZ, dx, dz, col.x, col.z, col.r + CAMERA_PADDING);
        } else if (col.kind === 'obb') {
          tHit = rayObb2D(anchorX, anchorZ, dx, dz, col, CAMERA_PADDING);
        }

        if (tHit > 0.02 && tHit < bestT) {
          const hitY = anchorY + dy * tHit;
          if (hitY <= col.topY + 0.15) {
            bestT = Math.max(minT, tHit - 0.04);
          }
        }
      }
    }
  }

  // 2. Sample terrain height & walkable structures along the remaining arm
  const samples = 10;
  for (let s = 1; s <= samples; s++) {
    const t = minT + (bestT - minT) * (s / samples);
    const sx = anchorX + dx * t;
    const sz = anchorZ + dz * t;
    const sy = anchorY + dy * t;
    const floorY = Math.max(getTerrainHeight(sx, sz), getWalkableHeight(sx, sz).height, 0.2);
    if (sy < floorY + 0.35 && floorY > anchorY + 0.9) {
      bestT = Math.max(minT, t - 0.05);
      break;
    }
  }

  const rx = anchorX + dx * bestT;
  const rz = anchorZ + dz * bestT;
  const rawRy = anchorY + dy * bestT;
  const groundAtCam = Math.max(getTerrainHeight(rx, rz), getWalkableHeight(rx, rz).height, 0.2);

  outVec.x = rx;
  outVec.y = Math.max(rawRy, groundAtCam + 0.72, 0.85);
  outVec.z = rz;
  return outVec;
}
