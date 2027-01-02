import { CHARACTER_CLASSES, type ClassId } from '../../config/classes';
import {
  computeEquipmentBonuses,
  createStarterEquippedGear,
  getRelicAccessoryId,
  getStarterEquipmentIdsForClass,
} from '../../config/equipment';
import {
  type WeaponUpgradeTier,
  getWeaponUpgradeStats,
  sanitizeWeaponUpgradeTier,
} from '../../config/forging';
import {
  type EquipmentBonusesInput,
  type HeroCombatSnapshotInputs,
  type HeroDerivedStats,
  computeHeroCombatSnapshotInputs,
  computeHeroDerivedStats,
} from '../../config/heroDerivedStats';
import {
  CLASS_MASTERIES,
  CLASS_MASTERY_UNLOCK_RANK,
  HERO_ATTRIBUTE_IDS,
  type HeroAttributeId,
  MAX_LEVEL,
  NG_PLUS_MAX_LEVEL,
  STAT_POINTS_PER_LEVEL,
  TALENT_POINTS_PER_LEVEL,
  computeLevelFromXp,
  computeRankFromXp,
  createEmptyAllocatedAttributes,
  getRespecCostEcus,
  getTotalAllocatedPoints,
} from '../../config/progression';
import { RELICS_CATALOG, type RelicId } from '../../config/relics';
import {
  canUnlockTalent,
  getSpentTalentPoints,
  getTalentById,
} from '../../config/talentTrees';
import { soundEngine } from '../../engine/audio/soundEngine';
import { eventBus } from '../eventBus';
import type { GameStore, HeroSlice, SliceCreator } from './types';

let rankUpBannerSeq = 0;

const CLASS_QUEST_ID_BY_CLASS: Record<ClassId, string> = {
  'garde-menhir': 'class_garde_menhir_ch1',
  'passeur-ecume': 'class_passeur_ecume_ch1',
  'barde-tisseur': 'class_barde_tisseur_ch1',
  'ombrier-yeun': 'class_ombrier_yeun_ch1',
};

function safePlaySfx(fn: () => void): void {
  try {
    fn();
  } catch {
    // Ignore audio context unavailability in headless/Vitest environments
  }
}

function resolveEquipmentBonuses(state: GameStore): EquipmentBonusesInput | null {
  if (typeof state.getComputedEquipmentBonuses === 'function') {
    return state.getComputedEquipmentBonuses();
  }
  if (state.equippedGear) {
    return computeEquipmentBonuses(
      state.equippedGear,
      state.gearForgeLevels ?? {},
      state.weaponRunes ?? {},
      state.relics ?? []
    );
  }
  return null;
}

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
    level: 1,
    ngPlusUnlocked: false,
    statPoints: 0,
    talentPoints: 0,
    allocatedAttributes: createEmptyAllocatedAttributes(),
    unlockedTalents: [] as string[],
    spellReadyRatio: 1,
    inventory: [] as string[],
    relics: [] as RelicId[],
    weaponUpgradeTier: 0 as WeaponUpgradeTier,
    activeRankUpBanner: null as HeroSlice['activeRankUpBanner'],
  };
}

