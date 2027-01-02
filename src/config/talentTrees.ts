import type { ClassId } from './classes';
import type { CombatDomainId, HeroAttributes } from './combatSnapshot';
import {
  HERO_ATTRIBUTE_IDS,
  MAX_LEVEL,
  NG_PLUS_MAX_LEVEL,
  TALENT_POINTS_PER_LEVEL,
  createEmptyAllocatedAttributes,
} from './progression';

// ============================================================================
// PHASE 2.1 TALENT TREES — 4 CLASSES x 3 BRANCHES x 7 NODES (84 TALENTS)
// 100% pure data & logic — zero Zustand or Three.js dependencies.
// ============================================================================

export type TalentKind = 'passive' | 'posture_upgrade' | 'active_skill' | 'keystone';

export interface TalentActiveSkillDef {
  id: string;
  name: string;
  domain: CombatDomainId;
  apCost: number;
  summary: string;
}

export interface TalentEffectSpec {
  attributes?: Partial<HeroAttributes>;
  maxHpBonus?: number;
  /** Fractional max HP bonus (e.g. 0.10 => +10% max HP). */
  maxHpPct?: number;
  atkBonus?: number;
  /** Fractional attack multiplier bonus (e.g. 0.08 => +8% attack). */
  atkMultiplierBonus?: number;
  breakBonus?: number;
  defenseBonus?: number;
  /** Fractional crit damage bonus (e.g. 0.12 => +12% crit damage). */
  critDamageBonus?: number;
  /** Extra parry window in seconds (e.g. 0.03 => +30 ms). */
  parryBonusSec?: number;
  /** Extra dodge window in seconds (e.g. 0.04 => +40 ms). */
  dodgeBonusSec?: number;
  /** Additive domain affinity deltas (e.g. { granit: 0.12 } => +12% Granit). */
  domainAffinities?: Partial<Record<CombatDomainId, number>>;
  /** Merchant / inn discount percentage points (e.g. 5 => -5% prices). */
  shopDiscountPct?: number;
  /** Extra effective Verve bonus in verbal jousts. */
  joustVerveBonus?: number;
  /** Naval speed bonus percentage points (e.g. 8 => +8% speed). */
  seaSpeedBonusPct?: number;
  /** Extra boat hold slots for sea expeditions. */
  holdSlotBonus?: number;
  /** Extra Écus gained percentage points (e.g. 10 => +10% Écus). */
  ecusGainBonusPct?: number;
  /** Extra XP gained percentage points (e.g. 8 => +8% XP). */
  xpGainBonusPct?: number;
  postureUpgradeIds?: readonly string[];
  passiveIds?: readonly string[];
  unlockedActiveSkillIds?: readonly string[];
}

export interface TalentNodeDef {
  id: string;
  classId: ClassId;
  branchId: string;
  name: string;
  kind: TalentKind;
  tier: 1 | 2 | 3 | 4 | 5;
  row: number;
  col: 0 | 1 | 2;
  minLevel: number;
  keystoneTier?: 10 | 20 | 30;
  cost: number;
  requires: readonly string[];
  description: string;
  postureTarget?: string;
  activeSkill?: TalentActiveSkillDef;
  effects: TalentEffectSpec;
}

export interface TalentBranchDef {
  id: string;
  classId: ClassId;
  name: string;
  subtitle: string;
  accentColor: string;
  focusDomain: CombatDomainId;
  postureId: string;
  description: string;
  nodes: readonly TalentNodeDef[];
}

const COMBAT_DOMAIN_IDS: readonly CombatDomainId[] = [
  'granit',
  'ecume',
  'tempete',
  'foyer',
  'voile',
];

// ============================================================================
// 1. GARDE-MENHIR : Bastion / Tellurique / Ogham
// ============================================================================

