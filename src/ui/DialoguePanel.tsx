import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Flame,
  Lock,
  LogOut,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { sendToYann, TensionIntent, TensionResult } from '../ai/llmBridge';
import { soundEngine } from '../engine/audio/soundEngine';
import { useGameStore, YannMood } from '../state/gameStore';
import { SangFroidQte } from './SangFroidQte';

const MOOD_META: Record<YannMood, { label: string; colorClass: string }> = {
  wary: { label: 'Soupçonneux', colorClass: 'bg-amber-900/80 text-amber-200 border-amber-500/40' },
  guarded: {
    label: 'Sur ses gardes',
    colorClass: 'bg-granite-800 text-parchment/90 border-parchment/30',
  },
  intrigued: {
    label: 'Intrigué',
    colorClass: 'bg-teal-900/80 text-annwnCyan border-annwnCyan/40',
  },
  trusting: {
    label: 'Confiant',
    colorClass: 'bg-emerald-900/80 text-emerald-200 border-emerald-400/50',
  },
  hostile: { label: 'Hostile', colorClass: 'bg-red-950 text-red-200 border-red-500/60' },
};

interface QuickChoice {
  id: string;
  label: string;
  playerText: string;
  tension?: {
    intent: TensionIntent;
    difficulty: number;
    badge: string;
  };
}

