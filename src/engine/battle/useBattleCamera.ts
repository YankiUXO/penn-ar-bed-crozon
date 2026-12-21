import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { getWalkableHeight } from '../../config/crozonWorld';
import { runtimeState, useGameStore } from '../../state/gameStore';
import { battleController } from './battleController';

const DEFAULT_EXPLORATION_FOV = 56;
const BATTLE_HALF_SPAN = 3.4;
const BATTLE_ENEMY_LATERAL = 1.4;

/**
 * R3F hook driving both the Expedition 33 reactive battle tick and dramatic
 * dynamic camera framing when `mode === 'BATTLE'`.
 * Zero allocations inside `useFrame`.
 */
export function useBattleCamera(): void {
  const { camera } = useThree();

  const initializedRef = useRef(false);
  const timeRef = useRef(0);
  const rollRef = useRef(0);

  // Pre-allocated vectors for zero-GC 60fps camera damping
  const targetPosRef = useRef(new THREE.Vector3());
  const targetLookRef = useRef(new THREE.Vector3());
  const currentLookRef = useRef(new THREE.Vector3());
  const heroPosRef = useRef(new THREE.Vector3());
  const focusEnemyPosRef = useRef(new THREE.Vector3());

  useFrame((_, rawDelta) => {
    const store = useGameStore.getState();

    if (store.mode !== 'BATTLE') {
      if (initializedRef.current) {
        initializedRef.current = false;
        rollRef.current = 0;
        if (camera instanceof THREE.PerspectiveCamera) {
          if (Math.abs(camera.fov - DEFAULT_EXPLORATION_FOV) > 0.05) {
            camera.fov = DEFAULT_EXPLORATION_FOV;
            camera.updateProjectionMatrix();
          }
        }
      }
      return;
    }

    const dt = Math.min(rawDelta, 0.05);
    timeRef.current += dt;

    // Advance the reactive turn-based combat state machine
    battleController.tickBattle(dt);

    const latestStore = useGameStore.getState();
    const battle = latestStore.battle;
    if (latestStore.mode !== 'BATTLE' || !battle.active) {
      return;
    }

    const rb = runtimeState.battle;
    const yaw = rb.stageYaw;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    // Stage anchors matching PlayerRig & WraithEntities (3.4m half-span, 2.8m enemy spacing)
    const heroX = rb.stageCenterX - fwdX * BATTLE_HALF_SPAN;
    const heroZ = rb.stageCenterZ - fwdZ * BATTLE_HALF_SPAN;
    const heroY = getWalkableHeight(heroX, heroZ).height;
    heroPosRef.current.set(heroX, heroY, heroZ);

    // Focus enemy: attacking enemy during enemy turn/counter, selected target during player turn
    const focusIdx =
      battle.phase === 'ENEMY_INTRO' ||
      battle.phase === 'ENEMY_TELEGRAPH' ||
      battle.phase === 'COUNTER_ANIM'
        ? rb.activeEnemyIndex
        : battle.selectedTargetIndex;

    const clampedIdx = Math.max(0, Math.min(1, focusIdx));
    const latSign = clampedIdx === 0 ? -1 : 1;
    const enemyX =
      rb.stageCenterX + fwdX * BATTLE_HALF_SPAN + rightX * (latSign * BATTLE_ENEMY_LATERAL);
    const enemyZ =
      rb.stageCenterZ + fwdZ * BATTLE_HALF_SPAN + rightZ * (latSign * BATTLE_ENEMY_LATERAL);
    const enemyY = getWalkableHeight(enemyX, enemyZ).height;
    focusEnemyPosRef.current.set(enemyX, enemyY, enemyZ);

    const t = timeRef.current;
    const sway = Math.sin(t * 0.72) * 0.16;
    const vertSway = Math.cos(t * 0.55) * 0.06;

    let targetFov = 46;
    let targetRoll = 0;
    let lerpSpeed = 4.8;

    const tp = targetPosRef.current;
    const tl = targetLookRef.current;

    switch (battle.cameraCue) {
      case 'hero_shoulder': {
        // Signature Expedition 33 low angled over-the-shoulder tactical shot
        tp.set(
          heroX - fwdX * 2.65 + rightX * (1.52 + sway * 0.45),
          heroY + 1.56 + vertSway,
          heroZ - fwdZ * 2.65 + rightZ * (1.52 + sway * 0.45)
        );
        // Look past hero's cloak & weapon toward the looming wraiths
        tl.set(
          rb.stageCenterX + fwdX * 2.3 + rightX * (latSign * 0.45),
          rb.stageY + 1.48,
          rb.stageCenterZ + fwdZ * 2.3 + rightZ * (latSign * 0.45)
        );
        targetFov = 46;
        targetRoll = -0.032;
        lerpSpeed = 4.6;
        break;
      }

      case 'action_closeup': {
        // Dynamic low push-in flank shot during Attack QTE & strike impact
        const qteProgress = battle.attackQte?.progress ?? 0.5;
        const pushIn = 0.35 * qteProgress;
        tp.set(
          heroX + fwdX * (1.15 + pushIn) + rightX * (2.65 - pushIn * 0.5),
          heroY + 1.38 + vertSway * 0.5,
          heroZ + fwdZ * (1.15 + pushIn) + rightZ * (2.65 - pushIn * 0.5)
        );
        tl.set(
          (heroX + enemyX) * 0.5 + fwdX * 0.35,
          (heroY + enemyY) * 0.5 + 1.25,
          (heroZ + enemyZ) * 0.5 + fwdZ * 0.35
        );
        targetFov = 42;
        targetRoll = 0.038;
        lerpSpeed = 7.2;
        break;
      }

      case 'enemy_focus': {
        // Tense medium-low angle framing the lunging wraith so telegraphs read clearly
        const telProg = battle.enemyTelegraph?.progress ?? 0;
        const tensionPush = telProg * 0.55;
        tp.set(
          heroX - fwdX * (1.75 - tensionPush) - rightX * (1.85 - sway * 0.3),
          heroY + 1.48 + vertSway * 0.4,
          heroZ - fwdZ * (1.75 - tensionPush) - rightZ * (1.85 - sway * 0.3)
        );
        tl.set(
          enemyX - fwdX * (telProg * 0.75),
          enemyY + 1.42,
          enemyZ - fwdZ * (telProg * 0.75)
        );
        targetFov = 45 - telProg * 3.0;
        targetRoll = 0.025;
        lerpSpeed = 6.4;
        break;
      }

      case 'parry_counter': {
        // Sweeping heroic whip-pan zoom on the slow-mo counter-attack!
        const sweep = Math.sin(t * 2.2) * 0.55;
        tp.set(
          heroX + fwdX * (1.85 + sweep * 0.3) - rightX * (2.15 - sweep * 0.65),
          heroY + 1.18,
          heroZ + fwdZ * (1.85 + sweep * 0.3) - rightZ * (2.15 - sweep * 0.65)
        );
        tl.set(
          (heroX + enemyX) * 0.5,
          (heroY + enemyY) * 0.5 + 1.22,
          (heroZ + enemyZ) * 0.5
        );
        targetFov = 38;
        targetRoll = -0.068;
        lerpSpeed = 10.5;
        break;
      }

      case 'wide_dramatic':
      default: {
        // Sweeping battle intro & victory vista of the misty ridge & menhir
        const orbitAng = yaw + 0.52 + Math.sin(t * 0.32) * 0.28;
        const dist = 8.4;
        tp.set(
          rb.stageCenterX + Math.sin(orbitAng) * dist,
          rb.stageY + 3.25 + vertSway,
          rb.stageCenterZ + Math.cos(orbitAng) * dist
        );
        tl.set(rb.stageCenterX, rb.stageY + 1.35, rb.stageCenterZ);
        targetFov = 50;
        targetRoll = -0.015;
        lerpSpeed = 3.8;
        break;
      }
    }

    // Never clip beneath the Crozon terrain slope
    const camGround = getWalkableHeight(tp.x, tp.z).height;
    if (tp.y < camGround + 0.72) {
      tp.y = camGround + 0.72;
    }

    if (!initializedRef.current) {
      initializedRef.current = true;
      camera.position.copy(tp);
      currentLookRef.current.copy(tl);
      rollRef.current = targetRoll;
    } else {
      const alpha = 1 - Math.exp(-lerpSpeed * dt);
      camera.position.lerp(tp, alpha);
      currentLookRef.current.lerp(tl, alpha);
      rollRef.current += (targetRoll - rollRef.current) * alpha;
    }

    // Apply decaying camera shake from parries, crits, and impacts
    if (runtimeState.camera.shake > 0.002) {
      const s = runtimeState.camera.shake * 0.22;
      camera.position.x += (Math.random() - 0.5) * s;
      camera.position.y += (Math.random() - 0.5) * s;
      runtimeState.camera.shake = Math.max(0, runtimeState.camera.shake - dt * 2.4);
    }

    camera.lookAt(currentLookRef.current);
    if (Math.abs(rollRef.current) > 0.0005) {
      camera.rotateZ(rollRef.current);
    }

    if (camera instanceof THREE.PerspectiveCamera) {
      const nextFov = camera.fov + (targetFov - camera.fov) * (1 - Math.exp(-5.5 * dt));
      if (Math.abs(nextFov - camera.fov) > 0.02) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }
    }
  });
}
