export const WATER_LEVEL = 0.0;
export const CREEK_WATER_LEVEL = 6.75;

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
  id: 'boarding' | 'chapel' | 'creek_bridge';
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  deckY: number;
}

export interface LoreSteleDef {
  id:
    | 'stele_shipwreck'
    | 'stele_calvaire'
    | 'stele_menhir'
    | 'stele_hamlet'
    | 'stele_barrow';
  title: string;
  summary: string;
  x: number;
  z: number;
}

export type WorldRegionId = 'hamlet' | 'creek' | 'barrow' | 'cove' | 'open_sea';

export interface WorldRegionMeta {
  id: WorldRegionId;
  title: string;
  subtitle: string;
}

export const WORLD_REGIONS: Record<WorldRegionId, WorldRegionMeta> = {
  hamlet: {
    id: 'hamlet',
    title: 'Hameau de Ker-Ys',
    subtitle: 'Chaumières de granit & foyer des landes',
  },
  creek: {
    id: 'creek',
    title: 'Pont du Ruisseau de Ker-Ys',
    subtitle: 'Vallon boisé & eaux tourbeuses',
  },
  barrow: {
    id: 'barrow',
    title: 'Tumulus des Landes',
    subtitle: 'Cromlech ancien & sépulture du Voile',
  },
  cove: {
    id: 'cove',
    title: 'Crique de Crozon',
    subtitle: 'Grève battue par le suroît & menhir runique',
  },
  open_sea: {
    id: 'open_sea',
    title: 'Passe du Large',
    subtitle: "Mer d'Iroise & flèches englouties d'Ys",
  },
};

export const WORLD_LANDMARKS = {
  // V8 Inland Countryside Start (Hameau de Ker-Ys -> Creek Bridge -> Barrow -> Overlook -> Cove)
  playerSpawn: { x: -2.0, y: 9.2, z: 100.5 },
  hamletHearth: { x: 2.2, y: 9.2, z: 95.8 },
  katellPos: { x: 4.4, y: 9.2, z: 94.8 },
  hamletSignpost: { x: -4.2, y: 9.2, z: 89.2 },
  creekBridge: { x: -4.0, y: 8.2, z: 73.2 },
  barrowTumulus: { x: -16.5, y: 8.1, z: 54.5 },
  coveOverlook: { x: -10.0, y: 4.8, z: 34.5 },
  coveBeachSpawn: { x: -13.5, y: 1.8, z: 22.0 },

  // Existing Coastal Cove Landmarks (100% unchanged in X, Y, Z!)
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
    id: 'stele_hamlet',
    title: 'Chronique du Hameau de Ker-Ys',
    summary:
      "Gravée sur la borne du village : « Depuis la submersion d'Ys, les pêcheurs de Ker-Ys se sont repliés derrière les landes. Seul Yann veille encore sur la chapelle de l'îlot. »",
    x: -7.2,
    z: 95.6,
  },
  {
    id: 'stele_barrow',
    title: 'Le Tumulus des Anciens',
    summary:
      "Stèle dressée devant le cromlech de granit : ici reposent les premiers guetteurs de Cornouaille, enterrés avec leurs torcs d'or pour retenir les marées de l'Annwn hors des terres.",
    x: -11.5,
    z: 58.0,
  },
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

