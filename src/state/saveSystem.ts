import {
  DEFAULT_START_HOUR,
  type WeatherId,
  isWeatherId,
  normalizeHours,
} from '../config/atmosphere';
import { BOUNTY_LIST, type BountyId, countFinistereSeals } from '../config/bounties';
import { CHARACTER_CLASSES, type ClassId } from '../config/classes';
import {
  type ConsumableInventory,
  sanitizeConsumables,
} from '../config/consumables';
import {
  type DifficultyId,
  isDifficultyId,
  pickLowerDifficulty,
} from '../config/difficulty';
import {
  ESSENCE_YS_MAX,
  FORAGE_NODES,
  type MaterialInventory,
  sanitizeMaterialInventory,
} from '../config/foraging';
import {
  type WeaponUpgradeTier,
  sanitizeWeaponUpgradeTier,
} from '../config/forging';
import {
  ALL_NPC_IDS,
  type ExpeditionSummarySnapshot,
  type NpcMood,
  type NpcRuntimeState,
  createInitialNpcRuntimeState,
  createInitialNpcsMap,
} from '../config/npcProfiles';
import { computeRankFromXp, getRankHpMultiplier } from '../config/progression';
import { RELICS_CATALOG, type RelicId } from '../config/relics';
import { STARTER_COMEBACK_IDS } from '../config/roastDeck';
import {
  HIDDEN_COVES,
  type HiddenCoveId,
  SEA_SALVAGE_NODES,
  type SeaSalvageId,
} from '../config/seaEvents';
import {
  ENCOUNTER_SITES,
  type EncounterSiteId,
  FAST_TRAVEL_POINTS,
  type FastTravelId,
  LORE_STELES,
  type LoreSteleId,
  type NpcId,
  WORLD_REGIONS,
  type WorldRegionId,
  ZONES,
  type ZoneId,
} from '../config/worldContract';
import { WORLD_SECRETS } from '../config/worldSecrets';
import type { KeyboardLayout } from '../engine/input/inputManager';
import type {
  GameStore,
  HavreUpgradesState,
  LogbookEntry,
  StoryWeatherStage,
  TutorialId,
  runtimeState,
} from './gameStore';

export const SAVE_KEY = 'pab_v2_hd2d_save';
export const SAVE_VERSION = 20;

export interface SaveDataV20 {
  version: 20;
  savedAt: number;
  classId: ClassId;
  difficulty: DifficultyId;
  lowestDifficultyUsed: DifficultyId;
  keyboardLayout: KeyboardLayout;
  seenTutorials: TutorialId[];
  zoneId: ZoneId;
  mode: 'EXPLORATION_FOOT' | 'EXPLORATION_BOAT';
  player: {
    x: number;
    z: number;
    facing: number;
  };
  boat: {
    x: number;
    z: number;
    facing: number;
    waterLevel: number;
  };
  hp: number;
  maxHp: number;
  stamina: number;
  xp: number;
  rank: number;
  consumables: ConsumableInventory;
  forageMaterials: MaterialInventory;
  essenceYs: number;
  harvestedForageIds: string[];
  weaponUpgradeTier: WeaponUpgradeTier;
  purifiedWaysides: EncounterSiteId[];
  xpClaimedBounties: BountyId[];
  claimedSeaSalvageIds: SeaSalvageId[];
  discoveredCoveIds: HiddenCoveId[];
  seaGuardianCleared: boolean;
  unlockedSecretIds: string[];
  // V2 Expedition state
  veilPressure: number;
  lanternOil: number;
  lanternOn: boolean;
  boatHull: number;
  boatBilge: number;
  havreUpgrades: HavreUpgradesState;
  unlockedSeaLanes: ZoneId[];
  expeditionCycle: number;
  lastExpeditionSummary: ExpeditionSummarySnapshot | null;
  // Unified Multi-NPC & Roast state
  npcs: Record<NpcId, NpcRuntimeState>;
  collectedComebackIds: string[];
  activeRoastBuff: 'verbe_tranchant' | 'risee_du_port' | null;
  salvageBonusPct: number;
  breakBonusPct: number;
  revealedPortolanSecrets: string[];
  // Progression flags
  menhirActivated: boolean;
  wraithsSpawned: boolean;
  banishedWraiths: boolean;
  skirmishDolmenCleared: boolean;
  bossDefeated: boolean;
  arrivedByBoat: boolean;
  waterloggedBoat: boolean;
  openSeaUnlocked: boolean;
  breachCleared: boolean;
  barrowCleared: boolean;
  penHirCleared: boolean;
  yeunElezCleared: boolean;
  rochRuzCleared: boolean;
  bountyBoardRead: boolean;
  acceptedBounties: BountyId[];
  hermitMet: boolean;
  braspartsBellRung: boolean;
  trueEndingArmed: boolean;
  storyWeatherStage: StoryWeatherStage;
  worldTimeHours: number;
  weatherId: WeatherId;
  inventory: string[];
  relics: RelicId[];
  readSteles: LoreSteleId[];
  discoveredRegions: WorldRegionId[];
  discoveredFastTravel: FastTravelId[];
  logbook: LogbookEntry[];
}

