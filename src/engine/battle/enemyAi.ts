import type { WeatherId } from '../../config/atmosphere';
import {
  type CombatDomainId,
  type CombatVfxId,
  ENEMY_DOMAIN_PROFILES,
} from '../../config/combatDomains';
import { getDifficultyConfig, type DifficultyId } from '../../config/difficulty';
import type { AfflictionId } from '../../config/relics';
import type { EncounterSiteId } from '../../config/worldContract';
import type {
  BattleAttackKind,
  BattleEncounterKind,
  BattleEnemyState,
} from '../../state/gameStore';
import { hasEnemyStatus } from './battleMath';

// ============================================================================
// ENEMY AI: Intent pools, elemental domains, group synergies (guard/bolster/heal),
// interruptible Cyan charged spells, and boss Phase 2 weather/arena shifts.
// Pure TypeScript module — zero Zustand/audio/Three.js dependencies.
// ============================================================================

export interface EnemyIntentDef {
  name: string;
  beats: number;
  damage: number;
  beatKinds: BattleAttackKind[];
  beatTempos?: ReadonlyArray<'normal' | 'feint'>;
  domain?: CombatDomainId;
  isAoE?: boolean;
  vfxId?: CombatVfxId;
}

export interface ChargedSpellSpec {
  name: string;
  damage: number;
  domain: CombatDomainId;
  vfxId: CombatVfxId;
  isAoE: boolean;
}

export const CHARGED_SPELL_INTENTS: Record<string, ChargedSpellSpec> = {
  "Marée des Abysses": {
    name: 'Marée des Abysses',
    damage: 34,
    domain: 'ecume',
    vfxId: 'boss_maree_abysses',
    isAoE: true,
  },
  'Glas Runique': {
    name: 'Glas Runique',
    damage: 32,
    domain: 'voile',
    vfxId: 'boss_glas_airain',
    isAoE: true,
  },
  'Incantation du Voile': {
    name: 'Incantation du Voile',
    damage: 24,
    domain: 'voile',
    vfxId: 'slash_voile',
    isAoE: false,
  },
  'Vague Sombres d’Iroise': {
    name: 'Vague Sombres d’Iroise',
    damage: 26,
    domain: 'ecume',
    vfxId: 'boss_maree_abysses',
    isAoE: true,
  },
};

export const BOSS_PHASE1_INTENTS: EnemyIntentDef[] = [
  {
    name: "Glas d'Airain",
    beats: 2,
    damage: 22,
    beatKinds: ['parryable', 'parryable'],
    beatTempos: ['normal', 'feint'],
    domain: 'voile',
    vfxId: 'boss_glas_airain',
  },
  {
    name: 'Chaînes du Fond',
    beats: 2,
    damage: 23,
    beatKinds: ['parryable', 'crimson_unblockable'],
    beatTempos: ['normal', 'normal'],
    domain: 'ecume',
  },
  {
    name: 'Résonance Engloutie',
    beats: 2,
    damage: 24,
    beatKinds: ['parryable', 'counter_spell'],
    beatTempos: ['normal', 'normal'],
    domain: 'voile',
    vfxId: 'boss_glas_airain',
  },
];

export const BOSS_PHASE2_INTENTS: EnemyIntentDef[] = [
  {
    name: 'Onde du Glas Écarlate',
    beats: 2,
    damage: 25,
    beatKinds: ['crimson_unblockable', 'parryable'],
    beatTempos: ['normal', 'feint'],
    domain: 'voile',
    isAoE: true,
    vfxId: 'boss_glas_airain',
  },
  {
    name: 'Marée des Abysses',
    beats: 2,
    damage: 28,
    beatKinds: ['parryable', 'counter_spell'],
    beatTempos: ['normal', 'normal'],
    domain: 'ecume',
    isAoE: true,
    vfxId: 'boss_maree_abysses',
  },
  {
    name: "Carillon de l'Abîme",
    beats: 3,
    damage: 21,
    beatKinds: ['parryable', 'parryable', 'crimson_unblockable'],
    beatTempos: ['normal', 'feint', 'normal'],
    domain: 'voile',
    vfxId: 'boss_glas_airain',
  },
  {
    name: 'Déchirure du Voile',
    beats: 3,
    damage: 23,
    beatKinds: ['parryable', 'crimson_unblockable', 'counter_spell'],
    beatTempos: ['feint', 'normal', 'normal'],
    domain: 'voile',
    isAoE: true,
    vfxId: 'boss_glas_airain',
  },
];

