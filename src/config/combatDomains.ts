import type { CombatDomainId } from './combatSnapshot';
import type { EnemyArchetypeId } from './worldContract';

export type { CombatDomainId };

// ============================================================================
// FIVE BRETON COMBAT DOMAINS, STATUSES, AFFINITIES & ELEMENTAL REACTIONS
// Pure config module — zero Zustand, Three.js, or audio dependencies.
// ============================================================================

export const COMBAT_DOMAIN_IDS: readonly CombatDomainId[] = [
  'granit',
  'ecume',
  'tempete',
  'foyer',
  'voile',
] as const;

export type DomainAffinityRelation = 'weak' | 'neutral' | 'resist' | 'immune';

export const DOMAIN_AFFINITY_MULTIPLIERS: Readonly<
  Record<DomainAffinityRelation, number>
> = {
  weak: 1.45,
  neutral: 1.0,
  resist: 0.65,
  immune: 0,
};

export type CombatStatusId =
  | 'fissure'
  | 'trempe'
  | 'etourdi'
  | 'brulure_foyer'
  | 'effroi'
  | 'silence'
  | 'marque_annwn'
  | 'brulure_sel';

export interface CombatStatusInstance {
  id: CombatStatusId;
  turns: number;
  stacks?: number;
  sourceDomain?: CombatDomainId;
}

export interface CombatStatusMeta {
  id: CombatStatusId;
  label: string;
  shortLabel: string;
  colorHex: string;
  description: string;
}

export const COMBAT_STATUS_META: Record<CombatStatusId, CombatStatusMeta> = {
  fissure: {
    id: 'fissure',
    label: 'Fissuré',
    shortLabel: 'FIS',
    colorHex: '#d4a359',
    description: '-20 % DEF : subit +20 % de dégâts supplémentaires.',
  },
  trempe: {
    id: 'trempe',
    label: 'Trempé',
    shortLabel: 'TRM',
    colorHex: '#38bdf8',
    description:
      'Vulnérable à Tempête (+25 %) et prépare Fracassement (Granit) ou Arc d’Iroise (Tempête).',
  },
  etourdi: {
    id: 'etourdi',
    label: 'Étourdi',
    shortLabel: 'ÉTO',
    colorHex: '#93c5fd',
    description:
      'Entrave le tempo ennemi : réduit sa puissance (-20 %) ou retarde son attaque.',
  },
  brulure_foyer: {
    id: 'brulure_foyer',
    label: 'Brûlure du Foyer',
    shortLabel: 'BRÛ',
    colorHex: '#fb923c',
    description:
      'Flamme sacrée infligeant des dégâts continus en début de tour ennemi.',
  },
  effroi: {
    id: 'effroi',
    label: 'Effroi',
    shortLabel: 'EFF',
    colorHex: '#a78bfa',
    description:
      'Terreur de l’Annwn : réduit de 20 % les dégâts infligés par la cible.',
  },
  silence: {
    id: 'silence',
    label: 'Silence',
    shortLabel: 'SIL',
    colorHex: '#67e8f9',
    description:
      'Empêche les chants, incantations et sorts chargés interruptibles.',
  },
  marque_annwn: {
    id: 'marque_annwn',
    label: "Marque de l'Annwn",
    shortLabel: 'MRQ',
    colorHex: '#5ef7be',
    description:
      '+40 % de dégâts subis et prépare Purification (Foyer) ou Détonation de l’Annwn (Voile).',
  },
  brulure_sel: {
    id: 'brulure_sel',
    label: 'Brûlure de Sel',
    shortLabel: 'SEL',
    colorHex: '#22d3ee',
    description:
      'Corrosion marine infligeant des dégâts salins continus chaque tour.',
  },
};

export interface CombatDomainMeta {
  id: CombatDomainId;
  name: string;
  shortLabel: string;
  colorHex: string;
  glowHex: string;
  badgeGlyph: string;
  defaultStatus: CombatStatusId;
  description: string;
}