export interface SaveSummary {
  savedAt: number;
  classId: ClassId;
  difficulty: DifficultyId;
  lowestDifficultyUsed: DifficultyId;
  sealsCount: number;
  relicsCount: number;
  regionsCount: number;
  braspartsBellRung: boolean;
  bossDefeated: boolean;
  rank: number;
  xp: number;
  purifiedWaysidesCount: number;
  weaponUpgradeTier: WeaponUpgradeTier;
  essenceYs: number;
  unlockedSecretsCount: number;
  discoveredCovesCount: number;
  seaGuardianCleared: boolean;
  expeditionCycle: number;
  collectedComebackCount: number;
}

const VALID_CLASS_IDS = new Set<string>(Object.keys(CHARACTER_CLASSES));
const VALID_ZONE_IDS = new Set<string>(Object.keys(ZONES));
const VALID_RELIC_IDS = new Set<string>(Object.keys(RELICS_CATALOG));
const VALID_STELE_IDS = new Set<string>(LORE_STELES.map((s) => s.id));
const VALID_REGION_IDS = new Set<string>(Object.keys(WORLD_REGIONS));
const VALID_FAST_TRAVEL_IDS = new Set<string>(FAST_TRAVEL_POINTS.map((p) => p.id));
const VALID_BOUNTY_IDS = new Set<string>(BOUNTY_LIST.map((b) => b.id));
const VALID_ENCOUNTER_IDS = new Set<string>(ENCOUNTER_SITES.map((w) => w.id));
const VALID_FORAGE_NODE_IDS = new Set<string>(FORAGE_NODES.map((n) => n.id));
const VALID_SEA_SALVAGE_IDS = new Set<string>(SEA_SALVAGE_NODES.map((n) => n.id));
const VALID_HIDDEN_COVE_IDS = new Set<string>(HIDDEN_COVES.map((c) => c.id));
const VALID_WORLD_SECRET_IDS = new Set<string>(WORLD_SECRETS.map((s) => s.id));
const VALID_NPC_MOODS = new Set<string>([
  'wary',
  'smug',
  'amused',
  'stunned',
  'furious',
  'trusting',
]);
const VALID_TUTORIAL_IDS = new Set<string>([
  'movement',
  'interact',
  'cidre',
  'boat',
  'combat_defense',
]);
const VALID_WEATHER_STAGES = new Set<string>(['drizzle', 'squall', 'storm_break']);
const VALID_LOGBOOK_CATEGORIES = new Set<string>([
  'exploration',
  'ritual',
  'navigation',
  'yann',
  'combat',
]);

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function filterUniqueEnum<T extends string>(raw: unknown, allowed: Set<string>): T[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && allowed.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item as T);
    }
  }
  return out;
}

function filterUniqueStrings(raw: unknown, maxLen = 96): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        out.push(trimmed);
        if (out.length >= maxLen) break;
      }
    }
  }
  return out;
}

function sanitizeLogbook(raw: unknown): LogbookEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: LogbookEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.id !== 'string' ||
      typeof obj.title !== 'string' ||
      typeof obj.summary !== 'string' ||
      typeof obj.timestamp !== 'string' ||
      typeof obj.category !== 'string' ||
      !VALID_LOGBOOK_CATEGORIES.has(obj.category)
    ) {
      continue;
    }
    const entry: LogbookEntry = {
      id: obj.id,
      title: obj.title,
      summary: obj.summary,
      timestamp: obj.timestamp,
      category: obj.category as LogbookEntry['category'],
    };
    if (typeof obj.artImage === 'string') {
      entry.artImage = obj.artImage;
    }
    out.push(entry);
    if (out.length >= 64) break;
  }
  return out;
}

