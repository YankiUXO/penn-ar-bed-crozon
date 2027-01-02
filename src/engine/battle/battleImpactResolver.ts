import { BattleSkillDef, CHARACTER_CLASSES } from '../../config/classes';
import {
  type HeroCombatSnapshot,
  hasSnapshotRelic,
} from '../../config/combatSnapshot';
import type { ConsumableId } from '../../config/consumables';
import type { AfflictionId } from '../../config/relics';
import { eventBus } from '../../state/eventBus';
import {
  type BattleEnemyIntentKind,
  type BattleEnemyState,
  type BattleFloatingPopup,
  useGameStore,
} from '../../state/gameStore';
import { BattleChoreographer, enemyPopupTarget } from './battleChoreographer';
import {
  ECHO_SAINT_MICHEL_BOSS_BREAK,
  MENHIR_BREAK_SHOCKWAVE_DAMAGE,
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
} from './battleMath';
import { getLivingTargetIndex } from './battleStateMachine';
import {
  BOSS_PHASE2_INTENTS,
  clearGuardLinksFor,
  createBossPhaseTwoReinforcement,
  findBossPhaseTwoTriggerIndex,
  pickGuardTargetIndex,
  pickHurleurAffliction,
  resolveGuardedTargetIndex,
} from './enemyAi';

// ============================================================================
// BATTLE IMPACT RESOLVER
// Applies player action impacts (basic, skill, consumable, counter), Menhir
// break shockwaves, Boss Phase 2 transitions, and enemy synergy actions.
// ============================================================================

