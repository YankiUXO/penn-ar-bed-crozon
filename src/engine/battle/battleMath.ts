import {
  type BattleSkillDef,
  CHARACTER_CLASSES,
} from '../../config/classes';
import {
  type CombatDomainId,
  type CombatStatusId,
  type CombatStatusInstance,
  type DomainAffinityRelation,
  type ElementalReactionResult,
  evaluateElementalReaction,
  getDomainMultiplier,
  getEnemyDomainAffinity,
} from '../../config/combatDomains';
import {
  CLASS_MASTERY_UNLOCK_RANK,
  type HeroCombatSnapshot,
  hasSnapshotClassMastery,
  hasSnapshotRelic,
  isColdAfflictionUncountered,
} from '../../config/combatSnapshot';
import type { ConsumableId } from '../../config/consumables';
import { getDifficultyConfig } from '../../config/difficulty';
import {
  POSTURE_BY_ID,
  type PostureDef,
  type PostureId,
} from '../../config/postures';
import { XP_REWARDS, computeRankFromXp } from '../../config/progression';
import { SEA_GUARDIAN_BUOY } from '../../config/seaEvents';
import {
  type EncounterSiteId,
  type EnemyArchetypeId,
  getEncounterSiteById,
} from '../../config/worldContract';
import type {
  BattleAttackKind,
  BattleEncounterKind,
  BattleVictoryRewards,
} from '../../state/gameStore';

// ============================================================================
// PURE BATTLE MATH (Domains, Reactions, Statuses, Postures, Attributes, Break)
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
  archetypeId?: EnemyArchetypeId;
  statuses?: ReadonlyArray<CombatStatusInstance>;
}

// ---- Posture, Attribute & Snapshot Extension Helpers ----

export function resolveSnapshotPosture(
  snapshot: Pick<HeroCombatSnapshot, 'postureId'>
): PostureDef | null {
  if (!snapshot.postureId) return null;
  return snapshot.postureId in POSTURE_BY_ID
    ? POSTURE_BY_ID[snapshot.postureId as PostureId]
    : null;
}

export function getEffectiveSkillApCost(
  skill: Pick<BattleSkillDef, 'apCost'>,
  postureId?: string | null
): number {
  const posture =
    postureId && postureId in POSTURE_BY_ID
      ? POSTURE_BY_ID[postureId as PostureId]
      : null;
  const delta = posture?.apCostDelta ?? 0;
  return Math.max(1, skill.apCost + delta);
}

export function hasSnapshotPassive(
  snapshot: Pick<HeroCombatSnapshot, 'passiveIds'>,
  passiveId: string
): boolean {
  return Boolean(snapshot.passiveIds?.includes(passiveId));
}

/**
 * Extra level scaling when Phase 2 RPG level exceeds legacy rank (levels 1..30+).
 * Returns 1.0 when level === rank so Phase 0 rank-based baseline stays exact.
 */
export function computeSnapshotLevelMultiplier(
  snapshot: Pick<HeroCombatSnapshot, 'level' | 'rank'>
): number {
  const extraLevels = Math.max(0, (snapshot.level ?? snapshot.rank) - snapshot.rank);
  return 1 + extraLevels * 0.025;
}

/**
 * Computes offensive attribute multiplier from Phase 2 HeroAttributes:
 * - `trempe`: physical / Granit damage (+1.5%/pt)
 * - `arcane`: elemental skill damage (Écume / Tempête / Foyer / Voile) (+1.5%/pt)
 */
export function computeAttributeDamageMultiplier(
  snapshot: Pick<HeroCombatSnapshot, 'attributes'>,
  domain?: CombatDomainId,
  isSkill = false
): number {
  const attrs = snapshot.attributes;
  if (!attrs) return 1.0;

  if (domain === 'granit' || (!domain && !isSkill)) {
    const trempe = Math.max(0, attrs.trempe ?? 0);
    return 1 + trempe * 0.015;
  }
  if (
    domain === 'ecume' ||
    domain === 'tempete' ||
    domain === 'foyer' ||
    domain === 'voile' ||
    isSkill
  ) {
    const arcane = Math.max(0, attrs.arcane ?? 0);
    return 1 + arcane * 0.015;
  }
  return 1.0;
}

export function computeAttributeBreakMultiplier(
  snapshot: Pick<HeroCombatSnapshot, 'attributes'>
): number {
  const trempe = Math.max(0, snapshot.attributes?.trempe ?? 0);
  return 1 + trempe * 0.012;
}

