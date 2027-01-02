import { describe, expect, it } from 'vitest';
import { BOUNTIES_CATALOG } from '../bounties';
import { PLAYABLE_CLASS_IDS } from '../classes';
import { buildHeroCombatSnapshot } from '../combatSnapshot';
import { CONSUMABLES_CATALOG } from '../consumables';
import {
  BRETON_MEALS_CATALOG,
  BRETON_MEAL_LIST,
  INN_REST_OPTIONS,
  canAffordInnRest,
  canAffordMealDirect,
  canCookMeal,
  computeTargetHourAfterInnRest,
  createActiveMealBuff,
  deductMealCookCosts,
  getInnRestOptionById,
  getInnRestPriceEcus,
  getMealById,
  getMealCookCost,
  getMealDirectPriceEcus,
  sanitizeActiveMealBuff,
  tickActiveMealBuffAfterCombat,
  tickActiveMealBuffByHours,
} from '../cooking';
import {
  COMBAT_DOMAIN_IDS,
  CROZON_PEN_HIR_RELIC_IDS,
  DOMAIN_RUNES,
  DOMAIN_RUNE_LIST,
  EQUIPMENT_CATALOG,
  EQUIPMENT_LIST,
  MERCHANT_CATALOGS,
  MERCHANT_IDS,
  POST_ACT_ONE_RELIC_IDS,
  RELIC_ACQUISITION_SOURCES,
  canEquipItemInSlot,
  computeEquipmentBonuses,
  computeMerchantBuyPriceEcus,
  computeSellPriceEcus,
  createStarterEquippedGear,
  getCrozonPenHirRelicSources,
  getDomainRuneById,
  getEquipmentByCategory,
  getEquipmentById,
  getMerchantCatalog,
  getPostActOneRelicSources,
  getRelicAccessoryByRelicId,
  getRelicAccessoryId,
  getStarterEquipmentIdsForClass,
  getWeaponsForClass,
  sanitizeEquippedGearState,
} from '../equipment';
import { createEmptyMaterialInventory } from '../foraging';
import {
  ALCHEMY_RECIPES,
  BREW_RECIPES,
  GEAR_ARMOR_FORGE_TIERS,
  GEAR_ARMOR_FORGE_TIER_LIST,
  GEAR_WEAPON_FORGE_TIERS,
  GEAR_WEAPON_FORGE_TIER_LIST,
  MAX_GEAR_ENHANCE_LEVEL,
  MAX_WEAPON_UPGRADE_TIER,
  WEAPON_UPGRADE_TIERS,
  applyPriceModToGearForgeCost,
  canAffordCosts,
  canAffordGearForge,
  deductCraftCosts,
  deductGearForgeCosts,
  getAlchemyRecipeById,
  getAlchemyRecipesByCategory,
  getGearArmorForgeStats,
  getGearWeaponForgeStats,
  getNextGearArmorForgeTier,
  getNextGearWeaponForgeTier,
  getWeaponUpgradeStats,
  mapGearForgeToLegacyWeaponTier,
  sanitizeGearEnhanceLevel,
  sanitizeWeaponUpgradeTier,
} from '../forging';
import { NPC_PROFILES } from '../npcProfiles';
import { RELIC_LIST } from '../relics';
import { ENCOUNTER_SITES, ZONES } from '../worldContract';
import { WORLD_SECRETS } from '../worldSecrets';
import { AudioContextBus } from '../../engine/audio/audioContextBus';
import { SfxLibrary } from '../../engine/audio/sfxLibrary';

