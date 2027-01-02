import { getDayPhase } from '../../config/atmosphere';
import {
  LORE_STELES,
  getWorldRegion,
  type EncounterSiteId,
  type LoreSteleId,
  type PierId,
  type PlateId,
  type ZoneId,
} from '../../config/worldContract';
import {
  getWorldSecretById,
  type StandingStonesSecretDef,
} from '../../config/worldSecrets';
import { HIDDEN_COVES, evaluateSeaHazardsAt } from '../../config/seaEvents';
import { CHARACTER_CLASSES } from '../../config/classes';
import { soundEngine } from '../audio/soundEngine';
import {
  getMovementVectorFromKeys,
  matchesActionKey,
  pollGamepadFrame,
  subscribeGamepadButtons,
  type GamepadButtonName,
} from '../input/inputManager';
import {
  runtimeState,
  useGameStore,
  type InteractPrompt,
} from '../../state/gameStore';
import { SEA_LEVEL_Y, type ParsedMapData } from './tiledLoader';
import type { Hd2dWorldScene, WorldPickTarget } from '../render/Hd2dWorldScene';

// ============================================================================
// PENN-AR-BED V2 — HD-2D EXPLORATION & SWELL ROWING CONTROLLER
//   - ZERO `requestPointerLock` anywhere!
//   - Direct ZQSD / WASD (AZERTY & QWERTY via inputManager) + Arrows + Gamepad
//   - Raycasted mouse hover + click-to-interact / click-to-approach
//   - [E] / Gamepad A contextual interact, [R] / Gamepad X overworld spell
//   - Rhythmic Swell Rowing ([Space] / Gamepad A) with ×1..×3 combo, bilge
//     shipping, reef/whirlpool hull cracks, and soft shipwreck trigger
//   - Live Veil pressure, lantern oil, ambient audio mix, and region discovery
// ============================================================================

const SWELL_CYCLE_SEC = 1.45;
const SWELL_SWEET_CENTER = 0.72;

export class Hd2dController {
  private readonly map: ParsedMapData;
  private readonly worldScene: Hd2dWorldScene;
  private readonly pressedCodes = new Set<string>();
  private readonly pressedKeys = new Set<string>();
  private readonly moveOut = { x: 0, z: 0 };
  private readonly hazardSample = {
    forceX: 0,
    forceZ: 0,
    fogDensity: 0,
    rowingPenalty: 0,
    staminaDrainPerSec: 0,
    activeHazardId: null as string | null,
    activeHazardTitle: null as string | null,
    activeHazardKind: null as 'whirlpool' | 'fog_bank' | null,
  };

  private footstepAcc = 0;
  private hudSyncAcc = 0;
  private reefHitCooldown = 0;
  private whirlpoolCrackAcc = 0;
  private lastRegionId = '';
  private prevMode = '';
  private prevZoneId: ZoneId;
  private exitZoneTriggered = false;
  private prevPlayerX = 0;
  private prevPlayerZ = 0;
  private currentPromptTarget: WorldPickTarget | null = null;
  private lastPromptId: string | null = null;
  private moveGoal: { x: number; z: number; interactTarget: WorldPickTarget | null } | null = null;
  private activeHoverTarget: WorldPickTarget | null = null;
  private unsubGamepad: (() => void) | null = null;
  private disposed = false;

  constructor(map: ParsedMapData, worldScene: Hd2dWorldScene) {
    this.map = map;
    this.worldScene = worldScene;
    this.prevPlayerX = runtimeState.player.x;
    this.prevPlayerZ = runtimeState.player.z;
    const store = useGameStore.getState();
    this.prevMode = store.mode;
    this.prevZoneId = map.zoneId;
    this.worldScene.setUiMode(store.screenPhase);
    this.bindInputs();
  }

  private isBlockingUiOpen(): boolean {
    const s = useGameStore.getState();
    return Boolean(
      s.screenPhase !== 'playing' ||
      s.activeNpcId !== null ||
      s.logbookOpen ||
      s.settingsOpen ||
      s.worldMapOpen ||
      s.bountyBoardOpen ||
      s.sanctuaryCraftOpen ||
      s.characterSheetOpen ||
      s.inventoryShopOpen ||
      s.questJournalOpen ||
      s.codexOpen
    );
  }

  private onHudSpellCast = (): void => {
    if (this.disposed || this.isBlockingUiOpen()) return;
    if (useGameStore.getState().mode !== 'EXPLORATION_FOOT') return;
    soundEngine.init();
    this.castOverworldSpell();
  };

