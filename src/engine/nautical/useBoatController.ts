import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CHARACTER_CLASSES } from '../../config/classes';
import {
  checkBoatCollision,
  getCoastalCurrent,
  getWaveHeight,
  WORLD_LANDMARKS,
} from '../../config/crozonWorld';
import {
  HIDDEN_COVES,
  SEA_GUARDIAN_BUOY,
  SEA_SALVAGE_NODES,
  evaluateSeaHazardsAt,
  getSeaSalvageById,
  type SeaHazardSample,
  type SeaSalvageId,
} from '../../config/seaEvents';
import { eventBus } from '../../state/eventBus';
import { runtimeState, useGameStore } from '../../state/gameStore';
import { soundEngine } from '../audio/soundEngine';
import {
  getGamepadSnapshot,
  getKeyboardLayout,
  getMovementVectorFromKeys,
  matchesActionKey,
  type MovementVectorOut,
} from '../input/inputManager';

const ENDING_CLIMAX_DURATION = 5.5;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

export function useBoatController(): void {
  const { camera, gl } = useThree();

  const codesRef = useRef<Set<string>>(new Set());
  const keysRef = useRef<Set<string>>(new Set());
  const rowCooldownRef = useRef<number>(0);
  const bailCooldownRef = useRef<number>(0);
  const gateToastCooldownRef = useRef<number>(0);
  const hazardToastCooldownRef = useRef<number>(0);
  const lastHazardIdRef = useRef<string | null>(null);
  const hazardRowingPenaltyRef = useRef<number>(0);
  const pendingStaminaDrainRef = useRef<number>(0);
  const hudSyncAccumRef = useRef<number>(0);
  const autoSaveAccumRef = useRef<number>(0);
  const paddleTutAccumRef = useRef<number>(0);
  const endingClimaxElapsedRef = useRef<number>(0);
  const wasBoatModeRef = useRef<boolean>(false);
  const climaxStartedRef = useRef<boolean>(false);

  // Reusable vectors & scratch buffers — zero allocations in useFrame
  const camTargetPosRef = useRef(new THREE.Vector3());
  const camLookAtRef = useRef(new THREE.Vector3());
  const camCurrentLookRef = useRef(new THREE.Vector3());
  const moveInputScratchRef = useRef<MovementVectorOut>({ x: 0, z: 0 });
  const hazardSampleScratchRef = useRef<SeaHazardSample>({
    forceX: 0,
    forceZ: 0,
    fogDensity: 0,
    rowingPenalty: 0,
    staminaDrainPerSec: 0,
    activeHazardId: null,
    activeHazardTitle: null,
    activeHazardKind: null,
  });

  const triggerRowStroke = () => {
    const store = useGameStore.getState();
    if (
      store.screenPhase !== 'playing' ||
      store.endingClimaxActive ||
      store.battle.active ||
      store.mode !== 'BOAT' ||
      store.logbookOpen ||
      store.settingsOpen ||
      store.worldMapOpen ||
      store.bountyBoardOpen ||
      store.braspartsBellCutsceneActive
    ) {
      return;
    }
    if (rowCooldownRef.current > 0) return;

    store.markTutorialSeen('boat');
    rowCooldownRef.current = 0.36;
    const cls = CHARACTER_CLASSES[store.classId];
    const boat = runtimeState.boat;

    // Sweet spot centered at 0.5 on swellPhase (0..1) — widened +25% by Compas des Amers relic,
    // slightly tightened when sailing through shifting sea-fog banks
    const compasBonus = store.relics.includes('compas_amers') ? 1.25 : 1.0;
    const fogPenaltyScale = clamp(1 - hazardRowingPenaltyRef.current, 0.72, 1.0);
    const dist = Math.abs(boat.swellPhase - 0.5);
    const perfectHalf = 0.085 * cls.stats.rowingTolerance * compasBonus * fogPenaltyScale;
    const goodHalf = 0.185 * cls.stats.rowingTolerance * compasBonus * fogPenaltyScale;

    const fwdX = Math.sin(boat.yaw);
    const fwdZ = Math.cos(boat.yaw);
    const floodSlowdown = 1 - (boat.waterLevel / 100) * 0.45;

    let quality: 'perfect' | 'good' | 'miss';
    if (dist <= perfectHalf) {
      quality = 'perfect';
      const impulse = 5.4 * floodSlowdown;
      boat.vx += fwdX * impulse;
      boat.vz += fwdZ * impulse;
      boat.oarStrokeBoost = 1.0;
      boat.waterLevel = Math.max(0, boat.waterLevel - 3);
      runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.08);
    } else if (dist <= goodHalf) {
      quality = 'good';
      const impulse = 3.6 * floodSlowdown;
      boat.vx += fwdX * impulse;
      boat.vz += fwdZ * impulse;
      boat.oarStrokeBoost = 0.72;
    } else {
      quality = 'miss';
      const driftSign = Math.sin(boat.swellPhase * Math.PI * 6) >= 0 ? 1 : -1;
      boat.angularVel += driftSign * 1.15 * cls.stats.seaDriftFactor;
      boat.vx += fwdX * 0.65;
      boat.vz += fwdZ * 0.65;
      boat.waterLevel = Math.min(100, boat.waterLevel + 14 * cls.stats.seaDriftFactor);
      boat.oarStrokeBoost = 0.32;
      runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.2);
    }

    boat.lastRowResult = quality;
    boat.lastRowTimer = 0.95;
    eventBus.emit('ROW_STROKE', { quality });
  };

  const triggerBail = () => {
    const store = useGameStore.getState();
    if (
      store.screenPhase !== 'playing' ||
      store.endingClimaxActive ||
      store.battle.active ||
      store.mode !== 'BOAT' ||
      store.logbookOpen ||
      store.settingsOpen ||
      store.worldMapOpen ||
      store.bountyBoardOpen ||
      store.braspartsBellCutsceneActive
    ) {
      return;
    }
    if (bailCooldownRef.current > 0) return;

    const boat = runtimeState.boat;
    if (boat.waterLevel <= 1) return;

    bailCooldownRef.current = 0.55;
    boat.waterLevel = Math.max(0, boat.waterLevel - 18);
    soundEngine.playOarSplash('good');
    store.pushToast('Eau écopée hors de la barque !', 'info');
  };

  const handleBoatInteract = () => {
    const store = useGameStore.getState();
    if (
      store.screenPhase !== 'playing' ||
      store.endingClimaxActive ||
      store.battle.active ||
      store.mode !== 'BOAT' ||
      store.logbookOpen ||
      store.settingsOpen ||
      store.worldMapOpen ||
      store.bountyBoardOpen ||
      store.braspartsBellCutsceneActive
    ) {
      return;
    }
    const prompt = store.interactPrompt;
    if (!prompt) return;

    if (prompt.id === 'dock_chapel') {
      soundEngine.playUiClick();
      store.dockBoat('chapel');
    } else if (prompt.id === 'dock_beach') {
      soundEngine.playUiClick();
      store.dockBoat('boarding');
    } else if (prompt.id === 'dock_penhir') {
      soundEngine.playUiClick();
      store.dockBoat('penhir');
    } else if (prompt.id === 'dock_anse_est') {
      soundEngine.playUiClick();
      store.dockBoat('anse_est');
    } else if (prompt.id === 'sea_guardian_bell_buoy') {
      soundEngine.playBraspartsSanctuaryBell();
      store.setInteractPrompt(null);
      store.triggerSeaGuardianBattle();
    } else {
      const salvage = getSeaSalvageById(prompt.id as SeaSalvageId);
      if (salvage && store.claimSeaSalvage(salvage.id)) {
        soundEngine.playArcaneDiscovery(true);
        store.setInteractPrompt(null);
      }
    }
  };

  useEffect(() => {
    const dom = gl.domElement;

    const onMouseDown = (e: MouseEvent) => {
      const store = useGameStore.getState();
      if (
        store.screenPhase !== 'playing' ||
        store.endingClimaxActive ||
        store.battle.active ||
        store.mode !== 'BOAT' ||
        store.logbookOpen ||
        store.settingsOpen ||
        store.worldMapOpen ||
        store.bountyBoardOpen ||
        store.braspartsBellCutsceneActive
      ) {
        return;
      }

      if (e.button === 0 && document.pointerLockElement === dom) {
        triggerRowStroke();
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
        store.battle.active ||
        store.mode !== 'BOAT' ||
        store.logbookOpen ||
        store.settingsOpen ||
        store.worldMapOpen ||
        store.bountyBoardOpen ||
        store.braspartsBellCutsceneActive
      ) {
        return;
      }
      if (e.repeat) return;

      const layout = getKeyboardLayout();
      if (matchesActionKey(e, 'row', layout)) {
        e.preventDefault();
        triggerRowStroke();
      } else if (matchesActionKey(e, 'bail', layout)) {
        triggerBail();
      } else if (matchesActionKey(e, 'interact', layout)) {
        handleBoatInteract();
      } else if (matchesActionKey(e, 'lantern', layout)) {
        store.toggleLantern();
        soundEngine.playUiClick();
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
    };

    dom.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    return () => {
      dom.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [gl]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const store = useGameStore.getState();
    const boat = runtimeState.boat;

    // 4-point wave buoyancy (always active so the moored boat stays alive in the swell)
    const sinY = Math.sin(boat.yaw);
    const cosY = Math.cos(boat.yaw);
    const halfLen = 2.0;
    const halfBeam = 0.85;

    const bowH = getWaveHeight(boat.x + sinY * halfLen, boat.z + cosY * halfLen, t);
    const sternH = getWaveHeight(boat.x - sinY * halfLen, boat.z - cosY * halfLen, t);
    const portH = getWaveHeight(boat.x + cosY * halfBeam, boat.z - sinY * halfBeam, t);
    const stbdH = getWaveHeight(boat.x - cosY * halfBeam, boat.z + sinY * halfBeam, t);

    const avgWaveY = (bowH + sternH + portH + stbdH) * 0.25;
    const waterSink = (boat.waterLevel / 100) * 0.24;
    const targetY = avgWaveY + 0.14 - waterSink;

    const targetPitch = -Math.atan2(bowH - sternH, halfLen * 2) * 0.82;
    const targetRoll =
      Math.atan2(portH - stbdH, halfBeam * 2) * 0.82 +
      clamp(boat.angularVel * 0.14, -0.18, 0.18);

    const buoyAlpha = 1 - Math.exp(-dt * 7.5);
    boat.y += (targetY - boat.y) * buoyAlpha;
    boat.pitch += (targetPitch - boat.pitch) * buoyAlpha;
    boat.roll += (targetRoll - boat.roll) * buoyAlpha;

    // V14 In-Engine Passe du Large Ending Climax (5.5s smooth nautical glide toward Drowned Spires of Ys)
    if (store.endingClimaxActive) {
      runtimeState.seaFogDensity = 0;
      runtimeState.seaWhirlpoolStrength = 0;
      hazardRowingPenaltyRef.current = 0;

      if (endingClimaxElapsedRef.current === 0) {
        // Ensure boat sits cleanly near the open sea gate channel if climax was triggered
        if (boat.z > -32.0) {
          boat.x = WORLD_LANDMARKS.openSeaGate.x;
          boat.z = WORLD_LANDMARKS.openSeaGate.z + 4.0;
        }
        boat.waterLevel = 0;
        boat.angularVel = 0;
      }

      endingClimaxElapsedRef.current += dt;
      const progress = clamp(endingClimaxElapsedRef.current / ENDING_CLIMAX_DURATION, 0, 1);
      runtimeState.endingClimaxProgress = progress;

      // Align heading straight North (-Z, yaw = PI) past ignited beacons toward Drowned Spires (-2, -74)
      boat.yaw = lerpAngle(boat.yaw, Math.PI, Math.min(1, dt * 2.8));
      const glideSpeed = store.trueEndingArmed ? 5.8 : 5.2;
      boat.vx = (WORLD_LANDMARKS.openSeaGate.x - boat.x) * 0.85;
      boat.vz = -glideSpeed;
      boat.x += boat.vx * dt;
      boat.z += boat.vz * dt;
      boat.oarStrokeBoost = 0.55;
      boat.oarPhase = (boat.oarPhase + dt * 4.4) % (Math.PI * 2);

      const playerPos = runtimeState.player as { x: number; y: number; z: number };
      playerPos.x = boat.x;
      playerPos.y = boat.y + 0.6;
      playerPos.z = boat.z;

      if (endingClimaxElapsedRef.current >= ENDING_CLIMAX_DURATION) {
        endingClimaxElapsedRef.current = 0;
        store.finishEndingClimax();
      }
      return;
    } else if (endingClimaxElapsedRef.current > 0) {
      endingClimaxElapsedRef.current = 0;
    }

    if (
      store.screenPhase !== 'playing' ||
      store.mode !== 'BOAT' ||
      store.battle.active ||
      store.braspartsBellCutsceneActive
    ) {
      wasBoatModeRef.current = false;
      climaxStartedRef.current = false;
      runtimeState.seaFogDensity = 0;
      runtimeState.seaWhirlpoolStrength = 0;
      hazardRowingPenaltyRef.current = 0;
      pendingStaminaDrainRef.current = 0;
      lastHazardIdRef.current = null;
      // Gentle idle oar rest
      boat.oarStrokeBoost = Math.max(0, boat.oarStrokeBoost - dt * 1.5);
      return;
    }

    // Align camera smoothly behind the stern on the first frame after boarding & trigger 'boat' tutorial
    if (!wasBoatModeRef.current) {
      wasBoatModeRef.current = true;
      runtimeState.camera.yaw = boat.yaw + Math.PI;
      runtimeState.camera.pitch = 0.24;
      camCurrentLookRef.current.set(boat.x, boat.y + 1.0, boat.z);
      store.triggerTutorial('boat');
    }

    const cls = CHARACTER_CLASSES[store.classId];
    const codes = codesRef.current;
    const keys = keysRef.current;
    const gp = getGamepadSnapshot();
    const controlsBlocked =
      store.logbookOpen ||
      store.settingsOpen ||
      store.worldMapOpen ||
      store.bountyBoardOpen ||
      store.braspartsBellCutsceneActive;

    // Cooldowns & timers
    if (rowCooldownRef.current > 0) rowCooldownRef.current = Math.max(0, rowCooldownRef.current - dt);
    if (bailCooldownRef.current > 0) bailCooldownRef.current = Math.max(0, bailCooldownRef.current - dt);
    if (gateToastCooldownRef.current > 0) {
      gateToastCooldownRef.current = Math.max(0, gateToastCooldownRef.current - dt);
    }
    if (hazardToastCooldownRef.current > 0) {
      hazardToastCooldownRef.current = Math.max(0, hazardToastCooldownRef.current - dt);
    }
    if (boat.lastRowTimer > 0) {
      boat.lastRowTimer = Math.max(0, boat.lastRowTimer - dt);
      if (boat.lastRowTimer <= 0) boat.lastRowResult = '';
    }

    // V15 Zero-GC sea hazard evaluation (spectral whirlpools & shifting sea-fog banks)
    const hazard = evaluateSeaHazardsAt(
      boat.x,
      boat.z,
      t,
      hazardSampleScratchRef.current
    );
    const whirlpoolStrength = clamp(hazard.staminaDrainPerSec / 6.5, 0, 1);
    runtimeState.seaFogDensity = hazard.fogDensity;
    runtimeState.seaWhirlpoolStrength = whirlpoolStrength;
    hazardRowingPenaltyRef.current = hazard.rowingPenalty;

    if (hazard.activeHazardId && hazard.activeHazardId !== lastHazardIdRef.current) {
      lastHazardIdRef.current = hazard.activeHazardId;
      if (hazardToastCooldownRef.current <= 0 && hazard.activeHazardTitle) {
        hazardToastCooldownRef.current = 6.5;
        if (hazard.activeHazardKind === 'whirlpool') {
          store.pushToast(
            `${hazard.activeHazardTitle} — ramez en cadence pour vous arracher au remous !`,
            'cyan'
          );
        } else {
          store.pushToast(
            `${hazard.activeHazardTitle} — la brume alourdit la barre et voile la passe.`,
            'info'
          );
        }
      }
    } else if (!hazard.activeHazardId) {
      lastHazardIdRef.current = null;
    }

    // Gamepad discrete boat actions + right-stick camera orbit
    if (!controlsBlocked && gp.connected) {
      if (gp.justPressed.A) {
        if (store.interactPrompt) {
          handleBoatInteract();
        } else {
          triggerRowStroke();
        }
      } else if (gp.justPressed.RT) {
        triggerRowStroke();
      } else if (gp.justPressed.X) {
        triggerBail();
      } else if (gp.justPressed.LB) {
        store.toggleLantern();
        soundEngine.playUiClick();
      }

      if (Math.abs(gp.lookX) > 0.01) {
        runtimeState.camera.yaw -= gp.lookX * 2.15 * dt;
      }
      if (Math.abs(gp.lookY) > 0.01) {
        runtimeState.camera.pitch = clamp(
          runtimeState.camera.pitch + gp.lookY * 1.25 * dt,
          -0.05,
          0.72
        );
      }
    }

    // Continuous rowing swell cadence cycle (~0.62 cycles/sec)
    boat.swellPhase = (boat.swellPhase + dt * 0.62) % 1.0;

    // Rudder steering & steady fallback paddling (AZERTY/QWERTY + Arrows + Gamepad left stick)
    let steerInput = 0;
    let paddleFwd = 0;
    let paddleBack = 0;
    if (!controlsBlocked) {
      const mv = getMovementVectorFromKeys(
        codes,
        keys,
        getKeyboardLayout(),
        moveInputScratchRef.current,
        true
      );
      let stickX = mv.x;
      let stickZ = mv.z;
      if (gp.connected) {
        stickX += gp.moveX;
        stickZ += gp.moveY;
      }
      // Positive steerInput turns left (increases yaw), so invert horizontal axis
      steerInput = clamp(-stickX, -1, 1);
      paddleFwd = clamp(stickZ, 0, 1);
      paddleBack = clamp(-stickZ, 0, 1);

      if (paddleFwd > 0.25 && !store.seenTutorials.includes('boat')) {
        paddleTutAccumRef.current += dt;
        if (paddleTutAccumRef.current >= 0.7) {
          store.markTutorialSeen('boat');
        }
      }
    }

    const turnAccel = 2.45;
    boat.angularVel += steerInput * turnAccel * dt;

    // Subtle steering disturbance from whirlpool swirl and dense sea-fog cross-swell
    if (whirlpoolStrength > 0.02) {
      boat.angularVel +=
        Math.sin(t * 2.1 + boat.x * 0.05) * whirlpoolStrength * 0.65 * dt;
      boat.waterLevel = Math.min(100, boat.waterLevel + whirlpoolStrength * 2.2 * dt);
      runtimeState.camera.shake = Math.max(
        runtimeState.camera.shake,
        whirlpoolStrength * 0.14
      );
      pendingStaminaDrainRef.current += hazard.staminaDrainPerSec * dt;
    }
    if (hazard.fogDensity > 0.02) {
      boat.angularVel +=
        Math.sin(t * 1.3 + boat.z * 0.04) * hazard.fogDensity * 0.42 * dt;
    }

    boat.angularVel *= Math.exp(-dt * 3.1);
    boat.angularVel = clamp(boat.angularVel, -1.65, 1.65);

    const prevYaw = boat.yaw;
    boat.yaw += boat.angularVel * dt;
    // Gently follow boat heading with camera without fighting mouse orbit
    runtimeState.camera.yaw += (boat.yaw - prevYaw) * 0.62;

    const fwdX = Math.sin(boat.yaw);
    const fwdZ = Math.cos(boat.yaw);
    const floodSlowdown = 1 - (boat.waterLevel / 100) * 0.45;

    if (paddleFwd > 0) {
      const steadyThrust = 2.85 * paddleFwd * floodSlowdown;
      boat.vx += fwdX * steadyThrust * dt;
      boat.vz += fwdZ * steadyThrust * dt;
    } else if (paddleBack > 0) {
      boat.vx -= fwdX * 1.9 * paddleBack * dt;
      boat.vz -= fwdZ * 1.9 * paddleBack * dt;
    }

    // Coastal Atlantic wind & current drift (scaled by class seaDriftFactor)
    const current = getCoastalCurrent(boat.x, boat.z, t);
    const driftScale = cls.stats.seaDriftFactor * 0.55;
    boat.vx += current.vx * driftScale * dt;
    boat.vz += current.vz * driftScale * dt;

    // V15 Whirlpool pull/swirl & shifting sea-fog lateral drift (tangible yet escapable by rhythmic rowing)
    if (hazard.forceX !== 0 || hazard.forceZ !== 0) {
      const hazardForceScale = 0.62 * (0.7 + 0.3 * cls.stats.seaDriftFactor);
      boat.vx += hazard.forceX * hazardForceScale * dt;
      boat.vz += hazard.forceZ * hazardForceScale * dt;
    }

    // Water drag (stronger laterally for realistic keel tracking, slightly heavier in sea fog)
    const forwardSpeed = boat.vx * fwdX + boat.vz * fwdZ;
    const rightX = Math.cos(boat.yaw);
    const rightZ = -Math.sin(boat.yaw);
    const lateralSpeed = boat.vx * rightX + boat.vz * rightZ;

    const fogDragMultiplier = 1 + hazard.fogDensity * 0.45;
    const dampedFwd = clamp(
      forwardSpeed * Math.exp(-dt * 1.15 * fogDragMultiplier),
      -3.2,
      10.5
    );
    const dampedLat = lateralSpeed * Math.exp(-dt * 3.2);
    boat.vx = fwdX * dampedFwd + rightX * dampedLat;
    boat.vz = fwdZ * dampedFwd + rightZ * dampedLat;

    // Integrate position & check cove collisions
    const nextX = boat.x + boat.vx * dt;
    const nextZ = boat.z + boat.vz * dt;
    const col = checkBoatCollision(nextX, nextZ, store.openSeaUnlocked);

    const boatPos = boat as { x: number; y: number; z: number };
    if (!col.blocked) {
      boatPos.x = nextX;
      boatPos.z = nextZ;
    } else {
      // Push smoothly away from reef/shore/gate
      boatPos.x += col.pushX * dt * 2.2;
      boatPos.z += col.pushZ * dt * 2.2;

      // Remove velocity component heading into obstacle
      const pushLen = Math.hypot(col.pushX, col.pushZ) || 1;
      const nx = col.pushX / pushLen;
      const nz = col.pushZ / pushLen;
      const vn = boat.vx * nx + boat.vz * nz;
      if (vn < 0) {
        boat.vx -= nx * vn * 1.35;
        boat.vz -= nz * vn * 1.35;
      }
      boat.vx *= 0.72;
      boat.vz *= 0.72;

      if (
        col.reason &&
        col.reason.includes('verrouillée') &&
        gateToastCooldownRef.current <= 0
      ) {
        gateToastCooldownRef.current = 4.2;
        store.pushToast(col.reason, 'amber');
      }
    }

    // Oar stroke animation progression
    const oarSpeed = 1.1 + boat.oarStrokeBoost * 7.2 + (paddleFwd > 0 ? 2.6 : 0);
    boat.oarPhase = (boat.oarPhase + dt * oarSpeed) % (Math.PI * 2);
    boat.oarStrokeBoost = Math.max(0, boat.oarStrokeBoost - dt * 1.65);

    // Keep player coordinates synced with boat for minimap / proximity logic
    const playerPos = runtimeState.player as { x: number; y: number; z: number };
    playerPos.x = boatPos.x;
    playerPos.y = boatPos.y + 0.6;
    playerPos.z = boatPos.z;

    // Localized open-sea beacon trigger -> V14 in-engine Passe du Large Ending Climax!
    const gate = WORLD_LANDMARKS.openSeaGate;
    const distGate = Math.hypot(boat.x - gate.x, boat.z - gate.z);
    if (
      store.openSeaUnlocked &&
      distGate < 12.0 &&
      boat.z < -40.5 &&
      !climaxStartedRef.current
    ) {
      climaxStartedRef.current = true;
      endingClimaxElapsedRef.current = 0;
      store.startEndingClimax();
      return;
    }

    // V15 Hidden Coves auto-discovery when sailing within discoveryRadius
    for (let i = 0; i < HIDDEN_COVES.length; i++) {
      const cove = HIDDEN_COVES[i];
      if (
        !store.discoveredCoveIds.includes(cove.id) &&
        Math.hypot(boat.x - cove.x, boat.z - cove.z) <= cove.discoveryRadius
      ) {
        if (store.discoverHiddenCove(cove.id)) {
          soundEngine.playRegionDiscovered();
        }
      }
    }

    // Docking proximity checks across all 4 Finistère piers (9.0m radius)
    const distChapel = Math.hypot(
      boat.x - WORLD_LANDMARKS.chapelPierTip.x,
      boat.z - WORLD_LANDMARKS.chapelPierTip.z
    );
    const distBeach = Math.hypot(
      boat.x - WORLD_LANDMARKS.boardingPierTip.x,
      boat.z - WORLD_LANDMARKS.boardingPierTip.z
    );
    const distPenHir = Math.hypot(
      boat.x - WORLD_LANDMARKS.penHirPierTip.x,
      boat.z - WORLD_LANDMARKS.penHirPierTip.z
    );
    const distEastPier = Math.hypot(
      boat.x - WORLD_LANDMARKS.eastPierTip.x,
      boat.z - WORLD_LANDMARKS.eastPierTip.z
    );

    // Coastal region & pier auto-discovery when sailing near Pen-Hir or Anse Est
    if (distPenHir < 65 && !store.discoveredRegions.includes('pen_hir')) {
      store.discoverRegion('pen_hir');
    }
    if (distPenHir < 28 && !store.discoveredFastTravel.includes('pier_penhir')) {
      store.discoverFastTravel('pier_penhir');
    }
    if (distEastPier < 45 && !store.discoveredRegions.includes('brasparts')) {
      store.discoverRegion('brasparts');
    }
    if (distEastPier < 28 && !store.discoveredFastTravel.includes('pier_anse_est')) {
      store.discoverFastTravel('pier_anse_est');
    }

    // Proximity prompts: 4 piers -> Sea-Guardian Bell-Buoy -> unclaimed Sea Salvage nodes
    const distGuardianBuoy = Math.hypot(
      boat.x - SEA_GUARDIAN_BUOY.x,
      boat.z - SEA_GUARDIAN_BUOY.z
    );

    let closestSalvageIndex = -1;
    let closestSalvageDist = Infinity;
    for (let i = 0; i < SEA_SALVAGE_NODES.length; i++) {
      const node = SEA_SALVAGE_NODES[i];
      if (store.claimedSeaSalvageIds.includes(node.id)) continue;
      const d = Math.hypot(boat.x - node.x, boat.z - node.z);
      if (d <= node.interactRadius && d < closestSalvageDist) {
        closestSalvageDist = d;
        closestSalvageIndex = i;
      }
    }

    if (distChapel < 9.0) {
      store.setInteractPrompt({
        id: 'dock_chapel',
        label: '[E] Accoster au ponton de la Chapelle',
        sublabel: 'Îlot de Yann le Veilleur',
      });
    } else if (distBeach < 9.0) {
      store.setInteractPrompt({
        id: 'dock_beach',
        label: '[E] Amarrer au ponton de la Grève',
        sublabel: 'Retour sur la plage',
      });
    } else if (distPenHir < 9.0) {
      store.setInteractPrompt({
        id: 'dock_penhir',
        label: "[E] Accoster à l'Anse de Pen-Hir",
        sublabel: 'Pointe de Pen-Hir · Tas de Pois',
      });
    } else if (distEastPier < 9.0) {
      store.setInteractPrompt({
        id: 'dock_anse_est',
        label: "[E] Accoster à l'Anse Est",
        sublabel: 'Vers Mont Saint-Michel de Brasparts',
      });
    } else if (!store.seaGuardianCleared && distGuardianBuoy <= SEA_GUARDIAN_BUOY.interactRadius) {
      store.setInteractPrompt({
        id: 'sea_guardian_bell_buoy',
        label: `[E] Faire tinter : ${SEA_GUARDIAN_BUOY.title}`,
        sublabel: `${SEA_GUARDIAN_BUOY.encounterTitle} · +${SEA_GUARDIAN_BUOY.essenceYs} Essences d'Ys`,
      });
    } else if (closestSalvageIndex >= 0) {
      const node = SEA_SALVAGE_NODES[closestSalvageIndex];
      store.setInteractPrompt({
        id: node.id,
        label: `[E] Repêcher : ${node.title}`,
        sublabel: node.subtitle,
      });
    } else {
      store.setInteractPrompt(null);
    }

    // Wider trailing nautical TPS camera
    const camYaw = runtimeState.camera.yaw;
    const camPitch = clamp(runtimeState.camera.pitch, -0.05, 0.72);
    const camDist = 9.2;
    const horizDist = Math.cos(camPitch) * camDist;
    const vertOffset = Math.sin(camPitch) * camDist + 3.6;

    const waveSwayX = Math.sin(t * 0.9) * 0.14;
    const waveSwayY = Math.cos(t * 1.15) * 0.09;
    let shakeX = 0;
    let shakeY = 0;
    if (runtimeState.camera.shake > 0.005) {
      const s = runtimeState.camera.shake * 0.22;
      shakeX = Math.sin(t * 62.1) * s;
      shakeY = Math.cos(t * 77.4) * s;
    }

    const desiredX = boat.x + Math.sin(camYaw) * horizDist + waveSwayX + shakeX;
    const desiredZ = boat.z + Math.cos(camYaw) * horizDist;
    const desiredY = Math.max(boat.y + vertOffset + waveSwayY + shakeY, 1.45);

    camTargetPosRef.current.set(desiredX, desiredY, desiredZ);
    camLookAtRef.current.set(
      boat.x + fwdX * 3.0,
      boat.y + 1.15,
      boat.z + fwdZ * 3.0
    );

    const posAlpha = 1 - Math.exp(-dt * 6.5);
    const lookAlpha = 1 - Math.exp(-dt * 8.5);
    camera.position.lerp(camTargetPosRef.current, posAlpha);
    camCurrentLookRef.current.lerp(camLookAtRef.current, lookAlpha);
    camera.lookAt(camCurrentLookRef.current);

    // Throttled HUD sync (~15 Hz)
    hudSyncAccumRef.current += dt;
    if (hudSyncAccumRef.current >= 0.066) {
      hudSyncAccumRef.current = 0;
      const speedMeters = Math.hypot(boat.vx, boat.vz);
      const drain = pendingStaminaDrainRef.current;
      pendingStaminaDrainRef.current = 0;
      const nextStamina =
        drain > 0
          ? clamp(store.stamina - drain, 0, store.maxStamina)
          : undefined;
      store.syncHudVitals({
        boatSpeedKnots: Number((speedMeters * 1.94384).toFixed(1)),
        boatWaterPct: Math.round(boat.waterLevel),
        boatRowFeedback: boat.lastRowResult,
        boatSwellPhase: boat.swellPhase,
        ...(nextStamina !== undefined ? { stamina: nextStamina } : {}),
      });
    }

    // Throttled boat position auto-save every 8.0s when moved > 4.0m
    if (!controlsBlocked) {
      autoSaveAccumRef.current += dt;
      if (autoSaveAccumRef.current >= 8.0) {
        autoSaveAccumRef.current = 0;
        const last = runtimeState.lastSavedPlayerPos;
        if (Math.hypot(boat.x - last.x, boat.z - last.z) > 4.0) {
          store.saveExpedition(false);
          last.x = boat.x;
          last.z = boat.z;
        }
      }
    }
  });
}