describe('Equipment Catalog — Weapons, Armors, Relics & Breton Talismans', () => {
  it('contains unique IDs across all equipment items and starter loadouts for all 4 classes', () => {
    const ids = EQUIPMENT_LIST.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const classId of PLAYABLE_CLASS_IDS) {
      const weapons = getWeaponsForClass(classId);
      expect(weapons.length).toBeGreaterThanOrEqual(4);
      for (const w of weapons) {
        expect(w.category).toBe('weapon');
        expect(w.forgeable).toBe(true);
        expect(w.runeSlot).toBe(true);
      }

      // Progressive base ATK scaling from starter -> Erwan -> Soazig -> Legendary
      for (let i = 1; i < weapons.length; i++) {
        expect(weapons[i].atkBonus ?? 0).toBeGreaterThan(weapons[i - 1].atkBonus ?? 0);
      }

      const starterIds = getStarterEquipmentIdsForClass(classId);
      expect(starterIds.length).toBe(2);
      const starterGear = createStarterEquippedGear(classId);
      expect(starterGear.weapon).toBe(starterIds[0]);
      expect(starterGear.armor).toBe(starterIds[1]);
      expect(starterGear.accessory1).toBeNull();
      expect(starterGear.accessory2).toBeNull();
      expect(getEquipmentById(starterGear.weapon)?.classRestriction).toBe(classId);
      expect(getEquipmentById(starterGear.armor)?.category).toBe('armor');
    }
  });

  it('includes 8 forgeable armors, all 9 existing relics as equippable accessories, and 10+ Breton talismans', () => {
    const armors = getEquipmentByCategory('armor');
    expect(armors.length).toBeGreaterThanOrEqual(8);
    for (const armor of armors) {
      expect(armor.forgeable).toBe(true);
      expect(armor.runeSlot).toBe(false);
      expect(armor.allowedSlots).toEqual(['armor']);
    }

    // All 9 legacy relics integrated as equippable accessories preserving relicId
    for (const relic of RELIC_LIST) {
      const acc = getRelicAccessoryByRelicId(relic.id);
      expect(acc).toBeDefined();
      expect(acc?.id).toBe(getRelicAccessoryId(relic.id));
      expect(acc?.relicId).toBe(relic.id);
      expect(acc?.allowedSlots).toEqual(['accessory1', 'accessory2']);
      expect(acc?.sellable).toBe(false);
    }

    const nonRelicAccessories = getEquipmentByCategory('accessory').filter(
      (item) => !item.relicId
    );
    expect(nonRelicAccessories.length).toBeGreaterThanOrEqual(8);
    for (const talisman of nonRelicAccessories) {
      expect(talisman.allowedSlots).toEqual(['accessory1', 'accessory2']);
      expect(talisman.buyPriceEcus).toBeGreaterThan(0);
    }
  });

  it('enforces class, slot, level and duplicate-accessory rules in canEquipItemInSlot & sanitizeEquippedGearState', () => {
    const saber = getEquipmentById('wpn_pe_lame_suroit')!;
    const hammer = getEquipmentById('wpn_gm_masse_alignements')!;
    const ring = getEquipmentById('acc_anneau_sel_iroise')!;

    expect(canEquipItemInSlot(saber, 'weapon', 'passeur-ecume', 3).ok).toBe(true);
    expect(canEquipItemInSlot(saber, 'weapon', 'garde-menhir', 3).ok).toBe(false);
    expect(canEquipItemInSlot(saber, 'weapon', 'passeur-ecume', 1).ok).toBe(false);
    expect(canEquipItemInSlot(hammer, 'armor', 'garde-menhir', 5).ok).toBe(false);

    const equippedWithRing = {
      ...createStarterEquippedGear('garde-menhir'),
      accessory1: ring.id,
    };
    expect(
      canEquipItemInSlot(ring, 'accessory2', 'garde-menhir', 5, equippedWithRing).ok
    ).toBe(false);

    const sanitized = sanitizeEquippedGearState(
      {
        weapon: saber.id, // invalid for garde-menhir
        armor: 'arm_manteau_cire',
        accessory1: ring.id,
        accessory2: ring.id, // duplicate should be stripped
      },
      'garde-menhir'
    );
    expect(sanitized.weapon).toBe('wpn_gm_marteau_granit');
    expect(sanitized.armor).toBe('arm_manteau_cire');
    expect(sanitized.accessory1).toBe(ring.id);
    expect(sanitized.accessory2).toBeNull();
  });
});

