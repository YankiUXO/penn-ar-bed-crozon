import { BOUNTIES_CATALOG, BOUNTY_LIST, type BountyId } from '../../config/bounties';
import type { ClassId } from '../../config/classes';
import {
  CODEX_BESTIARY_BY_ID,
  CODEX_NPCS_BY_ID,
  createInitialCodexState,
  recordBestiarySighting,
  recordHerbDiscovery,
  recordLoreAndLinkedClue,
  recordNpcClue,
} from '../../config/codex';
import { type ConsumableId, addConsumable } from '../../config/consumables';
import {
  DEFAULT_MAIN_QUEST_ID,
  FACTIONS_CATALOG,
  FACTION_IDS,
  FACTION_TIER_LABELS_FR,
  QUESTS_CATALOG,
  type QuestDef,
  adjustFactionReputation,
  advanceQuestProgress,
  completeQuestEntry,
  createInitialFactionReputation,
  createInitialQuestMap,
  failQuestEntry,
  getFactionTier,
  getPinnedQuestObjective,
  pickDefaultPinnedQuestId,
  startQuestEntry,
  unlockQuestEntry,
} from '../../config/quests';
import { soundEngine } from '../../engine/audio/soundEngine';
import { eventBus } from '../eventBus';
import {
  type LogbookEntry,
  type QuestSlice,
  type SliceCreator,
  type TutorialId,
  addEssence,
} from './types';

const CONSUMABLE_ID_SET = new Set<string>([
  'cidre_ker_ys',
  'baume_tourbe',
  'huile_lanterne',
  'sel_iroise',
]);

