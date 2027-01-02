import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  Award,
  BookOpen,
  CheckCircle2,
  Coins,
  Compass,
  Crown,
  Eye,
  Flame,
  FlaskConical,
  Hammer,
  MessageSquareQuote,
  ScrollText,
  Shield,
  Skull,
  Sparkles,
  Store,
  Swords,
  UtensilsCrossed,
  Waves,
  Wrench,
  X,
} from 'lucide-react';
import {
  NPC_PROFILES,
  type NpcMood,
  type NpcServiceId,
  type RoastAngle,
  type RoastDuelStamp,
} from '../config/npcProfiles';
import {
  QUEST_CATEGORY_LABELS_FR,
  QUEST_LIST,
} from '../config/quests';
import {
  type ComebackCardDef,
  getEquippedComebackCards,
} from '../config/roastDeck';
import { soundEngine } from '../engine/audio/soundEngine';
import {
  subscribeGamepadButtons,
  useInputPrompts,
} from '../engine/input/inputManager';
import { useGameStore } from '../state/gameStore';
import { SangFroidQte } from './SangFroidQte';

type ModalTab = 'duel' | 'entretien';

const ANGLE_META: Record<RoastAngle, { label: string; colorClass: string; icon: React.ReactNode }> = {
  orgueil: {
    label: 'Orgueil',
    colorClass: 'bg-[#2a1f0e] border-[#d4a34a]/70 text-[#f3d188]',
    icon: <Crown className="w-3 h-3" />,
  },
  mer: {
    label: 'Mer',
    colorClass: 'bg-[#0e2228] border-[#5ccbc2]/70 text-[#9ce3dc]',
    icon: <Waves className="w-3 h-3" />,
  },
  superstition: {
    label: 'Superstition',
    colorClass: 'bg-[#1e1529] border-[#a78bfa]/70 text-[#d8b4fe]',
    icon: <Eye className="w-3 h-3" />,
  },
  radinerie: {
    label: 'Radinerie',
    colorClass: 'bg-[#241c0d] border-[#c9a645]/70 text-[#ecd47e]',
    icon: <Coins className="w-3 h-3" />,
  },
  courage: {
    label: 'Courage',
    colorClass: 'bg-[#2b1416] border-[#e06666]/70 text-[#fca5a5]',
    icon: <Shield className="w-3 h-3" />,
  },
};

const MOOD_META: Record<NpcMood, { label: string; borderClass: string; badgeClass: string }> = {
  trusting: {
    label: 'Confiant',
    borderClass: 'border-[#e6c47c] shadow-[0_0_20px_rgba(230,196,124,0.3)]',
    badgeClass: 'bg-[#241c0d] border-[#e6c47c]/70 text-[#f3d48c]',
  },
  amused: {
    label: 'Amusé',
    borderClass: 'border-[#c89b4b] shadow-[0_0_16px_rgba(200,155,75,0.22)]',
    badgeClass: 'bg-[#1f1a0f] border-[#c89b4b]/65 text-[#e8c982]',
  },
  stunned: {
    label: 'Sonné',
    borderClass: 'border-[#5ccbc2] shadow-[0_0_18px_rgba(92,203,194,0.28)]',
    badgeClass: 'bg-[#0e2326] border-[#5ccbc2]/70 text-[#9ce3dc]',
  },
  wary: {
    label: 'Méfiant',
    borderClass: 'border-[#64748b]',
    badgeClass: 'bg-[#141a21] border-[#64748b]/70 text-[#cbd5e1]',
  },
  smug: {
    label: 'Goguenard',
    borderClass: 'border-[#8d745a]',
    badgeClass: 'bg-[#1f1a15] border-[#8d745a]/75 text-[#d9c3aa]',
  },
  furious: {
    label: 'Furieux',
    borderClass: 'border-[#c94a4a] shadow-[0_0_18px_rgba(201,74,74,0.3)]',
    badgeClass: 'bg-[#2e1214] border-[#dc5c5c]/75 text-[#fca5a5]',
  },
};

const STAMP_META: Record<RoastDuelStamp, { label: string; className: string }> = {
  touche: {
    label: 'TOUCHÉ !',
    className:
      'bg-[#2b1d08] border-[#f2c86e] text-[#ffd97d] shadow-[0_0_20px_rgba(242,200,110,0.45)] -rotate-6',
  },
  parade: {
    label: 'PARADE SÈCHE !',
    className:
      'bg-[#0e2428] border-[#5ccbc2] text-[#98f5eb] shadow-[0_0_16px_rgba(92,203,194,0.35)] -rotate-3',
  },
  nul: {
    label: 'COUP NUL',
    className: 'bg-[#1b1f22] border-[#78848a] text-[#cbd5e1] rotate-2',
  },
  bide: {
    label: 'BIDE !',
    className:
      'bg-[#331114] border-[#e05252] text-[#fca5a5] shadow-[0_0_18px_rgba(224,82,82,0.4)] rotate-6',
  },
};

const SERVICE_META: Record<NpcServiceId, { label: string; icon: React.ReactNode; priced?: boolean }> = {
  sanctuary: { label: 'Sanctuaire & Repos', icon: <Flame className="w-3.5 h-3.5 text-[#f2a93b]" /> },
  brew: { label: 'Brassage', icon: <FlaskConical className="w-3.5 h-3.5 text-[#e6c47c]" />, priced: true },
  forge: { label: 'Forge Runique', icon: <Hammer className="w-3.5 h-3.5 text-[#5ccbc2]" />, priced: true },
  boat_upgrade: { label: 'Chantier Naval', icon: <Anchor className="w-3.5 h-3.5 text-[#7de0d8]" />, priced: true },
  repair: { label: 'Réparer Coque', icon: <Wrench className="w-3.5 h-3.5 text-[#cfa034]" />, priced: true },
  contracts: { label: 'Contrats', icon: <ScrollText className="w-3.5 h-3.5 text-[#e6c47c]" /> },
  chart: { label: 'Portulan', icon: <Compass className="w-3.5 h-3.5 text-[#7de0d8]" /> },
  rumors: { label: 'Potins', icon: <MessageSquareQuote className="w-3.5 h-3.5 text-[#a78bfa]" /> },
};

function getNpcCrowdLocation(npcId: string, fallbackZoneId: string, fallbackLabel: string): string {
  switch (npcId) {
    case 'yann':
    case 'gwenola':
      return 'Îlot de la Chapelle';
    case 'gwenole':
    case 'loic':
      return "Taverne L'Ancre d'Ys";
    case 'erwan':
      return 'Forge de Ker-Ys';
    case 'katell':
      return 'Foyer de Ker-Ys';
    case 'rozenn':
    case 'corentin':
    case 'soazig':
      return 'Quai de Ker-Ys';
    case 'malo':
    case 'nolwenn':
      return 'Camp de Pen-Hir';
    default:
      return fallbackLabel || (fallbackZoneId === 'pen_hir' ? 'Camp de Pen-Hir' : 'Quai de Ker-Ys');
  }
}

