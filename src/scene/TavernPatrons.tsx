import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { COTTAGE_WEST } from '../config/worldColliders';
import { createBdToonMaterial } from '../engine/shaders/bdMaterials';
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

// Locked Tavern ("L'Ancre d'Ys") interior coordinate contract
const TAVERN_FLOOR_Y = 9.22;
const SAILOR_LOCAL = { lx: 1.05, lz: -2.15, localYaw: -2.42 } as const;
const KEEPER_LOCAL = { lx: 1.55, lz: 0.55, localYaw: -Math.PI * 0.5 } as const;
const TAVERN_LOAD_DIST_SQ = 45.0 * 45.0;

function localToWorld(
  ox: number,
  oz: number,
  yaw: number,
  lx: number,
  lz: number
): [number, number] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [ox + lx * c + lz * s, oz - lx * s + lz * c];
}

function shortestAngleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

const STOOL_LEG_ANGLES = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3] as const;

/**
 * V10 Breton Tavern Patrons inside "L'Ancre d'Ys" (`COTTAGE_WEST`):
 *  - Seated weathered fisherman (`npc_tavern_sailor.glb`, `WarmHands` clip) warming hands
 *    beside the roaring stone hearth atop a splayed oak 3-legged tavern stool (`seatTop = 0.48m`).
 *  - Sturdy innkeeper (`npc_tavern_keeper.glb`, `IdleTend` clip) tending bar with oak cider
 *    tankard and cellar keyring.
 * Both load lazily once `screenPhase === 'playing'` within hamlet/tavern proximity and run
 * zero-alloc `BoneOverlaySlot` `Head`/`Neck` glances when the player is within 5.5m.
 */
