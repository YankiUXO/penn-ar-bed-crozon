import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Anchor,
  Award,
  Clock,
  Compass,
  Gem,
  Play,
  Settings,
  Shield,
  Sparkles,
} from 'lucide-react';
import { CHARACTER_CLASSES } from '../config/classes';
import {
  ENCOUNTER_SITES,
  WORLD_REGIONS,
  getWorldRegion,
} from '../config/worldContract';
import { DifficultyId, getDifficultyConfig } from '../config/difficulty';
import { RELIC_LIST } from '../config/relics';
import { soundEngine } from '../engine/audio/soundEngine';
import {
  subscribeGamepadButtons,
  useInputPrompts,
} from '../engine/input/inputManager';
import { useGameStore } from '../state/gameStore';
import {
  formatSaveTimestamp,
  getSaveSummary,
  loadSavedExpedition,
  SaveSummary,
} from '../state/saveSystem';

type TitleMenuItemId = 'continue' | 'new' | 'options';

function getDifficultyBadgeClass(id: DifficultyId): string {
  switch (id) {
    case 'annwn':
      return 'bg-[#361114]/90 border-[#d95b5b]/70 text-[#fca5a5]';
    case 'recit':
      return 'bg-[#102226]/90 border-[#5ccbc2]/60 text-[#9ce3dc]';
    case 'veilleur':
    default:
      return 'bg-[#261c0d]/90 border-[#c89b4b]/70 text-[#f0d388]';
  }
}

