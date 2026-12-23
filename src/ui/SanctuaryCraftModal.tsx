import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Flame,
  FlaskConical,
  Hammer,
  Heart,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import { CHARACTER_CLASSES } from '../config/classes';
import { CONSUMABLES_CATALOG } from '../config/consumables';
import {
  ESSENCE_YS_META,
  FORAGE_MATERIAL_IDS,
  FORAGE_MATERIAL_LIST,
  FORAGE_MATERIALS,
} from '../config/foraging';
import {
  BREW_RECIPES,
  CLASS_WEAPON_FORGE_CONFIG,
  MAX_WEAPON_UPGRADE_TIER,
  WEAPON_UPGRADE_TIER_LIST,
  canAffordCosts,
  getClassWeaponTitle,
  getNextWeaponUpgradeTier,
  getWeaponUpgradeStats,
  type CraftCost,
} from '../config/forging';
import { soundEngine } from '../engine/audio/soundEngine';
import {
  subscribeGamepadButtons,
  useInputPrompts,
} from '../engine/input/inputManager';
import { useGameStore } from '../state/gameStore';

type CraftTab = 'brew' | 'forge';

interface SanctuaryMeta {
  title: string;
  subtitle: string;
  restLabel: string;
}

const SANCTUARY_META: Record<'katell' | 'tavern' | 'ronan', SanctuaryMeta> = {
  katell: {
    title: 'Foyer de Katell',
    subtitle: "Hameau de Ker-Ys · Chaudron d'herboriste & trempe de campagne",
    restLabel: 'Tisane & repos du foyer',
  },
  tavern: {
    title: "Âtre de L'Ancre d'Ys",
    subtitle: "Taverne de Ker-Ys · Brassage du foyer & enclume des marins",
    restLabel: "Se réchauffer à l'âtre",
  },
  ronan: {
    title: 'Ermitage de Frère Ronan',
    subtitle: 'Mont Saint-Michel de Brasparts · Brasero sacré & forge runique',
    restLabel: 'Bénédiction & repos',
  },
};

