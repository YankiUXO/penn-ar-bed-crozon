import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CHARACTER_CLASSES } from '../../config/classes';
import {
  DISCOVERABLE_CALVAIRES,
  getWalkableHeight,
  getWorldRegion,
  LORE_STELES,
  type LoreSteleId,
  WAYSIDE_SITES,
  type WaysideSiteId,
  WORLD_LANDMARKS,
} from '../../config/crozonWorld';
import {
  FORAGE_MATERIALS,
  FORAGE_NODES,
} from '../../config/foraging';
import {
  WORLD_SECRETS,
  getWorldSecretById,
  type FracturedCairnSecretDef,
  type SpectralCacheSecretDef,
  type StandingStonesSecretDef,
} from '../../config/worldSecrets';
import {
  BARROW_PORTAL,
  BRASPARTS_BELL_PULL_WORLD,
  BRASPARTS_HERMIT_WORLD,
  COTTAGE_WEST,
  TAVERN_BOUNTY_BOARD_WORLD,
  TAVERN_CHART_TABLE_WORLD,
  TAVERN_HEARTH_WORLD,
  TAVERN_PATRON_KEEPER_WORLD,
  TAVERN_PATRON_SAILOR_WORLD,
  isInsideBraspartsChapel,
  isInsideChapel,
  isInsideTavern,
  resolveCameraSpringArm,
  resolvePlayerMovement,
  type MoveResult,
} from '../../config/worldColliders';
import { runtimeState, useGameStore } from '../../state/gameStore';
import { musicEngine, type MusicContextId } from '../audio/musicEngine';
import { soundEngine } from '../audio/soundEngine';
import {
  getGamepadSnapshot,
  getKeyboardLayout,
  getMovementVectorFromKeys,
  matchesActionKey,
  type MovementVectorOut,
} from '../input/inputManager';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

function resolveRegionMusicContext(region: string, inTavern: boolean): MusicContextId {
  if (inTavern || region === 'hamlet') return 'hamlet_tavern';
  if (region === 'pen_hir') return 'pen_hir';
  if (region === 'yeun_elez') return 'yeun_elez';
  if (region === 'brasparts') return 'brasparts';
  if (region === 'roch_ruz') return 'roch_ruz';
  return 'cove';
}

const BARROW_PORTAL_X = BARROW_PORTAL.x;
const BARROW_PORTAL_Z = BARROW_PORTAL.z;

