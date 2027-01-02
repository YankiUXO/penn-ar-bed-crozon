import type { ClassId } from './classes';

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
