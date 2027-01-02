import { CHARACTER_CLASSES, type ClassId } from './classes';
import type {
  CombatDomainId,
  EquipmentCombatBonuses,
  HeroAttributes,
} from './combatSnapshot';
import {
  BASE_CLASS_ATTRIBUTES,
  HERO_ATTRIBUTE_IDS,
  MAX_LEVEL,
  MAX_RANK,
  NG_PLUS_MAX_LEVEL,
  computeLevelFromXp,
  getAvailableStatPoints,
  isClassMasteryUnlocked,
  levelToLegacyRank,
  sanitizeAllocatedAttributes,
} from './progression';
import type { RelicId } from './relics';
import {
  type TalentAggregateEffects,
  computeTalentAggregateEffects,
  getAvailableTalentPoints,
} from './talentTrees';

// ============================================================================
// PHASE 2.1 PURE HERO DERIVED STATS & COMBAT SNAPSHOT ADAPTER
// Zero Zustand, Three.js, or equipment/cooking concrete module imports.
// Uses structural input contracts for native plug-in with equipment.ts & cooking.ts.
// ============================================================================

export const COMBAT_DOMAIN_IDS: readonly CombatDomainId[] = [
  'granit',
  'ecume',
  'tempete',
  'foyer',
  'voile',
] as const;

/**
 * Transparent scaling constants linking Level & the 5 Attributes to derived stats.
 * Exported so CharacterSheetModal.tsx & tests can display and verify exact formulas.
 */
export const HERO_STAT_SCALING = {
  hpPerLevel: 6,
  atkPerLevel: 1.2,
  hpPerVigueur: 7,
  defPerVigueur: 0.25,
  afflictionResistPctPerVigueur: 1.2,
  atkPerTrempe: 1.5,
  breakPerTrempe: 1.25,
  defPerTrempe: 0.5,
  parrySecPerTrempe: 0.003,
  parrySecAttrCap: 0.1,
  parrySecTotalCap: 0.25,
  granitAffinityPerTrempe: 0.012,
  critDmgPerVivacite: 0.015,
  dodgeSecPerVivacite: 0.004,
  dodgeSecAttrCap: 0.12,
  dodgeSecTotalCap: 0.28,
  seaSpeedPctPerVivacite: 0.5,
  seaSpeedPctCap: 45,
  tempeteAffinityPerVivacite: 0.006,
  atkPerArcane: 1.1,
  ecumeAffinityPerArcane: 0.012,
  tempeteAffinityPerArcane: 0.01,
  foyerAffinityPerArcane: 0.012,
  voileAffinityPerArcane: 0.015,
  joustBonusPerVerve: 0.5,
  shopDiscountPctPerVerve: 0.5,
  shopDiscountPctCap: 35,
  afflictionResistPctCap: 50,
} as const;

/**
 * Structural input contract for equipped gear, runes, and relic gear effects.
 * Extends `EquipmentCombatBonuses` so `computeEquipmentBonuses()` from equipment.ts
 * plugs in directly without coupling.
 */
export interface EquipmentBonusesInput extends EquipmentCombatBonuses {
  attributeBonuses?: Partial<HeroAttributes>;
  passiveIds?: ReadonlyArray<string>;
  parryBonusSec?: number;
  dodgeBonusSec?: number;
  veilResistPct?: number;
  seaSpeedBonusPct?: number;
  holdSlotBonus?: number;
  shopDiscountPct?: number;
  joustVerveBonus?: number;
  ecusGainBonusPct?: number;
  xpGainBonusPct?: number;
}

/**
 * Structural input contract for an active Breton inn meal buff (`ActiveMealBuff` in cooking.ts).
 */
export interface CookingBuffInput {
  mealId?: string;
  name?: string;
  /** If defined and <= 0, the meal buff is treated as expired and ignored. */
  remainingCombats?: number;
  durationHours?: number;
  /** If defined and <= 0, the meal buff is treated as expired and ignored. */
  remainingHours?: number;
  /** Max HP percentage bonus (accepts both whole percent e.g. 15 and ratio e.g. 0.15). */
  maxHpPct?: number;
  /** Attack percentage bonus (accepts both whole percent e.g. 10 and ratio e.g. 0.10). */
  atkPct?: number;
  defenseBonus?: number;
  attributeBonuses?: Partial<HeroAttributes>;
  veilResistPct?: number;
  afflictionResist?: ReadonlyArray<string> | boolean | number;
  breakBonus?: number;
  critDamageBonus?: number;
  ecusGainBonusPct?: number;
  xpGainBonusPct?: number;
  passiveIds?: ReadonlyArray<string>;
}

