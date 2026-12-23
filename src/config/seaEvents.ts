import type { ConsumableId } from './consumables';
import type { EnemyArchetypeId, WorldRegionId } from './crozonWorld';
import type { ForageMaterialId } from './foraging';

// ============================================================================
// FINISTÈRE NAUTICAL EVENTS, SALVAGE, SEA HAZARDS & HIDDEN COVES (V15)
// Pure TypeScript config (zero Three.js runtime deps).
// All coordinates verified strictly in navigable ocean (getTerrainHeight < -0.6)
// and well clear of SEA_STACKS and PIERS.
// ============================================================================

export type SeaSalvageId =
  | 'salvage_cove_drift'
  | 'salvage_west_channel'
  | 'salvage_tas_de_pois'
  | 'salvage_east_approach'
  | 'salvage_outer_west'
  | 'salvage_outer_east';

export interface SeaSalvageNodeDef {
  id: SeaSalvageId;
  title: string;
  subtitle: string;
  regionId: WorldRegionId;
  x: number;
  z: number;
  interactRadius: number;
  essenceYs: number;
  xpReward: number;
  materialRewards: Partial<Record<ForageMaterialId, number>>;
  consumableReward?: ConsumableId;
  loreTitle: string;
  loreExcerpt: string;
  seed: number;
}

export type SeaHazardKind = 'whirlpool' | 'fog_bank';

export interface SeaWhirlpoolDef {
  id: string;
  kind: 'whirlpool';
  title: string;
  x: number;
  z: number;
  radius: number;
  /** Inward radial pull force (m/s^2 equivalent) at core rim */
  pullStrength: number;
  /** Tangential rotational swirl force */
  swirlStrength: number;
  /** Stamina drain per second while caught inside the vortex */
  staminaDrainPerSec: number;
  /** Clockwise (+1) or counter-clockwise (-1) swirl direction */
  spinDir: 1 | -1;
}

export interface SeaFogBankDef {
  id: string;
  kind: 'fog_bank';
  title: string;
  x: number;
  z: number;
  radius: number;
  /** Slow sinusoidal drift excursion (m) across the sea lane */
  driftAmplitude: number;
  /** Drift oscillation speed (rad/s) */
  driftSpeed: number;
  /** Phase offset (rad) */
  phase: number;
  /** Visibility reduction factor inside core (0..1, lower = denser fog) */
  visibilityFactor: number;
  /** Lateral sea-current push inside fog bank */
  currentDriftX: number;
  currentDriftZ: number;
  /** Extra rowing rhythm difficulty penalty (fraction narrowing sweet spot) */
  rowingPenalty: number;
}

export type SeaHazardDef = SeaWhirlpoolDef | SeaFogBankDef;

export type HiddenCoveId = 'cove_cloches_noyees' | 'cove_fanal_eteint';

export interface HiddenCoveDef {
  id: HiddenCoveId;
  title: string;
  subtitle: string;
  regionId: WorldRegionId;
  x: number;
  z: number;
  discoveryRadius: number;
  essenceYs: number;
  xpReward: number;
  materialRewards: Partial<Record<ForageMaterialId, number>>;
  loreEntry: {
    id: string;
    title: string;
    excerpt: string;
    region: WorldRegionId;
  };
}

export interface SeaGuardianBuoyDef {
  id: 'sea_guardian_bell_buoy';
  title: string;
  encounterTitle: string;
  subtitle: string;
  regionId: WorldRegionId;
  x: number;
  z: number;
  interactRadius: number;
  essenceYs: number;
  xpReward: number;
  materialRewards: Partial<Record<ForageMaterialId, number>>;
  consumableRewards: ReadonlyArray<ConsumableId>;
  enemies: readonly [EnemyArchetypeId, EnemyArchetypeId, EnemyArchetypeId];
  afflictionId: 'brulure_sel';
  loreEntry: {
    id: string;
    title: string;
    excerpt: string;
    region: WorldRegionId;
  };
}

export interface SeaHazardSample {
  forceX: number;
  forceZ: number;
  fogDensity: number;
  rowingPenalty: number;
  staminaDrainPerSec: number;
  activeHazardId: string | null;
  activeHazardTitle: string | null;
  activeHazardKind: SeaHazardKind | null;
}

