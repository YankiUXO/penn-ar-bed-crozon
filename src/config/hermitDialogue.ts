import { countFinistereSeals } from './bounties';
import { ClassId } from './classes';
import { RelicId } from './relics';

export type HermitNodeId =
  | 'root'
  | 'seals_status'
  | 'ys_lore'
  | 'class_counsel'
  | 'relics_reflection'
  | 'bell_blessing';

export interface HermitDialogueAction {
  markHermitMet?: boolean;
  acceptBraspartsQuest?: boolean;
  addLogbookNote?: {
    id: string;
    title: string;
    summary: string;
    category?: 'exploration' | 'ritual' | 'navigation' | 'yann' | 'combat';
  };
  healBlessing?: boolean;
}

export interface HermitDialogueOption {
  id: string;
  label: string;
  nextNodeId: HermitNodeId | 'CLOSE';
  action?: HermitDialogueAction;
}

export interface HermitDialogueNode {
  id: HermitNodeId;
  speaker: string;
  title: string;
  text: string;
  options: HermitDialogueOption[];
  action?: HermitDialogueAction;
}

export interface HermitStateInput {
  classId: ClassId;
  relics: ReadonlyArray<RelicId>;
  penHirCleared: boolean;
  yeunElezCleared: boolean;
  rochRuzCleared: boolean;
  bossDefeated: boolean;
  braspartsBellRung: boolean;
  hermitMet: boolean;
}

export interface HermitDialogueContext {
  classId: ClassId;
  sealsCount: number;
  penHirCleared: boolean;
  yeunElezCleared: boolean;
  rochRuzCleared: boolean;
  bossDefeated: boolean;
  braspartsBellRung: boolean;
  hermitMet: boolean;
  relicCount: number;
  nodes: Record<HermitNodeId, HermitDialogueNode>;
}

const HERMIT_SPEAKER = 'Frère Ronan';

const CLASS_GREETINGS: Record<ClassId, string> = {
  'garde-menhir':
    "Que la paix des hautes pierres soit avec toi, Garde-Menhir. Ton marteau résonne comme le granit des anciens alignements ; la chapelle de Saint-Michel attendait une main assez ferme pour tenir le battant de la cloche.",
  'passeur-ecume':
    "Tu as gravi jusqu'au dôme avec le sel d'Iroise encore figé sur ton manteau, Passeur d'Écume. Peu d'hommes de mer quittent leurs amarres pour écouter le vent des Monts d'Arrée — sois le bienvenu sous ce toit de schiste.",
  'barde-tisseur':
    "Approche, Barde-Tisseur. Même dans la bourrasque, j'ai cru entendre l'écho de tes cordes monter depuis la lande. Ici, point de gwerz profane : seule la vieille cloche d'airain sait couvrir le chant englouti d'Ys.",
  'ombrier-yeun':
    "Marcheur du Yeun Elez… Ne crains pas mon regard, mon frère de brume. Ceux qui arpentent la tourbe du Youdig comprennent mieux que les seigneurs pourquoi le seuil entre les vivants et l'Annwn exige un veilleur.",
};

const CLASS_COUNSEL: Record<ClassId, string> = {
  'garde-menhir':
    "Ta force réside dans la patience de la pierre : tiens ta garde devant le fer des spectres, puis réponds par la Brisure. Lorsqu'un colosse vacille, toute la falaise cède avec lui.",
  'passeur-ecume':
    "Lis la houle du combat comme tu lis les lames de Pen-Hir. Les assauts écarlates du Voile brisent les boucliers trop rigides ; seule l'esquive souple ouvre la fenêtre vers le large.",
  'barde-tisseur':
    "Ne sous-estime jamais le poids d'un accord juste. Ta complainte fissure la volonté des ombres, et Yann le Veilleur à la crique cède plus volontiers à la parole droite qu'à la menace.",
  'ombrier-yeun':
    "Marque les âmes errantes avant de les frapper : la brume du Yeun Elez révèle leurs failles. Et prends garde en bas au Youdig — la tourbe reconnaît ses enfants et ne pardonne pas la précipitation.",
};

