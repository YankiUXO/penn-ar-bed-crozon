import type {
  CombatDomainId,
  CombatStatusId,
  CombatVfxId,
} from './combatDomains';
import type { PostureId } from './postures';

export type ClassId =
  | 'garde-menhir'
  | 'passeur-ecume'
  | 'barde-tisseur'
  | 'ombrier-yeun';

export interface BattleSkillDef {
  id: string;
  name: string;
  apCost: number;
  description: string;
  target: 'single' | 'all' | 'self';
  damageMultiplier: number;
  breakPower: number;
  effect:
    | 'granite_shield'
    | 'shockwave'
    | 'mist_flurry'
    | 'harpoon_pierce'
    | 'dissonance_stun'
    | 'soothing_ballad'
    | 'veil_mark'
    | 'briar_bind'
    | 'alignment_quake'
    | 'iroise_wave'
    | 'ys_requiem'
    | 'threshold_harvest';
  qteBeats: number;
  unlockRank?: number;
  domain: CombatDomainId;
  vfxTag: CombatVfxId;
  statusToApply?: CombatStatusId;
  canInterruptCyan?: boolean;
  postureSynergies?: Partial<Record<PostureId, string>>;
}

export interface CharacterClassConfig {
  id: ClassId;
  name: string;
  subtitle: string;
  epithet: string;
  weaponLabel: string;
  weaponType: 'warhammer' | 'saber' | 'staff' | 'sickle';
  basicAttackDomain: CombatDomainId;
  magicName: string;
  magicDescription: string;
  perkLabel: string;
  lore: string;
  artImage: string;
  colors: {
    cloak: string;
    tunic: string;
    accent: string;
    magic: string;
  };
  stats: {
    maxHp: number;
    maxStamina: number;
    moveSpeed: number;
    sprintSpeed: number;
    lightDamage: number;
    heavyDamage: number;
    spellDamage: number;
    spellCooldown: number;
    /** Seconds after raising guard where an enemy strike triggers a Perfect Parry */
    parryWindowSec: number;
    /** Dodge distance multiplier */
    dodgeDistance: number;
    /** Rowing QTE green zone width multiplier */
    rowingTolerance: number;
    /** Boat drift/flooding resistance (lower = less drift/water) */
    seaDriftFactor: number;
    /** Sang-Froid pendulum stability (lower = calmer oscillation) */
    sangFroidInstability: number;
    /** Menhir ritual QTE alignment tolerance in radians */
    ritualToleranceRad: number;
  };
  battleSkills: [BattleSkillDef, BattleSkillDef, BattleSkillDef];
  /** Initial attitude modifiers for Yann le Veilleur */
  yannInitialTrust: number;
  yannInitialSuspicion: number;
  yannClassBiasNote: string;
}

