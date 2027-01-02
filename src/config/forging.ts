import type { ClassId } from './classes';
import type { CombatDomainId } from './combatSnapshot';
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
    atkMultiplierBonus: 0.15,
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
    atkMultiplierBonus: 0.3,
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
    atkMultiplierBonus: 0.45,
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

// ============================================================================
// PHASE 2.2 — GEAR ENHANCEMENT (+0 -> +5) FOR WEAPONS & ARMOR + ENRICHED ALCHEMY
// Coexists with legacy `WeaponUpgradeTier` (0..3) without breaking combatSnapshot.
// ============================================================================

export type GearEnhanceLevel = 0 | 1 | 2 | 3 | 4 | 5;

export const MAX_GEAR_ENHANCE_LEVEL: GearEnhanceLevel = 5;

export interface GearForgeCost extends CraftCost {
  /** Cost in Écus de Bretagne (common RPG currency). */
  ecus: number;
}

export interface GearWeaponForgeTierDef {
  level: GearEnhanceLevel;
  badge: string;
  title: string;
  subtitle: string;
  description: string;
  atkBonus: number;
  breakBonus: number;
  atkMultiplierBonus: number;
  critDamageBonus: number;
  runicGlowIntensity: number;
  runicPulseSpeed: number;
  costs: GearForgeCost;
}

export interface GearArmorForgeTierDef {
  level: GearEnhanceLevel;
  badge: string;
  title: string;
  subtitle: string;
  description: string;
  defenseBonus: number;
  maxHpBonus: number;
  veilResistPct: number;
  costs: GearForgeCost;
}

export const GEAR_WEAPON_FORGE_TIERS: Record<GearEnhanceLevel, GearWeaponForgeTierDef> = {
  0: {
    level: 0,
    badge: 'Base',
    title: "Fer d'Origine",
    subtitle: 'Tranchant non trempé',
    description: "Arme en état d'origine, prête pour la première trempe à l'atelier d'Erwan.",
    atkBonus: 0,
    breakBonus: 0,
    atkMultiplierBonus: 0,
    critDamageBonus: 0,
    runicGlowIntensity: 0,
    runicPulseSpeed: 0,
    costs: { ecus: 0, essenceYs: 0, materials: {} },
  },
  1: {
    level: 1,
    badge: '+1',
    title: 'Trempe du Sel',
    subtitle: 'Affûtage salin de Ker-Ys',
    description:
      "Trempe dans la saumure d'Iroise et l'Essence d'Ys : le fer mord plus franc et éveille un premier fil runique.",
    atkBonus: 5,
    breakBonus: 5,
    atkMultiplierBonus: 0.08,
    critDamageBonus: 0,
    runicGlowIntensity: 0.35,
    runicPulseSpeed: 1.25,
    costs: {
      ecus: 35,
      essenceYs: 1,
      materials: { sel_iroise: 2, bruyere_crozon: 1 },
    },
  },
  2: {
    level: 2,
    badge: '+2',
    title: 'Ciselure de Cornouaille',
    subtitle: 'Gorge équilibrée au marteau',
    description:
      'Erwan évide et rééquilibre la lame sur son enclume, alourdissant la frappe et la précision des temps critiques.',
    atkBonus: 11,
    breakBonus: 11,
    atkMultiplierBonus: 0.16,
    critDamageBonus: 0.04,
    runicGlowIntensity: 0.65,
    runicPulseSpeed: 1.7,
    costs: {
      ecus: 75,
      essenceYs: 2,
      materials: { sel_iroise: 2, bruyere_crozon: 2, tourbe_noire: 1 },
    },
  },
  3: {
    level: 3,
    badge: '+3',
    title: "Gravure d'Armorique",
    subtitle: 'Runes oghamiques noircies à la tourbe',
    description:
      'Des entailles oghamiques retiennent la clarté du Voile, fracassant la posture des sentinelles cuirassées.',
    atkBonus: 18,
    breakBonus: 18,
    atkMultiplierBonus: 0.25,
    critDamageBonus: 0.08,
    runicGlowIntensity: 1.0,
    runicPulseSpeed: 2.15,
    costs: {
      ecus: 130,
      essenceYs: 3,
      materials: { tourbe_noire: 3, sel_iroise: 2, bruyere_crozon: 2 },
    },
  },
  4: {
    level: 4,
    badge: '+4',
    title: "Trempe d'Iroise",
    subtitle: 'Alliage de bronze des récifs',
    description:
      "Incrustations d'airain marin trempées dans les embruns de Pen-Hir : chaque coup résonne comme le ressac.",
    atkBonus: 26,
    breakBonus: 26,
    atkMultiplierBonus: 0.36,
    critDamageBonus: 0.12,
    runicGlowIntensity: 1.32,
    runicPulseSpeed: 2.65,
    costs: {
      ecus: 210,
      essenceYs: 4,
      materials: { tourbe_noire: 3, sel_iroise: 3, bruyere_crozon: 3 },
    },
  },
  5: {
    level: 5,
    badge: '+5',
    title: "Chef-d'Œuvre d'Ys",
    subtitle: 'Maîtrise runique suprême',
    description:
      "Trempe ultime scellée par l'Essence d'Ys et les quatre essences de Crozon. L'arme rayonne d'une aura qui fend le glas.",
    atkBonus: 36,
    breakBonus: 35,
    atkMultiplierBonus: 0.48,
    critDamageBonus: 0.16,
    runicGlowIntensity: 1.65,
    runicPulseSpeed: 3.15,
    costs: {
      ecus: 320,
      essenceYs: 6,
      materials: {
        bruyere_crozon: 4,
        tourbe_noire: 4,
        sel_iroise: 4,
        pommes_ker_ys: 2,
      },
    },
  },
};

