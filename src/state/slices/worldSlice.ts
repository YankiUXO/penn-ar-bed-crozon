import {
  DAY_CYCLE_REAL_SECONDS,
  DEFAULT_START_HOUR,
  type WeatherId,
  normalizeHours,
  pickNextWeather,
} from '../../config/atmosphere';
import { BOUNTIES_CATALOG, type BountyId } from '../../config/bounties';
import { addConsumable } from '../../config/consumables';
import { FORAGE_MATERIAL_IDS } from '../../config/foraging';
import { NPC_PROFILES } from '../../config/npcProfiles';
import { XP_REWARDS } from '../../config/progression';
import {
  type AnchorId,
  type EncounterSiteId,
  FAST_TRAVEL_POINTS,
  type FastTravelId,
  LORE_STELES,
  type LoreSteleId,
  type PlateId,
  WORLD_REGIONS,
  type WorldRegionId,
  ZONES,
  type ZoneId,
  getAnchor,
} from '../../config/worldContract';
import {
  getWorldSecretById,
  getWorldSecretEssenceReward,
} from '../../config/worldSecrets';
import { eventBus } from '../eventBus';
import {
  type GameMode,
  type SliceCreator,
  type WorldSlice,
  getVeilTier,
  runtimeState,
  sliceRuntimeCounters,
} from './types';

let regionBannerSeq = 0;

export function getInitialWorldState() {
  return {
    mode: 'EXPLORATION_FOOT' as GameMode,
    zoneId: 'crozon_rade' as ZoneId,
    activePlateId: null as PlateId | null,
    returnModeAfterScene: 'EXPLORATION_FOOT' as 'EXPLORATION_FOOT' | 'EXPLORATION_BOAT',
    playTimeSec: 0,
    menhirActivated: false,
    banishedWraiths: false,
    skirmishDolmenCleared: false,
    bossDefeated: false,
    activeWraithCount: 0,
    breachCleared: false,
    barrowCleared: false,
    penHirCleared: false,
    yeunElezCleared: false,
    rochRuzCleared: false,
    braspartsBellRung: false,
    trueEndingArmed: false,
    worldTimeHours: DEFAULT_START_HOUR,
    weatherId: 'crachin' as WeatherId,
    targetWeatherId: 'crachin' as WeatherId,
    weatherBlend: 1,
    weatherTimer: 90,
    weatherOverride: 'auto' as WeatherId | 'auto',
    timeScale: 1 as 0 | 1 | 4,
    lightningFlash: 0,
    readSteles: [] as LoreSteleId[],
    discoveredRegions: ['hamlet'] as WorldRegionId[],
    discoveredFastTravel: ['ker_ys_quay', 'tavern_door'] as FastTravelId[],
    purifiedWaysides: [] as EncounterSiteId[],
    unlockedSecretIds: [] as string[],
    revealedSecretIds: [] as string[],
    standingStoneProgress: {} as Record<string, number[]>,
    lastOverworldSpellAt: 0,
    overworldSpellCooldown: 2500,
    activeRegionBanner: null as WorldSlice['activeRegionBanner'],
  };
}