export const SEA_SALVAGE_NODES: ReadonlyArray<SeaSalvageNodeDef> = [
  {
    id: 'salvage_cove_drift',
    title: 'Coffre du Caboteur',
    subtitle: 'Bouée dérivante · Passe de Crozon',
    regionId: 'open_sea',
    x: -38.0,
    z: -48.0,
    interactRadius: 7.5,
    essenceYs: 1,
    xpReward: 25,
    materialRewards: { sel_iroise: 2 },
    consumableReward: 'cidre_ker_ys',
    loreTitle: 'Épave du Caboteur de Crozon',
    loreExcerpt:
      "Un coffre cerclé de fer retenu par une bouée de liège noirci. Son registre mentionne une cargaison d'huile destinée au fanal de la chapelle avant le premier glas.",
    seed: 701,
  },
  {
    id: 'salvage_west_channel',
    title: "Bouée de l'Écume",
    subtitle: 'Chenal côtier · Vers Pen-Hir',
    regionId: 'pen_hir',
    x: -140.0,
    z: -34.0,
    interactRadius: 7.5,
    essenceYs: 1,
    xpReward: 30,
    materialRewards: { sel_iroise: 2, bruyere_crozon: 1 },
    consumableReward: 'huile_lanterne',
    loreTitle: 'Balise du Chenal de Pen-Hir',
    loreExcerpt:
      "Dans la cage de laiton pendue sous la bouée luit une goutte d'Essence d'Ys, piégée là où le courant de jusant rase les falaises de grès.",
    seed: 709,
  },
  {
    id: 'salvage_tas_de_pois',
    title: 'Épave des Tas de Pois',
    subtitle: "Hauts-fonds d'Iroise · Pen-Hir",
    regionId: 'pen_hir',
    x: -408.0,
    z: 28.0,
    interactRadius: 8.0,
    essenceYs: 2,
    xpReward: 40,
    materialRewards: { sel_iroise: 3 },
    consumableReward: 'sel_iroise',
    loreTitle: 'Carcasse entre les Quatre Rocs',
    loreExcerpt:
      "Entre les aiguilles des Tas de Pois flottent encore les ferrures d'une nef de Cornouaille. Les marins y avaient scellé du sel consacré contre la brume.",
    seed: 717,
  },
  {
    id: 'salvage_east_approach',
    title: 'Tonneau de Morgat',
    subtitle: "Chenal Est · Approche de l'Anse",
    regionId: 'open_sea',
    x: 128.0,
    z: -44.0,
    interactRadius: 7.5,
    essenceYs: 1,
    xpReward: 30,
    materialRewards: { sel_iroise: 2, pommes_ker_ys: 1 },
    consumableReward: 'baume_tourbe',
    loreTitle: 'Barrique du Passeur Est',
    loreExcerpt:
      "Un fût poissé au goudron de pin, arraché à l'Anse Est lors d'un grain. À l'intérieur, des fioles intactes et un fragment d'airain tiède.",
    seed: 725,
  },
  {
    id: 'salvage_outer_west',
    title: "Reliquaire Englouti d'Ys",
    subtitle: "Mer d'Iroise · Large Ouest",
    regionId: 'open_sea',
    x: -145.0,
    z: -142.0,
    interactRadius: 8.0,
    essenceYs: 2,
    xpReward: 45,
    materialRewards: { sel_iroise: 2, tourbe_noire: 1 },
    consumableReward: 'huile_lanterne',
    loreTitle: 'Coffret des Remparts Noyés',
    loreExcerpt:
      "Remonté du fond par le ressac du large : une boîte octogonale aux armoiries d'Ys, pleine d'une lueur turquoise qui refuse de s'éteindre.",
    seed: 733,
  },
  {
    id: 'salvage_outer_east',
    title: 'Coffre des Flèches Noyées',
    subtitle: "Mer d'Iroise · Large Est",
    regionId: 'open_sea',
    x: 115.0,
    z: -138.0,
    interactRadius: 8.0,
    essenceYs: 2,
    xpReward: 45,
    materialRewards: { sel_iroise: 2, bruyere_crozon: 2 },
    consumableReward: 'sel_iroise',
    loreTitle: 'Ex-Voto de la Passe du Large',
    loreExcerpt:
      "Un fanal de proue en bronze vert-de-grisé flottant sur des débris de chêne. Son verre gravé porte la prière des derniers veilleurs d'Iroise.",
    seed: 741,
  },
];

