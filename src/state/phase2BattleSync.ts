import type { StoreApi } from 'zustand';
import { CODEX_BESTIARY, CODEX_BESTIARY_BY_ID } from '../config/codex';
import {
  type HeroCombatSnapshot,
  buildHeroCombatSnapshot,
} from '../config/combatSnapshot';
import type { EncounterSiteId } from '../config/worldContract';
import type {
  BattleEncounterKind,
  BattleEnemyState,
  BattleState,
  GameStore,
} from './slices/types';

// ============================================================================
// PHASE 2 BATTLE SYNC (DECOUPLED FROM battleSlice.ts & src/engine/battle/*)
// Provides:
// 1. `buildEnrichedHeroCombatSnapshot(state)` — single-call RPG combat snapshot
//    ready for Phase 1 combat engine consumption at merge time.
// 2. `attachPhase2BattleSync(store)` — idempotent Zustand subscriber syncing
//    Bestiary discovery/defeats, combat Écus loot, active meal buff ticks,
//    relic safeguards, and quest step progression without touching battleSlice.
// ============================================================================

export const BATTLE_ECUS_REWARD_BY_TIER: Readonly<
  Record<BattleState['encounterTier'], number>
> = {
  wayside: 25,
  shrine: 55,
  boss: 120,
};

interface ActiveBattleSnapshot {
  battleId: number;
  encounterKind: BattleEncounterKind;
  encounterTier: BattleState['encounterTier'];
  waysideSiteId: EncounterSiteId | null;
  isBossEncounter: boolean;
  enemyIds: string[];
  sightedEnemyKeys: Set<string>;
}

const attachedUnsubscribers = new WeakMap<StoreApi<GameStore>, () => void>();

