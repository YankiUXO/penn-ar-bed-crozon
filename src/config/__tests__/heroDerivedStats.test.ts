import { describe, expect, it } from 'vitest';
import {
  computeBasicAttackRaw,
  computeIncomingEnemyDamage,
  computeScaledBreakToEnemy,
  computeScaledDamageToEnemy,
} from '../../engine/battle/battleMath';
import { CHARACTER_CLASSES, type ClassId } from '../classes';
import { buildHeroCombatSnapshot } from '../combatSnapshot';
import {
  HERO_STAT_SCALING,
  computeHeroCombatSnapshotInputs,
  computeHeroDerivedStats,
} from '../heroDerivedStats';
import {
  BASE_CLASS_ATTRIBUTES,
  CLASS_MASTERIES,
  CLASS_MASTERY_UNLOCK_RANK,
  HERO_ATTRIBUTE_IDS,
  HERO_ATTRIBUTE_META,
  LEVEL_XP_THRESHOLDS,
  MAX_LEVEL,
  MAX_RANK,
  NG_PLUS_MAX_LEVEL,
  RANK_XP_THRESHOLDS,
  STAT_POINTS_PER_LEVEL,
  TALENT_POINTS_PER_LEVEL,
  XP_REWARDS,
  computeLevelFromXp,
  computeRankFromXp,
  createEmptyAllocatedAttributes,
  getAvailableStatPoints,
  getLevelProgress,
  getRankAtkMultiplier,
  getRankHpMultiplier,
  getRankProgress,
  getRespecCostEcus,
  isClassMasteryUnlocked,
  levelToLegacyRank,
  sanitizeAllocatedAttributes,
} from '../progression';
import {
  ALL_TALENTS,
  TALENT_TREES_BY_CLASS,
  canUnlockTalent,
  computeTalentAggregateEffects,
  getAvailableTalentPoints,
  getTalentBranchesForClass,
  getTalentById,
  validateTalentTrees,
} from '../talentTrees';

const ALL_CLASSES: readonly ClassId[] = [
  'garde-menhir',
  'passeur-ecume',
  'barde-tisseur',
  'ombrier-yeun',
];