export const SEA_HAZARDS: ReadonlyArray<SeaHazardDef> = [
  // --- 4 Spectral Whirlpools ---
  {
    id: 'whirlpool_crozon_west',
    kind: 'whirlpool',
    title: 'Remous du Suroît',
    x: -88.0,
    z: -68.0,
    radius: 22.0,
    pullStrength: 3.4,
    swirlStrength: 2.2,
    staminaDrainPerSec: 6.5,
    spinDir: 1,
  },
  {
    id: 'whirlpool_tas_de_pois',
    kind: 'whirlpool',
    title: 'Gouffre des Tas de Pois',
    x: -446.0,
    z: -76.0,
    radius: 26.0,
    pullStrength: 4.1,
    swirlStrength: 2.8,
    staminaDrainPerSec: 8.0,
    spinDir: -1,
  },
  {
    id: 'whirlpool_east_channel',
    kind: 'whirlpool',
    title: 'Tourbillon de la Cale Est',
    x: 92.0,
    z: -76.0,
    radius: 22.0,
    pullStrength: 3.5,
    swirlStrength: 2.3,
    staminaDrainPerSec: 6.5,
    spinDir: 1,
  },
  {
    id: 'whirlpool_outer_ys',
    kind: 'whirlpool',
    title: "Maelström d'Ys",
    x: -58.0,
    z: -168.0,
    radius: 28.0,
    pullStrength: 4.4,
    swirlStrength: 3.0,
    staminaDrainPerSec: 8.5,
    spinDir: -1,
  },

  // --- 3 Shifting Sea-Fog Banks ---
  {
    id: 'fog_penhir_channel',
    kind: 'fog_bank',
    title: 'Banc de Brume de Pen-Hir',
    x: -205.0,
    z: -56.0,
    radius: 36.0,
    driftAmplitude: 14.0,
    driftSpeed: 0.14,
    phase: 0.4,
    visibilityFactor: 0.35,
    currentDriftX: 1.25,
    currentDriftZ: -0.55,
    rowingPenalty: 0.18,
  },
  {
    id: 'fog_east_cove',
    kind: 'fog_bank',
    title: "Nappe d'Écume de Morgat",
    x: 198.0,
    z: -78.0,
    radius: 34.0,
    driftAmplitude: 12.0,
    driftSpeed: 0.12,
    phase: 2.1,
    visibilityFactor: 0.38,
    currentDriftX: -1.1,
    currentDriftZ: -0.5,
    rowingPenalty: 0.16,
  },
  {
    id: 'fog_passe_du_large',
    kind: 'fog_bank',
    title: 'Voile Blanc du Large',
    x: 48.0,
    z: -165.0,
    radius: 42.0,
    driftAmplitude: 18.0,
    driftSpeed: 0.11,
    phase: 4.2,
    visibilityFactor: 0.28,
    currentDriftX: 1.55,
    currentDriftZ: -0.75,
    rowingPenalty: 0.22,
  },
];

export const HIDDEN_COVES: ReadonlyArray<HiddenCoveDef> = [
  {
    id: 'cove_cloches_noyees',
    title: 'Anse des Cloches Noyées',
    subtitle: 'Crique secrète · Falaises Sud-Ouest de Pen-Hir',
    regionId: 'pen_hir',
    x: -352.0,
    z: 48.0,
    discoveryRadius: 24.0,
    essenceYs: 2,
    xpReward: 55,
    materialRewards: {
      sel_iroise: 2,
      bruyere_crozon: 2,
    },
    loreEntry: {
      id: 'lore_cove_cloches_noyees',
      title: 'Anse des Cloches Noyées',
      excerpt:
        "À l'abri des aiguilles de Pen-Hir, la houle s'engouffre dans une voûte d'ombre où résonne encore le bronze des cloches jetées par-dessus bord pour apaiser la tempête d'Ys.",
      region: 'pen_hir',
    },
  },
  {
    id: 'cove_fanal_eteint',
    title: 'Crique du Fanal Éteint',
    subtitle: "Crique secrète · Caps d'Orient",
    regionId: 'open_sea',
    x: 278.0,
    z: -96.0,
    discoveryRadius: 24.0,
    essenceYs: 2,
    xpReward: 55,
    materialRewards: {
      sel_iroise: 2,
      tourbe_noire: 1,
    },
    loreEntry: {
      id: 'lore_cove_fanal_eteint',
      title: 'Crique du Fanal Éteint',
      excerpt:
        "Au-delà de l'Anse Est, un mouillage oublié porte encore les chaînes rouillées d'un ancien feu de côte. Les contrebandiers de Cornouaille y cachaient jadis leur sel et leurs reliques.",
      region: 'open_sea',
    },
  },
];

