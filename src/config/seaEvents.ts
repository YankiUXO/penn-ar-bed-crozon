import crozonEntities from '../../data/world/crozon_rade.entities.json';
import penHirEntities from '../../data/world/pen_hir.entities.json';
import type { ConsumableId } from './consumables';
import type { ForageMaterialId } from './foraging';
import type { EnemyArchetypeId, WorldRegionId, ZoneId } from './worldContract';

// ============================================================================
// FINISTÈRE NAUTICAL EVENTS, SALVAGE, SEA HAZARDS & HIDDEN COVES (V2 HD-2D)
// Coordinates are sourced from data/world/*.entities.json (shared TS/Python).
// Zero Three.js / zero crozonWorld imports.
// ============================================================================

export type SeaSalvageId =
  | 'salvage_fog_chest'
  | 'salvage_cove_drift'
  | 'wreck_iroise'
  | 'salvage_east_approach'
  | 'salvage_pen_hir_abyss';

export interface SeaSalvageNodeDef {
  id: SeaSalvageId;
  title: string;
  subtitle: string;
  zoneId: ZoneId;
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
  zoneId: ZoneId;
  x: number;
  z: number;
  radius: number;
  pullStrength: number;
  swirlStrength: number;
  staminaDrainPerSec: number;
  spinDir: 1 | -1;
}

export interface SeaFogBankDef {
  id: string;
  kind: 'fog_bank';
  title: string;
  zoneId: ZoneId;
  x: number;
  z: number;
  radius: number;
  driftAmplitude: number;
  driftSpeed: number;
  phase: number;
  visibilityFactor: number;
  currentDriftX: number;
  currentDriftZ: number;
  rowingPenalty: number;
}

export type SeaHazardDef = SeaWhirlpoolDef | SeaFogBankDef;

export type HiddenCoveId = 'cove_cloches_noyees' | 'cove_fanal_eteint';

export interface HiddenCoveDef {
  id: HiddenCoveId;
  title: string;
  subtitle: string;
  zoneId: ZoneId;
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
  zoneId: ZoneId;
  regionId: WorldRegionId;
  x: number;
  z: number;
  interactRadius: number;
  essenceYs: number;
  xpReward: number;
  materialRewards: Partial<Record<ForageMaterialId, number>>;
  consumableRewards: ReadonlyArray<ConsumableId>;
  enemies: ReadonlyArray<EnemyArchetypeId>;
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
    id: 'salvage_fog_chest',
    title: 'Coffre du Banc de Brume',
    subtitle: 'Épave voilée · Est de la Rade',
    zoneId: 'crozon_rade',
    regionId: 'open_sea',
    x: crozonEntities.seaSalvage.salvage_fog_chest.x,
    z: crozonEntities.seaSalvage.salvage_fog_chest.z,
    interactRadius: 8,
    essenceYs: 2,
    xpReward: 40,
    materialRewards: { sel_iroise: 2, bruyere_crozon: 1 },
    consumableReward: 'huile_lanterne',
    loreTitle: 'Coffre dissimulé dans la Brume Est',
    loreExcerpt:
      "Un coffre cerclé de fer caché au cœur du banc de brume dérivant. Son registre mentionne l'huile du fanal de la Chapelle.",
    seed: 701,
  },
  {
    id: 'salvage_cove_drift',
    title: 'Bouée du Caboteur',
    subtitle: 'Bouée dérivante · Passe Centrale',
    zoneId: 'crozon_rade',
    regionId: 'open_sea',
    x: crozonEntities.seaSalvage.salvage_cove_drift.x,
    z: crozonEntities.seaSalvage.salvage_cove_drift.z,
    interactRadius: 7.5,
    essenceYs: 1,
    xpReward: 28,
    materialRewards: { sel_iroise: 2 },
    consumableReward: 'cidre_ker_ys',
    loreTitle: 'Épave du Caboteur de Crozon',
    loreExcerpt:
      "Une bouée de liège noirci retenant encore une caisse sèche entre Ker-Ys et le remous central.",
    seed: 709,
  },
  {
    id: 'wreck_iroise',
    title: "Épave d'Iroise",
    subtitle: 'Carcasse secrète · Rade Sud-Est',
    zoneId: 'crozon_rade',
    regionId: 'open_sea',
    x: crozonEntities.seaSalvage.wreck_iroise.x,
    z: crozonEntities.seaSalvage.wreck_iroise.z,
    interactRadius: 8,
    essenceYs: 3,
    xpReward: 55,
    materialRewards: { sel_iroise: 3, tourbe_noire: 1 },
    consumableReward: 'sel_iroise',
    loreTitle: 'La Nef Perdue de Soazig',
    loreExcerpt:
      "Une carcasse à demi noyée révélée par Soazig la Contrebandière — sa cale regorge de sel et d'Essence d'Ys.",
    seed: 717,
  },
  {
    id: 'salvage_east_approach',
    title: 'Barrique de la Chapelle',
    subtitle: 'Chenal Nord-Est · Approche de l’Îlot',
    zoneId: 'crozon_rade',
    regionId: 'open_sea',
    x: crozonEntities.seaSalvage.salvage_east_approach.x,
    z: crozonEntities.seaSalvage.salvage_east_approach.z,
    interactRadius: 7.5,
    essenceYs: 1,
    xpReward: 32,
    materialRewards: { sel_iroise: 1, pommes_ker_ys: 2 },
    consumableReward: 'baume_tourbe',
    loreTitle: 'Tonneau de Ravitaillement',
    loreExcerpt:
      "Un fût poissé au goudron dérivant entre la passe centrale et le débarcadère de la Chapelle.",
    seed: 725,
  },
  {
    id: 'salvage_pen_hir_abyss',
    title: 'Épave des Abysses de Pen-Hir',
    subtitle: 'Carcasse éventrée · Chenal des Tas de Pois',
    zoneId: 'pen_hir',
    regionId: 'open_sea',
    x: penHirEntities.seaSalvage.salvage_pen_hir_abyss.x,
    z: penHirEntities.seaSalvage.salvage_pen_hir_abyss.z,
    interactRadius: 8.5,
    essenceYs: 3,
    xpReward: 65,
    materialRewards: { sel_iroise: 3, tourbe_noire: 2 },
    consumableReward: 'huile_lanterne',
    loreTitle: 'La Cale Engloutie des Tas de Pois',
    loreExcerpt:
      "Signalée par Malo le Naufrageur, cette épave coincée entre deux aiguilles de grès renferme une cargaison intacte d'huile et d'Essence d'Ys.",
    seed: 733,
  },
];

