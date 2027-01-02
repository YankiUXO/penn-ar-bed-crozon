import { formatWorldClock } from '../../config/atmosphere';
import type { ClassId } from '../../config/classes';
import {
  CONSUMABLES_CATALOG,
  CONSUMABLE_MAX_CARRY,
  addConsumable,
  createBaseConsumables,
  restockConsumablesToBase,
} from '../../config/consumables';
import {
  type ActiveMealBuff,
  canCookMeal,
  computeTargetHourAfterInnRest,
  createActiveMealBuff,
  deductMealCookCosts,
  getInnRestOptionById,
  getInnRestPriceEcus,
  getMealById,
  getMealDirectPriceEcus,
  tickActiveMealBuffAfterCombat,
  tickActiveMealBuffByHours,
} from '../../config/cooking';
import {
  type EquipmentSlot,
  type EquippedGearState,
  type GearForgeLevelMap,
  MERCHANT_CATALOGS,
  type MerchantId,
  type WeaponRuneMap,
  canEquipItemInSlot,
  computeEquipmentBonuses,
  computeMerchantBuyPriceEcus,
  computeSellPriceEcus,
  createStarterEquippedGear,
  getDomainRuneById,
  getEquipmentById,
  getStarterEquipmentIdsForClass,
} from '../../config/equipment';
import {
  FORAGE_MATERIALS,
  FORAGE_MATERIAL_IDS,
  createEmptyMaterialInventory,
  getForageNodeById,
} from '../../config/foraging';
import {
  type AlchemyTacticalItemId,
  MAX_WEAPON_UPGRADE_TIER,
  applyPriceModToGearForgeCost,
  canAffordCosts,
  canAffordGearForge,
  deductCraftCosts,
  deductGearForgeCosts,
  getAlchemyRecipeById,
  getBrewRecipeById,
  getClassWeaponTitle,
  getNextGearArmorForgeTier,
  getNextGearWeaponForgeTier,
  getNextWeaponUpgradeTier,
  mapGearForgeToLegacyWeaponTier,
  sanitizeGearEnhanceLevel,
} from '../../config/forging';
import type { ExpeditionSummarySnapshot } from '../../config/npcProfiles';
import type { NpcId, ZoneId } from '../../config/worldContract';
import { soundEngine } from '../../engine/audio/soundEngine';
import { eventBus } from '../eventBus';
import {
  type EconomySlice,
  type GameStore,
  HAVRE_UPGRADE_DEFS,
  type HavreUpgradesState,
  type SanctuaryCraftSource,
  type SanctuaryCraftTab,
  type SliceCreator,
  addEssence,
  applyMaterialRewards,
  createEmptyUnbankedHold,
  createInitialBattleState,
  createInitialHavreUpgrades,
  getHoldUsedSlots,
  getMaxBoatHull,
  getMaxHoldSlots,
  getModifiedCost,
  resetRuntimePositionsToSpawn,
  runtimeState,
  sliceRuntimeCounters,
} from './types';

export const STARTING_ECUS = 60;
const MAX_ECUS = 999_999;
const MAX_TACTICAL_ALCHEMY_STACK = 9;

function getDefaultCraftTabForSource(source: SanctuaryCraftSource): SanctuaryCraftTab {
  switch (source) {
    case 'erwan':
      return 'forge';
    case 'corentin':
      return 'shipyard';
    case 'tavern':
      return 'inn';
    case 'katell':
    case 'ronan':
    default:
      return 'alchemy';
  }
}

function getEffectiveVerve(state: GameStore): number {
  const derived = state.getDerivedHeroStats?.();
  return derived?.effectiveAttributes?.verve ?? 0;
}

/**
 * Combines NPC roast-duel price modifier (`activePriceMod`) with the hero's
 * Verve & talent negotiation discount (`shopDiscountPct`).
 */
function getEffectivePriceMod(state: GameStore, npcId: NpcId): number {
  const npcMod = state.npcs[npcId]?.activePriceMod ?? 1.0;
  const safeNpcMod = Number.isFinite(npcMod) ? Math.max(0.5, Math.min(1.5, npcMod)) : 1.0;
  const derivedDiscountPct = state.getDerivedHeroStats?.()?.shopDiscountPct ?? 0;
  const safeDiscount = Number.isFinite(derivedDiscountPct)
    ? Math.max(0, Math.min(35, derivedDiscountPct))
    : 0;
  return Math.max(0.5, Math.min(1.5, safeNpcMod * (1 - safeDiscount / 100)));
}

export function getInitialEconomyState(classId: ClassId = 'passeur-ecume') {
  return {
    consumables: createBaseConsumables(),
    forageMaterials: createEmptyMaterialInventory(),
    essenceYs: 0,
    ecus: STARTING_ECUS,
    harvestedForageIds: [] as string[],
    unbankedHold: createEmptyUnbankedHold(6),
    havreUpgrades: createInitialHavreUpgrades(),
    expeditionCycle: 0,
    lastExpeditionSummary: null as ExpeditionSummarySnapshot | null,
    sanctuaryCraftOpen: false,
    sanctuaryCraftSource: null as SanctuaryCraftSource | null,
    sanctuaryCraftTab: 'inn' as SanctuaryCraftTab,
    ownedEquipmentIds: getStarterEquipmentIdsForClass(classId),
    equippedGear: createStarterEquippedGear(classId) as EquippedGearState,
    gearForgeLevels: {} as GearForgeLevelMap,
    weaponRunes: {} as WeaponRuneMap,
    activeMealBuff: null as ActiveMealBuff | null,
    tacticalAlchemyStock: {} as Partial<Record<AlchemyTacticalItemId, number>>,
    inventoryShopOpen: false,
    activeMerchantId: null as MerchantId | null,
  };
}

