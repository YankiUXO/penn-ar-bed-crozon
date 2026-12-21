import { BattleSkillDef, CHARACTER_CLASSES } from '../../config/classes';
import { eventBus } from '../../state/eventBus';
import {
  BattleCinematicKind,
  BattleCinematicSubPhase,
  BattleEnemyState,
  BattleFloatingPopup,
  BattleState,
  createIdleBattleCinematic,
  runtimeState,
  useGameStore,
} from '../../state/gameStore';
import { musicEngine } from '../audio/musicEngine';
import { soundEngine } from '../audio/soundEngine';

type ExtendedSoundEngine = typeof soundEngine & {
  playSlowMoImpact?: (heavy?: boolean) => void;
  playSpellCharge?: (classId: string) => void;
};

const sfx = soundEngine as ExtendedSoundEngine;

interface EnemyIntentDef {
  name: string;
  beats: number;
  damage: number;
}

const ENEMY_INTENT_POOLS: EnemyIntentDef[][] = [
  [
    { name: 'Griffe du Voile', beats: 1, damage: 18 },
    { name: "Souffle de l'Annwn", beats: 2, damage: 13 },
    { name: "Faux d'Ys", beats: 2, damage: 15 },
  ],
  [
    { name: "Faux d'Ys", beats: 2, damage: 14 },
    { name: 'Griffe du Voile', beats: 1, damage: 17 },
    { name: "Souffle de l'Annwn", beats: 2, damage: 13 },
  ],
];

const INTRO_DURATION = 1.25;
const QTE_BEAT_DURATION = 0.96;
const QTE_RESOLVE_PAUSE = 0.16;
const BASIC_ATTACK_DURATION = 1.95;
const SKILL_CINEMATIC_DURATION = 3.15;
const LANTERN_HEAL_DURATION = 1.75;
const GUARD_ANIM_DURATION = 0.85;
const ENEMY_INTRO_DURATION = 0.65;
const ENEMY_BROKEN_SKIP_DURATION = 0.95;
const TELEGRAPH_BEAT_DURATION = 1.35;
const TELEGRAPH_BEAT_PAUSE = 0.24;
const COUNTER_ANIM_DURATION = 2.5;
const POPUP_TTL_SEC = 1.65;

interface PendingPlayerResolution {
  kind: 'basic_attack' | 'skill' | 'lantern_heal' | 'guard';
  skill?: BattleSkillDef;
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
  return skillId === 'estoc-ecume';
}

