import { BOUNTIES_CATALOG, type BountyId } from './bounties';
import type { ClassId } from './classes';
import type { RelicId } from './relics';
import {
  type AnchorId,
  type NpcId,
  ZONES,
  type ZoneId,
  getAnchor,
} from './worldContract';

// ============================================================================
// PENN-AR-BED — DATA-DRIVEN QUEST ENGINE & FACTION REPUTATION (Phase 2.3)
// 100% pure TypeScript — zero Zustand, Three.js, DOM, or audio dependencies.
// ============================================================================

export type QuestCategory = 'main' | 'class' | 'faction' | 'side' | 'bounty';

export type QuestStatus = 'locked' | 'available' | 'active' | 'completed' | 'failed';

export type FactionId = 'veilleurs' | 'ligue_iroise' | 'abbaye' | 'cercle_pierres';

export type FactionReputationTier =
  | 'hostile'
  | 'mefiante'
  | 'neutre'
  | 'alliee'
  | 'reveree';

export type FactionReputationState = Record<FactionId, number>;

export type CardinalDirectionFr = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SO' | 'O' | 'NO';

export interface FactionDef {
  id: FactionId;
  name: string;
  shortName: string;
  motto: string;
  leaders: string;
  headquarters: string;
  philosophy: string;
  description: string;
  accentColor: string;
  keyNpcIds: ReadonlyArray<NpcId>;
}

export interface QuestObjectiveMarker {
  label: string;
  zoneId: ZoneId;
  x: number;
  z: number;
  anchorId?: AnchorId;
  kind: 'quest' | 'pier' | 'inn' | 'lighthouse';
  questId?: string;
  stepId?: string;
  /** True when the objective itself resides in the player's current zone. */
  inCurrentZone?: boolean;
  /** Destination zone when the marker guides the player to a zone exit / sea lane. */
  destinationZoneId?: ZoneId;
}

export interface QuestStepDef {
  id: string;
  title: string;
  description: string;
  targetCount?: number;
  targetZoneId?: ZoneId;
  targetAnchorId?: AnchorId;
  targetCoord?: { x: number; z: number };
  markerKind?: QuestObjectiveMarker['kind'];
  optional?: boolean;
}

export interface QuestRewardDef {
  xp: number;
  ecus: number;
  essenceYs?: number;
  items?: string[];
  equipmentIds?: string[];
  relicId?: RelicId;
  reputation?: Partial<Record<FactionId, number>>;
  unlocksZoneId?: ZoneId;
  unlocksQuestIds?: string[];
}

export interface QuestDef {
  id: string;
  title: string;
  subtitle: string;
  summary: string;
  category: QuestCategory;
  act: 1 | 2 | 3 | 4 | 5;
  recommendedLevel: number;
  giverNpcId?: NpcId;
  factionId?: FactionId;
  classId?: ClassId;
  bountyId?: BountyId;
  zoneId: ZoneId;
  playableInSlice: boolean;
  prerequisiteQuestIds?: ReadonlyArray<string>;
  autoStart?: boolean;
  initialStatus?: Exclude<QuestStatus, 'completed' | 'failed'>;
  steps: ReadonlyArray<QuestStepDef>;
  rewards: QuestRewardDef;
}

export interface QuestRuntimeEntry {
  questId: string;
  status: QuestStatus;
  currentStepIndex: number;
  stepProgress: Record<string, number>;
  startedAt?: number;
  completedAt?: number;
  failedAt?: number;
}

export type QuestMap = Record<string, QuestRuntimeEntry>;

export interface QuestWithRuntime {
  def: QuestDef;
  runtime: QuestRuntimeEntry;
}

export interface CompassBearing {
  /** Bearing clockwise from North (-Z) in degrees: 0 = N, 90 = E, 180 = S, 270 = O. */
  angleDeg: number;
  /** Bearing clockwise from North (-Z) in radians: [0, 2*PI). */
  angleRad: number;
  /** Horizontal Euclidean distance in meters. */
  distance: number;
  /** French 8-wind cardinal label. */
  cardinal: CardinalDirectionFr;
  /** True when within immediate arrival radius (< 3 m). */
  arrived: boolean;
}

// ============================================================================
// FACTIONS & REPUTATION
// ============================================================================

export const FACTION_REPUTATION_MIN = -100;
export const FACTION_REPUTATION_MAX = 100;

export const FACTION_IDS: ReadonlyArray<FactionId> = [
  'veilleurs',
  'ligue_iroise',
  'abbaye',
  'cercle_pierres',
];

export const FACTION_TIER_THRESHOLDS: Readonly<Record<FactionReputationTier, number>> = {
  hostile: -100,
  mefiante: -49,
  neutre: -14,
  alliee: 25,
  reveree: 65,
};

export const FACTION_TIER_LABELS_FR: Readonly<Record<FactionReputationTier, string>> = {
  hostile: 'Hostile',
  mefiante: 'Méfiante',
  neutre: 'Neutre',
  alliee: 'Alliée',
  reveree: 'Révérée',
};

export const QUEST_CATEGORY_LABELS_FR: Readonly<Record<QuestCategory, string>> = {
  main: 'Quête Principale',
  class: 'Quête de Classe',
  faction: 'Factions',
  side: 'Missions Annexes',
  bounty: 'Contrats & Sceaux',
};

export const FACTIONS_CATALOG: Record<FactionId, FactionDef> = {
  veilleurs: {
    id: 'veilleurs',
    name: 'Les Veilleurs de Crozon',
    shortName: 'Veilleurs',
    motto: '« Tenir le feu, sceller la passe. »',
    leaders: 'Yann le Veilleur, Katell la Guérisseuse & Gwenola du Fanal',
    headquarters: 'Havre de Ker-Ys & Îlot de la Chapelle',
    philosophy: 'Sceller à jamais les passes englouties d’Ys pour protéger les vivants.',
    description:
      "Marins, guetteurs de phares et anciens gardiens des amers de la presqu'île. Ils entretiennent les fanaux face au suroît et s'opposent à quiconque réveille la houle d'Ys par cupidité.",
    accentColor: '#56d4c8',
    keyNpcIds: ['yann', 'katell', 'gwenola', 'nolwenn'],
  },
  ligue_iroise: {
    id: 'ligue_iroise',
    name: "La Ligue d'Iroise",
    shortName: "Ligue d'Iroise",
    motto: '« Ni duc, ni mitre, ni marée qui commande. »',
    leaders: 'Soazig la Contrebandière, Malo le Naufrageur & les capitaines de Molène',
    headquarters: 'Jetée de Ker-Ys, Cale de Pen-Hir & Archipel de Molène',
    philosophy: "Piller l'or et le bronze d'Ys et briser les monopoles seigneuriaux et cléricaux.",
    description:
      "Confrérie pragmatique de corsaires, pilleurs d'épaves et contrebandiers qui sillonnent les raz de l'Iroise. Impitoyables en affaires, mais les plus sûrs guides dès qu'il s'agit de braver le brouillard.",
    accentColor: '#d99a4e',
    keyNpcIds: ['soazig', 'malo'],
  },
  abbaye: {
    id: 'abbaye',
    name: "L'Abbaye de Landévennec & le Clergé",
    shortName: 'Abbaye',
    motto: "« Par le bronze et la foi, que l'abîme se taise. »",
    leaders: "Frère Ronan de Brasparts & l'Abbé de Landévennec",
    headquarters: 'Abbaye de Landévennec & Mont Saint-Michel de Brasparts',
    philosophy: "Purifier et consacrer les sceaux par la cloche d'airain, quitte à briser les cultes païens.",
    description:
      "Héritiers de Saint Guénolé, dépositaires des chroniques scellées sur Gradlon et Dahut. Leurs lettres circulent jusqu'à l'Ancre d'Ys pour recenser les reliques et surveiller les pierres levées.",
    accentColor: '#e2c56b',
    keyNpcIds: ['ronan'],
  },
  cercle_pierres: {
    id: 'cercle_pierres',
    name: 'Le Cercle des Pierres',
    shortName: 'Cercle des Pierres',
    motto: '« La pierre écoute avant de rompre. »',
    leaders: "Anciens des Monts d'Arrée, druides du seuil et bardes secrets",
    headquarters: 'Alignements de Crozon, Chaos de Huelgoat & Monts d’Arrée',
    philosophy: "Rétablir un Pacte d'Apaisement entre le monde des vivants et l'Annwn.",
    description:
      "Cercle discret de conteurs, herboristes et gardiens mégalithiques qui lisent l'ogham et la marée. Ils soutiennent que le Voile répond à une blessure ancienne qu'aucun fer seul ne guérira.",
    accentColor: '#76d69f',
    keyNpcIds: ['katell', 'loic'],
  },
};

