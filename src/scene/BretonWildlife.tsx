import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { getTerrainHeight, WATER_LEVEL } from '../config/crozonWorld';

interface BirdOrbit {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  baseY: number;
  bobAmp: number;
  bobSpeed: number;
  speed: number;
  dir: 1 | -1;
  startTheta: number;
  ellipseRot: number;
  scale: number;
  phase: number;
  flapRate: number;
}

function createPrng(initialSeed: number): () => number {
  let seed = initialSeed;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function pushTri(
  positions: number[],
  colors: number[],
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  c: readonly [number, number, number],
  ca: readonly [number, number, number],
  cb: readonly [number, number, number],
  cc: readonly [number, number, number]
): void {
  positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  colors.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]);
}

function addSymmetricTri(
  positions: number[],
  colors: number[],
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  c: readonly [number, number, number],
  ca: readonly [number, number, number],
  cb: readonly [number, number, number],
  cc: readonly [number, number, number]
): void {
  pushTri(positions, colors, a, b, c, ca, cb, cc);
  pushTri(
    positions,
    colors,
    [-a[0], a[1], a[2]],
    [-c[0], c[1], c[2]],
    [-b[0], b[1], b[2]],
    ca,
    cc,
    cb
  );
}

/**
 * Sculpted dark Breton raven/crow silhouette geometry (+Z forward, +-X wingspan ~1.28m).
 * Swept primary wingtips and fanned wedge tail read clearly against stormy skies.
 */