function enemyPopupTarget(index: number): 'enemy0' | 'enemy1' {
  return index === 0 ? 'enemy0' : 'enemy1';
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
  private telegraphPauseTimer = 0;
  private telegraphPingPlayed = false;
  private telegraphImpactApplied = false;
  private telegraphAttemptUsed = false;

  private counterBonusActive = false;
  private skipBrokenEnemy = false;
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

  private resetCinematic(): void {
    Object.assign(runtimeState.battle.cinematic, createIdleBattleCinematic());
    runtimeState.battle.slowMoFactor = 1.0;
    this.cinematicElapsed = 0;
    this.cinematicDuration = 0;
    this.spellMidSfxFired = false;
  }

  private resetInternalState(): void {
    this.phaseTimer = INTRO_DURATION;
    this.pendingResolution = null;
    this.popupTimers.clear();
    this.qtePauseTimer = 0;
    this.telegraphPauseTimer = 0;
    this.telegraphPingPlayed = false;
    this.telegraphImpactApplied = false;
    this.telegraphAttemptUsed = false;
    this.counterBonusActive = false;
    this.skipBrokenEnemy = false;
    this.activeEnemyIndex = 0;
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
      } else if (e.broken) {
        w.state = 'staggered';
        runtimeState.battle.enemyAnims[i] = 'stagger';
      }
    }
  }

  private computeDefenseWindows(guardActive: boolean): {
    dodgeStart: number;
    dodgeEnd: number;
    parryStart: number;
    parryEnd: number;
  } {
    const cls = CHARACTER_CLASSES[useGameStore.getState().classId];
    // Ombrier du Yeun (dodgeDistance 6.0) enjoys a generously wide dodge zone
    const dodgeBonus = Math.max(0, (cls.stats.dodgeDistance - 4.4) * 0.032);
    const dodgeStart = Math.max(0.48, 0.6 - dodgeBonus * 0.6);
    const dodgeEnd = Math.min(0.94, 0.88 + dodgeBonus * 0.4);

    // Garde-Menhir (parryWindowSec 0.42) enjoys a generously wide Perfect Parry zone
    const parryBonus = Math.max(0, (cls.stats.parryWindowSec - 0.25) * 0.44);
    const guardBonus = guardActive ? 0.045 : 0;
    const parryStart = Math.max(
      dodgeStart + 0.03,
      0.7 - (parryBonus + guardBonus) * 0.55
    );
    const parryEnd = Math.min(
      dodgeEnd - 0.01,
      0.84 + (parryBonus + guardBonus) * 0.45
    );

    return { dodgeStart, dodgeEnd, parryStart, parryEnd };
  }

  public chooseBasicAttack(): void {
    const store = useGameStore.getState();
    if (store.mode !== 'BATTLE' || !store.battle.active) return;
    if (store.battle.phase !== 'PLAYER_MENU') return;

    soundEngine.playUiClick();
    const targetIdx = this.getLivingTargetIndex(
      store.battle.enemies,
      store.battle.selectedTargetIndex
    );
    const nextAp = Math.min(store.battle.maxAp, store.battle.ap + 1);
    this.qtePauseTimer = 0;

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
        tolerance: 0.11,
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
    if (store.mode !== 'BATTLE' || !store.battle.active) return;
    if (store.battle.phase !== 'PLAYER_MENU') return;

    const cls = CHARACTER_CLASSES[store.classId];
    const skill = cls.battleSkills.find((s) => s.id === skillId);
    if (!skill) return;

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
    this.qtePauseTimer = 0;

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
        tolerance: 0.11,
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
    if (store.mode !== 'BATTLE' || !store.battle.active) return;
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
    if (store.mode !== 'BATTLE' || !store.battle.active) return;
    if (store.battle.phase !== 'PLAYER_MENU') return;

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
    runtimeState.battle.heroAnimTimer = LANTERN_HEAL_DURATION;
    this.cinematicElapsed = 0;
    this.cinematicDuration = LANTERN_HEAL_DURATION;
    this.phaseTimer = LANTERN_HEAL_DURATION;

    store.setBattleState({
      phase: 'PLAYER_ANIM',
      ap: Math.max(0, store.battle.ap - 1),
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

  public triggerAttackQteInput(): void {
    const store = useGameStore.getState();
    const { battle } = store;
    if (store.mode !== 'BATTLE' || !battle.active) return;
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
    if (store.mode !== 'BATTLE' || !battle.active) return;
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

    if (kind === 'parry') {
      if (
        tel.progress >= tel.parryWindowStart &&
        tel.progress <= tel.parryWindowEnd
      ) {
        const nextParries = tel.parriesLanded + 1;
        const willCounter = nextParries >= tel.totalBeats;
        const nextAp = Math.min(battle.maxAp, battle.ap + 1);

        runtimeState.battle.heroAnim = 'parry';
        runtimeState.battle.heroAnimTimer = 0.48;
        runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.28);
        soundEngine.playPerfectParry();
        eventBus.emit('BATTLE_PARRY', { counterTriggered: willCounter });

        const popup = this.createPopup(
          willCounter ? 'PARADE PARFAITE !' : 'PARADE +1 ÉLAN',
          'parry',
          'hero'
        );

        store.setBattleState({
          ap: nextAp,
          enemyTelegraph: {
            ...tel,
            beatResolved: true,
            beatOutcome: 'parry',
            parriesLanded: nextParries,
          },
          callout: this.nextCallout(
            willCounter
              ? 'PARADE PARFAITE — CONTRE !'
              : 'PARADE PARFAITE ! (+1 ÉLAN)',
            'gold'
          ),
          floatingPopups: [...battle.floatingPopups, popup].slice(-6),
        });
      } else {
        store.setBattleState({
          enemyTelegraph: {
            ...tel,
            beatResolved: true,
            beatOutcome: 'hit',
          },
          callout: this.nextCallout(
            tel.progress < tel.parryWindowStart ? 'PARADE TROP TÔT !' : 'TROP TARD !',
            'crimson'
          ),
        });
      }
      return;
    }

    // Dodge
    if (
      tel.progress >= tel.dodgeWindowStart &&
      tel.progress <= tel.dodgeWindowEnd
    ) {
      runtimeState.battle.heroAnim = 'dodge';
      runtimeState.battle.heroAnimTimer = 0.48;
      eventBus.emit('BATTLE_DODGE', undefined);
      const popup = this.createPopup('ESQUIVE !', 'break', 'hero');

      store.setBattleState({
        enemyTelegraph: {
          ...tel,
          beatResolved: true,
          beatOutcome: 'dodge',
        },
        callout: this.nextCallout('ESQUIVE !', 'cyan'),
        floatingPopups: [...battle.floatingPopups, popup].slice(-6),
      });
    } else {
      store.setBattleState({
        enemyTelegraph: {
          ...tel,
          beatResolved: true,
          beatOutcome: 'hit',
        },
        callout: this.nextCallout(
          tel.progress < tel.dodgeWindowStart ? 'ESQUIVE TROP TÔT !' : 'TROP TARD !',
          'crimson'
        ),
      });
    }
  }

  /**
   * Begins the multi-phase FF7-inspired slow-motion choreography after QTE finishes.
   * Actual damage / heal / break triggers at the exact `impact_slowmo` apex!
   */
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

    // Basic Attack choreography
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

  /**
   * Fires EXACTLY when `PLAYER_ANIM` enters `impact_slowmo` so damage, popups,
   * hit-stop, and slow-motion VFX hit simultaneously with the weapon / spell!
   */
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
    let calloutText = '';
    let calloutTone: 'gold' | 'cyan' | 'crimson' | 'neutral' = 'cyan';
    let anyBroke = false;

    const applyDamageToEnemy = (
      idx: number,
      rawDmg: number,
      breakGain: number,
      isCritHit: boolean
    ): number => {
      const target = enemies[idx];
      if (!target || !target.alive) return 0;

      let dmg = rawDmg;
      if (target.markedByVeil) {
        dmg *= 1.5;
        target.markedByVeil = false;
      }
      if (target.broken) {
        dmg *= 1.35;
      }
      const finalDmg = Math.max(1, Math.round(dmg));
      target.hp = Math.max(0, target.hp - finalDmg);
      target.hitFlash = 0.42;

      const pTarget = enemyPopupTarget(idx);
      newPopups.push(
        this.createPopup(
          isCritHit ? `-${finalDmg} CRITIQUE !` : `-${finalDmg}`,
          isCritHit ? 'crit' : 'damage',
          pTarget
        )
      );

      if (target.hp <= 0) {
        target.alive = false;
        target.broken = false;
        runtimeState.battle.enemyAnims[idx] = 'dead';
        runtimeState.battle.enemyAnimTimers[idx] = 1.25;
        const remaining = enemies.filter((e) => e.alive).length;
        eventBus.emit('WRAITH_BANISHED', { wraithId: target.id, remaining });
      } else if (!target.broken && breakGain > 0) {
        target.breakGauge = Math.min(target.maxBreak, target.breakGauge + breakGain);
        if (target.breakGauge >= target.maxBreak) {
          target.broken = true;
          anyBroke = true;
          runtimeState.battle.enemyAnims[idx] = 'stagger';
          runtimeState.battle.enemyAnimTimers[idx] = 1.1;
          newPopups.push(this.createPopup('BRISURE !', 'break', pTarget));
        } else {
          runtimeState.battle.enemyAnims[idx] = 'stagger';
          runtimeState.battle.enemyAnimTimers[idx] = 0.65;
        }
      }

      return finalDmg;
    };

    if (res.kind === 'basic_attack') {
      const isPerfect = res.perfects > 0;
      const isGood = res.hits > 0;
      const mult = isPerfect ? 1.45 : isGood ? 1.15 : 0.9;
      const baseDmg = cls.stats.lightDamage * 1.15 * mult;
      const breakAmt = isPerfect ? 34 : isGood ? 22 : 14;

      const dealt = applyDamageToEnemy(targetIdx, baseDmg, breakAmt, isPerfect);
      soundEngine.playSwing(isPerfect);
      soundEngine.playHit();
      sfx.playSlowMoImpact?.(isPerfect);
      runtimeState.camera.shake = Math.max(
        runtimeState.camera.shake,
        isPerfect ? 0.42 : 0.24
      );

      calloutText = anyBroke
        ? `POSTURE BRISÉE ! (-${dealt} PV)`
        : isPerfect
          ? `CRITIQUE ! (-${dealt} PV)`
          : `FRAPPE (-${dealt} PV)`;
      calloutTone = anyBroke || isPerfect ? 'gold' : 'cyan';
    } else if (res.kind === 'skill' && res.skill) {
      const skill = res.skill;
      const { perfects, hits, totalBeats } = res;
      const qteMult =
        1 +
        (perfects / Math.max(1, totalBeats)) * 0.42 +
        ((hits - perfects) / Math.max(1, totalBeats)) * 0.15;
      const baseSkillPower =
        Math.max(cls.stats.spellDamage, cls.stats.heavyDamage) *
        skill.damageMultiplier *
        qteMult;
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
        for (let i = 0; i < enemies.length; i++) {
          if (!enemies[i].alive) continue;
          totalDealt += applyDamageToEnemy(
            i,
            baseSkillPower,
            Math.round(skill.breakPower * breakScale),
            perfects > 0
          );
        }
        soundEngine.playSpell(store.classId);
        soundEngine.playHit();
        sfx.playSlowMoImpact?.(true);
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
          : `${skill.name.toUpperCase()} ! (${totalDealt} DÉGÂTS)`;
        calloutTone = anyBroke || perfects > 0 ? 'gold' : 'cyan';
      } else {
        // Single-target signature skill
        const extraCrit =
          skill.effect === 'harpoon_pierce' && perfects > 0 ? 1.2 : 1.0;
        const dealt = applyDamageToEnemy(
          targetIdx,
          baseSkillPower * extraCrit,
          Math.round(skill.breakPower * breakScale),
          perfects > 0
        );

        if (skill.effect === 'shockwave') {
          for (let i = 0; i < enemies.length; i++) {
            if (i !== targetIdx && enemies[i].alive) {
              applyDamageToEnemy(i, baseSkillPower * 0.38, 20, false);
            }
          }
        }

        if (skill.effect === 'veil_mark' && enemies[targetIdx]?.alive) {
          enemies[targetIdx].markedByVeil = true;
          newPopups.push(
            this.createPopup('MARQUÉ +50%', 'break', enemyPopupTarget(targetIdx))
          );
        }

        soundEngine.playSpell(store.classId);
        soundEngine.playHit();
        sfx.playSlowMoImpact?.(true);
        runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.46);

        const wTarget = runtimeState.wraiths[targetIdx];
        runtimeState.spellVfx = {
          active: true,
          timer: 1.0,
          x: wTarget ? wTarget.x : runtimeState.battle.stageCenterX,
          y: (wTarget ? wTarget.y : runtimeState.battle.stageY) + 1.0,
          z: wTarget ? wTarget.z : runtimeState.battle.stageCenterZ,
          color: cls.colors.magic,
        };

        if (skill.effect === 'veil_mark') {
          calloutText = `MARQUE DE L'ANNWN (-${dealt} PV · +50% PROCHAIN COUP)`;
          calloutTone = 'cyan';
        } else {
          calloutText = anyBroke
            ? `POSTURE BRISÉE ! (-${dealt} PV)`
            : `${skill.name.toUpperCase()} ! (-${dealt} PV)`;
          calloutTone = anyBroke || perfects > 0 ? 'gold' : 'cyan';
        }
      }
    }

    if (anyBroke) {
      soundEngine.playRuneChime(5, true);
    }

    this.syncRuntimeWraiths(enemies);
    const livingRemaining = enemies.filter((e) => e.alive).length;
    const nextTarget = this.getLivingTargetIndex(enemies, targetIdx);

    useGameStore.setState({ activeWraithCount: livingRemaining });
    store.setBattleState({
      ap: nextAp,
      shieldHp: nextShieldHp,
      enemies,
      selectedTargetIndex: nextTarget,
      callout: this.nextCallout(calloutText, calloutTone),
      floatingPopups: [...battle.floatingPopups, ...newPopups].slice(-6),
    });
  }

  /**
   * Steps the multi-phase FF7 choreography for PLAYER_ANIM (basic_attack, skill, lantern_heal)
   */
  private tickPlayerCinematic(dt: number): boolean {
    const res = this.pendingResolution;
    if (!res || res.kind === 'guard') {
      this.phaseTimer -= dt;
      return this.phaseTimer <= 0;
    }

    const cin = runtimeState.battle.cinematic;

    // Hit-stop freeze-frame right on impact for crisp FF7 weight!
    if (cin.hitStopTimer > 0) {
      cin.hitStopTimer = Math.max(0, cin.hitStopTimer - dt);
      cin.timeScale = 0.04;
      runtimeState.battle.slowMoFactor = 0.04;
      return false;
    }

    this.cinematicElapsed += dt;
    const prog = clamp01(this.cinematicElapsed / Math.max(0.01, this.cinematicDuration));
    cin.progress = prog;

    const targetSide = res.targetIndex === 0 ? -1.4 : 1.4;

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
          this.triggerPlayerCinematicImpact();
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
    } else if (res.kind === 'skill') {
      const skillId = cin.skillId;
      const isLeap = isMeleeLeapSkill(skillId);
      const isDash = isMeleeDashSkill(skillId);
      const wEnd = 0.26;
      const aEnd = 0.5;
      const sEnd = 0.82;
      const fEnd = 0.91;

      if (prog < wEnd) {
        cin.subPhase = 'windup';
        cin.phaseProgress = clamp01(prog / wEnd);
        cin.timeScale = 0.92;
        cin.heroOffsetFwd = isLeap || isDash ? -0.4 * easeOutCubic(cin.phaseProgress) : 0.25 * easeOutCubic(cin.phaseProgress);
        cin.heroOffsetSide = 0;
        cin.heroJumpY = 0;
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
          // Brise-Menhir monumental aerial leap up to 2.45m against the storm clouds!
          cin.heroOffsetFwd = lerp(-0.4, 4.65, e);
          cin.heroOffsetSide = lerp(0, targetSide * 0.85, e);
          cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 2.45;
        } else if (isDash) {
          // Estoc d'Écume low blazing flash-step
          cin.heroOffsetFwd = lerp(-0.4, 4.75, e);
          cin.heroOffsetSide = lerp(0, targetSide * 0.85, e);
          cin.heroJumpY = Math.sin(cin.phaseProgress * Math.PI) * 0.35;
        } else {
          // Ranged / channeling / AoE / self-buff bold step forward into incarnated casting pose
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
        if (isLeap || isDash) {
          cin.heroOffsetFwd = (isLeap ? 4.65 : 4.75) + 0.3 * easeOutCubic(cin.phaseProgress);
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
        const startSide = isLeap || isDash ? targetSide * 0.85 : 0;
        cin.heroOffsetFwd = lerp(startFwd, 0, e);
        cin.heroOffsetSide = lerp(startSide, 0, e);
        cin.heroJumpY =
          isLeap || isDash ? Math.sin(cin.phaseProgress * Math.PI) * 0.5 : 0;
      }
    } else if (res.kind === 'lantern_heal') {
      const wEnd = 0.3;
      const aEnd = 0.48;
      const sEnd = 0.78;
      const fEnd = 0.9;
      if (prog < wEnd) {
        cin.subPhase = 'windup';
        cin.phaseProgress = clamp01(prog / wEnd);
        cin.timeScale = 1.0;
        cin.heroOffsetFwd = lerp(0, 0.45, easeOutCubic(cin.phaseProgress));
      } else if (prog < aEnd) {
        cin.subPhase = 'approach';
        cin.phaseProgress = clamp01((prog - wEnd) / (aEnd - wEnd));
        cin.timeScale = 0.85;
        cin.heroOffsetFwd = 0.45;
      } else if (prog < sEnd) {
        cin.subPhase = 'impact_slowmo';
        cin.phaseProgress = clamp01((prog - aEnd) / (sEnd - aEnd));
        if (!cin.impactTriggered) {
          cin.impactTriggered = true;
          this.triggerPlayerCinematicImpact();
        }
        cin.timeScale = 0.45;
        cin.heroOffsetFwd = 0.45;
      } else if (prog < fEnd) {
        cin.subPhase = 'follow_through';
        cin.phaseProgress = clamp01((prog - sEnd) / (fEnd - sEnd));
        cin.timeScale = lerp(0.5, 1.0, cin.phaseProgress);
      } else {
        cin.subPhase = 'return';
        cin.phaseProgress = clamp01((prog - fEnd) / (1 - fEnd));
        cin.timeScale = 1.0;
        cin.heroOffsetFwd = lerp(0.45, 0, easeInOutQuad(cin.phaseProgress));
      }
    }

    runtimeState.battle.slowMoFactor = cin.timeScale;
    const storeBattle = useGameStore.getState().battle;
    if (Math.abs(cin.timeScale - storeBattle.slowMoFactor) > 0.05) {
      useGameStore.getState().setBattleState({ slowMoFactor: cin.timeScale });
    }

    return prog >= 1;
  }

  private startNextEnemyOrPlayerTurn(startIndex: number): void {
    const store = useGameStore.getState();
    const { battle } = store;

    this.resetCinematic();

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
      // Begin next Player Turn with fresh enemy intents and +1 turn Élan regen
      const nextTurn = battle.turnNumber + 1;
      const updatedEnemies = battle.enemies.map((e, idx) => {
        if (!e.alive) return e;
        const pool = ENEMY_INTENT_POOLS[idx % ENEMY_INTENT_POOLS.length];
        const intent = pool[(nextTurn - 1 + idx) % pool.length];
        return {
          ...e,
          intentName: intent.name,
          intentBeats: intent.beats,
          damagePerBeat: intent.damage,
        };
      });

      const nextAp = Math.min(battle.maxAp, battle.ap + 1);
      const nextTarget = this.getLivingTargetIndex(
        updatedEnemies,
        battle.selectedTargetIndex
      );

      runtimeState.battle.heroAnim = 'idle';
      runtimeState.battle.heroAnimTimer = 0;
      for (let i = 0; i < updatedEnemies.length; i++) {
        if (updatedEnemies[i].alive && !updatedEnemies[i].broken) {
          runtimeState.battle.enemyAnims[i] = 'idle';
        }
      }

      store.setBattleState({
        phase: 'PLAYER_MENU',
        turnNumber: nextTurn,
        ap: nextAp,
        guardActive: false,
        enemies: updatedEnemies,
        selectedTargetIndex: nextTarget,
        pendingAction: null,
        attackQte: null,
        enemyTelegraph: null,
        callout: this.nextCallout(`TOUR ${nextTurn} — À VOUS`, 'cyan'),
        cameraCue: 'hero_shoulder',
        slowMoFactor: 1,
        cinematicTitle: null,
        letterboxActive: false,
      });
      return;
    }

    this.activeEnemyIndex = nextIdx;
    runtimeState.battle.activeEnemyIndex = nextIdx;
    const enemy = battle.enemies[nextIdx];

    if (enemy.broken) {
      this.skipBrokenEnemy = true;
      this.phaseTimer = ENEMY_BROKEN_SKIP_DURATION;
      runtimeState.battle.enemyAnims[nextIdx] = 'stagger';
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

    this.skipBrokenEnemy = false;
    this.phaseTimer = ENEMY_INTRO_DURATION;
    runtimeState.battle.enemyAnims[nextIdx] = 'windup';
    runtimeState.battle.enemyAnimTimers[nextIdx] = ENEMY_INTRO_DURATION;

    store.setBattleState({
      phase: 'ENEMY_INTRO',
      enemyTelegraph: null,
      callout: this.nextCallout(
        `${enemy.name.toUpperCase()} — ${enemy.intentName.toUpperCase()}`,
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

    const { dodgeStart, dodgeEnd, parryStart, parryEnd } =
      this.computeDefenseWindows(battle.guardActive);

    this.telegraphPingPlayed = false;
    this.telegraphImpactApplied = false;
    this.telegraphAttemptUsed = false;
    this.telegraphPauseTimer = 0;

    // Initialize enemy_lunge cinematic state so WraithEntities physically swoops into the hero's face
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
    runtimeState.battle.enemyAnimTimers[enemyIndex] = TELEGRAPH_BEAT_DURATION;

    store.setBattleState({
      phase: 'ENEMY_TELEGRAPH',
      enemyTelegraph: {
        active: true,
        enemyIndex,
        attackName: enemy.intentName,
        beatIndex,
        totalBeats: enemy.intentBeats,
        progress: 0,
        parryWindowStart: parryStart,
        parryWindowEnd: parryEnd,
        dodgeWindowStart: dodgeStart,
        dodgeWindowEnd: dodgeEnd,
        beatResolved: false,
        beatOutcome: '',
        parriesLanded,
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

    const graniteBoost = this.counterBonusActive ? 1.35 : 1.0;
    this.counterBonusActive = false;

    let dmg = cls.stats.heavyDamage * 1.85 * graniteBoost;
    if (target.markedByVeil) {
      dmg *= 1.5;
      target.markedByVeil = false;
    }
    if (target.broken) {
      dmg *= 1.3;
    }

    const finalDmg = Math.max(1, Math.round(dmg));
    target.hp = Math.max(0, target.hp - finalDmg);
    target.hitFlash = 0.55;

    const pTarget = enemyPopupTarget(idx);
    const newPopups: BattleFloatingPopup[] = [
      this.createPopup(`-${finalDmg} CONTRE !`, 'crit', pTarget),
    ];

    let brokeTarget = false;
    if (target.hp <= 0) {
      target.alive = false;
      target.broken = false;
      runtimeState.battle.enemyAnims[idx] = 'dead';
      runtimeState.battle.enemyAnimTimers[idx] = 1.25;
      const remaining = enemies.filter((e) => e.alive).length;
      eventBus.emit('WRAITH_BANISHED', { wraithId: target.id, remaining });
    } else if (!target.broken) {
      target.breakGauge = Math.min(target.maxBreak, target.breakGauge + 50);
      if (target.breakGauge >= target.maxBreak) {
        target.broken = true;
        brokeTarget = true;
        newPopups.push(this.createPopup('BRISURE !', 'break', pTarget));
      }
      runtimeState.battle.enemyAnims[idx] = 'stagger';
      runtimeState.battle.enemyAnimTimers[idx] = 1.1;
    }

    soundEngine.playSwing(true);
    soundEngine.playHit();
    sfx.playSlowMoImpact?.(true);
    if (brokeTarget) {
      soundEngine.playRuneChime(5, true);
    }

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
      enemies,
      selectedTargetIndex: this.getLivingTargetIndex(
        enemies,
        battle.selectedTargetIndex
      ),
      callout: this.nextCallout(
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
    this.resetCinematic();
    runtimeState.battle.heroAnim = 'idle';
    soundEngine.playRuneChime(5, true);

    store.setBattleState({
      phase: 'VICTORY',
      attackQte: null,
      enemyTelegraph: null,
      callout: this.nextCallout('VICTOIRE — SPECTRES BANNIS !', 'gold'),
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

    if (store.mode !== 'BATTLE' || !battle.active) {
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

    // Expire floating damage/status popups smoothly after POPUP_TTL_SEC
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

    // Tick runtime timers & VFX smoothly every frame
    if (runtimeState.spellVfx.active) {
      runtimeState.spellVfx.timer = Math.max(0, runtimeState.spellVfx.timer - dt);
      if (runtimeState.spellVfx.timer <= 0) {
        runtimeState.spellVfx.active = false;
      }
    }
    if (runtimeState.player.hitFlash > 0) {
      runtimeState.player.hitFlash = Math.max(0, runtimeState.player.hitFlash - dt);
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

    // Decay enemy hitFlash across ALL active battle phases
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
            callout: this.nextCallout('TOUR 1 — À VOUS', 'cyan'),
            cameraCue: 'hero_shoulder',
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

        const nextProgress = Math.min(1, qte.progress + dt / QTE_BEAT_DURATION);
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
            store.setBattleState({ enemies: recovered });
            this.startNextEnemyOrPlayerTurn(idx + 1);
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
        const enemySlotSign = tel.enemyIndex === 0 ? -1.4 : 1.4;

        if (this.telegraphPauseTimer > 0) {
          this.telegraphPauseTimer -= dt;
          // Smoothly retreat wraith back toward its formation during beat pause (unless transitioning to counter!)
          const willCounterNext =
            tel.beatIndex + 1 >= tel.totalBeats &&
            tel.parriesLanded >= tel.totalBeats &&
            tel.totalBeats > 0;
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
            } else if (tel.parriesLanded >= tel.totalBeats && tel.totalBeats > 0) {
              this.enterCounterAttack(tel.enemyIndex);
            } else {
              cin.enemyLungeFwd = 0;
              cin.enemyLungeSide = 0;
              runtimeState.battle.enemyAnims[tel.enemyIndex] = 'idle';
              this.startNextEnemyOrPlayerTurn(tel.enemyIndex + 1);
            }
          }
          break;
        }

        const nextProgress = Math.min(1, tel.progress + dt / TELEGRAPH_BEAT_DURATION);
        cin.kind = 'enemy_lunge';
        cin.targetIndex = tel.enemyIndex;
        cin.progress = nextProgress;

        // Animate visceral physical swoop right into the hero's face!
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

        if (
          !this.telegraphPingPlayed &&
          nextProgress >= Math.max(0.28, tel.dodgeWindowStart - 0.16)
        ) {
          this.telegraphPingPlayed = true;
          musicEngine.playTelegraphPing(tel.beatIndex);
        }

        if (
          nextProgress >= 0.72 &&
          runtimeState.battle.enemyAnims[tel.enemyIndex] === 'windup'
        ) {
          runtimeState.battle.enemyAnims[tel.enemyIndex] = 'strike';
          runtimeState.battle.enemyAnimTimers[tel.enemyIndex] = 0.45;
        }

        if (nextProgress >= 0.86 && !this.telegraphImpactApplied) {
          this.telegraphImpactApplied = true;
          const resolvedOutcome = tel.beatResolved ? tel.beatOutcome : 'hit';

          if (resolvedOutcome === 'hit') {
            const enemy = activeBattle.enemies[tel.enemyIndex];
            const rawDmg = enemy ? enemy.damagePerBeat : 15;
            const guardedDmg = activeBattle.guardActive
              ? Math.max(1, Math.round(rawDmg * 0.5))
              : rawDmg;

            let remainingDmg = guardedDmg;
            let nextShield = activeBattle.shieldHp;
            if (nextShield > 0) {
              const absorbed = Math.min(nextShield, remainingDmg);
              nextShield -= absorbed;
              remainingDmg -= absorbed;
            }

            let heroPopup: BattleFloatingPopup;
            if (remainingDmg > 0) {
              store.damagePlayer(remainingDmg);
              runtimeState.battle.heroAnim = 'hurt';
              runtimeState.battle.heroAnimTimer = 0.45;
              heroPopup = this.createPopup(`-${remainingDmg}`, 'damage', 'hero');
            } else {
              soundEngine.playRuneChime(1, false);
              runtimeState.battle.heroAnim = 'parry';
              runtimeState.battle.heroAnimTimer = 0.4;
              heroPopup = this.createPopup('BLOQUÉ !', 'break', 'hero');
            }

            const hitCallout =
              remainingDmg <= 0
                ? 'BLOQUÉ PAR ÉGIDE !'
                : activeBattle.guardActive
                  ? `GARDE (-${remainingDmg} PV)`
                  : `TOUCHÉ ! (-${remainingDmg} PV)`;

            store.setBattleState({
              shieldHp: nextShield,
              enemyTelegraph: {
                ...tel,
                progress: nextProgress,
                beatResolved: true,
                beatOutcome: 'hit',
              },
              callout: this.nextCallout(
                hitCallout,
                remainingDmg <= 0 ? 'cyan' : 'crimson'
              ),
              floatingPopups: [...activeBattle.floatingPopups, heroPopup].slice(-6),
            });

            if (useGameStore.getState().hp <= 0) {
              this.telegraphPauseTimer = 0.35;
            }
            break;
          }
        }

        if (nextProgress >= 1) {
          this.telegraphPauseTimer = TELEGRAPH_BEAT_PAUSE;
          store.setBattleState({
            enemyTelegraph: {
              ...tel,
              progress: 1,
            },
          });
        } else {
          store.setBattleState({
            enemyTelegraph: {
              ...tel,
              progress: nextProgress,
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

        const targetSide = this.activeEnemyIndex === 0 ? -1.4 : 1.4;
        const wEnd = 0.24;
        const aEnd = 0.46;
        const sEnd = 0.78;
        const fEnd = 0.9;

        if (prog < wEnd) {
          // 0.15x slow-mo steel clash freeze right after Perfect Parry!
          cin.subPhase = 'windup';
          cin.phaseProgress = clamp01(prog / wEnd);
          cin.timeScale = 0.15;
          cin.heroOffsetFwd = -0.25 * easeOutCubic(cin.phaseProgress);
          cin.heroOffsetSide = 0;
          cin.heroJumpY = 0;
          cin.enemyLungeFwd = lerp(3.4, 2.2, easeOutCubic(cin.phaseProgress));
          cin.enemyLungeSide = lerp(cin.enemyLungeSide, 0, cin.phaseProgress * 0.4);
        } else if (prog < aEnd) {
          // Hero leaps forward across the arena as the wraith reels back!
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
          // Devastating 0.18x slow-mo cleaving counter-attack!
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
        if (Math.abs(cin.timeScale - activeBattle.slowMoFactor) > 0.04) {
          store.setBattleState({ slowMoFactor: cin.timeScale });
        }

        if (prog >= 1) {
          this.resetCinematic();
          runtimeState.battle.heroAnim = 'idle';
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
}

export const battleController = new BattleController();

export type { BattleCinematicKind, BattleCinematicSubPhase };