  private bindInputs(): void {
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('pab:cast-overworld-spell', this.onHudSpellCast);

    this.unsubGamepad = subscribeGamepadButtons((btn: GamepadButtonName) => {
      if (this.disposed || this.isBlockingUiOpen()) return;
      const mode = useGameStore.getState().mode;
      if (mode !== 'EXPLORATION_FOOT' && mode !== 'EXPLORATION_BOAT') return;

      if (btn === 'A') {
        if (mode === 'EXPLORATION_BOAT') {
          if (this.currentPromptTarget) {
            this.executeTargetInteraction(this.currentPromptTarget);
          } else {
            this.performRowStroke();
          }
        } else {
          this.triggerContextualInteract();
        }
      } else if (btn === 'X') {
        if (mode === 'EXPLORATION_FOOT') {
          this.castOverworldSpell();
        }
      } else if (btn === 'LB') {
        useGameStore.getState().toggleLantern();
        soundEngine.playUiClick();
      } else if (btn === 'Y') {
        useGameStore.getState().useExplorationCidre();
      } else if (btn === 'RT') {
        if (mode === 'EXPLORATION_BOAT') {
          this.performRowStroke();
        }
      }
    });
  }

  private onBlur = (): void => {
    this.pressedCodes.clear();
    this.pressedKeys.clear();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
      return;
    }
    const lower = e.key ? e.key.toLowerCase() : '';
    this.pressedCodes.add(e.code);
    if (lower) this.pressedKeys.add(lower);

    if (this.isBlockingUiOpen() || e.repeat) return;

    const store = useGameStore.getState();
    const mode = store.mode;
    if (mode !== 'EXPLORATION_FOOT' && mode !== 'EXPLORATION_BOAT') return;

    if (matchesActionKey(e, 'interact', store.keyboardLayout)) {
      e.preventDefault();
      this.triggerContextualInteract();
    } else if (matchesActionKey(e, 'spell', store.keyboardLayout)) {
      e.preventDefault();
      if (mode === 'EXPLORATION_FOOT') this.castOverworldSpell();
    } else if (mode === 'EXPLORATION_BOAT' && matchesActionKey(e, 'row', store.keyboardLayout)) {
      e.preventDefault();
      this.performRowStroke();
    } else if (mode === 'EXPLORATION_BOAT' && matchesActionKey(e, 'bail', store.keyboardLayout)) {
      e.preventDefault();
      const bilge = Math.max(0, store.boatBilge - 18);
      runtimeState.boat.waterLevel = bilge;
      store.setBoatMetrics({ bilge });
      soundEngine.playOarSplash('good');
    }

    // Direct keyboard input cancels click-to-move goal
    if (
      matchesActionKey(e, 'move_forward', store.keyboardLayout) ||
      matchesActionKey(e, 'move_backward', store.keyboardLayout) ||
      matchesActionKey(e, 'move_left', store.keyboardLayout) ||
      matchesActionKey(e, 'move_right', store.keyboardLayout) ||
      e.code.startsWith('Arrow')
    ) {
      this.moveGoal = null;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const lower = e.key ? e.key.toLowerCase() : '';
    this.pressedCodes.delete(e.code);
    if (lower) this.pressedKeys.delete(lower);
  };

  public handlePointerMove(ndcX: number, ndcY: number): WorldPickTarget | null {
    if (this.isBlockingUiOpen()) {
      this.activeHoverTarget = null;
      this.worldScene.setHoveredTargetId(null);
      return null;
    }
    const mode = useGameStore.getState().mode;
    if (mode !== 'EXPLORATION_FOOT' && mode !== 'EXPLORATION_BOAT') {
      this.activeHoverTarget = null;
      this.worldScene.setHoveredTargetId(null);
      return null;
    }
    const hit = this.worldScene.pickWorldTarget(ndcX, ndcY);
    if (hit && this.isTargetCurrentlyVisible(hit)) {
      this.activeHoverTarget = hit;
      this.worldScene.setHoveredTargetId(hit.id);
      return hit;
    }
    this.activeHoverTarget = null;
    this.worldScene.setHoveredTargetId(null);
    return null;
  }

  public handlePointerClick(ndcX: number, ndcY: number): boolean {
    if (this.isBlockingUiOpen()) return false;
    const mode = useGameStore.getState().mode;
    if (mode !== 'EXPLORATION_FOOT' && mode !== 'EXPLORATION_BOAT') return false;

    const hit = this.worldScene.pickWorldTarget(ndcX, ndcY);
    if (!hit || !this.isTargetCurrentlyVisible(hit)) return false;

    const px = mode === 'EXPLORATION_BOAT' ? runtimeState.boat.x : runtimeState.player.x;
    const pz = mode === 'EXPLORATION_BOAT' ? runtimeState.boat.z : runtimeState.player.z;
    const dist = Math.hypot(hit.x - px, hit.z - pz);

    soundEngine.init();
    if (dist <= hit.interactRadius + 4.5) {
      this.moveGoal = null;
      this.executeTargetInteraction(hit);
      return true;
    }

    // Smooth click-to-approach
    this.moveGoal = { x: hit.x, z: hit.z, interactTarget: hit };
    return true;
  }

  public getActiveHoverTarget(): WorldPickTarget | null {
    return this.activeHoverTarget;
  }

  public getActivePromptTargetId(): string | null {
    return this.currentPromptTarget?.id ?? null;
  }

