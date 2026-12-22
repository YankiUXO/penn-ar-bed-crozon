import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  getTerrainHeight,
  getWalkableHeight,
  WORLD_LANDMARKS,
} from '../../config/crozonWorld';
import {
  BRASPARTS_CHAPEL_FACING_YAW,
  BRASPARTS_HERMIT_WORLD,
} from '../../config/worldColliders';
import { runtimeState, useGameStore } from '../../state/gameStore';
import { battleController } from './battleController';

const DEFAULT_EXPLORATION_FOV = 56;
const BATTLE_HALF_SPAN = 3.4;
const BATTLE_ENEMY_LATERAL = 1.4;
const BEACON_CUTSCENE_DURATION = 4.2;
const BRASPARTS_BELL_CUTSCENE_DURATION = 4.8;
const BRASPARTS_COS = Math.cos(BRASPARTS_CHAPEL_FACING_YAW);
const BRASPARTS_SIN = Math.sin(BRASPARTS_CHAPEL_FACING_YAW);

function isSelfOrbitalSkill(skillId: string): boolean {
  return skillId === 'egide-granit' || skillId === 'chant-apaisement';
}

function isRangedOrAoeSkill(skillId: string): boolean {
  return (
    skillId === 'harpon-abysses' ||
    skillId === 'gwerz-dissonance' ||
    skillId === 'marque-annwn' ||
    skillId === 'etreinte-ronces' ||
    skillId === 'seisme-alignements' ||
    skillId === 'vague-iroise' ||
    skillId === 'requiem-ys'
  );
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/**
 * R3F hook driving:
 *  1) V5/V6 Expedition 33 & FF7 Battle Tick + Dynamic Battle Camera Director (`BATTLE`)
 *  2) Live 3D Class Showcase Camera (`CLASS_SELECT`)
 *  3) Menhir Palm-on-Stone Ritual Camera (`RITUAL_QTE`)
 *  4) Cinematic RPG Dialogue Camera framing Yann le Veilleur, Katell, or Frère Ronan (`DIALOGUE`)
 *  5) 4.2s Sweeping Open-Sea Beacon & Drowned Spires of Ys Cutscene (`beaconCutsceneActive`)
 *  6) 4.8s Sweeping Mont Saint-Michel de Brasparts Sanctuary Bell Cutscene (`braspartsBellCutsceneActive`)
 * Strictly zero allocations inside `useFrame`.
 */
export function useBattleCamera(): void {
  const { camera } = useThree();

  const activeDirectorModeRef = useRef<string>('NONE');
  const timeRef = useRef(0);
  const rollRef = useRef(0);
  const beaconElapsedRef = useRef(0);
  const braspartsElapsedRef = useRef(0);
  const lastStageRef = useRef({ x: 0, z: 0, valid: false });

  // Pre-allocated vectors for zero-GC 60fps camera damping
  const targetPosRef = useRef(new THREE.Vector3());
  const targetLookRef = useRef(new THREE.Vector3());
  const currentLookRef = useRef(new THREE.Vector3());

  useFrame((_, rawDelta) => {
    const store = useGameStore.getState();
    const dt = Math.min(rawDelta, 0.05);
    timeRef.current += dt;

    const directorMode = store.braspartsBellCutsceneActive
      ? 'BRASPARTS_BELL_CUTSCENE'
      : store.beaconCutsceneActive
        ? 'BEACON_CUTSCENE'
        : store.mode === 'BATTLE' ||
            store.mode === 'CLASS_SELECT' ||
            store.mode === 'RITUAL_QTE' ||
            store.mode === 'DIALOGUE'
          ? store.mode
          : 'NONE';

    if (directorMode === 'NONE') {
      if (activeDirectorModeRef.current !== 'NONE') {
        activeDirectorModeRef.current = 'NONE';
        rollRef.current = 0;
        beaconElapsedRef.current = 0;
        braspartsElapsedRef.current = 0;
        lastStageRef.current.valid = false;
        if (camera instanceof THREE.PerspectiveCamera) {
          if (Math.abs(camera.fov - DEFAULT_EXPLORATION_FOV) > 0.05) {
            camera.fov = DEFAULT_EXPLORATION_FOV;
            camera.updateProjectionMatrix();
          }
        }
      }
      return;
    }

    const modeJustSwitched = activeDirectorModeRef.current !== directorMode;
    if (modeJustSwitched) {
      activeDirectorModeRef.current = directorMode;
      if (directorMode === 'BEACON_CUTSCENE') {
        beaconElapsedRef.current = 0;
      } else if (directorMode === 'BRASPARTS_BELL_CUTSCENE') {
        braspartsElapsedRef.current = 0;
      }
    }

    const tp = targetPosRef.current;
    const tl = targetLookRef.current;
    const t = timeRef.current;
    let targetFov = 46;
    let targetRoll = 0;
    let lerpSpeed = 5.0;
    let clampToGround = true;

    // =========================================================================
    // 0. 4.8s SWEEPING BRASPARTS SANCTUARY BELL CUTSCENE
    // =========================================================================
    if (directorMode === 'BRASPARTS_BELL_CUTSCENE') {
      braspartsElapsedRef.current += dt;
      const p = smoothstep(braspartsElapsedRef.current / BRASPARTS_BELL_CUTSCENE_DURATION);
      const bc = WORLD_LANDMARKS.braspartsChapel;
      const chapelY = getTerrainHeight(bc.x, bc.z);

      // Arc in chapel-local coords from front SW terrace upward past swinging clocher-mur bell & Frère Ronan
      const lx = -2.2 + (-6.8 - -2.2) * p - Math.sin(p * Math.PI) * 1.8;
      const lz = 11.2 + (-2.5 - 11.2) * p;
      const camX = bc.x + lx * BRASPARTS_COS + lz * BRASPARTS_SIN;
      const camZ = bc.z - lx * BRASPARTS_SIN + lz * BRASPARTS_COS;
      const camY = chapelY + 2.2 + p * 11.6 + Math.sin(p * Math.PI) * 1.6;
      tp.set(camX, camY, camZ);

      // Look from swinging bronze bell (-0.46, +7.3, +3.43) outward toward Yeun Elez & Monts d'Arrée
      const bellWx = bc.x + -0.46 * BRASPARTS_COS + 3.43 * BRASPARTS_SIN;
      const bellWz = bc.z - -0.46 * BRASPARTS_SIN + 3.43 * BRASPARTS_COS;
      const bellWy = chapelY + 7.25;
      const sweepT = smoothstep((p - 0.32) / 0.68);
      const yeunX = WORLD_LANDMARKS.yeunEncounter.x * 0.68 + WORLD_LANDMARKS.rochRuzSummit.x * 0.32;
      const yeunZ = WORLD_LANDMARKS.yeunEncounter.z * 0.68 + WORLD_LANDMARKS.rochRuzSummit.z * 0.32;
      tl.set(
        bellWx + (yeunX - bellWx) * sweepT,
        bellWy + (48.0 - bellWy) * sweepT,
        bellWz + (yeunZ - bellWz) * sweepT
      );
      targetFov = 52 - p * 8;
      targetRoll = Math.sin(p * Math.PI) * -0.022;
      lerpSpeed = 3.2;
      clampToGround = false;
    }
    // =========================================================================
    // 1. 4.2s SWEEPING BEACON IGNITION & DROWNED SPIRES OF YS CUTSCENE
    // =========================================================================
    else if (directorMode === 'BEACON_CUTSCENE') {
      beaconElapsedRef.current += dt;
      const p = smoothstep(beaconElapsedRef.current / BEACON_CUTSCENE_DURATION);

      // Sweep majestically from Chapel cliff overlook out over the bay toward the
      // igniting twin Open Sea iron beacons (-2, -42) & distant Drowned Spires of Ys (-2, -74)!
      tp.set(
        20.0 + (2.5 - 20.0) * p,
        9.4 + Math.sin(p * Math.PI) * 2.8 + p * 1.4,
        -16.5 + (-25.5 - -16.5) * p
      );
      tl.set(
        -2.0,
        3.8 + p * 4.8,
        -42.0 + (-74.0 - -42.0) * p
      );
      targetFov = 54 - p * 10;
      targetRoll = Math.sin(p * Math.PI) * -0.02;
      lerpSpeed = 3.2;
      clampToGround = false;
    }
    // =========================================================================
    // 2. LIVE 3D CLASS SHOWCASE CAMERA (CLASS_SELECT — Hameau de Ker-Ys!)
    // =========================================================================
    else if (directorMode === 'CLASS_SELECT') {
      const sp = WORLD_LANDMARKS.playerSpawn;
      const heroY = getWalkableHeight(sp.x, sp.z).height;
      // In Hameau de Ker-Ys (-2.0, 9.2, 100.5) the entire village green is tabletop-flat at 9.2m!
      // Position camera front-right (~24 deg off North-East, dist 3.55m) so the sculpted Blender hero
      // stands unobstructed head-to-boots in the open right 45% with mossy cottages & crackling hearth behind!
      const orbitAng = 0.4 + Math.sin(t * 0.24) * 0.14;
      const dist = 3.55;
      const fwdX = 0;
      const fwdZ = -1;
      const rightX = 1;
      const rightZ = 0;
      const cosA = Math.cos(orbitAng);
      const sinA = Math.sin(orbitAng);

      const camX = sp.x + (fwdX * cosA + rightX * sinA) * dist;
      const camZ = sp.z + (fwdZ * cosA + rightZ * sinA) * dist;
      const camGround = Math.max(getTerrainHeight(camX, camZ), getWalkableHeight(camX, camZ).height);
      const camY = Math.max(heroY + 1.24, camGround + 0.85) + Math.sin(t * 0.45) * 0.04;
      tp.set(camX, camY, camZ);

      // Compute exact camera-left horizontal unit vector:
      // viewDir = normalize(sp - camPos) = (vx, vz), camRight = (-vz, vx) -> camLeft = (vz, -vx)
      const dx = sp.x - camX;
      const dz = sp.z - camZ;
      const dLen = Math.hypot(dx, dz) || 1;
      const vx = dx / dLen;
      const vz = dz / dLen;
      const camLeftX = vz;
      const camLeftZ = -vx;

      // Shift lookAt ~1.05m to the CAMERA'S LEFT so the full sculpted Blender character
      // stands proudly in the open right 45% of the viewport, clear of left-side cards!
      tl.set(
        sp.x + camLeftX * 1.05,
        heroY + 1.04,
        sp.z + camLeftZ * 1.05
      );
      targetFov = 44;
      targetRoll = -0.008;
      lerpSpeed = 4.6;
    }
    // =========================================================================
    // 3. MENHIR PALM-ON-STONE RITUAL CAMERA (RITUAL_QTE)
    // =========================================================================
    else if (directorMode === 'RITUAL_QTE') {
      const m = WORLD_LANDMARKS.menhir;
      const mY = getWalkableHeight(m.x, m.z).height;
      const dx = WORLD_LANDMARKS.coveBeachSpawn.x - m.x;
      const dz = WORLD_LANDMARKS.coveBeachSpawn.z - m.z;
      const len = Math.hypot(dx, dz) || 1;
      const dirX = dx / len;
      const dirZ = dz / len;
      const sideX = -dirZ;
      const sideZ = dirX;

      const sway = Math.sin(t * 0.55) * 0.32;
      tp.set(
        m.x + dirX * 2.55 + sideX * (2.95 + sway),
        mY + 1.48 + Math.cos(t * 0.42) * 0.08,
        m.z + dirZ * 2.55 + sideZ * (2.95 + sway)
      );
      tl.set(
        m.x + dirX * 0.68,
        mY + 1.85,
        m.z + dirZ * 0.68
      );
      targetFov = 45;
      targetRoll = -0.025;
      lerpSpeed = 4.5;
    }
    // =========================================================================
    // 4. CINEMATIC RPG DIALOGUE CAMERA (Yann le Veilleur OR Katell la Guérisseuse)
    // =========================================================================
    else if (directorMode === 'DIALOGUE') {
      const sway = Math.sin(t * 0.48) * 0.09;
      const vert = Math.cos(t * 0.38) * 0.03;

      if (store.activeNpc === 'katell') {
        const katell = WORLD_LANDMARKS.katellPos;
        const katellY = getWalkableHeight(katell.x, katell.z).height;
        // Crisp 2.26m front-3/4 medium close-up (clear of the hero at 1.4, 97.6) framing
        // Katell's sculpted Breton wimple, spiral brooch, herbal rack & warm cottage in the upper 56%!
        tp.set(
          katell.x - 1.55 + sway,
          katellY + 1.44 + vert,
          katell.z + 1.65 + sway * 0.35
        );
        tl.set(
          katell.x + 0.1,
          katellY + 1.12,
          katell.z - 0.08
        );
        targetFov = 39;
        targetRoll = -0.008;
        lerpSpeed = 6.5;
      } else if (store.activeNpc === 'ronan') {
        const ronanY = getWalkableHeight(BRASPARTS_HERMIT_WORLD.x, BRASPARTS_HERMIT_WORLD.z).height;
        // Crisp 2.25m front-3/4 medium close-up along Brasparts porch vector framing Frère Ronan,
        // his storm lantern, and the stone chapel clocher-mur cleanly in the upper 56%.
        const camLx = 0.99;
        const camLz = 6.4;
        const lookLx = 1.55;
        const lookLz = 4.15;
        const bc = WORLD_LANDMARKS.braspartsChapel;
        tp.set(
          bc.x + camLx * BRASPARTS_COS + camLz * BRASPARTS_SIN + sway,
          ronanY + 1.46 + vert,
          bc.z - camLx * BRASPARTS_SIN + camLz * BRASPARTS_COS + sway * 0.35
        );
        tl.set(
          bc.x + lookLx * BRASPARTS_COS + lookLz * BRASPARTS_SIN,
          ronanY + 1.16,
          bc.z - lookLx * BRASPARTS_SIN + lookLz * BRASPARTS_COS
        );
        targetFov = 41;
        targetRoll = -0.008;
        lerpSpeed = 5.8;
      } else {
        const yann = WORLD_LANDMARKS.yannPos;
        const yannY = getWalkableHeight(yann.x, yann.z).height;
        // Front-west porch medium close-up ~2.26m out along (-0.72, +0.69) from npc_yann.glb,
        // framing Yann's sculpted silver beard, leather eye-patch, gesturing hands over the
        // nautical chart barrel, warm lantern & candlelit chapel doorway in the upper 56%!
        tp.set(
          yann.x - 0.72 * 2.26 - 0.22 + sway,
          yannY + 1.54 + vert,
          yann.z + 0.69 * 2.26 - 0.2 + sway * 0.35
        );
        tl.set(
          yann.x + 0.1,
          yannY + 1.22,
          yann.z - 0.1
        );
        targetFov = 41;
        targetRoll = -0.01;
        lerpSpeed = 5.2;
      }
    }
    // =========================================================================
    // 5. V5/V6 FF7 & EXPEDITION 33 BATTLE CAMERA DIRECTOR (BATTLE)
    // =========================================================================
    else {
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

      const heroHomeX = rb.stageCenterX - fwdX * BATTLE_HALF_SPAN;
      const heroHomeZ = rb.stageCenterZ - fwdZ * BATTLE_HALF_SPAN;
      const heroHomeY = getWalkableHeight(heroHomeX, heroHomeZ).height;
      const heroLiveX = heroHomeX + fwdX * cin.heroOffsetFwd + rightX * cin.heroOffsetSide;
      const heroLiveZ = heroHomeZ + fwdZ * cin.heroOffsetFwd + rightZ * cin.heroOffsetSide;
      const heroGroundY = getWalkableHeight(heroLiveX, heroLiveZ).height;
      const heroLiveY = heroGroundY + cin.heroJumpY;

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

      const sway = Math.sin(t * 0.72) * 0.14;
      const vertSway = Math.cos(t * 0.55) * 0.05;
      const isBossTarget = battle.enemies[clampedIdx]?.isBoss === true;
      const enemyFocusHeight = isBossTarget ? 1.85 : 1.42;

      if (cin.kind === 'basic_attack' && cin.subPhase !== 'none') {
        if (cin.subPhase === 'windup') {
          const pan = cin.phaseProgress * 0.25;
          const fwdDist = 2.32 - pan * 0.42;
          const sideDist = 1.92 + pan * 0.42;
          tp.set(
            heroLiveX + fwdX * fwdDist + rightX * sideDist,
            heroLiveY + 1.28,
            heroLiveZ + fwdZ * fwdDist + rightZ * sideDist
          );
          tl.set(heroLiveX, heroLiveY + 1.44, heroLiveZ);
          targetFov = 41;
          targetRoll = -0.025;
          lerpSpeed = 8.8;
        } else if (cin.subPhase === 'approach') {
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
          const drift = cin.phaseProgress * 0.5;
          const clashX = heroLiveX * 0.42 + enemyHomeX * 0.58;
          const clashZ = heroLiveZ * 0.42 + enemyHomeZ * 0.58;
          tp.set(
            clashX - fwdX * (1.25 - drift * 0.3) + rightX * (3.75 - drift * 0.35),
            enemyHomeY + 1.12,
            clashZ - fwdZ * (1.25 - drift * 0.3) + rightZ * (3.75 - drift * 0.35)
          );
          tl.set(clashX, enemyHomeY + (isBossTarget ? 1.55 : 1.28), clashZ);
          targetFov = 39;
          targetRoll = 0.06;
          lerpSpeed = 10.5;
        } else {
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
        (cin.kind === 'skill' || cin.kind === 'lantern_heal' || cin.kind === 'consumable') &&
        cin.subPhase !== 'none'
      ) {
        const skillId = cin.skillId;
        const isOffensiveConsumable =
          cin.kind === 'consumable' && skillId === 'sel_iroise';
        const selfOrbital =
          cin.kind === 'lantern_heal' ||
          (cin.kind === 'consumable' && !isOffensiveConsumable) ||
          isSelfOrbitalSkill(skillId);
        const rangedAoe = isRangedOrAoeSkill(skillId);
        const isBriseMenhir = skillId === 'brise-menhir';

        if (isOffensiveConsumable) {
          tp.set(
            heroHomeX - fwdX * 1.95 + rightX * 2.15,
            heroHomeY + 1.48,
            heroHomeZ - fwdZ * 1.95 + rightZ * 2.15
          );
          tl.set(
            enemyHomeX * 0.72 + heroHomeX * 0.28,
            enemyHomeY + enemyFocusHeight * 0.9,
            enemyHomeZ * 0.72 + heroHomeZ * 0.28
          );
          targetFov = cin.subPhase === 'impact_slowmo' ? 41 : 45;
          targetRoll = 0.024;
          lerpSpeed = 7.4;
        } else if (selfOrbital) {
          const arcAngle = -0.45 + cin.progress * 1.45;
          const dist = 3.35 - Math.sin(cin.progress * Math.PI) * 0.25;
          const cosA = Math.cos(arcAngle);
          const sinA = Math.sin(arcAngle);
          tp.set(
            heroLiveX + (fwdX * cosA + rightX * sinA) * dist,
            heroLiveY + 1.32 + Math.sin(cin.progress * Math.PI) * 0.22,
            heroLiveZ + (fwdZ * cosA + rightZ * sinA) * dist
          );
          tl.set(heroLiveX, heroLiveY + 1.38, heroLiveZ);
          targetFov = cin.subPhase === 'impact_slowmo' ? 40 : 43;
          targetRoll = -0.032;
          lerpSpeed = 7.5;
        } else if (cin.subPhase === 'windup') {
          // Heroic 3/4 medium close-up showcasing V7 Blender metallic iron helms, hoods, antlers & glowing weapon
          const arcAng = 0.48 + cin.phaseProgress * 0.36;
          const dist = 3.0;
          const cosA = Math.cos(arcAng);
          const sinA = Math.sin(arcAng);
          tp.set(
            heroLiveX + (fwdX * cosA + rightX * sinA) * dist,
            heroLiveY + 1.28,
            heroLiveZ + (fwdZ * cosA + rightZ * sinA) * dist
          );
          tl.set(heroLiveX, heroLiveY + 1.44, heroLiveZ);
          targetFov = 41;
          targetRoll = -0.028;
          lerpSpeed = 8.6;
        } else if (isBriseMenhir && cin.subPhase === 'approach') {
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
            skillId === 'harpon-abysses' ||
            skillId === 'marque-annwn' ||
            skillId === 'requiem-ys'
              ? (rb.stageCenterX + enemyHomeX) * 0.5
              : rb.stageCenterX + fwdX * 1.65;
          const lookFocusZ =
            skillId === 'harpon-abysses' ||
            skillId === 'marque-annwn' ||
            skillId === 'requiem-ys'
              ? (rb.stageCenterZ + enemyHomeZ) * 0.5
              : rb.stageCenterZ + fwdZ * 1.65;
          tl.set(lookFocusX, rb.stageY + 1.5, lookFocusZ);
          targetFov = cin.subPhase === 'impact_slowmo' ? 40 : 44;
          targetRoll = cin.subPhase === 'impact_slowmo' ? -0.05 : -0.028;
          lerpSpeed = 6.8;
        } else if (cin.subPhase === 'approach') {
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
          const drift = cin.phaseProgress * 0.55;
          const sideSign = isBriseMenhir ? 1 : -1;
          const clashX = heroLiveX * 0.38 + enemyHomeX * 0.62;
          const clashZ = heroLiveZ * 0.38 + enemyHomeZ * 0.62;
          tp.set(
            clashX - fwdX * (1.45 - drift * 0.35) + rightX * (sideSign * (3.95 - drift * 0.35)),
            enemyHomeY + 1.16,
            clashZ - fwdZ * (1.45 - drift * 0.35) + rightZ * (sideSign * (3.95 - drift * 0.35))
          );
          tl.set(clashX, enemyHomeY + (isBossTarget ? 1.65 : 1.38), clashZ);
          targetFov = 40;
          targetRoll = sideSign * 0.058;
          lerpSpeed = 10.0;
        } else {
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
          const anchorX = heroLiveX * 0.5 + enemyHomeX * 0.5;
          const anchorZ = heroLiveZ * 0.5 + enemyHomeZ * 0.5;
          tp.set(
            anchorX + fwdX * 1.55 - rightX * 3.75,
            Math.max(heroGroundY, enemyHomeY) + 1.18,
            anchorZ + fwdZ * 1.55 - rightZ * 3.75
          );
          tl.set(anchorX, heroGroundY + 1.24 + cin.heroJumpY * 0.45, anchorZ);
          targetFov = 43;
          targetRoll = -0.042;
          lerpSpeed = 10.5;
        } else if (cin.subPhase === 'impact_slowmo') {
          const sweep = cin.phaseProgress * 0.6;
          const clashX = heroLiveX * 0.42 + enemyHomeX * 0.58;
          const clashZ = heroLiveZ * 0.42 + enemyHomeZ * 0.58;
          tp.set(
            clashX - fwdX * 1.4 - rightX * (3.65 - sweep * 0.55),
            enemyHomeY + 1.12,
            clashZ - fwdZ * 1.4 - rightZ * (3.65 - sweep * 0.55)
          );
          tl.set(clashX, enemyHomeY + (isBossTarget ? 1.6 : 1.28), clashZ);
          targetFov = 38;
          targetRoll = 0.068;
          lerpSpeed = 11.5;
        } else {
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
        const telProg = battle.enemyTelegraph?.progress ?? 0;
        tp.set(
          heroHomeX - fwdX * 2.25 - rightX * (1.68 - sway * 0.25),
          heroHomeY + 1.52 + vertSway * 0.4,
          heroHomeZ - fwdZ * 2.25 - rightZ * (1.68 - sway * 0.25)
        );
        tl.set(enemyLiveX, enemyLiveY + enemyFocusHeight, enemyLiveZ);
        targetFov = 46 - telProg * 4.5;
        targetRoll = 0.026;
        lerpSpeed = 7.4;
      } else {
        switch (battle.cameraCue) {
          case 'hero_shoulder': {
            const isBoss = battle.isBossEncounter;
            tp.set(
              heroHomeX - fwdX * (isBoss ? 3.05 : 2.85) + rightX * ((isBoss ? 1.85 : 1.72) + sway * 0.42),
              heroHomeY + (isBoss ? 1.84 : 1.62) + vertSway,
              heroHomeZ - fwdZ * (isBoss ? 3.05 : 2.85) + rightZ * ((isBoss ? 1.85 : 1.72) + sway * 0.42)
            );
            tl.set(
              rb.stageCenterX + fwdX * 2.65 + rightX * (latSign * 0.22),
              rb.stageY + (isBoss ? 1.68 : 1.46),
              rb.stageCenterZ + fwdZ * 2.65 + rightZ * (latSign * 0.22)
            );
            targetFov = isBoss ? 50 : 47;
            targetRoll = -0.024;
            lerpSpeed = 4.8;
            break;
          }

          case 'action_closeup': {
            const qteProgress = battle.attackQte?.progress ?? 0.5;
            const pushIn = 0.3 * qteProgress;
            tp.set(
              heroHomeX + fwdX * (1.55 + pushIn) + rightX * (3.25 - pushIn * 0.4),
              heroHomeY + 1.36 + vertSway * 0.4,
              heroHomeZ + fwdZ * (1.55 + pushIn) + rightZ * (3.25 - pushIn * 0.4)
            );
            tl.set(
              (heroHomeX + enemyHomeX) * 0.5 + fwdX * 0.25,
              (heroHomeY + enemyHomeY) * 0.5 + (isBossTarget ? 1.52 : 1.28),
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
            tl.set(enemyLiveX, enemyLiveY + enemyFocusHeight, enemyLiveZ);
            targetFov = battle.isBossEncounter ? 47 : 45;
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
            const dist = battle.isBossEncounter ? 9.0 : 8.4;
            tp.set(
              rb.stageCenterX + Math.sin(orbitAng) * dist,
              rb.stageY + 3.25 + vertSway,
              rb.stageCenterZ + Math.cos(orbitAng) * dist
            );
            tl.set(
              rb.stageCenterX,
              rb.stageY + (battle.isBossEncounter ? 1.65 : 1.35),
              rb.stageCenterZ
            );
            targetFov = 50;
            targetRoll = -0.015;
            lerpSpeed = 3.8;
            break;
          }
        }
      }
    }

    // Clamp camera Y cleanly above both analytical terrain & piers so hills NEVER clip into the lens
    if (clampToGround) {
      const terrainY = getTerrainHeight(tp.x, tp.z);
      const walkableY = getWalkableHeight(tp.x, tp.z).height;
      const minCamY = Math.max(terrainY, walkableY) + 0.68;
      if (tp.y < minCamY) {
        tp.y = minCamY;
      }
    }

    let battleSnapNeeded = false;
    if (directorMode === 'BATTLE') {
      const rb = runtimeState.battle;
      const last = lastStageRef.current;
      const stageChanged =
        !last.valid ||
        Math.abs(last.x - rb.stageCenterX) > 0.5 ||
        Math.abs(last.z - rb.stageCenterZ) > 0.5;
      if (stageChanged) {
        last.x = rb.stageCenterX;
        last.z = rb.stageCenterZ;
        last.valid = true;
      }
      battleSnapNeeded = stageChanged || camera.position.distanceToSquared(tp) > 25 * 25;
    } else {
      lastStageRef.current.valid = false;
    }

    if (
      battleSnapNeeded ||
      (modeJustSwitched &&
        directorMode !== 'DIALOGUE' &&
        directorMode !== 'BEACON_CUTSCENE' &&
        directorMode !== 'BRASPARTS_BELL_CUTSCENE')
    ) {
      camera.position.copy(tp);
      currentLookRef.current.copy(tl);
      rollRef.current = targetRoll;
      if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - targetFov) > 0.02) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      }
    } else if (modeJustSwitched) {
      // Smooth glide into Dialogue & Cutscenes from current viewpoint
      currentLookRef.current.copy(tl);
    } else {
      const alpha = 1 - Math.exp(-lerpSpeed * dt);
      camera.position.lerp(tp, alpha);
      currentLookRef.current.lerp(tl, alpha);
      rollRef.current += (targetRoll - rollRef.current) * alpha;
    }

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