export const HURLEUR_INTENTS: EnemyIntentDef[] = [
  {
    name: 'Crissement du Voile',
    beats: 2,
    damage: 11,
    beatKinds: ['parryable', 'parryable'],
    beatTempos: ['normal', 'normal'],
    domain: 'voile',
  },
  {
    name: 'Plainte Écarlate',
    beats: 2,
    damage: 12,
    beatKinds: ['parryable', 'crimson_unblockable'],
    beatTempos: ['normal', 'normal'],
    domain: 'voile',
  },
  {
    name: 'Chant du Glas',
    beats: 1,
    damage: 18,
    beatKinds: ['counter_spell'],
    beatTempos: ['normal'],
    domain: 'voile',
    isAoE: true,
  },
  {
    name: 'Lamentation Glacée',
    beats: 1,
    damage: 13,
    beatKinds: ['parryable'],
    beatTempos: ['normal'],
    domain: 'ecume',
  },
];

export const GARDE_CAIRN_INTENTS: EnemyIntentDef[] = [
  {
    name: 'Heurt de Granit',
    beats: 1,
    damage: 15,
    beatKinds: ['parryable'],
    beatTempos: ['feint'],
    domain: 'granit',
  },
  {
    name: 'Chute du Dolmen',
    beats: 2,
    damage: 13,
    beatKinds: ['parryable', 'parryable'],
    beatTempos: ['normal', 'feint'],
    domain: 'granit',
  },
  {
    name: 'Fissure de Quartz',
    beats: 2,
    damage: 14,
    beatKinds: ['parryable', 'crimson_unblockable'],
    beatTempos: ['normal', 'normal'],
    domain: 'granit',
    isAoE: true,
  },
];

