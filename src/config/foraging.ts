import crozonEntities from '../../data/world/crozon_rade.entities.json';
import penHirEntities from '../../data/world/pen_hir.entities.json';
import type { WorldRegionId, ZoneId } from './worldContract';

// ============================================================================
// BRETON REGIONAL FORAGING MATERIALS & DETERMINISTIC HARVEST NODES (V2 HD-2D)
// Pure TypeScript config (zero Three.js / zero DEM runtime deps).
// Playable zone coordinates are sourced from data/world/*.entities.json.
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

export interface Vec2Tuple {
  x: number;
  z: number;
}

export interface ForageNodeDef {
  id: string;
  materialId: ForageMaterialId;
  zoneId: ZoneId;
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
    "Lueur d'airain et d'écume condensée issue des failles de la cité engloutie. Indispensable à la trempe runique des armes et aux améliorations du Havre.",
  sourceHint:
    'Pierres maudites purifiées, épaves en rade, secrets anciens et Sonneur Englouti.',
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
    regionHint: 'Havre de Ker-Ys & Promontoire du Menhir',
    accentColor: '#b565a7',
    secondaryColor: '#596b4d',
  },
  tourbe_noire: {
    id: 'tourbe_noire',
    name: 'Tourbe Noire',
    shortLabel: 'Tourbe',
    description:
      'Motte dense et sombre découpée sur les revers humides du promontoire et du Yeun Elez. Absorbe le sel et lie les baumes.',
    loreHint:
      'Séchée près de l’âtre, elle dégage une fumée âcre qui apaise les brûlures d’Iroise.',
    regionHint: 'Promontoire du Menhir & berges du Yeun Elez',
    accentColor: '#4c7a67',
    secondaryColor: '#2d2824',
  },
  sel_iroise: {
    id: 'sel_iroise',
    name: "Sel d'Iroise",
    shortLabel: 'Sel brut',
    description:
      'Cristaux gris-blancs déposés par les embruns sur les grèves et cales de granit. Trempe l’acier et fend les carapaces spectrales.',
    loreHint:
      'Récolté à marée basse sur les roches du Menhir et de la Chapelle avant que la brume ne le dissolve.',
    regionHint: 'Promontoire du Menhir, Îlot de la Chapelle & Pen-Hir',
    accentColor: '#c8dce8',
    secondaryColor: '#769cb5',
  },
  pommes_ker_ys: {
    id: 'pommes_ker_ys',
    name: 'Pommes de Ker-Ys',
    shortLabel: 'Pommes',
    description:
      'Petites pommes sauvages à peau rousse cueillies au vieux verger du havre. Pressées en cidre vigoureux par Katell.',
    loreHint:
      'Leur jus âpre réchauffe le sang des guetteurs même sous les grains de novembre.',
    regionHint: 'Havre de Ker-Ys & Venelle du Lavoir',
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

export const FORAGE_NODES: ReadonlyArray<ForageNodeDef> = [
  // --- Havre de Ker-Ys (SW shore, crozon_rade) ---
  {
    id: 'fg_ker_ys_apples',
    materialId: 'pommes_ker_ys',
    zoneId: 'crozon_rade',
    regionId: 'hamlet',
    label: 'Pommier du Verger de Ker-Ys',
    x: crozonEntities.forageNodes.fg_ker_ys_apples.x,
    z: crozonEntities.forageNodes.fg_ker_ys_apples.z,
    yieldQty: 2,
    interactRadius: 5,
    visualScale: 1.05,
    seed: 101,
  },
  {
    id: 'fg_ker_ys_heather',
    materialId: 'bruyere_crozon',
    zoneId: 'crozon_rade',
    regionId: 'hamlet',
    label: 'Bruyère du Talus de Ker-Ys',
    x: crozonEntities.forageNodes.fg_ker_ys_heather.x,
    z: crozonEntities.forageNodes.fg_ker_ys_heather.z,
    yieldQty: 2,
    interactRadius: 5,
    visualScale: 1.02,
    seed: 109,
  },
  {
    id: 'fg_creek_apples',
    materialId: 'pommes_ker_ys',
    zoneId: 'crozon_rade',
    regionId: 'creek',
    label: 'Verger de la Venelle',
    x: crozonEntities.forageNodes.fg_creek_apples.x,
    z: crozonEntities.forageNodes.fg_creek_apples.z,
    yieldQty: 2,
    interactRadius: 5,
    visualScale: 1.0,
    seed: 117,
  },
  // --- Îlot de la Chapelle (NE island, crozon_rade) ---
  {
    id: 'fg_chapel_salt',
    materialId: 'sel_iroise',
    zoneId: 'crozon_rade',
    regionId: 'cove',
    label: "Croûte Saline de l'Îlot",
    x: crozonEntities.forageNodes.fg_chapel_salt.x,
    z: crozonEntities.forageNodes.fg_chapel_salt.z,
    yieldQty: 2,
    interactRadius: 5,
    visualScale: 0.98,
    seed: 201,
  },
  {
    id: 'fg_chapel_heather',
    materialId: 'bruyere_crozon',
    zoneId: 'crozon_rade',
    regionId: 'cove',
    label: 'Bruyère du Fanal',
    x: crozonEntities.forageNodes.fg_chapel_heather.x,
    z: crozonEntities.forageNodes.fg_chapel_heather.z,
    yieldQty: 2,
    interactRadius: 5,
    visualScale: 1.08,
    seed: 209,
  },
  // --- Promontoire du Menhir (NW bluff, crozon_rade) ---
  {
    id: 'fg_menhir_peat',
    materialId: 'tourbe_noire',
    zoneId: 'crozon_rade',
    regionId: 'barrow',
    label: 'Veine de Tourbe du Promontoire',
    x: crozonEntities.forageNodes.fg_menhir_peat.x,
    z: crozonEntities.forageNodes.fg_menhir_peat.z,
    yieldQty: 2,
    interactRadius: 5,
    visualScale: 1.06,
    seed: 217,
  },
  {
    id: 'fg_menhir_salt',
    materialId: 'sel_iroise',
    zoneId: 'crozon_rade',
    regionId: 'barrow',
    label: 'Vasque de Sel du Cap Menhir',
    x: crozonEntities.forageNodes.fg_menhir_salt.x,
    z: crozonEntities.forageNodes.fg_menhir_salt.z,
    yieldQty: 2,
    interactRadius: 5,
    visualScale: 1.04,
    seed: 225,
  },
  // --- Pointe de Pen-Hir (playable zone) ---
  {
    id: 'forage_pen_hir_salt',
    materialId: 'sel_iroise',
    zoneId: 'pen_hir',
    regionId: 'pen_hir',
    label: 'Sel de la Cale de Pen-Hir',
    x: penHirEntities.forageNodes.forage_pen_hir_salt.x,
    z: penHirEntities.forageNodes.forage_pen_hir_salt.z,
    yieldQty: 3,
    interactRadius: 5,
    visualScale: 1.1,
    seed: 301,
  },
  {
    id: 'forage_pen_hir_heather',
    materialId: 'bruyere_crozon',
    zoneId: 'pen_hir',
    regionId: 'pen_hir',
    label: 'Bruyère de Pen-Hir',
    x: penHirEntities.forageNodes.forage_pen_hir_heather.x,
    z: penHirEntities.forageNodes.forage_pen_hir_heather.z,
    yieldQty: 3,
    interactRadius: 5,
    visualScale: 1.1,
    seed: 309,
  },
  {
    id: 'forage_pen_hir_peat',
    materialId: 'tourbe_noire',
    zoneId: 'pen_hir',
    regionId: 'pen_hir',
    label: 'Tourbe de la Falaise',
    x: penHirEntities.forageNodes.forage_pen_hir_peat.x,
    z: penHirEntities.forageNodes.forage_pen_hir_peat.z,
    yieldQty: 3,
    interactRadius: 5,
    visualScale: 1.08,
    seed: 317,
  },
  {
    id: 'fg_yeun_peat',
    materialId: 'tourbe_noire',
    zoneId: 'yeun_elez',
    regionId: 'yeun_elez',
    label: 'Tourbe Noire du Youdig',
    x: 76,
    z: 88,
    yieldQty: 3,
    interactRadius: 5,
    visualScale: 1.12,
    seed: 401,
  },
  {
    id: 'fg_roch_ruz_heather',
    materialId: 'bruyere_crozon',
    zoneId: 'roch_ruz',
    regionId: 'roch_ruz',
    label: "Lande Haute de Roc'h Ruz",
    x: 92,
    z: 62,
    yieldQty: 3,
    interactRadius: 5,
    visualScale: 1.14,
    seed: 501,
  },
];

function clampMaterialQty(n: number): number {
  return Math.max(0, Math.min(MATERIAL_MAX_STACK, Math.floor(n)));
}

export function getForageNodePosition(node: Pick<ForageNodeDef, 'x' | 'z'>): Vec2Tuple {
  return { x: node.x, z: node.z };
}

export function getForageNodeById(id: string): ForageNodeDef | undefined {
  return FORAGE_NODES.find((node) => node.id === id);
}

export function getForageNodesByRegion(regionId: WorldRegionId): ForageNodeDef[] {
  return FORAGE_NODES.filter((node) => node.regionId === regionId);
}

export function getForageNodesByZone(zoneId: ZoneId): ForageNodeDef[] {
  return FORAGE_NODES.filter((node) => node.zoneId === zoneId);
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
