import {
  type BattleCinematicRuntime,
  getBattleEnemySlotOffset,
  runtimeState,
} from '../../state/gameStore';
import { soundEngine } from '../audio/soundEngine';
import { BATTLE_TIMINGS } from './battleStateMachine';

// ============================================================================
// BATTLE CINEMATICS (Phase 1.3)
// Keyframed BD camera & actor motion curves for attacks, skills, ultimates,
// parry/cyan-interrupt counters, ship actions, posture shifts & enemy lunges.
// Calibrated hitstop window: 45–90 ms (0.045–0.090 s).
// ============================================================================

export const HITSTOP_CALIBRATION = {
  BASIC_NORMAL: 0.055,
  BASIC_CRIT: 0.078,
  SKILL_NORMAL: 0.068,
  SKILL_CRIT: 0.082,
  ULTIMATE: 0.09,
  PARRY_COUNTER: 0.088,
  INTERRUPT_COUNTER: 0.082,
  SHIP_HARPON: 0.072,
  SHIP_ACTION: 0.052,
  POSTURE_SHIFT: 0.045,
} as const;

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

export function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

export function isMeleeLeapSkill(skillId: string): boolean {
  return skillId === 'brise-menhir' || skillId === 'seisme-alignements';
}

export function isMeleeDashSkill(skillId: string): boolean {
  return skillId === 'estoc-ecume' || skillId === 'moisson-seuil';
}

