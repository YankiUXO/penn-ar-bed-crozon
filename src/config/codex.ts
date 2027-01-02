import type { CombatDomainId } from './combatSnapshot';
import {
  CONSUMABLES_CATALOG,
  type ConsumableId,
} from './consumables';
import {
  ESSENCE_YS_META,
  FORAGE_MATERIAL_LIST,
  FORAGE_NODES,
  type ForageMaterialId,
  type ResourceId,
} from './foraging';
import {
  NPC_PROFILES,
  type NpcProfile,
  type NpcServiceId,
  type RoastAngle,
  SLICE_NPC_IDS,
} from './npcProfiles';
import {
  FACTIONS_CATALOG,
  FACTION_IDS,
  type FactionId,
} from './quests';
import type { AfflictionId } from './relics';
import {
  type EnemyArchetypeId,
  LORE_STELES,
  type LoreSteleId,
  type NpcId,
  ZONES,
  type ZoneId,
} from './worldContract';

// ============================================================================
// PENN-AR-BED — BESTIARY, HERBARIUM, LORE & NPC SOCIAL CODEX (Phase 2.3)
// 100% pure TypeScript — zero Zustand, Three.js, DOM, or audio dependencies.
// ============================================================================

export type BestiaryEntryId =
  | EnemyArchetypeId
  | 'gardien_bouee_ys'
  | 'sentinelle_pen_hir';

export type HerbariumEntryId =
  | ForageMaterialId
  | 'essence_ys'
  | 'cidre_ker_ys'
  | 'baume_tourbe'
  | 'huile_lanterne'
  | 'sel_iroise_consacre';

export type HerbariumUsageKind = 'cuisine' | 'alchimie' | 'forge' | 'combat';

export type CodexLoreKind = 'stele' | 'place' | 'faction';

export interface CombatDomainMeta {
  id: CombatDomainId;
  name: string;
  accentColor: string;
  shortEffect: string;
}

export const COMBAT_DOMAIN_META: Record<CombatDomainId, CombatDomainMeta> = {
  granit: {
    id: 'granit',
    name: 'Granit',
    accentColor: '#c29b61',
    shortEffect: 'Brisure lourde, fend Carapace de Quartz, applique Fissuré.',
  },
  ecume: {
    id: 'ecume',
    name: 'Écume',
    accentColor: '#48c6d8',
    shortEffect: 'Applique Trempé / Sel, prépare Arc d’Iroise et Fracassement.',
  },
  tempete: {
    id: 'tempete',
    name: 'Tempête',
    accentColor: '#7eb8ff',
    shortEffect: 'Coups rapides, étourdissement, arc électrique sur cible Trempée.',
  },
  foyer: {
    id: 'foyer',
    name: 'Foyer',
    accentColor: '#ef8636',
    shortEffect: 'Purification contre le Voile et morts-vivants, Brûlure du Foyer.',
  },
  voile: {
    id: 'voile',
    name: 'Voile',
    accentColor: '#a78bfa',
    shortEffect: "Perforation runique, pose Marque de l'Annwn et altérations spectrales.",
  },
};

export interface CodexBestiaryEntry {
  id: BestiaryEntryId;
  archetypeId?: EnemyArchetypeId;
  name: string;
  subtitle: string;
  tier: 'common' | 'elite' | 'boss';
  weakDomains: ReadonlyArray<CombatDomainId>;
  resistDomains: ReadonlyArray<CombatDomainId>;
  afflictionId?: AfflictionId;
  breakTip: string;
  parryTip: string;
  drops: ReadonlyArray<string>;
  zoneIds: ReadonlyArray<ZoneId>;
  lore: string;
}

export interface CodexHerbariumEntry {
  id: HerbariumEntryId;
  kind: 'material' | 'essence' | 'consumable';
  sourceId: ResourceId | ConsumableId;
  name: string;
  shortLabel: string;
  zoneIds: ReadonlyArray<ZoneId>;
  harvestHint: string;
  usages: ReadonlyArray<HerbariumUsageKind>;
  usageDetails: string;
  description: string;
  lore: string;
  accentColor: string;
}

export interface CodexLoreEntry {
  id: string;
  kind: CodexLoreKind;
  title: string;
  subtitle: string;
  zoneId?: ZoneId;
  steleId?: LoreSteleId;
  factionId?: FactionId;
  revealsWeakSpot?: { npcId: NpcId; weakSpotId: string };
  body: string;
  accentColor: string;
}

export interface CodexNpcSocialClue {
  id: string;
  label: string;
  clueText: string;
  angle: RoastAngle;
  sourceHint: string;
}

