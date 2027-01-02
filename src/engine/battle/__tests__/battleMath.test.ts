import { describe, expect, it } from 'vitest';
import { CHARACTER_CLASSES, CLASS_LIST } from '../../../config/classes';
import {
  COMBAT_DOMAINS,
  COMBAT_DOMAIN_IDS,
  COMBAT_STATUS_META,
  ENEMY_DOMAIN_PROFILES,
  evaluateElementalReaction,
  getDomainMultiplier,
  getEnemyDomainAffinity,
  getSlashVfxForDomain,
} from '../../../config/combatDomains';
import {
  buildHeroCombatSnapshot,
  hasSnapshotClassMastery,
} from '../../../config/combatSnapshot';
import {
  CLASS_POSTURES,
  POSTURE_BY_ID,
  getDefaultPostureForClass,
  getPostureDef,
  getPosturesForClass,
} from '../../../config/postures';
import {
  CLASS_MASTERY_UNLOCK_RANK,
  isClassMasteryUnlocked,
} from '../../../config/progression';
import {
  SHIP_ACTION_LIST,
  createInitialShipCooldowns,
  getShipActionStats,
  isDeckJoustEligible,
} from '../../../config/shipActions';
import type { BattleEnemyState } from '../../../state/gameStore';
import {
  applyStatusToList,
  canPostureInterruptCyan,
  computeAttributeBreakMultiplier,
  computeAttributeDamageMultiplier,
  computeBasicAttackRaw,
  computeBrulureSelDot,
  computeCidreHealAmount,
  computeCounterAttack,
  computeDodgeRiposte,
  computeEnemyStatusTurnTick,
  computeGraniteShieldGain,
  computeIncomingEnemyDamage,
  computeLanternHealAmount,
  computeScaledBreakToEnemy,
  computeScaledDamageToEnemy,
  computeSkillBasePower,
  computeSkillExtraTargetMultiplier,
  computeSkillQteMultiplier,
  computeSkillRawBreak,
  computeSnapshotLevelMultiplier,
  computeSoothingBalladEffect,
  computeThresholdHarvestSiphon,
  computeTurnApRegen,
  getBardeSkillMasteryBonus,
  getEffectiveSkillApCost,
  getGardeCounterMasteryMultiplier,
  getPerfectDodgeApBonus,
  getPerfectParryMasteryShield,
  getPostureParryApBonus,
  getPostureParryShieldGain,
  getPostureVeilBurstMultiplier,
  getVeilMarkBonus,
  hasSnapshotPassive,
  removeStatusFromList,
} from '../battleMath';
import {
  canSwitchPosture,
  canTransitionBattlePhase,
  canUseShipAction,
  getLivingTargetIndex,
} from '../battleStateMachine';
import {
  BOSS_PHASE2_INTENTS,
  HURLEUR_INTENTS,
  findBossPhaseTwoTriggerIndex,
  getBossPhaseTwoEnvironmentShift,
  getChargedSpellForEnemy,
  getSilencedFallbackIntent,
  isLameBrumeChainActive,
  pickHealTargetIndex,
  planNextTurnEnemyIntents,
  resolveEnemyIntentDef,
  resolveGuardedTargetIndex,
} from '../enemyAi';

function makeEnemy(
  overrides: Partial<BattleEnemyState> = {}
): BattleEnemyState {
  return {
    id: 'wraith-1',
    name: 'Spectre',
    hp: 120,
    maxHp: 120,
    breakGauge: 0,
    maxBreak: 100,
    broken: false,
    intentName: 'Griffe du Voile',
    intentKind: 'attack',
    intentBeats: 1,
    damagePerBeat: 20,
    markedByVeil: false,
    hitFlash: 0,
    slotIndex: 0,
    alive: true,
    isBoss: false,
    armorKind: null,
    armorActive: false,
    shieldHp: 0,
    bolsteredTurns: 0,
    guardingAllyId: null,
    guardedById: null,
    synergyCooldown: 0,
    ...overrides,
  };
}

describe('CLASS_MASTERY_UNLOCK_RANK & HeroCombatSnapshot', () => {
  it('sets CLASS_MASTERY_UNLOCK_RANK to 5 and checks mastery threshold cleanly', () => {
    expect(CLASS_MASTERY_UNLOCK_RANK).toBe(5);
    expect(isClassMasteryUnlocked(1)).toBe(false);
    expect(isClassMasteryUnlocked(4)).toBe(false);
    expect(isClassMasteryUnlocked(5)).toBe(true);
    expect(isClassMasteryUnlocked(6)).toBe(true);
  });

  it('builds HeroCombatSnapshot with rank scaling, weapon forge bonuses, and store-compatible battle fields', () => {
    const snap = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 5,
      hp: 120,
      maxHp: 185,
      weaponUpgradeTier: 3,
      breakBonusPct: 15,
      relics: ['ecaille_pen_hir', 'quartz_roch_ruz'],
      difficulty: 'annwn',
      veilPressure: 42,
      battle: {
        shieldHp: 24,
        guardActive: true,
        playerAfflictions: ['brulure_sel'],
        lanternOilBoostTurns: 2,
        playerMarkedTurns: 1,
      },
    });

    expect(snap.classId).toBe('garde-menhir');
    expect(snap.rank).toBe(5);
    expect(snap.level).toBe(5);
    expect(snap.masteryUnlocked).toBe(true);
    expect(snap.rankAtkMultiplier).toBeCloseTo(1.24, 5);
    expect(snap.weaponUpgradeTier).toBe(3);
    expect(snap.weaponAtkBonus).toBe(22);
    expect(snap.weaponBreakBonus).toBe(26);
    expect(snap.weaponAtkMultiplier).toBeCloseTo(1.45, 5);
    expect(snap.shieldHp).toBe(24);
    expect(snap.guardActive).toBe(true);
    expect(snap.playerAfflictions).toEqual(['brulure_sel']);
    expect(snap.lanternOilBoostTurns).toBe(2);
    expect(snap.accessibilityMode).toBe('standard');
  });

  it('supports Phase 1/2 optional extension hooks without affecting default behavior', () => {
    const baseSnap = buildHeroCombatSnapshot({
      classId: 'passeur-ecume',
      rank: 1,
      hp: 115,
      maxHp: 115,
    });
    const extSnap = buildHeroCombatSnapshot({
      classId: 'passeur-ecume',
      rank: 1,
      hp: 115,
      maxHp: 115,
      level: 12,
      attributes: { vigueur: 8, vivacite: 14 },
      postureId: 'assaut',
      postureBonuses: { damageMult: 1.2, breakMult: 1.1 },
      equipmentBonuses: { atkBonus: 10, maxHpBonus: 20 },
      domainAffinities: { ecume: 1.25 },
    });

    expect(baseSnap.maxHp).toBe(115);
    expect(extSnap.maxHp).toBe(135);
    expect(extSnap.level).toBe(12);
    expect(extSnap.domainAffinities?.ecume).toBe(1.25);

    const enemy = makeEnemy();
    const baseRaw = computeBasicAttackRaw(baseSnap, true, true);
    const extRaw = computeBasicAttackRaw(extSnap, true, true);
    const baseDmg = computeScaledDamageToEnemy(baseSnap, enemy, baseRaw.rawDamage, true);
    const extDmg = computeScaledDamageToEnemy(extSnap, enemy, extRaw.rawDamage, true);
    expect(extDmg.finalDamage).toBeGreaterThan(baseDmg.finalDamage);
  });
});

