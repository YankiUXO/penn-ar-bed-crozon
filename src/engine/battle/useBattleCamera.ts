import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { getTerrainHeight, getWalkableHeight } from '../../config/crozonWorld';
import { runtimeState, useGameStore } from '../../state/gameStore';
import { battleController } from './battleController';

const DEFAULT_EXPLORATION_FOV = 56;
const BATTLE_HALF_SPAN = 3.4;
const BATTLE_ENEMY_LATERAL = 1.4;

function isSelfOrbitalSkill(skillId: string): boolean {
  return skillId === 'egide-granit' || skillId === 'chant-apaisement';
}

function isRangedOrAoeSkill(skillId: string): boolean {
  return (
    skillId === 'harpon-abysses' ||
    skillId === 'gwerz-dissonance' ||
    skillId === 'marque-annwn' ||
    skillId === 'etreinte-ronces'
  );
}

/**
 * R3F hook driving both the Expedition 33 / FF7 reactive battle tick and the
 * dynamic cinematic camera director when `mode === 'BATTLE'`.
 * Strictly zero allocations inside `useFrame`.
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
  const heroLivePosRef = useRef(new THREE.Vector3());
  const enemyLivePosRef = useRef(new THREE.Vector3());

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

    // Advance the reactive turn-based combat & FF7 choreography state machine
    battleController.tickBattle(dt);

    const latestStore = useGameStore.getState();
    const battle = latestStore.battle;
    if (latestStore.mode !== 'BATTLE' || !battle.active) {
      return;
    }

    const rb = runtimeState.battle;
    const cin = rb.cinematic;
    const yaw = rb.stageYaw;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    // Hero home & live choreographed position (matching PlayerRig)
    const heroHomeX = rb.stageCenterX - fwdX * BATTLE_HALF_SPAN;
    const heroHomeZ = rb.stageCenterZ - fwdZ * BATTLE_HALF_SPAN;
    const heroLiveX = heroHomeX + fwdX * cin.heroOffsetFwd + rightX * cin.heroOffsetSide;
    const heroLiveZ = heroHomeZ + fwdZ * cin.heroOffsetFwd + rightZ * cin.heroOffsetSide;
    const heroGroundY = getWalkableHeight(heroLiveX, heroLiveZ).height;
    const heroLiveY = heroGroundY + cin.heroJumpY;
    heroLivePosRef.current.set(heroLiveX, heroLiveY, heroLiveZ);

    // Focus enemy home & live swoop position (matching WraithEntities)
    const focusIdx =
      battle.phase === 'ENEMY_INTRO' ||
      battle.phase === 'ENEMY_TELEGRAPH' ||
      battle.phase === 'COUNTER_ANIM'
        ? rb.activeEnemyIndex
        : cin.kind !== 'none'
          ? cin.targetIndex
          : battle.selectedTargetIndex;

    const clampedIdx = Math.max(0, Math.min(1, focusIdx));
    const latSign = clampedIdx === 0 ? -1 : 1;
    const enemyHomeX =
      rb.stageCenterX + fwdX * BATTLE_HALF_SPAN + rightX * (latSign * BATTLE_ENEMY_LATERAL);
    const enemyHomeZ =
      rb.stageCenterZ + fwdZ * BATTLE_HALF_SPAN + rightZ * (latSign * BATTLE_ENEMY_LATERAL);
    const enemyHomeY = getWalkableHeight(enemyHomeX, enemyHomeZ).height;

    const lungeFwd =
      cin.kind === 'enemy_lunge' || cin.kind === 'parry_counter' ? cin.enemyLungeFwd : 0;
    const lungeSide =
      cin.kind === 'enemy_lunge' || cin.kind === 'parry_counter' ? cin.enemyLungeSide : 0;

    const enemyLiveX = enemyHomeX - fwdX * lungeFwd + rightX * lungeSide;
    const enemyLiveZ = enemyHomeZ - fwdZ * lungeFwd + rightZ * lungeSide;
    const enemyLiveY = getWalkableHeight(enemyLiveX, enemyLiveZ).height;
    enemyLivePosRef.current.set(enemyLiveX, enemyLiveY, enemyLiveZ);

    const t = timeRef.current;
    const sway = Math.sin(t * 0.72) * 0.14;
    const vertSway = Math.cos(t * 0.55) * 0.05;

    let targetFov = 46;
    let targetRoll = 0;
    let lerpSpeed = 5.0;

    const tp = targetPosRef.current;
    const tl = targetLookRef.current;

    // -------------------------------------------------------------------------
    // FF7-INSPIRED DYNAMIC CINEMATIC CAMERA DIRECTOR
    // -------------------------------------------------------------------------
    if (cin.kind === 'basic_attack' && cin.subPhase !== 'none') {
      if (cin.subPhase === 'windup') {
        // Tight heroic low-angle close-up on hero's face & weapon glinting
        tp.set(
          heroLiveX + fwdX * 1.7 + rightX * 1.4,
          heroLiveY + 1.25,
          heroLiveZ + fwdZ * 1.7 + rightZ * 1.4
        );
        tl.set(heroLiveX, heroLiveY + 1.42, heroLiveZ);
        targetFov = 45;
        targetRoll = -0.028;
        lerpSpeed = 8.5;
      } else if (cin.subPhase === 'approach') {
        // Dynamic low lateral tracking shot pacing alongside hero's charge
        tp.set(
          heroLiveX + fwdX * 0.65 + rightX * 3.15,
          heroGroundY + 1.18,
          heroLiveZ + fwdZ * 0.65 + rightZ * 3.15
        );
        tl.set(
          (heroLiveX + enemyHomeX) * 0.5,
          (heroLiveY + enemyHomeY) * 0.5 + 1.25,
          (heroLiveZ + enemyHomeZ) * 0.5
        );
        targetFov = 47;
        targetRoll = 0.035;
        lerpSpeed = 9.0;
      } else if (cin.subPhase === 'impact_slowmo') {
        // Dramatic low-angle Dutch-tilt slow-mo close-up right on the strike apex!
        const orbit = cin.phaseProgress * 0.45;
        const sideMult = 2.25 - orbit * 0.4;
        const fwdBack = 1.85 + orbit * 0.3;
        tp.set(
          enemyHomeX - fwdX * fwdBack + rightX * sideMult,
          enemyHomeY + 1.02,
          enemyHomeZ - fwdZ * fwdBack + rightZ * sideMult
        );
        tl.set(
          (heroLiveX + enemyHomeX) * 0.5,
          enemyHomeY + 1.28,
          (heroLiveZ + enemyHomeZ) * 0.5
        );
        targetFov = 38;
        targetRoll = 0.072;
        lerpSpeed = 11.0;
      } else {
        // Follow-through & agile return pull-back
        tp.set(
          heroHomeX - fwdX * 1.8 + rightX * 2.55,
          heroGroundY + 1.5,
          heroHomeZ - fwdZ * 1.8 + rightZ * 2.55
        );
        tl.set(
          (heroLiveX + enemyHomeX) * 0.5,
          rb.stageY + 1.32,
          (heroLiveZ + enemyHomeZ) * 0.5
        );
        targetFov = 46;
        targetRoll = 0.015;
        lerpSpeed = 6.0;
      }
    } else if (
      (cin.kind === 'skill' || cin.kind === 'lantern_heal') &&
      cin.subPhase !== 'none'
    ) {
      const skillId = cin.skillId;
      const selfOrbital = cin.kind === 'lantern_heal' || isSelfOrbitalSkill(skillId);
      const rangedAoe = isRangedOrAoeSkill(skillId);
      const isBriseMenhir = skillId === 'brise-menhir';

      if (selfOrbital) {
        // Sweeping 110° low heroic orbit around the casting hero & shield/candlelight VFX
        const ang = yaw - 0.55 + cin.progress * 1.95;
        const dist = 3.35 - Math.sin(cin.progress * Math.PI) * 0.35;
        tp.set(
          heroLiveX + Math.sin(ang) * dist,
          heroLiveY + 1.32 + Math.sin(cin.progress * Math.PI) * 0.28,
          heroLiveZ + Math.cos(ang) * dist
        );
        tl.set(heroLiveX, heroLiveY + 1.32, heroLiveZ);
        targetFov = cin.subPhase === 'impact_slowmo' ? 40 : 44;
        targetRoll = -0.035;
        lerpSpeed = 7.5;
      } else if (cin.subPhase === 'windup') {
        // Theatrical low close-up circling hero's distinct class silhouette & weapon
        const ang = yaw + 0.65 - cin.phaseProgress * 0.8;
        const dist = 2.65;
        tp.set(
          heroLiveX + Math.sin(ang) * dist,
          heroLiveY + 1.18,
          heroLiveZ + Math.cos(ang) * dist
        );
        tl.set(heroLiveX, heroLiveY + 1.48, heroLiveZ);
        targetFov = 44;
        targetRoll = -0.04;
        lerpSpeed = 8.0;
      } else if (isBriseMenhir && cin.subPhase === 'approach') {
        // Steep worm's-eye angle looking UP at the Garde-Menhir soaring 2.45m against the storm clouds!
        tp.set(
          heroLiveX + fwdX * 1.85 + rightX * 2.15,
          heroGroundY + 0.85,
          heroLiveZ + fwdZ * 1.85 + rightZ * 2.15
        );
        tl.set(heroLiveX, heroLiveY + 1.35, heroLiveZ);
        targetFov = 46;
        targetRoll = -0.06;
        lerpSpeed = 9.5;
      } else if (rangedAoe) {
        // Dramatic 75° sweeping orbital camera showing both casting hero & towering 3D spell devouring wraiths
        const sweep =
          cin.subPhase === 'approach'
            ? cin.phaseProgress * 0.35
            : 0.35 + cin.phaseProgress * 0.95;
        const orbAng = yaw + 1.05 - sweep * 1.15;
        const radius = cin.subPhase === 'impact_slowmo' ? 6.1 : 6.8;
        tp.set(
          rb.stageCenterX + Math.sin(orbAng) * radius,
          rb.stageY + (cin.subPhase === 'impact_slowmo' ? 1.95 : 2.35),
          rb.stageCenterZ + Math.cos(orbAng) * radius
        );
        const lookFocusX =
          skillId === 'harpon-abysses' || skillId === 'marque-annwn'
            ? (rb.stageCenterX + enemyHomeX) * 0.5
            : rb.stageCenterX + fwdX * 1.65;
        const lookFocusZ =
          skillId === 'harpon-abysses' || skillId === 'marque-annwn'
            ? (rb.stageCenterZ + enemyHomeZ) * 0.5
            : rb.stageCenterZ + fwdZ * 1.65;
        tl.set(lookFocusX, rb.stageY + 1.42, lookFocusZ);
        targetFov = cin.subPhase === 'impact_slowmo' ? 40 : 44;
        targetRoll = cin.subPhase === 'impact_slowmo' ? -0.052 : -0.028;
        lerpSpeed = 6.8;
      } else if (cin.subPhase === 'approach') {
        // Estoc d'Écume rapid flank tracking shot
        tp.set(
          heroLiveX + fwdX * 0.9 + rightX * 3.0,
          heroGroundY + 1.12,
          heroLiveZ + fwdZ * 0.9 + rightZ * 3.0
        );
        tl.set(
          (heroLiveX + enemyHomeX) * 0.5,
          enemyHomeY + 1.25,
          (heroLiveZ + enemyHomeZ) * 0.5
        );
        targetFov = 46;
        targetRoll = 0.042;
        lerpSpeed = 9.5;
      } else if (cin.subPhase === 'impact_slowmo') {
        // Low-angle Dutch-tilt slow-mo climax right on the erupting spires / X-slashes!
        const drift = cin.phaseProgress * 0.6;
        const sideSign = isBriseMenhir ? 1 : -1;
        tp.set(
          enemyHomeX - fwdX * (2.55 - drift * 0.35) + rightX * (sideSign * (2.7 - drift * 0.45)),
          enemyHomeY + 1.05,
          enemyHomeZ - fwdZ * (2.55 - drift * 0.35) + rightZ * (sideSign * (2.7 - drift * 0.45))
        );
        tl.set(enemyHomeX, enemyHomeY + 1.38, enemyHomeZ);
        targetFov = 38;
        targetRoll = sideSign * 0.075;
        lerpSpeed = 10.5;
      } else {
        // Follow-through & return
        tp.set(
          heroHomeX - fwdX * 2.1 + rightX * 2.3,
          heroGroundY + 1.55,
          heroHomeZ - fwdZ * 2.1 + rightZ * 2.3
        );
        tl.set(rb.stageCenterX + fwdX * 1.2, rb.stageY + 1.38, rb.stageCenterZ + fwdZ * 1.2);
        targetFov = 46;
        targetRoll = 0;
        lerpSpeed = 5.8;
      }
    } else if (cin.kind === 'parry_counter' && cin.subPhase !== 'none') {
      if (cin.subPhase === 'windup') {
        // Ultra-tight slow-mo steel clash freeze right beside hero's parrying blade!
        tp.set(
          heroHomeX + fwdX * 1.5 - rightX * 1.65,
          heroGroundY + 1.22,
          heroHomeZ + fwdZ * 1.5 - rightZ * 1.65
        );
        tl.set(heroHomeX + fwdX * 0.65, heroGroundY + 1.35, heroHomeZ + fwdZ * 0.65);
        targetFov = 39;
        targetRoll = -0.068;
        lerpSpeed = 12.5;
      } else if (cin.subPhase === 'approach') {
        // Sweeping whip-pan tracking the hero's leaping counter-charge
        tp.set(
          heroLiveX + fwdX * 1.2 - rightX * 2.65,
          heroGroundY + 1.15,
          heroLiveZ + fwdZ * 1.2 - rightZ * 2.65
        );
        tl.set(
          (heroLiveX + enemyHomeX) * 0.5,
          (heroLiveY + enemyHomeY) * 0.5 + 1.25,
          (heroLiveZ + enemyHomeZ) * 0.5
        );
        targetFov = 42;
        targetRoll = -0.045;
        lerpSpeed = 11.0;
      } else if (cin.subPhase === 'impact_slowmo') {
        // Blistering low Dutch-tilt close-up on the slow-mo counter cleave!
        const sweep = cin.phaseProgress * 0.7;
        tp.set(
          enemyHomeX - fwdX * 2.15 - rightX * (2.25 - sweep * 0.75),
          enemyHomeY + 1.0,
          enemyHomeZ - fwdZ * 2.15 - rightZ * (2.25 - sweep * 0.75)
        );
        tl.set(
          (heroLiveX + enemyHomeX) * 0.5,
          enemyHomeY + 1.28,
          (heroLiveZ + enemyHomeZ) * 0.5
        );
        targetFov = 37;
        targetRoll = 0.082;
        lerpSpeed = 12.0;
      } else {
        // Heroic aftermath pull-back
        tp.set(
          heroHomeX - fwdX * 2.3 + rightX * 1.85,
          heroGroundY + 1.52,
          heroHomeZ - fwdZ * 2.3 + rightZ * 1.85
        );
        tl.set(rb.stageCenterX + fwdX * 1.4, rb.stageY + 1.38, rb.stageCenterZ + fwdZ * 1.4);
        targetFov = 46;
        targetRoll = -0.02;
        lerpSpeed = 6.2;
      }
    } else if (cin.kind === 'enemy_lunge' && battle.phase === 'ENEMY_TELEGRAPH') {
      // Visceral over-the-hero's-shoulder shot watching the wraith physically swoop into the hero's face!
      const telProg = battle.enemyTelegraph?.progress ?? 0;
      tp.set(
        heroHomeX - fwdX * 2.15 - rightX * (1.58 - sway * 0.25),
        heroGroundY + 1.48 + vertSway * 0.4,
        heroHomeZ - fwdZ * 2.15 - rightZ * (1.58 - sway * 0.25)
      );
      tl.set(
        enemyLiveX,
        enemyLiveY + 1.38,
        enemyLiveZ
      );
      targetFov = 46 - telProg * 4.5;
      targetRoll = 0.028;
      lerpSpeed = 7.4;
    } else {
      // Standard Expedition 33 tactical cues (PLAYER_MENU, PLAYER_QTE, ENEMY_INTRO, INTRO/VICTORY)
      switch (battle.cameraCue) {
        case 'hero_shoulder': {
          tp.set(
            heroHomeX - fwdX * 2.65 + rightX * (1.52 + sway * 0.45),
            heroGroundY + 1.56 + vertSway,
            heroHomeZ - fwdZ * 2.65 + rightZ * (1.52 + sway * 0.45)
          );
          tl.set(
            rb.stageCenterX + fwdX * 2.3 + rightX * (latSign * 0.45),
            rb.stageY + 1.48,
            rb.stageCenterZ + fwdZ * 2.3 + rightZ * (latSign * 0.45)
          );
          targetFov = 46;
          targetRoll = -0.032;
          lerpSpeed = 4.8;
          break;
        }

        case 'action_closeup': {
          const qteProgress = battle.attackQte?.progress ?? 0.5;
          const pushIn = 0.35 * qteProgress;
          tp.set(
            heroHomeX + fwdX * (1.15 + pushIn) + rightX * (2.65 - pushIn * 0.5),
            heroGroundY + 1.38 + vertSway * 0.5,
            heroHomeZ + fwdZ * (1.15 + pushIn) + rightZ * (2.65 - pushIn * 0.5)
          );
          tl.set(
            (heroHomeX + enemyHomeX) * 0.5 + fwdX * 0.35,
            (heroGroundY + enemyHomeY) * 0.5 + 1.25,
            (heroHomeZ + enemyHomeZ) * 0.5 + fwdZ * 0.35
          );
          targetFov = 42;
          targetRoll = 0.038;
          lerpSpeed = 7.2;
          break;
        }

        case 'enemy_focus': {
          tp.set(
            heroHomeX - fwdX * 1.85 - rightX * (1.85 - sway * 0.3),
            heroGroundY + 1.48 + vertSway * 0.4,
            heroHomeZ - fwdZ * 1.85 - rightZ * (1.85 - sway * 0.3)
          );
          tl.set(enemyLiveX, enemyLiveY + 1.42, enemyLiveZ);
          targetFov = 45;
          targetRoll = 0.025;
          lerpSpeed = 6.4;
          break;
        }

        case 'parry_counter': {
          tp.set(
            heroHomeX + fwdX * 1.85 - rightX * 2.15,
            heroGroundY + 1.18,
            heroHomeZ + fwdZ * 1.85 - rightZ * 2.15
          );
          tl.set(
            (heroHomeX + enemyHomeX) * 0.5,
            (heroGroundY + enemyHomeY) * 0.5 + 1.22,
            (heroHomeZ + enemyHomeZ) * 0.5
          );
          targetFov = 38;
          targetRoll = -0.068;
          lerpSpeed = 10.5;
          break;
        }

        case 'wide_dramatic':
        default: {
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
    }

    // Clamp camera Y cleanly above both analytical terrain & piers so hills NEVER clip into the lens
    const terrainY = getTerrainHeight(tp.x, tp.z);
    const walkableY = getWalkableHeight(tp.x, tp.z).height;
    const minCamY = Math.max(terrainY, walkableY) + 0.68;
    if (tp.y < minCamY) {
      tp.y = minCamY;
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

    // Decaying camera shake (amplified slightly during hit-stop / impact beats)
    if (runtimeState.camera.shake > 0.002) {
      const s = runtimeState.camera.shake * 0.24;
      camera.position.x += (Math.random() - 0.5) * s;
      camera.position.y += (Math.random() - 0.5) * s;
      runtimeState.camera.shake = Math.max(0, runtimeState.camera.shake - dt * 2.2);
    }

    camera.lookAt(currentLookRef.current);
    if (Math.abs(rollRef.current) > 0.0005) {
      camera.rotateZ(rollRef.current);
    }

    if (camera instanceof THREE.PerspectiveCamera) {
      const nextFov = camera.fov + (targetFov - camera.fov) * (1 - Math.exp(-6.2 * dt));
      if (Math.abs(nextFov - camera.fov) > 0.02) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }
    }
  });
}
