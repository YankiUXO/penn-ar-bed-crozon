import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Hammer,
  Heart,
  LogOut,
  Sparkles,
} from 'lucide-react';
import {
  buildHermitDialogueContext,
  HermitDialogueAction,
  HermitDialogueOption,
  HermitNodeId,
} from '../config/hermitDialogue';
import { soundEngine } from '../engine/audio/soundEngine';
import { useInputPrompts } from '../engine/input/inputManager';
import { useGameStore } from '../state/gameStore';

export const HermitDialogueModal: React.FC = () => {
  const activeNpc = useGameStore((s) => s.activeNpc);
  const classId = useGameStore((s) => s.classId);
  const relics = useGameStore((s) => s.relics);
  const penHirCleared = useGameStore((s) => s.penHirCleared);
  const yeunElezCleared = useGameStore((s) => s.yeunElezCleared);
  const rochRuzCleared = useGameStore((s) => s.rochRuzCleared);
  const bossDefeated = useGameStore((s) => s.bossDefeated);
  const braspartsBellRung = useGameStore((s) => s.braspartsBellRung);
  const hermitMet = useGameStore((s) => s.hermitMet);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const closeDialogue = useGameStore((s) => s.closeDialogue);
  const openSanctuaryCraft = useGameStore((s) => s.openSanctuaryCraft);

  const [currentNodeId, setCurrentNodeId] = useState<HermitNodeId>('root');
  const [healedThisVisit, setHealedThisVisit] = useState(false);
  const { glyph } = useInputPrompts();

  useEffect(() => {
    setCurrentNodeId('root');
    setHealedThisVisit(false);
  }, [activeNpc]);

  useEffect(() => {
    if (activeNpc !== 'ronan') return;
    soundEngine.playCharacterMotif('ronan', braspartsBellRung ? 'intense' : 'calm');
  }, [activeNpc, currentNodeId, braspartsBellRung]);

  const context = useMemo(
    () =>
      buildHermitDialogueContext({
        classId,
        relics,
        penHirCleared,
        yeunElezCleared,
        rochRuzCleared,
        bossDefeated,
        braspartsBellRung,
        hermitMet,
      }),
    [
      classId,
      relics,
      penHirCleared,
      yeunElezCleared,
      rochRuzCleared,
      bossDefeated,
      braspartsBellRung,
      hermitMet,
    ]
  );

  if (activeNpc !== 'ronan') return null;

  const node = context.nodes[currentNodeId] ?? context.nodes.root;
  const bellReady = context.sealsCount >= 3 && !braspartsBellRung;

  const grantSanctuaryBlessing = () => {
    if (healedThisVisit) return;
    const store = useGameStore.getState();
    soundEngine.playUiClick();
    store.restAtSanctuary('ronan');
    setHealedThisVisit(true);
  };

  const executeAction = (action?: HermitDialogueAction) => {
    if (!action) return;
    const store = useGameStore.getState();

    if (
      action.acceptBraspartsQuest &&
      !store.acceptedBounties.includes('quest_brasparts')
    ) {
      store.acceptBounty('quest_brasparts');
    }

    if (action.addLogbookNote) {
      const note = action.addLogbookNote;
      if (!store.logbook.some((e) => e.id === note.id)) {
        store.addLogbookEntry({
          id: note.id,
          title: note.title,
          summary: note.summary,
          category: note.category ?? 'exploration',
          artImage: `${import.meta.env.BASE_URL}art/cliff-menhir.webp`,
        });
      }
    }

    if (action.healBlessing) {
      grantSanctuaryBlessing();
    }
  };

  const handleSelectOption = (option: HermitDialogueOption) => {
    soundEngine.playUiClick();
    executeAction(option.action);

    if (option.nextNodeId === 'CLOSE') {
      closeDialogue();
      return;
    }

    const nextNode = context.nodes[option.nextNodeId];
    if (nextNode?.action) {
      executeAction(nextNode.action);
    }
    setCurrentNodeId(option.nextNodeId);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between p-3 md:p-4 select-none">
      {/* Subtle bottom atmospheric gradient only — upper ~56% stays completely open to Frère Ronan 3D camera */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 h-[44%] -z-10 bg-gradient-to-t from-[#06080a]/95 via-[#07090b]/70 to-transparent" />

      {/* TOP BAR: Compact Dark-Iron Badge (Left) + Leave Action (Right) */}
      <div className="flex items-start justify-between gap-3">
        <div className="pointer-events-auto bd-panel px-3.5 py-2.5 max-w-[395px] space-y-2">
          <div className="flex items-start justify-between gap-2.5">
            <div>
              <h2 className="font-serif text-sm font-bold text-[#e6dcc8] leading-tight">
                Frère Ronan
              </h2>
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60">
                Mont Saint-Michel de Brasparts · Ermite des Cimes
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-sans font-bold border shrink-0 ${
                braspartsBellRung
                  ? 'bg-[#0e2326]/90 border-[#5ccbc2]/55 text-[#7de0d8]'
                  : bellReady
                  ? 'bg-[#2b200d]/95 border-[#e6c47c] text-[#f2d68d] animate-pulse'
                  : 'bg-[#1a150e]/90 border-[#c89b4b]/55 text-[#e6c47c]'
              }`}
            >
              <Bell className="w-3 h-3" />
              <span className="tabular-nums">{context.sealsCount}/3 Sceaux brisés</span>
            </span>
          </div>

          <div className="space-y-1.5">
            <button
              type="button"
              disabled={healedThisVisit}
              onClick={grantSanctuaryBlessing}
              className={`bd-button w-full px-3 py-1.5 text-[11px] font-sans font-semibold flex items-center justify-center gap-1.5 ${
                healedThisVisit
                  ? 'bg-[#121618]/80 border-[#384044] text-parchment/55 cursor-default'
                  : 'bg-[#1b150c]/90 hover:bg-[#2a2011] border-[#c89b4b]/60 text-[#e6c47c]'
              }`}
            >
              {healedThisVisit ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#5ccbc2]" />
                  <span>Bénédiction reçue ({Math.round(hp)}/{maxHp} PV)</span>
                </>
              ) : (
                <>
                  <Heart className="w-3.5 h-3.5 text-[#c89b4b]" />
                  <span>
                    Bénédiction du Sanctuaire (100% PV &amp; ≥1 Cidre · {Math.round(hp)}/{maxHp} PV)
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                closeDialogue();
                openSanctuaryCraft('ronan');
              }}
              className="bd-button w-full px-3 py-1.5 bg-[#0e2226]/90 hover:bg-[#143036] border-[#5ccbc2]/60 text-[#9cf2ea] text-[11px] font-sans font-semibold flex items-center justify-center gap-1.5"
            >
              <Hammer className="w-3.5 h-3.5 text-[#5ccbc2]" />
              <span>Atelier &amp; Brassage (Forge Runique &amp; Élixirs)</span>
            </button>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          {bellReady && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#2b200d]/95 border border-[#e6c47c] text-[10.5px] font-sans font-bold text-[#f2d68d] animate-pulse">
              <Sparkles className="w-3.5 h-3.5" />
              Cloche prête à sonner
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              closeDialogue();
            }}
            className="bd-button px-3 py-1.5 bg-[#12171b]/90 hover:bg-[#22292f] text-[#e6dcc8] text-[11px] font-sans uppercase tracking-wider flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5 text-[#c89b4b]" />
            <span>[{glyph('cancel')}] Prendre congé</span>
          </button>
        </div>
      </div>

      {/* BOTTOM-DOCKED SCRIPTED BRETON DIALOGUE PANEL */}
      <div className="pointer-events-auto w-full max-w-4xl mx-auto">
        <div className="bd-panel-parchment px-4 py-3 space-y-2.5 border-[#c89b4b]/50">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-serif text-xs font-extrabold uppercase tracking-[0.2em] text-[#c89b4b]">
                {node.speaker}
              </span>
              <span className="px-2 py-0.5 bg-[#0e1214]/90 border border-[#c89b4b]/35 text-[10px] font-sans text-[#dfd6c3]/85">
                {node.title}
              </span>
            </div>
            {braspartsBellRung && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#0e2326]/90 border border-[#5ccbc2]/50 text-[10px] font-sans text-[#7de0d8]">
                <Bell className="w-3 h-3" />
                Glas de Brasparts sonné
              </span>
            )}
          </div>

          <p className="font-body text-[15px] md:text-base leading-snug text-[#ece3d0]">
            {'«\u00a0'}
            {node.text}
            {'\u00a0»'}
          </p>

          <div className="pt-2 border-t border-parchment/15 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {node.options.map((opt) => {
              const isSealsReadyOpt = opt.id === 'opt_seals' && bellReady;
              const isBlessingOpt = opt.action?.healBlessing && !healedThisVisit;
              const isLeaveOpt = opt.nextNodeId === 'CLOSE';
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectOption(opt)}
                  className={`bd-button text-left px-3 py-1.5 text-xs md:text-[13px] leading-snug transition-colors ${
                    isSealsReadyOpt
                      ? 'bg-[#2a200e]/95 hover:bg-[#382b13] border-[#e6c47c] text-[#f5dda0]'
                      : isBlessingOpt
                      ? 'bg-[#1f180e]/90 hover:bg-[#2d2315] border-[#c89b4b]/55 text-[#ece3d0]'
                      : isLeaveOpt
                      ? 'bg-[#0c1013]/90 hover:bg-[#171d22] border-[#3d464a] text-[#cfc6b4]'
                      : 'bg-[#101518]/90 hover:bg-[#1a2227] border-[#343d42] text-[#dfd6c3]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
