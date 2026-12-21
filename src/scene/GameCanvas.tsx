import React, { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { useBattleCamera } from '../engine/battle/useBattleCamera';
import { useBoatController } from '../engine/nautical/useBoatController';
import { BdPostProcess } from '../engine/shaders/BdPostProcess';
import { useTpsController } from '../engine/tps/useTpsController';
import { BattleVfxStage } from './BattleVfxStage';
import { BoatEntity } from './BoatEntity';
import { CrozonCove } from './CrozonCove';
import { PlayerRig } from './PlayerRig';
import { WraithEntities } from './WraithEntities';
import { YannNpc } from './YannNpc';

function Controllers() {
  useTpsController();
  useBoatController();
  useBattleCamera();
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