export function clampFactionScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(FACTION_REPUTATION_MIN, Math.min(FACTION_REPUTATION_MAX, Math.round(score)));
}

export function getFactionTier(score: number): FactionReputationTier {
  const safe = clampFactionScore(score);
  if (safe <= -50) return 'hostile';
  if (safe <= -15) return 'mefiante';
  if (safe < 25) return 'neutre';
  if (safe < 65) return 'alliee';
  return 'reveree';
}

export function createInitialFactionReputation(): FactionReputationState {
  return {
    veilleurs: 0,
    ligue_iroise: 0,
    abbaye: 0,
    cercle_pierres: 0,
  };
}

export function adjustFactionReputation(
  current: FactionReputationState,
  deltas: Partial<Record<FactionId, number>>
): FactionReputationState {
  let changed = false;
  const next: FactionReputationState = { ...current };
  for (const factionId of FACTION_IDS) {
    const delta = deltas[factionId];
    if (typeof delta === 'number' && Number.isFinite(delta) && delta !== 0) {
      const updated = clampFactionScore((current[factionId] ?? 0) + delta);
      if (updated !== next[factionId]) {
        next[factionId] = updated;
        changed = true;
      }
    }
  }
  return changed ? next : current;
}

export function sanitizeFactionReputation(raw: unknown): FactionReputationState {
  const out = createInitialFactionReputation();
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  for (const id of FACTION_IDS) {
    const v = obj[id];
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[id] = clampFactionScore(v);
    }
  }
  return out;
}

// ============================================================================
// QUEST CATALOG — CROZON & PEN-HIR (ACT I) + POST-SLICE SEALS
// ============================================================================

const BOUNTY_PEN_HIR = BOUNTIES_CATALOG.bounty_pen_hir;
const BOUNTY_YEUN = BOUNTIES_CATALOG.bounty_yeun_elez;
const BOUNTY_ROCH = BOUNTIES_CATALOG.bounty_roch_ruz;
const QUEST_BRASPARTS = BOUNTIES_CATALOG.quest_brasparts;

