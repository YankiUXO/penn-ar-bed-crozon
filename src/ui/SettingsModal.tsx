import React, { useEffect, useState } from 'react';
import {
  Cpu,
  HardDrive,
  Keyboard,
  KeyRound,
  Monitor,
  Music,
  RotateCcw,
  Save,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CHARACTER_CLASSES } from '../config/classes';
import { WAYSIDE_SITES, WORLD_REGIONS } from '../config/crozonWorld';
import { RELIC_LIST } from '../config/relics';
import { soundEngine } from '../engine/audio/soundEngine';
import { GraphicsQuality, useGameStore } from '../state/gameStore';
import {
  formatSaveTimestamp,
  getSaveSummary,
  SaveSummary,
} from '../state/saveSystem';

const QUALITY_OPTIONS: Array<{
  id: GraphicsQuality;
  label: string;
  desc: string;
}> = [
  { id: 'low', label: 'Basse', desc: 'Pluie légère · Flore 35% · Sans bloom' },
  { id: 'medium', label: 'Moyenne', desc: 'Pluie modérée · Flore 68% · Bloom doux' },
  { id: 'high', label: 'Haute', desc: 'Tempête complète · Flore 100% · Bloom & braises' },
];

export const SettingsModal: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const toggleSettings = useGameStore((s) => s.toggleSettings);
  const geminiApiKey = useGameStore((s) => s.geminiApiKey);
  const llmMode = useGameStore((s) => s.llmMode);
  const setGeminiApiKey = useGameStore((s) => s.setGeminiApiKey);
  const pushToast = useGameStore((s) => s.pushToast);
  const lastSavedAt = useGameStore((s) => s.lastSavedAt);
  const saveExpedition = useGameStore((s) => s.saveExpedition);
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

  const [draftKey, setDraftKey] = useState(geminiApiKey);
  const [saveSummary, setSaveSummary] = useState<SaveSummary | null>(() => getSaveSummary());
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    setDraftKey(geminiApiKey);
  }, [geminiApiKey, settingsOpen]);

  useEffect(() => {
    setSaveSummary(getSaveSummary());
    if (!settingsOpen) {
      setConfirmReset(false);
    }
  }, [settingsOpen, lastSavedAt]);

  useEffect(() => {
    if (!confirmReset) return;
    const t = window.setTimeout(() => setConfirmReset(false), 5000);
    return () => window.clearTimeout(t);
  }, [confirmReset]);

  if (!settingsOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    soundEngine.playUiClick();
    setGeminiApiKey(draftKey);
    pushToast(
      draftKey.trim()
        ? 'Clé Gemini enregistrée — Yann utilise désormais Gemini Live Function Calling.'
        : 'Mode Cerveau Local activé pour Yann le Veilleur.',
      draftKey.trim() ? 'cyan' : 'amber'
    );
    toggleSettings(false);
  };

  const handleClear = () => {
    soundEngine.playUiClick();
    setDraftKey('');
    setGeminiApiKey('');
    pushToast('Clé Gemini effacée — retour au Cerveau Local hors-ligne.', 'info');
  };

  const activeQualityMeta =
    QUALITY_OPTIONS.find((q) => q.id === graphicsQuality) ?? QUALITY_OPTIONS[2];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06080a]/80 backdrop-blur-sm p-4">
      <div className="bd-panel w-full max-w-xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#343c40] bg-[#090c0e]/85 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Cpu className="w-5 h-5 text-[#5ccbc2]" />
            <div>
              <h2 className="font-serif text-lg font-bold text-[#e6dcc8]">
                Audio, Graphismes, IA &amp; Réglages
              </h2>
              <p className="text-xs text-parchment/60">
                Bande-Son Orchestrale · Qualité 3D · Pont Gemini / Cerveau Local
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleSettings(false);
            }}
            className="bd-button p-1.5 bg-[#12171a] hover:bg-[#1e262b] text-parchment"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Graphics Quality Preset */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-sans uppercase tracking-wider text-[#c89b4b] font-semibold">
                <Monitor className="w-4 h-4" />
                <span>Qualité Graphique 3D</span>
              </div>
              <span className="text-[11px] font-sans text-parchment/65">
                {activeQualityMeta.desc}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {QUALITY_OPTIONS.map((opt) => {
                const active = opt.id === graphicsQuality;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      setGraphicsQuality(opt.id);
                    }}
                    className={`bd-button py-2 px-3 font-sans text-xs font-bold uppercase tracking-wider transition-all ${
                      active
                        ? 'bg-[#c89b4b] text-[#090c0e] border-[#e6c37a]'
                        : 'bg-[#0c1013] hover:bg-[#171e22] text-[#d6ccb8]/85 border-[#323a3e]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Gothic Orchestral Soundtrack & Storm Audio Mix */}
          <section className="pt-4 border-t border-parchment/15 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-sans uppercase tracking-wider text-[#c89b4b] font-semibold">
              <Music className="w-4 h-4" />
              <span>Bande-Son Orchestrale — Orgue, Violoncelle, Chœur &amp; Clavecin</span>
            </div>

            <div className="space-y-2.5 bg-[#0a0d0f]/80 border border-parchment/15 p-3.5">
              {/* Music Volume */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-sans">
                  <label
                    htmlFor="music-volume-slider"
                    className="text-parchment/90 font-medium flex items-center gap-1.5"
                  >
                    <Music className="w-3.5 h-3.5 text-[#c89b4b]" />
                    <span>Volume Musique</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-parchment/70 tabular-nums w-9 text-right">
                      {musicMuted ? 'Muet' : `${Math.round(musicVolume * 100)}%`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        toggleMusicMuted();
                      }}
                      className={`bd-button px-2 py-0.5 text-[10px] font-sans uppercase font-bold ${
                        musicMuted
                          ? 'bg-[#4f1414]/80 text-red-200'
                          : 'bg-[#171d20] hover:bg-[#232c30] text-[#c89b4b]'
                      }`}
                    >
                      {musicMuted ? 'Réactiver' : 'Couper'}
                    </button>
                  </div>
                </div>
                <input
                  id="music-volume-slider"
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(musicVolume * 100)}
                  onChange={(e) => setMusicVolume(Number(e.target.value) / 100)}
                  className="w-full accent-[#c89b4b] cursor-pointer"
                />
              </div>

              {/* SFX & Storm Volume */}
              <div className="space-y-1 pt-2 border-t border-parchment/10">
                <div className="flex items-center justify-between text-xs font-sans">
                  <label
                    htmlFor="sfx-volume-slider"
                    className="text-parchment/90 font-medium flex items-center gap-1.5"
                  >
                    {audioMuted ? (
                      <VolumeX className="w-3.5 h-3.5 text-red-400" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-[#5ccbc2]" />
                    )}
                    <span>Volume Effets &amp; Tempête</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-parchment/70 tabular-nums w-9 text-right">
                      {audioMuted ? 'Muet' : `${Math.round(sfxVolume * 100)}%`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        toggleAudioMuted();
                      }}
                      className={`bd-button px-2 py-0.5 text-[10px] font-sans uppercase font-bold ${
                        audioMuted
                          ? 'bg-[#4f1414]/80 text-red-200'
                          : 'bg-[#171d20] hover:bg-[#232c30] text-[#5ccbc2]'
                      }`}
                    >
                      {audioMuted ? 'Réactiver' : 'Couper'}
                    </button>
                  </div>
                </div>
                <input
                  id="sfx-volume-slider"
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(sfxVolume * 100)}
                  onChange={(e) => setSfxVolume(Number(e.target.value) / 100)}
                  className="w-full accent-[#5ccbc2] cursor-pointer"
                />
              </div>
            </div>
          </section>

          {/* Expedition Save (localStorage) */}
          <section className="pt-4 border-t border-parchment/15 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-sans uppercase tracking-wider text-[#c89b4b] font-semibold">
                <HardDrive className="w-4 h-4" />
                <span>Sauvegarde de l&apos;Expédition (localStorage)</span>
              </div>
              {saveSummary && (
                <span className="text-[10.5px] font-sans text-[#5ccbc2] tabular-nums">
                  {formatSaveTimestamp(saveSummary.savedAt)}
                </span>
              )}
            </div>

            <div className="bg-[#0a0d0f]/80 border border-parchment/15 p-3.5 space-y-3">
              {saveSummary ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-sans">
                  <div>
                    <div className="font-serif font-bold text-[#e6dcc8]">
                      {CHARACTER_CLASSES[saveSummary.classId].name}
                    </div>
                    <div className="text-[11px] text-parchment/65 tabular-nums">
                      Rang {saveSummary.rank} · Pierres {saveSummary.purifiedWaysidesCount}/
                      {WAYSIDE_SITES.length} · Reliques {saveSummary.relicsCount}/
                      {RELIC_LIST.length} · Sceaux {saveSummary.sealsCount}/3 · Régions{' '}
                      {saveSummary.regionsCount}/{Object.keys(WORLD_REGIONS).length}
                      {saveSummary.braspartsBellRung ? ' · Cloche sonnée' : ''}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs italic text-parchment/60">Aucune sauvegarde</p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={mode === 'CLASS_SELECT'}
                  onClick={() => {
                    soundEngine.playUiClick();
                    saveExpedition(true);
                  }}
                  title={
                    mode === 'CLASS_SELECT'
                      ? 'Démarrez une expédition avant de sauvegarder'
                      : "Enregistrer l'avancée actuelle"
                  }
                  className="bd-button px-4 py-2 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-sans font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-45"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Sauvegarder</span>
                </button>

                {confirmReset ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        clearSaveAndReset();
                        setConfirmReset(false);
                        toggleSettings(false);
                      }}
                      className="bd-button px-3.5 py-2 bg-[#7a1e1e] hover:bg-[#992626] border-[#d95b5b] text-red-100 font-sans font-bold text-xs uppercase tracking-wider flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Confirmer la suppression</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        setConfirmReset(false);
                      }}
                      className="bd-button px-3 py-2 bg-[#14191d] hover:bg-[#1f262c] text-parchment/80 font-sans text-xs uppercase tracking-wider"
                    >
                      Annuler
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={!saveSummary && mode === 'CLASS_SELECT'}
                    onClick={() => {
                      soundEngine.playUiClick();
                      setConfirmReset(true);
                    }}
                    className="bd-button px-3.5 py-2 bg-[#171d20] hover:bg-[#4f1414]/80 border-[#5b3030] text-parchment/85 font-sans text-xs uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#cf6969]" />
                    <span>Réinitialiser</span>
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Gemini API Key Config */}
          <form onSubmit={handleSave} className="pt-4 border-t border-parchment/15 space-y-3">
            <div className="flex items-center justify-between">
              <label
                htmlFor="gemini-api-key"
                className="flex items-center gap-1.5 text-xs font-sans uppercase tracking-wider text-[#c89b4b] font-semibold"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Clé API Google Gemini (Optionnelle)</span>
              </label>
              <span
                className={`px-2 py-0.5 text-[10px] font-sans font-bold uppercase border ${
                  llmMode === 'hybrid'
                    ? 'bg-[#5ccbc2]/15 text-[#5ccbc2] border-[#5ccbc2]/50'
                    : 'bg-[#c89b4b]/15 text-[#c89b4b] border-[#c89b4b]/40'
                }`}
              >
                Actif : {llmMode === 'hybrid' ? 'Gemini 2.0 Flash Live' : 'Cerveau Local'}
              </span>
            </div>

            <p className="text-xs leading-relaxed text-parchment/75">
              Sans clé API, Yann le Veilleur fonctionne 100% hors-ligne avec son moteur narratif
              local réactif aux mots-clés, à votre classe et aux tests de Sang-Froid. Renseignez une
              clé Gemini (stockée uniquement dans votre <code>localStorage</code>) pour activer
              l&apos;improvisation temps réel avec Function Calling.
            </p>

            <input
              id="gemini-api-key"
              type="password"
              value={draftKey}
              onChange={(e) => setDraftKey(e.target.value)}
              placeholder="AIzaSy…"
              autoComplete="off"
              className="w-full px-3 py-2 bg-[#07090b] border border-[#343c40] text-sm font-sans text-parchment placeholder:text-parchment/35 focus:outline-none focus:border-[#5ccbc2]"
            />

            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="bd-button px-4 py-2 bg-[#5ccbc2] hover:bg-[#77dcd4] text-[#090c0e] font-sans font-bold text-xs uppercase tracking-wider flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Enregistrer</span>
              </button>
              {geminiApiKey && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="bd-button px-3 py-2 bg-[#171d20] hover:bg-[#4f1414]/80 text-parchment/85 font-sans text-xs uppercase tracking-wider flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Effacer</span>
                </button>
              )}
            </div>
          </form>

          {/* Controls Reference */}
          <section className="pt-4 border-t border-parchment/15 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-sans uppercase tracking-wider text-[#c89b4b] font-semibold">
              <Keyboard className="w-4 h-4" />
              <span>Référence complète des commandes (AZERTY)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-sans">
              {[
                ['Z / Q / S / D', 'Marcher / Barrer la barque'],
                ['Shift gauche', 'Sprint sur la lande'],
                ['Flèches / Souris', 'Caméra libre (clic) ou orbite douce (Clic D)'],
                ['Espace (Explo)', 'Esquive / Ramer en rythme / QTE'],
                ['E (Explo)', 'Interagir (Menhir, Autel, Stèles, Faille, Yann)'],
                ['F / R / C', 'Lanterne / Sort runique / Cidre de Ker-Ys'],
                ['1–5 (Combat)', 'Attaque, Compétences, Garde, Lanterne, Provisions'],
                ['Espace (Combat)', 'QTE Critique · Esquive (Or & Écarlate)'],
                ['E / Clic D (Combat)', 'Parade Parfaite (Attaques Or uniquement)'],
                ['Tab / Q · D (Combat)', 'Changer de cible spectrale'],
                ['B (En mer)', 'Écoper la barque'],
                ['Tab / Échap', 'Carnet & Reliques / Fermer les panneaux'],
              ].map(([key, desc]) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#090c0e]/80 border border-parchment/10"
                >
                  <kbd className="text-[#c89b4b] font-semibold shrink-0">{key}</kbd>
                  <span className="text-parchment/75 text-right">{desc}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