describe('Phase 2.1 Progression — XP Curve 1->30 (+ NG+ 35), Attributes & Legacy Compatibility', () => {
  it('defines a smooth, strictly convex 35-threshold XP curve covering 1..30 and NG+ 31..35', () => {
    expect(MAX_LEVEL).toBe(30);
    expect(NG_PLUS_MAX_LEVEL).toBe(35);
    expect(STAT_POINTS_PER_LEVEL).toBe(2);
    expect(TALENT_POINTS_PER_LEVEL).toBe(1);
    expect(LEVEL_XP_THRESHOLDS).toHaveLength(NG_PLUS_MAX_LEVEL);
    expect(LEVEL_XP_THRESHOLDS[0]).toBe(0);

    let prevDelta = 0;
    for (let i = 1; i < LEVEL_XP_THRESHOLDS.length; i++) {
      const delta = LEVEL_XP_THRESHOLDS[i] - LEVEL_XP_THRESHOLDS[i - 1];
      expect(delta).toBeGreaterThan(0);
      expect(delta).toBeGreaterThanOrEqual(prevDelta);
      prevDelta = delta;
    }
  });

  it('computes levels and progress accurately across normal cap (30) and NG+ cap (35)', () => {
    expect(computeLevelFromXp(-50)).toBe(1);
    expect(computeLevelFromXp(Number.NaN)).toBe(1);
    expect(computeLevelFromXp(0)).toBe(1);
    expect(computeLevelFromXp(LEVEL_XP_THRESHOLDS[1] - 1)).toBe(1);
    expect(computeLevelFromXp(LEVEL_XP_THRESHOLDS[1])).toBe(2);
    expect(computeLevelFromXp(LEVEL_XP_THRESHOLDS[9])).toBe(10);
    expect(computeLevelFromXp(LEVEL_XP_THRESHOLDS[19])).toBe(20);
    expect(computeLevelFromXp(LEVEL_XP_THRESHOLDS[29])).toBe(30);

    // Campaign cap stops at 30 by default even with NG+ XP
    expect(computeLevelFromXp(LEVEL_XP_THRESHOLDS[34])).toBe(30);
    // NG+ cap reaches 35
    expect(computeLevelFromXp(LEVEL_XP_THRESHOLDS[30], NG_PLUS_MAX_LEVEL)).toBe(31);
    expect(computeLevelFromXp(LEVEL_XP_THRESHOLDS[34], NG_PLUS_MAX_LEVEL)).toBe(35);
    expect(computeLevelFromXp(999_999, NG_PLUS_MAX_LEVEL)).toBe(35);

    const midProgress = getLevelProgress(LEVEL_XP_THRESHOLDS[9] + 320);
    expect(midProgress.level).toBe(10);
    expect(midProgress.currentFloorXp).toBe(LEVEL_XP_THRESHOLDS[9]);
    expect(midProgress.nextLevelXp).toBe(LEVEL_XP_THRESHOLDS[10]);
    expect(midProgress.xpIntoLevel).toBe(320);
    expect(midProgress.progressRatio).toBeCloseTo(
      320 / (LEVEL_XP_THRESHOLDS[10] - LEVEL_XP_THRESHOLDS[9]),
      5
    );
    expect(midProgress.isMaxLevel).toBe(false);
    expect(midProgress.legacyRank).toBe(3);
    expect(midProgress.totalStatPointsEarned).toBe(18);
    expect(midProgress.totalTalentPointsEarned).toBe(9);

    const capProgress = getLevelProgress(999_999);
    expect(capProgress.level).toBe(30);
    expect(capProgress.nextLevelXp).toBeNull();
    expect(capProgress.progressRatio).toBe(1);
    expect(capProgress.isMaxLevel).toBe(true);
    expect(capProgress.totalStatPointsEarned).toBe(58);
    expect(capProgress.totalTalentPointsEarned).toBe(29);
  });

  it('maps RPG levels 1..35 cleanly onto legacy ranks 1..6 and scales inn respec cost modestly', () => {
    expect(levelToLegacyRank(0)).toBe(1);
    expect(levelToLegacyRank(1)).toBe(1);
    expect(levelToLegacyRank(4)).toBe(1);
    expect(levelToLegacyRank(5)).toBe(2);
    expect(levelToLegacyRank(10)).toBe(3);
    expect(levelToLegacyRank(15)).toBe(4);
    expect(levelToLegacyRank(20)).toBe(CLASS_MASTERY_UNLOCK_RANK);
    expect(levelToLegacyRank(25)).toBe(MAX_RANK);
    expect(levelToLegacyRank(30)).toBe(MAX_RANK);
    expect(levelToLegacyRank(35)).toBe(MAX_RANK);

    expect(getRespecCostEcus(1)).toBe(25);
    expect(getRespecCostEcus(10)).toBeGreaterThan(getRespecCostEcus(1));
    expect(getRespecCostEcus(20)).toBeGreaterThan(getRespecCostEcus(10));
    expect(getRespecCostEcus(30)).toBeGreaterThan(getRespecCostEcus(20));
    expect(getRespecCostEcus(30)).toBeLessThanOrEqual(600);
  });

  it('defines balanced base class attributes (budget 30), metadata, and allocation helpers', () => {
    expect(HERO_ATTRIBUTE_IDS).toEqual([
      'vigueur',
      'trempe',
      'vivacite',
      'arcane',
      'verve',
    ]);
    for (const attrId of HERO_ATTRIBUTE_IDS) {
      const meta = HERO_ATTRIBUTE_META[attrId];
      expect(meta.name.length).toBeGreaterThan(0);
      expect(meta.description.length).toBeGreaterThan(10);
      expect(meta.effects.length).toBeGreaterThanOrEqual(2);
    }

    for (const classId of ALL_CLASSES) {
      const base = BASE_CLASS_ATTRIBUTES[classId];
      const total = HERO_ATTRIBUTE_IDS.reduce((acc, k) => acc + base[k], 0);
      expect(total).toBe(30);
    }

    expect(createEmptyAllocatedAttributes()).toEqual({
      vigueur: 0,
      trempe: 0,
      vivacite: 0,
      arcane: 0,
      verve: 0,
    });

    expect(
      sanitizeAllocatedAttributes({
        vigueur: 3.9,
        trempe: -4,
        vivacite: Number.NaN,
        arcane: 2,
      })
    ).toEqual({
      vigueur: 3,
      trempe: 0,
      vivacite: 0,
      arcane: 2,
      verve: 0,
    });

    expect(getAvailableStatPoints(5, { vigueur: 3, trempe: 2 })).toBe(3);
  });

  it('preserves 100% legacy Rank / Mastery / XP_REWARDS backward compatibility', () => {
    expect(MAX_RANK).toBe(6);
    expect(CLASS_MASTERY_UNLOCK_RANK).toBe(5);
    expect(isClassMasteryUnlocked(4)).toBe(false);
    expect(isClassMasteryUnlocked(5)).toBe(true);
    expect(RANK_XP_THRESHOLDS).toEqual([0, 120, 300, 550, 880, 1300]);
    expect(computeRankFromXp(0)).toBe(1);
    expect(computeRankFromXp(300)).toBe(3);
    expect(computeRankFromXp(880)).toBe(5);
    expect(computeRankFromXp(1300)).toBe(6);
    expect(getRankHpMultiplier(1)).toBe(1);
    expect(getRankHpMultiplier(6)).toBeCloseTo(1.4, 5);
    expect(getRankAtkMultiplier(5)).toBeCloseTo(1.24, 5);
    expect(getRankProgress(300).rank).toBe(3);
    expect(CLASS_MASTERIES['garde-menhir'].name).toBe('Cœur de Menhir');
    expect(XP_REWARDS.bossSonneur).toBe(180);
    expect(XP_REWARDS.loreStele).toBe(20);
  });
});

