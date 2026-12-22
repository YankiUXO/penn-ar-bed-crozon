import type { ConsumableId } from './consumables';

export type RelicId =
  | 'eclat_menhir'
  | 'goutte_annwn'
  | 'medaillon_sainte_marine'
  | 'compas_amers'
  | 'torc_tumulus'
  | 'ecaille_pen_hir'
  | 'tourbe_yeun'
  | 'quartz_roch_ruz'
  | 'echo_saint_michel';

export type AfflictionId =
  | 'brulure_sel'
  | 'froid_marais'
  | 'carapace_quartz'
  | 'voile_airain';

export interface AfflictionDef {
  id: AfflictionId;
  name: string;
  scope: 'player' | 'enemy';
  shortEffect: string;
  counterHint: string;
  counterRelics: ReadonlyArray<RelicId>;
  counterConsumables: ReadonlyArray<ConsumableId>;
  accentColor: string;
}

export const AFFLICTIONS_CATALOG: Record<AfflictionId, AfflictionDef> = {
  brulure_sel: {
    id: 'brulure_sel',
    name: 'Brûlure de Sel',
    scope: 'player',
    shortEffect: 'Brûlure saline chaque tour et Garde affaiblie (-15% blocage).',
    counterHint:
      "Mitigée par Tourbe du Yeun / Médaillon de Sainte-Marine · Purgée par Baume de Tourbe ou Vague d'Iroise.",
    counterRelics: ['tourbe_yeun', 'medaillon_sainte_marine'],
    counterConsumables: ['baume_tourbe'],
    accentColor: '#38bdf8',
  },
  froid_marais: {
    id: 'froid_marais',
    name: 'Froid du Marais',
    scope: 'player',
    shortEffect: "-1 Élan régénéré par tour et QTE d'attaque alourdis (-10%).",
    counterHint:
      "Contré par Torc du Tumulus / Goutte de l'Annwn · Dissipé par Huile de Lanterne ou Baume de Tourbe.",
    counterRelics: ['torc_tumulus', 'goutte_annwn'],
    counterConsumables: ['huile_lanterne'],
    accentColor: '#6ee7b7',
  },
  carapace_quartz: {
    id: 'carapace_quartz',
    name: 'Carapace de Quartz',
    scope: 'enemy',
    shortEffect: "-45% dégâts PV subis tant que la Posture n'est pas brisée.",
    counterHint:
      "Percée par Écaille de Pen-Hir / Éclat du Menhir · Fendue par Sel d'Iroise ou Séisme des Alignements.",
    counterRelics: ['ecaille_pen_hir', 'eclat_menhir'],
    counterConsumables: ['sel_iroise'],
    accentColor: '#d8b4fe',
  },
  voile_airain: {
    id: 'voile_airain',
    name: "Voile d'Airain",
    scope: 'enemy',
    shortEffect:
      '-40% dégâts PV subis en Phase II du Boss (réduit de moitié dès 4 reliques).',
    counterHint:
      "Brisé instantanément par Écho de Saint-Michel (+65 Brisure sacrée) ou Sel d'Iroise.",
    counterRelics: ['echo_saint_michel'],
    counterConsumables: ['sel_iroise'],
    accentColor: '#f87171',
  },
};

export interface RelicDef {
  id: RelicId;
  name: string;
  shortEffect: string;
  lore: string;
  sourceHint: string;
}