  private isTargetCurrentlyVisible(t: WorldPickTarget): boolean {
    const s = useGameStore.getState();
    if (t.kind === 'forage' && t.forageId && s.harvestedForageIds.includes(t.forageId)) return false;
    if (
      t.kind === 'salvage' &&
      t.salvageId &&
      s.claimedSeaSalvageIds.includes(t.salvageId as (typeof s.claimedSeaSalvageIds)[number])
    ) {
      return false;
    }
    if (t.kind === 'secret' && t.secretId && s.unlockedSecretIds.includes(t.secretId)) return false;
    if (t.kind === 'encounter' && t.encounterId === 'skirmish_dolmen' && s.skirmishDolmenCleared) return false;
    if (t.kind === 'encounter' && t.encounterId === 'boss_sonneur' && s.bossDefeated) return false;
    if (t.kind === 'encounter' && t.encounterId === 'sea_guardian' && s.seaGuardianCleared) return false;
    if (t.kind === 'encounter' && t.encounterId === 'pen_hir_seal' && s.penHirCleared) return false;
    if (
      t.kind === 'encounter' &&
      t.encounterId &&
      s.purifiedWaysides.includes(t.encounterId as EncounterSiteId)
    ) {
      return false;
    }
    return true;
  }

  private triggerContextualInteract(): void {
    if (!this.currentPromptTarget) return;
    soundEngine.init();
    this.executeTargetInteraction(this.currentPromptTarget);
  }

  private executeTargetInteraction(t: WorldPickTarget): void {
    const store = useGameStore.getState();
    if (!this.isTargetCurrentlyVisible(t)) return;

    if (t.kind === 'npc' && t.npcId) {
      soundEngine.playUiClick();
      store.openNpcDialogue(t.npcId);
    } else if (t.kind === 'service') {
      soundEngine.playUiClick();
      if (t.npcId) store.openNpcDialogue(t.npcId);
      else store.openSanctuaryCraft('katell');
    } else if (t.kind === 'exit_zone' && t.targetZoneId) {
      if (this.exitZoneTriggered) return;
      this.exitZoneTriggered = true;
      soundEngine.playPageTurn();
      const ok = store.travelToZone(t.targetZoneId);
      if (!ok) this.exitZoneTriggered = false;
    } else if (t.kind === 'stele' && t.steleId) {
      const def = LORE_STELES.find((st) => st.id === t.steleId);
      const alreadyRead = store.readSteles.includes(t.steleId as LoreSteleId);
      store.markSteleRead(t.steleId as LoreSteleId);
      soundEngine.playArcaneDiscovery(!alreadyRead);
      if (def) {
        store.pushToast(`${def.title} : ${def.excerpt}`, 'cyan');
      } else {
        store.pushToast('Stèle ancienne déchiffrée.', 'cyan');
      }
    } else if ((t.kind === 'exit' || t.kind === 'plate' || t.kind === 'vista') && t.plateId) {
      soundEngine.playPageTurn();
      store.enterScenePlate(t.plateId as PlateId);
    } else if (t.kind === 'pier' && t.pierId) {
      const pierObj = this.map.getGameplayObjectByName(t.pierId);
      if (store.mode === 'EXPLORATION_FOOT') {
        const dockX = typeof pierObj?.properties.dockX === 'number' ? pierObj.properties.dockX : t.x + 6;
        const dockZ = typeof pierObj?.properties.dockZ === 'number' ? pierObj.properties.dockZ : t.z;
        if (this.map.isNavigableBoat(dockX, dockZ)) {
          runtimeState.boat.x = dockX;
          runtimeState.boat.z = dockZ;
        }
        runtimeState.boat.vx = 0;
        runtimeState.boat.vz = 0;
        soundEngine.playOarSplash('good');
        store.boardBoat();
      } else {
        // Return cleanly to walkable pier tile
        store.dockBoat(t.pierId as PierId);
        if (pierObj) {
          runtimeState.player.x = pierObj.x;
          runtimeState.player.z = pierObj.z;
          runtimeState.player.y = this.map.getSampledHeightM(pierObj.x, pierObj.z);
        }
        soundEngine.playFootstep('wood', false);
      }
    } else if (t.kind === 'forage' && t.forageId) {
      soundEngine.playArcaneDiscovery(false);
      store.harvestForageNode(t.forageId);
    } else if (t.kind === 'salvage' && t.salvageId) {
      soundEngine.playArcaneDiscovery(true);
      store.claimSeaSalvage(t.salvageId as never);
    } else if (t.kind === 'secret' && t.secretId) {
      const secretDef = getWorldSecretById(t.secretId);
      if (secretDef?.kind === 'standing_stones') {
        if (t.stoneIndex !== undefined) {
          this.handleStandingStoneAttune(secretDef, t.stoneIndex);
        } else {
          soundEngine.playUiClick();
          store.pushToast(secretDef.riddleHint, 'cyan');
        }
      } else if (secretDef?.kind === 'fractured_cairn' || t.secretId.includes('cairn')) {
        store.pushToast('Brisez ce cairn fissuré avec votre sort [R] !', 'amber');
      } else if (secretDef?.kind === 'spectral_cache' || t.secretId.includes('spectral_cache')) {
        const revealed = store.revealedSecretIds.includes(t.secretId);
        const dist = Math.hypot(t.x - runtimeState.player.x, t.z - runtimeState.player.z);
        const revealR = secretDef?.kind === 'spectral_cache' ? secretDef.lanternRevealRadius : 14;
        if (revealed || (store.lanternOn && store.lanternOil > 0 && dist < revealR)) {
          soundEngine.playArcaneDiscovery(true);
          store.unlockWorldSecret(t.secretId);
        } else {
          store.pushToast('Allumez la lanterne [F] ou lancez [R] pour révéler la cache.', 'cyan');
        }
      }
    } else if (t.kind === 'encounter') {
      soundEngine.playPageTurn();
      if (t.encounterId === 'sea_guardian') {
        store.triggerSeaGuardianBattle();
      } else if (t.encounterId === 'boss_sonneur') {
        store.startBattle('boss', 'boss_sonneur');
      } else if (
        t.encounterId === 'pen_hir_sea_ambush' ||
        t.encounterId === 'pen_hir_wayside_1' ||
        t.encounterId === 'pen_hir_seal'
      ) {
        store.startBattle('pen_hir', t.encounterId as EncounterSiteId);
      } else if (t.encounterId === 'skirmish_dolmen') {
        store.startBattle('skirmish_dolmen', 'skirmish_dolmen');
      } else if (t.encounterId) {
        store.startWaysideBattle(t.encounterId as EncounterSiteId);
      } else {
        store.startBattle('skirmish_dolmen', 'skirmish_dolmen');
      }
    }
  }

