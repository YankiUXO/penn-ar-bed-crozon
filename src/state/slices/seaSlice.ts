import { addConsumable } from '../../config/consumables';
import { canAffordCosts, deductCraftCosts } from '../../config/forging';
import {
  type HiddenCoveId,
  SEA_GUARDIAN_BUOY,
  type SeaSalvageId,
  getHiddenCoveById,
  getSeaSalvageById,
} from '../../config/seaEvents';
import {
  type AnchorId,
  ZONES,
  type ZoneId,
  getAnchor,
} from '../../config/worldContract';
import { eventBus } from '../eventBus';
import {
  type SeaSlice,
  type SliceCreator,
  type VeilTier,
  getMaxBoatHull,
  getModifiedCost,
  getVeilTier,
  runtimeState,
  sliceRuntimeCounters,
} from './types';

export function getInitialSeaState() {
  return {
    veilPressure: 0,
    maxVeilTierThisCycle: 'crachin' as VeilTier,
    lanternOil: 100,
    lanternOn: true,
    boatHull: 3,
    boatBilge: 0,
    swellCombo: 0,
    boatSpeedKnots: 0,
    boatWaterPct: 0,
    boatRowFeedback: '' as '' | 'perfect' | 'good' | 'miss',
    boatSwellPhase: 0,
    unlockedSeaLanes: ['crozon_rade'] as ZoneId[],
    claimedSeaSalvageIds: [] as SeaSalvageId[],
    discoveredCoveIds: [] as HiddenCoveId[],
    seaGuardianCleared: false,
  };
}