function stripOuterQuotes(raw: string): string {
  return raw
    .trim()
    .replace(/^[«"'“\s]+/, '')
    .replace(/[»"'”\s]+$/, '')
    .trim();
}

export const NpcDialogueModal: React.FC = () => {
  const activeNpcId = useGameStore((s) => s.activeNpcId);
  const classId = useGameStore((s) => s.classId);
  const npcs = useGameStore((s) => s.npcs);
  const collectedComebackIds = useGameStore((s) => s.collectedComebackIds);
  const expeditionCycle = useGameStore((s) => s.expeditionCycle);
  const roastDuel = useGameStore((s) => s.roastDuel);
  const quests = useGameStore((s) => s.quests);
  const pinnedQuestId = useGameStore((s) => s.pinnedQuestId);

  const closeNpcDialogue = useGameStore((s) => s.closeNpcDialogue);
  const startRoastDuel = useGameStore((s) => s.startRoastDuel);
  const triggerPanacheCheck = useGameStore((s) => s.triggerPanacheCheck);
  const applyPanacheResult = useGameStore((s) => s.applyPanacheResult);
  const submitRoastCard = useGameStore((s) => s.submitRoastCard);
  const finishRoastDuel = useGameStore((s) => s.finishRoastDuel);
  const openSanctuaryCraft = useGameStore((s) => s.openSanctuaryCraft);
  const openInventoryShop = useGameStore((s) => s.openInventoryShop);
  const repairBoatHull = useGameStore((s) => s.repairBoatHull);
  const toggleBountyBoard = useGameStore((s) => s.toggleBountyBoard);
  const toggleWorldMap = useGameStore((s) => s.toggleWorldMap);
  const toggleCodex = useGameStore((s) => s.toggleCodex);
  const toggleQuestJournal = useGameStore((s) => s.toggleQuestJournal);
  const startQuest = useGameStore((s) => s.startQuest);
  const pinQuest = useGameStore((s) => s.pinQuest);

  const { glyph, isGamepad } = useInputPrompts();

  const [activeTab, setActiveTab] = useState<ModalTab>('entretien');
  const [focusedCardIdx, setFocusedCardIdx] = useState(0);

  const profile = activeNpcId ? NPC_PROFILES[activeNpcId] : null;
  const npcState = activeNpcId ? npcs[activeNpcId] : null;

  useEffect(() => {
    if (!activeNpcId) return;
    if (roastDuel.active && roastDuel.npcId === activeNpcId) {
      setActiveTab('duel');
    } else {
      setActiveTab('entretien');
    }
    setFocusedCardIdx(0);
  }, [activeNpcId, roastDuel.active, roastDuel.npcId]);

  const baseUrl = import.meta.env.BASE_URL || './';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;

  const duelActiveForNpc = Boolean(
    activeNpcId && roastDuel.active && roastDuel.npcId === activeNpcId
  );

  const improvisedCard = useMemo<ComebackCardDef | null>(() => {
    const imp = npcState?.cachedAiImprovisedCard;
    if (!imp) return null;
    return {
      id: 'ai_improvised',
      title: imp.title,
      line: imp.line,
      angles: imp.angles,
      weakSpotTags: imp.weakSpotTag ? [imp.weakSpotTag] : [],
      crowdCheer: '« Quelle improvisation de comptoir ! »',
      crowdGroan: '« Un peu hasardeux pour un impromptu… »',
    };
  }, [npcState?.cachedAiImprovisedCard]);

  const equippedCards = useMemo(() => {
    if (!profile) return [];
    const extras = improvisedCard ? [improvisedCard] : [];
    return getEquippedComebackCards(collectedComebackIds, profile, extras, 4);
  }, [collectedComebackIds, improvisedCard, profile]);

  const npcLinkedQuests = useMemo(() => {
    if (!activeNpcId) return [];
    return QUEST_LIST.filter((def) => {
      if (def.giverNpcId !== activeNpcId) return false;
      const runtime = quests[def.id];
      if (!runtime) return false;
      return (
        runtime.status === 'available' ||
        runtime.status === 'active' ||
        runtime.status === 'completed'
      );
    }).map((def) => ({ def, runtime: quests[def.id] }));
  }, [activeNpcId, quests]);

  const availableQuestCount = npcLinkedQuests.filter(
    (q) => q.runtime.status === 'available'
  ).length;

  const handlePlayCard = useCallback(
    (card: ComebackCardDef) => {
      if (!duelActiveForNpc || roastDuel.result || roastDuel.panachePending) return;
      submitRoastCard(card.id);
      const next = useGameStore.getState().roastDuel;
      if (next.lastStamp === 'touche' || next.lastStamp === 'parade') {
        soundEngine.playRoastImpact(next.lastStamp);
      } else {
        soundEngine.playRoastImpact('bide');
      }
      setFocusedCardIdx(0);
    },
    [duelActiveForNpc, roastDuel.panachePending, roastDuel.result, submitRoastCard]
  );

  const handleClose = useCallback(() => {
    if (roastDuel.panachePending) return;
    soundEngine.playUiClick();
    closeNpcDialogue();
  }, [closeNpcDialogue, roastDuel.panachePending]);

  const handleService = useCallback(
    (serviceId: NpcServiceId) => {
      if (!activeNpcId) return;
      soundEngine.playUiClick();
      if (serviceId === 'sanctuary' || serviceId === 'brew') {
        closeNpcDialogue();
        openSanctuaryCraft(
          activeNpcId === 'ronan' ? 'ronan' : activeNpcId === 'gwenole' ? 'tavern' : 'katell',
          serviceId === 'brew' ? 'alchemy' : 'inn'
        );
      } else if (serviceId === 'forge') {
        closeNpcDialogue();
        openSanctuaryCraft('erwan', 'forge');
      } else if (serviceId === 'boat_upgrade') {
        closeNpcDialogue();
        openSanctuaryCraft('corentin', 'shipyard');
      } else if (serviceId === 'repair') {
        repairBoatHull(false);
      } else if (serviceId === 'contracts') {
        closeNpcDialogue();
        toggleBountyBoard(true);
      } else if (serviceId === 'chart') {
        closeNpcDialogue();
        toggleWorldMap(true);
      } else if (serviceId === 'rumors') {
        setActiveTab('entretien');
      }
    },
    [
      activeNpcId,
      closeNpcDialogue,
      openSanctuaryCraft,
      repairBoatHull,
      toggleBountyBoard,
      toggleWorldMap,
    ]
  );

  // Keyboard bindings (Esc, 1-4 cards, P panache, Enter finish)
  useEffect(() => {
    if (!activeNpcId) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const state = useGameStore.getState();
      if (
        !state.activeNpcId ||
        state.settingsOpen ||
        state.sanctuaryCraftOpen ||
        state.worldMapOpen ||
        state.bountyBoardOpen ||
        state.characterSheetOpen ||
        state.inventoryShopOpen ||
        state.questJournalOpen ||
        state.codexOpen ||
        state.roastDuel.panachePending
      ) {
        return;
      }

      if (e.code === 'Escape') {
        e.preventDefault();
        handleClose();
        return;
      }

      if (duelActiveForNpc && activeTab === 'duel') {
        if (roastDuel.result && (e.code === 'Enter' || e.code === 'Space')) {
          e.preventDefault();
          soundEngine.playUiClick();
          finishRoastDuel();
          return;
        }
        if (!roastDuel.result) {
          if (e.code === 'KeyP' && !roastDuel.panacheUsed) {
            e.preventDefault();
            soundEngine.playUiClick();
            triggerPanacheCheck();
            return;
          }
          const digit =
            e.code === 'Digit1'
              ? 0
              : e.code === 'Digit2'
                ? 1
                : e.code === 'Digit3'
                  ? 2
                  : e.code === 'Digit4'
                    ? 3
                    : -1;
          if (digit >= 0 && equippedCards[digit]) {
            e.preventDefault();
            handlePlayCard(equippedCards[digit]);
          } else if (e.code === 'ArrowDown' || e.code === 'ArrowRight') {
            e.preventDefault();
            setFocusedCardIdx((prev) => (prev + 1) % Math.max(1, equippedCards.length));
          } else if (e.code === 'ArrowUp' || e.code === 'ArrowLeft') {
            e.preventDefault();
            setFocusedCardIdx(
              (prev) => (prev - 1 + Math.max(1, equippedCards.length)) % Math.max(1, equippedCards.length)
            );
          } else if (e.code === 'Enter' && equippedCards[focusedCardIdx]) {
            e.preventDefault();
            handlePlayCard(equippedCards[focusedCardIdx]);
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeNpcId,
    activeTab,
    duelActiveForNpc,
    equippedCards,
    finishRoastDuel,
    focusedCardIdx,
    handleClose,
    handlePlayCard,
    roastDuel.result,
    roastDuel.panacheUsed,
    triggerPanacheCheck,
  ]);

  // Gamepad navigation (D-Pad / A / B / X panache / LB-RB tabs)
  useEffect(() => {
    if (!activeNpcId) return;

    return subscribeGamepadButtons((button) => {
      const state = useGameStore.getState();
      if (
        !state.activeNpcId ||
        state.settingsOpen ||
        state.sanctuaryCraftOpen ||
        state.worldMapOpen ||
        state.bountyBoardOpen ||
        state.characterSheetOpen ||
        state.inventoryShopOpen ||
        state.questJournalOpen ||
        state.codexOpen ||
        state.roastDuel.panachePending
      ) {
        return;
      }

      if (button === 'B') {
        handleClose();
        return;
      }
      if (button === 'LB' || button === 'RB') {
        soundEngine.playUiClick();
        setActiveTab((prev) => (prev === 'duel' ? 'entretien' : 'duel'));
        return;
      }

      if (duelActiveForNpc && activeTab === 'duel') {
        if (roastDuel.result && button === 'A') {
          soundEngine.playUiClick();
          finishRoastDuel();
          return;
        }
        if (!roastDuel.result) {
          if (button === 'X' && !roastDuel.panacheUsed) {
            soundEngine.playUiClick();
            triggerPanacheCheck();
            return;
          }
          if (button === 'DPAD_DOWN' || button === 'DPAD_RIGHT') {
            soundEngine.playUiClick();
            setFocusedCardIdx((prev) => (prev + 1) % Math.max(1, equippedCards.length));
          } else if (button === 'DPAD_UP' || button === 'DPAD_LEFT') {
            soundEngine.playUiClick();
            setFocusedCardIdx(
              (prev) => (prev - 1 + Math.max(1, equippedCards.length)) % Math.max(1, equippedCards.length)
            );
          } else if (button === 'A' && equippedCards[focusedCardIdx]) {
            handlePlayCard(equippedCards[focusedCardIdx]);
          }
        }
      }
    });
  }, [
    activeNpcId,
    activeTab,
    duelActiveForNpc,
    equippedCards,
    finishRoastDuel,
    focusedCardIdx,
    handleClose,
    handlePlayCard,
    roastDuel.panacheUsed,
    roastDuel.result,
    triggerPanacheCheck,
  ]);

  if (!activeNpcId || !profile || !npcState) return null;

  const moodMeta = MOOD_META[npcState.mood];
  const priceModPct = Math.round((npcState.activePriceMod - 1) * 100);
  const canDuelThisCycle = npcState.lastDuelCycle !== expeditionCycle;
  const tierLabel =
    profile.tier === 'master'
      ? 'Maître du Port'
      : profile.tier === 'sanctuary'
        ? 'Sanctuaire'
        : 'Habitué du Quai';
  const portraitUrl = `${normalizedBase}${profile.portraitPath}`;
  const panacheReadyBonus =
    roastDuel.panacheUsed && roastDuel.crowdLine.includes('(+1)');
  const currentVolleyText =
    duelActiveForNpc && roastDuel.currentVolley
      ? roastDuel.currentVolley.text
      : npcState.cachedAiTaunt || profile.openingLine;
  const currentVolleyAngle = roastDuel.currentVolley?.angle;
  const activeOutcome =
    roastDuel.result === 'win'
      ? profile.winOutcome
      : roastDuel.result === 'lose'
        ? profile.loseOutcome
        : null;

  const crowdLocationLabel = getNpcCrowdLocation(
    activeNpcId,
    profile.zoneId,
    profile.locationLabel
  );
  const actionServices = profile.services.filter((svcId) => svcId !== 'rumors');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06090d]/50 backdrop-blur-[2px] p-2.5 sm:p-4 select-none">
      <div className="absolute inset-0" onClick={handleClose} />

      <div className="relative z-10 bd-panel-parchment w-full max-w-4xl max-h-[94vh] flex flex-col border-[#c89b4b]/70 overflow-hidden shadow-[0_18px_52px_rgba(0,0,0,0.9)]">
        {/* Top NPC Stage: Expressive 168–176px Inked Bust + Metadata + BD Speech Bubble (Phylactère) */}
        <header className="px-4 py-3 border-b border-[#463a2b] bg-gradient-to-r from-[#14100b] via-[#12100d] to-[#0d1013] flex flex-col sm:flex-row sm:items-center gap-3.5 shrink-0">
          {/* Large Expressive Inked Bust Frame */}
          <div
            className={`relative w-32 h-32 sm:w-[168px] sm:h-[168px] overflow-hidden border-2 bg-[#0a0d10] shrink-0 mx-auto sm:mx-0 ${moodMeta.borderClass}`}
          >
            <img
              src={portraitUrl}
              alt={profile.name}
              className="w-full h-full object-cover object-top"
            />
            <div className="pointer-events-none absolute inset-0 border border-black/75 shadow-[inset_0_-24px_30px_rgba(6,9,13,0.72)]" />
            <span
              className={`absolute bottom-1.5 left-1.5 px-1.5 py-0.5 border text-[9.5px] font-sans font-bold uppercase tracking-wider ${moodMeta.badgeClass}`}
            >
              {moodMeta.label}
            </span>
          </div>

          {/* Right Column: Name, Badges, Close + BD Speech Bubble */}
          <div className="flex-1 min-w-0 flex flex-col justify-between gap-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-1.5 py-0.5 bg-[#20180d] border border-[#c89b4b]/65 text-[10px] font-sans font-bold uppercase tracking-wider text-[#e6c47c]">
                    {tierLabel}
                  </span>
                  {priceModPct !== 0 && (
                    <span
                      className={`px-1.5 py-0.5 border text-[10px] font-sans font-extrabold uppercase tracking-wider ${
                        priceModPct < 0
                          ? 'bg-[#0f261e] border-[#4ec9a0]/75 text-[#86f2c7]'
                          : 'bg-[#331215] border-[#e05252]/75 text-[#fca5a5]'
                      }`}
                    >
                      {priceModPct < 0 ? `${priceModPct}%` : `+${priceModPct}%`} Tarif
                    </span>
                  )}
                  <span className="text-[10.5px] font-sans text-parchment/80 ml-1">
                    Rép.{' '}
                    <strong
                      className={
                        npcState.reputation >= 0 ? 'text-[#86f2c7]' : 'text-[#fca5a5]'
                      }
                    >
                      {npcState.reputation >= 0 ? `+${npcState.reputation}` : npcState.reputation}
                    </strong>
                    <span className="text-parchment/45 mx-1.5">·</span>
                    <span className="tabular-nums text-parchment/75">
                      {npcState.roastWins}V / {npcState.roastLosses}D
                    </span>
                  </span>
                </div>

                <h2 className="font-serif text-xl sm:text-2xl font-extrabold text-[#f5ebd4] leading-tight truncate">
                  {profile.name}
                </h2>
                <p className="text-xs font-body italic text-[#d8c8ad]/85 truncate">
                  {profile.epithet} · {crowdLocationLabel}
                </p>
              </div>

              <button
                type="button"
                onClick={handleClose}
                className="bd-button p-1.5 bg-[#19140e] hover:bg-[#271f15] text-[#f2e8d2] shrink-0"
                aria-label="Fermer le dialogue"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Crisp BD Phylactère (Speech Bubble) with inked left tail pointing to NPC bust */}
            <div className="relative bg-[#efe4cc] text-[#17130f] border-2 border-[#090705] shadow-[3px_4px_0_rgba(7,9,11,0.9)] px-3.5 py-2.5 sm:ml-2">
              <span
                aria-hidden="true"
                className="hidden sm:block absolute -left-[10px] top-6 w-4 h-4 rotate-45 bg-[#efe4cc] border-l-2 border-b-2 border-[#090705]"
              />
              <div className="relative z-10 flex flex-wrap items-center justify-between gap-1.5 mb-1">
                <span className="font-sans text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#6d4e1f]">
                  {duelActiveForNpc && activeTab === 'duel'
                    ? `${profile.shortName} lance`
                    : profile.shortName}
                </span>
                <div className="flex items-center gap-1.5">
                  {duelActiveForNpc && currentVolleyAngle && (
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 border text-[9.5px] font-sans font-bold uppercase ${ANGLE_META[currentVolleyAngle].colorClass}`}
                    >
                      {ANGLE_META[currentVolleyAngle].icon}
                      {ANGLE_META[currentVolleyAngle].label}
                    </span>
                  )}
                  {npcState.cachedAiTaunt && !duelActiveForNpc && (
                    <span className="px-1.5 py-[1px] bg-[#1a1610] border border-[#8d745a] text-[9.5px] font-sans font-bold uppercase text-[#f0d8a8]">
                      Réplique vive
                    </span>
                  )}
                  {panacheReadyBonus && duelActiveForNpc && !roastDuel.result && (
                    <span className="px-1.5 py-[1px] bg-[#261c0a] border border-[#c89b4b] text-[9.5px] font-sans font-extrabold uppercase text-[#ffd97d]">
                      Panache +1
                    </span>
                  )}
                </div>
              </div>
              <p
                className={`relative z-10 font-body italic text-[14.5px] sm:text-[15.5px] text-[#1a1510] font-semibold leading-snug ${
                  duelActiveForNpc && activeTab === 'duel' && roastDuel.lastStamp
                    ? 'pr-20'
                    : 'pr-1'
                }`}
              >
                &laquo; {stripOuterQuotes(duelActiveForNpc && activeTab === 'duel' ? roastDuel.lastNpcReply || currentVolleyText : currentVolleyText)} &raquo;
              </p>

              {duelActiveForNpc && activeTab === 'duel' && roastDuel.lastStamp && (
                <div
                  className={`pointer-events-none absolute -top-2.5 right-3 z-20 px-2.5 py-1 border-2 font-serif text-xs sm:text-sm font-extrabold uppercase tracking-wider ${STAMP_META[roastDuel.lastStamp].className}`}
                >
                  {STAMP_META[roastDuel.lastStamp].label}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Dynamic Phase 2 Services Bar + Carnet Social (Codex) */}
        <div className="px-4 py-2 border-b border-parchment/15 bg-[#0f1316]/95 flex flex-wrap items-center gap-2 shrink-0">
          <span className="text-[10px] font-sans uppercase tracking-widest text-parchment/70 mr-1">
            Services
          </span>

          {/* Dedicated Phase 2 NPC shortcuts */}
          {activeNpcId === 'erwan' && (
            <>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  closeNpcDialogue();
                  openSanctuaryCraft('erwan', 'forge');
                }}
                className="bd-button px-2.5 py-1 bg-[#102428] hover:bg-[#18363c] border-[#5ccbc2]/70 text-[#a5f2ea] text-[11px] font-sans font-bold inline-flex items-center gap-1.5"
              >
                <Hammer className="w-3.5 h-3.5 text-[#5ccbc2]" />
                <span>Forge Runique (+1→+5 &amp; Runes)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  closeNpcDialogue();
                  openInventoryShop('erwan');
                }}
                className="bd-button px-2.5 py-1 bg-[#22190d] hover:bg-[#312412] border-[#c89b4b]/70 text-[#f3d48c] text-[11px] font-sans font-bold inline-flex items-center gap-1.5"
              >
                <Store className="w-3.5 h-3.5 text-[#e6c47c]" />
                <span>Boutique d&apos;Armes &amp; Armures</span>
              </button>
            </>
          )}

          {activeNpcId === 'yann' && (
            <>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  closeNpcDialogue();
                  openSanctuaryCraft('tavern', 'inn');
                }}
                className="bd-button px-2.5 py-1 bg-[#22190d] hover:bg-[#312412] border-[#d99a4e]/70 text-[#f3d48c] text-[11px] font-sans font-bold inline-flex items-center gap-1.5"
              >
                <UtensilsCrossed className="w-3.5 h-3.5 text-[#e6c47c]" />
                <span>Auberge, Cuisine &amp; Respec</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  closeNpcDialogue();
                  openInventoryShop('yann');
                }}
                className="bd-button px-2.5 py-1 bg-[#102428] hover:bg-[#18363c] border-[#5ccbc2]/70 text-[#a5f2ea] text-[11px] font-sans font-bold inline-flex items-center gap-1.5"
              >
                <Store className="w-3.5 h-3.5 text-[#5ccbc2]" />
                <span>Comptoir de la Taverne</span>
              </button>
            </>
          )}

          {activeNpcId === 'katell' && (
            <>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  closeNpcDialogue();
                  openSanctuaryCraft('katell', 'inn');
                }}
                className="bd-button px-2.5 py-1 bg-[#22190d] hover:bg-[#312412] border-[#d99a4e]/70 text-[#f3d48c] text-[11px] font-sans font-bold inline-flex items-center gap-1.5"
              >
                <UtensilsCrossed className="w-3.5 h-3.5 text-[#e6c47c]" />
                <span>Cuisine &amp; Alchimie</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  closeNpcDialogue();
                  openInventoryShop('katell');
                }}
                className="bd-button px-2.5 py-1 bg-[#102428] hover:bg-[#18363c] border-[#5ccbc2]/70 text-[#a5f2ea] text-[11px] font-sans font-bold inline-flex items-center gap-1.5"
              >
                <Store className="w-3.5 h-3.5 text-[#5ccbc2]" />
                <span>Provisions &amp; Herboristerie</span>
              </button>
            </>
          )}

          {activeNpcId === 'corentin' && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                closeNpcDialogue();
                openSanctuaryCraft('corentin', 'shipyard');
              }}
              className="bd-button px-2.5 py-1 bg-[#102428] hover:bg-[#18363c] border-[#5ccbc2]/70 text-[#a5f2ea] text-[11px] font-sans font-bold inline-flex items-center gap-1.5"
            >
              <Anchor className="w-3.5 h-3.5 text-[#7de0d8]" />
              <span>Chantier Naval</span>
            </button>
          )}

          {activeNpcId === 'soazig' && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                closeNpcDialogue();
                openInventoryShop('soazig');
              }}
              className="bd-button px-2.5 py-1 bg-[#22190d] hover:bg-[#312412] border-[#d99a4e]/70 text-[#f3d48c] text-[11px] font-sans font-bold inline-flex items-center gap-1.5"
            >
              <Store className="w-3.5 h-3.5 text-[#f0c048]" />
              <span>Étal de Contrebande</span>
            </button>
          )}

          {activeNpcId === 'gwenola' && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                closeNpcDialogue();
                openInventoryShop('gwenola');
              }}
              className="bd-button px-2.5 py-1 bg-[#102428] hover:bg-[#18363c] border-[#5ccbc2]/70 text-[#a5f2ea] text-[11px] font-sans font-bold inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#56e8dc]" />
              <span>Runes &amp; Reliques du Phare</span>
            </button>
          )}

          {/* Remaining non-duplicated legacy service buttons */}
          {actionServices
            .filter((svcId) => {
              if (activeNpcId === 'erwan' && svcId === 'forge') return false;
              if (activeNpcId === 'katell' && (svcId === 'sanctuary' || svcId === 'brew'))
                return false;
              if (activeNpcId === 'corentin' && svcId === 'boat_upgrade') return false;
              return true;
            })
            .map((svcId) => {
              const svc = SERVICE_META[svcId];
              const showPriceBadge = svc.priced && priceModPct !== 0;
              return (
                <button
                  key={svcId}
                  type="button"
                  onClick={() => handleService(svcId)}
                  className="bd-button px-2.5 py-1 bg-[#161b20] hover:bg-[#222b33] border-[#454f56] text-[#f0e6d2] text-[11px] font-sans font-semibold inline-flex items-center gap-1.5"
                >
                  {svc.icon}
                  <span>{svc.label}</span>
                  {showPriceBadge && (
                    <span
                      className={`px-1 py-[1px] text-[9.5px] font-extrabold border ${
                        priceModPct < 0
                          ? 'bg-[#0f261e] text-[#86f2c7] border-[#4ec9a0]/65'
                          : 'bg-[#331215] text-[#fca5a5] border-[#e05252]/65'
                      }`}
                    >
                      {priceModPct < 0 ? `${priceModPct}%` : `+${priceModPct}%`}
                    </span>
                  )}
                </button>
              );
            })}

          {/* Compact Codex Social Journal Shortcut */}
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              closeNpcDialogue();
              toggleCodex(true, 'npcs');
            }}
            className="ml-auto bd-button px-2.5 py-1 bg-[#151a20] hover:bg-[#202832] border-[#64748b]/70 text-[#cbd5e1] text-[10.5px] font-sans font-bold inline-flex items-center gap-1.5"
            title="Ouvrir le Carnet Social (PNJ) dans le Codex"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#9ce3dc]" />
            <span>Carnet Social (Codex)</span>
          </button>
        </div>

        {/* Tab Bar: Joute Verbale / Entretien & Potins */}
        <nav className="grid grid-cols-2 border-b border-[#3d3428] bg-[#0c0e11] shrink-0">
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              setActiveTab('duel');
            }}
            className={`py-2 px-3 text-xs font-serif font-bold uppercase tracking-wider flex items-center justify-center gap-2 border-b-2 transition-colors ${
              activeTab === 'duel'
                ? 'bg-[#1f170d] border-[#c89b4b] text-[#f2d68d]'
                : 'bg-transparent border-transparent text-parchment/70 hover:text-parchment'
            }`}
          >
            <Swords className="w-3.5 h-3.5" />
            <span>Joute Verbale</span>
            {canDuelThisCycle && (
              <span className="w-1.5 h-1.5 rotate-45 bg-[#e6c47c]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              setActiveTab('entretien');
            }}
            className={`py-2 px-3 text-xs font-serif font-bold uppercase tracking-wider flex items-center justify-center gap-2 border-b-2 transition-colors ${
              activeTab === 'entretien'
                ? 'bg-[#141a1d] border-[#c89b4b] text-[#f2e8d2]'
                : 'bg-transparent border-transparent text-parchment/70 hover:text-parchment'
            }`}
          >
            <MessageSquareQuote className="w-3.5 h-3.5" />
            <span>Entretien &amp; Quêtes</span>
            {availableQuestCount > 0 && (
              <span className="px-1.5 py-[1px] bg-[#c89b4b] text-[#090c0e] text-[9.5px] font-sans font-extrabold rounded-sm">
                ! {availableQuestCount}
              </span>
            )}
          </button>
        </nav>

        {/* Modal Body */}
        <div
          className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3"
          style={{
            background:
              'radial-gradient(ellipse at top, rgba(48, 36, 22, 0.28), rgba(9, 12, 14, 0.96) 78%)',
          }}
        >
          {activeTab === 'duel' ? (
            !duelActiveForNpc ? (
              <div className="space-y-3">
                <div className="p-3.5 bg-[#14110c]/95 border border-[#c89b4b]/45 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-sans uppercase tracking-[0.18em] text-[#e6c47c] font-bold flex items-center gap-1.5">
                      <Swords className="w-3.5 h-3.5" />
                      <span>Duel de Gouaille Bretonne · 3 Manches</span>
                    </div>
                  </div>
                  {npcState.cachedCrowdHint && (
                    <p className="text-xs font-body text-[#e6c989]">
                      {crowdLocationLabel} : &laquo; {stripOuterQuotes(npcState.cachedCrowdHint)} &raquo;
                    </p>
                  )}
                </div>

                {canDuelThisCycle ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-[#0e1316]/95 border border-[#3f484d]">
                    <div className="text-xs font-body text-parchment/85 space-y-0.5">
                      <div>
                        <strong className="text-[#f2d68d]">Enjeu victoire :</strong>{' '}
                        {profile.winOutcome.summary}
                      </div>
                      <div className="text-parchment/75">
                        <strong className="text-[#fca5a5]">Risque défaite :</strong>{' '}
                        {profile.loseOutcome.summary}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        startRoastDuel(activeNpcId);
                      }}
                      className="bd-button px-4 py-2 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-xs uppercase tracking-wider inline-flex items-center gap-2 shrink-0"
                    >
                      <Swords className="w-4 h-4" />
                      <span>Lancer la Joute</span>
                    </button>
                  </div>
                ) : (
                  <div className="p-3.5 bg-[#121619]/90 border border-[#394246] text-center space-y-1">
                    <div className="font-serif text-sm font-bold text-[#e6c47c]">
                      Duel déjà livré sur cette marée
                    </div>
                    <p className="text-xs font-body text-parchment/80">
                      {profile.shortName} refuse une revanche avant votre prochaine sortie en rade (regagnez le Havre ou terminez une expédition pour relancer le cycle).
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3 relative">
                {/* Tug-of-war Face Meter (-3..+3) + Round Counter */}
                <div className="p-2.5 bg-[#0c1013]/95 border border-[#3c454a] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-sans">
                    <span className="font-bold uppercase tracking-wider text-[#f2d68d]">
                      Manche {roastDuel.round}/{roastDuel.maxRounds}
                    </span>
                    <span className="text-parchment/80">
                      Face :{' '}
                      <strong
                        className={
                          roastDuel.face > 0
                            ? 'text-[#86f2c7]'
                            : roastDuel.face < 0
                              ? 'text-[#fca5a5]'
                              : 'text-[#f2e8d2]'
                        }
                      >
                        {roastDuel.face > 0 ? `+${roastDuel.face}` : roastDuel.face}
                      </strong>{' '}
                      / ±3
                    </span>
                  </div>
                  <div className="grid grid-cols-7 gap-1 h-2.5">
                    {[-3, -2, -1, 0, 1, 2, 3].map((step) => {
                      const active = roastDuel.face === step;
                      const filled =
                        step < 0
                          ? roastDuel.face <= step
                          : step > 0
                            ? roastDuel.face >= step
                            : roastDuel.face === 0;
                      const tone =
                        step < 0
                          ? filled
                            ? 'bg-[#c94a4a] border-[#fca5a5]'
                            : 'bg-[#1f1214] border-[#3d2224]'
                          : step > 0
                            ? filled
                              ? 'bg-[#4ec9a0] border-[#a7f3d0]'
                              : 'bg-[#10211c] border-[#223f35]'
                            : filled
                              ? 'bg-[#e6c47c] border-white'
                              : 'bg-[#1d1c19] border-[#3d3a33]';
                      return (
                        <div
                          key={step}
                          className={`h-full border transition-all ${tone} ${
                            active ? 'scale-y-125' : ''
                          }`}
                        />
                      );
                    })}
                  </div>
                  <div className="flex justify-between text-[10px] font-sans uppercase tracking-wider text-parchment/70">
                    <span>Risée</span>
                    <span>Égalité</span>
                    <span>Triomphe</span>
                  </div>
                </div>

                {/* Actual Location Crowd Reaction (fixes 'Taverne :' bug) */}
                {roastDuel.crowdLine && (
                  <div className="px-3.5 py-2 bg-[#14110d]/95 border border-[#4a3d2b] text-xs font-body text-[#efe1c2]">
                    <strong className="font-sans uppercase tracking-wider text-[10.5px] text-[#e6c47c] mr-1.5">
                      {crowdLocationLabel} :
                    </strong>
                    &laquo; {stripOuterQuotes(roastDuel.crowdLine)} &raquo;
                  </div>
                )}

                {/* Panache QTE check */}
                {roastDuel.panachePending && (
                  <SangFroidQte
                    label={
                      profile.zoneId === 'pen_hir'
                        ? 'Soutenez son regard face aux rafales de Pen-Hir !'
                        : `Soutenez son regard devant : ${crowdLocationLabel} !`
                    }
                    intent="panache"
                    difficulty={profile.tier === 'master' ? 2 : 1}
                    onResolve={(res) => applyPanacheResult(res.success)}
                    onCancel={() => applyPanacheResult(false)}
                  />
                )}

                {/* Result Summary OR Equipped Comeback Cards */}
                {roastDuel.result && activeOutcome ? (
                  <div
                    className={`p-4 border space-y-2.5 ${
                      roastDuel.result === 'win'
                        ? 'bg-[#0e201d]/95 border-[#4ec9a0]'
                        : 'bg-[#281214]/95 border-[#dc5c5c]'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-serif text-base font-extrabold uppercase tracking-wider">
                      {roastDuel.result === 'win' ? (
                        <>
                          <Award className="w-5 h-5 text-[#86f2c7]" />
                          <span className="text-[#86f2c7]">
                            Victoire ! Vous avez mouché {profile.shortName}
                          </span>
                        </>
                      ) : (
                        <>
                          <Skull className="w-5 h-5 text-[#fca5a5]" />
                          <span className="text-[#fca5a5]">
                            Défaite ! Le quai rit de vous
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-sm font-body text-[#efe6d2]">
                      {activeOutcome.summary}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {activeOutcome.grantGlobalBuff === 'verbe_tranchant' && (
                        <span className="px-2 py-0.5 bg-[#241c0d] border border-[#e6c47c] text-[10.5px] font-sans font-bold text-[#f2d68d]">
                          +1 PA Tour 1 · Verbe Tranchant
                        </span>
                      )}
                      {activeOutcome.grantGlobalBuff === 'risee_du_port' && (
                        <span className="px-2 py-0.5 bg-[#331215] border border-[#e05252] text-[10.5px] font-sans font-bold text-[#fca5a5]">
                          -1 PA Tour 1 · Risée du Port
                        </span>
                      )}
                      {activeOutcome.bonusBreakPct ? (
                        <span className="px-2 py-0.5 bg-[#0e2326] border border-[#5ccbc2] text-[10.5px] font-sans font-bold text-[#9ce3dc]">
                          +{activeOutcome.bonusBreakPct}% Brisure
                        </span>
                      ) : null}
                      {activeOutcome.freeHullRepair && (
                        <span className="px-2 py-0.5 bg-[#0c261c] border border-[#4ec9a0] text-[10.5px] font-sans font-bold text-[#86f2c7]">
                          Réparation gratuite
                        </span>
                      )}
                      {(activeOutcome.revealSecretPin ||
                        (activeOutcome.revealSecretPins && activeOutcome.revealSecretPins.length > 0)) && (
                        <span className="px-2 py-0.5 bg-[#21190c] border border-[#c89b4b] text-[10.5px] font-sans font-bold text-[#f2d68d]">
                          Repère ajouté au Portulan
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.playUiClick();
                          finishRoastDuel();
                        }}
                        className="ml-auto bd-button px-4 py-1.5 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-xs uppercase tracking-wider"
                      >
                        Conclure [{isGamepad ? 'A' : 'Entrée'}]
                      </button>
                    </div>
                  </div>
                ) : (
                  !roastDuel.panachePending && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10.5px] font-sans uppercase tracking-[0.16em] text-[#e6c47c] font-bold">
                            Vos Cartes ({equippedCards.length})
                          </span>
                          {/* Crisp compact counter-triangle legend */}
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#12100d] border border-[#4a3d2b] text-[10px] font-sans font-semibold text-[#ece3d0]"
                            title="Triangle de répartie : répondez sur le bon registre pour marquer un coup net"
                          >
                            <Waves className="w-3 h-3 text-[#7de0d8]" />
                            <span className="text-[#9ce3dc]">Mer</span>
                            <span className="text-[#c89b4b]">&gt;</span>
                            <Crown className="w-3 h-3 text-[#f3d188]" />
                            <span className="text-[#f3d188]">Orgueil</span>
                            <span className="text-[#c89b4b]">&gt;</span>
                            <Coins className="w-3 h-3 text-[#ecd47e]" />
                            <span className="text-[#ecd47e]">Radinerie</span>
                            <span className="text-[#c89b4b]">&gt;</span>
                            <Waves className="w-3 h-3 text-[#7de0d8]" />
                            <span className="text-[#9ce3dc]">Mer</span>
                          </span>
                        </div>

                        <button
                          type="button"
                          disabled={roastDuel.panacheUsed}
                          onClick={() => {
                            soundEngine.playUiClick();
                            triggerPanacheCheck();
                          }}
                          className={`bd-button px-2.5 py-1 text-[10.5px] font-sans font-bold uppercase tracking-wider inline-flex items-center gap-1.5 ${
                            roastDuel.panacheUsed
                              ? 'bg-[#121619] text-parchment/50 border-[#2f363a] cursor-not-allowed'
                              : 'bg-[#2a1f0a] hover:bg-[#3d2d0f] border-[#e6c47c] text-[#f5d88f]'
                          }`}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>
                            {roastDuel.panacheUsed
                              ? 'Panache épuisé'
                              : `Coup de Panache [${isGamepad ? 'X' : 'P'}]`}
                          </span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {equippedCards.map((card, idx) => {
                          const matchesKnownWeak = card.weakSpotTags.some((tag) =>
                            npcState.knownWeakSpots.includes(tag)
                          );
                          const isAiCard = card.id === 'ai_improvised';
                          const isFocused = idx === focusedCardIdx;
                          return (
                            <button
                              key={card.id}
                              type="button"
                              onMouseEnter={() => setFocusedCardIdx(idx)}
                              onClick={() => handlePlayCard(card)}
                              className={`text-left p-2.5 border transition-all flex flex-col justify-between gap-1.5 ${
                                matchesKnownWeak
                                  ? 'bg-[#1e1809] border-[#f2c86e] shadow-[0_0_14px_rgba(242,200,110,0.22)]'
                                  : isFocused
                                    ? 'bg-[#181410] border-[#8c7046] hover:border-[#c89b4b]'
                                    : 'bg-[#0f1114] border-[#343b40] hover:border-[#9e7d47]'
                              }`}
                            >
                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="font-serif text-[13px] font-bold text-[#f2e8d2] truncate">
                                    <span className="text-[#c89b4b] mr-1">[{idx + 1}]</span>
                                    {card.title}
                                  </span>
                                  {matchesKnownWeak && (
                                    <span className="px-1.5 py-[1px] bg-[#2e2007] border border-[#f2c86e] text-[9.5px] font-sans font-extrabold uppercase text-[#ffd97d] shrink-0">
                                      Faille !
                                    </span>
                                  )}
                                  {!matchesKnownWeak && isAiCard && (
                                    <span className="px-1.5 py-[1px] bg-[#1e1a14] border border-[#8d745a] text-[9.5px] font-sans font-bold uppercase text-[#e6d5b5] shrink-0">
                                      Impro
                                    </span>
                                  )}
                                </div>
                                <p className="text-[12px] font-body italic text-[#e8dfcd] leading-snug">
                                  &laquo; {stripOuterQuotes(card.line)} &raquo;
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                {card.angles.map((a) => (
                                  <span
                                    key={a}
                                    className={`inline-flex items-center gap-1 px-1.5 py-[1px] border text-[9.5px] font-sans font-semibold uppercase ${ANGLE_META[a].colorClass}`}
                                  >
                                    {ANGLE_META[a].icon}
                                    {ANGLE_META[a].label}
                                  </span>
                                ))}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )
                )}
              </div>
            )
          ) : (
            /* Entretien / Potins & Quêtes Tab */
            <div className="space-y-3">
              <div className="p-3.5 bg-[#12100c]/95 border border-[#c89b4b]/45 space-y-2">
                <p className="text-xs font-body text-[#d9eef0]">
                  <strong className="text-[#c89b4b]">Regard sur votre lignée :</strong>{' '}
                  {profile.classBiases[classId]}
                </p>
              </div>

              {/* Linked NPC Quests (Available / Active / Completed) */}
              {npcLinkedQuests.length > 0 && (
                <div className="p-3 bg-[#101518]/95 border border-[#5ccbc2]/45 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[10.5px] font-sans uppercase tracking-[0.18em] text-[#9ce3dc] font-bold flex items-center gap-1.5">
                      <ScrollText className="w-3.5 h-3.5" />
                      <span>Quêtes &amp; Affaires de {profile.shortName}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        closeNpcDialogue();
                        toggleQuestJournal(true);
                      }}
                      className="text-[10px] font-sans font-bold uppercase text-[#e6c47c] hover:underline"
                    >
                      Ouvrir le Journal
                    </button>
                  </div>

                  <div className="space-y-2">
                    {npcLinkedQuests.map(({ def, runtime }) => {
                      const isAvailable = runtime.status === 'available';
                      const isActive = runtime.status === 'active';
                      const isCompleted = runtime.status === 'completed';
                      const isPinned = pinnedQuestId === def.id;
                      const currentStep = def.steps[runtime.currentStepIndex];

                      return (
                        <div
                          key={def.id}
                          className={`p-2.5 border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                            isAvailable
                              ? 'bg-[#1b160c] border-[#e5bc5c]/70'
                              : isActive
                                ? 'bg-[#0e1e22] border-[#5ccbc2]/60'
                                : 'bg-[#0d1814] border-[#3d7a64]/55'
                          }`}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-1.5 py-[1px] bg-[#0a0d10] border border-[#3c454c] text-[9px] font-sans font-bold uppercase text-parchment/75">
                                {QUEST_CATEGORY_LABELS_FR[def.category]}
                              </span>
                              <span className="font-serif text-sm font-bold text-[#f2e8d2]">
                                {def.title}
                              </span>
                            </div>
                            <p className="text-[11.5px] font-body text-parchment/80 leading-snug">
                              {isActive && currentStep
                                ? `Étape en cours : ${currentStep.title}`
                                : def.summary}
                            </p>
                            <div className="text-[10px] font-sans text-[#e6c47c]/85 flex flex-wrap gap-2">
                              {def.rewards.xp > 0 && <span>+{def.rewards.xp} XP</span>}
                              {def.rewards.ecus > 0 && <span>+{def.rewards.ecus} Écus</span>}
                              {def.rewards.relicId && (
                                <span className="text-[#9cf2ea] font-bold">Relique</span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isAvailable && (
                              <button
                                type="button"
                                onClick={() => {
                                  soundEngine.playUiClick();
                                  startQuest(def.id);
                                }}
                                className="bd-button px-3 py-1.5 bg-[#c89b4b] hover:bg-[#dfb260] text-[#090c0e] text-[10.5px] font-sans font-extrabold uppercase"
                              >
                                Accepter
                              </button>
                            )}
                            {isActive && (
                              <button
                                type="button"
                                onClick={() => {
                                  soundEngine.playUiClick();
                                  pinQuest(def.id);
                                }}
                                className={`bd-button px-2.5 py-1 text-[10px] font-sans font-bold uppercase ${
                                  isPinned
                                    ? 'bg-[#0f2622] border-[#4ec9a0] text-[#86f2c7]'
                                    : 'bg-[#121a1e] border-[#5ccbc2]/70 text-[#9ce3dc]'
                                }`}
                              >
                                {isPinned ? 'Suivie' : 'Épingler'}
                              </button>
                            )}
                            {isCompleted && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#0f261e] border border-[#4ec9a0]/70 text-[#86f2c7] text-[10px] font-sans font-bold uppercase">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Accomplie</span>
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Known Weak-Spots & Clues */}
              <div className="p-3 bg-[#0e1316]/95 border border-[#3a4348] space-y-2">
                <div className="text-[10.5px] font-sans uppercase tracking-[0.18em] text-[#e6c47c] font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Failles &amp; Potins du Quai</span>
                </div>
                {profile.weakSpots.map((ws) => {
                  const known = npcState.knownWeakSpots.includes(ws.id);
                  return (
                    <div
                      key={ws.id}
                      className={`p-2.5 border text-xs font-body ${
                        known
                          ? 'bg-[#1f180b] border-[#e6c47c]/70 text-[#f2e2be]'
                          : 'bg-[#0b0e11] border-[#2e363b] text-parchment/75'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className="font-serif font-bold text-[#ece3d0]">
                          {known ? ws.label : 'Faille inconnue'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-[1px] border text-[9.5px] font-sans uppercase ${ANGLE_META[ws.angle].colorClass}`}
                        >
                          {ANGLE_META[ws.angle].icon}
                          {ANGLE_META[ws.angle].label}
                        </span>
                      </div>
                      <p className="leading-snug">
                        {known
                          ? ws.clueText
                          : `Indice de découverte : ${ws.sourceHint}`}
                      </p>
                    </div>
                  );
                })}
              </div>

              {canDuelThisCycle && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    setActiveTab('duel');
                    startRoastDuel(activeNpcId);
                  }}
                  className="bd-button w-full py-2.5 px-4 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-xs uppercase tracking-wider flex items-center justify-center gap-2"
                >
                  <Swords className="w-4 h-4" />
                  <span>Provoquer {profile.shortName} en Joute Verbale</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Footer with High Contrast */}
        <footer className="px-4 py-2 border-t border-parchment/20 bg-[#0b0e10] flex flex-wrap items-center justify-between gap-2 text-[11px] font-sans text-parchment/80 shrink-0">
          <span>
            {isGamepad
              ? 'D-Pad / A choisir · X Panache · LB/RB onglets · B fermer'
              : '1–4 Répartie · P Panache · Échap fermer'}
          </span>
          <span>
            Appuyez sur{' '}
            <kbd className="px-1.5 py-0.5 bg-[#161a1e] border border-[#525d63] text-[#f2e8d2]">
              {glyph('cancel')}
            </kbd>{' '}
            pour refermer
          </span>
        </footer>
      </div>
    </div>
  );
};
