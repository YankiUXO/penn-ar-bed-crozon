import type { ClassId } from '../../config/classes';
import {
  COMBAT_DOMAINS,
  type CombatDomainId,
  type CombatVfxId,
  type ElementalReactionId,
  type ElementalReactionResult,
  getSlashVfxForDomain,
} from '../../config/combatDomains';
import type { PostureDef } from '../../config/postures';
import { SHIP_ACTIONS, type ShipActionId } from '../../config/shipActions';
import { eventBus } from '../../state/eventBus';
import {
  type BattleAttackKind,
  type BattleCinematicKind,
  type BattleEnemyState,
  type BattleFloatingPopup,
  type BattleHeroAnim,
  type BattlePhase,
  type BattleState,
  createIdleBattleCinematic,
  getBattleEnemySlotOffset,
  runtimeState,
} from '../../state/gameStore';
import { musicEngine } from '../audio/musicEngine';
import { soundEngine } from '../audio/soundEngine';
import {
  type CinematicProgressState,
  type CinematicStepResult,
  isMeleeDashSkill,
  isMeleeLeapSkill,
  stepCounterCinematicFrame,
  stepEnemyTelegraphLungeFrame,
  stepEnemyTelegraphRetreatFrame,
  stepFeintStutterFrame,
  stepPlayerCinematicFrame,
} from './battleCinematics';
import { BATTLE_TIMINGS } from './battleStateMachine';

// ============================================================================
// BATTLE CHOREOGRAPHER
// Owns camera cues/punches, hitstop, VFX/SFX triggers, actor poses,
// runtime timers, and floating combat text / callout sequencing.
// ============================================================================

export type BattleImpactFrameTone = 'gold' | 'crimson' | 'cyan' | 'ink';
export type BattleTelegraphTone = 'none' | 'gold' | 'crimson' | 'cyan';
export type BattleVfxTarget =
  | 'hero'
  | 'enemy0'
  | 'enemy1'
  | 'enemy2'
  | 'all_enemies'
  | 'stage';

export interface BattleVfxSpawnParams {
  vfxId: CombatVfxId;
  domain: CombatDomainId;
  target: BattleVfxTarget;
  colorHex?: string;
  intensity?: number;
  label?: string;
}

const MAX_VFX_QUEUE_SIZE = 64;

type ExtendedSoundEngine = typeof soundEngine & {
  playSlowMoImpact?: (heavy?: boolean) => void;
  playSpellCharge?: (classId: string) => void;
  playCrimsonTelegraph?: () => void;
  playFeintStutterCue?: () => void;
  playStrikeImpactCue?: (isCrimson?: boolean) => void;
  playImpactFrame?: (tone?: BattleImpactFrameTone) => void;
  playDomainImpact?: (domain: CombatDomainId, heavy?: boolean) => void;
  playPostureShift?: (domain: CombatDomainId) => void;
  playCyanTelegraph?: () => void;
  playCyanInterrupt?: () => void;
  playElementalReaction?: (reactionId: ElementalReactionId | string) => void;
  playShipAction?: (actionId: ShipActionId | string) => void;
};

const sfx = soundEngine as ExtendedSoundEngine;

const REACTION_DOMAIN_MAP: Record<ElementalReactionId, CombatDomainId> = {
  fracassement: 'granit',
  arc_iroise: 'tempete',
  purification: 'foyer',
  detonation_annwn: 'voile',
};

export function enemyPopupTarget(index: number): 'enemy0' | 'enemy1' | 'enemy2' {
  if (index <= 0) return 'enemy0';
  if (index === 1) return 'enemy1';
  return 'enemy2';
}

export class BattleChoreographer {
  private calloutSeq = 10;
  private popupSeq = 1;
  private vfxSeq = 1;
  private popupTimers = new Map<number, number>();
  private cinematicState: CinematicProgressState = {
    elapsed: 0,
    duration: 0,
    spellMidSfxFired: false,
  };

  public nextCallout(
    text: string,
    tone: 'gold' | 'cyan' | 'crimson' | 'neutral'
  ): BattleState['callout'] {
    this.calloutSeq += 1;
    return { text, tone, seq: this.calloutSeq };
  }

  public createPopup(
    text: string,
    tone: BattleFloatingPopup['tone'],
    target: BattleFloatingPopup['target']
  ): BattleFloatingPopup {
    this.popupSeq += 1;
    this.popupTimers.set(this.popupSeq, BATTLE_TIMINGS.POPUP_TTL_SEC);
    return { id: this.popupSeq, text, tone, target };
  }

  public tickPopupTimers(
    dt: number,
    currentPopups: ReadonlyArray<BattleFloatingPopup>
  ): BattleFloatingPopup[] | null {
    if (this.popupTimers.size === 0) return null;
    let anyExpired = false;
    for (const [id, remaining] of this.popupTimers.entries()) {
      const next = remaining - dt;
      if (next <= 0) {
        this.popupTimers.delete(id);
        anyExpired = true;
      } else {
        this.popupTimers.set(id, next);
      }
    }
    if (anyExpired && currentPopups.length > 0) {
      return currentPopups.filter((p) => this.popupTimers.has(p.id));
    }
    return null;
  }

