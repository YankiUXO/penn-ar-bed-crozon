import { addConsumable } from '../../config/consumables';
import {
  ALL_NPC_IDS,
  NPC_PROFILES,
  type NpcRuntimeState,
  createInitialNpcsMap,
} from '../../config/npcProfiles';
import {
  type ComebackCardDef,
  STARTER_COMEBACK_IDS,
  evaluateRoastChoice,
  getComebackCardById,
} from '../../config/roastDeck';
import type { NpcId } from '../../config/worldContract';
import { getWorldSecretById } from '../../config/worldSecrets';
import { eventBus } from '../eventBus';
import {
  type RoastSlice,
  type SliceCreator,
  createInitialRoastDuel,
  getMaxBoatHull,
} from './types';

export function getInitialRoastState() {
  return {
    activeNpcId: null as NpcId | null,
    npcs: createInitialNpcsMap(),
    collectedComebackIds: [...STARTER_COMEBACK_IDS],
    activeRoastBuff: null as 'verbe_tranchant' | 'risee_du_port' | null,
    salvageBonusPct: 0,
    breakBonusPct: 0,
    revealedPortolanSecrets: [] as string[],
    roastDuel: createInitialRoastDuel(),
  };
}

export const createRoastSlice: SliceCreator<RoastSlice> = (set, get) => ({
  ...getInitialRoastState(),

  openNpcDialogue: (npcId) => {
    set({
      activeNpcId: npcId,
      interactPrompt: null,
    });
    get().recordCodexNpcClue?.(npcId);

    const advanceIfAtStep = (questId: string, stepId: string, requiredIndex?: number) => {
      const q = get().quests?.[questId];
      if (!q || q.status !== 'active') return;
      if (requiredIndex !== undefined && q.currentStepIndex < requiredIndex) return;
      get().advanceQuestStep?.(questId, stepId, 1);
    };

    if (npcId === 'katell') {
      advanceIfAtStep('main_act1_veille_crozon', 'step_havre_accueil');
      advanceIfAtStep('faction_cercle_pierres', 'fc_talk_katell');
      advanceIfAtStep('side_verger_katell', 'vk_deliver_katell', 2);
    } else if (npcId === 'yann') {
      advanceIfAtStep('main_act1_veille_crozon', 'step_yann_chapelle');
      advanceIfAtStep('class_passeur_ecume_ch1', 'pe_report_yann', 2);
    } else if (npcId === 'gwenola') {
      advanceIfAtStep('faction_veilleurs_fanal', 'fv_talk_gwenola');
    } else if (npcId === 'soazig') {
      advanceIfAtStep('faction_ligue_contrebande', 'fl_talk_soazig');
    } else if (npcId === 'gwenole') {
      advanceIfAtStep('faction_abbaye_registre', 'fa_talk_gwenole');
      advanceIfAtStep('side_veilleurs_celebration', 'vc_visit_tavern');
    } else if (npcId === 'erwan') {
      advanceIfAtStep('class_garde_menhir_ch1', 'gm_report_erwan', 2);
    } else if (npcId === 'corentin') {
      advanceIfAtStep('side_cale_corentin', 'cc_report_corentin', 1);
    } else if (npcId === 'malo') {
      advanceIfAtStep('faction_ligue_contrebande', 'fl_deliver_malo', 2);
      advanceIfAtStep('side_epave_tas_pois', 'etp_return_malo', 2);
    } else if (npcId === 'nolwenn') {
      advanceIfAtStep('side_vigie_nolwenn', 'vn_report_nolwenn', 2);
    }
  },

  closeNpcDialogue: () =>
    set((s) => ({
      activeNpcId: null,
      roastDuel: s.roastDuel.active ? createInitialRoastDuel() : s.roastDuel,
    })),

  startRoastDuel: (npcId) => {
    const s = get();
    const npcState = s.npcs[npcId];
    const profile = NPC_PROFILES[npcId];
    if (npcState && npcState.lastDuelCycle === s.expeditionCycle) {
      get().pushToast(
        `${profile.shortName} refuse une revanche avant votre prochaine sortie en rade.`,
        'amber'
      );
      return false;
    }
    const baseVolley =
      profile.volleys[s.expeditionCycle % profile.volleys.length] ?? profile.volleys[0];
    const volley = npcState?.cachedAiTaunt
      ? { ...baseVolley, text: npcState.cachedAiTaunt }
      : baseVolley;
    const startingFace = s.classId === 'barde-tisseur' ? 1 : 0;

    const fallbackCrowdLine =
      profile.ambientCrowdLine ||
      (profile.insidePlateId === 'yann_tavern'
        ? 'La salle retient son souffle autour du comptoir…'
        : profile.zoneId === 'pen_hir'
          ? 'Les embruns fouettent le grès tandis que le quai guette votre répartie…'
          : 'Le port retient son souffle sous le crachin…');

    set({
      activeNpcId: npcId,
      roastDuel: {
        active: true,
        npcId,
        round: 1,
        maxRounds: 3,
        face: startingFace,
        panacheUsed: false,
        panachePending: false,
        currentVolley: volley,
        crowdLine: npcState?.cachedCrowdHint || fallbackCrowdLine,
        lastNpcReply: '',
        lastStamp: null,
        result: null,
        usedCardIds: [],
      },
    });
    get().saveExpedition(false);
    return true;
  },

  triggerPanacheCheck: () =>
    set((s) =>
      s.roastDuel.active && !s.roastDuel.panacheUsed
        ? { roastDuel: { ...s.roastDuel, panachePending: true } }
        : s
    ),

  applyPanacheResult: (hit) =>
    set((s) =>
      s.roastDuel.active
        ? {
            roastDuel: {
              ...s.roastDuel,
              panacheUsed: true,
              panachePending: false,
              crowdLine: hit
                ? '« Quel aplomb ! Coup de Panache (+1) ! »'
                : '« La voix a légèrement chevroté… »',
            },
          }
        : s
    ),

  submitRoastCard: (cardId) => {
    const s = get();
    const duel = s.roastDuel;
    if (!duel.active || !duel.npcId || !duel.currentVolley || duel.result) return;

    const profile = NPC_PROFILES[duel.npcId];
    const npcState = s.npcs[duel.npcId];
    let card: ComebackCardDef | undefined = getComebackCardById(cardId);
    if (!card && cardId === 'ai_improvised' && npcState.cachedAiImprovisedCard) {
      const imp = npcState.cachedAiImprovisedCard;
      card = {
        id: 'ai_improvised',
        title: imp.title,
        line: imp.line,
        angles: imp.angles,
        weakSpotTags: imp.weakSpotTag ? [imp.weakSpotTag] : [],
        crowdCheer: '« Oh ! Quelle improvisation de comptoir ! »',
        crowdGroan: '« Un peu hasardeux pour un impromptu… »',
      };
    }
    if (!card) return;

    const panacheBonus = duel.panacheUsed && duel.crowdLine.includes('(+1)') ? 1 : 0;
    const evalRes = evaluateRoastChoice(
      card,
      duel.currentVolley,
      profile,
      s.classId,
      npcState.knownWeakSpots,
      panacheBonus
    );

    const nextFace = Math.max(-3, Math.min(3, duel.face + evalRes.faceDelta));
    const nextUsed = [...duel.usedCardIds, card.id];
    const nextWeakSpots =
      evalRes.weakSpotId && !npcState.knownWeakSpots.includes(evalRes.weakSpotId)
        ? [...npcState.knownWeakSpots, evalRes.weakSpotId]
        : npcState.knownWeakSpots;

    let result: 'win' | 'lose' | null = null;
    if (nextFace >= 3) result = 'win';
    else if (nextFace <= -3) result = 'lose';
    else if (duel.round >= duel.maxRounds) {
      result = nextFace >= 0 ? 'win' : 'lose';
    }

    const nextRound = result ? duel.round : duel.round + 1;
    const nextVolley = result
      ? duel.currentVolley
      : profile.volleys[(duel.round + s.expeditionCycle) % profile.volleys.length] ??
        duel.currentVolley;

    set({
      npcs: {
        ...s.npcs,
        [duel.npcId]: {
          ...npcState,
          knownWeakSpots: nextWeakSpots,
          mood: evalRes.stamp === 'touche' ? 'stunned' : evalRes.stamp === 'bide' ? 'smug' : 'amused',
        },
      },
      roastDuel: {
        ...duel,
        round: nextRound,
        face: nextFace,
        currentVolley: nextVolley,
        crowdLine: evalRes.crowdLine,
        lastNpcReply:
          result === 'win' ? profile.winReply : result === 'lose' ? profile.loseReply : evalRes.npcReply,
        lastStamp: evalRes.stamp,
        result,
        usedCardIds: nextUsed,
        panachePending: false,
      },
    });
  },

  finishRoastDuel: () => {
    const s = get();
    const duel = s.roastDuel;
    if (!duel.active || !duel.npcId || !duel.result) {
      set({ roastDuel: createInitialRoastDuel() });
      return;
    }

    const npcId = duel.npcId;
    const profile = NPC_PROFILES[npcId];
    const outcome = duel.result === 'win' ? profile.winOutcome : profile.loseOutcome;
    const nextNpcs: Record<NpcId, NpcRuntimeState> = { ...s.npcs };
    const current = { ...nextNpcs[npcId] };

    current.lastDuelCycle = s.expeditionCycle;
    if (duel.result === 'win') {
      current.roastWins += 1;
      current.reputation = Math.min(100, current.reputation + 18);
      current.mood = 'trusting';
      current.unlockedSecret = true;
    } else {
      current.roastLosses += 1;
      current.reputation = Math.max(-100, current.reputation - 10);
      current.mood = 'smug';
    }
    if (outcome.priceModDelta !== undefined) {
      current.activePriceMod = Math.max(0.5, Math.min(1.5, 1 + outcome.priceModDelta));
    }
    nextNpcs[npcId] = current;

    // Cross-NPC weak-spot disclosures
    if (outcome.revealWeakSpots) {
      for (const r of outcome.revealWeakSpots) {
        const target = { ...nextNpcs[r.npcId] };
        if (!target.knownWeakSpots.includes(r.weakSpotId)) {
          target.knownWeakSpots = [...target.knownWeakSpots, r.weakSpotId];
        }
        nextNpcs[r.npcId] = target;
      }
    }

    const nextCards = [...s.collectedComebackIds];
    if (outcome.grantCardIds) {
      for (const cid of outcome.grantCardIds) {
        if (!nextCards.includes(cid)) nextCards.push(cid);
      }
    }

    const nextSecrets = [...s.revealedPortolanSecrets];
    const nextRevealedWorldSecrets = [...s.revealedSecretIds];
    const pinsToReveal: string[] = [];
    if (outcome.revealSecretPin) pinsToReveal.push(outcome.revealSecretPin);
    if (outcome.revealSecretPins) pinsToReveal.push(...outcome.revealSecretPins);
    for (const pin of pinsToReveal) {
      if (!nextSecrets.includes(pin)) {
        nextSecrets.push(pin);
      }
      if (getWorldSecretById(pin) && !nextRevealedWorldSecrets.includes(pin)) {
        nextRevealedWorldSecrets.push(pin);
      }
    }

    let nextConsumables = s.consumables;
    if (outcome.grantConsumableId) {
      nextConsumables = addConsumable(nextConsumables, outcome.grantConsumableId, 1);
    }
    let nextMaterials = s.forageMaterials;
    if (outcome.loseAppleOrCider) {
      if (nextConsumables.cidre_ker_ys > 0) {
        nextConsumables = { ...nextConsumables, cidre_ker_ys: nextConsumables.cidre_ker_ys - 1 };
      } else if (nextMaterials.pommes_ker_ys > 0) {
        nextMaterials = { ...nextMaterials, pommes_ker_ys: nextMaterials.pommes_ker_ys - 1 };
      }
    }

    let nextHull = s.boatHull;
    if (outcome.freeHullRepair) {
      nextHull = getMaxBoatHull(s.havreUpgrades);
    }

    // Apply Veil pressure penalty/calm from roast outcome (e.g. Gwenola/Nolwenn +10% Veil)
    if (typeof outcome.veilNotePct === 'number' && outcome.veilNotePct !== 0) {
      get().adjustVeilPressure(outcome.veilNotePct);
    }

    const latestAfterVeil = get();

    set({
      npcs: nextNpcs,
      collectedComebackIds: nextCards,
      revealedPortolanSecrets: nextSecrets,
      revealedSecretIds: nextRevealedWorldSecrets,
      consumables: nextConsumables,
      forageMaterials: nextMaterials,
      boatHull: nextHull,
      salvageBonusPct: s.salvageBonusPct + (outcome.bonusSalvagePct ?? 0),
      breakBonusPct: s.breakBonusPct + (outcome.bonusBreakPct ?? 0),
      activeRoastBuff: outcome.grantGlobalBuff ?? s.activeRoastBuff,
      lastExpeditionSummary: s.lastExpeditionSummary
        ? { ...s.lastExpeditionSummary, lastRoastNpcId: npcId, lastRoastResult: duel.result }
        : {
            cycle: s.expeditionCycle,
            shipwrecked: false,
            bossDefeated: s.bossDefeated,
            maxVeilTier: latestAfterVeil.maxVeilTierThisCycle,
            essenceBanked: 0,
            essenceLost: 0,
            materialsBankedCount: 0,
            materialsLostCount: 0,
            lastRoastNpcId: npcId,
            lastRoastResult: duel.result,
            timestamp: Date.now(),
          },
      roastDuel: createInitialRoastDuel(),
    });

    eventBus.emit('ROAST_DUEL_ENDED', { npcId, result: duel.result });

    if (duel.result === 'win') {
      const verve = get().getDerivedHeroStats?.()?.effectiveAttributes?.verve ?? 0;
      const baseEcus =
        profile.tier === 'master' ? 50 : profile.tier === 'sanctuary' ? 45 : 35;
      const verveBonus = Math.min(15, Math.floor(Math.max(0, verve) * 0.75));
      const ecusReward = baseEcus + verveBonus;
      get().addEcus?.(ecusReward, `Joute : ${profile.shortName}`);

      // Discover first undiscovered social clue for this NPC in the Codex
      const knownCodexClues = get().codex?.discoveredNpcClues?.[npcId] ?? [];
      const nextClue = profile.weakSpots.find((ws) => !knownCodexClues.includes(ws.id));
      get().recordCodexNpcClue?.(npcId, nextClue?.id);

      // Also sync cross-NPC disclosed weak spots into the Codex social journal
      if (outcome.revealWeakSpots) {
        for (const r of outcome.revealWeakSpots) {
          get().recordCodexNpcClue?.(r.npcId, r.weakSpotId);
        }
      }

      // Advance joust quests & grant Yann's Compas des Amers relic
      if (npcId === 'loic') {
        get().advanceQuestStep?.('class_barde_tisseur_ch1', 'bt_tavern_joust', 1);
      } else if (npcId === 'yann') {
        if (!get().relics.includes('compas_amers')) {
          get().grantRelic('compas_amers');
        }
        get().advanceQuestStep?.('side_compas_yann', 'cy_win_yann', 1);
        get().advanceQuestStep?.('main_act1_veille_crozon', 'step_yann_chapelle', 1);
      }
    }

    get().pushToast(
      `${duel.result === 'win' ? 'Victoire !' : 'Défaite !'} ${outcome.summary}`,
      duel.result === 'win' ? 'cyan' : 'amber'
    );
    get().saveExpedition(false);
  },

  closeRoastDuel: () => set({ roastDuel: createInitialRoastDuel() }),

  applyBanterBatchResults: (batch) =>
    set((s) => {
      const nextNpcs: Record<NpcId, NpcRuntimeState> = { ...s.npcs };
      for (const npcId of ALL_NPC_IDS) {
        const item = batch.items[npcId];
        if (!item) continue;
        nextNpcs[npcId] = {
          ...nextNpcs[npcId],
          cachedAiTaunt: item.taunt,
          cachedCrowdHint: item.crowdHint,
          cachedAiImprovisedCard: item.improvisedCard,
        };
      }
      return { npcs: nextNpcs };
    }),
});
