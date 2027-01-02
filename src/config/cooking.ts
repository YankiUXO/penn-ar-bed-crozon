import { normalizeHours } from './atmosphere';
import type { HeroAttributes } from './combatSnapshot';
import {
  FORAGE_MATERIAL_IDS,
  type ForageMaterialId,
  type MaterialInventory,
} from './foraging';
import type { AfflictionId } from './relics';

// ============================================================================
// BRETON INN CUISINE, DURABLE MEAL BUFFS & PAID INN REST OPTIONS (Phase 2.2)
// Pure TypeScript config (zero Zustand / zero Three.js dependencies).
// ============================================================================

export type BretonMealId =
  | 'galette_complete_ker_ys'
  | 'kig_ha_farz_foyer'
  | 'cotriade_iroise'
  | 'far_breton_beurre_sale'
  | 'cidre_millesime_cornouaille'
  | 'soupe_congre_veilleur'
  | 'kouign_amann_dore'
  | 'bouillon_algues_morgat';

export interface MealBuffTemplate {
  combats: number;
  durationHours: number;
  maxHpPct: number;
  atkPct: number;
  defenseBonus: number;
  attributeBonuses: Partial<HeroAttributes>;
  veilResistPct: number;
  afflictionResist: ReadonlyArray<AfflictionId>;
}

export interface BretonMealDef {
  id: BretonMealId;
  name: string;
  subtitle: string;
  description: string;
  lore: string;
  /** Direct purchase price at L'Ancre d'Ys / Katell's hearth in Écus. */
  directPriceEcus: number;
  /** Optional cook-it-yourself fee in Écus when providing regional ingredients. */
  cookFeeEcus: number;
  /** Regional foraging ingredients required for the cooking option. */
  cookIngredients: Partial<Record<ForageMaterialId, number>>;
  /** Immediate HP fraction restored upon eating (e.g. 0.35 = +35% max HP). */
  instantHealPct: number;
  /** Immediate Veil pressure reduction upon eating. */
  instantVeilCalm: number;
  buff: MealBuffTemplate;
  accentColor: string;
}

export interface ActiveMealBuff {
  mealId: BretonMealId;
  name: string;
  remainingCombats: number;
  durationHours: number;
  remainingHours: number;
  maxHpPct: number;
  atkPct: number;
  defenseBonus: number;
  attributeBonuses: Partial<HeroAttributes>;
  veilResistPct: number;
  afflictionResist: AfflictionId[];
}

