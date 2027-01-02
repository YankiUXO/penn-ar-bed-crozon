import { COMBAT_STATUS_META } from '../../config/combatDomains';
import type { HeroCombatSnapshot } from '../../config/combatSnapshot';
import { eventBus } from '../../state/eventBus';
import {
  type BattleAttackKind,
  type BattleFloatingPopup,
  getBattleEnemySlotOffset,
  runtimeState,
  useGameStore,
} from '../../state/gameStore';
import { BattleChoreographer, enemyPopupTarget } from './battleChoreographer';
import {
  applyStatusToList,
  canPostureInterruptCyan,
  computeDodgeRiposte,
  computeIncomingEnemyDamage,
  computeScaledBreakToEnemy,
  getPerfectDodgeApBonus,
  getPerfectParryMasteryShield,
  getPostureParryApBonus,
  getPostureParryShieldGain,
} from './battleMath';
import { BATTLE_TIMINGS, canAcceptDefenseInput } from './battleStateMachine';
import {
  clearGuardLinksFor,
  pickHurleurAffliction,
  resolveEnemyIntentDef,
} from './enemyAi';
import {
  AUTO_DEFENSE_RESOLVE_PROGRESS,
  type DefenseInputKind,
  FEINT_TRIGGER_PROGRESS,
  STRIKE_IMPACT_PROGRESS,
  computeDefenseWindows,
  computeTelegraphBeatRateScale,
  evaluateDefenseInput,
  resolveAutoDefenseAction,
  shouldTriggerFeintStutter,
} from './qteTiming';

// ============================================================================
// BATTLE DEFENSE & TELEGRAPH RUNNER
// Encapsulates enemy telegraph beat lifecycle, Gold/Crimson/Cyan telegraphs,
// feint stutters, parry/dodge/interrupt input evaluation, dodge ripostes,
// helm evasion, accessibility auto-defense, and enemy hit impact application.
// ============================================================================

export interface DefenseRunnerCallbacks {
  buildSnapshot: (overrides?: { guardActive?: boolean }) => HeroCombatSnapshot;
  onAdvanceAfterEnemy: (nextEnemyIndex: number) => void;
  onTriggerCounter: (enemyIndex: number) => void;
  onTriggerDefeat: () => void;
}

function attackKindToTone(
  kind: BattleAttackKind
): 'gold' | 'crimson' | 'cyan' {
  if (kind === 'counter_spell') return 'cyan';
  if (kind === 'crimson_unblockable') return 'crimson';
  return 'gold';
}