describe('Basic Attack, Weapon Forge, Rank Scaling & Armor/Break Math', () => {
  it('scales basic attack across miss / good / perfect QTE grades', () => {
    const snap = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
      weaponUpgradeTier: 0,
    });

    const miss = computeBasicAttackRaw(snap, false, false);
    const good = computeBasicAttackRaw(snap, false, true);
    const perfect = computeBasicAttackRaw(snap, true, true);

    expect(miss.qteMultiplier).toBe(0.9);
    expect(good.qteMultiplier).toBe(1.15);
    expect(perfect.qteMultiplier).toBe(1.45);
    expect(miss.rawBreak).toBe(14);
    expect(good.rawBreak).toBe(22);
    expect(perfect.rawBreak).toBe(34);
    expect(perfect.rawDamage).toBeGreaterThan(good.rawDamage);
    expect(good.rawDamage).toBeGreaterThan(miss.rawDamage);
  });

  it('increases damage and break strictly across weapon forge tiers 0 -> 1 -> 2 -> 3', () => {
    const enemy = makeEnemy();
    const results = ([0, 1, 2, 3] as const).map((tier) => {
      const snap = buildHeroCombatSnapshot({
        classId: 'passeur-ecume',
        rank: 2,
        hp: 120,
        maxHp: 120,
        weaponUpgradeTier: tier,
      });
      const raw = computeBasicAttackRaw(snap, true, true);
      const dmg = computeScaledDamageToEnemy(snap, enemy, raw.rawDamage, true);
      const brk = computeScaledBreakToEnemy(snap, enemy, raw.rawBreak);
      return { dmg: dmg.finalDamage, brk: brk.finalBreak };
    });

    for (let i = 1; i < results.length; i++) {
      expect(results[i].dmg).toBeGreaterThan(results[i - 1].dmg);
      expect(results[i].brk).toBeGreaterThan(results[i - 1].brk);
    }
  });

  it('scales attack damage and break with hero rank (rank 1 vs rank 6)', () => {
    const enemy = makeEnemy();
    const r1 = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
    });
    const r6 = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 6,
      hp: 196,
      maxHp: 196,
    });

    const raw1 = computeBasicAttackRaw(r1, false, true);
    const raw6 = computeBasicAttackRaw(r6, false, true);
    const d1 = computeScaledDamageToEnemy(r1, enemy, raw1.rawDamage, false);
    const d6 = computeScaledDamageToEnemy(r6, enemy, raw6.rawDamage, false);
    const b1 = computeScaledBreakToEnemy(r1, enemy, raw1.rawBreak);
    const b6 = computeScaledBreakToEnemy(r6, enemy, raw6.rawBreak);

    expect(d6.finalDamage).toBeGreaterThan(d1.finalDamage);
    expect(b6.finalBreak).toBeGreaterThan(b1.finalBreak);
  });

  it('applies broken bonus (+35%), enemy shield absorption, and armor mitigation with relics', () => {
    const snapBase = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
    });
    const snapEcaille = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
      relics: ['ecaille_pen_hir'],
    });
    const snapFourRelics = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
      relics: ['torc_tumulus', 'eclat_menhir', 'goutte_annwn', 'compas_amers'],
    });

    const plain = computeScaledDamageToEnemy(snapBase, makeEnemy(), 100, false);
    const broken = computeScaledDamageToEnemy(
      snapBase,
      makeEnemy({ broken: true }),
      100,
      false
    );
    expect(plain.finalDamage).toBe(100);
    expect(broken.finalDamage).toBe(135);

    const quartzBase = computeScaledDamageToEnemy(
      snapBase,
      makeEnemy({ armorActive: true, armorKind: 'carapace_quartz' }),
      100,
      false
    );
    const quartzPierced = computeScaledDamageToEnemy(
      snapEcaille,
      makeEnemy({ armorActive: true, armorKind: 'carapace_quartz' }),
      100,
      false
    );
    expect(quartzBase.finalDamage).toBe(55);
    expect(quartzPierced.finalDamage).toBe(72);

    const voileBase = computeScaledDamageToEnemy(
      snapBase,
      makeEnemy({ armorActive: true, armorKind: 'voile_airain' }),
      100,
      false
    );
    const voile4Relics = computeScaledDamageToEnemy(
      snapFourRelics,
      makeEnemy({ armorActive: true, armorKind: 'voile_airain' }),
      100,
      false
    );
    expect(voileBase.finalDamage).toBe(60);
    expect(voile4Relics.finalDamage).toBe(80);

    const shielded = computeScaledDamageToEnemy(
      snapBase,
      makeEnemy({ shieldHp: 30 }),
      50,
      false
    );
    expect(shielded.shieldAbsorbed).toBe(30);
    expect(shielded.hpDamage).toBe(20);
    expect(shielded.remainingShieldHp).toBe(0);
    expect(shielded.shieldBroken).toBe(true);
  });

  it('triggers Break/Brisure when gauge reaches maxBreak and respects ecaille_pen_hir break bonus', () => {
    const snapBase = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
    });
    const snapEcaille = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
      relics: ['ecaille_pen_hir'],
    });

    const unarmored = makeEnemy({ breakGauge: 60, maxBreak: 100 });
    const armored = makeEnemy({
      breakGauge: 0,
      maxBreak: 100,
      armorActive: true,
      armorKind: 'carapace_quartz',
    });

    const resBase = computeScaledBreakToEnemy(snapBase, unarmored, 40);
    expect(resBase.finalBreak).toBe(40);
    expect(resBase.nextBreakGauge).toBe(100);
    expect(resBase.willBreak).toBe(true);

    const resEcailleUnarmored = computeScaledBreakToEnemy(snapEcaille, makeEnemy(), 50);
    const resEcailleArmored = computeScaledBreakToEnemy(snapEcaille, armored, 50);
    expect(resEcailleUnarmored.finalBreak).toBe(59); // 50 * 1.18
    expect(resEcailleArmored.finalBreak).toBe(63); // round(50 * 1.25)
  });
});

