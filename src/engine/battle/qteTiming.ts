import {
  type CombatAccessibilityMode,
  type HeroCombatSnapshot,
  hasSnapshotRelic,
  isColdAfflictionUncountered,
} from '../../config/combatSnapshot';
import { getDifficultyConfig } from '../../config/difficulty';
import { POSTURE_BY_ID, type PostureId } from '../../config/postures';
import type {
  BattleAttackKind,
  BattleEncounterKind,
  BattleEnemyState,
} from '../../state/gameStore';
import { BATTLE_TIMINGS } from './battleStateMachine';

// ============================================================================
// QTE & DEFENSE TIMING ENGINE (Standard, Wide, Assisted, Tactical Auto + Cyan)
// Pure TypeScript module — zero Zustand/audio/Three.js dependencies.
// ============================================================================

export const QTE_DEFAULT_TARGET_POS = 0.72;
export const QTE_PERFECT_RATIO = 0.72;
export const QTE_GOOD_RATIO = 1.5;
export const DEFENSE_MIN_INPUT_PROGRESS = 0.18;
export const FEINT_TRIGGER_PROGRESS = 0.45;
export const FEINT_POST_STUTTER_SNAP = 1.22;
export const STRIKE_IMPACT_PROGRESS = 0.86;
export const AUTO_ATTACK_RESOLVE_PROGRESS = 0.72;
export const AUTO_DEFENSE_RESOLVE_PROGRESS = 0.76;

export type AttackQteGrade = 'perfect' | 'good' | 'miss';
export type DefenseInputKind = 'dodge' | 'parry' | 'interrupt';
export type ExtendedAttackKind = BattleAttackKind | 'counter_spell';

export interface QteAccessibilityPreset {
  mode: CombatAccessibilityMode;
  label: string;
  attackToleranceMult: number;
  defenseSpanMult: number;
  beatDurationMult: number;
  autoResolveAttack: AttackQteGrade | null;
  autoResolveDefense: 'dodge' | 'parry' | null;
  autoResolveInterrupt: boolean;
  forgivingMissFallback: boolean;
  isFullyAutomatic: boolean;
}

export const QTE_ACCESSIBILITY_PRESETS: Readonly<
  Record<CombatAccessibilityMode, QteAccessibilityPreset>
> = {
  standard: {
    mode: 'standard',
    label: 'Standard',
    attackToleranceMult: 1.0,
    defenseSpanMult: 1.0,
    beatDurationMult: 1.0,
    autoResolveAttack: null,
    autoResolveDefense: null,
    autoResolveInterrupt: false,
    forgivingMissFallback: false,
    isFullyAutomatic: false,
  },
  wide_windows: {
    mode: 'wide_windows',
    label: 'Fenêtres Larges',
    attackToleranceMult: 1.35,
    defenseSpanMult: 1.35,
    beatDurationMult: 1.15,
    autoResolveAttack: null,
    autoResolveDefense: null,
    autoResolveInterrupt: false,
    forgivingMissFallback: false,
    isFullyAutomatic: false,
  },
  assisted: {
    mode: 'assisted',
    label: 'Assisté',
    attackToleranceMult: 1.65,
    defenseSpanMult: 1.6,
    beatDurationMult: 1.25,
    autoResolveAttack: 'good',
    autoResolveDefense: 'dodge',
    autoResolveInterrupt: false,
    forgivingMissFallback: true,
    isFullyAutomatic: false,
  },
  tactical_auto: {
    mode: 'tactical_auto',
    label: 'Tactique Pur',
    attackToleranceMult: 1.0,
    defenseSpanMult: 1.0,
    beatDurationMult: 0.7,
    autoResolveAttack: 'good',
    autoResolveDefense: 'dodge',
    autoResolveInterrupt: true,
    forgivingMissFallback: true,
    isFullyAutomatic: true,
  },
};

export function getQteAccessibilityPreset(
  mode?: CombatAccessibilityMode
): QteAccessibilityPreset {
  if (!mode) return QTE_ACCESSIBILITY_PRESETS.standard;
  return QTE_ACCESSIBILITY_PRESETS[mode] ?? QTE_ACCESSIBILITY_PRESETS.standard;
}

export function resolveAutoAttackGrade(
  mode: CombatAccessibilityMode,
  isTimeout = false
): AttackQteGrade | null {
  const preset = getQteAccessibilityPreset(mode);
  if (preset.isFullyAutomatic) {
    return preset.autoResolveAttack ?? 'good';
  }
  if (isTimeout && preset.forgivingMissFallback) {
    return preset.autoResolveAttack ?? 'good';
  }
  return null;
}