function buildCrowGeometry(phases: Float32Array, flapRates: Float32Array): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];

  const bodyDark: [number, number, number] = [0.082, 0.098, 0.114]; // #15191d charcoal
  const bodyEdge: [number, number, number] = [0.055, 0.068, 0.082];
  const featherTint: [number, number, number] = [0.115, 0.132, 0.152];

  // Streamlined torso & head/beak (+Z forward)
  const beak: [number, number, number] = [0, 0.0, 0.31];
  const headL: [number, number, number] = [0.042, 0.022, 0.19];
  const headTop: [number, number, number] = [0, 0.05, 0.16];
  const chestL: [number, number, number] = [0.072, 0.0, 0.06];
  const spineTop: [number, number, number] = [0, 0.055, 0.0];
  const belly: [number, number, number] = [0, -0.042, 0.02];
  const rumpL: [number, number, number] = [0.048, 0.008, -0.17];
  const rumpTop: [number, number, number] = [0, 0.026, -0.18];

  addSymmetricTri(pos, col, beak, headTop, headL, bodyEdge, bodyDark, bodyDark);
  addSymmetricTri(pos, col, beak, headL, belly, bodyEdge, bodyDark, bodyEdge);
  addSymmetricTri(pos, col, headL, headTop, chestL, bodyDark, bodyDark, featherTint);
  addSymmetricTri(pos, col, headTop, spineTop, chestL, bodyDark, featherTint, bodyDark);
  addSymmetricTri(pos, col, headL, chestL, belly, bodyDark, bodyDark, bodyEdge);
  addSymmetricTri(pos, col, chestL, spineTop, rumpTop, featherTint, featherTint, bodyDark);
  addSymmetricTri(pos, col, chestL, rumpTop, rumpL, bodyDark, bodyDark, bodyDark);
  addSymmetricTri(pos, col, chestL, rumpL, belly, bodyDark, bodyDark, bodyEdge);

  // Broad fanned crow wedge tail
  const tailOutL: [number, number, number] = [0.155, 0.004, -0.35];
  const tailMidL: [number, number, number] = [0.072, 0.006, -0.385];
  const tailTip: [number, number, number] = [0, 0.008, -0.395];
  addSymmetricTri(pos, col, rumpL, rumpTop, tailOutL, bodyDark, bodyDark, bodyEdge);
  addSymmetricTri(pos, col, rumpTop, tailMidL, tailOutL, bodyDark, featherTint, bodyEdge);
  addSymmetricTri(pos, col, rumpTop, tailTip, tailMidL, bodyDark, bodyEdge, featherTint);

  // Sculpted swept wings with stepped primary finger silhouette
  const wRootF: [number, number, number] = [0.06, 0.015, 0.12];
  const wRootB: [number, number, number] = [0.055, 0.006, -0.14];
  const wElbowF: [number, number, number] = [0.27, 0.048, 0.16];
  const wElbowB: [number, number, number] = [0.25, 0.025, -0.11];
  const wWristF: [number, number, number] = [0.47, 0.062, 0.08];
  const wWristB: [number, number, number] = [0.44, 0.036, -0.145];
  const wTipLead: [number, number, number] = [0.64, 0.058, -0.05];
  const wTipTrail: [number, number, number] = [0.61, 0.042, -0.165];
  const wFinger: [number, number, number] = [0.54, 0.046, -0.205];

  addSymmetricTri(pos, col, wRootF, wElbowF, wRootB, bodyDark, featherTint, bodyDark);
  addSymmetricTri(pos, col, wElbowF, wElbowB, wRootB, featherTint, bodyDark, bodyDark);
  addSymmetricTri(pos, col, wElbowF, wWristF, wElbowB, featherTint, featherTint, bodyDark);
  addSymmetricTri(pos, col, wWristF, wWristB, wElbowB, featherTint, bodyDark, bodyDark);
  addSymmetricTri(pos, col, wWristF, wTipLead, wWristB, featherTint, bodyEdge, bodyDark);
  addSymmetricTri(pos, col, wTipLead, wTipTrail, wWristB, bodyEdge, bodyEdge, bodyDark);
  addSymmetricTri(pos, col, wWristB, wTipTrail, wFinger, bodyDark, bodyEdge, bodyEdge);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  geo.setAttribute('aFlapRate', new THREE.InstancedBufferAttribute(flapRates, 1));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Slender coastal seagull silhouette geometry (+Z forward, +-X wingspan ~1.28m).
 * Stormy pale-grey body (#ced6d4) with vertex-colored dark slate wingtips (#252d31).
 */
function buildGullGeometry(phases: Float32Array, flapRates: Float32Array): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];

  const bodyPale: [number, number, number] = [0.808, 0.839, 0.831]; // #ced6d4
  const wingMantle: [number, number, number] = [0.64, 0.695, 0.705];
  const wingSlate: [number, number, number] = [0.145, 0.176, 0.192]; // #252d31
  const tailPale: [number, number, number] = [0.76, 0.80, 0.79];

  // Sleek soaring gull fuselage
  const beak: [number, number, number] = [0, -0.004, 0.30];
  const headL: [number, number, number] = [0.036, 0.018, 0.18];
  const headTop: [number, number, number] = [0, 0.044, 0.15];
  const chestL: [number, number, number] = [0.068, 0.0, 0.05];
  const spineTop: [number, number, number] = [0, 0.048, 0.0];
  const belly: [number, number, number] = [0, -0.04, 0.01];
  const rumpL: [number, number, number] = [0.042, 0.006, -0.16];
  const rumpTop: [number, number, number] = [0, 0.022, -0.18];

  addSymmetricTri(pos, col, beak, headTop, headL, wingMantle, bodyPale, bodyPale);
  addSymmetricTri(pos, col, beak, headL, belly, wingMantle, bodyPale, bodyPale);
  addSymmetricTri(pos, col, headL, headTop, chestL, bodyPale, bodyPale, bodyPale);
  addSymmetricTri(pos, col, headTop, spineTop, chestL, bodyPale, bodyPale, bodyPale);
  addSymmetricTri(pos, col, headL, chestL, belly, bodyPale, bodyPale, bodyPale);
  addSymmetricTri(pos, col, chestL, spineTop, rumpTop, bodyPale, bodyPale, wingMantle);
  addSymmetricTri(pos, col, chestL, rumpTop, rumpL, bodyPale, wingMantle, bodyPale);
  addSymmetricTri(pos, col, chestL, rumpL, belly, bodyPale, bodyPale, bodyPale);

  // Tapered gull tail fan
  const tailOutL: [number, number, number] = [0.115, 0.004, -0.32];
  const tailTip: [number, number, number] = [0, 0.006, -0.34];
  addSymmetricTri(pos, col, rumpL, rumpTop, tailOutL, bodyPale, tailPale, tailPale);
  addSymmetricTri(pos, col, rumpTop, tailTip, tailOutL, tailPale, bodyPale, tailPale);

  // Classic arched gull wings swept back with dark slate outer tips
  const wRootF: [number, number, number] = [0.055, 0.014, 0.10];
  const wRootB: [number, number, number] = [0.05, 0.004, -0.11];
  const wBendF: [number, number, number] = [0.29, 0.088, 0.16];
  const wBendB: [number, number, number] = [0.27, 0.062, -0.055];
  const wOuterF: [number, number, number] = [0.47, 0.048, 0.025];
  const wOuterB: [number, number, number] = [0.43, 0.032, -0.115];
  const wTip: [number, number, number] = [0.64, 0.012, -0.175];

  addSymmetricTri(pos, col, wRootF, wBendF, wRootB, bodyPale, wingMantle, bodyPale);
  addSymmetricTri(pos, col, wBendF, wBendB, wRootB, wingMantle, wingMantle, bodyPale);
  addSymmetricTri(pos, col, wBendF, wOuterF, wBendB, wingMantle, wingMantle, wingMantle);
  addSymmetricTri(pos, col, wOuterF, wOuterB, wBendB, wingSlate, wingSlate, wingMantle);
  addSymmetricTri(pos, col, wOuterF, wTip, wOuterB, wingSlate, wingSlate, wingSlate);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  geo.setAttribute('aFlapRate', new THREE.InstancedBufferAttribute(flapRates, 1));
  geo.computeVertexNormals();
  return geo;
}