export const createHeroSlice: SliceCreator<HeroSlice> = (set, get) => ({
  ...getInitialHeroState(),

  getDerivedHeroStats: (): HeroDerivedStats => {
    const s = get();
    const maxLevelCap = s.ngPlusUnlocked ? NG_PLUS_MAX_LEVEL : MAX_LEVEL;
    const equipmentBonuses = resolveEquipmentBonuses(s);
    return computeHeroDerivedStats({
      classId: s.classId,
      level: s.level,
      xp: s.xp,
      maxLevelCap,
      rank: s.rank,
      allocatedAttributes: s.allocatedAttributes,
      unlockedTalentIds: s.unlockedTalents,
      relics: s.relics,
      equipmentBonuses,
      cookingBuff: s.activeMealBuff ?? null,
    });
  },

  recomputeHeroStats: (): HeroDerivedStats => {
    const derived = get().getDerivedHeroStats();
    const s = get();
    const nextMaxHp = derived.maxHp;

    let nextHp = s.hp;
    if (s.hp <= 0) {
      nextHp = 0;
    } else if (s.maxHp !== nextMaxHp) {
      const ratio = s.hp / Math.max(1, s.maxHp);
      nextHp = Math.max(1, Math.min(nextMaxHp, Math.round(ratio * nextMaxHp)));
    } else {
      nextHp = Math.min(nextMaxHp, s.hp);
    }

    if (nextMaxHp !== s.maxHp || nextHp !== s.hp) {
      set({ maxHp: nextMaxHp, hp: nextHp });
    }
    return derived;
  },

  getHeroCombatSnapshotInputs: (): HeroCombatSnapshotInputs => {
    const s = get();
    const maxLevelCap = s.ngPlusUnlocked ? NG_PLUS_MAX_LEVEL : MAX_LEVEL;
    const equipmentBonuses = resolveEquipmentBonuses(s);
    const inputs = computeHeroCombatSnapshotInputs({
      classId: s.classId,
      level: s.level,
      xp: s.xp,
      maxLevelCap,
      rank: s.rank,
      allocatedAttributes: s.allocatedAttributes,
      unlockedTalentIds: s.unlockedTalents,
      relics: s.relics,
      equipmentBonuses,
      cookingBuff: s.activeMealBuff ?? null,
    });

    // Avoid double-counting legacy `weaponUpgradeTier` bonuses that `buildHeroCombatSnapshot()`
    // adds independently when `weaponUpgradeTier > 0` (see economy #9 / leveling #12).
    const tier = sanitizeWeaponUpgradeTier(s.weaponUpgradeTier ?? 0);
    if (tier > 0) {
      const legacyWeapon = getWeaponUpgradeStats(tier);
      const eq = inputs.equipmentBonuses;
      inputs.equipmentBonuses = {
        ...eq,
        atkBonus: Math.max(0, (eq.atkBonus ?? 0) - legacyWeapon.atkBonus),
        breakBonus: Math.max(0, (eq.breakBonus ?? 0) - legacyWeapon.breakBonus),
        atkMultiplierBonus: Math.max(
          0,
          Math.round(
            ((eq.atkMultiplierBonus ?? 0) - (legacyWeapon.atkMultiplierBonus ?? 0)) *
              10000
          ) / 10000
        ),
      };
    }

    return inputs;
  },

  selectClass: (classId) => {
    const cls = CHARACTER_CLASSES[classId];
    const s = get();
    const safeLevel = Math.max(1, Math.floor(Number.isFinite(s.level) ? s.level : 1));
    const starterIds = getStarterEquipmentIdsForClass(classId);
    const relicAccessoryIds = (s.relics ?? []).map((r) => getRelicAccessoryId(r));
    const nextOwnedEquipmentIds = Array.from(
      new Set([...starterIds, ...relicAccessoryIds])
    );
    const starterEquipped = createStarterEquippedGear(classId);
    if (relicAccessoryIds[0]) starterEquipped.accessory1 = relicAccessoryIds[0];
    if (relicAccessoryIds[1]) starterEquipped.accessory2 = relicAccessoryIds[1];

    // Keep class chapter-1 quest aligned with selected class when quest map exists
    let nextQuestsPatch: Partial<GameStore> = {};
    if (s.quests) {
      const nextQuests = { ...s.quests };
      let changed = false;
      const targetClassQuestId = CLASS_QUEST_ID_BY_CLASS[classId];
      for (const qId of Object.values(CLASS_QUEST_ID_BY_CLASS)) {
        const entry = nextQuests[qId];
        if (!entry) continue;
        if (qId === targetClassQuestId && entry.status === 'locked') {
          nextQuests[qId] = { ...entry, status: 'available' };
          changed = true;
        } else if (qId !== targetClassQuestId && entry.status === 'available') {
          nextQuests[qId] = { ...entry, status: 'locked' };
          changed = true;
        }
      }
      if (changed) {
        nextQuestsPatch = { quests: nextQuests };
      }
    }

    set({
      classId,
      allocatedAttributes: createEmptyAllocatedAttributes(),
      unlockedTalents: [],
      statPoints: (safeLevel - 1) * STAT_POINTS_PER_LEVEL,
      talentPoints: (safeLevel - 1) * TALENT_POINTS_PER_LEVEL,
      stamina: cls.stats.maxStamina,
      maxStamina: cls.stats.maxStamina,
      ownedEquipmentIds: nextOwnedEquipmentIds,
      equippedGear: starterEquipped,
      ...nextQuestsPatch,
    });

    const derived = get().recomputeHeroStats();
    set({
      maxHp: derived.maxHp,
      hp: derived.maxHp,
    });
  },

  grantRelic: (id) => {
    const s = get();
    if (s.relics.includes(id)) return;
    const nextRelics = [...s.relics, id];
    set({ relics: nextRelics });

    const relicAccessoryId = getRelicAccessoryId(id);
    if (typeof get().grantEquipment === 'function') {
      get().grantEquipment(relicAccessoryId, true);
    } else if (Array.isArray(s.ownedEquipmentIds)) {
      if (!s.ownedEquipmentIds.includes(relicAccessoryId)) {
        set((st) => ({
          ownedEquipmentIds: [...(st.ownedEquipmentIds ?? []), relicAccessoryId],
        }));
      }
    }

    const derived = get().recomputeHeroStats();
    set((st) => ({
      maxHp: derived.maxHp,
      hp: Math.min(derived.maxHp, st.hp + 15),
    }));

    eventBus.emit('RELIC_GRANTED', { relicId: id, name: RELICS_CATALOG[id].name });
    get().pushToast(`Relique obtenue : ${RELICS_CATALOG[id].name}`, 'amber');
  },

  grantXp: (amount, sourceLabel) => {
    const s = get();
    const prevRank = s.rank;
    const prevLevel = Math.max(1, Math.floor(Number.isFinite(s.level) ? s.level : 1));
    const maxLevelCap = s.ngPlusUnlocked ? NG_PLUS_MAX_LEVEL : MAX_LEVEL;
    const safeAmount = Number.isFinite(amount) ? Math.max(0, amount) : 0;

    // Apply talent/gear/meal XP bonus when positive (zero at unbuilt Lv 1 -> preserves exact thresholds)
    const xpBonusPct = safeAmount > 0 ? (get().getDerivedHeroStats().xpGainBonusPct ?? 0) : 0;
    const effectiveGain =
      xpBonusPct > 0
        ? Math.round(safeAmount * (1 + xpBonusPct / 100))
        : Math.floor(safeAmount);

    const nextXp = Math.max(0, Math.floor(s.xp + effectiveGain));
    const nextRank = computeRankFromXp(nextXp);
    const rankedUp = nextRank > prevRank;
    const nextLevel = computeLevelFromXp(nextXp, maxLevelCap);
    const leveledUp = nextLevel > prevLevel;
    const levelsGained = Math.max(0, nextLevel - prevLevel);
    const statPointsGained = levelsGained * STAT_POINTS_PER_LEVEL;
    const talentPointsGained = levelsGained * TALENT_POINTS_PER_LEVEL;

    // Mastery unlocks at Rank 5 (preserving battleController.ts, LogbookDrawer.tsx & saveSystem.test.ts)
    const unlockedMastery =
      rankedUp &&
      prevRank < CLASS_MASTERY_UNLOCK_RANK &&
      nextRank >= CLASS_MASTERY_UNLOCK_RANK;

    const showBanner = rankedUp || leveledUp;
    const bannerTitle = leveledUp ? `Niveau ${nextLevel}` : `Rang ${nextRank}`;
    const bannerSubtitle =
      unlockedMastery || (rankedUp && nextRank === CLASS_MASTERY_UNLOCK_RANK)
        ? CLASS_MASTERIES[s.classId].name
        : sourceLabel ??
          (leveledUp
            ? `+${statPointsGained} Attributs · +${talentPointsGained} Talent`
            : 'Veilleur aguerri');

    set({
      xp: nextXp,
      rank: nextRank,
      level: nextLevel,
      statPoints: s.statPoints + statPointsGained,
      talentPoints: s.talentPoints + talentPointsGained,
      activeRankUpBanner: showBanner
        ? {
            rank: nextRank,
            title: bannerTitle,
            subtitle: bannerSubtitle,
            seq: ++rankUpBannerSeq,
          }
        : s.activeRankUpBanner,
    });

    const derived = get().recomputeHeroStats();
    if (leveledUp || rankedUp) {
      set({ maxHp: derived.maxHp, hp: derived.maxHp });
      safePlaySfx(() => soundEngine.playLevelUp());
      eventBus.emit('RANK_UP', { prevRank, nextRank, title: bannerTitle });
    }

    return {
      rankedUp,
      prevRank,
      nextRank,
      leveledUp,
      prevLevel,
      nextLevel,
      statPointsGained,
      talentPointsGained,
    };
  },

  allocateAttribute: (attr: HeroAttributeId, amount = 1) => {
    const s = get();
    if (!HERO_ATTRIBUTE_IDS.includes(attr)) return false;
    const pts = Math.floor(Number.isFinite(amount) ? amount : 0);
    if (pts <= 0 || s.statPoints < pts) return false;

    set({
      allocatedAttributes: {
        ...s.allocatedAttributes,
        [attr]: (s.allocatedAttributes[attr] ?? 0) + pts,
      },
      statPoints: s.statPoints - pts,
    });

    get().recomputeHeroStats();
    safePlaySfx(() => soundEngine.playUiClick());
    return true;
  },

  unlockTalent: (talentId: string) => {
    const s = get();
    const check = canUnlockTalent(talentId, {
      classId: s.classId,
      level: s.level,
      unlockedTalentIds: s.unlockedTalents,
      availableTalentPoints: s.talentPoints,
    });
    if (!check.canUnlock) {
      return check;
    }

    const talent = getTalentById(talentId);
    if (!talent) {
      return { canUnlock: false, reason: 'unknown_talent' };
    }

    set({
      unlockedTalents: [...s.unlockedTalents, talent.id],
      talentPoints: Math.max(0, s.talentPoints - talent.cost),
    });

    get().recomputeHeroStats();
    safePlaySfx(() => soundEngine.playTalentUnlock());
    get().pushToast(`Talent débloqué : ${talent.name}`, 'cyan');
    return { canUnlock: true };
  },

  respecBuildAtInn: (options) => {
    const s = get();
    const refundedStatPoints = getTotalAllocatedPoints(s.allocatedAttributes);
    const refundedTalentPoints = getSpentTalentPoints(s.unlockedTalents, s.classId);

    if (refundedStatPoints === 0 && refundedTalentPoints === 0) {
      get().pushToast('Aucun point d’attribut ou de talent à réinitialiser.', 'info');
      return {
        ok: false,
        costEcus: 0,
        refundedStatPoints: 0,
        refundedTalentPoints: 0,
        reason: 'nothing_to_respec',
      };
    }

    const costEcus = options?.free ? 0 : getRespecCostEcus(s.level);
    if (costEcus > 0) {
      let paid = false;
      if (typeof s.spendEcus === 'function') {
        paid = s.spendEcus(costEcus);
      } else if (s.ecus >= costEcus) {
        set({ ecus: s.ecus - costEcus });
        paid = true;
      }
      if (!paid) {
        get().pushToast(
          `Écus insuffisants pour la réinitialisation (${costEcus} Écus requis).`,
          'danger'
        );
        return {
          ok: false,
          costEcus,
          refundedStatPoints: 0,
          refundedTalentPoints: 0,
          reason: 'insufficient_ecus',
        };
      }
    }

    set((st) => ({
      allocatedAttributes: createEmptyAllocatedAttributes(),
      unlockedTalents: [],
      statPoints: st.statPoints + refundedStatPoints,
      talentPoints: st.talentPoints + refundedTalentPoints,
    }));

    get().recomputeHeroStats();
    safePlaySfx(() => {
      if (costEcus > 0) soundEngine.playCoins();
      soundEngine.playTalentUnlock();
    });
    get().pushToast(
      `Build réinitialisé (+${refundedStatPoints} attributs, +${refundedTalentPoints} talents${
        costEcus > 0 ? ` · -${costEcus} Écus` : ''
      }).`,
      'amber'
    );

    return {
      ok: true,
      costEcus,
      refundedStatPoints,
      refundedTalentPoints,
    };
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

