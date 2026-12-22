import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  BRIDGES,
  LORE_STELES,
  WAYSIDE_SITES,
  WORLD_LANDMARKS,
  getBridgeDeckY,
  getCreekCenterZ,
  getTerrainHeight,
  smoothNoise,
  type WaysideSiteDef,
} from '../config/crozonWorld';
import {
  BARN_SOUTHWEST,
  BARROW_BATTLE_STAGE,
  BARROW_STANDING_STONES,
  BARROW_TRILITHON,
  COTTAGE_EAST,
  COTTAGE_WEST,
  COUNTRY_LANE_POINTS,
  INLAND_MURET_RUNS,
  INLAND_TREE_SPECS,
  PEASANT_CART,
  TAVERN_BAR_COUNTER_LOCAL,
  TAVERN_BOUNTY_BOARD_LOCAL,
  TAVERN_CHART_TABLE_LOCAL,
  VILLAGE_WELL,
  getInlandBoulderTransforms,
  isInsideTavern,
} from '../config/worldColliders';
import { useGameStore } from '../state/gameStore';
import {
  createBdToonMaterial,
  createCrosshatchTexture,
  createGraniteRockTexture,
  createInkOutlineMaterial,
  createMistShaderMaterial,
  createToonGradientTexture,
} from '../engine/shaders/bdMaterials';
import {
  buildCleavedGraniteGeometry,
  buildCrossedBotanicalCardGeometry,
  buildMossBlanketGeometry,
  buildTaperedBranchGeometry,
  buildTreesFromSpecs,
  createGroundFloraWindMaterial,
  createTreeFoliageWindMaterial,
  getFernFrondCardTexture,
  getGnarledBarkTexture,
  getHeatherGorseCardTexture,
  getLoreSteleGlyphTexture,
  getMoorGrassCardTexture,
  getOakCanopyCardTexture,
  getPineBoughCardTexture,
  mergeGeometries,
  type FloraTransform,
} from './CrozonFloraAndRocks';

// ============================================================================
// DETERMINISTIC PRNG & SPATIAL HELPERS
// ============================================================================

function createRng(seedInit: number): () => number {
  let seed = Math.floor(Math.abs(seedInit * 16807) + 911) % 2147483647;
  if (seed <= 0) seed += 2147483646;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function distToSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function getDistanceToCountryLane(x: number, z: number): number {
  let minD = 999;
  for (let i = 0; i < COUNTRY_LANE_POINTS.length - 1; i++) {
    const [ax, az] = COUNTRY_LANE_POINTS[i];
    const [bx, bz] = COUNTRY_LANE_POINTS[i + 1];
    const d = distToSegment2D(x, z, ax, az, bx, bz);
    if (d < minD) minD = d;
  }
  // Branch path from lane over to Barrow Tomb Portal
  const barrowSpur = distToSegment2D(x, z, -7.2, 57.5, -10.8, 54.5);
  return Math.min(minD, barrowSpur);
}

function getTerrainSlope(x: number, z: number): number {
  const gx = getTerrainHeight(x + 0.5, z) - getTerrainHeight(x - 0.5, z);
  const gz = getTerrainHeight(x, z + 0.5) - getTerrainHeight(x, z - 0.5);
  return Math.hypot(gx, gz);
}

// Cached weathered hand-lettered Breton signpost plank CanvasTexture
let cachedSignpostTex: THREE.Texture | null = null;
function getSignpostPlankTexture(): THREE.Texture {
  if (cachedSignpostTex) return cachedSignpostTex;
  if (typeof document === 'undefined') {
    const fb = new THREE.DataTexture(new Uint8Array([92, 74, 56, 255]), 1, 1, THREE.RGBAFormat);
    fb.needsUpdate = true;
    cachedSignpostTex = fb;
    return fb;
  }

  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rng = createRng(7823);
    ctx.fillStyle = '#5e4b39';
    ctx.fillRect(0, 0, w, h);

    // Wood grain lines
    for (let i = 0; i < 36; i++) {
      const y = (i / 36) * h;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(20, 15, 11, 0.34)' : 'rgba(138, 116, 88, 0.16)';
      ctx.lineWidth = 1.5 + rng() * 1.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.quadraticCurveTo(w * 0.5, y + (rng() - 0.5) * 10, w, y + (rng() - 0.5) * 6);
      ctx.stroke();
    }

    // Dark plank border & moss corners
    ctx.strokeStyle = 'rgba(14, 16, 16, 0.85)';
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    // Carved pale-parchment directional lettering
    ctx.font = 'bold 34px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(14, 12, 10, 0.88)';
    ctx.fillText('CRIQUE DE CROZON  →', w * 0.5 + 2, h * 0.5 + 3);
    ctx.fillStyle = '#d8ccb0';
    ctx.fillText('CRIQUE DE CROZON  →', w * 0.5, h * 0.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedSignpostTex = tex;
  return tex;
}

function normalizeGableUvs(geom: THREE.BufferGeometry, width: number, height: number): void {
  const uv = geom.attributes.uv;
  if (!uv) return;
  const safeW = Math.max(0.01, width);
  const safeH = Math.max(0.01, height);
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) / safeW + 0.5, uv.getY(i) / safeH);
  }
  uv.needsUpdate = true;
}

function createDoorSpillTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const ctx = cv.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 128, 128);
    const grad = ctx.createRadialGradient(64, 16, 4, 64, 48, 60);
    grad.addColorStop(0.0, 'rgba(255, 198, 98, 1.0)');
    grad.addColorStop(0.45, 'rgba(218, 138, 48, 0.42)');
    grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createLeadedWindowTexture(warm: boolean): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 128;
  const h = 160;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.56, 8, w * 0.5, h * 0.5, h * 0.65);
    if (warm) {
      grad.addColorStop(0.0, '#ffd478');
      grad.addColorStop(0.48, '#d48d36');
      grad.addColorStop(0.85, '#7e481a');
      grad.addColorStop(1.0, '#3a2210');
    } else {
      grad.addColorStop(0.0, '#728ea0');
      grad.addColorStop(0.55, '#4c6576');
      grad.addColorStop(1.0, '#2a3842');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle rain streaks on interior storm glass
    if (!warm) {
      ctx.strokeStyle = 'rgba(190, 212, 224, 0.22)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 16; i++) {
        const rx = ((i * 37) % w);
        const ry = ((i * 53) % h);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 8, ry + 28);
        ctx.stroke();
      }
    }

    // Crisp dark lead diamond cames lattice
    ctx.strokeStyle = '#14171a';
    ctx.lineWidth = 3.2;
    const step = 32;
    for (let i = -h; i < w + h; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i, h);
      ctx.lineTo(i + h, 0);
      ctx.stroke();
    }

    // Outer frame + center cross muntin
    ctx.lineWidth = 6.5;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 0);
    ctx.lineTo(w * 0.5, h);
    ctx.moveTo(0, h * 0.5);
    ctx.lineTo(w, h * 0.5);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// 2. HAMEAU DE KER-YS (3 Mossy Cottages, Hearth, Well, Cart, Signpost & Murets)
// ============================================================================

interface BretonCottageProps {
  position: [number, number, number];
  rotationY: number;
  width: number;
  depth: number;
  wallHeight: number;
  ruined?: boolean;
  hasLogShed?: boolean;
  hasHerbalPorch?: boolean;
  smokePhase: number;
  mats: {
    masonry: THREE.MeshToonMaterial;
    darkMasonry: THREE.MeshToonMaterial;
    slateRoof: THREE.MeshToonMaterial;
    timber: THREE.MeshToonMaterial;
    darkTimber: THREE.MeshToonMaterial;
    windowGlow: THREE.MeshToonMaterial;
    iron: THREE.MeshToonMaterial;
    moss: THREE.MeshToonMaterial;
    herbBundle: THREE.MeshToonMaterial;
    smokeMat: THREE.ShaderMaterial;
    outlineMat: THREE.MeshBasicMaterial;
  };
}