export const GEAR_WEAPON_FORGE_TIER_LIST: ReadonlyArray<GearWeaponForgeTierDef> = [
  GEAR_WEAPON_FORGE_TIERS[0],
  GEAR_WEAPON_FORGE_TIERS[1],
  GEAR_WEAPON_FORGE_TIERS[2],
  GEAR_WEAPON_FORGE_TIERS[3],
  GEAR_WEAPON_FORGE_TIERS[4],
  GEAR_WEAPON_FORGE_TIERS[5],
];

export const GEAR_ARMOR_FORGE_TIERS: Record<GearEnhanceLevel, GearArmorForgeTierDef> = {
  0: {
    level: 0,
    badge: 'Base',
    title: "Trame d'Origine",
    subtitle: 'Tenue non renforcée',
    description: 'Protection de départ, prête à être doublée et renforcée contre le sel et les griffes.',
    defenseBonus: 0,
    maxHpBonus: 0,
    veilResistPct: 0,
    costs: { ecus: 0, essenceYs: 0, materials: {} },
  },
  1: {
    level: 1,
    badge: '+1',
    title: 'Couture Goudronnée',
    subtitle: 'Doublure étanche du port',
    description:
      'Coutures poissées et doublure de laine serrée qui amortissent les chocs et repoussent le crachin.',
    defenseBonus: 2,
    maxHpBonus: 12,
    veilResistPct: 3,
    costs: {
      ecus: 30,
      essenceYs: 0,
      materials: { bruyere_crozon: 2, sel_iroise: 1 },
    },
  },
  2: {
    level: 2,
    badge: '+2',
    title: "Renfort d'Ardoise",
    subtitle: 'Plaques légères rivées',
    description:
      "Lames de schiste et d'acier rivées aux épaules, offrant une solide tenue face aux embuscades de lande.",
    defenseBonus: 4,
    maxHpBonus: 26,
    veilResistPct: 6,
    costs: {
      ecus: 65,
      essenceYs: 1,
      materials: { bruyere_crozon: 2, tourbe_noire: 2 },
    },
  },
  3: {
    level: 3,
    badge: '+3',
    title: 'Maille du Veilleur',
    subtitle: 'Anneaux trempés au sel',
    description:
      "Une cotte fine d'anneaux salins protège le torse et stabilise la respiration sous la pression du Voile.",
    defenseBonus: 7,
    maxHpBonus: 44,
    veilResistPct: 10,
    costs: {
      ecus: 115,
      essenceYs: 2,
      materials: { tourbe_noire: 3, sel_iroise: 2, bruyere_crozon: 2 },
    },
  },
  4: {
    level: 4,
    badge: '+4',
    title: "Cuirasse d'Iroise",
    subtitle: 'Liseré runique anti-brume',
    description:
      "Bandeaux de bronze gravés cousus dans l'étoffe pour dévier les coups lourds et les morsures spectrales.",
    defenseBonus: 10,
    maxHpBonus: 66,
    veilResistPct: 15,
    costs: {
      ecus: 185,
      essenceYs: 4,
      materials: { tourbe_noire: 3, sel_iroise: 3, bruyere_crozon: 2 },
    },
  },
  5: {
    level: 5,
    badge: '+5',
    title: "Égide d'Ys",
    subtitle: 'Rempart runique accompli',
    description:
      "Chef-d'œuvre défensif d'Erwan : mailles trempées dans l'Essence d'Ys, capables d'encaisser la houle des abysses.",
    defenseBonus: 14,
    maxHpBonus: 92,
    veilResistPct: 22,
    costs: {
      ecus: 290,
      essenceYs: 5,
      materials: {
        bruyere_crozon: 4,
        tourbe_noire: 4,
        sel_iroise: 3,
        pommes_ker_ys: 2,
      },
    },
  },
};

