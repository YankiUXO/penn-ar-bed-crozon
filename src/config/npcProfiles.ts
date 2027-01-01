import type { ClassId } from './classes';
import type { AnchorId, NpcId, PlateId, ZoneId } from './worldContract';

// ============================================================================
// UNIFIED BRETON NPC PROFILES & SHARED ROAST / BANTER TYPES
// Tone: gouaille salée de taverne bretonne (Kaamelott × Monkey Island × DE)
// Zero Three.js / zero roastLlmEngine imports.
// ============================================================================

export type RoastAngle = 'orgueil' | 'mer' | 'superstition' | 'radinerie' | 'courage';

export type NpcTier = 'master' | 'port' | 'sanctuary';

export type NpcMood =
  | 'wary'
  | 'smug'
  | 'amused'
  | 'stunned'
  | 'furious'
  | 'trusting';

export type NpcServiceId =
  | 'boat_upgrade'
  | 'chart'
  | 'sanctuary'
  | 'brew'
  | 'contracts'
  | 'forge'
  | 'rumors'
  | 'repair';

export type RoastDuelStamp = 'touche' | 'parade' | 'nul' | 'bide';

export interface NpcWeakSpotDef {
  id: string;
  label: string;
  clueText: string;
  angle: RoastAngle;
  sourceHint: string;
}

export interface NpcVolleyDef {
  id: string;
  text: string;
  angle: RoastAngle;
  weakSpotId?: string;
}

export interface NpcOutcomeDef {
  summary: string;
  priceModDelta?: number; // e.g. -0.25 = -25% discount, +0.20 = +20% surcharge
  grantCardIds?: ReadonlyArray<string>;
  revealWeakSpots?: ReadonlyArray<{ npcId: NpcId; weakSpotId: string }>;
  revealSecretPin?: string;
  revealSecretPins?: ReadonlyArray<string>;
  grantConsumableId?: 'cidre_ker_ys' | 'baume_tourbe' | 'huile_lanterne' | 'sel_iroise';
  grantGlobalBuff?: 'verbe_tranchant' | 'risee_du_port';
  bonusSalvagePct?: number;
  bonusBreakPct?: number;
  freeHullRepair?: boolean;
  veilNotePct?: number;
  loseAppleOrCider?: boolean;
}

export interface NpcProfile {
  id: NpcId;
  name: string;
  shortName: string;
  epithet: string;
  tier: NpcTier;
  locationLabel: string;
  zoneId: ZoneId;
  anchorId?: AnchorId;
  insidePlateId?: PlateId;
  playableInSlice: boolean;
  portraitPath: string;
  tokenPath: string;
  accentColor: string;
  voice: string;
  services: ReadonlyArray<NpcServiceId>;
  preferredAngles: ReadonlyArray<RoastAngle>;
  weakSpots: ReadonlyArray<NpcWeakSpotDef>;
  classBiases: Record<ClassId, string>;
  openingLine: string;
  ambientCrowdLine?: string;
  volleys: ReadonlyArray<NpcVolleyDef>;
  winReply: string;
  loseReply: string;
  winOutcome: NpcOutcomeDef;
  loseOutcome: NpcOutcomeDef;
}

// ============================================================================
// SHARED RUNTIME & AI BANTER TYPES (consumed by gameStore & roastLlmEngine)
// ============================================================================

export interface BanterBatchCardPayload {
  title: string;
  line: string;
  angles: RoastAngle[];
  weakSpotTag?: string;
}

export interface BanterBatchItemPayload {
  npcId: string;
  taunt: string;
  crowdHint: string;
  improvisedCard?: BanterBatchCardPayload;
}

export interface BanterBatchResultPayload {
  source: 'ai' | 'offline';
  items: Record<string, BanterBatchItemPayload>;
}

export interface NpcRuntimeState {
  id: NpcId;
  reputation: number; // -100..+100
  mood: NpcMood;
  roastWins: number;
  roastLosses: number;
  lastDuelCycle: number; // -1 = never dueled
  knownWeakSpots: string[];
  activePriceMod: number; // e.g. 0.75 = -25%, 1.20 = +20%
  unlockedSecret: boolean;
  cachedAiTaunt?: string;
  cachedCrowdHint?: string;
  cachedAiImprovisedCard?: BanterBatchCardPayload;
}

export interface RoastDuelState {
  active: boolean;
  npcId: NpcId | null;
  round: number;
  maxRounds: number;
  face: number; // -3..+3
  panacheUsed: boolean;
  panachePending: boolean;
  currentVolley: NpcVolleyDef | null;
  crowdLine: string;
  lastNpcReply: string;
  lastStamp: RoastDuelStamp | null;
  result: 'win' | 'lose' | null;
  usedCardIds: string[];
}

export interface ExpeditionSummarySnapshot {
  cycle: number;
  shipwrecked: boolean;
  bossDefeated: boolean;
  maxVeilTier: 'crachin' | 'grain' | 'glas';
  essenceBanked: number;
  essenceLost: number;
  materialsBankedCount: number;
  materialsLostCount: number;
  lastRoastNpcId?: NpcId;
  lastRoastResult?: 'win' | 'lose';
  timestamp: number;
}

// ============================================================================
// THE 9 VERTICAL SLICE BRETON NPCS + POST-SLICE FRÈRE RONAN
// ============================================================================