export interface CodexNpcEntry {
  id: NpcId;
  name: string;
  shortName: string;
  role: string;
  tier: NpcProfile['tier'];
  locationLabel: string;
  zoneId: ZoneId;
  factionId: FactionId | null;
  services: ReadonlyArray<NpcServiceId>;
  portraitPath: string;
  accentColor: string;
  weakAngles: ReadonlyArray<RoastAngle>;
  socialClues: ReadonlyArray<CodexNpcSocialClue>;
  voiceSummary: string;
}

export interface CodexState {
  discoveredBestiaryIds: string[];
  defeatedCounts: Record<string, number>;
  discoveredHerbIds: string[];
  discoveredLoreIds: string[];
  discoveredNpcIds: string[];
  discoveredNpcClues: Record<string, string[]>;
}

export interface CodexSectionStats {
  discovered: number;
  total: number;
  percent: number;
}

export interface CodexStats {
  bestiary: CodexSectionStats;
  herbarium: CodexSectionStats;
  lore: CodexSectionStats;
  npcs: CodexSectionStats;
  npcClues: CodexSectionStats;
  overall: CodexSectionStats;
  totalDefeated: number;
}

// ============================================================================
// 1. BESTIARY CATALOG — CROZON & PEN-HIR ENEMIES + SEA/SEAL GUARDIANS
// ============================================================================

