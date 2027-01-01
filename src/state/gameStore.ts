import { create } from 'zustand';
import {
  DAY_CYCLE_REAL_SECONDS,
  DEFAULT_START_HOUR,
  type WeatherId,
  normalizeHours,
  pickNextWeather,
} from '../config/atmosphere';
import {
  BOUNTIES_CATALOG,
  BOUNTY_LIST,
  type BountyId,
} from '../config/bounties';
import { CHARACTER_CLASSES, type ClassId } from '../config/classes';
import {
  CONSUMABLES_CATALOG,
  type ConsumableId,
  type ConsumableInventory,
  LANTERN_HEAL_MAX_CHARGES,
  addConsumable,
  createBaseConsumables,
  restockConsumablesToBase,
} from '../config/consumables';
import {
  type DifficultyId,
  pickLowerDifficulty,
} from '../config/difficulty';
import {
  ESSENCE_YS_MAX,
  FORAGE_MATERIALS,
  FORAGE_MATERIAL_IDS,
  type ForageMaterialId,
  type MaterialInventory,
  addMaterial,
  createEmptyMaterialInventory,
  getForageNodeById,
} from '../config/foraging';
import {
  type BrewRecipeId,
  type CraftCost,
  MAX_WEAPON_UPGRADE_TIER,
  type WeaponUpgradeTier,
  canAffordCosts,
  deductCraftCosts,
  getBrewRecipeById,
  getClassWeaponTitle,
  getNextWeaponUpgradeTier,
} from '../config/forging';
import {
  ALL_NPC_IDS,
  type BanterBatchResultPayload,
  type ExpeditionSummarySnapshot,
  NPC_PROFILES,
  type NpcRuntimeState,
  type RoastDuelState,
  createInitialNpcsMap,
} from '../config/npcProfiles';
import {
  CLASS_MASTERIES,
  XP_REWARDS,
  computeRankFromXp,
} from '../config/progression';
import { type AfflictionId, RELICS_CATALOG, type RelicId } from '../config/relics';
import {
  type ComebackCardDef,
  STARTER_COMEBACK_IDS,
  evaluateRoastChoice,
  getComebackCardById,
} from '../config/roastDeck';
import {
  type HiddenCoveId,
  SEA_GUARDIAN_BUOY,
  type SeaSalvageId,
  getHiddenCoveById,
  getSeaSalvageById,
} from '../config/seaEvents';
import {
  type AnchorId,
  type EncounterSiteId,
  type EnemyArchetypeId,
  FAST_TRAVEL_POINTS,
  type FastTravelId,
  LORE_STELES,
  type LoreSteleId,
  type NpcId,
  type PierId,
  type PlateId,
  WORLD_REGIONS,
  type WorldRegionId,
  ZONES,
  type ZoneId,
  getAnchor,
  getEncounterSiteById,
} from '../config/worldContract';
import {
  getWorldSecretById,
  getWorldSecretEssenceReward,
} from '../config/worldSecrets';
import {
  type KeyboardLayout,
  getKeyboardLayout,
  setKeyboardLayout as setInputKeyboardLayout,
} from '../engine/input/inputManager';
import { eventBus } from './eventBus';
import {
  clearSavedExpedition,
  computeEffectiveMaxHp,
  getSaveSummary,
  loadSavedExpedition,
  saveExpeditionToStorage,
} from './saveSystem';

export type { KeyboardLayout };

export type ScreenPhase = 'title' | 'class_select' | 'opening_pan' | 'playing';

export type TutorialId =
  | 'movement'
  | 'interact'
  | 'cidre'
  | 'boat'
  | 'combat_defense';

export type OverworldSpellKind = 'ronces' | 'granit' | 'brume' | 'chant';

export type GameMode =
  | 'EXPLORATION_FOOT'
  | 'EXPLORATION_BOAT'
  | 'SCENE_25D'
  | 'BATTLE_25D';

export type VeilTier = 'crachin' | 'grain' | 'glas';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type StoryWeatherStage = 'drizzle' | 'squall' | 'storm_break';

export type BattleAttackKind = 'parryable' | 'crimson_unblockable';

export type BattleEncounterKind =
  | 'wayside'
  | 'breach'
  | 'boss'
  | 'barrow'
  | 'pen_hir'
  | 'yeun_elez'
  | 'roch_ruz'
  | 'sea_guardian'
  | 'skirmish_dolmen';

export type BattleEnemyIntentKind = 'attack' | 'chant_bolster' | 'guard_stance';

export type CombatAction =
  | 'idle'
  | 'light_attack'
  | 'heavy_attack'
  | 'guard'
  | 'parry_success'
  | 'dodge'
  | 'spell';

export type BattlePhase =
  | 'INTRO'
  | 'PLAYER_MENU'
  | 'PLAYER_QTE'
  | 'PLAYER_ANIM'
  | 'ENEMY_INTRO'
  | 'ENEMY_TELEGRAPH'
  | 'COUNTER_ANIM'
  | 'VICTORY'
  | 'DEFEAT';

export type BattleCameraCue =
  | 'hero_shoulder'
  | 'action_closeup'
  | 'enemy_focus'
  | 'parry_counter'
  | 'wide_dramatic';

export type BattleHeroAnim =
  | 'idle'
  | 'lunge'
  | 'cast'
  | 'parry'
  | 'dodge'
  | 'counter'
  | 'hurt';

export type BattleEnemyAnim =
  | 'idle'
  | 'windup'
  | 'strike'
  | 'hurt'
  | 'stagger'
  | 'roar'
  | 'dead';

export interface BattleEnemyState {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  breakGauge: number;
  maxBreak: number;
  broken: boolean;
  intentName: string;
  intentKind?: BattleEnemyIntentKind;
  intentBeats: number;
  damagePerBeat: number;
  markedByVeil: boolean;
  hitFlash: number;
  slotIndex: number;
  alive: boolean;
  isBoss?: boolean;
  archetypeId?: EnemyArchetypeId;
  armorKind?: 'carapace_quartz' | 'voile_airain' | null;
  armorActive?: boolean;
  shieldHp: number;
  bolsteredTurns: number;
  guardingAllyId: string | null;
  guardedById: string | null;
  synergyCooldown: number;
}

export type BattleCinematicKind =
  | 'none'
  | 'basic_attack'
  | 'skill'
  | 'parry_counter'
  | 'enemy_lunge'
  | 'lantern_heal'
  | 'consumable';

export type BattleCinematicSubPhase =
  | 'none'
  | 'windup'
  | 'approach'
  | 'impact_slowmo'
  | 'follow_through'
  | 'return';

export interface BattleFloatingPopup {
  id: number;
  text: string;
  tone: 'damage' | 'crit' | 'break' | 'heal' | 'parry';
  target: 'hero' | 'enemy0' | 'enemy1' | 'enemy2';
}

export interface BattleCinematicRuntime {
  kind: BattleCinematicKind;
  skillId: string;
  subPhase: BattleCinematicSubPhase;
  progress: number;
  phaseProgress: number;
  hitStopTimer: number;
  timeScale: number;
  heroOffsetFwd: number;
  heroOffsetSide: number;
  heroJumpY: number;
  targetIndex: number;
  impactTriggered: boolean;
  enemyLungeFwd: number;
  enemyLungeSide: number;
  isCrit: boolean;
}

export interface BattleVictoryRewards {
  xpGained: number;
  rankedUpFrom: number | null;
  rankedUpTo: number | null;
  droppedConsumables: ConsumableId[];
  firstClear: boolean;
  essenceYsGained?: number;
}

export interface BattleState {
  active: boolean;
  isStoryEncounter: boolean;
  isBossEncounter: boolean;
  encounterKind: BattleEncounterKind;
  waysideSiteId: EncounterSiteId | null;
  encounterTier: 'wayside' | 'shrine' | 'boss';
  plateId: Extract<PlateId, 'dolmen_combat' | 'sea_battle' | 'pen_hir_combat'>;
  bossPhase: 1 | 2;
  phase: BattlePhase;
  turnNumber: number;
  ap: number;
  maxAp: number;
  selectedTargetIndex: number;
  guardActive: boolean;
  shieldHp: number;
  lanternHealChargesLeft: number;
  playerAfflictions: AfflictionId[];
  lanternOilBoostTurns: number;
  playerMarkedTurns: number;
  bossReinforcementSummoned: boolean;
  returnModeAfterBattle: 'EXPLORATION_FOOT' | 'EXPLORATION_BOAT';
  lastVictoryRewards: BattleVictoryRewards | null;
  enemies: BattleEnemyState[];
  pendingAction: {
    type: 'attack' | 'skill' | 'guard' | 'heal' | 'consumable';
    skillId?: string;
    consumableId?: ConsumableId;
    label: string;
  } | null;
  attackQte: {
    active: boolean;
    progress: number;
    targetPos: number;
    tolerance: number;
    beatIndex: number;
    totalBeats: number;
    hits: number;
    perfects: number;
    resolved: boolean;
  } | null;
  enemyTelegraph: {
    active: boolean;
    enemyIndex: number;
    attackName: string;
    attackKind: BattleAttackKind;
    beatIndex: number;
    totalBeats: number;
    progress: number;
    parryWindowStart: number;
    parryWindowEnd: number;
    dodgeWindowStart: number;
    dodgeWindowEnd: number;
    beatResolved: boolean;
    beatOutcome: '' | 'parry' | 'dodge' | 'hit';
    parriesLanded: number;
    feintBeat: boolean;
    feintStutterActive: boolean;
    strikeFlashActive: boolean;
    tierLabel: string;
  } | null;
  callout: {
    text: string;
    tone: 'gold' | 'cyan' | 'crimson' | 'neutral';
    seq: number;
  } | null;
  cameraCue: BattleCameraCue;
  slowMoFactor: number;
  cinematicTitle: string | null;
  letterboxActive: boolean;
  floatingPopups: BattleFloatingPopup[];
}

