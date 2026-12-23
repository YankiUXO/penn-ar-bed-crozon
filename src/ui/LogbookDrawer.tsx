import React, { useState } from 'react';
import {
  Award,
  Backpack,
  Bell,
  BookOpen,
  CheckCircle2,
  Circle,
  Compass,
  FlaskConical,
  Gem,
  Lock,
  ScrollText,
  Sparkles,
  X,
} from 'lucide-react';
import {
  BOUNTY_LIST,
  BountyStatus,
  countFinistereSeals,
  getBountyStatus,
} from '../config/bounties';
import { CHARACTER_CLASSES } from '../config/classes';
import {
  CONSUMABLE_LIST,
  CONSUMABLE_MAX_CARRY,
} from '../config/consumables';
import { LORE_STELES, WAYSIDE_SITES, WORLD_REGIONS } from '../config/crozonWorld';
import { ESSENCE_YS_META, FORAGE_MATERIAL_LIST } from '../config/foraging';
import {
  getClassWeaponTitle,
  getWeaponUpgradeStats,
} from '../config/forging';
import { CLASS_MASTERIES, getRankProgress, MAX_RANK } from '../config/progression';
import { RELIC_LIST, RELICS_CATALOG } from '../config/relics';
import { HIDDEN_COVES } from '../config/seaEvents';
import { WORLD_SECRETS } from '../config/worldSecrets';
import { soundEngine } from '../engine/audio/soundEngine';
import { useInputPrompts } from '../engine/input/inputManager';
import { LogbookEntry, useGameStore } from '../state/gameStore';

type LogbookTab = 'quests' | 'relics' | 'chronicles';

const CATEGORY_LABELS: Record<LogbookEntry['category'], string> = {
  exploration: 'Exploration',
  ritual: 'Rituel',
  navigation: 'Navigation',
  yann: 'Yann le Veilleur',
  combat: 'Annwn',
};

const BOUNTY_STATUS_META: Record<
  BountyStatus,
  { label: string; className: string }
> = {
  available: {
    label: 'Disponible',
    className: 'bg-[#121619]/90 border-[#4e575b] text-parchment/75',
  },
  active: {
    label: 'Accepté',
    className: 'bg-[#0e2326]/90 border-[#5ccbc2]/55 text-[#7de0d8]',
  },
  ready: {
    label: 'Prêt',
    className: 'bg-[#2b200d]/95 border-[#e6c47c] text-[#f2d68d] animate-pulse',
  },
  completed: {
    label: 'Purifié',
    className: 'bg-[#211a0e]/90 border-[#c89b4b]/60 text-[#e6c47c]',
  },
  locked: {
    label: 'Verrouillé',
    className: 'bg-[#0c1013]/85 border-parchment/15 text-parchment/45',
  },
};