export const createSeaSlice: SliceCreator<SeaSlice> = (set, get) => ({
  ...getInitialSeaState(),

  adjustVeilPressure: (delta) => {
    const s = get();
    let adjusted = delta;
    if (delta > 0) {
      if (s.havreUpgrades.lighthouseLit) adjusted *= 0.8;
      if (s.havreUpgrades.prowLantern) adjusted *= 0.85;
      if (s.activeRoastBuff === 'verbe_tranchant') adjusted *= 0.9;
      if (s.activeRoastBuff === 'risee_du_port') adjusted *= 1.1;
      const derivedVeilResist = s.getDerivedHeroStats?.()?.veilResistPct ?? 0;
      const mealVeilResist = s.activeMealBuff?.veilResistPct ?? 0;
      const equipVeilResist = s.getComputedEquipmentBonuses?.()?.veilResistPct ?? 0;
      const veilResistPct = Math.min(
        75,
        Math.max(0, Math.max(derivedVeilResist, mealVeilResist + equipVeilResist))
      );
      if (veilResistPct > 0) {
        adjusted *= 1 - veilResistPct / 100;
      }
    }
    const rawTotal = s.veilPressure + sliceRuntimeCounters.veilPressureAccum + adjusted;
    const clampedTotal = Math.max(0, Math.min(100, rawTotal));
    const next = Math.round(clampedTotal);
    sliceRuntimeCounters.veilPressureAccum =
      next === 0 || next === 100 ? 0 : clampedTotal - next;
    const prevTier = getVeilTier(s.veilPressure);
    const nextTier = getVeilTier(next);
    const tierOrder: Record<VeilTier, number> = { crachin: 0, grain: 1, glas: 2 };
    const maxTier =
      tierOrder[nextTier] > tierOrder[s.maxVeilTierThisCycle]
        ? nextTier
        : s.maxVeilTierThisCycle;
    if (next !== s.veilPressure || maxTier !== s.maxVeilTierThisCycle) {
      set({ veilPressure: next, maxVeilTierThisCycle: maxTier });
    }
    if (nextTier !== prevTier) {
      eventBus.emit('VEIL_TIER_CHANGED', { tier: nextTier });
      if (nextTier === 'glas') {
        get().pushToast('Le Glas englouti se lève — rentrez vite au Havre !', 'danger');
      } else if (nextTier === 'grain') {
        get().pushToast('Un Grain noir épaissit la rade.', 'amber');
      }
    }
  },

  consumeLanternOil: (amount) => {
    const s = get();
    if (!s.lanternOn || amount <= 0) return;
    const drain = s.havreUpgrades.prowLantern ? amount * 0.65 : amount;
    const next = Math.max(0, s.lanternOil - drain);
    set({ lanternOil: next, lanternOn: next > 0 ? s.lanternOn : false });
  },

  refillLanternOil: (amount = 100) =>
    set((s) => ({ lanternOil: Math.min(100, s.lanternOil + amount), lanternOn: true })),

  toggleLantern: () => {
    const s = get();
    if (!s.lanternOn && s.lanternOil <= 0) {
      get().pushToast('Votre lanterne est à sec !', 'amber');
      return;
    }
    set({ lanternOn: !s.lanternOn });
  },

  damageBoatHull: (amount = 1) => {
    const s = get();
    const next = Math.max(0, s.boatHull - Math.max(1, Math.floor(amount)));
    set({ boatHull: next });
    if (next <= 0) {
      get().triggerSoftShipwreck();
      return true;
    }
    get().pushToast(`Coque touchée ! (${next}/${getMaxBoatHull(s.havreUpgrades)})`, 'danger');
    return false;
  },

  repairBoatHull: (free = false) => {
    const s = get();
    const maxHull = getMaxBoatHull(s.havreUpgrades);
    if (s.boatHull >= maxHull && s.boatBilge <= 0) return false;
    if (!free) {
      const mod = s.npcs.corentin?.activePriceMod ?? 1.0;
      const cost = getModifiedCost(1, {}, mod);
      if (!canAffordCosts(s.forageMaterials, s.essenceYs, cost)) {
        get().pushToast(`Réparation : ${cost.essenceYs} Essence d'Ys requise.`, 'amber');
        return false;
      }
      const next = deductCraftCosts(s.forageMaterials, s.essenceYs, cost);
      set({ forageMaterials: next.materials, essenceYs: next.essenceYs });
    }
    runtimeState.boat.waterLevel = 0;
    set({ boatHull: maxHull, boatBilge: 0, boatWaterPct: 0 });
    get().pushToast('Coque calfatée à neuf !', 'cyan');
    return true;
  },

  setBoatMetrics: (patch) =>
    set((s) => ({
      boatBilge:
        patch.bilge !== undefined ? Math.max(0, Math.min(100, patch.bilge)) : s.boatBilge,
      boatWaterPct:
        patch.bilge !== undefined
          ? Math.max(0, Math.min(100, Math.round(patch.bilge)))
          : s.boatWaterPct,
      swellCombo:
        patch.swellCombo !== undefined
          ? Math.max(0, Math.min(3, patch.swellCombo))
          : s.swellCombo,
      boatSpeedKnots: patch.speedKnots ?? s.boatSpeedKnots,
      boatRowFeedback: patch.rowFeedback ?? s.boatRowFeedback,
      boatSwellPhase: patch.swellPhase ?? s.boatSwellPhase,
    })),

  claimSeaSalvage: (salvageId) => {
    const s = get();
    if (s.claimedSeaSalvageIds.includes(salvageId)) return false;
    const node = getSeaSalvageById(salvageId);
    if (!node) return false;
    get().addToUnbankedHold({ essenceYs: node.essenceYs, materials: node.materialRewards });
    if (node.consumableReward) {
      set({ consumables: addConsumable(s.consumables, node.consumableReward, 1) });
    }
    set({ claimedSeaSalvageIds: [...s.claimedSeaSalvageIds, salvageId] });
    get().grantXp(node.xpReward, node.title);
    const ecusPayout = 20 + node.essenceYs * 10;
    get().addEcus?.(ecusPayout, node.title);
    get().recordCodexHerb?.('essence_ys');
    get().adjustVeilPressure(6);

    if (salvageId === 'salvage_cove_drift') {
      get().advanceQuestStep?.('class_passeur_ecume_ch1', 'pe_salvage_buoy', 1);
      get().advanceQuestStep?.('side_cale_corentin', 'cc_salvage_rade', 1);
    } else if (salvageId === 'salvage_east_approach') {
      get().advanceQuestStep?.('side_cale_corentin', 'cc_salvage_rade', 1);
    } else if (salvageId === 'wreck_iroise' || salvageId === 'salvage_fog_chest') {
      get().advanceQuestStep?.('faction_ligue_contrebande', 'fl_salvage_wrecks', 1);
    } else if (salvageId === 'salvage_pen_hir_abyss') {
      get().advanceQuestStep?.('side_epave_tas_pois', 'etp_salvage_abyss', 1);
    }

    get().pushToast(
      `Épave récupérée : ${node.title} (+${node.essenceYs} Essence en cale, +${ecusPayout} Écus)`,
      'cyan'
    );
    return true;
  },

  discoverHiddenCove: (coveId) => {
    const s = get();
    if (s.discoveredCoveIds.includes(coveId)) return false;
    const cove = getHiddenCoveById(coveId);
    if (!cove) return false;
    get().addToUnbankedHold({ essenceYs: cove.essenceYs, materials: cove.materialRewards });
    set({ discoveredCoveIds: [...s.discoveredCoveIds, coveId] });
    get().grantXp(cove.xpReward, cove.title);
    get().addEcus?.(35, cove.title);
    get().recordCodexLore?.('place_rade_crozon');
    get().pushToast(`Crique secrète découverte : ${cove.title} (+35 Écus) !`, 'amber');
    return true;
  },

  triggerSeaGuardianBattle: () => {
    get().startBattle('sea_guardian', 'sea_guardian');
    get().pushToast(SEA_GUARDIAN_BUOY.encounterTitle, 'danger');
  },

  boardBoat: () => {
    const z = get().zoneId;
    set({ mode: 'EXPLORATION_BOAT', activeNpcId: null, interactPrompt: null });
    eventBus.emit('BOAT_BOARDED', undefined);
    get().pushToast(`Barque à flot — cap sur ${ZONES[z]?.title ?? 'la rade'}.`, 'cyan');
  },

  dockBoat: (pier) => {
    const z = get().zoneId;
    const fallbackPier: AnchorId = z === 'pen_hir' ? 'pier_pen_hir' : 'pier_ker_ys';
    const targetAnchor = getAnchor(z, pier as AnchorId) ?? getAnchor(z, fallbackPier);
    if (targetAnchor) {
      runtimeState.player.x = targetAnchor.x;
      runtimeState.player.z = targetAnchor.z;
      runtimeState.player.vx = 0;
      runtimeState.player.vz = 0;
      runtimeState.lastSavedPlayerPos = { x: targetAnchor.x, z: targetAnchor.z };
    }
    set({ mode: 'EXPLORATION_FOOT', interactPrompt: null });
    eventBus.emit('BOAT_DOCKED', { pier });
    if (pier === 'pier_ker_ys') {
      get().bankExpeditionHaul();
    } else if (pier === 'pier_chapel') {
      get().advanceQuestStep?.('side_autel_sainte_marine', 'sm_land_chapel', 1);
    } else if (pier === 'pier_pen_hir') {
      get().advanceQuestStep?.('bounty_pen_hir', 'bph_reach_pen_hir', 1);
    }
  },
});
