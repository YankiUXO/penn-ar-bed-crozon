import type { BattleSkillDef } from '../../config/classes';
import {
  CLASS_MASTERY_UNLOCK_RANK,
  type HeroCombatSnapshot,
  hasSnapshotClassMastery,
  hasSnapshotRelic,
  isColdAfflictionUncountered,
} from '../../config/combatSnapshot';
import type { ConsumableId } from '../../config/consumables';
import { getDifficultyConfig } from '../../config/difficulty';
import { XP_REWARDS, computeRankFromXp } from '../../config/progression';
import { SEA_GUARDIAN_BUOY } from '../../config/seaEvents';
import { type EncounterSiteId, getEncounterSiteById } from '../../config/worldContract';
import type {
  BattleAttackKind,
  BattleEncounterKind,
  BattleEnemyState,
  BattleVictoryRewards,
} from '../../state/gameStore';

// ============================================================================
// PURE BATTLE MATH (Damage, Break/Brisure, Masteries, Relics, Afflictions)
// ZERO Zustand store imports — consumes `HeroCombatSnapshot` and pure values.
// ============================================================================

export const MENHIR_BREAK_SHOCKWAVE_DAMAGE = 28;
export const ECHO_SAINT_MICHEL_BOSS_BREAK = 65;
export const GARDE_MENHIR_PARRY_SHIELD = 18;
export const BARDE_MASTERY_SHIELD_GAIN = 14;
export const OMBRIER_MASTERY_EXTRA_BREAK = 18;

export interface EnemyTargetMathView {
  hp: number;
  maxHp: number;
  breakGauge: number;
  maxBreak: number;
  broken: boolean;
  markedByVeil: boolean;
  armorKind?: 'carapace_quartz' | 'voile_airain' | null;
  armorActive?: boolean;
  shieldHp: number;
}

// ---- Class Mastery Helpers (unlocked at CLASS_MASTERY_UNLOCK_RANK = 5) ----

export function getPerfectParryMasteryShield(
  snapshot: Pick<HeroCombatSnapshot, 'classId' | 'rank' | 'masteryUnlocked'>
): number {
  return hasSnapshotClassMastery(snapshot, 'garde-menhir')
    ? GARDE_MENHIR_PARRY_SHIELD
    : 0;
}

export function getGardeCounterMasteryMultiplier(
  snapshot: Pick<HeroCombatSnapshot, 'classId' | 'rank' | 'masteryUnlocked'>
): number {
  return hasSnapshotClassMastery(snapshot, 'garde-menhir') ? 1.3 : 1.0;
}

export function getPerfectDodgeApBonus(
  snapshot: Pick<
    HeroCombatSnapshot,
    'classId' | 'rank' | 'masteryUnlocked' | 'relics'
  >
): number {
  const fromRelic = hasSnapshotRelic(snapshot, 'goutte_annwn') ? 1 : 0;
  const fromMastery = hasSnapshotClassMastery(snapshot, 'passeur-ecume')
    ? 1
    : 0;
  return fromRelic + fromMastery;
}

export function getBardeSkillMasteryBonus(
  snapshot: Pick<
    HeroCombatSnapshot,
    'classId' | 'rank' | 'masteryUnlocked' | 'maxHp'
  >
): { healAmount: number; shieldGain: number } {
  if (!hasSnapshotClassMastery(snapshot, 'barde-tisseur')) {
    return { healAmount: 0, shieldGain: 0 };
  }
  return {
    healAmount: Math.round(snapshot.maxHp * 0.1),
    shieldGain: BARDE_MASTERY_SHIELD_GAIN,
  };
}

export function getVeilMarkBonus(
  snapshot: Pick<HeroCombatSnapshot, 'classId' | 'rank' | 'masteryUnlocked'>
): { damageMultiplier: number; extraBreak: number; pctLabel: '+75%' | '+50%' } {
  if (hasSnapshotClassMastery(snapshot, 'ombrier-yeun')) {
    return {
      damageMultiplier: 1.75,
      extraBreak: OMBRIER_MASTERY_EXTRA_BREAK,
      pctLabel: '+75%',
    };
  }
  return {
    damageMultiplier: 1.5,
    extraBreak: 0,
    pctLabel: '+50%',
  };
}