const GARDE_MENHIR_BRANCHES: readonly TalentBranchDef[] = [
  {
    id: 'gm_bastion',
    classId: 'garde-menhir',
    name: 'Bastion',
    subtitle: 'Parade · Bouclier · Contre',
    accentColor: '#c89b54',
    focusDomain: 'granit',
    postureId: 'rempart_granit',
    description:
      'Transforme le Garde-Menhir en muraille vivante : fenêtres de parade élargies, boucliers d’encre et contre-attaques foudroyantes.',
    nodes: [
      {
        id: 'gm_bas_assise',
        classId: 'garde-menhir',
        branchId: 'gm_bastion',
        name: 'Assise de Granit',
        kind: 'passive',
        tier: 1,
        row: 0,
        col: 1,
        minLevel: 1,
        cost: 1,
        requires: [],
        description:
          'Ancre tes appuis dans la roche : +2 Vigueur, +2 Défense et +20 ms de fenêtre de Parade.',
        effects: {
          attributes: { vigueur: 2 },
          defenseBonus: 2,
          parryBonusSec: 0.02,
        },
      },
      {
        id: 'gm_bas_rempart',
        classId: 'garde-menhir',
        branchId: 'gm_bastion',
        name: 'Rempart d’Ardoise',
        kind: 'posture_upgrade',
        tier: 2,
        row: 1,
        col: 0,
        minLevel: 4,
        cost: 1,
        requires: ['gm_bas_assise'],
        postureTarget: 'rempart_granit',
        description:
          'Améliore la posture Rempart de Granit : +30 ms de Parade, +15 PV max et renforce le bouclier généré sur parade.',
        effects: {
          maxHpBonus: 15,
          parryBonusSec: 0.03,
          postureUpgradeIds: ['rempart_granit_ardoise'],
          passiveIds: ['gm_posture_rempart_bouclier'],
        },
      },
      {
        id: 'gm_bas_parole',
        classId: 'garde-menhir',
        branchId: 'gm_bastion',
        name: 'Parole de Pierre',
        kind: 'passive',
        tier: 2,
        row: 1,
        col: 2,
        minLevel: 6,
        cost: 1,
        requires: ['gm_bas_assise'],
        description:
          'Ta droiture impose le respect sur les quais : +2 Verve, +2 en Joute Verbale, -5% chez les marchands et +1 Défense.',
        effects: {
          attributes: { verve: 2 },
          joustVerveBonus: 2,
          shopDiscountPct: 5,
          defenseBonus: 1,
        },
      },
      {
        id: 'gm_bas_riposte_k10',
        classId: 'garde-menhir',
        branchId: 'gm_bastion',
        name: 'Rempart Indomptable',
        kind: 'active_skill',
        tier: 3,
        row: 2,
        col: 1,
        minLevel: 10,
        keystoneTier: 10,
        cost: 2,
        requires: ['gm_bas_rempart'],
        description:
          'Palier 10 · Débloque la compétence Rempart Indomptable (Granit, 2 PA) ; +3 Défense, +30 ms de Parade et boucliers de parade renforcés.',
        activeSkill: {
          id: 'rempart_indomptable',
          name: 'Rempart Indomptable',
          domain: 'granit',
          apCost: 2,
          summary:
            'Érige une muraille runique absorbant les chocs et prépare une contre-attaque critique sur la prochaine parade.',
        },
        effects: {
          defenseBonus: 3,
          parryBonusSec: 0.03,
          domainAffinities: { granit: 0.08 },
          passiveIds: ['gm_parry_shield_boost'],
          unlockedActiveSkillIds: ['rempart_indomptable'],
        },
      },
      {
        id: 'gm_bas_contre',
        classId: 'garde-menhir',
        branchId: 'gm_bastion',
        name: 'Contre-Choc des Falaises',
        kind: 'passive',
        tier: 4,
        row: 3,
        col: 0,
        minLevel: 15,
        cost: 1,
        requires: ['gm_bas_riposte_k10'],
        description:
          'Chaque parade renvoie la houle de pierre : +6 Attaque, +10 Brisure et +8% d’affinité Granit.',
        effects: {
          atkBonus: 6,
          breakBonus: 10,
          domainAffinities: { granit: 0.08 },
          passiveIds: ['gm_counter_break_surge'],
        },
      },
      {
        id: 'gm_bas_citadelle_k20',
        classId: 'garde-menhir',
        branchId: 'gm_bastion',
        name: 'Citadelle de Pen-Hir',
        kind: 'keystone',
        tier: 4,
        row: 3,
        col: 2,
        minLevel: 20,
        keystoneTier: 20,
        cost: 2,
        requires: ['gm_bas_riposte_k10', 'gm_bas_parole'],
        description:
          'Palier 20 · +10% PV max, +4 Défense, +3 Vigueur ; ta Garde ne cède jamais face aux afflictions de sel.',
        effects: {
          attributes: { vigueur: 3 },
          maxHpPct: 0.1,
          defenseBonus: 4,
          passiveIds: ['gm_unbreakable_guard'],
        },
      },
      {
        id: 'gm_bas_colosse_k30',
        classId: 'garde-menhir',
        branchId: 'gm_bastion',
        name: 'Cœur d’Airain & de Menhir',
        kind: 'keystone',
        tier: 5,
        row: 4,
        col: 1,
        minLevel: 30,
        keystoneTier: 30,
        cost: 3,
        requires: ['gm_bas_contre', 'gm_bas_citadelle_k20'],
        description:
          'Palier 30 · +12% PV max, +6 Défense, +40 ms de Parade et +15% d’affinité Granit ; tes parades parfaites déclenchent une onde tellurique.',
        effects: {
          maxHpPct: 0.12,
          defenseBonus: 6,
          parryBonusSec: 0.04,
          domainAffinities: { granit: 0.15 },
          passiveIds: ['gm_apex_colossus'],
        },
      },
    ],
  },
  {
    id: 'gm_tellurique',
    classId: 'garde-menhir',
    name: 'Tellurique',
    subtitle: 'Granit · AoE · Brisure',
    accentColor: '#d97736',
    focusDomain: 'granit',
    postureId: 'masse_alignements',
    description:
      'Voie de la fracture et du poids pur : brise les carapaces de quartz, déclenche Fracassement et écrase des lignes entières.',
    nodes: [
      {
        id: 'gm_tel_poids',
        classId: 'garde-menhir',
        branchId: 'gm_tellurique',
        name: 'Poids des Mégalithes',
        kind: 'passive',
        tier: 1,
        row: 0,
        col: 1,
        minLevel: 1,
        cost: 1,
        requires: [],
        description:
          'Alourdit chaque coup de marteau : +2 Trempe, +6 Brisure et +6% d’affinité Granit.',
        effects: {
          attributes: { trempe: 2 },
          breakBonus: 6,
          domainAffinities: { granit: 0.06 },
        },
      },
      {
        id: 'gm_tel_masse',
        classId: 'garde-menhir',
        branchId: 'gm_tellurique',
        name: 'Masse des Alignements',
        kind: 'posture_upgrade',
        tier: 2,
        row: 1,
        col: 0,
        minLevel: 4,
        cost: 1,
        requires: ['gm_tel_poids'],
        postureTarget: 'masse_alignements',
        description:
          'Améliore la posture Masse des Alignements : +5 Attaque, +8 Brisure et applique plus facilement Fissuré.',
        effects: {
          atkBonus: 5,
          breakBonus: 8,
          postureUpgradeIds: ['masse_alignements_fissure'],
          passiveIds: ['gm_posture_masse_fissure'],
        },
      },
      {
        id: 'gm_tel_carriere',
        classId: 'garde-menhir',
        branchId: 'gm_tellurique',
        name: 'Bras de Tailleur',
        kind: 'passive',
        tier: 2,
        row: 1,
        col: 2,
        minLevel: 6,
        cost: 1,
        requires: ['gm_tel_poids'],
        description:
          'Endurance des carriers du Finistère : +2 Vigueur, +20 PV max et +8% d’Écus sur le butin et les contrats.',
        effects: {
          attributes: { vigueur: 2 },
          maxHpBonus: 20,
          ecusGainBonusPct: 8,
          passiveIds: ['gm_mineral_salvage'],
        },
      },
      {
        id: 'gm_tel_fissure_k10',
        classId: 'garde-menhir',
        branchId: 'gm_tellurique',
        name: 'Fissure du Menhir',
        kind: 'active_skill',
        tier: 3,
        row: 2,
        col: 1,
        minLevel: 10,
        keystoneTier: 10,
        cost: 2,
        requires: ['gm_tel_masse'],
        description:
          'Palier 10 · Débloque Fissure du Menhir (Granit, 3 PA) ; +10% d’affinité Granit, +12 Brisure et amplifie Fracassement.',
        activeSkill: {
          id: 'fissure_menhir',
          name: 'Fissure du Menhir',
          domain: 'granit',
          apCost: 3,
          summary:
            'Fend le sol devant tous les ennemis, inflige Fissuré et déclenche une onde Fracassement sur cible Trempée.',
        },
        effects: {
          breakBonus: 12,
          domainAffinities: { granit: 0.1 },
          passiveIds: ['gm_shatter_amp'],
          unlockedActiveSkillIds: ['fissure_menhir'],
        },
      },
      {
        id: 'gm_tel_onde',
        classId: 'garde-menhir',
        branchId: 'gm_tellurique',
        name: 'Réplique Sismique',
        kind: 'passive',
        tier: 4,
        row: 3,
        col: 0,
        minLevel: 15,
        cost: 1,
        requires: ['gm_tel_fissure_k10'],
        description:
          'Briser une posture libère une onde tellurique : +8% dégâts d’attaque, +10 Brisure et +2 Trempe.',
        effects: {
          attributes: { trempe: 2 },
          atkMultiplierBonus: 0.08,
          breakBonus: 10,
          passiveIds: ['gm_break_shockwave'],
        },
      },
      {
        id: 'gm_tel_dolmen_k20',
        classId: 'garde-menhir',
        branchId: 'gm_tellurique',
        name: 'Fureur des Monts d’Arrée',
        kind: 'keystone',
        tier: 4,
        row: 3,
        col: 2,
        minLevel: 20,
        keystoneTier: 20,
        cost: 2,
        requires: ['gm_tel_fissure_k10', 'gm_tel_carriere'],
        description:
          'Palier 20 · +12 Attaque, +12% d’affinité Granit et +10% dégâts critiques ; tes coups lourds fissurent la Carapace de Quartz.',
        effects: {
          atkBonus: 12,
          critDamageBonus: 0.1,
          domainAffinities: { granit: 0.12 },
          passiveIds: ['gm_quartz_crusher'],
        },
      },
      {
        id: 'gm_tel_cataclysme_k30',
        classId: 'garde-menhir',
        branchId: 'gm_tellurique',
        name: 'Briseur d’Alignements',
        kind: 'keystone',
        tier: 5,
        row: 4,
        col: 1,
        minLevel: 30,
        keystoneTier: 30,
        cost: 3,
        requires: ['gm_tel_onde', 'gm_tel_dolmen_k20'],
        description:
          'Palier 30 · +14% dégâts d’attaque, +20 Brisure, +18% Granit et +4 Trempe ; toute Brisure inflige un critique garanti au tour suivant.',
        effects: {
          attributes: { trempe: 4 },
          atkMultiplierBonus: 0.14,
          breakBonus: 20,
          domainAffinities: { granit: 0.18 },
          passiveIds: ['gm_apex_tectonic'],
        },
      },
    ],
  },
  {
    id: 'gm_ogham',
    classId: 'garde-menhir',
    name: 'Ogham',
    subtitle: 'Runes · Postures · Anti-Voile',
    accentColor: '#4cf2df',
    focusDomain: 'foyer',
    postureId: 'veille_oghamique',
    description:
      'Savoir gravé des anciens gardiens : canalise le Foyer et les runes d’Ys pour purifier le Voile et charger l’Élan.',
    nodes: [
      {
        id: 'gm_ogh_gravure',
        classId: 'garde-menhir',
        branchId: 'gm_ogham',
        name: 'Gravure d’Ogham',
        kind: 'passive',
        tier: 1,
        row: 0,
        col: 1,
        minLevel: 1,
        cost: 1,
        requires: [],
        description:
          'Entaille des traits runiques sur le marteau : +2 Arcane, +8% d’affinité Foyer et +6% d’affinité Voile.',
        effects: {
          attributes: { arcane: 2 },
          domainAffinities: { foyer: 0.08, voile: 0.06 },
        },
      },
      {
        id: 'gm_ogh_veille',
        classId: 'garde-menhir',
        branchId: 'gm_ogham',
        name: 'Veille Oghamique',
        kind: 'posture_upgrade',
        tier: 2,
        row: 1,
        col: 0,
        minLevel: 4,
        cost: 1,
        requires: ['gm_ogh_gravure'],
        postureTarget: 'veille_oghamique',
        description:
          'Améliore la posture Veille Oghamique : +4 Attaque, +20 ms de Parade et charge l’Élan sur les contre-attaques runiques.',
        effects: {
          atkBonus: 4,
          parryBonusSec: 0.02,
          postureUpgradeIds: ['veille_oghamique_charge'],
          passiveIds: ['gm_posture_veille_ap_charge'],
        },
      },
      {
        id: 'gm_ogh_steles',
        classId: 'garde-menhir',
        branchId: 'gm_ogham',
        name: 'Lecteur des Stèles',
        kind: 'passive',
        tier: 2,
        row: 1,
        col: 2,
        minLevel: 6,
        cost: 1,
        requires: ['gm_ogh_gravure'],
        description:
          'Déchiffre les pierres anciennes : +2 Verve, +8% XP gagnée et +1 bonus en Joute Verbale.',
        effects: {
          attributes: { verve: 2 },
          xpGainBonusPct: 8,
          joustVerveBonus: 1,
          passiveIds: ['gm_stele_insight'],
        },
      },
      {
        id: 'gm_ogh_sceau_k10',
        classId: 'garde-menhir',
        branchId: 'gm_ogham',
        name: 'Sceau d’Ogham Purificateur',
        kind: 'active_skill',
        tier: 3,
        row: 2,
        col: 1,
        minLevel: 10,
        keystoneTier: 10,
        cost: 2,
        requires: ['gm_ogh_veille'],
        description:
          'Palier 10 · Débloque Sceau d’Ogham (Foyer, 2 PA) ; +12% Foyer, +8% Granit et réduit l’emprise du Voile.',
        activeSkill: {
          id: 'sceau_ogham',
          name: 'Sceau d’Ogham',
          domain: 'foyer',
          apCost: 2,
          summary:
            'Trace un sceau d’airain qui purifie le Voile, déclenche Purification sur cible Marquée et restaure la garde.',
        },
        effects: {
          domainAffinities: { foyer: 0.12, granit: 0.08 },
          passiveIds: ['gm_anti_veil_ward'],
          unlockedActiveSkillIds: ['sceau_ogham'],
        },
      },
      {
        id: 'gm_ogh_resonance',
        classId: 'garde-menhir',
        branchId: 'gm_ogham',
        name: 'Résonance Runique',
        kind: 'passive',
        tier: 4,
        row: 3,
        col: 0,
        minLevel: 15,
        cost: 1,
        requires: ['gm_ogh_sceau_k10'],
        description:
          'L’énergie des pierres répond à chaque incantation : +3 Arcane, +10% Voile et +8 Brisure.',
        effects: {
          attributes: { arcane: 3 },
          breakBonus: 8,
          domainAffinities: { voile: 0.1 },
          passiveIds: ['gm_runic_counter'],
        },
      },
      {
        id: 'gm_ogh_sanctuaire_k20',
        classId: 'garde-menhir',
        branchId: 'gm_ogham',
        name: 'Gardien des Trois Sceaux',
        kind: 'keystone',
        tier: 4,
        row: 3,
        col: 2,
        minLevel: 20,
        keystoneTier: 20,
        cost: 2,
        requires: ['gm_ogh_sceau_k10', 'gm_ogh_steles'],
        description:
          'Palier 20 · +8% PV max, +3 Défense, +12% Foyer et +12% Granit ; les reliques d’Ys résonnent plus fort en ta main.',
        effects: {
          maxHpPct: 0.08,
          defenseBonus: 3,
          domainAffinities: { foyer: 0.12, granit: 0.12 },
          passiveIds: ['gm_seal_resonance'],
        },
      },
      {
        id: 'gm_ogh_serment_k30',
        classId: 'garde-menhir',
        branchId: 'gm_ogham',
        name: 'Serment du Premier Menhir',
        kind: 'keystone',
        tier: 5,
        row: 4,
        col: 1,
        minLevel: 30,
        keystoneTier: 30,
        cost: 3,
        requires: ['gm_ogh_resonance', 'gm_ogh_sanctuaire_k20'],
        description:
          'Palier 30 · +10% dégâts d’attaque, +16% Foyer, +16% Voile et +4 Arcane ; changer de posture libère une décharge oghamique.',
        effects: {
          attributes: { arcane: 4 },
          atkMultiplierBonus: 0.1,
          domainAffinities: { foyer: 0.16, voile: 0.16 },
          passiveIds: ['gm_apex_ogham'],
        },
      },
    ],
  },
];

// ============================================================================
// 2. PASSEUR D'ÉCUME : Lame-Marée / Suroît / Capitaine
// ============================================================================

