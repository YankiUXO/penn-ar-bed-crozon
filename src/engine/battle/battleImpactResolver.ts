import { BattleSkillDef, CHARACTER_CLASSES } from '../../config/classes';
import {
  COMBAT_DOMAINS,
  COMBAT_STATUS_META,
  type CombatDomainId,
  type CombatStatusId,
  type CombatVfxId,
  ENEMY_DOMAIN_PROFILES,
  getSlashVfxForDomain,
} from '../../config/combatDomains';
import {
  type HeroCombatSnapshot,
  hasSnapshotRelic,
} from '../../config/combatSnapshot';
import type { ConsumableId } from '../../config/consumables';
import type { AfflictionId } from '../../config/relics';
import {
  SHIP_ACTIONS,
  type ShipActionId,
  getShipActionStats,
} from '../../config/shipActions';
import { eventBus } from '../../state/eventBus';
import {
  type BattleEnemyIntentKind,
  type BattleEnemyState,
  type BattleFloatingPopup,
  runtimeState,
  useGameStore,
} from '../../state/gameStore';
import { BattleChoreographer, enemyPopupTarget } from './battleChoreographer';
import {
  ECHO_SAINT_MICHEL_BOSS_BREAK,
  MENHIR_BREAK_SHOCKWAVE_DAMAGE,
  applyStatusToList,
  canPostureInterruptCyan,
  computeBasicAttackRaw,
  computeCidreHealAmount,
  computeCounterAttack,
  computeGraniteShieldGain,
  computeLanternHealAmount,
  computeScaledBreakToEnemy,
  computeScaledDamageToEnemy,
  computeSkillBasePower,
  computeSkillExtraTargetMultiplier,
  computeSkillRawBreak,
  computeSoothingBalladEffect,
  computeThresholdHarvestSiphon,
  getBardeSkillMasteryBonus,
  getVeilMarkBonus,
  removeStatusFromList,
  resolveSnapshotPosture,
} from './battleMath';
import { getLivingTargetIndex } from './battleStateMachine';
import {
  BOSS_PHASE2_INTENTS,
  clearGuardLinksFor,
  createBossPhaseTwoReinforcement,
  findBossPhaseTwoTriggerIndex,
  getBossPhaseTwoEnvironmentShift,
  getChargedSpellForEnemy,
  pickGuardTargetIndex,
  pickHealTargetIndex,
  pickHurleurAffliction,
  resolveGuardedTargetIndex,
} from './enemyAi';

// ============================================================================
// BATTLE IMPACT RESOLVER
// Applies player action impacts (basic, skill, consumable, ship action, counter),
// 5 Breton domains, elemental reactions, statuses, Cyan interrupts, Menhir break
// shockwaves, Boss Phase 2 transitions, and enemy synergy actions.
// ============================================================================

export interface PendingPlayerResolution {
  kind:
    | 'basic_attack'
    | 'skill'
    | 'lantern_heal'
    | 'guard'
    | 'consumable'
    | 'ship_action';
  skill?: BattleSkillDef;
  consumableId?: ConsumableId;
  shipActionId?: ShipActionId;
  targetIndex: number;
  perfects: number;
  hits: number;
  totalBeats: number;
  isCrit: boolean;
}

function addDiscoveredWeakness(
  enemy: BattleEnemyState,
  domain: CombatDomainId
): void {
  const existing = enemy.discoveredWeaknesses ?? [];
  if (!existing.includes(domain)) {
    enemy.discoveredWeaknesses = [...existing, domain];
  }
}

function revealAllEnemyWeaknesses(enemy: BattleEnemyState): void {
  if (!enemy.archetypeId) return;
  const profile = ENEMY_DOMAIN_PROFILES[enemy.archetypeId];
  if (!profile) return;
  const merged = new Set<CombatDomainId>(enemy.discoveredWeaknesses ?? []);
  for (const w of profile.weak) merged.add(w);
  enemy.discoveredWeaknesses = Array.from(merged);
}

export function applyMenhirBreakShockwave(
  snapshot: HeroCombatSnapshot,
  enemies: BattleEnemyState[],
  popups: BattleFloatingPopup[],
  choreo: BattleChoreographer
): boolean {
  if (!hasSnapshotRelic(snapshot, 'eclat_menhir')) return false;

  let hitAny = false;
  for (let i = 0; i < enemies.length; i++) {
    const target = enemies[i];
    if (!target.alive) continue;
    hitAny = true;
    if (target.armorActive && target.armorKind === 'carapace_quartz') {
      target.armorActive = false;
      popups.push(
        choreo.createPopup('CARAPACE FENDUE !', 'break', enemyPopupTarget(i))
      );
    }
    let dmgRemaining = MENHIR_BREAK_SHOCKWAVE_DAMAGE;
    if (target.shieldHp > 0) {
      const absorbed = Math.min(target.shieldHp, dmgRemaining);
      target.shieldHp -= absorbed;
      dmgRemaining -= absorbed;
    }
    target.hp = Math.max(0, target.hp - dmgRemaining);
    target.hitFlash = Math.max(target.hitFlash, 0.35);
    popups.push(
      choreo.createPopup(
        `ÉCLAT DU MENHIR -${MENHIR_BREAK_SHOCKWAVE_DAMAGE}`,
        'break',
        enemyPopupTarget(i)
      )
    );
    if (target.hp <= 0) {
      target.alive = false;
      target.broken = false;
      target.shieldHp = 0;
      target.interruptible = false;
      target.chargingSpellTurns = 0;
      target.chargingSpellName = null;
      clearGuardLinksFor(enemies, target.id);
      choreo.setEnemyAnim(i, 'dead', 1.25, false);
      const remaining = enemies.filter((e) => e.alive).length;
      eventBus.emit('WRAITH_BANISHED', { wraithId: target.id, remaining });
    }
  }

  if (hitAny) choreo.playMenhirShockwaveFx();
  return hitAny;
}

