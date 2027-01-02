import { getDifficultyConfig, type DifficultyId } from '../../config/difficulty';
import type { AfflictionId } from '../../config/relics';
import type { EncounterSiteId } from '../../config/worldContract';
import type {
  BattleAttackKind,
  BattleEncounterKind,
  BattleEnemyState,
} from '../../state/gameStore';

// ============================================================================
// ENEMY AI: Intent pools, archetypes, guard/synergy patterns & boss phases
// Pure TypeScript module — zero Zustand/audio/Three.js dependencies.
// ============================================================================

export interface EnemyIntentDef {
  name: string;
  beats: number;
  damage: number;
  beatKinds: BattleAttackKind[];
  beatTempos?: ReadonlyArray<'normal' | 'feint'>;
}

export const BOSS_PHASE1_INTENTS: EnemyIntentDef[] = [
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

export const BOSS_PHASE2_INTENTS: EnemyIntentDef[] = [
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

export const ENEMY_INTENT_POOLS: EnemyIntentDef[][] = [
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

export function isPenHirEncounter(
  encounterKind: BattleEncounterKind,
  waysideSiteId?: EncounterSiteId | null
): boolean {
  return (
    encounterKind === 'pen_hir' ||
    waysideSiteId === 'pen_hir_seal' ||
    waysideSiteId === 'pen_hir_wayside_1'
  );
}

export function getEnemyIntentPool(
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

export function clearGuardLinksFor(
  enemies: BattleEnemyState[],
  targetId: string
): void {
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

export function pickGuardTargetIndex(
  enemies: ReadonlyArray<BattleEnemyState>,
  cairnIdx: number
): number {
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

export function isLameBrumeChainActive(
  enemy: Pick<BattleEnemyState, 'archetypeId'>,
  playerStatus: {
    playerMarkedTurns: number;
    playerAfflictions: ReadonlyArray<AfflictionId>;
  }
): boolean {
  return (
    enemy.archetypeId === 'lame_brume' &&
    (playerStatus.playerMarkedTurns > 0 ||
      playerStatus.playerAfflictions.length > 0)
  );
}

export function resolveEnemyIntentDef(
  enemy: Pick<
    BattleEnemyState,
    'isBoss' | 'intentName' | 'slotIndex' | 'archetypeId'
  >,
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
    const baseTempos =
      base.beatTempos ?? base.beatKinds.map(() => 'normal' as const);
    return {
      ...base,
      beats: base.beats + 1,
      beatKinds: [...base.beatKinds, 'parryable'],
      beatTempos: [...baseTempos, 'feint'],
    };
  }
  return base;
}

export function resolveGuardedTargetIndex(
  enemies: ReadonlyArray<BattleEnemyState>,
  idx: number
): {
  idx: number;
  interceptedBy: string | null;
  staleGuardOnOriginal: boolean;
} {
  const intended = enemies[idx];
  if (!intended || !intended.alive || !intended.guardedById) {
    return { idx, interceptedBy: null, staleGuardOnOriginal: false };
  }
  const guardIdx = enemies.findIndex(
    (e) => e.id === intended.guardedById && e.alive && !e.broken
  );
  if (guardIdx < 0 || guardIdx === idx) {
    return { idx, interceptedBy: null, staleGuardOnOriginal: true };
  }
  return {
    idx: guardIdx,
    interceptedBy: enemies[guardIdx].name,
    staleGuardOnOriginal: false,
  };
}

export function planNextTurnEnemyIntents(
  enemies: ReadonlyArray<BattleEnemyState>,
  nextTurn: number,
  bossPhase: 1 | 2,
  encounterKind: BattleEncounterKind,
  waysideSiteId?: EncounterSiteId | null
): BattleEnemyState[] {
  return enemies.map((e, i, all) => {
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
    if (
      e.archetypeId === 'garde_cairn' &&
      decCooldown === 0 &&
      livingAllies.length > 0
    ) {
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
        bossPhase === 2 ? BOSS_PHASE2_INTENTS : BOSS_PHASE1_INTENTS;
      intent = pool[(nextTurn - 1) % pool.length];
    } else {
      const pool = getEnemyIntentPool(
        e.slotIndex,
        encounterKind,
        e.archetypeId,
        waysideSiteId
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
}

export const BOSS_PHASE_TWO_HP_THRESHOLD_RATIO = 0.55;

export function findBossPhaseTwoTriggerIndex(
  isBossEncounter: boolean,
  bossPhase: 1 | 2,
  enemies: ReadonlyArray<BattleEnemyState>
): number {
  if (!isBossEncounter || bossPhase !== 1) return -1;
  return enemies.findIndex(
    (e) =>
      e.isBoss &&
      e.alive &&
      e.hp <= Math.ceil(e.maxHp * BOSS_PHASE_TWO_HP_THRESHOLD_RATIO)
  );
}

export function createBossPhaseTwoReinforcement(
  slotIdx: number,
  difficulty: DifficultyId
): BattleEnemyState {
  const diffCfg = getDifficultyConfig(difficulty);
  const reinfHp = Math.max(1, Math.round(118 * diffCfg.enemyHpMultiplier));
  return {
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
}

export function pickHurleurAffliction(
  encounterKind: BattleEncounterKind,
  waysideSiteId: EncounterSiteId | null | undefined,
  slotIndex: number,
  forSoloChant = false
): AfflictionId {
  if (
    isPenHirEncounter(encounterKind, waysideSiteId) ||
    encounterKind === 'sea_guardian'
  ) {
    return 'brulure_sel';
  }
  if (!forSoloChant && slotIndex === 0) {
    return 'brulure_sel';
  }
  return 'froid_marais';
}
