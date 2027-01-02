import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getCodexStats } from '../../config/codex';
import {
  computeEquipmentBonuses,
  getRelicAccessoryId,
} from '../../config/equipment';
import { getWeaponUpgradeStats } from '../../config/forging';
import {
  LEVEL_XP_THRESHOLDS,
  getRespecCostEcus,
} from '../../config/progression';
import { computeCompassBearing } from '../../config/quests';
import type { RelicId } from '../../config/relics';
import {
  computeBasicAttackRaw,
  computeScaledDamageToEnemy,
} from '../../engine/battle/battleMath';
import {
  attachPhase2BattleSync,
  buildEnrichedHeroCombatSnapshot,
  useGameStore,
} from '../gameStore';
import { BATTLE_ECUS_REWARD_BY_TIER } from '../phase2BattleSync';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
}

const CROZON_PEN_HIR_RELICS: readonly RelicId[] = [
  'torc_tumulus',
  'eclat_menhir',
  'goutte_annwn',
  'medaillon_sainte_marine',
  'compas_amers',
  'ecaille_pen_hir',
];

describe('Phase 2 End-to-End Integration — Leveling, Economy, Shipwreck, Quests, Codex & Battle Sync', () => {
  let mockStorage: MemoryStorage;
  const originalLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    mockStorage = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true,
    });
    useGameStore.getState().resetSlice();
  });

  afterEach(() => {
    mockStorage.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  it('DoD 1: levels up to 10+, allocates all 5 attributes, unlocks talents across 3 branches, enriches CombatSnapshot, and respecs at inn for Écus', () => {
    useGameStore.getState().startNewExpedition('garde-menhir');
    const lv1Snap = buildEnrichedHeroCombatSnapshot(useGameStore.getState());
    expect(lv1Snap.level).toBe(1);

    // Grant XP straight to Level 11 (+20 stat points, +10 talent points)
    const xpRes = useGameStore.getState().grantXp(LEVEL_XP_THRESHOLDS[10], 'Campagne Acte I');
    expect(xpRes.leveledUp).toBe(true);
    expect(xpRes.nextLevel).toBe(11);
    expect(xpRes.statPointsGained).toBe(20);
    expect(xpRes.talentPointsGained).toBe(10);

    // Allocate across all 5 attributes (total 12 spent, 8 remaining)
    expect(useGameStore.getState().allocateAttribute('vigueur', 3)).toBe(true);
    expect(useGameStore.getState().allocateAttribute('trempe', 4)).toBe(true);
    expect(useGameStore.getState().allocateAttribute('vivacite', 2)).toBe(true);
    expect(useGameStore.getState().allocateAttribute('arcane', 2)).toBe(true);
    expect(useGameStore.getState().allocateAttribute('verve', 1)).toBe(true);
    expect(useGameStore.getState().statPoints).toBe(8);

    // Unlock talents across all 3 branches of Garde-Menhir (Bastion, Tellurique, Ogham)
    // Bastion: root (1) + posture (1) + Palier 10 active skill (2) = 4 pts
    expect(useGameStore.getState().unlockTalent('gm_bas_assise').canUnlock).toBe(true);
    expect(useGameStore.getState().unlockTalent('gm_bas_rempart').canUnlock).toBe(true);
    expect(useGameStore.getState().unlockTalent('gm_bas_riposte_k10').canUnlock).toBe(true);
    // Tellurique: root (1) + posture (1) = 2 pts
    expect(useGameStore.getState().unlockTalent('gm_tel_poids').canUnlock).toBe(true);
    expect(useGameStore.getState().unlockTalent('gm_tel_masse').canUnlock).toBe(true);
    // Ogham: root (1) + posture (1) = 2 pts
    expect(useGameStore.getState().unlockTalent('gm_ogh_gravure').canUnlock).toBe(true);
    expect(useGameStore.getState().unlockTalent('gm_ogh_veille').canUnlock).toBe(true);

    // Total spent talent points = 4 + 2 + 2 = 8 -> 2 remaining
    expect(useGameStore.getState().talentPoints).toBe(2);

    const derived = useGameStore.getState().getDerivedHeroStats();
    const enrichedSnap = buildEnrichedHeroCombatSnapshot(useGameStore.getState());
    expect(enrichedSnap.level).toBe(11);
    expect(enrichedSnap.maxHp).toBe(derived.maxHp);
    expect(enrichedSnap.maxHp).toBeGreaterThan(lv1Snap.maxHp);
    expect(enrichedSnap.attributes).toEqual(derived.effectiveAttributes);
    expect(enrichedSnap.passiveIds).toContain('gm_parry_shield_boost');
    expect(enrichedSnap.passiveIds).toContain('gm_posture_masse_fissure');
    expect(enrichedSnap.passiveIds).toContain('gm_posture_veille_ap_charge');
    expect(enrichedSnap.domainAffinities?.granit).toBeGreaterThan(
      lv1Snap.domainAffinities?.granit ?? 1
    );
    expect(derived.unlockedActiveSkills).toContain('rempart_indomptable');

    // Respec at inn costs Écus and refunds exact spent stat & talent points
    const respecCost = getRespecCostEcus(11);
    useGameStore.setState({ ecus: respecCost - 1 });
    const failedRespec = useGameStore.getState().respecBuildAtInn();
    expect(failedRespec.ok).toBe(false);
    expect(failedRespec.reason).toBe('insufficient_ecus');

    useGameStore.setState({ ecus: respecCost + 100 });
    const okRespec = useGameStore.getState().respecBuildAtInn();
    expect(okRespec.ok).toBe(true);
    expect(okRespec.costEcus).toBe(respecCost);
    expect(okRespec.refundedStatPoints).toBe(12);
    expect(okRespec.refundedTalentPoints).toBe(8);

    const afterRespec = useGameStore.getState();
    expect(afterRespec.ecus).toBe(100);
    expect(afterRespec.statPoints).toBe(20);
    expect(afterRespec.talentPoints).toBe(10);
    expect(afterRespec.unlockedTalents).toEqual([]);
    expect(afterRespec.allocatedAttributes).toEqual({
      vigueur: 0,
      trempe: 0,
      vivacite: 0,
      arcane: 0,
      verve: 0,
    });
    expect(afterRespec.maxHp).toBeLessThan(derived.maxHp);
  });

  it('DoD 2: completes the full Crozon economic loop (Écus -> inn rest -> Breton meal -> buy & equip gear -> forge +1..+5 -> engrave rune -> CombatSnapshot)', () => {
    useGameStore.getState().startNewExpedition('garde-menhir');

    // Give resources for the full crafting & forge +5 loop
    useGameStore.getState().addEcus(3000, 'Contrats de Crozon');
    useGameStore.setState({
      hp: 40,
      veilPressure: 55,
      essenceYs: 40,
      forageMaterials: {
        pommes_ker_ys: 20,
        bruyere_crozon: 20,
        sel_iroise: 20,
        tourbe_noire: 20,
      },
    });

    const baselineSnap = buildEnrichedHeroCombatSnapshot(useGameStore.getState());

    // 1. Rest at inn -> heals HP, lowers Veil, advances world clock
    expect(useGameStore.getState().restAtInn('veillee_aube')).toBe(true);
    expect(useGameStore.getState().hp).toBe(useGameStore.getState().maxHp);
    expect(useGameStore.getState().veilPressure).toBeLessThan(55);

    // 2. Buy a Breton meal, then cook another with forage materials -> reflected in derived stats
    expect(useGameStore.getState().orderOrCookMeal('galette_complete_ker_ys', 'buy')).toBe(true);
    expect(useGameStore.getState().activeMealBuff?.mealId).toBe('galette_complete_ker_ys');
    expect(useGameStore.getState().orderOrCookMeal('kig_ha_farz_foyer', 'cook')).toBe(true);
    expect(useGameStore.getState().activeMealBuff?.mealId).toBe('kig_ha_farz_foyer');
    const withMealDerived = useGameStore.getState().getDerivedHeroStats();
    expect(withMealDerived.maxHp).toBeGreaterThan(baselineSnap.maxHp);

    // 3. Buy weapon (minLevel 3) & armor (minLevel 6) from Erwan, verify level gate, then level up & equip
    expect(
      useGameStore.getState().buyMerchantEquipment('erwan', 'wpn_gm_masse_alignements')
    ).toBe(true);
    expect(
      useGameStore.getState().buyMerchantEquipment('erwan', 'arm_broigne_granit')
    ).toBe(true);
    expect(useGameStore.getState().equipItem('arm_broigne_granit', 'armor')).toBe(false);
    useGameStore.getState().grantXp(LEVEL_XP_THRESHOLDS[5], 'Préparation Forge');
    expect(useGameStore.getState().level).toBe(6);
    expect(useGameStore.getState().equipItem('wpn_gm_masse_alignements', 'weapon')).toBe(true);
    expect(useGameStore.getState().equipItem('arm_broigne_granit', 'armor')).toBe(true);
    expect(useGameStore.getState().equippedGear.weapon).toBe('wpn_gm_masse_alignements');
    expect(useGameStore.getState().equippedGear.armor).toBe('arm_broigne_granit');

    // 4. Forge weapon from +0 -> +5 and armor +0 -> +2
    for (let step = 1; step <= 5; step++) {
      expect(useGameStore.getState().forgeEquippedGear('weapon')).toBe(true);
      expect(useGameStore.getState().gearForgeLevels['wpn_gm_masse_alignements']).toBe(step);
    }
    expect(useGameStore.getState().weaponUpgradeTier).toBe(3);

    expect(useGameStore.getState().forgeEquippedGear('armor')).toBe(true);
    expect(useGameStore.getState().forgeEquippedGear('armor')).toBe(true);
    expect(useGameStore.getState().gearForgeLevels['arm_broigne_granit']).toBe(2);

    // 5. Engrave Granit domain rune on the equipped weapon
    expect(useGameStore.getState().engraveWeaponRune('granit', 'erwan')).toBe(true);
    expect(useGameStore.getState().weaponRunes['wpn_gm_masse_alignements']).toBe('granit');

    // 6. Enriched combat snapshot reflects weapon, forge +5, armor, meal, and rune without double-counting legacy weaponUpgradeTier
    const state = useGameStore.getState();
    const derived = state.getDerivedHeroStats();
    const enrichedSnap = buildEnrichedHeroCombatSnapshot(state);
    const legacyTier3 = getWeaponUpgradeStats(3);
    const rawEquipBonuses = computeEquipmentBonuses(
      state.equippedGear,
      state.gearForgeLevels,
      state.weaponRunes,
      state.relics
    );

    expect(enrichedSnap.maxHp).toBe(derived.maxHp);
    expect(enrichedSnap.domainAffinities?.granit).toBeGreaterThan(
      (baselineSnap.domainAffinities?.granit ?? 1) + 0.15
    );
    expect(enrichedSnap.passiveIds).toEqual(
      expect.arrayContaining(rawEquipBonuses.passiveIds)
    );
    // Combined weaponAtkBonus + equipmentBonuses.atkBonus must equal derived.equipmentBonuses.atkBonus (zero double-counting!)
    expect(
      enrichedSnap.weaponAtkBonus + (enrichedSnap.equipmentBonuses?.atkBonus ?? 0)
    ).toBe(Math.max(legacyTier3.atkBonus, derived.equipmentBonuses.atkBonus ?? 0));

    // Confirm real battleMath damage grows dramatically compared to baseline Lv 1 hero
    const enemy = {
      hp: 300,
      maxHp: 300,
      breakGauge: 0,
      maxBreak: 120,
      broken: false,
      markedByVeil: false,
      armorKind: null,
      armorActive: false,
      shieldHp: 0,
    };
    const baseRaw = computeBasicAttackRaw(baselineSnap, true, true);
    const builtRaw = computeBasicAttackRaw(enrichedSnap, true, true);
    const baseDmg = computeScaledDamageToEnemy(baselineSnap, enemy, baseRaw.rawDamage, true);
    const builtDmg = computeScaledDamageToEnemy(enrichedSnap, enemy, builtRaw.rawDamage, true);
    expect(builtDmg.finalDamage).toBeGreaterThan(baseDmg.finalDamage * 2);
  });

  it('DoD 3: hybrid land/sea soft shipwreck loses unbanked sea cargo while preserving 100% Écus, gear, forge, runes, relics, level/talents & quests', () => {
    useGameStore.getState().startNewExpedition('passeur-ecume');
    useGameStore.getState().grantXp(LEVEL_XP_THRESHOLDS[5], 'Navigation Iroise');
    useGameStore.getState().allocateAttribute('vivacite', 4);
    useGameStore.getState().unlockTalent('pe_cap_cale');
    useGameStore.getState().addEcus(800, 'Prises');
    useGameStore.setState({
      essenceYs: 20,
      forageMaterials: {
        pommes_ker_ys: 10,
        bruyere_crozon: 10,
        sel_iroise: 10,
        tourbe_noire: 10,
      },
    });
    useGameStore.getState().buyMerchantEquipment('erwan', 'wpn_pe_lame_suroit');
    useGameStore.getState().equipItem('wpn_pe_lame_suroit', 'weapon');
    useGameStore.getState().forgeEquippedGear('weapon');
    useGameStore.getState().engraveWeaponRune('ecume', 'gwenola');
    useGameStore.getState().grantRelic('compas_amers');
    useGameStore.getState().startQuest('side_verger_katell');

    // Fill unbanked sea cargo hold
    useGameStore.getState().addToUnbankedHold({
      essenceYs: 4,
      materials: { sel_iroise: 2 },
    });

    const before = useGameStore.getState();
    const ecusBefore = before.ecus;
    const ownedBefore = [...before.ownedEquipmentIds];
    const equippedBefore = { ...before.equippedGear };
    const forgeBefore = { ...before.gearForgeLevels };
    const runesBefore = { ...before.weaponRunes };
    const relicsBefore = [...before.relics];
    const talentsBefore = [...before.unlockedTalents];
    const xpBefore = before.xp;
    const levelBefore = before.level;

    const summary = useGameStore.getState().triggerSoftShipwreck();
    expect(summary.shipwrecked).toBe(true);
    expect(summary.essenceLost).toBe(2); // 50% of 4 unbanked essence lost

    const after = useGameStore.getState();
    expect(after.unbankedHold.essenceYs).toBe(0);
    expect(after.ecus).toBe(ecusBefore);
    expect(after.ownedEquipmentIds).toEqual(ownedBefore);
    expect(after.equippedGear).toEqual(equippedBefore);
    expect(after.gearForgeLevels).toEqual(forgeBefore);
    expect(after.weaponRunes).toEqual(runesBefore);
    expect(after.relics).toEqual(relicsBefore);
    expect(after.xp).toBe(xpBefore);
    expect(after.level).toBe(levelBefore);
    expect(after.unlockedTalents).toEqual(talentsBefore);
    expect(after.quests['side_verger_katell']?.status).toBe('active');
  });

  it('DoD 4: grants & equips all 6 Crozon/Pen-Hir relics, runs quest lifecycle + compass pin, and syncs Codex + Écus + meal tick via phase2BattleSync', () => {
    useGameStore.getState().startNewExpedition('barde-tisseur');

    // 1. Grant all 6 Crozon/Pen-Hir relics and verify they are equippable as accessories
    for (const relicId of CROZON_PEN_HIR_RELICS) {
      useGameStore.getState().grantRelic(relicId);
      expect(useGameStore.getState().relics).toContain(relicId);
      expect(useGameStore.getState().ownedEquipmentIds).toContain(
        getRelicAccessoryId(relicId)
      );
    }
    expect(
      useGameStore
        .getState()
        .equipItem(getRelicAccessoryId('medaillon_sainte_marine'), 'accessory1')
    ).toBe(true);
    expect(
      useGameStore
        .getState()
        .equipItem(getRelicAccessoryId('ecaille_pen_hir'), 'accessory2')
    ).toBe(true);
    expect(useGameStore.getState().equippedGear.accessory1).toBe(
      getRelicAccessoryId('medaillon_sainte_marine')
    );
    expect(useGameStore.getState().equippedGear.accessory2).toBe(
      getRelicAccessoryId('ecaille_pen_hir')
    );

    // 2. Complete quest lifecycle + rewards (XP, Écus, reputation, item/equipment) + compass pin
    expect(useGameStore.getState().startQuest('side_verger_katell')).toBe(true);
    useGameStore.getState().pinQuest('side_verger_katell');
    const pinnedObj = useGameStore.getState().getPinnedObjective();
    expect(pinnedObj).not.toBeNull();
    expect(pinnedObj?.questId).toBe('side_verger_katell');
    const bearing = computeCompassBearing(32, 126, pinnedObj!.x, pinnedObj!.z);
    expect(bearing.distance).toBeGreaterThanOrEqual(0);
    expect(bearing.cardinal).toBeTruthy();

    const ecusBeforeQuest = useGameStore.getState().ecus;
    const xpBeforeQuest = useGameStore.getState().xp;
    const repBeforeQuest = useGameStore.getState().factionReputation.veilleurs;

    expect(
      useGameStore.getState().advanceQuestStep('side_verger_katell', 'vk_pick_apples', 4)
        .updated
    ).toBe(true);
    expect(
      useGameStore.getState().advanceQuestStep('side_verger_katell', 'vk_pick_heather', 2)
        .updated
    ).toBe(true);
    const finalStep = useGameStore
      .getState()
      .advanceQuestStep('side_verger_katell', 'vk_deliver_katell', 1);
    expect(finalStep.completed).toBe(true);
    expect(useGameStore.getState().quests['side_verger_katell']?.status).toBe('completed');
    expect(useGameStore.getState().ecus).toBeGreaterThan(ecusBeforeQuest);
    expect(useGameStore.getState().xp).toBeGreaterThan(xpBeforeQuest);
    expect(useGameStore.getState().factionReputation.veilleurs).toBeGreaterThan(
      repBeforeQuest
    );

    // 3. Codex Herbarium / Lore / NPC auto-discovery
    useGameStore.getState().recordCodexHerb('pommes_ker_ys');
    useGameStore.getState().recordCodexLore('stele_ker_ys_quay');
    useGameStore.getState().recordCodexNpcClue('yann');

    // 4. Phase 2 Battle Sync: battle start -> Bestiary sighting; phase === 'VICTORY' -> defeated count, Écus loot, meal buff tick, quest step advance (and NO double reward on subsequent endBattle(true)!)
    useGameStore.getState().orderOrCookMeal('galette_complete_ker_ys', 'buy');
    const mealCombatsBefore = useGameStore.getState().activeMealBuff!.remainingCombats;
    expect(useGameStore.getState().startQuest('side_faille_dolmen')).toBe(true);

    const ecusBeforeBattle = useGameStore.getState().ecus;
    useGameStore.getState().startBattle('wayside', 'skirmish_dolmen');

    // On battle start: enemies sighted in Codex Bestiary
    expect(useGameStore.getState().codex.discoveredBestiaryIds).toContain('garde_cairn');
    expect(useGameStore.getState().codex.discoveredBestiaryIds).toContain('hurleur_voile');

    // Trigger VICTORY phase (like battleController does)
    useGameStore.getState().setBattleState({ phase: 'VICTORY' });

    expect(useGameStore.getState().codex.defeatedCounts['garde_cairn']).toBe(1);
    expect(useGameStore.getState().codex.defeatedCounts['hurleur_voile']).toBe(1);
    expect(useGameStore.getState().ecus).toBe(
      ecusBeforeBattle + BATTLE_ECUS_REWARD_BY_TIER.wayside
    );
    expect(useGameStore.getState().activeMealBuff?.remainingCombats).toBe(
      mealCombatsBefore - 1
    );
    expect(
      useGameStore.getState().quests['side_faille_dolmen']?.stepProgress['gd_clear_skirmish']
    ).toBe(1);

    // Subsequent endBattle(true) for the SAME battle MUST NOT double-award Écus / defeats / meal ticks
    const ecusAfterVictoryPhase = useGameStore.getState().ecus;
    const mealCombatsAfterVictory = useGameStore.getState().activeMealBuff?.remainingCombats;
    useGameStore.getState().endBattle(true);

    expect(useGameStore.getState().ecus).toBe(ecusAfterVictoryPhase);
    expect(useGameStore.getState().codex.defeatedCounts['garde_cairn']).toBe(1);
    expect(useGameStore.getState().activeMealBuff?.remainingCombats).toBe(
      mealCombatsAfterVictory
    );

    // Verify overall Codex stats reflect all 4 sections
    const codexStats = getCodexStats(useGameStore.getState().codex);
    expect(codexStats.bestiary.discovered).toBeGreaterThanOrEqual(2);
    expect(codexStats.herbarium.discovered).toBeGreaterThanOrEqual(1);
    expect(codexStats.lore.discovered).toBeGreaterThanOrEqual(1);
    expect(codexStats.npcs.discovered).toBeGreaterThanOrEqual(1);
    expect(codexStats.totalDefeated).toBeGreaterThanOrEqual(2);
  });

  it('phase2BattleSync: idempotent attachment, direct endBattle(true) boss victory, ecusGainBonusPct scaling, and main quest progression', () => {
    // Calling attachPhase2BattleSync again must be idempotent (returns same unsubscribe)
    const unsub1 = attachPhase2BattleSync(useGameStore);
    const unsub2 = attachPhase2BattleSync(useGameStore);
    expect(unsub1).toBe(unsub2);

    useGameStore.getState().startNewExpedition('passeur-ecume');
    // Unlock Capitaine root (+8% Écus gain)
    useGameStore.getState().grantXp(LEVEL_XP_THRESHOLDS[2], 'Départ');
    expect(useGameStore.getState().unlockTalent('pe_cap_cale').canUnlock).toBe(true);
    expect(useGameStore.getState().getDerivedHeroStats().ecusGainBonusPct).toBe(8);

    const ecusBefore = useGameStore.getState().ecus;
    useGameStore.getState().startBattle('boss');
    expect(useGameStore.getState().codex.discoveredBestiaryIds).toContain('boss_sonneur_ys');

    // Finish battle directly via endBattle(true) without going through phase === 'VICTORY'
    useGameStore.getState().endBattle(true);

    const expectedBossEcus = Math.round(BATTLE_ECUS_REWARD_BY_TIER.boss * 1.08);
    expect(useGameStore.getState().ecus).toBe(ecusBefore + expectedBossEcus);
    expect(useGameStore.getState().codex.defeatedCounts['boss_sonneur_ys']).toBe(1);
    expect(useGameStore.getState().relics).toContain('eclat_menhir');
    expect(
      useGameStore.getState().quests['main_act1_veille_crozon']?.stepProgress[
        'step_sonneur_englouti'
      ]
    ).toBe(1);
  });
});