export const CODEX_BESTIARY: ReadonlyArray<CodexBestiaryEntry> = [
  {
    id: 'garde_cairn',
    archetypeId: 'garde_cairn',
    name: 'Garde-Cairn',
    subtitle: 'Sentinelle de Granit & Quartz',
    tier: 'common',
    weakDomains: ['granit', 'tempete'],
    resistDomains: ['voile', 'ecume'],
    afflictionId: 'carapace_quartz',
    breakTip:
      "Protégé par Carapace de Quartz (-45 % dégâts PV) et couvre ses alliés. Fendez sa posture (86 Brisure) avec du Sel d'Iroise, Séisme des Alignements ou une attaque de domaine Granit.",
    parryTip:
      "Ses frappes lourdes (« Heurt de Granit », « Chute du Dolmen ») comportent des feintes lentes : attendez le flash d'impact pour parer, puis esquivez le second temps écarlate de « Fissure de Quartz ».",
    drops: ['Sel d’Iroise', 'Tourbe Noire', 'Essence d’Ys', '28–42 Écus'],
    zoneIds: ['crozon_rade', 'pen_hir', 'yeun_elez', 'roch_ruz'],
    lore:
      "Amas de pierres funéraires relevé par la marée du Voile. Tant que sa carapace de quartz tient bon, il interpose son bouclier minéral devant les spectres plus fragiles.",
  },
  {
    id: 'hurleur_voile',
    archetypeId: 'hurleur_voile',
    name: 'Hurleur du Voile',
    subtitle: 'Plainte Spectrale des Landes & Récifs',
    tier: 'common',
    weakDomains: ['foyer', 'granit'],
    resistDomains: ['voile'],
    afflictionId: 'froid_marais',
    breakTip:
      "Cible prioritaire dès qu'il prépare son chant de renfort pour ses alliés. Les compétences de Foyer (Purification) et les frappes brisantes interrompent son incantation.",
    parryTip:
      "« Crissement du Voile » frappe en 2 temps réguliers faciles à parer ; sur « Plainte Écarlate », parez le premier temps puis esquivez impérativement le second.",
    drops: ['Bruyère de Crozon', 'Baume de Tourbe', 'Essence d’Ys', '22–36 Écus'],
    zoneIds: ['crozon_rade', 'pen_hir', 'yeun_elez', 'roch_ruz'],
    lore:
      "Écho des noyés qui hurlent dans le grain d'ouest. Son cri glace l'Élan des veilleurs imprudents et attise la fureur de toute la meute spectrale.",
  },
  {
    id: 'lame_brume',
    archetypeId: 'lame_brume',
    name: 'Lame-Brume',
    subtitle: "Duelliste d'Écume & de Brouillard",
    tier: 'common',
    weakDomains: ['foyer', 'tempete'],
    resistDomains: ['ecume', 'voile'],
    afflictionId: 'brulure_sel',
    breakTip:
      "Posture légère (64 Brisure) mais enchaîne très vite lorsqu'il combat aux côtés d'un autre spectre. Une contre-attaque après parade parfaite ou un sort de Tempête le brise net.",
    parryTip:
      "Cadence nerveuse ! Repérez la feinte d'ouverture de « Faux-Pas du Suroît » et esquivez dès le premier temps écarlate d'« Estoc Écarlate ».",
    drops: ['Huile de Lanterne', 'Sel d’Iroise', 'Essence d’Ys', '24–38 Écus'],
    zoneIds: ['crozon_rade', 'pen_hir', 'yeun_elez', 'roch_ruz'],
    lore:
      "Silhouette effilée qui surgit des bancs de brouillard le sabre haut. Elle glisse sur les embruns salés comme sur un pont de frégate engloutie.",
  },
  {
    id: 'boss_sonneur_ys',
    archetypeId: 'boss_sonneur_ys',
    name: "Le Sonneur Englouti d'Ys",
    subtitle: 'Boss d’Acte I · Gardien du Premier Glas',
    tier: 'boss',
    weakDomains: ['granit', 'foyer'],
    resistDomains: ['ecume', 'voile'],
    afflictionId: 'voile_airain',
    breakTip:
      "En Phase II, son Voile d'Airain réduit les dégâts subis de 40 % (atténué dès 4 reliques). Employez Sel d'Iroise, frappes de Granit ou purification de Foyer pour casser ses 120 points de posture et éliminez rapidement sa Lame-Brume invoquée.",
    parryTip:
      "Phase I : méfiez-vous du 2e temps feinté de « Glas d'Airain » et esquivez la finale de « Chaînes du Fond ». Phase II : « Carillon de l'Abîme » enchaîne 2 parades (avec feinte) suivies d'une esquive écarlate.",
    drops: ['Éclat du Menhir (Relique)', '5 Essences d’Ys', 'Sel d’Iroise', '150 Écus'],
    zoneIds: ['crozon_rade'],
    lore:
      "Colosse d'airain vert-de-grisé arraché aux beffrois engloutis de Ker-Ys. À chaque volée de son battant, les marées d'Iroise refluent et la passe vers Pen-Hir se referme.",
  },
  {
    id: 'gardien_bouee_ys',
    archetypeId: 'hurleur_voile',
    name: "Vigie de la Bouée-Cloche d'Ys",
    subtitle: 'Gardien Maritime · Rade de Crozon',
    tier: 'elite',
    weakDomains: ['tempete', 'foyer'],
    resistDomains: ['ecume', 'voile'],
    afflictionId: 'brulure_sel',
    breakTip:
      "Combattu sur le pont mouvant de la barque sous Brûlure de Sel : purgez l'affliction avec Baume de Tourbe ou Vague d'Iroise, puis déclenchez Arc d'Iroise (Tempête) sur ses spectres trempés.",
    parryTip:
      "Le tangage ne change pas la cadence des 2 temps parables du Hurleur et de la Lame-Brume : surveillez les coups écarlates synchronisés lorsque le couple agit de concert.",
    drops: ['3 Essences d’Ys', 'Sel d’Iroise', 'Huile de Lanterne', '95 Écus'],
    zoneIds: ['crozon_rade'],
    lore:
      "Ancrée au nord de la rade, la bouée-cloche sonne sans vent dès que l'écume bleuit. Elle attire une escorte spectrale chargée d'entraîner les barques vers les remous.",
  },
  {
    id: 'sentinelle_pen_hir',
    archetypeId: 'garde_cairn',
    name: 'Gardiens du Sceau de Pen-Hir',
    subtitle: "Triumvirat Élite · Sceau de l'Iroise",
    tier: 'elite',
    weakDomains: ['granit', 'tempete', 'foyer'],
    resistDomains: ['ecume', 'voile'],
    afflictionId: 'carapace_quartz',
    breakTip:
      "Trois archétypes complémentaires (Garde-Cairn, Hurleur du Voile, Lame-Brume) verrouillent le 1er Sceau. Fendez d'abord la Carapace du Garde-Cairn au Granit ou au Sel pour lever sa protection sur le Hurleur.",
    parryTip:
      "Enchaînement long sur les 3 ennemis : économisez un Baume ou une Huile de Lanterne pour élargir vos fenêtres de défense face aux feintes croisées du trio.",
    drops: ['Écaille de Pen-Hir (Relique)', '4 Essences d’Ys', '140 Écus'],
    zoneIds: ['pen_hir'],
    lore:
      "Dressées face aux aiguilles des Tas de Pois, ces trois sentinelles de grès, de sel et de brume scellent la première clef du Finistère contre l'éveil complet d'Ys.",
  },
  {
    id: 'spectre_voile',
    archetypeId: 'spectre_voile',
    name: 'Spectre du Voile',
    subtitle: 'Errant des Brèches Côtières',
    tier: 'common',
    weakDomains: ['foyer', 'granit'],
    resistDomains: ['voile'],
    breakTip:
      "Sensible à la purification de Foyer et aux brisures franches de Granit (72 Brisure). Ne le laissez pas accumuler ses marques spectrales.",
    parryTip:
      "« Griffe du Voile » est un coup simple direct ; « Faux d'Ys » enchaîne une parade suivie d'une esquive écarlate.",
    drops: ['Bruyère de Crozon', 'Essence d’Ys', '18–28 Écus'],
    zoneIds: ['crozon_rade', 'pen_hir'],
    lore:
      "Manifestation commune des failles de l'Annwn lorsque la pression du Voile atteint le stade du Grain ou du Glas.",
  },
  {
    id: 'ombre_ys',
    archetypeId: 'ombre_ys',
    name: "Ombre d'Ys",
    subtitle: 'Reflet Noyé des Dallettes',
    tier: 'common',
    weakDomains: ['foyer', 'tempete'],
    resistDomains: ['ecume', 'voile'],
    breakTip:
      "PV modestes mais esquive les coups mous : la lumière du Foyer et les attaques multi-temps de Tempête percent son voile sans peine.",
    parryTip:
      "Surveillez la feinte sur le second battement de « Souffle de l'Annwn » afin de déclencher une contre-attaque gratuite.",
    drops: ['Sel d’Iroise', 'Essence d’Ys', '20–30 Écus'],
    zoneIds: ['crozon_rade', 'pen_hir'],
    lore:
      "Silhouette d'encre salée qui imite la démarche des anciens habitants de Ker-Ys avant de fondre sur les lanternes affaiblies.",
  },
];