export const GEAR_ARMOR_FORGE_TIER_LIST: ReadonlyArray<GearArmorForgeTierDef> = [
  GEAR_ARMOR_FORGE_TIERS[0],
  GEAR_ARMOR_FORGE_TIERS[1],
  GEAR_ARMOR_FORGE_TIERS[2],
  GEAR_ARMOR_FORGE_TIERS[3],
  GEAR_ARMOR_FORGE_TIERS[4],
  GEAR_ARMOR_FORGE_TIERS[5],
];

export function sanitizeGearEnhanceLevel(raw: unknown): GearEnhanceLevel {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  const n = Math.floor(raw);
  if (n <= 0) return 0;
  if (n === 1) return 1;
  if (n === 2) return 2;
  if (n === 3) return 3;
  if (n === 4) return 4;
  return 5;
}

export function getGearWeaponForgeStats(level: GearEnhanceLevel): GearWeaponForgeTierDef {
  return GEAR_WEAPON_FORGE_TIERS[sanitizeGearEnhanceLevel(level)];
}

export function getGearArmorForgeStats(level: GearEnhanceLevel): GearArmorForgeTierDef {
  return GEAR_ARMOR_FORGE_TIERS[sanitizeGearEnhanceLevel(level)];
}

export function getNextGearWeaponForgeTier(
  level: GearEnhanceLevel
): GearWeaponForgeTierDef | null {
  const safe = sanitizeGearEnhanceLevel(level);
  if (safe >= MAX_GEAR_ENHANCE_LEVEL) return null;
  return GEAR_WEAPON_FORGE_TIERS[(safe + 1) as GearEnhanceLevel];
}

export function getNextGearArmorForgeTier(
  level: GearEnhanceLevel
): GearArmorForgeTierDef | null {
  const safe = sanitizeGearEnhanceLevel(level);
  if (safe >= MAX_GEAR_ENHANCE_LEVEL) return null;
  return GEAR_ARMOR_FORGE_TIERS[(safe + 1) as GearEnhanceLevel];
}

export function applyPriceModToGearForgeCost(
  costs: GearForgeCost,
  priceMod = 1.0
): GearForgeCost {
  const safeMod = Number.isFinite(priceMod) ? Math.max(0.5, Math.min(1.5, priceMod)) : 1.0;
  return {
    ecus: costs.ecus > 0 ? Math.max(1, Math.round(costs.ecus * safeMod)) : 0,
    essenceYs: costs.essenceYs > 0 ? Math.max(1, Math.round(costs.essenceYs * safeMod)) : 0,
    materials: { ...costs.materials },
  };
}

export function canAffordGearForge(
  materials: Partial<Record<ForageMaterialId, number>>,
  essenceYs: number,
  ecus: number,
  costs: GearForgeCost
): boolean {
  const safeEcus = Number.isFinite(ecus) ? ecus : 0;
  if (safeEcus < costs.ecus) return false;
  return canAffordCosts(materials, essenceYs, costs);
}

export function deductGearForgeCosts(
  materials: MaterialInventory,
  essenceYs: number,
  ecus: number,
  costs: GearForgeCost
): { materials: MaterialInventory; essenceYs: number; ecus: number } {
  const base = deductCraftCosts(materials, essenceYs, costs);
  return {
    ...base,
    ecus: Math.max(0, Math.floor(ecus) - Math.max(0, Math.floor(costs.ecus))),
  };
}

/**
 * Maps Phase 2.2 weapon forge levels (+0..+5) onto legacy `WeaponUpgradeTier` (0..3)
 * so blade runic glow visuals and legacy save compatibility stay seamless.
 */