  private handleStandingStoneAttune(
    secretDef: StandingStonesSecretDef,
    stoneIndex: 0 | 1 | 2
  ): void {
    const store = useGameStore.getState();
    const stone = secretDef.stones[stoneIndex];
    const outcome = store.attuneStandingStone(secretDef.id, stoneIndex);
    if (outcome === 'completed') {
      soundEngine.playMenhirAwaken();
      store.addLogbookEntry({
        id: secretDef.loreEntry.id,
        title: secretDef.loreEntry.title,
        summary: secretDef.loreEntry.excerpt,
        category: 'ritual',
      });
    } else if (outcome === 'progress') {
      const step = useGameStore.getState().standingStoneProgress[secretDef.id]?.length ?? 1;
      soundEngine.playRuneChime(step, true);
      store.pushToast(
        `Pierre accordée (${step}/${secretDef.attuneOrder.length}) : ${stone?.glyphName ?? 'Glyphe'} !`,
        'cyan'
      );
    } else if (outcome === 'reset') {
      soundEngine.playUiClick();
      store.pushToast(`Dissonance ! L'ordre se réinitialise. ${secretDef.riddleHint}`, 'amber');
    }
  }

  private castOverworldSpell(): void {
    const store = useGameStore.getState();
    // Note: gameStore.triggerOverworldSpell() handles barde-tisseur Veil -12 calm (NO free HP heal!)
    const res = store.triggerOverworldSpell();
    if (!res.triggered) return;

    soundEngine.playSpell(store.classId);
    runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.38);

    const px = runtimeState.player.x;
    const pz = runtimeState.player.z;
    let nearestStoneHit: { secretDef: StandingStonesSecretDef; stoneIndex: 0 | 1 | 2; d: number } | null = null;

    for (const t of this.worldScene.pickTargets) {
      if (t.kind !== 'secret' || !t.secretId) continue;
      if (store.unlockedSecretIds.includes(t.secretId)) continue;

      const secretDef = getWorldSecretById(t.secretId);
      const d = Math.hypot(t.x - px, t.z - pz);

      // 0. Attune nearest standing stone if within spell pulse radius
      if (secretDef?.kind === 'standing_stones' && t.stoneIndex !== undefined && d <= 7.5) {
        if (!nearestStoneHit || d < nearestStoneHit.d) {
          nearestStoneHit = { secretDef, stoneIndex: t.stoneIndex, d };
        }
        continue;
      }

      // 1. Shatter any nearby fractured cairn (`cairn_menhir`, `cairn_pen_hir`, etc.)
      if (secretDef?.kind === 'fractured_cairn' || t.secretId.includes('cairn')) {
        const shatterR =
          secretDef?.kind === 'fractured_cairn' ? Math.max(14.0, secretDef.shatterRadius) : 14.0;
        if (d <= shatterR) {
          soundEngine.playArcaneDiscovery(true);
          store.unlockWorldSecret(t.secretId);
        }
      } else if (secretDef?.kind === 'spectral_cache' || t.secretId.includes('spectral_cache')) {
        // 2. Reveal spectral cache (`spectral_cache_chapel`, `spectral_cache_pen_hir`, etc.)
        const revealR =
          secretDef?.kind === 'spectral_cache' ? Math.max(22.0, secretDef.spellRevealRadius) : 22.0;
        if (d <= revealR) {
          if (!useGameStore.getState().revealedSecretIds.includes(t.secretId)) {
            const secretId = t.secretId;
            useGameStore.setState((s) => ({
              revealedSecretIds: s.revealedSecretIds.includes(secretId)
                ? s.revealedSecretIds
                : [...s.revealedSecretIds, secretId],
            }));
          }
          // Ombrier du Yeun [R] instant spectral cache reveal + unlock with +1 Essence class bonus
          if (
            store.classId === 'ombrier-yeun' &&
            secretDef?.favoredClassId === 'ombrier-yeun' &&
            secretDef.favoredInstantReveal
          ) {
            soundEngine.playArcaneDiscovery(true);
            store.unlockWorldSecret(t.secretId);
          } else {
            soundEngine.playArcaneDiscovery(false);
            store.pushToast('Votre sort dévoile la Cache Spectrale ! Approchez [E].', 'cyan');
          }
        }
      }
    }

