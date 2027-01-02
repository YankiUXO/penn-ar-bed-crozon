import {
  DEFAULT_START_HOUR,
  type WeatherId,
  isWeatherId,
  normalizeHours,
} from '../config/atmosphere';
import { BOUNTY_LIST, type BountyId, countFinistereSeals } from '../config/bounties';
import { CHARACTER_CLASSES, type ClassId } from '../config/classes';
import {
  type CodexState,
  recordBestiarySighting,
  recordHerbDiscovery,
  recordLoreAndLinkedClue,
  recordLoreDiscovery,
  recordNpcClue,
  sanitizeCodexState,
} from '../config/codex';
import type { CombatDomainId, HeroAttributes } from '../config/combatSnapshot';
import {
  type ConsumableInventory,
  sanitizeConsumables,
} from '../config/consumables';
import {
  type ActiveMealBuff,
  sanitizeActiveMealBuff,
} from '../config/cooking';
import {
  type DifficultyId,
  isDifficultyId,
  pickLowerDifficulty,
} from '../config/difficulty';
import {
  type EquippedGearState,
  type GearForgeLevelMap,
  type WeaponRuneMap,
  computeEquipmentBonuses,
  createStarterEquippedGear,
  getEquipmentById,
  getRelicAccessoryId,
  getStarterEquipmentIdsForClass,
  sanitizeEquippedGearState,
} from '../config/equipment';
import {
  ESSENCE_YS_MAX,
  FORAGE_MATERIAL_IDS,
  FORAGE_NODES,
  type MaterialInventory,
  sanitizeMaterialInventory,
} from '../config/foraging';
import {
  type AlchemyTacticalItemId,
  type WeaponUpgradeTier,
  sanitizeGearEnhanceLevel,
  sanitizeWeaponUpgradeTier,
} from '../config/forging';
import { computeHeroDerivedStats } from '../config/heroDerivedStats';
import {
  ALL_NPC_IDS,
  type ExpeditionSummarySnapshot,
  type NpcMood,
  type NpcRuntimeState,
  createInitialNpcRuntimeState,
  createInitialNpcsMap,
} from '../config/npcProfiles';
import {
  MAX_LEVEL,
  NG_PLUS_MAX_LEVEL,
  computeLevelFromXp,
  computeRankFromXp,
  getAvailableStatPoints,
  getRankHpMultiplier,
  sanitizeAllocatedAttributes,
} from '../config/progression';
import {
  type FactionReputationState,
  type QuestMap,
  advanceQuestProgress,
  completeQuestEntry,
  pickDefaultPinnedQuestId,
  sanitizeFactionReputation,
  sanitizeQuestMap,
  startQuestEntry,
} from '../config/quests';
import { RELICS_CATALOG, type RelicId } from '../config/relics';
import { STARTER_COMEBACK_IDS } from '../config/roastDeck';
import {
  HIDDEN_COVES,
  type HiddenCoveId,
  SEA_SALVAGE_NODES,
  type SeaSalvageId,
} from '../config/seaEvents';
import {
  getAvailableTalentPoints,
  sanitizeUnlockedTalents,
} from '../config/talentTrees';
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
  getWorldRegion,
} from '../config/worldContract';
import { WORLD_SECRETS } from '../config/worldSecrets';
import type { KeyboardLayout } from '../engine/input/inputManager';
import {
  type GameStore,
  type HavreUpgradesState,
  type LogbookEntry,
  type SaveSlotId,
  type TutorialId,
  type UnbankedHoldState,
  createEmptyUnbankedHold,
  getMaxHoldSlots,
  type runtimeState,
} from './slices/types';

export type { SaveSlotId };

/** Legacy single-slot key preserved for seamless V20 -> V22 migration. */
export const SAVE_KEY = 'pab_v2_hd2d_save';
export const SAVE_VERSION = 22;

export const SAVE_SLOT_IDS: readonly SaveSlotId[] = ['auto', 'slot-1', 'slot-2', 'slot-3'];
export const MANUAL_SAVE_SLOT_IDS: readonly Exclude<SaveSlotId, 'auto'>[] = [
  'slot-1',
  'slot-2',
  'slot-3',
];

export const SAVE_SLOT_LABELS: Record<SaveSlotId, string> = {
  auto: 'Auto-Save',
  'slot-1': 'Emplacement 1',
  'slot-2': 'Emplacement 2',
  'slot-3': 'Emplacement 3',
};

export function getSlotStorageKey(slotId: SaveSlotId): string {
  switch (slotId) {
    case 'auto':
      return 'pab_v2_save_slot_auto';
    case 'slot-1':
      return 'pab_v2_save_slot_1';
    case 'slot-2':
      return 'pab_v2_save_slot_2';
    case 'slot-3':
      return 'pab_v2_save_slot_3';
  }
}

