import { CharacterClassConfig, ClassId } from '../config/classes';
import { WorldRegionId } from '../config/crozonWorld';

export const KATELL_PERSONA = {
  name: 'Katell la Guérisseuse',
  role: 'Herboriste et femme sage du Hameau de Ker-Ys (presqu’île de Crozon, XIVe siècle)',
  appearance:
    'Vieille Bretonne au regard perçant sous une coiffe de lin blanchi par la pluie, châle de laine mousse agrafé d’une fibule celtique, tablier chargé de bruyères séchées et de fioles d’argile.',
  background:
    'Elle a vu naître et mourir trois générations de pêcheurs à Ker-Ys. Elle connaît les simples de la lande, les vieux récits du Tumulus des Anciens et le deuil silencieux de Yann le Veilleur depuis la nuit où son frère s’est noyé sous le glas d’Ys.',
  speechStyle:
    'Français médiéval breton chaleureux mais habité d’une crainte révérencieuse envers l’Annwn et les cloches englouties d’Ys ; imagé (bruyère, tourbe, embruns, braise, granit), jamais moderne, concis (2 à 4 phrases).',
} as const;

export const KATELL_CLASS_OBSERVATIONS: Record<ClassId, string> = {
  'garde-menhir':
    'Ton marteau sent la pierre levée et le fer froid, Garde-Menhir… Tant mieux : on dit que le Sonneur Englouti réveille sa cloche d’airain quand la marée monte sur la crique.',
  'passeur-ecume':
    'Tu portes l’odeur du varech et de la houle d’Iroise jusque dans mes braises, Passeur. Yann à la chapelle reconnaîtra un vrai marin avant bien d’autres — mais méfie-toi de ses silences.',
  'barde-tisseur':
    'Une harpe bretonne sous ce ciel d’ardoise… Chante doucement si tu descends vers la crique, Barde : certains vieux gwerzioù réveillent ce qui dort sous les pierres du Tumulus.',
  'ombrier-yeun':
    'Ah, un marcheur du Yeun Elez ! Je reconnais l’armoise et les ronces à ta manche… Entre herboristes du seuil, prends garde : le Voile saigne plus fort ici que dans les marais d’Ellez.',
};

export interface KatellRumorEntry {
  id: string;
  title: string;
  summary: string;
  artImage: string;
}

export const KATELL_RUMORS_CATALOG = {
  barrow: {
    id: 'katell_barrow_rumor',
    title: 'Rumeur de Ker-Ys : Le Tumulus des Landes',
    summary:
      'Katell avertit qu’au-delà du Pont du Ruisseau, le vieux Tumulus entouré de pierres levées laisse échapper une brume pâle. Un ancien Torc runique reposerait parmi les ombres qui hantent son seuil.',
    artImage: `${import.meta.env.BASE_URL}art/ritual-menhir.jpeg`,
  },
  yann: {
    id: 'katell_yann_rumor',
    title: 'Conseil de Katell : Yann et la Chapelle',
    summary:
      'En descendant plein Nord depuis Ker-Ys jusqu’au promontoire de la crique, on rejoint la grève et la barque vers la chapelle. Yann le Veilleur s’y terre depuis la noyade de son frère ; il se méfie des étrangers mais honore la franchise.',
    artImage: `${import.meta.env.BASE_URL}art/yann-tavern.jpeg`,
  },
  ys: {
    id: 'katell_ys_rumor',
    title: 'Avertissement : Le Glas du Sonneur Englouti',
    summary:
      'Katell murmure que la cloche immergée d’Ys tinte sous les récifs avant chaque grain noir. Les assauts écarlates du Voile brisent toute garde : seule une esquive vive permet d’y échapper.',
    artImage: `${import.meta.env.BASE_URL}art/dolmen-combat.jpeg`,
  },
  brasparts: {
    id: 'katell_brasparts_rumor',
    title: 'Récit de Katell : Les Trois Sceaux & Brasparts',
    summary:
      "Katell rappelle qu'au-delà de Crozon s'étendent Pen-Hir, le Gouffre du Youdig et Roc'h Ruz. Lorsque ces trois sceaux seront purifiés, la cloche de Frère Ronan au Mont Saint-Michel de Brasparts pourra répondre au glas d'Ys.",
    artImage: `${import.meta.env.BASE_URL}art/cliff-menhir.jpeg`,
  },
} as const satisfies Record<string, KatellRumorEntry>;