export const COMBAT_DOMAINS: Record<CombatDomainId, CombatDomainMeta> = {
  granit: {
    id: 'granit',
    name: 'Granit',
    shortLabel: 'GRN',
    colorHex: '#c89b54',
    glowHex: '#f1d08a',
    badgeGlyph: '◆',
    defaultStatus: 'fissure',
    description:
      'Force tellurique et lourde Brisure : brise la Carapace de Quartz, applique Fissuré et déclenche Fracassement sur cible Trempée.',
  },
  ecume: {
    id: 'ecume',
    name: 'Écume',
    shortLabel: 'ÉCU',
    colorHex: '#38bdf8',
    glowHex: '#93e7ff',
    badgeGlyph: '≈',
    defaultStatus: 'trempe',
    description:
      'Sel et ressac d’Iroise : applique Trempé ou Brûlure de Sel pour préparer les réactions Granit et Tempête.',
  },
  tempete: {
    id: 'tempete',
    name: 'Tempête',
    shortLabel: 'TMP',
    colorHex: '#7cb8ff',
    glowHex: '#d8ebff',
    badgeGlyph: '⚡',
    defaultStatus: 'etourdi',
    description:
      'Rafales du suroît et éclairs : haute cadence, applique Étourdi et déclenche Arc d’Iroise sur cible Trempée.',
  },
  foyer: {
    id: 'foyer',
    name: 'Foyer',
    shortLabel: 'FOY',
    colorHex: '#f08a24',
    glowHex: '#ffd166',
    badgeGlyph: '✹',
    defaultStatus: 'brulure_foyer',
    description:
      'Braise sacrée et purification : inflige Brûlure du Foyer, excelle contre les spectres et déclenche Purification sur Marque de l’Annwn.',
  },
  voile: {
    id: 'voile',
    name: 'Voile',
    shortLabel: 'VOI',
    colorHex: '#7c5cff',
    glowHex: '#4cf2df',
    badgeGlyph: '◈',
    defaultStatus: 'marque_annwn',
    description:
      'Runes d’Ys et seuil de l’Annwn : perce les défenses, pose Marque de l’Annwn, Silence ou Effroi, et déclenche Détonation de l’Annwn.',
  },
};

export type ElementalReactionId =
  | 'fracassement'
  | 'arc_iroise'
  | 'purification'
  | 'detonation_annwn';

export type CombatVfxId =
  | 'slash_granit'
  | 'slash_ecume'
  | 'slash_tempete'
  | 'slash_foyer'
  | 'slash_voile'
  | 'skill_brise_menhir'
  | 'skill_egide_granit'
  | 'skill_seisme_alignements'
  | 'skill_estoc_ecume'
  | 'skill_harpon_abysses'
  | 'skill_vague_iroise'
  | 'skill_gwerz_dissonance'
  | 'skill_chant_apaisement'
  | 'skill_requiem_ys'
  | 'skill_marque_annwn'
  | 'skill_etreinte_ronces'
  | 'skill_moisson_seuil'
  | 'reaction_fracassement'
  | 'reaction_arc_iroise'
  | 'reaction_purification'
  | 'reaction_detonation_annwn'
  | 'boss_glas_airain'
  | 'boss_maree_abysses'
  | 'ship_harpon_proue'
  | 'ship_fanal_antivoile'
  | 'ship_manoeuvre_barre'
  | 'ship_joute_pont'
  | 'counter_parry_burst'
  | 'interrupt_cyan_shatter'
  | 'posture_shift';

export interface ElementalReactionResult {
  id: ElementalReactionId;
  label: string;
  calloutText: string;
  domainColor: string;
  bonusDamageMult: number;
  bonusBreak: number;
  aoeSplashRatio: number;
  healHeroPct: number;
  consumeStatus: CombatStatusId;
  vfxId: CombatVfxId;
}

export interface EnemyDomainProfile {
  primaryDomain: CombatDomainId;
  weak: ReadonlyArray<CombatDomainId>;
  resist: ReadonlyArray<CombatDomainId>;
  immune?: ReadonlyArray<CombatDomainId>;
}

export const ENEMY_DOMAIN_PROFILES: Record<EnemyArchetypeId, EnemyDomainProfile> = {
  garde_cairn: {
    primaryDomain: 'granit',
    weak: ['ecume', 'voile'],
    resist: ['granit', 'foyer'],
  },
  hurleur_voile: {
    primaryDomain: 'voile',
    weak: ['foyer', 'granit'],
    resist: ['voile'],
  },
  lame_brume: {
    primaryDomain: 'ecume',
    weak: ['tempete', 'foyer'],
    resist: ['ecume'],
  },
  boss_sonneur_ys: {
    primaryDomain: 'voile',
    weak: ['foyer', 'tempete'],
    resist: ['ecume', 'voile'],
  },
  spectre_voile: {
    primaryDomain: 'voile',
    weak: ['foyer', 'granit'],
    resist: ['voile'],
  },
  ombre_ys: {
    primaryDomain: 'ecume',
    weak: ['foyer', 'tempete'],
    resist: ['ecume', 'voile'],
  },
};

