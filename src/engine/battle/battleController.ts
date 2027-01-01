import { BattleSkillDef, CHARACTER_CLASSES } from '../../config/classes';
import { CONSUMABLES_CATALOG, ConsumableId } from '../../config/consumables';
import { type EncounterSiteId, getEncounterSiteById } from '../../config/worldContract';
import { getDifficultyConfig } from '../../config/difficulty';
import { getWeaponUpgradeStats } from '../../config/forging';
import {
  XP_REWARDS,
  computeRankFromXp,
  getRankAtkMultiplier,
} from '../../config/progression';
import { AfflictionId } from '../../config/relics';
import { SEA_GUARDIAN_BUOY } from '../../config/seaEvents';
import { eventBus } from '../../state/eventBus';
import {
  BattleAttackKind,
  BattleCinematicKind,
  BattleCinematicSubPhase,
  BattleEncounterKind,
  BattleEnemyIntentKind,
  BattleEnemyState,
  BattleFloatingPopup,
  BattleState,
  createIdleBattleCinematic,
  getBattleEnemySlotOffset,
  runtimeState,
  useGameStore,
} from '../../state/gameStore';
import { musicEngine } from '../audio/musicEngine';
import { soundEngine } from '../audio/soundEngine';

type ExtendedSoundEngine = typeof soundEngine & {
  playSlowMoImpact?: (heavy?: boolean) => void;
  playSpellCharge?: (classId: string) => void;
  playCrimsonTelegraph?: () => void;
  playFeintStutterCue?: () => void;
  playStrikeImpactCue?: (isCrimson?: boolean) => void;
};

const sfx = soundEngine as ExtendedSoundEngine;

export interface EnemyIntentDef {
  name: string;
  beats: number;
  damage: number;
  beatKinds: BattleAttackKind[];
  beatTempos?: ReadonlyArray<'normal' | 'feint'>;
}

const BOSS_PHASE1_INTENTS: EnemyIntentDef[] = [
  {
    name: "Glas d'Airain",
    beats: 2,
    damage: 22,
    beatKinds: ['parryable', 'parryable'],
    beatTempos: ['normal', 'feint'],
  },
  {
    name: 'Chaînes du Fond',
    beats: 2,
    damage: 23,
    beatKinds: ['parryable', 'crimson_unblockable'],
    beatTempos: ['normal', 'normal'],
  },
];

const BOSS_PHASE2_INTENTS: EnemyIntentDef[] = [
  {
    name: 'Onde du Glas Écarlate',
    beats: 2,
    damage: 25,
    beatKinds: ['crimson_unblockable', 'parryable'],
    beatTempos: ['normal', 'feint'],
  },
  {
    name: "Carillon de l'Abîme",
    beats: 3,
    damage: 21,
    beatKinds: ['parryable', 'parryable', 'crimson_unblockable'],
    beatTempos: ['normal', 'feint', 'normal'],
  },
  {
    name: 'Déchirure du Voile',
    beats: 3,
    damage: 23,
    beatKinds: ['parryable', 'crimson_unblockable', 'parryable'],
    beatTempos: ['feint', 'normal', 'normal'],
  },
];

export const HURLEUR_INTENTS: EnemyIntentDef[] = [
  {
    name: 'Crissement du Voile',
    beats: 2,
    damage: 11,
    beatKinds: ['parryable', 'parryable'],
    beatTempos: ['normal', 'normal'],
  },
  {
    name: 'Plainte Écarlate',
    beats: 2,
    damage: 12,
    beatKinds: ['parryable', 'crimson_unblockable'],
    beatTempos: ['normal', 'normal'],
  },
  {
    name: 'Lamentation Glacée',
    beats: 1,
    damage: 13,
    beatKinds: ['parryable'],
    beatTempos: ['normal'],
  },
];

export const GARDE_CAIRN_INTENTS: EnemyIntentDef[] = [
  {
    name: 'Heurt de Granit',
    beats: 1,
    damage: 15,
    beatKinds: ['parryable'],
    beatTempos: ['feint'],
  },
  {
    name: 'Chute du Dolmen',
    beats: 2,
    damage: 13,
    beatKinds: ['parryable', 'parryable'],
    beatTempos: ['normal', 'feint'],
  },
  {
    name: 'Fissure de Quartz',
    beats: 2,
    damage: 14,
    beatKinds: ['parryable', 'crimson_unblockable'],
    beatTempos: ['normal', 'normal'],
  },
];

export const LAME_BRUME_INTENTS: EnemyIntentDef[] = [
  {
    name: 'Entaille de Brume',
    beats: 2,
    damage: 12,
    beatKinds: ['parryable', 'parryable'],
    beatTempos: ['normal', 'normal'],
  },
  {
    name: 'Faux-Pas du Suroît',
    beats: 2,
    damage: 13,
    beatKinds: ['parryable', 'parryable'],
    beatTempos: ['feint', 'normal'],
  },
  {
    name: 'Estoc Écarlate',
    beats: 2,
    damage: 13,
    beatKinds: ['crimson_unblockable', 'parryable'],
    beatTempos: ['normal', 'normal'],
  },
];

const ENEMY_INTENT_POOLS: EnemyIntentDef[][] = [
  [
    {
      name: 'Griffe du Voile',
      beats: 1,
      damage: 20,
      beatKinds: ['parryable'],
      beatTempos: ['normal'],
    },
    {
      name: "Souffle de l'Annwn",
      beats: 2,
      damage: 17,
      beatKinds: ['parryable', 'parryable'],
      beatTempos: ['normal', 'feint'],
    },
    {
      name: "Faux d'Ys",
      beats: 2,
      damage: 18,
      beatKinds: ['parryable', 'crimson_unblockable'],
      beatTempos: ['normal', 'normal'],
    },
  ],
  [
    {
      name: "Faux d'Ys",
      beats: 2,
      damage: 16,
      beatKinds: ['parryable', 'crimson_unblockable'],
      beatTempos: ['normal', 'normal'],
    },
    {
      name: 'Griffe du Voile',
      beats: 1,
      damage: 19,
      beatKinds: ['parryable'],
      beatTempos: ['normal'],
    },
    {
      name: "Souffle de l'Annwn",
      beats: 2,
      damage: 15,
      beatKinds: ['crimson_unblockable', 'parryable'],
      beatTempos: ['normal', 'feint'],
    },
  ],
];

export const PEN_HIR_INTENT_POOLS: EnemyIntentDef[][] = [
  [
    {
      name: 'Lame de Saumure',
      beats: 1,
      damage: 22,
      beatKinds: ['parryable'],
      beatTempos: ['feint'],
    },
    {
      name: 'Assaut des Tas de Pois',
      beats: 2,
      damage: 19,
      beatKinds: ['parryable', 'parryable'],
      beatTempos: ['normal', 'normal'],
    },
    {
      name: 'Bourrasque de Falaise',
      beats: 2,
      damage: 20,
      beatKinds: ['parryable', 'crimson_unblockable'],
      beatTempos: ['normal', 'normal'],
    },
  ],
  [
    {
      name: 'Embruns Tranchants',
      beats: 2,
      damage: 18,
      beatKinds: ['parryable', 'crimson_unblockable'],
      beatTempos: ['normal', 'normal'],
    },
    {
      name: 'Griffe de Grès',
      beats: 1,
      damage: 21,
      beatKinds: ['parryable'],
      beatTempos: ['normal'],
    },
    {
      name: "Ressac d'Iroise",
      beats: 2,
      damage: 18,
      beatKinds: ['crimson_unblockable', 'parryable'],
      beatTempos: ['normal', 'feint'],
    },
  ],
];

export const YEUN_ELEZ_INTENT_POOLS: EnemyIntentDef[][] = [
  [
    {
      name: 'Souffle du Youdig',
      beats: 2,
      damage: 19,
      beatKinds: ['parryable', 'parryable'],
      beatTempos: ['normal', 'feint'],
    },
    {
      name: 'Vase Noyée',
      beats: 1,
      damage: 22,
      beatKinds: ['parryable'],
      beatTempos: ['normal'],
    },
    {
      name: 'Étreinte de Tourbe',
      beats: 2,
      damage: 20,
      beatKinds: ['parryable', 'crimson_unblockable'],
      beatTempos: ['normal', 'normal'],
    },
  ],
  [
    {
      name: 'Feu-Follet Écarlate',
      beats: 2,
      damage: 18,
      beatKinds: ['parryable', 'crimson_unblockable'],
      beatTempos: ['normal', 'normal'],
    },
    {
      name: 'Ronce des Marais',
      beats: 1,
      damage: 21,
      beatKinds: ['parryable'],
      beatTempos: ['feint'],
    },
    {
      name: "Miasme de l'Annwn",
      beats: 2,
      damage: 19,
      beatKinds: ['crimson_unblockable', 'parryable'],
      beatTempos: ['normal', 'normal'],
    },
  ],
];

export const ROCH_RUZ_INTENT_POOLS: EnemyIntentDef[][] = [
  [
    {
      name: 'Éclat de Quartz',
      beats: 1,
      damage: 24,
      beatKinds: ['parryable'],
      beatTempos: ['feint'],
    },
    {
      name: "Rafale de l'Arrée",
      beats: 2,
      damage: 20,
      beatKinds: ['parryable', 'parryable'],
      beatTempos: ['normal', 'feint'],
    },
    {
      name: 'Foudre des Cimes',
      beats: 2,
      damage: 22,
      beatKinds: ['parryable', 'crimson_unblockable'],
      beatTempos: ['normal', 'normal'],
    },
  ],
  [
    {
      name: 'Givre de Quartzite',
      beats: 2,
      damage: 19,
      beatKinds: ['parryable', 'crimson_unblockable'],
      beatTempos: ['normal', 'normal'],
    },
    {
      name: 'Lame du Cairn',
      beats: 1,
      damage: 23,
      beatKinds: ['parryable'],
      beatTempos: ['feint'],
    },
    {
      name: "Tempête de Roc'h Ruz",
      beats: 2,
      damage: 21,
      beatKinds: ['crimson_unblockable', 'parryable'],
      beatTempos: ['normal', 'normal'],
    },
  ],
];

function isPenHirEncounter(
  encounterKind: BattleEncounterKind,
  waysideSiteId?: EncounterSiteId | null
): boolean {
  return (
    encounterKind === 'pen_hir' ||
    waysideSiteId === 'pen_hir_seal' ||
    waysideSiteId === 'pen_hir_wayside_1'
  );
}

function getEnemyIntentPool(
  slotIndex: number,
  encounterKind: BattleEncounterKind,
  archetypeId?: BattleEnemyState['archetypeId'],
  waysideSiteId?: EncounterSiteId | null
): EnemyIntentDef[] {
  if (isPenHirEncounter(encounterKind, waysideSiteId)) {
    return PEN_HIR_INTENT_POOLS[slotIndex % PEN_HIR_INTENT_POOLS.length];
  }
  if (archetypeId === 'hurleur_voile') return HURLEUR_INTENTS;
  if (archetypeId === 'garde_cairn') return GARDE_CAIRN_INTENTS;
  if (archetypeId === 'lame_brume') return LAME_BRUME_INTENTS;
  const source =
    encounterKind === 'yeun_elez'
      ? YEUN_ELEZ_INTENT_POOLS
      : encounterKind === 'roch_ruz'
        ? ROCH_RUZ_INTENT_POOLS
        : ENEMY_INTENT_POOLS;
  return source[slotIndex % source.length];
}

const INTRO_DURATION = 0.45;
const QTE_BEAT_DURATION = 0.68;
const QTE_RESOLVE_PAUSE = 0.08;
const BASIC_ATTACK_DURATION = 0.62;
const SKILL_CINEMATIC_DURATION = 1.05;
const LANTERN_HEAL_DURATION = 0.65;
const CONSUMABLE_DURATION = 0.50;
const GUARD_ANIM_DURATION = 0.35;
const ENEMY_INTRO_DURATION = 0.22;
const ENEMY_BROKEN_SKIP_DURATION = 0.35;
const SYNERGY_INTRO_DURATION = 0.40;
const TELEGRAPH_BEAT_DURATION = 0.90;
const TELEGRAPH_BEAT_PAUSE = 0.10;
const FEINT_STUTTER_DURATION = 0.26;
const COUNTER_ANIM_DURATION = 0.85;
const POPUP_TTL_SEC = 1.35;

interface PendingPlayerResolution {
  kind: 'basic_attack' | 'skill' | 'lantern_heal' | 'guard' | 'consumable';
  skill?: BattleSkillDef;
  consumableId?: ConsumableId;
  targetIndex: number;
  perfects: number;
  hits: number;
  totalBeats: number;
  isCrit: boolean;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

function easeInOutQuad(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

function isMeleeLeapSkill(skillId: string): boolean {
  return skillId === 'brise-menhir';
}

function isMeleeDashSkill(skillId: string): boolean {
  return skillId === 'estoc-ecume' || skillId === 'moisson-seuil';
}

function enemyPopupTarget(index: number): 'enemy0' | 'enemy1' | 'enemy2' {
  if (index <= 0) return 'enemy0';
  if (index === 1) return 'enemy1';
  return 'enemy2';
}

function clearGuardLinksFor(enemies: BattleEnemyState[], targetId: string): void {
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.id === targetId) {
      e.guardingAllyId = null;
      e.guardedById = null;
    } else {
      if (e.guardedById === targetId) {
        e.guardedById = null;
      }
      if (e.guardingAllyId === targetId) {
        e.guardingAllyId = null;
      }
    }
  }
}