function buildSealsRemainingText(state: HermitStateInput, sealsCount: number): string {
  if (state.braspartsBellRung) {
    return "Les trois sceaux du Finistère sont rompus et l'airain de Saint-Michel a déjà répondu. Pen-Hir, le Youdig et Roc'h Ruz reposent enfin dans le silence du vent. Va à présent achever ta route sur la crique d'Ys.";
  }

  if (sealsCount === 3) {
    return "Gloire à la veille ancienne ! Pen-Hir, le Gouffre du Youdig et Roc'h Ruz sont tous trois purifiés. Les trois chaînes du Voile cèdent enfin : approche de la Cloche de Brasparts et fais retentir son airain sacré !";
  }

  const missing: string[] = [];
  if (!state.penHirCleared) {
    missing.push("la Pointe de Pen-Hir à l'ouest, face aux Tas de Pois");
  }
  if (!state.yeunElezCleared) {
    missing.push("le Gouffre du Youdig au cœur du marais du Yeun Elez");
  }
  if (!state.rochRuzCleared) {
    missing.push("la cime de Roc'h Ruz sur la crête orientale des Monts d'Arrée");
  }

  return `Tu as déjà rompu ${sealsCount} sceau${sealsCount > 1 ? 'x' : ''} sur trois. Tant que les autres veillent, la cloche du sanctuaire restera sourde au Voile. Il te reste à purifier : ${missing.join(' ; ')}.`;
}

function buildRelicsReflectionText(relicCount: number, braspartsBellRung: boolean): string {
  if (braspartsBellRung && relicCount >= 9) {
    return "Neuf reliques reposent désormais en ta garde… Tout ce que la Cornouaille et l'Arrée ont forgé contre la marée d'Ys brille autour de ta lanterne. Même le Sonneur Englouti ne peut plus soutenir ce regard.";
  }
  if (relicCount >= 6) {
    return `Je sens déjà ${relicCount} reliques d'Ys pulser sous ton manteau. Leur poids n'est pas celui du fer, mais celui des serments tenus par les anciens veilleurs de notre terre.`;
  }
  if (relicCount >= 3) {
    return `Déjà ${relicCount} reliques répondent à ton appel. Chaque éclat de granit, de tourbe ou de laiton affine ta résistance contre le glas englouti — poursuis ta veille sans relâche.`;
  }
  if (relicCount >= 1) {
    return `Tu portes ${relicCount} relique${relicCount > 1 ? 's' : ''} ancienne${relicCount > 1 ? 's' : ''}. C'est un modeste viatique face à l'abîme, mais les stèles et les trois sceaux t'offriront davantage de lumière.`;
  }
  return "Tes mains sont encore vierges de toute relique d'Ys. Explore les landes de Crozon, le Tumulus, la chapelle de Yann et les trois hauts-lieux du Finistère pour rassembler la mémoire des anciens.";
}