export function mapGearForgeToLegacyWeaponTier(
  level: GearEnhanceLevel | number
): WeaponUpgradeTier {
  const safe = sanitizeGearEnhanceLevel(level);
  if (safe <= 0) return 0;
  if (safe <= 2) return 1;
  if (safe <= 4) return 2;
  return 3;
}

// ============================================================================
// ENRICHED ALCHEMY & HERBALISM RECIPES (Phase 2.2)
// Adds bulk brews for existing `ConsumableId` items + tactical elemental oils,
// bombs & infusions without modifying `ConsumableId` in `src/engine/battle/*`.
// ============================================================================

export type AlchemyRecipeCategory =
  | 'potion'
  | 'baume'
  | 'huile'
  | 'bombe_domaine'
  | 'infusion';

export type AlchemyTacticalItemId =
  | 'bombe_granit'
  | 'bombe_ecume'
  | 'bombe_tempete'
  | 'huile_foyer_pur'
  | 'infusion_anti_voile';

export type AlchemyCraftOutput =
  | {
      kind: 'consumable';
      consumableId: ConsumableId;
      qty: number;
    }
  | {
      kind: 'tactical_item';
      itemId: AlchemyTacticalItemId;
      name: string;
      domain?: CombatDomainId;
      shortEffect: string;
      qty: number;
    };

export interface AlchemyRecipeDef {
  id: string;
  title: string;
  subtitle: string;
  category: AlchemyRecipeCategory;
  description: string;
  costs: GearForgeCost;
  output: AlchemyCraftOutput;
  accentColor: string;
  station: 'katell' | 'gwenola' | 'any';
}

