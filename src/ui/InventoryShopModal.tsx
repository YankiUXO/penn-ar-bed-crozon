import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Backpack,
  CheckCircle2,
  Coins,
  Flame,
  FlaskConical,
  Gem,
  Hammer,
  Package,
  Shield,
  Sparkles,
  Store,
  Swords,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { CHARACTER_CLASSES } from '../config/classes';
import {
  CONSUMABLES_CATALOG,
  CONSUMABLE_LIST,
  CONSUMABLE_MAX_CARRY,
} from '../config/consumables';
import {
  COMBAT_DOMAIN_IDS,
  CROZON_PEN_HIR_RELIC_IDS,
  DOMAIN_RUNES,
  EQUIPMENT_SLOTS,
  type EquipmentCategory,
  type EquipmentItemDef,
  type EquipmentRarity,
  type EquipmentSlot,
  MERCHANT_CATALOGS,
  MERCHANT_LIST,
  type MerchantId,
  POST_ACT_ONE_RELIC_IDS,
  RELIC_ACQUISITION_SOURCES,
  canEquipItemInSlot,
  computeEquipmentBonuses,
  computeMerchantBuyPriceEcus,
  computeSellPriceEcus,
  getEquipmentById,
  getRelicAccessoryId,
} from '../config/equipment';
import {
  ESSENCE_YS_META,
  FORAGE_MATERIAL_LIST,
} from '../config/foraging';
import { ALCHEMY_RECIPES, sanitizeGearEnhanceLevel } from '../config/forging';
import { RELICS_CATALOG } from '../config/relics';
import { soundEngine } from '../engine/audio/soundEngine';
import {
  subscribeGamepadButtons,
  useInputPrompts,
} from '../engine/input/inputManager';
import { useGameStore } from '../state/gameStore';

type ModalMainTab = 'inventory' | 'merchant';
type InventorySubTab = 'gear' | 'consumables' | 'materials' | 'relics';
type GearFilter = 'all' | EquipmentCategory;
type MerchantSubTab = 'buy' | 'sell';

const SLOT_LABELS: Record<EquipmentSlot, string> = {
  weapon: 'Arme',
  armor: 'Armure / Manteau',
  accessory1: 'Accessoire 1',
  accessory2: 'Accessoire 2',
};

const RARITY_STYLES: Record<
  EquipmentRarity,
  { label: string; badgeClass: string; borderClass: string }
> = {
  commun: {
    label: 'Commun',
    badgeClass: 'bg-[#1c2126] text-[#c7cfd6] border-[#4a555e]',
    borderClass: 'border-[#3d464d]',
  },
  artisan: {
    label: 'Artisan',
    badgeClass: 'bg-[#132620] text-[#7ae6be] border-[#3d9c7a]',
    borderClass: 'border-[#3b6e5c]',
  },
  rare: {
    label: 'Rare',
    badgeClass: 'bg-[#102233] text-[#7dd3fc] border-[#38bdf8]/75',
    borderClass: 'border-[#2f6685]',
  },
  relique: {
    label: 'Relique',
    badgeClass: 'bg-[#2a1d0d] text-[#f4cf76] border-[#d9a441]',
    borderClass: 'border-[#a87e32]',
  },
  legendaire: {
    label: 'Légendaire',
    badgeClass: 'bg-[#102b2a] text-[#5ef7e4] border-[#4cf2df]',
    borderClass: 'border-[#4cf2df]/80',
  },
};

const DOMAIN_LABELS: Record<(typeof COMBAT_DOMAIN_IDS)[number], string> = {
  granit: 'Granit',
  ecume: 'Écume',
  tempete: 'Tempête',
  foyer: 'Foyer',
  voile: 'Voile',
};

const ATTR_LABELS: Record<'vigueur' | 'trempe' | 'vivacite' | 'arcane' | 'verve', string> = {
  vigueur: 'VIG',
  trempe: 'TRE',
  vivacite: 'VIV',
  arcane: 'ARC',
  verve: 'VER',
};

function renderDelta(delta: number, suffix = '', decimals = 0) {
  if (Math.abs(delta) < 0.0005) return null;
  const positive = delta > 0;
  const formatted =
    decimals > 0 ? Math.abs(delta).toFixed(decimals) : String(Math.round(Math.abs(delta)));
  return (
    <span
      className={`text-[10.5px] font-sans font-extrabold tabular-nums ${
        positive ? 'text-emerald-300' : 'text-red-300'
      }`}
    >
      {positive ? `+${formatted}${suffix}` : `-${formatted}${suffix}`}
    </span>
  );
}

