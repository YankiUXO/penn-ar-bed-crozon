import { isDemLoaded, sampleDemHeight } from './finistereDem';

export const WATER_LEVEL = 0.0;
export const CREEK_WATER_LEVEL = 6.75;
export const YEUN_WATER_LEVEL = 22.0;

// Shared Finistère 16x16 chunk open-world bounds (1,280 x 1,280m)
export const WORLD_MIN_X = -560;
export const WORLD_MAX_X = 720;
export const WORLD_MIN_Z = -320;
export const WORLD_MAX_Z = 960;
export const WORLD_SIZE_X = 1280;
export const WORLD_SIZE_Z = 1280;
export const CHUNK_SIZE = 80;
export const CHUNKS_X = 16;
export const CHUNKS_Z = 16;

// V10 handcrafted inner core box & seamless DEM feather ring
export const CORE_MIN_X = -46.0;
export const CORE_MAX_X = 42.0;
export const CORE_MIN_Z = -36.0;
export const CORE_MAX_Z = 112.0;
export const CORE_FEATHER = 24.0;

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

export type PierId = 'boarding' | 'chapel' | 'penhir' | 'anse_est';

export interface PierBox {
  id: PierId | 'creek_bridge';
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  deckY: number;
}

export interface CausewayDef {
  id: 'yeun_west' | 'yeun_north' | 'yeun_east';
  deckY: number;
  halfWidth: number;
  points: ReadonlyArray<readonly [number, number]>;
}

export interface TrailPolylineDef {
  id: string;
  points: ReadonlyArray<readonly [number, number]>;
}

export type LoreSteleId =
  | 'stele_shipwreck'
  | 'stele_calvaire'
  | 'stele_menhir'
  | 'stele_hamlet'
  | 'stele_barrow'
  | 'stele_pen_hir'
  | 'stele_yeun_entry'
  | 'stele_youdig'
  | 'stele_brasparts'
  | 'stele_roch_ruz';

export interface LoreSteleDef {
  id: LoreSteleId;
  title: string;
  summary: string;
  x: number;
  z: number;
}

export type WorldRegionId =
  | 'hamlet'
  | 'creek'
  | 'barrow'
  | 'cove'
  | 'open_sea'
  | 'pen_hir'
  | 'yeun_elez'
  | 'brasparts'
  | 'roch_ruz';

export interface WorldRegionMeta {
  id: WorldRegionId;
  title: string;
  subtitle: string;
}

export type FastTravelId =
  | 'hamlet_signpost'
  | 'cove_overlook'
  | 'pier_boarding'
  | 'pier_chapel'
  | 'pier_penhir'
  | 'pier_anse_est'
  | 'calvaire_pen_hir'
  | 'calvaire_yeun'
  | 'calvaire_brasparts'
  | 'calvaire_roch_ruz';

export interface FastTravelPoint {
  id: FastTravelId;
  title: string;
  regionId: WorldRegionId;
  kind: 'signpost' | 'pier' | 'calvaire' | 'overlook';
  x: number;
  z: number;
  yaw: number;
  boatX?: number;
  boatZ?: number;
}

export type DiscoverableCalvaireId =
  | 'calvaire_pen_hir'
  | 'calvaire_yeun'
  | 'calvaire_brasparts'
  | 'calvaire_roch_ruz';

