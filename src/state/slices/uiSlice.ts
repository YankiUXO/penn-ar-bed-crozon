import { DEFAULT_START_HOUR } from '../../config/atmosphere';
import { CHARACTER_CLASSES, type ClassId } from '../../config/classes';
import { createInitialCodexState } from '../../config/codex';
import type { ActiveMealBuff } from '../../config/cooking';
import { type DifficultyId, pickLowerDifficulty } from '../../config/difficulty';
import {
  type GearForgeLevelMap,
  type MerchantId,
  type WeaponRuneMap,
  createStarterEquippedGear,
  getStarterEquipmentIdsForClass,
} from '../../config/equipment';
import type { AlchemyTacticalItemId } from '../../config/forging';
import { createEmptyAllocatedAttributes } from '../../config/progression';
import {
  DEFAULT_MAIN_QUEST_ID,
  createInitialFactionReputation,
  createInitialQuestMap,
  pickDefaultPinnedQuestId,
} from '../../config/quests';
import {
  getKeyboardLayout,
  setKeyboardLayout as setInputKeyboardLayout,
} from '../../engine/input/inputManager';
import { eventBus } from '../eventBus';
import {
  SAVE_SLOT_LABELS,
  clearSavedExpedition,
  deleteSaveSlot,
  getMostRecentSaveSlot,
  getSaveSummary,
  importSaveFromJson,
  loadSavedExpedition,
  saveExpeditionToSlot,
} from '../saveSystem';
import { getInitialBattleSliceState } from './battleSlice';
import { getInitialEconomyState } from './economySlice';
import { getInitialHeroState } from './heroSlice';
import { getInitialQuestState } from './questSlice';
import { getInitialRoastState } from './roastSlice';
import { getInitialSeaState } from './seaSlice';
import {
  type CodexTabId,
  type GraphicsQuality,
  type InteractPrompt,
  type SanctuaryCraftTab,
  type SaveSlotId,
  type ScreenPhase,
  type SliceCreator,
  type ToastItem,
  type UiSlice,
  createInitialBattleState,
  createInitialRoastDuel,
  resetRuntimeAtmosphere,
  resetRuntimePositionsToSpawn,
  runtimeState,
  sliceRuntimeCounters,
} from './types';
import { getInitialWorldState } from './worldSlice';

let toastSeq = 0;

const STARTING_ECUS = 60;

const CLOSED_OVERLAY_MODALS = {
  logbookOpen: false,
  settingsOpen: false,
  worldMapOpen: false,
  bountyBoardOpen: false,
  characterSheetOpen: false,
  questJournalOpen: false,
  codexOpen: false,
  inventoryShopOpen: false,
  sanctuaryCraftOpen: false,
} as const;

export function getInitialUiState(difficulty: DifficultyId = 'veilleur') {
  return {
    screenPhase: 'title' as ScreenPhase,
    difficulty,
    lowestDifficultyUsed: difficulty,
    keyboardLayout: getKeyboardLayout(),
    interactPrompt: null as InteractPrompt | null,
    logbookOpen: false,
    settingsOpen: false,
    worldMapOpen: false,
    bountyBoardOpen: false,
    characterSheetOpen: false,
    questJournalOpen: false,
    codexOpen: false,
    codexTab: 'bestiary' as CodexTabId,
    toasts: [] as ToastItem[],
    audioMuted: false,
    graphicsQuality: 'high' as GraphicsQuality,
    musicVolume: 0.72,
    sfxVolume: 0.78,
    musicMuted: false,
    lastSavedAt: getSaveSummary()?.savedAt ?? null,
    activeSaveSlot: (getMostRecentSaveSlot() ?? 'auto') as SaveSlotId,
  };
}

