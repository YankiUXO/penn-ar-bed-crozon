import { CHARACTER_CLASSES, type ClassId } from '../../config/classes';
import type { WeaponUpgradeTier } from '../../config/forging';
import {
  CLASS_MASTERIES,
  CLASS_MASTERY_UNLOCK_RANK,
  computeRankFromXp,
} from '../../config/progression';
import { RELICS_CATALOG, type RelicId } from '../../config/relics';
import { eventBus } from '../eventBus';
import { computeEffectiveMaxHp } from '../saveSystem';
import type { HeroSlice, SliceCreator } from './types';

let rankUpBannerSeq = 0;

export function getInitialHeroState(classId: ClassId = 'passeur-ecume') {
  const cls = CHARACTER_CLASSES[classId];
  return {
    classId,
    hp: cls.stats.maxHp,
    maxHp: cls.stats.maxHp,
    stamina: cls.stats.maxStamina,
    maxStamina: cls.stats.maxStamina,
    xp: 0,
    rank: 1,
    spellReadyRatio: 1,
    inventory: [] as string[],
    relics: [] as RelicId[],
    weaponUpgradeTier: 0 as WeaponUpgradeTier,
    activeRankUpBanner: null as HeroSlice['activeRankUpBanner'],
  };
}

export const createHeroSlice: SliceCreator<HeroSlice> = (set, get) => ({
  ...getInitialHeroState(),

  selectClass: (classId) => {
    const cls = CHARACTER_CLASSES[classId];
    const maxHp = computeEffectiveMaxHp(classId, get().relics, get().rank);
    set({
      classId,
      hp: maxHp,
      maxHp,
      stamina: cls.stats.maxStamina,
      maxStamina: cls.stats.maxStamina,
    });
  },

  grantRelic: (id) => {
    const s = get();
    if (s.relics.includes(id)) return;
    const nextRelics = [...s.relics, id];
    const nextMaxHp = computeEffectiveMaxHp(s.classId, nextRelics, s.rank);
    set({ relics: nextRelics, maxHp: nextMaxHp, hp: Math.min(nextMaxHp, s.hp + 15) });
    eventBus.emit('RELIC_GRANTED', { relicId: id, name: RELICS_CATALOG[id].name });
    get().pushToast(`Relique obtenue : ${RELICS_CATALOG[id].name}`, 'amber');
  },

  grantXp: (amount, sourceLabel) => {
    const s = get();
    const prevRank = s.rank;
    const nextXp = Math.max(0, Math.floor(s.xp + amount));
    const nextRank = computeRankFromXp(nextXp);
    const rankedUp = nextRank > prevRank;
    const nextMaxHp = computeEffectiveMaxHp(s.classId, s.relics, nextRank);
    // Mastery unlocks at Rank 5 (matching battleController.ts & LogbookDrawer.tsx)
    const unlockedMastery =
      rankedUp && prevRank < CLASS_MASTERY_UNLOCK_RANK && nextRank >= CLASS_MASTERY_UNLOCK_RANK;
    set({
      xp: nextXp,
      rank: nextRank,
      maxHp: nextMaxHp,
      hp: rankedUp ? nextMaxHp : Math.min(nextMaxHp, s.hp),
      activeRankUpBanner: rankedUp
        ? {
            rank: nextRank,
            title: `Rang ${nextRank}`,
            subtitle:
              unlockedMastery || nextRank === CLASS_MASTERY_UNLOCK_RANK
                ? CLASS_MASTERIES[s.classId].name
                : sourceLabel ?? 'Veilleur aguerri',
            seq: ++rankUpBannerSeq,
          }
        : s.activeRankUpBanner,
    });
    if (rankedUp) {
      eventBus.emit('RANK_UP', { prevRank, nextRank, title: `Rang ${nextRank}` });
    }
    return { rankedUp, prevRank, nextRank };
  },

  damagePlayer: (amount) =>
    set((s) => ({ hp: Math.max(0, Math.round(s.hp - amount)) })),

  healPlayer: (amount) =>
    set((s) => ({ hp: Math.min(s.maxHp, Math.round(s.hp + amount)) })),

  grantItem: (itemName) =>
    set((s) =>
      s.inventory.includes(itemName) ? s : { inventory: [...s.inventory, itemName] }
    ),

  syncHudVitals: (patch) => set((s) => ({ ...s, ...patch })),
});