export interface SaveDataV22 {
  version: 22;
  savedAt: number;
  act: number;
  playTimeSec: number;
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
  // Phase 2.1 Hero Leveling, Attributes & Talents
  level: number;
  ngPlusUnlocked: boolean;
  statPoints: number;
  talentPoints: number;
  allocatedAttributes: HeroAttributes;
  unlockedTalents: string[];
  // Phase 2.2 Economy, Equipment, Forge, Runes & Cooking
  consumables: ConsumableInventory;
  forageMaterials: MaterialInventory;
  essenceYs: number;
  ecus: number;
  ownedEquipmentIds: string[];
  equippedGear: EquippedGearState;
  gearForgeLevels: GearForgeLevelMap;
  weaponRunes: WeaponRuneMap;
  activeMealBuff: ActiveMealBuff | null;
  tacticalAlchemyStock: Partial<Record<AlchemyTacticalItemId, number>>;
  unbankedHold: UnbankedHoldState;
  harvestedForageIds: string[];
  weaponUpgradeTier: WeaponUpgradeTier;
  purifiedWaysides: EncounterSiteId[];
  xpClaimedBounties: BountyId[];
  claimedSeaSalvageIds: SeaSalvageId[];
  discoveredCoveIds: HiddenCoveId[];
  seaGuardianCleared: boolean;
  unlockedSecretIds: string[];
  revealedSecretIds: string[];
  standingStoneProgress: Record<string, number[]>;
  // Expedition state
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
  // Phase 2.3 Data-Driven Quests, Faction Reputation & Codex
  quests: QuestMap;
  pinnedQuestId: string | null;
  factionReputation: FactionReputationState;
  codex: CodexState;
  // Progression flags
  menhirActivated: boolean;
  banishedWraiths: boolean;
  skirmishDolmenCleared: boolean;
  bossDefeated: boolean;
  breachCleared: boolean;
  barrowCleared: boolean;
  penHirCleared: boolean;
  yeunElezCleared: boolean;
  rochRuzCleared: boolean;
  bountyBoardRead: boolean;
  acceptedBounties: BountyId[];
  braspartsBellRung: boolean;
  trueEndingArmed: boolean;
  worldTimeHours: number;
  weatherId: WeatherId;
  inventory: string[];
  relics: RelicId[];
  readSteles: LoreSteleId[];
  discoveredRegions: WorldRegionId[];
  discoveredFastTravel: FastTravelId[];
  logbook: LogbookEntry[];
}

/** Backwards-compatible aliases for code that previously typed against V20 / V21. */
export type SaveDataV21 = SaveDataV22;
export type SaveDataV20 = SaveDataV22;

export interface SaveSummary {
  slotId: SaveSlotId;
  savedAt: number;
  act: number;
  zoneId: ZoneId;
  zoneName: string;
  regionName: string;
  classId: ClassId;
  difficulty: DifficultyId;
  lowestDifficultyUsed: DifficultyId;
  sealsCount: number;
  relicsCount: number;
  regionsCount: number;
  braspartsBellRung: boolean;
  bossDefeated: boolean;
  rank: number;
  level: number;
  xp: number;
  playTimeSec: number;
  purifiedWaysidesCount: number;
  weaponUpgradeTier: WeaponUpgradeTier;
  essenceYs: number;
  ecus: number;
  unbankedEssenceYs: number;
  unlockedSecretsCount: number;
  discoveredCovesCount: number;
  seaGuardianCleared: boolean;
  expeditionCycle: number;
  collectedComebackCount: number;
}

/** Alias exported for Phase 2 UI/slot metadata consumers. */
export type SaveSlotMetadata = SaveSummary;

export interface SaveSlotEntry {
  slotId: SaveSlotId;
  label: string;
  isAuto: boolean;
  summary: SaveSummary | null;
}

export type ImportSaveResult =
  | { ok: true; data: SaveDataV22; summary: SaveSummary; slotId: SaveSlotId }
  | { ok: false; error: string };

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
const VALID_COMBAT_DOMAINS = new Set<string>(['granit', 'ecume', 'tempete', 'foyer', 'voile']);
const VALID_ALCHEMY_TACTICAL_IDS: ReadonlyArray<AlchemyTacticalItemId> = [
  'bombe_granit',
  'bombe_ecume',
  'bombe_tempete',
  'huile_foyer_pur',
  'infusion_anti_voile',
];
const REGION_TO_CODEX_PLACE: Partial<Record<WorldRegionId, string>> = {
  hamlet: 'place_havre_ker_ys',
  cove: 'place_ilot_chapelle',
  barrow: 'place_promontoire_menhir',
  open_sea: 'place_rade_crozon',
  pen_hir: 'place_pointe_pen_hir',
};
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