export const LogbookDrawer: React.FC = () => {
  const logbookOpen = useGameStore((s) => s.logbookOpen);
  const toggleLogbook = useGameStore((s) => s.toggleLogbook);
  const mode = useGameStore((s) => s.mode);
  const classId = useGameStore((s) => s.classId);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const xp = useGameStore((s) => s.xp);
  const rank = useGameStore((s) => s.rank);
  const consumables = useGameStore((s) => s.consumables);
  const purifiedWaysides = useGameStore((s) => s.purifiedWaysides);
  const forageMaterials = useGameStore((s) => s.forageMaterials);
  const essenceYs = useGameStore((s) => s.essenceYs);
  const weaponUpgradeTier = useGameStore((s) => s.weaponUpgradeTier);
  const unlockedSecretIds = useGameStore((s) => s.unlockedSecretIds);
  const discoveredCoveIds = useGameStore((s) => s.discoveredCoveIds);
  const useExplorationCidre = useGameStore((s) => s.useExplorationCidre);
  const logbook = useGameStore((s) => s.logbook);
  const inventory = useGameStore((s) => s.inventory);
  const relics = useGameStore((s) => s.relics);
  const readSteles = useGameStore((s) => s.readSteles);
  const menhirActivated = useGameStore((s) => s.menhirActivated);
  const bossDefeated = useGameStore((s) => s.bossDefeated);
  const openSeaUnlocked = useGameStore((s) => s.openSeaUnlocked);
  const penHirCleared = useGameStore((s) => s.penHirCleared);
  const yeunElezCleared = useGameStore((s) => s.yeunElezCleared);
  const rochRuzCleared = useGameStore((s) => s.rochRuzCleared);
  const acceptedBounties = useGameStore((s) => s.acceptedBounties);
  const braspartsBellRung = useGameStore((s) => s.braspartsBellRung);

  const [activeTab, setActiveTab] = useState<LogbookTab>('quests');
  const { glyph } = useInputPrompts();

  if (!logbookOpen) return null;

  const bountyProgress = {
    penHirCleared,
    yeunElezCleared,
    rochRuzCleared,
    acceptedBounties,
    braspartsBellRung,
  };
  const sealsCount = countFinistereSeals(bountyProgress);
  const regionalBounties = BOUNTY_LIST.filter((b) => !b.isMainCall);
  const bellReady = sealsCount >= 3 && !braspartsBellRung;
  const rankInfo = getRankProgress(xp);
  const cls = CHARACTER_CLASSES[classId];
  const weaponTitle = getClassWeaponTitle(classId, weaponUpgradeTier);
  const weaponStats = getWeaponUpgradeStats(weaponUpgradeTier);
  const rank3Skill = cls.battleSkills[2];
  const mastery = CLASS_MASTERIES[classId];
  const canDrinkCidre =
    mode === 'FOOT' && hp < maxHp && (consumables.cidre_ker_ys ?? 0) > 0;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#06080a]/65 backdrop-blur-[2px]">
      <div
        className="flex-1"
        onClick={() => {
          soundEngine.playUiClick();
          toggleLogbook(false);
        }}
      />
      <aside className="bd-panel-parchment w-full max-w-md h-full flex flex-col border-r-0 border-y-0">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#343c40] bg-[#090c0e]/85 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-[#c89b4b]" />
            <div>
              <h2 className="font-serif text-lg font-bold text-[#e6dcc8] leading-tight">
                Carnet de Bord
              </h2>
              <p className="text-xs italic text-parchment/60">
                Finistère · Quêtes, Reliques &amp; Chroniques
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleLogbook(false);
            }}
            className="bd-button p-1.5 bg-[#12171a] hover:bg-[#1e262b] text-parchment"
            aria-label="Fermer le carnet"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Tab Switcher */}
        <nav className="grid grid-cols-3 border-b border-[#343c40] bg-[#0c0f12]/95 shrink-0">
          {(
            [
              { id: 'quests', label: 'Quêtes & Avis', icon: Bell },
              { id: 'relics', label: 'Reliques & Stèles', icon: Gem },
              { id: 'chronicles', label: 'Chroniques', icon: Compass },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  setActiveTab(id);
                }}
                className={`py-2.5 px-1.5 text-[11px] font-sans font-semibold flex flex-col items-center justify-center gap-1 border-b-2 transition-colors ${
                  isActive
                    ? 'bg-[#1a150e]/90 border-[#c89b4b] text-[#e6c47c]'
                    : 'bg-transparent border-transparent text-parchment/60 hover:text-parchment/85 hover:bg-[#121619]/70'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="truncate max-w-full">{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {activeTab === 'quests' && (
            <>
              {/* Rang, XP & Maîtrise */}
              <section className="p-3 border border-[#c89b4b]/50 bg-[#12100b]/90 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Award className="w-4 h-4 text-[#c89b4b] shrink-0" />
                    <h3 className="font-serif text-sm font-bold text-[#ece3d0]">
                      Rang, XP &amp; Maîtrise
                    </h3>
                  </div>
                  <span className="px-2 py-0.5 bg-[#231b0d] border border-[#c89b4b]/65 text-[10px] font-sans font-bold uppercase text-[#f0d388] tabular-nums shrink-0">
                    Rang {rank} / {MAX_RANK}
                  </span>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px] font-sans text-parchment/75 tabular-nums">
                    <span>
                      Expérience : <strong className="text-[#e6c47c]">{xp} XP</strong>
                    </span>
                    <span>
                      {rankInfo.nextRankXp !== null
                        ? `Prochain rang : ${rankInfo.nextRankXp} XP`
                        : 'Rang maximal atteint'}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-[#07090b] border border-[#343c40] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#8b6826] via-[#c89b4b] to-[#5ccbc2] transition-all duration-300"
                      style={{
                        width: `${Math.max(4, Math.min(100, rankInfo.progressRatio * 100))}%`,
                      }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-sans text-parchment/60 tabular-nums">
                    <span>
                      +8% PV / +6% ATQ par rang (×{rankInfo.hpMultiplier.toFixed(2)} PV · ×
                      {rankInfo.atkMultiplier.toFixed(2)} ATQ)
                    </span>
                    <span className="text-[#9ce3dc]">
                      Pierres &amp; Dolmens : {purifiedWaysides.length}/{WAYSIDE_SITES.length}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-parchment/10">
                  <div
                    className={`p-2 border text-[10px] font-sans ${
                      rank >= 3
                        ? 'bg-[#0d2224]/85 border-[#5ccbc2]/55 text-[#9ce3dc]'
                        : 'bg-[#0a0d0f]/80 border-[#2b3236] text-parchment/55'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 font-bold uppercase tracking-wider text-[9px]">
                      <span>Comp. Rang 3</span>
                      {rank >= 3 ? (
                        <CheckCircle2 className="w-3 h-3 text-[#5ccbc2] shrink-0" />
                      ) : (
                        <Lock className="w-3 h-3 text-parchment/40 shrink-0" />
                      )}
                    </div>
                    <div className="font-serif text-[11px] font-bold mt-0.5 text-[#e6dcc8]">
                      {rank3Skill ? rank3Skill.name : 'Technique ultime'}
                    </div>
                  </div>
                  <div
                    className={`p-2 border text-[10px] font-sans ${
                      rank >= 5
                        ? 'bg-[#221a0c]/90 border-[#c89b4b]/65 text-[#f0d388]'
                        : 'bg-[#0a0d0f]/80 border-[#2b3236] text-parchment/55'
                    }`}
                    title={mastery.description}
                  >
                    <div className="flex items-center justify-between gap-1 font-bold uppercase tracking-wider text-[9px]">
                      <span>Maîtrise Rang 5</span>
                      {rank >= 5 ? (
                        <CheckCircle2 className="w-3 h-3 text-[#c89b4b] shrink-0" />
                      ) : (
                        <Lock className="w-3 h-3 text-parchment/40 shrink-0" />
                      )}
                    </div>
                    <div className="font-serif text-[11px] font-bold mt-0.5 text-[#e6dcc8]">
                      {mastery.name}
                    </div>
                    <div className="text-[9.5px] font-body leading-tight mt-0.5 opacity-85">
                      {mastery.description}
                    </div>
                  </div>
                </div>
              </section>

              {/* V15 Besace & Forge Strip */}
              <section className="p-3 border border-[#5ccbc2]/45 bg-[#0b1215]/90 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-sans uppercase tracking-[0.16em] text-[#e6c47c] font-semibold min-w-0">
                    <Sparkles className="w-3.5 h-3.5 text-[#5ccbc2] shrink-0" />
                    <span className="truncate">Besace &amp; Forge</span>
                  </div>
                  <span
                    title={ESSENCE_YS_META.sourceHint}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#0e2326]/90 border border-[#5ccbc2]/60 text-[10px] font-sans font-bold text-[#8cf3ea] tabular-nums shrink-0"
                  >
                    <span
                      className="w-2 h-2 rotate-45 border border-black shrink-0"
                      style={{ backgroundColor: ESSENCE_YS_META.accentColor }}
                    />
                    {essenceYs} Essence d&apos;Ys
                  </span>
                </div>

                {/* Current Weapon & Upgrade Tier (+0..+3) */}
                <div className="px-2.5 py-1.5 bg-[#12100b]/90 border border-[#c89b4b]/45 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-serif text-xs font-bold text-[#ece3d0] truncate">
                      {weaponTitle}
                    </div>
                    <div className="text-[10px] font-sans text-parchment/65">
                      {weaponUpgradeTier > 0
                        ? `${weaponStats.title} · +${weaponStats.atkBonus} ATQ / +${weaponStats.breakBonus} Brisure`
                        : "Trempez votre arme auprès d'un sanctuaire (Katell, Taverne, Ronan)"}
                    </div>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 text-[10px] font-sans font-extrabold uppercase border shrink-0 tabular-nums ${
                      weaponUpgradeTier > 0
                        ? 'bg-[#231b0d] border-[#c89b4b]/70 text-[#f2d68d]'
                        : 'bg-[#0c1013] border-[#343c40] text-parchment/60'
                    }`}
                  >
                    {weaponUpgradeTier > 0 ? `+${weaponUpgradeTier}` : '+0'}
                  </span>
                </div>

                {/* 4 Regional Forage Materials */}
                <div className="grid grid-cols-4 gap-1.5">
                  {FORAGE_MATERIAL_LIST.map((mat) => {
                    const qty = forageMaterials[mat.id] ?? 0;
                    return (
                      <div
                        key={mat.id}
                        title={`${mat.name} — ${mat.regionHint}`}
                        className="px-1.5 py-1 bg-[#090c0e]/90 border border-[#2c3539] text-center"
                      >
                        <div className="flex items-center justify-center gap-1">
                          <span
                            className="w-2 h-2 rounded-full border border-black shrink-0"
                            style={{ backgroundColor: mat.accentColor }}
                          />
                          <span className="text-[11px] font-sans font-bold text-[#e6dcc8] tabular-nums">
                            {qty}
                          </span>
                        </div>
                        <div className="text-[9px] font-sans text-parchment/65 truncate mt-0.5">
                          {mat.shortLabel}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* V15 Overworld Exploration Counters: Secrets & Hidden Coves */}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-parchment/10 text-[10px] font-sans tabular-nums">
                  <span className="text-[#9ce3dc]">
                    Secrets du Finistère :{' '}
                    <strong className="text-[#e6dcc8]">
                      {unlockedSecretIds.length}/{WORLD_SECRETS.length}
                    </strong>
                  </span>
                  <span className="text-[#dfc083]">
                    Criques cachées :{' '}
                    <strong className="text-[#e6dcc8]">
                      {discoveredCoveIds.length}/{HIDDEN_COVES.length}
                    </strong>
                  </span>
                </div>
              </section>

              {/* Besace de Provisions */}
              <section className="p-3 border border-[#3a4a4e]/80 bg-[#0d1114]/90 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-sans uppercase tracking-[0.16em] text-[#5ccbc2] font-semibold">
                    <FlaskConical className="w-4 h-4" />
                    <span>Besace de Provisions</span>
                  </div>
                  <span className="text-[10px] font-sans text-parchment/60 tabular-nums">
                    Max {CONSUMABLE_MAX_CARRY} / type
                  </span>
                </div>

                <div className="space-y-1.5">
                  {CONSUMABLE_LIST.map((def) => {
                    const count = consumables[def.id] ?? 0;
                    const isCidre = def.id === 'cidre_ker_ys';
                    return (
                      <div
                        key={def.id}
                        className="px-2.5 py-1.5 bg-[#090c0e]/90 border border-[#2c3438] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-full shrink-0 border border-black"
                              style={{ backgroundColor: def.accentColor }}
                            />
                            <span className="font-serif text-xs font-bold text-[#e6dcc8]">
                              {def.name}
                            </span>
                          </div>
                          <p className="text-[10.5px] font-body text-parchment/70 leading-tight mt-0.5">
                            {def.description}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-sans font-bold tabular-nums border ${
                              count > 0
                                ? 'bg-[#17130d] border-[#c89b4b]/55 text-[#e6c47c]'
                                : 'bg-[#0a0d0f] border-[#293034] text-parchment/40'
                            }`}
                          >
                            {count}/{CONSUMABLE_MAX_CARRY}
                          </span>
                          {isCidre && (
                            <button
                              type="button"
                              disabled={!canDrinkCidre}
                              onClick={() => {
                                if (!canDrinkCidre) return;
                                soundEngine.playUiClick();
                                useExplorationCidre();
                              }}
                              title={
                                mode !== 'FOOT'
                                  ? 'Utilisable à pied'
                                  : hp >= maxHp
                                  ? 'Vitalité déjà pleine'
                                  : count <= 0
                                  ? 'Plus de Cidre en besace'
                                  : 'Boire un Cidre de Ker-Ys (+45% PV)'
                              }
                              className="bd-button px-2 py-0.5 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-sans font-bold text-[10px] uppercase disabled:bg-[#1a1f22] disabled:text-parchment/40 disabled:border-[#2c3438] disabled:cursor-not-allowed"
                            >
                              Boire
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* L'Appel de Brasparts Tracker */}
              <section
                className={`p-3.5 border space-y-3 ${
                  braspartsBellRung
                    ? 'bg-[#0e2124]/90 border-[#5ccbc2]/60'
                    : bellReady
                    ? 'bg-[#241a0b]/95 border-[#e6c47c]'
                    : 'bg-[#14110c]/90 border-[#c89b4b]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell
                      className={`w-4 h-4 ${
                        braspartsBellRung ? 'text-[#5ccbc2]' : 'text-[#c89b4b]'
                      }`}
                    />
                    <h3 className="font-serif text-sm font-bold text-[#ece3d0]">
                      L&apos;Appel de Brasparts
                    </h3>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[9.5px] font-sans font-bold uppercase border ${
                      braspartsBellRung
                        ? 'bg-[#0e2326]/90 border-[#5ccbc2]/55 text-[#7de0d8]'
                        : bellReady
                        ? 'bg-[#2e210c]/95 border-[#e6c47c] text-[#f2d68d] animate-pulse'
                        : 'bg-[#1a150e]/90 border-[#c89b4b]/50 text-[#e6c47c]'
                    }`}
                  >
                    {braspartsBellRung
                      ? 'Fin Véritable'
                      : bellReady
                      ? 'Cloche prête'
                      : `${sealsCount}/3 Sceaux`}
                  </span>
                </div>

                {/* 3-Step Progression Track */}
                <div className="grid grid-cols-3 gap-1.5 text-[10px] font-sans">
                  <div
                    className={`p-1.5 border text-center ${
                      sealsCount >= 3
                        ? 'bg-[#1d170d]/90 border-[#c89b4b]/60 text-[#e6c47c]'
                        : 'bg-[#0a0d0f]/80 border-[#2e3539] text-parchment/75'
                    }`}
                  >
                    <div className="font-bold tabular-nums">{sealsCount}/3 Sceaux</div>
                    <div className="text-[9.5px] text-parchment/55">Finistère</div>
                  </div>
                  <div
                    className={`p-1.5 border text-center ${
                      braspartsBellRung
                        ? 'bg-[#1d170d]/90 border-[#c89b4b]/60 text-[#e6c47c]'
                        : bellReady
                        ? 'bg-[#2b200d]/95 border-[#e6c47c] text-[#f2d68d]'
                        : 'bg-[#0a0d0f]/80 border-[#2e3539] text-parchment/55'
                    }`}
                  >
                    <div className="font-bold">Cloche</div>
                    <div className="text-[9.5px] text-parchment/55">
                      {braspartsBellRung ? 'Sonnée' : bellReady ? 'À sonner' : 'Verrouillée'}
                    </div>
                  </div>
                  <div
                    className={`p-1.5 border text-center ${
                      braspartsBellRung
                        ? 'bg-[#0e2326]/90 border-[#5ccbc2]/60 text-[#7de0d8]'
                        : 'bg-[#0a0d0f]/80 border-[#2e3539] text-parchment/55'
                    }`}
                  >
                    <div className="font-bold">Fin Véritable</div>
                    <div className="text-[9.5px] text-parchment/55">
                      {braspartsBellRung ? 'Ouverte' : 'Scellée'}
                    </div>
                  </div>
                </div>
              </section>

              {/* 3 Regional Bounty Cards */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-sans uppercase tracking-[0.18em] text-[#c89b4b]">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <ScrollText className="w-4 h-4" />
                    <span>Avis du Finistère</span>
                  </span>
                  <span className="text-[10.5px] text-parchment/55 normal-case tracking-normal tabular-nums">
                    {sealsCount}/3 purifiés
                  </span>
                </div>

                <div className="space-y-2">
                  {regionalBounties.map((bounty) => {
                    const status = getBountyStatus(bounty.id, bountyProgress);
                    const meta = BOUNTY_STATUS_META[status];
                    const region = WORLD_REGIONS[bounty.regionId];
                    const reward = RELICS_CATALOG[bounty.rewardRelicId];
                    return (
                      <article
                        key={bounty.id}
                        className={`p-3 border space-y-1.5 ${
                          status === 'completed'
                            ? 'bg-[#17130d]/90 border-[#c89b4b]/55'
                            : status === 'active'
                            ? 'bg-[#0d181a]/90 border-[#5ccbc2]/50'
                            : 'bg-[#0a0d0f]/80 border-[#2d3539]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-3 h-3 rounded-full border border-black ring-1 ring-parchment/30 shrink-0"
                              style={{ backgroundColor: bounty.waxColor }}
                            />
                            <h4 className="font-serif text-sm font-bold text-[#e6dcc8] truncate">
                              {bounty.title}
                            </h4>
                          </div>
                          <span
                            className={`px-1.5 py-[1px] text-[9.5px] font-sans font-bold uppercase border shrink-0 ${meta.className}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <div className="text-[11px] font-sans text-parchment/60">
                          Cible : <span className="text-parchment/85">{region.title}</span>
                        </div>
                        <div className="text-[11px] font-body text-[#7de0d8]/90 flex items-center gap-1">
                          <Gem className="w-3 h-3 text-[#c89b4b] shrink-0" />
                          <span>Récompense : {reward.name}</span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              {/* Crozon Cove Main Thread */}
              <section className="space-y-2 pt-3 border-t border-parchment/15">
                <div className="flex items-center gap-1.5 text-xs font-sans uppercase tracking-[0.18em] text-[#5ccbc2] font-semibold">
                  <Sparkles className="w-4 h-4" />
                  <span>Fil Principal · Crique de Crozon</span>
                </div>
                <ul className="space-y-1.5">
                  {[
                    {
                      done: menhirActivated,
                      label: 'Éveiller le Menhir Runique du promontoire',
                    },
                    {
                      done: bossDefeated,
                      label: "Vaincre le Sonneur Englouti d'Ys",
                    },
                    {
                      done: openSeaUnlocked,
                      label: 'Déverrouiller la Passe du Large avec Yann',
                    },
                  ].map((step) => (
                    <li
                      key={step.label}
                      className={`px-2.5 py-2 border text-xs font-body flex items-center gap-2 ${
                        step.done
                          ? 'bg-[#17130d]/85 border-[#c89b4b]/50 text-[#e6c47c]'
                          : 'bg-[#0a0d0f]/80 border-[#2d3539] text-parchment/75'
                      }`}
                    >
                      {step.done ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#c89b4b] shrink-0" />
                      ) : (
                        <Circle className="w-3.5 h-3.5 text-parchment/40 shrink-0" />
                      )}
                      <span className={step.done ? 'line-through decoration-[#c89b4b]/50' : ''}>
                        {step.label}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}

          {activeTab === 'relics' && (
            <>
              {/* Reliques d'Ys (X/9) */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-sans uppercase tracking-[0.18em] text-[#c89b4b]">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Gem className="w-4 h-4" />
                    <span>
                      Reliques d&apos;Ys ({relics.length}/{RELIC_LIST.length})
                    </span>
                  </span>
                  <span className="flex items-center gap-1 text-[10.5px] text-[#5ccbc2] normal-case tracking-normal">
                    <ScrollText className="w-3.5 h-3.5" />
                    Stèles {readSteles.length}/{LORE_STELES.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2">
                  {RELIC_LIST.map((def) => {
                    const owned = relics.includes(def.id);
                    return (
                      <div
                        key={def.id}
                        className={`p-2.5 border transition-colors ${
                          owned
                            ? 'bg-[#17130d]/90 border-[#c89b4b]/65 shadow-[0_2px_10px_rgba(0,0,0,0.65)]'
                            : 'bg-[#0a0d0f]/75 border-[#293034] opacity-75'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`font-serif text-sm font-bold flex items-center gap-1.5 ${
                              owned ? 'text-[#e6c47c]' : 'text-parchment/55'
                            }`}
                          >
                            {owned ? (
                              <Gem className="w-3.5 h-3.5 text-[#c89b4b] shrink-0" />
                            ) : (
                              <Lock className="w-3.5 h-3.5 text-parchment/40 shrink-0" />
                            )}
                            <span>{owned ? def.name : 'Relique enfouie'}</span>
                          </span>
                          <span
                            className={`px-1.5 py-[1px] text-[9.5px] font-sans uppercase font-bold border ${
                              owned
                                ? 'bg-[#c89b4b]/20 border-[#c89b4b]/55 text-[#dfc083]'
                                : 'bg-[#0c1013] border-parchment/15 text-parchment/45'
                            }`}
                          >
                            {owned ? 'Active' : 'Verrouillée'}
                          </span>
                        </div>
                        <p
                          className={`text-xs mt-1 leading-snug ${
                            owned
                              ? 'text-[#7de0d8] font-sans font-medium'
                              : 'text-parchment/50 italic'
                          }`}
                        >
                          {owned ? def.shortEffect : `Indice : ${def.sourceHint}`}
                        </p>
                        {owned && (
                          <p className="text-[11.5px] font-body italic text-parchment/70 mt-1 leading-snug">
                            {def.lore}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Stèles summary */}
              <section className="space-y-2 pt-3 border-t border-parchment/15">
                <div className="flex items-center justify-between text-xs font-sans uppercase tracking-[0.18em] text-[#5ccbc2]">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <ScrollText className="w-4 h-4" />
                    <span>Stèles déchiffrées</span>
                  </span>
                  <span className="tabular-nums text-[10.5px]">
                    {readSteles.length}/{LORE_STELES.length}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {LORE_STELES.map((st) => {
                    const read = readSteles.includes(st.id);
                    return (
                      <span
                        key={st.id}
                        className={`px-2 py-0.5 text-[11px] font-body border ${
                          read
                            ? 'bg-[#0e2326]/85 border-[#5ccbc2]/45 text-[#9ce3dc]'
                            : 'bg-[#0a0d0f]/75 border-[#293034] text-parchment/45 italic'
                        }`}
                      >
                        {read ? st.title : 'Stèle non lue'}
                      </span>
                    );
                  })}
                </div>
              </section>

              {/* Inventory Section */}
              <section className="space-y-2 pt-3 border-t border-parchment/15">
                <div className="flex items-center gap-2 text-xs font-sans uppercase tracking-[0.18em] text-[#c89b4b]">
                  <Backpack className="w-4 h-4" />
                  <span>Besace &amp; Équipement ({inventory.length})</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {inventory.map((item) => (
                    <span
                      key={item}
                      className="px-2.5 py-1 bg-[#0a0d0f]/90 border border-[#c89b4b]/35 text-xs font-body text-[#e2d9c6]"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              </section>
            </>
          )}

          {activeTab === 'chronicles' && (
            <section className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-sans uppercase tracking-[0.18em] text-[#5ccbc2]">
                <Compass className="w-4 h-4" />
                <span>Chroniques découvertes ({logbook.length})</span>
              </div>

              {logbook.length === 0 ? (
                <p className="text-sm italic text-parchment/60">
                  Aucune note consignée pour le moment.
                </p>
              ) : (
                <div className="space-y-3">
                  {logbook.map((entry) => (
                    <article
                      key={entry.id}
                      className="bg-[#0a0d0f]/90 border border-[#2d3539] shadow-[3px_3px_10px_rgba(0,0,0,0.8)] overflow-hidden"
                    >
                      {entry.artImage && (
                        <div className="h-24 w-full overflow-hidden border-b border-black relative">
                          <img
                            src={entry.artImage}
                            alt={entry.title}
                            className="w-full h-full object-cover object-center opacity-80"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-[#090c0e]/95 via-transparent to-transparent" />
                          <span className="absolute bottom-1.5 left-2.5 px-1.5 py-0.5 bg-[#090c0e]/90 border border-[#c89b4b]/30 text-[10px] font-sans uppercase tracking-wider text-[#c89b4b]">
                            {CATEGORY_LABELS[entry.category]}
                          </span>
                          <span className="absolute bottom-1.5 right-2.5 text-[10px] font-sans text-parchment/65">
                            {entry.timestamp}
                          </span>
                        </div>
                      )}
                      <div className="p-3 space-y-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <h3 className="font-serif text-sm font-bold text-[#e6dcc8]">
                            {entry.title}
                          </h3>
                          {!entry.artImage && (
                            <span className="text-[10px] font-sans text-parchment/55">
                              {entry.timestamp}
                            </span>
                          )}
                        </div>
                        <p className="text-sm leading-snug text-parchment/80">{entry.summary}</p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>

        <div className="px-5 py-3 border-t border-parchment/15 text-[11px] font-sans text-parchment/55 text-center shrink-0">
          Appuyez sur{' '}
          <kbd className="px-1 py-0.5 bg-[#07090b] border border-parchment/25">
            {glyph('logbook')}
          </kbd>{' '}
          ou{' '}
          <kbd className="px-1 py-0.5 bg-[#07090b] border border-parchment/25">
            {glyph('cancel')}
          </kbd>{' '}
          pour refermer
        </div>
      </aside>
    </div>
  );
};
