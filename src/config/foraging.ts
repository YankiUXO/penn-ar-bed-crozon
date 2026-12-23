import { getTerrainHeight, type Vec3Tuple, type WorldRegionId } from './crozonWorld';

// ============================================================================
// BRETON REGIONAL FORAGING MATERIALS & DETERMINISTIC HARVEST NODES (V15)
// Pure TypeScript config (zero Three.js runtime deps).
// ============================================================================

export type ForageMaterialId =
  | 'bruyere_crozon'
  | 'tourbe_noire'
  | 'sel_iroise'
  | 'pommes_ker_ys';

export type ResourceId = ForageMaterialId | 'essence_ys';

export type MaterialInventory = Record<ForageMaterialId, number>;

export const MATERIAL_MAX_STACK = 99;
export const ESSENCE_YS_MAX = 99;

export interface ForageMaterialDef {
  id: ForageMaterialId;
  name: string;
  shortLabel: string;
  description: string;
  loreHint: string;
  regionHint: string;
  accentColor: string;
  secondaryColor: string;
}

export interface EssenceYsMetaDef {
  id: 'essence_ys';
  name: string;
  shortLabel: string;
  description: string;
  sourceHint: string;
  accentColor: string;
  secondaryColor: string;
}

export interface ForageNodeDef {
  id: string;
  materialId: ForageMaterialId;
  regionId: WorldRegionId;
  label: string;
  x: number;
  z: number;
  yieldQty: number;
  interactRadius: number;
  visualScale: number;
  seed: number;
}

export const ESSENCE_YS_META: EssenceYsMetaDef = {
  id: 'essence_ys',
  name: "Essence d'Ys",
  shortLabel: 'Essence',
  description:
    "Lueur d'airain et d'écume condensée issue des failles de la cité engloutie. Indispensable à la trempe runique des armes et aux élixirs consacrés.",
  sourceHint:
    'Pierres maudites purifiées, sanctuaires du Finistère, épaves en mer et secrets anciens.',
  accentColor: '#56e8dc',
  secondaryColor: '#e5b84b',
};

export const FORAGE_MATERIALS: Record<ForageMaterialId, ForageMaterialDef> = {
  bruyere_crozon: {
    id: 'bruyere_crozon',
    name: 'Bruyère de Crozon',
    shortLabel: 'Bruyère',
    description:
      'Brins pourpres et résineux arrachés aux landes battues par le suroît. Base aromatique des huiles et infusions du veilleur.',
    loreHint:
      'Les anciens faisaient brûler la bruyère sèche devant les seuils pour éloigner le froid du Voile.',
    regionHint: 'Landes de Crozon, Pointe de Pen-Hir & crêtes des Arrée',
    accentColor: '#b565a7',
    secondaryColor: '#596b4d',
  },
  tourbe_noire: {
    id: 'tourbe_noire',
    name: 'Tourbe Noire',
    shortLabel: 'Tourbe',
    description:
      'Motte dense et sombre découpée sur les berges fermes du Yeun Elez et des versants de Brasparts. Absorbe le sel et lie les baumes.',
    loreHint:
      'Séchée près de l’âtre, elle dégage une fumée âcre qui apaise les brûlures d’Iroise.',
    regionHint: 'Berges du Yeun Elez & versants de Brasparts',
    accentColor: '#4c7a67',
    secondaryColor: '#2d2824',
  },
  sel_iroise: {
    id: 'sel_iroise',
    name: "Sel d'Iroise",
    shortLabel: 'Sel brut',
    description:
      'Cristaux gris-blancs déposés par les embruns sur les grèves et corniches de granit. Trempe l’acier et fend les carapaces spectrales.',
    loreHint:
      'Récolté à marée basse dans les vasques de Crozon et de Pen-Hir avant que la brume ne le dissolve.',
    regionHint: 'Grèves de la Crique, Anse Est & falaises de Pen-Hir',
    accentColor: '#c8dce8',
    secondaryColor: '#769cb5',
  },
  pommes_ker_ys: {
    id: 'pommes_ker_ys',
    name: 'Pommes de Ker-Ys',
    shortLabel: 'Pommes',
    description:
      'Petites pommes sauvages à peau rousse cueillies aux vieux vergers du hameau et du vallon. Pressées en cidre vigoureux.',
    loreHint:
      'Leur jus âpre réchauffe le sang des guetteurs même sous les grains de novembre.',
    regionHint: 'Hameau de Ker-Ys, Vallon du Ruisseau & Tumulus',
    accentColor: '#d97a3a',
    secondaryColor: '#8f3928',
  },
};

