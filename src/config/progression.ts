import type { ClassId } from './classes';
import type { HeroAttributes } from './combatSnapshot';

// ============================================================================
// LEGACY RANK PROGRESSION (1 -> 6) — STRICT BACKWARD COMPATIBILITY
// Used by combatSnapshot.ts, battleMath.ts, heroSlice.ts, saveSystem.ts,
// DiegeticHud.tsx, LogbookDrawer.tsx, and Phase 0 test suites.
// ============================================================================

export const MAX_RANK = 6;
export const CLASS_MASTERY_UNLOCK_RANK = 5;

export function isClassMasteryUnlocked(rank: number): boolean {
  return Number.isFinite(rank) && rank >= CLASS_MASTERY_UNLOCK_RANK;
}

export const RANK_XP_THRESHOLDS: readonly number[] = [0, 120, 300, 550, 880, 1300];

export const XP_REWARDS = {
  loreStele: 20,
  bountyCompleted: 20,
  shrineBreach: 100,
  shrineBarrow: 100,
  shrinePenHir: 120,
  shrineYeunElez: 130,
  shrineRochRuz: 140,
  bossSonneur: 180,
  // Phase 2+ RPG progression sources
  seaSalvage: 30,
  roastDuelWin: 35,
  sideQuest: 90,
  mainQuestStep: 140,
  dungeonClear: 220,
  legendaryHunt: 450,
} as const;

export interface RankProgressInfo {
  rank: number;
  xp: number;
  currentFloorXp: number;
  nextRankXp: number | null;
  progressRatio: number;
  hpMultiplier: number;
  atkMultiplier: number;
}

export function computeRankFromXp(xp: number): number {
  const safeXp = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  let rank = 1;
  for (let i = 1; i < RANK_XP_THRESHOLDS.length; i++) {
    if (safeXp >= RANK_XP_THRESHOLDS[i]) {
      rank = i + 1;
    } else {
      break;
    }
  }
  return Math.min(MAX_RANK, Math.max(1, rank));
}

export function getRankHpMultiplier(rank: number): number {
  const r = Math.min(MAX_RANK, Math.max(1, Math.floor(Number.isFinite(rank) ? rank : 1)));
  return 1 + (r - 1) * 0.08;
}

export function getRankAtkMultiplier(rank: number): number {
  const r = Math.min(MAX_RANK, Math.max(1, Math.floor(Number.isFinite(rank) ? rank : 1)));
  return 1 + (r - 1) * 0.06;
}

export function getRankProgress(xp: number): RankProgressInfo {
  const safeXp = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  const rank = computeRankFromXp(safeXp);
  const currentFloorXp = RANK_XP_THRESHOLDS[rank - 1] ?? 0;
  const nextRankXp = rank < MAX_RANK ? (RANK_XP_THRESHOLDS[rank] ?? null) : null;
  const progressRatio =
    nextRankXp === null
      ? 1
      : Math.max(0, Math.min(1, (safeXp - currentFloorXp) / Math.max(1, nextRankXp - currentFloorXp)));

  return {
    rank,
    xp: safeXp,
    currentFloorXp,
    nextRankXp,
    progressRatio,
    hpMultiplier: getRankHpMultiplier(rank),
    atkMultiplier: getRankAtkMultiplier(rank),
  };
}

export interface ClassMasteryDef {
  classId: ClassId;
  name: string;
  shortBadge: string;
  description: string;
}

export const CLASS_MASTERIES: Record<ClassId, ClassMasteryDef> = {
  'garde-menhir': {
    classId: 'garde-menhir',
    name: 'Cœur de Menhir',
    shortBadge: 'Cœur de Menhir',
    description:
      'Contre-Attaque +30% dégâts & Brisure ; chaque Parade Parfaite confère +18 Bouclier.',
  },
  'passeur-ecume': {
    classId: 'passeur-ecume',
    name: 'Souffle du Suroît',
    shortBadge: 'Souffle du Suroît',
    description:
      'Chaque Esquive Parfaite confère +1 Élan ; chaque frappe QTE Parfaite gagne +15% dégâts.',
  },
  'barde-tisseur': {
    classId: 'barde-tisseur',
    name: 'Cantique du Sanctuaire',
    shortBadge: 'Cantique du Sanctuaire',
    description:
      'Lancer une Compétence Runique soigne +10% PV max et confère +14 Bouclier.',
  },
  'ombrier-yeun': {
    classId: 'ombrier-yeun',
    name: "Faucheur de l'Annwn",
    shortBadge: "Faucheur de l'Annwn",
    description:
      "Marque de l'Annwn porte le bonus de dégâts à +75% (au lieu de +50%) et ajoute +18 Brisure.",
  },
};