export const BRETON_MEALS_CATALOG: Record<BretonMealId, BretonMealDef> = {
  galette_complete_ker_ys: {
    id: 'galette_complete_ker_ys',
    name: 'Galette Complète de Ker-Ys',
    subtitle: 'Blé noir, œuf de ferme & lard fumé',
    description:
      'Repas franc des quais : offre +10% PV max, +2 DEF, +1 Vigueur et +1 Trempe pour 3 combats.',
    lore: 'Tournée sur bilig de fonte brûlante à la graisse salée. Les veilleurs jurent qu’elle tient au corps jusqu’aux Tas de Pois.',
    directPriceEcus: 18,
    cookFeeEcus: 6,
    cookIngredients: { pommes_ker_ys: 1, sel_iroise: 1 },
    instantHealPct: 0.35,
    instantVeilCalm: 6,
    buff: {
      combats: 3,
      durationHours: 8,
      maxHpPct: 0.1,
      atkPct: 0,
      defenseBonus: 2,
      attributeBonuses: { vigueur: 1, trempe: 1 },
      veilResistPct: 5,
      afflictionResist: [],
    },
    accentColor: '#d49a47',
  },
  kig_ha_farz_foyer: {
    id: 'kig_ha_farz_foyer',
    name: 'Kig ha Farz du Foyer',
    subtitle: 'Pot-au-feu léonard, far noir au sac & lipig',
    description:
      'Festin robuste d’expédition : +18% PV max, +8% ATQ, +4 DEF, +2 Vigueur, +2 Trempe et résiste au Froid du Marais (5 combats).',
    lore: 'Mijoté des heures sur la tourbe de l’âtre. Son lipig aux échalotes redonne de la chaleur même au seuil du Youdig.',
    directPriceEcus: 36,
    cookFeeEcus: 12,
    cookIngredients: { tourbe_noire: 1, sel_iroise: 2, bruyere_crozon: 1 },
    instantHealPct: 0.65,
    instantVeilCalm: 12,
    buff: {
      combats: 5,
      durationHours: 12,
      maxHpPct: 0.18,
      atkPct: 0.08,
      defenseBonus: 4,
      attributeBonuses: { vigueur: 2, trempe: 2 },
      veilResistPct: 10,
      afflictionResist: ['froid_marais'],
    },
    accentColor: '#b85c38',
  },
  cotriade_iroise: {
    id: 'cotriade_iroise',
    name: "Cotriade d'Iroise",
    subtitle: 'Chaudrée de poissons côtiers & croûtons frottés',
    description:
      'Plat des caboteurs : +12% PV max, +10% ATQ, +2 Vivacité, +1 Arcane et résiste à Brûlure de Sel (4 combats).',
    lore: 'Préparée avec la pêche du matin de Rozenn, relevée d’une pointe de sel gris et de thym de falaise.',
    directPriceEcus: 32,
    cookFeeEcus: 10,
    cookIngredients: { sel_iroise: 2, bruyere_crozon: 2 },
    instantHealPct: 0.5,
    instantVeilCalm: 10,
    buff: {
      combats: 4,
      durationHours: 10,
      maxHpPct: 0.12,
      atkPct: 0.1,
      defenseBonus: 2,
      attributeBonuses: { vivacite: 2, arcane: 1 },
      veilResistPct: 8,
      afflictionResist: ['brulure_sel'],
    },
    accentColor: '#48a9c5',
  },
  far_breton_beurre_sale: {
    id: 'far_breton_beurre_sale',
    name: 'Far Breton au Beurre Salé',
    subtitle: 'Flan doré aux pruneaux & fleur de sel',
    description:
      'Douceur dense de Cornouaille : +12% PV max, +3 DEF, +2 Vigueur et -8% montée du Voile (3 combats).',
    lore: 'Cuit au plat de grès noir ; sa croûte caramélisée parfume toute la ruelle du Havre quand Katell ouvre son four.',
    directPriceEcus: 22,
    cookFeeEcus: 8,
    cookIngredients: { pommes_ker_ys: 2, sel_iroise: 1 },
    instantHealPct: 0.45,
    instantVeilCalm: 10,
    buff: {
      combats: 3,
      durationHours: 8,
      maxHpPct: 0.12,
      atkPct: 0,
      defenseBonus: 3,
      attributeBonuses: { vigueur: 2 },
      veilResistPct: 8,
      afflictionResist: [],
    },
    accentColor: '#e2b55a',
  },
  cidre_millesime_cornouaille: {
    id: 'cidre_millesime_cornouaille',
    name: 'Cidre Millésimé de Cornouaille',
    subtitle: 'Cru bouché en bolée de grès',
    description:
      'Délie la langue et chauffe le sang : +8% ATQ, +3 Verve, +1 Vivacité et -10% montée du Voile (4 combats).',
    lore: 'Pressé à partir des vieilles pommes rousses du verger de Ker-Ys — garanti sans une goutte d’eau de pluie, jure Katell.',
    directPriceEcus: 26,
    cookFeeEcus: 8,
    cookIngredients: { pommes_ker_ys: 3, bruyere_crozon: 1 },
    instantHealPct: 0.3,
    instantVeilCalm: 14,
    buff: {
      combats: 4,
      durationHours: 8,
      maxHpPct: 0.05,
      atkPct: 0.08,
      defenseBonus: 0,
      attributeBonuses: { verve: 3, vivacite: 1 },
      veilResistPct: 10,
      afflictionResist: [],
    },
    accentColor: '#e89d34',
  },
  soupe_congre_veilleur: {
    id: 'soupe_congre_veilleur',
    name: 'Soupe de Congre du Veilleur',
    subtitle: 'Bouillon fumé des gardiens de phare',
    description:
      'Élixir des nuits d’orage : +15% PV max, +3 DEF, +2 Arcane, +1 Vigueur, -18% Voile et résiste au Sel & Froid (5 combats).',
    lore: 'Servie brûlante avant les quarts de nuit au Fanal. Elle raffermit les nerfs quand les cloches d’Ys sonnent sous la quille.',
    directPriceEcus: 34,
    cookFeeEcus: 12,
    cookIngredients: { sel_iroise: 2, tourbe_noire: 1, bruyere_crozon: 1 },
    instantHealPct: 0.55,
    instantVeilCalm: 18,
    buff: {
      combats: 5,
      durationHours: 12,
      maxHpPct: 0.15,
      atkPct: 0.04,
      defenseBonus: 3,
      attributeBonuses: { arcane: 2, vigueur: 1 },
      veilResistPct: 18,
      afflictionResist: ['froid_marais', 'brulure_sel'],
    },
    accentColor: '#5cb8b2',
  },
  kouign_amann_dore: {
    id: 'kouign_amann_dore',
    name: 'Kouign-Amann Doré',
    subtitle: 'Feuilletage caramélisé au beurre demi-sel',
    description:
      'Énergie foudroyante d’assaut : +12% ATQ, +2 Vivacité, +2 Trempe et +1 Verve (4 combats).',
    lore: 'Une seule part suffit à faire ramer un mousse contre le raz de Pen-Hir pendant quatre heures d’affilée.',
    directPriceEcus: 28,
    cookFeeEcus: 10,
    cookIngredients: { pommes_ker_ys: 2, sel_iroise: 2 },
    instantHealPct: 0.4,
    instantVeilCalm: 8,
    buff: {
      combats: 4,
      durationHours: 8,
      maxHpPct: 0.06,
      atkPct: 0.12,
      defenseBonus: 1,
      attributeBonuses: { vivacite: 2, trempe: 2, verve: 1 },
      veilResistPct: 5,
      afflictionResist: [],
    },
    accentColor: '#f0b849',
  },
  bouillon_algues_morgat: {
    id: 'bouillon_algues_morgat',
    name: "Bouillon d'Algues de Morgat",
    subtitle: 'Infusion iodée, dulse & bruyère des falaises',
    description:
      'Décoction claire des grottes marines : +8% PV max, +2 Arcane, +1 Vivacité, -15% Voile et résiste à Brûlure de Sel (4 combats).',
    lore: 'Récoltée à marée basse sous les arches de Morgat ; les druides du Cercle des Pierres l’emploient pour clarifier le regard.',
    directPriceEcus: 24,
    cookFeeEcus: 8,
    cookIngredients: { sel_iroise: 2, bruyere_crozon: 2 },
    instantHealPct: 0.35,
    instantVeilCalm: 16,
    buff: {
      combats: 4,
      durationHours: 10,
      maxHpPct: 0.08,
      atkPct: 0.04,
      defenseBonus: 1,
      attributeBonuses: { arcane: 2, vivacite: 1 },
      veilResistPct: 15,
      afflictionResist: ['brulure_sel'],
    },
    accentColor: '#4ec9a0',
  },
};

