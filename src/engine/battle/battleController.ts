import { BattleSkillDef, CHARACTER_CLASSES } from '../../config/classes';
import { eventBus } from '../../state/eventBus';
import {
  BattleEnemyState,
  BattleState,
  runtimeState,
  useGameStore,
} from '../../state/gameStore';
import { musicEngine } from '../audio/musicEngine';
import { soundEngine } from '../audio/soundEngine';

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
const PLAYER_ANIM_DURATION = 0.85;
const ENEMY_INTRO_DURATION = 0.65;
const ENEMY_BROKEN_SKIP_DURATION = 0.95;
const TELEGRAPH_BEAT_DURATION = 1.35;
const TELEGRAPH_BEAT_PAUSE = 0.22;
const COUNTER_ANIM_DURATION = 1.3;
const COUNTER_IMPACT_TIME = 0.44;

class BattleController {
  private calloutSeq = 10;
  private phaseTimer = 0;
  private qtePauseTimer = 0;
  private telegraphPauseTimer = 0;
  private telegraphPingPlayed = false;
  private telegraphImpactApplied = false;
  private telegraphAttemptUsed = false;
  private counterElapsed = 0;
  private counterImpactApplied = false;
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

  private resetInternalState(): void {
    this.phaseTimer = INTRO_DURATION;
    this.qtePauseTimer = 0;
    this.telegraphPauseTimer = 0;
    this.telegraphPingPlayed = false;
    this.telegraphImpactApplied = false;
    this.telegraphAttemptUsed = false;
    this.counterElapsed = 0;
    this.counterImpactApplied = false;
    this.counterBonusActive = false;
    this.skipBrokenEnemy = false;
    this.activeEnemyIndex = 0;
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
    runtimeState.battle.heroAnim = 'parry';
    runtimeState.battle.heroAnimTimer = 0.75;
    this.phaseTimer = 0.75;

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

    const healAmount = Math.round(store.maxHp * 0.38);
    store.healPlayer(healAmount);
    soundEngine.playRuneChime(4, true);

    runtimeState.battle.heroAnim = 'cast';
    runtimeState.battle.heroAnimTimer = 0.85;
    runtimeState.spellVfx = {
      active: true,
      timer: 1.0,
      x: runtimeState.player.x,
      y: runtimeState.player.y + 0.9,
      z: runtimeState.player.z,
      color: '#ffbd55',
    };
    this.phaseTimer = 0.85;

    store.setBattleState({
      phase: 'PLAYER_ANIM',
      ap: Math.max(0, store.battle.ap - 1),
      pendingAction: {
        type: 'heal',
        label: "Lanterne d'Ys",
      },
      attackQte: null,
      callout: this.nextCallout(`LANTERNE D'YS (+${healAmount} PV)`, 'gold'),
      cameraCue: 'action_closeup',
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
    // Ignore accidental inputs right at frame 0 before telegraph builds up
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
        runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.24);
        soundEngine.playPerfectParry();
        eventBus.emit('BATTLE_PARRY', { counterTriggered: willCounter });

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
        });
      } else {
        // Mistimed parry leaves hero open to the incoming strike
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

      store.setBattleState({
        enemyTelegraph: {
          ...tel,
          beatResolved: true,
          beatOutcome: 'dodge',
        },
        callout: this.nextCallout('ESQUIVE !', 'cyan'),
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

  private resolvePlayerAttackOrSkill(): void {
    const store = useGameStore.getState();
    const { battle } = store;
    const cls = CHARACTER_CLASSES[store.classId];
    const pending = battle.pendingAction;
    const qte = battle.attackQte;
    const perfects = qte?.perfects ?? 0;
    const hits = qte?.hits ?? 0;
    const totalBeats = qte?.totalBeats ?? 1;

    const enemies = battle.enemies.map((e) => ({ ...e }));
    const targetIdx = this.getLivingTargetIndex(enemies, battle.selectedTargetIndex);

    let nextShieldHp = battle.shieldHp;
    let nextAp = battle.ap;
    let calloutText = '';
    let calloutTone: 'gold' | 'cyan' | 'crimson' | 'neutral' = 'cyan';
    let anyBroke = false;

    const applyDamageToEnemy = (
      idx: number,
      rawDmg: number,
      breakGain: number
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

      if (target.hp <= 0) {
        target.alive = false;
        target.broken = false;
        runtimeState.battle.enemyAnims[idx] = 'dead';
        runtimeState.battle.enemyAnimTimers[idx] = 1.2;
        const remaining = enemies.filter((e) => e.alive).length;
        eventBus.emit('WRAITH_BANISHED', { wraithId: target.id, remaining });
      } else if (!target.broken && breakGain > 0) {
        target.breakGauge = Math.min(target.maxBreak, target.breakGauge + breakGain);
        if (target.breakGauge >= target.maxBreak) {
          target.broken = true;
          anyBroke = true;
          runtimeState.battle.enemyAnims[idx] = 'stagger';
          runtimeState.battle.enemyAnimTimers[idx] = 1.0;
        } else {
          runtimeState.battle.enemyAnims[idx] = 'stagger';
          runtimeState.battle.enemyAnimTimers[idx] = 0.45;
        }
      }

      return finalDmg;
    };

    if (!pending || pending.type === 'attack') {
      // Basic Attack: 1 beat -> Perfect gives 1.45x Crit + extra Break!
      const isPerfect = perfects > 0;
      const isGood = hits > 0;
      const mult = isPerfect ? 1.45 : isGood ? 1.15 : 0.9;
      const baseDmg = cls.stats.lightDamage * 1.15 * mult;
      const breakAmt = isPerfect ? 34 : isGood ? 22 : 14;

      const dealt = applyDamageToEnemy(targetIdx, baseDmg, breakAmt);
      runtimeState.battle.heroAnim = 'lunge';
      runtimeState.battle.heroAnimTimer = PLAYER_ANIM_DURATION;
      soundEngine.playSwing(isPerfect);
      soundEngine.playHit();
      runtimeState.camera.shake = Math.max(
        runtimeState.camera.shake,
        isPerfect ? 0.3 : 0.16
      );

      calloutText = anyBroke
        ? `POSTURE BRISÉE ! (-${dealt} PV)`
        : isPerfect
          ? `CRITIQUE ! (-${dealt} PV)`
          : `FRAPPE (-${dealt} PV)`;
      calloutTone = anyBroke || isPerfect ? 'gold' : 'cyan';
    } else if (pending.type === 'skill') {
      const skill: BattleSkillDef | undefined = cls.battleSkills.find(
        (s) => s.id === pending.skillId
      );

      if (skill) {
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
          runtimeState.battle.heroAnim = 'cast';
          runtimeState.battle.heroAnimTimer = PLAYER_ANIM_DURATION;
          soundEngine.playSpell(store.classId);
          runtimeState.spellVfx = {
            active: true,
            timer: 1.05,
            x: runtimeState.player.x,
            y: runtimeState.player.y + 0.9,
            z: runtimeState.player.z,
            color: cls.colors.magic,
          };
          calloutText = `ÉGIDE DE GRANIT (+${shieldGain} BOUCLIER)`;
          calloutTone = 'gold';
        } else if (skill.effect === 'soothing_ballad') {
          const healAmt = Math.round(store.maxHp * (0.34 + perfects * 0.12));
          const apGain = 2 + perfects;
          store.healPlayer(healAmt);
          nextAp = Math.min(battle.maxAp, nextAp + apGain);
          runtimeState.battle.heroAnim = 'cast';
          runtimeState.battle.heroAnimTimer = PLAYER_ANIM_DURATION;
          soundEngine.playSpell(store.classId);
          runtimeState.spellVfx = {
            active: true,
            timer: 1.05,
            x: runtimeState.player.x,
            y: runtimeState.player.y + 0.9,
            z: runtimeState.player.z,
            color: cls.colors.magic,
          };
          calloutText = `CHANT D'APAISEMENT (+${healAmt} PV, +${apGain} ÉLAN)`;
          calloutTone = 'gold';
        } else if (skill.target === 'all') {
          let totalDealt = 0;
          for (let i = 0; i < enemies.length; i++) {
            if (!enemies[i].alive) continue;
            totalDealt += applyDamageToEnemy(
              i,
              baseSkillPower,
              Math.round(skill.breakPower * breakScale)
            );
          }
          runtimeState.battle.heroAnim = 'cast';
          runtimeState.battle.heroAnimTimer = PLAYER_ANIM_DURATION;
          soundEngine.playSpell(store.classId);
          soundEngine.playHit();
          runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.36);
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
          // Single-target offensive skills
          const extraCrit =
            skill.effect === 'harpoon_pierce' && perfects > 0 ? 1.2 : 1.0;
          const dealt = applyDamageToEnemy(
            targetIdx,
            baseSkillPower * extraCrit,
            Math.round(skill.breakPower * breakScale)
          );

          // Shockwave splash to other living enemies
          if (skill.effect === 'shockwave') {
            for (let i = 0; i < enemies.length; i++) {
              if (i !== targetIdx && enemies[i].alive) {
                applyDamageToEnemy(i, baseSkillPower * 0.38, 20);
              }
            }
          }

          // Veil Mark applies +50% damage vulnerability on next hit
          if (skill.effect === 'veil_mark' && enemies[targetIdx]?.alive) {
            enemies[targetIdx].markedByVeil = true;
          }

          runtimeState.battle.heroAnim =
            skill.effect === 'shockwave' ? 'cast' : 'lunge';
          runtimeState.battle.heroAnimTimer = PLAYER_ANIM_DURATION;
          soundEngine.playSpell(store.classId);
          soundEngine.playHit();
          runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.34);

          const wTarget = runtimeState.wraiths[targetIdx];
          runtimeState.spellVfx = {
            active: true,
            timer: 0.95,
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
    }

    if (anyBroke) {
      soundEngine.playRuneChime(5, true);
    }

    this.syncRuntimeWraiths(enemies);
    const livingRemaining = enemies.filter((e) => e.alive).length;
    const nextTarget = this.getLivingTargetIndex(enemies, targetIdx);
    this.phaseTimer = PLAYER_ANIM_DURATION;

    useGameStore.setState({ activeWraithCount: livingRemaining });
    store.setBattleState({
      phase: 'PLAYER_ANIM',
      ap: nextAp,
      shieldHp: nextShieldHp,
      enemies,
      selectedTargetIndex: nextTarget,
      attackQte: null,
      callout: this.nextCallout(calloutText, calloutTone),
      cameraCue: 'action_closeup',
    });
  }

  private startNextEnemyOrPlayerTurn(startIndex: number): void {
    const store = useGameStore.getState();
    const { battle } = store;

    // Check victory first
    if (battle.enemies.every((e) => !e.alive)) {
      this.enterVictory();
      return;
    }

    // Find next living enemy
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
      });
      runtimeState.battle.slowMoFactor = 1;
      return;
    }

    this.activeEnemyIndex = nextIdx;
    runtimeState.battle.activeEnemyIndex = nextIdx;
    const enemy = battle.enemies[nextIdx];

    if (enemy.broken) {
      // Broken enemy skips its turn and recovers afterward!
      this.skipBrokenEnemy = true;
      this.phaseTimer = ENEMY_BROKEN_SKIP_DURATION;
      runtimeState.battle.enemyAnims[nextIdx] = 'stagger';
      runtimeState.battle.enemyAnimTimers[nextIdx] = ENEMY_BROKEN_SKIP_DURATION;

      store.setBattleState({
        phase: 'ENEMY_INTRO',
        enemyTelegraph: null,
        callout: this.nextCallout(`${enemy.name.toUpperCase()} BRISÉ !`, 'gold'),
        cameraCue: 'enemy_focus',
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
    });
  }

  private startTelegraphBeat(enemyIndex: number, beatIndex: number, parriesLanded: number): void {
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
    this.counterElapsed = 0;
    this.counterImpactApplied = false;
    this.phaseTimer = COUNTER_ANIM_DURATION;

    runtimeState.battle.activeEnemyIndex = enemyIndex;
    runtimeState.battle.heroAnim = 'counter';
    runtimeState.battle.heroAnimTimer = COUNTER_ANIM_DURATION;
    runtimeState.battle.slowMoFactor = 0.28;
    runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.35);

    musicEngine.playCounterSwell();

    store.setBattleState({
      phase: 'COUNTER_ANIM',
      enemyTelegraph: null,
      callout: this.nextCallout("CONTRE-ATTAQUE D'YS !", 'gold'),
      cameraCue: 'parry_counter',
      slowMoFactor: 0.28,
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

    let dmg = cls.stats.heavyDamage * 1.8 * graniteBoost;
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
      }
      runtimeState.battle.enemyAnims[idx] = 'stagger';
      runtimeState.battle.enemyAnimTimers[idx] = 1.0;
    }

    soundEngine.playSwing(true);
    soundEngine.playHit();
    if (brokeTarget) {
      soundEngine.playRuneChime(5, true);
    }

    runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.5);
    const wTarget = runtimeState.wraiths[idx];
    runtimeState.spellVfx = {
      active: true,
      timer: 1.0,
      x: wTarget ? wTarget.x : runtimeState.battle.stageCenterX,
      y: (wTarget ? wTarget.y : runtimeState.battle.stageY) + 1.0,
      z: wTarget ? wTarget.z : runtimeState.battle.stageCenterZ,
      color: '#ffcf66',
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
    });
  }

  private enterVictory(): void {
    const store = useGameStore.getState();
    runtimeState.battle.heroAnim = 'idle';
    runtimeState.battle.slowMoFactor = 1;
    soundEngine.playRuneChime(5, true);

    store.setBattleState({
      phase: 'VICTORY',
      attackQte: null,
      enemyTelegraph: null,
      callout: this.nextCallout('VICTOIRE — SPECTRES BANNIS !', 'gold'),
      cameraCue: 'wide_dramatic',
      slowMoFactor: 1,
    });
  }

  private enterDefeat(): void {
    const store = useGameStore.getState();
    runtimeState.battle.heroAnim = 'hurt';
    runtimeState.battle.slowMoFactor = 1;

    store.setBattleState({
      phase: 'DEFEAT',
      attackQte: null,
      enemyTelegraph: null,
      callout: this.nextCallout('LE VOILE VOUS SUBMERGE...', 'crimson'),
      cameraCue: 'wide_dramatic',
      slowMoFactor: 1,
    });
  }

  public tickBattle(rawDt: number): void {
    const store = useGameStore.getState();
    const { battle } = store;

    if (store.mode !== 'BATTLE' || !battle.active) {
      this.wasBattleActive = false;
      return;
    }

    if (!this.wasBattleActive) {
      this.wasBattleActive = true;
      this.resetInternalState();
    }

    const dt = Math.min(rawDt, 0.05);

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

    // Decay enemy hitFlash across ALL active battle phases so struck wraiths
    // clear their white impact flash smoothly even during PLAYER_ANIM / ENEMY turns
    if (battle.enemies.some((e) => e.hitFlash > 0)) {
      store.setBattleState({
        enemies: battle.enemies.map((e) =>
          e.hitFlash > 0 ? { ...e, hitFlash: Math.max(0, e.hitFlash - dt) } : e
        ),
      });
    }

    const activeBattle = useGameStore.getState().battle;

    // Phase state machine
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
          this.resolvePlayerAttackOrSkill();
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
              this.resolvePlayerAttackOrSkill();
            }
          }
          break;
        }

        const nextProgress = Math.min(1, qte.progress + dt / QTE_BEAT_DURATION);
        if (nextProgress >= 1) {
          // Missed beat by timeout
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
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          runtimeState.battle.heroAnim = 'idle';
          if (activeBattle.enemies.every((e) => !e.alive)) {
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
            // Recover enemy from broken state after losing its turn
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

        if (this.telegraphPauseTimer > 0) {
          this.telegraphPauseTimer -= dt;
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
              runtimeState.battle.enemyAnims[tel.enemyIndex] = 'idle';
              this.startNextEnemyOrPlayerTurn(tel.enemyIndex + 1);
            }
          }
          break;
        }

        const nextProgress = Math.min(1, tel.progress + dt / TELEGRAPH_BEAT_DURATION);

        // Audio cue right before the defense sweet spot (parry by ear like Expedition 33!)
        if (
          !this.telegraphPingPlayed &&
          nextProgress >= Math.max(0.28, tel.dodgeWindowStart - 0.16)
        ) {
          this.telegraphPingPlayed = true;
          musicEngine.playTelegraphPing(tel.beatIndex);
        }

        // Switch wraith animation from windup to slashing lunge at strike apex
        if (nextProgress >= 0.76 && runtimeState.battle.enemyAnims[tel.enemyIndex] === 'windup') {
          runtimeState.battle.enemyAnims[tel.enemyIndex] = 'strike';
          runtimeState.battle.enemyAnimTimers[tel.enemyIndex] = 0.42;
        }

        // Apply strike damage at impact moment (0.86) if player missed or failed to react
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

            if (remainingDmg > 0) {
              store.damagePlayer(remainingDmg);
              runtimeState.battle.heroAnim = 'hurt';
              runtimeState.battle.heroAnimTimer = 0.45;
            } else {
              soundEngine.playRuneChime(1, false);
              runtimeState.battle.heroAnim = 'parry';
              runtimeState.battle.heroAnimTimer = 0.4;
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
        this.counterElapsed += dt;
        this.phaseTimer -= dt;

        // Dramatic Expedition 33 slow-mo freeze-frame then snappy snap-back
        const slowMo =
          this.counterElapsed < COUNTER_IMPACT_TIME
            ? 0.28
            : Math.min(
                1,
                0.28 + ((this.counterElapsed - COUNTER_IMPACT_TIME) / 0.35) * 0.72
              );
        runtimeState.battle.slowMoFactor = slowMo;

        if (!this.counterImpactApplied && this.counterElapsed >= COUNTER_IMPACT_TIME) {
          this.counterImpactApplied = true;
          this.applyCounterImpact();
        }

        if (Math.abs(slowMo - activeBattle.slowMoFactor) > 0.04) {
          store.setBattleState({ slowMoFactor: slowMo });
        }

        if (this.phaseTimer <= 0) {
          runtimeState.battle.heroAnim = 'idle';
          runtimeState.battle.slowMoFactor = 1;
          store.setBattleState({ slowMoFactor: 1 });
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
