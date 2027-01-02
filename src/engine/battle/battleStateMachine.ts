import type { BattleEnemyState, BattlePhase, BattleState } from '../../state/gameStore';

// ============================================================================
// BATTLE STATE MACHINE (Phase transitions, input guards & timing constants)
// Pure TypeScript module — zero Zustand runtime dependencies.
// ============================================================================

export const BATTLE_TIMINGS = {
  INTRO_DURATION: 0.45,
  QTE_BEAT_DURATION: 0.68,
  QTE_RESOLVE_PAUSE: 0.08,
  BASIC_ATTACK_DURATION: 0.62,
  SKILL_CINEMATIC_DURATION: 1.05,
  SHIP_ACTION_DURATION: 0.78,
  LANTERN_HEAL_DURATION: 0.65,
  CONSUMABLE_DURATION: 0.5,
  GUARD_ANIM_DURATION: 0.35,
  ENEMY_INTRO_DURATION: 0.22,
  ENEMY_BROKEN_SKIP_DURATION: 0.35,
  SYNERGY_INTRO_DURATION: 0.4,
  TELEGRAPH_BEAT_DURATION: 0.9,
  TELEGRAPH_BEAT_PAUSE: 0.1,
  FEINT_STUTTER_DURATION: 0.26,
  COUNTER_ANIM_DURATION: 0.85,
  CYAN_INTERRUPT_PAUSE: 0.22,
  POPUP_TTL_SEC: 1.35,
} as const;

export const ALLOWED_BATTLE_PHASE_TRANSITIONS: Readonly<
  Record<BattlePhase, ReadonlyArray<BattlePhase>>
> = {
  INTRO: ['PLAYER_MENU'],
  PLAYER_MENU: ['PLAYER_QTE', 'PLAYER_ANIM'],
  PLAYER_QTE: ['PLAYER_ANIM'],
  PLAYER_ANIM: ['ENEMY_INTRO', 'PLAYER_MENU', 'VICTORY'],
  ENEMY_INTRO: ['ENEMY_TELEGRAPH', 'ENEMY_INTRO', 'PLAYER_MENU', 'VICTORY'],
  ENEMY_TELEGRAPH: [
    'ENEMY_TELEGRAPH',
    'COUNTER_ANIM',
    'ENEMY_INTRO',
    'PLAYER_MENU',
    'VICTORY',
    'DEFEAT',
  ],
  COUNTER_ANIM: ['ENEMY_INTRO', 'PLAYER_MENU', 'VICTORY'],
  VICTORY: [],
  DEFEAT: [],
};

export function canTransitionBattlePhase(
  from: BattlePhase,
  to: BattlePhase
): boolean {
  const allowed = ALLOWED_BATTLE_PHASE_TRANSITIONS[from];
  return Boolean(allowed && allowed.includes(to));
}

export function isTerminalBattlePhase(phase: BattlePhase): boolean {
  return phase === 'VICTORY' || phase === 'DEFEAT';
}

export function canChooseMenuAction(
  mode: string,
  battleActive: boolean,
  phase: BattlePhase
): boolean {
  return mode === 'BATTLE_25D' && battleActive && phase === 'PLAYER_MENU';
}

export function canSwitchPosture(
  mode: string,
  battleActive: boolean,
  phase: BattlePhase,
  postureSwitchedThisTurn: boolean
): boolean {
  return (
    canChooseMenuAction(mode, battleActive, phase) && !postureSwitchedThisTurn
  );
}

export function canUseShipAction(
  mode: string,
  battleActive: boolean,
  phase: BattlePhase,
  plateId: string,
  cooldownRemaining: number,
  currentAp: number,
  apCost: number
): boolean {
  return (
    canChooseMenuAction(mode, battleActive, phase) &&
    plateId === 'sea_battle' &&
    cooldownRemaining <= 0 &&
    currentAp >= apCost
  );
}

export function canAcceptAttackQteInput(
  mode: string,
  battleActive: boolean,
  phase: BattlePhase,
  attackQte: BattleState['attackQte']
): boolean {
  if (mode !== 'BATTLE_25D' || !battleActive) return false;
  if (phase !== 'PLAYER_QTE' || !attackQte || !attackQte.active) return false;
  return !attackQte.resolved;
}

export function canAcceptDefenseInput(
  mode: string,
  battleActive: boolean,
  phase: BattlePhase,
  enemyTelegraph: BattleState['enemyTelegraph'],
  attemptUsed: boolean
): boolean {
  if (mode !== 'BATTLE_25D' || !battleActive) return false;
  if (phase !== 'ENEMY_TELEGRAPH' || !enemyTelegraph || !enemyTelegraph.active) {
    return false;
  }
  return !enemyTelegraph.beatResolved && !attemptUsed;
}

export function getLivingTargetIndex(
  enemies: ReadonlyArray<Pick<BattleEnemyState, 'alive'>>,
  preferred: number
): number {
  if (preferred >= 0 && preferred < enemies.length && enemies[preferred].alive) {
    return preferred;
  }
  const firstAlive = enemies.findIndex((e) => e.alive);
  return firstAlive >= 0 ? firstAlive : 0;
}

export function findNextLivingEnemyIndex(
  enemies: ReadonlyArray<Pick<BattleEnemyState, 'alive'>>,
  startIndex: number
): number {
  for (let i = Math.max(0, startIndex); i < enemies.length; i++) {
    if (enemies[i].alive) return i;
  }
  return -1;
}

export function areAllEnemiesDefeated(
  enemies: ReadonlyArray<Pick<BattleEnemyState, 'alive'>>
): boolean {
  return enemies.every((e) => !e.alive);
}
