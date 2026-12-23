import type { ClassId } from './classes';
import { CONSUMABLE_MAX_CARRY, type ConsumableId } from './consumables';
import {
  FORAGE_MATERIAL_IDS,
  type ForageMaterialId,
  type MaterialInventory,
} from './foraging';

// ============================================================================
// BRETON BREWING RECIPES & RUNIC WEAPON FORGE TIERS (V15)
// Pure TypeScript config (zero Three.js runtime deps).
// ============================================================================

export interface CraftCost {
  materials: Partial<Record<ForageMaterialId, number>>;
  essenceYs: number;
}

export type BrewRecipeId =
  | 'brew_cidre_ker_ys'
  | 'brew_baume_tourbe'
  | 'brew_huile_lanterne'
  | 'brew_sel_iroise';

export interface BrewRecipeDef {
  id: BrewRecipeId;
  consumableId: ConsumableId;
  title: string;
  subtitle: string;
  description: string;
  yieldQty: number;
  maxCarry: number;
  costs: CraftCost;
}

export const BREW_RECIPES: ReadonlyArray<BrewRecipeDef> = [
  {
    id: 'brew_cidre_ker_ys',
    consumableId: 'cidre_ker_ys',
    title: 'Cidre de Ker-Ys',
    subtitle: 'Brassage du Foyer · Soin',
    description:
      'Presse les pommes sauvages du hameau avec une poignée de bruyère sèche pour obtenir une gourde de cidre qui restaure 45% des PV max.',
    yieldQty: 1,
    maxCarry: CONSUMABLE_MAX_CARRY,
    costs: {
      materials: {
        pommes_ker_ys: 2,
        bruyere_crozon: 1,
      },
      essenceYs: 0,
    },
  },
  {
    id: 'brew_baume_tourbe',
    consumableId: 'baume_tourbe',
    title: 'Baume de Tourbe',
    subtitle: 'Onguent des Marais · Purge & Bouclier',
    description:
      'Mélange la tourbe noire du Yeun à la résine de bruyère pour purger les afflictions et revêtir 30 points de Bouclier en combat.',
    yieldQty: 1,
    maxCarry: CONSUMABLE_MAX_CARRY,
    costs: {
      materials: {
        tourbe_noire: 2,
        bruyere_crozon: 1,
      },
      essenceYs: 0,
    },
  },
  {
    id: 'brew_huile_lanterne',
    consumableId: 'huile_lanterne',
    title: 'Huile de Lanterne',
    subtitle: 'Distillation du Veilleur · Élan & QTE',
    description:
      'Clarifie les brins de bruyère avec le sel fin d’Iroise et le moût de pomme pour raviver la flamme (+2 Élan et fenêtres élargies).',
    yieldQty: 1,
    maxCarry: CONSUMABLE_MAX_CARRY,
    costs: {
      materials: {
        bruyere_crozon: 2,
        pommes_ker_ys: 1,
        sel_iroise: 1,
      },
      essenceYs: 0,
    },
  },
  {
    id: 'brew_sel_iroise',
    consumableId: 'sel_iroise',
    title: "Sel d'Iroise Consacré",
    subtitle: 'Élixir Runique · Brisure & Anti-Cuirasse',
    description:
      "Calcination des cristaux d'Iroise sur braise de tourbe, scellés d'une larme d'Essence d'Ys pour briser Carapace de Quartz et Voile d'Airain.",
    yieldQty: 1,
    maxCarry: CONSUMABLE_MAX_CARRY,
    costs: {
      materials: {
        sel_iroise: 2,
        tourbe_noire: 1,
      },
      essenceYs: 1,
    },
  },
];

export type WeaponUpgradeTier = 0 | 1 | 2 | 3;

export const MAX_WEAPON_UPGRADE_TIER: WeaponUpgradeTier = 3;

export interface WeaponUpgradeTierDef {
  tier: WeaponUpgradeTier;
  badge: string;
  title: string;
  subtitle: string;
  description: string;
  /** Flat attack damage bonus added to combat strikes & skills */
  atkBonus: number;
  /** Flat posture/break damage bonus added to strikes & skills */
  breakBonus: number;
  /** Proportional damage multiplier bonus (e.g. 0.12 = +12%) */
  atkMultiplierBonus: number;
  /** Emissive runic blade glow intensity (0 = unenchanted, 1.55 = Forge d'Ys aura) */
  runicGlowIntensity: number;
  /** Visual shimmer speed for runic blade veins */
  runicPulseSpeed: number;
  costs: CraftCost;
}

