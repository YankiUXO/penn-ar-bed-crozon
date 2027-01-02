import { describe, expect, it } from 'vitest';
import {
  type CombatAccessibilityMode,
  buildHeroCombatSnapshot,
} from '../../../config/combatSnapshot';
import {
  DEFENSE_MIN_INPUT_PROGRESS,
  FEINT_POST_STUTTER_SNAP,
  FEINT_TRIGGER_PROGRESS,
  QTE_ACCESSIBILITY_PRESETS,
  QTE_DEFAULT_TARGET_POS,
  computeAttackQteSettings,
  computeDefenseWindows,
  computeNextAttackQteTargetPos,
  computeTelegraphBeatRateScale,
  evaluateAttackQteHit,
  evaluateDefenseInput,
  getQteAccessibilityPreset,
  shouldTriggerFeintStutter,
} from '../qteTiming';

describe('Attack QTE Timing Evaluation', () => {
  it('classifies exact, perfect-edge, good-edge, and miss inputs symmetrically', () => {
    const target = QTE_DEFAULT_TARGET_POS; // 0.72
    const tol = 0.1; // perfect <= 0.072, good <= 0.15

    expect(evaluateAttackQteHit(target, target, tol).grade).toBe('perfect');
    expect(evaluateAttackQteHit(target - 0.072, target, tol).grade).toBe('perfect');
    expect(evaluateAttackQteHit(target + 0.072, target, tol).grade).toBe('perfect');

    expect(evaluateAttackQteHit(target - 0.073, target, tol).grade).toBe('good');
    expect(evaluateAttackQteHit(target + 0.15, target, tol).grade).toBe('good');

    expect(evaluateAttackQteHit(target - 0.151, target, tol).grade).toBe('miss');
    expect(evaluateAttackQteHit(target + 0.151, target, tol).grade).toBe('miss');
    expect(evaluateAttackQteHit(0, target, tol).grade).toBe('miss');
    expect(evaluateAttackQteHit(1, target, tol).grade).toBe('miss');
  });

  it('handles zero tolerance edge case without NaN', () => {
    const exact = evaluateAttackQteHit(0.72, 0.72, 0);
    const off = evaluateAttackQteHit(0.721, 0.72, 0);
    expect(exact.grade).toBe('perfect');
    expect(off.grade).toBe('miss');
  });

  it('alternates subsequent multi-beat target positions cleanly', () => {
    expect(computeNextAttackQteTargetPos(0)).toBe(0.75);
    expect(computeNextAttackQteTargetPos(1)).toBe(0.7);
    expect(computeNextAttackQteTargetPos(2)).toBe(0.75);
  });

  it('scales attack QTE settings by encounter tier, difficulty, relics, oil, and froid_marais', () => {
    const baseSnap = buildHeroCombatSnapshot({
      classId: 'garde-menhir',
      rank: 1,
      hp: 140,
      maxHp: 140,
      difficulty: 'veilleur',
    });

    const wayside = computeAttackQteSettings({
      snapshot: baseSnap,
      encounterTier: 'wayside',
    });
    const shrine = computeAttackQteSettings({
      snapshot: baseSnap,
      encounterTier: 'shrine',
    });
    const boss = computeAttackQteSettings({
      snapshot: baseSnap,
      encounterTier: 'boss',
    });

    expect(wayside.tolerance).toBeGreaterThan(shrine.tolerance);
    expect(shrine.tolerance).toBeGreaterThan(boss.tolerance);
    expect(wayside.beatDuration).toBeGreaterThan(shrine.beatDuration);
    expect(shrine.beatDuration).toBeGreaterThan(boss.beatDuration);

    const recit = computeAttackQteSettings({
      snapshot: buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        difficulty: 'recit',
      }),
      encounterTier: 'shrine',
    });
    const annwn = computeAttackQteSettings({
      snapshot: buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        difficulty: 'annwn',
      }),
      encounterTier: 'shrine',
    });
    expect(recit.tolerance).toBeGreaterThan(shrine.tolerance);
    expect(annwn.tolerance).toBeLessThan(shrine.tolerance);

    const boosted = computeAttackQteSettings({
      snapshot: buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        relics: ['compas_amers'],
        lanternOilBoostTurns: 2,
      }),
      encounterTier: 'shrine',
    });
    expect(boosted.tolerance).toBeGreaterThan(shrine.tolerance);

    const coldUncountered = computeAttackQteSettings({
      snapshot: buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        playerAfflictions: ['froid_marais'],
      }),
      encounterTier: 'shrine',
    });
    const coldCountered = computeAttackQteSettings({
      snapshot: buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        playerAfflictions: ['froid_marais'],
        relics: ['torc_tumulus'],
      }),
      encounterTier: 'shrine',
    });
    expect(coldUncountered.tolerance).toBeLessThan(shrine.tolerance);
    expect(coldUncountered.beatDuration).toBeGreaterThan(shrine.beatDuration);
    expect(coldCountered.tolerance).toBeCloseTo(shrine.tolerance, 5);
    expect(coldCountered.beatDuration).toBeCloseTo(shrine.beatDuration, 5);
  });
});

