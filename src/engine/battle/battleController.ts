import { CHARACTER_CLASSES } from '../../config/classes';
import {
  buildHeroCombatSnapshot,
  isColdAfflictionUncountered,
} from '../../config/combatSnapshot';
import { CONSUMABLES_CATALOG, ConsumableId } from '../../config/consumables';
import type { EncounterSiteId } from '../../config/worldContract';
import { eventBus } from '../../state/eventBus';
import {
  BattleCinematicKind,
  BattleCinematicSubPhase,
  BattleEncounterKind,
  BattleEnemyIntentKind,
  BattleFloatingPopup,
  runtimeState,
  useGameStore,
} from '../../state/gameStore';
import { BattleChoreographer } from './battleChoreographer';
import {
  BattleDefenseRunner,
  type DefenseRunnerCallbacks,
} from './battleDefenseRunner';
import {
  type PendingPlayerResolution,
  resolveCounterImpact,
  resolveEnemySynergyAction,
  resolvePlayerImpact,
} from './battleImpactResolver';
import {
  computeBrulureSelDot,
  computeTurnApRegen,
  computeVictoryRewards,
} from './battleMath';
import {
  BATTLE_TIMINGS,
  areAllEnemiesDefeated,
  canAcceptAttackQteInput,
  canChooseMenuAction,
  findNextLivingEnemyIndex,
  getLivingTargetIndex,
} from './battleStateMachine';
import {
  type EnemyIntentDef,
  GARDE_CAIRN_INTENTS,
  HURLEUR_INTENTS,
  LAME_BRUME_INTENTS,
  PEN_HIR_INTENT_POOLS,
  ROCH_RUZ_INTENT_POOLS,
  YEUN_ELEZ_INTENT_POOLS,
  isLameBrumeChainActive,
  planNextTurnEnemyIntents,
  resolveEnemyIntentDef,
} from './enemyAi';
import {
  QTE_DEFAULT_TARGET_POS,
  computeAttackQteSettings,
  computeNextAttackQteTargetPos,
  evaluateAttackQteHit,
} from './qteTiming';

class BattleController {
  private readonly choreo = new BattleChoreographer();
  private readonly defense = new BattleDefenseRunner();

  private phaseTimer = 0;
  private pendingResolution: PendingPlayerResolution | null = null;
  private qtePauseTimer = 0;
  private currentQteBeatDuration: number = BATTLE_TIMINGS.QTE_BEAT_DURATION;
  private counterBonusActive = false;
  private skipBrokenEnemy = false;
  private synergyActionPending: BattleEnemyIntentKind | null = null;
  private activeEnemyIndex = 0;
  private wasBattleActive = false;

  private readonly defenseCallbacks: DefenseRunnerCallbacks = {
    buildSnapshot: (overrides) => this.buildSnapshot(overrides),
    onAdvanceAfterEnemy: (nextIdx) => this.startNextEnemyOrPlayerTurn(nextIdx),
    onTriggerCounter: (enemyIdx) => this.enterCounterAttack(enemyIdx),
    onTriggerDefeat: () => this.enterDefeat(),
  };

  private buildSnapshot(overrides?: { counterBonusActive?: boolean; guardActive?: boolean }) {
    const store = useGameStore.getState();
    return buildHeroCombatSnapshot({
      ...store,
      counterBonusActive: overrides?.counterBonusActive ?? this.counterBonusActive,
      guardActive: overrides?.guardActive ?? store.battle.guardActive,
    });
  }

  private resetInternalState(): void {
    this.phaseTimer = BATTLE_TIMINGS.INTRO_DURATION;
    this.pendingResolution = null;
    this.qtePauseTimer = 0;
    this.currentQteBeatDuration = BATTLE_TIMINGS.QTE_BEAT_DURATION;
    this.counterBonusActive = false;
    this.skipBrokenEnemy = false;
    this.synergyActionPending = null;
    this.activeEnemyIndex = 0;
    this.defense.resetAll();
    this.choreo.resetVisualState(useGameStore.getState().battle.plateId);
  }