export const BRETON_MEAL_LIST: ReadonlyArray<BretonMealDef> = [
  BRETON_MEALS_CATALOG.galette_complete_ker_ys,
  BRETON_MEALS_CATALOG.kig_ha_farz_foyer,
  BRETON_MEALS_CATALOG.cotriade_iroise,
  BRETON_MEALS_CATALOG.far_breton_beurre_sale,
  BRETON_MEALS_CATALOG.cidre_millesime_cornouaille,
  BRETON_MEALS_CATALOG.soupe_congre_veilleur,
  BRETON_MEALS_CATALOG.kouign_amann_dore,
  BRETON_MEALS_CATALOG.bouillon_algues_morgat,
];

export const BRETON_MEAL_IDS: ReadonlyArray<BretonMealId> = BRETON_MEAL_LIST.map(
  (m) => m.id
);

// ============================================================================
// PAID INN REST & NIGHT STAY OPTIONS (L'Ancre d'Ys / Foyer de Ker-Ys)
// ============================================================================

export type InnRestTimeAdvance = 'aube' | 'crepuscule' | '+6h';

export type InnRestOptionId =
  | 'paillasse_port'
  | 'chambre_ancre'
  | 'veillee_aube'
  | 'repos_crepuscule'
  | 'chambre_capitaine';