const BretonCottage: React.FC<BretonCottageProps> = ({
  position,
  rotationY,
  width,
  depth,
  wallHeight,
  ruined = false,
  hasLogShed = false,
  hasHerbalPorch = false,
  smokePhase,
  mats,
}) => {
  const smokeRefs = useRef<Array<THREE.Mesh | null>>([]);

  const { gableGeom, roofMossGeom } = useMemo(() => {
    const hw = width * 0.5;
    const roofRise = hw * 0.92;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(0, roofRise);
    shape.closePath();

    const gGeom = new THREE.ExtrudeGeometry(shape, { depth: 0.42, bevelEnabled: false });
    gGeom.translate(0, 0, -0.21);
    normalizeGableUvs(gGeom, width, wallHeight);

    const mGeom = buildMossBlanketGeometry(
      hw * 1.12,
      depth * 0.72,
      0.14,
      0.16,
      smokePhase * 17.3 + 5.1
    );
    return { gableGeom: gGeom, roofMossGeom: mGeom };
  }, [width, depth, wallHeight, smokePhase]);

  useEffect(() => {
    return () => {
      gableGeom.dispose();
      roofMossGeom.dispose();
    };
  }, [gableGeom, roofMossGeom]);

  const hw = width * 0.5;
  const hd = depth * 0.5;
  const roofRise = hw * 0.92;
  const slopeLen = Math.hypot(hw + 0.36, roofRise + 0.16);
  const roofAngle = Math.atan2(roofRise, hw);
  const chimneyY = wallHeight + roofRise + 0.85;

  useFrame(({ clock }) => {
    if (ruined) return;
    const t = clock.elapsedTime;
    for (let i = 0; i < 3; i++) {
      const m = smokeRefs.current[i];
      if (!m) continue;
      const cycle = (t * 0.24 + smokePhase + i * 0.333) % 1.0;
      m.position.set(
        cycle * 1.65 + Math.sin(t * 1.4 + i * 2.0) * 0.18,
        chimneyY + 0.95 + cycle * 3.2,
        -hd + 0.55 + cycle * 0.55
      );
      const sc = 0.85 + cycle * 1.85;
      m.scale.set(sc * 1.15, sc * 1.05, 1);
    }
  });

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Deep stone foundation plinth + water-table ledge so cottage never floats */}
      <mesh position={[0, -0.38, 0]} material={mats.darkMasonry} receiveShadow>
        <boxGeometry args={[width + 0.45, 1.25, depth + 0.45]} />
      </mesh>
      <mesh position={[0, 0.22, 0]} material={mats.darkMasonry} castShadow receiveShadow>
        <boxGeometry args={[width + 0.24, 0.22, depth + 0.24]} />
      </mesh>

      {/* Main coursed granite masonry walls */}
      <mesh position={[0, wallHeight * 0.5, 0]} material={mats.masonry} castShadow receiveShadow>
        <boxGeometry args={[width, wallHeight, depth]} />
      </mesh>
      <mesh
        position={[0, wallHeight * 0.5, 0]}
        material={mats.outlineMat}
        scale={[1.012, 1.01, 1.012]}
      >
        <boxGeometry args={[width, wallHeight, depth]} />
      </mesh>

      {/* Staggered alternating corner quoin stones */}
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => (
          <group key={`${sx}_${sz}`} position={[sx * hw, 0, sz * hd]}>
            {[0, 1, 2, 3, 4, 5, 6].map((qi) => {
              const isWideX = qi % 2 === 0;
              return (
                <mesh
                  key={qi}
                  position={[
                    sx * (isWideX ? -0.14 : -0.02),
                    0.46 + qi * ((wallHeight - 0.55) / 6.4),
                    sz * (isWideX ? -0.02 : -0.14),
                  ]}
                  material={qi % 2 === 0 ? mats.darkMasonry : mats.masonry}
                  castShadow
                >
                  <boxGeometry args={[isWideX ? 0.46 : 0.28, 0.34, isWideX ? 0.28 : 0.46]} />
                </mesh>
              );
            })}
          </group>
        ))
      )}

      {/* Battered exterior granite buttresses with sloped weathering caps */}
      {[-hd * 0.48, hd * 0.48].map((bz, bi) =>
        [-1, 1].map((side) => (
          <group key={`b_${bi}_${side}`} position={[side * (hw + 0.14), 0, bz]}>
            <mesh
              position={[side * 0.06, 0.72, 0]}
              rotation={[0, 0, side * 0.08]}
              material={mats.darkMasonry}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[0.52, 1.48, 0.54]} />
            </mesh>
            <mesh
              position={[side * 0.08, 1.48, 0]}
              rotation={[0, 0, -side * 0.42]}
              material={mats.masonry}
              castShadow
            >
              <boxGeometry args={[0.46, 0.12, 0.6]} />
            </mesh>
          </group>
        ))
      )}

      {/* Front & back triangular stone gables + timber framing & bargeboards */}
      <mesh position={[0, wallHeight, hd - 0.18]} geometry={gableGeom} material={mats.masonry} castShadow />
      <mesh position={[0, wallHeight, -hd + 0.18]} geometry={gableGeom} material={mats.masonry} castShadow />
      {[hd + 0.05, -hd - 0.05].map((gz, gi) => (
        <group key={`gt_${gi}`} position={[0, wallHeight, gz]}>
          <mesh position={[0, 0.06, 0]} material={mats.darkTimber} castShadow>
            <boxGeometry args={[width + 0.12, 0.14, 0.14]} />
          </mesh>
          <mesh position={[-hw * 0.5 - 0.08, roofRise * 0.5 + 0.06, 0]} rotation={[0, 0, roofAngle]} material={mats.darkTimber} castShadow>
            <boxGeometry args={[slopeLen + 0.08, 0.16, 0.16]} />
          </mesh>
          <mesh position={[hw * 0.5 + 0.08, roofRise * 0.5 + 0.06, 0]} rotation={[0, 0, -roofAngle]} material={mats.darkTimber} castShadow>
            <boxGeometry args={[slopeLen + 0.08, 0.16, 0.16]} />
          </mesh>
          <mesh position={[0, roofRise * 0.48, 0]} material={mats.darkTimber}>
            <boxGeometry args={[0.13, roofRise * 0.88, 0.12]} />
          </mesh>
        </group>
      ))}

      {/* Exposed weathered oak eaves purlins along side walls */}
      {[-1, 1].map((side) => (
        <group key={`eave_${side}`}>
          <mesh position={[side * (hw + 0.16), wallHeight - 0.06, 0]} material={mats.darkTimber} castShadow>
            <boxGeometry args={[0.18, 0.16, depth + 0.58]} />
          </mesh>
          {[-hd * 0.72, -hd * 0.24, hd * 0.24, hd * 0.72].map((pz, pi) => (
            <mesh key={pi} position={[side * (hw + 0.22), wallHeight - 0.14, pz]} material={mats.timber} castShadow>
              <boxGeometry args={[0.26, 0.12, 0.14]} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Pitched dark weathered Breton slate roof slopes (partially collapsed rafters if ruined barn) */}
      <group
        position={[-hw * 0.5 - 0.06, wallHeight + roofRise * 0.5 + 0.04, 0]}
        rotation={[0, 0, roofAngle]}
      >
        <mesh material={mats.slateRoof} castShadow receiveShadow>
          <boxGeometry args={[slopeLen, 0.22, ruined ? depth * 0.62 : depth + 0.55]} />
        </mesh>
        <mesh position={[0, 0.14, 0]} geometry={roofMossGeom} material={mats.moss} receiveShadow />
      </group>

      {!ruined ? (
        <group
          position={[hw * 0.5 + 0.06, wallHeight + roofRise * 0.5 + 0.04, 0]}
          rotation={[0, 0, -roofAngle]}
        >
          <mesh material={mats.slateRoof} castShadow receiveShadow>
            <boxGeometry args={[slopeLen, 0.22, depth + 0.55]} />
          </mesh>
        </group>
      ) : (
        /* Ruined barn exposed weathered oak roof rafters on open side */
        [-hd * 0.62, -hd * 0.22, hd * 0.18, hd * 0.56].map((rz, ri) => (
          <mesh
            key={ri}
            position={[hw * 0.48, wallHeight + roofRise * 0.48, rz]}
            rotation={[0, 0, -roofAngle]}
            material={mats.darkTimber}
            castShadow
          >
            <boxGeometry args={[ri === 2 ? slopeLen * 0.65 : slopeLen * 0.94, 0.14, 0.15]} />
          </mesh>
        ))
      )}

      {/* Heavy oak ridge beam + stepped slate ridge cap tiles */}
      <mesh position={[0, wallHeight + roofRise + 0.14, 0]} material={mats.darkTimber} castShadow>
        <boxGeometry args={[0.24, 0.24, depth + 0.62]} />
      </mesh>
      {Array.from({ length: Math.max(6, Math.round(depth / 0.85)) }, (_, rti) => {
        const count = Math.max(6, Math.round(depth / 0.85));
        const rz = -hd - 0.15 + (rti / Math.max(1, count - 1)) * (depth + 0.3);
        return (
          <mesh
            key={`rc_${rti}`}
            position={[0, wallHeight + roofRise + 0.27 + (rti % 2) * 0.015, rz]}
            material={rti % 2 === 0 ? mats.darkMasonry : mats.slateRoof}
            castShadow
          >
            <boxGeometry args={[0.38, 0.12, 0.72]} />
          </mesh>
        );
      })}

      {/* Front facade: heavy oak plank door (or wide barn arch) + recessed glowing leaded windows */}
      {!ruined ? (
        <>
          {/* Front entrance on +Z face with stone voussoir lintel arch */}
          <group position={[0, 0, hd + 0.04]}>
            <mesh position={[0, 1.05, 0]} material={mats.darkMasonry}>
              <boxGeometry args={[1.38, 2.15, 0.18]} />
            </mesh>
            {/* 5-stone voussoir lintel over doorway */}
            {[-0.56, -0.28, 0, 0.28, 0.56].map((vx, vi) => (
              <mesh
                key={vi}
                position={[vx, 2.18 + (vi === 2 ? 0.08 : vi === 1 || vi === 3 ? 0.04 : 0), 0.06]}
                rotation={[0, 0, -vx * 0.18]}
                material={vi === 2 ? mats.masonry : mats.darkMasonry}
                castShadow
              >
                <boxGeometry args={[0.26, vi === 2 ? 0.34 : 0.26, 0.26]} />
              </mesh>
            ))}
            <mesh position={[0, 1.02, 0.06]} material={mats.timber} castShadow>
              <boxGeometry args={[1.06, 1.98, 0.1]} />
            </mesh>
            {/* Iron strap hinges */}
            <mesh position={[-0.24, 1.52, 0.12]} material={mats.iron}>
              <boxGeometry args={[0.52, 0.06, 0.03]} />
            </mesh>
            <mesh position={[-0.24, 0.62, 0.12]} material={mats.iron}>
              <boxGeometry args={[0.52, 0.06, 0.03]} />
            </mesh>

            {/* Overhanging timber porch awning & multi-layered botanical hanging herb sprigs on Katell's cottage */}
            {hasHerbalPorch && (
              <group position={[0, 2.28, 0.62]}>
                <mesh rotation={[0.28, 0, 0]} material={mats.slateRoof} castShadow>
                  <boxGeometry args={[2.35, 0.14, 1.48]} />
                </mesh>
                {[-0.95, 0.95].map((px, pi) => (
                  <mesh key={pi} position={[px, -1.16, 0.45]} material={mats.darkTimber} castShadow>
                    <boxGeometry args={[0.14, 2.22, 0.14]} />
                  </mesh>
                ))}
                {/* Hanging dried herb sprig clusters under porch eaves */}
                {[-0.64, -0.34, 0.34, 0.64].map((hx, hi) => (
                  <group key={hi} position={[hx, -0.22, 0.56]} rotation={[0.08, hi * 0.6, (hi - 1.5) * 0.07]}>
                    <mesh position={[0, -0.05, 0]} material={mats.darkTimber}>
                      <cylinderGeometry args={[0.012, 0.018, 0.12, 5]} />
                    </mesh>
                    {[
                      { rx: 0.1, rz: -0.22, ox: -0.028, oz: 0.01, sc: 1.0 },
                      { rx: -0.1, rz: 0.24, ox: 0.028, oz: -0.01, sc: 0.92 },
                      { rx: 0.22, rz: 0.02, ox: 0.0, oz: 0.024, sc: 0.85 },
                    ].map((sp, si) => (
                      <group key={si} position={[sp.ox, -0.12, sp.oz]} rotation={[sp.rx, si * 1.1, sp.rz]}>
                        <mesh position={[0, -0.11 * sp.sc, 0]} material={mats.darkTimber}>
                          <cylinderGeometry args={[0.006, 0.009, 0.2 * sp.sc, 4]} />
                        </mesh>
                        <mesh position={[0, -0.19 * sp.sc, 0]} scale={[0.9, 1.35, 0.88]} material={mats.herbBundle} castShadow>
                          <dodecahedronGeometry args={[0.055 * sp.sc, 0]} />
                        </mesh>
                      </group>
                    ))}
                  </group>
                ))}
              </group>
            )}
          </group>

          {/* Warm recessed glowing leaded mullioned windows with stone voussoir lintels */}
          {[-hw * 0.56, hw * 0.56].map((wx, wi) => (
            <group key={wi} position={[wx, wallHeight * 0.56, hd + 0.03]}>
              <mesh material={mats.darkMasonry}>
                <boxGeometry args={[0.92, 1.06, 0.16]} />
              </mesh>
              <mesh position={[0, 0.56, 0.05]} material={mats.darkMasonry} castShadow>
                <boxGeometry args={[1.08, 0.18, 0.24]} />
              </mesh>
              <mesh position={[0, 0.59, 0.08]} material={mats.masonry}>
                <boxGeometry args={[0.24, 0.24, 0.26]} />
              </mesh>
              <mesh position={[0, -0.54, 0.06]} material={mats.darkMasonry}>
                <boxGeometry args={[1.04, 0.14, 0.24]} />
              </mesh>
              <mesh position={[0, 0, 0.07]} material={mats.windowGlow}>
                <boxGeometry args={[0.66, 0.82, 0.06]} />
              </mesh>
              <mesh position={[0, 0, 0.11]} material={mats.iron}>
                <boxGeometry args={[0.045, 0.84, 0.03]} />
              </mesh>
              <mesh position={[0, 0.05, 0.11]} material={mats.iron}>
                <boxGeometry args={[0.68, 0.045, 0.03]} />
              </mesh>
            </group>
          ))}

          {/* Side glowing window */}
          <group position={[hw + 0.03, wallHeight * 0.56, 0]} rotation={[0, Math.PI / 2, 0]}>
            <mesh material={mats.darkMasonry}>
              <boxGeometry args={[0.92, 1.02, 0.16]} />
            </mesh>
            <mesh position={[0, 0.55, 0.05]} material={mats.darkMasonry} castShadow>
              <boxGeometry args={[1.06, 0.16, 0.24]} />
            </mesh>
            <mesh position={[0, 0.58, 0.08]} material={mats.masonry}>
              <boxGeometry args={[0.22, 0.22, 0.26]} />
            </mesh>
            <mesh position={[0, 0, 0.07]} material={mats.windowGlow}>
              <boxGeometry args={[0.64, 0.78, 0.06]} />
            </mesh>
            <mesh position={[0, 0, 0.11]} material={mats.iron}>
              <boxGeometry args={[0.045, 0.80, 0.03]} />
            </mesh>
            <mesh position={[0, 0.04, 0.11]} material={mats.iron}>
              <boxGeometry args={[0.66, 0.045, 0.03]} />
            </mesh>
          </group>

          {/* Rugged tapered stone chimney stack + animated curling smoke wisps */}
          <group position={[0, 0, 0]}>
            <mesh
              position={[0, wallHeight + roofRise * 0.65, -hd + 0.45]}
              material={mats.darkMasonry}
              castShadow
            >
              <boxGeometry args={[0.96, roofRise + 1.45, 0.92]} />
            </mesh>
            <mesh
              position={[0, chimneyY, -hd + 0.45]}
              material={mats.masonry}
              castShadow
            >
              <boxGeometry args={[1.14, 0.24, 1.1]} />
            </mesh>
            {[0, 1, 2].map((si) => (
              <mesh
                key={si}
                ref={(el) => {
                  smokeRefs.current[si] = el;
                }}
                position={[0, chimneyY + 1.2 + si, -hd + 0.55]}
                material={mats.smokeMat}
                renderOrder={4}
              >
                <planeGeometry args={[1.4, 1.4]} />
              </mesh>
            ))}
          </group>
        </>
      ) : (
        /* Ruined stone barn wide timber doorway opening */
        <group position={[0, 0, hd + 0.04]}>
          <mesh position={[0, 1.25, 0]} material={mats.darkTimber}>
            <boxGeometry args={[2.15, 2.35, 0.18]} />
          </mesh>
          <mesh position={[0, 2.42, 0.06]} material={mats.darkTimber} castShadow>
            <boxGeometry args={[2.55, 0.24, 0.28]} />
          </mesh>
        </group>
      )}

      {/* Attached timber lean-to log-shed & chopped oak firewood stack */}
      {hasLogShed && (
        <group position={[-hw - 0.85, 0, 0.4]}>
          <mesh position={[0, 1.88, 0]} rotation={[0, 0, 0.36]} material={mats.slateRoof} castShadow>
            <boxGeometry args={[1.85, 0.14, 3.1]} />
          </mesh>
          {[-1.3, 1.3].map((lz, li) => (
            <mesh key={li} position={[-0.78, 0.82, lz]} material={mats.darkTimber} castShadow>
              <boxGeometry args={[0.14, 1.65, 0.14]} />
            </mesh>
          ))}
          {[0, 1, 2, 3, 4].map((row) =>
            [0, 1, 2].map((col) => (
              <mesh
                key={`${row}_${col}`}
                position={[-0.22 + (col - 1) * 0.22, 0.16 + row * 0.17, (row % 2) * 0.08]}
                rotation={[Math.PI / 2, 0, 0]}
                material={row % 2 === 0 ? mats.timber : mats.darkTimber}
                castShadow
              >
                <cylinderGeometry args={[0.085, 0.095, 2.15, 6]} />
              </mesh>
            ))
          )}
        </group>
      )}
    </group>
  );
};

// ============================================================================
// 2B. BESPOKE ENTERABLE BRETON TAVERN "L'ANCRE D'YS" (at COTTAGE_WEST)
// Matches locked coordinate contract & yann-tavern.jpeg architectural craft!
// ============================================================================

function createTavernSignTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#332519';
  ctx.fillRect(0, 0, w, h);

  // Hand-painted oak plank streaks
  const rng = createRng(4011);
  for (let i = 0; i < 42; i++) {
    const y = (i / 42) * h;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(14, 10, 7, 0.36)' : 'rgba(128, 98, 66, 0.18)';
    ctx.lineWidth = 1.6 + rng() * 1.4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(w * 0.5, y + (rng() - 0.5) * 10, w, y + (rng() - 0.5) * 6);
    ctx.stroke();
  }

  // Ornate forged-iron border
  ctx.strokeStyle = '#c4964c';
  ctx.lineWidth = 8;
  ctx.strokeRect(14, 14, w - 28, h - 28);
  ctx.strokeStyle = '#14110e';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  // Painted gilded anchor emblem
  ctx.strokeStyle = '#d9ad60';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(w * 0.5, 68, 13, 0, Math.PI * 2);
  ctx.moveTo(w * 0.5, 81);
  ctx.lineTo(w * 0.5, 136);
  ctx.moveTo(w * 0.5 - 24, 98);
  ctx.lineTo(w * 0.5 + 24, 98);
  ctx.moveTo(w * 0.5 - 32, 118);
  ctx.quadraticCurveTo(w * 0.5, 152, w * 0.5 + 32, 118);
  ctx.stroke();

  // Lettering
  ctx.font = 'bold 48px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#0e0a07';
  ctx.fillText("L'ANCRE D'YS", w * 0.5 + 3, 186);
  ctx.fillStyle = '#ecd294';
  ctx.fillText("L'ANCRE D'YS", w * 0.5, 183);

  ctx.font = 'italic 22px Georgia, serif';
  ctx.fillStyle = '#bba476';
  ctx.fillText('Taverne de Ker-Ys', w * 0.5, 222);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createTavernFloorTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rng = createRng(6217);
  ctx.fillStyle = '#473322';
  ctx.fillRect(0, 0, w, h);

  const planks = 8;
  const pw = w / planks;
  const tones = ['#4e3825', '#422e1f', '#563f2a', '#3d2a1c', '#4a3523'];
  for (let p = 0; p < planks; p++) {
    const x = p * pw;
    ctx.fillStyle = tones[p % tones.length];
    ctx.fillRect(x, 0, pw, h);

    // Grain streaks
    for (let g = 0; g < 14; g++) {
      const gx = x + rng() * pw;
      ctx.strokeStyle = g % 2 === 0 ? 'rgba(22, 14, 9, 0.25)' : 'rgba(130, 96, 62, 0.14)';
      ctx.lineWidth = 1 + rng() * 1.4;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.bezierCurveTo(gx + (rng() - 0.5) * 10, h * 0.35, gx + (rng() - 0.5) * 10, h * 0.7, gx, h);
      ctx.stroke();
    }

    // Staggered horizontal plank butt joint + forged nails
    const jointY = ((p * 173 + 90) % (h - 80)) + 40;
    ctx.strokeStyle = '#18110c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, jointY);
    ctx.lineTo(x + pw, jointY);
    ctx.stroke();
    ctx.fillStyle = '#16110e';
    ctx.fillRect(x + 8, jointY - 12, 4, 4);
    ctx.fillRect(x + pw - 12, jointY - 12, 4, 4);
    ctx.fillRect(x + 8, jointY + 8, 4, 4);
    ctx.fillRect(x + pw - 12, jointY + 8, 4, 4);

    // Plank seam ink line
    ctx.strokeStyle = '#17100b';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createTavernSeaChartTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#cfb98e';
  ctx.fillRect(0, 0, w, h);

  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, 300);
  grad.addColorStop(0, 'rgba(240, 224, 188, 0.36)');
  grad.addColorStop(0.75, 'rgba(136, 102, 58, 0.22)');
  grad.addColorStop(1, 'rgba(62, 42, 22, 0.62)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#241a10';
  ctx.lineWidth = 5;
  ctx.strokeRect(12, 12, w - 24, h - 24);
  ctx.lineWidth = 1.6;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  // Finistère Crozon peninsula outline
  ctx.fillStyle = 'rgba(108, 92, 58, 0.52)';
  ctx.strokeStyle = '#1e150e';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(22, 344);
  ctx.lineTo(86, 286);
  ctx.lineTo(148, 250);
  ctx.lineTo(126, 198);
  ctx.lineTo(176, 152);
  ctx.lineTo(132, 104);
  ctx.lineTo(72, 122);
  ctx.lineTo(22, 74);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Chapel Islet + sea stacks
  ctx.beginPath();
  ctx.ellipse(278, 128, 34, 24, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Rhumb lines & compass rose
  const rx = 408;
  const ry = 264;
  ctx.strokeStyle = 'rgba(42, 30, 18, 0.28)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + Math.cos(a) * 460, ry + Math.sin(a) * 460);
    ctx.stroke();
  }
  ctx.strokeStyle = '#241a10';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(rx, ry, 42, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const len = i % 2 === 0 ? 48 : 30;
    ctx.fillStyle = i % 2 === 0 ? '#241a10' : 'rgba(84, 58, 32, 0.65)';
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + Math.cos(a - 0.16) * 10, ry + Math.sin(a - 0.16) * 10);
    ctx.lineTo(rx + Math.cos(a) * len, ry + Math.sin(a) * len);
    ctx.lineTo(rx + Math.cos(a + 0.16) * 10, ry + Math.sin(a + 0.16) * 10);
    ctx.closePath();
    ctx.fill();
  }

  // Crimson dashed voyage route to drowned Ys
  ctx.strokeStyle = '#7e2118';
  ctx.lineWidth = 4;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(156, 224);
  ctx.quadraticCurveTo(260, 198, 336, 76);
  ctx.stroke();
  ctx.setLineDash([]);

  // Ys red X mark
  ctx.beginPath();
  ctx.moveTo(324, 62);
  ctx.lineTo(348, 86);
  ctx.moveTo(348, 62);
  ctx.lineTo(324, 86);
  ctx.stroke();

  ctx.font = 'bold 20px Georgia, serif';
  ctx.fillStyle = '#241a10';
  ctx.fillText('CROZON', 42, 222);
  ctx.fillStyle = '#6c1f16';
  ctx.fillText('YS ?', 356, 82);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createFishingNetTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, s, s);
  ctx.strokeStyle = '#5c4e3b';
  ctx.lineWidth = 4.2;
  const step = 28;
  for (let i = -s; i < s * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + s, s);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i + s, 0);
    ctx.lineTo(i, s);
    ctx.stroke();
  }

  // Dark ink knots at intersections
  ctx.fillStyle = '#241d15';
  for (let x = 0; x <= s; x += step) {
    for (let y = 0; y <= s; y += step) {
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.needsUpdate = true;
  return tex;
}

function createTavernBountyBoardTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Weathered dark oak backing board with grain planks
  ctx.fillStyle = '#332418';
  ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 64) {
    ctx.fillStyle = y % 128 === 0 ? 'rgba(68, 48, 32, 0.45)' : 'rgba(22, 14, 9, 0.35)';
    ctx.fillRect(0, y, w, 62);
    ctx.strokeStyle = 'rgba(10, 7, 5, 0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, y + 63);
    ctx.lineTo(w, y + 63);
    ctx.stroke();
  }
  for (let i = 0; i < 90; i++) {
    const gy = (i * 17) % h;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(20, 13, 8, 0.25)' : 'rgba(110, 82, 54, 0.12)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy + ((i % 5) - 2) * 3);
    ctx.stroke();
  }

  // Carved header band
  ctx.fillStyle = '#1f150e';
  ctx.fillRect(96, 12, 320, 38);
  ctx.strokeStyle = '#9c7d42';
  ctx.lineWidth = 2;
  ctx.strokeRect(98, 14, 316, 34);
  ctx.fillStyle = '#e5cfa0';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('TABLEAU DES AVIS', w * 0.5, 38);

  // 4 pinned aged-vellum bounty notices with wax seals
  const notices = [
    { x: 26, y: 68, pw: 214, ph: 138, rot: -0.035, seal: '#8e232a', title: 'PEN-HIR', sub: 'Tas de Pois' },
    { x: 270, y: 70, pw: 214, ph: 138, rot: 0.03, seal: '#266858', title: 'YOUDIG', sub: 'Yeun Elez' },
    { x: 30, y: 224, pw: 214, ph: 138, rot: 0.024, seal: '#9a732a', title: "ROC'H RUZ", sub: "Monts d'Arree" },
    { x: 272, y: 222, pw: 214, ph: 138, rot: -0.028, seal: '#a82b34', title: 'BRASPARTS', sub: 'Le Sanctuaire' },
  ];

  for (const n of notices) {
    ctx.save();
    ctx.translate(n.x + n.pw * 0.5, n.y + n.ph * 0.5);
    ctx.rotate(n.rot);
    // Drop shadow
    ctx.fillStyle = 'rgba(8, 5, 3, 0.55)';
    ctx.fillRect(-n.pw * 0.5 + 5, -n.ph * 0.5 + 6, n.pw, n.ph);
    // Aged vellum parchment
    ctx.fillStyle = '#cbb78d';
    ctx.fillRect(-n.pw * 0.5, -n.ph * 0.5, n.pw, n.ph);
    ctx.strokeStyle = '#5c4629';
    ctx.lineWidth = 2.4;
    ctx.strokeRect(-n.pw * 0.5 + 2, -n.ph * 0.5 + 2, n.pw - 4, n.ph - 4);
    // Parchment grime tint corners
    ctx.fillStyle = 'rgba(92, 68, 40, 0.22)';
    ctx.fillRect(-n.pw * 0.5, n.ph * 0.5 - 24, n.pw, 24);
    // Iron pin nail at top
    ctx.fillStyle = '#1b1d20';
    ctx.beginPath();
    ctx.arc(0, -n.ph * 0.5 + 11, 5, 0, Math.PI * 2);
    ctx.fill();
    // Title & inked text lines
    ctx.fillStyle = '#241910';
    ctx.font = 'bold 18px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(n.title, 0, -28);
    ctx.font = 'italic 13px Georgia, serif';
    ctx.fillStyle = '#473423';
    ctx.fillText(n.sub, 0, -10);
    ctx.strokeStyle = 'rgba(38, 26, 16, 0.55)';
    ctx.lineWidth = 1.6;
    for (let li = 0; li < 4; li++) {
      const ly = 8 + li * 11;
      ctx.beginPath();
      ctx.moveTo(-n.pw * 0.36, ly);
      ctx.lineTo(n.pw * (li === 3 ? 0.14 : 0.36), ly);
      ctx.stroke();
    }
    // Crimson/gold wax seal at bottom-right
    ctx.fillStyle = n.seal;
    ctx.beginPath();
    ctx.arc(n.pw * 0.31, n.ph * 0.32, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d8b468';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(n.pw * 0.31, n.ph * 0.32, 8.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

interface BretonTavernProps {
  smokePhase: number;
  mats: BretonCottageProps['mats'];
}

const BretonTavern: React.FC<BretonTavernProps> = ({ smokePhase, mats }) => {
  const smokeRefs = useRef<Array<THREE.Mesh | null>>([]);
  const hearthLightRef = useRef<THREE.PointLight>(null);
  const candleLightRef = useRef<THREE.PointLight>(null);
  const porchLightRef = useRef<THREE.PointLight>(null);
  const flameRefs = useRef<Array<THREE.Mesh | null>>([]);

  const {
    gableGeom,
    roofMossGeom,
    barrelGeom,
    jugGeom,
    signTex,
    floorTex,
    chartTex,
    netTex,
    doorSpillTex,
    warmWinTex,
    stormWinTex,
    bountyBoardTex,
    localMats,
  } = useMemo(() => {
    const hw = COTTAGE_WEST.width * 0.5; // 3.2
    const hd = COTTAGE_WEST.depth * 0.5; // 4.1
    const roofRise = 2.85;

    const gShape = new THREE.Shape();
    gShape.moveTo(-hw, 0);
    gShape.lineTo(hw, 0);
    gShape.lineTo(0, roofRise);
    gShape.closePath();
    const gGeom = new THREE.ExtrudeGeometry(gShape, { depth: 0.42, bevelEnabled: false });
    gGeom.translate(0, 0, -0.21);
    normalizeGableUvs(gGeom, COTTAGE_WEST.width, COTTAGE_WEST.wallHeight);

    const mGeom = buildMossBlanketGeometry(hw * 1.05, hd * 1.48, 0.14, 0.16, 44.7);

    const bPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.28, 0),
      new THREE.Vector2(0.35, 0.24),
      new THREE.Vector2(0.37, 0.46),
      new THREE.Vector2(0.35, 0.68),
      new THREE.Vector2(0.28, 0.88),
      new THREE.Vector2(0, 0.88),
    ];
    const bGeom = new THREE.LatheGeometry(bPts, 12);
    bGeom.computeVertexNormals();

    const jPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.065, 0),
      new THREE.Vector2(0.105, 0.08),
      new THREE.Vector2(0.095, 0.18),
      new THREE.Vector2(0.048, 0.25),
      new THREE.Vector2(0.06, 0.3),
      new THREE.Vector2(0.036, 0.3),
    ];
    const jGeom = new THREE.LatheGeometry(jPts, 10);
    jGeom.computeVertexNormals();

    const sTex = createTavernSignTexture();
    const fTex = createTavernFloorTexture();
    const cTex = createTavernSeaChartTexture();
    const nTex = createFishingNetTexture();
    const spTex = createDoorSpillTexture();
    const wWinTex = createLeadedWindowTexture(true);
    const stWinTex = createLeadedWindowTexture(false);
    const bbTex = createTavernBountyBoardTexture();
    const grad = createToonGradientTexture();

    return {
      gableGeom: gGeom,
      roofMossGeom: mGeom,
      barrelGeom: bGeom,
      jugGeom: jGeom,
      signTex: sTex,
      floorTex: fTex,
      chartTex: cTex,
      netTex: nTex,
      doorSpillTex: spTex,
      warmWinTex: wWinTex,
      stormWinTex: stWinTex,
      bountyBoardTex: bbTex,
      localMats: {
        detailStone: createBdToonMaterial('#737a78', {
          textureKind: 'granite',
          textureRepeat: 1,
          rimColor: '#96a09e',
          rimStrength: 0.12,
        }),
        darkDetailStone: createBdToonMaterial('#505658', {
          textureKind: 'granite',
          textureRepeat: 1,
        }),
        hearthMasonry: createBdToonMaterial('#777c78', {
          textureKind: 'masonry',
          textureRepeat: [1, 1],
        }),
        oakFloor: new THREE.MeshToonMaterial({
          color: '#c2ad91',
          map: fTex ?? undefined,
          gradientMap: grad,
          fog: true,
        }),
        ceilingWood: createBdToonMaterial('#2a1f16', {
          textureKind: 'wood',
          textureRepeat: [4, 3],
        }),
        warmOak: createBdToonMaterial('#634932', {
          textureKind: 'wood',
          textureRepeat: [2, 1],
        }),
        warmWindow: new THREE.MeshStandardMaterial({
          color: '#f2ba66',
          map: wWinTex ?? undefined,
          emissive: '#d8892c',
          emissiveMap: wWinTex ?? undefined,
          emissiveIntensity: 1.05,
          roughness: 0.52,
          metalness: 0.1,
        }),
        stormGlass: new THREE.MeshStandardMaterial({
          color: '#6b8594',
          map: stWinTex ?? undefined,
          emissive: '#344c5c',
          emissiveMap: stWinTex ?? undefined,
          emissiveIntensity: 0.58,
          roughness: 0.45,
          metalness: 0.15,
        }),
        fireFlame: createBdToonMaterial('#ffbd4c', {
          emissive: '#f28b22',
          emissiveIntensity: 3.1,
        }),
        fireEmber: createBdToonMaterial('#d94e16', {
          emissive: '#e85818',
          emissiveIntensity: 2.35,
        }),
        candleWax: createBdToonMaterial('#d8caa8'),
        pewter: createBdToonMaterial('#7c8486', {
          rimColor: '#a6b0b2',
          rimStrength: 0.2,
        }),
        clay: createBdToonMaterial('#6e4934', { hatch: true }),
        bottle: createBdToonMaterial('#2d4234', { rimColor: '#6b8e72', rimStrength: 0.22 }),
        garlic: createBdToonMaterial('#b9ac8c', { hatch: true }),
        driedFish: createBdToonMaterial('#7c827f', { hatch: true }),
        signMat: new THREE.MeshToonMaterial({
          color: '#efe2c6',
          map: sTex ?? undefined,
          gradientMap: grad,
          side: THREE.DoubleSide,
        }),
        chartMat: new THREE.MeshToonMaterial({
          color: '#cbb992',
          map: cTex ?? undefined,
          gradientMap: grad,
          side: THREE.DoubleSide,
        }),
        bountyBoardMat: new THREE.MeshToonMaterial({
          color: '#efe4cd',
          map: bbTex ?? undefined,
          gradientMap: grad,
          fog: true,
        }),
        netMat: new THREE.MeshBasicMaterial({
          map: nTex ?? undefined,
          color: '#8f7b5d',
          transparent: true,
          alphaTest: 0.22,
          side: THREE.DoubleSide,
        }),
        doorSpill: new THREE.MeshBasicMaterial({
          color: '#ffffff',
          map: spTex ?? undefined,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        }),
        hearthBox: new THREE.MeshBasicMaterial({ color: '#14100d' }),
      },
    };
  }, []);

  useEffect(() => {
    return () => {
      gableGeom.dispose();
      roofMossGeom.dispose();
      barrelGeom.dispose();
      jugGeom.dispose();
      signTex?.dispose();
      floorTex?.dispose();
      chartTex?.dispose();
      netTex?.dispose();
      doorSpillTex?.dispose();
      warmWinTex?.dispose();
      stormWinTex?.dispose();
      bountyBoardTex?.dispose();
      Object.values(localMats).forEach((m) => m.dispose());
    };
  }, [gableGeom, roofMossGeom, barrelGeom, jugGeom, signTex, floorTex, chartTex, netTex, doorSpillTex, warmWinTex, stormWinTex, bountyBoardTex, localMats]);

  const width = COTTAGE_WEST.width; // 6.4
  const depth = COTTAGE_WEST.depth; // 8.2
  const wallH = COTTAGE_WEST.wallHeight; // 3.35
  const hw = width * 0.5; // 3.2
  const hd = depth * 0.5; // 4.1
  const roofRise = 2.85;
  const slopeLen = Math.hypot(hw + 0.42, roofRise + 0.2);
  const roofAngle = Math.atan2(roofRise, hw);
  const chimneyY = wallH + roofRise + 1.05;

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (hearthLightRef.current) {
      hearthLightRef.current.intensity =
        15.0 + Math.sin(t * 7.6) * 1.45 + Math.cos(t * 14.1) * 0.72;
    }
    if (candleLightRef.current) {
      candleLightRef.current.intensity =
        3.0 + Math.sin(t * 9.3 + 0.8) * 0.25 + Math.cos(t * 15.7) * 0.12;
    }
    if (porchLightRef.current) {
      porchLightRef.current.intensity = 6.2 + Math.sin(t * 5.8 + 1.9) * 0.55;
    }
    for (let i = 0; i < 3; i++) {
      const fl = flameRefs.current[i];
      if (fl) {
        const f = 0.84 + Math.sin(t * (9.2 + i * 2.3) + i * 1.7) * 0.24;
        fl.scale.set(0.9 + i * 0.08, f * (1.0 + i * 0.15), 0.9 + i * 0.08);
        fl.rotation.y = t * (1.9 + i * 0.65);
      }
      const sm = smokeRefs.current[i];
      if (sm) {
        const cycle = (t * 0.22 + smokePhase + i * 0.333) % 1.0;
        sm.position.set(
          cycle * 1.55 + Math.sin(t * 1.3 + i * 2.0) * 0.18,
          chimneyY + 0.95 + cycle * 3.1,
          -3.45 + cycle * 0.5
        );
        const sc = 0.9 + cycle * 1.9;
        sm.scale.set(sc * 1.15, sc * 1.05, 1);
      }
    }
  });

  // Reusable dual-sided window (warm amber outside, rainy storm glass inside!)
  const renderLeadedWindow = (
    key: string,
    pos: [number, number, number],
    rotY: number,
    outSign: 1 | -1 = 1
  ) => (
    <group key={key} position={pos} rotation={[0, rotY, 0]}>
      {/* Carved granite stone surround & sill */}
      <mesh material={localMats.darkDetailStone}>
        <boxGeometry args={[1.08, 1.24, 0.48]} />
      </mesh>
      <mesh position={[0, -0.62, outSign * 0.08]} material={localMats.darkDetailStone} castShadow>
        <boxGeometry args={[1.22, 0.14, 0.58]} />
      </mesh>
      {/* Carved granite lintel & keystone */}
      <mesh position={[0, 0.66, outSign * 0.04]} material={localMats.darkDetailStone} castShadow>
        <boxGeometry args={[1.22, 0.18, 0.54]} />
      </mesh>
      <mesh position={[0, 0.69, outSign * 0.08]} material={localMats.detailStone}>
        <boxGeometry args={[0.24, 0.26, 0.56]} />
      </mesh>
      {/* Exterior warm honey-amber leaded diamond-pane glass */}
      <mesh position={[0, 0, outSign * 0.23]} material={localMats.warmWindow}>
        <boxGeometry args={[0.8, 0.98, 0.04]} />
      </mesh>
      {/* Interior rainy blue-grey leaded storm glass (yann-tavern.jpeg contrast!) */}
      <mesh position={[0, 0, -outSign * 0.23]} material={localMats.stormGlass}>
        <boxGeometry args={[0.8, 0.98, 0.04]} />
      </mesh>
    </group>
  );

  // Reusable iron-hooped oak cider barrel
  const renderBarrel = (key: string, pos: [number, number, number], scale = 1.0) => (
    <group key={key} position={pos} scale={[scale, scale, scale]}>
      <mesh geometry={barrelGeom} material={mats.timber} castShadow receiveShadow />
      {[0.14, 0.44, 0.74].map((hy, hi) => (
        <mesh key={hi} position={[0, hy, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.iron}>
          <torusGeometry args={[hy === 0.44 ? 0.37 : 0.33, 0.018, 5, 14]} />
        </mesh>
      ))}
    </group>
  );

  return (
    <group position={[COTTAGE_WEST.x, 9.20, COTTAGE_WEST.z]} rotation={[0, COTTAGE_WEST.rotationY, 0]}>
      {/* Deep granite foundation plinth & water-table course (top at y = 0.00, strictly BELOW oak floor top +0.02!) */}
      <mesh position={[0, -0.68, 0]} material={mats.darkMasonry} receiveShadow>
        <boxGeometry args={[width + 0.56, 1.32, depth + 0.56]} />
      </mesh>
      <mesh position={[0, -0.09, 0]} material={localMats.darkDetailStone} castShadow receiveShadow>
        <boxGeometry args={[width + 0.24, 0.18, depth + 0.24]} />
      </mesh>

      {/* Interior weathered planked oak floor (top at local y = 0.02 -> world y = 9.22m!) */}
      <mesh position={[0, -0.06, 0]} material={localMats.oakFloor} receiveShadow>
        <boxGeometry args={[6.12, 0.16, 7.92]} />
      </mesh>
      {/* Flat threshold stone step leading through open doorway */}
      <mesh position={[0, -0.04, 4.32]} material={localMats.darkDetailStone} receiveShadow>
        <boxGeometry args={[2.18, 0.11, 1.05]} />
      </mesh>
      {/* Feathered warm amber doorway light-spill glow outside the open oak doorway */}
      <mesh position={[0, 0.028, 5.22]} rotation={[-Math.PI / 2, 0, 0]} material={localMats.doorSpill}>
        <planeGeometry args={[2.6, 3.0]} />
      </mesh>

      {/* 5 HOLLOW PERIMETER MASONRY WALLS (matching worldColliders.ts 1:1!) */}
      {/* Left (-X) South wall */}
      <mesh position={[-2.99, wallH * 0.5, 0]} material={mats.masonry} castShadow receiveShadow>
        <boxGeometry args={[0.42, wallH, 8.2]} />
      </mesh>
      {/* Right (+X) North wall */}
      <mesh position={[2.99, wallH * 0.5, 0]} material={mats.masonry} castShadow receiveShadow>
        <boxGeometry args={[0.42, wallH, 8.2]} />
      </mesh>
      {/* Back (-Z) West wall */}
      <mesh position={[0, wallH * 0.5, -3.89]} material={mats.masonry} castShadow receiveShadow>
        <boxGeometry args={[6.4, wallH, 0.42]} />
      </mesh>
      {/* Front (+Z) East wall split cleanly around open 1.70m x 2.38m doorway (lx ∈ [-0.85, +0.85]) */}
      <mesh position={[-2.025, wallH * 0.5, 3.89]} material={mats.masonry} castShadow receiveShadow>
        <boxGeometry args={[2.35, wallH, 0.42]} />
      </mesh>
      <mesh position={[2.025, wallH * 0.5, 3.89]} material={mats.masonry} castShadow receiveShadow>
        <boxGeometry args={[2.35, wallH, 0.42]} />
      </mesh>
      {/* Doorway header wall above y = 2.38 */}
      <mesh position={[0, 2.865, 3.89]} material={mats.masonry} castShadow receiveShadow>
        <boxGeometry args={[1.7, 0.97, 0.42]} />
      </mesh>

      {/* Front & back triangular stone gables + timber bargeboards */}
      <mesh position={[0, wallH, hd - 0.21]} geometry={gableGeom} material={mats.masonry} castShadow />
      <mesh position={[0, wallH, -hd + 0.21]} geometry={gableGeom} material={mats.masonry} castShadow />
      {[hd + 0.04, -hd - 0.04].map((gz, gi) => (
        <group key={`tv_gb_${gi}`} position={[0, wallH, gz]}>
          <mesh position={[-hw * 0.5 - 0.1, roofRise * 0.5 + 0.08, 0]} rotation={[0, 0, roofAngle]} material={mats.darkTimber} castShadow>
            <boxGeometry args={[slopeLen + 0.1, 0.18, 0.18]} />
          </mesh>
          <mesh position={[hw * 0.5 + 0.1, roofRise * 0.5 + 0.08, 0]} rotation={[0, 0, -roofAngle]} material={mats.darkTimber} castShadow>
            <boxGeometry args={[slopeLen + 0.1, 0.18, 0.18]} />
          </mesh>
        </group>
      ))}

      {/* Staggered alternating corner quoins */}
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => (
          <group key={`tq_${sx}_${sz}`} position={[sx * hw, 0, sz * hd]}>
            {[0, 1, 2, 3, 4, 5, 6].map((qi) => {
              const isWideX = qi % 2 === 0;
              return (
                <mesh
                  key={qi}
                  position={[
                    sx * (isWideX ? -0.14 : -0.02),
                    0.46 + qi * 0.44,
                    sz * (isWideX ? -0.02 : -0.14),
                  ]}
                  material={qi % 2 === 0 ? mats.darkMasonry : mats.masonry}
                  castShadow
                >
                  <boxGeometry args={[isWideX ? 0.48 : 0.30, 0.38, isWideX ? 0.30 : 0.48]} />
                </mesh>
              );
            })}
          </group>
        ))
      )}

      {/* Tapered exterior granite buttresses along side walls */}
      {[-2.4, 0.2, 2.6].map((bz, bi) =>
        [-1, 1].map((side) => (
          <group key={`tbut_${bi}_${side}`} position={[side * 3.36, 0, bz]}>
            <mesh
              position={[side * 0.06, 0.85, 0]}
              rotation={[0, 0, side * 0.08]}
              material={mats.darkMasonry}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[0.56, 1.72, 0.58]} />
            </mesh>
            <mesh
              position={[side * 0.12, 1.72, 0]}
              rotation={[0, 0, -side * 0.42]}
              material={mats.masonry}
              castShadow
            >
              <boxGeometry args={[0.5, 0.13, 0.64]} />
            </mesh>
            <mesh
              position={[-side * 0.04, 2.25, 0]}
              rotation={[0, 0, side * 0.04]}
              material={mats.masonry}
              castShadow
            >
              <boxGeometry args={[0.38, 1.0, 0.46]} />
            </mesh>
          </group>
        ))
      )}

      {/* Open 1.70m x 2.38m Entrance Archway + radial granite voussoirs + keystone + swung-back oak plank door */}
      <group position={[0, 0, 3.89]}>
        {/* Carved granite jamb blocks */}
        {[-0.96, 0.96].map((jx, ji) => (
          <mesh key={ji} position={[jx, 1.18, 0.02]} material={localMats.darkDetailStone} castShadow>
            <boxGeometry args={[0.28, 2.36, 0.46]} />
          </mesh>
        ))}
        {/* 7-stone radial granite voussoir arch + proud keystone (strictly on exterior face) */}
        <group position={[0, 1.98, 0.19]}>
          {[0, 1, 2, 3, 4, 5, 6].map((vi) => {
            const ang = 0.36 + (vi / 6) * (Math.PI - 0.72);
            const isKey = vi === 3;
            const radH = isKey ? 0.34 : 0.24;
            const centerR = 0.86 + radH * 0.45;
            return (
              <mesh
                key={vi}
                position={[Math.cos(ang) * centerR, Math.sin(ang) * centerR * 0.58, isKey ? 0.03 : 0]}
                rotation={[0, 0, (ang - Math.PI * 0.5) * 0.7]}
                material={isKey ? localMats.detailStone : vi % 2 === 0 ? localMats.darkDetailStone : localMats.detailStone}
                castShadow
              >
                <boxGeometry args={[isKey ? 0.32 : 0.28, radH, isKey ? 0.24 : 0.18]} />
              </mesh>
            );
          })}
        </group>

        {/* Open swung-back heavy oak plank door with forged iron strap hinges */}
        <group position={[0.84, 0, 0.14]} rotation={[0, -1.85, 0]}>
          <mesh position={[-0.5, 1.16, 0]} material={mats.timber} castShadow receiveShadow>
            <boxGeometry args={[1.0, 2.28, 0.09]} />
          </mesh>
          <mesh position={[-0.5, 1.72, 0.055]} material={mats.iron}>
            <boxGeometry args={[0.86, 0.075, 0.025]} />
          </mesh>
          <mesh position={[-0.5, 0.62, 0.055]} material={mats.iron}>
            <boxGeometry args={[0.86, 0.075, 0.025]} />
          </mesh>
          <mesh position={[-0.86, 1.12, 0.075]} material={mats.iron}>
            <torusGeometry args={[0.065, 0.015, 5, 10]} />
          </mesh>
        </group>
      </group>

      {/* Overhanging Timber Doorway Porch, Hanging "L'ANCRE D'YS" Sign & Amber Lantern */}
      <group position={[0, 0, 4.65]}>
        {[-1.28, 1.28].map((px, pi) => (
          <group key={pi} position={[px, 0, 0.42]}>
            <mesh position={[0, 0.16, 0]} material={mats.darkMasonry} castShadow>
              <boxGeometry args={[0.32, 0.36, 0.32]} />
            </mesh>
            <mesh position={[0, 1.38, 0]} material={mats.darkTimber} castShadow>
              <boxGeometry args={[0.16, 2.38, 0.16]} />
            </mesh>
          </group>
        ))}
        {/* Porch eave crossbeam & pitched slate canopy */}
        <mesh position={[0, 2.52, 0.42]} material={mats.darkTimber} castShadow>
          <boxGeometry args={[2.95, 0.16, 0.18]} />
        </mesh>
        <mesh position={[0, 2.74, -0.05]} rotation={[0.32, 0, 0]} material={mats.slateRoof} castShadow>
          <boxGeometry args={[3.15, 0.16, 1.62]} />
        </mesh>
        {/* Wrought-iron bracket & hanging tavern sign ("L'ANCRE D'YS") facing East toward Hamlet green */}
        <group position={[-1.42, 2.15, 0.56]}>
          <mesh position={[-0.36, 0.24, 0]} material={mats.iron}>
            <boxGeometry args={[0.88, 0.05, 0.05]} />
          </mesh>
          <mesh position={[-0.58, 0.12, 0]} material={mats.iron}>
            <cylinderGeometry args={[0.012, 0.012, 0.22, 5]} />
          </mesh>
          <mesh position={[-0.22, 0.12, 0]} material={mats.iron}>
            <cylinderGeometry args={[0.012, 0.012, 0.22, 5]} />
          </mesh>
          <mesh position={[-0.4, -0.18, 0]} rotation={[0, Math.PI * 0.5, 0]} material={localMats.signMat} castShadow>
            <boxGeometry args={[0.055, 0.56, 1.1]} />
          </mesh>
        </group>
        {/* Hanging amber doorway lantern */}
        <group position={[0.92, 2.18, 0.36]}>
          <mesh position={[0, 0.22, 0]} material={mats.iron}>
            <cylinderGeometry args={[0.012, 0.012, 0.24, 5]} />
          </mesh>
          <mesh position={[0, 0.06, 0]} material={mats.iron}>
            <coneGeometry args={[0.16, 0.13, 6]} />
          </mesh>
          <mesh position={[0, -0.09, 0]} material={mats.windowGlow}>
            <cylinderGeometry args={[0.1, 0.085, 0.22, 6]} />
          </mesh>
          <mesh position={[0, -0.22, 0]} material={mats.iron}>
            <cylinderGeometry args={[0.115, 0.095, 0.05, 6]} />
          </mesh>
          <pointLight
            ref={porchLightRef}
            position={[0, -0.06, 0.2]}
            color="#f2a846"
            intensity={6.2}
            distance={11}
            decay={1.7}
          />
        </group>
      </group>

      {/* Recessed dual-sided diamond-pane leaded mullioned windows */}
      {renderLeadedWindow('win_fl', [-2.05, 1.72, 3.89], 0, 1)}
      {renderLeadedWindow('win_fr', [2.05, 1.72, 3.89], 0, 1)}
      {renderLeadedWindow('win_n1', [2.99, 1.72, -1.2], Math.PI * 0.5, 1)}
      {renderLeadedWindow('win_s1', [-2.99, 1.72, 0.6], -Math.PI * 0.5, 1)}

      {/* Pitched dark weathered Breton slate roof + dark planked interior ceiling underside */}
      {[-1, 1].map((side) => (
        <group
          key={`roof_${side}`}
          position={[side * (hw * 0.5 + 0.08), wallH + roofRise * 0.5 + 0.06, 0]}
          rotation={[0, 0, -side * roofAngle]}
        >
          <mesh material={mats.slateRoof} castShadow receiveShadow>
            <boxGeometry args={[slopeLen, 0.2, depth + 0.68]} />
          </mesh>
          {/* Interior dark oak planked ceiling underside (no missing backfaces looking up!) */}
          <mesh position={[0, -0.14, 0]} material={localMats.ceilingWood}>
            <boxGeometry args={[slopeLen - 0.12, 0.09, depth - 0.18]} />
          </mesh>
          {side === -1 && (
            <mesh position={[0, 0.14, 0]} geometry={roofMossGeom} material={mats.moss} receiveShadow />
          )}
        </group>
      ))}
      {/* Heavy oak ridge beam + stepped ridge cap tiles */}
      <mesh position={[0, wallH + roofRise + 0.16, 0]} material={mats.darkTimber} castShadow>
        <boxGeometry args={[0.26, 0.26, depth + 0.72]} />
      </mesh>
      {Array.from({ length: 10 }, (_, rti) => {
        const rz = -hd - 0.15 + (rti / 9) * (depth + 0.3);
        return (
          <mesh
            key={`trc_${rti}`}
            position={[0, wallH + roofRise + 0.30 + (rti % 2) * 0.015, rz]}
            material={rti % 2 === 0 ? mats.darkMasonry : mats.slateRoof}
            castShadow
          >
            <boxGeometry args={[0.42, 0.12, 0.78]} />
          </mesh>
        );
      })}

      {/* Heavy oak ceiling tie-beams (y = 3.18 -> >=3.09m clear underside!) & wall pilasters */}
      {[-2.0, 0.2, 2.2].map((tz, ti) => (
        <group key={`tbm_${ti}`} position={[0, 3.18, tz]}>
          <mesh material={mats.darkTimber} castShadow>
            <boxGeometry args={[5.62, 0.18, 0.2]} />
          </mesh>
          {/* King-post & diagonal rafters reaching up to roof peak */}
          <mesh position={[0, 1.38, 0]} material={mats.darkTimber}>
            <boxGeometry args={[0.16, 2.68, 0.16]} />
          </mesh>
          {[-1, 1].map((side) => (
            <group key={side}>
              {/* Pilaster tucked tightly against masonry wall so camera sightlines stay open */}
              <mesh position={[side * 2.66, -1.62, 0]} material={mats.darkTimber}>
                <boxGeometry args={[0.18, 3.16, 0.2]} />
              </mesh>
              <mesh position={[side * 2.24, -0.34, 0]} rotation={[0, 0, side * 0.78]} material={mats.darkTimber}>
                <boxGeometry args={[0.84, 0.13, 0.14]} />
              </mesh>
            </group>
          ))}
        </group>
      ))}
      {/* Longitudinal ceiling purlins */}
      {[-1.4, 1.4].map((px, pi) => (
        <mesh key={`pur_${pi}`} position={[px, 4.35, 0]} material={mats.darkTimber}>
          <boxGeometry args={[0.16, 0.16, depth - 0.35]} />
        </mesh>
      ))}

      {/* EXTERIOR: Tapered stone chimney stack + smoke wisps */}
      <group position={[0, 0, 0]}>
        <mesh position={[0, wallH + roofRise * 0.65, -3.45]} material={mats.darkMasonry} castShadow>
          <boxGeometry args={[1.18, roofRise + 1.85, 1.05]} />
        </mesh>
        <mesh position={[0, chimneyY, -3.45]} material={mats.masonry} castShadow>
          <boxGeometry args={[1.38, 0.28, 1.24]} />
        </mesh>
        {[0, 1, 2].map((si) => (
          <mesh
            key={si}
            ref={(el) => {
              smokeRefs.current[si] = el;
            }}
            position={[0, chimneyY + 1.2 + si, -3.45]}
            material={mats.smokeMat}
            renderOrder={4}
          >
            <planeGeometry args={[1.55, 1.55]} />
          </mesh>
        ))}
      </group>

      {/* EXTERIOR: Attached oak firewood log-shed on South wall (lx = -3.9) */}
      <group position={[-3.95, 0, 0.3]}>
        <mesh position={[0, 1.92, 0]} rotation={[0, 0, 0.36]} material={mats.slateRoof} castShadow>
          <boxGeometry args={[1.88, 0.14, 3.2]} />
        </mesh>
        {[-1.35, 1.35].map((lz, li) => (
          <mesh key={li} position={[-0.78, 0.85, lz]} material={mats.darkTimber} castShadow>
            <boxGeometry args={[0.14, 1.7, 0.14]} />
          </mesh>
        ))}
        {[0, 1, 2, 3, 4].map((row) =>
          [0, 1, 2].map((col) => (
            <mesh
              key={`${row}_${col}`}
              position={[-0.22 + (col - 1) * 0.22, 0.16 + row * 0.17, (row % 2) * 0.08]}
              rotation={[Math.PI / 2, 0, 0]}
              material={row % 2 === 0 ? mats.timber : mats.darkTimber}
              castShadow
            >
              <cylinderGeometry args={[0.085, 0.095, 2.2, 6]} />
            </mesh>
          ))
        )}
      </group>

      {/* INTERIOR 1: ROARING STONE HEARTH FIREPLACE at local (0, 0, -3.35) */}
      <group position={[0, 0, -3.35]}>
        {/* Hearth slab & deep firebox */}
        <mesh position={[0, 0.06, 0.12]} material={localMats.darkDetailStone} receiveShadow>
          <boxGeometry args={[2.32, 0.12, 1.02]} />
        </mesh>
        <mesh position={[0, 0.88, -0.26]} material={localMats.hearthBox}>
          <boxGeometry args={[1.52, 1.56, 0.12]} />
        </mesh>
        {/* Left & right thick granite fireplace cheeks */}
        {[-0.96, 0.96].map((fx, fi) => (
          <mesh key={fi} position={[fx, 0.94, 0.02]} material={localMats.hearthMasonry} castShadow receiveShadow>
            <boxGeometry args={[0.42, 1.88, 0.92]} />
          </mesh>
        ))}
        {/* Heavy oak mantel beam */}
        <mesh position={[0, 1.92, 0.12]} material={mats.darkTimber} castShadow>
          <boxGeometry args={[2.46, 0.22, 0.72]} />
        </mesh>
        {/* Tapered stepped stone chimney hood rising cleanly to roof */}
        <mesh position={[0, 2.48, -0.02]} material={localMats.hearthMasonry} castShadow>
          <boxGeometry args={[2.1, 0.96, 0.78]} />
        </mesh>
        <mesh position={[0, 3.45, -0.08]} material={localMats.hearthMasonry} castShadow>
          <boxGeometry args={[1.56, 1.15, 0.68]} />
        </mesh>
        <mesh position={[0, 4.55, -0.12]} material={localMats.darkDetailStone}>
          <boxGeometry args={[1.22, 1.25, 0.62]} />
        </mesh>
        {/* Clay jugs & pewter plates on mantel beam (yann-tavern.jpeg!) */}
        <mesh position={[-0.82, 2.03, 0.18]} geometry={jugGeom} material={localMats.clay} castShadow />
        <mesh position={[-0.56, 2.03, 0.14]} scale={[0.85, 0.8, 0.85]} geometry={jugGeom} material={localMats.pewter} />
        <mesh position={[0.02, 2.28, -0.06]} rotation={[0.14, 0, 0]} material={localMats.pewter}>
          <cylinderGeometry args={[0.26, 0.26, 0.035, 16]} />
        </mesh>
        <mesh position={[0.64, 2.03, 0.16]} scale={[1.08, 1.12, 1.08]} geometry={jugGeom} material={localMats.clay} castShadow />
        <mesh position={[0.88, 2.03, 0.2]} scale={[0.78, 0.72, 0.78]} geometry={jugGeom} material={localMats.bottle} />

        {/* Crossed charred oak logs & glowing ember bed */}
        <mesh position={[0, 0.16, 0.06]} material={localMats.fireEmber}>
          <cylinderGeometry args={[0.56, 0.62, 0.12, 10]} />
        </mesh>
        {[0.25, 1.35, 2.4].map((ang, li) => (
          <mesh
            key={li}
            position={[Math.cos(ang) * 0.12, 0.26, 0.06 + Math.sin(ang) * 0.08]}
            rotation={[0.24, ang, Math.PI / 2 - 0.24]}
            material={mats.darkTimber}
            castShadow
          >
            <cylinderGeometry args={[0.08, 0.095, 0.92, 6]} />
          </mesh>
        ))}
        {/* Animated layered flame cones (zero floating octahedron sparks!) */}
        {[
          [0, 0.54, 0.06, 0.26, 0.72],
          [-0.18, 0.48, 0.12, 0.18, 0.56],
          [0.18, 0.46, 0.0, 0.19, 0.54],
        ].map(([fx, fy, fz, r, h], fi) => (
          <mesh
            key={fi}
            ref={(el) => {
              flameRefs.current[fi] = el;
            }}
            position={[fx, fy, fz]}
            material={localMats.fireFlame}
          >
            <coneGeometry args={[r, h, 6]} />
          </mesh>
        ))}
        <pointLight
          ref={hearthLightRef}
          position={[0, 1.15, 0.95]}
          color="#f29e3c"
          intensity={15}
          distance={16}
          decay={1.65}
        />
      </group>

      {/* INTERIOR 2: CANDLELIT SEA-CHART & CHRONICLE TABLE at local (-1.65, 0, 0.55) */}
      <group position={[TAVERN_CHART_TABLE_LOCAL.lx, 0.02, TAVERN_CHART_TABLE_LOCAL.lz]}>
        {/* Heavy oak trestle tabletop */}
        <mesh position={[0, 0.76, 0]} material={localMats.warmOak} castShadow receiveShadow>
          <boxGeometry args={[1.42, 0.08, 0.96]} />
        </mesh>
        {/* Trestle legs & stretcher */}
        {[-0.52, 0.52].map((tx, ti) => (
          <group key={ti} position={[tx, 0, 0]}>
            <mesh position={[0, 0.36, -0.3]} material={mats.darkTimber} castShadow>
              <boxGeometry args={[0.1, 0.72, 0.1]} />
            </mesh>
            <mesh position={[0, 0.36, 0.3]} material={mats.darkTimber} castShadow>
              <boxGeometry args={[0.1, 0.72, 0.1]} />
            </mesh>
            <mesh position={[0, 0.14, 0]} material={mats.darkTimber}>
              <boxGeometry args={[0.11, 0.09, 0.74]} />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 0.22, 0]} material={mats.darkTimber}>
          <boxGeometry args={[1.08, 0.08, 0.09]} />
        </mesh>
        {/* Flanking oak benches tucked neatly */}
        {[-0.62, 0.62].map((bz, bi) => (
          <group key={bi} position={[0, 0, bz]}>
            <mesh position={[0, 0.44, 0]} material={mats.timber} castShadow receiveShadow>
              <boxGeometry args={[1.24, 0.06, 0.28]} />
            </mesh>
            {[-0.46, 0.46].map((bx, lxi) => (
              <mesh key={lxi} position={[bx, 0.21, 0]} material={mats.darkTimber}>
                <boxGeometry args={[0.08, 0.42, 0.22]} />
              </mesh>
            ))}
          </group>
        ))}
        {/* Unrolled Finistère Sea-Chart parchment */}
        <mesh position={[0.0, 0.81, 0.0]} rotation={[-Math.PI / 2, 0, 0.08]} material={localMats.chartMat} receiveShadow>
          <planeGeometry args={[0.84, 0.62]} />
        </mesh>
        <mesh position={[-0.42, 0.822, -0.03]} rotation={[Math.PI / 2, 0, 0.08]} material={localMats.garlic}>
          <cylinderGeometry args={[0.022, 0.022, 0.62, 7]} />
        </mesh>
        {/* Tall dripping cream candle on pewter saucer */}
        <group position={[-0.5, 0.8, 0.22]}>
          <mesh position={[0, 0.014, 0]} material={localMats.pewter}>
            <cylinderGeometry args={[0.075, 0.065, 0.028, 10]} />
          </mesh>
          <mesh position={[0, 0.125, 0]} material={localMats.candleWax}>
            <cylinderGeometry args={[0.03, 0.038, 0.21, 8]} />
          </mesh>
          <mesh position={[0, 0.265, 0]} material={localMats.fireFlame}>
            <coneGeometry args={[0.024, 0.075, 5]} />
          </mesh>
        </group>
        {/* Wrought-iron table lantern */}
        <group position={[0.5, 0.8, -0.22]}>
          <mesh position={[0, 0.024, 0]} material={mats.iron}>
            <boxGeometry args={[0.16, 0.048, 0.16]} />
          </mesh>
          <mesh position={[0, 0.135, 0]} material={mats.windowGlow}>
            <boxGeometry args={[0.11, 0.17, 0.11]} />
          </mesh>
          <mesh position={[0, 0.24, 0]} rotation={[0, Math.PI / 4, 0]} material={mats.iron}>
            <coneGeometry args={[0.13, 0.09, 4]} />
          </mesh>
        </group>
        <pointLight
          ref={candleLightRef}
          position={[0.0, 1.38, 0.0]}
          color="#eb9c38"
          intensity={3.0}
          distance={7.5}
          decay={1.8}
        />
      </group>

      {/* INTERIOR 3: NORTH OAK BAR COUNTER & SHELVES at local (2.15, 0, 1.35) */}
      <group position={[TAVERN_BAR_COUNTER_LOCAL.lx, 0.02, TAVERN_BAR_COUNTER_LOCAL.lz]}>
        {/* Counter shifted +0.09 toward wall so Keeper at lx=1.55 stands cleanly in front */}
        <mesh position={[0.14, 0.48, 0]} material={mats.darkTimber} castShadow receiveShadow>
          <boxGeometry args={[0.66, 0.96, 2.22]} />
        </mesh>
        <mesh position={[0.12, 0.98, 0]} material={localMats.warmOak} castShadow receiveShadow>
          <boxGeometry args={[0.78, 0.08, 2.34]} />
        </mesh>
        {/* Tankards & pitcher on bar top */}
        <mesh position={[0.06, 1.02, -0.62]} scale={[0.85, 0.85, 0.85]} geometry={jugGeom} material={localMats.clay} />
        <mesh position={[0.08, 1.08, -0.22]} material={localMats.pewter}>
          <cylinderGeometry args={[0.048, 0.056, 0.13, 8]} />
        </mesh>
        <mesh position={[0.08, 1.08, 0.46]} material={localMats.pewter}>
          <cylinderGeometry args={[0.048, 0.056, 0.13, 8]} />
        </mesh>
        {/* Wall-mounted oak shelf with ceramic jugs & bottles */}
        <mesh position={[0.52, 1.68, 0]} material={mats.darkTimber} castShadow>
          <boxGeometry args={[0.26, 0.06, 2.0]} />
        </mesh>
        <mesh position={[0.52, 2.16, 0]} material={mats.darkTimber} castShadow>
          <boxGeometry args={[0.26, 0.06, 2.0]} />
        </mesh>
        {[-0.68, -0.32, 0.08, 0.48, 0.72].map((sz, si) => (
          <mesh
            key={si}
            position={[0.52, 1.71 + (si % 2) * 0.48, sz]}
            scale={[0.85, 0.92, 0.85]}
            geometry={jugGeom}
            material={si % 2 === 0 ? localMats.bottle : localMats.clay}
          />
        ))}
      </group>

      {/* INTERIOR 4: TABLEAU DES AVIS (Weathered Oak Bounty Board facing -X into tavern) */}
      <group
        position={[TAVERN_BOUNTY_BOARD_LOCAL.lx, 0, TAVERN_BOUNTY_BOARD_LOCAL.lz]}
        rotation={[0, -Math.PI * 0.5, 0]}
      >
        {/* Solid oak backing panel & carved frame */}
        <mesh position={[0, 1.68, 0]} material={mats.darkTimber} castShadow receiveShadow>
          <boxGeometry args={[1.24, 0.96, 0.08]} />
        </mesh>
        <mesh position={[0, 1.68, 0.044]} material={localMats.bountyBoardMat}>
          <planeGeometry args={[1.1, 0.82]} />
        </mesh>
        {/* Carved frame rails */}
        <mesh position={[0, 2.16, 0.035]} material={localMats.warmOak} castShadow>
          <boxGeometry args={[1.32, 0.08, 0.11]} />
        </mesh>
        <mesh position={[0, 1.2, 0.035]} material={localMats.warmOak} castShadow>
          <boxGeometry args={[1.32, 0.08, 0.11]} />
        </mesh>
        <mesh position={[-0.62, 1.68, 0.035]} material={localMats.warmOak} castShadow>
          <boxGeometry args={[0.08, 0.96, 0.11]} />
        </mesh>
        <mesh position={[0.62, 1.68, 0.035]} material={localMats.warmOak} castShadow>
          <boxGeometry args={[0.08, 0.96, 0.11]} />
        </mesh>
        {/* Forged iron corner straps */}
        {[
          [-0.58, 2.12],
          [0.58, 2.12],
          [-0.58, 1.24],
          [0.58, 1.24],
        ].map(([cx, cy], ci) => (
          <mesh key={ci} position={[cx, cy, 0.085]} material={mats.iron}>
            <boxGeometry args={[0.14, 0.06, 0.025]} />
          </mesh>
        ))}
        {/* Small oak candle ledge with stub candle & flame */}
        <mesh position={[0, 1.12, 0.1]} material={localMats.warmOak} castShadow>
          <boxGeometry args={[0.92, 0.05, 0.16]} />
        </mesh>
        <mesh position={[-0.28, 1.2, 0.11]} material={localMats.candleWax}>
          <cylinderGeometry args={[0.024, 0.028, 0.12, 7]} />
        </mesh>
        <mesh position={[-0.28, 1.28, 0.11]} material={localMats.fireFlame}>
          <coneGeometry args={[0.018, 0.055, 5]} />
        </mesh>
        {/* Twin floor support posts anchoring board down to oak floor */}
        <mesh position={[-0.52, 0.6, -0.02]} material={mats.darkTimber} castShadow>
          <boxGeometry args={[0.08, 1.18, 0.08]} />
        </mesh>
        <mesh position={[0.52, 0.6, -0.02]} material={mats.darkTimber} castShadow>
          <boxGeometry args={[0.08, 1.18, 0.08]} />
        </mesh>
      </group>

      {/* Corner Iron-Hooped Oak Cider Barrels */}
      {renderBarrel('bar_sw', [-2.35, 0.02, 2.85], 1.0)}
      {renderBarrel('bar_nw', [2.35, 0.02, -2.95], 1.02)}
      {renderBarrel('bar_se', [-2.38, 0.02, -2.85], 0.86)}

      {/* Hanging Draped Fishing Nets, Dried Fish & Garlic Braids (high y >= 3.0m clearance!) */}
      <group position={[0, 3.16, -0.8]}>
        <mesh position={[-1.4, -0.02, 0]} rotation={[0.18, 0.25, 0.12]} material={localMats.netMat}>
          <planeGeometry args={[2.1, 0.72, 6, 3]} />
        </mesh>
        <mesh position={[1.35, 0.04, 1.35]} rotation={[-0.22, -0.4, -0.1]} material={localMats.netMat}>
          <planeGeometry args={[1.9, 0.65, 6, 3]} />
        </mesh>
      </group>
      {/* Cross-rope anchored to ceiling tie-beam with dried fish & garlic braids */}
      <group position={[0, 3.12, -1.95]}>
        <mesh rotation={[0, 0, Math.PI * 0.5]} material={mats.darkTimber}>
          <cylinderGeometry args={[0.022, 0.022, 3.6, 6]} />
        </mesh>
        {[-1.5, -1.12, -0.78, 1.12, 1.48].map((dx, di) => (
          <group key={di} position={[dx, -0.14, 0]} rotation={[0.05, di * 0.55, (di - 2) * 0.04]}>
            <mesh position={[0, 0.08, 0]} material={mats.iron}>
              <cylinderGeometry args={[0.008, 0.008, 0.16, 4]} />
            </mesh>
            {di % 2 === 0 ? (
              <group position={[0, -0.06, 0]}>
                <mesh scale={[0.36, 1.15, 0.16]} material={localMats.driedFish}>
                  <sphereGeometry args={[0.11, 7, 6]} />
                </mesh>
                <mesh position={[0, -0.13, 0]} rotation={[Math.PI, 0, 0]} scale={[0.9, 1.0, 0.25]} material={localMats.driedFish}>
                  <coneGeometry args={[0.055, 0.08, 5]} />
                </mesh>
              </group>
            ) : (
              <group position={[0, -0.04, 0]}>
                <mesh position={[0, 0.02, 0]} scale={[0.75, 0.9, 0.75]} material={localMats.garlic}>
                  <dodecahedronGeometry args={[0.065, 0]} />
                </mesh>
                <mesh position={[0.02, -0.07, 0.01]} scale={[0.68, 0.85, 0.68]} material={localMats.garlic}>
                  <dodecahedronGeometry args={[0.06, 0]} />
                </mesh>
                <mesh position={[-0.015, -0.15, -0.01]} scale={[0.62, 0.78, 0.62]} material={localMats.garlic}>
                  <dodecahedronGeometry args={[0.054, 0]} />
                </mesh>
              </group>
            )}
          </group>
        ))}
      </group>

      {/* Interior Flickering Wall Candle Sconces */}
      {[
        [-2.68, 1.98, 2.1, Math.PI * 0.5],
        [-2.68, 1.98, -1.65, Math.PI * 0.5],
        [2.68, 1.98, -1.65, -Math.PI * 0.5],
      ].map(([sx, sy, sz, srot], si) => (
        <group key={si} position={[sx, sy, sz]} rotation={[0, srot, 0]}>
          <mesh position={[0, 0, 0.04]} material={mats.iron}>
            <boxGeometry args={[0.12, 0.26, 0.04]} />
          </mesh>
          <mesh position={[0, -0.06, 0.14]} material={mats.iron}>
            <boxGeometry args={[0.08, 0.04, 0.2]} />
          </mesh>
          <mesh position={[0, 0.05, 0.18]} material={localMats.candleWax}>
            <cylinderGeometry args={[0.025, 0.028, 0.17, 7]} />
          </mesh>
          <mesh position={[0, 0.165, 0.18]} material={localMats.fireFlame}>
            <coneGeometry args={[0.02, 0.065, 5]} />
          </mesh>
        </group>
      ))}
    </group>
  );
};