export const CHARACTER_CLASSES: Record<ClassId, CharacterClassConfig> = {
  'garde-menhir': {
    id: 'garde-menhir',
    name: 'Le Garde-Menhir',
    subtitle: 'Guerrier Runique',
    epithet: 'Rempart de granit contre les marées de l’Annwn',
    weaponLabel: 'Marteau Runique & Sceau de Pierre',
    weaponType: 'warhammer',
    basicAttackDomain: 'granit',
    magicName: 'Onde de Granit',
    magicDescription:
      'Frappe le sol d’un choc runique cyan qui brise la posture des spectres et octroie une peau de pierre.',
    perkLabel: 'Fenêtre élargie de parade parfaite et de contre-attaque',
    lore: 'Gardien des alignements anciens des Monts d’Arrée. Là où le Voile cède, sa masse répond par le poids séculaire de la roche.',
    artImage: `${import.meta.env.BASE_URL}art/ritual-menhir.webp`,
    colors: {
      cloak: '#3f4842',
      tunic: '#5c4636',
      accent: '#7d8a8e',
      magic: '#4cf2df',
    },
    stats: {
      maxHp: 140,
      maxStamina: 110,
      moveSpeed: 5.5,
      sprintSpeed: 8.4,
      lightDamage: 24,
      heavyDamage: 46,
      spellDamage: 42,
      spellCooldown: 6.5,
      parryWindowSec: 0.42,
      dodgeDistance: 4.4,
      rowingTolerance: 1.0,
      seaDriftFactor: 1.0,
      sangFroidInstability: 1.05,
      ritualToleranceRad: 0.24,
    },
    battleSkills: [
      {
        id: 'brise-menhir',
        name: 'Brise-Menhir',
        apCost: 2,
        description:
          'Frappe sismique du marteau runique qui écrase la cible, brise lourdement sa posture et propage une onde de choc.',
        target: 'single',
        damageMultiplier: 1.55,
        breakPower: 55,
        effect: 'shockwave',
        qteBeats: 2,
        domain: 'granit',
        vfxTag: 'skill_brise_menhir',
        statusToApply: 'fissure',
        postureSynergies: {
          masse_alignements: '+30 % dégâts & Brisure sismique',
          rempart_granit: 'Déclenche Fracassement sur cible Trempée',
        },
      },
      {
        id: 'egide-granit',
        name: 'Égide de Granit',
        apCost: 2,
        description:
          'Dresse un rempart de pierre runique qui absorbe les coups et amplifie la prochaine contre-attaque.',
        target: 'self',
        damageMultiplier: 0,
        breakPower: 0,
        effect: 'granite_shield',
        qteBeats: 1,
        domain: 'granit',
        vfxTag: 'skill_egide_granit',
        postureSynergies: {
          rempart_granit: '+25 % Bouclier de granit',
          veille_oghamique: 'Charge la contre-attaque en Voile & rompt Cyan',
        },
      },
      {
        id: 'seisme-alignements',
        name: 'Séisme des Alignements',
        apCost: 3,
        description:
          'Fait surgir des obélisques de granit sur tous les ennemis, brisant leur posture et fendant la Carapace de Quartz.',
        target: 'all',
        damageMultiplier: 1.65,
        breakPower: 68,
        effect: 'alignment_quake',
        qteBeats: 2,
        unlockRank: 3,
        domain: 'granit',
        vfxTag: 'skill_seisme_alignements',
        statusToApply: 'fissure',
        canInterruptCyan: true,
        postureSynergies: {
          masse_alignements: 'Fend Carapace de Quartz & +30 % dégâts AoE',
          veille_oghamique: 'Brise les incantations Cyan de zone',
        },
      },
    ],
    yannInitialTrust: 5,
    yannInitialSuspicion: 30,
    yannClassBiasNote:
      'Respecte sa carrure et sa parole droite, mais le trouve têtu comme un rocher de Penmarc’h.',
  },
  'passeur-ecume': {
    id: 'passeur-ecume',
    name: "Le Passeur d'Écume",
    subtitle: 'Lame-Marée',
    epithet: 'Caboteur des courants maudits d’Iroise',
    weaponLabel: "Sabre d'Abordage & Astrolabe",
    weaponType: 'saber',
    basicAttackDomain: 'ecume',
    magicName: 'Ruée de Brume',
    magicDescription:
      'Propulsion d’écume glacée qui fend l’air et lacère les spectres sur son passage.',
    perkLabel: 'Navigation en barque fluide, tolérante dans la houle et faible dérive',
    lore: 'Né entre Ouessant et Crozon, il lit le suroît avant qu’il ne gonfle les nuages et manie le fer aussi vite que l’aviron.',
    artImage: `${import.meta.env.BASE_URL}art/cove-boat.webp`,
    colors: {
      cloak: '#2a414c',
      tunic: '#4a3d33',
      accent: '#9fb6be',
      magic: '#6be5f5',
    },
    stats: {
      maxHp: 115,
      maxStamina: 125,
      moveSpeed: 6.1,
      sprintSpeed: 9.2,
      lightDamage: 22,
      heavyDamage: 38,
      spellDamage: 36,
      spellCooldown: 5.0,
      parryWindowSec: 0.27,
      dodgeDistance: 5.2,
      rowingTolerance: 1.55,
      seaDriftFactor: 0.5,
      sangFroidInstability: 0.95,
      ritualToleranceRad: 0.22,
    },
    battleSkills: [
      {
        id: 'estoc-ecume',
        name: "Estoc d'Écume",
        apCost: 2,
        description:
          "Enchaînement vif de deux coups de sabre dans la brume glacée ; chaque temps parfait décuple l'entaille.",
        target: 'single',
        damageMultiplier: 1.45,
        breakPower: 34,
        effect: 'mist_flurry',
        qteBeats: 2,
        domain: 'ecume',
        vfxTag: 'skill_estoc_ecume',
        statusToApply: 'trempe',
        postureSynergies: {
          lame_suroit: 'Applique Trempé pour préparer Arc d’Iroise',
          assaut_abordage: '+30 % dégâts sur cible Brisée ou Trempée',
        },
      },
      {
        id: 'harpon-abysses',
        name: 'Harpon des Abysses',
        apCost: 3,
        description:
          'Lancer perforant de harpon marin à fort taux critique qui fracasse la garde spectrale.',
        target: 'single',
        damageMultiplier: 2.05,
        breakPower: 62,
        effect: 'harpoon_pierce',
        qteBeats: 2,
        domain: 'tempete',
        vfxTag: 'skill_harpon_abysses',
        statusToApply: 'etourdi',
        canInterruptCyan: true,
        postureSynergies: {
          lame_suroit: 'Déclenche Arc d’Iroise sur cible Trempée & rompt Cyan',
          assaut_abordage: 'Exécution critique (+30 %) sur cible Brisée ou Trempée',
        },
      },
      {
        id: 'vague-iroise',
        name: "Vague d'Iroise",
        apCost: 2,
        description:
          "Balaye tous les spectres d'une lame d'écume purificatrice qui dissipe Brûlure de Sel et les afflictions actives.",
        target: 'all',
        damageMultiplier: 1.45,
        breakPower: 42,
        effect: 'iroise_wave',
        qteBeats: 2,
        unlockRank: 3,
        domain: 'ecume',
        vfxTag: 'skill_vague_iroise',
        statusToApply: 'trempe',
        postureSynergies: {
          garde_caboteur: 'Purifie toutes les afflictions et trempe la vague ennemie',
          assaut_abordage: 'Prépare Arc d’Iroise et Fracassement sur tous les ennemis',
        },
      },
    ],
    yannInitialTrust: 18,
    yannInitialSuspicion: 18,
    yannClassBiasNote:
      'Reconnaît un vrai marin à sa démarche et à son odeur de sel ; bien plus enclin à partager les secrets du chenal.',
  },
  'barde-tisseur': {
    id: 'barde-tisseur',
    name: 'Le Barde-Tisseur',
    subtitle: 'Sorcier-Conteur',
    epithet: 'Tisserand des chants anciens et des illusions',
    weaponLabel: 'Bâton Gravé & Dague',
    weaponType: 'staff',
    basicAttackDomain: 'foyer',
    magicName: "Accord d'Apaisement",
    magicDescription:
      'Onde harmonique argentée qui brise les cairns fissurés, révèle les caches spectrales et apaise le Voile de -12 (zéro soin gratuit hors combat).',
    perkLabel: 'Jauge de Sang-Froid très stable en négociation et bluff face aux PNJ',
    lore: 'Dépositaire des gwerzioù interdits depuis la submersion d’Ys. Sa voix calme les tempêtes intérieures et délie les langues les plus méfiantes.',
    artImage: `${import.meta.env.BASE_URL}art/cliff-menhir.webp`,
    colors: {
      cloak: '#4a3548',
      tunic: '#373b44',
      accent: '#cfa034',
      magic: '#a9f5d8',
    },
    stats: {
      maxHp: 100,
      maxStamina: 115,
      moveSpeed: 5.8,
      sprintSpeed: 8.8,
      lightDamage: 18,
      heavyDamage: 32,
      spellDamage: 40,
      spellCooldown: 5.5,
      parryWindowSec: 0.26,
      dodgeDistance: 4.8,
      rowingTolerance: 1.05,
      seaDriftFactor: 0.95,
      sangFroidInstability: 0.5,
      ritualToleranceRad: 0.28,
    },
    battleSkills: [
      {
        id: 'gwerz-dissonance',
        name: 'Gwerz de Dissonance',
        apCost: 2,
        description:
          'Déploie une complainte dissonante sur tous les spectres, infligeant des dégâts de zone et une forte Brisure.',
        target: 'all',
        damageMultiplier: 1.2,
        breakPower: 44,
        effect: 'dissonance_stun',
        qteBeats: 2,
        domain: 'tempete',
        vfxTag: 'skill_gwerz_dissonance',
        statusToApply: 'silence',
        canInterruptCyan: true,
        postureSynergies: {
          dissonance_ys: 'Applique Silence & rompt les incantations Cyan',
          cadence_gwerz: 'Coût réduit à 1 PA en chaîne',
        },
      },
      {
        id: 'chant-apaisement',
        name: "Chant d'Apaisement",
        apCost: 2,
        description:
          "Mélopée ancienne qui restaure l'élan vital en combat et régénère des Points d'Action pour le tour suivant.",
        target: 'self',
        damageMultiplier: 0,
        breakPower: 0,
        effect: 'soothing_ballad',
        qteBeats: 1,
        domain: 'foyer',
        vfxTag: 'skill_chant_apaisement',
        postureSynergies: {
          accord_solaire: '+30 % PV restaurés & résonance du Foyer',
          cadence_gwerz: 'Coût réduit à 1 PA (gain net immédiat)',
        },
      },
      {
        id: 'requiem-ys',
        name: "Requiem d'Ys",
        apCost: 3,
        description:
          'Accord funèbre en 3 temps digne du glas de la cité engloutie ; inflige +25% aux cibles brisées ou cuirassées et rend +1 Élan sur critique.',
        target: 'single',
        damageMultiplier: 2.15,
        breakPower: 56,
        effect: 'ys_requiem',
        qteBeats: 3,
        unlockRank: 3,
        domain: 'voile',
        vfxTag: 'skill_requiem_ys',
        statusToApply: 'effroi',
        canInterruptCyan: true,
        postureSynergies: {
          dissonance_ys: 'Applique Effroi & +20 % Brisure sur cibles cuirassées',
          cadence_gwerz: 'Coût réduit à 2 PA',
        },
      },
    ],
    yannInitialTrust: 8,
    yannInitialSuspicion: 35,
    yannClassBiasNote:
      'Se méfie des beaux parleurs et des conteurs de légendes, mais reste fasciné par les chants de l’ancienne Ys.',
  },
  'ombrier-yeun': {
    id: 'ombrier-yeun',
    name: "L'Ombrier du Yeun",
    subtitle: 'Druide du Seuil',
    epithet: 'Marcheur entre les brumes et les marais d’Ellez',
    weaponLabel: 'Serpe Rituelle & Ronces',
    weaponType: 'sickle',
    basicAttackDomain: 'voile',
    magicName: 'Voile des Ronces',
    magicDescription:
      'Éveille la vision spectrale, révèle les courants de l’Annwn et entrave les spectres dans des ronces d’ombre.',
    perkLabel: 'Esquive allongée dans la brume et rituels runiques facilités',
    lore: 'Initié au bord du Yeun Elez, porte des Enfers bretons. Les vivants détournent les yeux quand sa lanterne vacille en vert pâle.',
    artImage: `${import.meta.env.BASE_URL}art/dolmen-combat.webp`,
    colors: {
      cloak: '#24312a',
      tunic: '#2e2b27',
      accent: '#59a68b',
      magic: '#5ef7be',
    },
    stats: {
      maxHp: 105,
      maxStamina: 130,
      moveSpeed: 6.0,
      sprintSpeed: 9.1,
      lightDamage: 20,
      heavyDamage: 35,
      spellDamage: 46,
      spellCooldown: 5.5,
      parryWindowSec: 0.25,
      dodgeDistance: 6.0,
      rowingTolerance: 1.0,
      seaDriftFactor: 0.95,
      sangFroidInstability: 1.15,
      ritualToleranceRad: 0.38,
    },
    battleSkills: [
      {
        id: 'marque-annwn',
        name: "Marque de l'Annwn",
        apCost: 1,
        description:
          "Entaille rituelle qui grave un sceau du Seuil sur la cible, augmentant de 50% les prochains dégâts qu'elle subit.",
        target: 'single',
        damageMultiplier: 0.95,
        breakPower: 26,
        effect: 'veil_mark',
        qteBeats: 1,
        domain: 'voile',
        vfxTag: 'skill_marque_annwn',
        statusToApply: 'marque_annwn',
        postureSynergies: {
          faucheur_brume: 'Prépare Détonation de l’Annwn ou Purification',
          miroir_voile: 'Amplifiée par la pression du Voile',
        },
      },
      {
        id: 'etreinte-ronces',
        name: 'Étreinte des Ronces',
        apCost: 3,
        description:
          "Fait jaillir des ronces d'ombre du Yeun Elez sous tous les spectres, causant de lourds dégâts et une forte Brisure.",
        target: 'all',
        damageMultiplier: 1.55,
        breakPower: 52,
        effect: 'briar_bind',
        qteBeats: 2,
        domain: 'voile',
        vfxTag: 'skill_etreinte_ronces',
        statusToApply: 'effroi',
        canInterruptCyan: true,
        postureSynergies: {
          faucheur_brume: 'Détonne les Marques de l’Annwn sur la zone',
          miroir_voile: 'Burst runique renforcé par les PV perdus & rompt Cyan',
        },
      },
      {
        id: 'moisson-seuil',
        name: 'Moisson du Seuil',
        apCost: 2,
        description:
          "Fauche l'énergie spectrale de la cible et draine 22% des dégâts infligés en PV (30% si elle porte la Marque de l'Annwn).",
        target: 'single',
        damageMultiplier: 1.65,
        breakPower: 40,
        effect: 'threshold_harvest',
        qteBeats: 2,
        unlockRank: 3,
        domain: 'voile',
        vfxTag: 'skill_moisson_seuil',
        canInterruptCyan: true,
        postureSynergies: {
          faucheur_brume: 'Détonne Marque de l’Annwn (+30 % drain PV)',
          miroir_voile: 'Convertit Voile & PV manquants en exécution critique',
        },
      },
    ],
    yannInitialTrust: -12,
    yannInitialSuspicion: 55,
    yannClassBiasNote:
      'Très méfiant et superstitieux envers les gens du Yeun Elez ; craint qu’il n’attire la malédiction d’Ys sur la chapelle.',
  },
};

export const CLASS_LIST: CharacterClassConfig[] = [
  CHARACTER_CLASSES['garde-menhir'],
  CHARACTER_CLASSES['passeur-ecume'],
  CHARACTER_CLASSES['barde-tisseur'],
  CHARACTER_CLASSES['ombrier-yeun'],
];

export const VERTICAL_SLICE_CLASS_IDS: ReadonlyArray<ClassId> = [
  'garde-menhir',
  'passeur-ecume',
  'barde-tisseur',
  'ombrier-yeun',
];

export const PLAYABLE_CLASS_IDS: ReadonlyArray<ClassId> = VERTICAL_SLICE_CLASS_IDS;
