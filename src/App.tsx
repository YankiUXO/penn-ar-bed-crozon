import React, { useEffect, useState } from 'react';
import { getWorldRegion } from './config/crozonWorld';
import { musicEngine, MusicContextId } from './engine/audio/musicEngine';
import { soundEngine } from './engine/audio/soundEngine';
import {
  setKeyboardLayout as setInputKeyboardLayout,
  subscribeGamepadButtons,
  useInputPrompts,
} from './engine/input/inputManager';
import { preloadBootAssets } from './scene/characterLoader';
import { GameCanvas } from './scene/GameCanvas';
import { runtimeState, ScreenPhase, useGameStore } from './state/gameStore';
import { BattleHud } from './ui/BattleHud';
import { BountyBoardModal } from './ui/BountyBoardModal';
import { ClassSelectScreen } from './ui/ClassSelectScreen';
import { DialoguePanel } from './ui/DialoguePanel';
import { DiegeticHud } from './ui/DiegeticHud';
import { HermitDialogueModal } from './ui/HermitDialogueModal';
import { LoadingScreen } from './ui/LoadingScreen';
import { LogbookDrawer } from './ui/LogbookDrawer';
import { MenhirQteOverlay } from './ui/MenhirQteOverlay';
import { SanctuaryCraftModal } from './ui/SanctuaryCraftModal';
import { SettingsModal } from './ui/SettingsModal';
import { TitleScreen } from './ui/TitleScreen';
import { VictoryOverlay } from './ui/VictoryOverlay';
import { WorldMapModal } from './ui/WorldMapModal';