export const LAME_BRUME_INTENTS: EnemyIntentDef[] = [
  {
    name: 'Entaille de Brume',
    beats: 2,
    damage: 12,
    beatKinds: ['parryable', 'parryable'],
    beatTempos: ['normal', 'normal'],
    domain: 'ecume',
  },
  {
    name: 'Faux-Pas du Suroît',
    beats: 2,
    damage: 13,
    beatKinds: ['parryable', 'parryable'],
    beatTempos: ['feint', 'normal'],
    domain: 'tempete',
  },
  {
    name: 'Estoc Écarlate',
    beats: 2,
    damage: 13,
    beatKinds: ['crimson_unblockable', 'parryable'],
    beatTempos: ['normal', 'normal'],
    domain: 'ecume',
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
      domain: 'voile',
    },
    {
      name: "Souffle de l'Annwn",
      beats: 2,
      damage: 17,
      beatKinds: ['parryable', 'parryable'],
      beatTempos: ['normal', 'feint'],
      domain: 'voile',
    },
    {
      name: "Faux d'Ys",
      beats: 2,
      damage: 18,
      beatKinds: ['parryable', 'crimson_unblockable'],
      beatTempos: ['normal', 'normal'],
      domain: 'voile',
    },
  ],
  [
    {
      name: "Faux d'Ys",
      beats: 2,
      damage: 16,
      beatKinds: ['parryable', 'crimson_unblockable'],
      beatTempos: ['normal', 'normal'],
      domain: 'voile',
    },
    {
      name: 'Griffe du Voile',
      beats: 1,
      damage: 19,
      beatKinds: ['parryable'],
      beatTempos: ['normal'],
      domain: 'voile',
    },
    {
      name: "Souffle de l'Annwn",
      beats: 2,
      damage: 15,
      beatKinds: ['crimson_unblockable', 'parryable'],
      beatTempos: ['normal', 'feint'],
      domain: 'ecume',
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
      domain: 'ecume',
    },
    {
      name: 'Assaut des Tas de Pois',
      beats: 2,
      damage: 19,
      beatKinds: ['parryable', 'parryable'],
      beatTempos: ['normal', 'normal'],
      domain: 'granit',
    },
    {
      name: 'Bourrasque de Falaise',
      beats: 2,
      damage: 20,
      beatKinds: ['parryable', 'counter_spell'],
      beatTempos: ['normal', 'normal'],
      domain: 'tempete',
      isAoE: true,
    },
  ],
  [
    {
      name: 'Embruns Tranchants',
      beats: 2,
      damage: 18,
      beatKinds: ['parryable', 'crimson_unblockable'],
      beatTempos: ['normal', 'normal'],
      domain: 'ecume',
      isAoE: true,
    },
    {
      name: 'Griffe de Grès',
      beats: 1,
      damage: 21,
      beatKinds: ['parryable'],
      beatTempos: ['normal'],
      domain: 'granit',
    },
    {
      name: "Ressac d'Iroise",
      beats: 2,
      damage: 18,
      beatKinds: ['crimson_unblockable', 'parryable'],
      beatTempos: ['normal', 'feint'],
      domain: 'ecume',
      isAoE: true,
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
      domain: 'voile',
    },
    {
      name: 'Vase Noyée',
      beats: 1,
      damage: 22,
      beatKinds: ['parryable'],
      beatTempos: ['normal'],
      domain: 'ecume',
    },
    {
      name: 'Étreinte de Tourbe',
      beats: 2,
      damage: 20,
      beatKinds: ['parryable', 'crimson_unblockable'],
      beatTempos: ['normal', 'normal'],
      domain: 'granit',
    },
  ],
  [
    {
      name: 'Feu-Follet Écarlate',
      beats: 2,
      damage: 18,
      beatKinds: ['parryable', 'counter_spell'],
      beatTempos: ['normal', 'normal'],
      domain: 'foyer',
    },
    {
      name: 'Ronce des Marais',
      beats: 1,
      damage: 21,
      beatKinds: ['parryable'],
      beatTempos: ['feint'],
      domain: 'voile',
    },
    {
      name: "Miasme de l'Annwn",
      beats: 2,
      damage: 19,
      beatKinds: ['crimson_unblockable', 'parryable'],
      beatTempos: ['normal', 'normal'],
      domain: 'voile',
      isAoE: true,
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
      domain: 'granit',
    },
    {
      name: "Rafale de l'Arrée",
      beats: 2,
      damage: 20,
      beatKinds: ['parryable', 'parryable'],
      beatTempos: ['normal', 'feint'],
      domain: 'tempete',
    },
    {
      name: 'Foudre des Cimes',
      beats: 2,
      damage: 22,
      beatKinds: ['parryable', 'counter_spell'],
      beatTempos: ['normal', 'normal'],
      domain: 'tempete',
      isAoE: true,
    },
  ],
  [
    {
      name: 'Givre de Quartzite',
      beats: 2,
      damage: 19,
      beatKinds: ['parryable', 'crimson_unblockable'],
      beatTempos: ['normal', 'normal'],
      domain: 'ecume',
    },
    {
      name: 'Lame du Cairn',
      beats: 1,
      damage: 23,
      beatKinds: ['parryable'],
      beatTempos: ['feint'],
      domain: 'granit',
    },
    {
      name: "Tempête de Roc'h Ruz",
      beats: 2,
      damage: 21,
      beatKinds: ['crimson_unblockable', 'parryable'],
      beatTempos: ['normal', 'normal'],
      domain: 'tempete',
      isAoE: true,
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

export function getChargedSpellForEnemy(
  enemy: Pick<BattleEnemyState, 'isBoss' | 'archetypeId'>,
  encounterKind: BattleEncounterKind
): ChargedSpellSpec {
  if (enemy.isBoss) {
    return CHARGED_SPELL_INTENTS['Marée des Abysses'];
  }
  if (encounterKind === 'sea_guardian' || enemy.archetypeId === 'ombre_ys') {
    return CHARGED_SPELL_INTENTS['Vague Sombres d’Iroise'];
  }
  if (enemy.archetypeId === 'hurleur_voile') {
    return CHARGED_SPELL_INTENTS['Glas Runique'];
  }
  return CHARGED_SPELL_INTENTS['Incantation du Voile'];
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
  return enemies.findIndex((e, i) => i !== cairnIdx && e.alive);
}

export function pickHealTargetIndex(
  enemies: ReadonlyArray<BattleEnemyState>,
  healerIdx: number
): number {
  let bestIdx = -1;
  let lowestRatio = 0.72; // Only heal allies clearly wounded (< 72% HP)
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.alive) continue;
    const ratio = e.hp / Math.max(1, e.maxHp);
    if (ratio < lowestRatio && (i !== healerIdx || ratio < 0.5)) {
      lowestRatio = ratio;
      bestIdx = i;
    }
  }
  return bestIdx;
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

export function getSilencedFallbackIntent(
  enemy: Pick<BattleEnemyState, 'isBoss' | 'slotIndex' | 'archetypeId'>,
  bossPhase: 1 | 2,
  encounterKind: BattleEncounterKind,
  waysideSiteId?: EncounterSiteId | null
): EnemyIntentDef {
  const pool = enemy.isBoss
    ? bossPhase === 2
      ? BOSS_PHASE2_INTENTS
      : BOSS_PHASE1_INTENTS
    : getEnemyIntentPool(
        enemy.slotIndex,
        encounterKind,
        enemy.archetypeId,
        waysideSiteId
      );
  const physical = pool.find((intent) => !intent.beatKinds.includes('counter_spell'));
  return (
    physical ?? {
      name: 'Frappe Désespérée',
      beats: 1,
      damage: 12,
      beatKinds: ['parryable'],
      beatTempos: ['normal'],
      domain: 'granit',
    }
  );
}

export function resolveEnemyIntentDef(
  enemy: Pick<
    BattleEnemyState,
    | 'isBoss'
    | 'intentName'
    | 'slotIndex'
    | 'archetypeId'
    | 'chargingSpellName'
    | 'chargingSpellTurns'
    | 'statuses'
  >,
  turnNumber: number,
  bossPhase: 1 | 2,
  encounterKind: BattleEncounterKind,
  lameBrumeChain = false,
  waysideSiteId?: EncounterSiteId | null
): EnemyIntentDef {
  // Unleashing a previously charged Cyan spell!
  if (
    enemy.chargingSpellName &&
    enemy.intentName === enemy.chargingSpellName
  ) {
    const spec =
      CHARGED_SPELL_INTENTS[enemy.chargingSpellName] ??
      getChargedSpellForEnemy(enemy, encounterKind);
    return {
      name: spec.name,
      beats: 1,
      damage: spec.damage,
      beatKinds: ['counter_spell'],
      beatTempos: ['normal'],
      domain: spec.domain,
      isAoE: spec.isAoE,
      vfxId: spec.vfxId,
    };
  }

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

  // Étourdi softens multi-beat combos by 1 beat when > 1 beat
  if (hasEnemyStatus(enemy.statuses, 'etourdi') && base.beats > 1) {
    return {
      ...base,
      beats: base.beats - 1,
      beatKinds: base.beatKinds.slice(0, base.beats - 1),
      beatTempos: base.beatTempos?.slice(0, base.beats - 1),
    };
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
    const isSilenced = hasEnemyStatus(e.statuses, 'silence');

    // If enemy was charging a Cyan spell and is NOT silenced or broken, unleash it this turn!
    if ((e.chargingSpellTurns ?? 0) > 0 && !isSilenced && !e.broken) {
      const spec = e.chargingSpellName
        ? (CHARGED_SPELL_INTENTS[e.chargingSpellName] ??
          getChargedSpellForEnemy(e, encounterKind))
        : getChargedSpellForEnemy(e, encounterKind);
      return {
        ...e,
        bolsteredTurns: decBolster,
        synergyCooldown: decCooldown,
        intentKind: 'attack',
        intentName: spec.name,
        intentBeats: 1,
        damagePerBeat: spec.damage,
        chargingSpellTurns: 0,
        chargingSpellName: spec.name,
        interruptible: true,
      };
    }

    // Clear stale charge if silenced or broken
    const clearedCharge = {
      chargingSpellTurns: 0,
      chargingSpellName: null as string | null,
      interruptible: false,
    };

    // Group synergy 1: Ally Heal when an ally is wounded (Hurleur or Ombre d'Ys)
    if (
      !isSilenced &&
      (e.archetypeId === 'hurleur_voile' || e.archetypeId === 'ombre_ys') &&
      decCooldown === 0 &&
      livingAllies.length > 0
    ) {
      const healIdx = pickHealTargetIndex(all, i);
      if (healIdx >= 0 && all[healIdx].hp / Math.max(1, all[healIdx].maxHp) <= 0.6) {
        return {
          ...e,
          ...clearedCharge,
          bolsteredTurns: decBolster,
          synergyCooldown: decCooldown,
          intentKind: 'ally_heal',
          intentName: 'Sève du Voile',
          intentBeats: 0,
          damagePerBeat: 0,
        };
      }
    }

    // Group synergy 2: Boss Phase 2 or Sea Guardian / Hurleur channels an interruptible Cyan charged spell
    if (
      !isSilenced &&
      decCooldown === 0 &&
      ((e.isBoss && bossPhase === 2 && nextTurn % 3 === 0) ||
        (e.archetypeId === 'hurleur_voile' && nextTurn >= 2 && nextTurn % 3 === 0) ||
        (encounterKind === 'sea_guardian' &&
          e.archetypeId === 'ombre_ys' &&
          nextTurn % 2 === 0))
    ) {
      const spec = getChargedSpellForEnemy(e, encounterKind);
      return {
        ...e,
        bolsteredTurns: decBolster,
        synergyCooldown: decCooldown,
        intentKind: 'charged_spell',
        intentName: spec.name,
        intentBeats: 0,
        damagePerBeat: spec.damage,
        chargingSpellTurns: 1,
        chargingSpellName: spec.name,
        interruptible: true,
      };
    }

    // Group synergy 3: Hurleur du Voile chants to shield/bolster allies (or hex when alone)
    if (!isSilenced && e.archetypeId === 'hurleur_voile' && decCooldown === 0) {
      const allyNeedsBuff = livingAllies.some(
        (a) => a.shieldHp <= 0 || a.bolsteredTurns <= 0
      );
      if (allyNeedsBuff || (livingAllies.length === 0 && nextTurn % 2 === 0)) {
        return {
          ...e,
          ...clearedCharge,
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

    // Group synergy 4: Garde-Cairn re-establishes guard stance when no living ally is currently guarded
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
          ...clearedCharge,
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
    const hasCyanBeat = intent.beatKinds.includes('counter_spell');
    return {
      ...e,
      ...clearedCharge,
      bolsteredTurns: decBolster,
      synergyCooldown: decCooldown,
      intentKind: 'attack',
      intentName: intent.name,
      intentBeats: intent.beats,
      damagePerBeat: intent.damage,
      interruptible: hasCyanBeat,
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

export interface BossPhaseTwoEnvironmentShift {
  weatherId: WeatherId;
  sprayIntensity: number;
  vfxId: CombatVfxId;
  ambientCallout: string;
}

export function getBossPhaseTwoEnvironmentShift(
  plateId: string
): BossPhaseTwoEnvironmentShift {
  if (plateId === 'sea_battle') {
    return {
      weatherId: 'grain',
      sprayIntensity: 0.92,
      vfxId: 'boss_maree_abysses',
      ambientCallout: "LA MER D'IROISE SE DÉCHAÎNE — MARÉE DES ABYSSES !",
    };
  }
  return {
    weatherId: 'grain',
    sprayIntensity: 0.7,
    vfxId: 'boss_glas_airain',
    ambientCallout: "ORAGE SUR LE MENHIR — LE GLAS D'YS RETENTIT !",
  };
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
    statuses: [],
    discoveredWeaknesses: [],
    primaryDomain: ENEMY_DOMAIN_PROFILES.lame_brume.primaryDomain,
    chargingSpellTurns: 0,
    chargingSpellName: null,
    interruptible: false,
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