export interface InnRestOptionDef {
  id: InnRestOptionId;
  name: string;
  subtitle: string;
  description: string;
  priceEcus: number;
  /** Fraction of max HP restored (0..1, e.g. 1.0 = full restore). */
  hpRestorePct: number;
  /** Fraction of max stamina restored (0..1). */
  staminaRestorePct: number;
  /** Flat reduction applied to `veilPressure` (100 = clears Veil completely). */
  veilReduction: number;
  /** Clears lingering player combat/exploration afflictions. */
  clearsAfflictions: boolean;
  /** Refills boat lantern oil to 100%. */
  refillsLanternOil: boolean;
  /** Restocks base consumables (cidre/baume/huile/sel) to baseline carry. */
  restocksBaseConsumables: boolean;
  /** Time advancement mode when resting. */
  timeAdvance: InnRestTimeAdvance;
  /** Optional bonus HP% cushion from luxury rest (e.g. 0.05 = +5% temporary well-rested feel). */
  wellRestedBonusHpPct: number;
}

export const INN_REST_OPTIONS: ReadonlyArray<InnRestOptionDef> = [
  {
    id: 'paillasse_port',
    name: 'Paillasse du Port',
    subtitle: 'Repos sommaire (+6h) · Tarif marin',
    description:
      'Une couchette sèche près du poêle : restaure 75% PV, purge les afflictions, apaise le Voile (-35) et avance l’horloge de 6 heures.',
    priceEcus: 10,
    hpRestorePct: 0.75,
    staminaRestorePct: 1.0,
    veilReduction: 35,
    clearsAfflictions: true,
    refillsLanternOil: false,
    restocksBaseConsumables: false,
    timeAdvance: '+6h',
    wellRestedBonusHpPct: 0,
  },
  {
    id: 'chambre_ancre',
    name: "Chambre de L'Ancre d'Ys",
    subtitle: 'Repos complet (+6h) · Lanterne & Voile',
    description:
      'Chambre close au-dessus de la salle commune : PV & Endurance à 100%, Voile dissipé, lanterne pleine et avance l’horloge de 6 heures.',
    priceEcus: 22,
    hpRestorePct: 1.0,
    staminaRestorePct: 1.0,
    veilReduction: 100,
    clearsAfflictions: true,
    refillsLanternOil: true,
    restocksBaseConsumables: false,
    timeAdvance: '+6h',
    wellRestedBonusHpPct: 0,
  },
  {
    id: 'veillee_aube',
    name: "Nuitée jusqu'à l'Aube",
    subtitle: 'Réveil à 06h30 · Marée claire du matin',
    description:
      'Dort jusqu’au petit jour (06h30) : PV & Endurance complets, Voile entièrement apaisé, lanterne ravivée et cargaison banquée.',
    priceEcus: 20,
    hpRestorePct: 1.0,
    staminaRestorePct: 1.0,
    veilReduction: 100,
    clearsAfflictions: true,
    refillsLanternOil: true,
    restocksBaseConsumables: false,
    timeAdvance: 'aube',
    wellRestedBonusHpPct: 0,
  },
  {
    id: 'repos_crepuscule',
    name: 'Repos jusqu’au Crépuscule',
    subtitle: 'Sortie à 19h15 · Veillée & secrets nocturnes',
    description:
      'Reprend des forces jusqu’au crépuscule (19h15) : PV & Endurance complets, Voile apaisé, lanterne remplie pour l’exploration du soir.',
    priceEcus: 20,
    hpRestorePct: 1.0,
    staminaRestorePct: 1.0,
    veilReduction: 100,
    clearsAfflictions: true,
    refillsLanternOil: true,
    restocksBaseConsumables: false,
    timeAdvance: 'crepuscule',
    wellRestedBonusHpPct: 0,
  },
  {
    id: 'chambre_capitaine',
    name: 'Chambre du Capitaine & Bain Chaud',
    subtitle: 'Grand confort jusqu’à l’Aube · Ravitaillement complet',
    description:
      'Suite boisée avec bain chaud aux herbes : restauration totale, lanterne pleine, sacoche réapprovisionnée et réveil frais à l’aube.',
    priceEcus: 38,
    hpRestorePct: 1.0,
    staminaRestorePct: 1.0,
    veilReduction: 100,
    clearsAfflictions: true,
    refillsLanternOil: true,
    restocksBaseConsumables: true,
    timeAdvance: 'aube',
    wellRestedBonusHpPct: 0.05,
  },
];

