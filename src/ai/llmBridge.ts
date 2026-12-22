import { CHARACTER_CLASSES } from '../config/classes';
import { GameStore, useGameStore, YannMood } from '../state/gameStore';
import {
  buildKatellSystemPrompt,
  KATELL_CLASS_OBSERVATIONS,
  KATELL_RUMORS_CATALOG,
} from './katellMemory';
import {
  buildYannSystemPrompt,
  SecretId,
  YANN_SECRETS_CATALOG,
  YANN_TOOL_DECLARATIONS,
} from './yannMemory';

export type TensionIntent = 'bluff' | 'intimidate' | 'negotiate';

export interface TensionResult {
  success: boolean;
  margin: number;
  intent: TensionIntent;
}

export type YannToolCall =
  | {
      name: 'adjust_attitude';
      args: {
        deltaTrust: number;
        deltaSuspicion: number;
        newMood?: YannMood;
        memoryNote?: string;
      };
    }
  | {
      name: 'update_logbook';
      args: {
        entryId: string;
        title: string;
        summary: string;
      };
    }
  | {
      name: 'reveal_secret';
      args: {
        secretId: SecretId;
      };
    }
  | {
      name: 'unlock_open_sea_route';
      args: {
        reason: string;
      };
    }
  | {
      name: 'grant_item';
      args: {
        itemName: string;
      };
    }
  | {
      name: 'trigger_hostility';
      args: {
        reason: string;
      };
    };

const VALID_MOODS: ReadonlySet<YannMood> = new Set([
  'wary',
  'guarded',
  'intrigued',
  'trusting',
  'hostile',
]);