function sanitizeHavreUpgrades(raw: unknown): HavreUpgradesState {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    oakHull: Boolean(obj.oakHull),
    stormOars: Boolean(obj.stormOars),
    prowLantern: Boolean(obj.prowLantern),
    expandedHold: Boolean(obj.expandedHold),
    apothecarySatchel: Boolean(obj.apothecarySatchel),
    lighthouseLit: Boolean(obj.lighthouseLit),
  };
}

function sanitizeNpcsMap(raw: unknown): Record<NpcId, NpcRuntimeState> {
  const out = createInitialNpcsMap();
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  for (const id of ALL_NPC_IDS) {
    const entry = obj[id];
    const base = createInitialNpcRuntimeState(id);
    if (!entry || typeof entry !== 'object') {
      out[id] = base;
      continue;
    }
    const r = entry as Record<string, unknown>;
    out[id] = {
      id,
      reputation: isFiniteNumber(r.reputation)
        ? Math.round(clamp(r.reputation, -100, 100))
        : base.reputation,
      mood:
        typeof r.mood === 'string' && VALID_NPC_MOODS.has(r.mood)
          ? (r.mood as NpcMood)
          : base.mood,
      roastWins: isFiniteNumber(r.roastWins) ? Math.max(0, Math.floor(r.roastWins)) : 0,
      roastLosses: isFiniteNumber(r.roastLosses) ? Math.max(0, Math.floor(r.roastLosses)) : 0,
      lastDuelCycle: isFiniteNumber(r.lastDuelCycle) ? Math.floor(r.lastDuelCycle) : -1,
      knownWeakSpots: filterUniqueStrings(r.knownWeakSpots, 16),
      activePriceMod: isFiniteNumber(r.activePriceMod)
        ? clamp(r.activePriceMod, 0.5, 1.5)
        : 1.0,
      unlockedSecret: Boolean(r.unlockedSecret),
      cachedAiTaunt: typeof r.cachedAiTaunt === 'string' ? r.cachedAiTaunt.slice(0, 220) : undefined,
      cachedCrowdHint: typeof r.cachedCrowdHint === 'string' ? r.cachedCrowdHint.slice(0, 120) : undefined,
    };
  }
  return out;
}

function sanitizeExpeditionSummary(raw: unknown): ExpeditionSummarySnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (!isFiniteNumber(o.cycle)) return null;
  const tier =
    o.maxVeilTier === 'grain' || o.maxVeilTier === 'glas' ? o.maxVeilTier : 'crachin';
  return {
    cycle: Math.max(0, Math.floor(o.cycle)),
    shipwrecked: Boolean(o.shipwrecked),
    bossDefeated: Boolean(o.bossDefeated),
    maxVeilTier: tier,
    essenceBanked: isFiniteNumber(o.essenceBanked) ? Math.max(0, Math.floor(o.essenceBanked)) : 0,
    essenceLost: isFiniteNumber(o.essenceLost) ? Math.max(0, Math.floor(o.essenceLost)) : 0,
    materialsBankedCount: isFiniteNumber(o.materialsBankedCount)
      ? Math.max(0, Math.floor(o.materialsBankedCount))
      : 0,
    materialsLostCount: isFiniteNumber(o.materialsLostCount)
      ? Math.max(0, Math.floor(o.materialsLostCount))
      : 0,
    lastRoastNpcId:
      typeof o.lastRoastNpcId === 'string' && ALL_NPC_IDS.includes(o.lastRoastNpcId as NpcId)
        ? (o.lastRoastNpcId as NpcId)
        : undefined,
    lastRoastResult:
      o.lastRoastResult === 'win' || o.lastRoastResult === 'lose'
        ? o.lastRoastResult
        : undefined,
    timestamp: isFiniteNumber(o.timestamp) ? o.timestamp : Date.now(),
  };
}