describe('All 4 Class Masteries (Rank 4 locked vs Rank 5 unlocked)', () => {
  it('garde-menhir (Cœur de Menhir): +18 Parry Shield and +30% Counter dmg/break only at Rank >= 5', () => {
    const r4 = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 4,
      hp: 160,
      maxHp: 160,
    });
    const r5 = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 5,
      hp: 160,
      maxHp: 160,
    });

    expect(hasSnapshotClassMastery(r4, 'garde-menhir')).toBe(false);
    expect(hasSnapshotClassMastery(r5, 'garde-menhir')).toBe(true);
    expect(getPerfectParryMasteryShield(r4)).toBe(0);
    expect(getPerfectParryMasteryShield(r5)).toBe(18);
    expect(getGardeCounterMasteryMultiplier(r4)).toBe(1.0);
    expect(getGardeCounterMasteryMultiplier(r5)).toBe(1.3);

    const enemy = makeEnemy({ maxBreak: 200 });
    const c4 = computeCounterAttack(r4, enemy);
    const c5 = computeCounterAttack(r5, enemy);
    expect(c5.masteryMultiplier).toBe(1.3);
    expect(c5.damage.finalDamage).toBeGreaterThan(c4.damage.finalDamage);
    expect(c5.breakResult.finalBreak).toBeGreaterThan(c4.breakResult.finalBreak);
  });

  it('passeur-ecume (Souffle du Suroît): +1 Dodge AP & +15% Crit dmg only at Rank >= 5', () => {
    const r4 = buildHeroCombatSnapshot({
      classId: 'passeur-ecume',
      rank: 4,
      hp: 130,
      maxHp: 130,
    });
    const r5 = buildHeroCombatSnapshot({
      classId: 'passeur-ecume',
      rank: 5,
      hp: 130,
      maxHp: 130,
    });
    const r5WithGoutte = buildHeroCombatSnapshot({
      classId: 'passeur-ecume',
      rank: 5,
      hp: 130,
      maxHp: 130,
      relics: ['goutte_annwn'],
    });

    expect(getPerfectDodgeApBonus(r4)).toBe(0);
    expect(getPerfectDodgeApBonus(r5)).toBe(1);
    expect(getPerfectDodgeApBonus(r5WithGoutte)).toBe(2);

    const enemy = makeEnemy();
    // Same rankAtkMultiplier comparison by explicitly testing masteryUnlocked false vs true
    const r5NoMastery = buildHeroCombatSnapshot({
      classId: 'passeur-ecume',
      rank: 4,
      hp: 130,
      maxHp: 130,
    });
    const dLocked = computeScaledDamageToEnemy(r5NoMastery, enemy, 100, true);
    const dUnlocked = computeScaledDamageToEnemy(r5, enemy, 100, true);
    // R4: 100 * 1.18 = 118; R5: 100 * 1.24 * 1.15 = 142.6 -> 143
    expect(dLocked.finalDamage).toBe(118);
    expect(dUnlocked.finalDamage).toBe(143);

    // Non-crit does not receive the +15% perfect QTE bonus
    const dUnlockedNonCrit = computeScaledDamageToEnemy(r5, enemy, 100, false);
    expect(dUnlockedNonCrit.finalDamage).toBe(124);
  });

  it('barde-tisseur (Cantique du Sanctuaire): +10% Max HP heal & +14 Shield on skills only at Rank >= 5', () => {
    const r4 = buildHeroCombatSnapshot({
      classId: 'barde-tisseur',
      rank: 4,
      hp: 90,
      maxHp: 130,
    });
    const r5 = buildHeroCombatSnapshot({
      classId: 'barde-tisseur',
      rank: 5,
      hp: 90,
      maxHp: 130,
    });

    expect(getBardeSkillMasteryBonus(r4)).toEqual({
      healAmount: 0,
      shieldGain: 0,
    });
    expect(getBardeSkillMasteryBonus(r5)).toEqual({
      healAmount: 13,
      shieldGain: 14,
    });
  });

  it('ombrier-yeun (Faucheur de l’Annwn): Veil Mark +75% dmg & +18 Break only at Rank >= 5', () => {
    const r4 = buildHeroCombatSnapshot({
      classId: 'ombrier-yeun',
      rank: 4,
      hp: 120,
      maxHp: 120,
    });
    const r5 = buildHeroCombatSnapshot({
      classId: 'ombrier-yeun',
      rank: 5,
      hp: 120,
      maxHp: 120,
    });

    expect(getVeilMarkBonus(r4)).toEqual({
      damageMultiplier: 1.5,
      extraBreak: 0,
      pctLabel: '+50%',
    });
    expect(getVeilMarkBonus(r5)).toEqual({
      damageMultiplier: 1.75,
      extraBreak: 18,
      pctLabel: '+75%',
    });

    const markedEnemy = makeEnemy({ markedByVeil: true });
    const d4 = computeScaledDamageToEnemy(r4, markedEnemy, 100, false);
    const d5 = computeScaledDamageToEnemy(r5, markedEnemy, 100, false);
    expect(d4.extraBreakFromMark).toBe(0);
    expect(d4.consumedVeilMark).toBe(true);
    expect(d5.extraBreakFromMark).toBe(18);
    expect(d5.consumedVeilMark).toBe(true);
    // R4: 100 * 1.18 * 1.5 = 177; R5: 100 * 1.24 * 1.75 = 217
    expect(d4.finalDamage).toBe(177);
    expect(d5.finalDamage).toBe(217);
  });
});