export function checkAndTriggerBossPhaseTwo(
  snapshot: HeroCombatSnapshot,
  enemies: BattleEnemyState[],
  popups: BattleFloatingPopup[],
  choreo: BattleChoreographer
): boolean {
  const store = useGameStore.getState();
  const { battle } = store;
  const bossIdx = findBossPhaseTwoTriggerIndex(
    battle.isBossEncounter,
    battle.bossPhase,
    enemies
  );
  if (bossIdx === -1) return false;

  const boss = enemies[bossIdx];
  const p2Intent = BOSS_PHASE2_INTENTS[0];
  boss.intentName = p2Intent.name;
  boss.intentKind = 'attack';
  boss.intentBeats = p2Intent.beats;
  boss.damagePerBeat = p2Intent.damage;
  boss.armorKind = 'voile_airain';

  const hasEcho = hasSnapshotRelic(snapshot, 'echo_saint_michel');
  if (hasEcho) {
    boss.armorActive = false;
    boss.shieldHp = 0;
    boss.breakGauge = Math.min(
      boss.maxBreak,
      boss.breakGauge + ECHO_SAINT_MICHEL_BOSS_BREAK
    );
    if (boss.breakGauge >= boss.maxBreak) {
      boss.broken = true;
      choreo.setEnemyAnim(bossIdx, 'stagger', 1.4, false);
      popups.push(
        choreo.createPopup(
          `ÉCHO BRISÉ · +${ECHO_SAINT_MICHEL_BOSS_BREAK} BRISURE !`,
          'break',
          enemyPopupTarget(bossIdx)
        )
      );
    } else {
      choreo.setEnemyAnim(bossIdx, 'roar', 1.6, false);
      popups.push(
        choreo.createPopup(
          `VOILE D'AIRAIN BRISÉ · +${ECHO_SAINT_MICHEL_BOSS_BREAK}`,
          'break',
          enemyPopupTarget(bossIdx)
        )
      );
    }
  } else {
    boss.armorActive = true;
    choreo.setEnemyAnim(bossIdx, 'roar', 1.6, false);
    popups.push(
      choreo.createPopup("VOILE D'AIRAIN ACTIF", 'crit', enemyPopupTarget(bossIdx))
    );
  }

  let summonedReinforcement = battle.bossReinforcementSummoned;
  if (!summonedReinforcement && enemies.length < 3) {
    const slotIdx = enemies.length;
    const reinforcement = createBossPhaseTwoReinforcement(
      slotIdx,
      store.difficulty
    );
    enemies.push(reinforcement);
    choreo.spawnBossReinforcementWraith(reinforcement, slotIdx, enemies.length);
    summonedReinforcement = true;
    popups.push(
      choreo.createPopup('ÉCHO DU GLAS SURGIT !', 'crit', enemyPopupTarget(slotIdx))
    );
  }

  // Arena / weather shift on Boss Phase 2
  const envShift = getBossPhaseTwoEnvironmentShift(battle.plateId);
  runtimeState.atmosphere.targetWeatherId = envShift.weatherId;
  runtimeState.atmosphere.weatherBlend = 0;
  runtimeState.atmosphere.lightningFlash = 1.0;
  if (battle.plateId === 'sea_battle') {
    runtimeState.battle.seaSprayIntensity = envShift.sprayIntensity;
  }

  choreo.playBossPhaseTwoFx(bossIdx, hasEcho);
  popups.push(
    choreo.createPopup("PHASE II · LE GLAS D'YS", 'crit', enemyPopupTarget(bossIdx))
  );

  store.setBattleState({
    bossPhase: 2,
    bossReinforcementSummoned: summonedReinforcement,
    callout: choreo.nextCallout(
      hasEcho
        ? "PHASE II — L'ÉCHO DE SAINT-MICHEL BRISE LE VOILE !"
        : envShift.ambientCallout,
      hasEcho ? 'gold' : 'crimson'
    ),
  });
  eventBus.emit('BOSS_PHASE_TWO', undefined);
  return true;
}

