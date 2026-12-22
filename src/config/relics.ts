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
    shortEffect: "+1 Élan (PA) dès le début de chaque combat.",
    lore: "Torc celtique en bronze doré arraché au cromlech du Tumulus des Landes. Sa chaleur ancienne éveille immédiatement la garde runique de son porteur.",
    sourceHint: 'Purifier le Tumulus des Landes au nord du pont de Ker-Ys',
  },
  eclat_menhir: {
    id: 'eclat_menhir',
    name: 'Éclat du Menhir',
    shortEffect:
      'Briser un ennemi libère une onde sismique de granit infligeant 28 dégâts à tous les adversaires.',
    lore: "Écharde de granit runique arrachée au grand menhir de Crozon après la défaite du Sonneur Englouti. Elle vibre encore du poids des pierres levées.",
    sourceHint: "Vaincre le Sonneur Englouti d'Ys au Menhir de Crozon",
  },
  goutte_annwn: {
    id: 'goutte_annwn',
    name: "Goutte de l'Annwn",
    shortEffect: "Chaque Esquive parfaite confère +1 Élan (PA) supplémentaire.",
    lore: "Larme de brume figée en cristal pâle, recueillie sur le dolmen de la Faille Spectrale. Elle accélère le souffle entre deux frappes du Voile.",
    sourceHint: 'Refermer la Faille Spectrale du Dolmen',
  },
  medaillon_sainte_marine: {
    id: 'medaillon_sainte_marine',
    name: 'Médaillon de Sainte-Marine',
    shortEffect:
      'Réussir une Contre-Attaque après Parade Parfaite restaure +15% de vos PV max.',
    lore: "Relique de laiton doré bénie contre les naufrages d'Iroise, oubliée sur l'autel de la chapelle en ruine face aux bourrasques.",
    sourceHint: "Découvrir l'autel illuminé de la Chapelle en ruine (ou obtenir la confiance de Yann)",
  },
  compas_amers: {
    id: 'compas_amers',
    name: 'Compas des Amers',
    shortEffect:
      'Élargit de +25% les zones de réussite du rythme de rame en barque et du Sang-Froid.',
    lore: "Compas marin gravé par Yann le Veilleur, pointant les chenaux sûrs entre les récifs et les flèches englouties d'Ys.",
    sourceHint: 'Convaincre Yann le Veilleur de déverrouiller la Passe du Large',
  },
  ecaille_pen_hir: {
    id: 'ecaille_pen_hir',
    name: 'Écaille de Pen-Hir',
    shortEffect: '+18% de dégâts de Brisure contre tous les adversaires.',
    lore: "Écaille de grès armoricain arrachée aux falaises battues par la houle de Pen-Hir et les Tas de Pois. Sa dureté fend la garde spectrale comme la lame fend l'écume.",
    sourceHint: 'Vaincre le gardien spectral de la Pointe de Pen-Hir',
  },
  tourbe_yeun: {
    id: 'tourbe_yeun',
    name: 'Tourbe du Yeun',
    shortEffect: 'Confère 24 points de Bouclier spectral au début de chaque combat.',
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
    shortEffect: '+15% PV max et +25% de dégâts aux Compétences runiques dans tous les combats.',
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