export function InventoryShopModal() {
  const inventoryShopOpen = useGameStore((s) => s.inventoryShopOpen);
  const activeMerchantId = useGameStore((s) => s.activeMerchantId);
  const closeInventoryShop = useGameStore((s) => s.closeInventoryShop);
  const openSanctuaryCraft = useGameStore((s) => s.openSanctuaryCraft);

  const classId = useGameStore((s) => s.classId);
  const level = useGameStore((s) => s.level);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const ecus = useGameStore((s) => s.ecus);
  const essenceYs = useGameStore((s) => s.essenceYs);
  const relics = useGameStore((s) => s.relics);
  const consumables = useGameStore((s) => s.consumables);
  const forageMaterials = useGameStore((s) => s.forageMaterials);
  const tacticalAlchemyStock = useGameStore((s) => s.tacticalAlchemyStock);
  const unbankedHold = useGameStore((s) => s.unbankedHold);
  const ownedEquipmentIds = useGameStore((s) => s.ownedEquipmentIds);
  const equippedGear = useGameStore((s) => s.equippedGear);
  const gearForgeLevels = useGameStore((s) => s.gearForgeLevels);
  const weaponRunes = useGameStore((s) => s.weaponRunes);
  const activeMealBuff = useGameStore((s) => s.activeMealBuff);
  const npcs = useGameStore((s) => s.npcs);
  const getDerivedHeroStats = useGameStore((s) => s.getDerivedHeroStats);

  const equipItem = useGameStore((s) => s.equipItem);
  const unequipSlot = useGameStore((s) => s.unequipSlot);
  const buyMerchantEquipment = useGameStore((s) => s.buyMerchantEquipment);
  const sellMerchantEquipment = useGameStore((s) => s.sellMerchantEquipment);
  const buyMerchantConsumable = useGameStore((s) => s.buyMerchantConsumable);
  const useExplorationCidre = useGameStore((s) => s.useExplorationCidre);

  const [mainTab, setMainTab] = useState<ModalMainTab>('inventory');
  const [invSubTab, setInvSubTab] = useState<InventorySubTab>('gear');
  const [gearFilter, setGearFilter] = useState<GearFilter>('all');
  const [selectedGearId, setSelectedGearId] = useState<string | null>(null);
  const [accessoryTargetSlot, setAccessoryTargetSlot] = useState<'accessory1' | 'accessory2'>(
    'accessory1'
  );
  const [selectedMerchant, setSelectedMerchant] = useState<MerchantId>('erwan');
  const [merchantSubTab, setMerchantSubTab] = useState<MerchantSubTab>('buy');

  const { glyph, isGamepad } = useInputPrompts();

  // Sync tab & merchant when modal opens
  useEffect(() => {
    if (!inventoryShopOpen) return;
    if (activeMerchantId) {
      setSelectedMerchant(activeMerchantId);
      setMainTab('merchant');
      setMerchantSubTab('buy');
    } else {
      setMainTab('inventory');
    }
  }, [inventoryShopOpen, activeMerchantId]);

  useEffect(() => {
    if (!inventoryShopOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        soundEngine.playUiClick();
        closeInventoryShop();
      } else if (e.code === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        soundEngine.playUiClick();
        setMainTab((prev) => (prev === 'inventory' ? 'merchant' : 'inventory'));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [inventoryShopOpen, closeInventoryShop]);

  useEffect(() => {
    if (!inventoryShopOpen) return;
    return subscribeGamepadButtons((button) => {
      if (!useGameStore.getState().inventoryShopOpen) return;
      if (button === 'B') {
        soundEngine.playUiClick();
        closeInventoryShop();
      } else if (button === 'LB' || button === 'RB') {
        soundEngine.playUiClick();
        setMainTab((prev) => (prev === 'inventory' ? 'merchant' : 'inventory'));
      }
    });
  }, [inventoryShopOpen, closeInventoryShop]);

  const currentBonuses = useMemo(
    () => computeEquipmentBonuses(equippedGear, gearForgeLevels, weaponRunes, relics),
    [equippedGear, gearForgeLevels, weaponRunes, relics]
  );

  // Merge owned IDs with any relic accessory unlocked via legacy `relics` array
  const allOwnedItems = useMemo(() => {
    const idSet = new Set<string>(ownedEquipmentIds);
    for (const rId of relics) {
      idSet.add(getRelicAccessoryId(rId));
    }
    const items: EquipmentItemDef[] = [];
    for (const id of idSet) {
      const def = getEquipmentById(id);
      if (def) items.push(def);
    }
    return items;
  }, [ownedEquipmentIds, relics]);

  const filteredOwnedGear = useMemo(() => {
    if (gearFilter === 'all') return allOwnedItems;
    return allOwnedItems.filter((item) => item.category === gearFilter);
  }, [allOwnedItems, gearFilter]);

  const derivedStats = useMemo(() => {
    try {
      return getDerivedHeroStats?.();
    } catch {
      return undefined;
    }
  }, [getDerivedHeroStats, equippedGear, gearForgeLevels, weaponRunes, relics, activeMealBuff, level, classId]);

  const effectiveVerve = derivedStats?.effectiveAttributes?.verve ?? 0;
  const verveDiscountPct = derivedStats?.shopDiscountPct ?? 0;

  if (!inventoryShopOpen) return null;

  const classCfg = CHARACTER_CLASSES[classId];
  const merchantDef = MERCHANT_CATALOGS[selectedMerchant];
  const merchantNpcMod = npcs[merchantDef.npcId]?.activePriceMod ?? 1.0;
  const merchantEffMod = Math.max(
    0.5,
    Math.min(1.5, merchantNpcMod * (1 - Math.max(0, Math.min(35, verveDiscountPct)) / 100))
  );
  const merchantPctDelta = Math.round((merchantEffMod - 1) * 100);

  const selectedItem =
    (selectedGearId ? getEquipmentById(selectedGearId) : undefined) ??
    filteredOwnedGear[0] ??
    null;

  const getTargetSlotForItem = (item: EquipmentItemDef): EquipmentSlot => {
    if (item.category === 'weapon') return 'weapon';
    if (item.category === 'armor') return 'armor';
    return accessoryTargetSlot;
  };

  const computeComparisonDeltas = (candidate: EquipmentItemDef) => {
    const slot = getTargetSlotForItem(candidate);
    const simulatedEquipped = { ...equippedGear, [slot]: candidate.id };
    const simBonuses = computeEquipmentBonuses(
      simulatedEquipped,
      gearForgeLevels,
      weaponRunes,
      relics
    );
    return {
      slot,
      currentInSlot: getEquipmentById(equippedGear[slot]),
      atkDelta: (simBonuses.atkBonus ?? 0) - (currentBonuses.atkBonus ?? 0),
      breakDelta: (simBonuses.breakBonus ?? 0) - (currentBonuses.breakBonus ?? 0),
      defDelta: (simBonuses.defenseBonus ?? 0) - (currentBonuses.defenseBonus ?? 0),
      hpDelta: (simBonuses.maxHpBonus ?? 0) - (currentBonuses.maxHpBonus ?? 0),
      critDeltaPct:
        ((simBonuses.critDamageBonus ?? 0) - (currentBonuses.critDamageBonus ?? 0)) * 100,
      veilDelta: simBonuses.veilResistPct - currentBonuses.veilResistPct,
      attrDeltas: (['vigueur', 'trempe', 'vivacite', 'arcane', 'verve'] as const).map((k) => ({
        key: k,
        delta: (simBonuses.attributeBonuses[k] ?? 0) - (currentBonuses.attributeBonuses[k] ?? 0),
      })),
    };
  };

  const sellableItems = allOwnedItems.filter(
    (item) =>
      item.sellable &&
      ownedEquipmentIds.includes(item.id) &&
      !Object.values(equippedGear).includes(item.id)
  );

  const tacticalRecipes = ALCHEMY_RECIPES.filter((r) => r.output.kind === 'tactical_item');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050709]/82 backdrop-blur-[2px] p-2 sm:p-3.5 select-none">
      <div className="absolute inset-0" onClick={closeInventoryShop} />

      <div className="relative z-10 bd-panel-parchment w-full max-w-6xl max-h-[94vh] flex flex-col border-[#c89b4b]/65 overflow-hidden">
        {/* Header */}
        <header className="px-4 py-2.5 border-b border-[#3a3328] bg-[#0e0c09]/95 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 bg-[#22190e] border border-[#c89b4b]/70 flex items-center justify-center shrink-0">
              {mainTab === 'merchant' ? (
                <Store className="w-4 h-4 text-[#e5bc5c]" />
              ) : (
                <Backpack className="w-4 h-4 text-[#e5bc5c]" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="font-serif text-base sm:text-lg font-extrabold text-[#ece3d0] truncate">
                {mainTab === 'merchant'
                  ? merchantDef.shopName
                  : `Besace & Équipement · ${classCfg.name}`}
              </h2>
              <p className="text-[11px] font-body italic text-parchment/65 truncate">
                {mainTab === 'merchant'
                  ? `${merchantDef.locationLabel} · ${merchantDef.subtitle}`
                  : `Niveau ${level} · Comparaison d'équipement, reliques et commerce`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#241b0c] border border-[#e5bc5c]/70 text-xs font-sans text-[#f5d784]">
              <Coins className="w-3.5 h-3.5 text-[#f0c048]" />
              <strong className="tabular-nums font-extrabold">{ecus}</strong>
              <span className="text-[10px] uppercase text-[#e5bc5c]/80">Écus</span>
            </div>
            <div className="inline-flex items-center gap-1.5 px-2 py-1 bg-[#0d2226] border border-[#5ccbc2]/60 text-xs font-sans text-[#9cf2ea]">
              <Sparkles className="w-3.5 h-3.5 text-[#56e8dc]" />
              <strong className="tabular-nums font-extrabold">{essenceYs}</strong>
            </div>

            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                openSanctuaryCraft('tavern', 'inn');
              }}
              className="bd-button px-2.5 py-1.5 bg-[#1b1610] hover:bg-[#2a2117] border-[#c89b4b]/60 text-[#ecd399] text-[10.5px] font-sans font-bold flex items-center gap-1"
              title="Ouvrir l'Auberge & Cuisine bretonne"
            >
              <UtensilsCrossed className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Auberge</span>
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                openSanctuaryCraft('erwan', 'forge');
              }}
              className="bd-button px-2.5 py-1.5 bg-[#101c1f] hover:bg-[#172b30] border-[#5ccbc2]/60 text-[#9ce3dc] text-[10.5px] font-sans font-bold flex items-center gap-1"
              title="Ouvrir la Forge Runique (+1→+5 & Runes)"
            >
              <Hammer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Forge</span>
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                closeInventoryShop();
              }}
              className="bd-button p-1.5 bg-[#12171a] hover:bg-[#1e262b] text-parchment"
              aria-label="Fermer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Top Switcher Bar */}
        <div className="px-4 py-2 border-b border-parchment/15 bg-[#0b0e11]/92 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                setMainTab('inventory');
              }}
              className={`bd-button px-3 py-1.5 text-[11px] font-sans font-extrabold uppercase tracking-wider flex items-center gap-1.5 ${
                mainTab === 'inventory'
                  ? 'bg-[#c89b4b] text-[#090c0e] border-[#f0d388]'
                  : 'bg-[#12171b] text-[#d6ccb8]/80 border-[#343d42]'
              }`}
            >
              <Backpack className="w-3.5 h-3.5" />
              <span>Équipement &amp; Inventaire</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                setMainTab('merchant');
              }}
              className={`bd-button px-3 py-1.5 text-[11px] font-sans font-extrabold uppercase tracking-wider flex items-center gap-1.5 ${
                mainTab === 'merchant'
                  ? 'bg-[#5ccbc2] text-[#090c0e] border-[#a8f2eb]'
                  : 'bg-[#12171b] text-[#d6ccb8]/80 border-[#343d42]'
              }`}
            >
              <Store className="w-3.5 h-3.5" />
              <span>Marchands du Havre</span>
            </button>
          </div>

          {mainTab === 'merchant' ? (
            <div className="flex flex-wrap items-center gap-1">
              {MERCHANT_LIST.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    setSelectedMerchant(m.id);
                  }}
                  className={`px-2.5 py-1 text-[10.5px] font-sans font-bold border transition-colors ${
                    selectedMerchant === m.id
                      ? 'bg-[#261d10] border-[#e5bc5c] text-[#f5d784]'
                      : 'bg-[#111519] border-[#31393f] text-parchment/70 hover:text-parchment'
                  }`}
                >
                  {m.npcId.charAt(0).toUpperCase() + m.npcId.slice(1)}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ['gear', 'Équipement', Swords],
                  ['consumables', 'Consommables', FlaskConical],
                  ['materials', 'Matériaux', Package],
                  ['relics', `Reliques (${relics.length}/9)`, Gem],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    setInvSubTab(id);
                  }}
                  className={`px-2.5 py-1 text-[10.5px] font-sans font-bold border flex items-center gap-1 ${
                    invSubTab === id
                      ? 'bg-[#1c2329] border-[#5ccbc2] text-[#a5f2ea]'
                      : 'bg-[#111519] border-[#2e363b] text-parchment/70 hover:text-parchment'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Main Body */}
        <div
          className="flex-1 overflow-y-auto p-3.5"
          style={{
            background:
              'radial-gradient(ellipse at top, rgba(42, 33, 21, 0.34), rgba(9, 12, 14, 0.97) 75%)',
          }}
        >
          {/* ============================================================== */}
          {/* VIEW 1 : EQUIPMENT & INVENTORY                                 */}
          {/* ============================================================== */}
          {mainTab === 'inventory' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
              {/* Left Column: 4 Equipped Slots + Bonuses Summary */}
              <section className="lg:col-span-5 space-y-2.5">
                <div className="bg-[#12100d] border border-[#c89b4b]/50 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="font-serif text-sm font-extrabold text-[#f2d68d] uppercase tracking-wide">
                      Tenue Équipée
                    </h3>
                    <span className="text-[10.5px] font-sans text-parchment/70 tabular-nums">
                      PV {Math.round(hp)}/{maxHp}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {EQUIPMENT_SLOTS.map((slot) => {
                      const itemId = equippedGear[slot];
                      const item = getEquipmentById(itemId);
                      const forgeLvl = itemId
                        ? sanitizeGearEnhanceLevel(gearForgeLevels[itemId] ?? 0)
                        : 0;
                      const runeId =
                        slot === 'weapon' && itemId ? weaponRunes[itemId] ?? null : null;
                      const runeDef = runeId ? DOMAIN_RUNES[runeId] : null;
                      const rarity = item ? RARITY_STYLES[item.rarity] : null;

                      return (
                        <div
                          key={slot}
                          className={`p-2.5 border bg-[#0d1013] flex items-start justify-between gap-2 ${
                            rarity ? rarity.borderClass : 'border-[#272f34]'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[9.5px] font-sans font-bold uppercase tracking-wider text-parchment/55">
                                {SLOT_LABELS[slot]}
                              </span>
                              {item && rarity && (
                                <span
                                  className={`px-1.5 py-[1px] text-[9px] font-sans font-bold uppercase border ${rarity.badgeClass}`}
                                >
                                  {rarity.label}
                                </span>
                              )}
                              {item?.forgeable && (
                                <span className="px-1.5 py-[1px] text-[9.5px] font-sans font-extrabold bg-[#0f2326] border border-[#5ccbc2]/70 text-[#8ef0e7] tabular-nums">
                                  +{forgeLvl}
                                </span>
                              )}
                              {runeDef && (
                                <span
                                  className="px-1.5 py-[1px] text-[9.5px] font-sans font-bold border bg-[#0c1114]"
                                  style={{
                                    borderColor: runeDef.accentColor,
                                    color: runeDef.accentColor,
                                  }}
                                >
                                  {runeDef.symbol} {DOMAIN_LABELS[runeDef.id]}
                                </span>
                              )}
                            </div>

                            {item ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setSelectedGearId(item.id)}
                                  className="font-serif text-sm font-bold text-[#ece3d0] hover:text-[#f5d784] text-left truncate block w-full"
                                >
                                  {item.name}
                                </button>
                                <p className="text-[10.5px] font-body text-parchment/70 line-clamp-1">
                                  {item.passiveSummary ?? item.description}
                                </p>
                              </>
                            ) : (
                              <div className="text-xs italic font-body text-parchment/45">
                                Emplacement vide
                              </div>
                            )}
                          </div>

                          {item && (
                            <button
                              type="button"
                              onClick={() => unequipSlot(slot)}
                              className="bd-button px-2 py-1 text-[10px] font-sans font-bold bg-[#181d22] hover:bg-[#2a1a1a] border-[#424b52] text-parchment/80 hover:text-red-200 shrink-0"
                            >
                              Retirer
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Aggregate Bonuses Summary */}
                <div className="bg-[#101418] border border-[#323b42] p-3 space-y-2">
                  <h4 className="text-[10.5px] font-sans font-extrabold uppercase tracking-wider text-[#9ce3dc]">
                    Bonus Totaux de l&apos;Équipement
                  </h4>
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <div className="p-1.5 bg-[#0a0d10] border border-[#2a3136]">
                      <div className="text-[9px] uppercase text-parchment/55">ATQ</div>
                      <div className="font-serif text-sm font-bold text-[#f2d68d] tabular-nums">
                        +{currentBonuses.atkBonus ?? 0}
                      </div>
                    </div>
                    <div className="p-1.5 bg-[#0a0d10] border border-[#2a3136]">
                      <div className="text-[9px] uppercase text-parchment/55">Brisure</div>
                      <div className="font-serif text-sm font-bold text-[#7de0d8] tabular-nums">
                        +{currentBonuses.breakBonus ?? 0}
                      </div>
                    </div>
                    <div className="p-1.5 bg-[#0a0d10] border border-[#2a3136]">
                      <div className="text-[9px] uppercase text-parchment/55">Défense</div>
                      <div className="font-serif text-sm font-bold text-[#cbd5e1] tabular-nums">
                        +{currentBonuses.defenseBonus ?? 0}
                      </div>
                    </div>
                    <div className="p-1.5 bg-[#0a0d10] border border-[#2a3136]">
                      <div className="text-[9px] uppercase text-parchment/55">PV Max</div>
                      <div className="font-serif text-sm font-bold text-emerald-300 tabular-nums">
                        +{currentBonuses.maxHpBonus ?? 0}
                      </div>
                    </div>
                    <div className="p-1.5 bg-[#0a0d10] border border-[#2a3136]">
                      <div className="text-[9px] uppercase text-parchment/55">Crit.</div>
                      <div className="font-serif text-sm font-bold text-amber-300 tabular-nums">
                        +{Math.round((currentBonuses.critDamageBonus ?? 0) * 100)}%
                      </div>
                    </div>
                    <div className="p-1.5 bg-[#0a0d10] border border-[#2a3136]">
                      <div className="text-[9px] uppercase text-parchment/55">Anti-Voile</div>
                      <div className="font-serif text-sm font-bold text-cyan-300 tabular-nums">
                        -{currentBonuses.veilResistPct}%
                      </div>
                    </div>
                  </div>

                  {/* Attributes & Domains */}
                  <div className="flex flex-wrap gap-1 pt-1">
                    {(['vigueur', 'trempe', 'vivacite', 'arcane', 'verve'] as const).map((k) => {
                      const val = currentBonuses.attributeBonuses[k] ?? 0;
                      if (val === 0) return null;
                      return (
                        <span
                          key={k}
                          className="px-1.5 py-0.5 text-[10px] font-sans font-bold bg-[#171c20] border border-[#3a454d] text-[#ece3d0]"
                        >
                          {ATTR_LABELS[k]} +{val}
                        </span>
                      );
                    })}
                    {COMBAT_DOMAIN_IDS.map((d) => {
                      const mult = currentBonuses.domainAffinities?.[d];
                      if (!mult || mult <= 1.001) return null;
                      return (
                        <span
                          key={d}
                          className="px-1.5 py-0.5 text-[10px] font-sans font-bold bg-[#0c1d21] border border-[#4cf2df]/50 text-[#9cf2ea]"
                        >
                          {DOMAIN_LABELS[d]} +{Math.round((mult - 1) * 100)}%
                        </span>
                      );
                    })}
                  </div>

                  {activeMealBuff && (
                    <div className="mt-1 p-2 bg-[#1c150c] border border-[#d99a4e]/55 flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 text-[#f2d68d] min-w-0">
                        <UtensilsCrossed className="w-3.5 h-3.5 shrink-0" />
                        <span className="font-bold truncate">{activeMealBuff.name}</span>
                      </div>
                      <span className="text-[10px] font-sans text-parchment/75 shrink-0 tabular-nums">
                        {activeMealBuff.remainingCombats} combats
                      </span>
                    </div>
                  )}
                </div>
              </section>

              {/* Right Column: Owned Items + Live Comparison / Sub-views */}
              <section className="lg:col-span-7 space-y-3">
                {invSubTab === 'gear' && (
                  <>
                    {/* Category Filter */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1">
                        {(
                          [
                            ['all', `Tous (${allOwnedItems.length})`],
                            ['weapon', 'Armes'],
                            ['armor', 'Armures'],
                            ['accessory', 'Accessoires & Reliques'],
                          ] as const
                        ).map(([fId, label]) => (
                          <button
                            key={fId}
                            type="button"
                            onClick={() => {
                              soundEngine.playUiClick();
                              setGearFilter(fId);
                            }}
                            className={`px-2.5 py-1 text-[10.5px] font-sans font-bold border ${
                              gearFilter === fId
                                ? 'bg-[#2a2112] border-[#e5bc5c] text-[#f5d784]'
                                : 'bg-[#111519] border-[#2e363b] text-parchment/70'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Live Stat Comparison Box */}
                    {selectedItem && (() => {
                      const cmp = computeComparisonDeltas(selectedItem);
                      const check = canEquipItemInSlot(
                        selectedItem,
                        cmp.slot,
                        classId,
                        level,
                        equippedGear
                      );
                      const alreadyInSlot = equippedGear[cmp.slot] === selectedItem.id;
                      const rarity = RARITY_STYLES[selectedItem.rarity];
                      const forgeLvl = sanitizeGearEnhanceLevel(
                        gearForgeLevels[selectedItem.id] ?? 0
                      );

                      return (
                        <div className="p-3 bg-[#15130f] border border-[#c89b4b]/60 space-y-2.5">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`px-1.5 py-[1px] text-[9.5px] font-sans font-bold uppercase border ${rarity.badgeClass}`}
                                >
                                  {rarity.label}
                                </span>
                                {selectedItem.forgeable && forgeLvl > 0 && (
                                  <span className="px-1.5 py-[1px] text-[9.5px] font-sans font-extrabold bg-[#0f2326] border border-[#5ccbc2] text-[#8ef0e7]">
                                    +{forgeLvl}
                                  </span>
                                )}
                                {selectedItem.classRestriction && (
                                  <span className="text-[10px] font-sans text-parchment/65">
                                    Classe : {CHARACTER_CLASSES[selectedItem.classRestriction].name}
                                  </span>
                                )}
                                <span className="text-[10px] font-sans text-parchment/55">
                                  Niv. {selectedItem.minLevel}+
                                </span>
                              </div>
                              <h3 className="font-serif text-base font-extrabold text-[#ece3d0] mt-0.5">
                                {selectedItem.name}
                              </h3>
                              <p className="text-xs font-body text-parchment/80">
                                {selectedItem.description}
                              </p>
                            </div>

                            <div className="flex flex-col items-end gap-1.5 shrink-0">
                              {selectedItem.category === 'accessory' && (
                                <div className="flex items-center gap-1">
                                  {(['accessory1', 'accessory2'] as const).map((accS, idx) => (
                                    <button
                                      key={accS}
                                      type="button"
                                      onClick={() => setAccessoryTargetSlot(accS)}
                                      className={`px-2 py-0.5 text-[10px] font-sans font-bold border ${
                                        accessoryTargetSlot === accS
                                          ? 'bg-[#193033] border-[#5ccbc2] text-[#9cf2ea]'
                                          : 'bg-[#101418] border-[#313a40] text-parchment/65'
                                      }`}
                                    >
                                      Empl. {idx + 1}
                                    </button>
                                  ))}
                                </div>
                              )}
                              <button
                                type="button"
                                disabled={alreadyInSlot || !check.ok}
                                onClick={() => equipItem(selectedItem.id, cmp.slot)}
                                className={`bd-button px-3.5 py-1.5 text-[11px] font-sans font-extrabold uppercase ${
                                  alreadyInSlot
                                    ? 'bg-[#0f221d] border-[#4ec9a0]/70 text-[#7ef2c8] cursor-default'
                                    : check.ok
                                      ? 'bg-[#5ccbc2] hover:bg-[#7ae0d8] text-[#071012]'
                                      : 'bg-[#14181c] border-[#343c42] text-parchment/45 cursor-not-allowed'
                                }`}
                              >
                                {alreadyInSlot
                                  ? 'Équipé'
                                  : check.ok
                                    ? `Équiper (${SLOT_LABELS[cmp.slot]})`
                                    : check.reason ?? 'Verrouillé'}
                              </button>
                            </div>
                          </div>

                          {/* Live Delta Comparison Strip */}
                          <div className="pt-2 border-t border-parchment/15 space-y-1">
                            <div className="flex items-center gap-1.5 text-[10px] font-sans text-parchment/65">
                              <span>Comparaison vs</span>
                              <strong className="text-[#ece3d0]">
                                {cmp.currentInSlot?.name ?? 'Emplacement vide'}
                              </strong>
                              <ArrowRight className="w-3 h-3 text-[#c89b4b]" />
                              <strong className="text-[#f5d784]">{selectedItem.name}</strong>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              {cmp.atkDelta !== 0 && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#0a0d10] border border-[#2c3338]">
                                  <span className="text-parchment/65">ATQ</span>
                                  {renderDelta(cmp.atkDelta)}
                                </span>
                              )}
                              {cmp.breakDelta !== 0 && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#0a0d10] border border-[#2c3338]">
                                  <span className="text-parchment/65">Bris.</span>
                                  {renderDelta(cmp.breakDelta)}
                                </span>
                              )}
                              {cmp.defDelta !== 0 && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#0a0d10] border border-[#2c3338]">
                                  <span className="text-parchment/65">DEF</span>
                                  {renderDelta(cmp.defDelta)}
                                </span>
                              )}
                              {cmp.hpDelta !== 0 && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#0a0d10] border border-[#2c3338]">
                                  <span className="text-parchment/65">PV</span>
                                  {renderDelta(cmp.hpDelta)}
                                </span>
                              )}
                              {Math.abs(cmp.critDeltaPct) >= 0.5 && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#0a0d10] border border-[#2c3338]">
                                  <span className="text-parchment/65">Crit</span>
                                  {renderDelta(cmp.critDeltaPct, '%')}
                                </span>
                              )}
                              {cmp.veilDelta !== 0 && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#0a0d10] border border-[#2c3338]">
                                  <span className="text-parchment/65">Anti-Voile</span>
                                  {renderDelta(cmp.veilDelta, '%')}
                                </span>
                              )}
                              {cmp.attrDeltas
                                .filter((a) => a.delta !== 0)
                                .map((a) => (
                                  <span
                                    key={a.key}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#0a0d10] border border-[#2c3338]"
                                  >
                                    <span className="text-parchment/65">
                                      {ATTR_LABELS[a.key]}
                                    </span>
                                    {renderDelta(a.delta)}
                                  </span>
                                ))}
                              {alreadyInSlot && (
                                <span className="text-[10.5px] italic text-emerald-300/85">
                                  Actuellement équipé dans cet emplacement.
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Owned Equipment Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {filteredOwnedGear.map((item) => {
                        const isEquipped = Object.values(equippedGear).includes(item.id);
                        const isSelected = selectedItem?.id === item.id;
                        const rarity = RARITY_STYLES[item.rarity];
                        const forgeLvl = sanitizeGearEnhanceLevel(
                          gearForgeLevels[item.id] ?? 0
                        );
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              soundEngine.playUiClick();
                              setSelectedGearId(item.id);
                            }}
                            className={`text-left p-2.5 border transition-colors ${
                              isSelected
                                ? 'bg-[#1f1a12] border-[#f0d388]'
                                : isEquipped
                                  ? 'bg-[#101c1a] border-[#4ec9a0]/60'
                                  : 'bg-[#111519] border-[#2e363c] hover:border-[#55616a]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <div className="min-w-0">
                                <div className="font-serif text-sm font-bold text-[#ece3d0] truncate">
                                  {item.name}
                                  {item.forgeable && forgeLvl > 0 ? ` +${forgeLvl}` : ''}
                                </div>
                                <div className="text-[10px] font-sans text-parchment/60 truncate">
                                  {item.subtitle}
                                </div>
                              </div>
                              <div className="flex flex-col items-end gap-0.5 shrink-0">
                                <span
                                  className={`px-1.5 py-[1px] text-[9px] font-sans font-bold uppercase border ${rarity.badgeClass}`}
                                >
                                  {rarity.label}
                                </span>
                                {isEquipped && (
                                  <span className="text-[9.5px] font-sans font-bold text-emerald-300">
                                    Équipé
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                {invSubTab === 'consumables' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {CONSUMABLE_LIST.map((def) => {
                        const qty = consumables[def.id] ?? 0;
                        const canDrinkCidre =
                          def.id === 'cidre_ker_ys' && qty > 0 && hp < maxHp;
                        return (
                          <div
                            key={def.id}
                            className="p-3 bg-[#12161a] border border-[#323b42] flex flex-col justify-between gap-2"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span
                                    className="w-3 h-3 rotate-45 border border-black shrink-0"
                                    style={{ backgroundColor: def.accentColor }}
                                  />
                                  <h4 className="font-serif text-sm font-bold text-[#ece3d0]">
                                    {def.name}
                                  </h4>
                                </div>
                                <span className="px-2 py-0.5 text-[10.5px] font-sans font-bold bg-[#0a0d10] border border-[#3f4950] tabular-nums">
                                  {qty}/{CONSUMABLE_MAX_CARRY}
                                </span>
                              </div>
                              <p className="text-xs font-body text-parchment/80">
                                {def.description}
                              </p>
                            </div>
                            {def.id === 'cidre_ker_ys' && (
                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  disabled={!canDrinkCidre}
                                  onClick={() => useExplorationCidre()}
                                  className={`bd-button px-3 py-1 text-[10.5px] font-sans font-bold uppercase ${
                                    canDrinkCidre
                                      ? 'bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e]'
                                      : 'bg-[#111519] border-[#2c343a] text-parchment/40 cursor-not-allowed'
                                  }`}
                                >
                                  Boire (+45% PV)
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="p-3 bg-[#101418] border border-[#2f3840] space-y-2">
                      <h4 className="text-[10.5px] font-sans font-extrabold uppercase tracking-wider text-[#f2d68d]">
                        Préparations Alchimiques &amp; Bombes de Domaine
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {tacticalRecipes.map((rec) => {
                          if (rec.output.kind !== 'tactical_item') return null;
                          const stock = tacticalAlchemyStock[rec.output.itemId] ?? 0;
                          return (
                            <div
                              key={rec.id}
                              className="p-2 bg-[#0b0e11] border border-[#2a3238] flex items-start justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="font-serif text-xs font-bold text-[#ece3d0]">
                                  {rec.output.name}
                                </div>
                                <p className="text-[10.5px] font-body text-parchment/70">
                                  {rec.output.shortEffect}
                                </p>
                              </div>
                              <span className="px-1.5 py-0.5 text-[10.5px] font-sans font-extrabold bg-[#141a1e] border border-[#3c464d] tabular-nums shrink-0">
                                ×{stock}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {invSubTab === 'materials' && (
                  <div className="space-y-3">
                    <div className="p-3 bg-[#0e2024] border border-[#5ccbc2]/60 flex items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 font-serif text-sm font-bold text-[#9cf2ea]">
                          <Sparkles className="w-4 h-4 text-[#56e8dc]" />
                          <span>{ESSENCE_YS_META.name}</span>
                        </div>
                        <p className="text-xs font-body text-parchment/80">
                          {ESSENCE_YS_META.description}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-serif text-xl font-extrabold text-white tabular-nums">
                          {essenceYs}
                        </div>
                        {unbankedHold.essenceYs > 0 && (
                          <div className="text-[10px] font-sans text-amber-300">
                            +{unbankedHold.essenceYs} en cale
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {FORAGE_MATERIAL_LIST.map((mat) => {
                        const banked = forageMaterials[mat.id] ?? 0;
                        const inHold = unbankedHold.materials[mat.id] ?? 0;
                        return (
                          <div
                            key={mat.id}
                            className="p-3 bg-[#121619] border border-[#313a40] space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span
                                  className="w-3 h-3 rotate-45 border border-black"
                                  style={{ backgroundColor: mat.accentColor }}
                                />
                                <h4 className="font-serif text-sm font-bold text-[#ece3d0]">
                                  {mat.name}
                                </h4>
                              </div>
                              <div className="text-right tabular-nums">
                                <span className="font-serif text-sm font-extrabold text-[#f2d68d]">
                                  {banked}
                                </span>
                                {inHold > 0 && (
                                  <span className="ml-1 text-[10px] font-sans text-cyan-300">
                                    (+{inHold} cale)
                                  </span>
                                )}
                              </div>
                            </div>
                            <p className="text-xs font-body text-parchment/80">
                              {mat.description}
                            </p>
                            <div className="text-[10px] font-sans text-parchment/55">
                              Zones : {mat.regionHint}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {invSubTab === 'relics' && (
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <h4 className="text-[11px] font-sans font-extrabold uppercase tracking-wider text-[#f2d68d]">
                        Reliques de Crozon &amp; Pen-Hir (Acte I — 6 Reliques Obtenables)
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {CROZON_PEN_HIR_RELIC_IDS.map((rId) => {
                          const src = RELIC_ACQUISITION_SOURCES[rId];
                          const def = RELICS_CATALOG[rId];
                          const owned =
                            relics.includes(rId) ||
                            ownedEquipmentIds.includes(src.equipmentId);
                          const isEquipped =
                            equippedGear.accessory1 === src.equipmentId ||
                            equippedGear.accessory2 === src.equipmentId;
                          return (
                            <div
                              key={rId}
                              className={`p-2.5 border space-y-1.5 ${
                                owned
                                  ? 'bg-[#1a160e] border-[#d9a441]/70'
                                  : 'bg-[#101317] border-[#2c3338]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="font-serif text-sm font-bold text-[#ece3d0]">
                                  {def.name}
                                </div>
                                <span
                                  className={`px-1.5 py-[1px] text-[9.5px] font-sans font-bold uppercase border shrink-0 ${
                                    owned
                                      ? 'bg-emerald-950 border-emerald-500/70 text-emerald-300'
                                      : 'bg-[#161b20] border-[#3c454c] text-parchment/55'
                                  }`}
                                >
                                  {isEquipped ? 'Équipée' : owned ? 'Possédée' : 'À trouver'}
                                </span>
                              </div>
                              <p className="text-[11px] font-body text-parchment/85">
                                {def.shortEffect}
                              </p>
                              <div className="text-[10px] font-sans text-[#9ce3dc]/85">
                                Source : {src.primarySource.label}
                              </div>
                              {owned && !isEquipped && (
                                <div className="flex gap-1.5 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      equipItem(
                                        src.equipmentId,
                                        equippedGear.accessory1 ? 'accessory2' : 'accessory1'
                                      )
                                    }
                                    className="bd-button px-2.5 py-1 text-[10px] font-sans font-bold uppercase bg-[#c89b4b] text-[#090c0e]"
                                  >
                                    Équiper
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-parchment/15">
                      <h4 className="text-[10.5px] font-sans font-extrabold uppercase tracking-wider text-parchment/65">
                        Reliques des Terres Lointaines (Post-Acte I · Yeun Elez &amp; Monts d&apos;Arrée)
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {POST_ACT_ONE_RELIC_IDS.map((rId) => {
                          const src = RELIC_ACQUISITION_SOURCES[rId];
                          const def = RELICS_CATALOG[rId];
                          return (
                            <div
                              key={rId}
                              className="p-2 bg-[#0e1114] border border-[#272f34] space-y-1 opacity-85"
                            >
                              <div className="font-serif text-xs font-bold text-[#dcd2be]">
                                {def.name}
                              </div>
                              <p className="text-[10.5px] font-body text-parchment/70">
                                {src.primarySource.label}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ============================================================== */}
          {/* VIEW 2 : MERCHANTS (BUY / SELL IN ÉCUS)                        */}
          {/* ============================================================== */}
          {mainTab === 'merchant' && (
            <div className="space-y-3">
              {/* Merchant Strip & Shortcuts */}
              <div className="p-3 bg-[#14110c] border border-[#c89b4b]/55 flex flex-wrap items-center justify-between gap-2.5">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-serif text-base font-extrabold text-[#f2d68d]">
                      {merchantDef.shopName}
                    </h3>
                    {merchantPctDelta !== 0 && (
                      <span
                        className={`px-1.5 py-[1px] text-[10px] font-sans font-extrabold border ${
                          merchantPctDelta < 0
                            ? 'bg-emerald-950 border-emerald-500/70 text-emerald-300'
                            : 'bg-red-950 border-red-500/70 text-red-300'
                        }`}
                      >
                        Tarif {merchantPctDelta < 0 ? `${merchantPctDelta}%` : `+${merchantPctDelta}%`}
                      </span>
                    )}
                    {verveDiscountPct > 0 && (
                      <span className="text-[10px] font-sans text-emerald-300/90">
                        (dont -{verveDiscountPct}% Verve/Talents)
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-body italic text-parchment/70">
                    {merchantDef.subtitle}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      setMerchantSubTab('buy');
                    }}
                    className={`bd-button px-3 py-1.5 text-[10.5px] font-sans font-extrabold uppercase ${
                      merchantSubTab === 'buy'
                        ? 'bg-[#c89b4b] text-[#090c0e]'
                        : 'bg-[#12171b] text-parchment/75 border-[#343d42]'
                    }`}
                  >
                    Acheter
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      setMerchantSubTab('sell');
                    }}
                    className={`bd-button px-3 py-1.5 text-[10.5px] font-sans font-extrabold uppercase ${
                      merchantSubTab === 'sell'
                        ? 'bg-[#e08b3b] text-[#090c0e]'
                        : 'bg-[#12171b] text-parchment/75 border-[#343d42]'
                    }`}
                  >
                    Vendre ({sellableItems.length})
                  </button>
                  {merchantDef.offersWeaponForge && (
                    <button
                      type="button"
                      onClick={() => openSanctuaryCraft('erwan', 'forge')}
                      className="bd-button px-2.5 py-1.5 text-[10.5px] font-sans font-bold bg-[#0f2226] border-[#5ccbc2] text-[#9cf2ea] flex items-center gap-1"
                    >
                      <Hammer className="w-3.5 h-3.5" />
                      <span>Forge +1→+5</span>
                    </button>
                  )}
                  {merchantDef.offersCooking && (
                    <button
                      type="button"
                      onClick={() => openSanctuaryCraft('tavern', 'inn')}
                      className="bd-button px-2.5 py-1.5 text-[10.5px] font-sans font-bold bg-[#24190c] border-[#d99a4e] text-[#f2d68d] flex items-center gap-1"
                    >
                      <Flame className="w-3.5 h-3.5" />
                      <span>Auberge &amp; Repas</span>
                    </button>
                  )}
                  {merchantDef.offersRuneEngraving && !merchantDef.offersWeaponForge && (
                    <button
                      type="button"
                      onClick={() => openSanctuaryCraft('erwan', 'forge')}
                      className="bd-button px-2.5 py-1.5 text-[10.5px] font-sans font-bold bg-[#0f2226] border-[#5ccbc2] text-[#9cf2ea] flex items-center gap-1"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Runes de Domaine</span>
                    </button>
                  )}
                </div>
              </div>

              {merchantSubTab === 'buy' && (
                <div className="space-y-4">
                  {/* Equipment for sale */}
                  <div className="space-y-2">
                    <h4 className="text-[11px] font-sans font-extrabold uppercase tracking-wider text-[#e5bc5c]">
                      Équipements &amp; Talismans en Vente
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {merchantDef.equipmentIds.map((eqId) => {
                        const item = getEquipmentById(eqId);
                        if (!item) return null;
                        const owned =
                          ownedEquipmentIds.includes(item.id) ||
                          Boolean(item.relicId && relics.includes(item.relicId));
                        const price = computeMerchantBuyPriceEcus(
                          item.buyPriceEcus,
                          merchantEffMod,
                          0
                        );
                        const affordable = ecus >= price;
                        const rarity = RARITY_STYLES[item.rarity];
                        const cmp = computeComparisonDeltas(item);
                        const classMatch =
                          !item.classRestriction || item.classRestriction === classId;

                        return (
                          <article
                            key={item.id}
                            className={`p-3 border flex flex-col justify-between gap-2 ${
                              owned
                                ? 'bg-[#0e1f1a] border-[#4ec9a0]/65'
                                : 'bg-[#121519] border-[#313a40]'
                            }`}
                          >
                            <div className="space-y-1">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`px-1.5 py-[1px] text-[9px] font-sans font-bold uppercase border ${rarity.badgeClass}`}
                                    >
                                      {rarity.label}
                                    </span>
                                    {item.classRestriction && (
                                      <span
                                        className={`text-[9.5px] font-sans font-bold ${
                                          classMatch ? 'text-emerald-300' : 'text-amber-300/80'
                                        }`}
                                      >
                                        {CHARACTER_CLASSES[item.classRestriction].name}
                                      </span>
                                    )}
                                    <span className="text-[9.5px] font-sans text-parchment/55">
                                      Niv. {item.minLevel}+
                                    </span>
                                  </div>
                                  <h5 className="font-serif text-sm font-bold text-[#ece3d0] mt-0.5">
                                    {item.name}
                                  </h5>
                                </div>
                                {owned && (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                                )}
                              </div>
                              <p className="text-xs font-body text-parchment/80">
                                {item.description}
                              </p>
                              {/* Quick comparison pills vs current slot */}
                              {classMatch && !owned && (
                                <div className="flex flex-wrap gap-1.5 pt-0.5 text-[10px]">
                                  {cmp.atkDelta !== 0 && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-[1px] bg-[#0a0d10] border border-[#2a3136]">
                                      ATQ {renderDelta(cmp.atkDelta)}
                                    </span>
                                  )}
                                  {cmp.defDelta !== 0 && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-[1px] bg-[#0a0d10] border border-[#2a3136]">
                                      DEF {renderDelta(cmp.defDelta)}
                                    </span>
                                  )}
                                  {cmp.hpDelta !== 0 && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-[1px] bg-[#0a0d10] border border-[#2a3136]">
                                      PV {renderDelta(cmp.hpDelta)}
                                    </span>
                                  )}
                                  {cmp.breakDelta !== 0 && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-[1px] bg-[#0a0d10] border border-[#2a3136]">
                                      Bris. {renderDelta(cmp.breakDelta)}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="pt-2 border-t border-parchment/15 flex items-center justify-between gap-2">
                              <div className="inline-flex items-center gap-1 text-xs font-sans font-extrabold text-[#f5d784] tabular-nums">
                                <Coins className="w-3.5 h-3.5 text-[#f0c048]" />
                                <span>{price} Écus</span>
                              </div>
                              {owned ? (
                                <span className="text-[10.5px] font-sans font-bold uppercase text-emerald-300">
                                  Déjà possédé
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={!affordable}
                                  onClick={() => buyMerchantEquipment(selectedMerchant, item.id)}
                                  className={`bd-button px-3 py-1 text-[10.5px] font-sans font-extrabold uppercase ${
                                    affordable
                                      ? 'bg-[#c89b4b] hover:bg-[#dfb260] text-[#090c0e]'
                                      : 'bg-[#121619] border-[#2c3338] text-parchment/40 cursor-not-allowed'
                                  }`}
                                >
                                  {affordable ? 'Acheter' : 'Écus insuffisants'}
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>

                  {/* Consumables for sale */}
                  {merchantDef.consumables.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-parchment/15">
                      <h4 className="text-[11px] font-sans font-extrabold uppercase tracking-wider text-[#9ce3dc]">
                        Consommables &amp; Provisions
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                        {merchantDef.consumables.map((stock) => {
                          const def = CONSUMABLES_CATALOG[stock.consumableId];
                          const carried = consumables[stock.consumableId] ?? 0;
                          const isFull = carried >= CONSUMABLE_MAX_CARRY;
                          const price = computeMerchantBuyPriceEcus(
                            stock.priceEcus,
                            merchantEffMod,
                            0
                          );
                          const canBuy = !isFull && ecus >= price;
                          return (
                            <div
                              key={stock.consumableId}
                              className="p-2.5 bg-[#111519] border border-[#2f383f] flex flex-col justify-between gap-2"
                            >
                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-serif text-xs font-bold text-[#ece3d0]">
                                    {def.name}
                                  </span>
                                  <span className="text-[10px] font-sans font-bold text-parchment/70 tabular-nums">
                                    {carried}/{CONSUMABLE_MAX_CARRY}
                                  </span>
                                </div>
                                <p className="text-[10.5px] font-body text-parchment/70">
                                  {def.description}
                                </p>
                              </div>
                              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-parchment/10">
                                <span className="text-[11px] font-sans font-extrabold text-[#f5d784] tabular-nums">
                                  {price} Écus
                                </span>
                                <button
                                  type="button"
                                  disabled={!canBuy}
                                  onClick={() =>
                                    buyMerchantConsumable(selectedMerchant, stock.consumableId)
                                  }
                                  className={`bd-button px-2.5 py-1 text-[10px] font-sans font-bold uppercase ${
                                    canBuy
                                      ? 'bg-[#5ccbc2] hover:bg-[#7ae0d8] text-[#071012]'
                                      : 'bg-[#121619] border-[#2c3338] text-parchment/40 cursor-not-allowed'
                                  }`}
                                >
                                  {isFull ? 'Plein' : 'Acheter'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {merchantSubTab === 'sell' && (
                <div className="space-y-2.5">
                  <p className="text-xs font-body text-parchment/75">
                    Les objets équipés, les pièces de départ et les reliques uniques du Finistère ne
                    peuvent pas être vendus.
                  </p>
                  {sellableItems.length === 0 ? (
                    <div className="p-6 text-center bg-[#101418] border border-[#2c343a] space-y-1">
                      <Shield className="w-6 h-6 mx-auto text-parchment/40" />
                      <div className="font-serif text-sm font-bold text-parchment/75">
                        Aucun équipement vendable en réserve
                      </div>
                      <p className="text-xs font-body text-parchment/55">
                        Retirez un objet équipé (hors départ/relique) si vous souhaitez le revendre.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {sellableItems.map((item) => {
                        const forgeLvl = sanitizeGearEnhanceLevel(
                          gearForgeLevels[item.id] ?? 0
                        );
                        const sellValue = computeSellPriceEcus(item, {
                          forgeLevel: forgeLvl,
                          merchantId: selectedMerchant,
                          priceMod: merchantNpcMod,
                          verve: effectiveVerve,
                        });
                        return (
                          <div
                            key={item.id}
                            className="p-3 bg-[#121519] border border-[#343d44] flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="font-serif text-sm font-bold text-[#ece3d0] truncate">
                                {item.name}
                                {item.forgeable && forgeLvl > 0 ? ` +${forgeLvl}` : ''}
                              </div>
                              <div className="text-[10.5px] font-sans text-parchment/60 truncate">
                                {item.subtitle}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => sellMerchantEquipment(selectedMerchant, item.id)}
                              className="bd-button px-3 py-1.5 text-[10.5px] font-sans font-extrabold uppercase bg-[#d98936] hover:bg-[#ea9d4b] text-[#090c0e] shrink-0 tabular-nums"
                            >
                              Vendre +{sellValue} Écus
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="px-4 py-2 border-t border-parchment/15 bg-[#090c0e]/92 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-sans text-parchment/60 shrink-0">
          <span>
            {isGamepad ? 'LB / RB Inventaire ↔ Marchands' : 'Tab Inventaire ↔ Marchands'}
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
