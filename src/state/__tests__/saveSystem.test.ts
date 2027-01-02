import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyMaterialInventory } from '../../config/foraging';
import { CLASS_MASTERIES, RANK_XP_THRESHOLDS } from '../../config/progression';
import { runtimeState, useGameStore } from '../gameStore';
import {
  SAVE_KEY,
  SAVE_SLOT_IDS,
  SAVE_VERSION,
  clearAllSavedSlots,
  deleteSaveSlot,
  exportSaveToJson,
  getMostRecentSaveSlot,
  getSaveSummary,
  getSlotStorageKey,
  importSaveFromJson,
  listSaveSlots,
  loadSavedExpedition,
  migrateSave,
  saveExpeditionToSlot,
} from '../saveSystem';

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

function makeLegacyV20Save(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 20,
    savedAt: 1700000000000,
    classId: 'garde-menhir',
    difficulty: 'veilleur',
    lowestDifficultyUsed: 'veilleur',
    keyboardLayout: 'azerty',
    seenTutorials: ['movement'],
    zoneId: 'crozon_rade',
    mode: 'EXPLORATION_FOOT',
    player: { x: 42, z: 98, facing: 1.2 },
    boat: { x: 64, z: 100, facing: -0.5, waterLevel: 12 },
    hp: 95,
    maxHp: 120,
    stamina: 80,
    xp: 260,
    rank: 2,
    consumables: { cidre_ker_ys: 3, baume_tourbe: 1, huile_lanterne: 1, sel_iroise: 0 },
    forageMaterials: {
      pommes_ker_ys: 4,
      bruyere_crozon: 2,
      sel_iroise: 3,
      tourbe_noire: 1,
    },
    essenceYs: 9,
    harvestedForageIds: [],
    weaponUpgradeTier: 1,
    purifiedWaysides: ['skirmish_dolmen'],
    xpClaimedBounties: [],
    claimedSeaSalvageIds: [],
    discoveredCoveIds: ['cove_cloches_noyees'],
    seaGuardianCleared: false,
    unlockedSecretIds: ['cairn_menhir'],
    veilPressure: 28,
    lanternOil: 77,
    lanternOn: true,
    boatHull: 4,
    boatBilge: 12,
    havreUpgrades: {
      oakHull: true,
      stormOars: false,
      prowLantern: false,
      expandedHold: true,
      apothecarySatchel: false,
      lighthouseLit: false,
    },
    unlockedSeaLanes: ['crozon_rade'],
    expeditionCycle: 3,
    lastExpeditionSummary: null,
    npcs: {},
    collectedComebackIds: ['sardine_seche'],
    activeRoastBuff: 'verbe_tranchant',
    salvageBonusPct: 10,
    breakBonusPct: 5,
    revealedPortolanSecrets: ['spectral_cache_chapel'],
    menhirActivated: true,
    wraithsSpawned: true, // Legacy V15 field — should be ignored safely on V20 -> V21
    hermitMet: true, // Legacy V15 field — should be ignored safely
    storyWeatherStage: 'squall', // Legacy V15 field — should be ignored safely
    banishedWraiths: false,
    skirmishDolmenCleared: true,
    bossDefeated: false,
    penHirCleared: false,
    yeunElezCleared: false,
    rochRuzCleared: false,
    bountyBoardRead: true,
    acceptedBounties: [],
    braspartsBellRung: false,
    trueEndingArmed: false,
    worldTimeHours: 14.5,
    weatherId: 'brume',
    inventory: ['Clé du Phare'],
    relics: ['eclat_menhir'],
    readSteles: [],
    discoveredRegions: ['hamlet', 'barrow'],
    discoveredFastTravel: ['ker_ys_quay'],
    logbook: [],
    ...overrides,
  };
}