describe('Phase 2.1 Talent Trees — Structure, Integrity, Unlocks & Aggregation', () => {
  it('passes full structural validation: 4 classes x 3 branches x 7 nodes, zero cycles, Palier 10/20/30 keystones', () => {
    const validation = validateTalentTrees();
    expect(validation.errors).toEqual([]);
    expect(validation.valid).toBe(true);
    expect(validation.stats.classCount).toBe(4);
    expect(validation.stats.branchCount).toBe(12);
    expect(validation.stats.talentCount).toBe(84);
    expect(validation.stats.activeSkillCount).toBe(12);
    expect(ALL_TALENTS).toHaveLength(84);

    for (const classId of ALL_CLASSES) {
      const branches = getTalentBranchesForClass(classId);
      expect(branches).toHaveLength(3);
      expect(TALENT_TREES_BY_CLASS[classId]).toHaveLength(3);

      for (const branch of branches) {
        expect(branch.nodes.length).toBeGreaterThanOrEqual(6);
        expect(branch.nodes.length).toBeLessThanOrEqual(7);
        const keystones = branch.nodes
          .filter((n) => n.keystoneTier !== undefined)
          .map((n) => n.keystoneTier);
        expect(keystones).toEqual([10, 20, 30]);
      }
    }
  });

  it('enforces class, level, prerequisite, duplicate, and point cost rules in canUnlockTalent', () => {
    expect(
      canUnlockTalent('does_not_exist', {
        classId: 'garde-menhir',
        level: 30,
        unlockedTalentIds: [],
        availableTalentPoints: 20,
      })
    ).toEqual({ canUnlock: false, reason: 'unknown_talent' });

    // Cross-class talent rejected
    expect(
      canUnlockTalent('pe_lm_fil', {
        classId: 'garde-menhir',
        level: 30,
        unlockedTalentIds: [],
        availableTalentPoints: 20,
      })
    ).toEqual({ canUnlock: false, reason: 'wrong_class' });

    // Root node ok at level 1 with 1 point
    expect(
      canUnlockTalent('gm_bas_assise', {
        classId: 'garde-menhir',
        level: 1,
        unlockedTalentIds: [],
        availableTalentPoints: 1,
      })
    ).toEqual({ canUnlock: true });

    // Already unlocked rejected
    expect(
      canUnlockTalent('gm_bas_assise', {
        classId: 'garde-menhir',
        level: 5,
        unlockedTalentIds: ['gm_bas_assise'],
        availableTalentPoints: 4,
      })
    ).toEqual({ canUnlock: false, reason: 'already_unlocked' });

    // Level too low for Palier 10 keystone
    expect(
      canUnlockTalent('gm_bas_riposte_k10', {
        classId: 'garde-menhir',
        level: 9,
        unlockedTalentIds: ['gm_bas_assise', 'gm_bas_rempart'],
        availableTalentPoints: 5,
      })
    ).toEqual({
      canUnlock: false,
      reason: 'level_too_low',
      requiredLevel: 10,
    });

    // Missing prerequisites rejected
    const missingReq = canUnlockTalent('gm_bas_riposte_k10', {
      classId: 'garde-menhir',
      level: 12,
      unlockedTalentIds: ['gm_bas_assise'],
      availableTalentPoints: 5,
    });
    expect(missingReq.canUnlock).toBe(false);
    expect(missingReq.reason).toBe('missing_prerequisites');
    expect(missingReq.missingRequires).toEqual(['gm_bas_rempart']);

    // Insufficient points for 2-point keystone
    expect(
      canUnlockTalent('gm_bas_riposte_k10', {
        classId: 'garde-menhir',
        level: 10,
        unlockedTalentIds: ['gm_bas_assise', 'gm_bas_rempart'],
        availableTalentPoints: 1,
      })
    ).toEqual({
      canUnlock: false,
      reason: 'insufficient_points',
      requiredPoints: 2,
    });

    // Valid unlock at level 10 with prerequisites and 2 points
    expect(
      canUnlockTalent('gm_bas_riposte_k10', {
        classId: 'garde-menhir',
        level: 10,
        unlockedTalentIds: ['gm_bas_assise', 'gm_bas_rempart'],
        availableTalentPoints: 2,
      })
    ).toEqual({ canUnlock: true });
  });

  it('aggregates combat, domain, posture, active skill, social, and naval talent effects cleanly', () => {
    const captainChain = [
      'pe_cap_cale',
      'pe_cap_harpon',
      'pe_cap_port',
      'pe_cap_salve_k10',
      // Duplicate & foreign-class talent should be safely ignored
      'pe_cap_cale',
      'gm_bas_assise',
    ];
    const agg = computeTalentAggregateEffects(captainChain, 'passeur-ecume');
    expect(agg.spentTalentPoints).toBe(1 + 1 + 1 + 2);
    expect(agg.holdSlotBonus).toBe(2);
    expect(agg.seaSpeedBonusPct).toBe(5);
    expect(agg.ecusGainBonusPct).toBe(16);
    expect(agg.shopDiscountPct).toBe(6);
    expect(agg.joustVerveBonus).toBe(2);
    expect(agg.attributes.trempe).toBe(2);
    expect(agg.attributes.verve).toBe(2);
    expect(agg.breakBonus).toBe(22);
    expect(agg.domainAffinities.granit).toBeCloseTo(0.1, 4);
    expect(agg.unlockedActiveSkills).toEqual(['salve_bordee']);
    expect(agg.passiveIds).toContain('pe_ship_harpoon_amp');
    expect(agg.passiveIds).toContain('pe_deck_command');

    expect(getTalentById('pe_cap_salve_k10')?.activeSkill?.id).toBe('salve_bordee');
    expect(getAvailableTalentPoints(10, captainChain, 'passeur-ecume')).toBe(9 - 5);
  });
});