const PASSEUR_ECUME_BRANCHES: readonly TalentBranchDef[] = [
  {
    id: 'pe_lame_maree',
    classId: 'passeur-ecume',
    name: 'Lame-Marée',
    subtitle: 'Combos Écume · Critiques',
    accentColor: '#38bdf8',
    focusDomain: 'ecume',
    postureId: 'assaut_abordage',
    description:
      'Escrime tranchante nourrie d’écume glacée : détrempe les ennemis et enchaîne les critiques dévastateurs sur les postures brisées.',
    nodes: [
      {
        id: 'pe_lm_fil',
        classId: 'passeur-ecume',
        branchId: 'pe_lame_maree',
        name: 'Fil d’Écume',
        kind: 'passive',
        tier: 1,
        row: 0,
        col: 1,
        minLevel: 1,
        cost: 1,
        requires: [],
        description:
          'Affûte ton sabre dans le ressac : +2 Vivacité, +6% dégâts critiques et +8% d’affinité Écume.',
        effects: {
          attributes: { vivacite: 2 },
          critDamageBonus: 0.06,
          domainAffinities: { ecume: 0.08 },
        },
      },
      {
        id: 'pe_lm_assaut',
        classId: 'passeur-ecume',
        branchId: 'pe_lame_maree',
        name: 'Assaut d’Abordage',
        kind: 'posture_upgrade',
        tier: 2,
        row: 1,
        col: 0,
        minLevel: 4,
        cost: 1,
        requires: ['pe_lm_fil'],
        postureTarget: 'assaut_abordage',
        description:
          'Améliore la posture Assaut d’Abordage : +8% dégâts critiques, +4 Attaque et achève les cibles brisées ou Trempées.',
        effects: {
          atkBonus: 4,
          critDamageBonus: 0.08,
          postureUpgradeIds: ['assaut_abordage_exec'],
          passiveIds: ['pe_posture_abordage_exec'],
        },
      },
      {
        id: 'pe_lm_sel',
        classId: 'passeur-ecume',
        branchId: 'pe_lame_maree',
        name: 'Entaille Saline',
        kind: 'passive',
        tier: 2,
        row: 1,
        col: 2,
        minLevel: 6,
        cost: 1,
        requires: ['pe_lm_fil'],
        description:
          'Mord dans l’armure par le sel marin : +2 Trempe, +6 Brisure et +8% d’affinité Écume.',
        effects: {
          attributes: { trempe: 2 },
          breakBonus: 6,
          domainAffinities: { ecume: 0.08 },
          passiveIds: ['pe_brine_blade'],
        },
      },
      {
        id: 'pe_lm_croc_k10',
        classId: 'passeur-ecume',
        branchId: 'pe_lame_maree',
        name: 'Croc d’Écume',
        kind: 'active_skill',
        tier: 3,
        row: 2,
        col: 1,
        minLevel: 10,
        keystoneTier: 10,
        cost: 2,
        requires: ['pe_lm_assaut'],
        description:
          'Palier 10 · Débloque Croc d’Écume (Écume, 2 PA) ; +10% dégâts critiques et +12% d’affinité Écume.',
        activeSkill: {
          id: 'croc_ecume',
          name: 'Croc d’Écume',
          domain: 'ecume',
          apCost: 2,
          summary:
            'Double estocade glacée qui applique Trempé et profite d’un multiplicateur critique accru.',
        },
        effects: {
          critDamageBonus: 0.1,
          domainAffinities: { ecume: 0.12 },
          passiveIds: ['pe_wet_crit_amp'],
          unlockedActiveSkillIds: ['croc_ecume'],
        },
      },
      {
        id: 'pe_lm_flux',
        classId: 'passeur-ecume',
        branchId: 'pe_lame_maree',
        name: 'Flux & Reflux',
        kind: 'passive',
        tier: 4,
        row: 3,
        col: 0,
        minLevel: 15,
        cost: 1,
        requires: ['pe_lm_croc_k10'],
        description:
          'Chaque tempo parfait accélère le suivant : +8% dégâts d’attaque, +3 Vivacité et +20 ms d’Esquive.',
        effects: {
          attributes: { vivacite: 3 },
          atkMultiplierBonus: 0.08,
          dodgeBonusSec: 0.02,
          passiveIds: ['pe_qte_momentum'],
        },
      },
      {
        id: 'pe_lm_ecumeur_k20',
        classId: 'passeur-ecume',
        branchId: 'pe_lame_maree',
        name: 'Fléau des Récifs',
        kind: 'keystone',
        tier: 4,
        row: 3,
        col: 2,
        minLevel: 20,
        keystoneTier: 20,
        cost: 2,
        requires: ['pe_lm_croc_k10', 'pe_lm_sel'],
        description:
          'Palier 20 · +10 Attaque, +15% dégâts critiques et +12 Brisure ; les cibles Brisées subissent un surcroît de dégâts d’Écume.',
        effects: {
          atkBonus: 10,
          critDamageBonus: 0.15,
          breakBonus: 12,
          passiveIds: ['pe_broken_slayer'],
        },
      },
      {
        id: 'pe_lm_maree_k30',
        classId: 'passeur-ecume',
        branchId: 'pe_lame_maree',
        name: 'Lame de Grande Marée',
        kind: 'keystone',
        tier: 5,
        row: 4,
        col: 1,
        minLevel: 30,
        keystoneTier: 30,
        cost: 3,
        requires: ['pe_lm_flux', 'pe_lm_ecumeur_k20'],
        description:
          'Palier 30 · +12% dégâts d’attaque, +22% dégâts critiques, +18% Écume et +4 Vivacité ; chaque critique parfait rend +1 Élan.',
        effects: {
          attributes: { vivacite: 4 },
          atkMultiplierBonus: 0.12,
          critDamageBonus: 0.22,
          domainAffinities: { ecume: 0.18 },
          passiveIds: ['pe_apex_tideblade'],
        },
      },
    ],
  },
  {
    id: 'pe_suroit',
    classId: 'passeur-ecume',
    name: 'Suroît',
    subtitle: 'Tempête · Vitesse · Esquive',
    accentColor: '#6be5f5',
    focusDomain: 'tempete',
    postureId: 'lame_suroit',
    description:
      'Maîtrise du vent d’ouest et de la foudre d’Iroise : esquives fantômes, rafales rapides et réactions Arc d’Iroise.',
    nodes: [
      {
        id: 'pe_sur_pas',
        classId: 'passeur-ecume',
        branchId: 'pe_suroit',
        name: 'Pas de Pont',
        kind: 'passive',
        tier: 1,
        row: 0,
        col: 1,
        minLevel: 1,
        cost: 1,
        requires: [],
        description:
          'Garde l’équilibre dans la houle : +2 Vivacité, +30 ms d’Esquive et +8% d’affinité Tempête.',
        effects: {
          attributes: { vivacite: 2 },
          dodgeBonusSec: 0.03,
          domainAffinities: { tempete: 0.08 },
        },
      },
      {
        id: 'pe_sur_garde',
        classId: 'passeur-ecume',
        branchId: 'pe_suroit',
        name: 'Garde de Caboteur',
        kind: 'posture_upgrade',
        tier: 2,
        row: 1,
        col: 0,
        minLevel: 4,
        cost: 1,
        requires: ['pe_sur_pas'],
        postureTarget: 'garde_caboteur',
        description:
          'Améliore la posture Garde de Caboteur : +40 ms d’Esquive, +2 Défense et déclenche une riposte éclair sur esquive.',
        effects: {
          dodgeBonusSec: 0.04,
          defenseBonus: 2,
          postureUpgradeIds: ['garde_caboteur_riposte'],
          passiveIds: ['pe_posture_caboteur_riposte'],
        },
      },
      {
        id: 'pe_sur_voile',
        classId: 'passeur-ecume',
        branchId: 'pe_suroit',
        name: 'Lecture du Suroît',
        kind: 'passive',
        tier: 2,
        row: 1,
        col: 2,
        minLevel: 6,
        cost: 1,
        requires: ['pe_sur_pas'],
        description:
          'Lit les rafales avant la bourrasque : +6% vitesse en mer, +2 Arcane et +8% d’affinité Tempête.',
        effects: {
          attributes: { arcane: 2 },
          seaSpeedBonusPct: 6,
          domainAffinities: { tempete: 0.08 },
          passiveIds: ['pe_wind_reader'],
        },
      },
      {
        id: 'pe_sur_rafale_k10',
        classId: 'passeur-ecume',
        branchId: 'pe_suroit',
        name: 'Rafale du Suroît',
        kind: 'active_skill',
        tier: 3,
        row: 2,
        col: 1,
        minLevel: 10,
        keystoneTier: 10,
        cost: 2,
        requires: ['pe_sur_garde'],
        description:
          'Palier 10 · Débloque Rafale du Suroît (Tempête, 2 PA) ; +14% Tempête, +30 ms d’Esquive et amplifie Arc d’Iroise.',
        activeSkill: {
          id: 'rafale_suroit',
          name: 'Rafale du Suroît',
          domain: 'tempete',
          apCost: 2,
          summary:
            'Triple frappe électrique qui repousse le tour adverse et déclenche Arc d’Iroise sur les cibles Trempées.',
        },
        effects: {
          dodgeBonusSec: 0.03,
          domainAffinities: { tempete: 0.14 },
          passiveIds: ['pe_arc_iroise_amp'],
          unlockedActiveSkillIds: ['rafale_suroit'],
        },
      },
      {
        id: 'pe_sur_foudre',
        classId: 'passeur-ecume',
        branchId: 'pe_suroit',
        name: 'Lame du Suroît',
        kind: 'posture_upgrade',
        tier: 4,
        row: 3,
        col: 0,
        minLevel: 15,
        cost: 1,
        requires: ['pe_sur_rafale_k10'],
        postureTarget: 'lame_suroit',
        description:
          'Améliore la posture Lame du Suroît : +7% dégâts d’attaque, +3 Vivacité et accélère la génération d’Élan.',
        effects: {
          attributes: { vivacite: 3 },
          atkMultiplierBonus: 0.07,
          postureUpgradeIds: ['lame_suroit_elan'],
          passiveIds: ['pe_posture_suroit_ap'],
        },
      },
      {
        id: 'pe_sur_grain_k20',
        classId: 'passeur-ecume',
        branchId: 'pe_suroit',
        name: 'Œil du Grain',
        kind: 'keystone',
        tier: 4,
        row: 3,
        col: 2,
        minLevel: 20,
        keystoneTier: 20,
        cost: 2,
        requires: ['pe_sur_rafale_k10', 'pe_sur_voile'],
        description:
          'Palier 20 · +50 ms d’Esquive, +12% Tempête, +8% vitesse en mer et +10% dégâts critiques ; esquiver charge ton arme de foudre.',
        effects: {
          dodgeBonusSec: 0.05,
          critDamageBonus: 0.1,
          seaSpeedBonusPct: 8,
          domainAffinities: { tempete: 0.12 },
          passiveIds: ['pe_dodge_lightning'],
        },
      },
      {
        id: 'pe_sur_tempete_k30',
        classId: 'passeur-ecume',
        branchId: 'pe_suroit',
        name: 'Maître des Raz d’Iroise',
        kind: 'keystone',
        tier: 5,
        row: 4,
        col: 1,
        minLevel: 30,
        keystoneTier: 30,
        cost: 3,
        requires: ['pe_sur_foudre', 'pe_sur_grain_k20'],
        description:
          'Palier 30 · +10% dégâts d’attaque, +20% Tempête, +50 ms d’Esquive et +10% vitesse en mer ; Arc d’Iroise frappe deux fois.',
        effects: {
          atkMultiplierBonus: 0.1,
          dodgeBonusSec: 0.05,
          seaSpeedBonusPct: 10,
          domainAffinities: { tempete: 0.2 },
          passiveIds: ['pe_apex_storm'],
        },
      },
    ],
  },
  {
    id: 'pe_capitaine',
    classId: 'passeur-ecume',
    name: 'Capitaine',
    subtitle: 'Navire · Harpon · Cale · Écus',
    accentColor: '#e5b84b',
    focusDomain: 'granit',
    postureId: 'garde_caboteur',
    description:
      'L’art du commandement maritime : agrandit la cale, renforce le harpon, dope la vitesse du navire et fait fructifier chaque escale.',
    nodes: [
      {
        id: 'pe_cap_cale',
        classId: 'passeur-ecume',
        branchId: 'pe_capitaine',
        name: 'Arrimage de Caboteur',
        kind: 'passive',
        tier: 1,
        row: 0,
        col: 1,
        minLevel: 1,
        cost: 1,
        requires: [],
        description:
          'Optimise chaque coffre de bord : +2 emplacements de cale, +5% vitesse en mer et +8% Écus.',
        effects: {
          holdSlotBonus: 2,
          seaSpeedBonusPct: 5,
          ecusGainBonusPct: 8,
        },
      },
      {
        id: 'pe_cap_harpon',
        classId: 'passeur-ecume',
        branchId: 'pe_capitaine',
        name: 'Harponneur d’Iroise',
        kind: 'passive',
        tier: 2,
        row: 1,
        col: 0,
        minLevel: 4,
        cost: 1,
        requires: ['pe_cap_cale'],
        description:
          'Tir tendu au harpon et pierrier : +2 Trempe, +4 Attaque et +10 Brisure.',
        effects: {
          attributes: { trempe: 2 },
          atkBonus: 4,
          breakBonus: 10,
          passiveIds: ['pe_ship_harpoon_amp'],
        },
      },
      {
        id: 'pe_cap_port',
        classId: 'passeur-ecume',
        branchId: 'pe_capitaine',
        name: 'Gouaille des Quais',
        kind: 'passive',
        tier: 2,
        row: 1,
        col: 2,
        minLevel: 6,
        cost: 1,
        requires: ['pe_cap_cale'],
        description:
          'Négocie sec avec les armateurs : +2 Verve, +2 en Joute Verbale, -6% en boutique et +8% Écus.',
        effects: {
          attributes: { verve: 2 },
          joustVerveBonus: 2,
          shopDiscountPct: 6,
          ecusGainBonusPct: 8,
        },
      },
      {
        id: 'pe_cap_salve_k10',
        classId: 'passeur-ecume',
        branchId: 'pe_capitaine',
        name: 'Salve de Bordée',
        kind: 'active_skill',
        tier: 3,
        row: 2,
        col: 1,
        minLevel: 10,
        keystoneTier: 10,
        cost: 2,
        requires: ['pe_cap_harpon'],
        description:
          'Palier 10 · Débloque Salve de Bordée (Granit, 3 PA) ; +12 Brisure, +10% Granit et +15 PV max.',
        activeSkill: {
          id: 'salve_bordee',
          name: 'Salve de Bordée',
          domain: 'granit',
          apCost: 3,
          summary:
            'Décharge de pierrier et harpon lourd qui fracasse la posture des monstres marins comme des gardes blindés.',
        },
        effects: {
          maxHpBonus: 15,
          breakBonus: 12,
          domainAffinities: { granit: 0.1 },
          passiveIds: ['pe_deck_command'],
          unlockedActiveSkillIds: ['salve_bordee'],
        },
      },
      {
        id: 'pe_cap_route',
        classId: 'passeur-ecume',
        branchId: 'pe_capitaine',
        name: 'Routes Secrètes d’Ouessant',
        kind: 'passive',
        tier: 4,
        row: 3,
        col: 0,
        minLevel: 15,
        cost: 1,
        requires: ['pe_cap_salve_k10'],
        description:
          'Connaît chaque chenal à marée basse : +8% vitesse en mer, +2 emplacements de cale et +8% XP.',
        effects: {
          seaSpeedBonusPct: 8,
          holdSlotBonus: 2,
          xpGainBonusPct: 8,
          passiveIds: ['pe_salvage_master'],
        },
      },
      {
        id: 'pe_cap_corsaire_k20',
        classId: 'passeur-ecume',
        branchId: 'pe_capitaine',
        name: 'Lettre de Marque',
        kind: 'keystone',
        tier: 4,
        row: 3,
        col: 2,
        minLevel: 20,
        keystoneTier: 20,
        cost: 2,
        requires: ['pe_cap_salve_k10', 'pe_cap_port'],
        description:
          'Palier 20 · +15% Écus, -8% chez tous les marchands, +3 Verve et +3 Vigueur ; les prises en mer rapportent davantage.',
        effects: {
          attributes: { verve: 3, vigueur: 3 },
          ecusGainBonusPct: 15,
          shopDiscountPct: 8,
          passiveIds: ['pe_captain_bargain'],
        },
      },
      {
        id: 'pe_cap_amiral_k30',
        classId: 'passeur-ecume',
        branchId: 'pe_capitaine',
        name: 'Amiral des Sept Passes',
        kind: 'keystone',
        tier: 5,
        row: 4,
        col: 1,
        minLevel: 30,
        keystoneTier: 30,
        cost: 3,
        requires: ['pe_cap_route', 'pe_cap_corsaire_k20'],
        description:
          'Palier 30 · +10% PV max, +10% dégâts d’attaque, +10% vitesse en mer, +2 cale et +15% Écus ; les Actions de Navire rechargent plus vite.',
        effects: {
          maxHpPct: 0.1,
          atkMultiplierBonus: 0.1,
          seaSpeedBonusPct: 10,
          holdSlotBonus: 2,
          ecusGainBonusPct: 15,
          passiveIds: ['pe_apex_captain'],
        },
      },
    ],
  },
];