function stripAccentsLower(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Resolves a BattleEnemyState into its canonical BestiaryEntryId in `CODEX_BESTIARY`.
 */
export function resolveEnemyBestiaryId(
  enemy: Pick<BattleEnemyState, 'archetypeId' | 'name'>
): string | null {
  if (enemy.archetypeId && CODEX_BESTIARY_BY_ID[enemy.archetypeId]) {
    return enemy.archetypeId;
  }

  const norm = stripAccentsLower(enemy.name ?? '');
  if (!norm) return null;

  for (const entry of CODEX_BESTIARY) {
    if (stripAccentsLower(entry.name) === norm) {
      return entry.id;
    }
  }

  if (norm.includes('sonneur')) return 'boss_sonneur_ys';
  if (norm.includes('garde-cairn') || norm.includes('cairn')) return 'garde_cairn';
  if (norm.includes('hurleur')) return 'hurleur_voile';
  if (norm.includes('lame-brume') || norm.includes('lame brume')) return 'lame_brume';
  if (norm.includes('bouee') || norm.includes('vigie')) return 'gardien_bouee_ys';
  if (norm.includes('pen-hir') || norm.includes('pen hir')) return 'sentinelle_pen_hir';
  if (norm.includes('ombre')) return 'ombre_ys';
  if (norm.includes('spectre')) return 'spectre_voile';
  return null;
}

function collectEncounterSpecialBestiaryIds(
  encounterKind: BattleEncounterKind,
  waysideSiteId: EncounterSiteId | null,
  isBossEncounter: boolean
): string[] {
  const extras: string[] = [];
  if (isBossEncounter || encounterKind === 'boss') {
    extras.push('boss_sonneur_ys');
  }
  if (encounterKind === 'sea_guardian' || waysideSiteId === 'sea_guardian') {
    extras.push('gardien_bouee_ys');
  }
  if (
    encounterKind === 'pen_hir' &&
    (!waysideSiteId || waysideSiteId === 'pen_hir_seal')
  ) {
    extras.push('sentinelle_pen_hir');
  } else if (waysideSiteId === 'pen_hir_seal') {
    extras.push('sentinelle_pen_hir');
  }
  return extras;
}

function extractEnemyBestiaryIds(battle: BattleState): string[] {
  const ids: string[] = [];
  for (const enemy of battle.enemies) {
    const resolved = resolveEnemyBestiaryId(enemy);
    if (resolved) ids.push(resolved);
  }
  const specials = collectEncounterSpecialBestiaryIds(
    battle.encounterKind,
    battle.waysideSiteId,
    battle.isBossEncounter
  );
  for (const specialId of specials) {
    if (!ids.includes(specialId)) {
      ids.push(specialId);
    }
  }
  return ids;
}

/**
 * Builds an enriched `HeroCombatSnapshot` combining base combat state with all
 * Phase 2 derived RPG inputs (level 1->30+, 5 attributes, talent passives,
 * equipment + forge + domain runes, cooking buff, domain affinities).
 * Ready for direct consumption by Phase 1 combat formulas (`battleMath.ts`).
 */
export function buildEnrichedHeroCombatSnapshot(
  state: GameStore
): HeroCombatSnapshot {
  const inputs = state.getHeroCombatSnapshotInputs();
  return buildHeroCombatSnapshot({
    classId: state.classId,
    hp: state.hp,
    weaponUpgradeTier: state.weaponUpgradeTier,
    breakBonusPct: state.breakBonusPct,
    relics: state.relics,
    difficulty: state.difficulty,
    veilPressure: state.veilPressure,
    battle: state.battle,
    ...inputs,
  });
}

function syncVictoryQuestsAndRelics(
  store: StoreApi<GameStore>,
  snap: ActiveBattleSnapshot
): void {
  const { encounterKind, waysideSiteId, isBossEncounter } = snap;

  const advanceIfActive = (questId: string, stepId: string) => {
    const cur = store.getState();
    if (cur.quests?.[questId]?.status === 'active') {
      cur.advanceQuestStep?.(questId, stepId, 1);
    }
  };

  // Boss: Sonneur Englouti d'Ys
  if (isBossEncounter || encounterKind === 'boss') {
    const cur = store.getState();
    if (!cur.relics.includes('eclat_menhir')) {
      cur.grantRelic('eclat_menhir');
    }
    advanceIfActive('main_act1_veille_crozon', 'step_sonneur_englouti');
  }

  // Dolmen skirmish / spectral breach
  if (
    encounterKind === 'skirmish_dolmen' ||
    encounterKind === 'breach' ||
    waysideSiteId === 'skirmish_dolmen'
  ) {
    if (encounterKind === 'breach') {
      const cur = store.getState();
      if (!cur.relics.includes('goutte_annwn')) {
        cur.grantRelic('goutte_annwn');
      }
    }
    advanceIfActive('main_act1_veille_crozon', 'step_steles_dolmen');
    advanceIfActive('side_faille_dolmen', 'gd_clear_skirmish');
  }

  // Tumulus / Crozon moor encounter
  if (encounterKind === 'barrow' || waysideSiteId === 'ws_crozon_moor') {
    if (encounterKind === 'barrow') {
      const cur = store.getState();
      if (!cur.relics.includes('torc_tumulus')) {
        cur.grantRelic('torc_tumulus');
      }
    }
    advanceIfActive('side_tumulus_landes', 'tt_purify_moor');
    advanceIfActive('faction_abbaye_registre', 'fa_purify_moor');
  }

  // Sea Guardian Buoy
  if (encounterKind === 'sea_guardian' || waysideSiteId === 'sea_guardian') {
    advanceIfActive('class_passeur_ecume_ch1', 'pe_sea_guardian');
    advanceIfActive('faction_veilleurs_fanal', 'fv_clear_buoy');
  }

  // Pen-Hir Seal (1st Seal of Finistère)
  const isPenHirSeal =
    waysideSiteId === 'pen_hir_seal' ||
    (encounterKind === 'pen_hir' && !waysideSiteId);
  if (isPenHirSeal) {
    const cur = store.getState();
    if (!cur.relics.includes('ecaille_pen_hir')) {
      cur.grantRelic('ecaille_pen_hir');
    }
    advanceIfActive('main_act1_veille_crozon', 'step_pen_hir_sceau');
    advanceIfActive('bounty_pen_hir', 'bph_break_seal');
  }

  // Pen-Hir Sea Ambush
  if (waysideSiteId === 'pen_hir_sea_ambush') {
    advanceIfActive('side_epave_tas_pois', 'etp_clear_ambush');
  }

  // Pen-Hir Cliff / Road Wayside
  if (
    waysideSiteId === 'pen_hir_wayside_1' ||
    waysideSiteId === 'ws_penhir_west_road' ||
    waysideSiteId === 'ws_penhir_cliff_cairn'
  ) {
    advanceIfActive('side_vigie_nolwenn', 'vn_clear_path');
  }

  // Yeun Elez & Roc'h Ruz Seals (Act IV)
  if (encounterKind === 'yeun_elez') {
    const cur = store.getState();
    if (!cur.relics.includes('tourbe_yeun')) {
      cur.grantRelic('tourbe_yeun');
    }
    advanceIfActive('bounty_yeun_elez', 'bye_seal_youdig');
  }
  if (encounterKind === 'roch_ruz') {
    const cur = store.getState();
    if (!cur.relics.includes('quartz_roch_ruz')) {
      cur.grantRelic('quartz_roch_ruz');
    }
    advanceIfActive('bounty_roch_ruz', 'brr_seal_quartz');
  }
}

/**
 * Attaches an idempotent Zustand subscriber bridging `battleSlice` transitions
 * with Phase 2 Codex Bestiary, Écus loot, active meal buff duration, relics,
 * and Quest progression without modifying `battleSlice.ts`.
 */
export function attachPhase2BattleSync(store: StoreApi<GameStore>): () => void {
  const existing = attachedUnsubscribers.get(store);
  if (existing) {
    return existing;
  }

  let battleSeq = 0;
  let activeSnap: ActiveBattleSnapshot | null = null;
  let victoryHandledForBattleId = -1;
  let isSyncing = false;

  const unsubscribe = store.subscribe((next, prev) => {
    if (isSyncing) return;

    const prevBattle = prev.battle;
    const nextBattle = next.battle;

    // 1. Battle start transition (!prev.active && next.active)
    if (!prevBattle.active && nextBattle.active) {
      const battleId = ++battleSeq;
      const enemyIds = extractEnemyBestiaryIds(nextBattle);
      activeSnap = {
        battleId,
        encounterKind: nextBattle.encounterKind,
        encounterTier: nextBattle.encounterTier,
        waysideSiteId: nextBattle.waysideSiteId,
        isBossEncounter: nextBattle.isBossEncounter,
        enemyIds,
        sightedEnemyKeys: new Set(enemyIds),
      };

      isSyncing = true;
      try {
        for (const bestiaryId of activeSnap.sightedEnemyKeys) {
          store.getState().recordCodexBestiary?.(bestiaryId, 0);
        }
      } finally {
        isSyncing = false;
      }
    } else if (nextBattle.active && activeSnap) {
      // Capture any mid-battle boss reinforcements (e.g. Phase II Lame-Brume summon)
      const latestIds = extractEnemyBestiaryIds(nextBattle);
      activeSnap.enemyIds = latestIds;
      const newlySighted = latestIds.filter(
        (id) => !activeSnap!.sightedEnemyKeys.has(id)
      );
      if (newlySighted.length > 0) {
        isSyncing = true;
        try {
          for (const id of newlySighted) {
            activeSnap.sightedEnemyKeys.add(id);
            store.getState().recordCodexBestiary?.(id, 0);
          }
        } finally {
          isSyncing = false;
        }
      }
    }

    // 2. Victory transition:
    //    - Path A (normal gameplay / direct phase test): phase enters 'VICTORY'
    //    - Path B (direct store.endBattle(true) without phase='VICTORY'):
    //      battle goes active -> inactive with a fresh non-null lastVictoryRewards
    const enteredVictoryPhase =
      nextBattle.phase === 'VICTORY' && prevBattle.phase !== 'VICTORY';
    const endedDirectlyWithVictoryRewards =
      prevBattle.active &&
      !nextBattle.active &&
      nextBattle.lastVictoryRewards !== null &&
      nextBattle.lastVictoryRewards !== prevBattle.lastVictoryRewards;

    if (enteredVictoryPhase || endedDirectlyWithVictoryRewards) {
      const snap: ActiveBattleSnapshot =
        activeSnap ?? {
          battleId: ++battleSeq,
          encounterKind: nextBattle.encounterKind,
          encounterTier: nextBattle.encounterTier,
          waysideSiteId: nextBattle.waysideSiteId,
          isBossEncounter: nextBattle.isBossEncounter,
          enemyIds: extractEnemyBestiaryIds(
            nextBattle.enemies.length > 0 ? nextBattle : prevBattle
          ),
          sightedEnemyKeys: new Set<string>(),
        };

      if (victoryHandledForBattleId !== snap.battleId) {
        victoryHandledForBattleId = snap.battleId;
        isSyncing = true;
        try {
          const cur = store.getState();

          // A. Record defeated enemies in Bestiary
          for (const bestiaryId of snap.enemyIds) {
            cur.recordCodexBestiary?.(bestiaryId, 1);
          }

          // B. Award Écus loot scaled by encounter tier + ecusGainBonusPct
          const baseEcus = snap.isBossEncounter
            ? BATTLE_ECUS_REWARD_BY_TIER.boss
            : BATTLE_ECUS_REWARD_BY_TIER[snap.encounterTier] ??
              BATTLE_ECUS_REWARD_BY_TIER.wayside;
          const ecusBonusPct = cur.getDerivedHeroStats?.().ecusGainBonusPct ?? 0;
          const ecusEarned = Math.max(
            1,
            Math.round(baseEcus * (1 + Math.max(0, ecusBonusPct) / 100))
          );
          cur.addEcus?.(ecusEarned, 'Butin de combat');

          // C. Tick active Breton meal buff combat counter
          cur.tickMealBuffAfterCombat?.();

          // D. Advance / complete related quests and ensure key relics
          syncVictoryQuestsAndRelics(store, snap);
        } finally {
          isSyncing = false;
        }
      }
    }

    // 3. Clear cached active battle snapshot once battle closes completely
    if (prevBattle.active && !nextBattle.active) {
      activeSnap = null;
    }
  });

  const wrappedUnsub = () => {
    unsubscribe();
    attachedUnsubscribers.delete(store);
  };
  attachedUnsubscribers.set(store, wrappedUnsub);
  return wrappedUnsub;
}