  public chooseBasicAttack(): void {
    const store = useGameStore.getState();
    if (!canChooseMenuAction(store.mode, store.battle.active, store.battle.phase)) return;

    this.choreo.playUiClick();
    const targetIdx = getLivingTargetIndex(store.battle.enemies, store.battle.selectedTargetIndex);
    const { tolerance, beatDuration } = computeAttackQteSettings({
      snapshot: this.buildSnapshot(),
      encounterTier: store.battle.encounterTier,
    });
    this.qtePauseTimer = 0;
    this.currentQteBeatDuration = beatDuration;

    store.setBattleState({
      phase: 'PLAYER_QTE',
      ap: Math.min(store.battle.maxAp, store.battle.ap + 1),
      selectedTargetIndex: targetIdx,
      pendingAction: { type: 'attack', label: 'Frappe Runique (+1 Élan)' },
      attackQte: {
        active: true,
        progress: 0,
        targetPos: QTE_DEFAULT_TARGET_POS,
        tolerance,
        beatIndex: 0,
        totalBeats: 1,
        hits: 0,
        perfects: 0,
        resolved: false,
      },
      callout: this.choreo.nextCallout('TEMPS DE FRAPPE !', 'cyan'),
      cameraCue: 'action_closeup',
    });
  }

  public chooseSkill(skillId: string): void {
    const store = useGameStore.getState();
    if (!canChooseMenuAction(store.mode, store.battle.active, store.battle.phase)) return;

    const skill = CHARACTER_CLASSES[store.classId].battleSkills.find((s) => s.id === skillId);
    if (!skill) return;

    const requiredRank = skill.unlockRank ?? 1;
    if (store.rank < requiredRank) {
      this.choreo.playUiClick();
      store.setBattleState({ callout: this.choreo.nextCallout(`RANG ${requiredRank} REQUIS`, 'neutral') });
      return;
    }
    if (store.battle.ap < skill.apCost) {
      this.choreo.playUiClick();
      store.setBattleState({ callout: this.choreo.nextCallout('ÉLAN INSUFFISANT', 'neutral') });
      return;
    }

    this.choreo.playUiClick();
    const targetIdx = getLivingTargetIndex(store.battle.enemies, store.battle.selectedTargetIndex);
    const { tolerance, beatDuration } = computeAttackQteSettings({
      snapshot: this.buildSnapshot(),
      encounterTier: store.battle.encounterTier,
    });
    this.qtePauseTimer = 0;
    this.currentQteBeatDuration = beatDuration;

    store.setBattleState({
      phase: 'PLAYER_QTE',
      ap: Math.max(0, store.battle.ap - skill.apCost),
      selectedTargetIndex: targetIdx,
      pendingAction: { type: 'skill', skillId: skill.id, label: skill.name },
      attackQte: {
        active: true,
        progress: 0,
        targetPos: QTE_DEFAULT_TARGET_POS,
        tolerance,
        beatIndex: 0,
        totalBeats: Math.max(1, skill.qteBeats),
        hits: 0,
        perfects: 0,
        resolved: false,
      },
      callout: this.choreo.nextCallout(skill.name.toUpperCase(), 'gold'),
      cameraCue: 'action_closeup',
    });
  }

  public chooseGuardFocus(): void {
    const store = useGameStore.getState();
    if (!canChooseMenuAction(store.mode, store.battle.active, store.battle.phase)) return;

    this.choreo.startGuardAnimation();
    this.pendingResolution = {
      kind: 'guard',
      targetIndex: store.battle.selectedTargetIndex,
      perfects: 0,
      hits: 0,
      totalBeats: 0,
      isCrit: false,
    };
    this.phaseTimer = BATTLE_TIMINGS.GUARD_ANIM_DURATION;

    const popup = this.choreo.createPopup('+2 ÉLAN · GARDE', 'break', 'hero');
    store.setBattleState({
      phase: 'PLAYER_ANIM',
      ap: Math.min(store.battle.maxAp, store.battle.ap + 2),
      guardActive: true,
      pendingAction: { type: 'guard', label: 'Garde & Focus' },
      attackQte: null,
      callout: this.choreo.nextCallout('GARDE & FOCUS (+2 ÉLAN)', 'cyan'),
      cameraCue: 'hero_shoulder',
      cinematicTitle: null,
      letterboxActive: false,
      floatingPopups: [...store.battle.floatingPopups, popup].slice(-6),
    });
  }