/**
 * Full Hameau de Ker-Ys Settlement:
 * 3 mossy Breton cottages, crackling hearth & cauldron, stone village well,
 * wooden peasant cart & peat stacks, weathered crossroads signpost, flagstones & murets.
 */
const HameauDeKerYs: React.FC<{ outlineMat: THREE.MeshBasicMaterial }> = ({ outlineMat }) => {
  const hearthLightRef = useRef<THREE.PointLight>(null);
  const signpostLightRef = useRef<THREE.PointLight>(null);
  const flameRefs = useRef<Array<THREE.Mesh | null>>([]);
  const steamRef = useRef<THREE.Mesh | null>(null);

  const eastY = useMemo(() => getTerrainHeight(COTTAGE_EAST.x, COTTAGE_EAST.z), []);
  const barnY = useMemo(() => getTerrainHeight(BARN_SOUTHWEST.x, BARN_SOUTHWEST.z), []);
  const hearthY = useMemo(
    () => getTerrainHeight(WORLD_LANDMARKS.hamletHearth.x, WORLD_LANDMARKS.hamletHearth.z),
    []
  );
  const wellY = useMemo(() => getTerrainHeight(VILLAGE_WELL.x, VILLAGE_WELL.z), []);
  const cartY = useMemo(() => getTerrainHeight(PEASANT_CART.x, PEASANT_CART.z), []);
  const signY = useMemo(
    () => getTerrainHeight(WORLD_LANDMARKS.hamletSignpost.x, WORLD_LANDMARKS.hamletSignpost.z),
    []
  );

  const {
    cottageMats,
    hearthRingGeom,
    hamletMuretStoneGeom,
    hamletMuretMossGeom,
    hamletFlagstoneGeom,
    signpostPostGeom,
    signpostBaseGeom,
    signpostPlankMat,
    graniteMat,
    flameMat,
    emberMat,
    steamMat,
  } = useMemo(() => {
    const rng = createRng(9412);

    const masonry = createBdToonMaterial('#7e8582', {
      textureKind: 'masonry',
      textureRepeat: [3, 2],
      rimColor: '#96a09e',
      rimStrength: 0.14,
    });
    const darkMasonry = createBdToonMaterial('#565e60', {
      textureKind: 'masonry',
      textureRepeat: [2, 2],
    });
    const slateRoof = createBdToonMaterial('#353f46', {
      textureKind: 'granite',
      textureRepeat: [4, 2],
      rimColor: '#7b8a90',
      rimStrength: 0.15,
    });
    const timber = createBdToonMaterial('#5a4838', {
      textureKind: 'wood',
      textureRepeat: [1, 2],
    });
    const darkTimber = createBdToonMaterial('#3d3025', {
      textureKind: 'wood',
      textureRepeat: [2, 1],
    });
    const windowGlow = createBdToonMaterial('#d9933c', {
      emissive: '#cc7b24',
      emissiveIntensity: 1.25,
    });
    const iron = createBdToonMaterial('#1e2428', {
      rimColor: '#6f7e84',
      rimStrength: 0.16,
    });
    const moss = new THREE.MeshToonMaterial({
      color: new THREE.Color('#ffffff'),
      map: createCrosshatchTexture(2),
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });
    const herbBundle = createBdToonMaterial('#584852', { textureKind: 'hatch', textureRepeat: 2 });
    const smokeMat = createMistShaderMaterial(14.7, 0.28, '#8a9598');

    // Circular cleaved granite hearthstone ring (10 wedged stones)
    const hParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const g = buildCleavedGraniteGeometry({
        rx: 0.28,
        ry: 0.18,
        rz: 0.22,
        detail: 2,
        seed: 700 + i * 13,
        flatBottom: -0.15,
        autoPlaneCount: 7,
        mossThresholdY: 0.08,
        mossStrength: 0.35,
        uvScale: 1.1,
      });
      g.rotateY(-a + (rng() - 0.5) * 0.2);
      g.translate(Math.cos(a) * 0.88, 0.12, Math.sin(a) * 0.88);
      hParts.push(g);
    }
    const hRingGeom = mergeGeometries(hParts, false);
    hParts.forEach((p) => p.dispose());

    // Winding irregular dry-stone hamlet & country lane murets (cleaved fieldstones + joint moss)
    const wallProtos = [0, 1, 2].map((idx) =>
      buildCleavedGraniteGeometry({
        rx: 0.38 + idx * 0.04,
        ry: 0.16 + (idx % 2) * 0.03,
        rz: 0.26,
        detail: 2,
        seed: 910 + idx * 19,
        flatBottom: -0.14,
        flatTop: 0.14,
        autoPlaneCount: 8,
        mossThresholdY: 0.05,
        mossStrength: 0.52,
        uvScale: 0.9,
      })
    );
    const muretStoneParts: THREE.BufferGeometry[] = [];
    const muretMossParts: THREE.BufferGeometry[] = [];

    const addMuretRun = (pts: ReadonlyArray<readonly [number, number]>, spacing = 0.66) => {
      for (let s = 0; s < pts.length - 1; s++) {
        const [x0, z0] = pts[s];
        const [x1, z1] = pts[s + 1];
        const len = Math.hypot(x1 - x0, z1 - z0);
        const count = Math.max(3, Math.round(len / spacing));
        const yaw = Math.atan2(x1 - x0, z1 - z0);

        for (let i = 0; i < count; i++) {
          const u = i / Math.max(1, count - 1);
          const bx = x0 + (x1 - x0) * u;
          const bz = z0 + (z1 - z0) * u;
          const by = getTerrainHeight(bx, bz);
          const courses = i === 0 || i === count - 1 ? 2 : 2 + (rng() > 0.35 ? 1 : 0);

          let curY = by - 0.05;
          for (let c = 0; c < courses; c++) {
            const sx = bx + (rng() - 0.5) * 0.1;
            const sz = bz + (rng() - 0.5) * 0.1;
            const cy = Math.max(curY, getTerrainHeight(sx, sz) - 0.04) + 0.14;
            curY = cy + 0.1;

            const st = wallProtos[Math.floor(rng() * wallProtos.length)].clone();
            const scX = 0.8 + rng() * 0.45;
            const scY = 0.78 + rng() * 0.4;
            const scZ = 0.85 + rng() * 0.42;
            st.scale(scX, scY, scZ);
            st.rotateX((rng() - 0.5) * 0.14);
            st.rotateY(yaw + Math.PI * 0.5 + (rng() - 0.5) * 0.25);
            st.rotateZ((rng() - 0.5) * 0.12);
            st.translate(sx, cy, sz);
            muretStoneParts.push(st);

            if (c === courses - 1 && rng() > 0.42) {
              const mp = buildMossBlanketGeometry(
                0.4 + rng() * 0.2,
                0.28 + rng() * 0.14,
                0.08,
                0.08,
                i * 11 + c * 7 + s * 29
              );
              mp.rotateY(yaw);
              mp.translate(sx, cy + 0.12 * scY, sz);
              muretMossParts.push(mp);
            }
          }
        }
      }
    };

    // Dry-stone walls enclosing hamlet green & framing the country lane north toward the bridge (single source of truth)
    for (let r = 0; r < INLAND_MURET_RUNS.length; r++) {
      addMuretRun(INLAND_MURET_RUNS[r]);
    }

    const mergedMuretStone = mergeGeometries(muretStoneParts, false);
    const mergedMuretMoss = mergeGeometries(muretMossParts, false);
    wallProtos.forEach((p) => p.dispose());
    muretStoneParts.forEach((p) => p.dispose());
    muretMossParts.forEach((p) => p.dispose());

    // Grounded mossy hamlet flagstones circling the hearth, Katell's spot & village well
    const flagParts: THREE.BufferGeometry[] = [];
    const flagSpots: Array<[number, number, number]> = [
      [2.2, 95.8, 1.5],
      [3.6, 95.3, 0.95],
      [4.5, 94.8, 1.05],
      [0.6, 96.4, 0.9],
      [1.2, 97.9, 0.85],
      [3.4, 97.6, 0.82],
      [-0.8, 99.6, 0.95],
      [-2.0, 100.5, 1.1],
      [-2.8, 97.4, 0.88],
      [-3.5, 93.2, 0.84],
      [5.4, 100.4, 0.86],
      [6.8, 102.0, 1.45],
      [-4.2, 89.2, 1.05],
    ];
    flagSpots.forEach(([fx, fz, rad], fi) => {
      const fg = buildCleavedGraniteGeometry({
        rx: rad,
        ry: 0.08,
        rz: rad * 0.86,
        detail: 2,
        seed: 960 + fi * 13,
        planes: [
          { nx: 0, ny: 1, nz: 0, d: 0.055 },
          { nx: 0, ny: -1, nz: 0, d: 0.06 },
          { nx: 0.92, ny: 0.35, nz: 0.14, d: rad * 0.84 },
          { nx: -0.92, ny: 0.35, nz: -0.14, d: rad * 0.84 },
          { nx: 0.14, ny: 0.35, nz: 0.92, d: rad * 0.74 },
          { nx: -0.14, ny: 0.35, nz: -0.92, d: rad * 0.74 },
        ],
        mossThresholdY: 0.02,
        mossStrength: 0.35,
        uvScale: 0.75,
      });
      fg.rotateY(fi * 0.85);
      fg.translate(fx, getTerrainHeight(fx, fz) - 0.02, fz);
      flagParts.push(fg);
    });
    const mergedFlags = mergeGeometries(flagParts, false);
    flagParts.forEach((p) => p.dispose());

    // Crooked carved oak crossroads signpost + mossy milestone base
    const sCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.25, 0),
      new THREE.Vector3(0.05, 0.95, -0.04),
      new THREE.Vector3(-0.04, 1.95, 0.03),
      new THREE.Vector3(0.02, 2.75, -0.02),
    ]);
    const sPostGeom = buildTaperedBranchGeometry(sCurve, 10, 0.125, 0.095, 7, {
      gnarlAmp: 0.08,
      seed: 71.2,
      baseMoss: 0.45,
    });
    const sBaseGeom = buildCleavedGraniteGeometry({
      rx: 0.48,
      ry: 0.24,
      rz: 0.44,
      detail: 2,
      seed: 742,
      flatBottom: -0.22,
      autoPlaneCount: 8,
      mossThresholdY: 0.06,
      mossStrength: 0.72,
      uvScale: 0.95,
    });

    const graniteTex = createGraniteRockTexture(2);
    const gMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#ffffff'),
      map: graniteTex,
      bumpMap: graniteTex,
      bumpScale: 0.06,
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });

    const sPlankMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#ffffff'),
      map: getSignpostPlankTexture(),
      gradientMap: createToonGradientTexture(),
      fog: true,
    });

    return {
      cottageMats: {
        masonry,
        darkMasonry,
        slateRoof,
        timber,
        darkTimber,
        windowGlow,
        iron,
        moss,
        herbBundle,
        smokeMat,
        outlineMat,
      },
      hearthRingGeom: hRingGeom,
      hamletMuretStoneGeom: mergedMuretStone,
      hamletMuretMossGeom: mergedMuretMoss,
      hamletFlagstoneGeom: mergedFlags,
      signpostPostGeom: sPostGeom,
      signpostBaseGeom: sBaseGeom,
      signpostPlankMat: sPlankMat,
      graniteMat: gMat,
      flameMat: createBdToonMaterial('#ffbe52', {
        emissive: '#f28c24',
        emissiveIntensity: 3.1,
      }),
      emberMat: createBdToonMaterial('#d9581a', {
        emissive: '#e65a19',
        emissiveIntensity: 2.2,
      }),
      steamMat: createMistShaderMaterial(4.9, 0.26, '#9cb89f'),
    };
  }, [outlineMat]);

  useEffect(() => {
    return () => {
      cottageMats.masonry.dispose();
      cottageMats.darkMasonry.dispose();
      cottageMats.slateRoof.dispose();
      cottageMats.timber.dispose();
      cottageMats.darkTimber.dispose();
      cottageMats.windowGlow.dispose();
      cottageMats.iron.dispose();
      cottageMats.moss.dispose();
      cottageMats.herbBundle.dispose();
      cottageMats.smokeMat.dispose();
      hearthRingGeom.dispose();
      hamletMuretStoneGeom.dispose();
      hamletMuretMossGeom.dispose();
      hamletFlagstoneGeom.dispose();
      signpostPostGeom.dispose();
      signpostBaseGeom.dispose();
      signpostPlankMat.dispose();
      graniteMat.dispose();
      flameMat.dispose();
      emberMat.dispose();
      steamMat.dispose();
    };
  }, [
    cottageMats,
    hearthRingGeom,
    hamletMuretStoneGeom,
    hamletMuretMossGeom,
    hamletFlagstoneGeom,
    signpostPostGeom,
    signpostBaseGeom,
    signpostPlankMat,
    graniteMat,
    flameMat,
    emberMat,
    steamMat,
  ]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    cottageMats.smokeMat.uniforms.uTime.value = t * 0.7;
    steamMat.uniforms.uTime.value = t * 1.1;

    if (hearthLightRef.current) {
      hearthLightRef.current.intensity =
        3.4 + Math.sin(t * 7.8) * 0.45 + Math.cos(t * 14.3) * 0.22;
    }
    if (signpostLightRef.current) {
      signpostLightRef.current.intensity = 2.2 + Math.sin(t * 6.2 + 1.4) * 0.25;
    }

    for (let i = 0; i < 3; i++) {
      const fl = flameRefs.current[i];
      if (!fl) continue;
      const flicker = 0.85 + Math.sin(t * (9.5 + i * 2.1) + i * 1.7) * 0.22;
      fl.scale.set(0.88 + i * 0.08, flicker * (1.0 + i * 0.14), 0.88 + i * 0.08);
      fl.rotation.y = t * (1.8 + i * 0.7);
    }

    if (steamRef.current) {
      steamRef.current.position.y = 1.24 + Math.sin(t * 1.3) * 0.06;
    }
  });

  return (
    <group>
      {/* 1. Enterable Tavern L'Ancre d'Ys (West) + Herbalist Cottage (East) + Ruined Barn (SW) */}
      <BretonTavern smokePhase={0.1} mats={cottageMats} />
      <BretonCottage
        position={[COTTAGE_EAST.x, eastY, COTTAGE_EAST.z]}
        rotationY={-Math.PI * 0.5 - 0.16}
        width={5.8}
        depth={7.8}
        wallHeight={3.25}
        hasHerbalPorch
        smokePhase={0.55}
        mats={cottageMats}
      />
      <BretonCottage
        position={[BARN_SOUTHWEST.x, barnY, BARN_SOUTHWEST.z]}
        rotationY={0.44}
        width={5.2}
        depth={6.8}
        wallHeight={2.95}
        ruined
        smokePhase={0.8}
        mats={cottageMats}
      />

      {/* 2. Crackling Wayside Stone Hearth & Hanging Iron Cauldron at WORLD_LANDMARKS.hamletHearth */}
      <group position={[WORLD_LANDMARKS.hamletHearth.x, hearthY, WORLD_LANDMARKS.hamletHearth.z]}>
        <mesh geometry={hearthRingGeom} material={graniteMat} castShadow receiveShadow />
        {/* Glowing ember ash bed & crossed charred oak logs */}
        <mesh position={[0, 0.09, 0]} material={emberMat}>
          <cylinderGeometry args={[0.58, 0.64, 0.12, 10]} />
        </mesh>
        {[0.25, 1.35, 2.35].map((ang, li) => (
          <mesh
            key={li}
            position={[Math.cos(ang) * 0.12, 0.19, Math.sin(ang) * 0.12]}
            rotation={[0.25, ang, Math.PI / 2 - 0.25]}
            material={cottageMats.darkTimber}
            castShadow
          >
            <cylinderGeometry args={[0.075, 0.085, 0.88, 6]} />
          </mesh>
        ))}

        {/* Wrought-iron tripod & hanging cauldron */}
        {[0, 1, 2].map((ti) => {
          const a = (ti / 3) * Math.PI * 2 + 0.4;
          return (
            <mesh
              key={ti}
              position={[Math.cos(a) * 0.46, 0.86, Math.sin(a) * 0.46]}
              rotation={[Math.sin(a) * 0.26, 0, -Math.cos(a) * 0.26]}
              material={cottageMats.iron}
              castShadow
            >
              <cylinderGeometry args={[0.032, 0.042, 1.84, 5]} />
            </mesh>
          );
        })}
        <mesh position={[0, 1.32, 0]} material={cottageMats.iron}>
          <cylinderGeometry args={[0.018, 0.018, 0.72, 5]} />
        </mesh>
        <mesh position={[0, 0.82, 0]} material={cottageMats.iron} castShadow>
          <sphereGeometry args={[0.32, 10, 8, 0, Math.PI * 2, 0.35, Math.PI - 0.35]} />
        </mesh>
        <mesh position={[0, 0.96, 0]} rotation={[Math.PI / 2, 0, 0]} material={cottageMats.iron}>
          <torusGeometry args={[0.29, 0.028, 6, 14]} />
        </mesh>

        {/* Animated flickering flames & subtle herbal cauldron steam */}
        {[
          [0, 0.36, 0, 0.24, 0.56],
          [-0.14, 0.32, 0.1, 0.16, 0.44],
          [0.14, 0.30, -0.1, 0.17, 0.42],
        ].map(([fx, fy, fz, r, h], fi) => (
          <mesh
            key={fi}
            ref={(el) => {
              flameRefs.current[fi] = el;
            }}
            position={[fx, fy, fz]}
            material={flameMat}
          >
            <coneGeometry args={[r, h, 6]} />
          </mesh>
        ))}

        <mesh ref={steamRef} position={[0, 1.24, 0]} material={steamMat} renderOrder={4}>
          <planeGeometry args={[1.1, 1.0]} />
        </mesh>

        <pointLight
          ref={hearthLightRef}
          position={[0, 1.05, 0]}
          color="#eb9c38"
          intensity={3.4}
          distance={14}
          decay={1.6}
        />
      </group>

      {/* 3. Ancient Mossy Stone Village Well at (6.8, 9.2, 102.0) */}
      <group position={[VILLAGE_WELL.x, wellY, VILLAGE_WELL.z]} rotation={[0, -0.45, 0]}>
        <mesh position={[0, 0.42, 0]} material={cottageMats.masonry} castShadow receiveShadow>
          <cylinderGeometry args={[0.88, 0.96, 1.05, 10]} />
        </mesh>
        <mesh position={[0, 0.94, 0]} rotation={[Math.PI / 2, 0, 0]} material={cottageMats.darkMasonry} castShadow>
          <torusGeometry args={[0.82, 0.12, 6, 12]} />
        </mesh>
        {/* Dark well shaft interior */}
        <mesh position={[0, 0.91, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.72, 10]} />
          <meshBasicMaterial color="#0d1316" />
        </mesh>
        {/* Twin oak roof posts & pitched slate well-roof */}
        {[-0.84, 0.84].map((wx, wi) => (
          <mesh key={wi} position={[wx, 1.56, 0]} material={cottageMats.darkTimber} castShadow>
            <boxGeometry args={[0.14, 1.65, 0.14]} />
          </mesh>
        ))}
        <mesh position={[0, 2.52, -0.42]} rotation={[0.62, 0, 0]} material={cottageMats.slateRoof} castShadow>
          <boxGeometry args={[2.1, 0.12, 1.15]} />
        </mesh>
        <mesh position={[0, 2.52, 0.42]} rotation={[-0.62, 0, 0]} material={cottageMats.slateRoof} castShadow>
          <boxGeometry args={[2.1, 0.12, 1.15]} />
        </mesh>
        {/* Windlass roller & hanging oak bucket */}
        <mesh position={[0, 1.88, 0]} rotation={[0, 0, Math.PI / 2]} material={cottageMats.timber}>
          <cylinderGeometry args={[0.08, 0.08, 1.68, 7]} />
        </mesh>
        <mesh position={[0, 1.38, 0]} material={cottageMats.timber} castShadow>
          <cylinderGeometry args={[0.2, 0.16, 0.34, 8]} />
        </mesh>
      </group>

      {/* 4. Weathered Wooden Peasant Cart & Cut Peat Stacks at (-9.0, 91.5) */}
      <group position={[PEASANT_CART.x, cartY, PEASANT_CART.z]} rotation={[0, 0.58, 0]}>
        {/* Planked cart bed & side rails */}
        <mesh position={[0, 0.66, 0]} rotation={[-0.14, 0, 0]} material={cottageMats.timber} castShadow receiveShadow>
          <boxGeometry args={[1.42, 0.14, 2.25]} />
        </mesh>
        {[-0.68, 0.68].map((sx, si) => (
          <group key={si} position={[sx, 0.94, 0]} rotation={[-0.14, 0, 0]}>
            <mesh material={cottageMats.darkTimber} castShadow>
              <boxGeometry args={[0.08, 0.52, 2.22]} />
            </mesh>
          </group>
        ))}
        {/* Resting front shafts */}
        {[-0.44, 0.44].map((sx, si) => (
          <mesh
            key={si}
            position={[sx, 0.38, 1.62]}
            rotation={[0.24, 0, 0]}
            material={cottageMats.darkTimber}
            castShadow
          >
            <boxGeometry args={[0.08, 0.09, 1.48]} />
          </mesh>
        ))}
        {/* Spoked iron-rimmed wooden cart wheels */}
        {[-0.82, 0.82].map((wx, wi) => (
          <group key={wi} position={[wx, 0.58, -0.15]} rotation={[0, Math.PI / 2, 0]}>
            <mesh material={cottageMats.darkTimber} castShadow>
              <torusGeometry args={[0.56, 0.065, 6, 14]} />
            </mesh>
            <mesh material={cottageMats.iron}>
              <torusGeometry args={[0.61, 0.022, 5, 14]} />
            </mesh>
            {[0, 1, 2, 3].map((sp) => (
              <mesh key={sp} rotation={[0, 0, (sp / 4) * Math.PI]} material={cottageMats.timber}>
                <boxGeometry args={[0.06, 1.08, 0.05]} />
              </mesh>
            ))}
          </group>
        ))}
        {/* Stacked peat bricks inside cart & beside it */}
        {[
          [0, 0.88, -0.35, 0.95, 0.34, 0.85],
          [0.1, 1.12, -0.25, 0.72, 0.28, 0.68],
          [1.45, 0.22, -0.5, 0.92, 0.42, 0.84],
          [1.42, 0.54, -0.52, 0.66, 0.28, 0.62],
        ].map(([px, py, pz, sx, sy, sz], pi) => (
          <mesh key={pi} position={[px, py, pz]} material={cottageMats.darkTimber} castShadow receiveShadow>
            <boxGeometry args={[sx, sy, sz]} />
          </mesh>
        ))}
      </group>

      {/* 5. Weathered Wooden Crossroads Signpost at WORLD_LANDMARKS.hamletSignpost (-4.2, 9.2, 89.2) */}
      <group
        position={[WORLD_LANDMARKS.hamletSignpost.x, signY, WORLD_LANDMARKS.hamletSignpost.z]}
        rotation={[0, 0.18, 0]}
      >
        <mesh position={[0, 0.08, 0]} geometry={signpostBaseGeom} material={graniteMat} castShadow receiveShadow />
        <mesh geometry={signpostPostGeom} material={cottageMats.darkTimber} castShadow receiveShadow />
        {/* Pointing directional arrow plank pointing North (-Z) toward Crique de Crozon */}
        <mesh
          position={[0.02, 2.28, -0.32]}
          rotation={[0, Math.PI * 0.5, 0.04]}
          material={signpostPlankMat}
          castShadow
        >
          <boxGeometry args={[1.38, 0.32, 0.07]} />
        </mesh>
        {/* Lower secondary village arrow plank */}
        <mesh
          position={[0.38, 1.82, 0.06]}
          rotation={[0, -0.24, -0.05]}
          material={cottageMats.timber}
          castShadow
        >
          <boxGeometry args={[0.92, 0.24, 0.065]} />
        </mesh>
        {/* Forged iron arm & warm glowing trail lantern */}
        <mesh position={[0.28, 2.58, 0]} rotation={[0, 0, 0.1]} material={cottageMats.iron}>
          <boxGeometry args={[0.56, 0.06, 0.06]} />
        </mesh>
        <group position={[0.52, 2.34, 0]}>
          <mesh position={[0, 0.14, 0]} material={cottageMats.iron}>
            <coneGeometry args={[0.15, 0.13, 6]} />
          </mesh>
          <mesh position={[0, -0.02, 0]} material={cottageMats.windowGlow}>
            <cylinderGeometry args={[0.095, 0.08, 0.2, 6]} />
          </mesh>
          <mesh position={[0, -0.14, 0]} material={cottageMats.iron}>
            <cylinderGeometry args={[0.11, 0.09, 0.05, 6]} />
          </mesh>
          <pointLight
            ref={signpostLightRef}
            position={[0, -0.02, 0]}
            color="#e89635"
            intensity={2.2}
            distance={9}
            decay={1.7}
          />
        </group>
      </group>

      {/* 6. Hamlet Flagstones & Winding Irregular Dry-Stone Murets */}
      <mesh geometry={hamletFlagstoneGeom} material={graniteMat} receiveShadow />
      <mesh geometry={hamletMuretStoneGeom} material={graniteMat} castShadow receiveShadow />
      <mesh geometry={hamletMuretMossGeom} material={cottageMats.moss} receiveShadow />
    </group>
  );
};

