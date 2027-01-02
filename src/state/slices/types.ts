import type { StateCreator } from 'zustand';
import {
  DEFAULT_START_HOUR,
  type WeatherId,
  normalizeHours,
} from '../../config/atmosphere';
import type { BountyId } from '../../config/bounties';
import type { ClassId } from '../../config/classes';
import { loadCombatAccessibilityMode } from '../../config/combatAccessibility';
import type {
  CombatStatusInstance,
  CombatVfxId,
  ElementalReactionId,
} from '../../config/combatDomains';
import type {
  CombatAccessibilityMode,
  CombatDomainId,
} from '../../config/combatSnapshot';
import {
  type ConsumableId,
  type ConsumableInventory,
  LANTERN_HEAL_MAX_CHARGES,
} from '../../config/consumables';
import type { DifficultyId } from '../../config/difficulty';
import type { PostureId } from '../../config/postures';
import {
  type ShipActionId,
  createInitialShipCooldowns,
} from '../../config/shipActions';
import {
  ESSENCE_YS_MAX,
  FORAGE_MATERIAL_IDS,
  type ForageMaterialId,
  type MaterialInventory,
  addMaterial,
  createEmptyMaterialInventory,
} from '../../config/foraging';
import type {
  BrewRecipeId,
  CraftCost,
  WeaponUpgradeTier,
} from '../../config/forging';
import type {
  BanterBatchResultPayload,
  ExpeditionSummarySnapshot,
  NpcRuntimeState,
  RoastDuelState,
} from '../../config/npcProfiles';
import type { AfflictionId, RelicId } from '../../config/relics';
import type { HiddenCoveId, SeaSalvageId } from '../../config/seaEvents';
import {
  type AnchorId,
  type EncounterSiteId,
  type EnemyArchetypeId,
  type FastTravelId,
  type LoreSteleId,
  type NpcId,
  type PierId,
  type PlateId,
  type WorldRegionId,
  type ZoneId,
  getAnchor,
} from '../../config/worldContract';
import type { KeyboardLayout } from '../../engine/input/inputManager';

export type { KeyboardLayout };

export type SaveSlotId = 'auto' | 'slot-1' | 'slot-2' | 'slot-3';
export type ScreenPhase = 'title' | 'class_select' | 'opening_pan' | 'playing';
export type TutorialId = 'movement' | 'interact' | 'cidre' | 'boat' | 'combat_defense';
export type OverworldSpellKind = 'ronces' | 'granit' | 'brume' | 'chant';
export type GameMode = 'EXPLORATION_FOOT' | 'EXPLORATION_BOAT' | 'SCENE_25D' | 'BATTLE_25D';
export type VeilTier = 'crachin' | 'grain' | 'glas';
export type GraphicsQuality = 'low' | 'medium' | 'high';
export type BattleAttackKind = 'parryable' | 'crimson_unblockable' | 'counter_spell';
export type BattleEncounterKind =
  | 'wayside' | 'breach' | 'boss' | 'barrow' | 'pen_hir'
  | 'yeun_elez' | 'roch_ruz' | 'sea_guardian' | 'skirmish_dolmen';
export type BattleEnemyIntentKind =
  | 'attack'
  | 'chant_bolster'
  | 'guard_stance'
  | 'charged_spell'
  | 'ally_heal';
export type CombatAction =
  | 'idle' | 'light_attack' | 'heavy_attack' | 'guard' | 'parry_success' | 'dodge' | 'spell';
export type BattlePhase =
  | 'INTRO' | 'PLAYER_MENU' | 'PLAYER_QTE' | 'PLAYER_ANIM'
  | 'ENEMY_INTRO' | 'ENEMY_TELEGRAPH' | 'COUNTER_ANIM' | 'VICTORY' | 'DEFEAT';
export type BattleCameraCue =
  | 'hero_shoulder' | 'action_closeup' | 'enemy_focus' | 'parry_counter' | 'wide_dramatic';
