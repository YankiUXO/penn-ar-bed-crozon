import React, { useEffect, useRef, useState } from 'react';
import {
  loadLlmConfig,
  refreshPortBanterBatch,
  type BanterNpcContext,
} from './ai/roastLlmEngine';
import { NPC_PROFILES, SLICE_NPC_IDS } from './config/npcProfiles';
import { getComebackCardById } from './config/roastDeck';
import { getWorldRegion } from './config/worldContract';
import { musicEngine, MusicContextId } from './engine/audio/musicEngine';
import { soundEngine } from './engine/audio/soundEngine';
import {
  setKeyboardLayout as setInputKeyboardLayout,
  subscribeGamepadButtons,
} from './engine/input/inputManager';
import { GameViewport } from './engine/render/GameViewport';
import {
  type GameMode,
  type ScreenPhase,
  runtimeState,
  useGameStore,
} from './state/gameStore';
import { BattleHud } from './ui/BattleHud';
import { BountyBoardModal } from './ui/BountyBoardModal';
import { CharacterSheetModal } from './ui/CharacterSheetModal';
import { ClassSelectScreen } from './ui/ClassSelectScreen';
import { CodexModal } from './ui/CodexModal';
import { DiegeticHud } from './ui/DiegeticHud';
import { InventoryShopModal } from './ui/InventoryShopModal';
import { LoadingScreen } from './ui/LoadingScreen';
import { LogbookDrawer } from './ui/LogbookDrawer';
import { MenhirQteOverlay } from './ui/MenhirQteOverlay';
import { NpcDialogueModal } from './ui/NpcDialogueModal';
import { QuestJournalModal } from './ui/QuestJournalModal';
import { SanctuaryCraftModal } from './ui/SanctuaryCraftModal';
import { SettingsModal } from './ui/SettingsModal';
import { TitleScreen } from './ui/TitleScreen';
import { VictoryOverlay } from './ui/VictoryOverlay';
import { WorldMapModal } from './ui/WorldMapModal';

function resolveMusicContext(
  screenPhase: ScreenPhase,
  mode: GameMode,
  zoneId: ReturnType<typeof useGameStore.getState>['zoneId'],
  bossPhase: 1 | 2
): MusicContextId {
  if (screenPhase === 'title' || screenPhase === 'class_select') {
    return 'menu';
  }
  if (mode === 'BATTLE_25D') {
    return bossPhase === 2 ? 'boss_phase2' : 'battle';
  }
  const actorX = mode === 'EXPLORATION_BOAT' ? runtimeState.boat.x : runtimeState.player.x;
  const actorZ = mode === 'EXPLORATION_BOAT' ? runtimeState.boat.z : runtimeState.player.z;
  const region = getWorldRegion(zoneId, actorX, actorZ);
  switch (region.id) {
    case 'hamlet':
    case 'creek':
    case 'barrow':
      return 'hamlet_tavern';
    case 'pen_hir':
      return 'pen_hir';
    case 'yeun_elez':
      return 'yeun_elez';
    case 'brasparts':
      return 'brasparts';
    case 'roch_ruz':
      return 'roch_ruz';
    case 'cove':
    case 'open_sea':
    default:
      return 'cove';
  }
}

