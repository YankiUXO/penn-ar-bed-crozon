import { BOUNTY_LIST, BountyId, countFinistereSeals } from '../config/bounties';
import { CHARACTER_CLASSES, ClassId } from '../config/classes';
import {
  ConsumableInventory,
  createBaseConsumables,
  sanitizeConsumables,
} from '../config/consumables';
import {
  FAST_TRAVEL_POINTS,
  FastTravelId,
  LORE_STELES,
  LoreSteleId,
  WAYSIDE_SITES,
  WaysideSiteId,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  WORLD_REGIONS,
  WorldRegionId,
} from '../config/crozonWorld';
import {
  DifficultyId,
  isDifficultyId,
  pickLowerDifficulty,
} from '../config/difficulty';
import {
  ESSENCE_YS_MAX,
  FORAGE_NODES,
  MaterialInventory,
  createEmptyMaterialInventory,
  sanitizeMaterialInventory,
} from '../config/foraging';
import {
  WeaponUpgradeTier,
  sanitizeWeaponUpgradeTier,
} from '../config/forging';
import { computeRankFromXp, getRankHpMultiplier } from '../config/progression';
import { RELICS_CATALOG, RelicId } from '../config/relics';
import {
  HIDDEN_COVES,
  HiddenCoveId,
  SEA_SALVAGE_NODES,
  SeaSalvageId,
} from '../config/seaEvents';
import { WORLD_SECRETS } from '../config/worldSecrets';
import type { KeyboardLayout } from '../engine/input/inputManager';
import type {
  DialogueMessage,
  GameStore,
  LogbookEntry,
  StoryWeatherStage,
  TutorialId,
  YannMood,
  YannSecret,
  YannState,
  runtimeState,
} from './gameStore';

export const SAVE_KEY = 'pab_v15_save';
export const LEGACY_V14_SAVE_KEY = 'pab_v14_save';
export const LEGACY_V13_SAVE_KEY = 'pab_v13_save';
export const LEGACY_V12_SAVE_KEY = 'pab_v12_save';
export const SAVE_VERSION = 15;

export interface SaveDataV15 {
  version: 15;
  savedAt: number;
  classId: ClassId;
  difficulty: DifficultyId;
  lowestDifficultyUsed: DifficultyId;
  keyboardLayout: KeyboardLayout;
  seenTutorials: TutorialId[];
  mode: 'FOOT' | 'BOAT';
  player: {
    x: number;
    y: number;
    z: number;
    yaw: number;
  };
  boat: {
    x: number;
    z: number;
    yaw: number;
    waterLevel: number;
  };
  hp: number;
  maxHp: number;
  stamina: number;
  xp: number;
  rank: number;
  consumables: ConsumableInventory;
  purifiedWaysides: WaysideSiteId[];
  xpClaimedBounties: BountyId[];
  // V15 Foraging, Brewing, Forging, Sea Events & World Secrets
  forageMaterials: MaterialInventory;
  essenceYs: number;
  harvestedForageIds: string[];
  weaponUpgradeTier: WeaponUpgradeTier;
  claimedSeaSalvageIds: SeaSalvageId[];
  discoveredCoveIds: HiddenCoveId[];
  seaGuardianCleared: boolean;
  unlockedSecretIds: string[];
  lanternOn: boolean;
  menhirActivated: boolean;
  wraithsSpawned: boolean;
  banishedWraiths: boolean;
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
  inventory: string[];
  relics: RelicId[];
  readSteles: LoreSteleId[];
  discoveredRegions: WorldRegionId[];
  discoveredFastTravel: FastTravelId[];
  logbook: LogbookEntry[];
  yann: YannState;
  dialogueHistory: DialogueMessage[];
  katellDialogueHistory: DialogueMessage[];
  katellMood: 'warm' | 'ominous';
}

export type SaveDataV14 = SaveDataV15;
export type SaveDataV13 = SaveDataV15;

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
}