  public chooseLanternHeal(): void {
    const store = useGameStore.getState();
    if (!canChooseMenuAction(store.mode, store.battle.active, store.battle.phase)) return;

    if (store.battle.lanternHealChargesLeft <= 0) {
      this.choreo.playUiClick();
      store.setBattleState({ callout: this.choreo.nextCallout('LANTERNE ÉPUISÉE (0/2)', 'neutral') });
      return;
    }
    if (store.battle.ap < 1) {
      this.choreo.playUiClick();
      store.setBattleState({ callout: this.choreo.nextCallout('ÉLAN INSUFFISANT', 'neutral') });
      return;
    }

    this.choreo.startLanternHealCinematic(store.classId);
    this.pendingResolution = {
      kind: 'lantern_heal',
      targetIndex: store.battle.selectedTargetIndex,
      perfects: 0,
      hits: 1,
      totalBeats: 1,
      isCrit: false,
    };
    this.phaseTimer = BATTLE_TIMINGS.LANTERN_HEAL_DURATION;

    store.setBattleState({
      phase: 'PLAYER_ANIM',
      ap: Math.max(0, store.battle.ap - 1),
      lanternHealChargesLeft: Math.max(0, store.battle.lanternHealChargesLeft - 1),
      pendingAction: { type: 'heal', label: "Lanterne d'Ys" },
      attackQte: null,
      callout: this.choreo.nextCallout("LANTERNE D'YS", 'gold'),
      cameraCue: 'action_closeup',
      cinematicTitle: "LANTERNE D'YS",
      letterboxActive: false,
    });
  }

  public chooseConsumable(id: ConsumableId): void {
    const store = useGameStore.getState();
    if (!canChooseMenuAction(store.mode, store.battle.active, store.battle.phase)) return;

    const def = CONSUMABLES_CATALOG[id];
    if (!def || !def.usableInBattle) return;

    if ((store.consumables[id] ?? 0) <= 0) {
      this.choreo.playUiClick();
      store.setBattleState({ callout: this.choreo.nextCallout('PROVISION ÉPUISÉE', 'neutral') });
      return;
    }
    if (id === 'cidre_ker_ys' && store.hp >= store.maxHp) {
      this.choreo.playUiClick();
      store.setBattleState({ callout: this.choreo.nextCallout('PV DÉJÀ AU MAXIMUM', 'neutral') });
      return;
    }
    if (!store.consumeBattleItem(id)) return;

    const targetIdx = getLivingTargetIndex(store.battle.enemies, store.battle.selectedTargetIndex);
    this.choreo.startConsumableCinematic(id, targetIdx);
    this.pendingResolution = {
      kind: 'consumable',
      consumableId: id,
      targetIndex: targetIdx,
      perfects: 0,
      hits: 1,
      totalBeats: 1,
      isCrit: false,
    };
    this.phaseTimer = BATTLE_TIMINGS.CONSUMABLE_DURATION;

    store.setBattleState({
      phase: 'PLAYER_ANIM',
      pendingAction: { type: 'consumable', consumableId: id, label: def.name },
      attackQte: null,
      callout: this.choreo.nextCallout(def.name.toUpperCase(), 'gold'),
      cameraCue: id === 'sel_iroise' ? 'enemy_focus' : 'action_closeup',
      cinematicTitle: def.name.toUpperCase(),
      letterboxActive: false,
    });
  }