function pickGuardTargetIndex(enemies: BattleEnemyState[], cairnIdx: number): number {
  let bestIdx = -1;
  let bestScore = Infinity;
  for (let i = 0; i < enemies.length; i++) {
    if (i === cairnIdx) continue;
    const e = enemies[i];
    if (!e.alive || e.isBoss) continue;
    const hpRatio = e.hp / Math.max(1, e.maxHp);
    // Prioritize Hurleur du Voile & weakened allies
    const archWeight =
      e.archetypeId === 'hurleur_voile'
        ? -0.28
        : e.archetypeId === 'lame_brume'
          ? -0.12
          : 0;
    const score = hpRatio + archWeight + e.maxHp * 0.0005;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  if (bestIdx >= 0) return bestIdx;
  // Fallback: protect any other living ally (including boss if present)
  return enemies.findIndex((e, i) => i !== cairnIdx && e.alive);
}

function isLameBrumeChainActive(enemy: BattleEnemyState, battle: BattleState): boolean {
  return (
    enemy.archetypeId === 'lame_brume' &&
    (battle.playerMarkedTurns > 0 || battle.playerAfflictions.length > 0)
  );
}

function resolveEnemyIntentDef(
  enemy: BattleEnemyState,
  turnNumber: number,
  bossPhase: 1 | 2,
  encounterKind: BattleEncounterKind,
  lameBrumeChain = false,
  waysideSiteId?: EncounterSiteId | null
): EnemyIntentDef {
  let base: EnemyIntentDef;
  if (enemy.isBoss) {
    const pool = bossPhase === 2 ? BOSS_PHASE2_INTENTS : BOSS_PHASE1_INTENTS;
    base =
      pool.find((p) => p.name === enemy.intentName) ??
      pool[Math.max(0, turnNumber - 1) % pool.length];
  } else {
    const pool = getEnemyIntentPool(
      enemy.slotIndex,
      encounterKind,
      enemy.archetypeId,
      waysideSiteId
    );
    base =
      pool.find((p) => p.name === enemy.intentName) ??
      pool[(Math.max(0, turnNumber - 1) + enemy.slotIndex) % pool.length];
  }

  if (lameBrumeChain && enemy.archetypeId === 'lame_brume') {
    const baseTempos = base.beatTempos ?? base.beatKinds.map(() => 'normal' as const);
    return {
      ...base,
      beats: base.beats + 1,
      beatKinds: [...base.beatKinds, 'parryable'],
      beatTempos: [...baseTempos, 'feint'],
    };
  }
  return base;
}

class BattleController {
  private calloutSeq = 10;
  private popupSeq = 1;
  private popupTimers = new Map<number, number>();

  private phaseTimer = 0;
  private cinematicElapsed = 0;
  private cinematicDuration = 0;
  private pendingResolution: PendingPlayerResolution | null = null;
  private spellMidSfxFired = false;

  private qtePauseTimer = 0;
  private currentQteBeatDuration = QTE_BEAT_DURATION;
  private telegraphPauseTimer = 0;
  private telegraphPingPlayed = false;
  private telegraphImpactApplied = false;
  private telegraphAttemptUsed = false;
  private currentBeatDuration = TELEGRAPH_BEAT_DURATION;
  private currentBeatSlowMo = 0.78;
  private feintStutterDone = false;
  private feintStutterTimer = 0;
  private strikeFlashFired = false;
  private currentEnemyHitLanded = false;
  private currentEnemyParryableBeats = 0;

  private counterBonusActive = false;
  private skipBrokenEnemy = false;
  private synergyActionPending: BattleEnemyIntentKind | null = null;
  private currentEnemyChainActive = false;
  private activeEnemyIndex = 0;
  private wasBattleActive = false;

  private nextCallout(
    text: string,
    tone: 'gold' | 'cyan' | 'crimson' | 'neutral'
  ): BattleState['callout'] {
    this.calloutSeq += 1;
    return { text, tone, seq: this.calloutSeq };
  }

  private createPopup(
    text: string,
    tone: BattleFloatingPopup['tone'],
    target: BattleFloatingPopup['target']
  ): BattleFloatingPopup {
    this.popupSeq += 1;
    this.popupTimers.set(this.popupSeq, POPUP_TTL_SEC);
    return { id: this.popupSeq, text, tone, target };
  }

  private triggerImpactFrame(
    durationSec = 0.09,
    zoomAmount = 0.12,
    playAudio = true
  ): void {
    runtimeState.battle.impactFrameTimer = Math.max(
      runtimeState.battle.impactFrameTimer,
      durationSec
    );
    runtimeState.battle.zoomPulse = Math.max(runtimeState.battle.zoomPulse, zoomAmount);
    if (playAudio) {
      soundEngine.playImpactFrame();
    }
  }

  private setEnemyPose(index: number, pose: string): void {
    if (index >= 0 && index < 3) {
      runtimeState.battle.enemyPoses[index] = pose;
    }
  }

  private triggerSlashVfx(targetIndex: number, color: string, duration = 0.26): void {
    runtimeState.battle.slashVfx.active = true;
    runtimeState.battle.slashVfx.targetIndex = Math.max(0, Math.min(2, targetIndex));
    runtimeState.battle.slashVfx.color = color;
    runtimeState.battle.slashVfx.timer = duration;
  }

  private resetCinematic(): void {
    Object.assign(runtimeState.battle.cinematic, createIdleBattleCinematic());
    runtimeState.battle.slowMoFactor = 1.0;
    this.cinematicElapsed = 0;
    this.cinematicDuration = 0;
    this.spellMidSfxFired = false;
  }

  private triggerImpactPunch(intensity: number, hitStopSec: number, pushBack = false): void {
    const yaw = runtimeState.battle.stageYaw;
    const sign = pushBack ? 1 : -1;
    runtimeState.cameraPunchDirX = Math.sin(yaw) * sign;
    runtimeState.cameraPunchDirZ = Math.cos(yaw) * sign;
    runtimeState.cameraPunchIntensity = Math.max(runtimeState.cameraPunchIntensity, intensity);
    runtimeState.hitStopTimer = Math.max(runtimeState.hitStopTimer, hitStopSec);
  }

  private resetInternalState(): void {
    this.phaseTimer = INTRO_DURATION;
    this.pendingResolution = null;
    this.popupTimers.clear();
    this.qtePauseTimer = 0;
    this.currentQteBeatDuration = QTE_BEAT_DURATION;
    this.telegraphPauseTimer = 0;
    this.telegraphPingPlayed = false;
    this.telegraphImpactApplied = false;
    this.telegraphAttemptUsed = false;
    this.currentBeatDuration = TELEGRAPH_BEAT_DURATION;
    this.currentBeatSlowMo = 0.78;
    this.feintStutterDone = false;
    this.feintStutterTimer = 0;
    this.strikeFlashFired = false;
    this.currentEnemyHitLanded = false;
    this.currentEnemyParryableBeats = 0;
    this.counterBonusActive = false;
    this.skipBrokenEnemy = false;
    this.synergyActionPending = null;
    this.currentEnemyChainActive = false;
    this.activeEnemyIndex = 0;
    const storePlate = useGameStore.getState().battle.plateId;
    runtimeState.battle.plateId = storePlate;
    runtimeState.battle.heroPose = 'idle';
    runtimeState.battle.enemyPoses = ['idle', 'idle', 'idle'];
    runtimeState.battle.impactFrameTimer = 0;
    runtimeState.battle.zoomPulse = 0;
    runtimeState.battle.slashVfx.active = false;
    runtimeState.battle.slashVfx.timer = 0;
    runtimeState.hitStopTimer = 0;
    runtimeState.cameraPunchIntensity = 0;
    runtimeState.parryFlashTimer = 0;
    this.resetCinematic();
  }

  private getLivingTargetIndex(enemies: BattleEnemyState[], preferred: number): number {
    if (preferred >= 0 && preferred < enemies.length && enemies[preferred].alive) {
      return preferred;
    }
    const firstAlive = enemies.findIndex((e) => e.alive);
    return firstAlive >= 0 ? firstAlive : 0;
  }

  private syncRuntimeWraiths(enemies: BattleEnemyState[]): void {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      const w = runtimeState.wraiths[i];
      if (!w) continue;
      w.hp = e.hp;
      w.maxHp = e.maxHp;
      w.hitFlash = Math.max(w.hitFlash, e.hitFlash);
      if (!e.alive) {
        w.state = 'dead';
        runtimeState.battle.enemyAnims[i] = 'dead';
        this.setEnemyPose(i, 'dead');
      } else if (e.broken) {
        w.state = 'staggered';
        runtimeState.battle.enemyAnims[i] = 'stagger';
        this.setEnemyPose(i, 'stagger');
      }
    }
  }

  private computeAttackQteSettings(): { tolerance: number; beatDuration: number } {
    const store = useGameStore.getState();
    const { battle } = store;
    const diffCfg = getDifficultyConfig(store.difficulty);

    let tolerance =
      battle.encounterTier === 'wayside'
        ? 0.115
        : battle.encounterTier === 'boss'
          ? 0.092
          : 0.095;
    let beatDuration =
      battle.encounterTier === 'wayside'
        ? QTE_BEAT_DURATION
        : battle.encounterTier === 'boss'
          ? 0.58
          : 0.62;

    tolerance *= diffCfg.timingMultiplier;

    if (store.relics.includes('compas_amers')) {
      tolerance *= 1.18;
    }
    if (battle.lanternOilBoostTurns > 0) {
      tolerance *= 1.22;
    }
    const coldUncountered =
      battle.playerAfflictions.includes('froid_marais') &&
      !store.relics.includes('torc_tumulus') &&
      !store.relics.includes('goutte_annwn');
    if (coldUncountered) {
      tolerance *= 0.9;
      beatDuration *= 1.14;
    }

    return {
      tolerance: Math.max(0.06, Math.min(0.24, tolerance)),
      beatDuration: Math.max(0.48, Math.min(0.88, beatDuration)),
    };
  }

  /**
   * Relic `eclat_menhir`: whenever an enemy is broken, unleashes an AoE granite
   * shockwave dealing 28 damage to all living enemies and shattering Carapace de Quartz.
   */
  private applyMenhirBreakShockwave(
    enemies: BattleEnemyState[],
    popups: BattleFloatingPopup[]
  ): boolean {
    const store = useGameStore.getState();
    if (!store.relics.includes('eclat_menhir')) return false;

    let hitAny = false;
    for (let i = 0; i < enemies.length; i++) {
      const target = enemies[i];
      if (!target.alive) continue;
      hitAny = true;
      if (target.armorActive && target.armorKind === 'carapace_quartz') {
        target.armorActive = false;
        popups.push(
          this.createPopup('CARAPACE FENDUE !', 'break', enemyPopupTarget(i))
        );
      }
      let dmgRemaining = 28;
      if (target.shieldHp > 0) {
        const absorbed = Math.min(target.shieldHp, dmgRemaining);
        target.shieldHp -= absorbed;
        dmgRemaining -= absorbed;
      }
      target.hp = Math.max(0, target.hp - dmgRemaining);
      target.hitFlash = Math.max(target.hitFlash, 0.35);
      popups.push(
        this.createPopup('ÉCLAT DU MENHIR -28', 'break', enemyPopupTarget(i))
      );
      if (target.hp <= 0) {
        target.alive = false;
        target.broken = false;
        target.shieldHp = 0;
        clearGuardLinksFor(enemies, target.id);
        runtimeState.battle.enemyAnims[i] = 'dead';
        runtimeState.battle.enemyAnimTimers[i] = 1.25;
        const remaining = enemies.filter((e) => e.alive).length;
        eventBus.emit('WRAITH_BANISHED', { wraithId: target.id, remaining });
      }
    }

    if (hitAny) {
      soundEngine.playSpell('garde-menhir');
      runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.45);
    }
    return hitAny;
  }

  /**
   * 2-Phase Climax Boss transition when Le Sonneur Englouti d'Ys drops <= 55% HP.
   * Activates `voile_airain` armor — or shatters it instantly (+65 sacred Break) with `echo_saint_michel`.
   * Also summons a slot-2 `lame_brume` reinforcement (*Écho du Glas*) once when `enemies.length < 3`.
   */
  private checkAndTriggerBossPhaseTwo(
    enemies: BattleEnemyState[],
    popups: BattleFloatingPopup[]
  ): boolean {
    const store = useGameStore.getState();
    const { battle } = store;
    if (!battle.isBossEncounter || battle.bossPhase !== 1) return false;

    const bossIdx = enemies.findIndex(
      (e) => e.isBoss && e.alive && e.hp <= Math.ceil(e.maxHp * 0.55)
    );
    if (bossIdx === -1) return false;

    const boss = enemies[bossIdx];
    const p2Intent = BOSS_PHASE2_INTENTS[0];
    boss.intentName = p2Intent.name;
    boss.intentKind = 'attack';
    boss.intentBeats = p2Intent.beats;
    boss.damagePerBeat = p2Intent.damage;
    boss.armorKind = 'voile_airain';

    const hasEcho = store.relics.includes('echo_saint_michel');
    if (hasEcho) {
      boss.armorActive = false;
      boss.shieldHp = 0;
      boss.breakGauge = Math.min(boss.maxBreak, boss.breakGauge + 65);
      if (boss.breakGauge >= boss.maxBreak) {
        boss.broken = true;
        runtimeState.battle.enemyAnims[bossIdx] = 'stagger';
        runtimeState.battle.enemyAnimTimers[bossIdx] = 1.4;
        popups.push(
          this.createPopup(
            "ÉCHO BRISÉ · +65 BRISURE !",
            'break',
            enemyPopupTarget(bossIdx)
          )
        );
      } else {
        runtimeState.battle.enemyAnims[bossIdx] = 'roar';
        runtimeState.battle.enemyAnimTimers[bossIdx] = 1.6;
        popups.push(
          this.createPopup(
            "VOILE D'AIRAIN BRISÉ · +65",
            'break',
            enemyPopupTarget(bossIdx)
          )
        );
      }
      soundEngine.playBraspartsSanctuaryBell();
    } else {
      boss.armorActive = true;
      runtimeState.battle.enemyAnims[bossIdx] = 'roar';
      runtimeState.battle.enemyAnimTimers[bossIdx] = 1.6;
      popups.push(
        this.createPopup("VOILE D'AIRAIN ACTIF", 'crit', enemyPopupTarget(bossIdx))
      );
    }

    // V15 Boss Phase 2 Reinforcement: summon slot-2 `lame_brume` (*Écho du Glas*) once
    let summonedReinforcement = battle.bossReinforcementSummoned;
    if (!summonedReinforcement && enemies.length < 3) {
      const diffCfg = getDifficultyConfig(store.difficulty);
      const slotIdx = enemies.length;
      const reinfHp = Math.max(1, Math.round(118 * diffCfg.enemyHpMultiplier));
      const reinforcement: BattleEnemyState = {
        id: 'boss-echo-glas',
        name: 'Écho du Glas',
        hp: reinfHp,
        maxHp: reinfHp,
        breakGauge: 0,
        maxBreak: 88,
        broken: false,
        intentName: 'Entaille de Brume',
        intentKind: 'attack',
        intentBeats: 2,
        damagePerBeat: 16,
        markedByVeil: false,
        hitFlash: 0.35,
        slotIndex: slotIdx,
        alive: true,
        isBoss: false,
        archetypeId: 'lame_brume',
        armorKind: null,
        armorActive: false,
        shieldHp: 0,
        bolsteredTurns: 0,
        guardingAllyId: null,
        guardedById: null,
        synergyCooldown: 0,
      };
      enemies.push(reinforcement);
      runtimeState.battle.enemyAnims[slotIdx] = 'roar';
      runtimeState.battle.enemyAnimTimers[slotIdx] = 1.2;

      const rb = runtimeState.battle;
      const fwdX = -Math.sin(rb.stageYaw);
      const fwdZ = -Math.cos(rb.stageYaw);
      const rightX = Math.cos(rb.stageYaw);
      const rightZ = -Math.sin(rb.stageYaw);
      const slotOff = getBattleEnemySlotOffset(slotIdx, enemies.length);
      const rX = rb.stageCenterX + fwdX * (3.4 + slotOff.depth) + rightX * slotOff.lateral;
      const rZ = rb.stageCenterZ + fwdZ * (3.4 + slotOff.depth) + rightZ * slotOff.lateral;
      const rY = 0;
      runtimeState.wraiths[slotIdx] = {
        id: reinforcement.id,
        name: reinforcement.name,
        x: rX,
        y: rY,
        z: rZ,
        yaw: rb.stageYaw + Math.PI,
        hp: reinforcement.hp,
        maxHp: reinforcement.maxHp,
        state: 'idle',
        stateTimer: 0,
        attackCooldown: 0,
        hitFlash: 0.35,
      };
      summonedReinforcement = true;
      popups.push(
        this.createPopup('ÉCHO DU GLAS SURGIT !', 'crit', enemyPopupTarget(slotIdx))
      );
    }

    soundEngine.playCharacterMotif('sonneur', 'intense');

    const wBoss = runtimeState.wraiths[bossIdx];
    runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.65);
    runtimeState.spellVfx = {
      active: true,
      timer: 1.2,
      x: wBoss ? wBoss.x : runtimeState.battle.stageCenterX,
      y: (wBoss ? wBoss.y : runtimeState.battle.stageY) + 1.2,
      z: wBoss ? wBoss.z : runtimeState.battle.stageCenterZ,
      color: hasEcho ? '#f59e0b' : '#dc2626',
    };

    popups.push(
      this.createPopup("PHASE II · LE GLAS D'YS", 'crit', enemyPopupTarget(bossIdx))
    );

    store.setBattleState({
      bossPhase: 2,
      bossReinforcementSummoned: summonedReinforcement,
      callout: this.nextCallout(
        hasEcho
          ? "PHASE II — L'ÉCHO DE SAINT-MICHEL BRISE LE VOILE !"
          : "PHASE II — LE GLAS D'YS !",
        hasEcho ? 'gold' : 'crimson'
      ),
    });
    eventBus.emit('BOSS_PHASE_TWO', undefined);
    return true;
  }

  private computeDefenseWindows(
    guardActive: boolean,
    enemy: BattleEnemyState | undefined
  ): {
    dodgeStart: number;
    dodgeEnd: number;
    parryStart: number;
    parryEnd: number;
    beatDuration: number;
    slowMoFactor: number;
    tierLabel: string;
  } {
    const store = useGameStore.getState();
    const { battle } = store;
    const cls = CHARACTER_CLASSES[store.classId];
    const diffCfg = getDifficultyConfig(store.difficulty);

    let beatDuration = TELEGRAPH_BEAT_DURATION;
    let slowMoFactor = 0.84;
    let parrySpan = 0.135;
    let dodgeSpan = 0.235;
    let tierLabel =
      battle.encounterKind === 'sea_guardian' ? 'VIGIE DES ABYSSES' : 'SANCTUAIRE';

    if (battle.encounterTier === 'wayside') {
      beatDuration =
        enemy?.archetypeId === 'lame_brume'
          ? 0.84
          : enemy?.archetypeId === 'garde_cairn'
            ? 0.96
            : TELEGRAPH_BEAT_DURATION;
      slowMoFactor = 0.78;
      parrySpan = 0.145;
      dodgeSpan = 0.25;
      tierLabel =
        enemy?.archetypeId === 'lame_brume'
          ? 'ÉPREUVE · BRUME'
          : enemy?.archetypeId === 'garde_cairn'
            ? 'ÉPREUVE · CAIRN'
            : enemy?.archetypeId === 'hurleur_voile'
              ? 'ÉPREUVE · VOILE'
              : 'ÉPREUVE';
    } else if (battle.encounterTier === 'boss') {
      if (battle.bossPhase === 2) {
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

    if (this.currentEnemyChainActive && enemy?.archetypeId === 'lame_brume') {
      beatDuration = Math.min(beatDuration, 0.96);
      tierLabel = 'ENCHAÎNEMENT · BRUME';
    }

    // Subtle class perks (capped so high tiers stay demanding)
    const parryPerk = Math.min(
      0.025,
      Math.max(0, (cls.stats.parryWindowSec - 0.25) * 0.14)
    );
    const dodgePerk = Math.min(
      0.032,
      Math.max(0, (cls.stats.dodgeDistance - 4.4) * 0.02)
    );
    parrySpan += parryPerk;
    dodgeSpan += dodgePerk;

    if (guardActive) {
      parrySpan += 0.028;
      dodgeSpan += 0.025;
    }
    if (battle.lanternOilBoostTurns > 0) {
      parrySpan *= 1.18;
      dodgeSpan *= 1.18;
    }
    if (
      battle.isBossEncounter &&
      battle.bossPhase === 2 &&
      store.relics.includes('echo_saint_michel')
    ) {
      parrySpan *= 1.15;
      dodgeSpan *= 1.15;
    }

    // Apply V14 Difficulty timing multiplier (Récit 1.40x, Veilleur 1.0x, Annwn 0.85x)
    parrySpan *= diffCfg.timingMultiplier;
    dodgeSpan *= diffCfg.timingMultiplier;

    dodgeSpan = Math.min(0.48, Math.max(0.14, dodgeSpan));
    parrySpan = Math.min(dodgeSpan - 0.03, Math.max(0.075, parrySpan));

    const parryCenter = 0.77;
    const dodgeCenter = 0.76;
    const dodgeStart = Math.max(0.42, dodgeCenter - dodgeSpan * 0.5);
    const dodgeEnd = Math.min(0.96, dodgeStart + dodgeSpan);
    const parryStart = Math.max(dodgeStart + 0.015, parryCenter - parrySpan * 0.5);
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

  public chooseBasicAttack(): void {
    const store = useGameStore.getState();
    if (store.mode !== 'BATTLE_25D' || !store.battle.active) return;
    if (store.battle.phase !== 'PLAYER_MENU') return;

    soundEngine.playUiClick();
    const targetIdx = this.getLivingTargetIndex(
      store.battle.enemies,
      store.battle.selectedTargetIndex
    );
    const nextAp = Math.min(store.battle.maxAp, store.battle.ap + 1);
    const { tolerance, beatDuration } = this.computeAttackQteSettings();
    this.qtePauseTimer = 0;
    this.currentQteBeatDuration = beatDuration;

    store.setBattleState({
      phase: 'PLAYER_QTE',
      ap: nextAp,
      selectedTargetIndex: targetIdx,
      pendingAction: {
        type: 'attack',
        label: 'Frappe Runique (+1 Élan)',
      },
      attackQte: {
        active: true,
        progress: 0,
        targetPos: 0.72,
        tolerance,
        beatIndex: 0,
        totalBeats: 1,
        hits: 0,
        perfects: 0,
        resolved: false,
      },
      callout: this.nextCallout('TEMPS DE FRAPPE !', 'cyan'),
      cameraCue: 'action_closeup',
    });
  }

  public chooseSkill(skillId: string): void {
    const store = useGameStore.getState();
    if (store.mode !== 'BATTLE_25D' || !store.battle.active) return;
    if (store.battle.phase !== 'PLAYER_MENU') return;

    const cls = CHARACTER_CLASSES[store.classId];
    const skill = cls.battleSkills.find((s) => s.id === skillId);
    if (!skill) return;

    const requiredRank = skill.unlockRank ?? 1;
    if (store.rank < requiredRank) {
      soundEngine.playUiClick();
      store.setBattleState({
        callout: this.nextCallout(`RANG ${requiredRank} REQUIS`, 'neutral'),
      });
      return;
    }

    if (store.battle.ap < skill.apCost) {
      soundEngine.playUiClick();
      store.setBattleState({
        callout: this.nextCallout('ÉLAN INSUFFISANT', 'neutral'),
      });
      return;
    }

    soundEngine.playUiClick();
    const targetIdx = this.getLivingTargetIndex(
      store.battle.enemies,
      store.battle.selectedTargetIndex
    );
    const { tolerance, beatDuration } = this.computeAttackQteSettings();
    this.qtePauseTimer = 0;
    this.currentQteBeatDuration = beatDuration;

    store.setBattleState({
      phase: 'PLAYER_QTE',
      ap: Math.max(0, store.battle.ap - skill.apCost),
      selectedTargetIndex: targetIdx,
      pendingAction: {
        type: 'skill',
        skillId: skill.id,
        label: skill.name,
      },
      attackQte: {
        active: true,
        progress: 0,
        targetPos: 0.72,
        tolerance,
        beatIndex: 0,
        totalBeats: Math.max(1, skill.qteBeats),
        hits: 0,
        perfects: 0,
        resolved: false,
      },
      callout: this.nextCallout(skill.name.toUpperCase(), 'gold'),
      cameraCue: 'action_closeup',
    });
  }

  public chooseGuardFocus(): void {
    const store = useGameStore.getState();
    if (store.mode !== 'BATTLE_25D' || !store.battle.active) return;
    if (store.battle.phase !== 'PLAYER_MENU') return;

    soundEngine.playRuneChime(2, false);
    const nextAp = Math.min(store.battle.maxAp, store.battle.ap + 2);
    this.resetCinematic();
    this.pendingResolution = {
      kind: 'guard',
      targetIndex: store.battle.selectedTargetIndex,
      perfects: 0,
      hits: 0,
      totalBeats: 0,
      isCrit: false,
    };

    runtimeState.battle.heroAnim = 'parry';
    runtimeState.battle.heroPose = 'parry';
    runtimeState.battle.heroAnimTimer = GUARD_ANIM_DURATION;
    this.phaseTimer = GUARD_ANIM_DURATION;
    this.cinematicDuration = GUARD_ANIM_DURATION;
    this.cinematicElapsed = 0;

    const popup = this.createPopup('+2 ÉLAN · GARDE', 'break', 'hero');
    store.setBattleState({
      phase: 'PLAYER_ANIM',
      ap: nextAp,
      guardActive: true,
      pendingAction: {
        type: 'guard',
        label: 'Garde & Focus',
      },
      attackQte: null,
      callout: this.nextCallout('GARDE & FOCUS (+2 ÉLAN)', 'cyan'),
      cameraCue: 'hero_shoulder',
      cinematicTitle: null,
      letterboxActive: false,
      floatingPopups: [...store.battle.floatingPopups, popup].slice(-6),
    });
  }

  public chooseLanternHeal(): void {
    const store = useGameStore.getState();
    if (store.mode !== 'BATTLE_25D' || !store.battle.active) return;
    if (store.battle.phase !== 'PLAYER_MENU') return;

    if (store.battle.lanternHealChargesLeft <= 0) {
      soundEngine.playUiClick();
      store.setBattleState({
        callout: this.nextCallout('LANTERNE ÉPUISÉE (0/2)', 'neutral'),
      });
      return;
    }

    if (store.battle.ap < 1) {
      soundEngine.playUiClick();
      store.setBattleState({
        callout: this.nextCallout('ÉLAN INSUFFISANT', 'neutral'),
      });
      return;
    }

    sfx.playSpellCharge?.(store.classId);
    this.resetCinematic();
    this.pendingResolution = {
      kind: 'lantern_heal',
      targetIndex: store.battle.selectedTargetIndex,
      perfects: 0,
      hits: 1,
      totalBeats: 1,
      isCrit: false,
    };

    const cin = runtimeState.battle.cinematic;
    cin.kind = 'lantern_heal';
    cin.skillId = '';
    cin.subPhase = 'windup';
    cin.progress = 0;
    cin.phaseProgress = 0;
    cin.timeScale = 1.0;
    cin.impactTriggered = false;

    runtimeState.battle.heroAnim = 'cast';
    runtimeState.battle.heroPose = 'cast';
    runtimeState.battle.heroAnimTimer = LANTERN_HEAL_DURATION;
    this.cinematicElapsed = 0;
    this.cinematicDuration = LANTERN_HEAL_DURATION;
    this.phaseTimer = LANTERN_HEAL_DURATION;

    store.setBattleState({
      phase: 'PLAYER_ANIM',
      ap: Math.max(0, store.battle.ap - 1),
      lanternHealChargesLeft: Math.max(0, store.battle.lanternHealChargesLeft - 1),
      pendingAction: {
        type: 'heal',
        label: "Lanterne d'Ys",
      },
      attackQte: null,
      callout: this.nextCallout("LANTERNE D'YS", 'gold'),
      cameraCue: 'action_closeup',
      cinematicTitle: "LANTERNE D'YS",
      letterboxActive: false,
    });
  }

  public chooseConsumable(id: ConsumableId): void {
    const store = useGameStore.getState();
    if (store.mode !== 'BATTLE_25D' || !store.battle.active) return;
    if (store.battle.phase !== 'PLAYER_MENU') return;

    const def = CONSUMABLES_CATALOG[id];
    if (!def || !def.usableInBattle) return;

    if ((store.consumables[id] ?? 0) <= 0) {
      soundEngine.playUiClick();
      store.setBattleState({
        callout: this.nextCallout('PROVISION ÉPUISÉE', 'neutral'),
      });
      return;
    }

    if (id === 'cidre_ker_ys' && store.hp >= store.maxHp) {
      soundEngine.playUiClick();
      store.setBattleState({
        callout: this.nextCallout('PV DÉJÀ AU MAXIMUM', 'neutral'),
      });
      return;
    }

    const consumed = store.consumeBattleItem(id);
    if (!consumed) return;

    const targetIdx = this.getLivingTargetIndex(
      store.battle.enemies,
      store.battle.selectedTargetIndex
    );
    this.resetCinematic();
    this.pendingResolution = {
      kind: 'consumable',
      consumableId: id,
      targetIndex: targetIdx,
      perfects: 0,
      hits: 1,
      totalBeats: 1,
      isCrit: false,
    };

    const cin = runtimeState.battle.cinematic;
    cin.kind = 'consumable';
    cin.skillId = id;
    cin.subPhase = 'windup';
    cin.progress = 0;
    cin.phaseProgress = 0;
    cin.targetIndex = targetIdx;
    cin.timeScale = 1.0;
    cin.impactTriggered = false;

    runtimeState.battle.heroAnim = 'cast';
    runtimeState.battle.heroPose = 'cast';
    runtimeState.battle.heroAnimTimer = CONSUMABLE_DURATION;
    this.cinematicElapsed = 0;
    this.cinematicDuration = CONSUMABLE_DURATION;
    this.phaseTimer = CONSUMABLE_DURATION;

    store.setBattleState({
      phase: 'PLAYER_ANIM',
      pendingAction: {
        type: 'consumable',
        consumableId: id,
        label: def.name,
      },
      attackQte: null,
      callout: this.nextCallout(def.name.toUpperCase(), 'gold'),
      cameraCue: id === 'sel_iroise' ? 'enemy_focus' : 'action_closeup',
      cinematicTitle: def.name.toUpperCase(),
      letterboxActive: false,
    });
  }

  public triggerAttackQteInput(): void {
    const store = useGameStore.getState();
    const { battle } = store;
    if (store.mode !== 'BATTLE_25D' || !battle.active) return;
    if (battle.phase !== 'PLAYER_QTE' || !battle.attackQte || !battle.attackQte.active) {
      return;
    }
    if (battle.attackQte.resolved) return;

    const qte = battle.attackQte;
    const dist = Math.abs(qte.progress - qte.targetPos);
    const perfectThreshold = qte.tolerance * 0.72;
    const goodThreshold = qte.tolerance * 1.5;

    let hits = qte.hits;
    let perfects = qte.perfects;
    let callout: BattleState['callout'];

    if (dist <= perfectThreshold) {
      hits += 1;
      perfects += 1;
      musicEngine.playQteTimingHit(true);
      eventBus.emit('BATTLE_QTE_HIT', { perfect: true });
      runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.16);
      this.triggerImpactFrame(0.09, 0.08, true);
      this.triggerImpactPunch(0.35, 0.03, false);
      callout = this.nextCallout('CRITIQUE RUNIQUE !', 'gold');
    } else if (dist <= goodThreshold) {
      hits += 1;
      musicEngine.playQteTimingHit(false);
      eventBus.emit('BATTLE_QTE_HIT', { perfect: false });
      callout = this.nextCallout('FRAPPE JUSTE !', 'cyan');
    } else {
      musicEngine.playQteTimingHit(false);
      eventBus.emit('BATTLE_QTE_HIT', { perfect: false });
      callout = this.nextCallout('MANQUÉ', 'neutral');
    }

    this.qtePauseTimer = QTE_RESOLVE_PAUSE;

    store.setBattleState({
      attackQte: {
        ...qte,
        hits,
        perfects,
        resolved: true,
      },
      callout,
    });
  }

  public triggerDefenseInput(kind: 'dodge' | 'parry'): void {
    const store = useGameStore.getState();
    const { battle } = store;
    if (store.mode !== 'BATTLE_25D' || !battle.active) return;
    if (
      battle.phase !== 'ENEMY_TELEGRAPH' ||
      !battle.enemyTelegraph ||
      !battle.enemyTelegraph.active
    ) {
      return;
    }

    const tel = battle.enemyTelegraph;
    if (tel.beatResolved || this.telegraphAttemptUsed) return;
    if (tel.progress < 0.18) return;

    this.telegraphAttemptUsed = true;

    // Crimson Unblockable Voile strikes CANNOT be parried — Dodge ONLY!
    if (kind === 'parry' && tel.attackKind === 'crimson_unblockable') {
      this.currentEnemyHitLanded = true;
      runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.25);
      const popup = this.createPopup('IMPARABLE !', 'damage', 'hero');

      store.setBattleState({
        enemyTelegraph: {
          ...tel,
          beatResolved: true,
          beatOutcome: 'hit',
          strikeFlashActive: false,
        },
        callout: this.nextCallout(
          'ATTAQUE DU VOILE — ESQUIVE REQUISE !',
          'crimson'
        ),
        floatingPopups: [...battle.floatingPopups, popup].slice(-6),
      });
      return;
    }

    if (kind === 'parry') {
      if (
        tel.progress >= tel.parryWindowStart &&
        tel.progress <= tel.parryWindowEnd
      ) {
        const nextParries = tel.parriesLanded + 1;
        const willCounter =
          !this.currentEnemyHitLanded &&
          nextParries >= Math.max(1, this.currentEnemyParryableBeats) &&
          tel.beatIndex + 1 >= tel.totalBeats;
        const nextAp = Math.min(battle.maxAp, battle.ap + 1);
        const masteryShield =
          store.rank >= 5 && store.classId === 'garde-menhir' ? 18 : 0;

        runtimeState.battle.heroAnim = 'parry';
        runtimeState.battle.heroPose = 'parry';
        runtimeState.battle.heroAnimTimer = 0.34;
        runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.28);
        runtimeState.parryFlashTimer = 0.28;
        this.telegraphImpactApplied = true;
        this.telegraphPauseTimer = 0.06;
        this.triggerImpactFrame(0.09, 0.14, true);
        this.triggerImpactPunch(0.72, 0.055, true);
        soundEngine.playPerfectParry();
        soundEngine.playParryFlashAccent();
        store.markTutorialSeen('combat_defense');
        eventBus.emit('BATTLE_PARRY', { counterTriggered: willCounter });

        const popup = this.createPopup(
          masteryShield > 0
            ? `PARADE · +${masteryShield} BOUCLIER`
            : willCounter
              ? 'PARADE PARFAITE !'
              : 'PARADE +1 ÉLAN',
          'parry',
          'hero'
        );

        store.setBattleState({
          ap: nextAp,
          shieldHp: battle.shieldHp + masteryShield,
          enemyTelegraph: {
            ...tel,
            beatResolved: true,
            beatOutcome: 'parry',
            parriesLanded: nextParries,
            strikeFlashActive: false,
          },
          callout: this.nextCallout(
            willCounter
              ? 'PARADE PARFAITE — CONTRE !'
              : masteryShield > 0
                ? `PARADE PARFAITE ! (+1 ÉLAN · +${masteryShield} BOUCLIER)`
                : 'PARADE PARFAITE ! (+1 ÉLAN)',
            'gold'
          ),
          floatingPopups: [...battle.floatingPopups, popup].slice(-6),
        });
      } else {
        this.currentEnemyHitLanded = true;
        store.setBattleState({
          enemyTelegraph: {
            ...tel,
            beatResolved: true,
            beatOutcome: 'hit',
            strikeFlashActive: false,
          },
          callout: this.nextCallout(
            tel.progress < tel.parryWindowStart ? 'PARADE TROP TÔT !' : 'TROP TARD !',
            'crimson'
          ),
        });
      }
      return;
    }

    // Dodge (works on BOTH Parryable & Crimson Unblockable Voile strikes!)
    if (
      tel.progress >= tel.dodgeWindowStart &&
      tel.progress <= tel.dodgeWindowEnd
    ) {
      runtimeState.battle.heroAnim = 'dodge';
      runtimeState.battle.heroPose = 'dodge';
      runtimeState.battle.heroAnimTimer = 0.32;
      this.telegraphImpactApplied = true;
      this.telegraphPauseTimer = 0.06;
      store.markTutorialSeen('combat_defense');
      eventBus.emit('BATTLE_DODGE', undefined);

      const hasGoutteAnnwn = store.relics.includes('goutte_annwn');
      const hasPasseurMastery =
        store.rank >= 5 && store.classId === 'passeur-ecume';
      const apBonus = (hasGoutteAnnwn ? 1 : 0) + (hasPasseurMastery ? 1 : 0);
      const nextAp = Math.min(battle.maxAp, battle.ap + apBonus);

      const isCrimson = tel.attackKind === 'crimson_unblockable';
      const popup = this.createPopup(
        apBonus > 0
          ? `ESQUIVE +${apBonus} ÉLAN`
          : isCrimson
            ? 'ESQUIVE PARFAITE !'
            : 'ESQUIVE !',
        apBonus > 0 ? 'parry' : 'break',
        'hero'
      );

      store.setBattleState({
        ap: nextAp,
        enemyTelegraph: {
          ...tel,
          beatResolved: true,
          beatOutcome: 'dodge',
          strikeFlashActive: false,
        },
        callout: this.nextCallout(
          apBonus > 0
            ? `ESQUIVE PARFAITE ! (+${apBonus} ÉLAN)`
            : isCrimson
              ? 'ESQUIVE PARFAITE !'
              : 'ESQUIVE !',
          apBonus > 0 ? 'gold' : 'cyan'
        ),
        floatingPopups: [...battle.floatingPopups, popup].slice(-6),
      });
    } else {
      this.currentEnemyHitLanded = true;
      store.setBattleState({
        enemyTelegraph: {
          ...tel,
          beatResolved: true,
          beatOutcome: 'hit',
          strikeFlashActive: false,
        },
        callout: this.nextCallout(
          tel.progress < tel.dodgeWindowStart ? 'ESQUIVE TROP TÔT !' : 'TROP TARD !',
          'crimson'
        ),
      });
    }
  }

  private beginPlayerCinematic(): void {
    const store = useGameStore.getState();
    const { battle } = store;
    const cls = CHARACTER_CLASSES[store.classId];
    const pending = battle.pendingAction;
    const qte = battle.attackQte;
    const perfects = qte?.perfects ?? 0;
    const hits = qte?.hits ?? 0;
    const totalBeats = qte?.totalBeats ?? 1;
    const targetIdx = this.getLivingTargetIndex(
      battle.enemies,
      battle.selectedTargetIndex
    );

    this.resetCinematic();
    const cin = runtimeState.battle.cinematic;

    if (pending?.type === 'skill') {
      const skill = cls.battleSkills.find((s) => s.id === pending.skillId);
      const isCrit = perfects > 0;
      this.pendingResolution = {
        kind: 'skill',
        skill,
        targetIndex: targetIdx,
        perfects,
        hits,
        totalBeats,
        isCrit,
      };

      cin.kind = 'skill';
      cin.skillId = skill?.id ?? '';
      cin.subPhase = 'windup';
      cin.progress = 0;
      cin.phaseProgress = 0;
      cin.targetIndex = targetIdx;
      cin.isCrit = isCrit;
      cin.timeScale = 0.92;
      cin.impactTriggered = false;

      this.cinematicDuration = SKILL_CINEMATIC_DURATION;
      this.cinematicElapsed = 0;
      this.phaseTimer = SKILL_CINEMATIC_DURATION;

      runtimeState.battle.heroAnim =
        skill && (isMeleeLeapSkill(skill.id) || isMeleeDashSkill(skill.id))
          ? 'lunge'
          : 'cast';
      runtimeState.battle.heroPose = runtimeState.battle.heroAnim;
      runtimeState.battle.heroAnimTimer = SKILL_CINEMATIC_DURATION;

      sfx.playSpellCharge?.(store.classId);

      store.setBattleState({
        phase: 'PLAYER_ANIM',
        selectedTargetIndex: targetIdx,
        attackQte: null,
        cameraCue: 'action_closeup',
        cinematicTitle: skill ? skill.name.toUpperCase() : 'ART RUNIQUE',
        letterboxActive: true,
        slowMoFactor: 0.92,
      });
      return;
    }

    const isCrit = perfects > 0;
    this.pendingResolution = {
      kind: 'basic_attack',
      targetIndex: targetIdx,
      perfects,
      hits,
      totalBeats,
      isCrit,
    };

    cin.kind = 'basic_attack';
    cin.skillId = '';
    cin.subPhase = 'windup';
    cin.progress = 0;
    cin.phaseProgress = 0;
    cin.targetIndex = targetIdx;
    cin.isCrit = isCrit;
    cin.timeScale = 1.0;
    cin.impactTriggered = false;

    this.cinematicDuration = BASIC_ATTACK_DURATION;
    this.cinematicElapsed = 0;
    this.phaseTimer = BASIC_ATTACK_DURATION;

    runtimeState.battle.heroAnim = 'lunge';
    runtimeState.battle.heroPose = 'lunge';
    runtimeState.battle.heroAnimTimer = BASIC_ATTACK_DURATION;

    store.setBattleState({
      phase: 'PLAYER_ANIM',
      selectedTargetIndex: targetIdx,
      attackQte: null,
      cameraCue: 'action_closeup',
      cinematicTitle: null,
      letterboxActive: false,
      slowMoFactor: 1.0,
    });
  }

  private triggerPlayerCinematicImpact(): void {
    const res = this.pendingResolution;
    if (!res || res.kind === 'guard') return;

    const store = useGameStore.getState();
    const { battle } = store;
    const cls = CHARACTER_CLASSES[store.classId];

    if (res.kind === 'lantern_heal') {
      const healAmount = Math.round(store.maxHp * 0.38);
      store.healPlayer(healAmount);
      soundEngine.playRuneChime(4, true);
      runtimeState.spellVfx = {
        active: true,
        timer: 1.0,
        x: runtimeState.player.x,
        y: runtimeState.player.y + 0.9,
        z: runtimeState.player.z,
        color: '#e8a43b',
      };
      const popup = this.createPopup(`+${healAmount} PV`, 'heal', 'hero');
      store.setBattleState({
        callout: this.nextCallout(`LANTERNE D'YS (+${healAmount} PV)`, 'gold'),
        floatingPopups: [...battle.floatingPopups, popup].slice(-6),
      });
      return;
    }

    const enemies = battle.enemies.map((e) => ({ ...e }));
    const targetIdx = this.getLivingTargetIndex(enemies, res.targetIndex);
    const newPopups: BattleFloatingPopup[] = [];

    let nextShieldHp = battle.shieldHp;
    let nextAp = battle.ap;
    let nextAfflictions: AfflictionId[] = [...battle.playerAfflictions];
    let nextOilTurns = battle.lanternOilBoostTurns;
    let nextPlayerMarkedTurns = battle.playerMarkedTurns;
    let calloutText = '';
    let calloutTone: 'gold' | 'cyan' | 'crimson' | 'neutral' = 'cyan';
    let anyBroke = false;

    const rankAtkMult = getRankAtkMultiplier(store.rank);
    const weaponStats = getWeaponUpgradeStats(store.weaponUpgradeTier);
    const weaponAtkMult = 1 + (weaponStats.atkMultiplierBonus ?? 0);
    const roastBreakMult = 1 + Math.max(0, store.breakBonusPct) / 100;
    const hasOmbrierMastery = store.rank >= 5 && store.classId === 'ombrier-yeun';
    const hasPasseurMastery = store.rank >= 5 && store.classId === 'passeur-ecume';
    const hasBardeMastery = store.rank >= 5 && store.classId === 'barde-tisseur';
    const hasEcaille = store.relics.includes('ecaille_pen_hir');

    const resolveGuardedTarget = (
      idx: number
    ): { idx: number; interceptedBy: string | null } => {
      const intended = enemies[idx];
      if (!intended || !intended.alive || !intended.guardedById) {
        return { idx, interceptedBy: null };
      }
      const guardIdx = enemies.findIndex(
        (e) => e.id === intended.guardedById && e.alive && !e.broken
      );
      if (guardIdx < 0 || guardIdx === idx) {
        intended.guardedById = null;
        return { idx, interceptedBy: null };
      }
      newPopups.push(
        this.createPopup('INTERCEPTION !', 'break', enemyPopupTarget(guardIdx))
      );
      return { idx: guardIdx, interceptedBy: enemies[guardIdx].name };
    };

    const applyBreakToEnemy = (
      idx: number,
      breakGain: number,
      stripArmorKind?: 'carapace_quartz' | 'voile_airain' | 'any'
    ): boolean => {
      const target = enemies[idx];
      if (!target || !target.alive) return false;
      const pTarget = enemyPopupTarget(idx);

      if (
        stripArmorKind &&
        target.armorActive &&
        (stripArmorKind === 'any' || target.armorKind === stripArmorKind)
      ) {
        const label =
          target.armorKind === 'voile_airain'
            ? "VOILE D'AIRAIN BRISÉ !"
            : 'CARAPACE FENDUE !';
        target.armorActive = false;
        newPopups.push(this.createPopup(label, 'break', pTarget));
      }

      if (target.broken || breakGain <= 0) return false;

      let scaledBreak = breakGain * rankAtkMult * roastBreakMult;
      if (hasEcaille) {
        scaledBreak *= target.armorActive ? 1.25 : 1.18;
      }
      const finalBreak = Math.max(1, Math.round(scaledBreak));
      target.breakGauge = Math.min(target.maxBreak, target.breakGauge + finalBreak);
      if (target.breakGauge >= target.maxBreak) {
        target.broken = true;
        anyBroke = true;
        if (target.armorActive) {
          target.armorActive = false;
          newPopups.push(this.createPopup('ARMURE BRISÉE !', 'break', pTarget));
        }
        if (target.shieldHp > 0) {
          target.shieldHp = 0;
          newPopups.push(this.createPopup('ÉGIDE BRISÉE !', 'break', pTarget));
        }
        if (target.guardingAllyId) {
          clearGuardLinksFor(enemies, target.id);
          newPopups.push(this.createPopup('GARDE ROMPUE !', 'break', pTarget));
        }
        // Break-Chain: breaking an enemy immediately grants +1 AP (Élan)!
        nextAp = Math.min(battle.maxAp, nextAp + 1);
        runtimeState.battle.enemyAnims[idx] = 'stagger';
        runtimeState.battle.enemyAnimTimers[idx] = 0.85;
        this.setEnemyPose(idx, 'stagger');
        this.triggerImpactFrame(0.09, 0.14, true);
        newPopups.push(this.createPopup('BRISURE ! +1 PA', 'break', pTarget));
        return true;
      }
      return false;
    };

    const applyDamageToEnemy = (
      idx: number,
      rawDmg: number,
      breakGain: number,
      isCritHit: boolean
    ): number => {
      const target = enemies[idx];
      if (!target || !target.alive) return 0;

      let dmg = rawDmg * rankAtkMult * weaponAtkMult;
      let extraBreakFromMark = 0;
      if (isCritHit && store.relics.includes('quartz_roch_ruz')) {
        dmg *= 1.2;
      }
      if (isCritHit && hasPasseurMastery) {
        dmg *= 1.15;
      }
      if (target.markedByVeil) {
        dmg *= hasOmbrierMastery ? 1.75 : 1.5;
        if (hasOmbrierMastery) {
          extraBreakFromMark = 18;
        }
        target.markedByVeil = false;
      }
      if (target.broken) {
        dmg *= 1.35;
      }
      if (target.armorActive) {
        if (target.armorKind === 'carapace_quartz') {
          dmg *= hasEcaille ? 0.72 : 0.55;
        } else if (target.armorKind === 'voile_airain') {
          dmg *= store.relics.length >= 4 ? 0.8 : 0.6;
        }
      }

      const finalDmg = Math.max(1, Math.round(dmg));
      const pTarget = enemyPopupTarget(idx);
      let hpDmg = finalDmg;
      if (target.shieldHp > 0) {
        const absorbed = Math.min(target.shieldHp, hpDmg);
        target.shieldHp -= absorbed;
        hpDmg -= absorbed;
        if (target.shieldHp <= 0) {
          newPopups.push(this.createPopup('ÉGIDE BRISÉE !', 'break', pTarget));
        }
      }
      target.hp = Math.max(0, target.hp - hpDmg);
      target.hitFlash = 0.42;

      newPopups.push(
        this.createPopup(
          hpDmg <= 0
            ? `ÉGIDE -${finalDmg}`
            : isCritHit
              ? `-${finalDmg} CRITIQUE !`
              : `-${finalDmg}`,
          hpDmg <= 0 ? 'break' : isCritHit ? 'crit' : 'damage',
          pTarget
        )
      );

      if (target.hp <= 0) {
        target.alive = false;
        target.broken = false;
        target.armorActive = false;
        target.shieldHp = 0;
        clearGuardLinksFor(enemies, target.id);
        runtimeState.battle.enemyAnims[idx] = 'dead';
        runtimeState.battle.enemyAnimTimers[idx] = 0.75;
        this.setEnemyPose(idx, 'dead');
        const remaining = enemies.filter((e) => e.alive).length;
        eventBus.emit('WRAITH_BANISHED', { wraithId: target.id, remaining });
      } else {
        const brokeNow = applyBreakToEnemy(idx, breakGain + extraBreakFromMark);
        if (!brokeNow && !target.broken) {
          runtimeState.battle.enemyAnims[idx] = 'hurt';
          runtimeState.battle.enemyAnimTimers[idx] = 0.35;
          this.setEnemyPose(idx, 'hurt');
        }
      }

      return finalDmg;
    };

    if (res.kind === 'consumable' && res.consumableId) {
      const id = res.consumableId;
      if (id === 'cidre_ker_ys') {
        const healAmt = Math.round(store.maxHp * 0.45);
        store.healPlayer(healAmt);
        runtimeState.spellVfx = {
          active: true,
          timer: 0.95,
          x: runtimeState.player.x,
          y: runtimeState.player.y + 0.9,
          z: runtimeState.player.z,
          color: '#e5a93c',
        };
        newPopups.push(this.createPopup(`+${healAmt} PV`, 'heal', 'hero'));
        calloutText = `CIDRE DE KER-YS (+${healAmt} PV)`;
        calloutTone = 'gold';
      } else if (id === 'baume_tourbe') {
        const cleansed = nextAfflictions.length > 0 || nextPlayerMarkedTurns > 0;
        nextAfflictions = [];
        nextPlayerMarkedTurns = 0;
        nextShieldHp += 30;
        runtimeState.spellVfx = {
          active: true,
          timer: 0.95,
          x: runtimeState.player.x,
          y: runtimeState.player.y + 0.9,
          z: runtimeState.player.z,
          color: '#4ec9a0',
        };
        newPopups.push(
          this.createPopup(
            cleansed ? 'PURGÉ · +30 BOUCLIER' : '+30 BOUCLIER',
            'heal',
            'hero'
          )
        );
        calloutText = cleansed
          ? 'BAUME DE TOURBE — PURGÉ & +30 BOUCLIER'
          : 'BAUME DE TOURBE (+30 BOUCLIER)';
        calloutTone = 'cyan';
      } else if (id === 'huile_lanterne') {
        nextAp = Math.min(battle.maxAp, nextAp + 2);
        nextOilTurns = 2;
        runtimeState.spellVfx = {
          active: true,
          timer: 0.95,
          x: runtimeState.player.x,
          y: runtimeState.player.y + 0.9,
          z: runtimeState.player.z,
          color: '#68d8f8',
        };
        newPopups.push(this.createPopup('+2 ÉLAN · FOCUS', 'break', 'hero'));
        calloutText = 'HUILE DE LANTERNE (+2 ÉLAN · FENÊTRES ÉLARGIES)';
        calloutTone = 'gold';
      } else if (id === 'sel_iroise') {
        for (let i = 0; i < enemies.length; i++) {
          if (!enemies[i].alive) continue;
          const isPrimary = i === targetIdx;
          const brk = isPrimary ? 75 : 35;
          if (enemies[i].shieldHp > 0) {
            enemies[i].shieldHp = 0;
            newPopups.push(
              this.createPopup('ÉGIDE DISSIPÉE !', 'break', enemyPopupTarget(i))
            );
          }
          applyBreakToEnemy(i, brk, isPrimary ? 'any' : 'carapace_quartz');
          enemies[i].hitFlash = 0.42;
          if (!enemies[i].broken) {
            runtimeState.battle.enemyAnims[i] = 'hurt';
            runtimeState.battle.enemyAnimTimers[i] = 0.55;
          }
          newPopups.push(
            this.createPopup(
              `SEL · +${Math.round(brk * rankAtkMult)} BRISURE`,
              'break',
              enemyPopupTarget(i)
            )
          );
        }
        soundEngine.playHit();
        sfx.playSlowMoImpact?.(true);
        runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.36);
        const wTarget = runtimeState.wraiths[targetIdx];
        runtimeState.spellVfx = {
          active: true,
          timer: 0.95,
          x: wTarget ? wTarget.x : runtimeState.battle.stageCenterX,
          y: (wTarget ? wTarget.y : runtimeState.battle.stageY) + 1.0,
          z: wTarget ? wTarget.z : runtimeState.battle.stageCenterZ,
          color: '#d9b8ff',
        };
        calloutText = anyBroke
          ? "SEL D'IROISE — ARMURE & POSTURE BRISÉES !"
          : "SEL D'IROISE — ARMURES & ÉGIDES DISSIPÉES !";
        calloutTone = 'gold';
      }
    } else if (res.kind === 'basic_attack') {
      const isPerfect = res.perfects > 0;
      const isGood = res.hits > 0;
      const mult = isPerfect ? 1.45 : isGood ? 1.15 : 0.9;
      const baseDmg = (cls.stats.lightDamage + weaponStats.atkBonus) * 1.15 * mult;
      const breakAmt = (isPerfect ? 34 : isGood ? 22 : 14) + weaponStats.breakBonus;

      const resolved = resolveGuardedTarget(targetIdx);
      const dealt = applyDamageToEnemy(resolved.idx, baseDmg, breakAmt, isPerfect);
      this.triggerSlashVfx(resolved.idx, isPerfect ? '#f6c358' : cls.colors.magic, 0.24);
      if (isPerfect) {
        this.triggerImpactFrame(0.09, 0.12, true);
      } else {
        runtimeState.battle.zoomPulse = Math.max(runtimeState.battle.zoomPulse, 0.05);
      }
      soundEngine.playSwing(isPerfect);
      soundEngine.playHit();
      sfx.playSlowMoImpact?.(isPerfect);
      soundEngine.playHitStopPunch(isPerfect);
      this.triggerImpactPunch(isPerfect ? 0.85 : 0.55, isPerfect ? 0.07 : 0.04, false);
      runtimeState.camera.shake = Math.max(
        runtimeState.camera.shake,
        isPerfect ? 0.42 : 0.24
      );

      calloutText = resolved.interceptedBy
        ? `${resolved.interceptedBy.toUpperCase()} INTERCEPTE ! (-${dealt} PV)`
        : anyBroke
          ? `POSTURE BRISÉE ! (-${dealt} PV)`
          : isPerfect
            ? `CRITIQUE ! (-${dealt} PV)`
            : `FRAPPE (-${dealt} PV)`;
      calloutTone = anyBroke || isPerfect || resolved.interceptedBy ? 'gold' : 'cyan';
    } else if (res.kind === 'skill' && res.skill) {
      const skill = res.skill;
      const { perfects, hits, totalBeats } = res;
      const qteMult =
        1 +
        (perfects / Math.max(1, totalBeats)) * 0.42 +
        ((hits - perfects) / Math.max(1, totalBeats)) * 0.15;
      const echoBonus = store.relics.includes('echo_saint_michel') ? 1.25 : 1.0;
      const baseSkillPower =
        (Math.max(cls.stats.spellDamage, cls.stats.heavyDamage) + weaponStats.atkBonus) *
        skill.damageMultiplier *
        qteMult *
        echoBonus;
      const breakScale = 1 + (perfects / Math.max(1, totalBeats)) * 0.3;

      if (skill.effect === 'granite_shield') {
        const shieldGain = 40 + perfects * 18;
        nextShieldHp += shieldGain;
        this.counterBonusActive = true;
        soundEngine.playSpell(store.classId);
        sfx.playSlowMoImpact?.(true);
        runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.3);
        runtimeState.spellVfx = {
          active: true,
          timer: 1.05,
          x: runtimeState.player.x,
          y: runtimeState.player.y + 0.9,
          z: runtimeState.player.z,
          color: cls.colors.magic,
        };
        newPopups.push(this.createPopup(`+${shieldGain} ÉGIDE`, 'break', 'hero'));
        calloutText = `ÉGIDE DE GRANIT (+${shieldGain} BOUCLIER)`;
        calloutTone = 'gold';
      } else if (skill.effect === 'soothing_ballad') {
        const healAmt = Math.round(store.maxHp * (0.34 + perfects * 0.12));
        const apGain = 2 + perfects;
        store.healPlayer(healAmt);
        nextAp = Math.min(battle.maxAp, nextAp + apGain);
        soundEngine.playSpell(store.classId);
        soundEngine.playRuneChime(4, true);
        runtimeState.spellVfx = {
          active: true,
          timer: 1.05,
          x: runtimeState.player.x,
          y: runtimeState.player.y + 0.9,
          z: runtimeState.player.z,
          color: cls.colors.magic,
        };
        newPopups.push(this.createPopup(`+${healAmt} PV`, 'heal', 'hero'));
        newPopups.push(this.createPopup(`+${apGain} ÉLAN`, 'break', 'hero'));
        calloutText = `CHANT D'APAISEMENT (+${healAmt} PV, +${apGain} ÉLAN)`;
        calloutTone = 'gold';
      } else if (skill.target === 'all') {
        let totalDealt = 0;
        let cleansedAny = false;
        if (
          skill.effect === 'iroise_wave' &&
          (nextAfflictions.length > 0 || nextPlayerMarkedTurns > 0)
        ) {
          nextAfflictions = [];
          nextPlayerMarkedTurns = 0;
          nextShieldHp += 14;
          cleansedAny = true;
          newPopups.push(this.createPopup('PURIFIÉ · +14', 'heal', 'hero'));
        }
        for (let i = 0; i < enemies.length; i++) {
          if (!enemies[i].alive) continue;
          if (
            skill.effect === 'alignment_quake' &&
            enemies[i].armorActive &&
            enemies[i].armorKind === 'carapace_quartz'
          ) {
            enemies[i].armorActive = false;
            newPopups.push(
              this.createPopup('CARAPACE FENDUE !', 'break', enemyPopupTarget(i))
            );
          }
          totalDealt += applyDamageToEnemy(
            i,
            baseSkillPower,
            Math.round((skill.breakPower + weaponStats.breakBonus) * breakScale),
            perfects > 0
          );
        }
        this.triggerSlashVfx(targetIdx, perfects > 0 ? '#f6c358' : cls.colors.magic, 0.34);
        if (perfects > 0) {
          this.triggerImpactFrame(0.09, 0.14, true);
        } else {
          runtimeState.battle.zoomPulse = Math.max(runtimeState.battle.zoomPulse, 0.09);
        }
        soundEngine.playSpell(store.classId);
        soundEngine.playHit();
        sfx.playSlowMoImpact?.(true);
        soundEngine.playHitStopPunch(true);
        this.triggerImpactPunch(perfects > 0 ? 0.95 : 0.72, 0.075, false);
        runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.48);
        runtimeState.spellVfx = {
          active: true,
          timer: 1.05,
          x: runtimeState.battle.stageCenterX,
          y: runtimeState.battle.stageY + 0.9,
          z: runtimeState.battle.stageCenterZ,
          color: cls.colors.magic,
        };
        calloutText = anyBroke
          ? `POSTURE BRISÉE ! (${totalDealt} DÉGÂTS)`
          : cleansedAny
            ? `${skill.name.toUpperCase()} ! (${totalDealt} DÉGÂTS · PURIFIÉ)`
            : `${skill.name.toUpperCase()} ! (${totalDealt} DÉGÂTS)`;
        calloutTone = anyBroke || perfects > 0 || cleansedAny ? 'gold' : 'cyan';
      } else {
        const resolved = resolveGuardedTarget(targetIdx);
        const effTargetIdx = resolved.idx;
        const wasMarked = Boolean(enemies[effTargetIdx]?.markedByVeil);
        const targetRef = enemies[effTargetIdx];
        const extraCrit =
          skill.effect === 'harpoon_pierce' && perfects > 0
            ? 1.2
            : skill.effect === 'ys_requiem' &&
                (targetRef?.broken || targetRef?.armorActive)
              ? 1.25
              : 1.0;
        const dealt = applyDamageToEnemy(
          effTargetIdx,
          baseSkillPower * extraCrit,
          Math.round((skill.breakPower + weaponStats.breakBonus) * breakScale),
          perfects > 0
        );

        if (skill.effect === 'shockwave') {
          for (let i = 0; i < enemies.length; i++) {
            if (i !== effTargetIdx && enemies[i].alive) {
              applyDamageToEnemy(i, baseSkillPower * 0.38, 20, false);
            }
          }
        }

        if (skill.effect === 'ys_requiem' && perfects > 0) {
          nextAp = Math.min(battle.maxAp, nextAp + 1);
          newPopups.push(this.createPopup('+1 ÉLAN · REQUIEM', 'break', 'hero'));
        }

        if (skill.effect === 'threshold_harvest' && dealt > 0) {
          const siphon = Math.max(4, Math.round(dealt * (wasMarked ? 0.3 : 0.22)));
          store.healPlayer(siphon);
          newPopups.push(this.createPopup(`+${siphon} PV DRAIN`, 'heal', 'hero'));
        }

        if (skill.effect === 'veil_mark' && enemies[effTargetIdx]?.alive) {
          enemies[effTargetIdx].markedByVeil = true;
          const pctLabel = hasOmbrierMastery ? '+75%' : '+50%';
          newPopups.push(
            this.createPopup(`MARQUÉ ${pctLabel}`, 'break', enemyPopupTarget(effTargetIdx))
          );
        }

        this.triggerSlashVfx(effTargetIdx, perfects > 0 ? '#f6c358' : cls.colors.magic, 0.32);
        if (perfects > 0) {
          this.triggerImpactFrame(0.09, 0.14, true);
        } else {
          runtimeState.battle.zoomPulse = Math.max(runtimeState.battle.zoomPulse, 0.09);
        }
        soundEngine.playSpell(store.classId);
        soundEngine.playHit();
        sfx.playSlowMoImpact?.(true);
        soundEngine.playHitStopPunch(perfects > 0);
        this.triggerImpactPunch(perfects > 0 ? 0.96 : 0.72, perfects > 0 ? 0.075 : 0.055, false);
        runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.46);

        const wTarget = runtimeState.wraiths[effTargetIdx];
        runtimeState.spellVfx = {
          active: true,
          timer: 1.0,
          x: wTarget ? wTarget.x : runtimeState.battle.stageCenterX,
          y: (wTarget ? wTarget.y : runtimeState.battle.stageY) + 1.0,
          z: wTarget ? wTarget.z : runtimeState.battle.stageCenterZ,
          color: cls.colors.magic,
        };

        if (resolved.interceptedBy) {
          calloutText = `${resolved.interceptedBy.toUpperCase()} INTERCEPTE ! (-${dealt} PV)`;
          calloutTone = 'gold';
        } else if (skill.effect === 'veil_mark') {
          const pctLabel = hasOmbrierMastery ? '+75%' : '+50%';
          calloutText = `MARQUE DE L'ANNWN (-${dealt} PV · ${pctLabel} PROCHAIN COUP)`;
          calloutTone = 'cyan';
        } else {
          calloutText = anyBroke
            ? `POSTURE BRISÉE ! (-${dealt} PV)`
            : `${skill.name.toUpperCase()} ! (-${dealt} PV)`;
          calloutTone = anyBroke || perfects > 0 ? 'gold' : 'cyan';
        }
      }

      // Rank 5 Mastery: `barde-tisseur` (Cantique du Sanctuaire) — every skill heals +10% Max HP & grants +14 Shield!
      if (hasBardeMastery) {
        const mHeal = Math.round(store.maxHp * 0.1);
        store.healPlayer(mHeal);
        nextShieldHp += 14;
        newPopups.push(
          this.createPopup(`+${mHeal} PV · +14 BOUCLIER`, 'heal', 'hero')
        );
      }
    }

    if (anyBroke) {
      soundEngine.playRuneChime(5, true);
      this.applyMenhirBreakShockwave(enemies, newPopups);
    }

    const phaseTwoTriggered = this.checkAndTriggerBossPhaseTwo(enemies, newPopups);

    this.syncRuntimeWraiths(enemies);
    const livingRemaining = enemies.filter((e) => e.alive).length;
    const nextTarget = this.getLivingTargetIndex(enemies, targetIdx);

    useGameStore.setState({ activeWraithCount: livingRemaining });
    store.setBattleState({
      ap: nextAp,
      shieldHp: nextShieldHp,
      playerAfflictions: nextAfflictions,
      lanternOilBoostTurns: nextOilTurns,
      playerMarkedTurns: nextPlayerMarkedTurns,
      enemies,
      selectedTargetIndex: nextTarget,
      callout: phaseTwoTriggered
        ? this.nextCallout("PHASE II — LE GLAS D'YS !", 'crimson')
        : this.nextCallout(calloutText, calloutTone),
      floatingPopups: [...battle.floatingPopups, ...newPopups].slice(-6),
    });
  }

  private tickPlayerCinematic(dt: number): boolean {
    const res = this.pendingResolution;
    if (!res || res.kind === 'guard') {
      this.phaseTimer -= dt;
      return this.phaseTimer <= 0;
    }

    const cin = runtimeState.battle.cinematic;

    if (cin.hitStopTimer > 0) {
      cin.hitStopTimer = Math.max(0, cin.hitStopTimer - dt);
      cin.timeScale = 0.04;
      runtimeState.battle.slowMoFactor = 0.04;
      return false;
    }

    this.cinematicElapsed += dt;
    const prog = clamp01(this.cinematicElapsed / Math.max(0.01, this.cinematicDuration));
    cin.progress = prog;

    const liveStore = useGameStore.getState();
    const slotOff = getBattleEnemySlotOffset(
      res.targetIndex,
      Math.max(1, liveStore.battle.enemies.length)
    );
    const targetSide = slotOff.lateral;
    const cls = CHARACTER_CLASSES[liveStore.classId];
    let trailActive = false;
    let trailIntensity = 0;

    if (res.kind === 'basic_attack') {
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
        trailActive = cin.phaseProgress > 0.55;
        trailIntensity = trailActive ? (cin.phaseProgress - 0.55) / 0.45 * 0.6 : 0;
      } else if (prog < aEnd) {
        cin.subPhase = 'approach';
        cin.phaseProgress = clamp01((prog - wEnd) / (aEnd - wEnd));
        cin.timeScale = 1.0;
        const e = easeInOutQuad(cin.phaseProgress);
        cin.heroOffsetFwd = lerp(-0.35, 4.85, e);
        cin.heroOffsetSide = lerp(0, targetSide * 0.85, e);
        cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 0.55;
        trailActive = true;
        trailIntensity = 1.0;
      } else if (prog < sEnd) {
        cin.subPhase = 'impact_slowmo';
        cin.phaseProgress = clamp01((prog - aEnd) / (sEnd - aEnd));
        if (!cin.impactTriggered) {
          cin.impactTriggered = true;
          cin.hitStopTimer = 0.09;
          this.triggerPlayerCinematicImpact();
        }
        cin.timeScale = 0.2;
        cin.heroOffsetFwd = 4.85 + 0.35 * easeOutCubic(cin.phaseProgress);
        cin.heroOffsetSide = targetSide * 0.85;
        cin.heroJumpY = 0;
        trailActive = true;
        trailIntensity = lerp(1.0, 0.35, cin.phaseProgress);
      } else if (prog < fEnd) {
        cin.subPhase = 'follow_through';
        cin.phaseProgress = clamp01((prog - sEnd) / (fEnd - sEnd));
        cin.timeScale = lerp(0.32, 1.0, cin.phaseProgress);
        cin.heroOffsetFwd = 5.2;
        cin.heroOffsetSide = targetSide * 0.85;
        cin.heroJumpY = 0;
        trailActive = cin.phaseProgress < 0.6;
        trailIntensity = trailActive ? (1 - cin.phaseProgress / 0.6) * 0.35 : 0;
      } else {
        cin.subPhase = 'return';
        cin.phaseProgress = clamp01((prog - fEnd) / (1 - fEnd));
        cin.timeScale = 1.0;
        const e = easeInOutQuad(cin.phaseProgress);
        cin.heroOffsetFwd = lerp(5.2, 0, e);
        cin.heroOffsetSide = lerp(targetSide * 0.85, 0, e);
        cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 0.45;
      }
    } else if (res.kind === 'skill') {
      const skillId = cin.skillId;
      const isLeap = isMeleeLeapSkill(skillId);
      const isDash = isMeleeDashSkill(skillId);
      const isMelee = isLeap || isDash;
      const wEnd = 0.26;
      const aEnd = 0.5;
      const sEnd = 0.82;
      const fEnd = 0.91;

      if (prog < wEnd) {
        cin.subPhase = 'windup';
        cin.phaseProgress = clamp01(prog / wEnd);
        cin.timeScale = 0.92;
        cin.heroOffsetFwd =
          isMelee
            ? -0.4 * easeOutCubic(cin.phaseProgress)
            : 0.25 * easeOutCubic(cin.phaseProgress);
        cin.heroOffsetSide = 0;
        cin.heroJumpY = 0;
        if (isMelee && cin.phaseProgress > 0.5) {
          trailActive = true;
          trailIntensity = (cin.phaseProgress - 0.5) * 1.4;
        }
      } else if (prog < aEnd) {
        cin.subPhase = 'approach';
        cin.phaseProgress = clamp01((prog - wEnd) / (aEnd - wEnd));
        cin.timeScale = 0.95;
        if (!this.spellMidSfxFired && cin.phaseProgress >= 0.3) {
          this.spellMidSfxFired = true;
          soundEngine.playSwing(true);
        }
        const e = easeInOutQuad(cin.phaseProgress);
        if (isLeap) {
          cin.heroOffsetFwd = lerp(-0.4, 4.65, e);
          cin.heroOffsetSide = lerp(0, targetSide * 0.85, e);
          cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 2.45;
          trailActive = true;
          trailIntensity = 1.0;
        } else if (isDash) {
          cin.heroOffsetFwd = lerp(-0.4, 4.75, e);
          cin.heroOffsetSide = lerp(0, targetSide * 0.85, e);
          cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 0.35;
          trailActive = true;
          trailIntensity = 1.0;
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
          this.triggerPlayerCinematicImpact();
        }
        cin.timeScale = 0.22;
        if (isMelee) {
          cin.heroOffsetFwd =
            (isLeap ? 4.65 : 4.75) + 0.3 * easeOutCubic(cin.phaseProgress);
          cin.heroOffsetSide = targetSide * 0.85;
          cin.heroJumpY = 0;
          trailActive = true;
          trailIntensity = lerp(1.0, 0.35, cin.phaseProgress);
        } else {
          cin.heroOffsetFwd = 1.25;
          cin.heroOffsetSide = 0;
          cin.heroJumpY = 0;
        }
      } else if (prog < fEnd) {
        cin.subPhase = 'follow_through';
        cin.phaseProgress = clamp01((prog - sEnd) / (fEnd - sEnd));
        cin.timeScale = lerp(0.35, 1.0, cin.phaseProgress);
        if (isMelee && cin.phaseProgress < 0.5) {
          trailActive = true;
          trailIntensity = (1 - cin.phaseProgress * 2) * 0.35;
        }
      } else {
        cin.subPhase = 'return';
        cin.phaseProgress = clamp01((prog - fEnd) / (1 - fEnd));
        cin.timeScale = 1.0;
        const e = easeInOutQuad(cin.phaseProgress);
        const startFwd = isLeap ? 4.95 : isDash ? 5.05 : 1.25;
        const startSide = isMelee ? targetSide * 0.85 : 0;
        cin.heroOffsetFwd = lerp(startFwd, 0, e);
        cin.heroOffsetSide = lerp(startSide, 0, e);
        cin.heroJumpY =
          isMelee ? Math.sin(cin.phaseProgress * Math.PI) * 0.5 : 0;
      }
    } else if (res.kind === 'lantern_heal' || res.kind === 'consumable') {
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
          this.triggerPlayerCinematicImpact();
        }
        cin.timeScale = res.kind === 'consumable' ? 0.65 : 0.45;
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

    void trailActive;
    void trailIntensity;
    void cls;

    runtimeState.battle.slowMoFactor = cin.timeScale;
    const storeBattle = useGameStore.getState().battle;
    if (Math.abs(cin.timeScale - storeBattle.slowMoFactor) > 0.05) {
      useGameStore.getState().setBattleState({ slowMoFactor: cin.timeScale });
    }

    return prog >= 1;
  }

  private executeEnemySynergyTurn(idx: number, kind: BattleEnemyIntentKind): void {
    const store = useGameStore.getState();
    const { battle } = store;
    const enemies = battle.enemies.map((e) => ({ ...e }));
    const actor = enemies[idx];
    if (!actor || !actor.alive) {
      this.startNextEnemyOrPlayerTurn(idx + 1);
      return;
    }

    const popups: BattleFloatingPopup[] = [];
    let nextAfflictions = [...battle.playerAfflictions];
    let nextMarkedTurns = battle.playerMarkedTurns;
    let calloutText = '';
    let calloutTone: 'gold' | 'cyan' | 'crimson' | 'neutral' = 'crimson';

    if (kind === 'chant_bolster') {
      const livingAllies = enemies.filter((e, i) => i !== idx && e.alive);
      actor.synergyCooldown = 2;
      soundEngine.playSpell('barde-tisseur');
      runtimeState.battle.enemyAnims[idx] = 'roar';
      runtimeState.battle.enemyAnimTimers[idx] = 0.85;

      const wActor = runtimeState.wraiths[idx];
      runtimeState.spellVfx = {
        active: true,
        timer: 1.0,
        x: wActor ? wActor.x : runtimeState.battle.stageCenterX,
        y: (wActor ? wActor.y : runtimeState.battle.stageY) + 1.1,
        z: wActor ? wActor.z : runtimeState.battle.stageCenterZ,
        color: '#c474ff',
      };

      if (livingAllies.length > 0) {
        for (let i = 0; i < enemies.length; i++) {
          const e = enemies[i];
          if (!e.alive) continue;
          if (i !== idx || e.shieldHp < 18) {
            e.shieldHp = Math.min(60, e.shieldHp + 26);
          }
          if (i !== idx) {
            e.bolsteredTurns = Math.max(e.bolsteredTurns, 2);
            popups.push(
              this.createPopup('+26 ÉGIDE · EXALTÉ', 'break', enemyPopupTarget(i))
            );
          }
        }
        nextMarkedTurns = Math.max(nextMarkedTurns, 2);
        popups.push(this.createPopup('MARQUÉ PAR LE VOILE', 'crit', 'hero'));
        calloutText = `${actor.name.toUpperCase()} — CHANT DU VOILE !`;
        calloutTone = 'crimson';
      } else {
        // Solo Hurleur hexes & marks the player
        const desiredAff: AfflictionId =
          isPenHirEncounter(battle.encounterKind, battle.waysideSiteId) ||
          battle.encounterKind === 'sea_guardian'
            ? 'brulure_sel'
            : 'froid_marais';
        if (!nextAfflictions.includes(desiredAff)) {
          nextAfflictions.push(desiredAff);
        }
        nextMarkedTurns = Math.max(nextMarkedTurns, 3);
        actor.shieldHp = Math.min(60, actor.shieldHp + 24);
        popups.push(
          this.createPopup(
            desiredAff === 'brulure_sel' ? 'MALÉDICTION · SEL' : 'MALÉDICTION · FROID',
            'crit',
            'hero'
          )
        );
        popups.push(this.createPopup('+24 ÉGIDE', 'break', enemyPopupTarget(idx)));
        calloutText = `${actor.name.toUpperCase()} — MALÉDICTION DU VOILE !`;
        calloutTone = 'crimson';
      }
    } else if (kind === 'guard_stance') {
      actor.synergyCooldown = 2;
      soundEngine.playSpell('garde-menhir');
      runtimeState.battle.enemyAnims[idx] = 'roar';
      runtimeState.battle.enemyAnimTimers[idx] = 0.85;

      const allyIdx = pickGuardTargetIndex(enemies, idx);
      if (allyIdx >= 0) {
        clearGuardLinksFor(enemies, actor.id);
        const ally = enemies[allyIdx];
        actor.guardingAllyId = ally.id;
        ally.guardedById = actor.id;
        actor.shieldHp = Math.min(50, actor.shieldHp + 18);
        popups.push(
          this.createPopup('INTERCEPTION +18', 'break', enemyPopupTarget(idx))
        );
        popups.push(
          this.createPopup('PROTÉGÉ !', 'break', enemyPopupTarget(allyIdx))
        );
        calloutText = `${actor.name.toUpperCase()} PROTÈGE ${ally.name.toUpperCase()} !`;
        calloutTone = 'gold';
      } else {
        actor.shieldHp = Math.min(50, actor.shieldHp + 24);
        actor.armorKind = 'carapace_quartz';
        actor.armorActive = true;
        popups.push(
          this.createPopup('CARAPACE +24 ÉGIDE', 'break', enemyPopupTarget(idx))
        );
        calloutText = `${actor.name.toUpperCase()} — REMPART DE GRANIT !`;
        calloutTone = 'gold';
      }

      const wActor = runtimeState.wraiths[idx];
      runtimeState.spellVfx = {
        active: true,
        timer: 0.95,
        x: wActor ? wActor.x : runtimeState.battle.stageCenterX,
        y: (wActor ? wActor.y : runtimeState.battle.stageY) + 1.0,
        z: wActor ? wActor.z : runtimeState.battle.stageCenterZ,
        color: '#e8aa46',
      };
    }

    store.setBattleState({
      enemies,
      playerAfflictions: nextAfflictions,
      playerMarkedTurns: nextMarkedTurns,
      callout: this.nextCallout(calloutText, calloutTone),
      floatingPopups: [...battle.floatingPopups, ...popups].slice(-6),
    });

    this.startNextEnemyOrPlayerTurn(idx + 1);
  }

  private startNextEnemyOrPlayerTurn(startIndex: number): void {
    const store = useGameStore.getState();
    const { battle } = store;

    this.resetCinematic();
    this.synergyActionPending = null;
    this.currentEnemyChainActive = false;

    if (battle.enemies.every((e) => !e.alive)) {
      this.enterVictory();
      return;
    }

    let nextIdx = -1;
    for (let i = startIndex; i < battle.enemies.length; i++) {
      if (battle.enemies[i].alive) {
        nextIdx = i;
        break;
      }
    }

    if (nextIdx === -1) {
      const nextTurn = battle.turnNumber + 1;
      const nextMarkedTurns = Math.max(0, battle.playerMarkedTurns - 1);

      const updatedEnemies: BattleEnemyState[] = battle.enemies.map((e, i, all) => {
        if (!e.alive) return e;
        const decBolster = Math.max(0, e.bolsteredTurns - 1);
        const decCooldown = Math.max(0, e.synergyCooldown - 1);
        const livingAllies = all.filter((other, oi) => oi !== i && other.alive);

        // Hurleur du Voile: periodically chants to shield/bolster allies (or hex when alone)
        if (e.archetypeId === 'hurleur_voile' && decCooldown === 0) {
          const allyNeedsBuff = livingAllies.some(
            (a) => a.shieldHp <= 0 || a.bolsteredTurns <= 0
          );
          if (allyNeedsBuff || (livingAllies.length === 0 && nextTurn % 2 === 0)) {
            return {
              ...e,
              bolsteredTurns: decBolster,
              synergyCooldown: decCooldown,
              intentKind: 'chant_bolster',
              intentName:
                livingAllies.length > 0 ? 'Chant du Voile' : 'Malédiction du Voile',
              intentBeats: 0,
              damagePerBeat: 0,
            };
          }
        }

        // Garde-Cairn: re-establishes guard stance when no living ally is currently guarded
        if (e.archetypeId === 'garde_cairn' && decCooldown === 0 && livingAllies.length > 0) {
          const guardedStillAlive =
            Boolean(e.guardingAllyId) &&
            livingAllies.some((a) => a.id === e.guardingAllyId);
          if (!guardedStillAlive) {
            return {
              ...e,
              bolsteredTurns: decBolster,
              synergyCooldown: decCooldown,
              intentKind: 'guard_stance',
              intentName: 'Rempart de Cairn',
              intentBeats: 0,
              damagePerBeat: 0,
            };
          }
        }

        let intent: EnemyIntentDef;
        if (e.isBoss) {
          const pool =
            battle.bossPhase === 2 ? BOSS_PHASE2_INTENTS : BOSS_PHASE1_INTENTS;
          intent = pool[(nextTurn - 1) % pool.length];
        } else {
          const pool = getEnemyIntentPool(
            e.slotIndex,
            battle.encounterKind,
            e.archetypeId,
            battle.waysideSiteId
          );
          intent = pool[(nextTurn - 1 + e.slotIndex) % pool.length];
        }
        return {
          ...e,
          bolsteredTurns: decBolster,
          synergyCooldown: decCooldown,
          intentKind: 'attack',
          intentName: intent.name,
          intentBeats: intent.beats,
          damagePerBeat: intent.damage,
        };
      });

      const coldUncountered =
        battle.playerAfflictions.includes('froid_marais') &&
        !store.relics.includes('torc_tumulus') &&
        !store.relics.includes('goutte_annwn');
      const apRegen = coldUncountered ? 0 : 1;
      const nextAp = Math.min(battle.maxAp, battle.ap + apRegen);
      const nextOilTurns = Math.max(0, battle.lanternOilBoostTurns - 1);

      let nextShieldHp = battle.shieldHp;
      const turnPopups: BattleFloatingPopup[] = [];
      let turnCallout = `TOUR ${nextTurn} — À VOUS`;
      let turnTone: 'gold' | 'cyan' | 'crimson' | 'neutral' = 'cyan';

      if (battle.playerAfflictions.includes('brulure_sel')) {
        let dot = Math.max(4, Math.round(store.maxHp * 0.06));
        if (store.relics.includes('tourbe_yeun')) dot = Math.round(dot * 0.5);
        if (store.relics.includes('medaillon_sainte_marine')) dot = Math.round(dot * 0.5);
        dot = Math.max(2, dot);

        let remainingDot = dot;
        if (nextShieldHp > 0) {
          const absorbed = Math.min(nextShieldHp, remainingDot);
          nextShieldHp -= absorbed;
          remainingDot -= absorbed;
        }
        if (remainingDot > 0) {
          const safeLoss = Math.min(Math.max(0, store.hp - 1), remainingDot);
          if (safeLoss > 0) {
            store.damagePlayer(safeLoss);
          }
          turnPopups.push(
            this.createPopup(`BRÛLURE -${dot}`, 'damage', 'hero')
          );
        } else {
          turnPopups.push(
            this.createPopup(`SEL ABSORBÉ (-${dot})`, 'break', 'hero')
          );
        }
        turnCallout = `TOUR ${nextTurn} — BRÛLURE DE SEL (-${dot})`;
        turnTone = 'crimson';
      } else if (coldUncountered) {
        turnPopups.push(this.createPopup('FROID · 0 ÉLAN', 'damage', 'hero'));
        turnCallout = `TOUR ${nextTurn} — FROID DU MARAIS (0 ÉLAN)`;
        turnTone = 'neutral';
      }

      const nextTarget = this.getLivingTargetIndex(
        updatedEnemies,
        battle.selectedTargetIndex
      );

      runtimeState.battle.heroAnim = 'idle';
      runtimeState.battle.heroPose = 'idle';
      runtimeState.battle.heroAnimTimer = 0;
      for (let i = 0; i < updatedEnemies.length; i++) {
        if (updatedEnemies[i].alive && !updatedEnemies[i].broken) {
          runtimeState.battle.enemyAnims[i] = 'idle';
          this.setEnemyPose(i, 'idle');
        }
      }

      store.setBattleState({
        phase: 'PLAYER_MENU',
        turnNumber: nextTurn,
        ap: nextAp,
        shieldHp: nextShieldHp,
        lanternOilBoostTurns: nextOilTurns,
        playerMarkedTurns: nextMarkedTurns,
        guardActive: false,
        enemies: updatedEnemies,
        selectedTargetIndex: nextTarget,
        pendingAction: null,
        attackQte: null,
        enemyTelegraph: null,
        callout: this.nextCallout(turnCallout, turnTone),
        cameraCue: 'hero_shoulder',
        slowMoFactor: 1,
        cinematicTitle: null,
        letterboxActive: false,
        floatingPopups:
          turnPopups.length > 0
            ? [...battle.floatingPopups, ...turnPopups].slice(-6)
            : battle.floatingPopups,
      });
      return;
    }

    this.activeEnemyIndex = nextIdx;
    this.currentEnemyHitLanded = false;
    runtimeState.battle.activeEnemyIndex = nextIdx;
    const enemy = battle.enemies[nextIdx];

    if (enemy.broken) {
      this.skipBrokenEnemy = true;
      this.phaseTimer = ENEMY_BROKEN_SKIP_DURATION;
      runtimeState.battle.enemyAnims[nextIdx] = 'stagger';
      this.setEnemyPose(nextIdx, 'stagger');
      runtimeState.battle.enemyAnimTimers[nextIdx] = ENEMY_BROKEN_SKIP_DURATION;

      store.setBattleState({
        phase: 'ENEMY_INTRO',
        enemyTelegraph: null,
        callout: this.nextCallout(`${enemy.name.toUpperCase()} BRISÉ !`, 'gold'),
        cameraCue: 'enemy_focus',
        cinematicTitle: null,
        letterboxActive: false,
      });
      return;
    }

    // Synergy support/guard intent resolution (Hurleur chant_bolster / Garde-Cairn guard_stance)
    if (enemy.intentKind === 'chant_bolster' || enemy.intentKind === 'guard_stance') {
      this.skipBrokenEnemy = false;
      this.synergyActionPending = enemy.intentKind;
      this.phaseTimer = SYNERGY_INTRO_DURATION;
      runtimeState.battle.enemyAnims[nextIdx] = 'windup';
      this.setEnemyPose(nextIdx, 'windup');
      runtimeState.battle.enemyAnimTimers[nextIdx] = SYNERGY_INTRO_DURATION;

      store.setBattleState({
        phase: 'ENEMY_INTRO',
        enemyTelegraph: null,
        callout: this.nextCallout(
          `${enemy.name.toUpperCase()} — ${enemy.intentName.toUpperCase()}`,
          enemy.intentKind === 'guard_stance' ? 'gold' : 'crimson'
        ),
        cameraCue: 'enemy_focus',
        cinematicTitle: null,
        letterboxActive: false,
      });
      return;
    }

    const chainActive = isLameBrumeChainActive(enemy, battle);
    this.currentEnemyChainActive = chainActive;

    const intentDef = resolveEnemyIntentDef(
      enemy,
      battle.turnNumber,
      battle.bossPhase,
      battle.encounterKind,
      chainActive,
      battle.waysideSiteId
    );
    this.currentEnemyParryableBeats = intentDef.beatKinds.filter(
      (k) => k === 'parryable'
    ).length;

    this.skipBrokenEnemy = false;
    this.phaseTimer = ENEMY_INTRO_DURATION;
    runtimeState.battle.enemyAnims[nextIdx] = 'windup';
    this.setEnemyPose(nextIdx, 'windup');
    runtimeState.battle.enemyAnimTimers[nextIdx] = ENEMY_INTRO_DURATION;

    store.setBattleState({
      phase: 'ENEMY_INTRO',
      enemyTelegraph: null,
      callout: this.nextCallout(
        chainActive
          ? `${enemy.name.toUpperCase()} — ENCHAÎNEMENT DE BRUME !`
          : `${enemy.name.toUpperCase()} — ${enemy.intentName.toUpperCase()}`,
        'crimson'
      ),
      cameraCue: 'enemy_focus',
      cinematicTitle: null,
      letterboxActive: false,
    });
  }

  private startTelegraphBeat(
    enemyIndex: number,
    beatIndex: number,
    parriesLanded: number
  ): void {
    const store = useGameStore.getState();
    const { battle } = store;
    const enemy = battle.enemies[enemyIndex];
    if (!enemy || !enemy.alive) {
      this.startNextEnemyOrPlayerTurn(enemyIndex + 1);
      return;
    }

    const intentDef = resolveEnemyIntentDef(
      enemy,
      battle.turnNumber,
      battle.bossPhase,
      battle.encounterKind,
      this.currentEnemyChainActive,
      battle.waysideSiteId
    );
    const totalBeats = intentDef.beats;
    const attackKind: BattleAttackKind =
      intentDef.beatKinds[beatIndex] ?? 'parryable';
    const feintBeat = (intentDef.beatTempos?.[beatIndex] ?? 'normal') === 'feint';

    const {
      dodgeStart,
      dodgeEnd,
      parryStart,
      parryEnd,
      beatDuration,
      slowMoFactor,
      tierLabel,
    } = this.computeDefenseWindows(battle.guardActive, enemy);

    this.telegraphPingPlayed = false;
    this.telegraphImpactApplied = false;
    this.telegraphAttemptUsed = false;
    this.telegraphPauseTimer = 0;
    this.currentBeatDuration = beatDuration;
    this.currentBeatSlowMo = slowMoFactor;
    this.feintStutterDone = false;
    this.feintStutterTimer = 0;
    this.strikeFlashFired = false;

    const cin = runtimeState.battle.cinematic;
    cin.kind = 'enemy_lunge';
    cin.skillId = '';
    cin.subPhase = 'windup';
    cin.progress = 0;
    cin.phaseProgress = 0;
    cin.hitStopTimer = 0;
    cin.timeScale = 1.0;
    cin.targetIndex = enemyIndex;
    cin.impactTriggered = false;
    cin.enemyLungeFwd = 0;
    cin.enemyLungeSide = 0;

    runtimeState.battle.activeEnemyIndex = enemyIndex;
    runtimeState.battle.enemyAnims[enemyIndex] = 'windup';
    this.setEnemyPose(enemyIndex, 'windup');
    runtimeState.battle.enemyAnimTimers[enemyIndex] = beatDuration;

    store.triggerTutorial('combat_defense');

    store.setBattleState({
      phase: 'ENEMY_TELEGRAPH',
      enemyTelegraph: {
        active: true,
        enemyIndex,
        attackName:
          this.currentEnemyChainActive && beatIndex === totalBeats - 1
            ? `${enemy.intentName} · Feinte`
            : enemy.intentName,
        attackKind,
        beatIndex,
        totalBeats,
        progress: 0,
        parryWindowStart: parryStart,
        parryWindowEnd: parryEnd,
        dodgeWindowStart: dodgeStart,
        dodgeWindowEnd: dodgeEnd,
        beatResolved: false,
        beatOutcome: '',
        parriesLanded,
        feintBeat,
        feintStutterActive: false,
        strikeFlashActive: false,
        tierLabel,
      },
      cameraCue: 'enemy_focus',
    });
  }

  private enterCounterAttack(enemyIndex: number): void {
    const store = useGameStore.getState();
    this.cinematicElapsed = 0;
    this.cinematicDuration = COUNTER_ANIM_DURATION;
    this.phaseTimer = COUNTER_ANIM_DURATION;

    const cin = runtimeState.battle.cinematic;
    const prevEnemyLunge = cin.enemyLungeFwd;
    const prevEnemySide = cin.enemyLungeSide;

    cin.kind = 'parry_counter';
    cin.skillId = '';
    cin.subPhase = 'windup';
    cin.progress = 0;
    cin.phaseProgress = 0;
    cin.hitStopTimer = 0.08;
    cin.timeScale = 0.15;
    cin.heroOffsetFwd = 0;
    cin.heroOffsetSide = 0;
    cin.heroJumpY = 0;
    cin.targetIndex = enemyIndex;
    cin.impactTriggered = false;
    cin.enemyLungeFwd = Math.max(2.6, prevEnemyLunge);
    cin.enemyLungeSide = prevEnemySide;
    cin.isCrit = true;

    runtimeState.battle.activeEnemyIndex = enemyIndex;
    runtimeState.battle.heroAnim = 'counter';
    runtimeState.battle.heroPose = 'counter';
    runtimeState.battle.heroAnimTimer = COUNTER_ANIM_DURATION;
    runtimeState.battle.slowMoFactor = 0.15;
    runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.36);

    musicEngine.playCounterSwell();

    store.setBattleState({
      phase: 'COUNTER_ANIM',
      enemyTelegraph: null,
      callout: this.nextCallout('CONTRE-ATTAQUE PARFAITE !', 'gold'),
      cameraCue: 'parry_counter',
      slowMoFactor: 0.15,
      cinematicTitle: 'CONTRE-ATTAQUE PARFAITE',
      letterboxActive: true,
    });
  }

  private applyCounterImpact(): void {
    const store = useGameStore.getState();
    const { battle } = store;
    const cls = CHARACTER_CLASSES[store.classId];
    const enemies = battle.enemies.map((e) => ({ ...e }));
    const idx = this.activeEnemyIndex;
    const target = enemies[idx];

    if (!target || !target.alive) return;

    const rankAtkMult = getRankAtkMultiplier(store.rank);
    const weaponStats = getWeaponUpgradeStats(store.weaponUpgradeTier);
    const weaponAtkMult = 1 + (weaponStats.atkMultiplierBonus ?? 0);
    const roastBreakMult = 1 + Math.max(0, store.breakBonusPct) / 100;
    const hasGardeMastery = store.rank >= 5 && store.classId === 'garde-menhir';
    const hasOmbrierMastery = store.rank >= 5 && store.classId === 'ombrier-yeun';
    const hasEcaille = store.relics.includes('ecaille_pen_hir');

    const graniteBoost = this.counterBonusActive ? 1.35 : 1.0;
    this.counterBonusActive = false;
    const masteryMult = hasGardeMastery ? 1.3 : 1.0;

    let dmg =
      (cls.stats.heavyDamage + weaponStats.atkBonus) *
      1.85 *
      graniteBoost *
      rankAtkMult *
      weaponAtkMult *
      masteryMult;
    let extraBreakFromMark = 0;
    if (target.markedByVeil) {
      dmg *= hasOmbrierMastery ? 1.75 : 1.5;
      if (hasOmbrierMastery) {
        extraBreakFromMark = 18;
      }
      target.markedByVeil = false;
    }
    if (target.broken) {
      dmg *= 1.3;
    }
    if (target.armorActive) {
      if (target.armorKind === 'carapace_quartz') {
        dmg *= hasEcaille ? 0.72 : 0.55;
      } else if (target.armorKind === 'voile_airain') {
        dmg *= store.relics.length >= 4 ? 0.8 : 0.6;
      }
    }

    const finalDmg = Math.max(1, Math.round(dmg));
    const pTarget = enemyPopupTarget(idx);
    const newPopups: BattleFloatingPopup[] = [];

    let hpDmg = finalDmg;
    if (target.shieldHp > 0) {
      const absorbed = Math.min(target.shieldHp, hpDmg);
      target.shieldHp -= absorbed;
      hpDmg -= absorbed;
      if (target.shieldHp <= 0) {
        newPopups.push(this.createPopup('ÉGIDE BRISÉE !', 'break', pTarget));
      }
    }
    target.hp = Math.max(0, target.hp - hpDmg);
    target.hitFlash = 0.55;

    newPopups.push(
      this.createPopup(`-${finalDmg} CONTRE !`, 'crit', pTarget)
    );

    // Relic `medaillon_sainte_marine`: Perfect Parry Counter restores +15% max HP!
    if (store.relics.includes('medaillon_sainte_marine')) {
      const healAmt = Math.round(store.maxHp * 0.15);
      store.healPlayer(healAmt);
      newPopups.push(
        this.createPopup(`+${healAmt} PV · MÉDAILLON`, 'heal', 'hero')
      );
    }

    let brokeTarget = false;
    if (target.hp <= 0) {
      target.alive = false;
      target.broken = false;
      target.armorActive = false;
      target.shieldHp = 0;
      clearGuardLinksFor(enemies, target.id);
      runtimeState.battle.enemyAnims[idx] = 'dead';
      runtimeState.battle.enemyAnimTimers[idx] = 1.25;
      const remaining = enemies.filter((e) => e.alive).length;
      eventBus.emit('WRAITH_BANISHED', { wraithId: target.id, remaining });
    } else if (!target.broken) {
      let counterBreak =
        (50 + extraBreakFromMark + weaponStats.breakBonus) *
        rankAtkMult *
        roastBreakMult *
        masteryMult;
      if (hasEcaille) {
        counterBreak *= target.armorActive ? 1.25 : 1.18;
      }
      target.breakGauge = Math.min(
        target.maxBreak,
        target.breakGauge + Math.max(1, Math.round(counterBreak))
      );
      if (target.breakGauge >= target.maxBreak) {
        target.broken = true;
        brokeTarget = true;
        if (target.armorActive) {
          target.armorActive = false;
          newPopups.push(this.createPopup('ARMURE BRISÉE !', 'break', pTarget));
        }
        if (target.shieldHp > 0) {
          target.shieldHp = 0;
          newPopups.push(this.createPopup('ÉGIDE BRISÉE !', 'break', pTarget));
        }
        if (target.guardingAllyId) {
          clearGuardLinksFor(enemies, target.id);
          newPopups.push(this.createPopup('GARDE ROMPUE !', 'break', pTarget));
        }
        newPopups.push(this.createPopup('BRISURE ! +1 PA', 'break', pTarget));
        runtimeState.battle.enemyAnims[idx] = 'stagger';
        runtimeState.battle.enemyAnimTimers[idx] = 0.85;
        this.setEnemyPose(idx, 'stagger');
      } else {
        runtimeState.battle.enemyAnims[idx] = 'hurt';
        runtimeState.battle.enemyAnimTimers[idx] = 0.35;
        this.setEnemyPose(idx, 'hurt');
      }
    }

    this.triggerSlashVfx(idx, '#f5c55a', 0.32);
    this.triggerImpactFrame(0.09, 0.16, true);
    soundEngine.playSwing(true);
    soundEngine.playHit();
    sfx.playSlowMoImpact?.(true);
    soundEngine.playHitStopPunch(true);
    this.triggerImpactPunch(1.0, 0.085, false);
    let nextApCounter = battle.ap;
    if (brokeTarget) {
      nextApCounter = Math.min(battle.maxAp, nextApCounter + 1);
      soundEngine.playRuneChime(5, true);
      this.applyMenhirBreakShockwave(enemies, newPopups);
    }

    const phaseTwoTriggered = this.checkAndTriggerBossPhaseTwo(enemies, newPopups);

    runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.54);
    const wTarget = runtimeState.wraiths[idx];
    runtimeState.spellVfx = {
      active: true,
      timer: 1.0,
      x: wTarget ? wTarget.x : runtimeState.battle.stageCenterX,
      y: (wTarget ? wTarget.y : runtimeState.battle.stageY) + 1.0,
      z: wTarget ? wTarget.z : runtimeState.battle.stageCenterZ,
      color: '#e5b84b',
    };

    this.syncRuntimeWraiths(enemies);
    const livingRemaining = enemies.filter((e) => e.alive).length;
    useGameStore.setState({ activeWraithCount: livingRemaining });

    store.setBattleState({
      ap: nextApCounter,
      enemies,
      selectedTargetIndex: this.getLivingTargetIndex(
        enemies,
        battle.selectedTargetIndex
      ),
      callout: phaseTwoTriggered
        ? this.nextCallout("PHASE II — LE GLAS D'YS !", 'crimson')
        : this.nextCallout(
            brokeTarget
              ? `CONTRE DÉVASTATEUR — BRISÉ ! (-${finalDmg} PV)`
              : `CONTRE-ATTAQUE ! (-${finalDmg} PV)`,
            'gold'
          ),
      floatingPopups: [...battle.floatingPopups, ...newPopups].slice(-6),
    });
  }

  private enterVictory(): void {
    const store = useGameStore.getState();
    const { battle } = store;
    const isBoss = battle.isBossEncounter;
    const encounterKind = battle.encounterKind;
    const waysideSite =
      battle.waysideSiteId
        ? getEncounterSiteById(battle.waysideSiteId)
        : undefined;

    const isPenHirSubEncounter =
      encounterKind === 'pen_hir' &&
      Boolean(battle.waysideSiteId && battle.waysideSiteId !== 'pen_hir_seal');
    const isPenHirSeal =
      battle.waysideSiteId === 'pen_hir_seal' ||
      (encounterKind === 'pen_hir' && !battle.waysideSiteId);

    const firstClear =
      (encounterKind === 'wayside' || isPenHirSubEncounter) && battle.waysideSiteId
        ? !store.purifiedWaysides.includes(battle.waysideSiteId)
        : encounterKind === 'boss'
          ? !store.bossDefeated
          : encounterKind === 'sea_guardian'
            ? !store.seaGuardianCleared
            : encounterKind === 'barrow'
              ? !store.barrowCleared
              : isPenHirSeal
                ? !store.penHirCleared
                : encounterKind === 'yeun_elez'
                  ? !store.yeunElezCleared
                  : encounterKind === 'roch_ruz'
                    ? !store.rochRuzCleared
                    : !store.breachCleared;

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

    if (
      isPenHirSeal &&
      !store.xpClaimedBounties.includes('bounty_pen_hir')
    ) {
      xpGained += XP_REWARDS.bountyCompleted;
    } else if (
      encounterKind === 'yeun_elez' &&
      !store.xpClaimedBounties.includes('bounty_yeun_elez')
    ) {
      xpGained += XP_REWARDS.bountyCompleted;
    } else if (
      encounterKind === 'roch_ruz' &&
      !store.xpClaimedBounties.includes('bounty_roch_ruz')
    ) {
      xpGained += XP_REWARDS.bountyCompleted;
    }

    const projectedRank = computeRankFromXp(store.xp + xpGained);
    const rankedUpFrom = projectedRank > store.rank ? store.rank : null;
    const rankedUpTo = projectedRank > store.rank ? projectedRank : null;

    this.resetCinematic();
    runtimeState.battle.heroAnim = 'idle';
    runtimeState.battle.heroPose = 'idle';
    soundEngine.playRuneChime(5, true);

    store.setBattleState({
      phase: 'VICTORY',
      attackQte: null,
      enemyTelegraph: null,
      lastVictoryRewards: {
        xpGained,
        rankedUpFrom,
        rankedUpTo,
        droppedConsumables,
        firstClear,
        essenceYsGained,
      },
      callout: this.nextCallout(
        isBoss
          ? "VICTOIRE — LE SONNEUR ENGLOUTI EST BANNI !"
          : isPenHirSeal
            ? 'VICTOIRE — SCEAU DE PEN-HIR BRISÉ !'
            : encounterKind === 'sea_guardian'
              ? "VICTOIRE — LA VIGIE DES ABYSSES S'EFFONDRE !"
              : waysideSite
                ? `VICTOIRE — ${waysideSite.name.toUpperCase()} !`
                : 'VICTOIRE — SPECTRES BANNIS !',
        'gold'
      ),
      cameraCue: 'wide_dramatic',
      slowMoFactor: 1,
      cinematicTitle: null,
      letterboxActive: false,
    });
  }

  private enterDefeat(): void {
    const store = useGameStore.getState();
    this.resetCinematic();
    runtimeState.battle.heroAnim = 'hurt';
    runtimeState.battle.heroPose = 'hurt';

    store.setBattleState({
      phase: 'DEFEAT',
      attackQte: null,
      enemyTelegraph: null,
      callout: this.nextCallout('LE VOILE VOUS SUBMERGE...', 'crimson'),
      cameraCue: 'wide_dramatic',
      slowMoFactor: 1,
      cinematicTitle: null,
      letterboxActive: false,
    });
  }

  public tickBattle(rawDt: number): void {
    const store = useGameStore.getState();
    const { battle } = store;

    if (store.mode !== 'BATTLE_25D' || !battle.active) {
      if (this.wasBattleActive) {
        this.wasBattleActive = false;
        this.resetCinematic();
      }
      return;
    }

    if (!this.wasBattleActive) {
      this.wasBattleActive = true;
      this.resetInternalState();
    }

    const dt = Math.min(rawDt, 0.05);

    if (this.popupTimers.size > 0) {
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
      if (anyExpired && battle.floatingPopups.length > 0) {
        store.setBattleState({
          floatingPopups: battle.floatingPopups.filter((p) =>
            this.popupTimers.has(p.id)
          ),
        });
      }
    }

    if (runtimeState.spellVfx.active) {
      runtimeState.spellVfx.timer = Math.max(0, runtimeState.spellVfx.timer - dt);
      if (runtimeState.spellVfx.timer <= 0) {
        runtimeState.spellVfx.active = false;
      }
    }
    if (runtimeState.player.hitFlash > 0) {
      runtimeState.player.hitFlash = Math.max(0, runtimeState.player.hitFlash - dt);
    }
    if (runtimeState.hitStopTimer > 0) {
      runtimeState.hitStopTimer = Math.max(0, runtimeState.hitStopTimer - dt);
    }
    if (runtimeState.cameraPunchIntensity > 0) {
      runtimeState.cameraPunchIntensity = Math.max(
        0,
        runtimeState.cameraPunchIntensity - dt * 5.2
      );
    }
    if (runtimeState.parryFlashTimer > 0) {
      runtimeState.parryFlashTimer = Math.max(0, runtimeState.parryFlashTimer - dt);
    }
    if (runtimeState.battle.impactFrameTimer > 0) {
      runtimeState.battle.impactFrameTimer = Math.max(
        0,
        runtimeState.battle.impactFrameTimer - dt
      );
    }
    if (runtimeState.battle.zoomPulse > 0) {
      runtimeState.battle.zoomPulse = Math.max(
        0,
        runtimeState.battle.zoomPulse - dt * 1.65
      );
    }
    if (runtimeState.battle.slashVfx.active) {
      runtimeState.battle.slashVfx.timer = Math.max(
        0,
        runtimeState.battle.slashVfx.timer - dt
      );
      if (runtimeState.battle.slashVfx.timer <= 0) {
        runtimeState.battle.slashVfx.active = false;
      }
    }
    if (runtimeState.battle.heroAnimTimer > 0) {
      runtimeState.battle.heroAnimTimer = Math.max(
        0,
        runtimeState.battle.heroAnimTimer - dt
      );
      if (
        runtimeState.battle.heroAnimTimer <= 0 &&
        battle.phase === 'PLAYER_MENU'
      ) {
        runtimeState.battle.heroAnim = 'idle';
        runtimeState.battle.heroPose = 'idle';
      }
    }
    for (let i = 0; i < runtimeState.battle.enemyAnimTimers.length; i++) {
      if (runtimeState.battle.enemyAnimTimers[i] > 0) {
        runtimeState.battle.enemyAnimTimers[i] = Math.max(
          0,
          runtimeState.battle.enemyAnimTimers[i] - dt
        );
      }
      const w = runtimeState.wraiths[i];
      if (w && w.hitFlash > 0) {
        w.hitFlash = Math.max(0, w.hitFlash - dt);
      }
    }

    const preBattle = useGameStore.getState().battle;
    if (preBattle.enemies.some((e) => e.hitFlash > 0)) {
      store.setBattleState({
        enemies: preBattle.enemies.map((e) =>
          e.hitFlash > 0 ? { ...e, hitFlash: Math.max(0, e.hitFlash - dt) } : e
        ),
      });
    }

    const activeBattle = useGameStore.getState().battle;

    switch (activeBattle.phase) {
      case 'INTRO': {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          store.setBattleState({
            phase: 'PLAYER_MENU',
            selectedTargetIndex: this.getLivingTargetIndex(
              activeBattle.enemies,
              activeBattle.selectedTargetIndex
            ),
            callout: this.nextCallout(
              store.activeRoastBuff === 'verbe_tranchant'
                ? 'TOUR 1 — VERBE TRANCHANT (+1 PA)'
                : store.activeRoastBuff === 'risee_du_port'
                  ? 'TOUR 1 — RISÉE DU PORT (-1 PA)'
                  : 'TOUR 1 — À VOUS',
              store.activeRoastBuff === 'verbe_tranchant'
                ? 'gold'
                : store.activeRoastBuff === 'risee_du_port'
                  ? 'crimson'
                  : 'cyan'
            ),
            cameraCue: 'hero_shoulder',
            cinematicTitle: null,
          });
        }
        break;
      }

      case 'PLAYER_MENU':
      case 'VICTORY':
      case 'DEFEAT': {
        break;
      }

      case 'PLAYER_QTE': {
        const qte = activeBattle.attackQte;
        if (!qte || !qte.active) {
          this.beginPlayerCinematic();
          break;
        }

        if (qte.resolved) {
          this.qtePauseTimer -= dt;
          if (this.qtePauseTimer <= 0) {
            if (qte.beatIndex + 1 < qte.totalBeats) {
              store.setBattleState({
                attackQte: {
                  ...qte,
                  beatIndex: qte.beatIndex + 1,
                  progress: 0,
                  targetPos: qte.beatIndex % 2 === 0 ? 0.75 : 0.7,
                  resolved: false,
                },
              });
            } else {
              this.beginPlayerCinematic();
            }
          }
          break;
        }

        const nextProgress = Math.min(
          1,
          qte.progress + dt / Math.max(0.4, this.currentQteBeatDuration)
        );
        if (nextProgress >= 1) {
          musicEngine.playQteTimingHit(false);
          eventBus.emit('BATTLE_QTE_HIT', { perfect: false });
          this.qtePauseTimer = QTE_RESOLVE_PAUSE;
          store.setBattleState({
            attackQte: {
              ...qte,
              progress: 1,
              resolved: true,
            },
            callout: this.nextCallout('TEMPS ÉCOULÉ', 'neutral'),
          });
        } else {
          store.setBattleState({
            attackQte: {
              ...qte,
              progress: nextProgress,
            },
          });
        }
        break;
      }

      case 'PLAYER_ANIM': {
        const finished = this.tickPlayerCinematic(dt);
        if (finished) {
          this.resetCinematic();
          this.pendingResolution = null;
          runtimeState.battle.heroAnim = 'idle';
          runtimeState.battle.heroPose = 'idle';
          store.setBattleState({
            cinematicTitle: null,
            letterboxActive: false,
            slowMoFactor: 1,
          });
          const latest = useGameStore.getState().battle;
          if (latest.enemies.every((e) => !e.alive)) {
            this.enterVictory();
          } else {
            this.startNextEnemyOrPlayerTurn(0);
          }
        }
        break;
      }

      case 'ENEMY_INTRO': {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          if (this.skipBrokenEnemy) {
            const idx = this.activeEnemyIndex;
            const recovered = activeBattle.enemies.map((e, i) =>
              i === idx ? { ...e, broken: false, breakGauge: 0 } : e
            );
            runtimeState.battle.enemyAnims[idx] = 'idle';
            this.setEnemyPose(idx, 'idle');
            store.setBattleState({ enemies: recovered });
            this.startNextEnemyOrPlayerTurn(idx + 1);
          } else if (this.synergyActionPending) {
            const pendingKind = this.synergyActionPending;
            this.synergyActionPending = null;
            this.executeEnemySynergyTurn(this.activeEnemyIndex, pendingKind);
          } else {
            this.startTelegraphBeat(this.activeEnemyIndex, 0, 0);
          }
        }
        break;
      }

      case 'ENEMY_TELEGRAPH': {
        const tel = activeBattle.enemyTelegraph;
        if (!tel || !tel.active) {
          this.startNextEnemyOrPlayerTurn(this.activeEnemyIndex + 1);
          break;
        }

        const cin = runtimeState.battle.cinematic;
        const enemySlotSign = getBattleEnemySlotOffset(
          tel.enemyIndex,
          Math.max(1, activeBattle.enemies.length)
        ).lateral;

        const qualifiesForCounter =
          !this.currentEnemyHitLanded &&
          this.currentEnemyParryableBeats > 0 &&
          tel.parriesLanded >= this.currentEnemyParryableBeats;

        if (this.telegraphPauseTimer > 0) {
          this.telegraphPauseTimer -= dt;
          const willCounterNext =
            tel.beatIndex + 1 >= tel.totalBeats && qualifiesForCounter;
          if (!willCounterNext) {
            const retreatAlpha = clamp01(1 - this.telegraphPauseTimer / TELEGRAPH_BEAT_PAUSE);
            cin.subPhase = 'return';
            cin.phaseProgress = retreatAlpha;
            cin.enemyLungeFwd = lerp(cin.enemyLungeFwd, 0, Math.min(1, dt * 12));
            cin.enemyLungeSide = lerp(cin.enemyLungeSide, 0, Math.min(1, dt * 12));
          }

          if (this.telegraphPauseTimer <= 0) {
            if (store.hp <= 0) {
              this.enterDefeat();
              break;
            }
            if (tel.beatIndex + 1 < tel.totalBeats) {
              this.startTelegraphBeat(
                tel.enemyIndex,
                tel.beatIndex + 1,
                tel.parriesLanded
              );
            } else if (qualifiesForCounter) {
              this.enterCounterAttack(tel.enemyIndex);
            } else {
              cin.enemyLungeFwd = 0;
              cin.enemyLungeSide = 0;
              runtimeState.battle.enemyAnims[tel.enemyIndex] = 'idle';
              this.setEnemyPose(tel.enemyIndex, 'idle');
              this.startNextEnemyOrPlayerTurn(tel.enemyIndex + 1);
            }
          }
          break;
        }

        // Feint stutter hitch: hold cursor at progress = 0.45 for 0.34s with amber warning cue!
        if (this.feintStutterTimer > 0) {
          this.feintStutterTimer = Math.max(0, this.feintStutterTimer - dt);
          cin.timeScale = 0.14;
          runtimeState.battle.slowMoFactor = 0.14;
          cin.enemyLungeFwd =
            0.35 + Math.sin(this.feintStutterTimer * 44) * 0.08;
          if (this.feintStutterTimer <= 0) {
            store.setBattleState({
              enemyTelegraph: {
                ...tel,
                progress: 0.45,
                feintStutterActive: false,
              },
            });
          }
          break;
        }

        if (tel.feintBeat && !this.feintStutterDone && tel.progress >= 0.45) {
          this.feintStutterDone = true;
          this.feintStutterTimer = FEINT_STUTTER_DURATION;
          cin.timeScale = 0.14;
          runtimeState.battle.slowMoFactor = 0.14;
          sfx.playFeintStutterCue?.();
          store.setBattleState({
            enemyTelegraph: {
              ...tel,
              progress: 0.45,
              feintStutterActive: true,
            },
            callout: this.nextCallout('FEINTE — RETARD !', 'gold'),
          });
          break;
        }

        // Per-tier tactile micro-slowmo across defense sweet-spot; snap 1.22x after feint stutter!
        const inMicroSlowMo =
          !tel.beatResolved &&
          tel.progress >= tel.dodgeWindowStart - 0.05 &&
          tel.progress <= tel.parryWindowEnd;
        const postFeintSnap = tel.feintBeat && this.feintStutterDone ? 1.22 : 1.0;
        const beatRateScale = inMicroSlowMo
          ? this.currentBeatSlowMo * postFeintSnap
          : postFeintSnap;
        cin.timeScale = inMicroSlowMo ? this.currentBeatSlowMo : 1.0;
        runtimeState.battle.slowMoFactor = cin.timeScale;

        const nextProgress = Math.min(
          1,
          tel.progress + (dt * beatRateScale) / Math.max(0.5, this.currentBeatDuration)
        );
        cin.kind = 'enemy_lunge';
        cin.targetIndex = tel.enemyIndex;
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
          if (tel.beatOutcome === 'parry') {
            cin.enemyLungeFwd = lerp(4.45, 3.1, easeOutCubic(cin.phaseProgress));
          } else {
            cin.enemyLungeFwd = lerp(4.45, 2.2, easeOutCubic(cin.phaseProgress));
          }
          cin.enemyLungeSide = lerp(
            -enemySlotSign * 0.65,
            -enemySlotSign * 0.25,
            cin.phaseProgress
          );
        }

        // Distinct Audio Pre-Cue: Crimson abyssal brass shriek vs Gold crystalline bell ping!
        if (
          !this.telegraphPingPlayed &&
          nextProgress >= Math.max(0.26, tel.dodgeWindowStart - 0.16)
        ) {
          this.telegraphPingPlayed = true;
          if (tel.attackKind === 'crimson_unblockable') {
            if (sfx.playCrimsonTelegraph) {
              sfx.playCrimsonTelegraph();
            } else {
              musicEngine.playTelegraphPing(tel.beatIndex);
            }
          } else {
            musicEngine.playTelegraphPing(tel.beatIndex);
          }
        }

        // Sharp strike flash + audio cue right at sweet-spot entry!
        let nextStrikeFlash = tel.strikeFlashActive;
        if (!this.strikeFlashFired && nextProgress >= tel.dodgeWindowStart) {
          this.strikeFlashFired = true;
          nextStrikeFlash = true;
          sfx.playStrikeImpactCue?.(tel.attackKind === 'crimson_unblockable');
        } else if (
          nextStrikeFlash &&
          (tel.beatResolved || nextProgress >= tel.dodgeWindowEnd + 0.03)
        ) {
          nextStrikeFlash = false;
        }

        if (
          nextProgress >= 0.72 &&
          runtimeState.battle.enemyAnims[tel.enemyIndex] === 'windup'
        ) {
          this.setEnemyPose(tel.enemyIndex, 'strike');
          runtimeState.battle.enemyAnims[tel.enemyIndex] = 'strike';
          runtimeState.battle.enemyAnimTimers[tel.enemyIndex] = 0.45;
        }

        if (nextProgress >= 0.86 && !this.telegraphImpactApplied) {
          this.telegraphImpactApplied = true;
          const resolvedOutcome = tel.beatResolved ? tel.beatOutcome : 'hit';

          if (resolvedOutcome === 'hit') {
            this.currentEnemyHitLanded = true;
            const enemy = activeBattle.enemies[tel.enemyIndex];
            const diffCfg = getDifficultyConfig(store.difficulty);
            const bolsterMult = enemy && enemy.bolsteredTurns > 0 ? 1.2 : 1.0;
            const rawDmg = Math.max(
              1,
              Math.round(
                (enemy ? enemy.damagePerBeat : 15) *
                  bolsterMult *
                  diffCfg.enemyDamageMultiplier
              )
            );
            // Crimson unblockable strikes pierce normal guard (only 20% mitigation vs 50%).
            // Active `brulure_sel` weakens guard (+15% damage taken unless mitigated by relics).
            let guardFactor =
              tel.attackKind === 'crimson_unblockable' ? 0.8 : 0.5;
            if (activeBattle.playerAfflictions.includes('brulure_sel')) {
              const brinePenalty =
                store.relics.includes('tourbe_yeun') ||
                store.relics.includes('medaillon_sainte_marine')
                  ? 0.06
                  : 0.15;
              guardFactor = Math.min(0.95, guardFactor + brinePenalty);
            }
            const guardedDmg = activeBattle.guardActive
              ? Math.max(1, Math.round(rawDmg * guardFactor))
              : rawDmg;

            let remainingDmg = guardedDmg;
            let nextShield = activeBattle.shieldHp;
            if (nextShield > 0) {
              const absorbed = Math.min(nextShield, remainingDmg);
              nextShield -= absorbed;
              remainingDmg -= absorbed;
            }

            const newHeroPopups: BattleFloatingPopup[] = [];
            if (remainingDmg > 0) {
              store.damagePlayer(remainingDmg);
              runtimeState.battle.heroAnim = 'hurt';
              runtimeState.battle.heroPose = 'hurt';
              runtimeState.battle.heroAnimTimer = 0.36;
              runtimeState.battle.zoomPulse = Math.max(runtimeState.battle.zoomPulse, 0.08);
              newHeroPopups.push(
                this.createPopup(`-${remainingDmg}`, 'damage', 'hero')
              );
            } else {
              soundEngine.playRuneChime(1, false);
              runtimeState.battle.heroAnim = 'parry';
              runtimeState.battle.heroAnimTimer = 0.4;
              newHeroPopups.push(this.createPopup('BLOQUÉ !', 'break', 'hero'));
            }

            // `hurleur_voile` applies regional affliction (or -1 Élan drain if already afflicted) + Marks player for Lame-Brume follow-up!
            let nextAp = activeBattle.ap;
            let nextAfflictions = activeBattle.playerAfflictions;
            let nextMarkedTurns = activeBattle.playerMarkedTurns;
            if (enemy?.archetypeId === 'hurleur_voile') {
              const desiredAff: AfflictionId =
                isPenHirEncounter(
                  activeBattle.encounterKind,
                  activeBattle.waysideSiteId
                ) ||
                activeBattle.encounterKind === 'sea_guardian' ||
                enemy.slotIndex === 0
                  ? 'brulure_sel'
                  : 'froid_marais';
              if (!nextAfflictions.includes(desiredAff)) {
                nextAfflictions = [...nextAfflictions, desiredAff];
                newHeroPopups.push(
                  this.createPopup(
                    desiredAff === 'brulure_sel' ? 'BRÛLURE DE SEL' : 'FROID DU MARAIS',
                    'crit',
                    'hero'
                  )
                );
              } else if (nextAp > 0) {
                nextAp = Math.max(0, nextAp - 1);
                newHeroPopups.push(this.createPopup('-1 ÉLAN', 'damage', 'hero'));
              }
              if (nextMarkedTurns < 2) {
                nextMarkedTurns = 2;
                newHeroPopups.push(this.createPopup('MARQUÉ !', 'crit', 'hero'));
              }
            }

            const hitCallout =
              remainingDmg <= 0
                ? 'BLOQUÉ PAR ÉGIDE !'
                : tel.attackKind === 'crimson_unblockable'
                  ? `VOILE ÉCARLATE (-${remainingDmg} PV)`
                  : activeBattle.guardActive
                    ? `GARDE (-${remainingDmg} PV)`
                    : `TOUCHÉ ! (-${remainingDmg} PV)`;

            store.setBattleState({
              ap: nextAp,
              shieldHp: nextShield,
              playerAfflictions: nextAfflictions,
              playerMarkedTurns: nextMarkedTurns,
              enemyTelegraph: {
                ...tel,
                progress: nextProgress,
                beatResolved: true,
                beatOutcome: 'hit',
                strikeFlashActive: false,
              },
              callout: this.nextCallout(
                hitCallout,
                remainingDmg <= 0 ? 'cyan' : 'crimson'
              ),
              floatingPopups: [
                ...activeBattle.floatingPopups,
                ...newHeroPopups,
              ].slice(-6),
            });

            if (useGameStore.getState().hp <= 0) {
              this.telegraphPauseTimer = 0.35;
            }
            break;
          }
        }

        if (nextProgress >= 1) {
          this.telegraphPauseTimer = TELEGRAPH_BEAT_PAUSE;
          cin.timeScale = 1.0;
          runtimeState.battle.slowMoFactor = 1.0;
          store.setBattleState({
            enemyTelegraph: {
              ...tel,
              progress: 1,
              strikeFlashActive: false,
            },
          });
        } else {
          store.setBattleState({
            enemyTelegraph: {
              ...tel,
              progress: nextProgress,
              strikeFlashActive: nextStrikeFlash,
            },
          });
        }
        break;
      }

      case 'COUNTER_ANIM': {
        const cin = runtimeState.battle.cinematic;

        if (cin.hitStopTimer > 0) {
          cin.hitStopTimer = Math.max(0, cin.hitStopTimer - dt);
          cin.timeScale = 0.04;
          runtimeState.battle.slowMoFactor = 0.04;
          break;
        }

        this.cinematicElapsed += dt;
        const prog = clamp01(this.cinematicElapsed / COUNTER_ANIM_DURATION);
        cin.progress = prog;

        const targetSide = getBattleEnemySlotOffset(
          this.activeEnemyIndex,
          Math.max(1, activeBattle.enemies.length)
        ).lateral;
        const wEnd = 0.24;
        const aEnd = 0.46;
        const sEnd = 0.78;
        const fEnd = 0.9;
        let counterTrailActive = false;
        let counterTrailIntensity = 0;

        if (prog < wEnd) {
          cin.subPhase = 'windup';
          cin.phaseProgress = clamp01(prog / wEnd);
          cin.timeScale = 0.15;
          cin.heroOffsetFwd = -0.25 * easeOutCubic(cin.phaseProgress);
          cin.heroOffsetSide = 0;
          cin.heroJumpY = 0;
          cin.enemyLungeFwd = lerp(3.4, 2.2, easeOutCubic(cin.phaseProgress));
          cin.enemyLungeSide = lerp(cin.enemyLungeSide, 0, cin.phaseProgress * 0.4);
          counterTrailActive = cin.phaseProgress > 0.45;
          counterTrailIntensity = counterTrailActive ? (cin.phaseProgress - 0.45) / 0.55 * 0.7 : 0;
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
          counterTrailActive = true;
          counterTrailIntensity = 1.0;
        } else if (prog < sEnd) {
          cin.subPhase = 'impact_slowmo';
          cin.phaseProgress = clamp01((prog - aEnd) / (sEnd - aEnd));
          if (!cin.impactTriggered) {
            cin.impactTriggered = true;
            cin.hitStopTimer = 0.12;
            this.applyCounterImpact();
          }
          cin.timeScale = 0.18;
          cin.heroOffsetFwd = 4.75 + 0.4 * easeOutCubic(cin.phaseProgress);
          cin.heroOffsetSide = targetSide * 0.85;
          cin.heroJumpY = 0;
          cin.enemyLungeFwd = 0;
          cin.enemyLungeSide = 0;
          counterTrailActive = true;
          counterTrailIntensity = lerp(1.0, 0.4, cin.phaseProgress);
        } else if (prog < fEnd) {
          cin.subPhase = 'follow_through';
          cin.phaseProgress = clamp01((prog - sEnd) / (fEnd - sEnd));
          cin.timeScale = lerp(0.32, 1.0, cin.phaseProgress);
          counterTrailActive = cin.phaseProgress < 0.6;
          counterTrailIntensity = counterTrailActive ? (1 - cin.phaseProgress / 0.6) * 0.4 : 0;
        } else {
          cin.subPhase = 'return';
          cin.phaseProgress = clamp01((prog - fEnd) / (1 - fEnd));
          cin.timeScale = 1.0;
          const e = easeInOutQuad(cin.phaseProgress);
          cin.heroOffsetFwd = lerp(5.15, 0, e);
          cin.heroOffsetSide = lerp(targetSide * 0.85, 0, e);
          cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 0.55;
        }

        void counterTrailActive;
        void counterTrailIntensity;

        runtimeState.battle.slowMoFactor = cin.timeScale;
        if (Math.abs(cin.timeScale - activeBattle.slowMoFactor) > 0.04) {
          store.setBattleState({ slowMoFactor: cin.timeScale });
        }

        if (prog >= 1) {
          this.resetCinematic();
          runtimeState.battle.heroAnim = 'idle';
          runtimeState.battle.heroPose = 'idle';
          store.setBattleState({
            slowMoFactor: 1,
            cinematicTitle: null,
            letterboxActive: false,
          });
          if (useGameStore.getState().battle.enemies.every((e) => !e.alive)) {
            this.enterVictory();
          } else {
            this.startNextEnemyOrPlayerTurn(this.activeEnemyIndex + 1);
          }
        }
        break;
      }
    }
  }

  public retreatFromBattle(): void {
    retreatFromBattle();
  }
}

export function retreatFromBattle(): void {
  useGameStore.getState().retreatFromBattle();
}

export function startEncounterBattle(
  arg: boolean | BattleEncounterKind,
  waysideSiteId?: EncounterSiteId
): void {
  const resolvedSiteId =
    waysideSiteId ?? (arg === 'pen_hir' ? 'pen_hir_seal' : undefined);
  useGameStore.getState().startBattle(arg, resolvedSiteId);
}

export const battleController = new BattleController();

export type { BattleCinematicKind, BattleCinematicSubPhase };
