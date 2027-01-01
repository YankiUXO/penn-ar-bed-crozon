import { countFinistereSeals } from './bounties';
import { ClassId } from './classes';
import type { WaysideSiteId } from './worldContract';
import { RelicId } from './relics';

export type KatellNodeId =
  | 'root'
  | 'sanctuary_heal'
  | 'barrow_rumor'
  | 'cove_and_yann'
  | 'ys_warning'
  | 'ys_verse_success'
  | 'ys_verse_fail'
  | 'class_reading'
  | 'finistere_omens'
  | 'provisions_craft';

export interface KatellDialogueAction {
  setMood?: 'warm' | 'ominous';
  healSanctuary?: boolean;
  addLogbookNote?: {
    id: string;
    title: string;
    summary: string;
    category?: 'exploration' | 'ritual' | 'navigation' | 'yann' | 'combat';
    artImage?: string;
  };
}

export interface KatellSangFroidPrompt {
  intent: 'bluff' | 'intimidate' | 'negotiate';
  difficulty: number;
  badge: string;
  playerLine: string;
  successNodeId: KatellNodeId;
  failNodeId: KatellNodeId;
}

export interface KatellDialogueOption {
  id: string;
  label: string;
  nextNodeId: KatellNodeId | 'CLOSE';
  tag?: string;
  classTag?: ClassId;
  tone?: 'default' | 'gold' | 'cyan' | 'crimson';
  sangFroid?: KatellSangFroidPrompt;
  action?: KatellDialogueAction;
}

export interface KatellDialogueNode {
  id: KatellNodeId;
  speaker: string;
  title: string;
  text: string;
  motifMood?: 'calm' | 'intense' | 'ominous';
  options: KatellDialogueOption[];
  action?: KatellDialogueAction;
}

export interface KatellDialogueStateInput {
  classId: ClassId;
  katellMood: 'warm' | 'ominous';
  barrowCleared: boolean;
  menhirActivated: boolean;
  bossDefeated: boolean;
  openSeaUnlocked: boolean;
  penHirCleared: boolean;
  yeunElezCleared: boolean;
  rochRuzCleared: boolean;
  hermitMet: boolean;
  braspartsBellRung: boolean;
  trueEndingArmed: boolean;
  relics: ReadonlyArray<RelicId>;
  purifiedWaysides: ReadonlyArray<WaysideSiteId>;
  hp: number;
  maxHp: number;
}

export interface KatellDialogueContext {
  classId: ClassId;
  sealsCount: number;
  relicCount: number;
  purifiedWaysidesCount: number;
  katellMood: 'warm' | 'ominous';
  needsHeal: boolean;
  nodes: Record<KatellNodeId, KatellDialogueNode>;
}

const KATELL_SPEAKER = 'Katell la Guérisseuse';

const CLASS_GREETINGS: Record<ClassId, string> = {
  'garde-menhir':
    "Réchauffe tes mains près de la braise, Garde-Menhir. Ton marteau sent la pierre levée et le fer froid… On dit que le grand menhir du promontoire bourdonne depuis la marée haute, et que le Sonneur Englouti remue sous les vagues.",
  'passeur-ecume':
    "Un marin d'Iroise dans nos landes ! Assieds-toi près du chaudron, Passeur. Si tu descends au Nord vers la Crique de Crozon, méfie-toi du Tumulus après le pont — et du vieux Yann à la chapelle, il a la rancune salée.",
  'barde-tisseur':
    "Entre dans la lueur du foyer, Barde-Tisseur. Tes cordes vibrent déjà à l'appel du Nord… Prends une bolée de tisane avant de franchir le ruisseau : certains vieux gwerzioù réveillent ce qui dort sous les pierres.",
  'ombrier-yeun':
    "Approche du feu, enfant du Yeun Elez… Je sens l'armoise et la tourbe noire sur ton manteau. Entre herboristes du seuil, prends garde : le Voile saigne plus fort sur cette côte que dans tes marais.",
};

