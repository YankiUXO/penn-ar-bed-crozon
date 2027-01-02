import {
  CONSUMABLES_CATALOG,
  addConsumable,
  createBaseConsumables,
  restockConsumablesToBase,
} from '../../config/consumables';
import {
  FORAGE_MATERIALS,
  FORAGE_MATERIAL_IDS,
  createEmptyMaterialInventory,
  getForageNodeById,
} from '../../config/foraging';
import {
  MAX_WEAPON_UPGRADE_TIER,
  canAffordCosts,
  deductCraftCosts,
  getBrewRecipeById,
  getClassWeaponTitle,
  getNextWeaponUpgradeTier,
} from '../../config/forging';
import type { ExpeditionSummarySnapshot } from '../../config/npcProfiles';
import type { ZoneId } from '../../config/worldContract';
import { eventBus } from '../eventBus';
import {
  type EconomySlice,
  HAVRE_UPGRADE_DEFS,
  type HavreUpgradesState,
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

export function getInitialEconomyState() {
  return {
    consumables: createBaseConsumables(),
    forageMaterials: createEmptyMaterialInventory(),
    essenceYs: 0,
    ecus: 0,
    harvestedForageIds: [] as string[],
    unbankedHold: createEmptyUnbankedHold(6),
    havreUpgrades: createInitialHavreUpgrades(),
    expeditionCycle: 0,
    lastExpeditionSummary: null as ExpeditionSummarySnapshot | null,
    sanctuaryCraftOpen: false,
    sanctuaryCraftSource: null as 'katell' | 'tavern' | 'ronan' | null,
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
      `Naufrage sur la grève ! -${essenceLost} Essence et moitié de la cale perdus. XP, reliques et cartes conservés.`,
      'danger'
    );
    get().saveExpedition(false);
    return summary;
  },

  getHavreUpgradeCost: (id) => {
    const def = HAVRE_UPGRADE_DEFS[id];
    const mod = get().npcs[def.discountNpcId]?.activePriceMod ?? 1.0;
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
    get().pushToast(
      `+${node.yieldQty} ${FORAGE_MATERIALS[node.materialId].shortLabel} en cale.`,
      'cyan'
    );
    return true;
  },

  openSanctuaryCraft: (source) =>
    set({ sanctuaryCraftOpen: true, sanctuaryCraftSource: source }),

  closeSanctuaryCraft: () =>
    set({ sanctuaryCraftOpen: false, sanctuaryCraftSource: null }),

  brewConsumable: (recipeId) => {
    const s = get();
    const recipe = getBrewRecipeById(recipeId);
    if (!recipe) return false;
    const mod = s.npcs.katell?.activePriceMod ?? 1.0;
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
    get().pushToast(`${recipe.title} brassé !`, 'cyan');
    return true;
  },

  forgeWeaponUpgrade: () => {
    const s = get();
    const nextDef = getNextWeaponUpgradeTier(s.weaponUpgradeTier);
    if (!nextDef || s.weaponUpgradeTier >= MAX_WEAPON_UPGRADE_TIER) return false;
    const mod = s.npcs.erwan?.activePriceMod ?? 1.0;
    const cost = getModifiedCost(nextDef.costs.essenceYs, nextDef.costs.materials, mod);
    if (!canAffordCosts(s.forageMaterials, s.essenceYs, cost)) {
      get().pushToast('Matériaux ou Essence insuffisants pour forger.', 'amber');
      return false;
    }
    const spent = deductCraftCosts(s.forageMaterials, s.essenceYs, cost);
    set({
      forageMaterials: spent.materials,
      essenceYs: spent.essenceYs,
      weaponUpgradeTier: nextDef.tier,
    });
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
});
