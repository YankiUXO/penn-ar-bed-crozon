import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Cpu,
  Flame,
  Heart,
  History,
  Lock,
  LogOut,
  Send,
  Sparkles,
} from 'lucide-react';
import { sendToKatell, sendToYann, TensionIntent, TensionResult } from '../ai/llmBridge';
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

const KATELL_MOOD_META: Record<'warm' | 'ominous', { label: string; colorClass: string }> = {
  warm: {
    label: 'Bienveillante',
    colorClass: 'bg-[#241b0e]/90 text-[#e6c47c] border-[#c89b4b]/55',
  },
  ominous: {
    label: 'Inquiète',
    colorClass: 'bg-[#0e2226]/90 text-[#7de0d8] border-[#5ccbc2]/55',
  },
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
  const activeNpc = useGameStore((s) => s.activeNpc);
  const yann = useGameStore((s) => s.yann);
  const dialogueHistory = useGameStore((s) => s.dialogueHistory);
  const katellDialogueHistory = useGameStore((s) => s.katellDialogueHistory);
  const katellMood = useGameStore((s) => s.katellMood);
  const healFromKatell = useGameStore((s) => s.healFromKatell);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const dialogueBusy = useGameStore((s) => s.dialogueBusy);
  const pendingTensionChoice = useGameStore((s) => s.pendingTensionChoice);
  const setPendingTensionChoice = useGameStore((s) => s.setPendingTensionChoice);
  const closeDialogue = useGameStore((s) => s.closeDialogue);
  const llmMode = useGameStore((s) => s.llmMode);
  const barrowCleared = useGameStore((s) => s.barrowCleared);
  const menhirActivated = useGameStore((s) => s.menhirActivated);
  const banishedWraiths = useGameStore((s) => s.banishedWraiths);
  const openSeaUnlocked = useGameStore((s) => s.openSeaUnlocked);
  const relics = useGameStore((s) => s.relics);
  const classId = useGameStore((s) => s.classId);
  const penHirCleared = useGameStore((s) => s.penHirCleared);
  const yeunElezCleared = useGameStore((s) => s.yeunElezCleared);
  const rochRuzCleared = useGameStore((s) => s.rochRuzCleared);
  const hermitMet = useGameStore((s) => s.hermitMet);
  const braspartsBellRung = useGameStore((s) => s.braspartsBellRung);
  const acceptedBounties = useGameStore((s) => s.acceptedBounties);
  const discoveredRegions = useGameStore((s) => s.discoveredRegions);

  const [customText, setCustomText] = useState('');
  const [attachSangFroid, setAttachSangFroid] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const logEndRef = useRef<HTMLDivElement>(null);

  const isKatell = activeNpc === 'katell';
  const activeHistory = isKatell ? katellDialogueHistory : dialogueHistory;
  const hasCompasAmers = relics.includes('compas_amers');

  useEffect(() => {
    if (historyOpen) {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeHistory, dialogueBusy, historyOpen]);

  const yannChoices = useMemo<QuickChoice[]>(() => {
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

    const sealsCount =
      (penHirCleared ? 1 : 0) + (yeunElezCleared ? 1 : 0) + (rochRuzCleared ? 1 : 0);
    const hasFinistereProgress =
      sealsCount > 0 ||
      hermitMet ||
      acceptedBounties.length > 0 ||
      discoveredRegions.some(
        (r) => r === 'pen_hir' || r === 'yeun_elez' || r === 'roch_ruz' || r === 'brasparts'
      );

    if (braspartsBellRung) {
      choices.push({
        id: 'ask_brasparts_bell_rung',
        label: 'Annoncer que le Glas de Brasparts a fendu le Voile',
        playerText:
          "J'ai sonné la grande cloche de Mont Saint-Michel de Brasparts auprès de Frère Ronan. L'airain a répondu au glas englouti d'Ys — le sens-tu jusqu'ici ?",
      });
    } else if (hasFinistereProgress) {
      choices.push({
        id: 'ask_finistere_seals',
        label: hermitMet
          ? 'Parler de Frère Ronan et de la Cloche de Brasparts'
          : 'Interroger Yann sur les 3 sceaux du Finistère',
        playerText: hermitMet
          ? `J'ai rencontré Frère Ronan au Mont Saint-Michel de Brasparts (${sealsCount}/3 sceaux brisés). Que sais-tu de la cloche d'airain qui répond à Ys ?`
          : `On parle de trois sceaux — Pen-Hir, le Gouffre du Youdig et Roc'h Ruz (${sealsCount}/3 brisés). Que sait le veilleur de Crozon de ces hauts-lieux ?`,
      });
    }

    return choices.slice(0, 5);
  }, [
    acceptedBounties.length,
    banishedWraiths,
    braspartsBellRung,
    classId,
    discoveredRegions,
    hermitMet,
    menhirActivated,
    openSeaUnlocked,
    penHirCleared,
    rochRuzCleared,
    yann.secrets,
    yeunElezCleared,
  ]);

  const katellChoices = useMemo<QuickChoice[]>(() => {
    const choices: QuickChoice[] = [
      {
        id: 'katell_barrow',
        label: barrowCleared
          ? 'Parler du Torc trouvé au Tumulus des Landes'
          : 'Interroger Katell sur le Tumulus des Landes',
        playerText: barrowCleared
          ? "J'ai dissipé les ombres du Tumulus des Landes et récupéré le vieux Torc. Que sais-tu de cet anneau ?"
          : 'Quelle est cette brume étrange autour du Tumulus et des pierres levées au nord du ruisseau ?',
      },
      {
        id: 'katell_cove_yann',
        label: 'Demander la route vers la Crique et Yann le Veilleur',
        playerText:
          'Quel chemin mène du hameau jusqu’à la Crique de Crozon, et comment aborder Yann le Veilleur à la chapelle ?',
      },
      {
        id: 'katell_ys_bell',
        label: "Écouter l'avertissement sur le Glas d'Ys et le Sonneur",
        playerText:
          "On entend comme une cloche lointaine dans le vent d'ouest… Qu'est-ce qui rôde autour du menhir de la crique ?",
      },
      {
        id: 'katell_class',
        label: 'Demander ce que Katell lit dans votre lignée',
        playerText:
          'Tu m’observes depuis mon arrivée près du foyer, Katell. Que disent les vieux signes sur ma voie ?',
      },
    ];

    const sealsCount =
      (penHirCleared ? 1 : 0) + (yeunElezCleared ? 1 : 0) + (rochRuzCleared ? 1 : 0);
    const hasRegionalBounty = acceptedBounties.some((b) => b !== 'quest_brasparts');
    const foundOuterRegion = discoveredRegions.some(
      (r) => r === 'pen_hir' || r === 'yeun_elez' || r === 'roch_ruz' || r === 'brasparts'
    );

    if (braspartsBellRung) {
      choices.push({
        id: 'katell_brasparts_bell',
        label: 'Évoquer le Glas de Brasparts qui a retenti sur les landes',
        playerText:
          "La cloche de Saint-Michel de Brasparts a sonné par-delà le brouillard, Katell. L'entends-tu apaiser la tourbe et les flots ?",
      });
    } else if (hermitMet || acceptedBounties.includes('quest_brasparts') || discoveredRegions.includes('brasparts')) {
      choices.push({
        id: 'katell_ronan',
        label: 'Interroger Katell sur Frère Ronan et Brasparts',
        playerText:
          `Que racontent les anciens du hameau au sujet de Frère Ronan et du Mont Saint-Michel de Brasparts (${sealsCount}/3 sceaux brisés) ?`,
      });
    } else if (hasRegionalBounty || sealsCount > 0 || foundOuterRegion) {
      choices.push({
        id: 'katell_finistere',
        label: 'Parler des avis de la taverne et des terres du Finistère',
        playerText:
          `Des avis scellés évoquent Pen-Hir, le Youdig et Roc'h Ruz (${sealsCount}/3 sceaux brisés). Quel danger guette les routes hors du hameau ?`,
      });
    }

    return choices;
  }, [
    acceptedBounties,
    barrowCleared,
    braspartsBellRung,
    discoveredRegions,
    hermitMet,
    penHirCleared,
    rochRuzCleared,
    yeunElezCleared,
  ]);

  if (activeNpc === 'ronan') return null;

  const activeChoices = isKatell ? katellChoices : yannChoices;

  const handleSelectChoice = (choice: QuickChoice) => {
    if (dialogueBusy) return;
    soundEngine.playUiClick();
    if (isKatell) {
      void sendToKatell({ playerText: choice.playerText });
      return;
    }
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

    if (isKatell) {
      void sendToKatell({ playerText: text });
      return;
    }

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

  const yannMoodMeta = MOOD_META[yann.mood];
  const katellMoodMeta = KATELL_MOOD_META[katellMood];
  const trustPct = Math.round(((yann.trust + 100) / 200) * 100);
  const revealedSecretsCount = yann.secrets.filter((s) => s.status === 'revealed').length;

  const latestNpcMsg =
    [...activeHistory]
      .reverse()
      .find((m) => m.sender === (isKatell ? 'katell' : 'yann')) ??
    activeHistory[activeHistory.length - 1];

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between p-3 md:p-4 select-none">
      {/* Subtle bottom atmospheric gradient only — upper ~56% stays 100% open to the live 3D NPC Dialogue Camera! */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 h-[44%] -z-10 bg-gradient-to-t from-[#06080a]/95 via-[#07090b]/70 to-transparent" />

      {/* TOP BAR: Compact Dark-Iron NPC Status Strip (Left) + Leave/Journal (Right) */}
      <div className="flex items-start justify-between gap-3">
        {isKatell ? (
          /* Top-Left Compact Katell Status & Herbal Heal Strip */
          <div className="pointer-events-auto bd-panel px-3.5 py-2.5 max-w-[360px] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-serif text-sm font-bold text-[#e6dcc8] leading-tight">
                  Katell la Guérisseuse
                </h2>
                <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60">
                  Hameau de Ker-Ys · Herboriste
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className={`px-2 py-0.5 text-[10px] font-sans font-semibold border ${katellMoodMeta.colorClass}`}
                >
                  {katellMoodMeta.label}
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

            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                healFromKatell();
              }}
              className="bd-button w-full px-3 py-1.5 bg-[#1b150c]/90 hover:bg-[#2a2011] border-[#c89b4b]/60 text-[#e6c47c] text-[11px] font-sans font-semibold flex items-center justify-center gap-1.5"
            >
              <Heart className="w-3.5 h-3.5 text-[#c89b4b]" />
              <span>
                Boire la tisane (100% PV &amp; Provisions · {Math.round(hp)}/{maxHp} PV)
              </span>
            </button>
          </div>
        ) : (
          /* Top-Left Compact Yann Status Strip */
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
                  className={`px-2 py-0.5 text-[10px] font-sans font-semibold border ${yannMoodMeta.colorClass}`}
                >
                  {yannMoodMeta.label}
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
        )}

        {/* Top-Right Compact Actions */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          {!isKatell && openSeaUnlocked && (
            <span className="px-2.5 py-1.5 text-[10.5px] font-sans font-semibold bg-[#0e2326]/90 border border-[#5ccbc2]/50 text-[#7de0d8] shadow-[0_3px_10px_rgba(0,0,0,0.8)]">
              Passe du Large ouverte
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              setHistoryOpen((v) => !v);
            }}
            className="bd-button px-2.5 py-1.5 bg-[#0e1215]/90 hover:bg-[#1a2126] text-[#d6ccb8] text-[11px] font-sans uppercase tracking-wider flex items-center gap-1.5"
          >
            <History className="w-3.5 h-3.5 text-[#c89b4b]" />
            <span>Journal ({activeHistory.length})</span>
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
            className="bd-button px-3 py-1.5 bg-[#12171b]/90 hover:bg-[#22292f] text-[#e6dcc8] text-[11px] font-sans uppercase tracking-wider flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5 text-[#c89b4b]" />
            <span>Prendre congé [Échap]</span>
          </button>
        </div>
      </div>

      {/* BOTTOM DOCKED CINEMATIC RPG DIALOGUE PANEL */}
      <div className="pointer-events-auto w-full max-w-4xl mx-auto space-y-2">
        {/* Optional Expandable Transcript Drawer */}
        {historyOpen && (
          <div className="bd-panel max-h-[190px] overflow-y-auto px-4 py-3 space-y-2">
            {activeHistory.map((msg) => {
              const isPlayer = msg.sender === 'player';
              const speakerLabel = isPlayer
                ? 'Vous :'
                : msg.sender === 'katell'
                ? 'Katell :'
                : 'Yann :';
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
                      {speakerLabel}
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
          {/* NPC's Latest Spoken Subtitle Line */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-serif text-xs font-extrabold uppercase tracking-[0.2em] text-[#c89b4b]">
                {isKatell ? 'Katell la Guérisseuse' : 'Yann le Veilleur'}
              </span>
              {!isKatell && hasCompasAmers && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#0e2024]/90 border border-[#5ccbc2]/40 text-[10px] font-sans text-[#7de0d8]">
                  <Compass className="w-3 h-3" />
                  Compas des Amers · Sang-Froid +25%
                </span>
              )}
            </div>

            {dialogueBusy ? (
              <p className="text-sm italic text-[#c89b4b] animate-pulse py-1">
                {isKatell
                  ? 'Katell remue les herbes fumantes près du foyer…'
                  : 'Yann scrute votre regard à la lueur de la lanterne…'}
              </p>
            ) : latestNpcMsg ? (
              <>
                <p className="font-body text-[15px] md:text-base leading-snug text-[#ece3d0]">
                  « {latestNpcMsg.text} »
                </p>
                {latestNpcMsg.toolEffects && latestNpcMsg.toolEffects.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {latestNpcMsg.toolEffects.map((badge, i) => {
                      const isCyan =
                        badge.includes('Route') ||
                        badge.includes('Secret') ||
                        badge.includes('Confiance +') ||
                        badge.includes('Carnet');
                      const isDanger =
                        badge.includes('hostile') ||
                        badge.includes('Confiance -') ||
                        badge.includes('Méfiance +');
                      return (
                        <span
                          key={`${latestNpcMsg.id}-fx-${i}`}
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

          {/* Embedded Sang-Froid QTE (Yann only) OR Choices + Free-Text */}
          <div className="pt-2 border-t border-parchment/15 space-y-2">
            {!isKatell && pendingTensionChoice ? (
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
                  {activeChoices.map((choice) => (
                    <button
                      key={choice.id}
                      type="button"
                      disabled={dialogueBusy}
                      onClick={() => handleSelectChoice(choice)}
                      className={`bd-button text-left px-3 py-1.5 text-xs md:text-[13px] leading-snug transition-colors disabled:opacity-50 ${
                        choice.tension
                          ? 'bg-[#221a10]/90 hover:bg-[#312516] text-[#ece3d0] border-[#c89b4b]/55'
                          : 'bg-[#101518]/90 hover:bg-[#1a2227] text-[#dfd6c3]'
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

                {/* Free-text French Input + Optional Sang-Froid Toggle (Yann only) */}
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
                      placeholder={
                        isKatell
                          ? 'Parlez librement à Katell en français (tumulus, tisane, Yann, Ys…)'
                          : 'Parlez librement à Yann en français (Ys, menhir, passe, chapelle…)'
                      }
                      className="flex-1 px-3 py-1.5 bg-[#07090b]/95 border border-[#343c40] text-xs sm:text-sm text-[#e6dcc8] placeholder:text-parchment/40 focus:outline-none focus:border-[#c89b4b]"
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
                  {!isKatell && (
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
                  )}
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
