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
    const heroHomeY = getWalkableHeight(heroHomeX, heroHomeZ).height;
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
    // V5 FF7-INSPIRED DYNAMIC CINEMATIC CAMERA DIRECTOR
    // -------------------------------------------------------------------------
    if (cin.kind === 'basic_attack' && cin.subPhase !== 'none') {
      if (cin.subPhase === 'windup') {
        // Crisp 3/4 front-side medium close-up (~3.2m) showcasing V5 class face, headgear & weapon glint
        const pan = cin.phaseProgress * 0.25;
        const fwdDist = 2.45 - pan * 0.5;
        const sideDist = 2.05 + pan * 0.45;
        tp.set(
          heroLiveX + fwdX * fwdDist + rightX * sideDist,
          heroLiveY + 1.24,
          heroLiveZ + fwdZ * fwdDist + rightZ * sideDist
        );
        tl.set(heroLiveX, heroLiveY + 1.44, heroLiveZ);
        targetFov = 43;
        targetRoll = -0.025;
        lerpSpeed = 8.5;
      } else if (cin.subPhase === 'approach') {
        // Heroic ~4.2m 3/4 side-front tracking shot (62 deg off front-right) — never behind/under cape!
        const anchorX = heroLiveX * 0.55 + enemyHomeX * 0.45;
        const anchorZ = heroLiveZ * 0.55 + enemyHomeZ * 0.45;
        tp.set(
          anchorX + fwdX * 1.45 + rightX * 3.9,
          Math.max(heroGroundY, enemyHomeY) + 1.24,
          anchorZ + fwdZ * 1.45 + rightZ * 3.9
        );
        tl.set(
          heroLiveX * 0.5 + enemyHomeX * 0.5,
          heroGroundY + 1.24 + cin.heroJumpY * 0.45,
          heroLiveZ * 0.5 + enemyHomeZ * 0.5
        );
        targetFov = 46;
        targetRoll = 0.032;
        lerpSpeed = 8.8;
      } else if (cin.subPhase === 'impact_slowmo') {
        // Dramatic ~4.0m low 3/4 side-front Dutch-tilt slow-mo close-up framing hero + weapon arc + struck wraith!
        const drift = cin.phaseProgress * 0.5;
        const clashX = heroLiveX * 0.42 + enemyHomeX * 0.58;
        const clashZ = heroLiveZ * 0.42 + enemyHomeZ * 0.58;
        tp.set(
          clashX - fwdX * (1.25 - drift * 0.3) + rightX * (3.75 - drift * 0.35),
          enemyHomeY + 1.12,
          clashZ - fwdZ * (1.25 - drift * 0.3) + rightZ * (3.75 - drift * 0.35)
        );
        tl.set(clashX, enemyHomeY + 1.28, clashZ);
        targetFov = 39;
        targetRoll = 0.06;
        lerpSpeed = 10.5;
      } else {
        // Follow-through & agile return pull-back
        tp.set(
          heroHomeX - fwdX * 2.1 + rightX * 2.75,
          heroHomeY + 1.54,
          heroHomeZ - fwdZ * 2.1 + rightZ * 2.75
        );
        tl.set(
          (heroLiveX + enemyHomeX) * 0.5,
          rb.stageY + 1.34,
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
        // Sweeping front-side heroic arc (~3.4m) showcasing sculpted face, gear & shield/candlelight VFX
        const arcAngle = -0.45 + cin.progress * 1.45; // sweeps cleanly across hero's front/sides
        const dist = 3.45 - Math.sin(cin.progress * Math.PI) * 0.25;
        const cosA = Math.cos(arcAngle);
        const sinA = Math.sin(arcAngle);
        tp.set(
          heroLiveX + (fwdX * cosA + rightX * sinA) * dist,
          heroLiveY + 1.32 + Math.sin(cin.progress * Math.PI) * 0.22,
          heroLiveZ + (fwdZ * cosA + rightZ * sinA) * dist
        );
        tl.set(heroLiveX, heroLiveY + 1.36, heroLiveZ);
        targetFov = cin.subPhase === 'impact_slowmo' ? 41 : 44;
        targetRoll = -0.032;
        lerpSpeed = 7.5;
      } else if (cin.subPhase === 'windup') {
        // Crisp 3/4 front-side medium close-up (~3.2m, slightly low angle) highlighting unique V5 class identity!
        const arcAng = 0.52 + cin.phaseProgress * 0.36; // ~30 deg -> ~50 deg off front-right
        const dist = 3.2;
        const cosA = Math.cos(arcAng);
        const sinA = Math.sin(arcAng);
        tp.set(
          heroLiveX + (fwdX * cosA + rightX * sinA) * dist,
          heroLiveY + 1.24,
          heroLiveZ + (fwdZ * cosA + rightZ * sinA) * dist
        );
        tl.set(heroLiveX, heroLiveY + 1.46, heroLiveZ);
        targetFov = 42;
        targetRoll = -0.028;
        lerpSpeed = 8.2;
      } else if (isBriseMenhir && cin.subPhase === 'approach') {
        // Epic ~4.3m low 3/4 side-front angle (62 deg off front-right) looking dramatically UP & ACROSS
        // at the soaring warrior, raised runic hammer, billowing cloak silhouette & targeted wraiths — NEVER under the cape!
        const anchorX = heroLiveX * 0.5 + enemyHomeX * 0.5;
        const anchorZ = heroLiveZ * 0.5 + enemyHomeZ * 0.5;
        tp.set(
          anchorX + fwdX * 1.85 + rightX * 3.85,
          Math.min(heroGroundY, enemyHomeY) + 1.05,
          anchorZ + fwdZ * 1.85 + rightZ * 3.85
        );
        tl.set(
          heroLiveX * 0.62 + enemyHomeX * 0.38,
          heroGroundY + 1.15 + cin.heroJumpY * 0.58,
          heroLiveZ * 0.62 + enemyHomeZ * 0.38
        );
        targetFov = 46;
        targetRoll = -0.048;
        lerpSpeed = 9.0;
      } else if (rangedAoe) {
        // Dramatic 75 deg sweeping orbital camera framing both casting hero & towering 3D spell devouring wraiths
        const sweep =
          cin.subPhase === 'approach'
            ? cin.phaseProgress * 0.35
            : 0.35 + cin.phaseProgress * 0.95;
        const orbAng = yaw + 1.05 - sweep * 1.15;
        const radius = cin.subPhase === 'impact_slowmo' ? 6.2 : 6.85;
        tp.set(
          rb.stageCenterX + Math.sin(orbAng) * radius,
          rb.stageY + (cin.subPhase === 'impact_slowmo' ? 1.98 : 2.35),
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
        targetRoll = cin.subPhase === 'impact_slowmo' ? -0.05 : -0.028;
        lerpSpeed = 6.8;
      } else if (cin.subPhase === 'approach') {
        // Estoc d'Écume ~4.2m low 3/4 front-left tracking shot framing blazing flash-step & target
        const anchorX = heroLiveX * 0.52 + enemyHomeX * 0.48;
        const anchorZ = heroLiveZ * 0.52 + enemyHomeZ * 0.48;
        tp.set(
          anchorX + fwdX * 1.65 - rightX * 3.85,
          Math.max(heroGroundY, enemyHomeY) + 1.18,
          anchorZ + fwdZ * 1.65 - rightZ * 3.85
        );
        tl.set(
          heroLiveX * 0.48 + enemyHomeX * 0.52,
          enemyHomeY + 1.26,
          heroLiveZ * 0.48 + enemyHomeZ * 0.52
        );
        targetFov = 46;
        targetRoll = 0.04;
        lerpSpeed = 9.2;
      } else if (cin.subPhase === 'impact_slowmo') {
        // Heroic ~4.2m low 3/4 side-front slow-mo climax framing striking hero, wraiths & erupting granite spires / X-slashes!
        const drift = cin.phaseProgress * 0.55;
        const sideSign = isBriseMenhir ? 1 : -1;
        const clashX = heroLiveX * 0.38 + enemyHomeX * 0.62;
        const clashZ = heroLiveZ * 0.38 + enemyHomeZ * 0.62;
        tp.set(
          clashX - fwdX * (1.45 - drift * 0.35) + rightX * (sideSign * (3.95 - drift * 0.35)),
          enemyHomeY + 1.16,
          clashZ - fwdZ * (1.45 - drift * 0.35) + rightZ * (sideSign * (3.95 - drift * 0.35))
        );
        tl.set(clashX, enemyHomeY + 1.38, clashZ);
        targetFov = 40;
        targetRoll = sideSign * 0.058;
        lerpSpeed = 10.0;
      } else {
        // Follow-through & return
        tp.set(
          heroHomeX - fwdX * 2.25 + rightX * 2.45,
          heroHomeY + 1.56,
          heroHomeZ - fwdZ * 2.25 + rightZ * 2.45
        );
        tl.set(rb.stageCenterX + fwdX * 1.2, rb.stageY + 1.38, rb.stageCenterZ + fwdZ * 1.2);
        targetFov = 46;
        targetRoll = 0;
        lerpSpeed = 5.8;
      }
    } else if (cin.kind === 'parry_counter' && cin.subPhase !== 'none') {
      if (cin.subPhase === 'windup') {
        // Tight 3/4 front-left slow-mo steel clash freeze beside hero's parrying blade!
        tp.set(
          heroHomeX + fwdX * 2.15 - rightX * 2.15,
          heroHomeY + 1.24,
          heroHomeZ + fwdZ * 2.15 - rightZ * 2.15
        );
        tl.set(heroHomeX + fwdX * 0.55, heroHomeY + 1.38, heroHomeZ + fwdZ * 0.55);
        targetFov = 40;
        targetRoll = -0.058;
        lerpSpeed = 12.0;
      } else if (cin.subPhase === 'approach') {
        // Sweeping ~4.1m 3/4 side-front whip-pan tracking the hero's leaping counter-charge
        const anchorX = heroLiveX * 0.5 + enemyHomeX * 0.5;
        const anchorZ = heroLiveZ * 0.5 + enemyHomeZ * 0.5;
        tp.set(
          anchorX + fwdX * 1.55 - rightX * 3.75,
          Math.max(heroGroundY, enemyHomeY) + 1.18,
          anchorZ + fwdZ * 1.55 - rightZ * 3.75
        );
        tl.set(
          anchorX,
          heroGroundY + 1.24 + cin.heroJumpY * 0.45,
          anchorZ
        );
        targetFov = 43;
        targetRoll = -0.042;
        lerpSpeed = 10.5;
      } else if (cin.subPhase === 'impact_slowmo') {
        // Blistering ~3.9m low 3/4 side-front Dutch-tilt close-up on the slow-mo counter cleave!
        const sweep = cin.phaseProgress * 0.6;
        const clashX = heroLiveX * 0.42 + enemyHomeX * 0.58;
        const clashZ = heroLiveZ * 0.42 + enemyHomeZ * 0.58;
        tp.set(
          clashX - fwdX * 1.4 - rightX * (3.65 - sweep * 0.55),
          enemyHomeY + 1.12,
          clashZ - fwdZ * 1.4 - rightZ * (3.65 - sweep * 0.55)
        );
        tl.set(clashX, enemyHomeY + 1.28, clashZ);
        targetFov = 38;
        targetRoll = 0.068;
        lerpSpeed = 11.5;
      } else {
        // Heroic aftermath pull-back
        tp.set(
          heroHomeX - fwdX * 2.45 + rightX * 1.95,
          heroHomeY + 1.54,
          heroHomeZ - fwdZ * 2.45 + rightZ * 1.95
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
        heroHomeX - fwdX * 2.25 - rightX * (1.68 - sway * 0.25),
        heroHomeY + 1.52 + vertSway * 0.4,
        heroHomeZ - fwdZ * 2.25 - rightZ * (1.68 - sway * 0.25)
      );
      tl.set(enemyLiveX, enemyLiveY + 1.38, enemyLiveZ);
      targetFov = 46 - telProg * 4.5;
      targetRoll = 0.026;
      lerpSpeed = 7.4;
    } else {
      // Standard Expedition 33 tactical cues (PLAYER_MENU, PLAYER_QTE, ENEMY_INTRO, INTRO/VICTORY)
      switch (battle.cameraCue) {
        case 'hero_shoulder': {
          // Unobstructed tactical over-the-shoulder framing hero on left third & BOTH V5 Wraiths + Dolmen ahead!
          tp.set(
            heroHomeX - fwdX * 2.85 + rightX * (1.72 + sway * 0.42),
            heroHomeY + 1.62 + vertSway,
            heroHomeZ - fwdZ * 2.85 + rightZ * (1.72 + sway * 0.42)
          );
          tl.set(
            rb.stageCenterX + fwdX * 2.55 + rightX * (latSign * 0.28),
            rb.stageY + 1.46,
            rb.stageCenterZ + fwdZ * 2.55 + rightZ * (latSign * 0.28)
          );
          targetFov = 47;
          targetRoll = -0.026;
          lerpSpeed = 4.8;
          break;
        }

        case 'action_closeup': {
          // Dynamic 3/4 side framing during Attack Timing QTE
          const qteProgress = battle.attackQte?.progress ?? 0.5;
          const pushIn = 0.3 * qteProgress;
          tp.set(
            heroHomeX + fwdX * (1.55 + pushIn) + rightX * (3.25 - pushIn * 0.4),
            heroHomeY + 1.36 + vertSway * 0.4,
            heroHomeZ + fwdZ * (1.55 + pushIn) + rightZ * (3.25 - pushIn * 0.4)
          );
          tl.set(
            (heroHomeX + enemyHomeX) * 0.5 + fwdX * 0.25,
            (heroHomeY + enemyHomeY) * 0.5 + 1.28,
            (heroHomeZ + enemyHomeZ) * 0.5 + fwdZ * 0.25
          );
          targetFov = 43;
          targetRoll = 0.032;
          lerpSpeed = 7.2;
          break;
        }

        case 'enemy_focus': {
          tp.set(
            heroHomeX - fwdX * 2.05 - rightX * (1.95 - sway * 0.3),
            heroHomeY + 1.52 + vertSway * 0.4,
            heroHomeZ - fwdZ * 2.05 - rightZ * (1.95 - sway * 0.3)
          );
          tl.set(enemyLiveX, enemyLiveY + 1.42, enemyLiveZ);
          targetFov = 45;
          targetRoll = 0.024;
          lerpSpeed = 6.4;
          break;
        }

        case 'parry_counter': {
          tp.set(
            heroHomeX + fwdX * 1.9 - rightX * 3.4,
            heroHomeY + 1.22,
            heroHomeZ + fwdZ * 1.9 - rightZ * 3.4
          );
          tl.set(
            (heroHomeX + enemyHomeX) * 0.5,
            (heroHomeY + enemyHomeY) * 0.5 + 1.24,
            (heroHomeZ + enemyHomeZ) * 0.5
          );
          targetFov = 39;
          targetRoll = -0.058;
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
