import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { WORLD_LANDMARKS, getTerrainHeight } from '../config/crozonWorld';
import { runtimeState, useGameStore } from '../state/gameStore';
import {
  createBdToonMaterial,
  createInkOutlineMaterial,
  createToonGradientTexture,
} from '../engine/shaders/bdMaterials';
import {
  applyBoneOverlay,
  bindBoneOverlaySlot,
  createBoneOverlaySlot,
  getCharacterAction,
  getCharacterBone,
  loadCharacterModel,
  restoreBoneOverlay,
  type LoadedCharacterInstance,
} from './characterLoader';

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
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/**
 * V7 Yann le Veilleur NPC at WORLD_LANDMARKS.yannPos:
 * Loads Blender 4.0 SubSurf SkinnedMesh `npc_yann.glb`, crossfades `IdleWary` / `IdleTrusting` / `IdleHostile`
 * via THREE.AnimationMixer based on `yann.mood`, adds smooth non-accumulating head-tracking toward
 * player/dialogue camera, and illuminates the nautical chart barrel with a calibrated warm brass lantern.
 */
export const YannNpc: React.FC = () => {
  const openSeaUnlocked = useGameStore((s) => s.openSeaUnlocked);
  const mode = useGameStore((s) => s.mode);

  const [yannModel, setYannModel] = useState<LoadedCharacterInstance | null>(null);

  const figureRef = useRef<THREE.Group>(null);
  const lanternLightRef = useRef<THREE.PointLight>(null);
  const beaconGroupRef = useRef<THREE.Group>(null);
  const beaconRingRef = useRef<THREE.Mesh>(null);

  const activeClipRef = useRef<string>('');
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const neckSlotRef = useRef(createBoneOverlaySlot());
  const headSlotRef = useRef(createBoneOverlaySlot());
  const overlayEulerRef = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));
  const overlayQuatRef = useRef(new THREE.Quaternion());
  const headYawRef = useRef<number>(0);

  const baseY = useMemo(
    () => getTerrainHeight(WORLD_LANDMARKS.yannPos.x, WORLD_LANDMARKS.yannPos.z),
    []
  );

  const defaultYaw = useMemo(
    () => Math.atan2(16.5 - WORLD_LANDMARKS.yannPos.x, -12.0 - WORLD_LANDMARKS.yannPos.z),
    []
  );
  const currentYawRef = useRef<number>(defaultYaw);

  // Load Blender 4.0 SkinnedMesh npc_yann.glb asynchronously
  useEffect(() => {
    let cancelled = false;
    let loaded: LoadedCharacterInstance | null = null;

    loadCharacterModel('npc_yann')
      .then((inst) => {
        if (cancelled) {
          inst.dispose();
          return;
        }
        loaded = inst;
        bindBoneOverlaySlot(neckSlotRef.current, getCharacterBone(inst, 'Neck'));
        bindBoneOverlaySlot(headSlotRef.current, getCharacterBone(inst, 'Head'));

        const initialAction =
          getCharacterAction(inst, 'IdleWary', 'IdleTrusting', 'Idle') ??
          Object.values(inst.actions)[0] ??
          null;
        if (initialAction) {
          initialAction.reset().play();
          activeActionRef.current = initialAction;
          activeClipRef.current = 'IdleWary';
        }
        setYannModel(inst);
      })
      .catch((err) => {
        console.warn('[YannNpc] Failed to load npc_yann.glb:', err);
      });

    return () => {
      cancelled = true;
      activeActionRef.current = null;
      activeClipRef.current = '';
      bindBoneOverlaySlot(neckSlotRef.current, null);
      bindBoneOverlaySlot(headSlotRef.current, null);
      if (loaded) {
        loaded.dispose();
      }
    };
  }, []);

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
          emissiveIntensity: 2.2,
        }),
        chartMat: new THREE.MeshToonMaterial(chartMatParams),
        beaconMat: createBdToonMaterial('#e8a845', {
          emissive: '#e89635',
          emissiveIntensity: 1.8,
        }),
      },
    };
  }, []);

  useEffect(() => {
    return () => {
      barrelGeom.dispose();
      chartTex?.dispose();
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [barrelGeom, chartTex, mats]);

  useFrame(({ clock, camera }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const store = useGameStore.getState();
    const anyDialogue = store.mode === 'DIALOGUE';
    const isYannDialogue = anyDialogue && store.activeNpc !== 'katell';
    const mood = store.yann.mood;

    // 1. Track player in exploration, or smoothly meet the cinematic RPG dialogue camera
    const targetX = isYannDialogue
      ? runtimeState.player.x * 0.45 + camera.position.x * 0.55
      : runtimeState.player.x;
    const targetZ = isYannDialogue
      ? runtimeState.player.z * 0.45 + camera.position.z * 0.55
      : runtimeState.player.z;

    const dx = targetX - WORLD_LANDMARKS.yannPos.x;
    const dz = targetZ - WORLD_LANDMARKS.yannPos.z;
    const distSq = dx * dx + dz * dz;
    const isNear = isYannDialogue || distSq < 12.0 * 12.0;

    const lookAngle = Math.atan2(dx, dz);
    const targetBodyYaw = isNear ? lookAngle : defaultYaw;
    const bodyDiff = shortestAngleDelta(currentYawRef.current, targetBodyYaw);
    currentYawRef.current += bodyDiff * Math.min(1, delta * (isYannDialogue ? 4.8 : 3.2));

    if (figureRef.current) {
      figureRef.current.rotation.y = currentYawRef.current;
    }

    // 2. Drive THREE.AnimationMixer dialogue & mood clips (`TalkGesture` / `IdleWary` / `IdleTrusting` / `IdleHostile`)
    if (yannModel) {
      // Restore base pose BEFORE mixer.update so unkeyed idle bones NEVER accumulate!
      restoreBoneOverlay(neckSlotRef.current);
      restoreBoneOverlay(headSlotRef.current);

      const desiredMoodClip =
        mood === 'hostile'
          ? 'IdleHostile'
          : mood === 'intrigued' || mood === 'trusting'
          ? 'IdleTrusting'
          : 'IdleWary';
      const desiredClip = isYannDialogue ? 'TalkGesture' : desiredMoodClip;

      if (desiredClip !== activeClipRef.current) {
        const nextAction = isYannDialogue
          ? getCharacterAction(yannModel, 'TalkGesture', desiredMoodClip, 'IdleWary', 'Idle')
          : getCharacterAction(yannModel, desiredMoodClip, 'IdleWary', 'Idle');
        if (nextAction) {
          if (nextAction !== activeActionRef.current) {
            nextAction.stopFading();
            nextAction.setLoop(THREE.LoopRepeat, Infinity);
            nextAction.reset();
            nextAction.setEffectiveTimeScale(1);
            nextAction.setEffectiveWeight(1);
            nextAction.play();
            if (activeActionRef.current) {
              activeActionRef.current.crossFadeTo(nextAction, 0.32, true);
            }
            activeActionRef.current = nextAction;
          }
          activeClipRef.current = desiredClip;
        }
      }

      yannModel.mixer.update(delta);

      // 3. Smooth non-accumulating Head/Neck tracking applied cleanly AFTER mixer.update(delta)
      const desiredHeadYaw = isNear
        ? THREE.MathUtils.clamp(shortestAngleDelta(currentYawRef.current, lookAngle), -0.48, 0.48)
        : Math.sin(t * 0.65) * 0.14;
      headYawRef.current += (desiredHeadYaw - headYawRef.current) * Math.min(1, delta * 5.0);

      const neckYaw = THREE.MathUtils.clamp(headYawRef.current * 0.42, -0.2, 0.2);
      const headYaw = THREE.MathUtils.clamp(headYawRef.current * 0.58, -0.28, 0.28);
      applyBoneOverlay(
        neckSlotRef.current,
        0,
        neckYaw,
        0,
        overlayEulerRef.current,
        overlayQuatRef.current
      );
      applyBoneOverlay(
        headSlotRef.current,
        0,
        headYaw,
        0,
        overlayEulerRef.current,
        overlayQuatRef.current
      );
    }

    // 4. Calibrated warm brass lantern glow over the nautical chart (prevents orange washout on PBR face!)
    if (lanternLightRef.current) {
      lanternLightRef.current.intensity =
        3.2 + Math.sin(t * 7.2) * 0.28 + Math.cos(t * 13.5) * 0.14;
    }

    if (beaconGroupRef.current) {
      const showBeacon = !openSeaUnlocked && !anyDialogue;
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
      {/* V7 Blender 4.0 SubSurf SkinnedMesh Yann le Veilleur */}
      <group ref={figureRef} rotation={[0, defaultYaw, 0]}>
        {yannModel && <primitive object={yannModel.root} />}
      </group>

      {/* Dark Tarred Oak Chart Barrel, Parchment Chart & Calibrated Warm Amber Square Iron Lantern */}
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
            position={[0.06, 0.32, 0.1]}
            color="#f0a642"
            intensity={3.2}
            distance={10.5}
            decay={2.0}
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
