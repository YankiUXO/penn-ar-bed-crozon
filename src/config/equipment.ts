import type { BountyId } from './bounties';
import type { ClassId } from './classes';
import type {
  CombatDomainId,
  EquipmentCombatBonuses,
  HeroAttributes,
} from './combatSnapshot';
import type { ConsumableId } from './consumables';
import {
  GEAR_ARMOR_FORGE_TIERS,
  GEAR_WEAPON_FORGE_TIERS,
  type GearEnhanceLevel,
  type GearForgeCost,
  type WeaponUpgradeTier,
  mapGearForgeToLegacyWeaponTier,
  sanitizeGearEnhanceLevel,
} from './forging';
import { RELICS_CATALOG, type RelicId } from './relics';
import type {
  AnchorId,
  EncounterSiteId,
  NpcId,
  WorldRegionId,
  ZoneId,
} from './worldContract';

// ============================================================================
// BRETON RPG EQUIPMENT, DOMAIN RUNES, RELICS & MERCHANTS CATALOG (Phase 2.2)
// Pure TypeScript data-driven catalog (zero Three.js / zero Zustand deps).
// ============================================================================

export type EquipmentSlot = 'weapon' | 'armor' | 'accessory1' | 'accessory2';
export type EquipmentCategory = 'weapon' | 'armor' | 'accessory';
export type EquipmentRarity = 'commun' | 'artisan' | 'rare' | 'relique' | 'legendaire';

export type EquippedGearState = Record<EquipmentSlot, string | null>;
export type GearForgeLevelMap = Record<string, GearEnhanceLevel>;
export type WeaponRuneMap = Record<string, CombatDomainId | null>;

export interface OwnedEquipmentItem {
  itemId: string;
  quantity: number;
  forgeLevel?: GearEnhanceLevel;
  engravedRune?: CombatDomainId | null;
}

export interface EquipmentItemDef {
  id: string;
  name: string;
  subtitle: string;
  category: EquipmentCategory;
  allowedSlots: ReadonlyArray<EquipmentSlot>;
  classRestriction?: ClassId;
  rarity: EquipmentRarity;
  forgeable: boolean;
  runeSlot: boolean;
  /** Linked legacy RelicId when this accessory represents one of the 9 Finistère relics. */
  relicId?: RelicId;
  /** Purchase / reference valuation in Écus de Bretagne. */
  buyPriceEcus: number;
  /** Relics & starter gear cannot be sold to prevent accidental softlocks. */
  sellable: boolean;
  minLevel: number;
  description: string;
  lore: string;
  acquisitionHint: string;
  accentColor: string;
  // ---- Combat & RPG Stat Bonuses ----
  atkBonus?: number;
  atkMultiplierBonus?: number;
  breakBonus?: number;
  defenseBonus?: number;
  maxHpBonus?: number;
  critDamageBonus?: number;
  /** Additive domain affinity deltas (e.g. `{ granit: 0.15 }` => +15% => 1.15 multiplier). */
  domainAffinityDeltas?: Partial<Record<CombatDomainId, number>>;
  attributeBonuses?: Partial<HeroAttributes>;
  parryBonusSec?: number;
  dodgeBonusSec?: number;
  veilResistPct?: number;
  seaSpeedBonusPct?: number;
  ecusGainBonusPct?: number;
  passiveIds?: ReadonlyArray<string>;
  passiveSummary?: string;
}

export interface DomainRuneDef {
  id: CombatDomainId;
  name: string;
  subtitle: string;
  symbol: string;
  accentColor: string;
  description: string;
  passiveId: string;
  passiveSummary: string;
  /** Additive affinity delta applied to the weapon's domain (e.g. 0.20 => +20%). */
  domainAffinityDelta: number;
  atkBonus: number;
  breakBonus: number;
  atkMultiplierBonus: number;
  critDamageBonus: number;
  maxHpBonus: number;
  veilResistPct: number;
  attributeBonuses: Partial<HeroAttributes>;
  costs: GearForgeCost;
}

export type MerchantId = 'erwan' | 'katell' | 'yann' | 'soazig' | 'gwenola';

export interface MerchantConsumableStock {
  consumableId: ConsumableId;
  priceEcus: number;
}

export interface MerchantCatalogDef {
  id: MerchantId;
  npcId: NpcId;
  shopName: string;
  subtitle: string;
  locationLabel: string;
  zoneId: ZoneId;
  equipmentIds: ReadonlyArray<string>;
  consumables: ReadonlyArray<MerchantConsumableStock>;
  runeIds: ReadonlyArray<CombatDomainId>;
  offersWeaponForge: boolean;
  offersArmorForge: boolean;
  offersRuneEngraving: boolean;
  offersCooking: boolean;
  offersInnRest: boolean;
  /** Fraction of reference buyPriceEcus paid when the player sells gear (e.g. 0.50). */
  sellMultiplier: number;
}

export type RelicSourceKind =
  | 'boss'
  | 'encounter'
  | 'secret'
  | 'npc_roast_or_merchant'
  | 'bounty_seal'
  | 'sanctuary_ritual';

export interface RelicAcquisitionSource {
  relicId: RelicId;
  equipmentId: string;
  name: string;
  act: 1 | 4;
  obtainableInSlice: boolean;
  zoneId: ZoneId;
  regionId: WorldRegionId;
  primarySource: {
    kind: RelicSourceKind;
    label: string;
    targetId: EncounterSiteId | AnchorId | string;
    npcId?: NpcId;
    bountyId?: BountyId;
    priceEcus?: number;
  };
  secondarySource?: {
    kind: RelicSourceKind | 'merchant_backup';
    label: string;
    targetId: string;
    npcId?: NpcId;
    priceEcus?: number;
  };
}

export interface ComputedEquipmentBonuses extends EquipmentCombatBonuses {
  /** Clean `EquipmentCombatBonuses` subset ready to feed directly into `combatSnapshot.ts`. */
  combatBonuses: EquipmentCombatBonuses;
  attributeBonuses: Partial<HeroAttributes>;
  passiveIds: string[];
  parryBonusSec: number;
  dodgeBonusSec: number;
  veilResistPct: number;
  seaSpeedBonusPct: number;
  ecusGainBonusPct: number;
  activeRelicIds: RelicId[];
  activeWeaponRune: CombatDomainId | null;
  equippedWeaponForgeLevel: GearEnhanceLevel;
  equippedArmorForgeLevel: GearEnhanceLevel;
  legacyWeaponUpgradeTier: WeaponUpgradeTier;
}

export const EQUIPMENT_SLOTS: ReadonlyArray<EquipmentSlot> = [
  'weapon',
  'armor',
  'accessory1',
  'accessory2',
];

export const COMBAT_DOMAIN_IDS: ReadonlyArray<CombatDomainId> = [
  'granit',
  'ecume',
  'tempete',
  'foyer',
  'voile',
];

export const CONSUMABLE_SHOP_PRICES_ECUS: Record<ConsumableId, number> = {
  cidre_ker_ys: 16,
  baume_tourbe: 22,
  huile_lanterne: 26,
  sel_iroise: 32,
};

// ============================================================================
// 1. DOMAIN RUNES (5 Runes — 1 per Breton Combat Domain, engravable on weapons)
// ============================================================================

export const DOMAIN_RUNES: Record<CombatDomainId, DomainRuneDef> = {
  granit: {
    id: 'granit',
    name: 'Rune du Menhir (Granit)',
    subtitle: 'Gravure Tellurique · Brisure & Fissure',
    symbol: 'ᛏ',
    accentColor: '#c9a66b',
    description:
      'Sceau oghamique taillé pour alourdir chaque coup : renforce le Domaine Granit (+20%) et fracasse les gardes de quartz.',
    passiveId: 'rune_granit_fracture',
    passiveSummary: '+20% affinité Granit · +6 Brisure · déclenche Fissuré / Fracassement.',
    domainAffinityDelta: 0.2,
    atkBonus: 4,
    breakBonus: 6,
    atkMultiplierBonus: 0.03,
    critDamageBonus: 0,
    maxHpBonus: 0,
    veilResistPct: 0,
    attributeBonuses: { trempe: 1 },
    costs: {
      ecus: 85,
      essenceYs: 2,
      materials: { tourbe_noire: 2, sel_iroise: 1 },
    },
  },
  ecume: {
    id: 'ecume',
    name: "Rune d'Iroise (Écume)",
    subtitle: 'Gravure Marine · Sel & Enchaînements',
    symbol: '≈',
    accentColor: '#48c6e0',
    description:
      "Veines de sel cristallisé dans l'acier : renforce le Domaine Écume (+20%) et prépare les combos Tempête et Granit.",
    passiveId: 'rune_ecume_brine',
    passiveSummary: "+20% affinité Écume · +6% dégâts critiques · synergie Trempé / Sel.",
    domainAffinityDelta: 0.2,
    atkBonus: 5,
    breakBonus: 3,
    atkMultiplierBonus: 0.02,
    critDamageBonus: 0.06,
    maxHpBonus: 0,
    veilResistPct: 0,
    attributeBonuses: { vivacite: 1 },
    costs: {
      ecus: 85,
      essenceYs: 2,
      materials: { sel_iroise: 3, bruyere_crozon: 1 },
    },
  },
  tempete: {
    id: 'tempete',
    name: 'Rune du Suroît (Tempête)',
    subtitle: 'Gravure de Foudre · Tempo & Arcs',
    symbol: '⚡',
    accentColor: '#90d8ff',
    description:
      "Capte la charge électrique des grains d'ouest : renforce le Domaine Tempête (+20%) et électrise les frappes parfaites.",
    passiveId: 'rune_tempete_arc',
    passiveSummary: "+20% affinité Tempête · +8% dégâts critiques · synergie Arc d'Iroise.",
    domainAffinityDelta: 0.2,
    atkBonus: 4,
    breakBonus: 4,
    atkMultiplierBonus: 0.02,
    critDamageBonus: 0.08,
    maxHpBonus: 0,
    veilResistPct: 0,
    attributeBonuses: { vivacite: 1 },
    costs: {
      ecus: 95,
      essenceYs: 2,
      materials: { sel_iroise: 2, bruyere_crozon: 2 },
    },
  },
  foyer: {
    id: 'foyer',
    name: "Rune de l'Âtre (Foyer)",
    subtitle: 'Gravure d’Airain · Purification & Braise',
    symbol: '🜂',
    accentColor: '#f59e0b',
    description:
      "Incrustation d'airain solaire bénie au fanal : renforce le Domaine Foyer (+20%), purifie les marques et repousse le Voile.",
    passiveId: 'rune_foyer_purify',
    passiveSummary: '+20% affinité Foyer · +12 PV max · -8% pression du Voile · Purification.',
    domainAffinityDelta: 0.2,
    atkBonus: 5,
    breakBonus: 2,
    atkMultiplierBonus: 0.03,
    critDamageBonus: 0,
    maxHpBonus: 12,
    veilResistPct: 8,
    attributeBonuses: { vigueur: 1 },
    costs: {
      ecus: 90,
      essenceYs: 2,
      materials: { pommes_ker_ys: 2, bruyere_crozon: 2 },
    },
  },
  voile: {
    id: 'voile',
    name: "Rune de l'Annwn (Voile)",
    subtitle: 'Gravure Spectrale · Perforation & Marque',
    symbol: '᚛',
    accentColor: '#56e8dc',
    description:
      "Sceau puisé dans la brume d'Ys : renforce le Domaine Voile (+22%), perce les armures et amplifie les détonations spectrales.",
    passiveId: 'rune_voile_pierce',
    passiveSummary: "+22% affinité Voile · +6% multiplicateur ATQ · perforation d'armure.",
    domainAffinityDelta: 0.22,
    atkBonus: 6,
    breakBonus: 4,
    atkMultiplierBonus: 0.06,
    critDamageBonus: 0.04,
    maxHpBonus: 0,
    veilResistPct: 0,
    attributeBonuses: { arcane: 1 },
    costs: {
      ecus: 110,
      essenceYs: 3,
      materials: { tourbe_noire: 3, sel_iroise: 1 },
    },
  },
};