export const App: React.FC = () => {
  const screenPhase = useGameStore((s) => s.screenPhase);
  const mode = useGameStore((s) => s.mode);
  const zoneId = useGameStore((s) => s.zoneId);
  const activeNpcId = useGameStore((s) => s.activeNpcId);
  const activePlateId = useGameStore((s) => s.activePlateId);
  const bossPhase = useGameStore((s) => s.battle.bossPhase);
  const expeditionCycle = useGameStore((s) => s.expeditionCycle);
  const braspartsBellRung = useGameStore((s) => s.braspartsBellRung);
  const audioMuted = useGameStore((s) => s.audioMuted);
  const musicMuted = useGameStore((s) => s.musicMuted);
  const musicVolume = useGameStore((s) => s.musicVolume);
  const sfxVolume = useGameStore((s) => s.sfxVolume);

  const [bootProgress, setBootProgress] = useState(40);
  const [bootPhaseLabel, setBootPhaseLabel] = useState(
    'Préparation du Havre de Ker-Ys…'
  );
  const [bootFadingOut, setBootFadingOut] = useState(false);
  const [bootOverlayVisible, setBootOverlayVisible] = useState(true);

  const lastBanterCycleRef = useRef<number>(expeditionCycle);

  // Sync keyboard layout & fade out boot LoadingScreen cleanly (with safety timeout)
  useEffect(() => {
    let cancelled = false;
    let unmountTimer: number | null = null;
    const initialState = useGameStore.getState();
    setInputKeyboardLayout(initialState.keyboardLayout);

    const finishBoot = () => {
      if (cancelled) return;
      setBootProgress(100);
      setBootPhaseLabel('Rade de Crozon prête');
      setBootFadingOut(true);
      unmountTimer = window.setTimeout(() => {
        if (!cancelled) setBootOverlayVisible(false);
      }, 420);
    };

    const safetyTimer = window.setTimeout(finishBoot, 4000);
    return () => {
      cancelled = true;
      window.clearTimeout(safetyTimer);
      if (unmountTimer !== null) window.clearTimeout(unmountTimer);
    };
  }, []);

  const handleBootProgress = (pct: number, label: string) => {
    const mapped = Math.max(40, Math.min(100, Math.round(pct)));
    setBootProgress(mapped);
    if (label) setBootPhaseLabel(label);
    if (mapped >= 100 && !bootFadingOut) {
      setBootFadingOut(true);
      window.setTimeout(() => setBootOverlayVisible(false), 420);
    }
  };

  // Trigger non-blocking AI banter batch ONLY when expeditionCycle increments and provider !== 'offline'
  useEffect(() => {
    if (expeditionCycle <= lastBanterCycleRef.current) return;
    lastBanterCycleRef.current = expeditionCycle;

    const llmConfig = loadLlmConfig();
    if (llmConfig.provider === 'offline') return;

    const state = useGameStore.getState();
    const summary = state.lastExpeditionSummary;
    if (!summary) return;

    const npcsContext: BanterNpcContext[] = SLICE_NPC_IDS.map((id) => {
      const p = NPC_PROFILES[id];
      const rt = state.npcs[id];
      return {
        id: p.id,
        name: p.name,
        role: p.epithet,
        voice: p.voice,
        angles: [...p.preferredAngles],
        weakSpots: p.weakSpots.map((w) => w.id),
        roastWins: rt?.roastWins ?? 0,
        roastLosses: rt?.roastLosses ?? 0,
        mood: rt?.mood ?? 'wary',
      };
    });

    const collectedTitles = state.collectedComebackIds
      .map((cid) => getComebackCardById(cid)?.title)
      .filter((t): t is string => Boolean(t));

    void refreshPortBanterBatch(
      {
        expeditionCycle: summary.cycle,
        classId: state.classId,
        shipwrecked: summary.shipwrecked,
        bossDefeated: summary.bossDefeated,
        maxVeilTier: summary.maxVeilTier,
        unbankedEssenceSaved: summary.essenceBanked,
        unbankedEssenceLost: summary.essenceLost,
        lastRoastNpcId: summary.lastRoastNpcId,
        lastRoastResult: summary.lastRoastResult,
      },
      npcsContext,
      collectedTitles,
      llmConfig
    ).then((result) => {
      if (result.source === 'ai') {
        useGameStore.getState().applyBanterBatchResults(result);
      }
    });
  }, [expeditionCycle]);

  // Auto-save expedition when backgrounding the page during exploration
  useEffect(() => {
    const saveIfExploring = () => {
      const state = useGameStore.getState();
      if (
        state.screenPhase === 'playing' &&
        (state.mode === 'EXPLORATION_FOOT' || state.mode === 'EXPLORATION_BOAT')
      ) {
        state.saveExpedition(false);
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') saveIfExploring();
    };
    window.addEventListener('pagehide', saveIfExploring);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', saveIfExploring);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // Unlock Web Audio engines on first user gesture
  useEffect(() => {
    const unlockAudio = () => {
      const state = useGameStore.getState();
      soundEngine.init();
      soundEngine.setMuted(state.audioMuted);
      soundEngine.setVolume(state.sfxVolume);
      musicEngine.init();
      musicEngine.setMuted(state.musicMuted);
      musicEngine.setVolume(state.musicVolume);
      musicEngine.setMusicContext(
        resolveMusicContext(state.screenPhase, state.mode, state.zoneId, state.battle.bossPhase)
      );
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  useEffect(() => {
    soundEngine.setMuted(audioMuted);
    soundEngine.setVolume(sfxVolume);
  }, [audioMuted, sfxVolume]);

  useEffect(() => {
    musicEngine.setMuted(musicMuted);
    musicEngine.setVolume(musicVolume);
  }, [musicMuted, musicVolume]);

  useEffect(() => {
    musicEngine.setMusicContext(resolveMusicContext(screenPhase, mode, zoneId, bossPhase));
  }, [screenPhase, mode, zoneId, bossPhase]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const state = useGameStore.getState();
      const exploring =
        state.mode === 'EXPLORATION_FOOT' ||
        state.mode === 'EXPLORATION_BOAT' ||
        state.mode === 'SCENE_25D';
      const dialogueOrServiceBlocking =
        state.screenPhase !== 'playing' ||
        state.settingsOpen ||
        state.bountyBoardOpen ||
        state.sanctuaryCraftOpen ||
        Boolean(state.activeNpcId);
      const anyRpgModalOpen =
        state.characterSheetOpen ||
        state.inventoryShopOpen ||
        state.questJournalOpen ||
        state.codexOpen ||
        state.worldMapOpen ||
        state.logbookOpen;

      // Phase 2 RPG Modal Hotkeys (outside combat, playing screen, non-typing)
      if (!e.repeat && !isTyping && exploring && !dialogueOrServiceBlocking) {
        if (e.code === 'KeyC') {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleCharacterSheet();
          return;
        }
        if (e.code === 'KeyI') {
          e.preventDefault();
          soundEngine.playUiClick();
          if (state.inventoryShopOpen) {
            state.closeInventoryShop();
          } else {
            if (state.characterSheetOpen) state.toggleCharacterSheet(false);
            if (state.questJournalOpen) state.toggleQuestJournal(false);
            if (state.codexOpen) state.toggleCodex(false);
            if (state.worldMapOpen) state.toggleWorldMap(false);
            if (state.logbookOpen) state.toggleLogbook(false);
            state.openInventoryShop(null);
          }
          return;
        }
        if (e.code === 'KeyJ') {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleQuestJournal();
          return;
        }
        if (e.code === 'KeyK') {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleCodex();
          return;
        }
        if (e.code === 'KeyM') {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleWorldMap();
          return;
        }
      }

      if (e.code === 'Tab' && !isTyping && exploring && !dialogueOrServiceBlocking) {
        e.preventDefault();
        soundEngine.playUiClick();
        state.toggleLogbook();
        return;
      }

      // Exploration-only gameplay shortcuts (strictly blocked whenever any RPG modal is open)
      if (
        e.code === 'KeyF' &&
        !e.repeat &&
        !isTyping &&
        exploring &&
        !dialogueOrServiceBlocking &&
        !anyRpgModalOpen
      ) {
        e.preventDefault();
        soundEngine.playUiClick();
        state.toggleLantern();
        return;
      }

      if (
        e.code === 'KeyH' &&
        !e.repeat &&
        !isTyping &&
        (state.mode === 'EXPLORATION_FOOT' || state.mode === 'SCENE_25D') &&
        !dialogueOrServiceBlocking &&
        !anyRpgModalOpen
      ) {
        e.preventDefault();
        state.useExplorationCidre();
        return;
      }

      // Block overworld spell hotkey [R] while any Phase 2 modal is open
      if (
        e.code === 'KeyR' &&
        !isTyping &&
        (dialogueOrServiceBlocking || anyRpgModalOpen)
      ) {
        e.stopPropagation();
        return;
      }

      if (e.code === 'Escape') {
        if (state.settingsOpen) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleSettings(false);
        } else if (state.sanctuaryCraftOpen) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.closeSanctuaryCraft();
        } else if (state.characterSheetOpen) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleCharacterSheet(false);
        } else if (state.inventoryShopOpen) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.closeInventoryShop();
        } else if (state.questJournalOpen) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleQuestJournal(false);
        } else if (state.codexOpen) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleCodex(false);
        } else if (state.bountyBoardOpen) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleBountyBoard(false);
        } else if (state.worldMapOpen) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleWorldMap(false);
        } else if (state.logbookOpen) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleLogbook(false);
        } else if (state.activeNpcId && !state.roastDuel.panachePending) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.closeNpcDialogue();
        } else if (state.mode === 'SCENE_25D') {
          e.preventDefault();
          soundEngine.playUiClick();
          state.exitScenePlate();
        } else if (state.screenPhase === 'class_select') {
          e.preventDefault();
          soundEngine.playUiClick();
          state.returnToTitle();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Global Gamepad bindings
  useEffect(() => {
    return subscribeGamepadButtons((button) => {
      const state = useGameStore.getState();
      soundEngine.init();
      musicEngine.init();

      if (button === 'START') {
        if (state.settingsOpen) {
          soundEngine.playUiClick();
          state.toggleSettings(false);
        } else if (state.screenPhase !== 'title') {
          soundEngine.playUiClick();
          state.toggleSettings(true);
        }
        return;
      }

      if (button === 'B') {
        if (state.settingsOpen) state.toggleSettings(false);
        else if (state.sanctuaryCraftOpen) state.closeSanctuaryCraft();
        else if (state.characterSheetOpen) state.toggleCharacterSheet(false);
        else if (state.inventoryShopOpen) state.closeInventoryShop();
        else if (state.questJournalOpen) state.toggleQuestJournal(false);
        else if (state.codexOpen) state.toggleCodex(false);
        else if (state.bountyBoardOpen) state.toggleBountyBoard(false);
        else if (state.worldMapOpen) state.toggleWorldMap(false);
        else if (state.logbookOpen) state.toggleLogbook(false);
        else if (state.activeNpcId && !state.roastDuel.panachePending) {
          state.closeNpcDialogue();
        }
        return;
      }

      const exploring =
        state.mode === 'EXPLORATION_FOOT' ||
        state.mode === 'EXPLORATION_BOAT' ||
        state.mode === 'SCENE_25D';
      const overlayBlocking =
        state.screenPhase !== 'playing' ||
        state.bountyBoardOpen ||
        state.sanctuaryCraftOpen ||
        state.characterSheetOpen ||
        state.inventoryShopOpen ||
        state.questJournalOpen ||
        state.codexOpen ||
        state.settingsOpen ||
        Boolean(state.activeNpcId);

      if (button === 'SELECT' && exploring && !overlayBlocking) {
        soundEngine.playUiClick();
        state.toggleWorldMap();
      } else if (button === 'DPAD_UP' && exploring && !overlayBlocking && !state.worldMapOpen) {
        soundEngine.playUiClick();
        state.toggleQuestJournal();
      }
    });
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-granite-950 text-parchment select-none">
      {/* Live V2 HD-2D Three.js + 2.5D Plate Viewport */}
      <GameViewport onBootProgress={handleBootProgress} />

      {/* Subtle Franco-Belgian inked vignette */}
      <div className="bd-vignette fixed inset-0 z-10 pointer-events-none" />

      {screenPhase === 'title' && <TitleScreen />}
      {screenPhase === 'class_select' && <ClassSelectScreen />}
      {screenPhase === 'opening_pan' && <DiegeticHud />}

      {screenPhase === 'playing' && (
        <>
          {(mode === 'EXPLORATION_FOOT' ||
            mode === 'EXPLORATION_BOAT' ||
            mode === 'SCENE_25D') && <DiegeticHud />}
          {mode === 'BATTLE_25D' && <BattleHud />}
          {mode === 'SCENE_25D' && activePlateId === 'ritual_menhir' && (
            <MenhirQteOverlay />
          )}
          {activeNpcId && <NpcDialogueModal />}
          {braspartsBellRung && <VictoryOverlay />}
        </>
      )}

      {/* Persistent Drawers & Modals (Phase 0 + Phase 2 RPG UX) */}
      <CharacterSheetModal />
      <InventoryShopModal />
      <QuestJournalModal />
      <CodexModal />
      <SanctuaryCraftModal />
      <BountyBoardModal />
      <WorldMapModal />
      <LogbookDrawer />
      <SettingsModal />

      {/* Illustrated Loading Screen */}
      {bootOverlayVisible && (
        <LoadingScreen
          progress={bootProgress}
          phaseLabel={bootPhaseLabel}
          subtitle="Penn-ar-Bed V2 · HD-2D · La Veille de Crozon"
          fadingOut={bootFadingOut}
        />
      )}
    </div>
  );
};

export default App;