// ---- Basic Attack, Skill & Counter-Attack Raw Power ----

export function computeBasicAttackRaw(
  snapshot: Pick<
    HeroCombatSnapshot,
    'lightDamage' | 'weaponAtkBonus' | 'weaponBreakBonus' | 'equipmentBonuses'
  >,
  isPerfect: boolean,
  isGood: boolean
): { rawDamage: number; rawBreak: number; qteMultiplier: number } {
  const qteMultiplier = isPerfect ? 1.45 : isGood ? 1.15 : 0.9;
  const equipAtk = snapshot.equipmentBonuses?.atkBonus ?? 0;
  const equipBreak = snapshot.equipmentBonuses?.breakBonus ?? 0;
  const rawDamage =
    (snapshot.lightDamage + snapshot.weaponAtkBonus + equipAtk) *
    1.15 *
    qteMultiplier;
  const rawBreak =
    (isPerfect ? 34 : isGood ? 22 : 14) + snapshot.weaponBreakBonus + equipBreak;
  return { rawDamage, rawBreak, qteMultiplier };
}

export function computeSkillQteMultiplier(
  perfects: number,
  hits: number,
  totalBeats: number
): number {
  const beats = Math.max(1, totalBeats);
  return 1 + (perfects / beats) * 0.42 + ((hits - perfects) / beats) * 0.15;
}

export function computeSkillBreakScale(
  perfects: number,
  totalBeats: number
): number {
  return 1 + (perfects / Math.max(1, totalBeats)) * 0.3;
}

export function computeSkillBasePower(
  snapshot: Pick<
    HeroCombatSnapshot,
    | 'spellDamage'
    | 'heavyDamage'
    | 'weaponAtkBonus'
    | 'relics'
    | 'equipmentBonuses'
  >,
  skill: Pick<BattleSkillDef, 'damageMultiplier'>,
  perfects: number,
  hits: number,
  totalBeats: number
): { basePower: number; qteMultiplier: number; echoBonus: number } {
  const qteMultiplier = computeSkillQteMultiplier(perfects, hits, totalBeats);
  const echoBonus = hasSnapshotRelic(snapshot, 'echo_saint_michel') ? 1.25 : 1.0;
  const equipAtk = snapshot.equipmentBonuses?.atkBonus ?? 0;
  const baseStat = Math.max(snapshot.spellDamage, snapshot.heavyDamage);
  const basePower =
    (baseStat + snapshot.weaponAtkBonus + equipAtk) *
    skill.damageMultiplier *
    qteMultiplier *
    echoBonus;
  return { basePower, qteMultiplier, echoBonus };
}

export function computeSkillRawBreak(
  snapshot: Pick<HeroCombatSnapshot, 'weaponBreakBonus' | 'equipmentBonuses'>,
  skill: Pick<BattleSkillDef, 'breakPower'>,
  perfects: number,
  totalBeats: number
): number {
  const equipBreak = snapshot.equipmentBonuses?.breakBonus ?? 0;
  const breakScale = computeSkillBreakScale(perfects, totalBeats);
  return Math.round(
    (skill.breakPower + snapshot.weaponBreakBonus + equipBreak) * breakScale
  );
}

export function computeSkillExtraTargetMultiplier(
  skill: Pick<BattleSkillDef, 'effect'>,
  target: Pick<EnemyTargetMathView, 'broken' | 'armorActive'> | undefined,
  perfects: number
): number {
  if (skill.effect === 'harpoon_pierce' && perfects > 0) {
    return 1.2;
  }
  if (
    skill.effect === 'ys_requiem' &&
    Boolean(target?.broken || target?.armorActive)
  ) {
    return 1.25;
  }
  return 1.0;
}

// ---- Damage & Break Scaling Against Enemy ----

export interface EnemyDamageResult {
  finalDamage: number;
  hpDamage: number;
  shieldAbsorbed: number;
  remainingShieldHp: number;
  shieldBroken: boolean;
  extraBreakFromMark: number;
  consumedVeilMark: boolean;
}