export function resolvePlayerImpact(params: {
  res: PendingPlayerResolution;
  snapshot: HeroCombatSnapshot;
  choreo: BattleChoreographer;
  onGraniteShieldActivated: () => void;
}): void {
  const { res, snapshot, choreo, onGraniteShieldActivated } = params;
  if (res.kind === 'guard') return;

  const store = useGameStore.getState();
  const { battle } = store;
  const cls = CHARACTER_CLASSES[store.classId];
  const activePosture = resolveSnapshotPosture(snapshot);

  if (res.kind === 'lantern_heal') {
    const healAmount = computeLanternHealAmount(snapshot);
    store.healPlayer(healAmount);
    choreo.playLanternHealFx();
    const popup = choreo.createPopup(`+${healAmount} PV`, 'heal', 'hero');
    store.setBattleState({
      callout: choreo.nextCallout(`LANTERNE D'YS (+${healAmount} PV)`, 'gold'),
      floatingPopups: [...battle.floatingPopups, popup].slice(-6),
    });
    return;
  }

  const enemies = battle.enemies.map((e) => ({
    ...e,
    statuses: e.statuses ? e.statuses.map((s) => ({ ...s })) : [],
    discoveredWeaknesses: e.discoveredWeaknesses
      ? [...e.discoveredWeaknesses]
      : [],
  }));
  const targetIdx = getLivingTargetIndex(enemies, res.targetIndex);
  const newPopups: BattleFloatingPopup[] = [];

  let nextShieldHp = battle.shieldHp;
  let nextAp = battle.ap;
  let nextAfflictions: AfflictionId[] = [...battle.playerAfflictions];
  let nextOilTurns = battle.lanternOilBoostTurns;
  let nextPlayerMarkedTurns = battle.playerMarkedTurns;
  let nextSeaFogActive = battle.seaFogActive;
  let nextHelmEvasionActive = battle.helmEvasionActive;
  let nextReactionLabel: string | null = battle.lastReactionLabel;
  let calloutText = '';
  let calloutTone: 'gold' | 'cyan' | 'crimson' | 'neutral' = 'cyan';
  let anyBroke = false;

  const seaFogPenalty =
    battle.plateId === 'sea_battle' &&
    battle.seaFogActive &&
    res.shipActionId !== 'fanal_antivoile'
      ? 0.88
      : 1.0;

  const resolveGuardedTarget = (idx: number) => {
    const guarded = resolveGuardedTargetIndex(enemies, idx);
    if (guarded.staleGuardOnOriginal && enemies[idx]) {
      enemies[idx].guardedById = null;
    }
    if (guarded.interceptedBy) {
      newPopups.push(
        choreo.createPopup(
          'INTERCEPTION !',
          'break',
          enemyPopupTarget(guarded.idx)
        )
      );
    }
    return guarded;
  };

  const applyBreakToEnemy = (
    idx: number,
    breakGain: number,
    stripArmorKind?: 'carapace_quartz' | 'voile_airain' | 'any',
    domain?: CombatDomainId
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
      newPopups.push(choreo.createPopup(label, 'break', pTarget));
    }

    const brk = computeScaledBreakToEnemy(
      snapshot,
      target,
      breakGain,
      1.0,
      domain
    );
    if (brk.finalBreak <= 0) return false;

    target.breakGauge = brk.nextBreakGauge;
    if (brk.willBreak) {
      target.broken = true;
      target.interruptible = false;
      target.chargingSpellTurns = 0;
      target.chargingSpellName = null;
      anyBroke = true;
      if (target.armorActive) {
        target.armorActive = false;
        newPopups.push(choreo.createPopup('ARMURE BRISÉE !', 'break', pTarget));
      }
      if (target.shieldHp > 0) {
        target.shieldHp = 0;
        newPopups.push(choreo.createPopup('ÉGIDE BRISÉE !', 'break', pTarget));
      }
      if (target.guardingAllyId) {
        clearGuardLinksFor(enemies, target.id);
        newPopups.push(choreo.createPopup('GARDE ROMPUE !', 'break', pTarget));
      }
      nextAp = Math.min(battle.maxAp, nextAp + 1);
      choreo.setEnemyAnim(idx, 'stagger', 0.85, true);
      choreo.triggerImpactFrame(0.09, 0.14, true, 'gold');
      newPopups.push(choreo.createPopup('BRISURE ! +1 PA', 'break', pTarget));
      return true;
    }
    return false;
  };

  const applyDamageToEnemy = (
    idx: number,
    rawDmg: number,
    breakGain: number,
    isCritHit: boolean,
    opts?: {
      domain?: CombatDomainId;
      isSkill?: boolean;
      statusToApply?: CombatStatusId;
      statusTurns?: number;
      ignoreReaction?: boolean;
      canInterruptCyan?: boolean;
      stripArmorKind?: 'carapace_quartz' | 'voile_airain' | 'any';
    }
  ): number => {
    const target = enemies[idx];
    if (!target || !target.alive) return 0;

    const domain = opts?.domain;
    const dmgRes = computeScaledDamageToEnemy(
      snapshot,
      target,
      rawDmg * seaFogPenalty,
      isCritHit,
      {
        domain,
        isSkill: opts?.isSkill,
        ignoreReaction: opts?.ignoreReaction,
      }
    );

    const pTarget = enemyPopupTarget(idx);

    // Discover domain weakness automatically on hit
    if (domain && dmgRes.domainAffinity === 'weak') {
      addDiscoveredWeakness(target, domain);
    }

    if (dmgRes.consumedVeilMark) {
      target.markedByVeil = false;
      target.statuses = removeStatusFromList(target.statuses, 'marque_annwn');
    }

    // Handle triggered Breton elemental reaction
    if (dmgRes.reaction) {
      const reaction = dmgRes.reaction;
      target.statuses = removeStatusFromList(
        target.statuses,
        reaction.consumeStatus
      );
      if (reaction.consumeStatus === 'marque_annwn') {
        target.markedByVeil = false;
      }
      nextReactionLabel = reaction.label;
      choreo.triggerReactionEffect(reaction, idx);
      newPopups.push(
        choreo.createPopup(reaction.calloutText, 'reaction', pTarget)
      );

      if (reaction.healHeroPct > 0) {
        const healAmt = Math.max(
          4,
          Math.round(snapshot.maxHp * reaction.healHeroPct)
        );
        store.healPlayer(healAmt);
        newPopups.push(
          choreo.createPopup(`+${healAmt} PV · PURIFICATION`, 'heal', 'hero')
        );
      }

      if (reaction.aoeSplashRatio > 0) {
        const splashDmg = Math.max(
          1,
          Math.round(dmgRes.finalDamage * reaction.aoeSplashRatio)
        );
        const splashBreak = Math.round(reaction.bonusBreak * 0.5);
        for (let j = 0; j < enemies.length; j++) {
          if (j === idx || !enemies[j].alive) continue;
          applyDamageToEnemy(j, splashDmg, splashBreak, false, {
            domain,
            ignoreReaction: true,
          });
        }
      }
    }

    // Apply damage & shields
    target.shieldHp = dmgRes.remainingShieldHp;
    if (dmgRes.shieldBroken) {
      newPopups.push(choreo.createPopup('ÉGIDE BRISÉE !', 'break', pTarget));
    }
    target.hp = Math.max(0, target.hp - dmgRes.hpDamage);
    target.hitFlash = 0.42;

    const affinitySuffix =
      dmgRes.domainAffinity === 'weak'
        ? ' FAIBLE !'
        : dmgRes.domainAffinity === 'resist'
          ? ' (RÉSISTÉ)'
          : '';

    newPopups.push(
      choreo.createPopup(
        dmgRes.domainAffinity === 'immune'
          ? 'IMMUNITÉ !'
          : dmgRes.hpDamage <= 0
            ? `ÉGIDE -${dmgRes.finalDamage}`
            : isCritHit
              ? `-${dmgRes.finalDamage} CRITIQUE !${affinitySuffix}`
              : `-${dmgRes.finalDamage}${affinitySuffix}`,
        dmgRes.domainAffinity === 'immune'
          ? 'status'
          : dmgRes.hpDamage <= 0
            ? 'break'
            : isCritHit || dmgRes.domainAffinity === 'weak'
              ? 'crit'
              : 'damage',
        pTarget
      )
    );

    if (target.hp <= 0) {
      target.alive = false;
      target.broken = false;
      target.armorActive = false;
      target.shieldHp = 0;
      target.interruptible = false;
      target.chargingSpellTurns = 0;
      target.chargingSpellName = null;
      clearGuardLinksFor(enemies, target.id);
      choreo.setEnemyAnim(idx, 'dead', 0.75, true);
      eventBus.emit('WRAITH_BANISHED', {
        wraithId: target.id,
        remaining: enemies.filter((e) => e.alive).length,
      });
    } else {
      // Player-turn Cyan spell interruption via runic skill or Cyan-capable posture
      let bonusInterruptBreak = 0;
      const isChannelingCyan =
        Boolean(target.interruptible) || (target.chargingSpellTurns ?? 0) > 0;
      if (opts?.canInterruptCyan && isChannelingCyan) {
        const spellName =
          target.chargingSpellName ?? target.intentName ?? 'Incantation';
        target.interruptible = false;
        target.chargingSpellTurns = 0;
        target.chargingSpellName = null;
        bonusInterruptBreak = 45;
        nextAp = Math.min(battle.maxAp, nextAp + 1);
        choreo.triggerCyanInterruptSuccess(idx, spellName);
        newPopups.push(
          choreo.createPopup('RUPTURE CYAN ! +1 PA', 'interrupt', pTarget)
        );
      }

      const brokeNow = applyBreakToEnemy(
        idx,
        breakGain + dmgRes.extraBreakFromMark + bonusInterruptBreak,
        opts?.stripArmorKind,
        domain
      );
      if (!brokeNow && !target.broken) {
        choreo.setEnemyAnim(idx, 'hurt', 0.35, true);
      }

      // Apply combat status after damage (so new mark doesn't self-consume)
      if (opts?.statusToApply && dmgRes.domainAffinity !== 'immune') {
        const statusTurns =
          (opts.statusTurns ?? 2) +
          (activePosture?.id === 'dissonance_ys' ? 1 : 0);
        target.statuses = applyStatusToList(
          target.statuses,
          opts.statusToApply,
          statusTurns,
          domain
        );
        if (opts.statusToApply === 'marque_annwn') {
          target.markedByVeil = true;
        }
        const meta = COMBAT_STATUS_META[opts.statusToApply];
        if (meta) {
          newPopups.push(
            choreo.createPopup(meta.label.toUpperCase(), 'status', pTarget)
          );
        }
      }
    }
    return dmgRes.finalDamage;
  };

  // ---- 1. Ship Actions (Phase 1.2) ----
  if (res.kind === 'ship_action' && res.shipActionId) {
    const actionId = res.shipActionId;
    const def = SHIP_ACTIONS[actionId];
    const stats = getShipActionStats(actionId, store.havreUpgrades);
    store.setShipActionCooldown(actionId, stats.cooldown);
    choreo.triggerShipActionChoreography(actionId, targetIdx);

    if (actionId === 'harpon_proue') {
      const resolved = resolveGuardedTarget(targetIdx);
      const dealt = applyDamageToEnemy(
        resolved.idx,
        stats.damage,
        stats.breakPower,
        true,
        {
          domain: def.domain,
          isSkill: true,
          statusToApply: 'fissure',
          canInterruptCyan: true,
          stripArmorKind: 'carapace_quartz',
        }
      );
      calloutText = anyBroke
        ? `HARPON DE PROUE — POSTURE BRISÉE ! (-${dealt} PV)`
        : `HARPON DE PROUE ! (-${dealt} PV · FISSURÉ)`;
      calloutTone = 'gold';
    } else if (actionId === 'fanal_antivoile') {
      nextSeaFogActive = false;
      let totalDealt = 0;
      for (let i = 0; i < enemies.length; i++) {
        if (!enemies[i].alive) continue;
        revealAllEnemyWeaknesses(enemies[i]);
        totalDealt += applyDamageToEnemy(
          i,
          stats.damage,
          stats.breakPower,
          false,
          {
            domain: def.domain,
            isSkill: true,
            statusToApply: 'brulure_foyer',
            canInterruptCyan: true,
          }
        );
      }
      newPopups.push(
        choreo.createPopup('BRUME DISSIPÉE · FAIBLESSES !', 'ship', 'hero')
      );
      calloutText = `FANAL ANTI-VOILE ! (${totalDealt} DÉGÂTS · FAIBLESSES RÉVÉLÉES)`;
      calloutTone = 'gold';
    } else if (actionId === 'manoeuvre_barre') {
      nextHelmEvasionActive = true;
      nextShieldHp += stats.shieldGain;
      if (stats.apBonus > 0) {
        nextAp = Math.min(battle.maxAp, nextAp + stats.apBonus);
      }
      newPopups.push(
        choreo.createPopup(
          stats.apBonus > 0
            ? `BARRE · +${stats.shieldGain} ÉGIDE · +${stats.apBonus} PA`
            : `BARRE · +${stats.shieldGain} ÉGIDE`,
          'ship',
          'hero'
        )
      );
      calloutText =
        'MANŒUVRE DE BARRE — PROCHAINE ATTAQUE ESQUIVÉE !';
      calloutTone = 'cyan';
    } else if (actionId === 'joute_pont') {
      const handledByPhase3 = store.requestDeckJoust();
      if (handledByPhase3) {
        const latest = useGameStore.getState();
        if (!latest.battle.active || latest.mode !== 'BATTLE_25D') {
          return;
        }
        calloutText = 'JOUTE DE PONT ENGAGÉE !';
        calloutTone = 'gold';
      } else {
        if (stats.apBonus > 0) {
          nextAp = Math.min(battle.maxAp, nextAp + stats.apBonus);
        }
        for (let i = 0; i < enemies.length; i++) {
          if (!enemies[i].alive) continue;
          revealAllEnemyWeaknesses(enemies[i]);
          enemies[i].statuses = applyStatusToList(
            enemies[i].statuses,
            'effroi',
            2,
            'voile'
          );
          applyBreakToEnemy(i, stats.breakPower, undefined, 'voile');
          newPopups.push(
            choreo.createPopup('MORAL ÉBRANLÉ · EFFROI', 'ship', enemyPopupTarget(i))
          );
        }
        calloutText = anyBroke
          ? 'JOUTE DE PONT — MORAL & POSTURE BRISÉS !'
          : 'JOUTE DE PONT — EFFROI & FAIBLESSES RÉVÉLÉES !';
        calloutTone = 'gold';
      }
    }
  } else if (res.kind === 'consumable' && res.consumableId) {
    // ---- 2. Consumables ----
    const id = res.consumableId;
    if (id === 'cidre_ker_ys') {
      const healAmt = computeCidreHealAmount(snapshot);
      store.healPlayer(healAmt);
      choreo.triggerSpellVfxAtHero('#e5a93c', 0.95);
      newPopups.push(choreo.createPopup(`+${healAmt} PV`, 'heal', 'hero'));
      calloutText = `CIDRE DE KER-YS (+${healAmt} PV)`;
      calloutTone = 'gold';
    } else if (id === 'baume_tourbe') {
      const cleansed = nextAfflictions.length > 0 || nextPlayerMarkedTurns > 0;
      nextAfflictions = [];
      nextPlayerMarkedTurns = 0;
      nextShieldHp += 30;
      choreo.triggerSpellVfxAtHero('#4ec9a0', 0.95);
      newPopups.push(
        choreo.createPopup(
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
      choreo.triggerSpellVfxAtHero('#68d8f8', 0.95);
      newPopups.push(
        choreo.createPopup('+2 ÉLAN · FOCUS', 'break', 'hero')
      );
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
            choreo.createPopup('ÉGIDE DISSIPÉE !', 'break', enemyPopupTarget(i))
          );
        }
        enemies[i].statuses = applyStatusToList(
          enemies[i].statuses,
          'trempe',
          2,
          'ecume'
        );
        applyBreakToEnemy(
          i,
          brk,
          isPrimary ? 'any' : 'carapace_quartz',
          'ecume'
        );
        enemies[i].hitFlash = 0.42;
        if (!enemies[i].broken) choreo.setEnemyAnim(i, 'hurt', 0.55, false);
        newPopups.push(
          choreo.createPopup(
            `SEL · +${Math.round(brk * snapshot.rankAtkMultiplier)} BRISURE`,
            'break',
            enemyPopupTarget(i)
          )
        );
      }
      choreo.playSelIroiseImpact(targetIdx);
      calloutText = anyBroke
        ? "SEL D'IROISE — ARMURE & POSTURE BRISÉES !"
        : "SEL D'IROISE — ARMURES DISSIPÉES & TREMPÉ !";
      calloutTone = 'gold';
    }
  } else if (res.kind === 'basic_attack') {
    // ---- 3. Basic Attack ----
    const isPerfect = res.perfects > 0;
    const isGood = res.hits > 0;
    const attackDomain: CombatDomainId =
      activePosture?.domain ?? cls.basicAttackDomain;
    const domainColor = COMBAT_DOMAINS[attackDomain].colorHex;
    const { rawDamage, rawBreak } = computeBasicAttackRaw(
      snapshot,
      isPerfect,
      isGood
    );
    const resolved = resolveGuardedTarget(targetIdx);
    const dealt = applyDamageToEnemy(resolved.idx, rawDamage, rawBreak, isPerfect, {
      domain: attackDomain,
      isSkill: false,
      statusToApply: isPerfect ? COMBAT_DOMAINS[attackDomain].defaultStatus : undefined,
      statusTurns: 2,
      canInterruptCyan: isPerfect && canPostureInterruptCyan(snapshot),
    });

    if (isPerfect && activePosture?.basicAttackApBonus) {
      nextAp = Math.min(battle.maxAp, nextAp + activePosture.basicAttackApBonus);
      newPopups.push(
        choreo.createPopup(
          `+${activePosture.basicAttackApBonus} ÉLAN · ${activePosture.shortName.toUpperCase()}`,
          'break',
          'hero'
        )
      );
    }

    choreo.playBasicAttackImpact(resolved.idx, isPerfect, domainColor);
    choreo.triggerDomainImpact(
      attackDomain,
      resolved.idx,
      getSlashVfxForDomain(attackDomain),
      isPerfect,
      false
    );

    calloutText = resolved.interceptedBy
      ? `${resolved.interceptedBy.toUpperCase()} INTERCEPTE ! (-${dealt} PV)`
      : anyBroke
        ? `POSTURE BRISÉE ! (-${dealt} PV)`
        : isPerfect
          ? `CRITIQUE ${COMBAT_DOMAINS[attackDomain].name.toUpperCase()} ! (-${dealt} PV)`
          : `FRAPPE ${COMBAT_DOMAINS[attackDomain].name.toUpperCase()} (-${dealt} PV)`;
    calloutTone =
      anyBroke || isPerfect || resolved.interceptedBy ? 'gold' : 'cyan';
  } else if (res.kind === 'skill' && res.skill) {
    // ---- 4. Class Skills ----
    const skill = res.skill;
    const { perfects, hits, totalBeats } = res;
    const { basePower } = computeSkillBasePower(
      snapshot,
      skill,
      perfects,
      hits,
      totalBeats
    );
    const skillBreakGain = computeSkillRawBreak(
      snapshot,
      skill,
      perfects,
      totalBeats
    );
    const skillDomain = skill.domain;
    const skillColor = COMBAT_DOMAINS[skillDomain].colorHex;
    const canInterrupt =
      Boolean(skill.canInterruptCyan) || canPostureInterruptCyan(snapshot);

    if (skill.effect === 'granite_shield') {
      const shieldGain = computeGraniteShieldGain(perfects, snapshot.postureId);
      nextShieldHp += shieldGain;
      onGraniteShieldActivated();
      choreo.playSelfSkillFx(store.classId, skillColor, false, true);
      choreo.emitVfx({
        vfxId: skill.vfxTag,
        domain: skillDomain,
        target: 'hero',
        colorHex: skillColor,
        intensity: 1.25,
      });
      newPopups.push(choreo.createPopup(`+${shieldGain} ÉGIDE`, 'break', 'hero'));
      calloutText = `ÉGIDE DE GRANIT (+${shieldGain} BOUCLIER)`;
      calloutTone = 'gold';
    } else if (skill.effect === 'soothing_ballad') {
      const ballad = computeSoothingBalladEffect(snapshot, perfects);
      store.healPlayer(ballad.healAmount);
      nextAp = Math.min(battle.maxAp, nextAp + ballad.apGain);
      choreo.playSelfSkillFx(store.classId, skillColor, true, false);
      choreo.emitVfx({
        vfxId: skill.vfxTag,
        domain: skillDomain,
        target: 'hero',
        colorHex: skillColor,
        intensity: 1.2,
      });
      newPopups.push(
        choreo.createPopup(`+${ballad.healAmount} PV`, 'heal', 'hero')
      );
      newPopups.push(
        choreo.createPopup(`+${ballad.apGain} ÉLAN`, 'break', 'hero')
      );
      calloutText = `CHANT D'APAISEMENT (+${ballad.healAmount} PV, +${ballad.apGain} ÉLAN)`;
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
        newPopups.push(choreo.createPopup('PURIFIÉ · +14', 'heal', 'hero'));
      }
      for (let i = 0; i < enemies.length; i++) {
        if (!enemies[i].alive) continue;
        totalDealt += applyDamageToEnemy(
          i,
          basePower,
          skillBreakGain,
          perfects > 0,
          {
            domain: skillDomain,
            isSkill: true,
            statusToApply: skill.statusToApply,
            canInterruptCyan: canInterrupt,
            stripArmorKind:
              skill.effect === 'alignment_quake' ? 'carapace_quartz' : undefined,
          }
        );
      }
      choreo.playSkillAoEImpact(
        targetIdx,
        perfects > 0,
        store.classId,
        skillColor
      );
      choreo.triggerDomainImpact(
        skillDomain,
        targetIdx,
        skill.vfxTag,
        perfects > 0,
        true
      );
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
      const extraCrit = computeSkillExtraTargetMultiplier(
        skill,
        enemies[effTargetIdx],
        perfects
      );
      const dealt = applyDamageToEnemy(
        effTargetIdx,
        basePower * extraCrit,
        skillBreakGain,
        perfects > 0,
        {
          domain: skillDomain,
          isSkill: true,
          statusToApply: skill.statusToApply,
          statusTurns: skill.effect === 'veil_mark' ? 3 : 2,
          ignoreReaction: skill.effect === 'veil_mark' && !wasMarked,
          canInterruptCyan: canInterrupt,
        }
      );

      if (skill.effect === 'shockwave') {
        for (let i = 0; i < enemies.length; i++) {
          if (i !== effTargetIdx && enemies[i].alive) {
            applyDamageToEnemy(i, basePower * 0.38, 20, false, {
              domain: skillDomain,
              isSkill: true,
            });
          }
        }
      }
      if (skill.effect === 'ys_requiem' && perfects > 0) {
        nextAp = Math.min(battle.maxAp, nextAp + 1);
        newPopups.push(
          choreo.createPopup('+1 ÉLAN · REQUIEM', 'break', 'hero')
        );
      }
      if (skill.effect === 'threshold_harvest' && dealt > 0) {
        const siphon = computeThresholdHarvestSiphon(dealt, wasMarked);
        store.healPlayer(siphon);
        newPopups.push(
          choreo.createPopup(`+${siphon} PV DRAIN`, 'heal', 'hero')
        );
      }

      const veilInfo = getVeilMarkBonus(snapshot);
      if (skill.effect === 'veil_mark' && enemies[effTargetIdx]?.alive) {
        enemies[effTargetIdx].markedByVeil = true;
        newPopups.push(
          choreo.createPopup(
            `MARQUÉ ${veilInfo.pctLabel}`,
            'break',
            enemyPopupTarget(effTargetIdx)
          )
        );
      }

      choreo.playSkillSingleImpact(
        effTargetIdx,
        perfects > 0,
        store.classId,
        skillColor
      );
      choreo.triggerDomainImpact(
        skillDomain,
        effTargetIdx,
        skill.vfxTag,
        perfects > 0,
        false
      );

      if (resolved.interceptedBy) {
        calloutText = `${resolved.interceptedBy.toUpperCase()} INTERCEPTE ! (-${dealt} PV)`;
        calloutTone = 'gold';
      } else if (skill.effect === 'veil_mark') {
        calloutText = `MARQUE DE L'ANNWN (-${dealt} PV · ${veilInfo.pctLabel} PROCHAIN COUP)`;
        calloutTone = 'cyan';
      } else {
        calloutText = anyBroke
          ? `POSTURE BRISÉE ! (-${dealt} PV)`
          : `${skill.name.toUpperCase()} ! (-${dealt} PV)`;
        calloutTone = anyBroke || perfects > 0 ? 'gold' : 'cyan';
      }
    }

    const bardeBonus = getBardeSkillMasteryBonus(snapshot);
    if (bardeBonus.healAmount > 0 || bardeBonus.shieldGain > 0) {
      store.healPlayer(bardeBonus.healAmount);
      nextShieldHp += bardeBonus.shieldGain;
      newPopups.push(
        choreo.createPopup(
          `+${bardeBonus.healAmount} PV · +${bardeBonus.shieldGain} BOUCLIER`,
          'heal',
          'hero'
        )
      );
    }
  }

  if (anyBroke) {
    choreo.playBreakChime();
    applyMenhirBreakShockwave(snapshot, enemies, newPopups, choreo);
  }
  const phaseTwoTriggered = checkAndTriggerBossPhaseTwo(
    snapshot,
    enemies,
    newPopups,
    choreo
  );

  const latestState = useGameStore.getState();
  if (!latestState.battle.active || latestState.mode !== 'BATTLE_25D') {
    return;
  }

  choreo.syncRuntimeWraiths(enemies);
  useGameStore.setState({
    activeWraithCount: enemies.filter((e) => e.alive).length,
  });
  store.setBattleState({
    ap: nextAp,
    shieldHp: nextShieldHp,
    playerAfflictions: nextAfflictions,
    lanternOilBoostTurns: nextOilTurns,
    playerMarkedTurns: nextPlayerMarkedTurns,
    seaFogActive: nextSeaFogActive,
    helmEvasionActive: nextHelmEvasionActive,
    lastReactionLabel: nextReactionLabel,
    enemies,
    selectedTargetIndex: getLivingTargetIndex(enemies, targetIdx),
    callout: phaseTwoTriggered
      ? choreo.nextCallout("PHASE II — LE GLAS D'YS !", 'crimson')
      : choreo.nextCallout(calloutText, calloutTone),
    floatingPopups: [...battle.floatingPopups, ...newPopups].slice(-6),
  });
}