export type BattleHeroAnim = 'idle' | 'lunge' | 'cast' | 'parry' | 'dodge' | 'counter' | 'hurt';
export type BattleEnemyAnim = 'idle' | 'windup' | 'strike' | 'hurt' | 'stagger' | 'roar' | 'dead';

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
  statuses?: CombatStatusInstance[];
  discoveredWeaknesses?: CombatDomainId[];
  primaryDomain?: CombatDomainId;
  chargingSpellTurns?: number;
  chargingSpellName?: string | null;
  interruptible?: boolean;
}

export type BattleCinematicKind =
  | 'none'
  | 'basic_attack'
  | 'skill'
  | 'parry_counter'
  | 'enemy_lunge'
  | 'lantern_heal'
  | 'consumable'
  | 'ship_action'
  | 'posture_shift'
  | 'interrupt_counter';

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
  tone: 'damage' | 'crit' | 'break' | 'heal' | 'parry' | 'reaction' | 'status' | 'interrupt' | 'ship';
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
  activePostureId: PostureId;
  postureChangedThisTurn: boolean;
  accessibilityMode: CombatAccessibilityMode;
  shipActionCooldowns: Record<ShipActionId, number>;
  seaFogActive: boolean;
  helmEvasionActive: boolean;
  deckJoustAvailable: boolean;
  deckJoustRequested: boolean;
  lastReactionLabel: string | null;
  pendingAction: {
    type: 'attack' | 'skill' | 'guard' | 'heal' | 'consumable' | 'ship_action';
    skillId?: string;
    consumableId?: ConsumableId;
    shipActionId?: ShipActionId;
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
    interruptWindowStart?: number;
    interruptWindowEnd?: number;
    domain?: CombatDomainId;
    beatResolved: boolean;
    beatOutcome: '' | 'parry' | 'dodge' | 'interrupt' | 'hit';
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
    maxAp: 8,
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
    activePostureId: 'rempart_granit',
    postureChangedThisTurn: false,
    accessibilityMode: loadCombatAccessibilityMode(),
    shipActionCooldowns: createInitialShipCooldowns(),
    seaFogActive: false,
    helmEvasionActive: false,
    deckJoustAvailable: false,
    deckJoustRequested: false,
    lastReactionLabel: null,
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

export function getModifiedCost(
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

export function addEssence(current: number, delta: number): number {
  return Math.max(0, Math.min(ESSENCE_YS_MAX, Math.floor(current + delta)));
}

export function applyMaterialRewards(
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

// ============================================================================
// HIGH-FREQUENCY MUTABLE RUNTIME STATE (60fps renderer, zero React re-renders)
// ============================================================================

const spawnAnchor = getAnchor('crozon_rade', 'spawn_ker_ys') ?? { x: 32, z: 126, facing: 0.45 };
const boatAnchor = getAnchor('crozon_rade', 'boat_start') ?? { x: 58, z: 102, facing: -0.7 };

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
    plateId: 'dolmen_combat' as Extract<PlateId, 'dolmen_combat' | 'sea_battle' | 'pen_hir_combat'>,
    heroPose: 'idle' as string,
    enemyPoses: ['idle', 'idle', 'idle'] as [string, string, string],
    impactFrameTimer: 0,
    impactFrameTone: 'gold' as 'gold' | 'crimson' | 'cyan' | 'ink',
    zoomPulse: 0,
    slashVfx: {
      active: false,
      targetIndex: 0,
      color: '#4cf2df',
      timer: 0,
    },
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
    activePostureId: 'rempart_granit' as PostureId,
    postureAuraColor: '#c8a668',
    telegraphTone: 'none' as 'none' | 'gold' | 'crimson' | 'cyan',
    telegraphProgress: 0,
    telegraphEnemyIndex: 0,
    seaSwellPhase: 0,
    seaBoatTier: 'barque' as 'barque' | 'chaloupe' | 'cotre',
    seaSprayIntensity: 0.35,
    vfxQueue: [] as Array<{
      id: number;
      vfxId: CombatVfxId;
      domain: CombatDomainId;
      target: 'hero' | 'enemy0' | 'enemy1' | 'enemy2' | 'all_enemies' | 'stage';
      colorHex?: string;
      intensity?: number;
      label?: string;
    }>,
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

export const sliceRuntimeCounters = {
  veilPressureAccum: 0,
  lastAtmosphereSyncMs: 0,
  lastSyncedMinute: Math.floor(DEFAULT_START_HOUR * 60),
  playTimeAccumSec: 0,
};

export function resetRuntimeAtmosphere(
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
  sliceRuntimeCounters.lastSyncedMinute = Math.floor(h * 60);
  sliceRuntimeCounters.lastAtmosphereSyncMs = 0;
}

export function resetRuntimePositionsToSpawn(): void {
  sliceRuntimeCounters.veilPressureAccum = 0;
  sliceRuntimeCounters.playTimeAccumSec = 0;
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

// ============================================================================
// SLICE INTERFACES & COMBINED STORE TYPE
// ============================================================================

export interface WorldSlice {
  mode: GameMode;
  zoneId: ZoneId;
  activePlateId: PlateId | null;
  returnModeAfterScene: 'EXPLORATION_FOOT' | 'EXPLORATION_BOAT';
  playTimeSec: number;
  menhirActivated: boolean;
  banishedWraiths: boolean;
  skirmishDolmenCleared: boolean;
  bossDefeated: boolean;
  activeWraithCount: number;
  breachCleared: boolean;
  barrowCleared: boolean;
  penHirCleared: boolean;
  yeunElezCleared: boolean;
  rochRuzCleared: boolean;
  braspartsBellRung: boolean;
  trueEndingArmed: boolean;
  worldTimeHours: number;
  weatherId: WeatherId;
  targetWeatherId: WeatherId;
  weatherBlend: number;
  weatherTimer: number;
  weatherOverride: WeatherId | 'auto';
  timeScale: 0 | 1 | 4;
  lightningFlash: number;
  readSteles: LoreSteleId[];
  discoveredRegions: WorldRegionId[];
  discoveredFastTravel: FastTravelId[];
  purifiedWaysides: EncounterSiteId[];
  unlockedSecretIds: string[];
  revealedSecretIds: string[];
  standingStoneProgress: Record<string, number[]>;
  lastOverworldSpellAt: number;
  overworldSpellCooldown: number;
  activeRegionBanner: {
    id: WorldRegionId;
    title: string;
    subtitle: string;
    seq: number;
  } | null;

  setMode: (mode: GameMode) => void;
  enterScenePlate: (plateId: PlateId) => void;
  exitScenePlate: () => void;
  triggerOverworldSpell: () => {
    triggered: boolean;
    revealedSecretIds: string[];
    shatteredSecretIds: string[];
  };
  unlockWorldSecret: (secretId: string) => boolean;
  attuneStandingStone: (
    secretId: string,
    stoneIndex: number
  ) => 'progress' | 'reset' | 'completed' | 'already_unlocked';
  completeMenhirRitual: (perfectCount: number) => void;
  completePenHirSeal: () => void;
  markSteleRead: (id: LoreSteleId) => void;
  discoverRegion: (id: WorldRegionId) => void;
  discoverFastTravel: (id: FastTravelId) => void;
  travelToZone: (targetZoneId: ZoneId, anchorId?: AnchorId) => boolean;
  fastTravelTo: (id: FastTravelId) => void;
  tickAtmosphere: (dt: number, zoneId: ZoneId) => { thunderJustTriggered: boolean };
  setWorldTimeHours: (h: number) => void;
  advanceTimeToPhase: (phase: 'aube' | 'crepuscule') => void;
  setWeatherOverride: (w: WeatherId | 'auto') => void;
  setTimeScale: (s: 0 | 1 | 4) => void;
}

export interface HeroSlice {
  classId: ClassId;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  xp: number;
  rank: number;
  spellReadyRatio: number;
  inventory: string[];
  relics: RelicId[];
  weaponUpgradeTier: WeaponUpgradeTier;
  activeRankUpBanner: {
    rank: number;
    title: string;
    subtitle: string;
    seq: number;
  } | null;

  selectClass: (classId: ClassId) => void;
  grantRelic: (id: RelicId) => void;
  grantXp: (
    amount: number,
    sourceLabel?: string
  ) => { rankedUp: boolean; prevRank: number; nextRank: number };
  damagePlayer: (amount: number) => void;
  healPlayer: (amount: number) => void;
  grantItem: (itemName: string) => void;
  syncHudVitals: (patch: {
    hp?: number;
    stamina?: number;
    spellReadyRatio?: number;
    boatSpeedKnots?: number;
    boatWaterPct?: number;
    boatRowFeedback?: '' | 'perfect' | 'good' | 'miss';
    boatSwellPhase?: number;
  }) => void;
}

export interface EconomySlice {
  consumables: ConsumableInventory;
  forageMaterials: MaterialInventory;
  essenceYs: number;
  ecus: number;
  harvestedForageIds: string[];
  unbankedHold: UnbankedHoldState;
  havreUpgrades: HavreUpgradesState;
  expeditionCycle: number;
  lastExpeditionSummary: ExpeditionSummarySnapshot | null;
  sanctuaryCraftOpen: boolean;
  sanctuaryCraftSource: 'katell' | 'tavern' | 'ronan' | null;

  addToUnbankedHold: (payload: {
    essenceYs?: number;
    materials?: Partial<Record<ForageMaterialId, number>>;
    trophy?: string;
  }) => { storedEssence: number; overflow: boolean };
  bankExpeditionHaul: () => ExpeditionSummarySnapshot;
  triggerSoftShipwreck: () => ExpeditionSummarySnapshot;
  getHavreUpgradeCost: (id: HavreUpgradeId) => CraftCost;
  purchaseHavreUpgrade: (id: HavreUpgradeId) => boolean;
  harvestForageNode: (nodeId: string) => boolean;
  openSanctuaryCraft: (source: 'katell' | 'tavern' | 'ronan') => void;
  closeSanctuaryCraft: () => void;
  brewConsumable: (recipeId: BrewRecipeId) => boolean;
  forgeWeaponUpgrade: () => boolean;
  useExplorationCidre: () => boolean;
  consumeBattleItem: (id: ConsumableId) => boolean;
  restAtSanctuary: (source: 'katell' | 'tavern' | 'ronan') => void;
}

export interface QuestSlice {
  bountyBoardRead: boolean;
  acceptedBounties: BountyId[];
  xpClaimedBounties: BountyId[];
  logbook: LogbookEntry[];
  seenTutorials: TutorialId[];
  activeTutorialId: TutorialId | null;

  acceptBounty: (id: BountyId) => void;
  acceptAllBounties: () => void;
  addLogbookEntry: (entry: Omit<LogbookEntry, 'timestamp'>) => void;
  triggerTutorial: (id: TutorialId) => void;
  markTutorialSeen: (id: TutorialId) => void;
  dismissActiveTutorial: () => void;
}

export interface RoastSlice {
  activeNpcId: NpcId | null;
  npcs: Record<NpcId, NpcRuntimeState>;
  collectedComebackIds: string[];
  activeRoastBuff: 'verbe_tranchant' | 'risee_du_port' | null;
  salvageBonusPct: number;
  breakBonusPct: number;
  revealedPortolanSecrets: string[];
  roastDuel: RoastDuelState;

  openNpcDialogue: (npcId: NpcId) => void;
  closeNpcDialogue: () => void;
  startRoastDuel: (npcId: NpcId) => boolean;
  triggerPanacheCheck: () => void;
  applyPanacheResult: (hit: boolean) => void;
  submitRoastCard: (cardId: string) => void;
  finishRoastDuel: () => void;
  closeRoastDuel: () => void;
  applyBanterBatchResults: (batch: BanterBatchResultPayload) => void;
}

export interface BattleSlice {
  battle: BattleState;

  startBattle: (arg: boolean | BattleEncounterKind, waysideSiteId?: EncounterSiteId) => void;
  startWaysideBattle: (siteId: EncounterSiteId) => void;
  endBattle: (victory: boolean) => void;
  retreatFromBattle: () => void;
  setBattleState: (patch: Partial<BattleState> | ((prev: BattleState) => BattleState)) => void;
  selectBattleTarget: (index: number) => void;
  setBattlePosture: (postureId: PostureId) => boolean;
  setCombatAccessibilityMode: (mode: CombatAccessibilityMode) => void;
  revealEnemyWeaknesses: (enemyIndex: number, domains: CombatDomainId[]) => void;
  setShipActionCooldown: (actionId: ShipActionId, turns: number) => void;
  tickShipActionCooldowns: () => void;
  requestDeckJoust: () => boolean;
}

export interface SeaSlice {
  veilPressure: number;
  maxVeilTierThisCycle: VeilTier;
  lanternOil: number;
  lanternOn: boolean;
  boatHull: number;
  boatBilge: number;
  swellCombo: number;
  boatSpeedKnots: number;
  boatWaterPct: number;
  boatRowFeedback: '' | 'perfect' | 'good' | 'miss';
  boatSwellPhase: number;
  unlockedSeaLanes: ZoneId[];
  claimedSeaSalvageIds: SeaSalvageId[];
  discoveredCoveIds: HiddenCoveId[];
  seaGuardianCleared: boolean;

  adjustVeilPressure: (delta: number) => void;
  consumeLanternOil: (amount: number) => void;
  refillLanternOil: (amount?: number) => void;
  toggleLantern: () => void;
  damageBoatHull: (amount?: number) => boolean;
  repairBoatHull: (free?: boolean) => boolean;
  setBoatMetrics: (patch: {
    bilge?: number;
    swellCombo?: number;
    speedKnots?: number;
    rowFeedback?: '' | 'perfect' | 'good' | 'miss';
    swellPhase?: number;
  }) => void;
  claimSeaSalvage: (salvageId: SeaSalvageId) => boolean;
  discoverHiddenCove: (coveId: HiddenCoveId) => boolean;
  triggerSeaGuardianBattle: () => void;
  boardBoat: () => void;
  dockBoat: (pier: PierId) => void;
}

export interface UiSlice {
  screenPhase: ScreenPhase;
  difficulty: DifficultyId;
  lowestDifficultyUsed: DifficultyId;
  keyboardLayout: KeyboardLayout;
  interactPrompt: InteractPrompt | null;
  logbookOpen: boolean;
  settingsOpen: boolean;
  worldMapOpen: boolean;
  bountyBoardOpen: boolean;
  toasts: ToastItem[];
  audioMuted: boolean;
  graphicsQuality: GraphicsQuality;
  musicVolume: number;
  sfxVolume: number;
  musicMuted: boolean;
  lastSavedAt: number | null;
  activeSaveSlot: SaveSlotId;

  goToClassSelect: () => void;
  returnToTitle: () => void;
  startNewExpedition: (classId: ClassId) => void;
  continueSavedExpedition: (slotId?: SaveSlotId) => boolean;
  skipOpeningPan: () => void;
  finishOpeningPan: () => void;
  setDifficulty: (d: DifficultyId) => void;
  setKeyboardLayout: (l: KeyboardLayout) => void;
  toggleLogbook: (open?: boolean) => void;
  toggleSettings: (open?: boolean) => void;
  toggleWorldMap: (open?: boolean) => void;
  toggleBountyBoard: (open?: boolean) => void;
  toggleAudioMuted: () => void;
  setMusicVolume: (volume: number) => void;
  setSfxVolume: (volume: number) => void;
  toggleMusicMuted: () => void;
  setGraphicsQuality: (q: GraphicsQuality) => void;
  setInteractPrompt: (prompt: InteractPrompt | null) => void;
  pushToast: (text: string, tone?: ToastItem['tone']) => void;
  removeToast: (id: string) => void;
  saveExpedition: (manual?: boolean, slotId?: SaveSlotId) => void;
  saveToSlot: (slotId: SaveSlotId) => boolean;
  loadFromSlot: (slotId: SaveSlotId) => boolean;
  deleteSlot: (slotId: SaveSlotId) => void;
  importSaveJson: (jsonText: string, targetSlot?: SaveSlotId) => { ok: boolean; error?: string };
  resumeSavedExpedition: (slotId?: SaveSlotId) => boolean;
  clearSaveAndReset: () => void;
  resetSlice: () => void;
}

export type GameStore = WorldSlice &
  HeroSlice &
  EconomySlice &
  QuestSlice &
  RoastSlice &
  BattleSlice &
  SeaSlice &
  UiSlice;

export type SliceCreator<T> = StateCreator<GameStore, [], [], T>;