export function SanctuaryCraftModal() {
  const sanctuaryCraftOpen = useGameStore((s) => s.sanctuaryCraftOpen);
  const sanctuaryCraftSource = useGameStore((s) => s.sanctuaryCraftSource);
  const closeSanctuaryCraft = useGameStore((s) => s.closeSanctuaryCraft);
  const restAtSanctuary = useGameStore((s) => s.restAtSanctuary);
  const brewConsumable = useGameStore((s) => s.brewConsumable);
  const forgeWeaponUpgrade = useGameStore((s) => s.forgeWeaponUpgrade);

  const classId = useGameStore((s) => s.classId);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const consumables = useGameStore((s) => s.consumables);
  const forageMaterials = useGameStore((s) => s.forageMaterials);
  const essenceYs = useGameStore((s) => s.essenceYs);
  const weaponUpgradeTier = useGameStore((s) => s.weaponUpgradeTier);

  const [activeTab, setActiveTab] = useState<CraftTab>('brew');
  const { glyph, isGamepad } = useInputPrompts();

  // Keyboard shortcuts (Escape closes, Tab / Arrows switch tabs)
  useEffect(() => {
    if (!sanctuaryCraftOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        soundEngine.playUiClick();
        closeSanctuaryCraft();
        return;
      }
      if (e.code === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        soundEngine.playUiClick();
        setActiveTab((prev) => (prev === 'brew' ? 'forge' : 'brew'));
        return;
      }
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        soundEngine.playUiClick();
        setActiveTab((prev) => (prev === 'brew' ? 'forge' : 'brew'));
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [sanctuaryCraftOpen, closeSanctuaryCraft]);

  // Gamepad shortcuts (B closes, LB / RB / D-Pad Left-Right switch tabs)
  useEffect(() => {
    if (!sanctuaryCraftOpen) return;

    return subscribeGamepadButtons((button) => {
      if (!useGameStore.getState().sanctuaryCraftOpen) return;
      if (button === 'B') {
        soundEngine.playUiClick();
        closeSanctuaryCraft();
      } else if (
        button === 'LB' ||
        button === 'RB' ||
        button === 'DPAD_LEFT' ||
        button === 'DPAD_RIGHT'
      ) {
        soundEngine.playUiClick();
        setActiveTab((prev) => (prev === 'brew' ? 'forge' : 'brew'));
      }
    });
  }, [sanctuaryCraftOpen, closeSanctuaryCraft]);

  if (!sanctuaryCraftOpen) return null;

  const source = sanctuaryCraftSource ?? 'katell';
  const meta = SANCTUARY_META[source];
  const classCfg = CHARACTER_CLASSES[classId];
  const forgeCfg = CLASS_WEAPON_FORGE_CONFIG[classId];
  const currentStats = getWeaponUpgradeStats(weaponUpgradeTier);
  const nextTier = getNextWeaponUpgradeTier(weaponUpgradeTier);
  const currentWeaponTitle = getClassWeaponTitle(classId, weaponUpgradeTier);
  const nextWeaponTitle = nextTier ? getClassWeaponTitle(classId, nextTier.tier) : null;
  const canAffordNextTier = nextTier
    ? canAffordCosts(forageMaterials, essenceYs, nextTier.costs)
    : false;
  const cidreCount = consumables.cidre_ker_ys ?? 0;

  const handleClose = () => {
    soundEngine.playUiClick();
    closeSanctuaryCraft();
  };

  const handleRest = () => {
    soundEngine.playUiClick();
    restAtSanctuary(source);
  };

  const handleBrew = (recipeId: (typeof BREW_RECIPES)[number]['id']) => {
    const ok = brewConsumable(recipeId);
    if (ok) {
      soundEngine.playArcaneDiscovery(false);
    } else {
      soundEngine.playUiClick();
    }
  };

  const handleForge = () => {
    const ok = forgeWeaponUpgrade();
    if (ok) {
      soundEngine.playWaysidePurified();
    } else {
      soundEngine.playUiClick();
    }
  };

  const renderCostPills = (costs: CraftCost) => {
    const pills: JSX.Element[] = [];

    for (const matId of FORAGE_MATERIAL_IDS) {
      const req = costs.materials[matId] ?? 0;
      if (req <= 0) continue;
      const matDef = FORAGE_MATERIALS[matId];
      const owned = forageMaterials[matId] ?? 0;
      const enough = owned >= req;
      pills.push(
        <span
          key={matId}
          title={matDef.name}
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-sans border ${
            enough
              ? 'bg-[#12171a]/90 border-[#424b50] text-[#e6dcc8]'
              : 'bg-[#2a1012]/90 border-[#a63434]/65 text-red-200'
          }`}
        >
          <span
            className="w-2 h-2 rotate-45 border border-black shrink-0"
            style={{ backgroundColor: matDef.accentColor }}
          />
          <span>{matDef.shortLabel}</span>
          <strong className="tabular-nums font-bold">
            {owned}/{req}
          </strong>
        </span>
      );
    }

    if (costs.essenceYs > 0) {
      const enoughEssence = essenceYs >= costs.essenceYs;
      pills.push(
        <span
          key="essence_ys"
          title={ESSENCE_YS_META.name}
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-sans border ${
            enoughEssence
              ? 'bg-[#0e2326]/90 border-[#5ccbc2]/60 text-[#9cf2ea]'
              : 'bg-[#2a1012]/90 border-[#a63434]/65 text-red-200'
          }`}
        >
          <Sparkles className="w-3 h-3 text-[#56e8dc] shrink-0" />
          <span>{ESSENCE_YS_META.name}</span>
          <strong className="tabular-nums font-bold">
            {essenceYs}/{costs.essenceYs}
          </strong>
        </span>
      );
    }

    return pills;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050709]/80 backdrop-blur-[3px] p-2.5 sm:p-3.5 select-none">
      <div className="absolute inset-0" onClick={handleClose} />

      <div className="relative z-10 bd-panel-parchment w-full max-w-5xl max-h-[94vh] flex flex-col border-[#c89b4b]/60 overflow-hidden">
        {/* Header: Sanctuary Title + Prominent Repos du Sanctuaire + Close */}
        <header className="px-4 py-2.5 border-b border-[#3a3328] bg-[#0e0c09]/95 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 bg-[#22190e] border border-[#c89b4b]/65 flex items-center justify-center shadow-[inset_0_0_10px_rgba(200,155,75,0.2)] shrink-0">
              <Flame className="w-4 h-4 text-[#c89b4b]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif text-base sm:text-lg font-extrabold text-[#ece3d0] leading-tight truncate">
                {meta.title}
              </h2>
              <p className="text-[11px] font-body italic text-parchment/65 leading-tight truncate">
                {meta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRest}
              title={meta.restLabel}
              className="bd-button px-3 py-1.5 bg-[#241b0d]/95 hover:bg-[#332612] border-[#c89b4b]/75 text-[#f2d68d] text-[11px] font-sans font-bold flex items-center gap-1.5"
            >
              <Heart className="w-3.5 h-3.5 text-[#e6c47c] shrink-0" />
              <span>Repos du Sanctuaire</span>
              <span className="hidden sm:inline font-normal text-[#dfd6c3]/85">
                (100% PV · ≥1 Cidre de Ker-Ys garanti · {Math.round(hp)}/{maxHp})
              </span>
            </button>

            <button
              type="button"
              onClick={handleClose}
              className="bd-button p-1.5 bg-[#12171a] hover:bg-[#1e262b] text-parchment"
              aria-label="Fermer l'atelier du sanctuaire"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Resource Inventory Strip + Tabs */}
        <div className="px-4 py-2 border-b border-parchment/15 bg-[#0b0e11]/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
          {/* Essence d'Ys + 4 Regional Materials */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              title={`${ESSENCE_YS_META.name} — ${ESSENCE_YS_META.sourceHint}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#0d2226]/95 border border-[#5ccbc2]/60 text-[11px] font-sans text-[#9cf2ea]"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#56e8dc]" />
              <span className="font-semibold">{ESSENCE_YS_META.name}</span>
              <strong className="tabular-nums font-extrabold text-white">{essenceYs}</strong>
            </div>

            {FORAGE_MATERIAL_LIST.map((mat) => (
              <div
                key={mat.id}
                title={`${mat.name} (${mat.regionHint})`}
                className="inline-flex items-center gap-1.5 px-2 py-1 bg-[#121619]/90 border border-[#323a3f] text-[11px] font-sans text-[#dfd6c3]"
              >
                <span
                  className="w-2.5 h-2.5 rotate-45 border border-black shrink-0"
                  style={{ backgroundColor: mat.accentColor }}
                />
                <span className="text-parchment/80">{mat.shortLabel}</span>
                <strong className="tabular-nums font-bold text-[#ece3d0]">
                  {forageMaterials[mat.id] ?? 0}
                </strong>
              </div>
            ))}
          </div>

          {/* Two Crisp Tabs: Brassage & Forge Runique */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                setActiveTab('brew');
              }}
              className={`bd-button px-3 py-1.5 text-[11px] font-sans font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors ${
                activeTab === 'brew'
                  ? 'bg-[#c89b4b] text-[#090c0e] border-[#f0d388]'
                  : 'bg-[#12171b]/90 hover:bg-[#1c2429] text-[#d6ccb8]/80 border-[#343d42]'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span>Brassage</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                setActiveTab('forge');
              }}
              className={`bd-button px-3 py-1.5 text-[11px] font-sans font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors ${
                activeTab === 'forge'
                  ? 'bg-[#5ccbc2] text-[#090c0e] border-[#a8f2eb]'
                  : 'bg-[#12171b]/90 hover:bg-[#1c2429] text-[#d6ccb8]/80 border-[#343d42]'
              }`}
            >
              <Hammer className="w-3.5 h-3.5" />
              <span>Forge Runique</span>
              <span
                className={`px-1.5 py-[1px] text-[10px] font-extrabold border ${
                  activeTab === 'forge'
                    ? 'bg-[#091719]/80 text-[#9cf2ea] border-[#091719]'
                    : 'bg-[#0b0e10]/90 text-[#c89b4b] border-[#c89b4b]/45'
                }`}
              >
                {currentStats.badge}
              </span>
            </button>
          </div>
        </div>

        {/* Main Content Body */}
        <div
          className="flex-1 overflow-y-auto p-3.5"
          style={{
            background:
              'radial-gradient(ellipse at top, rgba(48, 36, 22, 0.32), rgba(10, 12, 14, 0.96) 75%)',
          }}
        >
          {activeTab === 'brew' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {BREW_RECIPES.map((recipe) => {
                  const itemMeta = CONSUMABLES_CATALOG[recipe.consumableId];
                  const carried = consumables[recipe.consumableId] ?? 0;
                  const isFull = carried >= recipe.maxCarry;
                  const affordable = canAffordCosts(
                    forageMaterials,
                    essenceYs,
                    recipe.costs
                  );
                  const canCraft = !isFull && affordable;

                  return (
                    <article
                      key={recipe.id}
                      className={`relative flex flex-col justify-between p-3 border transition-colors ${
                        canCraft
                          ? 'bg-[#16130f]/95 border-[#c89b4b]/55 shadow-[3px_4px_12px_rgba(0,0,0,0.85)]'
                          : 'bg-[#111417]/90 border-[#31383c] shadow-[3px_4px_12px_rgba(0,0,0,0.8)]'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-3 h-3 rotate-45 border border-black shrink-0"
                              style={{ backgroundColor: itemMeta.accentColor }}
                            />
                            <div className="min-w-0">
                              <h3 className="font-serif text-[14.5px] font-bold text-[#ece3d0] leading-tight">
                                {recipe.title}
                              </h3>
                              <p className="text-[10.5px] font-sans italic text-[#c89b4b]/85 leading-tight">
                                {recipe.subtitle}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`px-2 py-0.5 text-[10.5px] font-sans font-bold tabular-nums border shrink-0 ${
                              isFull
                                ? 'bg-[#12261c]/90 border-[#4b9a6f]/60 text-[#86d4a8]'
                                : 'bg-[#0e1215]/90 border-[#424b50] text-[#dfd6c3]'
                            }`}
                          >
                            {carried} / {recipe.maxCarry}
                          </span>
                        </div>

                        <p className="font-body text-[12px] leading-snug text-[#e2d9c6]/90">
                          {itemMeta.description}
                        </p>
                        <p className="font-body text-[11px] italic leading-snug text-parchment/60">
                          {recipe.description}
                        </p>
                      </div>

                      <div className="mt-2.5 pt-2 border-t border-parchment/15 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {renderCostPills(recipe.costs)}
                        </div>

                        <button
                          type="button"
                          disabled={!canCraft}
                          onClick={() => handleBrew(recipe.id)}
                          className={`bd-button px-3 py-1.5 text-[11px] font-sans font-bold uppercase tracking-wider flex items-center gap-1.5 shrink-0 ${
                            canCraft
                              ? 'bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] border-[#f0d388]'
                              : 'bg-[#121619]/80 text-parchment/45 border-[#2c3338] cursor-not-allowed'
                          }`}
                        >
                          <FlaskConical className="w-3.5 h-3.5" />
                          <span>
                            {isFull
                              ? 'Stock plein'
                              : affordable
                                ? 'Brasser'
                                : 'Manquant'}
                          </span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="px-3 py-2 bg-[#0c1013]/90 border border-parchment/15 flex flex-wrap items-center justify-between gap-2 text-[11px] font-body text-parchment/70">
                <span>
                  Récoltez <strong className="text-[#d97a3a]">Pommes</strong> au hameau,{' '}
                  <strong className="text-[#b565a7]">Bruyère</strong> sur les landes,{' '}
                  <strong className="text-[#c8dce8]">Sel d&apos;Iroise</strong> sur les grèves et{' '}
                  <strong className="text-[#6ca38b]">Tourbe</strong> au Yeun Elez.
                </span>
                <span className="font-sans text-[10.5px] text-[#e6c47c]">
                  Stock actuel de Cidre : {cidreCount}/3
                </span>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              {/* Left Column: Current Class Weapon Overview & Tier Ladder */}
              <section className="md:col-span-5 bg-[#15130f]/95 border border-[#c89b4b]/50 p-3.5 flex flex-col justify-between gap-3 shadow-[3px_4px_14px_rgba(0,0,0,0.85)]">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[10px] font-sans uppercase tracking-[0.18em] text-[#c89b4b]">
                        {classCfg.name} · {classCfg.subtitle}
                      </div>
                      <h3 className="font-serif text-base sm:text-lg font-extrabold text-[#ece3d0] leading-tight mt-0.5">
                        {currentWeaponTitle}
                      </h3>
                      <p className="text-[11px] font-sans italic text-parchment/65">
                        {currentStats.title} — {currentStats.subtitle}
                      </p>
                    </div>

                    <span
                      className="px-2.5 py-1 text-xs font-sans font-extrabold border shrink-0"
                      style={{
                        color: forgeCfg.runicGlowColor,
                        borderColor: forgeCfg.runicGlowColor,
                        backgroundColor: 'rgba(10, 16, 20, 0.9)',
                      }}
                    >
                      {currentStats.badge}
                    </span>
                  </div>

                  {/* 4-tier Runic Progression Ladder */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-sans uppercase tracking-wider text-parchment/65">
                      <span>Trempe Runique</span>
                      <span className="tabular-nums font-bold text-[#e6dcc8]">
                        Palier {weaponUpgradeTier} / {MAX_WEAPON_UPGRADE_TIER}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {WEAPON_UPGRADE_TIER_LIST.map((tDef) => {
                        const reached = weaponUpgradeTier >= tDef.tier;
                        return (
                          <div
                            key={tDef.tier}
                            className={`px-1.5 py-1 text-center text-[10px] font-sans font-bold border ${
                              reached
                                ? 'bg-[#0e2226]/95 text-[#ece3d0]'
                                : 'bg-[#0b0e10]/80 border-[#2b3236] text-parchment/40'
                            }`}
                            style={
                              reached
                                ? { borderColor: forgeCfg.runicGlowColor }
                                : undefined
                            }
                          >
                            {tDef.badge}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Active Weapon Bonuses */}
                  <div className="grid grid-cols-3 gap-1.5 pt-1">
                    <div className="p-2 bg-[#0b0e11]/90 border border-[#30383d] text-center">
                      <div className="text-[9.5px] font-sans uppercase tracking-wider text-parchment/55">
                        Bonus ATQ
                      </div>
                      <div className="font-serif text-base font-bold text-[#e6c47c] tabular-nums">
                        +{currentStats.atkBonus}
                      </div>
                    </div>
                    <div className="p-2 bg-[#0b0e11]/90 border border-[#30383d] text-center">
                      <div className="text-[9.5px] font-sans uppercase tracking-wider text-parchment/55">
                        Brisure
                      </div>
                      <div className="font-serif text-base font-bold text-[#7de0d8] tabular-nums">
                        +{currentStats.breakBonus}
                      </div>
                    </div>
                    <div className="p-2 bg-[#0b0e11]/90 border border-[#30383d] text-center">
                      <div className="text-[9.5px] font-sans uppercase tracking-wider text-parchment/55">
                        Puissance
                      </div>
                      <div className="font-serif text-base font-bold text-[#ece3d0] tabular-nums">
                        +{Math.round(currentStats.atkMultiplierBonus * 100)}%
                      </div>
                    </div>
                  </div>
                </div>

                <p className="font-body text-[12px] italic leading-snug text-parchment/75 border-t border-parchment/15 pt-2">
                  « {forgeCfg.forgeFlavor} »
                </p>
              </section>

              {/* Right Column: Next Upgrade Forge OR Max-Tier Mastery Crest */}
              <section className="md:col-span-7 bg-[#121619]/95 border border-[#3a444a] p-3.5 flex flex-col justify-between gap-3 shadow-[3px_4px_14px_rgba(0,0,0,0.85)]">
                {nextTier ? (
                  <>
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2 border-b border-parchment/15 pb-2">
                        <div>
                          <div className="text-[10px] font-sans uppercase tracking-[0.18em] text-[#5ccbc2]">
                            Prochaine trempe · {nextTier.badge} {nextTier.title}
                          </div>
                          <h4 className="font-serif text-base font-extrabold text-[#ece3d0] leading-tight mt-0.5">
                            {nextWeaponTitle}
                          </h4>
                        </div>
                        <Swords
                          className="w-5 h-5 shrink-0 mt-0.5"
                          style={{ color: forgeCfg.runicGlowColor }}
                        />
                      </div>

                      <p className="font-body text-[12.5px] leading-snug text-[#e2d9c6]/90">
                        {nextTier.description}
                      </p>

                      {/* Stat Upgrade Delta Strip */}
                      <div className="grid grid-cols-3 gap-2">
                        <div className="px-2.5 py-2 bg-[#0a0d10]/90 border border-[#c89b4b]/35">
                          <div className="text-[9.5px] font-sans uppercase tracking-wider text-parchment/60">
                            Attaque
                          </div>
                          <div className="text-xs font-sans font-bold text-[#e6c47c] tabular-nums mt-0.5">
                            +{currentStats.atkBonus} → +{nextTier.atkBonus} ATQ
                          </div>
                        </div>
                        <div className="px-2.5 py-2 bg-[#0a0d10]/90 border border-[#5ccbc2]/35">
                          <div className="text-[9.5px] font-sans uppercase tracking-wider text-parchment/60">
                            Brisure
                          </div>
                          <div className="text-xs font-sans font-bold text-[#7de0d8] tabular-nums mt-0.5">
                            +{currentStats.breakBonus} → +{nextTier.breakBonus}
                          </div>
                        </div>
                        <div className="px-2.5 py-2 bg-[#0a0d10]/90 border border-[#424d54]">
                          <div className="text-[9.5px] font-sans uppercase tracking-wider text-parchment/60">
                            Éclat runique
                          </div>
                          <div className="text-xs font-sans font-bold text-[#ece3d0] mt-0.5">
                            {nextTier.tier === 1
                              ? 'Veines pâles'
                              : nextTier.tier === 2
                                ? 'Runes gravées'
                                : "Aura d'Ys"}
                          </div>
                        </div>
                      </div>

                      {/* Required Costs */}
                      <div className="space-y-1.5 pt-1">
                        <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/65">
                          Matériaux &amp; Essence requis
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {renderCostPills(nextTier.costs)}
                        </div>
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-parchment/15 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-body italic text-parchment/65">
                        {canAffordNextTier
                          ? "L'enclume et l'Essence d'Ys sont prêtes pour la trempe."
                          : "Rassemblez l'Essence d'Ys et les matériaux régionaux manquants."}
                      </span>

                      <button
                        type="button"
                        disabled={!canAffordNextTier}
                        onClick={handleForge}
                        className={`bd-button px-4 py-2 text-xs font-sans font-extrabold uppercase tracking-wider flex items-center gap-2 shrink-0 ${
                          canAffordNextTier
                            ? 'bg-[#5ccbc2] hover:bg-[#7ae0d8] text-[#071012] border-[#b4f7f1]'
                            : 'bg-[#121619]/80 text-parchment/45 border-[#2c3338] cursor-not-allowed'
                        }`}
                      >
                        <Hammer className="w-4 h-4" />
                        <span>Forger {nextTier.badge}</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center py-4 px-3 space-y-3">
                    <div
                      className="w-14 h-14 rotate-45 border-2 flex items-center justify-center shadow-[0_0_24px_rgba(92,203,194,0.35)]"
                      style={{
                        borderColor: forgeCfg.runicGlowColor,
                        backgroundColor: 'rgba(12, 28, 32, 0.92)',
                      }}
                    >
                      <CheckCircle2
                        className="w-7 h-7 -rotate-45"
                        style={{ color: forgeCfg.runicGlowColor }}
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="text-[10.5px] font-sans font-bold uppercase tracking-[0.22em] text-[#5ccbc2]">
                        Maîtrise Suprême · +3
                      </div>
                      <h4 className="font-serif text-xl font-extrabold text-[#f2d68d]">
                        Forge d&apos;Ys accomplie
                      </h4>
                      <p className="font-body text-[13px] text-[#e2d9c6]/90 max-w-md mx-auto leading-snug">
                        Votre <strong className="text-[#ece3d0]">{currentWeaponTitle}</strong> porte
                        désormais la trempe suprême des cinq terres du Finistère (+
                        {currentStats.atkBonus} ATQ, +{currentStats.breakBonus} Brisure, +
                        {Math.round(currentStats.atkMultiplierBonus * 100)}% puissance).
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#0e2326]/90 border border-[#5ccbc2]/55 text-[11px] font-sans font-semibold text-[#9cf2ea]">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Aura runique d&apos;Ys éveillée sur votre arme</span>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>

        {/* Footer with live Keyboard / Gamepad glyphs */}
        <footer className="px-4 py-2 border-t border-parchment/15 bg-[#090c0e]/90 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-sans text-parchment/65 shrink-0">
          <span>
            {isGamepad ? (
              <>
                <kbd className="px-1.5 py-0.5 bg-[#07090b] border border-parchment/25 text-parchment/85">
                  LB / RB
                </kbd>{' '}
                changer d&apos;onglet
              </>
            ) : (
              <>
                <kbd className="px-1.5 py-0.5 bg-[#07090b] border border-parchment/25 text-parchment/85">
                  Tab
                </kbd>{' '}
                changer d&apos;onglet
              </>
            )}
          </span>
          <span>
            Appuyez sur{' '}
            <kbd className="px-1.5 py-0.5 bg-[#07090b] border border-parchment/25 text-parchment/85">
              {glyph('cancel')}
            </kbd>{' '}
            pour refermer
          </span>
        </footer>
      </div>
    </div>
  );
}