// ============================================================================
// 3. BARDE-TISSEUR : Cantique / Gwerz Maudit / Langue d'Or
// ============================================================================

const BARDE_TISSEUR_BRANCHES: readonly TalentBranchDef[] = [
  {
    id: 'bt_cantique',
    classId: 'barde-tisseur',
    name: 'Cantique',
    subtitle: 'Foyer · Soins · Soutien',
    accentColor: '#f59e0b',
    focusDomain: 'foyer',
    postureId: 'accord_solaire',
    description:
      'Chants lumineux du Foyer et des chapelles côtières : soins durables, boucliers harmoniques et Purification sacrée.',
    nodes: [
      {
        id: 'bt_can_braise',
        classId: 'barde-tisseur',
        branchId: 'bt_cantique',
        name: 'Accord du Foyer',
        kind: 'passive',
        tier: 1,
        row: 0,
        col: 1,
        minLevel: 1,
        cost: 1,
        requires: [],
        description:
          'Réchauffe l’âtre intérieur : +2 Arcane, +12 PV max et +8% d’affinité Foyer.',
        effects: {
          attributes: { arcane: 2 },
          maxHpBonus: 12,
          domainAffinities: { foyer: 0.08 },
        },
      },
      {
        id: 'bt_can_solaire',
        classId: 'barde-tisseur',
        branchId: 'bt_cantique',
        name: 'Accord Solaire',
        kind: 'posture_upgrade',
        tier: 2,
        row: 1,
        col: 0,
        minLevel: 4,
        cost: 1,
        requires: ['bt_can_braise'],
        postureTarget: 'accord_solaire',
        description:
          'Améliore la posture Accord Solaire : +2 Défense, +8% Foyer et augmente l’efficacité de tous les soins en combat.',
        effects: {
          defenseBonus: 2,
          domainAffinities: { foyer: 0.08 },
          postureUpgradeIds: ['accord_solaire_soin'],
          passiveIds: ['bt_posture_solaire_heal'],
        },
      },
      {
        id: 'bt_can_hospitalite',
        classId: 'barde-tisseur',
        branchId: 'bt_cantique',
        name: 'Chant de l’Auberge',
        kind: 'passive',
        tier: 2,
        row: 1,
        col: 2,
        minLevel: 6,
        cost: 1,
        requires: ['bt_can_braise'],
        description:
          'Chanté près de la cheminée : +2 Vigueur, +20 PV max et -5% sur les nuitées, plats et boutiques.',
        effects: {
          attributes: { vigueur: 2 },
          maxHpBonus: 20,
          shopDiscountPct: 5,
          passiveIds: ['bt_meal_harmony'],
        },
      },
      {
        id: 'bt_can_hymne_k10',
        classId: 'barde-tisseur',
        branchId: 'bt_cantique',
        name: 'Hymne de Braise',
        kind: 'active_skill',
        tier: 3,
        row: 2,
        col: 1,
        minLevel: 10,
        keystoneTier: 10,
        cost: 2,
        requires: ['bt_can_solaire'],
        description:
          'Palier 10 · Débloque Hymne de Braise (Foyer, 2 PA) ; +14% Foyer, +15 PV max et amplifie Purification.',
        activeSkill: {
          id: 'hymne_braise',
          name: 'Hymne de Braise',
          domain: 'foyer',
          apCost: 2,
          summary:
            'Déferlante dorée du Foyer qui brûle les spectres, déclenche Purification sur cible Marquée et soigne le barde.',
        },
        effects: {
          maxHpBonus: 15,
          domainAffinities: { foyer: 0.14 },
          passiveIds: ['bt_purify_chorus'],
          unlockedActiveSkillIds: ['hymne_braise'],
        },
      },
      {
        id: 'bt_can_cloche',
        classId: 'barde-tisseur',
        branchId: 'bt_cantique',
        name: 'Carillon d’Airain',
        kind: 'passive',
        tier: 4,
        row: 3,
        col: 0,
        minLevel: 15,
        cost: 1,
        requires: ['bt_can_hymne_k10'],
        description:
          'Chaque accord dresse une harmonique protectrice : +3 Arcane, +4 Défense et +8 Brisure.',
        effects: {
          attributes: { arcane: 3 },
          defenseBonus: 4,
          breakBonus: 8,
          passiveIds: ['bt_shield_echo'],
        },
      },
      {
        id: 'bt_can_sanctuaire_k20',
        classId: 'barde-tisseur',
        branchId: 'bt_cantique',
        name: 'Refuge des Veilleurs',
        kind: 'keystone',
        tier: 4,
        row: 3,
        col: 2,
        minLevel: 20,
        keystoneTier: 20,
        cost: 2,
        requires: ['bt_can_hymne_k10', 'bt_can_hospitalite'],
        description:
          'Palier 20 · +12% PV max, +14% Foyer, +3 Vigueur et +30 ms de Parade ; tes soins accordent un surplus de Bouclier.',
        effects: {
          attributes: { vigueur: 3 },
          maxHpPct: 0.12,
          parryBonusSec: 0.03,
          domainAffinities: { foyer: 0.14 },
          passiveIds: ['bt_sanctuary_ward'],
        },
      },
      {
        id: 'bt_can_aube_k30',
        classId: 'barde-tisseur',
        branchId: 'bt_cantique',
        name: 'Cantique de l’Aube Éternelle',
        kind: 'keystone',
        tier: 5,
        row: 4,
        col: 1,
        minLevel: 30,
        keystoneTier: 30,
        cost: 3,
        requires: ['bt_can_cloche', 'bt_can_sanctuaire_k20'],
        description:
          'Palier 30 · +12% PV max, +10% dégâts d’attaque, +20% Foyer et +4 Arcane ; Purification dissipe toutes tes afflictions.',
        effects: {
          attributes: { arcane: 4 },
          maxHpPct: 0.12,
          atkMultiplierBonus: 0.1,
          domainAffinities: { foyer: 0.2 },
          passiveIds: ['bt_apex_canticle'],
        },
      },
    ],
  },
  {
    id: 'bt_gwerz_maudit',
    classId: 'barde-tisseur',
    name: 'Gwerz Maudit',
    subtitle: 'Voile · Tempête · Débuffs',
    accentColor: '#a78bfa',
    focusDomain: 'voile',
    postureId: 'dissonance_ys',
    description:
      'Ballades interdites de la cité engloutie : brise le moral adverse par le Voile, la Tempête et les altérations d’état.',
    nodes: [
      {
        id: 'bt_gw_refrain',
        classId: 'barde-tisseur',
        branchId: 'bt_gwerz_maudit',
        name: 'Refrain d’Ys',
        kind: 'passive',
        tier: 1,
        row: 0,
        col: 1,
        minLevel: 1,
        cost: 1,
        requires: [],
        description:
          'Fait vibrer les cordes interdites : +2 Arcane, +8% d’affinité Voile et +6% d’affinité Tempête.',
        effects: {
          attributes: { arcane: 2 },
          domainAffinities: { voile: 0.08, tempete: 0.06 },
        },
      },
      {
        id: 'bt_gw_dissonance',
        classId: 'barde-tisseur',
        branchId: 'bt_gwerz_maudit',
        name: 'Dissonance d’Ys',
        kind: 'posture_upgrade',
        tier: 2,
        row: 1,
        col: 0,
        minLevel: 4,
        cost: 1,
        requires: ['bt_gw_refrain'],
        postureTarget: 'dissonance_ys',
        description:
          'Améliore la posture Dissonance d’Ys : +5 Attaque, +8 Brisure et prolonge tes malédictions et altérations.',
        effects: {
          atkBonus: 5,
          breakBonus: 8,
          postureUpgradeIds: ['dissonance_ys_malefice'],
          passiveIds: ['bt_posture_dissonance_debuff'],
        },
      },
      {
        id: 'bt_gw_froid',
        classId: 'barde-tisseur',
        branchId: 'bt_gwerz_maudit',
        name: 'Complainte des Noyés',
        kind: 'passive',
        tier: 2,
        row: 1,
        col: 2,
        minLevel: 6,
        cost: 1,
        requires: ['bt_gw_refrain'],
        description:
          'Évoque la houle funèbre : +2 Vivacité, +10% Écume et +8% Tempête pour amorcer Arc d’Iroise.',
        effects: {
          attributes: { vivacite: 2 },
          domainAffinities: { ecume: 0.1, tempete: 0.08 },
          passiveIds: ['bt_drowned_dirge'],
        },
      },
      {
        id: 'bt_gw_litanie_k10',
        classId: 'barde-tisseur',
        branchId: 'bt_gwerz_maudit',
        name: 'Litanie des Cloches Noyées',
        kind: 'active_skill',
        tier: 3,
        row: 2,
        col: 1,
        minLevel: 10,
        keystoneTier: 10,
        cost: 2,
        requires: ['bt_gw_dissonance'],
        description:
          'Palier 10 · Débloque Litanie des Cloches Noyées (Voile, 3 PA) ; +14% Voile et +10 Brisure.',
        activeSkill: {
          id: 'litanie_noyee',
          name: 'Litanie des Cloches Noyées',
          domain: 'voile',
          apCost: 3,
          summary:
            'Sonne un glas spectral sur tous les ennemis, posant Marque de l’Annwn et brisant leur concentration.',
        },
        effects: {
          breakBonus: 10,
          domainAffinities: { voile: 0.14 },
          passiveIds: ['bt_curse_weaver'],
          unlockedActiveSkillIds: ['litanie_noyee'],
        },
      },
      {
        id: 'bt_gw_orage',
        classId: 'barde-tisseur',
        branchId: 'bt_gwerz_maudit',
        name: 'Crescendo d’Orage',
        kind: 'passive',
        tier: 4,
        row: 3,
        col: 0,
        minLevel: 15,
        cost: 1,
        requires: ['bt_gw_litanie_k10'],
        description:
          'Enchaîne les mesures électriques : +8% dégâts d’attaque, +12% Tempête et +3 Arcane.',
        effects: {
          attributes: { arcane: 3 },
          atkMultiplierBonus: 0.08,
          domainAffinities: { tempete: 0.12 },
          passiveIds: ['bt_storm_cadence'],
        },
      },
      {
        id: 'bt_gw_glas_k20',
        classId: 'barde-tisseur',
        branchId: 'bt_gwerz_maudit',
        name: 'Voix de Dahut',
        kind: 'keystone',
        tier: 4,
        row: 3,
        col: 2,
        minLevel: 20,
        keystoneTier: 20,
        cost: 2,
        requires: ['bt_gw_litanie_k10', 'bt_gw_froid'],
        description:
          'Palier 20 · +10 Attaque, +16% Voile et +12% dégâts critiques ; tes sorts de Voile percent partiellement l’armure.',
        effects: {
          atkBonus: 10,
          critDamageBonus: 0.12,
          domainAffinities: { voile: 0.16 },
          passiveIds: ['bt_dahut_echo'],
        },
      },
      {
        id: 'bt_gw_requiem_k30',
        classId: 'barde-tisseur',
        branchId: 'bt_gwerz_maudit',
        name: 'Gwerz Interdit de Ker-Ys',
        kind: 'keystone',
        tier: 5,
        row: 4,
        col: 1,
        minLevel: 30,
        keystoneTier: 30,
        cost: 3,
        requires: ['bt_gw_orage', 'bt_gw_glas_k20'],
        description:
          'Palier 30 · +15% dégâts d’attaque, +20% Voile, +14% Tempête et +4 Arcane ; chaque altération active amplifie tes sorts.',
        effects: {
          attributes: { arcane: 4 },
          atkMultiplierBonus: 0.15,
          domainAffinities: { voile: 0.2, tempete: 0.14 },
          passiveIds: ['bt_apex_gwerz'],
        },
      },
    ],
  },
  {
    id: 'bt_langue_dor',
    classId: 'barde-tisseur',
    name: 'Langue d’Or',
    subtitle: 'Verve · Joutes · PA Tactiques',
    accentColor: '#e5b84b',
    focusDomain: 'tempete',
    postureId: 'cadence_gwerz',
    description:
      'Maîtrise souveraine du verbe et du rythme : domine toutes les joutes verbales, négocie les meilleurs tarifs et enchaîne les PA.',
    nodes: [
      {
        id: 'bt_lo_replique',
        classId: 'barde-tisseur',
        branchId: 'bt_langue_dor',
        name: 'Réplique Ciselée',
        kind: 'passive',
        tier: 1,
        row: 0,
        col: 1,
        minLevel: 1,
        cost: 1,
        requires: [],
        description:
          'Toujours le mot qui fait mouche : +2 Verve, +2 en Joute Verbale et -4% sur les achats.',
        effects: {
          attributes: { verve: 2 },
          joustVerveBonus: 2,
          shopDiscountPct: 4,
        },
      },
      {
        id: 'bt_lo_cadence',
        classId: 'barde-tisseur',
        branchId: 'bt_langue_dor',
        name: 'Cadence de Gwerz',
        kind: 'posture_upgrade',
        tier: 2,
        row: 1,
        col: 0,
        minLevel: 4,
        cost: 1,
        requires: ['bt_lo_replique'],
        postureTarget: 'cadence_gwerz',
        description:
          'Améliore la posture Cadence de Gwerz : +6% dégâts critiques, +30 ms d’Esquive et fluidifie les chaînes à coût réduit en PA.',
        effects: {
          critDamageBonus: 0.06,
          dodgeBonusSec: 0.03,
          postureUpgradeIds: ['cadence_gwerz_chain'],
          passiveIds: ['bt_posture_cadence_chain'],
        },
      },
      {
        id: 'bt_lo_chronique',
        classId: 'barde-tisseur',
        branchId: 'bt_langue_dor',
        name: 'Chroniqueur de Taverne',
        kind: 'passive',
        tier: 2,
        row: 1,
        col: 2,
        minLevel: 6,
        cost: 1,
        requires: ['bt_lo_replique'],
        description:
          'Tes récits valent de l’or : +10% XP gagnée, +10% Écus et +2 en Joute Verbale.',
        effects: {
          xpGainBonusPct: 10,
          ecusGainBonusPct: 10,
          joustVerveBonus: 2,
          passiveIds: ['bt_rumor_broker'],
        },
      },
      {
        id: 'bt_lo_panache_k10',
        classId: 'barde-tisseur',
        branchId: 'bt_langue_dor',
        name: 'Trait de Panache',
        kind: 'active_skill',
        tier: 3,
        row: 2,
        col: 1,
        minLevel: 10,
        keystoneTier: 10,
        cost: 2,
        requires: ['bt_lo_cadence'],
        description:
          'Palier 10 · Débloque Trait de Panache (Tempête, 1 PA) ; +3 Verve, +3 en Joute Verbale et -6% chez les marchands.',
        activeSkill: {
          id: 'trait_panache',
          name: 'Trait de Panache',
          domain: 'tempete',
          apCost: 1,
          summary:
            'Provocation fulgurante qui déstabilise la cible, prépare un coup critique et rend +2 PA au tour suivant.',
        },
        effects: {
          attributes: { verve: 3 },
          joustVerveBonus: 3,
          shopDiscountPct: 6,
          passiveIds: ['bt_tactical_panache'],
          unlockedActiveSkillIds: ['trait_panache'],
        },
      },
      {
        id: 'bt_lo_esquive',
        classId: 'barde-tisseur',
        branchId: 'bt_langue_dor',
        name: 'Pirouette du Conteur',
        kind: 'passive',
        tier: 4,
        row: 3,
        col: 0,
        minLevel: 15,
        cost: 1,
        requires: ['bt_lo_panache_k10'],
        description:
          'Esquive avec panache et réplique dans le même souffle : +3 Vivacité, +40 ms d’Esquive et +10% dégâts critiques.',
        effects: {
          attributes: { vivacite: 3 },
          dodgeBonusSec: 0.04,
          critDamageBonus: 0.1,
          passiveIds: ['bt_eloquent_tempo'],
        },
      },
      {
        id: 'bt_lo_diplomate_k20',
        classId: 'barde-tisseur',
        branchId: 'bt_langue_dor',
        name: 'Prince des Grandes Gueules',
        kind: 'keystone',
        tier: 4,
        row: 3,
        col: 2,
        minLevel: 20,
        keystoneTier: 20,
        cost: 2,
        requires: ['bt_lo_panache_k10', 'bt_lo_chronique'],
        description:
          'Palier 20 · +4 Verve, +5 en Joute Verbale, -10% chez les marchands et +15% Écus ; le Panache démarre chargé en duel.',
        effects: {
          attributes: { verve: 4 },
          joustVerveBonus: 5,
          shopDiscountPct: 10,
          ecusGainBonusPct: 15,
          passiveIds: ['bt_master_joust'],
        },
      },
      {
        id: 'bt_lo_verbe_k30',
        classId: 'barde-tisseur',
        branchId: 'bt_langue_dor',
        name: 'Verbe Souverain de Bretagne',
        kind: 'keystone',
        tier: 5,
        row: 4,
        col: 1,
        minLevel: 30,
        keystoneTier: 30,
        cost: 3,
        requires: ['bt_lo_esquive', 'bt_lo_diplomate_k20'],
        description:
          'Palier 30 · +10% dégâts d’attaque, +14% dégâts critiques, +5 Verve, +5 en Joute Verbale et +12% XP.',
        effects: {
          attributes: { verve: 5 },
          atkMultiplierBonus: 0.1,
          critDamageBonus: 0.14,
          joustVerveBonus: 5,
          xpGainBonusPct: 12,
          passiveIds: ['bt_apex_silvertongue'],
        },
      },
    ],
  },
];