export const DOMAIN_RUNE_LIST: ReadonlyArray<DomainRuneDef> = [
  DOMAIN_RUNES.granit,
  DOMAIN_RUNES.ecume,
  DOMAIN_RUNES.tempete,
  DOMAIN_RUNES.foyer,
  DOMAIN_RUNES.voile,
];

// ============================================================================
// 2. WEAPONS (4 Classes × 4 Progressive Weapons = 16 Forgeable Weapons)
// ============================================================================

const WEAPON_ITEMS: ReadonlyArray<EquipmentItemDef> = [
  // ---- GARDE-MENHIR (Warhammers) ----
  {
    id: 'wpn_gm_marteau_granit',
    name: 'Marteau de Granit',
    subtitle: 'Arme de départ · Garde-Menhir',
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'garde-menhir',
    rarity: 'commun',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 0,
    sellable: false,
    minLevel: 1,
    description:
      'Masse de granit cerclée de fer des alignements. Fiable pour fendre la posture des premiers spectres.',
    lore: 'Taillé dans une borne tombée des Monts d’Arrée et emmanché de frêne sec.',
    acquisitionHint: 'Équipement de départ du Garde-Menhir.',
    accentColor: '#7d8a8e',
    atkBonus: 4,
    breakBonus: 6,
    domainAffinityDeltas: { granit: 0.06 },
    attributeBonuses: { trempe: 1 },
  },
  {
    id: 'wpn_gm_masse_alignements',
    name: 'Masse des Alignements',
    subtitle: "Forge d'Erwan · Garde-Menhir",
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'garde-menhir',
    rarity: 'artisan',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 120,
    sellable: true,
    minLevel: 3,
    description:
      'Tête octogonale forgée au marteau par Erwan : lourd impact de Brisure et solidité de garde.',
    lore: "Erwan jure que ses arêtes sonnent comme un menhir frappé par la foudre d'hiver.",
    acquisitionHint: "Boutique de la Forge d'Erwan (Havre de Ker-Ys).",
    accentColor: '#c9a66b',
    atkBonus: 10,
    breakBonus: 12,
    domainAffinityDeltas: { granit: 0.12 },
    attributeBonuses: { trempe: 2, vigueur: 1 },
    passiveIds: ['equip_heavy_stagger'],
    passiveSummary: 'Alourdit les chocs de Brisure contre les cibles en garde.',
  },
  {
    id: 'wpn_gm_pic_corsaire_fer',
    name: "Pic d'Abordage Cerclé",
    subtitle: 'Contrebande de Soazig · Garde-Menhir',
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'garde-menhir',
    rarity: 'rare',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 230,
    sellable: true,
    minLevel: 6,
    description:
      'Marteau-pic pris sur un navire de guerre anglais : perce les carapaces de quartz et claque des critiques secs.',
    lore: "Soazig l'a repêché dans les cales d'un transport échoué au large de Molène.",
    acquisitionHint: 'Contrebande de Soazig sur la Jetée de Ker-Ys.',
    accentColor: '#5db9c7',
    atkBonus: 15,
    breakBonus: 16,
    critDamageBonus: 0.08,
    domainAffinityDeltas: { granit: 0.1, ecume: 0.08 },
    attributeBonuses: { trempe: 2, vivacite: 1 },
    passiveIds: ['equip_armor_breaker'],
    passiveSummary: 'Perce plus efficacement les armures de pierre et de bronze.',
  },
  {
    id: 'wpn_gm_battant_airain_ys',
    name: "Battant d'Airain d'Ys",
    subtitle: 'Arme de Légende · Garde-Menhir',
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'garde-menhir',
    rarity: 'legendaire',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 380,
    sellable: false,
    minLevel: 8,
    description:
      "Reforgé à partir du battant d'une cloche de Ker-Ys : chaque frappe fait trembler la terre et l'airain.",
    lore: 'Son bronze vert-de-grisé résonne encore de la nuit où Gradlon referma la digue.',
    acquisitionHint: 'Récompense du Sonneur Englouti / Quête de Garde-Menhir & Pen-Hir.',
    accentColor: '#4cf2df',
    atkBonus: 22,
    atkMultiplierBonus: 0.08,
    breakBonus: 24,
    domainAffinityDeltas: { granit: 0.18, foyer: 0.1 },
    attributeBonuses: { trempe: 3, vigueur: 2 },
    passiveIds: ['equip_seismic_echo'],
    passiveSummary: 'Amplifie les contre-attaques et les ondes sismiques de Brisure.',
  },

  // ---- PASSEUR D'ÉCUME (Sabers) ----
  {
    id: 'wpn_pe_sabre_abordage',
    name: "Sabre d'Abordage",
    subtitle: "Arme de départ · Passeur d'Écume",
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'passeur-ecume',
    rarity: 'commun',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 0,
    sellable: false,
    minLevel: 1,
    description:
      'Lame courte et courbée à garde coquille, équilibrée pour les ponts glissants de la rade.',
    lore: 'Usé par le sel d’Iroise mais toujours affûté à la pierre de grès.',
    acquisitionHint: "Équipement de départ du Passeur d'Écume.",
    accentColor: '#9fb6be',
    atkBonus: 4,
    breakBonus: 4,
    domainAffinityDeltas: { ecume: 0.06 },
    attributeBonuses: { vivacite: 1 },
  },
  {
    id: 'wpn_pe_lame_suroit',
    name: 'Lame du Suroît',
    subtitle: "Forge d'Erwan · Passeur d'Écume",
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'passeur-ecume',
    rarity: 'artisan',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 115,
    sellable: true,
    minLevel: 3,
    description:
      'Sabre fin forgé avec gorge profonde qui siffle dans la rafale et récompense les coups parfaits.',
    lore: 'Erwan y a gravé la rose des vents d’Iroise pour que le fil suive la houle.',
    acquisitionHint: "Boutique de la Forge d'Erwan (Havre de Ker-Ys).",
    accentColor: '#6be5f5',
    atkBonus: 10,
    breakBonus: 8,
    critDamageBonus: 0.08,
    domainAffinityDeltas: { tempete: 0.1, ecume: 0.08 },
    attributeBonuses: { vivacite: 2, trempe: 1 },
    passiveIds: ['equip_wind_tempo'],
    passiveSummary: 'Accélère la cadence critique des frappes multi-QTE.',
  },
  {
    id: 'wpn_pe_coutelas_molene',
    name: 'Coutelas de Molène',
    subtitle: "Contrebande de Soazig · Passeur d'Écume",
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'passeur-ecume',
    rarity: 'rare',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 225,
    sellable: true,
    minLevel: 6,
    description:
      'Lame corsaire à double tranchant de la Ligue d’Iroise : redoutable sur les esquives et ripostes.',
    lore: 'Porte la marque clandestine des pilotes de l’archipel de Molène.',
    acquisitionHint: 'Contrebande de Soazig sur la Jetée de Ker-Ys.',
    accentColor: '#38bdf8',
    atkBonus: 15,
    breakBonus: 12,
    critDamageBonus: 0.14,
    domainAffinityDeltas: { ecume: 0.14 },
    attributeBonuses: { vivacite: 3, verve: 1 },
    passiveIds: ['equip_smuggler_riposte'],
    passiveSummary: 'Renforce les dégâts critiques et la riposte après esquive.',
  },
  {
    id: 'wpn_pe_harpon_tas_de_pois',
    name: 'Sabre-Harpon des Tas de Pois',
    subtitle: "Arme de Légende · Passeur d'Écume",
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'passeur-ecume',
    rarity: 'legendaire',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 370,
    sellable: false,
    minLevel: 8,
    description:
      "Acier trempé dans l'écume hurlante de Pen-Hir : déchire les ennemis brisés ou trempés.",
    lore: 'Forgé pour fendre les récifs spectraux entre les aiguilles des Tas de Pois.',
    acquisitionHint: "Récompense de Pen-Hir / Quête du Passeur d'Écume.",
    accentColor: '#7dd3fc',
    atkBonus: 21,
    atkMultiplierBonus: 0.06,
    breakBonus: 18,
    critDamageBonus: 0.18,
    domainAffinityDeltas: { ecume: 0.18, tempete: 0.14 },
    attributeBonuses: { vivacite: 3, trempe: 2 },
    passiveIds: ['equip_tide_execution'],
    passiveSummary: 'Décuple les frappes critiques contre cibles trempées ou brisées.',
  },

  // ---- BARDE-TISSEUR (Staves) ----
  {
    id: 'wpn_bt_baton_chene',
    name: 'Bâton de Chêne Gravé',
    subtitle: 'Arme de départ · Barde-Tisseur',
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'barde-tisseur',
    rarity: 'commun',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 0,
    sellable: false,
    minLevel: 1,
    description:
      'Bâton de chêne incrusté de fil de laiton, accordé pour porter la voix et les chants anciens.',
    lore: 'Coupé dans une lisière de Cornouaille et poli par des années de veillées.',
    acquisitionHint: 'Équipement de départ du Barde-Tisseur.',
    accentColor: '#cfa034',
    atkBonus: 3,
    breakBonus: 4,
    domainAffinityDeltas: { foyer: 0.06 },
    attributeBonuses: { arcane: 1, verve: 1 },
  },
  {
    id: 'wpn_bt_crosse_airain',
    name: "Crosse d'Airain Accordée",
    subtitle: "Forge d'Erwan · Barde-Tisseur",
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'barde-tisseur',
    rarity: 'artisan',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 115,
    sellable: true,
    minLevel: 3,
    description:
      'Couronne de bronze vibrant au sommet du fût : amplifie les sorts de Foyer et la cadence des gwerzioù.',
    lore: 'Erwan a râlé toute une semaine pour accorder trois anneaux d’airain à la quinte juste.',
    acquisitionHint: "Boutique de la Forge d'Erwan (Havre de Ker-Ys).",
    accentColor: '#e5bc5c',
    atkBonus: 9,
    breakBonus: 8,
    domainAffinityDeltas: { foyer: 0.12, tempete: 0.08 },
    attributeBonuses: { arcane: 2, verve: 2 },
    passiveIds: ['equip_harmonic_focus'],
    passiveSummary: 'Amplifie les sorts harmoniques et le rayonnement de Foyer.',
  },
  {
    id: 'wpn_bt_bourdon_contrebandier',
    name: 'Bourdon des Contrebandiers',
    subtitle: 'Contrebande de Soazig · Barde-Tisseur',
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'barde-tisseur',
    rarity: 'rare',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 220,
    sellable: true,
    minLevel: 6,
    description:
      'Canne-bâton dissimulant une lame d’argent et des cordes de boyau tendues : charme les foules et trouble les esprits.',
    lore: 'Confisqué à un espion-troubadour de Quimper qui pariait trop gros aux dés.',
    acquisitionHint: 'Contrebande de Soazig sur la Jetée de Ker-Ys.',
    accentColor: '#c084fc',
    atkBonus: 14,
    breakBonus: 11,
    critDamageBonus: 0.1,
    domainAffinityDeltas: { voile: 0.12, tempete: 0.1 },
    attributeBonuses: { arcane: 2, verve: 3 },
    passiveIds: ['equip_silver_tongue_strike'],
    passiveSummary: 'Renforce la Verve en joute et les malédictions sonores en combat.',
  },
  {
    id: 'wpn_bt_diapason_ker_ys',
    name: 'Diapason Englouti de Ker-Ys',
    subtitle: 'Arme de Légende · Barde-Tisseur',
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'barde-tisseur',
    rarity: 'legendaire',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 375,
    sellable: false,
    minLevel: 8,
    description:
      'Fourche d’airain ancien vibrant sur la note exacte des cloches d’Ys : sublime tous les accords et requiems.',
    lore: 'Les anciens bardes affirmaient qu’un tel diapason pouvait calmer la mer ou réveiller la cité noyée.',
    acquisitionHint: 'Récompense du Sonneur Englouti / Quête du Barde-Tisseur.',
    accentColor: '#f5d061',
    atkBonus: 20,
    atkMultiplierBonus: 0.1,
    breakBonus: 16,
    domainAffinityDeltas: { foyer: 0.16, voile: 0.16 },
    attributeBonuses: { arcane: 4, verve: 2 },
    passiveIds: ['equip_ys_resonance'],
    passiveSummary: 'Résonance suprême d’Ys sur compétences et chants.',
  },

  // ---- OMBRIER DU YEUN (Sickles) ----
  {
    id: 'wpn_oy_serpe_ronces',
    name: 'Serpe des Ronces',
    subtitle: "Arme de départ · Ombrier du Yeun",
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'ombrier-yeun',
    rarity: 'commun',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 0,
    sellable: false,
    minLevel: 1,
    description:
      'Serpe rituelle à lame sombre utilisée par les marcheurs du seuil pour couper ronces et brumes.',
    lore: 'Trempée dans l’eau froide d’une source des Monts d’Arrée.',
    acquisitionHint: "Équipement de départ de l'Ombrier du Yeun.",
    accentColor: '#59a68b',
    atkBonus: 4,
    breakBonus: 5,
    domainAffinityDeltas: { voile: 0.06 },
    attributeBonuses: { arcane: 1, vivacite: 1 },
  },
  {
    id: 'wpn_oy_faucille_tourbe',
    name: 'Faucille de Tourbe Noire',
    subtitle: "Forge d'Erwan · Ombrier du Yeun",
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'ombrier-yeun',
    rarity: 'artisan',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 120,
    sellable: true,
    minLevel: 3,
    description:
      'Fer noirci à la tourbe et dentelé à l’intérieur de la courbe : mord profondément les cibles marquées.',
    lore: 'Erwan l’a forgée à contre-cœur en gardant un trèfle sec dans sa poche.',
    acquisitionHint: "Boutique de la Forge d'Erwan (Havre de Ker-Ys).",
    accentColor: '#4ec9a0',
    atkBonus: 10,
    breakBonus: 10,
    critDamageBonus: 0.08,
    domainAffinityDeltas: { voile: 0.12, ecume: 0.08 },
    attributeBonuses: { arcane: 2, vivacite: 1 },
    passiveIds: ['equip_bog_venom'],
    passiveSummary: 'Imprègne les entailles de froid tourbeux et amplifie le Voile.',
  },
  {
    id: 'wpn_oy_croc_brume_soazig',
    name: 'Croc de Brume du Youdig',
    subtitle: "Contrebande de Soazig · Ombrier du Yeun",
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'ombrier-yeun',
    rarity: 'rare',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 235,
    sellable: true,
    minLevel: 6,
    description:
      'Lame recourbée en acier bleui qui boit l’éclat spectral pour nourrir des critiques foudroyants.',
    lore: 'Soazig refuse de la toucher à mains nues et la vend enveloppée dans de la toile cirée.',
    acquisitionHint: 'Contrebande de Soazig sur la Jetée de Ker-Ys.',
    accentColor: '#2dd4bf',
    atkBonus: 16,
    breakBonus: 12,
    critDamageBonus: 0.15,
    domainAffinityDeltas: { voile: 0.16 },
    attributeBonuses: { arcane: 2, vivacite: 2 },
    passiveIds: ['equip_veil_siphon'],
    passiveSummary: 'Accroît les dégâts critiques et le drain sur cibles marquées.',
  },
  {
    id: 'wpn_oy_faux_seuil_annwn',
    name: "Faux du Seuil de l'Annwn",
    subtitle: "Arme de Légende · Ombrier du Yeun",
    category: 'weapon',
    allowedSlots: ['weapon'],
    classRestriction: 'ombrier-yeun',
    rarity: 'legendaire',
    forgeable: true,
    runeSlot: true,
    buyPriceEcus: 385,
    sellable: false,
    minLevel: 8,
    description:
      'Grande faux rituelle gravée aux sceaux de l’Annwn : tranche le Voile lui-même et récolte la vitalité spectrale.',
    lore: 'On dit que le Passeur du Youdig ne prête une telle lame qu’à ceux qui lui tiennent tête.',
    acquisitionHint: "Récompense du Dolmen / Pen-Hir & Quête de l'Ombrier du Yeun.",
    accentColor: '#5ef7be',
    atkBonus: 22,
    atkMultiplierBonus: 0.08,
    breakBonus: 18,
    critDamageBonus: 0.16,
    domainAffinityDeltas: { voile: 0.22, granit: 0.08 },
    attributeBonuses: { arcane: 3, vivacite: 3 },
    passiveIds: ['equip_annwn_reaper'],
    passiveSummary: 'Décuple la détonation de Marque de l’Annwn et les frappes du Voile.',
  },
];

