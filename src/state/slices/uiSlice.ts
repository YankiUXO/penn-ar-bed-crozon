import { DEFAULT_START_HOUR } from '../../config/atmosphere';
import { CHARACTER_CLASSES, type ClassId } from '../../config/classes';
import { type DifficultyId, pickLowerDifficulty } from '../../config/difficulty';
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
  type GraphicsQuality,
  type InteractPrompt,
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
  return {
    ...getInitialWorldState(),
    ...getInitialHeroState(classId),
    ...getInitialEconomyState(),
    ...getInitialQuestState(),
    ...getInitialRoastState(),
    ...getInitialBattleSliceState(),
    ...getInitialSeaState(),
    ...getInitialUiState(difficulty),
  };
}

export const createUiSlice: SliceCreator<UiSlice> = (set, get) => ({
  ...getInitialUiState(),

  goToClassSelect: () => set({ screenPhase: 'class_select' }),
  returnToTitle: () => set({ screenPhase: 'title', activeNpcId: null, activePlateId: null }),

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

  toggleLogbook: (open) => set((s) => ({ logbookOpen: open ?? !s.logbookOpen })),
  toggleSettings: (open) => set((s) => ({ settingsOpen: open ?? !s.settingsOpen })),
  toggleWorldMap: (open) => set((s) => ({ worldMapOpen: open ?? !s.worldMapOpen })),
  toggleBountyBoard: (open) => set((s) => ({ bountyBoardOpen: open ?? !s.bountyBoardOpen })),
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
      `Sauvegarde importée dans ${SAVE_SLOT_LABELS[targetSlot]} (Rang ${res.data.rank}).`,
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
      ...data,
      screenPhase: 'playing',
      activePlateId: null,
      activeNpcId: null,
      targetWeatherId: data.weatherId,
      weatherBlend: 1,
      weatherTimer: 90,
      weatherOverride: 'auto',
      timeScale: runtimeState.atmosphere.timeScale,
      lightningFlash: 0,
      roastDuel: createInitialRoastDuel(),
      battle: createInitialBattleState(),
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
  },

  resetSlice: () => {
    resetRuntimePositionsToSpawn();
    resetRuntimeAtmosphere(DEFAULT_START_HOUR, 'crachin', false);
    runtimeState.atmosphere.timeScale = 1;
    set(getInitialFreshState(get().classId, get().difficulty));
  },
});