export const SEA_HAZARDS: ReadonlyArray<SeaHazardDef> = [
  {
    id: 'whirlpool_central',
    kind: 'whirlpool',
    title: 'Remous du Suroît',
    zoneId: 'crozon_rade',
    x: crozonEntities.seaHazards.whirlpool_central.x,
    z: crozonEntities.seaHazards.whirlpool_central.z,
    radius: crozonEntities.seaHazards.whirlpool_central.radius,
    pullStrength: 3.4,
    swirlStrength: 2.2,
    staminaDrainPerSec: 6.5,
    spinDir: 1,
  },
  {
    id: 'fog_bank_east',
    kind: 'fog_bank',
    title: 'Banc de Brume Est',
    zoneId: 'crozon_rade',
    x: crozonEntities.seaHazards.fog_bank_east.x,
    z: crozonEntities.seaHazards.fog_bank_east.z,
    radius: crozonEntities.seaHazards.fog_bank_east.radius,
    driftAmplitude: 6,
    driftSpeed: 0.14,
    phase: 0.4,
    visibilityFactor: 0.34,
    currentDriftX: 0.95,
    currentDriftZ: -0.45,
    rowingPenalty: 0.18,
  },
  {
    id: 'whirlpool_tas_pois_1',
    kind: 'whirlpool',
    title: 'Tourbillon du Tas de Pois Nord',
    zoneId: 'pen_hir',
    x: penHirEntities.seaHazards.whirlpool_tas_pois_1.x,
    z: penHirEntities.seaHazards.whirlpool_tas_pois_1.z,
    radius: penHirEntities.seaHazards.whirlpool_tas_pois_1.radius,
    pullStrength: 3.8,
    swirlStrength: 2.6,
    staminaDrainPerSec: 7.5,
    spinDir: 1,
  },
  {
    id: 'whirlpool_tas_pois_2',
    kind: 'whirlpool',
    title: 'Gouffre des Aiguilles',
    zoneId: 'pen_hir',
    x: penHirEntities.seaHazards.whirlpool_tas_pois_2.x,
    z: penHirEntities.seaHazards.whirlpool_tas_pois_2.z,
    radius: penHirEntities.seaHazards.whirlpool_tas_pois_2.radius,
    pullStrength: 3.6,
    swirlStrength: 2.4,
    staminaDrainPerSec: 7.0,
    spinDir: -1,
  },
  {
    id: 'fog_bank_pen_hir',
    kind: 'fog_bank',
    title: 'Brume des Tas de Pois',
    zoneId: 'pen_hir',
    x: penHirEntities.seaHazards.fog_bank_pen_hir.x,
    z: penHirEntities.seaHazards.fog_bank_pen_hir.z,
    radius: penHirEntities.seaHazards.fog_bank_pen_hir.radius,
    driftAmplitude: 5,
    driftSpeed: 0.16,
    phase: 1.2,
    visibilityFactor: 0.28,
    currentDriftX: -1.1,
    currentDriftZ: 0.65,
    rowingPenalty: 0.22,
  },
];