describe('computeEquipmentBonuses, Forging +0..+5, Domain Runes & CombatSnapshot Integration', () => {
  it('computes strictly increasing bonuses across weapon & armor forge tiers 0 -> 5', () => {
    const equipped = {
      weapon: 'wpn_gm_masse_alignements',
      armor: 'arm_broigne_granit',
      accessory1: null,
      accessory2: null,
    };

    const weaponProgression = ([0, 1, 2, 3, 4, 5] as const).map((lvl) =>
      computeEquipmentBonuses(equipped, { [equipped.weapon]: lvl })
    );
    for (let i = 1; i < weaponProgression.length; i++) {
      expect(weaponProgression[i].atkBonus!).toBeGreaterThan(
        weaponProgression[i - 1].atkBonus!
      );
      expect(weaponProgression[i].breakBonus!).toBeGreaterThan(
        weaponProgression[i - 1].breakBonus!
      );
      expect(weaponProgression[i].atkMultiplierBonus!).toBeGreaterThan(
        weaponProgression[i - 1].atkMultiplierBonus!
      );
    }

    const armorProgression = ([0, 1, 2, 3, 4, 5] as const).map((lvl) =>
      computeEquipmentBonuses(equipped, { [equipped.armor]: lvl })
    );
    for (let i = 1; i < armorProgression.length; i++) {
      expect(armorProgression[i].defenseBonus!).toBeGreaterThan(
        armorProgression[i - 1].defenseBonus!
      );
      expect(armorProgression[i].maxHpBonus!).toBeGreaterThan(
        armorProgression[i - 1].maxHpBonus!
      );
      expect(armorProgression[i].veilResistPct).toBeGreaterThan(
        armorProgression[i - 1].veilResistPct
      );
    }
  });

  it('applies all 5 Domain Runes cleanly (direct ID and per-weapon map) and merges relics + snapshot hooks', () => {
    expect(DOMAIN_RUNE_LIST).toHaveLength(5);
    for (const domainId of COMBAT_DOMAIN_IDS) {
      const rune = getDomainRuneById(domainId);
      expect(rune).toBeDefined();
      expect(rune?.domainAffinityDelta).toBeGreaterThanOrEqual(0.2);
      expect(rune?.costs.ecus).toBeGreaterThan(0);
      expect(rune?.costs.essenceYs).toBeGreaterThan(0);
    }

    const equipped = {
      weapon: 'wpn_pe_coutelas_molene',
      armor: 'arm_manteau_veilleur',
      accessory1: getRelicAccessoryId('ecaille_pen_hir'),
      accessory2: 'acc_bourse_contrebandier',
    };

    const directRuneBonuses = computeEquipmentBonuses(
      equipped,
      { wpn_pe_coutelas_molene: 5, arm_manteau_veilleur: 3 },
      'tempete',
      ['torc_tumulus']
    );

    const mappedRuneBonuses = computeEquipmentBonuses(
      equipped,
      { wpn_pe_coutelas_molene: 5, arm_manteau_veilleur: 3 },
      { wpn_pe_coutelas_molene: 'tempete' },
      ['torc_tumulus']
    );

    expect(directRuneBonuses).toEqual(mappedRuneBonuses);
    expect(directRuneBonuses.activeWeaponRune).toBe('tempete');
    expect(directRuneBonuses.equippedWeaponForgeLevel).toBe(5);
    expect(directRuneBonuses.equippedArmorForgeLevel).toBe(3);
    expect(directRuneBonuses.legacyWeaponUpgradeTier).toBe(3);
    // Coutelas (+0.14 ecume) + Ecaille (+0.12 ecume) => 1.26 ecume
    expect(directRuneBonuses.domainAffinities?.ecume).toBeCloseTo(1.26, 3);
    // Manteau (+0.10 tempete) + Rune tempete (+0.20 tempete) => 1.30 tempete
    expect(directRuneBonuses.domainAffinities?.tempete).toBeCloseTo(1.3, 3);
    expect(directRuneBonuses.passiveIds).toContain('rune_tempete_arc');
    expect(directRuneBonuses.passiveIds).toContain('relic_ecaille_pen_hir');
    expect(directRuneBonuses.passiveIds).toContain('relic_torc_tumulus');
    expect(directRuneBonuses.activeRelicIds).toEqual(
      expect.arrayContaining(['ecaille_pen_hir', 'torc_tumulus'])
    );
    expect(directRuneBonuses.ecusGainBonusPct).toBe(10);
    expect(directRuneBonuses.attributeBonuses.vivacite).toBeGreaterThanOrEqual(7);

    // Direct plug-in to frozen `buildHeroCombatSnapshot()`
    const snapshot = buildHeroCombatSnapshot({
      classId: 'passeur-ecume',
      rank: 3,
      level: 8,
      hp: 115,
      maxHp: 115,
      relics: directRuneBonuses.activeRelicIds,
      attributes: directRuneBonuses.attributeBonuses,
      equipmentBonuses: directRuneBonuses.combatBonuses,
      passiveIds: directRuneBonuses.passiveIds,
    });

    expect(snapshot.maxHp).toBe(115 + (directRuneBonuses.maxHpBonus ?? 0));
    expect(snapshot.domainAffinities?.tempete).toBeCloseTo(1.3, 3);
    expect(snapshot.relics).toContain('ecaille_pen_hir');
    expect(snapshot.passiveIds).toContain('rune_tempete_arc');
  });

  it('preserves legacy WeaponUpgradeTier (0..3) & BREW_RECIPES while supporting +0..+5 forging and alchemy', () => {
    // Legacy compatibility checks
    expect(MAX_WEAPON_UPGRADE_TIER).toBe(3);
    expect(Object.keys(WEAPON_UPGRADE_TIERS)).toHaveLength(4);
    expect(getWeaponUpgradeStats(3).atkBonus).toBe(22);
    expect(sanitizeWeaponUpgradeTier(99)).toBe(3);
    expect(BREW_RECIPES).toHaveLength(4);

    // New +0..+5 gear forging checks
    expect(MAX_GEAR_ENHANCE_LEVEL).toBe(5);
    expect(GEAR_WEAPON_FORGE_TIER_LIST).toHaveLength(6);
    expect(GEAR_ARMOR_FORGE_TIER_LIST).toHaveLength(6);
    expect(sanitizeGearEnhanceLevel(-2)).toBe(0);
    expect(sanitizeGearEnhanceLevel(99)).toBe(5);
    expect(getNextGearWeaponForgeTier(5)).toBeNull();
    expect(getNextGearArmorForgeTier(5)).toBeNull();
    expect(getGearWeaponForgeStats(5).atkBonus).toBeGreaterThan(
      getGearWeaponForgeStats(3).atkBonus
    );
    expect(getGearArmorForgeStats(5).defenseBonus).toBeGreaterThan(
      getGearArmorForgeStats(2).defenseBonus
    );

    // Legacy mapping 0..5 -> 0..3
    expect(mapGearForgeToLegacyWeaponTier(0)).toBe(0);
    expect(mapGearForgeToLegacyWeaponTier(1)).toBe(1);
    expect(mapGearForgeToLegacyWeaponTier(2)).toBe(1);
    expect(mapGearForgeToLegacyWeaponTier(3)).toBe(2);
    expect(mapGearForgeToLegacyWeaponTier(4)).toBe(2);
    expect(mapGearForgeToLegacyWeaponTier(5)).toBe(3);

    // Affordability & deduction for Écus + Essence + materials
    const tier2Cost = GEAR_WEAPON_FORGE_TIERS[2].costs;
    const mats = {
      ...createEmptyMaterialInventory(),
      sel_iroise: 5,
      bruyere_crozon: 5,
      tourbe_noire: 5,
    };
    expect(canAffordGearForge(mats, 5, 50, tier2Cost)).toBe(false); // lacks ecus (needs 75)
    expect(canAffordGearForge(mats, 5, 100, tier2Cost)).toBe(true);
    const discounted = applyPriceModToGearForgeCost(tier2Cost, 0.75);
    expect(discounted.ecus).toBeLessThan(tier2Cost.ecus);

    const spent = deductGearForgeCosts(mats, 5, 100, tier2Cost);
    expect(spent.ecus).toBe(100 - tier2Cost.ecus);
    expect(spent.essenceYs).toBe(5 - tier2Cost.essenceYs);
    expect(spent.materials.sel_iroise).toBe(3);

    // Legacy craft cost helpers still work
    expect(canAffordCosts(mats, 2, BREW_RECIPES[3].costs)).toBe(true);
    const legacySpent = deductCraftCosts(mats, 2, BREW_RECIPES[3].costs);
    expect(legacySpent.essenceYs).toBe(1);

    // Enriched Alchemy recipes
    expect(ALCHEMY_RECIPES.length).toBeGreaterThanOrEqual(8);
    expect(getAlchemyRecipesByCategory('bombe_domaine').length).toBeGreaterThanOrEqual(3);
    const doubleCidre = getAlchemyRecipeById('alch_double_cidre');
    expect(doubleCidre?.output.kind).toBe('consumable');
    for (const recipe of ALCHEMY_RECIPES) {
      if (recipe.output.kind === 'consumable') {
        expect(recipe.output.consumableId in CONSUMABLES_CATALOG).toBe(true);
      }
    }
  });
});