export function computeEffectiveMaxHp(
  classId: ClassId,
  relics: ReadonlyArray<RelicId>,
  rank = 1
): number {
  const base = CHARACTER_CLASSES[classId].stats.maxHp;
  const relicMult = relics.includes('echo_saint_michel') ? 1.15 : 1.0;
  return Math.round(base * getRankHpMultiplier(rank) * relicMult);
}

export function saveExpeditionToStorage(
  store: GameStore,
  runtime: typeof runtimeState
): SaveDataV20 | null {
  if (typeof window === 'undefined') return null;

  const zoneId: ZoneId = VALID_ZONE_IDS.has(store.zoneId) ? store.zoneId : 'crozon_rade';
  const bounds = ZONES[zoneId].bounds;
  const defaultSpawn =
    ZONES[zoneId].anchors[zoneId === 'pen_hir' ? 'spawn_pen_hir' : 'spawn_ker_ys'] ?? {
      x: 34,
      z: 122,
    };
  const defaultBoat =
    ZONES[zoneId].anchors[zoneId === 'pen_hir' ? 'boat_start_pen_hir' : 'boat_start'] ?? {
      x: 70,
      z: 116,
    };
  const mode: 'EXPLORATION_FOOT' | 'EXPLORATION_BOAT' =
    store.mode === 'EXPLORATION_BOAT' ? 'EXPLORATION_BOAT' : 'EXPLORATION_FOOT';

  const px = clamp(isFiniteNumber(runtime.player.x) ? runtime.player.x : defaultSpawn.x, bounds.minX, bounds.maxX);
  const pz = clamp(isFiniteNumber(runtime.player.z) ? runtime.player.z : defaultSpawn.z, bounds.minZ, bounds.maxZ);
  const bx = clamp(isFiniteNumber(runtime.boat.x) ? runtime.boat.x : defaultBoat.x, bounds.minX, bounds.maxX);
  const bz = clamp(isFiniteNumber(runtime.boat.z) ? runtime.boat.z : defaultBoat.z, bounds.minZ, bounds.maxZ);

  const xp = isFiniteNumber(store.xp) && store.xp > 0 ? Math.floor(store.xp) : 0;
  const rank = computeRankFromXp(xp);
  const maxHp = computeEffectiveMaxHp(store.classId, store.relics, rank);
  const maxStamina = CHARACTER_CLASSES[store.classId].stats.maxStamina;
  const maxHull = store.havreUpgrades.oakHull ? 5 : 3;

  const payload: SaveDataV20 = {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    classId: store.classId,
    difficulty: isDifficultyId(store.difficulty) ? store.difficulty : 'veilleur',
    lowestDifficultyUsed: isDifficultyId(store.lowestDifficultyUsed)
      ? pickLowerDifficulty(store.lowestDifficultyUsed, store.difficulty)
      : store.difficulty,
    keyboardLayout: store.keyboardLayout === 'qwerty' ? 'qwerty' : 'azerty',
    seenTutorials: filterUniqueEnum<TutorialId>(store.seenTutorials, VALID_TUTORIAL_IDS),
    zoneId,
    mode,
    player: {
      x: px,
      z: pz,
      facing: isFiniteNumber(runtime.player.facing) ? runtime.player.facing : 0,
    },
    boat: {
      x: bx,
      z: bz,
      facing: isFiniteNumber(runtime.boat.facing) ? runtime.boat.facing : 0,
      waterLevel: clamp(isFiniteNumber(runtime.boat.waterLevel) ? runtime.boat.waterLevel : 0, 0, 100),
    },
    hp: Math.round(clamp(isFiniteNumber(store.hp) ? store.hp : maxHp, 1, maxHp)),
    maxHp,
    stamina: Math.round(clamp(isFiniteNumber(store.stamina) ? store.stamina : maxStamina, 0, maxStamina)),
    xp,
    rank,
    consumables: sanitizeConsumables(store.consumables),
    forageMaterials: sanitizeMaterialInventory(store.forageMaterials),
    essenceYs: Math.floor(clamp(isFiniteNumber(store.essenceYs) ? store.essenceYs : 0, 0, ESSENCE_YS_MAX)),
    harvestedForageIds: filterUniqueEnum<string>(store.harvestedForageIds, VALID_FORAGE_NODE_IDS),
    weaponUpgradeTier: sanitizeWeaponUpgradeTier(store.weaponUpgradeTier),
    purifiedWaysides: filterUniqueEnum<EncounterSiteId>(store.purifiedWaysides, VALID_ENCOUNTER_IDS),
    xpClaimedBounties: filterUniqueEnum<BountyId>(store.xpClaimedBounties, VALID_BOUNTY_IDS),
    claimedSeaSalvageIds: filterUniqueEnum<SeaSalvageId>(store.claimedSeaSalvageIds, VALID_SEA_SALVAGE_IDS),
    discoveredCoveIds: filterUniqueEnum<HiddenCoveId>(store.discoveredCoveIds, VALID_HIDDEN_COVE_IDS),
    seaGuardianCleared: Boolean(store.seaGuardianCleared),
    unlockedSecretIds: filterUniqueEnum<string>(store.unlockedSecretIds, VALID_WORLD_SECRET_IDS),
    veilPressure: Math.round(clamp(isFiniteNumber(store.veilPressure) ? store.veilPressure : 0, 0, 100)),
    lanternOil: Math.round(clamp(isFiniteNumber(store.lanternOil) ? store.lanternOil : 100, 0, 100)),
    lanternOn: Boolean(store.lanternOn),
    boatHull: Math.round(clamp(isFiniteNumber(store.boatHull) ? store.boatHull : maxHull, 0, maxHull)),
    boatBilge: Math.round(clamp(isFiniteNumber(store.boatBilge) ? store.boatBilge : 0, 0, 100)),
    havreUpgrades: { ...store.havreUpgrades },
    unlockedSeaLanes: filterUniqueEnum<ZoneId>(store.unlockedSeaLanes, VALID_ZONE_IDS),
    expeditionCycle: Math.max(0, Math.floor(isFiniteNumber(store.expeditionCycle) ? store.expeditionCycle : 0)),
    lastExpeditionSummary: store.lastExpeditionSummary ? { ...store.lastExpeditionSummary } : null,
    npcs: sanitizeNpcsMap(store.npcs),
    collectedComebackIds: filterUniqueStrings(store.collectedComebackIds, 64),
    activeRoastBuff:
      store.activeRoastBuff === 'verbe_tranchant' || store.activeRoastBuff === 'risee_du_port'
        ? store.activeRoastBuff
        : null,
    salvageBonusPct: Math.max(0, Math.min(100, Math.round(store.salvageBonusPct || 0))),
    breakBonusPct: Math.max(0, Math.min(100, Math.round(store.breakBonusPct || 0))),
    revealedPortolanSecrets: filterUniqueStrings(store.revealedPortolanSecrets, 48),
    menhirActivated: Boolean(store.menhirActivated),
    wraithsSpawned: Boolean(store.wraithsSpawned),
    banishedWraiths: Boolean(store.banishedWraiths),
    skirmishDolmenCleared: Boolean(store.skirmishDolmenCleared),
    bossDefeated: Boolean(store.bossDefeated),
    arrivedByBoat: Boolean(store.arrivedByBoat),
    waterloggedBoat: Boolean(store.waterloggedBoat),
    openSeaUnlocked: Boolean(store.openSeaUnlocked),
    breachCleared: Boolean(store.breachCleared),
    barrowCleared: Boolean(store.barrowCleared),
    penHirCleared: Boolean(store.penHirCleared),
    yeunElezCleared: Boolean(store.yeunElezCleared),
    rochRuzCleared: Boolean(store.rochRuzCleared),
    bountyBoardRead: Boolean(store.bountyBoardRead),
    acceptedBounties: filterUniqueEnum<BountyId>(store.acceptedBounties, VALID_BOUNTY_IDS),
    hermitMet: Boolean(store.hermitMet),
    braspartsBellRung: Boolean(store.braspartsBellRung),
    trueEndingArmed: Boolean(store.trueEndingArmed),
    storyWeatherStage: store.storyWeatherStage,
    worldTimeHours: normalizeHours(
      isFiniteNumber(runtime.atmosphere?.worldTimeHours)
        ? runtime.atmosphere.worldTimeHours
        : store.worldTimeHours
    ),
    weatherId: isWeatherId(runtime.atmosphere?.targetWeatherId)
      ? runtime.atmosphere.targetWeatherId
      : isWeatherId(store.weatherId)
        ? store.weatherId
        : 'crachin',
    inventory: filterUniqueStrings(store.inventory, 64),
    relics: filterUniqueEnum<RelicId>(store.relics, VALID_RELIC_IDS),
    readSteles: filterUniqueEnum<LoreSteleId>(store.readSteles, VALID_STELE_IDS),
    discoveredRegions: filterUniqueEnum<WorldRegionId>(store.discoveredRegions, VALID_REGION_IDS),
    discoveredFastTravel: filterUniqueEnum<FastTravelId>(store.discoveredFastTravel, VALID_FAST_TRAVEL_IDS),
    logbook: store.logbook.slice(0, 64),
  };

  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    return payload;
  } catch {
    return null;
  }
}