export function computeScaledDamageToEnemy(
  snapshot: HeroCombatSnapshot,
  target: Pick<
    EnemyTargetMathView,
    'markedByVeil' | 'broken' | 'armorActive' | 'armorKind' | 'shieldHp'
  >,
  rawDamage: number,
  isCritHit: boolean,
  options?: {
    brokenMultiplier?: number;
    applyCritBonuses?: boolean;
  }
): EnemyDamageResult {
  const brokenMult = options?.brokenMultiplier ?? 1.35;
  const applyCritBonuses = options?.applyCritBonuses ?? true;
  const equipMult = 1 + (snapshot.equipmentBonuses?.atkMultiplierBonus ?? 0);
  const postureMult = snapshot.postureBonuses?.damageMult ?? 1.0;

  let dmg =
    rawDamage *
    snapshot.rankAtkMultiplier *
    snapshot.weaponAtkMultiplier *
    equipMult *
    postureMult;

  if (applyCritBonuses && isCritHit) {
    if (hasSnapshotRelic(snapshot, 'quartz_roch_ruz')) {
      dmg *= 1.2;
    }
    if (hasSnapshotClassMastery(snapshot, 'passeur-ecume')) {
      dmg *= 1.15;
    }
    if (snapshot.equipmentBonuses?.critDamageBonus) {
      dmg *= 1 + snapshot.equipmentBonuses.critDamageBonus;
    }
  }

  let extraBreakFromMark = 0;
  let consumedVeilMark = false;
  if (target.markedByVeil) {
    const veilBonus = getVeilMarkBonus(snapshot);
    dmg *= veilBonus.damageMultiplier;
    extraBreakFromMark = veilBonus.extraBreak;
    consumedVeilMark = true;
  }

  if (target.broken) {
    dmg *= brokenMult;
  }

  if (target.armorActive) {
    if (target.armorKind === 'carapace_quartz') {
      dmg *= hasSnapshotRelic(snapshot, 'ecaille_pen_hir') ? 0.72 : 0.55;
    } else if (target.armorKind === 'voile_airain') {
      dmg *= snapshot.relics.length >= 4 ? 0.8 : 0.6;
    }
  }

  const finalDamage = Math.max(1, Math.round(dmg));
  const shieldAbsorbed =
    target.shieldHp > 0 ? Math.min(target.shieldHp, finalDamage) : 0;
  const hpDamage = finalDamage - shieldAbsorbed;
  const remainingShieldHp = Math.max(0, target.shieldHp - shieldAbsorbed);
  const shieldBroken = target.shieldHp > 0 && remainingShieldHp <= 0;

  return {
    finalDamage,
    hpDamage,
    shieldAbsorbed,
    remainingShieldHp,
    shieldBroken,
    extraBreakFromMark,
    consumedVeilMark,
  };
}

export interface EnemyBreakResult {
  finalBreak: number;
  nextBreakGauge: number;
  willBreak: boolean;
}

export function computeScaledBreakToEnemy(
  snapshot: Pick<
    HeroCombatSnapshot,
    'rankAtkMultiplier' | 'breakBonusPct' | 'relics' | 'postureBonuses'
  >,
  target: Pick<
    EnemyTargetMathView,
    'breakGauge' | 'maxBreak' | 'broken' | 'armorActive'
  >,
  breakGain: number,
  extraMultiplier = 1.0
): EnemyBreakResult {
  if (target.broken || breakGain <= 0) {
    return {
      finalBreak: 0,
      nextBreakGauge: target.breakGauge,
      willBreak: false,
    };
  }

  const roastBreakMult = 1 + Math.max(0, snapshot.breakBonusPct) / 100;
  const postureBreakMult = snapshot.postureBonuses?.breakMult ?? 1.0;
  let scaledBreak =
    breakGain *
    snapshot.rankAtkMultiplier *
    roastBreakMult *
    extraMultiplier *
    postureBreakMult;

  if (hasSnapshotRelic(snapshot, 'ecaille_pen_hir')) {
    scaledBreak *= target.armorActive ? 1.25 : 1.18;
  }

  const finalBreak = Math.max(1, Math.round(scaledBreak));
  const nextBreakGauge = Math.min(target.maxBreak, target.breakGauge + finalBreak);
  const willBreak = nextBreakGauge >= target.maxBreak;

  return { finalBreak, nextBreakGauge, willBreak };
}