export function isUltimateSkill(skillId: string): boolean {
  return (
    skillId === 'seisme-alignements' ||
    skillId === 'vague-iroise' ||
    skillId === 'requiem-ys' ||
    skillId === 'moisson-seuil'
  );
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

export type BattleCameraCue =
  | 'wide'
  | 'hero_focus'
  | 'hero_lunge'
  | 'hero_cast'
  | 'ultimate'
  | 'parry_counter'
  | 'interrupt_counter'
  | 'enemy_lunge'
  | 'ship_action'
  | 'posture_shift';

export interface BattleCameraTransform {
  cue: BattleCameraCue;
  offsetX: number;
  offsetY: number;
  zoom: number;
  tiltRad: number;
  lookAtX: number;
  lookAtY: number;
  speedLines: number;
}

export function resolveBattleCameraCue(cinematic: BattleCinematicRuntime): BattleCameraCue {
  switch (cinematic.kind) {
    case 'parry_counter':
      return 'parry_counter';
    case 'interrupt_counter':
      return 'interrupt_counter';
    case 'ship_action':
      return 'ship_action';
    case 'posture_shift':
      return 'posture_shift';
    case 'enemy_lunge':
      return 'enemy_lunge';
    case 'skill':
      if (isUltimateSkill(cinematic.skillId)) return 'ultimate';
      if (isMeleeLeapSkill(cinematic.skillId) || isMeleeDashSkill(cinematic.skillId)) {
        return 'hero_lunge';
      }
      return 'hero_cast';
    case 'basic_attack':
      return 'hero_lunge';
    case 'lantern_heal':
    case 'consumable':
      return 'hero_focus';
    default:
      return 'wide';
  }
}

/**
 * Computes Franco-Belgian BD cinematic camera framing for `Plate25dScene`:
 * - Smooth lateral approach tracking toward attacker / target
 * - Dramatic closeup zooms & dynamic Dutch tilt on Ultimates, Counters & Interrupts
 * - Authentic rhythmic sea-swell heave/roll when fighting on `sea_battle`
 * - Guaranteed within safe cover overscan so black edges never appear
 */
export function computeBattleCameraTransform(
  cue: BattleCameraCue | null | undefined,
  cinematic: BattleCinematicRuntime,
  zoomPulse: number,
  seaSwellPhase: number,
  isSeaBattle: boolean
): BattleCameraTransform {
  const activeCue: BattleCameraCue =
    cue && cue !== 'wide' ? cue : resolveBattleCameraCue(cinematic);
  const zp = clamp01(zoomPulse);
  const p = clamp01(cinematic.progress);
  const sub = cinematic.subPhase;
  const subP = clamp01(cinematic.phaseProgress);

  let offsetX = 0;
  let offsetY = 0;
  let zoom = 1.0 + zp * 0.12;
  let tiltRad = 0;
  let lookAtX = 0;
  let lookAtY = 0;
  let speedLines = zp * 0.45;

  // Envelope fades smoothly back to wide framing on 'return'
  const returnEase = sub === 'return' ? 1 - easeInOutQuad(subP) : 1;

  if (activeCue === 'ultimate') {
    const impactBoost = sub === 'impact_slowmo' ? 1 : sub === 'approach' ? easeOutCubic(subP) * 0.85 : 0.45;
    const isHeroWindup = sub === 'windup';
    offsetX = (isHeroWindup ? -0.95 * easeOutCubic(subP) : lerp(-0.55, 0.88, easeInOutQuad(p))) * returnEase;
    offsetY = (sub === 'impact_slowmo' ? 0.24 : 0.14) * returnEase;
    zoom = 1.0 + (0.09 + impactBoost * 0.13) * returnEase + zp * 0.08;
    tiltRad = (isHeroWindup ? -0.028 : 0.036 * impactBoost) * returnEase;
    lookAtX = offsetX * 0.65;
    lookAtY = offsetY * 0.5;
    speedLines = Math.max(speedLines, (sub === 'impact_slowmo' ? 0.95 : sub === 'approach' ? 0.65 : 0.3) * returnEase);
  } else if (activeCue === 'parry_counter' || activeCue === 'interrupt_counter') {
    const isInterrupt = activeCue === 'interrupt_counter';
    const peak = sub === 'impact_slowmo' ? 1.0 : sub === 'approach' ? easeOutCubic(subP) * 0.9 : 0.55;
    offsetX = lerp(-0.62, 0.78, easeInOutQuad(p)) * returnEase;
    offsetY = 0.18 * peak * returnEase;
    zoom = 1.0 + (0.08 + peak * (isInterrupt ? 0.13 : 0.14)) * returnEase + zp * 0.08;
    tiltRad = (isInterrupt ? -0.034 : 0.038) * peak * returnEase;
    lookAtX = offsetX * 0.7;
    lookAtY = 0.1 * peak * returnEase;
    speedLines = Math.max(speedLines, (sub === 'impact_slowmo' ? 0.92 : 0.52) * returnEase);
  } else if (activeCue === 'hero_lunge') {
    const fwdFrac = clamp01(cinematic.heroOffsetFwd / 5.2);
    offsetX = lerp(-0.35, 0.72, fwdFrac) * returnEase;
    offsetY = Math.min(0.28, cinematic.heroJumpY * 0.1) * returnEase;
    zoom = 1.0 + (0.04 + fwdFrac * 0.09 + (cinematic.isCrit ? 0.04 : 0)) * returnEase + zp * 0.09;
    tiltRad = (sub === 'impact_slowmo' ? 0.026 : -0.014 * fwdFrac) * returnEase;
    lookAtX = offsetX * 0.55;
    lookAtY = offsetY * 0.4;
    speedLines = Math.max(speedLines, (sub === 'impact_slowmo' && cinematic.isCrit ? 0.72 : sub === 'approach' ? 0.32 : 0) * returnEase);
  } else if (activeCue === 'hero_cast') {
    const focus = sub === 'windup' ? easeOutCubic(subP) : sub === 'impact_slowmo' ? 1 : 0.7;
    offsetX = (sub === 'impact_slowmo' || sub === 'follow_through' ? 0.46 : -0.58 * focus) * returnEase;
    offsetY = 0.16 * focus * returnEase;
    zoom = 1.0 + (0.06 + focus * 0.07) * returnEase + zp * 0.08;
    tiltRad = (sub === 'windup' ? -0.02 : 0.018) * returnEase;
    lookAtX = offsetX * 0.5;
    lookAtY = 0.12 * returnEase;
    speedLines = Math.max(speedLines, (sub === 'impact_slowmo' ? 0.52 : 0.18) * returnEase);
  } else if (activeCue === 'ship_action') {
    const isHarpon = cinematic.skillId === 'harpon_proue';
    const isHelm = cinematic.skillId === 'manoeuvre_barre';
    const focus = sub === 'impact_slowmo' ? 1 : sub === 'approach' ? easeOutCubic(subP) : 0.55;
    offsetX = (isHelm ? -0.52 : isHarpon ? lerp(-0.5, 0.72, p) : 0.18) * returnEase;
    offsetY = (isHelm ? -0.1 : 0.16) * focus * returnEase;
    zoom = 1.0 + (0.06 + focus * (isHarpon ? 0.1 : 0.07)) * returnEase + zp * 0.07;
    tiltRad = (isHelm ? -0.044 : isHarpon ? 0.024 : 0.016) * focus * returnEase;
    lookAtX = offsetX * 0.6;
    lookAtY = offsetY * 0.5;
    speedLines = Math.max(speedLines, (isHarpon && sub === 'impact_slowmo' ? 0.75 : 0.35) * returnEase);
  } else if (activeCue === 'posture_shift') {
    const pulse = Math.sin(p * Math.PI);
    offsetX = -0.62 * pulse;
    offsetY = 0.14 * pulse;
    zoom = 1.0 + 0.095 * pulse + zp * 0.05;
    tiltRad = -0.022 * pulse;
    lookAtX = -0.42 * pulse;
    lookAtY = 0.08 * pulse;
    speedLines = Math.max(speedLines, 0.36 * pulse);
  } else if (activeCue === 'hero_focus') {
    const pulse = Math.sin(p * Math.PI);
    offsetX = -0.56 * pulse;
    offsetY = 0.12 * pulse;
    zoom = 1.0 + 0.08 * pulse + zp * 0.05;
    tiltRad = -0.014 * pulse;
    lookAtX = -0.36 * pulse;
    lookAtY = 0.06 * pulse;
  } else if (activeCue === 'enemy_lunge') {
    const lungeFrac = clamp01(cinematic.enemyLungeFwd / 4.5);
    // Keep camera framed cleanly between enemy and hero so QTE timing stays 100% readable!
    offsetX = lerp(0.45, -0.32, lungeFrac) * returnEase;
    offsetY = 0.04 * lungeFrac * returnEase;
    zoom = 1.0 + (0.03 + lungeFrac * 0.06) * returnEase + zp * 0.07;
    tiltRad = -0.016 * lungeFrac * returnEase;
    lookAtX = offsetX * 0.45;
    lookAtY = 0;
  }

  // Subtle Atlantic swell heave & roll during `sea_battle` (never breaks QTE framing)
  if (isSeaBattle) {
    const swellRoll = Math.sin(seaSwellPhase) * 0.016 + Math.sin(seaSwellPhase * 2.1 + 0.8) * 0.005;
    const swellHeave = Math.sin(seaSwellPhase - 0.55) * 0.11;
    const swellSurge = Math.cos(seaSwellPhase * 0.5) * 0.07;
    offsetX += swellSurge;
    offsetY += swellHeave;
    tiltRad += swellRoll;
    // Slight safety zoom floor on sea_battle so pitch/roll never exposes edges
    zoom = Math.max(1.03, zoom);
  }

  // Clamp strictly within overscan safety bounds (plate overscan = 1.12+)
  return {
    cue: activeCue,
    offsetX: Math.max(-1.35, Math.min(1.35, offsetX)),
    offsetY: Math.max(-0.55, Math.min(0.55, offsetY)),
    zoom: Math.max(1.0, Math.min(1.26, zoom)),
    tiltRad: Math.max(-0.065, Math.min(0.065, tiltRad)),
    lookAtX: Math.max(-0.95, Math.min(0.95, lookAtX)),
    lookAtY: Math.max(-0.4, Math.min(0.4, lookAtY)),
    speedLines: clamp01(speedLines),
  };
}

export function stepPlayerCinematicFrame(
  dt: number,
  state: CinematicProgressState,
  kind: 'basic_attack' | 'skill' | 'lantern_heal' | 'consumable' | 'ship_action' | 'posture_shift',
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

  // Respect runtime `cin.kind` when caller routed ship_action/posture_shift via consumable fallback
  const effectiveKind =
    cin.kind === 'ship_action' || cin.kind === 'posture_shift' ? cin.kind : kind;

  if (effectiveKind === 'basic_attack') {
    const wEnd = 0.22;
    const aEnd = 0.46;
    const sEnd = 0.76;
    const fEnd = 0.88;
    if (prog < wEnd) {
      cin.subPhase = 'windup';
      cin.phaseProgress = clamp01(prog / wEnd);
      cin.timeScale = 1.0;
      cin.heroOffsetFwd = -0.38 * easeOutCubic(cin.phaseProgress);
      cin.heroOffsetSide = 0;
      cin.heroJumpY = 0;
    } else if (prog < aEnd) {
      cin.subPhase = 'approach';
      cin.phaseProgress = clamp01((prog - wEnd) / (aEnd - wEnd));
      cin.timeScale = 1.0;
      const e = easeInOutQuad(cin.phaseProgress);
      cin.heroOffsetFwd = lerp(-0.38, 4.85, e);
      cin.heroOffsetSide = lerp(0, targetSide * 0.85, e);
      cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 0.58;
    } else if (prog < sEnd) {
      cin.subPhase = 'impact_slowmo';
      cin.phaseProgress = clamp01((prog - aEnd) / (sEnd - aEnd));
      if (!cin.impactTriggered) {
        cin.impactTriggered = true;
        cin.hitStopTimer = cin.isCrit
          ? HITSTOP_CALIBRATION.BASIC_CRIT
          : HITSTOP_CALIBRATION.BASIC_NORMAL;
        onImpact();
      }
      cin.timeScale = cin.isCrit ? 0.18 : 0.24;
      cin.heroOffsetFwd = 4.85 + 0.36 * easeOutCubic(cin.phaseProgress);
      cin.heroOffsetSide = targetSide * 0.85;
      cin.heroJumpY = 0;
    } else if (prog < fEnd) {
      cin.subPhase = 'follow_through';
      cin.phaseProgress = clamp01((prog - sEnd) / (fEnd - sEnd));
      cin.timeScale = lerp(0.34, 1.0, cin.phaseProgress);
      cin.heroOffsetFwd = 5.21;
      cin.heroOffsetSide = targetSide * 0.85;
      cin.heroJumpY = 0;
    } else {
      cin.subPhase = 'return';
      cin.phaseProgress = clamp01((prog - fEnd) / (1 - fEnd));
      cin.timeScale = 1.0;
      const e = easeInOutQuad(cin.phaseProgress);
      cin.heroOffsetFwd = lerp(5.21, 0, e);
      cin.heroOffsetSide = lerp(targetSide * 0.85, 0, e);
      cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 0.45;
    }
  } else if (effectiveKind === 'skill') {
    const isUltimate = isUltimateSkill(cin.skillId);
    const isLeap = isMeleeLeapSkill(cin.skillId);
    const isDash = isMeleeDashSkill(cin.skillId);
    const isMelee = isLeap || isDash;
    const wEnd = isUltimate ? 0.28 : 0.25;
    const aEnd = isUltimate ? 0.52 : 0.49;
    const sEnd = isUltimate ? 0.84 : 0.80;
    const fEnd = 0.91;

    if (prog < wEnd) {
      cin.subPhase = 'windup';
      cin.phaseProgress = clamp01(prog / wEnd);
      cin.timeScale = isUltimate ? 0.82 : 0.92;
      cin.heroOffsetFwd = isMelee
        ? -0.48 * easeOutCubic(cin.phaseProgress)
        : 0.3 * easeOutCubic(cin.phaseProgress);
      cin.heroOffsetSide = 0;
      cin.heroJumpY = isUltimate && !isMelee ? Math.sin(cin.phaseProgress * Math.PI * 0.5) * 0.35 : 0;
    } else if (prog < aEnd) {
      cin.subPhase = 'approach';
      cin.phaseProgress = clamp01((prog - wEnd) / (aEnd - wEnd));
      cin.timeScale = isUltimate ? 0.92 : 0.96;
      if (!state.spellMidSfxFired && cin.phaseProgress >= 0.3) {
        state.spellMidSfxFired = true;
        soundEngine.playSwing(true);
      }
      const e = easeInOutQuad(cin.phaseProgress);
      if (isLeap) {
        cin.heroOffsetFwd = lerp(-0.48, isUltimate ? 4.25 : 4.65, e);
        cin.heroOffsetSide = lerp(0, isUltimate ? 0 : targetSide * 0.85, e);
        cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * (isUltimate ? 2.85 : 2.45);
      } else if (isDash) {
        cin.heroOffsetFwd = lerp(-0.48, 4.8, e);
        cin.heroOffsetSide = lerp(0, targetSide * 0.85, e);
        cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 0.42;
      } else {
        cin.heroOffsetFwd = lerp(0.3, isUltimate ? 1.55 : 1.25, e);
        cin.heroOffsetSide = 0;
        cin.heroJumpY = isUltimate ? lerp(0.35, 0.52, e) : Math.sin(cin.phaseProgress * Math.PI) * 0.22;
      }
    } else if (prog < sEnd) {
      cin.subPhase = 'impact_slowmo';
      cin.phaseProgress = clamp01((prog - aEnd) / (sEnd - aEnd));
      if (!cin.impactTriggered) {
        cin.impactTriggered = true;
        cin.hitStopTimer = isUltimate
          ? HITSTOP_CALIBRATION.ULTIMATE
          : cin.isCrit
            ? HITSTOP_CALIBRATION.SKILL_CRIT
            : HITSTOP_CALIBRATION.SKILL_NORMAL;
        onImpact();
      }
      cin.timeScale = isUltimate ? 0.16 : 0.22;
      if (isMelee) {
        const apex = isLeap ? (isUltimate ? 4.25 : 4.65) : 4.8;
        cin.heroOffsetFwd = apex + 0.34 * easeOutCubic(cin.phaseProgress);
        cin.heroOffsetSide = isUltimate && isLeap ? 0 : targetSide * 0.85;
        cin.heroJumpY = 0;
      } else {
        cin.heroOffsetFwd = isUltimate ? 1.55 : 1.25;
        cin.heroOffsetSide = 0;
        cin.heroJumpY = isUltimate ? lerp(0.52, 0.12, easeOutCubic(cin.phaseProgress)) : 0;
      }
    } else if (prog < fEnd) {
      cin.subPhase = 'follow_through';
      cin.phaseProgress = clamp01((prog - sEnd) / (fEnd - sEnd));
      cin.timeScale = lerp(0.35, 1.0, cin.phaseProgress);
      if (!isMelee) cin.heroJumpY = lerp(cin.heroJumpY, 0, cin.phaseProgress);
    } else {
      cin.subPhase = 'return';
      cin.phaseProgress = clamp01((prog - fEnd) / (1 - fEnd));
      cin.timeScale = 1.0;
      const e = easeInOutQuad(cin.phaseProgress);
      const startFwd = isLeap ? (isUltimate ? 4.59 : 4.99) : isDash ? 5.14 : isUltimate ? 1.55 : 1.25;
      const startSide = isMelee && !(isUltimate && isLeap) ? targetSide * 0.85 : 0;
      cin.heroOffsetFwd = lerp(startFwd, 0, e);
      cin.heroOffsetSide = lerp(startSide, 0, e);
      cin.heroJumpY = isMelee ? Math.sin(cin.phaseProgress * Math.PI) * 0.5 : 0;
    }
  } else if (effectiveKind === 'ship_action') {
    const isHarpon = cin.skillId === 'harpon_proue';
    const isHelm = cin.skillId === 'manoeuvre_barre';
    const wEnd = 0.22;
    const aEnd = 0.44;
    const sEnd = 0.78;
    const fEnd = 0.90;
    if (prog < wEnd) {
      cin.subPhase = 'windup';
      cin.phaseProgress = clamp01(prog / wEnd);
      cin.timeScale = 0.95;
      cin.heroOffsetFwd = (isHelm ? -0.55 : 0.45) * easeOutCubic(cin.phaseProgress);
      cin.heroJumpY = 0;
    } else if (prog < aEnd) {
      cin.subPhase = 'approach';
      cin.phaseProgress = clamp01((prog - wEnd) / (aEnd - wEnd));
      cin.timeScale = 0.92;
      cin.heroOffsetFwd = lerp(isHelm ? -0.55 : 0.45, isHelm ? -0.95 : 1.15, easeOutCubic(cin.phaseProgress));
      cin.heroJumpY = isHelm ? Math.sin(cin.phaseProgress * Math.PI) * 0.28 : 0;
    } else if (prog < sEnd) {
      cin.subPhase = 'impact_slowmo';
      cin.phaseProgress = clamp01((prog - aEnd) / (sEnd - aEnd));
      if (!cin.impactTriggered) {
        cin.impactTriggered = true;
        cin.hitStopTimer = isHarpon
          ? HITSTOP_CALIBRATION.SHIP_HARPON
          : HITSTOP_CALIBRATION.SHIP_ACTION;
        onImpact();
      }
      cin.timeScale = isHarpon ? 0.25 : 0.45;
      cin.heroOffsetFwd = isHelm ? -0.95 : 1.15 - (isHarpon ? 0.35 * easeOutCubic(cin.phaseProgress) : 0);
      cin.heroJumpY = 0;
    } else if (prog < fEnd) {
      cin.subPhase = 'follow_through';
      cin.phaseProgress = clamp01((prog - sEnd) / (fEnd - sEnd));
      cin.timeScale = lerp(0.55, 1.0, cin.phaseProgress);
    } else {
      cin.subPhase = 'return';
      cin.phaseProgress = clamp01((prog - fEnd) / (1 - fEnd));
      cin.timeScale = 1.0;
      cin.heroOffsetFwd = lerp(cin.heroOffsetFwd, 0, easeInOutQuad(cin.phaseProgress));
      cin.heroJumpY = 0;
    }
  } else if (effectiveKind === 'posture_shift') {
    const wEnd = 0.32;
    const sEnd = 0.72;
    if (prog < wEnd) {
      cin.subPhase = 'windup';
      cin.phaseProgress = clamp01(prog / wEnd);
      cin.timeScale = 0.85;
      cin.heroOffsetFwd = -0.25 * easeOutCubic(cin.phaseProgress);
      cin.heroJumpY = 0.16 * easeOutCubic(cin.phaseProgress);
    } else if (prog < sEnd) {
      cin.subPhase = 'impact_slowmo';
      cin.phaseProgress = clamp01((prog - wEnd) / (sEnd - wEnd));
      if (!cin.impactTriggered) {
        cin.impactTriggered = true;
        cin.hitStopTimer = HITSTOP_CALIBRATION.POSTURE_SHIFT;
        onImpact();
      }
      cin.timeScale = 0.55;
      cin.heroOffsetFwd = lerp(-0.25, 0.32, easeOutBack(cin.phaseProgress));
      cin.heroJumpY = lerp(0.16, 0, easeOutCubic(cin.phaseProgress));
    } else {
      cin.subPhase = 'return';
      cin.phaseProgress = clamp01((prog - sEnd) / (1 - sEnd));
      cin.timeScale = 1.0;
      cin.heroOffsetFwd = lerp(0.32, 0, easeInOutQuad(cin.phaseProgress));
      cin.heroJumpY = 0;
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
      cin.timeScale = effectiveKind === 'consumable' ? 0.65 : 0.45;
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

  const isInterrupt = cin.kind === 'interrupt_counter';
  const targetSide = getBattleEnemySlotOffset(
    activeEnemyIndex,
    Math.max(1, enemiesCount)
  ).lateral;
  const wEnd = isInterrupt ? 0.2 : 0.24;
  const aEnd = isInterrupt ? 0.44 : 0.46;
  const sEnd = 0.78;
  const fEnd = 0.9;

  if (prog < wEnd) {
    cin.subPhase = 'windup';
    cin.phaseProgress = clamp01(prog / wEnd);
    cin.timeScale = 0.16;
    cin.heroOffsetFwd = -0.3 * easeOutCubic(cin.phaseProgress);
    cin.heroOffsetSide = 0;
    cin.heroJumpY = 0;
    cin.enemyLungeFwd = lerp(3.4, 2.1, easeOutCubic(cin.phaseProgress));
    cin.enemyLungeSide = lerp(cin.enemyLungeSide, 0, cin.phaseProgress * 0.4);
  } else if (prog < aEnd) {
    cin.subPhase = 'approach';
    cin.phaseProgress = clamp01((prog - wEnd) / (aEnd - wEnd));
    cin.timeScale = 0.88;
    const e = easeInOutQuad(cin.phaseProgress);
    cin.heroOffsetFwd = lerp(-0.3, isInterrupt ? 4.35 : 4.75, e);
    cin.heroOffsetSide = lerp(0, targetSide * 0.85, e);
    cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * (isInterrupt ? 0.85 : 1.18);
    cin.enemyLungeFwd = lerp(2.1, 0, e);
    cin.enemyLungeSide = 0;
  } else if (prog < sEnd) {
    cin.subPhase = 'impact_slowmo';
    cin.phaseProgress = clamp01((prog - aEnd) / (sEnd - aEnd));
    if (!cin.impactTriggered) {
      cin.impactTriggered = true;
      cin.hitStopTimer = isInterrupt
        ? HITSTOP_CALIBRATION.INTERRUPT_COUNTER
        : HITSTOP_CALIBRATION.PARRY_COUNTER;
      onImpact();
    }
    cin.timeScale = 0.18;
    cin.heroOffsetFwd = (isInterrupt ? 4.35 : 4.75) + 0.42 * easeOutCubic(cin.phaseProgress);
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
    cin.heroOffsetFwd = lerp(isInterrupt ? 4.77 : 5.17, 0, e);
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
  beatOutcome: '' | 'parry' | 'dodge' | 'interrupt' | 'hit'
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
      beatOutcome === 'parry' || beatOutcome === 'interrupt' ? 3.1 : 2.2,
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
