import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CloudDrizzle,
  Compass,
  Cpu,
  Download,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Keyboard,
  KeyRound,
  LogOut,
  Monitor,
  Music,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ALLOWED_LLM_PROVIDERS,
  DEFAULT_PROVIDER_MODELS,
  DEFAULT_ROAST_PROXY_URL,
  type LlmConfig,
  type LlmProvider,
  clearLlmConfig,
  loadLlmConfig,
  saveLlmConfig,
  testLlmConnection,
} from '../ai/roastLlmEngine';
import {
  PHASE_LABELS_FR,
  WEATHER_IDS,
  WEATHER_LABELS_FR,
  type WeatherId,
  formatWorldClock,
  getDayPhase,
} from '../config/atmosphere';
import { CHARACTER_CLASSES } from '../config/classes';
import {
  DIFFICULTY_LIST,
  DifficultyId,
  getDifficultyConfig,
} from '../config/difficulty';
import { soundEngine } from '../engine/audio/soundEngine';
import {
  KeyboardLayout,
  useInputPrompts,
} from '../engine/input/inputManager';
import { GraphicsQuality, runtimeState, useGameStore } from '../state/gameStore';
import {
  MANUAL_SAVE_SLOT_IDS,
  SAVE_SLOT_LABELS,
  type SaveSlotEntry,
  type SaveSlotId,
  exportSaveToJson,
  exportStoreToJson,
  formatPlayTime,
  formatSaveTimestamp,
  listSaveSlots,
} from '../state/saveSystem';
import { CombatAccessibilityControl } from './CombatAccessibilityControl';

type SettingsTabId = 'jeu' | 'image_son' | 'commandes' | 'avance';

const SETTINGS_TABS: ReadonlyArray<{ id: SettingsTabId; label: string }> = [
  { id: 'jeu', label: 'Jeu' },
  { id: 'image_son', label: 'Image & Son' },
  { id: 'commandes', label: 'Commandes' },
  { id: 'avance', label: 'Avancé' },
];

const QUALITY_OPTIONS: Array<{ id: GraphicsQuality; label: string; desc: string }> = [
  { id: 'low', label: 'Basse', desc: 'Pluie légère · Rendu épuré' },
  { id: 'medium', label: 'Moyenne', desc: 'Pluie modérée · Halos doux' },
  { id: 'high', label: 'Haute', desc: 'Tempête complète · Profondeur & lueurs d’encre' },
];

const PROVIDER_LABELS: Record<LlmProvider, string> = {
  offline: 'Hors-ligne (Curé)',
  proxy: 'Proxy (Cloudflare Worker)',
  gemini: 'Google Gemini (BYOK)',
  openai_compatible: 'OpenAI / OpenRouter',
  anthropic: 'Anthropic Claude',
  ollama: 'Ollama Local',
};