export const INN_REST_OPTIONS_MAP: Record<InnRestOptionId, InnRestOptionDef> = {
  paillasse_port: INN_REST_OPTIONS[0],
  chambre_ancre: INN_REST_OPTIONS[1],
  veillee_aube: INN_REST_OPTIONS[2],
  repos_crepuscule: INN_REST_OPTIONS[3],
  chambre_capitaine: INN_REST_OPTIONS[4],
};

// ============================================================================
// PURE HELPERS — MEALS, COOKING & INN REST
// ============================================================================

function computeEffectiveDiscountFactor(priceMod = 1.0, verve = 0): number {
  const safeMod = Number.isFinite(priceMod) ? Math.max(0.5, Math.min(1.5, priceMod)) : 1.0;
  const verveDiscount =
    Number.isFinite(verve) && verve > 0 ? Math.min(0.2, Math.floor(verve) * 0.01) : 0;
  return Math.max(0.5, safeMod * (1 - verveDiscount));
}

export function isBretonMealId(value: unknown): value is BretonMealId {
  return typeof value === 'string' && value in BRETON_MEALS_CATALOG;
}

export function getMealById(id: BretonMealId | string | null | undefined): BretonMealDef | undefined {
  if (!id || !isBretonMealId(id)) return undefined;
  return BRETON_MEALS_CATALOG[id];
}

export function getMealDirectPriceEcus(
  meal: BretonMealDef,
  priceMod = 1.0,
  verve = 0
): number {
  if (meal.directPriceEcus <= 0) return 0;
  return Math.max(1, Math.round(meal.directPriceEcus * computeEffectiveDiscountFactor(priceMod, verve)));
}

export function getMealCookCost(
  meal: BretonMealDef,
  priceMod = 1.0,
  verve = 0
): { ecus: number; materials: Partial<Record<ForageMaterialId, number>> } {
  const fee =
    meal.cookFeeEcus > 0
      ? Math.max(1, Math.round(meal.cookFeeEcus * computeEffectiveDiscountFactor(priceMod, verve)))
      : 0;
  return {
    ecus: fee,
    materials: { ...meal.cookIngredients },
  };
}

export function canAffordMealDirect(
  ecus: number,
  meal: BretonMealDef,
  priceMod = 1.0,
  verve = 0
): boolean {
  const safeEcus = Number.isFinite(ecus) ? ecus : 0;
  return safeEcus >= getMealDirectPriceEcus(meal, priceMod, verve);
}

export function canCookMeal(
  materials: Partial<Record<ForageMaterialId, number>>,
  ecus: number,
  meal: BretonMealDef,
  priceMod = 1.0,
  verve = 0
): boolean {
  const cost = getMealCookCost(meal, priceMod, verve);
  const safeEcus = Number.isFinite(ecus) ? ecus : 0;
  if (safeEcus < cost.ecus) return false;
  for (const id of FORAGE_MATERIAL_IDS) {
    const req = cost.materials[id] ?? 0;
    if (req > 0) {
      const owned = materials[id] ?? 0;
      if (!Number.isFinite(owned) || owned < req) return false;
    }
  }
  return true;
}

export function deductMealCookCosts(
  materials: MaterialInventory,
  ecus: number,
  meal: BretonMealDef,
  priceMod = 1.0,
  verve = 0
): { materials: MaterialInventory; ecus: number } {
  const cost = getMealCookCost(meal, priceMod, verve);
  const nextMaterials: MaterialInventory = { ...materials };
  for (const id of FORAGE_MATERIAL_IDS) {
    const req = cost.materials[id] ?? 0;
    if (req > 0) {
      nextMaterials[id] = Math.max(0, (nextMaterials[id] ?? 0) - req);
    }
  }
  return {
    materials: nextMaterials,
    ecus: Math.max(0, Math.floor(ecus) - cost.ecus),
  };
}