// ============================================================================
// 4. OMBRIER DU YEUN : Faucille / Tourbière / Passeur d'Âmes
// ============================================================================

const OMBRIER_YEUN_BRANCHES: readonly TalentBranchDef[] = [
  {
    id: 'oy_faucille',
    classId: 'ombrier-yeun',
    name: 'Faucille',
    subtitle: 'Marques · Exécution · Critiques',
    accentColor: '#5ef7be',
    focusDomain: 'voile',
    postureId: 'faucheur_brume',
    description:
      'Art létal de la serpe rituelle : grave la Marque de l’Annwn et fait détoner les cibles d’un seul revers critique.',
    nodes: [
      {
        id: 'oy_fau_serpe',
        classId: 'ombrier-yeun',
        branchId: 'oy_faucille',
        name: 'Serpe Aiguisée',
        kind: 'passive',
        tier: 1,
        row: 0,
        col: 1,
        minLevel: 1,
        cost: 1,
        requires: [],
        description:
          'Tranchant consacré au bord du Youdig : +2 Vivacité, +8% dégâts critiques et +6% d’affinité Voile.',
        effects: {
          attributes: { vivacite: 2 },
          critDamageBonus: 0.08,
          domainAffinities: { voile: 0.06 },
        },
      },
      {
        id: 'oy_fau_faucheur',
        classId: 'ombrier-yeun',
        branchId: 'oy_faucille',
        name: 'Faucheur de Brume',
        kind: 'posture_upgrade',
        tier: 2,
        row: 1,
        col: 0,
        minLevel: 4,
        cost: 1,
        requires: ['oy_fau_serpe'],
        postureTarget: 'faucheur_brume',
        description:
          'Améliore la posture Faucheur de Brume : +8% dégâts critiques, +5 Attaque et amplifie la détonation des Marques.',
        effects: {
          atkBonus: 5,
          critDamageBonus: 0.08,
          postureUpgradeIds: ['faucheur_brume_marque'],
          passiveIds: ['oy_posture_faucheur_mark'],
        },
      },
      {
        id: 'oy_fau_saignee',
        classId: 'ombrier-yeun',
        branchId: 'oy_faucille',
        name: 'Saignée du Seuil',
        kind: 'passive',
        tier: 2,
        row: 1,
        col: 2,
        minLevel: 6,
        cost: 1,
        requires: ['oy_fau_serpe'],
        description:
          'Récolte la vitalité sur les âmes marquées : +2 Trempe, +8 Brisure et +8% d’affinité Voile.',
        effects: {
          attributes: { trempe: 2 },
          breakBonus: 8,
          domainAffinities: { voile: 0.08 },
          passiveIds: ['oy_mark_siphon'],
        },
      },
      {
        id: 'oy_fau_faux_k10',
        classId: 'ombrier-yeun',
        branchId: 'oy_faucille',
        name: 'Faux du Seuil',
        kind: 'active_skill',
        tier: 3,
        row: 2,
        col: 1,
        minLevel: 10,
        keystoneTier: 10,
        cost: 2,
        requires: ['oy_fau_faucheur'],
        description:
          'Palier 10 · Débloque Faux du Seuil (Voile, 2 PA) ; +12% dégâts critiques et +12% d’affinité Voile.',
        activeSkill: {
          id: 'faux_seuil',
          name: 'Faux du Seuil',
          domain: 'voile',
          apCost: 2,
          summary:
            'Exécution spectrale qui fait détoner Marque de l’Annwn et inflige un bonus massif aux ennemis blessés.',
        },
        effects: {
          critDamageBonus: 0.12,
          domainAffinities: { voile: 0.12 },
          passiveIds: ['oy_execute_detonation'],
          unlockedActiveSkillIds: ['faux_seuil'],
        },
      },
      {
        id: 'oy_fau_ombre',
        classId: 'ombrier-yeun',
        branchId: 'oy_faucille',
        name: 'Foulée d’Ombre',
        kind: 'passive',
        tier: 4,
        row: 3,
        col: 0,
        minLevel: 15,
        cost: 1,
        requires: ['oy_fau_faux_k10'],
        description:
          'Glisse derrière la garde spectrale : +8% dégâts d’attaque, +3 Vivacité et +30 ms d’Esquive.',
        effects: {
          attributes: { vivacite: 3 },
          atkMultiplierBonus: 0.08,
          dodgeBonusSec: 0.03,
          passiveIds: ['oy_crit_mark_refresh'],
        },
      },
      {
        id: 'oy_fau_ankou_k20',
        classId: 'ombrier-yeun',
        branchId: 'oy_faucille',
        name: 'Coup de l’Ankou',
        kind: 'keystone',
        tier: 4,
        row: 3,
        col: 2,
        minLevel: 20,
        keystoneTier: 20,
        cost: 2,
        requires: ['oy_fau_faux_k10', 'oy_fau_saignee'],
        description:
          'Palier 20 · +12 Attaque, +16% dégâts critiques et +12 Brisure ; achever un ennemi marqué régénère des PV.',
        effects: {
          atkBonus: 12,
          critDamageBonus: 0.16,
          breakBonus: 12,
          passiveIds: ['oy_ankou_reap'],
        },
      },
      {
        id: 'oy_fau_moisson_k30',
        classId: 'ombrier-yeun',
        branchId: 'oy_faucille',
        name: 'Faucheur Souverain de l’Annwn',
        kind: 'keystone',
        tier: 5,
        row: 4,
        col: 1,
        minLevel: 30,
        keystoneTier: 30,
        cost: 3,
        requires: ['oy_fau_ombre', 'oy_fau_ankou_k20'],
        description:
          'Palier 30 · +14% dégâts d’attaque, +22% dégâts critiques, +18% Voile et +4 Vivacité ; Marque de l’Annwn se propage à la mort de la cible.',
        effects: {
          attributes: { vivacite: 4 },
          atkMultiplierBonus: 0.14,
          critDamageBonus: 0.22,
          domainAffinities: { voile: 0.18 },
          passiveIds: ['oy_apex_reaper'],
        },
      },
    ],
  },
  {
    id: 'oy_tourbiere',
    classId: 'ombrier-yeun',
    name: 'Tourbière',
    subtitle: 'Froid · Poison · Contrôle',
    accentColor: '#34d399',
    focusDomain: 'ecume',
    postureId: 'pas_marais',
    description:
      'Magie froide des sphaignes et des ronces : entrave les spectres, laisse des leurres sur esquive et épuise les ennemis.',
    nodes: [
      {
        id: 'oy_tou_ronce',
        classId: 'ombrier-yeun',
        branchId: 'oy_tourbiere',
        name: 'Ronces Noires',
        kind: 'passive',
        tier: 1,
        row: 0,
        col: 1,
        minLevel: 1,
        cost: 1,
        requires: [],
        description:
          'Sève froide des marais d’Ellez : +2 Vigueur, +15 PV max et +8% d’affinité Écume.',
        effects: {
          attributes: { vigueur: 2 },
          maxHpBonus: 15,
          domainAffinities: { ecume: 0.08 },
        },
      },
      {
        id: 'oy_tou_pas',
        classId: 'ombrier-yeun',
        branchId: 'oy_tourbiere',
        name: 'Pas du Marais',
        kind: 'posture_upgrade',
        tier: 2,
        row: 1,
        col: 0,
        minLevel: 4,
        cost: 1,
        requires: ['oy_tou_ronce'],
        postureTarget: 'pas_marais',
        description:
          'Améliore la posture Pas du Marais : +40 ms d’Esquive, +2 Défense et laisse un leurre venimeux sur esquive parfaite.',
        effects: {
          dodgeBonusSec: 0.04,
          defenseBonus: 2,
          postureUpgradeIds: ['pas_marais_leurre'],
          passiveIds: ['oy_posture_marais_decoy'],
        },
      },
      {
        id: 'oy_tou_herbier',
        classId: 'ombrier-yeun',
        branchId: 'oy_tourbiere',
        name: 'Alchimie des Tourbières',
        kind: 'passive',
        tier: 2,
        row: 1,
        col: 2,
        minLevel: 6,
        cost: 1,
        requires: ['oy_tou_ronce'],
        description:
          'Valorise les plantes rares des landes : +2 Arcane, +20 PV max et +8% Écus sur les récoltes et contrats.',
        effects: {
          attributes: { arcane: 2 },
          maxHpBonus: 20,
          ecusGainBonusPct: 8,
          passiveIds: ['oy_bog_alchemy'],
        },
      },
      {
        id: 'oy_tou_miasme_k10',
        classId: 'ombrier-yeun',
        branchId: 'oy_tourbiere',
        name: 'Miasme du Youdig',
        kind: 'active_skill',
        tier: 3,
        row: 2,
        col: 1,
        minLevel: 10,
        keystoneTier: 10,
        cost: 2,
        requires: ['oy_tou_pas'],
        description:
          'Palier 10 · Débloque Miasme du Youdig (Écume, 2 PA) ; +14% Écume et +30 ms d’Esquive.',
        activeSkill: {
          id: 'miasme_youdig',
          name: 'Miasme du Youdig',
          domain: 'ecume',
          apCost: 2,
          summary:
            'Nappe glacée sur tous les ennemis qui applique Trempé, empoisonne sur la durée et ralentit leur tempo.',
        },
        effects: {
          dodgeBonusSec: 0.03,
          domainAffinities: { ecume: 0.14 },
          passiveIds: ['oy_mire_control'],
          unlockedActiveSkillIds: ['miasme_youdig'],
        },
      },
      {
        id: 'oy_tou_givre',
        classId: 'ombrier-yeun',
        branchId: 'oy_tourbiere',
        name: 'Givre des Sphaignes',
        kind: 'passive',
        tier: 4,
        row: 3,
        col: 0,
        minLevel: 15,
        cost: 1,
        requires: ['oy_tou_miasme_k10'],
        description:
          'Fige les racines sous les pas adverses : +3 Défense, +10 Brisure et +10% d’affinité Granit.',
        effects: {
          defenseBonus: 3,
          breakBonus: 10,
          domainAffinities: { granit: 0.1 },
          passiveIds: ['oy_cold_bind'],
        },
      },
      {
        id: 'oy_tou_marecage_k20',
        classId: 'ombrier-yeun',
        branchId: 'oy_tourbiere',
        name: 'Cœur de Tourbe',
        kind: 'keystone',
        tier: 4,
        row: 3,
        col: 2,
        minLevel: 20,
        keystoneTier: 20,
        cost: 2,
        requires: ['oy_tou_miasme_k10', 'oy_tou_herbier'],
        description:
          'Palier 20 · +10% PV max, +4 Défense, +40 ms d’Esquive et +14% Écume ; immunité renforcée au Froid du Marais.',
        effects: {
          maxHpPct: 0.1,
          defenseBonus: 4,
          dodgeBonusSec: 0.04,
          domainAffinities: { ecume: 0.14 },
          passiveIds: ['oy_bog_immunity'],
        },
      },
      {
        id: 'oy_tou_youdig_k30',
        classId: 'ombrier-yeun',
        branchId: 'oy_tourbiere',
        name: 'Seigneur du Yeun Elez',
        kind: 'keystone',
        tier: 5,
        row: 4,
        col: 1,
        minLevel: 30,
        keystoneTier: 30,
        cost: 3,
        requires: ['oy_tou_givre', 'oy_tou_marecage_k20'],
        description:
          'Palier 30 · +12% PV max, +10% dégâts d’attaque, +18% Écume, +12% Voile et +50 ms d’Esquive.',
        effects: {
          maxHpPct: 0.12,
          atkMultiplierBonus: 0.1,
          dodgeBonusSec: 0.05,
          domainAffinities: { ecume: 0.18, voile: 0.12 },
          passiveIds: ['oy_apex_boglord'],
        },
      },
    ],
  },
  {
    id: 'oy_passeur_ames',
    classId: 'ombrier-yeun',
    name: 'Passeur d’Âmes',
    subtitle: 'Risque-Récompense · Voile · Secrets',
    accentColor: '#818cf8',
    focusDomain: 'voile',
    postureId: 'miroir_voile',
    description:
      'Marche sur le fil de l’Annwn : convertit la pression du Voile en burst runique et perce tous les secrets des landes.',
    nodes: [
      {
        id: 'oy_pa_lanterne',
        classId: 'ombrier-yeun',
        branchId: 'oy_passeur_ames',
        name: 'Lanterne Pâle',
        kind: 'passive',
        tier: 1,
        row: 0,
        col: 1,
        minLevel: 1,
        cost: 1,
        requires: [],
        description:
          'Voit au-delà de la brume d’Ys : +2 Arcane, +10% d’affinité Voile et +5% XP.',
        effects: {
          attributes: { arcane: 2 },
          domainAffinities: { voile: 0.1 },
          xpGainBonusPct: 5,
        },
      },
      {
        id: 'oy_pa_miroir',
        classId: 'ombrier-yeun',
        branchId: 'oy_passeur_ames',
        name: 'Miroir du Voile',
        kind: 'posture_upgrade',
        tier: 2,
        row: 1,
        col: 0,
        minLevel: 4,
        cost: 1,
        requires: ['oy_pa_lanterne'],
        postureTarget: 'miroir_voile',
        description:
          'Améliore la posture Miroir du Voile : +5 Attaque, +10% Voile et convertit la pression du Voile en puissance runique.',
        effects: {
          atkBonus: 5,
          domainAffinities: { voile: 0.1 },
          postureUpgradeIds: ['miroir_voile_burst'],
          passiveIds: ['oy_posture_miroir_veil_burst'],
        },
      },
      {
        id: 'oy_pa_secrets',
        classId: 'ombrier-yeun',
        branchId: 'oy_passeur_ames',
        name: 'Œil des Interstices',
        kind: 'passive',
        tier: 2,
        row: 1,
        col: 2,
        minLevel: 6,
        cost: 1,
        requires: ['oy_pa_lanterne'],
        description:
          'Devine les caches et les non-dits : +2 Verve, +2 en Joute Verbale, +10% Écus et +8% XP.',
        effects: {
          attributes: { verve: 2 },
          joustVerveBonus: 2,
          ecusGainBonusPct: 10,
          xpGainBonusPct: 8,
          passiveIds: ['oy_veil_secrets'],
        },
      },
      {
        id: 'oy_pa_miroir_k10',
        classId: 'ombrier-yeun',
        branchId: 'oy_passeur_ames',
        name: 'Miroir de l’Annwn',
        kind: 'active_skill',
        tier: 3,
        row: 2,
        col: 1,
        minLevel: 10,
        keystoneTier: 10,
        cost: 2,
        requires: ['oy_pa_miroir'],
        description:
          'Palier 10 · Débloque Miroir de l’Annwn (Voile, 3 PA) ; +15% Voile et +3 Arcane.',
        activeSkill: {
          id: 'miroir_annwn',
          name: 'Miroir de l’Annwn',
          domain: 'voile',
          apCost: 3,
          summary:
            'Canalise la pression du Voile et les PV manquants en déflagration runique qui traverse les défenses.',
        },
        effects: {
          attributes: { arcane: 3 },
          domainAffinities: { voile: 0.15 },
          passiveIds: ['oy_veil_risk_reward'],
          unlockedActiveSkillIds: ['miroir_annwn'],
        },
      },
      {
        id: 'oy_pa_foyer',
        classId: 'ombrier-yeun',
        branchId: 'oy_passeur_ames',
        name: 'Flamme Froide d’Ys',
        kind: 'passive',
        tier: 4,
        row: 3,
        col: 0,
        minLevel: 15,
        cost: 1,
        requires: ['oy_pa_miroir_k10'],
        description:
          'Marie le Voile et le Foyer en une Purification fulgurante : +8% dégâts d’attaque, +12% Foyer et +10% Voile.',
        effects: {
          atkMultiplierBonus: 0.08,
          domainAffinities: { foyer: 0.12, voile: 0.1 },
          passiveIds: ['oy_dual_flame'],
        },
      },
      {
        id: 'oy_pa_passeur_k20',
        classId: 'ombrier-yeun',
        branchId: 'oy_passeur_ames',
        name: 'Pacte du Passeur',
        kind: 'keystone',
        tier: 4,
        row: 3,
        col: 2,
        minLevel: 20,
        keystoneTier: 20,
        cost: 2,
        requires: ['oy_pa_miroir_k10', 'oy_pa_secrets'],
        description:
          'Palier 20 · +4 Arcane, +12% XP, +12% Écus, -6% chez les marchands et +12% Voile.',
        effects: {
          attributes: { arcane: 4 },
          xpGainBonusPct: 12,
          ecusGainBonusPct: 12,
          shopDiscountPct: 6,
          domainAffinities: { voile: 0.12 },
          passiveIds: ['oy_soul_pact'],
        },
      },
      {
        id: 'oy_pa_seuil_k30',
        classId: 'ombrier-yeun',
        branchId: 'oy_passeur_ames',
        name: 'Souverain des Deux Rives',
        kind: 'keystone',
        tier: 5,
        row: 4,
        col: 1,
        minLevel: 30,
        keystoneTier: 30,
        cost: 3,
        requires: ['oy_pa_foyer', 'oy_pa_passeur_k20'],
        description:
          'Palier 30 · +14% dégâts d’attaque, +22% Voile, +14% Foyer, +4 Arcane et +3 Verve ; maîtrises le Voile sans malus de panique.',
        effects: {
          attributes: { arcane: 4, verve: 3 },
          atkMultiplierBonus: 0.14,
          domainAffinities: { voile: 0.22, foyer: 0.14 },
          passiveIds: ['oy_apex_ferryman'],
        },
      },
    ],
  },
];