export const SettingsModal: React.FC = () => {
  const screenPhase = useGameStore((s) => s.screenPhase);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const toggleSettings = useGameStore((s) => s.toggleSettings);
  const difficulty = useGameStore((s) => s.difficulty);
  const setDifficulty = useGameStore((s) => s.setDifficulty);
  const keyboardLayout = useGameStore((s) => s.keyboardLayout);
  const setKeyboardLayout = useGameStore((s) => s.setKeyboardLayout);
  const returnToTitle = useGameStore((s) => s.returnToTitle);
  const goToClassSelect = useGameStore((s) => s.goToClassSelect);
  const pushToast = useGameStore((s) => s.pushToast);
  const lastSavedAt = useGameStore((s) => s.lastSavedAt);
  const saveExpedition = useGameStore((s) => s.saveExpedition);
  const saveToSlot = useGameStore((s) => s.saveToSlot);
  const loadFromSlot = useGameStore((s) => s.loadFromSlot);
  const deleteSlot = useGameStore((s) => s.deleteSlot);
  const importSaveJson = useGameStore((s) => s.importSaveJson);
  const activeSaveSlot = useGameStore((s) => s.activeSaveSlot);
  const clearSaveAndReset = useGameStore((s) => s.clearSaveAndReset);

  const musicVolume = useGameStore((s) => s.musicVolume);
  const sfxVolume = useGameStore((s) => s.sfxVolume);
  const musicMuted = useGameStore((s) => s.musicMuted);
  const audioMuted = useGameStore((s) => s.audioMuted);
  const setMusicVolume = useGameStore((s) => s.setMusicVolume);
  const setSfxVolume = useGameStore((s) => s.setSfxVolume);
  const toggleMusicMuted = useGameStore((s) => s.toggleMusicMuted);
  const toggleAudioMuted = useGameStore((s) => s.toggleAudioMuted);

  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const setGraphicsQuality = useGameStore((s) => s.setGraphicsQuality);
  const worldTimeHours = useGameStore((s) => s.worldTimeHours);
  const weatherId = useGameStore((s) => s.weatherId);
  const targetWeatherId = useGameStore((s) => s.targetWeatherId);
  const weatherBlend = useGameStore((s) => s.weatherBlend);
  const weatherOverride = useGameStore((s) => s.weatherOverride);
  const timeScale = useGameStore((s) => s.timeScale);
  const setWorldTimeHours = useGameStore((s) => s.setWorldTimeHours);
  const setWeatherOverride = useGameStore((s) => s.setWeatherOverride);
  const setTimeScale = useGameStore((s) => s.setTimeScale);

  const { isGamepad, gamepadConnected, layout } = useInputPrompts();
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<SettingsTabId>('jeu');
  const [llmDraft, setLlmDraft] = useState<LlmConfig>(() => loadLlmConfig());
  const [testingLlm, setTestingLlm] = useState(false);
  const [llmTestNote, setLlmTestNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [saveSlots, setSaveSlots] = useState<SaveSlotEntry[]>(() => listSaveSlots());
  const [importTargetSlot, setImportTargetSlot] = useState<Exclude<SaveSlotId, 'auto'>>('slot-1');
  const [confirmDeleteSlot, setConfirmDeleteSlot] = useState<SaveSlotId | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (settingsOpen) {
      setLlmDraft(loadLlmConfig());
      setSaveSlots(listSaveSlots());
      setLlmTestNote(null);
    } else {
      setConfirmReset(false);
      setConfirmDeleteSlot(null);
    }
  }, [settingsOpen, lastSavedAt]);

  useEffect(() => {
    if (!confirmReset && !confirmDeleteSlot) return;
    const t = window.setTimeout(() => {
      setConfirmReset(false);
      setConfirmDeleteSlot(null);
    }, 5000);
    return () => window.clearTimeout(t);
  }, [confirmReset, confirmDeleteSlot]);

  if (!settingsOpen) return null;

  const isInExpedition = screenPhase === 'playing' || screenPhase === 'opening_pan';

  const handleExportJson = (slotId?: SaveSlotId) => {
    soundEngine.playUiClick();
    const json =
      slotId !== undefined
        ? exportSaveToJson(slotId)
        : screenPhase === 'playing'
          ? exportStoreToJson(useGameStore.getState(), runtimeState)
          : exportSaveToJson(activeSaveSlot);
    if (!json) {
      pushToast('Aucune sauvegarde à exporter.', 'amber');
      return;
    }
    try {
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `penn-ar-bed-${slotId ?? activeSaveSlot}-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      pushToast('Sauvegarde JSON exportée.', 'cyan');
    } catch {
      pushToast("Impossible d'exporter le fichier JSON.", 'danger');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = importSaveJson(text, importTargetSlot);
      if (res.ok) {
        setSaveSlots(listSaveSlots());
      }
    } catch {
      pushToast('Impossible de lire le fichier JSON.', 'danger');
    }
  };

  const handleSaveLlm = (e: React.FormEvent) => {
    e.preventDefault();
    soundEngine.playUiClick();
    saveLlmConfig(llmDraft);
    pushToast(
      llmDraft.provider === 'offline'
        ? 'Roast IA : mode Hors-ligne activé (0 requête réseau).'
        : `Roast IA configuré : ${PROVIDER_LABELS[llmDraft.provider]}.`,
      llmDraft.provider === 'offline' ? 'info' : 'cyan'
    );
  };

  const handleTestLlm = async () => {
    soundEngine.playUiClick();
    setTestingLlm(true);
    setLlmTestNote(null);
    try {
      const res = await testLlmConnection(llmDraft);
      setLlmTestNote({
        ok: res.ok,
        text: res.ok
          ? `${res.message} (${res.latencyMs} ms)${res.sampleTaunt ? ` — « ${res.sampleTaunt} »` : ''}`
          : res.error || res.message,
      });
    } finally {
      setTestingLlm(false);
    }
  };

  const handleClearLlm = () => {
    soundEngine.playUiClick();
    clearLlmConfig();
    setLlmDraft(loadLlmConfig());
    setLlmTestNote(null);
    pushToast('Configuration Roast IA réinitialisée (hors-ligne).', 'info');
  };

  const activeQualityMeta =
    QUALITY_OPTIONS.find((q) => q.id === graphicsQuality) ?? QUALITY_OPTIONS[2];
  const activeDiffMeta = getDifficultyConfig(difficulty);
  const moveKeysLabel = layout === 'qwerty' ? 'W / A / S / D' : 'Z / Q / S / D';

  const controlsLegend: Array<[string, string]> = isGamepad
    ? [
        ['Stick G', 'Marcher / Barrer'],
        ['A / B', 'Interagir / Retour'],
        ['LB / Y / X', 'Lanterne / Cidre / Sort'],
        ['RB / B (Combat)', 'Parer (Or) / Esquiver'],
        ['A / X / Y / RB', 'Attaque / Compétences 1–3'],
        ['View / Croix ↑ / Menu', 'Portulan / Carnet / Options'],
      ]
    : [
        [moveKeysLabel, 'Marcher / Barrer'],
        ['E / Clic', 'Interagir (PNJ, Taverne, Récolte)'],
        ['F / R / C', 'Lanterne / Sort / Cidre'],
        ['1 / 2–4 / G / L', 'Attaque / Compétences / Garde / Lanterne'],
        ['C / V / F (Combat)', 'Cidre / Provision / Retraite'],
        ['Espace / E (Défense)', 'Esquive / Parade Parfaite (Or)'],
        ['M / Tab / Échap', 'Portulan / Carnet / Fermer'],
      ];

  const activeWeather: WeatherId =
    weatherOverride !== 'auto'
      ? weatherOverride
      : weatherBlend >= 0.5
        ? targetWeatherId
        : weatherId;
  const currentPhase = getDayPhase(worldTimeHours);
  const speedOptions: Array<{ value: 0 | 1 | 4; label: string }> = [
    { value: 0, label: 'Pause' },
    { value: 1, label: '×1' },
    { value: 4, label: '×4' },
  ];
  const timePresets: Array<{ label: string; hours: number }> = [
    { label: 'Aube (06h30)', hours: 6.5 },
    { label: 'Jour (10h00)', hours: 10.0 },
    { label: 'Crépuscule (19h30)', hours: 19.5 },
    { label: 'Nuit (23h00)', hours: 23.0 },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06080a]/80 backdrop-blur-[2px] p-4 select-none">
      <div className="absolute inset-0" onClick={() => toggleSettings(false)} />

      <div className="relative z-10 bd-panel-parchment w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden border-[#c89b4b]/60">
        {/* Header */}
        <header className="px-5 py-3.5 border-b border-[#3f3425] bg-[#100d09] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 border border-[#c89b4b]/60 bg-[#0b0d0f] flex items-center justify-center shrink-0">
              <Cpu className="w-4 h-4 text-[#e6c47c]" />
            </div>
            <div>
              <h2 className="font-serif text-lg font-bold text-[#f2e8d2] leading-tight">
                Options &amp; Réglages
              </h2>
              <p className="text-[11px] font-body italic text-[#d5c5ab]/75">
                Carnet de bord du Veilleur · Préférences &amp; ambiance
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleSettings(false);
            }}
            className="bd-button p-1.5 bg-[#1a1510] hover:bg-[#261f17] text-[#f2e8d2]"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* 4 Clean Tabs */}
        <nav
          role="tablist"
          aria-label="Catégories des réglages"
          className="grid grid-cols-4 border-b border-[#3e3325] bg-[#0d0c0a] shrink-0"
        >
          {SETTINGS_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  soundEngine.playUiClick();
                  setActiveTab(tab.id);
                }}
                className={`py-2.5 px-2 text-xs font-serif font-bold uppercase tracking-wider border-b-2 transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#1f1810] border-[#c89b4b] text-[#f5dda1]'
                    : 'bg-transparent border-transparent text-[#cbbca3]/70 hover:text-[#f2e8d2] hover:bg-[#15120e]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Active Tab Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#0e1114]/95">
          {/* TAB 1: JEU */}
          {activeTab === 'jeu' && (
            <>
              {isInExpedition && (
                <section className="bg-[#13100b] border border-[#c89b4b]/40 p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-sans text-[#e6dcc8]">
                    <Compass className="w-4 h-4 text-[#c89b4b]" />
                    <span>Navigation de l&apos;expédition</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        saveExpedition(false);
                        toggleSettings(false);
                        goToClassSelect();
                      }}
                      className="bd-button px-3 py-1.5 bg-[#161b1f] hover:bg-[#20272c] !border-[#4c565c] text-[#ece3d0] text-[11px] font-sans font-semibold uppercase flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-[#c89b4b]" />
                      <span>Changer de classe</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        toggleSettings(false);
                        returnToTitle();
                      }}
                      className="bd-button px-3 py-1.5 bg-[#20180e] hover:bg-[#2d2214] !border-[#c89b4b]/75 text-[#f0d388] text-[11px] font-sans font-bold uppercase flex items-center gap-1.5"
                    >
                      <LogOut className="w-3.5 h-3.5 text-[#c89b4b]" />
                      <span>Titre</span>
                    </button>
                  </div>
                </section>
              )}

              {/* Difficulty */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs font-sans">
                  <span className="uppercase tracking-wider text-[#c89b4b] font-semibold flex items-center gap-1.5">
                    <Shield className="w-4 h-4" />
                    Difficulté
                  </span>
                  <span className="text-[#d6ccb8]/80">{activeDiffMeta.subtitle}</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {DIFFICULTY_LIST.map((opt) => {
                    const active = opt.id === difficulty;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          soundEngine.playUiClick();
                          setDifficulty(opt.id as DifficultyId);
                        }}
                        className={`bd-button py-2 px-2.5 text-center font-serif text-xs font-extrabold uppercase ${
                          active
                            ? 'bg-[#c89b4b] text-[#090c0e] !border-[#f0d388]'
                            : 'bg-[#0c1013] hover:bg-[#171e23] text-[#d6ccb8]/85 !border-[#353f44]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </section>

              <CombatAccessibilityControl />

              {/* Multi-Slot Save Management & Export / Import JSON */}
              <section className="pt-4 border-t border-parchment/15 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-sans">
                  <span className="uppercase tracking-wider text-[#c89b4b] font-semibold flex items-center gap-1.5">
                    <HardDrive className="w-4 h-4" />
                    Sauvegardes (3 Emplacements + Auto)
                  </span>
                  <span className="text-[11px] text-[#9ce3dc] tabular-nums">
                    Actif : {SAVE_SLOT_LABELS[activeSaveSlot]}
                  </span>
                </div>

                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />

                <div className="space-y-2">
                  {saveSlots.map((entry) => {
                    const s = entry.summary;
                    const isCurrent = entry.slotId === activeSaveSlot;
                    return (
                      <div
                        key={entry.slotId}
                        className={`bg-[#0a0d0f] border p-2.5 space-y-2 ${
                          isCurrent ? 'border-[#c89b4b]/65' : 'border-[#343c40]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs font-sans">
                              <span
                                className={`font-serif font-bold uppercase tracking-wide ${
                                  entry.isAuto ? 'text-[#5ccbc2]' : 'text-[#f2e8d2]'
                                }`}
                              >
                                {entry.label}
                              </span>
                              {s && (
                                <span className="text-[10.5px] text-[#e6c47c] tabular-nums">
                                  · {formatSaveTimestamp(s.savedAt)}
                                </span>
                              )}
                            </div>
                            {s ? (
                              <div className="text-[11px] font-sans text-parchment/80 tabular-nums">
                                Acte {s.act} · {s.zoneName} · {CHARACTER_CLASSES[s.classId].name} ·
                                Rang {s.rank} · {s.essenceYs} Ess.
                                {s.unbankedEssenceYs > 0 ? ` (+${s.unbankedEssenceYs} cale)` : ''} ·{' '}
                                {formatPlayTime(s.playTimeSec)}
                              </div>
                            ) : (
                              <div className="text-[11px] italic text-parchment/50">
                                Emplacement vide
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {!entry.isAuto && (
                              <button
                                type="button"
                                disabled={screenPhase !== 'playing'}
                                onClick={() => {
                                  soundEngine.playUiClick();
                                  saveToSlot(entry.slotId);
                                  setSaveSlots(listSaveSlots());
                                }}
                                className="bd-button px-2.5 py-1 bg-[#c89b4b] hover:bg-[#d8ac5e] !border-[#f0d388] text-[#090c0e] font-sans font-bold text-[10.5px] uppercase flex items-center gap-1 disabled:opacity-40"
                              >
                                <Save className="w-3 h-3" />
                                <span>Sauver</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={!s}
                              onClick={() => {
                                soundEngine.playUiClick();
                                loadFromSlot(entry.slotId);
                              }}
                              className="bd-button px-2.5 py-1 bg-[#14252a] hover:bg-[#1c343b] !border-[#5ccbc2]/65 text-[#baf2ec] font-sans font-bold text-[10.5px] uppercase flex items-center gap-1 disabled:opacity-35"
                            >
                              <FolderOpen className="w-3 h-3" />
                              <span>Charger</span>
                            </button>
                            {s &&
                              (confirmDeleteSlot === entry.slotId ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    soundEngine.playUiClick();
                                    deleteSlot(entry.slotId);
                                    setConfirmDeleteSlot(null);
                                    setSaveSlots(listSaveSlots());
                                  }}
                                  className="bd-button px-2 py-1 bg-[#7a1e1e] hover:bg-[#912424] !border-[#d95b5b] text-red-100 font-sans font-bold text-[10.5px] uppercase"
                                >
                                  Confirmer
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  title={`Effacer ${entry.label}`}
                                  onClick={() => {
                                    soundEngine.playUiClick();
                                    setConfirmDeleteSlot(entry.slotId);
                                  }}
                                  className="bd-button p-1 bg-[#171d20] hover:bg-[#231919] !border-[#5c3636] text-[#df7575]"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              ))}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Export / Import JSON + Quick Reset */}
                <div className="bg-[#0a0d0f] border border-[#343c40] p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleExportJson()}
                      className="bd-button px-3 py-1.5 bg-[#12262b] hover:bg-[#19343b] !border-[#5ccbc2]/70 text-[#baf2ec] font-sans font-bold text-[11px] uppercase flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Exporter JSON</span>
                    </button>

                    <div className="inline-flex items-center gap-1">
                      <select
                        aria-label="Emplacement cible pour l'import"
                        value={importTargetSlot}
                        onChange={(e) =>
                          setImportTargetSlot(e.target.value as Exclude<SaveSlotId, 'auto'>)
                        }
                        className="px-2 py-1.5 bg-[#07090b] border border-[#343c40] text-[11px] font-sans text-[#e6dcc8]"
                      >
                        {MANUAL_SAVE_SLOT_IDS.map((id) => (
                          <option key={id} value={id}>
                            {SAVE_SLOT_LABELS[id]}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.playUiClick();
                          importInputRef.current?.click();
                        }}
                        className="bd-button px-3 py-1.5 bg-[#1d180e] hover:bg-[#2a2214] !border-[#c89b4b]/70 text-[#f0d388] font-sans font-bold text-[11px] uppercase flex items-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Importer JSON</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {confirmReset ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.playUiClick();
                            clearSaveAndReset();
                            setConfirmReset(false);
                            setSaveSlots(listSaveSlots());
                            toggleSettings(false);
                          }}
                          className="bd-button px-2.5 py-1.5 bg-[#7a1e1e] hover:bg-[#912424] !border-[#d95b5b] text-red-100 font-sans font-bold text-[11px] uppercase"
                        >
                          Confirmer
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmReset(false)}
                          className="bd-button px-2.5 py-1.5 bg-[#14191d] !border-[#3c464c] text-parchment/85 font-sans text-[11px] uppercase"
                        >
                          Annuler
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmReset(true)}
                        className="bd-button px-2.5 py-1.5 bg-[#171d20] hover:bg-[#231919] !border-[#6e3a3a] text-parchment/90 font-sans text-[11px] uppercase flex items-center gap-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-[#df7575]" />
                        <span>Réinit. Auto</span>
                      </button>
                    )}
                  </div>
                </div>
              </section>
            </>
          )}

          {/* TAB 2: IMAGE & SON */}
          {activeTab === 'image_son' && (
            <>
              {/* Graphics */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-sans">
                  <span className="uppercase tracking-wider text-[#c89b4b] font-semibold flex items-center gap-1.5">
                    <Monitor className="w-4 h-4" />
                    Qualité visuelle
                  </span>
                  <span className="text-[11px] text-parchment/75">{activeQualityMeta.desc}</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {QUALITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        setGraphicsQuality(opt.id);
                      }}
                      className={`bd-button py-2 text-xs font-sans font-bold uppercase ${
                        opt.id === graphicsQuality
                          ? 'bg-[#c89b4b] text-[#090c0e] !border-[#f0d388]'
                          : 'bg-[#0c1013] hover:bg-[#171e23] text-[#d6ccb8]/85 !border-[#353f44]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </section>

              {/* Audio */}
              <section className="pt-4 border-t border-parchment/15 space-y-2.5">
                <div className="text-xs font-sans uppercase tracking-wider text-[#c89b4b] font-semibold flex items-center gap-1.5">
                  <Music className="w-4 h-4" />
                  Audio
                </div>
                <div className="bg-[#0a0d0f] border border-[#343c40] p-3.5 space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-sans">
                      <span className="text-[#ece3d0]">
                        Musique ({musicMuted ? 'Muet' : `${Math.round(musicVolume * 100)}%`})
                      </span>
                      <button
                        type="button"
                        onClick={toggleMusicMuted}
                        className="bd-button px-2.5 py-0.5 text-[10.5px] font-bold uppercase bg-[#171d20] hover:bg-[#232b30] !border-[#564830] text-[#e6c47c]"
                      >
                        {musicMuted ? 'Réactiver' : 'Couper'}
                      </button>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(musicVolume * 100)}
                      onChange={(e) => setMusicVolume(Number(e.target.value) / 100)}
                      className="w-full accent-[#c89b4b]"
                    />
                  </div>
                  <div className="space-y-1.5 pt-2 border-t border-parchment/10">
                    <div className="flex items-center justify-between text-xs font-sans">
                      <span className="flex items-center gap-1.5 text-[#ece3d0]">
                        {audioMuted ? (
                          <VolumeX className="w-3.5 h-3.5 text-red-400" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5 text-[#5ccbc2]" />
                        )}
                        Effets ({audioMuted ? 'Muet' : `${Math.round(sfxVolume * 100)}%`})
                      </span>
                      <button
                        type="button"
                        onClick={toggleAudioMuted}
                        className="bd-button px-2.5 py-0.5 text-[10.5px] font-bold uppercase bg-[#171d20] hover:bg-[#232b30] !border-[#35565a] text-[#9ce3dc]"
                      >
                        {audioMuted ? 'Réactiver' : 'Couper'}
                      </button>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(sfxVolume * 100)}
                      onChange={(e) => setSfxVolume(Number(e.target.value) / 100)}
                      className="w-full accent-[#5ccbc2]"
                    />
                  </div>
                </div>
              </section>
            </>
          )}

          {/* TAB 3: COMMANDES */}
          {activeTab === 'commandes' && (
            <>
              {/* Keyboard Layout */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-sans">
                  <span className="uppercase tracking-wider text-[#c89b4b] font-semibold flex items-center gap-1.5">
                    <Keyboard className="w-4 h-4" />
                    Disposition du clavier
                  </span>
                  <span className="text-[11px] text-parchment/75 flex items-center gap-1.5">
                    <Gamepad2
                      className={`w-3.5 h-3.5 ${
                        gamepadConnected ? 'text-[#5ccbc2]' : 'text-parchment/50'
                      }`}
                    />
                    {gamepadConnected ? (isGamepad ? 'Manette active' : 'Manette détectée') : 'Manette prête'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(['azerty', 'qwerty'] as KeyboardLayout[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        setKeyboardLayout(opt);
                      }}
                      className={`bd-button py-2 px-3 text-xs font-sans font-bold uppercase ${
                        opt === keyboardLayout
                          ? 'bg-[#122a2e] !border-[#5ccbc2] text-[#e6fcf9]'
                          : 'bg-[#0c1013] hover:bg-[#171e23] !border-[#353f44] text-[#d6ccb8]/85'
                      }`}
                    >
                      {opt === 'azerty' ? 'AZERTY (ZQSD)' : 'QWERTY (WASD)'}
                    </button>
                  ))}
                </div>
              </section>

              {/* Controls Legend */}
              <section className="pt-4 border-t border-parchment/15 space-y-2.5">
                <div className="text-xs font-sans uppercase tracking-wider text-[#c89b4b] font-semibold">
                  Commandes ({isGamepad ? 'Manette' : layout.toUpperCase()})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11.5px] font-sans">
                  {controlsLegend.map(([k, v]) => (
                    <div
                      key={k}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#090c0e] border border-[#2d3539]"
                    >
                      <kbd className="text-[#e6c47c] font-semibold shrink-0">{k}</kbd>
                      <span className="text-parchment/80 text-right">{v}</span>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}

          {/* TAB 4: AVANCÉ (Atmosphere Preview + Roast IA Proxy / BYOK) */}
          {activeTab === 'avance' && (
            <>
              {/* Atmosphere & Weather Preview */}
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-sans">
                  <span className="uppercase tracking-wider text-[#c89b4b] font-semibold flex items-center gap-1.5">
                    <CloudDrizzle className="w-4 h-4" />
                    Ambiance &amp; Météo (Aperçu)
                  </span>
                  <span className="text-[11px] text-[#9ce3dc] tabular-nums flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    {formatWorldClock(worldTimeHours)} · {PHASE_LABELS_FR[currentPhase]} · {WEATHER_LABELS_FR[activeWeather]}
                    {weatherOverride !== 'auto' ? ' (fixe)' : ''}
                  </span>
                </div>
                <div className="bg-[#0a0d0f] border border-[#343c40] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] uppercase text-parchment/75 font-sans">
                      Vitesse du cycle
                    </span>
                    <div className="flex items-center gap-1.5">
                      {speedOptions.map((opt) => {
                        const isActive = timeScale === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => {
                              soundEngine.playUiClick();
                              setTimeScale(opt.value);
                            }}
                            className={`bd-button px-2.5 py-1 text-[11px] font-sans font-bold uppercase ${
                              isActive
                                ? 'bg-[#c89b4b] text-[#090c0e] !border-[#f0d388]'
                                : 'bg-[#0c1013] hover:bg-[#171e23] text-[#d6ccb8]/85 !border-[#323a3e]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] uppercase text-parchment/75 font-sans">
                      Saut horaire
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {timePresets.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            soundEngine.playUiClick();
                            setWorldTimeHours(preset.hours);
                          }}
                          className="bd-button py-1.5 px-2 text-[10.5px] font-sans font-semibold bg-[#10161b] hover:bg-[#19232b] !border-[#39454c] text-[#ece3d0]"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] uppercase text-parchment/75 font-sans">
                      Météo
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                      <button
                        type="button"
                        aria-pressed={weatherOverride === 'auto'}
                        onClick={() => {
                          soundEngine.playUiClick();
                          setWeatherOverride('auto');
                        }}
                        className={`bd-button py-1.5 px-2 text-[10.5px] font-sans font-bold uppercase ${
                          weatherOverride === 'auto'
                            ? 'bg-[#5ccbc2] text-[#090c0e] !border-[#9ce3dc]'
                            : 'bg-[#0c1013] hover:bg-[#171e23] text-[#d6ccb8]/85 !border-[#323a3e]'
                        }`}
                      >
                        Auto
                      </button>
                      {WEATHER_IDS.map((wId) => {
                        const isActive = weatherOverride === wId;
                        return (
                          <button
                            key={wId}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => {
                              soundEngine.playUiClick();
                              setWeatherOverride(wId);
                            }}
                            className={`bd-button py-1.5 px-2 text-[10.5px] font-sans font-bold uppercase ${
                              isActive
                                ? 'bg-[#c89b4b] text-[#090c0e] !border-[#f0d388]'
                                : 'bg-[#0c1013] hover:bg-[#171e23] text-[#d6ccb8]/85 !border-[#323a3e]'
                            }`}
                          >
                            {WEATHER_LABELS_FR[wId]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>

              {/* Roast IA (Proxy / BYOK) */}
              <form onSubmit={handleSaveLlm} className="pt-4 border-t border-parchment/15 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-sans uppercase tracking-wider text-[#c89b4b] font-semibold">
                    <KeyRound className="w-4 h-4" />
                    <span>Roast IA (Joutes)</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[10.5px] font-sans font-bold uppercase border ${
                      llmDraft.provider === 'offline'
                        ? 'bg-[#1b1710] border-[#c89b4b]/55 text-[#e6c47c]'
                        : 'bg-[#0e2326] border-[#5ccbc2]/60 text-[#9ce3dc]'
                    }`}
                  >
                    {PROVIDER_LABELS[llmDraft.provider]}
                  </span>
                </div>

                <div className="bg-[#0a0d0f] border border-[#343c40] p-3.5 space-y-2.5 text-xs font-sans">
                  {DEFAULT_ROAST_PROXY_URL && (
                    <div className="p-2.5 bg-[#0d1f23] border border-[#5ccbc2]/50 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 text-[11px] leading-snug text-[#bceee9]">
                        <div className="font-bold uppercase tracking-wide text-[#7de0d8]">
                          Proxy Cloudflare hébergé disponible
                        </div>
                        <div className="truncate text-parchment/75">{DEFAULT_ROAST_PROXY_URL}</div>
                      </div>
                      {llmDraft.provider !== 'proxy' ? (
                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.playUiClick();
                            const next: LlmConfig = {
                              ...llmDraft,
                              provider: 'proxy',
                              proxyUrl: llmDraft.proxyUrl || DEFAULT_ROAST_PROXY_URL,
                              model: DEFAULT_PROVIDER_MODELS.proxy,
                            };
                            setLlmDraft(next);
                            saveLlmConfig(next);
                            setLlmTestNote(null);
                            pushToast('Roast IA : Proxy (Cloudflare Worker) activé.', 'cyan');
                          }}
                          className="bd-button px-2.5 py-1 bg-[#5ccbc2] hover:bg-[#77dcd4] !border-[#9ce3dc] text-[#090c0e] font-bold text-[10.5px] uppercase shrink-0"
                        >
                          Utiliser Proxy (Cloudflare Worker)
                        </button>
                      ) : (
                        <span className="px-2 py-0.5 bg-[#0a2b2e] border border-[#5ccbc2]/70 text-[#9ce3dc] text-[10.5px] font-bold uppercase shrink-0">
                          Actif
                        </span>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[10.5px] uppercase text-parchment/75">Fournisseur</span>
                      <select
                        value={llmDraft.provider}
                        onChange={(e) => {
                          const nextProvider = e.target.value as LlmProvider;
                          setLlmDraft((prev) => ({
                            ...prev,
                            provider: nextProvider,
                            proxyUrl:
                              nextProvider === 'proxy'
                                ? prev.proxyUrl || DEFAULT_ROAST_PROXY_URL
                                : prev.proxyUrl,
                            model: DEFAULT_PROVIDER_MODELS[nextProvider] || prev.model,
                          }));
                          setLlmTestNote(null);
                        }}
                        className="w-full px-2 py-1.5 bg-[#07090b] border border-[#343c40] text-[#e6dcc8]"
                      >
                        {ALLOWED_LLM_PROVIDERS.map((p) => (
                          <option key={p} value={p}>
                            {PROVIDER_LABELS[p]}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[10.5px] uppercase text-parchment/75">Modèle</span>
                      <input
                        type="text"
                        disabled={llmDraft.provider === 'offline'}
                        value={llmDraft.model}
                        onChange={(e) =>
                          setLlmDraft((prev) => ({ ...prev, model: e.target.value }))
                        }
                        placeholder="gemini-3.5-flash-lite"
                        className="w-full px-2 py-1.5 bg-[#07090b] border border-[#343c40] text-[#e6dcc8] disabled:opacity-45"
                      />
                    </label>
                  </div>

                  {(llmDraft.provider === 'proxy' ||
                    llmDraft.provider === 'openai_compatible' ||
                    llmDraft.provider === 'ollama') && (
                    <label className="block space-y-1">
                      <span className="text-[10.5px] uppercase text-parchment/75">
                        {llmDraft.provider === 'proxy' ? 'URL du Proxy (Cloudflare Worker)' : 'URL de base (Optionnelle)'}
                      </span>
                      <input
                        type="url"
                        value={llmDraft.proxyUrl}
                        onChange={(e) =>
                          setLlmDraft((prev) => ({ ...prev, proxyUrl: e.target.value }))
                        }
                        placeholder={
                          llmDraft.provider === 'proxy'
                            ? DEFAULT_ROAST_PROXY_URL || 'https://penn-ar-bed-roast-proxy.workers.dev'
                            : llmDraft.provider === 'ollama'
                              ? 'http://localhost:11434'
                              : 'https://api.openai.com/v1'
                        }
                        className="w-full px-2 py-1.5 bg-[#07090b] border border-[#343c40] text-[#e6dcc8]"
                      />
                    </label>
                  )}

                  {(llmDraft.provider === 'gemini' ||
                    llmDraft.provider === 'openai_compatible' ||
                    llmDraft.provider === 'anthropic') && (
                    <label className="block space-y-1">
                      <span className="text-[10.5px] uppercase text-parchment/75">Clé API (stockée localement)</span>
                      <input
                        type="password"
                        value={llmDraft.apiKey}
                        onChange={(e) =>
                          setLlmDraft((prev) => ({ ...prev, apiKey: e.target.value }))
                        }
                        placeholder="Clé secrète…"
                        autoComplete="off"
                        className="w-full px-2 py-1.5 bg-[#07090b] border border-[#343c40] text-[#e6dcc8]"
                      />
                    </label>
                  )}

                  <p className="text-[11px] font-body text-parchment/70">
                    {llmDraft.provider === 'offline'
                      ? 'Mode hors-ligne : aucune requête réseau n\u2019est envoyée, toutes les joutes utilisent les répliques bretonnes intégrées.'
                      : 'Mode connecté actif : les répliques sont filtrées avant affichage et retombent automatiquement sur le paquet intégré en cas d\u2019erreur.'}
                  </p>

                  {llmTestNote && (
                    <div
                      className={`p-2 border text-[11px] flex items-start gap-1.5 ${
                        llmTestNote.ok
                          ? 'bg-[#0c241d] border-[#4ec9a0]/70 text-[#8cf2c8]'
                          : 'bg-[#2c1215] border-[#e05252]/70 text-[#fca5a5]'
                      }`}
                    >
                      {llmTestNote.ok && <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
                      <span>{llmTestNote.text}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="submit"
                      className="bd-button px-3 py-1.5 bg-[#5ccbc2] hover:bg-[#77dcd4] !border-[#9ce3dc] text-[#090c0e] font-bold text-[11px] uppercase flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Enregistrer</span>
                    </button>
                    <button
                      type="button"
                      disabled={testingLlm || llmDraft.provider === 'offline'}
                      onClick={() => void handleTestLlm()}
                      className="bd-button px-3 py-1.5 bg-[#1b160c] hover:bg-[#2a2212] !border-[#c89b4b]/65 text-[#f2d68d] font-bold text-[11px] uppercase flex items-center gap-1.5 disabled:opacity-45"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{testingLlm ? 'Test…' : 'Tester la connexion'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleClearLlm}
                      className="bd-button px-2.5 py-1.5 bg-[#171d20] !border-[#3e484e] text-parchment/80 text-[11px] uppercase"
                    >
                      Effacer
                    </button>
                  </div>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