export function useTpsController(): void {
  const { camera, gl } = useThree();

  const codesRef = useRef<Set<string>>(new Set());
  const keysRef = useRef<Set<string>>(new Set());
  const leftBtnRef = useRef({
    down: false,
    dragging: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
  });
  const rightBtnRef = useRef({
    down: false,
    lastX: 0,
    lastY: 0,
  });

  const velRef = useRef({ x: 0, z: 0 });
  const manualOrbitCooldownRef = useRef<number>(0);

  const staminaRef = useRef<number>(useGameStore.getState().stamina);
  const lastClassRef = useRef<string>(useGameStore.getState().classId);
  const hudSyncAccumRef = useRef<number>(0);
  const regionAmbienceAccumRef = useRef<number>(0);
  const autoSaveAccumRef = useRef<number>(0);
  const movedTutAccumRef = useRef<number>(0);
  const prevCidreCountRef = useRef<number>(useGameStore.getState().consumables.cidre_ker_ys);
  const seenShrineToastsRef = useRef<Set<string>>(new Set());
  const dodgeDirRef = useRef({ x: 0, z: -1 });
  const moveInputScratchRef = useRef<MovementVectorOut>({ x: 0, z: 0 });

  // Reusable vectors & solver scratch structs — zero allocations in useFrame
  const camTargetPosRef = useRef(new THREE.Vector3());
  const camResolvedRef = useRef(new THREE.Vector3());
  const camLookAtRef = useRef(new THREE.Vector3());
  const camCurrentLookRef = useRef(new THREE.Vector3());
  const camArmDistRef = useRef<number>(5.5);
  const camInitRef = useRef(false);
  const moveOutRef = useRef<MoveResult>({
    x: 0,
    y: 0,
    z: 0,
    blocked: false,
    onStructure: false,
    onPier: false,
    onBridge: false,
    pierId: null,
  });

  const performDodge = () => {
    const store = useGameStore.getState();
    if (
      store.screenPhase !== 'playing' ||
      store.endingClimaxActive ||
      store.mode !== 'FOOT' ||
      store.logbookOpen ||
      store.settingsOpen ||
      store.worldMapOpen ||
      store.bountyBoardOpen ||
      store.sanctuaryCraftOpen ||
      store.beaconCutsceneActive ||
      store.braspartsBellCutsceneActive
    ) {
      return;
    }

    const p = runtimeState.player;
    if (p.action === 'dodge' || p.action === 'spell') return;

    const cost = 18;
    if (staminaRef.current < 12) return;
    staminaRef.current = Math.max(0, staminaRef.current - cost);

    const mv = getMovementVectorFromKeys(
      codesRef.current,
      keysRef.current,
      getKeyboardLayout(),
      moveInputScratchRef.current,
      false
    );
    const gp = getGamepadSnapshot();
    const inX = Math.abs(mv.x) > 0.01 ? mv.x : gp.connected ? gp.moveX : 0;
    const inZ = Math.abs(mv.z) > 0.01 ? mv.z : gp.connected ? gp.moveY : 0;

    const camYaw = runtimeState.camera.yaw;
    const fwdX = -Math.sin(camYaw);
    const fwdZ = -Math.cos(camYaw);
    const rightX = Math.cos(camYaw);
    const rightZ = -Math.sin(camYaw);

    let dx = fwdX * inZ + rightX * inX;
    let dz = fwdZ * inZ + rightZ * inX;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) {
      dx = -Math.sin(p.yaw);
      dz = -Math.cos(p.yaw);
    } else {
      dx /= len;
      dz /= len;
    }

    dodgeDirRef.current.x = dx;
    dodgeDirRef.current.z = dz;
    p.yaw = Math.atan2(-dx, -dz);
    p.action = 'dodge';
    p.actionTimer = 0.42;
    p.invulnTimer = 0.42;
    soundEngine.playSwing(false);
  };

  const performExplorationSpell = () => {
    const store = useGameStore.getState();
    if (
      store.screenPhase !== 'playing' ||
      store.endingClimaxActive ||
      store.mode !== 'FOOT' ||
      store.logbookOpen ||
      store.settingsOpen ||
      store.worldMapOpen ||
      store.bountyBoardOpen ||
      store.sanctuaryCraftOpen ||
      store.beaconCutsceneActive ||
      store.braspartsBellCutsceneActive
    ) {
      return;
    }

    const p = runtimeState.player;
    if (p.spellCooldownTimer > 0) return;

    const result = store.triggerOverworldSpell();
    if (!result.triggered) return;

    p.spellCooldownTimer = Math.max(0.5, store.overworldSpellCooldown);
    p.yaw = runtimeState.camera.yaw;

    if (result.shatteredSecretIds.length > 0) {
      runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.45);
      soundEngine.playHitStopPunch(true);
      soundEngine.playArcaneDiscovery(true);
    } else if (result.revealedSecretIds.length > 0) {
      runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.3);
      soundEngine.playArcaneDiscovery(false);
    } else {
      runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.24);
    }

    if (store.classId === 'garde-menhir') {
      p.invulnTimer = Math.max(p.invulnTimer, 1.4);
    } else if (store.classId === 'ombrier-yeun') {
      p.veilVisionTimer = 8.0;
    } else if (store.classId === 'barde-tisseur') {
      store.healPlayer(10);
    } else if (store.classId === 'passeur-ecume') {
      const fwdX = -Math.sin(p.yaw);
      const fwdZ = -Math.cos(p.yaw);
      const pMut = p as { x: number; y: number; z: number };
      const out = resolvePlayerMovement(pMut.x, pMut.z, fwdX * 2.4, fwdZ * 2.4, moveOutRef.current);
      pMut.x = out.x;
      pMut.z = out.z;
      pMut.y = out.y;
    }
  };

  const handleInteract = () => {
    const store = useGameStore.getState();
    if (
      store.screenPhase !== 'playing' ||
      store.endingClimaxActive ||
      store.mode !== 'FOOT' ||
      store.logbookOpen ||
      store.settingsOpen ||
      store.worldMapOpen ||
      store.bountyBoardOpen ||
      store.sanctuaryCraftOpen ||
      store.beaconCutsceneActive ||
      store.braspartsBellCutsceneActive
    ) {
      return;
    }

    const prompt = store.interactPrompt;
    if (!prompt) return;

    store.markTutorialSeen('interact');
    soundEngine.playUiClick();
    if (prompt.id === 'katell') {
      store.openDialogueWithKatell();
    } else if (prompt.id === 'hermit_ronan') {
      store.openDialogueWithHermit();
    } else if (prompt.id === 'brasparts_bell') {
      store.ringBraspartsBell();
    } else if (prompt.id === 'tavern_bounty_board') {
      store.toggleBountyBoard(true);
    } else if (prompt.id === 'sanctuary_craft_tavern' || prompt.id === 'tavern_hearth') {
      store.openSanctuaryCraft('tavern');
      staminaRef.current = store.maxStamina;
    } else if (prompt.id === 'tavern_sea_chart') {
      store.inspectTavernSeaChart();
    } else if (prompt.id === 'tavern_sailor') {
      store.talkToTavernPatron('sailor');
    } else if (prompt.id === 'tavern_keeper') {
      store.talkToTavernPatron('keeper');
    } else if (prompt.id === 'hamlet_signpost') {
      store.fastTravelToCoveOverlook();
    } else if (prompt.id === 'barrow_tumulus') {
      store.startBattle('barrow');
    } else if (prompt.id === 'shrine_pen_hir') {
      store.startBattle('pen_hir');
    } else if (prompt.id === 'shrine_yeun_elez') {
      store.startBattle('yeun_elez');
    } else if (prompt.id === 'shrine_roch_ruz') {
      store.startBattle('roch_ruz');
    } else if (
      prompt.id === 'calvaire_pen_hir' ||
      prompt.id === 'calvaire_yeun' ||
      prompt.id === 'calvaire_brasparts' ||
      prompt.id === 'calvaire_roch_ruz'
    ) {
      store.discoverFastTravel(prompt.id);
      store.toggleWorldMap(true);
    } else if (prompt.id === 'menhir') {
      store.setMode('RITUAL_QTE');
    } else if (prompt.id === 'boss_replay') {
      store.startBattle('boss');
    } else if (prompt.id === 'chapel_altar') {
      store.grantRelic('medaillon_sainte_marine');
    } else if (prompt.id === 'breach') {
      store.startBattle('breach');
    } else if (WAYSIDE_SITES.some((w) => w.id === prompt.id)) {
      store.startWaysideBattle(prompt.id as WaysideSiteId);
    } else if (LORE_STELES.some((s) => s.id === prompt.id)) {
      store.markSteleRead(prompt.id as LoreSteleId);
    } else if (prompt.id === 'boat') {
      store.boardBoat();
    } else if (prompt.id === 'yann') {
      store.openDialogueWithYann();
    } else if (prompt.id.startsWith('forage:')) {
      const nodeId = prompt.id.slice('forage:'.length);
      if (store.harvestForageNode(nodeId)) {
        soundEngine.playArcaneDiscovery(false);
      }
    } else if (prompt.id.startsWith('secret:')) {
      const secretId = prompt.id.slice('secret:'.length);
      const sec = getWorldSecretById(secretId);
      if (sec?.kind === 'fractured_cairn') {
        soundEngine.playMutedBellCreak();
        store.pushToast(sec.activationHint, 'cyan');
      } else if (sec && store.unlockWorldSecret(secretId)) {
        soundEngine.playArcaneDiscovery(true);
      }
    } else if (prompt.id.startsWith('stone:')) {
      const parts = prompt.id.split(':');
      const secretId = parts[1];
      const stoneIdx = Number(parts[2]) as 0 | 1 | 2;
      if (secretId && (stoneIdx === 0 || stoneIdx === 1 || stoneIdx === 2)) {
        const outcome = store.attuneStandingStone(secretId, stoneIdx);
        if (outcome === 'completed') {
          soundEngine.playWaysidePurified();
        } else if (outcome === 'progress') {
          const step = (useGameStore.getState().standingStoneProgress[secretId]?.length ?? 1) - 1;
          soundEngine.playRuneChime(step, true);
        } else if (outcome === 'reset') {
          soundEngine.playMutedBellCreak();
        }
      }
    }
  };

  useEffect(() => {
    const dom = gl.domElement;

    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === dom;
      useGameStore.getState().setPointerLocked(locked);
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onMouseDown = (e: MouseEvent) => {
      const store = useGameStore.getState();
      if (
        store.screenPhase !== 'playing' ||
        store.endingClimaxActive ||
        store.logbookOpen ||
        store.settingsOpen ||
        store.worldMapOpen ||
        store.bountyBoardOpen ||
        store.sanctuaryCraftOpen ||
        store.beaconCutsceneActive ||
        store.braspartsBellCutsceneActive
      ) {
        return;
      }
      if (store.mode !== 'FOOT' && store.mode !== 'BOAT') return;

      soundEngine.init();
      musicEngine.init();

      if (e.button === 0) {
        if (document.pointerLockElement === dom) return;
        leftBtnRef.current = {
          down: true,
          dragging: false,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
        };
      } else if (e.button === 2) {
        rightBtnRef.current = {
          down: true,
          lastX: e.clientX,
          lastY: e.clientY,
        };
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      const store = useGameStore.getState();
      if (
        store.screenPhase !== 'playing' ||
        store.endingClimaxActive ||
        store.logbookOpen ||
        store.settingsOpen ||
        store.worldMapOpen ||
        store.bountyBoardOpen ||
        store.sanctuaryCraftOpen ||
        store.beaconCutsceneActive ||
        store.braspartsBellCutsceneActive
      ) {
        return;
      }
      if (store.mode !== 'FOOT' && store.mode !== 'BOAT') return;

      if (document.pointerLockElement === dom) {
        runtimeState.camera.yaw -= e.movementX * 0.0024;
        runtimeState.camera.pitch = clamp(
          runtimeState.camera.pitch + e.movementY * 0.002,
          -0.25,
          0.85
        );
        manualOrbitCooldownRef.current = 1.6;
        return;
      }

      if (rightBtnRef.current.down) {
        const dx = e.clientX - rightBtnRef.current.lastX;
        const dy = e.clientY - rightBtnRef.current.lastY;
        runtimeState.camera.yaw -= dx * 0.0046;
        runtimeState.camera.pitch = clamp(
          runtimeState.camera.pitch + dy * 0.0036,
          -0.25,
          0.85
        );
        rightBtnRef.current.lastX = e.clientX;
        rightBtnRef.current.lastY = e.clientY;
        manualOrbitCooldownRef.current = 1.6;
        return;
      }

      if (leftBtnRef.current.down) {
        const dxTotal = e.clientX - leftBtnRef.current.startX;
        const dyTotal = e.clientY - leftBtnRef.current.startY;
        if (!leftBtnRef.current.dragging && Math.hypot(dxTotal, dyTotal) > 5) {
          leftBtnRef.current.dragging = true;
        }
        if (leftBtnRef.current.dragging) {
          const dx = e.clientX - leftBtnRef.current.lastX;
          const dy = e.clientY - leftBtnRef.current.lastY;
          runtimeState.camera.yaw -= dx * 0.0042;
          runtimeState.camera.pitch = clamp(
            runtimeState.camera.pitch + dy * 0.0034,
            -0.25,
            0.85
          );
          manualOrbitCooldownRef.current = 1.6;
        }
        leftBtnRef.current.lastX = e.clientX;
        leftBtnRef.current.lastY = e.clientY;
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) {
        const wasClick = leftBtnRef.current.down && !leftBtnRef.current.dragging;
        leftBtnRef.current.down = false;
        leftBtnRef.current.dragging = false;

        if (wasClick && document.pointerLockElement !== dom) {
          const store = useGameStore.getState();
          if (
            store.screenPhase === 'playing' &&
            !store.endingClimaxActive &&
            !store.logbookOpen &&
            !store.settingsOpen &&
            !store.worldMapOpen &&
            !store.bountyBoardOpen &&
            !store.sanctuaryCraftOpen &&
            !store.beaconCutsceneActive &&
            !store.braspartsBellCutsceneActive &&
            (store.mode === 'FOOT' || store.mode === 'BOAT')
          ) {
            dom.requestPointerLock?.();
          }
        }
      } else if (e.button === 2) {
        rightBtnRef.current.down = false;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      codesRef.current.add(e.code);
      if (e.key) {
        keysRef.current.add(e.key.toLowerCase());
      }

      const store = useGameStore.getState();
      if (
        store.screenPhase !== 'playing' ||
        store.endingClimaxActive ||
        store.mode !== 'FOOT' ||
        store.logbookOpen ||
        store.settingsOpen ||
        store.worldMapOpen ||
        store.bountyBoardOpen ||
        store.sanctuaryCraftOpen ||
        store.beaconCutsceneActive ||
        store.braspartsBellCutsceneActive
      ) {
        return;
      }

      if (
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown'
      ) {
        e.preventDefault();
        return;
      }

      if (e.repeat) return;

      const layout = getKeyboardLayout();
      if (matchesActionKey(e, 'dodge', layout)) {
        e.preventDefault();
        performDodge();
      } else if (matchesActionKey(e, 'lantern', layout)) {
        store.toggleLantern();
        soundEngine.playUiClick();
      } else if (matchesActionKey(e, 'spell', layout)) {
        performExplorationSpell();
      } else if (matchesActionKey(e, 'interact', layout)) {
        handleInteract();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      codesRef.current.delete(e.code);
      if (e.key) {
        keysRef.current.delete(e.key.toLowerCase());
      }
    };

    const onBlur = () => {
      codesRef.current.clear();
      keysRef.current.clear();
      leftBtnRef.current.down = false;
      leftBtnRef.current.dragging = false;
      rightBtnRef.current.down = false;
    };

    document.addEventListener('pointerlockchange', onPointerLockChange);
    dom.addEventListener('contextmenu', onContextMenu);
    dom.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    return () => {
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      dom.removeEventListener('contextmenu', onContextMenu);
      dom.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [gl]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const store = useGameStore.getState();

    // Sync stamina reset when class changes
    if (lastClassRef.current !== store.classId) {
      lastClassRef.current = store.classId;
      staminaRef.current = store.maxStamina;
    }

    // Track Cidre usage for contextual tutorial completion (keyboard C or gamepad Y or Logbook)
    const curCidre = store.consumables.cidre_ker_ys;
    if (curCidre < prevCidreCountRef.current) {
      store.markTutorialSeen('cidre');
    }
    prevCidreCountRef.current = curCidre;

    // Decay global spell VFX and camera shake
    if (runtimeState.spellVfx.active) {
      runtimeState.spellVfx.timer -= dt;
      if (runtimeState.spellVfx.timer <= 0) {
        runtimeState.spellVfx.active = false;
        runtimeState.spellVfx.timer = 0;
      }
    }
    if (runtimeState.camera.shake > 0) {
      runtimeState.camera.shake = Math.max(0, runtimeState.camera.shake - dt * 1.45);
    }
    if (runtimeState.menhirPulseTimer > 0) {
      runtimeState.menhirPulseTimer = Math.max(0, runtimeState.menhirPulseTimer - dt);
    }
    if (runtimeState.braspartsBellPulseTimer > 0) {
      runtimeState.braspartsBellPulseTimer = Math.max(0, runtimeState.braspartsBellPulseTimer - dt);
    }

    // Spatial biome soundscape + region discovery + regional dynamic music + belt lantern reveal (~10 Hz)
    regionAmbienceAccumRef.current += dt;
    if (regionAmbienceAccumRef.current >= 0.1) {
      regionAmbienceAccumRef.current = 0;
      const sx = store.mode === 'BOAT' ? runtimeState.boat.x : runtimeState.player.x;
      const sz = store.mode === 'BOAT' ? runtimeState.boat.z : runtimeState.player.z;
      const inTavernNow = store.mode === 'FOOT' && isInsideTavern(sx, sz);
      soundEngine.updateSpatialAmbience(sx, sz, inTavernNow);

      if (
        store.screenPhase === 'playing' &&
        !store.endingClimaxActive &&
        (store.mode === 'FOOT' || store.mode === 'BOAT')
      ) {
        const region = getWorldRegion(sx, sz);
        if (!store.discoveredRegions.includes(region)) {
          store.discoverRegion(region);
        }

        const nextMusicCtx = resolveRegionMusicContext(region, inTavernNow);
        if (musicEngine.getMusicContext() !== nextMusicCtx) {
          musicEngine.setMusicContext(nextMusicCtx);
        }
      }

      if (store.screenPhase === 'playing' && !store.endingClimaxActive && store.mode === 'FOOT') {
        for (let i = 0; i < DISCOVERABLE_CALVAIRES.length; i++) {
          const cal = DISCOVERABLE_CALVAIRES[i];
          if (
            !store.discoveredFastTravel.includes(cal.id) &&
            Math.hypot(sx - cal.x, sz - cal.z) < 20.0
          ) {
            store.discoverFastTravel(cal.id);
          }
        }
        if (
          !store.discoveredFastTravel.includes('pier_penhir') &&
          Math.hypot(sx - WORLD_LANDMARKS.penHirPierTip.x, sz - WORLD_LANDMARKS.penHirPierTip.z) < 14.0
        ) {
          store.discoverFastTravel('pier_penhir');
        }
        if (
          !store.discoveredFastTravel.includes('pier_anse_est') &&
          Math.hypot(sx - WORLD_LANDMARKS.eastPierTip.x, sz - WORLD_LANDMARKS.eastPierTip.z) < 14.0
        ) {
          store.discoverFastTravel('pier_anse_est');
        }

        // V15 Belt Lantern proximity reveal for spectral caches (~9m)
        if (store.lanternOn) {
          for (let i = 0; i < WORLD_SECRETS.length; i++) {
            const sec = WORLD_SECRETS[i];
            if (sec.kind !== 'spectral_cache') continue;
            if (
              store.unlockedSecretIds.includes(sec.id) ||
              store.revealedSecretIds.includes(sec.id)
            ) {
              continue;
            }
            if (Math.hypot(sx - sec.x, sz - sec.z) <= sec.lanternRevealRadius) {
              useGameStore.setState((s) =>
                s.revealedSecretIds.includes(sec.id) || s.unlockedSecretIds.includes(sec.id)
                  ? s
                  : { revealedSecretIds: [...s.revealedSecretIds, sec.id] }
              );
              soundEngine.playArcaneDiscovery(false);
              store.pushToast(
                `Votre lanterne révèle une piste spectrale : ${sec.title} — approchez et fouillez [E] !`,
                'cyan'
              );
            }
          }
        }
      }
    }

    // Pause TPS movement & camera cleanly during non-FOOT modes, Title/ClassSelect/OpeningPan, EndingClimax or Cutscenes
    if (
      store.screenPhase !== 'playing' ||
      store.endingClimaxActive ||
      store.mode !== 'FOOT' ||
      store.beaconCutsceneActive ||
      store.braspartsBellCutsceneActive
    ) {
      camInitRef.current = false;
      velRef.current.x = 0;
      velRef.current.z = 0;
      return;
    }

    const cls = CHARACTER_CLASSES[store.classId];
    const p = runtimeState.player;
    const codes = codesRef.current;
    const keys = keysRef.current;
    const gp = getGamepadSnapshot();
    const controlsBlocked =
      store.logbookOpen ||
      store.settingsOpen ||
      store.worldMapOpen ||
      store.bountyBoardOpen ||
      store.sanctuaryCraftOpen;

    // Timers decay
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);
    if (p.counterWindowTimer > 0) p.counterWindowTimer = Math.max(0, p.counterWindowTimer - dt);
    if (p.spellCooldownTimer > 0) p.spellCooldownTimer = Math.max(0, p.spellCooldownTimer - dt);
    if (p.veilVisionTimer > 0) p.veilVisionTimer = Math.max(0, p.veilVisionTimer - dt);
    if (runtimeState.waysideAmbushGraceTimer > 0) {
      runtimeState.waysideAmbushGraceTimer = Math.max(
        0,
        runtimeState.waysideAmbushGraceTimer - dt
      );
    }
    if (manualOrbitCooldownRef.current > 0) {
      manualOrbitCooldownRef.current = Math.max(0, manualOrbitCooldownRef.current - dt);
    }

    if (p.actionTimer > 0) {
      p.actionTimer -= dt;
      if (p.actionTimer <= 0) {
        p.actionTimer = 0;
        p.action = 'idle';
      }
    }

    // Gamepad discrete exploration actions (A interact, B dodge, X spell, Y cidre, LB lantern)
    if (!controlsBlocked && gp.connected) {
      if (gp.justPressed.A) {
        handleInteract();
      } else if (gp.justPressed.B) {
        performDodge();
      } else if (gp.justPressed.X) {
        performExplorationSpell();
      } else if (gp.justPressed.Y) {
        store.useExplorationCidre();
        store.markTutorialSeen('cidre');
      } else if (gp.justPressed.LB) {
        store.toggleLantern();
        soundEngine.playUiClick();
      }
    }

    // Trackpad-friendly keyboard camera turning via Arrow keys + Gamepad right stick orbit
    if (!controlsBlocked) {
      let yawTurn = 0;
      let pitchTurn = 0;
      if (codes.has('ArrowLeft')) yawTurn += 1;
      if (codes.has('ArrowRight')) yawTurn -= 1;
      if (codes.has('ArrowUp')) pitchTurn -= 1;
      if (codes.has('ArrowDown')) pitchTurn += 1;

      if (gp.connected) {
        if (Math.abs(gp.lookX) > 0.01) yawTurn -= gp.lookX * 1.18;
        if (Math.abs(gp.lookY) > 0.01) pitchTurn += gp.lookY * 1.1;
      }

      if (yawTurn !== 0) {
        runtimeState.camera.yaw += yawTurn * 2.15 * dt;
        manualOrbitCooldownRef.current = 1.4;
      }
      if (pitchTurn !== 0) {
        runtimeState.camera.pitch = clamp(
          runtimeState.camera.pitch + pitchTurn * 1.35 * dt,
          -0.25,
          0.85
        );
        manualOrbitCooldownRef.current = 1.4;
      }
    }

    // Snappy exploration movement with AZERTY/QWERTY + Gamepad left stick
    let targetVx = 0;
    let targetVz = 0;
    let sprinting = false;
    let hasMoveInput = false;
    let strafeInput = 0;
    let forwardInput = 0;

    if (p.action === 'dodge') {
      const dodgeSpeed = (cls.stats.dodgeDistance / 0.42) * 1.15;
      velRef.current.x = dodgeDirRef.current.x * dodgeSpeed;
      velRef.current.z = dodgeDirRef.current.z * dodgeSpeed;
    } else {
      if (!controlsBlocked && p.action !== 'spell') {
        const mv = getMovementVectorFromKeys(
          codes,
          keys,
          getKeyboardLayout(),
          moveInputScratchRef.current,
          false
        );
        let inX = mv.x;
        let inZ = mv.z;

        if (gp.connected && (Math.abs(gp.moveX) > 0.01 || Math.abs(gp.moveY) > 0.01)) {
          inX += gp.moveX;
          inZ += gp.moveY;
        }

        strafeInput = clamp(inX, -1, 1);
        forwardInput = clamp(inZ, -1, 1);

        const rawMag = Math.hypot(inX, inZ);
        if (rawMag > 0.01) {
          hasMoveInput = true;
          const analogScale = Math.min(1, rawMag);
          inX /= rawMag;
          inZ /= rawMag;

          const camYaw = runtimeState.camera.yaw;
          const fwdX = -Math.sin(camYaw);
          const fwdZ = -Math.cos(camYaw);
          const rightX = Math.cos(camYaw);
          const rightZ = -Math.sin(camYaw);

          const dirX = fwdX * inZ + rightX * inX;
          const dirZ = fwdZ * inZ + rightZ * inX;

          const sprintPressed =
            codes.has('ShiftLeft') ||
            codes.has('ShiftRight') ||
            (gp.connected && (gp.buttons.L3 || gp.buttons.RT || gp.buttons.LT));
          const wantsSprint =
            sprintPressed &&
            p.action === 'idle' &&
            staminaRef.current > 2;
          sprinting = wantsSprint;

          const targetSpeed = (wantsSprint ? cls.stats.sprintSpeed : cls.stats.moveSpeed) * analogScale;
          targetVx = dirX * targetSpeed;
          targetVz = dirZ * targetSpeed;

          if (p.action === 'idle') {
            const desiredYaw = Math.atan2(-dirX, -dirZ);
            p.yaw = lerpAngle(p.yaw, desiredYaw, Math.min(1, dt * 16));

            if (
              manualOrbitCooldownRef.current <= 0 &&
              Math.abs(strafeInput) > 0.1 &&
              forwardInput >= -0.1
            ) {
              runtimeState.camera.yaw = lerpAngle(
                runtimeState.camera.yaw,
                desiredYaw,
                Math.min(1, dt * 0.9 * Math.abs(strafeInput))
              );
            }
          }
        }
      }

      const rate = hasMoveInput ? 18 : 24;
      const alpha = 1 - Math.exp(-dt * rate);
      velRef.current.x += (targetVx - velRef.current.x) * alpha;
      velRef.current.z += (targetVz - velRef.current.z) * alpha;

      if (!hasMoveInput && Math.hypot(velRef.current.x, velRef.current.z) < 0.05) {
        velRef.current.x = 0;
        velRef.current.z = 0;
      }
    }

    // Contextual first-time diegetic tutorials: movement & cidre
    if (!controlsBlocked) {
      if (!store.seenTutorials.includes('movement')) {
        if (store.activeTutorialId !== 'movement' && store.activeTutorialId === null) {
          store.triggerTutorial('movement');
        }
        if (hasMoveInput) {
          movedTutAccumRef.current += dt;
          if (movedTutAccumRef.current >= 0.45) {
            store.markTutorialSeen('movement');
          }
        }
      } else if (
        !store.seenTutorials.includes('cidre') &&
        store.hp < store.maxHp * 0.78 &&
        store.consumables.cidre_ker_ys > 0
      ) {
        store.triggerTutorial('cidre');
      }
    }

    const moveVx = velRef.current.x;
    const moveVz = velRef.current.z;

    // Apply movement with sub-stepped MTV depenetration & silky tangential sliding (zero allocations)
    const pPos = p as { x: number; y: number; z: number };
    const stepX = moveVx * dt;
    const stepZ = moveVz * dt;
    if (Math.abs(stepX) > 0.0001 || Math.abs(stepZ) > 0.0001) {
      const prevX = pPos.x;
      const prevZ = pPos.z;
      const res = resolvePlayerMovement(prevX, prevZ, stepX, stepZ, moveOutRef.current);
      pPos.x = res.x;
      pPos.z = res.z;
      pPos.y = res.y;

      const actualVx = (res.x - prevX) / Math.max(dt, 1e-4);
      const actualVz = (res.z - prevZ) / Math.max(dt, 1e-4);
      if (res.blocked) {
        // Blend velocity slightly toward realized tangent so player never stutters or fights walls
        velRef.current.x = actualVx;
        velRef.current.z = actualVz;
      }
      p.vx = actualVx;
      p.vz = actualVz;
      p.speed = Math.hypot(actualVx, actualVz);
    } else {
      const curWalk = getWalkableHeight(pPos.x, pPos.z);
      pPos.y = curWalk.height;
      p.vx = 0;
      p.vz = 0;
      p.speed = 0;
    }

    // Stamina drain & regeneration
    if (sprinting) {
      staminaRef.current = Math.max(0, staminaRef.current - 20 * dt);
    } else if (p.action === 'idle') {
      staminaRef.current = Math.min(store.maxStamina, staminaRef.current + 30 * dt);
    }

    // Context interaction proximity detection (Hamlet -> Barrow -> Cove)
    const distKatell = Math.hypot(
      p.x - WORLD_LANDMARKS.katellPos.x,
      p.z - WORLD_LANDMARKS.katellPos.z
    );
    const distSignpost = Math.hypot(
      p.x - WORLD_LANDMARKS.hamletSignpost.x,
      p.z - WORLD_LANDMARKS.hamletSignpost.z
    );
    const distBarrowPortal = Math.hypot(p.x - BARROW_PORTAL_X, p.z - BARROW_PORTAL_Z);
    const distMenhir = Math.hypot(
      p.x - WORLD_LANDMARKS.menhir.x,
      p.z - WORLD_LANDMARKS.menhir.z
    );
    const distAltar = Math.hypot(
      p.x - WORLD_LANDMARKS.chapelAltar.x,
      p.z - WORLD_LANDMARKS.chapelAltar.z
    );
    const distBreach = Math.hypot(
      p.x - WORLD_LANDMARKS.spectralBreach.x,
      p.z - WORLD_LANDMARKS.spectralBreach.z
    );
    const distBoat = Math.hypot(p.x - runtimeState.boat.x, p.z - runtimeState.boat.z);
    const distBoardPier = Math.hypot(
      p.x - WORLD_LANDMARKS.boardingPierTip.x,
      p.z - WORLD_LANDMARKS.boardingPierTip.z
    );
    const boatNearBoardPier =
      Math.hypot(
        runtimeState.boat.x - WORLD_LANDMARKS.boardingPierTip.x,
        runtimeState.boat.z - WORLD_LANDMARKS.boardingPierTip.z
      ) < 8.5;
    const distChapelPier = Math.hypot(
      p.x - WORLD_LANDMARKS.chapelPierTip.x,
      p.z - WORLD_LANDMARKS.chapelPierTip.z
    );
    const boatNearChapelPier =
      Math.hypot(
        runtimeState.boat.x - WORLD_LANDMARKS.chapelPierTip.x,
        runtimeState.boat.z - WORLD_LANDMARKS.chapelPierTip.z
      ) < 8.5;
    const distPenHirPier = Math.hypot(
      p.x - WORLD_LANDMARKS.penHirPierTip.x,
      p.z - WORLD_LANDMARKS.penHirPierTip.z
    );
    const boatNearPenHirPier =
      Math.hypot(
        runtimeState.boat.x - WORLD_LANDMARKS.penHirPierTip.x,
        runtimeState.boat.z - WORLD_LANDMARKS.penHirPierTip.z
      ) < 8.5;
    const distEastPier = Math.hypot(
      p.x - WORLD_LANDMARKS.eastPierTip.x,
      p.z - WORLD_LANDMARKS.eastPierTip.z
    );
    const boatNearEastPier =
      Math.hypot(
        runtimeState.boat.x - WORLD_LANDMARKS.eastPierTip.x,
        runtimeState.boat.z - WORLD_LANDMARKS.eastPierTip.z
      ) < 8.5;
    const distShrinePenHir = Math.hypot(
      p.x - WORLD_LANDMARKS.penHirEncounter.x,
      p.z - WORLD_LANDMARKS.penHirEncounter.z
    );
    const distShrineYeun = Math.hypot(
      p.x - WORLD_LANDMARKS.yeunEncounter.x,
      p.z - WORLD_LANDMARKS.yeunEncounter.z
    );
    const distShrineRochRuz = Math.hypot(
      p.x - WORLD_LANDMARKS.rochRuzEncounter.x,
      p.z - WORLD_LANDMARKS.rochRuzEncounter.z
    );
    const distYann = Math.hypot(p.x - WORLD_LANDMARKS.yannPos.x, p.z - WORLD_LANDMARKS.yannPos.z);
    const distHermit = Math.hypot(
      p.x - BRASPARTS_HERMIT_WORLD.x,
      p.z - BRASPARTS_HERMIT_WORLD.z
    );
    const distBraspartsBell = Math.hypot(
      p.x - BRASPARTS_BELL_PULL_WORLD.x,
      p.z - BRASPARTS_BELL_PULL_WORLD.z
    );

    // Atmospheric proximity challenge toasts (once per unpurified shrine per session, NO ambush)
    const seenToasts = seenShrineToastsRef.current;
    if (distBreach < 14.0 && !store.breachCleared && !store.relics.includes('goutte_annwn') && !seenToasts.has('breach')) {
      seenToasts.add('breach');
      store.pushToast('La Faille du Dolmen frémit — un Spectre du Voile monte la garde.', 'cyan');
    } else if (distBarrowPortal < 14.0 && !store.barrowCleared && !seenToasts.has('barrow')) {
      seenToasts.add('barrow');
      store.pushToast("Un froid sépulcral s'exhale du Tumulus des Landes.", 'cyan');
    } else if (distShrinePenHir < 14.0 && !store.penHirCleared && !seenToasts.has('pen_hir')) {
      seenToasts.add('pen_hir');
      store.pushToast('Les embruns de Pen-Hir hurlent — un Gardien de Saumure défend la pointe.', 'cyan');
    } else if (distShrineYeun < 14.0 && !store.yeunElezCleared && !seenToasts.has('yeun_elez')) {
      seenToasts.add('yeun_elez');
      store.pushToast('Le gouffre du Youdig bouillonne — une Ombre de la Tourbe émerge.', 'cyan');
    } else if (distShrineRochRuz < 14.0 && !store.rochRuzCleared && !seenToasts.has('roch_ruz')) {
      seenToasts.add('roch_ruz');
      store.pushToast("Le quartz de Roc'h Ruz vibre — la Sentinelle des Cimes vous observe.", 'amber');
    }

    // Closest discoverable Calvaire within 4.0m (opens World Map & ensures unlocked)
    let nearCalvaire: (typeof DISCOVERABLE_CALVAIRES)[number] | null = null;
    let bestCalDist = 4.0;
    for (let i = 0; i < DISCOVERABLE_CALVAIRES.length; i++) {
      const cal = DISCOVERABLE_CALVAIRES[i];
      const d = Math.hypot(p.x - cal.x, p.z - cal.z);
      if (d < bestCalDist) {
        bestCalDist = d;
        nearCalvaire = cal;
      }
    }

    // Closest unread Lore Stele within 3.2m (covers all 10 steles!)
    let nearStele: (typeof LORE_STELES)[number] | null = null;
    let bestSteleDist = 3.2;
    for (let i = 0; i < LORE_STELES.length; i++) {
      const st = LORE_STELES[i];
      if (store.readSteles.includes(st.id)) continue;
      const d = Math.hypot(p.x - st.x, p.z - st.z);
      if (d < bestSteleDist) {
        bestSteleDist = d;
        nearStele = st;
      }
    }

    // Wayside cursed stones & miniature dolmens: <5.0m triggers ambush when unpurified
    let nearWayside: (typeof WAYSIDE_SITES)[number] | null = null;
    let nearWaysidePurified = false;
    let bestWaysideDist = 999;
    const graceActive = runtimeState.waysideAmbushGraceTimer > 0;
    for (let i = 0; i < WAYSIDE_SITES.length; i++) {
      const site = WAYSIDE_SITES[i];
      const d = Math.hypot(p.x - site.x, p.z - site.z);
      const isPurified = store.purifiedWaysides.includes(site.id);
      if (!isPurified && !graceActive && !controlsBlocked && d < site.ringRadius) {
        store.pushToast(`Embuscade : ${site.name} !`, 'danger');
        store.startWaysideBattle(site.id);
        return;
      }
      const promptLimit = isPurified ? 5.2 : 7.4;
      if (d < promptLimit && d < bestWaysideDist) {
        bestWaysideDist = d;
        nearWayside = site;
        nearWaysidePurified = isPurified;
      }
    }

    const insideTavern = isInsideTavern(p.x, p.z);
    let tavernPromptSelected = false;
    if (insideTavern) {
      const distTavernHearth = Math.hypot(
        p.x - TAVERN_HEARTH_WORLD.x,
        p.z - TAVERN_HEARTH_WORLD.z
      );
      const distTavernChart = Math.hypot(
        p.x - TAVERN_CHART_TABLE_WORLD.x,
        p.z - TAVERN_CHART_TABLE_WORLD.z
      );
      const distTavernSailor = Math.hypot(
        p.x - TAVERN_PATRON_SAILOR_WORLD.x,
        p.z - TAVERN_PATRON_SAILOR_WORLD.z
      );
      const distTavernKeeper = Math.hypot(
        p.x - TAVERN_PATRON_KEEPER_WORLD.x,
        p.z - TAVERN_PATRON_KEEPER_WORLD.z
      );
      const distTavernBoard = Math.hypot(
        p.x - TAVERN_BOUNTY_BOARD_WORLD.x,
        p.z - TAVERN_BOUNTY_BOARD_WORLD.z
      );

      let bestDist = 999;
      let bestId:
        | 'sanctuary_craft_tavern'
        | 'tavern_sea_chart'
        | 'tavern_sailor'
        | 'tavern_keeper'
        | 'tavern_bounty_board'
        | null = null;
      if (distTavernHearth < 2.8 && distTavernHearth < bestDist) {
        bestDist = distTavernHearth;
        bestId = 'sanctuary_craft_tavern';
      }
      if (distTavernChart < 2.2 && distTavernChart < bestDist) {
        bestDist = distTavernChart;
        bestId = 'tavern_sea_chart';
      }
      if (distTavernSailor < 2.2 && distTavernSailor < bestDist) {
        bestDist = distTavernSailor;
        bestId = 'tavern_sailor';
      }
      if (distTavernKeeper < 2.3 && distTavernKeeper < bestDist) {
        bestDist = distTavernKeeper;
        bestId = 'tavern_keeper';
      }
      if (distTavernBoard < 2.4 && distTavernBoard < bestDist) {
        bestDist = distTavernBoard;
        bestId = 'tavern_bounty_board';
      }

      if (bestId === 'sanctuary_craft_tavern') {
        tavernPromptSelected = true;
        store.setInteractPrompt({
          id: 'sanctuary_craft_tavern',
          label: '[E] Âtre de la Taverne (Repos & Atelier)',
          sublabel: "L'Ancre d'Ys · Repos, Brassage & Forge Runique",
        });
      } else if (bestId === 'tavern_sea_chart') {
        tavernPromptSelected = true;
        store.setInteractPrompt({
          id: 'tavern_sea_chart',
          label: '[E] Examiner la carte marine',
          sublabel: "L'Ancre d'Ys · Chroniques d'Iroise",
        });
      } else if (bestId === 'tavern_sailor') {
        tavernPromptSelected = true;
        store.setInteractPrompt({
          id: 'tavern_sailor',
          label: '[E] Parler au vieux marin',
          sublabel: "L'Ancre d'Ys · Rumeurs de la côte",
        });
      } else if (bestId === 'tavern_keeper') {
        tavernPromptSelected = true;
        store.setInteractPrompt({
          id: 'tavern_keeper',
          label: "[E] Parler à l'aubergiste",
          sublabel: "L'Ancre d'Ys · Taverne de Ker-Ys",
        });
      } else if (bestId === 'tavern_bounty_board') {
        tavernPromptSelected = true;
        store.setInteractPrompt({
          id: 'tavern_bounty_board',
          label: '[E] Consulter le Tableau des Avis',
          sublabel: "L'Ancre d'Ys · Contrats du Finistère",
        });
      }
    }

    // V15 Overworld proximity scans (zero allocations):
    // 1. Closest unharvested forage node (~2.8m)
    let nearForage: (typeof FORAGE_NODES)[number] | null = null;
    let bestForageDist = 2.8;
    for (let i = 0; i < FORAGE_NODES.length; i++) {
      const node = FORAGE_NODES[i];
      if (store.harvestedForageIds.includes(node.id)) continue;
      const d = Math.hypot(p.x - node.x, p.z - node.z);
      const limit = Math.max(2.8, node.interactRadius);
      if (d <= limit && d < bestForageDist) {
        bestForageDist = d;
        nearForage = node;
      }
    }

    // 2. Closest interactive world secret (revealed spectral_cache, intact fractured_cairn, or standing_stones stone)
    let nearRevealedCache: SpectralCacheSecretDef | null = null;
    let bestCacheDist = 3.0;
    let nearFracturedCairn: FracturedCairnSecretDef | null = null;
    let bestCairnDist = 4.2;
    let nearStoneSecret: StandingStonesSecretDef | null = null;
    let nearStoneIdx: 0 | 1 | 2 = 0;
    let bestStoneDist = 2.6;

    for (let i = 0; i < WORLD_SECRETS.length; i++) {
      const sec = WORLD_SECRETS[i];
      if (store.unlockedSecretIds.includes(sec.id)) continue;

      if (sec.kind === 'spectral_cache') {
        if (!store.revealedSecretIds.includes(sec.id)) continue;
        const d = Math.hypot(p.x - sec.x, p.z - sec.z);
        const limit = Math.max(3.0, sec.interactRadius);
        if (d <= limit && d < bestCacheDist) {
          bestCacheDist = d;
          nearRevealedCache = sec;
        }
      } else if (sec.kind === 'fractured_cairn') {
        const d = Math.hypot(p.x - sec.x, p.z - sec.z);
        if (d <= 4.2 && d < bestCairnDist) {
          bestCairnDist = d;
          nearFracturedCairn = sec;
        }
      } else if (sec.kind === 'standing_stones') {
        for (let sIdx = 0; sIdx < sec.stones.length; sIdx++) {
          const st = sec.stones[sIdx];
          const d = Math.hypot(p.x - (sec.x + st.dx), p.z - (sec.z + st.dz));
          if (d <= 2.6 && d < bestStoneDist) {
            bestStoneDist = d;
            nearStoneSecret = sec;
            nearStoneIdx = st.index;
          }
        }
      }
    }

    const sealsReady = store.penHirCleared && store.yeunElezCleared && store.rochRuzCleared;

    if (tavernPromptSelected) {
      // Tavern prompt already set above
    } else if (distKatell < 4.2) {
      store.setInteractPrompt({
        id: 'katell',
        label: '[E] Parler à Katell la Guérisseuse',
        sublabel: 'Hameau de Ker-Ys · Vitalité & provisions',
      });
    } else if (distBraspartsBell < 3.0) {
      store.setInteractPrompt({
        id: 'brasparts_bell',
        label: store.braspartsBellRung
          ? '[E] Faire retentir le Glas de Brasparts'
          : sealsReady
            ? '[E] Sonner la Cloche du Sanctuaire de Brasparts'
            : '[E] Examiner la Corde du Clocher',
        sublabel: store.braspartsBellRung
          ? 'Sanctuaire éveillé'
          : sealsReady
            ? 'Climax du Finistère · Relique : Écho de Saint-Michel'
            : "Brisez les 3 sceaux (Pen-Hir, Youdig, Roc'h Ruz)",
      });
    } else if (distHermit < 4.2) {
      store.setInteractPrompt({
        id: 'hermit_ronan',
        label: '[E] Parler à Frère Ronan',
        sublabel: 'Mont Saint-Michel de Brasparts · Ermite des Cimes',
      });
    } else if (distSignpost < 3.6) {
      store.setInteractPrompt({
        id: 'hamlet_signpost',
        label: '[E] Poteau : Vers la Crique de Crozon (Voyage rapide)',
        sublabel: 'Rejoindre le Belvédère Côtier',
      });
    } else if (distBarrowPortal < 4.6) {
      store.setInteractPrompt({
        id: 'barrow_tumulus',
        label: '[E] Sonder le Tumulus des Landes',
        sublabel: store.barrowCleared
          ? 'Escarmouche rejouable · Cercle mégalithique'
          : 'Escarmouche · Relique : Torc du Tumulus',
      });
    } else if (distShrinePenHir < 4.5) {
      store.setInteractPrompt({
        id: 'shrine_pen_hir',
        label: '[E] Défier le Revenant de Pen-Hir',
        sublabel: store.penHirCleared
          ? 'Duel rejouable · Pointe de Pen-Hir'
          : 'Relique : Écaille de Pen-Hir',
      });
    } else if (distShrineYeun < 4.5) {
      store.setInteractPrompt({
        id: 'shrine_yeun_elez',
        label: '[E] Sonder le Gouffre du Youdig',
        sublabel: store.yeunElezCleared
          ? 'Duel rejouable · Marais du Yeun Elez'
          : 'Relique : Tourbe du Yeun',
      });
    } else if (distShrineRochRuz < 4.5) {
      store.setInteractPrompt({
        id: 'shrine_roch_ruz',
        label: "[E] Défier la Sentinelle de Roc'h Ruz",
        sublabel: store.rochRuzCleared
          ? "Duel rejouable · Monts d'Arrée"
          : "Relique : Quartz de Roc'h Ruz",
      });
    } else if (nearWayside) {
      store.setInteractPrompt({
        id: nearWayside.id,
        label: nearWaysidePurified
          ? `[E] Raviver : ${nearWayside.name} (Rejouable · sans XP)`
          : `[E] Défier : ${nearWayside.name}`,
        sublabel: nearWaysidePurified
          ? 'Monument purifié · Entraînement sans XP'
          : nearWayside.kind === 'petit_dolmen'
            ? 'Petit Dolmen maudit · Embuscade à 5 m'
            : 'Pierre Maudite · Embuscade à 5 m',
      });
    } else if (nearCalvaire) {
      store.setInteractPrompt({
        id: nearCalvaire.id,
        label: `[E] ${nearCalvaire.title} — Carte du Monde`,
        sublabel: 'Voyage rapide · Finistère',
      });
    } else if (distMenhir < 4.8 && !store.menhirActivated) {
      store.setInteractPrompt({
        id: 'menhir',
        label: '[E] Éveiller le Menhir Runique',
        sublabel: 'Rituel du Voile',
      });
    } else if (distMenhir < 4.8 && store.menhirActivated) {
      store.setInteractPrompt({
        id: 'boss_replay',
        label: '[E] Réveiller le Sonneur Englouti (Boss)',
        sublabel: "Duel en 2 phases · Le Glas d'Ys",
      });
    } else if (distAltar < 2.6 && !store.relics.includes('medaillon_sainte_marine')) {
      store.setInteractPrompt({
        id: 'chapel_altar',
        label: '[E] Saisir le Médaillon de Sainte-Marine',
        sublabel: "Relique d'Ys · Autel de la Chapelle",
      });
    } else if (distBreach < 4.5) {
      store.setInteractPrompt({
        id: 'breach',
        label: '[E] Défier la Faille Spectrale',
        sublabel: 'Combat tactique (style Expedition 33)',
      });
    } else if (nearStele) {
      store.setInteractPrompt({
        id: nearStele.id,
        label: `[E] Déchiffrer : ${nearStele.title}`,
        sublabel: 'Stèle ancienne · Carnet de bord',
      });
    } else if (
      distBoat < 5.5 ||
      (distBoardPier < 4.5 && boatNearBoardPier) ||
      (distChapelPier < 4.5 && boatNearChapelPier) ||
      (distPenHirPier < 4.8 && boatNearPenHirPier) ||
      (distEastPier < 4.8 && boatNearEastPier)
    ) {
      store.setInteractPrompt({
        id: 'boat',
        label: '[E] Embarquer dans la barque',
        sublabel: 'Navigation côtière',
      });
    } else if (distYann < 4.5) {
      store.setInteractPrompt({
        id: 'yann',
        label: '[E] Parler à Yann le Veilleur',
        sublabel: 'Chapelle de Crozon',
      });
    } else if (nearStoneSecret) {
      const stone = nearStoneSecret.stones[nearStoneIdx];
      const progLen = (store.standingStoneProgress[nearStoneSecret.id] ?? []).length;
      store.setInteractPrompt({
        id: `stone:${nearStoneSecret.id}:${nearStoneIdx}`,
        label: `[E] Accorder : ${stone.glyphName} (${stone.glyphSymbol})`,
        sublabel: `${nearStoneSecret.title} · ${progLen}/3 · ${nearStoneSecret.riddleHint}`,
      });
    } else if (nearRevealedCache) {
      store.setInteractPrompt({
        id: `secret:${nearRevealedCache.id}`,
        label: `[E] Fouiller : ${nearRevealedCache.title}`,
        sublabel: "Cache spectrale révélée · Essence d'Ys & provisions",
      });
    } else if (nearForage) {
      const matDef = FORAGE_MATERIALS[nearForage.materialId];
      store.setInteractPrompt({
        id: `forage:${nearForage.id}`,
        label: `[E] Récolter : ${nearForage.label}`,
        sublabel: `${matDef.name} (+${nearForage.yieldQty})`,
      });
    } else if (nearFracturedCairn) {
      store.setInteractPrompt({
        id: `secret:${nearFracturedCairn.id}`,
        label: `[R] Onde de Granit — Briser : ${nearFracturedCairn.title}`,
        sublabel: 'Cairn fissuré · Lancez votre sort [R] pour fracasser la roche',
      });
    } else {
      store.setInteractPrompt(null);
    }

    if (
      !controlsBlocked &&
      !store.seenTutorials.includes('interact') &&
      (store.seenTutorials.includes('movement') || store.activeTutorialId === null) &&
      useGameStore.getState().interactPrompt !== null
    ) {
      store.triggerTutorial('interact');
    }

    // Over-the-shoulder TPS camera with spring-arm collision (zero allocations)
    const insideChapel = isInsideChapel(p.x, p.z) || isInsideBraspartsChapel(p.x, p.z);

    const camYaw = runtimeState.camera.yaw;
    const camPitch = runtimeState.camera.pitch;
    const maxDistance = insideTavern ? 2.45 : insideChapel ? 3.2 : 5.5;
    const shoulderOffset = insideTavern ? 0.28 : insideChapel ? 0.35 : 0.62;

    const rightX = Math.cos(camYaw);
    const rightZ = -Math.sin(camYaw);

    const windSwayX = Math.sin(t * 0.72) * 0.035;
    const sprintBobY =
      p.speed > 1.2 ? Math.sin(t * (sprinting ? 13.0 : 8.5)) * (sprinting ? 0.065 : 0.03) : 0;

    let shakeX = 0;
    let shakeY = 0;
    if (runtimeState.camera.shake > 0.005) {
      const s = runtimeState.camera.shake * 0.24;
      shakeX = Math.sin(t * 67.3) * s;
      shakeY = Math.cos(t * 81.9) * s;
    }

    const anchorX = p.x + rightX * (shoulderOffset * 0.45);
    const anchorY = p.y + (insideTavern ? 1.50 : insideChapel ? 1.55 : 1.72);
    const anchorZ = p.z + rightZ * (shoulderOffset * 0.45);

    const horizMax = Math.cos(camPitch) * maxDistance;
    const vertMax =
      Math.sin(camPitch) * maxDistance + (insideTavern ? 0.20 : insideChapel ? 0.35 : 0.62);

    let idealX =
      p.x + Math.sin(camYaw) * horizMax + rightX * shoulderOffset + windSwayX + shakeX;
    let idealZ = p.z + Math.cos(camYaw) * horizMax + rightZ * shoulderOffset;
    if (insideTavern) {
      const tCos = Math.cos(COTTAGE_WEST.rotationY);
      const tSin = Math.sin(COTTAGE_WEST.rotationY);
      const dx = idealX - COTTAGE_WEST.x;
      const dz = idealZ - COTTAGE_WEST.z;
      const lx = clamp(dx * tCos - dz * tSin, -2.65, 2.65);
      const lz = clamp(dx * tSin + dz * tCos, -3.35, 3.42);
      idealX = COTTAGE_WEST.x + lx * tCos + lz * tSin;
      idealZ = COTTAGE_WEST.z - lx * tSin + lz * tCos;
    }
    const rawIdealY = anchorY + vertMax + sprintBobY + shakeY;
    const idealY = insideTavern ? Math.min(rawIdealY, p.y + 2.68) : rawIdealY;

    const resolved = resolveCameraSpringArm(
      anchorX,
      anchorY,
      anchorZ,
      idealX,
      idealY,
      idealZ,
      camResolvedRef.current
    );

    const rdx = resolved.x - anchorX;
    const rdy = resolved.y - anchorY;
    const rdz = resolved.z - anchorZ;
    const targetArmDist = Math.hypot(rdx, rdy, rdz);
    const curArmDist = camArmDistRef.current;

    // Pull smoothly inward quickly when obstructed; ease gently back out once clear
    if (!camInitRef.current) {
      camArmDistRef.current = targetArmDist;
    } else if (targetArmDist < curArmDist) {
      const pullAlpha = 1 - Math.exp(-dt * 24);
      camArmDistRef.current = curArmDist + (targetArmDist - curArmDist) * pullAlpha;
    } else {
      const easeOutAlpha = 1 - Math.exp(-dt * 7.5);
      camArmDistRef.current = curArmDist + (targetArmDist - curArmDist) * easeOutAlpha;
    }

    const armRatio =
      targetArmDist > 0.001 ? Math.min(1, camArmDistRef.current / targetArmDist) : 1;
    camTargetPosRef.current.set(
      anchorX + rdx * armRatio,
      anchorY + rdy * armRatio,
      anchorZ + rdz * armRatio
    );
    camLookAtRef.current.set(
      p.x + rightX * 0.3 - Math.sin(camYaw) * 1.5,
      p.y + 1.55,
      p.z + rightZ * 0.3 - Math.cos(camYaw) * 1.5
    );

    if (!camInitRef.current) {
      camera.position.copy(camTargetPosRef.current);
      camCurrentLookRef.current.copy(camLookAtRef.current);
      camInitRef.current = true;
    } else {
      const posAlpha = 1 - Math.exp(-dt * 14);
      const lookAlpha = 1 - Math.exp(-dt * 15);
      camera.position.lerp(camTargetPosRef.current, posAlpha);
      camCurrentLookRef.current.lerp(camLookAtRef.current, lookAlpha);
    }
    camera.lookAt(camCurrentLookRef.current);

    // Throttled HUD sync (~15 Hz)
    hudSyncAccumRef.current += dt;
    if (hudSyncAccumRef.current >= 0.066) {
      hudSyncAccumRef.current = 0;
      const spellCooldownSec = Math.max(0.5, store.overworldSpellCooldown);
      const spellReadyRatio = clamp(1 - p.spellCooldownTimer / spellCooldownSec, 0, 1);
      store.syncHudVitals({
        stamina: Math.round(staminaRef.current),
        spellReadyRatio,
        counterWindowActive: false,
        veilVisionActive: p.veilVisionTimer > 0,
      });
    }

    // Throttled player position auto-save every 8.0s when moved > 3.5m in FOOT mode
    if (!controlsBlocked) {
      autoSaveAccumRef.current += dt;
      if (autoSaveAccumRef.current >= 8.0) {
        autoSaveAccumRef.current = 0;
        const last = runtimeState.lastSavedPlayerPos;
        if (Math.hypot(p.x - last.x, p.z - last.z) > 3.5) {
          store.saveExpedition(false);
          last.x = p.x;
          last.z = p.z;
        }
      }
    }
  });
}
