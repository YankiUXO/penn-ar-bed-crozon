import { countFinistereSeals } from './bounties';
import { ClassId } from './classes';
import type { WaysideSiteId } from './worldContract';
import { RelicId } from './relics';

export type YannMood = 'wary' | 'guarded' | 'intrigued' | 'trusting' | 'hostile';

export interface YannSecret {
  id: 'ys_bell_location' | 'open_sea_passage' | 'chapel_relic';
  title: string;
  status: 'locked' | 'hinted' | 'revealed';
}

export interface YannState {
  trust: number;
  suspicion: number;
  mood: YannMood;
  secrets: YannSecret[];
  episodicMemory: string[];
  turnCount: number;
}

export type YannNodeId =
  | 'root'
  | 'ys_bell'
  | 'chapel_memory'
  | 'chapel_medallion'
  | 'passage_ask'
  | 'passage_granted'
  | 'passage_wraiths_report'
  | 'passage_negotiate_success'
  | 'passage_negotiate_fail'
  | 'passage_bluff_success'
  | 'passage_bluff_fail'
  | 'finistere_seals'
  | 'brasparts_echo'
  | 'class_bond'
  | 'waysides_report'
  | 'route_counsel';

export interface YannDialogueAction {
  deltaTrust?: number;
  deltaSuspicion?: number;
  newMood?: YannMood;
  memoryNote?: string;
  revealSecret?: YannSecret['id'];
  grantItem?: string;
  unlockOpenSeaReason?: string;
  addLogbookNote?: {
    id: string;
    title: string;
    summary: string;
    category?: 'exploration' | 'ritual' | 'navigation' | 'yann' | 'combat';
    artImage?: string;
  };
}

export interface YannSangFroidPrompt {
  intent: 'bluff' | 'intimidate' | 'negotiate';
  difficulty: number;
  badge: string;
  playerLine: string;
  successNodeId: YannNodeId;
  failNodeId: YannNodeId;
}

export interface YannDialogueOption {
  id: string;
  label: string;
  nextNodeId: YannNodeId | 'CLOSE';
  tag?: string;
  classTag?: ClassId;
  tone?: 'default' | 'gold' | 'cyan' | 'crimson';
  sangFroid?: YannSangFroidPrompt;
  action?: YannDialogueAction;
}

export interface YannDialogueNode {
  id: YannNodeId;
  speaker: string;
  title: string;
  text: string;
  motifMood?: 'calm' | 'intense' | 'ominous';
  options: YannDialogueOption[];
  action?: YannDialogueAction;
}

export interface YannDialogueStateInput {
  classId: ClassId;
  yann: YannState;
  menhirActivated: boolean;
  banishedWraiths: boolean;
  bossDefeated: boolean;
  arrivedByBoat: boolean;
  waterloggedBoat: boolean;
  openSeaUnlocked: boolean;
  penHirCleared: boolean;
  yeunElezCleared: boolean;
  rochRuzCleared: boolean;
  hermitMet: boolean;
  braspartsBellRung: boolean;
  trueEndingArmed: boolean;
  relics: ReadonlyArray<RelicId>;
  purifiedWaysides: ReadonlyArray<WaysideSiteId>;
  inventory: ReadonlyArray<string>;
}

export interface YannDialogueContext {
  classId: ClassId;
  sealsCount: number;
  relicCount: number;
  purifiedWaysidesCount: number;
  yann: YannState;
  openSeaUnlocked: boolean;
  chapelRelicRevealed: boolean;
  ysBellRevealed: boolean;
  nodes: Record<YannNodeId, YannDialogueNode>;
}

const YANN_SPEAKER = 'Yann le Veilleur';

const CLASS_ROOT_OPENINGS: Record<ClassId, string> = {
  'garde-menhir':
    "Du granit plein les bottes et le marteau lourd à la main… Un Garde-Menhir. La pierre tient bon face au ressac, mais ici c'est la mer d'Ys qui ronge les fondations. Approche de la lanterne et dis ce que tu viens chercher.",
  'passeur-ecume':
    "Hoo… tu tiens l'aviron comme quelqu'un qui connaît les courants d'Iroise. Peu de barques doublent l'îlot sans râcler la quille. Entre sous le porche, Passeur — la houle nous laisse une trêve.",
  'barde-tisseur':
    "Un Barde-Tisseur sous le grain ? Les gwerzioù d'Ys font tourner la tête aux fous et noient les équipages. Range tes grands mots, parle clair, et peut-être que le vieux pilote t'écoutera.",
  'ombrier-yeun':
    "Halte là, marcheur du Yeun Elez ! Je reconnais cette lueur pâle sur ta serpe… Le Voile est déjà assez mince sur cette crique sans que tu ramènes les miasmes du marais devant ma chapelle.",
};

