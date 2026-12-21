import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Cpu,
  Flame,
  History,
  Lock,
  LogOut,
  Send,
  Sparkles,
} from 'lucide-react';
import { sendToYann, TensionIntent, TensionResult } from '../ai/llmBridge';
import { soundEngine } from '../engine/audio/soundEngine';
import { useGameStore, YannMood } from '../state/gameStore';
import { SangFroidQte } from './SangFroidQte';

const MOOD_META: Record<YannMood, { label: string; colorClass: string }> = {
  wary: { label: 'Soupçonneux', colorClass: 'bg-[#2b2010]/90 text-[#dfb76c] border-[#c89b4b]/50' },
  guarded: {
    label: 'Sur ses gardes',
    colorClass: 'bg-[#171e22]/90 text-[#dcd3c0] border-[#525b5f]',
  },
  intrigued: {
    label: 'Intrigué',
    colorClass: 'bg-[#0e2326]/90 text-[#6ee7dc] border-[#5ccbc2]/50',
  },
  trusting: {
    label: 'Confiant',
    colorClass: 'bg-[#11271c]/90 text-[#86d4a8] border-[#4b9a6f]/55',
  },
  hostile: { label: 'Hostile', colorClass: 'bg-[#361010]/90 text-red-200 border-[#a63434]/65' },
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
  const relics = useGameStore((s) => s.relics);
  const classId = useGameStore((s) => s.classId);

  const [customText, setCustomText] = useState('');
  const [attachSangFroid, setAttachSangFroid] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const logEndRef = useRef<HTMLDivElement>(null);

  const hasCompasAmers = relics.includes('compas_amers');

  useEffect(() => {
    if (historyOpen) {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [dialogueHistory, dialogueBusy, historyOpen]);

  const quickChoices = useMemo<QuickChoice[]>(() => {
    const choices: QuickChoice[] = [];

    if (banishedWraiths && !openSeaUnlocked) {
      choices.push({
        id: 'report_wraiths',
        label: 'Annoncer que le Sonneur et les Spectres sont bannis',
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
  const revealedSecretsCount = yann.secrets.filter((s) => s.status === 'revealed').length;

  // Latest spoken Yann message for clean RPG subtitle framing
  const latestYannMsg = [...dialogueHistory].reverse().find((m) => m.sender === 'yann') ??
    dialogueHistory[dialogueHistory.length - 1];

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between p-3 md:p-4 select-none">
      {/* Subtle bottom atmospheric gradient only — upper ~56% stays 100% open to the live 3D Yann Dialogue Camera! */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 h-[44%] -z-10 bg-gradient-to-t from-[#06080a]/95 via-[#07090b]/72 to-transparent" />

      {/* TOP BAR: Compact Dark-Iron Attitude / Secrets Strip (Left) + Leave Button (Right) */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left Compact Yann Status Strip */}
        <div className="pointer-events-auto bd-panel px-3.5 py-2.5 max-w-[340px] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-sm font-bold text-[#e6dcc8] leading-tight">
                Yann le Veilleur
              </h2>
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60">
                Chapelle de Crozon
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className={`px-2 py-0.5 text-[10px] font-sans font-semibold border ${moodMeta.colorClass}`}
              >
                {moodMeta.label}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[9.5px] font-sans font-semibold uppercase border ${
                  llmMode === 'hybrid'
                    ? 'bg-[#0e2326]/90 text-[#5ccbc2] border-[#5ccbc2]/45'
                    : 'bg-[#121619]/90 text-[#c89b4b] border-[#c89b4b]/40'
                }`}
              >
                <Cpu className="w-2.5 h-2.5" />
                {llmMode === 'hybrid' ? 'Gemini' : 'Local'}
              </span>
            </div>
          </div>

          {/* Compact Trust & Suspicion Bars */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px] font-sans">
                <span className="text-[#86d4a8]">Confiance</span>
                <span className="font-semibold text-parchment tabular-nums">{yann.trust}</span>
              </div>
              <div className="h-1.5 w-full bg-[#07090b] border border-black overflow-hidden">
                <div
                  className="h-full bg-[#4b9a6f] transition-all duration-300"
                  style={{ width: `${trustPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px] font-sans">
                <span className="text-[#c89b4b]">Méfiance</span>
                <span className="font-semibold text-parchment tabular-nums">
                  {yann.suspicion}%
                </span>
              </div>
              <div className="h-1.5 w-full bg-[#07090b] border border-black overflow-hidden">
                <div
                  className="h-full bg-[#a63434] transition-all duration-300"
                  style={{ width: `${yann.suspicion}%` }}
                />
              </div>
            </div>
          </div>

          {/* Secrets Compact Pills */}
          <div className="flex items-center flex-wrap gap-1 pt-0.5 border-t border-parchment/10">
            <span className="text-[9.5px] font-sans uppercase tracking-wider text-parchment/55 mr-1">
              Secrets {revealedSecretsCount}/{yann.secrets.length}
            </span>
            {yann.secrets.map((sec) => {
              const revealed = sec.status === 'revealed';
              return (
                <span
                  key={sec.id}
                  title={revealed ? sec.title : 'Secret enfoui'}
                  className={`inline-flex items-center gap-1 px-1.5 py-[1px] text-[9.5px] font-sans border ${
                    revealed
                      ? 'bg-[#0d2224]/90 border-[#5ccbc2]/45 text-[#7de0d8]'
                      : 'bg-[#0b0e10]/70 border-parchment/15 text-parchment/45'
                  }`}
                >
                  {revealed ? (
                    <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                  ) : (
                    <Lock className="w-2.5 h-2.5 shrink-0" />
                  )}
                  <span className="max-w-[96px] truncate">
                    {revealed ? sec.title : '???'}
                  </span>
                </span>
              );
            })}
          </div>
        </div>

        {/* Top-Right Compact Actions */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          {openSeaUnlocked && (
            <span className="px-2.5 py-1.5 text-[10.5px] font-sans font-semibold bg-[#0e2326]/92 border border-[#5ccbc2]/50 text-[#7de0d8] shadow-[0_3px_10px_rgba(0,0,0,0.8)]">
              Passe du Large ouverte
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              setHistoryOpen((v) => !v);
            }}
            className="bd-button px-2.5 py-1.5 bg-[#0e1215]/92 hover:bg-[#1a2126] text-[#d6ccb8] text-[11px] font-sans uppercase tracking-wider flex items-center gap-1.5"
          >
            <History className="w-3.5 h-3.5 text-[#c89b4b]" />
            <span>Journal ({dialogueHistory.length})</span>
            {historyOpen ? (
              <ChevronDown className="w-3 h-3" />
            ) : (
              <ChevronUp className="w-3 h-3" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              closeDialogue();
            }}
            className="bd-button px-3 py-1.5 bg-[#12171b]/92 hover:bg-[#22292f] text-[#e6dcc8] text-[11px] font-sans uppercase tracking-wider flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5 text-[#c89b4b]" />
            <span>Prendre congé [Échap]</span>
          </button>
        </div>
      </div>

      {/* BOTTOM DOCKED CINEMATIC RPG DIALOGUE PANEL (max-w-4xl, leaves upper 56% completely open!) */}
      <div className="pointer-events-auto w-full max-w-4xl mx-auto space-y-2">
        {/* Optional Expandable Transcript Drawer */}
        {historyOpen && (
          <div className="bd-panel max-h-[190px] overflow-y-auto px-4 py-3 space-y-2">
            {dialogueHistory.map((msg) => {
              const isPlayer = msg.sender === 'player';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isPlayer ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] px-3 py-1.5 border border-black text-xs ${
                      isPlayer
                        ? 'bg-[#141c20]/90 text-[#d8cfbe]'
                        : 'bg-[#191612]/90 text-[#e6dcc8]'
                    }`}
                  >
                    <span
                      className={`font-serif font-bold uppercase tracking-wider mr-1.5 ${
                        isPlayer ? 'text-[#5ccbc2]' : 'text-[#c89b4b]'
                      }`}
                    >
                      {isPlayer ? 'Vous :' : 'Yann :'}
                    </span>
                    <span className="font-body text-[13px]">{msg.text}</span>
                  </div>
                </div>
              );
            })}
            <div ref={logEndRef} />
          </div>
        )}

        {/* Main Sleek RPG Subtitle & Interaction Panel */}
        <div className="bd-panel-parchment px-4 py-3 space-y-2.5 border-[#c89b4b]/45">
          {/* Yann's Latest Spoken Subtitle Line */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-serif text-xs font-extrabold uppercase tracking-[0.2em] text-[#c89b4b]">
                Yann le Veilleur
              </span>
              {hasCompasAmers && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#0e2024]/90 border border-[#5ccbc2]/40 text-[10px] font-sans text-[#7de0d8]">
                  <Compass className="w-3 h-3" />
                  Compas des Amers · Sang-Froid +25%
                </span>
              )}
            </div>

            {dialogueBusy ? (
              <p className="text-sm italic text-[#c89b4b] animate-pulse py-1">
                Yann scrute votre regard à la lueur de la lanterne…
              </p>
            ) : latestYannMsg ? (
              <>
                <p className="font-body text-[15px] md:text-base leading-snug text-[#ece3d0]">
                  « {latestYannMsg.text} »
                </p>
                {latestYannMsg.toolEffects && latestYannMsg.toolEffects.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {latestYannMsg.toolEffects.map((badge, i) => {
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
                          key={`${latestYannMsg.id}-fx-${i}`}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-sans font-medium border ${
                            isDanger
                              ? 'bg-[#361010]/85 text-red-200 border-[#a63434]/60'
                              : isCyan
                              ? 'bg-[#0e2326]/85 text-[#7de0d8] border-[#5ccbc2]/45'
                              : 'bg-[#261d10]/85 text-[#dfb76c] border-[#c89b4b]/45'
                          }`}
                        >
                          <Sparkles className="w-3 h-3" />
                          {badge}
                        </span>
                      );
                    })}
                  </div>
                )}
              </>
            ) : null}
          </div>

          {/* Embedded Sang-Froid QTE OR Choices + Free-Text */}
          <div className="pt-2 border-t border-parchment/15 space-y-2">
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
                {/* Contextual RPG Dialogue Choices */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {quickChoices.map((choice) => (
                    <button
                      key={choice.id}
                      type="button"
                      disabled={dialogueBusy}
                      onClick={() => handleSelectChoice(choice)}
                      className={`bd-button text-left px-3 py-1.5 text-xs md:text-[13px] leading-snug transition-colors disabled:opacity-50 ${
                        choice.tension
                          ? 'bg-[#221a10]/92 hover:bg-[#312516] text-[#ece3d0] border-[#c89b4b]/55'
                          : 'bg-[#101518]/92 hover:bg-[#1a2227] text-[#dfd6c3]'
                      }`}
                    >
                      {choice.tension && (
                        <div className="flex items-center gap-1 text-[9.5px] font-sans font-bold uppercase tracking-wider text-[#c89b4b]">
                          <Flame className="w-3 h-3" />
                          <span>[{choice.tension.badge}]</span>
                        </div>
                      )}
                      <span>{choice.label}</span>
                    </button>
                  ))}
                </div>

                {/* Free-text French Input + Optional Sang-Froid Toggle */}
                <form
                  onSubmit={handleSubmitCustom}
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                >
                  <div className="flex flex-1 gap-1.5">
                    <input
                      type="text"
                      value={customText}
                      onChange={(e) => setCustomText(e.target.value)}
                      disabled={dialogueBusy}
                      placeholder="Parlez librement à Yann en français (Ys, menhir, passe, chapelle…)"
                      className="flex-1 px-3 py-1.5 bg-[#07090b]/95 border border-[#343c40] text-xs sm:text-sm text-[#e6dcc8] placeholder:text-parchment/38 focus:outline-none focus:border-[#c89b4b]"
                    />
                    <button
                      type="submit"
                      disabled={dialogueBusy || !customText.trim()}
                      className="bd-button px-3.5 py-1.5 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-sans font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-45"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Dire</span>
                    </button>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-sans text-parchment/70 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={attachSangFroid}
                      onChange={(e) => setAttachSangFroid(e.target.checked)}
                      className="accent-[#c89b4b]"
                    />
                    <Flame className="w-3 h-3 text-[#c89b4b]" />
                    <span>Sang-Froid</span>
                  </label>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