const VALID_CLASS_IDS = new Set<string>(Object.keys(CHARACTER_CLASSES));
const VALID_RELIC_IDS = new Set<string>(Object.keys(RELICS_CATALOG));
const VALID_STELE_IDS = new Set<string>(LORE_STELES.map((s) => s.id));
const VALID_REGION_IDS = new Set<string>(Object.keys(WORLD_REGIONS));
const VALID_FAST_TRAVEL_IDS = new Set<string>(FAST_TRAVEL_POINTS.map((p) => p.id));
const VALID_BOUNTY_IDS = new Set<string>(BOUNTY_LIST.map((b) => b.id));
const VALID_WAYSIDE_IDS = new Set<string>(WAYSIDE_SITES.map((w) => w.id));
const VALID_FORAGE_NODE_IDS = new Set<string>(FORAGE_NODES.map((n) => n.id));
const VALID_SEA_SALVAGE_IDS = new Set<string>(SEA_SALVAGE_NODES.map((n) => n.id));
const VALID_HIDDEN_COVE_IDS = new Set<string>(HIDDEN_COVES.map((c) => c.id));
const VALID_WORLD_SECRET_IDS = new Set<string>(WORLD_SECRETS.map((s) => s.id));
const VALID_TUTORIAL_IDS = new Set<string>([
  'movement',
  'interact',
  'cidre',
  'boat',
  'combat_defense',
]);
const VALID_WEATHER_STAGES = new Set<string>(['drizzle', 'squall', 'storm_break']);
const VALID_YANN_MOODS = new Set<string>(['wary', 'guarded', 'intrigued', 'trusting', 'hostile']);
const VALID_SECRET_STATUSES = new Set<string>(['locked', 'hinted', 'revealed']);
const VALID_LOGBOOK_CATEGORIES = new Set<string>([
  'exploration',
  'ritual',
  'navigation',
  'yann',
  'combat',
]);
const VALID_DIALOGUE_SENDERS = new Set<string>(['player', 'yann', 'katell', 'system']);
const DEFAULT_SECRET_DEFS: ReadonlyArray<{ id: YannSecret['id']; title: string }> = [
  { id: 'ys_bell_location', title: 'Le Glas englouti de la Baie' },
  { id: 'open_sea_passage', title: 'La Passe des Écueils vers le Large' },
  { id: 'chapel_relic', title: 'Le Médaillon de Sainte-Marine' },
];

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeArtImagePath(artImage: string): string {
  return artImage.replace(/\.jpeg$/i, '.webp');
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

function filterUniqueStrings(raw: unknown, maxLen = 64): string[] {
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
      entry.artImage = normalizeArtImagePath(obj.artImage);
    }
    out.push(entry);
    if (out.length >= 64) break;
  }
  return out;
}

function sanitizeDialogueHistory(raw: unknown): DialogueMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: DialogueMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.id !== 'string' ||
      typeof obj.sender !== 'string' ||
      !VALID_DIALOGUE_SENDERS.has(obj.sender) ||
      typeof obj.text !== 'string'
    ) {
      continue;
    }
    const msg: DialogueMessage = {
      id: obj.id,
      sender: obj.sender as DialogueMessage['sender'],
      text: obj.text,
    };
    if (
      obj.tensionTag === '[SUCCÈS_SANG_FROID]' ||
      obj.tensionTag === '[ÉCHEC_SANG_FROID]'
    ) {
      msg.tensionTag = obj.tensionTag;
    }
    if (Array.isArray(obj.toolEffects)) {
      msg.toolEffects = obj.toolEffects.filter((e): e is string => typeof e === 'string');
    }
    out.push(msg);
    if (out.length >= 60) break;
  }
  return out;
}