export interface LogbookEntry {
  id: string;
  title: string;
  summary: string;
  timestamp: string;
  category: 'exploration' | 'ritual' | 'navigation' | 'yann' | 'combat';
  artImage?: string;
}

export interface InteractPrompt {
  id: string;
  label: string;
  sublabel?: string;
}

export interface ToastItem {
  id: string;
  text: string;
  tone: 'info' | 'cyan' | 'amber' | 'danger';
}

export interface UnbankedHoldState {
  essenceYs: number;
  materials: MaterialInventory;
  trophies: string[];
  maxSlots: number;
}

export type HavreUpgradeId =
  | 'oakHull'
  | 'stormOars'
  | 'prowLantern'
  | 'expandedHold'
  | 'apothecarySatchel'
  | 'lighthouseLit';

export type HavreUpgradesState = Record<HavreUpgradeId, boolean>;

export interface HavreUpgradeDef {
  id: HavreUpgradeId;
  title: string;
  subtitle: string;
  description: string;
  discountNpcId: NpcId;
  baseEssenceYs: number;
  baseMaterials: Partial<Record<ForageMaterialId, number>>;
}

export const HAVRE_UPGRADE_DEFS: Record<HavreUpgradeId, HavreUpgradeDef> = {
  oakHull: {
    id: 'oakHull',
    title: 'Coque en Chêne de Cornouaille',
    subtitle: 'Chantier de Corentin & Yann',
    description: 'Renforce le bordage de la barque (+2 Coque max, soit 5 points).',
    discountNpcId: 'yann',
    baseEssenceYs: 3,
    baseMaterials: { sel_iroise: 2 },
  },
  stormOars: {
    id: 'stormOars',
    title: 'Avirons de Tempête',
    subtitle: 'Chantier de Yann',
    description: 'Réduit la dérive dans la houle et élargit le rythme de rame.',
    discountNpcId: 'yann',
    baseEssenceYs: 2,
    baseMaterials: { bruyere_crozon: 2 },
  },
  prowLantern: {
    id: 'prowLantern',
    title: 'Fanal de Proue Runique',
    subtitle: 'Fanal de Gwenola & Yann',
    description: 'Réduit la consommation d’huile de lanterne (-35 %) et la montée du Voile.',
    discountNpcId: 'yann',
    baseEssenceYs: 3,
    baseMaterials: { sel_iroise: 2, bruyere_crozon: 2 },
  },
  expandedHold: {
    id: 'expandedHold',
    title: 'Cale Élargie',
    subtitle: 'Cale de Corentin',
    description: 'Double la capacité d’emport en mer (6 → 12 emplacements non banqués).',
    discountNpcId: 'corentin',
    baseEssenceYs: 4,
    baseMaterials: { tourbe_noire: 2, sel_iroise: 2 },
  },
  apothecarySatchel: {
    id: 'apothecarySatchel',
    title: 'Besace d’Apothicaire',
    subtitle: 'Foyer de Katell',
    description: 'Offre +1 charge de Lanterne en combat et un cidre de Ker-Ys à chaque sortie.',
    discountNpcId: 'katell',
    baseEssenceYs: 2,
    baseMaterials: { pommes_ker_ys: 2, bruyere_crozon: 2 },
  },
  lighthouseLit: {
    id: 'lighthouseLit',
    title: 'Grand Fanal de Ker-Ys',
    subtitle: 'Tour de Gwenola',
    description: 'Rallume le phare du havre : -20 % de pression du Voile dans toute la rade.',
    discountNpcId: 'gwenola',
    baseEssenceYs: 5,
    baseMaterials: { sel_iroise: 3, tourbe_noire: 2 },
  },
};

export const HAVRE_UPGRADE_LIST: ReadonlyArray<HavreUpgradeDef> = [
  HAVRE_UPGRADE_DEFS.oakHull,
  HAVRE_UPGRADE_DEFS.stormOars,
  HAVRE_UPGRADE_DEFS.prowLantern,
  HAVRE_UPGRADE_DEFS.expandedHold,
  HAVRE_UPGRADE_DEFS.apothecarySatchel,
  HAVRE_UPGRADE_DEFS.lighthouseLit,
];

// ============================================================================
// PURE HELPERS
// ============================================================================

export function getVeilTier(veilPressure: number): VeilTier {
  if (veilPressure >= 70) return 'glas';
  if (veilPressure >= 35) return 'grain';
  return 'crachin';
}

export function getMaxBoatHull(upgrades: HavreUpgradesState): number {
  return upgrades.oakHull ? 5 : 3;
}

export function getMaxHoldSlots(upgrades: HavreUpgradesState): number {
  return upgrades.expandedHold ? 12 : 6;
}

export function getHoldUsedSlots(hold: UnbankedHoldState): number {
  let total = hold.essenceYs + hold.trophies.length;
  for (const id of FORAGE_MATERIAL_IDS) {
    total += hold.materials[id] ?? 0;
  }
  return total;
}

export function createInitialHavreUpgrades(): HavreUpgradesState {
  return {
    oakHull: false,
    stormOars: false,
    prowLantern: false,
    expandedHold: false,
    apothecarySatchel: false,
    lighthouseLit: false,
  };
}

export function createEmptyUnbankedHold(maxSlots = 6): UnbankedHoldState {
  return {
    essenceYs: 0,
    materials: createEmptyMaterialInventory(),
    trophies: [],
    maxSlots,
  };
}

export function createIdleBattleCinematic(): BattleCinematicRuntime {
  return {
    kind: 'none',
    skillId: '',
    subPhase: 'none',
    progress: 0,
    phaseProgress: 0,
    hitStopTimer: 0,
    timeScale: 1.0,
    heroOffsetFwd: 0,
    heroOffsetSide: 0,
    heroJumpY: 0,
    targetIndex: 0,
    impactTriggered: false,
    enemyLungeFwd: 0,
    enemyLungeSide: 0,
    isCrit: false,
  };
}

export function getBattleEnemySlotOffset(
  slotIndex: number,
  totalEnemies: number
): { lateral: number; depth: number } {
  if (totalEnemies <= 1) return { lateral: 0, depth: 0 };
  if (totalEnemies === 2) return { lateral: slotIndex === 0 ? -1.4 : 1.4, depth: 0 };
  const lats = [-2.35, 0, 2.35];
  const depths = [0.45, 0, 0.45];
  const idx = Math.max(0, Math.min(2, slotIndex));
  return { lateral: lats[idx], depth: depths[idx] };
}

export function createInitialBattleState(): BattleState {
  return {
    active: false,
    isStoryEncounter: false,
    isBossEncounter: false,
    encounterKind: 'wayside',
    waysideSiteId: null,
    encounterTier: 'wayside',
    plateId: 'dolmen_combat',
    bossPhase: 1,
    phase: 'INTRO',
    turnNumber: 1,
    ap: 3,
    maxAp: 6,
    selectedTargetIndex: 0,
    guardActive: false,
    shieldHp: 0,
    lanternHealChargesLeft: LANTERN_HEAL_MAX_CHARGES,
    playerAfflictions: [],
    lanternOilBoostTurns: 0,
    playerMarkedTurns: 0,
    bossReinforcementSummoned: false,
    returnModeAfterBattle: 'EXPLORATION_FOOT',
    lastVictoryRewards: null,
    enemies: [],
    pendingAction: null,
    attackQte: null,
    enemyTelegraph: null,
    callout: null,
    cameraCue: 'wide_dramatic',
    slowMoFactor: 1,
    cinematicTitle: null,
    letterboxActive: false,
    floatingPopups: [],
  };
}

export function createInitialRoastDuel(): RoastDuelState {
  return {
    active: false,
    npcId: null,
    round: 1,
    maxRounds: 3,
    face: 0,
    panacheUsed: false,
    panachePending: false,
    currentVolley: null,
    crowdLine: '',
    lastNpcReply: '',
    lastStamp: null,
    result: null,
    usedCardIds: [],
  };
}

function getModifiedCost(
  baseEssence: number,
  baseMaterials: Partial<Record<ForageMaterialId, number>>,
  priceMod: number
): CraftCost {
  const safeMod = Number.isFinite(priceMod) ? Math.max(0.5, Math.min(1.5, priceMod)) : 1.0;
  return {
    essenceYs: baseEssence > 0 ? Math.max(1, Math.round(baseEssence * safeMod)) : 0,
    materials: { ...baseMaterials },
  };
}

function addEssence(current: number, delta: number): number {
  return Math.max(0, Math.min(ESSENCE_YS_MAX, Math.floor(current + delta)));
}