describe('Relics, Skills, Healing, Difficulty & Afflictions', () => {
  it('applies quartz_roch_ruz (+20% crit dmg) and echo_saint_michel (+25% skills)', () => {
    const snapPlain = buildHeroCombatSnapshot({
      classId: 'barde-tisseur',
      rank: 1,
      hp: 100,
      maxHp: 100,
    });
    const snapRelics = buildHeroCombatSnapshot({
      classId: 'barde-tisseur',
      rank: 1,
      hp: 100,
      maxHp: 100,
      relics: ['quartz_roch_ruz', 'echo_saint_michel'],
    });
    const enemy = makeEnemy();

    const critPlain = computeScaledDamageToEnemy(snapPlain, enemy, 100, true);
    const critQuartz = computeScaledDamageToEnemy(snapRelics, enemy, 100, true);
    const nonCritQuartz = computeScaledDamageToEnemy(snapRelics, enemy, 100, false);
    expect(critPlain.finalDamage).toBe(100);
    expect(critQuartz.finalDamage).toBe(120);
    expect(nonCritQuartz.finalDamage).toBe(100);

    const requiem = CHARACTER_CLASSES['barde-tisseur'].battleSkills[2];
    const pPlain = computeSkillBasePower(snapPlain, requiem, 2, 3, 3);
    const pEcho = computeSkillBasePower(snapRelics, requiem, 2, 3, 3);
    expect(pEcho.echoBonus).toBe(1.25);
    expect(pEcho.basePower).toBeCloseTo(pPlain.basePower * 1.25, 5);
    expect(computeSkillQteMultiplier(2, 3, 3)).toBeCloseTo(
      1 + (2 / 3) * 0.42 + (1 / 3) * 0.15,
      5
    );
    expect(
      computeSkillExtraTargetMultiplier(requiem, makeEnemy({ broken: true }), 0)
    ).toBe(1.25);
    expect(computeSkillRawBreak(snapPlain, requiem, 3, 3)).toBe(
      Math.round(requiem.breakPower * 1.3)
    );
  });

  it('scales incoming enemy damage by difficulty, guard, crimson pierce, brulure_sel, and shields', () => {
    const baseEnemyHit = {
      enemyDamagePerBeat: 20,
      enemyBolsteredTurns: 0,
      attackKind: 'parryable' as const,
    };

    const recit = computeIncomingEnemyDamage(
      buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        difficulty: 'recit',
      }),
      baseEnemyHit
    );
    const veilleur = computeIncomingEnemyDamage(
      buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        difficulty: 'veilleur',
      }),
      baseEnemyHit
    );
    const annwn = computeIncomingEnemyDamage(
      buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        difficulty: 'annwn',
      }),
      baseEnemyHit
    );

    expect(recit.hpDamage).toBe(15);
    expect(veilleur.hpDamage).toBe(20);
    expect(annwn.hpDamage).toBe(25);

    const guardedParryable = computeIncomingEnemyDamage(
      buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        guardActive: true,
      }),
      baseEnemyHit
    );
    const guardedCrimson = computeIncomingEnemyDamage(
      buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        guardActive: true,
      }),
      { ...baseEnemyHit, attackKind: 'crimson_unblockable' }
    );
    expect(guardedParryable.hpDamage).toBe(10); // 50%
    expect(guardedCrimson.hpDamage).toBe(16); // 80%

    const guardedBrulure = computeIncomingEnemyDamage(
      buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        guardActive: true,
        playerAfflictions: ['brulure_sel'],
      }),
      baseEnemyHit
    );
    expect(guardedBrulure.guardFactor).toBeCloseTo(0.65, 5);
    expect(guardedBrulure.hpDamage).toBe(13);
  });

  it('computes non-lethal brulure_sel DoT, froid_marais AP regen, and heals accurately', () => {
    const afflicted = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 3,
      maxHp: 140,
      playerAfflictions: ['brulure_sel', 'froid_marais'],
    });
    const dot = computeBrulureSelDot(afflicted);
    expect(dot.dotTotal).toBe(8); // round(140 * 0.06)
    expect(dot.hpDamage).toBe(2); // leaves hero at 1 HP
    expect(computeTurnApRegen(afflicted)).toBe(0);

    const countered = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 100,
      maxHp: 140,
      relics: ['torc_tumulus', 'tourbe_yeun', 'medaillon_sainte_marine'],
      playerAfflictions: ['brulure_sel', 'froid_marais'],
    });
    expect(computeTurnApRegen(countered)).toBe(1);
    expect(computeBrulureSelDot(countered).dotTotal).toBe(2);

    expect(computeLanternHealAmount(countered)).toBe(Math.round(140 * 0.38));
    expect(computeCidreHealAmount(countered)).toBe(Math.round(140 * 0.45));
    expect(computeGraniteShieldGain(2)).toBe(76);
    expect(computeSoothingBalladEffect(countered, 1)).toEqual({
      healAmount: Math.round(140 * 0.46),
      apGain: 3,
    });
    expect(computeThresholdHarvestSiphon(100, false)).toBe(22);
    expect(computeThresholdHarvestSiphon(100, true)).toBe(30);
    expect(computeThresholdHarvestSiphon(5, false)).toBe(4);
  });

  it('validates state machine transitions & enemy AI boss/guard/chain helpers', () => {
    expect(canTransitionBattlePhase('INTRO', 'PLAYER_MENU')).toBe(true);
    expect(canTransitionBattlePhase('VICTORY', 'PLAYER_MENU')).toBe(false);

    const enemies = [
      makeEnemy({ id: 'e0', alive: false, slotIndex: 0 }),
      makeEnemy({
        id: 'e1',
        name: 'Hurleur',
        archetypeId: 'hurleur_voile',
        guardedById: 'e2',
        slotIndex: 1,
      }),
      makeEnemy({
        id: 'e2',
        name: 'Garde-Cairn',
        archetypeId: 'garde_cairn',
        guardingAllyId: 'e1',
        slotIndex: 2,
      }),
    ];
    expect(getLivingTargetIndex(enemies, 0)).toBe(1);
    const guarded = resolveGuardedTargetIndex(enemies, 1);
    expect(guarded.idx).toBe(2);
    expect(guarded.interceptedBy).toBe('Garde-Cairn');

    const boss = makeEnemy({ id: 'boss', isBoss: true, hp: 165, maxHp: 300 });
    expect(findBossPhaseTwoTriggerIndex(true, 1, [boss])).toBe(0);
    expect(findBossPhaseTwoTriggerIndex(true, 2, [boss])).toBe(-1);

    const lame = makeEnemy({
      archetypeId: 'lame_brume',
      intentName: 'Entaille de Brume',
    });
    expect(
      isLameBrumeChainActive(lame, { playerMarkedTurns: 1, playerAfflictions: [] })
    ).toBe(true);
    const chainedIntent = resolveEnemyIntentDef(lame, 1, 1, 'wayside', true);
    expect(chainedIntent.beats).toBe(3);
    expect(chainedIntent.beatTempos?.[2]).toBe('feint');
  });
});