export function resolveAutoDefenseAction(
  mode: CombatAccessibilityMode,
  attackKind: ExtendedAttackKind,
  options?: {
    canInterruptCyan?: boolean;
    guardActive?: boolean;
    isTimeoutFallback?: boolean;
  }
): DefenseInputKind | null {
  const preset = getQteAccessibilityPreset(mode);
  if (preset.isFullyAutomatic) {
    if (attackKind === 'counter_spell' && options?.canInterruptCyan) {
      return 'interrupt';
    }
    if (attackKind === 'parryable' && options?.guardActive) {
      return 'parry';
    }
    return preset.autoResolveDefense ?? 'dodge';
  }
  if (options?.isTimeoutFallback && preset.forgivingMissFallback) {
    if (attackKind === 'counter_spell' && options?.canInterruptCyan) {
      return 'interrupt';
    }
    return preset.autoResolveDefense ?? 'dodge';
  }
  return null;
}

export interface AttackQteSettingsInput {
  snapshot: Pick<
    HeroCombatSnapshot,
    | 'difficulty'
    | 'relics'
    | 'lanternOilBoostTurns'
    | 'playerAfflictions'
    | 'accessibilityMode'
  >;
  encounterTier: 'wayside' | 'shrine' | 'boss';
}

export interface AttackQteSettings {
  tolerance: number;
  beatDuration: number;
}

export function computeAttackQteSettings(
  input: AttackQteSettingsInput
): AttackQteSettings {
  const { snapshot, encounterTier } = input;
  const diffCfg = getDifficultyConfig(snapshot.difficulty);
  const preset = getQteAccessibilityPreset(snapshot.accessibilityMode);

  let tolerance =
    encounterTier === 'wayside'
      ? 0.115
      : encounterTier === 'boss'
        ? 0.092
        : 0.095;
  let beatDuration =
    encounterTier === 'wayside'
      ? BATTLE_TIMINGS.QTE_BEAT_DURATION
      : encounterTier === 'boss'
        ? 0.58
        : 0.62;

  tolerance *= diffCfg.timingMultiplier;

  if (hasSnapshotRelic(snapshot, 'compas_amers')) {
    tolerance *= 1.18;
  }
  if (snapshot.lanternOilBoostTurns > 0) {
    tolerance *= 1.22;
  }
  if (isColdAfflictionUncountered(snapshot)) {
    tolerance *= 0.9;
    beatDuration *= 1.14;
  }

  tolerance *= preset.attackToleranceMult;
  beatDuration *= preset.beatDurationMult;

  const maxTolerance = preset.attackToleranceMult > 1 ? 0.36 : 0.24;
  const minDuration = preset.beatDurationMult < 1 ? 0.35 : 0.48;
  const maxDuration = preset.beatDurationMult > 1 ? 1.15 : 0.88;

  return {
    tolerance: Math.max(0.06, Math.min(maxTolerance, tolerance)),
    beatDuration: Math.max(minDuration, Math.min(maxDuration, beatDuration)),
  };
}

export interface AttackQteEvaluation {
  grade: AttackQteGrade;
  dist: number;
  perfectThreshold: number;
  goodThreshold: number;
}

export function evaluateAttackQteHit(
  progress: number,
  targetPos: number,
  tolerance: number,
  accessibilityMode?: CombatAccessibilityMode
): AttackQteEvaluation {
  const safeTol = Math.max(0, Number.isFinite(tolerance) ? tolerance : 0);
  const dist = Math.abs(progress - targetPos);
  const perfectThreshold = safeTol * QTE_PERFECT_RATIO;
  const goodThreshold = safeTol * QTE_GOOD_RATIO;

  let grade: AttackQteGrade =
    dist <= perfectThreshold
      ? 'perfect'
      : dist <= goodThreshold
        ? 'good'
        : 'miss';

  // In Assisted mode, narrow misses near the good window are upgraded to 'good'
  if (
    grade === 'miss' &&
    accessibilityMode &&
    getQteAccessibilityPreset(accessibilityMode).forgivingMissFallback &&
    safeTol > 0 &&
    dist <= goodThreshold * 1.4
  ) {
    grade = 'good';
  }

  return { grade, dist, perfectThreshold, goodThreshold };
}