const VALID_SECRETS: ReadonlySet<SecretId> = new Set([
  'ys_bell_location',
  'open_sea_passage',
  'chapel_relic',
]);

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function normalizeFr(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function inferMood(trust: number, suspicion: number, requested?: YannMood): YannMood {
  if (requested && VALID_MOODS.has(requested)) return requested;
  if (suspicion >= 80 || trust <= -35) return 'hostile';
  if (trust >= 25 && suspicion <= 40) return 'trusting';
  if (trust >= 8) return 'intrigued';
  if (suspicion >= 50) return 'wary';
  return 'guarded';
}

export function executeYannToolCalls(calls: YannToolCall[], store: GameStore): string[] {
  const badges: string[] = [];

  for (const call of calls) {
    switch (call.name) {
      case 'adjust_attitude': {
        const deltaTrust = Math.round(clamp(Number(call.args.deltaTrust) || 0, -35, 35));
        const deltaSuspicion = Math.round(clamp(Number(call.args.deltaSuspicion) || 0, -35, 35));
        const memoryNote =
          typeof call.args.memoryNote === 'string' ? call.args.memoryNote.trim() : '';

        store.updateYannState((prev) => {
          const trust = clamp(prev.trust + deltaTrust, -100, 100);
          const suspicion = clamp(prev.suspicion + deltaSuspicion, 0, 100);
          const mood = inferMood(trust, suspicion, call.args.newMood);
          const episodicMemory =
            memoryNote && !prev.episodicMemory.includes(memoryNote)
              ? [...prev.episodicMemory.slice(-7), memoryNote]
              : prev.episodicMemory;
          return { ...prev, trust, suspicion, mood, episodicMemory };
        });

        if (deltaTrust !== 0) {
          badges.push(`Confiance ${deltaTrust > 0 ? `+${deltaTrust}` : deltaTrust}`);
        }
        if (deltaSuspicion !== 0) {
          badges.push(`Méfiance ${deltaSuspicion > 0 ? `+${deltaSuspicion}` : deltaSuspicion}`);
        }
        break;
      }

      case 'update_logbook': {
        const entryId = String(call.args.entryId || `yann_note_${Date.now()}`).slice(0, 60);
        const title = String(call.args.title || 'Note de Yann le Veilleur').slice(0, 90);
        const summary = String(call.args.summary || '').trim();
        if (summary) {
          store.addLogbookEntry({
            id: entryId,
            title,
            summary,
            category: 'yann',
            artImage: `${import.meta.env.BASE_URL}art/yann-tavern.jpeg`,
          });
          badges.push('Carnet mis à jour');
        }
        break;
      }

      case 'reveal_secret': {
        const secretId = call.args.secretId;
        if (!VALID_SECRETS.has(secretId)) break;
        const alreadyRevealed = store.yann.secrets.some(
          (s) => s.id === secretId && s.status === 'revealed'
        );
        const lore = YANN_SECRETS_CATALOG[secretId];
        store.updateYannState((prev) => ({
          ...prev,
          secrets: prev.secrets.map((s) =>
            s.id === secretId ? { ...s, status: 'revealed' } : s
          ),
        }));
        store.addLogbookEntry({
          id: `secret_${secretId}`,
          title: lore.logbookTitle,
          summary: lore.revealSummary,
          category: 'yann',
          artImage: lore.artImage,
        });
        if (!alreadyRevealed) {
          badges.push(`Secret : ${lore.title}`);
        }
        break;
      }

      case 'unlock_open_sea_route': {
        const reason =
          String(call.args.reason || 'Yann a rallumé les feux d’amers de la passe.').trim();
        const wasUnlocked = useGameStore.getState().openSeaUnlocked;
        store.updateYannState((prev) => ({
          ...prev,
          secrets: prev.secrets.map((s) =>
            s.id === 'open_sea_passage' ? { ...s, status: 'revealed' } : s
          ),
        }));
        store.unlockOpenSea(reason);
        if (!wasUnlocked) {
          badges.push('Route vers le large débloquée');
        }
        break;
      }

      case 'grant_item': {
        const itemName = String(call.args.itemName || '').trim();
        if (itemName && !useGameStore.getState().inventory.includes(itemName)) {
          store.grantItem(itemName);
          badges.push(`Objet : ${itemName}`);
        }
        break;
      }

      case 'trigger_hostility': {
        const reason = String(call.args.reason || 'Yann se braque contre vous.').trim();
        store.updateYannState((prev) => ({
          ...prev,
          trust: clamp(prev.trust - 18, -100, 100),
          suspicion: clamp(Math.max(prev.suspicion + 22, 82), 0, 100),
          mood: 'hostile',
          episodicMemory: [...prev.episodicMemory.slice(-7), `Hostilité : ${reason}`],
        }));
        store.pushToast(`Yann se crispe sur sa gaffe : ${reason}`, 'danger');
        badges.push('Yann devient hostile');
        break;
      }
    }
  }

  // Deduplicate badges cleanly while preserving order
  return Array.from(new Set(badges));
}

function parseRawToolCall(name: string, rawArgs: Record<string, unknown>): YannToolCall | null {
  switch (name) {
    case 'adjust_attitude':
      return {
        name: 'adjust_attitude',
        args: {
          deltaTrust: Number(rawArgs.deltaTrust ?? 0),
          deltaSuspicion: Number(rawArgs.deltaSuspicion ?? 0),
          newMood: VALID_MOODS.has(rawArgs.newMood as YannMood)
            ? (rawArgs.newMood as YannMood)
            : undefined,
          memoryNote: typeof rawArgs.memoryNote === 'string' ? rawArgs.memoryNote : undefined,
        },
      };
    case 'update_logbook':
      return {
        name: 'update_logbook',
        args: {
          entryId: String(rawArgs.entryId ?? `yann_${Date.now()}`),
          title: String(rawArgs.title ?? 'Récit de Yann'),
          summary: String(rawArgs.summary ?? ''),
        },
      };
    case 'reveal_secret':
      if (!VALID_SECRETS.has(rawArgs.secretId as SecretId)) return null;
      return {
        name: 'reveal_secret',
        args: { secretId: rawArgs.secretId as SecretId },
      };
    case 'unlock_open_sea_route':
      return {
        name: 'unlock_open_sea_route',
        args: { reason: String(rawArgs.reason ?? 'Les amers de la Passe du Large sont ouverts.') },
      };
    case 'grant_item':
      return {
        name: 'grant_item',
        args: { itemName: String(rawArgs.itemName ?? '') },
      };
    case 'trigger_hostility':
      return {
        name: 'trigger_hostility',
        args: { reason: String(rawArgs.reason ?? 'Méfiance à son comble.') },
      };
    default:
      return null;
  }
}

export function runLocalYannBrain(params: {
  playerText: string;
  tensionResult?: TensionResult;
  state: GameStore;
}): { reply: string; toolCalls: YannToolCall[] } {
  const { playerText, tensionResult, state } = params;
  const norm = normalizeFr(playerText);
  const cls = CHARACTER_CLASSES[state.classId];
  const { yann } = state;
  const toolCalls: YannToolCall[] = [];

  const isRevealed = (id: SecretId) =>
    yann.secrets.some((s) => s.id === id && s.status === 'revealed');
  const hasItem = (name: string) => state.inventory.includes(name);

  // 1. Handle explicit Sang-Froid Tension QTE outcomes first
  if (tensionResult) {
    if (tensionResult.success) {
      if (tensionResult.intent === 'bluff') {
        toolCalls.push({
          name: 'adjust_attitude',
          args: {
            deltaTrust: 16,
            deltaSuspicion: -16,
            newMood: 'intrigued',
            memoryNote: `Son aplomb m’a convaincu ; ${cls.name} sait tenir un regard sans ciller.`,
          },
        });
        if (!state.openSeaUnlocked) {
          toolCalls.push({
            name: 'reveal_secret',
            args: { secretId: 'open_sea_passage' },
          });
          toolCalls.push({
            name: 'unlock_open_sea_route',
            args: {
              reason:
                'Votre sang-froid a désarmé la méfiance de Yann, qui a ravivé les feux de la passe.',
            },
          });
          if (!hasItem("Compas d'Amers en Laiton")) {
            toolCalls.push({
              name: 'grant_item',
              args: { itemName: "Compas d'Amers en Laiton" },
            });
          }
        }
        return {
          reply:
            state.classId === 'barde-tisseur'
              ? "Diable de conteur… Ta voix ne tremble pas plus qu'un mât de chêne dans la pétole. Tiens, prends ce vieux compas d'amers : je fais flamber les balises au nord. Cap droit entre les deux aiguilles dès que la lame retombe."
              : "Hmpf… Ton œil reste franc sous la lanterne, et je sais reconnaître quand un voyageur ne vend pas du vent. Prends ce compas de laiton : les feux de la Passe du Large s'allument pour toi entre les deux pics du nord.",
          toolCalls,
        };
      }

      if (tensionResult.intent === 'intimidate') {
        toolCalls.push({
          name: 'adjust_attitude',
          args: {
            deltaTrust: 8,
            deltaSuspicion: -6,
            newMood: 'guarded',
            memoryNote: `Ne s’est pas laissé intimider devant la chapelle ; poigne ferme.`,
          },
        });
        if (!state.openSeaUnlocked) {
          toolCalls.push({
            name: 'reveal_secret',
            args: { secretId: 'open_sea_passage' },
          });
          toolCalls.push({
            name: 'unlock_open_sea_route',
            args: {
              reason:
                'Devant votre détermination implacable, Yann a cédé les amers entre les récifs.',
            },
          });
          if (!hasItem("Compas d'Amers en Laiton")) {
            toolCalls.push({
              name: 'grant_item',
              args: { itemName: "Compas d'Amers en Laiton" },
            });
          }
        }
        return {
          reply:
            "Bon sang… Tu as le front aussi dur que le granit de Penmarc'h, et je suis trop vieux pour finir embroché devant une chapelle en ruine. Soit ! Je lève le feu des balises au nord : prends le compas et file dans le chenal entre les deux pics avant que la brume ne se referme.",
          toolCalls,
        };
      }

      // Negotiate success
      toolCalls.push({
        name: 'adjust_attitude',
        args: {
          deltaTrust: 22,
          deltaSuspicion: -20,
          newMood: 'trusting',
          memoryNote: `Accord conclu d’égal à égal ; j’ai confié la Passe du Large au ${cls.name}.`,
        },
      });
      if (!isRevealed('ys_bell_location')) {
        toolCalls.push({
          name: 'reveal_secret',
          args: { secretId: 'ys_bell_location' },
        });
      }
      if (!state.openSeaUnlocked) {
        toolCalls.push({
          name: 'unlock_open_sea_route',
          args: {
            reason:
              'Votre parole calme et juste a gagné la confiance de Yann le Veilleur.',
          },
        });
        if (!hasItem("Compas d'Amers en Laiton")) {
          toolCalls.push({
            name: 'grant_item',
            args: { itemName: "Compas d'Amers en Laiton" },
          });
        }
      }
      return {
        reply:
          "Voilà une parole d'homme de mer, posée comme un plomb de sonde. Tu mérites de savoir : le glas d'Ys résonne sous les roches au nord-ouest, et le menhir lui répond. Prends mon compas d'amers — j'allume les balises de la Passe du Large pour que tu franchisses la crique sain et sauf.",
        toolCalls,
      };
    } else {
      // Sang-Froid FAILURE
      if (tensionResult.intent === 'intimidate') {
        toolCalls.push({
          name: 'trigger_hostility',
          args: {
            reason: 'Tentative d’intimidation maladroite que Yann a aussitôt éventée.',
          },
        });
        return {
          reply:
            "Ah ! Tu essaies de faire peur à un vieux pilote borgne avec une voix qui chevrote ? Sors d'ici avant que je n'éteigne mon feu et que je te laisse moisir sur ces récifs ! Prouve ta valeur au menhir ou parle-moi avec respect, sinon tu n'auras rien.",
          toolCalls,
        };
      }

      toolCalls.push({
        name: 'adjust_attitude',
        args: {
          deltaTrust: -12,
          deltaSuspicion: 18,
          newMood: yann.suspicion + 18 >= 75 ? 'hostile' : 'wary',
          memoryNote: `A perdu son sang-froid en essayant de me manœuvrer (${tensionResult.intent}).`,
        },
      });
      return {
        reply:
          tensionResult.intent === 'bluff'
            ? "Ne me prends pas pour un mousse de première marée ! J'ai vu ton regard fuir la flamme dès que tu as ouvert la bouche. Si tu veux les amers du chenal, cesse tes détours et montre-moi ce que tu vaux vraiment."
            : "Tes mains trahissent ta hâte, voyageur. En mer d'Iroise, celui qui précipite son bord finit sur la quille. Reprends ton souffle et reparle-moi sans détour — ou va d'abord calmer le menhir sur la falaise.",
        toolCalls,
      };
    }
  }

  // 2. Free-text & normal choices keyword engine
  const asksOpenSea =
    /(large|passe|chenal|ecueil|recif|balise|partir|quitter|amers|route|sortir|barque|navigation|mer)/.test(
      norm
    );
  const asksMenhir = /(menhir|rune|pierre|promontoire|rituel|sceau|falaise|eveil|reveil)/.test(
    norm
  );
  const asksWraiths = /(spectre|annwn|ombre|fantome|banni|combat|esprit|monstre|tue|vaincu)/.test(
    norm
  );
  const asksYs = /(ys|cloche|glas|cite|englouti|voile|legende|chant|malediction|dahut|gradlon)/.test(
    norm
  );
  const asksChapel = /(chapelle|relique|medaillon|autel|sainte|frere|naufrage|lanterne|priere)/.test(
    norm
  );
  const asksRonan = /(ronan|ermite|moine|sanctuaire|frere ronan)/.test(norm);
  const asksPenHir = /(pen[- ]?hir|tas de pois|falaise|ouest)/.test(norm);
  const asksYeun = /(yeun|elez|youdig|marais|tourbe|tourbiere|bouche)/.test(norm);
  const asksRochRuz = /(roch|ruz|arree|trevezel|quartz|cairn|cretes?)/.test(norm);
  const asksBrasparts = /(brasparts|saint[- ]?michel|sceaux?|bell|appel)/.test(norm);
  const offersPeace =
    /(aide|confiance|ami|respect|pardon|paix|calme|marin|serment|promets|excuse|desole|honneur)/.test(
      norm
    );
  const threatens = /(menace|tue|force|crains|creve|oblige|tais|frappe|arme|marteau|sabre)/.test(
    norm
  );

  // Hostile de-escalation check
  if (threatens) {
    toolCalls.push({
      name: 'trigger_hostility',
      args: { reason: 'Menaces directes proférées devant la chapelle.' },
    });
    return {
      reply:
        "Tu lèves le ton devant l'autel de Sainte-Marine ? J'ai survécu aux brisants d'Ouessant, ce n'est pas un égaré du crachin qui va me faire plier. Rengaine ta morgue si tu veux un jour voir le large !",
      toolCalls,
    };
  }

  // Regional Finistère seals & sanctuary lore
  const sealsCount =
    (state.penHirCleared ? 1 : 0) +
    (state.yeunElezCleared ? 1 : 0) +
    (state.rochRuzCleared ? 1 : 0);

  if (asksRonan || asksBrasparts) {
    toolCalls.push({
      name: 'adjust_attitude',
      args: {
        deltaTrust: 6,
        deltaSuspicion: -4,
        newMood: yann.trust + 6 >= 20 ? 'trusting' : 'intrigued',
        memoryNote: 'A évoqué Frère Ronan et la grande cloche du Mont Saint-Michel de Brasparts.',
      },
    });
    if (state.braspartsBellRung) {
      return {
        reply:
          "Nom d'un grain noir… Cette cloche de Brasparts, je l'ai entendue rouler jusqu'au ras des vagues ! Frère Ronan t'a donc laissé tirer l'airain sacré ? Le Voile d'Ys tremble encore sur l'horizon.",
        toolCalls,
      };
    }
    return {
      reply:
        sealsCount === 3
          ? "Les trois sceaux du Finistère sont rompus ! Ne perds plus une marée : monte chez Frère Ronan au Mont Saint-Michel de Brasparts et fais sonner la cloche d'airain."
          : state.hermitMet
            ? `Tu as vu le vieux Frère Ronan sur son dôme ? Un brave homme, même s'il ne sent jamais le sel. Il te reste ${3 - sealsCount} sceau${3 - sealsCount > 1 ? 'x' : ''} à briser avant que sa cloche ne réponde au glas d'Ys.`
            : "Au loin vers l'est, par-delà l'Anse, le dôme de Mont Saint-Michel de Brasparts perce le grain. Frère Ronan y garde une vieille cloche d'airain liée aux trois sceaux : Pen-Hir, le Youdig et Roc'h Ruz.",
      toolCalls,
    };
  }

  if (asksPenHir) {
    return {
      reply: state.penHirCleared
        ? "Les falaises de Pen-Hir ont retrouvé leur silence, à part la houle sur les Tas de Pois. Bien joué, marin : un sceau de moins qui nourrit le glas d'Ys."
        : "Cap à l'ouest en longeant la côte avec ta barque, tu trouveras l'Anse de Pen-Hir sous les falaises de grès. Les anciens y ont dressé un feu face aux Tas de Pois, mais des revenants s'en sont emparés.",
      toolCalls,
    };
  }

  if (asksYeun) {
    return {
      reply: state.yeunElezCleared
        ? "Même ici j'ai senti la brume noire du Yeun Elez retomber. Si tu as vraiment fermé la bouche du Youdig, tu as plus de cran que dix pilotes d'Iroise."
        : "Le Yeun Elez ? Un marais à avaler les vivants comme les morts… Reste sur les passerelles de chêne quand tu approches du Youdig, et ne réponds jamais aux feux-follets qui s'enfuient dans la tourbe.",
      toolCalls,
    };
  }

  if (asksRochRuz) {
    return {
      reply: state.rochRuzCleared
        ? "Alors la vigie de Roc'h Ruz s'est tue sur les hauteurs ? Les vents d'Arrée doivent enfin porter clair jusqu'à la baie."
        : "Là-haut dans les Monts d'Arrée, Roc'h Ruz brille de quartz blanc sous la lune. Les pêcheurs disent que quand la vigie du sommet s'allume de bleu, la tempête tient tout le Finistère.",
      toolCalls,
    };
  }

  // Valor proof: banished wraiths or menhir awakened
  if ((asksWraiths || asksMenhir) && state.banishedWraiths) {
    const projectedTrust = yann.trust + 18;
    toolCalls.push({
      name: 'adjust_attitude',
      args: {
        deltaTrust: 18,
        deltaSuspicion: -15,
        newMood: projectedTrust >= 25 ? 'trusting' : 'intrigued',
        memoryNote: 'A réveillé le menhir et banni les Spectres de l’Annwn à la force du bras.',
      },
    });
    if (!isRevealed('ys_bell_location')) {
      toolCalls.push({
        name: 'reveal_secret',
        args: { secretId: 'ys_bell_location' },
      });
    }
    if (!state.openSeaUnlocked && projectedTrust >= 20) {
      toolCalls.push({
        name: 'unlock_open_sea_route',
        args: {
          reason:
            'Après avoir banni les Spectres du menhir, vous avez gagné le respect de Yann.',
        },
      });
      if (!hasItem("Compas d'Amers en Laiton")) {
        toolCalls.push({
          name: 'grant_item',
          args: { itemName: "Compas d'Amers en Laiton" },
        });
      }
      return {
        reply:
          "Par tous les saints de Cornouaille… Tu as tenu tête aux ombres que le menhir a crachées ! Le glas d'Ys tinte encore sous les brisants au nord-ouest, mais tu as prouvé que tu ne plies pas. Prends ce compas d'amers : j'allume les balises de la Passe du Large pour toi.",
        toolCalls,
      };
    }
    return {
      reply:
        "J'ai vu l'éclat cyan balayer le promontoire et les cris du Voile s'éteindre dans la brume… Tu as vraiment banni ces spectres ? Voilà qui force le respect d'un vieux marin. Ce menhir résonne avec le glas englouti d'Ys au nord-ouest — demande-moi la Passe du Large quand tu seras prêt.",
      toolCalls,
    };
  }

  if (asksMenhir) {
    if (state.menhirActivated) {
      toolCalls.push({
        name: 'adjust_attitude',
        args: {
          deltaTrust: 10,
          deltaSuspicion: -6,
          newMood: 'intrigued',
          memoryNote: 'M’a parlé franchement du réveil du menhir sur le promontoire.',
        },
      });
      if (!isRevealed('ys_bell_location')) {
        toolCalls.push({
          name: 'reveal_secret',
          args: { secretId: 'ys_bell_location' },
        });
      }
      return {
        reply:
          "Je l'ai senti vibrer jusque dans les dalles de la chapelle quand tu as aligné ses sceaux ! Ce granit est lié au glas immergé d'Ys, sous la passe nord-ouest. S'il reste des spectres là-haut, renvoie-les dans la brume avant de prendre la mer.",
        toolCalls,
      };
    }
    toolCalls.push({
      name: 'adjust_attitude',
      args: {
        deltaTrust: 6,
        deltaSuspicion: -4,
        newMood: 'guarded',
        memoryNote: 'S’interroge sur le vieux menhir gravé du promontoire ouest.',
      },
    });
    toolCalls.push({
      name: 'update_logbook',
      args: {
        entryId: 'yann_menhir_hint',
        title: 'Avertissement sur le Menhir',
        summary:
          'Yann affirme que le menhir du promontoire ouest sert de balise au Voile d’Ys et attire les spectres lorsqu’on aligne ses runes.',
      },
    });
    return {
      reply:
        "Le vieux menhir du promontoire ouest ? Ne va pas gratter ses runes à la légère : c'est une borne du Voile d'Ys. Mais si tu as assez de cran pour l'éveiller et repousser ce qui en sort, alors je saurai à qui j'ai affaire.",
      toolCalls,
    };
  }

  if (asksChapel) {
    const trustGain = state.classId === 'ombrier-yeun' ? 12 : 10;
    toolCalls.push({
      name: 'adjust_attitude',
      args: {
        deltaTrust: trustGain,
        deltaSuspicion: -10,
        newMood: yann.trust + trustGain >= 20 ? 'trusting' : 'intrigued',
        memoryNote: 'A montré du respect pour la chapelle ruinée et la mémoire de mon frère.',
      },
    });
    if (!isRevealed('chapel_relic')) {
      toolCalls.push({
        name: 'reveal_secret',
        args: { secretId: 'chapel_relic' },
      });
      if (!hasItem('Médaillon de Sainte-Marine')) {
        toolCalls.push({
          name: 'grant_item',
          args: { itemName: 'Médaillon de Sainte-Marine' },
        });
      }
      return {
        reply:
          "Cette chapelle a perdu son toit sous les grains, mais elle garde le souvenir de mon frère, englouti une nuit où sonnait le glas d'Ys. Tiens… prends le Médaillon de Sainte-Marine que je cachais sous l'autel. Qu'il te protège des brumes si tu prends le large.",
        toolCalls,
      };
    }
    return {
      reply:
        "Tu portes déjà le Médaillon de Sainte-Marine — veille sur lui comme sur ta lanterne. Tant que le feu de cette chapelle brûle, les âmes d'Ys ne franchiront pas le seuil.",
      toolCalls,
    };
  }

  if (asksYs) {
    toolCalls.push({
      name: 'adjust_attitude',
      args: {
        deltaTrust: 10,
        deltaSuspicion: -8,
        newMood: 'intrigued',
        memoryNote: 'Connaît les légendes d’Ys et écoute mes avertissements sur le glas.',
      },
    });
    if (!isRevealed('ys_bell_location')) {
      toolCalls.push({
        name: 'reveal_secret',
        args: { secretId: 'ys_bell_location' },
      });
    }
    return {
      reply:
        state.classId === 'barde-tisseur'
          ? "Je savais qu'un Barde-Tisseur finirait par parler d'Ys… Écoute bien, ce n'est pas une chanson de taverne : par grande marée, le glas de la cité engloutie sonne sous les récifs au nord-ouest, et le Voile s'amincit jusqu'au menhir."
          : "On dit que la ville d'Ys dort sous la baie de Douarnenez, juste au-delà de cette crique. Par grande marée, j'entends encore sa cloche de bronze tinter sous la houle au nord-ouest — c'est elle qui réveille les spectres du promontoire.",
      toolCalls,
    };
  }

  if (asksOpenSea) {
    if (state.openSeaUnlocked) {
      return {
        reply:
          "Les balises de la Passe du Large flambent déjà au nord, entre les deux aiguilles de granit ! Reprends ta barque au ponton, garde ton rythme dans la houle et file droit vers la haute mer.",
        toolCalls,
      };
    }

    const canUnlockNow =
      yann.trust >= 25 ||
      (yann.trust >= 15 && (state.banishedWraiths || state.classId === 'passeur-ecume'));

    if (canUnlockNow) {
      toolCalls.push({
        name: 'adjust_attitude',
        args: {
          deltaTrust: 12,
          deltaSuspicion: -12,
          newMood: 'trusting',
          memoryNote: 'J’ai jugé le voyageur digne des amers et ouvert la Passe du Large.',
        },
      });
      toolCalls.push({
        name: 'reveal_secret',
        args: { secretId: 'open_sea_passage' },
      });
      toolCalls.push({
        name: 'unlock_open_sea_route',
        args: {
          reason:
            state.classId === 'passeur-ecume'
              ? 'Entre gens de mer, Yann a confié les amers sûrs de la Passe du Large.'
              : 'Convaincu de votre sérieux, Yann a ravivé les balises de la passe nord.',
        },
      });
      if (!hasItem("Compas d'Amers en Laiton")) {
        toolCalls.push({
          name: 'grant_item',
          args: { itemName: "Compas d'Amers en Laiton" },
        });
      }
      return {
        reply:
          state.waterloggedBoat
            ? "Même si ta barque a bu un peu trop de clapot en venant, tu as mérité ma confiance. Prends ce compas de laiton : j'allume les balises au nord entre les deux pics. Écope bien avant de passer les brisants !"
            : "Soit. Tu n'as pas l'air de ceux qui livrent la côte aux ombres. Je fais flamber les deux balises de la Passe du Large au nord : prends ce compas d'amers, vise entre les aiguilles de granit et que le suroît te porte !",
        toolCalls,
      };
    }

    // Not yet enough trust -> hint clearly how to win him over
    toolCalls.push({
      name: 'adjust_attitude',
      args: {
        deltaTrust: 6,
        deltaSuspicion: -4,
        newMood: yann.mood === 'hostile' ? 'wary' : 'guarded',
        memoryNote: 'Cherche à franchir la Passe du Large mais doit encore gagner ma confiance.',
      },
    });
    return {
      reply:
        state.classId === 'ombrier-yeun'
          ? "La Passe du Large ? Je ne livre pas mes amers à un marcheur du Yeun Elez sur simple demande ! Règle son compte aux spectres du menhir ou prouve-moi ton sang-froid en face, alors peut-être que j'allumerai les balises."
          : "Personne ne franchit les récifs du nord sans mes feux d'amers — la coque s'y ouvrirait comme une noix. Gagne ma confiance : parle-moi d'Ys, honore cette chapelle, ou tente de me convaincre avec sang-froid.",
      toolCalls,
    };
  }

  if (offersPeace) {
    const deltaTrust = yann.mood === 'hostile' ? 18 : 14;
    const projectedTrust = yann.trust + deltaTrust;
    toolCalls.push({
      name: 'adjust_attitude',
      args: {
        deltaTrust,
        deltaSuspicion: -16,
        newMood: projectedTrust >= 25 ? 'trusting' : 'intrigued',
        memoryNote: 'S’est adressé à moi avec franchise et respect malgré la tempête.',
      },
    });
    if (!state.openSeaUnlocked && projectedTrust >= 25) {
      toolCalls.push({
        name: 'unlock_open_sea_route',
        args: {
          reason: 'Votre franchise a apaisé la méfiance de Yann le Veilleur.',
        },
      });
      if (!hasItem("Compas d'Amers en Laiton")) {
        toolCalls.push({
          name: 'grant_item',
          args: { itemName: "Compas d'Amers en Laiton" },
        });
      }
      return {
        reply:
          "Ha… C'est rare d'entendre une parole droite par un temps pareil. Je t'avais peut-être jugé trop vite. Tiens, prends ce compas d'amers — je fais allumer les balises de la Passe du Large au nord, tu peux repartir quand tu voudras.",
        toolCalls,
      };
    }
    return {
      reply:
        "Voilà un ton qui me convient mieux que les grands airs. Approche de la braise, sèche ton manteau : demande-moi ce que tu veux savoir sur la chapelle, le glas d'Ys ou le chenal vers le large.",
      toolCalls,
    };
  }

  // Default contextual response
  toolCalls.push({
    name: 'adjust_attitude',
    args: {
      deltaTrust: 5,
      deltaSuspicion: -3,
      newMood: yann.trust + 5 >= 15 ? 'intrigued' : yann.mood,
      memoryNote: `Échange autour de la lanterne avec le ${cls.name}.`,
    },
  });
  return {
    reply: state.menhirActivated
      ? "Le vent tourne au noroît et le menhir gronde encore sur l'autre bord… Si tu cherches les secrets d'Ys, la relique de cette chapelle ou la Passe du Large, pose ta question franc-jeu."
      : "Le crachin éteindrait presque ma lanterne, voyageur. Parle-moi sans détour : que veux-tu savoir sur le menhir du promontoire, les cloches d'Ys ou la passe vers la haute mer ?",
    toolCalls,
  };
}

interface GeminiPart {
  text?: string;
  functionCall?: {
    name: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
  };
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
  error?: {
    message?: string;
  };
}

async function callGeminiWithTools(params: {
  apiKey: string;
  systemPrompt: string;
  contents: GeminiContent[];
}): Promise<{ reply: string; toolCalls: YannToolCall[] }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
    params.apiKey
  )}`;

  const payload = {
    systemInstruction: {
      parts: [{ text: params.systemPrompt }],
    },
    contents: params.contents,
    tools: [
      {
        functionDeclarations: YANN_TOOL_DECLARATIONS,
      },
    ],
    generationConfig: {
      temperature: 0.75,
      maxOutputTokens: 320,
    },
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}`);
  }

  const data = (await res.json()) as GeminiResponse;
  if (data.error) {
    throw new Error(data.error.message || 'Gemini API error');
  }

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const textChunks: string[] = [];
  const toolCalls: YannToolCall[] = [];
  const rawFnCalls: Array<{ name: string; args: Record<string, unknown> }> = [];

  for (const part of parts) {
    if (part.text) {
      textChunks.push(part.text.trim());
    }
    if (part.functionCall?.name) {
      const args = part.functionCall.args ?? {};
      rawFnCalls.push({ name: part.functionCall.name, args });
      const parsed = parseRawToolCall(part.functionCall.name, args);
      if (parsed) toolCalls.push(parsed);
    }
  }

  let reply = textChunks.join(' ').trim();

  // If model returned only functionCalls without dialogue text, perform one follow-up turn
  if (!reply && rawFnCalls.length > 0) {
    const followUpContents: GeminiContent[] = [
      ...params.contents,
      {
        role: 'model',
        parts: rawFnCalls.map((fc) => ({
          functionCall: { name: fc.name, args: fc.args },
        })),
      },
      {
        role: 'user',
        parts: rawFnCalls.map((fc) => ({
          functionResponse: {
            name: fc.name,
            response: { ok: true, applied: true },
          },
        })),
      },
    ];

    const followRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents: followUpContents,
        generationConfig: { temperature: 0.75, maxOutputTokens: 260 },
      }),
    });

    if (followRes.ok) {
      const followData = (await followRes.json()) as GeminiResponse;
      const followParts = followData.candidates?.[0]?.content?.parts ?? [];
      reply = followParts
        .map((p) => p.text?.trim() || '')
        .filter(Boolean)
        .join(' ')
        .trim();
    }
  }

  if (!reply) {
    throw new Error('Empty Gemini reply');
  }

  return { reply, toolCalls };
}