export const DialoguePanel: React.FC = () => {
  const yann = useGameStore((s) => s.yann);
  const dialogueHistory = useGameStore((s) => s.dialogueHistory);
  const dialogueBusy = useGameStore((s) => s.dialogueBusy);
  const pendingTensionChoice = useGameStore((s) => s.pendingTensionChoice);
  const setPendingTensionChoice = useGameStore((s) => s.setPendingTensionChoice);
  const closeDialogue = useGameStore((s) => s.closeDialogue);
  const llmMode = useGameStore((s) => s.llmMode);
  const menhirActivated = useGameStore((s) => s.menhirActivated);
  const banishedWraiths = useGameStore((s) => s.banishedWraiths);
  const openSeaUnlocked = useGameStore((s) => s.openSeaUnlocked);
  const classId = useGameStore((s) => s.classId);

  const [customText, setCustomText] = useState('');
  const [attachSangFroid, setAttachSangFroid] = useState(false);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [dialogueHistory, dialogueBusy, pendingTensionChoice]);

  const quickChoices = useMemo<QuickChoice[]>(() => {
    const choices: QuickChoice[] = [];

    if (banishedWraiths && !openSeaUnlocked) {
      choices.push({
        id: 'report_wraiths',
        label: 'Annoncer que les Spectres du menhir sont bannis',
        playerText:
          "J'ai réveillé le menhir du promontoire et renvoyé les Spectres de l'Annwn dans la brume. Maintenant, donne-moi les amers de la Passe du Large.",
      });
    } else if (menhirActivated) {
      choices.push({
        id: 'ask_menhir_awake',
        label: 'Interroger Yann sur le lien entre le menhir et Ys',
        playerText:
          "Le menhir a répondu à mon appel sur la falaise. Quel est son lien avec la cité engloutie d'Ys ?",
      });
    } else {
      choices.push({
        id: 'ask_ys_bell',
        label: "Demander ce qui hante la baie d'Ys",
        playerText:
          "On raconte que le glas d'Ys tinte encore sous cette crique. Qu'est-ce que tu guettes depuis cette chapelle ?",
      });
    }

    const chapelRevealed = yann.secrets.some(
      (s) => s.id === 'chapel_relic' && s.status === 'revealed'
    );
    if (!chapelRevealed) {
      choices.push({
        id: 'ask_chapel',
        label: 'Honorer la chapelle en ruine et son histoire',
        playerText:
          'Cette chapelle tient encore face aux grains. Qui veilles-tu ici depuis tant d’hivers, Yann ?',
      });
    }

    if (!openSeaUnlocked) {
      choices.push({
        id: 'negotiate_passage',
        label: 'Négocier calmement les amers de la Passe du Large',
        playerText:
          "Je ne suis pas un pillard d'épaves. Partage les amers de la Passe du Large, et je veillerai à ce que le Voile ne déborde pas sur la côte.",
        tension: {
          intent: 'negotiate',
          difficulty: classId === 'passeur-ecume' ? 1.0 : 1.25,
          badge: 'Sang-Froid · Négociation',
        },
      });

      choices.push({
        id: 'bluff_passage',
        label: 'Bluffer sur un mandat des pilotes de Douarnenez',
        playerText:
          "Les anciens pilotes de Douarnenez m'ont envoyé relever tes feux d'amers avant la grande marée. Ouvre la Passe du Large sans tarder.",
        tension: {
          intent: 'bluff',
          difficulty: 1.4,
          badge: 'Sang-Froid · Bluff',
        },
      });
    } else {
      choices.push({
        id: 'ask_route_confirm',
        label: 'Vérifier le cap entre les deux aiguilles du Nord',
        playerText:
          'Les balises sont allumées. Un dernier conseil avant que je ne reprenne les avirons vers le large ?',
      });
    }

    return choices.slice(0, 4);
  }, [banishedWraiths, classId, menhirActivated, openSeaUnlocked, yann.secrets]);

  const handleSelectChoice = (choice: QuickChoice) => {
    if (dialogueBusy) return;
    soundEngine.playUiClick();
    if (choice.tension) {
      setPendingTensionChoice({
        label: choice.playerText,
        playerText: choice.playerText,
        intent: choice.tension.intent,
        difficulty: choice.tension.difficulty,
      });
    } else {
      void sendToYann({ playerText: choice.playerText });
    }
  };

  const handleSubmitCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const text = customText.trim();
    if (!text || dialogueBusy) return;
    soundEngine.playUiClick();
    setCustomText('');

    if (attachSangFroid) {
      setAttachSangFroid(false);
      setPendingTensionChoice({
        label: text,
        playerText: text,
        intent: 'negotiate',
        difficulty: 1.25,
      });
    } else {
      void sendToYann({ playerText: text });
    }
  };

  const handleResolveTension = (result: TensionResult) => {
    const pending = useGameStore.getState().pendingTensionChoice;
    setPendingTensionChoice(null);
    if (pending) {
      void sendToYann({ playerText: pending.playerText, tensionResult: result });
    }
  };

  const moodMeta = MOOD_META[yann.mood];
  const trustPct = Math.round(((yann.trust + 100) / 200) * 100);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-granite-950/75 backdrop-blur-sm p-3 md:p-6">
      <div className="bd-panel w-full max-w-5xl h-[86vh] max-h-[720px] grid grid-cols-1 md:grid-cols-[290px_1fr] overflow-hidden">
        {/* LEFT COLUMN: Yann Portrait, Live Attitude Meters, Secrets & AI Mode */}
        <aside className="bg-granite-950/90 border-b-2 md:border-b-0 md:border-r-2 border-black p-4 flex flex-col justify-between gap-3 overflow-y-auto">
          <div className="space-y-3">
            {/* Portrait Card */}
            <div className="relative h-44 w-full border-2 border-black overflow-hidden shadow-[3px_3px_0_rgba(0,0,0,0.85)]">
              <img
                src={`${import.meta.env.BASE_URL}art/yann-tavern.jpeg`}
                alt="Yann le Veilleur"
                className="w-full h-full object-cover object-[50%_22%]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-granite-950 via-transparent to-transparent" />
              <div className="absolute top-2 right-2">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-sans font-semibold uppercase tracking-wider border ${
                    llmMode === 'hybrid'
                      ? 'bg-annwnCyan/20 text-annwnCyan border-annwnCyan/50'
                      : 'bg-granite-900/90 text-amberLantern border-amberLantern/40'
                  }`}
                >
                  <Cpu className="w-3 h-3" />
                  {llmMode === 'hybrid' ? 'Gemini Live' : 'Cerveau Local'}
                </span>
              </div>
              <div className="absolute bottom-2 left-2.5 right-2.5">
                <h2 className="font-serif text-lg font-bold text-parchment leading-tight">
                  Yann le Veilleur
                </h2>
                <p className="text-xs italic text-parchment/75">Gardien de la Chapelle de Crozon</p>
              </div>
            </div>

            {/* Live Mood + Trust / Suspicion Bars */}
            <div className="space-y-2.5 p-2.5 bg-granite-900/70 border border-parchment/15">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-sans uppercase tracking-wider text-parchment/65">
                  Humeur
                </span>
                <span
                  className={`px-2 py-0.5 text-[11px] font-sans font-semibold border ${moodMeta.colorClass}`}
                >
                  {moodMeta.label}
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs font-sans">
                  <span className="text-emerald-300">Confiance</span>
                  <span className="font-semibold text-parchment">{yann.trust}</span>
                </div>
                <div className="h-2 w-full bg-granite-950 border border-black overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-300"
                    style={{ width: `${trustPct}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs font-sans">
                  <span className="text-amberLantern">Méfiance</span>
                  <span className="font-semibold text-parchment">{yann.suspicion}%</span>
                </div>
                <div className="h-2 w-full bg-granite-950 border border-black overflow-hidden">
                  <div
                    className="h-full bg-red-500/90 transition-all duration-300"
                    style={{ width: `${yann.suspicion}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Secrets Registry */}
            <div className="space-y-1.5">
              <h3 className="text-[11px] font-sans uppercase tracking-[0.16em] text-parchment/60">
                Secrets de Yann
              </h3>
              <ul className="space-y-1.5">
                {yann.secrets.map((sec) => {
                  const revealed = sec.status === 'revealed';
                  return (
                    <li
                      key={sec.id}
                      className={`flex items-center gap-2 px-2.5 py-1.5 text-xs border ${
                        revealed
                          ? 'bg-annwnCyan/10 border-annwnCyan/40 text-annwnCyan'
                          : 'bg-granite-900/50 border-parchment/10 text-parchment/55'
                      }`}
                    >
                      {revealed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate">{revealed ? sec.title : 'Secret enfoui…'}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              closeDialogue();
            }}
            className="bd-button w-full py-2 bg-granite-800 hover:bg-granite-700 text-parchment text-xs font-sans uppercase tracking-wider flex items-center justify-center gap-2"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Prendre congé</span>
          </button>
        </aside>

        {/* RIGHT COLUMN: Conversation Log + Choices / Sang-Froid QTE + Free Text */}
        <section className="flex flex-col h-full min-h-0 bg-granite-950/60">
          {/* Header strip */}
          <div className="px-5 py-3 border-b border-parchment/15 flex items-center justify-between bg-granite-900/60">
            <div className="flex items-center gap-2 text-xs font-sans uppercase tracking-widest text-amberLantern">
              <Volume2 className="w-4 h-4" />
              <span>Entretien sous le porche de la chapelle</span>
            </div>
            {openSeaUnlocked && (
              <span className="px-2.5 py-0.5 text-[11px] font-sans font-semibold bg-annwnCyan/20 border border-annwnCyan/50 text-annwnCyan">
                Passe du Large ouverte
              </span>
            )}
          </div>

          {/* Scrollable Dialogue Transcript */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
            {dialogueHistory.map((msg) => {
              const isPlayer = msg.sender === 'player';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isPlayer ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[85%] px-4 py-2.5 border-2 border-black shadow-[3px_3px_0_rgba(0,0,0,0.75)] ${
                      isPlayer
                        ? 'bg-granite-800/95 text-parchment'
                        : 'bg-[#1e1b16]/95 text-parchment'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <span
                        className={`text-[11px] font-serif font-bold uppercase tracking-wider ${
                          isPlayer ? 'text-annwnCyan' : 'text-amberLantern'
                        }`}
                      >
                        {isPlayer ? 'Vous' : 'Yann le Veilleur'}
                      </span>
                      {msg.tensionTag && (
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-sans font-bold border ${
                            msg.tensionTag === '[SUCCÈS_SANG_FROID]'
                              ? 'bg-emerald-900/80 text-emerald-200 border-emerald-400/50'
                              : 'bg-red-950/90 text-red-200 border-red-500/60'
                          }`}
                        >
                          {msg.tensionTag}
                        </span>
                      )}
                    </div>
                    <p className="text-[15px] leading-relaxed font-body">{msg.text}</p>

                    {msg.toolEffects && msg.toolEffects.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-parchment/15 flex flex-wrap gap-1.5">
                        {msg.toolEffects.map((badge, i) => {
                          const isCyan =
                            badge.includes('Route') ||
                            badge.includes('Secret') ||
                            badge.includes('Confiance +');
                          const isDanger =
                            badge.includes('hostile') ||
                            badge.includes('Confiance -') ||
                            badge.includes('Méfiance +');
                          return (
                            <span
                              key={`${msg.id}-fx-${i}`}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-sans font-medium border ${
                                isDanger
                                  ? 'bg-red-950/80 text-red-200 border-red-500/50'
                                  : isCyan
                                  ? 'bg-annwnCyan/15 text-annwnCyan border-annwnCyan/45'
                                  : 'bg-amberLantern/15 text-amberLantern border-amberLantern/45'
                              }`}
                            >
                              <Sparkles className="w-3 h-3" />
                              {badge}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {dialogueBusy && (
              <div className="flex items-start">
                <div className="px-4 py-2 bg-[#1e1b16]/80 border border-amberLantern/30 text-xs italic text-amberLantern animate-pulse">
                  Yann scrute votre regard à la lueur de la lanterne…
                </div>
              </div>
            )}
            <div ref={logEndRef} />
          </div>

          {/* Bottom Interaction Area: Either Sang-Froid QTE OR Choices + Free-Text */}
          <div className="p-4 border-t-2 border-black bg-granite-900/90 space-y-3">
            {pendingTensionChoice ? (
              <SangFroidQte
                label={pendingTensionChoice.label}
                intent={pendingTensionChoice.intent}
                difficulty={pendingTensionChoice.difficulty}
                onResolve={handleResolveTension}
                onCancel={() => setPendingTensionChoice(null)}
              />
            ) : (
              <>
                {/* Contextual Dialogue Choices */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {quickChoices.map((choice) => (
                    <button
                      key={choice.id}
                      type="button"
                      disabled={dialogueBusy}
                      onClick={() => handleSelectChoice(choice)}
                      className={`bd-button text-left px-3 py-2 text-xs md:text-sm leading-snug transition-colors disabled:opacity-50 ${
                        choice.tension
                          ? 'bg-[#2a2117] hover:bg-[#382b1d] text-parchment border-amberLantern/60'
                          : 'bg-granite-800 hover:bg-granite-700 text-parchment'
                      }`}
                    >
                      {choice.tension && (
                        <div className="flex items-center gap-1 text-[10px] font-sans font-bold uppercase tracking-wider text-amberLantern mb-0.5">
                          <Flame className="w-3 h-3" />
                          <span>[{choice.tension.badge}]</span>
                        </div>
                      )}
                      <span>{choice.label}</span>
                    </button>
                  ))}
                </div>

                {/* Free-text French Input + Optional Sang-Froid Toggle */}
                <form onSubmit={handleSubmitCustom} className="space-y-1.5">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customText}
                      onChange={(e) => setCustomText(e.target.value)}
                      disabled={dialogueBusy}
                      placeholder="Parlez librement à Yann en français (Ys, menhir, passe, chapelle…)"
                      className="flex-1 px-3 py-2 bg-granite-950 border-2 border-black text-sm text-parchment placeholder:text-parchment/40 focus:outline-none focus:border-amberLantern"
                    />
                    <button
                      type="submit"
                      disabled={dialogueBusy || !customText.trim()}
                      className="bd-button px-4 py-2 bg-amberLantern hover:bg-amber-400 text-granite-950 font-sans font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Dire</span>
                    </button>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-sans text-parchment/75 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={attachSangFroid}
                      onChange={(e) => setAttachSangFroid(e.target.checked)}
                      className="accent-amberLantern"
                    />
                    <Flame className="w-3.5 h-3.5 text-amberLantern" />
                    <span>Tenter cette réplique avec Sang-Froid (épreuve de tension)</span>
                  </label>
                </form>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