export const HIDDEN_COVES: ReadonlyArray<HiddenCoveDef> = [
  {
    id: 'cove_cloches_noyees',
    title: 'Anse des Cloches Noyées',
    subtitle: 'Crique secrète · Revers Nord-Ouest',
    zoneId: 'crozon_rade',
    regionId: 'barrow',
    x: crozonEntities.hiddenCoves.cove_cloches_noyees.x,
    z: crozonEntities.hiddenCoves.cove_cloches_noyees.z,
    discoveryRadius: crozonEntities.hiddenCoves.cove_cloches_noyees.discoveryRadius,
    essenceYs: 2,
    xpReward: 55,
    materialRewards: { sel_iroise: 2, bruyere_crozon: 2 },
    loreEntry: {
      id: 'lore_cove_cloches_noyees',
      title: 'Anse des Cloches Noyées',
      excerpt:
        "À l'abri du promontoire du Menhir, la houle s'engouffre sous une voûte d'ombre où résonne encore le bronze englouti.",
      region: 'barrow',
    },
  },
  {
    id: 'cove_fanal_eteint',
    title: 'Crique du Fanal Éteint',
    subtitle: 'Crique secrète · Revers Est de la Chapelle',
    zoneId: 'crozon_rade',
    regionId: 'cove',
    x: crozonEntities.hiddenCoves.cove_fanal_eteint.x,
    z: crozonEntities.hiddenCoves.cove_fanal_eteint.z,
    discoveryRadius: crozonEntities.hiddenCoves.cove_fanal_eteint.discoveryRadius,
    essenceYs: 2,
    xpReward: 55,
    materialRewards: { sel_iroise: 2, tourbe_noire: 1 },
    loreEntry: {
      id: 'lore_cove_fanal_eteint',
      title: 'Crique du Fanal Éteint',
      excerpt:
        "Derrière l'îlot de la Chapelle, un mouillage oublié conserve les chaînes rouillées d'un ancien feu de côte.",
      region: 'cove',
    },
  },
];

export const SEA_GUARDIAN_BUOY: SeaGuardianBuoyDef = {
  id: 'sea_guardian_bell_buoy',
  title: "Bouée-Cloche de la Vigie d'Ys",
  encounterTitle: "Le Gardien des Abysses d'Ys",
  subtitle: 'Défi maritime · Rade de Crozon',
  zoneId: 'crozon_rade',
  regionId: 'open_sea',
  x: crozonEntities.seaGuardianBuoy.x,
  z: crozonEntities.seaGuardianBuoy.z,
  interactRadius: 9,
  essenceYs: 3,
  xpReward: 145,
  materialRewards: {
    sel_iroise: 3,
    bruyere_crozon: 2,
  },
  consumableRewards: ['sel_iroise', 'huile_lanterne'],
  enemies: ['hurleur_voile', 'lame_brume'],
  afflictionId: 'brulure_sel',
  loreEntry: {
    id: 'lore_sea_guardian_buoy',
    title: "La Bouée-Cloche d'Iroise",
    excerpt:
      "Ancrée au nord de la rade, la bouée-cloche ne tinte que lorsque l'écume tourne au bleu pâle. En y répondant, vous avez brisé son escorte spectrale.",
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

export function evaluateSeaHazardsAt(
  x: number,
  z: number,
  timeSec: number,
  out?: SeaHazardSample,
  zoneId?: ZoneId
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
  const activeZone: ZoneId = zoneId ?? 'crozon_rade';

  for (let i = 0; i < SEA_HAZARDS.length; i++) {
    const h = SEA_HAZARDS[i];
    if (h.zoneId !== activeZone) continue;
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