  public resetCinematic(): void {
    Object.assign(runtimeState.battle.cinematic, createIdleBattleCinematic());
    runtimeState.battle.slowMoFactor = 1.0;
    this.cinematicState.elapsed = 0;
    this.cinematicState.duration = 0;
    this.cinematicState.spellMidSfxFired = false;
  }

  public resetVisualState(plateId: BattleState['plateId']): void {
    this.popupTimers.clear();
    runtimeState.battle.plateId = plateId;
    runtimeState.battle.heroPose = 'idle';
    runtimeState.battle.enemyPoses = ['idle', 'idle', 'idle'];
    runtimeState.battle.impactFrameTimer = 0;
    runtimeState.battle.impactFrameTone = 'gold';
    runtimeState.battle.telegraphTone = 'none';
    runtimeState.battle.telegraphProgress = 0;
    runtimeState.battle.telegraphEnemyIndex = 0;
    runtimeState.battle.vfxQueue.length = 0;
    runtimeState.battle.zoomPulse = 0;
    runtimeState.battle.slashVfx.active = false;
    runtimeState.battle.slashVfx.timer = 0;
    runtimeState.hitStopTimer = 0;
    runtimeState.cameraPunchIntensity = 0;
    runtimeState.parryFlashTimer = 0;
    this.resetCinematic();
  }

  public setHeroPose(anim: BattleHeroAnim, timerSec = 0): void {
    runtimeState.battle.heroAnim = anim;
    runtimeState.battle.heroPose = anim;
    runtimeState.battle.heroAnimTimer = timerSec;
  }

  public setEnemyAnim(
    index: number,
    anim: 'idle' | 'windup' | 'strike' | 'hurt' | 'stagger' | 'roar' | 'dead',
    timerSec?: number,
    syncPose = true
  ): void {
    if (index < 0 || index >= 3) return;
    runtimeState.battle.enemyAnims[index] = anim;
    if (typeof timerSec === 'number') {
      runtimeState.battle.enemyAnimTimers[index] = timerSec;
    }
    if (syncPose) {
      runtimeState.battle.enemyPoses[index] = anim;
    }
  }

  public triggerImpactFrame(
    durationSec = 0.09,
    zoomAmount = 0.12,
    playAudio = true,
    tone: BattleImpactFrameTone = 'gold'
  ): void {
    runtimeState.battle.impactFrameTone = tone;
    runtimeState.battle.impactFrameTimer = Math.max(runtimeState.battle.impactFrameTimer, durationSec);
    runtimeState.battle.zoomPulse = Math.max(runtimeState.battle.zoomPulse, zoomAmount);
    if (playAudio) {
      sfx.playImpactFrame?.(tone);
    }
  }

  public triggerImpactPunch(intensity: number, hitStopSec: number, pushBack = false): void {
    const yaw = runtimeState.battle.stageYaw;
    const sign = pushBack ? 1 : -1;
    runtimeState.cameraPunchDirX = Math.sin(yaw) * sign;
    runtimeState.cameraPunchDirZ = Math.cos(yaw) * sign;
    runtimeState.cameraPunchIntensity = Math.max(runtimeState.cameraPunchIntensity, intensity);
    runtimeState.hitStopTimer = Math.max(runtimeState.hitStopTimer, hitStopSec);
  }

  /**
   * Queues a 2.5D BD VFX event for `CombatVfxSystem` and broadcasts `BATTLE_VFX_SPAWN`.
   */
  public emitVfx(params: BattleVfxSpawnParams): number {
    const id = this.vfxSeq++;
    const payload = {
      id,
      vfxId: params.vfxId,
      domain: params.domain,
      target: params.target,
      colorHex: params.colorHex,
      intensity: params.intensity,
      label: params.label,
    };
    const queue = runtimeState.battle.vfxQueue;
    if (queue.length >= MAX_VFX_QUEUE_SIZE) {
      queue.splice(0, queue.length - MAX_VFX_QUEUE_SIZE + 1);
    }
    queue.push(payload);
    eventBus.emit('BATTLE_VFX_SPAWN', {
      vfxId: params.vfxId,
      domain: params.domain,
      target: params.target,
      colorHex: params.colorHex,
      intensity: params.intensity,
      label: params.label,
    });
    return id;
  }