export const createEconomySlice: SliceCreator<EconomySlice> = (set, get) => ({
  ...getInitialEconomyState(),

  addToUnbankedHold: (payload) => {
    const s = get();
    const hold = s.unbankedHold;
    let remaining = Math.max(0, hold.maxSlots - getHoldUsedSlots(hold));
    let overflow = false;
    let storedEssence = 0;
    let nextEssence = hold.essenceYs;
    const nextMaterials = { ...hold.materials };
    const nextTrophies = [...hold.trophies];

    if (payload.essenceYs && payload.essenceYs > 0) {
      const bonus =
        s.salvageBonusPct > 0 ? Math.round((payload.essenceYs * s.salvageBonusPct) / 100) : 0;
      const want = Math.floor(payload.essenceYs + bonus);
      const take = Math.min(want, remaining);
      storedEssence = take;
      nextEssence += take;
      remaining -= take;
      if (take < want) overflow = true;
    }

    if (payload.materials) {
      for (const id of FORAGE_MATERIAL_IDS) {
        const want = payload.materials[id] ?? 0;
        if (want <= 0) continue;
        const take = Math.min(Math.floor(want), remaining);
        if (take > 0) {
          nextMaterials[id] = (nextMaterials[id] ?? 0) + take;
          remaining -= take;
        }
        if (take < want) overflow = true;
      }
    }

    if (payload.trophy) {
      if (remaining > 0) {
        nextTrophies.push(payload.trophy);
        remaining -= 1;
      } else {
        overflow = true;
      }
    }

    set({
      unbankedHold: {
        ...hold,
        essenceYs: nextEssence,
        materials: nextMaterials,
        trophies: nextTrophies,
      },
    });
    if (overflow) {
      get().pushToast('Cale pleine ! Rentrez banquer au Havre de Ker-Ys.', 'amber');
    }
    return { storedEssence, overflow };
  },

  bankExpeditionHaul: () => {
    const s = get();
    const hold = s.unbankedHold;
    const matCount = FORAGE_MATERIAL_IDS.reduce((sum, id) => sum + (hold.materials[id] ?? 0), 0);
    const nextEssence = addEssence(s.essenceYs, hold.essenceYs);
    const nextMaterials = applyMaterialRewards(s.forageMaterials, hold.materials);
    const nextCycle = s.expeditionCycle + 1;
    const nextLanes =
      s.bossDefeated && !s.unlockedSeaLanes.includes('pen_hir')
        ? [...s.unlockedSeaLanes, 'pen_hir' as ZoneId]
        : s.unlockedSeaLanes;

    const summary: ExpeditionSummarySnapshot = {
      cycle: nextCycle,
      shipwrecked: false,
      bossDefeated: s.bossDefeated,
      maxVeilTier: s.maxVeilTierThisCycle,
      essenceBanked: hold.essenceYs,
      essenceLost: 0,
      materialsBankedCount: matCount,
      materialsLostCount: 0,
      lastRoastNpcId: s.lastExpeditionSummary?.lastRoastNpcId,
      lastRoastResult: s.lastExpeditionSummary?.lastRoastResult,
      timestamp: Date.now(),
    };

    const nextConsumables = s.havreUpgrades.apothecarySatchel
      ? addConsumable(restockConsumablesToBase(s.consumables).next, 'cidre_ker_ys', 1)
      : restockConsumablesToBase(s.consumables).next;

    sliceRuntimeCounters.veilPressureAccum = 0;
    runtimeState.boat.waterLevel = 0;
    set({
      essenceYs: nextEssence,
      forageMaterials: nextMaterials,
      unbankedHold: createEmptyUnbankedHold(getMaxHoldSlots(s.havreUpgrades)),
      consumables: nextConsumables,
      veilPressure: 0,
      maxVeilTierThisCycle: 'crachin',
      lanternOil: 100,
      lanternOn: true,
      boatBilge: 0,
      boatWaterPct: 0,
      swellCombo: 0,
      expeditionCycle: nextCycle,
      unlockedSeaLanes: nextLanes,
      lastExpeditionSummary: summary,
      activeRoastBuff: s.activeRoastBuff === 'risee_du_port' ? null : s.activeRoastBuff,
      hp: s.maxHp,
      stamina: s.maxStamina,
    });

    eventBus.emit('EXTRACTION_BANKED', { essenceBanked: hold.essenceYs, cycle: nextCycle });
    if (hold.essenceYs > 0) {
      get().recordCodexHerb?.('essence_ys');
    }
    get().pushToast(
      hold.essenceYs > 0 || matCount > 0
        ? `Butin banqué : +${hold.essenceYs} Essence, +${matCount} matériaux !`
        : 'Havre de Ker-Ys : lanterne et santé restaurées.',
      'cyan'
    );
    if (s.bossDefeated && !s.unlockedSeaLanes.includes('pen_hir')) {
      get().pushToast(
        'Passe maritime ouverte : Pointe de Pen-Hir déverrouillée sur le portulan !',
        'amber'
      );
    }
    get().saveExpedition(false);
    return summary;
  },

  /**
   * Hybrid Land/Sea extraction loop (Phase 2.2):
   * Only half of the unbanked maritime cargo (`unbankedHold`) is lost at sea.
   * Equipment, forge upgrades, domain runes, quest items, relics, XP/level/talents,
   * and Écus are NEVER lost on a soft shipwreck.
   */
  triggerSoftShipwreck: () => {
    const s = get();
    const hold = s.unbankedHold;
    const essenceLost = Math.ceil(hold.essenceYs * 0.5);
    const essenceKept = Math.max(0, hold.essenceYs - essenceLost);
    let materialsLostCount = 0;
    let materialsKeptCount = 0;
    const keptMaterials = createEmptyMaterialInventory();
    for (const id of FORAGE_MATERIAL_IDS) {
      const qty = hold.materials[id] ?? 0;
      const lost = Math.ceil(qty * 0.5);
      const kept = Math.max(0, qty - lost);
      keptMaterials[id] = kept;
      materialsLostCount += lost;
      materialsKeptCount += kept;
    }

    const nextCycle = s.expeditionCycle + 1;
    const summary: ExpeditionSummarySnapshot = {
      cycle: nextCycle,
      shipwrecked: true,
      bossDefeated: s.bossDefeated,
      maxVeilTier: s.maxVeilTierThisCycle,
      essenceBanked: essenceKept,
      essenceLost,
      materialsBankedCount: materialsKeptCount,
      materialsLostCount,
      lastRoastNpcId: s.lastExpeditionSummary?.lastRoastNpcId,
      lastRoastResult: s.lastExpeditionSummary?.lastRoastResult,
      timestamp: Date.now(),
    };

    resetRuntimePositionsToSpawn();
    const maxHull = getMaxBoatHull(s.havreUpgrades);
    set({
      zoneId: 'crozon_rade',
      mode: 'EXPLORATION_FOOT',
      activePlateId: null,
      essenceYs: addEssence(s.essenceYs, essenceKept),
      forageMaterials: applyMaterialRewards(s.forageMaterials, keptMaterials),
      unbankedHold: createEmptyUnbankedHold(getMaxHoldSlots(s.havreUpgrades)),
      boatHull: Math.max(1, maxHull - 1),
      boatBilge: 0,
      boatWaterPct: 0,
      veilPressure: 15,
      maxVeilTierThisCycle: 'crachin',
      lanternOil: 65,
      lanternOn: true,
      swellCombo: 0,
      hp: Math.max(1, Math.round(s.maxHp * 0.6)),
      stamina: s.maxStamina,
      expeditionCycle: nextCycle,
      lastExpeditionSummary: summary,
      battle: createInitialBattleState(),
    });

    eventBus.emit('SHIPWRECKED', { essenceLost, cycle: nextCycle });
    get().pushToast(
      `Naufrage sur la grève ! -${essenceLost} Essence et moitié de la cale perdus. Écus, équipement, XP et reliques conservés.`,
      'danger'
    );
    get().saveExpedition(false);
    return summary;
  },

  getHavreUpgradeCost: (id) => {
    const s = get();
    const def = HAVRE_UPGRADE_DEFS[id];
    const mod = getEffectivePriceMod(s, def.discountNpcId);
    return getModifiedCost(def.baseEssenceYs, def.baseMaterials, mod);
  },

  purchaseHavreUpgrade: (id) => {
    const s = get();
    if (s.havreUpgrades[id]) return false;
    const def = HAVRE_UPGRADE_DEFS[id];
    const cost = s.getHavreUpgradeCost(id);
    if (!canAffordCosts(s.forageMaterials, s.essenceYs, cost)) {
      get().pushToast(`Ressources insuffisantes pour ${def.title}.`, 'amber');
      return false;
    }
    const spent = deductCraftCosts(s.forageMaterials, s.essenceYs, cost);
    const nextUpgrades: HavreUpgradesState = { ...s.havreUpgrades, [id]: true };
    const nextMaxSlots = getMaxHoldSlots(nextUpgrades);
    const nextMaxHull = getMaxBoatHull(nextUpgrades);
    set({
      forageMaterials: spent.materials,
      essenceYs: spent.essenceYs,
      havreUpgrades: nextUpgrades,
      boatHull: id === 'oakHull' ? nextMaxHull : s.boatHull,
      unbankedHold: { ...s.unbankedHold, maxSlots: nextMaxSlots },
    });
    eventBus.emit('HAVRE_UPGRADE_PURCHASED', { id });
    get().pushToast(`${def.title} installé au Havre !`, 'cyan');
    get().saveExpedition(false);
    return true;
  },

  harvestForageNode: (nodeId) => {
    const s = get();
    if (s.harvestedForageIds.includes(nodeId)) return false;
    const node = getForageNodeById(nodeId);
    if (!node) return false;
    get().addToUnbankedHold({ materials: { [node.materialId]: node.yieldQty } });
    set({ harvestedForageIds: [...s.harvestedForageIds, nodeId] });
    get().recordCodexHerb?.(node.materialId);
    if (node.materialId === 'sel_iroise') {
      get().advanceQuestStep?.('faction_veilleurs_fanal', 'fv_harvest_salt', node.yieldQty);
    } else if (node.materialId === 'pommes_ker_ys') {
      get().advanceQuestStep?.('side_verger_katell', 'vk_pick_apples', node.yieldQty);
    } else if (node.materialId === 'bruyere_crozon') {
      get().advanceQuestStep?.('side_verger_katell', 'vk_pick_heather', node.yieldQty);
    }
    get().pushToast(
      `+${node.yieldQty} ${FORAGE_MATERIALS[node.materialId].shortLabel} en cale.`,
      'cyan'
    );
    return true;
  },

  openSanctuaryCraft: (source, tab) =>
    set({
      sanctuaryCraftOpen: true,
      sanctuaryCraftSource: source,
      sanctuaryCraftTab: tab ?? getDefaultCraftTabForSource(source),
      inventoryShopOpen: false,
      activeMerchantId: null,
      characterSheetOpen: false,
      questJournalOpen: false,
      codexOpen: false,
      worldMapOpen: false,
      logbookOpen: false,
      bountyBoardOpen: false,
      settingsOpen: false,
    }),

  closeSanctuaryCraft: () =>
    set({ sanctuaryCraftOpen: false, sanctuaryCraftSource: null }),

  brewConsumable: (recipeId) => {
    const s = get();
    const recipe = getBrewRecipeById(recipeId);
    if (!recipe) return false;
    if ((s.consumables[recipe.consumableId] ?? 0) >= recipe.maxCarry) {
      get().pushToast('Sacoche déjà pleine pour cette décoction.', 'amber');
      return false;
    }
    const mod = getEffectivePriceMod(s, 'katell');
    const cost = getModifiedCost(recipe.costs.essenceYs, recipe.costs.materials, mod);
    if (!canAffordCosts(s.forageMaterials, s.essenceYs, cost)) {
      get().pushToast('Ingrédients insuffisants pour ce brassage.', 'amber');
      return false;
    }
    const spent = deductCraftCosts(s.forageMaterials, s.essenceYs, cost);
    set({
      forageMaterials: spent.materials,
      essenceYs: spent.essenceYs,
      consumables: addConsumable(s.consumables, recipe.consumableId, recipe.yieldQty),
    });
    const codexHerbId =
      recipe.consumableId === 'sel_iroise' ? 'sel_iroise_consacre' : recipe.consumableId;
    get().recordCodexHerb?.(codexHerbId);
    get().pushToast(`${recipe.title} brassé !`, 'cyan');
    return true;
  },

  forgeWeaponUpgrade: () => {
    const s = get();
    const nextDef = getNextWeaponUpgradeTier(s.weaponUpgradeTier);
    if (!nextDef || s.weaponUpgradeTier >= MAX_WEAPON_UPGRADE_TIER) return false;
    const mod = getEffectivePriceMod(s, 'erwan');
    const cost = getModifiedCost(nextDef.costs.essenceYs, nextDef.costs.materials, mod);
    if (!canAffordCosts(s.forageMaterials, s.essenceYs, cost)) {
      get().pushToast('Matériaux ou Essence insuffisants pour forger.', 'amber');
      return false;
    }
    const spent = deductCraftCosts(s.forageMaterials, s.essenceYs, cost);
    const weaponId = s.equippedGear.weapon;
    const nextForgeLevels = { ...s.gearForgeLevels };
    if (weaponId) {
      const legacyToGear = nextDef.tier === 1 ? 1 : nextDef.tier === 2 ? 3 : 5;
      const curGear = sanitizeGearEnhanceLevel(nextForgeLevels[weaponId] ?? 0);
      if (legacyToGear > curGear) {
        nextForgeLevels[weaponId] = legacyToGear;
      }
    }
    set({
      forageMaterials: spent.materials,
      essenceYs: spent.essenceYs,
      weaponUpgradeTier: nextDef.tier,
      gearForgeLevels: nextForgeLevels,
    });
    get().recomputeHeroStats?.();
    get().pushToast(`Forgé : ${getClassWeaponTitle(s.classId, nextDef.tier)} !`, 'amber');
    get().saveExpedition(false);
    return true;
  },

  useExplorationCidre: () => {
    const s = get();
    if (s.consumables.cidre_ker_ys <= 0 || s.hp >= s.maxHp) return false;
    const heal = Math.round(s.maxHp * 0.45);
    set({
      consumables: { ...s.consumables, cidre_ker_ys: s.consumables.cidre_ker_ys - 1 },
      hp: Math.min(s.maxHp, s.hp + heal),
    });
    eventBus.emit('CONSUMABLE_USED', { id: 'cidre_ker_ys', inBattle: false });
    get().pushToast(`Cidre de Ker-Ys : +${heal} PV.`, 'cyan');
    return true;
  },

  consumeBattleItem: (id) => {
    const s = get();
    if ((s.consumables[id] ?? 0) <= 0) return false;
    set({ consumables: { ...s.consumables, [id]: s.consumables[id] - 1 } });
    eventBus.emit('CONSUMABLE_USED', { id, inBattle: true });
    get().pushToast(`${CONSUMABLES_CATALOG[id].name} utilisé.`, 'cyan');
    return true;
  },

  restAtSanctuary: (source) => {
    get().bankExpeditionHaul();
    get().pushToast(
      source === 'katell'
        ? 'Foyer de Katell : repos et potions refaites.'
        : 'Sanctuaire : repos apaisant.',
      'cyan'
    );
  },

  // ==========================================================================
  // PHASE 2.2 — ÉCUS, EQUIPMENT, MERCHANTS, FORGE +0..+5, RUNES, COOKING & INN
  // ==========================================================================

  addEcus: (amount, sourceLabel) => {
    const s = get();
    const safeDelta = Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : 0;
    if (safeDelta <= 0) return s.ecus;
    const nextEcus = Math.min(MAX_ECUS, Math.max(0, Math.floor(s.ecus) + safeDelta));
    set({ ecus: nextEcus });
    soundEngine.playCoins();
    if (sourceLabel) {
      get().pushToast(`+${safeDelta} Écus (${sourceLabel})`, 'amber');
    }
    return nextEcus;
  },

  spendEcus: (amount) => {
    const s = get();
    const safeCost = Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : 0;
    if (safeCost === 0) return true;
    if (s.ecus < safeCost) {
      get().pushToast(`Écus insuffisants (${safeCost} Écus requis).`, 'amber');
      return false;
    }
    set({ ecus: Math.max(0, Math.floor(s.ecus) - safeCost) });
    soundEngine.playCoins();
    return true;
  },

  grantEquipment: (equipmentId, autoEquipIfEmpty = false) => {
    const item = getEquipmentById(equipmentId);
    if (!item) return false;
    const s = get();
    const alreadyOwned = s.ownedEquipmentIds.includes(item.id);
    const nextOwned = alreadyOwned
      ? s.ownedEquipmentIds
      : [...s.ownedEquipmentIds, item.id];

    let nextEquipped = s.equippedGear;
    let equippedSlot: EquipmentSlot | null = null;
    if (autoEquipIfEmpty) {
      const heroLevel = s.level ?? s.rank ?? 1;
      for (const slot of item.allowedSlots) {
        if (nextEquipped[slot] !== null) continue;
        const check = canEquipItemInSlot(item, slot, s.classId, heroLevel, nextEquipped);
        if (check.ok) {
          nextEquipped = { ...nextEquipped, [slot]: item.id };
          equippedSlot = slot;
          break;
        }
      }
    }

    if (alreadyOwned && !equippedSlot) return false;

    const patch: Partial<GameStore> = {
      ownedEquipmentIds: nextOwned,
      equippedGear: nextEquipped,
    };
    if (equippedSlot === 'weapon') {
      patch.weaponUpgradeTier = mapGearForgeToLegacyWeaponTier(
        s.gearForgeLevels[item.id] ?? 0
      );
    }

    set(patch);
    if (equippedSlot) {
      soundEngine.playEquipGear();
      get().recomputeHeroStats?.();
    }
    return true;
  },

  equipItem: (equipmentId, slot) => {
    const s = get();
    const item = getEquipmentById(equipmentId);
    if (!item) return false;

    // Allow equipping relics already held in legacy `s.relics` seamlessly
    const hasViaRelic = Boolean(item.relicId && s.relics.includes(item.relicId));
    if (!s.ownedEquipmentIds.includes(item.id) && !hasViaRelic) {
      get().pushToast('Vous ne possédez pas cet équipement.', 'amber');
      return false;
    }

    const heroLevel = s.level ?? s.rank ?? 1;
    const check = canEquipItemInSlot(item, slot, s.classId, heroLevel, s.equippedGear);
    if (!check.ok) {
      get().pushToast(check.reason ?? 'Impossible d’équiper cet objet.', 'amber');
      return false;
    }

    const nextOwned = s.ownedEquipmentIds.includes(item.id)
      ? s.ownedEquipmentIds
      : [...s.ownedEquipmentIds, item.id];
    const nextEquipped: EquippedGearState = { ...s.equippedGear, [slot]: item.id };

    const patch: Partial<GameStore> = {
      ownedEquipmentIds: nextOwned,
      equippedGear: nextEquipped,
    };
    if (slot === 'weapon') {
      patch.weaponUpgradeTier = mapGearForgeToLegacyWeaponTier(
        s.gearForgeLevels[item.id] ?? 0
      );
    }

    set(patch);
    soundEngine.playEquipGear();
    get().recomputeHeroStats?.();
    get().pushToast(`Équipé : ${item.name}.`, 'cyan');
    return true;
  },

  unequipSlot: (slot) => {
    const s = get();
    const currentId = s.equippedGear[slot];
    if (!currentId) return false;
    const item = getEquipmentById(currentId);
    const nextEquipped: EquippedGearState = { ...s.equippedGear, [slot]: null };
    const patch: Partial<GameStore> = { equippedGear: nextEquipped };
    if (slot === 'weapon') {
      patch.weaponUpgradeTier = 0;
    }
    set(patch);
    soundEngine.playEquipGear();
    get().recomputeHeroStats?.();
    if (item) {
      get().pushToast(`Retiré : ${item.name}.`, 'info');
    }
    return true;
  },

  buyMerchantEquipment: (merchantId, equipmentId) => {
    const s = get();
    const catalog = MERCHANT_CATALOGS[merchantId];
    if (!catalog || !catalog.equipmentIds.includes(equipmentId)) return false;
    const item = getEquipmentById(equipmentId);
    if (!item) return false;
    if (s.ownedEquipmentIds.includes(item.id)) {
      get().pushToast(`${item.name} est déjà dans votre besace.`, 'amber');
      return false;
    }

    const effMod = getEffectivePriceMod(s, catalog.npcId);
    const price = computeMerchantBuyPriceEcus(item.buyPriceEcus, effMod, 0);
    if (s.ecus < price) {
      get().pushToast(`Écus insuffisants (${price} Écus requis pour ${item.name}).`, 'amber');
      return false;
    }

    set({
      ecus: Math.max(0, Math.floor(s.ecus) - price),
      ownedEquipmentIds: [...s.ownedEquipmentIds, item.id],
    });
    if (item.relicId && !s.relics.includes(item.relicId)) {
      get().grantRelic(item.relicId);
    }
    soundEngine.playCoins();
    get().pushToast(`Acheté : ${item.name} (-${price} Écus).`, 'cyan');
    get().saveExpedition(false);
    return true;
  },

  sellMerchantEquipment: (merchantId, equipmentId) => {
    const s = get();
    const catalog = MERCHANT_CATALOGS[merchantId];
    if (!catalog) return 0;
    const item = getEquipmentById(equipmentId);
    if (!item || !s.ownedEquipmentIds.includes(item.id)) return 0;
    if (!item.sellable) {
      get().pushToast(`${item.name} ne peut pas être vendu.`, 'amber');
      return 0;
    }

    const isEquipped = Object.values(s.equippedGear).includes(item.id);
    if (isEquipped) {
      get().pushToast(`Retirez ${item.name} avant de le vendre.`, 'amber');
      return 0;
    }

    const forgeLevel = s.gearForgeLevels[item.id] ?? 0;
    const npcMod = s.npcs[catalog.npcId]?.activePriceMod ?? 1.0;
    const sellPrice = computeSellPriceEcus(item, {
      forgeLevel,
      merchantId,
      priceMod: npcMod,
      verve: getEffectiveVerve(s),
    });
    if (sellPrice <= 0) return 0;

    const idx = s.ownedEquipmentIds.indexOf(item.id);
    const nextOwned = [...s.ownedEquipmentIds];
    if (idx >= 0) nextOwned.splice(idx, 1);

    const nextForgeLevels = { ...s.gearForgeLevels };
    delete nextForgeLevels[item.id];
    const nextRunes = { ...s.weaponRunes };
    delete nextRunes[item.id];

    set({
      ecus: Math.min(MAX_ECUS, Math.floor(s.ecus) + sellPrice),
      ownedEquipmentIds: nextOwned,
      gearForgeLevels: nextForgeLevels,
      weaponRunes: nextRunes,
    });
    soundEngine.playCoins();
    get().pushToast(`Vendu : ${item.name} (+${sellPrice} Écus).`, 'amber');
    get().saveExpedition(false);
    return sellPrice;
  },

  buyMerchantConsumable: (merchantId, consumableId) => {
    const s = get();
    const catalog = MERCHANT_CATALOGS[merchantId];
    if (!catalog) return false;
    const stock = catalog.consumables.find((c) => c.consumableId === consumableId);
    if (!stock) return false;

    if ((s.consumables[consumableId] ?? 0) >= CONSUMABLE_MAX_CARRY) {
      get().pushToast('Sacoche pleine pour ce consommable.', 'amber');
      return false;
    }

    const effMod = getEffectivePriceMod(s, catalog.npcId);
    const price = computeMerchantBuyPriceEcus(stock.priceEcus, effMod, 0);
    if (s.ecus < price) {
      get().pushToast(`Écus insuffisants (${price} Écus requis).`, 'amber');
      return false;
    }

    set({
      ecus: Math.max(0, Math.floor(s.ecus) - price),
      consumables: addConsumable(s.consumables, consumableId, 1),
    });
    soundEngine.playCoins();
    get().pushToast(`Acheté : ${CONSUMABLES_CATALOG[consumableId].name} (-${price} Écus).`, 'cyan');
    return true;
  },

  forgeEquippedGear: (slot) => {
    const s = get();
    const gearId = s.equippedGear[slot];
    if (!gearId) {
      get().pushToast(
        slot === 'weapon' ? 'Aucune arme équipée à forger.' : 'Aucune armure équipée à forger.',
        'amber'
      );
      return false;
    }
    const item = getEquipmentById(gearId);
    if (!item || !item.forgeable) {
      get().pushToast('Cet objet ne peut pas être forgé.', 'amber');
      return false;
    }

    const currentLevel = sanitizeGearEnhanceLevel(s.gearForgeLevels[gearId] ?? 0);
    const nextTier =
      slot === 'weapon'
        ? getNextGearWeaponForgeTier(currentLevel)
        : getNextGearArmorForgeTier(currentLevel);
    if (!nextTier) {
      get().pushToast(`${item.name} est déjà forgé au maximum (+5).`, 'info');
      return false;
    }

    const effMod = getEffectivePriceMod(s, 'erwan');
    const modCost = applyPriceModToGearForgeCost(nextTier.costs, effMod);
    if (!canAffordGearForge(s.forageMaterials, s.essenceYs, s.ecus, modCost)) {
      get().pushToast('Écus, Essence ou matériaux insuffisants pour cette trempe.', 'amber');
      return false;
    }

    const spent = deductGearForgeCosts(s.forageMaterials, s.essenceYs, s.ecus, modCost);
    const nextForgeLevels: GearForgeLevelMap = {
      ...s.gearForgeLevels,
      [gearId]: nextTier.level,
    };

    const patch: Partial<GameStore> = {
      forageMaterials: spent.materials,
      essenceYs: spent.essenceYs,
      ecus: spent.ecus,
      gearForgeLevels: nextForgeLevels,
    };
    if (slot === 'weapon') {
      patch.weaponUpgradeTier = mapGearForgeToLegacyWeaponTier(nextTier.level);
    }

    set(patch);
    get().recomputeHeroStats?.();
    soundEngine.playWaysidePurified();
    get().pushToast(`Forgé : ${item.name} ${nextTier.badge} !`, 'amber');
    get().saveExpedition(false);
    return true;
  },

  engraveWeaponRune: (domainId, merchantId = 'erwan') => {
    const s = get();
    const weaponId = s.equippedGear.weapon;
    if (!weaponId) {
      get().pushToast('Équipez une arme avant de graver une rune.', 'amber');
      return false;
    }
    const weapon = getEquipmentById(weaponId);
    if (!weapon || !weapon.runeSlot) {
      get().pushToast('Cette arme ne peut pas recevoir de rune de Domaine.', 'amber');
      return false;
    }
    const rune = getDomainRuneById(domainId);
    if (!rune) return false;

    if (s.weaponRunes[weaponId] === domainId) {
      get().pushToast(`${rune.name} est déjà gravée sur ${weapon.name}.`, 'info');
      return false;
    }

    const npcId: NpcId = MERCHANT_CATALOGS[merchantId]?.npcId ?? 'erwan';
    const effMod = getEffectivePriceMod(s, npcId);
    const modCost = applyPriceModToGearForgeCost(rune.costs, effMod);
    if (!canAffordGearForge(s.forageMaterials, s.essenceYs, s.ecus, modCost)) {
      get().pushToast('Écus, Essence ou matériaux insuffisants pour cette gravure.', 'amber');
      return false;
    }

    const spent = deductGearForgeCosts(s.forageMaterials, s.essenceYs, s.ecus, modCost);
    set({
      forageMaterials: spent.materials,
      essenceYs: spent.essenceYs,
      ecus: spent.ecus,
      weaponRunes: { ...s.weaponRunes, [weaponId]: domainId },
    });
    get().recomputeHeroStats?.();
    soundEngine.playTalentUnlock();
    get().pushToast(`Rune gravée : ${rune.name} sur ${weapon.name} !`, 'cyan');
    get().saveExpedition(false);
    return true;
  },

  craftAlchemyRecipe: (recipeId) => {
    const s = get();
    const recipe = getAlchemyRecipeById(recipeId);
    if (!recipe) return false;

    if (recipe.output.kind === 'consumable') {
      const carried = s.consumables[recipe.output.consumableId] ?? 0;
      if (carried >= CONSUMABLE_MAX_CARRY) {
        get().pushToast('Sacoche déjà pleine pour ce consommable.', 'amber');
        return false;
      }
    } else {
      const curStock = s.tacticalAlchemyStock[recipe.output.itemId] ?? 0;
      if (curStock >= MAX_TACTICAL_ALCHEMY_STACK) {
        get().pushToast('Réserve pleine pour cette préparation alchimique.', 'amber');
        return false;
      }
    }

    const stationNpc: NpcId = recipe.station === 'gwenola' ? 'gwenola' : 'katell';
    const effMod = getEffectivePriceMod(s, stationNpc);
    const modCost = applyPriceModToGearForgeCost(recipe.costs, effMod);
    if (!canAffordGearForge(s.forageMaterials, s.essenceYs, s.ecus, modCost)) {
      get().pushToast('Écus, Essence ou ingrédients insuffisants.', 'amber');
      return false;
    }

    const spent = deductGearForgeCosts(s.forageMaterials, s.essenceYs, s.ecus, modCost);
    if (recipe.output.kind === 'consumable') {
      set({
        forageMaterials: spent.materials,
        essenceYs: spent.essenceYs,
        ecus: spent.ecus,
        consumables: addConsumable(
          s.consumables,
          recipe.output.consumableId,
          recipe.output.qty
        ),
      });
      const codexHerbId =
        recipe.output.consumableId === 'sel_iroise'
          ? 'sel_iroise_consacre'
          : recipe.output.consumableId;
      get().recordCodexHerb?.(codexHerbId);
    } else {
      const prevQty = s.tacticalAlchemyStock[recipe.output.itemId] ?? 0;
      set({
        forageMaterials: spent.materials,
        essenceYs: spent.essenceYs,
        ecus: spent.ecus,
        tacticalAlchemyStock: {
          ...s.tacticalAlchemyStock,
          [recipe.output.itemId]: Math.min(
            MAX_TACTICAL_ALCHEMY_STACK,
            prevQty + recipe.output.qty
          ),
        },
      });
    }

    soundEngine.playArcaneDiscovery(false);
    get().pushToast(`Alchimie : ${recipe.title} préparé !`, 'cyan');
    return true;
  },

  orderOrCookMeal: (mealId, mode) => {
    const s = get();
    const meal = getMealById(mealId);
    if (!meal) return false;

    const effMod = getEffectivePriceMod(s, 'katell');
    let nextMaterials = s.forageMaterials;
    let nextEcus = s.ecus;

    if (mode === 'buy') {
      const price = getMealDirectPriceEcus(meal, effMod, 0);
      if (s.ecus < price) {
        get().pushToast(`Écus insuffisants (${price} Écus requis pour ${meal.name}).`, 'amber');
        return false;
      }
      nextEcus = Math.max(0, Math.floor(s.ecus) - price);
    } else {
      if (!canCookMeal(s.forageMaterials, s.ecus, meal, effMod, 0)) {
        get().pushToast('Ingrédients ou Écus insuffisants pour cuisiner ce plat.', 'amber');
        return false;
      }
      const spent = deductMealCookCosts(s.forageMaterials, s.ecus, meal, effMod, 0);
      nextMaterials = spent.materials;
      nextEcus = spent.ecus;
    }

    const nextBuff = createActiveMealBuff(meal);
    set({
      forageMaterials: nextMaterials,
      ecus: nextEcus,
      activeMealBuff: nextBuff,
      veilPressure: Math.max(0, s.veilPressure - meal.instantVeilCalm),
    });

    // Recompute maxHp with meal bonus first, then apply instant meal heal
    get().recomputeHeroStats?.();
    const updated = get();
    if (meal.instantHealPct > 0) {
      const healAmt = Math.round(updated.maxHp * meal.instantHealPct);
      set({ hp: Math.min(updated.maxHp, updated.hp + healAmt) });
    }

    soundEngine.playCookMeal();
    get().pushToast(
      `${meal.name} servi ! Buff actif (${nextBuff.remainingCombats} combats).`,
      'amber'
    );
    get().saveExpedition(false);
    return true;
  },

  restAtInn: (optionId) => {
    const s = get();
    const opt = getInnRestOptionById(optionId);
    if (!opt) return false;

    const effMod = getEffectivePriceMod(s, 'katell');
    const price = getInnRestPriceEcus(opt, effMod, 0);
    if (s.ecus < price) {
      get().pushToast(`Écus insuffisants (${price} Écus requis pour ${opt.name}).`, 'amber');
      return false;
    }

    // Bank any unbanked hold safely upon full inn rest so nothing is lost
    const hold = s.unbankedHold;
    const hasCargo = getHoldUsedSlots(hold) > 0;
    const nextEssence = hasCargo ? addEssence(s.essenceYs, hold.essenceYs) : s.essenceYs;
    const nextMaterials = hasCargo
      ? applyMaterialRewards(s.forageMaterials, hold.materials)
      : s.forageMaterials;

    const nextConsumables = opt.restocksBaseConsumables
      ? restockConsumablesToBase(s.consumables).next
      : s.consumables;
    const targetHour = computeTargetHourAfterInnRest(s.worldTimeHours, opt);
    const nextVeil = Math.max(0, s.veilPressure - opt.veilReduction);
    const nextHp = Math.min(
      s.maxHp,
      Math.max(s.hp, Math.round(s.maxHp * opt.hpRestorePct))
    );
    const nextStamina = Math.min(
      s.maxStamina,
      Math.max(s.stamina, Math.round(s.maxStamina * opt.staminaRestorePct))
    );

    sliceRuntimeCounters.veilPressureAccum = 0;
    set({
      ecus: Math.max(0, Math.floor(s.ecus) - price),
      essenceYs: nextEssence,
      forageMaterials: nextMaterials,
      unbankedHold: hasCargo
        ? createEmptyUnbankedHold(getMaxHoldSlots(s.havreUpgrades))
        : hold,
      consumables: nextConsumables,
      hp: nextHp,
      stamina: nextStamina,
      veilPressure: nextVeil,
      lanternOil: opt.refillsLanternOil ? 100 : s.lanternOil,
      activeRoastBuff: s.activeRoastBuff === 'risee_du_port' ? null : s.activeRoastBuff,
    });

    get().setWorldTimeHours(targetHour);
    soundEngine.playKatellHeal();
    const clockStr = formatWorldClock(targetHour);
    get().pushToast(
      `${opt.name} (-${price} Écus) : repos jusqu'à ${clockStr}.`,
      'cyan'
    );
    get().addLogbookEntry?.({
      id: `inn_rest_${optionId}_${Date.now()}`,
      title: `Auberge · ${opt.name}`,
      summary: `Repos payé (${price} Écus) jusqu'à ${clockStr}. Forces restaurées et Voile apaisé.`,
      category: 'exploration',
    });
    get().saveExpedition(false);
    return true;
  },

  tickMealBuffAfterCombat: () => {
    const s = get();
    if (!s.activeMealBuff) return;
    const prevName = s.activeMealBuff.name;
    const next = tickActiveMealBuffAfterCombat(s.activeMealBuff);
    set({ activeMealBuff: next });
    if (!next) {
      get().recomputeHeroStats?.();
      get().pushToast(`L'effet du repas (${prevName}) s'est dissipé.`, 'info');
    }
  },

  tickMealBuffByHours: (elapsedHours) => {
    const s = get();
    if (!s.activeMealBuff || !Number.isFinite(elapsedHours) || elapsedHours <= 0) return;
    const next = tickActiveMealBuffByHours(s.activeMealBuff, elapsedHours);
    if (next === s.activeMealBuff) return;
    set({ activeMealBuff: next });
    if (!next) {
      get().recomputeHeroStats?.();
    }
  },

  getComputedEquipmentBonuses: () => {
    const s = get();
    return computeEquipmentBonuses(
      s.equippedGear,
      s.gearForgeLevels,
      s.weaponRunes,
      s.relics
    );
  },

  openInventoryShop: (merchantId = null) =>
    set({
      inventoryShopOpen: true,
      activeMerchantId: merchantId,
      sanctuaryCraftOpen: false,
      sanctuaryCraftSource: null,
      characterSheetOpen: false,
      questJournalOpen: false,
      codexOpen: false,
      worldMapOpen: false,
      logbookOpen: false,
      bountyBoardOpen: false,
      settingsOpen: false,
    }),

  closeInventoryShop: () =>
    set({ inventoryShopOpen: false, activeMerchantId: null }),
});
