import { WORLD_LANDMARKS, WorldRegionId } from './crozonWorld';
import { RelicId } from './relics';

export type BountyId =
  | 'bounty_pen_hir'
  | 'bounty_yeun_elez'
  | 'bounty_roch_ruz'
  | 'quest_brasparts';

export type BountyStatus = 'locked' | 'available' | 'active' | 'ready' | 'completed';

export interface BountyDef {
  id: BountyId;
  title: string;
  subtitle: string;
  regionId: WorldRegionId;
  targetX: number;
  targetZ: number;
  rewardRelicId: RelicId;
  posterText: string;
  waxColor: string;
  isMainCall: boolean;
}

export interface BountyProgressState {
  penHirCleared: boolean;
  yeunElezCleared: boolean;
  rochRuzCleared: boolean;
  acceptedBounties: ReadonlyArray<BountyId>;
  braspartsBellRung: boolean;
}

export const BOUNTIES_CATALOG: Record<BountyId, BountyDef> = {
  bounty_pen_hir: {
    id: 'bounty_pen_hir',
    title: 'Gardiens de Pen-Hir',
    subtitle: "Pointe de Pen-Hir · Sceau de l'Iroise",
    regionId: 'pen_hir',
    targetX: WORLD_LANDMARKS.penHirEncounter.x,
    targetZ: WORLD_LANDMARKS.penHirEncounter.z,
    rewardRelicId: 'ecaille_pen_hir',
    posterText:
      "Avis aux vigies de Cornouaille : sur les falaises de Pen-Hir face aux Tas de Pois, deux silhouettes de sel et de grès bloquent les feux côtiers. Brisez ce premier sceau et arrachez l'Écaille de Pen-Hir à la bourrasque.",
    waxColor: '#7a2222',
    isMainCall: false,
  },
  bounty_yeun_elez: {
    id: 'bounty_yeun_elez',
    title: 'Gouffre du Youdig',
    subtitle: 'Marais du Yeun Elez · Sceau de la Tourbe',
    regionId: 'yeun_elez',
    targetX: WORLD_LANDMARKS.yeunEncounter.x,
    targetZ: WORLD_LANDMARKS.yeunEncounter.z,
    rewardRelicId: 'tourbe_yeun',
    posterText:
      "Par décret de l'ancienne garde de Brasparts : les noyés remontent par les passerelles du Yeun Elez jusqu'au cercle du Youdig. Apaisez la tourbe noire pour sceller la bouche de l'Annwn et recueillir la Tourbe du Yeun.",
    waxColor: '#245849',
    isMainCall: false,
  },
  bounty_roch_ruz: {
    id: 'bounty_roch_ruz',
    title: "Vigie de Roc'h Ruz",
    subtitle: "Monts d'Arrée · Sceau du Quartz",
    regionId: 'roch_ruz',
    targetX: WORLD_LANDMARKS.rochRuzEncounter.x,
    targetZ: WORLD_LANDMARKS.rochRuzEncounter.z,
    rewardRelicId: 'quartz_roch_ruz',
    posterText:
      "Là-haut, sur la plus haute crête de quartzite du Finistère, une sentinelle du Voile répond au glas englouti. Renversez la vigie de Roc'h Ruz pour libérer les hauts vents et réclamer son Quartz pur.",
    waxColor: '#4a5f7a',
    isMainCall: false,
  },
  quest_brasparts: {
    id: 'quest_brasparts',
    title: "L'Appel de Brasparts",
    subtitle: "Mont Saint-Michel de Brasparts · Cloche d'Airain",
    regionId: 'brasparts',
    targetX: WORLD_LANDMARKS.braspartsChapel.x,
    targetZ: WORLD_LANDMARKS.braspartsChapel.z,
    rewardRelicId: 'echo_saint_michel',
    posterText:
      "Lettre scellée de Frère Ronan, ermite du Mont Saint-Michel : lorsque les trois sceaux du Finistère — Pen-Hir, le Youdig et Roc'h Ruz — seront rompus, gravissez le dôme sacré et sonnez la grande cloche d'airain pour fendre le Voile d'Ys.",
    waxColor: '#a87d28',
    isMainCall: true,
  },
};

export const BOUNTY_LIST: BountyDef[] = [
  BOUNTIES_CATALOG.bounty_pen_hir,
  BOUNTIES_CATALOG.bounty_yeun_elez,
  BOUNTIES_CATALOG.bounty_roch_ruz,
  BOUNTIES_CATALOG.quest_brasparts,
];

export function countFinistereSeals(
  state: Pick<BountyProgressState, 'penHirCleared' | 'yeunElezCleared' | 'rochRuzCleared'>
): number {
  return (
    (state.penHirCleared ? 1 : 0) +
    (state.yeunElezCleared ? 1 : 0) +
    (state.rochRuzCleared ? 1 : 0)
  );
}

export function getBountyStatus(id: BountyId, state: BountyProgressState): BountyStatus {
  const accepted = state.acceptedBounties.includes(id);

  switch (id) {
    case 'bounty_pen_hir':
      if (state.penHirCleared) return 'completed';
      return accepted ? 'active' : 'available';
    case 'bounty_yeun_elez':
      if (state.yeunElezCleared) return 'completed';
      return accepted ? 'active' : 'available';
    case 'bounty_roch_ruz':
      if (state.rochRuzCleared) return 'completed';
      return accepted ? 'active' : 'available';
    case 'quest_brasparts':
      if (state.braspartsBellRung) return 'completed';
      if (countFinistereSeals(state) >= 3) return 'ready';
      return accepted ? 'active' : 'available';
  }
}