describe('Phase 1.1: Five Breton Domains, Affinities, Reactions & Extended Statuses', () => {
  it('defines all 5 domains, 8 statuses, 6 enemy domain profiles, and valid skill metadata for all 4 classes', () => {
    expect(COMBAT_DOMAIN_IDS).toEqual(['granit', 'ecume', 'tempete', 'foyer', 'voile']);
    for (const domainId of COMBAT_DOMAIN_IDS) {
      expect(COMBAT_DOMAINS[domainId].id).toBe(domainId);
      expect(COMBAT_STATUS_META[COMBAT_DOMAINS[domainId].defaultStatus]).toBeDefined();
      expect(getSlashVfxForDomain(domainId)).toBe(`slash_${domainId}`);
    }

    expect(Object.keys(ENEMY_DOMAIN_PROFILES).sort()).toEqual([
      'boss_sonneur_ys',
      'garde_cairn',
      'hurleur_voile',
      'lame_brume',
      'ombre_ys',
      'spectre_voile',
    ]);

    expect(getDomainMultiplier('weak')).toBe(1.45);
    expect(getDomainMultiplier('neutral')).toBe(1.0);
    expect(getDomainMultiplier('resist')).toBe(0.65);
    expect(getDomainMultiplier('immune')).toBe(0);

    for (const cls of CLASS_LIST) {
      expect(COMBAT_DOMAIN_IDS).toContain(cls.basicAttackDomain);
      expect(cls.battleSkills).toHaveLength(3);
      for (const skill of cls.battleSkills) {
        expect(COMBAT_DOMAIN_IDS).toContain(skill.domain);
        expect(skill.vfxTag.startsWith('skill_')).toBe(true);
      }
    }
  });

  it('applies domain weakness (+45%), resistance (-35%), and break bonus cleanly', () => {
    const snap = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
    });
    const cairn = makeEnemy({ archetypeId: 'garde_cairn' }); // weak: ecume, voile; resist: granit, foyer

    expect(getEnemyDomainAffinity('garde_cairn', 'ecume')).toBe('weak');
    expect(getEnemyDomainAffinity('garde_cairn', 'granit')).toBe('resist');
    expect(getEnemyDomainAffinity('garde_cairn', 'tempete')).toBe('neutral');

    const weakHit = computeScaledDamageToEnemy(snap, cairn, 100, false, { domain: 'ecume' });
    const neutralHit = computeScaledDamageToEnemy(snap, cairn, 100, false, { domain: 'tempete' });
    const resistHit = computeScaledDamageToEnemy(snap, cairn, 100, false, { domain: 'granit' });

    expect(weakHit.domainAffinity).toBe('weak');
    expect(weakHit.finalDamage).toBe(145);
    expect(neutralHit.finalDamage).toBe(100);
    expect(resistHit.domainAffinity).toBe('resist');
    expect(resistHit.finalDamage).toBe(65);

    const weakBreak = computeScaledBreakToEnemy(snap, cairn, 40, 1.0, 'ecume');
    const neutralBreak = computeScaledBreakToEnemy(snap, cairn, 40, 1.0, 'tempete');
    expect(weakBreak.finalBreak).toBe(50); // +25%
    expect(neutralBreak.finalBreak).toBe(40);
  });

  it('triggers all 4 Breton elemental reactions (Fracassement, Arc d’Iroise, Purification, Détonation)', () => {
    const frac = evaluateElementalReaction('granit', [{ id: 'trempe', turns: 2 }]);
    expect(frac?.id).toBe('fracassement');
    expect(frac?.consumeStatus).toBe('trempe');
    expect(frac?.vfxId).toBe('reaction_fracassement');
    expect(frac?.aoeSplashRatio).toBeGreaterThan(0);

    const arc = evaluateElementalReaction('tempete', [{ id: 'trempe', turns: 2 }]);
    expect(arc?.id).toBe('arc_iroise');
    expect(arc?.consumeStatus).toBe('trempe');
    expect(arc?.vfxId).toBe('reaction_arc_iroise');
    expect(arc?.aoeSplashRatio).toBeGreaterThan(0.4);

    const purif = evaluateElementalReaction('foyer', [{ id: 'marque_annwn', turns: 2 }]);
    expect(purif?.id).toBe('purification');
    expect(purif?.consumeStatus).toBe('marque_annwn');
    expect(purif?.healHeroPct).toBeGreaterThan(0);
    expect(purif?.vfxId).toBe('reaction_purification');

    const det = evaluateElementalReaction('voile', [{ id: 'marque_annwn', turns: 2 }]);
    expect(det?.id).toBe('detonation_annwn');
    expect(det?.consumeStatus).toBe('marque_annwn');
    expect(det?.bonusBreak).toBeGreaterThanOrEqual(30);
    expect(det?.vfxId).toBe('reaction_detonation_annwn');

    expect(evaluateElementalReaction('ecume', [{ id: 'fissure', turns: 2 }])).toBeNull();

    // Reaction bonus damage & break flow through computeScaledDamageToEnemy
    const snap = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
    });
    const wetEnemy = {
      ...makeEnemy(),
      statuses: [{ id: 'trempe' as const, turns: 2 }],
    };
    const res = computeScaledDamageToEnemy(snap, wetEnemy, 100, false, {
      domain: 'granit',
    });
    expect(res.reaction?.id).toBe('fracassement');
    expect(res.finalDamage).toBe(135);
    expect(res.extraBreakFromMark).toBe(frac?.bonusBreak);
  });

  it('applies extended statuses (fissure, trempe+tempete, marque_annwn, effroi, etourdi, brulure_foyer, silence)', () => {
    const snap = buildHeroCombatSnapshot({
      classId: 'barde-tisseur',
      rank: 1,
      hp: 100,
      maxHp: 100,
    });

    const fissured = { ...makeEnemy(), statuses: [{ id: 'fissure' as const, turns: 2 }] };
    expect(computeScaledDamageToEnemy(snap, fissured, 100, false).finalDamage).toBe(120);

    const wetStorm = { ...makeEnemy(), statuses: [{ id: 'trempe' as const, turns: 2 }] };
    const stormRes = computeScaledDamageToEnemy(snap, wetStorm, 100, false, {
      domain: 'tempete',
      ignoreReaction: true,
    });
    expect(stormRes.finalDamage).toBe(125);

    const markedAnnwn = { ...makeEnemy(), statuses: [{ id: 'marque_annwn' as const, turns: 2 }] };
    expect(
      computeScaledDamageToEnemy(snap, markedAnnwn, 100, false, { ignoreReaction: true }).finalDamage
    ).toBe(140);

    // Effroi & Étourdi reduce incoming enemy damage by 20% each
    const baseHit = computeIncomingEnemyDamage(snap, {
      enemyDamagePerBeat: 25,
      enemyBolsteredTurns: 0,
      attackKind: 'parryable',
    });
    const fearedHit = computeIncomingEnemyDamage(snap, {
      enemyDamagePerBeat: 25,
      enemyBolsteredTurns: 0,
      attackKind: 'parryable',
      enemyStatuses: [{ id: 'effroi', turns: 2 }],
    });
    const stunnedFearedHit = computeIncomingEnemyDamage(snap, {
      enemyDamagePerBeat: 25,
      enemyBolsteredTurns: 0,
      attackKind: 'parryable',
      enemyStatuses: [
        { id: 'effroi', turns: 2 },
        { id: 'etourdi', turns: 1 },
      ],
    });
    expect(fearedHit.rawDamage).toBe(20); // 25 * 0.8
    expect(stunnedFearedHit.rawDamage).toBe(16); // 25 * 0.64
    expect(baseHit.rawDamage).toBe(25);

    // Turn ticks for burn, salt, silence, and list add/remove
    let list = applyStatusToList([], 'brulure_foyer', 2, 'foyer');
    list = applyStatusToList(list, 'silence', 1, 'tempete');
    const tick = computeEnemyStatusTurnTick({ hp: 120, maxHp: 120, statuses: list });
    expect(tick.burnDamage).toBeGreaterThanOrEqual(8);
    expect(tick.silenced).toBe(true);
    expect(tick.nextStatuses.map((s) => s.id)).toEqual(['brulure_foyer']);
    expect(removeStatusFromList(list, 'silence').map((s) => s.id)).toEqual(['brulure_foyer']);
  });
});