export function computeAttributeCritBonus(
  snapshot: Pick<HeroCombatSnapshot, 'attributes'>
): number {
  const vivacite = Math.max(0, snapshot.attributes?.vivacite ?? 0);
  return vivacite * 0.012;
}

export function getHeroDomainAffinityBonus(
  snapshot: Pick<HeroCombatSnapshot, 'domainAffinities' | 'equipmentBonuses'>,
  domain?: CombatDomainId
): number {
  if (!domain) return 1.0;
  const direct = snapshot.domainAffinities?.[domain];
  if (typeof direct === 'number' && Number.isFinite(direct) && direct >= 0) {
    return direct;
  }
  const fromEquip = snapshot.equipmentBonuses?.domainAffinities?.[domain];
  if (typeof fromEquip === 'number' && Number.isFinite(fromEquip) && fromEquip >= 0) {
    return fromEquip;
  }
  return 1.0;
}

export function getPostureVeilBurstMultiplier(
  snapshot: Pick<HeroCombatSnapshot, 'postureId' | 'veilPressure' | 'hp' | 'maxHp'>
): number {
  const posture = resolveSnapshotPosture(snapshot);
  if (!posture?.veilBurstScaling) return 1.0;
  const veilRatio = Math.max(0, Math.min(1, snapshot.veilPressure / 100));
  const missingHpRatio = Math.max(
    0,
    Math.min(1, 1 - snapshot.hp / Math.max(1, snapshot.maxHp))
  );
  const intensity = Math.min(1, veilRatio * 0.65 + missingHpRatio * 0.65);
  return 1 + posture.veilBurstScaling * intensity;
}

export function getPostureBrokenOrWetMultiplier(
  snapshot: Pick<HeroCombatSnapshot, 'postureId'>,
  target: Pick<EnemyTargetMathView, 'broken' | 'markedByVeil' | 'statuses'>
): number {
  const posture = resolveSnapshotPosture(snapshot);
  if (!posture?.bonusDamageVsBrokenOrWet) return 1.0;
  const isWet = hasEnemyStatus(target.statuses, 'trempe');
  const isMarked =
    target.markedByVeil || hasEnemyStatus(target.statuses, 'marque_annwn');
  if (target.broken || isWet || isMarked) {
    return 1 + posture.bonusDamageVsBrokenOrWet;
  }
  return 1.0;
}

export function getPostureParryShieldGain(
  snapshot: Pick<HeroCombatSnapshot, 'postureId'>
): number {
  return resolveSnapshotPosture(snapshot)?.parryShieldGain ?? 0;
}

export function getPostureParryApBonus(
  snapshot: Pick<HeroCombatSnapshot, 'postureId'>
): number {
  return resolveSnapshotPosture(snapshot)?.parryApBonus ?? 0;
}

export function getPostureHealMultiplier(
  snapshot: Pick<HeroCombatSnapshot, 'postureId'>
): number {
  return resolveSnapshotPosture(snapshot)?.healBonusMult ?? 1.0;
}

export function canPostureInterruptCyan(
  snapshot: Pick<HeroCombatSnapshot, 'postureId'>
): boolean {
  return Boolean(resolveSnapshotPosture(snapshot)?.canInterruptCyan);
}

// ---- Enemy Status Helpers (Pure) ----

export function hasEnemyStatus(
  statuses: ReadonlyArray<CombatStatusInstance> | undefined,
  statusId: CombatStatusId
): boolean {
  if (!statuses || statuses.length === 0) return false;
  return statuses.some((s) => s.id === statusId && s.turns > 0);
}

export function applyStatusToList(
  statuses: ReadonlyArray<CombatStatusInstance> | undefined,
  id: CombatStatusId,
  turns = 2,
  sourceDomain?: CombatDomainId
): CombatStatusInstance[] {
  const list = statuses ? statuses.map((s) => ({ ...s })) : [];
  const existing = list.find((s) => s.id === id);
  if (existing) {
    existing.turns = Math.max(existing.turns, turns);
    existing.stacks = Math.min(3, (existing.stacks ?? 1) + 1);
    if (sourceDomain) existing.sourceDomain = sourceDomain;
  } else {
    list.push({ id, turns, stacks: 1, sourceDomain });
  }
  return list;
}

export function removeStatusFromList(
  statuses: ReadonlyArray<CombatStatusInstance> | undefined,
  id: CombatStatusId
): CombatStatusInstance[] {
  if (!statuses || statuses.length === 0) return [];
  return statuses.filter((s) => s.id !== id).map((s) => ({ ...s }));
}

export interface EnemyStatusTurnTickResult {
  dotDamage: number;
  burnDamage: number;
  saltDamage: number;
  silenced: boolean;
  stunned: boolean;
  feared: boolean;
  nextStatuses: CombatStatusInstance[];
}