describe('saveSystem — V21 migration, multi-slot CRUD, unbankedHold, and JSON export/import', () => {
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
    clearAllSavedSlots(mockStorage);
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  describe('migrateSave(raw)', () => {
    it('migrates a valid legacy V20 save to V21 without data loss and initializes new V21 fields', () => {
      const legacy = makeLegacyV20Save();
      const migrated = migrateSave(legacy);

      expect(migrated).not.toBeNull();
      expect(migrated!.version).toBe(SAVE_VERSION);
      expect(migrated!.classId).toBe('garde-menhir');
      expect(migrated!.essenceYs).toBe(9);
      expect(migrated!.forageMaterials.sel_iroise).toBe(3);
      expect(migrated!.havreUpgrades.expandedHold).toBe(true);
      expect(migrated!.unbankedHold).toEqual({
        essenceYs: 0,
        materials: createEmptyMaterialInventory(),
        trophies: [],
        maxSlots: 12, // Derived from expandedHold = true
      });
      expect(migrated!.playTimeSec).toBe(0);
      expect(migrated!.act).toBe(1);
      expect(migrated!.ecus).toBe(0);
      expect(migrated!.discoveredFastTravel).toContain('ker_ys_quay');
      expect(migrated!.discoveredFastTravel).toContain('tavern_door');
      expect(migrated!.unlockedSeaLanes).toContain('crozon_rade');
      expect(migrated!.relics).toEqual(['eclat_menhir']);
    });

    it('accepts a JSON string directly and unwraps optional { save } envelopes', () => {
      const json = JSON.stringify({ save: makeLegacyV20Save({ xp: 800 }) });
      const migrated = migrateSave(json);
      expect(migrated).not.toBeNull();
      expect(migrated!.version).toBe(21);
      expect(migrated!.xp).toBe(800);
    });

    it('rejects malformed inputs, bad JSON, unsupported versions, and invalid classId/savedAt', () => {
      expect(migrateSave(null)).toBeNull();
      expect(migrateSave(undefined)).toBeNull();
      expect(migrateSave('')).toBeNull();
      expect(migrateSave('{bad json')).toBeNull();
      expect(migrateSave([])).toBeNull();
      expect(migrateSave(makeLegacyV20Save({ version: 19 }))).toBeNull();
      expect(migrateSave(makeLegacyV20Save({ version: 99 }))).toBeNull();
      expect(migrateSave(makeLegacyV20Save({ version: undefined }))).toBeNull();
      expect(migrateSave(makeLegacyV20Save({ classId: 'invalid-class' }))).toBeNull();
      expect(migrateSave(makeLegacyV20Save({ savedAt: 0 }))).toBeNull();
      expect(migrateSave(makeLegacyV20Save({ savedAt: -10 }))).toBeNull();
      expect(migrateSave(makeLegacyV20Save({ savedAt: Number.NaN }))).toBeNull();
    });

    it('seamlessly migrates a legacy save stored under pab_v2_hd2d_save into auto slot on first read', () => {
      const legacy = makeLegacyV20Save({ essenceYs: 17, savedAt: 1700001234567 });
      mockStorage.setItem(SAVE_KEY, JSON.stringify(legacy));

      const slots = listSaveSlots(mockStorage);
      const autoSlot = slots.find((s) => s.slotId === 'auto');
      expect(autoSlot?.summary).not.toBeNull();
      expect(autoSlot?.summary?.essenceYs).toBe(17);
      expect(autoSlot?.summary?.classId).toBe('garde-menhir');

      // Legacy key removed and migrated into auto slot key
      expect(mockStorage.getItem(SAVE_KEY)).toBeNull();
      expect(mockStorage.getItem(getSlotStorageKey('auto'))).not.toBeNull();

      const loaded = loadSavedExpedition('auto', mockStorage);
      expect(loaded?.version).toBe(SAVE_VERSION);
      expect(loaded?.essenceYs).toBe(17);
    });
  });

  describe('Multi-slot CRUD (3 manual + 1 auto) & summary vignettes', () => {
    it('supports independent read/write/delete across auto and slot-1..3 with rich vignettes', () => {
      const store = useGameStore.getState();
      store.selectClass('passeur-ecume');
      useGameStore.setState({
        essenceYs: 5,
        ecus: 120,
        playTimeSec: 750,
        zoneId: 'crozon_rade',
      });
      const autoSaved = saveExpeditionToSlot('auto', useGameStore.getState(), runtimeState, mockStorage);
      expect(autoSaved).not.toBeNull();

      store.selectClass('barde-tisseur');
      useGameStore.setState({
        essenceYs: 14,
        ecus: 340,
        playTimeSec: 3900,
        xp: 650,
        rank: 4,
      });
      const s1 = saveExpeditionToSlot('slot-1', useGameStore.getState(), runtimeState, mockStorage);
      expect(s1).not.toBeNull();

      store.selectClass('ombrier-yeun');
      useGameStore.setState({
        essenceYs: 22,
        ecus: 510,
        playTimeSec: 5400,
      });
      const s3 = saveExpeditionToSlot('slot-3', useGameStore.getState(), runtimeState, mockStorage);
      expect(s3).not.toBeNull();

      const slots = listSaveSlots(mockStorage);
      expect(slots.map((s) => s.slotId)).toEqual([...SAVE_SLOT_IDS]);

      const autoSummary = slots.find((s) => s.slotId === 'auto')!.summary!;
      const slot1Summary = slots.find((s) => s.slotId === 'slot-1')!.summary!;
      const slot2Summary = slots.find((s) => s.slotId === 'slot-2')!.summary;
      const slot3Summary = slots.find((s) => s.slotId === 'slot-3')!.summary!;

      expect(autoSummary.classId).toBe('passeur-ecume');
      expect(autoSummary.playTimeSec).toBe(750);
      expect(autoSummary.ecus).toBe(120);
      expect(autoSummary.act).toBe(1);
      expect(autoSummary.zoneId).toBe('crozon_rade');
      expect(autoSummary.zoneName).toBeTruthy();

      expect(slot1Summary.classId).toBe('barde-tisseur');
      expect(slot1Summary.essenceYs).toBe(14);
      expect(slot1Summary.rank).toBe(slot1Summary.level);

      expect(slot2Summary).toBeNull();
      expect(slot3Summary.classId).toBe('ombrier-yeun');
      expect(slot3Summary.essenceYs).toBe(22);

      // Delete slot-1 only; others stay intact
      deleteSaveSlot('slot-1', mockStorage);
      expect(getSaveSummary('slot-1', mockStorage)).toBeNull();
      expect(getSaveSummary('slot-3', mockStorage)?.essenceYs).toBe(22);
      expect(getSaveSummary('auto', mockStorage)?.essenceYs).toBe(5);
      expect(getMostRecentSaveSlot(mockStorage)).toBeTruthy();
    });
  });

  describe('unbankedHold round-trip persistence (critical bugfix)', () => {
    it('persists and restores unbankedHold (essence, materials, trophies, maxSlots) without cargo loss', () => {
      const store = useGameStore.getState();
      store.selectClass('passeur-ecume');
      useGameStore.setState((s) => ({
        havreUpgrades: { ...s.havreUpgrades, expandedHold: true },
        unbankedHold: {
          essenceYs: 4,
          materials: {
            pommes_ker_ys: 2,
            bruyere_crozon: 1,
            sel_iroise: 3,
            tourbe_noire: 1,
          },
          trophies: ['battant_sonneur'],
          maxSlots: 12,
        },
        revealedSecretIds: ['spectral_cache_chapel'],
        standingStoneProgress: { secret_stones_crozon: [1, 0] },
      }));

      const saved = saveExpeditionToSlot('slot-2', useGameStore.getState(), runtimeState, mockStorage);
      expect(saved).not.toBeNull();
      expect(saved!.unbankedHold).toEqual({
        essenceYs: 4,
        materials: {
          pommes_ker_ys: 2,
          bruyere_crozon: 1,
          sel_iroise: 3,
          tourbe_noire: 1,
        },
        trophies: ['battant_sonneur'],
        maxSlots: 12,
      });

      // Reset in-memory store completely, then resume from slot-2
      useGameStore.getState().resetSlice();
      expect(useGameStore.getState().unbankedHold.essenceYs).toBe(0);
      expect(useGameStore.getState().unbankedHold.trophies).toEqual([]);

      const resumed = useGameStore.getState().resumeSavedExpedition('slot-2');
      expect(resumed).toBe(true);

      const restored = useGameStore.getState();
      expect(restored.unbankedHold).toEqual({
        essenceYs: 4,
        materials: {
          pommes_ker_ys: 2,
          bruyere_crozon: 1,
          sel_iroise: 3,
          tourbe_noire: 1,
        },
        trophies: ['battant_sonneur'],
        maxSlots: 12,
      });
      expect(restored.revealedSecretIds).toEqual(['spectral_cache_chapel']);
      expect(restored.standingStoneProgress).toEqual({ secret_stones_crozon: [1, 0] });
    });
  });

  describe('JSON Export / Import round-trip', () => {
    it('exports a slot to JSON and imports it into another slot with full fidelity', () => {
      useGameStore.setState({
        essenceYs: 11,
        playTimeSec: 1845,
        unbankedHold: {
          essenceYs: 3,
          materials: {
            pommes_ker_ys: 1,
            bruyere_crozon: 2,
            sel_iroise: 0,
            tourbe_noire: 0,
          },
          trophies: ['battant_sonneur'],
          maxSlots: 6,
        },
      });
      saveExpeditionToSlot('slot-1', useGameStore.getState(), runtimeState, mockStorage);

      const exported = exportSaveToJson('slot-1', mockStorage);
      expect(exported).toBeTruthy();

      const importRes = importSaveFromJson(exported!, 'slot-3', mockStorage);
      expect(importRes.ok).toBe(true);
      if (importRes.ok) {
        expect(importRes.slotId).toBe('slot-3');
        expect(importRes.data.essenceYs).toBe(11);
        expect(importRes.data.playTimeSec).toBe(1845);
        expect(importRes.data.unbankedHold.essenceYs).toBe(3);
        expect(importRes.data.unbankedHold.trophies).toEqual(['battant_sonneur']);
        expect(importRes.summary.unbankedEssenceYs).toBe(3);
      }

      const loadedSlot3 = loadSavedExpedition('slot-3', mockStorage);
      expect(loadedSlot3?.unbankedHold.materials.bruyere_crozon).toBe(2);
    });

    it('imports legacy V20 JSON and rejects corrupted JSON cleanly', () => {
      const legacyJson = JSON.stringify(makeLegacyV20Save({ essenceYs: 25 }));
      const okRes = importSaveFromJson(legacyJson, 'slot-2', mockStorage);
      expect(okRes.ok).toBe(true);
      if (okRes.ok) {
        expect(okRes.data.version).toBe(SAVE_VERSION);
        expect(okRes.data.essenceYs).toBe(25);
      }

      const badRes = importSaveFromJson('not valid json', 'slot-1', mockStorage);
      expect(badRes.ok).toBe(false);
      expect(loadSavedExpedition('slot-1', mockStorage)).toBeNull();
    });
  });

  describe('Phase 0 store audit fixes (Rank 5 mastery + veilNotePct)', () => {
    it('shows CLASS_MASTERIES subtitle at Rank 5 (not Rank 3)', () => {
      useGameStore.getState().selectClass('passeur-ecume');
      // RANK_XP_THRESHOLDS is 0-indexed: index 2 => Rank 3, index 4 => Rank 5
      const r3Xp = RANK_XP_THRESHOLDS[2];
      useGameStore.getState().grantXp(r3Xp, 'Épreuve R3');
      expect(useGameStore.getState().rank).toBe(3);
      expect(useGameStore.getState().activeRankUpBanner?.subtitle).toBe('Épreuve R3');

      const r5Delta = RANK_XP_THRESHOLDS[4] - useGameStore.getState().xp;
      useGameStore.getState().grantXp(r5Delta, 'Épreuve R5');
      expect(useGameStore.getState().rank).toBe(5);
      expect(useGameStore.getState().activeRankUpBanner?.subtitle).toBe(
        CLASS_MASTERIES['passeur-ecume'].name
      );
    });

    it('applies outcome.veilNotePct in finishRoastDuel() on Gwenola defeat', () => {
      useGameStore.setState({ veilPressure: 10 });
      useGameStore.getState().startRoastDuel('gwenola');
      useGameStore.setState((s) => ({
        roastDuel: {
          ...s.roastDuel,
          result: 'lose',
        },
      }));
      useGameStore.getState().finishRoastDuel();

      // Gwenola loseOutcome has veilNotePct: 10 -> veilPressure rises from 10 to 20
      expect(useGameStore.getState().veilPressure).toBe(20);
      expect(useGameStore.getState().activeRoastBuff).toBe('risee_du_port');
    });
  });
});
