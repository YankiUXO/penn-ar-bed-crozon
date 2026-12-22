import { create } from 'zustand';
import { CHARACTER_CLASSES, ClassId } from '../config/classes';
import {
  FAST_TRAVEL_POINTS,
  FastTravelId,
  getWalkableHeight,
  LORE_STELES,
  LoreSteleDef,
  LoreSteleId,
  PierId,
  WORLD_LANDMARKS,
  WORLD_REGIONS,
  WorldRegionId,
} from '../config/crozonWorld';
import {
  BOUNTIES_CATALOG,
  BOUNTY_LIST,
  BountyId,
  countFinistereSeals,
} from '../config/bounties';
import { RELICS_CATALOG, RelicId } from '../config/relics';
import { eventBus } from './eventBus';
import {
  clearSavedExpedition,
  computeEffectiveMaxHp,
  getSaveSummary,
  loadSavedExpedition,
  saveExpeditionToStorage,
} from './saveSystem';

export type GameMode =
  | 'CLASS_SELECT'
  | 'FOOT'
  | 'BOAT'
  | 'RITUAL_QTE'
  | 'DIALOGUE'
  | 'BATTLE'
  | 'VICTORY';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type StoryWeatherStage = 'drizzle' | 'squall' | 'storm_break';

export type BattleAttackKind = 'parryable' | 'crimson_unblockable';

export type BattleEncounterKind =
  | 'breach'
  | 'boss'
  | 'barrow'
  | 'pen_hir'
  | 'yeun_elez'
  | 'roch_ruz';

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
  intentBeats: number;
  damagePerBeat: number;
  markedByVeil: boolean;
  hitFlash: number;
  slotIndex: number;
  alive: boolean;
  isBoss?: boolean;
}

export type BattleCinematicKind =
  | 'none'
  | 'basic_attack'
  | 'skill'
  | 'parry_counter'
  | 'enemy_lunge'
  | 'lantern_heal';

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
  target: 'hero' | 'enemy0' | 'enemy1';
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

