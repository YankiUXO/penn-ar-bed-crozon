import type { ClassId } from './classes';
import type {
  NpcProfile,
  NpcVolleyDef,
  RoastAngle,
  RoastDuelStamp,
} from './npcProfiles';

// ============================================================================
// BRETON COMEBACK DECK — 51 CURATED CARDS (8 Starter + 43 Unlockable)
// Tone: gouaille salée de taverne bretonne (Kaamelott × Monkey Island × DE)
// Zero Three.js dependencies.
// ============================================================================

export interface ComebackCardDef {
  id: string;
  title: string;
  line: string;
  angles: ReadonlyArray<RoastAngle>;
  weakSpotTags: ReadonlyArray<string>;
  classBonus?: ClassId;
  crowdCheer: string;
  crowdGroan: string;
  starter?: boolean;
  unlockHint?: string;
}

export interface RoastEvaluationResult {
  score: number;
  angleMatched: boolean;
  weakSpotHit: boolean;
  weakSpotId: string | null;
  classBonusApplied: boolean;
  panacheBonus: number;
  faceDelta: number;
  stamp: RoastDuelStamp;
  crowdLine: string;
  npcReply: string;
}

export const COMEBACK_DECK: ReadonlyArray<ComebackCardDef> = [
  // ==========================================================================
  // 8 STARTER CARDS (always equipped/available from Expedition 1)
  // ==========================================================================
  {
    id: 'starter_godille_borgne',
    title: 'Godille Borgne',
    line: "Même mon aviron cassé rame plus droit que tes excuses de comptoir !",
    angles: ['mer', 'orgueil'],
    weakSpotTags: [],
    crowdCheer: '« Oh ! La godille lui a fendu la moustache ! »',
    crowdGroan: '« Un peu tiède, on dirait de la soupe d’algues… »',
    starter: true,
  },
  {
    id: 'starter_cidre_de_gouttiere',
    title: 'Cidre de Gouttière',
    line: "Ton élixir a le goût du toit quand il pleut sur les poules, pas du pressoir !",
    angles: ['radinerie'],
    weakSpotTags: ['cidre_coupe_eau'],
    crowdCheer: '« Tout le monde y pensait — lui l’a dit ! »',
    crowdGroan: '« Doucement, parle pas mal du tonneau devant le monde… »',
    starter: true,
  },
  {
    id: 'starter_ombre_du_tas',
    title: 'Tas de Pois',
    line: "T'as autant franchi les Tas de Pois que ma grand-mère a franchi l'Amérique en sabot !",
    angles: ['mer', 'courage'],
    weakSpotTags: ['faux_loup_de_mer'],
    crowdCheer: '« Bim ! Le grand navigateur est tout rouge ! »',
    crowdGroan: '« Elle retombe à plat comme une crêpe froide… »',
    starter: true,
  },
  {
    id: 'starter_peur_du_noir',
    title: 'Chauve-Souris du Port',
    line: "Tu parles fort sous la lanterne, mais le premier glas te fait sauter dans ton tonneau !",
    angles: ['superstition', 'courage'],
    weakSpotTags: ['fanal_eteint'],
    crowdCheer: '« Ha ! Il a serré sa médaille en douce ! »',
    crowdGroan: '« Bah, le glas fait peur à tout le monde, hein… »',
    starter: true,
  },
  {
    id: 'starter_granit_tetu',
    title: 'Tête de Granit',
    line: "J'ai vu des menhirs de cinq mille ans moins bornés que ton raisonnement !",
    angles: ['orgueil'],
    weakSpotTags: [],
    classBonus: 'garde-menhir',
    crowdCheer: '« Ça cogne lourd, comme un marteau de Crozon ! »',
    crowdGroan: '« Facile, celle-là, même le chat l’a déjà entendue… »',
    starter: true,
  },
  {
    id: 'starter_ecu_fendu',
    title: 'Sous en Plomb',
    line: "À te voir compter les gouttes d'huile, on dirait que tu veux léguer ton suif aux mouettes !",
    angles: ['radinerie'],
    weakSpotTags: [],
    crowdCheer: '« La salle applaudit des deux chopines ! »',
    crowdGroan: '« Raté — ici tout le monde est radin pareil ! »',
    starter: true,
  },
  {
    id: 'starter_vent_suroit',
    title: 'Nez au Suroît',
    line: "Je lis la houle mieux que tu ne lis ta propre ardoise à l'envers !",
    angles: ['mer'],
    weakSpotTags: [],
    classBonus: 'passeur-ecume',
    crowdCheer: '« Et vlan, plein travers de proue ! »',
    crowdGroan: '« Vent mou, voile molle… »',
    starter: true,
  },
  {
    id: 'starter_fantome_taverne',
    title: 'Croque-Mitaine d’Ys',
    line: "Les noyés d'Ys n'auraient même pas envie de remonter rien que pour entendre tes plaintes !",
    angles: ['superstition', 'orgueil'],
    weakSpotTags: [],
    crowdCheer: '« Silence de mort… puis éclat de rire général ! »',
    crowdGroan: '« Hum… touche pas trop aux noyés ce soir… »',
    starter: true,
  },

  // ==========================================================================
  // 37 UNLOCKABLE / COLLECTIBLE CARDS (NPC duels, steles, banter, lore)
  // ==========================================================================
  {
    id: 'quille_de_plomb',
    title: 'Quille de Plomb',
    line: "Même avec une quille en plomb tu n'as jamais osé suivre Tanguy hors de la baie !",
    angles: ['courage', 'mer'],
    weakSpotTags: ['tanguy_peur_large'],
    classBonus: 'passeur-ecume',
    crowdCheer: '« Ouh… celle-là touche l’os ! »',
    crowdGroan: '« Mauvais moment pour sortir l’ancre… »',
    unlockHint: 'Gagner la joute contre Yann le Veilleur.',
  },
  {
    id: 'maree_seche',
    title: 'Marée Sèche',
    line: "À marée sèche, il reste plus de fond dans un bol que dans tes exploits de marin !",
    angles: ['mer', 'orgueil'],
    weakSpotTags: ['faux_loup_de_mer'],
    crowdCheer: '« Et paf ! Gwenole avale son bouchon de travers ! »',
    crowdGroan: '« Mouais, elle manque de sel celle-là… »',
    unlockHint: 'Gagner la joute contre Gwenole « Sans-Quille ».',
  },
  {
    id: 'recif_de_soazig',
    title: 'Récif de Soazig',
    line: "Va donc piller le Yeun Elez si t'es si brave — les tourbières t'attendent avec une cuillère !",
    angles: ['superstition', 'courage'],
    weakSpotTags: ['peur_yeun_elez'],
    classBonus: 'ombrier-yeun',
    crowdCheer: '« Elle a blêmi plus vite qu’une voile neuve ! »',
    crowdGroan: '« Personne n’ose rire du Youdig ici… »',
    unlockHint: 'Gagner la joute contre Soazig la Contrebandière.',
  },
  {
    id: 'glas_de_loic',
    title: 'Glas de Loïc',
    line: "Dans ta rime qui boite on entend déjà le glas — un vers pour les noyés, deux pintes pour ton trépas !",
    angles: ['superstition', 'orgueil'],
    weakSpotTags: ['rime_bancale'],
    classBonus: 'barde-tisseur',
    crowdCheer: '« HO ! La rime lui a scié le luth en deux ! »',
    crowdGroan: '« T’as raté la mesure d’un demi-pied ! »',
    unlockHint: 'Gagner la joute contre Loïc le Sonneur-Ivre.',
  },
  {
    id: 'cimetiere_des_rimes',
    title: 'Cimetière des Rimes',
    line: "Quand Ys a sombré sous les lames en colère, c'est sûrement pour fuir tes couplets sur la pierre !",
    angles: ['orgueil', 'mer'],
    weakSpotTags: ['rime_bancale'],
    classBonus: 'barde-tisseur',
    crowdCheer: '« Bravo ! Les chopes tapent sur la table ! »',
    crowdGroan: '« Un peu tiré par les algues, ton vers… »',
    unlockHint: 'Gagner la joute contre Loïc le Sonneur-Ivre.',
  },
  {
    id: 'gueule_de_raie',
    title: 'Gueule de Raie',
    line: "Ta raie cligne encore de l'œil pour me dire qu'elle date de l'avent dernier !",
    angles: ['radinerie', 'mer'],
    weakSpotTags: ['poisson_pas_frais'],
    crowdCheer: '« Tous les nez se pincent dans la taverne ! »',
    crowdGroan: '« Fais gaffe, elle va te jeter un casier… »',
    unlockHint: 'Gagner la joute contre Rozenn la Poissonnière.',
  },
  {
    id: 'fanal_de_brume',
    title: 'Fanal de Brume',
    line: "Un fanal qu'on éteint par peur de l'ombre, c'est un phare qui guide droit au fond !",
    angles: ['superstition', 'mer'],
    weakSpotTags: ['fanal_eteint'],
    crowdCheer: '« Glaçant… même la chandelle a vacillé ! »',
    crowdGroan: '« Trop sombre pour faire rire les ivrognes… »',
    unlockHint: 'Gagner la joute contre Gwenola du Fanal.',
  },
  {
    id: 'enclume_qui_chante',
    title: 'Enclume Fendue',
    line: "Lève donc la peau de bouc qu'on admire comment tu copies le bronze d'Ys à coups de marteau fêlé !",
    angles: ['orgueil'],
    weakSpotTags: ['enclume_fendue'],
    classBonus: 'garde-menhir',
    crowdCheer: '« Le forgeron en a lâché ses tenailles ! »',
    crowdGroan: '« Attention, le marteau vole bas ce soir… »',
    unlockHint: 'Découvrir le secret d’Erwan via la stèle ou Corentin.',
  },
  {
    id: 'bordage_du_recteur',
    title: 'Chaloupe du Recteur',
    line: "Au moins ma coque flotte à l'endroit — demande au recteur où repose ton dernier chef-d'œuvre !",
    angles: ['mer', 'orgueil'],
    weakSpotTags: ['calfater_tordu'],
    crowdCheer: '« Aïe ! Trente ans de honte ressortis d’un coup ! »',
    crowdGroan: '« Laisse le recteur hors de ça… »',
    unlockHint: 'Jouter avec Corentin sur la cale de Ker-Ys.',
  },
  {
    id: 'panier_perce',
    title: 'Panier Percé',
    line: "Ta bouche fuit plus vite qu'un panier d'osier trempé dans la rade !",
    angles: ['radinerie', 'orgueil'],
    weakSpotTags: [],
    crowdCheer: '« Sec comme un biscuit de mer ! »',
    crowdGroan: '« Ça ne mouille personne… »',
    unlockHint: 'Récompense de taverne / rumeur de port.',
  },
  {
    id: 'voile_en_loques',
    title: 'Voile en Loques',
    line: "Ta fierté tient avec trois nœuds de ficelle et un vieux bouton de veste !",
    angles: ['orgueil', 'radinerie'],
    weakSpotTags: [],
    crowdCheer: '« Propre, net, sans bavure ! »',
    crowdGroan: '« Un peu court… »',
    unlockHint: 'Écouter les matelots à L’Ancre d’Ys.',
  },
  {
    id: 'mouche_de_saumure',
    title: 'Mouche de Saumure',
    line: "Tu tournes autour de l'or d'Ys comme une mouche autour d'un baril de morue !",
    angles: ['radinerie', 'mer'],
    weakSpotTags: ['poisson_pas_frais'],
    crowdCheer: '« Quelle image ! La salle rugit ! »',
    crowdGroan: '« Beurk… garde ça pour dehors. »',
    unlockHint: 'Fouiller le quai de Ker-Ys.',
  },
  {
    id: 'galette_noire',
    title: 'Galette de Sarrasin',
    line: "T'as la consistance d'une galette trop cuite : dur dehors, vide dedans !",
    angles: ['orgueil'],
    weakSpotTags: [],
    crowdCheer: '« Elle a frappé juste au milieu du front ! »',
    crowdGroan: '« Ça parle plus de crêperie que de mer… »',
    unlockHint: 'Défi remporté à Ker-Ys.',
  },
  {
    id: 'ancre_de_buerre',
    title: 'Ancre en Beurre',
    line: "Avec une ancre en beurre salé pareille, tu tiendrais pas une minute devant Pen-Hir !",
    angles: ['mer', 'courage'],
    weakSpotTags: ['faux_loup_de_mer'],
    crowdCheer: '« Le tavernier a failli avaler sa pipe ! »',
    crowdGroan: '« Bah, le beurre salé c’est sacré ici ! »',
    unlockHint: 'Explorer les épaves de la Rade.',
  },
  {
    id: 'sirene_de_maree_basse',
    title: 'Sirène de Vase',
    line: "Même une sirène échouée dans la vase aurait honte de reprendre tes compliments !",
    angles: ['orgueil', 'mer'],
    weakSpotTags: [],
    crowdCheer: '« Oh ! C’est salé comme un embrun de janvier ! »',
    crowdGroan: '« La mouette sur le toit s’en est endormie… »',
    unlockHint: 'Débloqué en mer.',
  },
  {
    id: 'bol_de_pluie',
    title: 'Bol de Pluie',
    line: "Un jour d'averse, ta chopine double toute seule — miracle de Bretagne ou vice de patron ?",
    angles: ['radinerie'],
    weakSpotTags: ['cidre_coupe_eau'],
    crowdCheer: '« Et bim, dans la gouttière ! »',
    crowdGroan: '« Chut, elle tient la louche ! »',
    unlockHint: 'Jouter au foyer de Katell.',
  },
  {
    id: 'cierge_tordu',
    title: 'Cierge Tordu',
    line: "Tu brûles un cierge tordu à chaque saint dès qu'un corbeau éternue sur le toit !",
    angles: ['superstition'],
    weakSpotTags: ['fanal_eteint'],
    crowdCheer: '« Haha ! Regarde ses mains qui tremblent ! »',
    crowdGroan: '« Mieux vaut brûler deux cierges qu’un seul… »',
    unlockHint: 'Visiter l’Îlot de la Chapelle.',
  },
  {
    id: 'crabe_rouge',
    title: 'Crabe à Reculons',
    line: "Tu avances vers le danger avec la vaillance d'un tourteau qui rentre dans sa faille !",
    angles: ['courage', 'mer'],
    weakSpotTags: ['tanguy_peur_large'],
    crowdCheer: '« En plein dans la carapace ! »',
    crowdGroan: '« Pas très fin, mais ça fait bouger la chaise. »',
    unlockHint: 'Affronter le large en barque.',
  },
  {
    id: 'mouette_sans_dent',
    title: 'Mouette Sans Dent',
    line: "Tu brailles fort sur le quai pour quelqu'un qui fuit dès que la lame dépasse le genou !",
    angles: ['courage', 'orgueil'],
    weakSpotTags: [],
    crowdCheer: '« Qui a dit que les mouettes ne riaient pas ? »',
    crowdGroan: '« Elle a raté sa cible de trois brasses… »',
    unlockHint: 'Trouvé dans le carnet du port.',
  },
  {
    id: 'soupe_de_galets',
    title: 'Soupe de Galets',
    line: "Si tu mettais autant de sel dans ta marmite que dans ton mauvais caractère, on boirait la rade entière !",
    angles: ['radinerie', 'orgueil'],
    weakSpotTags: [],
    crowdCheer: '« Bien dosé ! Un peu poivré même ! »',
    crowdGroan: '« Bof, c’est du déjà-bu. »',
    unlockHint: 'Brassage chez Katell.',
  },
  {
    id: 'cloche_fausse',
    title: 'Cloche en Argile',
    line: "Ton grand discours sonne comme une cloche en terre cuite : un coup et tout s'effrite !",
    angles: ['orgueil', 'superstition'],
    weakSpotTags: ['enclume_fendue'],
    crowdCheer: '« Clang ! Fêlée jusqu’au manche ! »',
    crowdGroan: '« Elle résonne pas des masses… »',
    unlockHint: 'Forger une arme runique.',
  },
  {
    id: 'filet_trou',
    title: 'Filet à Trous',
    line: "Tes secrets tiennent aussi bien qu'un filet dévoré par les congres !",
    angles: ['mer', 'radinerie'],
    weakSpotTags: ['poisson_pas_frais'],
    crowdCheer: '« Et tout le butin passe au travers ! »',
    crowdGroan: '« Raté, le congre s’est échappé. »',
    unlockHint: 'Récolter une épave dans la brume.',
  },
  {
    id: 'paille_mouillee',
    title: 'Paille Mouillée',
    line: "Ton courage prend feu moins vite qu'une botte de paille trempée sous le crachin !",
    angles: ['courage'],
    weakSpotTags: [],
    crowdCheer: '« Pfuit ! Plus une seule braise ! »',
    crowdGroan: '« Un peu humide comme vanne… »',
    unlockHint: 'Rentrer d’une sortie sous le Grain.',
  },
  {
    id: 'chat_de_gouttiere',
    title: 'Matou d’Écume',
    line: "T'as des griffes de corsaire mais tu miaules sitôt qu'une goutte de pluie frôle ta botte !",
    angles: ['courage', 'mer'],
    weakSpotTags: ['peur_yeun_elez'],
    crowdCheer: '« Miaou ! La taverne est pliée en deux ! »',
    crowdGroan: '« Mouais, faut pas fâcher le chat. »',
    unlockHint: 'Survivre à un naufrage sur la grève.',
  },
  {
    id: 'goudron_et_plumes',
    title: 'Goudron Tiède',
    line: "Pour calfeutrer ton orgueil fendu, faudrait tout le goudron de Brest et trois tonneaux d'étoupe !",
    angles: ['orgueil', 'mer'],
    weakSpotTags: ['calfater_tordu'],
    crowdCheer: '« Et ça colle aux bottes pour la semaine ! »',
    crowdGroan: '« Trop épais, ça ne passe pas la rampe. »',
    unlockHint: 'Réparer la barque chez Corentin.',
  },
  {
    id: 'tourbe_qui_colle',
    title: 'Tourbe du Youdig',
    line: "Dis-moi seulement comment tu t'habilles si tu croises un seul spectre du Yeun Elez ce soir !",
    angles: ['superstition'],
    weakSpotTags: ['peur_yeun_elez'],
    classBonus: 'ombrier-yeun',
    crowdCheer: '« Un froid a glacé toute la pièce ! »',
    crowdGroan: '« On parle pas du marais la nuit, malheureux… »',
    unlockHint: 'Lire la stèle du Voile Salin.',
  },
  {
    id: 'langue_de_vipere',
    title: 'Langue de Châtaigne',
    line: "Tu piques comme une bogue ouverte, mais dedans y a qu'un fruit véreux !",
    angles: ['orgueil'],
    weakSpotTags: [],
    crowdCheer: '« Crac ! En plein dans la coque ! »',
    crowdGroan: '« On l’avait déjà vue passer cet automne… »',
    unlockHint: 'Enchaîner 2 victoires de joute.',
  },
  {
    id: 'epave_de_comptoir',
    title: 'Épave de Comptoir',
    line: "T'es la seule épave du Finistère qui réclame encore qu'on lui serve à boire !",
    angles: ['radinerie', 'mer'],
    weakSpotTags: ['faux_loup_de_mer', 'rime_bancale'],
    crowdCheer: '« Tonnerre de Brest, quelle bordée ! »',
    crowdGroan: '« Il en faut plus pour couler un habitué. »',
    unlockHint: 'Boire et jouter à L’Ancre d’Ys.',
  },
  {
    id: 'saint_des_feneants',
    title: 'Saint des Fainéants',
    line: "Si la mauvaise foi était une relique, tu aurais déjà vidé tous les dolmens du comté !",
    angles: ['orgueil', 'superstition'],
    weakSpotTags: [],
    crowdCheer: '« Même le curé aurait applaudi ! »',
    crowdGroan: '« Un peu longue, elle a perdu son souffle. »',
    unlockHint: 'Déchiffrer 2 stèles bretonnes.',
  },
  {
    id: 'boussole_folle',
    title: 'Boussole Folle',
    line: "Ton compas pointe toujours vers l'auberge au lieu de pointer vers la houle !",
    angles: ['mer', 'courage'],
    weakSpotTags: ['tanguy_peur_large', 'faux_loup_de_mer'],
    crowdCheer: '« Direct plein nord vers le tonneau ! »',
    crowdGroan: '« Bah, c’est pourtant une bonne direction… »',
    unlockHint: 'Revenir avec la cale pleine.',
  },
  {
    id: 'fanal_de_poche',
    title: 'Mèche Mouillée',
    line: "T'as beau veiller toute la nuit, si ta mèche est trempe tu verras pas ton propre pied !",
    angles: ['superstition', 'courage'],
    weakSpotTags: ['fanal_eteint'],
    crowdCheer: '« Ça illumine tout le quai d’un seul trait ! »',
    crowdGroan: '« Fait noir dans la vanne aussi… »',
    unlockHint: 'Allumer le fanal du Havre.',
  },
  {
    id: 'fer_de_taupe',
    title: 'Fer de Taupe',
    line: "Avec un métal pareil, tu fends à peine un beurre sorti du soleil d'août !",
    angles: ['orgueil', 'radinerie'],
    weakSpotTags: ['enclume_fendue'],
    classBonus: 'garde-menhir',
    crowdCheer: '« Erwan a failli mordre sa barbe ! »',
    crowdGroan: '« Trop douce, faut frapper plus sec. »',
    unlockHint: 'Ouvrir le Cairn Fendu.',
  },
  {
    id: 'rime_de_noyes',
    title: 'Vers des Noyés',
    line: "Sous l'eau noire d'Ys les poissons applaudissent, car au moins là-bas tes refrains périssent !",
    angles: ['superstition', 'orgueil'],
    weakSpotTags: ['rime_bancale'],
    classBonus: 'barde-tisseur',
    crowdCheer: '« Oh ! La rime a noyé la salle entière ! »',
    crowdGroan: '« Bancale comme un tabouret à deux pieds… »',
    unlockHint: 'Surprendre Loïc en duel.',
  },
  {
    id: 'tonneau_creve',
    title: 'Tonneau Crevé',
    line: "Tu parles d'or et de gloire, mais ton tonneau sonne vide jusqu'au cerclage du bas !",
    angles: ['radinerie', 'orgueil'],
    weakSpotTags: ['cidre_coupe_eau'],
    crowdCheer: '« Gong ! Ça résonne jusqu’à la chapelle ! »',
    crowdGroan: '« T’as tapé à côté de la bonde. »',
    unlockHint: 'Gagner 3 joutes verbales.',
  },
  {
    id: 'huitre_fermee',
    title: 'Huître Fermée',
    line: "Pour arracher une vraie parole honnête de ta bouche, faut un couteau d'acier trempé !",
    angles: ['radinerie', 'courage'],
    weakSpotTags: [],
    crowdCheer: '« Et une perle noire en pleine face ! »',
    crowdGroan: '« La coquille s’est même pas ouverte. »',
    unlockHint: 'Visiter le quai sous le Crachin.',
  },
  {
    id: 'fantome_de_barrique',
    title: 'Spectre de Barrique',
    line: "T'as peur du Glas ? Pourtant le bruit qui te glace le plus, c'est celui d'une bourse qui s'ouvre !",
    angles: ['radinerie', 'superstition'],
    weakSpotTags: [],
    crowdCheer: '« Ha ! Paye ta tournée pour oublier ! »',
    crowdGroan: '« Elle a glissé sur l’étain… »',
    unlockHint: 'Banquer une expédition d’Essence.',
  },
  {
    id: 'lame_d_ecume',
    title: 'Lame d’Écume',
    line: "Ta vanne s'efface aussi vite que l'écume sur une roche plate — reste juste le sel dans les yeux !",
    angles: ['mer', 'courage'],
    weakSpotTags: [],
    classBonus: 'passeur-ecume',
    crowdCheer: '« Tranchant comme un grain de novembre ! »',
    crowdGroan: '« Pas assez de ressac derrière ! »',
    unlockHint: 'Vaincre la Bouée-Cloche.',
  },
  // ==========================================================================
  // 6 PEN-HIR EXPANSION CARDS (Malo, Nolwenn, Tas de Pois, Barde & Ombrier)
  // ==========================================================================
  {
    id: 'gaffe_du_naufrageur',
    title: 'Gaffe de Pilleur',
    line: "T'as la main plus leste sur les barriques noyées que sur un bout de filin par vent de suroît !",
    angles: ['radinerie', 'mer'],
    weakSpotTags: ['pilleur_de_gris'],
    classBonus: 'passeur-ecume',
    crowdCheer: '« Et bim, la gaffe lui est retombée sur les orteils ! »',
    crowdGroan: '« Doucement, parle pas trop fort près des douaniers… »',
    unlockHint: 'Gagner la joute contre Malo le Naufrageur.',
  },
  {
    id: 'longue_vue_iroise',
    title: 'Longue-Vue Fêlée',
    line: "Ta longue-vue est si brouillée que t'appelles les secours dès qu'un dauphin bâille devant Camaret !",
    angles: ['orgueil', 'courage'],
    weakSpotTags: ['fanion_brise'],
    classBonus: 'barde-tisseur',
    crowdCheer: '« Tout le promontoire s’étouffe de rire dans le vent ! »',
    crowdGroan: '« Chut, personne n’ose moquer la vigie de si près… »',
    unlockHint: "Gagner la joute contre Nolwenn la Vigie de l'Iroise.",
  },
  {
    id: 'baleine_de_camaret',
    title: 'Alerte à la Baleine',
    line: "On hisse déjà le fanion rouge ? Rassure-moi, c'est pas une simple baleine morte qui te glace le sang !",
    angles: ['orgueil', 'superstition'],
    weakSpotTags: ['fanion_brise'],
    classBonus: 'barde-tisseur',
    crowdCheer: '« Oh la gwerz ! Même les goélands en rient ! »',
    crowdGroan: '« Un peu salée pour un jour de crachin… »',
    unlockHint: 'Lire le Bornage de Pen-Hir ou jouter contre Malo.',
  },
  {
    id: 'barrique_de_brume',
    title: 'Barrique de Brume',
    line: "Les morts du gris réclament leur part — à force d'éventrer leurs caisses, tu vas finir par leur payer la tournée !",
    angles: ['radinerie', 'superstition'],
    weakSpotTags: ['pilleur_de_gris'],
    classBonus: 'ombrier-yeun',
    crowdCheer: '« Un frisson vert a couru sur toute la cale ! »',
    crowdGroan: '« Hum… laisse les morts de la houle tranquilles. »',
    unlockHint: "Explorer l'Épave des Abysses de Pen-Hir.",
  },
  {
    id: 'ecueil_tas_de_pois',
    title: 'Lame des Tas de Pois',
    line: "L'ombre des Tas de Pois a avalé plus de fiers guetteurs que ton menton n'a encaissé d'embruns !",
    angles: ['mer', 'courage'],
    weakSpotTags: ['fanion_brise', 'tanguy_peur_large'],
    classBonus: 'ombrier-yeun',
    crowdCheer: '« Glaçant et sec comme une aiguille de grès ! »',
    crowdGroan: '« Elle s’est brisée sur le ressac… »',
    unlockHint: 'Révéler la Cache Spectrale de la Vigie.',
  },
  {
    id: 'sel_des_falaises',
    title: 'Givre de Pen-Hir',
    line: "Tu grattes du sel et des ragots pendant que les vraies lames s'abattent sur la crête des falaises !",
    angles: ['courage', 'orgueil'],
    weakSpotTags: ['pilleur_de_gris', 'faux_loup_de_mer'],
    classBonus: 'garde-menhir',
    crowdCheer: '« Un coup de granit en plein travers de la figure ! »',
    crowdGroan: '« Ça manque de nerf pour retourner la foule. »',
    unlockHint: 'Briser le Sceau de Pen-Hir.',
  },
];