export const RELICS_CATALOG: Record<RelicId, RelicDef> = {
  torc_tumulus: {
    id: 'torc_tumulus',
    name: 'Torc du Tumulus',
    shortEffect:
      '+1 Élan (PA) dès le début de chaque combat · contre le Froid du Marais.',
    lore: "Torc celtique en bronze doré arraché au cromlech du Tumulus des Landes. Sa chaleur ancienne éveille immédiatement la garde runique de son porteur.",
    sourceHint: 'Purifier le Tumulus des Landes au nord du pont de Ker-Ys',
  },
  eclat_menhir: {
    id: 'eclat_menhir',
    name: 'Éclat du Menhir',
    shortEffect:
      'Briser un ennemi libère une onde sismique (28 dégâts à tous) et fend Carapace de Quartz.',
    lore: "Écharde de granit runique arrachée au grand menhir de Crozon après la défaite du Sonneur Englouti. Elle vibre encore du poids des pierres levées.",
    sourceHint: "Vaincre le Sonneur Englouti d'Ys au Menhir de Crozon",
  },
  goutte_annwn: {
    id: 'goutte_annwn',
    name: "Goutte de l'Annwn",
    shortEffect:
      'Chaque Esquive parfaite confère +1 Élan (PA) · contre le Froid du Marais.',
    lore: "Larme de brume figée en cristal pâle, recueillie sur le dolmen de la Faille Spectrale. Elle accélère le souffle entre deux frappes du Voile.",
    sourceHint: 'Refermer la Faille Spectrale du Dolmen',
  },
  medaillon_sainte_marine: {
    id: 'medaillon_sainte_marine',
    name: 'Médaillon de Sainte-Marine',
    shortEffect:
      'Contre-Attaque après Parade Parfaite : +15% PV max · atténue Brûlure de Sel.',
    lore: "Relique de laiton doré bénie contre les naufrages d'Iroise, oubliée sur l'autel de la chapelle en ruine face aux bourrasques.",
    sourceHint: "Découvrir l'autel illuminé de la Chapelle en ruine (ou obtenir la confiance de Yann)",
  },
  compas_amers: {
    id: 'compas_amers',
    name: 'Compas des Amers',
    shortEffect:
      'Élargit de +25% les zones de rame/Sang-Froid et de +18% les QTE de combat.',
    lore: "Compas marin gravé par Yann le Veilleur, pointant les chenaux sûrs entre les récifs et les flèches englouties d'Ys.",
    sourceHint: 'Convaincre Yann le Veilleur de déverrouiller la Passe du Large',
  },
  ecaille_pen_hir: {
    id: 'ecaille_pen_hir',
    name: 'Écaille de Pen-Hir',
    shortEffect:
      '+18% dégâts de Brisure contre tous · perce partiellement Carapace de Quartz.',
    lore: "Écaille de grès armoricain arrachée aux falaises battues par la houle de Pen-Hir et les Tas de Pois. Sa dureté fend la garde spectrale comme la lame fend l'écume.",
    sourceHint: 'Vaincre le gardien spectral de la Pointe de Pen-Hir',
  },
  tourbe_yeun: {
    id: 'tourbe_yeun',
    name: 'Tourbe du Yeun',
    shortEffect:
      'Confère 24 points de Bouclier spectral en début de combat · atténue Brûlure de Sel.',
    lore: "Motte scellée de tourbe noire tirée du gouffre du Youdig, au cœur du Yeun Elez. Froide et dense, elle absorbe le premier assaut des âmes errantes.",
    sourceHint: "Purifier l'îlot du Youdig au milieu du Marais du Yeun Elez",
  },
  quartz_roch_ruz: {
    id: 'quartz_roch_ruz',
    name: "Quartz de Roc'h Ruz",
    shortEffect: '+20% de dégâts sur chaque frappe QTE Parfaite.',
    lore: "Cristal de quartzite pâle cueilli au sommet de Roc'h Ruz, point culminant des Monts d'Arrée. Il résonne d'une clarté incisive lorsque la frappe tombe à l'instant juste.",
    sourceHint: "Vaincre la vigie engloutie au sommet de Roc'h Ruz",
  },
  echo_saint_michel: {
    id: 'echo_saint_michel',
    name: 'Écho de Saint-Michel',
    shortEffect:
      "+15% PV max, +25% Compétences et brise instantanément Voile d'Airain (Boss P2).",
    lore: "Résonance sacrée éveillée en sonnant la cloche du sanctuaire de Mont Saint-Michel de Brasparts après avoir brisé les trois sceaux du Finistère. Son souffle d'airain fend le Voile d'Ys.",
    sourceHint: "Briser les 3 sceaux (Pen-Hir, Youdig, Roc'h Ruz) puis sonner la Cloche de Brasparts",
  },
};

export const RELIC_LIST: RelicDef[] = [
  RELICS_CATALOG.torc_tumulus,
  RELICS_CATALOG.eclat_menhir,
  RELICS_CATALOG.goutte_annwn,
  RELICS_CATALOG.medaillon_sainte_marine,
  RELICS_CATALOG.compas_amers,
  RELICS_CATALOG.ecaille_pen_hir,
  RELICS_CATALOG.tourbe_yeun,
  RELICS_CATALOG.quartz_roch_ruz,
  RELICS_CATALOG.echo_saint_michel,
];
