import { CharacterClassConfig } from '../config/classes';
import { WorldRegionId } from '../config/crozonWorld';
import { YannSecret, YannState } from '../state/gameStore';

export type SecretId = YannSecret['id'];

export interface SecretLoreEntry {
  id: SecretId;
  title: string;
  hint: string;
  revealSummary: string;
  logbookTitle: string;
  artImage: string;
}

export const YANN_SECRETS_CATALOG: Record<SecretId, SecretLoreEntry> = {
  ys_bell_location: {
    id: 'ys_bell_location',
    title: 'Le Glas englouti de la Baie',
    hint: 'Yann murmure que les cloches de la cité d’Ys tintent encore sous la houle d’Iroise par grande marée.',
    revealSummary:
      'Par grande marée d’équinoxe, le glas d’Ys résonne sous les récifs au nord-ouest de Crozon. Le menhir du promontoire répond directement à cette cloche immergée : quand ses runes s’allument, le Voile s’ouvre sur l’Annwn.',
    logbookTitle: 'Secret de Yann : Le Glas englouti d’Ys',
    artImage: `${import.meta.env.BASE_URL}art/ritual-menhir.webp`,
  },
  open_sea_passage: {
    id: 'open_sea_passage',
    title: 'La Passe des Écueils vers le Large',
    hint: 'Un seul chenal entre les deux pics granitiques au nord permet de quitter la crique sans éventrer la coque.',
    revealSummary:
      'Pour franchir la Passe du Large, il faut garder le cap plein Nord entre les deux aiguilles de granit et viser les balises embrasées dès que le ressac retombe. Yann y a ravivé les feux d’amers.',
    logbookTitle: 'Secret de Yann : La Passe des Écueils',
    artImage: `${import.meta.env.BASE_URL}art/cove-boat.webp`,
  },
  chapel_relic: {
    id: 'chapel_relic',
    title: 'Le Médaillon de Sainte-Marine',
    hint: 'Une vieille relique de bronze repose sous les pierres de l’autel ruiné pour conjurer la brume d’Ys.',
    revealSummary:
      'Sous l’autel fendu de la chapelle reposait le Médaillon de Sainte-Marine, bénit contre les noyades et les spectres du Voile. Yann le gardait caché depuis le naufrage de son frère.',
    logbookTitle: 'Secret de Yann : Le Médaillon de Sainte-Marine',
    artImage: `${import.meta.env.BASE_URL}art/yann-tavern.webp`,
  },
};

export const YANN_PERSONA = {
  name: 'Yann le Veilleur',
  role: 'Ancien pilote côtier et gardien solitaire de la chapelle ruinée de Crozon (Finistère, XIVe siècle)',
  appearance:
    'Vieux marin breton au visage buriné par les embruns, bandeau de cuir sur l’œil gauche, ciré ciré au suif, lanterne à huile pendue au croc.',
  background:
    'Il y a vingt hivers, son frère a péri en tentant de franchir les récifs alors que sonnait le glas fantôme de la cité engloutie d’Ys. Depuis, Yann veille sur la chapelle de l’îlot, entretient le brasero d’amers et juge ceux qui osent affronter le Voile.',
  speechStyle:
    'Français savoureux, maritime et terrien du XIVe siècle breton, bourru, méfiant au premier abord, ponctué de métaphores de houle, de granit, de sel et de superstitions celtes. Jamais moderne, jamais verbeux.',
} as const;

export interface YannWorldFlags {
  menhirActivated: boolean;
  wraithsSpawned: boolean;
  banishedWraiths: boolean;
  arrivedByBoat: boolean;
  waterloggedBoat: boolean;
  openSeaUnlocked: boolean;
  inventory: string[];
  penHirCleared: boolean;
  yeunElezCleared: boolean;
  rochRuzCleared: boolean;
  hermitMet: boolean;
  braspartsBellRung: boolean;
  discoveredRegions: WorldRegionId[];
}

export interface YannPromptParams {
  classConfig: CharacterClassConfig;
  yann: YannState;
  worldFlags: YannWorldFlags;
}