describe('Phase 1.1: 4 Classes × 3 Postures & Phase 2 Snapshot Attributes/Level/Equipment', () => {
  it('defines 3 unique postures per class (12 total) and applies posture mechanics cleanly', () => {
    expect(Object.keys(POSTURE_BY_ID)).toHaveLength(12);
    for (const cls of CLASS_LIST) {
      const postures = getPosturesForClass(cls.id);
      expect(postures).toHaveLength(3);
      expect(getDefaultPostureForClass(cls.id)).toBe(postures[0]);
      expect(getPostureDef(postures[1].id, cls.id)).toBe(postures[1]);
      expect(postures.some((p) => p.canInterruptCyan)).toBe(true);
    }

    // Cadence de Gwerz reduces skill AP cost by 1 (min 1)
    const gwerz = CHARACTER_CLASSES['barde-tisseur'].battleSkills[0]; // apCost 2
    const requiem = CHARACTER_CLASSES['barde-tisseur'].battleSkills[2]; // apCost 3
    expect(getEffectiveSkillApCost(gwerz, 'accord_solaire')).toBe(2);
    expect(getEffectiveSkillApCost(gwerz, 'cadence_gwerz')).toBe(1);
    expect(getEffectiveSkillApCost(requiem, 'cadence_gwerz')).toBe(2);

    // Rempart de Granit vs Masse des Alignements vs Veille Oghamique
    const rempartSnap = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
      postureId: 'rempart_granit',
      postureBonuses: CLASS_POSTURES['garde-menhir'][0].bonuses,
    });
    const masseSnap = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
      postureId: 'masse_alignements',
      postureBonuses: CLASS_POSTURES['garde-menhir'][1].bonuses,
    });
    const oghamSnap = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
      postureId: 'veille_oghamique',
      postureBonuses: CLASS_POSTURES['garde-menhir'][2].bonuses,
    });

    expect(getPostureParryShieldGain(rempartSnap)).toBe(16);
    expect(getPostureParryApBonus(oghamSnap)).toBe(1);
    expect(canPostureInterruptCyan(oghamSnap)).toBe(true);
    expect(computeGraniteShieldGain(1, 'rempart_granit')).toBeGreaterThan(
      computeGraniteShieldGain(1, 'masse_alignements')
    );

    const dummy = makeEnemy();
    const dMasse = computeScaledDamageToEnemy(masseSnap, dummy, 100, false);
    const dRempart = computeScaledDamageToEnemy(rempartSnap, dummy, 100, false);
    expect(dMasse.finalDamage).toBe(130);
    expect(dRempart.finalDamage).toBe(95);

    const incomingMasse = computeIncomingEnemyDamage(masseSnap, {
      enemyDamagePerBeat: 20,
      enemyBolsteredTurns: 0,
      attackKind: 'parryable',
    });
    const incomingRempart = computeIncomingEnemyDamage(rempartSnap, {
      enemyDamagePerBeat: 20,
      enemyBolsteredTurns: 0,
      attackKind: 'parryable',
    });
    expect(incomingMasse.rawDamage).toBeGreaterThan(incomingRempart.rawDamage);

    // Assaut d'Abordage bonus vs wet/broken & Garde de Caboteur dodge riposte
    const abordageSnap = buildHeroCombatSnapshot({
      classId: 'passeur-ecume',
      rank: 1,
      hp: 115,
      maxHp: 115,
      postureId: 'assaut_abordage',
      postureBonuses: POSTURE_BY_ID.assaut_abordage.bonuses,
    });
    const dryDmg = computeScaledDamageToEnemy(abordageSnap, dummy, 100, false);
    const wetDmg = computeScaledDamageToEnemy(
      abordageSnap,
      { ...dummy, statuses: [{ id: 'trempe', turns: 2 }] },
      100,
      false
    );
    expect(wetDmg.finalDamage).toBeGreaterThan(dryDmg.finalDamage);

    const caboteurSnap = buildHeroCombatSnapshot({
      classId: 'passeur-ecume',
      rank: 1,
      hp: 115,
      maxHp: 115,
      postureId: 'garde_caboteur',
      postureBonuses: POSTURE_BY_ID.garde_caboteur.bonuses,
    });
    const riposte = computeDodgeRiposte(caboteurSnap, dummy);
    expect(riposte.triggered).toBe(true);
    expect(riposte.domain).toBe('ecume');
    expect(riposte.damage?.finalDamage).toBeGreaterThan(0);

    // Miroir du Voile scales with veilPressure and missing HP
    const miroirCalm = buildHeroCombatSnapshot({
      classId: 'ombrier-yeun',
      rank: 1,
      hp: 105,
      maxHp: 105,
      veilPressure: 0,
      postureId: 'miroir_voile',
    });
    const miroirDesperate = buildHeroCombatSnapshot({
      classId: 'ombrier-yeun',
      rank: 1,
      hp: 30,
      maxHp: 105,
      veilPressure: 90,
      postureId: 'miroir_voile',
    });
    expect(getPostureVeilBurstMultiplier(miroirDesperate)).toBeGreaterThan(
      getPostureVeilBurstMultiplier(miroirCalm)
    );
    expect(getPostureVeilBurstMultiplier(miroirDesperate)).toBeCloseTo(1.45, 5);
  });

  it('consumes Phase 2 attributes (trempe, vivacite, arcane), level, equipmentBonuses, domainAffinities, and passiveIds', () => {
    const base = buildHeroCombatSnapshot({
      classId: 'barde-tisseur',
      rank: 2,
      hp: 110,
      maxHp: 110,
    });
    const invested = buildHeroCombatSnapshot({
      classId: 'barde-tisseur',
      rank: 2,
      level: 14,
      hp: 110,
      maxHp: 110,
      attributes: { trempe: 10, vivacite: 12, arcane: 15 },
      equipmentBonuses: {
        atkBonus: 12,
        atkMultiplierBonus: 0.15,
        breakBonus: 8,
        defenseBonus: 4,
        critDamageBonus: 0.2,
      },
      domainAffinities: { foyer: 1.3 },
      passiveIds: ['cantique_ardent'],
    });

    expect(computeSnapshotLevelMultiplier(base)).toBe(1.0);
    expect(computeSnapshotLevelMultiplier(invested)).toBeCloseTo(1.3, 5);
    expect(computeAttributeDamageMultiplier(invested, 'granit')).toBeCloseTo(1.15, 5);
    expect(computeAttributeDamageMultiplier(invested, 'foyer', true)).toBeCloseTo(1.225, 5);
    expect(computeAttributeBreakMultiplier(invested)).toBeCloseTo(1.12, 5);
    expect(hasSnapshotPassive(invested, 'cantique_ardent')).toBe(true);

    const enemy = makeEnemy();
    const dBase = computeScaledDamageToEnemy(base, enemy, 80, true, {
      domain: 'foyer',
      isSkill: true,
    });
    const dInvested = computeScaledDamageToEnemy(invested, enemy, 80, true, {
      domain: 'foyer',
      isSkill: true,
    });
    expect(dInvested.finalDamage).toBeGreaterThan(dBase.finalDamage * 2);

    // Trempe reinforces guard mitigation
    const guardBase = computeIncomingEnemyDamage(
      { ...base, guardActive: true },
      { enemyDamagePerBeat: 30, enemyBolsteredTurns: 0, attackKind: 'parryable' }
    );
    const guardInvested = computeIncomingEnemyDamage(
      { ...invested, guardActive: true },
      { enemyDamagePerBeat: 30, enemyBolsteredTurns: 0, attackKind: 'parryable' }
    );
    expect(guardInvested.guardFactor).toBeLessThan(guardBase.guardFactor);
    expect(guardInvested.hpDamage).toBeLessThan(guardBase.hpDamage);
  });
});