const CLASS_BOND_LINES: Record<ClassId, string> = {
  'garde-menhir':
    "Mon père bâtissait les digues de Douarnenez avec la même patience que vous autres taillez le granit. Un homme qui tient son poste quand la vague monte vaut mieux que dix seigneurs en manteau de velours.",
  'passeur-ecume':
    "Tu sens le sel et le goudron chaud, pas la poussière de cour. Entre gens de mer, on sait qu'un amer faux coûte trois vies. Si tu gardes le cap droit sur les aiguilles du Nord, je ne te mentirai jamais sur un courant.",
  'barde-tisseur':
    "Je fais la grosse voix contre les chanteurs, mais mon frère aimait les vieilles complaintes de Cornouaille avant de sombrer. Une corde juste calme parfois mieux la brume qu'une lame de fer.",
  'ombrier-yeun':
    "Tu ne clignes pas devant le brouillard bleu, et ça me gêne autant que ça m'impose le respect. Ceux du Yeun Elez connaissent le prix des morts qu'on laisse sans sépulture.",
};

const CLASS_OPTION_LABELS: Record<ClassId, string> = {
  'garde-menhir': '[Garde-Menhir] Parler de la tenue du granit face à la houle',
  'passeur-ecume': "[Passeur d'Écume] Parler d'homme de mer à ancien pilote d'Iroise",
  'barde-tisseur': '[Barde-Tisseur] Évoquer le vrai chant qui apaise les noyés',
  'ombrier-yeun': '[Ombrier du Yeun] Expliquer comment l’on veille sur un seuil',
};

function artUrl(file: string): string {
  const base = import.meta.env?.BASE_URL || '/';
  const norm = base.endsWith('/') ? base : `${base}/`;
  return `${norm}art/${file}`;
}