function formatLogTimestamp(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function getInitialQuestState(classId: ClassId = 'passeur-ecume') {
  const quests = createInitialQuestMap(classId);
  return {
    bountyBoardRead: false,
    acceptedBounties: [] as BountyId[],
    xpClaimedBounties: [] as BountyId[],
    logbook: [] as LogbookEntry[],
    seenTutorials: [] as TutorialId[],
    activeTutorialId: null as TutorialId | null,
    quests,
    pinnedQuestId: pickDefaultPinnedQuestId(quests) ?? DEFAULT_MAIN_QUEST_ID,
    factionReputation: createInitialFactionReputation(),
    codex: createInitialCodexState(),
  };
}

export const createQuestSlice: SliceCreator<QuestSlice> = (set, get) => {
  const distributeQuestRewards = (def: QuestDef) => {
    const r = def.rewards;
    const rewardParts: string[] = [];

    if (r.xp > 0) {
      get().grantXp(r.xp, def.title);
      rewardParts.push(`+${r.xp} XP`);
    }

    if (r.ecus > 0) {
      if (typeof get().addEcus === 'function') {
        get().addEcus(r.ecus, def.title);
      } else {
        set((s) => ({ ecus: s.ecus + r.ecus }));
      }
      rewardParts.push(`+${r.ecus} Écus`);
    }

    if (r.essenceYs && r.essenceYs > 0) {
      const bonusEssence = r.essenceYs;
      set((s) => ({ essenceYs: addEssence(s.essenceYs, bonusEssence) }));
      rewardParts.push(`+${bonusEssence} Essence`);
    }

    if (r.items && r.items.length > 0) {
      for (const itemId of r.items) {
        if (CONSUMABLE_ID_SET.has(itemId)) {
          set((s) => ({
            consumables: addConsumable(s.consumables, itemId as ConsumableId, 1),
          }));
        } else {
          get().grantItem(itemId);
        }
      }
    }

    if (r.equipmentIds && r.equipmentIds.length > 0) {
      for (const eqId of r.equipmentIds) {
        get().grantEquipment?.(eqId, false);
      }
    }

    if (r.relicId) {
      get().grantRelic(r.relicId);
    }

    if (r.reputation) {
      get().adjustReputation(r.reputation);
    }

    if (r.unlocksZoneId) {
      const targetZone = r.unlocksZoneId;
      set((s) =>
        s.unlockedSeaLanes.includes(targetZone)
          ? s
          : { unlockedSeaLanes: [...s.unlockedSeaLanes, targetZone] }
      );
      eventBus.emit('OPEN_SEA_UNLOCKED', { reason: def.title });
    }

    soundEngine.playQuestUpdate();
    const rewardSummary = rewardParts.length > 0 ? ` (${rewardParts.join(', ')})` : '';
    get().addLogbookEntry({
      id: `quest_done_${def.id}`,
      title: `Quête accomplie : ${def.title}`,
      summary: `${def.summary}${rewardSummary}`,
      category: def.category === 'bounty' ? 'combat' : 'exploration',
    });
    get().pushToast(`Quête accomplie : ${def.title}${rewardSummary}`, 'amber');
  };

  return {
    ...getInitialQuestState(),

    acceptBounty: (id) => {
      const s = get();
      if (!s.acceptedBounties.includes(id)) {
        set({ acceptedBounties: [...s.acceptedBounties, id], bountyBoardRead: true });
        eventBus.emit('BOUNTY_ACCEPTED', { bountyId: id, title: BOUNTIES_CATALOG[id].title });
      }
      if (get().quests[id]?.status === 'available') {
        get().startQuest(id);
      }
    },

    acceptAllBounties: () => {
      const s = get();
      let nextQuests = s.quests;
      for (const b of BOUNTY_LIST) {
        if (nextQuests[b.id]?.status === 'available') {
          nextQuests = startQuestEntry(nextQuests, b.id);
        }
      }
      set({
        acceptedBounties: BOUNTY_LIST.map((b) => b.id),
        bountyBoardRead: true,
        quests: nextQuests,
        pinnedQuestId: s.pinnedQuestId ?? pickDefaultPinnedQuestId(nextQuests),
      });
    },

    addLogbookEntry: (entry) =>
      set((s) => {
        if (s.logbook.some((e) => e.id === entry.id)) return s;
        eventBus.emit('LOGBOOK_UPDATED', { title: entry.title });
        return {
          logbook: [{ ...entry, timestamp: formatLogTimestamp() }, ...s.logbook].slice(0, 64),
        };
      }),

    triggerTutorial: (id) =>
      set((s) =>
        s.seenTutorials.includes(id) || s.activeTutorialId === id
          ? s
          : { activeTutorialId: id }
      ),

    markTutorialSeen: (id) =>
      set((s) => ({
        seenTutorials: s.seenTutorials.includes(id) ? s.seenTutorials : [...s.seenTutorials, id],
        activeTutorialId: s.activeTutorialId === id ? null : s.activeTutorialId,
      })),

    dismissActiveTutorial: () => {
      const id = get().activeTutorialId;
      if (id) get().markTutorialSeen(id);
    },

    unlockQuest: (questId) => {
      const s = get();
      const nextQuests = unlockQuestEntry(s.quests, questId);
      if (nextQuests === s.quests) return;
      set({ quests: nextQuests });
      const def = QUESTS_CATALOG[questId];
      if (def) {
        soundEngine.playQuestUpdate();
        get().pushToast(`Nouvelle quête disponible : ${def.title}`, 'cyan');
      }
    },

    startQuest: (questId) => {
      const s = get();
      const nextQuests = startQuestEntry(s.quests, questId);
      if (nextQuests === s.quests) return false;

      const def = QUESTS_CATALOG[questId];
      const nextPinned = s.pinnedQuestId ?? questId;
      const shouldAddBounty =
        Boolean(def?.bountyId) && !s.acceptedBounties.includes(def!.bountyId!);

      set({
        quests: nextQuests,
        pinnedQuestId: nextPinned,
        ...(shouldAddBounty
          ? {
              acceptedBounties: [...s.acceptedBounties, def!.bountyId!],
              bountyBoardRead: true,
            }
          : {}),
      });

      if (shouldAddBounty && def?.bountyId) {
        eventBus.emit('BOUNTY_ACCEPTED', {
          bountyId: def.bountyId,
          title: BOUNTIES_CATALOG[def.bountyId].title,
        });
      }

      if (def) {
        soundEngine.playQuestUpdate();
        get().addLogbookEntry({
          id: `quest_start_${def.id}`,
          title: `Quête acceptée : ${def.title}`,
          summary: def.steps[0]?.description ?? def.summary,
          category: 'exploration',
        });
        get().pushToast(`Quête acceptée : ${def.title}`, 'cyan');
      }
      return true;
    },

    advanceQuestStep: (questId, stepId, amount = 1) => {
      const s = get();
      const def = QUESTS_CATALOG[questId];
      const prevEntry = s.quests[questId];
      if (!def || !prevEntry || prevEntry.status !== 'active') {
        return { updated: false, completed: false };
      }

      const nextQuests = advanceQuestProgress(s.quests, questId, stepId, amount);
      if (nextQuests === s.quests) {
        return { updated: false, completed: false };
      }

      const completed = nextQuests[questId]?.status === 'completed';
      const nextPinned =
        completed && s.pinnedQuestId === questId
          ? pickDefaultPinnedQuestId(nextQuests)
          : s.pinnedQuestId;

      set({ quests: nextQuests, pinnedQuestId: nextPinned });

      if (completed) {
        distributeQuestRewards(def);
      } else {
        soundEngine.playQuestUpdate();
        const nextEntry = nextQuests[questId];
        const nextStep = def.steps[nextEntry.currentStepIndex];
        if (nextStep) {
          get().pushToast(`${def.title} · ${nextStep.title}`, 'cyan');
        }
      }

      return { updated: true, completed };
    },

    completeQuest: (questId) => {
      const s = get();
      const def = QUESTS_CATALOG[questId];
      const prevEntry = s.quests[questId];
      if (
        !def ||
        !prevEntry ||
        (prevEntry.status !== 'active' && prevEntry.status !== 'available')
      ) {
        return false;
      }

      const nextQuests = completeQuestEntry(s.quests, questId);
      if (nextQuests === s.quests) return false;

      const nextPinned =
        s.pinnedQuestId === questId
          ? pickDefaultPinnedQuestId(nextQuests)
          : s.pinnedQuestId;

      set({ quests: nextQuests, pinnedQuestId: nextPinned });
      distributeQuestRewards(def);
      return true;
    },

    failQuest: (questId) => {
      const s = get();
      const nextQuests = failQuestEntry(s.quests, questId);
      if (nextQuests === s.quests) return false;

      const nextPinned =
        s.pinnedQuestId === questId
          ? pickDefaultPinnedQuestId(nextQuests)
          : s.pinnedQuestId;
      set({ quests: nextQuests, pinnedQuestId: nextPinned });

      const def = QUESTS_CATALOG[questId];
      if (def) {
        get().pushToast(`Quête échouée : ${def.title}`, 'danger');
      }
      return true;
    },

    pinQuest: (questId) => {
      if (questId === null) {
        set({ pinnedQuestId: null });
        return;
      }
      const entry = get().quests[questId];
      if (entry && entry.status === 'active') {
        set({ pinnedQuestId: questId });
        const def = QUESTS_CATALOG[questId];
        if (def) {
          get().pushToast(`Objectif suivi : ${def.title}`, 'info');
        }
      }
    },

    getPinnedObjective: () => {
      const s = get();
      return getPinnedQuestObjective(s.quests, s.pinnedQuestId, s.zoneId);
    },

    adjustReputation: (deltas) => {
      const s = get();
      const prev = s.factionReputation;
      const next = adjustFactionReputation(prev, deltas);
      if (next === prev) return;
      set({ factionReputation: next });

      for (const fid of FACTION_IDS) {
        const prevTier = getFactionTier(prev[fid]);
        const nextTier = getFactionTier(next[fid]);
        if (prevTier !== nextTier) {
          const faction = FACTIONS_CATALOG[fid];
          const isPositive = next[fid] > prev[fid];
          get().pushToast(
            `${faction.shortName} : rang ${FACTION_TIER_LABELS_FR[nextTier]}`,
            isPositive ? 'cyan' : 'amber'
          );
        }
      }
    },

    recordCodexBestiary: (enemyId, defeatedDelta = 0) => {
      const s = get();
      const wasDiscovered = s.codex.discoveredBestiaryIds.includes(enemyId);
      const nextCodex = recordBestiarySighting(s.codex, enemyId, defeatedDelta);
      if (nextCodex === s.codex) return;
      set({ codex: nextCodex });
      if (!wasDiscovered && CODEX_BESTIARY_BY_ID[enemyId]) {
        get().pushToast(`Codex · Bestiaire : ${CODEX_BESTIARY_BY_ID[enemyId].name}`, 'cyan');
      }
    },

    recordCodexHerb: (herbId) => {
      const s = get();
      const nextCodex = recordHerbDiscovery(s.codex, herbId);
      if (nextCodex === s.codex) return;
      set({ codex: nextCodex });
    },

    recordCodexLore: (loreId) => {
      const s = get();
      const nextCodex = recordLoreAndLinkedClue(s.codex, loreId);
      if (nextCodex === s.codex) return;
      set({ codex: nextCodex });
    },

    recordCodexNpcClue: (npcId, clueId) => {
      const s = get();
      const prevClues = s.codex.discoveredNpcClues[npcId] ?? [];
      const nextCodex = recordNpcClue(s.codex, npcId, clueId);
      if (nextCodex === s.codex) return;
      set({ codex: nextCodex });
      const nextClues = nextCodex.discoveredNpcClues[npcId] ?? [];
      if (clueId && nextClues.length > prevClues.length && CODEX_NPCS_BY_ID[npcId]) {
        get().pushToast(
          `Carnet social · Indice découvert sur ${CODEX_NPCS_BY_ID[npcId].shortName}`,
          'cyan'
        );
      }
    },
  };
};
