export type ConsumableId =
  | 'cidre_ker_ys'
  | 'baume_tourbe'
  | 'huile_lanterne'
  | 'sel_iroise';

export type ConsumableInventory = Record<ConsumableId, number>;

export const CONSUMABLE_MAX_CARRY = 3;
export const LANTERN_HEAL_MAX_CHARGES = 2;

export const BASE_CONSUMABLE_STOCK: Readonly<ConsumableInventory> = {
  cidre_ker_ys: 2,
  baume_tourbe: 1,
  huile_lanterne: 1,
  sel_iroise: 1,
};

export interface ConsumableDef {
  id: ConsumableId;
  name: string;
  shortLabel: string;
  description: string;
  usableInExploration: boolean;
  usableInBattle: boolean;
  accentColor: string;
}

export const CONSUMABLES_CATALOG: Record<ConsumableId, ConsumableDef> = {
  cidre_ker_ys: {
    id: 'cidre_ker_ys',
    name: 'Cidre de Ker-Ys',
    shortLabel: 'Cidre',
    description: 'Restaure 45% de vos PV max. Utilisable en exploration [C] et en combat.',
    usableInExploration: true,
    usableInBattle: true,
    accentColor: '#e5a93c',
  },
  baume_tourbe: {
    id: 'baume_tourbe',
    name: 'Baume de Tourbe',
    shortLabel: 'Baume',
    description: 'Purge les afflictions actives (Sel, Marais) et confère 30 Bouclier.',
    usableInExploration: false,
    usableInBattle: true,
    accentColor: '#4ec9a0',
  },
  huile_lanterne: {
    id: 'huile_lanterne',
    name: 'Huile de Lanterne',
    shortLabel: 'Huile',
    description:
      '+2 Élan immédiats et élargit les prochaines fenêtres de QTE et de défense.',
    usableInExploration: false,
    usableInBattle: true,
    accentColor: '#68d8f8',
  },
  sel_iroise: {
    id: 'sel_iroise',
    name: "Sel d'Iroise",
    shortLabel: 'Sel',
    description:
      "Inflige de lourds dégâts de Brisure et brise Carapace de Quartz / Voile d'Airain.",
    usableInExploration: false,
    usableInBattle: true,
    accentColor: '#d9b8ff',
  },
};

export const CONSUMABLE_LIST: ConsumableDef[] = [
  CONSUMABLES_CATALOG.cidre_ker_ys,
  CONSUMABLES_CATALOG.baume_tourbe,
  CONSUMABLES_CATALOG.huile_lanterne,
  CONSUMABLES_CATALOG.sel_iroise,
];

const CONSUMABLE_IDS: readonly ConsumableId[] = [
  'cidre_ker_ys',
  'baume_tourbe',
  'huile_lanterne',
  'sel_iroise',
];

function clampQty(n: number): number {
  return Math.max(0, Math.min(CONSUMABLE_MAX_CARRY, Math.floor(n)));
}

export function createBaseConsumables(): ConsumableInventory {
  return {
    cidre_ker_ys: BASE_CONSUMABLE_STOCK.cidre_ker_ys,
    baume_tourbe: BASE_CONSUMABLE_STOCK.baume_tourbe,
    huile_lanterne: BASE_CONSUMABLE_STOCK.huile_lanterne,
    sel_iroise: BASE_CONSUMABLE_STOCK.sel_iroise,
  };
}

export function restockConsumablesToBase(current: ConsumableInventory): {
  next: ConsumableInventory;
  refilledAny: boolean;
} {
  const next: ConsumableInventory = { ...current };
  let refilledAny = false;
  for (const id of CONSUMABLE_IDS) {
    const cur = clampQty(current[id] ?? 0);
    const target = Math.min(
      CONSUMABLE_MAX_CARRY,
      Math.max(cur, BASE_CONSUMABLE_STOCK[id])
    );
    next[id] = target;
    if (target > cur) refilledAny = true;
  }
  return { next, refilledAny };
}

export function addConsumable(
  current: ConsumableInventory,
  id: ConsumableId,
  qty = 1
): ConsumableInventory {
  return {
    ...current,
    [id]: clampQty((current[id] ?? 0) + qty),
  };
}

export function sanitizeConsumables(raw: unknown): ConsumableInventory {
  if (!raw || typeof raw !== 'object') return createBaseConsumables();
  const obj = raw as Record<string, unknown>;
  const out = createBaseConsumables();
  for (const id of CONSUMABLE_IDS) {
    const val = obj[id];
    if (typeof val === 'number' && Number.isFinite(val)) {
      out[id] = clampQty(val);
    }
  }
  return out;
}
