import type { ClassId } from './classes';
import type { CombatDomainId, CombatStatusId } from './combatDomains';
import type { HeroPostureBonuses } from './combatSnapshot';

// ============================================================================
// THREE SWITCHABLE COMBAT POSTURES PER CLASS (Phase 1.1)
// Pure config module — zero Zustand, Three.js, or audio dependencies.
// ============================================================================

export type PostureId =
  | 'rempart_granit'
  | 'masse_alignements'
  | 'veille_oghamique'
  | 'lame_suroit'
  | 'garde_caboteur'
  | 'assaut_abordage'
  | 'accord_solaire'
  | 'dissonance_ys'
  | 'cadence_gwerz'
  | 'faucheur_brume'
  | 'pas_marais'
  | 'miroir_voile';

export interface PostureDef {
  id: PostureId;
  classId: ClassId;
  name: string;
  shortName: string;
  domain: CombatDomainId;
  colorHex: string;
  auraColorHex: string;
  badgeGlyph: string;
  description: string;
  skillBonusSummary: string;
  bonuses: HeroPostureBonuses;
  /** Delta applied to skill AP costs (e.g. -1 in Cadence de Gwerz, minimum 1 PA). */
  apCostDelta?: number;
  /** Bonus shield gained on every perfect parry. */
  parryShieldGain?: number;
  /** Extra AP gained on perfect parry. */
  parryApBonus?: number;
  /** Domain infused into counter-attacks & ripostes. */
  counterDomain?: CombatDomainId;
  /** Automatic riposte damage multiplier triggered after a successful dodge. */
  dodgeRiposteMult?: number;
  /** Allows free Cyan (`counter_spell`) interruption during defense telegraph. */
  canInterruptCyan?: boolean;
  /** Extra damage ratio (+0.28 => +28%) vs broken, Trempé, or marked enemies. */
  bonusDamageVsBrokenOrWet?: number;
  /** Scales offensive burst up to +X based on veilPressure & missing HP. */
  veilBurstScaling?: number;
  /** Extra AP gained when landing a Perfect basic attack QTE. */
  basicAttackApBonus?: number;
  /** Multiplier applied to healing & shield skills. */
  healBonusMult?: number;
  /** Status inflicted on the attacker when a dodge riposte triggers. */
  dodgeAppliesStatus?: CombatStatusId;
}