// ============================================================================
// 3. MOSSY BRETON STONE ARCH BRIDGE OVER RUISSEAU DE KER-YS
// ============================================================================

const MossyStoneArchBridge: React.FC<{ outlineMat: THREE.MeshBasicMaterial }> = ({ outlineMat }) => {
  const bridgeLanternRef = useRef<THREE.PointLight>(null);

  const bridgeDef = BRIDGES[0] ?? {
    id: 'creek_bridge',
    minX: -6.8,
    maxX: -1.2,
    minZ: 69.0,
    maxZ: 77.4,
    deckY: 8.2,
  };

  const centerX = (bridgeDef.minX + bridgeDef.maxX) * 0.5;
  const centerZ = (bridgeDef.minZ + bridgeDef.maxZ) * 0.5;
  const widthX = bridgeDef.maxX - bridgeDef.minX; // ~5.6m
  const lengthZ = bridgeDef.maxZ - bridgeDef.minZ; // ~8.4m
  const deckY = bridgeDef.deckY; // 8.2m

  const {
    archBodyGeom,
    deckGeom,
    stringcourseGeom,
    parapetWallGeom,
    parapetCopingGeom,
    parapetMossGeom,
    creekBouldersGeom,
    vaultMasonryMat,
    masonryMat,
    darkStoneMat,
    graniteMat,
    mossMat,
    ironMat,
    lanternGlowMat,
  } = useMemo(() => {
    const halfLen = lengthZ * 0.5;
    const baseDepth = 3.6; // Plunges 3.6m below deckY (down to y=4.6) into creek banks
    const archR = 2.45;
    const archCenterY = -2.85; // Arch soffit crown reaches -0.40m below deckY (7.80m world, 1.05m above water)

    const crownOffset = (localZ: number): number =>
      getBridgeDeckY(bridgeDef, centerZ + localZ) - deckY;

    const segs = 24;

    // 1. Extruded granite masonry bridge vault recessed 8cm below flagstone carriageway slab (ZERO z-fighting!)
    const bodyShape = new THREE.Shape();
    bodyShape.moveTo(-halfLen, -baseDepth);
    for (let i = 0; i <= segs; i++) {
      const sx = -halfLen + (i / segs) * lengthZ;
      bodyShape.lineTo(sx, crownOffset(sx) - 0.08);
    }
    bodyShape.lineTo(halfLen, -baseDepth);
    bodyShape.lineTo(archR, -baseDepth);
    bodyShape.lineTo(archR, archCenterY);
    bodyShape.absarc(0, archCenterY, archR, 0, Math.PI, false);
    bodyShape.lineTo(-archR, -baseDepth);
    bodyShape.closePath();

    const bodyGeom = new THREE.ExtrudeGeometry(bodyShape, {
      depth: widthX,
      bevelEnabled: false,
      curveSegments: 24,
    });
    bodyGeom.translate(0, 0, -widthX * 0.5);
    bodyGeom.rotateY(Math.PI * 0.5);

    // 2. Segmented arched flagstone carriageway slab matching getBridgeDeckY to the mm
    const deckExtra = 0.14;
    const deckTotalLen = lengthZ + deckExtra * 2;
    const deckSegs = 28;
    const deckShape = new THREE.Shape();
    for (let i = 0; i <= deckSegs; i++) {
      const sx = -halfLen - deckExtra + (i / deckSegs) * deckTotalLen;
      const topY = crownOffset(sx);
      if (i === 0) deckShape.moveTo(sx, topY);
      else deckShape.lineTo(sx, topY);
    }
    for (let i = deckSegs; i >= 0; i--) {
      const sx = -halfLen - deckExtra + (i / deckSegs) * deckTotalLen;
      deckShape.lineTo(sx, crownOffset(sx) - 0.18);
    }
    deckShape.closePath();

    const deckW = widthX - 0.16;
    const dGeom = new THREE.ExtrudeGeometry(deckShape, {
      depth: deckW,
      bevelEnabled: false,
    });
    dGeom.translate(0, 0, -deckW * 0.5);
    dGeom.rotateY(Math.PI * 0.5);

    // 2b. Projecting dark granite stringcourse / drip-ledge molding separating spandrel vault from parapet
    const scShape = new THREE.Shape();
    for (let i = 0; i <= segs; i++) {
      const sx = -halfLen + (i / segs) * lengthZ;
      const topY = crownOffset(sx) + 0.02;
      if (i === 0) scShape.moveTo(sx, topY);
      else scShape.lineTo(sx, topY);
    }
    for (let i = segs; i >= 0; i--) {
      const sx = -halfLen + (i / segs) * lengthZ;
      scShape.lineTo(sx, crownOffset(sx) - 0.16);
    }
    scShape.closePath();

    const scW = widthX + 0.28; // Projects 0.14m proud beyond both East & West bridge faces
    const scGeom = new THREE.ExtrudeGeometry(scShape, {
      depth: scW,
      bevelEnabled: false,
    });
    scGeom.translate(0, 0, -scW * 0.5);
    scGeom.rotateY(Math.PI * 0.5);

    // 3. Arched stone parapet wall following crown(z)
    const paraShape = new THREE.Shape();
    for (let i = 0; i <= segs; i++) {
      const sx = -halfLen + (i / segs) * lengthZ;
      const topY = crownOffset(sx) + 0.84;
      if (i === 0) paraShape.moveTo(sx, topY);
      else paraShape.lineTo(sx, topY);
    }
    for (let i = segs; i >= 0; i--) {
      const sx = -halfLen + (i / segs) * lengthZ;
      paraShape.lineTo(sx, crownOffset(sx) - 0.08);
    }
    paraShape.closePath();

    const pWallGeom = new THREE.ExtrudeGeometry(paraShape, {
      depth: 0.52,
      bevelEnabled: false,
    });
    pWallGeom.translate(0, 0, -0.26);
    pWallGeom.rotateY(Math.PI * 0.5);

    // 4. Arched beveled stone coping following crown(z)
    const copeExtra = 0.09;
    const copeLen = lengthZ + copeExtra * 2;
    const copeShape = new THREE.Shape();
    for (let i = 0; i <= segs; i++) {
      const sx = -halfLen - copeExtra + (i / segs) * copeLen;
      const topY = crownOffset(sx) + 0.96;
      if (i === 0) copeShape.moveTo(sx, topY);
      else copeShape.lineTo(sx, topY);
    }
    for (let i = segs; i >= 0; i--) {
      const sx = -halfLen - copeExtra + (i / segs) * copeLen;
      copeShape.lineTo(sx, crownOffset(sx) + 0.81);
    }
    copeShape.closePath();

    const pCopeGeom = new THREE.ExtrudeGeometry(copeShape, {
      depth: 0.62,
      bevelEnabled: false,
    });
    pCopeGeom.translate(0, 0, -0.31);
    pCopeGeom.rotateY(Math.PI * 0.5);

    // Sculpted moss blankets clinging along both arched bridge parapets
    const mParts: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const zOff = (i - 1) * 2.55;
        const mp = buildMossBlanketGeometry(0.58, 2.2, 0.09, 0.14, 150 + side * 13 + i * 19);
        mp.translate(side * (widthX * 0.5 - 0.28), crownOffset(zOff) + 0.96, zOff);
        mParts.push(mp);
      }
    }
    const mergedMoss = mergeGeometries(mParts, false);
    mParts.forEach((p) => p.dispose());

    // Wet mossy cascade boulders protruding from the rushing creek bed upstream & downstream
    const rng = createRng(6041);
    const bParts: THREE.BufferGeometry[] = [];
    const boulderXs = [-24, -19.5, -15.5, -12.2, -9.2, 1.4, 4.6, 8.8, 13.5, 18.2, 24.0];
    boulderXs.forEach((bx, bi) => {
      const cz = getCreekCenterZ(bx) + (rng() - 0.5) * 2.4;
      const rx = 0.55 + rng() * 0.65;
      const ry = 0.42 + rng() * 0.36;
      const rz = 0.5 + rng() * 0.55;
      const bg = buildCleavedGraniteGeometry({
        rx,
        ry,
        rz,
        detail: 2,
        seed: 640 + bi * 17,
        flatBottom: -ry * 0.8,
        autoPlaneCount: 8,
        mossThresholdY: ry * 0.25,
        mossStrength: 0.78,
        wetBaseY: 0.08,
        uvScale: 0.72,
      });
      bg.rotateY(rng() * Math.PI * 2);
      bg.translate(bx, 6.55 + (rng() - 0.3) * 0.28, cz);
      bParts.push(bg);
    });
    const mergedCreekBoulders = mergeGeometries(bParts, false);
    bParts.forEach((p) => p.dispose());

    const graniteTex = createGraniteRockTexture(2);
    return {
      archBodyGeom: bodyGeom,
      deckGeom: dGeom,
      stringcourseGeom: scGeom,
      parapetWallGeom: pWallGeom,
      parapetCopingGeom: pCopeGeom,
      parapetMossGeom: mergedMoss,
      creekBouldersGeom: mergedCreekBoulders,
      // Larger-course darker damp granite on the lower spandrel/vault so it reads distinct from upper parapet
      vaultMasonryMat: createBdToonMaterial('#5c6664', {
        textureKind: 'masonry',
        textureRepeat: [0.55, 0.55],
        rimColor: '#7a888b',
        rimStrength: 0.14,
      }),
      masonryMat: createBdToonMaterial('#7f8682', {
        textureKind: 'masonry',
        textureRepeat: [0.75, 0.75],
        rimColor: '#95a3a5',
        rimStrength: 0.16,
      }),
      darkStoneMat: createBdToonMaterial('#474f52', {
        textureKind: 'granite',
        textureRepeat: [0.85, 0.85],
      }),
      graniteMat: new THREE.MeshToonMaterial({
        color: new THREE.Color('#ffffff'),
        map: graniteTex,
        bumpMap: graniteTex,
        bumpScale: 0.06,
        gradientMap: createToonGradientTexture(),
        vertexColors: true,
        fog: true,
      }),
      mossMat: new THREE.MeshToonMaterial({
        color: new THREE.Color('#ffffff'),
        map: createCrosshatchTexture(2),
        gradientMap: createToonGradientTexture(),
        vertexColors: true,
        fog: true,
      }),
      ironMat: createBdToonMaterial('#1e2428', { rimColor: '#728288', rimStrength: 0.16 }),
      lanternGlowMat: createBdToonMaterial('#f7be5e', {
        emissive: '#e89635',
        emissiveIntensity: 2.5,
      }),
    };
  }, [bridgeDef, centerZ, deckY, widthX, lengthZ]);

  useEffect(() => {
    return () => {
      archBodyGeom.dispose();
      deckGeom.dispose();
      stringcourseGeom.dispose();
      parapetWallGeom.dispose();
      parapetCopingGeom.dispose();
      parapetMossGeom.dispose();
      creekBouldersGeom.dispose();
      vaultMasonryMat.dispose();
      masonryMat.dispose();
      darkStoneMat.dispose();
      graniteMat.dispose();
      mossMat.dispose();
      ironMat.dispose();
      lanternGlowMat.dispose();
    };
  }, [
    archBodyGeom,
    deckGeom,
    stringcourseGeom,
    parapetWallGeom,
    parapetCopingGeom,
    parapetMossGeom,
    creekBouldersGeom,
    vaultMasonryMat,
    masonryMat,
    darkStoneMat,
    graniteMat,
    mossMat,
    ironMat,
    lanternGlowMat,
  ]);

  useFrame(({ clock }) => {
    if (bridgeLanternRef.current) {
      const t = clock.elapsedTime;
      bridgeLanternRef.current.intensity = 3.0 + Math.sin(t * 6.8 + 0.9) * 0.38;
    }
  });

  // 17 snug radially aligned granite voussoirs tracing both East & West faces with inner edge flush at archR = 2.45
  const voussoirAngles = useMemo(
    () => Array.from({ length: 17 }, (_, i) => 0.32 + (i / 16) * (Math.PI - 0.64)),
    []
  );

  const halfW = widthX * 0.5;
  const halfL = lengthZ * 0.5;

  return (
    <group>
      {/* Stone Arch Bridge centered cleanly at BRIDGES[0] matching getBridgeDeckY (8.20m ends -> 8.48m arch crown) */}
      <group position={[centerX, deckY, centerZ]}>
        {/* Main extruded masonry vault body (recessed 8cm below deck slab — outline never fights carriageway) */}
        <mesh geometry={archBodyGeom} material={vaultMasonryMat} castShadow receiveShadow />
        <mesh geometry={archBodyGeom} material={outlineMat} scale={[1.007, 1.005, 1.004]} />

        {/* Projecting dark stone stringcourse / drip-ledge separating spandrel vault from upper parapet */}
        <mesh geometry={stringcourseGeom} material={darkStoneMat} castShadow receiveShadow />

        {/* Segmented arched flagstone bridge carriageway top slab (exact match to getBridgeDeckY) */}
        <mesh geometry={deckGeom} material={darkStoneMat} receiveShadow />

        {/* 17 snug radial arch voussoirs + outward-proud keystone (inner face flush at archR = 2.45, soffit y = 7.80m) */}
        {[-1, 1].map((side) => (
          <group key={side} position={[side * (halfW + 0.04), -2.85, 0]}>
            {voussoirAngles.map((ang, vi) => {
              const isKeystone = vi === 8;
              const radialH = isKeystone ? 0.52 : 0.38;
              const centerR = 2.45 + radialH * 0.5;
              const tangW = isKeystone ? 0.44 : 0.39;
              const depthX = isKeystone ? 0.24 : 0.16;
              return (
                <mesh
                  key={vi}
                  position={[0, Math.sin(ang) * centerR, Math.cos(ang) * centerR]}
                  rotation={[Math.PI * 0.5 - ang, 0, 0]}
                  material={isKeystone ? masonryMat : darkStoneMat}
                  castShadow
                  receiveShadow
                >
                  <boxGeometry args={[depthX, radialH, tangW]} />
                </mesh>
              );
            })}
          </group>
        ))}

        {/* Arched weathered stone parapets, beveled coping & deep flared entry end-piers */}
        {[-1, 1].map((side) => (
          <group key={side} position={[side * (halfW - 0.28), 0, 0]}>
            <mesh geometry={parapetWallGeom} material={masonryMat} castShadow receiveShadow />
            <mesh geometry={parapetCopingGeom} material={darkStoneMat} castShadow receiveShadow />
            {/* Flared stone entry end-piers seated deep (-3.6m) into banks */}
            {[-halfL + 0.24, halfL - 0.24].map((pz, pi) => (
              <group key={pi} position={[0, 0, pz]}>
                <mesh position={[0, -1.24, 0]} material={darkStoneMat} castShadow receiveShadow>
                  <boxGeometry args={[0.74, 4.72, 0.74]} />
                </mesh>
                <mesh position={[0, 1.18, 0]} material={masonryMat} castShadow>
                  <boxGeometry args={[0.84, 0.16, 0.84]} />
                </mesh>
              </group>
            ))}
          </group>
        ))}

        {/* Draped moss cushions along arched parapet coping */}
        <mesh geometry={parapetMossGeom} material={mossMat} receiveShadow />

        {/* Wrought-iron bridge lantern post on the north-east pier */}
        <group position={[halfW - 0.28, 1.26, -halfL + 0.24]}>
          <mesh position={[0, 0.88, 0]} material={ironMat} castShadow>
            <cylinderGeometry args={[0.045, 0.065, 1.76, 6]} />
          </mesh>
          <mesh position={[-0.26, 1.66, 0]} rotation={[0, 0, -0.14]} material={ironMat}>
            <boxGeometry args={[0.56, 0.055, 0.055]} />
          </mesh>
          <group position={[-0.5, 1.44, 0]}>
            <mesh position={[0, 0.14, 0]} material={ironMat}>
              <coneGeometry args={[0.16, 0.14, 6]} />
            </mesh>
            <mesh position={[0, -0.02, 0]} material={lanternGlowMat}>
              <cylinderGeometry args={[0.1, 0.085, 0.22, 6]} />
            </mesh>
            <mesh position={[0, -0.15, 0]} material={ironMat}>
              <cylinderGeometry args={[0.12, 0.095, 0.055, 6]} />
            </mesh>
            <pointLight
              ref={bridgeLanternRef}
              position={[0, -0.04, 0]}
              color="#eb9c38"
              intensity={3.0}
              distance={12}
              decay={1.65}
            />
          </group>
        </group>
      </group>

      {/* Wet mossy cascade boulders protruding from the rushing highland creek bed */}
      <mesh geometry={creekBouldersGeom} material={graniteMat} castShadow receiveShadow />
    </group>
  );
};