  /**
   * Fires a domain-typed visual + audio impact signature (5 Breton domains).
   */
  public triggerDomainImpact(
    domain: CombatDomainId,
    targetIndex: number,
    vfxId?: CombatVfxId,
    isCrit = false,
    isAoe = false
  ): void {
    const meta = COMBAT_DOMAINS[domain];
    const resolvedVfx = vfxId ?? getSlashVfxForDomain(domain);
    const color = isCrit ? meta.glowHex : meta.colorHex;
    const target: BattleVfxTarget = isAoe ? 'all_enemies' : enemyPopupTarget(targetIndex);

    this.emitVfx({
      vfxId: resolvedVfx,
      domain,
      target,
      colorHex: color,
      intensity: isCrit ? 1.35 : isAoe ? 1.2 : 1.0,
    });
    this.triggerSlashVfx(targetIndex, color, isCrit || isAoe ? 0.34 : 0.25);
    if (isAoe) {
      this.triggerSpellVfxAtStageCenter(color, 0.95);
    } else {
      this.triggerSpellVfxAtEnemy(targetIndex, color, 0.85, 1.0);
    }

    sfx.playDomainImpact?.(domain, isCrit || isAoe);
    const tone: BattleImpactFrameTone = isCrit
      ? 'gold'
      : domain === 'voile'
        ? 'cyan'
        : 'ink';
    if (isCrit || isAoe) {
      this.triggerImpactFrame(isCrit ? 0.085 : 0.065, isCrit ? 0.14 : 0.09, true, tone);
    } else {
      this.addZoomPulse(0.06);
    }
    this.triggerImpactPunch(isCrit ? 0.9 : 0.62, isCrit ? 0.075 : 0.048, false);
    this.addCameraShake(isCrit ? 0.44 : isAoe ? 0.38 : 0.24);
  }

  /**
   * Fires a full-stage BD elemental reaction burst (Fracassement, Arc d'Iroise, Purification, Détonation de l'Annwn).
   */
  public triggerReactionEffect(reaction: ElementalReactionResult, targetIndex: number): void {
    const domain = REACTION_DOMAIN_MAP[reaction.id] ?? 'voile';
    const target: BattleVfxTarget =
      reaction.aoeSplashRatio > 0 ? 'all_enemies' : enemyPopupTarget(targetIndex);

    this.emitVfx({
      vfxId: reaction.vfxId,
      domain,
      target,
      colorHex: reaction.domainColor,
      intensity: 1.5,
      label: reaction.calloutText,
    });
    if (reaction.aoeSplashRatio > 0) {
      this.triggerSpellVfxAtStageCenter(reaction.domainColor, 1.1);
    } else {
      this.triggerSpellVfxAtEnemy(targetIndex, reaction.domainColor, 1.05, 1.05);
    }

    sfx.playElementalReaction?.(reaction.id);
    const tone: BattleImpactFrameTone =
      reaction.id === 'detonation_annwn' ? 'cyan' : 'gold';
    this.triggerImpactFrame(0.09, 0.16, true, tone);
    this.triggerImpactPunch(0.96, 0.085, false);
    this.addCameraShake(0.54);
    eventBus.emit('BATTLE_REACTION_TRIGGERED', {
      reactionId: reaction.id,
      label: reaction.label,
      targetIndex,
    });
  }

  /**
   * Fires the hero posture stance-shift aura burst, audio flourish, and runtime aura sync.
   */
  public triggerPostureShift(posture: PostureDef): void {
    runtimeState.battle.activePostureId = posture.id;
    runtimeState.battle.postureAuraColor = posture.auraColorHex;
    this.setHeroPose('cast', 0.34);
    this.addZoomPulse(0.07);
    this.triggerSpellVfxAtHero(posture.auraColorHex, 0.65);
    this.emitVfx({
      vfxId: 'posture_shift',
      domain: posture.domain,
      target: 'hero',
      colorHex: posture.auraColorHex,
      intensity: 1.15,
      label: posture.shortName,
    });
    sfx.playPostureShift?.(posture.domain);
    eventBus.emit('BATTLE_POSTURE_CHANGED', {
      postureId: posture.id,
      classId: posture.classId,
    });
  }

  /**
   * Signals an interruptible Cyan (`counter_spell`) telegraph on the attacking enemy.
   */
  public triggerCyanTelegraph(enemyIndex: number): void {
    const idx = Math.max(0, Math.min(2, enemyIndex));
    runtimeState.battle.activeEnemyIndex = idx;
    this.syncTelegraphRuntime(true, 'cyan', 0, idx);
    this.setEnemyAnim(idx, 'windup', 0.85, true);
    this.triggerSpellVfxAtEnemy(idx, '#4cf2df', 0.9, 1.1);
    sfx.playCyanTelegraph?.();
  }

  /**
   * Fires crystalline runic shatter VFX/SFX & cyan BD impact frame on successful Cyan interruption.
   */
  public triggerCyanInterruptSuccess(enemyIndex: number, spellName = 'Incantation'): void {
    const idx = Math.max(0, Math.min(2, enemyIndex));
    this.syncTelegraphRuntime(false, 'none', 0, idx);
    this.setHeroPose('counter', 0.46);
    this.setEnemyAnim(idx, 'stagger', 0.95, true);
    runtimeState.parryFlashTimer = 0.28;
    this.emitVfx({
      vfxId: 'interrupt_cyan_shatter',
      domain: 'voile',
      target: enemyPopupTarget(idx),
      colorHex: '#4cf2df',
      intensity: 1.45,
      label: 'RUPTURE !',
    });
    this.triggerSpellVfxAtEnemy(idx, '#4cf2df', 1.0, 1.1);
    sfx.playCyanInterrupt?.();
    this.triggerImpactFrame(0.09, 0.16, true, 'cyan');
    this.triggerImpactPunch(0.92, 0.075, false);
    this.addCameraShake(0.48);
    eventBus.emit('BATTLE_COUNTER_SPELL_INTERRUPTED', {
      enemyIndex: idx,
      spellName,
    });
  }