describe('Phase 1.2: Ship Actions Scaling & State Machine Guards', () => {
  it('scales ship actions with Havre upgrades and evaluates Deck Joust eligibility', () => {
    expect(SHIP_ACTION_LIST).toHaveLength(4);
    expect(createInitialShipCooldowns()).toEqual({
      harpon_proue: 0,
      fanal_antivoile: 0,
      manoeuvre_barre: 0,
      joute_pont: 0,
    });

    const baseHarpon = getShipActionStats('harpon_proue', {});
    const oakHarpon = getShipActionStats('harpon_proue', { oakHull: true });
    expect(oakHarpon.damage).toBeGreaterThan(baseHarpon.damage);
    expect(oakHarpon.breakPower).toBeGreaterThan(baseHarpon.breakPower);
    expect(oakHarpon.cooldown).toBeLessThan(baseHarpon.cooldown);

    const baseFanal = getShipActionStats('fanal_antivoile', {});
    const fullFanal = getShipActionStats('fanal_antivoile', {
      prowLantern: true,
      lighthouseLit: true,
    });
    expect(fullFanal.clearsSeaFog).toBe(true);
    expect(fullFanal.revealsWeaknesses).toBe(true);
    expect(fullFanal.damage).toBeGreaterThan(baseFanal.damage);
    expect(fullFanal.cooldown).toBeLessThan(baseFanal.cooldown);

    const baseBarre = getShipActionStats('manoeuvre_barre', {});
    const stormBarre = getShipActionStats('manoeuvre_barre', {
      stormOars: true,
      oakHull: true,
    });
    expect(stormBarre.grantsHelmEvasion).toBe(true);
    expect(stormBarre.apBonus).toBe(1);
    expect(stormBarre.shieldGain).toBeGreaterThan(baseBarre.shieldGain);
    expect(stormBarre.cooldown).toBeLessThan(baseBarre.cooldown);

    expect(
      isDeckJoustEligible('sea_guardian', [makeEnemy({ archetypeId: 'hurleur_voile' })])
    ).toBe(true);
    expect(
      isDeckJoustEligible('wayside', [makeEnemy({ archetypeId: 'garde_cairn' })])
    ).toBe(false);
    expect(isDeckJoustEligible('sea_guardian', [makeEnemy({ alive: false })])).toBe(false);

    // State machine guards
    expect(canSwitchPosture('BATTLE_25D', true, 'PLAYER_MENU', false)).toBe(true);
    expect(canSwitchPosture('BATTLE_25D', true, 'PLAYER_MENU', true)).toBe(false);
    expect(canUseShipAction('BATTLE_25D', true, 'PLAYER_MENU', 'sea_battle', 0, 2, 0)).toBe(true);
    expect(canUseShipAction('BATTLE_25D', true, 'PLAYER_MENU', 'dolmen_combat', 0, 2, 0)).toBe(false);
    expect(canUseShipAction('BATTLE_25D', true, 'PLAYER_MENU', 'sea_battle', 2, 2, 0)).toBe(false);
  });
});

