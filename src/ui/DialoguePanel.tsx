import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Cpu,
  Flame,
  Hammer,
  Heart,
  History,
  Lock,
  LogOut,
  MessageSquare,
  Send,
  Shield,
  Sparkles,
} from 'lucide-react';
import { sendToKatell, sendToYann, TensionResult } from '../ai/llmBridge';
import { CHARACTER_CLASSES } from '../config/classes';
import {
  buildKatellDialogueContext,
  KatellDialogueOption,
} from '../config/katellDialogue';
import {
  buildYannDialogueContext,
  YannDialogueOption,
} from '../config/yannDialogue';
import { soundEngine } from '../engine/audio/soundEngine';
import { useInputPrompts } from '../engine/input/inputManager';
import { useGameStore, YannMood } from '../state/gameStore';
import { SangFroidQte } from './SangFroidQte';

type DialogueTab = 'entretien' | 'libre';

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

function getOptionToneClass(
  tone: 'default' | 'gold' | 'cyan' | 'crimson' | undefined,
  isClose: boolean,
  hasSangFroid: boolean
): string {
  if (hasSangFroid) {
    return 'bg-[#241a0d]/95 hover:bg-[#332412] border-[#c89b4b]/70 text-[#f2e4c4]';
  }
  if (tone === 'gold') {
    return 'bg-[#261d0e]/95 hover:bg-[#352813] border-[#e6c47c]/75 text-[#f5dda0]';
  }
  if (tone === 'cyan') {
    return 'bg-[#0d2024]/95 hover:bg-[#132e34] border-[#5ccbc2]/65 text-[#b6f0ea]';
  }
  if (tone === 'crimson') {
    return 'bg-[#2b1013]/95 hover:bg-[#3d161b] border-[#c95353]/70 text-[#f7c8c8]';
  }
  if (isClose) {
    return 'bg-[#0c1013]/90 hover:bg-[#171d22] border-[#3d464a] text-[#cfc6b4]';
  }
  return 'bg-[#101518]/90 hover:bg-[#1a2227] border-[#343d42] text-[#dfd6c3]';
}