function sanitizeYannState(raw: unknown, classId: ClassId): YannState {
  const cls = CHARACTER_CLASSES[classId];
  const fallback: YannState = {
    trust: cls.yannInitialTrust,
    suspicion: cls.yannInitialSuspicion,
    mood: cls.yannInitialSuspicion >= 45 ? 'wary' : 'guarded',
    secrets: DEFAULT_SECRET_DEFS.map((d) => ({ ...d, status: 'locked' })),
    episodicMemory: [],
    turnCount: 0,
  };
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;

  const trust = isFiniteNumber(obj.trust)
    ? Math.round(clamp(obj.trust, -100, 100))
    : fallback.trust;
  const suspicion = isFiniteNumber(obj.suspicion)
    ? Math.round(clamp(obj.suspicion, 0, 100))
    : fallback.suspicion;
  const mood: YannMood =
    typeof obj.mood === 'string' && VALID_YANN_MOODS.has(obj.mood)
      ? (obj.mood as YannMood)
      : fallback.mood;

  const rawSecrets = Array.isArray(obj.secrets) ? obj.secrets : [];
  const secrets: YannSecret[] = DEFAULT_SECRET_DEFS.map((def) => {
    const match = rawSecrets.find(
      (s) =>
        s &&
        typeof s === 'object' &&
        (s as Record<string, unknown>).id === def.id
    ) as Record<string, unknown> | undefined;
    const status =
      match && typeof match.status === 'string' && VALID_SECRET_STATUSES.has(match.status)
        ? (match.status as YannSecret['status'])
        : 'locked';
    return { id: def.id, title: def.title, status };
  });

  const episodicMemory = Array.isArray(obj.episodicMemory)
    ? obj.episodicMemory.filter((m): m is string => typeof m === 'string').slice(-16)
    : [];

  const turnCount =
    isFiniteNumber(obj.turnCount) && obj.turnCount >= 0
      ? Math.floor(obj.turnCount)
      : 0;

  return {
    trust,
    suspicion,
    mood,
    secrets,
    episodicMemory,
    turnCount,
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
): SaveDataV15 | null {
  if (typeof window === 'undefined') return null;

  const savedAt = Date.now();
  const mode: 'FOOT' | 'BOAT' = store.mode === 'BOAT' ? 'BOAT' : 'FOOT';
  const rawPlayerX = isFiniteNumber(runtime.player.x)
    ? runtime.player.x
    : runtime.lastSavedPlayerPos.x;
  const rawPlayerZ = isFiniteNumber(runtime.player.z)
    ? runtime.player.z
    : runtime.lastSavedPlayerPos.z;
  const playerX = clamp(rawPlayerX, WORLD_MIN_X, WORLD_MAX_X);
  const playerZ = clamp(rawPlayerZ, WORLD_MIN_Z, WORLD_MAX_Z);
  const playerY = isFiniteNumber(runtime.player.y) ? clamp(runtime.player.y, -20, 200) : 0;
  const playerYaw = isFiniteNumber(runtime.player.yaw) ? runtime.player.yaw : 0;

  const boatX = isFiniteNumber(runtime.boat.x)
    ? clamp(runtime.boat.x, WORLD_MIN_X, WORLD_MAX_X)
    : 3.6;
  const boatZ = isFiniteNumber(runtime.boat.z)
    ? clamp(runtime.boat.z, WORLD_MIN_Z, WORLD_MAX_Z)
    : 15.0;
  const boatYaw = isFiniteNumber(runtime.boat.yaw) ? runtime.boat.yaw : -2.5;
  const boatWater = isFiniteNumber(runtime.boat.waterLevel)
    ? clamp(runtime.boat.waterLevel, 0, 100)
    : 0;

  const xp = isFiniteNumber(store.xp) && store.xp > 0 ? Math.floor(store.xp) : 0;
  const rank = computeRankFromXp(xp);
  const consumables = sanitizeConsumables(store.consumables);
  const purifiedWaysides = filterUniqueEnum<WaysideSiteId>(
    store.purifiedWaysides,
    VALID_WAYSIDE_IDS
  );
  const xpClaimedBounties = filterUniqueEnum<BountyId>(
    store.xpClaimedBounties,
    VALID_BOUNTY_IDS
  );
  const forageMaterials = sanitizeMaterialInventory(store.forageMaterials);
  const essenceYs = isFiniteNumber(store.essenceYs)
    ? Math.floor(clamp(store.essenceYs, 0, ESSENCE_YS_MAX))
    : 0;
  const harvestedForageIds = filterUniqueEnum<string>(
    store.harvestedForageIds,
    VALID_FORAGE_NODE_IDS
  );
  const weaponUpgradeTier = sanitizeWeaponUpgradeTier(store.weaponUpgradeTier);
  const claimedSeaSalvageIds = filterUniqueEnum<SeaSalvageId>(
    store.claimedSeaSalvageIds,
    VALID_SEA_SALVAGE_IDS
  );
  const discoveredCoveIds = filterUniqueEnum<HiddenCoveId>(
    store.discoveredCoveIds,
    VALID_HIDDEN_COVE_IDS
  );
  const seaGuardianCleared = Boolean(store.seaGuardianCleared);
  const unlockedSecretIds = filterUniqueEnum<string>(
    store.unlockedSecretIds,
    VALID_WORLD_SECRET_IDS
  );

  const difficulty: DifficultyId = isDifficultyId(store.difficulty)
    ? store.difficulty
    : 'veilleur';
  const lowestDifficultyUsed: DifficultyId = isDifficultyId(store.lowestDifficultyUsed)
    ? pickLowerDifficulty(store.lowestDifficultyUsed, difficulty)
    : difficulty;
  const keyboardLayout: KeyboardLayout =
    store.keyboardLayout === 'qwerty' ? 'qwerty' : 'azerty';
  const seenTutorials = filterUniqueEnum<TutorialId>(
    store.seenTutorials,
    VALID_TUTORIAL_IDS
  );

  const maxHp = computeEffectiveMaxHp(store.classId, store.relics, rank);
  const hp = Math.round(clamp(isFiniteNumber(store.hp) ? store.hp : maxHp, 1, maxHp));
  const maxStamina = CHARACTER_CLASSES[store.classId].stats.maxStamina;
  const stamina = Math.round(
    clamp(isFiniteNumber(store.stamina) ? store.stamina : maxStamina, 0, maxStamina)
  );

  const payload: SaveDataV15 = {
    version: SAVE_VERSION,
    savedAt,
    classId: store.classId,
    difficulty,
    lowestDifficultyUsed,
    keyboardLayout,
    seenTutorials,
    mode,
    player: { x: playerX, y: playerY, z: playerZ, yaw: playerYaw },
    boat: { x: boatX, z: boatZ, yaw: boatYaw, waterLevel: boatWater },
    hp,
    maxHp,
    stamina,
    xp,
    rank,
    consumables,
    purifiedWaysides,
    xpClaimedBounties,
    forageMaterials,
    essenceYs,
    harvestedForageIds,
    weaponUpgradeTier,
    claimedSeaSalvageIds,
    discoveredCoveIds,
    seaGuardianCleared,
    unlockedSecretIds,
    lanternOn: Boolean(store.lanternOn),
    menhirActivated: Boolean(store.menhirActivated),
    wraithsSpawned: Boolean(store.wraithsSpawned),
    banishedWraiths: Boolean(store.banishedWraiths),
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
    acceptedBounties: [...store.acceptedBounties],
    hermitMet: Boolean(store.hermitMet),
    braspartsBellRung: Boolean(store.braspartsBellRung),
    trueEndingArmed: Boolean(store.trueEndingArmed),
    storyWeatherStage: store.storyWeatherStage,
    inventory: [...store.inventory],
    relics: [...store.relics],
    readSteles: filterUniqueEnum<LoreSteleId>(store.readSteles, VALID_STELE_IDS),
    discoveredRegions: [...store.discoveredRegions],
    discoveredFastTravel: [...store.discoveredFastTravel],
    logbook: store.logbook.slice(0, 64),
    yann: {
      ...store.yann,
      secrets: store.yann.secrets.map((s) => ({ ...s })),
      episodicMemory: [...store.yann.episodicMemory],
    },
    dialogueHistory: store.dialogueHistory.slice(-60),
    katellDialogueHistory: store.katellDialogueHistory.slice(-60),
    katellMood: store.katellMood,
  };

  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    return payload;
  } catch {
    return null;
  }
}