describe('Phase 1.1: Enriched Enemy AI (Cyan Telegraphs, Synergies, Silence & Boss Phase 2)', () => {
  it('plans ally_heal when an ally is wounded, charged_spell on Cyan cadence, and blocks both under Silence', () => {
    const hurleur = makeEnemy({
      id: 'h1',
      archetypeId: 'hurleur_voile',
      hp: 80,
      maxHp: 80,
      synergyCooldown: 0,
      slotIndex: 0,
    });
    const woundedAlly = makeEnemy({
      id: 'c1',
      archetypeId: 'garde_cairn',
      hp: 40,
      maxHp: 100,
      slotIndex: 1,
    });

    expect(pickHealTargetIndex([hurleur, woundedAlly], 0)).toBe(1);
    const healedPlan = planNextTurnEnemyIntents([hurleur, woundedAlly], 2, 1, 'wayside');
    expect(healedPlan[0].intentKind).toBe('ally_heal');

    // Healthy allies on turn 3 -> Hurleur channels Cyan charged_spell
    const healthyAlly = makeEnemy({
      id: 'c2',
      archetypeId: 'garde_cairn',
      hp: 100,
      maxHp: 100,
      slotIndex: 1,
    });
    const chargePlan = planNextTurnEnemyIntents([hurleur, healthyAlly], 3, 1, 'wayside');
    expect(chargePlan[0].intentKind).toBe('charged_spell');
    expect(chargePlan[0].interruptible).toBe(true);
    expect(chargePlan[0].chargingSpellTurns).toBe(1);

    // Next turn: unleashes charged spell with Cyan counter_spell telegraph!
    const unleashPlan = planNextTurnEnemyIntents(chargePlan, 4, 1, 'wayside');
    expect(unleashPlan[0].intentKind).toBe('attack');
    expect(unleashPlan[0].interruptible).toBe(true);
    const resolvedSpell = resolveEnemyIntentDef(unleashPlan[0], 4, 1, 'wayside');
    expect(resolvedSpell.beatKinds).toEqual(['counter_spell']);

    // Silence blocks ally_heal, chant_bolster, and cancels charged_spell
    const silencedHurleur = {
      ...chargePlan[0],
      statuses: [{ id: 'silence' as const, turns: 2 }],
    };
    const silencedPlan = planNextTurnEnemyIntents([silencedHurleur, woundedAlly], 4, 1, 'wayside');
    expect(silencedPlan[0].intentKind).toBe('attack');
    expect(silencedPlan[0].chargingSpellTurns).toBe(0);
  });

  it('includes Cyan counter_spell patterns, Étourdi beat reduction, and Boss Phase 2 environment shifts', () => {
    expect(HURLEUR_INTENTS.some((i) => i.beatKinds.includes('counter_spell'))).toBe(true);
    expect(BOSS_PHASE2_INTENTS.some((i) => i.beatKinds.includes('counter_spell'))).toBe(true);

    // Étourdi reduces a 2-beat enemy attack down to 1 beat
    const stunnedLame = makeEnemy({
      archetypeId: 'lame_brume',
      intentName: 'Entaille de Brume',
      statuses: [{ id: 'etourdi', turns: 1 }],
    });
    const stunnedDef = resolveEnemyIntentDef(stunnedLame, 1, 1, 'wayside');
    expect(stunnedDef.beats).toBe(1);

    // Boss charged spell & Phase 2 arena/weather shift
    const bossSpell = getChargedSpellForEnemy({ isBoss: true, archetypeId: 'boss_sonneur_ys' }, 'boss');
    expect(bossSpell.name).toBe('Marée des Abysses');
    expect(bossSpell.vfxId).toBe('boss_maree_abysses');

    const landShift = getBossPhaseTwoEnvironmentShift('dolmen_combat');
    const seaShift = getBossPhaseTwoEnvironmentShift('sea_battle');
    expect(landShift.weatherId).toBe('grain');
    expect(seaShift.weatherId).toBe('grain');
    expect(seaShift.sprayIntensity).toBeGreaterThan(landShift.sprayIntensity);

    // Uninterrupted counter_spell hits harder than a normal strike
    const snap = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
    });
    const normalHit = computeIncomingEnemyDamage(snap, {
      enemyDamagePerBeat: 20,
      enemyBolsteredTurns: 0,
      attackKind: 'parryable',
    });
    const cyanHit = computeIncomingEnemyDamage(snap, {
      enemyDamagePerBeat: 20,
      enemyBolsteredTurns: 0,
      attackKind: 'counter_spell',
    });
    expect(cyanHit.rawDamage).toBeGreaterThan(normalHit.rawDamage);

    // Silenced fallback always yields a physical non-counter_spell attack with damage > 0
    const hurleurFallback = getSilencedFallbackIntent(
      { isBoss: false, slotIndex: 0, archetypeId: 'hurleur_voile' },
      1,
      'wayside'
    );
    expect(hurleurFallback.damage).toBeGreaterThan(0);
    expect(hurleurFallback.beatKinds).not.toContain('counter_spell');

    const bossFallback = getSilencedFallbackIntent(
      { isBoss: true, slotIndex: 0, archetypeId: 'boss_sonneur_ys' },
      2,
      'boss'
    );
    expect(bossFallback.damage).toBeGreaterThan(0);
    expect(bossFallback.beatKinds).not.toContain('counter_spell');
  });

  it('handles Silence on charged/chant enemies, marque_annwn expiry, tactical_auto window snap, and Phase 3 DeckJoustHandler exit cleanly', async () => {
    const { useGameStore } = await import('../../../state/gameStore');
    const { registerDeckJoustHandler } = await import('../../../state/slices/battleSlice');
    const { battleController } = await import('../battleController');

    const advanceIntro = () => {
      for (let i = 0; i < 12; i++) battleController.tickBattle(0.05);
    };

    // 1. Silence on an enemy unleashing a charged spell + expiring marque_annwn
    useGameStore.getState().startNewExpedition('barde-tisseur');
    useGameStore.getState().startBattle('wayside', 'skirmish_dolmen');
    advanceIntro(); // INTRO -> PLAYER_MENU

    const baseEnemies = useGameStore.getState().battle.enemies;
    useGameStore.getState().setBattleState({
      enemies: [
        {
          ...baseEnemies[0],
          archetypeId: 'hurleur_voile',
          intentKind: 'attack',
          intentName: 'Glas Runique',
          chargingSpellName: 'Glas Runique',
          chargingSpellTurns: 0,
          interruptible: true,
          damagePerBeat: 32,
          markedByVeil: true,
          statuses: [
            { id: 'silence', turns: 1 },
            { id: 'marque_annwn', turns: 1 },
          ],
        },
      ],
    });

    battleController.chooseGuardFocus();
    for (let i = 0; i < 10; i++) battleController.tickBattle(0.05);

    const afterSilence = useGameStore.getState().battle;
    const silencedEnemy = afterSilence.enemies[0];
    expect(silencedEnemy.markedByVeil).toBe(false);
    expect(silencedEnemy.chargingSpellName).toBeNull();
    expect(silencedEnemy.intentName).not.toBe('Glas Runique');
    expect(silencedEnemy.damagePerBeat).toBeGreaterThan(0);
    expect(afterSilence.floatingPopups.some((p) => p.text === 'SILENCE !')).toBe(true);
    expect(afterSilence.callout?.text).toContain('SILENCE');

    // 2. Tactical Auto on Boss P2 Annwn feint snaps cleanly inside parry/dodge/interrupt window
    useGameStore.getState().setDifficulty('annwn');
    useGameStore.getState().startBattle('boss');
    battleController.setAccessibilityMode('tactical_auto');
    advanceIntro(); // INTRO -> PLAYER_MENU
    useGameStore.getState().setBattleState({
      bossPhase: 2,
      guardActive: true,
      enemies: [
        {
          ...useGameStore.getState().battle.enemies[0],
          intentKind: 'attack',
          intentName: 'Onde du Glas Écarlate',
          intentBeats: 2,
          damagePerBeat: 25,
        },
      ],
    });
    const hpBeforeAuto = useGameStore.getState().hp;
    battleController.chooseGuardFocus();
    for (let i = 0; i < 160; i++) {
      battleController.tickBattle(0.05);
      if (useGameStore.getState().battle.turnNumber >= 2) break;
    }
    expect(useGameStore.getState().battle.turnNumber).toBeGreaterThanOrEqual(2);
    expect(useGameStore.getState().hp).toBe(hpBeforeAuto);

    // 3. Phase 3 DeckJoustHandler exiting battle does not get clobbered by resolvePlayerImpact or PLAYER_ANIM
    useGameStore.getState().startBattle('sea_guardian');
    advanceIntro(); // INTRO -> PLAYER_MENU
    registerDeckJoustHandler(() => {
      useGameStore.getState().endBattle(true);
      return true;
    });
    try {
      const started = battleController.chooseShipAction('joute_pont');
      expect(started).toBe(true);
      for (let i = 0; i < 30; i++) battleController.tickBattle(0.05);
      const afterJoust = useGameStore.getState();
      expect(afterJoust.battle.active).toBe(false);
      expect(afterJoust.mode).not.toBe('BATTLE_25D');
      expect(afterJoust.battle.enemies).toHaveLength(0);
    } finally {
      registerDeckJoustHandler(null);
      battleController.setAccessibilityMode('standard');
    }
  });
});