function getStorage(injected?: Storage): Storage | null {
  if (injected) return injected;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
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

function sanitizeOwnedEquipmentIds(
  raw: unknown,
  classId: ClassId,
  relics: ReadonlyArray<RelicId>,
  isLegacyPreV22: boolean
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const pushIfValid = (id: string) => {
    if (!seen.has(id) && getEquipmentById(id)) {
      seen.add(id);
      out.push(id);
    }
  };

  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') {
        pushIfValid(entry);
      }
    }
  }

  // Ensure starter gear exists on legacy migrations or empty inventories
  if (isLegacyPreV22 || out.length === 0) {
    for (const starterId of getStarterEquipmentIdsForClass(classId)) {
      pushIfValid(starterId);
    }
  }

  // Guarantee every owned relic has its corresponding equippable accessory item
  for (const relicId of relics) {
    pushIfValid(getRelicAccessoryId(relicId));
  }

  return out;
}

function sanitizeGearForgeLevels(
  raw: unknown,
  legacyWeaponUpgradeTier: WeaponUpgradeTier,
  equippedWeaponId: string | null,
  isLegacyPreV22: boolean
): GearForgeLevelMap {
  const out: GearForgeLevelMap = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [eqId, lvl] of Object.entries(raw as Record<string, unknown>)) {
      const item = getEquipmentById(eqId);
      if (!item || !item.forgeable) continue;
      const safeLvl = sanitizeGearEnhanceLevel(lvl);
      if (safeLvl > 0) {
        out[eqId] = safeLvl;
      }
    }
  }

  // Carry over legacy V20/V21 weaponUpgradeTier onto the starter weapon when migrating
  if (
    isLegacyPreV22 &&
    legacyWeaponUpgradeTier > 0 &&
    equippedWeaponId &&
    out[equippedWeaponId] === undefined
  ) {
    out[equippedWeaponId] = sanitizeGearEnhanceLevel(legacyWeaponUpgradeTier);
  }

  return out;
}

function sanitizeWeaponRunes(raw: unknown): WeaponRuneMap {
  const out: WeaponRuneMap = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [eqId, domain] of Object.entries(raw as Record<string, unknown>)) {
    const item = getEquipmentById(eqId);
    if (!item || !item.runeSlot) continue;
    if (typeof domain === 'string' && VALID_COMBAT_DOMAINS.has(domain)) {
      out[eqId] = domain as CombatDomainId;
    }
  }
  return out;
}

function sanitizeTacticalAlchemyStock(
  raw: unknown
): Partial<Record<AlchemyTacticalItemId, number>> {
  const out: Partial<Record<AlchemyTacticalItemId, number>> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const obj = raw as Record<string, unknown>;
  for (const id of VALID_ALCHEMY_TACTICAL_IDS) {
    const val = obj[id];
    if (isFiniteNumber(val) && val > 0) {
      out[id] = Math.floor(clamp(val, 0, 99));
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

function sanitizeUnbankedHold(
  raw: unknown,
  havreUpgrades: HavreUpgradesState
): UnbankedHoldState {
  const baseMaxSlots = getMaxHoldSlots(havreUpgrades);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyUnbankedHold(baseMaxSlots);
  }
  const obj = raw as Record<string, unknown>;
  const maxSlots = isFiniteNumber(obj.maxSlots)
    ? Math.max(baseMaxSlots, Math.min(64, Math.floor(obj.maxSlots)))
    : baseMaxSlots;
  return {
    essenceYs: isFiniteNumber(obj.essenceYs)
      ? Math.floor(clamp(obj.essenceYs, 0, ESSENCE_YS_MAX))
      : 0,
    materials: sanitizeMaterialInventory(obj.materials),
    trophies: filterUniqueStrings(obj.trophies, 32),
    maxSlots,
  };
}

function sanitizeStandingStoneProgress(raw: unknown): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!VALID_WORLD_SECRET_IDS.has(key)) continue;
    const arr = obj[key];
    if (!Array.isArray(arr)) continue;
    const clean: number[] = [];
    for (const item of arr) {
      if (isFiniteNumber(item)) {
        const idx = Math.floor(item);
        if (idx >= 0 && idx <= 2 && !clean.includes(idx)) {
          clean.push(idx);
        }
      }
      if (clean.length >= 3) break;
    }
    if (clean.length > 0) {
      out[key] = clean;
    }
  }
  return out;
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
      cachedCrowdHint:
        typeof r.cachedCrowdHint === 'string' ? r.cachedCrowdHint.slice(0, 120) : undefined,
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

