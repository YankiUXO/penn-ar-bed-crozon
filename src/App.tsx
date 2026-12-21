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

function resolveMusicTheme(
  mode: ReturnType<typeof useGameStore.getState>['mode']
): 'menu' | 'exploration' | 'battle' {
  if (mode === 'CLASS_SELECT') return 'menu';
  if (mode === 'BATTLE') return 'battle';
  return 'exploration';
}

export const App: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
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
      musicEngine.setTheme(resolveMusicTheme(state.mode));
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

  // Keep chamber music engine mute & volume synced with store
  useEffect(() => {
    musicEngine.setMuted(musicMuted);
    musicEngine.setVolume(musicVolume);
  }, [musicMuted, musicVolume]);

  // Crossfade chamber music theme cleanly when game mode changes
  useEffect(() => {
    musicEngine.setTheme(resolveMusicTheme(mode));
  }, [mode]);

  // Global Tab (Logbook) & Escape (Close drawers/dialogue) shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      const state = useGameStore.getState();

      if (e.code === 'Tab' && !isTyping) {
        if (state.mode === 'FOOT' || state.mode === 'BOAT') {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleLogbook();
        }
        return;
      }

      if (e.code === 'Escape') {
        if (state.settingsOpen) {
          e.preventDefault();
          soundEngine.playUiClick();
          state.toggleSettings(false);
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
      {(mode === 'FOOT' || mode === 'BOAT') && <DiegeticHud />}
      {mode === 'BATTLE' && <BattleHud />}
      {mode === 'RITUAL_QTE' && <MenhirQteOverlay />}
      {mode === 'DIALOGUE' && <DialoguePanel />}
      {mode === 'VICTORY' && <VictoryOverlay />}

      {/* Persistent Drawers & Modals */}
      <LogbookDrawer />
      <SettingsModal />
    </div>
  );
};

export default App;
