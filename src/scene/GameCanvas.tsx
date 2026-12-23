import React, { Suspense, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useBattleCamera } from '../engine/battle/useBattleCamera';
import { pollGamepadFrame } from '../engine/input/inputManager';
import { useBoatController } from '../engine/nautical/useBoatController';
import { BdPostProcess } from '../engine/shaders/BdPostProcess';
import { useTpsController } from '../engine/tps/useTpsController';
import { runtimeState, useGameStore } from '../state/gameStore';
import { BattleVfxStage } from './BattleVfxStage';
import { BoatEntity } from './BoatEntity';
import { BretonWildlife } from './BretonWildlife';
import { CrozonCove } from './CrozonCove';
import { FinistereForageables } from './FinistereForageables';
import { HermitNpc } from './HermitNpc';
import { KatellNpc } from './KatellNpc';
import { PlayerRig } from './PlayerRig';
import { SeaEvents } from './SeaEvents';
import { TavernPatrons } from './TavernPatrons';
import { WorldSecrets } from './WorldSecrets';
import { WraithEntities } from './WraithEntities';
import { YannNpc } from './YannNpc';

const BASE_EXPOSURE = 1.04;

function Controllers() {
  const { gl } = useThree();
  const climaxDirLightRef = useRef<THREE.DirectionalLight>(null);
  const climaxBeaconLightRef = useRef<THREE.PointLight>(null);

  // Poll Gamepad API once per R3F frame (zero allocations, same-frame guarded)
  // so both 3D controllers and UI subscribeGamepadButtons listeners stay responsive everywhere
  useFrame((state, rawDelta) => {
    pollGamepadFrame();

    const dt = Math.min(rawDelta, 0.05);
    const store = useGameStore.getState();

    // V15 Zero-GC decay for [R] overworld exploration spell pulse ring
    if (runtimeState.overworldSpellPulseTimer > 0) {
      runtimeState.overworldSpellPulseTimer = Math.max(
        0,
        runtimeState.overworldSpellPulseTimer - dt
      );
      if (runtimeState.overworldSpellPulseTimer === 0) {
        runtimeState.overworldSpellKind = null;
      }
    }

    // Safeguard: decay sea hazard intensities cleanly when not sailing
    if (store.mode !== 'BOAT') {
      if (runtimeState.seaFogDensity > 0) {
        runtimeState.seaFogDensity = Math.max(0, runtimeState.seaFogDensity - dt * 2.5);
      }
      if (runtimeState.seaWhirlpoolStrength > 0) {
        runtimeState.seaWhirlpoolStrength = Math.max(
          0,
          runtimeState.seaWhirlpoolStrength - dt * 2.5
        );
      }
    }

    // Safeguard: guarantee V14 hit-stop, camera punch, and parry flash timers never linger outside BATTLE
    if (store.mode !== 'BATTLE' || !store.battle.active) {
      if (runtimeState.hitStopTimer > 0) {
        runtimeState.hitStopTimer = Math.max(0, runtimeState.hitStopTimer - dt);
      }
      if (runtimeState.cameraPunchIntensity > 0) {
        runtimeState.cameraPunchIntensity = Math.max(0, runtimeState.cameraPunchIntensity - dt * 5.2);
      }
      if (runtimeState.parryFlashTimer > 0) {
        runtimeState.parryFlashTimer = Math.max(0, runtimeState.parryFlashTimer - dt);
      }
    }

    // V14 Passe du Large Ending Climax golden storm-break resonance & Opening Pan exposure polish
    const climaxActive = store.endingClimaxActive;
    const trueEnding = store.trueEndingArmed;
    const climaxP = climaxActive ? Math.max(0, Math.min(1, runtimeState.endingClimaxProgress)) : 0;
    const climaxCurve = climaxP * climaxP * (3 - 2 * climaxP);

    if (climaxDirLightRef.current) {
      const targetIntensity = climaxActive
        ? (trueEnding ? 2.15 : 0.72) * climaxCurve
        : 0;
      climaxDirLightRef.current.intensity +=
        (targetIntensity - climaxDirLightRef.current.intensity) * (1 - Math.exp(-dt * 4.0));
      climaxDirLightRef.current.color.setHex(trueEnding ? 0xffdc82 : 0xdccaa4);
    }

    if (climaxBeaconLightRef.current) {
      const flicker = 1 + Math.sin(state.clock.elapsedTime * 7.5) * 0.08;
      const targetBeacon = climaxActive
        ? (trueEnding ? 16.0 : 8.5) * (0.35 + 0.65 * climaxCurve) * flicker
        : 0;
      climaxBeaconLightRef.current.intensity +=
        (targetBeacon - climaxBeaconLightRef.current.intensity) * (1 - Math.exp(-dt * 4.5));
      climaxBeaconLightRef.current.color.setHex(trueEnding ? 0xffd36e : 0xf0aa4c);
    }

    const desiredExposure = climaxActive
      ? BASE_EXPOSURE + (trueEnding ? 0.16 : 0.06) * climaxCurve
      : store.screenPhase === 'opening_pan'
        ? 1.06
        : BASE_EXPOSURE;
    if (Math.abs(gl.toneMappingExposure - desiredExposure) > 0.002) {
      gl.toneMappingExposure += (desiredExposure - gl.toneMappingExposure) * (1 - Math.exp(-dt * 4.2));
    }
  });

  useTpsController();
  useBoatController();
  useBattleCamera();

  return (
    <>
      <directionalLight
        ref={climaxDirLightRef}
        position={[-14, 38, -92]}
        color="#ffdc82"
        intensity={0}
      />
      <pointLight
        ref={climaxBeaconLightRef}
        position={[-2, 11, -54]}
        color="#ffd36e"
        intensity={0}
        distance={95}
        decay={1.4}
      />
    </>
  );
}

export const GameCanvas: React.FC = () => {
  return (
    <div className="fixed inset-0 z-0 w-full h-full">
      <Canvas
        shadows
        dpr={[1, 1.75]}
        camera={{ fov: 48, near: 0.35, far: 1600, position: [18, 17, 42] }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: BASE_EXPOSURE,
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Suspense fallback={null}>
          <CrozonCove />
          <BretonWildlife />
          <FinistereForageables />
          <SeaEvents />
          <WorldSecrets />
          <PlayerRig />
          <BoatEntity />
          <YannNpc />
          <KatellNpc />
          <HermitNpc />
          <TavernPatrons />
          <WraithEntities />
          <BattleVfxStage />
          <Controllers />
          <BdPostProcess />
        </Suspense>
      </Canvas>
    </div>
  );
};
