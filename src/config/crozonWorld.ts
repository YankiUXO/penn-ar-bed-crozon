export const WATER_LEVEL = 0.0;

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface SeaStackDef {
  x: number;
  z: number;
  radius: number;
  height: number;
  seed: number;
}

export interface PierBox {
  id: 'boarding' | 'chapel';
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  deckY: number;
}

export interface LoreSteleDef {
  id: 'stele_shipwreck' | 'stele_calvaire' | 'stele_menhir';
  title: string;
  summary: string;
  x: number;
  z: number;
}

export const WORLD_LANDMARKS = {
  playerSpawn: { x: -13.5, y: 1.8, z: 22.0 },
  menhir: { x: -24.0, y: 4.9, z: 6.5 },
  spectralBreach: { x: -15.5, y: 2.25, z: 14.2 },
  boardingPierTip: { x: 1.2, y: 0.85, z: 16.5 },
  boatInitialPos: { x: 3.6, y: 0.0, z: 15.0 },
  chapelPierTip: { x: 13.8, y: 0.85, z: -13.2 },
  chapelDockBoatPos: { x: 11.2, y: 0.0, z: -12.0 },
  chapelCenter: { x: 24.5, y: 4.6, z: -21.5 },
  chapelDoor: { x: 22.4, y: 4.55, z: -19.6 },
  chapelAltar: { x: 25.4, y: 4.6, z: -22.3 },
  yannPos: { x: 20.6, y: 4.55, z: -17.6 },
  openSeaGate: { x: -2.0, y: 0.0, z: -42.0 },
} as const;

export const LORE_STELES: LoreSteleDef[] = [
  {
    id: 'stele_shipwreck',
    title: "Épave du Caboteur d'Iroise",
    summary:
      "Sur la membrure noircie par le sel, une marque au couteau relate la nuit où le glas sous-marin d'Ys a éteint les fanaux de Crozon et drossé trois barques contre les écueils.",
    x: -7.6,
    z: 22.4,
  },
  {
    id: 'stele_calvaire',
    title: 'Inscription du Calvaire de Crozon',
    summary:
      "Gravée en breton ancien sur le socle moussu : « Quand le Voile blanchit la grève, garde la lanterne haute et ne réponds jamais à la cloche qui sonne sous la houle. »",
    x: -16.8,
    z: 20.6,
  },
  {
    id: 'stele_menhir',
    title: 'Serment des Gardiens du Voile',
    summary:
      "Pierre d'offrande posée au pied du grand menhir : les anciens druides et moines de Cornouaille y scellèrent le Sonneur Englouti afin qu'il ne franchisse plus la passe du large.",
    x: -21.2,
    z: 8.6,
  },
];

export const PIERS: PierBox[] = [
  {
    id: 'boarding',
    minX: -6.5,
    maxX: 2.0,
    minZ: 15.2,
    maxZ: 18.0,
    deckY: 0.85,
  },
  {
    id: 'chapel',
    minX: 12.6,
    maxX: 18.8,
    minZ: -14.8,
    maxZ: -11.8,
    deckY: 0.85,
  },
];

export const SEA_STACKS: SeaStackDef[] = [
  { x: -12.5, z: -9.5, radius: 3.6, height: 9.5, seed: 1.1 },
  { x: -17.5, z: -22.0, radius: 5.5, height: 15.0, seed: 2.3 },
  { x: 10.5, z: 3.5, radius: 3.2, height: 7.2, seed: 3.7 },
  { x: 30.0, z: 4.0, radius: 4.8, height: 13.0, seed: 4.4 },
  { x: 10.5, z: -38.5, radius: 6.2, height: 16.5, seed: 5.2 },
  { x: -14.5, z: -40.0, radius: 6.5, height: 18.0, seed: 6.8 },
];

// Deterministic smooth pseudo-noise for organic granite crags
function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function smoothNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x: number, z: number): number {
  return (
    smoothNoise(x * 0.08, z * 0.08) * 0.6 +
    smoothNoise(x * 0.18 + 7.1, z * 0.18 - 3.4) * 0.28 +
    smoothNoise(x * 0.38 - 11.2, z * 0.38 + 5.7) * 0.12
  );
}