export interface HeroDerivedStatsInput {
  classId: ClassId;
  /** Explicit RPG level (1..30, or up to 35 in NG+). If omitted, computed from `xp`. */
  level?: number;
  /** Cumulative hero XP used to compute `level` when `level` is omitted. */
  xp?: number;
  /** Maximum level cap (default 30; pass 35 for NG+ Annwn+). */
  maxLevelCap?: number;
  /** Optional explicit legacy rank override (1..6). Defaults to `levelToLegacyRank(level)`. */
  rank?: number;
  /** Optional explicit mastery override. Defaults to `isClassMasteryUnlocked(rank)`. */
  masteryUnlocked?: boolean;
  allocatedAttributes?: Partial<HeroAttributes> | null;
  unlockedTalentIds?: ReadonlyArray<string> | null;
  relics?: ReadonlyArray<RelicId> | null;
  equipmentBonuses?: EquipmentBonusesInput | null;
  cookingBuff?: CookingBuffInput | null;
}

export interface HeroDerivedStats {
  classId: ClassId;
  level: number;
  rank: number;
  masteryUnlocked: boolean;
  baseAttributes: HeroAttributes;
  allocatedAttributes: HeroAttributes;
  effectiveAttributes: HeroAttributes;
  maxHp: number;
  /**
   * Aggregated combat bonuses (attribute scaling + talents + equipment + meal)
   * ready for inspection or CombatSnapshot injection.
   */
  equipmentBonuses: EquipmentCombatBonuses;
  /** Multipliers centered at 1.0 (e.g. 1.18 = +18% affinity in that domain). */
  domainAffinities: Record<CombatDomainId, number>;
  passiveIds: string[];
  critDamageBonus: number;
  parryBonusSec: number;
  dodgeBonusSec: number;
  shopDiscountPct: number;
  joustVerveBonus: number;
  seaSpeedBonusPct: number;
  holdSlotBonus: number;
  ecusGainBonusPct: number;
  xpGainBonusPct: number;
  afflictionResistPct: number;
  veilResistPct: number;
  unlockedActiveSkills: string[];
  postureUpgradeIds: string[];
  availableStatPoints: number;
  availableTalentPoints: number;
  talentSummary: TalentAggregateEffects;
}

/**
 * Exact subset of fields accepted directly by `buildHeroCombatSnapshot()` in `combatSnapshot.ts`.
 */