// ============================================================================
// 3. ARMORS & CLOAKS (8 Forgeable +0..+5 Pieces)
// ============================================================================

const ARMOR_ITEMS: ReadonlyArray<EquipmentItemDef> = [
  {
    id: 'arm_vareuse_toile',
    name: 'Vareuse de Toile Écrue',
    subtitle: 'Tenue de départ · Tous veilleurs',
    category: 'armor',
    allowedSlots: ['armor'],
    rarity: 'commun',
    forgeable: true,
    runeSlot: false,
    buyPriceEcus: 0,
    sellable: false,
    minLevel: 1,
    description:
      'Vareuse épaisse de toile bretonne qui coupe le vent salé et amortit les premiers chocs.',
    lore: 'Tissée serrée à Quimper et raccommodée à la grosse aiguille sur les quais.',
    acquisitionHint: 'Équipement de départ de toutes les classes.',
    accentColor: '#9c9282',
    defenseBonus: 2,
    maxHpBonus: 10,
    attributeBonuses: { vigueur: 1 },
  },
  {
    id: 'arm_manteau_cire',
    name: 'Manteau de Ciré Huilé',
    subtitle: 'Armure Côtière · Résistance Écume',
    category: 'armor',
    allowedSlots: ['armor'],
    rarity: 'artisan',
    forgeable: true,
    runeSlot: false,
    buyPriceEcus: 85,
    sellable: true,
    minLevel: 2,
    description:
      'Toile enduite d’huile de lin et de cire : laisse glisser les embruns salins et allège la foulée.',
    lore: 'Indispensable sur la rade quand le suroît tourne au grain serré.',
    acquisitionHint: 'Foyer de Katell ou Comptoir de Yann le Veilleur.',
    accentColor: '#c9933c',
    defenseBonus: 4,
    maxHpBonus: 22,
    domainAffinityDeltas: { ecume: 0.08 },
    attributeBonuses: { vigueur: 1, vivacite: 1 },
    veilResistPct: 5,
    passiveIds: ['equip_salt_shedder'],
    passiveSummary: 'Atténue la morsure des embruns (-5% Voile, +8% Écume).',
  },
  {
    id: 'arm_gambison_ker_ys',
    name: 'Gambison du Guetteur de Ker-Ys',
    subtitle: "Forge d'Erwan · Matelassé & Foyer",
    category: 'armor',
    allowedSlots: ['armor'],
    rarity: 'artisan',
    forgeable: true,
    runeSlot: false,
    buyPriceEcus: 130,
    sellable: true,
    minLevel: 4,
    description:
      'Pourpoint matelassé renforcé de cuir bouilli aux épaules : solide protection de combat terrestre.',
    lore: 'Porté par les anciens guetteurs des tours de garde de la presqu’île de Crozon.',
    acquisitionHint: "Boutique de la Forge d'Erwan (Havre de Ker-Ys).",
    accentColor: '#b56e3f',
    defenseBonus: 6,
    maxHpBonus: 32,
    domainAffinityDeltas: { foyer: 0.08 },
    attributeBonuses: { vigueur: 2, trempe: 1 },
    passiveIds: ['equip_hearth_resolve'],
    passiveSummary: 'Renforce la ténacité physique et les résistances du Foyer.',
  },
  {
    id: 'arm_broigne_granit',
    name: 'Broigne de Granit Cerclée',
    subtitle: "Forge d'Erwan · Armure Lourde",
    category: 'armor',
    allowedSlots: ['armor'],
    rarity: 'rare',
    forgeable: true,
    runeSlot: false,
    buyPriceEcus: 215,
    sellable: true,
    minLevel: 6,
    description:
      'Écailles d’acier et d’ardoise rivées sur cuir épais : défense massive et fenêtre de parade élargie.',
    lore: 'Pèse son quintal sur la balance, mais arrête un coup de hallebarde comme un mur de menhir.',
    acquisitionHint: "Boutique de la Forge d'Erwan (Havre de Ker-Ys).",
    accentColor: '#8d9ba3',
    defenseBonus: 10,
    maxHpBonus: 48,
    domainAffinityDeltas: { granit: 0.12 },
    attributeBonuses: { vigueur: 3, trempe: 2 },
    parryBonusSec: 0.03,
    passiveIds: ['equip_granite_bulwark'],
    passiveSummary: 'Élargit la parade (+30 ms) et renforce la garde de Granit.',
  },
  {
    id: 'arm_manteau_veilleur',
    name: 'Manteau Long du Veilleur',
    subtitle: 'Tenue de Phare · Tempête & Anti-Voile',
    category: 'armor',
    allowedSlots: ['armor'],
    rarity: 'rare',
    forgeable: true,
    runeSlot: false,
    buyPriceEcus: 200,
    sellable: true,
    minLevel: 5,
    description:
      'Grand manteau de laine noire doublé de fils runiques : coupe la brume d’Ys et facilite les esquives.',
    lore: 'Cousu selon le patron des gardiens d’Ouessant et du fanal de la Chapelle.',
    acquisitionHint: 'Comptoir de Yann ou Fanal de Gwenola (Îlot de la Chapelle).',
    accentColor: '#56c2cc',
    defenseBonus: 7,
    maxHpBonus: 36,
    domainAffinityDeltas: { tempete: 0.1 },
    attributeBonuses: { vivacite: 2, arcane: 2 },
    dodgeBonusSec: 0.03,
    veilResistPct: 12,
    passiveIds: ['equip_storm_cloak'],
    passiveSummary: 'Allonge l’esquive (+30 ms) et réduit de 12% la montée du Voile.',
  },
  {
    id: 'arm_caban_corsaire',
    name: "Caban de Contrebande d'Iroise",
    subtitle: 'Contrebande de Soazig · Crit & Verve',
    category: 'armor',
    allowedSlots: ['armor'],
    rarity: 'rare',
    forgeable: true,
    runeSlot: false,
    buyPriceEcus: 230,
    sellable: true,
    minLevel: 6,
    description:
      'Drap marin bleu nuit à boutons d’argent : prestance redoutable en joute verbale et frappes précises.',
    lore: 'Un tel caban ouvre les portes des tavernes de Molène avant même que vous ne payiez la tournée.',
    acquisitionHint: 'Contrebande de Soazig sur la Jetée de Ker-Ys.',
    accentColor: '#3b82f6',
    defenseBonus: 7,
    maxHpBonus: 34,
    critDamageBonus: 0.08,
    domainAffinityDeltas: { ecume: 0.1 },
    attributeBonuses: { vivacite: 2, verve: 3 },
    passiveIds: ['equip_corsair_panache'],
    passiveSummary: '+3 Verve pour joutes/négoce et +8% dégâts critiques.',
  },
  {
    id: 'arm_chasuble_airain',
    name: "Chasuble d'Airain Consacrée",
    subtitle: 'Fanal & Chapelle · Foyer & Arcane',
    category: 'armor',
    allowedSlots: ['armor'],
    rarity: 'relique',
    forgeable: true,
    runeSlot: false,
    buyPriceEcus: 285,
    sellable: true,
    minLevel: 7,
    description:
      'Tunique brodée de maillons de bronze bénis : haute résistance au Voile et puissance arcanique.',
    lore: 'Tissée jadis par les copistes de Landévennec pour protéger les porteurs de reliques.',
    acquisitionHint: 'Fanal de Gwenola (Îlot de la Chapelle) ou récompense de faction.',
    accentColor: '#eab308',
    defenseBonus: 9,
    maxHpBonus: 44,
    domainAffinityDeltas: { foyer: 0.14 },
    attributeBonuses: { arcane: 3, vigueur: 2 },
    veilResistPct: 15,
    passiveIds: ['equip_brazen_ward'],
    passiveSummary: 'Réduit de 15% la pression du Voile et amplifie le Domaine Foyer.',
  },
  {
    id: 'arm_cape_tourbe_annwn',
    name: 'Cape de Tourbe & de Brume',
    subtitle: 'Relique de Contrebande · Voile & Esquive',
    category: 'armor',
    allowedSlots: ['armor'],
    rarity: 'relique',
    forgeable: true,
    runeSlot: false,
    buyPriceEcus: 320,
    sellable: true,
    minLevel: 8,
    description:
      'Étoffe teinte dans la tourbe noire et imprégnée d’essences d’Ys : esquive fantomatique et maîtrise du Voile.',
    lore: 'Semble avaler la lumière des fanaux à mesure que la nuit tombe sur la falaise.',
    acquisitionHint: 'Contrebande rare de Soazig ou récompense de Pen-Hir.',
    accentColor: '#4fd1c5',
    defenseBonus: 8,
    maxHpBonus: 40,
    domainAffinityDeltas: { voile: 0.16 },
    attributeBonuses: { arcane: 2, vivacite: 2, trempe: 1 },
    dodgeBonusSec: 0.04,
    veilResistPct: 18,
    passiveIds: ['equip_veil_shroud'],
    passiveSummary: 'Esquive étendue (+40 ms), -18% Voile et +16% affinité Voile.',
  },
];