export const CLASS_POSTURES: Record<ClassId, [PostureDef, PostureDef, PostureDef]> = {
  'garde-menhir': [
    {
      id: 'rempart_granit',
      classId: 'garde-menhir',
      name: 'Rempart de Granit',
      shortName: 'Rempart',
      domain: 'granit',
      colorHex: '#c89b54',
      auraColorHex: '#f1d08a',
      badgeGlyph: '⛨',
      description:
        'Ancrage de pierre : élargit la fenêtre de parade, réduit les dégâts subis et forge un bouclier à chaque parade parfaite.',
      skillBonusSummary: '+0.08s Parade · +16 Bouclier/Parade · -16 % dégâts subis',
      bonuses: {
        damageMult: 0.95,
        breakMult: 1.05,
        defenseMult: 0.84,
        parryBonusSec: 0.08,
      },
      parryShieldGain: 16,
      counterDomain: 'granit',
    },
    {
      id: 'masse_alignements',
      classId: 'garde-menhir',
      name: 'Masse des Alignements',
      shortName: 'Masse',
      domain: 'granit',
      colorHex: '#d97706',
      auraColorHex: '#fbbf24',
      badgeGlyph: '◆',
      description:
        'Assaut sismique total : +30 % dégâts et Brisure sur toutes les frappes, au prix d’une garde plus exposée.',
      skillBonusSummary: '+30 % Dégâts & Brisure · +18 % dégâts subis',
      bonuses: {
        damageMult: 1.3,
        breakMult: 1.3,
        defenseMult: 1.18,
      },
      counterDomain: 'granit',
    },
    {
      id: 'veille_oghamique',
      classId: 'garde-menhir',
      name: 'Veille Oghamique',
      shortName: 'Ogham',
      domain: 'voile',
      colorHex: '#4cf2df',
      auraColorHex: '#7c5cff',
      badgeGlyph: '◈',
      description:
        'Canalise les runes des menhirs : contre-attaques du Voile, +1 PA sur parade parfaite et rupture Cyan gratuite.',
      skillBonusSummary: '+1 PA/Parade · Contre Voile · Rupture Cyan',
      bonuses: {
        damageMult: 1.05,
        breakMult: 1.1,
        defenseMult: 0.95,
        parryBonusSec: 0.04,
      },
      parryApBonus: 1,
      counterDomain: 'voile',
      canInterruptCyan: true,
    },
  ],
  'passeur-ecume': [
    {
      id: 'lame_suroit',
      classId: 'passeur-ecume',
      name: 'Lame du Suroît',
      shortName: 'Suroît',
      domain: 'tempete',
      colorHex: '#7cb8ff',
      auraColorHex: '#d8ebff',
      badgeGlyph: '⚡',
      description:
        'Escrime vive portée par le vent : +1 Élan sur attaque de base Parfaite et rupture Cyan rapide.',
      skillBonusSummary: '+8 % Dégâts · +1 PA sur Frappe Parfaite · Rupture Cyan',
      bonuses: {
        damageMult: 1.08,
        breakMult: 1.05,
        defenseMult: 1.0,
        dodgeBonusSec: 0.2,
      },
      basicAttackApBonus: 1,
      counterDomain: 'tempete',
      canInterruptCyan: true,
    },
    {
      id: 'garde_caboteur',
      classId: 'passeur-ecume',
      name: 'Garde de Caboteur',
      shortName: 'Caboteur',
      domain: 'ecume',
      colorHex: '#38bdf8',
      auraColorHex: '#93e7ff',
      badgeGlyph: '≈',
      description:
        'Pas de pont insaisissable : esquive largement étendue et riposte d’Écume automatique après chaque esquive.',
      skillBonusSummary: 'Esquive étendue · Riposte auto (Écume) · -12 % dégâts subis',
      bonuses: {
        damageMult: 0.96,
        breakMult: 1.0,
        defenseMult: 0.88,
        dodgeBonusSec: 0.7,
      },
      dodgeRiposteMult: 0.75,
      counterDomain: 'ecume',
    },
    {
      id: 'assaut_abordage',
      classId: 'passeur-ecume',
      name: "Assaut d'Abordage",
      shortName: 'Abordage',
      domain: 'ecume',
      colorHex: '#0ea5e9',
      auraColorHex: '#38bdf8',
      badgeGlyph: '⚔',
      description:
        'Charge de corsaire : +30 % de dégâts critiques contre les ennemis Brisés ou Trempés.',
      skillBonusSummary: '+15 % Dégâts · +30 % vs Brisé/Trempé · +12 % subis',
      bonuses: {
        damageMult: 1.15,
        breakMult: 1.18,
        defenseMult: 1.12,
      },
      bonusDamageVsBrokenOrWet: 0.3,
      counterDomain: 'ecume',
    },
  ],
  'barde-tisseur': [
    {
      id: 'accord_solaire',
      classId: 'barde-tisseur',
      name: 'Accord Solaire',
      shortName: 'Solaire',
      domain: 'foyer',
      colorHex: '#f08a24',
      auraColorHex: '#ffd166',
      badgeGlyph: '✹',
      description:
        'Harmonique du Foyer : amplifie les soins et boucliers de +30 % et renforce la résistance aux coups.',
      skillBonusSummary: '+30 % Soins/Boucliers · +10 Bouclier/Parade · -12 % subis',
      bonuses: {
        damageMult: 0.95,
        breakMult: 0.95,
        defenseMult: 0.88,
      },
      healBonusMult: 1.3,
      parryShieldGain: 10,
      counterDomain: 'foyer',
    },
    {
      id: 'dissonance_ys',
      classId: 'barde-tisseur',
      name: "Dissonance d'Ys",
      shortName: 'Dissonance',
      domain: 'voile',
      colorHex: '#8b5cf6',
      auraColorHex: '#4cf2df',
      badgeGlyph: '◈',
      description:
        'Complainte maudite : amplifie la Brisure (+20 %), prolonge les altérations et permet la rupture Cyan gratuite.',
      skillBonusSummary: '+14 % Dégâts · +20 % Brisure · Rupture Cyan',
      bonuses: {
        damageMult: 1.14,
        breakMult: 1.2,
        defenseMult: 1.02,
      },
      counterDomain: 'tempete',
      canInterruptCyan: true,
    },
    {
      id: 'cadence_gwerz',
      classId: 'barde-tisseur',
      name: 'Cadence de Gwerz',
      shortName: 'Cadence',
      domain: 'tempete',
      colorHex: '#60a5fa',
      auraColorHex: '#bfdbfe',
      badgeGlyph: '♪',
      description:
        'Tempo effréné : toutes les compétences coûtent -1 PA (min. 1) mais votre garde encaisse +22 % de dégâts.',
      skillBonusSummary: 'Compétences -1 PA · +6 % Dégâts · +22 % dégâts subis',
      bonuses: {
        damageMult: 1.06,
        breakMult: 1.05,
        defenseMult: 1.22,
      },
      apCostDelta: -1,
      counterDomain: 'tempete',
    },
  ],
  'ombrier-yeun': [
    {
      id: 'faucheur_brume',
      classId: 'ombrier-yeun',
      name: 'Faucheur de Brume',
      shortName: 'Faucheur',
      domain: 'voile',
      colorHex: '#5ef7be',
      auraColorHex: '#34d399',
      badgeGlyph: '☽',
      description:
        'Moisson précise du seuil : amplifie la pose et la détonation de Marque de l’Annwn (+22 % vs cibles affaiblies/marquées).',
      skillBonusSummary: '+12 % Dégâts · +22 % vs Brisé/Trempé/Marqué',
      bonuses: {
        damageMult: 1.12,
        breakMult: 1.1,
        defenseMult: 1.0,
      },
      bonusDamageVsBrokenOrWet: 0.22,
      counterDomain: 'voile',
    },
    {
      id: 'pas_marais',
      classId: 'ombrier-yeun',
      name: 'Pas du Marais',
      shortName: 'Marais',
      domain: 'ecume',
      colorHex: '#2dd4bf',
      auraColorHex: '#99f6e4',
      badgeGlyph: '≈',
      description:
        'Leurre de tourbière : esquive étendue créant une riposte spectrale qui inflige Effroi à l’attaquant.',
      skillBonusSummary: 'Esquive étendue · Riposte + Effroi · -14 % dégâts subis',
      bonuses: {
        damageMult: 0.98,
        breakMult: 1.05,
        defenseMult: 0.86,
        dodgeBonusSec: 0.8,
      },
      dodgeRiposteMult: 0.6,
      dodgeAppliesStatus: 'effroi',
      counterDomain: 'ecume',
    },
    {
      id: 'miroir_voile',
      classId: 'ombrier-yeun',
      name: 'Miroir du Voile',
      shortName: 'Miroir',
      domain: 'voile',
      colorHex: '#a855f7',
      auraColorHex: '#4cf2df',
      badgeGlyph: '◈',
      description:
        'Convertit la pression du Voile et vos PV perdus en burst runique (jusqu’à +45 %) et octroie la rupture Cyan gratuite.',
      skillBonusSummary: 'Burst Voile/PV perdus (+45 % max) · Rupture Cyan',
      bonuses: {
        damageMult: 1.05,
        breakMult: 1.12,
        defenseMult: 1.1,
      },
      veilBurstScaling: 0.45,
      counterDomain: 'voile',
      canInterruptCyan: true,
    },
  ],
};

