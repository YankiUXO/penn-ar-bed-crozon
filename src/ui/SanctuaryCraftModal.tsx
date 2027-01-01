import { useEffect, useState } from 'react';
import {
  Anchor,
  CheckCircle2,
  Flame,
  FlaskConical,
  Hammer,
  Heart,
  Sparkles,
  Sunrise,
  Sunset,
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
import { NPC_PROFILES } from '../config/npcProfiles';
import { soundEngine } from '../engine/audio/soundEngine';
import {
  subscribeGamepadButtons,
  useInputPrompts,
} from '../engine/input/inputManager';
import {
  HAVRE_UPGRADE_LIST,
  type HavreUpgradeId,
  useGameStore,
} from '../state/gameStore';

type CraftTab = 'brew' | 'forge' | 'chantier';

const SANCTUARY_META: Record<'katell' | 'tavern' | 'ronan', { title: string; subtitle: string }> = {
  katell: {
    title: 'Foyer de Katell',
    subtitle: 'Havre de Ker-Ys · Apothicaire, Forge & Chantier',
  },
  tavern: {
    title: "Âtre & Chantier de L'Ancre d'Ys",
    subtitle: 'Havre de Ker-Ys · Brassage, Forge Runique & Chantier Naval',
  },
  ronan: {
    title: 'Ermitage de Frère Ronan',
    subtitle: 'Mont Saint-Michel de Brasparts · Brasero sacré',
  },
};

function applyPriceModToCost(cost: CraftCost, priceMod: number): CraftCost {
  const safe = Number.isFinite(priceMod) ? Math.max(0.5, Math.min(1.5, priceMod)) : 1.0;
  return {
    essenceYs: cost.essenceYs > 0 ? Math.max(1, Math.round(cost.essenceYs * safe)) : 0,
    materials: { ...cost.materials },
  };
}

export function SanctuaryCraftModal() {
  const sanctuaryCraftOpen = useGameStore((s) => s.sanctuaryCraftOpen);
  const sanctuaryCraftSource = useGameStore((s) => s.sanctuaryCraftSource);
  const closeSanctuaryCraft = useGameStore((s) => s.closeSanctuaryCraft);
  const restAtSanctuary = useGameStore((s) => s.restAtSanctuary);
  const advanceTimeToPhase = useGameStore((s) => s.advanceTimeToPhase);
  const pushToast = useGameStore((s) => s.pushToast);
  const brewConsumable = useGameStore((s) => s.brewConsumable);
  const forgeWeaponUpgrade = useGameStore((s) => s.forgeWeaponUpgrade);
  const purchaseHavreUpgrade = useGameStore((s) => s.purchaseHavreUpgrade);
  const getHavreUpgradeCost = useGameStore((s) => s.getHavreUpgradeCost);

  const classId = useGameStore((s) => s.classId);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const consumables = useGameStore((s) => s.consumables);
  const forageMaterials = useGameStore((s) => s.forageMaterials);
  const essenceYs = useGameStore((s) => s.essenceYs);
  const weaponUpgradeTier = useGameStore((s) => s.weaponUpgradeTier);
  const havreUpgrades = useGameStore((s) => s.havreUpgrades);
  const npcs = useGameStore((s) => s.npcs);

  const [activeTab, setActiveTab] = useState<CraftTab>('brew');
  const { glyph, isGamepad } = useInputPrompts();

  const cycleTab = (dir: 1 | -1) => {
    const order: CraftTab[] = ['brew', 'forge', 'chantier'];
    setActiveTab((prev) => order[(order.indexOf(prev) + dir + order.length) % order.length]);
  };

  useEffect(() => {
    if (!sanctuaryCraftOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        soundEngine.playUiClick();
        closeSanctuaryCraft();
      } else if (e.code === 'Tab' || e.code === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        soundEngine.playUiClick();
        cycleTab(1);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        soundEngine.playUiClick();
        cycleTab(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [sanctuaryCraftOpen, closeSanctuaryCraft]);

  useEffect(() => {
    if (!sanctuaryCraftOpen) return;
    return subscribeGamepadButtons((button) => {
      if (!useGameStore.getState().sanctuaryCraftOpen) return;
      if (button === 'B') {
        soundEngine.playUiClick();
        closeSanctuaryCraft();
      } else if (button === 'RB' || button === 'DPAD_RIGHT') {
        soundEngine.playUiClick();
        cycleTab(1);
      } else if (button === 'LB' || button === 'DPAD_LEFT') {
        soundEngine.playUiClick();
        cycleTab(-1);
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

  const katellMod = npcs.katell?.activePriceMod ?? 1.0;
  const erwanMod = npcs.erwan?.activePriceMod ?? 1.0;
  const katellPct = Math.round((katellMod - 1) * 100);
  const erwanPct = Math.round((erwanMod - 1) * 100);

  const nextTierModCost = nextTier ? applyPriceModToCost(nextTier.costs, erwanMod) : null;
  const canAffordNextTier = nextTierModCost
    ? canAffordCosts(forageMaterials, essenceYs, nextTierModCost)
    : false;

  const renderPriceBadge = (pct: number) => {
    if (pct === 0) return null;
    return (
      <span
        className={`px-1.5 py-[1px] text-[9.5px] font-sans font-extrabold uppercase border ${
          pct < 0
            ? 'bg-emerald-950 border-emerald-500/70 text-emerald-300'
            : 'bg-red-950 border-red-500/70 text-red-300'
        }`}
      >
        {pct < 0 ? `${pct}%` : `+${pct}%`}
      </span>
    );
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
          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-sans border ${
            enough
              ? 'bg-[#12171a] border-[#424b50] text-[#e6dcc8]'
              : 'bg-[#2a1012] border-[#a63434]/65 text-red-200'
          }`}
        >
          <span
            className="w-2 h-2 rotate-45 border border-black shrink-0"
            style={{ backgroundColor: matDef.accentColor }}
          />
          <span>{matDef.shortLabel}</span>
          <strong className="tabular-nums">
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
          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-sans border ${
            enoughEssence
              ? 'bg-[#0e2326] border-[#5ccbc2]/60 text-[#9cf2ea]'
              : 'bg-[#2a1012] border-[#a63434]/65 text-red-200'
          }`}
        >
          <Sparkles className="w-3 h-3 text-[#56e8dc] shrink-0" />
          <span>Essence</span>
          <strong className="tabular-nums">
            {essenceYs}/{costs.essenceYs}
          </strong>
        </span>
      );
    }
    return pills;
  };

  const handleBuyUpgrade = (id: HavreUpgradeId) => {
    const ok = purchaseHavreUpgrade(id);
    if (ok) soundEngine.playWaysidePurified();
    else soundEngine.playUiClick();
  };

  const ownedUpgradesCount = HAVRE_UPGRADE_LIST.filter((u) => havreUpgrades[u.id]).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050709]/80 backdrop-blur-[2px] p-2.5 sm:p-3.5 select-none">
      <div className="absolute inset-0" onClick={closeSanctuaryCraft} />

      <div className="relative z-10 bd-panel-parchment w-full max-w-5xl max-h-[94vh] flex flex-col border-[#c89b4b]/60 overflow-hidden">
        {/* Header */}
        <header className="px-4 py-2.5 border-b border-[#3a3328] bg-[#0e0c09]/95 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 bg-[#22190e] border border-[#c89b4b]/65 flex items-center justify-center shrink-0">
              <Flame className="w-4 h-4 text-[#c89b4b]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif text-base sm:text-lg font-extrabold text-[#ece3d0] truncate">
                {meta.title}
              </h2>
              <p className="text-[11px] font-body italic text-parchment/65 truncate">
                {meta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                restAtSanctuary(source);
              }}
              className="bd-button px-3 py-1.5 bg-[#241b0d] hover:bg-[#332612] border-[#c89b4b]/75 text-[#f2d68d] text-[11px] font-sans font-bold flex items-center gap-1.5"
            >
              <Heart className="w-3.5 h-3.5 text-[#e6c47c]" />
              <span>Repos &amp; Banque</span>
              <span className="hidden sm:inline font-normal text-parchment/80 tabular-nums">
                ({Math.round(hp)}/{maxHp} PV)
              </span>
            </button>
            {(source === 'katell' || source === 'tavern') && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    restAtSanctuary(source);
                    advanceTimeToPhase('aube');
                    pushToast("Vous veillez jusqu’à l’aube (06h30).", 'amber');
                  }}
                  className="bd-button px-2.5 py-1.5 bg-[#1b1a16] hover:bg-[#2b261b] border-[#efc4a4]/60 text-[#f3d8be] text-[10.5px] font-sans font-semibold flex items-center gap-1"
                  title="Se reposer et avancer à l'aube (06h30)"
                >
                  <Sunrise className="w-3.5 h-3.5 text-[#efc4a4]" />
                  <span>Attendre l&apos;aube</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    restAtSanctuary(source);
                    advanceTimeToPhase('crepuscule');
                    pushToast('Vous attendez le crépuscule (19h15).', 'amber');
                  }}
                  className="bd-button px-2.5 py-1.5 bg-[#19151c] hover:bg-[#281e2c] border-[#d99164]/60 text-[#f0c09f] text-[10.5px] font-sans font-semibold flex items-center gap-1"
                  title="Se reposer et avancer au crépuscule (19h15)"
                >
                  <Sunset className="w-3.5 h-3.5 text-[#d99164]" />
                  <span>Attendre le crépuscule</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                closeSanctuaryCraft();
              }}
              className="bd-button p-1.5 bg-[#12171a] hover:bg-[#1e262b] text-parchment"
              aria-label="Fermer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Inventory Strip & 3-Tab Switcher */}
        <div className="px-4 py-2 border-b border-parchment/15 bg-[#0b0e11]/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#0d2226] border border-[#5ccbc2]/60 text-[11px] font-sans text-[#9cf2ea]">
              <Sparkles className="w-3.5 h-3.5 text-[#56e8dc]" />
              <span>{ESSENCE_YS_META.name}</span>
              <strong className="tabular-nums font-extrabold text-white">{essenceYs}</strong>
            </div>
            {FORAGE_MATERIAL_LIST.map((mat) => (
              <div
                key={mat.id}
                className="inline-flex items-center gap-1.5 px-2 py-1 bg-[#121619] border border-[#323a3f] text-[11px] font-sans text-[#dfd6c3]"
              >
                <span
                  className="w-2.5 h-2.5 rotate-45 border border-black"
                  style={{ backgroundColor: mat.accentColor }}
                />
                <span className="text-parchment/80">{mat.shortLabel}</span>
                <strong className="tabular-nums text-[#ece3d0]">
                  {forageMaterials[mat.id] ?? 0}
                </strong>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                setActiveTab('brew');
              }}
              className={`bd-button px-2.5 py-1.5 text-[10.5px] font-sans font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                activeTab === 'brew'
                  ? 'bg-[#c89b4b] text-[#090c0e] border-[#f0d388]'
                  : 'bg-[#12171b] text-[#d6ccb8]/80 border-[#343d42]'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span>Brassage</span>
              {renderPriceBadge(katellPct)}
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                setActiveTab('forge');
              }}
              className={`bd-button px-2.5 py-1.5 text-[10.5px] font-sans font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                activeTab === 'forge'
                  ? 'bg-[#5ccbc2] text-[#090c0e] border-[#a8f2eb]'
                  : 'bg-[#12171b] text-[#d6ccb8]/80 border-[#343d42]'
              }`}
            >
              <Hammer className="w-3.5 h-3.5" />
              <span>Forge</span>
              <span className="px-1 bg-[#0b0e10]/80 text-[#e6c47c] text-[9.5px]">
                {currentStats.badge}
              </span>
              {renderPriceBadge(erwanPct)}
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                setActiveTab('chantier');
              }}
              className={`bd-button px-2.5 py-1.5 text-[10.5px] font-sans font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                activeTab === 'chantier'
                  ? 'bg-[#d99a4e] text-[#090c0e] border-[#f3d188]'
                  : 'bg-[#12171b] text-[#d6ccb8]/80 border-[#343d42]'
              }`}
            >
              <Anchor className="w-3.5 h-3.5" />
              <span>Chantier du Havre</span>
              <span className="px-1 bg-[#0b0e10]/80 text-[#9ce3dc] text-[9.5px] tabular-nums">
                {ownedUpgradesCount}/{HAVRE_UPGRADE_LIST.length}
              </span>
            </button>
          </div>
        </div>

        {/* Content */}
        <div
          className="flex-1 overflow-y-auto p-3.5"
          style={{
            background:
              'radial-gradient(ellipse at top, rgba(48, 36, 22, 0.3), rgba(10, 12, 14, 0.96) 75%)',
          }}
        >
          {activeTab === 'brew' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {BREW_RECIPES.map((recipe) => {
                const itemMeta = CONSUMABLES_CATALOG[recipe.consumableId];
                const carried = consumables[recipe.consumableId] ?? 0;
                const isFull = carried >= recipe.maxCarry;
                const modCost = applyPriceModToCost(recipe.costs, katellMod);
                const affordable = canAffordCosts(forageMaterials, essenceYs, modCost);
                const canCraft = !isFull && affordable;
                return (
                  <article
                    key={recipe.id}
                    className={`flex flex-col justify-between p-3 border ${
                      canCraft ? 'bg-[#16130f] border-[#c89b4b]/55' : 'bg-[#111417] border-[#31383c]'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rotate-45 border border-black shrink-0"
                            style={{ backgroundColor: itemMeta.accentColor }}
                          />
                          <div>
                            <h3 className="font-serif text-sm font-bold text-[#ece3d0]">
                              {recipe.title}
                            </h3>
                            <p className="text-[10px] font-sans italic text-[#c89b4b]/85">
                              {recipe.subtitle}
                            </p>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 text-[10px] font-sans font-bold tabular-nums border bg-[#0e1215] border-[#424b50] text-[#dfd6c3]">
                          {carried}/{recipe.maxCarry}
                        </span>
                      </div>
                      <p className="font-body text-xs text-[#e2d9c6]/90">{itemMeta.description}</p>
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-parchment/15 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1.5">{renderCostPills(modCost)}</div>
                      <button
                        type="button"
                        disabled={!canCraft}
                        onClick={() => {
                          const ok = brewConsumable(recipe.id);
                          if (ok) soundEngine.playArcaneDiscovery(false);
                          else soundEngine.playUiClick();
                        }}
                        className={`bd-button px-3 py-1.5 text-[10.5px] font-sans font-bold uppercase ${
                          canCraft
                            ? 'bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e]'
                            : 'bg-[#121619] text-parchment/40 border-[#2c3338] cursor-not-allowed'
                        }`}
                      >
                        {isFull ? 'Plein' : affordable ? 'Brasser' : 'Manquant'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {activeTab === 'forge' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <section className="md:col-span-5 bg-[#15130f] border border-[#c89b4b]/50 p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-sans uppercase text-[#c89b4b]">
                      {classCfg.name}
                    </div>
                    <h3 className="font-serif text-base font-extrabold text-[#ece3d0]">
                      {currentWeaponTitle}
                    </h3>
                  </div>
                  <span
                    className="px-2 py-0.5 text-xs font-sans font-extrabold border"
                    style={{
                      color: forgeCfg.runicGlowColor,
                      borderColor: forgeCfg.runicGlowColor,
                      backgroundColor: 'rgba(10,16,20,0.9)',
                    }}
                  >
                    {currentStats.badge}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {WEAPON_UPGRADE_TIER_LIST.map((tDef) => (
                    <div
                      key={tDef.tier}
                      className={`py-1 text-center text-[10px] font-sans font-bold border ${
                        weaponUpgradeTier >= tDef.tier
                          ? 'bg-[#0e2226] text-[#ece3d0] border-[#5ccbc2]'
                          : 'bg-[#0b0e10] border-[#2b3236] text-parchment/40'
                      }`}
                    >
                      {tDef.badge}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="p-1.5 bg-[#0b0e11] border border-[#30383d]">
                    <div className="text-[9px] uppercase text-parchment/55">ATQ</div>
                    <div className="font-serif text-sm font-bold text-[#e6c47c]">
                      +{currentStats.atkBonus}
                    </div>
                  </div>
                  <div className="p-1.5 bg-[#0b0e11] border border-[#30383d]">
                    <div className="text-[9px] uppercase text-parchment/55">Brisure</div>
                    <div className="font-serif text-sm font-bold text-[#7de0d8]">
                      +{currentStats.breakBonus}
                    </div>
                  </div>
                  <div className="p-1.5 bg-[#0b0e11] border border-[#30383d]">
                    <div className="text-[9px] uppercase text-parchment/55">Multi.</div>
                    <div className="font-serif text-sm font-bold text-[#ece3d0]">
                      +{Math.round(currentStats.atkMultiplierBonus * 100)}%
                    </div>
                  </div>
                </div>
                <p className="text-xs italic font-body text-parchment/70 border-t border-parchment/15 pt-2">
                  « {forgeCfg.forgeFlavor} »
                </p>
              </section>

              <section className="md:col-span-7 bg-[#121619] border border-[#3a444a] p-3.5 flex flex-col justify-between gap-3">
                {nextTier && nextTierModCost ? (
                  <>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-sans uppercase text-[#5ccbc2]">
                            Prochaine trempe · {nextTier.badge} ({weaponUpgradeTier}/{MAX_WEAPON_UPGRADE_TIER})
                          </div>
                          <h4 className="font-serif text-base font-extrabold text-[#ece3d0]">
                            {nextWeaponTitle}
                          </h4>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {renderPriceBadge(erwanPct)}
                          <Swords className="w-5 h-5" style={{ color: forgeCfg.runicGlowColor }} />
                        </div>
                      </div>
                      <p className="font-body text-xs text-[#e2d9c6]/90">{nextTier.description}</p>
                      <div className="grid grid-cols-3 gap-1.5 text-[11px] font-sans font-bold">
                        <div className="p-2 bg-[#0a0d10] border border-[#c89b4b]/35 text-[#e6c47c]">
                          +{currentStats.atkBonus} → +{nextTier.atkBonus} ATQ
                        </div>
                        <div className="p-2 bg-[#0a0d10] border border-[#5ccbc2]/35 text-[#7de0d8]">
                          +{currentStats.breakBonus} → +{nextTier.breakBonus} Bris.
                        </div>
                        <div className="p-2 bg-[#0a0d10] border border-[#424d54] text-[#ece3d0]">
                          +{Math.round(currentStats.atkMultiplierBonus * 100)}% → +
                          {Math.round(nextTier.atkMultiplierBonus * 100)}%
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {renderCostPills(nextTierModCost)}
                      </div>
                    </div>
                    <div className="flex justify-end pt-2 border-t border-parchment/15">
                      <button
                        type="button"
                        disabled={!canAffordNextTier}
                        onClick={() => {
                          const ok = forgeWeaponUpgrade();
                          if (ok) soundEngine.playWaysidePurified();
                          else soundEngine.playUiClick();
                        }}
                        className={`bd-button px-4 py-2 text-xs font-sans font-extrabold uppercase flex items-center gap-2 ${
                          canAffordNextTier
                            ? 'bg-[#5ccbc2] hover:bg-[#7ae0d8] text-[#071012]'
                            : 'bg-[#121619] text-parchment/40 border-[#2c3338] cursor-not-allowed'
                        }`}
                      >
                        <Hammer className="w-4 h-4" />
                        <span>Forger {nextTier.badge}</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="text-center py-6 space-y-2">
                    <CheckCircle2 className="w-8 h-8 mx-auto text-[#5ccbc2]" />
                    <h4 className="font-serif text-lg font-extrabold text-[#f2d68d]">
                      Forge d&apos;Ys accomplie (+3 · +45%)
                    </h4>
                    <p className="text-xs font-body text-parchment/80">
                      Votre {currentWeaponTitle} porte l&apos;aura suprême d&apos;Armorique.
                    </p>
                  </div>
                )}
              </section>
            </div>
          )}

          {activeTab === 'chantier' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {HAVRE_UPGRADE_LIST.map((up) => {
                const owned = havreUpgrades[up.id];
                const cost = getHavreUpgradeCost(up.id);
                const npcMod = npcs[up.discountNpcId]?.activePriceMod ?? 1.0;
                const npcPct = Math.round((npcMod - 1) * 100);
                const npcShort = NPC_PROFILES[up.discountNpcId]?.shortName ?? up.discountNpcId;
                const affordable = canAffordCosts(forageMaterials, essenceYs, cost);
                return (
                  <article
                    key={up.id}
                    className={`flex flex-col justify-between p-3 border ${
                      owned
                        ? 'bg-[#0e221d] border-[#4ec9a0]/70'
                        : affordable
                          ? 'bg-[#15120d] border-[#c89b4b]/60'
                          : 'bg-[#111417] border-[#31383c]'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-serif text-sm font-bold text-[#ece3d0]">
                            {up.title}
                          </h3>
                          <p className="text-[10px] font-sans italic text-[#c89b4b]/85">
                            {up.subtitle}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {renderPriceBadge(npcPct)}
                          {owned && <CheckCircle2 className="w-4 h-4 text-[#7ef2c8]" />}
                        </div>
                      </div>
                      <p className="text-xs font-body text-[#e2d9c6]/90 leading-snug">
                        {up.description}
                      </p>
                      <div className="text-[10px] font-sans text-parchment/55">
                        Tarif lié à la joute de <strong className="text-parchment/80">{npcShort}</strong>
                      </div>
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-parchment/15 flex flex-wrap items-center justify-between gap-2">
                      {owned ? (
                        <span className="text-[11px] font-sans font-bold uppercase tracking-wider text-[#7ef2c8]">
                          Installé au Havre
                        </span>
                      ) : (
                        <>
                          <div className="flex flex-wrap gap-1.5">{renderCostPills(cost)}</div>
                          <button
                            type="button"
                            disabled={!affordable}
                            onClick={() => handleBuyUpgrade(up.id)}
                            className={`bd-button px-3 py-1.5 text-[10.5px] font-sans font-bold uppercase ${
                              affordable
                                ? 'bg-[#d99a4e] hover:bg-[#eab166] text-[#090c0e]'
                                : 'bg-[#121619] text-parchment/40 border-[#2c3338] cursor-not-allowed'
                            }`}
                          >
                            {affordable ? 'Construire' : 'Manquant'}
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="px-4 py-2 border-t border-parchment/15 bg-[#090c0e]/90 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-sans text-parchment/60 shrink-0">
          <span>{isGamepad ? 'LB / RB changer d’onglet' : 'Tab changer d’onglet'}</span>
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