function resolveMusicContext(
  screenPhase: ScreenPhase,
  mode: ReturnType<typeof useGameStore.getState>['mode'],
  bossPhase: 1 | 2
): MusicContextId {
  if (screenPhase === 'title' || screenPhase === 'class_select') {
    return 'menu';
  }
  if (mode === 'BATTLE') {
    return bossPhase === 2 ? 'boss_phase2' : 'battle';
  }
  const actorX = mode === 'BOAT' ? runtimeState.boat.x : runtimeState.player.x;
  const actorZ = mode === 'BOAT' ? runtimeState.boat.z : runtimeState.player.z;
  const region = getWorldRegion(actorX, actorZ);
  switch (region) {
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
  const activeNpc = useGameStore((s) => s.activeNpc);
  const bossPhase = useGameStore((s) => s.battle.bossPhase);
  const endingClimaxActive = useGameStore((s) => s.endingClimaxActive);
  const beaconCutsceneActive = useGameStore((s) => s.beaconCutsceneActive);
  const setBeaconCutsceneActive = useGameStore((s) => s.setBeaconCutsceneActive);
  const braspartsBellCutsceneActive = useGameStore((s) => s.braspartsBellCutsceneActive);
  const setBraspartsBellCutsceneActive = useGameStore((s) => s.setBraspartsBellCutsceneActive);
  const audioMuted = useGameStore((s) => s.audioMuted);
  const musicMuted = useGameStore((s) => s.musicMuted);
  const musicVolume = useGameStore((s) => s.musicVolume);
  const sfxVolume = useGameStore((s) => s.sfxVolume);

  const { glyph } = useInputPrompts();

  // Seamless handoff from main.tsx LoadingScreen while preloading only initial hero + hamlet/cove core (<10 MB)
  const [bootProgress, setBootProgress] = useState(55);
  const [bootPhaseLabel, setBootPhaseLabel] = useState(
    'Chargement du veilleur et du hameau de Ker-Ys…'
  );
  const [bootFadingOut, setBootFadingOut] = useState(false);
  const [bootOverlayVisible, setBootOverlayVisible] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let unmountTimer: number | null = null;
    const initialState = useGameStore.getState();

    // Sync persisted keyboard layout into inputManager on boot
    setInputKeyboardLayout(initialState.keyboardLayout);

    const finishBoot = () => {
      if (cancelled) return;
      setBootProgress(100);
      setBootPhaseLabel('Crique de Crozon prête');
      setBootFadingOut(true);
      unmountTimer = window.setTimeout(() => {
        if (!cancelled) {
          setBootOverlayVisible(false);
        }
      }, 460);
    };

    const safetyTimer = window.setTimeout(finishBoot, 6500);

    preloadBootAssets(initialState.classId, (pct, label) => {
      if (cancelled) return;
      const mapped = Math.min(99, Math.max(55, Math.round(55 + pct * 0.44)));
      setBootProgress(mapped);
      if (label) {
        setBootPhaseLabel(label);
      }
    })
      .catch((err) => {
        console.error('[Penn Ar Bed] Boot asset preload warning:', err);
      })
      .finally(() => {
        window.clearTimeout(safetyTimer);
        finishBoot();
      });

    return () => {
      cancelled = true;
      window.clearTimeout(safetyTimer);
      if (unmountTimer !== null) {
        window.clearTimeout(unmountTimer);
      }
    };
  }, []);

  // Auto-save expedition when leaving or backgrounding the page during exploration
  useEffect(() => {
    const saveIfExploring = () => {
      const state = useGameStore.getState();
      if (
        state.screenPhase === 'playing' &&
        (state.mode === 'FOOT' || state.mode === 'BOAT')
      ) {
        state.saveExpedition(false);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        saveIfExploring();
      }
    };

    window.addEventListener('pagehide', saveIfExploring);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', saveIfExploring);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // Unlock both Web Audio engines on the first user gesture anywhere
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
        resolveMusicContext(state.screenPhase, state.mode, state.battle.bossPhase)
      );
    };

    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  // Keep procedural SFX engine mute & volume synced with store
  useEffect(() => {
    soundEngine.setMuted(audioMuted);
    soundEngine.setVolume(sfxVolume);
  }, [audioMuted, sfxVolume]);

  // Keep studio orchestral music engine mute & volume synced with store
  useEffect(() => {
    musicEngine.setMuted(musicMuted);
    musicEngine.setVolume(musicVolume);
  }, [musicMuted, musicVolume]);

  // Crossfade studio music cleanly across screenPhase, mode & Boss Phase 2 transitions
  useEffect(() => {
    musicEngine.setMusicContext(resolveMusicContext(screenPhase, mode, bossPhase));
  }, [screenPhase, mode, bossPhase]);

  // Global Keyboard bindings (Tab, M, C, Escape, Space skip for Opening Pan / Ending Climax / Cutscenes)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      const state = useGameStore.getState();

      // Skip Opening Camera Pan
      if (
        state.screenPhase === 'opening_pan' &&
        !state.settingsOpen &&
        !e.repeat &&
        (e.code === 'Space' || e.code === 'Escape' || e.code === 'Enter')
      ) {
        e.preventDefault();
        soundEngine.playUiClick();
        state.skipOpeningPan();
        return;
      }

      // Skip Passe du Large Ending Climax
      if (
        state.endingClimaxActive &&
        !e.repeat &&
        (e.code === 'Space' || e.code === 'Escape' || e.code === 'Enter')
      ) {
        e.preventDefault();
        soundEngine.playUiClick();
        state.skipEndingClimax();
        return;
      }

      // Skip Brasparts Bell Cutscene
      if (
        state.braspartsBellCutsceneActive &&
        !e.repeat &&
        (e.code === 'Space' || e.code === 'Escape')
      ) {
        e.preventDefault();
        soundEngine.playUiClick();
        state.setBraspartsBellCutsceneActive(false);
        return;
      }

      // Skip Open Sea Beacon Cutscene
      if (state.beaconCutsceneActive && !e.repeat && (e.code === 'Space' || e.code === 'Escape')) {
        e.preventDefault();
        soundEngine.playUiClick();
        state.setBeaconCutsceneActive(false);
        return;
      }

      const overlayBlockingHotkeys =
        state.screenPhase !== 'playing' ||
        state.endingClimaxActive ||
        state.beaconCutsceneActive ||
        state.braspartsBellCutsceneActive ||
        state.bountyBoardOpen ||
        state.sanctuaryCraftOpen;

      if (e.code === 'Tab' && !isTyping) {
        if ((state.mode === 'FOOT' || state.mode === 'BOAT') && !overlayBlockingHotkeys) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleLogbook();
        }
        return;
      }

      if (e.code === 'KeyM' && !e.repeat && !isTyping) {
        if ((state.mode === 'FOOT' || state.mode === 'BOAT') && !overlayBlockingHotkeys) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleWorldMap();
        }
        return;
      }

      if (e.code === 'KeyC' && !e.repeat && !isTyping) {
        if (
          state.mode === 'FOOT' &&
          !overlayBlockingHotkeys &&
          !state.settingsOpen &&
          !state.worldMapOpen &&
          !state.logbookOpen
        ) {
          e.preventDefault();
          state.useExplorationCidre();
        }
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
        } else if (
          state.mode === 'DIALOGUE' &&
          !state.pendingTensionChoice &&
          !state.pendingDialogueQte
        ) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.closeDialogue();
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

  // Global Gamepad bindings (A skip cutscenes/pans, Start toggle settings, Select toggle map, DPAD_UP toggle logbook, B close overlays)
  useEffect(() => {
    return subscribeGamepadButtons((button) => {
      const state = useGameStore.getState();

      // Unlock audio smoothly on first gamepad press too
      soundEngine.init();
      musicEngine.init();

      if (button === 'A') {
        if (state.screenPhase === 'opening_pan' && !state.settingsOpen) {
          soundEngine.playUiClick();
          state.skipOpeningPan();
          return;
        }
        if (state.endingClimaxActive) {
          soundEngine.playUiClick();
          state.skipEndingClimax();
          return;
        }
        if (state.braspartsBellCutsceneActive) {
          soundEngine.playUiClick();
          state.setBraspartsBellCutsceneActive(false);
          return;
        }
        if (state.beaconCutsceneActive) {
          soundEngine.playUiClick();
          state.setBeaconCutsceneActive(false);
          return;
        }
      }

      if (button === 'START') {
        if (state.settingsOpen) {
          soundEngine.playUiClick();
          state.toggleSettings(false);
          return;
        }
        if (state.screenPhase !== 'title') {
          soundEngine.playUiClick();
          state.toggleSettings(true);
          return;
        }
      }

      if (button === 'B') {
        if (state.settingsOpen) {
          soundEngine.playUiClick();
          state.toggleSettings(false);
          return;
        }
        if (state.sanctuaryCraftOpen) {
          soundEngine.playUiClick();
          state.closeSanctuaryCraft();
          return;
        }
        if (state.bountyBoardOpen) {
          soundEngine.playUiClick();
          state.toggleBountyBoard(false);
          return;
        }
        if (state.worldMapOpen) {
          soundEngine.playUiClick();
          state.toggleWorldMap(false);
          return;
        }
        if (state.logbookOpen) {
          soundEngine.playUiClick();
          state.toggleLogbook(false);
          return;
        }
        if (
          state.mode === 'DIALOGUE' &&
          !state.pendingTensionChoice &&
          !state.pendingDialogueQte
        ) {
          soundEngine.playUiClick();
          state.closeDialogue();
          return;
        }
      }

      const overlayBlocking =
        state.screenPhase !== 'playing' ||
        state.endingClimaxActive ||
        state.beaconCutsceneActive ||
        state.braspartsBellCutsceneActive ||
        state.bountyBoardOpen ||
        state.sanctuaryCraftOpen ||
        state.settingsOpen;

      if (
        button === 'SELECT' &&
        (state.mode === 'FOOT' || state.mode === 'BOAT') &&
        !overlayBlocking
      ) {
        soundEngine.playUiClick();
        state.toggleWorldMap();
        return;
      }

      if (
        button === 'DPAD_UP' &&
        (state.mode === 'FOOT' || state.mode === 'BOAT') &&
        !overlayBlocking &&
        !state.worldMapOpen
      ) {
        soundEngine.playUiClick();
        state.toggleLogbook();
      }
    });
  }, []);

  const cutsceneActive = beaconCutsceneActive || braspartsBellCutsceneActive;

  return (
    <div className="relative w-full h-full overflow-hidden bg-granite-950 text-parchment select-none">
      {/* Live 3D Breton Cove Scene (always mounted so TitleScreen / ClassSelect float over live stormy Finistère) */}
      <GameCanvas />

      {/* Subtle Franco-Belgian inked vignette */}
      <div className="bd-vignette fixed inset-0 z-10 pointer-events-none" />

      {/* Screen-Phase & Mode-Driven Indie RPG Flow */}
      {screenPhase === 'title' && <TitleScreen />}
      {screenPhase === 'class_select' && <ClassSelectScreen />}
      {screenPhase === 'opening_pan' && <DiegeticHud />}

      {screenPhase === 'playing' && (
        <>
          {endingClimaxActive ? (
            <DiegeticHud />
          ) : (
            <>
              {(mode === 'FOOT' || mode === 'BOAT') && !cutsceneActive && <DiegeticHud />}
              {mode === 'BATTLE' && <BattleHud />}
              {mode === 'RITUAL_QTE' && <MenhirQteOverlay />}
              {mode === 'DIALOGUE' &&
                !cutsceneActive &&
                (activeNpc === 'ronan' ? (
                  <HermitDialogueModal />
                ) : activeNpc === 'yann' || activeNpc === 'katell' ? (
                  <DialoguePanel />
                ) : null)}
              {mode === 'VICTORY' && <VictoryOverlay />}
            </>
          )}
        </>
      )}

      {/* Brasparts Sanctuary Bell Cutscene Letterbox Overlay */}
      {braspartsBellCutsceneActive && (
        <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between">
          <div className="h-11 md:h-14 w-full bg-[#040608] border-b border-[#5ccbc2]/50" />
          <div className="flex flex-col items-center gap-3 pb-6 px-4">
            <div className="px-10 py-3 bg-gradient-to-r from-transparent via-[#070b0d]/90 to-transparent text-center">
              <div className="flex items-center justify-center gap-2 mb-1">
                <div className="h-[1px] w-16 bg-gradient-to-r from-transparent to-[#5ccbc2]/85" />
                <div className="w-2.5 h-2.5 rotate-45 bg-[#e6c47c] border border-black shadow-[0_0_10px_rgba(92,203,194,0.85)]" />
                <div className="h-[1px] w-16 bg-gradient-to-l from-transparent to-[#5ccbc2]/85" />
              </div>
              <div className="font-serif text-base md:text-2xl font-extrabold uppercase tracking-[0.22em] text-[#f2d68d] drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)]">
                « LE GLAS DE BRASPARTS — LE VOILE D&apos;YS SE FEND »
              </div>
              <div className="mt-1 text-xs md:text-sm font-body italic text-[#9ce3dc]/90 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
                Les trois sceaux du Finistère ont répondu à l&apos;airain de Saint-Michel.
              </div>
              <div className="mt-1.5 h-[1px] w-full bg-gradient-to-r from-transparent via-[#c89b4b]/75 to-transparent" />
            </div>
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                setBraspartsBellCutsceneActive(false);
              }}
              className="pointer-events-auto bd-button px-3 py-1 bg-[#0b0e10]/90 hover:bg-[#171e22] text-[11px] font-sans uppercase tracking-wider text-[#d6ccb8]/85 border-[#485256]"
            >
              [{glyph('skip')}] Passer
            </button>
          </div>
          <div className="h-11 md:h-14 w-full bg-[#040608] border-t border-[#5ccbc2]/50" />
        </div>
      )}

      {/* Open Sea Beacon Ignition Cinematic Overlay */}
      {beaconCutsceneActive && !braspartsBellCutsceneActive && (
        <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between">
          <div className="h-11 md:h-14 w-full bg-[#040608] border-b border-[#c89b4b]/45" />
          <div className="flex flex-col items-center gap-3 pb-6 px-4">
            <div className="px-10 py-2.5 bg-gradient-to-r from-transparent via-[#07090b]/90 to-transparent text-center">
              <div className="flex items-center justify-center gap-2 mb-1">
                <div className="h-[1px] w-16 bg-gradient-to-r from-transparent to-[#c89b4b]/85" />
                <div className="w-2 h-2 rotate-45 bg-[#c89b4b] border border-black" />
                <div className="h-[1px] w-16 bg-gradient-to-l from-transparent to-[#c89b4b]/85" />
              </div>
              <div className="font-serif text-base md:text-2xl font-extrabold uppercase tracking-[0.22em] text-[#e6c47c] drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]">
                « LA PASSE DU LARGE S&apos;OUVRE — LES FLÈCHES D&apos;YS »
              </div>
              <div className="mt-1 h-[1px] w-full bg-gradient-to-r from-transparent via-[#c89b4b]/70 to-transparent" />
            </div>
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                setBeaconCutsceneActive(false);
              }}
              className="pointer-events-auto bd-button px-3 py-1 bg-[#0b0e10]/90 hover:bg-[#171e22] text-[11px] font-sans uppercase tracking-wider text-[#d6ccb8]/85 border-[#485256]"
            >
              [{glyph('skip')}] Passer
            </button>
          </div>
          <div className="h-11 md:h-14 w-full bg-[#040608] border-t border-[#c89b4b]/45" />
        </div>
      )}

      {/* Persistent Drawers & Modals */}
      <SanctuaryCraftModal />
      <BountyBoardModal />
      <WorldMapModal />
      <LogbookDrawer />
      <SettingsModal />

      {/* Smooth Boot Handoff Illustrated LoadingScreen */}
      {bootOverlayVisible && (
        <LoadingScreen
          progress={bootProgress}
          phaseLabel={bootPhaseLabel}
          subtitle="Initialisation de la Crique de Crozon et de la bande-son orchestrale"
          fadingOut={bootFadingOut}
        />
      )}
    </div>
  );
};

export default App;