export async function sendToYann(params: {
  playerText: string;
  tensionResult?: TensionResult;
}): Promise<void> {
  const { playerText, tensionResult } = params;
  const trimmed = playerText.trim();
  if (!trimmed) return;

  const store = useGameStore.getState();
  if (store.dialogueBusy) return;

  const tensionTag = tensionResult
    ? tensionResult.success
      ? ('[SUCCÈS_SANG_FROID]' as const)
      : ('[ÉCHEC_SANG_FROID]' as const)
    : undefined;

  // Record player message immediately
  store.addDialogueMessage({
    sender: 'player',
    text: trimmed,
    tensionTag,
  });
  store.setDialogueBusy(true);

  try {
    const freshState = useGameStore.getState();
    const cls = CHARACTER_CLASSES[freshState.classId];
    let result: { reply: string; toolCalls: YannToolCall[] };

    if (freshState.geminiApiKey) {
      const systemPrompt = buildYannSystemPrompt({
        classConfig: cls,
        yann: freshState.yann,
        worldFlags: {
          menhirActivated: freshState.menhirActivated,
          wraithsSpawned: freshState.wraithsSpawned,
          banishedWraiths: freshState.banishedWraiths,
          arrivedByBoat: freshState.arrivedByBoat,
          waterloggedBoat: freshState.waterloggedBoat,
          openSeaUnlocked: freshState.openSeaUnlocked,
          inventory: freshState.inventory,
          penHirCleared: freshState.penHirCleared,
          yeunElezCleared: freshState.yeunElezCleared,
          rochRuzCleared: freshState.rochRuzCleared,
          hermitMet: freshState.hermitMet,
          braspartsBellRung: freshState.braspartsBellRung,
          discoveredRegions: freshState.discoveredRegions,
        },
      });

      const historyContents: GeminiContent[] = freshState.dialogueHistory
        .filter((m) => m.sender === 'player' || m.sender === 'yann')
        .slice(-10)
        .map((m) => ({
          role: m.sender === 'player' ? 'user' : 'model',
          parts: [
            {
              text: m.tensionTag ? `${m.tensionTag} ${m.text}` : m.text,
            },
          ],
        }));

      try {
        result = await callGeminiWithTools({
          apiKey: freshState.geminiApiKey,
          systemPrompt,
          contents: historyContents,
        });
      } catch {
        freshState.pushToast(
          'Gemini indisponible — bascule automatique sur le Cerveau Local de Yann.',
          'amber'
        );
        result = runLocalYannBrain({
          playerText: trimmed,
          tensionResult,
          state: freshState,
        });
      }
    } else {
      // Natural brief cadence for local narrative engine
      await new Promise((resolve) => setTimeout(resolve, 340));
      result = runLocalYannBrain({
        playerText: trimmed,
        tensionResult,
        state: freshState,
      });
    }

    const latestStore = useGameStore.getState();
    const badges = executeYannToolCalls(result.toolCalls, latestStore);

    latestStore.updateYannState((prev) => ({
      ...prev,
      turnCount: prev.turnCount + 1,
    }));

    latestStore.addDialogueMessage({
      sender: 'yann',
      text: result.reply,
      toolEffects: badges.length > 0 ? badges : undefined,
    });
  } finally {
    useGameStore.getState().setDialogueBusy(false);
  }
}