export function computeEnemyStatusTurnTick(
  enemy: Pick<EnemyTargetMathView, 'hp' | 'maxHp' | 'statuses'>
): EnemyStatusTurnTickResult {
  const statuses = enemy.statuses ?? [];
  let burnDamage = 0;
  let saltDamage = 0;
  let silenced = false;
  let stunned = false;
  let feared = false;

  for (const s of statuses) {
    if (s.turns <= 0) continue;
    if (s.id === 'brulure_foyer') {
      burnDamage += Math.max(8, Math.round(enemy.maxHp * 0.08 * (s.stacks ?? 1)));
    } else if (s.id === 'brulure_sel') {
      saltDamage += Math.max(6, Math.round(enemy.maxHp * 0.06));
    } else if (s.id === 'silence') {
      silenced = true;
    } else if (s.id === 'etourdi') {
      stunned = true;
    } else if (s.id === 'effroi') {
      feared = true;
    }
  }

  const nextStatuses = statuses
    .map((s) => ({ ...s, turns: s.turns - 1 }))
    .filter((s) => s.turns > 0);

  return {
    dotDamage: burnDamage + saltDamage,
    burnDamage,
    saltDamage,
    silenced,
    stunned,
    feared,
    nextStatuses,
  };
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
  domainAffinity: DomainAffinityRelation;
  domainMultiplier: number;
  reaction: ElementalReactionResult | null;
  statusDamageMultiplier: number;
}

export function computeScaledDamageToEnemy(
  snapshot: HeroCombatSnapshot,
  target: Pick<
    EnemyTargetMathView,
    | 'markedByVeil'
    | 'broken'
    | 'armorActive'
    | 'armorKind'
    | 'shieldHp'
    | 'archetypeId'
    | 'statuses'
  >,
  rawDamage: number,
  isCritHit: boolean,
  options?: {
    brokenMultiplier?: number;
    applyCritBonuses?: boolean;
    domain?: CombatDomainId;
    isSkill?: boolean;
    ignoreReaction?: boolean;
  }
): EnemyDamageResult {
  const brokenMult = options?.brokenMultiplier ?? 1.35;
  const applyCritBonuses = options?.applyCritBonuses ?? true;
  const domain = options?.domain;
  const postureDef = resolveSnapshotPosture(snapshot);
  const equipMult = 1 + (snapshot.equipmentBonuses?.atkMultiplierBonus ?? 0);
  const postureMult =
    snapshot.postureBonuses?.damageMult ?? postureDef?.bonuses.damageMult ?? 1.0;
  const levelMult = computeSnapshotLevelMultiplier(snapshot);
  const attrMult = computeAttributeDamageMultiplier(
    snapshot,
    domain,
    options?.isSkill ?? false
  );
  const heroDomainBonus = getHeroDomainAffinityBonus(snapshot, domain);
  const veilBurstMult = getPostureVeilBurstMultiplier(snapshot);
  const brokenOrWetMult = getPostureBrokenOrWetMultiplier(snapshot, target);

  // Enemy elemental affinity
  const domainAffinity: DomainAffinityRelation = domain
    ? getEnemyDomainAffinity(target.archetypeId, domain)
    : 'neutral';
  const domainMultiplier = getDomainMultiplier(domainAffinity);

  // Elemental reaction evaluation (against target's active statuses)
  const reaction =
    domain && !options?.ignoreReaction && domainAffinity !== 'immune'
      ? evaluateElementalReaction(domain, target.statuses)
      : null;

  let dmg =
    rawDamage *
    snapshot.rankAtkMultiplier *
    levelMult *
    snapshot.weaponAtkMultiplier *
    equipMult *
    postureMult *
    attrMult *
    heroDomainBonus *
    veilBurstMult *
    brokenOrWetMult *
    domainMultiplier;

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
    const vivaciteCritBonus = computeAttributeCritBonus(snapshot);
    if (vivaciteCritBonus > 0) {
      dmg *= 1 + vivaciteCritBonus;
    }
  }

  // Extended status vulnerability multipliers
  let statusDamageMultiplier = 1.0;
  if (hasEnemyStatus(target.statuses, 'fissure')) {
    statusDamageMultiplier *= 1.2;
  }
  if (domain === 'tempete' && hasEnemyStatus(target.statuses, 'trempe')) {
    statusDamageMultiplier *= 1.25;
  }

  let extraBreakFromMark = 0;
  let consumedVeilMark = false;
  if (target.markedByVeil) {
    const veilBonus = getVeilMarkBonus(snapshot);
    dmg *= veilBonus.damageMultiplier;
    extraBreakFromMark = veilBonus.extraBreak;
    consumedVeilMark = true;
  } else if (hasEnemyStatus(target.statuses, 'marque_annwn')) {
    statusDamageMultiplier *= 1.4;
  }

  dmg *= statusDamageMultiplier;

  if (reaction) {
    dmg *= reaction.bonusDamageMult;
    extraBreakFromMark += reaction.bonusBreak;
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

  const finalDamage =
    domainAffinity === 'immune' ? 0 : Math.max(1, Math.round(dmg));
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
    domainAffinity,
    domainMultiplier,
    reaction,
    statusDamageMultiplier,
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
    | 'rankAtkMultiplier'
    | 'breakBonusPct'
    | 'relics'
    | 'postureId'
    | 'postureBonuses'
    | 'attributes'
    | 'level'
    | 'rank'
  >,
  target: Pick<
    EnemyTargetMathView,
    'breakGauge' | 'maxBreak' | 'broken' | 'armorActive' | 'archetypeId'
  >,
  breakGain: number,
  extraMultiplier = 1.0,
  domain?: CombatDomainId
): EnemyBreakResult {
  if (target.broken || breakGain <= 0) {
    return {
      finalBreak: 0,
      nextBreakGauge: target.breakGauge,
      willBreak: false,
    };
  }

  const roastBreakMult = 1 + Math.max(0, snapshot.breakBonusPct) / 100;
  const postureDef = resolveSnapshotPosture(snapshot);
  const postureBreakMult =
    snapshot.postureBonuses?.breakMult ?? postureDef?.bonuses.breakMult ?? 1.0;
  const attrBreakMult = computeAttributeBreakMultiplier(snapshot);
  const levelMult = computeSnapshotLevelMultiplier(snapshot);

  // Domain weakness grants +25% extra Break; immunity grants 0 Break
  const affinity = domain
    ? getEnemyDomainAffinity(target.archetypeId, domain)
    : 'neutral';
  if (affinity === 'immune') {
    return {
      finalBreak: 0,
      nextBreakGauge: target.breakGauge,
      willBreak: false,
    };
  }
  const domainBreakMult =
    affinity === 'weak' ? 1.25 : affinity === 'resist' ? 0.8 : 1.0;
  const granitArmorBreakBonus =
    domain === 'granit' && target.armorActive ? 1.25 : 1.0;

  let scaledBreak =
    breakGain *
    snapshot.rankAtkMultiplier *
    levelMult *
    roastBreakMult *
    extraMultiplier *
    postureBreakMult *
    attrBreakMult *
    domainBreakMult *
    granitArmorBreakBonus;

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
  domain: CombatDomainId;
}