    if (nearestStoneHit) {
      this.handleStandingStoneAttune(nearestStoneHit.secretDef, nearestStoneHit.stoneIndex);
    }
  }

  private performRowStroke(): void {
    const store = useGameStore.getState();
    const cls = CHARACTER_CLASSES[store.classId];
    const phase = runtimeState.boat.swellPhase;
    const tol = (cls?.stats.rowingTolerance ?? 1.0) * (store.havreUpgrades.stormOars ? 1.32 : 1.0);
    const diff = Math.abs(phase - SWELL_SWEET_CENTER);

    let quality: 'perfect' | 'good' | 'miss' = 'miss';
    let nextCombo = store.swellCombo;
    let bilgeDelta = 0;

    if (diff <= 0.115 * tol) {
      quality = 'perfect';
      nextCombo = Math.min(3, nextCombo + 1);
      runtimeState.boat.oarStrokeBoost = Math.min(2.2, 1.15 + nextCombo * 0.34);
      bilgeDelta = -12;
    } else if (diff <= 0.24 * tol) {
      quality = 'good';
      nextCombo = Math.max(1, nextCombo);
      runtimeState.boat.oarStrokeBoost = Math.min(1.65, 0.8 + nextCombo * 0.22);
      bilgeDelta = -4;
    } else {
      quality = 'miss';
      nextCombo = 0;
      runtimeState.boat.oarStrokeBoost = 0.25;
      bilgeDelta = 10;
    }

    runtimeState.boat.lastRowResult = quality;
    runtimeState.boat.lastRowTimer = 0.7;
    this.worldScene.triggerRowStroke();
    const nextBilge = Math.max(0, Math.min(100, store.boatBilge + bilgeDelta));
    runtimeState.boat.waterLevel = nextBilge;

    soundEngine.playOarSplash(quality);
    store.setBoatMetrics({
      swellCombo: nextCombo,
      bilge: nextBilge,
      rowFeedback: quality,
      swellPhase: phase,
    });

    if (nextBilge >= 100) {
      store.triggerSoftShipwreck();
    }
  }

  public update(dt: number, elapsedSec: number): void {
    const store = useGameStore.getState();
    this.worldScene.setUiMode(store.screenPhase);
    const mode = store.mode;
    const isExploring = mode === 'EXPLORATION_FOOT' || mode === 'EXPLORATION_BOAT';
    const jumped =
      Math.hypot(runtimeState.player.x - this.prevPlayerX, runtimeState.player.z - this.prevPlayerZ) > 5.0;

    if (mode !== this.prevMode || this.map.zoneId !== this.prevZoneId || jumped) {
      this.currentPromptTarget = null;
      this.moveGoal = null;
      this.activeHoverTarget = null;
      this.worldScene.setHoveredTargetId(null);
      if (this.lastPromptId !== null || store.interactPrompt !== null) {
        this.lastPromptId = null;
        store.setInteractPrompt(null);
      }
      this.prevMode = mode;
      this.prevZoneId = this.map.zoneId;
    }
    this.prevPlayerX = runtimeState.player.x;
    this.prevPlayerZ = runtimeState.player.z;

    if (this.isBlockingUiOpen() || !isExploring) {
      this.currentPromptTarget = null;
      this.moveGoal = null;
      if (this.lastPromptId !== null) {
        this.lastPromptId = null;
        store.setInteractPrompt(null);
      }
      return;
    }

    const gp = pollGamepadFrame();
    getMovementVectorFromKeys(this.pressedCodes, this.pressedKeys, store.keyboardLayout, this.moveOut, true);
    let inX = this.moveOut.x;
    let inFwd = this.moveOut.z;
    if (gp.connected) {
      if (Math.abs(gp.moveX) > 0.05) inX = gp.moveX;
      if (Math.abs(gp.moveY) > 0.05) inFwd = gp.moveY;
    }
    const inputMag = Math.hypot(inX, inFwd);
    if (inputMag > 1) {
      inX /= inputMag;
      inFwd /= inputMag;
    }
    if (inputMag > 0.1) {
      this.moveGoal = null;
    }

    const { thunderJustTriggered } = store.tickAtmosphere(dt, this.map.zoneId);
    if (thunderJustTriggered) {
      this.worldScene.notifyThunder();
    }

    this.reefHitCooldown = Math.max(0, this.reefHitCooldown - dt);

    if (mode === 'EXPLORATION_FOOT') {
      this.updateFoot(dt, inX, inFwd, gp.ltValue > 0.45);
    } else {
      this.updateBoat(dt, elapsedSec, inX, inFwd);
    }

    this.updateAtmosphereAndPrompts(dt, elapsedSec);
  }

  private updateFoot(dt: number, inX: number, inFwd: number, gpSprint: boolean): void {
    const store = useGameStore.getState();
    const cls = CHARACTER_CLASSES[store.classId];
    const sprint =
      gpSprint ||
      this.pressedCodes.has('ShiftLeft') ||
      this.pressedCodes.has('ShiftRight');

    let dirX = inX;
    let dirZ = -inFwd; // Screen-up matches -Z in oblique camera!

    if (this.moveGoal && Math.hypot(dirX, dirZ) < 0.05) {
      const gx = this.moveGoal.x - runtimeState.player.x;
      const gz = this.moveGoal.z - runtimeState.player.z;
      const gd = Math.hypot(gx, gz);
      const stopR = this.moveGoal.interactTarget ? this.moveGoal.interactTarget.interactRadius * 0.72 : 1.0;
      if (gd <= stopR) {
        const target = this.moveGoal.interactTarget;
        this.moveGoal = null;
        if (target) this.executeTargetInteraction(target);
      } else {
        dirX = gx / gd;
        dirZ = gz / gd;
      }
    }

    const mag = Math.hypot(dirX, dirZ);
    const maxSpeed = sprint ? cls.stats.sprintSpeed * 1.15 : cls.stats.moveSpeed * 1.25;
    const targetVx = mag > 0.01 ? dirX * maxSpeed : 0;
    const targetVz = mag > 0.01 ? dirZ * maxSpeed : 0;

    const p = runtimeState.player;
    p.vx += (targetVx - p.vx) * Math.min(1, dt * 14);
    p.vz += (targetVz - p.vz) * Math.min(1, dt * 14);
    p.speed = Math.hypot(p.vx, p.vz);

    const candX = p.x + p.vx * dt;
    const candZ = p.z + p.vz * dt;
    if (this.map.isWalkableFoot(candX, p.z, p.x, p.z)) {
      p.x = candX;
    } else {
      p.vx = 0;
    }
    if (this.map.isWalkableFoot(p.x, candZ, p.x, p.z)) {
      p.z = candZ;
    } else {
      p.vz = 0;
    }

    p.y = this.map.getSampledHeightM(p.x, p.z);
    if (p.speed > 0.3) {
      p.facing = Math.atan2(p.vx, p.vz);
      p.yaw = p.facing;
      this.footstepAcc += dt * (sprint ? 3.5 : 2.35);
      if (this.footstepAcc >= 1.0) {
        this.footstepAcc = 0;
        soundEngine.playFootstep(this.map.getSurfaceType(p.x, p.z), sprint);
      }
    }
  }

  private updateBoat(dt: number, elapsedSec: number, inX: number, inFwd: number): void {
    const store = useGameStore.getState();
    const b = runtimeState.boat;

    // Live rhythmic swell phase (0..1)
    b.swellPhase = (b.swellPhase + dt / SWELL_CYCLE_SEC) % 1.0;
    b.oarStrokeBoost = Math.max(0, b.oarStrokeBoost - dt * 0.92);
    if (b.lastRowTimer > 0) {
      b.lastRowTimer = Math.max(0, b.lastRowTimer - dt);
      if (b.lastRowTimer <= 0) b.lastRowResult = '';
    }

    let dirX = inX;
    let dirZ = -inFwd;
    if (this.moveGoal && Math.hypot(dirX, dirZ) < 0.05) {
      const gx = this.moveGoal.x - b.x;
      const gz = this.moveGoal.z - b.z;
      const gd = Math.hypot(gx, gz);
      const stopR = this.moveGoal.interactTarget ? this.moveGoal.interactTarget.interactRadius * 0.8 : 2.0;
      if (gd <= stopR) {
        const target = this.moveGoal.interactTarget;
        this.moveGoal = null;
        if (target) this.executeTargetInteraction(target);
      } else {
        dirX = gx / gd;
        dirZ = gz / gd;
      }
    }

    // Evaluate zone-filtered sea hazards (whirlpool & fog bank)
    evaluateSeaHazardsAt(b.x, b.z, elapsedSec, this.hazardSample, this.map.zoneId);
    runtimeState.seaFogDensity = this.hazardSample.fogDensity;

    // Also evaluate TMJ whirlpool pull if closer
    let inWhirlpool = this.hazardSample.activeHazardKind === 'whirlpool';
    let pullFx = this.hazardSample.forceX;
    let pullFz = this.hazardSample.forceZ;
    for (const fx of this.map.lightsFx) {
      if (fx.kind === 'whirlpool') {
        const dx = fx.x - b.x;
        const dz = fx.z - b.z;
        const d = Math.hypot(dx, dz);
        if (d < fx.radius + 4) {
          inWhirlpool = true;
          const t = 1 - d / (fx.radius + 4);
          const inv = d > 0.4 ? 1 / d : 0;
          pullFx += (dx * inv * 4.2 - dz * inv * 2.8) * t;
          pullFz += (dz * inv * 4.2 + dx * inv * 2.8) * t;
        }
      }
    }

    const driftMul = CHARACTER_CLASSES[store.classId].stats.seaDriftFactor * (store.havreUpgrades.stormOars ? 0.65 : 1.0);
    const comboMult = 1.0 + store.swellCombo * 0.22;
    const baseSpeed = (5.4 + b.oarStrokeBoost * 5.2) * comboMult * (1.0 - this.hazardSample.rowingPenalty * 0.5);

    const tvx = dirX * baseSpeed + pullFx * driftMul;
    const tvz = dirZ * baseSpeed + pullFz * driftMul;
    b.vx += (tvx - b.vx) * Math.min(1, dt * 3.8);
    b.vz += (tvz - b.vz) * Math.min(1, dt * 3.8);
    b.roll += (Math.max(-1, Math.min(1, dirX * 0.65)) - b.roll) * Math.min(1, dt * 5.0);

    const candX = b.x + b.vx * dt;
    const candZ = b.z + b.vz * dt;
    if (this.map.isNavigableBoat(candX, b.z)) {
      b.x = candX;
    } else {
      b.vx *= -0.25;
    }
    if (this.map.isNavigableBoat(b.x, candZ)) {
      b.z = candZ;
    } else {
      b.vz *= -0.25;
    }

    const speed = Math.hypot(b.vx, b.vz);
    if (speed > 0.4) {
      b.yaw = Math.atan2(b.vx, b.vz);
      b.facing = b.yaw;
    }

    // Boat proximity trigger for sea-lane exit_zone beacons (e.g. Pen-Hir -> Crozon return)
    if (!this.exitZoneTriggered) {
      for (const t of this.worldScene.pickTargets) {
        if (t.kind !== 'exit_zone' || !t.targetZoneId) continue;
        if (Math.hypot(t.x - b.x, t.z - b.z) <= 6.2) {
          this.exitZoneTriggered = true;
          soundEngine.playPageTurn();
          const ok = store.travelToZone(t.targetZoneId);
          if (!ok) {
            this.exitZoneTriggered = false;
          } else {
            return;
          }
        }
      }
    }

    // Whirlpool bilge shipping & plank crack
    let bilge = store.boatBilge;
    if (inWhirlpool) {
      bilge = Math.min(100, bilge + dt * 11.5);
      this.whirlpoolCrackAcc += dt;
      if (this.whirlpoolCrackAcc >= 3.2 && this.reefHitCooldown <= 0) {
        this.whirlpoolCrackAcc = 0;
        this.reefHitCooldown = 1.6;
        soundEngine.playHullCrack();
        runtimeState.camera.shake = 0.55;
        store.damageBoatHull(1);
        return;
      }
    } else {
      this.whirlpoolCrackAcc = 0;
      bilge = Math.max(0, bilge - dt * 1.1);
    }

    // Reef collisions from TMJ lights_fx
    if (this.reefHitCooldown <= 0) {
      for (const fx of this.map.lightsFx) {
        if (fx.kind !== 'reef') continue;
        const dx = b.x - fx.x;
        const dz = b.z - fx.z;
        const dist = Math.hypot(dx, dz);
        if (dist < Math.max(3.8, fx.radius * 0.65)) {
          this.reefHitCooldown = 1.5;
          const inv = dist > 0.1 ? 1 / dist : 1;
          b.vx = dx * inv * 6.5;
          b.vz = dz * inv * 6.5;
          bilge = Math.min(100, bilge + 18);
          runtimeState.camera.shake = 0.65;
          soundEngine.playHullCrack();
          store.setBoatMetrics({ bilge });
          store.damageBoatHull(1);
          return;
        }
      }
    }

    runtimeState.boat.waterLevel = bilge;
    this.hudSyncAcc += dt;
    if (this.hudSyncAcc >= 0.065) {
      this.hudSyncAcc = 0;
      store.setBoatMetrics({
        bilge,
        speedKnots: Math.round(speed * 1.45 * 10) / 10,
        swellPhase: b.swellPhase,
        rowFeedback: b.lastRowResult,
      });
      if (bilge >= 100) {
        store.triggerSoftShipwreck();
      }
    }
  }

  private updateAtmosphereAndPrompts(dt: number, elapsedSec: number): void {
    const store = useGameStore.getState();
    const isBoat = store.mode === 'EXPLORATION_BOAT';
    const px = isBoat ? runtimeState.boat.x : runtimeState.player.x;
    const pz = isBoat ? runtimeState.boat.z : runtimeState.player.z;

    // 1. Region discovery & ambience mixing
    const region = getWorldRegion(this.map.zoneId, px, pz);
    if (region.id !== this.lastRegionId) {
      this.lastRegionId = region.id;
      store.discoverRegion(region.id);
      soundEngine.setAmbienceMix(region.defaultAmbience);
    }

    // 1b. Hidden cove proximity discovery (`HIDDEN_COVES`)
    for (let i = 0; i < HIDDEN_COVES.length; i++) {
      const cove = HIDDEN_COVES[i];
      if (cove.zoneId !== this.map.zoneId) continue;
      if (store.discoveredCoveIds.includes(cove.id)) continue;
      if (Math.hypot(cove.x - px, cove.z - pz) <= cove.discoveryRadius) {
        if (store.discoverHiddenCove(cove.id)) {
          soundEngine.playArcaneDiscovery(true);
          store.addLogbookEntry({
            id: cove.loreEntry.id,
            title: cove.loreEntry.title,
            summary: cove.loreEntry.excerpt,
            category: 'navigation',
          });
        }
      }
    }

    // 2. Veil pressure & lantern oil economy (nighttime halves sanctuary calm & deepens unlit darkness)
    const isNight = getDayPhase(runtimeState.atmosphere.worldTimeHours) === 'nuit';
    const inKerYs = this.map.zoneId === 'crozon_rade' && region.id === 'hamlet' && !isBoat;
    if (inKerYs) {
      if (store.veilPressure > 0) {
        store.adjustVeilPressure(-dt * (isNight ? 2.25 : 4.5));
      }
      if (store.lanternOil < 100) {
        store.refillLanternOil(dt * 26);
      }
    } else {
      const inFog = runtimeState.seaFogDensity > 0.15;
      const unlitPenalty = store.lanternOn ? 0 : isNight ? 1.1 : 0.55;
      const veilRate = (isBoat ? 0.72 : 0.40) + (inFog ? 1.85 : 0) + unlitPenalty;
      if (elapsedSec % 1.0 < dt * 1.05) {
        store.adjustVeilPressure(veilRate);
      }
      if (store.lanternOn) {
        store.consumeLanternOil(dt * (isBoat ? 0.95 : 0.65));
      }
    }

    // 3. Nearest contextual interact prompt
    let best: WorldPickTarget | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.worldScene.pickTargets.length; i++) {
      const t = this.worldScene.pickTargets[i];
      if (!this.isTargetCurrentlyVisible(t)) continue;
      // In boat, allow piers, salvage, exit_zone beacons, and sea_battle encounters
      if (
        isBoat &&
        t.kind !== 'pier' &&
        t.kind !== 'salvage' &&
        t.kind !== 'exit_zone' &&
        t.plateId !== 'sea_battle' &&
        t.encounterId !== 'sea_guardian'
      ) {
        continue;
      }
      const d = Math.hypot(t.x - px, t.z - pz);
      if (d <= t.interactRadius && d < bestDist) {
        best = t;
        bestDist = d;
      }
    }

    this.currentPromptTarget = best;
    const nextId = best?.id ?? null;
    if (nextId !== this.lastPromptId) {
      this.lastPromptId = nextId;
      if (best) {
        const sub =
          best.kind === 'pier'
            ? isBoat
              ? best.pierId === 'pier_ker_ys'
                ? 'Accoster & banquer la cargaison'
                : 'Accoster sur la cale'
              : 'Embarquer en barque'
            : best.kind === 'npc'
              ? 'Parler / Joute verbale'
              : best.kind === 'encounter'
                ? 'Engager le combat'
                : best.kind === 'exit_zone'
                  ? "Lever l'ancre"
                  : best.kind === 'stele'
                    ? best.steleId && store.readSteles.includes(best.steleId)
                      ? 'Relire la stèle'
                      : 'Lire la stèle'
                    : best.kind === 'exit'
                      ? 'Entrer'
                      : best.kind === 'secret' && best.stoneIndex !== undefined
                        ? 'Accorder la pierre levée [E / R]'
                        : undefined;
        const prompt: InteractPrompt = { id: best.id, label: best.label, sublabel: sub };
        store.setInteractPrompt(prompt);
      } else {
        store.setInteractPrompt(null);
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.onKeyDown);
      window.removeEventListener('keyup', this.onKeyUp);
      window.removeEventListener('blur', this.onBlur);
      window.removeEventListener('pab:cast-overworld-spell', this.onHudSpellCast);
    }
    this.unsubGamepad?.();
    this.unsubGamepad = null;
  }
}