describe('Breton Inn Cuisine & Paid Inn Rest Options (cooking.ts)', () => {
  it('provides 8 authentic Breton meals with direct Écus & ingredient cooking paths', () => {
    expect(BRETON_MEAL_LIST).toHaveLength(8);
    expect(getMealById('kig_ha_farz_foyer')?.name).toContain('Kig ha Farz');

    for (const meal of BRETON_MEAL_LIST) {
      expect(meal.directPriceEcus).toBeGreaterThan(meal.cookFeeEcus);
      expect(meal.cookFeeEcus).toBeGreaterThan(0);
      expect(meal.buff.combats).toBeGreaterThanOrEqual(3);
      expect(meal.buff.durationHours).toBeGreaterThanOrEqual(8);

      // Verve / NPC priceMod discounts apply cleanly
      const basePrice = getMealDirectPriceEcus(meal, 1.0, 0);
      const discountedPrice = getMealDirectPriceEcus(meal, 0.8, 10);
      expect(discountedPrice).toBeLessThan(basePrice);
    }

    const kig = BRETON_MEALS_CATALOG.kig_ha_farz_foyer;
    const mats = {
      ...createEmptyMaterialInventory(),
      tourbe_noire: 2,
      sel_iroise: 3,
      bruyere_crozon: 2,
    };
    expect(canAffordMealDirect(20, kig)).toBe(false);
    expect(canAffordMealDirect(40, kig)).toBe(true);
    expect(canCookMeal(mats, 15, kig)).toBe(true);
    const cookCost = getMealCookCost(kig);
    const afterCook = deductMealCookCosts(mats, 15, kig);
    expect(afterCook.ecus).toBe(15 - cookCost.ecus);
    expect(afterCook.materials.sel_iroise).toBe(1);
  });

  it('tracks, ticks and sanitizes ActiveMealBuff across combats and world hours', () => {
    const cotriade = BRETON_MEALS_CATALOG.cotriade_iroise;
    let buff = createActiveMealBuff(cotriade);
    expect(buff.remainingCombats).toBe(4);
    expect(buff.afflictionResist).toContain('brulure_sel');

    buff = tickActiveMealBuffAfterCombat(buff)!;
    expect(buff.remainingCombats).toBe(3);

    buff = tickActiveMealBuffByHours(buff, 4)!;
    expect(buff.remainingHours).toBe(6);

    // Expiring by hours returns null
    expect(tickActiveMealBuffByHours(buff, 6)).toBeNull();

    // Expiring by combats returns null
    let shortBuff = createActiveMealBuff(BRETON_MEALS_CATALOG.galette_complete_ker_ys);
    shortBuff = tickActiveMealBuffAfterCombat(shortBuff)!;
    shortBuff = tickActiveMealBuffAfterCombat(shortBuff)!;
    expect(tickActiveMealBuffAfterCombat(shortBuff)).toBeNull();

    // Save sanitization
    const sanitized = sanitizeActiveMealBuff({
      mealId: 'soupe_congre_veilleur',
      remainingCombats: 2,
      remainingHours: 5.5,
    });
    expect(sanitized?.mealId).toBe('soupe_congre_veilleur');
    expect(sanitized?.remainingCombats).toBe(2);
    expect(sanitized?.remainingHours).toBe(5.5);
    expect(sanitizeActiveMealBuff({ mealId: 'unknown_meal' })).toBeNull();
    expect(
      sanitizeActiveMealBuff({ mealId: 'soupe_congre_veilleur', remainingCombats: 0 })
    ).toBeNull();
  });

  it('configures paid inn rest options with aube, crepuscule and +6h time progression', () => {
    expect(INN_REST_OPTIONS.length).toBeGreaterThanOrEqual(4);
    const paillasse = getInnRestOptionById('paillasse_port')!;
    const aube = getInnRestOptionById('veillee_aube')!;
    const crepuscule = getInnRestOptionById('repos_crepuscule')!;

    expect(canAffordInnRest(5, paillasse)).toBe(false);
    expect(canAffordInnRest(15, paillasse)).toBe(true);
    expect(getInnRestPriceEcus(aube, 0.8, 5)).toBeLessThan(aube.priceEcus);

    expect(computeTargetHourAfterInnRest(14.0, paillasse)).toBeCloseTo(20.0, 5);
    expect(computeTargetHourAfterInnRest(21.0, paillasse)).toBeCloseTo(3.0, 5);
    expect(computeTargetHourAfterInnRest(23.5, aube)).toBeCloseTo(6.5, 5);
    expect(computeTargetHourAfterInnRest(10.0, crepuscule)).toBeCloseTo(19.25, 5);
  });
});