export function computeCounterAttack(
  snapshot: HeroCombatSnapshot,
  target: EnemyTargetMathView
): CounterAttackCalculation {
  const graniteBoost = snapshot.counterBonusActive ? 1.35 : 1.0;
  const masteryMultiplier = getGardeCounterMasteryMultiplier(snapshot);
  const equipAtk = snapshot.equipmentBonuses?.atkBonus ?? 0;
  const equipBreak = snapshot.equipmentBonuses?.breakBonus ?? 0;
  const posture = resolveSnapshotPosture(snapshot);
  const counterDomain: CombatDomainId =
    posture?.counterDomain ??
    CHARACTER_CLASSES[snapshot.classId]?.basicAttackDomain ??
    'granit';

  const rawDamage =
    (snapshot.heavyDamage + snapshot.weaponAtkBonus + equipAtk) *
    1.85 *
    graniteBoost *
    masteryMultiplier;

  const damage = computeScaledDamageToEnemy(snapshot, target, rawDamage, false, {
    brokenMultiplier: 1.3,
    applyCritBonuses: false,
    domain: posture ? counterDomain : undefined,
  });

  const rawBreak =
    50 + damage.extraBreakFromMark + snapshot.weaponBreakBonus + equipBreak;
  const breakResult = computeScaledBreakToEnemy(
    snapshot,
    target,
    rawBreak,
    masteryMultiplier,
    posture ? counterDomain : undefined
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
    domain: counterDomain,
  };
}

export interface DodgeRiposteCalculation {
  triggered: boolean;
  damage: EnemyDamageResult | null;
  breakResult: EnemyBreakResult | null;
  domain: CombatDomainId;
  statusToApply?: CombatStatusId;
}