export interface CounterAttackCalculation {
  damage: EnemyDamageResult;
  breakResult: EnemyBreakResult;
  medaillonHealAmount: number;
  masteryMultiplier: number;
  graniteBoost: number;
}

export function computeCounterAttack(
  snapshot: HeroCombatSnapshot,
  target: EnemyTargetMathView
): CounterAttackCalculation {
  const graniteBoost = snapshot.counterBonusActive ? 1.35 : 1.0;
  const masteryMultiplier = getGardeCounterMasteryMultiplier(snapshot);
  const equipAtk = snapshot.equipmentBonuses?.atkBonus ?? 0;
  const equipBreak = snapshot.equipmentBonuses?.breakBonus ?? 0;

  const rawDamage =
    (snapshot.heavyDamage + snapshot.weaponAtkBonus + equipAtk) *
    1.85 *
    graniteBoost *
    masteryMultiplier;

  const damage = computeScaledDamageToEnemy(snapshot, target, rawDamage, false, {
    brokenMultiplier: 1.3,
    applyCritBonuses: false,
  });

  const rawBreak =
    50 + damage.extraBreakFromMark + snapshot.weaponBreakBonus + equipBreak;
  const breakResult = computeScaledBreakToEnemy(
    snapshot,
    target,
    rawBreak,
    masteryMultiplier
  );

  const medaillonHealAmount = hasSnapshotRelic(
    snapshot,
    'medaillon_sainte_marine'
  )
    ? Math.round(snapshot.maxHp * 0.15)
    : 0;

  return {
    damage,
    breakResult,
    medaillonHealAmount,
    masteryMultiplier,
    graniteBoost,
  };
}

// ---- Healing, Shields & Utility ----

export function computeLanternHealAmount(
  snapshot: Pick<HeroCombatSnapshot, 'maxHp'>
): number {
  return Math.round(snapshot.maxHp * 0.38);
}

export function computeCidreHealAmount(
  snapshot: Pick<HeroCombatSnapshot, 'maxHp'>
): number {
  return Math.round(snapshot.maxHp * 0.45);
}

export function computeGraniteShieldGain(perfects: number): number {
  return 40 + perfects * 18;
}

export function computeSoothingBalladEffect(
  snapshot: Pick<HeroCombatSnapshot, 'maxHp'>,
  perfects: number
): { healAmount: number; apGain: number } {
  return {
    healAmount: Math.round(snapshot.maxHp * (0.34 + perfects * 0.12)),
    apGain: 2 + perfects,
  };
}

export function computeThresholdHarvestSiphon(
  dealtDamage: number,
  wasMarked: boolean
): number {
  if (dealtDamage <= 0) return 0;
  return Math.max(4, Math.round(dealtDamage * (wasMarked ? 0.3 : 0.22)));
}

// ---- Enemy Incoming Damage, Affliction DoT & Turn AP Regen ----

export interface IncomingEnemyDamageResult {
  rawDamage: number;
  guardedDamage: number;
  guardFactor: number;
  shieldAbsorbed: number;
  hpDamage: number;
  remainingShieldHp: number;
}