// ============================================================================
// REGISTRY & INDEXES
// ============================================================================

export const TALENT_TREES_BY_CLASS: Record<ClassId, readonly TalentBranchDef[]> = {
  'garde-menhir': GARDE_MENHIR_BRANCHES,
  'passeur-ecume': PASSEUR_ECUME_BRANCHES,
  'barde-tisseur': BARDE_TISSEUR_BRANCHES,
  'ombrier-yeun': OMBRIER_YEUN_BRANCHES,
};

export const ALL_TALENTS: readonly TalentNodeDef[] = Object.values(
  TALENT_TREES_BY_CLASS
).flatMap((branches) => branches.flatMap((branch) => branch.nodes));

const TALENT_BY_ID: ReadonlyMap<string, TalentNodeDef> = new Map(
  ALL_TALENTS.map((node) => [node.id, node])
);

export function getTalentBranchesForClass(
  classId: ClassId
): readonly TalentBranchDef[] {
  return TALENT_TREES_BY_CLASS[classId] ?? [];
}

export function getTalentsForClass(classId: ClassId): readonly TalentNodeDef[] {
  return getTalentBranchesForClass(classId).flatMap((b) => b.nodes);
}

export function getTalentById(talentId: string): TalentNodeDef | undefined {
  return TALENT_BY_ID.get(talentId);
}