export const WEAPON_UPGRADE_TIERS: Record<WeaponUpgradeTier, WeaponUpgradeTierDef> = {
  0: {
    tier: 0,
    badge: 'Base',
    title: "Fer d'Origine",
    subtitle: 'Arme non trempée',
    description:
      'Acier et bois de Cornouaille forgés avant votre arrivée à Ker-Ys. Solide, mais encore muet face au Voile.',
    atkBonus: 0,
    breakBonus: 0,
    atkMultiplierBonus: 0,
    runicGlowIntensity: 0,
    runicPulseSpeed: 0,
    costs: {
      materials: {},
      essenceYs: 0,
    },
  },
  1: {
    tier: 1,
    badge: '+1',
    title: 'Trempe du Sel',
    subtitle: 'Première trempe marine',
    description:
      "L'arme est trempée dans la saumure d'Iroise et l'Essence d'Ys ; de fines veines pâles s'éveillent le long du fer.",
    atkBonus: 6,
    breakBonus: 8,
    atkMultiplierBonus: 0.12,
    runicGlowIntensity: 0.45,
    runicPulseSpeed: 1.4,
    costs: {
      materials: {
        sel_iroise: 2,
        bruyere_crozon: 2,
      },
      essenceYs: 1,
    },
  },
  2: {
    tier: 2,
    badge: '+2',
    title: "Gravure d'Armorique",
    subtitle: 'Runes profondes des landes',
    description:
      'Des entailles oghamiques noircies à la tourbe retiennent la clarté du Voile, alourdissant chaque frappe et chaque brisure.',
    atkBonus: 13,
    breakBonus: 16,
    atkMultiplierBonus: 0.25,
    runicGlowIntensity: 0.95,
    runicPulseSpeed: 2.1,
    costs: {
      materials: {
        tourbe_noire: 3,
        sel_iroise: 2,
        bruyere_crozon: 2,
      },
      essenceYs: 3,
    },
  },
  3: {
    tier: 3,
    badge: '+3',
    title: "Forge d'Ys",
    subtitle: 'Maîtrise de la cité engloutie',
    description:
      "Trempe suprême scellée par l'Essence d'Ys et les essences des cinq terres du Finistère. L'arme rayonne d'une aura runique vive qui fend le glas.",
    atkBonus: 22,
    breakBonus: 26,
    atkMultiplierBonus: 0.4,
    runicGlowIntensity: 1.55,
    runicPulseSpeed: 3.0,
    costs: {
      materials: {
        bruyere_crozon: 3,
        tourbe_noire: 3,
        sel_iroise: 3,
        pommes_ker_ys: 2,
      },
      essenceYs: 5,
    },
  },
};

export const WEAPON_UPGRADE_TIER_LIST: ReadonlyArray<WeaponUpgradeTierDef> = [
  WEAPON_UPGRADE_TIERS[0],
  WEAPON_UPGRADE_TIERS[1],
  WEAPON_UPGRADE_TIERS[2],
  WEAPON_UPGRADE_TIERS[3],
];

export interface ClassWeaponForgeConfig {
  classId: ClassId;
  baseWeaponName: string;
  tierNames: Record<WeaponUpgradeTier, string>;
  runicGlowColor: string;
  runicSecondaryColor: string;
  forgeFlavor: string;
}