export function buildYannDialogueContext(
  state: YannDialogueStateInput
): YannDialogueContext {
  const sealsCount = countFinistereSeals(state);
  const relicCount = state.relics.length;
  const purifiedWaysidesCount = state.purifiedWaysides.length;

  const chapelRelicRevealed =
    state.yann.secrets.some((s) => s.id === 'chapel_relic' && s.status === 'revealed') ||
    state.relics.includes('medaillon_sainte_marine');
  const ysBellRevealed = state.yann.secrets.some(
    (s) => s.id === 'ys_bell_location' && s.status === 'revealed'
  );

  let rootText = CLASS_ROOT_OPENINGS[state.classId];
  if (state.braspartsBellRung && state.openSeaUnlocked) {
    rootText =
      "J'ai entendu l'airain de Saint-Michel de Brasparts fendre le ciel jusqu'ici ! Les récifs du Nord brûlent clair comme en plein jour, voyageur. La Passe du Large t'appartient, et pour la première fois depuis vingt hivers, le glas d'Ys se tait.";
  } else if (state.yann.mood === 'hostile') {
    rootText =
      "Tu oses encore poser ta botte sur mon seuil après tes manières ? Ma gaffe n'est pas loin, étranger. Parle droit cette fois, ou redescends à ta barque.";
  } else if (state.openSeaUnlocked) {
    rootText =
      "Les feux d'amers brûlent entre les deux aiguilles du Nord. La mer baisse à peine, mais le chenal reste franc. Besoin d'un dernier mot du veilleur avant de pousser l'aviron ?";
  } else if (state.bossDefeated || state.banishedWraiths) {
    rootText =
      "Par Sainte-Anne… J'ai vu le flash d'airain retomber sur le promontoire ! Le Sonneur Englouti s'est tu, et tu te tiens vivant devant ma lanterne. Parle : qu'attends-tu du vieux Yann ?";
  } else {
    if (state.menhirActivated) {
      rootText +=
        " J'ai senti la terre gronder sous le menhir tout à l'heure — c'est toi qui as réveillé cette pierre, pas vrai ?";
    }
    if (state.waterloggedBoat) {
      rootText +=
        " Et vu l'eau qui clapote dans ta barque, la crique t'a déjà souhaité la bienvenue.";
    }
  }

  const rootOptions: YannDialogueOption[] = [];

  if ((state.bossDefeated || state.banishedWraiths) && !state.openSeaUnlocked) {
    rootOptions.push({
      id: 'yann_opt_wraiths_report',
      label: "Annoncer que le Sonneur Englouti d'Ys est banni — demander la Passe",
      nextNodeId: 'passage_wraiths_report',
      tag: 'Preuve de valeur',
      tone: 'gold',
      action: {
        deltaTrust: 28,
        deltaSuspicion: -25,
        newMood: 'trusting',
        memoryNote: "A vaincu le Sonneur Englouti d'Ys au menhir de Crozon.",
        revealSecret: 'open_sea_passage',
        grantItem: "Compas d'Amers en Laiton",
        unlockOpenSeaReason:
          "Après votre victoire contre le Sonneur Englouti, Yann embrase les balises d'amers du chenal Nord.",
      },
    });
  }

  if (!state.openSeaUnlocked) {
    rootOptions.push({
      id: 'yann_opt_passage',
      label: 'Demander les amers de la Passe du Large',
      nextNodeId: state.yann.trust >= 25 ? 'passage_granted' : 'passage_ask',
      tag: state.yann.trust >= 25 ? 'Confiance acquise' : 'Passe du Large',
      tone: 'cyan',
      action:
        state.yann.trust >= 25
          ? {
              revealSecret: 'open_sea_passage',
              grantItem: "Compas d'Amers en Laiton",
              unlockOpenSeaReason:
                "Convaincu de votre droiture, Yann allume les balises d'amers vers la Passe du Large.",
            }
          : undefined,
    });
  } else {
    rootOptions.push({
      id: 'yann_opt_route',
      label: 'Vérifier le cap entre les deux aiguilles du Nord',
      nextNodeId: 'route_counsel',
      tag: 'Cap ouvert',
      tone: 'cyan',
    });
  }

  rootOptions.push({
    id: 'yann_opt_ys_bell',
    label: ysBellRevealed
      ? "Revenir sur le Glas englouti d'Ys et le menhir"
      : "Interroger Yann sur le glas qui tinte sous la baie d'Ys",
    nextNodeId: 'ys_bell',
    tag: ysBellRevealed ? 'Secret connu' : 'Secret',
    action: {
      deltaTrust: 6,
      deltaSuspicion: -4,
      revealSecret: 'ys_bell_location',
      memoryNote: "A écouté l'avertissement de Yann sur le glas englouti d'Ys.",
    },
  });

  rootOptions.push({
    id: 'yann_opt_chapel',
    label: chapelRelicRevealed
      ? 'Honorer la mémoire du frère de Yann et de Sainte-Marine'
      : 'Respecter la chapelle en ruine et demander qui Yann y veille',
    nextNodeId: 'chapel_memory',
    tag: chapelRelicRevealed ? 'Médaillon confié' : 'Chapelle',
  });

  rootOptions.push({
    id: 'yann_opt_class',
    label: CLASS_OPTION_LABELS[state.classId],
    nextNodeId: 'class_bond',
    classTag: state.classId,
    action: {
      deltaTrust: 10,
      deltaSuspicion: -8,
      memoryNote: `A parlé à cœur ouvert selon sa voie (${state.classId}).`,
    },
  });

  if (state.braspartsBellRung) {
    rootOptions.push({
      id: 'yann_opt_brasparts',
      label: 'Évoquer la grande cloche de Brasparts qui a fendu le Voile',
      nextNodeId: 'brasparts_echo',
      tag: 'Fin Véritable',
      tone: 'gold',
      action: !state.openSeaUnlocked
        ? {
            deltaTrust: 25,
            deltaSuspicion: -20,
            newMood: 'trusting',
            revealSecret: 'open_sea_passage',
            grantItem: "Compas d'Amers en Laiton",
            unlockOpenSeaReason:
              "À l'appel de la cloche de Saint-Michel de Brasparts, Yann ouvre la Passe du Large.",
          }
        : {
            deltaTrust: 12,
            deltaSuspicion: -10,
            newMood: 'trusting',
          },
    });
  } else if (sealsCount > 0 || state.hermitMet || purifiedWaysidesCount > 0) {
    rootOptions.push({
      id: 'yann_opt_seals',
      label: `Faire le point sur le Finistère (${sealsCount}/3 sceaux · ${purifiedWaysidesCount}/8 pierres)`,
      nextNodeId: 'finistere_seals',
      tag: 'Finistère',
    });
  }

  rootOptions.push({
    id: 'yann_opt_leave',
    label: 'Laisser Yann à sa veille devant la lanterne',
    nextNodeId: 'CLOSE',
  });

  const nodes: Record<YannNodeId, YannDialogueNode> = {
    root: {
      id: 'root',
      speaker: YANN_SPEAKER,
      title: 'Gardien de la Chapelle de Crozon',
      text: rootText,
      motifMood: state.yann.mood === 'hostile' ? 'ominous' : 'calm',
      options: rootOptions,
    },

    ys_bell: {
      id: 'ys_bell',
      speaker: YANN_SPEAKER,
      title: "Le Glas Englouti d'Ys",
      text: "Quand la marée descend sous le grand grain d'équinoxe, les cloches d'airain de Ker-Ys sonnent encore sous les récifs au nord-ouest. Le vieux menhir du promontoire leur répond comme un diapason de pierre. Quiconque réveille ses runes attire le Sonneur Englouti hors de l'Annwn… mais c'est aussi le seul moyen de faire taire l'appel.",
      motifMood: 'ominous',
      options: [
        {
          id: 'yann_ys_back',
          label: 'Revenir à notre entretien',
          nextNodeId: 'root',
        },
        {
          id: 'yann_ys_leave',
          label: 'Prendre congé',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    chapel_memory: {
      id: 'chapel_memory',
      speaker: YANN_SPEAKER,
      title: 'La Chapelle de Sainte-Marine',
      text: chapelRelicRevealed
        ? "Tu portes déjà le Médaillon de Sainte-Marine que mon frère serrait avant son dernier appareillage. Garde-le près du cœur quand la brume de Pen-Hir ou d'Ys mord la peau — il sait repousser le sel maudit."
        : "Il y a vingt hivers, mon cadet Tanguy a voulu forcer la passe pendant que sonnait le glas d'Ys. La mer ne nous a rendu qu'une planche et ce vieux médaillon de bronze glissé sous l'autel fendu. Tant que je tiens cette lanterne, plus aucun fou ne franchira les récifs à l'aveugle.",
      motifMood: 'calm',
      options: [
        ...(!chapelRelicRevealed
          ? [
              {
                id: 'yann_chapel_honor',
                label: 'Jurer de respecter la mer et demander la garde du Médaillon',
                nextNodeId: 'chapel_medallion' as YannNodeId,
                tag: 'Relique · Médaillon',
                tone: 'gold' as const,
                action: {
                  deltaTrust: 14,
                  deltaSuspicion: -12,
                  newMood: 'intrigued' as YannMood,
                  revealSecret: 'chapel_relic' as const,
                  grantItem: 'Médaillon de Sainte-Marine',
                  memoryNote: 'A honoré la mémoire de Tanguy et reçu le Médaillon de Sainte-Marine.',
                  addLogbookNote: {
                    id: 'yann_tanguy_oath',
                    title: 'Serment de la Chapelle de Crozon',
                    summary:
                      "Yann vous a confié le Médaillon de Sainte-Marine, conservé sous l'autel depuis le naufrage de son frère Tanguy face au glas d'Ys.",
                    category: 'yann' as const,
                    artImage: artUrl('yann-tavern.webp'),
                  },
                },
              },
            ]
          : []),
        {
          id: 'yann_chapel_back',
          label: 'Revenir à notre entretien',
          nextNodeId: 'root',
        },
      ],
    },

    chapel_medallion: {
      id: 'chapel_medallion',
      speaker: YANN_SPEAKER,
      title: 'Le Médaillon de Sainte-Marine',
      text: "…Tiens. Prends ce bronze vert-de-gris. Il ne mérite pas de pourrir sous un autel noyé d'embruns pendant que le Voile gagne la lande. Qu'il protège ta gorge du sel de Pen-Hir et de l'haleine des spectres.",
      motifMood: 'calm',
      options: [
        {
          id: 'yann_med_back',
          label: 'Remercier Yann et poursuivre l’entretien',
          nextNodeId: 'root',
        },
        {
          id: 'yann_med_close',
          label: 'Reprendre la route',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    passage_ask: {
      id: 'passage_ask',
      speaker: YANN_SPEAKER,
      title: 'La Passe des Écueils',
      text: "La Passe du Large ? Entre les deux aiguilles de granit, une erreur de deux brasses ouvre une barque comme un coquillage ! Je ne rallume les feux d'amers que pour qui me prouve son sang-froid — ou pour qui aura fait taire le Sonneur Englouti au menhir.",
      motifMood: 'intense',
      options: [
        {
          id: 'yann_qte_negotiate',
          label: 'Négocier droit dans les yeux : promettre de fermer le Voile au large',
          nextNodeId: 'passage_negotiate_success',
          tag: 'Sang-Froid · Négociation',
          tone: 'gold',
          sangFroid: {
            intent: 'negotiate',
            difficulty:
              state.classId === 'passeur-ecume' || state.classId === 'barde-tisseur'
                ? 1.0
                : 1.22,
            badge: 'Sang-Froid · Négociation',
            playerLine:
              "Je ne suis ni pillard ni fou, Yann. Rallume tes feux d'amers et je porterai la lutte au-delà des récifs pour que plus aucun marin ne coule sous le glas.",
            successNodeId: 'passage_negotiate_success',
            failNodeId: 'passage_negotiate_fail',
          },
        },
        {
          id: 'yann_qte_bluff',
          label: 'Bluffer sur un mandat des anciens pilotes de Douarnenez',
          nextNodeId: 'passage_bluff_success',
          tag: 'Sang-Froid · Bluff',
          tone: 'crimson',
          sangFroid: {
            intent: 'bluff',
            difficulty: 1.42,
            badge: 'Sang-Froid · Bluff',
            playerLine:
              "Les anciens pilotes de Douarnenez m'ont mandaté avant la grande marée. Ouvre la passe sur-le-champ, veilleur, ou rends compte à la guilde.",
            successNodeId: 'passage_bluff_success',
            failNodeId: 'passage_bluff_fail',
          },
        },
        {
          id: 'yann_passage_back',
          label: 'Aborder un autre sujet pour gagner sa confiance',
          nextNodeId: 'root',
        },
      ],
    },

    passage_negotiate_success: {
      id: 'passage_negotiate_success',
      speaker: YANN_SPEAKER,
      title: "Feux d'Amers Rallumés",
      text: "Ton regard ne tremble pas d'un cil… Voilà vingt ans que personne ne m'avait parlé avec ce poids dans la voix. Soit ! Je ravive les balises d'amers au Nord et je te confie mon Compas de laiton. Tiens le cap entre les deux aiguilles !",
      motifMood: 'intense',
      action: {
        deltaTrust: 24,
        deltaSuspicion: -22,
        newMood: 'trusting',
        memoryNote: 'A soutenu le regard de Yann avec un sang-froid exemplaire.',
        revealSecret: 'open_sea_passage',
        grantItem: "Compas d'Amers en Laiton",
        unlockOpenSeaReason:
          "Votre sang-froid a convaincu Yann de rallumer les balises d'amers vers le large.",
      },
      options: [
        {
          id: 'yann_neg_ok_route',
          label: 'Demander les derniers détails du chenal',
          nextNodeId: 'route_counsel',
        },
        {
          id: 'yann_neg_ok_close',
          label: 'Rejoindre la barque au ponton',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    passage_negotiate_fail: {
      id: 'passage_negotiate_fail',
      speaker: YANN_SPEAKER,
      title: 'Refus du Veilleur',
      text: "Ta voix a flanché à la fin de ta phrase… Si tu hésites devant un vieux borgne, la houle des récifs te brisera en deux. Va prouver ta trempe au menhir du promontoire ou reviens quand tes nerfs seront plus secs.",
      motifMood: 'ominous',
      action: {
        deltaTrust: -8,
        deltaSuspicion: 14,
        newMood: 'wary',
        memoryNote: 'A hésité en négociant la Passe du Large.',
      },
      options: [
        {
          id: 'yann_neg_fail_back',
          label: 'Reprendre contenance et changer de sujet',
          nextNodeId: 'root',
        },
        {
          id: 'yann_neg_fail_close',
          label: 'Prendre congé',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    passage_bluff_success: {
      id: 'passage_bluff_success',
      speaker: YANN_SPEAKER,
      title: 'Le Pilote Cède',
      text: "Douarnenez, hein ? Hum… tu cites le vieux code des marées d'équinoxe sans bégayer, je dois te l'accorder. Prends ce Compas d'Amers, je rallume les balises du Nord. Mais si tu te perds, ne viens pas hanter ma chapelle !",
      motifMood: 'intense',
      action: {
        deltaTrust: 12,
        deltaSuspicion: -6,
        newMood: 'intrigued',
        memoryNote: 'A bluffé Yann avec un aplomb glacial sur les pilotes de Douarnenez.',
        revealSecret: 'open_sea_passage',
        grantItem: "Compas d'Amers en Laiton",
        unlockOpenSeaReason:
          "Votre aplomb sur les pilotes de Douarnenez a poussé Yann à allumer les balises du chenal.",
      },
      options: [
        {
          id: 'yann_bluff_ok_close',
          label: 'Remercier Yann et gagner la barque',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    passage_bluff_fail: {
      id: 'passage_bluff_fail',
      speaker: YANN_SPEAKER,
      title: 'Bluff Démasqué !',
      text: "Les pilotes de Douarnenez ?! Ha ! Le dernier qui connaissait mon code est mort sous les vagues avec mon frère ! Ne t'avise plus de me raconter des sornettes, ou je laisse ta barque pourrir dans la crique !",
      motifMood: 'ominous',
      action: {
        deltaTrust: -18,
        deltaSuspicion: 26,
        newMood: 'hostile',
        memoryNote: 'A tenté un bluff maladroit sur la guilde de Douarnenez.',
      },
      options: [
        {
          id: 'yann_bluff_fail_back',
          label: 'Apaiser la colère de Yann',
          nextNodeId: 'root',
        },
        {
          id: 'yann_bluff_fail_close',
          label: 'Se retirer prudemment',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    passage_granted: {
      id: 'passage_granted',
      speaker: YANN_SPEAKER,
      title: 'La Passe du Large Est Ouverte',
      text: "Tu m'as montré ce que tu vaux, voyageur. Je rallume les deux braseros d'amers au nord de la crique et je te remets mon Compas de laiton. Garde le cap franc entre les aiguilles de granit !",
      motifMood: 'intense',
      options: [
        {
          id: 'yann_grant_route',
          label: 'Écouter ses conseils de navigation',
          nextNodeId: 'route_counsel',
        },
        {
          id: 'yann_grant_close',
          label: 'Reprendre la barque',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    passage_wraiths_report: {
      id: 'passage_wraiths_report',
      speaker: YANN_SPEAKER,
      title: 'Le Sonneur Englouti Terrassé',
      text: "Tu l'as renvoyé au fond de l'abîme… Mes mains tremblent encore d'entendre enfin le silence après le glas. Prends mon Compas d'Amers ! Les balises s'embrasent au Nord : la Passe du Large est ouverte pour toi, frère de veille.",
      motifMood: 'intense',
      options: [
        {
          id: 'yann_wr_route',
          label: 'Vérifier le cap entre les aiguilles du Nord',
          nextNodeId: 'route_counsel',
        },
        {
          id: 'yann_wr_close',
          label: 'Gagner la barque vers le large',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    class_bond: {
      id: 'class_bond',
      speaker: YANN_SPEAKER,
      title: 'Parole de Veilleur',
      text: CLASS_BOND_LINES[state.classId],
      motifMood: 'calm',
      options: [
        {
          id: 'yann_bond_back',
          label: 'Revenir à notre entretien',
          nextNodeId: 'root',
        },
        {
          id: 'yann_bond_close',
          label: 'Prendre congé',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    finistere_seals: {
      id: 'finistere_seals',
      speaker: YANN_SPEAKER,
      title: `Les Terres du Finistère (${sealsCount}/3 sceaux)`,
      text:
        sealsCount === 3
          ? "Pen-Hir, le Gouffre du Youdig et Roc'h Ruz… Tu as brisé les trois chaînes du Voile ! Ne tarde pas : monte voir Frère Ronan au sommet du Mont Saint-Michel de Brasparts et fais sonner sa cloche d'airain avant d'appareiller !"
          : `J'ai appris par les mouettes et le vent d'est que tu parcours tout le pays (${sealsCount}/3 sceaux rompus, ${purifiedWaysidesCount}/8 pierres maudites apaisées, ${relicCount}/9 reliques). Si tu veux déchirer le Voile pour de bon, purifie Pen-Hir, le Youdig et Roc'h Ruz, puis va sonner la cloche de Frère Ronan à Brasparts.`,
      motifMood: 'calm',
      options: [
        ...(purifiedWaysidesCount > 0
          ? [
              {
                id: 'yann_to_waysides',
                label: `Parler des pierres maudites purifiées (${purifiedWaysidesCount}/8)`,
                nextNodeId: 'waysides_report' as YannNodeId,
              },
            ]
          : []),
        {
          id: 'yann_seals_back',
          label: 'Revenir à notre entretien',
          nextNodeId: 'root',
        },
      ],
    },

    waysides_report: {
      id: 'waysides_report',
      speaker: YANN_SPEAKER,
      title: `Pierres Maudites Apaisées (${purifiedWaysidesCount}/8)`,
      text:
        purifiedWaysidesCount >= 8
          ? "Toutes les pierres levées et les petits dolmens de la presqu'île dorment à nouveau en paix… Tu as nettoyé les sentiers mieux qu'une procession de cent moines."
          : `Tu as déjà apaisé ${purifiedWaysidesCount} pierre${purifiedWaysidesCount > 1 ? 's' : ''} maudite${purifiedWaysidesCount > 1 ? 's' : ''} sur nos chemins. Chaque cairn purifié affaiblit l'emprise de l'Annwn et renforce ta trempe avant les grands sanctuaires.`,
      motifMood: 'calm',
      options: [
        {
          id: 'yann_ws_back',
          label: 'Revenir à notre entretien',
          nextNodeId: 'root',
        },
      ],
    },

    brasparts_echo: {
      id: 'brasparts_echo',
      speaker: YANN_SPEAKER,
      title: 'Le Glas de Saint-Michel de Brasparts',
      text: "Quand l'airain de Brasparts a roulé par-dessus les nuages, même les eaux noires de la crique se sont fendues d'un éclat d'or ! Tu portes l'Écho de Saint-Michel : lorsque ta barque franchira la Passe du Large, ce ne sera pas une fuite, mais la délivrance de toute la Cornouaille.",
      motifMood: 'intense',
      options: [
        {
          id: 'yann_br_route',
          label: 'Vérifier le cap vers les balises du Nord',
          nextNodeId: 'route_counsel',
        },
        {
          id: 'yann_br_close',
          label: 'Appareiller vers le large',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    route_counsel: {
      id: 'route_counsel',
      speaker: YANN_SPEAKER,
      title: 'Cap sur la Passe du Large',
      text: state.trueEndingArmed
        ? "Pousse les avirons plein Nord entre les deux aiguilles de granit jusqu'aux balises embrasées. Avec le Glas de Brasparts qui résonne dans ta lanterne, les flèches englouties d'Ys s'inclineront devant ta proue."
        : "Redescends au ponton, prends la barque et garde le cap plein Nord droit entre les deux pics granitiques où flambent mes balises. Et si tu veux offrir au pays une délivrance complète avant de partir, songe aux trois sceaux du Finistère et à la cloche de Brasparts.",
      motifMood: 'calm',
      options: [
        {
          id: 'yann_route_back',
          label: 'Revenir à notre entretien',
          nextNodeId: 'root',
        },
        {
          id: 'yann_route_close',
          label: 'Bon vent, Yann le Veilleur',
          nextNodeId: 'CLOSE',
        },
      ],
    },
  };

  return {
    classId: state.classId,
    sealsCount,
    relicCount,
    purifiedWaysidesCount,
    yann: state.yann,
    openSeaUnlocked: state.openSeaUnlocked,
    chapelRelicRevealed,
    ysBellRevealed,
    nodes,
  };
}
