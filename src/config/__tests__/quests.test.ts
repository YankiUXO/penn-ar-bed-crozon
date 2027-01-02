import { describe, expect, it } from 'vitest';
import { BOUNTY_LIST } from '../bounties';
import { PLAYABLE_CLASS_IDS } from '../classes';
import {
  CODEX_BESTIARY,
  CODEX_HERBARIUM,
  CODEX_LORE,
  CODEX_NPCS,
  createInitialCodexState,
  getBestiaryEntry,
  getCodexStats,
  recordBestiarySighting,
  recordHerbDiscovery,
  recordLoreAndLinkedClue,
  recordLoreDiscovery,
  recordNpcClue,
  sanitizeCodexState,
} from '../codex';
import { getEquipmentById } from '../equipment';
import { FORAGE_MATERIAL_IDS } from '../foraging';
import { NPC_PROFILES, SLICE_NPC_IDS } from '../npcProfiles';
import {
  DEFAULT_MAIN_QUEST_ID,
  FACTIONS_CATALOG,
  FACTION_IDS,
  PLAYABLE_SLICE_RELIC_IDS,
  QUESTS_CATALOG,
  QUEST_LIST,
  adjustFactionReputation,
  advanceQuestProgress,
  completeQuestEntry,
  computeCompassBearing,
  createInitialFactionReputation,
  createInitialQuestMap,
  failQuestEntry,
  getFactionTier,
  getPinnedQuestObjective,
  getQuestByBountyId,
  getQuestsByCategory,
  getRelicQuestSource,
  getZoneLandmarkMarkers,
  pickDefaultPinnedQuestId,
  sanitizeFactionReputation,
  sanitizeQuestMap,
  startQuestEntry,
  unlockQuestEntry,
} from '../quests';
import { RELIC_LIST } from '../relics';
import { LORE_STELES, getAnchor } from '../worldContract';