export const QUEST_LIST: ReadonlyArray<QuestDef> = [
  // --------------------------------------------------------------------------
  // 1. QUÊTE PRINCIPALE — ACTE I : LA VEILLE DE CROZON
  // --------------------------------------------------------------------------
  {
    id: 'main_act1_veille_crozon',
    title: 'La Veille de Crozon',
    subtitle: 'Acte I · Le Premier Glas d’Ys',
    summary:
      "Alors que les cloches englouties de Ker-Ys résonnent à nouveau sous la rade de Crozon, remontez la piste des disparitions jusqu'au Grand Menhir, terrassez le Sonneur Englouti et brisez le Premier Sceau de l'Iroise à Pen-Hir.",
    category: 'main',
    act: 1,
    recommendedLevel: 1,
    giverNpcId: 'katell',
    factionId: 'veilleurs',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    autoStart: true,
    steps: [
      {
        id: 'step_havre_accueil',
        title: 'Consulter Katell au Havre de Ker-Ys',
        description:
          "Présentez-vous au foyer de Katell la Guérisseuse à Ker-Ys pour apprendre ce qui menace les pêcheurs de la rade.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'npc_katell',
        markerKind: 'inn',
      },
      {
        id: 'step_yann_chapelle',
        title: "Rallier Yann sur l'Îlot de la Chapelle",
        description:
          "Embarquez à la cale de Ker-Ys, traversez la rade en barque et obtenez les amers du chenal auprès de Yann le Veilleur.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'chapel_yann',
        markerKind: 'quest',
      },
      {
        id: 'step_steles_dolmen',
        title: 'Déchiffrer les stèles et franchir le Dolmen',
        description:
          "Relevez 2 stèles bretonnes de la rade puis brisez l'avant-garde spectrale qui garde l'Escarmouche du Dolmen.",
        targetCount: 2,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'skirmish_dolmen',
        markerKind: 'quest',
      },
      {
        id: 'step_rituel_menhir',
        title: 'Éveiller le Grand Menhir Runique',
        description:
          "Accordez les anneaux oghamiques du Grand Menhir au nord du promontoire pour contenir la faille cyan d'Ys.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'menhir_ritual',
        markerKind: 'quest',
      },
      {
        id: 'step_sonneur_englouti',
        title: "Vaincre le Sonneur Englouti d'Ys",
        description:
          "Terrassez le colosse d'airain qui sonne le premier glas devant le Menhir pour ouvrir la passe maritime vers Pen-Hir.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'boss_sonneur',
        markerKind: 'quest',
      },
      {
        id: 'step_pen_hir_sceau',
        title: "Briser le 1er Sceau à la Pointe de Pen-Hir",
        description:
          "Franchissez la passe de Pen-Hir, ralliez Nolwenn et Malo, puis terrassez les Gardiens du Sceau de l'Iroise face aux Tas de Pois.",
        targetCount: 1,
        targetZoneId: 'pen_hir',
        targetAnchorId: 'pen_hir_seal',
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 380,
      ecus: 250,
      essenceYs: 5,
      relicId: 'eclat_menhir',
      reputation: { veilleurs: 25 },
      unlocksZoneId: 'pen_hir',
      unlocksQuestIds: ['side_veilleurs_celebration'],
    },
  },

  // --------------------------------------------------------------------------
  // 2. LES 4 QUÊTES DE CLASSE (CHAPITRE 1 — GAME_DESIGN_BIBLE.md §4.3)
  // --------------------------------------------------------------------------
  {
    id: 'class_garde_menhir_ch1',
    title: "L'Ordre Brisé des Alignements",
    subtitle: 'Quête de Garde-Menhir · Chapitre I',
    summary:
      "Les anciens alignements de Crozon vibrent d'un timbre fêlé. Remontez la piste des tailleurs de runes disparus et confrontez le secret de la forge d'Erwan.",
    category: 'class',
    act: 1,
    recommendedLevel: 2,
    giverNpcId: 'erwan',
    classId: 'garde-menhir',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'gm_read_align',
        title: "Lire l'Inscription des Alignements",
        description:
          "Étudiez la stèle gravée sur le Promontoire du Menhir pour y relever la marque de l'Ordre brisé.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'stele_menhir_align',
        markerKind: 'quest',
      },
      {
        id: 'gm_shatter_cairn',
        title: 'Fendre le Cairn du Cap',
        description:
          "Brisez le Cairn Fendu du Cap par une Onde de Granit [R] afin d'exhumer l'ancien creuset d'airain.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'cairn_menhir',
        markerKind: 'quest',
      },
      {
        id: 'gm_report_erwan',
        title: "Confronter Erwan à la Forge de Ker-Ys",
        description:
          "Rapportez le sceau de pierre à Erwan le Marteleur pour forger l'héritage des Alignements.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'forge_anvil',
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 170,
      ecus: 120,
      essenceYs: 2,
      equipmentIds: ['wpn_gm_masse_alignements'],
      reputation: { veilleurs: 10, cercle_pierres: 10 },
    },
  },
  {
    id: 'class_passeur_ecume_ch1',
    title: 'Les Disparus de la Passe',
    subtitle: "Quête de Passeur d'Écume · Chapitre I",
    summary:
      "Votre ancien équipage s'est volatilisé dans un grain d'Iroise entre Ouessant et Crozon. Repêchez leurs traces autour de la Bouée-Cloche d'Ys.",
    category: 'class',
    act: 1,
    recommendedLevel: 2,
    giverNpcId: 'yann',
    classId: 'passeur-ecume',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'pe_salvage_buoy',
        title: 'Inspecter la Bouée du Caboteur',
        description:
          "Repêchez la caisse dérivante au sud du remous central pour y trouver le fanion de votre ancien cotre.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'salvage_cove_drift',
        markerKind: 'quest',
      },
      {
        id: 'pe_sea_guardian',
        title: "Faire taire la Bouée-Cloche d'Ys",
        description:
          "Affrontez l'escorte spectrale qui rôde autour de la Bouée-Cloche au nord de la rade.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'sea_guardian_buoy',
        markerKind: 'quest',
      },
      {
        id: 'pe_report_yann',
        title: 'Montrer le livre de bord à Yann',
        description:
          "Apportez les relevés mouillés de sel à Yann le Veilleur sur l'Îlot de la Chapelle pour tracer la route vers Ouessant.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'chapel_yann',
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 175,
      ecus: 130,
      essenceYs: 2,
      equipmentIds: ['wpn_pe_lame_suroit'],
      reputation: { veilleurs: 15, ligue_iroise: 5 },
    },
  },
  {
    id: 'class_barde_tisseur_ch1',
    title: 'Le Gwerz Interdit de Dahut',
    subtitle: 'Quête de Barde-Tisseur · Chapitre I',
    summary:
      "Trois strophes du Gwerz qui scella les écluses d'Ys dorment encore sur les pierres et dans la mémoire imbibée de Loïc. Reconstituez le premier couplet.",
    category: 'class',
    act: 1,
    recommendedLevel: 2,
    giverNpcId: 'loic',
    classId: 'barde-tisseur',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'bt_tavern_joust',
        title: "Soutirer les vers de Loïc à L'Ancre d'Ys",
        description:
          "Affrontez Loïc le Sonneur-Ivre en joute verbale à la taverne pour lui arracher le refrain oublié.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'tavern_door',
        markerKind: 'inn',
      },
      {
        id: 'bt_standing_stones',
        title: 'Accorder la Triade du Promontoire',
        description:
          "Faites chanter les trois pierres levées du promontoire dans l'ordre Écume → Lande → Menhir.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'secret_stones_crozon',
        markerKind: 'quest',
      },
      {
        id: 'bt_pen_hir_stele',
        title: 'Recueillir la strophe du Bornage de Pen-Hir',
        description:
          "Déchiffrez le Bornage de Pen-Hir face aux Tas de Pois pour clore le premier mouvement du Gwerz.",
        targetCount: 1,
        targetZoneId: 'pen_hir',
        targetAnchorId: 'stele_pen_hir_gale',
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 180,
      ecus: 120,
      essenceYs: 2,
      equipmentIds: ['wpn_bt_crosse_airain'],
      reputation: { cercle_pierres: 15 },
    },
  },
  {
    id: 'class_ombrier_yeun_ch1',
    title: 'La Dette du Seuil',
    subtitle: "Quête d'Ombrier du Yeun · Chapitre I",
    summary:
      "Le Passeur du Youdig exige que les brèches côtières soient refermées avant l'équinoxe. Traquez les caches où le Voile suinte jusqu'à Pen-Hir.",
    category: 'class',
    act: 1,
    recommendedLevel: 2,
    giverNpcId: 'gwenola',
    classId: 'ombrier-yeun',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'oy_dolmen_stele',
        title: 'Examiner la Table du Voile Salin',
        description:
          "Relevez les trois degrés du Voile (Crachin, Grain, Glas) gravés près du Dolmen.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'stele_dolmen_veil',
        markerKind: 'quest',
      },
      {
        id: 'oy_chapel_cache',
        title: 'Lever la Cache Spectrale de la Chapelle',
        description:
          "Utilisez votre Voile des Ronces [R] ou la lanterne pour exhumer l'offrande derrière la chapelle.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'spectral_cache_chapel',
        markerKind: 'quest',
      },
      {
        id: 'oy_pen_hir_cache',
        title: 'Purger la Cache Spectrale de la Vigie',
        description:
          "Révélez la réserve spectrale dissimulée sous les fougères de la Pointe de Pen-Hir.",
        targetCount: 1,
        targetZoneId: 'pen_hir',
        targetAnchorId: 'spectral_cache_pen_hir',
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 180,
      ecus: 120,
      essenceYs: 3,
      equipmentIds: ['wpn_oy_faucille_tourbe'],
      reputation: { cercle_pierres: 15, veilleurs: 5 },
    },
  },

  // --------------------------------------------------------------------------
  // 3. LES 4 QUÊTES DE FACTIONS (ACT I INTRODUCTION)
  // --------------------------------------------------------------------------
  {
    id: 'faction_veilleurs_fanal',
    title: 'Les Feux qui ne Dorment Jamais',
    subtitle: 'Veilleurs de Crozon · Réputation',
    summary:
      "Gwenola peine à maintenir le fanal de la Chapelle face aux embruns chargés de Voile. Procurez-lui du sel pur et brisez la Bouée-Cloche qui égare les barques.",
    category: 'faction',
    act: 1,
    recommendedLevel: 2,
    giverNpcId: 'gwenola',
    factionId: 'veilleurs',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'fv_talk_gwenola',
        title: 'Parler à Gwenola au Fanal',
        description:
          "Rejoignez la gardienne du feu sur l'Îlot de la Chapelle pour connaître l'état de la lentille.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'fanal_gwenola',
        markerKind: 'lighthouse',
      },
      {
        id: 'fv_harvest_salt',
        title: "Récolter du Sel d'Iroise",
        description:
          "Prélevez 3 cristaux de Sel d'Iroise sur les grèves de la Chapelle ou du Promontoire.",
        targetCount: 3,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'fg_chapel_salt',
        markerKind: 'quest',
      },
      {
        id: 'fv_clear_buoy',
        title: 'Détruire la garde de la Bouée-Cloche',
        description:
          "Neutralisez les spectres marins attirés par la Bouée-Cloche de la Vigie d'Ys au nord de la rade.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'sea_guardian_buoy',
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 185,
      ecus: 135,
      essenceYs: 2,
      items: ['huile_lanterne'],
      equipmentIds: ['acc_lentille_fanal'],
      reputation: { veilleurs: 30, ligue_iroise: -5 },
    },
  },
  {
    id: 'faction_ligue_contrebande',
    title: 'Cargaison sous Brume',
    subtitle: "Ligue d'Iroise · Réputation",
    summary:
      "Soazig la Contrebandière veut récupérer deux prises échouées avant les gardes-côtes et faire passer le manifeste jusqu'à Malo à Pen-Hir.",
    category: 'faction',
    act: 1,
    recommendedLevel: 3,
    giverNpcId: 'soazig',
    factionId: 'ligue_iroise',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'fl_talk_soazig',
        title: 'Conclure le marché avec Soazig',
        description:
          "Retrouvez Soazig sur la jetée de Ker-Ys pour obtenir la position des épaves de la Ligue.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'npc_soazig',
        markerKind: 'pier',
      },
      {
        id: 'fl_salvage_wrecks',
        title: 'Draguer les épaves de la Rade Est',
        description:
          "Récupérez les cargaisons de l'Épave d'Iroise et du Coffre du Banc de Brume.",
        targetCount: 2,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'wreck_iroise',
        markerKind: 'quest',
      },
      {
        id: 'fl_deliver_malo',
        title: 'Livrer le manifeste à Malo le Naufrageur',
        description:
          "Remettez les relevés de cargaison à Malo sur la cale de Pen-Hir pour sceller votre entente avec la Ligue.",
        targetCount: 1,
        targetZoneId: 'pen_hir',
        targetAnchorId: 'npc_malo',
        markerKind: 'pier',
      },
    ],
    rewards: {
      xp: 190,
      ecus: 195,
      essenceYs: 2,
      equipmentIds: ['acc_bourse_contrebandier'],
      reputation: { ligue_iroise: 30, abbaye: -10 },
    },
  },
  {
    id: 'faction_abbaye_registre',
    title: 'Le Registre de Saint Guénolé',
    subtitle: "Abbaye de Landévennec · Réputation",
    summary:
      "L'Ancre d'Ys abrite une lettre scellée de Frère Ronan demandant un relevé des stèles profanes de Crozon et la purification de la Pierre de la Lande.",
    category: 'faction',
    act: 1,
    recommendedLevel: 2,
    giverNpcId: 'gwenole',
    factionId: 'abbaye',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'fa_talk_gwenole',
        title: "Retirer la missive chez Gwenole",
        description:
          "Réclamez la lettre cachetée de l'Abbaye au comptoir de la Taverne de L'Ancre d'Ys.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'tavern_door',
        markerKind: 'inn',
      },
      {
        id: 'fa_read_steles',
        title: 'Recopier 2 stèles anciennes',
        description:
          "Relevez les inscriptions gravées sur la Borne du Quai et la Stèle de la Cloche Fendue.",
        targetCount: 2,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'stele_ker_ys_quay',
        markerKind: 'quest',
      },
      {
        id: 'fa_purify_moor',
        title: 'Consacrer la Pierre de la Lande',
        description:
          "Chassez les ombres du Voile qui souillent la Pierre de la Lande sur le Promontoire.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'ws_crozon_moor',
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 180,
      ecus: 145,
      essenceYs: 2,
      items: ['sel_iroise'],
      reputation: { abbaye: 30, cercle_pierres: -5 },
    },
  },
  {
    id: 'faction_cercle_pierres',
    title: "L'Accord des Pierres Levées",
    subtitle: 'Cercle des Pierres · Réputation',
    summary:
      "Katell connaît les vieux accords des Monts d'Arrée : apaisez la Triade du Promontoire et le Cairn de Pen-Hir pour gagner l'écoute du Cercle.",
    category: 'faction',
    act: 1,
    recommendedLevel: 3,
    giverNpcId: 'katell',
    factionId: 'cercle_pierres',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'fc_talk_katell',
        title: 'Écouter le vieux dicton de Katell',
        description:
          "Apprenez l'ordre traditionnel des glyphes mégalithiques auprès de Katell au foyer de Ker-Ys.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'npc_katell',
        markerKind: 'inn',
      },
      {
        id: 'fc_attune_triad',
        title: 'Harmoniser la Triade du Promontoire',
        description:
          "Réveillez dans le bon ordre les trois pierres résonantes dressées sur le Promontoire du Menhir.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'secret_stones_crozon',
        markerKind: 'quest',
      },
      {
        id: 'fc_pen_hir_cairn',
        title: 'Libérer le Cairn Écroulé de Pen-Hir',
        description:
          "Ouvrez le cairn de grès surplombant les Tas de Pois pour rendre son souffle au promontoire.",
        targetCount: 1,
        targetZoneId: 'pen_hir',
        targetAnchorId: 'cairn_pen_hir',
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 195,
      ecus: 130,
      essenceYs: 3,
      items: ['baume_tourbe'],
      equipmentIds: ['acc_broche_oghamique'],
      reputation: { cercle_pierres: 30, abbaye: -5 },
    },
  },

  // --------------------------------------------------------------------------
  // 4. SIDE MISSIONS — SOURCES JOUABLES DES RELIQUES CROZON/PEN-HIR & ÉCONOMIE
  // --------------------------------------------------------------------------
  {
    id: 'side_autel_sainte_marine',
    title: "L'Autel de Sainte-Marine",
    subtitle: 'Mission Annexe · Relique de la Chapelle',
    summary:
      "Un médaillon béni contre les naufrages d'Iroise repose encore derrière le mur d'ardoise de l'Îlot de la Chapelle. Révélez l'autel oublié à la flamme de votre lanterne.",
    category: 'side',
    act: 1,
    recommendedLevel: 1,
    giverNpcId: 'gwenola',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'sm_land_chapel',
        title: "Accoster à l'Îlot de la Chapelle",
        description: "Amenez votre barque au débarcadère de la Chapelle en ruine.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'pier_chapel',
        markerKind: 'pier',
      },
      {
        id: 'sm_reveal_altar',
        title: "Illuminer l'autel et la cache spectrale",
        description:
          "Révélez la Cache Spectrale de la Chapelle grâce à la lanterne ou au sort [R] pour recueillir le Médaillon de Sainte-Marine.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'spectral_cache_chapel',
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 125,
      ecus: 90,
      essenceYs: 1,
      relicId: 'medaillon_sainte_marine',
      reputation: { veilleurs: 10, abbaye: 10 },
    },
  },
  {
    id: 'side_tumulus_landes',
    title: 'Le Tumulus des Landes',
    subtitle: 'Mission Annexe · Relique du Promontoire',
    summary:
      "Au nord de la rade, la Pierre de la Lande et le Cairn Fendu dissimulent un ancien torc celtique de bronze doré capable de repousser le Froid du Marais.",
    category: 'side',
    act: 1,
    recommendedLevel: 2,
    giverNpcId: 'erwan',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'tt_purify_moor',
        title: 'Purifier la Pierre de la Lande',
        description:
          "Battez les ombres qui hantent la borne renversée sur le Promontoire du Menhir.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'ws_crozon_moor',
        markerKind: 'quest',
      },
      {
        id: 'tt_shatter_cairn',
        title: 'Ouvrir le Cairn Fendu du Cap',
        description:
          "Fendez les pierres du cairn avec [R] pour exhumer le Torc du Tumulus.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'cairn_menhir',
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 145,
      ecus: 105,
      essenceYs: 2,
      relicId: 'torc_tumulus',
      reputation: { cercle_pierres: 10 },
    },
  },
  {
    id: 'side_faille_dolmen',
    title: 'La Faille du Dolmen',
    subtitle: 'Mission Annexe · Relique de l’Annwn',
    summary:
      "Une larme de brume figée s'est cristallisée sous la table de granit du Dolmen. Purgez les gardes et relevez l'inscription saline pour la recueillir intacte.",
    category: 'side',
    act: 1,
    recommendedLevel: 2,
    giverNpcId: 'katell',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'gd_clear_skirmish',
        title: "Vaincre l'Escarmouche du Dolmen",
        description:
          "Terrassez le Garde-Cairn et le Hurleur du Voile qui défendent le dolmen fendu.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'skirmish_dolmen',
        markerKind: 'quest',
      },
      {
        id: 'gd_read_table',
        title: 'Sceller la Table du Voile Salin',
        description:
          "Lisez la stèle du Dolmen pour stabiliser la faille et obtenir la Goutte de l'Annwn.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'stele_dolmen_veil',
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 140,
      ecus: 95,
      essenceYs: 2,
      relicId: 'goutte_annwn',
      reputation: { cercle_pierres: 10 },
    },
  },
  {
    id: 'side_compas_yann',
    title: 'Les Amers de Yann le Veilleur',
    subtitle: 'Mission Annexe · Relique du Passeur',
    summary:
      "Yann ne cède son compas gravé qu'à un marin capable de lire la houle et de lui tenir tête sans trembler devant le souvenir de Tanguy.",
    category: 'side',
    act: 1,
    recommendedLevel: 2,
    giverNpcId: 'yann',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'cy_stele_bell',
        title: 'Lire la Stèle de la Cloche Fendue',
        description:
          "Découvrez l'histoire du frère disparu de Yann sur l'Îlot de la Chapelle.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'stele_chapel_bell',
        markerKind: 'quest',
      },
      {
        id: 'cy_win_yann',
        title: 'Convaincre Yann le Veilleur',
        description:
          "Remportez la joute verbale ou gagnez la confiance de Yann pour recevoir le Compas des Amers.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'chapel_yann',
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 135,
      ecus: 95,
      essenceYs: 1,
      relicId: 'compas_amers',
      reputation: { veilleurs: 15 },
    },
  },
  {
    id: 'side_verger_katell',
    title: "La Cuvée d'Automne de Katell",
    subtitle: 'Mission Annexe · Herboristerie & Écus',
    summary:
      "Les tonneaux de cidre et d'onguent baissent au foyer. Cueillez des pommes sauvages et de la bruyère fraîche autour du Havre pour toucher une belle bourse d'Écus.",
    category: 'side',
    act: 1,
    recommendedLevel: 1,
    giverNpcId: 'katell',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'vk_pick_apples',
        title: 'Cueillir des Pommes de Ker-Ys',
        description:
          "Récoltez 4 Pommes de Ker-Ys au verger du hameau ou près de la Venelle du Lavoir.",
        targetCount: 4,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'forage_apples_ker_ys',
        markerKind: 'quest',
      },
      {
        id: 'vk_pick_heather',
        title: 'Couper de la Bruyère de Crozon',
        description:
          "Cueillez 2 brins de Bruyère de Crozon sur le talus ouest du Havre.",
        targetCount: 2,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'forage_heather_ker_ys',
        markerKind: 'quest',
      },
      {
        id: 'vk_deliver_katell',
        title: 'Rapporter la cueillette à Katell',
        description: "Livrez les ingrédients au foyer de Katell pour encaisser votre prime.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'npc_katell',
        markerKind: 'inn',
      },
    ],
    rewards: {
      xp: 95,
      ecus: 85,
      items: ['cidre_ker_ys', 'cidre_ker_ys'],
      reputation: { veilleurs: 5 },
    },
  },
  {
    id: 'side_cale_corentin',
    title: 'Brai, Étoupe et Épaves',
    subtitle: 'Mission Annexe · Chantier Naval',
    summary:
      "Corentin manque de bois sec et de goudron pour calfeutrer les barques du Havre. Repêchez deux caisses dérivantes dans la rade et ramenez-les à la cale sèche.",
    category: 'side',
    act: 1,
    recommendedLevel: 2,
    giverNpcId: 'corentin',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    steps: [
      {
        id: 'cc_salvage_rade',
        title: 'Repêcher 2 épaves en rade',
        description:
          "Récupérez la Bouée du Caboteur et la Barrique de la Chapelle au cours d'une sortie en barque.",
        targetCount: 2,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'salvage_cove_drift',
        markerKind: 'quest',
      },
      {
        id: 'cc_report_corentin',
        title: 'Livrer la prise à Corentin',
        description:
          "Revenez à la cale sèche de Ker-Ys pour recevoir vos Écus et un ciré de caboteur.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'npc_corentin',
        markerKind: 'pier',
      },
    ],
    rewards: {
      xp: 120,
      ecus: 140,
      essenceYs: 1,
      equipmentIds: ['arm_manteau_cire'],
      reputation: { veilleurs: 10 },
    },
  },
  {
    id: 'side_epave_tas_pois',
    title: 'La Cale des Tas de Pois',
    subtitle: 'Mission Annexe · Pen-Hir & Écus',
    summary:
      "Malo le Naufrageur a repéré une carcasse bourrée d'huile et de cuivre entre les aiguilles des Tas de Pois, mais deux spectres d'écume gardent le chenal.",
    category: 'side',
    act: 1,
    recommendedLevel: 4,
    giverNpcId: 'malo',
    factionId: 'ligue_iroise',
    zoneId: 'pen_hir',
    playableInSlice: true,
    steps: [
      {
        id: 'etp_clear_ambush',
        title: "Survivre à l'Embuscade des Tas de Pois",
        description:
          "Brisez les spectres qui patrouillent en mer dans le chenal des Tas de Pois.",
        targetCount: 1,
        targetZoneId: 'pen_hir',
        targetAnchorId: 'pen_hir_sea_ambush',
        markerKind: 'quest',
      },
      {
        id: 'etp_salvage_abyss',
        title: "Draguer l'Épave des Abysses de Pen-Hir",
        description:
          "Pénétrez dans la Brume des Tas de Pois pour repêcher la cargaison engloutie.",
        targetCount: 1,
        targetZoneId: 'pen_hir',
        targetAnchorId: 'salvage_pen_hir_abyss',
        markerKind: 'quest',
      },
      {
        id: 'etp_return_malo',
        title: 'Partager le butin avec Malo',
        description: "Revenez à la cale de Pen-Hir pour négocier votre part en Écus.",
        targetCount: 1,
        targetZoneId: 'pen_hir',
        targetAnchorId: 'npc_malo',
        markerKind: 'pier',
      },
    ],
    rewards: {
      xp: 180,
      ecus: 220,
      essenceYs: 3,
      equipmentIds: ['acc_croc_congre_pen_hir'],
      reputation: { ligue_iroise: 15 },
    },
  },
  {
    id: 'side_vigie_nolwenn',
    title: 'Les Aiguilles de la Vigie',
    subtitle: 'Mission Annexe · Falaises de Pen-Hir',
    summary:
      "Nolwenn ne peut plus ravitailler le poste haut depuis qu'une sentinelle de grès bloque le sentier. Rouvrez la crête et relevez le Bornage de Pen-Hir.",
    category: 'side',
    act: 1,
    recommendedLevel: 4,
    giverNpcId: 'nolwenn',
    factionId: 'veilleurs',
    zoneId: 'pen_hir',
    playableInSlice: true,
    steps: [
      {
        id: 'vn_clear_path',
        title: 'Dégager le Sentier des Falaises',
        description:
          "Vainquez la Garde du Sentier des Falaises qui barre l'accès au haut du promontoire.",
        targetCount: 1,
        targetZoneId: 'pen_hir',
        targetAnchorId: 'pen_hir_wayside_1',
        markerKind: 'quest',
      },
      {
        id: 'vn_read_bornage',
        title: 'Relever le Bornage de Pen-Hir',
        description:
          "Examinez la borne des vents sur la crête face aux Tas de Pois.",
        targetCount: 1,
        targetZoneId: 'pen_hir',
        targetAnchorId: 'stele_pen_hir_gale',
        markerKind: 'quest',
      },
      {
        id: 'vn_report_nolwenn',
        title: 'Rendre compte à Nolwenn',
        description: "Retournez à la vigie de Pen-Hir pour toucher la prime des guetteurs.",
        targetCount: 1,
        targetZoneId: 'pen_hir',
        targetAnchorId: 'npc_nolwenn',
        markerKind: 'lighthouse',
      },
    ],
    rewards: {
      xp: 165,
      ecus: 160,
      essenceYs: 2,
      items: ['sel_iroise', 'huile_lanterne'],
      reputation: { veilleurs: 15 },
    },
  },
  {
    id: 'side_veilleurs_celebration',
    title: "La Tournée de L'Ancre d'Ys",
    subtitle: 'Mission Annexe · Épilogue de Crozon',
    summary:
      "Le Premier Sceau est rompu et tout Ker-Ys murmure votre nom. Retournez à la taverne de Gwenole pour lever le bol des Veilleurs et recueillir les rumeurs de la Mer d'Iroise.",
    category: 'side',
    act: 1,
    recommendedLevel: 5,
    giverNpcId: 'gwenole',
    zoneId: 'crozon_rade',
    playableInSlice: true,
    prerequisiteQuestIds: ['main_act1_veille_crozon'],
    initialStatus: 'locked',
    steps: [
      {
        id: 'vc_visit_tavern',
        title: "Célébrer la victoire à L'Ancre d'Ys",
        description:
          "Retrouvez Gwenole, Loïc et les marins du Havre pour entendre les pistes menant à Molène et Landévennec.",
        targetCount: 1,
        targetZoneId: 'crozon_rade',
        targetAnchorId: 'tavern_door',
        markerKind: 'inn',
      },
    ],
    rewards: {
      xp: 110,
      ecus: 150,
      items: ['cidre_ker_ys'],
      reputation: { veilleurs: 10, ligue_iroise: 5 },
    },
  },

  // --------------------------------------------------------------------------
  // 5. CONTRATS & SCEAUX — MAPPÉS SUR src/config/bounties.ts
  // --------------------------------------------------------------------------
  {
    id: BOUNTY_PEN_HIR.id,
    title: BOUNTY_PEN_HIR.title,
    subtitle: BOUNTY_PEN_HIR.subtitle,
    summary: BOUNTY_PEN_HIR.posterText,
    category: 'bounty',
    act: 1,
    recommendedLevel: 5,
    giverNpcId: 'gwenole',
    bountyId: 'bounty_pen_hir',
    zoneId: BOUNTY_PEN_HIR.zoneId,
    playableInSlice: BOUNTY_PEN_HIR.playableInSlice,
    steps: [
      {
        id: 'bph_reach_pen_hir',
        title: 'Rallier la Pointe de Pen-Hir',
        description:
          "Franchissez la passe ouest de la Rade de Crozon jusqu'au débarcadère de Pen-Hir.",
        targetCount: 1,
        targetZoneId: 'pen_hir',
        targetAnchorId: 'pier_pen_hir',
        markerKind: 'pier',
      },
      {
        id: 'bph_break_seal',
        title: "Terrasser les Gardiens de Pen-Hir",
        description:
          "Affrontez et brisez le triumvirat spectral qui verrouille le Sceau de l'Iroise sur les falaises.",
        targetCount: 1,
        targetZoneId: 'pen_hir',
        targetAnchorId: BOUNTY_PEN_HIR.anchorId,
        targetCoord: { x: BOUNTY_PEN_HIR.targetX, z: BOUNTY_PEN_HIR.targetZ },
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 250,
      ecus: 210,
      essenceYs: 4,
      relicId: BOUNTY_PEN_HIR.rewardRelicId,
      reputation: { veilleurs: 20 },
    },
  },
  {
    id: BOUNTY_YEUN.id,
    title: BOUNTY_YEUN.title,
    subtitle: BOUNTY_YEUN.subtitle,
    summary: BOUNTY_YEUN.posterText,
    category: 'bounty',
    act: 4,
    recommendedLevel: 16,
    giverNpcId: 'gwenole',
    bountyId: 'bounty_yeun_elez',
    zoneId: BOUNTY_YEUN.zoneId,
    playableInSlice: BOUNTY_YEUN.playableInSlice,
    prerequisiteQuestIds: ['bounty_pen_hir'],
    initialStatus: 'locked',
    steps: [
      {
        id: 'bye_seal_youdig',
        title: 'Purifier le Gouffre du Youdig',
        description:
          "Traversez les passerelles du Yeun Elez et brisez le Sceau de la Tourbe au cœur du Youdig.",
        targetCount: 1,
        targetZoneId: 'yeun_elez',
        targetAnchorId: BOUNTY_YEUN.anchorId,
        targetCoord: { x: BOUNTY_YEUN.targetX, z: BOUNTY_YEUN.targetZ },
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 360,
      ecus: 280,
      essenceYs: 5,
      relicId: BOUNTY_YEUN.rewardRelicId,
      reputation: { cercle_pierres: 20 },
    },
  },
  {
    id: BOUNTY_ROCH.id,
    title: BOUNTY_ROCH.title,
    subtitle: BOUNTY_ROCH.subtitle,
    summary: BOUNTY_ROCH.posterText,
    category: 'bounty',
    act: 4,
    recommendedLevel: 18,
    giverNpcId: 'gwenole',
    bountyId: 'bounty_roch_ruz',
    zoneId: BOUNTY_ROCH.zoneId,
    playableInSlice: BOUNTY_ROCH.playableInSlice,
    prerequisiteQuestIds: ['bounty_pen_hir'],
    initialStatus: 'locked',
    steps: [
      {
        id: 'brr_seal_quartz',
        title: "Briser la Vigie de Roc'h Ruz",
        description:
          "Gravissez les crêtes de quartzite des Monts d'Arrée et rompez le Sceau du Quartz.",
        targetCount: 1,
        targetZoneId: 'roch_ruz',
        targetAnchorId: BOUNTY_ROCH.anchorId,
        targetCoord: { x: BOUNTY_ROCH.targetX, z: BOUNTY_ROCH.targetZ },
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 400,
      ecus: 310,
      essenceYs: 5,
      relicId: BOUNTY_ROCH.rewardRelicId,
      reputation: { veilleurs: 20 },
    },
  },
  {
    id: QUEST_BRASPARTS.id,
    title: QUEST_BRASPARTS.title,
    subtitle: QUEST_BRASPARTS.subtitle,
    summary: QUEST_BRASPARTS.posterText,
    category: 'bounty',
    act: 4,
    recommendedLevel: 20,
    giverNpcId: 'ronan',
    factionId: 'abbaye',
    bountyId: 'quest_brasparts',
    zoneId: QUEST_BRASPARTS.zoneId,
    playableInSlice: QUEST_BRASPARTS.playableInSlice,
    prerequisiteQuestIds: ['bounty_pen_hir', 'bounty_yeun_elez', 'bounty_roch_ruz'],
    initialStatus: 'locked',
    steps: [
      {
        id: 'qb_ring_bell',
        title: "Sonner la Cloche d'Airain de Brasparts",
        description:
          "Une fois les trois sceaux du Finistère rompus, rejoignez Frère Ronan au sommet du Mont Saint-Michel de Brasparts.",
        targetCount: 1,
        targetZoneId: 'brasparts',
        targetAnchorId: QUEST_BRASPARTS.anchorId,
        targetCoord: { x: QUEST_BRASPARTS.targetX, z: QUEST_BRASPARTS.targetZ },
        markerKind: 'quest',
      },
    ],
    rewards: {
      xp: 550,
      ecus: 450,
      essenceYs: 8,
      relicId: QUEST_BRASPARTS.rewardRelicId,
      reputation: { abbaye: 30, veilleurs: 20 },
    },
  },
];

export const QUESTS_CATALOG: Record<string, QuestDef> = Object.fromEntries(
  QUEST_LIST.map((q) => [q.id, q])
);

export const DEFAULT_MAIN_QUEST_ID = 'main_act1_veille_crozon';

export const PLAYABLE_SLICE_RELIC_IDS: ReadonlyArray<RelicId> = [
  'medaillon_sainte_marine',
  'torc_tumulus',
  'goutte_annwn',
  'compas_amers',
  'eclat_menhir',
  'ecaille_pen_hir',
];

// ============================================================================
// PURE QUEST ENGINE FUNCTIONS
// ============================================================================

function buildEmptyStepProgress(def: QuestDef): Record<string, number> {
  const progress: Record<string, number> = {};
  for (const step of def.steps) {
    progress[step.id] = 0;
  }
  return progress;
}

function getStepTargetCount(step: QuestStepDef): number {
  return Math.max(1, Math.floor(step.targetCount ?? 1));
}

function findNextIncompleteStepIndex(
  def: QuestDef,
  stepProgress: Record<string, number>
): number {
  for (let i = 0; i < def.steps.length; i++) {
    const step = def.steps[i];
    if (step.optional) continue;
    const count = stepProgress[step.id] ?? 0;
    if (count < getStepTargetCount(step)) {
      return i;
    }
  }
  return def.steps.length;
}

function areRequiredStepsComplete(
  def: QuestDef,
  stepProgress: Record<string, number>
): boolean {
  return findNextIncompleteStepIndex(def, stepProgress) >= def.steps.length;
}

function unlockEligibleDependents(
  quests: QuestMap,
  completedQuestId: string
): QuestMap {
  const completedDef = QUESTS_CATALOG[completedQuestId];
  const explicitUnlocks = new Set(completedDef?.rewards.unlocksQuestIds ?? []);
  let next = quests;

  for (const candidate of QUEST_LIST) {
    const entry = next[candidate.id];
    if (!entry || entry.status !== 'locked') continue;
    if (candidate.category === 'class') continue;

    const prereqs = candidate.prerequisiteQuestIds ?? [];
    const triggeredByExplicit = explicitUnlocks.has(candidate.id);
    const triggeredByPrereq =
      prereqs.length > 0 &&
      prereqs.includes(completedQuestId) &&
      prereqs.every((pid) => next[pid]?.status === 'completed');

    if (triggeredByExplicit || triggeredByPrereq) {
      if (next === quests) next = { ...quests };
      next[candidate.id] = {
        ...entry,
        status: 'available',
      };
    }
  }
  return next;
}

export function getQuestById(questId: string): QuestDef | undefined {
  return QUESTS_CATALOG[questId];
}

export function getQuestByBountyId(bountyId: BountyId): QuestDef | undefined {
  return QUEST_LIST.find((q) => q.bountyId === bountyId);
}

export function getRelicQuestSource(relicId: RelicId): QuestDef | undefined {
  return QUEST_LIST.find((q) => q.rewards.relicId === relicId);
}

export function createInitialQuestMap(classId: ClassId, now?: number): QuestMap {
  const map: QuestMap = {};
  for (const def of QUEST_LIST) {
    let status: QuestStatus;
    if (def.autoStart) {
      status = 'active';
    } else if (def.category === 'class') {
      status = def.classId === classId ? 'available' : 'locked';
    } else if (def.initialStatus) {
      status = def.initialStatus;
    } else if (def.prerequisiteQuestIds && def.prerequisiteQuestIds.length > 0) {
      status = 'locked';
    } else if (!def.playableInSlice) {
      status = 'locked';
    } else {
      status = 'available';
    }

    map[def.id] = {
      questId: def.id,
      status,
      currentStepIndex: 0,
      stepProgress: buildEmptyStepProgress(def),
      ...(status === 'active' && now !== undefined ? { startedAt: now } : {}),
    };
  }
  return map;
}

export function unlockQuestEntry(quests: QuestMap, questId: string): QuestMap {
  const def = QUESTS_CATALOG[questId];
  const entry = quests[questId];
  if (!def || !entry || entry.status !== 'locked') return quests;
  return {
    ...quests,
    [questId]: {
      ...entry,
      status: 'available',
    },
  };
}

export function startQuestEntry(
  quests: QuestMap,
  questId: string,
  now = Date.now()
): QuestMap {
  const def = QUESTS_CATALOG[questId];
  if (!def) return quests;
  const entry = quests[questId];
  if (!entry || entry.status !== 'available') return quests;

  const mergedProgress = {
    ...buildEmptyStepProgress(def),
    ...entry.stepProgress,
  };
  const stepIndex = Math.min(
    Math.max(0, findNextIncompleteStepIndex(def, mergedProgress)),
    Math.max(0, def.steps.length - 1)
  );

  return {
    ...quests,
    [questId]: {
      ...entry,
      status: 'active',
      currentStepIndex: stepIndex,
      stepProgress: mergedProgress,
      startedAt: entry.startedAt ?? now,
    },
  };
}

export function completeQuestEntry(
  quests: QuestMap,
  questId: string,
  now = Date.now()
): QuestMap {
  const def = QUESTS_CATALOG[questId];
  const entry = quests[questId];
  if (!def || !entry) return quests;
  if (entry.status !== 'active' && entry.status !== 'available') return quests;

  const completedProgress: Record<string, number> = {
    ...buildEmptyStepProgress(def),
    ...entry.stepProgress,
  };
  for (const step of def.steps) {
    if (!step.optional) {
      const target = getStepTargetCount(step);
      completedProgress[step.id] = Math.max(completedProgress[step.id] ?? 0, target);
    }
  }

  const updated: QuestMap = {
    ...quests,
    [questId]: {
      ...entry,
      status: 'completed',
      currentStepIndex: def.steps.length,
      stepProgress: completedProgress,
      startedAt: entry.startedAt ?? now,
      completedAt: now,
    },
  };

  return unlockEligibleDependents(updated, questId);
}

export function advanceQuestProgress(
  quests: QuestMap,
  questId: string,
  stepId?: string,
  amount = 1,
  now = Date.now()
): QuestMap {
  const def = QUESTS_CATALOG[questId];
  const entry = quests[questId];
  if (!def || !entry || entry.status !== 'active') return quests;

  const safeDelta = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
  if (safeDelta === 0) return quests;

  const targetStep = stepId
    ? def.steps.find((s) => s.id === stepId)
    : def.steps[entry.currentStepIndex] ?? def.steps[0];
  if (!targetStep) return quests;

  const targetCount = getStepTargetCount(targetStep);
  const prevCount = entry.stepProgress[targetStep.id] ?? 0;
  const nextCount = Math.min(targetCount, prevCount + safeDelta);
  if (nextCount === prevCount) return quests;

  const nextStepProgress: Record<string, number> = {
    ...buildEmptyStepProgress(def),
    ...entry.stepProgress,
    [targetStep.id]: nextCount,
  };

  if (areRequiredStepsComplete(def, nextStepProgress)) {
    return completeQuestEntry(
      {
        ...quests,
        [questId]: {
          ...entry,
          stepProgress: nextStepProgress,
        },
      },
      questId,
      now
    );
  }

  const nextStepIndex = findNextIncompleteStepIndex(def, nextStepProgress);
  return {
    ...quests,
    [questId]: {
      ...entry,
      currentStepIndex: Math.min(nextStepIndex, Math.max(0, def.steps.length - 1)),
      stepProgress: nextStepProgress,
    },
  };
}

export function failQuestEntry(
  quests: QuestMap,
  questId: string,
  now = Date.now()
): QuestMap {
  const def = QUESTS_CATALOG[questId];
  const entry = quests[questId];
  if (!def || !entry) return quests;
  if (entry.status !== 'active' && entry.status !== 'available') return quests;

  return {
    ...quests,
    [questId]: {
      ...entry,
      status: 'failed',
      failedAt: now,
    },
  };
}

const STATUS_SORT_ORDER: Record<QuestStatus, number> = {
  active: 0,
  available: 1,
  completed: 2,
  failed: 3,
  locked: 4,
};

export function getQuestsByCategory(
  quests: QuestMap,
  category: QuestCategory,
  options?: { includeLocked?: boolean }
): QuestWithRuntime[] {
  const includeLocked = options?.includeLocked ?? true;
  const result: QuestWithRuntime[] = [];

  for (const def of QUEST_LIST) {
    if (def.category !== category) continue;
    const runtime = quests[def.id];
    if (!runtime) continue;
    if (!includeLocked && runtime.status === 'locked') continue;
    result.push({ def, runtime });
  }

  result.sort(
    (a, b) => STATUS_SORT_ORDER[a.runtime.status] - STATUS_SORT_ORDER[b.runtime.status]
  );
  return result;
}

export function pickDefaultPinnedQuestId(quests: QuestMap): string | null {
  if (quests[DEFAULT_MAIN_QUEST_ID]?.status === 'active') {
    return DEFAULT_MAIN_QUEST_ID;
  }
  const priorityOrder: QuestCategory[] = ['main', 'class', 'faction', 'bounty', 'side'];
  for (const cat of priorityOrder) {
    for (const def of QUEST_LIST) {
      if (def.category === cat && quests[def.id]?.status === 'active') {
        return def.id;
      }
    }
  }
  return null;
}

function resolveZoneTransferAnchor(
  fromZoneId: ZoneId,
  toZoneId: ZoneId
): { anchorId: AnchorId; labelPrefix: string } | null {
  if (fromZoneId === 'crozon_rade' && toZoneId === 'pen_hir') {
    return { anchorId: 'sea_lane_pen_hir', labelPrefix: 'Passe de Pen-Hir' };
  }
  if (fromZoneId === 'pen_hir' && toZoneId === 'crozon_rade') {
    return { anchorId: 'sea_lane_crozon', labelPrefix: 'Passe de Crozon' };
  }
  return null;
}

function resolveStepCoords(
  zoneId: ZoneId,
  step: QuestStepDef
): { x: number; z: number } {
  if (step.targetCoord) {
    return { x: step.targetCoord.x, z: step.targetCoord.z };
  }
  if (step.targetAnchorId) {
    const anchor = getAnchor(zoneId, step.targetAnchorId);
    if (anchor) return { x: anchor.x, z: anchor.z };
  }
  const zone = ZONES[zoneId];
  const fallback =
    zone?.anchors.spawn_ker_ys ??
    zone?.anchors.spawn_pen_hir ??
    Object.values(zone?.anchors ?? {})[0];
  if (fallback) return { x: fallback.x, z: fallback.z };
  return { x: 80, z: 80 };
}

export function getPinnedQuestObjective(
  quests: QuestMap,
  pinnedQuestId: string | null,
  currentZoneId: ZoneId
): QuestObjectiveMarker | null {
  if (!pinnedQuestId) return null;
  const def = QUESTS_CATALOG[pinnedQuestId];
  const entry = quests[pinnedQuestId];
  if (!def || !entry || entry.status !== 'active') return null;

  const stepIdx = findNextIncompleteStepIndex(def, entry.stepProgress);
  const step =
    def.steps[stepIdx] ??
    def.steps[entry.currentStepIndex] ??
    def.steps[0];
  if (!step) return null;

  const targetZoneId = step.targetZoneId ?? def.zoneId;

  if (targetZoneId !== currentZoneId) {
    const transfer = resolveZoneTransferAnchor(currentZoneId, targetZoneId);
    if (transfer) {
      const exitAnchor = getAnchor(currentZoneId, transfer.anchorId);
      if (exitAnchor) {
        return {
          label: `${transfer.labelPrefix} · ${step.title}`,
          zoneId: currentZoneId,
          x: exitAnchor.x,
          z: exitAnchor.z,
          anchorId: transfer.anchorId,
          kind: 'pier',
          questId: def.id,
          stepId: step.id,
          inCurrentZone: false,
          destinationZoneId: targetZoneId,
        };
      }
    }
    const remoteCoords = resolveStepCoords(targetZoneId, step);
    return {
      label: `${ZONES[targetZoneId]?.title ?? targetZoneId} · ${step.title}`,
      zoneId: targetZoneId,
      x: remoteCoords.x,
      z: remoteCoords.z,
      anchorId: step.targetAnchorId,
      kind: step.markerKind ?? 'quest',
      questId: def.id,
      stepId: step.id,
      inCurrentZone: false,
      destinationZoneId: targetZoneId,
    };
  }

  const coords = resolveStepCoords(targetZoneId, step);
  return {
    label: step.title,
    zoneId: targetZoneId,
    x: coords.x,
    z: coords.z,
    anchorId: step.targetAnchorId,
    kind: step.markerKind ?? 'quest',
    questId: def.id,
    stepId: step.id,
    inCurrentZone: true,
  };
}

export function getZoneLandmarkMarkers(zoneId: ZoneId): QuestObjectiveMarker[] {
  const markers: QuestObjectiveMarker[] = [];
  const pushAnchor = (
    anchorId: AnchorId,
    label: string,
    kind: QuestObjectiveMarker['kind']
  ) => {
    const a = getAnchor(zoneId, anchorId);
    if (a) {
      markers.push({
        label,
        zoneId,
        x: a.x,
        z: a.z,
        anchorId,
        kind,
        inCurrentZone: true,
      });
    }
  };

  if (zoneId === 'crozon_rade') {
    pushAnchor('tavern_door', "Auberge de L'Ancre d'Ys", 'inn');
    pushAnchor('pier_ker_ys', 'Cale de Ker-Ys', 'pier');
    pushAnchor('pier_chapel', 'Quai de la Chapelle', 'pier');
    pushAnchor('pier_menhir', 'Cale du Menhir', 'pier');
    pushAnchor('fanal_gwenola', 'Fanal de la Chapelle', 'lighthouse');
  } else if (zoneId === 'pen_hir') {
    pushAnchor('pier_pen_hir', 'Cale de Pen-Hir', 'pier');
    pushAnchor('pier_tas_pois', 'Cale des Tas de Pois', 'pier');
    pushAnchor('npc_nolwenn', 'Vigie de Pen-Hir', 'lighthouse');
  }
  return markers;
}

const CARDINAL_LABELS_FR: ReadonlyArray<CardinalDirectionFr> = [
  'N',
  'NE',
  'E',
  'SE',
  'S',
  'SO',
  'O',
  'NO',
];

/**
 * Computes diegetic compass bearing in world XZ space where:
 *   North = -Z (0°), East = +X (90°), South = +Z (180°), West = -X (270°).
 */
export function computeCompassBearing(
  playerX: number,
  playerZ: number,
  targetX: number,
  targetZ: number
): CompassBearing {
  const dx = targetX - playerX;
  const dz = targetZ - playerZ;
  const distance = Math.hypot(dx, dz);

  if (!Number.isFinite(distance) || distance < 1e-6) {
    return {
      angleDeg: 0,
      angleRad: 0,
      distance: 0,
      cardinal: 'N',
      arrived: true,
    };
  }

  const twoPi = Math.PI * 2;
  const rawRad = Math.atan2(dx, -dz);
  const angleRad = ((rawRad % twoPi) + twoPi) % twoPi;
  const angleDeg = (angleRad * 180) / Math.PI;
  const bucket = Math.floor(((angleDeg + 22.5) % 360) / 45) % 8;

  return {
    angleDeg,
    angleRad,
    distance,
    cardinal: CARDINAL_LABELS_FR[bucket],
    arrived: distance < 3,
  };
}

export function sanitizeQuestMap(raw: unknown, classId: ClassId): QuestMap {
  const base = createInitialQuestMap(classId);
  if (!raw || typeof raw !== 'object') return base;

  const obj = raw as Record<string, unknown>;
  const validStatuses = new Set<QuestStatus>([
    'locked',
    'available',
    'active',
    'completed',
    'failed',
  ]);

  for (const def of QUEST_LIST) {
    const rawEntry = obj[def.id];
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const rec = rawEntry as Record<string, unknown>;
    const status = validStatuses.has(rec.status as QuestStatus)
      ? (rec.status as QuestStatus)
      : base[def.id].status;

    const cleanProgress = buildEmptyStepProgress(def);
    if (rec.stepProgress && typeof rec.stepProgress === 'object') {
      const sp = rec.stepProgress as Record<string, unknown>;
      for (const step of def.steps) {
        const val = sp[step.id];
        if (typeof val === 'number' && Number.isFinite(val)) {
          cleanProgress[step.id] = Math.max(
            0,
            Math.min(getStepTargetCount(step), Math.floor(val))
          );
        }
      }
    }

    const rawStepIdx =
      typeof rec.currentStepIndex === 'number' && Number.isFinite(rec.currentStepIndex)
        ? Math.max(0, Math.min(def.steps.length, Math.floor(rec.currentStepIndex)))
        : base[def.id].currentStepIndex;

    base[def.id] = {
      questId: def.id,
      status,
      currentStepIndex: rawStepIdx,
      stepProgress: cleanProgress,
      ...(typeof rec.startedAt === 'number' && Number.isFinite(rec.startedAt)
        ? { startedAt: rec.startedAt }
        : {}),
      ...(typeof rec.completedAt === 'number' && Number.isFinite(rec.completedAt)
        ? { completedAt: rec.completedAt }
        : {}),
      ...(typeof rec.failedAt === 'number' && Number.isFinite(rec.failedAt)
        ? { failedAt: rec.failedAt }
        : {}),
    };
  }

  return base;
}
