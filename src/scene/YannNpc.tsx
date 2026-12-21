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

function createPrng(seedInit: number): () => number {
  let s = seedInit;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * 512px hand-painted Franco-Belgian weathered waxed oilskin sea-coat texture:
 * coarse canvas weave, rain-darkened folds, hand-inked mariner stitching along seams,
 * and subtle salt-spray grime matching yann-tavern.jpeg.
 */
function createOilskinCoatTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rand = createPrng(29417);

  // Damp weathered olive-brown waxed oilskin base
  ctx.fillStyle = '#4e483a';
  ctx.fillRect(0, 0, size, size);

  // Subtle vertical rain-drenched cloth folds & oilskin wax mottling
  for (let i = 0; i < 60; i++) {
    const x = rand() * size;
    const w = 12 + rand() * 34;
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    const dark = rand() > 0.45;
    g.addColorStop(0, 'rgba(30, 26, 20, 0)');
    g.addColorStop(0.5, dark ? 'rgba(26, 23, 18, 0.24)' : 'rgba(116, 108, 86, 0.16)');
    g.addColorStop(1, 'rgba(30, 26, 20, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, w, size);
  }

  // Fine woven sailcloth / oilskin cross-weave
  ctx.strokeStyle = 'rgba(22, 20, 16, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i < size; i += 6) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }

  // Hand-inked vertical coat seam & rough mariner whip-stitching (like yann-tavern.jpeg!)
  for (const sx of [128, 384]) {
    ctx.strokeStyle = 'rgba(14, 15, 16, 0.72)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, size);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(182, 170, 142, 0.45)';
    ctx.lineWidth = 1.6;
    for (let sy = 8; sy < size; sy += 16) {
      ctx.beginPath();
      ctx.moveTo(sx - 6, sy);
      ctx.lineTo(sx + 6, sy + 5);
      ctx.stroke();
    }
  }

  // Delicate diagonal Franco-Belgian pen shading strokes
  ctx.strokeStyle = 'rgba(15, 17, 19, 0.22)';
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 140; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 10 + rand() * 18;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - len * 0.55, y + len * 0.85);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 512px hand-painted distressed dark oiled leather texture for Yann's boots, belt & pouches.
 */
function createWeatheredLeatherTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rand = createPrng(64811);
  ctx.fillStyle = '#332921';
  ctx.fillRect(0, 0, size, size);

  // Subtle scuffs & salt-stained crease lines
  for (let i = 0; i < 120; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 18 + rand() * 55;
    const ang = (rand() - 0.5) * 1.1;
    ctx.strokeStyle = rand() > 0.4 ? 'rgba(18, 14, 11, 0.42)' : 'rgba(110, 92, 74, 0.22)';
    ctx.lineWidth = 1.2 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  // Leather grain stippling
  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(14, 11, 9, 0.22)' : 'rgba(98, 82, 66, 0.16)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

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
 * Yann le Veilleur NPC at WORLD_LANDMARKS.yannPos (V4 high-detail 512px hand-painted oilskin coat,
 * distressed leather & inked nautical chart textures on realistic 7.5-head 1.88m proportions).
 */
export const YannNpc: React.FC = () => {
  const openSeaUnlocked = useGameStore((s) => s.openSeaUnlocked);
  const mode = useGameStore((s) => s.mode);

  const figureRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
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
  const headYawRef = useRef<number>(0);

  const { mats, outlineMat, coatTex, leatherTex, chartTex, barrelGeom } = useMemo(() => {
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
    const oTex = createOilskinCoatTexture();
    const lTex = createWeatheredLeatherTexture();
    const cTex = createNauticalChartTexture();

    const seaCoatParams: THREE.MeshToonMaterialParameters = {
      color: new THREE.Color('#c8c4b8'),
      gradientMap,
      fog: true,
    };
    if (oTex) {
      seaCoatParams.map = oTex;
      seaCoatParams.bumpMap = oTex;
      seaCoatParams.bumpScale = 0.045;
    }

    const coatTrimParams: THREE.MeshToonMaterialParameters = {
      color: new THREE.Color('#8e897c'),
      gradientMap,
      fog: true,
    };
    if (oTex) {
      coatTrimParams.map = oTex;
      coatTrimParams.bumpMap = oTex;
      coatTrimParams.bumpScale = 0.045;
    }

    const bootsParams: THREE.MeshToonMaterialParameters = {
      color: new THREE.Color('#b0a498'),
      gradientMap,
      fog: true,
    };
    if (lTex) {
      bootsParams.map = lTex;
      bootsParams.bumpMap = lTex;
      bootsParams.bumpScale = 0.04;
    }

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
      coatTex: oTex,
      leatherTex: lTex,
      chartTex: cTex,
      outlineMat: createInkOutlineMaterial('#0b0f11'),
      mats: {
        seaCoat: new THREE.MeshToonMaterial(seaCoatParams),
        coatTrim: new THREE.MeshToonMaterial(coatTrimParams),
        vest: createBdToonMaterial('#635843', {
          textureKind: 'hatch',
          textureRepeat: 2,
        }),
        shirt: createBdToonMaterial('#a89f8c', {
          textureKind: 'hatch',
          textureRepeat: 2,
        }),
        trousers: createBdToonMaterial('#2d3439', {
          textureKind: 'hatch',
          textureRepeat: 2,
        }),
        boots: new THREE.MeshToonMaterial(bootsParams),
        skin: createBdToonMaterial('#be8f72', {
          rimColor: '#e0bc9f',
          rimStrength: 0.14,
        }),
        hairBeard: createBdToonMaterial('#acb3b5', {
          textureKind: 'hatch',
          textureRepeat: 2,
          rimColor: '#d4dbdd',
          rimStrength: 0.16,
        }),
        eyeWhite: createBdToonMaterial('#dfdCD2'),
        eyePatch: createBdToonMaterial('#121518'),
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
      barrelGeom.dispose();
      coatTex?.dispose();
      leatherTex?.dispose();
      chartTex?.dispose();
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [barrelGeom, coatTex, leatherTex, chartTex, mats]);

  useFrame(({ clock }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;

    const dx = runtimeState.player.x - WORLD_LANDMARKS.yannPos.x;
    const dz = runtimeState.player.z - WORLD_LANDMARKS.yannPos.z;
    const distSq = dx * dx + dz * dz;
    const isNear = distSq < 12.0 * 12.0;

    const playerAngle = Math.atan2(dx, dz);
    const targetBodyYaw = isNear ? playerAngle : defaultYaw;
    const bodyDiff = shortestAngleDelta(currentYawRef.current, targetBodyYaw);
    currentYawRef.current += bodyDiff * Math.min(1, delta * 3.2);

    if (figureRef.current) {
      figureRef.current.rotation.y = currentYawRef.current;
    }

    const desiredHeadYaw = isNear
      ? Math.max(-0.52, Math.min(0.52, shortestAngleDelta(currentYawRef.current, playerAngle)))
      : Math.sin(t * 0.72) * 0.15;
    headYawRef.current += (desiredHeadYaw - headYawRef.current) * Math.min(1, delta * 5.0);

    const breath = Math.sin(t * 2.0);
    if (torsoRef.current) {
      torsoRef.current.position.y = 1.04 + breath * 0.012;
      torsoRef.current.rotation.x = 0.05 + breath * 0.014;
    }
    if (headRef.current) {
      headRef.current.rotation.y = headYawRef.current;
      headRef.current.rotation.x = (isNear ? 0.02 : 0.1) + Math.sin(t * 1.3) * 0.028;
      headRef.current.rotation.z = Math.sin(t * 0.85) * 0.02;
    }

    if (leftArmRef.current) {
      leftArmRef.current.rotation.x = -0.42 + Math.sin(t * 1.6) * 0.065;
      leftArmRef.current.rotation.z = 0.12 + Math.cos(t * 1.2) * 0.03;
    }
    if (rightArmRef.current) {
      rightArmRef.current.rotation.x = -0.34 + Math.sin(t * 1.4 + 1.1) * 0.05;
      rightArmRef.current.rotation.z = -0.11 - Math.sin(t * 1.1) * 0.025;
    }

    if (lanternLightRef.current) {
      lanternLightRef.current.intensity =
        9.4 + Math.sin(t * 7.2) * 0.85 + Math.cos(t * 13.5) * 0.35;
    }

    if (beaconGroupRef.current) {
      const showBeacon = !openSeaUnlocked && mode !== 'DIALOGUE';
      beaconGroupRef.current.visible = showBeacon;
      if (showBeacon) {
        beaconGroupRef.current.position.y = 2.38 + Math.sin(t * 2.6) * 0.09;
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
      {/* Realistic 7.5-Head (1.88m) Weathered Medieval Mariner Yann le Veilleur */}
      <group ref={figureRef} rotation={[0, defaultYaw, 0]}>
        {[-0.125, 0.125].map((lx, idx) => (
          <group key={idx} position={[lx, 0, idx === 0 ? 0.02 : -0.02]}>
            <mesh position={[0, 0.05, 0.065]} material={mats.boots} castShadow>
              <boxGeometry args={[0.115, 0.095, 0.245]} />
            </mesh>
            <mesh position={[0, 0.25, 0]} material={mats.boots} castShadow>
              <cylinderGeometry args={[0.072, 0.082, 0.42, 8]} />
            </mesh>
            <mesh position={[0, 0.44, 0]} material={mats.coatTrim}>
              <cylinderGeometry args={[0.086, 0.078, 0.075, 8]} />
            </mesh>
            <mesh position={[0, 0.72, 0]} material={mats.trousers} castShadow>
              <cylinderGeometry args={[0.09, 0.074, 0.50, 8]} />
            </mesh>
          </group>
        ))}

        <mesh position={[0, 0.96, 0]} material={mats.trousers}>
          <cylinderGeometry args={[0.175, 0.185, 0.16, 9]} />
        </mesh>
        <mesh position={[0, 0.66, -0.095]} rotation={[0.09, 0, 0]} material={mats.seaCoat} castShadow>
          <boxGeometry args={[0.40, 0.78, 0.12]} />
        </mesh>
        <mesh position={[0, 0.66, -0.095]} rotation={[0.09, 0, 0]} material={outlineMat} scale={[1.02, 1.01, 1.04]}>
          <boxGeometry args={[0.40, 0.78, 0.12]} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh
            key={side}
            position={[side * 0.185, 0.65, 0.02]}
            rotation={[0.02, side * -0.24, side * -0.06]}
            material={mats.seaCoat}
            castShadow
          >
            <boxGeometry args={[0.145, 0.76, 0.24]} />
          </mesh>
        ))}

        <group ref={torsoRef} position={[0, 1.04, 0]}>
          <mesh position={[0, 0.22, 0.06]} material={mats.vest} castShadow>
            <cylinderGeometry args={[0.195, 0.165, 0.52, 9]} />
          </mesh>
          <mesh position={[0, 0.30, 0.155]} material={mats.shirt}>
            <boxGeometry args={[0.11, 0.28, 0.07]} />
          </mesh>
          {[0.08, 0.16, 0.24].map((by, bi) => (
            <mesh key={bi} position={[0.04, by, 0.195]} material={mats.brass}>
              <sphereGeometry args={[0.012, 5, 5]} />
            </mesh>
          ))}

          <mesh position={[0, 0.23, -0.015]} material={mats.seaCoat} castShadow>
            <cylinderGeometry args={[0.235, 0.185, 0.58, 10]} />
          </mesh>
          <mesh position={[0, 0.23, -0.015]} material={outlineMat} scale={[1.022, 1.012, 1.022]}>
            <cylinderGeometry args={[0.235, 0.185, 0.58, 10]} />
          </mesh>

          <mesh position={[0, 0.45, -0.01]} material={mats.seaCoat} castShadow>
            <boxGeometry args={[0.52, 0.125, 0.27]} />
          </mesh>

          {[-1, 1].map((side) => (
            <mesh
              key={side}
              position={[side * 0.128, 0.30, 0.16]}
              rotation={[0.06, side * -0.32, side * 0.22]}
              material={mats.coatTrim}
              castShadow
            >
              <boxGeometry args={[0.13, 0.34, 0.055]} />
            </mesh>
          ))}
          <mesh position={[0, 0.51, -0.04]} rotation={[-0.14, 0, 0]} material={mats.coatTrim} castShadow>
            <cylinderGeometry args={[0.165, 0.20, 0.15, 10, 1, false, Math.PI * 0.22, Math.PI * 1.56]} />
          </mesh>

          <mesh position={[0, -0.04, 0]} material={mats.boots}>
            <cylinderGeometry args={[0.20, 0.20, 0.08, 10]} />
          </mesh>
          <mesh position={[0, -0.04, 0.195]} material={mats.brass}>
            <boxGeometry args={[0.085, 0.075, 0.04]} />
          </mesh>
          <mesh position={[-0.205, -0.10, 0.07]} material={mats.boots} castShadow>
            <boxGeometry args={[0.075, 0.115, 0.095]} />
          </mesh>
          <mesh position={[-0.235, -0.08, 0.07]} material={mats.brass}>
            <sphereGeometry args={[0.019, 6, 6]} />
          </mesh>

          <group ref={leftArmRef} position={[0.265, 0.43, 0.01]}>
            <mesh position={[0, -0.155, 0]} material={mats.seaCoat} castShadow>
              <cylinderGeometry args={[0.072, 0.062, 0.34, 8]} />
            </mesh>
            <group position={[0, -0.32, 0.015]} rotation={[-0.82, -0.22, 0]}>
              <mesh position={[0, -0.14, 0]} material={mats.seaCoat} castShadow>
                <cylinderGeometry args={[0.062, 0.054, 0.30, 8]} />
              </mesh>
              <mesh position={[0, -0.26, 0]} material={mats.coatTrim}>
                <cylinderGeometry args={[0.068, 0.064, 0.06, 8]} />
              </mesh>
              <mesh position={[0, -0.34, 0.018]} material={mats.skin} castShadow>
                <boxGeometry args={[0.062, 0.092, 0.076]} />
              </mesh>
            </group>
          </group>

          <group ref={rightArmRef} position={[-0.265, 0.43, 0.01]}>
            <mesh position={[0, -0.155, 0]} material={mats.seaCoat} castShadow>
              <cylinderGeometry args={[0.072, 0.062, 0.34, 8]} />
            </mesh>
            <group position={[0, -0.32, 0.015]} rotation={[-0.70, 0.24, 0]}>
              <mesh position={[0, -0.14, 0]} material={mats.seaCoat} castShadow>
                <cylinderGeometry args={[0.062, 0.054, 0.30, 8]} />
              </mesh>
              <mesh position={[0, -0.26, 0]} material={mats.coatTrim}>
                <cylinderGeometry args={[0.068, 0.064, 0.06, 8]} />
              </mesh>
              <mesh position={[0, -0.34, 0.018]} material={mats.skin} castShadow>
                <boxGeometry args={[0.062, 0.092, 0.076]} />
              </mesh>
            </group>
          </group>

          <mesh position={[0, 0.54, 0.01]} material={mats.skin}>
            <cylinderGeometry args={[0.056, 0.068, 0.12, 8]} />
          </mesh>

          <group ref={headRef} position={[0, 0.69, 0.02]}>
            <mesh scale={[0.88, 1.08, 0.96]} material={mats.skin} castShadow>
              <sphereGeometry args={[0.118, 12, 12]} />
            </mesh>
            <mesh scale={[0.91, 1.11, 0.99]} material={outlineMat}>
              <sphereGeometry args={[0.118, 12, 12]} />
            </mesh>
            <mesh position={[0, -0.048, 0.032]} material={mats.skin}>
              <boxGeometry args={[0.138, 0.095, 0.125]} />
            </mesh>
            <mesh position={[0, 0.042, 0.098]} material={mats.skin}>
              <boxGeometry args={[0.148, 0.032, 0.048]} />
            </mesh>
            <mesh position={[0, -0.002, 0.122]} rotation={[-0.18, 0, 0]} material={mats.skin}>
              <boxGeometry args={[0.03, 0.056, 0.044]} />
            </mesh>
            {[-0.108, 0.108].map((ex, ei) => (
              <mesh key={ei} position={[ex, 0.0, -0.008]} material={mats.skin}>
                <boxGeometry args={[0.024, 0.052, 0.034]} />
              </mesh>
            ))}

            <mesh position={[0, 0.046, -0.026]} scale={[1.02, 0.92, 1.08]} material={mats.hairBeard} castShadow>
              <sphereGeometry args={[0.124, 10, 9]} />
            </mesh>
            <mesh position={[0, -0.015, -0.098]} rotation={[0.2, 0, 0]} material={mats.hairBeard}>
              <boxGeometry args={[0.175, 0.115, 0.065]} />
            </mesh>

            <mesh position={[0.044, 0.05, 0.115]} rotation={[0, 0.12, -0.18]} material={mats.hairBeard}>
              <boxGeometry args={[0.056, 0.019, 0.024]} />
            </mesh>
            <mesh position={[-0.044, 0.052, 0.115]} rotation={[0, -0.12, 0.22]} material={mats.hairBeard}>
              <boxGeometry args={[0.056, 0.019, 0.024]} />
            </mesh>

            <mesh position={[0.042, 0.022, 0.108]} material={mats.eyeWhite}>
              <sphereGeometry args={[0.016, 6, 6]} />
            </mesh>
            <mesh position={[0.044, 0.022, 0.12]} material={mats.eyePatch}>
              <sphereGeometry args={[0.01, 6, 6]} />
            </mesh>

            <mesh position={[-0.044, 0.022, 0.114]} rotation={[0, -0.26, 0.06]} material={mats.eyePatch}>
              <boxGeometry args={[0.054, 0.048, 0.024]} />
            </mesh>
            <mesh position={[0, 0.036, 0.008]} rotation={[0.18, 0, -0.46]} material={mats.eyePatch}>
              <torusGeometry args={[0.122, 0.009, 5, 18]} />
            </mesh>

            <mesh position={[-0.034, -0.036, 0.112]} rotation={[0, 0.12, 0.24]} material={mats.hairBeard}>
              <boxGeometry args={[0.066, 0.026, 0.032]} />
            </mesh>
            <mesh position={[0.034, -0.036, 0.112]} rotation={[0, -0.12, -0.24]} material={mats.hairBeard}>
              <boxGeometry args={[0.066, 0.026, 0.032]} />
            </mesh>

            <mesh position={[0, -0.082, 0.072]} material={mats.hairBeard} castShadow>
              <coneGeometry args={[0.106, 0.175, 8]} />
            </mesh>
            <mesh position={[0, -0.158, 0.086]} material={mats.hairBeard}>
              <sphereGeometry args={[0.036, 7, 7]} />
            </mesh>
            <mesh position={[0, -0.198, 0.088]} material={mats.hairBeard}>
              <sphereGeometry args={[0.031, 7, 7]} />
            </mesh>
            <mesh position={[0, -0.224, 0.088]} material={mats.boots}>
              <cylinderGeometry args={[0.030, 0.030, 0.018, 7]} />
            </mesh>
            <mesh position={[0, -0.265, 0.088]} rotation={[Math.PI, 0, 0]} material={mats.hairBeard}>
              <coneGeometry args={[0.032, 0.075, 7]} />
            </mesh>
          </group>
        </group>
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
        <mesh position={[-0.34, 1.016, -0.075]} rotation={[Math.PI / 2, 0, 0.32]} material={mats.shirt}>
          <cylinderGeometry args={[0.026, 0.026, 0.56, 8]} />
        </mesh>
        <mesh position={[0.24, 1.012, 0.12]} rotation={[Math.PI / 2, 0, 0.32]} material={mats.shirt}>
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
            intensity={9.4}
            distance={16}
            decay={1.65}
          />
        </group>
      </group>

      <group
        ref={beaconGroupRef}
        position={[0, 2.38, 0]}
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
