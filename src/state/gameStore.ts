import { create } from 'zustand';
import {
  attachPhase2BattleSync,
  buildEnrichedHeroCombatSnapshot,
} from './phase2BattleSync';
import { createBattleSlice } from './slices/battleSlice';
import { createEconomySlice } from './slices/economySlice';
import { createHeroSlice } from './slices/heroSlice';
import { createQuestSlice } from './slices/questSlice';
import { createRoastSlice } from './slices/roastSlice';
import { createSeaSlice } from './slices/seaSlice';
import type { GameStore } from './slices/types';
import { createUiSlice } from './slices/uiSlice';
import { createWorldSlice } from './slices/worldSlice';

export { attachPhase2BattleSync, buildEnrichedHeroCombatSnapshot };

// Re-export every type, constant, pure helper, and mutable runtimeState for 100% backwards compatibility
export {
  HAVRE_UPGRADE_DEFS,
  HAVRE_UPGRADE_LIST,
  createEmptyUnbankedHold,
  createIdleBattleCinematic,
  createInitialBattleState,
  createInitialHavreUpgrades,
  createInitialRoastDuel,
  getBattleEnemySlotOffset,
  getHoldUsedSlots,
  getMaxBoatHull,
  getMaxHoldSlots,
  getVeilTier,
  runtimeState,
  type BattleAttackKind,
  type BattleCameraCue,
  type BattleCinematicKind,
  type BattleCinematicRuntime,
  type BattleCinematicSubPhase,
  type BattleEncounterKind,
  type BattleEnemyAnim,
  type BattleEnemyIntentKind,
  type BattleEnemyState,
  type BattleFloatingPopup,
  type BattleHeroAnim,
  type BattlePhase,
  type BattleSlice,
  type BattleState,
  type BattleVictoryRewards,
  type CodexTabId,
  type CombatAction,
  type EconomySlice,
  type GameMode,
  type GameStore,
  type GraphicsQuality,
  type HavreUpgradeDef,
  type HavreUpgradeId,
  type HavreUpgradesState,
  type HeroSlice,
  type InteractPrompt,
  type KeyboardLayout,
  type LogbookEntry,
  type OverworldSpellKind,
  type QuestSlice,
  type RoastSlice,
  type SanctuaryCraftSource,
  type SanctuaryCraftTab,
  type SaveSlotId,
  type ScreenPhase,
  type SeaSlice,
  type ToastItem,
  type TutorialId,
  type UiSlice,
  type UnbankedHoldState,
  type VeilTier,
  type WorldSlice,
} from './slices/types';

export const useGameStore = create<GameStore>()((...args) => ({
  ...createWorldSlice(...args),
  ...createHeroSlice(...args),
  ...createEconomySlice(...args),
  ...createQuestSlice(...args),
  ...createRoastSlice(...args),
  ...createBattleSlice(...args),
  ...createSeaSlice(...args),
  ...createUiSlice(...args),
}));

attachPhase2BattleSync(useGameStore);