function gaussian(dx: number, dz: number, rx: number, rz: number): number {
  const u = dx / rx;
  const v = dz / rz;
  return Math.exp(-(u * u + v * v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Analytical terrain heightfield shared between 3D terrain mesh and TPS physics.
 * Water surface is at y = 0.0.
 */
export function getTerrainHeight(x: number, z: number): number {
  // Deep cove basin baseline
  let h = -3.4;

  // 1. Southern pebble beach & cove crescent (walkable launch shore)
  const beach = gaussian(x + 11.0, z - 22.5, 16.5, 8.8);
  h += beach * 5.2;

  // Gentle shore apron extending toward boarding pier
  const pierShore = gaussian(x + 7.5, z - 18.5, 7.5, 5.2);
  h += pierShore * 3.1;

  // 2. Western Menhir bluff (heather & gorse moorland) + walkable ramp from beach
  const menhirPlateau = gaussian(x + 24.5, z - 6.8, 10.5, 10.5);
  h += menhirPlateau * 8.1;

  // Smooth walkable ridge connecting beach (-16, 17) to Menhir bluff (-23, 8)
  const ridge = gaussian(x + 20.5, z - 14.5, 7.2, 8.0);
  h += ridge * 5.1;

  // 3. Chapel Islet (dramatic Breton sea-stack island in the north-east)
  const chapelHill = gaussian(x - 23.0, z + 19.5, 10.5, 9.5);
  h += chapelHill * 7.8;

  // Walkable stone ramp from Chapel Pier (16, -13.5) up to Chapel terrace (21, -17.5)
  const chapelRamp = gaussian(x - 18.2, z + 14.6, 5.0, 4.4);
  h += chapelRamp * 4.7;

  // Flatten top of Chapel terrace slightly for clean building & Yann placement
  const chapelDist = Math.hypot(x - 23.0, z + 19.5);
  if (chapelDist < 7.5) {
    const blend = 1 - smoothstep(4.5, 7.5, chapelDist);
    h = h * (1 - blend) + 4.55 * blend;
  }

  // Flatten top of Menhir clearing slightly for ritual & spectral combat
  const menhirDist = Math.hypot(x + 24.0, z - 6.5);
  if (menhirDist < 6.8) {
    const blend = 1 - smoothstep(4.2, 6.8, menhirDist);
    h = h * (1 - blend) + 4.85 * blend;
  }

  // 4. Outer dramatic granitic cove cliffs (West, South, East amphitheater)
  const westCliff = smoothstep(-29.0, -45.0, x) * smoothstep(-35.0, 12.0, z);
  h += westCliff * 19.0;

  const southCliff = smoothstep(26.0, 42.0, z);
  h += southCliff * 17.5;

  const eastCliff = smoothstep(32.0, 48.0, x) * smoothstep(-32.0, 26.0, z);
  h += eastCliff * 18.0;

  // Subtle organic granite noise (muted on flat terraces & beach so walking feels smooth)
  const flatness =
    Math.max(
      1 - smoothstep(4.5, 8.0, chapelDist),
      1 - smoothstep(4.5, 7.5, menhirDist),
      gaussian(x + 12.0, z - 21.5, 9.0, 5.0) * 0.7
    );
  const n = (fbm(x, z) - 0.48) * 2.1 * (1 - flatness * 0.75);
  h += n;

  // Keep the channel between beach and chapel cleanly navigable by boat
  const channelCut = gaussian(x - 5.5, z - 2.0, 9.5, 16.0);
  h -= channelCut * 1.4;

  return h;
}

/**
 * Returns walkable height including wooden piers.
 */
export function getWalkableHeight(x: number, z: number): {
  height: number;
  onPier: boolean;
  pierId: 'boarding' | 'chapel' | null;
} {
  for (const pier of PIERS) {
    if (x >= pier.minX && x <= pier.maxX && z >= pier.minZ && z <= pier.maxZ) {
      const ground = getTerrainHeight(x, z);
      if (pier.deckY >= ground - 0.15) {
        return { height: pier.deckY, onPier: true, pierId: pier.id };
      }
    }
  }
  return { height: getTerrainHeight(x, z), onPier: false, pierId: null };
}

/**
 * Stylized Breton Atlantic swell wave height (shared by water shader & boat buoyancy).
 */
export function getWaveHeight(x: number, z: number, time: number): number {
  const w1 = Math.sin(x * 0.18 + z * 0.24 + time * 1.65) * 0.28;
  const w2 = Math.cos(x * 0.31 - z * 0.19 + time * 2.2) * 0.14;
  const w3 = Math.sin((x - z) * 0.12 - time * 1.1) * 0.18;
  return WATER_LEVEL + w1 + w2 + w3;
}

/**
 * Coastal wind & current force acting on the boat in the cove channel.
 */
export function getCoastalCurrent(x: number, z: number, time: number): { vx: number; vz: number } {
  // Steady westerly Atlantic breeze pushing slightly east/south into the cove
  const gust = 0.8 + 0.35 * Math.sin(time * 0.45 + z * 0.08);
  const channelFactor = smoothstep(14, -22, z); // stronger swell out toward the channel
  return {
    vx: (0.42 + channelFactor * 0.55) * gust,
    vz: (0.18 + channelFactor * 0.25) * gust,
  };
}

/**
 * Checks if a boat position collides with shallow land, cliffs, sea stacks, or locked open-sea barrier.
 */
export function checkBoatCollision(
  x: number,
  z: number,
  openSeaUnlocked: boolean
): { blocked: boolean; reason?: string; pushX: number; pushZ: number } {
  // World bounds
  if (x < -36 || x > 36 || z > 32) {
    return {
      blocked: true,
      reason: 'Récifs côtiers',
      pushX: x < -36 ? 1 : x > 36 ? -1 : 0,
      pushZ: z > 32 ? -1 : 0,
    };
  }

  // Open sea gate check
  if (!openSeaUnlocked && z < -37.5) {
    return {
      blocked: true,
      reason: 'Passe du Large verrouillée — consultez Yann le Veilleur à la chapelle',
      pushX: 0,
      pushZ: 1.2,
    };
  }

  // Sea stacks
  for (const stack of SEA_STACKS) {
    const dx = x - stack.x;
    const dz = z - stack.z;
    const dist = Math.hypot(dx, dz);
    const minDist = stack.radius + 1.9;
    if (dist < minDist) {
      const nx = dist > 0.001 ? dx / dist : 1;
      const nz = dist > 0.001 ? dz / dist : 0;
      return { blocked: true, reason: 'Écueil granitique', pushX: nx, pushZ: nz };
    }
  }

  // Shallow seabed collision (keep boat off dry land)
  const terrain = getTerrainHeight(x, z);
  if (terrain > -0.35) {
    // Compute gradient to push boat back toward deeper water
    const gx = getTerrainHeight(x + 0.8, z) - getTerrainHeight(x - 0.8, z);
    const gz = getTerrainHeight(x, z + 0.8) - getTerrainHeight(x, z - 0.8);
    const len = Math.hypot(gx, gz) || 1;
    return {
      blocked: true,
      reason: 'Hauts-fonds',
      pushX: -gx / len,
      pushZ: -gz / len,
    };
  }

  return { blocked: false, pushX: 0, pushZ: 0 };
}
