import React, { useEffect } from 'react';
import { musicEngine } from './engine/audio/musicEngine';
import { soundEngine } from './engine/audio/soundEngine';
import { GameCanvas } from './scene/GameCanvas';
import { useGameStore } from './state/gameStore';
import { BattleHud } from './ui/BattleHud';
import { ClassSelectScreen } from './ui/ClassSelectScreen';
import { DialoguePanel } from './ui/DialoguePanel';
import { DiegeticHud } from './ui/DiegeticHud';
import { LogbookDrawer } from './ui/LogbookDrawer';
import { MenhirQteOverlay } from './ui/MenhirQteOverlay';
import { SettingsModal } from './ui/SettingsModal';
import { VictoryOverlay } from './ui/VictoryOverlay';
import { WorldMapModal } from './ui/WorldMapModal';

function resolveMusicTheme(
  mode: ReturnType<typeof useGameStore.getState>['mode'],
  bossPhase: 1 | 2
): 'menu' | 'exploration' | 'battle' | 'boss_phase2' {
  if (mode === 'CLASS_SELECT') return 'menu';
  if (mode === 'BATTLE') {
    return bossPhase === 2 ? 'boss_phase2' : 'battle';
  }
  return 'exploration';
}

export const App: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const bossPhase = useGameStore((s) => s.battle.bossPhase);
  const beaconCutsceneActive = useGameStore((s) => s.beaconCutsceneActive);
  const setBeaconCutsceneActive = useGameStore((s) => s.setBeaconCutsceneActive);
  const audioMuted = useGameStore((s) => s.audioMuted);
  const musicMuted = useGameStore((s) => s.musicMuted);
  const musicVolume = useGameStore((s) => s.musicVolume);
  const sfxVolume = useGameStore((s) => s.sfxVolume);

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
      musicEngine.setTheme(resolveMusicTheme(state.mode, state.battle.bossPhase));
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

  // Crossfade studio music theme cleanly across mode & Boss Phase 2 transitions
  useEffect(() => {
    musicEngine.setTheme(resolveMusicTheme(mode, bossPhase));
  }, [mode, bossPhase]);

  // Global Tab (Logbook), M (World Map), Escape (Close drawers/modals/dialogue), and Space (skip Beacon Cutscene)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      const state = useGameStore.getState();

      if (state.beaconCutsceneActive && !e.repeat && (e.code === 'Space' || e.code === 'Escape')) {
        e.preventDefault();
        soundEngine.playUiClick();
        state.setBeaconCutsceneActive(false);
        return;
      }

      if (e.code === 'Tab' && !isTyping) {
        if ((state.mode === 'FOOT' || state.mode === 'BOAT') && !state.beaconCutsceneActive) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleLogbook();
        }
        return;
      }

      if (e.code === 'KeyM' && !e.repeat && !isTyping) {
        if ((state.mode === 'FOOT' || state.mode === 'BOAT') && !state.beaconCutsceneActive) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleWorldMap();
        }
        return;
      }

      if (e.code === 'Escape') {
        if (state.settingsOpen) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleSettings(false);
        } else if (state.worldMapOpen) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleWorldMap(false);
        } else if (state.logbookOpen) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleLogbook(false);
        } else if (state.mode === 'DIALOGUE' && !state.pendingTensionChoice) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.closeDialogue();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-granite-950 text-parchment select-none">
      {/* Live 3D Breton Cove Scene */}
      <GameCanvas />

      {/* Subtle Franco-Belgian inked vignette */}
      <div className="bd-vignette fixed inset-0 z-10 pointer-events-none" />

      {/* Mode-Driven UI Overlays */}
      {mode === 'CLASS_SELECT' && <ClassSelectScreen />}
      {(mode === 'FOOT' || mode === 'BOAT') && !beaconCutsceneActive && <DiegeticHud />}
      {mode === 'BATTLE' && <BattleHud />}
      {mode === 'RITUAL_QTE' && <MenhirQteOverlay />}
      {mode === 'DIALOGUE' && !beaconCutsceneActive && <DialoguePanel />}
      {mode === 'VICTORY' && <VictoryOverlay />}

      {/* Open Sea Beacon Ignition Cinematic Overlay */}
      {beaconCutsceneActive && (
        <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between">
          <div className="h-11 md:h-14 w-full bg-[#040608] border-b border-[#c89b4b]/45" />
          <div className="flex flex-col items-center gap-3 pb-6 px-4">
            <div className="px-10 py-2.5 bg-gradient-to-r from-transparent via-[#07090b]/90 to-transparent text-center">
              <div className="flex items-center justify-center gap-2 mb-1">
                <div className="h-[1px] w-16 bg-gradient-to-r from-transparent to-[#c89b4b]/85" />
                <div className="w-2 h-2 rotate-45 bg-[#c89b4b] border border-black" />
                <div className="h-[1px] w-16 bg-gradient-to-l from-transparent to-[#c89b4b]/85" />
              </div>
              <div className="font-serif text-base md:text-2xl font-extrabold uppercase tracking-[0.22em] text-[#e6c47c] drop-shadow-[0_2px_8px_rgba(0,0,0,0.98)]">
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
              [Espace] Passer
            </button>
          </div>
          <div className="h-11 md:h-14 w-full bg-[#040608] border-t border-[#c89b4b]/45" />
        </div>
      )}

      {/* Persistent Drawers & Modals */}
      <WorldMapModal />
      <LogbookDrawer />
      <SettingsModal />
    </div>
  );
};

export default App;
