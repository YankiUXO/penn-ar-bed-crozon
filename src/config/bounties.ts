import type { RelicId } from './relics';
import { getAnchor, type AnchorId, type WorldRegionId, type ZoneId } from './worldContract';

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
  zoneId: ZoneId;
  regionId: WorldRegionId;
  anchorId: AnchorId;
  targetX: number;
  targetZ: number;
  rewardRelicId: RelicId;
  posterText: string;
  waxColor: string;
  isMainCall: boolean;
  playableInSlice: boolean;
}

export interface BountyProgressState {
  penHirCleared: boolean;
  yeunElezCleared: boolean;
  rochRuzCleared: boolean;
  acceptedBounties: ReadonlyArray<BountyId>;
  braspartsBellRung: boolean;
}

function anchorCoords(zoneId: ZoneId, anchorId: AnchorId): { x: number; z: number } {
  const a = getAnchor(zoneId, anchorId);
  return a ? { x: a.x, z: a.z } : { x: 80, z: 80 };
}

const penHirPos = anchorCoords('pen_hir', 'pen_hir_seal');
const yeunPos = anchorCoords('yeun_elez', 'yeun_elez_encounter');
const rochRuzPos = anchorCoords('roch_ruz', 'roch_ruz_encounter');
const braspartsPos = anchorCoords('brasparts', 'brasparts_chapel');

export const BOUNTIES_CATALOG: Record<BountyId, BountyDef> = {
  bounty_pen_hir: {
    id: 'bounty_pen_hir',
    title: 'Gardiens de Pen-Hir',
    subtitle: "Pointe de Pen-Hir · Sceau de l'Iroise",
    zoneId: 'pen_hir',
    regionId: 'pen_hir',
    anchorId: 'pen_hir_seal',
    targetX: penHirPos.x,
    targetZ: penHirPos.z,
    rewardRelicId: 'ecaille_pen_hir',
    posterText:
      "Avis aux vigies de Cornouaille : sur les falaises de Pen-Hir face aux Tas de Pois, trois sentinelles de sel, de grès et de brume verrouillent le premier sceau du Finistère. Brisez le Sonneur Englouti dans la Rade de Crozon puis ralliez Malo et Nolwenn sur la cale abritée.",
    waxColor: '#7a2222',
    isMainCall: false,
    playableInSlice: true,
  },
  bounty_yeun_elez: {
    id: 'bounty_yeun_elez',
    title: 'Gouffre du Youdig',
    subtitle: 'Marais du Yeun Elez · Sceau de la Tourbe',
    zoneId: 'yeun_elez',
    regionId: 'yeun_elez',
    anchorId: 'yeun_elez_encounter',
    targetX: yeunPos.x,
    targetZ: yeunPos.z,
    rewardRelicId: 'tourbe_yeun',
    posterText:
      "Par décret de l'ancienne garde de Brasparts : les noyés remontent par les passerelles du Yeun Elez jusqu'au cercle du Youdig. Contrat post-slice verrouillé derrière les passes orientales.",
    waxColor: '#245849',
    isMainCall: false,
    playableInSlice: false,
  },
  bounty_roch_ruz: {
    id: 'bounty_roch_ruz',
    title: "Vigie de Roc'h Ruz",
    subtitle: "Monts d'Arrée · Sceau du Quartz",
    zoneId: 'roch_ruz',
    regionId: 'roch_ruz',
    anchorId: 'roch_ruz_encounter',
    targetX: rochRuzPos.x,
    targetZ: rochRuzPos.z,
    rewardRelicId: 'quartz_roch_ruz',
    posterText:
      "Là-haut, sur la plus haute crête de quartzite du Finistère, une sentinelle du Voile répond au glas englouti. Contrat post-slice réservé aux veilleurs confirmés.",
    waxColor: '#4a5f7a',
    isMainCall: false,
    playableInSlice: false,
  },
  quest_brasparts: {
    id: 'quest_brasparts',
    title: "L'Appel de Brasparts",
    subtitle: "Mont Saint-Michel de Brasparts · Cloche d'Airain",
    zoneId: 'brasparts',
    regionId: 'brasparts',
    anchorId: 'brasparts_chapel',
    targetX: braspartsPos.x,
    targetZ: braspartsPos.z,
    rewardRelicId: 'echo_saint_michel',
    posterText:
      "Lettre scellée de Frère Ronan, ermite du Mont Saint-Michel : lorsque les trois sceaux du Finistère seront rompus, gravissez le dôme sacré et sonnez la grande cloche d'airain.",
    waxColor: '#a87d28',
    isMainCall: true,
    playableInSlice: false,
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