function applyMaterialRewards(
  current: MaterialInventory,
  rewards: Partial<Record<ForageMaterialId, number>>
): MaterialInventory {
  let next = current;
  for (const id of FORAGE_MATERIAL_IDS) {
    const qty = rewards[id];
    if (qty && qty > 0) next = addMaterial(next, id, qty);
  }
  return next;
}

function buildEnemyFromArchetype(
  archetypeId: EnemyArchetypeId,
  slotIndex: number,
  prefix: string,
  tierBonus = 0,
  isBoss = false
): BattleEnemyState {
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

const spawnAnchor = getAnchor('crozon_rade', 'spawn_ker_ys') ?? { x: 32, z: 126, facing: 0.45 };
const boatAnchor = getAnchor('crozon_rade', 'boat_start') ?? { x: 58, z: 102, facing: -0.7 };

// ============================================================================
// HIGH-FREQUENCY MUTABLE RUNTIME STATE (60fps renderer, zero React re-renders)
// ============================================================================

export const runtimeState = {
  zoneId: 'crozon_rade' as ZoneId,
  activePlateId: null as PlateId | null,
  player: {
    x: spawnAnchor.x,
    y: 0,
    z: spawnAnchor.z,
    vx: 0,
    vz: 0,
    yaw: spawnAnchor.facing ?? 0.45,
    facing: spawnAnchor.facing ?? 0.45,
    speed: 0,
    action: 'idle' as CombatAction,
    actionTimer: 0,
    guardStartTime: -10,
    counterWindowTimer: 0,
    spellCooldownTimer: 0,
    invulnTimer: 0,
    hitFlash: 0,
    veilVisionTimer: 0,
  },
  camera: {
    yaw: spawnAnchor.facing ?? 0.45,
    pitch: 0.24,
    pointerLocked: false,
    shake: 0,
  },
  boat: {
    x: boatAnchor.x,
    y: 0,
    z: boatAnchor.z,
    yaw: boatAnchor.facing ?? -0.7,
    facing: boatAnchor.facing ?? -0.7,
    vx: 0,
    vz: 0,
    angularVel: 0,
    roll: 0,
    pitch: 0,
    oarPhase: 0,
    oarStrokeBoost: 0,
    waterLevel: 0,
    swellPhase: 0,
    lastRowResult: '' as '' | 'perfect' | 'good' | 'miss',
    lastRowTimer: 0,
  },
  wraiths: [] as Array<{
    id: string;
    name: string;
    x: number;
    y: number;
    z: number;
    yaw: number;
    hp: number;
    maxHp: number;
    state: 'idle' | 'chase' | 'windup' | 'strike' | 'staggered' | 'dead';
    stateTimer: number;
    attackCooldown: number;
    hitFlash: number;
  }>,
  battle: {
    // V2 2.5D semantic stage state
    plateId: 'dolmen_combat' as Extract<PlateId, 'dolmen_combat' | 'sea_battle' | 'pen_hir_combat'>,
    heroPose: 'idle' as string,
    enemyPoses: ['idle', 'idle', 'idle'] as [string, string, string],
    impactFrameTimer: 0,
    zoomPulse: 0,
    slashVfx: {
      active: false,
      targetIndex: 0,
      color: '#4cf2df',
      timer: 0,
    },
    // Compat fields read by battleController.ts until Wave 2 refactor
    stageCenterX: 30,
    stageCenterZ: 32,
    stageY: 0,
    stageYaw: 0,
    heroAnim: 'idle' as BattleHeroAnim,
    heroAnimTimer: 0,
    activeEnemyIndex: 0,
    enemyAnims: [] as BattleEnemyAnim[],
    enemyAnimTimers: [] as number[],
    slowMoFactor: 1,
    cinematic: createIdleBattleCinematic(),
  },
  spellVfx: { active: false, timer: 0, x: 0, y: 0, z: 0, color: '#4cf2df' },
  hitStopTimer: 0,
  cameraPunchIntensity: 0,
  cameraPunchDirX: 0,
  cameraPunchDirZ: 0,
  parryFlashTimer: 0,
  overworldSpellPulseTimer: 0,
  overworldSpellPulseX: 0,
  overworldSpellPulseZ: 0,
  overworldSpellKind: null as OverworldSpellKind | null,
  seaFogDensity: 0,
  seaWhirlpoolStrength: 0,
  lastSavedPlayerPos: { x: spawnAnchor.x, z: spawnAnchor.z },
  atmosphere: {
    worldTimeHours: DEFAULT_START_HOUR,
    weatherId: 'crachin' as WeatherId,
    targetWeatherId: 'crachin' as WeatherId,
    weatherBlend: 1,
    weatherTimer: 90,
    weatherOverride: 'auto' as WeatherId | 'auto',
    timeScale: 1 as 0 | 1 | 4,
    lightningFlash: 0,
    lightningCooldown: 14,
  },
};

// ============================================================================
// ZUSTAND STORE INTERFACE
// ============================================================================

export interface GameStore {
  screenPhase: ScreenPhase;
  mode: GameMode;
  zoneId: ZoneId;
  activePlateId: PlateId | null;
  returnModeAfterScene: 'EXPLORATION_FOOT' | 'EXPLORATION_BOAT';
  classId: ClassId;
  difficulty: DifficultyId;
  lowestDifficultyUsed: DifficultyId;
  keyboardLayout: KeyboardLayout;
  seenTutorials: TutorialId[];
  activeTutorialId: TutorialId | null;
  endingClimaxActive: boolean;

  // Vitals
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  xp: number;
  rank: number;
  spellReadyRatio: number;
  counterWindowActive: boolean;
  veilVisionActive: boolean;

  // Dredge × Darkest Dungeon Expedition Loop
  veilPressure: number;
  maxVeilTierThisCycle: VeilTier;
  lanternOil: number;
  lanternOn: boolean;
  boatHull: number;
  boatBilge: number;
  swellCombo: number;
  unbankedHold: UnbankedHoldState;
  havreUpgrades: HavreUpgradesState;
  unlockedSeaLanes: ZoneId[];
  expeditionCycle: number;
  lastExpeditionSummary: ExpeditionSummarySnapshot | null;

  // Boat HUD values
  boatSpeedKnots: number;
  boatWaterPct: number;
  boatRowFeedback: '' | 'perfect' | 'good' | 'miss';
  boatSwellPhase: number;

  // World progression flags
  menhirActivated: boolean;
  wraithsSpawned: boolean;
  banishedWraiths: boolean;
  skirmishDolmenCleared: boolean;
  bossDefeated: boolean;
  activeWraithCount: number;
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
  targetWeatherId: WeatherId;
  weatherBlend: number;
  weatherTimer: number;
  weatherOverride: WeatherId | 'auto';
  timeScale: 0 | 1 | 4;
  lightningFlash: number;
  beaconCutsceneActive: boolean;
  braspartsBellCutsceneActive: boolean;
  inventory: string[];
  relics: RelicId[];
  readSteles: LoreSteleId[];
  discoveredRegions: WorldRegionId[];
  discoveredFastTravel: FastTravelId[];
  purifiedWaysides: EncounterSiteId[];
  xpClaimedBounties: BountyId[];
  consumables: ConsumableInventory;
  forageMaterials: MaterialInventory;
  essenceYs: number;
  harvestedForageIds: string[];
  weaponUpgradeTier: WeaponUpgradeTier;
  claimedSeaSalvageIds: SeaSalvageId[];
  discoveredCoveIds: HiddenCoveId[];
  seaGuardianCleared: boolean;
  unlockedSecretIds: string[];
  revealedSecretIds: string[];
  standingStoneProgress: Record<string, number[]>;
  lastOverworldSpellAt: number;
  overworldSpellCooldown: number;

  // Unified Multi-NPC & Roast Duel System
  activeNpcId: NpcId | null;
  npcs: Record<NpcId, NpcRuntimeState>;
  collectedComebackIds: string[];
  activeRoastBuff: 'verbe_tranchant' | 'risee_du_port' | null;
  salvageBonusPct: number;
  breakBonusPct: number;
  revealedPortolanSecrets: string[];
  roastDuel: RoastDuelState;

  // UI & Audio
  interactPrompt: InteractPrompt | null;
  logbookOpen: boolean;
  settingsOpen: boolean;
  worldMapOpen: boolean;
  bountyBoardOpen: boolean;
  sanctuaryCraftOpen: boolean;
  sanctuaryCraftSource: 'katell' | 'tavern' | 'ronan' | null;
  logbook: LogbookEntry[];
  toasts: ToastItem[];
  pointerLocked: boolean;
  audioMuted: boolean;
  graphicsQuality: GraphicsQuality;
  musicVolume: number;
  sfxVolume: number;
  musicMuted: boolean;
  lastSavedAt: number | null;
  activeRegionBanner: {
    id: WorldRegionId;
    title: string;
    subtitle: string;
    seq: number;
  } | null;
  activeRankUpBanner: {
    rank: number;
    title: string;
    subtitle: string;
    seq: number;
  } | null;

  // Battle
  battle: BattleState;

  // Flow actions
  goToClassSelect: () => void;
  returnToTitle: () => void;
  startNewExpedition: (classId: ClassId) => void;
  continueSavedExpedition: () => boolean;
  skipOpeningPan: () => void;
  finishOpeningPan: () => void;
  setDifficulty: (d: DifficultyId) => void;
  setKeyboardLayout: (l: KeyboardLayout) => void;
  triggerTutorial: (id: TutorialId) => void;
  markTutorialSeen: (id: TutorialId) => void;
  dismissActiveTutorial: () => void;
  selectClass: (classId: ClassId) => void;
  setMode: (mode: GameMode) => void;
  enterScenePlate: (plateId: PlateId) => void;
  exitScenePlate: () => void;

  // Expedition actions
  adjustVeilPressure: (delta: number) => void;
  consumeLanternOil: (amount: number) => void;
  refillLanternOil: (amount?: number) => void;
  toggleLantern: () => void;
  damageBoatHull: (amount?: number) => boolean;
  repairBoatHull: (free?: boolean) => boolean;
  setBoatMetrics: (patch: { bilge?: number; swellCombo?: number; speedKnots?: number; rowFeedback?: '' | 'perfect' | 'good' | 'miss'; swellPhase?: number }) => void;
  addToUnbankedHold: (payload: { essenceYs?: number; materials?: Partial<Record<ForageMaterialId, number>>; trophy?: string }) => { storedEssence: number; overflow: boolean };
  bankExpeditionHaul: () => ExpeditionSummarySnapshot;
  triggerSoftShipwreck: () => ExpeditionSummarySnapshot;
  getHavreUpgradeCost: (id: HavreUpgradeId) => CraftCost;
  purchaseHavreUpgrade: (id: HavreUpgradeId) => boolean;

  // Multi-NPC & Roast Duel actions
  openNpcDialogue: (npcId: NpcId) => void;
  closeNpcDialogue: () => void;
  startRoastDuel: (npcId: NpcId) => boolean;
  triggerPanacheCheck: () => void;
  applyPanacheResult: (hit: boolean) => void;
  submitRoastCard: (cardId: string) => void;
  finishRoastDuel: () => void;
  closeRoastDuel: () => void;
  applyBanterBatchResults: (batch: BanterBatchResultPayload) => void;

  // Battle actions
  startBattle: (arg: boolean | BattleEncounterKind, waysideSiteId?: EncounterSiteId) => void;
  startWaysideBattle: (siteId: EncounterSiteId) => void;
  endBattle: (victory: boolean) => void;
  retreatFromBattle: () => void;
  setBattleState: (patch: Partial<BattleState> | ((prev: BattleState) => BattleState)) => void;
  selectBattleTarget: (index: number) => void;

  // World / RPG actions
  harvestForageNode: (nodeId: string) => boolean;
  openSanctuaryCraft: (source: 'katell' | 'tavern' | 'ronan') => void;
  closeSanctuaryCraft: () => void;
  brewConsumable: (recipeId: BrewRecipeId) => boolean;
  forgeWeaponUpgrade: () => boolean;
  claimSeaSalvage: (salvageId: SeaSalvageId) => boolean;
  discoverHiddenCove: (coveId: HiddenCoveId) => boolean;
  triggerSeaGuardianBattle: () => void;
  triggerOverworldSpell: () => { triggered: boolean; revealedSecretIds: string[]; shatteredSecretIds: string[] };
  unlockWorldSecret: (secretId: string) => boolean;
  attuneStandingStone: (secretId: string, stoneIndex: number) => 'progress' | 'reset' | 'completed' | 'already_unlocked';
  boardBoat: () => void;
  dockBoat: (pier: PierId) => void;
  completeMenhirRitual: (perfectCount: number) => void;
  completePenHirSeal: () => void;
  grantRelic: (id: RelicId) => void;
  grantXp: (amount: number, sourceLabel?: string) => { rankedUp: boolean; prevRank: number; nextRank: number };
  useExplorationCidre: () => boolean;
  consumeBattleItem: (id: ConsumableId) => boolean;
  markSteleRead: (id: LoreSteleId) => void;
  discoverRegion: (id: WorldRegionId) => void;
  discoverFastTravel: (id: FastTravelId) => void;
  travelToZone: (targetZoneId: ZoneId, anchorId?: AnchorId) => boolean;
  fastTravelTo: (id: FastTravelId) => void;
  restAtSanctuary: (source: 'katell' | 'tavern' | 'ronan') => void;
  acceptBounty: (id: BountyId) => void;
  acceptAllBounties: () => void;
  damagePlayer: (amount: number) => void;
  healPlayer: (amount: number) => void;
  unlockOpenSea: (reason: string) => void;

  // UI & persistence actions
  toggleLogbook: (open?: boolean) => void;
  toggleSettings: (open?: boolean) => void;
  toggleWorldMap: (open?: boolean) => void;
  toggleBountyBoard: (open?: boolean) => void;
  toggleAudioMuted: () => void;
  setMusicVolume: (volume: number) => void;
  setSfxVolume: (volume: number) => void;
  toggleMusicMuted: () => void;
  setGraphicsQuality: (q: GraphicsQuality) => void;
  setStoryWeatherStage: (stage: StoryWeatherStage) => void;
  tickAtmosphere: (dt: number, zoneId: ZoneId) => { thunderJustTriggered: boolean };
  setWorldTimeHours: (h: number) => void;
  advanceTimeToPhase: (phase: 'aube' | 'crepuscule') => void;
  setWeatherOverride: (w: WeatherId | 'auto') => void;
  setTimeScale: (s: 0 | 1 | 4) => void;
  setPointerLocked: (locked: boolean) => void;
  setInteractPrompt: (prompt: InteractPrompt | null) => void;
  addLogbookEntry: (entry: Omit<LogbookEntry, 'timestamp'>) => void;
  grantItem: (itemName: string) => void;
  pushToast: (text: string, tone?: ToastItem['tone']) => void;
  removeToast: (id: string) => void;
  syncHudVitals: (patch: {
    hp?: number;
    stamina?: number;
    spellReadyRatio?: number;
    counterWindowActive?: boolean;
    veilVisionActive?: boolean;
    boatSpeedKnots?: number;
    boatWaterPct?: number;
    boatRowFeedback?: '' | 'perfect' | 'good' | 'miss';
    boatSwellPhase?: number;
  }) => void;
  saveExpedition: (manual?: boolean) => void;
  resumeSavedExpedition: () => boolean;
  clearSaveAndReset: () => void;
  resetSlice: () => void;
}

let toastSeq = 0;
let regionBannerSeq = 0;
let rankUpBannerSeq = 0;
let veilPressureAccum = 0;
let lastAtmosphereSyncMs = 0;
let lastSyncedMinute = Math.floor(DEFAULT_START_HOUR * 60);

function formatLogTimestamp(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function resetRuntimeAtmosphere(
  hours = DEFAULT_START_HOUR,
  weather: WeatherId = 'crachin',
  keepOverride = false
): void {
  const h = normalizeHours(hours);
  runtimeState.atmosphere.worldTimeHours = h;
  runtimeState.atmosphere.weatherId = weather;
  runtimeState.atmosphere.targetWeatherId = weather;
  runtimeState.atmosphere.weatherBlend = 1;
  runtimeState.atmosphere.weatherTimer = 90;
  if (!keepOverride) {
    runtimeState.atmosphere.weatherOverride = 'auto';
  }
  runtimeState.atmosphere.lightningFlash = 0;
  runtimeState.atmosphere.lightningCooldown = 14;
  lastSyncedMinute = Math.floor(h * 60);
  lastAtmosphereSyncMs = 0;
}

function getInitialFreshState(classId: ClassId = 'passeur-ecume', difficulty: DifficultyId = 'veilleur') {
  const cls = CHARACTER_CLASSES[classId];
  return {
    screenPhase: 'title' as ScreenPhase,
    mode: 'EXPLORATION_FOOT' as GameMode,
    zoneId: 'crozon_rade' as ZoneId,
    activePlateId: null as PlateId | null,
    returnModeAfterScene: 'EXPLORATION_FOOT' as 'EXPLORATION_FOOT' | 'EXPLORATION_BOAT',
    classId,
    difficulty,
    lowestDifficultyUsed: difficulty,
    keyboardLayout: getKeyboardLayout(),
    seenTutorials: [] as TutorialId[],
    activeTutorialId: null as TutorialId | null,
    endingClimaxActive: false,
    hp: cls.stats.maxHp,
    maxHp: cls.stats.maxHp,
    stamina: cls.stats.maxStamina,
    maxStamina: cls.stats.maxStamina,
    xp: 0,
    rank: 1,
    spellReadyRatio: 1,
    counterWindowActive: false,
    veilVisionActive: false,
    veilPressure: 0,
    maxVeilTierThisCycle: 'crachin' as VeilTier,
    lanternOil: 100,
    lanternOn: true,
    boatHull: 3,
    boatBilge: 0,
    swellCombo: 0,
    unbankedHold: createEmptyUnbankedHold(6),
    havreUpgrades: createInitialHavreUpgrades(),
    unlockedSeaLanes: ['crozon_rade'] as ZoneId[],
    expeditionCycle: 0,
    lastExpeditionSummary: null as ExpeditionSummarySnapshot | null,
    boatSpeedKnots: 0,
    boatWaterPct: 0,
    boatRowFeedback: '' as '' | 'perfect' | 'good' | 'miss',
    boatSwellPhase: 0,
    menhirActivated: false,
    wraithsSpawned: false,
    banishedWraiths: false,
    skirmishDolmenCleared: false,
    bossDefeated: false,
    activeWraithCount: 0,
    arrivedByBoat: false,
    waterloggedBoat: false,
    openSeaUnlocked: false,
    breachCleared: false,
    barrowCleared: false,
    penHirCleared: false,
    yeunElezCleared: false,
    rochRuzCleared: false,
    bountyBoardRead: false,
    acceptedBounties: [] as BountyId[],
    hermitMet: false,
    braspartsBellRung: false,
    trueEndingArmed: false,
    storyWeatherStage: 'drizzle' as StoryWeatherStage,
    worldTimeHours: DEFAULT_START_HOUR,
    weatherId: 'crachin' as WeatherId,
    targetWeatherId: 'crachin' as WeatherId,
    weatherBlend: 1,
    weatherTimer: 90,
    weatherOverride: 'auto' as WeatherId | 'auto',
    timeScale: 1 as 0 | 1 | 4,
    lightningFlash: 0,
    beaconCutsceneActive: false,
    braspartsBellCutsceneActive: false,
    inventory: [] as string[],
    relics: [] as RelicId[],
    readSteles: [] as LoreSteleId[],
    discoveredRegions: ['hamlet'] as WorldRegionId[],
    discoveredFastTravel: ['ker_ys_quay', 'tavern_door'] as FastTravelId[],
    purifiedWaysides: [] as EncounterSiteId[],
    xpClaimedBounties: [] as BountyId[],
    consumables: createBaseConsumables(),
    forageMaterials: createEmptyMaterialInventory(),
    essenceYs: 0,
    harvestedForageIds: [] as string[],
    weaponUpgradeTier: 0 as WeaponUpgradeTier,
    claimedSeaSalvageIds: [] as SeaSalvageId[],
    discoveredCoveIds: [] as HiddenCoveId[],
    seaGuardianCleared: false,
    unlockedSecretIds: [] as string[],
    revealedSecretIds: [] as string[],
    standingStoneProgress: {} as Record<string, number[]>,
    lastOverworldSpellAt: 0,
    overworldSpellCooldown: 2500,
    activeNpcId: null as NpcId | null,
    npcs: createInitialNpcsMap(),
    collectedComebackIds: [...STARTER_COMEBACK_IDS],
    activeRoastBuff: null as 'verbe_tranchant' | 'risee_du_port' | null,
    salvageBonusPct: 0,
    breakBonusPct: 0,
    revealedPortolanSecrets: [] as string[],
    roastDuel: createInitialRoastDuel(),
    interactPrompt: null as InteractPrompt | null,
    logbookOpen: false,
    settingsOpen: false,
    worldMapOpen: false,
    bountyBoardOpen: false,
    sanctuaryCraftOpen: false,
    sanctuaryCraftSource: null as 'katell' | 'tavern' | 'ronan' | null,
    logbook: [] as LogbookEntry[],
    toasts: [] as ToastItem[],
    pointerLocked: false,
    audioMuted: false,
    graphicsQuality: 'high' as GraphicsQuality,
    musicVolume: 0.72,
    sfxVolume: 0.78,
    musicMuted: false,
    lastSavedAt: getSaveSummary()?.savedAt ?? null,
    activeRegionBanner: null,
    activeRankUpBanner: null,
    battle: createInitialBattleState(),
  };
}

function resetRuntimePositionsToSpawn(): void {
  veilPressureAccum = 0;
  const sp = getAnchor('crozon_rade', 'spawn_ker_ys') ?? { x: 32, z: 126, facing: 0.45 };
  const bt = getAnchor('crozon_rade', 'boat_start') ?? { x: 58, z: 102, facing: -0.7 };
  runtimeState.zoneId = 'crozon_rade';
  runtimeState.activePlateId = null;
  runtimeState.player.x = sp.x;
  runtimeState.player.z = sp.z;
  runtimeState.player.y = 0;
  runtimeState.player.vx = 0;
  runtimeState.player.vz = 0;
  runtimeState.player.facing = sp.facing ?? 0.45;
  runtimeState.player.yaw = sp.facing ?? 0.45;
  runtimeState.boat.x = bt.x;
  runtimeState.boat.z = bt.z;
  runtimeState.boat.vx = 0;
  runtimeState.boat.vz = 0;
  runtimeState.boat.facing = bt.facing ?? -0.7;
  runtimeState.boat.yaw = bt.facing ?? -0.7;
  runtimeState.boat.waterLevel = 0;
  runtimeState.lastSavedPlayerPos = { x: sp.x, z: sp.z };
}

export const useGameStore = create<GameStore>((set, get) => ({
  ...getInitialFreshState(),

  goToClassSelect: () => set({ screenPhase: 'class_select' }),
  returnToTitle: () => set({ screenPhase: 'title', activeNpcId: null, activePlateId: null }),

  startNewExpedition: (classId) => {
    const difficulty = get().difficulty;
    clearSavedExpedition();
    resetRuntimePositionsToSpawn();
    resetRuntimeAtmosphere(DEFAULT_START_HOUR, 'crachin', false);
    const fresh = getInitialFreshState(classId, difficulty);
    set({
      ...fresh,
      screenPhase: 'playing',
      mode: 'EXPLORATION_FOOT',
      lastSavedAt: Date.now(),
    });
    saveExpeditionToStorage(get(), runtimeState);
    get().pushToast(`${CHARACTER_CLASSES[classId].name} appareille au Havre de Ker-Ys.`, 'cyan');
  },

  continueSavedExpedition: () => get().resumeSavedExpedition(),
  skipOpeningPan: () => set({ screenPhase: 'playing', mode: 'EXPLORATION_FOOT' }),
  finishOpeningPan: () => set({ screenPhase: 'playing', mode: 'EXPLORATION_FOOT' }),

  setDifficulty: (d) =>
    set((s) => ({
      difficulty: d,
      lowestDifficultyUsed: pickLowerDifficulty(s.lowestDifficultyUsed, d),
    })),

  setKeyboardLayout: (l) => {
    setInputKeyboardLayout(l);
    set({ keyboardLayout: l });
  },

  triggerTutorial: (id) =>
    set((s) =>
      s.seenTutorials.includes(id) || s.activeTutorialId === id
        ? s
        : { activeTutorialId: id }
    ),

  markTutorialSeen: (id) =>
    set((s) => ({
      seenTutorials: s.seenTutorials.includes(id) ? s.seenTutorials : [...s.seenTutorials, id],
      activeTutorialId: s.activeTutorialId === id ? null : s.activeTutorialId,
    })),

  dismissActiveTutorial: () => {
    const id = get().activeTutorialId;
    if (id) get().markTutorialSeen(id);
  },

  selectClass: (classId) => {
    const cls = CHARACTER_CLASSES[classId];
    const maxHp = computeEffectiveMaxHp(classId, get().relics, get().rank);
    set({
      classId,
      hp: maxHp,
      maxHp,
      stamina: cls.stats.maxStamina,
      maxStamina: cls.stats.maxStamina,
    });
  },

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

  // ==========================================================================
  // DREDGE × DARKEST DUNGEON EXPEDITION LOOP
  // ==========================================================================

  adjustVeilPressure: (delta) => {
    const s = get();
    let adjusted = delta;
    if (delta > 0) {
      if (s.havreUpgrades.lighthouseLit) adjusted *= 0.8;
      if (s.havreUpgrades.prowLantern) adjusted *= 0.85;
      if (s.activeRoastBuff === 'verbe_tranchant') adjusted *= 0.9;
      if (s.activeRoastBuff === 'risee_du_port') adjusted *= 1.1;
    }
    const rawTotal = s.veilPressure + veilPressureAccum + adjusted;
    const clampedTotal = Math.max(0, Math.min(100, rawTotal));
    const next = Math.round(clampedTotal);
    veilPressureAccum = next === 0 || next === 100 ? 0 : clampedTotal - next;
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
    set({ boatHull: next, waterloggedBoat: next <= 1 });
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
    set({ boatHull: maxHull, boatBilge: 0, waterloggedBoat: false, boatWaterPct: 0 });
    get().pushToast('Coque calfatée à neuf !', 'cyan');
    return true;
  },

  setBoatMetrics: (patch) =>
    set((s) => ({
      boatBilge: patch.bilge !== undefined ? Math.max(0, Math.min(100, patch.bilge)) : s.boatBilge,
      boatWaterPct: patch.bilge !== undefined ? Math.max(0, Math.min(100, Math.round(patch.bilge))) : s.boatWaterPct,
      swellCombo: patch.swellCombo !== undefined ? Math.max(0, Math.min(3, patch.swellCombo)) : s.swellCombo,
      boatSpeedKnots: patch.speedKnots ?? s.boatSpeedKnots,
      boatRowFeedback: patch.rowFeedback ?? s.boatRowFeedback,
      boatSwellPhase: patch.swellPhase ?? s.boatSwellPhase,
    })),

  addToUnbankedHold: (payload) => {
    const s = get();
    const hold = s.unbankedHold;
    let remaining = Math.max(0, hold.maxSlots - getHoldUsedSlots(hold));
    let overflow = false;
    let storedEssence = 0;
    let nextEssence = hold.essenceYs;
    let nextMaterials = { ...hold.materials };
    const nextTrophies = [...hold.trophies];

    if (payload.essenceYs && payload.essenceYs > 0) {
      const bonus = s.salvageBonusPct > 0 ? Math.round((payload.essenceYs * s.salvageBonusPct) / 100) : 0;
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

    veilPressureAccum = 0;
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
      waterloggedBoat: false,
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
      get().pushToast('Passe maritime ouverte : Pointe de Pen-Hir déverrouillée sur le portulan !', 'amber');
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
      waterloggedBoat: true,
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

  // ==========================================================================
  // UNIFIED MULTI-NPC & ROAST DUEL SYSTEM
  // ==========================================================================

  openNpcDialogue: (npcId) =>
    set({
      activeNpcId: npcId,
      interactPrompt: null,
    }),

  closeNpcDialogue: () =>
    set((s) => ({
      activeNpcId: null,
      roastDuel: s.roastDuel.active ? createInitialRoastDuel() : s.roastDuel,
    })),

  startRoastDuel: (npcId) => {
    const s = get();
    const npcState = s.npcs[npcId];
    const profile = NPC_PROFILES[npcId];
    if (npcState && npcState.lastDuelCycle === s.expeditionCycle) {
      get().pushToast(`${profile.shortName} refuse une revanche avant votre prochaine sortie en rade.`, 'amber');
      return false;
    }
    const baseVolley =
      profile.volleys[s.expeditionCycle % profile.volleys.length] ?? profile.volleys[0];
    const volley = npcState?.cachedAiTaunt
      ? { ...baseVolley, text: npcState.cachedAiTaunt }
      : baseVolley;
    const startingFace = s.classId === 'barde-tisseur' ? 1 : 0;

    const fallbackCrowdLine =
      profile.ambientCrowdLine ||
      (profile.insidePlateId === 'yann_tavern'
        ? 'La salle retient son souffle autour du comptoir…'
        : profile.zoneId === 'pen_hir'
          ? 'Les embruns fouettent le grès tandis que le quai guette votre répartie…'
          : 'Le port retient son souffle sous le crachin…');

    set({
      activeNpcId: npcId,
      roastDuel: {
        active: true,
        npcId,
        round: 1,
        maxRounds: 3,
        face: startingFace,
        panacheUsed: false,
        panachePending: false,
        currentVolley: volley,
        crowdLine: npcState?.cachedCrowdHint || fallbackCrowdLine,
        lastNpcReply: '',
        lastStamp: null,
        result: null,
        usedCardIds: [],
      },
    });
    get().saveExpedition(false);
    return true;
  },

  triggerPanacheCheck: () =>
    set((s) =>
      s.roastDuel.active && !s.roastDuel.panacheUsed
        ? { roastDuel: { ...s.roastDuel, panachePending: true } }
        : s
    ),

  applyPanacheResult: (hit) =>
    set((s) =>
      s.roastDuel.active
        ? {
            roastDuel: {
              ...s.roastDuel,
              panacheUsed: true,
              panachePending: false,
              crowdLine: hit
                ? '« Quel aplomb ! Coup de Panache (+1) ! »'
                : '« La voix a légèrement chevroté… »',
            },
          }
        : s
    ),

  submitRoastCard: (cardId) => {
    const s = get();
    const duel = s.roastDuel;
    if (!duel.active || !duel.npcId || !duel.currentVolley || duel.result) return;

    const profile = NPC_PROFILES[duel.npcId];
    const npcState = s.npcs[duel.npcId];
    let card: ComebackCardDef | undefined = getComebackCardById(cardId);
    if (!card && cardId === 'ai_improvised' && npcState.cachedAiImprovisedCard) {
      const imp = npcState.cachedAiImprovisedCard;
      card = {
        id: 'ai_improvised',
        title: imp.title,
        line: imp.line,
        angles: imp.angles,
        weakSpotTags: imp.weakSpotTag ? [imp.weakSpotTag] : [],
        crowdCheer: '« Oh ! Quelle improvisation de comptoir ! »',
        crowdGroan: '« Un peu hasardeux pour un impromptu… »',
      };
    }
    if (!card) return;

    const panacheBonus = duel.panacheUsed && duel.crowdLine.includes('(+1)') ? 1 : 0;
    const evalRes = evaluateRoastChoice(
      card,
      duel.currentVolley,
      profile,
      s.classId,
      npcState.knownWeakSpots,
      panacheBonus
    );

    const nextFace = Math.max(-3, Math.min(3, duel.face + evalRes.faceDelta));
    const nextUsed = [...duel.usedCardIds, card.id];
    const nextWeakSpots =
      evalRes.weakSpotId && !npcState.knownWeakSpots.includes(evalRes.weakSpotId)
        ? [...npcState.knownWeakSpots, evalRes.weakSpotId]
        : npcState.knownWeakSpots;

    let result: 'win' | 'lose' | null = null;
    if (nextFace >= 3) result = 'win';
    else if (nextFace <= -3) result = 'lose';
    else if (duel.round >= duel.maxRounds) {
      result = nextFace >= 0 ? 'win' : 'lose';
    }

    const nextRound = result ? duel.round : duel.round + 1;
    const nextVolley = result
      ? duel.currentVolley
      : profile.volleys[(duel.round + s.expeditionCycle) % profile.volleys.length] ??
        duel.currentVolley;

    set({
      npcs: {
        ...s.npcs,
        [duel.npcId]: {
          ...npcState,
          knownWeakSpots: nextWeakSpots,
          mood: evalRes.stamp === 'touche' ? 'stunned' : evalRes.stamp === 'bide' ? 'smug' : 'amused',
        },
      },
      roastDuel: {
        ...duel,
        round: nextRound,
        face: nextFace,
        currentVolley: nextVolley,
        crowdLine: evalRes.crowdLine,
        lastNpcReply: result === 'win' ? profile.winReply : result === 'lose' ? profile.loseReply : evalRes.npcReply,
        lastStamp: evalRes.stamp,
        result,
        usedCardIds: nextUsed,
        panachePending: false,
      },
    });
  },

  finishRoastDuel: () => {
    const s = get();
    const duel = s.roastDuel;
    if (!duel.active || !duel.npcId || !duel.result) {
      set({ roastDuel: createInitialRoastDuel() });
      return;
    }

    const npcId = duel.npcId;
    const profile = NPC_PROFILES[npcId];
    const outcome = duel.result === 'win' ? profile.winOutcome : profile.loseOutcome;
    const nextNpcs: Record<NpcId, NpcRuntimeState> = { ...s.npcs };
    const current = { ...nextNpcs[npcId] };

    current.lastDuelCycle = s.expeditionCycle;
    if (duel.result === 'win') {
      current.roastWins += 1;
      current.reputation = Math.min(100, current.reputation + 18);
      current.mood = 'trusting';
      current.unlockedSecret = true;
    } else {
      current.roastLosses += 1;
      current.reputation = Math.max(-100, current.reputation - 10);
      current.mood = 'smug';
    }
    if (outcome.priceModDelta !== undefined) {
      current.activePriceMod = Math.max(0.5, Math.min(1.5, 1 + outcome.priceModDelta));
    }
    nextNpcs[npcId] = current;

    // Cross-NPC weak-spot disclosures
    if (outcome.revealWeakSpots) {
      for (const r of outcome.revealWeakSpots) {
        const target = { ...nextNpcs[r.npcId] };
        if (!target.knownWeakSpots.includes(r.weakSpotId)) {
          target.knownWeakSpots = [...target.knownWeakSpots, r.weakSpotId];
        }
        nextNpcs[r.npcId] = target;
      }
    }

    let nextCards = [...s.collectedComebackIds];
    if (outcome.grantCardIds) {
      for (const cid of outcome.grantCardIds) {
        if (!nextCards.includes(cid)) nextCards.push(cid);
      }
    }

    let nextSecrets = [...s.revealedPortolanSecrets];
    let nextRevealedWorldSecrets = [...s.revealedSecretIds];
    const pinsToReveal: string[] = [];
    if (outcome.revealSecretPin) pinsToReveal.push(outcome.revealSecretPin);
    if (outcome.revealSecretPins) pinsToReveal.push(...outcome.revealSecretPins);
    for (const pin of pinsToReveal) {
      if (!nextSecrets.includes(pin)) {
        nextSecrets.push(pin);
      }
      if (getWorldSecretById(pin) && !nextRevealedWorldSecrets.includes(pin)) {
        nextRevealedWorldSecrets.push(pin);
      }
    }

    let nextConsumables = s.consumables;
    if (outcome.grantConsumableId) {
      nextConsumables = addConsumable(nextConsumables, outcome.grantConsumableId, 1);
    }
    let nextMaterials = s.forageMaterials;
    if (outcome.loseAppleOrCider) {
      if (nextConsumables.cidre_ker_ys > 0) {
        nextConsumables = { ...nextConsumables, cidre_ker_ys: nextConsumables.cidre_ker_ys - 1 };
      } else if (nextMaterials.pommes_ker_ys > 0) {
        nextMaterials = { ...nextMaterials, pommes_ker_ys: nextMaterials.pommes_ker_ys - 1 };
      }
    }

    let nextHull = s.boatHull;
    if (outcome.freeHullRepair) {
      nextHull = getMaxBoatHull(s.havreUpgrades);
    }

    set({
      npcs: nextNpcs,
      collectedComebackIds: nextCards,
      revealedPortolanSecrets: nextSecrets,
      revealedSecretIds: nextRevealedWorldSecrets,
      consumables: nextConsumables,
      forageMaterials: nextMaterials,
      boatHull: nextHull,
      salvageBonusPct: s.salvageBonusPct + (outcome.bonusSalvagePct ?? 0),
      breakBonusPct: s.breakBonusPct + (outcome.bonusBreakPct ?? 0),
      activeRoastBuff: outcome.grantGlobalBuff ?? s.activeRoastBuff,
      lastExpeditionSummary: s.lastExpeditionSummary
        ? { ...s.lastExpeditionSummary, lastRoastNpcId: npcId, lastRoastResult: duel.result }
        : {
            cycle: s.expeditionCycle,
            shipwrecked: false,
            bossDefeated: s.bossDefeated,
            maxVeilTier: s.maxVeilTierThisCycle,
            essenceBanked: 0,
            essenceLost: 0,
            materialsBankedCount: 0,
            materialsLostCount: 0,
            lastRoastNpcId: npcId,
            lastRoastResult: duel.result,
            timestamp: Date.now(),
          },
      roastDuel: createInitialRoastDuel(),
    });

    eventBus.emit('ROAST_DUEL_ENDED', { npcId, result: duel.result });
    get().pushToast(
      `${duel.result === 'win' ? 'Victoire !' : 'Défaite !'} ${outcome.summary}`,
      duel.result === 'win' ? 'cyan' : 'amber'
    );
    get().saveExpedition(false);
  },

  closeRoastDuel: () => set({ roastDuel: createInitialRoastDuel() }),

  applyBanterBatchResults: (batch) =>
    set((s) => {
      const nextNpcs: Record<NpcId, NpcRuntimeState> = { ...s.npcs };
      for (const npcId of ALL_NPC_IDS) {
        const item = batch.items[npcId];
        if (!item) continue;
        nextNpcs[npcId] = {
          ...nextNpcs[npcId],
          cachedAiTaunt: item.taunt,
          cachedCrowdHint: item.crowdHint,
          cachedAiImprovisedCard: item.improvisedCard,
        };
      }
      return { npcs: nextNpcs };
    }),

  // ==========================================================================
  // COMBAT & 2.5D BATTLE STAGE
  // ==========================================================================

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

    runtimeState.activePlateId = plateId;
    runtimeState.battle.plateId = plateId;
    runtimeState.battle.heroPose = 'idle';
    runtimeState.battle.enemyPoses = ['idle', 'idle', 'idle'];
    runtimeState.battle.impactFrameTimer = 0;
    runtimeState.battle.zoomPulse = 0;
    runtimeState.battle.slashVfx = { active: false, targetIndex: 0, color: '#4cf2df', timer: 0 };
    runtimeState.battle.heroAnim = 'idle';
    runtimeState.battle.enemyAnims = enemies.map(() => 'idle');
    runtimeState.battle.enemyAnimTimers = enemies.map(() => 0);
    runtimeState.battle.activeEnemyIndex = 0;
    runtimeState.battle.cinematic = createIdleBattleCinematic();

    set({
      mode: 'BATTLE_25D',
      activePlateId: plateId,
      returnModeAfterScene: returnMode,
      activeNpcId: null,
      interactPrompt: null,
      battle: {
        ...createInitialBattleState(),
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
        ap: Math.max(2, Math.min(6, startAp)),
        shieldHp: s.relics.includes('tourbe_yeun') ? 24 : 0,
        lanternHealChargesLeft: LANTERN_HEAL_MAX_CHARGES + (s.havreUpgrades.apothecarySatchel ? 1 : 0),
        playerAfflictions: site?.afflictionId === 'brulure_sel' || site?.afflictionId === 'froid_marais' ? [site.afflictionId] : [],
        returnModeAfterBattle: returnMode,
        enemies,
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

    if (!victory) {
      set({ battle: createInitialBattleState() });
      get().triggerSoftShipwreck();
      return;
    }

    const site = b.waysideSiteId ? getEncounterSiteById(b.waysideSiteId) : undefined;
    const firstClear = b.waysideSiteId ? !s.purifiedWaysides.includes(b.waysideSiteId) : true;
    const nextPurified =
      b.waysideSiteId && firstClear ? [...s.purifiedWaysides, b.waysideSiteId] : s.purifiedWaysides;
    const essenceReward = site ? (firstClear ? site.essenceYs : Math.max(1, Math.floor(site.essenceYs * 0.5))) : b.isBossEncounter ? 5 : 2;
    const xpReward = site ? (firstClear ? site.xpReward : Math.round(site.xpReward * 0.45)) : b.isBossEncounter ? XP_REWARDS.bossSonneur : 90;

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
      get().pushToast('Le Sonneur Englouti tombe ! Rentrez banquer au Havre pour ouvrir Pen-Hir !', 'amber');
    }
    eventBus.emit('BATTLE_ENDED', { victory: true, isStoryEncounter: b.isStoryEncounter });
    get().saveExpedition(false);
  },

  retreatFromBattle: () => {
    const s = get();
    if (!s.battle.active) return;
    const returnMode = s.battle.returnModeAfterBattle;
    const hold = s.unbankedHold;
    const lostEssence = Math.ceil(hold.essenceYs * 0.25);
    const nextMaterials = createEmptyMaterialInventory();
    for (const id of FORAGE_MATERIAL_IDS) {
      const qty = hold.materials[id] ?? 0;
      nextMaterials[id] = Math.max(0, qty - Math.ceil(qty * 0.25));
    }

    runtimeState.activePlateId = null;
    set({
      mode: returnMode,
      activePlateId: null,
      battle: createInitialBattleState(),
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
      battle: { ...s.battle, selectedTargetIndex: Math.max(0, Math.min(s.battle.enemies.length - 1, index)) },
    })),

  // ==========================================================================
  // WORLD, CRAFT, SECRETS & NAVIGATION ACTIONS
  // ==========================================================================

  harvestForageNode: (nodeId) => {
    const s = get();
    if (s.harvestedForageIds.includes(nodeId)) return false;
    const node = getForageNodeById(nodeId);
    if (!node) return false;
    get().addToUnbankedHold({ materials: { [node.materialId]: node.yieldQty } });
    set({ harvestedForageIds: [...s.harvestedForageIds, nodeId] });
    get().pushToast(`+${node.yieldQty} ${FORAGE_MATERIALS[node.materialId].shortLabel} en cale.`, 'cyan');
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
    get().adjustVeilPressure(6);
    get().pushToast(`Épave récupérée : ${node.title} (+${node.essenceYs} Essence en cale)`, 'cyan');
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
    get().pushToast(`Crique secrète découverte : ${cove.title} !`, 'amber');
    return true;
  },

  triggerSeaGuardianBattle: () => {
    get().startBattle('sea_guardian', 'sea_guardian');
    get().pushToast(SEA_GUARDIAN_BUOY.encounterTitle, 'danger');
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

  boardBoat: () => {
    const z = get().zoneId;
    set({ mode: 'EXPLORATION_BOAT', activeNpcId: null, interactPrompt: null });
    eventBus.emit('BOAT_BOARDED', undefined);
    get().pushToast(
      `Barque à flot — cap sur ${ZONES[z]?.title ?? 'la rade'}.`,
      'cyan'
    );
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
    set({ mode: 'EXPLORATION_FOOT', arrivedByBoat: true, interactPrompt: null });
    eventBus.emit('BOAT_DOCKED', { pier });
    if (pier === 'pier_ker_ys') {
      get().bankExpeditionHaul();
    }
  },

  completeMenhirRitual: (perfectCount) => {
    veilPressureAccum = 0;
    const prevTier = getVeilTier(get().veilPressure);
    const nextVeil = Math.max(75, get().veilPressure);
    set({
      menhirActivated: true,
      wraithsSpawned: true,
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

  grantRelic: (id) => {
    const s = get();
    if (s.relics.includes(id)) return;
    const nextRelics = [...s.relics, id];
    const nextMaxHp = computeEffectiveMaxHp(s.classId, nextRelics, s.rank);
    set({ relics: nextRelics, maxHp: nextMaxHp, hp: Math.min(nextMaxHp, s.hp + 15) });
    eventBus.emit('RELIC_GRANTED', { relicId: id, name: RELICS_CATALOG[id].name });
    get().pushToast(`Relique obtenue : ${RELICS_CATALOG[id].name}`, 'amber');
  },

  grantXp: (amount, sourceLabel) => {
    const s = get();
    const prevRank = s.rank;
    const nextXp = Math.max(0, Math.floor(s.xp + amount));
    const nextRank = computeRankFromXp(nextXp);
    const rankedUp = nextRank > prevRank;
    const nextMaxHp = computeEffectiveMaxHp(s.classId, s.relics, nextRank);
    set({
      xp: nextXp,
      rank: nextRank,
      maxHp: nextMaxHp,
      hp: rankedUp ? nextMaxHp : Math.min(nextMaxHp, s.hp),
      activeRankUpBanner: rankedUp
        ? {
            rank: nextRank,
            title: `Rang ${nextRank}`,
            subtitle: nextRank === 3 ? CLASS_MASTERIES[s.classId].name : sourceLabel ?? 'Veilleur aguerri',
            seq: ++rankUpBannerSeq,
          }
        : s.activeRankUpBanner,
    });
    if (rankedUp) {
      eventBus.emit('RANK_UP', { prevRank, nextRank, title: `Rang ${nextRank}` });
    }
    return { rankedUp, prevRank, nextRank };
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

  restAtSanctuary: (source) => {
    get().bankExpeditionHaul();
    get().pushToast(
      source === 'katell' ? 'Foyer de Katell : repos et potions refaites.' : 'Sanctuaire : repos apaisant.',
      'cyan'
    );
  },

  acceptBounty: (id) => {
    const s = get();
    if (s.acceptedBounties.includes(id)) return;
    set({ acceptedBounties: [...s.acceptedBounties, id], bountyBoardRead: true });
    eventBus.emit('BOUNTY_ACCEPTED', { bountyId: id, title: BOUNTIES_CATALOG[id].title });
  },

  acceptAllBounties: () =>
    set({ acceptedBounties: BOUNTY_LIST.map((b) => b.id), bountyBoardRead: true }),

  damagePlayer: (amount) =>
    set((s) => ({ hp: Math.max(0, Math.round(s.hp - amount)) })),

  healPlayer: (amount) =>
    set((s) => ({ hp: Math.min(s.maxHp, Math.round(s.hp + amount)) })),

  unlockOpenSea: (reason) => {
    set({ openSeaUnlocked: true });
    eventBus.emit('OPEN_SEA_UNLOCKED', { reason });
  },

  toggleLogbook: (open) => set((s) => ({ logbookOpen: open ?? !s.logbookOpen })),
  toggleSettings: (open) => set((s) => ({ settingsOpen: open ?? !s.settingsOpen })),
  toggleWorldMap: (open) => set((s) => ({ worldMapOpen: open ?? !s.worldMapOpen })),
  toggleBountyBoard: (open) => set((s) => ({ bountyBoardOpen: open ?? !s.bountyBoardOpen })),
  toggleAudioMuted: () => set((s) => ({ audioMuted: !s.audioMuted })),
  setMusicVolume: (volume) => set({ musicVolume: Math.max(0, Math.min(1, volume)) }),
  setSfxVolume: (volume) => set({ sfxVolume: Math.max(0, Math.min(1, volume)) }),
  toggleMusicMuted: () => set((s) => ({ musicMuted: !s.musicMuted })),
  setGraphicsQuality: (q) => set({ graphicsQuality: q }),
  setStoryWeatherStage: (stage) => set({ storyWeatherStage: stage }),
  tickAtmosphere: (dt, zoneId) => {
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(0.25, dt)) : 0;
    const rt = runtimeState.atmosphere;
    let thunderJustTriggered = false;

    if (safeDt > 0) {
      // Advance world clock (DAY_CYCLE_REAL_SECONDS real seconds = 24 in-game hours)
      if (rt.timeScale > 0) {
        rt.worldTimeHours = normalizeHours(
          rt.worldTimeHours + (safeDt * rt.timeScale * 24) / DAY_CYCLE_REAL_SECONDS
        );
      }

      // Advance weather transitions when in Auto mode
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

      // Decay lightning flash rapidly for crisp storm silhouettes
      if (rt.lightningFlash > 0) {
        const decaySpeed = rt.lightningFlash > 0.5 ? 4.2 : 2.6;
        rt.lightningFlash = Math.max(0, rt.lightningFlash - safeDt * decaySpeed);
      }

      // Trigger occasional lightning bolts during grain storms (every 10-22s)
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

    // Throttled Zustand sync (~2 Hz or integer minute rollover) to prevent 60fps React re-renders
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const currentMinute = Math.floor(rt.worldTimeHours * 60 + 1e-6);
    const st = get();
    const weatherChanged =
      st.weatherId !== rt.weatherId ||
      st.targetWeatherId !== rt.targetWeatherId ||
      st.weatherOverride !== rt.weatherOverride;
    if (weatherChanged || currentMinute !== lastSyncedMinute || nowMs - lastAtmosphereSyncMs >= 500) {
      if (
        weatherChanged ||
        currentMinute !== lastSyncedMinute ||
        Math.abs(st.weatherBlend - rt.weatherBlend) >= 0.05 ||
        Math.abs(st.worldTimeHours - rt.worldTimeHours) >= 1 / 60
      ) {
        lastSyncedMinute = currentMinute;
        lastAtmosphereSyncMs = nowMs;
        set({
          worldTimeHours: rt.worldTimeHours,
          weatherId: rt.weatherId,
          targetWeatherId: rt.targetWeatherId,
          weatherBlend: rt.weatherBlend,
          weatherTimer: rt.weatherTimer,
          weatherOverride: rt.weatherOverride,
          lightningFlash: rt.lightningFlash,
        });
      }
    }

    return { thunderJustTriggered };
  },
  setWorldTimeHours: (h) => {
    const norm = normalizeHours(h);
    runtimeState.atmosphere.worldTimeHours = norm;
    lastSyncedMinute = Math.floor(norm * 60 + 1e-6);
    lastAtmosphereSyncMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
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
    lastAtmosphereSyncMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  },
  setTimeScale: (s) => {
    runtimeState.atmosphere.timeScale = s;
    set({ timeScale: s });
  },
  setPointerLocked: (locked) => set({ pointerLocked: locked }),
  setInteractPrompt: (prompt) => set({ interactPrompt: prompt }),

  addLogbookEntry: (entry) =>
    set((s) => {
      if (s.logbook.some((e) => e.id === entry.id)) return s;
      eventBus.emit('LOGBOOK_UPDATED', { title: entry.title });
      return {
        logbook: [{ ...entry, timestamp: formatLogTimestamp() }, ...s.logbook].slice(0, 64),
      };
    }),

  grantItem: (itemName) =>
    set((s) =>
      s.inventory.includes(itemName) ? s : { inventory: [...s.inventory, itemName] }
    ),

  pushToast: (text, tone = 'info') => {
    const id = `toast-${++toastSeq}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
    if (typeof window !== 'undefined') {
      window.setTimeout(() => get().removeToast(id), 4200);
    }
  },

  removeToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  syncHudVitals: (patch) => set((s) => ({ ...s, ...patch })),

  saveExpedition: (manual = false) => {
    const saved = saveExpeditionToStorage(get(), runtimeState);
    if (saved) {
      set({ lastSavedAt: saved.savedAt });
      eventBus.emit('GAME_SAVED', { manual });
      if (manual) get().pushToast('Partie sauvegardée.', 'cyan');
    }
  },

  resumeSavedExpedition: () => {
    const data = loadSavedExpedition();
    if (!data) return false;
    veilPressureAccum = 0;
    setInputKeyboardLayout(data.keyboardLayout);
    runtimeState.zoneId = data.zoneId;
    runtimeState.activePlateId = null;
    runtimeState.player.x = data.player.x;
    runtimeState.player.z = data.player.z;
    runtimeState.player.facing = data.player.facing;
    runtimeState.player.yaw = data.player.facing;
    runtimeState.boat.x = data.boat.x;
    runtimeState.boat.z = data.boat.z;
    runtimeState.boat.facing = data.boat.facing;
    runtimeState.boat.yaw = data.boat.facing;
    runtimeState.boat.waterLevel = data.boat.waterLevel;
    resetRuntimeAtmosphere(data.worldTimeHours, data.weatherId, false);

    set({
      ...data,
      screenPhase: 'playing',
      activePlateId: null,
      activeNpcId: null,
      targetWeatherId: data.weatherId,
      weatherBlend: 1,
      weatherTimer: 90,
      weatherOverride: 'auto',
      timeScale: runtimeState.atmosphere.timeScale,
      lightningFlash: 0,
      roastDuel: createInitialRoastDuel(),
      battle: createInitialBattleState(),
      unbankedHold: createEmptyUnbankedHold(getMaxHoldSlots(data.havreUpgrades)),
      maxStamina: CHARACTER_CLASSES[data.classId].stats.maxStamina,
      lastSavedAt: data.savedAt,
    });
    return true;
  },

  clearSaveAndReset: () => {
    clearSavedExpedition();
    resetRuntimePositionsToSpawn();
    resetRuntimeAtmosphere(DEFAULT_START_HOUR, 'crachin', false);
    runtimeState.atmosphere.timeScale = 1;
    set({ ...getInitialFreshState(), lastSavedAt: null });
  },

  resetSlice: () => {
    resetRuntimePositionsToSpawn();
    resetRuntimeAtmosphere(DEFAULT_START_HOUR, 'crachin', false);
    runtimeState.atmosphere.timeScale = 1;
    set(getInitialFreshState(get().classId, get().difficulty));
  },
}));
