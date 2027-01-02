import { useEffect, useMemo, useState } from 'react';
import {
  Anchor,
  BedDouble,
  CheckCircle2,
  Clock,
  Coins,
  Flame,
  FlaskConical,
  Hammer,
  Heart,
  RotateCcw,
  Shield,
  Sparkles,
  Store,
  Sunrise,
  Sunset,
  Swords,
  UtensilsCrossed,
  Wrench,
  X,
} from 'lucide-react';
import { formatWorldClock } from '../config/atmosphere';
import { CHARACTER_CLASSES } from '../config/classes';
import { CONSUMABLES_CATALOG, CONSUMABLE_MAX_CARRY } from '../config/consumables';
import {
  BRETON_MEAL_LIST,
  INN_REST_OPTIONS,
  canAffordInnRest,
  canAffordMealDirect,
  canCookMeal,
  computeTargetHourAfterInnRest,
  getInnRestPriceEcus,
  getMealCookCost,
  getMealDirectPriceEcus,
} from '../config/cooking';
import {
  DOMAIN_RUNES,
  DOMAIN_RUNE_LIST,
  getEquipmentById,
} from '../config/equipment';
import {
  ESSENCE_YS_META,
  FORAGE_MATERIAL_IDS,
  FORAGE_MATERIAL_LIST,
  FORAGE_MATERIALS,
} from '../config/foraging';
import {
  ALCHEMY_RECIPES,
  BREW_RECIPES,
  CLASS_WEAPON_FORGE_CONFIG,
  GEAR_ARMOR_FORGE_TIER_LIST,
  GEAR_WEAPON_FORGE_TIER_LIST,
  MAX_GEAR_ENHANCE_LEVEL,
  applyPriceModToGearForgeCost,
  canAffordCosts,
  canAffordGearForge,
  getGearArmorForgeStats,
  getGearWeaponForgeStats,
  getNextGearArmorForgeTier,
  getNextGearWeaponForgeTier,
  sanitizeGearEnhanceLevel,
  type CraftCost,
  type GearForgeCost,
} from '../config/forging';
import { NPC_PROFILES } from '../config/npcProfiles';
import {
  getRespecCostEcus,
  getTotalAllocatedPoints,
} from '../config/progression';
import { getSpentTalentPoints } from '../config/talentTrees';
import { soundEngine } from '../engine/audio/soundEngine';
import {
  subscribeGamepadButtons,
  useInputPrompts,
} from '../engine/input/inputManager';
import {
  HAVRE_UPGRADE_LIST,
  type HavreUpgradeId,
  getHoldUsedSlots,
  getMaxBoatHull,
  useGameStore,
} from '../state/gameStore';
import type {
  SanctuaryCraftSource,
  SanctuaryCraftTab,
} from '../state/slices/types';

const SANCTUARY_META: Record<
  SanctuaryCraftSource,
  { title: string; subtitle: string; shopNpc: 'erwan' | 'katell' | 'yann' }
> = {
  katell: {
    title: 'Foyer & Apothicaire de Katell',
    subtitle: 'Havre de Ker-Ys · Cuisine Bretonne, Alchimie & Repos',
    shopNpc: 'katell',
  },
  tavern: {
    title: "Auberge & Âtre de L'Ancre d'Ys",
    subtitle: 'Havre de Ker-Ys · Nuitées, Cuisine Bretonne, Forge & Chantier',
    shopNpc: 'katell',
  },
  ronan: {
    title: 'Ermitage de Frère Ronan',
    subtitle: 'Mont Saint-Michel de Brasparts · Brasero sacré & Sanctuaire',
    shopNpc: 'katell',
  },
  erwan: {
    title: "Forge Runique d'Erwan le Marteleur",
    subtitle: 'Havre de Ker-Ys · Trempe +1→+5, Armures & Runes de Domaine',
    shopNpc: 'erwan',
  },
  corentin: {
    title: 'Chantier Naval de Corentin & Yann',
    subtitle: 'Cale de Ker-Ys · Améliorations du Navire & Réparations de Coque',
    shopNpc: 'yann',
  },
};

const TAB_ORDER: ReadonlyArray<SanctuaryCraftTab> = [
  'inn',
  'alchemy',
  'forge',
  'shipyard',
];

function applyPriceModToLegacyCost(cost: CraftCost, priceMod: number): CraftCost {
  const safe = Number.isFinite(priceMod) ? Math.max(0.5, Math.min(1.5, priceMod)) : 1.0;
  return {
    essenceYs: cost.essenceYs > 0 ? Math.max(1, Math.round(cost.essenceYs * safe)) : 0,
    materials: { ...cost.materials },
  };
}