function parseRawSave(
  rawStr: string,
  expectedVersion: 12 | 13 | 14 | 15
): SaveDataV15 | null {
  const raw = JSON.parse(rawStr) as Record<string, unknown> | null;
  if (!raw || typeof raw !== 'object') return null;
  if (raw.version !== expectedVersion) return null;
  if (typeof raw.classId !== 'string' || !VALID_CLASS_IDS.has(raw.classId)) {
    return null;
  }
  if (!isFiniteNumber(raw.savedAt) || raw.savedAt <= 0) return null;

  const rawPlayer = raw.player as Record<string, unknown> | undefined;
  if (
    !rawPlayer ||
    !isFiniteNumber(rawPlayer.x) ||
    !isFiniteNumber(rawPlayer.z)
  ) {
    return null;
  }

  const rawBoat = raw.boat as Record<string, unknown> | undefined;
  if (!rawBoat || !isFiniteNumber(rawBoat.x) || !isFiniteNumber(rawBoat.z)) {
    return null;
  }

  const classId = raw.classId as ClassId;
  const relics = filterUniqueEnum<RelicId>(raw.relics, VALID_RELIC_IDS);
  const hasV13Fields = expectedVersion >= 13;
  const hasV14Fields = expectedVersion >= 14;
  const hasV15Fields = expectedVersion >= 15;

  const xp =
    hasV13Fields && isFiniteNumber(raw.xp) && raw.xp > 0 ? Math.floor(raw.xp) : 0;
  const rank = hasV13Fields ? computeRankFromXp(xp) : 1;
  const consumables = hasV13Fields
    ? sanitizeConsumables(raw.consumables)
    : createBaseConsumables();
  const purifiedWaysides = hasV13Fields
    ? filterUniqueEnum<WaysideSiteId>(raw.purifiedWaysides, VALID_WAYSIDE_IDS)
    : [];
  const xpClaimedBounties = hasV13Fields
    ? filterUniqueEnum<BountyId>(raw.xpClaimedBounties, VALID_BOUNTY_IDS)
    : [];

  const difficulty: DifficultyId =
    hasV14Fields && isDifficultyId(raw.difficulty) ? raw.difficulty : 'veilleur';
  const lowestDifficultyUsed: DifficultyId =
    hasV14Fields && isDifficultyId(raw.lowestDifficultyUsed)
      ? pickLowerDifficulty(raw.lowestDifficultyUsed, difficulty)
      : difficulty;
  const keyboardLayout: KeyboardLayout =
    hasV14Fields && raw.keyboardLayout === 'qwerty' ? 'qwerty' : 'azerty';
  const seenTutorials = hasV14Fields
    ? filterUniqueEnum<TutorialId>(raw.seenTutorials, VALID_TUTORIAL_IDS)
    : [];

  const forageMaterials = hasV15Fields
    ? sanitizeMaterialInventory(raw.forageMaterials)
    : createEmptyMaterialInventory();
  const essenceYs =
    hasV15Fields && isFiniteNumber(raw.essenceYs)
      ? Math.floor(clamp(raw.essenceYs, 0, ESSENCE_YS_MAX))
      : 0;
  const harvestedForageIds = hasV15Fields
    ? filterUniqueEnum<string>(raw.harvestedForageIds, VALID_FORAGE_NODE_IDS)
    : [];
  const weaponUpgradeTier = hasV15Fields
    ? sanitizeWeaponUpgradeTier(raw.weaponUpgradeTier)
    : 0;
  const claimedSeaSalvageIds = hasV15Fields
    ? filterUniqueEnum<SeaSalvageId>(raw.claimedSeaSalvageIds, VALID_SEA_SALVAGE_IDS)
    : [];
  const discoveredCoveIds = hasV15Fields
    ? filterUniqueEnum<HiddenCoveId>(raw.discoveredCoveIds, VALID_HIDDEN_COVE_IDS)
    : [];
  const seaGuardianCleared = hasV15Fields ? Boolean(raw.seaGuardianCleared) : false;
  const unlockedSecretIds = hasV15Fields
    ? filterUniqueEnum<string>(raw.unlockedSecretIds, VALID_WORLD_SECRET_IDS)
    : [];

  const maxHp = computeEffectiveMaxHp(classId, relics, rank);
  const cls = CHARACTER_CLASSES[classId];

  const mode: 'FOOT' | 'BOAT' = raw.mode === 'BOAT' ? 'BOAT' : 'FOOT';
  const storyWeatherStage: StoryWeatherStage =
    typeof raw.storyWeatherStage === 'string' &&
    VALID_WEATHER_STAGES.has(raw.storyWeatherStage)
      ? (raw.storyWeatherStage as StoryWeatherStage)
      : 'drizzle';
  const katellMood: 'warm' | 'ominous' =
    raw.katellMood === 'ominous' ? 'ominous' : 'warm';

  const discoveredFastTravel = filterUniqueEnum<FastTravelId>(
    raw.discoveredFastTravel,
    VALID_FAST_TRAVEL_IDS
  );
  if (!discoveredFastTravel.includes('hamlet_signpost')) {
    discoveredFastTravel.push('hamlet_signpost');
  }
  if (!discoveredFastTravel.includes('pier_boarding')) {
    discoveredFastTravel.push('pier_boarding');
  }

  return {
    version: SAVE_VERSION,
    savedAt: raw.savedAt,
    classId,
    difficulty,
    lowestDifficultyUsed,
    keyboardLayout,
    seenTutorials,
    mode,
    player: {
      x: clamp(rawPlayer.x, WORLD_MIN_X, WORLD_MAX_X),
      y: isFiniteNumber(rawPlayer.y) ? clamp(rawPlayer.y, -20, 200) : 0,
      z: clamp(rawPlayer.z, WORLD_MIN_Z, WORLD_MAX_Z),
      yaw: isFiniteNumber(rawPlayer.yaw) ? rawPlayer.yaw : 0,
    },
    boat: {
      x: clamp(rawBoat.x, WORLD_MIN_X, WORLD_MAX_X),
      z: clamp(rawBoat.z, WORLD_MIN_Z, WORLD_MAX_Z),
      yaw: isFiniteNumber(rawBoat.yaw) ? rawBoat.yaw : -2.5,
      waterLevel: isFiniteNumber(rawBoat.waterLevel)
        ? clamp(rawBoat.waterLevel, 0, 100)
        : 0,
    },
    hp: Math.round(clamp(isFiniteNumber(raw.hp) ? raw.hp : maxHp, 1, maxHp)),
    maxHp,
    stamina: Math.round(
      clamp(
        isFiniteNumber(raw.stamina) ? raw.stamina : cls.stats.maxStamina,
        0,
        cls.stats.maxStamina
      )
    ),
    xp,
    rank,
    consumables,
    purifiedWaysides,
    xpClaimedBounties,
    forageMaterials,
    essenceYs,
    harvestedForageIds,
    weaponUpgradeTier,
    claimedSeaSalvageIds,
    discoveredCoveIds,
    seaGuardianCleared,
    unlockedSecretIds,
    lanternOn: raw.lanternOn !== false,
    menhirActivated: Boolean(raw.menhirActivated),
    wraithsSpawned: Boolean(raw.wraithsSpawned),
    banishedWraiths: Boolean(raw.banishedWraiths),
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
    acceptedBounties: filterUniqueEnum<BountyId>(
      raw.acceptedBounties,
      VALID_BOUNTY_IDS
    ),
    hermitMet: Boolean(raw.hermitMet),
    braspartsBellRung: Boolean(raw.braspartsBellRung),
    trueEndingArmed: Boolean(raw.trueEndingArmed),
    storyWeatherStage,
    inventory: filterUniqueStrings(raw.inventory, 64),
    relics,
    readSteles: filterUniqueEnum<LoreSteleId>(raw.readSteles, VALID_STELE_IDS),
    discoveredRegions: filterUniqueEnum<WorldRegionId>(
      raw.discoveredRegions,
      VALID_REGION_IDS
    ),
    discoveredFastTravel,
    logbook: sanitizeLogbook(raw.logbook),
    yann: sanitizeYannState(raw.yann, classId),
    dialogueHistory: sanitizeDialogueHistory(raw.dialogueHistory),
    katellDialogueHistory: sanitizeDialogueHistory(raw.katellDialogueHistory),
    katellMood,
  };
}