export function deriveActFromProgress(data: {
  braspartsBellRung?: boolean;
  rochRuzCleared?: boolean;
  yeunElezCleared?: boolean;
  penHirCleared?: boolean;
}): number {
  if (data.braspartsBellRung) return 5;
  if (data.rochRuzCleared) return 4;
  if (data.yeunElezCleared) return 3;
  if (data.penHirCleared) return 2;
  return 1;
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

/**
 * Versioned migration & strict sanitizer: upgrades V20, V21 and V22 payloads
 * into a validated `SaveDataV22` object, or returns `null` for malformed/unsupported inputs.
 */
export function migrateSave(rawInput: unknown): SaveDataV22 | null {
  try {
    let parsed: unknown = rawInput;
    if (typeof parsed === 'string') {
      const trimmed = parsed.trim();
      if (!trimmed) return null;
      parsed = JSON.parse(trimmed);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

    let raw = parsed as Record<string, unknown>;
    // Accept optional export envelope `{ save: { ... } }`
    if (
      raw.version === undefined &&
      raw.save &&
      typeof raw.save === 'object' &&
      !Array.isArray(raw.save)
    ) {
      raw = raw.save as Record<string, unknown>;
    }

    const version = raw.version;
    if (version !== 20 && version !== 21 && version !== SAVE_VERSION) return null;
    if (typeof raw.classId !== 'string' || !VALID_CLASS_IDS.has(raw.classId)) return null;
    if (!isFiniteNumber(raw.savedAt) || raw.savedAt <= 0) return null;

    const isLegacyPreV22 = version === 20 || version === 21;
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

    const rawPlayer = (raw.player && typeof raw.player === 'object' ? raw.player : {}) as Record<
      string,
      unknown
    >;
    const rawBoat = (raw.boat && typeof raw.boat === 'object' ? raw.boat : {}) as Record<
      string,
      unknown
    >;
    const relics = filterUniqueEnum<RelicId>(raw.relics, VALID_RELIC_IDS);
    const xp = isFiniteNumber(raw.xp) && raw.xp > 0 ? Math.floor(raw.xp) : 0;
    const rank = computeRankFromXp(xp);
    const ngPlusUnlocked = Boolean(raw.ngPlusUnlocked);
    const maxLevelCap = ngPlusUnlocked ? NG_PLUS_MAX_LEVEL : MAX_LEVEL;
    const level = computeLevelFromXp(xp, maxLevelCap);
    const allocatedAttributes = sanitizeAllocatedAttributes(raw.allocatedAttributes);
    const unlockedTalents = sanitizeUnlockedTalents(raw.unlockedTalents, classId);
    const statPoints = getAvailableStatPoints(level, allocatedAttributes);
    const talentPoints = getAvailableTalentPoints(level, unlockedTalents, classId);

    const weaponUpgradeTier = sanitizeWeaponUpgradeTier(raw.weaponUpgradeTier);
    const ownedEquipmentIds = sanitizeOwnedEquipmentIds(
      raw.ownedEquipmentIds,
      classId,
      relics,
      isLegacyPreV22
    );
    const equippedGear = sanitizeEquippedGearState(raw.equippedGear, classId, ownedEquipmentIds);
    // On V20/V21 migration without prior equippedGear, auto-slot up to 2 owned relics
    if (isLegacyPreV22 && raw.equippedGear === undefined && relics.length > 0) {
      const relicAccIds = relics
        .map((r) => getRelicAccessoryId(r))
        .filter((id) => ownedEquipmentIds.includes(id));
      if (!equippedGear.accessory1 && relicAccIds[0]) {
        equippedGear.accessory1 = relicAccIds[0];
      }
      if (!equippedGear.accessory2 && relicAccIds[1] && relicAccIds[1] !== equippedGear.accessory1) {
        equippedGear.accessory2 = relicAccIds[1];
      }
    }

    const gearForgeLevels = sanitizeGearForgeLevels(
      raw.gearForgeLevels,
      weaponUpgradeTier,
      equippedGear.weapon,
      isLegacyPreV22
    );
    const weaponRunes = sanitizeWeaponRunes(raw.weaponRunes);
    const activeMealBuff = sanitizeActiveMealBuff(raw.activeMealBuff);
    const tacticalAlchemyStock = sanitizeTacticalAlchemyStock(raw.tacticalAlchemyStock);

    const equipBonuses = computeEquipmentBonuses(
      equippedGear,
      gearForgeLevels,
      weaponRunes,
      relics
    );
    const derivedStats = computeHeroDerivedStats({
      classId,
      level,
      rank,
      allocatedAttributes,
      unlockedTalentIds: unlockedTalents,
      relics,
      equipmentBonuses: equipBonuses,
      cookingBuff: activeMealBuff,
    });
    const maxHp = Math.max(computeEffectiveMaxHp(classId, relics, rank), derivedStats.maxHp);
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

    const menhirActivated = Boolean(raw.menhirActivated);
    const skirmishDolmenCleared = Boolean(raw.skirmishDolmenCleared);
    const bossDefeated = Boolean(raw.bossDefeated);
    const seaGuardianCleared = Boolean(raw.seaGuardianCleared);
    const penHirCleared = Boolean(raw.penHirCleared);
    const yeunElezCleared = Boolean(raw.yeunElezCleared);
    const rochRuzCleared = Boolean(raw.rochRuzCleared);
    const braspartsBellRung = Boolean(raw.braspartsBellRung);
    const acceptedBounties = filterUniqueEnum<BountyId>(raw.acceptedBounties, VALID_BOUNTY_IDS);
    const readSteles = filterUniqueEnum<LoreSteleId>(raw.readSteles, VALID_STELE_IDS);
    const discoveredRegions = filterUniqueEnum<WorldRegionId>(
      raw.discoveredRegions,
      VALID_REGION_IDS
    );
    const forageMaterials = sanitizeMaterialInventory(raw.forageMaterials);
    const essenceYs = Math.floor(
      clamp(isFiniteNumber(raw.essenceYs) ? raw.essenceYs : 0, 0, ESSENCE_YS_MAX)
    );
    const npcs = sanitizeNpcsMap(raw.npcs);

    // Phase 2.3 Quests, Faction Reputation & Codex (with V20/V21 progress sync)
    let quests = sanitizeQuestMap(raw.quests, classId);
    if (isLegacyPreV22 || raw.quests === undefined) {
      for (const bid of acceptedBounties) {
        if (quests[bid]?.status === 'available') {
          quests = startQuestEntry(quests, bid, raw.savedAt);
        }
      }
      if (skirmishDolmenCleared) {
        quests = advanceQuestProgress(quests, 'main_act1_veille_crozon', 'step_havre_accueil', 1, raw.savedAt);
        quests = advanceQuestProgress(quests, 'main_act1_veille_crozon', 'step_yann_chapelle', 1, raw.savedAt);
        quests = advanceQuestProgress(quests, 'main_act1_veille_crozon', 'step_steles_dolmen', 2, raw.savedAt);
      }
      if (menhirActivated) {
        quests = advanceQuestProgress(quests, 'main_act1_veille_crozon', 'step_rituel_menhir', 1, raw.savedAt);
      }
      if (bossDefeated) {
        quests = advanceQuestProgress(quests, 'main_act1_veille_crozon', 'step_sonneur_englouti', 1, raw.savedAt);
      }
      if (penHirCleared) {
        quests = completeQuestEntry(quests, 'main_act1_veille_crozon', raw.savedAt);
        quests = completeQuestEntry(quests, 'bounty_pen_hir', raw.savedAt);
      }
      if (yeunElezCleared) {
        quests = completeQuestEntry(quests, 'bounty_yeun_elez', raw.savedAt);
      }
      if (rochRuzCleared) {
        quests = completeQuestEntry(quests, 'bounty_roch_ruz', raw.savedAt);
      }
      if (braspartsBellRung) {
        quests = completeQuestEntry(quests, 'quest_brasparts', raw.savedAt);
      }
    }

    const pinnedQuestId: string | null =
      raw.pinnedQuestId === null
        ? null
        : typeof raw.pinnedQuestId === 'string' && quests[raw.pinnedQuestId]?.status === 'active'
          ? raw.pinnedQuestId
          : pickDefaultPinnedQuestId(quests);

    const factionReputation = sanitizeFactionReputation(raw.factionReputation);

    let codex = sanitizeCodexState(raw.codex);
    if (isLegacyPreV22 || raw.codex === undefined) {
      for (const steleId of readSteles) {
        codex = recordLoreAndLinkedClue(codex, steleId);
      }
      for (const reg of discoveredRegions) {
        const placeId = REGION_TO_CODEX_PLACE[reg];
        if (placeId) codex = recordLoreDiscovery(codex, placeId);
      }
      if (skirmishDolmenCleared) {
        codex = recordBestiarySighting(codex, 'garde_cairn', 1);
        codex = recordBestiarySighting(codex, 'hurleur_voile', 1);
      }
      if (bossDefeated) {
        codex = recordBestiarySighting(codex, 'boss_sonneur_ys', 1);
        codex = recordBestiarySighting(codex, 'lame_brume', 1);
      }
      if (seaGuardianCleared) {
        codex = recordBestiarySighting(codex, 'gardien_bouee_ys', 1);
      }
      if (penHirCleared) {
        codex = recordBestiarySighting(codex, 'sentinelle_pen_hir', 1);
      }
      for (const matId of FORAGE_MATERIAL_IDS) {
        if ((forageMaterials[matId] ?? 0) > 0) {
          codex = recordHerbDiscovery(codex, matId);
        }
      }
      if (essenceYs > 0) {
        codex = recordHerbDiscovery(codex, 'essence_ys');
      }
      for (const npcId of ALL_NPC_IDS) {
        const rt = npcs[npcId];
        if (!rt) continue;
        for (const wsId of rt.knownWeakSpots) {
          codex = recordNpcClue(codex, npcId, wsId);
        }
      }
    }

    const derivedAct = deriveActFromProgress({
      penHirCleared,
      yeunElezCleared,
      rochRuzCleared,
      braspartsBellRung,
    });
    const act = isFiniteNumber(raw.act) ? Math.max(1, Math.min(5, Math.floor(raw.act))) : derivedAct;

    return {
      version: SAVE_VERSION,
      savedAt: raw.savedAt,
      act,
      playTimeSec: isFiniteNumber(raw.playTimeSec) ? Math.max(0, Math.floor(raw.playTimeSec)) : 0,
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
      level,
      ngPlusUnlocked,
      statPoints,
      talentPoints,
      allocatedAttributes,
      unlockedTalents,
      consumables: sanitizeConsumables(raw.consumables),
      forageMaterials,
      essenceYs,
      ecus: isFiniteNumber(raw.ecus) ? Math.max(0, Math.floor(raw.ecus)) : 0,
      ownedEquipmentIds,
      equippedGear,
      gearForgeLevels,
      weaponRunes,
      activeMealBuff,
      tacticalAlchemyStock,
      unbankedHold: sanitizeUnbankedHold(raw.unbankedHold, havreUpgrades),
      harvestedForageIds: filterUniqueEnum<string>(raw.harvestedForageIds, VALID_FORAGE_NODE_IDS),
      weaponUpgradeTier,
      purifiedWaysides: filterUniqueEnum<EncounterSiteId>(raw.purifiedWaysides, VALID_ENCOUNTER_IDS),
      xpClaimedBounties: filterUniqueEnum<BountyId>(raw.xpClaimedBounties, VALID_BOUNTY_IDS),
      claimedSeaSalvageIds: filterUniqueEnum<SeaSalvageId>(raw.claimedSeaSalvageIds, VALID_SEA_SALVAGE_IDS),
      discoveredCoveIds: filterUniqueEnum<HiddenCoveId>(raw.discoveredCoveIds, VALID_HIDDEN_COVE_IDS),
      seaGuardianCleared,
      unlockedSecretIds: filterUniqueEnum<string>(raw.unlockedSecretIds, VALID_WORLD_SECRET_IDS),
      revealedSecretIds: filterUniqueEnum<string>(raw.revealedSecretIds, VALID_WORLD_SECRET_IDS),
      standingStoneProgress: sanitizeStandingStoneProgress(raw.standingStoneProgress),
      veilPressure: Math.round(clamp(isFiniteNumber(raw.veilPressure) ? raw.veilPressure : 0, 0, 100)),
      lanternOil: Math.round(clamp(isFiniteNumber(raw.lanternOil) ? raw.lanternOil : 100, 0, 100)),
      lanternOn: raw.lanternOn !== false,
      boatHull: Math.round(clamp(isFiniteNumber(raw.boatHull) ? raw.boatHull : maxHull, 0, maxHull)),
      boatBilge: Math.round(clamp(isFiniteNumber(raw.boatBilge) ? raw.boatBilge : 0, 0, 100)),
      havreUpgrades,
      unlockedSeaLanes,
      expeditionCycle: Math.max(0, Math.floor(isFiniteNumber(raw.expeditionCycle) ? raw.expeditionCycle : 0)),
      lastExpeditionSummary: sanitizeExpeditionSummary(raw.lastExpeditionSummary),
      npcs,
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
      quests,
      pinnedQuestId,
      factionReputation,
      codex,
      menhirActivated,
      banishedWraiths: Boolean(raw.banishedWraiths),
      skirmishDolmenCleared,
      bossDefeated,
      breachCleared: Boolean(raw.breachCleared),
      barrowCleared: Boolean(raw.barrowCleared),
      penHirCleared,
      yeunElezCleared,
      rochRuzCleared,
      bountyBoardRead: Boolean(raw.bountyBoardRead),
      acceptedBounties,
      braspartsBellRung,
      trueEndingArmed: Boolean(raw.trueEndingArmed),
      worldTimeHours: isFiniteNumber(raw.worldTimeHours)
        ? normalizeHours(raw.worldTimeHours)
        : DEFAULT_START_HOUR,
      weatherId: isWeatherId(raw.weatherId) ? raw.weatherId : 'crachin',
      inventory: filterUniqueStrings(raw.inventory, 64),
      relics,
      readSteles,
      discoveredRegions,
      discoveredFastTravel,
      logbook: sanitizeLogbook(raw.logbook),
    };
  } catch {
    return null;
  }
}

/**
 * Seamlessly migrates a legacy V20 save stored under `pab_v2_hd2d_save` into the
 * `auto` slot on first read without data loss, then clears the legacy key.
 */
export function ensureLegacySaveMigrated(injectedStorage?: Storage): boolean {
  const storage = getStorage(injectedStorage);
  if (!storage) return false;
  try {
    const legacyRaw = storage.getItem(SAVE_KEY);
    if (!legacyRaw) return false;
    const autoKey = getSlotStorageKey('auto');
    if (storage.getItem(autoKey)) {
      return false;
    }
    const migrated = migrateSave(legacyRaw);
    if (!migrated) return false;
    storage.setItem(autoKey, JSON.stringify(migrated));
    storage.removeItem(SAVE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function buildSavePayloadFromStore(
  store: GameStore,
  runtime: typeof runtimeState
): SaveDataV22 {
  const worldTimeHours = normalizeHours(
    isFiniteNumber(runtime.atmosphere?.worldTimeHours)
      ? runtime.atmosphere.worldTimeHours
      : store.worldTimeHours
  );
  const weatherId: WeatherId = isWeatherId(runtime.atmosphere?.targetWeatherId)
    ? runtime.atmosphere.targetWeatherId
    : isWeatherId(store.weatherId)
      ? store.weatherId
      : 'crachin';

  const candidate = {
    ...store,
    version: SAVE_VERSION,
    savedAt: Date.now(),
    act: deriveActFromProgress(store),
    mode: store.mode === 'EXPLORATION_BOAT' ? 'EXPLORATION_BOAT' : 'EXPLORATION_FOOT',
    player: {
      x: runtime.player.x,
      z: runtime.player.z,
      facing: runtime.player.facing,
    },
    boat: {
      x: runtime.boat.x,
      z: runtime.boat.z,
      facing: runtime.boat.facing,
      waterLevel: runtime.boat.waterLevel,
    },
    worldTimeHours,
    weatherId,
  };

  return migrateSave(candidate)!;
}

export function buildSaveSummary(data: SaveDataV22, slotId: SaveSlotId): SaveSummary {
  const pos = data.mode === 'EXPLORATION_BOAT' ? data.boat : data.player;
  const region = getWorldRegion(data.zoneId, pos.x, pos.z);
  return {
    slotId,
    savedAt: data.savedAt,
    act: data.act,
    zoneId: data.zoneId,
    zoneName: ZONES[data.zoneId]?.title ?? data.zoneId,
    regionName: region?.title ?? WORLD_REGIONS.hamlet.title,
    classId: data.classId,
    difficulty: data.difficulty,
    lowestDifficultyUsed: data.lowestDifficultyUsed,
    sealsCount: countFinistereSeals(data),
    relicsCount: data.relics.length,
    regionsCount: data.discoveredRegions.length,
    braspartsBellRung: data.braspartsBellRung,
    bossDefeated: data.bossDefeated,
    rank: data.rank,
    level: data.level,
    xp: data.xp,
    playTimeSec: data.playTimeSec,
    purifiedWaysidesCount: data.purifiedWaysides.length,
    weaponUpgradeTier: data.weaponUpgradeTier,
    essenceYs: data.essenceYs,
    ecus: data.ecus,
    unbankedEssenceYs: data.unbankedHold.essenceYs,
    unlockedSecretsCount: data.unlockedSecretIds.length,
    discoveredCovesCount: data.discoveredCoveIds.length,
    seaGuardianCleared: data.seaGuardianCleared,
    expeditionCycle: data.expeditionCycle,
    collectedComebackCount: data.collectedComebackIds.length,
  };
}

export function saveExpeditionToSlot(
  slotId: SaveSlotId,
  store: GameStore,
  runtime: typeof runtimeState,
  injectedStorage?: Storage
): SaveDataV22 | null {
  const storage = getStorage(injectedStorage);
  if (!storage) return null;
  const payload = buildSavePayloadFromStore(store, runtime);
  try {
    storage.setItem(getSlotStorageKey(slotId), JSON.stringify(payload));
    return payload;
  } catch {
    return null;
  }
}

export function saveExpeditionToStorage(
  store: GameStore,
  runtime: typeof runtimeState,
  slotId: SaveSlotId = 'auto',
  injectedStorage?: Storage
): SaveDataV22 | null {
  return saveExpeditionToSlot(slotId, store, runtime, injectedStorage);
}

function readSingleSlot(slotId: SaveSlotId, storage: Storage): SaveDataV22 | null {
  try {
    const rawStr = storage.getItem(getSlotStorageKey(slotId));
    if (!rawStr) return null;
    const migrated = migrateSave(rawStr);
    if (!migrated) return null;
    // Persist upgraded version silently if an older version was stored in a slot
    try {
      const parsed = JSON.parse(rawStr) as { version?: unknown };
      if (parsed.version !== SAVE_VERSION) {
        storage.setItem(getSlotStorageKey(slotId), JSON.stringify(migrated));
      }
    } catch {
      // Non-fatal
    }
    return migrated;
  } catch {
    return null;
  }
}

export function getMostRecentSaveSlot(injectedStorage?: Storage): SaveSlotId | null {
  const storage = getStorage(injectedStorage);
  if (!storage) return null;
  ensureLegacySaveMigrated(storage);

  let bestSlot: SaveSlotId | null = null;
  let bestSavedAt = -1;
  for (const slotId of SAVE_SLOT_IDS) {
    const data = readSingleSlot(slotId, storage);
    if (data && data.savedAt > bestSavedAt) {
      bestSavedAt = data.savedAt;
      bestSlot = slotId;
    }
  }
  return bestSlot;
}

export function loadSavedExpedition(
  slotId?: SaveSlotId,
  injectedStorage?: Storage
): SaveDataV22 | null {
  const storage = getStorage(injectedStorage);
  if (!storage) return null;
  ensureLegacySaveMigrated(storage);

  if (slotId) {
    return readSingleSlot(slotId, storage);
  }
  const latest = getMostRecentSaveSlot(storage);
  return latest ? readSingleSlot(latest, storage) : null;
}

export function listSaveSlots(injectedStorage?: Storage): SaveSlotEntry[] {
  const storage = getStorage(injectedStorage);
  if (storage) {
    ensureLegacySaveMigrated(storage);
  }
  return SAVE_SLOT_IDS.map((slotId) => {
    const data = storage ? readSingleSlot(slotId, storage) : null;
    return {
      slotId,
      label: SAVE_SLOT_LABELS[slotId],
      isAuto: slotId === 'auto',
      summary: data ? buildSaveSummary(data, slotId) : null,
    };
  });
}

export function getSaveSummary(
  slotId?: SaveSlotId,
  injectedStorage?: Storage
): SaveSummary | null {
  const storage = getStorage(injectedStorage);
  if (!storage) return null;
  ensureLegacySaveMigrated(storage);

  const resolvedSlot = slotId ?? getMostRecentSaveSlot(storage);
  if (!resolvedSlot) return null;
  const data = readSingleSlot(resolvedSlot, storage);
  return data ? buildSaveSummary(data, resolvedSlot) : null;
}

export function deleteSaveSlot(slotId: SaveSlotId, injectedStorage?: Storage): void {
  const storage = getStorage(injectedStorage);
  if (!storage) return;
  try {
    storage.removeItem(getSlotStorageKey(slotId));
    if (slotId === 'auto') {
      storage.removeItem(SAVE_KEY);
    }
  } catch {
    // Ignore storage quota/privacy mode failures
  }
}

export function clearSavedExpedition(slotId?: SaveSlotId, injectedStorage?: Storage): void {
  if (slotId) {
    deleteSaveSlot(slotId, injectedStorage);
    return;
  }
  deleteSaveSlot('auto', injectedStorage);
}

export function clearAllSavedSlots(injectedStorage?: Storage): void {
  const storage = getStorage(injectedStorage);
  if (!storage) return;
  try {
    storage.removeItem(SAVE_KEY);
    for (const slotId of SAVE_SLOT_IDS) {
      storage.removeItem(getSlotStorageKey(slotId));
    }
  } catch {
    // Ignore storage errors
  }
}

export function exportSaveToJson(
  slotId?: SaveSlotId,
  injectedStorage?: Storage
): string | null {
  const data = loadSavedExpedition(slotId, injectedStorage);
  if (!data) return null;
  return JSON.stringify(data, null, 2);
}

export function exportStoreToJson(
  store: GameStore,
  runtime: typeof runtimeState
): string {
  const payload = buildSavePayloadFromStore(store, runtime);
  return JSON.stringify(payload, null, 2);
}

export function importSaveFromJson(
  jsonText: string,
  targetSlot: SaveSlotId = 'slot-1',
  injectedStorage?: Storage
): ImportSaveResult {
  if (typeof jsonText !== 'string' || !jsonText.trim()) {
    return { ok: false, error: 'Fichier de sauvegarde vide.' };
  }
  const migrated = migrateSave(jsonText);
  if (!migrated) {
    return {
      ok: false,
      error: 'Sauvegarde JSON invalide ou version non prise en charge.',
    };
  }
  const storage = getStorage(injectedStorage);
  if (!storage) {
    return { ok: false, error: 'Stockage local indisponible.' };
  }
  try {
    storage.setItem(getSlotStorageKey(targetSlot), JSON.stringify(migrated));
  } catch {
    return { ok: false, error: "Impossible d'écrire dans le stockage local." };
  }
  return {
    ok: true,
    data: migrated,
    summary: buildSaveSummary(migrated, targetSlot),
    slotId: targetSlot,
  };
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
    return '';
  }
}

export function formatPlayTime(playTimeSec: number): string {
  const total = Math.max(0, Math.floor(isFiniteNumber(playTimeSec) ? playTimeSec : 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours > 0) return `${hours}h${String(minutes).padStart(2, '0')}`;
  return `${minutes} min`;
}
