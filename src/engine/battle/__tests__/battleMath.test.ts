import { describe, expect, it } from 'vitest';
import { CHARACTER_CLASSES } from '../../../config/classes';
import {
  buildHeroCombatSnapshot,
  hasSnapshotClassMastery,
} from '../../../config/combatSnapshot';
import {
  CLASS_MASTERY_UNLOCK_RANK,
  isClassMasteryUnlocked,
} from '../../../config/progression';
import type { BattleEnemyState } from '../../../state/gameStore';
import {
  computeBasicAttackRaw,
  computeBrulureSelDot,
  computeCidreHealAmount,
  computeCounterAttack,
  computeGraniteShieldGain,
  computeIncomingEnemyDamage,
  computeLanternHealAmount,
  computeScaledBreakToEnemy,
  computeScaledDamageToEnemy,
  computeSkillBasePower,
  computeSkillExtraTargetMultiplier,
  computeSkillQteMultiplier,
  computeSkillRawBreak,
  computeSoothingBalladEffect,
  computeThresholdHarvestSiphon,
  computeTurnApRegen,
  getBardeSkillMasteryBonus,
  getGardeCounterMasteryMultiplier,
  getPerfectDodgeApBonus,
  getPerfectParryMasteryShield,
  getVeilMarkBonus,
} from '../battleMath';
import {
  canTransitionBattlePhase,
  getLivingTargetIndex,
} from '../battleStateMachine';
import {
  findBossPhaseTwoTriggerIndex,
  isLameBrumeChainActive,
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
