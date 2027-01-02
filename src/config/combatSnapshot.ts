import { CHARACTER_CLASSES, type ClassId } from './classes';
import { type DifficultyId, isDifficultyId } from './difficulty';
import {
  type WeaponUpgradeTier,
  getWeaponUpgradeStats,
  sanitizeWeaponUpgradeTier,
} from './forging';
import {
  CLASS_MASTERY_UNLOCK_RANK,
  getRankAtkMultiplier,
  isClassMasteryUnlocked,
} from './progression';
import type { AfflictionId, RelicId } from './relics';

// ============================================================================
// PURE COMBAT SNAPSHOT CONTRACT (Phase 0 -> Phase 1 & Phase 2 decoupling)
// Zero Zustand, Three.js, or audio dependencies.
// ============================================================================

/**
 * Five Breton elemental domains planned for Phase 1.1.
 */
export type CombatDomainId = 'granit' | 'ecume' | 'tempete' | 'foyer' | 'voile';

/**
 * Five core RPG attributes planned for Phase 2.1.
 */
export interface HeroAttributes {
  vigueur: number;
  trempe: number;
  vivacite: number;
  arcane: number;
  verve: number;
}

/**
 * Accessibility presets for QTE & defense timing (Phase 1.1).
 */
export type CombatAccessibilityMode =
  | 'standard'
  | 'wide_windows'
  | 'assisted'
  | 'tactical_auto';

/**
 * Optional combat posture modifiers (Phase 1.1: 3 switchable postures per class).
 */
export interface HeroPostureBonuses {
  damageMult?: number;
  breakMult?: number;
  defenseMult?: number;
  parryBonusSec?: number;
  dodgeBonusSec?: number;
}

/**
 * Optional equipment & rune bonuses (Phase 2.2: weapon/armor/accessories/runes).
 */
export interface EquipmentCombatBonuses {
  atkBonus?: number;
  atkMultiplierBonus?: number;
  breakBonus?: number;
  defenseBonus?: number;
  maxHpBonus?: number;
  critDamageBonus?: number;
  domainAffinities?: Partial<Record<CombatDomainId, number>>;
}

/**
 * Pure, immutable snapshot of hero combat state passed into `battleMath.ts`
 * and `qteTiming.ts`. Completely decoupled from Zustand store & equipment internals.
 */
export interface HeroCombatSnapshot {
  classId: ClassId;
  rank: number;
  /** Mirrors `rank` in Phase 0; Phase 2 supplies RPG level 1..30+. */
  level: number;
  masteryUnlocked: boolean;
  hp: number;
  maxHp: number;
  shieldHp: number;
  guardActive: boolean;
  /** Base class attack & defense stats */
  lightDamage: number;
  heavyDamage: number;
  spellDamage: number;
  parryWindowSec: number;
  dodgeDistance: number;
  /** Progression & weapon forge multipliers */
  rankAtkMultiplier: number;
  weaponUpgradeTier: WeaponUpgradeTier;
  weaponAtkBonus: number;
  weaponBreakBonus: number;
  /** Multiplicative weapon damage factor (e.g. 1.0, 1.15, 1.30, 1.45). */
  weaponAtkMultiplier: number;
  /** Roast duel / buff break bonus percentage (e.g. 15 => +15% Break). */
  breakBonusPct: number;
  relics: ReadonlyArray<RelicId>;
  playerAfflictions: ReadonlyArray<AfflictionId>;
  lanternOilBoostTurns: number;
  playerMarkedTurns: number;
  difficulty: DifficultyId;
  veilPressure: number;
  counterBonusActive: boolean;
  // ---- Phase 1 & Phase 2 optional extension hooks (safe defaults) ----
  attributes?: Readonly<Partial<HeroAttributes>>;
  postureId?: string | null;
  postureBonuses?: Readonly<HeroPostureBonuses>;
  equipmentBonuses?: Readonly<EquipmentCombatBonuses>;
  domainAffinities?: Readonly<Partial<Record<CombatDomainId, number>>>;
  passiveIds?: ReadonlyArray<string>;
  accessibilityMode: CombatAccessibilityMode;
}

/**
 * Minimal structural input accepted by `buildHeroCombatSnapshot`.
 * Compatible with both `useGameStore.getState()` and plain test objects.
 */
export interface HeroCombatSnapshotSource {
  classId: ClassId;
  rank: number;
  hp: number;
  maxHp: number;
  level?: number;
  masteryUnlocked?: boolean;
  weaponUpgradeTier?: WeaponUpgradeTier | number;
  breakBonusPct?: number;
  relics?: ReadonlyArray<RelicId>;
  difficulty?: DifficultyId;
  veilPressure?: number;
  shieldHp?: number;
  guardActive?: boolean;
  playerAfflictions?: ReadonlyArray<AfflictionId>;
  lanternOilBoostTurns?: number;
  playerMarkedTurns?: number;
  counterBonusActive?: boolean;
  battle?: {
    shieldHp?: number;
    guardActive?: boolean;
    playerAfflictions?: ReadonlyArray<AfflictionId>;
    lanternOilBoostTurns?: number;
    playerMarkedTurns?: number;
  };
  attributes?: Readonly<Partial<HeroAttributes>>;
  postureId?: string | null;
  postureBonuses?: Readonly<HeroPostureBonuses>;
  equipmentBonuses?: Readonly<EquipmentCombatBonuses>;
  domainAffinities?: Readonly<Partial<Record<CombatDomainId, number>>>;
  passiveIds?: ReadonlyArray<string>;
  accessibilityMode?: CombatAccessibilityMode;
}