// ============================================================================
// 4. RELIC ACCESSORIES (All 9 existing `RelicId` from relics.ts — equippable!)
// ============================================================================

export function getRelicAccessoryId(relicId: RelicId): string {
  return `acc_relic_${relicId}`;
}

const RELIC_ACCESSORY_ITEMS: ReadonlyArray<EquipmentItemDef> = [
  {
    id: getRelicAccessoryId('torc_tumulus'),
    name: RELICS_CATALOG.torc_tumulus.name,
    subtitle: 'Relique du Finistère · Accessoire',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'relique',
    forgeable: false,
    runeSlot: false,
    relicId: 'torc_tumulus',
    buyPriceEcus: 280,
    sellable: false,
    minLevel: 1,
    description: RELICS_CATALOG.torc_tumulus.shortEffect,
    lore: RELICS_CATALOG.torc_tumulus.lore,
    acquisitionHint:
      'Purifier la Pierre de la Lande / Cairn Fendu du Promontoire (ou contrebande rare de Soazig).',
    accentColor: '#d99a4e',
    maxHpBonus: 14,
    domainAffinityDeltas: { granit: 0.08 },
    attributeBonuses: { trempe: 2, vigueur: 1 },
    passiveIds: ['relic_torc_tumulus'],
    passiveSummary: RELICS_CATALOG.torc_tumulus.shortEffect,
  },
  {
    id: getRelicAccessoryId('eclat_menhir'),
    name: RELICS_CATALOG.eclat_menhir.name,
    subtitle: 'Relique du Finistère · Accessoire',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'relique',
    forgeable: false,
    runeSlot: false,
    relicId: 'eclat_menhir',
    buyPriceEcus: 340,
    sellable: false,
    minLevel: 1,
    description: RELICS_CATALOG.eclat_menhir.shortEffect,
    lore: RELICS_CATALOG.eclat_menhir.lore,
    acquisitionHint: RELICS_CATALOG.eclat_menhir.sourceHint,
    accentColor: '#4cf2df',
    atkBonus: 6,
    breakBonus: 10,
    domainAffinityDeltas: { granit: 0.14 },
    attributeBonuses: { trempe: 2 },
    passiveIds: ['relic_eclat_menhir'],
    passiveSummary: RELICS_CATALOG.eclat_menhir.shortEffect,
  },
  {
    id: getRelicAccessoryId('goutte_annwn'),
    name: RELICS_CATALOG.goutte_annwn.name,
    subtitle: 'Relique du Finistère · Accessoire',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'relique',
    forgeable: false,
    runeSlot: false,
    relicId: 'goutte_annwn',
    buyPriceEcus: 290,
    sellable: false,
    minLevel: 1,
    description: RELICS_CATALOG.goutte_annwn.shortEffect,
    lore: RELICS_CATALOG.goutte_annwn.lore,
    acquisitionHint:
      "Vaincre l'Escarmouche du Dolmen ou accorder la Triade du Promontoire.",
    accentColor: '#6ee7b7',
    domainAffinityDeltas: { voile: 0.12 },
    attributeBonuses: { vivacite: 2, arcane: 2 },
    dodgeBonusSec: 0.04,
    passiveIds: ['relic_goutte_annwn'],
    passiveSummary: RELICS_CATALOG.goutte_annwn.shortEffect,
  },
  {
    id: getRelicAccessoryId('medaillon_sainte_marine'),
    name: RELICS_CATALOG.medaillon_sainte_marine.name,
    subtitle: 'Relique du Finistère · Accessoire',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'relique',
    forgeable: false,
    runeSlot: false,
    relicId: 'medaillon_sainte_marine',
    buyPriceEcus: 270,
    sellable: false,
    minLevel: 1,
    description: RELICS_CATALOG.medaillon_sainte_marine.shortEffect,
    lore: RELICS_CATALOG.medaillon_sainte_marine.lore,
    acquisitionHint:
      "Révéler la Cache Spectrale / Autel de l'Îlot de la Chapelle (ou quête de Katell).",
    accentColor: '#f5c542',
    defenseBonus: 3,
    maxHpBonus: 20,
    domainAffinityDeltas: { foyer: 0.12 },
    attributeBonuses: { vigueur: 2 },
    parryBonusSec: 0.03,
    passiveIds: ['relic_medaillon_sainte_marine'],
    passiveSummary: RELICS_CATALOG.medaillon_sainte_marine.shortEffect,
  },
  {
    id: getRelicAccessoryId('compas_amers'),
    name: RELICS_CATALOG.compas_amers.name,
    subtitle: 'Relique du Finistère · Accessoire',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'relique',
    forgeable: false,
    runeSlot: false,
    relicId: 'compas_amers',
    buyPriceEcus: 240,
    sellable: false,
    minLevel: 1,
    description: RELICS_CATALOG.compas_amers.shortEffect,
    lore: RELICS_CATALOG.compas_amers.lore,
    acquisitionHint:
      'Remporter la joute contre Yann le Veilleur ou acheter sa réserve à la Chapelle.',
    accentColor: '#68d8f8',
    domainAffinityDeltas: { ecume: 0.12, tempete: 0.08 },
    attributeBonuses: { vivacite: 2, verve: 2 },
    passiveIds: ['relic_compas_amers'],
    passiveSummary: RELICS_CATALOG.compas_amers.shortEffect,
  },
  {
    id: getRelicAccessoryId('ecaille_pen_hir'),
    name: RELICS_CATALOG.ecaille_pen_hir.name,
    subtitle: 'Relique du Finistère · Accessoire',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'relique',
    forgeable: false,
    runeSlot: false,
    relicId: 'ecaille_pen_hir',
    buyPriceEcus: 360,
    sellable: false,
    minLevel: 1,
    description: RELICS_CATALOG.ecaille_pen_hir.shortEffect,
    lore: RELICS_CATALOG.ecaille_pen_hir.lore,
    acquisitionHint: RELICS_CATALOG.ecaille_pen_hir.sourceHint,
    accentColor: '#38bdf8',
    atkBonus: 8,
    breakBonus: 12,
    domainAffinityDeltas: { ecume: 0.12 },
    attributeBonuses: { trempe: 2 },
    passiveIds: ['relic_ecaille_pen_hir'],
    passiveSummary: RELICS_CATALOG.ecaille_pen_hir.shortEffect,
  },
  {
    id: getRelicAccessoryId('tourbe_yeun'),
    name: RELICS_CATALOG.tourbe_yeun.name,
    subtitle: 'Relique Post-Acte I · Accessoire',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'relique',
    forgeable: false,
    runeSlot: false,
    relicId: 'tourbe_yeun',
    buyPriceEcus: 420,
    sellable: false,
    minLevel: 12,
    description: RELICS_CATALOG.tourbe_yeun.shortEffect,
    lore: RELICS_CATALOG.tourbe_yeun.lore,
    acquisitionHint: `${RELICS_CATALOG.tourbe_yeun.sourceHint} (Acte IV · Post-Slice).`,
    accentColor: '#4c7a67',
    defenseBonus: 4,
    maxHpBonus: 24,
    domainAffinityDeltas: { voile: 0.12 },
    attributeBonuses: { vigueur: 2, arcane: 1 },
    veilResistPct: 12,
    passiveIds: ['relic_tourbe_yeun'],
    passiveSummary: RELICS_CATALOG.tourbe_yeun.shortEffect,
  },
  {
    id: getRelicAccessoryId('quartz_roch_ruz'),
    name: RELICS_CATALOG.quartz_roch_ruz.name,
    subtitle: 'Relique Post-Acte I · Accessoire',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'relique',
    forgeable: false,
    runeSlot: false,
    relicId: 'quartz_roch_ruz',
    buyPriceEcus: 450,
    sellable: false,
    minLevel: 15,
    description: RELICS_CATALOG.quartz_roch_ruz.shortEffect,
    lore: RELICS_CATALOG.quartz_roch_ruz.lore,
    acquisitionHint: `${RELICS_CATALOG.quartz_roch_ruz.sourceHint} (Acte IV · Post-Slice).`,
    accentColor: '#d8b4fe',
    atkBonus: 8,
    critDamageBonus: 0.12,
    domainAffinityDeltas: { tempete: 0.14 },
    attributeBonuses: { arcane: 3 },
    passiveIds: ['relic_quartz_roch_ruz'],
    passiveSummary: RELICS_CATALOG.quartz_roch_ruz.shortEffect,
  },
  {
    id: getRelicAccessoryId('echo_saint_michel'),
    name: RELICS_CATALOG.echo_saint_michel.name,
    subtitle: 'Relique Suprême Post-Acte I · Accessoire',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'legendaire',
    forgeable: false,
    runeSlot: false,
    relicId: 'echo_saint_michel',
    buyPriceEcus: 600,
    sellable: false,
    minLevel: 18,
    description: RELICS_CATALOG.echo_saint_michel.shortEffect,
    lore: RELICS_CATALOG.echo_saint_michel.lore,
    acquisitionHint: `${RELICS_CATALOG.echo_saint_michel.sourceHint} (Acte IV · Post-Slice).`,
    accentColor: '#facc15',
    atkBonus: 10,
    maxHpBonus: 28,
    domainAffinityDeltas: { foyer: 0.18 },
    attributeBonuses: { arcane: 3, verve: 2 },
    veilResistPct: 15,
    passiveIds: ['relic_echo_saint_michel'],
    passiveSummary: RELICS_CATALOG.echo_saint_michel.shortEffect,
  },
];

