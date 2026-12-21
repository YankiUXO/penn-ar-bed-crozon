import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CHARACTER_CLASSES } from '../../config/classes';
import {
  getCreekCenterZ,
  getTerrainHeight,
  getWalkableHeight,
  getWorldRegion,
  LORE_STELES,
  WORLD_LANDMARKS,
} from '../../config/crozonWorld';
import { eventBus } from '../../state/eventBus';
import { runtimeState, useGameStore } from '../../state/gameStore';
import { musicEngine } from '../audio/musicEngine';
import { soundEngine } from '../audio/soundEngine';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

// Precomputed orientation of the Ruined Breton Chapel (local +Z faces Yann & front doorway)
const CHAPEL_FACING_YAW = Math.atan2(
  WORLD_LANDMARKS.yannPos.x - WORLD_LANDMARKS.chapelCenter.x,
  WORLD_LANDMARKS.yannPos.z - WORLD_LANDMARKS.chapelCenter.z
);
const CHAPEL_COS = Math.cos(CHAPEL_FACING_YAW);
const CHAPEL_SIN = Math.sin(CHAPEL_FACING_YAW);

const BARROW_PORTAL_X = -10.8;
const BARROW_PORTAL_Z = 54.5;

function isBlockedByChapelWalls(nx: number, nz: number): boolean {
  const dx = nx - WORLD_LANDMARKS.chapelCenter.x;
  const dz = nz - WORLD_LANDMARKS.chapelCenter.z;
  const lx = dx * CHAPEL_COS - dz * CHAPEL_SIN;
  const lz = dx * CHAPEL_SIN + dz * CHAPEL_COS;

  if (Math.abs(lx) >= 2.66 || lz <= -3.62 || lz >= 3.62) {
    return false;
  }
  if (Math.abs(lx) <= 1.72 && lz >= -2.62 && lz <= 2.75) {
    return false;
  }
  if (Math.abs(lx) <= 1.02 && lz > 2.75 && lz <= 3.62) {
    return false;
  }
  return true;
}

function canWalkTo(
  curX: number,
  curZ: number,
  curH: number,
  curOnStructure: boolean,
  nx: number,
  nz: number
): { ok: boolean; height: number; onStructure: boolean } {
  // Expanded 170x200 Breton countryside & cove walkable bounds
  if (nx < -68 || nx > 68 || nz < -42 || nz > 118) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }

  // --- INLAND HAMLET & COUNTRYSIDE COLLIDERS ---
  // West Croft (-13.2, 97.5)
  if (Math.abs(nx + 13.2) < 3.6 && Math.abs(nz - 97.5) < 4.4) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }
  // East Herbalist Cottage (11.8, 95.0)
  if (Math.abs(nx - 11.8) < 3.6 && Math.abs(nz - 95.0) < 4.4) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }
  // South-West Ruined Stone Barn (-9.5, 109.0)
  if (Math.abs(nx + 9.5) < 4.2 && Math.abs(nz - 109.0) < 3.4) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }
  // Hamlet Stone Hearth firepit
  if (
    Math.hypot(nx - WORLD_LANDMARKS.hamletHearth.x, nz - WORLD_LANDMARKS.hamletHearth.z) < 1.25
  ) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }
  // Ancient Stone Village Well (6.8, 102.0)
  if (Math.hypot(nx - 6.8, nz - 102.0) < 1.35) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }
  // Katell body collider
  if (Math.hypot(nx - WORLD_LANDMARKS.katellPos.x, nz - WORLD_LANDMARKS.katellPos.z) < 0.72) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }
  // Barrow Tumulus Turf Mound (-16.5, 54.5) — leaves eastern portal (-10.8, 54.5) 100% open
  if (
    Math.hypot(nx - WORLD_LANDMARKS.barrowTumulus.x, nz - WORLD_LANDMARKS.barrowTumulus.z) < 5.1
  ) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }

  // --- COASTAL COVE COLLIDERS ---
  // Solid menhir stone trunk
  const dMenhir = Math.hypot(nx - WORLD_LANDMARKS.menhir.x, nz - WORLD_LANDMARKS.menhir.z);
  if (dMenhir < 1.25) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }

  // Enterable chapel perimeter walls (arched front doorway facing Yann is open)
  if (isBlockedByChapelWalls(nx, nz)) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }

  // Solid altar stone inside the chapel nave
  const dAltar = Math.hypot(
    nx - WORLD_LANDMARKS.chapelAltar.x,
    nz - WORLD_LANDMARKS.chapelAltar.z
  );
  if (dAltar < 0.72) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }

  // Yann body collider
  const dYann = Math.hypot(nx - WORLD_LANDMARKS.yannPos.x, nz - WORLD_LANDMARKS.yannPos.z);
  if (dYann < 0.72) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }

  const next = getWalkableHeight(nx, nz);
  const nextOnStructure = Boolean(next.onPier || next.onBridge);

  // Prevent walking into deep ocean water unless on pier/bridge
  if (!nextOnStructure && nz < 30 && next.height < 0.15) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }

  // Keep player on bridge or mossy banks rather than wading waist-deep into the rushing creek
  if (!next.onBridge && nz > 64 && nz < 82) {
    const creekDist = Math.abs(nz - getCreekCenterZ(nx));
    if (creekDist < 2.05 && next.height < 6.85) {
      return { ok: false, height: curH, onStructure: curOnStructure };
    }
  }

  // Prevent climbing sheer outer cliffs (relaxed inland where hamlet sits at y=9.2..14)
  const maxWalkableElev = nz > 35 ? 16.5 : 10.5;
  if (next.height > maxWalkableElev) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }

  // Forgiving slope check (relaxed when stepping onto/off piers & stone bridge)
  const stepDist = Math.hypot(nx - curX, nz - curZ);
  if (!nextOnStructure && !curOnStructure && stepDist > 0.001) {
    const slope = (next.height - curH) / stepDist;
    if (slope > 1.65) {
      return { ok: false, height: curH, onStructure: curOnStructure };
    }
  } else if (Math.abs(next.height - curH) > 1.35) {
    return { ok: false, height: curH, onStructure: curOnStructure };
  }

  return { ok: true, height: next.height, onStructure: nextOnStructure };
}