export interface PendingPlayerResolution {
  kind: 'basic_attack' | 'skill' | 'lantern_heal' | 'guard' | 'consumable';
  skill?: BattleSkillDef;
  consumableId?: ConsumableId;
  targetIndex: number;
  perfects: number;
  hits: number;
  totalBeats: number;
  isCrit: boolean;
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
      popups.push(choreo.createPopup('CARAPACE FENDUE !', 'break', enemyPopupTarget(i)));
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
  const bossIdx = findBossPhaseTwoTriggerIndex(battle.isBossEncounter, battle.bossPhase, enemies);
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
    boss.breakGauge = Math.min(boss.maxBreak, boss.breakGauge + ECHO_SAINT_MICHEL_BOSS_BREAK);
    if (boss.breakGauge >= boss.maxBreak) {
      boss.broken = true;
      choreo.setEnemyAnim(bossIdx, 'stagger', 1.4, false);
      popups.push(
        choreo.createPopup(`ÉCHO BRISÉ · +${ECHO_SAINT_MICHEL_BOSS_BREAK} BRISURE !`, 'break', enemyPopupTarget(bossIdx))
      );
    } else {
      choreo.setEnemyAnim(bossIdx, 'roar', 1.6, false);
      popups.push(
        choreo.createPopup(`VOILE D'AIRAIN BRISÉ · +${ECHO_SAINT_MICHEL_BOSS_BREAK}`, 'break', enemyPopupTarget(bossIdx))
      );
    }
  } else {
    boss.armorActive = true;
    choreo.setEnemyAnim(bossIdx, 'roar', 1.6, false);
    popups.push(choreo.createPopup("VOILE D'AIRAIN ACTIF", 'crit', enemyPopupTarget(bossIdx)));
  }

  let summonedReinforcement = battle.bossReinforcementSummoned;
  if (!summonedReinforcement && enemies.length < 3) {
    const slotIdx = enemies.length;
    const reinforcement = createBossPhaseTwoReinforcement(slotIdx, store.difficulty);
    enemies.push(reinforcement);
    choreo.spawnBossReinforcementWraith(reinforcement, slotIdx, enemies.length);
    summonedReinforcement = true;
    popups.push(choreo.createPopup('ÉCHO DU GLAS SURGIT !', 'crit', enemyPopupTarget(slotIdx)));
  }

  choreo.playBossPhaseTwoFx(bossIdx, hasEcho);
  popups.push(choreo.createPopup("PHASE II · LE GLAS D'YS", 'crit', enemyPopupTarget(bossIdx)));

  store.setBattleState({
    bossPhase: 2,
    bossReinforcementSummoned: summonedReinforcement,
    callout: choreo.nextCallout(
      hasEcho ? "PHASE II — L'ÉCHO DE SAINT-MICHEL BRISE LE VOILE !" : "PHASE II — LE GLAS D'YS !",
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

  const enemies = battle.enemies.map((e) => ({ ...e }));
  const targetIdx = getLivingTargetIndex(enemies, res.targetIndex);
  const newPopups: BattleFloatingPopup[] = [];

  let nextShieldHp = battle.shieldHp;
  let nextAp = battle.ap;
  let nextAfflictions: AfflictionId[] = [...battle.playerAfflictions];
  let nextOilTurns = battle.lanternOilBoostTurns;
  let nextPlayerMarkedTurns = battle.playerMarkedTurns;
  let calloutText = '';
  let calloutTone: 'gold' | 'cyan' | 'crimson' | 'neutral' = 'cyan';
  let anyBroke = false;

  const resolveGuardedTarget = (idx: number) => {
    const guarded = resolveGuardedTargetIndex(enemies, idx);
    if (guarded.staleGuardOnOriginal && enemies[idx]) enemies[idx].guardedById = null;
    if (guarded.interceptedBy) {
      newPopups.push(choreo.createPopup('INTERCEPTION !', 'break', enemyPopupTarget(guarded.idx)));
    }
    return guarded;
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
      const label = target.armorKind === 'voile_airain' ? "VOILE D'AIRAIN BRISÉ !" : 'CARAPACE FENDUE !';
      target.armorActive = false;
      newPopups.push(choreo.createPopup(label, 'break', pTarget));
    }

    const brk = computeScaledBreakToEnemy(snapshot, target, breakGain);
    if (brk.finalBreak <= 0) return false;

    target.breakGauge = brk.nextBreakGauge;
    if (brk.willBreak) {
      target.broken = true;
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
      choreo.triggerImpactFrame(0.09, 0.14, true);
      newPopups.push(choreo.createPopup('BRISURE ! +1 PA', 'break', pTarget));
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

    const dmgRes = computeScaledDamageToEnemy(snapshot, target, rawDmg, isCritHit);
    if (dmgRes.consumedVeilMark) target.markedByVeil = false;

    const pTarget = enemyPopupTarget(idx);
    target.shieldHp = dmgRes.remainingShieldHp;
    if (dmgRes.shieldBroken) newPopups.push(choreo.createPopup('ÉGIDE BRISÉE !', 'break', pTarget));
    target.hp = Math.max(0, target.hp - dmgRes.hpDamage);
    target.hitFlash = 0.42;

    newPopups.push(
      choreo.createPopup(
        dmgRes.hpDamage <= 0
          ? `ÉGIDE -${dmgRes.finalDamage}`
          : isCritHit
            ? `-${dmgRes.finalDamage} CRITIQUE !`
            : `-${dmgRes.finalDamage}`,
        dmgRes.hpDamage <= 0 ? 'break' : isCritHit ? 'crit' : 'damage',
        pTarget
      )
    );

    if (target.hp <= 0) {
      target.alive = false;
      target.broken = false;
      target.armorActive = false;
      target.shieldHp = 0;
      clearGuardLinksFor(enemies, target.id);
      choreo.setEnemyAnim(idx, 'dead', 0.75, true);
      eventBus.emit('WRAITH_BANISHED', {
        wraithId: target.id,
        remaining: enemies.filter((e) => e.alive).length,
      });
    } else {
      const brokeNow = applyBreakToEnemy(idx, breakGain + dmgRes.extraBreakFromMark);
      if (!brokeNow && !target.broken) choreo.setEnemyAnim(idx, 'hurt', 0.35, true);
    }
    return dmgRes.finalDamage;
  };

  if (res.kind === 'consumable' && res.consumableId) {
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
      newPopups.push(choreo.createPopup(cleansed ? 'PURGÉ · +30 BOUCLIER' : '+30 BOUCLIER', 'heal', 'hero'));
      calloutText = cleansed ? 'BAUME DE TOURBE — PURGÉ & +30 BOUCLIER' : 'BAUME DE TOURBE (+30 BOUCLIER)';
      calloutTone = 'cyan';
    } else if (id === 'huile_lanterne') {
      nextAp = Math.min(battle.maxAp, nextAp + 2);
      nextOilTurns = 2;
      choreo.triggerSpellVfxAtHero('#68d8f8', 0.95);
      newPopups.push(choreo.createPopup('+2 ÉLAN · FOCUS', 'break', 'hero'));
      calloutText = 'HUILE DE LANTERNE (+2 ÉLAN · FENÊTRES ÉLARGIES)';
      calloutTone = 'gold';
    } else if (id === 'sel_iroise') {
      for (let i = 0; i < enemies.length; i++) {
        if (!enemies[i].alive) continue;
        const isPrimary = i === targetIdx;
        const brk = isPrimary ? 75 : 35;
        if (enemies[i].shieldHp > 0) {
          enemies[i].shieldHp = 0;
          newPopups.push(choreo.createPopup('ÉGIDE DISSIPÉE !', 'break', enemyPopupTarget(i)));
        }
        applyBreakToEnemy(i, brk, isPrimary ? 'any' : 'carapace_quartz');
        enemies[i].hitFlash = 0.42;
        if (!enemies[i].broken) choreo.setEnemyAnim(i, 'hurt', 0.55, false);
        newPopups.push(
          choreo.createPopup(`SEL · +${Math.round(brk * snapshot.rankAtkMultiplier)} BRISURE`, 'break', enemyPopupTarget(i))
        );
      }
      choreo.playSelIroiseImpact(targetIdx);
      calloutText = anyBroke
        ? "SEL D'IROISE — ARMURE & POSTURE BRISÉES !"
        : "SEL D'IROISE — ARMURES & ÉGIDES DISSIPÉES !";
      calloutTone = 'gold';
    }
  } else if (res.kind === 'basic_attack') {
    const isPerfect = res.perfects > 0;
    const isGood = res.hits > 0;
    const { rawDamage, rawBreak } = computeBasicAttackRaw(snapshot, isPerfect, isGood);
    const resolved = resolveGuardedTarget(targetIdx);
    const dealt = applyDamageToEnemy(resolved.idx, rawDamage, rawBreak, isPerfect);
    choreo.playBasicAttackImpact(resolved.idx, isPerfect, cls.colors.magic);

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
    const { basePower } = computeSkillBasePower(snapshot, skill, perfects, hits, totalBeats);
    const skillBreakGain = computeSkillRawBreak(snapshot, skill, perfects, totalBeats);

    if (skill.effect === 'granite_shield') {
      const shieldGain = computeGraniteShieldGain(perfects);
      nextShieldHp += shieldGain;
      onGraniteShieldActivated();
      choreo.playSelfSkillFx(store.classId, cls.colors.magic, false, true);
      newPopups.push(choreo.createPopup(`+${shieldGain} ÉGIDE`, 'break', 'hero'));
      calloutText = `ÉGIDE DE GRANIT (+${shieldGain} BOUCLIER)`;
      calloutTone = 'gold';
    } else if (skill.effect === 'soothing_ballad') {
      const ballad = computeSoothingBalladEffect(snapshot, perfects);
      store.healPlayer(ballad.healAmount);
      nextAp = Math.min(battle.maxAp, nextAp + ballad.apGain);
      choreo.playSelfSkillFx(store.classId, cls.colors.magic, true, false);
      newPopups.push(choreo.createPopup(`+${ballad.healAmount} PV`, 'heal', 'hero'));
      newPopups.push(choreo.createPopup(`+${ballad.apGain} ÉLAN`, 'break', 'hero'));
      calloutText = `CHANT D'APAISEMENT (+${ballad.healAmount} PV, +${ballad.apGain} ÉLAN)`;
      calloutTone = 'gold';
    } else if (skill.target === 'all') {
      let totalDealt = 0;
      let cleansedAny = false;
      if (skill.effect === 'iroise_wave' && (nextAfflictions.length > 0 || nextPlayerMarkedTurns > 0)) {
        nextAfflictions = [];
        nextPlayerMarkedTurns = 0;
        nextShieldHp += 14;
        cleansedAny = true;
        newPopups.push(choreo.createPopup('PURIFIÉ · +14', 'heal', 'hero'));
      }
      for (let i = 0; i < enemies.length; i++) {
        if (!enemies[i].alive) continue;
        if (skill.effect === 'alignment_quake' && enemies[i].armorActive && enemies[i].armorKind === 'carapace_quartz') {
          enemies[i].armorActive = false;
          newPopups.push(choreo.createPopup('CARAPACE FENDUE !', 'break', enemyPopupTarget(i)));
        }
        totalDealt += applyDamageToEnemy(i, basePower, skillBreakGain, perfects > 0);
      }
      choreo.playSkillAoEImpact(targetIdx, perfects > 0, store.classId, cls.colors.magic);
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
      const extraCrit = computeSkillExtraTargetMultiplier(skill, enemies[effTargetIdx], perfects);
      const dealt = applyDamageToEnemy(effTargetIdx, basePower * extraCrit, skillBreakGain, perfects > 0);

      if (skill.effect === 'shockwave') {
        for (let i = 0; i < enemies.length; i++) {
          if (i !== effTargetIdx && enemies[i].alive) applyDamageToEnemy(i, basePower * 0.38, 20, false);
        }
      }
      if (skill.effect === 'ys_requiem' && perfects > 0) {
        nextAp = Math.min(battle.maxAp, nextAp + 1);
        newPopups.push(choreo.createPopup('+1 ÉLAN · REQUIEM', 'break', 'hero'));
      }
      if (skill.effect === 'threshold_harvest' && dealt > 0) {
        const siphon = computeThresholdHarvestSiphon(dealt, wasMarked);
        store.healPlayer(siphon);
        newPopups.push(choreo.createPopup(`+${siphon} PV DRAIN`, 'heal', 'hero'));
      }

      const veilInfo = getVeilMarkBonus(snapshot);
      if (skill.effect === 'veil_mark' && enemies[effTargetIdx]?.alive) {
        enemies[effTargetIdx].markedByVeil = true;
        newPopups.push(choreo.createPopup(`MARQUÉ ${veilInfo.pctLabel}`, 'break', enemyPopupTarget(effTargetIdx)));
      }
      choreo.playSkillSingleImpact(effTargetIdx, perfects > 0, store.classId, cls.colors.magic);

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
      newPopups.push(choreo.createPopup(`+${bardeBonus.healAmount} PV · +${bardeBonus.shieldGain} BOUCLIER`, 'heal', 'hero'));
    }
  }

  if (anyBroke) {
    choreo.playBreakChime();
    applyMenhirBreakShockwave(snapshot, enemies, newPopups, choreo);
  }
  const phaseTwoTriggered = checkAndTriggerBossPhaseTwo(snapshot, enemies, newPopups, choreo);

  choreo.syncRuntimeWraiths(enemies);
  useGameStore.setState({ activeWraithCount: enemies.filter((e) => e.alive).length });
  store.setBattleState({
    ap: nextAp,
    shieldHp: nextShieldHp,
    playerAfflictions: nextAfflictions,
    lanternOilBoostTurns: nextOilTurns,
    playerMarkedTurns: nextPlayerMarkedTurns,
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
  const enemies = battle.enemies.map((e) => ({ ...e }));
  const target = enemies[idx];
  if (!target || !target.alive) return;

  const counter = computeCounterAttack(snapshot, target);
  if (counter.damage.consumedVeilMark) target.markedByVeil = false;

  const pTarget = enemyPopupTarget(idx);
  const newPopups: BattleFloatingPopup[] = [];
  target.shieldHp = counter.damage.remainingShieldHp;
  if (counter.damage.shieldBroken) newPopups.push(choreo.createPopup('ÉGIDE BRISÉE !', 'break', pTarget));
  target.hp = Math.max(0, target.hp - counter.damage.hpDamage);
  target.hitFlash = 0.55;
  newPopups.push(choreo.createPopup(`-${counter.damage.finalDamage} CONTRE !`, 'crit', pTarget));

  if (counter.medaillonHealAmount > 0) {
    store.healPlayer(counter.medaillonHealAmount);
    newPopups.push(choreo.createPopup(`+${counter.medaillonHealAmount} PV · MÉDAILLON`, 'heal', 'hero'));
  }

  let brokeTarget = false;
  if (target.hp <= 0) {
    target.alive = false;
    target.broken = false;
    target.armorActive = false;
    target.shieldHp = 0;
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

  choreo.playCounterImpactFeedback(idx);
  let nextApCounter = battle.ap;
  if (brokeTarget) {
    nextApCounter = Math.min(battle.maxAp, nextApCounter + 1);
    choreo.playBreakChime();
    applyMenhirBreakShockwave(snapshot, enemies, newPopups, choreo);
  }
  const phaseTwoTriggered = checkAndTriggerBossPhaseTwo(snapshot, enemies, newPopups, choreo);

  choreo.syncRuntimeWraiths(enemies);
  useGameStore.setState({ activeWraithCount: enemies.filter((e) => e.alive).length });
  store.setBattleState({
    ap: nextApCounter,
    enemies,
    selectedTargetIndex: getLivingTargetIndex(enemies, battle.selectedTargetIndex),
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
  const enemies = battle.enemies.map((e) => ({ ...e }));
  const actor = enemies[idx];
  if (!actor || !actor.alive) return;

  const popups: BattleFloatingPopup[] = [];
  const nextAfflictions = [...battle.playerAfflictions];
  let nextMarkedTurns = battle.playerMarkedTurns;
  let calloutText = '';
  let calloutTone: 'gold' | 'cyan' | 'crimson' | 'neutral' = 'crimson';

  if (kind === 'chant_bolster') {
    const livingAllies = enemies.filter((e, i) => i !== idx && e.alive);
    actor.synergyCooldown = 2;
    choreo.playSynergyFx(idx, 'chant_bolster');

    if (livingAllies.length > 0) {
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!e.alive) continue;
        if (i !== idx || e.shieldHp < 18) e.shieldHp = Math.min(60, e.shieldHp + 26);
        if (i !== idx) {
          e.bolsteredTurns = Math.max(e.bolsteredTurns, 2);
          popups.push(choreo.createPopup('+26 ÉGIDE · EXALTÉ', 'break', enemyPopupTarget(i)));
        }
      }
      nextMarkedTurns = Math.max(nextMarkedTurns, 2);
      popups.push(choreo.createPopup('MARQUÉ PAR LE VOILE', 'crit', 'hero'));
      calloutText = `${actor.name.toUpperCase()} — CHANT DU VOILE !`;
    } else {
      const desiredAff = pickHurleurAffliction(battle.encounterKind, battle.waysideSiteId, actor.slotIndex, true);
      if (!nextAfflictions.includes(desiredAff)) nextAfflictions.push(desiredAff);
      nextMarkedTurns = Math.max(nextMarkedTurns, 3);
      actor.shieldHp = Math.min(60, actor.shieldHp + 24);
      popups.push(
        choreo.createPopup(desiredAff === 'brulure_sel' ? 'MALÉDICTION · SEL' : 'MALÉDICTION · FROID', 'crit', 'hero')
      );
      popups.push(choreo.createPopup('+24 ÉGIDE', 'break', enemyPopupTarget(idx)));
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
      popups.push(choreo.createPopup('INTERCEPTION +18', 'break', enemyPopupTarget(idx)));
      popups.push(choreo.createPopup('PROTÉGÉ !', 'break', enemyPopupTarget(allyIdx)));
      calloutText = `${actor.name.toUpperCase()} PROTÈGE ${ally.name.toUpperCase()} !`;
      calloutTone = 'gold';
    } else {
      actor.shieldHp = Math.min(50, actor.shieldHp + 24);
      actor.armorKind = 'carapace_quartz';
      actor.armorActive = true;
      popups.push(choreo.createPopup('CARAPACE +24 ÉGIDE', 'break', enemyPopupTarget(idx)));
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
