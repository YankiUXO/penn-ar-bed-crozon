import type { HeroCombatSnapshot } from '../../config/combatSnapshot';
import { eventBus } from '../../state/eventBus';
import {
  type BattleAttackKind,
  type BattleFloatingPopup,
  getBattleEnemySlotOffset,
  runtimeState,
  useGameStore,
} from '../../state/gameStore';
import type { BattleChoreographer } from './battleChoreographer';
import {
  computeIncomingEnemyDamage,
  getPerfectDodgeApBonus,
  getPerfectParryMasteryShield,
} from './battleMath';
import { BATTLE_TIMINGS, canAcceptDefenseInput } from './battleStateMachine';
import { pickHurleurAffliction, resolveEnemyIntentDef } from './enemyAi';
import {
  FEINT_TRIGGER_PROGRESS,
  STRIKE_IMPACT_PROGRESS,
  computeDefenseWindows,
  computeTelegraphBeatRateScale,
  evaluateDefenseInput,
  shouldTriggerFeintStutter,
} from './qteTiming';

// ============================================================================
// BATTLE DEFENSE & TELEGRAPH RUNNER
// Encapsulates enemy telegraph beat lifecycle, feint stutters, parry/dodge
// input evaluation, and enemy hit impact application.
// ============================================================================

export interface DefenseRunnerCallbacks {
  buildSnapshot: (overrides?: { guardActive?: boolean }) => HeroCombatSnapshot;
  onAdvanceAfterEnemy: (nextEnemyIndex: number) => void;
  onTriggerCounter: (enemyIndex: number) => void;
  onTriggerDefeat: () => void;
}

export class BattleDefenseRunner {
  private telegraphPauseTimer = 0;
  private telegraphPingPlayed = false;
  private telegraphImpactApplied = false;
  private telegraphAttemptUsed = false;
  private currentBeatDuration: number = BATTLE_TIMINGS.TELEGRAPH_BEAT_DURATION;
  private currentBeatSlowMo = 0.78;
  private feintStutterDone = false;
  private feintStutterTimer = 0;
  private strikeFlashFired = false;
  private currentEnemyHitLanded = false;
  private currentEnemyParryableBeats = 0;
  private currentEnemyChainActive = false;

  public resetAll(): void {
    this.telegraphPauseTimer = 0;
    this.telegraphPingPlayed = false;
    this.telegraphImpactApplied = false;
    this.telegraphAttemptUsed = false;
    this.currentBeatDuration = BATTLE_TIMINGS.TELEGRAPH_BEAT_DURATION;
    this.currentBeatSlowMo = 0.78;
    this.feintStutterDone = false;
    this.feintStutterTimer = 0;
    this.strikeFlashFired = false;
    this.currentEnemyHitLanded = false;
    this.currentEnemyParryableBeats = 0;
    this.currentEnemyChainActive = false;
  }

  public prepareEnemyTurn(chainActive: boolean, parryableBeats: number): void {
    this.currentEnemyHitLanded = false;
    this.currentEnemyChainActive = chainActive;
    this.currentEnemyParryableBeats = parryableBeats;
  }

  public clearEnemyChain(): void {
    this.currentEnemyChainActive = false;
  }

