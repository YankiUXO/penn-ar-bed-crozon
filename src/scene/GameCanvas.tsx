import React, { Suspense, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useBattleCamera } from '../engine/battle/useBattleCamera';
import { useBoatController } from '../engine/nautical/useBoatController';
import { BdPostProcess } from '../engine/shaders/BdPostProcess';
import { useTpsController } from '../engine/tps/useTpsController';
import { useGameStore } from '../state/gameStore';
import { BattleVfxStage } from './BattleVfxStage';
import { BoatEntity } from './BoatEntity';
import { CrozonCove } from './CrozonCove';
import { PlayerRig } from './PlayerRig';
import { WraithEntities } from './WraithEntities';
import { YannNpc } from './YannNpc';

const LOOK_AT_COVE = new THREE.Vector3(-2.0, 2.2, 1.5);

function Controllers() {
  useTpsController();
  useBoatController();
  useBattleCamera();

  const orbitAngleRef = useRef(0.35);
  const menuTargetRef = useRef(new THREE.Vector3());

  useFrame((state, delta) => {
    const mode = useGameStore.getState().mode;
    if (mode !== 'CLASS_SELECT') return;

    // Gentle atmospheric orbit over Crozon cove behind the Class Select screen
    orbitAngleRef.current += Math.min(delta, 0.05) * 0.11;
    const angle = orbitAngleRef.current;
    const radius = 34;
    const camX = Math.sin(angle) * radius - 3.0;
    const camZ = Math.cos(angle) * radius * 0.72 + 12.0;
    const camY = 11.5 + Math.sin(angle * 1.4) * 1.6;

    menuTargetRef.current.set(camX, camY, camZ);
    state.camera.position.lerp(menuTargetRef.current, Math.min(1, delta * 1.8));
    state.camera.lookAt(LOOK_AT_COVE);
  });

  return null;
}

export const GameCanvas: React.FC = () => {
  return (
    <div className="fixed inset-0 z-0 w-full h-full">
      <Canvas
        shadows
        dpr={[1, 1.75]}
        camera={{ fov: 56, near: 0.2, far: 220, position: [-8, 12, 34] }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.04,
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Suspense fallback={null}>
          <CrozonCove />
          <PlayerRig />
          <BoatEntity />
          <YannNpc />
          <WraithEntities />
          <BattleVfxStage />
          <Controllers />
          <BdPostProcess />
        </Suspense>
      </Canvas>
    </div>
  );
};
