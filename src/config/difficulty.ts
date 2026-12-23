export type DifficultyId = 'recit' | 'veilleur' | 'annwn';

export interface DifficultyConfig {
  id: DifficultyId;
  label: string;
  subtitle: string;
  description: string;
  timingMultiplier: number;
  enemyDamageMultiplier: number;
  enemyHpMultiplier: number;
  bossSlowMoScale: number;
  rankOrder: number;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  recit: {
    id: 'recit',
    label: 'Récit',
    subtitle: 'Chronique indulgente',
    description:
      'Fenêtres de parade et d’esquive élargies (+40 %), dégâts ennemis réduits (-25 %). Idéal pour savourer le Finistère.',
    timingMultiplier: 1.4,
    enemyDamageMultiplier: 0.75,
    enemyHpMultiplier: 1.0,
    bossSlowMoScale: 1.0,
    rankOrder: 0,
  },
  veilleur: {
    id: 'veilleur',
    label: 'Veilleur',
    subtitle: 'Équilibre d’origine',
    description:
      'L’épreuve authentique de Penn-ar-Bed : parades exigeantes, feintes redoutables et progression équilibrée.',
    timingMultiplier: 1.0,
    enemyDamageMultiplier: 1.0,
    enemyHpMultiplier: 1.0,
    bossSlowMoScale: 1.0,
    rankOrder: 1,
  },
  annwn: {
    id: 'annwn',
    label: 'Annwn',
    subtitle: 'Glas impitoyable',
    description:
      'Fenêtres resserrées (-15 %), ennemis renforcés (+25 % PV et dégâts) et ralenti du Boss réduit au strict minimum.',
    timingMultiplier: 0.85,
    enemyDamageMultiplier: 1.25,
    enemyHpMultiplier: 1.25,
    bossSlowMoScale: 0.35,
    rankOrder: 2,
  },
};

export const DIFFICULTY_LIST: ReadonlyArray<DifficultyConfig> = [
  DIFFICULTIES.recit,
  DIFFICULTIES.veilleur,
  DIFFICULTIES.annwn,
];

export function isDifficultyId(v: unknown): v is DifficultyId {
  return v === 'recit' || v === 'veilleur' || v === 'annwn';
}

export function getDifficultyConfig(id: DifficultyId): DifficultyConfig {
  return DIFFICULTIES[id] ?? DIFFICULTIES.veilleur;
}

export function pickLowerDifficulty(a: DifficultyId, b: DifficultyId): DifficultyId {
  return getDifficultyConfig(a).rankOrder <= getDifficultyConfig(b).rankOrder ? a : b;
}