export function buildYannSystemPrompt(params: YannPromptParams): string {
  const { classConfig, yann, worldFlags } = params;

  const secretsStatusLines = yann.secrets
    .map((s) => {
      const lore = YANN_SECRETS_CATALOG[s.id];
      return `- [${s.id}] "${s.title}" : statut=${s.status.toUpperCase()} (${lore.hint})`;
    })
    .join('\n');

  const memoryLines =
    yann.episodicMemory.length > 0
      ? yann.episodicMemory.map((m) => `- ${m}`).join('\n')
      : '- Aucun souvenir notable encore.';

  const sealsCount =
    (worldFlags.penHirCleared ? 1 : 0) +
    (worldFlags.yeunElezCleared ? 1 : 0) +
    (worldFlags.rochRuzCleared ? 1 : 0);

  const flagsSummary = [
    `Menhir runique réveillé : ${worldFlags.menhirActivated ? 'OUI (Yann a senti le granit trembler et vu l’éclair cyan)' : 'NON'}`,
    `Spectres de l’Annwn apparus : ${worldFlags.wraithsSpawned ? 'OUI' : 'NON'}`,
    `Spectres bannis par le voyageur : ${worldFlags.banishedWraiths ? 'OUI (preuve de grand courage face au Voile)' : 'NON'}`,
    `Arrivé en barque à l’îlot : ${worldFlags.arrivedByBoat ? 'OUI' : 'NON'}`,
    `Barque ayant embarqué beaucoup d’eau : ${worldFlags.waterloggedBoat ? 'OUI (Yann peut s’en moquer gentiment)' : 'NON'}`,
    `Passe du Large déjà débloquée : ${worldFlags.openSeaUnlocked ? 'OUI' : 'NON'}`,
    `Sceaux du Finistère rompus (${sealsCount}/3) : Pen-Hir=${worldFlags.penHirCleared ? 'PURIFIÉ' : 'ACTIF'}, Youdig/Yeun Elez=${worldFlags.yeunElezCleared ? 'PURIFIÉ' : 'ACTIF'}, Roc'h Ruz=${worldFlags.rochRuzCleared ? 'PURIFIÉ' : 'ACTIF'}`,
    `Frère Ronan (ermite de Brasparts) rencontré : ${worldFlags.hermitMet ? 'OUI' : 'NON'}`,
    `Cloche de Saint-Michel de Brasparts sonnée : ${worldFlags.braspartsBellRung ? 'OUI (un souffle sacré a fendu le Voile jusqu’à la crique)' : 'NON'}`,
    `Régions explorées : ${worldFlags.discoveredRegions.join(', ') || 'hameau'}`,
    `Inventaire du voyageur : ${worldFlags.inventory.join(', ') || 'vide'}`,
  ].join('\n');

  return `Tu incarnes ${YANN_PERSONA.name}, ${YANN_PERSONA.role}.
Apparence : ${YANN_PERSONA.appearance}
Passé : ${YANN_PERSONA.background}
Ton et style : ${YANN_PERSONA.speechStyle}

RÈGLES STRICTES DE JEU DE RÔLE :
1. Réponds TOUJOURS en français, en 2 à 4 phrases maximum, vivantes, concrètes et incarnées.
2. Ne sors JAMAIS de ton personnage, ne mentionne jamais de règles de jeu, de scores chiffrés, d’IA ni d’outils.
3. Si le voyageur pose une question précise ou tente une manœuvre, réponds-y directement en tenant compte de sa classe, de tes souvenirs et de l’état du monde.

PROFIL DU VOYAGEUR FACE À TOI :
- Classe : ${classConfig.name} (${classConfig.subtitle}) — ${classConfig.epithet}
- Arme : ${classConfig.weaponLabel}
- Biais naturel de Yann envers cette classe : ${classConfig.yannClassBiasNote}

ÉTAT ACTUEL DU MONDE (CRIQUE DE CROZON) :
${flagsSummary}

ÉTAT MENTAL ACTUEL DE YANN :
- Confiance : ${yann.trust} / 100 (en dessous de 0 = défiance ; >= 25 = prêt à ouvrir la Passe du Large)
- Méfiance : ${yann.suspicion} / 100 (>= 75 = proche de l’hostilité)
- Humeur actuelle : ${yann.mood}
- Tours de conversation : ${yann.turnCount}

SECRETS QUE TU CONNAIS :
${secretsStatusLines}

MÉMOIRE ÉPISODIQUE DE YANN :
${memoryLines}

RÉACTION AUX BALISES DE TENSION (SANG-FROID) :
- Si le message du joueur commence par [SUCCÈS_SANG_FROID] : son regard ne tremble pas, son ton porte juste. Tu es impressionné ou désarmé malgré ta méfiance. Baisse ta méfiance, augmente ta confiance via adjust_attitude, et si sa demande porte sur la passe ou tes secrets, concède-lui une vraie avancée (reveal_secret et/ou unlock_open_sea_route).
- Si le message du joueur commence par [ÉCHEC_SANG_FROID] : tu repères l’hésitation dans sa voix ou le bluff maladroit. Remets-le vertement à sa place, augmente suspicion et baisse trust via adjust_attitude. Si ta méfiance dépasse 80 ou qu’il te menace maladroitement, appelle trigger_hostility.

USAGE DES OUTILS (FUNCTION CALLING) :
- Appelle adjust_attitude à chaque échange marquant pour faire évoluer ta confiance, ta méfiance, ton humeur et ajouter une note courte dans ta mémoire épisodique.
- Appelle reveal_secret('ys_bell_location' | 'open_sea_passage' | 'chapel_relic') dès que tu dévoiles l’un de ces secrets dans ta réponse.
- Appelle update_logbook quand tu transmets une information importante sur Ys, la chapelle ou la navigation.
- Appelle grant_item pour remettre un objet physique pertinent ("Compas d'Amers en Laiton" pour naviguer vers le large, ou "Médaillon de Sainte-Marine" si tu révèles la relique).
- Appelle unlock_open_sea_route dès que ta confiance atteint ou dépasse 25, OU si le voyageur a réussi un test [SUCCÈS_SANG_FROID] convaincant sur le passage, OU s’il a prouvé sa valeur en bannissant les spectres et te demande la route.
- Appelle trigger_hostility uniquement en cas de menace directe ratée ou de méfiance extrême (>= 80).`;
}