describe('Defense Windows (Parry & Dodge) and Evaluation', () => {
  it('maintains nested window invariants (dodgeStart < parryStart < parryEnd < dodgeEnd)', () => {
    const tiers = ['wayside', 'shrine', 'boss'] as const;
    const diffs = ['recit', 'veilleur', 'annwn'] as const;

    for (const tier of tiers) {
      for (const difficulty of diffs) {
        const w = computeDefenseWindows({
          snapshot: buildHeroCombatSnapshot({
            classId: 'garde-menhir',
            rank: 3,
            hp: 140,
            maxHp: 140,
            difficulty,
          }),
          encounterKind: tier === 'boss' ? 'boss' : 'wayside',
          encounterTier: tier,
          isBossEncounter: tier === 'boss',
          bossPhase: 2,
        });
        expect(w.dodgeStart).toBeLessThan(w.parryStart);
        expect(w.parryStart).toBeLessThan(w.parryEnd);
        expect(w.parryEnd).toBeLessThan(w.dodgeEnd);
        expect(w.dodgeEnd).toBeLessThanOrEqual(0.96);
      }
    }
  });

  it('widens defense windows with Guard, Lantern Oil, and Echo of Saint-Michel in Boss P2', () => {
    const base = computeDefenseWindows({
      snapshot: buildHeroCombatSnapshot({
        classId: 'barde-tisseur',
        rank: 5,
        hp: 120,
        maxHp: 120,
      }),
      encounterKind: 'boss',
      encounterTier: 'boss',
      isBossEncounter: true,
      bossPhase: 2,
    });
    const buffed = computeDefenseWindows({
      snapshot: buildHeroCombatSnapshot({
        classId: 'barde-tisseur',
        rank: 5,
        hp: 120,
        maxHp: 120,
        guardActive: true,
        lanternOilBoostTurns: 1,
        relics: ['echo_saint_michel'],
      }),
      encounterKind: 'boss',
      encounterTier: 'boss',
      isBossEncounter: true,
      bossPhase: 2,
    });

    expect(buffed.parryEnd - buffed.parryStart).toBeGreaterThan(
      base.parryEnd - base.parryStart
    );
    expect(buffed.dodgeEnd - buffed.dodgeStart).toBeGreaterThan(
      base.dodgeEnd - base.dodgeStart
    );
    expect(base.tierLabel).toBe('BOSS · PHASE II');
  });

  it('evaluates parry, dodge, crimson unblockable, too-early ignore, and counter trigger', () => {
    const baseInput = {
      parryWindowStart: 0.7,
      parryWindowEnd: 0.84,
      dodgeWindowStart: 0.64,
      dodgeWindowEnd: 0.88,
      parriesLanded: 0,
      beatIndex: 0,
      totalBeats: 2,
      currentEnemyHitLanded: false,
      currentEnemyParryableBeats: 2,
    };

    // Input before 0.18 is ignored without consuming attempt
    const tooEarly = evaluateDefenseInput({
      ...baseInput,
      kind: 'parry',
      attackKind: 'parryable',
      progress: DEFENSE_MIN_INPUT_PROGRESS - 0.01,
    });
    expect(tooEarly.outcome).toBe('ignored_too_early');
    expect(tooEarly.consumedAttempt).toBe(false);

    // Parry on crimson_unblockable ALWAYS fails
    const crimsonParry = evaluateDefenseInput({
      ...baseInput,
      kind: 'parry',
      attackKind: 'crimson_unblockable',
      progress: 0.76,
    });
    expect(crimsonParry.outcome).toBe('unblockable_hit');
    expect(crimsonParry.hitLanded).toBe(true);

    // Dodge on crimson_unblockable inside window SUCCEEDS
    const crimsonDodge = evaluateDefenseInput({
      ...baseInput,
      kind: 'dodge',
      attackKind: 'crimson_unblockable',
      progress: 0.76,
    });
    expect(crimsonDodge.outcome).toBe('dodge_success');
    expect(crimsonDodge.hitLanded).toBe(false);

    // Parry early / late misses
    expect(
      evaluateDefenseInput({
        ...baseInput,
        kind: 'parry',
        attackKind: 'parryable',
        progress: 0.5,
      }).outcome
    ).toBe('parry_early');
    expect(
      evaluateDefenseInput({
        ...baseInput,
        kind: 'parry',
        attackKind: 'parryable',
        progress: 0.9,
      }).outcome
    ).toBe('parry_late');

    // Beat 1 parry does not trigger counter yet; Beat 2 final parry triggers counter!
    const beat1Parry = evaluateDefenseInput({
      ...baseInput,
      kind: 'parry',
      attackKind: 'parryable',
      progress: 0.77,
    });
    expect(beat1Parry.outcome).toBe('parry_perfect');
    expect(beat1Parry.nextParries).toBe(1);
    expect(beat1Parry.willCounter).toBe(false);

    const beat2Parry = evaluateDefenseInput({
      ...baseInput,
      kind: 'parry',
      attackKind: 'parryable',
      progress: 0.77,
      parriesLanded: 1,
      beatIndex: 1,
    });
    expect(beat2Parry.outcome).toBe('parry_perfect');
    expect(beat2Parry.nextParries).toBe(2);
    expect(beat2Parry.willCounter).toBe(true);

    // If a prior hit landed, counter cannot trigger even on last beat parry
    const taintedParry = evaluateDefenseInput({
      ...baseInput,
      kind: 'parry',
      attackKind: 'parryable',
      progress: 0.77,
      parriesLanded: 1,
      beatIndex: 1,
      currentEnemyHitLanded: true,
    });
    expect(taintedParry.willCounter).toBe(false);
  });
});