describe('Phase 2.1 Hero Derived Stats & Direct HeroCombatSnapshot Integration', () => {
  it('matches exact Level 1 base class HP with zero bonus overhead on an unbuilt hero', () => {
    for (const classId of ALL_CLASSES) {
      const derived = computeHeroDerivedStats({ classId, level: 1 });
      expect(derived.level).toBe(1);
      expect(derived.rank).toBe(1);
      expect(derived.masteryUnlocked).toBe(false);
      expect(derived.maxHp).toBe(CHARACTER_CLASSES[classId].stats.maxHp);
      expect(derived.effectiveAttributes).toEqual(BASE_CLASS_ATTRIBUTES[classId]);
      expect(derived.equipmentBonuses.atkBonus).toBe(0);
      expect(derived.equipmentBonuses.breakBonus).toBe(0);
      expect(derived.equipmentBonuses.defenseBonus).toBe(0);
      expect(derived.critDamageBonus).toBe(0);
      expect(derived.parryBonusSec).toBe(0);
      expect(derived.dodgeBonusSec).toBe(0);
      expect(derived.passiveIds).toEqual([]);
      expect(derived.unlockedActiveSkills).toEqual([]);
    }
  });

  it('scales each of the 5 attributes into its documented combat, social, and naval effects', () => {
    const base = computeHeroDerivedStats({ classId: 'barde-tisseur', level: 10 });
    const withAttrs = computeHeroDerivedStats({
      classId: 'barde-tisseur',
      level: 10,
      allocatedAttributes: {
        vigueur: 4,
        trempe: 4,
        vivacite: 4,
        arcane: 4,
        verve: 4,
      },
    });

    expect(withAttrs.maxHp).toBe(base.maxHp + 4 * HERO_STAT_SCALING.hpPerVigueur);
    expect(withAttrs.equipmentBonuses.atkBonus).toBe(
      (base.equipmentBonuses.atkBonus ?? 0) +
        Math.round(4 * HERO_STAT_SCALING.atkPerTrempe + 4 * HERO_STAT_SCALING.atkPerArcane)
    );
    expect(withAttrs.equipmentBonuses.breakBonus).toBe(
      (base.equipmentBonuses.breakBonus ?? 0) +
        Math.round(4 * HERO_STAT_SCALING.breakPerTrempe)
    );
    expect(withAttrs.equipmentBonuses.defenseBonus).toBe(
      (base.equipmentBonuses.defenseBonus ?? 0) + 2 + 1
    );
    expect(withAttrs.critDamageBonus).toBeCloseTo(
      base.critDamageBonus + 4 * HERO_STAT_SCALING.critDmgPerVivacite,
      4
    );
    expect(withAttrs.parryBonusSec).toBeGreaterThan(base.parryBonusSec);
    expect(withAttrs.dodgeBonusSec).toBeGreaterThan(base.dodgeBonusSec);
    expect(withAttrs.domainAffinities.granit).toBeGreaterThan(base.domainAffinities.granit);
    expect(withAttrs.domainAffinities.voile).toBeGreaterThan(base.domainAffinities.voile);
    expect(withAttrs.domainAffinities.foyer).toBeGreaterThan(base.domainAffinities.foyer);
    expect(withAttrs.joustVerveBonus).toBe(base.joustVerveBonus + 2);
    expect(withAttrs.shopDiscountPct).toBe(base.shopDiscountPct + 2);
    expect(withAttrs.seaSpeedBonusPct).toBe(base.seaSpeedBonusPct + 2);
  });

  it('combines equipment bonuses (delta or multiplier domain affinities), cooking buffs, talents, and relics', () => {
    const derived = computeHeroDerivedStats({
      classId: 'ombrier-yeun',
      xp: LEVEL_XP_THRESHOLDS[19], // Level 20 -> Rank 5 -> Mastery unlocked
      allocatedAttributes: { vivacite: 10, arcane: 10 },
      unlockedTalentIds: [
        'oy_fau_serpe',
        'oy_fau_faucheur',
        'oy_fau_faux_k10',
        'oy_pa_lanterne',
        'oy_pa_secrets',
      ],
      relics: ['echo_saint_michel'],
      equipmentBonuses: {
        atkBonus: 18,
        atkMultiplierBonus: 0.1,
        breakBonus: 12,
        defenseBonus: 5,
        maxHpBonus: 30,
        critDamageBonus: 0.15,
        attributeBonuses: { arcane: 3, verve: 2 },
        domainAffinities: { voile: 1.15, ecume: 0.1 }, // Supports both multiplier & delta formats
        passiveIds: ['rune_voile_perforation'],
        parryBonusSec: 0.02,
      },
      cookingBuff: {
        mealId: 'kig_ha_farz',
        name: 'Kig ha Farz du Foyer',
        remainingCombats: 3,
        maxHpPct: 15, // Whole percentage points
        atkPct: 0.1, // Ratio format also accepted
        defenseBonus: 3,
        attributeBonuses: { vigueur: 2 },
        veilResistPct: 20,
        afflictionResist: ['froid_marais'],
        passiveIds: ['meal_warmth'],
      },
    });

    expect(derived.level).toBe(20);
    expect(derived.rank).toBe(5);
    expect(derived.masteryUnlocked).toBe(true);
    expect(derived.effectiveAttributes.arcane).toBe(
      BASE_CLASS_ATTRIBUTES['ombrier-yeun'].arcane + 10 + 2 + 3
    );
    expect(derived.effectiveAttributes.vigueur).toBe(
      BASE_CLASS_ATTRIBUTES['ombrier-yeun'].vigueur + 2
    );
    expect(derived.domainAffinities.voile).toBeCloseTo(
      1 + derived.effectiveAttributes.arcane * HERO_STAT_SCALING.voileAffinityPerArcane + 0.06 + 0.12 + 0.1 + 0.15,
      4
    );
    expect(derived.domainAffinities.ecume).toBeCloseTo(
      1 + derived.effectiveAttributes.arcane * HERO_STAT_SCALING.ecumeAffinityPerArcane + 0.1,
      4
    );
    expect(derived.unlockedActiveSkills).toEqual(['faux_seuil']);
    expect(derived.passiveIds).toContain('oy_execute_detonation');
    expect(derived.passiveIds).toContain('rune_voile_perforation');
    expect(derived.passiveIds).toContain('meal_warmth');
    expect(derived.veilResistPct).toBe(20);
    expect(derived.ecusGainBonusPct).toBe(10);
    expect(derived.xpGainBonusPct).toBe(13);

    // Expired meal buff (remainingCombats === 0) must be ignored
    const expiredMeal = computeHeroDerivedStats({
      classId: 'ombrier-yeun',
      level: 1,
      cookingBuff: {
        mealId: 'galette',
        remainingCombats: 0,
        maxHpPct: 25,
        atkPct: 20,
        defenseBonus: 10,
      },
    });
    expect(expiredMeal.maxHp).toBe(CHARACTER_CLASSES['ombrier-yeun'].stats.maxHp);
    expect(expiredMeal.equipmentBonuses.defenseBonus).toBe(0);
    expect(expiredMeal.equipmentBonuses.atkMultiplierBonus).toBe(0);
  });

  it('injects cleanly into buildHeroCombatSnapshot() without double-counting equipment maxHpBonus and drives battleMath', () => {
    const baseInput = {
      classId: 'garde-menhir' as const,
      level: 1,
    };
    const builtInput = {
      classId: 'garde-menhir' as const,
      level: 20,
      allocatedAttributes: { vigueur: 10, trempe: 14, vivacite: 6 },
      unlockedTalentIds: [
        'gm_bas_assise',
        'gm_bas_rempart',
        'gm_bas_riposte_k10',
        'gm_tel_poids',
        'gm_tel_masse',
        'gm_tel_fissure_k10',
      ],
      relics: ['ecaille_pen_hir' as const],
      equipmentBonuses: {
        atkBonus: 16,
        atkMultiplierBonus: 0.12,
        breakBonus: 14,
        defenseBonus: 8,
        maxHpBonus: 45,
        critDamageBonus: 0.1,
        domainAffinities: { granit: 0.2 },
        passiveIds: ['rune_granit_choc'],
      },
      cookingBuff: {
        mealId: 'cotriade_iroise',
        remainingCombats: 2,
        maxHpPct: 12,
        atkPct: 8,
        defenseBonus: 2,
      },
    };

    const derivedBuilt = computeHeroDerivedStats(builtInput);
    const snapInputsBase = computeHeroCombatSnapshotInputs(baseInput);
    const snapInputsBuilt = computeHeroCombatSnapshotInputs(builtInput);

    const baseSnap = buildHeroCombatSnapshot({
      classId: baseInput.classId,
      hp: snapInputsBase.maxHp,
      ...snapInputsBase,
    });
    const builtSnap = buildHeroCombatSnapshot({
      classId: builtInput.classId,
      hp: snapInputsBuilt.maxHp,
      relics: builtInput.relics,
      ...snapInputsBuilt,
    });

    // Critical invariant: no double-counting of equipment maxHpBonus!
    expect(builtSnap.maxHp).toBe(derivedBuilt.maxHp);
    expect(builtSnap.hp).toBe(derivedBuilt.maxHp);
    expect(builtSnap.level).toBe(20);
    expect(builtSnap.rank).toBe(5);
    expect(builtSnap.masteryUnlocked).toBe(true);
    expect(builtSnap.attributes).toEqual(derivedBuilt.effectiveAttributes);
    expect(builtSnap.domainAffinities?.granit).toBe(derivedBuilt.domainAffinities.granit);
    expect(builtSnap.passiveIds).toEqual(derivedBuilt.passiveIds);

    // Verify battleMath outputs scale meaningfully with the full RPG build
    const enemy = {
      hp: 400,
      maxHp: 400,
      breakGauge: 0,
      maxBreak: 150,
      broken: false,
      markedByVeil: false,
      armorKind: null,
      armorActive: false,
      shieldHp: 0,
    };

    const baseAtk = computeBasicAttackRaw(baseSnap, true, true);
    const builtAtk = computeBasicAttackRaw(builtSnap, true, true);
    const baseDmg = computeScaledDamageToEnemy(baseSnap, enemy, baseAtk.rawDamage, true);
    const builtDmg = computeScaledDamageToEnemy(builtSnap, enemy, builtAtk.rawDamage, true);
    const baseBrk = computeScaledBreakToEnemy(baseSnap, enemy, baseAtk.rawBreak);
    const builtBrk = computeScaledBreakToEnemy(builtSnap, enemy, builtAtk.rawBreak);

    expect(builtDmg.finalDamage).toBeGreaterThan(baseDmg.finalDamage * 2);
    expect(builtBrk.finalBreak).toBeGreaterThan(baseBrk.finalBreak * 1.5);

    const incomingBase = computeIncomingEnemyDamage(baseSnap, {
      enemyDamagePerBeat: 40,
      enemyBolsteredTurns: 0,
      attackKind: 'parryable',
    });
    const incomingBuilt = computeIncomingEnemyDamage(builtSnap, {
      enemyDamagePerBeat: 40,
      enemyBolsteredTurns: 0,
      attackKind: 'parryable',
    });
    expect(incomingBuilt.hpDamage).toBeLessThan(incomingBase.hpDamage);
  });
});