export const TavernPatrons: React.FC = () => {
  const [sailorModel, setSailorModel] = useState<LoadedCharacterInstance | null>(null);
  const [keeperModel, setKeeperModel] = useState<LoadedCharacterInstance | null>(null);
  const [shouldLoad, setShouldLoad] = useState(false);
  const loadTriggeredRef = useRef(false);

  const sailorNeckSlotRef = useRef(createBoneOverlaySlot());
  const sailorHeadSlotRef = useRef(createBoneOverlaySlot());
  const keeperNeckSlotRef = useRef(createBoneOverlaySlot());
  const keeperHeadSlotRef = useRef(createBoneOverlaySlot());
  const sailorYawRef = useRef(0);
  const keeperYawRef = useRef(0);
  const overlayEulerRef = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));
  const overlayQuatRef = useRef(new THREE.Quaternion());

  const worldAnchors = useMemo(() => {
    const [sx, sz] = localToWorld(
      COTTAGE_WEST.x,
      COTTAGE_WEST.z,
      COTTAGE_WEST.rotationY,
      SAILOR_LOCAL.lx,
      SAILOR_LOCAL.lz
    );
    const [kx, kz] = localToWorld(
      COTTAGE_WEST.x,
      COTTAGE_WEST.z,
      COTTAGE_WEST.rotationY,
      KEEPER_LOCAL.lx,
      KEEPER_LOCAL.lz
    );
    return {
      sx,
      sz,
      sailorWorldYaw: COTTAGE_WEST.rotationY + SAILOR_LOCAL.localYaw,
      kx,
      kz,
      keeperWorldYaw: COTTAGE_WEST.rotationY + KEEPER_LOCAL.localYaw,
    };
  }, []);

  // Load sailor & keeper Blender 4.0 rigged GLBs lazily once playing near the hamlet/tavern
  useEffect(() => {
    if (!shouldLoad) return;
    let cancelled = false;
    let loadedSailor: LoadedCharacterInstance | null = null;
    let loadedKeeper: LoadedCharacterInstance | null = null;

    loadCharacterModel('npc_tavern_sailor')
      .then((inst) => {
        if (cancelled) {
          inst.dispose();
          return;
        }
        loadedSailor = inst;
        bindBoneOverlaySlot(sailorNeckSlotRef.current, getCharacterBone(inst, 'Neck'));
        bindBoneOverlaySlot(sailorHeadSlotRef.current, getCharacterBone(inst, 'Head'));
        const action =
          getCharacterAction(inst, 'WarmHands', 'Idle') ??
          Object.values(inst.actions)[0] ??
          null;
        if (action) {
          action.reset().setLoop(THREE.LoopRepeat, Infinity).play();
        }
        setSailorModel(inst);
      })
      .catch((err) => {
        console.warn('[TavernPatrons] Failed to load npc_tavern_sailor.glb:', err);
      });

    loadCharacterModel('npc_tavern_keeper')
      .then((inst) => {
        if (cancelled) {
          inst.dispose();
          return;
        }
        loadedKeeper = inst;
        bindBoneOverlaySlot(keeperNeckSlotRef.current, getCharacterBone(inst, 'Neck'));
        bindBoneOverlaySlot(keeperHeadSlotRef.current, getCharacterBone(inst, 'Head'));
        const action =
          getCharacterAction(inst, 'IdleTend', 'Idle') ??
          Object.values(inst.actions)[0] ??
          null;
        if (action) {
          action.reset().setLoop(THREE.LoopRepeat, Infinity).play();
        }
        setKeeperModel(inst);
      })
      .catch((err) => {
        console.warn('[TavernPatrons] Failed to load npc_tavern_keeper.glb:', err);
      });

    return () => {
      cancelled = true;
      bindBoneOverlaySlot(sailorNeckSlotRef.current, null);
      bindBoneOverlaySlot(sailorHeadSlotRef.current, null);
      bindBoneOverlaySlot(keeperNeckSlotRef.current, null);
      bindBoneOverlaySlot(keeperHeadSlotRef.current, null);
      if (loadedSailor) loadedSailor.dispose();
      if (loadedKeeper) loadedKeeper.dispose();
    };
  }, [shouldLoad]);

  const stoolMats = useMemo(
    () => ({
      seat: createBdToonMaterial('#4b3624', {
        textureKind: 'wood',
        textureRepeat: [2, 2],
        rimColor: '#9e7c56',
        rimStrength: 0.14,
      }),
      legs: createBdToonMaterial('#352518', {
        textureKind: 'wood',
        textureRepeat: [1, 2],
      }),
      iron: createBdToonMaterial('#252a2e', {
        rimColor: '#8d9ca0',
        rimStrength: 0.25,
      }),
    }),
    []
  );

  useEffect(() => {
    return () => {
      stoolMats.seat.dispose();
      stoolMats.legs.dispose();
      stoolMats.iron.dispose();
    };
  }, [stoolMats]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const px = runtimeState.player.x;
    const pz = runtimeState.player.z;

    if (!loadTriggeredRef.current) {
      const store = useGameStore.getState();
      if (store.screenPhase === 'playing') {
        const tdx = px - COTTAGE_WEST.x;
        const tdz = pz - COTTAGE_WEST.z;
        if (tdx * tdx + tdz * tdz <= TAVERN_LOAD_DIST_SQ) {
          loadTriggeredRef.current = true;
          setShouldLoad(true);
        }
      }
      return;
    }

    const oEuler = overlayEulerRef.current;
    const oQuat = overlayQuatRef.current;
    const damp = Math.min(1, dt * 4.5);

    if (sailorModel) {
      restoreBoneOverlay(sailorNeckSlotRef.current);
      restoreBoneOverlay(sailorHeadSlotRef.current);
      sailorModel.mixer.update(dt);

      const dx = px - worldAnchors.sx;
      const dz = pz - worldAnchors.sz;
      const distSq = dx * dx + dz * dz;
      const targetYaw =
        distSq < 5.5 * 5.5
          ? THREE.MathUtils.clamp(
              shortestAngleDelta(worldAnchors.sailorWorldYaw, Math.atan2(dx, dz)),
              -0.65,
              0.65
            )
          : 0;
      sailorYawRef.current += (targetYaw - sailorYawRef.current) * damp;
      applyBoneOverlay(
        sailorNeckSlotRef.current,
        0,
        THREE.MathUtils.clamp(sailorYawRef.current * 0.4, -0.26, 0.26),
        0,
        oEuler,
        oQuat
      );
      applyBoneOverlay(
        sailorHeadSlotRef.current,
        0,
        THREE.MathUtils.clamp(sailorYawRef.current * 0.6, -0.38, 0.38),
        0,
        oEuler,
        oQuat
      );
    }

    if (keeperModel) {
      restoreBoneOverlay(keeperNeckSlotRef.current);
      restoreBoneOverlay(keeperHeadSlotRef.current);
      keeperModel.mixer.update(dt);

      const dx = px - worldAnchors.kx;
      const dz = pz - worldAnchors.kz;
      const distSq = dx * dx + dz * dz;
      const targetYaw =
        distSq < 5.5 * 5.5
          ? THREE.MathUtils.clamp(
              shortestAngleDelta(worldAnchors.keeperWorldYaw, Math.atan2(dx, dz)),
              -0.72,
              0.72
            )
          : 0;
      keeperYawRef.current += (targetYaw - keeperYawRef.current) * damp;
      applyBoneOverlay(
        keeperNeckSlotRef.current,
        0,
        THREE.MathUtils.clamp(keeperYawRef.current * 0.4, -0.28, 0.28),
        0,
        oEuler,
        oQuat
      );
      applyBoneOverlay(
        keeperHeadSlotRef.current,
        0,
        THREE.MathUtils.clamp(keeperYawRef.current * 0.6, -0.44, 0.44),
        0,
        oEuler,
        oQuat
      );
    }
  });

  return (
    <group
      position={[COTTAGE_WEST.x, TAVERN_FLOOR_Y, COTTAGE_WEST.z]}
      rotation={[0, COTTAGE_WEST.rotationY, 0]}
    >
      {/* Sailor seated by the hearth on a weathered 3-legged oak stool (seat top = 0.48m) */}
      <group position={[SAILOR_LOCAL.lx, 0, SAILOR_LOCAL.lz]} rotation={[0, SAILOR_LOCAL.localYaw, 0]}>
        <group position={[0, 0, -0.02]}>
          {/* Thick oak stool plank seat: height 0.05m centered at y = 0.455 => top at 0.480m */}
          <mesh position={[0, 0.455, 0]} material={stoolMats.seat} castShadow receiveShadow>
            <cylinderGeometry args={[0.205, 0.195, 0.05, 14]} />
          </mesh>
          <mesh position={[0, 0.445, 0]} material={stoolMats.iron}>
            <torusGeometry args={[0.198, 0.008, 5, 16]} />
          </mesh>
          {/* 3 splayed turned oak stool legs + lower cross-stretchers */}
          {STOOL_LEG_ANGLES.map((ang, i) => {
            const topR = 0.125;
            const botR = 0.195;
            const midX = Math.cos(ang) * ((topR + botR) * 0.5);
            const midZ = Math.sin(ang) * ((topR + botR) * 0.5);
            const splay = Math.atan2(botR - topR, 0.44);
            const rungAng = ang + Math.PI / 3;
            const rungR = 0.135;
            return (
              <group key={i}>
                <mesh
                  position={[midX, 0.22, midZ]}
                  rotation={[Math.sin(ang) * splay, 0, -Math.cos(ang) * splay]}
                  material={stoolMats.legs}
                  castShadow
                >
                  <cylinderGeometry args={[0.022, 0.017, 0.45, 7]} />
                </mesh>
                <mesh
                  position={[Math.cos(rungAng) * rungR, 0.16, Math.sin(rungAng) * rungR]}
                  rotation={[Math.PI * 0.5, 0, -rungAng]}
                  material={stoolMats.legs}
                >
                  <cylinderGeometry args={[0.012, 0.012, 0.26, 6]} />
                </mesh>
              </group>
            );
          })}
        </group>

        {sailorModel && <primitive object={sailorModel.root} />}
      </group>

      {/* Innkeeper standing near bar counter tending cider tankard */}
      <group position={[KEEPER_LOCAL.lx, 0, KEEPER_LOCAL.lz]} rotation={[0, KEEPER_LOCAL.localYaw, 0]}>
        {keeperModel && <primitive object={keeperModel.root} />}
      </group>
    </group>
  );
};

export default TavernPatrons;
