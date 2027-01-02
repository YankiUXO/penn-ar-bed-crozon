import React, { useState } from 'react';
import {
  Award,
  Backpack,
  Bell,
  BookOpen,
  CheckCircle2,
  Circle,
  Compass,
  Crown,
  FlaskConical,
  Gem,
  Lock,
  MessageSquareQuote,
  ScrollText,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import {
  BOUNTY_LIST,
  countFinistereSeals,
  getBountyStatus,
} from '../config/bounties';
import { CHARACTER_CLASSES } from '../config/classes';
import { CONSUMABLE_LIST, CONSUMABLE_MAX_CARRY } from '../config/consumables';
import { getEquipmentById } from '../config/equipment';
import { ESSENCE_YS_META, FORAGE_MATERIAL_LIST } from '../config/foraging';
import {
  GEAR_WEAPON_FORGE_TIERS,
  getClassWeaponTitle,
  getWeaponUpgradeStats,
} from '../config/forging';
import {
  NPC_PROFILES,
  SLICE_NPC_IDS,
} from '../config/npcProfiles';
import {
  CLASS_MASTERIES,
  CLASS_MASTERY_UNLOCK_RANK,
  MAX_LEVEL,
  NG_PLUS_MAX_LEVEL,
  getLevelProgress,
} from '../config/progression';
import { RELIC_LIST } from '../config/relics';
import { COMEBACK_DECK, getComebackCardById } from '../config/roastDeck';
import {
  ENCOUNTER_SITES,
  LORE_STELES,
  WORLD_REGIONS,
} from '../config/worldContract';
import { soundEngine } from '../engine/audio/soundEngine';
import { useInputPrompts } from '../engine/input/inputManager';
import { LogbookEntry, useGameStore } from '../state/gameStore';

type LogbookTab = 'quests' | 'gouaille' | 'relics' | 'chronicles';

const CATEGORY_LABELS: Record<LogbookEntry['category'], string> = {
  exploration: 'Exploration',
  ritual: 'Rituel',
  navigation: 'Navigation',
  yann: 'Yann le Veilleur',
  combat: 'Annwn',
};

function stripOuterQuotes(raw: string): string {
  return raw
    .trim()
    .replace(/^[«"'“\s]+/, '')
    .replace(/[»"'”\s]+$/, '')
    .trim();
}

export const LogbookDrawer: React.FC = () => {
  const logbookOpen = useGameStore((s) => s.logbookOpen);
  const toggleLogbook = useGameStore((s) => s.toggleLogbook);
  const mode = useGameStore((s) => s.mode);
  const classId = useGameStore((s) => s.classId);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const xp = useGameStore((s) => s.xp);
  const level = useGameStore((s) => s.level);
  const ngPlusUnlocked = useGameStore((s) => s.ngPlusUnlocked);
  const ecus = useGameStore((s) => s.ecus);
  const equippedGear = useGameStore((s) => s.equippedGear);
  const gearForgeLevels = useGameStore((s) => s.gearForgeLevels);
  const consumables = useGameStore((s) => s.consumables);
  const purifiedWaysides = useGameStore((s) => s.purifiedWaysides);
  const forageMaterials = useGameStore((s) => s.forageMaterials);
  const essenceYs = useGameStore((s) => s.essenceYs);
  const weaponUpgradeTier = useGameStore((s) => s.weaponUpgradeTier);
  const useExplorationCidre = useGameStore((s) => s.useExplorationCidre);
  const logbook = useGameStore((s) => s.logbook);
  const inventory = useGameStore((s) => s.inventory);
  const relics = useGameStore((s) => s.relics);
  const readSteles = useGameStore((s) => s.readSteles);
  const menhirActivated = useGameStore((s) => s.menhirActivated);
  const bossDefeated = useGameStore((s) => s.bossDefeated);
  const unlockedSeaLanes = useGameStore((s) => s.unlockedSeaLanes);
  const penHirCleared = useGameStore((s) => s.penHirCleared);
  const yeunElezCleared = useGameStore((s) => s.yeunElezCleared);
  const rochRuzCleared = useGameStore((s) => s.rochRuzCleared);
  const acceptedBounties = useGameStore((s) => s.acceptedBounties);
  const braspartsBellRung = useGameStore((s) => s.braspartsBellRung);
  const collectedComebackIds = useGameStore((s) => s.collectedComebackIds);
  const npcs = useGameStore((s) => s.npcs);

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
  const maxLevelCap = ngPlusUnlocked ? NG_PLUS_MAX_LEVEL : MAX_LEVEL;
  const levelInfo = getLevelProgress(xp, maxLevelCap);
  const displayLevel = Math.max(1, level || levelInfo.level);
  const cls = CHARACTER_CLASSES[classId];
  const equippedWeapon = equippedGear.weapon ? getEquipmentById(equippedGear.weapon) : undefined;
  const weaponForgeLvl = equippedWeapon ? (gearForgeLevels[equippedWeapon.id] ?? 0) : 0;
  const weaponTitle = equippedWeapon
    ? `${equippedWeapon.name}${weaponForgeLvl > 0 ? ` +${weaponForgeLvl}` : ''}`
    : getClassWeaponTitle(classId, weaponUpgradeTier);
  const weaponAtkBonusPct = equippedWeapon
    ? Math.round((GEAR_WEAPON_FORGE_TIERS[weaponForgeLvl]?.atkMultiplierBonus ?? 0) * 100)
    : Math.round(getWeaponUpgradeStats(weaponUpgradeTier).atkMultiplierBonus * 100);
  const mastery = CLASS_MASTERIES[classId];
  const canDrinkCidre =
    (mode === 'EXPLORATION_FOOT' || mode === 'SCENE_25D') &&
    hp < maxHp &&
    (consumables.cidre_ker_ys ?? 0) > 0;
  const masterIds = SLICE_NPC_IDS.filter((id) => NPC_PROFILES[id].tier === 'master');
  const mastersBeaten = masterIds.filter((id) => (npcs[id]?.roastWins ?? 0) > 0);
  const knownWeakCount = SLICE_NPC_IDS.reduce(
    (sum, id) => sum + (npcs[id]?.knownWeakSpots.length ?? 0),
    0
  );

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
        <div className="px-4 py-3.5 border-b border-[#343c40] bg-[#090c0e]/85 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-[#c89b4b]" />
            <div>
              <h2 className="font-serif text-lg font-bold text-[#e6dcc8] leading-tight">
                Carnet de Bord
              </h2>
              <p className="text-[11px] italic text-parchment/60">
                V2 HD-2D · Quêtes, Gouaille, Reliques &amp; Chroniques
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

        {/* 4-Tab Switcher */}
        <nav className="grid grid-cols-4 border-b border-[#343c40] bg-[#0c0f12]/95 shrink-0">
          {(
            [
              { id: 'quests', label: 'Quêtes', icon: Bell },
              { id: 'gouaille', label: 'Gouaille', icon: MessageSquareQuote },
              { id: 'relics', label: 'Reliques', icon: Gem },
              { id: 'chronicles', label: 'Notes', icon: Compass },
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
                className={`py-2 px-1 text-[10.5px] font-sans font-semibold flex flex-col items-center justify-center gap-1 border-b-2 transition-colors ${
                  isActive
                    ? 'bg-[#1a150e] border-[#c89b4b] text-[#e6c47c]'
                    : 'bg-transparent border-transparent text-parchment/60 hover:text-parchment/85'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {activeTab === 'quests' && (
            <>
              <section className="p-3 border border-[#c89b4b]/50 bg-[#12100b]/90 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#c89b4b]" />
                    <h3 className="font-serif text-sm font-bold text-[#ece3d0]">
                      {cls.name} · Niv. {displayLevel}/{maxLevelCap}
                    </h3>
                  </div>
                  <span className="text-[10.5px] font-sans text-[#e6c47c] tabular-nums">
                    {xp} XP
                  </span>
                </div>
                <div className="h-2 bg-[#07090b] border border-[#343c40] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#8b6826] via-[#c89b4b] to-[#5ccbc2]"
                    style={{ width: `${Math.max(4, Math.min(100, levelInfo.progressRatio * 100))}%` }}
                  />
                </div>
                <div className="text-[10px] font-sans text-parchment/65 flex justify-between gap-2">
                  <span className="truncate">
                    {weaponTitle}
                    {weaponAtkBonusPct > 0 ? ` (+${weaponAtkBonusPct}%)` : ''}
                  </span>
                  <span className="shrink-0">
                    Maîtrise R{CLASS_MASTERY_UNLOCK_RANK} : {mastery.name}
                  </span>
                </div>
              </section>

              <section className="p-3 border border-[#5ccbc2]/45 bg-[#0b1215]/90 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-sans">
                  <span className="uppercase tracking-wider text-[#e6c47c] font-bold">
                    Stock Banqué
                  </span>
                  <span className="flex items-center gap-2.5 tabular-nums font-bold">
                    <span className="text-[#f2d68d]">{ecus} Écus</span>
                    <span className="text-[#8cf3ea]">
                      {essenceYs} {ESSENCE_YS_META.shortLabel}
                    </span>
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 text-center">
                  {FORAGE_MATERIAL_LIST.map((mat) => (
                    <div key={mat.id} className="p-1.5 bg-[#090c0e] border border-[#2c3539]">
                      <div className="text-xs font-bold text-[#e6dcc8] tabular-nums">
                        {forageMaterials[mat.id] ?? 0}
                      </div>
                      <div className="text-[9px] text-parchment/60 truncate">{mat.shortLabel}</div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="p-3 border border-[#3a4a4e]/80 bg-[#0d1114]/90 space-y-2">
                <div className="flex items-center justify-between text-xs font-sans uppercase text-[#5ccbc2] font-bold">
                  <span className="flex items-center gap-1.5">
                    <FlaskConical className="w-3.5 h-3.5" />
                    Provisions
                  </span>
                  <span className="text-[10px] text-parchment/60">Max {CONSUMABLE_MAX_CARRY}</span>
                </div>
                {CONSUMABLE_LIST.map((def) => {
                  const count = consumables[def.id] ?? 0;
                  const isCidre = def.id === 'cidre_ker_ys';
                  return (
                    <div
                      key={def.id}
                      className="px-2.5 py-1.5 bg-[#090c0e] border border-[#2c3438] flex items-center justify-between gap-2"
                    >
                      <div className="text-xs font-serif font-bold text-[#e6dcc8]">
                        {def.name}
                        <span className="ml-2 font-sans text-[10px] text-[#e6c47c]">
                          ×{count}
                        </span>
                      </div>
                      {isCidre && (
                        <button
                          type="button"
                          disabled={!canDrinkCidre}
                          onClick={() => {
                            soundEngine.playUiClick();
                            useExplorationCidre();
                          }}
                          className="bd-button px-2 py-0.5 bg-[#c89b4b] text-[#090c0e] font-sans font-bold text-[10px] uppercase disabled:opacity-40"
                        >
                          Boire
                        </button>
                      )}
                    </div>
                  );
                })}
              </section>

              <section className="space-y-1.5">
                <div className="text-xs font-sans uppercase tracking-wider text-[#c89b4b] font-bold">
                  Fil Principal · Crozon &amp; Pen-Hir
                </div>
                {[
                  { done: menhirActivated, label: 'Éveiller le Grand Menhir du promontoire' },
                  { done: bossDefeated, label: "Bannir le Sonneur Englouti d'Ys" },
                  { done: unlockedSeaLanes.includes('pen_hir'), label: 'Rentrer banquer pour ouvrir Pen-Hir' },
                  { done: penHirCleared, label: 'Briser le Sceau de Pen-Hir (Tas de Pois)' },
                ].map((step) => (
                  <div
                    key={step.label}
                    className={`px-2.5 py-2 border text-xs font-body flex items-center gap-2 ${
                      step.done
                        ? 'bg-[#17130d] border-[#c89b4b]/55 text-[#e6c47c]'
                        : 'bg-[#0a0d0f] border-[#2d3539] text-parchment/75'
                    }`}
                  >
                    {step.done ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#c89b4b]" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-parchment/40" />
                    )}
                    <span>{step.label}</span>
                  </div>
                ))}
                <div className="text-[10.5px] font-sans text-parchment/60 pt-1">
                  Épreuves purifiées : {purifiedWaysides.length}/{ENCOUNTER_SITES.filter((s) => s.playableInSlice).length} · Sceaux : {sealsCount}/3
                </div>
                {BOUNTY_LIST.slice(0, 3).map((b) => {
                  const st = getBountyStatus(b.id, bountyProgress);
                  const statusLabel =
                    st === 'completed'
                      ? 'Purifié'
                      : b.playableInSlice
                        ? 'Actif'
                        : 'Post-Slice';
                  return (
                    <div
                      key={b.id}
                      className="px-2.5 py-1.5 bg-[#0a0d0f] border border-[#2a3236] flex items-center justify-between text-[11px] font-sans"
                    >
                      <span className="text-parchment/80 truncate">{b.title}</span>
                      <span
                        className={`uppercase text-[9.5px] ${
                          st === 'completed'
                            ? 'text-[#7ef2c8]'
                            : b.playableInSlice
                              ? 'text-[#e6c47c]'
                              : 'text-parchment/50'
                        }`}
                      >
                        {statusLabel}
                      </span>
                    </div>
                  );
                })}
              </section>
            </>
          )}

          {activeTab === 'gouaille' && (
            <div className="space-y-4">
              {/* Port Masters Defeated */}
              <section className="p-3 bg-[#15120d] border border-[#c89b4b]/55 space-y-2">
                <div className="flex items-center justify-between text-xs font-sans">
                  <span className="font-bold uppercase tracking-wider text-[#e6c47c] flex items-center gap-1.5">
                    <Crown className="w-4 h-4" />
                    <span>Maîtres du Port vaincus</span>
                  </span>
                  <span className="font-bold tabular-nums text-[#f2d68d]">
                    {mastersBeaten.length}/{masterIds.length}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {masterIds.map((id) => {
                    const p = NPC_PROFILES[id];
                    const won = (npcs[id]?.roastWins ?? 0) > 0;
                    return (
                      <div
                        key={id}
                        className={`px-2 py-1.5 border text-[11px] flex items-center justify-between gap-1 ${
                          won
                            ? 'bg-[#0e241f] border-[#4ec9a0]/65 text-[#86f2c7]'
                            : 'bg-[#0a0e11] border-[#2e363b] text-parchment/65'
                        }`}
                      >
                        <span className="truncate font-serif font-bold">{p.shortName}</span>
                        {won ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <Swords className="w-3 h-3 shrink-0 opacity-50" />}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Known Weak-Spots */}
              <section className="space-y-2">
                <div className="flex items-center justify-between text-xs font-sans">
                  <span className="font-bold uppercase tracking-wider text-[#5ccbc2]">
                    Failles connues ({knownWeakCount})
                  </span>
                </div>
                <div className="space-y-1.5">
                  {SLICE_NPC_IDS.map((id) => {
                    const p = NPC_PROFILES[id];
                    const knownIds = npcs[id]?.knownWeakSpots ?? [];
                    const knownDefs = p.weakSpots.filter((w) => knownIds.includes(w.id));
                    if (knownDefs.length === 0) return null;
                    return knownDefs.map((w) => (
                      <div
                        key={`${id}-${w.id}`}
                        className="p-2 bg-[#1e180b] border border-[#c89b4b]/55 text-xs"
                      >
                        <div className="font-serif font-bold text-[#f2d68d]">
                          {p.shortName} · {w.label}
                        </div>
                        <p className="text-[11px] font-body text-parchment/80">{w.clueText}</p>
                      </div>
                    ));
                  })}
                  {knownWeakCount === 0 && (
                    <p className="text-xs font-body italic text-parchment/60">
                      Lisez les stèles bretonnes ou interrogez Rozenn, Corentin et Malo pour découvrir les failles des habitants.
                    </p>
                  )}
                </div>
              </section>

              {/* Collected Comeback Cards */}
              <section className="space-y-2">
                <div className="flex items-center justify-between text-xs font-sans">
                  <span className="font-bold uppercase tracking-wider text-[#e6c47c] flex items-center gap-1.5">
                    <MessageSquareQuote className="w-4 h-4" />
                    <span>Carnet de Gouaille</span>
                  </span>
                  <span className="tabular-nums text-[#9ce3dc]">
                    {collectedComebackIds.length}/{COMEBACK_DECK.length}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {collectedComebackIds.map((cid) => {
                    const card = getComebackCardById(cid);
                    if (!card) return null;
                    return (
                      <div key={cid} className="p-2.5 bg-[#0e1215] border border-[#3a444a] space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-serif text-xs font-bold text-[#f0e6d2]">
                            {card.title}
                          </span>
                          <span className="text-[9px] font-sans uppercase text-[#c89b4b]">
                            {card.angles.join(' · ')}
                          </span>
                        </div>
                        <p className="text-[11px] font-body italic text-parchment/80">
                          &laquo; {stripOuterQuotes(card.line)} &raquo;
                        </p>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {activeTab === 'relics' && (
            <>
              <section className="space-y-2">
                <div className="flex items-center justify-between text-xs font-sans uppercase tracking-wider text-[#c89b4b] font-bold">
                  <span className="flex items-center gap-1.5">
                    <Gem className="w-4 h-4" />
                    Reliques ({relics.length}/{RELIC_LIST.length})
                  </span>
                  <span className="text-[#5ccbc2] normal-case">
                    Stèles {readSteles.length}/{LORE_STELES.length}
                  </span>
                </div>
                {RELIC_LIST.map((def) => {
                  const owned = relics.includes(def.id);
                  return (
                    <div
                      key={def.id}
                      className={`p-2.5 border ${
                        owned ? 'bg-[#17130d] border-[#c89b4b]/65' : 'bg-[#0a0d0f] border-[#293034] opacity-75'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`font-serif text-xs font-bold ${owned ? 'text-[#e6c47c]' : 'text-parchment/55'}`}>
                          {owned ? def.name : 'Relique enfouie'}
                        </span>
                        {owned ? <Sparkles className="w-3 h-3 text-[#c89b4b]" /> : <Lock className="w-3 h-3 text-parchment/40" />}
                      </div>
                      <p className="text-[11px] font-body text-parchment/70 mt-0.5">
                        {owned ? def.shortEffect : def.sourceHint}
                      </p>
                    </div>
                  );
                })}
              </section>

              <section className="space-y-1.5 pt-2 border-t border-parchment/15">
                <div className="text-xs font-sans uppercase tracking-wider text-[#5ccbc2] font-bold flex items-center gap-1.5">
                  <ScrollText className="w-4 h-4" />
                  Stèles déchiffrées
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {LORE_STELES.map((st) => {
                    const read = readSteles.includes(st.id);
                    return (
                      <span
                        key={st.id}
                        className={`px-2 py-0.5 text-[10.5px] font-body border ${
                          read
                            ? 'bg-[#0e2326] border-[#5ccbc2]/45 text-[#9ce3dc]'
                            : 'bg-[#0a0d0f] border-[#293034] text-parchment/45 italic'
                        }`}
                      >
                        {read ? st.title : 'Stèle non lue'}
                      </span>
                    );
                  })}
                </div>
              </section>

              {inventory.length > 0 && (
                <section className="space-y-1.5 pt-2 border-t border-parchment/15">
                  <div className="text-xs font-sans uppercase tracking-wider text-[#c89b4b] font-bold flex items-center gap-1.5">
                    <Backpack className="w-4 h-4" />
                    Objets ({inventory.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {inventory.map((it) => (
                      <span key={it} className="px-2 py-0.5 bg-[#0a0d0f] border border-[#c89b4b]/35 text-xs">
                        {it}
                      </span>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {activeTab === 'chronicles' && (
            <section className="space-y-2.5">
              <div className="text-xs font-sans uppercase tracking-wider text-[#5ccbc2] font-bold">
                Notes ({logbook.length}) · Régions ({Object.keys(WORLD_REGIONS).length})
              </div>
              {logbook.length === 0 ? (
                <p className="text-sm italic text-parchment/60">Aucune note consignée.</p>
              ) : (
                logbook.map((entry) => (
                  <article key={entry.id} className="p-3 bg-[#0a0d0f] border border-[#2d3539] space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="font-serif text-sm font-bold text-[#e6dcc8]">{entry.title}</h3>
                      <span className="text-[10px] font-sans text-parchment/55">
                        {CATEGORY_LABELS[entry.category]} · {entry.timestamp}
                      </span>
                    </div>
                    <p className="text-xs text-parchment/80">{entry.summary}</p>
                  </article>
                ))
              )}
            </section>
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-parchment/15 text-[10.5px] font-sans text-parchment/55 text-center shrink-0">
          {glyph('logbook')} / {glyph('cancel')} pour refermer
        </div>
      </aside>
    </div>
  );
};