  /**
   * Triggers ship-deck tactical action VFX, SFX, and camera feedback during `sea_battle`.
   */
  public triggerShipActionChoreography(actionId: ShipActionId, targetIndex: number): void {
    const def = SHIP_ACTIONS[actionId];
    const target: BattleVfxTarget =
      def.target === 'self'
        ? 'hero'
        : def.target === 'all'
          ? 'all_enemies'
          : enemyPopupTarget(targetIndex);

    this.emitVfx({
      vfxId: def.vfxId,
      domain: def.domain,
      target,
      colorHex: def.colorHex,
      intensity: 1.35,
      label: def.shortName.toUpperCase(),
    });
    if (def.target === 'self') {
      this.triggerSpellVfxAtHero(def.colorHex, 0.9);
      this.setHeroPose('dodge', 0.55);
    } else if (def.target === 'all') {
      this.triggerSpellVfxAtStageCenter(def.colorHex, 1.05);
      this.setHeroPose('cast', 0.6);
    } else {
      this.triggerSpellVfxAtEnemy(targetIndex, def.colorHex, 0.95, 1.0);
      this.triggerSlashVfx(targetIndex, def.colorHex, 0.3);
      this.setHeroPose('lunge', 0.55);
    }

    sfx.playShipAction?.(actionId);
    const frameTone: BattleImpactFrameTone =
      actionId === 'harpon_proue'
        ? 'ink'
        : actionId === 'fanal_antivoile'
          ? 'gold'
          : 'cyan';
    this.triggerImpactFrame(0.075, actionId === 'harpon_proue' ? 0.14 : 0.1, false, frameTone);
    this.triggerImpactPunch(actionId === 'harpon_proue' ? 0.85 : 0.55, 0.06, false);
    this.addCameraShake(actionId === 'harpon_proue' ? 0.48 : 0.32);
    eventBus.emit('BATTLE_SHIP_ACTION', { actionId, targetIndex });
  }

  /**
   * Synchronizes live enemy telegraph visual state to `runtimeState.battle` for 2.5D stage overlays.
   */
  public syncTelegraphRuntime(
    active: boolean,
    tone: BattleTelegraphTone,
    progress: number,
    enemyIndex: number
  ): void {
    runtimeState.battle.telegraphTone = active ? tone : 'none';
    runtimeState.battle.telegraphProgress = active
      ? Math.max(0, Math.min(1, progress))
      : 0;
    runtimeState.battle.telegraphEnemyIndex = Math.max(0, Math.min(2, enemyIndex));
  }

  public triggerSlashVfx(targetIndex: number, color: string, duration = 0.26): void {
    runtimeState.battle.slashVfx.active = true;
    runtimeState.battle.slashVfx.targetIndex = Math.max(0, Math.min(2, targetIndex));
    runtimeState.battle.slashVfx.color = color;
    runtimeState.battle.slashVfx.timer = duration;
  }

  public triggerSpellVfxAtHero(color: string, duration = 1.0): void {
    runtimeState.spellVfx = {
      active: true,
      timer: duration,
      x: runtimeState.player.x,
      y: runtimeState.player.y + 0.9,
      z: runtimeState.player.z,
      color,
    };
  }

  public triggerSpellVfxAtEnemy(enemyIndex: number, color: string, duration = 1.0, yOffset = 1.0): void {
    const wTarget = runtimeState.wraiths[enemyIndex];
    runtimeState.spellVfx = {
      active: true,
      timer: duration,
      x: wTarget ? wTarget.x : runtimeState.battle.stageCenterX,
      y: (wTarget ? wTarget.y : runtimeState.battle.stageY) + yOffset,
      z: wTarget ? wTarget.z : runtimeState.battle.stageCenterZ,
      color,
    };
  }

  public triggerSpellVfxAtStageCenter(color: string, duration = 1.05): void {
    runtimeState.spellVfx = {
      active: true,
      timer: duration,
      x: runtimeState.battle.stageCenterX,
      y: runtimeState.battle.stageY + 0.9,
      z: runtimeState.battle.stageCenterZ,
      color,
    };
  }

  public addCameraShake(amount: number): void {
    runtimeState.camera.shake = Math.max(runtimeState.camera.shake, amount);
  }

  public addZoomPulse(amount: number): void {
    runtimeState.battle.zoomPulse = Math.max(runtimeState.battle.zoomPulse, amount);
  }