export const CODEX_BESTIARY_BY_ID: Record<string, CodexBestiaryEntry> = Object.fromEntries(
  CODEX_BESTIARY.map((e) => [e.id, e])
);

// ============================================================================
// 2. HERBARIUM & MATERIALS CATALOG — FORAGING + ESSENCE + CONSUMABLES
// ============================================================================

function getZonesForMaterial(materialId: ForageMaterialId): ZoneId[] {
  const seen = new Set<ZoneId>();
  for (const node of FORAGE_NODES) {
    if (node.materialId === materialId) {
      seen.add(node.zoneId);
    }
  }
  return Array.from(seen);
}

const MATERIAL_USAGE_META: Record<
  ForageMaterialId,
  { usages: ReadonlyArray<HerbariumUsageKind>; usageDetails: string }
> = {
  bruyere_crozon: {
    usages: ['alchimie', 'cuisine', 'forge'],
    usageDetails:
      "Alchimie (Cidre, Baume, Huile de Lanterne), infusions d'auberge et trempes runiques +1/+2/+3.",
  },
  tourbe_noire: {
    usages: ['alchimie', 'forge'],
    usageDetails:
      "Alchimie (Baume de Tourbe, Sel Consacré), gravures oghamiques de forge et amélioration du Grand Fanal.",
  },
  sel_iroise: {
    usages: ['cuisine', 'alchimie', 'forge'],
    usageDetails:
      "Cuisine bretonne (galettes, cotriade), Huile de Lanterne, Sel Consacré et trempe marine des armes et coques.",
  },
  pommes_ker_ys: {
    usages: ['cuisine', 'alchimie', 'forge'],
    usageDetails:
      "Cuisine & taverne (Cidre de Ker-Ys, Far Breton), distillation d'Huile de Lanterne et besace d'apothicaire.",
  },
};