export const FORAGE_MATERIAL_IDS: ReadonlyArray<ForageMaterialId> = [
  'bruyere_crozon',
  'tourbe_noire',
  'sel_iroise',
  'pommes_ker_ys',
];

export const FORAGE_MATERIAL_LIST: ReadonlyArray<ForageMaterialDef> = [
  FORAGE_MATERIALS.bruyere_crozon,
  FORAGE_MATERIALS.tourbe_noire,
  FORAGE_MATERIALS.sel_iroise,
  FORAGE_MATERIALS.pommes_ker_ys,
];

/**
 * 28 deterministic Breton harvest nodes distributed across all 5 major Finistère zones:
 * - Hamlet / Creek / Barrow (7)
 * - Crozon Cove & Anse Est (6)
 * - Pointe de Pen-Hir (5)
 * - Marais du Yeun Elez dry margins (5)
 * - Mont Saint-Michel de Brasparts & Roc'h Ruz (5)
 *
 * Every coordinate is verified against public/world/finistere_dem.bin, finistere_masks.png,
 * water tables (Ocean 0.0m, Creek 6.75m, Yeun Elez 22.0m), and worldColliders.ts.
 */
export const FORAGE_NODES: ReadonlyArray<ForageNodeDef> = [
  // --- Hameau de Ker-Ys, Ruisseau & Tumulus (7) ---
  {
    id: 'fg_hamlet_orchard_se',
    materialId: 'pommes_ker_ys',
    regionId: 'hamlet',
    label: 'Pommier du Verger Sud',
    x: 11.2,
    z: 105.5,
    yieldQty: 2,
    interactRadius: 2.5,
    visualScale: 1.08,
    seed: 101,
  },
  {
    id: 'fg_hamlet_orchard_nw',
    materialId: 'pommes_ker_ys',
    regionId: 'hamlet',
    label: 'Pommier de la Haie Ouest',
    x: -14.2,
    z: 84.5,
    yieldQty: 1,
    interactRadius: 2.4,
    visualScale: 0.96,
    seed: 109,
  },
  {
    id: 'fg_hamlet_west_lane_apples',
    materialId: 'pommes_ker_ys',
    regionId: 'hamlet',
    label: 'Verger Sauvage du Chemin',
    x: -54.0,
    z: 122.0,
    yieldQty: 2,
    interactRadius: 2.5,
    visualScale: 1.12,
    seed: 117,
  },
  {
    id: 'fg_creek_south_apples',
    materialId: 'pommes_ker_ys',
    regionId: 'creek',
    label: 'Pommes du Talus Sud',
    x: 3.4,
    z: 82.4,
    yieldQty: 2,
    interactRadius: 2.4,
    visualScale: 1.0,
    seed: 125,
  },
  {
    id: 'fg_creek_north_apples',
    materialId: 'pommes_ker_ys',
    regionId: 'creek',
    label: 'Pommier de la Berge Nord',
    x: 3.0,
    z: 67.2,
    yieldQty: 1,
    interactRadius: 2.4,
    visualScale: 0.98,
    seed: 133,
  },
  {
    id: 'fg_barrow_apples_w',
    materialId: 'pommes_ker_ys',
    regionId: 'barrow',
    label: 'Pommier du Tertre Ouest',
    x: -24.5,
    z: 62.5,
    yieldQty: 2,
    interactRadius: 2.5,
    visualScale: 1.06,
    seed: 141,
  },
  {
    id: 'fg_barrow_heather_e',
    materialId: 'bruyere_crozon',
    regionId: 'barrow',
    label: 'Bruyère des Landes Hautes',
    x: 2.8,
    z: 48.0,
    yieldQty: 2,
    interactRadius: 2.4,
    visualScale: 1.04,
    seed: 149,
  },

  // --- Crique de Crozon & Anse Est (6) ---
  {
    id: 'fg_cove_salt_shore',
    materialId: 'sel_iroise',
    regionId: 'cove',
    label: 'Vasque de Sel de la Grève',
    x: -10.0,
    z: 26.0,
    yieldQty: 2,
    interactRadius: 2.5,
    visualScale: 1.0,
    seed: 201,
  },
  {
    id: 'fg_cove_salt_chapel',
    materialId: 'sel_iroise',
    regionId: 'cove',
    label: "Croûte Saline de l'Îlot",
    x: 18.2,
    z: -18.2,
    yieldQty: 2,
    interactRadius: 2.5,
    visualScale: 0.95,
    seed: 209,
  },
  {
    id: 'fg_cove_heather_overlook',
    materialId: 'bruyere_crozon',
    regionId: 'cove',
    label: 'Bruyère du Belvédère',
    x: -16.8,
    z: 32.8,
    yieldQty: 2,
    interactRadius: 2.4,
    visualScale: 1.1,
    seed: 217,
  },
  {
    id: 'fg_cove_heather_menhir',
    materialId: 'bruyere_crozon',
    regionId: 'cove',
    label: 'Bruyère du Cap Menhir',
    x: -28.0,
    z: 8.0,
    yieldQty: 2,
    interactRadius: 2.4,
    visualScale: 1.05,
    seed: 225,
  },
  {
    id: 'fg_east_cove_salt_1',
    materialId: 'sel_iroise',
    regionId: 'cove',
    label: "Cristaux de l'Anse Est",
    x: 214.0,
    z: -17.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.08,
    seed: 233,
  },
  {
    id: 'fg_east_cove_salt_2',
    materialId: 'sel_iroise',
    regionId: 'cove',
    label: 'Corniche Salée de Morgat',
    x: 222.0,
    z: -4.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.02,
    seed: 241,
  },

  // --- Pointe de Pen-Hir (5) ---
  {
    id: 'fg_penhir_salt_ramp',
    materialId: 'sel_iroise',
    regionId: 'pen_hir',
    label: 'Sel de la Cale de Pen-Hir',
    x: -254.0,
    z: -18.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.06,
    seed: 301,
  },
  {
    id: 'fg_penhir_salt_shelf',
    materialId: 'sel_iroise',
    regionId: 'pen_hir',
    label: 'Dépôt Salin du Promontoire',
    x: -192.0,
    z: 18.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.12,
    seed: 309,
  },
  {
    id: 'fg_penhir_heather_east',
    materialId: 'bruyere_crozon',
    regionId: 'pen_hir',
    label: 'Lande Pourpre de Pen-Hir',
    x: -164.0,
    z: 84.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.14,
    seed: 317,
  },
  {
    id: 'fg_penhir_heather_ridge',
    materialId: 'bruyere_crozon',
    regionId: 'pen_hir',
    label: 'Bruyère du Vent de Suroît',
    x: -222.0,
    z: 68.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.08,
    seed: 325,
  },
  {
    id: 'fg_penhir_heather_headland',
    materialId: 'bruyere_crozon',
    regionId: 'pen_hir',
    label: 'Touffe du Plateau de Pen-Hir',
    x: -260.0,
    z: 60.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.18,
    seed: 333,
  },

  // --- Marais du Yeun Elez (5) ---
  {
    id: 'fg_yeun_peat_west_n',
    materialId: 'tourbe_noire',
    regionId: 'yeun_elez',
    label: 'Veine de Tourbe Ouest',
    x: 142.0,
    z: 436.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.1,
    seed: 401,
  },
  {
    id: 'fg_yeun_peat_west_s',
    materialId: 'tourbe_noire',
    regionId: 'yeun_elez',
    label: 'Berge Sombre du Yeun',
    x: 132.0,
    z: 468.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.04,
    seed: 409,
  },
  {
    id: 'fg_yeun_peat_north',
    materialId: 'tourbe_noire',
    regionId: 'yeun_elez',
    label: 'Tourbière du Seuil Nord',
    x: 225.0,
    z: 390.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.12,
    seed: 417,
  },
  {
    id: 'fg_yeun_peat_youdig',
    materialId: 'tourbe_noire',
    regionId: 'yeun_elez',
    label: 'Tourbe Noire du Youdig',
    x: 269.0,
    z: 527.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.0,
    seed: 425,
  },
  {
    id: 'fg_yeun_peat_east',
    materialId: 'tourbe_noire',
    regionId: 'yeun_elez',
    label: 'Talus Tourbeux Est',
    x: 385.0,
    z: 402.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.15,
    seed: 433,
  },

  // --- Mont Saint-Michel de Brasparts & Roc'h Ruz (5) ---
  {
    id: 'fg_brasparts_apples_trail',
    materialId: 'pommes_ker_ys',
    regionId: 'brasparts',
    label: 'Pommier de la Croisée',
    x: 112.0,
    z: 206.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.08,
    seed: 501,
  },
  {
    id: 'fg_brasparts_peat_west',
    materialId: 'tourbe_noire',
    regionId: 'brasparts',
    label: 'Tourbe du Vallon de Brasparts',
    x: 124.0,
    z: 318.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.05,
    seed: 509,
  },
  {
    id: 'fg_brasparts_peat_south',
    materialId: 'tourbe_noire',
    regionId: 'brasparts',
    label: 'Veine du Versant Sud',
    x: 266.0,
    z: 308.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.12,
    seed: 517,
  },
  {
    id: 'fg_arree_heather_trevezel',
    materialId: 'bruyere_crozon',
    regionId: 'roch_ruz',
    label: 'Bruyère des Crêtes de Trévézel',
    x: 452.0,
    z: 310.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.1,
    seed: 525,
  },
  {
    id: 'fg_arree_heather_roch_ruz',
    materialId: 'bruyere_crozon',
    regionId: 'roch_ruz',
    label: "Lande Haute de Roc'h Ruz",
    x: 498.0,
    z: 390.0,
    yieldQty: 2,
    interactRadius: 2.6,
    visualScale: 1.16,
    seed: 533,
  },
];