export const NPC_PROFILES: Record<NpcId, NpcProfile> = {
  yann: {
    id: 'yann',
    name: 'Yann le Veilleur',
    shortName: 'Yann',
    epithet: 'Pilote de la passe et charpentier d’écume',
    tier: 'master',
    locationLabel: 'Îlot de la Chapelle',
    zoneId: 'crozon_rade',
    anchorId: 'chapel_yann',
    playableInSlice: true,
    portraitPath: 'npcs/yann/portrait.webp',
    tokenPath: 'npcs/yann/token.webp',
    accentColor: '#d99a4e',
    voice: 'Vieux loup de mer rugueux, bourru, obsédé par les récifs et le suroît, cœur sec comme un vieux câble goudronné.',
    services: ['boat_upgrade', 'chart'],
    preferredAngles: ['mer', 'courage'],
    weakSpots: [
      {
        id: 'tanguy_peur_large',
        label: 'L’ombre de Tanguy',
        clueText: "Depuis la perte de son frère Tanguy au large, Yann garde les pieds au sec sur son caillou et fuit la haute houle.",
        angle: 'courage',
        sourceHint: 'Stèle de la Cloche Fendue ou commérages de Rozenn.',
      },
    ],
    classBiases: {
      'garde-menhir': 'Respecte les bras solides mais raille ton allure de caillou qui coule à pic.',
      'passeur-ecume': 'Flair de marin : te respecte à demi, ce qui double son envie de te moucher.',
      'barde-tisseur': 'Exècre les rimes en mer mais écoute quand même le timbre des cloches d’Ys.',
      'ombrier-yeun': 'Craint que tes ronces ne poissent sa quille d’algues maudites.',
    },
    openingLine: "T'as encore ramé comme un crabe borgne ? Parle vite, ma lampe brûle pour les vrais marins.",
    volleys: [
      {
        id: 'yann_v1',
        text: "Ta barque fait plus d'eau qu'un panier d'huîtres, et tu voudrais affronter le large ?",
        angle: 'mer',
        weakSpotId: 'tanguy_peur_large',
      },
      {
        id: 'yann_v2',
        text: "Un mousse de Douarnenez tiendrait mieux son aviron dans un lavoir que toi dans la rade !",
        angle: 'courage',
        weakSpotId: 'tanguy_peur_large',
      },
      {
        id: 'yann_v3',
        text: "À te voir serrer le plat-bord, on dirait une vache de Châteaulin sur un fût de cidre !",
        angle: 'orgueil',
      },
    ],
    winReply: "Nom d'un chien... t'as la gueule plus acérée que mon ciseau à calfat ! Tiens, prends ma quille de plomb et les amers des récifs.",
    loseReply: "Ha ! Va plutôt apprendre à nouer un fagot, mousse ! Mes prix viennent de monter avec la marée.",
    winOutcome: {
      summary: '-25 % sur la prochaine amélioration de barque, indice des récifs / Compas des Amers et carte « Quille de Plomb ».',
      priceModDelta: -0.25,
      grantCardIds: ['quille_de_plomb'],
      revealSecretPin: 'compas_amers_reef_hint',
      grantGlobalBuff: 'verbe_tranchant',
    },
    loseOutcome: {
      summary: '+20 % sur la prochaine amélioration de barque et « Risée du Port ».',
      priceModDelta: 0.2,
      grantGlobalBuff: 'risee_du_port',
    },
  },

  katell: {
    id: 'katell',
    name: 'Katell la Guérisseuse',
    shortName: 'Katell',
    epithet: 'Apothicaire du foyer de Ker-Ys',
    tier: 'master',
    locationLabel: 'Foyer de Ker-Ys',
    zoneId: 'crozon_rade',
    anchorId: 'npc_katell',
    playableInSlice: true,
    portraitPath: 'npcs/katell/portrait.webp',
    tokenPath: 'npcs/katell/token.webp',
    accentColor: '#e5a93c',
    voice: 'Grand-mère bretonne mordante, tongue-in-cheek, fière de ses décoctions acides et impitoyable envers les jeunots.',
    services: ['sanctuary', 'brew'],
    preferredAngles: ['radinerie', 'superstition'],
    weakSpots: [
      {
        id: 'cidre_coupe_eau',
        label: 'Le cidre mouillé de pluie',
        clueText: "Katell jure sur les saints que son cidre vient du pressoir pur, mais tout le hameau sait qu'elle y vide sa gouttière.",
        angle: 'radinerie',
        sourceHint: 'Borne du Quai de Ker-Ys.',
      },
    ],
    classBiases: {
      'garde-menhir': 'T’appelle « mon gros bloc de granit sans cervelle » et surveille ses marmites.',
      'passeur-ecume': 'T’accuse de ramener du sel dans sa soupe et de cracher dans son âtre.',
      'barde-tisseur': 'Te menace de t’arracher les cordes si tu lui fais tourner son lait.',
      'ombrier-yeun': 'Te jette un œil noir mais te reconnaît un flair d’herboriste.',
    },
    openingLine: "Encore trempé jusqu'aux braies ? Viens te sécher avant que tu ne pourrisses mes planches.",
    volleys: [
      {
        id: 'katell_v1',
        text: "Mon cidre est trop fort pour ton estomac de poulet mouillé, mon gars !",
        angle: 'radinerie',
        weakSpotId: 'cidre_coupe_eau',
      },
      {
        id: 'katell_v2',
        text: "Tu trembles plus devant le Voile qu'une grenouille devant mon chaudron de tourbe !",
        angle: 'superstition',
      },
      {
        id: 'katell_v3',
        text: "Des ongles pareils, c'est pas de la bravoure, c'est de la flemme de se laver à la venelle.",
        angle: 'orgueil',
        weakSpotId: 'cidre_coupe_eau',
      },
    ],
    winReply: "Bien envoyé, langue de vipère ! Tiens, prends cette fiole d'huile et ma besace moins chère — mais touche plus à mon tonneau !",
    loseReply: "Allez, file ! T'as autant de repartie qu'un navet bouilli. Mon onguent vient d'augmenter !",
    winOutcome: {
      summary: 'Huile de Lanterne offerte, -20 % sur la sacoche apothicaire et potion bonus.',
      priceModDelta: -0.2,
      grantConsumableId: 'huile_lanterne',
      grantGlobalBuff: 'verbe_tranchant',
    },
    loseOutcome: {
      summary: '+20 % sur les coûts d’apothicaire et « Risée du Port ».',
      priceModDelta: 0.2,
      grantGlobalBuff: 'risee_du_port',
    },
  },

  gwenole: {
    id: 'gwenole',
    name: 'Gwenole « Sans-Quille »',
    shortName: 'Gwenole',
    epithet: 'Tavernier hâbleur de L’Ancre d’Ys',
    tier: 'master',
    locationLabel: "Taverne de L'Ancre d'Ys",
    zoneId: 'crozon_rade',
    insidePlateId: 'yann_tavern',
    anchorId: 'npc_gwenole',
    playableInSlice: true,
    portraitPath: 'npcs/gwenole/portrait.webp',
    tokenPath: 'npcs/gwenole/token.webp',
    accentColor: '#c97e38',
    voice: 'Aubergiste vantard et radin, invente des tempêtes épiques autour de son comptoir en chêne.',
    services: ['contracts', 'chart'],
    preferredAngles: ['orgueil', 'mer'],
    weakSpots: [
      {
        id: 'faux_loup_de_mer',
        label: 'Faux loup de mer',
        clueText: "Malgré ses histoires de maelströms, Gwenole n'a jamais dépassé les Tas de Pois sans rendre son déjeuner.",
        angle: 'mer',
        sourceHint: 'Écouter Rozenn sur le quai.',
      },
    ],
    classBiases: {
      'garde-menhir': 'Essaie de te vendre des contrats impossibles pour « rentabiliser ton marteau ».',
      'passeur-ecume': 'Redoute que tu remarques ses cartes nautiques dessinées à l’envers.',
      'barde-tisseur': 'Tente de te piquer tes refrains pour impressionner les filles du quai.',
      'ombrier-yeun': 'Te sert dans un gobelet fêlé à bout de bras.',
    },
    openingLine: "Assieds-toi ! Le pichet est plein, la mer est sale, et mon ardoise a déjà faim.",
    volleys: [
      {
        id: 'gwenole_v1',
        text: "Moi, par force neuf au large de Pen-Hir, je servais encore des pintes sans verser une goutte !",
        angle: 'mer',
        weakSpotId: 'faux_loup_de_mer',
      },
      {
        id: 'gwenole_v2',
        text: "Mon comptoir a vu passer plus de vrais braves que ton épée n'a vu d'étincelles !",
        angle: 'orgueil',
        weakSpotId: 'faux_loup_de_mer',
      },
      {
        id: 'gwenole_v3',
        text: "Tu payes comptant ou en histoires à dormir debout ? Parce que les secondes font pas bouillir la marmite.",
        angle: 'radinerie',
      },
    ],
    winReply: "Chut ! Baisse la voix, les clients vont t'entendre ! Tiens, prends ce contrat juteux et le coin de la crique secrète.",
    loseReply: "Ha ! Quelle volée de bois vert ! T'as la tête aussi vide qu'une barrique percée, et la tournée monte de vingt pour cent !",
    winOutcome: {
      summary: 'Révèle une épave/crique secrète sur le portulan, débloque un contrat à forte prime et offre « Marée Sèche ».',
      priceModDelta: -0.2,
      grantCardIds: ['maree_seche'],
      revealSecretPin: 'salvage_fog_chest',
      grantGlobalBuff: 'verbe_tranchant',
    },
    loseOutcome: {
      summary: '+20 % sur les frais de taverne et « Risée du Port ».',
      priceModDelta: 0.2,
      grantGlobalBuff: 'risee_du_port',
    },
  },

  erwan: {
    id: 'erwan',
    name: 'Erwan le Marteleur',
    shortName: 'Erwan',
    epithet: 'Forgeron runique du Havre',
    tier: 'master',
    locationLabel: 'Forge de Ker-Ys',
    zoneId: 'crozon_rade',
    anchorId: 'npc_erwan',
    playableInSlice: true,
    portraitPath: 'npcs/erwan/portrait.webp',
    tokenPath: 'npcs/erwan/token.webp',
    accentColor: '#e07a3b',
    voice: 'Forgeron orgueilleux et bruyant, frappe du marteau entre deux vannes, fier de son bras autant que jaloux du bronze d’Ys.',
    services: ['forge'],
    preferredAngles: ['orgueil', 'courage'],
    weakSpots: [
      {
        id: 'enclume_fendue',
        label: "L’enclume fendue",
        clueText: "En voulant imiter le bronze englouti d'Ys, Erwan a fendu sa propre enclume de cérémonie et la cache sous une peau de bouc.",
        angle: 'orgueil',
        sourceHint: 'Stèle des Alignements ou Corentin le charpentier.',
      },
    ],
    classBiases: {
      'garde-menhir': 'Se sent menacé par ton marteau runique et bombe le torse.',
      'passeur-ecume': 'Appelle ton sabre « un couteau à beurre pour sardines ».',
      'barde-tisseur': 'Ricane devant ton bâton gravé « bon pour touiller la braise ».',
      'ombrier-yeun': 'Maudis ta serpe qui refroidit son foyer.',
    },
    openingLine: "Quoi encore ? Si c'est pour un bout de fer mou, la décharge est derrière la grange.",
    volleys: [
      {
        id: 'erwan_v1',
        text: "Ton arme sonne creux comme une cloche en plomb ! Mon enclume vaut dix fois ton bras.",
        angle: 'orgueil',
        weakSpotId: 'enclume_fendue',
      },
      {
        id: 'erwan_v2',
        text: "Faut du cœur pour manier le fer d'Armorique, pas juste des gants de demoiselle !",
        angle: 'courage',
        weakSpotId: 'enclume_fendue',
      },
      {
        id: 'erwan_v3',
        text: "T'as cru que l'Essence d'Ys tombait des pommiers ? Paye ou casse-toi !",
        angle: 'radinerie',
      },
    ],
    winReply: "Arrête ! Par saint Éloi, personne ne devait savoir pour la fente ! C'est bon, je te fais la trempe à prix d'ami.",
    loseReply: "Pff ! Reviens quand t'auras plus d'acier dans la gorge que dans les genoux ! Tarif majoré !",
    winOutcome: {
      summary: '-25 % sur la prochaine forge d’arme et +10 % de Brisure pour la prochaine sortie.',
      priceModDelta: -0.25,
      bonusBreakPct: 10,
      grantGlobalBuff: 'verbe_tranchant',
    },
    loseOutcome: {
      summary: '+20 % sur le coût de forge et « Risée du Port ».',
      priceModDelta: 0.2,
      grantGlobalBuff: 'risee_du_port',
    },
  },

  soazig: {
    id: 'soazig',
    name: 'Soazig la Contrebandière',
    shortName: 'Soazig',
    epithet: 'Corsaire effrontée de la jetée',
    tier: 'port',
    locationLabel: 'Jetée de Ker-Ys',
    zoneId: 'crozon_rade',
    anchorId: 'npc_soazig',
    playableInSlice: true,
    portraitPath: 'npcs/soazig/portrait.webp',
    tokenPath: 'npcs/soazig/token.webp',
    accentColor: '#5db9c7',
    voice: 'Arrogante, gouailleuse, rapide comme un grain d’ouest, vendrait sa propre voile pour un gramme d’Essence d’Ys.',
    services: ['rumors'],
    preferredAngles: ['mer', 'superstition'],
    weakSpots: [
      {
        id: 'peur_yeun_elez',
        label: 'Terreur du Yeun Elez',
        clueText: "La brave corsaire d'Iroise blêmit dès qu'on prononce le nom du Yeun Elez et des marais noirs du Youdig.",
        angle: 'superstition',
        sourceHint: 'Joute gagnée contre Gwenola du Fanal.',
      },
    ],
    classBiases: {
      'garde-menhir': 'Se moque de ton pas lourd qui réveille les douaniers.',
      'passeur-ecume': 'Te traite de « rival à petite voile » et surveille ton butin.',
      'barde-tisseur': 'T’appelle « le grillon des quais ».',
      'ombrier-yeun': 'Te jette des regards terrifiés qu’elle cache sous des insultes.',
    },
    openingLine: "T'as déjà senti le sel d'une vraie prise, ou tu ramasses encore des galets pour ta grand-mère ?",
    volleys: [
      {
        id: 'soazig_v1',
        text: "Le temps que tu déplies ta rame, j'ai déjà vidé deux épaves et revendu le goudron !",
        angle: 'mer',
      },
      {
        id: 'soazig_v2',
        text: "Moi, j'ai pas peur des brumes — je ris au nez du Voile et je lui pique ses bouées !",
        angle: 'superstition',
        weakSpotId: 'peur_yeun_elez',
      },
      {
        id: 'soazig_v3',
        text: "T'as le courage d'un bigorneau quand la marée descend, mon pauvre veilleur.",
        angle: 'courage',
        weakSpotId: 'peur_yeun_elez',
      },
    ],
    winReply: "Cesse... cesse de parler de cette tourbe maudite ! Tiens, prends ma part d'épave et la carte du récif, qu'on soit quittes !",
    loseReply: "Trop lent, trop mou ! Je vais repêcher tes coffres avant toi et te laisser un joli mot salé !",
    winOutcome: {
      summary: '+20 % d’Essence sur les épaves maritimes, révèle « Épave d’Iroise » et offre « Récif de Soazig ».',
      bonusSalvagePct: 20,
      grantCardIds: ['recif_de_soazig'],
      revealSecretPin: 'wreck_iroise',
      grantGlobalBuff: 'verbe_tranchant',
    },
    loseOutcome: {
      summary: 'Soazig se moque de vous sur le quai (« Risée du Port »).',
      grantGlobalBuff: 'risee_du_port',
    },
  },

  loic: {
    id: 'loic',
    name: 'Loïc le Sonneur-Ivre',
    shortName: 'Loïc',
    epithet: 'Rimeur des pintes de L’Ancre d’Ys',
    tier: 'port',
    locationLabel: "Taverne de L'Ancre d'Ys",
    zoneId: 'crozon_rade',
    insidePlateId: 'yann_tavern',
    anchorId: 'npc_loic',
    playableInSlice: true,
    portraitPath: 'npcs/loic/portrait.webp',
    tokenPath: 'npcs/loic/token.webp',
    accentColor: '#c9a645',
    voice: 'Poète imbibé à la langue affûtée, assène des rimes bancales sur le cidre, le sel et les noyés.',
    services: ['rumors'],
    preferredAngles: ['orgueil', 'superstition'],
    weakSpots: [
      {
        id: 'rime_bancale',
        label: 'La rime qui boite',
        clueText: "Loïc perd toute sa superbe dès qu'on retourne ses rimes maritimes avec une sombre image d'Ys la noyée.",
        angle: 'orgueil',
        sourceHint: 'Écouter ses couplets à la taverne.',
      },
    ],
    classBiases: {
      'garde-menhir': 'Tente de faire rimer « menhir » avec « faire sourire » — pathétique.',
      'passeur-ecume': 'Chante tes naufrages imaginaires avec un luth désaccordé.',
      'barde-tisseur': 'Voit en toi son pire cauchemar : un vrai poète sobre.',
      'ombrier-yeun': 'Bégaye dès que ta rime parle de cimetière et d’Ys.',
    },
    openingLine: "Ho ! Qu'un rimeur s'approche, que la pinte mousse, et que la langue s'émousse !",
    volleys: [
      {
        id: 'loic_v1',
        text: "Ta mine est si pâle sur ce banc de chêne, qu'on croirait un maquereau qui sèche dans la plaine !",
        angle: 'orgueil',
        weakSpotId: 'rime_bancale',
      },
      {
        id: 'loic_v2',
        text: "Tu trembles au glas comme un chien sous l'orage, sans un seul bon vers pour sauver ton naufrage !",
        angle: 'superstition',
        weakSpotId: 'rime_bancale',
      },
      {
        id: 'loic_v3',
        text: "Paie-moi donc un bol avant que je te chante, l'histoire de ta barbe et de ta nef flottante !",
        angle: 'radinerie',
      },
    ],
    winReply: "Oh... oh la claque en alexandrins noirs ! Je m'incline ! Tiens, grave ces deux réparties dans ton carnet !",
    loseReply: "Et pan ! La rime a sonné ! Verse-moi un cidre ou une pomme, perdant magnifique !",
    winOutcome: {
      summary: 'Enseigne 2 Cartes de Répartie permanentes et octroie « Verbe Tranchant » immédiatement.',
      grantCardIds: ['glas_de_loic', 'cimetiere_des_rimes'],
      grantGlobalBuff: 'verbe_tranchant',
    },
    loseOutcome: {
      summary: 'Offre une tournée (-1 Pomme ou Cidre si possédé) et « Risée du Port ».',
      loseAppleOrCider: true,
      grantGlobalBuff: 'risee_du_port',
    },
  },

  rozenn: {
    id: 'rozenn',
    name: 'Rozenn la Poissonnière',
    shortName: 'Rozenn',
    epithet: 'Gazette vivante du quai de Ker-Ys',
    tier: 'port',
    locationLabel: 'Quai de Ker-Ys',
    zoneId: 'crozon_rade',
    anchorId: 'npc_rozenn',
    playableInSlice: true,
    portraitPath: 'npcs/rozenn/portrait.webp',
    tokenPath: 'npcs/rozenn/token.webp',
    accentColor: '#98a6b5',
    voice: 'Langue de fer du marché aux poissons, sait tous les secrets du port et hurle plus fort que la mouette.',
    services: ['rumors'],
    preferredAngles: ['radinerie', 'orgueil'],
    weakSpots: [
      {
        id: 'poisson_pas_frais',
        label: 'Le merlu de la veille',
        clueText: "Rozenn vend parfois des raies de l'avant-veille sous des lits d'algues fraîches ; l'accuser de sentir la marée basse la fait craquer.",
        angle: 'radinerie',
        sourceHint: 'Regarder ses paniers près du quai.',
      },
    ],
    classBiases: {
      'garde-menhir': 'Dit que tu sens la pierre humide plus fort que ses casiers.',
      'passeur-ecume': 'T’appelle « le pêcheur d’eau douce ».',
      'barde-tisseur': 'Dit que ses sardines sifflent mieux que toi.',
      'ombrier-yeun': 'Craint que tu fasses tourner le poisson en un regard.',
    },
    openingLine: "Quoi ? Tu viens acheter du frais ou juste traîner tes bottes dans ma saumure ?",
    volleys: [
      {
        id: 'rozenn_v1',
        text: "Mes raies sont fraîches du matin, alors que ton esprit sent déjà le varech pourri !",
        angle: 'radinerie',
        weakSpotId: 'poisson_pas_frais',
      },
      {
        id: 'rozenn_v2',
        text: "J'en sais plus sur ce port que tous les beaux messieurs qui jouent les héros sous le crachin !",
        angle: 'orgueil',
      },
      {
        id: 'rozenn_v3',
        text: "T'as la gueule d'un goéland à jeun devant un panier vide !",
        angle: 'mer',
        weakSpotId: 'poisson_pas_frais',
      },
    ],
    winReply: "Chut ! Baisse le ton sur mes merlus ! Allez, approche : je te livre les deux gros secrets de Yann et de Gwenole...",
    loseReply: "Va jouer avec les crustacés, blanc-bec ! Tout le quai va rire de toi jusqu'à demain !",
    winOutcome: {
      summary: 'Révèle les failles de Yann et Gwenole, et offre « Gueule de Raie ».',
      grantCardIds: ['gueule_de_raie'],
      revealWeakSpots: [
        { npcId: 'yann', weakSpotId: 'tanguy_peur_large' },
        { npcId: 'gwenole', weakSpotId: 'faux_loup_de_mer' },
      ],
      grantGlobalBuff: 'verbe_tranchant',
    },
    loseOutcome: {
      summary: '« Risée du Port » sur votre prochaine sortie.',
      grantGlobalBuff: 'risee_du_port',
    },
  },

  corentin: {
    id: 'corentin',
    name: 'Corentin le Charpentier',
    shortName: 'Corentin',
    epithet: 'Calfat bourru de la cale sèche',
    tier: 'port',
    locationLabel: 'Cale de Ker-Ys',
    zoneId: 'crozon_rade',
    anchorId: 'npc_corentin',
    playableInSlice: true,
    portraitPath: 'npcs/corentin/portrait.webp',
    tokenPath: 'npcs/corentin/token.webp',
    accentColor: '#9c7852',
    voice: 'Artisan sec et râleur, sent le goudron de pin, méprise tout ce qui n’est pas chevillé d’équerre.',
    services: ['repair'],
    preferredAngles: ['mer', 'radinerie'],
    weakSpots: [
      {
        id: 'calfater_tordu',
        label: 'Bordage de travers',
        clueText: "Corentin a jadis cloué un bordage à l'envers sur la chaloupe du recteur — la barque a coulé devant tout le village.",
        angle: 'mer',
        sourceHint: 'Remarquer les coins tordus sur la cale.',
      },
    ],
    classBiases: {
      'garde-menhir': 'Pense que tu vas enfoncer ses planches neuves rien qu’en montant.',
      'passeur-ecume': 'S’indigne de l’état des membrures que tu lui ramènes.',
      'barde-tisseur': 'Dit que tes poèmes bouchent moins bien les fentes que l’étoupe.',
      'ombrier-yeun': 'Craint que le bois vert ne pourrisse sous ta cape.',
    },
    openingLine: "Montre ta coque, que je compte combien de récifs t'as embrassés aujourd'hui.",
    volleys: [
      {
        id: 'corentin_v1',
        text: "Ton bordage est plus tordu que le sourire d'un percepteur ! Comment t'es revenu entier ?",
        angle: 'mer',
        weakSpotId: 'calfater_tordu',
      },
      {
        id: 'corentin_v2',
        text: "L'étoupe et le brai coûtent cher quand on pilote comme un boulet de granit !",
        angle: 'radinerie',
      },
      {
        id: 'corentin_v3',
        text: "Un bon calfat sait reconnaître un manche à balai quand il en voit un à la barre.",
        angle: 'orgueil',
        weakSpotId: 'calfater_tordu',
      },
    ],
    winReply: "Bon Dieu... t'étais même pas né quand la chaloupe du recteur a coulé ! Tiens, je te répare gratos — et au fait, Erwan a fendu son enclume...",
    loseReply: "T'as autant de métier qu'une huître ! Ça te fera vingt pour cent de plus sur le goudron !",
    winOutcome: {
      summary: 'Réparation gratuite de la coque, -25 % sur les futures réparations et révèle la faille d’Erwan.',
      priceModDelta: -0.25,
      freeHullRepair: true,
      revealWeakSpots: [{ npcId: 'erwan', weakSpotId: 'enclume_fendue' }],
      grantGlobalBuff: 'verbe_tranchant',
    },
    loseOutcome: {
      summary: '+20 % sur les réparations de coque et « Risée du Port ».',
      priceModDelta: 0.2,
      grantGlobalBuff: 'risee_du_port',
    },
  },

  gwenola: {
    id: 'gwenola',
    name: 'Gwenola du Fanal',
    shortName: 'Gwenola',
    epithet: 'Gardienne du feu de la Chapelle',
    tier: 'port',
    locationLabel: 'Fanal de la Chapelle',
    zoneId: 'crozon_rade',
    anchorId: 'fanal_gwenola',
    playableInSlice: true,
    portraitPath: 'npcs/gwenola/portrait.webp',
    tokenPath: 'npcs/gwenola/token.webp',
    accentColor: '#76e2d6',
    voice: 'Ironie froide et lucide de veilleuse nocturne, parle peu mais frappe là où la brume fait mal.',
    services: ['chart', 'rumors'],
    preferredAngles: ['superstition', 'courage'],
    weakSpots: [
      {
        id: 'fanal_eteint',
        label: 'La nuit du fanal mort',
        clueText: "Une nuit de grain, Gwenola s'est assoupie et a laissé mourir le fanal ; personne ne doit savoir qu'elle redoute le noir d'Ys.",
        angle: 'superstition',
        sourceHint: 'Table du Voile Salin sur le Promontoire du Menhir.',
      },
    ],
    classBiases: {
      'garde-menhir': 'Note que le granit attire la foudre autant que la brume.',
      'passeur-ecume': 'Respecte ceux qui regardent la flamme avant la vague.',
      'barde-tisseur': 'Te prie de chanter bas pour ne pas éteindre la mèche.',
      'ombrier-yeun': 'Te scrute longuement — sait que ta lanterne luit en vert pâle.',
    },
    openingLine: "Si ton huile faiblit dans la passe, c'est mon feu qui compte — pas ton orgueil.",
    volleys: [
      {
        id: 'gwenola_v1',
        text: "Le noir du large avale vite ceux qui prétendent veiller sans jamais fermer l'œil.",
        angle: 'superstition',
        weakSpotId: 'fanal_eteint',
      },
      {
        id: 'gwenola_v2',
        text: "Tu te crois brave parce que tu portes une lanterne ? Essaie sans flamme, sous le glas !",
        angle: 'courage',
        weakSpotId: 'fanal_eteint',
      },
      {
        id: 'gwenola_v3',
        text: "Ton compas hésite autant que ton regard quand le brouillard se referme sur la rade.",
        angle: 'mer',
      },
    ],
    winReply: "Silence... garde cette nuit pour toi. Voici la cache spectrale et le chenal sûr — et Soazig tremble devant le Yeun Elez.",
    loseReply: "Va reprendre ton souffle dans le crachin. La brume vient de devenir plus lourde à tes trousses.",
    winOutcome: {
      summary: 'Révèle la cache spectrale de la Chapelle, le chenal sûr, la faille de Soazig et offre « Fanal de Brume ».',
      grantCardIds: ['fanal_de_brume'],
      revealSecretPin: 'spectral_cache_chapel',
      revealWeakSpots: [{ npcId: 'soazig', weakSpotId: 'peur_yeun_elez' }],
      grantGlobalBuff: 'verbe_tranchant',
    },
    loseOutcome: {
      summary: '+10 % de pression du Voile et « Risée du Port ».',
      veilNotePct: 10,
      grantGlobalBuff: 'risee_du_port',
    },
  },

  malo: {
    id: 'malo',
    name: 'Malo le Naufrageur',
    shortName: 'Malo',
    epithet: 'Pilleur d’épaves de la cale de Pen-Hir',
    tier: 'port',
    locationLabel: 'Cale de Pen-Hir',
    zoneId: 'pen_hir',
    anchorId: 'npc_malo',
    playableInSlice: true,
    portraitPath: 'npcs/malo/portrait.webp',
    tokenPath: 'npcs/malo/token.webp',
    accentColor: '#5c8f99',
    voice:
      'Gueule salée et gouailleuse de vieux naufrageur de Pen-Hir, traîne sa gaffe entre les caisses échouées, soupèse tout au poids du cuivre et du suif.',
    services: ['rumors', 'repair'],
    preferredAngles: ['mer', 'radinerie'],
    weakSpots: [
      {
        id: 'pilleur_de_gris',
        label: 'Le pilleur de brume grise',
        clueText:
          "Malo jure devant les gardes-côtes ne ramasser que du bois mort, mais sa cabane regorge de barriques d'Iroise éventrées avant la marée basse.",
        angle: 'radinerie',
        sourceHint: 'Sa gaffe poissée de sel près de la cale de Pen-Hir ou les confidences de Nolwenn.',
      },
    ],
    classBiases: {
      'garde-menhir': 'Jauge ton armure comme un bloc de granit bon à couler un cotre.',
      'passeur-ecume': 'Flatte ton pied marin tout en louchant sur le contenu de ta cale.',
      'barde-tisseur': 'Ricane devant tes chants : seuls le cuivre et l’étoupe font vivre un homme.',
      'ombrier-yeun': 'Recule d’un pas dès que ton falot verdit et serre son crochet de fer.',
    },
    openingLine:
      "T'as réussi à passer le suroît sans y laisser ta quille ? Approche, la mer de Pen-Hir laisse toujours traîner ce qu'elle casse.",
    ambientCrowdLine:
      'Le vent claque les cordages de la cale tandis que deux pilleurs écoutent…',
    volleys: [
      {
        id: 'malo_v1',
        text: "Tes bordages sentent la réparation d'auberge — ici les Tas de Pois mangent les barques au petit déjeuner !",
        angle: 'mer',
        weakSpotId: 'pilleur_de_gris',
      },
      {
        id: 'malo_v2',
        text: "Si tu cherches du cuivre gratis, va donc le repêcher toi-même dans le gris — moi je fais pas la charité aux mouettes !",
        angle: 'radinerie',
        weakSpotId: 'pilleur_de_gris',
      },
      {
        id: 'malo_v3',
        text: "Encore un fier-à-bras de la rade qui confond l'écume blanche avec un drap repassé.",
        angle: 'courage',
      },
    ],
    winReply:
      "Oh, ferme-la sur les barriques de la brume grise ! Tiens, prends ma gaffe, ma réparation gratos et le point exact de l'épave des Tas de Pois — et Nolwenn a hissé le fanion pour une baleine échouée !",
    loseReply:
      "Ha ! T'as la langue aussi molle qu'un filet pourri ! Le brai et les clous viennent de prendre vingt pour cent !",
    winOutcome: {
      summary:
        "Révèle « Épave des Abysses de Pen-Hir », la faille de Nolwenn, répare la coque gratos (-25 % ensuite) et offre « Gaffe de Pilleur ».",
      priceModDelta: -0.25,
      freeHullRepair: true,
      grantCardIds: ['gaffe_du_naufrageur'],
      revealSecretPin: 'salvage_pen_hir_abyss',
      revealWeakSpots: [{ npcId: 'nolwenn', weakSpotId: 'fanion_brise' }],
      grantGlobalBuff: 'verbe_tranchant',
    },
    loseOutcome: {
      summary: '+20 % sur les réparations de coque à Pen-Hir et « Risée du Port ».',
      priceModDelta: 0.2,
      grantGlobalBuff: 'risee_du_port',
    },
  },

  nolwenn: {
    id: 'nolwenn',
    name: "Nolwenn la Vigie de l'Iroise",
    shortName: 'Nolwenn',
    epithet: 'Guetteuse des Tas de Pois et garde du chenal',
    tier: 'master',
    locationLabel: 'Vigie de Pen-Hir',
    zoneId: 'pen_hir',
    anchorId: 'npc_nolwenn',
    insidePlateId: 'pen_hir_cliffs',
    playableInSlice: true,
    portraitPath: 'npcs/nolwenn/portrait.webp',
    tokenPath: 'npcs/nolwenn/token.webp',
    accentColor: '#d6a45b',
    voice:
      'Voix sèche et tranchante comme le grésil d’Iroise, parole rare de vieille guetteuse qui connaît chaque aiguille de grès et ne supporte pas les vantards.',
    services: ['chart', 'contracts'],
    preferredAngles: ['courage', 'superstition'],
    weakSpots: [
      {
        id: 'fanion_brise',
        label: 'Le fanion brisé',
        clueText:
          "Un soir de grain sur les Tas de Pois, Nolwenn a hissé le fanion de détresse pour une simple baleine échouée — tout Camaret lui rappelle son œil de verre.",
        angle: 'orgueil',
        sourceHint: 'Bornage de Pen-Hir ou joute gagnée contre Malo le Naufrageur.',
      },
    ],
    classBiases: {
      'garde-menhir': 'Approuve le poids de ton bras mais prévient que la falaise glisse sous le fer.',
      'passeur-ecume': 'Respecte un vrai barreur, à condition qu’il lise les aiguilles avant le ressac.',
      'barde-tisseur': 'Te tolère si ton chant apaise le vent au lieu de couvrir le bruit du grain.',
      'ombrier-yeun': 'Salue ton flair pour la brume pâle — reconnaît celles et ceux qui marchent près du seuil.',
    },
    openingLine:
      "Le vent d'ouest coupe la voix ici. Montre-moi si t'as les yeux d'un guetteur ou le cœur d'un fuyard de quai.",
    ambientCrowdLine:
      'La rafale hurle contre le fanal de la vigie — les Tas de Pois résonnent en contrebas…',
    volleys: [
      {
        id: 'nolwenn_v1',
        text: "J'ai vu dix capitaines blêmir devant les Tas de Pois avant même que la brume ne touche leurs bottes.",
        angle: 'courage',
        weakSpotId: 'fanion_brise',
      },
      {
        id: 'nolwenn_v2',
        text: "Quand les aiguilles sifflent dans le noir, ce sont les vieilles peurs qui remontent le sentier — et pas ton courage.",
        angle: 'superstition',
        weakSpotId: 'fanion_brise',
      },
      {
        id: 'nolwenn_v3',
        text: "Ma longue-vue voit plus loin par brouillard épais que ton orgueil en plein midi.",
        angle: 'orgueil',
      },
    ],
    winReply:
      "Assez... cette baleine ne devait jamais quitter Camaret. Prends mes relevés : le Sceau de Pen-Hir attend tout en haut du promontoire, et une cache luit sous les fougères.",
    loseReply:
      "Rentre te chauffer chez Malo. Ici la falaise garde ses secrets, et le grain vient de serrer la gorge du chenal.",
    winOutcome: {
      summary:
        "Révèle le Sceau de Pen-Hir et la Cache Spectrale de la Vigie, +12 % de Brisure et offre « Longue-Vue Fêlée ».",
      priceModDelta: -0.2,
      bonusBreakPct: 12,
      grantCardIds: ['longue_vue_iroise'],
      revealSecretPin: 'pen_hir_seal_clue',
      revealSecretPins: ['pen_hir_seal_clue', 'spectral_cache_pen_hir'],
      grantGlobalBuff: 'verbe_tranchant',
    },
    loseOutcome: {
      summary: '+20 % sur les relevés de vigie, +10 % de pression du Voile et « Risée du Port ».',
      priceModDelta: 0.2,
      veilNotePct: 10,
      grantGlobalBuff: 'risee_du_port',
    },
  },

  // Post-Slice Expansion NPC
  ronan: {
    id: 'ronan',
    name: 'Frère Ronan',
    shortName: 'Ronan',
    epithet: 'Ermite du Mont Saint-Michel de Brasparts',
    tier: 'sanctuary',
    locationLabel: 'Chapelle de Brasparts (Post-Slice)',
    zoneId: 'brasparts',
    anchorId: 'npc_ronan',
    playableInSlice: false,
    portraitPath: 'npcs/yann/portrait.webp',
    tokenPath: 'npcs/yann/token.webp',
    accentColor: '#e2c56b',
    voice: 'Ironie monastique sèche, érudit des stèles du Finistère et du glas d’airain.',
    services: ['sanctuary', 'rumors'],
    preferredAngles: ['superstition', 'orgueil'],
    weakSpots: [
      {
        id: 'orgueil_cloche',
        label: 'La cloche muette',
        clueText: "Ronan prêche l'humilité mais surveille son airain plus jalousement qu'un seigneur son or.",
        angle: 'orgueil',
        sourceHint: 'Linteau de Saint-Michel.',
      },
    ],
    classBiases: {
      'garde-menhir': 'Salue la patience de la pierre.',
      'passeur-ecume': 'S’étonne de voir du sel sur son dôme.',
      'barde-tisseur': 'Préfère le bronze aux cordes profanes.',
      'ombrier-yeun': 'Accueille son frère du seuil avec gravité.',
    },
    openingLine: "Que la paix des hauteurs soit avec toi — même si ta langue, elle, sent encore la taverne.",
    volleys: [
      {
        id: 'ronan_v1',
        text: "Le bruit du monde monte bien haut, mais l'airain de Saint-Michel ne tremble pas devant les coqs de port.",
        angle: 'orgueil',
        weakSpotId: 'orgueil_cloche',
      },
      {
        id: 'ronan_v2',
        text: "Tu cherches des signes dans l'écume comme un moine novice dans la mousse de bière.",
        angle: 'superstition',
      },
    ],
    winReply: "Bien vu, pèlerin... l'humilité est une cloche difficile à sonner. Que ma bénédiction t'abrite du Voile.",
    loseReply: "Prie en silence, mon enfant : parfois le calme vaut mieux qu'une mauvaise pique.",
    winOutcome: {
      summary: 'Bénédiction du sanctuaire et « Verbe Tranchant ».',
      grantGlobalBuff: 'verbe_tranchant',
    },
    loseOutcome: {
      summary: 'Aucune bénédiction supplémentaire.',
    },
  },
};