export function SanctuaryCraftModal() {
  const sanctuaryCraftOpen = useGameStore((s) => s.sanctuaryCraftOpen);
  const sanctuaryCraftSource = useGameStore((s) => s.sanctuaryCraftSource);
  const storeCraftTab = useGameStore((s) => s.sanctuaryCraftTab);
  const closeSanctuaryCraft = useGameStore((s) => s.closeSanctuaryCraft);
  const openInventoryShop = useGameStore((s) => s.openInventoryShop);
  const bankExpeditionHaul = useGameStore((s) => s.bankExpeditionHaul);
  const brewConsumable = useGameStore((s) => s.brewConsumable);
  const craftAlchemyRecipe = useGameStore((s) => s.craftAlchemyRecipe);
  const forgeEquippedGear = useGameStore((s) => s.forgeEquippedGear);
  const engraveWeaponRune = useGameStore((s) => s.engraveWeaponRune);
  const orderOrCookMeal = useGameStore((s) => s.orderOrCookMeal);
  const restAtInn = useGameStore((s) => s.restAtInn);
  const respecBuildAtInn = useGameStore((s) => s.respecBuildAtInn);
  const purchaseHavreUpgrade = useGameStore((s) => s.purchaseHavreUpgrade);
  const getHavreUpgradeCost = useGameStore((s) => s.getHavreUpgradeCost);
  const repairBoatHull = useGameStore((s) => s.repairBoatHull);
  const getDerivedHeroStats = useGameStore((s) => s.getDerivedHeroStats);

  const classId = useGameStore((s) => s.classId);
  const level = useGameStore((s) => s.level);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const ecus = useGameStore((s) => s.ecus);
  const essenceYs = useGameStore((s) => s.essenceYs);
  const veilPressure = useGameStore((s) => s.veilPressure);
  const worldTimeHours = useGameStore((s) => s.worldTimeHours);
  const consumables = useGameStore((s) => s.consumables);
  const forageMaterials = useGameStore((s) => s.forageMaterials);
  const tacticalAlchemyStock = useGameStore((s) => s.tacticalAlchemyStock);
  const unbankedHold = useGameStore((s) => s.unbankedHold);
  const havreUpgrades = useGameStore((s) => s.havreUpgrades);
  const boatHull = useGameStore((s) => s.boatHull);
  const equippedGear = useGameStore((s) => s.equippedGear);
  const gearForgeLevels = useGameStore((s) => s.gearForgeLevels);
  const weaponRunes = useGameStore((s) => s.weaponRunes);
  const activeMealBuff = useGameStore((s) => s.activeMealBuff);
  const allocatedAttributes = useGameStore((s) => s.allocatedAttributes);
  const unlockedTalents = useGameStore((s) => s.unlockedTalents);
  const npcs = useGameStore((s) => s.npcs);

  const [activeTab, setActiveTab] = useState<SanctuaryCraftTab>('inn');
  const { glyph, isGamepad } = useInputPrompts();

  // Sync local activeTab whenever modal opens or storeCraftTab changes
  useEffect(() => {
    if (sanctuaryCraftOpen) {
      setActiveTab(storeCraftTab ?? 'inn');
    }
  }, [sanctuaryCraftOpen, storeCraftTab]);

  const cycleTab = (dir: 1 | -1) => {
    setActiveTab(
      (prev) => TAB_ORDER[(TAB_ORDER.indexOf(prev) + dir + TAB_ORDER.length) % TAB_ORDER.length]
    );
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
        e.stopPropagation();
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

  const verveDiscountPct = useMemo(() => {
    try {
      return Math.max(0, Math.min(35, getDerivedHeroStats?.()?.shopDiscountPct ?? 0));
    } catch {
      return 0;
    }
  }, [getDerivedHeroStats, allocatedAttributes, unlockedTalents, equippedGear, activeMealBuff, level]);

  if (!sanctuaryCraftOpen) return null;

  const source: SanctuaryCraftSource = sanctuaryCraftSource ?? 'katell';
  const meta = SANCTUARY_META[source];
  const classCfg = CHARACTER_CLASSES[classId];
  const forgeCfg = CLASS_WEAPON_FORGE_CONFIG[classId];

  const computeEffMod = (npcKey: 'katell' | 'erwan' | 'gwenola' | 'yann' | 'corentin') => {
    const npcMod = npcs[npcKey]?.activePriceMod ?? 1.0;
    return Math.max(0.5, Math.min(1.5, npcMod * (1 - verveDiscountPct / 100)));
  };

  const katellEffMod = computeEffMod('katell');
  const erwanEffMod = computeEffMod('erwan');
  const gwenolaEffMod = computeEffMod('gwenola');
  const katellPct = Math.round((katellEffMod - 1) * 100);
  const erwanPct = Math.round((erwanEffMod - 1) * 100);

  const equippedWeapon = getEquipmentById(equippedGear.weapon);
  const equippedArmor = getEquipmentById(equippedGear.armor);
  const weaponForgeLvl = equippedWeapon
    ? sanitizeGearEnhanceLevel(gearForgeLevels[equippedWeapon.id] ?? 0)
    : 0;
  const armorForgeLvl = equippedArmor
    ? sanitizeGearEnhanceLevel(gearForgeLevels[equippedArmor.id] ?? 0)
    : 0;
  const weaponTierCur = getGearWeaponForgeStats(weaponForgeLvl);
  const weaponTierNext = getNextGearWeaponForgeTier(weaponForgeLvl);
  const weaponNextCost = weaponTierNext
    ? applyPriceModToGearForgeCost(weaponTierNext.costs, erwanEffMod)
    : null;
  const canForgeWeapon = Boolean(
    equippedWeapon?.forgeable &&
      weaponNextCost &&
      canAffordGearForge(forageMaterials, essenceYs, ecus, weaponNextCost)
  );

  const armorTierCur = getGearArmorForgeStats(armorForgeLvl);
  const armorTierNext = getNextGearArmorForgeTier(armorForgeLvl);
  const armorNextCost = armorTierNext
    ? applyPriceModToGearForgeCost(armorTierNext.costs, erwanEffMod)
    : null;
  const canForgeArmor = Boolean(
    equippedArmor?.forgeable &&
      armorNextCost &&
      canAffordGearForge(forageMaterials, essenceYs, ecus, armorNextCost)
  );

  const activeWeaponRuneId = equippedWeapon ? weaponRunes[equippedWeapon.id] ?? null : null;
  const activeWeaponRuneDef = activeWeaponRuneId ? DOMAIN_RUNES[activeWeaponRuneId] : null;
  const runeMerchantNpc: 'erwan' | 'gwenola' = source === 'erwan' ? 'erwan' : 'gwenola';
  const runeEffMod = runeMerchantNpc === 'erwan' ? erwanEffMod : gwenolaEffMod;

  const holdUsed = getHoldUsedSlots(unbankedHold);
  const maxBoatHull = getMaxBoatHull(havreUpgrades);
  const ownedUpgradesCount = HAVRE_UPGRADE_LIST.filter((u) => havreUpgrades[u.id]).length;

  const respecCost = getRespecCostEcus(level);
  const spentBuildPoints =
    getTotalAllocatedPoints(allocatedAttributes) +
    getSpentTalentPoints(unlockedTalents, classId);
  const canRespec = spentBuildPoints > 0 && ecus >= respecCost;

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

  const renderCostPills = (costs: CraftCost | GearForgeCost) => {
    const pills: JSX.Element[] = [];
    const ecuCost = 'ecus' in costs ? costs.ecus : 0;
    if (ecuCost > 0) {
      const enoughEcus = ecus >= ecuCost;
      pills.push(
        <span
          key="ecus"
          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-sans border ${
            enoughEcus
              ? 'bg-[#221a0c] border-[#e5bc5c]/65 text-[#f5d784]'
              : 'bg-[#2a1012] border-[#a63434]/65 text-red-200'
          }`}
        >
          <Coins className="w-3 h-3 text-[#f0c048] shrink-0" />
          <strong className="tabular-nums">{ecuCost} Écus</strong>
        </span>
      );
    }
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050709]/82 backdrop-blur-[2px] p-2 sm:p-3.5 select-none">
      <div className="absolute inset-0" onClick={closeSanctuaryCraft} />

      <div className="relative z-10 bd-panel-parchment w-full max-w-6xl max-h-[94vh] flex flex-col border-[#c89b4b]/65 overflow-hidden">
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
            <div className="inline-flex items-center gap-1 px-2 py-1 bg-[#14171a] border border-[#3a4248] text-[10.5px] font-sans text-parchment/85 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-[#efc4a4]" />
              <span>{formatWorldClock(worldTimeHours)}</span>
              <span className="text-parchment/40">·</span>
              <Heart className="w-3 h-3 text-rose-400" />
              <span>
                {Math.round(hp)}/{maxHp}
              </span>
              <span className="text-parchment/40">·</span>
              <span className="text-cyan-300">Voile {Math.round(veilPressure)}%</span>
            </div>

            {holdUsed > 0 && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  bankExpeditionHaul();
                }}
                className="bd-button px-2.5 py-1.5 bg-[#0f2428] hover:bg-[#17353b] border-[#5ccbc2]/70 text-[#9cf2ea] text-[10.5px] font-sans font-bold"
              >
                Banquer la cale ({holdUsed})
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                openInventoryShop(meta.shopNpc);
              }}
              className="bd-button px-2.5 py-1.5 bg-[#22190d] hover:bg-[#312412] border-[#c89b4b]/70 text-[#f2d68d] text-[10.5px] font-sans font-bold flex items-center gap-1"
            >
              <Store className="w-3.5 h-3.5" />
              <span>Boutique</span>
            </button>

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

        {/* Currency/Materials Strip + 4-Tab Switcher */}
        <div className="px-4 py-2 border-b border-parchment/15 bg-[#0b0e11]/92 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#241b0c] border border-[#e5bc5c]/70 text-[11px] font-sans text-[#f5d784]">
              <Coins className="w-3.5 h-3.5 text-[#f0c048]" />
              <strong className="tabular-nums font-extrabold text-white">{ecus}</strong>
              <span className="text-[9.5px] uppercase text-[#e5bc5c]/80">Écus</span>
            </div>
            <div className="inline-flex items-center gap-1.5 px-2 py-1 bg-[#0d2226] border border-[#5ccbc2]/60 text-[11px] font-sans text-[#9cf2ea]">
              <Sparkles className="w-3.5 h-3.5 text-[#56e8dc]" />
              <span>{ESSENCE_YS_META.shortLabel}</span>
              <strong className="tabular-nums font-extrabold text-white">{essenceYs}</strong>
            </div>
            {FORAGE_MATERIAL_LIST.map((mat) => (
              <div
                key={mat.id}
                className="inline-flex items-center gap-1 px-2 py-1 bg-[#121619] border border-[#323a3f] text-[10.5px] font-sans text-[#dfd6c3]"
              >
                <span
                  className="w-2 h-2 rotate-45 border border-black"
                  style={{ backgroundColor: mat.accentColor }}
                />
                <span className="text-parchment/75">{mat.shortLabel}</span>
                <strong className="tabular-nums text-[#ece3d0]">
                  {forageMaterials[mat.id] ?? 0}
                </strong>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                setActiveTab('inn');
              }}
              className={`bd-button px-2.5 py-1.5 text-[10.5px] font-sans font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                activeTab === 'inn'
                  ? 'bg-[#d99a4e] text-[#090c0e] border-[#f3d188]'
                  : 'bg-[#12171b] text-[#d6ccb8]/80 border-[#343d42]'
              }`}
            >
              <UtensilsCrossed className="w-3.5 h-3.5" />
              <span>Auberge &amp; Cuisine</span>
              {renderPriceBadge(katellPct)}
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                setActiveTab('alchemy');
              }}
              className={`bd-button px-2.5 py-1.5 text-[10.5px] font-sans font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                activeTab === 'alchemy'
                  ? 'bg-[#c89b4b] text-[#090c0e] border-[#f0d388]'
                  : 'bg-[#12171b] text-[#d6ccb8]/80 border-[#343d42]'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span>Alchimie</span>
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
              <span>Forge Runique</span>
              <span className="px-1 bg-[#0b0e10]/80 text-[#e6c47c] text-[9.5px] tabular-nums">
                +{weaponForgeLvl}
              </span>
              {renderPriceBadge(erwanPct)}
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                setActiveTab('shipyard');
              }}
              className={`bd-button px-2.5 py-1.5 text-[10.5px] font-sans font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                activeTab === 'shipyard'
                  ? 'bg-[#5db9c7] text-[#090c0e] border-[#a6e7f0]'
                  : 'bg-[#12171b] text-[#d6ccb8]/80 border-[#343d42]'
              }`}
            >
              <Anchor className="w-3.5 h-3.5" />
              <span>Chantier Naval</span>
              <span className="px-1 bg-[#0b0e10]/80 text-[#9ce3dc] text-[9.5px] tabular-nums">
                {ownedUpgradesCount}/{HAVRE_UPGRADE_LIST.length}
              </span>
            </button>
          </div>
        </div>

        {/* Tab Content */}
        <div
          className="flex-1 overflow-y-auto p-3.5 space-y-4"
          style={{
            background:
              'radial-gradient(ellipse at top, rgba(48, 36, 22, 0.32), rgba(10, 12, 14, 0.96) 75%)',
          }}
        >
          {/* ============================================================== */}
          {/* TAB 1 : INN, BRETON CUISINE & BUILD RESPEC                     */}
          {/* ============================================================== */}
          {activeTab === 'inn' && (
            <div className="space-y-4">
              {/* Active Meal Buff Banner */}
              {activeMealBuff && (
                <div className="p-3 bg-[#1e170c] border border-[#e5bc5c]/70 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <UtensilsCrossed className="w-4 h-4 text-[#f0c048] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-serif text-sm font-extrabold text-[#f5d784]">
                        Repas actif : {activeMealBuff.name}
                      </div>
                      <div className="text-[11px] font-sans text-parchment/80 flex flex-wrap gap-2">
                        {activeMealBuff.maxHpPct > 0 && (
                          <span>+{Math.round(activeMealBuff.maxHpPct * 100)}% PV</span>
                        )}
                        {activeMealBuff.atkPct > 0 && (
                          <span>+{Math.round(activeMealBuff.atkPct * 100)}% ATQ</span>
                        )}
                        {activeMealBuff.defenseBonus > 0 && (
                          <span>+{activeMealBuff.defenseBonus} DEF</span>
                        )}
                        {activeMealBuff.veilResistPct > 0 && (
                          <span>-{activeMealBuff.veilResistPct}% Voile</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] font-sans font-bold text-[#9cf2ea] tabular-nums">
                    {activeMealBuff.remainingCombats} combats ·{' '}
                    {Math.ceil(activeMealBuff.remainingHours)}h restantes
                  </div>
                </div>
              )}

              {/* Paid Inn Rest Options */}
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-serif text-sm font-extrabold uppercase tracking-wide text-[#f2d68d] flex items-center gap-1.5">
                    <BedDouble className="w-4 h-4 text-[#e5bc5c]" />
                    <span>Nuitées &amp; Repos d&apos;Auberge</span>
                  </h3>
                  <span className="text-[10.5px] font-sans text-parchment/60">
                    Restaure santé, calme le Voile et avance l&apos;horloge
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {INN_REST_OPTIONS.map((opt) => {
                    const price = getInnRestPriceEcus(opt, katellEffMod, 0);
                    const affordable = canAffordInnRest(ecus, opt, katellEffMod, 0);
                    const destHour = formatWorldClock(
                      computeTargetHourAfterInnRest(worldTimeHours, opt)
                    );
                    return (
                      <article
                        key={opt.id}
                        className="p-3 bg-[#14120e] border border-[#3f3629] flex flex-col justify-between gap-2"
                      >
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="font-serif text-sm font-bold text-[#ece3d0]">
                              {opt.name}
                            </h4>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9.5px] font-sans font-bold bg-[#0c1014] border border-[#3b444c] text-[#efc4a4] shrink-0">
                              {opt.timeAdvance === 'aube' ? (
                                <Sunrise className="w-3 h-3" />
                              ) : opt.timeAdvance === 'crepuscule' ? (
                                <Sunset className="w-3 h-3" />
                              ) : (
                                <Clock className="w-3 h-3" />
                              )}
                              <span>{destHour}</span>
                            </span>
                          </div>
                          <p className="text-[11px] font-body text-parchment/80 leading-snug">
                            {opt.description}
                          </p>
                        </div>

                        <div className="pt-2 border-t border-parchment/15 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-xs font-sans font-extrabold text-[#f5d784] tabular-nums">
                            <Coins className="w-3.5 h-3.5 text-[#f0c048]" />
                            <span>{price} Écus</span>
                          </span>
                          <button
                            type="button"
                            disabled={!affordable}
                            onClick={() => restAtInn(opt.id)}
                            className={`bd-button px-3 py-1 text-[10.5px] font-sans font-extrabold uppercase ${
                              affordable
                                ? 'bg-[#d99a4e] hover:bg-[#ebb166] text-[#090c0e]'
                                : 'bg-[#121619] border-[#2c3338] text-parchment/40 cursor-not-allowed'
                            }`}
                          >
                            {affordable ? 'Dormir' : 'Écus insuffisants'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              {/* Breton Cuisine */}
              <section className="space-y-2 pt-2 border-t border-parchment/15">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-serif text-sm font-extrabold uppercase tracking-wide text-[#f2d68d] flex items-center gap-1.5">
                    <UtensilsCrossed className="w-4 h-4 text-[#e5bc5c]" />
                    <span>Cuisine Bretonne d&apos;Auberge (Buffs d&apos;Expédition)</span>
                  </h3>
                  <span className="text-[10.5px] font-sans text-parchment/60">
                    Commandez en Écus ou cuisinez à tarif réduit avec vos récoltes
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {BRETON_MEAL_LIST.map((meal) => {
                    const buyPrice = getMealDirectPriceEcus(meal, katellEffMod, 0);
                    const cookCost = getMealCookCost(meal, katellEffMod, 0);
                    const canBuy = canAffordMealDirect(ecus, meal, katellEffMod, 0);
                    const canCook = canCookMeal(
                      forageMaterials,
                      ecus,
                      meal,
                      katellEffMod,
                      0
                    );
                    const isActive = activeMealBuff?.mealId === meal.id;

                    return (
                      <article
                        key={meal.id}
                        className={`p-3 border flex flex-col justify-between gap-2 ${
                          isActive
                            ? 'bg-[#1c160d] border-[#e5bc5c]'
                            : 'bg-[#131210] border-[#36322b]'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rotate-45 border border-black shrink-0"
                                style={{ backgroundColor: meal.accentColor }}
                              />
                              <div className="min-w-0">
                                <h4 className="font-serif text-sm font-bold text-[#ece3d0] truncate">
                                  {meal.name}
                                </h4>
                                <p className="text-[10px] font-sans italic text-[#c89b4b]/85 truncate">
                                  {meal.subtitle}
                                </p>
                              </div>
                            </div>
                            <span className="px-1.5 py-0.5 text-[9.5px] font-sans font-bold bg-[#0d1114] border border-[#3a434a] text-[#9cf2ea] shrink-0 tabular-nums">
                              {meal.buff.combats} combats
                            </span>
                          </div>
                          <p className="text-xs font-body text-[#e2d9c6]/90 leading-snug">
                            {meal.description}
                          </p>
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {renderCostPills({
                              ecus: cookCost.ecus,
                              essenceYs: 0,
                              materials: cookCost.materials,
                            })}
                          </div>
                        </div>

                        <div className="pt-2 border-t border-parchment/15 flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={!canBuy}
                            onClick={() => orderOrCookMeal(meal.id, 'buy')}
                            className={`bd-button px-2.5 py-1.5 text-[10.5px] font-sans font-extrabold uppercase flex items-center gap-1 ${
                              canBuy
                                ? 'bg-[#c89b4b] hover:bg-[#ddb161] text-[#090c0e]'
                                : 'bg-[#121619] border-[#2c3338] text-parchment/40 cursor-not-allowed'
                            }`}
                          >
                            <Coins className="w-3 h-3" />
                            <span>Commander ({buyPrice} Écus)</span>
                          </button>

                          <button
                            type="button"
                            disabled={!canCook}
                            onClick={() => orderOrCookMeal(meal.id, 'cook')}
                            className={`bd-button px-2.5 py-1.5 text-[10.5px] font-sans font-extrabold uppercase ${
                              canCook
                                ? 'bg-[#5ccbc2] hover:bg-[#7ae0d8] text-[#071012]'
                                : 'bg-[#121619] border-[#2c3338] text-parchment/40 cursor-not-allowed'
                            }`}
                          >
                            Cuisiner ({cookCost.ecus} Écus + Ingr.)
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              {/* Build Respec at Inn */}
              <section className="p-3 bg-[#12161a] border border-[#5ccbc2]/45 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <h4 className="font-serif text-sm font-extrabold text-[#ece3d0] flex items-center gap-1.5">
                    <RotateCcw className="w-4 h-4 text-[#56e8dc]" />
                    <span>Réinitialisation des Attributs &amp; Talents (Respec d&apos;Auberge)</span>
                  </h4>
                  <p className="text-xs font-body text-parchment/75">
                    Récupérez l&apos;ensemble de vos points d&apos;attributs et de talents dépensés (
                    <strong className="text-[#f5d784]">{spentBuildPoints} pts</strong> investis) pour
                    recomposer votre build.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!canRespec}
                  onClick={() => {
                    const res = respecBuildAtInn();
                    if (!res.ok) soundEngine.playUiClick();
                  }}
                  className={`bd-button px-3.5 py-2 text-[11px] font-sans font-extrabold uppercase flex items-center gap-1.5 shrink-0 ${
                    canRespec
                      ? 'bg-[#5ccbc2] hover:bg-[#7ae0d8] text-[#071012]'
                      : 'bg-[#121619] border-[#2c3338] text-parchment/40 cursor-not-allowed'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {spentBuildPoints === 0
                      ? 'Aucun point à réinitialiser'
                      : `Respec (${respecCost} Écus)`}
                  </span>
                </button>
              </section>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 2 : ALCHEMY & HERBALISM                                    */}
          {/* ============================================================== */}
          {activeTab === 'alchemy' && (
            <div className="space-y-4">
              {/* Classic 4 Brew Recipes */}
              <section className="space-y-2">
                <h3 className="font-serif text-sm font-extrabold uppercase tracking-wide text-[#f2d68d]">
                  Brassage du Foyer (Consommables de Combat)
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {BREW_RECIPES.map((recipe) => {
                    const itemMeta = CONSUMABLES_CATALOG[recipe.consumableId];
                    const carried = consumables[recipe.consumableId] ?? 0;
                    const isFull = carried >= recipe.maxCarry;
                    const modCost = applyPriceModToLegacyCost(recipe.costs, katellEffMod);
                    const affordable = canAffordCosts(forageMaterials, essenceYs, modCost);
                    const canCraft = !isFull && affordable;
                    return (
                      <article
                        key={recipe.id}
                        className={`flex flex-col justify-between p-3 border ${
                          canCraft
                            ? 'bg-[#16130f] border-[#c89b4b]/55'
                            : 'bg-[#111417] border-[#31383c]'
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
                                <h4 className="font-serif text-sm font-bold text-[#ece3d0]">
                                  {recipe.title}
                                </h4>
                                <p className="text-[10px] font-sans italic text-[#c89b4b]/85">
                                  {recipe.subtitle}
                                </p>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 text-[10px] font-sans font-bold tabular-nums border bg-[#0e1215] border-[#424b50] text-[#dfd6c3]">
                              {carried}/{recipe.maxCarry}
                            </span>
                          </div>
                          <p className="font-body text-xs text-[#e2d9c6]/90">
                            {itemMeta.description}
                          </p>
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
              </section>

              {/* Enriched Alchemy Recipes (Bulk Brews + Elemental Bombs/Oils) */}
              <section className="space-y-2 pt-2 border-t border-parchment/15">
                <h3 className="font-serif text-sm font-extrabold uppercase tracking-wide text-[#9ce3dc]">
                  Alchimie Avancée, Huiles &amp; Bombes Élémentaires
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {ALCHEMY_RECIPES.map((recipe) => {
                    const effMod = recipe.station === 'gwenola' ? gwenolaEffMod : katellEffMod;
                    const modCost = applyPriceModToGearForgeCost(recipe.costs, effMod);
                    const affordable = canAffordGearForge(
                      forageMaterials,
                      essenceYs,
                      ecus,
                      modCost
                    );
                    const stockLabel =
                      recipe.output.kind === 'consumable'
                        ? `${consumables[recipe.output.consumableId] ?? 0}/${CONSUMABLE_MAX_CARRY}`
                        : `×${tacticalAlchemyStock[recipe.output.itemId] ?? 0}`;
                    const isFull =
                      recipe.output.kind === 'consumable'
                        ? (consumables[recipe.output.consumableId] ?? 0) >= CONSUMABLE_MAX_CARRY
                        : (tacticalAlchemyStock[recipe.output.itemId] ?? 0) >= 9;
                    const canCraft = !isFull && affordable;

                    return (
                      <article
                        key={recipe.id}
                        className="p-3 bg-[#111519] border border-[#323b42] flex flex-col justify-between gap-2"
                      >
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rotate-45 border border-black shrink-0"
                                style={{ backgroundColor: recipe.accentColor }}
                              />
                              <div className="min-w-0">
                                <h4 className="font-serif text-sm font-bold text-[#ece3d0] truncate">
                                  {recipe.title}
                                </h4>
                                <p className="text-[10px] font-sans italic text-[#9ce3dc]/80 truncate">
                                  {recipe.subtitle}
                                </p>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 text-[10px] font-sans font-bold bg-[#0c1014] border border-[#3c454c] text-[#dfd6c3] tabular-nums shrink-0">
                              {stockLabel}
                            </span>
                          </div>
                          <p className="text-xs font-body text-parchment/85 leading-snug">
                            {recipe.description}
                          </p>
                        </div>

                        <div className="pt-2 border-t border-parchment/15 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap gap-1.5">{renderCostPills(modCost)}</div>
                          <button
                            type="button"
                            disabled={!canCraft}
                            onClick={() => craftAlchemyRecipe(recipe.id)}
                            className={`bd-button px-3 py-1.5 text-[10.5px] font-sans font-bold uppercase ${
                              canCraft
                                ? 'bg-[#5ccbc2] hover:bg-[#7ae0d8] text-[#071012]'
                                : 'bg-[#121619] text-parchment/40 border-[#2c3338] cursor-not-allowed'
                            }`}
                          >
                            {isFull ? 'Plein' : affordable ? 'Préparer' : 'Manquant'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 3 : RUNIC FORGE (+0..+5 WEAPON & ARMOR) + 5 DOMAIN RUNES   */}
          {/* ============================================================== */}
          {activeTab === 'forge' && (
            <div className="space-y-4">
              {/* Weapon & Armor +0..+5 Upgrade Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {/* Weapon Forge Card */}
                <section className="p-3.5 bg-[#15130f] border border-[#c89b4b]/55 flex flex-col justify-between gap-3">
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-sans uppercase text-[#c89b4b] flex items-center gap-1">
                          <Swords className="w-3.5 h-3.5" />
                          <span>Forge d&apos;Arme (+0 → +5) · {classCfg.name}</span>
                        </div>
                        <h3 className="font-serif text-base font-extrabold text-[#ece3d0]">
                          {equippedWeapon ? equippedWeapon.name : 'Aucune arme équipée'}
                        </h3>
                      </div>
                      <span
                        className="px-2 py-0.5 text-xs font-sans font-extrabold border tabular-nums"
                        style={{
                          color: forgeCfg.runicGlowColor,
                          borderColor: forgeCfg.runicGlowColor,
                          backgroundColor: 'rgba(10,16,20,0.9)',
                        }}
                      >
                        {weaponTierCur.badge}
                      </span>
                    </div>

                    {/* 6-Step Progress Bar */}
                    <div className="grid grid-cols-6 gap-1">
                      {GEAR_WEAPON_FORGE_TIER_LIST.map((tDef) => (
                        <div
                          key={tDef.level}
                          className={`py-1 text-center text-[10px] font-sans font-bold border ${
                            weaponForgeLvl >= tDef.level
                              ? 'bg-[#0e2226] text-[#ece3d0] border-[#5ccbc2]'
                              : 'bg-[#0b0e10] border-[#2b3236] text-parchment/40'
                          }`}
                        >
                          {tDef.badge}
                        </div>
                      ))}
                    </div>

                    {equippedWeapon && weaponTierNext && weaponNextCost ? (
                      <>
                        <div className="text-xs font-body text-parchment/85">
                          <strong className="text-[#9cf2ea]">{weaponTierNext.title}</strong> —{' '}
                          {weaponTierNext.description}
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 text-[11px] font-sans font-bold">
                          <div className="p-1.5 bg-[#0a0d10] border border-[#c89b4b]/35 text-[#e6c47c] tabular-nums">
                            +{weaponTierCur.atkBonus} → +{weaponTierNext.atkBonus} ATQ
                          </div>
                          <div className="p-1.5 bg-[#0a0d10] border border-[#5ccbc2]/35 text-[#7de0d8] tabular-nums">
                            +{weaponTierCur.breakBonus} → +{weaponTierNext.breakBonus} Bris.
                          </div>
                          <div className="p-1.5 bg-[#0a0d10] border border-[#424d54] text-[#ece3d0] tabular-nums">
                            +{Math.round(weaponTierCur.atkMultiplierBonus * 100)}% → +
                            {Math.round(weaponTierNext.atkMultiplierBonus * 100)}%
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {renderCostPills(weaponNextCost)}
                        </div>
                      </>
                    ) : equippedWeapon ? (
                      <div className="p-3 bg-[#0d1f1c] border border-[#4ec9a0]/60 text-center space-y-1">
                        <CheckCircle2 className="w-5 h-5 mx-auto text-[#5ccbc2]" />
                        <div className="font-serif text-sm font-bold text-[#f2d68d]">
                          Chef-d&apos;Œuvre d&apos;Ys (+{MAX_GEAR_ENHANCE_LEVEL}) accompli !
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs italic text-parchment/60">
                        Équipez une arme dans la Besace pour la renforcer ici.
                      </p>
                    )}
                  </div>

                  {equippedWeapon && weaponTierNext && (
                    <div className="flex justify-end pt-2 border-t border-parchment/15">
                      <button
                        type="button"
                        disabled={!canForgeWeapon}
                        onClick={() => forgeEquippedGear('weapon')}
                        className={`bd-button px-4 py-1.5 text-xs font-sans font-extrabold uppercase flex items-center gap-1.5 ${
                          canForgeWeapon
                            ? 'bg-[#5ccbc2] hover:bg-[#7ae0d8] text-[#071012]'
                            : 'bg-[#121619] text-parchment/40 border-[#2c3338] cursor-not-allowed'
                        }`}
                      >
                        <Hammer className="w-3.5 h-3.5" />
                        <span>Forger Arme {weaponTierNext.badge}</span>
                      </button>
                    </div>
                  )}
                </section>

                {/* Armor Forge Card */}
                <section className="p-3.5 bg-[#121619] border border-[#46535c] flex flex-col justify-between gap-3">
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-sans uppercase text-[#9ce3dc] flex items-center gap-1">
                          <Shield className="w-3.5 h-3.5" />
                          <span>Renfort d&apos;Armure (+0 → +5)</span>
                        </div>
                        <h3 className="font-serif text-base font-extrabold text-[#ece3d0]">
                          {equippedArmor ? equippedArmor.name : 'Aucune armure équipée'}
                        </h3>
                      </div>
                      <span className="px-2 py-0.5 text-xs font-sans font-extrabold border border-[#c89b4b] text-[#f2d68d] bg-[#1b150c] tabular-nums">
                        {armorTierCur.badge}
                      </span>
                    </div>

                    <div className="grid grid-cols-6 gap-1">
                      {GEAR_ARMOR_FORGE_TIER_LIST.map((tDef) => (
                        <div
                          key={tDef.level}
                          className={`py-1 text-center text-[10px] font-sans font-bold border ${
                            armorForgeLvl >= tDef.level
                              ? 'bg-[#22190c] text-[#f5d784] border-[#c89b4b]'
                              : 'bg-[#0b0e10] border-[#2b3236] text-parchment/40'
                          }`}
                        >
                          {tDef.badge}
                        </div>
                      ))}
                    </div>

                    {equippedArmor && armorTierNext && armorNextCost ? (
                      <>
                        <div className="text-xs font-body text-parchment/85">
                          <strong className="text-[#f2d68d]">{armorTierNext.title}</strong> —{' '}
                          {armorTierNext.description}
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 text-[11px] font-sans font-bold">
                          <div className="p-1.5 bg-[#0a0d10] border border-[#4a5761] text-[#e2e8f0] tabular-nums">
                            +{armorTierCur.defenseBonus} → +{armorTierNext.defenseBonus} DEF
                          </div>
                          <div className="p-1.5 bg-[#0a0d10] border border-emerald-500/35 text-emerald-300 tabular-nums">
                            +{armorTierCur.maxHpBonus} → +{armorTierNext.maxHpBonus} PV
                          </div>
                          <div className="p-1.5 bg-[#0a0d10] border border-cyan-500/35 text-cyan-300 tabular-nums">
                            -{armorTierCur.veilResistPct}% → -{armorTierNext.veilResistPct}% Voile
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {renderCostPills(armorNextCost)}
                        </div>
                      </>
                    ) : equippedArmor ? (
                      <div className="p-3 bg-[#1a160c] border border-[#d9a441]/60 text-center space-y-1">
                        <CheckCircle2 className="w-5 h-5 mx-auto text-[#f2d68d]" />
                        <div className="font-serif text-sm font-bold text-[#f2d68d]">
                          Égide d&apos;Ys (+{MAX_GEAR_ENHANCE_LEVEL}) accomplie !
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs italic text-parchment/60">
                        Équipez une armure ou un manteau dans la Besace pour le renforcer.
                      </p>
                    )}
                  </div>

                  {equippedArmor && armorTierNext && (
                    <div className="flex justify-end pt-2 border-t border-parchment/15">
                      <button
                        type="button"
                        disabled={!canForgeArmor}
                        onClick={() => forgeEquippedGear('armor')}
                        className={`bd-button px-4 py-1.5 text-xs font-sans font-extrabold uppercase flex items-center gap-1.5 ${
                          canForgeArmor
                            ? 'bg-[#c89b4b] hover:bg-[#dfb260] text-[#090c0e]'
                            : 'bg-[#121619] text-parchment/40 border-[#2c3338] cursor-not-allowed'
                        }`}
                      >
                        <Shield className="w-3.5 h-3.5" />
                        <span>Renforcer Armure {armorTierNext.badge}</span>
                      </button>
                    </div>
                  )}
                </section>
              </div>

              {/* Domain Rune Engraving (5 Breton Domains) */}
              <section className="space-y-2 pt-2 border-t border-parchment/15">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-serif text-sm font-extrabold uppercase tracking-wide text-[#9ce3dc] flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#56e8dc]" />
                    <span>Gravure de Rune de Domaine sur l&apos;Arme Équipée</span>
                  </h3>
                  {activeWeaponRuneDef ? (
                    <span
                      className="px-2 py-0.5 text-[10.5px] font-sans font-bold border bg-[#0b1014]"
                      style={{
                        borderColor: activeWeaponRuneDef.accentColor,
                        color: activeWeaponRuneDef.accentColor,
                      }}
                    >
                      Actuelle : {activeWeaponRuneDef.symbol} {activeWeaponRuneDef.name}
                    </span>
                  ) : (
                    <span className="text-[10.5px] font-sans italic text-parchment/55">
                      Aucune rune gravée sur l&apos;arme actuelle
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {DOMAIN_RUNE_LIST.map((rune) => {
                    const isEngraved = activeWeaponRuneId === rune.id;
                    const modCost = applyPriceModToGearForgeCost(rune.costs, runeEffMod);
                    const affordable = canAffordGearForge(
                      forageMaterials,
                      essenceYs,
                      ecus,
                      modCost
                    );
                    const canEngrave = Boolean(equippedWeapon?.runeSlot && !isEngraved && affordable);

                    return (
                      <article
                        key={rune.id}
                        className={`p-3 border flex flex-col justify-between gap-2 ${
                          isEngraved
                            ? 'bg-[#0e2024] border-[#5ccbc2]'
                            : 'bg-[#111519] border-[#303940]'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="w-6 h-6 flex items-center justify-center border bg-[#0a0d10] text-sm font-bold shrink-0"
                                style={{
                                  borderColor: rune.accentColor,
                                  color: rune.accentColor,
                                }}
                              >
                                {rune.symbol}
                              </span>
                              <div className="min-w-0">
                                <h4 className="font-serif text-xs font-extrabold text-[#ece3d0] truncate">
                                  {rune.name}
                                </h4>
                                <p className="text-[9.5px] font-sans text-parchment/60 truncate">
                                  {rune.subtitle}
                                </p>
                              </div>
                            </div>
                            {isEngraved && (
                              <CheckCircle2 className="w-4 h-4 text-[#56e8dc] shrink-0" />
                            )}
                          </div>
                          <p className="text-[11px] font-body text-parchment/85">
                            {rune.passiveSummary}
                          </p>
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {renderCostPills(modCost)}
                          </div>
                        </div>

                        <div className="flex justify-end pt-1.5 border-t border-parchment/10">
                          <button
                            type="button"
                            disabled={!canEngrave}
                            onClick={() => engraveWeaponRune(rune.id, runeMerchantNpc)}
                            className={`bd-button px-3 py-1 text-[10px] font-sans font-extrabold uppercase ${
                              isEngraved
                                ? 'bg-[#0e2426] border-[#5ccbc2] text-[#9cf2ea] cursor-default'
                                : canEngrave
                                  ? 'bg-[#5ccbc2] hover:bg-[#7ae0d8] text-[#071012]'
                                  : 'bg-[#121619] border-[#2c3338] text-parchment/40 cursor-not-allowed'
                            }`}
                          >
                            {isEngraved ? 'Gravée' : 'Graver'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 4 : SHIPYARD (HAVRE UPGRADES + HULL REPAIR + ERWAN SHOP)   */}
          {/* ============================================================== */}
          {activeTab === 'shipyard' && (
            <div className="space-y-3">
              {/* Hull Repair & Erwan Forge Shop Strip */}
              <div className="p-3 bg-[#12161a] border border-[#5db9c7]/55 flex flex-wrap items-center justify-between gap-2.5">
                <div className="space-y-0.5">
                  <div className="font-serif text-sm font-extrabold text-[#ece3d0] flex items-center gap-1.5">
                    <Wrench className="w-4 h-4 text-[#76d4e0]" />
                    <span>État de la Coque : {boatHull}/{maxBoatHull}</span>
                  </div>
                  <p className="text-xs font-body text-parchment/75">
                    Corentin calfatte la barque sur la cale sèche (coût : 1 Essence d&apos;Ys ou
                    gratuit après victoire en joute contre Corentin).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={boatHull >= maxBoatHull}
                    onClick={() => {
                      const ok = repairBoatHull(false);
                      if (ok) soundEngine.playWaysidePurified();
                      else soundEngine.playUiClick();
                    }}
                    className={`bd-button px-3 py-1.5 text-[10.5px] font-sans font-extrabold uppercase ${
                      boatHull < maxBoatHull
                        ? 'bg-[#5db9c7] hover:bg-[#78cfdc] text-[#071012]'
                        : 'bg-[#0e221d] border-[#4ec9a0]/60 text-[#7ef2c8] cursor-default'
                    }`}
                  >
                    {boatHull >= maxBoatHull ? 'Coque Intacte' : 'Réparer la Coque'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      openInventoryShop('erwan');
                    }}
                    className="bd-button px-3 py-1.5 text-[10.5px] font-sans font-extrabold uppercase bg-[#c89b4b] hover:bg-[#dfb260] text-[#090c0e] flex items-center gap-1"
                  >
                    <Store className="w-3.5 h-3.5" />
                    <span>Boutique d&apos;Erwan</span>
                  </button>
                </div>
              </div>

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
                            <h4 className="font-serif text-sm font-bold text-[#ece3d0]">
                              {up.title}
                            </h4>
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
                          Tarif lié à la joute de{' '}
                          <strong className="text-parchment/80">{npcShort}</strong>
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
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="px-4 py-2 border-t border-parchment/15 bg-[#090c0e]/92 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-sans text-parchment/60 shrink-0">
          <span>{isGamepad ? 'LB / RB changer d’onglet' : 'Tab / ← → changer d’onglet'}</span>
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
