import {
  isCombatAccessibilityMode,
  loadCombatAccessibilityMode,
  saveCombatAccessibilityMode,
} from '../../config/combatAccessibility';
import {
  type CombatDomainId,
  ENEMY_DOMAIN_PROFILES,
} from '../../config/combatDomains';
import { LANTERN_HEAL_MAX_CHARGES } from '../../config/consumables';
import {
  FORAGE_MATERIAL_IDS,
  createEmptyMaterialInventory,
} from '../../config/foraging';
import {
  getDefaultPostureForClass,
  getPosturesForClass,
} from '../../config/postures';
import { XP_REWARDS } from '../../config/progression';
import {
  type ShipActionId,
  createInitialShipCooldowns,
  isDeckJoustEligible,
} from '../../config/shipActions';
import {
  type EncounterSiteId,
  type EnemyArchetypeId,
  type PlateId,
  getEncounterSiteById,
} from '../../config/worldContract';
import { eventBus } from '../eventBus';
import {
  type BattleEncounterKind,
  type BattleEnemyIntentKind,
  type BattleEnemyState,
  type BattleSlice,
  type HavreUpgradesState,
  type SliceCreator,
  createIdleBattleCinematic,
  createInitialBattleState,
  runtimeState,
} from './types';

// ============================================================================
// PHASE 3 EXTENSION HOOK — VERBAL JOUST ON SHIP DECK (`joute_pont`)
// Phase 3 can register a handler here without editing battleSlice.ts.
// Returning `true` signals the handler took over resolution; `false` (or no
// handler) lets battleController apply the Phase 1 morale-break fallback.
// ============================================================================

export interface DeckJoustRequestContext {
  encounterKind: BattleEncounterKind;
  waysideSiteId: EncounterSiteId | null;
  enemyNames: string[];
  enemies: ReadonlyArray<BattleEnemyState>;
}

export type DeckJoustHandler = (context: DeckJoustRequestContext) => boolean;

let activeDeckJoustHandler: DeckJoustHandler | null = null;

export function registerDeckJoustHandler(handler: DeckJoustHandler | null): void {
  activeDeckJoustHandler = handler;
}

export function getDeckJoustHandler(): DeckJoustHandler | null {
  return activeDeckJoustHandler;
}

function computeSeaBoatTier(
  havreUpgrades: HavreUpgradesState
): 'barque' | 'chaloupe' | 'cotre' {
  if (
    havreUpgrades.oakHull &&
    havreUpgrades.prowLantern &&
    havreUpgrades.stormOars
  ) {
    return 'cotre';
  }
  if (havreUpgrades.oakHull || havreUpgrades.stormOars) {
    return 'chaloupe';
  }
  return 'barque';
}