export interface BattleState {
  active: boolean;
  isStoryEncounter: boolean;
  isBossEncounter: boolean;
  encounterKind: BattleEncounterKind;
  bossPhase: 1 | 2;
  phase: BattlePhase;
  turnNumber: number;
  ap: number;
  maxAp: number;
  selectedTargetIndex: number;
  guardActive: boolean;
  shieldHp: number;
  enemies: BattleEnemyState[];
  pendingAction: {
    type: 'attack' | 'skill' | 'guard' | 'heal';
    skillId?: string;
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

export interface WraithRuntime {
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
}

export interface InteractPrompt {
  id:
    | 'menhir'
    | 'breach'
    | 'boat'
    | 'dock_chapel'
    | 'dock_beach'
    | 'dock_penhir'
    | 'dock_anse_est'
    | 'yann'
    | 'katell'
    | 'hamlet_signpost'
    | 'barrow_tumulus'
    | 'chapel_altar'
    | LoreSteleId
    | 'calvaire_pen_hir'
    | 'calvaire_yeun'
    | 'calvaire_brasparts'
    | 'calvaire_roch_ruz'
    | 'shrine_pen_hir'
    | 'shrine_yeun_elez'
    | 'shrine_roch_ruz'
    | 'boss_replay'
    | 'tavern_hearth'
    | 'tavern_sea_chart'
    | 'tavern_sailor'
    | 'tavern_keeper'
    | 'tavern_bounty_board'
    | 'hermit_ronan'
    | 'brasparts_bell';
  label: string;
  sublabel?: string;
}

export interface ToastItem {
  id: string;
  text: string;
  tone: 'info' | 'cyan' | 'amber' | 'danger';
}

export interface DialogueMessage {
  id: string;
  sender: 'player' | 'yann' | 'katell' | 'system';
  text: string;
  tensionTag?: '[SUCCÈS_SANG_FROID]' | '[ÉCHEC_SANG_FROID]';
  toolEffects?: string[];
}

export type YannMood = 'wary' | 'guarded' | 'intrigued' | 'trusting' | 'hostile';

export interface YannSecret {
  id: 'ys_bell_location' | 'open_sea_passage' | 'chapel_relic';
  title: string;
  status: 'locked' | 'hinted' | 'revealed';
}

export interface YannState {
  trust: number; // -100 to +100
  suspicion: number; // 0 to 100
  mood: YannMood;
  secrets: YannSecret[];
  episodicMemory: string[];
  turnCount: number;
}

export function createInitialBattleState(): BattleState {
  return {
    active: false,
    isStoryEncounter: false,
    isBossEncounter: false,
    encounterKind: 'breach',
    bossPhase: 1,
    phase: 'INTRO',
    turnNumber: 1,
    ap: 3,
    maxAp: 6,
    selectedTargetIndex: 0,
    guardActive: false,
    shieldHp: 0,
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

/**
 * High-frequency 60fps mutable runtime state (read inside useFrame without triggering React re-renders).
 */
export const runtimeState = {
  player: {
    x: WORLD_LANDMARKS.playerSpawn.x as number,
    y: WORLD_LANDMARKS.playerSpawn.y as number,
    z: WORLD_LANDMARKS.playerSpawn.z as number,
    vx: 0,
    vz: 0,
    yaw: 0.45,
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
    yaw: 0.45,
    pitch: 0.24,
    pointerLocked: false,
    shake: 0,
  },
  boat: {
    x: WORLD_LANDMARKS.boatInitialPos.x as number,
    y: 0 as number,
    z: WORLD_LANDMARKS.boatInitialPos.z as number,
    yaw: -2.4, // pointing toward chapel channel
    vx: 0,
    vz: 0,
    angularVel: 0,
    roll: 0,
    pitch: 0,
    oarPhase: 0,
    oarStrokeBoost: 0,
    waterLevel: 0, // 0..100
    swellPhase: 0, // 0..1 rhythmic rowing cycle
    lastRowResult: '' as '' | 'perfect' | 'good' | 'miss',
    lastRowTimer: 0,
  },
  wraiths: [] as WraithRuntime[],
  battle: {
    stageCenterX: WORLD_LANDMARKS.spectralBreach.x as number,
    stageCenterZ: WORLD_LANDMARKS.spectralBreach.z as number,
    stageY: WORLD_LANDMARKS.spectralBreach.y as number,
    stageYaw: 0.35 as number,
    heroAnim: 'idle' as BattleHeroAnim,
    heroAnimTimer: 0 as number,
    activeEnemyIndex: 0 as number,
    enemyAnims: [] as Array<BattleEnemyAnim>,
    enemyAnimTimers: [] as number[],
    slowMoFactor: 1 as number,
    cinematic: createIdleBattleCinematic(),
  },
  spellVfx: {
    active: false,
    timer: 0,
    x: 0,
    y: 0,
    z: 0,
    color: '#4cf2df',
  },
  menhirPulseTimer: 0,
  braspartsBellPulseTimer: 0,
  lastSavedPlayerPos: {
    x: WORLD_LANDMARKS.playerSpawn.x as number,
    z: WORLD_LANDMARKS.playerSpawn.z as number,
  },
};

export interface GameStore {
  mode: GameMode;
  classId: ClassId;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  lanternOn: boolean;
  spellReadyRatio: number; // 0..1
  counterWindowActive: boolean;
  veilVisionActive: boolean;

  // World progression flags
  menhirActivated: boolean;
  wraithsSpawned: boolean;
  banishedWraiths: boolean;
  bossDefeated: boolean;
  activeWraithCount: number;
  arrivedByBoat: boolean;
  waterloggedBoat: boolean;
  openSeaUnlocked: boolean;
  inventory: string[];
  relics: RelicId[];
  readSteles: string[];
  storyWeatherStage: StoryWeatherStage;
  beaconCutsceneActive: boolean;

  // Boat HUD values (throttled updates)
  boatSpeedKnots: number;
  boatWaterPct: number;
  boatRowFeedback: '' | 'perfect' | 'good' | 'miss';
  boatSwellPhase: number;

  // UI & prompts
  interactPrompt: InteractPrompt | null;
  logbookOpen: boolean;
  settingsOpen: boolean;
  worldMapOpen: boolean;
  logbook: LogbookEntry[];
  toasts: ToastItem[];
  pointerLocked: boolean;
  audioMuted: boolean;
  graphicsQuality: GraphicsQuality;

  // Audio mixer settings
  musicVolume: number;
  sfxVolume: number;
  musicMuted: boolean;

  // Expedition 33 reactive turn-based battle state
  battle: BattleState;

  // LLM / Yann, Katell & Ronan NPC state
  geminiApiKey: string;
  llmMode: 'hybrid' | 'local';
  activeNpc: 'yann' | 'katell' | 'ronan';
  yann: YannState;
  dialogueHistory: DialogueMessage[];
  katellDialogueHistory: DialogueMessage[];
  katellMood: 'warm' | 'ominous';
  dialogueBusy: boolean;
  pendingTensionChoice: {
    label: string;
    playerText: string;
    intent: 'bluff' | 'intimidate' | 'negotiate';
    difficulty: number;
  } | null;

  // V8 / V11 / V12 Finistère Region, Fast Travel, Bounties, Brasparts & Save Progression
  discoveredRegions: WorldRegionId[];
  discoveredFastTravel: FastTravelId[];
  activeRegionBanner: {
    id: WorldRegionId;
    title: string;
    subtitle: string;
    seq: number;
  } | null;
  breachCleared: boolean;
  barrowCleared: boolean;
  penHirCleared: boolean;
  yeunElezCleared: boolean;
  rochRuzCleared: boolean;
  bountyBoardOpen: boolean;
  bountyBoardRead: boolean;
  acceptedBounties: BountyId[];
  hermitMet: boolean;
  braspartsBellRung: boolean;
  braspartsBellCutsceneActive: boolean;
  trueEndingArmed: boolean;
  lastSavedAt: number | null;

  // Actions
  selectClass: (classId: ClassId) => void;
  setMode: (mode: GameMode) => void;
  toggleLantern: () => void;
  toggleLogbook: (open?: boolean) => void;
  toggleSettings: (open?: boolean) => void;
  toggleWorldMap: (open?: boolean) => void;
  toggleBountyBoard: (open?: boolean) => void;
  acceptBounty: (id: BountyId) => void;
  acceptAllBounties: () => void;
  toggleAudioMuted: () => void;
  setMusicVolume: (volume: number) => void;
  setSfxVolume: (volume: number) => void;
  toggleMusicMuted: () => void;
  setGraphicsQuality: (q: GraphicsQuality) => void;
  setStoryWeatherStage: (stage: StoryWeatherStage) => void;
  setBeaconCutsceneActive: (v: boolean) => void;
  setBraspartsBellCutsceneActive: (v: boolean) => void;
  ringBraspartsBell: () => void;
  grantRelic: (id: RelicId) => void;
  markSteleRead: (id: LoreSteleDef['id']) => void;
  discoverRegion: (id: WorldRegionId) => void;
  discoverFastTravel: (id: FastTravelId) => void;
  fastTravelTo: (id: FastTravelId) => void;
  fastTravelToCoveOverlook: () => void;
  setPointerLocked: (locked: boolean) => void;
  setGeminiApiKey: (key: string) => void;
  setInteractPrompt: (prompt: InteractPrompt | null) => void;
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
  damagePlayer: (amount: number) => void;
  healPlayer: (amount: number) => void;
  completeMenhirRitual: (perfectCount: number) => void;
  markWraithBanished: (remaining: number) => void;

  // Battle actions
  startBattle: (arg: boolean | BattleEncounterKind) => void;
  endBattle: (victory: boolean) => void;
  setBattleState: (
    patch: Partial<BattleState> | ((prev: BattleState) => BattleState)
  ) => void;
  selectBattleTarget: (index: number) => void;

  boardBoat: () => void;
  dockBoat: (pier: PierId) => void;
  addLogbookEntry: (entry: Omit<LogbookEntry, 'timestamp'>) => void;
  grantItem: (itemName: string) => void;
  unlockOpenSea: (reason: string) => void;
  pushToast: (text: string, tone?: ToastItem['tone']) => void;
  removeToast: (id: string) => void;

  // Dialogue & NPC mutations (Yann, Katell & Ronan)
  openDialogueWithYann: () => void;
  openDialogueWithKatell: () => void;
  openDialogueWithHermit: () => void;
  closeDialogue: () => void;
  setDialogueBusy: (busy: boolean) => void;
  addDialogueMessage: (msg: Omit<DialogueMessage, 'id'>) => void;
  addKatellMessage: (msg: Omit<DialogueMessage, 'id'>) => void;
  setKatellMood: (mood: 'warm' | 'ominous') => void;
  healFromKatell: () => void;
  setPendingTensionChoice: (choice: GameStore['pendingTensionChoice']) => void;
  updateYannState: (updater: (prev: YannState) => YannState) => void;
  restAtTavernHearth: () => void;
  inspectTavernSeaChart: () => void;
  talkToTavernPatron: (patron: 'sailor' | 'keeper') => void;

  // V12 Persistence actions
  saveExpedition: (manual?: boolean) => void;
  resumeSavedExpedition: () => boolean;
  clearSaveAndReset: () => void;
  resetSlice: () => void;
}

let beaconCutsceneTimeoutId: number | null = null;
let braspartsBellTimeoutId: number | null = null;
let regionBannerSeq = 0;
let regionBannerTimeoutId: number | null = null;
let tavernChartLoreIdx = 0;
let tavernSailorLineIdx = 0;
let tavernKeeperLineIdx = 0;

function createInitialYann(classId: ClassId): YannState {
  const cls = CHARACTER_CLASSES[classId];
  return {
    trust: cls.yannInitialTrust,
    suspicion: cls.yannInitialSuspicion,
    mood: cls.yannInitialSuspicion >= 45 ? 'wary' : 'guarded',
    secrets: [
      { id: 'ys_bell_location', title: 'Le Glas englouti de la Baie', status: 'locked' },
      { id: 'open_sea_passage', title: 'La Passe des Écueils vers le Large', status: 'locked' },
      { id: 'chapel_relic', title: 'Le Médaillon de Sainte-Marine', status: 'locked' },
    ],
    episodicMemory: [
      `Un voyageur (${cls.name}) a accosté près de la chapelle en ruine de Crozon.`,
    ],
    turnCount: 0,
  };
}

function nowTimeStr(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const STORED_API_KEY =
  typeof window !== 'undefined' ? window.localStorage.getItem('pab_gemini_key') || '' : '';

const INITIAL_SAVED_AT = getSaveSummary()?.savedAt ?? null;

export const useGameStore = create<GameStore>((set, get) => ({
  mode: 'CLASS_SELECT',
  classId: 'garde-menhir',
  hp: 140,
  maxHp: 140,
  stamina: 110,
  maxStamina: 110,
  lanternOn: true,
  spellReadyRatio: 1,
  counterWindowActive: false,
  veilVisionActive: false,

  menhirActivated: false,
  wraithsSpawned: false,
  banishedWraiths: false,
  bossDefeated: false,
  activeWraithCount: 0,
  arrivedByBoat: false,
  waterloggedBoat: false,
  openSeaUnlocked: false,
  inventory: ['Lanterne de ceinture en laiton', 'Carte marine déchirée'],
  relics: [],
  readSteles: [],
  storyWeatherStage: 'drizzle',
  beaconCutsceneActive: false,

  boatSpeedKnots: 0,
  boatWaterPct: 0,
  boatRowFeedback: '',
  boatSwellPhase: 0,

  interactPrompt: null,
  logbookOpen: false,
  settingsOpen: false,
  worldMapOpen: false,
  logbook: [],
  toasts: [],
  pointerLocked: false,
  audioMuted: false,
  graphicsQuality: 'high',

  musicVolume: 0.55,
  sfxVolume: 0.75,
  musicMuted: false,

  battle: createInitialBattleState(),

  geminiApiKey: STORED_API_KEY,
  llmMode: STORED_API_KEY ? 'hybrid' : 'local',
  activeNpc: 'yann',
  yann: createInitialYann('garde-menhir'),
  dialogueHistory: [],
  katellDialogueHistory: [],
  katellMood: 'warm',
  dialogueBusy: false,
  pendingTensionChoice: null,

  discoveredRegions: [],
  discoveredFastTravel: ['hamlet_signpost', 'pier_boarding'],
  activeRegionBanner: null,
  breachCleared: false,
  barrowCleared: false,
  penHirCleared: false,
  yeunElezCleared: false,
  rochRuzCleared: false,
  bountyBoardOpen: false,
  bountyBoardRead: false,
  acceptedBounties: [],
  hermitMet: false,
  braspartsBellRung: false,
  braspartsBellCutsceneActive: false,
  trueEndingArmed: false,
  lastSavedAt: INITIAL_SAVED_AT,

  selectClass: (classId) => {
    const cls = CHARACTER_CLASSES[classId];
    if (beaconCutsceneTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(beaconCutsceneTimeoutId);
      beaconCutsceneTimeoutId = null;
    }
    if (braspartsBellTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(braspartsBellTimeoutId);
      braspartsBellTimeoutId = null;
    }
    if (regionBannerTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(regionBannerTimeoutId);
      regionBannerTimeoutId = null;
    }

    // Spawn cleanly in Hameau de Ker-Ys (-2.0, 9.2, 100.5) facing North down the country lane!
    runtimeState.player = {
      x: WORLD_LANDMARKS.playerSpawn.x,
      y: WORLD_LANDMARKS.playerSpawn.y,
      z: WORLD_LANDMARKS.playerSpawn.z,
      vx: 0,
      vz: 0,
      yaw: 0.0,
      speed: 0,
      action: 'idle',
      actionTimer: 0,
      guardStartTime: -10,
      counterWindowTimer: 0,
      spellCooldownTimer: 0,
      invulnTimer: 0,
      hitFlash: 0,
      veilVisionTimer: 0,
    };
    runtimeState.camera = { yaw: 0.0, pitch: 0.2, pointerLocked: false, shake: 0 };
    runtimeState.boat = {
      x: WORLD_LANDMARKS.boatInitialPos.x,
      y: 0,
      z: WORLD_LANDMARKS.boatInitialPos.z,
      yaw: -2.5,
      vx: 0,
      vz: 0,
      angularVel: 0,
      roll: 0,
      pitch: 0,
      oarPhase: 0,
      oarStrokeBoost: 0,
      waterLevel: 0,
      swellPhase: 0,
      lastRowResult: '',
      lastRowTimer: 0,
    };
    runtimeState.wraiths = [];
    runtimeState.battle = {
      stageCenterX: WORLD_LANDMARKS.spectralBreach.x,
      stageCenterZ: WORLD_LANDMARKS.spectralBreach.z,
      stageY: WORLD_LANDMARKS.spectralBreach.y,
      stageYaw: 0.35,
      heroAnim: 'idle',
      heroAnimTimer: 0,
      activeEnemyIndex: 0,
      enemyAnims: [],
      enemyAnimTimers: [],
      slowMoFactor: 1,
      cinematic: createIdleBattleCinematic(),
    };
    runtimeState.menhirPulseTimer = 0;
    runtimeState.braspartsBellPulseTimer = 0;
    runtimeState.lastSavedPlayerPos = {
      x: WORLD_LANDMARKS.playerSpawn.x,
      z: WORLD_LANDMARKS.playerSpawn.z,
    };

    set({
      classId,
      mode: 'FOOT',
      hp: cls.stats.maxHp,
      maxHp: cls.stats.maxHp,
      stamina: cls.stats.maxStamina,
      maxStamina: cls.stats.maxStamina,
      lanternOn: true,
      spellReadyRatio: 1,
      counterWindowActive: false,
      veilVisionActive: false,
      menhirActivated: false,
      wraithsSpawned: false,
      banishedWraiths: false,
      bossDefeated: false,
      activeWraithCount: 0,
      arrivedByBoat: false,
      waterloggedBoat: false,
      openSeaUnlocked: false,
      relics: [],
      readSteles: [],
      storyWeatherStage: 'drizzle',
      beaconCutsceneActive: false,
      battle: createInitialBattleState(),
      inventory: ['Lanterne de ceinture en laiton', cls.weaponLabel],
      activeNpc: 'yann',
      yann: createInitialYann(classId),
      dialogueHistory: [],
      katellDialogueHistory: [],
      katellMood: 'warm',
      pendingTensionChoice: null,
      discoveredRegions: [],
      discoveredFastTravel: ['hamlet_signpost', 'pier_boarding'],
      activeRegionBanner: null,
      breachCleared: false,
      barrowCleared: false,
      penHirCleared: false,
      yeunElezCleared: false,
      rochRuzCleared: false,
      bountyBoardOpen: false,
      bountyBoardRead: false,
      acceptedBounties: [],
      hermitMet: false,
      braspartsBellRung: false,
      braspartsBellCutsceneActive: false,
      trueEndingArmed: false,
      worldMapOpen: false,
      logbookOpen: false,
      settingsOpen: false,
      logbook: [
        {
          id: 'arrival_crozon',
          title: 'Départ du Hameau de Ker-Ys',
          summary: `Arrivé sous le crachin au hameau de Ker-Ys en tant que ${cls.name}. Katell la Guérisseuse veille près du foyer ; le sentier au Nord mène au Pont du Ruisseau, au Tumulus des Landes, puis à la Crique de Crozon.`,
          timestamp: nowTimeStr(),
          category: 'exploration',
          artImage: `${import.meta.env.BASE_URL}art/cliff-menhir.jpeg`,
        },
      ],
    });
    get().discoverRegion('hamlet');
    get().saveExpedition(false);
    get().pushToast(
      `Voie choisie : ${cls.name} — Parlez à Katell près du feu ou suivez le sentier au Nord vers Crozon`,
      'amber'
    );
  },

  setMode: (mode) => {
    const leavingExploration = mode !== 'FOOT' && mode !== 'BOAT';
    if (leavingExploration) {
      if (typeof document !== 'undefined' && document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    }
    const weather = get().storyWeatherStage;
    if (mode === 'RITUAL_QTE' && weather === 'drizzle') {
      set({
        mode,
        storyWeatherStage: 'squall',
        worldMapOpen: false,
        bountyBoardOpen: false,
      });
    } else if (leavingExploration) {
      set({ mode, worldMapOpen: false, bountyBoardOpen: false });
    } else {
      set({ mode });
    }
  },

  toggleLantern: () => {
    set((s) => ({ lanternOn: !s.lanternOn }));
  },

  toggleLogbook: (open) => {
    const next = open ?? !get().logbookOpen;
    if (next && typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    set({
      logbookOpen: next,
      settingsOpen: next ? false : get().settingsOpen,
      worldMapOpen: next ? false : get().worldMapOpen,
      bountyBoardOpen: next ? false : get().bountyBoardOpen,
    });
  },

  toggleSettings: (open) => {
    const next = open ?? !get().settingsOpen;
    if (next && typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    set({
      settingsOpen: next,
      logbookOpen: next ? false : get().logbookOpen,
      worldMapOpen: next ? false : get().worldMapOpen,
      bountyBoardOpen: next ? false : get().bountyBoardOpen,
    });
  },

  toggleWorldMap: (open) => {
    const next = open ?? !get().worldMapOpen;
    if (next && typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    set({
      worldMapOpen: next,
      logbookOpen: next ? false : get().logbookOpen,
      settingsOpen: next ? false : get().settingsOpen,
      bountyBoardOpen: next ? false : get().bountyBoardOpen,
    });
  },

  toggleBountyBoard: (open) => {
    const next = open ?? !get().bountyBoardOpen;
    if (next && typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    set({
      bountyBoardOpen: next,
      bountyBoardRead: next ? true : get().bountyBoardRead,
      logbookOpen: next ? false : get().logbookOpen,
      settingsOpen: next ? false : get().settingsOpen,
      worldMapOpen: next ? false : get().worldMapOpen,
    });
  },

  acceptBounty: (id) => {
    const state = get();
    const def = BOUNTIES_CATALOG[id];
    if (!def) return;
    if (state.acceptedBounties.includes(id)) return;

    set((s) => ({
      acceptedBounties: s.acceptedBounties.includes(id)
        ? s.acceptedBounties
        : [...s.acceptedBounties, id],
      bountyBoardRead: true,
    }));

    const logId = `bounty_${id}`;
    if (!get().logbook.some((e) => e.id === logId)) {
      get().addLogbookEntry({
        id: logId,
        title: `Avis de quête : ${def.title}`,
        summary: def.posterText,
        category: def.isMainCall ? 'ritual' : 'exploration',
        artImage: `${import.meta.env.BASE_URL}art/yann-tavern.jpeg`,
      });
    }

    eventBus.emit('BOUNTY_ACCEPTED', { bountyId: id, title: def.title });
    get().pushToast(`Avis accepté : ${def.title}`, def.isMainCall ? 'amber' : 'cyan');
    get().saveExpedition(false);
  },

  acceptAllBounties: () => {
    const state = get();
    const isCompleted = (id: BountyId) => {
      if (id === 'bounty_pen_hir') return state.penHirCleared;
      if (id === 'bounty_yeun_elez') return state.yeunElezCleared;
      if (id === 'bounty_roch_ruz') return state.rochRuzCleared;
      return state.braspartsBellRung;
    };
    const toAccept = BOUNTY_LIST.filter(
      (b) => !state.acceptedBounties.includes(b.id) && !isCompleted(b.id)
    );
    if (toAccept.length === 0) return;

    set((s) => ({
      acceptedBounties: Array.from(
        new Set([...s.acceptedBounties, ...toAccept.map((b) => b.id)])
      ),
      bountyBoardRead: true,
    }));

    for (const def of toAccept) {
      const logId = `bounty_${def.id}`;
      if (!get().logbook.some((e) => e.id === logId)) {
        get().addLogbookEntry({
          id: logId,
          title: `Avis de quête : ${def.title}`,
          summary: def.posterText,
          category: def.isMainCall ? 'ritual' : 'exploration',
          artImage: `${import.meta.env.BASE_URL}art/yann-tavern.jpeg`,
        });
      }
      eventBus.emit('BOUNTY_ACCEPTED', { bountyId: def.id, title: def.title });
    }

    get().pushToast(
      `${toAccept.length} avis inscrit${toAccept.length > 1 ? 's' : ''} au carnet d'expédition.`,
      'amber'
    );
    get().saveExpedition(false);
  },

  toggleAudioMuted: () => set((s) => ({ audioMuted: !s.audioMuted })),

  setMusicVolume: (volume) =>
    set({ musicVolume: Math.max(0, Math.min(1, volume)) }),

  setSfxVolume: (volume) =>
    set({ sfxVolume: Math.max(0, Math.min(1, volume)) }),

  toggleMusicMuted: () => set((s) => ({ musicMuted: !s.musicMuted })),

  setGraphicsQuality: (q) => set({ graphicsQuality: q }),

  setStoryWeatherStage: (stage) => set({ storyWeatherStage: stage }),

  setBeaconCutsceneActive: (v) => {
    if (!v && beaconCutsceneTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(beaconCutsceneTimeoutId);
      beaconCutsceneTimeoutId = null;
    }
    set({ beaconCutsceneActive: v });
  },

  setBraspartsBellCutsceneActive: (v) => {
    if (!v && braspartsBellTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(braspartsBellTimeoutId);
      braspartsBellTimeoutId = null;
    }
    set({ braspartsBellCutsceneActive: v });
  },

  ringBraspartsBell: () => {
    const state = get();
    const sealsCount = countFinistereSeals(state);

    if (sealsCount < 3) {
      const remaining = 3 - sealsCount;
      import('../engine/audio/soundEngine')
        .then((m) => m.soundEngine.playMutedBellCreak())
        .catch(() => {});
      get().pushToast(
        `La cloche demeure muette : ${remaining} sceau${remaining > 1 ? 'x' : ''} du Finistère reste${remaining > 1 ? 'nt' : ''} à briser (${sealsCount}/3).`,
        'amber'
      );
      return;
    }

    if (state.braspartsBellRung) {
      runtimeState.braspartsBellPulseTimer = 3.5;
      eventBus.emit('BRASPARTS_BELL_RUNG', undefined);
      get().pushToast(
        "La cloche de Saint-Michel résonne à nouveau sur les Monts d'Arrée — le Voile reste fendu.",
        'amber'
      );
      return;
    }

    if (braspartsBellTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(braspartsBellTimeoutId);
      braspartsBellTimeoutId = null;
    }

    runtimeState.braspartsBellPulseTimer = 5.0;
    runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.72);

    set({
      braspartsBellRung: true,
      trueEndingArmed: true,
      braspartsBellCutsceneActive: true,
      storyWeatherStage: 'storm_break',
      interactPrompt: null,
    });

    get().grantRelic('echo_saint_michel');
    get().addLogbookEntry({
      id: 'brasparts_bell_climax',
      title: 'Le Glas de Saint-Michel de Brasparts',
      summary:
        "Après avoir brisé les sceaux de Pen-Hir, du Youdig et de Roc'h Ruz, vous avez fait retentir la cloche d'airain du Mont Saint-Michel. Son souffle sacré fend la tempête jusqu'à Crozon et éveille l'Écho de Saint-Michel.",
      category: 'ritual',
      artImage: `${import.meta.env.BASE_URL}art/ritual-menhir.jpeg`,
    });

    eventBus.emit('BRASPARTS_BELL_RUNG', undefined);
    get().pushToast(
      "Le Glas de Saint-Michel fend le Voile d'Ys ! Écho de Saint-Michel éveillé (+15% PV max, +25% Compétences).",
      'cyan'
    );

    if (typeof window !== 'undefined') {
      braspartsBellTimeoutId = window.setTimeout(() => {
        braspartsBellTimeoutId = null;
        useGameStore.getState().setBraspartsBellCutsceneActive(false);
      }, 4800);
    }

    get().saveExpedition(false);
  },

  grantRelic: (id) => {
    const state = get();
    if (state.relics.includes(id)) return;
    const relic = RELICS_CATALOG[id];
    if (!relic) return;

    const nextRelics = [...state.relics, id];
    const isEcho = id === 'echo_saint_michel';
    const nextMaxHp = isEcho
      ? computeEffectiveMaxHp(state.classId, nextRelics)
      : state.maxHp;

    set((s) => ({
      relics: s.relics.includes(id) ? s.relics : [...s.relics, id],
      maxHp: nextMaxHp,
      hp: isEcho ? nextMaxHp : s.hp,
      inventory: s.inventory.includes(relic.name)
        ? s.inventory
        : [...s.inventory, relic.name],
    }));

    get().addLogbookEntry({
      id: `relic_${id}`,
      title: `Relique : ${relic.name}`,
      summary: `${relic.lore} Effet : ${relic.shortEffect}`,
      category: 'ritual',
      artImage: `${import.meta.env.BASE_URL}art/ritual-menhir.jpeg`,
    });

    eventBus.emit('RELIC_GRANTED', { relicId: id, name: relic.name });
    get().pushToast(
      `Relique d'Ys obtenue : ${relic.name} — ${relic.shortEffect}`,
      'amber'
    );
    get().saveExpedition(false);
  },

  markSteleRead: (id) => {
    const state = get();
    if (state.readSteles.includes(id)) return;
    const stele = LORE_STELES.find((s) => s.id === id);
    if (!stele) return;

    set((s) => ({ readSteles: [...s.readSteles, id] }));
    get().addLogbookEntry({
      id: stele.id,
      title: stele.title,
      summary: stele.summary,
      category: 'exploration',
      artImage: `${import.meta.env.BASE_URL}art/cliff-menhir.jpeg`,
    });
    eventBus.emit('LORE_STELE_READ', { steleId: stele.id, title: stele.title });
    get().pushToast(`Stèle déchiffrée : ${stele.title}`, 'cyan');
    get().saveExpedition(false);
  },

  discoverRegion: (id) => {
    const state = get();
    if (state.discoveredRegions.includes(id)) return;
    const meta = WORLD_REGIONS[id];
    if (!meta) return;

    regionBannerSeq += 1;
    const seq = regionBannerSeq;

    if (regionBannerTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(regionBannerTimeoutId);
      regionBannerTimeoutId = null;
    }

    set((s) => ({
      discoveredRegions: [...s.discoveredRegions, id],
      activeRegionBanner: {
        id: meta.id,
        title: meta.title,
        subtitle: meta.subtitle,
        seq,
      },
    }));

    eventBus.emit('REGION_DISCOVERED', {
      regionId: meta.id,
      title: meta.title,
      subtitle: meta.subtitle,
    });

    if (typeof window !== 'undefined') {
      regionBannerTimeoutId = window.setTimeout(() => {
        regionBannerTimeoutId = null;
        if (useGameStore.getState().activeRegionBanner?.seq === seq) {
          useGameStore.setState({ activeRegionBanner: null });
        }
      }, 3600);
    }

    get().saveExpedition(false);
  },

  discoverFastTravel: (id) => {
    const state = get();
    if (state.discoveredFastTravel.includes(id)) return;
    const pt = FAST_TRAVEL_POINTS.find((p) => p.id === id);
    if (!pt) return;

    set((s) => ({
      discoveredFastTravel: s.discoveredFastTravel.includes(id)
        ? s.discoveredFastTravel
        : [...s.discoveredFastTravel, id],
    }));

    if (pt.kind === 'calvaire') {
      eventBus.emit('CALVAIRE_DISCOVERED', { id: pt.id, title: pt.title });
      get().pushToast(
        `Calvaire découvert : ${pt.title} — Voyage rapide déverrouillé !`,
        'cyan'
      );
    } else if (pt.kind === 'pier') {
      get().pushToast(
        `Cale découverte : ${pt.title} — Voyage rapide déverrouillé.`,
        'cyan'
      );
    } else {
      get().pushToast(`Repère découvert : ${pt.title}.`, 'cyan');
    }
    get().saveExpedition(false);
  },

  fastTravelTo: (id) => {
    const pt = FAST_TRAVEL_POINTS.find((p) => p.id === id);
    if (!pt) return;

    if (typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }

    const groundY = getWalkableHeight(pt.x, pt.z).height;
    runtimeState.player.x = pt.x;
    runtimeState.player.y = groundY;
    runtimeState.player.z = pt.z;
    runtimeState.player.vx = 0;
    runtimeState.player.vz = 0;
    runtimeState.player.speed = 0;
    runtimeState.player.yaw = pt.yaw;
    runtimeState.player.action = 'idle';
    runtimeState.player.actionTimer = 0;
    runtimeState.camera.yaw = pt.yaw;
    runtimeState.camera.pitch = 0.22;

    if (pt.kind === 'pier' && pt.boatX !== undefined && pt.boatZ !== undefined) {
      runtimeState.boat.x = pt.boatX;
      runtimeState.boat.z = pt.boatZ;
      runtimeState.boat.vx = 0;
      runtimeState.boat.vz = 0;
      runtimeState.boat.angularVel = 0;
    }

    set({
      mode: 'FOOT',
      worldMapOpen: false,
      logbookOpen: false,
      settingsOpen: false,
      bountyBoardOpen: false,
      interactPrompt: null,
    });
    get().discoverRegion(pt.regionId);
    eventBus.emit('FAST_TRAVEL', { id: pt.id, title: pt.title });
    get().saveExpedition(false);
    get().pushToast(
      pt.kind === 'pier'
        ? `Voyage rapide vers ${pt.title} — Votre barque vous attend à la cale.`
        : `Voyage rapide vers ${pt.title}.`,
      'cyan'
    );
  },

  fastTravelToCoveOverlook: () => {
    const overlook = WORLD_LANDMARKS.coveOverlook;
    const groundY = getWalkableHeight(overlook.x, overlook.z).height;
    runtimeState.player.x = overlook.x;
    runtimeState.player.y = groundY;
    runtimeState.player.z = overlook.z;
    runtimeState.player.vx = 0;
    runtimeState.player.vz = 0;
    runtimeState.player.speed = 0;
    runtimeState.player.yaw = 0.12;
    runtimeState.camera.yaw = 0.12;
    runtimeState.camera.pitch = 0.22;

    set((s) => ({
      interactPrompt: null,
      bountyBoardOpen: false,
      discoveredFastTravel: s.discoveredFastTravel.includes('cove_overlook')
        ? s.discoveredFastTravel
        : [...s.discoveredFastTravel, 'cove_overlook'],
    }));
    get().discoverRegion('cove');
    get().saveExpedition(false);
    get().pushToast(
      "Vous gagnez le Belvédère de Crozon — la crique battue par le suroît s'ouvre en contrebas !",
      'cyan'
    );
  },

  setPointerLocked: (locked) => {
    runtimeState.camera.pointerLocked = locked;
    set({ pointerLocked: locked });
  },

  setGeminiApiKey: (key) => {
    const trimmed = key.trim();
    if (typeof window !== 'undefined') {
      if (trimmed) window.localStorage.setItem('pab_gemini_key', trimmed);
      else window.localStorage.removeItem('pab_gemini_key');
    }
    set({ geminiApiKey: trimmed, llmMode: trimmed ? 'hybrid' : 'local' });
  },

  setInteractPrompt: (prompt) => {
    const cur = get().interactPrompt;
    if (cur?.id === prompt?.id && cur?.label === prompt?.label) return;
    set({ interactPrompt: prompt });
  },

  syncHudVitals: (patch) => set(patch),

  damagePlayer: (amount) => {
    const state = get();
    const nextHp = Math.max(0, state.hp - amount);
    runtimeState.player.hitFlash = 0.35;
    runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.35);
    eventBus.emit('PLAYER_HIT', { damage: amount });

    // During tactical battle, battleController owns the DEFEAT transition
    if (state.mode === 'BATTLE') {
      set({ hp: nextHp });
      return;
    }

    if (nextHp <= 0) {
      // Diegetic respawn at cove beach via Lantern of Ys
      runtimeState.player.x = WORLD_LANDMARKS.playerSpawn.x;
      runtimeState.player.y = WORLD_LANDMARKS.playerSpawn.y;
      runtimeState.player.z = WORLD_LANDMARKS.playerSpawn.z;
      runtimeState.player.invulnTimer = 2.0;
      set({ hp: Math.round(state.maxHp * 0.75) });
      state.pushToast(
        "Votre lanterne repousse le Voile — vous reprenez souffle sur la grève.",
        'amber'
      );
      return;
    }
    set({ hp: nextHp });
  },

  healPlayer: (amount) => {
    set((s) => ({ hp: Math.min(s.maxHp, s.hp + amount) }));
  },

  completeMenhirRitual: (perfectCount) => {
    const state = get();
    runtimeState.menhirPulseTimer = 4.5;
    runtimeState.camera.shake = 0.65;

    set({
      menhirActivated: true,
      wraithsSpawned: true,
    });

    state.addLogbookEntry({
      id: 'menhir_awakened',
      title: 'Réveil du Menhir de Crozon',
      summary: `Les sceaux runiques se sont alignés (${perfectCount}/3 parfaits). Le Voile d'Ys s'est fissuré, révélant les courants de l'Annwn et libérant deux Spectres anciens.`,
      category: 'ritual',
      artImage: `${import.meta.env.BASE_URL}art/ritual-menhir.jpeg`,
    });

    eventBus.emit('RUNE_ACTIVATED', { classId: state.classId, perfectCount });
    state.pushToast(
      'Le Menhir s’embrase ! Deux Spectres de l’Annwn surgissent du Voile !',
      'cyan'
    );

    // Immediately launch the dramatic Expedition 33 battle on the Menhir ridge
    get().startBattle(true);
  },

  startBattle: (arg) => {
    const state = get();
    const encounterKind: BattleEncounterKind =
      arg === true || arg === 'boss'
        ? 'boss'
        : arg === 'barrow' ||
            arg === 'pen_hir' ||
            arg === 'yeun_elez' ||
            arg === 'roch_ruz'
          ? arg
          : 'breach';
    const isBoss = encounterKind === 'boss';
    const isBarrow = encounterKind === 'barrow';
    const isPenHir = encounterKind === 'pen_hir';
    const isYeunElez = encounterKind === 'yeun_elez';
    const isRochRuz = encounterKind === 'roch_ruz';
    const isStoryEncounter = isBoss;

    if (typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }

    // Tabletop-flat, raycast-verified unobstructed battle stages:
    // - Boss: Menhir crest (-24.5, 9.5, yaw -1.22, 0.10m spread, Menhir left & cove behind)
    // - Barrow: Tumulus Moorland clearing (-8.0, 56.5, yaw 1.35, 0.00m spread, Stone Circle behind Wraiths)
    // - Breach: Open coastal meadow (-10.8, 19.2, yaw 1.18, Spectral Breach Dolmen behind Wraiths)
    // - Pen-Hir: Cliffside overlook plateau (0.00m spread, facing West toward Tas de Pois)
    // - Yeun Elez: Youdig central islet (0.00m spread, inside 9.2m stone ring)
    // - Roc'h Ruz: Quartzite summit ridge (0.55m gentle spread, clear of cairn walls)
    const stageCenterX = isBoss
      ? -24.5
      : isBarrow
        ? -8.0
        : isPenHir
          ? WORLD_LANDMARKS.penHirEncounter.x
          : isYeunElez
            ? WORLD_LANDMARKS.yeunEncounter.x
            : isRochRuz
              ? WORLD_LANDMARKS.rochRuzEncounter.x
              : -10.8;
    const stageCenterZ = isBoss
      ? 9.5
      : isBarrow
        ? 56.5
        : isPenHir
          ? WORLD_LANDMARKS.penHirEncounter.z
          : isYeunElez
            ? WORLD_LANDMARKS.yeunEncounter.z
            : isRochRuz
              ? WORLD_LANDMARKS.rochRuzEncounter.z
              : 19.2;
    const stageYaw = isBoss
      ? -1.22
      : isBarrow
        ? 1.35
        : isPenHir
          ? 1.38
          : isYeunElez
            ? 0.0
            : isRochRuz
              ? -0.8
              : 1.18;
    const stageY = getWalkableHeight(stageCenterX, stageCenterZ).height;

    const fwdX = -Math.sin(stageYaw);
    const fwdZ = -Math.cos(stageYaw);
    const rightX = Math.cos(stageYaw);
    const rightZ = -Math.sin(stageYaw);

    const heroX = stageCenterX - fwdX * 3.4;
    const heroZ = stageCenterZ - fwdZ * 3.4;
    const heroY = getWalkableHeight(heroX, heroZ).height;

    const e0X = stageCenterX + fwdX * 3.4 - rightX * 1.4;
    const e0Z = stageCenterZ + fwdZ * 3.4 - rightZ * 1.4;
    const e0Y = getWalkableHeight(e0X, e0Z).height;

    const e1X = stageCenterX + fwdX * 3.4 + rightX * 1.4;
    const e1Z = stageCenterZ + fwdZ * 3.4 + rightZ * 1.4;
    const e1Y = getWalkableHeight(e1X, e1Z).height;

    runtimeState.player.x = heroX;
    runtimeState.player.y = heroY;
    runtimeState.player.z = heroZ;
    runtimeState.player.vx = 0;
    runtimeState.player.vz = 0;
    runtimeState.player.speed = 0;
    runtimeState.player.yaw = stageYaw;
    runtimeState.player.action = 'idle';
    runtimeState.player.actionTimer = 0;
    runtimeState.player.hitFlash = 0;

    runtimeState.battle = {
      stageCenterX,
      stageCenterZ,
      stageY,
      stageYaw,
      heroAnim: 'idle',
      heroAnimTimer: 0,
      activeEnemyIndex: 0,
      enemyAnims: ['idle', 'idle'],
      enemyAnimTimers: [0, 0],
      slowMoFactor: 1,
      cinematic: createIdleBattleCinematic(),
    };

    const enemies: BattleEnemyState[] = isBoss
      ? [
          {
            id: 'boss-sonneur',
            name: "Le Sonneur Englouti d'Ys",
            hp: 240,
            maxHp: 240,
            breakGauge: 0,
            maxBreak: 130,
            broken: false,
            intentName: "Glas d'Airain",
            intentBeats: 2,
            damagePerBeat: 17,
            markedByVeil: false,
            hitFlash: 0,
            slotIndex: 0,
            alive: true,
            isBoss: true,
          },
          {
            id: 'wraith-2',
            name: "Ombre d'Ys",
            hp: 95,
            maxHp: 95,
            breakGauge: 0,
            maxBreak: 85,
            broken: false,
            intentName: "Faux d'Ys",
            intentBeats: 2,
            damagePerBeat: 13,
            markedByVeil: false,
            hitFlash: 0,
            slotIndex: 1,
            alive: true,
            isBoss: false,
          },
        ]
      : isPenHir
        ? [
            {
              id: 'penhir-1',
              name: 'Revenant de Pen-Hir',
              hp: 150,
              maxHp: 150,
              breakGauge: 0,
              maxBreak: 110,
              broken: false,
              intentName: 'Lame de Saumure',
              intentBeats: 1,
              damagePerBeat: 19,
              markedByVeil: false,
              hitFlash: 0,
              slotIndex: 0,
              alive: true,
              isBoss: false,
            },
            {
              id: 'penhir-2',
              name: 'Guetteur des Falaises',
              hp: 115,
              maxHp: 115,
              breakGauge: 0,
              maxBreak: 95,
              broken: false,
              intentName: 'Embruns Tranchants',
              intentBeats: 2,
              damagePerBeat: 15,
              markedByVeil: false,
              hitFlash: 0,
              slotIndex: 1,
              alive: true,
              isBoss: false,
            },
          ]
        : isYeunElez
          ? [
              {
                id: 'yeun-1',
                name: 'Noyé du Youdig',
                hp: 165,
                maxHp: 165,
                breakGauge: 0,
                maxBreak: 115,
                broken: false,
                intentName: 'Souffle du Youdig',
                intentBeats: 2,
                damagePerBeat: 16,
                markedByVeil: false,
                hitFlash: 0,
                slotIndex: 0,
                alive: true,
                isBoss: false,
              },
              {
                id: 'yeun-2',
                name: 'Feu du Marais',
                hp: 125,
                maxHp: 125,
                breakGauge: 0,
                maxBreak: 95,
                broken: false,
                intentName: 'Feu-Follet Écarlate',
                intentBeats: 2,
                damagePerBeat: 15,
                markedByVeil: false,
                hitFlash: 0,
                slotIndex: 1,
                alive: true,
                isBoss: false,
              },
            ]
          : isRochRuz
            ? [
                {
                  id: 'rochruz-1',
                  name: 'Sentinelle de Quartz',
                  hp: 185,
                  maxHp: 185,
                  breakGauge: 0,
                  maxBreak: 125,
                  broken: false,
                  intentName: 'Éclat de Quartz',
                  intentBeats: 1,
                  damagePerBeat: 21,
                  markedByVeil: false,
                  hitFlash: 0,
                  slotIndex: 0,
                  alive: true,
                  isBoss: false,
                },
                {
                  id: 'rochruz-2',
                  name: "Ombre de l'Arrée",
                  hp: 140,
                  maxHp: 140,
                  breakGauge: 0,
                  maxBreak: 105,
                  broken: false,
                  intentName: 'Givre de Quartzite',
                  intentBeats: 2,
                  damagePerBeat: 16,
                  markedByVeil: false,
                  hitFlash: 0,
                  slotIndex: 1,
                  alive: true,
                  isBoss: false,
                },
              ]
            : isBarrow
              ? [
                  {
                    id: 'wraith-1',
                    name: 'Spectre du Voile',
                    hp: 110,
                    maxHp: 110,
                    breakGauge: 0,
                    maxBreak: 95,
                    broken: false,
                    intentName: 'Griffe du Voile',
                    intentBeats: 1,
                    damagePerBeat: 17,
                    markedByVeil: false,
                    hitFlash: 0,
                    slotIndex: 0,
                    alive: true,
                    isBoss: false,
                  },
                  {
                    id: 'wraith-2',
                    name: "Ombre d'Ys",
                    hp: 90,
                    maxHp: 90,
                    breakGauge: 0,
                    maxBreak: 85,
                    broken: false,
                    intentName: "Faux d'Ys",
                    intentBeats: 2,
                    damagePerBeat: 13,
                    markedByVeil: false,
                    hitFlash: 0,
                    slotIndex: 1,
                    alive: true,
                    isBoss: false,
                  },
                ]
              : [
                  {
                    id: 'wraith-1',
                    name: 'Spectre du Voile',
                    hp: 115,
                    maxHp: 115,
                    breakGauge: 0,
                    maxBreak: 100,
                    broken: false,
                    intentName: 'Griffe du Voile',
                    intentBeats: 1,
                    damagePerBeat: 18,
                    markedByVeil: false,
                    hitFlash: 0,
                    slotIndex: 0,
                    alive: true,
                    isBoss: false,
                  },
                  {
                    id: 'wraith-2',
                    name: "Ombre d'Ys",
                    hp: 100,
                    maxHp: 100,
                    breakGauge: 0,
                    maxBreak: 90,
                    broken: false,
                    intentName: "Faux d'Ys",
                    intentBeats: 2,
                    damagePerBeat: 14,
                    markedByVeil: false,
                    hitFlash: 0,
                    slotIndex: 1,
                    alive: true,
                    isBoss: false,
                  },
                ];

    runtimeState.wraiths = [
      {
        id: enemies[0].id,
        name: enemies[0].name,
        x: e0X,
        y: e0Y,
        z: e0Z,
        yaw: stageYaw + Math.PI,
        hp: enemies[0].hp,
        maxHp: enemies[0].maxHp,
        state: 'idle',
        stateTimer: 0,
        attackCooldown: 0,
        hitFlash: 0,
      },
      {
        id: enemies[1].id,
        name: enemies[1].name,
        x: e1X,
        y: e1Y,
        z: e1Z,
        yaw: stageYaw + Math.PI,
        hp: enemies[1].hp,
        maxHp: enemies[1].maxHp,
        state: 'idle',
        stateTimer: 0,
        attackCooldown: 0,
        hitFlash: 0,
      },
    ];

    const battleHp = isBoss
      ? Math.max(state.hp, Math.round(state.maxHp * 0.85))
      : state.maxHp;

    const nextWeather: StoryWeatherStage =
      state.storyWeatherStage === 'storm_break'
        ? 'storm_break'
        : isBoss
          ? 'squall'
          : state.storyWeatherStage;

    // Relic `torc_tumulus`: +1 Élan at the start of every battle!
    const startAp = state.relics.includes('torc_tumulus') ? 4 : 3;
    // Relic `tourbe_yeun`: 24 spectral Shield HP at the start of every battle!
    const startShieldHp = state.relics.includes('tourbe_yeun') ? 24 : 0;

    if (regionBannerTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(regionBannerTimeoutId);
      regionBannerTimeoutId = null;
    }

    const introCallout = isBoss
      ? "LE SONNEUR ENGLOUTI D'YS S'ÉVEILLE !"
      : isPenHir
        ? 'LES VEILLEURS DE PEN-HIR SURGISSENT !'
        : isYeunElez
          ? "LES ÂMES DU YOUDIG S'ÉLÈVENT !"
          : isRochRuz
            ? "LA VIGIE DE QUARTZ S'ÉVEILLE !"
            : isBarrow
              ? 'LES GARDIENS DU TUMULUS SURGISSENT !'
              : "FAILLE DE L'ANNWN OUVERTE !";

    const introTitle = isBoss
      ? "LE SONNEUR ENGLOUTI D'YS"
      : isPenHir
        ? 'POINTE DE PEN-HIR'
        : isYeunElez
          ? 'GOUFFRE DU YOUDIG'
          : isRochRuz
            ? "SOMMET DE ROC'H RUZ"
            : isBarrow
              ? 'TUMULUS DES LANDES'
              : null;

    set({
      mode: 'BATTLE',
      hp: battleHp,
      interactPrompt: null,
      activeRegionBanner: null,
      logbookOpen: false,
      settingsOpen: false,
      worldMapOpen: false,
      bountyBoardOpen: false,
      wraithsSpawned: true,
      activeWraithCount: 2,
      storyWeatherStage: nextWeather,
      battle: {
        active: true,
        isStoryEncounter,
        isBossEncounter: isBoss,
        encounterKind,
        bossPhase: 1,
        phase: 'INTRO',
        turnNumber: 1,
        ap: startAp,
        maxAp: 6,
        selectedTargetIndex: 0,
        guardActive: false,
        shieldHp: startShieldHp,
        enemies,
        pendingAction: null,
        attackQte: null,
        enemyTelegraph: null,
        callout: {
          text: introCallout,
          tone: isBoss ? 'gold' : 'cyan',
          seq: 1,
        },
        cameraCue: 'wide_dramatic',
        slowMoFactor: 1,
        cinematicTitle: introTitle,
        letterboxActive: false,
        floatingPopups: [],
      },
    });

    eventBus.emit('WRAITHS_SPAWNED', { count: 2 });
    eventBus.emit('BATTLE_STARTED', { isStoryEncounter });
  },

  endBattle: (victory) => {
    const state = get();
    const isStory = state.battle.isStoryEncounter;
    const isBoss = state.battle.isBossEncounter;
    const encounterKind = state.battle.encounterKind;

    runtimeState.battle.heroAnim = 'idle';
    runtimeState.battle.heroAnimTimer = 0;
    runtimeState.battle.enemyAnims = [];
    runtimeState.battle.enemyAnimTimers = [];
    runtimeState.battle.slowMoFactor = 1;
    Object.assign(runtimeState.battle.cinematic, createIdleBattleCinematic());
    runtimeState.wraiths = [];
    runtimeState.camera.yaw = runtimeState.player.yaw;
    runtimeState.camera.pitch = 0.22;

    if (victory) {
      const recoveredHp = isBoss
        ? Math.min(state.maxHp, Math.max(state.hp, Math.round(state.maxHp * 0.85)))
        : state.maxHp;

      set({
        mode: 'FOOT',
        hp: recoveredHp,
        activeWraithCount: 0,
        banishedWraiths: isBoss ? true : state.banishedWraiths,
        bossDefeated: isBoss ? true : state.bossDefeated,
        breachCleared: encounterKind === 'breach' ? true : state.breachCleared,
        barrowCleared: encounterKind === 'barrow' ? true : state.barrowCleared,
        penHirCleared: encounterKind === 'pen_hir' ? true : state.penHirCleared,
        yeunElezCleared: encounterKind === 'yeun_elez' ? true : state.yeunElezCleared,
        rochRuzCleared: encounterKind === 'roch_ruz' ? true : state.rochRuzCleared,
        battle: createInitialBattleState(),
        interactPrompt: null,
      });

      if (isBoss) {
        state.addLogbookEntry({
          id: 'wraiths_banished',
          title: "Le Sonneur Englouti d'Ys vaincu",
          summary:
            "Le titan sonneur du glas englouti et son ombre ont été renvoyés dans l'Annwn au pied du menhir. L'écho d'Ys résonne désormais vers la chapelle de l'îlot.",
          category: 'combat',
          artImage: `${import.meta.env.BASE_URL}art/dolmen-combat.jpeg`,
        });
        get().grantRelic('eclat_menhir');
        eventBus.emit('ALL_WRAITHS_BANISHED', undefined);
        state.pushToast(
          "Le Sonneur Englouti est banni ! Rejoignez la barque au ponton pour gagner la chapelle.",
          'cyan'
        );
      } else if (encounterKind === 'barrow') {
        state.addLogbookEntry({
          id: 'barrow_purified',
          title: 'Tumulus des Landes purifié',
          summary:
            "Les spectres veillant devant la sépulture mégalithique ont été dissipés. Parmi les pierres levées reposait le Torc du Tumulus.",
          category: 'combat',
          artImage: `${import.meta.env.BASE_URL}art/ritual-menhir.jpeg`,
        });
        get().grantRelic('torc_tumulus');
        state.pushToast(
          'Tumulus des Landes purifié ! Continuez au Nord vers le Belvédère de Crozon.',
          'cyan'
        );
      } else if (encounterKind === 'pen_hir') {
        state.addLogbookEntry({
          id: 'pen_hir_purified',
          title: 'Pointe de Pen-Hir purifiée',
          summary:
            "Le Revenant de Pen-Hir et le Guetteur des Falaises ont été renvoyés vers la mer d'Iroise. Sur le promontoire battu par les embruns brillait l'Écaille de Pen-Hir.",
          category: 'combat',
          artImage: `${import.meta.env.BASE_URL}art/cliff-menhir.jpeg`,
        });
        get().grantRelic('ecaille_pen_hir');
        state.pushToast(
          "Pointe de Pen-Hir purifiée ! Les falaises s'apaisent face aux Tas de Pois.",
          'cyan'
        );
      } else if (encounterKind === 'yeun_elez') {
        state.addLogbookEntry({
          id: 'yeun_elez_purified',
          title: 'Gouffre du Youdig apaisé',
          summary:
            "Les âmes noyées du marais noir ont regagné le silence de la tourbe. Sur l'îlot central reposait la Tourbe du Yeun.",
          category: 'combat',
          artImage: `${import.meta.env.BASE_URL}art/dolmen-combat.jpeg`,
        });
        get().grantRelic('tourbe_yeun');
        state.pushToast(
          'Gouffre du Youdig apaisé ! Les brumes du Yeun Elez retombent.',
          'cyan'
        );
      } else if (encounterKind === 'roch_ruz') {
        state.addLogbookEntry({
          id: 'roch_ruz_purified',
          title: "Sommet de Roc'h Ruz purifié",
          summary:
            "La Sentinelle de Quartz et l'Ombre de l'Arrée ont été brisées sur la plus haute crête du Finistère. Un cristal pur de Quartz de Roc'h Ruz repose au pied du cairn.",
          category: 'combat',
          artImage: `${import.meta.env.BASE_URL}art/ritual-menhir.jpeg`,
        });
        get().grantRelic('quartz_roch_ruz');
        state.pushToast(
          "Sommet de Roc'h Ruz purifié ! La crête des Monts d'Arrée rayonne.",
          'cyan'
        );
      } else {
        get().grantRelic('goutte_annwn');
        state.pushToast(
          'Faille spectrale refermée ! Votre vitalité est restaurée.',
          'cyan'
        );
      }
    } else {
      const restoredHp = isBoss ? Math.round(state.maxHp * 0.85) : state.maxHp;
      set({
        mode: 'FOOT',
        hp: restoredHp,
        activeWraithCount: 0,
        battle: createInitialBattleState(),
        interactPrompt: null,
      });
      state.pushToast(
        isBoss
          ? "Votre lanterne vous arrache au Glas — touchez le Menhir ou la Faille Spectrale pour retenter l'épreuve."
          : 'Votre lanterne dissipe les ombres — vitalité restaurée.',
        'amber'
      );
    }

    eventBus.emit('BATTLE_ENDED', { victory, isStoryEncounter: isStory });
    get().saveExpedition(false);
  },

  setBattleState: (patch) => {
    set((s) => ({
      battle:
        typeof patch === 'function' ? patch(s.battle) : { ...s.battle, ...patch },
    }));
  },

  selectBattleTarget: (index) => {
    const b = get().battle;
    if (!b.active || index < 0 || index >= b.enemies.length) return;
    if (!b.enemies[index].alive) return;
    set({ battle: { ...b, selectedTargetIndex: index } });
  },

  markWraithBanished: (remaining) => {
    const state = get();
    set({
      activeWraithCount: remaining,
      banishedWraiths: remaining === 0 ? true : state.banishedWraiths,
    });
    if (remaining === 0) {
      state.addLogbookEntry({
        id: 'wraiths_banished',
        title: 'Spectres de l’Annwn repoussés',
        summary:
          'Les entités surgies du menhir ont été dissipées. L’écho d’Ys vibre désormais vers la chapelle de l’îlot.',
        category: 'combat',
        artImage: `${import.meta.env.BASE_URL}art/dolmen-combat.jpeg`,
      });
      eventBus.emit('ALL_WRAITHS_BANISHED', undefined);
      state.pushToast(
        'Les Spectres sont bannis ! Rejoignez la barque au ponton pour gagner la chapelle.',
        'cyan'
      );
    }
  },

  boardBoat: () => {
    set({ mode: 'BOAT', interactPrompt: null });
    eventBus.emit('BOAT_BOARDED', undefined);
    get().pushToast(
      'À bord de la barque ! Q/D pour barrer, ESPACE au rythme de la houle pour ramer.',
      'amber'
    );
  },

  dockBoat: (pier) => {
    const state = get();
    const waterlogged = runtimeState.boat.waterLevel >= 45;

    if (pier === 'chapel') {
      runtimeState.player.x = 15.6;
      runtimeState.player.y = 0.85;
      runtimeState.player.z = -13.3;
      runtimeState.player.yaw = -0.8;
      runtimeState.boat.x = WORLD_LANDMARKS.chapelDockBoatPos.x;
      runtimeState.boat.z = WORLD_LANDMARKS.chapelDockBoatPos.z;
      runtimeState.boat.vx = 0;
      runtimeState.boat.vz = 0;
      runtimeState.boat.angularVel = 0;

      set({
        mode: 'FOOT',
        arrivedByBoat: true,
        waterloggedBoat: state.waterloggedBoat || waterlogged,
        interactPrompt: null,
      });

      get().discoverRegion('cove');
      get().discoverFastTravel('pier_chapel');
      state.addLogbookEntry({
        id: 'chapel_landing',
        title: 'Accostage à l’Îlot de la Chapelle',
        summary: waterlogged
          ? 'Traversée périlleuse dans le clapot de Crozon — la barque a embarqué de l’eau. La chapelle en ruine domine le piton.'
          : 'Traversée maîtrisée à travers les courants de la crique. Une lanterne vacille devant le porche de la chapelle.',
        category: 'navigation',
        artImage: `${import.meta.env.BASE_URL}art/cove-boat.jpeg`,
      });
      state.pushToast(
        'Accosté au ponton de la chapelle ! Montez rencontrer Yann le Veilleur.',
        'amber'
      );
    } else if (pier === 'penhir') {
      runtimeState.player.x = -244.0;
      runtimeState.player.y = 0.85;
      runtimeState.player.z = -18.0;
      runtimeState.player.yaw = Math.PI * 0.5;
      runtimeState.camera.yaw = Math.PI * 0.5;
      runtimeState.camera.pitch = 0.22;
      runtimeState.boat.x = WORLD_LANDMARKS.penHirDockBoatPos.x;
      runtimeState.boat.z = WORLD_LANDMARKS.penHirDockBoatPos.z;
      runtimeState.boat.vx = 0;
      runtimeState.boat.vz = 0;
      runtimeState.boat.angularVel = 0;

      set({
        mode: 'FOOT',
        arrivedByBoat: true,
        waterloggedBoat: state.waterloggedBoat || waterlogged,
        interactPrompt: null,
      });

      get().discoverRegion('pen_hir');
      get().discoverFastTravel('pier_penhir');
      state.addLogbookEntry({
        id: 'penhir_landing',
        title: "Accostage à l'Anse de Pen-Hir",
        summary:
          "La barque a touché la cale abritée sous les falaises de grès armoricain. Plus haut veillent le calvaire et les Tas de Pois fouettés par l'Iroise.",
        category: 'navigation',
        artImage: `${import.meta.env.BASE_URL}art/cove-boat.jpeg`,
      });
      state.pushToast(
        "Accosté à l'Anse de Pen-Hir ! Montez vers le calvaire et les falaises.",
        'amber'
      );
    } else if (pier === 'anse_est') {
      runtimeState.player.x = 196.0;
      runtimeState.player.y = 0.85;
      runtimeState.player.z = -24.0;
      runtimeState.player.yaw = -Math.PI * 0.5;
      runtimeState.camera.yaw = -Math.PI * 0.5;
      runtimeState.camera.pitch = 0.22;
      runtimeState.boat.x = WORLD_LANDMARKS.eastDockBoatPos.x;
      runtimeState.boat.z = WORLD_LANDMARKS.eastDockBoatPos.z;
      runtimeState.boat.vx = 0;
      runtimeState.boat.vz = 0;
      runtimeState.boat.angularVel = 0;

      set({
        mode: 'FOOT',
        arrivedByBoat: true,
        waterloggedBoat: state.waterloggedBoat || waterlogged,
        interactPrompt: null,
      });

      get().discoverRegion('cove');
      get().discoverFastTravel('pier_anse_est');
      state.addLogbookEntry({
        id: 'anse_est_landing',
        title: "Accostage à la Cale de l'Anse Est",
        summary:
          "La barque est amarrée à l'est de la crique. Le sentier escarpé s'élève vers le dôme de Mont Saint-Michel de Brasparts et les Monts d'Arrée.",
        category: 'navigation',
        artImage: `${import.meta.env.BASE_URL}art/cove-boat.jpeg`,
      });
      state.pushToast(
        "Accosté à la Cale de l'Anse Est ! Le sentier monte vers Brasparts.",
        'amber'
      );
    } else {
      runtimeState.player.x = -2.2;
      runtimeState.player.y = 0.85;
      runtimeState.player.z = 16.6;
      runtimeState.boat.x = WORLD_LANDMARKS.boatInitialPos.x;
      runtimeState.boat.z = WORLD_LANDMARKS.boatInitialPos.z;
      runtimeState.boat.vx = 0;
      runtimeState.boat.vz = 0;
      runtimeState.boat.angularVel = 0;
      set({ mode: 'FOOT', interactPrompt: null });
      state.pushToast('Barque amarrée au ponton de la grève.', 'info');
    }

    eventBus.emit('BOAT_DOCKED', { pier });
    get().saveExpedition(false);
  },

  addLogbookEntry: (entry) => {
    set((s) => {
      if (s.logbook.some((e) => e.id === entry.id)) {
        return {
          logbook: s.logbook.map((e) =>
            e.id === entry.id ? { ...e, ...entry, timestamp: nowTimeStr() } : e
          ),
        };
      }
      return {
        logbook: [{ ...entry, timestamp: nowTimeStr() }, ...s.logbook],
      };
    });
    eventBus.emit('LOGBOOK_UPDATED', { title: entry.title });
  },

  grantItem: (itemName) => {
    set((s) =>
      s.inventory.includes(itemName) ? s : { inventory: [...s.inventory, itemName] }
    );
    get().pushToast(`Objet reçu : ${itemName}`, 'amber');
    if (itemName.toLowerCase().includes('médaillon') || itemName.toLowerCase().includes('sainte-marine')) {
      get().grantRelic('medaillon_sainte_marine');
    }
  },

  unlockOpenSea: (reason) => {
    const state = get();
    if (state.openSeaUnlocked) return;

    if (beaconCutsceneTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(beaconCutsceneTimeoutId);
      beaconCutsceneTimeoutId = null;
    }

    set({
      openSeaUnlocked: true,
      storyWeatherStage: 'storm_break',
      beaconCutsceneActive: true,
    });

    get().grantRelic('compas_amers');

    state.addLogbookEntry({
      id: 'open_sea_route',
      title: 'La Passe du Large est ouverte',
      summary: `Yann le Veilleur vous a confié les amers entre les récifs : ${reason}. Les balises s'embraseront au nord de la crique, dévoilant au loin les flèches englouties d'Ys.`,
      category: 'yann',
      artImage: `${import.meta.env.BASE_URL}art/yann-tavern.jpeg`,
    });

    eventBus.emit('BEACON_CUTSCENE_STARTED', undefined);
    eventBus.emit('OPEN_SEA_UNLOCKED', { reason });
    state.pushToast(
      'Route vers le large débloquée ! Reprenez la barque vers les balises au Nord.',
      'cyan'
    );

    if (typeof window !== 'undefined') {
      beaconCutsceneTimeoutId = window.setTimeout(() => {
        beaconCutsceneTimeoutId = null;
        useGameStore.getState().setBeaconCutsceneActive(false);
      }, 4200);
    }

    get().saveExpedition(false);
  },

  pushToast: (text, tone = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        get().removeToast(id);
      }, 4800);
    }
  },

  removeToast: (id) => {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  openDialogueWithYann: () => {
    const state = get();
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }

    // Ensure hero stands on the front-west porch in front of Yann so Yann turns his
    // sculpted face, eye-patch & lantern toward the cinematic dialogue camera (never his back!)
    const yann = WORLD_LANDMARKS.yannPos;
    const relX = runtimeState.player.x - yann.x;
    const relZ = runtimeState.player.z - yann.z;
    const frontDot = relX * -0.72 + relZ * 0.69;
    if (frontDot < 0.85) {
      const talkX = yann.x - 1.55;
      const talkZ = yann.z + 1.45;
      runtimeState.player.x = talkX;
      runtimeState.player.z = talkZ;
      runtimeState.player.y = getWalkableHeight(talkX, talkZ).height;
      runtimeState.player.vx = 0;
      runtimeState.player.vz = 0;
      runtimeState.player.speed = 0;
      runtimeState.player.yaw = Math.atan2(-(yann.x - talkX), -(yann.z - talkZ));
    }

    const hasHistory = state.dialogueHistory.length > 0;

    if (!hasHistory) {
      let greeting = '';
      if (state.classId === 'passeur-ecume') {
        greeting =
          "Hoo… tu tiens l'aviron comme quelqu'un qui connaît la houle d'Iroise. Approche de la lanterne. Qu'est-ce qu'un Passeur d'Écume vient chercher dans cette crique maudite ?";
      } else if (state.classId === 'ombrier-yeun') {
        greeting =
          "Halte là, marcheur du Yeun Elez ! Je reconnais cette lueur pâle sur ta serpe… Le Voile est déjà assez fin ici sans que tu ramènes les brumes des marais devant ma chapelle.";
      } else if (state.classId === 'barde-tisseur') {
        greeting =
          "Un Barde-Tisseur sous le grain ? Les chants d'Ys font tourner la tête aux fous et noient les barques. Parle clair, si tu veux que j'écoute.";
      } else {
        greeting =
          "Du granit plein les bottes et le marteau lourd à la main… Un Garde-Menhir. Tu viens voir si la pierre tient encore face à la marée d'Ys ?";
      }

      if (state.menhirActivated) {
        greeting +=
          " J'ai senti la terre gronder depuis le promontoire tout à l'heure — c'est toi qui as réveillé le vieux menhir, pas vrai ?";
      }
      if (state.waterloggedBoat) {
        greeting += " Et vu l'eau dans ta barque, la crique t'a déjà souhaité la bienvenue.";
      }

      set({
        mode: 'DIALOGUE',
        activeNpc: 'yann',
        interactPrompt: null,
        dialogueHistory: [
          {
            id: 'yann-intro',
            sender: 'yann',
            text: greeting,
          },
        ],
      });
    } else {
      set({ mode: 'DIALOGUE', activeNpc: 'yann', interactPrompt: null });
    }
  },

  openDialogueWithKatell: () => {
    const state = get();
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }

    // Place hero cleanly beside the crackling hearth facing Katell (~1.85m behind-left of
    // the dialogue camera so the player never clips into the lens while Katell faces the camera!)
    const katell = WORLD_LANDMARKS.katellPos;
    const talkX = 1.4;
    const talkZ = 97.6;
    runtimeState.player.x = talkX;
    runtimeState.player.z = talkZ;
    runtimeState.player.y = getWalkableHeight(talkX, talkZ).height;
    runtimeState.player.vx = 0;
    runtimeState.player.vz = 0;
    runtimeState.player.speed = 0;
    runtimeState.player.yaw = Math.atan2(-(katell.x - talkX), -(katell.z - talkZ));

    const hasHistory = state.katellDialogueHistory.length > 0;
    if (!hasHistory) {
      let greeting = '';
      if (state.classId === 'ombrier-yeun') {
        greeting =
          "Approche du feu, enfant du Yeun Elez… Je sens l'armoise et la tourbe sur ton manteau. Mes herbes ne valent peut-être pas celles des marais, mais la houle de Crozon réveille des morts bien plus anciens ce soir.";
      } else if (state.classId === 'garde-menhir') {
        greeting =
          "Réchauffe tes mains près de la braise, Garde-Menhir. On dit que la grande pierre du promontoire bourdonne depuis la marée haute… et que le Sonneur Englouti remue sous les vagues.";
      } else if (state.classId === 'passeur-ecume') {
        greeting =
          "Un marin d'Iroise dans nos landes ! Assieds-toi près du chaudron. Si tu descends vers la Crique de Crozon au Nord, méfie-toi du Tumulus après le pont — et du vieux Yann à la chapelle, il a la rancune salée.";
      } else {
        greeting =
          "Entre dans la lueur du foyer, Barde-Tisseur. Tes cordes vibrent déjà à l'appel du Nord… Prends donc une bolée de tisane avant de franchir le pont du ruisseau vers le Tumulus et la crique.";
      }

      set({
        mode: 'DIALOGUE',
        activeNpc: 'katell',
        interactPrompt: null,
        katellDialogueHistory: [
          {
            id: 'katell-intro',
            sender: 'katell',
            text: greeting,
          },
        ],
      });
    } else {
      set({ mode: 'DIALOGUE', activeNpc: 'katell', interactPrompt: null });
    }
  },

  openDialogueWithHermit: () => {
    const state = get();
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }

    const hadQuest = state.acceptedBounties.includes('quest_brasparts');
    set((s) => ({
      mode: 'DIALOGUE',
      activeNpc: 'ronan',
      interactPrompt: null,
      bountyBoardOpen: false,
      hermitMet: true,
      acceptedBounties: s.acceptedBounties.includes('quest_brasparts')
        ? s.acceptedBounties
        : [...s.acceptedBounties, 'quest_brasparts'],
    }));

    if (!hadQuest) {
      const questDef = BOUNTIES_CATALOG.quest_brasparts;
      eventBus.emit('BOUNTY_ACCEPTED', {
        bountyId: questDef.id,
        title: questDef.title,
      });
    }

    if (!get().logbook.some((e) => e.id === 'met_frere_ronan')) {
      get().addLogbookEntry({
        id: 'met_frere_ronan',
        title: 'Frère Ronan du Mont Saint-Michel',
        summary:
          "Au sommet de Brasparts, l'ermite Frère Ronan veille sur la cloche d'airain qui répond au glas englouti d'Ys. Brisez les trois sceaux du Finistère — Pen-Hir, le Youdig et Roc'h Ruz — avant de la faire retentir.",
        category: 'exploration',
        artImage: `${import.meta.env.BASE_URL}art/cliff-menhir.jpeg`,
      });
    }

    get().saveExpedition(false);
  },

  closeDialogue: () => {
    set({ mode: 'FOOT', pendingTensionChoice: null });
    get().saveExpedition(false);
  },

  setDialogueBusy: (busy) => set({ dialogueBusy: busy }),

  addDialogueMessage: (msg) => {
    set((s) => ({
      dialogueHistory: [
        ...s.dialogueHistory,
        { ...msg, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
      ],
    }));
  },

  addKatellMessage: (msg) => {
    set((s) => ({
      katellDialogueHistory: [
        ...s.katellDialogueHistory,
        { ...msg, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
      ],
    }));
  },

  setKatellMood: (mood) => set({ katellMood: mood }),

  healFromKatell: () => {
    const state = get();
    set({ hp: state.maxHp });
    eventBus.emit('KATELL_HEALED', undefined);
    get().pushToast(
      "Katell vous tend une tisane brûlante de bruyère et d'armoise — vitalité entièrement restaurée !",
      'amber'
    );
    get().saveExpedition(false);
  },

  setPendingTensionChoice: (choice) => set({ pendingTensionChoice: choice }),

  updateYannState: (updater) => {
    set((s) => ({ yann: updater(s.yann) }));
  },

  restAtTavernHearth: () => {
    const state = get();
    set({ hp: state.maxHp, stamina: state.maxStamina });
    eventBus.emit('KATELL_HEALED', undefined);
    get().pushToast(
      "L'âtre de L'Ancre d'Ys réchauffe vos membres — vitalité et endurance entièrement restaurées !",
      'amber'
    );
    get().saveExpedition(false);
  },

  inspectTavernSeaChart: () => {
    const lines: ReadonlyArray<{ text: string; tone: 'cyan' | 'amber' }> = [
      {
        text: "Carte d'Iroise : trois récifs dentelés ferment la Passe du Large au nord de la chapelle de Crozon.",
        tone: 'cyan',
      },
      {
        text: "À l'encre sépia, un vieux compas désigne le Tumulus des Landes et la pierre levée du promontoire.",
        tone: 'amber',
      },
      {
        text: "Dans la marge effacée : « Quand la marée descend sous le glas d'Ys, les flèches percent encore l'écume. »",
        tone: 'cyan',
      },
    ];
    const entry = lines[tavernChartLoreIdx % lines.length];
    tavernChartLoreIdx += 1;
    get().pushToast(entry.text, entry.tone);
  },

  talkToTavernPatron: (patron) => {
    if (patron === 'sailor') {
      const lines = [
        "« Approche tes mains de la braise… ce suroît de Cornouaille gèle jusqu'à la moelle. »",
        "« J'ai entendu sonner la cloche sous les vagues hier soir. Ni mon père ni moi n'y retournons avant l'aube. »",
        "« Yann veille toujours là-haut sur son piton. Parle-lui franchement, il déteste les beaux discours. »",
        "« Au nord du ruisseau, les pierres du Tumulus murmurent quand la brume devient bleue. »",
      ];
      get().pushToast(lines[tavernSailorLineIdx % lines.length], 'amber');
      tavernSailorLineIdx += 1;
    } else {
      const lines = [
        "« Bienvenue à L'Ancre d'Ys, voyageur ! Assieds-toi près du feu, le crachin n'est pas prêt de faiblir. »",
        "« Une bolée de cidre trouble de Ker-Ys ? Elle remet d'aplomb même après une traversée d'Iroise. »",
        "« Katell cueille encore sa bruyère dehors sous l'averse — va donc la saluer près du chaudron du hameau. »",
        "« Si tu comptes déchiffrer la grande carte marine, jette un œil à la table près de la fenêtre plombée. »",
      ];
      get().pushToast(lines[tavernKeeperLineIdx % lines.length], 'amber');
      tavernKeeperLineIdx += 1;
    }
  },

  saveExpedition: (manual = false) => {
    const state = get();
    if (state.mode === 'CLASS_SELECT') return;
    const saved = saveExpeditionToStorage(state, runtimeState);
    if (!saved) {
      if (manual) {
        get().pushToast(
          "Impossible d'enregistrer l'expédition dans le navigateur.",
          'danger'
        );
      }
      return;
    }
    runtimeState.lastSavedPlayerPos = {
      x: saved.player.x,
      z: saved.player.z,
    };
    set({ lastSavedAt: saved.savedAt });
    eventBus.emit('GAME_SAVED', { manual });
    if (manual) {
      get().pushToast('Expédition sauvegardée dans les chroniques.', 'amber');
    }
  },

  resumeSavedExpedition: () => {
    const save = loadSavedExpedition();
    if (!save) return false;

    if (beaconCutsceneTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(beaconCutsceneTimeoutId);
      beaconCutsceneTimeoutId = null;
    }
    if (braspartsBellTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(braspartsBellTimeoutId);
      braspartsBellTimeoutId = null;
    }
    if (regionBannerTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(regionBannerTimeoutId);
      regionBannerTimeoutId = null;
    }

    const cls = CHARACTER_CLASSES[save.classId];
    const maxHp = computeEffectiveMaxHp(save.classId, save.relics);
    const maxStamina = cls.stats.maxStamina;
    const playerY =
      save.mode === 'FOOT'
        ? getWalkableHeight(save.player.x, save.player.z).height
        : save.player.y;

    runtimeState.player = {
      x: save.player.x,
      y: playerY,
      z: save.player.z,
      vx: 0,
      vz: 0,
      yaw: save.player.yaw,
      speed: 0,
      action: 'idle',
      actionTimer: 0,
      guardStartTime: -10,
      counterWindowTimer: 0,
      spellCooldownTimer: 0,
      invulnTimer: 0,
      hitFlash: 0,
      veilVisionTimer: 0,
    };
    runtimeState.camera = {
      yaw: save.player.yaw,
      pitch: 0.22,
      pointerLocked: false,
      shake: 0,
    };
    runtimeState.boat = {
      x: save.boat.x,
      y: 0,
      z: save.boat.z,
      yaw: save.boat.yaw,
      vx: 0,
      vz: 0,
      angularVel: 0,
      roll: 0,
      pitch: 0,
      oarPhase: 0,
      oarStrokeBoost: 0,
      waterLevel: save.boat.waterLevel,
      swellPhase: 0,
      lastRowResult: '',
      lastRowTimer: 0,
    };
    runtimeState.wraiths = [];
    runtimeState.battle = {
      stageCenterX: WORLD_LANDMARKS.spectralBreach.x,
      stageCenterZ: WORLD_LANDMARKS.spectralBreach.z,
      stageY: WORLD_LANDMARKS.spectralBreach.y,
      stageYaw: 0.35,
      heroAnim: 'idle',
      heroAnimTimer: 0,
      activeEnemyIndex: 0,
      enemyAnims: [],
      enemyAnimTimers: [],
      slowMoFactor: 1,
      cinematic: createIdleBattleCinematic(),
    };
    runtimeState.menhirPulseTimer = 0;
    runtimeState.braspartsBellPulseTimer = 0;
    runtimeState.lastSavedPlayerPos = {
      x: save.player.x,
      z: save.player.z,
    };

    const fastTravel = Array.from(
      new Set<FastTravelId>([
        'hamlet_signpost',
        'pier_boarding',
        ...save.discoveredFastTravel,
      ])
    );

    set({
      mode: save.mode,
      classId: save.classId,
      hp: Math.min(maxHp, Math.max(1, save.hp)),
      maxHp,
      stamina: Math.min(maxStamina, Math.max(0, save.stamina)),
      maxStamina,
      lanternOn: save.lanternOn,
      spellReadyRatio: 1,
      counterWindowActive: false,
      veilVisionActive: false,
      menhirActivated: save.menhirActivated,
      wraithsSpawned: save.wraithsSpawned,
      banishedWraiths: save.banishedWraiths,
      bossDefeated: save.bossDefeated,
      activeWraithCount: 0,
      arrivedByBoat: save.arrivedByBoat,
      waterloggedBoat: save.waterloggedBoat,
      openSeaUnlocked: save.openSeaUnlocked,
      breachCleared: save.breachCleared,
      barrowCleared: save.barrowCleared,
      penHirCleared: save.penHirCleared,
      yeunElezCleared: save.yeunElezCleared,
      rochRuzCleared: save.rochRuzCleared,
      bountyBoardOpen: false,
      bountyBoardRead: save.bountyBoardRead,
      acceptedBounties: save.acceptedBounties,
      hermitMet: save.hermitMet,
      braspartsBellRung: save.braspartsBellRung,
      braspartsBellCutsceneActive: false,
      trueEndingArmed: save.trueEndingArmed,
      storyWeatherStage: save.storyWeatherStage,
      beaconCutsceneActive: false,
      inventory: save.inventory,
      relics: save.relics,
      readSteles: save.readSteles,
      discoveredRegions: save.discoveredRegions,
      discoveredFastTravel: fastTravel,
      activeRegionBanner: null,
      logbook: save.logbook,
      battle: createInitialBattleState(),
      activeNpc: 'yann',
      yann: save.yann,
      dialogueHistory: save.dialogueHistory,
      katellDialogueHistory: save.katellDialogueHistory,
      katellMood: save.katellMood,
      pendingTensionChoice: null,
      interactPrompt: null,
      logbookOpen: false,
      settingsOpen: false,
      worldMapOpen: false,
      lastSavedAt: save.savedAt,
    });

    get().pushToast(
      `Expédition reprise (${cls.name}) — Bon retour en Finistère.`,
      'cyan'
    );
    return true;
  },

  clearSaveAndReset: () => {
    clearSavedExpedition();
    get().resetSlice();
    set({ lastSavedAt: null });
    get().pushToast('Sauvegarde effacée.', 'info');
  },

  resetSlice: () => {
    if (beaconCutsceneTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(beaconCutsceneTimeoutId);
      beaconCutsceneTimeoutId = null;
    }
    if (braspartsBellTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(braspartsBellTimeoutId);
      braspartsBellTimeoutId = null;
    }
    if (regionBannerTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(regionBannerTimeoutId);
      regionBannerTimeoutId = null;
    }
    runtimeState.battle = {
      stageCenterX: WORLD_LANDMARKS.spectralBreach.x,
      stageCenterZ: WORLD_LANDMARKS.spectralBreach.z,
      stageY: WORLD_LANDMARKS.spectralBreach.y,
      stageYaw: 0.35,
      heroAnim: 'idle',
      heroAnimTimer: 0,
      activeEnemyIndex: 0,
      enemyAnims: [],
      enemyAnimTimers: [],
      slowMoFactor: 1,
      cinematic: createIdleBattleCinematic(),
    };
    runtimeState.wraiths = [];
    runtimeState.braspartsBellPulseTimer = 0;
    set({
      mode: 'CLASS_SELECT',
      battle: createInitialBattleState(),
      relics: [],
      readSteles: [],
      storyWeatherStage: 'drizzle',
      beaconCutsceneActive: false,
      bossDefeated: false,
      activeNpc: 'yann',
      dialogueHistory: [],
      katellDialogueHistory: [],
      katellMood: 'warm',
      discoveredRegions: [],
      discoveredFastTravel: ['hamlet_signpost', 'pier_boarding'],
      activeRegionBanner: null,
      breachCleared: false,
      barrowCleared: false,
      penHirCleared: false,
      yeunElezCleared: false,
      rochRuzCleared: false,
      bountyBoardOpen: false,
      bountyBoardRead: false,
      acceptedBounties: [],
      hermitMet: false,
      braspartsBellRung: false,
      braspartsBellCutsceneActive: false,
      trueEndingArmed: false,
      logbookOpen: false,
      settingsOpen: false,
      worldMapOpen: false,
      lastSavedAt: getSaveSummary()?.savedAt ?? null,
    });
  },
}));