// ============================================================================
// PHASE 2.1 RPG PROGRESSION (NIVEAUX 1 -> 30, CAP NG+ 35) & 5 ATTRIBUTS
// ============================================================================

export const MAX_LEVEL = 30;
export const NG_PLUS_MAX_LEVEL = 35;
export const STAT_POINTS_PER_LEVEL = 2;
export const TALENT_POINTS_PER_LEVEL = 1;

/**
 * 35 cumulative XP thresholds (index 0 = Lv 1, index 29 = Lv 30, index 34 = Lv 35 NG+).
 * Smooth convex curve calibrated for a 10-20h campaign:
 * - Act I (Crozon / Pen-Hir, ~1200-2200 XP) -> Levels 7-9
 * - Act II-III (Iroise / Landevennec / Huelgoat) -> Levels 10-20
 * - Act IV-V (Yeun Elez / Monts d'Arree / Ruines d'Ys) -> Levels 21-30
 * - Endgame / NG+ (Mode Annwn+) -> Levels 31-35
 */
export const LEVEL_XP_THRESHOLDS: readonly number[] = [
  0,      // Lv 1
  100,    // Lv 2  (+100)
  240,    // Lv 3  (+140)
  420,    // Lv 4  (+180)
  650,    // Lv 5  (+230)
  930,    // Lv 6  (+280)
  1270,   // Lv 7  (+340)
  1670,   // Lv 8  (+400)
  2140,   // Lv 9  (+470)
  2690,   // Lv 10 (+550)  -- Palier 10
  3330,   // Lv 11 (+640)
  4070,   // Lv 12 (+740)
  4920,   // Lv 13 (+850)
  5890,   // Lv 14 (+970)
  6990,   // Lv 15 (+1100)
  8230,   // Lv 16 (+1240)
  9620,   // Lv 17 (+1390)
  11170,  // Lv 18 (+1550)
  12890,  // Lv 19 (+1720)
  14790,  // Lv 20 (+1900) -- Palier 20
  16880,  // Lv 21 (+2090)
  19170,  // Lv 22 (+2290)
  21670,  // Lv 23 (+2500)
  24390,  // Lv 24 (+2720)
  27340,  // Lv 25 (+2950)
  30530,  // Lv 26 (+3190)
  33970,  // Lv 27 (+3440)
  37670,  // Lv 28 (+3700)
  41640,  // Lv 29 (+3970)
  45890,  // Lv 30 (+4250) -- Palier 30 (Cap Campagne)
  50500,  // Lv 31 (+4610) -- NG+ Annwn+
  55500,  // Lv 32 (+5000)
  60900,  // Lv 33 (+5400)
  66700,  // Lv 34 (+5800)
  73000,  // Lv 35 (+6300) -- Cap NG+
] as const;

export interface LevelProgressInfo {
  level: number;
  maxLevel: number;
  xp: number;
  currentFloorXp: number;
  nextLevelXp: number | null;
  xpIntoLevel: number;
  xpNeededForNext: number;
  progressRatio: number;
  isMaxLevel: boolean;
  legacyRank: number;
  totalStatPointsEarned: number;
  totalTalentPointsEarned: number;
}

function clampMaxLevel(maxLevel?: number): number {
  if (typeof maxLevel !== 'number' || !Number.isFinite(maxLevel)) {
    return MAX_LEVEL;
  }
  return Math.min(NG_PLUS_MAX_LEVEL, Math.max(1, Math.floor(maxLevel)));
}

/**
 * Computes hero RPG level from cumulative XP, bounded by `maxLevel` (default 30, NG+ up to 35).
 */