// ============================================================================
// 4. TUMULUS DES LANDES & MEGALITHIC STONE CIRCLE (modeled after ritual-menhir.jpeg!)
// ============================================================================

const BarrowTumulusAndCircle: React.FC<{ outlineMat: THREE.MeshBasicMaterial }> = ({
  outlineMat,
}) => {
  const barrow = WORLD_LANDMARKS.barrowTumulus;
  const barrowY = useMemo(() => getTerrainHeight(barrow.x, barrow.z), [barrow.x, barrow.z]);

  const mistRefs = useRef<Array<THREE.Mesh | null>>([]);
  const fireflyRefs = useRef<Array<THREE.Mesh | null>>([]);
  const portalLightRef = useRef<THREE.PointLight>(null);

  const {
    moundGeom,
    portalStoneGeom,
    portalMossGeom,
    stoneCircleGeoms,
    trilithonGeom,
    moundMat,
    stoneMat,
    mossMat,
    mistMats,
    fireflyMat,
    fireflies,
  } = useMemo(() => {
    const rng = createRng(4419);

    // 1. Broad rounded turf-and-heather covered Celtic Barrow Mound (radius ~5.9m, height ~3.35m)
    const mGeom = new THREE.SphereGeometry(1.0, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.58);
    const pos = mGeom.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const cEarth = new THREE.Color('#323927');
    const cTurf = new THREE.Color('#424e33');
    const cCrown = new THREE.Color('#56653f');
    const cHeather = new THREE.Color('#644b59');
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      let vx = pos.getX(i) * 5.95;
      let vy = pos.getY(i) * 3.35;
      let vz = pos.getZ(i) * 5.55;

      const ang = Math.atan2(vz, vx);
      const undul =
        Math.sin(ang * 3 + 0.6) * 0.22 +
        Math.cos(ang * 5 - 1.1) * 0.12 +
        Math.sin(vx * 0.65 + vz * 0.55) * 0.12;
      vx *= 1 + undul * 0.08;
      vz *= 1 + undul * 0.08;
      vy += undul * 0.26 * clamp(vy / 2.8, 0, 1);

      // Indent East entrance notch (+X, |z| < 2.2) cleanly so the stone tomb portal nestles inside!
      if (vx > 3.6 && Math.abs(vz) < 2.4 && vy < 2.35) {
        const notch = clamp((vx - 3.6) / 2.35, 0, 1) * (1 - clamp(Math.abs(vz) / 2.4, 0, 1));
        vx -= notch * 1.18;
      }

      pos.setXYZ(i, vx, vy - 0.45, vz);

      const hNorm = clamp(vy / 3.35, 0, 1);
      tmp.copy(cEarth).lerp(cTurf, clamp(hNorm * 1.6, 0, 1));
      if (hNorm > 0.58) tmp.lerp(cCrown, (hNorm - 0.58) * 1.45);
      const heath = smoothNoise(vx * 0.35 + 2.1, vz * 0.35 - 4.3);
      if (heath > 0.56 && hNorm > 0.22 && hNorm < 0.82) {
        tmp.lerp(cHeather, clamp((heath - 0.56) * 2.2, 0, 0.68));
      }
      cols[i * 3 + 0] = tmp.r;
      cols[i * 3 + 1] = tmp.g;
      cols[i * 3 + 2] = tmp.b;
    }
    mGeom.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    mGeom.computeVertexNormals();

    // 2. East-Facing Planar-Cleaved Granite Trilithon Tomb Portal & Retaining Curb Stones
    const portalParts: THREE.BufferGeometry[] = [];
    // Left & right portal orthostats
    for (const side of [-1, 1]) {
      const p = buildCleavedGraniteGeometry({
        rx: 0.58,
        ry: 1.05,
        rz: 0.56,
        detail: 2,
        seed: side < 0 ? 111 : 129,
        flatBottom: -1.0,
        planes: [
          { nx: 0, ny: 0, nz: -side, d: 0.36 },
          { nx: 1, ny: 0.08, nz: 0, d: 0.48 },
          { nx: -1, ny: 0.08, nz: 0, d: 0.48 },
          { nx: 0, ny: 1, nz: 0, d: 0.92 },
        ],
        mossThresholdY: 0.4,
        mossStrength: 0.72,
        uvScale: 0.65,
      });
      p.translate(5.15, 0.88, side * 1.08);
      portalParts.push(p);
    }

    // Massive horizontal cleaved granite portal lintel
    const lintel = buildCleavedGraniteGeometry({
      rx: 0.76,
      ry: 0.44,
      rz: 1.72,
      detail: 2,
      seed: 147,
      planes: [
        { nx: 0, ny: -1, nz: 0, d: 0.28 },
        { nx: 0, ny: 1, nz: 0.08, d: 0.34 },
        { nx: 1, ny: 0.14, nz: 0, d: 0.62 },
        { nx: -1, ny: 0.12, nz: 0, d: 0.62 },
        { nx: 0, ny: 0.2, nz: 1, d: 1.56 },
        { nx: 0, ny: 0.2, nz: -1, d: 1.56 },
      ],
      mossThresholdY: 0.12,
      mossStrength: 0.84,
      uvScale: 0.55,
    });
    lintel.translate(5.2, 2.02, 0);
    portalParts.push(lintel);

    // Retaining stone curb boulders flanking the tumulus entrance (exact ritual-menhir.jpeg detail!)
    for (let k = 0; k < 10; k++) {
      const a = -1.2 + (k / 9) * 2.4;
      if (Math.abs(a) < 0.26) continue;
      const curb = buildCleavedGraniteGeometry({
        rx: 0.48 + rng() * 0.24,
        ry: 0.34 + rng() * 0.18,
        rz: 0.46 + rng() * 0.22,
        detail: 2,
        seed: 165 + k * 11,
        flatBottom: -0.32,
        autoPlaneCount: 7,
        mossThresholdY: 0.1,
        mossStrength: 0.76,
        uvScale: 0.85,
      });
      curb.rotateY(a);
      curb.translate(Math.cos(a) * 5.65, 0.22, Math.sin(a) * 5.25);
      portalParts.push(curb);
    }
    const mergedPortal = mergeGeometries(portalParts, false);
    portalParts.forEach((p) => p.dispose());

    const pMoss = buildMossBlanketGeometry(1.18, 3.1, 0.16, 0.24, 198.4);
    pMoss.translate(5.16, 2.34, 0);

    const scGeoms = BARROW_STANDING_STONES.map((st) => {
      const wx = barrow.x + st.dx;
      const wz = barrow.z + st.dz;
      const wy = getTerrainHeight(wx, wz) - barrowY;
      const halfH = st.h * 0.5;
      const g = buildCleavedGraniteGeometry({
        rx: st.rx,
        ry: halfH + 0.3,
        rz: st.rz,
        detail: 2,
        seed: st.seed,
        wedgeSlopeX: (rng() - 0.5) * 0.2,
        planes: [
          { nx: 0.94, ny: 0.24, nz: 0.12, d: st.rx * 0.78 },
          { nx: -0.94, ny: 0.26, nz: -0.1, d: st.rx * 0.78 },
          { nx: 0.1, ny: 0.22, nz: 0.95, d: st.rz * 0.76 },
          { nx: -0.12, ny: 0.24, nz: -0.94, d: st.rz * 0.76 },
          { nx: 0.35, ny: 0.92, nz: 0.12, d: halfH * 0.92 },
        ],
        mossThresholdY: halfH * 0.38,
        mossStrength: 0.78,
        uvScale: 0.48,
      });
      g.rotateY(st.ry);
      g.rotateZ((rng() - 0.5) * 0.08);
      g.translate(st.dx, wy + halfH - 0.18, st.dz);
      return g;
    });

    // 4. Dramatic Western Granite Trilithon Arch (single source of truth with worldColliders.ts)
    const { triX, triZ, rotationY: triRotY, pillarOffsetX } = BARROW_TRILITHON;
    const triBaseY = getTerrainHeight(barrow.x + triX, barrow.z + triZ) - barrowY;
    const triParts: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const col = buildCleavedGraniteGeometry({
        rx: 0.56,
        ry: 1.75,
        rz: 0.52,
        detail: 2,
        seed: side < 0 ? 283 : 293,
        flatBottom: -1.7,
        planes: [
          { nx: 1, ny: 0.14, nz: 0, d: 0.46 },
          { nx: -1, ny: 0.14, nz: 0, d: 0.46 },
          { nx: 0, ny: 0.14, nz: 1, d: 0.42 },
          { nx: 0, ny: 0.14, nz: -1, d: 0.42 },
          { nx: 0, ny: 1, nz: 0, d: 1.56 },
        ],
        mossThresholdY: 0.7,
        mossStrength: 0.72,
        uvScale: 0.5,
      });
      col.translate(side * pillarOffsetX, 1.55, 0);
      triParts.push(col);
    }
    const triCap = buildCleavedGraniteGeometry({
      rx: 1.98,
      ry: 0.44,
      rz: 0.68,
      detail: 2,
      seed: 307,
      planes: [
        { nx: 0, ny: -1, nz: 0, d: 0.3 },
        { nx: 0, ny: 1, nz: 0.08, d: 0.34 },
        { nx: 1, ny: 0.2, nz: 0, d: 1.82 },
        { nx: -1, ny: 0.2, nz: 0, d: 1.82 },
        { nx: 0, ny: 0.1, nz: 1, d: 0.56 },
        { nx: 0, ny: 0.1, nz: -1, d: 0.56 },
      ],
      mossThresholdY: 0.12,
      mossStrength: 0.85,
      uvScale: 0.48,
    });
    triCap.translate(0, 3.24, 0);
    triParts.push(triCap);
    const mergedTri = mergeGeometries(triParts, false);
    mergedTri.rotateY(triRotY);
    mergedTri.translate(triX, triBaseY - 0.12, triZ);
    triParts.forEach((p) => p.dispose());

    const graniteTex = createGraniteRockTexture(2);
    const sMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#ffffff'),
      map: graniteTex,
      bumpMap: graniteTex,
      bumpScale: 0.06,
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });

    const mMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#ffffff'),
      map: createCrosshatchTexture(5),
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });

    const msMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#ffffff'),
      map: createCrosshatchTexture(2),
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });

    const gMistMats = [
      createMistShaderMaterial(3.2, 0.36, '#62c4ba'),
      createMistShaderMaterial(6.8, 0.28, '#55a2a0'),
      createMistShaderMaterial(11.4, 0.24, '#70bab4'),
    ];

    const fList = Array.from({ length: 12 }, (_, idx) => ({
      angle: (idx / 12) * Math.PI * 2,
      radius: 1.6 + rng() * 5.2,
      baseY: 0.7 + rng() * 2.8,
      speed: 0.35 + rng() * 0.42,
      phase: rng() * Math.PI * 2,
    }));

    return {
      moundGeom: mGeom,
      portalStoneGeom: mergedPortal,
      portalMossGeom: pMoss,
      stoneCircleGeoms: scGeoms,
      trilithonGeom: mergedTri,
      moundMat: mMat,
      stoneMat: sMat,
      mossMat: msMat,
      mistMats: gMistMats,
      fireflyMat: new THREE.MeshBasicMaterial({
        color: '#78f2e4',
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      fireflies: fList,
    };
  }, [barrow.x, barrow.z, barrowY]);

  useEffect(() => {
    return () => {
      moundGeom.dispose();
      portalStoneGeom.dispose();
      portalMossGeom.dispose();
      stoneCircleGeoms.forEach((g) => g.dispose());
      trilithonGeom.dispose();
      moundMat.dispose();
      stoneMat.dispose();
      mossMat.dispose();
      mistMats.forEach((m) => m.dispose());
      fireflyMat.dispose();
    };
  }, [
    moundGeom,
    portalStoneGeom,
    portalMossGeom,
    stoneCircleGeoms,
    trilithonGeom,
    moundMat,
    stoneMat,
    mossMat,
    mistMats,
    fireflyMat,
  ]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    for (let i = 0; i < mistMats.length; i++) {
      mistMats[i].uniforms.uTime.value = t * (0.85 + i * 0.22);
      const mesh = mistRefs.current[i];
      if (mesh) {
        mesh.position.y = (i === 0 ? 1.15 : i === 1 ? 3.55 : 2.35) + Math.sin(t * 0.7 + i * 1.9) * 0.22;
      }
    }

    if (portalLightRef.current) {
      portalLightRef.current.intensity = 3.2 + Math.sin(t * 2.2) * 0.65;
    }

    for (let i = 0; i < fireflies.length; i++) {
      const fMesh = fireflyRefs.current[i];
      if (!fMesh) continue;
      const f = fireflies[i];
      const a = f.angle + t * f.speed;
      const y = f.baseY + Math.sin(t * 1.6 + f.phase) * 0.42;
      fMesh.position.set(2.4 + Math.cos(a) * f.radius, y, Math.sin(a) * f.radius);
      const sc = 0.032 + Math.sin(t * 3.4 + f.phase) * 0.012;
      fMesh.scale.setScalar(Math.max(0.014, sc));
    }
  });

  return (
    <group position={[barrow.x, barrowY, barrow.z]}>
      {/* Broad rounded turf-and-heather covered Celtic Barrow Mound */}
      <mesh geometry={moundGeom} material={moundMat} castShadow receiveShadow />

      {/* Deep dark burial chamber cavity recessed behind east portal */}
      <mesh position={[4.75, 0.92, 0]} rotation={[0, Math.PI * 0.5, 0]}>
        <planeGeometry args={[1.65, 1.85]} />
        <meshBasicMaterial color="#091316" />
      </mesh>

      {/* East-facing cleaved granite Trilithon Tomb Portal & retaining curb boulders */}
      <mesh geometry={portalStoneGeom} material={stoneMat} castShadow receiveShadow />
      <mesh geometry={portalStoneGeom} material={outlineMat} scale={[1.008, 1.01, 1.008]} />
      <mesh geometry={portalMossGeom} material={mossMat} receiveShadow />

      {/* 8 Tall Planar-Cleaved Standing Stones (`cromlech`) */}
      {stoneCircleGeoms.map((g, idx) => (
        <group key={idx}>
          <mesh geometry={g} material={stoneMat} castShadow receiveShadow />
          <mesh geometry={g} material={outlineMat} scale={[1.012, 1.006, 1.012]} />
        </group>
      ))}

      {/* Dramatic Western Granite Trilithon Arch */}
      <mesh geometry={trilithonGeom} material={stoneMat} castShadow receiveShadow />
      <mesh geometry={trilithonGeom} material={outlineMat} scale={[1.008, 1.006, 1.008]} />

      {/* Curling Pale-Cyan Annwn Mist Plumes escaping portal & cresting the barrow mound */}
      <mesh
        ref={(el) => {
          mistRefs.current[0] = el;
        }}
        position={[5.55, 1.15, 0]}
        rotation={[0, Math.PI * 0.5, 0]}
        material={mistMats[0]}
        renderOrder={4}
      >
        <planeGeometry args={[3.4, 2.2]} />
      </mesh>
      <mesh
        ref={(el) => {
          mistRefs.current[1] = el;
        }}
        position={[0.6, 3.55, 0.2]}
        rotation={[0, 0.42, 0]}
        material={mistMats[1]}
        renderOrder={4}
      >
        <planeGeometry args={[8.5, 4.4]} />
      </mesh>
      <mesh
        ref={(el) => {
          mistRefs.current[2] = el;
        }}
        position={[3.4, 2.35, -0.4]}
        rotation={[0, -0.58, 0]}
        material={mistMats[2]}
        renderOrder={4}
      >
        <planeGeometry args={[6.2, 3.4]} />
      </mesh>

      {/* Subtle ghostly cyan Annwn fireflies drifting around the stone circle */}
      {fireflies.map((_, idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            fireflyRefs.current[idx] = el;
          }}
          material={fireflyMat}
        >
          <octahedronGeometry args={[1, 0]} />
        </mesh>
      ))}

      <pointLight
        ref={portalLightRef}
        position={[5.85, 1.15, 0]}
        color="#52d2c6"
        intensity={3.2}
        distance={13}
        decay={1.8}
      />
    </group>
  );
};