export const POSTURE_BY_ID: Record<PostureId, PostureDef> = {
  rempart_granit: CLASS_POSTURES['garde-menhir'][0],
  masse_alignements: CLASS_POSTURES['garde-menhir'][1],
  veille_oghamique: CLASS_POSTURES['garde-menhir'][2],
  lame_suroit: CLASS_POSTURES['passeur-ecume'][0],
  garde_caboteur: CLASS_POSTURES['passeur-ecume'][1],
  assaut_abordage: CLASS_POSTURES['passeur-ecume'][2],
  accord_solaire: CLASS_POSTURES['barde-tisseur'][0],
  dissonance_ys: CLASS_POSTURES['barde-tisseur'][1],
  cadence_gwerz: CLASS_POSTURES['barde-tisseur'][2],
  faucheur_brume: CLASS_POSTURES['ombrier-yeun'][0],
  pas_marais: CLASS_POSTURES['ombrier-yeun'][1],
  miroir_voile: CLASS_POSTURES['ombrier-yeun'][2],
};

export function getPosturesForClass(
  classId: ClassId
): readonly [PostureDef, PostureDef, PostureDef] {
  return CLASS_POSTURES[classId] ?? CLASS_POSTURES['garde-menhir'];
}

export function getDefaultPostureForClass(classId: ClassId): PostureDef {
  return getPosturesForClass(classId)[0];
}

export function getPostureDef(
  postureId: string | null | undefined,
  classId?: ClassId
): PostureDef {
  if (postureId && postureId in POSTURE_BY_ID) {
    return POSTURE_BY_ID[postureId as PostureId];
  }
  return getDefaultPostureForClass(classId ?? 'garde-menhir');
}