export const CODEX_HERBARIUM: ReadonlyArray<CodexHerbariumEntry> = [
  ...FORAGE_MATERIAL_LIST.map((mat): CodexHerbariumEntry => ({
    id: mat.id,
    kind: 'material',
    sourceId: mat.id,
    name: mat.name,
    shortLabel: mat.shortLabel,
    zoneIds: getZonesForMaterial(mat.id),
    harvestHint: mat.regionHint,
    usages: MATERIAL_USAGE_META[mat.id].usages,
    usageDetails: MATERIAL_USAGE_META[mat.id].usageDetails,
    description: mat.description,
    lore: mat.loreHint,
    accentColor: mat.accentColor,
  })),
  {
    id: 'essence_ys',
    kind: 'essence',
    sourceId: 'essence_ys',
    name: ESSENCE_YS_META.name,
    shortLabel: ESSENCE_YS_META.shortLabel,
    zoneIds: ['crozon_rade', 'pen_hir', 'yeun_elez', 'roch_ruz'],
    harvestHint: ESSENCE_YS_META.sourceHint,
    usages: ['forge', 'alchimie'],
    usageDetails:
      "Forge runique (+1 → +5), gravure de runes de Domaine, améliorations du Havre et calcination du Sel d'Iroise Consacré.",
    description: ESSENCE_YS_META.description,
    lore:
      "Les anciens marins assurent que chaque larme d'Essence d'Ys conserve un reflet des vitraux engloutis sous la baie de Douarnenez.",
    accentColor: ESSENCE_YS_META.accentColor,
  },
  {
    id: 'cidre_ker_ys',
    kind: 'consumable',
    sourceId: 'cidre_ker_ys',
    name: CONSUMABLES_CATALOG.cidre_ker_ys.name,
    shortLabel: CONSUMABLES_CATALOG.cidre_ker_ys.shortLabel,
    zoneIds: ['crozon_rade'],
    harvestHint: 'Brassé au foyer de Katell (2 Pommes + 1 Bruyère) ou servi à L’Ancre d’Ys.',
    usages: ['cuisine', 'alchimie', 'combat'],
    usageDetails: CONSUMABLES_CATALOG.cidre_ker_ys.description,
    description: CONSUMABLES_CATALOG.cidre_ker_ys.description,
    lore:
      "Pressé à froid avec les petites pommes rousses du hameau — même si les mauvaises langues murmurent que Katell le coupe parfois d'eau de pluie.",
    accentColor: CONSUMABLES_CATALOG.cidre_ker_ys.accentColor,
  },
  {
    id: 'baume_tourbe',
    kind: 'consumable',
    sourceId: 'baume_tourbe',
    name: CONSUMABLES_CATALOG.baume_tourbe.name,
    shortLabel: CONSUMABLES_CATALOG.baume_tourbe.shortLabel,
    zoneIds: ['crozon_rade', 'pen_hir', 'yeun_elez'],
    harvestHint: 'Préparé en alchimie (2 Tourbe Noire + 1 Bruyère) ou trouvé sur les épaves.',
    usages: ['alchimie', 'combat'],
    usageDetails: CONSUMABLES_CATALOG.baume_tourbe.description,
    description: CONSUMABLES_CATALOG.baume_tourbe.description,
    lore:
      "Onguent épais qui sent la lande mouillée : les passeurs s'en enduisent les poignets pour étouffer les morsures de sel et de froid.",
    accentColor: CONSUMABLES_CATALOG.baume_tourbe.accentColor,
  },
  {
    id: 'huile_lanterne',
    kind: 'consumable',
    sourceId: 'huile_lanterne',
    name: CONSUMABLES_CATALOG.huile_lanterne.name,
    shortLabel: CONSUMABLES_CATALOG.huile_lanterne.shortLabel,
    zoneIds: ['crozon_rade', 'pen_hir'],
    harvestHint:
      "Distillée (2 Bruyère + 1 Pommes + 1 Sel), trouvée dans les caches spectrales ou gagnée auprès de Katell.",
    usages: ['alchimie', 'combat'],
    usageDetails: CONSUMABLES_CATALOG.huile_lanterne.description,
    description: CONSUMABLES_CATALOG.huile_lanterne.description,
    lore:
      "Une flamme claire qui perce le Crachin comme le Glas et affûte les réflexes du veilleur devant les feintes de l'Annwn.",
    accentColor: CONSUMABLES_CATALOG.huile_lanterne.accentColor,
  },
  {
    id: 'sel_iroise_consacre',
    kind: 'consumable',
    sourceId: 'sel_iroise' as ConsumableId,
    name: "Sel d'Iroise Consacré",
    shortLabel: 'Sel Consacré',
    zoneIds: ['crozon_rade', 'pen_hir'],
    harvestHint:
      "Calciné en alchimie (2 Sel d'Iroise + 1 Tourbe + 1 Essence d'Ys) ou récupéré sur l'Épave d'Iroise.",
    usages: ['alchimie', 'combat'],
    usageDetails: CONSUMABLES_CATALOG.sel_iroise.description,
    description: CONSUMABLES_CATALOG.sel_iroise.description,
    lore:
      "Cristaux gris recuits sur la tourbe et liés à l'Essence d'Ys : une poignée jetée au vent fait éclater Carapace de Quartz et Voile d'Airain.",
    accentColor: CONSUMABLES_CATALOG.sel_iroise.accentColor,
  },
];

export const CODEX_HERBARIUM_BY_ID: Record<string, CodexHerbariumEntry> = Object.fromEntries(
  CODEX_HERBARIUM.map((e) => [e.id, e])
);

// ============================================================================
// 3. LORE & PLACES CATALOG — ALL STELES + CROZON/PEN-HIR PLACES + 4 FACTIONS
// ============================================================================