// ============================================================================
// 5. NEW BRETON TALISMANS & ACCESSORIES (10 Accessories)
// ============================================================================

const BRETON_TALISMAN_ITEMS: ReadonlyArray<EquipmentItemDef> = [
  {
    id: 'acc_anneau_sel_iroise',
    name: "Anneau de Sel d'Iroise",
    subtitle: 'Talisman Marin · Écume',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'commun',
    forgeable: false,
    runeSlot: false,
    buyPriceEcus: 65,
    sellable: true,
    minLevel: 1,
    description:
      "Bague d'étain sertie d'un cristal de sel gris : affûte la frappe et favorise les flux d'Écume.",
    lore: 'Les marins de Crozon en portent un au pouce pour ne jamais perdre le sens du courant.',
    acquisitionHint: 'Foyer de Katell (Havre de Ker-Ys).',
    accentColor: '#7dd3fc',
    atkBonus: 3,
    breakBonus: 4,
    domainAffinityDeltas: { ecume: 0.08 },
    attributeBonuses: { vivacite: 1 },
  },
  {
    id: 'acc_amulette_bruyere',
    name: 'Amulette de Bruyère & Cire',
    subtitle: 'Talisman du Foyer · Santé & Anti-Voile',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'commun',
    forgeable: false,
    runeSlot: false,
    buyPriceEcus: 75,
    sellable: true,
    minLevel: 1,
    description:
      'Sachet cousu de bruyère pourpre et de cire bénie : fortifie le corps (+18 PV) et rassure face à la brume.',
    lore: 'Katell en accroche au-dessus de chaque berceau de Ker-Ys dès la Toussaint.',
    acquisitionHint: 'Foyer de Katell (Havre de Ker-Ys).',
    accentColor: '#b565a7',
    maxHpBonus: 18,
    domainAffinityDeltas: { foyer: 0.08 },
    attributeBonuses: { vigueur: 2 },
    veilResistPct: 6,
    passiveIds: ['equip_herbal_vigor'],
    passiveSummary: '+18 PV max · +2 Vigueur · -6% pression du Voile.',
  },
  {
    id: 'acc_medaille_caboteur',
    name: 'Médaille du Caboteur',
    subtitle: 'Insigne Naval · Yann le Veilleur',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'artisan',
    forgeable: false,
    runeSlot: false,
    buyPriceEcus: 80,
    sellable: true,
    minLevel: 2,
    description:
      'Médaille de cuivre frappée d’une barque à rames : affermit le pied marin et la parole sur les quais.',
    lore: 'Remise jadis aux pilotes capables de passer la rade de nuit sans toucher un récif.',
    acquisitionHint: 'Comptoir de Yann le Veilleur (Îlot de la Chapelle).',
    accentColor: '#d99a4e',
    defenseBonus: 2,
    maxHpBonus: 14,
    attributeBonuses: { vivacite: 1, verve: 1 },
    seaSpeedBonusPct: 8,
    passiveIds: ['equip_steady_oars'],
    passiveSummary: '+8% vitesse en mer et aisance dans les échanges portuaires.',
  },
  {
    id: 'acc_clou_beni_erwan',
    name: "Clou Béni d'Erwan",
    subtitle: 'Fétiche de Forge · Défense & Trempe',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'artisan',
    forgeable: false,
    runeSlot: false,
    buyPriceEcus: 90,
    sellable: true,
    minLevel: 3,
    description:
      'Gros clou de charpente tordu en pendentif et trempé à l’eau froide : encaisse les coups sans plier.',
    lore: 'Forgé le soir de la Saint-Éloi pour détourner le fer ennemi.',
    acquisitionHint: "Boutique de la Forge d'Erwan (Havre de Ker-Ys).",
    accentColor: '#e07a3b',
    defenseBonus: 4,
    maxHpBonus: 16,
    domainAffinityDeltas: { granit: 0.08 },
    attributeBonuses: { trempe: 2 },
    passiveIds: ['equip_iron_guard'],
    passiveSummary: '+4 DEF · +16 PV · renforce la solidité de garde.',
  },
  {
    id: 'acc_chevaliere_gouaille',
    name: 'Chevalière des Grandes Gueules',
    subtitle: 'Bague de Taverne · Verve & Négoce',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'artisan',
    forgeable: false,
    runeSlot: false,
    buyPriceEcus: 95,
    sellable: true,
    minLevel: 2,
    description:
      'Anneau de laiton gravé d’une chope et d’une langue de feu : booste la Verve (+3) en joute et négoce.',
    lore: 'Récompense officieuse de quiconque tient trois tournées face à Gwenole sans baisser les yeux.',
    acquisitionHint: "Foyer de Katell / Taverne de L'Ancre d'Ys.",
    accentColor: '#e8a838',
    attributeBonuses: { verve: 3, vivacite: 1 },
    passiveIds: ['equip_tavern_wit'],
    passiveSummary: '+3 Verve pour les joutes verbales et la négociation marchande.',
  },
  {
    id: 'acc_broche_oghamique',
    name: 'Broche Oghamique de Crozon',
    subtitle: 'Fermoir Runique · Arcane & Voile',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'artisan',
    forgeable: false,
    runeSlot: false,
    buyPriceEcus: 110,
    sellable: true,
    minLevel: 4,
    description:
      'Fibule d’argent gravée d’entailles oghamiques : canalise l’Arcane et stabilise l’esprit sous le Voile.',
    lore: 'Les signes gravés reprennent la cadence des pierres levées du promontoire.',
    acquisitionHint: 'Fanal de Gwenola (Îlot de la Chapelle).',
    accentColor: '#76e2d6',
    atkBonus: 5,
    domainAffinityDeltas: { voile: 0.1 },
    attributeBonuses: { arcane: 2 },
    veilResistPct: 8,
    passiveIds: ['equip_ogham_ward'],
    passiveSummary: '+2 Arcane · +10% affinité Voile · -8% pression du Voile.',
  },
  {
    id: 'acc_bourse_contrebandier',
    name: 'Bourse Double de Soazig',
    subtitle: 'Accessoire Corsaire · Écus & Critiques',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'rare',
    forgeable: false,
    runeSlot: false,
    buyPriceEcus: 135,
    sellable: true,
    minLevel: 5,
    description:
      'Bourse à double fond cousue de fil d’or : aiguise le flair pour les Écus, les critiques et le bluff.',
    lore: 'Personne n’a jamais vu Soazig payer le plein tarif — ni déclarer la vraie cargaison.',
    acquisitionHint: 'Contrebande de Soazig sur la Jetée de Ker-Ys.',
    accentColor: '#f0b849',
    critDamageBonus: 0.08,
    attributeBonuses: { verve: 2, vivacite: 2 },
    ecusGainBonusPct: 10,
    passiveIds: ['equip_ecus_finder'],
    passiveSummary: 'Augmente les gains en Écus (+10%) et les dégâts critiques (+8%).',
  },
  {
    id: 'acc_sceau_granit_arree',
    name: 'Sceau de Granit des Landes',
    subtitle: 'Talisman Lourd · Parade & Contre',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'rare',
    forgeable: false,
    runeSlot: false,
    buyPriceEcus: 165,
    sellable: true,
    minLevel: 6,
    description:
      'Médaillon de granit veiné cerclé de fer : renforce PV, Défense et élargit la fenêtre de parade parfaite.',
    lore: 'Taillé dans une veine de granit gris identique à celle du Grand Menhir.',
    acquisitionHint: "Boutique de la Forge d'Erwan (Havre de Ker-Ys).",
    accentColor: '#9aa8b0',
    defenseBonus: 5,
    maxHpBonus: 24,
    domainAffinityDeltas: { granit: 0.12 },
    attributeBonuses: { vigueur: 2, trempe: 2 },
    parryBonusSec: 0.03,
    passiveIds: ['equip_stone_counter'],
    passiveSummary: '+30 ms fenêtre de parade · +5 DEF · +12% affinité Granit.',
  },
  {
    id: 'acc_lentille_fanal',
    name: 'Lentille du Grand Fanal',
    subtitle: 'Relique Optique · Foyer & Tempête',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'rare',
    forgeable: false,
    runeSlot: false,
    buyPriceEcus: 175,
    sellable: true,
    minLevel: 6,
    description:
      'Prisme de verre taillé monté sur laiton : perce le brouillard d’Ys et intensifie Foyer et Tempête.',
    lore: 'Un éclat de l’ancien fanal de la Chapelle qui continue de luire faiblement dans le noir.',
    acquisitionHint: 'Fanal de Gwenola (Îlot de la Chapelle).',
    accentColor: '#fde047',
    atkBonus: 6,
    breakBonus: 6,
    domainAffinityDeltas: { foyer: 0.12, tempete: 0.1 },
    attributeBonuses: { arcane: 2, vivacite: 1 },
    veilResistPct: 12,
    passiveIds: ['equip_lantern_pierce'],
    passiveSummary: '-12% pression du Voile · +12% Foyer · +10% Tempête.',
  },
  {
    id: 'acc_croc_congre_pen_hir',
    name: 'Croc de Congre de Pen-Hir',
    subtitle: 'Trophée Marin · Assaut & Brisure',
    category: 'accessory',
    allowedSlots: ['accessory1', 'accessory2'],
    rarity: 'rare',
    forgeable: false,
    runeSlot: false,
    buyPriceEcus: 190,
    sellable: true,
    minLevel: 7,
    description:
      'Dent polie d’un congre géant des Tas de Pois : décuple la violence des frappes et la Brisure marine.',
    lore: 'Les pêcheurs de Camaret racontent que ces bêtes rôdent autour des épaves noyées de Pen-Hir.',
    acquisitionHint: 'Contrebande de Soazig (Jetée de Ker-Ys) ou butin de Pen-Hir.',
    accentColor: '#38bdf8',
    atkBonus: 8,
    breakBonus: 10,
    critDamageBonus: 0.1,
    domainAffinityDeltas: { ecume: 0.12 },
    attributeBonuses: { trempe: 2 },
    passiveIds: ['equip_sea_fang'],
    passiveSummary: '+8 ATQ · +10 Brisure · +10% dégâts critiques.',
  },
];

