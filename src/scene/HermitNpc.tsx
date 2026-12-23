import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { WORLD_LANDMARKS, getTerrainHeight } from '../config/crozonWorld';
import { BRASPARTS_HERMIT_WORLD } from '../config/worldColliders';
import { runtimeState, useGameStore } from '../state/gameStore';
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

const HERMIT_CULL_DIST_SQ = 110.0 * 110.0;

/**
 * V12 Frère Ronan, Ermite des Cimes at Mont Saint-Michel de Brasparts (`BRASPARTS_HERMIT_WORLD`):
 * Mounts Blender 4.0 SkinnedMesh `npc_hermit_brasparts.glb`, crossfades `Idle` / `Talk` / `BellPrayer`,
 * applies zero-accumulation `BoneOverlaySlot` tracking on `Neck` and `Head`, attaches a calibrated warm
 * storm lantern PointLight at `LanternSocket`, and culls animation updates beyond 110m.
 */
export const HermitNpc: React.FC = () => {
  const [hermitModel, setHermitModel] = useState<LoadedCharacterInstance | null>(null);
  const [shouldLoad, setShouldLoad] = useState(false);
  const loadTriggeredRef = useRef(false);

  const figureRef = useRef<THREE.Group>(null);
  const lanternLightRef = useRef<THREE.PointLight | null>(null);

  const activeClipRef = useRef<string>('');
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const neckSlotRef = useRef(createBoneOverlaySlot());
  const headSlotRef = useRef(createBoneOverlaySlot());
  const overlayEulerRef = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));
  const overlayQuatRef = useRef(new THREE.Quaternion());
  const headYawRef = useRef<number>(0);

  const baseY = useMemo(
    () => getTerrainHeight(BRASPARTS_HERMIT_WORLD.x, BRASPARTS_HERMIT_WORLD.z),
    []
  );

  // Face SW toward the Brasparts Calvaire & approaching trail (+Z forward)
  const defaultYaw = useMemo(
    () =>
      Math.atan2(
        WORLD_LANDMARKS.braspartsCalvaire.x - BRASPARTS_HERMIT_WORLD.x,
        WORLD_LANDMARKS.braspartsCalvaire.z - BRASPARTS_HERMIT_WORLD.z
      ),
    []
  );
  const currentYawRef = useRef<number>(defaultYaw);

  useEffect(() => {
    if (!shouldLoad) return;
    let cancelled = false;
    let loaded: LoadedCharacterInstance | null = null;
    let attachedLight: THREE.PointLight | null = null;
    let lightParent: THREE.Object3D | null = null;

    loadCharacterModel('npc_hermit_brasparts')
      .then((inst) => {
        if (cancelled) {
          inst.dispose();
          return;
        }
        loaded = inst;
        bindBoneOverlaySlot(neckSlotRef.current, getCharacterBone(inst, 'Neck'));
        bindBoneOverlaySlot(headSlotRef.current, getCharacterBone(inst, 'Head'));

        const initialAction =
          getCharacterAction(inst, 'Idle') ?? Object.values(inst.actions)[0] ?? null;
        if (initialAction) {
          initialAction.setLoop(THREE.LoopRepeat, Infinity);
          initialAction.reset().play();
          activeActionRef.current = initialAction;
          activeClipRef.current = 'Idle';
        }

        // Attach warm calibrated storm lantern light directly to LanternSocket when present
        if (inst.sockets.lantern) {
          attachedLight = new THREE.PointLight('#f5b45e', 4.2, 10.5, 2);
          attachedLight.position.set(0, 0, 0);
          inst.sockets.lantern.add(attachedLight);
          lightParent = inst.sockets.lantern;
          lanternLightRef.current = attachedLight;
        }

        setHermitModel(inst);
      })
      .catch((err) => {
        console.warn('[HermitNpc] Failed to load npc_hermit_brasparts.glb:', err);
      });

    return () => {
      cancelled = true;
      activeActionRef.current = null;
      activeClipRef.current = '';
      bindBoneOverlaySlot(neckSlotRef.current, null);
      bindBoneOverlaySlot(headSlotRef.current, null);
      if (attachedLight && lightParent) {
        lightParent.remove(attachedLight);
        attachedLight.dispose();
      }
      lanternLightRef.current = null;
      if (loaded) {
        loaded.dispose();
      }
    };
  }, [shouldLoad]);

  useFrame(({ clock, camera }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const store = useGameStore.getState();

    const isRonanDialogue = store.mode === 'DIALOGUE' && store.activeNpc === 'ronan';
    const isBellPrayer =
      store.braspartsBellCutsceneActive || runtimeState.braspartsBellPulseTimer > 0.1;

    const px = runtimeState.player.x;
    const pz = runtimeState.player.z;
    const distToPlayerSq =
      (px - BRASPARTS_HERMIT_WORLD.x) * (px - BRASPARTS_HERMIT_WORLD.x) +
      (pz - BRASPARTS_HERMIT_WORLD.z) * (pz - BRASPARTS_HERMIT_WORLD.z);

    if (
      !loadTriggeredRef.current &&
      (isRonanDialogue ||
        isBellPrayer ||
        (store.screenPhase === 'playing' && distToPlayerSq <= 135.0 * 135.0))
    ) {
      loadTriggeredRef.current = true;
      setShouldLoad(true);
    }

    // Distance cull animation mixer updates beyond 110m (never during Ronan dialogue/cutscene)
    if (!isRonanDialogue && !isBellPrayer && distToPlayerSq > HERMIT_CULL_DIST_SQ) {
      return;
    }

    const targetX = isRonanDialogue
      ? px * 0.45 + camera.position.x * 0.55
      : isBellPrayer
        ? WORLD_LANDMARKS.braspartsChapel.x
        : px;
    const targetZ = isRonanDialogue
      ? pz * 0.45 + camera.position.z * 0.55
      : isBellPrayer
        ? WORLD_LANDMARKS.braspartsChapel.z
        : pz;

    const dx = targetX - BRASPARTS_HERMIT_WORLD.x;
    const dz = targetZ - BRASPARTS_HERMIT_WORLD.z;
    const isNear = isRonanDialogue || isBellPrayer || distToPlayerSq < 12.5 * 12.5;

    const lookAngle = Math.atan2(dx, dz);
    const targetBodyYaw = isNear ? lookAngle : defaultYaw;
    const bodyDiff = shortestAngleDelta(currentYawRef.current, targetBodyYaw);
    currentYawRef.current +=
      bodyDiff * Math.min(1, delta * (isRonanDialogue ? 4.8 : isBellPrayer ? 3.8 : 2.8));

    if (figureRef.current) {
      figureRef.current.rotation.y = currentYawRef.current;
    }

    if (lanternLightRef.current) {
      const flicker =
        0.9 + Math.sin(t * 6.8 + 0.5) * 0.08 + Math.cos(t * 12.4) * 0.04;
      lanternLightRef.current.intensity = (isBellPrayer ? 5.6 : 4.2) * flicker;
    }

    if (hermitModel) {
      // Strictly restore base pose BEFORE mixer.update so unkeyed bones never drift
      restoreBoneOverlay(neckSlotRef.current);
      restoreBoneOverlay(headSlotRef.current);

      const desiredClip = isBellPrayer ? 'BellPrayer' : isRonanDialogue ? 'Talk' : 'Idle';
      if (desiredClip !== activeClipRef.current) {
        const nextAction = getCharacterAction(hermitModel, desiredClip, 'Idle');
        if (nextAction) {
          if (nextAction !== activeActionRef.current) {
            nextAction.stopFading();
            nextAction.setLoop(THREE.LoopRepeat, Infinity);
            nextAction.reset();
            nextAction.setEffectiveTimeScale(1);
            nextAction.setEffectiveWeight(1);
            nextAction.play();
            if (activeActionRef.current) {
              activeActionRef.current.crossFadeTo(nextAction, 0.28, true);
            }
            activeActionRef.current = nextAction;
          }
          activeClipRef.current = desiredClip;
        }
      }

      hermitModel.mixer.update(delta);

      const desiredHeadYaw = isBellPrayer
        ? 0
        : isNear
          ? THREE.MathUtils.clamp(shortestAngleDelta(currentYawRef.current, lookAngle), -0.44, 0.44)
          : Math.sin(t * 0.55) * 0.1;
      headYawRef.current += (desiredHeadYaw - headYawRef.current) * Math.min(1, delta * 4.6);

      const neckYaw = THREE.MathUtils.clamp(headYawRef.current * 0.42, -0.18, 0.18);
      const headYaw = THREE.MathUtils.clamp(headYawRef.current * 0.58, -0.26, 0.26);
      const prayerPitch = isBellPrayer ? -0.18 : 0;

      applyBoneOverlay(
        neckSlotRef.current,
        prayerPitch * 0.4,
        neckYaw,
        0,
        overlayEulerRef.current,
        overlayQuatRef.current
      );
      applyBoneOverlay(
        headSlotRef.current,
        prayerPitch * 0.6,
        headYaw,
        0,
        overlayEulerRef.current,
        overlayQuatRef.current
      );
    }
  });

  return (
    <group
      name="npc_hermit_ronan"
      position={[BRASPARTS_HERMIT_WORLD.x, baseY, BRASPARTS_HERMIT_WORLD.z]}
    >
      <group ref={figureRef} rotation={[0, defaultYaw, 0]}>
        {hermitModel && <primitive object={hermitModel.root} />}
      </group>
      {/* Fallback warm lantern glow only while socket light hasn't mounted */}
      {!hermitModel?.sockets.lantern && (
        <pointLight position={[0.32, 1.15, 0.36]} color="#f5b45e" intensity={3.8} distance={9.5} decay={2} />
      )}
    </group>
  );
};