export function createActiveMealBuff(meal: BretonMealDef): ActiveMealBuff {
  return {
    mealId: meal.id,
    name: meal.name,
    remainingCombats: meal.buff.combats,
    durationHours: meal.buff.durationHours,
    remainingHours: meal.buff.durationHours,
    maxHpPct: meal.buff.maxHpPct,
    atkPct: meal.buff.atkPct,
    defenseBonus: meal.buff.defenseBonus,
    attributeBonuses: { ...meal.buff.attributeBonuses },
    veilResistPct: meal.buff.veilResistPct,
    afflictionResist: [...meal.buff.afflictionResist],
  };
}

export function tickActiveMealBuffAfterCombat(
  buff: ActiveMealBuff | null
): ActiveMealBuff | null {
  if (!buff) return null;
  const nextCombats = Math.floor(buff.remainingCombats) - 1;
  if (nextCombats <= 0) return null;
  return {
    ...buff,
    remainingCombats: nextCombats,
    attributeBonuses: { ...buff.attributeBonuses },
    afflictionResist: [...buff.afflictionResist],
  };
}

export function tickActiveMealBuffByHours(
  buff: ActiveMealBuff | null,
  elapsedHours: number
): ActiveMealBuff | null {
  if (!buff) return null;
  if (!Number.isFinite(elapsedHours) || elapsedHours <= 0) return buff;
  const nextHours = Number((buff.remainingHours - elapsedHours).toFixed(3));
  if (nextHours <= 0) return null;
  return {
    ...buff,
    remainingHours: nextHours,
    attributeBonuses: { ...buff.attributeBonuses },
    afflictionResist: [...buff.afflictionResist],
  };
}

export function sanitizeActiveMealBuff(raw: unknown): ActiveMealBuff | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!isBretonMealId(obj.mealId)) return null;
  const def = BRETON_MEALS_CATALOG[obj.mealId];
  const base = createActiveMealBuff(def);
  const remCombats =
    typeof obj.remainingCombats === 'number' && Number.isFinite(obj.remainingCombats)
      ? Math.max(0, Math.min(def.buff.combats, Math.floor(obj.remainingCombats)))
      : base.remainingCombats;
  const remHours =
    typeof obj.remainingHours === 'number' && Number.isFinite(obj.remainingHours)
      ? Math.max(0, Math.min(def.buff.durationHours, obj.remainingHours))
      : base.remainingHours;
  if (remCombats <= 0 || remHours <= 0) return null;
  return {
    ...base,
    remainingCombats: remCombats,
    remainingHours: remHours,
  };
}

export function getInnRestOptionById(
  id: InnRestOptionId | string | null | undefined
): InnRestOptionDef | undefined {
  if (!id || !(id in INN_REST_OPTIONS_MAP)) return undefined;
  return INN_REST_OPTIONS_MAP[id as InnRestOptionId];
}

export function getInnRestPriceEcus(
  option: InnRestOptionDef,
  priceMod = 1.0,
  verve = 0
): number {
  if (option.priceEcus <= 0) return 0;
  return Math.max(1, Math.round(option.priceEcus * computeEffectiveDiscountFactor(priceMod, verve)));
}

export function canAffordInnRest(
  ecus: number,
  option: InnRestOptionDef,
  priceMod = 1.0,
  verve = 0
): boolean {
  const safeEcus = Number.isFinite(ecus) ? ecus : 0;
  return safeEcus >= getInnRestPriceEcus(option, priceMod, verve);
}

/**
 * Computes the destination in-game hour (0..24) after selecting an inn rest option.
 * Matches `worldSlice.advanceTimeToPhase` targets: `aube` -> 06h30, `crepuscule` -> 19h15.
 */
export function computeTargetHourAfterInnRest(
  currentHour: number,
  option: InnRestOptionDef
): number {
  const safeCurrent = normalizeHours(currentHour);
  if (option.timeAdvance === 'aube') return 6.5;
  if (option.timeAdvance === 'crepuscule') return 19.25;
  return normalizeHours(safeCurrent + 6);
}