  public triggerAttackQteInput(): void {
    const store = useGameStore.getState();
    const { battle } = store;
    if (!canAcceptAttackQteInput(store.mode, battle.active, battle.phase, battle.attackQte) || !battle.attackQte) {
      return;
    }

    const qte = battle.attackQte;
    const evalResult = evaluateAttackQteHit(qte.progress, qte.targetPos, qte.tolerance);
    let hits = qte.hits;
    let perfects = qte.perfects;
    let callout = this.choreo.nextCallout('MANQUÉ', 'neutral');

    if (evalResult.grade === 'perfect') {
      hits += 1;
      perfects += 1;
      this.choreo.playAttackQteFeedback(true);
      eventBus.emit('BATTLE_QTE_HIT', { perfect: true });
      callout = this.choreo.nextCallout('CRITIQUE RUNIQUE !', 'gold');
    } else if (evalResult.grade === 'good') {
      hits += 1;
      this.choreo.playAttackQteFeedback(false);
      eventBus.emit('BATTLE_QTE_HIT', { perfect: false });
      callout = this.choreo.nextCallout('FRAPPE JUSTE !', 'cyan');
    } else {
      this.choreo.playAttackQteFeedback(false);
      eventBus.emit('BATTLE_QTE_HIT', { perfect: false });
    }

    this.qtePauseTimer = BATTLE_TIMINGS.QTE_RESOLVE_PAUSE;
    store.setBattleState({
      attackQte: { ...qte, hits, perfects, resolved: true },
      callout,
    });
  }

