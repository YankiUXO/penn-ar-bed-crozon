import { BOUNTIES_CATALOG, BOUNTY_LIST, type BountyId } from '../../config/bounties';
import { eventBus } from '../eventBus';
import type { LogbookEntry, QuestSlice, SliceCreator, TutorialId } from './types';

function formatLogTimestamp(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function getInitialQuestState() {
  return {
    bountyBoardRead: false,
    acceptedBounties: [] as BountyId[],
    xpClaimedBounties: [] as BountyId[],
    logbook: [] as LogbookEntry[],
    seenTutorials: [] as TutorialId[],
    activeTutorialId: null as TutorialId | null,
  };
}

export const createQuestSlice: SliceCreator<QuestSlice> = (set, get) => ({
  ...getInitialQuestState(),

  acceptBounty: (id) => {
    const s = get();
    if (s.acceptedBounties.includes(id)) return;
    set({ acceptedBounties: [...s.acceptedBounties, id], bountyBoardRead: true });
    eventBus.emit('BOUNTY_ACCEPTED', { bountyId: id, title: BOUNTIES_CATALOG[id].title });
  },

  acceptAllBounties: () =>
    set({ acceptedBounties: BOUNTY_LIST.map((b) => b.id), bountyBoardRead: true }),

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
});
