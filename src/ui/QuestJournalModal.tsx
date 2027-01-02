import React, { useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Circle,
  Coins,
  Compass,
  Crown,
  Flame,
  Gem,
  Lock,
  MapPin,
  Pin,
  ScrollText,
  Shield,
  Sparkles,
  Swords,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { CHARACTER_CLASSES } from '../config/classes';
import { CONSUMABLES_CATALOG, type ConsumableId } from '../config/consumables';
import { getEquipmentById } from '../config/equipment';
import { NPC_PROFILES } from '../config/npcProfiles';
import {
  FACTIONS_CATALOG,
  FACTION_IDS,
  FACTION_TIER_LABELS_FR,
  type FactionReputationTier,
  QUESTS_CATALOG,
  type QuestStatus,
  type QuestWithRuntime,
  getFactionTier,
  getQuestsByCategory,
} from '../config/quests';
import { RELICS_CATALOG } from '../config/relics';
import { ZONES } from '../config/worldContract';
import { soundEngine } from '../engine/audio/soundEngine';
import { useGameStore } from '../state/gameStore';

type JournalTab = 'main' | 'class' | 'faction' | 'side_bounty';

const TAB_DEFS: ReadonlyArray<{
  id: JournalTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'main', label: 'Principale', icon: Crown },
  { id: 'class', label: 'Classe', icon: Swords },
  { id: 'faction', label: 'Factions', icon: Shield },
  { id: 'side_bounty', label: 'Missions & Contrats', icon: ScrollText },
];

const STATUS_BADGE_META: Record<
  QuestStatus,
  { label: string; cls: string }
> = {
  active: {
    label: 'En cours',
    cls: 'bg-[#0e2629] border-[#4cf2df]/75 text-[#8ff7ec]',
  },
  available: {
    label: 'Disponible',
    cls: 'bg-[#261d0b] border-[#e5bc5c]/75 text-[#f5da8e]',
  },
  completed: {
    label: 'Accomplie',
    cls: 'bg-[#142618] border-[#6cc282]/75 text-[#a7eab6]',
  },
  failed: {
    label: 'Échouée',
    cls: 'bg-[#2e1114] border-[#e05252]/75 text-[#fca5a5]',
  },
  locked: {
    label: 'Verrouillée',
    cls: 'bg-[#15181b] border-[#465056] text-[#9aa4aa]',
  },
};

const TIER_BADGE_CLASS: Record<FactionReputationTier, string> = {
  hostile: 'bg-[#361114] border-[#e05252] text-[#fca5a5]',
  mefiante: 'bg-[#2e1d0d] border-[#d98a4e] text-[#f4c08d]',
  neutre: 'bg-[#171d21] border-[#526068] text-[#cdd7dd]',
  alliee: 'bg-[#0e2628] border-[#5ccbc2] text-[#9ef2ea]',
  reveree: 'bg-[#271e0b] border-[#e6c47c] text-[#fae09e]',
};