describe('Quest Catalog & Data-Driven Contracts (src/config/quests.ts)', () => {
  it('defines unique quest IDs, valid step anchors, and positive RPG rewards', () => {
    const seenIds = new Set<string>();
    for (const q of QUEST_LIST) {
      expect(seenIds.has(q.id)).toBe(false);
      seenIds.add(q.id);
      expect(q.title.trim().length).toBeGreaterThan(0);
      expect(q.summary.trim().length).toBeGreaterThan(0);
      expect(q.steps.length).toBeGreaterThan(0);
      expect(q.rewards.xp).toBeGreaterThan(0);
      expect(q.rewards.ecus).toBeGreaterThanOrEqual(0);

      const seenSteps = new Set<string>();
      for (const step of q.steps) {
        expect(seenSteps.has(step.id)).toBe(false);
        seenSteps.add(step.id);
        const stepZone = step.targetZoneId ?? q.zoneId;
        if (step.targetAnchorId) {
          const anchor = getAnchor(stepZone, step.targetAnchorId);
          expect(anchor, `Missing anchor ${step.targetAnchorId} in ${stepZone}`).toBeDefined();
          expect(Number.isFinite(anchor!.x)).toBe(true);
          expect(Number.isFinite(anchor!.z)).toBe(true);
        }
      }
    }
  });

  it('guarantees 100% of quest equipmentIds exist in EQUIPMENT_CATALOG', () => {
    let checkedEquipmentRewards = 0;
    for (const q of QUEST_LIST) {
      for (const eqId of q.rewards.equipmentIds ?? []) {
        const def = getEquipmentById(eqId);
        expect(
          def,
          `Quest ${q.id} references unknown equipmentId "${eqId}" not in EQUIPMENT_CATALOG`
        ).toBeDefined();
        if (q.category === 'class' && q.classId) {
          expect(def!.classRestriction).toBe(q.classId);
        }
        checkedEquipmentRewards++;
      }
    }
    expect(checkedEquipmentRewards).toBeGreaterThanOrEqual(9);
  });

  it('includes a dedicated Chapter 1 class quest for every playable class', () => {
    const classQuests = QUEST_LIST.filter((q) => q.category === 'class');
    expect(classQuests.length).toBe(PLAYABLE_CLASS_IDS.length);

    for (const classId of PLAYABLE_CLASS_IDS) {
      const map = createInitialQuestMap(classId);
      const matching = classQuests.filter((q) => q.classId === classId);
      expect(matching.length).toBe(1);
      expect(map[matching[0].id].status).toBe('available');

      for (const other of classQuests.filter((q) => q.classId !== classId)) {
        expect(map[other.id].status).toBe('locked');
      }
    }
  });

  it('includes one Act I introduction quest per Breton faction', () => {
    expect(FACTION_IDS).toEqual(['veilleurs', 'ligue_iroise', 'abbaye', 'cercle_pierres']);
    for (const fid of FACTION_IDS) {
      expect(FACTIONS_CATALOG[fid]).toBeDefined();
      const fQuests = QUEST_LIST.filter((q) => q.category === 'faction' && q.factionId === fid);
      expect(fQuests.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('maps every bounty in src/config/bounties.ts with matching zone, coords, and relic reward', () => {
    for (const bounty of BOUNTY_LIST) {
      const quest = getQuestByBountyId(bounty.id);
      expect(quest, `Missing quest mapping for bounty ${bounty.id}`).toBeDefined();
      expect(quest!.id).toBe(bounty.id);
      expect(quest!.category).toBe('bounty');
      expect(quest!.zoneId).toBe(bounty.zoneId);
      expect(quest!.playableInSlice).toBe(bounty.playableInSlice);
      expect(quest!.rewards.relicId).toBe(bounty.rewardRelicId);
    }
  });

  it('guarantees playable Act I quest sources for all 6 Crozon/Pen-Hir relics and maps all 9 Finistère relics', () => {
    for (const relicId of PLAYABLE_SLICE_RELIC_IDS) {
      const source = getRelicQuestSource(relicId);
      expect(source, `Missing playable quest source for relic ${relicId}`).toBeDefined();
      expect(source!.playableInSlice).toBe(true);
    }
    for (const relic of RELIC_LIST) {
      expect(getRelicQuestSource(relic.id), `Missing quest source for ${relic.id}`).toBeDefined();
    }
  });
});

describe('Quest Engine Lifecycle & Faction Reputation', () => {
  it('computes all 5 faction reputation tiers and clamps deltas cleanly', () => {
    const rep = createInitialFactionReputation();
    expect(rep).toEqual({
      veilleurs: 0,
      ligue_iroise: 0,
      abbaye: 0,
      cercle_pierres: 0,
    });
    expect(getFactionTier(-100)).toBe('hostile');
    expect(getFactionTier(-50)).toBe('hostile');
    expect(getFactionTier(-49)).toBe('mefiante');
    expect(getFactionTier(-15)).toBe('mefiante');
    expect(getFactionTier(-14)).toBe('neutre');
    expect(getFactionTier(0)).toBe('neutre');
    expect(getFactionTier(24)).toBe('neutre');
    expect(getFactionTier(25)).toBe('alliee');
    expect(getFactionTier(64)).toBe('alliee');
    expect(getFactionTier(65)).toBe('reveree');
    expect(getFactionTier(100)).toBe('reveree');

    const adjusted = adjustFactionReputation(rep, {
      veilleurs: 140,
      abbaye: -130,
      ligue_iroise: 30,
    });
    expect(adjusted.veilleurs).toBe(100);
    expect(adjusted.abbaye).toBe(-100);
    expect(adjusted.ligue_iroise).toBe(30);
    expect(adjusted.cercle_pierres).toBe(0);
    expect(rep.veilleurs).toBe(0); // original remains immutable

    expect(sanitizeFactionReputation({ veilleurs: 250, abbaye: 'bad' })).toEqual({
      veilleurs: 100,
      ligue_iroise: 0,
      abbaye: 0,
      cercle_pierres: 0,
    });
  });

  it('handles full lifecycle locked -> available -> active -> completed and prerequisite unlocks', () => {
    let quests = createInitialQuestMap('garde-menhir', 1000);
    expect(quests[DEFAULT_MAIN_QUEST_ID].status).toBe('active');
    expect(quests.side_veilleurs_celebration.status).toBe('locked');
    expect(quests.bounty_pen_hir.status).toBe('available');
    expect(quests.bounty_yeun_elez.status).toBe('locked');
    expect(quests.quest_brasparts.status).toBe('locked');

    // Locked quest cannot be started directly
    const unchanged = startQuestEntry(quests, 'side_veilleurs_celebration', 1100);
    expect(unchanged).toBe(quests);
    expect(unchanged.side_veilleurs_celebration.status).toBe('locked');

    // Explicit unlock -> start -> complete
    let unlocked = unlockQuestEntry(quests, 'side_veilleurs_celebration');
    expect(unlocked.side_veilleurs_celebration.status).toBe('available');
    unlocked = startQuestEntry(unlocked, 'side_veilleurs_celebration', 1200);
    expect(unlocked.side_veilleurs_celebration.status).toBe('active');
    expect(unlocked.side_veilleurs_celebration.startedAt).toBe(1200);
    unlocked = advanceQuestProgress(unlocked, 'side_veilleurs_celebration', 'vc_visit_tavern', 1, 1300);
    expect(unlocked.side_veilleurs_celebration.status).toBe('completed');
    expect(unlocked.side_veilleurs_celebration.completedAt).toBe(1300);

    // Completing main quest unlocks side_veilleurs_celebration automatically
    quests = completeQuestEntry(quests, DEFAULT_MAIN_QUEST_ID, 2000);
    expect(quests[DEFAULT_MAIN_QUEST_ID].status).toBe('completed');
    expect(quests.side_veilleurs_celebration.status).toBe('available');

    // Completing all 3 seal bounties unlocks quest_brasparts
    quests = startQuestEntry(quests, 'bounty_pen_hir', 2100);
    quests = completeQuestEntry(quests, 'bounty_pen_hir', 2200);
    expect(quests.bounty_yeun_elez.status).toBe('available');
    expect(quests.bounty_roch_ruz.status).toBe('available');
    expect(quests.quest_brasparts.status).toBe('locked');

    quests = completeQuestEntry(quests, 'bounty_yeun_elez', 2300);
    expect(quests.quest_brasparts.status).toBe('locked');
    quests = completeQuestEntry(quests, 'bounty_roch_ruz', 2400);
    expect(quests.quest_brasparts.status).toBe('available');
  });

  it('tracks multi-step counted objectives and auto-completes on final step', () => {
    let quests = createInitialQuestMap('passeur-ecume');
    quests = startQuestEntry(quests, 'side_verger_katell', 500);
    expect(quests.side_verger_katell.status).toBe('active');
    expect(quests.side_verger_katell.currentStepIndex).toBe(0);

    // Step 0 needs 4 apples
    quests = advanceQuestProgress(quests, 'side_verger_katell', 'vk_pick_apples', 2, 510);
    expect(quests.side_verger_katell.stepProgress.vk_pick_apples).toBe(2);
    expect(quests.side_verger_katell.currentStepIndex).toBe(0);
    expect(quests.side_verger_katell.status).toBe('active');

    // Overshoot clamps to targetCount (4) and advances to step 1
    quests = advanceQuestProgress(quests, 'side_verger_katell', 'vk_pick_apples', 5, 520);
    expect(quests.side_verger_katell.stepProgress.vk_pick_apples).toBe(4);
    expect(quests.side_verger_katell.currentStepIndex).toBe(1);

    // Step 1 (no explicit stepId => uses currentStepIndex) needs 2 heather
    quests = advanceQuestProgress(quests, 'side_verger_katell', undefined, 2, 530);
    expect(quests.side_verger_katell.stepProgress.vk_pick_heather).toBe(2);
    expect(quests.side_verger_katell.currentStepIndex).toBe(2);

    // Final step triggers auto-completion
    quests = advanceQuestProgress(quests, 'side_verger_katell', 'vk_deliver_katell', 1, 540);
    expect(quests.side_verger_katell.status).toBe('completed');
    expect(quests.side_verger_katell.completedAt).toBe(540);
    expect(QUESTS_CATALOG.side_verger_katell.rewards.ecus).toBeGreaterThan(0);
  });

  it('supports failing active quests and prevents failing completed ones', () => {
    let quests = createInitialQuestMap('barde-tisseur');
    quests = startQuestEntry(quests, 'side_cale_corentin', 100);
    quests = failQuestEntry(quests, 'side_cale_corentin', 200);
    expect(quests.side_cale_corentin.status).toBe('failed');
    expect(quests.side_cale_corentin.failedAt).toBe(200);

    // Cannot advance or restart failed quest
    expect(advanceQuestProgress(quests, 'side_cale_corentin', 'cc_salvage_rade', 1)).toBe(quests);
    expect(startQuestEntry(quests, 'side_cale_corentin')).toBe(quests);

    // Cannot fail an already completed quest
    quests = completeQuestEntry(quests, 'side_autel_sainte_marine', 300);
    expect(failQuestEntry(quests, 'side_autel_sainte_marine', 400)).toBe(quests);
    expect(quests.side_autel_sainte_marine.status).toBe('completed');
  });

  it('filters and sorts quests by category and sanitizes corrupted saves', () => {
    let quests = createInitialQuestMap('ombrier-yeun');
    quests = startQuestEntry(quests, 'side_tumulus_landes');
    quests = completeQuestEntry(quests, 'side_compas_yann');
    quests = failQuestEntry(quests, 'side_verger_katell');

    const sideAll = getQuestsByCategory(quests, 'side');
    expect(sideAll[0].runtime.status).toBe('active');
    expect(sideAll[0].def.id).toBe('side_tumulus_landes');
    const statuses = sideAll.map((q) => q.runtime.status);
    expect(statuses.indexOf('active')).toBeLessThan(statuses.indexOf('available'));
    expect(statuses.indexOf('available')).toBeLessThan(statuses.indexOf('completed'));
    expect(statuses.indexOf('completed')).toBeLessThan(statuses.indexOf('failed'));
    expect(statuses.indexOf('failed')).toBeLessThan(statuses.indexOf('locked'));

    const sideUnlocked = getQuestsByCategory(quests, 'side', { includeLocked: false });
    expect(sideUnlocked.every((q) => q.runtime.status !== 'locked')).toBe(true);

    const sanitized = sanitizeQuestMap(
      {
        side_verger_katell: {
          status: 'active',
          currentStepIndex: 99,
          stepProgress: { vk_pick_apples: 999, vk_pick_heather: -5 },
        },
        main_act1_veille_crozon: {
          status: 'invalid_status',
        },
      },
      'ombrier-yeun'
    );
    expect(sanitized.side_verger_katell.status).toBe('active');
    expect(sanitized.side_verger_katell.stepProgress.vk_pick_apples).toBe(4);
    expect(sanitized.side_verger_katell.stepProgress.vk_pick_heather).toBe(0);
    expect(sanitized.main_act1_veille_crozon.status).toBe('active');
  });
});

describe('Pinned Objective Tracking & Diegetic Compass', () => {
  it('resolves in-zone and cross-zone pinned quest objectives dynamically across steps', () => {
    let quests = createInitialQuestMap('passeur-ecume');
    expect(pickDefaultPinnedQuestId(quests)).toBe(DEFAULT_MAIN_QUEST_ID);
    expect(getPinnedQuestObjective(quests, null, 'crozon_rade')).toBeNull();

    // Step 0 of main quest points to Katell in crozon_rade
    const step0Marker = getPinnedQuestObjective(quests, DEFAULT_MAIN_QUEST_ID, 'crozon_rade');
    expect(step0Marker).not.toBeNull();
    expect(step0Marker!.zoneId).toBe('crozon_rade');
    expect(step0Marker!.anchorId).toBe('npc_katell');
    expect(step0Marker!.inCurrentZone).toBe(true);

    // Advance through steps 0..4 so current step is step_pen_hir_sceau (in pen_hir)
    quests = advanceQuestProgress(quests, DEFAULT_MAIN_QUEST_ID, 'step_havre_accueil', 1);
    quests = advanceQuestProgress(quests, DEFAULT_MAIN_QUEST_ID, 'step_yann_chapelle', 1);
    quests = advanceQuestProgress(quests, DEFAULT_MAIN_QUEST_ID, 'step_steles_dolmen', 2);
    quests = advanceQuestProgress(quests, DEFAULT_MAIN_QUEST_ID, 'step_rituel_menhir', 1);
    quests = advanceQuestProgress(quests, DEFAULT_MAIN_QUEST_ID, 'step_sonneur_englouti', 1);

    // While player is still in crozon_rade, marker points to sea_lane_pen_hir exit
    const crossZoneMarker = getPinnedQuestObjective(quests, DEFAULT_MAIN_QUEST_ID, 'crozon_rade');
    expect(crossZoneMarker).not.toBeNull();
    expect(crossZoneMarker!.zoneId).toBe('crozon_rade');
    expect(crossZoneMarker!.anchorId).toBe('sea_lane_pen_hir');
    expect(crossZoneMarker!.kind).toBe('pier');
    expect(crossZoneMarker!.inCurrentZone).toBe(false);
    expect(crossZoneMarker!.destinationZoneId).toBe('pen_hir');

    // Once player enters pen_hir, marker points straight to pen_hir_seal
    const penHirMarker = getPinnedQuestObjective(quests, DEFAULT_MAIN_QUEST_ID, 'pen_hir');
    expect(penHirMarker).not.toBeNull();
    expect(penHirMarker!.zoneId).toBe('pen_hir');
    expect(penHirMarker!.anchorId).toBe('pen_hir_seal');
    expect(penHirMarker!.inCurrentZone).toBe(true);

    // Completing quest makes pinned objective null
    quests = advanceQuestProgress(quests, DEFAULT_MAIN_QUEST_ID, 'step_pen_hir_sceau', 1);
    expect(getPinnedQuestObjective(quests, DEFAULT_MAIN_QUEST_ID, 'pen_hir')).toBeNull();
  });

  it('computes accurate 8-wind French compass bearings and distances in XZ space', () => {
    // North = -Z (0°), East = +X (90°), South = +Z (180°), West = -X (270°)
    const north = computeCompassBearing(50, 50, 50, 30);
    expect(north.cardinal).toBe('N');
    expect(north.angleDeg).toBeCloseTo(0, 4);
    expect(north.distance).toBeCloseTo(20, 4);
    expect(north.arrived).toBe(false);

    const east = computeCompassBearing(50, 50, 75, 50);
    expect(east.cardinal).toBe('E');
    expect(east.angleDeg).toBeCloseTo(90, 4);
    expect(east.distance).toBeCloseTo(25, 4);

    const south = computeCompassBearing(50, 50, 50, 80);
    expect(south.cardinal).toBe('S');
    expect(south.angleDeg).toBeCloseTo(180, 4);

    const west = computeCompassBearing(50, 50, 20, 50);
    expect(west.cardinal).toBe('O');
    expect(west.angleDeg).toBeCloseTo(270, 4);

    const ne = computeCompassBearing(0, 0, 10, -10);
    expect(ne.cardinal).toBe('NE');
    expect(ne.angleDeg).toBeCloseTo(45, 4);

    const sw = computeCompassBearing(0, 0, -10, 10);
    expect(sw.cardinal).toBe('SO');
    expect(sw.angleDeg).toBeCloseTo(225, 4);

    const nw = computeCompassBearing(0, 0, -10, -10);
    expect(nw.cardinal).toBe('NO');
    expect(nw.angleDeg).toBeCloseTo(315, 4);

    const sameSpot = computeCompassBearing(40, 40, 40, 40);
    expect(sameSpot.arrived).toBe(true);
    expect(sameSpot.distance).toBe(0);
    expect(sameSpot.angleDeg).toBe(0);
  });

  it('provides landmark markers for piers, inns, and lighthouses on Crozon and Pen-Hir', () => {
    const crozonMarkers = getZoneLandmarkMarkers('crozon_rade');
    expect(crozonMarkers.some((m) => m.kind === 'inn')).toBe(true);
    expect(crozonMarkers.some((m) => m.kind === 'pier')).toBe(true);
    expect(crozonMarkers.some((m) => m.kind === 'lighthouse')).toBe(true);

    const penHirMarkers = getZoneLandmarkMarkers('pen_hir');
    expect(penHirMarkers.some((m) => m.kind === 'pier')).toBe(true);
    expect(penHirMarkers.some((m) => m.kind === 'lighthouse')).toBe(true);
  });
});

describe('Codex Catalogs & Discovery Engine (src/config/codex.ts)', () => {
  it('populates complete Bestiary, Herbarium, Lore, and 11-NPC Social Journal catalogs', () => {
    // Bestiary covers core Crozon/Pen-Hir archetypes + sea & seal guardians
    for (const reqId of [
      'garde_cairn',
      'hurleur_voile',
      'lame_brume',
      'boss_sonneur_ys',
      'gardien_bouee_ys',
      'sentinelle_pen_hir',
    ]) {
      const entry = getBestiaryEntry(reqId);
      expect(entry, `Missing bestiary entry ${reqId}`).toBeDefined();
      expect(entry!.weakDomains.length).toBeGreaterThan(0);
      expect(entry!.resistDomains.length).toBeGreaterThan(0);
      expect(entry!.breakTip.length).toBeGreaterThan(10);
      expect(entry!.parryTip.length).toBeGreaterThan(10);
      expect(entry!.drops.length).toBeGreaterThan(0);
      // No domain should be simultaneously weak and resistant
      for (const wd of entry!.weakDomains) {
        expect(entry!.resistDomains.includes(wd)).toBe(false);
      }
    }

    // Herbarium covers every forage material + essence + consumables
    const herbIds = new Set(CODEX_HERBARIUM.map((h) => h.id));
    for (const matId of FORAGE_MATERIAL_IDS) {
      expect(herbIds.has(matId)).toBe(true);
    }
    expect(herbIds.has('essence_ys')).toBe(true);
    expect(herbIds.has('cidre_ker_ys')).toBe(true);
    expect(herbIds.has('baume_tourbe')).toBe(true);
    expect(herbIds.has('huile_lanterne')).toBe(true);
    expect(herbIds.has('sel_iroise_consacre')).toBe(true);

    // Lore covers all 8 worldContract steles + places + 4 factions
    const loreIds = new Set(CODEX_LORE.map((l) => l.id));
    for (const stele of LORE_STELES) {
      expect(loreIds.has(stele.id)).toBe(true);
    }
    for (const fid of FACTION_IDS) {
      expect(loreIds.has(`faction_${fid}`)).toBe(true);
    }
    expect(CODEX_LORE.filter((l) => l.kind === 'place').length).toBeGreaterThanOrEqual(5);

    // Social Journal covers all 11 slice NPCs with matching weakAngles & socialClues
    expect(CODEX_NPCS.length).toBe(11);
    for (const npcId of SLICE_NPC_IDS) {
      const entry = CODEX_NPCS.find((n) => n.id === npcId);
      expect(entry).toBeDefined();
      expect(entry!.weakAngles).toEqual(NPC_PROFILES[npcId].preferredAngles);
      expect(entry!.socialClues.map((c) => c.id)).toEqual(
        NPC_PROFILES[npcId].weakSpots.map((w) => w.id)
      );
    }
  });

  it('auto-discovers entries, deduplicates repeats, counts defeats, and computes completion stats', () => {
    let codex = createInitialCodexState();
    const initialStats = getCodexStats(codex);
    expect(initialStats.overall.discovered).toBe(0);
    expect(initialStats.overall.percent).toBe(0);
    expect(initialStats.totalDefeated).toBe(0);

    // Bestiary sighting + defeat count + deduplication
    codex = recordBestiarySighting(codex, 'garde_cairn', 0);
    expect(codex.discoveredBestiaryIds).toEqual(['garde_cairn']);
    expect(codex.defeatedCounts.garde_cairn).toBeUndefined();

    const sameRef = recordBestiarySighting(codex, 'garde_cairn', 0);
    expect(sameRef).toBe(codex);

    codex = recordBestiarySighting(codex, 'garde_cairn', 2);
    codex = recordBestiarySighting(codex, 'garde_cairn', 1);
    expect(codex.discoveredBestiaryIds).toEqual(['garde_cairn']);
    expect(codex.defeatedCounts.garde_cairn).toBe(3);

    // Unknown enemy is safely ignored
    expect(recordBestiarySighting(codex, 'unknown_monster', 1)).toBe(codex);

    // Herbarium discovery + deduplication
    codex = recordHerbDiscovery(codex, 'bruyere_crozon');
    expect(recordHerbDiscovery(codex, 'bruyere_crozon')).toBe(codex);
    expect(recordHerbDiscovery(codex, 'not_a_herb')).toBe(codex);
    expect(codex.discoveredHerbIds).toEqual(['bruyere_crozon']);

    // Lore stele + linked NPC weak spot discovery
    codex = recordLoreAndLinkedClue(codex, 'stele_chapel_bell');
    expect(codex.discoveredLoreIds).toContain('stele_chapel_bell');
    expect(codex.discoveredNpcIds).toContain('yann');
    expect(codex.discoveredNpcClues.yann).toEqual(['tanguy_peur_large']);

    // Deduplicated NPC clue & invalid clue ignored
    expect(recordNpcClue(codex, 'yann', 'tanguy_peur_large')).toBe(codex);
    expect(recordNpcClue(codex, 'yann', 'fake_clue')).toBe(codex);
    expect(recordNpcClue(codex, 'unknown_npc', 'any')).toBe(codex);

    // Meeting an NPC without a clue registers them in discoveredNpcIds
    codex = recordNpcClue(codex, 'katell');
    expect(codex.discoveredNpcIds).toEqual(['yann', 'katell']);
    expect(codex.discoveredNpcClues.katell).toBeUndefined();

    // Completing 100% of every section yields 100% overall stats
    let full = createInitialCodexState();
    for (const b of CODEX_BESTIARY) full = recordBestiarySighting(full, b.id, 1);
    for (const h of CODEX_HERBARIUM) full = recordHerbDiscovery(full, h.id);
    for (const l of CODEX_LORE) full = recordLoreDiscovery(full, l.id);
    for (const n of CODEX_NPCS) {
      for (const c of n.socialClues) {
        full = recordNpcClue(full, n.id, c.id);
      }
    }
    const fullStats = getCodexStats(full);
    expect(fullStats.bestiary.percent).toBe(100);
    expect(fullStats.herbarium.percent).toBe(100);
    expect(fullStats.lore.percent).toBe(100);
    expect(fullStats.npcs.percent).toBe(100);
    expect(fullStats.npcClues.percent).toBe(100);
    expect(fullStats.overall.percent).toBe(100);
    expect(fullStats.totalDefeated).toBe(CODEX_BESTIARY.length);
  });

  it('sanitizes persisted codex payloads by stripping unknown IDs and deduplicating', () => {
    const clean = sanitizeCodexState({
      discoveredBestiaryIds: ['garde_cairn', 'garde_cairn', 'bogus_id'],
      defeatedCounts: { boss_sonneur_ys: 2, bogus_id: 99, garde_cairn: -4 },
      discoveredHerbIds: ['sel_iroise', 'sel_iroise', 'unknown'],
      discoveredLoreIds: ['stele_ker_ys_quay', 'missing'],
      discoveredNpcIds: ['rozenn', 'ghost'],
      discoveredNpcClues: {
        erwan: ['enclume_fendue', 'enclume_fendue', 'bad_clue'],
      },
    });

    expect(clean.discoveredBestiaryIds).toEqual(['garde_cairn', 'boss_sonneur_ys']);
    expect(clean.defeatedCounts).toEqual({ boss_sonneur_ys: 2 });
    expect(clean.discoveredHerbIds).toEqual(['sel_iroise']);
    expect(clean.discoveredLoreIds).toEqual(['stele_ker_ys_quay']);
    expect(clean.discoveredNpcIds).toEqual(['rozenn', 'erwan']);
    expect(clean.discoveredNpcClues).toEqual({ erwan: ['enclume_fendue'] });
  });
});