export function computeLevelFromXp(xp: number, maxLevel: number = MAX_LEVEL): number {
  const cap = clampMaxLevel(maxLevel);
  const safeXp = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  let level = 1;
  for (let i = 1; i < cap && i < LEVEL_XP_THRESHOLDS.length; i++) {
    if (safeXp >= LEVEL_XP_THRESHOLDS[i]) {
      level = i + 1;
    } else {
      break;
    }
  }
  return Math.min(cap, Math.max(1, level));
}

/**
 * Maps RPG level (1..35) onto legacy rank (1..6) for combat & HUD backward compatibility:
 * Lv 1-4 -> Rank 1 | Lv 5-9 -> Rank 2 | Lv 10-14 -> Rank 3 |
 * Lv 15-19 -> Rank 4 | Lv 20-24 -> Rank 5 (Class Mastery) | Lv 25-35 -> Rank 6.
 */
export function levelToLegacyRank(level: number): number {
  const safeLevel =
    Number.isFinite(level) && level >= 1 ? Math.floor(level) : 1;
  return Math.min(MAX_RANK, Math.max(1, Math.floor(safeLevel / 5) + 1));
}

export function getLevelProgress(
  xp: number,
  maxLevel: number = MAX_LEVEL
): LevelProgressInfo {
  const cap = clampMaxLevel(maxLevel);
  const safeXp = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  const level = computeLevelFromXp(safeXp, cap);
  const currentFloorXp = LEVEL_XP_THRESHOLDS[level - 1] ?? 0;
  const nextLevelXp = level < cap ? (LEVEL_XP_THRESHOLDS[level] ?? null) : null;
  const isMaxLevel = nextLevelXp === null;
  const xpIntoLevel = Math.max(0, safeXp - currentFloorXp);
  const xpNeededForNext = isMaxLevel
    ? 0
    : Math.max(0, nextLevelXp - safeXp);
  const span = isMaxLevel ? 1 : Math.max(1, nextLevelXp - currentFloorXp);
  const progressRatio = isMaxLevel
    ? 1
    : Math.max(0, Math.min(1, xpIntoLevel / span));

  return {
    level,
    maxLevel: cap,
    xp: safeXp,
    currentFloorXp,
    nextLevelXp,
    xpIntoLevel,
    xpNeededForNext,
    progressRatio,
    isMaxLevel,
    legacyRank: levelToLegacyRank(level),
    totalStatPointsEarned: (level - 1) * STAT_POINTS_PER_LEVEL,
    totalTalentPointsEarned: (level - 1) * TALENT_POINTS_PER_LEVEL,
  };
}

/**
 * Modest inn respec fee in Écus scaling linearly with hero level
 * (Lv 1: 25 Écus, Lv 10: 160 Écus, Lv 20: 310 Écus, Lv 30: 460 Écus).
 */
export function getRespecCostEcus(level: number): number {
  const safeLevel =
    Number.isFinite(level) && level >= 1
      ? Math.min(NG_PLUS_MAX_LEVEL, Math.floor(level))
      : 1;
  return 25 + (safeLevel - 1) * 15;
}

// ============================================================================
// 5 HERO ATTRIBUTES (aligned with HeroAttributes in combatSnapshot.ts)
// ============================================================================

export type HeroAttributeId = keyof HeroAttributes;

export const HERO_ATTRIBUTE_IDS: readonly HeroAttributeId[] = [
  'vigueur',
  'trempe',
  'vivacite',
  'arcane',
  'verve',
] as const;

export interface HeroAttributeMeta {
  id: HeroAttributeId;
  name: string;
  shortLabel: string;
  accentColor: string;
  description: string;
  effects: readonly string[];
}