// ============================================================================
// UNIFIED EQUIPMENT CATALOG
// ============================================================================

export const EQUIPMENT_LIST: ReadonlyArray<EquipmentItemDef> = [
  ...WEAPON_ITEMS,
  ...ARMOR_ITEMS,
  ...RELIC_ACCESSORY_ITEMS,
  ...BRETON_TALISMAN_ITEMS,
];

export const EQUIPMENT_CATALOG: Record<string, EquipmentItemDef> = Object.fromEntries(
  EQUIPMENT_LIST.map((item) => [item.id, item])
);

export const STARTER_WEAPON_BY_CLASS: Record<ClassId, string> = {
  'garde-menhir': 'wpn_gm_marteau_granit',
  'passeur-ecume': 'wpn_pe_sabre_abordage',
  'barde-tisseur': 'wpn_bt_baton_chene',
  'ombrier-yeun': 'wpn_oy_serpe_ronces',
};

export const STARTER_ARMOR_ID = 'arm_vareuse_toile';

// ============================================================================
// 6. MERCHANTS CATALOG (`MERCHANT_CATALOGS`)
// ============================================================================

export const MERCHANT_CATALOGS: Record<MerchantId, MerchantCatalogDef> = {
  erwan: {
    id: 'erwan',
    npcId: 'erwan',
    shopName: "Forge d'Erwan le Marteleur",
    subtitle: 'Armes trempées, armures forgées, forge +1→+5 & gravure runique',
    locationLabel: 'Forge de Ker-Ys',
    zoneId: 'crozon_rade',
    equipmentIds: [
      'wpn_gm_masse_alignements',
      'wpn_pe_lame_suroit',
      'wpn_bt_crosse_airain',
      'wpn_oy_faucille_tourbe',
      'arm_gambison_ker_ys',
      'arm_broigne_granit',
      'acc_clou_beni_erwan',
      'acc_sceau_granit_arree',
    ],
    consumables: [{ consumableId: 'sel_iroise', priceEcus: CONSUMABLE_SHOP_PRICES_ECUS.sel_iroise }],
    runeIds: ['granit', 'foyer'],
    offersWeaponForge: true,
    offersArmorForge: true,
    offersRuneEngraving: true,
    offersCooking: false,
    offersInnRest: false,
    sellMultiplier: 0.5,
  },
  katell: {
    id: 'katell',
    npcId: 'katell',
    shopName: "Foyer & Auberge de Katell",
    subtitle: 'Cuisine bretonne, nuitées, apothicaire & talismans du havre',
    locationLabel: 'Foyer de Ker-Ys',
    zoneId: 'crozon_rade',
    equipmentIds: [
      'arm_manteau_cire',
      'acc_anneau_sel_iroise',
      'acc_amulette_bruyere',
      'acc_chevaliere_gouaille',
    ],
    consumables: [
      { consumableId: 'cidre_ker_ys', priceEcus: CONSUMABLE_SHOP_PRICES_ECUS.cidre_ker_ys },
      { consumableId: 'baume_tourbe', priceEcus: CONSUMABLE_SHOP_PRICES_ECUS.baume_tourbe },
      { consumableId: 'huile_lanterne', priceEcus: CONSUMABLE_SHOP_PRICES_ECUS.huile_lanterne },
      { consumableId: 'sel_iroise', priceEcus: CONSUMABLE_SHOP_PRICES_ECUS.sel_iroise },
    ],
    runeIds: [],
    offersWeaponForge: false,
    offersArmorForge: false,
    offersRuneEngraving: false,
    offersCooking: true,
    offersInnRest: true,
    sellMultiplier: 0.45,
  },
  yann: {
    id: 'yann',
    npcId: 'yann',
    shopName: 'Comptoir du Veilleur Yann',
    subtitle: 'Équipement maritime, fanaux, vivres de rade & Compas des Amers',
    locationLabel: 'Îlot de la Chapelle',
    zoneId: 'crozon_rade',
    equipmentIds: [
      'arm_manteau_cire',
      'arm_manteau_veilleur',
      'acc_medaille_caboteur',
      getRelicAccessoryId('compas_amers'),
    ],
    consumables: [
      { consumableId: 'huile_lanterne', priceEcus: CONSUMABLE_SHOP_PRICES_ECUS.huile_lanterne },
      { consumableId: 'cidre_ker_ys', priceEcus: CONSUMABLE_SHOP_PRICES_ECUS.cidre_ker_ys },
      { consumableId: 'sel_iroise', priceEcus: CONSUMABLE_SHOP_PRICES_ECUS.sel_iroise },
    ],
    runeIds: [],
    offersWeaponForge: false,
    offersArmorForge: false,
    offersRuneEngraving: false,
    offersCooking: false,
    offersInnRest: false,
    sellMultiplier: 0.48,
  },
  soazig: {
    id: 'soazig',
    npcId: 'soazig',
    shopName: 'Contrebande de Soazig',
    subtitle: 'Armes rares de Molène, tenues corsaires, talismans & reliques de cale',
    locationLabel: 'Jetée de Ker-Ys',
    zoneId: 'crozon_rade',
    equipmentIds: [
      'wpn_gm_pic_corsaire_fer',
      'wpn_pe_coutelas_molene',
      'wpn_bt_bourdon_contrebandier',
      'wpn_oy_croc_brume_soazig',
      'arm_caban_corsaire',
      'arm_cape_tourbe_annwn',
      'acc_bourse_contrebandier',
      'acc_croc_congre_pen_hir',
      getRelicAccessoryId('torc_tumulus'),
    ],
    consumables: [
      { consumableId: 'huile_lanterne', priceEcus: CONSUMABLE_SHOP_PRICES_ECUS.huile_lanterne },
      { consumableId: 'sel_iroise', priceEcus: CONSUMABLE_SHOP_PRICES_ECUS.sel_iroise },
    ],
    runeIds: ['ecume', 'voile'],
    offersWeaponForge: false,
    offersArmorForge: false,
    offersRuneEngraving: false,
    offersCooking: false,
    offersInnRest: false,
    sellMultiplier: 0.55,
  },
  gwenola: {
    id: 'gwenola',
    npcId: 'gwenola',
    shopName: 'Fanal de Gwenola',
    subtitle: 'Runes des 5 Domaines, gravure runique & parures anti-Voile',
    locationLabel: 'Fanal de la Chapelle',
    zoneId: 'crozon_rade',
    equipmentIds: [
      'arm_manteau_veilleur',
      'arm_chasuble_airain',
      'acc_broche_oghamique',
      'acc_lentille_fanal',
    ],
    consumables: [
      { consumableId: 'huile_lanterne', priceEcus: CONSUMABLE_SHOP_PRICES_ECUS.huile_lanterne },
      { consumableId: 'sel_iroise', priceEcus: CONSUMABLE_SHOP_PRICES_ECUS.sel_iroise },
      { consumableId: 'baume_tourbe', priceEcus: CONSUMABLE_SHOP_PRICES_ECUS.baume_tourbe },
    ],
    runeIds: ['granit', 'ecume', 'tempete', 'foyer', 'voile'],
    offersWeaponForge: false,
    offersArmorForge: false,
    offersRuneEngraving: true,
    offersCooking: false,
    offersInnRest: false,
    sellMultiplier: 0.5,
  },
};

export const MERCHANT_IDS: ReadonlyArray<MerchantId> = [
  'erwan',
  'katell',
  'yann',
  'soazig',
  'gwenola',
];

export const MERCHANT_LIST: ReadonlyArray<MerchantCatalogDef> = MERCHANT_IDS.map(
  (id) => MERCHANT_CATALOGS[id]
);

// ============================================================================
// 7. RELIC ACQUISITION SOURCES (All 6 Crozon/Pen-Hir playable + 3 Post-Act I)
// Guarantees every Act I relic has a concrete, verifiable source in game data.
// ============================================================================