describe('Merchants, Anti-Arbitrage Pricing & All 9 Relic Acquisition Sources', () => {
  it('validates all 5 merchant catalogs and prevents buy/sell Écus arbitrage exploits', () => {
    expect(MERCHANT_IDS).toEqual(['erwan', 'katell', 'yann', 'soazig', 'gwenola']);

    for (const merchantId of MERCHANT_IDS) {
      const cat = getMerchantCatalog(merchantId);
      expect(cat.npcId in NPC_PROFILES).toBe(true);
      expect(cat.equipmentIds.length).toBeGreaterThan(0);

      for (const eqId of cat.equipmentIds) {
        const item = EQUIPMENT_CATALOG[eqId];
        expect(item).toBeDefined();
        expect(item.buyPriceEcus).toBeGreaterThan(0);

        // Even with maximum discount (priceMod 0.5, verve 20), sellPrice < buyPrice for base item
        const lowestBuy = computeMerchantBuyPriceEcus(item.buyPriceEcus, 0.5, 20);
        const highestSell = computeSellPriceEcus(item, {
          merchantId,
          priceMod: 0.5,
          verve: 20,
        });
        if (item.sellable) {
          expect(highestSell).toBeGreaterThan(0);
          expect(highestSell).toBeLessThan(lowestBuy);
        } else {
          expect(highestSell).toBe(0);
        }
      }

      for (const cStock of cat.consumables) {
        expect(cStock.consumableId in CONSUMABLES_CATALOG).toBe(true);
        expect(cStock.priceEcus).toBeGreaterThan(0);
      }

      for (const rId of cat.runeIds) {
        expect(rId in DOMAIN_RUNES).toBe(true);
      }
    }

    // Forged gear sells for more than unforged gear
    const baseSell = computeSellPriceEcus('arm_gambison_ker_ys', { forgeLevel: 0 });
    const forgedSell = computeSellPriceEcus('arm_gambison_ker_ys', { forgeLevel: 3 });
    expect(forgedSell).toBeGreaterThan(baseSell);

    // Relics and starter gear cannot be sold
    expect(computeSellPriceEcus('wpn_gm_marteau_granit')).toBe(0);
    expect(computeSellPriceEcus(getRelicAccessoryId('eclat_menhir'))).toBe(0);
  });

  it('guarantees verifiable playable sources for all 6 Crozon/Pen-Hir relics and documents the 3 Post-Act I relics', () => {
    expect(Object.keys(RELIC_ACQUISITION_SOURCES)).toHaveLength(RELIC_LIST.length);

    const encounterIds = new Set(ENCOUNTER_SITES.map((s) => s.id));
    const secretIds = new Set(WORLD_SECRETS.map((s) => s.id));

    const actOneSources = getCrozonPenHirRelicSources();
    expect(actOneSources).toHaveLength(6);
    expect(actOneSources.map((s) => s.relicId)).toEqual([...CROZON_PEN_HIR_RELIC_IDS]);

    for (const src of actOneSources) {
      expect(src.act).toBe(1);
      expect(src.obtainableInSlice).toBe(true);
      expect(ZONES[src.zoneId].playable).toBe(true);
      expect(getEquipmentById(src.equipmentId)?.relicId).toBe(src.relicId);

      // Primary target must resolve to a real entity in worldContract / worldSecrets / npcProfiles
      const target = src.primarySource.targetId;
      const existsInWorld =
        encounterIds.has(target as never) ||
        secretIds.has(target) ||
        Boolean(ZONES[src.zoneId].anchors[target as never]) ||
        Boolean(src.primarySource.npcId && NPC_PROFILES[src.primarySource.npcId]);
      expect(existsInWorld).toBe(true);
    }

    const postActOne = getPostActOneRelicSources();
    expect(postActOne).toHaveLength(3);
    expect(postActOne.map((s) => s.relicId)).toEqual([...POST_ACT_ONE_RELIC_IDS]);
    for (const src of postActOne) {
      expect(src.act).toBe(4);
      expect(src.obtainableInSlice).toBe(false);
      expect(src.primarySource.bountyId).toBeDefined();
      expect(src.primarySource.bountyId! in BOUNTIES_CATALOG).toBe(true);
      expect(getEquipmentById(src.equipmentId)?.relicId).toBe(src.relicId);
    }
  });
});

describe('Phase 2 UI Audio SFX (Headless Safe)', () => {
  it('invokes all 6 new Phase 2 UI SFX safely in headless Node environments', () => {
    const bus = new AudioContextBus();
    const sfx = new SfxLibrary(bus);
    expect(() => sfx.playLevelUp()).not.toThrow();
    expect(() => sfx.playTalentUnlock()).not.toThrow();
    expect(() => sfx.playCoins()).not.toThrow();
    expect(() => sfx.playEquipGear()).not.toThrow();
    expect(() => sfx.playCookMeal()).not.toThrow();
    expect(() => sfx.playQuestUpdate()).not.toThrow();
  });
});