export function buildHermitDialogueContext(state: HermitStateInput): HermitDialogueContext {
  const sealsCount = countFinistereSeals(state);
  const relicCount = state.relics.length;

  let rootText = CLASS_GREETINGS[state.classId];
  if (state.braspartsBellRung) {
    rootText =
      "L'écho de la grande cloche flotte encore entre les nuages d'Arrée… Grâce à toi, la montagne a répondu au glas d'Ys et le Voile s'est fendu. Que souhaites-tu entendre avant de reprendre la route ?";
  } else if (sealsCount === 3) {
    rootText = `${rootText} Les trois sceaux ont fléchi sous tes pas — la corde de la cloche de Saint-Michel n'attend plus que ta main.`;
  } else if (state.hermitMet) {
    rootText = `Te revoilà au sommet de Brasparts, voyageur (${sealsCount}/3 sceaux rompus). Le grain tourne autour du dôme et la lampe de l'autel brûle pour toi.`;
  }

  const rootAction: HermitDialogueAction = {
    markHermitMet: true,
    acceptBraspartsQuest: true,
  };

  const nodes: Record<HermitNodeId, HermitDialogueNode> = {
    root: {
      id: 'root',
      speaker: HERMIT_SPEAKER,
      title: 'Ermite du Mont Saint-Michel',
      text: rootText,
      action: rootAction,
      options: [
        {
          id: 'opt_seals',
          label:
            sealsCount === 3 && !state.braspartsBellRung
              ? 'La cloche est prête : que dois-je faire ?'
              : 'Où en sont les trois sceaux du Finistère ?',
          nextNodeId: 'seals_status',
        },
        {
          id: 'opt_ys_lore',
          label: "Pourquoi la cloche de Brasparts répond-elle à Ys ?",
          nextNodeId: 'ys_lore',
          action: {
            addLogbookNote: {
              id: 'hermit_ys_lore',
              title: 'Parole de Frère Ronan : La Cloche de Brasparts',
              summary:
                "Selon Frère Ronan, la cloche du Mont Saint-Michel fut fondue jadis pour équilibrer le glas englouti d'Ys. Seule la rupture des trois sceaux — Pen-Hir, le Youdig et Roc'h Ruz — libère sa voix d'airain.",
              category: 'ritual',
            },
          },
        },
        {
          id: 'opt_class',
          label: 'Quel conseil donnes-tu à ma voie ?',
          nextNodeId: 'class_counsel',
        },
        {
          id: 'opt_relics',
          label: `Observer les reliques que je porte (${relicCount}/9)`,
          nextNodeId: 'relics_reflection',
        },
        {
          id: 'opt_blessing',
          label: "Recevoir la bénédiction du sanctuaire (soin complet)",
          nextNodeId: 'bell_blessing',
          action: {
            healBlessing: true,
            addLogbookNote: {
              id: 'brasparts_blessing',
              title: 'Bénédiction de Saint-Michel de Brasparts',
              summary:
                "Frère Ronan a béni votre lanterne au seuil du sanctuaire des cimes, restaurant vos forces contre les brumes de l'Annwn.",
              category: 'exploration',
            },
          },
        },
        {
          id: 'opt_leave',
          label: 'Reprendre la veille sur le sommet',
          nextNodeId: 'CLOSE',
        },
      ],
    },
    seals_status: {
      id: 'seals_status',
      speaker: HERMIT_SPEAKER,
      title: `Les Trois Sceaux (${sealsCount}/3)`,
      text: buildSealsRemainingText(state, sealsCount),
      options: [
        {
          id: 'opt_back_seals',
          label: 'Revenir aux questions',
          nextNodeId: 'root',
        },
        {
          id: 'opt_close_seals',
          label: 'Prendre congé',
          nextNodeId: 'CLOSE',
        },
      ],
    },
    ys_lore: {
      id: 'ys_lore',
      speaker: HERMIT_SPEAKER,
      title: "L'Airain contre le Glas",
      text: "Lorsque la mer engloutit Ys, nos pères fondirent cette cloche avec trois grains de terre bénite : le grès de Pen-Hir, la tourbe du Youdig et le quartz de Roc'h Ruz. Tant que les spectres souillent ces trois points, la cloche reste muette comme une pierre.",
      options: [
        {
          id: 'opt_to_seals',
          label: 'Quels sceaux me reste-t-il à rompre ?',
          nextNodeId: 'seals_status',
        },
        {
          id: 'opt_back_lore',
          label: 'Revenir aux questions',
          nextNodeId: 'root',
        },
      ],
    },
    class_counsel: {
      id: 'class_counsel',
      speaker: HERMIT_SPEAKER,
      title: 'Conseil du Veilleur',
      text: `${CLASS_COUNSEL[state.classId]}${state.bossDefeated ? " Tu as déjà vaincu le Sonneur Englouti au menhir : si tu souhaites l'affronter de nouveau sous le signe de Saint-Michel, la cloche te prêtera sa force." : ''}`,
      options: [
        {
          id: 'opt_back_class',
          label: 'Revenir aux questions',
          nextNodeId: 'root',
        },
        {
          id: 'opt_close_class',
          label: 'Merci, Frère Ronan',
          nextNodeId: 'CLOSE',
        },
      ],
    },
    relics_reflection: {
      id: 'relics_reflection',
      speaker: HERMIT_SPEAKER,
      title: `Mémoire des Reliques (${relicCount}/9)`,
      text: buildRelicsReflectionText(relicCount, state.braspartsBellRung),
      options: [
        {
          id: 'opt_back_relics',
          label: 'Revenir aux questions',
          nextNodeId: 'root',
        },
        {
          id: 'opt_close_relics',
          label: 'Prendre congé',
          nextNodeId: 'CLOSE',
        },
      ],
    },
    bell_blessing: {
      id: 'bell_blessing',
      speaker: HERMIT_SPEAKER,
      title: 'Bénédiction du Sanctuaire',
      text: "Que la lumière du mont chasse le froid de l'Iroise hors de tes os. J'ai ravivé l'huile de ta lanterne et prononcé la vieille prière des veilleurs — tes forces et ton souffle te sont pleinement rendus.",
      options: [
        {
          id: 'opt_back_blessing',
          label: 'Revenir aux questions',
          nextNodeId: 'root',
        },
        {
          id: 'opt_close_blessing',
          label: 'Poursuivre ma route',
          nextNodeId: 'CLOSE',
        },
      ],
    },
  };

  return {
    classId: state.classId,
    sealsCount,
    penHirCleared: state.penHirCleared,
    yeunElezCleared: state.yeunElezCleared,
    rochRuzCleared: state.rochRuzCleared,
    bossDefeated: state.bossDefeated,
    braspartsBellRung: state.braspartsBellRung,
    hermitMet: state.hermitMet,
    relicCount,
    nodes,
  };
}
