import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { WORLD_LANDMARKS, getTerrainHeight } from '../config/crozonWorld';
import { runtimeState, useGameStore } from '../state/gameStore';
import {
  createBdToonMaterial,
  createInkOutlineMaterial,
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

function shortestAngleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

const HERB_BUNDLES = [
  { x: -0.34, len: 0.34, colorKind: 'heather' as const, rotZ: 0.06 },
  { x: -0.17, len: 0.4, colorKind: 'sage' as const, rotZ: -0.04 },
  { x: 0.0, len: 0.36, colorKind: 'gorse' as const, rotZ: 0.05 },
  { x: 0.17, len: 0.38, colorKind: 'sage' as const, rotZ: -0.05 },
  { x: 0.34, len: 0.32, colorKind: 'heather' as const, rotZ: 0.04 },
];

/**
 * V8 Katell la Guérisseuse NPC at WORLD_LANDMARKS.katellPos (Hameau de Ker-Ys):
 * Loads Blender 4.0 SubSurf SkinnedMesh `npc_katell.glb`, crossfades `IdleWarm` / `IdleOminous`
 * via THREE.AnimationMixer based on `katellMood`, applies zero-accumulation `BoneOverlaySlot`
 * head/neck tracking toward the player/dialogue camera, and stages a rustic Breton herb-drying
 * rack & clay mortar basket beside her.
 */
export const KatellNpc: React.FC = () => {
  const [katellModel, setKatellModel] = useState<LoadedCharacterInstance | null>(null);

  const figureRef = useRef<THREE.Group>(null);
  const herbBundleRefs = useRef<(THREE.Group | null)[]>([]);

  const activeClipRef = useRef<string>('');
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const neckSlotRef = useRef(createBoneOverlaySlot());
  const headSlotRef = useRef(createBoneOverlaySlot());
  const overlayEulerRef = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));
  const overlayQuatRef = useRef(new THREE.Quaternion());
  const headYawRef = useRef<number>(0);

  const baseY = useMemo(
    () => getTerrainHeight(WORLD_LANDMARKS.katellPos.x, WORLD_LANDMARKS.katellPos.z),
    []
  );

  // Face warmly toward the hamlet hearth & player spawn lane by default (+Z forward)
  const defaultYaw = useMemo(
    () =>
      Math.atan2(
        WORLD_LANDMARKS.hamletHearth.x - WORLD_LANDMARKS.katellPos.x,
        WORLD_LANDMARKS.hamletHearth.z - WORLD_LANDMARKS.katellPos.z
      ),
    []
  );
  const currentYawRef = useRef<number>(defaultYaw);

  // Load Blender 4.0 SubSurf SkinnedMesh npc_katell.glb asynchronously
  useEffect(() => {
    let cancelled = false;
    let loaded: LoadedCharacterInstance | null = null;

    loadCharacterModel('npc_katell')
      .then((inst) => {
        if (cancelled) {
          inst.dispose();
          return;
        }
        loaded = inst;
        bindBoneOverlaySlot(neckSlotRef.current, getCharacterBone(inst, 'Neck'));
        bindBoneOverlaySlot(headSlotRef.current, getCharacterBone(inst, 'Head'));

        const initialAction =
          getCharacterAction(inst, 'IdleWarm', 'IdleOminous', 'Idle') ??
          Object.values(inst.actions)[0] ??
          null;
        if (initialAction) {
          initialAction.reset().play();
          activeActionRef.current = initialAction;
          activeClipRef.current = 'IdleWarm';
        }
        setKatellModel(inst);
      })
      .catch((err) => {
        console.warn('[KatellNpc] Failed to load npc_katell.glb:', err);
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

  const { mats, outlineMat, basketGeom, mortarGeom } = useMemo(() => {
    const bPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.22, 0.0),
      new THREE.Vector2(0.27, 0.14),
      new THREE.Vector2(0.3, 0.3),
      new THREE.Vector2(0.27, 0.34),
      new THREE.Vector2(0.24, 0.3),
    ];
    const bGeom = new THREE.LatheGeometry(bPts, 12);
    bGeom.computeVertexNormals();

    const mPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.085, 0.0),
      new THREE.Vector2(0.11, 0.06),
      new THREE.Vector2(0.135, 0.14),
      new THREE.Vector2(0.115, 0.145),
      new THREE.Vector2(0.09, 0.06),
    ];
    const mGeom = new THREE.LatheGeometry(mPts, 10);
    mGeom.computeVertexNormals();

    return {
      basketGeom: bGeom,
      mortarGeom: mGeom,
      outlineMat: createInkOutlineMaterial('#0b0f11'),
      mats: {
        oak: createBdToonMaterial('#473626', {
          textureKind: 'wood',
          textureRepeat: [2, 2],
        }),
        rope: createBdToonMaterial('#7c6e52', { hatch: true }),
        wicker: createBdToonMaterial('#6b583d', { hatch: true, hatchRepeat: 2 }),
        clay: createBdToonMaterial('#5c4638', { hatch: true }),
        stone: createBdToonMaterial('#525b5d', { textureKind: 'granite', textureRepeat: 2 }),
        heather: createBdToonMaterial('#64485a', { hatch: true }),
        sage: createBdToonMaterial('#475c43', { hatch: true }),
        gorse: createBdToonMaterial('#826d35', { hatch: true }),
        stem: createBdToonMaterial('#3d422c', { hatch: true }),
      },
    };
  }, []);

  useEffect(() => {
    return () => {
      basketGeom.dispose();
      mortarGeom.dispose();
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [basketGeom, mortarGeom, mats]);

  useFrame(({ clock, camera }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const store = useGameStore.getState();
    const isKatellDialogue = store.mode === 'DIALOGUE' && store.activeNpc === 'katell';
    const mood = store.katellMood;

    // 1. Track player in exploration, or meet the cinematic RPG dialogue camera warmly
    const targetX = isKatellDialogue
      ? runtimeState.player.x * 0.45 + camera.position.x * 0.55
      : runtimeState.player.x;
    const targetZ = isKatellDialogue
      ? runtimeState.player.z * 0.45 + camera.position.z * 0.55
      : runtimeState.player.z;

    const dx = targetX - WORLD_LANDMARKS.katellPos.x;
    const dz = targetZ - WORLD_LANDMARKS.katellPos.z;
    const distSq = dx * dx + dz * dz;
    const isNear = isKatellDialogue || distSq < 11.5 * 11.5;

    const lookAngle = Math.atan2(dx, dz);
    const targetBodyYaw = isNear ? lookAngle : defaultYaw;
    const bodyDiff = shortestAngleDelta(currentYawRef.current, targetBodyYaw);
    currentYawRef.current += bodyDiff * Math.min(1, delta * (isKatellDialogue ? 4.6 : 3.0));

    if (figureRef.current) {
      figureRef.current.rotation.y = currentYawRef.current;
    }

    // 2. Drive THREE.AnimationMixer (`TalkWarm` / `IdleWarm` / `IdleOminous`) + strictly non-accumulating Head/Neck IK!
    if (katellModel) {
      restoreBoneOverlay(neckSlotRef.current);
      restoreBoneOverlay(headSlotRef.current);

      const desiredMoodClip = mood === 'ominous' ? 'IdleOminous' : 'IdleWarm';
      const desiredClip = isKatellDialogue ? 'TalkWarm' : desiredMoodClip;
      if (desiredClip !== activeClipRef.current) {
        const nextAction = isKatellDialogue
          ? getCharacterAction(
              katellModel,
              'TalkWarm',
              mood === 'ominous' ? 'IdleOminous' : 'IdleWarm',
              'IdleWarm',
              'Idle'
            )
          : getCharacterAction(katellModel, desiredMoodClip, 'IdleWarm', 'Idle');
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

      katellModel.mixer.update(delta);

      const desiredHeadYaw = isNear
        ? THREE.MathUtils.clamp(shortestAngleDelta(currentYawRef.current, lookAngle), -0.46, 0.46)
        : Math.sin(t * 0.6) * 0.12;
      headYawRef.current += (desiredHeadYaw - headYawRef.current) * Math.min(1, delta * 4.8);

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

    // 3. Gentle coastal breeze swaying the drying herb bundles on Katell's timber rack
    for (let i = 0; i < HERB_BUNDLES.length; i++) {
      const grp = herbBundleRefs.current[i];
      if (!grp) continue;
      grp.rotation.z = HERB_BUNDLES[i].rotZ + Math.sin(t * 2.1 + i * 1.1) * 0.055;
      grp.rotation.x = Math.cos(t * 1.7 + i * 0.8) * 0.04;
    }
  });

  return (
    <group position={[WORLD_LANDMARKS.katellPos.x, baseY, WORLD_LANDMARKS.katellPos.z]}>
      {/* V8 Blender 4.0 SubSurf SkinnedMesh Katell la Guérisseuse */}
      <group ref={figureRef} rotation={[0, defaultYaw, 0]}>
        {katellModel && <primitive object={katellModel.root} />}
      </group>

      {/* Rustic Breton Timber Herb-Drying Rack & Clay Mortar Basket (frames cleanly behind Katell!) */}
      <group position={[1.05, 0, -0.62]} rotation={[0, -0.42, 0]}>
        {/* Left & right weathered oak A-frame posts */}
        {[-0.58, 0.58].map((px, idx) => (
          <group key={idx} position={[px, 0, 0]}>
            <mesh position={[0, 0.72, -0.14]} rotation={[0.18, 0, 0]} material={mats.oak} castShadow>
              <cylinderGeometry args={[0.036, 0.046, 1.52, 7]} />
            </mesh>
            <mesh position={[0, 0.72, 0.14]} rotation={[-0.18, 0, 0]} material={mats.oak} castShadow>
              <cylinderGeometry args={[0.036, 0.046, 1.52, 7]} />
            </mesh>
            <mesh position={[0, 1.38, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.rope}>
              <torusGeometry args={[0.055, 0.015, 5, 10]} />
            </mesh>
          </group>
        ))}

        {/* Horizontal drying crossbar */}
        <mesh position={[0, 1.38, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.oak} castShadow>
          <cylinderGeometry args={[0.032, 0.035, 1.48, 7]} />
        </mesh>

        {/* Low wooden herb shelf with clay apothecary jars */}
        <mesh position={[0, 0.44, 0]} material={mats.oak} castShadow receiveShadow>
          <boxGeometry args={[1.18, 0.05, 0.34]} />
        </mesh>
        <mesh position={[-0.28, 0.56, 0.02]} material={mats.clay} castShadow>
          <cylinderGeometry args={[0.055, 0.072, 0.18, 8]} />
        </mesh>
        <mesh position={[0.18, 0.54, -0.03]} material={mats.clay} castShadow>
          <cylinderGeometry args={[0.048, 0.06, 0.15, 8]} />
        </mesh>

        {/* Hanging swaying tufted herb clusters (stems + 3 angled sprig sub-clusters + tied twine) */}
        {HERB_BUNDLES.map((b, i) => {
          const herbMat =
            b.colorKind === 'heather'
              ? mats.heather
              : b.colorKind === 'gorse'
              ? mats.gorse
              : mats.sage;
          const accentMat =
            b.colorKind === 'heather'
              ? mats.sage
              : b.colorKind === 'gorse'
              ? mats.heather
              : mats.gorse;
          return (
            <group
              key={i}
              ref={(el) => {
                herbBundleRefs.current[i] = el;
              }}
              position={[b.x, 1.36, 0]}
            >
              {/* Hanging twine loop & tight neck wrap */}
              <mesh position={[0, -0.05, 0]} material={mats.rope}>
                <cylinderGeometry args={[0.007, 0.007, 0.11, 5]} />
              </mesh>
              <mesh position={[0, -0.115, 0]} rotation={[Math.PI * 0.5, 0, 0]} material={mats.rope}>
                <torusGeometry args={[0.026, 0.008, 5, 10]} />
              </mesh>
              <mesh position={[0, -0.145, 0]} rotation={[Math.PI * 0.5, 0, 0]} material={mats.rope}>
                <torusGeometry args={[0.028, 0.007, 5, 10]} />
              </mesh>
              {/* Tied upper woody stem bundle */}
              <mesh position={[0, -0.085, 0]} material={mats.stem}>
                <cylinderGeometry args={[0.014, 0.022, 0.12, 6]} />
              </mesh>
              {/* 3 angled organic foliage sprig sub-clusters */}
              {[
                { rx: 0.08, rz: -0.22, ox: -0.026, oz: 0.012, s: 0.94, m: herbMat },
                { rx: -0.12, rz: 0.24, ox: 0.028, oz: -0.01, s: 0.9, m: herbMat },
                { rx: 0.22, rz: 0.04, ox: 0.002, oz: 0.024, s: 0.78, m: accentMat },
              ].map((spr, si) => (
                <group
                  key={si}
                  position={[spr.ox, -0.13, spr.oz]}
                  rotation={[spr.rx, si * 1.15, spr.rz]}
                >
                  <mesh position={[0, -b.len * 0.26 * spr.s, 0]} material={mats.stem}>
                    <cylinderGeometry args={[0.005, 0.008, b.len * 0.52 * spr.s, 4]} />
                  </mesh>
                  <mesh position={[0, -b.len * 0.44 * spr.s, 0]} material={spr.m} castShadow>
                    <dodecahedronGeometry args={[0.046 * spr.s, 0]} />
                  </mesh>
                  <mesh
                    position={[0.012, -b.len * 0.66 * spr.s, -0.008]}
                    scale={[0.88, 1.28, 0.85]}
                    material={spr.m}
                    castShadow
                  >
                    <dodecahedronGeometry args={[0.036 * spr.s, 0]} />
                  </mesh>
                </group>
              ))}
            </group>
          );
        })}
      </group>

      {/* Woven Wicker Herb Basket & Stone Apothecary Mortar at Katell's Feet */}
      <group position={[-0.68, 0, 0.36]}>
        <mesh geometry={basketGeom} material={mats.wicker} castShadow receiveShadow />
        <mesh geometry={basketGeom} material={outlineMat} scale={[1.022, 1.012, 1.022]} />
        <mesh position={[0, 0.29, 0]} material={mats.sage}>
          <dodecahedronGeometry args={[0.18, 0]} />
        </mesh>
        <mesh position={[0.07, 0.34, 0.05]} material={mats.heather}>
          <dodecahedronGeometry args={[0.11, 0]} />
        </mesh>

        {/* Heavy granite herb mortar & wooden pestle */}
        <group position={[0.38, 0, 0.18]}>
          <mesh geometry={mortarGeom} material={mats.stone} castShadow receiveShadow />
          <mesh position={[0.03, 0.14, 0]} rotation={[0.15, 0, -0.45]} material={mats.oak}>
            <cylinderGeometry args={[0.018, 0.024, 0.22, 6]} />
          </mesh>
        </group>
      </group>
    </group>
  );
};

export default KatellNpc;