export function getInitialFreshState(
  classId: ClassId = 'passeur-ecume',
  difficulty: DifficultyId = 'veilleur'
) {
  const initialQuests = createInitialQuestMap(classId);
  return {
    ...getInitialWorldState(),
    ...getInitialHeroState(classId),
    ...getInitialEconomyState(),
    ...getInitialQuestState(classId),
    ...getInitialRoastState(),
    ...getInitialBattleSliceState(),
    ...getInitialSeaState(),
    ...getInitialUiState(difficulty),
    // Explicit Phase 2 progression, economy, equipment, quest & codex defaults
    level: 1,
    ngPlusUnlocked: false,
    statPoints: 0,
    talentPoints: 0,
    allocatedAttributes: createEmptyAllocatedAttributes(),
    unlockedTalents: [] as string[],
    ecus: STARTING_ECUS,
    ownedEquipmentIds: getStarterEquipmentIdsForClass(classId),
    equippedGear: createStarterEquippedGear(classId),
    gearForgeLevels: {} as GearForgeLevelMap,
    weaponRunes: {} as WeaponRuneMap,
    activeMealBuff: null as ActiveMealBuff | null,
    tacticalAlchemyStock: {} as Partial<Record<AlchemyTacticalItemId, number>>,
    inventoryShopOpen: false,
    activeMerchantId: null as MerchantId | null,
    sanctuaryCraftTab: 'inn' as SanctuaryCraftTab,
    quests: initialQuests,
    pinnedQuestId: pickDefaultPinnedQuestId(initialQuests) ?? DEFAULT_MAIN_QUEST_ID,
    factionReputation: createInitialFactionReputation(),
    codex: createInitialCodexState(),
    characterSheetOpen: false,
    questJournalOpen: false,
    codexOpen: false,
    codexTab: 'bestiary' as CodexTabId,
  };
}