describe('Feints, Micro-Slowmo & Accessibility Presets (Phase 1 Ready)', () => {
  it('triggers feint stutter once at progress >= 0.45 and snaps beat rate after feint', () => {
    expect(shouldTriggerFeintStutter(true, false, FEINT_TRIGGER_PROGRESS - 0.01)).toBe(
      false
    );
    expect(shouldTriggerFeintStutter(true, false, FEINT_TRIGGER_PROGRESS)).toBe(
      true
    );
    expect(shouldTriggerFeintStutter(true, true, 0.6)).toBe(false);
    expect(shouldTriggerFeintStutter(false, false, 0.6)).toBe(false);

    const normalRate = computeTelegraphBeatRateScale({
      beatResolved: false,
      progress: 0.3,
      dodgeWindowStart: 0.64,
      parryWindowEnd: 0.84,
      feintBeat: false,
      feintStutterDone: false,
      beatSlowMo: 0.78,
    });
    expect(normalRate.inMicroSlowMo).toBe(false);
    expect(normalRate.beatRateScale).toBe(1.0);

    const sweetSpotFeintRate = computeTelegraphBeatRateScale({
      beatResolved: false,
      progress: 0.72,
      dodgeWindowStart: 0.64,
      parryWindowEnd: 0.84,
      feintBeat: true,
      feintStutterDone: true,
      beatSlowMo: 0.78,
    });
    expect(sweetSpotFeintRate.inMicroSlowMo).toBe(true);
    expect(sweetSpotFeintRate.beatRateScale).toBeCloseTo(
      0.78 * FEINT_POST_STUTTER_SNAP,
      5
    );
  });

  it('scales windows across all 4 accessibility presets (standard, wide_windows, assisted, tactical_auto)', () => {
    const modes: CombatAccessibilityMode[] = [
      'standard',
      'wide_windows',
      'assisted',
      'tactical_auto',
    ];
    for (const mode of modes) {
      expect(getQteAccessibilityPreset(mode)).toEqual(
        QTE_ACCESSIBILITY_PRESETS[mode]
      );
    }

    const qteStandard = computeAttackQteSettings({
      snapshot: buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        accessibilityMode: 'standard',
      }),
      encounterTier: 'shrine',
    });
    const qteWide = computeAttackQteSettings({
      snapshot: buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        accessibilityMode: 'wide_windows',
      }),
      encounterTier: 'shrine',
    });
    const qteAssisted = computeAttackQteSettings({
      snapshot: buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        accessibilityMode: 'assisted',
      }),
      encounterTier: 'shrine',
    });
    const qteAuto = computeAttackQteSettings({
      snapshot: buildHeroCombatSnapshot({
        classId: 'garde-menhir',
        rank: 1,
        hp: 140,
        maxHp: 140,
        accessibilityMode: 'tactical_auto',
      }),
      encounterTier: 'shrine',
    });

    expect(qteAssisted.tolerance).toBeGreaterThan(qteWide.tolerance);
    expect(qteWide.tolerance).toBeGreaterThan(qteStandard.tolerance);
    expect(qteAuto.beatDuration).toBeLessThan(qteStandard.beatDuration);
    expect(QTE_ACCESSIBILITY_PRESETS.tactical_auto.autoResolveAttack).toBe('good');
    expect(QTE_ACCESSIBILITY_PRESETS.tactical_auto.autoResolveDefense).toBe('dodge');

    const defStandard = computeDefenseWindows({
      snapshot: buildHeroCombatSnapshot({
        classId: 'passeur-ecume',
        rank: 1,
        hp: 115,
        maxHp: 115,
        accessibilityMode: 'standard',
      }),
      encounterKind: 'breach',
      encounterTier: 'shrine',
      isBossEncounter: false,
      bossPhase: 1,
    });
    const defAssisted = computeDefenseWindows({
      snapshot: buildHeroCombatSnapshot({
        classId: 'passeur-ecume',
        rank: 1,
        hp: 115,
        maxHp: 115,
        accessibilityMode: 'assisted',
      }),
      encounterKind: 'breach',
      encounterTier: 'shrine',
      isBossEncounter: false,
      bossPhase: 1,
    });
    expect(defAssisted.parryEnd - defAssisted.parryStart).toBeGreaterThan(
      defStandard.parryEnd - defStandard.parryStart
    );
    expect(defAssisted.dodgeEnd - defAssisted.dodgeStart).toBeGreaterThan(
      defStandard.dodgeEnd - defStandard.dodgeStart
    );
  });
});
