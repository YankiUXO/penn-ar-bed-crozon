import React, { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { useBattleCamera } from '../engine/battle/useBattleCamera';
import { useBoatController } from '../engine/nautical/useBoatController';
import { BdPostProcess } from '../engine/shaders/BdPostProcess';
import { useTpsController } from '../engine/tps/useTpsController';
import { BattleVfxStage } from './BattleVfxStage';
import { BoatEntity } from './BoatEntity';
import { BretonWildlife } from './BretonWildlife';
import { CrozonCove } from './CrozonCove';
import { HermitNpc } from './HermitNpc';
import { KatellNpc } from './KatellNpc';
import { PlayerRig } from './PlayerRig';
import { TavernPatrons } from './TavernPatrons';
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
        camera={{ fov: 56, near: 0.35, far: 1600, position: [2, 13, 108] }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.04,
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Suspense fallback={null}>
          <CrozonCove />
          <BretonWildlife />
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