interface KatellBrainResult {
  reply: string;
  mood: 'warm' | 'ominous';
  rumorKey?: keyof typeof KATELL_RUMORS_CATALOG;
  triggerHeal?: boolean;
}

export function runLocalKatellBrain(params: {
  playerText: string;
  state: GameStore;
}): KatellBrainResult {
  const { playerText, state } = params;
  const norm = normalizeFr(playerText);

  const asksHeal = /(tisane|soin|soigner|herbe|boire|blesse|fatigue|repos|chaleur|foyer|feu)/.test(
    norm
  );
  const asksBarrow =
    /(tumulus|lande|cercle|pierre|torc|tombe|ancien|cromlech|pont|ruisseau|foret)/.test(norm);
  const asksPenHir = /(pen[- ]?hir|tas de pois|falaise|ouest)/.test(norm);
  const asksYeun = /(yeun|elez|youdig|marais|tourbe|tourbiere|bouche)/.test(norm);
  const asksRochRuz = /(roch|ruz|arree|trevezel|quartz|cairn|cretes?)/.test(norm);
  const asksBrasparts = /(brasparts|saint[- ]?michel|ronan|ermite|frere|sceaux?|appel)/.test(
    norm
  );
  const asksYann = /(yann|chapelle|crique|passe|large|barque|mer|route|chemin|poteau|nord)/.test(
    norm
  );
  const asksYs =
    /(ys|glas|cloche|sonneur|menhir|voile|spectre|annwn|ombre|malediction|rouge|ecarlate|danger)/.test(
      norm
    );

  const sealsCount =
    (state.penHirCleared ? 1 : 0) +
    (state.yeunElezCleared ? 1 : 0) +
    (state.rochRuzCleared ? 1 : 0);

  if (asksHeal) {
    return {
      reply:
        "Assieds-toi près des braises, mon enfant. Cette décoction de bruyère noire, de sauge et de miel de lande remettra ton sang en marche — bois jusqu'à la dernière goutte avant d'affronter le grain.",
      mood: 'warm',
      triggerHeal: true,
    };
  }

  if (asksBrasparts) {
    if (state.braspartsBellRung) {
      return {
        reply:
          "Nous l'avons tous entendue dans nos chaumières, la grande cloche de Brasparts ! Jamais airain n'avait si bien fendu la bruine. Frère Ronan doit prier avec un cœur plus léger ce soir.",
        mood: 'warm',
        rumorKey: 'brasparts',
      };
    }
    return {
      reply:
        sealsCount === 3
          ? "Tous trois sont rompus… Pen-Hir, le Youdig et Roc'h Ruz ! Hâte-toi de gravir le Mont Saint-Michel de Brasparts : Frère Ronan garde la cloche sacrée qui saura répondre au glas d'Ys."
          : `Sur le dôme de Mont Saint-Michel de Brasparts veille le vieux Frère Ronan. Quand les trois sceaux du Finistère seront purifiés (${sealsCount}/3 déjà rompus), sa cloche pourra enfin déchirer la brume d'Ys.`,
      mood: sealsCount === 3 ? 'warm' : 'ominous',
      rumorKey: 'brasparts',
    };
  }

  if (asksPenHir) {
    return {
      reply: state.penHirCleared
        ? "Le vent d'Iroise ne porte plus de plaintes depuis que tu as purifié Pen-Hir. Même les vieux pêcheurs disent que les Tas de Pois brillent d'une écume plus claire."
        : "Les falaises de Pen-Hir, là-bas à l'ouest, sont si hautes que les nuages s'y déchirent. Prends garde aux gardiens spectraux près de la croix — et n'oublie pas ta lanterne contre le sel froid.",
      mood: state.penHirCleared ? 'warm' : 'ominous',
      rumorKey: 'brasparts',
    };
  }

  if (asksYeun) {
    return {
      reply: state.yeunElezCleared
        ? "Ma grand-mère disait qu'on n'apaisait jamais la bouche du Youdig… et pourtant tu y es parvenu ! Que la tourbe du Yeun Elez garde enfin le silence."
        : "Ne quitte jamais les passerelles de bois dans le Yeun Elez, mon enfant. Les noyés tirent par la manche ceux qui s'égarent hors du sentier vers le cercle du Youdig.",
      mood: state.yeunElezCleared ? 'warm' : 'ominous',
      rumorKey: 'brasparts',
    };
  }

  if (asksRochRuz) {
    return {
      reply: state.rochRuzCleared
        ? "Tu as donc brisé la vigie de Roc'h Ruz ? Là-haut dans le quartz blanc, personne n'avait osé grimper par temps de grain depuis l'ancien siècle."
        : "Roc'h Ruz domine tout notre pays des Monts d'Arrée. Ses rochers de quartz attrapent la lueur du Voile comme un miroir — prépare-toi à un combat vif si tu montes là-haut.",
      mood: state.rochRuzCleared ? 'warm' : 'ominous',
      rumorKey: 'brasparts',
    };
  }

  if (asksBarrow) {
    if (state.barrowCleared) {
      return {
        reply:
          "Tu as apaisé les ombres du Tumulus des Landes et repris le vieux Torc ? Les anciens du hameau ne l'auraient jamais cru. Garde cet anneau contre ton cœur : son élan te servira face aux horreurs de la crique.",
        mood: 'warm',
        rumorKey: 'barrow',
      };
    }
    return {
      reply:
        "Une fois le Pont du Ruisseau franchi, tu verras le Tumulus des Landes cerclé de pierres dressées. Par les nuits de crachin, une vapeur bleuâtre s'échappe de son portail — on dit qu'un ancien Torc runique y repose encore, mais les ombres de l'Annwn le veillent.",
      mood: 'ominous',
      rumorKey: 'barrow',
    };
  }

  if (asksYs) {
    if (state.bossDefeated) {
      return {
        reply:
          "Le glas s'est tu jusque dans nos chaumières quand tu as abattu le Sonneur Englouti… Même les vieux chênes ont cessé de gémir. File à présent voir Yann à la chapelle pour prendre la Passe du Large.",
        mood: 'warm',
        rumorKey: 'ys',
      };
    }
    return {
      reply:
        "Chut… ne prononce pas le nom d'Ys trop fort quand le vent tourne au noroît. En bas, au menhir de Crozon, le Sonneur Englouti réveille sa cloche d'airain dès que le Voile se déchire. Si son aura vire au rouge sang, n'essaie surtout pas de parer — esquive ou ta garde éclatera !",
      mood: 'ominous',
      rumorKey: 'ys',
    };
  }

  if (asksYann) {
    return {
      reply:
        "Suis le chemin de terre plein Nord depuis le poteau du hameau, passe le vieux pont de pierre et franchis le col au-dessus de la crique : la mer s'ouvrira d'un coup sous tes pieds. Quant à Yann le Veilleur, à la chapelle de l'îlot, son cœur s'est durci depuis la noyade de son frère — parle-lui droit, sans ruse ni morgue.",
      mood: 'warm',
      rumorKey: 'yann',
    };
  }

  return {
    reply: `${KATELL_CLASS_OBSERVATIONS[state.classId]} Si tu descends vers la Crique de Crozon, suis le poteau au nord — ou prends le temps d'une tisane chaude avant le Tumulus des Landes.`,
    mood: state.classId === 'garde-menhir' || state.classId === 'ombrier-yeun' ? 'ominous' : 'warm',
  };
}