const PLACE_LORE_ENTRIES: ReadonlyArray<CodexLoreEntry> = [
  {
    id: 'place_havre_ker_ys',
    kind: 'place',
    title: 'Havre de Ker-Ys',
    subtitle: 'Bourg Portuaire · Presqu’île de Crozon',
    zoneId: 'crozon_rade',
    body:
      "Dernier mouillage sûr au sud-ouest de la rade. Entre l'âtre de Katell, l'enclume d'Erwan, la cale sèche de Corentin et les pintes de L'Ancre d'Ys, les habitants guettent les marées noires avec gouaille et méfiance.",
    accentColor: '#e5a93c',
  },
  {
    id: 'place_ilot_chapelle',
    kind: 'place',
    title: 'Îlot de la Chapelle',
    subtitle: 'Fanal & Nef de Schiste · Rade Nord-Est',
    zoneId: 'crozon_rade',
    body:
      "Éperon d'ardoise battu d'écume où veillent Yann le Veilleur et Gwenola du Fanal. La nef effondrée garde l'autel oublié de Sainte-Marine et les amers permettant de franchir le suroît.",
    accentColor: '#76e2d6',
  },
  {
    id: 'place_promontoire_menhir',
    kind: 'place',
    title: 'Promontoire du Menhir & Dolmen',
    subtitle: 'Landes de Granit · Rade Nord-Ouest',
    zoneId: 'crozon_rade',
    body:
      "Plateau de bruyère couronné par un dolmen fendu, la Triade des pierres levées et le Grand Menhir Runique. C'est ici que le premier glas d'Ys a brisé le silence des landes.",
    accentColor: '#56e8dc',
  },
  {
    id: 'place_rade_crozon',
    kind: 'place',
    title: 'La Rade de Crozon',
    subtitle: 'Eaux Côtières · Passe de l’Iroise',
    zoneId: 'crozon_rade',
    body:
      "Bassin balayé par le Remous du Suroît et les bancs de brume dérivants. Sous les épaves et la Bouée-Cloche d'Ys dorment des caisses d'Essence et les routes secrètes des contrebandiers.",
    accentColor: '#5db9c7',
  },
  {
    id: 'place_pointe_pen_hir',
    kind: 'place',
    title: 'Pointe de Pen-Hir & Tas de Pois',
    subtitle: ZONES.pen_hir.subtitle,
    zoneId: 'pen_hir',
    body:
      "Falaises verticales de grès armoricain plongeant face aux aiguilles des Tas de Pois. Malo y écume les brisants pendant que Nolwenn scrute le chenal d'Iroise, à l'ombre du Premier Sceau du Finistère.",
    accentColor: '#d6a45b',
  },
];

const STELE_LORE_ENTRIES: ReadonlyArray<CodexLoreEntry> = LORE_STELES.map((stele) => ({
  id: stele.id,
  kind: 'stele' as const,
  title: stele.title,
  subtitle: stele.subtitle,
  zoneId: stele.zoneId,
  steleId: stele.id,
  ...(stele.revealsWeakSpot ? { revealsWeakSpot: stele.revealsWeakSpot } : {}),
  body: stele.excerpt,
  accentColor: '#78d8e6',
}));

const FACTION_LORE_ENTRIES: ReadonlyArray<CodexLoreEntry> = FACTION_IDS.map((fid) => {
  const f = FACTIONS_CATALOG[fid];
  return {
    id: `faction_${fid}`,
    kind: 'faction' as const,
    title: f.name,
    subtitle: `${f.headquarters} · ${f.motto}`,
    factionId: fid,
    body: `${f.description} Objectif : ${f.philosophy}`,
    accentColor: f.accentColor,
  };
});

export const CODEX_LORE: ReadonlyArray<CodexLoreEntry> = [
  ...STELE_LORE_ENTRIES,
  ...PLACE_LORE_ENTRIES,
  ...FACTION_LORE_ENTRIES,
];

export const CODEX_LORE_BY_ID: Record<string, CodexLoreEntry> = Object.fromEntries(
  CODEX_LORE.map((e) => [e.id, e])
);

// ============================================================================
// 4. NPC SOCIAL JOURNAL CATALOG — THE 11 PLAYABLE CROZON & PEN-HIR NPCS
// ============================================================================

const NPC_FACTION_AFFILIATION: Partial<Record<NpcId, FactionId>> = {
  yann: 'veilleurs',
  katell: 'veilleurs',
  gwenola: 'veilleurs',
  nolwenn: 'veilleurs',
  soazig: 'ligue_iroise',
  malo: 'ligue_iroise',
  ronan: 'abbaye',
};

export const CODEX_NPCS: ReadonlyArray<CodexNpcEntry> = SLICE_NPC_IDS.map((npcId) => {
  const profile = NPC_PROFILES[npcId];
  return {
    id: profile.id,
    name: profile.name,
    shortName: profile.shortName,
    role: profile.epithet,
    tier: profile.tier,
    locationLabel: profile.locationLabel,
    zoneId: profile.zoneId,
    factionId: NPC_FACTION_AFFILIATION[npcId] ?? null,
    services: [...profile.services],
    portraitPath: profile.portraitPath,
    accentColor: profile.accentColor,
    weakAngles: [...profile.preferredAngles],
    socialClues: profile.weakSpots.map((ws) => ({
      id: ws.id,
      label: ws.label,
      clueText: ws.clueText,
      angle: ws.angle,
      sourceHint: ws.sourceHint,
    })),
    voiceSummary: profile.voice,
  };
});

export const CODEX_NPCS_BY_ID: Record<string, CodexNpcEntry> = Object.fromEntries(
  CODEX_NPCS.map((e) => [e.id, e])
);