export function loadSavedExpedition(): SaveDataV20 | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawStr = window.localStorage.getItem(SAVE_KEY);
    if (!rawStr) return null;
    const raw = JSON.parse(rawStr) as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object' || raw.version !== SAVE_VERSION) return null;
    if (typeof raw.classId !== 'string' || !VALID_CLASS_IDS.has(raw.classId)) return null;
    if (!isFiniteNumber(raw.savedAt) || raw.savedAt <= 0) return null;

    const classId = raw.classId as ClassId;
    const rawZoneId: ZoneId =
      typeof raw.zoneId === 'string' && VALID_ZONE_IDS.has(raw.zoneId)
        ? (raw.zoneId as ZoneId)
        : 'crozon_rade';
    const zoneId: ZoneId = ZONES[rawZoneId]?.playable ? rawZoneId : 'crozon_rade';
    const bounds = ZONES[zoneId].bounds;
    const defaultSpawn =
      ZONES[zoneId].anchors[zoneId === 'pen_hir' ? 'spawn_pen_hir' : 'spawn_ker_ys'] ?? {
        x: 34,
        z: 122,
      };
    const defaultBoat =
      ZONES[zoneId].anchors[zoneId === 'pen_hir' ? 'boat_start_pen_hir' : 'boat_start'] ?? {
        x: 70,
        z: 116,
      };

    const rawPlayer = (raw.player ?? {}) as Record<string, unknown>;
    const rawBoat = (raw.boat ?? {}) as Record<string, unknown>;
    const relics = filterUniqueEnum<RelicId>(raw.relics, VALID_RELIC_IDS);
    const xp = isFiniteNumber(raw.xp) && raw.xp > 0 ? Math.floor(raw.xp) : 0;
    const rank = computeRankFromXp(xp);
    const maxHp = computeEffectiveMaxHp(classId, relics, rank);
    const maxStamina = CHARACTER_CLASSES[classId].stats.maxStamina;
    const havreUpgrades = sanitizeHavreUpgrades(raw.havreUpgrades);
    const maxHull = havreUpgrades.oakHull ? 5 : 3;

    const difficulty: DifficultyId = isDifficultyId(raw.difficulty) ? raw.difficulty : 'veilleur';
    const lowestDifficultyUsed: DifficultyId = isDifficultyId(raw.lowestDifficultyUsed)
      ? pickLowerDifficulty(raw.lowestDifficultyUsed, difficulty)
      : difficulty;

    const discoveredFastTravel = filterUniqueEnum<FastTravelId>(
      raw.discoveredFastTravel,
      VALID_FAST_TRAVEL_IDS
    );
    if (!discoveredFastTravel.includes('ker_ys_quay')) {
      discoveredFastTravel.push('ker_ys_quay');
    }
    if (!discoveredFastTravel.includes('tavern_door')) {
      discoveredFastTravel.push('tavern_door');
    }

    const unlockedSeaLanes = filterUniqueEnum<ZoneId>(raw.unlockedSeaLanes, VALID_ZONE_IDS);
    if (!unlockedSeaLanes.includes('crozon_rade')) {
      unlockedSeaLanes.unshift('crozon_rade');
    }

    const collectedComebackIds = filterUniqueStrings(raw.collectedComebackIds, 64);
    for (const starterId of STARTER_COMEBACK_IDS) {
      if (!collectedComebackIds.includes(starterId)) {
        collectedComebackIds.push(starterId);
      }
    }

    return {
      version: SAVE_VERSION,
      savedAt: raw.savedAt,
      classId,
      difficulty,
      lowestDifficultyUsed,
      keyboardLayout: raw.keyboardLayout === 'qwerty' ? 'qwerty' : 'azerty',
      seenTutorials: filterUniqueEnum<TutorialId>(raw.seenTutorials, VALID_TUTORIAL_IDS),
      zoneId,
      mode: raw.mode === 'EXPLORATION_BOAT' ? 'EXPLORATION_BOAT' : 'EXPLORATION_FOOT',
      player: {
        x: clamp(isFiniteNumber(rawPlayer.x) ? rawPlayer.x : defaultSpawn.x, bounds.minX, bounds.maxX),
        z: clamp(isFiniteNumber(rawPlayer.z) ? rawPlayer.z : defaultSpawn.z, bounds.minZ, bounds.maxZ),
        facing: isFiniteNumber(rawPlayer.facing) ? rawPlayer.facing : 0,
      },
      boat: {
        x: clamp(isFiniteNumber(rawBoat.x) ? rawBoat.x : defaultBoat.x, bounds.minX, bounds.maxX),
        z: clamp(isFiniteNumber(rawBoat.z) ? rawBoat.z : defaultBoat.z, bounds.minZ, bounds.maxZ),
        facing: isFiniteNumber(rawBoat.facing) ? rawBoat.facing : 0,
        waterLevel: clamp(isFiniteNumber(rawBoat.waterLevel) ? rawBoat.waterLevel : 0, 0, 100),
      },
      hp: Math.round(clamp(isFiniteNumber(raw.hp) ? raw.hp : maxHp, 1, maxHp)),
      maxHp,
      stamina: Math.round(clamp(isFiniteNumber(raw.stamina) ? raw.stamina : maxStamina, 0, maxStamina)),
      xp,
      rank,
      consumables: sanitizeConsumables(raw.consumables),
      forageMaterials: sanitizeMaterialInventory(raw.forageMaterials),
      essenceYs: Math.floor(clamp(isFiniteNumber(raw.essenceYs) ? raw.essenceYs : 0, 0, ESSENCE_YS_MAX)),
      harvestedForageIds: filterUniqueEnum<string>(raw.harvestedForageIds, VALID_FORAGE_NODE_IDS),
      weaponUpgradeTier: sanitizeWeaponUpgradeTier(raw.weaponUpgradeTier),
      purifiedWaysides: filterUniqueEnum<EncounterSiteId>(raw.purifiedWaysides, VALID_ENCOUNTER_IDS),
      xpClaimedBounties: filterUniqueEnum<BountyId>(raw.xpClaimedBounties, VALID_BOUNTY_IDS),
      claimedSeaSalvageIds: filterUniqueEnum<SeaSalvageId>(raw.claimedSeaSalvageIds, VALID_SEA_SALVAGE_IDS),
      discoveredCoveIds: filterUniqueEnum<HiddenCoveId>(raw.discoveredCoveIds, VALID_HIDDEN_COVE_IDS),
      seaGuardianCleared: Boolean(raw.seaGuardianCleared),
      unlockedSecretIds: filterUniqueEnum<string>(raw.unlockedSecretIds, VALID_WORLD_SECRET_IDS),
      veilPressure: Math.round(clamp(isFiniteNumber(raw.veilPressure) ? raw.veilPressure : 0, 0, 100)),
      lanternOil: Math.round(clamp(isFiniteNumber(raw.lanternOil) ? raw.lanternOil : 100, 0, 100)),
      lanternOn: raw.lanternOn !== false,
      boatHull: Math.round(clamp(isFiniteNumber(raw.boatHull) ? raw.boatHull : maxHull, 0, maxHull)),
      boatBilge: Math.round(clamp(isFiniteNumber(raw.boatBilge) ? raw.boatBilge : 0, 0, 100)),
      havreUpgrades,
      unlockedSeaLanes,
      expeditionCycle: Math.max(0, Math.floor(isFiniteNumber(raw.expeditionCycle) ? raw.expeditionCycle : 0)),
      lastExpeditionSummary: sanitizeExpeditionSummary(raw.lastExpeditionSummary),
      npcs: sanitizeNpcsMap(raw.npcs),
      collectedComebackIds,
      activeRoastBuff:
        raw.activeRoastBuff === 'verbe_tranchant' || raw.activeRoastBuff === 'risee_du_port'
          ? raw.activeRoastBuff
          : null,
      salvageBonusPct: isFiniteNumber(raw.salvageBonusPct)
        ? Math.max(0, Math.min(100, Math.round(raw.salvageBonusPct)))
        : 0,
      breakBonusPct: isFiniteNumber(raw.breakBonusPct)
        ? Math.max(0, Math.min(100, Math.round(raw.breakBonusPct)))
        : 0,
      revealedPortolanSecrets: filterUniqueStrings(raw.revealedPortolanSecrets, 48),
      menhirActivated: Boolean(raw.menhirActivated),
      wraithsSpawned: Boolean(raw.wraithsSpawned),
      banishedWraiths: Boolean(raw.banishedWraiths),
      skirmishDolmenCleared: Boolean(raw.skirmishDolmenCleared),
      bossDefeated: Boolean(raw.bossDefeated),
      arrivedByBoat: Boolean(raw.arrivedByBoat),
      waterloggedBoat: Boolean(raw.waterloggedBoat),
      openSeaUnlocked: Boolean(raw.openSeaUnlocked),
      breachCleared: Boolean(raw.breachCleared),
      barrowCleared: Boolean(raw.barrowCleared),
      penHirCleared: Boolean(raw.penHirCleared),
      yeunElezCleared: Boolean(raw.yeunElezCleared),
      rochRuzCleared: Boolean(raw.rochRuzCleared),
      bountyBoardRead: Boolean(raw.bountyBoardRead),
      acceptedBounties: filterUniqueEnum<BountyId>(raw.acceptedBounties, VALID_BOUNTY_IDS),
      hermitMet: Boolean(raw.hermitMet),
      braspartsBellRung: Boolean(raw.braspartsBellRung),
      trueEndingArmed: Boolean(raw.trueEndingArmed),
      storyWeatherStage:
        typeof raw.storyWeatherStage === 'string' && VALID_WEATHER_STAGES.has(raw.storyWeatherStage)
          ? (raw.storyWeatherStage as StoryWeatherStage)
          : 'drizzle',
      worldTimeHours: isFiniteNumber(raw.worldTimeHours)
        ? normalizeHours(raw.worldTimeHours)
        : DEFAULT_START_HOUR,
      weatherId: isWeatherId(raw.weatherId) ? raw.weatherId : 'crachin',
      inventory: filterUniqueStrings(raw.inventory, 64),
      relics,
      readSteles: filterUniqueEnum<LoreSteleId>(raw.readSteles, VALID_STELE_IDS),
      discoveredRegions: filterUniqueEnum<WorldRegionId>(raw.discoveredRegions, VALID_REGION_IDS),
      discoveredFastTravel,
      logbook: sanitizeLogbook(raw.logbook),
    };
  } catch {
    return null;
  }
}