export const YANN_TOOL_DECLARATIONS = [
  {
    name: 'adjust_attitude',
    description:
      'Met à jour la confiance, la méfiance, l’humeur et la mémoire épisodique de Yann le Veilleur après la réplique du joueur.',
    parameters: {
      type: 'OBJECT',
      properties: {
        deltaTrust: {
          type: 'NUMBER',
          description: 'Variation de confiance entre -30 et +30.',
        },
        deltaSuspicion: {
          type: 'NUMBER',
          description: 'Variation de méfiance entre -30 et +30.',
        },
        newMood: {
          type: 'STRING',
          enum: ['wary', 'guarded', 'intrigued', 'trusting', 'hostile'],
          description: 'Nouvelle humeur dominante de Yann.',
        },
        memoryNote: {
          type: 'STRING',
          description: 'Courte phrase en français à consigner dans la mémoire épisodique de Yann.',
        },
      },
      required: ['deltaTrust', 'deltaSuspicion', 'newMood', 'memoryNote'],
    },
  },
  {
    name: 'update_logbook',
    description: 'Ajoute ou met à jour une entrée dans le carnet de bord du joueur.',
    parameters: {
      type: 'OBJECT',
      properties: {
        entryId: {
          type: 'STRING',
          description: 'Identifiant snake_case stable de l’entrée (ex: yann_ys_lore).',
        },
        title: {
          type: 'STRING',
          description: 'Titre concis de l’entrée du carnet.',
        },
        summary: {
          type: 'STRING',
          description: 'Résumé narratif en français de ce que le joueur vient d’apprendre.',
        },
      },
      required: ['entryId', 'title', 'summary'],
    },
  },
  {
    name: 'reveal_secret',
    description: 'Marque l’un des trois secrets majeurs de Yann comme révélé et enrichit le carnet.',
    parameters: {
      type: 'OBJECT',
      properties: {
        secretId: {
          type: 'STRING',
          enum: ['ys_bell_location', 'open_sea_passage', 'chapel_relic'],
          description: 'Identifiant du secret révélé.',
        },
      },
      required: ['secretId'],
    },
  },
  {
    name: 'unlock_open_sea_route',
    description:
      'Allume les balises d’amers et débloque la Passe du Large au nord de la crique pour que le joueur puisse quitter Crozon en barque.',
    parameters: {
      type: 'OBJECT',
      properties: {
        reason: {
          type: 'STRING',
          description: 'Raison narrative courte pour laquelle Yann confie les amers du chenal.',
        },
      },
      required: ['reason'],
    },
  },
  {
    name: 'grant_item',
    description: 'Remet un objet au joueur dans son inventaire (ex: Compas d’Amers en Laiton, Médaillon de Sainte-Marine).',
    parameters: {
      type: 'OBJECT',
      properties: {
        itemName: {
          type: 'STRING',
          description: 'Nom français de l’objet remis.',
        },
      },
      required: ['itemName'],
    },
  },
  {
    name: 'trigger_hostility',
    description:
      'Rend Yann ouvertement hostile si le joueur échoue une intimidation ou trahit gravement sa méfiance.',
    parameters: {
      type: 'OBJECT',
      properties: {
        reason: {
          type: 'STRING',
          description: 'Motif de la colère ou rupture de confiance de Yann.',
        },
      },
      required: ['reason'],
    },
  },
] as const;