export function useTpsController(): void {
  const { camera, gl } = useThree();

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
  const dodgeDirRef = useRef({ x: 0, z: -1 });

  // Reusable vectors — zero allocations in useFrame
  const camTargetPosRef = useRef(new THREE.Vector3());
  const camLookAtRef = useRef(new THREE.Vector3());
  const camCurrentLookRef = useRef(new THREE.Vector3());
  const camInitRef = useRef(false);

  const performDodge = () => {
    const store = useGameStore.getState();
    if (
      store.mode !== 'FOOT' ||
      store.logbookOpen ||
      store.settingsOpen ||
      store.beaconCutsceneActive
    ) {
      return;
    }

    const p = runtimeState.player;
    if (p.action === 'dodge' || p.action === 'spell') return;

    const cost = 18;
    if (staminaRef.current < 12) return;
    staminaRef.current = Math.max(0, staminaRef.current - cost);

    const keys = keysRef.current;
    let inX = 0;
    let inZ = 0;
    if (keys.has('KeyW')) inZ += 1;
    if (keys.has('KeyS')) inZ -= 1;
    if (keys.has('KeyD')) inX += 1;
    if (keys.has('KeyA')) inX -= 1;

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
      store.mode !== 'FOOT' ||
      store.logbookOpen ||
      store.settingsOpen ||
      store.beaconCutsceneActive
    ) {
      return;
    }

    const p = runtimeState.player;
    if (p.spellCooldownTimer > 0) return;

    const cls = CHARACTER_CLASSES[store.classId];
    p.action = 'spell';
    p.actionTimer = 0.52;
    p.spellCooldownTimer = cls.stats.spellCooldown;
    p.yaw = runtimeState.camera.yaw;

    runtimeState.spellVfx.active = true;
    runtimeState.spellVfx.timer = 1.05;
    runtimeState.spellVfx.x = p.x;
    runtimeState.spellVfx.y = p.y + 0.9;
    runtimeState.spellVfx.z = p.z;
    runtimeState.spellVfx.color = cls.colors.magic;
    runtimeState.camera.shake = Math.max(runtimeState.camera.shake, 0.32);

    eventBus.emit('SPELL_CAST', {
      classId: store.classId,
      x: p.x,
      y: p.y,
      z: p.z,
    });

    if (store.classId === 'garde-menhir') {
      p.invulnTimer = Math.max(p.invulnTimer, 1.5);
      store.pushToast('Onde de Granit — La pierre de Crozon résonne sous vos pas.', 'cyan');
    } else if (store.classId === 'ombrier-yeun') {
      p.veilVisionTimer = 8.0;
      store.pushToast('Voile des Ronces — Vision spectrale éveillée !', 'cyan');
    } else if (store.classId === 'barde-tisseur') {
      store.healPlayer(14);
      store.pushToast('Accord de Dissonance — Le chant ranime votre souffle.', 'cyan');
    } else if (store.classId === 'passeur-ecume') {
      const fwdX = -Math.sin(p.yaw);
      const fwdZ = -Math.cos(p.yaw);
      const curWalk = getWalkableHeight(p.x, p.z);
      const curStruct = Boolean(curWalk.onPier || curWalk.onBridge);
      const pMut = p as { x: number; y: number; z: number };
      for (let step = 1; step <= 4; step++) {
        const tx = pMut.x + fwdX * 0.8;
        const tz = pMut.z + fwdZ * 0.8;
        const check = canWalkTo(pMut.x, pMut.z, curWalk.height, curStruct, tx, tz);
        if (!check.ok) break;
        pMut.x = tx;
        pMut.z = tz;
        pMut.y = check.height;
      }
      store.pushToast('Ruée de Brume !', 'cyan');
    }
  };

  const handleInteract = () => {
    const store = useGameStore.getState();
    if (
      store.mode !== 'FOOT' ||
      store.logbookOpen ||
      store.settingsOpen ||
      store.beaconCutsceneActive
    ) {
      return;
    }

    const prompt = store.interactPrompt;
    if (!prompt) return;

    soundEngine.playUiClick();
    if (prompt.id === 'katell') {
      store.openDialogueWithKatell();
    } else if (prompt.id === 'hamlet_signpost') {
      store.fastTravelToCoveOverlook();
    } else if (prompt.id === 'barrow_tumulus') {
      store.startBattle('barrow');
    } else if (prompt.id === 'menhir') {
      store.setMode('RITUAL_QTE');
    } else if (prompt.id === 'boss_replay') {
      store.startBattle('boss');
    } else if (prompt.id === 'chapel_altar') {
      store.grantRelic('medaillon_sainte_marine');
    } else if (prompt.id === 'breach') {
      store.startBattle('breach');
    } else if (
      prompt.id === 'stele_hamlet' ||
      prompt.id === 'stele_barrow' ||
      prompt.id === 'stele_shipwreck' ||
      prompt.id === 'stele_calvaire' ||
      prompt.id === 'stele_menhir'
    ) {
      store.markSteleRead(prompt.id);
    } else if (prompt.id === 'boat') {
      store.boardBoat();
    } else if (prompt.id === 'yann') {
      store.openDialogueWithYann();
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
      if (store.logbookOpen || store.settingsOpen || store.beaconCutsceneActive) return;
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
      if (store.logbookOpen || store.settingsOpen || store.beaconCutsceneActive) return;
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
            !store.logbookOpen &&
            !store.settingsOpen &&
            !store.beaconCutsceneActive &&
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

      keysRef.current.add(e.code);

      const store = useGameStore.getState();
      if (
        store.mode !== 'FOOT' ||
        store.logbookOpen ||
        store.settingsOpen ||
        store.beaconCutsceneActive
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

      const keyLower = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        performDodge();
      } else if (e.code === 'KeyF' || keyLower === 'f') {
        store.toggleLantern();
        soundEngine.playUiClick();
      } else if (e.code === 'KeyR' || keyLower === 'r') {
        performExplorationSpell();
      } else if (e.code === 'KeyE' || keyLower === 'e') {
        handleInteract();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onBlur = () => {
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

    // Spatial biome soundscape + region discovery (~10 Hz) in FOOT/BOAT/CLASS_SELECT
    regionAmbienceAccumRef.current += dt;
    if (regionAmbienceAccumRef.current >= 0.1) {
      regionAmbienceAccumRef.current = 0;
      const sx = store.mode === 'BOAT' ? runtimeState.boat.x : runtimeState.player.x;
      const sz = store.mode === 'BOAT' ? runtimeState.boat.z : runtimeState.player.z;
      soundEngine.updateSpatialAmbience(sx, sz);

      if (store.mode === 'FOOT' || store.mode === 'BOAT') {
        const region = getWorldRegion(sx, sz);
        if (!store.discoveredRegions.includes(region)) {
          store.discoverRegion(region);
        }
      }
    }

    // Pause TPS movement & camera cleanly during non-FOOT modes or Beacon Ignition Cutscene
    if (store.mode !== 'FOOT' || store.beaconCutsceneActive) {
      camInitRef.current = false;
      velRef.current.x = 0;
      velRef.current.z = 0;
      return;
    }

    const cls = CHARACTER_CLASSES[store.classId];
    const p = runtimeState.player;
    const keys = keysRef.current;
    const controlsBlocked = store.logbookOpen || store.settingsOpen;

    // Timers decay
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);
    if (p.counterWindowTimer > 0) p.counterWindowTimer = Math.max(0, p.counterWindowTimer - dt);
    if (p.spellCooldownTimer > 0) p.spellCooldownTimer = Math.max(0, p.spellCooldownTimer - dt);
    if (p.veilVisionTimer > 0) p.veilVisionTimer = Math.max(0, p.veilVisionTimer - dt);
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

    // Trackpad-friendly keyboard camera turning via Arrow keys
    if (!controlsBlocked) {
      let yawTurn = 0;
      let pitchTurn = 0;
      if (keys.has('ArrowLeft')) yawTurn += 1;
      if (keys.has('ArrowRight')) yawTurn -= 1;
      if (keys.has('ArrowUp')) pitchTurn -= 1;
      if (keys.has('ArrowDown')) pitchTurn += 1;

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

    // Snappy exploration movement with responsive acceleration & crisp stopping
    const curWalk = getWalkableHeight(p.x, p.z);
    const curOnStructure = Boolean(curWalk.onPier || curWalk.onBridge);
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
        let inX = 0;
        let inZ = 0;
        if (keys.has('KeyW')) inZ += 1;
        if (keys.has('KeyS')) inZ -= 1;
        if (keys.has('KeyD')) inX += 1;
        if (keys.has('KeyA')) inX -= 1;

        strafeInput = inX;
        forwardInput = inZ;

        const inputLen = Math.hypot(inX, inZ);
        if (inputLen > 0.01) {
          hasMoveInput = true;
          inX /= inputLen;
          inZ /= inputLen;

          const camYaw = runtimeState.camera.yaw;
          const fwdX = -Math.sin(camYaw);
          const fwdZ = -Math.cos(camYaw);
          const rightX = Math.cos(camYaw);
          const rightZ = -Math.sin(camYaw);

          const dirX = fwdX * inZ + rightX * inX;
          const dirZ = fwdZ * inZ + rightZ * inX;

          const wantsSprint =
            (keys.has('ShiftLeft') || keys.has('ShiftRight')) &&
            p.action === 'idle' &&
            staminaRef.current > 2;
          sprinting = wantsSprint;

          const targetSpeed = wantsSprint ? cls.stats.sprintSpeed : cls.stats.moveSpeed;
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

    const moveVx = velRef.current.x;
    const moveVz = velRef.current.z;

    // Apply movement with smooth axis sliding
    const pPos = p as { x: number; y: number; z: number };
    const stepX = moveVx * dt;
    const stepZ = moveVz * dt;
    if (Math.abs(stepX) > 0.0001 || Math.abs(stepZ) > 0.0001) {
      const fullCheck = canWalkTo(
        pPos.x,
        pPos.z,
        curWalk.height,
        curOnStructure,
        pPos.x + stepX,
        pPos.z + stepZ
      );
      if (fullCheck.ok) {
        pPos.x += stepX;
        pPos.z += stepZ;
        pPos.y = fullCheck.height;
      } else {
        const xCheck = canWalkTo(
          pPos.x,
          pPos.z,
          curWalk.height,
          curOnStructure,
          pPos.x + stepX,
          pPos.z
        );
        if (xCheck.ok) {
          pPos.x += stepX;
          pPos.y = xCheck.height;
          velRef.current.z *= 0.3;
        } else {
          const zCheck = canWalkTo(
            pPos.x,
            pPos.z,
            curWalk.height,
            curOnStructure,
            pPos.x,
            pPos.z + stepZ
          );
          if (zCheck.ok) {
            pPos.z += stepZ;
            pPos.y = zCheck.height;
            velRef.current.x *= 0.3;
          } else {
            velRef.current.x *= 0.2;
            velRef.current.z *= 0.2;
          }
        }
      }
    } else {
      pPos.y = curWalk.height;
    }

    p.vx = moveVx;
    p.vz = moveVz;
    p.speed = Math.hypot(moveVx, moveVz);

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
      ) < 7.0;
    const distChapelPier = Math.hypot(
      p.x - WORLD_LANDMARKS.chapelPierTip.x,
      p.z - WORLD_LANDMARKS.chapelPierTip.z
    );
    const boatNearChapelPier =
      Math.hypot(
        runtimeState.boat.x - WORLD_LANDMARKS.chapelPierTip.x,
        runtimeState.boat.z - WORLD_LANDMARKS.chapelPierTip.z
      ) < 7.0;
    const distYann = Math.hypot(p.x - WORLD_LANDMARKS.yannPos.x, p.z - WORLD_LANDMARKS.yannPos.z);

    // Closest unread Lore Stele within 3.2m (covers all 5 steles!)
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

    if (distKatell < 4.2) {
      store.setInteractPrompt({
        id: 'katell',
        label: '[E] Parler à Katell la Guérisseuse',
        sublabel: 'Hameau de Ker-Ys · Soin & Rumeurs',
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
      (distBoardPier < 3.8 && boatNearBoardPier) ||
      (distChapelPier < 3.8 && boatNearChapelPier)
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
    } else {
      store.setInteractPrompt(null);
    }

    // Over-the-shoulder TPS camera (zero allocations)
    const dxC = p.x - WORLD_LANDMARKS.chapelCenter.x;
    const dzC = p.z - WORLD_LANDMARKS.chapelCenter.z;
    const lxC = dxC * CHAPEL_COS - dzC * CHAPEL_SIN;
    const lzC = dxC * CHAPEL_SIN + dzC * CHAPEL_COS;
    const insideChapel = Math.abs(lxC) < 2.3 && lzC > -3.1 && lzC < 3.2;

    const camYaw = runtimeState.camera.yaw;
    const camPitch = runtimeState.camera.pitch;
    const distance = insideChapel ? 3.2 : 5.5;
    const shoulderOffset = insideChapel ? 0.35 : 0.62;

    const horizDist = Math.cos(camPitch) * distance;
    const vertOffset = Math.sin(camPitch) * distance + (insideChapel ? 1.85 : 2.3);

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

    const desiredCamX =
      p.x + Math.sin(camYaw) * horizDist + rightX * shoulderOffset + windSwayX + shakeX;
    const desiredCamZ = p.z + Math.cos(camYaw) * horizDist + rightZ * shoulderOffset;
    const groundAtCam = getTerrainHeight(desiredCamX, desiredCamZ);
    const desiredCamY = Math.max(
      p.y + vertOffset + sprintBobY + shakeY,
      groundAtCam + 0.85,
      0.85
    );

    camTargetPosRef.current.set(desiredCamX, desiredCamY, desiredCamZ);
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
      const posAlpha = 1 - Math.exp(-dt * 12);
      const lookAlpha = 1 - Math.exp(-dt * 15);
      camera.position.lerp(camTargetPosRef.current, posAlpha);
      camCurrentLookRef.current.lerp(camLookAtRef.current, lookAlpha);
    }
    camera.lookAt(camCurrentLookRef.current);

    // Throttled HUD sync (~15 Hz)
    hudSyncAccumRef.current += dt;
    if (hudSyncAccumRef.current >= 0.066) {
      hudSyncAccumRef.current = 0;
      const spellReadyRatio = clamp(
        1 - p.spellCooldownTimer / cls.stats.spellCooldown,
        0,
        1
      );
      store.syncHudVitals({
        stamina: Math.round(staminaRef.current),
        spellReadyRatio,
        counterWindowActive: false,
        veilVisionActive: p.veilVisionTimer > 0,
      });
    }
  });
}