export const STARTER_COMEBACK_IDS: ReadonlyArray<string> = COMEBACK_DECK
  .filter((c) => c.starter)
  .map((c) => c.id);

export function getComebackCardById(id: string): ComebackCardDef | undefined {
  return COMEBACK_DECK.find((c) => c.id === id);
}

export function getEquippedComebackCards(
  collectedIds: ReadonlyArray<string>,
  npcProfile: NpcProfile,
  extraCards: ReadonlyArray<ComebackCardDef> = [],
  limit = 4
): ComebackCardDef[] {
  const pool: ComebackCardDef[] = [...extraCards];
  for (const id of collectedIds) {
    const found = getComebackCardById(id);
    if (found && !pool.some((c) => c.id === found.id)) {
      pool.push(found);
    }
  }
  // Ensure starter fallback if list is somehow empty
  if (pool.length === 0) {
    return COMEBACK_DECK.slice(0, limit);
  }
  const npcWeakIds = new Set(npcProfile.weakSpots.map((w) => w.id));
  const scored = pool.map((card, idx) => {
    const weakBonus = card.weakSpotTags.some((tag) => npcWeakIds.has(tag)) ? 10 : 0;
    const angleBonus = card.angles.some((a) => npcProfile.preferredAngles.includes(a)) ? 4 : 0;
    return { card, idx, weight: weakBonus + angleBonus };
  });
  scored.sort((a, b) => b.weight - a.weight || a.idx - b.idx);
  return scored.slice(0, limit).map((s) => s.card);
}