export function resolveCounterImpact(params: {
  activeEnemyIndex: number;
  snapshot: HeroCombatSnapshot;
  choreo: BattleChoreographer;
}): void {
  const { activeEnemyIndex: idx, snapshot, choreo } = params;
  const store = useGameStore.getState();
  const { battle } = store;
  const enemies = battle.enemies.map((e) => ({
    ...e,
    statuses: e.statuses ? e.statuses.map((s) => ({ ...s })) : [],
    discoveredWeaknesses: e.discoveredWeaknesses
      ? [...e.discoveredWeaknesses]
      : [],
  }));
  const target = enemies[idx];
  if (!target || !target.alive) return;

  const counter = computeCounterAttack(snapshot, target);
  if (counter.damage.domainAffinity === 'weak') {
    addDiscoveredWeakness(target, counter.domain);
  }
  if (counter.damage.consumedVeilMark) {
    target.markedByVeil = false;
    target.statuses = removeStatusFromList(target.statuses, 'marque_annwn');
  }

  const pTarget = enemyPopupTarget(idx);
  const newPopups: BattleFloatingPopup[] = [];
  let nextReactionLabel = battle.lastReactionLabel;

  if (counter.damage.reaction) {
    const reaction = counter.damage.reaction;
    target.statuses = removeStatusFromList(
      target.statuses,
      reaction.consumeStatus
    );
    if (reaction.consumeStatus === 'marque_annwn') {
      target.markedByVeil = false;
    }
    nextReactionLabel = reaction.label;
    choreo.triggerReactionEffect(reaction, idx);
    newPopups.push(
      choreo.createPopup(reaction.calloutText, 'reaction', pTarget)
    );
    if (reaction.healHeroPct > 0) {
      const healAmt = Math.max(
        4,
        Math.round(snapshot.maxHp * reaction.healHeroPct)
      );
      store.healPlayer(healAmt);
      newPopups.push(
        choreo.createPopup(`+${healAmt} PV · PURIFICATION`, 'heal', 'hero')
      );
    }
  }

  target.shieldHp = counter.damage.remainingShieldHp;
  if (counter.damage.shieldBroken) {
    newPopups.push(choreo.createPopup('ÉGIDE BRISÉE !', 'break', pTarget));
  }
  target.hp = Math.max(0, target.hp - counter.damage.hpDamage);
  target.hitFlash = 0.55;
  newPopups.push(
    choreo.createPopup(
      `-${counter.damage.finalDamage} CONTRE !`,
      'crit',
      pTarget
    )
  );

  if (counter.medaillonHealAmount > 0) {
    store.healPlayer(counter.medaillonHealAmount);
    newPopups.push(
      choreo.createPopup(
        `+${counter.medaillonHealAmount} PV · MÉDAILLON`,
        'heal',
        'hero'
      )
    );
  }

  let brokeTarget = false;
  if (target.hp <= 0) {
    target.alive = false;
    target.broken = false;
    target.armorActive = false;
    target.shieldHp = 0;
    target.interruptible = false;
    target.chargingSpellTurns = 0;
    target.chargingSpellName = null;
    clearGuardLinksFor(enemies, target.id);
    choreo.setEnemyAnim(idx, 'dead', 1.25, false);
    eventBus.emit('WRAITH_BANISHED', {
      wraithId: target.id,
      remaining: enemies.filter((e) => e.alive).length,
    });
  } else if (!target.broken) {
    target.breakGauge = counter.breakResult.nextBreakGauge;
    if (counter.breakResult.willBreak) {
      target.broken = true;
      target.interruptible = false;
      target.chargingSpellTurns = 0;
      target.chargingSpellName = null;
      brokeTarget = true;
      if (target.armorActive) {
        target.armorActive = false;
        newPopups.push(choreo.createPopup('ARMURE BRISÉE !', 'break', pTarget));
      }
      if (target.shieldHp > 0) {
        target.shieldHp = 0;
        newPopups.push(choreo.createPopup('ÉGIDE BRISÉE !', 'break', pTarget));
      }
      if (target.guardingAllyId) {
        clearGuardLinksFor(enemies, target.id);
        newPopups.push(choreo.createPopup('GARDE ROMPUE !', 'break', pTarget));
      }
      newPopups.push(choreo.createPopup('BRISURE ! +1 PA', 'break', pTarget));
      choreo.setEnemyAnim(idx, 'stagger', 0.85, true);
    } else {
      choreo.setEnemyAnim(idx, 'hurt', 0.35, true);
    }
  }

  choreo.playCounterImpactFeedback(idx, counter.domain);
  let nextApCounter = battle.ap;
  if (brokeTarget) {
    nextApCounter = Math.min(battle.maxAp, nextApCounter + 1);
    choreo.playBreakChime();
    applyMenhirBreakShockwave(snapshot, enemies, newPopups, choreo);
  }
  const phaseTwoTriggered = checkAndTriggerBossPhaseTwo(
    snapshot,
    enemies,
    newPopups,
    choreo
  );

  choreo.syncRuntimeWraiths(enemies);
  useGameStore.setState({
    activeWraithCount: enemies.filter((e) => e.alive).length,
  });
  store.setBattleState({
    ap: nextApCounter,
    lastReactionLabel: nextReactionLabel,
    enemies,
    selectedTargetIndex: getLivingTargetIndex(
      enemies,
      battle.selectedTargetIndex
    ),
    callout: phaseTwoTriggered
      ? choreo.nextCallout("PHASE II — LE GLAS D'YS !", 'crimson')
      : choreo.nextCallout(
          brokeTarget
            ? `CONTRE DÉVASTATEUR — BRISÉ ! (-${counter.damage.finalDamage} PV)`
            : `CONTRE-ATTAQUE ! (-${counter.damage.finalDamage} PV)`,
          'gold'
        ),
    floatingPopups: [...battle.floatingPopups, ...newPopups].slice(-6),
  });
}