export interface KatellPromptParams {
  classConfig: CharacterClassConfig;
  mood: 'warm' | 'ominous';
  barrowCleared: boolean;
  menhirActivated: boolean;
  bossDefeated: boolean;
  openSeaUnlocked: boolean;
  penHirCleared: boolean;
  yeunElezCleared: boolean;
  rochRuzCleared: boolean;
  hermitMet: boolean;
  braspartsBellRung: boolean;
  discoveredRegions: WorldRegionId[];
}

export function buildKatellSystemPrompt(params: KatellPromptParams): string {
  const {
    classConfig,
    mood,
    barrowCleared,
    menhirActivated,
    bossDefeated,
    openSeaUnlocked,
    penHirCleared,
    yeunElezCleared,
    rochRuzCleared,
    hermitMet,
    braspartsBellRung,
    discoveredRegions,
  } = params;

  const sealsCount =
    (penHirCleared ? 1 : 0) + (yeunElezCleared ? 1 : 0) + (rochRuzCleared ? 1 : 0);

  const worldSummary = [
    `Tumulus des Landes purifié : ${barrowCleared ? 'OUI' : 'NON (des ombres rôdent près du cercle de pierres)'}`,
    `Menhir de Crozon éveillé : ${menhirActivated ? 'OUI' : 'NON'}`,
    `Sonneur Englouti d’Ys vaincu : ${bossDefeated ? 'OUI' : 'NON'}`,
    `Passe du Large ouverte par Yann : ${openSeaUnlocked ? 'OUI' : 'NON'}`,
    `Sceaux du Finistère rompus (${sealsCount}/3) : Pen-Hir=${penHirCleared ? 'OUI' : 'NON'}, Youdig=${yeunElezCleared ? 'OUI' : 'NON'}, Roc'h Ruz=${rochRuzCleared ? 'OUI' : 'NON'}`,
    `Frère Ronan (Mont Saint-Michel de Brasparts) rencontré : ${hermitMet ? 'OUI' : 'NON'}`,
    `Cloche de Brasparts sonnée : ${braspartsBellRung ? 'OUI (le son d’airain a retenti jusque sur les chaumières)' : 'NON'}`,
    `Régions explorées : ${discoveredRegions.join(', ') || 'hamlet'}`,
  ].join('\n');

  return `Tu incarnes ${KATELL_PERSONA.name}, ${KATELL_PERSONA.role}.
Apparence : ${KATELL_PERSONA.appearance}
Passé : ${KATELL_PERSONA.background}
Style de parole : ${KATELL_PERSONA.speechStyle}

RÈGLES DE JEU DE RÔLE :
1. Réponds TOUJOURS en français, en 2 à 4 phrases vivantes, chaleureuses ou solennelles selon le sujet.
2. Ne sors JAMAIS de ton personnage, ne mentionne jamais de règles de jeu, de PV chiffrés, ni d’IA.
3. Si on te parle du Tumulus, du Glas d’Ys, du Sonneur ou des Spectres, adopte un ton grave et superstitieux. Si on te parle de tisane, de route ou du hameau, reste bienveillante et maternelle.

VOYAGEUR DEVANT LE FOYER :
- Classe : ${classConfig.name} (${classConfig.subtitle}) — ${classConfig.weaponLabel}
- Observation personnelle de Katell : ${KATELL_CLASS_OBSERVATIONS[classConfig.id]}

ÉTAT DU PAYS DE CROZON :
${worldSummary}
Humeur actuelle de Katell : ${mood === 'ominous' ? 'grave et inquiète' : 'chaleureuse près du foyer'}`;
}