export function computeDodgeRiposte(
  snapshot: HeroCombatSnapshot,
  target: EnemyTargetMathView
): DodgeRiposteCalculation {
  const posture = resolveSnapshotPosture(snapshot);
  const mult = posture?.dodgeRiposteMult ?? 0;
  const domain: CombatDomainId =
    posture?.counterDomain ??
    CHARACTER_CLASSES[snapshot.classId]?.basicAttackDomain ??
    'ecume';

  if (mult <= 0) {
    return { triggered: false, damage: null, breakResult: null, domain };
  }

  const equipAtk = snapshot.equipmentBonuses?.atkBonus ?? 0;
  const rawDamage = (snapshot.lightDamage + snapshot.weaponAtkBonus + equipAtk) * 1.15 * mult;
  const damage = computeScaledDamageToEnemy(snapshot, target, rawDamage, false, {
    domain,
    applyCritBonuses: false,
  });
  const breakResult = computeScaledBreakToEnemy(
    snapshot,
    target,
    Math.round(22 * mult),
    1.0,
    domain
  );

  return {
    triggered: true,
    damage,
    breakResult,
    domain,
    statusToApply: posture?.dodgeAppliesStatus,
  };
}

// ---- Healing, Shields & Utility ----

export function computeLanternHealAmount(
  snapshot: Pick<HeroCombatSnapshot, 'maxHp' | 'postureId'>
): number {
  return Math.round(snapshot.maxHp * 0.38 * getPostureHealMultiplier(snapshot));
}

export function computeCidreHealAmount(
  snapshot: Pick<HeroCombatSnapshot, 'maxHp'>
): number {
  return Math.round(snapshot.maxHp * 0.45);
}

export function computeGraniteShieldGain(
  perfects: number,
  postureId?: string | null
): number {
  const base = 40 + perfects * 18;
  return postureId === 'rempart_granit' ? Math.round(base * 1.25) : base;
}

export function computeSoothingBalladEffect(
  snapshot: Pick<HeroCombatSnapshot, 'maxHp' | 'postureId'>,
  perfects: number
): { healAmount: number; apGain: number } {
  const healMult = getPostureHealMultiplier(snapshot);
  return {
    healAmount: Math.round(snapshot.maxHp * (0.34 + perfects * 0.12) * healMult),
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
    | 'postureId'
    | 'postureBonuses'
    | 'equipmentBonuses'
    | 'attributes'
  >,
  input: {
    enemyDamagePerBeat: number;
    enemyBolsteredTurns: number;
    attackKind: BattleAttackKind | 'counter_spell';
    enemyStatuses?: ReadonlyArray<CombatStatusInstance>;
  }
): IncomingEnemyDamageResult {
  const diffCfg = getDifficultyConfig(snapshot.difficulty);
  const bolsterMult = input.enemyBolsteredTurns > 0 ? 1.2 : 1.0;
  const chargedSpellMult = input.attackKind === 'counter_spell' ? 1.25 : 1.0;
  const postureDef = resolveSnapshotPosture(snapshot);
  const postureDefenseMult =
    snapshot.postureBonuses?.defenseMult ?? postureDef?.bonuses.defenseMult ?? 1.0;
  const equipDefReduction = Math.max(
    0,
    snapshot.equipmentBonuses?.defenseBonus ?? 0
  );

  // Enemy debuffs (Effroi / Étourdi) weaken incoming strike damage by 20% each
  let enemyDebuffMult = 1.0;
  if (hasEnemyStatus(input.enemyStatuses, 'effroi')) {
    enemyDebuffMult *= 0.8;
  }
  if (hasEnemyStatus(input.enemyStatuses, 'etourdi')) {
    enemyDebuffMult *= 0.8;
  }

  const rawDamage = Math.max(
    1,
    Math.round(
      Math.max(1, input.enemyDamagePerBeat - equipDefReduction) *
        bolsterMult *
        chargedSpellMult *
        enemyDebuffMult *
        diffCfg.enemyDamageMultiplier *
        postureDefenseMult
    )
  );

  // Crimson unblockable strikes pierce normal guard (only 20% mitigation vs 50%).
  // Active `brulure_sel` weakens guard (+15% damage taken unless mitigated by relics).
  // Phase 2 `trempe` attribute reinforces guard solidity.
  let guardFactor =
    input.attackKind === 'crimson_unblockable'
      ? 0.8
      : input.attackKind === 'counter_spell'
        ? 0.75
        : 0.5;
  const trempe = Math.max(0, snapshot.attributes?.trempe ?? 0);
  if (trempe > 0) {
    guardFactor = Math.max(0.35, guardFactor - Math.min(0.15, trempe * 0.005));
  }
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