export function computeNextAttackQteTargetPos(completedBeatIndex: number): number {
  return completedBeatIndex % 2 === 0 ? 0.75 : 0.7;
}

export interface DefenseWindowInput {
  snapshot: Pick<
    HeroCombatSnapshot,
    | 'parryWindowSec'
    | 'dodgeDistance'
    | 'guardActive'
    | 'lanternOilBoostTurns'
    | 'relics'
    | 'difficulty'
    | 'postureId'
    | 'postureBonuses'
    | 'attributes'
    | 'accessibilityMode'
  >;
  encounterKind: BattleEncounterKind;
  encounterTier: 'wayside' | 'shrine' | 'boss';
  isBossEncounter: boolean;
  bossPhase: 1 | 2;
  enemyArchetypeId?: BattleEnemyState['archetypeId'];
  chainActive?: boolean;
}

export interface DefenseWindowResult {
  dodgeStart: number;
  dodgeEnd: number;
  parryStart: number;
  parryEnd: number;
  interruptStart: number;
  interruptEnd: number;
  beatDuration: number;
  slowMoFactor: number;
  tierLabel: string;
}

export function computeDefenseWindows(
  input: DefenseWindowInput
): DefenseWindowResult {
  const {
    snapshot,
    encounterKind,
    encounterTier,
    isBossEncounter,
    bossPhase,
    enemyArchetypeId,
    chainActive = false,
  } = input;
  const diffCfg = getDifficultyConfig(snapshot.difficulty);
  const preset = getQteAccessibilityPreset(snapshot.accessibilityMode);

  let beatDuration: number = BATTLE_TIMINGS.TELEGRAPH_BEAT_DURATION;
  let slowMoFactor = 0.84;
  let parrySpan = 0.135;
  let dodgeSpan = 0.235;
  let tierLabel =
    encounterKind === 'sea_guardian' ? 'VIGIE DES ABYSSES' : 'SANCTUAIRE';

  if (encounterTier === 'wayside') {
    beatDuration =
      enemyArchetypeId === 'lame_brume'
        ? 0.84
        : enemyArchetypeId === 'garde_cairn'
          ? 0.96
          : BATTLE_TIMINGS.TELEGRAPH_BEAT_DURATION;
    slowMoFactor = 0.78;
    parrySpan = 0.145;
    dodgeSpan = 0.25;
    tierLabel =
      enemyArchetypeId === 'lame_brume'
        ? 'ÉPREUVE · BRUME'
        : enemyArchetypeId === 'garde_cairn'
          ? 'ÉPREUVE · CAIRN'
          : enemyArchetypeId === 'hurleur_voile'
            ? 'ÉPREUVE · VOILE'
            : 'ÉPREUVE';
  } else if (encounterTier === 'boss') {
    if (bossPhase === 2) {
      beatDuration = 0.76;
      slowMoFactor = 1.0 - (1.0 - 0.92) * diffCfg.bossSlowMoScale;
      parrySpan = 0.132;
      dodgeSpan = 0.234;
      tierLabel = 'BOSS · PHASE II';
    } else {
      beatDuration = 0.82;
      slowMoFactor = 1.0 - (1.0 - 0.92) * diffCfg.bossSlowMoScale;
      parrySpan = 0.126;
      dodgeSpan = 0.224;
      tierLabel = 'BOSS · PHASE I';
    }
  }

  if (chainActive && enemyArchetypeId === 'lame_brume') {
    beatDuration = Math.min(beatDuration, 0.96);
    tierLabel = 'ENCHAÎNEMENT · BRUME';
  }

  const postureDef =
    snapshot.postureId && snapshot.postureId in POSTURE_BY_ID
      ? POSTURE_BY_ID[snapshot.postureId as PostureId]
      : null;
  const parryBonusSec =
    snapshot.postureBonuses?.parryBonusSec ?? postureDef?.bonuses.parryBonusSec ?? 0;
  const dodgeBonusSec =
    snapshot.postureBonuses?.dodgeBonusSec ?? postureDef?.bonuses.dodgeBonusSec ?? 0;

  // Subtle class perks & Phase 2 Vivacité bonus (capped so high tiers stay demanding)
  const effectiveParrySec = snapshot.parryWindowSec + parryBonusSec;
  const effectiveDodgeDist = snapshot.dodgeDistance + dodgeBonusSec;
  const vivaciteDodgeBonus = Math.min(
    0.035,
    Math.max(0, snapshot.attributes?.vivacite ?? 0) * 0.0015
  );
  const parryPerk = Math.min(
    0.035,
    Math.max(0, (effectiveParrySec - 0.25) * 0.14)
  );
  const dodgePerk =
    Math.min(0.042, Math.max(0, (effectiveDodgeDist - 4.4) * 0.02)) +
    vivaciteDodgeBonus;
  parrySpan += parryPerk;
  dodgeSpan += dodgePerk;

  if (snapshot.guardActive) {
    parrySpan += 0.028;
    dodgeSpan += 0.025;
  }
  if (snapshot.lanternOilBoostTurns > 0) {
    parrySpan *= 1.18;
    dodgeSpan *= 1.18;
  }
  if (
    isBossEncounter &&
    bossPhase === 2 &&
    hasSnapshotRelic(snapshot, 'echo_saint_michel')
  ) {
    parrySpan *= 1.15;
    dodgeSpan *= 1.15;
  }

  // Apply Difficulty timing multiplier (Récit 1.40x, Veilleur 1.0x, Annwn 0.85x)
  parrySpan *= diffCfg.timingMultiplier;
  dodgeSpan *= diffCfg.timingMultiplier;

  // Apply Accessibility timing preset
  parrySpan *= preset.defenseSpanMult;
  dodgeSpan *= preset.defenseSpanMult;
  beatDuration *= preset.beatDurationMult;

  const maxDodgeSpan = preset.defenseSpanMult > 1 ? 0.62 : 0.48;
  const minDodgeStart = preset.defenseSpanMult > 1 ? 0.3 : 0.42;
  const maxDodgeEnd = preset.defenseSpanMult > 1 ? 0.98 : 0.96;

  dodgeSpan = Math.min(maxDodgeSpan, Math.max(0.14, dodgeSpan));
  parrySpan = Math.min(dodgeSpan - 0.03, Math.max(0.075, parrySpan));

  const parryCenter = 0.77;
  const dodgeCenter = 0.76;
  const dodgeStart = Math.max(minDodgeStart, dodgeCenter - dodgeSpan * 0.5);
  const dodgeEnd = Math.min(maxDodgeEnd, dodgeStart + dodgeSpan);
  const parryStart = Math.max(
    dodgeStart + 0.015,
    parryCenter - parrySpan * 0.5
  );
  const parryEnd = Math.min(dodgeEnd - 0.01, parryStart + parrySpan);

  // Cyan (`counter_spell`) interrupt window: wider than parry, nested inside dodge
  const interruptSpan = Math.min(
    dodgeEnd - dodgeStart,
    Math.max(parrySpan + 0.04, dodgeSpan * 0.88)
  );
  const interruptCenter = 0.74;
  const interruptStart = Math.max(
    dodgeStart,
    interruptCenter - interruptSpan * 0.5
  );
  const interruptEnd = Math.min(dodgeEnd, interruptStart + interruptSpan);

  return {
    dodgeStart,
    dodgeEnd,
    parryStart,
    parryEnd,
    interruptStart,
    interruptEnd,
    beatDuration,
    slowMoFactor,
    tierLabel,
  };
}