// ============================================================================
// UNLOCK CHECKS, POINT ACCOUNTING & SANITIZATION
// ============================================================================

export type TalentUnlockFailureReason =
  | 'unknown_talent'
  | 'wrong_class'
  | 'already_unlocked'
  | 'level_too_low'
  | 'missing_prerequisites'
  | 'insufficient_points';

export interface CanUnlockTalentContext {
  classId: ClassId;
  level: number;
  unlockedTalentIds: ReadonlyArray<string>;
  availableTalentPoints: number;
}

export interface CanUnlockTalentResult {
  canUnlock: boolean;
  reason?: TalentUnlockFailureReason;
  requiredLevel?: number;
  requiredPoints?: number;
  missingRequires?: string[];
}

export function canUnlockTalent(
  talentId: string,
  context: CanUnlockTalentContext
): CanUnlockTalentResult {
  const talent = getTalentById(talentId);
  if (!talent) {
    return { canUnlock: false, reason: 'unknown_talent' };
  }
  if (talent.classId !== context.classId) {
    return { canUnlock: false, reason: 'wrong_class' };
  }
  if (context.unlockedTalentIds.includes(talent.id)) {
    return { canUnlock: false, reason: 'already_unlocked' };
  }
  const safeLevel = Number.isFinite(context.level) ? Math.floor(context.level) : 1;
  if (safeLevel < talent.minLevel) {
    return {
      canUnlock: false,
      reason: 'level_too_low',
      requiredLevel: talent.minLevel,
    };
  }
  const missingRequires = talent.requires.filter(
    (reqId) => !context.unlockedTalentIds.includes(reqId)
  );
  if (missingRequires.length > 0) {
    return {
      canUnlock: false,
      reason: 'missing_prerequisites',
      missingRequires,
    };
  }
  const safePoints = Number.isFinite(context.availableTalentPoints)
    ? Math.floor(context.availableTalentPoints)
    : 0;
  if (safePoints < talent.cost) {
    return {
      canUnlock: false,
      reason: 'insufficient_points',
      requiredPoints: talent.cost,
    };
  }
  return { canUnlock: true };
}

export function getSpentTalentPoints(
  unlockedTalentIds: ReadonlyArray<string>,
  classId?: ClassId
): number {
  const seen = new Set<string>();
  let total = 0;
  for (const id of unlockedTalentIds) {
    if (seen.has(id)) continue;
    const node = getTalentById(id);
    if (!node) continue;
    if (classId && node.classId !== classId) continue;
    seen.add(id);
    total += node.cost;
  }
  return total;
}

export function getAvailableTalentPoints(
  level: number,
  unlockedTalentIds: ReadonlyArray<string>,
  classId?: ClassId
): number {
  const safeLevel =
    Number.isFinite(level) && level >= 1
      ? Math.min(NG_PLUS_MAX_LEVEL, Math.floor(level))
      : 1;
  const earned = (safeLevel - 1) * TALENT_POINTS_PER_LEVEL;
  const spent = getSpentTalentPoints(unlockedTalentIds, classId);
  return Math.max(0, earned - spent);
}

/**
 * Filters and deduplicates a saved talent list to valid, class-matching talent IDs.
 */
export function sanitizeUnlockedTalents(
  raw: unknown,
  classId: ClassId
): string[] {
  if (!Array.isArray(raw)) return [];
  const valid: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string' || seen.has(entry)) continue;
    const node = getTalentById(entry);
    if (!node || node.classId !== classId) continue;
    seen.add(entry);
    valid.push(entry);
  }
  return valid;
}

