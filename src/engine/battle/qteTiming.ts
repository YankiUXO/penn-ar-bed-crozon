import {
  type CombatAccessibilityMode,
  type HeroCombatSnapshot,
  hasSnapshotRelic,
  isColdAfflictionUncountered,
} from '../../config/combatSnapshot';
import { getDifficultyConfig } from '../../config/difficulty';
import type {
  BattleAttackKind,
  BattleEncounterKind,
  BattleEnemyState,
} from '../../state/gameStore';
import { BATTLE_TIMINGS } from './battleStateMachine';

// ============================================================================
// QTE & DEFENSE TIMING ENGINE
// Pure TypeScript module — zero Zustand/audio/Three.js dependencies.
// ============================================================================

export const QTE_DEFAULT_TARGET_POS = 0.72;
export const QTE_PERFECT_RATIO = 0.72;
export const QTE_GOOD_RATIO = 1.5;
export const DEFENSE_MIN_INPUT_PROGRESS = 0.18;
export const FEINT_TRIGGER_PROGRESS = 0.45;
export const FEINT_POST_STUTTER_SNAP = 1.22;
export const STRIKE_IMPACT_PROGRESS = 0.86;

export type AttackQteGrade = 'perfect' | 'good' | 'miss';

export interface QteAccessibilityPreset {
  mode: CombatAccessibilityMode;
  label: string;
  attackToleranceMult: number;
  defenseSpanMult: number;
  beatDurationMult: number;
  autoResolveAttack: AttackQteGrade | null;
  autoResolveDefense: 'dodge' | 'parry' | null;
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
  },
  wide_windows: {
    mode: 'wide_windows',
    label: 'Fenêtres Larges',
    attackToleranceMult: 1.35,
    defenseSpanMult: 1.35,
    beatDurationMult: 1.15,
    autoResolveAttack: null,
    autoResolveDefense: null,
  },
  assisted: {
    mode: 'assisted',
    label: 'Assisté',
    attackToleranceMult: 1.65,
    defenseSpanMult: 1.6,
    beatDurationMult: 1.25,
    autoResolveAttack: 'good',
    autoResolveDefense: 'dodge',
  },
  tactical_auto: {
    mode: 'tactical_auto',
    label: 'Tactique Pur',
    attackToleranceMult: 1.0,
    defenseSpanMult: 1.0,
    beatDurationMult: 0.7,
    autoResolveAttack: 'good',
    autoResolveDefense: 'dodge',
  },
};

export function getQteAccessibilityPreset(
  mode?: CombatAccessibilityMode
): QteAccessibilityPreset {
  if (!mode) return QTE_ACCESSIBILITY_PRESETS.standard;
  return QTE_ACCESSIBILITY_PRESETS[mode] ?? QTE_ACCESSIBILITY_PRESETS.standard;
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
  tolerance: number
): AttackQteEvaluation {
  const safeTol = Math.max(0, Number.isFinite(tolerance) ? tolerance : 0);
  const dist = Math.abs(progress - targetPos);
  const perfectThreshold = safeTol * QTE_PERFECT_RATIO;
  const goodThreshold = safeTol * QTE_GOOD_RATIO;

  const grade: AttackQteGrade =
    dist <= perfectThreshold
      ? 'perfect'
      : dist <= goodThreshold
        ? 'good'
        : 'miss';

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
    | 'postureBonuses'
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

  // Subtle class perks (capped so high tiers stay demanding)
  const effectiveParrySec =
    snapshot.parryWindowSec + (snapshot.postureBonuses?.parryBonusSec ?? 0);
  const effectiveDodgeDist =
    snapshot.dodgeDistance + (snapshot.postureBonuses?.dodgeBonusSec ?? 0);
  const parryPerk = Math.min(
    0.025,
    Math.max(0, (effectiveParrySec - 0.25) * 0.14)
  );
  const dodgePerk = Math.min(
    0.032,
    Math.max(0, (effectiveDodgeDist - 4.4) * 0.02)
  );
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

  return {
    dodgeStart,
    dodgeEnd,
    parryStart,
    parryEnd,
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
  | 'dodge_late';

export interface DefenseEvaluationInput {
  kind: 'dodge' | 'parry';
  progress: number;
  attackKind: BattleAttackKind;
  parryWindowStart: number;
  parryWindowEnd: number;
  dodgeWindowStart: number;
  dodgeWindowEnd: number;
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
    };
  }

  if (kind === 'parry' && attackKind === 'crimson_unblockable') {
    return {
      outcome: 'unblockable_hit',
      consumedAttempt: true,
      hitLanded: true,
      nextParries: parriesLanded,
      willCounter: false,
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
      };
    }
    return {
      outcome: progress < parryWindowStart ? 'parry_early' : 'parry_late',
      consumedAttempt: true,
      hitLanded: true,
      nextParries: parriesLanded,
      willCounter: false,
    };
  }

  // Dodge works on both parryable & crimson_unblockable strikes
  if (progress >= dodgeWindowStart && progress <= dodgeWindowEnd) {
    return {
      outcome: 'dodge_success',
      consumedAttempt: true,
      hitLanded: false,
      nextParries: parriesLanded,
      willCounter: false,
    };
  }
  return {
    outcome: progress < dodgeWindowStart ? 'dodge_early' : 'dodge_late',
    consumedAttempt: true,
    hitLanded: true,
    nextParries: parriesLanded,
    willCounter: false,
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