// ============================================================================
// 5. 2 NEW COUNTRYSIDE LORE STELES (`stele_hamlet` & `stele_barrow`)
// ============================================================================

const CountrysideLoreSteles: React.FC<{ outlineMat: THREE.MeshBasicMaterial }> = ({
  outlineMat,
}) => {
  const readSteles = useGameStore((s) => s.readSteles);

  const glyphMatRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const haloMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);

  const countrysideSteles = useMemo(
    () =>
      LORE_STELES.filter((st) => st.id === 'stele_hamlet' || st.id === 'stele_barrow'),
    []
  );

  const { steleItems, stoneMat, mossMat, glyphTex } = useMemo(() => {
    const items = countrysideSteles.map((st, idx) => {
      const groundY = getTerrainHeight(st.x, st.z);
      const isHamlet = st.id === 'stele_hamlet';

      const slabGeom = buildCleavedGraniteGeometry({
        rx: isHamlet ? 0.44 : 0.48,
        ry: isHamlet ? 0.68 : 0.64,
        rz: 0.24,
        detail: 2,
        seed: isHamlet ? 1123 : 1151,
        flatBottom: -0.62,
        planes: [
          { nx: 0, ny: 0.1, nz: 1, d: 0.16 },
          { nx: 0, ny: 0.1, nz: -1, d: 0.2 },
          { nx: 0.96, ny: 0.24, nz: 0.08, d: 0.38 },
          { nx: -0.96, ny: 0.24, nz: -0.06, d: 0.38 },
          { nx: 0.14, ny: 0.98, nz: 0.08, d: 0.58 },
        ],
        mossThresholdY: 0.2,
        mossStrength: 0.8,
        uvScale: 0.92,
      });

      const baseParts: THREE.BufferGeometry[] = [];
      [
        [-0.36, 0.04, 0.16, 0.28, 0.16, 0.24],
        [0.36, 0.05, 0.14, 0.28, 0.17, 0.24],
        [0, 0.04, -0.22, 0.38, 0.18, 0.26],
      ].forEach(([bx, by, bz, rx, ry, rz], ci) => {
        const bg = buildCleavedGraniteGeometry({
          rx,
          ry,
          rz,
          detail: 2,
          seed: 1200 + idx * 29 + ci * 11,
          flatBottom: -ry * 0.8,
          autoPlaneCount: 7,
          mossThresholdY: ry * 0.15,
          mossStrength: 0.72,
          uvScale: 1.0,
        });
        bg.rotateY(ci * 1.1);
        bg.translate(bx, by, bz);
        baseParts.push(bg);
      });
      const baseGeom = mergeGeometries(baseParts, false);
      baseParts.forEach((p) => p.dispose());

      const mossCapGeom = buildMossBlanketGeometry(0.72, 0.42, 0.09, 0.15, 1270 + idx * 19);

      // Face naturally toward player spawn / country trail
      const facingYaw = isHamlet ? 1.12 : 0.88;

      return {
        def: st,
        isHamlet,
        y: groundY - 0.1,
        yaw: facingYaw,
        slabGeom,
        baseGeom,
        mossCapGeom,
        phase: idx * 2.4 + 0.9,
      };
    });

    const sMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'granite',
      textureRepeat: 2,
      rimColor: '#92b0a8',
      rimStrength: 0.2,
    });
    const mMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#ffffff'),
      map: createCrosshatchTexture(2),
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });

    return {
      steleItems: items,
      stoneMat: sMat,
      mossMat: mMat,
      glyphTex: getLoreSteleGlyphTexture(),
    };
  }, [countrysideSteles]);

  useEffect(() => {
    return () => {
      steleItems.forEach((it) => {
        it.slabGeom.dispose();
        it.baseGeom.dispose();
        it.mossCapGeom.dispose();
      });
      stoneMat.dispose();
      mossMat.dispose();
    };
  }, [steleItems, stoneMat, mossMat]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    for (let i = 0; i < steleItems.length; i++) {
      const it = steleItems[i];
      const isRead = readSteles.includes(it.def.id);
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.35 + it.phase);

      const gMat = glyphMatRefs.current[i];
      if (gMat) {
        gMat.emissiveIntensity = isRead ? 0.24 + pulse * 0.08 : 1.08 + pulse * 0.52;
        gMat.opacity = isRead ? 0.6 : 0.96;
      }

      const hMat = haloMatRefs.current[i];
      if (hMat) {
        hMat.opacity = isRead ? 0.07 : 0.26 + pulse * 0.14;
      }
    }
  });

  return (
    <group>
      {steleItems.map((it, idx) => (
        <group key={it.def.id} position={[it.def.x, it.y, it.def.z]} rotation={[0, it.yaw, 0]}>
          <mesh geometry={it.baseGeom} material={stoneMat} castShadow receiveShadow />
          <group position={[0, 0.62, 0]}>
            <mesh geometry={it.slabGeom} material={stoneMat} castShadow receiveShadow />
            <mesh geometry={it.slabGeom} material={outlineMat} scale={[1.028, 1.016, 1.028]} />
            <mesh position={[0, 0.54, -0.02]} geometry={it.mossCapGeom} material={mossMat} receiveShadow />
            <mesh position={[0, 0.02, 0.175]} rotation={[-0.08, 0, 0]}>
              <planeGeometry args={[0.46, 0.82]} />
              <meshStandardMaterial
                ref={(el) => {
                  glyphMatRefs.current[idx] = el;
                }}
                map={glyphTex}
                emissiveMap={glyphTex}
                color="#ecd38d"
                emissive="#c9a85c"
                emissiveIntensity={1.3}
                transparent
                opacity={0.96}
                alphaTest={0.08}
                depthWrite={false}
                roughness={0.46}
              />
            </mesh>
          </group>
          <mesh position={[0, 0.16, 0.12]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.52, 0.72, 24]} />
            <meshBasicMaterial
              ref={(el) => {
                haloMatRefs.current[idx] = el;
              }}
              color="#9be0d4"
              transparent
              opacity={0.3}
              side={THREE.DoubleSide}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
};

// ============================================================================
// 5B. V13 WAYSIDE CURSED STONES & MINIATURE DOLMENS (8 Finistère Sites)
// ============================================================================

const WAYSIDE_CULL_DIST_SQ = 110.0 * 110.0;

function buildTerrainHuggingRingGeometry(
  cx: number,
  cz: number,
  baseY: number,
  innerR: number,
  outerR: number,
  segments = 64
): THREE.BufferGeometry {
  const cols = segments + 1;
  const positions = new Float32Array(cols * 2 * 3);
  const uvs = new Float32Array(cols * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const ang = u * Math.PI * 2;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);

    const ix = cosA * innerR;
    const iz = sinA * innerR;
    const iy = getTerrainHeight(cx + ix, cz + iz) - baseY + 0.09;

    const ox = cosA * outerR;
    const oz = sinA * outerR;
    const oy = getTerrainHeight(cx + ox, cz + oz) - baseY + 0.09;

    const v0 = i * 2;
    const v1 = v0 + 1;

    positions[v0 * 3] = ix;
    positions[v0 * 3 + 1] = iy;
    positions[v0 * 3 + 2] = iz;
    uvs[v0 * 2] = u;
    uvs[v0 * 2 + 1] = 0.0;

    positions[v1 * 3] = ox;
    positions[v1 * 3 + 1] = oy;
    positions[v1 * 3 + 2] = oz;
    uvs[v1 * 2] = u;
    uvs[v1 * 2 + 1] = 1.0;

    if (i < segments) {
      const a = v0;
      const b = v1;
      const c = v0 + 2;
      const d = v0 + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWaysideMonolithGeometry(seed: number): THREE.BufferGeometry {
  const raw = new THREE.CylinderGeometry(0.28, 0.72, 3.15, 7, 4, false);
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i) + 1.42; // sink base -0.15m into terrain
    let z = pos.getZ(i);
    const hT = clamp((y + 0.15) / 3.15, 0, 1);
    const chisel =
      Math.sin(x * 4.3 + y * 2.1 + seed) * 0.065 +
      Math.cos(z * 5.1 - y * 2.7 + seed * 1.4) * 0.055;
    x = x * (0.94 + Math.sin(hT * 3.14) * 0.08) + chisel * 0.85;
    z = z * 0.68 + chisel * 0.55;
    if (hT > 0.86) {
      y += Math.sin(x * 3.7 + seed) * 0.14;
    }
    pos.setXYZ(i, x, y, z);

    const moss = clamp(1.0 - (hT - 0.18) / 0.45, 0, 1) * 0.38;
    const tone = 0.68 + (Math.sin(x * 3.1 + y * 2.3 + seed) * 0.06);
    cols[i * 3] = tone * (1 - moss) + 0.34 * moss;
    cols[i * 3 + 1] = tone * (1 - moss) + 0.46 * moss;
    cols[i * 3 + 2] = tone * (1 - moss) + 0.31 * moss;
  }

  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}

function createWaysideWarningRingMaterial(phase: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPhase: { value: phase },
      uPurified: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPhase;
      uniform float uPurified;
      varying vec2 vUv;

      void main() {
        float ang = vUv.x * 6.2831853;
        float radialIn = smoothstep(0.0, 0.28, vUv.y);
        float radialOut = 1.0 - smoothstep(0.72, 1.0, vUv.y);
        float radialBand = radialIn * radialOut;

        float runeTicks = 0.5 + 0.5 * sin(ang * 24.0 + uTime * 1.35 + uPhase);
        float runeBreaks = smoothstep(0.28, 0.72, 0.5 + 0.5 * sin(ang * 12.0 - uTime * 0.85 + uPhase));
        float pulse = 0.72 + 0.28 * sin(uTime * 2.4 + uPhase);

        vec3 violetCol = vec3(0.62, 0.34, 1.0);
        vec3 cyanCol = vec3(0.26, 0.94, 1.0);
        vec3 cursedCol = mix(violetCol, cyanCol, runeTicks * 0.72 + runeBreaks * 0.28);

        float alpha = radialBand * (0.36 + runeTicks * 0.38 + runeBreaks * 0.26) * pulse * (1.0 - uPurified);
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(cursedCol * 1.25, clamp(alpha, 0.0, 0.92));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function createWaysideBaseGlowMaterial(phase: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPhase: { value: phase },
      uPurified: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPhase;
      uniform float uPurified;
      varying vec2 vUv;

      void main() {
        float radialIn = smoothstep(0.0, 0.35, vUv.y);
        float radialOut = 1.0 - smoothstep(0.65, 1.0, vUv.y);
        float band = radialIn * radialOut;
        float pulse = 0.8 + 0.2 * sin(uTime * 1.6 + uPhase);
        vec3 cursedCol = vec3(0.45, 0.32, 0.95);
        vec3 calmCol = mix(vec3(0.42, 0.74, 0.44), vec3(0.95, 0.74, 0.36), 0.5 + 0.5 * sin(vUv.x * 18.8495 + uTime * 0.7));
        vec3 col = mix(cursedCol, calmCol, uPurified);
        float alpha = band * mix(0.24, 0.48, uPurified) * pulse;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.65));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

interface WaysideSiteRenderItem {
  def: WaysideSiteDef;
  baseY: number;
  phase: number;
  yaw: number;
  warnRingGeom: THREE.BufferGeometry;
  baseRingGeom: THREE.BufferGeometry;
  warnRingMat: THREE.ShaderMaterial;
  baseRingMat: THREE.ShaderMaterial;
  monolithGeom: THREE.BufferGeometry | null;
}

const WaysideCursedSites: React.FC<{ outlineMat: THREE.MeshBasicMaterial }> = ({ outlineMat }) => {
  const purifiedWaysides = useGameStore((s) => s.purifiedWaysides);
  const groupRefs = useRef<Array<THREE.Group | null>>([]);
  const runeMatRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const runeBackMatRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const lanternMatRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const lanternFlameRefs = useRef<Array<THREE.Mesh | null>>([]);
  const tmpColorA = useRef(new THREE.Color());
  const tmpColorB = useRef(new THREE.Color());

  const shared = useMemo(() => {
    const gTex = createGraniteRockTexture(2);
    const stoneMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#c8c4b8'),
      map: gTex,
      bumpMap: gTex,
      bumpScale: 0.07,
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });
    const rubbleGeom = buildCleavedGraniteGeometry({
      rx: 0.46,
      ry: 0.28,
      rz: 0.42,
      detail: 1,
      seed: 4409,
      flatBottom: -0.18,
      autoPlaneCount: 7,
      mossThresholdY: 0.06,
      mossStrength: 0.85,
      uvScale: 0.9,
    });
    const orthostatGeom = buildCleavedGraniteGeometry({
      rx: 0.44,
      ry: 1.02,
      rz: 0.34,
      detail: 1,
      seed: 4481,
      flatBottom: -0.95,
      autoPlaneCount: 8,
      mossThresholdY: 0.24,
      mossStrength: 0.65,
      uvScale: 0.72,
    });
    const capstoneGeom = buildCleavedGraniteGeometry({
      rx: 1.56,
      ry: 0.38,
      rz: 1.24,
      detail: 2,
      seed: 4519,
      planes: [
        { nx: 0, ny: 1, nz: 0, d: 0.28 },
        { nx: 0, ny: -1, nz: 0, d: 0.24 },
        { nx: 0.94, ny: 0.26, nz: 0.12, d: 1.38 },
        { nx: -0.92, ny: 0.24, nz: -0.18, d: 1.35 },
        { nx: 0.16, ny: 0.25, nz: 0.92, d: 1.08 },
        { nx: -0.14, ny: 0.28, nz: -0.94, d: 1.1 },
      ],
      mossThresholdY: 0.12,
      mossStrength: 0.92,
      uvScale: 0.6,
    });
    const cairnStoneGeom = buildCleavedGraniteGeometry({
      rx: 0.24,
      ry: 0.12,
      rz: 0.22,
      detail: 1,
      seed: 4567,
      flatBottom: -0.1,
      autoPlaneCount: 6,
      mossThresholdY: 0.04,
      mossStrength: 0.6,
      uvScale: 1.1,
    });
    const mossCapGeom = buildMossBlanketGeometry(0.95, 0.76, 0.12, 0.14, 4603);
    const mossMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#4b663f'),
      gradientMap: createToonGradientTexture(),
      fog: true,
    });
    const ironMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#24292e'),
      gradientMap: createToonGradientTexture(),
      fog: true,
    });
    const flameGeom = new THREE.OctahedronGeometry(0.095, 0);
    flameGeom.scale(0.68, 1.45, 0.68);
    const glyphTex = getLoreSteleGlyphTexture();

    const items: WaysideSiteRenderItem[] = WAYSIDE_SITES.map((def, idx) => {
      const baseY = getTerrainHeight(def.x, def.z);
      const phase = idx * 1.17;
      return {
        def,
        baseY,
        phase,
        yaw: def.stageYaw + Math.PI * 0.5,
        warnRingGeom: buildTerrainHuggingRingGeometry(
          def.x,
          def.z,
          baseY,
          4.65,
          5.05,
          64
        ),
        baseRingGeom: buildTerrainHuggingRingGeometry(
          def.x,
          def.z,
          baseY,
          def.kind === 'petit_dolmen' ? 1.48 : 0.92,
          def.kind === 'petit_dolmen' ? 2.15 : 1.62,
          36
        ),
        warnRingMat: createWaysideWarningRingMaterial(phase),
        baseRingMat: createWaysideBaseGlowMaterial(phase),
        monolithGeom:
          def.kind === 'pierre_maudite'
            ? buildWaysideMonolithGeometry(3100 + idx * 131)
            : null,
      };
    });

    return {
      stoneMat,
      rubbleGeom,
      orthostatGeom,
      capstoneGeom,
      cairnStoneGeom,
      mossCapGeom,
      mossMat,
      ironMat,
      flameGeom,
      glyphTex,
      items,
    };
  }, []);

  useEffect(() => {
    return () => {
      shared.stoneMat.dispose();
      shared.rubbleGeom.dispose();
      shared.orthostatGeom.dispose();
      shared.capstoneGeom.dispose();
      shared.cairnStoneGeom.dispose();
      shared.mossCapGeom.dispose();
      shared.mossMat.dispose();
      shared.ironMat.dispose();
      shared.flameGeom.dispose();
      shared.items.forEach((it) => {
        it.warnRingGeom.dispose();
        it.baseRingGeom.dispose();
        it.warnRingMat.dispose();
        it.baseRingMat.dispose();
        if (it.monolithGeom) it.monolithGeom.dispose();
      });
    };
  }, [shared]);

  useFrame(({ clock, camera }) => {
    const t = clock.elapsedTime;
    const cx = camera.position.x;
    const cz = camera.position.z;

    for (let i = 0; i < shared.items.length; i++) {
      const it = shared.items[i];
      const grp = groupRefs.current[i];
      if (!grp) continue;

      const dx = cx - it.def.x;
      const dz = cz - it.def.z;
      if (dx * dx + dz * dz > WAYSIDE_CULL_DIST_SQ) {
        grp.visible = false;
        continue;
      }
      grp.visible = true;

      const isPurified = purifiedWaysides.includes(it.def.id);
      const purVal = isPurified ? 1.0 : 0.0;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.6 + it.phase);

      it.warnRingMat.uniforms.uTime.value = t;
      it.warnRingMat.uniforms.uPurified.value = purVal;
      it.baseRingMat.uniforms.uTime.value = t;
      it.baseRingMat.uniforms.uPurified.value = purVal;

      const rFront = runeMatRefs.current[i];
      const rBack = runeBackMatRefs.current[i];
      if (isPurified) {
        tmpColorA.current.setHex(0x88c488);
        tmpColorB.current.setHex(0xe8b85c);
      } else {
        tmpColorA.current.setHex(0x9b5cff);
        tmpColorB.current.setHex(0x4cf2ff);
      }
      const emMix = isPurified ? 0.45 + pulse * 0.25 : pulse;
      const emInt = isPurified ? 0.55 + pulse * 0.22 : 1.25 + pulse * 0.72;
      if (rFront) {
        rFront.color.copy(tmpColorB.current);
        rFront.emissive.copy(tmpColorA.current).lerp(tmpColorB.current, emMix);
        rFront.emissiveIntensity = emInt;
      }
      if (rBack) {
        rBack.color.copy(tmpColorB.current);
        rBack.emissive.copy(tmpColorA.current).lerp(tmpColorB.current, emMix);
        rBack.emissiveIntensity = emInt;
      }

      const lMat = lanternMatRefs.current[i];
      if (lMat) {
        lMat.emissiveIntensity = isPurified ? 1.45 + pulse * 0.45 : 0.0;
      }
      const flame = lanternFlameRefs.current[i];
      if (flame) {
        flame.visible = isPurified;
        if (isPurified) {
          const sc = 0.92 + Math.sin(t * 7.5 + it.phase) * 0.14;
          flame.scale.set(sc, sc * (1.05 + Math.cos(t * 9.2 + it.phase) * 0.12), sc);
        }
      }
    }
  });

  return (
    <group name="wayside_cursed_sites">
      {shared.items.map((it, idx) => {
        const isDolmen = it.def.kind === 'petit_dolmen';
        return (
          <group
            key={it.def.id}
            ref={(el) => {
              groupRefs.current[idx] = el;
            }}
            position={[it.def.x, it.baseY, it.def.z]}
            visible={false}
          >
            {/* Terrain-hugging 5m cursed warning rune ring */}
            <mesh geometry={it.warnRingGeom} material={it.warnRingMat} renderOrder={2} />
            {/* Terrain-hugging soft moss-gold base ring */}
            <mesh geometry={it.baseRingGeom} material={it.baseRingMat} renderOrder={2} />

            <group rotation={[0, it.yaw, 0]}>
              {!isDolmen && it.monolithGeom ? (
                /* Pierre Maudite: jagged standing runestone monolith + carved rune strips + base rubble */
                <>
                  <mesh geometry={it.monolithGeom} material={shared.stoneMat} castShadow receiveShadow />
                  <mesh geometry={it.monolithGeom} material={outlineMat} scale={[1.035, 1.015, 1.045]} />
                  {/* Front & back carved rune strips */}
                  {[-1, 1].map((side) => (
                    <mesh
                      key={side}
                      position={[0, 1.45, side * 0.36]}
                      rotation={[side === 1 ? -0.08 : 0.08, side === 1 ? 0 : Math.PI, 0]}
                    >
                      <planeGeometry args={[0.28, 1.92]} />
                      <meshStandardMaterial
                        ref={(el) => {
                          if (side === 1) runeMatRefs.current[idx] = el;
                          else runeBackMatRefs.current[idx] = el;
                        }}
                        map={shared.glyphTex}
                        emissiveMap={shared.glyphTex}
                        color="#4cf2ff"
                        emissive="#9b5cff"
                        emissiveIntensity={1.5}
                        transparent
                        opacity={0.96}
                        alphaTest={0.08}
                        depthWrite={false}
                        roughness={0.4}
                      />
                    </mesh>
                  ))}
                  {/* Base moss rubble stones */}
                  {[
                    [-0.62, 0.04, 0.32, 0.4],
                    [0.58, 0.02, -0.28, 1.8],
                    [0.24, 0.06, 0.56, 2.9],
                  ].map(([rx, ry, rz, rYaw], ri) => (
                    <mesh
                      key={ri}
                      geometry={shared.rubbleGeom}
                      material={shared.stoneMat}
                      position={[rx, ry, rz]}
                      rotation={[0, rYaw, 0]}
                      scale={[0.85 + ri * 0.14, 0.72 + ri * 0.12, 0.8 + ri * 0.1]}
                      castShadow
                      receiveShadow
                    />
                  ))}
                </>
              ) : (
                /* Petit Dolmen: 3 mossy granite orthostats + tilted capstone slab + offering cairn + alcove lantern */
                <>
                  {/* Left & right upright orthostats + rear backstone */}
                  <mesh
                    geometry={shared.orthostatGeom}
                    material={shared.stoneMat}
                    position={[-0.92, 0.74, 0.08]}
                    rotation={[0.04, 0.18, -0.05]}
                    castShadow
                    receiveShadow
                  />
                  <mesh
                    geometry={shared.orthostatGeom}
                    material={outlineMat}
                    position={[-0.92, 0.74, 0.08]}
                    rotation={[0.04, 0.18, -0.05]}
                    scale={[1.04, 1.02, 1.05]}
                  />
                  <mesh
                    geometry={shared.orthostatGeom}
                    material={shared.stoneMat}
                    position={[0.92, 0.7, -0.04]}
                    rotation={[-0.03, -0.24, 0.06]}
                    castShadow
                    receiveShadow
                  />
                  <mesh
                    geometry={shared.orthostatGeom}
                    material={outlineMat}
                    position={[0.92, 0.7, -0.04]}
                    rotation={[-0.03, -0.24, 0.06]}
                    scale={[1.04, 1.02, 1.05]}
                  />
                  <mesh
                    geometry={shared.orthostatGeom}
                    material={shared.stoneMat}
                    position={[0.0, 0.64, -0.78]}
                    rotation={[-0.06, Math.PI * 0.5, 0.02]}
                    scale={[1.02, 0.92, 1.38]}
                    castShadow
                    receiveShadow
                  />
                  {/* Tilted weathered granite capstone slab + mossy blanket */}
                  <group position={[0.0, 1.66, -0.06]} rotation={[0.09, 0.08, -0.06]}>
                    <mesh geometry={shared.capstoneGeom} material={shared.stoneMat} castShadow receiveShadow />
                    <mesh geometry={shared.capstoneGeom} material={outlineMat} scale={[1.028, 1.045, 1.028]} />
                    <mesh
                      geometry={shared.mossCapGeom}
                      material={shared.mossMat}
                      position={[0.08, 0.31, -0.06]}
                      receiveShadow
                    />
                  </group>
                  {/* Rune glyph plaque inside rear alcove */}
                  <mesh position={[0, 0.88, -0.44]}>
                    <planeGeometry args={[0.42, 0.68]} />
                    <meshStandardMaterial
                      ref={(el) => {
                        runeMatRefs.current[idx] = el;
                      }}
                      map={shared.glyphTex}
                      emissiveMap={shared.glyphTex}
                      color="#4cf2ff"
                      emissive="#9b5cff"
                      emissiveIntensity={1.5}
                      transparent
                      opacity={0.95}
                      alphaTest={0.08}
                      depthWrite={false}
                      roughness={0.42}
                    />
                  </mesh>
                  {/* Stacked stone offering cairn beside front-right pillar */}
                  {[0, 1, 2, 3].map((ci) => (
                    <mesh
                      key={ci}
                      geometry={shared.cairnStoneGeom}
                      material={shared.stoneMat}
                      position={[1.18 + (ci % 2) * 0.02, 0.08 + ci * 0.14, 0.72]}
                      rotation={[0, ci * 0.95, 0]}
                      scale={1.1 - ci * 0.18}
                      castShadow
                      receiveShadow
                    />
                  ))}
                  {/* Warm stone lantern alcove lit when purified (no tiny spheres) */}
                  <group position={[0, 0.24, 0.16]}>
                    <mesh geometry={shared.cairnStoneGeom} material={shared.stoneMat} position={[0, -0.1, 0]} scale={[1.35, 1.1, 1.35]} receiveShadow />
                    <mesh position={[0, 0.12, 0]} material={shared.ironMat} castShadow>
                      <boxGeometry args={[0.24, 0.28, 0.24]} />
                    </mesh>
                    <mesh position={[0, 0.28, 0]} material={shared.ironMat} castShadow>
                      <coneGeometry args={[0.2, 0.14, 4]} />
                    </mesh>
                    <mesh
                      ref={(el) => {
                        lanternFlameRefs.current[idx] = el;
                      }}
                      geometry={shared.flameGeom}
                      position={[0, 0.12, 0]}
                      visible={false}
                    >
                      <meshStandardMaterial
                        ref={(el) => {
                          lanternMatRefs.current[idx] = el;
                        }}
                        color="#ffd678"
                        emissive="#f59e0b"
                        emissiveIntensity={0}
                        roughness={0.2}
                        toneMapped={false}
                      />
                    </mesh>
                  </group>
                </>
              )}
            </group>
          </group>
        );
      })}
    </group>
  );
};