// ============================================================================
// AGGREGATE EFFECTS COMPUTATION
// ============================================================================

export interface TalentAggregateEffects {
  attributes: HeroAttributes;
  maxHpBonus: number;
  maxHpPct: number;
  atkBonus: number;
  atkMultiplierBonus: number;
  breakBonus: number;
  defenseBonus: number;
  critDamageBonus: number;
  parryBonusSec: number;
  dodgeBonusSec: number;
  domainAffinities: Partial<Record<CombatDomainId, number>>;
  shopDiscountPct: number;
  joustVerveBonus: number;
  seaSpeedBonusPct: number;
  holdSlotBonus: number;
  ecusGainBonusPct: number;
  xpGainBonusPct: number;
  postureUpgradeIds: string[];
  passiveIds: string[];
  unlockedActiveSkills: string[];
  spentTalentPoints: number;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function computeTalentAggregateEffects(
  unlockedTalentIds: ReadonlyArray<string>,
  classId?: ClassId
): TalentAggregateEffects {
  const attributes = createEmptyAllocatedAttributes();
  let maxHpBonus = 0;
  let maxHpPct = 0;
  let atkBonus = 0;
  let atkMultiplierBonus = 0;
  let breakBonus = 0;
  let defenseBonus = 0;
  let critDamageBonus = 0;
  let parryBonusSec = 0;
  let dodgeBonusSec = 0;
  const domainAffinities: Partial<Record<CombatDomainId, number>> = {};
  let shopDiscountPct = 0;
  let joustVerveBonus = 0;
  let seaSpeedBonusPct = 0;
  let holdSlotBonus = 0;
  let ecusGainBonusPct = 0;
  let xpGainBonusPct = 0;
  const postureUpgradeSet = new Set<string>();
  const passiveSet = new Set<string>();
  const activeSkillSet = new Set<string>();
  const seenTalents = new Set<string>();
  let spentTalentPoints = 0;

  for (const id of unlockedTalentIds) {
    if (seenTalents.has(id)) continue;
    const node = getTalentById(id);
    if (!node) continue;
    if (classId && node.classId !== classId) continue;

    seenTalents.add(id);
    spentTalentPoints += node.cost;
    const eff = node.effects;

    if (eff.attributes) {
      for (const attrId of HERO_ATTRIBUTE_IDS) {
        const val = eff.attributes[attrId];
        if (typeof val === 'number' && Number.isFinite(val)) {
          attributes[attrId] += val;
        }
      }
    }
    if (eff.maxHpBonus) maxHpBonus += eff.maxHpBonus;
    if (eff.maxHpPct) maxHpPct += eff.maxHpPct;
    if (eff.atkBonus) atkBonus += eff.atkBonus;
    if (eff.atkMultiplierBonus) atkMultiplierBonus += eff.atkMultiplierBonus;
    if (eff.breakBonus) breakBonus += eff.breakBonus;
    if (eff.defenseBonus) defenseBonus += eff.defenseBonus;
    if (eff.critDamageBonus) critDamageBonus += eff.critDamageBonus;
    if (eff.parryBonusSec) parryBonusSec += eff.parryBonusSec;
    if (eff.dodgeBonusSec) dodgeBonusSec += eff.dodgeBonusSec;

    if (eff.domainAffinities) {
      for (const domainId of COMBAT_DOMAIN_IDS) {
        const delta = eff.domainAffinities[domainId];
        if (typeof delta === 'number' && Number.isFinite(delta) && delta !== 0) {
          domainAffinities[domainId] = round4(
            (domainAffinities[domainId] ?? 0) + delta
          );
        }
      }
    }

    if (eff.shopDiscountPct) shopDiscountPct += eff.shopDiscountPct;
    if (eff.joustVerveBonus) joustVerveBonus += eff.joustVerveBonus;
    if (eff.seaSpeedBonusPct) seaSpeedBonusPct += eff.seaSpeedBonusPct;
    if (eff.holdSlotBonus) holdSlotBonus += eff.holdSlotBonus;
    if (eff.ecusGainBonusPct) ecusGainBonusPct += eff.ecusGainBonusPct;
    if (eff.xpGainBonusPct) xpGainBonusPct += eff.xpGainBonusPct;

    if (eff.postureUpgradeIds) {
      for (const pid of eff.postureUpgradeIds) postureUpgradeSet.add(pid);
    }
    if (eff.passiveIds) {
      for (const pid of eff.passiveIds) passiveSet.add(pid);
    }
    if (eff.unlockedActiveSkillIds) {
      for (const sid of eff.unlockedActiveSkillIds) activeSkillSet.add(sid);
    }
    if (node.activeSkill) {
      activeSkillSet.add(node.activeSkill.id);
    }
  }

  return {
    attributes,
    maxHpBonus: Math.round(maxHpBonus),
    maxHpPct: round4(maxHpPct),
    atkBonus: Math.round(atkBonus),
    atkMultiplierBonus: round4(atkMultiplierBonus),
    breakBonus: Math.round(breakBonus),
    defenseBonus: Math.round(defenseBonus),
    critDamageBonus: round4(critDamageBonus),
    parryBonusSec: round4(parryBonusSec),
    dodgeBonusSec: round4(dodgeBonusSec),
    domainAffinities,
    shopDiscountPct: Math.round(shopDiscountPct),
    joustVerveBonus: Math.round(joustVerveBonus),
    seaSpeedBonusPct: Math.round(seaSpeedBonusPct),
    holdSlotBonus: Math.round(holdSlotBonus),
    ecusGainBonusPct: Math.round(ecusGainBonusPct),
    xpGainBonusPct: Math.round(xpGainBonusPct),
    postureUpgradeIds: [...postureUpgradeSet],
    passiveIds: [...passiveSet],
    unlockedActiveSkills: [...activeSkillSet],
    spentTalentPoints,
  };
}

// ============================================================================
// STRUCTURAL INTEGRITY VALIDATOR (CI / Tests)
// ============================================================================

export interface TalentTreeValidationResult {
  valid: boolean;
  errors: string[];
  stats: {
    classCount: number;
    branchCount: number;
    talentCount: number;
    activeSkillCount: number;
  };
}

export function validateTalentTrees(): TalentTreeValidationResult {
  const errors: string[] = [];
  const expectedClasses: readonly ClassId[] = [
    'garde-menhir',
    'passeur-ecume',
    'barde-tisseur',
    'ombrier-yeun',
  ];

  const seenBranchIds = new Set<string>();
  const seenTalentIds = new Set<string>();
  const seenActiveSkillIds = new Set<string>();
  const nodeMap = new Map<string, TalentNodeDef>();

  let branchCount = 0;
  let talentCount = 0;

  for (const classId of expectedClasses) {
    const branches = TALENT_TREES_BY_CLASS[classId];
    if (!branches) {
      errors.push(`Missing talent tree for class "${classId}".`);
      continue;
    }
    if (branches.length !== 3) {
      errors.push(
        `Class "${classId}" must have exactly 3 branches (found ${branches.length}).`
      );
    }

    for (const branch of branches) {
      branchCount++;
      if (branch.classId !== classId) {
        errors.push(
          `Branch "${branch.id}" has mismatched classId "${branch.classId}" (expected "${classId}").`
        );
      }
      if (seenBranchIds.has(branch.id)) {
        errors.push(`Duplicate branch id "${branch.id}".`);
      }
      seenBranchIds.add(branch.id);

      if (branch.nodes.length < 6 || branch.nodes.length > 7) {
        errors.push(
          `Branch "${branch.id}" must have 6-7 nodes (found ${branch.nodes.length}).`
        );
      }

      const milestoneLevels = new Set<number>();

      for (const node of branch.nodes) {
        talentCount++;
        if (seenTalentIds.has(node.id)) {
          errors.push(`Duplicate talent id "${node.id}".`);
        }
        seenTalentIds.add(node.id);
        nodeMap.set(node.id, node);

        if (node.classId !== classId) {
          errors.push(
            `Talent "${node.id}" has classId "${node.classId}" instead of "${classId}".`
          );
        }
        if (node.branchId !== branch.id) {
          errors.push(
            `Talent "${node.id}" has branchId "${node.branchId}" instead of "${branch.id}".`
          );
        }
        if (node.minLevel < 1 || node.minLevel > MAX_LEVEL) {
          errors.push(
            `Talent "${node.id}" has out-of-range minLevel ${node.minLevel}.`
          );
        }
        if (node.cost < 1) {
          errors.push(`Talent "${node.id}" has invalid cost ${node.cost}.`);
        }
        if (node.keystoneTier !== undefined) {
          if (node.minLevel !== node.keystoneTier) {
            errors.push(
              `Talent "${node.id}" keystoneTier ${node.keystoneTier} does not match minLevel ${node.minLevel}.`
            );
          }
          milestoneLevels.add(node.keystoneTier);
        }
        if (node.activeSkill) {
          if (seenActiveSkillIds.has(node.activeSkill.id)) {
            errors.push(
              `Duplicate active skill id "${node.activeSkill.id}" on talent "${node.id}".`
            );
          }
          seenActiveSkillIds.add(node.activeSkill.id);
          if (
            !node.effects.unlockedActiveSkillIds?.includes(node.activeSkill.id)
          ) {
            errors.push(
              `Talent "${node.id}" declares activeSkill "${node.activeSkill.id}" missing from effects.unlockedActiveSkillIds.`
            );
          }
        }
      }

      for (const expectedMilestone of [10, 20, 30] as const) {
        if (!milestoneLevels.has(expectedMilestone)) {
          errors.push(
            `Branch "${branch.id}" is missing Palier ${expectedMilestone} keystone.`
          );
        }
      }
    }
  }

  // Validate prerequisite integrity and level ordering
  for (const node of nodeMap.values()) {
    for (const reqId of node.requires) {
      const req = nodeMap.get(reqId);
      if (!req) {
        errors.push(
          `Talent "${node.id}" requires unknown talent "${reqId}".`
        );
        continue;
      }
      if (req.classId !== node.classId) {
        errors.push(
          `Talent "${node.id}" requires cross-class talent "${reqId}".`
        );
      }
      if (req.minLevel > node.minLevel) {
        errors.push(
          `Talent "${node.id}" (Lv ${node.minLevel}) requires higher-level talent "${reqId}" (Lv ${req.minLevel}).`
        );
      }
    }
  }

  // Cycle detection via 3-color DFS (0 = unvisited, 1 = visiting, 2 = visited)
  const color = new Map<string, 0 | 1 | 2>();
  const visit = (id: string, stack: string[]): void => {
    const state = color.get(id) ?? 0;
    if (state === 2) return;
    if (state === 1) {
      errors.push(`Cycle detected in talent tree: ${[...stack, id].join(' -> ')}`);
      return;
    }
    color.set(id, 1);
    const node = nodeMap.get(id);
    if (node) {
      for (const reqId of node.requires) {
        if (nodeMap.has(reqId)) {
          visit(reqId, [...stack, id]);
        }
      }
    }
    color.set(id, 2);
  };

  for (const id of nodeMap.keys()) {
    if ((color.get(id) ?? 0) === 0) {
      visit(id, []);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    stats: {
      classCount: expectedClasses.length,
      branchCount,
      talentCount,
      activeSkillCount: seenActiveSkillIds.size,
    },
  };
}