export const TitleScreen: React.FC = () => {
  const lastSavedAt = useGameStore((s) => s.lastSavedAt);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const continueSavedExpedition = useGameStore((s) => s.continueSavedExpedition);
  const goToClassSelect = useGameStore((s) => s.goToClassSelect);
  const toggleSettings = useGameStore((s) => s.toggleSettings);

  const { glyph, isGamepad } = useInputPrompts();

  const [saveInfo, setSaveInfo] = useState<{
    summary: SaveSummary;
    regionTitle: string;
  } | null>(() => {
    const summary = getSaveSummary();
    if (!summary) return null;
    const data = loadSavedExpedition();
    const pos = data
      ? data.mode === 'EXPLORATION_BOAT'
        ? data.boat
        : data.player
      : null;
    const regionTitle = pos
      ? getWorldRegion(data?.zoneId ?? 'crozon_rade', pos.x, pos.z).title
      : WORLD_REGIONS.hamlet.title;
    return { summary, regionTitle };
  });

  useEffect(() => {
    const summary = getSaveSummary();
    if (!summary) {
      setSaveInfo(null);
      return;
    }
    const data = loadSavedExpedition();
    const pos = data
      ? data.mode === 'EXPLORATION_BOAT'
        ? data.boat
        : data.player
      : null;
    const regionTitle = pos
      ? getWorldRegion(data?.zoneId ?? 'crozon_rade', pos.x, pos.z).title
      : WORLD_REGIONS.hamlet.title;
    setSaveInfo({ summary, regionTitle });
  }, [lastSavedAt, settingsOpen]);

  const menuOrder = useMemo<TitleMenuItemId[]>(
    () => (saveInfo ? ['continue', 'new', 'options'] : ['new', 'options']),
    [saveInfo]
  );

  const [focusedIndex, setFocusedIndex] = useState(0);

  useEffect(() => {
    setFocusedIndex((prev) => Math.min(prev, menuOrder.length - 1));
  }, [menuOrder.length]);

  const handleContinue = useCallback(() => {
    soundEngine.init();
    soundEngine.playUiClick();
    continueSavedExpedition();
  }, [continueSavedExpedition]);

  const handleNewExpedition = useCallback(() => {
    soundEngine.init();
    soundEngine.playUiClick();
    goToClassSelect();
  }, [goToClassSelect]);

  const handleOpenOptions = useCallback(() => {
    soundEngine.init();
    soundEngine.playUiClick();
    toggleSettings(true);
  }, [toggleSettings]);

  const activateMenuItem = useCallback(
    (item: TitleMenuItemId) => {
      if (item === 'continue') {
        handleContinue();
      } else if (item === 'new') {
        handleNewExpedition();
      } else {
        handleOpenOptions();
      }
    },
    [handleContinue, handleNewExpedition, handleOpenOptions]
  );

  // Keyboard navigation on Title Screen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const state = useGameStore.getState();
      if (state.screenPhase !== 'title' || state.settingsOpen) return;

      if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        soundEngine.playUiClick();
        setFocusedIndex((prev) => (prev + 1) % menuOrder.length);
      } else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'KeyZ') {
        e.preventDefault();
        soundEngine.playUiClick();
        setFocusedIndex((prev) => (prev - 1 + menuOrder.length) % menuOrder.length);
      } else if (!e.repeat && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        activateMenuItem(menuOrder[focusedIndex] ?? menuOrder[0]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activateMenuItem, focusedIndex, menuOrder]);

  // Gamepad navigation on Title Screen (D-pad / A confirm / Start options)
  useEffect(() => {
    return subscribeGamepadButtons((button) => {
      const state = useGameStore.getState();
      if (state.screenPhase !== 'title' || state.settingsOpen) return;

      if (button === 'DPAD_DOWN') {
        soundEngine.playUiClick();
        setFocusedIndex((prev) => (prev + 1) % menuOrder.length);
      } else if (button === 'DPAD_UP') {
        soundEngine.playUiClick();
        setFocusedIndex((prev) => (prev - 1 + menuOrder.length) % menuOrder.length);
      } else if (button === 'A') {
        activateMenuItem(menuOrder[focusedIndex] ?? menuOrder[0]);
      } else if (button === 'START') {
        handleOpenOptions();
      }
    });
  }, [activateMenuItem, focusedIndex, handleOpenOptions, menuOrder]);

  const baseUrl = import.meta.env.BASE_URL || './';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const emblemArtUrl = `${normalizedBase}art/cove-boat.webp`;

  const saveDifficulty = saveInfo
    ? getDifficultyConfig(saveInfo.summary.difficulty)
    : null;

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between p-5 sm:p-8 overflow-hidden select-none">
      {/* Soft left-to-right dark-iron atmospheric scrim preserving the live stormy 3D Finistère backdrop */}
      <div
        className="pointer-events-none fixed inset-y-0 left-0 w-full md:w-[58%] max-w-[700px] -z-10"
        style={{
          background:
            'linear-gradient(90deg, rgba(6, 9, 11, 0.92) 0%, rgba(8, 12, 15, 0.80) 62%, rgba(8, 12, 15, 0.25) 86%, rgba(8, 12, 15, 0) 100%)',
        }}
      />
      <div className="pointer-events-none fixed inset-x-0 bottom-0 h-28 -z-10 bg-gradient-to-t from-[#050709]/90 to-transparent" />

      {/* TOP STRIP: Era & Version Crest */}
      <div className="flex items-center justify-between gap-4">
        <div className="inline-flex items-center gap-2 px-3 py-1 bg-[#080b0d]/90 border border-[#c89b4b]/50 text-[10px] font-sans uppercase tracking-[0.22em] text-[#e6c47c] shadow-[0_4px_14px_rgba(0,0,0,0.8)]">
          <Compass className="w-3.5 h-3.5 text-[#c89b4b]" />
          <span>Finistère, XIVe siècle · Le Finistère Vivant</span>
        </div>

        <div className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1 bg-[#080b0d]/80 border border-[#3a4246]/80 text-[10px] font-sans uppercase tracking-[0.18em] text-[#d6ccb8]/70">
          <span>V2 HD-2D · La Veille de Crozon</span>
          <span className="text-[#c89b4b]">·</span>
          <span>100% Hors-Ligne</span>
        </div>
      </div>

      {/* CENTER-LEFT: Title Medallion & Menu Actions */}
      <div className="pointer-events-auto w-full max-w-[490px] space-y-5 my-auto py-2">
        {/* Title Block with Franco-Belgian WebP Emblem Accent */}
        <header className="space-y-2.5">
          <div className="flex items-center gap-3.5">
            <div className="relative w-16 h-16 shrink-0 border-2 border-[#c89b4b]/75 bg-[#0a0e10] overflow-hidden shadow-[0_0_20px_rgba(200,155,75,0.25),3px_4px_12px_rgba(0,0,0,0.9)]">
              <img
                src={emblemArtUrl}
                alt="Crique de Crozon"
                className="w-full h-full object-cover object-center opacity-90"
              />
              <div className="pointer-events-none absolute inset-0 border border-black/80" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-sans uppercase tracking-[0.28em] text-[#5ccbc2] font-semibold">
                Crique de Crozon
              </div>
              <h1 className="font-serif text-3xl sm:text-4xl font-extrabold tracking-[0.06em] text-[#f0e6d2] leading-none drop-shadow-[0_4px_0_rgba(5,7,9,0.95)] mt-0.5">
                PENN-AR-BED
              </h1>
              <div className="font-serif text-lg sm:text-xl font-bold tracking-[0.16em] text-[#c89b4b] drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] mt-0.5">
                LE VOILE D&apos;YS
              </div>
            </div>
          </div>

          <div className="h-[1px] w-full bg-gradient-to-r from-[#c89b4b]/75 via-[#5ccbc2]/40 to-transparent" />

          <p className="font-body italic text-sm sm:text-[15px] text-[#ded5c3]/85 leading-snug max-w-[440px]">
            Des landes battues par le suroît jusqu&apos;aux cimes de l&apos;Arrée, rallumez les
            amers de Crozon et répondez au glas englouti d&apos;Ys.
          </p>
        </header>

        {/* Primary Menu Stack */}
        <nav className="space-y-2.5" aria-label="Menu principal">
          {saveInfo && saveDifficulty && (
            <button
              type="button"
              onMouseEnter={() => setFocusedIndex(menuOrder.indexOf('continue'))}
              onClick={handleContinue}
              className={`bd-button w-full px-4 py-3 text-left transition-all flex items-center justify-between gap-3 ${
                menuOrder[focusedIndex] === 'continue'
                  ? 'bg-gradient-to-r from-[#14292e]/95 via-[#1c1a12]/95 to-[#2b200e]/95 border-[#e6c47c] ring-1 ring-[#c89b4b]/75 shadow-[0_0_24px_rgba(200,155,75,0.28),3px_4px_12px_rgba(0,0,0,0.92)]'
                  : 'bg-gradient-to-r from-[#102024]/90 via-[#151510]/90 to-[#1f170c]/90 border-[#5ccbc2]/65 hover:border-[#e6c47c]'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 font-serif text-base font-extrabold uppercase tracking-wider text-[#f5ebd4]">
                    <Play className="w-4 h-4 text-[#c89b4b] fill-[#c89b4b]" />
                    Continuer
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 border text-[9.5px] font-sans font-bold uppercase tracking-wider ${getDifficultyBadgeClass(
                      saveDifficulty.id
                    )}`}
                  >
                    <Shield className="w-2.5 h-2.5" />
                    {saveDifficulty.label}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-sans text-[#9ce3dc]/85 tabular-nums">
                    <Clock className="w-3 h-3" />
                    {formatSaveTimestamp(saveInfo.summary.savedAt)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs font-body leading-tight">
                  <span className="font-serif font-bold text-[#e6dcc8]">
                    {CHARACTER_CLASSES[saveInfo.summary.classId].name}
                  </span>
                  <span className="text-[#e6c47c] italic">{saveInfo.regionTitle}</span>
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-sans font-bold text-[#f0d388] tabular-nums">
                    <Award className="w-3 h-3 text-[#c89b4b]" />
                    Rang {saveInfo.summary.rank}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-sans text-[#9ce3dc] tabular-nums">
                    <Sparkles className="w-3 h-3 text-[#a78bfa]" />
                    Pierres {saveInfo.summary.purifiedWaysidesCount}/{ENCOUNTER_SITES.length}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-sans text-[#ded5c3]/80 tabular-nums">
                    <Gem className="w-3 h-3 text-[#c89b4b]" />
                    {saveInfo.summary.relicsCount}/{RELIC_LIST.length}
                  </span>
                </div>
              </div>

              <span className="px-2 py-1 bg-[#c89b4b] text-[#090c0e] font-sans font-extrabold text-[10px] uppercase tracking-wider shrink-0">
                {isGamepad ? glyph('confirm') : 'Jouer'}
              </span>
            </button>
          )}

          <button
            type="button"
            onMouseEnter={() => setFocusedIndex(menuOrder.indexOf('new'))}
            onClick={handleNewExpedition}
            className={`bd-button w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition-all ${
              menuOrder[focusedIndex] === 'new'
                ? saveInfo
                  ? 'bg-[#1b2226]/95 border-[#c89b4b] ring-1 ring-[#c89b4b]/60 text-[#f5ebd4]'
                  : 'bg-[#c89b4b] hover:bg-[#d8ac5e] border-[#f0d388] text-[#090c0e]'
                : saveInfo
                ? 'bg-[#0e1316]/90 hover:bg-[#171f24] border-[#384145] text-[#e6dcc8]'
                : 'bg-[#c89b4b]/90 hover:bg-[#d8ac5e] border-[#c89b4b] text-[#090c0e]'
            }`}
          >
            <div className="flex items-center gap-3">
              <Anchor
                className={`w-4 h-4 shrink-0 ${
                  !saveInfo ? 'text-[#090c0e]' : 'text-[#c89b4b]'
                }`}
              />
              <div>
                <div className="font-serif text-sm sm:text-base font-extrabold uppercase tracking-wider leading-tight">
                  Nouvelle Expédition
                </div>
                <div
                  className={`text-[11px] font-body italic leading-tight ${
                    !saveInfo ? 'text-[#090c0e]/80' : 'text-[#cfc6b4]/75'
                  }`}
                >
                  Choisir une lignée bretonne et appareiller vers le Hameau de Ker-Ys
                </div>
              </div>
            </div>
            {menuOrder[focusedIndex] === 'new' && (
              <span
                className={`w-2 h-2 rotate-45 shrink-0 ${
                  !saveInfo ? 'bg-[#090c0e]' : 'bg-[#c89b4b]'
                }`}
              />
            )}
          </button>

          <button
            type="button"
            onMouseEnter={() => setFocusedIndex(menuOrder.indexOf('options'))}
            onClick={handleOpenOptions}
            className={`bd-button w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-all ${
              menuOrder[focusedIndex] === 'options'
                ? 'bg-[#161e22]/95 border-[#5ccbc2] ring-1 ring-[#5ccbc2]/55 text-[#f0e6d2]'
                : 'bg-[#0c1013]/90 hover:bg-[#141b1f] border-[#323a3e] text-[#dad1bf]'
            }`}
          >
            <div className="flex items-center gap-3">
              <Settings className="w-4 h-4 text-[#5ccbc2] shrink-0" />
              <div>
                <div className="font-serif text-sm font-bold uppercase tracking-wider leading-tight">
                  Options
                </div>
                <div className="text-[11px] font-sans text-[#cfc6b4]/70 leading-tight">
                  Difficulté · Clavier AZERTY/QWERTY · Audio · Graphismes
                </div>
              </div>
            </div>
            <span className="px-1.5 py-0.5 bg-[#090c0e]/90 border border-[#3e484c] text-[10px] font-sans font-semibold text-[#9ce3dc] shrink-0">
              {glyph('settings')}
            </span>
          </button>
        </nav>
      </div>

      {/* BOTTOM BAR: Live Input Prompts & Atmosphere Tag */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] font-sans text-[#d6ccb8]/70">
        <div className="inline-flex items-center gap-3 px-3 py-1.5 bg-[#080b0d]/85 border border-[#323a3e]/85">
          <span>
            <kbd className="px-1.5 py-0.5 bg-[#12171a] border border-[#4a5458] text-[#e6c47c] font-bold mr-1">
              {isGamepad ? glyph('dpad_nav') : '↑/↓'}
            </kbd>
            Naviguer
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 bg-[#12171a] border border-[#4a5458] text-[#e6c47c] font-bold mr-1">
              {glyph('confirm')}
            </kbd>
            Confirmer
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 bg-[#12171a] border border-[#4a5458] text-[#5ccbc2] font-bold mr-1">
              {glyph('settings')}
            </kbd>
            Options
          </span>
        </div>

        <div className="hidden md:block font-body italic text-xs text-[#cfc6b4]/65">
          « Sous la pluie de Crozon, les pierres se souviennent. »
        </div>
      </div>
    </div>
  );
};