export function computeIncomingEnemyDamage(
  snapshot: Pick<
    HeroCombatSnapshot,
    | 'difficulty'
    | 'guardActive'
    | 'shieldHp'
    | 'playerAfflictions'
    | 'relics'
    | 'postureBonuses'
    | 'equipmentBonuses'
  >,
  input: {
    enemyDamagePerBeat: number;
    enemyBolsteredTurns: number;
    attackKind: BattleAttackKind;
  }
): IncomingEnemyDamageResult {
  const diffCfg = getDifficultyConfig(snapshot.difficulty);
  const bolsterMult = input.enemyBolsteredTurns > 0 ? 1.2 : 1.0;
  const postureDefenseMult = snapshot.postureBonuses?.defenseMult ?? 1.0;
  const equipDefReduction = Math.max(
    0,
    snapshot.equipmentBonuses?.defenseBonus ?? 0
  );

  const rawDamage = Math.max(
    1,
    Math.round(
      Math.max(1, input.enemyDamagePerBeat - equipDefReduction) *
        bolsterMult *
        diffCfg.enemyDamageMultiplier *
        postureDefenseMult
    )
  );

  // Crimson unblockable strikes pierce normal guard (only 20% mitigation vs 50%).
  // Active `brulure_sel` weakens guard (+15% damage taken unless mitigated by relics).
  let guardFactor =
    input.attackKind === 'crimson_unblockable' ? 0.8 : 0.5;
  if (snapshot.playerAfflictions.includes('brulure_sel')) {
    const brinePenalty =
      hasSnapshotRelic(snapshot, 'tourbe_yeun') ||
      hasSnapshotRelic(snapshot, 'medaillon_sainte_marine')
        ? 0.06
        : 0.15;
    guardFactor = Math.min(0.95, guardFactor + brinePenalty);
  }

  const guardedDamage = snapshot.guardActive
    ? Math.max(1, Math.round(rawDamage * guardFactor))
    : rawDamage;

  const shieldAbsorbed =
    snapshot.shieldHp > 0 ? Math.min(snapshot.shieldHp, guardedDamage) : 0;
  const hpDamage = guardedDamage - shieldAbsorbed;
  const remainingShieldHp = Math.max(0, snapshot.shieldHp - shieldAbsorbed);

  return {
    rawDamage,
    guardedDamage,
    guardFactor,
    shieldAbsorbed,
    hpDamage,
    remainingShieldHp,
  };
}

export interface BrulureSelDotResult {
  dotTotal: number;
  shieldAbsorbed: number;
  hpDamage: number;
  remainingShieldHp: number;
}

export function computeBrulureSelDot(
  snapshot: Pick<
    HeroCombatSnapshot,
    'hp' | 'maxHp' | 'shieldHp' | 'relics' | 'playerAfflictions'
  >
): BrulureSelDotResult {
  if (!snapshot.playerAfflictions.includes('brulure_sel')) {
    return {
      dotTotal: 0,
      shieldAbsorbed: 0,
      hpDamage: 0,
      remainingShieldHp: snapshot.shieldHp,
    };
  }

  let dot = Math.max(4, Math.round(snapshot.maxHp * 0.06));
  if (hasSnapshotRelic(snapshot, 'tourbe_yeun')) dot = Math.round(dot * 0.5);
  if (hasSnapshotRelic(snapshot, 'medaillon_sainte_marine')) {
    dot = Math.round(dot * 0.5);
  }
  dot = Math.max(2, dot);

  const shieldAbsorbed =
    snapshot.shieldHp > 0 ? Math.min(snapshot.shieldHp, dot) : 0;
  const afterShield = dot - shieldAbsorbed;
  const remainingShieldHp = Math.max(0, snapshot.shieldHp - shieldAbsorbed);
  // Salt burn DoT never drops the player below 1 HP on turn start
  const hpDamage =
    afterShield > 0
      ? Math.min(Math.max(0, snapshot.hp - 1), afterShield)
      : 0;

  return {
    dotTotal: dot,
    shieldAbsorbed,
    hpDamage,
    remainingShieldHp,
  };
}

export function computeTurnApRegen(
  snapshot: Pick<HeroCombatSnapshot, 'playerAfflictions' | 'relics'>
): number {
  return isColdAfflictionUncountered(snapshot) ? 0 : 1;
}

// ---- Victory Rewards Calculation (Pure) ----

export interface VictoryRewardsInput {
  encounterKind: BattleEncounterKind;
  waysideSiteId: EncounterSiteId | null;
  xp: number;
  rank: number;
  purifiedWaysides: ReadonlyArray<string>;
  xpClaimedBounties: ReadonlyArray<string>;
  bossDefeated: boolean;
  seaGuardianCleared: boolean;
  barrowCleared: boolean;
  penHirCleared: boolean;
  yeunElezCleared: boolean;
  rochRuzCleared: boolean;
  breachCleared: boolean;
}