const CLASS_READINGS: Record<ClassId, string> = {
  'garde-menhir':
    "Dans la cendre de bruyère, je lis la ligne droite du granit : tu encaisses ce qui briserait un autre homme. Garde ton Élan pour briser les carapaces de quartz dans l'Arrée, et laisse le fer du Sonneur se rompre sur ta parade.",
  'passeur-ecume':
    "La fumée tourne comme un courant de raz autour de tes épaules. Ne te fige jamais devant les lueurs écarlates du Voile : ton salut est dans le pas glissé, l'esquive vive et l'œil sûr sur la houle.",
  'barde-tisseur':
    "Les braises crépitent en mesure quand tu parles. Ta voix sait autant fermer les plaies que fendre le cœur des ombres — et devant un vieux marin têtu comme Yann, un ton posé ouvre plus de portes qu'une hache.",
  'ombrier-yeun':
    "La flamme bleuit à ton approche, mais ne tremble pas. Marque tes ennemis du sceau de l'Annwn avant de frapper, et prends garde en redescendant vers le Youdig : la tourbe reconnaît ses enfants.",
};

function artUrl(file: string): string {
  const base = import.meta.env?.BASE_URL || '/';
  const norm = base.endsWith('/') ? base : `${base}/`;
  return `${norm}art/${file}`;
}