export type DefenseOutcome =
  | 'ignored_too_early'
  | 'unblockable_hit'
  | 'parry_perfect'
  | 'parry_early'
  | 'parry_late'
  | 'dodge_success'
  | 'dodge_early'
  | 'dodge_late'
  | 'interrupt_success'
  | 'interrupt_early'
  | 'interrupt_late'
  | 'interrupt_unavailable';

export interface DefenseEvaluationInput {
  kind: DefenseInputKind;
  progress: number;
  attackKind: ExtendedAttackKind;
  parryWindowStart: number;
  parryWindowEnd: number;
  dodgeWindowStart: number;
  dodgeWindowEnd: number;
  interruptWindowStart?: number;
  interruptWindowEnd?: number;
  canInterruptCyan?: boolean;
  parriesLanded: number;
  beatIndex: number;
  totalBeats: number;
  currentEnemyHitLanded: boolean;
  currentEnemyParryableBeats: number;
}

export interface DefenseEvaluationResult {
  outcome: DefenseOutcome;
  consumedAttempt: boolean;
  hitLanded: boolean;
  nextParries: number;
  willCounter: boolean;
  interrupted: boolean;
}

export function evaluateDefenseInput(
  input: DefenseEvaluationInput
): DefenseEvaluationResult {
  const {
    kind,
    progress,
    attackKind,
    parryWindowStart,
    parryWindowEnd,
    dodgeWindowStart,
    dodgeWindowEnd,
    interruptWindowStart = dodgeWindowStart,
    interruptWindowEnd = dodgeWindowEnd,
    canInterruptCyan = true,
    parriesLanded,
    beatIndex,
    totalBeats,
    currentEnemyHitLanded,
    currentEnemyParryableBeats,
  } = input;

  if (progress < DEFENSE_MIN_INPUT_PROGRESS) {
    return {
      outcome: 'ignored_too_early',
      consumedAttempt: false,
      hitLanded: false,
      nextParries: parriesLanded,
      willCounter: false,
      interrupted: false,
    };
  }

  // Cyan (`counter_spell`) runic interruption
  if (kind === 'interrupt') {
    if (attackKind !== 'counter_spell' || !canInterruptCyan) {
      return {
        outcome: 'interrupt_unavailable',
        consumedAttempt: false,
        hitLanded: false,
        nextParries: parriesLanded,
        willCounter: false,
        interrupted: false,
      };
    }
    if (progress >= interruptWindowStart && progress <= interruptWindowEnd) {
      return {
        outcome: 'interrupt_success',
        consumedAttempt: true,
        hitLanded: false,
        nextParries: parriesLanded,
        willCounter: false,
        interrupted: true,
      };
    }
    return {
      outcome:
        progress < interruptWindowStart ? 'interrupt_early' : 'interrupt_late',
      consumedAttempt: true,
      hitLanded: true,
      nextParries: parriesLanded,
      willCounter: false,
      interrupted: false,
    };
  }

  // Parry fails on both Crimson unblockable and Cyan charged spells
  if (
    kind === 'parry' &&
    (attackKind === 'crimson_unblockable' || attackKind === 'counter_spell')
  ) {
    return {
      outcome: 'unblockable_hit',
      consumedAttempt: true,
      hitLanded: true,
      nextParries: parriesLanded,
      willCounter: false,
      interrupted: false,
    };
  }

  if (kind === 'parry') {
    if (progress >= parryWindowStart && progress <= parryWindowEnd) {
      const nextParries = parriesLanded + 1;
      const willCounter =
        !currentEnemyHitLanded &&
        nextParries >= Math.max(1, currentEnemyParryableBeats) &&
        beatIndex + 1 >= totalBeats;
      return {
        outcome: 'parry_perfect',
        consumedAttempt: true,
        hitLanded: false,
        nextParries,
        willCounter,
        interrupted: false,
      };
    }
    return {
      outcome: progress < parryWindowStart ? 'parry_early' : 'parry_late',
      consumedAttempt: true,
      hitLanded: true,
      nextParries: parriesLanded,
      willCounter: false,
      interrupted: false,
    };
  }

  // Dodge works on parryable, crimson_unblockable & counter_spell strikes
  if (progress >= dodgeWindowStart && progress <= dodgeWindowEnd) {
    return {
      outcome: 'dodge_success',
      consumedAttempt: true,
      hitLanded: false,
      nextParries: parriesLanded,
      willCounter: false,
      interrupted: false,
    };
  }
  return {
    outcome: progress < dodgeWindowStart ? 'dodge_early' : 'dodge_late',
    consumedAttempt: true,
    hitLanded: true,
    nextParries: parriesLanded,
    willCounter: false,
    interrupted: false,
  };
}

export function shouldTriggerFeintStutter(
  feintBeat: boolean,
  feintStutterDone: boolean,
  progress: number
): boolean {
  return feintBeat && !feintStutterDone && progress >= FEINT_TRIGGER_PROGRESS;
}

export function computeTelegraphBeatRateScale(input: {
  beatResolved: boolean;
  progress: number;
  dodgeWindowStart: number;
  parryWindowEnd: number;
  feintBeat: boolean;
  feintStutterDone: boolean;
  beatSlowMo: number;
}): { inMicroSlowMo: boolean; beatRateScale: number; timeScale: number } {
  const inMicroSlowMo =
    !input.beatResolved &&
    input.progress >= input.dodgeWindowStart - 0.05 &&
    input.progress <= input.parryWindowEnd;
  const postFeintSnap =
    input.feintBeat && input.feintStutterDone ? FEINT_POST_STUTTER_SNAP : 1.0;
  const beatRateScale = inMicroSlowMo
    ? input.beatSlowMo * postFeintSnap
    : postFeintSnap;
  const timeScale = inMicroSlowMo ? input.beatSlowMo : 1.0;
  return { inMicroSlowMo, beatRateScale, timeScale };
}