export interface HeroCombatSnapshotInputs {
  level: number;
  rank: number;
  maxHp: number;
  masteryUnlocked: boolean;
  attributes: HeroAttributes;
  /**
   * Note: `maxHpBonus` is set to `0` here because `maxHp` already incorporates all flat
   * equipment HP bonuses — preventing double-counting inside `buildHeroCombatSnapshot()`.
   */
  equipmentBonuses: EquipmentCombatBonuses;
  domainAffinities: Partial<Record<CombatDomainId, number>>;
  passiveIds: string[];
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function finiteOrZero(value: number | undefined | null): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * Accepts either a fractional ratio (e.g. `0.15` => 0.15) or whole percentage points
 * (e.g. `15` => 0.15) so meals/buffs using either convention integrate cleanly.
 */
function normalizePctToRatio(value: number | undefined | null): number {
  const safe = finiteOrZero(value);
  if (safe === 0) return 0;
  return Math.abs(safe) < 1 ? safe : safe / 100;
}

/**
 * Accepts either additive domain deltas (e.g. `0.15` => +0.15) or multipliers
 * centered at 1.0 (e.g. `1.15` => +0.15, `1.0` => 0).
 */
function normalizeDomainAffinityDelta(value: number | undefined | null): number {
  const safe = finiteOrZero(value);
  if (safe === 0) return 0;
  return safe >= 0.75 ? safe - 1 : safe;
}

function isCookingBuffActive(buff: CookingBuffInput | null | undefined): buff is CookingBuffInput {
  if (!buff) return false;
  if (
    typeof buff.remainingCombats === 'number' &&
    Number.isFinite(buff.remainingCombats) &&
    buff.remainingCombats <= 0
  ) {
    return false;
  }
  if (
    typeof buff.remainingHours === 'number' &&
    Number.isFinite(buff.remainingHours) &&
    buff.remainingHours <= 0
  ) {
    return false;
  }
  return true;
}

/**
 * Computes all pure derived hero RPG stats from class, level/XP, 5 attributes,
 * unlocked talents, relics, equipped gear, and active Breton meal buff.
 */
export function computeHeroDerivedStats(
  input: HeroDerivedStatsInput
): HeroDerivedStats {
  const cls = CHARACTER_CLASSES[input.classId] ?? CHARACTER_CLASSES['garde-menhir'];
  const classId = cls.id;
  const maxLevelCap =
    typeof input.maxLevelCap === 'number' && Number.isFinite(input.maxLevelCap)
      ? Math.min(NG_PLUS_MAX_LEVEL, Math.max(1, Math.floor(input.maxLevelCap)))
      : MAX_LEVEL;

  const level =
    typeof input.level === 'number' && Number.isFinite(input.level) && input.level >= 1
      ? Math.min(maxLevelCap, Math.floor(input.level))
      : computeLevelFromXp(input.xp ?? 0, maxLevelCap);

  const rank =
    typeof input.rank === 'number' && Number.isFinite(input.rank) && input.rank >= 1
      ? Math.min(MAX_RANK, Math.max(1, Math.floor(input.rank)))
      : levelToLegacyRank(level);

  const masteryUnlocked =
    typeof input.masteryUnlocked === 'boolean'
      ? input.masteryUnlocked
      : isClassMasteryUnlocked(rank);

  const baseAttributes: HeroAttributes = { ...BASE_CLASS_ATTRIBUTES[classId] };
  const allocatedAttributes = sanitizeAllocatedAttributes(input.allocatedAttributes);
  const unlockedTalentIds = input.unlockedTalentIds ?? [];
  const talentSummary = computeTalentAggregateEffects(unlockedTalentIds, classId);
  const equip = input.equipmentBonuses ?? {};
  const meal = isCookingBuffActive(input.cookingBuff) ? input.cookingBuff : null;
  const relics = input.relics ?? [];

  // 1. Effective 5 Attributes = class base + player allocations + talents + gear + meal
  const effectiveAttributes: HeroAttributes = {
    vigueur: 0,
    trempe: 0,
    vivacite: 0,
    arcane: 0,
    verve: 0,
  };
  for (const attrId of HERO_ATTRIBUTE_IDS) {
    const total =
      baseAttributes[attrId] +
      allocatedAttributes[attrId] +
      talentSummary.attributes[attrId] +
      finiteOrZero(equip.attributeBonuses?.[attrId]) +
      finiteOrZero(meal?.attributeBonuses?.[attrId]);
    effectiveAttributes[attrId] = Math.max(1, Math.round(total));
  }

  // Excess attribute points over level-1 class baseline drive additive combat scaling
  // so a fresh level-1 hero without gear/allocations matches base class tuning exactly.
  const vigueurDelta = effectiveAttributes.vigueur - baseAttributes.vigueur;
  const trempeDelta = effectiveAttributes.trempe - baseAttributes.trempe;
  const vivaciteDelta = effectiveAttributes.vivacite - baseAttributes.vivacite;
  const arcaneDelta = effectiveAttributes.arcane - baseAttributes.arcane;

  // 2. Max HP
  const levelHpBonus = (level - 1) * HERO_STAT_SCALING.hpPerLevel;
  const vigueurHpBonus = vigueurDelta * HERO_STAT_SCALING.hpPerVigueur;
  const equipFlatHpBonus = finiteOrZero(equip.maxHpBonus);
  const rawMaxHp =
    cls.stats.maxHp +
    levelHpBonus +
    vigueurHpBonus +
    talentSummary.maxHpBonus +
    equipFlatHpBonus;

  const mealMaxHpRatio = normalizePctToRatio(meal?.maxHpPct);
  const pctHpMult = Math.max(0.25, 1 + talentSummary.maxHpPct + mealMaxHpRatio);
  const relicEchoMult = relics.includes('echo_saint_michel') ? 1.15 : 1.0;
  const maxHp = Math.max(1, Math.round(rawMaxHp * pctHpMult * relicEchoMult));

  // 3. Offensive, Break, Defense & Crit Combat Bonuses
  const levelAtkBonus = Math.floor((level - 1) * HERO_STAT_SCALING.atkPerLevel);
  const attrAtkBonus =
    trempeDelta * HERO_STAT_SCALING.atkPerTrempe +
    arcaneDelta * HERO_STAT_SCALING.atkPerArcane;
  const atkBonus = Math.max(
    0,
    Math.round(
      levelAtkBonus +
        attrAtkBonus +
        talentSummary.atkBonus +
        finiteOrZero(equip.atkBonus)
    )
  );

  const mealAtkRatio = normalizePctToRatio(meal?.atkPct);
  const atkMultiplierBonus = round4(
    Math.max(
      0,
      talentSummary.atkMultiplierBonus +
        finiteOrZero(equip.atkMultiplierBonus) +
        mealAtkRatio
    )
  );

  const breakBonus = Math.max(
    0,
    Math.round(
      trempeDelta * HERO_STAT_SCALING.breakPerTrempe +
        talentSummary.breakBonus +
        finiteOrZero(equip.breakBonus) +
        finiteOrZero(meal?.breakBonus)
    )
  );

  const attrDefenseBonus =
    Math.floor(Math.max(0, trempeDelta) * HERO_STAT_SCALING.defPerTrempe) +
    Math.floor(Math.max(0, vigueurDelta) * HERO_STAT_SCALING.defPerVigueur);
  const defenseBonus = Math.max(
    0,
    Math.round(
      attrDefenseBonus +
        talentSummary.defenseBonus +
        finiteOrZero(equip.defenseBonus) +
        finiteOrZero(meal?.defenseBonus)
    )
  );

  const critDamageBonus = round4(
    Math.max(
      0,
      Math.max(0, vivaciteDelta) * HERO_STAT_SCALING.critDmgPerVivacite +
        talentSummary.critDamageBonus +
        finiteOrZero(equip.critDamageBonus) +
        finiteOrZero(meal?.critDamageBonus)
    )
  );

  // 4. Defensive Timing Windows (Parry & Dodge)
  const attrParryBonus = Math.min(
    HERO_STAT_SCALING.parrySecAttrCap,
    Math.max(0, trempeDelta) * HERO_STAT_SCALING.parrySecPerTrempe
  );
  const parryBonusSec = round4(
    Math.min(
      HERO_STAT_SCALING.parrySecTotalCap,
      Math.max(
        0,
        attrParryBonus +
          talentSummary.parryBonusSec +
          finiteOrZero(equip.parryBonusSec)
      )
    )
  );

  const attrDodgeBonus = Math.min(
    HERO_STAT_SCALING.dodgeSecAttrCap,
    Math.max(0, vivaciteDelta) * HERO_STAT_SCALING.dodgeSecPerVivacite
  );
  const dodgeBonusSec = round4(
    Math.min(
      HERO_STAT_SCALING.dodgeSecTotalCap,
      Math.max(
        0,
        attrDodgeBonus +
          talentSummary.dodgeBonusSec +
          finiteOrZero(equip.dodgeBonusSec)
      )
    )
  );

  // 5. Five Breton Domain Affinities (multipliers centered at 1.0)
  const attrDomainDeltas: Record<CombatDomainId, number> = {
    granit: effectiveAttributes.trempe * HERO_STAT_SCALING.granitAffinityPerTrempe,
    ecume: effectiveAttributes.arcane * HERO_STAT_SCALING.ecumeAffinityPerArcane,
    tempete:
      effectiveAttributes.arcane * HERO_STAT_SCALING.tempeteAffinityPerArcane +
      effectiveAttributes.vivacite * HERO_STAT_SCALING.tempeteAffinityPerVivacite,
    foyer: effectiveAttributes.arcane * HERO_STAT_SCALING.foyerAffinityPerArcane,
    voile: effectiveAttributes.arcane * HERO_STAT_SCALING.voileAffinityPerArcane,
  };

  const domainAffinities: Record<CombatDomainId, number> = {
    granit: 1,
    ecume: 1,
    tempete: 1,
    foyer: 1,
    voile: 1,
  };
  for (const domainId of COMBAT_DOMAIN_IDS) {
    const talentDelta = finiteOrZero(talentSummary.domainAffinities[domainId]);
    const equipDelta = normalizeDomainAffinityDelta(
      equip.domainAffinities?.[domainId]
    );
    domainAffinities[domainId] = round4(
      Math.max(0.5, 1 + attrDomainDeltas[domainId] + talentDelta + equipDelta)
    );
  }

  // 6. Social, Naval, Economy & Resistance Bonuses
  const shopDiscountPct = Math.min(
    HERO_STAT_SCALING.shopDiscountPctCap,
    Math.max(
      0,
      Math.floor(effectiveAttributes.verve * HERO_STAT_SCALING.shopDiscountPctPerVerve) +
        talentSummary.shopDiscountPct +
        Math.round(finiteOrZero(equip.shopDiscountPct))
    )
  );

  const joustVerveBonus = Math.max(
    0,
    Math.floor(effectiveAttributes.verve * HERO_STAT_SCALING.joustBonusPerVerve) +
      talentSummary.joustVerveBonus +
      Math.round(finiteOrZero(equip.joustVerveBonus))
  );

  const seaSpeedBonusPct = Math.min(
    HERO_STAT_SCALING.seaSpeedPctCap,
    Math.max(
      0,
      Math.floor(
        effectiveAttributes.vivacite * HERO_STAT_SCALING.seaSpeedPctPerVivacite
      ) +
        talentSummary.seaSpeedBonusPct +
        Math.round(finiteOrZero(equip.seaSpeedBonusPct))
    )
  );

  const holdSlotBonus = Math.max(
    0,
    talentSummary.holdSlotBonus + Math.round(finiteOrZero(equip.holdSlotBonus))
  );

  const ecusGainBonusPct = Math.max(
    0,
    talentSummary.ecusGainBonusPct +
      Math.round(finiteOrZero(equip.ecusGainBonusPct)) +
      Math.round(finiteOrZero(meal?.ecusGainBonusPct))
  );

  const xpGainBonusPct = Math.max(
    0,
    talentSummary.xpGainBonusPct +
      Math.round(finiteOrZero(equip.xpGainBonusPct)) +
      Math.round(finiteOrZero(meal?.xpGainBonusPct))
  );

  const mealAfflictionResistBonus =
    typeof meal?.afflictionResist === 'number'
      ? meal.afflictionResist
      : meal?.afflictionResist === true
        ? 15
        : Array.isArray(meal?.afflictionResist) && meal.afflictionResist.length > 0
          ? 12
          : 0;
  const afflictionResistPct = Math.min(
    HERO_STAT_SCALING.afflictionResistPctCap,
    Math.max(
      0,
      Math.floor(
        effectiveAttributes.vigueur * HERO_STAT_SCALING.afflictionResistPctPerVigueur
      ) + Math.round(mealAfflictionResistBonus)
    )
  );

  const veilResistPct = Math.max(
    0,
    Math.round(finiteOrZero(equip.veilResistPct) + finiteOrZero(meal?.veilResistPct))
  );

  // 7. Passives & Unlockable Active Skills
  const passiveSet = new Set<string>(talentSummary.passiveIds);
  if (equip.passiveIds) {
    for (const pid of equip.passiveIds) {
      if (pid) passiveSet.add(pid);
    }
  }
  if (meal?.passiveIds) {
    for (const pid of meal.passiveIds) {
      if (pid) passiveSet.add(pid);
    }
  }

  const equipmentBonuses: EquipmentCombatBonuses = {
    atkBonus,
    atkMultiplierBonus,
    breakBonus,
    defenseBonus,
    maxHpBonus: Math.round(equipFlatHpBonus),
    critDamageBonus,
    domainAffinities: { ...domainAffinities },
  };

  return {
    classId,
    level,
    rank,
    masteryUnlocked,
    baseAttributes,
    allocatedAttributes,
    effectiveAttributes,
    maxHp,
    equipmentBonuses,
    domainAffinities,
    passiveIds: [...passiveSet],
    critDamageBonus,
    parryBonusSec,
    dodgeBonusSec,
    shopDiscountPct,
    joustVerveBonus,
    seaSpeedBonusPct,
    holdSlotBonus,
    ecusGainBonusPct,
    xpGainBonusPct,
    afflictionResistPct,
    veilResistPct,
    unlockedActiveSkills: [...talentSummary.unlockedActiveSkills],
    postureUpgradeIds: [...talentSummary.postureUpgradeIds],
    availableStatPoints: getAvailableStatPoints(level, allocatedAttributes),
    availableTalentPoints: getAvailableTalentPoints(
      level,
      unlockedTalentIds,
      classId
    ),
    talentSummary,
  };
}

/**
 * Produces the exact field bundle (`level`, `rank`, `maxHp`, `masteryUnlocked`,
 * `attributes`, `equipmentBonuses`, `domainAffinities`, `passiveIds`) directly
 * injectable into `buildHeroCombatSnapshot()` from `src/config/combatSnapshot.ts`.
 */
export function computeHeroCombatSnapshotInputs(
  input: HeroDerivedStatsInput
): HeroCombatSnapshotInputs {
  const derived = computeHeroDerivedStats(input);
  return {
    level: derived.level,
    rank: derived.rank,
    maxHp: derived.maxHp,
    masteryUnlocked: derived.masteryUnlocked,
    attributes: { ...derived.effectiveAttributes },
    // `maxHp` already incorporates flat equipment HP bonus; zero `maxHpBonus` here so
    // `buildHeroCombatSnapshot()` does not double-add equipment HP.
    equipmentBonuses: {
      ...derived.equipmentBonuses,
      maxHpBonus: 0,
      domainAffinities: { ...derived.domainAffinities },
    },
    domainAffinities: { ...derived.domainAffinities },
    passiveIds: [...derived.passiveIds],
  };
}