  public syncRuntimeWraiths(enemies: ReadonlyArray<BattleEnemyState>): void {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      const w = runtimeState.wraiths[i];
      if (!w) continue;
      w.hp = e.hp;
      w.maxHp = e.maxHp;
      w.hitFlash = Math.max(w.hitFlash, e.hitFlash);
      if (!e.alive) {
        w.state = 'dead';
        this.setEnemyAnim(i, 'dead', undefined, true);
      } else if (e.broken) {
        w.state = 'staggered';
        this.setEnemyAnim(i, 'stagger', undefined, true);
      }
    }
  }

  public spawnBossReinforcementWraith(
    reinforcement: BattleEnemyState,
    slotIdx: number,
    totalEnemies: number
  ): void {
    this.setEnemyAnim(slotIdx, 'roar', 1.2, false);
    const rb = runtimeState.battle;
    const fwdX = -Math.sin(rb.stageYaw);
    const fwdZ = -Math.cos(rb.stageYaw);
    const rightX = Math.cos(rb.stageYaw);
    const rightZ = -Math.sin(rb.stageYaw);
    const slotOff = getBattleEnemySlotOffset(slotIdx, totalEnemies);
    runtimeState.wraiths[slotIdx] = {
      id: reinforcement.id,
      name: reinforcement.name,
      x: rb.stageCenterX + fwdX * (3.4 + slotOff.depth) + rightX * slotOff.lateral,
      y: 0,
      z: rb.stageCenterZ + fwdZ * (3.4 + slotOff.depth) + rightZ * slotOff.lateral,
      yaw: rb.stageYaw + Math.PI,
      hp: reinforcement.hp,
      maxHp: reinforcement.maxHp,
      state: 'idle',
      stateTimer: 0,
      attackCooldown: 0,
      hitFlash: 0.35,
    };
  }

  public tickRuntimeTimers(dt: number, currentPhase: BattlePhase): void {
    if (runtimeState.battle.plateId === 'sea_battle') {
      runtimeState.battle.seaSwellPhase =
        (runtimeState.battle.seaSwellPhase + dt * 1.35) % (Math.PI * 2);
    }
    if (runtimeState.spellVfx.active) {
      runtimeState.spellVfx.timer = Math.max(0, runtimeState.spellVfx.timer - dt);
      if (runtimeState.spellVfx.timer <= 0) runtimeState.spellVfx.active = false;
    }
    if (runtimeState.player.hitFlash > 0) {
      runtimeState.player.hitFlash = Math.max(0, runtimeState.player.hitFlash - dt);
    }
    if (runtimeState.hitStopTimer > 0) {
      runtimeState.hitStopTimer = Math.max(0, runtimeState.hitStopTimer - dt);
    }
    if (runtimeState.cameraPunchIntensity > 0) {
      runtimeState.cameraPunchIntensity = Math.max(0, runtimeState.cameraPunchIntensity - dt * 5.2);
    }
    if (runtimeState.parryFlashTimer > 0) {
      runtimeState.parryFlashTimer = Math.max(0, runtimeState.parryFlashTimer - dt);
    }
    if (runtimeState.battle.impactFrameTimer > 0) {
      runtimeState.battle.impactFrameTimer = Math.max(0, runtimeState.battle.impactFrameTimer - dt);
    }
    if (runtimeState.battle.zoomPulse > 0) {
      runtimeState.battle.zoomPulse = Math.max(0, runtimeState.battle.zoomPulse - dt * 1.65);
    }
    if (runtimeState.battle.slashVfx.active) {
      runtimeState.battle.slashVfx.timer = Math.max(0, runtimeState.battle.slashVfx.timer - dt);
      if (runtimeState.battle.slashVfx.timer <= 0) runtimeState.battle.slashVfx.active = false;
    }
    if (runtimeState.battle.heroAnimTimer > 0) {
      runtimeState.battle.heroAnimTimer = Math.max(0, runtimeState.battle.heroAnimTimer - dt);
      if (runtimeState.battle.heroAnimTimer <= 0 && currentPhase === 'PLAYER_MENU') {
        this.setHeroPose('idle', 0);
      }
    }
    for (let i = 0; i < runtimeState.battle.enemyAnimTimers.length; i++) {
      if (runtimeState.battle.enemyAnimTimers[i] > 0) {
        runtimeState.battle.enemyAnimTimers[i] = Math.max(0, runtimeState.battle.enemyAnimTimers[i] - dt);
      }
      const w = runtimeState.wraiths[i];
      if (w && w.hitFlash > 0) w.hitFlash = Math.max(0, w.hitFlash - dt);
    }
  }

  // ---- Cinematic Initializers & Steppers ----

  public startGuardAnimation(): void {
    soundEngine.playRuneChime(2, false);
    this.resetCinematic();
    this.setHeroPose('parry', BATTLE_TIMINGS.GUARD_ANIM_DURATION);
    this.cinematicState.duration = BATTLE_TIMINGS.GUARD_ANIM_DURATION;
    this.cinematicState.elapsed = 0;
  }

  public startLanternHealCinematic(classId: ClassId): void {
    sfx.playSpellCharge?.(classId);
    this.resetCinematic();
    const cin = runtimeState.battle.cinematic;
    cin.kind = 'lantern_heal';
    cin.subPhase = 'windup';
    this.setHeroPose('cast', BATTLE_TIMINGS.LANTERN_HEAL_DURATION);
    this.cinematicState.duration = BATTLE_TIMINGS.LANTERN_HEAL_DURATION;
  }

  public startConsumableCinematic(consumableId: string, targetIdx: number): void {
    this.resetCinematic();
    const cin = runtimeState.battle.cinematic;
    cin.kind = 'consumable';
    cin.skillId = consumableId;
    cin.subPhase = 'windup';
    cin.targetIndex = targetIdx;
    this.setHeroPose('cast', BATTLE_TIMINGS.CONSUMABLE_DURATION);
    this.cinematicState.duration = BATTLE_TIMINGS.CONSUMABLE_DURATION;
  }

  public startShipActionCinematic(actionId: ShipActionId, targetIdx: number): number {
    this.resetCinematic();
    const duration = BATTLE_TIMINGS.SHIP_ACTION_DURATION;
    const cin = runtimeState.battle.cinematic;
    cin.kind = 'ship_action';
    cin.skillId = actionId;
    cin.subPhase = 'windup';
    cin.targetIndex = targetIdx;
    this.setHeroPose(actionId === 'manoeuvre_barre' ? 'dodge' : 'cast', duration);
    this.cinematicState.duration = duration;
    return duration;
  }

  public startPlayerActionCinematic(params: {
    kind: Extract<BattleCinematicKind, 'basic_attack' | 'skill'>;
    skillId: string;
    targetIdx: number;
    isCrit: boolean;
    classId: ClassId;
  }): number {
    this.resetCinematic();
    const cin = runtimeState.battle.cinematic;
    cin.kind = params.kind;
    cin.skillId = params.skillId;
    cin.subPhase = 'windup';
    cin.targetIndex = params.targetIdx;
    cin.isCrit = params.isCrit;

    if (params.kind === 'skill') {
      cin.timeScale = 0.92;
      const duration = BATTLE_TIMINGS.SKILL_CINEMATIC_DURATION;
      this.cinematicState.duration = duration;
      const isMelee = isMeleeLeapSkill(params.skillId) || isMeleeDashSkill(params.skillId);
      this.setHeroPose(isMelee ? 'lunge' : 'cast', duration);
      sfx.playSpellCharge?.(params.classId);
      return duration;
    }

    cin.timeScale = 1.0;
    const duration = BATTLE_TIMINGS.BASIC_ATTACK_DURATION;
    this.cinematicState.duration = duration;
    this.setHeroPose('lunge', duration);
    return duration;
  }

  public startEnemyLungeCinematic(enemyIndex: number, beatDuration: number): void {
    const cin = runtimeState.battle.cinematic;
    Object.assign(cin, createIdleBattleCinematic(), {
      kind: 'enemy_lunge',
      subPhase: 'windup',
      targetIndex: enemyIndex,
    });
    runtimeState.battle.activeEnemyIndex = enemyIndex;
    this.setEnemyAnim(enemyIndex, 'windup', beatDuration, true);
  }

  public startCounterAttackCinematic(enemyIndex: number): void {
    this.cinematicState.elapsed = 0;
    this.cinematicState.duration = BATTLE_TIMINGS.COUNTER_ANIM_DURATION;
    const cin = runtimeState.battle.cinematic;
    const prevEnemyLunge = cin.enemyLungeFwd;
    const prevEnemySide = cin.enemyLungeSide;

    Object.assign(cin, createIdleBattleCinematic(), {
      kind: 'parry_counter',
      subPhase: 'windup',
      hitStopTimer: 0.08,
      timeScale: 0.15,
      targetIndex: enemyIndex,
      enemyLungeFwd: Math.max(2.6, prevEnemyLunge),
      enemyLungeSide: prevEnemySide,
      isCrit: true,
    });

    runtimeState.battle.activeEnemyIndex = enemyIndex;
    this.setHeroPose('counter', BATTLE_TIMINGS.COUNTER_ANIM_DURATION);
    runtimeState.battle.slowMoFactor = 0.15;
    this.addCameraShake(0.36);
    musicEngine.playCounterSwell();
  }

  public stepPlayerCinematic(
    dt: number,
    kind: 'basic_attack' | 'skill' | 'lantern_heal' | 'consumable' | 'ship_action' | 'posture_shift',
    targetIndex: number,
    enemiesCount: number,
    onImpact: () => void
  ): CinematicStepResult {
    return stepPlayerCinematicFrame(
      dt,
      this.cinematicState,
      kind,
      targetIndex,
      enemiesCount,
      onImpact
    );
  }

  public stepCounterCinematic(
    dt: number,
    activeEnemyIndex: number,
    enemiesCount: number,
    onImpact: () => void
  ): CinematicStepResult {
    return stepCounterCinematicFrame(dt, this.cinematicState, activeEnemyIndex, enemiesCount, onImpact);
  }

  public stepEnemyTelegraphLunge(
    nextProgress: number,
    enemyIndex: number,
    enemySlotSign: number,
    beatOutcome: '' | 'parry' | 'dodge' | 'interrupt' | 'hit'
  ): void {
    stepEnemyTelegraphLungeFrame(nextProgress, enemyIndex, enemySlotSign, beatOutcome);
  }

  public stepEnemyTelegraphRetreat(dt: number, pauseTimer: number, willCounterNext: boolean): void {
    stepEnemyTelegraphRetreatFrame(dt, pauseTimer, willCounterNext);
  }

  public stepFeintStutterVisual(feintStutterTimer: number): void {
    stepFeintStutterFrame(feintStutterTimer);
  }

  // ---- Audio & Impact Feedback Helpers ----

  public playUiClick(): void {
    soundEngine.playUiClick();
  }

  public playAttackQteFeedback(isPerfect: boolean): void {
    musicEngine.playQteTimingHit(isPerfect);
    if (isPerfect) {
      this.addCameraShake(0.16);
      this.triggerImpactFrame(0.085, 0.08, true, 'gold');
      this.triggerImpactPunch(0.35, 0.045, false);
    }
  }

  public playParrySuccessFeedback(): void {
    this.setHeroPose('parry', 0.34);
    this.addCameraShake(0.28);
    runtimeState.parryFlashTimer = 0.28;
    this.triggerImpactFrame(0.09, 0.14, true, 'gold');
    this.triggerImpactPunch(0.72, 0.055, true);
    this.emitVfx({
      vfxId: 'counter_parry_burst',
      domain: 'granit',
      target: 'hero',
      colorHex: '#f5c55a',
      intensity: 1.1,
    });
    soundEngine.playPerfectParry();
    soundEngine.playParryFlashAccent();
  }

  public playDodgeSuccessFeedback(): void {
    this.setHeroPose('dodge', 0.32);
  }

  public playTelegraphPreCue(
    isCrimsonOrKind: boolean | BattleAttackKind,
    beatIndex: number
  ): void {
    if (isCrimsonOrKind === 'counter_spell') {
      sfx.playCyanTelegraph?.();
      return;
    }
    const isCrimson =
      isCrimsonOrKind === true || isCrimsonOrKind === 'crimson_unblockable';
    if (isCrimson && sfx.playCrimsonTelegraph) {
      sfx.playCrimsonTelegraph();
    } else {
      musicEngine.playTelegraphPing(beatIndex);
    }
  }

  public playFeintStutterCue(): void {
    sfx.playFeintStutterCue?.();
  }

  public playStrikeImpactCue(isCrimsonOrKind: boolean | BattleAttackKind = false): void {
    if (isCrimsonOrKind === 'counter_spell') {
      sfx.playCyanTelegraph?.();
      return;
    }
    const isCrimson =
      isCrimsonOrKind === true || isCrimsonOrKind === 'crimson_unblockable';
    sfx.playStrikeImpactCue?.(isCrimson);
  }

  public playBasicAttackImpact(targetIdx: number, isPerfect: boolean, magicColor: string): void {
    this.triggerSlashVfx(targetIdx, isPerfect ? '#f6c358' : magicColor, 0.24);
    if (isPerfect) this.triggerImpactFrame(0.085, 0.12, true, 'gold');
    else this.addZoomPulse(0.05);
    soundEngine.playSwing(isPerfect);
    soundEngine.playHit();
    sfx.playSlowMoImpact?.(isPerfect);
    soundEngine.playHitStopPunch(isPerfect);
    this.triggerImpactPunch(isPerfect ? 0.85 : 0.55, isPerfect ? 0.07 : 0.045, false);
    this.addCameraShake(isPerfect ? 0.42 : 0.24);
  }

  public playSkillAoEImpact(targetIdx: number, isPerfect: boolean, classId: ClassId, magicColor: string): void {
    this.triggerSlashVfx(targetIdx, isPerfect ? '#f6c358' : magicColor, 0.34);
    if (isPerfect) this.triggerImpactFrame(0.09, 0.14, true, 'gold');
    else this.addZoomPulse(0.09);
    soundEngine.playSpell(classId);
    soundEngine.playHit();
    sfx.playSlowMoImpact?.(true);
    soundEngine.playHitStopPunch(true);
    this.triggerImpactPunch(isPerfect ? 0.95 : 0.72, 0.075, false);
    this.addCameraShake(0.48);
    this.triggerSpellVfxAtStageCenter(magicColor, 1.05);
  }

  public playSkillSingleImpact(targetIdx: number, isPerfect: boolean, classId: ClassId, magicColor: string): void {
    this.triggerSlashVfx(targetIdx, isPerfect ? '#f6c358' : magicColor, 0.32);
    if (isPerfect) this.triggerImpactFrame(0.09, 0.14, true, 'gold');
    else this.addZoomPulse(0.09);
    soundEngine.playSpell(classId);
    soundEngine.playHit();
    sfx.playSlowMoImpact?.(true);
    soundEngine.playHitStopPunch(isPerfect);
    this.triggerImpactPunch(isPerfect ? 0.96 : 0.72, isPerfect ? 0.075 : 0.055, false);
    this.addCameraShake(0.46);
    this.triggerSpellVfxAtEnemy(targetIdx, magicColor, 1.0, 1.0);
  }

  public playCounterImpactFeedback(targetIdx: number, domain: CombatDomainId = 'granit'): void {
    this.triggerSlashVfx(targetIdx, '#f5c55a', 0.32);
    this.triggerImpactFrame(0.09, 0.16, true, 'gold');
    this.emitVfx({
      vfxId: 'counter_parry_burst',
      domain,
      target: enemyPopupTarget(targetIdx),
      colorHex: '#f5c55a',
      intensity: 1.4,
      label: 'CONTRE !',
    });
    soundEngine.playSwing(true);
    soundEngine.playHit();
    sfx.playDomainImpact?.(domain, true);
    sfx.playSlowMoImpact?.(true);
    soundEngine.playHitStopPunch(true);
    this.triggerImpactPunch(1.0, 0.085, false);
    this.addCameraShake(0.54);
    this.triggerSpellVfxAtEnemy(targetIdx, '#e5b84b', 1.0, 1.0);
  }

  public playSelfSkillFx(classId: ClassId, magicColor: string, withChime: boolean, withShake: boolean): void {
    soundEngine.playSpell(classId);
    if (withChime) soundEngine.playRuneChime(4, true);
    else sfx.playSlowMoImpact?.(true);
    if (withShake) this.addCameraShake(0.3);
    this.triggerSpellVfxAtHero(magicColor, 1.05);
  }

  public playSelIroiseImpact(targetIdx: number): void {
    soundEngine.playHit();
    sfx.playDomainImpact?.('ecume', true);
    sfx.playSlowMoImpact?.(true);
    this.addCameraShake(0.36);
    this.triggerSpellVfxAtEnemy(targetIdx, '#d9b8ff', 0.95, 1.0);
  }

  public playBreakChime(): void {
    soundEngine.playRuneChime(5, true);
  }

  public playMenhirShockwaveFx(): void {
    soundEngine.playSpell('garde-menhir');
    sfx.playDomainImpact?.('granit', true);
    this.addCameraShake(0.45);
  }

  public playBossPhaseTwoFx(bossIdx: number, hasEcho: boolean): void {
    if (hasEcho) soundEngine.playBraspartsSanctuaryBell();
    soundEngine.playCharacterMotif('sonneur', 'intense');
    this.emitVfx({
      vfxId: 'boss_glas_airain',
      domain: 'voile',
      target: enemyPopupTarget(bossIdx),
      colorHex: hasEcho ? '#f59e0b' : '#dc2626',
      intensity: 1.5,
      label: 'PHASE II',
    });
    this.triggerImpactFrame(0.09, 0.16, true, 'crimson');
    this.addCameraShake(0.65);
    this.triggerSpellVfxAtEnemy(bossIdx, hasEcho ? '#f59e0b' : '#dc2626', 1.2, 1.2);
  }

  public playSynergyFx(
    actorIdx: number,
    kind: 'chant_bolster' | 'guard_stance' | 'charged_spell' | 'ally_heal'
  ): void {
    if (kind === 'charged_spell') {
      this.triggerCyanTelegraph(actorIdx);
      return;
    }
    if (kind === 'ally_heal') {
      soundEngine.playRuneChime(4, true);
      this.setEnemyAnim(actorIdx, 'roar', 0.8, false);
      this.triggerSpellVfxAtStageCenter('#5ef7be', 0.95);
      return;
    }
    soundEngine.playSpell(kind === 'chant_bolster' ? 'barde-tisseur' : 'garde-menhir');
    this.setEnemyAnim(actorIdx, 'roar', 0.85, false);
    this.triggerSpellVfxAtEnemy(
      actorIdx,
      kind === 'chant_bolster' ? '#c474ff' : '#e8aa46',
      kind === 'chant_bolster' ? 1.0 : 0.95,
      kind === 'chant_bolster' ? 1.1 : 1.0
    );
  }

  public playHeroShieldBlockFx(): void {
    soundEngine.playRuneChime(1, false);
    runtimeState.battle.heroAnim = 'parry';
    runtimeState.battle.heroAnimTimer = 0.4;
  }

  public playHeroHurtFx(): void {
    this.setHeroPose('hurt', 0.36);
    this.addZoomPulse(0.08);
    this.triggerImpactFrame(0.06, 0.08, false, 'crimson');
  }

  public playLanternHealFx(): void {
    soundEngine.playRuneChime(4, true);
    this.triggerSpellVfxAtHero('#e8a43b', 1.0);
  }

  public playVictoryFanfare(): void {
    this.resetCinematic();
    this.syncTelegraphRuntime(false, 'none', 0, 0);
    this.setHeroPose('idle', 0);
    soundEngine.playRuneChime(5, true);
  }

  public playDefeatState(): void {
    this.resetCinematic();
    this.syncTelegraphRuntime(false, 'none', 0, 0);
    this.setHeroPose('hurt', 0);
  }
}