async function callGeminiKatell(params: {
  apiKey: string;
  systemPrompt: string;
  contents: GeminiContent[];
}): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
    params.apiKey
  )}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: params.systemPrompt }] },
      contents: params.contents,
      generationConfig: { temperature: 0.78, maxOutputTokens: 260 },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}`);
  }
  const data = (await res.json()) as GeminiResponse;
  if (data.error) {
    throw new Error(data.error.message || 'Gemini API error');
  }
  const reply = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text?.trim() || '')
    .filter(Boolean)
    .join(' ')
    .trim();
  if (!reply) {
    throw new Error('Empty Gemini reply');
  }
  return reply;
}

export async function sendToKatell(params: { playerText: string }): Promise<void> {
  const trimmed = params.playerText.trim();
  if (!trimmed) return;

  const store = useGameStore.getState();
  if (store.dialogueBusy) return;

  store.addKatellMessage({
    sender: 'player',
    text: trimmed,
  });
  store.setDialogueBusy(true);

  try {
    const freshState = useGameStore.getState();
    const cls = CHARACTER_CLASSES[freshState.classId];
    const localPlan = runLocalKatellBrain({ playerText: trimmed, state: freshState });
    let reply = localPlan.reply;

    if (freshState.geminiApiKey) {
      const systemPrompt = buildKatellSystemPrompt({
        classConfig: cls,
        mood: freshState.katellMood,
        barrowCleared: freshState.barrowCleared,
        menhirActivated: freshState.menhirActivated,
        bossDefeated: freshState.bossDefeated,
        openSeaUnlocked: freshState.openSeaUnlocked,
        penHirCleared: freshState.penHirCleared,
        yeunElezCleared: freshState.yeunElezCleared,
        rochRuzCleared: freshState.rochRuzCleared,
        hermitMet: freshState.hermitMet,
        braspartsBellRung: freshState.braspartsBellRung,
        discoveredRegions: freshState.discoveredRegions,
      });

      const historyContents: GeminiContent[] = freshState.katellDialogueHistory
        .filter((m) => m.sender === 'player' || m.sender === 'katell')
        .slice(-10)
        .map((m) => ({
          role: m.sender === 'player' ? 'user' : 'model',
          parts: [{ text: m.text }],
        }));

      try {
        reply = await callGeminiKatell({
          apiKey: freshState.geminiApiKey,
          systemPrompt,
          contents: historyContents,
        });
      } catch {
        freshState.pushToast(
          'Gemini indisponible — bascule sur le Cerveau Local de Katell.',
          'amber'
        );
      }
    } else {
      await new Promise((resolve) => setTimeout(resolve, 300));
    }

    const latestStore = useGameStore.getState();
    const badges: string[] = [];

    useGameStore.setState({ katellMood: localPlan.mood });

    if (localPlan.rumorKey) {
      const rumor = KATELL_RUMORS_CATALOG[localPlan.rumorKey];
      const alreadyLogged = latestStore.logbook.some((e) => e.id === rumor.id);
      latestStore.addLogbookEntry({
        id: rumor.id,
        title: rumor.title,
        summary: rumor.summary,
        category: 'exploration',
        artImage: rumor.artImage,
      });
      if (!alreadyLogged) {
        badges.push('Rumeur consignée au Carnet');
      }
    }

    if (localPlan.triggerHeal) {
      latestStore.healFromKatell();
      badges.push('Vitalité restaurée (Tisane de Ker-Ys)');
    }

    latestStore.addKatellMessage({
      sender: 'katell',
      text: reply,
      toolEffects: badges.length > 0 ? badges : undefined,
    });
  } finally {
    useGameStore.getState().setDialogueBusy(false);
  }
}