// ============================================================================
// 5. PURE CODEX STATE & DISCOVERY HELPERS
// ============================================================================

export function createInitialCodexState(): CodexState {
  return {
    discoveredBestiaryIds: [],
    defeatedCounts: {},
    discoveredHerbIds: [],
    discoveredLoreIds: [],
    discoveredNpcIds: [],
    discoveredNpcClues: {},
  };
}

export function getBestiaryEntry(enemyId: string): CodexBestiaryEntry | undefined {
  return CODEX_BESTIARY_BY_ID[enemyId];
}

export function getHerbariumEntry(herbId: string): CodexHerbariumEntry | undefined {
  return CODEX_HERBARIUM_BY_ID[herbId];
}

export function getLoreEntry(loreId: string): CodexLoreEntry | undefined {
  return CODEX_LORE_BY_ID[loreId];
}

export function getNpcCodexEntry(npcId: string): CodexNpcEntry | undefined {
  return CODEX_NPCS_BY_ID[npcId];
}

export function recordBestiarySighting(
  codex: CodexState,
  enemyId: string,
  defeatedDelta = 0
): CodexState {
  if (!CODEX_BESTIARY_BY_ID[enemyId]) return codex;

  const alreadySeen = codex.discoveredBestiaryIds.includes(enemyId);
  const safeDelta =
    Number.isFinite(defeatedDelta) && defeatedDelta > 0 ? Math.floor(defeatedDelta) : 0;

  if (alreadySeen && safeDelta === 0) return codex;

  const discoveredBestiaryIds = alreadySeen
    ? codex.discoveredBestiaryIds
    : [...codex.discoveredBestiaryIds, enemyId];

  const prevCount = codex.defeatedCounts[enemyId] ?? 0;
  const defeatedCounts =
    safeDelta > 0
      ? { ...codex.defeatedCounts, [enemyId]: prevCount + safeDelta }
      : codex.defeatedCounts;

  return {
    ...codex,
    discoveredBestiaryIds,
    defeatedCounts,
  };
}

export function recordHerbDiscovery(codex: CodexState, herbId: string): CodexState {
  if (!CODEX_HERBARIUM_BY_ID[herbId]) return codex;
  if (codex.discoveredHerbIds.includes(herbId)) return codex;
  return {
    ...codex,
    discoveredHerbIds: [...codex.discoveredHerbIds, herbId],
  };
}

export function recordLoreDiscovery(codex: CodexState, loreId: string): CodexState {
  if (!CODEX_LORE_BY_ID[loreId]) return codex;
  if (codex.discoveredLoreIds.includes(loreId)) return codex;
  return {
    ...codex,
    discoveredLoreIds: [...codex.discoveredLoreIds, loreId],
  };
}

export function recordNpcClue(
  codex: CodexState,
  npcId: string,
  clueId?: string
): CodexState {
  const npcEntry = CODEX_NPCS_BY_ID[npcId];
  if (!npcEntry) return codex;

  const npcAlreadyDiscovered = codex.discoveredNpcIds.includes(npcId);
  const existingClues = codex.discoveredNpcClues[npcId] ?? [];
  const validClue =
    clueId !== undefined &&
    npcEntry.socialClues.some((c) => c.id === clueId) &&
    !existingClues.includes(clueId);

  if (npcAlreadyDiscovered && !validClue) return codex;

  const discoveredNpcIds = npcAlreadyDiscovered
    ? codex.discoveredNpcIds
    : [...codex.discoveredNpcIds, npcId];

  const discoveredNpcClues = validClue
    ? {
        ...codex.discoveredNpcClues,
        [npcId]: [...existingClues, clueId as string],
      }
    : codex.discoveredNpcClues;

  return {
    ...codex,
    discoveredNpcIds,
    discoveredNpcClues,
  };
}

/**
 * Convenience helper for Wave A.2: records a lore stele AND automatically
 * inscribes any NPC weak spot revealed by that stele into the social journal.
 */
export function recordLoreAndLinkedClue(codex: CodexState, loreId: string): CodexState {
  let next = recordLoreDiscovery(codex, loreId);
  const entry = CODEX_LORE_BY_ID[loreId];
  if (entry?.revealsWeakSpot) {
    next = recordNpcClue(next, entry.revealsWeakSpot.npcId, entry.revealsWeakSpot.weakSpotId);
  }
  return next;
}

function makeSectionStats(discovered: number, total: number): CodexSectionStats {
  const safeTotal = Math.max(0, total);
  const safeDiscovered = Math.max(0, Math.min(safeTotal, discovered));
  const percent =
    safeTotal === 0 ? 100 : Math.round((safeDiscovered / safeTotal) * 100);
  return {
    discovered: safeDiscovered,
    total: safeTotal,
    percent,
  };
}