export function getEnemyDomainAffinity(
  archetypeId: EnemyArchetypeId | undefined,
  domain: CombatDomainId | undefined
): DomainAffinityRelation {
  if (!archetypeId || !domain) return 'neutral';
  const profile = ENEMY_DOMAIN_PROFILES[archetypeId];
  if (!profile) return 'neutral';
  if (profile.immune?.includes(domain)) return 'immune';
  if (profile.weak.includes(domain)) return 'weak';
  if (profile.resist.includes(domain)) return 'resist';
  return 'neutral';
}

export function getDomainMultiplier(relation: DomainAffinityRelation): number {
  return DOMAIN_AFFINITY_MULTIPLIERS[relation] ?? 1.0;
}

export function getSlashVfxForDomain(domain: CombatDomainId): CombatVfxId {
  switch (domain) {
    case 'granit':
      return 'slash_granit';
    case 'ecume':
      return 'slash_ecume';
    case 'tempete':
      return 'slash_tempete';
    case 'foyer':
      return 'slash_foyer';
    case 'voile':
      return 'slash_voile';
  }
}

export function evaluateElementalReaction(
  incomingDomain: CombatDomainId | undefined,
  existingStatuses: ReadonlyArray<CombatStatusInstance | CombatStatusId> | undefined
): ElementalReactionResult | null {
  if (!incomingDomain || !existingStatuses || existingStatuses.length === 0) {
    return null;
  }

  const hasStatus = (id: CombatStatusId): boolean =>
    existingStatuses.some((entry) =>
      typeof entry === 'string' ? entry === id : entry.id === id && entry.turns > 0
    );

  // Granit on Trempé -> Fracassement (bonus crit dmg + AoE seismic wave)
  if (incomingDomain === 'granit' && hasStatus('trempe')) {
    return {
      id: 'fracassement',
      label: 'Fracassement',
      calloutText: 'FRACASSEMENT !',
      domainColor: COMBAT_DOMAINS.granit.glowHex,
      bonusDamageMult: 1.35,
      bonusBreak: 24,
      aoeSplashRatio: 0.4,
      healHeroPct: 0,
      consumeStatus: 'trempe',
      vfxId: 'reaction_fracassement',
    };
  }

  // Tempête on Trempé -> Arc d'Iroise (bonus lightning dmg bouncing to all living enemies)
  if (incomingDomain === 'tempete' && hasStatus('trempe')) {
    return {
      id: 'arc_iroise',
      label: "Arc d'Iroise",
      calloutText: "ARC D'IROISE !",
      domainColor: COMBAT_DOMAINS.tempete.glowHex,
      bonusDamageMult: 1.28,
      bonusBreak: 18,
      aoeSplashRatio: 0.55,
      healHeroPct: 0,
      consumeStatus: 'trempe',
      vfxId: 'reaction_arc_iroise',
    };
  }

  // Foyer on Marque de l'Annwn -> Purification (sacred blast + light hero heal)
  if (incomingDomain === 'foyer' && hasStatus('marque_annwn')) {
    return {
      id: 'purification',
      label: 'Purification',
      calloutText: 'PURIFICATION !',
      domainColor: COMBAT_DOMAINS.foyer.glowHex,
      bonusDamageMult: 1.4,
      bonusBreak: 20,
      aoeSplashRatio: 0.25,
      healHeroPct: 0.14,
      consumeStatus: 'marque_annwn',
      vfxId: 'reaction_purification',
    };
  }

  // Voile on Marque de l'Annwn -> Détonation de l'Annwn (heavy burst + bonus break)
  if (incomingDomain === 'voile' && hasStatus('marque_annwn')) {
    return {
      id: 'detonation_annwn',
      label: "Détonation de l'Annwn",
      calloutText: "DÉTONATION DE L'ANNWN !",
      domainColor: COMBAT_DOMAINS.voile.glowHex,
      bonusDamageMult: 1.5,
      bonusBreak: 30,
      aoeSplashRatio: 0,
      healHeroPct: 0,
      consumeStatus: 'marque_annwn',
      vfxId: 'reaction_detonation_annwn',
    };
  }

  return null;
}