function createBirdFlapMaterial(
  isGull: boolean,
  fogColor: THREE.Color,
  fogNear: number,
  fogFar: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFlapAmp: { value: isGull ? 0.27 : 0.34 },
      uFogColor: { value: fogColor.clone() },
      uFogNear: { value: fogNear },
      uFogFar: { value: fogFar },
      uSkyLift: { value: isGull ? 0.16 : 0.035 },
      uLightDir: { value: new THREE.Vector3(0.42, 0.72, -0.55).normalize() },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlapAmp;

      attribute float aPhase;
      attribute float aFlapRate;

      varying vec3 vColor;
      varying vec3 vNormalW;
      varying float vFogDepth;

      void main() {
        vec3 pos = position;
        float span = abs(pos.x);
        float bend = smoothstep(0.055, 0.62, span);

        // Alternate smoothly between crisp wingbeats and extended coastal glides
        float glideWave = sin(uTime * 0.42 + aPhase * 6.2831853) * 0.5 + 0.5;
        float flapEnv = smoothstep(0.32, 0.58, glideWave);
        float beatPhase = uTime * aFlapRate + aPhase * 18.849556;
        float primaryBeat = sin(beatPhase) * flapEnv;
        float tipLag = sin(beatPhase - bend * 0.72) * flapEnv;
        float glideDihedral = (1.0 - flapEnv) * (0.055 + 0.035 * sin(uTime * 0.85 + aPhase * 11.0));

        pos.y += (primaryBeat * uFlapAmp * bend + tipLag * (uFlapAmp * 0.46) * bend * bend + glideDihedral * bend);

        // Subtle aerodynamic tail feather trim
        float tailDist = max(0.0, -pos.z - 0.14);
        pos.y += sin(uTime * 2.8 + aPhase * 9.3) * tailDist * 0.05;

        // Slight vertical wing-normal tilt response so gliding/banking catches storm rift light
        vec3 localN = normalize(normal + vec3(0.0, 0.0, 0.0001));
        localN.x += sign(pos.x) * (primaryBeat * 0.45 * bend);
        localN = normalize(localN);

        mat4 instWorld = modelMatrix * instanceMatrix;
        vec4 worldPos = instWorld * vec4(pos, 1.0);
        vNormalW = normalize(mat3(instWorld) * localN);
        vColor = color;

        vec4 mvPos = viewMatrix * worldPos;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uSkyLift;
      uniform vec3 uLightDir;

      varying vec3 vColor;
      varying vec3 vNormalW;
      varying float vFogDepth;

      void main() {
        vec3 N = normalize(gl_FrontFacing ? vNormalW : -vNormalW);
        float ndl = clamp(dot(N, uLightDir) * 0.5 + 0.5, 0.0, 1.0);
        float topRim = smoothstep(0.15, 0.92, N.y) * uSkyLift;
        vec3 col = vColor * (0.76 + 0.34 * ndl) + vec3(topRim * 0.85, topRim * 0.92, topRim);

        // Subtle distant atmospheric fog blending so birds recede naturally into Finistère mist
        float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
        col = mix(col, uFogColor, fogFactor * 0.84);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
}

function buildCrowOrbits(): BirdOrbit[] {
  const rand = createPrng(61379);
  const tumulusGround = getTerrainHeight(-16.5, 54.5);
  const hamletGround = getTerrainHeight(-4.0, 96.0);
  const orbits: BirdOrbit[] = [];

  // 6 ravens wheeling over Tumulus des Landes (-16.5, 54.5), 15m..26m above ground
  for (let i = 0; i < 6; i++) {
    const altAboveGround = 15.5 + rand() * 10.0;
    orbits.push({
      cx: -16.5 + (rand() - 0.5) * 8.0,
      cz: 54.5 + (rand() - 0.5) * 8.0,
      rx: 12.0 + rand() * 13.0,
      rz: 10.0 + rand() * 12.0,
      baseY: tumulusGround + altAboveGround,
      bobAmp: 0.75 + rand() * 1.15,
      bobSpeed: 0.42 + rand() * 0.35,
      speed: 0.24 + rand() * 0.14,
      dir: i % 2 === 0 ? 1 : -1,
      startTheta: (i / 6) * Math.PI * 2 + rand() * 0.5,
      ellipseRot: (rand() - 0.5) * 1.4,
      scale: 0.94 + rand() * 0.20, // wingspan ~1.20 - 1.46m
      phase: rand(),
      flapRate: 6.2 + rand() * 1.8,
    });
  }

  // 5 crows wheeling over Hameau de Ker-Ys (-4.0, 96.0), 15m..26m above ground
  for (let i = 0; i < 5; i++) {
    const altAboveGround = 15.0 + rand() * 10.5;
    orbits.push({
      cx: -4.0 + (rand() - 0.5) * 10.0,
      cz: 96.0 + (rand() - 0.5) * 9.0,
      rx: 14.0 + rand() * 12.0,
      rz: 11.0 + rand() * 11.0,
      baseY: hamletGround + altAboveGround,
      bobAmp: 0.7 + rand() * 1.1,
      bobSpeed: 0.45 + rand() * 0.3,
      speed: 0.23 + rand() * 0.13,
      dir: i % 2 === 0 ? -1 : 1,
      startTheta: (i / 5) * Math.PI * 2 + rand() * 0.6,
      ellipseRot: (rand() - 0.5) * 1.5,
      scale: 0.90 + rand() * 0.22, // wingspan ~1.15 - 1.43m
      phase: rand(),
      flapRate: 6.5 + rand() * 1.9,
    });
  }

  // 8 highland ravens wheeling over Mont Saint-Michel de Brasparts (235, 255)
  const braspartsGround = getTerrainHeight(235.0, 255.0);
  for (let i = 0; i < 8; i++) {
    const altAboveGround = 16.0 + rand() * 12.0;
    orbits.push({
      cx: 235.0 + (rand() - 0.5) * 18.0,
      cz: 255.0 + (rand() - 0.5) * 18.0,
      rx: 20.0 + rand() * 20.0,
      rz: 18.0 + rand() * 20.0,
      baseY: braspartsGround + altAboveGround,
      bobAmp: 0.9 + rand() * 1.4,
      bobSpeed: 0.38 + rand() * 0.32,
      speed: 0.19 + rand() * 0.12,
      dir: i % 2 === 0 ? 1 : -1,
      startTheta: (i / 8) * Math.PI * 2 + rand() * 0.5,
      ellipseRot: (rand() - 0.5) * 1.6,
      scale: 0.98 + rand() * 0.26,
      phase: rand(),
      flapRate: 5.8 + rand() * 1.7,
    });
  }

  // 8 highland ravens wheeling over Roc'h Ruz & Trévézel (540, 490)
  const rochRuzGround = getTerrainHeight(540.0, 490.0);
  for (let i = 0; i < 8; i++) {
    const altAboveGround = 16.0 + rand() * 14.0;
    orbits.push({
      cx: 540.0 + (rand() - 0.5) * 20.0,
      cz: 490.0 + (rand() - 0.5) * 20.0,
      rx: 22.0 + rand() * 22.0,
      rz: 20.0 + rand() * 20.0,
      baseY: rochRuzGround + altAboveGround,
      bobAmp: 1.0 + rand() * 1.5,
      bobSpeed: 0.36 + rand() * 0.3,
      speed: 0.18 + rand() * 0.12,
      dir: i % 2 === 0 ? -1 : 1,
      startTheta: (i / 8) * Math.PI * 2 + rand() * 0.5,
      ellipseRot: (rand() - 0.5) * 1.6,
      scale: 1.0 + rand() * 0.28,
      phase: rand(),
      flapRate: 5.6 + rand() * 1.6,
    });
  }

  return orbits;
}

function buildGullOrbits(): BirdOrbit[] {
  const rand = createPrng(92713);
  const orbits: BirdOrbit[] = [];

  // 5 seagulls soaring above western Crique de Crozon (-8.0, 4.0), 11m..22m above WATER_LEVEL
  for (let i = 0; i < 5; i++) {
    orbits.push({
      cx: -8.0 + (rand() - 0.5) * 9.0,
      cz: 4.0 + (rand() - 0.5) * 8.0,
      rx: 13.0 + rand() * 14.0,
      rz: 11.0 + rand() * 11.0,
      baseY: WATER_LEVEL + 11.5 + rand() * 10.0,
      bobAmp: 0.9 + rand() * 1.2,
      bobSpeed: 0.36 + rand() * 0.28,
      speed: 0.22 + rand() * 0.12,
      dir: i % 2 === 0 ? 1 : -1,
      startTheta: (i / 5) * Math.PI * 2 + rand() * 0.45,
      ellipseRot: (rand() - 0.5) * 1.2,
      scale: 0.92 + rand() * 0.21, // wingspan ~1.18 - 1.45m
      phase: rand(),
      flapRate: 5.0 + rand() * 1.4,
    });
  }

  // 4 seagulls wheeling above chapel cove (16.0, -14.0), 11m..22m above WATER_LEVEL
  for (let i = 0; i < 4; i++) {
    orbits.push({
      cx: 16.0 + (rand() - 0.5) * 8.0,
      cz: -14.0 + (rand() - 0.5) * 8.0,
      rx: 11.0 + rand() * 12.0,
      rz: 10.0 + rand() * 12.0,
      baseY: WATER_LEVEL + 11.0 + rand() * 10.5,
      bobAmp: 0.85 + rand() * 1.15,
      bobSpeed: 0.38 + rand() * 0.26,
      speed: 0.24 + rand() * 0.12,
      dir: i % 2 === 0 ? -1 : 1,
      startTheta: (i / 4) * Math.PI * 2 + rand() * 0.5,
      ellipseRot: (rand() - 0.5) * 1.3,
      scale: 0.90 + rand() * 0.22,
      phase: rand(),
      flapRate: 4.8 + rand() * 1.4,
    });
  }

  // 10 coastal seagulls soaring over Pointe de Pen-Hir & Tas de Pois (-325, 25)
  const penHirGround = getTerrainHeight(-325.0, 25.0);
  for (let i = 0; i < 10; i++) {
    orbits.push({
      cx: -325.0 + (rand() - 0.5) * 26.0,
      cz: 25.0 + (rand() - 0.5) * 24.0,
      rx: 24.0 + rand() * 26.0,
      rz: 22.0 + rand() * 24.0,
      baseY: Math.max(WATER_LEVEL + 20.0, penHirGround + 14.0) + rand() * 14.0,
      bobAmp: 1.0 + rand() * 1.4,
      bobSpeed: 0.34 + rand() * 0.28,
      speed: 0.18 + rand() * 0.12,
      dir: i % 2 === 0 ? 1 : -1,
      startTheta: (i / 10) * Math.PI * 2 + rand() * 0.5,
      ellipseRot: (rand() - 0.5) * 1.5,
      scale: 0.96 + rand() * 0.26,
      phase: rand(),
      flapRate: 4.6 + rand() * 1.4,
    });
  }

  return orbits;
}

/**
 * Lightweight GPU-flapped Breton sky wildlife (2 InstancedMesh draw calls total):
 * - 27 Breton Crows/Ravens wheeling over Tumulus des Landes, Hameau de Ker-Ys, Brasparts & Roc'h Ruz
 * - 19 Coastal Seagulls soaring over Crique de Crozon & Pointe de Pen-Hir / Tas de Pois
 */
export const BretonWildlife: React.FC = () => {
  const { scene } = useThree();
  const crowsRef = useRef<THREE.InstancedMesh | null>(null);
  const gullsRef = useRef<THREE.InstancedMesh | null>(null);
  const timeRef = useRef(0);

  // Zero-allocation scratch transform helper reused every frame
  const scratchObjRef = useRef<THREE.Object3D | null>(null);
  if (!scratchObjRef.current) {
    scratchObjRef.current = new THREE.Object3D();
    scratchObjRef.current.rotation.order = 'YXZ';
  }

  const resources = useMemo(() => {
    const crowOrbits = buildCrowOrbits();
    const gullOrbits = buildGullOrbits();

    const crowPhases = new Float32Array(crowOrbits.length);
    const crowFlapRates = new Float32Array(crowOrbits.length);
    for (let i = 0; i < crowOrbits.length; i++) {
      crowPhases[i] = crowOrbits[i].phase;
      crowFlapRates[i] = crowOrbits[i].flapRate;
    }

    const gullPhases = new Float32Array(gullOrbits.length);
    const gullFlapRates = new Float32Array(gullOrbits.length);
    for (let i = 0; i < gullOrbits.length; i++) {
      gullPhases[i] = gullOrbits[i].phase;
      gullFlapRates[i] = gullOrbits[i].flapRate;
    }

    const defaultFogColor = new THREE.Color('#4a575c');
    const crowGeo = buildCrowGeometry(crowPhases, crowFlapRates);
    const crowMat = createBirdFlapMaterial(false, defaultFogColor, 34, 132);

    const gullGeo = buildGullGeometry(gullPhases, gullFlapRates);
    const gullMat = createBirdFlapMaterial(true, defaultFogColor, 34, 132);

    return {
      crowOrbits,
      gullOrbits,
      crowGeo,
      crowMat,
      gullGeo,
      gullMat,
    };
  }, []);

  useEffect(() => {
    return () => {
      resources.crowGeo.dispose();
      resources.crowMat.dispose();
      resources.gullGeo.dispose();
      resources.gullMat.dispose();
    };
  }, [resources]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    timeRef.current += dt;
    const t = timeRef.current;

    const { crowOrbits, gullOrbits, crowMat, gullMat } = resources;
    crowMat.uniforms.uTime.value = t;
    gullMat.uniforms.uTime.value = t;

    const fog = scene.fog;
    if (fog && (fog as THREE.Fog).isFog) {
      const linFog = fog as THREE.Fog;
      crowMat.uniforms.uFogColor.value.copy(linFog.color);
      crowMat.uniforms.uFogNear.value = linFog.near;
      crowMat.uniforms.uFogFar.value = linFog.far;
      gullMat.uniforms.uFogColor.value.copy(linFog.color);
      gullMat.uniforms.uFogNear.value = linFog.near;
      gullMat.uniforms.uFogFar.value = linFog.far;
    }

    const dummy = scratchObjRef.current;
    if (!dummy) return;

    const updateFlock = (
      mesh: THREE.InstancedMesh | null,
      orbits: BirdOrbit[],
      baseBank: number
    ) => {
      if (!mesh) return;
      for (let i = 0; i < orbits.length; i++) {
        const o = orbits[i];
        const theta = o.startTheta + t * o.speed * o.dir;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const cosR = Math.cos(o.ellipseRot);
        const sinR = Math.sin(o.ellipseRot);

        const lx = o.rx * cosT;
        const lz = o.rz * sinT;
        const px = o.cx + lx * cosR - lz * sinR;
        const pz = o.cz + lx * sinR + lz * cosR;
        const py = o.baseY + Math.sin(t * o.bobSpeed + o.phase * 6.2831853) * o.bobAmp;

        const dTheta = o.speed * o.dir;
        const dlx = -o.rx * sinT * dTheta;
        const dlz = o.rz * cosT * dTheta;
        const vx = dlx * cosR - dlz * sinR;
        const vz = dlx * sinR + dlz * cosR;
        const vy =
          Math.cos(t * o.bobSpeed + o.phase * 6.2831853) * o.bobAmp * o.bobSpeed;

        const horizSpeed = Math.hypot(vx, vz) || 0.0001;
        const yaw = Math.atan2(vx, vz);
        const pitch = -Math.atan2(vy, horizSpeed);
        const bank = o.dir * (baseBank + 0.14 * Math.abs(cosT));

        dummy.position.set(px, py, pz);
        dummy.rotation.set(pitch, yaw, bank, 'YXZ');
        dummy.scale.setScalar(o.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };

    updateFlock(crowsRef.current, crowOrbits, 0.28);
    updateFlock(gullsRef.current, gullOrbits, 0.24);
  });

  return (
    <group name="breton-wildlife">
      <instancedMesh
        ref={crowsRef}
        args={[resources.crowGeo, resources.crowMat, resources.crowOrbits.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={gullsRef}
        args={[resources.gullGeo, resources.gullMat, resources.gullOrbits.length]}
        frustumCulled={false}
      />
    </group>
  );
};

export default BretonWildlife;