  public triggerDefenseInput(kind: 'dodge' | 'parry'): void {
    this.defense.handleDefenseInput(kind, this.choreo, this.defenseCallbacks);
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
    const targetIdx = getLivingTargetIndex(battle.enemies, battle.selectedTargetIndex);
    const isCrit = perfects > 0;

    if (pending?.type === 'skill') {
      const skill = cls.battleSkills.find((s) => s.id === pending.skillId);
      this.pendingResolution = { kind: 'skill', skill, targetIndex: targetIdx, perfects, hits, totalBeats, isCrit };
      this.phaseTimer = this.choreo.startPlayerActionCinematic({
        kind: 'skill',
        skillId: skill?.id ?? '',
        targetIdx,
        isCrit,
        classId: store.classId,
      });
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

    this.pendingResolution = { kind: 'basic_attack', targetIndex: targetIdx, perfects, hits, totalBeats, isCrit };
    this.phaseTimer = this.choreo.startPlayerActionCinematic({
      kind: 'basic_attack',
      skillId: '',
      targetIdx,
      isCrit,
      classId: store.classId,
    });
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

  private startNextEnemyOrPlayerTurn(startIndex: number): void {
    const store = useGameStore.getState();
    const { battle } = store;

    this.choreo.resetCinematic();
    this.synergyActionPending = null;
    this.defense.clearEnemyChain();

    if (areAllEnemiesDefeated(battle.enemies)) {
      this.enterVictory();
      return;
    }

    const nextIdx = findNextLivingEnemyIndex(battle.enemies, startIndex);
    if (nextIdx === -1) {
      this.beginNextPlayerTurn();
      return;
    }

    this.activeEnemyIndex = nextIdx;
    runtimeState.battle.activeEnemyIndex = nextIdx;
    const enemy = battle.enemies[nextIdx];

    if (enemy.broken) {
      this.skipBrokenEnemy = true;
      this.phaseTimer = BATTLE_TIMINGS.ENEMY_BROKEN_SKIP_DURATION;
      this.choreo.setEnemyAnim(nextIdx, 'stagger', BATTLE_TIMINGS.ENEMY_BROKEN_SKIP_DURATION, true);
      store.setBattleState({
        phase: 'ENEMY_INTRO',
        enemyTelegraph: null,
        callout: this.choreo.nextCallout(`${enemy.name.toUpperCase()} BRISÉ !`, 'gold'),
        cameraCue: 'enemy_focus',
        cinematicTitle: null,
        letterboxActive: false,
      });
      return;
    }

    if (enemy.intentKind === 'chant_bolster' || enemy.intentKind === 'guard_stance') {
      this.skipBrokenEnemy = false;
      this.synergyActionPending = enemy.intentKind;
      this.phaseTimer = BATTLE_TIMINGS.SYNERGY_INTRO_DURATION;
      this.choreo.setEnemyAnim(nextIdx, 'windup', BATTLE_TIMINGS.SYNERGY_INTRO_DURATION, true);
      store.setBattleState({
        phase: 'ENEMY_INTRO',
        enemyTelegraph: null,
        callout: this.choreo.nextCallout(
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
    const intentDef = resolveEnemyIntentDef(
      enemy,
      battle.turnNumber,
      battle.bossPhase,
      battle.encounterKind,
      chainActive,
      battle.waysideSiteId
    );
    const parryableBeats = intentDef.beatKinds.filter((k) => k === 'parryable').length;
    this.defense.prepareEnemyTurn(chainActive, parryableBeats);

    this.skipBrokenEnemy = false;
    this.phaseTimer = BATTLE_TIMINGS.ENEMY_INTRO_DURATION;
    this.choreo.setEnemyAnim(nextIdx, 'windup', BATTLE_TIMINGS.ENEMY_INTRO_DURATION, true);
    store.setBattleState({
      phase: 'ENEMY_INTRO',
      enemyTelegraph: null,
      callout: this.choreo.nextCallout(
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

  private beginNextPlayerTurn(): void {
    const store = useGameStore.getState();
    const { battle } = store;
    const nextTurn = battle.turnNumber + 1;
    const updatedEnemies = planNextTurnEnemyIntents(
      battle.enemies,
      nextTurn,
      battle.bossPhase,
      battle.encounterKind,
      battle.waysideSiteId
    );

    const snapshot = this.buildSnapshot();
    const apRegen = computeTurnApRegen(snapshot);
    const coldUncountered = isColdAfflictionUncountered(snapshot);
    let nextShieldHp = battle.shieldHp;
    const turnPopups: BattleFloatingPopup[] = [];
    let turnCallout = `TOUR ${nextTurn} — À VOUS`;
    let turnTone: 'gold' | 'cyan' | 'crimson' | 'neutral' = 'cyan';

    if (battle.playerAfflictions.includes('brulure_sel')) {
      const dotRes = computeBrulureSelDot(snapshot);
      nextShieldHp = dotRes.remainingShieldHp;
      if (dotRes.dotTotal - dotRes.shieldAbsorbed > 0) {
        if (dotRes.hpDamage > 0) store.damagePlayer(dotRes.hpDamage);
        turnPopups.push(this.choreo.createPopup(`BRÛLURE -${dotRes.dotTotal}`, 'damage', 'hero'));
      } else {
        turnPopups.push(this.choreo.createPopup(`SEL ABSORBÉ (-${dotRes.dotTotal})`, 'break', 'hero'));
      }
      turnCallout = `TOUR ${nextTurn} — BRÛLURE DE SEL (-${dotRes.dotTotal})`;
      turnTone = 'crimson';
    } else if (coldUncountered) {
      turnPopups.push(this.choreo.createPopup('FROID · 0 ÉLAN', 'damage', 'hero'));
      turnCallout = `TOUR ${nextTurn} — FROID DU MARAIS (0 ÉLAN)`;
      turnTone = 'neutral';
    }

    this.choreo.setHeroPose('idle', 0);
    for (let i = 0; i < updatedEnemies.length; i++) {
      if (updatedEnemies[i].alive && !updatedEnemies[i].broken) {
        this.choreo.setEnemyAnim(i, 'idle', undefined, true);
      }
    }

    store.setBattleState({
      phase: 'PLAYER_MENU',
      turnNumber: nextTurn,
      ap: Math.min(battle.maxAp, battle.ap + apRegen),
      shieldHp: nextShieldHp,
      lanternOilBoostTurns: Math.max(0, battle.lanternOilBoostTurns - 1),
      playerMarkedTurns: Math.max(0, battle.playerMarkedTurns - 1),
      guardActive: false,
      enemies: updatedEnemies,
      selectedTargetIndex: getLivingTargetIndex(updatedEnemies, battle.selectedTargetIndex),
      pendingAction: null,
      attackQte: null,
      enemyTelegraph: null,
      callout: this.choreo.nextCallout(turnCallout, turnTone),
      cameraCue: 'hero_shoulder',
      slowMoFactor: 1,
      cinematicTitle: null,
      letterboxActive: false,
      floatingPopups:
        turnPopups.length > 0 ? [...battle.floatingPopups, ...turnPopups].slice(-6) : battle.floatingPopups,
    });
  }

  private enterCounterAttack(enemyIndex: number): void {
    const store = useGameStore.getState();
    this.phaseTimer = BATTLE_TIMINGS.COUNTER_ANIM_DURATION;
    this.choreo.startCounterAttackCinematic(enemyIndex);
    store.setBattleState({
      phase: 'COUNTER_ANIM',
      enemyTelegraph: null,
      callout: this.choreo.nextCallout('CONTRE-ATTAQUE PARFAITE !', 'gold'),
      cameraCue: 'parry_counter',
      slowMoFactor: 0.15,
      cinematicTitle: 'CONTRE-ATTAQUE PARFAITE',
      letterboxActive: true,
    });
  }

  private enterVictory(): void {
    const store = useGameStore.getState();
    const { battle } = store;
    const rewards = computeVictoryRewards({
      encounterKind: battle.encounterKind,
      waysideSiteId: battle.waysideSiteId,
      xp: store.xp,
      rank: store.rank,
      purifiedWaysides: store.purifiedWaysides,
      xpClaimedBounties: store.xpClaimedBounties,
      bossDefeated: store.bossDefeated,
      seaGuardianCleared: store.seaGuardianCleared,
      barrowCleared: store.barrowCleared,
      penHirCleared: store.penHirCleared,
      yeunElezCleared: store.yeunElezCleared,
      rochRuzCleared: store.rochRuzCleared,
      breachCleared: store.breachCleared,
    });

    this.choreo.playVictoryFanfare();
    store.setBattleState({
      phase: 'VICTORY',
      attackQte: null,
      enemyTelegraph: null,
      lastVictoryRewards: {
        xpGained: rewards.xpGained,
        rankedUpFrom: rewards.rankedUpFrom,
        rankedUpTo: rewards.rankedUpTo,
        droppedConsumables: rewards.droppedConsumables,
        firstClear: rewards.firstClear,
        essenceYsGained: rewards.essenceYsGained,
      },
      callout: this.choreo.nextCallout(
        battle.isBossEncounter
          ? "VICTOIRE — LE SONNEUR ENGLOUTI EST BANNI !"
          : rewards.isPenHirSeal
            ? 'VICTOIRE — SCEAU DE PEN-HIR BRISÉ !'
            : battle.encounterKind === 'sea_guardian'
              ? "VICTOIRE — LA VIGIE DES ABYSSES S'EFFONDRE !"
              : rewards.waysideSiteName
                ? `VICTOIRE — ${rewards.waysideSiteName.toUpperCase()} !`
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
    this.choreo.playDefeatState();
    store.setBattleState({
      phase: 'DEFEAT',
      attackQte: null,
      enemyTelegraph: null,
      callout: this.choreo.nextCallout('LE VOILE VOUS SUBMERGE...', 'crimson'),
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
        this.choreo.resetCinematic();
      }
      return;
    }

    if (!this.wasBattleActive) {
      this.wasBattleActive = true;
      this.resetInternalState();
    }

    const dt = Math.min(rawDt, 0.05);
    const filteredPopups = this.choreo.tickPopupTimers(dt, battle.floatingPopups);
    if (filteredPopups) store.setBattleState({ floatingPopups: filteredPopups });
    this.choreo.tickRuntimeTimers(dt, battle.phase);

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
            selectedTargetIndex: getLivingTargetIndex(activeBattle.enemies, activeBattle.selectedTargetIndex),
            callout: this.choreo.nextCallout(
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
      case 'DEFEAT':
        break;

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
                  targetPos: computeNextAttackQteTargetPos(qte.beatIndex),
                  resolved: false,
                },
              });
            } else {
              this.beginPlayerCinematic();
            }
          }
          break;
        }
        const nextProgress = Math.min(1, qte.progress + dt / Math.max(0.4, this.currentQteBeatDuration));
        if (nextProgress >= 1) {
          this.choreo.playAttackQteFeedback(false);
          eventBus.emit('BATTLE_QTE_HIT', { perfect: false });
          this.qtePauseTimer = BATTLE_TIMINGS.QTE_RESOLVE_PAUSE;
          store.setBattleState({
            attackQte: { ...qte, progress: 1, resolved: true },
            callout: this.choreo.nextCallout('TEMPS ÉCOULÉ', 'neutral'),
          });
        } else {
          store.setBattleState({ attackQte: { ...qte, progress: nextProgress } });
        }
        break;
      }

      case 'PLAYER_ANIM': {
        const res = this.pendingResolution;
        let finished = false;
        if (!res || res.kind === 'guard') {
          this.phaseTimer -= dt;
          finished = this.phaseTimer <= 0;
        } else {
          const step = this.choreo.stepPlayerCinematic(
            dt,
            res.kind,
            res.targetIndex,
            activeBattle.enemies.length,
            () =>
              resolvePlayerImpact({
                res,
                snapshot: this.buildSnapshot(),
                choreo: this.choreo,
                onGraniteShieldActivated: () => {
                  this.counterBonusActive = true;
                },
              })
          );
          if (!step.inHitStop) {
            const storeBattle = useGameStore.getState().battle;
            if (Math.abs(step.timeScale - storeBattle.slowMoFactor) > 0.05) {
              useGameStore.getState().setBattleState({ slowMoFactor: step.timeScale });
            }
          }
          finished = step.finished;
        }

        if (finished) {
          this.choreo.resetCinematic();
          this.pendingResolution = null;
          this.choreo.setHeroPose('idle', 0);
          store.setBattleState({ cinematicTitle: null, letterboxActive: false, slowMoFactor: 1 });
          if (areAllEnemiesDefeated(useGameStore.getState().battle.enemies)) {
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
            this.choreo.setEnemyAnim(idx, 'idle', undefined, true);
            store.setBattleState({ enemies: recovered });
            this.startNextEnemyOrPlayerTurn(idx + 1);
          } else if (this.synergyActionPending) {
            const pendingKind = this.synergyActionPending;
            this.synergyActionPending = null;
            resolveEnemySynergyAction(this.activeEnemyIndex, pendingKind, this.choreo);
            this.startNextEnemyOrPlayerTurn(this.activeEnemyIndex + 1);
          } else {
            this.defense.startTelegraphBeat(
              this.activeEnemyIndex,
              0,
              0,
              this.choreo,
              this.defenseCallbacks
            );
          }
        }
        break;
      }

      case 'ENEMY_TELEGRAPH':
        this.defense.tickTelegraph(
          dt,
          this.activeEnemyIndex,
          this.choreo,
          this.defenseCallbacks
        );
        break;

      case 'COUNTER_ANIM': {
        const step = this.choreo.stepCounterCinematic(
          dt,
          this.activeEnemyIndex,
          activeBattle.enemies.length,
          () => {
            const snap = this.buildSnapshot({ counterBonusActive: this.counterBonusActive });
            this.counterBonusActive = false;
            resolveCounterImpact({
              activeEnemyIndex: this.activeEnemyIndex,
              snapshot: snap,
              choreo: this.choreo,
            });
          }
        );
        if (step.inHitStop) break;
        if (Math.abs(step.timeScale - activeBattle.slowMoFactor) > 0.04) {
          store.setBattleState({ slowMoFactor: step.timeScale });
        }
        if (step.finished) {
          this.choreo.resetCinematic();
          this.choreo.setHeroPose('idle', 0);
          store.setBattleState({ slowMoFactor: 1, cinematicTitle: null, letterboxActive: false });
          if (areAllEnemiesDefeated(useGameStore.getState().battle.enemies)) {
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
  const resolvedSiteId = waysideSiteId ?? (arg === 'pen_hir' ? 'pen_hir_seal' : undefined);
  useGameStore.getState().startBattle(arg, resolvedSiteId);
}

export const battleController = new BattleController();

export {
  GARDE_CAIRN_INTENTS,
  HURLEUR_INTENTS,
  LAME_BRUME_INTENTS,
  PEN_HIR_INTENT_POOLS,
  ROCH_RUZ_INTENT_POOLS,
  YEUN_ELEZ_INTENT_POOLS,
};
export type { BattleCinematicKind, BattleCinematicSubPhase, EnemyIntentDef };