function buildEnemyFromArchetype(
  archetypeId: EnemyArchetypeId,
  slotIndex: number,
  prefix: string,
  tierBonus = 0,
  isBoss = false
): BattleEnemyState {
  const domainProfile = ENEMY_DOMAIN_PROFILES[archetypeId];
  const base = {
    id: `${prefix}-${slotIndex}`,
    breakGauge: 0,
    broken: false,
    markedByVeil: false,
    hitFlash: 0,
    slotIndex,
    alive: true,
    isBoss,
    archetypeId,
    intentKind: 'attack' as BattleEnemyIntentKind,
    shieldHp: 0,
    bolsteredTurns: 0,
    guardingAllyId: null as string | null,
    guardedById: null as string | null,
    synergyCooldown: 0,
    statuses: [],
    discoveredWeaknesses: [] as CombatDomainId[],
    primaryDomain: domainProfile?.primaryDomain ?? 'voile',
    chargingSpellTurns: 0,
    chargingSpellName: null as string | null,
    interruptible: false,
  };

  if (archetypeId === 'boss_sonneur_ys') {
    const maxHp = 240;
    return {
      ...base,
      name: "Le Sonneur Englouti d'Ys",
      hp: maxHp,
      maxHp,
      maxBreak: 120,
      intentName: "Glas d'Airain",
      intentBeats: 2,
      damagePerBeat: 18,
      isBoss: true,
      armorKind: 'voile_airain',
      armorActive: true,
    };
  }
  if (archetypeId === 'garde_cairn') {
    const maxHp = 96 + tierBonus;
    return {
      ...base,
      name: 'Garde-Cairn',
      hp: maxHp,
      maxHp,
      maxBreak: 86,
      intentName: 'Heurt de Granit',
      intentBeats: 1,
      damagePerBeat: 14,
      armorKind: 'carapace_quartz',
      armorActive: true,
    };
  }
  if (archetypeId === 'hurleur_voile') {
    const maxHp = 74 + tierBonus;
    return {
      ...base,
      name: 'Hurleur du Voile',
      hp: maxHp,
      maxHp,
      maxBreak: 70,
      intentName: 'Crissement du Voile',
      intentBeats: 2,
      damagePerBeat: 11,
      armorKind: null,
      armorActive: false,
    };
  }
  if (archetypeId === 'lame_brume') {
    const maxHp = 68 + tierBonus;
    return {
      ...base,
      name: 'Lame-Brume',
      hp: maxHp,
      maxHp,
      maxBreak: 64,
      intentName: 'Entaille de Brume',
      intentBeats: 2,
      damagePerBeat: 12,
      armorKind: null,
      armorActive: false,
    };
  }
  const maxHp = (archetypeId === 'ombre_ys' ? 72 : 82) + tierBonus;
  return {
    ...base,
    name: archetypeId === 'ombre_ys' ? "Ombre d'Ys" : 'Spectre du Voile',
    hp: maxHp,
    maxHp,
    maxBreak: 72,
    intentName: 'Griffe du Voile',
    intentBeats: 1,
    damagePerBeat: 12,
    armorKind: null,
    armorActive: false,
  };
}

function prelinkCairnGuards(enemies: BattleEnemyState[]): void {
  if (enemies.length < 2) return;
  for (const cairn of enemies) {
    if (!cairn.alive || cairn.archetypeId !== 'garde_cairn') continue;
    const ward = enemies.find((a) => a.alive && a.id !== cairn.id && a.guardedById === null);
    if (ward) {
      cairn.guardingAllyId = ward.id;
      ward.guardedById = cairn.id;
    }
  }
}

export function getInitialBattleSliceState() {
  return {
    battle: createInitialBattleState(),
  };
}