export function loadSavedExpedition(): SaveDataV15 | null {
  if (typeof window === 'undefined') return null;

  // 1. Primary V15 save
  try {
    const rawV15 = window.localStorage.getItem(SAVE_KEY);
    if (rawV15) {
      const parsed = parseRawSave(rawV15, 15);
      if (parsed) return parsed;
    }
  } catch {
    // Fall through to legacy migration checks
  }

  // 2. Seamless auto-migration from V14 save -> V15 save
  try {
    const rawV14 = window.localStorage.getItem(LEGACY_V14_SAVE_KEY);
    if (rawV14) {
      const migrated = parseRawSave(rawV14, 14);
      if (migrated) {
        try {
          window.localStorage.setItem(SAVE_KEY, JSON.stringify(migrated));
        } catch {
          // Ignore storage quota/privacy failures during migration persist
        }
        return migrated;
      }
    }
  } catch {
    // Fall through to V13 migration check
  }

  // 3. Seamless auto-migration from V13 save -> V15 save
  try {
    const rawV13 = window.localStorage.getItem(LEGACY_V13_SAVE_KEY);
    if (rawV13) {
      const migrated = parseRawSave(rawV13, 13);
      if (migrated) {
        try {
          window.localStorage.setItem(SAVE_KEY, JSON.stringify(migrated));
        } catch {
          // Ignore storage quota/privacy failures during migration persist
        }
        return migrated;
      }
    }
  } catch {
    // Fall through to V12 migration check
  }

  // 4. Seamless auto-migration from V12 save -> V15 save
  try {
    const rawV12 = window.localStorage.getItem(LEGACY_V12_SAVE_KEY);
    if (!rawV12) return null;
    const migrated = parseRawSave(rawV12, 12);
    if (!migrated) return null;
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify(migrated));
    } catch {
      // Ignore storage quota/privacy failures during migration persist
    }
    return migrated;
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
  };
}

export function clearSavedExpedition(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SAVE_KEY);
    window.localStorage.removeItem(LEGACY_V14_SAVE_KEY);
    window.localStorage.removeItem(LEGACY_V13_SAVE_KEY);
    window.localStorage.removeItem(LEGACY_V12_SAVE_KEY);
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