function getWindowCenterProgress(
  tel: {
    parryWindowStart: number;
    parryWindowEnd: number;
    dodgeWindowStart: number;
    dodgeWindowEnd: number;
    interruptWindowStart?: number;
    interruptWindowEnd?: number;
  },
  action: DefenseInputKind
): number {
  if (action === 'parry') {
    return (tel.parryWindowStart + tel.parryWindowEnd) * 0.5;
  }
  if (action === 'interrupt') {
    const start = tel.interruptWindowStart ?? tel.dodgeWindowStart;
    const end = tel.interruptWindowEnd ?? tel.dodgeWindowEnd;
    return (start + end) * 0.5;
  }
  return (tel.dodgeWindowStart + tel.dodgeWindowEnd) * 0.5;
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
  private interruptEndedTurn = false;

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
    this.interruptEndedTurn = false;
  }

  public prepareEnemyTurn(chainActive: boolean, parryableBeats: number): void {
    this.currentEnemyHitLanded = false;
    this.currentEnemyChainActive = chainActive;
    this.currentEnemyParryableBeats = parryableBeats;
    this.interruptEndedTurn = false;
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
    choreo.syncTelegraphRuntime(true, attackKindToTone(attackKind), 0, enemyIndex);
    if (attackKind === 'counter_spell') {
      choreo.triggerCyanTelegraph(enemyIndex);
    }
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
        interruptWindowStart: windows.interruptStart,
        interruptWindowEnd: windows.interruptEnd,
        domain: intentDef.domain ?? enemy.primaryDomain,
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
    kind: DefenseInputKind,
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
    const snapshot = cb.buildSnapshot();
    const freeCyanInterrupt = canPostureInterruptCyan(snapshot);
    const canAffordCyan = freeCyanInterrupt || battle.ap >= 1;

    const evalResult = evaluateDefenseInput({
      kind,
      progress: tel.progress,
      attackKind: tel.attackKind,
      parryWindowStart: tel.parryWindowStart,
      parryWindowEnd: tel.parryWindowEnd,
      dodgeWindowStart: tel.dodgeWindowStart,
      dodgeWindowEnd: tel.dodgeWindowEnd,
      interruptWindowStart: tel.interruptWindowStart,
      interruptWindowEnd: tel.interruptWindowEnd,
      canInterruptCyan: canAffordCyan,
      parriesLanded: tel.parriesLanded,
      beatIndex: tel.beatIndex,
      totalBeats: tel.totalBeats,
      currentEnemyHitLanded: this.currentEnemyHitLanded,
      currentEnemyParryableBeats: this.currentEnemyParryableBeats,
    });

    if (evalResult.outcome === 'interrupt_unavailable') {
      if (tel.attackKind === 'counter_spell' && !canAffordCyan) {
        store.setBattleState({
          callout: choreo.nextCallout(
            'POSTURE RUNIQUE OU 1 PA REQUIS POUR ROMPRE !',
            'neutral'
          ),
        });
      }
      return;
    }

    if (!evalResult.consumedAttempt) return;
    this.telegraphAttemptUsed = true;

    // ---- Cyan (`counter_spell`) Rupture Success ----
    if (evalResult.outcome === 'interrupt_success') {
      this.telegraphImpactApplied = true;
      this.interruptEndedTurn = true;
      this.telegraphPauseTimer = BATTLE_TIMINGS.CYAN_INTERRUPT_PAUSE;

      const apSpend = freeCyanInterrupt ? 0 : 1;
      let nextAp = Math.min(battle.maxAp, Math.max(0, battle.ap - apSpend) + 1);
      const enemies = battle.enemies.map((e) => ({
        ...e,
        statuses: e.statuses ? e.statuses.map((s) => ({ ...s })) : [],
      }));
      const target = enemies[tel.enemyIndex];
      const newPopups: BattleFloatingPopup[] = [];

      if (target && target.alive) {
        target.chargingSpellTurns = 0;
        target.chargingSpellName = null;
        target.interruptible = false;
        const pTarget = enemyPopupTarget(tel.enemyIndex);
        const brk = computeScaledBreakToEnemy(snapshot, target, 55, 1.0, 'voile');
        target.breakGauge = brk.nextBreakGauge;
        if (brk.willBreak) {
          target.broken = true;
          if (target.armorActive) target.armorActive = false;
          if (target.shieldHp > 0) target.shieldHp = 0;
          if (target.guardingAllyId) clearGuardLinksFor(enemies, target.id);
          nextAp = Math.min(battle.maxAp, nextAp + 1);
          newPopups.push(
            choreo.createPopup('RUPTURE · BRISÉ !', 'interrupt', pTarget)
          );
        } else {
          newPopups.push(
            choreo.createPopup(
              `RUPTURE CYAN ! +${brk.finalBreak} BRISURE`,
              'interrupt',
              pTarget
            )
          );
        }
      }

      choreo.triggerCyanInterruptSuccess(tel.enemyIndex, tel.attackName);
      store.markTutorialSeen('combat_defense');

      store.setBattleState({
        ap: nextAp,
        enemies,
        enemyTelegraph: {
          ...tel,
          beatResolved: true,
          beatOutcome: 'interrupt',
          strikeFlashActive: false,
        },
        callout: choreo.nextCallout(
          freeCyanInterrupt
            ? 'RUPTURE RUNIQUE CYAN ! (+1 PA)'
            : 'INCANTATION ROMPUE ! (CYAN)',
          'cyan'
        ),
        floatingPopups: [...battle.floatingPopups, ...newPopups].slice(-6),
      });
      return;
    }

    if (evalResult.outcome === 'unblockable_hit') {
      this.currentEnemyHitLanded = true;
      choreo.addCameraShake(0.25);
      const isCyan = tel.attackKind === 'counter_spell';
      const popup = choreo.createPopup(
        isCyan ? 'RUPTURE / ESQUIVE !' : 'IMPARABLE !',
        'damage',
        'hero'
      );
      store.setBattleState({
        enemyTelegraph: {
          ...tel,
          beatResolved: true,
          beatOutcome: 'hit',
          strikeFlashActive: false,
        },
        callout: choreo.nextCallout(
          isCyan
            ? 'INCANTATION CYAN — RUPTURE OU ESQUIVE REQUISE !'
            : 'ATTAQUE DU VOILE — ESQUIVE REQUISE !',
          'crimson'
        ),
        floatingPopups: [...battle.floatingPopups, popup].slice(-6),
      });
      return;
    }

    if (evalResult.outcome === 'parry_perfect') {
      const postureAp = getPostureParryApBonus(snapshot);
      const nextAp = Math.min(battle.maxAp, battle.ap + 1 + postureAp);
      const masteryShield = getPerfectParryMasteryShield(snapshot);
      const postureShield = getPostureParryShieldGain(snapshot);
      const totalParryShield = masteryShield + postureShield;

      this.telegraphImpactApplied = true;
      this.telegraphPauseTimer = 0.06;
      choreo.playParrySuccessFeedback();
      choreo.syncTelegraphRuntime(false, 'none', 0, tel.enemyIndex);
      store.markTutorialSeen('combat_defense');
      eventBus.emit('BATTLE_PARRY', { counterTriggered: evalResult.willCounter });

      const popup = choreo.createPopup(
        totalParryShield > 0
          ? `PARADE · +${totalParryShield} BOUCLIER`
          : postureAp > 0
            ? `PARADE +${1 + postureAp} ÉLAN`
            : evalResult.willCounter
              ? 'PARADE PARFAITE !'
              : 'PARADE +1 ÉLAN',
        'parry',
        'hero'
      );

      store.setBattleState({
        ap: nextAp,
        shieldHp: battle.shieldHp + totalParryShield,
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
            : totalParryShield > 0
              ? `PARADE PARFAITE ! (+${1 + postureAp} ÉLAN · +${totalParryShield} BOUCLIER)`
              : `PARADE PARFAITE ! (+${1 + postureAp} ÉLAN)`,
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
      choreo.syncTelegraphRuntime(false, 'none', 0, tel.enemyIndex);
      store.markTutorialSeen('combat_defense');
      eventBus.emit('BATTLE_DODGE', undefined);

      const apBonus = getPerfectDodgeApBonus(snapshot);
      const isCrimson = tel.attackKind === 'crimson_unblockable';
      const newPopups: BattleFloatingPopup[] = [
        choreo.createPopup(
          apBonus > 0
            ? `ESQUIVE +${apBonus} ÉLAN`
            : isCrimson
              ? 'ESQUIVE PARFAITE !'
              : 'ESQUIVE !',
          apBonus > 0 ? 'parry' : 'break',
          'hero'
        ),
      ];

      // Automatic posture dodge riposte (Garde de Caboteur / Pas du Marais)
      let nextEnemies = battle.enemies;
      let riposteCalloutSuffix = '';
      const attacker = battle.enemies[tel.enemyIndex];
      if (attacker && attacker.alive) {
        const riposte = computeDodgeRiposte(snapshot, attacker);
        if (riposte.triggered && riposte.damage) {
          const updated = battle.enemies.map((e) => ({
            ...e,
            statuses: e.statuses ? e.statuses.map((s) => ({ ...s })) : [],
          }));
          const enemy = updated[tel.enemyIndex];
          enemy.shieldHp = riposte.damage.remainingShieldHp;
          enemy.hp = Math.max(0, enemy.hp - riposte.damage.hpDamage);
          enemy.hitFlash = 0.4;
          const pTarget = enemyPopupTarget(tel.enemyIndex);
          newPopups.push(
            choreo.createPopup(
              `RIPOSTE -${riposte.damage.finalDamage}`,
              'crit',
              pTarget
            )
          );
          if (riposte.statusToApply && enemy.hp > 0) {
            enemy.statuses = applyStatusToList(
              enemy.statuses,
              riposte.statusToApply,
              2,
              riposte.domain
            );
            const meta = COMBAT_STATUS_META[riposte.statusToApply];
            if (meta) {
              newPopups.push(
                choreo.createPopup(meta.label.toUpperCase(), 'status', pTarget)
              );
            }
          }
          if (enemy.hp <= 0) {
            enemy.alive = false;
            enemy.broken = false;
            clearGuardLinksFor(updated, enemy.id);
            choreo.setEnemyAnim(tel.enemyIndex, 'dead', 0.75, true);
            eventBus.emit('WRAITH_BANISHED', {
              wraithId: enemy.id,
              remaining: updated.filter((e) => e.alive).length,
            });
            this.interruptEndedTurn = true;
          } else if (riposte.breakResult && !enemy.broken) {
            enemy.breakGauge = riposte.breakResult.nextBreakGauge;
            if (riposte.breakResult.willBreak) {
              enemy.broken = true;
              choreo.setEnemyAnim(tel.enemyIndex, 'stagger', 0.85, true);
              this.interruptEndedTurn = true;
            }
          }
          choreo.triggerDomainImpact(
            riposte.domain,
            tel.enemyIndex,
            undefined,
            false,
            false
          );
          choreo.syncRuntimeWraiths(updated);
          nextEnemies = updated;
          riposteCalloutSuffix = ` · RIPOSTE (-${riposte.damage.finalDamage})`;
        }
      }

      store.setBattleState({
        ap: Math.min(battle.maxAp, battle.ap + apBonus),
        enemies: nextEnemies,
        enemyTelegraph: {
          ...tel,
          beatResolved: true,
          beatOutcome: 'dodge',
          strikeFlashActive: false,
        },
        callout: choreo.nextCallout(
          `${
            apBonus > 0
              ? `ESQUIVE PARFAITE ! (+${apBonus} ÉLAN)`
              : isCrimson
                ? 'ESQUIVE PARFAITE !'
                : 'ESQUIVE !'
          }${riposteCalloutSuffix}`,
          apBonus > 0 || riposteCalloutSuffix ? 'gold' : 'cyan'
        ),
        floatingPopups: [...battle.floatingPopups, ...newPopups].slice(-6),
      });
      return;
    }

    this.currentEnemyHitLanded = true;
    const missLabel =
      evalResult.outcome === 'parry_early'
        ? 'PARADE TROP TÔT !'
        : evalResult.outcome === 'dodge_early'
          ? 'ESQUIVE TROP TÔT !'
          : evalResult.outcome === 'interrupt_early'
            ? 'RUPTURE TROP TÔT !'
            : 'TROP TARD !';
    store.setBattleState({
      enemyTelegraph: {
        ...tel,
        beatResolved: true,
        beatOutcome: 'hit',
        strikeFlashActive: false,
      },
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
      choreo.syncTelegraphRuntime(false, 'none', 0, activeEnemyIndex);
      cb.onAdvanceAfterEnemy(activeEnemyIndex + 1);
      return;
    }

    const cin = runtimeState.battle.cinematic;
    const enemySlotSign = getBattleEnemySlotOffset(
      tel.enemyIndex,
      Math.max(1, activeBattle.enemies.length)
    ).lateral;
    const qualifiesForCounter =
      !this.interruptEndedTurn &&
      !this.currentEnemyHitLanded &&
      this.currentEnemyParryableBeats > 0 &&
      tel.parriesLanded >= this.currentEnemyParryableBeats;

    if (this.telegraphPauseTimer > 0) {
      this.telegraphPauseTimer -= dt;
      const willCounterNext =
        tel.beatIndex + 1 >= tel.totalBeats && qualifiesForCounter;
      choreo.stepEnemyTelegraphRetreat(
        dt,
        this.telegraphPauseTimer,
        willCounterNext
      );
      if (this.telegraphPauseTimer <= 0) {
        choreo.syncTelegraphRuntime(false, 'none', 0, tel.enemyIndex);
        if (store.hp <= 0) {
          cb.onTriggerDefeat();
        } else if (this.interruptEndedTurn) {
          cin.enemyLungeFwd = 0;
          cin.enemyLungeSide = 0;
          cb.onAdvanceAfterEnemy(tel.enemyIndex + 1);
        } else if (tel.beatIndex + 1 < tel.totalBeats) {
          this.startTelegraphBeat(
            tel.enemyIndex,
            tel.beatIndex + 1,
            tel.parriesLanded,
            choreo,
            cb
          );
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
          enemyTelegraph: {
            ...tel,
            progress: FEINT_TRIGGER_PROGRESS,
            feintStutterActive: false,
          },
        });
      }
      return;
    }

    if (
      shouldTriggerFeintStutter(tel.feintBeat, this.feintStutterDone, tel.progress)
    ) {
      this.feintStutterDone = true;
      this.feintStutterTimer = BATTLE_TIMINGS.FEINT_STUTTER_DURATION;
      choreo.stepFeintStutterVisual(this.feintStutterTimer);
      choreo.playFeintStutterCue();
      store.setBattleState({
        enemyTelegraph: {
          ...tel,
          progress: FEINT_TRIGGER_PROGRESS,
          feintStutterActive: true,
        },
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
      tel.progress +
        (dt * rate.beatRateScale) / Math.max(0.5, this.currentBeatDuration)
    );
    choreo.stepEnemyTelegraphLunge(
      nextProgress,
      tel.enemyIndex,
      enemySlotSign,
      tel.beatOutcome
    );
    choreo.syncTelegraphRuntime(
      !tel.beatResolved,
      attackKindToTone(tel.attackKind),
      nextProgress,
      tel.enemyIndex
    );

    // Tactical Auto mode resolves defense cleanly inside the sweet spot
    if (
      !tel.beatResolved &&
      !this.telegraphAttemptUsed &&
      nextProgress >= AUTO_DEFENSE_RESOLVE_PROGRESS
    ) {
      const snap = cb.buildSnapshot();
      const autoAction = resolveAutoDefenseAction(
        snap.accessibilityMode,
        tel.attackKind,
        {
          canInterruptCyan: canPostureInterruptCyan(snap) || activeBattle.ap >= 1,
          guardActive: activeBattle.guardActive,
          isTimeoutFallback: false,
        }
      );
      if (autoAction) {
        const snapProgress = getWindowCenterProgress(tel, autoAction);
        store.setBattleState({
          enemyTelegraph: { ...tel, progress: snapProgress },
        });
        this.handleDefenseInput(autoAction, choreo, cb);
        return;
      }
    }

    if (
      !this.telegraphPingPlayed &&
      nextProgress >= Math.max(0.26, tel.dodgeWindowStart - 0.16)
    ) {
      this.telegraphPingPlayed = true;
      choreo.playTelegraphPreCue(tel.attackKind, tel.beatIndex);
    }

    let nextStrikeFlash = tel.strikeFlashActive;
    if (!this.strikeFlashFired && nextProgress >= tel.dodgeWindowStart) {
      this.strikeFlashFired = true;
      nextStrikeFlash = true;
      choreo.playStrikeImpactCue(tel.attackKind);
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
      choreo.setEnemyAnim(tel.enemyIndex, 'strike', 0.45, true);
    }

    if (nextProgress >= STRIKE_IMPACT_PROGRESS && !this.telegraphImpactApplied) {
      // Assisted forgiving fallback before taking an unresolved hit
      if (!tel.beatResolved && !this.telegraphAttemptUsed) {
        const snap = cb.buildSnapshot();
        const fallback = resolveAutoDefenseAction(
          snap.accessibilityMode,
          tel.attackKind,
          {
            canInterruptCyan:
              canPostureInterruptCyan(snap) || activeBattle.ap >= 1,
            guardActive: activeBattle.guardActive,
            isTimeoutFallback: true,
          }
        );
        if (fallback) {
          const safeProgress = getWindowCenterProgress(tel, fallback);
          store.setBattleState({
            enemyTelegraph: { ...tel, progress: safeProgress },
          });
          this.handleDefenseInput(fallback, choreo, cb);
          return;
        }
      }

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
      choreo.syncTelegraphRuntime(false, 'none', 0, tel.enemyIndex);
      store.setBattleState({
        enemyTelegraph: { ...tel, progress: 1, strikeFlashActive: false },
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

    // Ship Action: Manœuvre de Barre neutralizes the next incoming strike/wave!
    if (activeBattle.helmEvasionActive) {
      choreo.playDodgeSuccessFeedback();
      choreo.syncTelegraphRuntime(false, 'none', 0, tel.enemyIndex);
      const popup = choreo.createPopup('BARRE · ESQUIVÉ !', 'ship', 'hero');
      store.setBattleState({
        helmEvasionActive: false,
        enemyTelegraph: {
          ...tel,
          progress: nextProgress,
          beatResolved: true,
          beatOutcome: 'dodge',
          strikeFlashActive: false,
        },
        callout: choreo.nextCallout(
          'MANŒUVRE DE BARRE — VAGUE ESQUIVÉE !',
          'cyan'
        ),
        floatingPopups: [...activeBattle.floatingPopups, popup].slice(-6),
      });
      return;
    }

    this.currentEnemyHitLanded = true;
    const enemy = activeBattle.enemies[tel.enemyIndex];
    const incoming = computeIncomingEnemyDamage(cb.buildSnapshot(), {
      enemyDamagePerBeat: enemy ? enemy.damagePerBeat : 15,
      enemyBolsteredTurns: enemy ? enemy.bolsteredTurns : 0,
      attackKind: tel.attackKind,
      enemyStatuses: enemy?.statuses,
    });

    const newHeroPopups: BattleFloatingPopup[] = [];
    if (incoming.hpDamage > 0) {
      store.damagePlayer(incoming.hpDamage);
      choreo.playHeroHurtFx();
      newHeroPopups.push(
        choreo.createPopup(`-${incoming.hpDamage}`, 'damage', 'hero')
      );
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
        : tel.attackKind === 'counter_spell'
          ? `SORT DU VOILE (-${incoming.hpDamage} PV)`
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
      enemyTelegraph: {
        ...tel,
        progress: nextProgress,
        beatResolved: true,
        beatOutcome: 'hit',
        strikeFlashActive: false,
      },
      callout: choreo.nextCallout(
        hitCallout,
        incoming.hpDamage <= 0 ? 'cyan' : 'crimson'
      ),
      floatingPopups: [...activeBattle.floatingPopups, ...newHeroPopups].slice(-6),
    });

    if (useGameStore.getState().hp <= 0) {
      this.telegraphPauseTimer = 0.35;
    }
  }
}