export const ALCHEMY_RECIPES: ReadonlyArray<AlchemyRecipeDef> = [
  {
    id: 'alch_double_cidre',
    title: 'Double Pressée de Ker-Ys',
    subtitle: 'Herboristerie · Lot ×2 Cidre',
    category: 'potion',
    description:
      'Pressage lent au chaudron de Katell permettant de remplir deux gourdes de Cidre de Ker-Ys en une seule fournée.',
    costs: {
      ecus: 10,
      essenceYs: 0,
      materials: { pommes_ker_ys: 3, bruyere_crozon: 2 },
    },
    output: { kind: 'consumable', consumableId: 'cidre_ker_ys', qty: 2 },
    accentColor: '#e5a93c',
    station: 'katell',
  },
  {
    id: 'alch_double_baume',
    title: 'Onguent Concentré du Marais',
    subtitle: 'Herboristerie · Lot ×2 Baume de Tourbe',
    category: 'baume',
    description:
      'Décoction réduite sur braise douce : produit deux pots de Baume de Tourbe pour les longues traversées.',
    costs: {
      ecus: 12,
      essenceYs: 0,
      materials: { tourbe_noire: 3, bruyere_crozon: 2 },
    },
    output: { kind: 'consumable', consumableId: 'baume_tourbe', qty: 2 },
    accentColor: '#4ec9a0',
    station: 'katell',
  },
  {
    id: 'alch_huile_fanal_clarifiee',
    title: 'Huile Clarifiée du Phare',
    subtitle: 'Distillation · Lot ×2 Huile de Lanterne',
    category: 'huile',
    description:
      'Distillation double avec sel cristallin : fournit deux fioles d’Huile de Lanterne à flamme claire.',
    costs: {
      ecus: 15,
      essenceYs: 0,
      materials: { bruyere_crozon: 3, sel_iroise: 2, pommes_ker_ys: 1 },
    },
    output: { kind: 'consumable', consumableId: 'huile_lanterne', qty: 2 },
    accentColor: '#68d8f8',
    station: 'any',
  },
  {
    id: 'alch_sel_iroise_raffine',
    title: "Sel d'Iroise Calciné ×2",
    subtitle: 'Alchimie Runique · Lot ×2 Sel Consacré',
    category: 'potion',
    description:
      "Calcination en creuset fermé scellé d'Essence d'Ys : double le rendement en fioles brise-cuirasse.",
    costs: {
      ecus: 18,
      essenceYs: 1,
      materials: { sel_iroise: 3, tourbe_noire: 2 },
    },
    output: { kind: 'consumable', consumableId: 'sel_iroise', qty: 2 },
    accentColor: '#d9b8ff',
    station: 'any',
  },
  {
    id: 'alch_bombe_granit',
    title: 'Fiole-Éclat de Granit',
    subtitle: 'Bombe Élémentaire · Domaine Granit',
    category: 'bombe_domaine',
    description:
      'Poudre de quartz pilé et résine de tourbe. Libère une onde tellurique qui fissure les gardes et déclenche Fracassement sur cible trempée.',
    costs: {
      ecus: 22,
      essenceYs: 1,
      materials: { tourbe_noire: 2, sel_iroise: 1 },
    },
    output: {
      kind: 'tactical_item',
      itemId: 'bombe_granit',
      name: 'Fiole-Éclat de Granit',
      domain: 'granit',
      shortEffect: 'Lourds dégâts Granit + Brisure de garde (réaction Fracassement).',
      qty: 1,
    },
    accentColor: '#c9a66b',
    station: 'any',
  },
  {
    id: 'alch_bombe_ecume',
    title: "Ampoule d'Écume Salée",
    subtitle: 'Bombe Élémentaire · Domaine Écume',
    category: 'bombe_domaine',
    description:
      "Saumure concentrée d'Iroise qui trempe les ennemis et prépare immédiatement Arc d'Iroise ou Fracassement.",
    costs: {
      ecus: 20,
      essenceYs: 0,
      materials: { sel_iroise: 3, bruyere_crozon: 1 },
    },
    output: {
      kind: 'tactical_item',
      itemId: 'bombe_ecume',
      name: "Ampoule d'Écume Salée",
      domain: 'ecume',
      shortEffect: 'Applique Trempé / Brûlure de Sel en zone.',
      qty: 1,
    },
    accentColor: '#48c6e0',
    station: 'any',
  },
  {
    id: 'alch_bombe_tempete',
    title: 'Fiole du Suroît',
    subtitle: 'Bombe Élémentaire · Domaine Tempête',
    category: 'bombe_domaine',
    description:
      "Condensat d'embruns électriques capté au fanal : déclenche un éclair qui rebondit sur les cibles trempées.",
    costs: {
      ecus: 25,
      essenceYs: 1,
      materials: { sel_iroise: 2, bruyere_crozon: 2 },
    },
    output: {
      kind: 'tactical_item',
      itemId: 'bombe_tempete',
      name: 'Fiole du Suroît',
      domain: 'tempete',
      shortEffect: "Dégâts Tempête rapides + réaction Arc d'Iroise sur cibles trempées.",
      qty: 1,
    },
    accentColor: '#90d8ff',
    station: 'gwenola',
  },
  {
    id: 'alch_huile_foyer_pur',
    title: 'Huile de Braise Sacrée',
    subtitle: 'Huile d’Arme · Domaine Foyer',
    category: 'huile',
    description:
      "Enduit ardent distillé à la pomme rousse et à la bruyère : enflamme temporairement l'arme pour purifier les cibles marquées.",
    costs: {
      ecus: 24,
      essenceYs: 1,
      materials: { pommes_ker_ys: 2, bruyere_crozon: 2 },
    },
    output: {
      kind: 'tactical_item',
      itemId: 'huile_foyer_pur',
      name: 'Huile de Braise Sacrée',
      domain: 'foyer',
      shortEffect: 'Imprègne la lame du domaine Foyer (Purification sur cible marquée).',
      qty: 1,
    },
    accentColor: '#f59e0b',
    station: 'katell',
  },
  {
    id: 'alch_infusion_anti_voile',
    title: 'Tisane du Veilleur Nocturne',
    subtitle: 'Infusion d’Exploration · Calme le Voile',
    category: 'infusion',
    description:
      'Infusion fumée de bruyère sèche et de sel fin qui éclaircit l’esprit en mer (-20 pression du Voile) et ravive la lanterne.',
    costs: {
      ecus: 14,
      essenceYs: 0,
      materials: { bruyere_crozon: 2, pommes_ker_ys: 1 },
    },
    output: {
      kind: 'tactical_item',
      itemId: 'infusion_anti_voile',
      name: 'Tisane du Veilleur Nocturne',
      shortEffect: 'Réduit la pression du Voile (-20) et restaure +25% huile de lanterne.',
      qty: 1,
    },
    accentColor: '#5eead4',
    station: 'katell',
  },
];

export function getAlchemyRecipeById(id: string): AlchemyRecipeDef | undefined {
  return ALCHEMY_RECIPES.find((recipe) => recipe.id === id);
}

export function getAlchemyRecipesByCategory(
  category: AlchemyRecipeCategory
): AlchemyRecipeDef[] {
  return ALCHEMY_RECIPES.filter((recipe) => recipe.category === category);
}