export function resolveEnemySynergyAction(
  idx: number,
  kind: BattleEnemyIntentKind,
  choreo: BattleChoreographer
): void {
  const store = useGameStore.getState();
  const { battle } = store;
  const enemies = battle.enemies.map((e) => ({
    ...e,
    statuses: e.statuses ? e.statuses.map((s) => ({ ...s })) : [],
  }));
  const actor = enemies[idx];
  if (!actor || !actor.alive) return;

  const popups: BattleFloatingPopup[] = [];
  const nextAfflictions = [...battle.playerAfflictions];
  let nextMarkedTurns = battle.playerMarkedTurns;
  let calloutText = '';
  let calloutTone: 'gold' | 'cyan' | 'crimson' | 'neutral' = 'crimson';

  if (kind === 'charged_spell') {
    const spec = getChargedSpellForEnemy(actor, battle.encounterKind);
    actor.synergyCooldown = 3;
    actor.chargingSpellTurns = 1;
    actor.chargingSpellName = spec.name;
    actor.interruptible = true;
    choreo.playSynergyFx(idx, 'charged_spell');
    popups.push(
      choreo.createPopup('CANALISATION CYAN !', 'interrupt', enemyPopupTarget(idx))
    );
    calloutText = `${actor.name.toUpperCase()} CANALISE ${spec.name.toUpperCase()} — RUPTURE CYAN !`;
    calloutTone = 'cyan';
  } else if (kind === 'ally_heal') {
    actor.synergyCooldown = 2;
    choreo.playSynergyFx(idx, 'ally_heal');
    const targetIdx = pickHealTargetIndex(enemies, idx);
    if (targetIdx >= 0) {
      const patient = enemies[targetIdx];
      const healAmt = Math.max(12, Math.round(patient.maxHp * 0.24));
      patient.hp = Math.min(patient.maxHp, patient.hp + healAmt);
      if (patient.statuses && patient.statuses.length > 0) {
        patient.statuses = patient.statuses.slice(1);
      }
      popups.push(
        choreo.createPopup(`+${healAmt} PV`, 'heal', enemyPopupTarget(targetIdx))
      );
      calloutText = `${actor.name.toUpperCase()} SOIGNE ${patient.name.toUpperCase()} (+${healAmt} PV) !`;
      calloutTone = 'gold';
    } else {
      const selfHeal = Math.max(12, Math.round(actor.maxHp * 0.2));
      actor.hp = Math.min(actor.maxHp, actor.hp + selfHeal);
      popups.push(
        choreo.createPopup(`+${selfHeal} PV`, 'heal', enemyPopupTarget(idx))
      );
      calloutText = `${actor.name.toUpperCase()} — SÈVE DU VOILE (+${selfHeal} PV)`;
      calloutTone = 'gold';
    }
  } else if (kind === 'chant_bolster') {
    const livingAllies = enemies.filter((e, i) => i !== idx && e.alive);
    actor.synergyCooldown = 2;
    choreo.playSynergyFx(idx, 'chant_bolster');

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
            choreo.createPopup('+26 ÉGIDE · EXALTÉ', 'break', enemyPopupTarget(i))
          );
        }
      }
      nextMarkedTurns = Math.max(nextMarkedTurns, 2);
      popups.push(choreo.createPopup('MARQUÉ PAR LE VOILE', 'crit', 'hero'));
      calloutText = `${actor.name.toUpperCase()} — CHANT DU VOILE !`;
    } else {
      const desiredAff = pickHurleurAffliction(
        battle.encounterKind,
        battle.waysideSiteId,
        actor.slotIndex,
        true
      );
      if (!nextAfflictions.includes(desiredAff)) {
        nextAfflictions.push(desiredAff);
      }
      nextMarkedTurns = Math.max(nextMarkedTurns, 3);
      actor.shieldHp = Math.min(60, actor.shieldHp + 24);
      popups.push(
        choreo.createPopup(
          desiredAff === 'brulure_sel'
            ? 'MALÉDICTION · SEL'
            : 'MALÉDICTION · FROID',
          'crit',
          'hero'
        )
      );
      popups.push(
        choreo.createPopup('+24 ÉGIDE', 'break', enemyPopupTarget(idx))
      );
      calloutText = `${actor.name.toUpperCase()} — MALÉDICTION DU VOILE !`;
    }
  } else if (kind === 'guard_stance') {
    actor.synergyCooldown = 2;
    choreo.playSynergyFx(idx, 'guard_stance');
    const allyIdx = pickGuardTargetIndex(enemies, idx);
    if (allyIdx >= 0) {
      clearGuardLinksFor(enemies, actor.id);
      const ally = enemies[allyIdx];
      actor.guardingAllyId = ally.id;
      ally.guardedById = actor.id;
      actor.shieldHp = Math.min(50, actor.shieldHp + 18);
      popups.push(
        choreo.createPopup('INTERCEPTION +18', 'break', enemyPopupTarget(idx))
      );
      popups.push(
        choreo.createPopup('PROTÉGÉ !', 'break', enemyPopupTarget(allyIdx))
      );
      calloutText = `${actor.name.toUpperCase()} PROTÈGE ${ally.name.toUpperCase()} !`;
      calloutTone = 'gold';
    } else {
      actor.shieldHp = Math.min(50, actor.shieldHp + 24);
      actor.armorKind = 'carapace_quartz';
      actor.armorActive = true;
      popups.push(
        choreo.createPopup('CARAPACE +24 ÉGIDE', 'break', enemyPopupTarget(idx))
      );
      calloutText = `${actor.name.toUpperCase()} — REMPART DE GRANIT !`;
      calloutTone = 'gold';
    }
  }

  store.setBattleState({
    enemies,
    playerAfflictions: nextAfflictions,
    playerMarkedTurns: nextMarkedTurns,
    callout: choreo.nextCallout(calloutText, calloutTone),
    floatingPopups: [...battle.floatingPopups, ...popups].slice(-6),
  });
}