export interface DiscoverableCalvaireDef {
  id: DiscoverableCalvaireId;
  title: string;
  regionId: WorldRegionId;
  x: number;
  z: number;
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
  pen_hir: {
    id: 'pen_hir',
    title: 'Pointe de Pen-Hir',
    subtitle: 'Falaises de grès armoricain & Tas de Pois',
  },
  yeun_elez: {
    id: 'yeun_elez',
    title: 'Marais du Yeun Elez',
    subtitle: 'Tourbière noire & gouffre du Youdig',
  },
  brasparts: {
    id: 'brasparts',
    title: 'Mont Saint-Michel de Brasparts',
    subtitle: 'Dôme sacré & chapelle des cimes',
  },
  roch_ruz: {
    id: 'roch_ruz',
    title: "Roc'h Ruz & Trévézel",
    subtitle: "Crêtes de quartzite & confins des Monts d'Arrée",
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

  // V11 Finistère Open World Expansion Landmarks (use getLandmarkSurfaceY/getTerrainHeight for exact seated Y)
  penHirPierTip: { x: -240, y: 0.85, z: -18 },
  penHirDockBoatPos: { x: -236.5, y: 0, z: -18 },
  penHirOverlook: { x: -310, y: 38.0, z: 35 },
  penHirCalvaire: { x: -284, y: 36.0, z: 48 },
  penHirEncounter: { x: -325, y: 37.0, z: 22 },

  yeunIslet: { x: 265, y: 23.2, z: 520 },
  yeunCalvaire: { x: 168, y: 24.0, z: 444 },
  yeunEncounter: { x: 265, y: 23.2, z: 520 },

  braspartsChapel: { x: 235, y: 74.0, z: 255 },
  braspartsCalvaire: { x: 216, y: 69.0, z: 272 },

  eastPierTip: { x: 192, y: 0.85, z: -24 },
  eastDockBoatPos: { x: 188.5, y: 0, z: -24 },

  rochTrevezelPeak: { x: 510, y: 82.0, z: 330 },
  rochRuzSummit: { x: 545, y: 92.0, z: 495 },
  rochRuzEncounter: { x: 538, y: 89.5, z: 488 },
  rochRuzCalvaire: { x: 492, y: 79.0, z: 472 },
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
  {
    id: 'stele_pen_hir',
    title: 'Serment de Pen-Hir',
    summary:
      "Taillée dans le grès face aux Tas de Pois : « Quatre rocs montent la garde devant la mer d'Iroise. Quand l'écume devient pâle comme le sel des morts, allume le feu des falaises. »",
    x: -296,
    z: 42,
  },
  {
    id: 'stele_yeun_entry',
    title: 'Borne du Marais Noir',
    summary:
      "Pieu de schiste planté à l'entrée du Yeun Elez : « Ne quitte pas les passerelles de chêne. Sous la tourbe noire dorment les barques sans rameurs et les voix d'avant le déluge. »",
    x: 158,
    z: 452,
  },
  {
    id: 'stele_youdig',
    title: 'La Bouche du Youdig',
    summary:
      "Monolithe rongé par la brume sur l'îlot central : les vieux de Brasparts juraient que la porte de l'Annwn s'entrouvrait ici à la Toussaint, soufflant un vent glacé vers les crêtes.",
    x: 274,
    z: 514,
  },
  {
    id: 'stele_brasparts',
    title: 'Veille de Brasparts',
    summary:
      "Ex-voto gravé sur le seuil du Mont Saint-Michel : du haut de ce dôme battu par l'ouest, le veilleur guettait à la fois la colère de l'Iroise et les feux du Yeun Elez.",
    x: 224,
    z: 266,
  },
  {
    id: 'stele_roch_ruz',
    title: "Stèle de Roc'h Ruz",
    summary:
      "Dalle de quartzite pâle au sommet des Arrée : « Ici s'arrêtent les terres des hommes. Plus loin ne subsistent que le quartz blanc, le vent d'est et la mémoire d'Ys. »",
    x: 526,
    z: 480,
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
  {
    id: 'penhir',
    minX: -248,
    maxX: -240,
    minZ: -20,
    maxZ: -16,
    deckY: 0.85,
  },
  {
    id: 'anse_est',
    minX: 192,
    maxX: 200,
    minZ: -26,
    maxZ: -22,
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

export const CAUSEWAYS: ReadonlyArray<CausewayDef> = [
  {
    id: 'yeun_west',
    deckY: 22.55,
    halfWidth: 1.65,
    points: [
      [145, 455],
      [205, 488],
      [255, 515],
    ],
  },
  {
    id: 'yeun_north',
    deckY: 22.55,
    halfWidth: 1.65,
    points: [
      [240, 385],
      [254, 452],
      [262, 508],
    ],
  },
  {
    id: 'yeun_east',
    deckY: 22.55,
    halfWidth: 1.65,
    points: [
      [275, 522],
      [340, 526],
      [405, 530],
    ],
  },
];

export const DISCOVERABLE_CALVAIRES: ReadonlyArray<DiscoverableCalvaireDef> = [
  {
    id: 'calvaire_pen_hir',
    title: 'Calvaire de Pen-Hir',
    regionId: 'pen_hir',
    x: WORLD_LANDMARKS.penHirCalvaire.x,
    z: WORLD_LANDMARKS.penHirCalvaire.z,
  },
  {
    id: 'calvaire_yeun',
    title: 'Calvaire du Yeun Elez',
    regionId: 'yeun_elez',
    x: WORLD_LANDMARKS.yeunCalvaire.x,
    z: WORLD_LANDMARKS.yeunCalvaire.z,
  },
  {
    id: 'calvaire_brasparts',
    title: 'Calvaire de Brasparts',
    regionId: 'brasparts',
    x: WORLD_LANDMARKS.braspartsCalvaire.x,
    z: WORLD_LANDMARKS.braspartsCalvaire.z,
  },
  {
    id: 'calvaire_roch_ruz',
    title: "Calvaire de Roc'h Ruz",
    regionId: 'roch_ruz',
    x: WORLD_LANDMARKS.rochRuzCalvaire.x,
    z: WORLD_LANDMARKS.rochRuzCalvaire.z,
  },
];

export const FAST_TRAVEL_POINTS: ReadonlyArray<FastTravelPoint> = [
  {
    id: 'hamlet_signpost',
    title: 'Hameau de Ker-Ys',
    regionId: 'hamlet',
    kind: 'signpost',
    x: -2.0,
    z: 91.5,
    yaw: Math.PI,
  },
  {
    id: 'cove_overlook',
    title: 'Belvédère de la Crique',
    regionId: 'cove',
    kind: 'overlook',
    x: -10.0,
    z: 34.5,
    yaw: Math.PI,
  },
  {
    id: 'pier_boarding',
    title: "Cale d'Embarquement",
    regionId: 'cove',
    kind: 'pier',
    x: -2.0,
    z: 16.6,
    yaw: Math.PI * 0.5,
    boatX: WORLD_LANDMARKS.boatInitialPos.x,
    boatZ: WORLD_LANDMARKS.boatInitialPos.z,
  },
  {
    id: 'pier_chapel',
    title: "Ponton de l'Îlot",
    regionId: 'cove',
    kind: 'pier',
    x: 16.0,
    z: -13.3,
    yaw: Math.PI * 0.5,
    boatX: WORLD_LANDMARKS.chapelDockBoatPos.x,
    boatZ: WORLD_LANDMARKS.chapelDockBoatPos.z,
  },
  {
    id: 'pier_penhir',
    title: 'Anse de Pen-Hir',
    regionId: 'pen_hir',
    kind: 'pier',
    x: -244.0,
    z: -18.0,
    yaw: Math.PI * 0.5,
    boatX: WORLD_LANDMARKS.penHirDockBoatPos.x,
    boatZ: WORLD_LANDMARKS.penHirDockBoatPos.z,
  },
  {
    id: 'pier_anse_est',
    title: "Cale de l'Anse Est",
    regionId: 'cove',
    kind: 'pier',
    x: 196.0,
    z: -24.0,
    yaw: -Math.PI * 0.5,
    boatX: WORLD_LANDMARKS.eastDockBoatPos.x,
    boatZ: WORLD_LANDMARKS.eastDockBoatPos.z,
  },
  {
    id: 'calvaire_pen_hir',
    title: 'Calvaire de Pen-Hir',
    regionId: 'pen_hir',
    kind: 'calvaire',
    x: -286.6,
    z: 46.8,
    yaw: 1.1,
  },
  {
    id: 'calvaire_yeun',
    title: 'Calvaire du Yeun Elez',
    regionId: 'yeun_elez',
    kind: 'calvaire',
    x: 165.4,
    z: 446.2,
    yaw: -1.1,
  },
  {
    id: 'calvaire_brasparts',
    title: 'Calvaire de Brasparts',
    regionId: 'brasparts',
    kind: 'calvaire',
    x: 218.2,
    z: 270.0,
    yaw: -0.78,
  },
  {
    id: 'calvaire_roch_ruz',
    title: "Calvaire de Roc'h Ruz",
    regionId: 'roch_ruz',
    kind: 'calvaire',
    x: 494.6,
    z: 473.6,
    yaw: -1.2,
  },
];

export const TRAIL_POLYLINES: ReadonlyArray<TrailPolylineDef> = [
  {
    id: 'ker_ys_to_pen_hir',
    points: [
      [-13, 112],
      [-38, 126],
      [-78, 124],
      [-134, 98],
      [-194, 76],
      [-244, 58],
      [-284, 48],
      [-296, 42],
      [-310, 35],
      [-325, 22],
    ],
  },
  {
    id: 'pen_hir_pier_ramp',
    points: [
      [-284, 48],
      [-266, 32],
      [-254, 14],
      [-276, 2],
      [-294, -4],
      [-282, -14],
      [-264, -16],
      [-250.5, -18],
      [-247, -18],
    ],
  },
  {
    id: 'ker_ys_to_brasparts',
    points: [
      [4, 112],
      [26, 134],
      [62, 166],
      [105, 200],
      [136, 224],
      [160, 258],
      [148, 286],
      [180, 294],
      [206, 284],
      [216, 272],
      [224, 266],
      [235, 255],
    ],
  },
  {
    id: 'brasparts_to_east_pier',
    points: [
      [235, 255],
      [260, 224],
      [264, 178],
      [244, 126],
      [232, 72],
      [226, 20],
      [216, -14],
      [202.5, -24],
      [199, -24],
    ],
  },
  {
    id: 'crossroads_to_yeun_west',
    points: [
      [105, 200],
      [102, 260],
      [118, 325],
      [148, 388],
      [168, 444],
      [158, 452],
      [145, 455],
    ],
  },
  {
    id: 'brasparts_to_yeun_north',
    points: [
      [235, 255],
      [262, 286],
      [292, 304],
      [258, 318],
      [212, 330],
      [198, 352],
      [224, 370],
      [240, 385],
    ],
  },
  {
    id: 'brasparts_to_roch_ruz',
    points: [
      [235, 255],
      [296, 256],
      [356, 274],
      [414, 292],
      [464, 312],
      [510, 330],
      [504, 368],
      [492, 412],
      [492, 472],
      [514, 475],
      [526, 480],
      [538, 488],
      [545, 495],
    ],
  },
  {
    id: 'yeun_east_to_roch_ruz',
    points: [
      [405, 530],
      [438, 558],
      [482, 580],
      [496, 552],
      [458, 524],
      [442, 496],
      [468, 478],
      [492, 472],
      [514, 475],
      [526, 480],
      [538, 488],
      [545, 495],
    ],
  },
];

export const SEA_STACKS: SeaStackDef[] = [
  // Indices 0..5: V10 Crozon Cove sea stacks (preserved identically for bdMaterials shader)
  { x: -12.5, z: -9.5, radius: 3.6, height: 9.5, seed: 1.1 },
  { x: -17.5, z: -22.0, radius: 5.5, height: 15.0, seed: 2.3 },
  { x: 10.5, z: 3.5, radius: 3.2, height: 7.2, seed: 3.7 },
  { x: 30.0, z: 4.0, radius: 4.8, height: 13.0, seed: 4.4 },
  { x: 10.5, z: -38.5, radius: 6.2, height: 16.5, seed: 5.2 },
  { x: -14.5, z: -40.0, radius: 6.5, height: 18.0, seed: 6.8 },
  // Indices 6..9: Tas de Pois offshore stacks off Pointe de Pen-Hir
  { x: -378, z: 12, radius: 10, height: 22, seed: 7.4 },
  { x: -418, z: -8, radius: 11, height: 26, seed: 8.2 },
  { x: -458, z: -28, radius: 9.5, height: 23, seed: 9.1 },
  { x: -496, z: -48, radius: 8.5, height: 19, seed: 10.3 },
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

function distToSegment2DSq(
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

/**
 * Returns true when (x, z) lies inside the elevated Yeun Elez peat bog basin bounding box.
 */
export function isInsideYeunBasin(x: number, z: number): boolean {
  return x >= 115 && x <= 445 && z >= 375 && z <= 705;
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
 * Returns 0.0 inland (sheltered hamlet, moorlands & highland peaks) smoothly transitioning
 * to 1.0 full Atlantic coast (north cove shore & western Pen-Hir headland).
 * Accepts either legacy `(z)` or `(x, z)` so existing callers remain backward-compatible.
 */
export function getCoastProximity(xOrZ: number, maybeZ?: number): number {
  if (maybeZ === undefined) {
    return 1 - smoothstep(34.0, 75.0, xOrZ);
  }
  const x = xOrZ;
  const z = maybeZ;
  const northCoast = 1 - smoothstep(34.0, 75.0, z);
  const westHeadland =
    (1 - smoothstep(-260.0, -140.0, x)) * (1 - smoothstep(90.0, 175.0, z));
  return Math.max(northCoast, westHeadland);
}

/**
 * Classifies world (x, z) into one of the 9 discoverable Finistère regions.
 * Inner V10 core classifications remain untouched.
 */
export function getWorldRegion(x: number, z: number): WorldRegionId {
  if (x < -120.0 && z >= -75.0 && z <= 220.0) return 'pen_hir';
  if (isInsideYeunBasin(x, z)) return 'yeun_elez';
  if (x > 370.0 && z >= 150.0 && z <= 680.0) return 'roch_ruz';
  if (x >= 100.0 && z >= 90.0 && z <= 410.0) return 'brasparts';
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
 * V10 handcrafted inner core terrain heightfield (cove, beach, menhir, chapel, overlook,
 * barrow, creek bridge, and hamlet).
 * - ALL coastal points (z <= 24.0) are preserved bit-for-bit identically to V10/V7!
 * - Outer far hills removed and creek carving tapered beyond |x| in [36, 48] so the
 *   CORE_FEATHER ring blends seamlessly into the Finistère 512x512 DEM.
 */
export function getV10CoreTerrainHeight(x: number, z: number): number {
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
  // Tapered gently beyond |x| in [36, 48] so it never cuts trenches into the outer Finistère DEM.
  const creekDz = Math.abs(z - getCreekCenterZ(x));
  const nearBridgeX = Math.exp(-((x + 4.0) * (x + 4.0)) / (5.5 * 5.5));
  const gorgeOuter = 3.8 + nearBridgeX * 0.65; // widen cleanly under creekBridge full arch span
  const creekTaper = 1 - smoothstep(36.0, 48.0, Math.abs(x));
  const creekProfile = (1 - smoothstep(0.85, gorgeOuter, creekDz)) * creekTaper;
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

  const inlandBlend = smoothstep(24.0, 29.5, z);
  return hCoast * (1 - inlandBlend) + hInland * inlandBlend;
}

/**
 * Unified Finistère terrain heightfield shared between 3D chunk meshes and TPS physics.
 * - Strictly preserves the V10 inner core box (CORE_MIN_X..CORE_MAX_X, CORE_MIN_Z..CORE_MAX_Z).
 * - Smoothly feathers across CORE_FEATHER (24m) into the real 512x512 Finistère DEM outside.
 */
export function getTerrainHeight(x: number, z: number): number {
  const dx = Math.max(0, CORE_MIN_X - x, x - CORE_MAX_X);
  const dz = Math.max(0, CORE_MIN_Z - z, z - CORE_MAX_Z);
  const dist = Math.hypot(dx, dz);

  if (dist <= 0) {
    return getV10CoreTerrainHeight(x, z);
  }
  if (!isDemLoaded()) {
    return getV10CoreTerrainHeight(x, z);
  }
  if (dist >= CORE_FEATHER) {
    return sampleDemHeight(x, z);
  }

  const hCore = getV10CoreTerrainHeight(x, z);
  const hDem = sampleDemHeight(x, z);
  const blend = 1 - smoothstep(0, CORE_FEATHER, dist);
  return hDem + (hCore - hDem) * blend;
}

/**
 * Returns seated terrain/walkable surface height once the DEM is loaded, or a fallback Y otherwise.
 */
export function getLandmarkSurfaceY(x: number, z: number, fallbackY = 0): number {
  return isDemLoaded() ? getWalkableHeight(x, z).height : fallbackY;
}

/**
 * Returns walkable height including wooden piers, stone arch bridges, and Yeun Elez oak causeways.
 */
export function getWalkableHeight(x: number, z: number): {
  height: number;
  onPier: boolean;
  onBridge: boolean;
  pierId: PierId | null;
} {
  for (let i = 0; i < BRIDGES.length; i++) {
    const bridge = BRIDGES[i];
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

  for (let i = 0; i < CAUSEWAYS.length; i++) {
    const cw = CAUSEWAYS[i];
    const hwSq = cw.halfWidth * cw.halfWidth;
    const pts = cw.points;
    for (let j = 0; j < pts.length - 1; j++) {
      const dSq = distToSegment2DSq(x, z, pts[j][0], pts[j][1], pts[j + 1][0], pts[j + 1][1]);
      if (dSq <= hwSq) {
        const ground = getTerrainHeight(x, z);
        if (cw.deckY >= ground - 0.15) {
          return {
            height: cw.deckY,
            onPier: false,
            onBridge: true,
            pierId: null,
          };
        }
        break;
      }
    }
  }

  for (let i = 0; i < PIERS.length; i++) {
    const pier = PIERS[i];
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
 * Checks if a boat position collides with shallow land, cliffs, sea stacks, or localized open-sea gate.
 * Coastal sailing west to Pointe de Pen-Hir and east to Anse de Morgat remains open before unlocking Yann's gate.
 */
export function checkBoatCollision(
  x: number,
  z: number,
  openSeaUnlocked: boolean
): { blocked: boolean; reason?: string; pushX: number; pushZ: number } {
  // Expanded Finistère sea bounds
  if (x < -540 || x > 700 || z < -300 || z > 300) {
    return {
      blocked: true,
      reason: 'Récifs côtiers',
      pushX: x < -540 ? 1 : x > 700 ? -1 : 0,
      pushZ: z < -300 ? 1 : z > 300 ? -1 : 0,
    };
  }

  // Localized Passe du Large gate lock (leaves Pen-Hir & Anse Est coastal channels navigable)
  if (
    !openSeaUnlocked &&
    Math.abs(x - WORLD_LANDMARKS.openSeaGate.x) < 14 &&
    z < -37.5 &&
    z > -55
  ) {
    return {
      blocked: true,
      reason: 'Passe du Large verrouillée — consultez Yann le Veilleur à la chapelle',
      pushX: 0,
      pushZ: 1.2,
    };
  }

  // All 10 sea stacks (6 Crozon Cove + 4 Tas de Pois)
  for (let i = 0; i < SEA_STACKS.length; i++) {
    const stack = SEA_STACKS[i];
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

export type WaysideSiteId =
  | 'ws_crozon_moor'
  | 'ws_penhir_west_road'
  | 'ws_penhir_cliff_cairn'
  | 'ws_brasparts_lower_trail'
  | 'ws_brasparts_ridge_stone'
  | 'ws_yeun_west_approach'
  | 'ws_yeun_north_approach'
  | 'ws_arree_quartz_dolmen';

export type WaysideSiteKind = 'pierre_maudite' | 'petit_dolmen';

export type EnemyArchetypeId =
  | 'standard_spectre'
  | 'standard_ombre'
  | 'boss_sonneur'
  | 'hurleur_voile'
  | 'garde_cairn'
  | 'lame_brume';

export interface WaysideSiteDef {
  id: WaysideSiteId;
  name: string;
  kind: WaysideSiteKind;
  regionId: WorldRegionId;
  x: number;
  z: number;
  stageYaw: number;
  ringRadius: number;
  xpReward: number;
  enemies: readonly [EnemyArchetypeId, EnemyArchetypeId];
  dropConsumables: ReadonlyArray<'cidre_ker_ys' | 'baume_tourbe' | 'huile_lanterne' | 'sel_iroise'>;
  afflictionId: 'brulure_sel' | 'froid_marais' | 'carapace_quartz' | null;
}

export const WAYSIDE_SITES: ReadonlyArray<WaysideSiteDef> = [
  { id: 'ws_crozon_moor', name: 'Pierre Maudite des Landes', kind: 'pierre_maudite', regionId: 'barrow', x: 10.5, z: 60.5, stageYaw: 1.5, ringRadius: 5.0, xpReward: 35, enemies: ['lame_brume', 'hurleur_voile'], dropConsumables: ['cidre_ker_ys', 'huile_lanterne'], afflictionId: null },
  { id: 'ws_penhir_west_road', name: 'Petit Dolmen du Suroît', kind: 'petit_dolmen', regionId: 'hamlet', x: -84.0, z: 118.0, stageYaw: 1.2, ringRadius: 5.0, xpReward: 40, enemies: ['garde_cairn', 'lame_brume'], dropConsumables: ['cidre_ker_ys', 'baume_tourbe'], afflictionId: null },
  { id: 'ws_penhir_cliff_cairn', name: "Pierre Maudite d'Iroise", kind: 'pierre_maudite', regionId: 'pen_hir', x: -206.0, z: 74.0, stageYaw: 1.3, ringRadius: 5.0, xpReward: 45, enemies: ['hurleur_voile', 'lame_brume'], dropConsumables: ['baume_tourbe', 'sel_iroise'], afflictionId: 'brulure_sel' },
  { id: 'ws_brasparts_lower_trail', name: 'Petit Dolmen de la Bruyère', kind: 'petit_dolmen', regionId: 'hamlet', x: 66.0, z: 172.0, stageYaw: -0.7, ringRadius: 5.0, xpReward: 40, enemies: ['garde_cairn', 'hurleur_voile'], dropConsumables: ['cidre_ker_ys', 'huile_lanterne'], afflictionId: null },
  { id: 'ws_brasparts_ridge_stone', name: 'Pierre Maudite du Versant Est', kind: 'pierre_maudite', regionId: 'brasparts', x: 132.0, z: 218.0, stageYaw: -0.6, ringRadius: 5.0, xpReward: 45, enemies: ['lame_brume', 'garde_cairn'], dropConsumables: ['huile_lanterne', 'sel_iroise'], afflictionId: null },
  { id: 'ws_yeun_west_approach', name: 'Petit Dolmen des Tourbières', kind: 'petit_dolmen', regionId: 'yeun_elez', x: 156.0, z: 418.0, stageYaw: -0.4, ringRadius: 5.0, xpReward: 50, enemies: ['hurleur_voile', 'garde_cairn'], dropConsumables: ['huile_lanterne', 'baume_tourbe'], afflictionId: 'froid_marais' },
  { id: 'ws_yeun_north_approach', name: 'Pierre Maudite du Seuil Nord', kind: 'pierre_maudite', regionId: 'brasparts', x: 252.0, z: 320.0, stageYaw: 0.2, ringRadius: 5.0, xpReward: 50, enemies: ['lame_brume', 'hurleur_voile'], dropConsumables: ['cidre_ker_ys', 'huile_lanterne'], afflictionId: 'froid_marais' },
  { id: 'ws_arree_quartz_dolmen', name: 'Petit Dolmen des Arrée', kind: 'petit_dolmen', regionId: 'roch_ruz', x: 418.0, z: 296.0, stageYaw: -1.1, ringRadius: 5.0, xpReward: 55, enemies: ['garde_cairn', 'lame_brume'], dropConsumables: ['sel_iroise', 'cidre_ker_ys'], afflictionId: 'carapace_quartz' },
];

export function getWaysideSiteById(id: WaysideSiteId): WaysideSiteDef | undefined {
  return WAYSIDE_SITES.find((s) => s.id === id);
}