/**
 * Deterministic Monkey Island × Breton Tavern Roast evaluator.
 * LLM never mutates gameplay directly — TypeScript owns all face/stamp math.
 */
export function evaluateRoastChoice(
  card: ComebackCardDef,
  volley: NpcVolleyDef,
  npcProfile: NpcProfile,
  classId: ClassId,
  knownWeakSpots: ReadonlyArray<string>,
  panacheBonus = 0
): RoastEvaluationResult {
  const angleMatched =
    card.angles.includes(volley.angle) ||
    card.angles.some((a) => npcProfile.preferredAngles.includes(a));

  const matchedWeakSpot =
    npcProfile.weakSpots.find((ws) => card.weakSpotTags.includes(ws.id)) ?? null;
  const volleyMatchesWeak =
    matchedWeakSpot !== null &&
    (volley.weakSpotId === matchedWeakSpot.id ||
      knownWeakSpots.includes(matchedWeakSpot.id));
  const weakSpotHit = matchedWeakSpot !== null && volleyMatchesWeak;

  const classBonusApplied =
    card.classBonus === classId ||
    (classId === 'passeur-ecume' && volley.angle === 'mer') ||
    (classId === 'ombrier-yeun' && volley.angle === 'superstition');

  const safePanache = Math.max(0, Math.min(2, Math.floor(panacheBonus)));

  // Score components: base 1 + angle (2) + weakSpot (3) + class (1) + panache (0..2)
  let score = 1;
  if (angleMatched) score += 2;
  if (weakSpotHit) score += 3;
  else if (matchedWeakSpot !== null) score += 1; // partial sting even before volley cue
  if (classBonusApplied) score += 1;
  score += safePanache;

  let stamp: RoastDuelStamp;
  let faceDelta: number;
  if (score >= 5) {
    stamp = 'touche';
    faceDelta = 2;
  } else if (score >= 3) {
    stamp = 'parade';
    faceDelta = 1;
  } else if (score === 2) {
    stamp = 'nul';
    faceDelta = 0;
  } else {
    stamp = 'bide';
    faceDelta = -2;
  }

  // Garde-Menhir trait: stolid rock caps face loss to -1 per round
  if (classId === 'garde-menhir' && faceDelta < -1) {
    faceDelta = -1;
  }

  const isWinTone = stamp === 'touche' || stamp === 'parade';
  const crowdLine = isWinTone ? card.crowdCheer : card.crowdGroan;

  let npcReply: string;
  if (weakSpotHit && matchedWeakSpot) {
    npcReply = `Nom d'un chien... comment t'as su pour « ${matchedWeakSpot.label} » ? Baisse la voix !`;
  } else if (stamp === 'touche') {
    npcReply = `Aïe... celle-là est passée droit sous les côtes ! T'as la langue bien salée !`;
  } else if (stamp === 'parade') {
    npcReply = `Pas mal, pas mal... mais faudra viser plus bas pour me faire taire !`;
  } else if (stamp === 'nul') {
    npcReply = `Mouais... ni chaud ni froid, comme un cidre oublié sur le quai.`;
  } else {
    npcReply = `Ha ! C'est tout ce que t'as ? Ma botte gauche a plus d'esprit !`;
  }

  return {
    score,
    angleMatched,
    weakSpotHit,
    weakSpotId: weakSpotHit && matchedWeakSpot ? matchedWeakSpot.id : null,
    classBonusApplied,
    panacheBonus: safePanache,
    faceDelta,
    stamp,
    crowdLine,
    npcReply,
  };
}
