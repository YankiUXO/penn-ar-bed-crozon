import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { WORLD_LANDMARKS, getTerrainHeight } from '../config/crozonWorld';
import { runtimeState, useGameStore } from '../state/gameStore';
import {
  createBdToonMaterial,
  createInkOutlineMaterial,
  createToonGradientTexture,
} from '../engine/shaders/bdMaterials';
import { buildYannCharacterGroup } from './characterMeshes';

/**
 * 512px weathered inked parchment nautical chart texture echoing yann-tavern.jpeg.
 */
function createNauticalChartTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;

  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#c8b691';
  ctx.fillRect(0, 0, w, h);

  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 55, w * 0.5, h * 0.5, 330);
  grad.addColorStop(0, 'rgba(228, 212, 178, 0.34)');
  grad.addColorStop(0.72, 'rgba(138, 108, 68, 0.20)');
  grad.addColorStop(1, 'rgba(68, 48, 26, 0.56)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#241a11';
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 18, w - 36, h - 36);
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 28, w - 56, h - 56);
  for (let i = 44; i < w - 44; i += 24) {
    ctx.beginPath();
    ctx.moveTo(i, 18);
    ctx.lineTo(i, 28);
    ctx.moveTo(i, h - 28);
    ctx.lineTo(i, h - 18);
    ctx.moveTo(18, i);
    ctx.lineTo(28, i);
    ctx.moveTo(w - 28, i);
    ctx.lineTo(w - 18, i);
    ctx.stroke();
  }

  const rx = 368;
  const ry = 366;
  ctx.strokeStyle = 'rgba(48, 34, 22, 0.36)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + Math.cos(a) * 420, ry + Math.sin(a) * 420);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(54, 44, 34, 0.38)';
  ctx.lineWidth = 1.8;
  for (let i = 0; i < 18; i++) {
    const wx = 135 + ((i * 53) % 210);
    const wy = 95 + ((i * 71) % 290);
    ctx.beginPath();
    ctx.moveTo(wx - 14, wy);
    ctx.quadraticCurveTo(wx - 7, wy - 5, wx, wy);
    ctx.quadraticCurveTo(wx + 7, wy - 5, wx + 14, wy);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(116, 94, 62, 0.50)';
  ctx.strokeStyle = '#20170f';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(42, 456);
  ctx.lineTo(74, 348);
  ctx.lineTo(132, 294);
  ctx.lineTo(156, 232);
  ctx.lineTo(126, 146);
  ctx.lineTo(42, 108);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(34, 24, 16, 0.48)';
  ctx.lineWidth = 1.5;
  for (let y = 140; y <= 420; y += 16) {
    ctx.beginPath();
    ctx.moveTo(48, y);
    ctx.lineTo(106, y + 6);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(116, 94, 62, 0.52)';
  ctx.strokeStyle = '#20170f';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.ellipse(356, 174, 58, 46, -0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#1e150e';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(356, 152);
  ctx.lineTo(356, 184);
  ctx.moveTo(344, 164);
  ctx.lineTo(368, 164);
  ctx.stroke();

  ctx.strokeStyle = '#742018';
  ctx.lineWidth = 4.2;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.moveTo(192, 412);
  ctx.quadraticCurveTo(256, 272, 238, 76);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = '#221910';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(rx, ry, 46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(rx, ry, 38, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const len = i % 2 === 0 ? 54 : 36;
    ctx.fillStyle = i % 2 === 0 ? '#241a11' : 'rgba(72, 52, 32, 0.65)';
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + Math.cos(a - 0.16) * 12, ry + Math.sin(a - 0.16) * 12);
    ctx.lineTo(rx + Math.cos(a) * len, ry + Math.sin(a) * len);
    ctx.lineTo(rx + Math.cos(a + 0.16) * 12, ry + Math.sin(a + 0.16) * 12);
    ctx.closePath();
    ctx.fill();
  }

  ctx.strokeStyle = '#7c2017';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(222, 62);
  ctx.lineTo(256, 96);
  ctx.moveTo(256, 62);
  ctx.lineTo(222, 96);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * V6 Yann le Veilleur NPC at WORLD_LANDMARKS.yannPos:
 * Powered by `buildYannCharacterGroup()` with mood-reactive cinematic body language
 * (`wary`/`guarded`, `intrigued`/`trusting`, `hostile`), smooth damped posture shifts,
 * eye-tracking toward player/dialogue camera, and warm flickering chart lantern.
 */
export const YannNpc: React.FC = () => {
  const openSeaUnlocked = useGameStore((s) => s.openSeaUnlocked);
  const mode = useGameStore((s) => s.mode);

  const figureRef = useRef<THREE.Group>(null);
  const lanternLightRef = useRef<THREE.PointLight>(null);
  const beaconGroupRef = useRef<THREE.Group>(null);
  const beaconRingRef = useRef<THREE.Mesh>(null);

  const baseY = useMemo(
    () => getTerrainHeight(WORLD_LANDMARKS.yannPos.x, WORLD_LANDMARKS.yannPos.z),
    []
  );

  const defaultYaw = useMemo(
    () => Math.atan2(16.5 - WORLD_LANDMARKS.yannPos.x, -12.0 - WORLD_LANDMARKS.yannPos.z),
    []
  );
  const currentYawRef = useRef<number>(defaultYaw);

  // Zero-allocation damped posture state for smooth mood transitions
  const poseRef = useRef({
    torsoPitch: 0.05,
    torsoRoll: 0,
    torsoYaw: 0,
    headPitch: 0.06,
    headYaw: 0,
    headRoll: 0,
    lArmX: -0.44,
    lArmY: 0,
    lArmZ: 0.13,
    rArmX: -0.36,
    rArmY: 0,
    rArmZ: -0.12,
  });

  const yannRig = useMemo(() => buildYannCharacterGroup(), []);
  const baseTorsoY = useMemo(() => yannRig.torso.position.y, [yannRig]);

  const { mats, outlineMat, chartTex, barrelGeom } = useMemo(() => {
    const barrelPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.35, 0.0),
      new THREE.Vector2(0.41, 0.24),
      new THREE.Vector2(0.44, 0.5),
      new THREE.Vector2(0.41, 0.76),
      new THREE.Vector2(0.35, 0.98),
      new THREE.Vector2(0.0, 0.98),
    ];
    const bGeom = new THREE.LatheGeometry(barrelPts, 14);
    bGeom.computeVertexNormals();

    const gradientMap = createToonGradientTexture();
    const cTex = createNauticalChartTexture();

    const chartMatParams: THREE.MeshToonMaterialParameters = {
      color: '#e5d6b6',
      gradientMap,
      side: THREE.DoubleSide,
    };
    if (cTex) {
      chartMatParams.map = cTex;
    }

    return {
      barrelGeom: bGeom,
      chartTex: cTex,
      outlineMat: createInkOutlineMaterial('#0b0f11'),
      mats: {
        scrollEdge: createBdToonMaterial('#a89f8c', {
          textureKind: 'hatch',
          textureRepeat: 2,
        }),
        brass: createBdToonMaterial('#a6823a', {
          rimColor: '#ecc97c',
          rimStrength: 0.22,
        }),
        iron: createBdToonMaterial('#20262a', {
          rimColor: '#72828a',
          rimStrength: 0.14,
        }),
        barrelWood: createBdToonMaterial('#5c4835', {
          textureKind: 'wood',
          textureRepeat: [2, 1],
        }),
        lanternGlow: createBdToonMaterial('#f7c268', {
          emissive: '#e89635',
          emissiveIntensity: 2.6,
        }),
        chartMat: new THREE.MeshToonMaterial(chartMatParams),
        beaconMat: createBdToonMaterial('#e8a845', {
          emissive: '#e89635',
          emissiveIntensity: 1.9,
        }),
      },
    };
  }, []);

  useEffect(() => {
    return () => {
      yannRig.dispose();
      barrelGeom.dispose();
      chartTex?.dispose();
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [yannRig, barrelGeom, chartTex, mats]);

  useFrame(({ clock, camera }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const store = useGameStore.getState();
    const isDialogue = store.mode === 'DIALOGUE';
    const mood = store.yann.mood;
    const busy = store.dialogueBusy;

    // Track player in exploration, or smoothly meet the cinematic RPG dialogue camera & hero!
    const targetX = isDialogue
      ? runtimeState.player.x * 0.55 + camera.position.x * 0.45
      : runtimeState.player.x;
    const targetZ = isDialogue
      ? runtimeState.player.z * 0.55 + camera.position.z * 0.45
      : runtimeState.player.z;

    const dx = targetX - WORLD_LANDMARKS.yannPos.x;
    const dz = targetZ - WORLD_LANDMARKS.yannPos.z;
    const distSq = dx * dx + dz * dz;
    const isNear = isDialogue || distSq < 12.0 * 12.0;

    const lookAngle = Math.atan2(dx, dz);
    const targetBodyYaw = isNear ? lookAngle : defaultYaw;
    const bodyDiff = shortestAngleDelta(currentYawRef.current, targetBodyYaw);
    currentYawRef.current += bodyDiff * Math.min(1, delta * (isDialogue ? 4.5 : 3.2));

    if (figureRef.current) {
      figureRef.current.rotation.y = currentYawRef.current;
    }

    const desiredHeadYaw = isNear
      ? Math.max(-0.54, Math.min(0.54, shortestAngleDelta(currentYawRef.current, lookAngle)))
      : Math.sin(t * 0.68) * 0.16;

    const breath = Math.sin(t * 1.9);
    const speakPulse = isDialogue ? (busy ? 1.55 : 1.15) : 0.7;

    // Mood-Reactive Cinematic Body Language targets!
    let tgtTorsoPitch = 0.05;
    let tgtTorsoRoll = Math.sin(t * 0.8) * 0.015;
    let tgtTorsoYaw = 0;
    let tgtHeadPitch = isNear ? 0.0 : 0.12;
    let tgtHeadRoll = Math.sin(t * 0.85) * 0.025;
    let tgtLArmX = -0.42;
    let tgtLArmY = 0;
    let tgtLArmZ = 0.14;
    let tgtRArmX = -0.34;
    let tgtRArmY = 0;
    let tgtRArmZ = -0.14;

    if (mood === 'hostile') {
      // Rigid upright confrontational stance + sharp warning hand gesture!
      tgtTorsoPitch = -0.04 + breath * 0.014;
      tgtTorsoYaw = 0.1;
      tgtHeadPitch = -0.06 + Math.sin(t * 2.4) * 0.03;
      tgtHeadRoll = -0.05;
      // Right arm raised in a sharp accusatory/warning gesture
      tgtRArmX = -0.92 + Math.sin(t * 3.4) * 0.14 * speakPulse;
      tgtRArmY = -0.18;
      tgtRArmZ = -0.24;
      // Left arm clenched stiffly at hip/belt
      tgtLArmX = -0.22;
      tgtLArmZ = 0.28;
    } else if (mood === 'wary' || mood === 'guarded') {
      // Cautious leaned-back stance, arms drawn closer across chest/barrel edge, skeptical slow head tilts
      tgtTorsoPitch = -0.055 + breath * 0.012;
      tgtTorsoYaw = -0.08;
      tgtHeadPitch = (isDialogue ? -0.02 : 0.08) + Math.sin(t * 1.1) * 0.024;
      tgtHeadRoll = 0.09 + Math.sin(t * 0.65) * 0.055; // Skeptical slow head tilt!
      tgtLArmX = -0.64 + Math.sin(t * 1.4) * 0.045 * speakPulse;
      tgtLArmY = -0.34;
      tgtLArmZ = -0.06;
      tgtRArmX = -0.58 + Math.cos(t * 1.3) * 0.045 * speakPulse;
      tgtRArmY = 0.32;
      tgtRArmZ = 0.06;
    } else {
      // 'intrigued' | 'trusting': Leaning warmly forward over the illuminated nautical chart,
      // expressive sweeping/pointing right-hand gestures explaining the northern bearings!
      const isTrust = mood === 'trusting';
      tgtTorsoPitch = (isTrust ? 0.14 : 0.09) + breath * 0.018;
      tgtTorsoYaw = Math.sin(t * 0.9) * 0.05;
      tgtHeadPitch = (isDialogue ? 0.04 : 0.14) + Math.sin(t * 1.6) * 0.035;
      tgtHeadRoll = -0.04 + Math.sin(t * 1.1) * 0.04;
      // Left hand resting/tapping warmly near the illuminated nautical chart barrel
      tgtLArmX = -0.56 + Math.sin(t * 1.8) * 0.08 * speakPulse;
      tgtLArmY = 0.14;
      tgtLArmZ = 0.18;
      // Right hand sweeping outward & pointing toward the northern sea bearings!
      tgtRArmX = (isTrust ? -0.82 : -0.66) + Math.sin(t * 2.1 + 0.6) * 0.18 * speakPulse;
      tgtRArmY = -0.25 + Math.cos(t * 1.5) * 0.22 * speakPulse;
      tgtRArmZ = -0.24 - Math.sin(t * 1.7) * 0.08;
    }

    // Critically-damped smooth transitions so mood changes animate fluidly
    const damp = 1 - Math.exp(-5.5 * delta);
    const pr = poseRef.current;
    pr.torsoPitch += (tgtTorsoPitch - pr.torsoPitch) * damp;
    pr.torsoRoll += (tgtTorsoRoll - pr.torsoRoll) * damp;
    pr.torsoYaw += (tgtTorsoYaw - pr.torsoYaw) * damp;
    pr.headPitch += (tgtHeadPitch - pr.headPitch) * damp;
    pr.headYaw += (desiredHeadYaw - pr.headYaw) * damp;
    pr.headRoll += (tgtHeadRoll - pr.headRoll) * damp;
    pr.lArmX += (tgtLArmX - pr.lArmX) * damp;
    pr.lArmY += (tgtLArmY - pr.lArmY) * damp;
    pr.lArmZ += (tgtLArmZ - pr.lArmZ) * damp;
    pr.rArmX += (tgtRArmX - pr.rArmX) * damp;
    pr.rArmY += (tgtRArmY - pr.rArmY) * damp;
    pr.rArmZ += (tgtRArmZ - pr.rArmZ) * damp;

    yannRig.torso.position.y = baseTorsoY + breath * 0.011;
    yannRig.torso.rotation.set(pr.torsoPitch, pr.torsoYaw, pr.torsoRoll);
    yannRig.head.rotation.set(pr.headPitch, pr.headYaw, pr.headRoll);
    yannRig.leftArm.rotation.set(pr.lArmX, pr.lArmY, pr.lArmZ);
    yannRig.rightArm.rotation.set(pr.rArmX, pr.rArmY, pr.rArmZ);

    // Flickering warm brass lantern glow over the nautical chart
    if (lanternLightRef.current) {
      lanternLightRef.current.intensity =
        9.6 + Math.sin(t * 7.2) * 0.85 + Math.cos(t * 13.5) * 0.35;
    }

    if (beaconGroupRef.current) {
      const showBeacon = !openSeaUnlocked && !isDialogue;
      beaconGroupRef.current.visible = showBeacon;
      if (showBeacon) {
        beaconGroupRef.current.position.y = 2.4 + Math.sin(t * 2.6) * 0.09;
        beaconGroupRef.current.rotation.y = t * 1.3;
      }
    }
    if (beaconRingRef.current) {
      const pulse = 0.85 + Math.sin(t * 3.1) * 0.16;
      beaconRingRef.current.scale.set(pulse, pulse, 1);
    }
  });

  const barrelOffsetX = 0.84;
  const barrelOffsetZ = 0.44;

  return (
    <group position={[WORLD_LANDMARKS.yannPos.x, baseY, WORLD_LANDMARKS.yannPos.z]}>
      {/* V6 Sculpted Franco-Belgian Yann le Veilleur with Mood-Reactive Acting */}
      <group ref={figureRef} rotation={[0, defaultYaw, 0]}>
        <primitive object={yannRig.root} />
      </group>

      {/* Dark Tarred Oak Chart Barrel, Parchment Chart & Warm Amber Square Iron Lantern */}
      <group position={[barrelOffsetX, 0, barrelOffsetZ]}>
        <mesh geometry={barrelGeom} material={mats.barrelWood} castShadow receiveShadow />
        <mesh geometry={barrelGeom} material={outlineMat} scale={[1.018, 1.008, 1.018]} />

        {[0.14, 0.5, 0.85].map((hy, idx) => (
          <mesh key={idx} position={[0, hy, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.iron}>
            <torusGeometry args={[hy === 0.5 ? 0.442 : 0.394, 0.02, 5, 18]} />
          </mesh>
        ))}

        <mesh
          position={[-0.04, 0.995, 0.02]}
          rotation={[-Math.PI / 2, 0, 0.32]}
          material={mats.chartMat}
          receiveShadow
        >
          <planeGeometry args={[0.68, 0.56]} />
        </mesh>
        <mesh position={[-0.34, 1.016, -0.075]} rotation={[Math.PI / 2, 0, 0.32]} material={mats.scrollEdge}>
          <cylinderGeometry args={[0.026, 0.026, 0.56, 8]} />
        </mesh>
        <mesh position={[0.24, 1.012, 0.12]} rotation={[Math.PI / 2, 0, 0.32]} material={mats.scrollEdge}>
          <cylinderGeometry args={[0.018, 0.018, 0.54, 7]} />
        </mesh>

        <group position={[0.22, 0.98, 0.15]} rotation={[0, 0.25, 0]}>
          <mesh position={[0, 0.032, 0]} material={mats.iron} castShadow>
            <boxGeometry args={[0.19, 0.064, 0.19]} />
          </mesh>
          <mesh position={[0, 0.165, 0]} material={mats.lanternGlow}>
            <boxGeometry args={[0.145, 0.21, 0.145]} />
          </mesh>
          {[
            [-0.078, -0.078],
            [0.078, -0.078],
            [-0.078, 0.078],
            [0.078, 0.078],
          ].map(([px, pz], pi) => (
            <mesh key={pi} position={[px, 0.165, pz]} material={mats.iron}>
              <boxGeometry args={[0.022, 0.22, 0.022]} />
            </mesh>
          ))}
          <mesh position={[0, 0.278, 0]} material={mats.brass}>
            <boxGeometry args={[0.2, 0.032, 0.2]} />
          </mesh>
          <mesh position={[0, 0.34, 0]} rotation={[0, Math.PI / 4, 0]} material={mats.iron} castShadow>
            <coneGeometry args={[0.155, 0.11, 4]} />
          </mesh>
          <mesh position={[0, 0.425, 0]} material={mats.brass}>
            <torusGeometry args={[0.036, 0.009, 5, 12]} />
          </mesh>
          <pointLight
            ref={lanternLightRef}
            position={[0, 0.28, 0]}
            color="#e89635"
            intensity={9.6}
            distance={16}
            decay={1.65}
          />
        </group>
      </group>

      <group
        ref={beaconGroupRef}
        position={[0, 2.4, 0]}
        visible={!openSeaUnlocked && mode !== 'DIALOGUE'}
      >
        <mesh material={mats.beaconMat}>
          <octahedronGeometry args={[0.12, 0]} />
        </mesh>
        <mesh ref={beaconRingRef} rotation={[Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.18, 0.23, 16]} />
          <meshBasicMaterial
            color="#e89635"
            transparent
            opacity={0.7}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      </group>
    </group>
  );
};

export default YannNpc;