export function computeVictoryRewards(
  input: VictoryRewardsInput
): BattleVictoryRewards & {
  isPenHirSeal: boolean;
  waysideSiteName: string | null;
} {
  const { encounterKind, waysideSiteId } = input;
  const waysideSite = waysideSiteId
    ? getEncounterSiteById(waysideSiteId)
    : undefined;

  const isPenHirSubEncounter =
    encounterKind === 'pen_hir' &&
    Boolean(waysideSiteId && waysideSiteId !== 'pen_hir_seal');
  const isPenHirSeal =
    waysideSiteId === 'pen_hir_seal' ||
    (encounterKind === 'pen_hir' && !waysideSiteId);

  const firstClear =
    (encounterKind === 'wayside' || isPenHirSubEncounter) && waysideSiteId
      ? !input.purifiedWaysides.includes(waysideSiteId)
      : encounterKind === 'boss'
        ? !input.bossDefeated
        : encounterKind === 'sea_guardian'
          ? !input.seaGuardianCleared
          : encounterKind === 'barrow'
            ? !input.barrowCleared
            : isPenHirSeal
              ? !input.penHirCleared
              : encounterKind === 'yeun_elez'
                ? !input.yeunElezCleared
                : encounterKind === 'roch_ruz'
                  ? !input.rochRuzCleared
                  : !input.breachCleared;

  let xpGained = 0;
  let essenceYsGained = 0;
  let droppedConsumables: ConsumableId[] = [];

  if (firstClear) {
    if ((encounterKind === 'wayside' || isPenHirSubEncounter) && waysideSite) {
      xpGained = waysideSite.xpReward;
      essenceYsGained = waysideSite.essenceYs;
      droppedConsumables = [];
    } else if (encounterKind === 'boss') {
      xpGained = XP_REWARDS.bossSonneur;
      essenceYsGained = 3;
    } else if (encounterKind === 'sea_guardian') {
      xpGained = SEA_GUARDIAN_BUOY.xpReward;
      essenceYsGained = SEA_GUARDIAN_BUOY.essenceYs;
      droppedConsumables = [...SEA_GUARDIAN_BUOY.consumableRewards];
    } else if (encounterKind === 'barrow') {
      xpGained = XP_REWARDS.shrineBarrow;
      essenceYsGained = 2;
    } else if (isPenHirSeal) {
      xpGained = waysideSite?.xpReward ?? XP_REWARDS.shrinePenHir;
      essenceYsGained = waysideSite?.essenceYs ?? 2;
    } else if (encounterKind === 'yeun_elez') {
      xpGained = XP_REWARDS.shrineYeunElez;
      essenceYsGained = 2;
    } else if (encounterKind === 'roch_ruz') {
      xpGained = XP_REWARDS.shrineRochRuz;
      essenceYsGained = 2;
    } else {
      xpGained = XP_REWARDS.shrineBreach;
      essenceYsGained = 2;
    }
  }

  if (isPenHirSeal && !input.xpClaimedBounties.includes('bounty_pen_hir')) {
    xpGained += XP_REWARDS.bountyCompleted;
  } else if (
    encounterKind === 'yeun_elez' &&
    !input.xpClaimedBounties.includes('bounty_yeun_elez')
  ) {
    xpGained += XP_REWARDS.bountyCompleted;
  } else if (
    encounterKind === 'roch_ruz' &&
    !input.xpClaimedBounties.includes('bounty_roch_ruz')
  ) {
    xpGained += XP_REWARDS.bountyCompleted;
  }

  const projectedRank = computeRankFromXp(input.xp + xpGained);
  const rankedUpFrom = projectedRank > input.rank ? input.rank : null;
  const rankedUpTo = projectedRank > input.rank ? projectedRank : null;

  return {
    xpGained,
    rankedUpFrom,
    rankedUpTo,
    droppedConsumables,
    firstClear,
    essenceYsGained,
    isPenHirSeal,
    waysideSiteName: waysideSite?.name ?? null,
  };
}

export { CLASS_MASTERY_UNLOCK_RANK };