export function buildKatellDialogueContext(
  state: KatellDialogueStateInput
): KatellDialogueContext {
  const sealsCount = countFinistereSeals(state);
  const relicCount = state.relics.length;
  const purifiedWaysidesCount = state.purifiedWaysides.length;
  const needsHeal = state.hp < state.maxHp;

  let rootText = CLASS_GREETINGS[state.classId];
  if (state.braspartsBellRung) {
    rootText =
      "Bénie soit la montagne ! Même nos vieilles poutres de Ker-Ys ont vibré quand la grande cloche de Brasparts a répondu au glas d'Ys. La bruyère sent à nouveau la pluie claire — repose-toi autant qu'il te plaira près de mon feu.";
  } else if (state.bossDefeated) {
    rootText =
      "Les mouettes reviennent déjà tourner au-dessus des toits de chaume… On dit que tu as fait taire le Sonneur Englouti sur la falaise ! Viens reprendre des forces près du chaudron, héros de la lande.";
  } else if (state.katellMood === 'ominous') {
    rootText =
      "Le feu fume bas ce soir et le vent tourne à l'ouest… Reste près de la braise un instant, voyageur, et écoute bien avant de repartir sous le grain.";
  }

  const rootOptions: KatellDialogueOption[] = [
    {
      id: 'katell_opt_heal',
      label: needsHeal
        ? 'Boire une tisane brûlante et refaire ses provisions (100 % PV & Besace)'
        : 'Se réchauffer près du chaudron et refaire ses provisions',
      nextNodeId: 'sanctuary_heal',
      tag: 'Sanctuaire',
      tone: 'gold',
      action: {
        setMood: 'warm',
        healSanctuary: true,
      },
    },
    {
      id: 'katell_opt_barrow',
      label: state.barrowCleared
        ? 'Parler du Tumulus des Landes purifié et du Torc'
        : 'Interroger Katell sur le Tumulus au nord du pont',
      nextNodeId: 'barrow_rumor',
      tag: state.barrowCleared ? 'Purifié' : 'Rumeur',
      action: {
        setMood: state.barrowCleared ? 'warm' : 'ominous',
        addLogbookNote: {
          id: 'katell_barrow_rumor',
          title: 'Rumeur de Ker-Ys : Le Tumulus des Landes',
          summary:
            "Katell avertit qu'au-delà du Pont du Ruisseau, le vieux Tumulus entouré de pierres levées laisse échapper une brume pâle. Un ancien Torc runique reposerait parmi les ombres qui hantent son seuil.",
          category: 'exploration',
          artImage: artUrl('ritual-menhir.webp'),
        },
      },
    },
    {
      id: 'katell_opt_yann',
      label: 'Demander la route vers la Crique et comment aborder Yann',
      nextNodeId: 'cove_and_yann',
      tag: 'Crique & Yann',
      action: {
        setMood: 'warm',
        addLogbookNote: {
          id: 'katell_yann_rumor',
          title: 'Conseil de Katell : Yann et la Chapelle',
          summary:
            "En descendant plein Nord depuis Ker-Ys jusqu'au promontoire de la crique, on rejoint la grève et la barque vers la chapelle. Yann le Veilleur s'y terre depuis la noyade de son frère ; il se méfie des étrangers mais honore la franchise.",
          category: 'yann',
          artImage: artUrl('yann-tavern.webp'),
        },
      },
    },
    {
      id: 'katell_opt_ys',
      label: "Écouter l'avertissement sur le Glas d'Ys et les assauts écarlates",
      nextNodeId: 'ys_warning',
      tag: 'Présage',
      tone: 'cyan',
      action: {
        setMood: 'ominous',
        addLogbookNote: {
          id: 'katell_ys_rumor',
          title: 'Avertissement : Le Glas du Sonneur Englouti',
          summary:
            "Katell murmure que la cloche immergée d'Ys tinte sous les récifs avant chaque grain noir. Les assauts écarlates du Voile brisent toute garde : seule une esquive vive permet d'y échapper.",
          category: 'combat',
          artImage: artUrl('dolmen-combat.webp'),
        },
      },
    },
    {
      id: 'katell_opt_class',
      label: 'Demander ce que Katell lit dans la cendre pour ma voie',
      nextNodeId: 'class_reading',
      classTag: state.classId,
    },
    {
      id: 'katell_opt_finistere',
      label: `Parler des Trois Sceaux et des routes du Finistère (${sealsCount}/3)`,
      nextNodeId: 'finistere_omens',
      tag: 'Finistère',
      action: {
        addLogbookNote: {
          id: 'katell_brasparts_rumor',
          title: 'Récit de Katell : Les Trois Sceaux & Brasparts',
          summary:
            "Katell rappelle qu'au-delà de Crozon s'étendent Pen-Hir, le Gouffre du Youdig et Roc'h Ruz. Lorsque ces trois sceaux seront purifiés, la cloche de Frère Ronan au Mont Saint-Michel de Brasparts pourra répondre au glas d'Ys.",
          category: 'ritual',
          artImage: artUrl('cliff-menhir.webp'),
        },
      },
    },
    {
      id: 'katell_opt_provisions',
      label: 'Parler des remèdes, du Cidre de Ker-Ys et du Sel d’Iroise',
      nextNodeId: 'provisions_craft',
      tag: 'Provisions',
    },
    {
      id: 'katell_opt_leave',
      label: 'Remercier Katell et reprendre la route',
      nextNodeId: 'CLOSE',
    },
  ];

  const nodes: Record<KatellNodeId, KatellDialogueNode> = {
    root: {
      id: 'root',
      speaker: KATELL_SPEAKER,
      title: 'Herboriste du Hameau de Ker-Ys',
      text: rootText,
      motifMood: state.katellMood === 'ominous' ? 'ominous' : 'calm',
      options: rootOptions,
    },

    sanctuary_heal: {
      id: 'sanctuary_heal',
      speaker: KATELL_SPEAKER,
      title: 'Tisane de Bruyère & Provisions',
      text: "Bois doucement tant que l'armoise fume. J'ai aussi complété ta besace avec du cidre de Ker-Ys, du baume de tourbe, de l'huile de lanterne et une pincée de gros sel d'Iroise. Reviens au foyer ou à l'âtre de la taverne chaque fois que le Voile t'entame.",
      motifMood: 'calm',
      options: [
        {
          id: 'katell_heal_back',
          label: 'Poser une autre question',
          nextNodeId: 'root',
        },
        {
          id: 'katell_heal_close',
          label: 'Merci Katell, je repars',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    barrow_rumor: {
      id: 'barrow_rumor',
      speaker: KATELL_SPEAKER,
      title: 'Le Tumulus des Landes',
      text: state.barrowCleared
        ? "Tu as donc dissipé la brume du Tumulus et repris le vieux Torc ! Les anciens chefs dormaient sous ce tertre bien avant la chute d'Ys. Leur bronze te prêtera de l'Élan dès le premier souffle de chaque combat."
        : "Juste après le Pont du Ruisseau de Ker-Ys, le vieux Tumulus entouré de pierres dressées laisse échapper une lueur bleutée chaque soir. Les anciens disent qu'un Torc runique y repose — mais des ombres gardent son seuil.",
      motifMood: state.barrowCleared ? 'calm' : 'ominous',
      options: [
        {
          id: 'katell_barrow_back',
          label: 'Revenir au foyer',
          nextNodeId: 'root',
        },
        {
          id: 'katell_barrow_close',
          label: 'Prendre congé',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    cove_and_yann: {
      id: 'cove_and_yann',
      speaker: KATELL_SPEAKER,
      title: 'La Crique & Yann le Veilleur',
      text: state.openSeaUnlocked
        ? "Ainsi le vieux Yann a fini par rallumer ses balises d'amers pour toi… Il cache un cœur droit sous sa croûte de sel. Que la houle te porte loin au-delà des récifs."
        : "Suis le sentier plein Nord après le pont et le Tumulus jusqu'au belvédère de la Crique de Crozon. Sur la grève t'attend une barque pour gagner la chapelle de l'îlot. Yann y veille seul depuis le naufrage de son frère Tanguy : ne le brusque pas, parle vrai, et honore sa chapelle.",
      motifMood: 'calm',
      options: [
        {
          id: 'katell_yann_back',
          label: 'Revenir au foyer',
          nextNodeId: 'root',
        },
        {
          id: 'katell_yann_close',
          label: 'Prendre congé',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    ys_warning: {
      id: 'ys_warning',
      speaker: KATELL_SPEAKER,
      title: "Le Glas du Sonneur d'Ys",
      text: "Quand la brume se charge d'un rouge de forge, ne cherche pas à parer : les frappes écarlates du Voile fendent le fer comme du bois sec. Esquive d'un bond ! Et méfie-toi des feintes — certaines ombres retiennent leur bras une demi-seconde avant d'abattre le coup.",
      motifMood: 'ominous',
      options: [
        {
          id: 'katell_qte_verse',
          label: "Sonder Katell sur le vieux couplet interdit du Glas d'Ys",
          nextNodeId: 'ys_verse_success',
          tag: 'Sang-Froid · Écoute',
          tone: 'gold',
          sangFroid: {
            intent: 'negotiate',
            difficulty: 1.12,
            badge: 'Sang-Froid · Parole calme',
            playerLine:
              "Tu connais la fin du vieux chant d'Ys que personne n'ose réciter ici, Katell. Dis-la moi sans crainte — c'est le seul moyen de rompre le maléfice.",
            successNodeId: 'ys_verse_success',
            failNodeId: 'ys_verse_fail',
          },
        },
        {
          id: 'katell_ys_back',
          label: 'Revenir au foyer',
          nextNodeId: 'root',
        },
      ],
    },

    ys_verse_success: {
      id: 'ys_verse_success',
      speaker: KATELL_SPEAKER,
      title: 'Le Couplet Oublié de Ker-Ys',
      text: "Ta voix porte la sérénité des veilleurs d'autrefois… Écoute alors : « Quand l'airain du gouffre appelle, seul l'airain des cimes peut lui répondre. » Si tu romps les trois sceaux du Finistère et sonnes la cloche de Frère Ronan à Brasparts, le Voile d'Airain du Sonneur se brisera comme verre.",
      motifMood: 'intense',
      action: {
        setMood: 'warm',
        addLogbookNote: {
          id: 'katell_ys_verse',
          title: "Secret de Katell : Le Couplet d'Airain",
          summary:
            "Katell vous a confié le vieux verset interdit : « Quand l'airain du gouffre appelle, seul l'airain des cimes peut lui répondre. » L'Écho de Saint-Michel de Brasparts brise instantanément le Voile d'Airain du Sonneur Englouti.",
          category: 'ritual',
          artImage: artUrl('ritual-menhir.webp'),
        },
      },
      options: [
        {
          id: 'katell_vs_back',
          label: 'Revenir au foyer',
          nextNodeId: 'root',
        },
        {
          id: 'katell_vs_close',
          label: 'Graver ces mots en mémoire',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    ys_verse_fail: {
      id: 'ys_verse_fail',
      speaker: KATELL_SPEAKER,
      title: 'Frisson devant le Feu',
      text: "Chut ! Ne prononce pas ce nom trop fort quand la pluie frappe l'ardoise… Les braises viennent de pâlir. Reprends ton souffle avant d'appeler ce que nos grands-mères taisaient à la veillée.",
      motifMood: 'ominous',
      action: {
        setMood: 'ominous',
      },
      options: [
        {
          id: 'katell_vf_back',
          label: 'Apaiser Katell et revenir aux questions',
          nextNodeId: 'root',
        },
      ],
    },

    class_reading: {
      id: 'class_reading',
      speaker: KATELL_SPEAKER,
      title: 'Lecture des Cendres',
      text: CLASS_READINGS[state.classId],
      motifMood: 'calm',
      options: [
        {
          id: 'katell_class_back',
          label: 'Revenir au foyer',
          nextNodeId: 'root',
        },
        {
          id: 'katell_class_close',
          label: 'Prendre congé',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    finistere_omens: {
      id: 'finistere_omens',
      speaker: KATELL_SPEAKER,
      title: `Routes du Finistère (${sealsCount}/3 sceaux)`,
      text: state.braspartsBellRung
        ? `Les trois sceaux ont cédé, ${purifiedWaysidesCount}/8 pierres maudites reposent en paix et tu portes ${relicCount}/9 reliques d'Ys. Tout le pays retient son souffle jusqu'à ton passage par les balises du Nord.`
        : `Jette un œil au Tableau des Avis dans la taverne L'Ancre d'Ys juste à côté. Trois hauts-lieux retiennent le Voile : la Pointe de Pen-Hir à l'ouest, le Gouffre du Youdig dans le marais du Yeun Elez, et les crêtes blanches de Roc'h Ruz (${sealsCount}/3 rompus, ${purifiedWaysidesCount}/8 pierres purifiées). Là-haut à Brasparts, Frère Ronan t'attend.`,
      motifMood: state.braspartsBellRung ? 'calm' : 'ominous',
      options: [
        {
          id: 'katell_fin_back',
          label: 'Revenir au foyer',
          nextNodeId: 'root',
        },
        {
          id: 'katell_fin_close',
          label: 'Prendre congé',
          nextNodeId: 'CLOSE',
        },
      ],
    },

    provisions_craft: {
      id: 'provisions_craft',
      speaker: KATELL_SPEAKER,
      title: 'Besace de Provisions',
      text: "N'oublie jamais ta besace en chemin : le Cidre de Ker-Ys rend presque la moitié de tes forces même hors combat ; le Baume de Tourbe dissipe la Brûlure de Sel et le Froid du Marais ; l'Huile de Lanterne élargit tes fenêtres de parade et redonne de l'Élan ; et le Sel d'Iroise fend les carapaces de quartz !",
      motifMood: 'calm',
      options: [
        {
          id: 'katell_prov_back',
          label: 'Revenir au foyer',
          nextNodeId: 'root',
        },
        {
          id: 'katell_prov_close',
          label: 'Bien retenu, Katell',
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
    katellMood: state.katellMood,
    needsHeal,
    nodes,
  };
}