export const createWorldSlice: SliceCreator<WorldSlice> = (set, get) => ({
  ...getInitialWorldState(),

  setMode: (mode) => set({ mode }),

  enterScenePlate: (plateId) => {
    const s = get();
    const returnMode =
      s.mode === 'EXPLORATION_BOAT' || s.mode === 'EXPLORATION_FOOT'
        ? s.mode
        : s.returnModeAfterScene;
    runtimeState.activePlateId = plateId;
    set({
      activePlateId: plateId,
      returnModeAfterScene: returnMode,
      mode: 'SCENE_25D',
      interactPrompt: null,
    });
    eventBus.emit('SCENE_PLATE_ENTERED', { plateId });
  },

  exitScenePlate: () => {
    const returnMode = get().returnModeAfterScene;
    runtimeState.activePlateId = null;
    set({
      activePlateId: null,
      activeNpcId: null,
      mode: returnMode,
    });
  },

  triggerOverworldSpell: () => {
    const s = get();
    const now = Date.now();
    if (now - s.lastOverworldSpellAt < s.overworldSpellCooldown) {
      return { triggered: false, revealedSecretIds: [], shatteredSecretIds: [] };
    }
    runtimeState.overworldSpellPulseTimer = 1.0;
    runtimeState.overworldSpellPulseX = runtimeState.player.x;
    runtimeState.overworldSpellPulseZ = runtimeState.player.z;
    runtimeState.overworldSpellKind =
      s.classId === 'ombrier-yeun'
        ? 'ronces'
        : s.classId === 'garde-menhir'
          ? 'granit'
          : s.classId === 'passeur-ecume'
            ? 'brume'
            : 'chant';
    set({ lastOverworldSpellAt: now });
    if (s.classId === 'barde-tisseur') {
      get().adjustVeilPressure(-12);
      get().pushToast("Accord d'Apaisement : le Voile reflue (-12).", 'cyan');
    }
    eventBus.emit('SPELL_CAST', {
      classId: s.classId,
      x: runtimeState.player.x,
      y: 0,
      z: runtimeState.player.z,
    });
    return { triggered: true, revealedSecretIds: [], shatteredSecretIds: [] };
  },

  unlockWorldSecret: (secretId) => {
    const s = get();
    if (s.unlockedSecretIds.includes(secretId)) return false;
    const secret = getWorldSecretById(secretId);
    if (!secret) return false;
    const essence = getWorldSecretEssenceReward(secret, s.classId);
    get().addToUnbankedHold({ essenceYs: essence, materials: secret.materialRewards });
    set({
      unlockedSecretIds: [...s.unlockedSecretIds, secretId],
      revealedSecretIds: s.revealedSecretIds.includes(secretId)
        ? s.revealedSecretIds
        : [...s.revealedSecretIds, secretId],
      consumables: secret.consumableReward
        ? addConsumable(s.consumables, secret.consumableReward, 1)
        : s.consumables,
    });
    get().grantXp(secret.xpReward, secret.title);
    get().pushToast(
      `Secret révélé : ${secret.title} (+${essence} Essence${secret.favoredClassId === s.classId ? ' · Bonus classe !' : ''})`,
      'amber'
    );
    return true;
  },

  attuneStandingStone: (secretId, stoneIndex) => {
    const s = get();
    if (s.unlockedSecretIds.includes(secretId)) return 'already_unlocked';
    const secret = getWorldSecretById(secretId);
    if (!secret || secret.kind !== 'standing_stones') return 'reset';
    const progress = s.standingStoneProgress[secretId] ?? [];
    const expected = secret.attuneOrder[progress.length];
    if (stoneIndex !== expected) {
      set({ standingStoneProgress: { ...s.standingStoneProgress, [secretId]: [] } });
      return 'reset';
    }
    const next = [...progress, stoneIndex];
    if (next.length >= secret.attuneOrder.length) {
      set({ standingStoneProgress: { ...s.standingStoneProgress, [secretId]: next } });
      get().unlockWorldSecret(secretId);
      return 'completed';
    }
    set({ standingStoneProgress: { ...s.standingStoneProgress, [secretId]: next } });
    return 'progress';
  },

  completeMenhirRitual: (perfectCount) => {
    sliceRuntimeCounters.veilPressureAccum = 0;
    const prevTier = getVeilTier(get().veilPressure);
    const nextVeil = Math.max(75, get().veilPressure);
    set({
      menhirActivated: true,
      veilPressure: nextVeil,
      maxVeilTierThisCycle: 'glas',
    });
    if (prevTier !== 'glas') {
      eventBus.emit('VEIL_TIER_CHANGED', { tier: 'glas' });
    }
    eventBus.emit('RUNE_ACTIVATED', { classId: get().classId, perfectCount });
    get().grantXp(40 + perfectCount * 15, 'Rituel du Menhir');
    get().exitScenePlate();
    get().pushToast('Le Grand Menhir s’éveille — le Glas englouti déchire la rade !', 'danger');
  },

  completePenHirSeal: () => {
    const s = get();
    const wasCleared = s.penHirCleared;
    const nextClaimed = s.xpClaimedBounties.includes('bounty_pen_hir')
      ? s.xpClaimedBounties
      : [...s.xpClaimedBounties, 'bounty_pen_hir' as BountyId];
    const nextLanes = s.unlockedSeaLanes.includes('yeun_elez')
      ? s.unlockedSeaLanes
      : [...s.unlockedSeaLanes, 'yeun_elez' as ZoneId];

    set({
      penHirCleared: true,
      xpClaimedBounties: nextClaimed,
      unlockedSeaLanes: nextLanes,
    });

    if (!s.relics.includes('ecaille_pen_hir')) {
      get().grantRelic('ecaille_pen_hir');
    }
    if (!s.xpClaimedBounties.includes('bounty_pen_hir')) {
      get().grantXp(XP_REWARDS.shrinePenHir, BOUNTIES_CATALOG.bounty_pen_hir.title);
    }
    if (!wasCleared) {
      get().addLogbookEntry({
        id: 'seal_pen_hir_cleared',
        title: 'Sceau de Pen-Hir brisé',
        summary:
          "Les sentinelles des Tas de Pois sont tombées. L'Écaille de Pen-Hir rejoint vos reliques et la route du Marais du Yeun Elez apparaît sur le portulan (zone post-slice).",
        category: 'combat',
      });
      eventBus.emit('WAYSIDE_PURIFIED', {
        siteId: 'pen_hir_seal',
        name: "Sceau de l'Iroise · Pen-Hir",
      });
      get().pushToast(
        "Sceau de Pen-Hir brisé ! Écaille de Pen-Hir obtenue · Yeun Elez inscrit sur le portulan.",
        'amber'
      );
    }
    get().saveExpedition(false);
  },

  markSteleRead: (id) => {
    const s = get();
    if (s.readSteles.includes(id)) return;
    const stele = LORE_STELES.find((st) => st.id === id);
    const nextNpcs = { ...s.npcs };
    if (stele?.revealsWeakSpot) {
      const { npcId, weakSpotId } = stele.revealsWeakSpot;
      const target = { ...nextNpcs[npcId] };
      if (!target.knownWeakSpots.includes(weakSpotId)) {
        target.knownWeakSpots = [...target.knownWeakSpots, weakSpotId];
        nextNpcs[npcId] = target;
        get().pushToast(`Faille révélée sur ${NPC_PROFILES[npcId].shortName} !`, 'amber');
      }
    }
    set({ readSteles: [...s.readSteles, id], npcs: nextNpcs });
    if (stele) {
      get().grantXp(stele.xpReward, stele.title);
      eventBus.emit('LORE_STELE_READ', { steleId: id, title: stele.title });
    }
  },

  discoverRegion: (id) => {
    const s = get();
    if (s.discoveredRegions.includes(id)) return;
    const r = WORLD_REGIONS[id];
    set({
      discoveredRegions: [...s.discoveredRegions, id],
      activeRegionBanner: {
        id,
        title: r.title,
        subtitle: r.subtitle,
        seq: ++regionBannerSeq,
      },
    });
    eventBus.emit('REGION_DISCOVERED', { regionId: id, title: r.title, subtitle: r.subtitle });
  },

  discoverFastTravel: (id) =>
    set((s) =>
      s.discoveredFastTravel.includes(id)
        ? s
        : { discoveredFastTravel: [...s.discoveredFastTravel, id] }
    ),

  travelToZone: (targetZoneId, anchorId) => {
    const s = get();
    const zone = ZONES[targetZoneId];
    if (!zone || !zone.playable) {
      get().pushToast('Passe maritime post-slice encore verrouillée.', 'amber');
      return false;
    }
    const seaLaneOpen =
      targetZoneId === 'crozon_rade' || s.unlockedSeaLanes.includes(targetZoneId);
    if (!seaLaneOpen) {
      get().pushToast(
        `Brisez le Sonneur Englouti d'Ys et rentrez banquer au Havre pour ouvrir ${zone.title}.`,
        'amber'
      );
      return false;
    }

    const hold = s.unbankedHold;
    const hasUnbankedCargo =
      hold.essenceYs > 0 ||
      hold.trophies.length > 0 ||
      FORAGE_MATERIAL_IDS.some((id) => (hold.materials[id] ?? 0) > 0);
    if (targetZoneId === 'crozon_rade' && hasUnbankedCargo) {
      get().bankExpeditionHaul();
    }

    const defaultPlayerAnchorId: AnchorId =
      targetZoneId === 'pen_hir' ? 'spawn_pen_hir' : 'spawn_ker_ys';
    const defaultBoatAnchorId: AnchorId =
      targetZoneId === 'pen_hir' ? 'boat_start_pen_hir' : 'boat_start';
    const resolvedPlayerAnchor =
      (anchorId ? getAnchor(targetZoneId, anchorId) : undefined) ??
      getAnchor(targetZoneId, defaultPlayerAnchorId) ??
      (targetZoneId === 'pen_hir'
        ? { id: 'spawn_pen_hir' as AnchorId, x: 122, z: 122, facing: -0.65 }
        : { id: 'spawn_ker_ys' as AnchorId, x: 34, z: 122, facing: 0.45 });
    const resolvedBoatAnchor =
      getAnchor(targetZoneId, defaultBoatAnchorId) ??
      (targetZoneId === 'pen_hir'
        ? { id: 'boat_start_pen_hir' as AnchorId, x: 102, z: 120, facing: -1.6 }
        : { id: 'boat_start' as AnchorId, x: 70, z: 116, facing: -0.7 });

    const arriveInBoat =
      anchorId === 'boat_start_pen_hir' || anchorId === 'boat_start';

    runtimeState.zoneId = targetZoneId;
    runtimeState.activePlateId = null;
    runtimeState.player.x = resolvedPlayerAnchor.x;
    runtimeState.player.z = resolvedPlayerAnchor.z;
    runtimeState.player.y = 0;
    runtimeState.player.vx = 0;
    runtimeState.player.vz = 0;
    runtimeState.player.facing = resolvedPlayerAnchor.facing ?? 0;
    runtimeState.player.yaw = resolvedPlayerAnchor.facing ?? 0;
    runtimeState.boat.x = resolvedBoatAnchor.x;
    runtimeState.boat.z = resolvedBoatAnchor.z;
    runtimeState.boat.vx = 0;
    runtimeState.boat.vz = 0;
    runtimeState.boat.facing = resolvedBoatAnchor.facing ?? 0;
    runtimeState.boat.yaw = resolvedBoatAnchor.facing ?? 0;
    runtimeState.lastSavedPlayerPos = {
      x: resolvedPlayerAnchor.x,
      z: resolvedPlayerAnchor.z,
    };

    set({
      zoneId: targetZoneId,
      mode: arriveInBoat ? 'EXPLORATION_BOAT' : 'EXPLORATION_FOOT',
      activePlateId: null,
      activeNpcId: null,
      interactPrompt: null,
      worldMapOpen: false,
    });

    if (targetZoneId === 'pen_hir') {
      get().discoverRegion('pen_hir');
      get().discoverFastTravel('pen_hir_landing');
    } else if (targetZoneId === 'crozon_rade') {
      get().discoverRegion('hamlet');
    }
    get().pushToast(`Traversée vers ${zone.title}.`, 'cyan');
    get().saveExpedition(false);
    return true;
  },

  fastTravelTo: (id) => {
    const pt = FAST_TRAVEL_POINTS.find((p) => p.id === id);
    if (!pt || !pt.playableInSlice) {
      get().pushToast('Passe maritime post-slice encore verrouillée.', 'amber');
      return;
    }
    if (pt.zoneId !== get().zoneId) {
      const ok = get().travelToZone(pt.zoneId);
      if (!ok) return;
    }
    runtimeState.player.x = pt.x;
    runtimeState.player.z = pt.z;
    runtimeState.player.vx = 0;
    runtimeState.player.vz = 0;
    runtimeState.zoneId = pt.zoneId;
    runtimeState.activePlateId = null;
    runtimeState.lastSavedPlayerPos = { x: pt.x, z: pt.z };
    set({
      zoneId: pt.zoneId,
      mode: 'EXPLORATION_FOOT',
      activePlateId: null,
      activeNpcId: null,
      interactPrompt: null,
      worldMapOpen: false,
    });
    eventBus.emit('FAST_TRAVEL', { id, title: pt.title });
    get().saveExpedition(false);
  },

  tickAtmosphere: (dt, zoneId) => {
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(0.25, dt)) : 0;
    const rt = runtimeState.atmosphere;
    let thunderJustTriggered = false;

    if (safeDt > 0) {
      sliceRuntimeCounters.playTimeAccumSec += safeDt;

      if (rt.timeScale > 0) {
        rt.worldTimeHours = normalizeHours(
          rt.worldTimeHours + (safeDt * rt.timeScale * 24) / DAY_CYCLE_REAL_SECONDS
        );
      }

      if (rt.weatherOverride === 'auto') {
        if (rt.weatherBlend < 1) {
          rt.weatherBlend = Math.min(1, rt.weatherBlend + safeDt / 14);
          if (rt.weatherBlend >= 1) {
            rt.weatherId = rt.targetWeatherId;
          }
        } else if (rt.timeScale > 0) {
          const timerRate = rt.timeScale === 4 ? 2.0 : 1.0;
          rt.weatherTimer -= safeDt * timerRate;
          if (rt.weatherTimer <= 0) {
            const nextWeather = pickNextWeather(
              zoneId,
              get().veilPressure,
              rt.targetWeatherId
            );
            rt.weatherId = rt.targetWeatherId;
            rt.targetWeatherId = nextWeather;
            rt.weatherBlend = 0;
            rt.weatherTimer = 65 + Math.random() * 55;
          }
        }
      } else if (rt.targetWeatherId !== rt.weatherOverride || rt.weatherBlend < 1) {
        rt.weatherId = rt.weatherOverride;
        rt.targetWeatherId = rt.weatherOverride;
        rt.weatherBlend = 1;
      }

      if (rt.lightningFlash > 0) {
        const decaySpeed = rt.lightningFlash > 0.5 ? 4.2 : 2.6;
        rt.lightningFlash = Math.max(0, rt.lightningFlash - safeDt * decaySpeed);
      }

      const activeWeather: WeatherId =
        rt.weatherOverride !== 'auto'
          ? rt.weatherOverride
          : rt.weatherBlend >= 0.5
            ? rt.targetWeatherId
            : rt.weatherId;
      if (activeWeather === 'grain' && rt.timeScale > 0) {
        rt.lightningCooldown -= safeDt;
        if (rt.lightningCooldown <= 0) {
          rt.lightningFlash = 1.0;
          rt.lightningCooldown = 10 + Math.random() * 12;
          thunderJustTriggered = true;
        }
      } else {
        rt.lightningCooldown = Math.max(rt.lightningCooldown, 4);
      }
    }

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const currentMinute = Math.floor(rt.worldTimeHours * 60 + 1e-6);
    const st = get();
    const wholePlaySec = Math.floor(sliceRuntimeCounters.playTimeAccumSec);
    const weatherChanged =
      st.weatherId !== rt.weatherId ||
      st.targetWeatherId !== rt.targetWeatherId ||
      st.weatherOverride !== rt.weatherOverride;

    if (
      weatherChanged ||
      currentMinute !== sliceRuntimeCounters.lastSyncedMinute ||
      wholePlaySec >= 5 ||
      nowMs - sliceRuntimeCounters.lastAtmosphereSyncMs >= 500
    ) {
      if (
        weatherChanged ||
        currentMinute !== sliceRuntimeCounters.lastSyncedMinute ||
        wholePlaySec >= 5 ||
        Math.abs(st.weatherBlend - rt.weatherBlend) >= 0.05 ||
        Math.abs(st.worldTimeHours - rt.worldTimeHours) >= 1 / 60
      ) {
        sliceRuntimeCounters.lastSyncedMinute = currentMinute;
        sliceRuntimeCounters.lastAtmosphereSyncMs = nowMs;
        if (wholePlaySec > 0) {
          sliceRuntimeCounters.playTimeAccumSec -= wholePlaySec;
        }
        set({
          worldTimeHours: rt.worldTimeHours,
          weatherId: rt.weatherId,
          targetWeatherId: rt.targetWeatherId,
          weatherBlend: rt.weatherBlend,
          weatherTimer: rt.weatherTimer,
          weatherOverride: rt.weatherOverride,
          lightningFlash: rt.lightningFlash,
          playTimeSec: wholePlaySec > 0 ? st.playTimeSec + wholePlaySec : st.playTimeSec,
        });
      }
    }

    return { thunderJustTriggered };
  },

  setWorldTimeHours: (h) => {
    const norm = normalizeHours(h);
    runtimeState.atmosphere.worldTimeHours = norm;
    sliceRuntimeCounters.lastSyncedMinute = Math.floor(norm * 60 + 1e-6);
    sliceRuntimeCounters.lastAtmosphereSyncMs =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    set({ worldTimeHours: norm });
  },

  advanceTimeToPhase: (phase) => {
    const targetHours = phase === 'aube' ? 6.5 : 19.25;
    get().setWorldTimeHours(targetHours);
  },

  setWeatherOverride: (w) => {
    const rt = runtimeState.atmosphere;
    rt.weatherOverride = w;
    if (w !== 'auto') {
      rt.weatherId = w;
      rt.targetWeatherId = w;
      rt.weatherBlend = 1;
      rt.lightningFlash = 0;
      rt.lightningCooldown = w === 'grain' ? 6 + Math.random() * 6 : 12;
      set({
        weatherOverride: w,
        weatherId: w,
        targetWeatherId: w,
        weatherBlend: 1,
        lightningFlash: 0,
      });
    } else {
      rt.weatherTimer = Math.min(rt.weatherTimer, 45);
      set({ weatherOverride: 'auto' });
    }
    sliceRuntimeCounters.lastAtmosphereSyncMs =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
  },

  setTimeScale: (s) => {
    runtimeState.atmosphere.timeScale = s;
    set({ timeScale: s });
  },
});
