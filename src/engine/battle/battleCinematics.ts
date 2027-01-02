import {
  getBattleEnemySlotOffset,
  runtimeState,
} from '../../state/gameStore';
import { soundEngine } from '../audio/soundEngine';
import { BATTLE_TIMINGS } from './battleStateMachine';

// ============================================================================
// BATTLE CINEMATICS
// Keyframed camera/actor motion curves for attacks, skills, counters & lunges.
// ============================================================================

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

export function easeInOutQuad(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

export function isMeleeLeapSkill(skillId: string): boolean {
  return skillId === 'brise-menhir';
}

export function isMeleeDashSkill(skillId: string): boolean {
  return skillId === 'estoc-ecume' || skillId === 'moisson-seuil';
}

export interface CinematicProgressState {
  elapsed: number;
  duration: number;
  spellMidSfxFired: boolean;
}

export interface CinematicStepResult {
  finished: boolean;
  timeScale: number;
  inHitStop: boolean;
}

export function stepPlayerCinematicFrame(
  dt: number,
  state: CinematicProgressState,
  kind: 'basic_attack' | 'skill' | 'lantern_heal' | 'consumable',
  targetIndex: number,
  enemiesCount: number,
  onImpact: () => void
): CinematicStepResult {
  const cin = runtimeState.battle.cinematic;
  if (cin.hitStopTimer > 0) {
    cin.hitStopTimer = Math.max(0, cin.hitStopTimer - dt);
    cin.timeScale = 0.04;
    runtimeState.battle.slowMoFactor = 0.04;
    return { finished: false, timeScale: 0.04, inHitStop: true };
  }

  state.elapsed += dt;
  const prog = clamp01(state.elapsed / Math.max(0.01, state.duration));
  cin.progress = prog;

  const targetSide = getBattleEnemySlotOffset(
    targetIndex,
    Math.max(1, enemiesCount)
  ).lateral;

  if (kind === 'basic_attack') {
    const wEnd = 0.22;
    const aEnd = 0.46;
    const sEnd = 0.76;
    const fEnd = 0.88;
    if (prog < wEnd) {
      cin.subPhase = 'windup';
      cin.phaseProgress = clamp01(prog / wEnd);
      cin.timeScale = 1.0;
      cin.heroOffsetFwd = -0.35 * easeOutCubic(cin.phaseProgress);
      cin.heroOffsetSide = 0;
      cin.heroJumpY = 0;
    } else if (prog < aEnd) {
      cin.subPhase = 'approach';
      cin.phaseProgress = clamp01((prog - wEnd) / (aEnd - wEnd));
      cin.timeScale = 1.0;
      const e = easeInOutQuad(cin.phaseProgress);
      cin.heroOffsetFwd = lerp(-0.35, 4.85, e);
      cin.heroOffsetSide = lerp(0, targetSide * 0.85, e);
      cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 0.55;
    } else if (prog < sEnd) {
      cin.subPhase = 'impact_slowmo';
      cin.phaseProgress = clamp01((prog - aEnd) / (sEnd - aEnd));
      if (!cin.impactTriggered) {
        cin.impactTriggered = true;
        cin.hitStopTimer = 0.09;
        onImpact();
      }
      cin.timeScale = 0.2;
      cin.heroOffsetFwd = 4.85 + 0.35 * easeOutCubic(cin.phaseProgress);
      cin.heroOffsetSide = targetSide * 0.85;
      cin.heroJumpY = 0;
    } else if (prog < fEnd) {
      cin.subPhase = 'follow_through';
      cin.phaseProgress = clamp01((prog - sEnd) / (fEnd - sEnd));
      cin.timeScale = lerp(0.32, 1.0, cin.phaseProgress);
      cin.heroOffsetFwd = 5.2;
      cin.heroOffsetSide = targetSide * 0.85;
      cin.heroJumpY = 0;
    } else {
      cin.subPhase = 'return';
      cin.phaseProgress = clamp01((prog - fEnd) / (1 - fEnd));
      cin.timeScale = 1.0;
      const e = easeInOutQuad(cin.phaseProgress);
      cin.heroOffsetFwd = lerp(5.2, 0, e);
      cin.heroOffsetSide = lerp(targetSide * 0.85, 0, e);
      cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 0.45;
    }
  } else if (kind === 'skill') {
    const isLeap = isMeleeLeapSkill(cin.skillId);
    const isDash = isMeleeDashSkill(cin.skillId);
    const isMelee = isLeap || isDash;
    const wEnd = 0.26;
    const aEnd = 0.5;
    const sEnd = 0.82;
    const fEnd = 0.91;

    if (prog < wEnd) {
      cin.subPhase = 'windup';
      cin.phaseProgress = clamp01(prog / wEnd);
      cin.timeScale = 0.92;
      cin.heroOffsetFwd = isMelee
        ? -0.4 * easeOutCubic(cin.phaseProgress)
        : 0.25 * easeOutCubic(cin.phaseProgress);
      cin.heroOffsetSide = 0;
      cin.heroJumpY = 0;
    } else if (prog < aEnd) {
      cin.subPhase = 'approach';
      cin.phaseProgress = clamp01((prog - wEnd) / (aEnd - wEnd));
      cin.timeScale = 0.95;
      if (!state.spellMidSfxFired && cin.phaseProgress >= 0.3) {
        state.spellMidSfxFired = true;
        soundEngine.playSwing(true);
      }
      const e = easeInOutQuad(cin.phaseProgress);
      if (isLeap) {
        cin.heroOffsetFwd = lerp(-0.4, 4.65, e);
        cin.heroOffsetSide = lerp(0, targetSide * 0.85, e);
        cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 2.45;
      } else if (isDash) {
        cin.heroOffsetFwd = lerp(-0.4, 4.75, e);
        cin.heroOffsetSide = lerp(0, targetSide * 0.85, e);
        cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 0.35;
      } else {
        cin.heroOffsetFwd = lerp(0.25, 1.25, e);
        cin.heroOffsetSide = 0;
        cin.heroJumpY = 0;
      }
    } else if (prog < sEnd) {
      cin.subPhase = 'impact_slowmo';
      cin.phaseProgress = clamp01((prog - aEnd) / (sEnd - aEnd));
      if (!cin.impactTriggered) {
        cin.impactTriggered = true;
        cin.hitStopTimer = 0.11;
        onImpact();
      }
      cin.timeScale = 0.22;
      if (isMelee) {
        cin.heroOffsetFwd =
          (isLeap ? 4.65 : 4.75) + 0.3 * easeOutCubic(cin.phaseProgress);
        cin.heroOffsetSide = targetSide * 0.85;
        cin.heroJumpY = 0;
      } else {
        cin.heroOffsetFwd = 1.25;
        cin.heroOffsetSide = 0;
        cin.heroJumpY = 0;
      }
    } else if (prog < fEnd) {
      cin.subPhase = 'follow_through';
      cin.phaseProgress = clamp01((prog - sEnd) / (fEnd - sEnd));
      cin.timeScale = lerp(0.35, 1.0, cin.phaseProgress);
    } else {
      cin.subPhase = 'return';
      cin.phaseProgress = clamp01((prog - fEnd) / (1 - fEnd));
      cin.timeScale = 1.0;
      const e = easeInOutQuad(cin.phaseProgress);
      const startFwd = isLeap ? 4.95 : isDash ? 5.05 : 1.25;
      const startSide = isMelee ? targetSide * 0.85 : 0;
      cin.heroOffsetFwd = lerp(startFwd, 0, e);
      cin.heroOffsetSide = lerp(startSide, 0, e);
      cin.heroJumpY = isMelee ? Math.sin(cin.phaseProgress * Math.PI) * 0.5 : 0;
    }
  } else {
    const wEnd = 0.28;
    const aEnd = 0.45;
    const sEnd = 0.76;
    const fEnd = 0.9;
    if (prog < wEnd) {
      cin.subPhase = 'windup';
      cin.phaseProgress = clamp01(prog / wEnd);
      cin.timeScale = 1.0;
      cin.heroOffsetFwd = lerp(0, 0.38, easeOutCubic(cin.phaseProgress));
    } else if (prog < aEnd) {
      cin.subPhase = 'approach';
      cin.phaseProgress = clamp01((prog - wEnd) / (aEnd - wEnd));
      cin.timeScale = 0.9;
      cin.heroOffsetFwd = 0.38;
    } else if (prog < sEnd) {
      cin.subPhase = 'impact_slowmo';
      cin.phaseProgress = clamp01((prog - aEnd) / (sEnd - aEnd));
      if (!cin.impactTriggered) {
        cin.impactTriggered = true;
        onImpact();
      }
      cin.timeScale = kind === 'consumable' ? 0.65 : 0.45;
      cin.heroOffsetFwd = 0.38;
    } else if (prog < fEnd) {
      cin.subPhase = 'follow_through';
      cin.phaseProgress = clamp01((prog - sEnd) / (fEnd - sEnd));
      cin.timeScale = lerp(0.65, 1.0, cin.phaseProgress);
    } else {
      cin.subPhase = 'return';
      cin.phaseProgress = clamp01((prog - fEnd) / (1 - fEnd));
      cin.timeScale = 1.0;
      cin.heroOffsetFwd = lerp(0.38, 0, easeInOutQuad(cin.phaseProgress));
    }
  }

  runtimeState.battle.slowMoFactor = cin.timeScale;
  return { finished: prog >= 1, timeScale: cin.timeScale, inHitStop: false };
}

export function stepCounterCinematicFrame(
  dt: number,
  state: CinematicProgressState,
  activeEnemyIndex: number,
  enemiesCount: number,
  onImpact: () => void
): CinematicStepResult {
  const cin = runtimeState.battle.cinematic;
  if (cin.hitStopTimer > 0) {
    cin.hitStopTimer = Math.max(0, cin.hitStopTimer - dt);
    cin.timeScale = 0.04;
    runtimeState.battle.slowMoFactor = 0.04;
    return { finished: false, timeScale: 0.04, inHitStop: true };
  }

  state.elapsed += dt;
  const prog = clamp01(state.elapsed / BATTLE_TIMINGS.COUNTER_ANIM_DURATION);
  cin.progress = prog;

  const targetSide = getBattleEnemySlotOffset(
    activeEnemyIndex,
    Math.max(1, enemiesCount)
  ).lateral;
  const wEnd = 0.24;
  const aEnd = 0.46;
  const sEnd = 0.78;
  const fEnd = 0.9;

  if (prog < wEnd) {
    cin.subPhase = 'windup';
    cin.phaseProgress = clamp01(prog / wEnd);
    cin.timeScale = 0.15;
    cin.heroOffsetFwd = -0.25 * easeOutCubic(cin.phaseProgress);
    cin.heroOffsetSide = 0;
    cin.heroJumpY = 0;
    cin.enemyLungeFwd = lerp(3.4, 2.2, easeOutCubic(cin.phaseProgress));
    cin.enemyLungeSide = lerp(cin.enemyLungeSide, 0, cin.phaseProgress * 0.4);
  } else if (prog < aEnd) {
    cin.subPhase = 'approach';
    cin.phaseProgress = clamp01((prog - wEnd) / (aEnd - wEnd));
    cin.timeScale = 0.85;
    const e = easeInOutQuad(cin.phaseProgress);
    cin.heroOffsetFwd = lerp(-0.25, 4.75, e);
    cin.heroOffsetSide = lerp(0, targetSide * 0.85, e);
    cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 1.15;
    cin.enemyLungeFwd = lerp(2.2, 0, e);
    cin.enemyLungeSide = 0;
  } else if (prog < sEnd) {
    cin.subPhase = 'impact_slowmo';
    cin.phaseProgress = clamp01((prog - aEnd) / (sEnd - aEnd));
    if (!cin.impactTriggered) {
      cin.impactTriggered = true;
      cin.hitStopTimer = 0.12;
      onImpact();
    }
    cin.timeScale = 0.18;
    cin.heroOffsetFwd = 4.75 + 0.4 * easeOutCubic(cin.phaseProgress);
    cin.heroOffsetSide = targetSide * 0.85;
    cin.heroJumpY = 0;
    cin.enemyLungeFwd = 0;
    cin.enemyLungeSide = 0;
  } else if (prog < fEnd) {
    cin.subPhase = 'follow_through';
    cin.phaseProgress = clamp01((prog - sEnd) / (fEnd - sEnd));
    cin.timeScale = lerp(0.32, 1.0, cin.phaseProgress);
  } else {
    cin.subPhase = 'return';
    cin.phaseProgress = clamp01((prog - fEnd) / (1 - fEnd));
    cin.timeScale = 1.0;
    const e = easeInOutQuad(cin.phaseProgress);
    cin.heroOffsetFwd = lerp(5.15, 0, e);
    cin.heroOffsetSide = lerp(targetSide * 0.85, 0, e);
    cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 0.55;
  }

  runtimeState.battle.slowMoFactor = cin.timeScale;
  return { finished: prog >= 1, timeScale: cin.timeScale, inHitStop: false };
}

export function stepEnemyTelegraphLungeFrame(
  nextProgress: number,
  enemyIndex: number,
  enemySlotSign: number,
  beatOutcome: '' | 'parry' | 'dodge' | 'hit'
): void {
  const cin = runtimeState.battle.cinematic;
  cin.kind = 'enemy_lunge';
  cin.targetIndex = enemyIndex;
  cin.progress = nextProgress;

  if (nextProgress < 0.36) {
    cin.subPhase = 'windup';
    cin.phaseProgress = clamp01(nextProgress / 0.36);
    cin.enemyLungeFwd = -0.55 * easeOutCubic(cin.phaseProgress);
    cin.enemyLungeSide = 0;
  } else if (nextProgress < 0.82) {
    cin.subPhase = 'approach';
    cin.phaseProgress = clamp01((nextProgress - 0.36) / (0.82 - 0.36));
    const e = easeInOutQuad(cin.phaseProgress);
    cin.enemyLungeFwd = lerp(-0.55, 4.45, e);
    cin.enemyLungeSide = lerp(0, -enemySlotSign * 0.65, e);
  } else {
    cin.subPhase = 'follow_through';
    cin.phaseProgress = clamp01((nextProgress - 0.82) / 0.18);
    cin.enemyLungeFwd = lerp(
      4.45,
      beatOutcome === 'parry' ? 3.1 : 2.2,
      easeOutCubic(cin.phaseProgress)
    );
    cin.enemyLungeSide = lerp(
      -enemySlotSign * 0.65,
      -enemySlotSign * 0.25,
      cin.phaseProgress
    );
  }
}

export function stepEnemyTelegraphRetreatFrame(
  dt: number,
  pauseTimer: number,
  willCounterNext: boolean
): void {
  if (willCounterNext) return;
  const cin = runtimeState.battle.cinematic;
  cin.subPhase = 'return';
  cin.phaseProgress = clamp01(1 - pauseTimer / BATTLE_TIMINGS.TELEGRAPH_BEAT_PAUSE);
  cin.enemyLungeFwd = lerp(cin.enemyLungeFwd, 0, Math.min(1, dt * 12));
  cin.enemyLungeSide = lerp(cin.enemyLungeSide, 0, Math.min(1, dt * 12));
}

export function stepFeintStutterFrame(feintStutterTimer: number): void {
  const cin = runtimeState.battle.cinematic;
  cin.timeScale = 0.14;
  runtimeState.battle.slowMoFactor = 0.14;
  cin.enemyLungeFwd = 0.35 + Math.sin(feintStutterTimer * 44) * 0.08;
}