export function getCodexStats(codex: CodexState): CodexStats {
  const bestiaryDiscovered = new Set(
    codex.discoveredBestiaryIds.filter((id) => Boolean(CODEX_BESTIARY_BY_ID[id]))
  ).size;
  const herbDiscovered = new Set(
    codex.discoveredHerbIds.filter((id) => Boolean(CODEX_HERBARIUM_BY_ID[id]))
  ).size;
  const loreDiscovered = new Set(
    codex.discoveredLoreIds.filter((id) => Boolean(CODEX_LORE_BY_ID[id]))
  ).size;
  const npcDiscovered = new Set(
    codex.discoveredNpcIds.filter((id) => Boolean(CODEX_NPCS_BY_ID[id]))
  ).size;

  let totalClues = 0;
  let discoveredClues = 0;
  for (const npc of CODEX_NPCS) {
    totalClues += npc.socialClues.length;
    const knownSet = new Set(codex.discoveredNpcClues[npc.id] ?? []);
    for (const clue of npc.socialClues) {
      if (knownSet.has(clue.id)) discoveredClues++;
    }
  }

  let totalDefeated = 0;
  for (const [enemyId, count] of Object.entries(codex.defeatedCounts)) {
    if (CODEX_BESTIARY_BY_ID[enemyId] && typeof count === 'number' && Number.isFinite(count)) {
      totalDefeated += Math.max(0, Math.floor(count));
    }
  }

  const bestiary = makeSectionStats(bestiaryDiscovered, CODEX_BESTIARY.length);
  const herbarium = makeSectionStats(herbDiscovered, CODEX_HERBARIUM.length);
  const lore = makeSectionStats(loreDiscovered, CODEX_LORE.length);
  const npcs = makeSectionStats(npcDiscovered, CODEX_NPCS.length);
  const npcClues = makeSectionStats(discoveredClues, totalClues);
  const overall = makeSectionStats(
    bestiary.discovered + herbarium.discovered + lore.discovered + npcs.discovered,
    bestiary.total + herbarium.total + lore.total + npcs.total
  );

  return {
    bestiary,
    herbarium,
    lore,
    npcs,
    npcClues,
    overall,
    totalDefeated,
  };
}

export function sanitizeCodexState(raw: unknown): CodexState {
  const empty = createInitialCodexState();
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Record<string, unknown>;

  const filterUnique = (arr: unknown, lookup: Record<string, unknown>): string[] => {
    if (!Array.isArray(arr)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of arr) {
      if (typeof item === 'string' && lookup[item] && !seen.has(item)) {
        seen.add(item);
        out.push(item);
      }
    }
    return out;
  };

  const discoveredBestiaryIds = filterUnique(obj.discoveredBestiaryIds, CODEX_BESTIARY_BY_ID);
  const discoveredHerbIds = filterUnique(obj.discoveredHerbIds, CODEX_HERBARIUM_BY_ID);
  const discoveredLoreIds = filterUnique(obj.discoveredLoreIds, CODEX_LORE_BY_ID);
  const discoveredNpcIds = filterUnique(obj.discoveredNpcIds, CODEX_NPCS_BY_ID);

  const defeatedCounts: Record<string, number> = {};
  if (obj.defeatedCounts && typeof obj.defeatedCounts === 'object') {
    for (const [k, v] of Object.entries(obj.defeatedCounts as Record<string, unknown>)) {
      if (CODEX_BESTIARY_BY_ID[k] && typeof v === 'number' && Number.isFinite(v) && v > 0) {
        defeatedCounts[k] = Math.floor(v);
        if (!discoveredBestiaryIds.includes(k)) {
          discoveredBestiaryIds.push(k);
        }
      }
    }
  }

  const discoveredNpcClues: Record<string, string[]> = {};
  if (obj.discoveredNpcClues && typeof obj.discoveredNpcClues === 'object') {
    for (const [npcId, rawClues] of Object.entries(
      obj.discoveredNpcClues as Record<string, unknown>
    )) {
      const npcEntry = CODEX_NPCS_BY_ID[npcId];
      if (!npcEntry || !Array.isArray(rawClues)) continue;
      const validIds = new Set(npcEntry.socialClues.map((c) => c.id));
      const clean = Array.from(
        new Set(rawClues.filter((c): c is string => typeof c === 'string' && validIds.has(c)))
      );
      if (clean.length > 0) {
        discoveredNpcClues[npcId] = clean;
        if (!discoveredNpcIds.includes(npcId)) {
          discoveredNpcIds.push(npcId);
        }
      }
    }
  }

  return {
    discoveredBestiaryIds,
    defeatedCounts,
    discoveredHerbIds,
    discoveredLoreIds,
    discoveredNpcIds,
    discoveredNpcClues,
  };
}