export const SLICE_NPC_IDS: ReadonlyArray<NpcId> = [
  'yann',
  'katell',
  'gwenole',
  'erwan',
  'soazig',
  'loic',
  'rozenn',
  'corentin',
  'gwenola',
  'malo',
  'nolwenn',
];

export const ALL_NPC_IDS: ReadonlyArray<NpcId> = [...SLICE_NPC_IDS, 'ronan'];

export function createInitialNpcRuntimeState(id: NpcId): NpcRuntimeState {
  return {
    id,
    reputation: id === 'katell' ? 12 : id === 'yann' ? -6 : id === 'nolwenn' ? -4 : 0,
    mood: id === 'katell' ? 'amused' : id === 'yann' || id === 'nolwenn' ? 'wary' : 'smug',
    roastWins: 0,
    roastLosses: 0,
    lastDuelCycle: -1,
    knownWeakSpots: [],
    activePriceMod: 1.0,
    unlockedSecret: false,
  };
}

export function createInitialNpcsMap(): Record<NpcId, NpcRuntimeState> {
  return {
    yann: createInitialNpcRuntimeState('yann'),
    katell: createInitialNpcRuntimeState('katell'),
    gwenole: createInitialNpcRuntimeState('gwenole'),
    erwan: createInitialNpcRuntimeState('erwan'),
    soazig: createInitialNpcRuntimeState('soazig'),
    loic: createInitialNpcRuntimeState('loic'),
    rozenn: createInitialNpcRuntimeState('rozenn'),
    corentin: createInitialNpcRuntimeState('corentin'),
    gwenola: createInitialNpcRuntimeState('gwenola'),
    malo: createInitialNpcRuntimeState('malo'),
    nolwenn: createInitialNpcRuntimeState('nolwenn'),
    ronan: createInitialNpcRuntimeState('ronan'),
  };
}