export const RELIC_ACQUISITION_SOURCES: Record<RelicId, RelicAcquisitionSource> = {
  // ---- Acte I : Crozon & Pen-Hir (6/6 Playable & Verifiable) ----
  torc_tumulus: {
    relicId: 'torc_tumulus',
    equipmentId: getRelicAccessoryId('torc_tumulus'),
    name: RELICS_CATALOG.torc_tumulus.name,
    act: 1,
    obtainableInSlice: true,
    zoneId: 'crozon_rade',
    regionId: 'barrow',
    primarySource: {
      kind: 'encounter',
      label: 'Purifier la Pierre de la Lande / Tumulus (Promontoire du Menhir)',
      targetId: 'ws_crozon_moor',
    },
    secondarySource: {
      kind: 'merchant_backup',
      label: 'Contrebande rare de Soazig (Jetée de Ker-Ys) ou Cairn Fendu du Cap',
      targetId: 'cairn_menhir',
      npcId: 'soazig',
      priceEcus: 280,
    },
  },
  eclat_menhir: {
    relicId: 'eclat_menhir',
    equipmentId: getRelicAccessoryId('eclat_menhir'),
    name: RELICS_CATALOG.eclat_menhir.name,
    act: 1,
    obtainableInSlice: true,
    zoneId: 'crozon_rade',
    regionId: 'barrow',
    primarySource: {
      kind: 'boss',
      label: "Vaincre le Sonneur Englouti d'Ys au Grand Menhir",
      targetId: 'boss_sonneur',
    },
  },
  goutte_annwn: {
    relicId: 'goutte_annwn',
    equipmentId: getRelicAccessoryId('goutte_annwn'),
    name: RELICS_CATALOG.goutte_annwn.name,
    act: 1,
    obtainableInSlice: true,
    zoneId: 'crozon_rade',
    regionId: 'barrow',
    primarySource: {
      kind: 'encounter',
      label: 'Refermer la Faille Spectrale / Escarmouche du Dolmen',
      targetId: 'skirmish_dolmen',
    },
    secondarySource: {
      kind: 'secret',
      label: 'Accorder la Triade du Promontoire (pierres résonantes)',
      targetId: 'secret_stones_crozon',
    },
  },
  medaillon_sainte_marine: {
    relicId: 'medaillon_sainte_marine',
    equipmentId: getRelicAccessoryId('medaillon_sainte_marine'),
    name: RELICS_CATALOG.medaillon_sainte_marine.name,
    act: 1,
    obtainableInSlice: true,
    zoneId: 'crozon_rade',
    regionId: 'cove',
    primarySource: {
      kind: 'secret',
      label: "Découvrir la Cache Spectrale / Autel de l'Îlot de la Chapelle",
      targetId: 'spectral_cache_chapel',
    },
    secondarySource: {
      kind: 'npc_roast_or_merchant',
      label: 'Quête de Katell & veille de la Chapelle',
      targetId: 'npc_katell',
      npcId: 'katell',
    },
  },
  compas_amers: {
    relicId: 'compas_amers',
    equipmentId: getRelicAccessoryId('compas_amers'),
    name: RELICS_CATALOG.compas_amers.name,
    act: 1,
    obtainableInSlice: true,
    zoneId: 'crozon_rade',
    regionId: 'cove',
    primarySource: {
      kind: 'npc_roast_or_merchant',
      label: 'Remporter la joute contre Yann le Veilleur ou acheter son Compas des Amers',
      targetId: 'chapel_yann',
      npcId: 'yann',
      priceEcus: 240,
    },
  },
  ecaille_pen_hir: {
    relicId: 'ecaille_pen_hir',
    equipmentId: getRelicAccessoryId('ecaille_pen_hir'),
    name: RELICS_CATALOG.ecaille_pen_hir.name,
    act: 1,
    obtainableInSlice: true,
    zoneId: 'pen_hir',
    regionId: 'pen_hir',
    primarySource: {
      kind: 'boss',
      label: 'Briser les Gardiens de la Pointe de Pen-Hir (1er Sceau)',
      targetId: 'pen_hir_seal',
      bountyId: 'bounty_pen_hir',
    },
  },

  // ---- Post-Acte I : Yeun Elez, Roc'h Ruz & Brasparts (Phase 5 Lot 5C) ----
  tourbe_yeun: {
    relicId: 'tourbe_yeun',
    equipmentId: getRelicAccessoryId('tourbe_yeun'),
    name: RELICS_CATALOG.tourbe_yeun.name,
    act: 4,
    obtainableInSlice: false,
    zoneId: 'yeun_elez',
    regionId: 'yeun_elez',
    primarySource: {
      kind: 'bounty_seal',
      label: 'Purifier le Gouffre du Youdig (2e Sceau · Post-Acte I)',
      targetId: 'yeun_elez_seal',
      bountyId: 'bounty_yeun_elez',
    },
  },
  quartz_roch_ruz: {
    relicId: 'quartz_roch_ruz',
    equipmentId: getRelicAccessoryId('quartz_roch_ruz'),
    name: RELICS_CATALOG.quartz_roch_ruz.name,
    act: 4,
    obtainableInSlice: false,
    zoneId: 'roch_ruz',
    regionId: 'roch_ruz',
    primarySource: {
      kind: 'bounty_seal',
      label: "Vaincre la Vigie de Roc'h Ruz (3e Sceau · Post-Acte I)",
      targetId: 'roch_ruz_seal',
      bountyId: 'bounty_roch_ruz',
    },
  },
  echo_saint_michel: {
    relicId: 'echo_saint_michel',
    equipmentId: getRelicAccessoryId('echo_saint_michel'),
    name: RELICS_CATALOG.echo_saint_michel.name,
    act: 4,
    obtainableInSlice: false,
    zoneId: 'brasparts',
    regionId: 'brasparts',
    primarySource: {
      kind: 'sanctuary_ritual',
      label: "Sonner la Cloche d'Airain de Brasparts après les 3 Sceaux (Post-Acte I)",
      targetId: 'brasparts_chapel',
      npcId: 'ronan',
      bountyId: 'quest_brasparts',
    },
  },
};

export const CROZON_PEN_HIR_RELIC_IDS: ReadonlyArray<RelicId> = [
  'torc_tumulus',
  'eclat_menhir',
  'goutte_annwn',
  'medaillon_sainte_marine',
  'compas_amers',
  'ecaille_pen_hir',
];

export const POST_ACT_ONE_RELIC_IDS: ReadonlyArray<RelicId> = [
  'tourbe_yeun',
  'quartz_roch_ruz',
  'echo_saint_michel',
];

// ============================================================================
// 8. PURE LOOKUP, EQUIP, BONUS COMPUTATION & PRICING HELPERS
// ============================================================================

export function getEquipmentById(
  id: string | null | undefined
): EquipmentItemDef | undefined {
  if (!id) return undefined;
  return EQUIPMENT_CATALOG[id];
}

export function getEquipmentByCategory(
  category: EquipmentCategory
): EquipmentItemDef[] {
  return EQUIPMENT_LIST.filter((item) => item.category === category);
}

export function getWeaponsForClass(classId: ClassId): EquipmentItemDef[] {
  return WEAPON_ITEMS.filter(
    (item) => !item.classRestriction || item.classRestriction === classId
  );
}

export function getRelicAccessoryByRelicId(
  relicId: RelicId
): EquipmentItemDef | undefined {
  return EQUIPMENT_CATALOG[getRelicAccessoryId(relicId)];
}

export function getDomainRuneById(
  id: CombatDomainId | string | null | undefined
): DomainRuneDef | undefined {
  if (!id) return undefined;
  return (DOMAIN_RUNES as Record<string, DomainRuneDef | undefined>)[id];
}

export function getStarterEquipmentIdsForClass(classId: ClassId): string[] {
  const starterWeapon =
    STARTER_WEAPON_BY_CLASS[classId] ?? STARTER_WEAPON_BY_CLASS['garde-menhir'];
  return [starterWeapon, STARTER_ARMOR_ID];
}

export function createStarterEquippedGear(classId: ClassId): EquippedGearState {
  const starterWeapon =
    STARTER_WEAPON_BY_CLASS[classId] ?? STARTER_WEAPON_BY_CLASS['garde-menhir'];
  return {
    weapon: starterWeapon,
    armor: STARTER_ARMOR_ID,
    accessory1: null,
    accessory2: null,
  };
}

export function canEquipItemInSlot(
  item: EquipmentItemDef,
  slot: EquipmentSlot,
  classId: ClassId,
  heroLevel = 1,
  currentEquipped?: EquippedGearState
): { ok: boolean; reason?: string } {
  if (!item.allowedSlots.includes(slot)) {
    return { ok: false, reason: 'Emplacement incompatible pour cet objet.' };
  }
  if (item.classRestriction && item.classRestriction !== classId) {
    return { ok: false, reason: 'Réservé à une autre classe.' };
  }
  if (heroLevel < item.minLevel) {
    return { ok: false, reason: `Requiert le niveau ${item.minLevel}.` };
  }
  if (
    currentEquipped &&
    (slot === 'accessory1' || slot === 'accessory2')
  ) {
    const otherSlot: EquipmentSlot =
      slot === 'accessory1' ? 'accessory2' : 'accessory1';
    if (currentEquipped[otherSlot] === item.id) {
      return { ok: false, reason: 'Cet accessoire est déjà équipé dans l’autre emplacement.' };
    }
  }
  return { ok: true };
}

export function resolveWeaponRune(
  weaponId: string | null,
  weaponRune?: CombatDomainId | null | Partial<Record<string, CombatDomainId | null>>
): CombatDomainId | null {
  if (!weaponId || !weaponRune) return null;
  if (typeof weaponRune === 'string') {
    return weaponRune in DOMAIN_RUNES ? weaponRune : null;
  }
  const entry = weaponRune[weaponId];
  return entry && entry in DOMAIN_RUNES ? entry : null;
}

export function getEffectiveRelicIds(
  equipped: EquippedGearState,
  ownedRelics?: ReadonlyArray<RelicId>
): RelicId[] {
  const out = new Set<RelicId>();
  if (ownedRelics) {
    for (const r of ownedRelics) {
      if (r in RELICS_CATALOG) out.add(r);
    }
  }
  for (const slot of EQUIPMENT_SLOTS) {
    const item = getEquipmentById(equipped[slot]);
    if (item?.relicId) {
      out.add(item.relicId);
    }
  }
  return Array.from(out);
}

function addAttributeBonuses(
  target: Partial<HeroAttributes>,
  source?: Partial<HeroAttributes>
): void {
  if (!source) return;
  const keys: ReadonlyArray<keyof HeroAttributes> = [
    'vigueur',
    'trempe',
    'vivacite',
    'arcane',
    'verve',
  ];
  for (const k of keys) {
    const v = source[k];
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
      target[k] = (target[k] ?? 0) + v;
    }
  }
}

function addDomainDeltas(
  target: Partial<Record<CombatDomainId, number>>,
  source?: Partial<Record<CombatDomainId, number>>
): void {
  if (!source) return;
  for (const d of COMBAT_DOMAIN_IDS) {
    const v = source[d];
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
      target[d] = (target[d] ?? 0) + v;
    }
  }
}

/**
 * Pure aggregation of all equipped gear (weapon, armor, 2 accessories/relics),
 * forge levels (+0..+5), engraved weapon domain rune, and owned relics.
 *
 * Returns a `ComputedEquipmentBonuses` object directly compatible with
 * `EquipmentCombatBonuses` in `src/config/combatSnapshot.ts`.
 */