export const createUiSlice: SliceCreator<UiSlice> = (set, get) => ({
  ...getInitialUiState(),

  goToClassSelect: () => set({ screenPhase: 'class_select' }),
  returnToTitle: () =>
    set({
      ...CLOSED_OVERLAY_MODALS,
      screenPhase: 'title',
      activeNpcId: null,
      activePlateId: null,
    }),

  startNewExpedition: (classId) => {
    const difficulty = get().difficulty;
    clearSavedExpedition('auto');
    resetRuntimePositionsToSpawn();
    resetRuntimeAtmosphere(DEFAULT_START_HOUR, 'crachin', false);
    const fresh = getInitialFreshState(classId, difficulty);
    set({
      ...fresh,
      screenPhase: 'playing',
      mode: 'EXPLORATION_FOOT',
      activeSaveSlot: 'auto',
      lastSavedAt: Date.now(),
    });
    get().recomputeHeroStats?.();
    saveExpeditionToSlot('auto', get(), runtimeState);
    get().pushToast(`${CHARACTER_CLASSES[classId].name} appareille au Havre de Ker-Ys.`, 'cyan');
  },

  continueSavedExpedition: (slotId) => get().resumeSavedExpedition(slotId),
  skipOpeningPan: () => set({ screenPhase: 'playing', mode: 'EXPLORATION_FOOT' }),
  finishOpeningPan: () => set({ screenPhase: 'playing', mode: 'EXPLORATION_FOOT' }),

  setDifficulty: (d) =>
    set((s) => ({
      difficulty: d,
      lowestDifficultyUsed: pickLowerDifficulty(s.lowestDifficultyUsed, d),
    })),

  setKeyboardLayout: (l) => {
    setInputKeyboardLayout(l);
    set({ keyboardLayout: l });
  },

  toggleLogbook: (open) =>
    set((s) => {
      const next = open ?? !s.logbookOpen;
      return next ? { ...CLOSED_OVERLAY_MODALS, logbookOpen: true } : { logbookOpen: false };
    }),

  toggleSettings: (open) =>
    set((s) => {
      const next = open ?? !s.settingsOpen;
      return next ? { ...CLOSED_OVERLAY_MODALS, settingsOpen: true } : { settingsOpen: false };
    }),

  toggleWorldMap: (open) =>
    set((s) => {
      const next = open ?? !s.worldMapOpen;
      return next ? { ...CLOSED_OVERLAY_MODALS, worldMapOpen: true } : { worldMapOpen: false };
    }),

  toggleBountyBoard: (open) =>
    set((s) => {
      const next = open ?? !s.bountyBoardOpen;
      return next
        ? { ...CLOSED_OVERLAY_MODALS, bountyBoardOpen: true }
        : { bountyBoardOpen: false };
    }),

  toggleCharacterSheet: (open) =>
    set((s) => {
      const next = open ?? !s.characterSheetOpen;
      return next
        ? { ...CLOSED_OVERLAY_MODALS, characterSheetOpen: true }
        : { characterSheetOpen: false };
    }),

  toggleQuestJournal: (open) =>
    set((s) => {
      const next = open ?? !s.questJournalOpen;
      return next
        ? { ...CLOSED_OVERLAY_MODALS, questJournalOpen: true }
        : { questJournalOpen: false };
    }),

  toggleCodex: (open, tab) =>
    set((s) => {
      const next = open ?? !s.codexOpen;
      const nextTab = tab ?? s.codexTab;
      return next
        ? { ...CLOSED_OVERLAY_MODALS, codexOpen: true, codexTab: nextTab }
        : { codexOpen: false, ...(tab ? { codexTab: tab } : {}) };
    }),

  toggleAudioMuted: () => set((s) => ({ audioMuted: !s.audioMuted })),
  setMusicVolume: (volume) => set({ musicVolume: Math.max(0, Math.min(1, volume)) }),
  setSfxVolume: (volume) => set({ sfxVolume: Math.max(0, Math.min(1, volume)) }),
  toggleMusicMuted: () => set((s) => ({ musicMuted: !s.musicMuted })),
  setGraphicsQuality: (q) => set({ graphicsQuality: q }),
  setInteractPrompt: (prompt) => set({ interactPrompt: prompt }),

  pushToast: (text, tone = 'info') => {
    const id = `toast-${++toastSeq}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
    if (typeof window !== 'undefined') {
      window.setTimeout(() => get().removeToast(id), 4200);
    }
  },

  removeToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  saveExpedition: (manual = false, slotId) => {
    const targetSlot: SaveSlotId =
      slotId ?? (manual && get().activeSaveSlot !== 'auto' ? get().activeSaveSlot : 'auto');
    const saved = saveExpeditionToSlot(targetSlot, get(), runtimeState);
    if (saved) {
      set({ lastSavedAt: saved.savedAt, activeSaveSlot: targetSlot });
      eventBus.emit('GAME_SAVED', { manual });
      if (manual) {
        get().pushToast(`Partie sauvegardée (${SAVE_SLOT_LABELS[targetSlot]}).`, 'cyan');
      }
    }
  },

  saveToSlot: (slotId) => {
    const saved = saveExpeditionToSlot(slotId, get(), runtimeState);
    if (!saved) {
      get().pushToast('Échec de la sauvegarde locale.', 'danger');
      return false;
    }
    set({ lastSavedAt: saved.savedAt, activeSaveSlot: slotId });
    eventBus.emit('GAME_SAVED', { manual: slotId !== 'auto' });
    get().pushToast(`Partie enregistrée dans ${SAVE_SLOT_LABELS[slotId]}.`, 'cyan');
    return true;
  },

  loadFromSlot: (slotId) => {
    const ok = get().resumeSavedExpedition(slotId);
    if (ok) {
      set({ settingsOpen: false });
      get().pushToast(`Partie chargée (${SAVE_SLOT_LABELS[slotId]}).`, 'cyan');
    } else {
      get().pushToast(`Aucune sauvegarde valide dans ${SAVE_SLOT_LABELS[slotId]}.`, 'amber');
    }
    return ok;
  },

  deleteSlot: (slotId) => {
    deleteSaveSlot(slotId);
    const latest = getSaveSummary();
    set({
      lastSavedAt: latest?.savedAt ?? null,
      activeSaveSlot: latest?.slotId ?? 'auto',
    });
    get().pushToast(`${SAVE_SLOT_LABELS[slotId]} effacé.`, 'info');
  },

  importSaveJson: (jsonText, targetSlot = 'slot-1') => {
    const res = importSaveFromJson(jsonText, targetSlot);
    if (!res.ok) {
      get().pushToast(res.error, 'danger');
      return { ok: false, error: res.error };
    }
    set({ lastSavedAt: res.data.savedAt, activeSaveSlot: targetSlot });
    get().pushToast(
      `Sauvegarde importée dans ${SAVE_SLOT_LABELS[targetSlot]} (Niv. ${res.data.level}).`,
      'cyan'
    );
    return { ok: true };
  },

  resumeSavedExpedition: (slotId) => {
    const resolvedSlot = slotId ?? getMostRecentSaveSlot() ?? 'auto';
    const data = loadSavedExpedition(resolvedSlot);
    if (!data) return false;

    sliceRuntimeCounters.veilPressureAccum = 0;
    sliceRuntimeCounters.playTimeAccumSec = 0;
    setInputKeyboardLayout(data.keyboardLayout);
    runtimeState.zoneId = data.zoneId;
    runtimeState.activePlateId = null;
    runtimeState.player.x = data.player.x;
    runtimeState.player.z = data.player.z;
    runtimeState.player.facing = data.player.facing;
    runtimeState.player.yaw = data.player.facing;
    runtimeState.boat.x = data.boat.x;
    runtimeState.boat.z = data.boat.z;
    runtimeState.boat.facing = data.boat.facing;
    runtimeState.boat.yaw = data.boat.facing;
    runtimeState.boat.waterLevel = data.boat.waterLevel;
    resetRuntimeAtmosphere(data.worldTimeHours, data.weatherId, false);

    set({
      ...CLOSED_OVERLAY_MODALS,
      ...data,
      screenPhase: 'playing',
      activePlateId: null,
      activeNpcId: null,
      activeMerchantId: null,
      sanctuaryCraftSource: null,
      targetWeatherId: data.weatherId,
      weatherBlend: 1,
      weatherTimer: 90,
      weatherOverride: 'auto',
      timeScale: runtimeState.atmosphere.timeScale,
      lightningFlash: 0,
      roastDuel: createInitialRoastDuel(),
      battle: createInitialBattleState(),
      // Deep-copy Phase 2 V22 structures cleanly
      allocatedAttributes: { ...data.allocatedAttributes },
      unlockedTalents: [...data.unlockedTalents],
      ownedEquipmentIds: [...data.ownedEquipmentIds],
      equippedGear: { ...data.equippedGear },
      gearForgeLevels: { ...data.gearForgeLevels },
      weaponRunes: { ...data.weaponRunes },
      activeMealBuff: data.activeMealBuff
        ? {
            ...data.activeMealBuff,
            attributeBonuses: { ...data.activeMealBuff.attributeBonuses },
            afflictionResist: [...data.activeMealBuff.afflictionResist],
          }
        : null,
      tacticalAlchemyStock: { ...data.tacticalAlchemyStock },
      quests: Object.fromEntries(
        Object.entries(data.quests).map(([k, v]) => [
          k,
          { ...v, stepProgress: { ...v.stepProgress } },
        ])
      ),
      factionReputation: { ...data.factionReputation },
      codex: {
        discoveredBestiaryIds: [...data.codex.discoveredBestiaryIds],
        defeatedCounts: { ...data.codex.defeatedCounts },
        discoveredHerbIds: [...data.codex.discoveredHerbIds],
        discoveredLoreIds: [...data.codex.discoveredLoreIds],
        discoveredNpcIds: [...data.codex.discoveredNpcIds],
        discoveredNpcClues: Object.fromEntries(
          Object.entries(data.codex.discoveredNpcClues).map(([k, v]) => [k, [...v]])
        ),
      },
      // Preserve full unbankedHold cargo on load (fixes V20 cargo wipe bug)
      unbankedHold: {
        essenceYs: data.unbankedHold.essenceYs,
        materials: { ...data.unbankedHold.materials },
        trophies: [...data.unbankedHold.trophies],
        maxSlots: data.unbankedHold.maxSlots,
      },
      revealedSecretIds: [...data.revealedSecretIds],
      standingStoneProgress: Object.fromEntries(
        Object.entries(data.standingStoneProgress).map(([k, v]) => [k, [...v]])
      ),
      playTimeSec: data.playTimeSec,
      ecus: data.ecus,
      maxStamina: CHARACTER_CLASSES[data.classId].stats.maxStamina,
      activeSaveSlot: resolvedSlot,
      lastSavedAt: data.savedAt,
    });
    get().recomputeHeroStats?.();
    return true;
  },

  clearSaveAndReset: () => {
    clearSavedExpedition('auto');
    resetRuntimePositionsToSpawn();
    resetRuntimeAtmosphere(DEFAULT_START_HOUR, 'crachin', false);
    runtimeState.atmosphere.timeScale = 1;
    const latest = getSaveSummary();
    set({
      ...getInitialFreshState(),
      lastSavedAt: latest?.savedAt ?? null,
      activeSaveSlot: latest?.slotId ?? 'auto',
    });
    get().recomputeHeroStats?.();
  },

  resetSlice: () => {
    resetRuntimePositionsToSpawn();
    resetRuntimeAtmosphere(DEFAULT_START_HOUR, 'crachin', false);
    runtimeState.atmosphere.timeScale = 1;
    set(getInitialFreshState(get().classId, get().difficulty));
    get().recomputeHeroStats?.();
  },
});