export function getSaveSummary(): SaveSummary | null {
  const data = loadSavedExpedition();
  if (!data) return null;
  return {
    savedAt: data.savedAt,
    classId: data.classId,
    difficulty: data.difficulty,
    lowestDifficultyUsed: data.lowestDifficultyUsed,
    sealsCount: countFinistereSeals(data),
    relicsCount: data.relics.length,
    regionsCount: data.discoveredRegions.length,
    braspartsBellRung: data.braspartsBellRung,
    bossDefeated: data.bossDefeated,
    rank: data.rank,
    xp: data.xp,
    purifiedWaysidesCount: data.purifiedWaysides.length,
    weaponUpgradeTier: data.weaponUpgradeTier,
    essenceYs: data.essenceYs,
    unlockedSecretsCount: data.unlockedSecretIds.length,
    discoveredCovesCount: data.discoveredCoveIds.length,
    seaGuardianCleared: data.seaGuardianCleared,
    expeditionCycle: data.expeditionCycle,
    collectedComebackCount: data.collectedComebackIds.length,
  };
}

export function clearSavedExpedition(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SAVE_KEY);
  } catch {
    // Ignore storage quota/privacy mode failures
  }
}

export function formatSaveTimestamp(ms: number): string {
  if (!isFiniteNumber(ms) || ms <= 0) return '';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    const d = new Date(ms);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm} ${hh}:${mi}`;
  }
}