export function computeEquipmentBonuses(
  equipped: EquippedGearState,
  forgeLevels: Partial<Record<string, GearEnhanceLevel | number>> = {},
  weaponRune: CombatDomainId | null | Partial<Record<string, CombatDomainId | null>> = null,
  ownedRelics: ReadonlyArray<RelicId> = []
): ComputedEquipmentBonuses {
  let atkBonus = 0;
  let atkMultiplierBonus = 0;
  let breakBonus = 0;
  let defenseBonus = 0;
  let maxHpBonus = 0;
  let critDamageBonus = 0;
  let parryBonusSec = 0;
  let dodgeBonusSec = 0;
  let veilResistPct = 0;
  let seaSpeedBonusPct = 0;
  let ecusGainBonusPct = 0;

  const domainDeltas: Partial<Record<CombatDomainId, number>> = {};
  const attributeBonuses: Partial<HeroAttributes> = {};
  const passiveSet = new Set<string>();
  const countedAccessoryIds = new Set<string>();

  let equippedWeaponForgeLevel: GearEnhanceLevel = 0;
  let equippedArmorForgeLevel: GearEnhanceLevel = 0;

  const applyItem = (item: EquipmentItemDef) => {
    atkBonus += item.atkBonus ?? 0;
    atkMultiplierBonus += item.atkMultiplierBonus ?? 0;
    breakBonus += item.breakBonus ?? 0;
    defenseBonus += item.defenseBonus ?? 0;
    maxHpBonus += item.maxHpBonus ?? 0;
    critDamageBonus += item.critDamageBonus ?? 0;
    parryBonusSec += item.parryBonusSec ?? 0;
    dodgeBonusSec += item.dodgeBonusSec ?? 0;
    veilResistPct += item.veilResistPct ?? 0;
    seaSpeedBonusPct += item.seaSpeedBonusPct ?? 0;
    ecusGainBonusPct += item.ecusGainBonusPct ?? 0;
    addDomainDeltas(domainDeltas, item.domainAffinityDeltas);
    addAttributeBonuses(attributeBonuses, item.attributeBonuses);
    if (item.passiveIds) {
      for (const pid of item.passiveIds) passiveSet.add(pid);
    }
  };

  // 1. Weapon + Weapon Forge (+0..+5) + Engraved Domain Rune
  const weaponItem = getEquipmentById(equipped.weapon);
  let activeWeaponRune: CombatDomainId | null = null;
  if (weaponItem && weaponItem.category === 'weapon') {
    applyItem(weaponItem);
    if (weaponItem.forgeable) {
      equippedWeaponForgeLevel = sanitizeGearEnhanceLevel(forgeLevels[weaponItem.id] ?? 0);
      const wForge = GEAR_WEAPON_FORGE_TIERS[equippedWeaponForgeLevel];
      atkBonus += wForge.atkBonus;
      breakBonus += wForge.breakBonus;
      atkMultiplierBonus += wForge.atkMultiplierBonus;
      critDamageBonus += wForge.critDamageBonus;
    }
    if (weaponItem.runeSlot) {
      activeWeaponRune = resolveWeaponRune(weaponItem.id, weaponRune);
      if (activeWeaponRune) {
        const runeDef = DOMAIN_RUNES[activeWeaponRune];
        atkBonus += runeDef.atkBonus;
        breakBonus += runeDef.breakBonus;
        atkMultiplierBonus += runeDef.atkMultiplierBonus;
        critDamageBonus += runeDef.critDamageBonus;
        maxHpBonus += runeDef.maxHpBonus;
        veilResistPct += runeDef.veilResistPct;
        addDomainDeltas(domainDeltas, { [runeDef.id]: runeDef.domainAffinityDelta });
        addAttributeBonuses(attributeBonuses, runeDef.attributeBonuses);
        passiveSet.add(runeDef.passiveId);
      }
    }
  }

  // 2. Armor + Armor Forge (+0..+5)
  const armorItem = getEquipmentById(equipped.armor);
  if (armorItem && armorItem.category === 'armor') {
    applyItem(armorItem);
    if (armorItem.forgeable) {
      equippedArmorForgeLevel = sanitizeGearEnhanceLevel(forgeLevels[armorItem.id] ?? 0);
      const aForge = GEAR_ARMOR_FORGE_TIERS[equippedArmorForgeLevel];
      defenseBonus += aForge.defenseBonus;
      maxHpBonus += aForge.maxHpBonus;
      veilResistPct += aForge.veilResistPct;
    }
  }

  // 3. Accessories & Equipped Relics (preventing duplicate identical accessory IDs)
  for (const accSlot of ['accessory1', 'accessory2'] as const) {
    const accItem = getEquipmentById(equipped[accSlot]);
    if (!accItem || accItem.category !== 'accessory') continue;
    if (countedAccessoryIds.has(accItem.id)) continue;
    countedAccessoryIds.add(accItem.id);
    applyItem(accItem);
  }

  // 4. Effective Relic IDs (compatible with legacy `relics: RelicId[]` + equipped relic slots)
  const activeRelicIds = getEffectiveRelicIds(equipped, ownedRelics);
  for (const rid of activeRelicIds) {
    passiveSet.add(`relic_${rid}`);
  }

  // Convert additive domain deltas into `combatSnapshot.ts` multipliers (1.0 + delta)
  const domainAffinities: Partial<Record<CombatDomainId, number>> = {};
  for (const d of COMBAT_DOMAIN_IDS) {
    const delta = domainDeltas[d];
    if (delta !== undefined && delta !== 0) {
      domainAffinities[d] = Number((1 + delta).toFixed(3));
    }
  }

  const roundedAtkMult = Number(atkMultiplierBonus.toFixed(4));
  const roundedCrit = Number(critDamageBonus.toFixed(4));
  const roundedParry = Number(parryBonusSec.toFixed(4));
  const roundedDodge = Number(dodgeBonusSec.toFixed(4));
  const clampedVeilResist = Math.max(0, Math.min(75, Math.round(veilResistPct)));

  const combatBonuses: EquipmentCombatBonuses = {
    atkBonus,
    atkMultiplierBonus: roundedAtkMult,
    breakBonus,
    defenseBonus,
    maxHpBonus,
    critDamageBonus: roundedCrit,
    ...(Object.keys(domainAffinities).length > 0 ? { domainAffinities } : {}),
  };

  return {
    ...combatBonuses,
    combatBonuses,
    attributeBonuses,
    passiveIds: Array.from(passiveSet),
    parryBonusSec: roundedParry,
    dodgeBonusSec: roundedDodge,
    veilResistPct: clampedVeilResist,
    seaSpeedBonusPct: Math.max(0, Math.round(seaSpeedBonusPct)),
    ecusGainBonusPct: Math.max(0, Math.round(ecusGainBonusPct)),
    activeRelicIds,
    activeWeaponRune,
    equippedWeaponForgeLevel,
    equippedArmorForgeLevel,
    legacyWeaponUpgradeTier: mapGearForgeToLegacyWeaponTier(equippedWeaponForgeLevel),
  };
}

export function getMerchantCatalog(merchantId: MerchantId): MerchantCatalogDef {
  return MERCHANT_CATALOGS[merchantId];
}

export function computeMerchantBuyPriceEcus(
  basePriceEcus: number,
  priceMod = 1.0,
  verve = 0
): number {
  if (!Number.isFinite(basePriceEcus) || basePriceEcus <= 0) return 0;
  const safeMod = Number.isFinite(priceMod) ? Math.max(0.5, Math.min(1.5, priceMod)) : 1.0;
  const verveDiscount =
    Number.isFinite(verve) && verve > 0 ? Math.min(0.2, Math.floor(verve) * 0.01) : 0;
  const factor = Math.max(0.5, safeMod * (1 - verveDiscount));
  return Math.max(1, Math.round(basePriceEcus * factor));
}

export interface SellPriceOptions {
  forgeLevel?: GearEnhanceLevel | number;
  merchantId?: MerchantId;
  priceMod?: number;
  verve?: number;
}

/**
 * Computes the Écus resale value of an equipment piece.
 * - Unsellable items (relics, starter gear) always return `0`.
 * - Forge upgrades recover partial crafting value.
 * - Strictly capped below the lowest possible buy price to prevent arbitrage loops.
 */
export function computeSellPriceEcus(
  itemOrId: EquipmentItemDef | string,
  options: SellPriceOptions = {}
): number {
  const item = typeof itemOrId === 'string' ? getEquipmentById(itemOrId) : itemOrId;
  if (!item || !item.sellable || item.buyPriceEcus <= 0) return 0;

  const merchantMult = options.merchantId
    ? MERCHANT_CATALOGS[options.merchantId].sellMultiplier
    : 0.5;
  const safeMod =
    typeof options.priceMod === 'number' && Number.isFinite(options.priceMod)
      ? Math.max(0.5, Math.min(1.5, options.priceMod))
      : 1.0;
  // Friendly merchant (priceMod < 1) offers slightly better buyback; hostile offers slightly less.
  const moodBonus = 1 + (1 - safeMod) * 0.2;
  const verveBonus =
    typeof options.verve === 'number' && Number.isFinite(options.verve) && options.verve > 0
      ? Math.min(0.15, Math.floor(options.verve) * 0.01)
      : 0;

  const forgeLevel = item.forgeable ? sanitizeGearEnhanceLevel(options.forgeLevel ?? 0) : 0;
  const forgeRecovery = forgeLevel * 18;

  const rawSell = Math.round(
    item.buyPriceEcus * merchantMult * moodBonus * (1 + verveBonus) + forgeRecovery
  );

  // Strict anti-arbitrage ceiling on base un-forged resale: never exceeds 48% of base buyPrice
  // (since buyPrice can drop down to 50% with max discount + Verve).
  const maxBaseSell = Math.max(1, Math.floor(item.buyPriceEcus * 0.48));
  const clampedBase = Math.min(maxBaseSell, Math.max(1, rawSell - forgeRecovery));
  return clampedBase + forgeRecovery;
}

export function getCrozonPenHirRelicSources(): RelicAcquisitionSource[] {
  return CROZON_PEN_HIR_RELIC_IDS.map((id) => RELIC_ACQUISITION_SOURCES[id]);
}

export function getPostActOneRelicSources(): RelicAcquisitionSource[] {
  return POST_ACT_ONE_RELIC_IDS.map((id) => RELIC_ACQUISITION_SOURCES[id]);
}

export function sanitizeEquippedGearState(
  raw: unknown,
  classId: ClassId,
  ownedEquipmentIds?: ReadonlyArray<string>
): EquippedGearState {
  const fallback = createStarterEquippedGear(classId);
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;
  const ownedSet = ownedEquipmentIds ? new Set(ownedEquipmentIds) : null;

  const resolveSlot = (slot: EquipmentSlot, defaultVal: string | null): string | null => {
    const val = obj[slot];
    if (val === null) return null;
    if (typeof val !== 'string') return defaultVal;
    const item = getEquipmentById(val);
    if (!item || !item.allowedSlots.includes(slot)) return defaultVal;
    if (item.classRestriction && item.classRestriction !== classId) return defaultVal;
    if (ownedSet && !ownedSet.has(item.id)) return defaultVal;
    return item.id;
  };

  const weapon = resolveSlot('weapon', fallback.weapon);
  const armor = resolveSlot('armor', fallback.armor);
  const accessory1 = resolveSlot('accessory1', null);
  let accessory2 = resolveSlot('accessory2', null);
  if (accessory1 && accessory2 === accessory1) {
    accessory2 = null;
  }

  return { weapon, armor, accessory1, accessory2 };
}