// ============================================================================
// 6. MAIN EXPORTED COMPONENT: CrozonCountryside
// ============================================================================

export const CrozonCountryside: React.FC = () => {
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const windTimeUniformRef = useRef<{ value: number }>({ value: 0 });

  const grassInstRef = useRef<THREE.InstancedMesh>(null);
  const fernInstRef = useRef<THREE.InstancedMesh>(null);
  const heatherInstRef = useRef<THREE.InstancedMesh>(null);
  const boulderInstRef = useRef<THREE.InstancedMesh>(null);
  const laneFlagInstRef = useRef<THREE.InstancedMesh>(null);

  const {
    outlineMat,
    // 14 Inland gnarled trees
    treeWoodGeom,
    oakFoliageGeom,
    pineFoliageGeom,
    treeBarkMat,
    oakFoliageMat,
    pineFoliageMat,
    // 1,200 GPU wind-animated countryside grass, ferns & heather/gorse
    grassGeom,
    fernGeom,
    heatherGeom,
    grassMat,
    fernMat,
    heatherMat,
    grassList,
    fernList,
    heatherList,
    // Scattered cleaved inland outcrops & country lane flagstones
    boulderGeom,
    flagstoneGeom,
    boulderMat,
    flagstoneMat,
    boulderList,
    laneFlagList,
  } = useMemo(() => {
    const outline = createInkOutlineMaterial('#0b0f11');
    const barkTex = getGnarledBarkTexture();

    // 1. Build 14 wind-bent gnarled Breton oaks & pines across Hamlet, Creek Hollow & Overlook
    const { woodGeom, oakFoliageGeom: oakG, pineFoliageGeom: pineG } =
      buildTreesFromSpecs(INLAND_TREE_SPECS);

    const tBarkMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#c8c1b4'),
      map: barkTex,
      bumpMap: barkTex,
      bumpScale: 0.085,
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });
    const oakMat = createTreeFoliageWindMaterial(
      getOakCanopyCardTexture(),
      windTimeUniformRef.current,
      0.13,
      '#182215',
      'bd-inland-oak-foliage-v8'
    );
    const pineMat = createTreeFoliageWindMaterial(
      getPineBoughCardTexture(),
      windTimeUniformRef.current,
      0.15,
      '#141f16',
      'bd-inland-pine-foliage-v8'
    );

    // 2. Crossed-card botanical geometries & GPU traveling-wave wind shaders
    const gGeom = buildCrossedBotanicalCardGeometry(3, 0.88, 0.64, 0.08, 0.14);
    const fGeom = buildCrossedBotanicalCardGeometry(4, 0.98, 0.74, 0.24, 0.26);
    const hGeom = buildCrossedBotanicalCardGeometry(3, 1.04, 0.58, 0.18, 0.16);

    const gMat = createGroundFloraWindMaterial(
      getMoorGrassCardTexture(),
      windTimeUniformRef.current,
      0.22,
      0.64,
      '#182012',
      'bd-inland-grass-v8'
    );
    const fMat = createGroundFloraWindMaterial(
      getFernFrondCardTexture(),
      windTimeUniformRef.current,
      0.17,
      0.74,
      '#151e13',
      'bd-inland-fern-v8'
    );
    const hMat = createGroundFloraWindMaterial(
      getHeatherGorseCardTexture(),
      windTimeUniformRef.current,
      0.11,
      0.58,
      '#1c181a',
      'bd-inland-heather-v8'
    );

    // 3. Scatter 1,200 GPU wind-animated countryside flora tufts (620 grass, 260 ferns, 320 heather/gorse)
    const rng = createRng(82026);
    const grassArr: FloraTransform[] = [];
    const fernArr: FloraTransform[] = [];
    const heatherArr: FloraTransform[] = [];

    const bridgeDef = BRIDGES[0] ?? {
      id: 'creek_bridge',
      minX: -6.8,
      maxX: -1.2,
      minZ: 69.0,
      maxZ: 77.4,
      deckY: 8.2,
    };

    const isInlandBlocked = (x: number, z: number, pad = 0) => {
      // Stay cleanly in inland countryside zone (z: 28..116) so zero overlap with coastal flora
      if (z < 28.0 || z > 116.5 || x < -52 || x > 52) return true;
      // Creek water channel exclusion
      if (Math.abs(z - getCreekCenterZ(x)) < 3.1 + pad) return true;
      // Bridge & immediate approaches
      if (
        x >= bridgeDef.minX - 1.4 - pad &&
        x <= bridgeDef.maxX + 1.4 + pad &&
        z >= bridgeDef.minZ - 1.4 - pad &&
        z <= bridgeDef.maxZ + 1.4 + pad
      ) {
        return true;
      }
      // Hamlet central square, hearth, Katell, cottages, well, cart & signpost
      if (Math.hypot(x - WORLD_LANDMARKS.playerSpawn.x, z - WORLD_LANDMARKS.playerSpawn.z) < 4.5 + pad)
        return true;
      if (Math.hypot(x - WORLD_LANDMARKS.hamletHearth.x, z - WORLD_LANDMARKS.hamletHearth.z) < 4.4 + pad)
        return true;
      if (Math.hypot(x - WORLD_LANDMARKS.katellPos.x, z - WORLD_LANDMARKS.katellPos.z) < 3.4 + pad)
        return true;
      if (Math.hypot(x - WORLD_LANDMARKS.hamletSignpost.x, z - WORLD_LANDMARKS.hamletSignpost.z) < 2.2 + pad)
        return true;
      if (isInsideTavern(x, z)) return true;
      const tDoorX = COTTAGE_WEST.x + 4.9 * Math.sin(COTTAGE_WEST.rotationY);
      const tDoorZ = COTTAGE_WEST.z + 4.9 * Math.cos(COTTAGE_WEST.rotationY);
      if (Math.hypot(x - tDoorX, z - tDoorZ) < 2.5 + pad) return true;
      if (Math.hypot(x - COTTAGE_WEST.x, z - COTTAGE_WEST.z) < 6.4 + pad) return true;
      if (Math.hypot(x - COTTAGE_EAST.x, z - COTTAGE_EAST.z) < 5.8 + pad) return true;
      if (Math.hypot(x - BARN_SOUTHWEST.x, z - BARN_SOUTHWEST.z) < 5.2 + pad) return true;
      if (Math.hypot(x - VILLAGE_WELL.x, z - VILLAGE_WELL.z) < 2.6 + pad) return true;
      if (Math.hypot(x - PEASANT_CART.x, z - PEASANT_CART.z) < 2.8 + pad) return true;
      // Barrow Tumulus mound & open Barrow battle clearing (-8.0, 56.5)
      if (Math.hypot(x - WORLD_LANDMARKS.barrowTumulus.x, z - WORLD_LANDMARKS.barrowTumulus.z) < 6.4 + pad)
        return true;
      if (Math.hypot(x - BARROW_BATTLE_STAGE.x, z - BARROW_BATTLE_STAGE.z) < 4.5 + pad) return true;
      // Wayside Pierre Maudite des Landes (ws_crozon_moor) clearing
      if (Math.hypot(x - 10.5, z - 60.5) < 6.2 + pad) return true;
      // Country lane centerline
      if (getDistanceToCountryLane(x, z) < 1.55 + pad * 0.5) return true;
      // All Lore Steles
      for (let i = 0; i < LORE_STELES.length; i++) {
        const st = LORE_STELES[i];
        if (Math.hypot(x - st.x, z - st.z) < 1.55 + pad) return true;
      }
      return false;
    };

    const makeItem = (
      x: number,
      y: number,
      z: number,
      scale: number,
      hMult: number,
      tint: THREE.Color
    ): FloraTransform => {
      const gx = getTerrainHeight(x + 0.35, z) - getTerrainHeight(x - 0.35, z);
      const gz = getTerrainHeight(x, z + 0.35) - getTerrainHeight(x, z - 0.35);
      return {
        x,
        y: y - 0.07,
        z,
        sx: scale * (0.9 + rng() * 0.32),
        sy: scale * hMult * (0.82 + rng() * 0.38),
        sz: scale * (0.9 + rng() * 0.32),
        rx: clamp(Math.atan2(gz, 0.7) * 0.45, -0.32, 0.32),
        ry: rng() * Math.PI * 2,
        rz: clamp(-Math.atan2(gx, 0.7) * 0.45, -0.32, 0.32),
        tint,
      };
    };

    // 3A. Focused lush woodland bracken ferns along creek banks, hamlet tree roots & cottages (~115 ferns)
    for (let attempt = 0; attempt < 950 && fernArr.length < 115; attempt++) {
      const nearCreek = rng() < 0.62;
      let x: number;
      let z: number;
      if (nearCreek) {
        x = -28 + rng() * 54;
        const side = rng() > 0.5 ? 1 : -1;
        z = getCreekCenterZ(x) + side * (3.35 + rng() * 5.2);
      } else {
        const tr = INLAND_TREE_SPECS[Math.floor(rng() * INLAND_TREE_SPECS.length)];
        const a = rng() * Math.PI * 2;
        const r = 1.2 + Math.sqrt(rng()) * 3.8;
        x = tr.x + Math.cos(a) * r;
        z = tr.z + Math.sin(a) * r;
      }
      if (isInlandBlocked(x, z, 0)) continue;
      const y = getTerrainHeight(x, z);
      if (y < 2.2 || getTerrainSlope(x, z) > 1.2) continue;
      const tint = new THREE.Color().setRGB(
        0.86 + rng() * 0.2,
        0.92 + rng() * 0.18,
        0.84 + rng() * 0.18
      );
      fernArr.push(makeItem(x, y, z, 0.76 + rng() * 0.54, 0.94, tint));
    }

    // 3B. Lush grass fringes bordering the country lane (~200 grass tufts)
    for (let attempt = 0; attempt < 950 && grassArr.length < 200; attempt++) {
      const seg = Math.floor(rng() * (COUNTRY_LANE_POINTS.length - 1));
      const [ax, az] = COUNTRY_LANE_POINTS[seg];
      const [bx, bz] = COUNTRY_LANE_POINTS[seg + 1];
      const u = rng();
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const px = -(bz - az) / len;
      const pz = (bx - ax) / len;
      const side = rng() > 0.5 ? 1 : -1;
      const dist = 1.7 + rng() * 4.4;
      const x = ax + (bx - ax) * u + px * side * dist + (rng() - 0.5) * 1.1;
      const z = az + (bz - az) * u + pz * side * dist + (rng() - 0.5) * 1.1;
      if (isInlandBlocked(x, z, 0)) continue;
      const y = getTerrainHeight(x, z);
      if (y < 2.2 || getTerrainSlope(x, z) > 1.2) continue;
      const tint = new THREE.Color().setRGB(
        0.86 + rng() * 0.24,
        0.90 + rng() * 0.2,
        0.82 + rng() * 0.2
      );
      grassArr.push(makeItem(x, y, z, 0.74 + rng() * 0.58, 0.94, tint));
    }

    // 3C. Broad countryside scatter: 620 grass + 260 ferns + 320 heather/gorse = 1,200 total tufts!
    const targetGrass = 620;
    const targetFerns = 260;
    const targetHeather = 320;

    for (
      let attempt = 0;
      attempt < 11000 &&
      (grassArr.length < targetGrass ||
        fernArr.length < targetFerns ||
        heatherArr.length < targetHeather);
      attempt++
    ) {
      // Bias slightly toward visible corridor x ∈ [-38, +32], z ∈ [29, 114]
      const x = -40 + rng() * 76;
      const z = 29 + rng() * 86;
      if (isInlandBlocked(x, z, 0)) continue;
      const y = getTerrainHeight(x, z);
      if (y < 2.2 || y > 17.0) continue;
      if (getTerrainSlope(x, z) > 1.24) continue;

      const isMoorland = z < 68; // Barrow Tumulus & Coastal Overlook rich in mauve heather & gorse!
      const heathField = smoothNoise(x * 0.11 - 3.4, z * 0.11 + 8.1);
      const fernField = smoothNoise(x * 0.13 + 7.2, z * 0.13 - 1.9);

      if (
        heatherArr.length < targetHeather &&
        ((isMoorland && heathField > 0.44 && rng() < 0.65) ||
          (!isMoorland && heathField > 0.58 && rng() < 0.32))
      ) {
        const warmGorse = smoothNoise(x * 0.2, z * 0.2) > 0.52;
        const tint = warmGorse
          ? new THREE.Color().setRGB(1.04 + rng() * 0.1, 0.98 + rng() * 0.08, 0.86 + rng() * 0.08)
          : new THREE.Color().setRGB(0.96 + rng() * 0.1, 0.90 + rng() * 0.08, 0.98 + rng() * 0.1);
        heatherArr.push(makeItem(x, y, z, 0.78 + rng() * 0.6, 0.92, tint));
      } else if (
        fernArr.length < targetFerns &&
        fernField < 0.46 &&
        rng() < 0.46
      ) {
        const tint = new THREE.Color().setRGB(
          0.86 + rng() * 0.2,
          0.92 + rng() * 0.18,
          0.84 + rng() * 0.18
        );
        fernArr.push(makeItem(x, y, z, 0.72 + rng() * 0.54, 0.95, tint));
      } else if (grassArr.length < targetGrass) {
        const tint = new THREE.Color().setRGB(
          0.86 + rng() * 0.24,
          0.90 + rng() * 0.2,
          0.82 + rng() * 0.2
        );
        grassArr.push(makeItem(x, y, z, 0.74 + rng() * 0.62, 0.94, tint));
      }
    }

    // Deterministic Fisher-Yates shuffle for spatially uniform graphicsQuality InstancedMesh.count scaling
    const shuffleInPlace = (arr: FloraTransform[]) => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
    };
    shuffleInPlace(grassArr);
    shuffleInPlace(fernArr);
    shuffleInPlace(heatherArr);

    // 4. Scattered cleaved inland granite outcrops & weathered country lane flagstones
    const bGeom = buildCleavedGraniteGeometry({
      rx: 0.82,
      ry: 0.54,
      rz: 0.68,
      detail: 2,
      seed: 1409,
      flatBottom: -0.36,
      autoPlaneCount: 9,
      mossThresholdY: 0.14,
      mossStrength: 0.78,
      uvScale: 0.65,
    });

    const flagGeom = buildCleavedGraniteGeometry({
      rx: 0.66,
      ry: 0.11,
      rz: 0.54,
      detail: 2,
      seed: 1453,
      planes: [
        { nx: 0, ny: 1, nz: 0, d: 0.075 },
        { nx: 0, ny: -1, nz: 0, d: 0.08 },
        { nx: 0.92, ny: 0.35, nz: 0.14, d: 0.54 },
        { nx: -0.94, ny: 0.32, nz: -0.1, d: 0.52 },
        { nx: 0.14, ny: 0.34, nz: 0.93, d: 0.46 },
        { nx: -0.22, ny: 0.36, nz: -0.91, d: 0.44 },
      ],
      mossThresholdY: 0.03,
      mossStrength: 0.38,
      uvScale: 0.85,
    });

    const bArr: FloraTransform[] = getInlandBoulderTransforms().map((b) => ({
      x: b.x,
      y: b.y,
      z: b.z,
      sx: b.sx,
      sy: b.sy,
      sz: b.sz,
      rx: b.rx,
      ry: b.ry,
      rz: b.rz,
      tint: new THREE.Color().setRGB(b.cr, b.cg, b.cb),
    }));

    const lfArr: FloraTransform[] = [];
    for (let seg = 0; seg < COUNTRY_LANE_POINTS.length - 1; seg++) {
      const [ax, az] = COUNTRY_LANE_POINTS[seg];
      const [bx, bz] = COUNTRY_LANE_POINTS[seg + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(3, Math.round(segLen / 1.45));
      for (let k = 0; k < steps; k++) {
        const u = (k + 0.3 + rng() * 0.4) / steps;
        const fx = ax + (bx - ax) * u + (rng() - 0.5) * 0.85;
        const fz = az + (bz - az) * u + (rng() - 0.5) * 0.85;
        // Skip bridge span & creek gorge
        if (
          fx >= bridgeDef.minX - 0.8 &&
          fx <= bridgeDef.maxX + 0.8 &&
          fz >= bridgeDef.minZ - 0.8 &&
          fz <= bridgeDef.maxZ + 0.8
        ) {
          continue;
        }
        if (Math.abs(fz - getCreekCenterZ(fx)) < 3.4) continue;
        const fy = getTerrainHeight(fx, fz);
        if (fy < 2.2) continue;
        const hx = getTerrainHeight(fx + 0.4, fz) - getTerrainHeight(fx - 0.4, fz);
        const hz = getTerrainHeight(fx, fz + 0.4) - getTerrainHeight(fx, fz - 0.4);
        lfArr.push({
          x: fx,
          y: fy + 0.015,
          z: fz,
          sx: 0.72 + rng() * 0.55,
          sy: 0.85 + rng() * 0.3,
          sz: 0.68 + rng() * 0.48,
          rx: Math.atan2(hz, 0.8),
          ry: rng() * Math.PI * 2,
          rz: -Math.atan2(hx, 0.8),
          tint: new THREE.Color().setRGB(
            0.92 + rng() * 0.14,
            0.93 + rng() * 0.14,
            0.9 + rng() * 0.14
          ),
        });
      }
    }

    const graniteTex = createGraniteRockTexture(2);
    const bMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#ffffff'),
      map: graniteTex,
      bumpMap: graniteTex,
      bumpScale: 0.06,
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });
    const flMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'granite',
      textureRepeat: 1,
    });

    return {
      outlineMat: outline,
      treeWoodGeom: woodGeom,
      oakFoliageGeom: oakG,
      pineFoliageGeom: pineG,
      treeBarkMat: tBarkMat,
      oakFoliageMat: oakMat,
      pineFoliageMat: pineMat,
      grassGeom: gGeom,
      fernGeom: fGeom,
      heatherGeom: hGeom,
      grassMat: gMat,
      fernMat: fMat,
      heatherMat: hMat,
      grassList: grassArr,
      fernList: fernArr,
      heatherList: heatherArr,
      boulderGeom: bGeom,
      flagstoneGeom: flagGeom,
      boulderMat: bMat,
      flagstoneMat: flMat,
      boulderList: bArr,
      laneFlagList: lfArr,
    };
  }, []);

  // Populate InstancedMesh transforms & tints once on mount
  useEffect(() => {
    const dummy = new THREE.Object3D();
    const populate = (mesh: THREE.InstancedMesh | null, list: FloraTransform[]) => {
      if (!mesh) return;
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, it.tint);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    populate(grassInstRef.current, grassList);
    populate(fernInstRef.current, fernList);
    populate(heatherInstRef.current, heatherList);
    populate(boulderInstRef.current, boulderList);
    populate(laneFlagInstRef.current, laneFlagList);
  }, [grassList, fernList, heatherList, boulderList, laneFlagList]);

  // Smooth graphicsQuality preset scaling (low: 35%, medium: 68%, high: 100%) — zero rebuilds!
  useEffect(() => {
    const ratio = graphicsQuality === 'low' ? 0.35 : graphicsQuality === 'medium' ? 0.68 : 1.0;
    if (grassInstRef.current) {
      grassInstRef.current.count = Math.max(1, Math.round(grassList.length * ratio));
    }
    if (fernInstRef.current) {
      fernInstRef.current.count = Math.max(1, Math.round(fernList.length * ratio));
    }
    if (heatherInstRef.current) {
      heatherInstRef.current.count = Math.max(1, Math.round(heatherList.length * ratio));
    }
  }, [graphicsQuality, grassList.length, fernList.length, heatherList.length]);

  // Full GPU disposal on unmount
  useEffect(() => {
    return () => {
      treeWoodGeom.dispose();
      oakFoliageGeom.dispose();
      pineFoliageGeom.dispose();
      treeBarkMat.dispose();
      oakFoliageMat.dispose();
      pineFoliageMat.dispose();
      grassGeom.dispose();
      fernGeom.dispose();
      heatherGeom.dispose();
      grassMat.dispose();
      fernMat.dispose();
      heatherMat.dispose();
      boulderGeom.dispose();
      flagstoneGeom.dispose();
      boulderMat.dispose();
      flagstoneMat.dispose();
    };
  }, [
    treeWoodGeom,
    oakFoliageGeom,
    pineFoliageGeom,
    treeBarkMat,
    oakFoliageMat,
    pineFoliageMat,
    grassGeom,
    fernGeom,
    heatherGeom,
    grassMat,
    fernMat,
    heatherMat,
    boulderGeom,
    flagstoneGeom,
    boulderMat,
    flagstoneMat,
  ]);

  // Zero-allocation shared wind-wave clock tick
  useFrame(({ clock }) => {
    windTimeUniformRef.current.value = clock.elapsedTime;
  });

  return (
    <group>
      {/* 1. 14 Wind-Bent Gnarled Inland Breton Oaks & Pines */}
      <mesh geometry={treeWoodGeom} material={treeBarkMat} castShadow receiveShadow />
      <mesh geometry={oakFoliageGeom} material={oakFoliageMat} castShadow receiveShadow />
      <mesh geometry={pineFoliageGeom} material={pineFoliageMat} castShadow receiveShadow />

      {/* 2. 1,200 GPU Wind-Rippling Countryside Botanical Tufts (Grass, Woodland Ferns, Moorland Heather/Gorse) */}
      {grassList.length > 0 && (
        <instancedMesh
          ref={grassInstRef}
          args={[grassGeom, grassMat, grassList.length]}
          receiveShadow
          frustumCulled={false}
        />
      )}
      {fernList.length > 0 && (
        <instancedMesh
          ref={fernInstRef}
          args={[fernGeom, fernMat, fernList.length]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      )}
      {heatherList.length > 0 && (
        <instancedMesh
          ref={heatherInstRef}
          args={[heatherGeom, heatherMat, heatherList.length]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      )}

      {/* 3. Cleaved Countryside Outcrops & Country Lane Flagstones */}
      {boulderList.length > 0 && (
        <instancedMesh
          ref={boulderInstRef}
          args={[boulderGeom, boulderMat, boulderList.length]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      )}
      {laneFlagList.length > 0 && (
        <instancedMesh
          ref={laneFlagInstRef}
          args={[flagstoneGeom, flagstoneMat, laneFlagList.length]}
          receiveShadow
          frustumCulled={false}
        />
      )}

      {/* 4. Hameau de Ker-Ys Settlement (3 Cottages, Hearth, Village Well, Cart, Signpost & Murets) */}
      <HameauDeKerYs outlineMat={outlineMat} />

      {/* 5. Mossy Breton Stone Arch Bridge over Ruisseau de Ker-Ys + Cascade Boulders */}
      <MossyStoneArchBridge outlineMat={outlineMat} />

      {/* 6. Tumulus des Landes Turf Barrow, Trilithon Tomb Portal & Megalithic Stone Circle */}
      <BarrowTumulusAndCircle outlineMat={outlineMat} />

      {/* 7. 2 Countryside Lore Steles (stele_hamlet & stele_barrow) */}
      <CountrysideLoreSteles outlineMat={outlineMat} />

      {/* 8. V13 Wayside Cursed Stones & Miniature Dolmens (8 Finistère Sites) */}
      <WaysideCursedSites outlineMat={outlineMat} />
    </group>
  );
};

export default CrozonCountryside;