export const BRIDGES: PierBox[] = [
  {
    id: 'creek_bridge',
    minX: -6.8,
    maxX: -1.2,
    minZ: 69.0,
    maxZ: 77.4,
    deckY: 8.2,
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
 * Analytical curve of the highland Breton brook (Ruisseau de Ker-Ys) running
 * east-west beneath the Stone Arch Bridge at z ~ 73.2.
 * Shared between terrain carving and the animated 3D creek ribbon shader.
 */
export function getCreekCenterZ(x: number): number {
  return 73.2 + Math.sin((x + 4.0) * 0.085) * 3.2;
}

/**
 * Returns the arched stone bridge carriageway surface elevation at world z.
 * Flush with bridge.deckY (8.20m) at both entry ends, cresting gracefully at +0.28m (8.48m) at mid-span.
 */
export function getBridgeDeckY(bridge: PierBox, z: number): number {
  const span = Math.max(0.001, bridge.maxZ - bridge.minZ);
  const u = Math.max(0, Math.min(1, (z - bridge.minZ) / span));
  return bridge.deckY + Math.sin(u * Math.PI) * 0.28;
}

/**
 * Returns 0.0 inland (sheltered hamlet & woods, z >= 75) smoothly transitioning to
 * 1.0 full Atlantic coast (z <= 34) for dynamic soundscape & storm atmosphere blending.
 */
export function getCoastProximity(z: number): number {
  return 1 - smoothstep(34.0, 75.0, z);
}

/**
 * Classifies world (x, z) into one of the 5 discoverable Breton countryside & coastal regions.
 */
export function getWorldRegion(x: number, z: number): WorldRegionId {
  if (z < -30.0) return 'open_sea';
  if (z < 38.0) return 'cove';
  if (z < 66.0) return 'barrow';
  if (z < 83.0) {
    // Creek valley band
    const creekDist = Math.abs(z - getCreekCenterZ(x));
    if (creekDist < 10.5 || z >= 66.0) return 'creek';
  }
  return 'hamlet';
}

/**
 * Analytical terrain heightfield shared between 3D terrain mesh and TPS physics.
 * - Water surface at the Atlantic cove is y = 0.0.
 * - ALL coastal points (z <= 24.0) are preserved bit-for-bit identically to V7!
 * - Inland countryside (z > 24.0 -> 128.0) rises smoothly through the Coastal Pass
 *   & Overlook (y ~ 4.8) -> Barrow Moorland (y ~ 8.1) -> Creek Gorge (y ~ 6.0 bed,
 *   8.2 bridge) -> Hameau de Ker-Ys Plateau (y ~ 9.2).
 */
export function getTerrainHeight(x: number, z: number): number {
  // 1. Coastal Cove Heightfield (100% preserved for z <= 24.0)
  let hCoast = -3.4;

  // Southern pebble beach & cove crescent (walkable launch shore)
  const beach = gaussian(x + 11.0, z - 22.5, 16.5, 8.8);
  hCoast += beach * 5.2;

  // Gentle shore apron extending toward boarding pier
  const pierShore = gaussian(x + 7.5, z - 18.5, 7.5, 5.2);
  hCoast += pierShore * 3.1;

  // Western Menhir bluff (heather & gorse moorland) + walkable ramp from beach
  const menhirPlateau = gaussian(x + 24.5, z - 6.8, 10.5, 10.5);
  hCoast += menhirPlateau * 8.1;

  // Smooth walkable ridge connecting beach (-16, 17) to Menhir bluff (-23, 8)
  const ridge = gaussian(x + 20.5, z - 14.5, 7.2, 8.0);
  hCoast += ridge * 5.1;

  // Chapel Islet (dramatic Breton sea-stack island in the north-east)
  const chapelHill = gaussian(x - 23.0, z + 19.5, 10.5, 9.5);
  hCoast += chapelHill * 7.8;

  // Walkable stone ramp from Chapel Pier (16, -13.5) up to Chapel terrace (21, -17.5)
  const chapelRamp = gaussian(x - 18.2, z + 14.6, 5.0, 4.4);
  hCoast += chapelRamp * 4.7;

  // Flatten top of Chapel terrace slightly for clean building & Yann placement
  const chapelDist = Math.hypot(x - 23.0, z + 19.5);
  if (chapelDist < 7.5) {
    const blend = 1 - smoothstep(4.5, 7.5, chapelDist);
    hCoast = hCoast * (1 - blend) + 4.55 * blend;
  }

  // Flatten top of Menhir clearing slightly for ritual & spectral combat
  const menhirDist = Math.hypot(x + 24.0, z - 6.5);
  if (menhirDist < 6.8) {
    const blend = 1 - smoothstep(4.2, 6.8, menhirDist);
    hCoast = hCoast * (1 - blend) + 4.85 * blend;
  }

  // Outer dramatic granitic cove cliffs (West & East amphitheater)
  const westCliff = smoothstep(-29.0, -45.0, x) * smoothstep(-35.0, 12.0, z);
  hCoast += westCliff * 19.0;

  const eastCliff = smoothstep(32.0, 48.0, x) * smoothstep(-32.0, 26.0, z);
  hCoast += eastCliff * 18.0;

  // Subtle organic granite noise (muted on flat terraces & beach so walking feels smooth)
  const flatness = Math.max(
    1 - smoothstep(4.5, 8.0, chapelDist),
    1 - smoothstep(4.5, 7.5, menhirDist),
    gaussian(x + 12.0, z - 21.5, 9.0, 5.0) * 0.7
  );
  const n = (fbm(x, z) - 0.48) * 2.1 * (1 - flatness * 0.75);
  hCoast += n;

  // Keep the channel between beach and chapel cleanly navigable by boat
  const channelCut = gaussian(x - 5.5, z - 2.0, 9.5, 16.0);
  hCoast -= channelCut * 1.4;

  if (z <= 24.0) {
    return hCoast;
  }

  // 2. Rolling Breton Countryside Valley & Moorland (z: 24 -> 128)
  const passProgress = smoothstep(24.0, 48.0, z);
  const hamletRise = smoothstep(66.0, 86.0, z);
  let hInland = 4.0 + passProgress * 4.1 + hamletRise * 1.1;

  // Gentle coastal pass pin right through coveOverlook (-10.0, 34.5) at y ~ 4.8
  const overlookBlend = gaussian(x + 10.0, z - 34.5, 9.5, 7.0);
  hInland = hInland * (1 - overlookBlend * 0.72) + 4.8 * (overlookBlend * 0.72);

  // Flanking coastal headlands along z: 24.5..58 framing the pass so the Atlantic ocean
  // reveals dramatically only when the player crests coveOverlook!
  const passZoneZ = smoothstep(24.5, 33.0, z) * (1 - smoothstep(46.0, 58.0, z));
  const westHeadland = smoothstep(-21.0, -36.0, x) * passZoneZ;
  const eastHeadland = smoothstep(7.0, 24.0, x) * passZoneZ;
  hInland += westHeadland * 11.5 + eastHeadland * 11.5;

  // Organic rolling countryside undulations (muted cleanly across hamlet, barrow, bridge & overlook)
  const hamletDist = Math.hypot(x - 0.5, z - 98.0);
  const barrowDist = Math.hypot(x + 16.5, z - 54.5);
  const barrowStageDist = Math.hypot(x + 8.0, z - 56.5);
  const bridgeDist = Math.hypot(x + 4.0, z - 73.2);
  const inlandFlat = Math.max(
    1 - smoothstep(13.0, 18.0, hamletDist),
    1 - smoothstep(6.0, 10.5, barrowDist),
    1 - smoothstep(6.5, 10.5, barrowStageDist),
    1 - smoothstep(4.5, 8.5, bridgeDist),
    overlookBlend * 0.85
  );
  hInland += (fbm(x * 0.85, z * 0.85) - 0.48) * 2.4 * (1 - inlandFlat * 0.88);

  // Flatten Hameau de Ker-Ys square cleanly to y = 9.2m
  if (hamletDist < 18.0) {
    const b = 1 - smoothstep(13.5, 18.0, hamletDist);
    hInland = hInland * (1 - b) + 9.2 * b;
  }

  // Flatten L'Ancre d'Ys Tavern pad around COTTAGE_WEST (-13.2, 97.5) cleanly to y = 9.2m
  const tavernDist = Math.hypot(x + 13.2, z - 97.5);
  if (tavernDist < 8.5) {
    const b = 1 - smoothstep(5.8, 8.5, tavernDist);
    hInland = hInland * (1 - b) + 9.2 * b;
  }

  // Flatten Tumulus des Landes & Barrow Battle Clearing cleanly to y = 8.1m
  if (barrowDist < 10.5) {
    const b = 1 - smoothstep(6.5, 10.5, barrowDist);
    hInland = hInland * (1 - b) + 8.1 * b;
  }
  if (barrowStageDist < 10.5) {
    const b = 1 - smoothstep(6.8, 10.5, barrowStageDist);
    hInland = hInland * (1 - b) + 8.1 * b;
  }

  // Smoothly grade North (z: 66.0..69.2) and South (z: 77.2..81.5) bridge approaches flush to deckY = 8.20m
  const approachX = 1 - smoothstep(2.6, 5.4, Math.abs(x + 4.0));
  const northGrade = smoothstep(66.0, 68.7, z) * (1 - smoothstep(69.05, 69.8, z));
  const southGrade = smoothstep(76.6, 77.35, z) * (1 - smoothstep(77.7, 81.5, z));
  const gradeW = Math.max(0, Math.min(1, approachX * Math.max(northGrade, southGrade)));
  hInland = hInland * (1 - gradeW) + 8.2 * gradeW;

  // Carve graceful east-west sunken Wooded Creek Valley (z ~ getCreekCenterZ(x)) down to <= 5.95m
  const creekDz = Math.abs(z - getCreekCenterZ(x));
  const nearBridgeX = Math.exp(-((x + 4.0) * (x + 4.0)) / (5.5 * 5.5));
  const gorgeOuter = 3.8 + nearBridgeX * 0.65; // widen cleanly under creekBridge full arch span
  const creekProfile = 1 - smoothstep(0.85, gorgeOuter, creekDz);
  hInland -= 2.45 * creekProfile;

  // Guarantee full arch-span clearance beneath BRIDGES[0] so no terrain mesh triangle ever pokes
  // above the deck slab: <= 5.85m under crown (|z-73.2| <= 2.65) and <= 7.70m across x∈[-7.6,-0.4], z∈[69.5,76.9]
  const bridgeXMask = 1 - smoothstep(3.65, 6.2, Math.abs(x + 4.0));
  const bridgeDz = Math.abs(z - 73.2);
  const underBridgeCarve = bridgeXMask * (1 - smoothstep(3.72, 4.22, bridgeDz));
  if (underBridgeCarve > 0.001) {
    const maxArchY =
      5.85 +
      1.8 * smoothstep(2.65, 3.6, bridgeDz) +
      0.55 * smoothstep(3.6, 4.22, bridgeDz);
    const targetCap = Math.min(hInland, maxArchY);
    hInland = hInland * (1 - underBridgeCarve) + targetCap * underBridgeCarve;
  }

  // Rising outer misty Breton hills enclosing South (z > 116), West (x < -42), East (x > 38)
  const farSouthHill = smoothstep(115.0, 132.0, z) * 15.5;
  const farWestHill = smoothstep(-42.0, -64.0, x) * smoothstep(26.0, 42.0, z) * 16.0;
  const farEastHill = smoothstep(38.0, 62.0, x) * smoothstep(26.0, 42.0, z) * 16.0;
  hInland += farSouthHill + farWestHill + farEastHill;

  const inlandBlend = smoothstep(24.0, 29.5, z);
  return hCoast * (1 - inlandBlend) + hInland * inlandBlend;
}

/**
 * Returns walkable height including wooden piers and stone arch bridges.
 */
export function getWalkableHeight(x: number, z: number): {
  height: number;
  onPier: boolean;
  onBridge: boolean;
  pierId: 'boarding' | 'chapel' | null;
} {
  for (const bridge of BRIDGES) {
    if (
      x >= bridge.minX &&
      x <= bridge.maxX &&
      z >= bridge.minZ &&
      z <= bridge.maxZ
    ) {
      return {
        height: getBridgeDeckY(bridge, z),
        onPier: false,
        onBridge: true,
        pierId: null,
      };
    }
  }
  for (const pier of PIERS) {
    if (x >= pier.minX && x <= pier.maxX && z >= pier.minZ && z <= pier.maxZ) {
      const ground = getTerrainHeight(x, z);
      if (pier.deckY >= ground - 0.15) {
        return {
          height: pier.deckY,
          onPier: true,
          onBridge: false,
          pierId: pier.id === 'creek_bridge' ? null : pier.id,
        };
      }
    }
  }
  return { height: getTerrainHeight(x, z), onPier: false, onBridge: false, pierId: null };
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
  const gust = 0.8 + 0.35 * Math.sin(time * 0.45 + z * 0.08);
  const channelFactor = smoothstep(14, -22, z);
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