export const HERO_ATTRIBUTE_META: Record<HeroAttributeId, HeroAttributeMeta> = {
  vigueur: {
    id: 'vigueur',
    name: 'Vigueur',
    shortLabel: 'VIG',
    accentColor: '#e06b5c',
    description:
      'Endurance des corps façonnés par le vent salé : accroît les PV max, la tenue face aux afflictions et la récupération en auberge.',
    effects: [
      '+7 PV max par point investi',
      '+1 Défense tous les 4 points',
      'Renforce la résistance aux afflictions et la récupération en auberge',
    ],
  },
  trempe: {
    id: 'trempe',
    name: 'Trempe',
    shortLabel: 'TRE',
    accentColor: '#c89b54',
    description:
      'Force d’âme et poids du bras armé : amplifie les frappes physiques, le domaine Granit, la Brisure et la solidité de garde.',
    effects: [
      '+1,5 Attaque et +1,25 Brisure par point investi',
      '+1 Défense tous les 2 points · +3 ms de fenêtre de Parade',
      '+1,2% d’affinité Granit par point total',
    ],
  },
  vivacite: {
    id: 'vivacite',
    name: 'Vivacité',
    shortLabel: 'VIV',
    accentColor: '#54c8d8',
    description:
      'Vif-argent du caboteur et réflexes de l’escrimeur : accroît les dégâts critiques, l’esquive, la vitesse en mer et l’affinité Tempête.',
    effects: [
      '+1,5% dégâts critiques et +4 ms d’Esquive par point investi',
      '+1% vitesse en mer tous les 2 points',
      '+0,6% d’affinité Tempête par point total',
    ],
  },
  arcane: {
    id: 'arcane',
    name: 'Arcane',
    shortLabel: 'ARC',
    accentColor: '#66e3c4',
    description:
      'Sensibilité aux runes d’Ys et aux courants du Seuil : amplifie les sorts Écume, Tempête, Foyer et Voile ainsi que les reliques.',
    effects: [
      '+1,1 Attaque runique par point investi',
      '+1,2% affinité Écume & Foyer · +1,0% Tempête · +1,5% Voile',
      'Amplifie la puissance des compétences élémentaires et reliques',
    ],
  },
  verve: {
    id: 'verve',
    name: 'Verve',
    shortLabel: 'VER',
    accentColor: '#e5b84b',
    description:
      'Gouaille bretonne, présence et finesse diplomatique : domine les Joutes Verbales, fait baisser les prix et révèle les failles adverses.',
    effects: [
      '+1 bonus de Joute Verbale (Panache & réparties) tous les 2 points',
      '-1% sur les prix marchands et auberges tous les 2 points (cap 35%)',
      'Aide à percer l’intention et les points faibles des PNJ',
    ],
  },
};

/**
 * Starting level-1 attributes per class (equal total budget of 30 points each).
 */
export const BASE_CLASS_ATTRIBUTES: Record<ClassId, HeroAttributes> = {
  'garde-menhir': {
    vigueur: 9,
    trempe: 9,
    vivacite: 4,
    arcane: 4,
    verve: 4,
  },
  'passeur-ecume': {
    vigueur: 6,
    trempe: 6,
    vivacite: 9,
    arcane: 4,
    verve: 5,
  },
  'barde-tisseur': {
    vigueur: 4,
    trempe: 3,
    vivacite: 6,
    arcane: 8,
    verve: 9,
  },
  'ombrier-yeun': {
    vigueur: 5,
    trempe: 5,
    vivacite: 7,
    arcane: 9,
    verve: 4,
  },
};

export function createEmptyAllocatedAttributes(): HeroAttributes {
  return {
    vigueur: 0,
    trempe: 0,
    vivacite: 0,
    arcane: 0,
    verve: 0,
  };
}

export function sanitizeAllocatedAttributes(raw: unknown): HeroAttributes {
  const empty = createEmptyAllocatedAttributes();
  if (!raw || typeof raw !== 'object') {
    return empty;
  }
  const src = raw as Partial<Record<HeroAttributeId, unknown>>;
  for (const id of HERO_ATTRIBUTE_IDS) {
    const val = src[id];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      empty[id] = Math.floor(val);
    }
  }
  return empty;
}

export function getTotalAllocatedPoints(
  allocated: Partial<HeroAttributes> | null | undefined
): number {
  if (!allocated) return 0;
  let sum = 0;
  for (const id of HERO_ATTRIBUTE_IDS) {
    const v = allocated[id];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      sum += Math.floor(v);
    }
  }
  return sum;
}

export function getAvailableStatPoints(
  level: number,
  allocated: Partial<HeroAttributes> | null | undefined
): number {
  const safeLevel =
    Number.isFinite(level) && level >= 1
      ? Math.min(NG_PLUS_MAX_LEVEL, Math.floor(level))
      : 1;
  const totalEarned = (safeLevel - 1) * STAT_POINTS_PER_LEVEL;
  return Math.max(0, totalEarned - getTotalAllocatedPoints(allocated));
}