  public startTelegraphBeat(
    enemyIndex: number,
    beatIndex: number,
    parriesLanded: number,
    choreo: BattleChoreographer,
    cb: DefenseRunnerCallbacks
  ): void {
    const store = useGameStore.getState();
    const { battle } = store;
    const enemy = battle.enemies[enemyIndex];
    if (!enemy || !enemy.alive) {
      cb.onAdvanceAfterEnemy(enemyIndex + 1);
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

    const windows = computeDefenseWindows({
      snapshot: cb.buildSnapshot({ guardActive: battle.guardActive }),
      encounterKind: battle.encounterKind,
      encounterTier: battle.encounterTier,
      isBossEncounter: battle.isBossEncounter,
      bossPhase: battle.bossPhase,
      enemyArchetypeId: enemy.archetypeId,
      chainActive: this.currentEnemyChainActive,
    });

    this.telegraphPingPlayed = false;
    this.telegraphImpactApplied = false;
    this.telegraphAttemptUsed = false;
    this.telegraphPauseTimer = 0;
    this.currentBeatDuration = windows.beatDuration;
    this.currentBeatSlowMo = windows.slowMoFactor;
    this.feintStutterDone = false;
    this.feintStutterTimer = 0;
    this.strikeFlashFired = false;

    choreo.startEnemyLungeCinematic(enemyIndex, windows.beatDuration);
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
        parryWindowStart: windows.parryStart,
        parryWindowEnd: windows.parryEnd,
        dodgeWindowStart: windows.dodgeStart,
        dodgeWindowEnd: windows.dodgeEnd,
        beatResolved: false,
        beatOutcome: '',
        parriesLanded,
        feintBeat,
        feintStutterActive: false,
        strikeFlashActive: false,
        tierLabel: windows.tierLabel,
      },
      cameraCue: 'enemy_focus',
    });
  }

  public handleDefenseInput(
    kind: 'dodge' | 'parry',
    choreo: BattleChoreographer,
    cb: DefenseRunnerCallbacks
  ): void {
    const store = useGameStore.getState();
    const { battle } = store;
    if (
      !canAcceptDefenseInput(
        store.mode,
        battle.active,
        battle.phase,
        battle.enemyTelegraph,
        this.telegraphAttemptUsed
      ) ||
      !battle.enemyTelegraph
    ) {
      return;
    }

    const tel = battle.enemyTelegraph;
    const evalResult = evaluateDefenseInput({
      kind,
      progress: tel.progress,
      attackKind: tel.attackKind,
      parryWindowStart: tel.parryWindowStart,
      parryWindowEnd: tel.parryWindowEnd,
      dodgeWindowStart: tel.dodgeWindowStart,
      dodgeWindowEnd: tel.dodgeWindowEnd,
      parriesLanded: tel.parriesLanded,
      beatIndex: tel.beatIndex,
      totalBeats: tel.totalBeats,
      currentEnemyHitLanded: this.currentEnemyHitLanded,
      currentEnemyParryableBeats: this.currentEnemyParryableBeats,
    });
    if (!evalResult.consumedAttempt) return;
    this.telegraphAttemptUsed = true;

    const snapshot = cb.buildSnapshot();

    if (evalResult.outcome === 'unblockable_hit') {
      this.currentEnemyHitLanded = true;
      choreo.addCameraShake(0.25);
      const popup = choreo.createPopup('IMPARABLE !', 'damage', 'hero');
      store.setBattleState({
        enemyTelegraph: { ...tel, beatResolved: true, beatOutcome: 'hit', strikeFlashActive: false },
        callout: choreo.nextCallout('ATTAQUE DU VOILE — ESQUIVE REQUISE !', 'crimson'),
        floatingPopups: [...battle.floatingPopups, popup].slice(-6),
      });
      return;
    }

    if (evalResult.outcome === 'parry_perfect') {
      const nextAp = Math.min(battle.maxAp, battle.ap + 1);
      const masteryShield = getPerfectParryMasteryShield(snapshot);

      this.telegraphImpactApplied = true;
      this.telegraphPauseTimer = 0.06;
      choreo.playParrySuccessFeedback();
      store.markTutorialSeen('combat_defense');
      eventBus.emit('BATTLE_PARRY', { counterTriggered: evalResult.willCounter });

      const popup = choreo.createPopup(
        masteryShield > 0
          ? `PARADE · +${masteryShield} BOUCLIER`
          : evalResult.willCounter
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
          parriesLanded: evalResult.nextParries,
          strikeFlashActive: false,
        },
        callout: choreo.nextCallout(
          evalResult.willCounter
            ? 'PARADE PARFAITE — CONTRE !'
            : masteryShield > 0
              ? `PARADE PARFAITE ! (+1 ÉLAN · +${masteryShield} BOUCLIER)`
              : 'PARADE PARFAITE ! (+1 ÉLAN)',
          'gold'
        ),
        floatingPopups: [...battle.floatingPopups, popup].slice(-6),
      });
      return;
    }

    if (evalResult.outcome === 'dodge_success') {
      this.telegraphImpactApplied = true;
      this.telegraphPauseTimer = 0.06;
      choreo.playDodgeSuccessFeedback();
      store.markTutorialSeen('combat_defense');
      eventBus.emit('BATTLE_DODGE', undefined);

      const apBonus = getPerfectDodgeApBonus(snapshot);
      const isCrimson = tel.attackKind === 'crimson_unblockable';
      const popup = choreo.createPopup(
        apBonus > 0 ? `ESQUIVE +${apBonus} ÉLAN` : isCrimson ? 'ESQUIVE PARFAITE !' : 'ESQUIVE !',
        apBonus > 0 ? 'parry' : 'break',
        'hero'
      );

      store.setBattleState({
        ap: Math.min(battle.maxAp, battle.ap + apBonus),
        enemyTelegraph: { ...tel, beatResolved: true, beatOutcome: 'dodge', strikeFlashActive: false },
        callout: choreo.nextCallout(
          apBonus > 0
            ? `ESQUIVE PARFAITE ! (+${apBonus} ÉLAN)`
            : isCrimson
              ? 'ESQUIVE PARFAITE !'
              : 'ESQUIVE !',
          apBonus > 0 ? 'gold' : 'cyan'
        ),
        floatingPopups: [...battle.floatingPopups, popup].slice(-6),
      });
      return;
    }

    this.currentEnemyHitLanded = true;
    const missLabel =
      evalResult.outcome === 'parry_early'
        ? 'PARADE TROP TÔT !'
        : evalResult.outcome === 'dodge_early'
          ? 'ESQUIVE TROP TÔT !'
          : 'TROP TARD !';
    store.setBattleState({
      enemyTelegraph: { ...tel, beatResolved: true, beatOutcome: 'hit', strikeFlashActive: false },
      callout: choreo.nextCallout(missLabel, 'crimson'),
    });
  }

  public tickTelegraph(
    dt: number,
    activeEnemyIndex: number,
    choreo: BattleChoreographer,
    cb: DefenseRunnerCallbacks
  ): void {
    const store = useGameStore.getState();
    const activeBattle = store.battle;
    const tel = activeBattle.enemyTelegraph;
    if (!tel || !tel.active) {
      cb.onAdvanceAfterEnemy(activeEnemyIndex + 1);
      return;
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
      const willCounterNext = tel.beatIndex + 1 >= tel.totalBeats && qualifiesForCounter;
      choreo.stepEnemyTelegraphRetreat(dt, this.telegraphPauseTimer, willCounterNext);
      if (this.telegraphPauseTimer <= 0) {
        if (store.hp <= 0) {
          cb.onTriggerDefeat();
        } else if (tel.beatIndex + 1 < tel.totalBeats) {
          this.startTelegraphBeat(tel.enemyIndex, tel.beatIndex + 1, tel.parriesLanded, choreo, cb);
        } else if (qualifiesForCounter) {
          cb.onTriggerCounter(tel.enemyIndex);
        } else {
          cin.enemyLungeFwd = 0;
          cin.enemyLungeSide = 0;
          choreo.setEnemyAnim(tel.enemyIndex, 'idle', undefined, true);
          cb.onAdvanceAfterEnemy(tel.enemyIndex + 1);
        }
      }
      return;
    }

    if (this.feintStutterTimer > 0) {
      this.feintStutterTimer = Math.max(0, this.feintStutterTimer - dt);
      choreo.stepFeintStutterVisual(this.feintStutterTimer);
      if (this.feintStutterTimer <= 0) {
        store.setBattleState({
          enemyTelegraph: { ...tel, progress: FEINT_TRIGGER_PROGRESS, feintStutterActive: false },
        });
      }
      return;
    }

    if (shouldTriggerFeintStutter(tel.feintBeat, this.feintStutterDone, tel.progress)) {
      this.feintStutterDone = true;
      this.feintStutterTimer = BATTLE_TIMINGS.FEINT_STUTTER_DURATION;
      choreo.stepFeintStutterVisual(this.feintStutterTimer);
      choreo.playFeintStutterCue();
      store.setBattleState({
        enemyTelegraph: { ...tel, progress: FEINT_TRIGGER_PROGRESS, feintStutterActive: true },
        callout: choreo.nextCallout('FEINTE — RETARD !', 'gold'),
      });
      return;
    }

    const rate = computeTelegraphBeatRateScale({
      beatResolved: tel.beatResolved,
      progress: tel.progress,
      dodgeWindowStart: tel.dodgeWindowStart,
      parryWindowEnd: tel.parryWindowEnd,
      feintBeat: tel.feintBeat,
      feintStutterDone: this.feintStutterDone,
      beatSlowMo: this.currentBeatSlowMo,
    });
    cin.timeScale = rate.timeScale;
    runtimeState.battle.slowMoFactor = cin.timeScale;

    const nextProgress = Math.min(
      1,
      tel.progress + (dt * rate.beatRateScale) / Math.max(0.5, this.currentBeatDuration)
    );
    choreo.stepEnemyTelegraphLunge(nextProgress, tel.enemyIndex, enemySlotSign, tel.beatOutcome);

    if (!this.telegraphPingPlayed && nextProgress >= Math.max(0.26, tel.dodgeWindowStart - 0.16)) {
      this.telegraphPingPlayed = true;
      choreo.playTelegraphPreCue(tel.attackKind === 'crimson_unblockable', tel.beatIndex);
    }

    let nextStrikeFlash = tel.strikeFlashActive;
    if (!this.strikeFlashFired && nextProgress >= tel.dodgeWindowStart) {
      this.strikeFlashFired = true;
      nextStrikeFlash = true;
      choreo.playStrikeImpactCue(tel.attackKind === 'crimson_unblockable');
    } else if (nextStrikeFlash && (tel.beatResolved || nextProgress >= tel.dodgeWindowEnd + 0.03)) {
      nextStrikeFlash = false;
    }

    if (nextProgress >= 0.72 && runtimeState.battle.enemyAnims[tel.enemyIndex] === 'windup') {
      choreo.setEnemyAnim(tel.enemyIndex, 'strike', 0.45, true);
    }

    if (nextProgress >= STRIKE_IMPACT_PROGRESS && !this.telegraphImpactApplied) {
      this.telegraphImpactApplied = true;
      const resolvedOutcome = tel.beatResolved ? tel.beatOutcome : 'hit';
      if (resolvedOutcome === 'hit') {
        this.applyEnemyHitImpact(nextProgress, choreo, cb);
        return;
      }
    }

    if (nextProgress >= 1) {
      this.telegraphPauseTimer = BATTLE_TIMINGS.TELEGRAPH_BEAT_PAUSE;
      cin.timeScale = 1.0;
      runtimeState.battle.slowMoFactor = 1.0;
      store.setBattleState({ enemyTelegraph: { ...tel, progress: 1, strikeFlashActive: false } });
    } else {
      store.setBattleState({
        enemyTelegraph: { ...tel, progress: nextProgress, strikeFlashActive: nextStrikeFlash },
      });
    }
  }

  private applyEnemyHitImpact(
    nextProgress: number,
    choreo: BattleChoreographer,
    cb: DefenseRunnerCallbacks
  ): void {
    const store = useGameStore.getState();
    const activeBattle = store.battle;
    const tel = activeBattle.enemyTelegraph;
    if (!tel) return;

    this.currentEnemyHitLanded = true;
    const enemy = activeBattle.enemies[tel.enemyIndex];
    const incoming = computeIncomingEnemyDamage(cb.buildSnapshot(), {
      enemyDamagePerBeat: enemy ? enemy.damagePerBeat : 15,
      enemyBolsteredTurns: enemy ? enemy.bolsteredTurns : 0,
      attackKind: tel.attackKind,
    });

    const newHeroPopups: BattleFloatingPopup[] = [];
    if (incoming.hpDamage > 0) {
      store.damagePlayer(incoming.hpDamage);
      choreo.playHeroHurtFx();
      newHeroPopups.push(choreo.createPopup(`-${incoming.hpDamage}`, 'damage', 'hero'));
    } else {
      choreo.playHeroShieldBlockFx();
      newHeroPopups.push(choreo.createPopup('BLOQUÉ !', 'break', 'hero'));
    }

    let nextAp = activeBattle.ap;
    let nextAfflictions = activeBattle.playerAfflictions;
    let nextMarkedTurns = activeBattle.playerMarkedTurns;
    if (enemy?.archetypeId === 'hurleur_voile') {
      const desiredAff = pickHurleurAffliction(
        activeBattle.encounterKind,
        activeBattle.waysideSiteId,
        enemy.slotIndex,
        false
      );
      if (!nextAfflictions.includes(desiredAff)) {
        nextAfflictions = [...nextAfflictions, desiredAff];
        newHeroPopups.push(
          choreo.createPopup(
            desiredAff === 'brulure_sel' ? 'BRÛLURE DE SEL' : 'FROID DU MARAIS',
            'crit',
            'hero'
          )
        );
      } else if (nextAp > 0) {
        nextAp = Math.max(0, nextAp - 1);
        newHeroPopups.push(choreo.createPopup('-1 ÉLAN', 'damage', 'hero'));
      }
      if (nextMarkedTurns < 2) {
        nextMarkedTurns = 2;
        newHeroPopups.push(choreo.createPopup('MARQUÉ !', 'crit', 'hero'));
      }
    }

    const hitCallout =
      incoming.hpDamage <= 0
        ? 'BLOQUÉ PAR ÉGIDE !'
        : tel.attackKind === 'crimson_unblockable'
          ? `VOILE ÉCARLATE (-${incoming.hpDamage} PV)`
          : activeBattle.guardActive
            ? `GARDE (-${incoming.hpDamage} PV)`
            : `TOUCHÉ ! (-${incoming.hpDamage} PV)`;

    store.setBattleState({
      ap: nextAp,
      shieldHp: incoming.remainingShieldHp,
      playerAfflictions: nextAfflictions,
      playerMarkedTurns: nextMarkedTurns,
      enemyTelegraph: { ...tel, progress: nextProgress, beatResolved: true, beatOutcome: 'hit', strikeFlashActive: false },
      callout: choreo.nextCallout(hitCallout, incoming.hpDamage <= 0 ? 'cyan' : 'crimson'),
      floatingPopups: [...activeBattle.floatingPopups, ...newHeroPopups].slice(-6),
    });

    if (useGameStore.getState().hp <= 0) {
      this.telegraphPauseTimer = 0.35;
    }
  }
}
