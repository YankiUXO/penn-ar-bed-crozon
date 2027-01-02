import { useEffect, useMemo, useState } from 'react';
import {
  Anchor,
  Award,
  CheckCircle2,
  Coins,
  Crown,
  Flame,
  Heart,
  Lock,
  MessageSquareQuote,
  Plus,
  RotateCcw,
  Shield,
  Sparkles,
  Star,
  Swords,
  Utensils,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { CHARACTER_CLASSES } from '../config/classes';
import { COMBAT_DOMAIN_META } from '../config/codex';
import type { CombatDomainId } from '../config/combatSnapshot';
import { COMBAT_DOMAIN_IDS } from '../config/heroDerivedStats';
import {
  CLASS_MASTERIES,
  CLASS_MASTERY_UNLOCK_RANK,
  HERO_ATTRIBUTE_IDS,
  HERO_ATTRIBUTE_META,
  type HeroAttributeId,
  MAX_LEVEL,
  MAX_RANK,
  NG_PLUS_MAX_LEVEL,
  getLevelProgress,
  getRespecCostEcus,
  getTotalAllocatedPoints,
} from '../config/progression';
import {
  type CanUnlockTalentResult,
  type TalentBranchDef,
  type TalentNodeDef,
  canUnlockTalent,
  getSpentTalentPoints,
  getTalentBranchesForClass,
  getTalentById,
} from '../config/talentTrees';
import { soundEngine } from '../engine/audio/soundEngine';
import {
  subscribeGamepadButtons,
  useInputPrompts,
} from '../engine/input/inputManager';
import { useGameStore } from '../state/gameStore';

const POSTURE_LABELS: Record<string, string> = {
  rempart_granit: 'Rempart de Granit',
  masse_alignements: 'Masse des Alignements',
  veille_oghamique: 'Veille Oghamique',
  assaut_abordage: "Assaut d'Abordage",
  lame_suroit: 'Lame du Suroît',
  garde_caboteur: 'Garde de Caboteur',
  accord_solaire: 'Accord Solaire',
  dissonance_ys: "Dissonance d'Ys",
  cadence_gwerz: 'Cadence de Gwerz',
  faucheur_brume: 'Faucheur de Brume',
  pas_marais: 'Pas du Marais',
  miroir_voile: 'Miroir du Voile',
};

const TALENT_KIND_LABELS: Record<TalentNodeDef['kind'], string> = {
  passive: 'Passif',
  posture_upgrade: 'Posture',
  active_skill: 'Compétence Active',
  keystone: 'Passif Majeur',
};

function formatUnlockReason(check: CanUnlockTalentResult): string {
  switch (check.reason) {
    case 'already_unlocked':
      return 'Talent déjà débloqué';
    case 'level_too_low':
      return `Requiert le Niveau ${check.requiredLevel ?? '?'}`;
    case 'missing_prerequisites': {
      const names = (check.missingRequires ?? [])
        .map((id) => getTalentById(id)?.name ?? id)
        .join(', ');
      return `Prérequis manquant : ${names}`;
    }
    case 'insufficient_points':
      return `${check.requiredPoints ?? 1} pt${(check.requiredPoints ?? 1) > 1 ? 's' : ''} de talent requis`;
    case 'wrong_class':
      return 'Réservé à une autre classe';
    default:
      return 'Indisponible';
  }
}

export function CharacterSheetModal() {
  const characterSheetOpen = useGameStore((s) => s.characterSheetOpen);
  const toggleCharacterSheet = useGameStore((s) => s.toggleCharacterSheet);

  const classId = useGameStore((s) => s.classId);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const xp = useGameStore((s) => s.xp);
  const rank = useGameStore((s) => s.rank);
  const level = useGameStore((s) => s.level);
  const ngPlusUnlocked = useGameStore((s) => s.ngPlusUnlocked);
  const statPoints = useGameStore((s) => s.statPoints);
  const talentPoints = useGameStore((s) => s.talentPoints);
  const allocatedAttributes = useGameStore((s) => s.allocatedAttributes);
  const unlockedTalents = useGameStore((s) => s.unlockedTalents);
  const relics = useGameStore((s) => s.relics);
  const ecus = useGameStore((s) => s.ecus);
  const equippedGear = useGameStore((s) => s.equippedGear);
  const gearForgeLevels = useGameStore((s) => s.gearForgeLevels);
  const weaponRunes = useGameStore((s) => s.weaponRunes);
  const activeMealBuff = useGameStore((s) => s.activeMealBuff);

  const allocateAttribute = useGameStore((s) => s.allocateAttribute);
  const unlockTalent = useGameStore((s) => s.unlockTalent);
  const respecBuildAtInn = useGameStore((s) => s.respecBuildAtInn);
  const getDerivedHeroStats = useGameStore((s) => s.getDerivedHeroStats);

  const branches = useMemo(() => getTalentBranchesForClass(classId), [classId]);
  const [selectedTalentId, setSelectedTalentId] = useState<string>(
    branches[0]?.nodes[0]?.id ?? ''
  );
  const [mobileSection, setMobileSection] = useState<'stats' | 'talents'>('talents');
  const [respecFeedback, setRespecFeedback] = useState<{
    text: string;
    tone: 'ok' | 'warn';
  } | null>(null);

  const { glyph, isGamepad } = useInputPrompts();

  // Keep selected talent synced when switching class
  useEffect(() => {
    const firstId = branches[0]?.nodes[0]?.id ?? '';
    if (!selectedTalentId || getTalentById(selectedTalentId)?.classId !== classId) {
      setSelectedTalentId(firstId);
    }
  }, [classId, branches, selectedTalentId]);

  useEffect(() => {
    if (!characterSheetOpen) {
      setRespecFeedback(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        soundEngine.playUiClick();
        toggleCharacterSheet(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [characterSheetOpen, toggleCharacterSheet]);

  useEffect(() => {
    if (!characterSheetOpen) return;
    return subscribeGamepadButtons((button) => {
      if (!useGameStore.getState().characterSheetOpen) return;
      if (button === 'B') {
        soundEngine.playUiClick();
        toggleCharacterSheet(false);
      }
    });
  }, [characterSheetOpen, toggleCharacterSheet]);

  const derived = useMemo(
    () => getDerivedHeroStats(),
    // Recompute whenever any hero build or economy gear/meal input updates
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      getDerivedHeroStats,
      classId,
      level,
      xp,
      rank,
      ngPlusUnlocked,
      allocatedAttributes,
      unlockedTalents,
      relics,
      equippedGear,
      gearForgeLevels,
      weaponRunes,
      activeMealBuff,
    ]
  );

  if (!characterSheetOpen) return null;

  const classCfg = CHARACTER_CLASSES[classId];
  const mastery = CLASS_MASTERIES[classId];
  const maxLevelCap = ngPlusUnlocked ? NG_PLUS_MAX_LEVEL : MAX_LEVEL;
  const levelProgress = getLevelProgress(xp, maxLevelCap);
  const masteryUnlocked = derived.masteryUnlocked || rank >= CLASS_MASTERY_UNLOCK_RANK;

  const spentStatPoints = getTotalAllocatedPoints(allocatedAttributes);
  const spentTalentPoints = getSpentTalentPoints(unlockedTalents, classId);
  const hasSpentPoints = spentStatPoints > 0 || spentTalentPoints > 0;
  const respecCost = getRespecCostEcus(level);
  const canAffordRespec = ecus >= respecCost;

  const selectedTalent =
    getTalentById(selectedTalentId) ?? branches[0]?.nodes[0] ?? null;
  const selectedUnlockCheck: CanUnlockTalentResult | null = selectedTalent
    ? canUnlockTalent(selectedTalent.id, {
        classId,
        level,
        unlockedTalentIds: unlockedTalents,
        availableTalentPoints: talentPoints,
      })
    : null;
  const selectedIsUnlocked = selectedTalent
    ? unlockedTalents.includes(selectedTalent.id)
    : false;

  const handleAllocate = (attrId: HeroAttributeId) => {
    allocateAttribute(attrId, 1);
  };

  const handleUnlockTalent = (talentId: string) => {
    const res = unlockTalent(talentId);
    if (!res.canUnlock) {
      soundEngine.playUiClick();
    }
  };

  const handleRespec = () => {
    const res = respecBuildAtInn();
    if (res.ok) {
      setRespecFeedback({
        text: `Build réinitialisé : +${res.refundedStatPoints} attributs, +${res.refundedTalentPoints} talents (-${res.costEcus} Écus).`,
        tone: 'ok',
      });
    } else if (res.reason === 'insufficient_ecus') {
      setRespecFeedback({
        text: `Écus insuffisants (${res.costEcus} Écus requis).`,
        tone: 'warn',
      });
    } else {
      setRespecFeedback({
        text: 'Aucun point dépensé à réinitialiser.',
        tone: 'warn',
      });
    }
  };

  const renderBranchTree = (branch: TalentBranchDef) => {
    const unlockedInBranch = branch.nodes.filter((n) =>
      unlockedTalents.includes(n.id)
    ).length;
    const rows = [0, 1, 2, 3, 4];

    return (
      <div
        key={branch.id}
        className="bd-panel flex flex-col border-[#2c3438] bg-[#0d1114]/92 overflow-hidden"
      >
        {/* Branch Header */}
        <div
          className="px-3 py-2 border-b border-[#252c30] bg-[#12171b]"
          style={{ borderTop: `2.5px solid ${branch.accentColor}` }}
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-serif text-sm font-extrabold text-[#ece3d0] truncate">
              {branch.name}
            </h4>
            <span
              className="px-1.5 py-0.5 text-[10px] font-sans font-bold uppercase border tabular-nums shrink-0"
              style={{
                borderColor: `${branch.accentColor}80`,
                color: branch.accentColor,
                backgroundColor: `${branch.accentColor}16`,
              }}
            >
              {unlockedInBranch}/{branch.nodes.length}
            </span>
          </div>
          <p className="text-[10.5px] font-sans text-parchment/60 truncate mt-0.5">
            {branch.subtitle}
          </p>
          <div className="flex items-center gap-1.5 mt-1.5 text-[9.5px] font-sans">
            <span
              className="px-1.5 py-[1px] border font-semibold"
              style={{
                borderColor: `${COMBAT_DOMAIN_META[branch.focusDomain].accentColor}70`,
                color: COMBAT_DOMAIN_META[branch.focusDomain].accentColor,
                backgroundColor: `${COMBAT_DOMAIN_META[branch.focusDomain].accentColor}14`,
              }}
            >
              {COMBAT_DOMAIN_META[branch.focusDomain].name}
            </span>
            <span className="text-parchment/55 truncate">
              Posture : {POSTURE_LABELS[branch.postureId] ?? branch.postureId}
            </span>
          </div>
        </div>

        {/* 5-row Talent DAG */}
        <div className="p-2.5 flex-1 flex flex-col gap-2 relative">
          {rows.map((rowIdx) => {
            const rowNodes = branch.nodes
              .filter((n) => n.row === rowIdx)
              .sort((a, b) => a.col - b.col);
            if (rowNodes.length === 0) return null;

            const isPair = rowNodes.length === 2;

            return (
              <div key={rowIdx} className="relative">
                {rowIdx > 0 && (
                  <div className="flex justify-center -mt-1.5 mb-1 pointer-events-none">
                    <div
                      className="w-[1.5px] h-2.5 opacity-45"
                      style={{ backgroundColor: branch.accentColor }}
                    />
                  </div>
                )}
                <div
                  className={
                    isPair
                      ? 'grid grid-cols-2 gap-1.5'
                      : 'flex justify-center'
                  }
                >
                  {rowNodes.map((node) => {
                    const isUnlocked = unlockedTalents.includes(node.id);
                    const check = canUnlockTalent(node.id, {
                      classId,
                      level,
                      unlockedTalentIds: unlockedTalents,
                      availableTalentPoints: talentPoints,
                    });
                    const isSelected = selectedTalent?.id === node.id;
                    const isKeystone = node.keystoneTier !== undefined;

                    let cardClass =
                      'bg-[#111619] border-[#2d353b] text-parchment/75 hover:border-[#6a767d]';
                    if (isUnlocked) {
                      cardClass =
                        'bg-[#0e2629] border-[#4cf2df]/85 text-[#e6fffc] shadow-[0_0_10px_rgba(76,242,223,0.18)]';
                    } else if (check.canUnlock) {
                      cardClass =
                        'bg-[#231b0e] border-[#e5bc5c] text-[#f7ebd2] shadow-[0_0_10px_rgba(229,188,92,0.22)] hover:bg-[#2d2211]';
                    }

                    return (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => {
                          soundEngine.playUiClick();
                          setSelectedTalentId(node.id);
                        }}
                        onDoubleClick={() => {
                          if (check.canUnlock) {
                            handleUnlockTalent(node.id);
                          }
                        }}
                        className={`relative text-left px-2 py-1.5 border transition-all ${
                          isPair ? 'w-full' : isKeystone ? 'w-full' : 'w-[88%]'
                        } ${cardClass} ${
                          isSelected
                            ? 'ring-2 ring-[#e5bc5c] ring-offset-1 ring-offset-[#0d1114]'
                            : ''
                        }`}
                      >
                        {/* Palier Milestone Banner */}
                        {isKeystone && (
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-[1px] text-[9px] font-sans font-extrabold uppercase tracking-wider border ${
                                node.keystoneTier === 30
                                  ? 'bg-[#2a1d0a] border-[#e5bc5c] text-[#f3cf77]'
                                  : node.keystoneTier === 20
                                    ? 'bg-[#23182e] border-[#a78bfa]/80 text-[#d8c4ff]'
                                    : 'bg-[#0e2629] border-[#4cf2df]/80 text-[#7bf7e9]'
                              }`}
                            >
                              {node.keystoneTier === 30 ? (
                                <Crown className="w-2.5 h-2.5" />
                              ) : node.activeSkill ? (
                                <Star className="w-2.5 h-2.5" />
                              ) : (
                                <Sparkles className="w-2.5 h-2.5" />
                              )}
                              Palier {node.keystoneTier}
                            </span>
                            <span className="text-[9px] font-sans font-bold text-parchment/70 tabular-nums">
                              {node.cost} pt{node.cost > 1 ? 's' : ''}
                            </span>
                          </div>
                        )}

                        <div className="flex items-start justify-between gap-1">
                          <span className="font-serif text-[11.5px] font-bold leading-tight">
                            {node.name}
                          </span>
                          <span className="shrink-0 mt-0.5">
                            {isUnlocked ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#4cf2df]" />
                            ) : check.canUnlock ? (
                              <Plus className="w-3.5 h-3.5 text-[#e5bc5c]" />
                            ) : (
                              <Lock className="w-3 h-3 text-parchment/40" />
                            )}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-1 mt-1 text-[9.5px] font-sans text-parchment/60">
                          <span className="truncate">
                            {node.activeSkill
                              ? `Actif · ${node.activeSkill.apCost} PA`
                              : TALENT_KIND_LABELS[node.kind]}
                          </span>
                          {!isKeystone && (
                            <span className="shrink-0 tabular-nums">
                              Niv.{node.minLevel} · {node.cost}pt
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050709]/82 backdrop-blur-[2px] p-2 sm:p-3.5 select-none">
      <div
        className="absolute inset-0"
        onClick={() => {
          soundEngine.playUiClick();
          toggleCharacterSheet(false);
        }}
      />

      <div className="relative z-10 bd-panel-parchment w-full max-w-6xl max-h-[94vh] flex flex-col border-[#e5bc5c]/65 overflow-hidden">
        {/* Top Header */}
        <header className="px-4 py-3 border-b border-[#3a3328] bg-[#0d1114]/96 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 border-2 flex items-center justify-center shrink-0"
              style={{
                borderColor: classCfg.colors.magic,
                backgroundColor: classCfg.colors.cloak,
              }}
            >
              <Shield className="w-5 h-5" style={{ color: classCfg.colors.magic }} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-serif text-base sm:text-lg font-extrabold text-[#f2e8d5] truncate">
                  {classCfg.name}
                </h2>
                <span className="px-2 py-0.5 text-[10.5px] font-sans font-extrabold uppercase bg-[#241b0d] border border-[#e5bc5c]/75 text-[#f2cf78] tabular-nums">
                  Niv. {level} / {maxLevelCap}
                </span>
                <span className="px-2 py-0.5 text-[10px] font-sans font-semibold bg-[#102226] border border-[#4cf2df]/55 text-[#88f7eb] tabular-nums">
                  Rang {rank}/{MAX_RANK}
                </span>
                {ngPlusUnlocked && (
                  <span className="px-1.5 py-0.5 text-[9.5px] font-sans font-extrabold uppercase bg-[#2a1636] border border-[#c084fc]/70 text-[#e4c2ff]">
                    Annwn+
                  </span>
                )}
              </div>
              <p className="text-[11.5px] font-body italic text-parchment/70 truncate mt-0.5">
                {classCfg.subtitle} · {classCfg.epithet}
              </p>
            </div>
          </div>

          {/* XP Progress + Points + Écus + Close */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
            {/* Compact XP Bar */}
            <div className="w-40 sm:w-48">
              <div className="flex items-center justify-between text-[10px] font-sans text-parchment/75 tabular-nums mb-0.5">
                <span>Expérience</span>
                <span>
                  {levelProgress.isMaxLevel
                    ? `${levelProgress.xp} XP (MAX)`
                    : `${levelProgress.xpIntoLevel} / ${
                        (levelProgress.nextLevelXp ?? levelProgress.xp) -
                        levelProgress.currentFloorXp
                      } XP`}
                </span>
              </div>
              <div className="h-2 bg-[#161b1e] border border-[#3a4348] overflow-hidden">
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${Math.round(levelProgress.progressRatio * 100)}%`,
                    background:
                      'linear-gradient(90deg, #32b8ab 0%, #4cf2df 65%, #e5bc5c 100%)',
                  }}
                />
              </div>
            </div>

            {/* Available Points Badges */}
            <div className="flex items-center gap-1.5">
              <span
                className={`px-2 py-1 text-[10.5px] font-sans font-bold border tabular-nums ${
                  statPoints > 0
                    ? 'bg-[#2a1f0c] border-[#e5bc5c] text-[#f7d887]'
                    : 'bg-[#12171a] border-[#2d353b] text-parchment/55'
                }`}
              >
                +{statPoints} Attr.
              </span>
              <span
                className={`px-2 py-1 text-[10.5px] font-sans font-bold border tabular-nums ${
                  talentPoints > 0
                    ? 'bg-[#0d272a] border-[#4cf2df] text-[#8efaf0]'
                    : 'bg-[#12171a] border-[#2d353b] text-parchment/55'
                }`}
              >
                +{talentPoints} Tal.
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-sans font-bold bg-[#1c160b] border border-[#c89b4b]/65 text-[#ecc674] tabular-nums">
                <Coins className="w-3.5 h-3.5 text-[#e5bc5c]" />
                {ecus}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                toggleCharacterSheet(false);
              }}
              className="bd-button px-2.5 py-1.5 bg-[#1b1f23] hover:bg-[#272d33] text-parchment text-xs font-sans font-semibold inline-flex items-center gap-1.5"
            >
              <X className="w-3.5 h-3.5" />
              <span>Fermer</span>
              <span className="text-[10px] text-parchment/50 hidden sm:inline">
                [{isGamepad ? glyph('cancel') : 'ESC'}]
              </span>
            </button>
          </div>
        </header>

        {/* Mastery Strip */}
        <div className="px-4 py-1.5 bg-[#121619] border-b border-[#2a3136] flex flex-wrap items-center justify-between gap-2 text-[11px] font-sans shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Award
              className={`w-3.5 h-3.5 shrink-0 ${
                masteryUnlocked ? 'text-[#e5bc5c]' : 'text-parchment/40'
              }`}
            />
            <span className="font-semibold text-[#ece3d0] shrink-0">
              Maîtrise de Classe : {mastery.name}
            </span>
            <span className="text-parchment/65 truncate hidden md:inline">
              — {mastery.description}
            </span>
          </div>
          <span
            className={`px-2 py-[1px] text-[10px] font-bold uppercase border shrink-0 ${
              masteryUnlocked
                ? 'bg-[#241c0d] border-[#e5bc5c]/80 text-[#f3cf77]'
                : 'bg-[#171c20] border-[#384148] text-parchment/50'
            }`}
          >
            {masteryUnlocked
              ? 'Active'
              : `Débloquée au Rang ${CLASS_MASTERY_UNLOCK_RANK}`}
          </span>
        </div>

        {/* Mobile Section Switcher */}
        <div className="flex lg:hidden border-b border-[#2a3136] bg-[#0e1215] shrink-0">
          <button
            type="button"
            onClick={() => setMobileSection('stats')}
            className={`flex-1 py-2 text-xs font-serif font-bold uppercase tracking-wider border-b-2 ${
              mobileSection === 'stats'
                ? 'border-[#e5bc5c] text-[#f3cf77] bg-[#1a1610]'
                : 'border-transparent text-parchment/60'
            }`}
          >
            Attributs & Stats ({statPoints})
          </button>
          <button
            type="button"
            onClick={() => setMobileSection('talents')}
            className={`flex-1 py-2 text-xs font-serif font-bold uppercase tracking-wider border-b-2 ${
              mobileSection === 'talents'
                ? 'border-[#4cf2df] text-[#8efaf0] bg-[#0e1f22]'
                : 'border-transparent text-parchment/60'
            }`}
          >
            Arbres de Talents ({talentPoints})
          </button>
        </div>

        {/* Main Content Grid */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* LEFT PANE: 5 Attributes + Derived Stats + Meal Buff + Respec */}
          <aside
            className={`w-full lg:w-[375px] shrink-0 border-r border-[#2d3439] bg-[#0f1316]/95 overflow-y-auto p-3.5 space-y-3.5 ${
              mobileSection === 'stats' ? 'block' : 'hidden lg:block'
            }`}
          >
            {/* 5 Attributes */}
            <section className="bd-panel p-3 space-y-2">
              <div className="flex items-center justify-between border-b border-[#293036] pb-1.5">
                <h3 className="font-serif text-xs font-extrabold uppercase tracking-wider text-[#e5bc5c]">
                  Les 5 Attributs
                </h3>
                <span className="text-[11px] font-sans font-bold text-[#f3cf77] tabular-nums">
                  {statPoints > 0
                    ? `${statPoints} pt${statPoints > 1 ? 's' : ''} libre${
                        statPoints > 1 ? 's' : ''
                      }`
                    : 'Tous investis'}
                </span>
              </div>

              <div className="space-y-1.5">
                {HERO_ATTRIBUTE_IDS.map((attrId) => {
                  const meta = HERO_ATTRIBUTE_META[attrId];
                  const baseVal = derived.baseAttributes[attrId];
                  const allocVal = derived.allocatedAttributes[attrId];
                  const effectiveVal = derived.effectiveAttributes[attrId];
                  const extraBonus = effectiveVal - baseVal - allocVal;

                  return (
                    <div
                      key={attrId}
                      className="px-2.5 py-2 bg-[#12171b] border border-[#283137] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rotate-45 border border-black shrink-0"
                            style={{ backgroundColor: meta.accentColor }}
                          />
                          <span className="font-serif text-xs font-bold text-[#ece3d0]">
                            {meta.name}
                          </span>
                          <span className="text-[9.5px] font-sans text-parchment/45 uppercase">
                            {meta.shortLabel}
                          </span>
                        </div>
                        <p className="text-[10px] font-sans text-parchment/60 leading-snug mt-0.5 truncate" title={meta.effects.join(' · ')}>
                          {meta.effects[0]}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right tabular-nums leading-tight">
                          <div className="font-serif text-base font-extrabold text-[#f5ecd9]">
                            {effectiveVal}
                          </div>
                          <div className="text-[9px] font-sans text-parchment/55">
                            {baseVal}
                            {allocVal > 0 && (
                              <span className="text-[#e5bc5c]"> +{allocVal}</span>
                            )}
                            {extraBonus > 0 && (
                              <span className="text-[#4cf2df]"> +{extraBonus}</span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={statPoints <= 0}
                          onClick={() => handleAllocate(attrId)}
                          title={`Investir +1 en ${meta.name}`}
                          className={`bd-button w-7 h-7 flex items-center justify-center text-xs font-sans font-extrabold ${
                            statPoints > 0
                              ? 'bg-[#2a1f0c] border-[#e5bc5c] text-[#f7d887] hover:bg-[#3a2b10]'
                              : 'bg-[#15191c] border-[#262c31] text-parchment/30 cursor-not-allowed'
                          }`}
                        >
                          +1
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Derived Stats Summary */}
            <section className="bd-panel p-3 space-y-2.5">
              <h3 className="font-serif text-xs font-extrabold uppercase tracking-wider text-[#4cf2df] border-b border-[#293036] pb-1.5">
                Stats Dérivées & Affinités
              </h3>

              <div className="grid grid-cols-2 gap-1.5 text-[11px] font-sans">
                <div className="px-2 py-1.5 bg-[#12171b] border border-[#283137] flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-parchment/70">
                    <Heart className="w-3 h-3 text-[#e06b5c]" />
                    PV Max
                  </span>
                  <strong className="text-[#f4ead8] tabular-nums">
                    {hp}/{maxHp}
                  </strong>
                </div>
                <div className="px-2 py-1.5 bg-[#12171b] border border-[#283137] flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-parchment/70">
                    <Swords className="w-3 h-3 text-[#e5bc5c]" />
                    ATK Bonus
                  </span>
                  <strong className="text-[#f4ead8] tabular-nums">
                    +{derived.equipmentBonuses.atkBonus ?? 0}
                    {(derived.equipmentBonuses.atkMultiplierBonus ?? 0) > 0
                      ? ` (+${Math.round(
                          (derived.equipmentBonuses.atkMultiplierBonus ?? 0) * 100
                        )}%)`
                      : ''}
                  </strong>
                </div>
                <div className="px-2 py-1.5 bg-[#12171b] border border-[#283137] flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-parchment/70">
                    <Zap className="w-3 h-3 text-[#f59e0b]" />
                    Brisure
                  </span>
                  <strong className="text-[#f4ead8] tabular-nums">
                    +{derived.equipmentBonuses.breakBonus ?? 0}
                  </strong>
                </div>
                <div className="px-2 py-1.5 bg-[#12171b] border border-[#283137] flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-parchment/70">
                    <Shield className="w-3 h-3 text-[#7eb8ff]" />
                    Défense
                  </span>
                  <strong className="text-[#f4ead8] tabular-nums">
                    +{derived.equipmentBonuses.defenseBonus ?? 0}
                  </strong>
                </div>
                <div className="px-2 py-1.5 bg-[#12171b] border border-[#283137] flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-parchment/70">
                    <Flame className="w-3 h-3 text-[#ef8636]" />
                    Critique
                  </span>
                  <strong className="text-[#f4ead8] tabular-nums">
                    +{Math.round(derived.critDamageBonus * 100)}%
                  </strong>
                </div>
                <div className="px-2 py-1.5 bg-[#12171b] border border-[#283137] flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-parchment/70">
                    <Wind className="w-3 h-3 text-[#4cf2df]" />
                    Parade/Esq.
                  </span>
                  <strong className="text-[#f4ead8] tabular-nums text-[10px]">
                    +{Math.round(derived.parryBonusSec * 1000)}ms / +
                    {Math.round(derived.dodgeBonusSec * 1000)}ms
                  </strong>
                </div>
              </div>

              {/* 5 Breton Domains */}
              <div>
                <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/55 mb-1">
                  Affinités des 5 Domaines Bretons
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {COMBAT_DOMAIN_IDS.map((domainId: CombatDomainId) => {
                    const meta = COMBAT_DOMAIN_META[domainId];
                    const mult = derived.domainAffinities[domainId] ?? 1;
                    const pct = Math.round((mult - 1) * 100);
                    return (
                      <div
                        key={domainId}
                        title={`${meta.name} : ${meta.shortEffect}`}
                        className="px-1 py-1 bg-[#12171b] border text-center"
                        style={{ borderColor: `${meta.accentColor}65` }}
                      >
                        <div
                          className="text-[9px] font-sans font-bold uppercase truncate"
                          style={{ color: meta.accentColor }}
                        >
                          {meta.name}
                        </div>
                        <div className="text-[10.5px] font-sans font-extrabold text-[#ece3d0] tabular-nums">
                          {pct >= 0 ? `+${pct}%` : `${pct}%`}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Social & Naval Modifiers */}
              <div className="flex flex-wrap gap-1.5 text-[10px] font-sans">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#1b1710] border border-[#e5bc5c]/45 text-[#edd18a]">
                  <MessageSquareQuote className="w-3 h-3" />
                  Joute +{derived.joustVerveBonus}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#1b1710] border border-[#e5bc5c]/45 text-[#edd18a]">
                  <Coins className="w-3 h-3" />
                  Remise -{derived.shopDiscountPct}%
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#0f1d22] border border-[#48c6d8]/45 text-[#9ee8f2]">
                  <Anchor className="w-3 h-3" />
                  Mer +{derived.seaSpeedBonusPct}%
                  {derived.holdSlotBonus > 0 ? ` · Cale +${derived.holdSlotBonus}` : ''}
                </span>
                {derived.ecusGainBonusPct > 0 && (
                  <span className="px-2 py-0.5 bg-[#1b1710] border border-[#c89b4b]/45 text-[#ecc674]">
                    Écus +{derived.ecusGainBonusPct}%
                  </span>
                )}
                {derived.xpGainBonusPct > 0 && (
                  <span className="px-2 py-0.5 bg-[#112224] border border-[#4cf2df]/45 text-[#88f7eb]">
                    XP +{derived.xpGainBonusPct}%
                  </span>
                )}
                {derived.veilResistPct > 0 && (
                  <span className="px-2 py-0.5 bg-[#1c1629] border border-[#a78bfa]/50 text-[#d8c4ff]">
                    Voile -{derived.veilResistPct}%
                  </span>
                )}
              </div>

              {/* Active Meal Buff */}
              {activeMealBuff &&
                activeMealBuff.remainingCombats > 0 &&
                activeMealBuff.remainingHours > 0 && (
                  <div className="p-2 bg-[#1c160d] border border-[#c89b4b]/60 text-[10.5px] font-sans">
                    <div className="flex items-center justify-between gap-2 text-[#f3cf77] font-bold">
                      <span className="inline-flex items-center gap-1.5 truncate">
                        <Utensils className="w-3.5 h-3.5 shrink-0" />
                        {activeMealBuff.name}
                      </span>
                      <span className="text-[9.5px] text-parchment/70 tabular-nums shrink-0">
                        {activeMealBuff.remainingCombats} comb. ·{' '}
                        {Math.ceil(activeMealBuff.remainingHours)}h
                      </span>
                    </div>
                    <div className="text-parchment/75 mt-0.5">
                      {[
                        activeMealBuff.maxHpPct > 0
                          ? `+${activeMealBuff.maxHpPct}% PV`
                          : null,
                        activeMealBuff.atkPct > 0
                          ? `+${activeMealBuff.atkPct}% ATK`
                          : null,
                        activeMealBuff.defenseBonus > 0
                          ? `+${activeMealBuff.defenseBonus} DEF`
                          : null,
                        activeMealBuff.veilResistPct > 0
                          ? `-${activeMealBuff.veilResistPct}% Voile`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                )}

              {/* Unlocked Active Talent Skills */}
              {derived.unlockedActiveSkills.length > 0 && (
                <div className="pt-1 border-t border-[#252c31]">
                  <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/55 mb-1">
                    Compétences Débloquées par Talents
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {derived.unlockedActiveSkills.map((skillId) => {
                      const sourceTalent = branches
                        .flatMap((b) => b.nodes)
                        .find((n) => n.activeSkill?.id === skillId);
                      return (
                        <span
                          key={skillId}
                          className="px-2 py-0.5 text-[10px] font-sans font-semibold bg-[#0f2427] border border-[#4cf2df]/60 text-[#8efaf0]"
                        >
                          ★ {sourceTalent?.activeSkill?.name ?? skillId}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Respec Box */}
            <section className="bd-panel p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="font-serif text-xs font-bold text-[#ece3d0]">
                    Réinitialisation (Respec)
                  </h4>
                  <p className="text-[10px] font-sans text-parchment/60">
                    Rembourse {spentStatPoints} attr. et {spentTalentPoints} tal. dépensés
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!hasSpentPoints || !canAffordRespec}
                  onClick={handleRespec}
                  className={`bd-button px-2.5 py-1.5 text-[11px] font-sans font-bold inline-flex items-center gap-1.5 shrink-0 ${
                    hasSpentPoints && canAffordRespec
                      ? 'bg-[#2a1d0d] border-[#e5bc5c] text-[#f5d484] hover:bg-[#3a2811]'
                      : 'bg-[#15191c] border-[#293036] text-parchment/35 cursor-not-allowed'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{respecCost} Écus</span>
                </button>
              </div>
              {respecFeedback && (
                <p
                  className={`text-[10.5px] font-sans ${
                    respecFeedback.tone === 'ok'
                      ? 'text-[#6ee7b7]'
                      : 'text-[#f87171]'
                  }`}
                >
                  {respecFeedback.text}
                </p>
              )}
            </section>
          </aside>

          {/* RIGHT PANE: Interactive 3-Branch Talent Tree + Selected Node Inspector */}
          <main
            className={`flex-1 min-w-0 flex flex-col bg-[#0b0f12]/90 overflow-hidden ${
              mobileSection === 'talents' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            {/* 3 Branches Grid */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <h3 className="font-serif text-xs sm:text-sm font-extrabold uppercase tracking-wider text-[#ece3d0]">
                  Arbre de Talents — 3 Branches ({unlockedTalents.length}/
                  {branches.reduce((acc, b) => acc + b.nodes.length, 0)})
                </h3>
                <div className="flex items-center gap-2 text-[10px] font-sans text-parchment/65">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 bg-[#4cf2df] inline-block" /> Débloqué
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 bg-[#e5bc5c] inline-block" /> Disponible
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 bg-[#374147] inline-block" /> Verrouillé
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {branches.map((branch) => renderBranchTree(branch))}
              </div>
            </div>

            {/* Selected Talent Inspector Footer */}
            {selectedTalent && (
              <div className="px-4 py-3 border-t border-[#3a3328] bg-[#111518]/98 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shrink-0">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-serif text-sm sm:text-base font-extrabold text-[#f4ead8]">
                      {selectedTalent.name}
                    </h4>
                    <span className="px-1.5 py-0.5 text-[10px] font-sans font-bold uppercase bg-[#1c2328] border border-[#3a454d] text-parchment/80">
                      {TALENT_KIND_LABELS[selectedTalent.kind]}
                    </span>
                    <span className="text-[10.5px] font-sans text-parchment/65 tabular-nums">
                      Niv. min {selectedTalent.minLevel} · Coût {selectedTalent.cost} pt
                      {selectedTalent.cost > 1 ? 's' : ''}
                    </span>
                    {selectedTalent.keystoneTier && (
                      <span className="px-1.5 py-0.5 text-[10px] font-sans font-extrabold uppercase bg-[#271c0c] border border-[#e5bc5c]/80 text-[#f3cf77]">
                        Palier {selectedTalent.keystoneTier}
                      </span>
                    )}
                  </div>

                  <p className="text-xs font-body text-parchment/85 leading-snug">
                    {selectedTalent.description}
                  </p>

                  {selectedTalent.activeSkill && (
                    <p className="text-[11px] font-sans text-[#7bf7e9]">
                      <strong>Compétence active :</strong>{' '}
                      {selectedTalent.activeSkill.name} (
                      {COMBAT_DOMAIN_META[selectedTalent.activeSkill.domain].name},{' '}
                      {selectedTalent.activeSkill.apCost} PA) —{' '}
                      {selectedTalent.activeSkill.summary}
                    </p>
                  )}

                  {selectedTalent.requires.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-sans pt-0.5">
                      <span className="text-parchment/55">Prérequis :</span>
                      {selectedTalent.requires.map((reqId) => {
                        const reqNode = getTalentById(reqId);
                        const met = unlockedTalents.includes(reqId);
                        return (
                          <span
                            key={reqId}
                            className={`px-1.5 py-[1px] border ${
                              met
                                ? 'bg-[#0e2629] border-[#4cf2df]/65 text-[#88f7eb]'
                                : 'bg-[#2a1214] border-[#b53d3d]/65 text-red-200'
                            }`}
                          >
                            {met ? '✓ ' : '✗ '}
                            {reqNode?.name ?? reqId}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="shrink-0 flex flex-col items-end gap-1 w-full sm:w-auto">
                  {selectedIsUnlocked ? (
                    <span className="px-3 py-2 bg-[#0e2629] border border-[#4cf2df]/75 text-[#8efaf0] text-xs font-serif font-bold uppercase tracking-wider inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      Débloqué
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={!selectedUnlockCheck?.canUnlock}
                        onClick={() => handleUnlockTalent(selectedTalent.id)}
                        className={`bd-button px-4 py-2 text-xs font-serif font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 w-full sm:w-auto ${
                          selectedUnlockCheck?.canUnlock
                            ? 'bg-[#2a1f0c] border-[#e5bc5c] text-[#f7d887] hover:bg-[#3a2a10]'
                            : 'bg-[#161a1e] border-[#2d353b] text-parchment/40 cursor-not-allowed'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          Débloquer ({selectedTalent.cost} pt
                          {selectedTalent.cost > 1 ? 's' : ''})
                        </span>
                      </button>
                      {selectedUnlockCheck && !selectedUnlockCheck.canUnlock && (
                        <span className="text-[10px] font-sans text-amber-300/80 text-right">
                          {formatUnlockReason(selectedUnlockCheck)}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