function clampMaterialQty(n: number): number {
  return Math.max(0, Math.min(MATERIAL_MAX_STACK, Math.floor(n)));
}

export function getForageNodePosition(node: Pick<ForageNodeDef, 'x' | 'z'>): Vec3Tuple {
  return {
    x: node.x,
    y: getTerrainHeight(node.x, node.z),
    z: node.z,
  };
}

export function getForageNodeById(id: string): ForageNodeDef | undefined {
  return FORAGE_NODES.find((node) => node.id === id);
}

export function getForageNodesByRegion(regionId: WorldRegionId): ForageNodeDef[] {
  return FORAGE_NODES.filter((node) => node.regionId === regionId);
}

export function createEmptyMaterialInventory(): MaterialInventory {
  return {
    bruyere_crozon: 0,
    tourbe_noire: 0,
    sel_iroise: 0,
    pommes_ker_ys: 0,
  };
}

export function addMaterial(
  current: MaterialInventory,
  id: ForageMaterialId,
  qty = 1
): MaterialInventory {
  return {
    ...current,
    [id]: clampMaterialQty((current[id] ?? 0) + qty),
  };
}

export function sanitizeMaterialInventory(raw: unknown): MaterialInventory {
  const out = createEmptyMaterialInventory();
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  for (const id of FORAGE_MATERIAL_IDS) {
    const val = obj[id];
    if (typeof val === 'number' && Number.isFinite(val)) {
      out[id] = clampMaterialQty(val);
    }
  }
  return out;
}