export const DialoguePanel: React.FC = () => {
  const activeNpc = useGameStore((s) => s.activeNpc);
  const yann = useGameStore((s) => s.yann);
  const yannNodeId = useGameStore((s) => s.yannNodeId);
  const katellNodeId = useGameStore((s) => s.katellNodeId);
  const pendingDialogueQte = useGameStore((s) => s.pendingDialogueQte);
  const selectYannChoice = useGameStore((s) => s.selectYannChoice);
  const selectKatellChoice = useGameStore((s) => s.selectKatellChoice);
  const completeDialogueQte = useGameStore((s) => s.completeDialogueQte);
  const cancelDialogueQte = useGameStore((s) => s.cancelDialogueQte);

  const dialogueHistory = useGameStore((s) => s.dialogueHistory);
  const katellDialogueHistory = useGameStore((s) => s.katellDialogueHistory);
  const katellMood = useGameStore((s) => s.katellMood);
  const restAtSanctuary = useGameStore((s) => s.restAtSanctuary);
  const openSanctuaryCraft = useGameStore((s) => s.openSanctuaryCraft);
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
  const bossDefeated = useGameStore((s) => s.bossDefeated);
  const arrivedByBoat = useGameStore((s) => s.arrivedByBoat);
  const waterloggedBoat = useGameStore((s) => s.waterloggedBoat);
  const openSeaUnlocked = useGameStore((s) => s.openSeaUnlocked);
  const relics = useGameStore((s) => s.relics);
  const purifiedWaysides = useGameStore((s) => s.purifiedWaysides);
  const inventory = useGameStore((s) => s.inventory);
  const classId = useGameStore((s) => s.classId);
  const penHirCleared = useGameStore((s) => s.penHirCleared);
  const yeunElezCleared = useGameStore((s) => s.yeunElezCleared);
  const rochRuzCleared = useGameStore((s) => s.rochRuzCleared);
  const hermitMet = useGameStore((s) => s.hermitMet);
  const braspartsBellRung = useGameStore((s) => s.braspartsBellRung);
  const trueEndingArmed = useGameStore((s) => s.trueEndingArmed);

  const { glyph } = useInputPrompts();

  const [activeTab, setActiveTab] = useState<DialogueTab>('entretien');
  const [customText, setCustomText] = useState('');
  const [attachSangFroid, setAttachSangFroid] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const logEndRef = useRef<HTMLDivElement>(null);
  const lastSpokenFreeIdRef = useRef<string | null>(null);

  // Explicit activeNpc branching — never assume !== 'katell' means 'yann'
  const isYann = activeNpc === 'yann';
  const isKatell = activeNpc === 'katell';

  // Reset to primary "Entretien" tab whenever opening dialogue with a different NPC
  useEffect(() => {
    setActiveTab('entretien');
    setHistoryOpen(false);
  }, [activeNpc]);

  const yannContext = useMemo(
    () =>
      buildYannDialogueContext({
        classId,
        yann,
        menhirActivated,
        banishedWraiths,
        bossDefeated,
        arrivedByBoat,
        waterloggedBoat,
        openSeaUnlocked,
        penHirCleared,
        yeunElezCleared,
        rochRuzCleared,
        hermitMet,
        braspartsBellRung,
        trueEndingArmed,
        relics,
        purifiedWaysides,
        inventory,
      }),
    [
      arrivedByBoat,
      banishedWraiths,
      bossDefeated,
      braspartsBellRung,
      classId,
      hermitMet,
      inventory,
      menhirActivated,
      openSeaUnlocked,
      penHirCleared,
      purifiedWaysides,
      relics,
      rochRuzCleared,
      trueEndingArmed,
      waterloggedBoat,
      yann,
      yeunElezCleared,
    ]
  );

  const katellContext = useMemo(
    () =>
      buildKatellDialogueContext({
        classId,
        katellMood,
        barrowCleared,
        menhirActivated,
        bossDefeated,
        openSeaUnlocked,
        penHirCleared,
        yeunElezCleared,
        rochRuzCleared,
        hermitMet,
        braspartsBellRung,
        trueEndingArmed,
        relics,
        purifiedWaysides,
        hp,
        maxHp,
      }),
    [
      barrowCleared,
      bossDefeated,
      braspartsBellRung,
      classId,
      hermitMet,
      hp,
      katellMood,
      maxHp,
      menhirActivated,
      openSeaUnlocked,
      penHirCleared,
      purifiedWaysides,
      relics,
      rochRuzCleared,
      trueEndingArmed,
      yeunElezCleared,
    ]
  );

  const activeYannNode = yannContext.nodes[yannNodeId] ?? yannContext.nodes.root;
  const activeKatellNode = katellContext.nodes[katellNodeId] ?? katellContext.nodes.root;

  // Trigger stylized Breton character audio motif whenever a new Entretien node is displayed
  useEffect(() => {
    if (activeTab !== 'entretien') return;
    if (isYann) {
      soundEngine.playCharacterMotif('yann', activeYannNode.motifMood ?? 'calm');
    } else if (isKatell) {
      soundEngine.playCharacterMotif('katell', activeKatellNode.motifMood ?? 'calm');
    }
  }, [activeTab, isYann, isKatell, yannNodeId, katellNodeId, activeYannNode.motifMood, activeKatellNode.motifMood]);

  const activeHistory = isKatell ? katellDialogueHistory : isYann ? dialogueHistory : [];
  const latestNpcMsg =
    [...activeHistory]
      .reverse()
      .find((m) => m.sender === (isKatell ? 'katell' : 'yann')) ??
    activeHistory[activeHistory.length - 1];

  // Trigger character motif when a new Parole libre reply arrives
  useEffect(() => {
    if (activeTab !== 'libre' || !latestNpcMsg) return;
    if (latestNpcMsg.id === lastSpokenFreeIdRef.current) return;
    lastSpokenFreeIdRef.current = latestNpcMsg.id;
    if (isYann && latestNpcMsg.sender === 'yann') {
      soundEngine.playCharacterMotif('yann', yann.mood === 'hostile' ? 'ominous' : 'calm');
    } else if (isKatell && latestNpcMsg.sender === 'katell') {
      soundEngine.playCharacterMotif('katell', katellMood === 'ominous' ? 'ominous' : 'calm');
    }
  }, [activeTab, latestNpcMsg, isYann, isKatell, yann.mood, katellMood]);

  useEffect(() => {
    if (historyOpen) {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeHistory, dialogueBusy, historyOpen]);

  if (!isYann && !isKatell) return null;

  const hasCompasAmers = relics.includes('compas_amers');
  const yannMoodMeta = MOOD_META[yann.mood];
  const katellMoodMeta = KATELL_MOOD_META[katellMood];
  const trustPct = Math.round(((yann.trust + 100) / 200) * 100);
  const revealedSecretsCount = yann.secrets.filter((s) => s.status === 'revealed').length;

  const handleSelectTreeOption = (opt: YannDialogueOption | KatellDialogueOption) => {
    soundEngine.playUiClick();
    if (isYann) {
      selectYannChoice(opt.id);
    } else if (isKatell) {
      selectKatellChoice(opt.id);
    }
  };

  const handleResolveTreeQte = (result: TensionResult) => {
    completeDialogueQte(result.success);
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

  const handleResolveFreeTension = (result: TensionResult) => {
    const pending = useGameStore.getState().pendingTensionChoice;
    setPendingTensionChoice(null);
    if (pending) {
      void sendToYann({ playerText: pending.playerText, tensionResult: result });
    }
  };

  const currentNode = isKatell ? activeKatellNode : activeYannNode;
  const activeTreeOptions: ReadonlyArray<YannDialogueOption | KatellDialogueOption> =
    currentNode.options;

  const activeTreeQte =
    pendingDialogueQte &&
    ((isYann && pendingDialogueQte.npc === 'yann') ||
      (isKatell && pendingDialogueQte.npc === 'katell'))
      ? pendingDialogueQte
      : null;

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between p-3 md:p-4 select-none">
      {/* Subtle bottom atmospheric gradient only — upper ~56% stays completely open to the live 3D NPC Dialogue Camera */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 h-[46%] -z-10 bg-gradient-to-t from-[#06080a]/95 via-[#07090b]/70 to-transparent" />

      {/* TOP BAR: Compact Dark-Iron NPC Status Strip (Left) + Mode Tabs & Leave Action (Right) */}
      <div className="flex items-start justify-between gap-3">
        {isKatell ? (
          <div className="pointer-events-auto bd-panel px-3.5 py-2.5 max-w-[395px] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-serif text-sm font-bold text-[#e6dcc8] leading-tight">
                  Katell la Guérisseuse
                </h2>
                <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60">
                  Hameau de Ker-Ys · Herboriste · {katellContext.sealsCount}/3 Sceaux
                </div>
              </div>
              <span
                className={`px-2 py-0.5 text-[10px] font-sans font-semibold border shrink-0 ${katellMoodMeta.colorClass}`}
              >
                {katellMoodMeta.label}
              </span>
            </div>

            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  restAtSanctuary('katell');
                }}
                className="bd-button w-full px-3 py-1.5 bg-[#1b150c]/90 hover:bg-[#2a2011] border-[#c89b4b]/60 text-[#e6c47c] text-[11px] font-sans font-semibold flex items-center justify-center gap-1.5"
              >
                <Heart className="w-3.5 h-3.5 text-[#c89b4b]" />
                <span>
                  Boire la tisane (100% PV &amp; ≥1 Cidre · {Math.round(hp)}/{maxHp} PV)
                </span>
              </button>

              <button
                type="button"
                disabled={Boolean(activeTreeQte)}
                onClick={() => {
                  soundEngine.playUiClick();
                  closeDialogue();
                  openSanctuaryCraft('katell');
                }}
                className="bd-button w-full px-3 py-1.5 bg-[#0e2226]/90 hover:bg-[#143036] border-[#5ccbc2]/60 text-[#9cf2ea] text-[11px] font-sans font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45"
              >
                <Hammer className="w-3.5 h-3.5 text-[#5ccbc2]" />
                <span>Atelier &amp; Brassage (Forge Runique &amp; Élixirs)</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="pointer-events-auto bd-panel px-3.5 py-2.5 max-w-[360px] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-serif text-sm font-bold text-[#e6dcc8] leading-tight">
                  Yann le Veilleur
                </h2>
                <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60">
                  Chapelle de Crozon · {yannContext.sealsCount}/3 Sceaux
                </div>
              </div>
              <span
                className={`px-2 py-0.5 text-[10px] font-sans font-semibold border shrink-0 ${yannMoodMeta.colorClass}`}
              >
                {yannMoodMeta.label}
              </span>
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
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
          {isYann && openSeaUnlocked && (
            <span className="px-2.5 py-1.5 text-[10.5px] font-sans font-semibold bg-[#0e2326]/90 border border-[#5ccbc2]/50 text-[#7de0d8] shadow-[0_3px_10px_rgba(0,0,0,0.8)]">
              Passe du Large ouverte
            </span>
          )}

          {activeTab === 'libre' && (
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
          )}

          <button
            type="button"
            disabled={Boolean(activeTreeQte || pendingTensionChoice)}
            onClick={() => {
              soundEngine.playUiClick();
              closeDialogue();
            }}
            className="bd-button px-3 py-1.5 bg-[#12171b]/90 hover:bg-[#22292f] text-[#e6dcc8] text-[11px] font-sans uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-45"
          >
            <LogOut className="w-3.5 h-3.5 text-[#c89b4b]" />
            <span>[{glyph('cancel')}] Prendre congé</span>
          </button>
        </div>
      </div>

      {/* BOTTOM DOCKED CINEMATIC RPG DIALOGUE PANEL */}
      <div className="pointer-events-auto w-full max-w-4xl mx-auto space-y-2">
        {/* Optional Expandable Transcript Drawer (Parole libre tab) */}
        {activeTab === 'libre' && historyOpen && (
          <div className="bd-panel max-h-[180px] overflow-y-auto px-4 py-3 space-y-2">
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

        {/* Main Sleek RPG Dialogue Panel */}
        <div className="bd-panel-parchment px-4 py-3 space-y-2.5 border-[#c89b4b]/50">
          {/* Speaker Header + Entretien / Parole libre Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-parchment/15">
            <div className="flex items-center flex-wrap gap-2">
              <span className="font-serif text-xs font-extrabold uppercase tracking-[0.2em] text-[#c89b4b]">
                {activeTab === 'entretien'
                  ? currentNode.speaker
                  : isKatell
                  ? 'Katell la Guérisseuse'
                  : 'Yann le Veilleur'}
              </span>
              {activeTab === 'entretien' && (
                <span className="px-2 py-0.5 bg-[#0e1214]/90 border border-[#c89b4b]/35 text-[10px] font-sans text-[#dfd6c3]/85">
                  {currentNode.title}
                </span>
              )}
              {hasCompasAmers && (
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 bg-[#0e2024]/90 border border-[#5ccbc2]/40 text-[10px] font-sans text-[#7de0d8]">
                  <Compass className="w-3 h-3" />
                  Sang-Froid +25%
                </span>
              )}
            </div>

            {/* Mode Switcher: Primary Crafted Entretien vs Secondary Parole libre */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={Boolean(activeTreeQte || pendingTensionChoice)}
                onClick={() => {
                  soundEngine.playUiClick();
                  setActiveTab('entretien');
                }}
                className={`bd-button px-2.5 py-1 text-[10px] font-sans font-bold uppercase tracking-wider flex items-center gap-1 transition-colors ${
                  activeTab === 'entretien'
                    ? 'bg-[#c89b4b] text-[#090c0e] border-[#f0d388]'
                    : 'bg-[#0e1316]/90 hover:bg-[#192126] text-[#d6ccb8]/75 border-[#323a3e]'
                }`}
              >
                <BookOpen className="w-3 h-3" />
                <span>Entretien</span>
              </button>
              <button
                type="button"
                disabled={Boolean(activeTreeQte || pendingTensionChoice)}
                onClick={() => {
                  soundEngine.playUiClick();
                  setActiveTab('libre');
                }}
                className={`bd-button px-2.5 py-1 text-[10px] font-sans font-bold uppercase tracking-wider flex items-center gap-1 transition-colors ${
                  activeTab === 'libre'
                    ? 'bg-[#5ccbc2] text-[#090c0e] border-[#9ce3dc]'
                    : 'bg-[#0e1316]/90 hover:bg-[#192126] text-[#d6ccb8]/75 border-[#323a3e]'
                }`}
              >
                <MessageSquare className="w-3 h-3" />
                <span>Parole libre</span>
                <span className="hidden sm:inline-flex items-center gap-0.5 opacity-80">
                  · {llmMode === 'hybrid' ? 'Gemini' : 'Local'}
                </span>
              </button>
            </div>
          </div>

          {/* PRIMARY VIEW: CRAFTED BRANCHING RPG DIALOGUE TREE ("Entretien") */}
          {activeTab === 'entretien' && (
            <>
              <p className="font-body text-[15px] md:text-base leading-snug text-[#ece3d0]">
                {'«\u00a0'}
                {currentNode.text}
                {'\u00a0»'}
              </p>

              <div className="pt-2 border-t border-parchment/15">
                {activeTreeQte ? (
                  <SangFroidQte
                    label={activeTreeQte.playerLine || activeTreeQte.label}
                    intent={activeTreeQte.intent}
                    difficulty={activeTreeQte.difficulty}
                    onResolve={handleResolveTreeQte}
                    onCancel={cancelDialogueQte}
                  />
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {activeTreeOptions.map((opt) => {
                      const isClose = opt.nextNodeId === 'CLOSE';
                      const hasSangFroid = Boolean(opt.sangFroid);
                      const classTagName = opt.classTag
                        ? CHARACTER_CLASSES[opt.classTag].name
                        : null;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectTreeOption(opt)}
                          className={`bd-button text-left px-3 py-1.5 text-xs md:text-[13px] leading-snug transition-colors space-y-0.5 ${getOptionToneClass(
                            opt.tone,
                            isClose,
                            hasSangFroid
                          )}`}
                        >
                          {(opt.sangFroid || classTagName || opt.tag) && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[9.5px] font-sans font-bold uppercase tracking-wider">
                              {opt.sangFroid && (
                                <span className="inline-flex items-center gap-1 text-[#e6c47c]">
                                  <Flame className="w-3 h-3 text-[#c89b4b]" />
                                  [{opt.sangFroid.badge}]
                                </span>
                              )}
                              {classTagName && (
                                <span className="inline-flex items-center gap-1 text-[#7de0d8]">
                                  <Shield className="w-2.5 h-2.5" />
                                  [{classTagName}]
                                </span>
                              )}
                              {opt.tag && !opt.sangFroid && (
                                <span className="text-[#c89b4b]/90">[{opt.tag}]</span>
                              )}
                            </div>
                          )}
                          <div className="block">{opt.label}</div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* SECONDARY VIEW: OPTIONAL GEMINI / LOCAL FREE-TEXT CHAT ("Parole libre") */}
          {activeTab === 'libre' && (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[10px] font-sans text-parchment/60">
                  <span>
                    Conversation libre en français (mots-clés locaux ou Gemini 2.0 Flash)
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 font-semibold uppercase border ${
                      llmMode === 'hybrid'
                        ? 'bg-[#0e2326]/90 text-[#5ccbc2] border-[#5ccbc2]/45'
                        : 'bg-[#121619]/90 text-[#c89b4b] border-[#c89b4b]/40'
                    }`}
                  >
                    <Cpu className="w-2.5 h-2.5" />
                    {llmMode === 'hybrid' ? 'Gemini Live' : 'Cerveau Local'}
                  </span>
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

              <div className="pt-2 border-t border-parchment/15">
                {isYann && pendingTensionChoice ? (
                  <SangFroidQte
                    label={pendingTensionChoice.label}
                    intent={pendingTensionChoice.intent}
                    difficulty={pendingTensionChoice.difficulty}
                    onResolve={handleResolveFreeTension}
                    onCancel={() => setPendingTensionChoice(null)}
                  />
                ) : (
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
                    {isYann && (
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
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
