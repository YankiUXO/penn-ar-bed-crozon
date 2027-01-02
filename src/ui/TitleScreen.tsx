import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Anchor,
  Award,
  Clock,
  Compass,
  FolderOpen,
  Gem,
  Play,
  Settings,
  Shield,
  Sparkles,
  Upload,
} from 'lucide-react';
import { CHARACTER_CLASSES } from '../config/classes';
import { DifficultyId, getDifficultyConfig } from '../config/difficulty';
import { RELIC_LIST } from '../config/relics';
import { ENCOUNTER_SITES } from '../config/worldContract';
import { soundEngine } from '../engine/audio/soundEngine';
import {
  subscribeGamepadButtons,
  useInputPrompts,
} from '../engine/input/inputManager';
import { useGameStore } from '../state/gameStore';
import {
  MANUAL_SAVE_SLOT_IDS,
  SAVE_SLOT_LABELS,
  type SaveSlotEntry,
  type SaveSlotId,
  type SaveSummary,
  formatPlayTime,
  formatSaveTimestamp,
  getSaveSummary,
  listSaveSlots,
} from '../state/saveSystem';

type TitleMenuItemId = 'continue' | 'slots' | 'new' | 'options';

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
  const loadFromSlot = useGameStore((s) => s.loadFromSlot);
  const importSaveJson = useGameStore((s) => s.importSaveJson);
  const goToClassSelect = useGameStore((s) => s.goToClassSelect);
  const toggleSettings = useGameStore((s) => s.toggleSettings);

  const { glyph, isGamepad } = useInputPrompts();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [slots, setSlots] = useState<SaveSlotEntry[]>(() => listSaveSlots());
  const [latestSummary, setLatestSummary] = useState<SaveSummary | null>(() => getSaveSummary());
  const [slotsExpanded, setSlotsExpanded] = useState(false);

  const refreshSlots = useCallback(() => {
    setSlots(listSaveSlots());
    setLatestSummary(getSaveSummary());
  }, []);

  useEffect(() => {
    refreshSlots();
  }, [lastSavedAt, settingsOpen, refreshSlots]);

  const occupiedCount = useMemo(
    () => slots.filter((entry) => entry.summary !== null).length,
    [slots]
  );

  const menuOrder = useMemo<TitleMenuItemId[]>(
    () => (latestSummary ? ['continue', 'slots', 'new', 'options'] : ['slots', 'new', 'options']),
    [latestSummary]
  );

  const [focusedIndex, setFocusedIndex] = useState(0);

  useEffect(() => {
    setFocusedIndex((prev) => Math.min(prev, menuOrder.length - 1));
  }, [menuOrder.length]);

  const handleContinue = useCallback(() => {
    soundEngine.init();
    soundEngine.playUiClick();
    continueSavedExpedition(latestSummary?.slotId);
  }, [continueSavedExpedition, latestSummary?.slotId]);

  const handleLoadSlot = useCallback(
    (slotId: SaveSlotId) => {
      soundEngine.init();
      soundEngine.playUiClick();
      loadFromSlot(slotId);
    },
    [loadFromSlot]
  );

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

  const handleToggleSlots = useCallback(() => {
    soundEngine.init();
    soundEngine.playUiClick();
    refreshSlots();
    setSlotsExpanded((prev) => !prev);
  }, [refreshSlots]);

  const handleImportFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const currentSlots = listSaveSlots();
        const firstEmptyManual = MANUAL_SAVE_SLOT_IDS.find(
          (id) => currentSlots.find((s) => s.slotId === id)?.summary === null
        );
        const targetSlot: SaveSlotId = firstEmptyManual ?? 'slot-1';
        const res = importSaveJson(text, targetSlot);
        if (res.ok) {
          refreshSlots();
          setSlotsExpanded(true);
        }
      } catch {
        useGameStore.getState().pushToast('Impossible de lire le fichier JSON.', 'danger');
      }
    },
    [importSaveJson, refreshSlots]
  );

  const activateMenuItem = useCallback(
    (item: TitleMenuItemId) => {
      if (item === 'continue') {
        handleContinue();
      } else if (item === 'slots') {
        handleToggleSlots();
      } else if (item === 'new') {
        handleNewExpedition();
      } else {
        handleOpenOptions();
      }
    },
    [handleContinue, handleToggleSlots, handleNewExpedition, handleOpenOptions]
  );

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

  const saveDifficulty = latestSummary
    ? getDifficultyConfig(latestSummary.difficulty)
    : null;

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between p-5 sm:p-8 overflow-y-auto select-none">
      <div
        className="pointer-events-none fixed inset-y-0 left-0 w-full md:w-[60%] max-w-[740px] -z-10"
        style={{
          background:
            'linear-gradient(90deg, rgba(6, 9, 11, 0.92) 0%, rgba(8, 12, 15, 0.80) 62%, rgba(8, 12, 15, 0.25) 86%, rgba(8, 12, 15, 0) 100%)',
        }}
      />
      <div className="pointer-events-none fixed inset-x-0 bottom-0 h-28 -z-10 bg-gradient-to-t from-[#050709]/90 to-transparent" />

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleImportFile}
        className="hidden"
      />

      {/* TOP STRIP: Diegetic Era Crest */}
      <div className="flex items-center justify-between gap-4">
        <div className="inline-flex items-center gap-2 px-3 py-1 bg-[#0b0f12]/90 border border-[#c89b4b]/55 text-[10.5px] font-sans uppercase tracking-[0.22em] text-[#e6c47c] shadow-[0_4px_14px_rgba(0,0,0,0.82)]">
          <Compass className="w-3.5 h-3.5 text-[#c89b4b]" />
          <span>Finistère, XIVe siècle · Presqu&apos;île de Crozon</span>
        </div>
      </div>

      {/* CENTER-LEFT: Commanding Title Wordmark & Menu Actions */}
      <div className="pointer-events-auto w-full max-w-[540px] space-y-5 my-auto py-2">
        <header className="space-y-3">
          <div className="flex items-center gap-2.5 text-[11px] font-sans uppercase tracking-[0.3em] text-[#d4b679] font-semibold">
            <span className="h-[1px] w-7 bg-[#c89b4b]/80" aria-hidden="true" />
            <span>Rade de Crozon · Chronique d&apos;Iroise</span>
          </div>

          <div className="space-y-1">
            <h1 className="font-serif text-4xl sm:text-[52px] font-extrabold tracking-[0.07em] text-[#f5ebd6] leading-[0.95] drop-shadow-[0_4px_0_rgba(5,7,9,0.96)]">
              PENN-AR-BED
            </h1>
            <div className="font-serif text-xl sm:text-2xl font-bold tracking-[0.22em] text-[#c89b4b] drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] pt-0.5">
              LE VOILE D&apos;YS
            </div>
          </div>

          <div className="flex items-center gap-2.5" aria-hidden="true">
            <span className="h-[1px] w-16 bg-gradient-to-r from-[#c89b4b] to-[#c89b4b]/40" />
            <span className="w-2 h-2 rotate-45 bg-[#c89b4b] border border-[#07090b] shadow-[0_0_8px_rgba(200,155,75,0.55)]" />
            <span className="h-[1px] flex-1 bg-gradient-to-r from-[#c89b4b]/75 via-[#5a4e3d]/45 to-transparent" />
          </div>

          <p className="font-body italic text-sm sm:text-[15.5px] text-[#e2d8c5]/90 leading-snug max-w-[465px]">
            Des landes battues par le suroît jusqu&apos;aux cimes de l&apos;Arrée, rallumez les
            amers de Crozon et répondez au glas englouti d&apos;Ys.
          </p>
        </header>

        {/* Primary Menu Stack */}
        <nav className="space-y-2.5" aria-label="Menu principal">
          {latestSummary && saveDifficulty && (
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
                  <span className="px-1.5 py-0.5 bg-[#0a1417] border border-[#5ccbc2]/55 text-[9.5px] font-sans font-bold uppercase tracking-wider text-[#9ce3dc]">
                    {SAVE_SLOT_LABELS[latestSummary.slotId]}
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
                    {formatSaveTimestamp(latestSummary.savedAt)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs font-body leading-tight">
                  <span className="font-sans text-[10.5px] font-bold uppercase text-[#c89b4b]">
                    Acte {latestSummary.act}
                  </span>
                  <span className="font-serif font-bold text-[#e6dcc8]">
                    {CHARACTER_CLASSES[latestSummary.classId].name}
                  </span>
                  <span className="text-[#e6c47c] italic">{latestSummary.regionName}</span>
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-sans font-bold text-[#f0d388] tabular-nums">
                    <Award className="w-3 h-3 text-[#c89b4b]" />
                    Niv. {latestSummary.level}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-sans text-[#9ce3dc] tabular-nums">
                    <Sparkles className="w-3 h-3 text-[#a78bfa]" />
                    {latestSummary.ecus} Écus · {latestSummary.essenceYs} Ess. ·{' '}
                    {formatPlayTime(latestSummary.playTimeSec)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-sans text-[#ded5c3]/80 tabular-nums">
                    <Gem className="w-3 h-3 text-[#c89b4b]" />
                    {latestSummary.relicsCount}/{RELIC_LIST.length}
                  </span>
                </div>
              </div>

              <span className="px-2 py-1 bg-[#c89b4b] text-[#090c0e] font-sans font-extrabold text-[10px] uppercase tracking-wider shrink-0">
                {isGamepad ? glyph('confirm') : 'Jouer'}
              </span>
            </button>
          )}

          {/* Multi-Slot Picker Toggle + Import JSON */}
          <div className="space-y-2">
            <div className="flex items-stretch gap-2">
              <button
                type="button"
                onMouseEnter={() => setFocusedIndex(menuOrder.indexOf('slots'))}
                onClick={handleToggleSlots}
                className={`bd-button flex-1 px-4 py-2.5 text-left flex items-center justify-between gap-2 transition-all ${
                  menuOrder[focusedIndex] === 'slots'
                    ? 'bg-[#172024]/95 border-[#c89b4b] ring-1 ring-[#c89b4b]/55 text-[#f0e6d2]'
                    : 'bg-[#0d1216]/90 hover:bg-[#151d22] border-[#343f44] text-[#dfd6c5]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <FolderOpen className="w-4 h-4 text-[#e6c47c] shrink-0" />
                  <div>
                    <div className="font-serif text-sm font-bold uppercase tracking-wider leading-tight">
                      Emplacements de Sauvegarde
                    </div>
                    <div className="text-[11px] font-sans text-[#cfc6b4]/75 leading-tight">
                      {occupiedCount}/4 occupés · Auto-Save + 3 emplacements manuels
                    </div>
                  </div>
                </div>
                <span className="text-[10.5px] font-sans font-bold uppercase text-[#e6c47c]">
                  {slotsExpanded ? 'Masquer' : 'Choisir'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundEngine.init();
                  soundEngine.playUiClick();
                  fileInputRef.current?.click();
                }}
                title="Importer une sauvegarde JSON"
                className="bd-button px-3 py-2 bg-[#0d161a]/90 hover:bg-[#14252a] !border-[#5ccbc2]/60 text-[#9ce3dc] font-sans text-[11px] font-bold uppercase flex items-center gap-1.5 shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Importer</span>
              </button>
            </div>

            {slotsExpanded && (
              <div className="bg-[#080c0f]/95 border border-[#c89b4b]/45 p-2.5 space-y-1.5 shadow-[0_10px_28px_rgba(0,0,0,0.85)]">
                {slots.map((entry) => {
                  const s = entry.summary;
                  return (
                    <div
                      key={entry.slotId}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 bg-[#0e1418] border border-[#2d373c]"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-sans">
                          <span
                            className={`font-bold uppercase tracking-wider ${
                              entry.isAuto ? 'text-[#5ccbc2]' : 'text-[#e6c47c]'
                            }`}
                          >
                            {entry.label}
                          </span>
                          {s && (
                            <>
                              <span className="text-parchment/60">·</span>
                              <span className="text-parchment/90 font-semibold">
                                Acte {s.act} · {s.zoneName}
                              </span>
                              <span className="text-parchment/60 tabular-nums">
                                ({formatSaveTimestamp(s.savedAt)})
                              </span>
                            </>
                          )}
                        </div>
                        {s ? (
                          <div className="text-[11px] font-sans text-[#cfc6b4]/80 tabular-nums truncate">
                            {CHARACTER_CLASSES[s.classId].name} · Niv. {s.level} · {s.ecus} Écus ·{' '}
                            {s.essenceYs} Ess.
                            {s.unbankedEssenceYs > 0 ? ` (+${s.unbankedEssenceYs} cale)` : ''} ·{' '}
                            {formatPlayTime(s.playTimeSec)} · Pierres {s.purifiedWaysidesCount}/
                            {ENCOUNTER_SITES.length}
                          </div>
                        ) : (
                          <div className="text-[11px] italic text-parchment/45">
                            Emplacement vide
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!s}
                        onClick={() => handleLoadSlot(entry.slotId)}
                        className="bd-button px-2.5 py-1 bg-[#1b272c] hover:bg-[#25373e] !border-[#5ccbc2]/65 text-[#baf2ec] font-sans text-[10.5px] font-bold uppercase shrink-0 disabled:opacity-35"
                      >
                        Charger
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onMouseEnter={() => setFocusedIndex(menuOrder.indexOf('new'))}
            onClick={handleNewExpedition}
            className={`bd-button w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition-all ${
              menuOrder[focusedIndex] === 'new'
                ? latestSummary
                  ? 'bg-[#1b2226]/95 border-[#c89b4b] ring-1 ring-[#c89b4b]/60 text-[#f5ebd4]'
                  : 'bg-[#c89b4b] hover:bg-[#d8ac5e] border-[#f0d388] text-[#090c0e]'
                : latestSummary
                  ? 'bg-[#0e1316]/90 hover:bg-[#171f24] border-[#384145] text-[#e6dcc8]'
                  : 'bg-[#c89b4b]/90 hover:bg-[#d8ac5e] border-[#c89b4b] text-[#090c0e]'
            }`}
          >
            <div className="flex items-center gap-3">
              <Anchor
                className={`w-4 h-4 shrink-0 ${
                  !latestSummary ? 'text-[#090c0e]' : 'text-[#c89b4b]'
                }`}
              />
              <div>
                <div className="font-serif text-sm sm:text-base font-extrabold uppercase tracking-wider leading-tight">
                  Nouvelle Expédition
                </div>
                <div
                  className={`text-[11px] font-body italic leading-tight ${
                    !latestSummary ? 'text-[#090c0e]/80' : 'text-[#cfc6b4]/75'
                  }`}
                >
                  Choisir une lignée bretonne et appareiller vers le Hameau de Ker-Ys
                </div>
              </div>
            </div>
            {menuOrder[focusedIndex] === 'new' && (
              <span
                className={`w-2 h-2 rotate-45 shrink-0 ${
                  !latestSummary ? 'bg-[#090c0e]' : 'bg-[#c89b4b]'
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
                  Difficulté · Sauvegardes · Clavier AZERTY/QWERTY · Audio · Graphismes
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