export const CLASS_WEAPON_FORGE_CONFIG: Record<ClassId, ClassWeaponForgeConfig> = {
  'garde-menhir': {
    classId: 'garde-menhir',
    baseWeaponName: 'Marteau Runique',
    tierNames: {
      0: 'Marteau de Granit',
      1: 'Marteau Trempé du Sel +1',
      2: 'Brise-Faille Armoricain +2',
      3: "Masse Sismique d'Ys +3",
    },
    runicGlowColor: '#4cf2df',
    runicSecondaryColor: '#98fff4',
    forgeFlavor:
      'Chaque trempe grave plus profondément les sceaux des alignements dans la tête de granit cerclée de fer.',
  },
  'passeur-ecume': {
    classId: 'passeur-ecume',
    baseWeaponName: "Sabre d'Abordage",
    tierNames: {
      0: "Sabre d'Abordage",
      1: "Sabre d'Écume Salée +1",
      2: "Lame-Marée d'Iroise +2",
      3: "Sabre des Écueils d'Ys +3",
    },
    runicGlowColor: '#6be5f5',
    runicSecondaryColor: '#d4f6ff',
    forgeFlavor:
      "Le tranchant courbé boit le sel d'Iroise jusqu'à chanter dans le suroît comme un hauban tendu.",
  },
  'barde-tisseur': {
    classId: 'barde-tisseur',
    baseWeaponName: 'Bâton Gravé',
    tierNames: {
      0: 'Bâton de Chêne Gravé',
      1: 'Bâton des Accords Salins +1',
      2: 'Sceptre des Gwerzioù +2',
      3: "Diapason Englouti d'Ys +3",
    },
    runicGlowColor: '#e5bc5c',
    runicSecondaryColor: '#a9f5d8',
    forgeFlavor:
      "Les incrustations d'airain et d'essence accordent le bois ancien au timbre exact des cloches englouties.",
  },
  'ombrier-yeun': {
    classId: 'ombrier-yeun',
    baseWeaponName: 'Serpe Rituelle',
    tierNames: {
      0: 'Serpe des Ronces',
      1: 'Serpe du Sel Pâle +1',
      2: 'Faucille de Tourbe Noire +2',
      3: "Faux du Seuil d'Ys +3",
    },
    runicGlowColor: '#5ef7be',
    runicSecondaryColor: '#2ea884',
    forgeFlavor:
      "Trempée dans la tourbe du Youdig, la lame recourbée tranche la brume de l'Annwn sans un bruit.",
  },
};

export function getWeaponUpgradeStats(tier: WeaponUpgradeTier): WeaponUpgradeTierDef {
  return WEAPON_UPGRADE_TIERS[tier] ?? WEAPON_UPGRADE_TIERS[0];
}

export function getNextWeaponUpgradeTier(
  tier: WeaponUpgradeTier
): WeaponUpgradeTierDef | null {
  if (tier >= MAX_WEAPON_UPGRADE_TIER) return null;
  const next = (tier + 1) as WeaponUpgradeTier;
  return WEAPON_UPGRADE_TIERS[next];
}

export function getClassWeaponTitle(classId: ClassId, tier: WeaponUpgradeTier): string {
  const cfg = CLASS_WEAPON_FORGE_CONFIG[classId];
  return cfg ? cfg.tierNames[tier] : WEAPON_UPGRADE_TIERS[tier].title;
}

export function getBrewRecipeById(id: BrewRecipeId): BrewRecipeDef | undefined {
  return BREW_RECIPES.find((recipe) => recipe.id === id);
}

export function getBrewRecipeForConsumable(
  consumableId: ConsumableId
): BrewRecipeDef | undefined {
  return BREW_RECIPES.find((recipe) => recipe.consumableId === consumableId);
}

export function canAffordCosts(
  materials: Partial<Record<ForageMaterialId, number>>,
  essenceYs: number,
  costs: CraftCost
): boolean {
  const safeEssence = Number.isFinite(essenceYs) ? essenceYs : 0;
  if (safeEssence < costs.essenceYs) return false;
  for (const id of FORAGE_MATERIAL_IDS) {
    const required = costs.materials[id] ?? 0;
    if (required > 0) {
      const owned = materials[id] ?? 0;
      if (!Number.isFinite(owned) || owned < required) return false;
    }
  }
  return true;
}

export function deductCraftCosts(
  materials: MaterialInventory,
  essenceYs: number,
  costs: CraftCost
): { materials: MaterialInventory; essenceYs: number } {
  const nextMaterials: MaterialInventory = { ...materials };
  for (const id of FORAGE_MATERIAL_IDS) {
    const required = costs.materials[id] ?? 0;
    if (required > 0) {
      nextMaterials[id] = Math.max(0, (nextMaterials[id] ?? 0) - required);
    }
  }
  return {
    materials: nextMaterials,
    essenceYs: Math.max(0, Math.floor(essenceYs) - costs.essenceYs),
  };
}

export function sanitizeWeaponUpgradeTier(raw: unknown): WeaponUpgradeTier {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  const n = Math.floor(raw);
  if (n <= 0) return 0;
  if (n === 1) return 1;
  if (n === 2) return 2;
  return 3;
}
