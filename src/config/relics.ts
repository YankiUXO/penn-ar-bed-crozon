export type RelicId =
  | 'eclat_menhir'
  | 'goutte_annwn'
  | 'medaillon_sainte_marine'
  | 'compas_amers'
  | 'torc_tumulus';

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
};

export const RELIC_LIST: RelicDef[] = [
  RELICS_CATALOG.torc_tumulus,
  RELICS_CATALOG.eclat_menhir,
  RELICS_CATALOG.goutte_annwn,
  RELICS_CATALOG.medaillon_sainte_marine,
  RELICS_CATALOG.compas_amers,
];