export const QuestJournalModal: React.FC = () => {
  const questJournalOpen = useGameStore((s) => s.questJournalOpen);
  const toggleQuestJournal = useGameStore((s) => s.toggleQuestJournal);
  const classId = useGameStore((s) => s.classId);
  const quests = useGameStore((s) => s.quests);
  const pinnedQuestId = useGameStore((s) => s.pinnedQuestId);
  const factionReputation = useGameStore((s) => s.factionReputation);
  const startQuest = useGameStore((s) => s.startQuest);
  const pinQuest = useGameStore((s) => s.pinQuest);

  const [activeTab, setActiveTab] = useState<JournalTab>('main');
  const [selectedQuestId, setSelectedQuestId] = useState<string | null>(null);

  const tabItems = useMemo<QuestWithRuntime[]>(() => {
    if (activeTab === 'main') {
      return getQuestsByCategory(quests, 'main');
    }
    if (activeTab === 'class') {
      const allClass = getQuestsByCategory(quests, 'class');
      // Show the player's own class quest first, keeping others visible as locked class previews
      return allClass.filter((q) => q.def.classId === classId || q.runtime.status !== 'locked');
    }
    if (activeTab === 'faction') {
      return getQuestsByCategory(quests, 'faction');
    }
    const sides = getQuestsByCategory(quests, 'side');
    const bounties = getQuestsByCategory(quests, 'bounty');
    const statusOrder: Record<QuestStatus, number> = {
      active: 0,
      available: 1,
      completed: 2,
      failed: 3,
      locked: 4,
    };
    return [...bounties, ...sides].sort(
      (a, b) => statusOrder[a.runtime.status] - statusOrder[b.runtime.status]
    );
  }, [activeTab, classId, quests]);

  const tabCounts = useMemo(() => {
    const countActive = (list: QuestWithRuntime[]) =>
      list.filter((q) => q.runtime.status === 'active' || q.runtime.status === 'available').length;
    return {
      main: countActive(getQuestsByCategory(quests, 'main')),
      class: countActive(
        getQuestsByCategory(quests, 'class').filter((q) => q.def.classId === classId)
      ),
      faction: countActive(getQuestsByCategory(quests, 'faction')),
      side_bounty:
        countActive(getQuestsByCategory(quests, 'side')) +
        countActive(getQuestsByCategory(quests, 'bounty')),
    };
  }, [classId, quests]);

  const activeSelection = useMemo<QuestWithRuntime | null>(() => {
    if (tabItems.length === 0) return null;
    if (selectedQuestId) {
      const found = tabItems.find((item) => item.def.id === selectedQuestId);
      if (found) return found;
    }
    if (pinnedQuestId) {
      const pinnedInTab = tabItems.find((item) => item.def.id === pinnedQuestId);
      if (pinnedInTab) return pinnedInTab;
    }
    return tabItems[0];
  }, [pinnedQuestId, selectedQuestId, tabItems]);

  if (!questJournalOpen) return null;

  const handleClose = () => {
    soundEngine.playUiClick();
    toggleQuestJournal(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06080b]/82 backdrop-blur-[2px] p-2 sm:p-4 select-none">
      <div className="absolute inset-0" onClick={handleClose} />

      <div className="relative z-10 bd-panel-parchment w-full max-w-5xl max-h-[92vh] flex flex-col border-[#c89b4b]/80 overflow-hidden bg-[#0d1114] text-[#f0e6d2]">
        {/* Header */}
        <header className="px-4 py-3 border-b border-[#3a3126] bg-gradient-to-r from-[#14110d] via-[#19150f] to-[#101417] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 border-2 border-[#c89b4b]/75 bg-[#0a0d0f] flex items-center justify-center shrink-0">
              <ScrollText className="w-5 h-5 text-[#e5bc5c]" />
            </div>
            <div>
              <h2 className="font-serif text-base sm:text-lg font-extrabold text-[#f5ebd4] leading-tight">
                Journal de Quêtes &amp; Factions
              </h2>
              <p className="text-[11px] font-body italic text-[#d5c5ab]/75">
                Presqu&apos;île de Crozon, Pointe de Pen-Hir &amp; Réputations d&apos;Armorique
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="bd-button p-1.5 bg-[#181512] hover:bg-[#27211a] text-[#f2e8d2]"
            aria-label="Fermer le journal de quêtes"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Faction Reputation Ribbon */}
        <section className="px-4 py-2 border-b border-[#2c2720] bg-[#0a0d10] grid grid-cols-2 lg:grid-cols-4 gap-2 shrink-0">
          {FACTION_IDS.map((fid) => {
            const faction = FACTIONS_CATALOG[fid];
            const score = factionReputation[fid] ?? 0;
            const tier = getFactionTier(score);
            const barPct = Math.max(0, Math.min(100, ((score + 100) / 200) * 100));
            return (
              <div
                key={fid}
                className="px-2.5 py-1.5 bg-[#12161a] border border-[#2c3339] flex flex-col gap-1"
                title={`${faction.name} — ${faction.philosophy}`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className="font-serif text-[11px] font-bold truncate"
                    style={{ color: faction.accentColor }}
                  >
                    {faction.shortName}
                  </span>
                  <span
                    className={`px-1.5 py-[1px] border text-[9px] font-sans font-extrabold uppercase tracking-wider shrink-0 ${TIER_BADGE_CLASS[tier]}`}
                  >
                    {FACTION_TIER_LABELS_FR[tier]}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-1.5 bg-[#07090b] border border-black overflow-hidden">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${barPct}%`,
                        backgroundColor: faction.accentColor,
                      }}
                    />
                  </div>
                  <span className="text-[10px] font-sans font-bold tabular-nums text-[#d8ccb8]">
                    {score > 0 ? `+${score}` : score}
                  </span>
                </div>
              </div>
            );
          })}
        </section>

        {/* Category Tabs */}
        <nav className="px-4 py-2 border-b border-[#2c2720] bg-[#111519] flex flex-wrap items-center gap-1.5 shrink-0">
          {TAB_DEFS.map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            const badgeCount = tabCounts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  soundEngine.playPageTurn();
                  setActiveTab(tab.id);
                  setSelectedQuestId(null);
                }}
                className={`bd-button px-3 py-1.5 text-xs font-sans font-bold inline-flex items-center gap-1.5 transition-colors ${
                  isSelected
                    ? 'bg-[#c89b4b] border-[#f2d68d] text-[#090c0e]'
                    : 'bg-[#171c20] hover:bg-[#22292f] border-[#384148] text-[#e6dcc8]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {badgeCount > 0 && (
                  <span
                    className={`px-1.5 py-[1px] text-[10px] tabular-nums rounded-sm ${
                      isSelected
                        ? 'bg-[#090c0e]/20 text-[#090c0e]'
                        : 'bg-[#0a0d10] text-[#5ccbc2]'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Body: Left Quest List + Right Quest Detail */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Quest List */}
          <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-[#2c2720] bg-[#0e1216] overflow-y-auto p-3 space-y-2">
            {tabItems.length === 0 ? (
              <div className="p-6 text-center text-xs font-body italic text-[#a8a296]">
                Aucune quête dans cette catégorie pour le moment.
              </div>
            ) : (
              tabItems.map(({ def, runtime }) => {
                const isSelected = activeSelection?.def.id === def.id;
                const isPinned = pinnedQuestId === def.id;
                const statusMeta = STATUS_BADGE_META[runtime.status];
                const isLocked = runtime.status === 'locked';

                return (
                  <button
                    key={def.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      setSelectedQuestId(def.id);
                    }}
                    className={`w-full text-left p-2.5 border transition-all ${
                      isSelected
                        ? 'bg-[#1c1a15] border-[#e5bc5c] shadow-[inset_3px_0_0_#e5bc5c]'
                        : isLocked
                          ? 'bg-[#101316] border-[#252b30] opacity-70 hover:opacity-90'
                          : 'bg-[#13181c] hover:bg-[#1a2127] border-[#2e363d]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {isPinned && (
                            <Compass
                              className="w-3.5 h-3.5 text-[#4cf2df] shrink-0"
                              aria-label="Épinglée sur le HUD"
                            />
                          )}
                          {isLocked && (
                            <Lock className="w-3 h-3 text-[#8f999f] shrink-0" />
                          )}
                          <span className="font-serif text-sm font-bold text-[#f2e8d2] truncate">
                            {def.title}
                          </span>
                        </div>
                        <div className="text-[10.5px] font-sans text-[#b8b0a0] truncate mt-0.5">
                          {def.subtitle}
                        </div>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 border text-[9px] font-sans font-extrabold uppercase tracking-wider shrink-0 ${statusMeta.cls}`}
                      >
                        {statusMeta.label}
                      </span>
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[10px] font-sans text-[#9eb0b8]">
                      <span className="inline-flex items-center gap-1 truncate">
                        <MapPin className="w-3 h-3 text-[#c89b4b] shrink-0" />
                        {ZONES[def.zoneId]?.title ?? def.zoneId}
                      </span>
                      <span className="tabular-nums shrink-0 text-[#e5bc5c]/90">
                        Niv. {def.recommendedLevel}
                        {def.category === 'bounty' ? ' · Contrat' : ''}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Quest Detail Panel */}
          <div className="md:col-span-7 bg-gradient-to-b from-[#13171b] to-[#0d1114] overflow-y-auto p-4 sm:p-5">
            {!activeSelection ? (
              <div className="h-full flex items-center justify-center text-sm font-body italic text-[#9e978b]">
                Sélectionnez une quête pour consulter ses objectifs et récompenses.
              </div>
            ) : (
              (() => {
                const { def, runtime } = activeSelection;
                const statusMeta = STATUS_BADGE_META[runtime.status];
                const isPinned = pinnedQuestId === def.id;
                const giverName = def.giverNpcId
                  ? NPC_PROFILES[def.giverNpcId]?.name ?? def.giverNpcId
                  : null;
                const faction = def.factionId ? FACTIONS_CATALOG[def.factionId] : null;
                const r = def.rewards;

                return (
                  <div className="space-y-4">
                    {/* Title + Status + Actions */}
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#2e353b]">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 border text-[10px] font-sans font-extrabold uppercase tracking-wider ${statusMeta.cls}`}
                          >
                            {statusMeta.label}
                          </span>
                          <span className="text-[10.5px] font-sans uppercase tracking-wider text-[#d5c5ab]/75">
                            Acte {def.act} · Niv. conseillé {def.recommendedLevel}
                          </span>
                        </div>
                        <h3 className="font-serif text-xl font-extrabold text-[#f7ecd5]">
                          {def.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-sans text-[#b8c4ca]">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-[#c89b4b]" />
                            {ZONES[def.zoneId]?.title ?? def.zoneId}
                          </span>
                          {giverName && (
                            <span className="inline-flex items-center gap-1">
                              <UserCheck className="w-3.5 h-3.5 text-[#5ccbc2]" />
                              {giverName}
                            </span>
                          )}
                          {faction && (
                            <span
                              className="inline-flex items-center gap-1 font-semibold"
                              style={{ color: faction.accentColor }}
                            >
                              <Shield className="w-3.5 h-3.5" />
                              {faction.shortName}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {runtime.status === 'available' && (
                          <button
                            type="button"
                            onClick={() => {
                              soundEngine.playUiClick();
                              startQuest(def.id);
                            }}
                            className="bd-button px-3 py-1.5 bg-[#c89b4b] hover:bg-[#dcaf5f] border-[#f4db96] text-[#090c0e] text-xs font-sans font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5"
                          >
                            <Flame className="w-3.5 h-3.5" />
                            <span>Accepter</span>
                          </button>
                        )}
                        {runtime.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => {
                              soundEngine.playUiClick();
                              pinQuest(isPinned ? null : def.id);
                            }}
                            className={`bd-button px-3 py-1.5 text-xs font-sans font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 ${
                              isPinned
                                ? 'bg-[#0e2d31] border-[#4cf2df] text-[#98f8ee]'
                                : 'bg-[#1a2228] hover:bg-[#243038] border-[#5ccbc2]/70 text-[#d8f6f2]'
                            }`}
                          >
                            <Pin className="w-3.5 h-3.5" />
                            <span>{isPinned ? 'Épinglée sur HUD' : 'Épingler sur HUD'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Summary */}
                    <p className="font-body text-sm leading-relaxed text-[#e6dcc8]/90">
                      {def.summary}
                    </p>

                    {/* Locked Prerequisite Notice */}
                    {runtime.status === 'locked' && (
                      <div className="p-2.5 bg-[#15181b] border border-[#444d54] text-xs font-sans text-[#b8c2c8] flex items-start gap-2">
                        <Lock className="w-4 h-4 text-[#e5bc5c] shrink-0 mt-0.5" />
                        <div>
                          {def.classId && def.classId !== classId ? (
                            <span>
                              Quête réservée à la classe{' '}
                              <strong className="text-[#f2e8d2]">
                                {CHARACTER_CLASSES[def.classId].name}
                              </strong>
                              .
                            </span>
                          ) : def.prerequisiteQuestIds && def.prerequisiteQuestIds.length > 0 ? (
                            <span>
                              Prérequis :{' '}
                              <strong className="text-[#f2e8d2]">
                                {def.prerequisiteQuestIds
                                  .map((pid) => QUESTS_CATALOG[pid]?.title ?? pid)
                                  .join(', ')}
                              </strong>
                            </span>
                          ) : (
                            <span>
                              Zone post-Acte I verrouillée derrière les passes maritimes du Finistère.
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Multi-Step Objectives */}
                    <div className="space-y-2">
                      <h4 className="text-[11px] font-sans font-extrabold uppercase tracking-[0.18em] text-[#e5bc5c]">
                        Objectifs ({def.steps.length})
                      </h4>
                      <div className="space-y-1.5">
                        {def.steps.map((step, idx) => {
                          const target = Math.max(1, step.targetCount ?? 1);
                          const current = Math.min(target, runtime.stepProgress[step.id] ?? 0);
                          const isDone =
                            runtime.status === 'completed' || current >= target;
                          const isCurrent =
                            runtime.status === 'active' &&
                            !isDone &&
                            idx === runtime.currentStepIndex;
                          const isFailed = runtime.status === 'failed' && !isDone;

                          return (
                            <div
                              key={step.id}
                              className={`p-2.5 border flex items-start gap-2.5 ${
                                isDone
                                  ? 'bg-[#101e16]/85 border-[#3f7a53]/65'
                                  : isCurrent
                                    ? 'bg-[#0e2024] border-[#4cf2df]/75'
                                    : isFailed
                                      ? 'bg-[#261114]/70 border-[#a94242]/60'
                                      : 'bg-[#111519] border-[#272f36] opacity-75'
                              }`}
                            >
                              {isDone ? (
                                <CheckCircle2 className="w-4 h-4 text-[#6ee79c] shrink-0 mt-0.5" />
                              ) : isFailed ? (
                                <XCircle className="w-4 h-4 text-[#f87171] shrink-0 mt-0.5" />
                              ) : (
                                <Circle
                                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                                    isCurrent ? 'text-[#4cf2df]' : 'text-[#6c767d]'
                                  }`}
                                />
                              )}
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    className={`font-serif text-xs sm:text-sm font-bold ${
                                      isDone
                                        ? 'text-[#b7f2c9] line-through'
                                        : isCurrent
                                          ? 'text-[#eefbf9]'
                                          : 'text-[#d5ccb8]'
                                    }`}
                                  >
                                    {step.title}
                                  </span>
                                  {target > 1 && (
                                    <span className="text-[11px] font-sans font-bold tabular-nums text-[#5ccbc2] shrink-0">
                                      {isDone ? target : current}/{target}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs font-body text-[#c9c0ae]/85 mt-0.5 leading-snug">
                                  {step.description}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Rewards */}
                    <div className="space-y-2 pt-2 border-t border-[#2c3339]">
                      <h4 className="text-[11px] font-sans font-extrabold uppercase tracking-[0.18em] text-[#e5bc5c]">
                        Récompenses
                      </h4>
                      <div className="flex flex-wrap gap-2 text-xs font-sans">
                        {r.xp > 0 && (
                          <span className="px-2.5 py-1 bg-[#141d22] border border-[#5ccbc2]/60 text-[#9cf2ea] font-bold inline-flex items-center gap-1.5">
                            <Award className="w-3.5 h-3.5 text-[#5ccbc2]" />
                            +{r.xp} XP
                          </span>
                        )}
                        {r.ecus > 0 && (
                          <span className="px-2.5 py-1 bg-[#221a0d] border border-[#e5bc5c]/70 text-[#f8de97] font-bold inline-flex items-center gap-1.5">
                            <Coins className="w-3.5 h-3.5 text-[#e5bc5c]" />
                            +{r.ecus} Écus
                          </span>
                        )}
                        {r.essenceYs && r.essenceYs > 0 && (
                          <span className="px-2.5 py-1 bg-[#0e2326] border border-[#4cf2df]/70 text-[#8ff7ec] font-bold inline-flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-[#4cf2df]" />
                            +{r.essenceYs} Essence d&apos;Ys
                          </span>
                        )}
                        {r.relicId && RELICS_CATALOG[r.relicId] && (
                          <span className="px-2.5 py-1 bg-[#24162b] border border-[#c084fc]/75 text-[#ead0ff] font-bold inline-flex items-center gap-1.5">
                            <Gem className="w-3.5 h-3.5 text-[#d8b4fe]" />
                            Relique : {RELICS_CATALOG[r.relicId].name}
                          </span>
                        )}
                        {r.equipmentIds?.map((eqId) => {
                          const eq = getEquipmentById(eqId);
                          return (
                            <span
                              key={eqId}
                              className="px-2.5 py-1 bg-[#1e1912] border border-[#d99a4e]/75 text-[#f6d9a6] font-bold inline-flex items-center gap-1.5"
                            >
                              <Swords className="w-3.5 h-3.5 text-[#d99a4e]" />
                              {eq ? eq.name : eqId}
                            </span>
                          );
                        })}
                        {r.items?.map((itemId, i) => {
                          const cons = CONSUMABLES_CATALOG[itemId as ConsumableId];
                          return (
                            <span
                              key={`${itemId}_${i}`}
                              className="px-2.5 py-1 bg-[#161c19] border border-[#5ba888]/65 text-[#b5ecd3] font-semibold"
                            >
                              {cons ? cons.name : itemId}
                            </span>
                          );
                        })}
                        {r.reputation &&
                          Object.entries(r.reputation).map(([fid, delta]) => {
                            if (!delta) return null;
                            const fac = FACTIONS_CATALOG[fid as keyof typeof FACTIONS_CATALOG];
                            if (!fac) return null;
                            return (
                              <span
                                key={fid}
                                className="px-2.5 py-1 bg-[#14181c] border border-[#3a444d] font-semibold"
                                style={{ color: delta > 0 ? fac.accentColor : '#fca5a5' }}
                              >
                                {delta > 0 ? `+${delta}` : delta} {fac.shortName}
                              </span>
                            );
                          })}
                        {r.unlocksZoneId && (
                          <span className="px-2.5 py-1 bg-[#1b2214] border border-[#88c26b]/70 text-[#d0f0b8] font-bold inline-flex items-center gap-1.5">
                            <Compass className="w-3.5 h-3.5" />
                            Débloque : {ZONES[r.unlocksZoneId]?.title ?? r.unlocksZoneId}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        </div>

        {/* Footer */}
        <footer className="px-4 py-2 border-t border-[#2c2720] bg-[#0a0d10] flex items-center justify-between text-[11px] font-sans text-[#9da9b0] shrink-0">
          <span>
            Épinglez une quête active pour afficher son cap et sa distance sur le compas du HUD.
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 bg-[#161b20] border border-[#3a444c] text-[#f2e8d2]">
              ESC
            </kbd>{' '}
            fermer
          </span>
        </footer>
      </div>
    </div>
  );
};