export const createBattleSlice: SliceCreator<BattleSlice> = (set, get) => ({
  ...getInitialBattleSliceState(),

  startBattle: (arg, waysideSiteId) => {
    const s = get();
    const kind: BattleEncounterKind =
      typeof arg === 'boolean' ? (arg ? 'boss' : 'skirmish_dolmen') : arg;
    const site = waysideSiteId ? getEncounterSiteById(waysideSiteId) : getEncounterSiteById(kind);
    const isBoss = kind === 'boss' || site?.tier === 'boss';
    const plateId: Extract<PlateId, 'dolmen_combat' | 'sea_battle' | 'pen_hir_combat'> =
      kind === 'sea_guardian' || site?.plateId === 'sea_battle'
        ? 'sea_battle'
        : site?.plateId === 'pen_hir_combat'
          ? 'pen_hir_combat'
          : 'dolmen_combat';

    const archetypes: ReadonlyArray<EnemyArchetypeId> = isBoss
      ? ['boss_sonneur_ys']
      : site
        ? site.enemies
        : ['garde_cairn', 'hurleur_voile'];

    const enemies = archetypes.map((arch, idx) =>
      buildEnemyFromArchetype(arch, idx, site?.id ?? kind, isBoss ? 0 : 8, isBoss)
    );
    prelinkCairnGuards(enemies);

    const startAp =
      3 +
      (s.relics.includes('torc_tumulus') ? 1 : 0) +
      (s.activeRoastBuff === 'verbe_tranchant' ? 1 : 0) -
      (s.activeRoastBuff === 'risee_du_port' ? 1 : 0);

    const returnMode =
      s.mode === 'EXPLORATION_BOAT' || s.mode === 'EXPLORATION_FOOT'
        ? s.mode
        : s.returnModeAfterScene;

    const defaultPosture = getDefaultPostureForClass(s.classId);
    const accessibilityMode = s.battle.accessibilityMode ?? loadCombatAccessibilityMode();
    const isSeaBattle = plateId === 'sea_battle';
    const seaBoatTier = computeSeaBoatTier(s.havreUpgrades);
    const deckJoustAvailable =
      isSeaBattle && isDeckJoustEligible(kind, enemies);
    const initialBattle = createInitialBattleState();

    runtimeState.activePlateId = plateId;
    runtimeState.battle.plateId = plateId;
    runtimeState.battle.heroPose = 'idle';
    runtimeState.battle.enemyPoses = ['idle', 'idle', 'idle'];
    runtimeState.battle.impactFrameTimer = 0;
    runtimeState.battle.impactFrameTone = 'gold';
    runtimeState.battle.zoomPulse = 0;
    runtimeState.battle.slashVfx = { active: false, targetIndex: 0, color: '#4cf2df', timer: 0 };
    runtimeState.battle.heroAnim = 'idle';
    runtimeState.battle.enemyAnims = enemies.map(() => 'idle');
    runtimeState.battle.enemyAnimTimers = enemies.map(() => 0);
    runtimeState.battle.activeEnemyIndex = 0;
    runtimeState.battle.cinematic = createIdleBattleCinematic();
    runtimeState.battle.activePostureId = defaultPosture.id;
    runtimeState.battle.postureAuraColor = defaultPosture.auraColorHex;
    runtimeState.battle.telegraphTone = 'none';
    runtimeState.battle.telegraphProgress = 0;
    runtimeState.battle.telegraphEnemyIndex = 0;
    runtimeState.battle.seaSwellPhase = 0;
    runtimeState.battle.seaBoatTier = seaBoatTier;
    runtimeState.battle.seaSprayIntensity = isSeaBattle
      ? seaBoatTier === 'cotre'
        ? 0.55
        : seaBoatTier === 'chaloupe'
          ? 0.45
          : 0.35
      : 0;
    runtimeState.battle.vfxQueue.length = 0;

    set({
      mode: 'BATTLE_25D',
      activePlateId: plateId,
      returnModeAfterScene: returnMode,
      activeNpcId: null,
      interactPrompt: null,
      battle: {
        ...initialBattle,
        active: true,
        isStoryEncounter:
          isBoss ||
          kind === 'skirmish_dolmen' ||
          kind === 'sea_guardian' ||
          kind === 'pen_hir' ||
          site?.tier === 'shrine',
        isBossEncounter: isBoss,
        encounterKind: kind,
        waysideSiteId: site?.id ?? null,
        encounterTier: isBoss ? 'boss' : site?.tier ?? 'wayside',
        plateId,
        ap: Math.max(2, Math.min(initialBattle.maxAp, startAp)),
        shieldHp: s.relics.includes('tourbe_yeun') ? 24 : 0,
        lanternHealChargesLeft: LANTERN_HEAL_MAX_CHARGES + (s.havreUpgrades.apothecarySatchel ? 1 : 0),
        playerAfflictions:
          site?.afflictionId === 'brulure_sel' || site?.afflictionId === 'froid_marais'
            ? [site.afflictionId]
            : [],
        returnModeAfterBattle: returnMode,
        enemies,
        activePostureId: defaultPosture.id,
        postureChangedThisTurn: false,
        accessibilityMode,
        shipActionCooldowns: createInitialShipCooldowns(),
        seaFogActive: isSeaBattle,
        helmEvasionActive: false,
        deckJoustAvailable,
        deckJoustRequested: false,
        lastReactionLabel: null,
        cinematicTitle: site?.name ?? (isBoss ? "Le Sonneur Englouti d'Ys" : 'Rencontre du Voile'),
      },
    });
    eventBus.emit('BATTLE_STARTED', { isStoryEncounter: isBoss || Boolean(site) });
  },

  startWaysideBattle: (siteId) => get().startBattle('wayside', siteId),

  endBattle: (victory) => {
    const s = get();
    const b = s.battle;
    const returnMode = b.returnModeAfterBattle;
    runtimeState.activePlateId = null;
    runtimeState.battle.telegraphTone = 'none';
    runtimeState.battle.telegraphProgress = 0;
    runtimeState.battle.vfxQueue.length = 0;

    const preservedAccessibility = b.accessibilityMode ?? loadCombatAccessibilityMode();

    if (!victory) {
      set({
        battle: {
          ...createInitialBattleState(),
          accessibilityMode: preservedAccessibility,
        },
      });
      get().triggerSoftShipwreck();
      return;
    }

    const site = b.waysideSiteId ? getEncounterSiteById(b.waysideSiteId) : undefined;
    const firstClear = b.waysideSiteId ? !s.purifiedWaysides.includes(b.waysideSiteId) : true;
    const nextPurified =
      b.waysideSiteId && firstClear ? [...s.purifiedWaysides, b.waysideSiteId] : s.purifiedWaysides;
    const essenceReward = site
      ? firstClear
        ? site.essenceYs
        : Math.max(1, Math.floor(site.essenceYs * 0.5))
      : b.isBossEncounter
        ? 5
        : 2;
    const xpReward = site
      ? firstClear
        ? site.xpReward
        : Math.round(site.xpReward * 0.45)
      : b.isBossEncounter
        ? XP_REWARDS.bossSonneur
        : 90;

    get().addToUnbankedHold({
      essenceYs: essenceReward,
      trophy: b.isBossEncounter && !s.bossDefeated ? 'battant_sonneur' : undefined,
    });
    const xpRes = get().grantXp(xpReward, site?.name ?? 'Combat');

    set({
      mode: returnMode,
      activePlateId: null,
      purifiedWaysides: nextPurified,
      skirmishDolmenCleared: s.skirmishDolmenCleared || b.waysideSiteId === 'skirmish_dolmen',
      bossDefeated: s.bossDefeated || b.isBossEncounter,
      seaGuardianCleared: s.seaGuardianCleared || b.encounterKind === 'sea_guardian',
      activeRoastBuff: s.activeRoastBuff === 'risee_du_port' ? null : s.activeRoastBuff,
      battle: {
        ...createInitialBattleState(),
        accessibilityMode: preservedAccessibility,
        lastVictoryRewards: {
          xpGained: xpReward,
          rankedUpFrom: xpRes.rankedUp ? xpRes.prevRank : null,
          rankedUpTo: xpRes.rankedUp ? xpRes.nextRank : null,
          droppedConsumables: [],
          firstClear,
          essenceYsGained: essenceReward,
        },
      },
    });
    get().adjustVeilPressure(b.isBossEncounter ? 15 : 8);
    if (b.waysideSiteId === 'pen_hir_seal') {
      get().completePenHirSeal();
    }
    if (b.isBossEncounter && !s.bossDefeated) {
      get().grantRelic('eclat_menhir');
      get().pushToast(
        'Le Sonneur Englouti tombe ! Rentrez banquer au Havre pour ouvrir Pen-Hir !',
        'amber'
      );
    }
    eventBus.emit('BATTLE_ENDED', { victory: true, isStoryEncounter: b.isStoryEncounter });
    get().saveExpedition(false);
  },

  retreatFromBattle: () => {
    const s = get();
    if (!s.battle.active) return;
    const returnMode = s.battle.returnModeAfterBattle;
    const preservedAccessibility =
      s.battle.accessibilityMode ?? loadCombatAccessibilityMode();
    const hold = s.unbankedHold;
    const lostEssence = Math.ceil(hold.essenceYs * 0.25);
    const nextMaterials = createEmptyMaterialInventory();
    for (const id of FORAGE_MATERIAL_IDS) {
      const qty = hold.materials[id] ?? 0;
      nextMaterials[id] = Math.max(0, qty - Math.ceil(qty * 0.25));
    }

    runtimeState.activePlateId = null;
    runtimeState.battle.telegraphTone = 'none';
    runtimeState.battle.telegraphProgress = 0;
    runtimeState.battle.vfxQueue.length = 0;
    set({
      mode: returnMode,
      activePlateId: null,
      battle: {
        ...createInitialBattleState(),
        accessibilityMode: preservedAccessibility,
      },
      unbankedHold: {
        ...hold,
        essenceYs: Math.max(0, hold.essenceYs - lostEssence),
        materials: nextMaterials,
      },
    });
    get().adjustVeilPressure(20);
    eventBus.emit('BATTLE_RETREATED', { veilPenalty: 20, cargoLostPct: 25 });
    get().pushToast('Repli précipité ! +20 Voile et 25 % de la cargaison abandonnés.', 'danger');
    get().saveExpedition(false);
  },

  setBattleState: (patch) =>
    set((s) => ({
      battle: typeof patch === 'function' ? patch(s.battle) : { ...s.battle, ...patch },
    })),

  selectBattleTarget: (index) =>
    set((s) => ({
      battle: {
        ...s.battle,
        selectedTargetIndex: Math.max(0, Math.min(s.battle.enemies.length - 1, index)),
      },
    })),

  setBattlePosture: (postureId) => {
    const s = get();
    if (!s.battle.active || s.battle.postureChangedThisTurn) return false;
    if (s.battle.activePostureId === postureId) return false;
    const allowed = getPosturesForClass(s.classId);
    const match = allowed.find((p) => p.id === postureId);
    if (!match) return false;

    runtimeState.battle.activePostureId = match.id;
    runtimeState.battle.postureAuraColor = match.auraColorHex;
    set({
      battle: {
        ...s.battle,
        activePostureId: match.id,
        postureChangedThisTurn: true,
      },
    });
    return true;
  },

  setCombatAccessibilityMode: (mode) => {
    if (!isCombatAccessibilityMode(mode)) return;
    saveCombatAccessibilityMode(mode);
    set((s) => ({
      battle: {
        ...s.battle,
        accessibilityMode: mode,
      },
    }));
  },

  revealEnemyWeaknesses: (enemyIndex, domains) => {
    if (!domains || domains.length === 0) return;
    set((s) => {
      const enemies = s.battle.enemies;
      if (enemyIndex < 0 || enemyIndex >= enemies.length) return {};
      const nextEnemies = enemies.map((e, idx) => {
        if (idx !== enemyIndex) return e;
        const merged = new Set<CombatDomainId>(e.discoveredWeaknesses ?? []);
        for (const d of domains) merged.add(d);
        return {
          ...e,
          discoveredWeaknesses: Array.from(merged),
        };
      });
      return {
        battle: {
          ...s.battle,
          enemies: nextEnemies,
        },
      };
    });
  },

  setShipActionCooldown: (actionId, turns) =>
    set((s) => ({
      battle: {
        ...s.battle,
        shipActionCooldowns: {
          ...s.battle.shipActionCooldowns,
          [actionId]: Math.max(0, Math.floor(turns)),
        },
      },
    })),

  tickShipActionCooldowns: () =>
    set((s) => {
      const cur = s.battle.shipActionCooldowns;
      const next: Record<ShipActionId, number> = {
        harpon_proue: Math.max(0, (cur.harpon_proue ?? 0) - 1),
        fanal_antivoile: Math.max(0, (cur.fanal_antivoile ?? 0) - 1),
        manoeuvre_barre: Math.max(0, (cur.manoeuvre_barre ?? 0) - 1),
        joute_pont: Math.max(0, (cur.joute_pont ?? 0) - 1),
      };
      return {
        battle: {
          ...s.battle,
          shipActionCooldowns: next,
        },
      };
    }),

  requestDeckJoust: () => {
    const s = get();
    const b = s.battle;
    if (!b.active || !b.deckJoustAvailable) return false;
    if (!isDeckJoustEligible(b.encounterKind, b.enemies)) return false;

    const enemyNames = b.enemies.filter((e) => e.alive).map((e) => e.name);
    eventBus.emit('BATTLE_DECK_JOUST_REQUESTED', {
      encounterKind: b.encounterKind,
      enemyNames,
    });

    let handled = false;
    if (activeDeckJoustHandler) {
      handled = Boolean(
        activeDeckJoustHandler({
          encounterKind: b.encounterKind,
          waysideSiteId: b.waysideSiteId,
          enemyNames,
          enemies: b.enemies,
        })
      );
    }
    if (handled && get().battle.active) {
      set((cur) => ({
        battle: {
          ...cur.battle,
          deckJoustRequested: true,
        },
      }));
    }
    return handled;
  },
});