export const SEA_GUARDIAN_BUOY: SeaGuardianBuoyDef = {
  id: 'sea_guardian_bell_buoy',
  title: "Bouée-Cloche de la Vigie d'Ys",
  encounterTitle: "Le Gardien des Abysses d'Ys",
  subtitle: "Défi maritime optionnel · Passe du Large",
  regionId: 'open_sea',
  x: -12.0,
  z: -158.0,
  interactRadius: 9.0,
  essenceYs: 3,
  xpReward: 140,
  materialRewards: {
    sel_iroise: 3,
    bruyere_crozon: 2,
  },
  consumableRewards: ['sel_iroise', 'huile_lanterne'],
  enemies: ['hurleur_voile', 'garde_cairn', 'lame_brume'],
  afflictionId: 'brulure_sel',
  loreEntry: {
    id: 'lore_sea_guardian_buoy',
    title: "La Bouée-Cloche d'Iroise",
    excerpt:
      "Ancrée au-dessus d'une flèche engloutie d'Ys, la bouée-cloche ne tinte que lorsque l'écume tourne au bleu pâle. En y répondant, vous avez brisé l'escorte spectrale qui hantait la Passe du Large.",
    region: 'open_sea',
  },
};

export function getSeaSalvageById(id: SeaSalvageId): SeaSalvageNodeDef | undefined {
  return SEA_SALVAGE_NODES.find((node) => node.id === id);
}

export function getHiddenCoveById(id: HiddenCoveId): HiddenCoveDef | undefined {
  return HIDDEN_COVES.find((cove) => cove.id === id);
}

export function getFogBankPosition(
  hazard: SeaFogBankDef,
  timeSec: number
): { x: number; z: number } {
  const angle = timeSec * hazard.driftSpeed + hazard.phase;
  return {
    x: hazard.x + Math.sin(angle) * hazard.driftAmplitude,
    z: hazard.z + Math.cos(angle * 0.72) * (hazard.driftAmplitude * 0.6),
  };
}

/**
 * Evaluates combined whirlpool pull/swirl forces and sea-fog drift/density at boat (x, z, timeSec).
 * Pure math, zero Three.js deps; writes into optional `out` to avoid allocations in useFrame.
 */
export function evaluateSeaHazardsAt(
  x: number,
  z: number,
  timeSec: number,
  out?: SeaHazardSample
): SeaHazardSample {
  const res: SeaHazardSample = out ?? {
    forceX: 0,
    forceZ: 0,
    fogDensity: 0,
    rowingPenalty: 0,
    staminaDrainPerSec: 0,
    activeHazardId: null,
    activeHazardTitle: null,
    activeHazardKind: null,
  };

  res.forceX = 0;
  res.forceZ = 0;
  res.fogDensity = 0;
  res.rowingPenalty = 0;
  res.staminaDrainPerSec = 0;
  res.activeHazardId = null;
  res.activeHazardTitle = null;
  res.activeHazardKind = null;

  let strongestWeight = 0;

  for (let i = 0; i < SEA_HAZARDS.length; i++) {
    const h = SEA_HAZARDS[i];
    if (h.kind === 'whirlpool') {
      const dx = h.x - x;
      const dz = h.z - z;
      const dist = Math.hypot(dx, dz);
      if (dist < h.radius) {
        const t = 1 - dist / h.radius;
        const falloff = t * t * (3 - 2 * t);
        const invDist = dist > 0.25 ? 1 / dist : 0;
        const nx = dx * invDist;
        const nz = dz * invDist;
        // Tangential swirl perpendicular to radial inward vector
        const tx = -nz * h.spinDir;
        const tz = nx * h.spinDir;
        res.forceX += (nx * h.pullStrength + tx * h.swirlStrength) * falloff;
        res.forceZ += (nz * h.pullStrength + tz * h.swirlStrength) * falloff;
        res.staminaDrainPerSec += h.staminaDrainPerSec * falloff;
        if (falloff > strongestWeight) {
          strongestWeight = falloff;
          res.activeHazardId = h.id;
          res.activeHazardTitle = h.title;
          res.activeHazardKind = 'whirlpool';
        }
      }
    } else {
      const angle = timeSec * h.driftSpeed + h.phase;
      const cx = h.x + Math.sin(angle) * h.driftAmplitude;
      const cz = h.z + Math.cos(angle * 0.72) * (h.driftAmplitude * 0.6);
      const dist = Math.hypot(x - cx, z - cz);
      if (dist < h.radius) {
        const t = 1 - dist / h.radius;
        const falloff = t * t * (3 - 2 * t);
        const density = (1 - h.visibilityFactor) * falloff;
        if (density > res.fogDensity) res.fogDensity = density;
        res.forceX += h.currentDriftX * falloff;
        res.forceZ += h.currentDriftZ * falloff;
        if (h.rowingPenalty * falloff > res.rowingPenalty) {
          res.rowingPenalty = h.rowingPenalty * falloff;
        }
        if (falloff * 0.85 > strongestWeight) {
          strongestWeight = falloff * 0.85;
          res.activeHazardId = h.id;
          res.activeHazardTitle = h.title;
          res.activeHazardKind = 'fog_bank';
        }
      }
    }
  }

  return res;
}