export function buildHeroCombatSnapshot(
  source: HeroCombatSnapshotSource
): HeroCombatSnapshot {
  const cls = CHARACTER_CLASSES[source.classId] ?? CHARACTER_CLASSES['garde-menhir'];
  const safeRank =
    Number.isFinite(source.rank) && source.rank >= 1 ? Math.floor(source.rank) : 1;
  const safeLevel =
    typeof source.level === 'number' && Number.isFinite(source.level) && source.level >= 1
      ? Math.floor(source.level)
      : safeRank;
  const tier = sanitizeWeaponUpgradeTier(source.weaponUpgradeTier ?? 0);
  const weaponStats = getWeaponUpgradeStats(tier);
  const difficulty: DifficultyId = isDifficultyId(source.difficulty)
    ? source.difficulty
    : 'veilleur';

  const shieldHp = Math.max(
    0,
    Math.floor(source.shieldHp ?? source.battle?.shieldHp ?? 0)
  );
  const guardActive = Boolean(source.guardActive ?? source.battle?.guardActive ?? false);
  const playerAfflictions =
    source.playerAfflictions ?? source.battle?.playerAfflictions ?? [];
  const lanternOilBoostTurns = Math.max(
    0,
    Math.floor(
      source.lanternOilBoostTurns ?? source.battle?.lanternOilBoostTurns ?? 0
    )
  );
  const playerMarkedTurns = Math.max(
    0,
    Math.floor(source.playerMarkedTurns ?? source.battle?.playerMarkedTurns ?? 0)
  );

  const equipMaxHpBonus = source.equipmentBonuses?.maxHpBonus ?? 0;
  const maxHp = Math.max(
    1,
    Math.round(
      (Number.isFinite(source.maxHp) && source.maxHp > 0
        ? source.maxHp
        : cls.stats.maxHp) + equipMaxHpBonus
    )
  );
  const hp = Math.max(
    0,
    Math.min(maxHp, Math.round(Number.isFinite(source.hp) ? source.hp : maxHp))
  );

  const masteryUnlocked =
    typeof source.masteryUnlocked === 'boolean'
      ? source.masteryUnlocked
      : isClassMasteryUnlocked(safeRank);

  return {
    classId: cls.id,
    rank: safeRank,
    level: safeLevel,
    masteryUnlocked,
    hp,
    maxHp,
    shieldHp,
    guardActive,
    lightDamage: cls.stats.lightDamage,
    heavyDamage: cls.stats.heavyDamage,
    spellDamage: cls.stats.spellDamage,
    parryWindowSec: cls.stats.parryWindowSec,
    dodgeDistance: cls.stats.dodgeDistance,
    rankAtkMultiplier: getRankAtkMultiplier(safeRank),
    weaponUpgradeTier: tier,
    weaponAtkBonus: weaponStats.atkBonus,
    weaponBreakBonus: weaponStats.breakBonus,
    weaponAtkMultiplier: 1 + (weaponStats.atkMultiplierBonus ?? 0),
    breakBonusPct: Number.isFinite(source.breakBonusPct)
      ? Math.max(0, source.breakBonusPct as number)
      : 0,
    relics: source.relics ? [...source.relics] : [],
    playerAfflictions: [...playerAfflictions],
    lanternOilBoostTurns,
    playerMarkedTurns,
    difficulty,
    veilPressure: Number.isFinite(source.veilPressure)
      ? Math.max(0, Math.min(100, source.veilPressure as number))
      : 0,
    counterBonusActive: Boolean(source.counterBonusActive),
    attributes: source.attributes ? { ...source.attributes } : undefined,
    postureId: source.postureId ?? null,
    postureBonuses: source.postureBonuses ? { ...source.postureBonuses } : undefined,
    equipmentBonuses: source.equipmentBonuses
      ? { ...source.equipmentBonuses }
      : undefined,
    domainAffinities: source.domainAffinities
      ? { ...source.domainAffinities }
      : source.equipmentBonuses?.domainAffinities
        ? { ...source.equipmentBonuses.domainAffinities }
        : undefined,
    passiveIds: source.passiveIds ? [...source.passiveIds] : undefined,
    accessibilityMode: source.accessibilityMode ?? 'standard',
  };
}

export function hasSnapshotRelic(
  snapshot: Pick<HeroCombatSnapshot, 'relics'>,
  relicId: RelicId
): boolean {
  return snapshot.relics.includes(relicId);
}

export function hasSnapshotClassMastery(
  snapshot: Pick<HeroCombatSnapshot, 'classId' | 'rank' | 'masteryUnlocked'>,
  classId: ClassId
): boolean {
  return (
    snapshot.classId === classId &&
    (snapshot.masteryUnlocked || snapshot.rank >= CLASS_MASTERY_UNLOCK_RANK)
  );
}

export function isColdAfflictionUncountered(
  snapshot: Pick<HeroCombatSnapshot, 'playerAfflictions' | 'relics'>
): boolean {
  return (
    snapshot.playerAfflictions.includes('froid_marais') &&
    !snapshot.relics.includes('torc_tumulus') &&
    !snapshot.relics.includes('goutte_annwn')
  );
}

export { CLASS_MASTERY_UNLOCK_RANK };
