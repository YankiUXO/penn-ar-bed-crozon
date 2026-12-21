import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createBdToonMaterial,
  createInkOutlineMaterial,
} from '../engine/shaders/bdMaterials';
import { runtimeState, useGameStore } from '../state/gameStore';

const WAKE_COUNT = 20;
const SPLASH_COUNT = 16;
const OAR_SIDES = [1, -1] as const;
const HARP_STRING_X = [-0.072, -0.036, 0.0, 0.036, 0.072];

interface WakeParticle {
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
  side: number;
  baseScale: number;
}

interface SplashDroplet {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
}

function buildClinkerHullGeometry(): {
  hullGeo: THREE.BufferGeometry;
  strakeGeo: THREE.BufferGeometry;
  gunwaleGeo: THREE.BufferGeometry;
} {
  const sections = [
    { z: -2.18, halfW: 0.64, topY: 0.58, midW: 0.54, midY: 0.22, botW: 0.36, botY: -0.16 },
    { z: -1.45, halfW: 0.88, topY: 0.51, midW: 0.76, midY: 0.16, botW: 0.48, botY: -0.22 },
    { z: -0.62, halfW: 1.04, topY: 0.47, midW: 0.92, midY: 0.12, botW: 0.58, botY: -0.25 },
    { z: 0.25, halfW: 1.06, topY: 0.48, midW: 0.94, midY: 0.13, botW: 0.58, botY: -0.25 },
    { z: 1.12, halfW: 0.88, topY: 0.56, midW: 0.74, midY: 0.2, botW: 0.44, botY: -0.19 },
    { z: 1.85, halfW: 0.48, topY: 0.68, midW: 0.36, midY: 0.32, botW: 0.2, botY: -0.07 },
    { z: 2.42, halfW: 0.055, topY: 0.86, midW: 0.045, midY: 0.46, botW: 0.035, botY: 0.08 },
  ];

  const hullPos: number[] = [];
  const strakePos: number[] = [];
  const gunwalePos: number[] = [];

  const pushQuad = (arr: number[], a: number[], b: number[], c: number[], d: number[]) => {
    arr.push(...a, ...b, ...c, ...a, ...c, ...d);
  };

  for (let i = 0; i < sections.length - 1; i++) {
    const s0 = sections[i];
    const s1 = sections[i + 1];

    pushQuad(
      hullPos,
      [s0.halfW, s0.topY, s0.z],
      [s1.halfW, s1.topY, s1.z],
      [s1.midW, s1.midY, s1.z],
      [s0.midW, s0.midY, s0.z]
    );
    pushQuad(
      hullPos,
      [s0.midW, s0.midY, s0.z],
      [s1.midW, s1.midY, s1.z],
      [s1.botW, s1.botY, s1.z],
      [s0.botW, s0.botY, s0.z]
    );

    pushQuad(
      hullPos,
      [-s1.halfW, s1.topY, s1.z],
      [-s0.halfW, s0.topY, s0.z],
      [-s0.midW, s0.midY, s0.z],
      [-s1.midW, s1.midY, s1.z]
    );
    pushQuad(
      hullPos,
      [-s1.midW, s1.midY, s1.z],
      [-s0.midW, s0.midY, s0.z],
      [-s0.botW, s0.botY, s0.z],
      [-s1.botW, s1.botY, s1.z]
    );

    pushQuad(
      hullPos,
      [s0.botW, s0.botY, s0.z],
      [s1.botW, s1.botY, s1.z],
      [-s1.botW, s1.botY, s1.z],
      [-s0.botW, s0.botY, s0.z]
    );

    const ridgeFracs = [0.28, 0.56, 0.82];
    for (let r = 0; r < ridgeFracs.length; r++) {
      const f = ridgeFracs[r];
      const lerpW0 =
        f < 0.5
          ? THREE.MathUtils.lerp(s0.botW, s0.midW, f * 2)
          : THREE.MathUtils.lerp(s0.midW, s0.halfW, (f - 0.5) * 2);
      const lerpY0 =
        f < 0.5
          ? THREE.MathUtils.lerp(s0.botY, s0.midY, f * 2)
          : THREE.MathUtils.lerp(s0.midY, s0.topY, (f - 0.5) * 2);
      const lerpW1 =
        f < 0.5
          ? THREE.MathUtils.lerp(s1.botW, s1.midW, f * 2)
          : THREE.MathUtils.lerp(s1.midW, s1.halfW, (f - 0.5) * 2);
      const lerpY1 =
        f < 0.5
          ? THREE.MathUtils.lerp(s1.botY, s1.midY, f * 2)
          : THREE.MathUtils.lerp(s1.midY, s1.topY, (f - 0.5) * 2);
      const lip = 0.03;
      const bandH = 0.036;

      pushQuad(
        strakePos,
        [lerpW0 + lip, lerpY0 + bandH, s0.z],
        [lerpW1 + lip, lerpY1 + bandH, s1.z],
        [lerpW1 + lip, lerpY1, s1.z],
        [lerpW0 + lip, lerpY0, s0.z]
      );
      pushQuad(
        strakePos,
        [-(lerpW1 + lip), lerpY1 + bandH, s1.z],
        [-(lerpW0 + lip), lerpY0 + bandH, s0.z],
        [-(lerpW0 + lip), lerpY0, s0.z],
        [-(lerpW1 + lip), lerpY1, s1.z]
      );
    }

    const railH = 0.058;
    const railOut = 0.052;
    const railIn = 0.062;
    for (const side of [1, -1]) {
      const x0Out = side * (s0.halfW + railOut);
      const x0In = side * Math.max(0.01, s0.halfW - railIn);
      const x1Out = side * (s1.halfW + railOut);
      const x1In = side * Math.max(0.01, s1.halfW - railIn);
      const y0Top = s0.topY + railH;
      const y1Top = s1.topY + railH;

      if (side > 0) {
        pushQuad(gunwalePos, [x0In, y0Top, s0.z], [x1In, y1Top, s1.z], [x1Out, y1Top, s1.z], [x0Out, y0Top, s0.z]);
        pushQuad(gunwalePos, [x0Out, y0Top, s0.z], [x1Out, y1Top, s1.z], [x1Out, s1.topY - 0.02, s1.z], [x0Out, s0.topY - 0.02, s0.z]);
        pushQuad(gunwalePos, [x1In, y1Top, s1.z], [x0In, y0Top, s0.z], [x0In, s0.topY - 0.02, s0.z], [x1In, s1.topY - 0.02, s1.z]);
      } else {
        pushQuad(gunwalePos, [x0Out, y0Top, s0.z], [x1Out, y1Top, s1.z], [x1In, y1Top, s1.z], [x0In, y0Top, s0.z]);
        pushQuad(gunwalePos, [x1Out, y1Top, s1.z], [x0Out, y0Top, s0.z], [x0Out, s0.topY - 0.02, s0.z], [x1Out, s1.topY - 0.02, s1.z]);
        pushQuad(gunwalePos, [x0In, y0Top, s0.z], [x1In, y1Top, s1.z], [x1In, s1.topY - 0.02, s1.z], [x0In, s0.topY - 0.02, s0.z]);
      }
    }
  }

  const st = sections[0];
  pushQuad(
    hullPos,
    [-st.halfW, st.topY, st.z],
    [st.halfW, st.topY, st.z],
    [st.midW, st.midY, st.z],
    [-st.midW, st.midY, st.z]
  );
  pushQuad(
    hullPos,
    [-st.midW, st.midY, st.z],
    [st.midW, st.midY, st.z],
    [st.botW, st.botY, st.z],
    [-st.botW, st.botY, st.z]
  );
  pushQuad(
    gunwalePos,
    [-st.halfW - 0.05, st.topY + 0.058, st.z - 0.04],
    [st.halfW + 0.05, st.topY + 0.058, st.z - 0.04],
    [st.halfW + 0.05, st.topY + 0.058, st.z + 0.07],
    [-st.halfW - 0.05, st.topY + 0.058, st.z + 0.07]
  );

  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(hullPos, 3));
  hullGeo.computeVertexNormals();

  const strakeGeo = new THREE.BufferGeometry();
  strakeGeo.setAttribute('position', new THREE.Float32BufferAttribute(strakePos, 3));
  strakeGeo.computeVertexNormals();

  const gunwaleGeo = new THREE.BufferGeometry();
  gunwaleGeo.setAttribute('position', new THREE.Float32BufferAttribute(gunwalePos, 3));
  gunwaleGeo.computeVertexNormals();

  return { hullGeo, strakeGeo, gunwaleGeo };
}

function buildRowerGeometries() {
  const torsoPts = [
    new THREE.Vector2(0.146, 0.0),
    new THREE.Vector2(0.142, 0.08),
    new THREE.Vector2(0.16, 0.2),
    new THREE.Vector2(0.192, 0.34),
    new THREE.Vector2(0.195, 0.44),
    new THREE.Vector2(0.142, 0.49),
    new THREE.Vector2(0.08, 0.52),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoPts, 12);
  torsoGeo.scale(1.06, 1.0, 0.74);
  torsoGeo.computeVertexNormals();

  const hoodPts = [
    new THREE.Vector2(0.15, -0.02),
    new THREE.Vector2(0.14, 0.05),
    new THREE.Vector2(0.135, 0.14),
    new THREE.Vector2(0.12, 0.22),
    new THREE.Vector2(0.084, 0.28),
    new THREE.Vector2(0.035, 0.31),
    new THREE.Vector2(0.005, 0.32),
  ];
  const hoodGeo = new THREE.LatheGeometry(hoodPts, 12);
  hoodGeo.scale(0.95, 1.0, 1.15);
  hoodGeo.computeVertexNormals();

  const headPts = [
    new THREE.Vector2(0.058, 0.0),
    new THREE.Vector2(0.082, 0.045),
    new THREE.Vector2(0.098, 0.115),
    new THREE.Vector2(0.102, 0.175),
    new THREE.Vector2(0.084, 0.225),
    new THREE.Vector2(0.04, 0.25),
    new THREE.Vector2(0.005, 0.258),
  ];
  const headGeo = new THREE.LatheGeometry(headPts, 12);
  headGeo.scale(0.92, 1.0, 1.04);
  headGeo.computeVertexNormals();

  const segX = 8;
  const segY = 10;
  const cloakGeo = new THREE.PlaneGeometry(0.95, 1.08, segX, segY);
  const posAttr = cloakGeo.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;
  const restX = new Float32Array(count);
  const restY = new Float32Array(count);
  const restZ = new Float32Array(count);
  const uArr = new Float32Array(count);
  const vArr = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const col = i % (segX + 1);
    const row = Math.floor(i / (segX + 1));
    const u = col / segX;
    const v = row / segY;
    const cu = u * 2 - 1;
    const halfW = THREE.MathUtils.lerp(0.21, 0.5, Math.pow(v, 0.85));
    const x = cu * halfW;
    const ragged = Math.sin(u * Math.PI * 5 + 0.5) * 0.045;
    const y = -v * 0.92 + (v > 0.7 ? ((v - 0.7) / 0.3) * ragged : 0);
    const z = -0.04 - v * 0.14 + Math.sin(cu * Math.PI * 2.5) * 0.025 * v;
    restX[i] = x;
    restY[i] = y;
    restZ[i] = z;
    uArr[i] = u;
    vArr[i] = v;
    posAttr.setXYZ(i, x, y, z);
  }
  posAttr.needsUpdate = true;
  cloakGeo.computeVertexNormals();

  return { torsoGeo, hoodGeo, headGeo, cloakGeo, restX, restY, restZ, uArr, vArr, count };
}

export function BoatEntity() {
  const mode = useGameStore((s) => s.mode);
  const classId = useGameStore((s) => s.classId);
  const lanternOn = useGameStore((s) => s.lanternOn);

  const isAboard = mode === 'BOAT';

  const boatGroupRef = useRef<THREE.Group>(null);
  const portOarRef = useRef<THREE.Group>(null);
  const stbdOarRef = useRef<THREE.Group>(null);
  const rudderRef = useRef<THREE.Group>(null);
  const sailTailRef = useRef<THREE.Mesh>(null);
  const bilgeWaterRef = useRef<THREE.Mesh>(null);
  const bowLightRef = useRef<THREE.PointLight>(null);
  const sternLightRef = useRef<THREE.PointLight>(null);

  const rowerTorsoRef = useRef<THREE.Group>(null);
  const rowerHeadRef = useRef<THREE.Group>(null);
  const rowerLeftArmRef = useRef<THREE.Group>(null);
  const rowerLeftForearmRef = useRef<THREE.Group>(null);
  const rowerRightArmRef = useRef<THREE.Group>(null);
  const rowerRightForearmRef = useRef<THREE.Group>(null);

  const wakeMeshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const wakePoolRef = useRef<WakeParticle[]>(
    Array.from({ length: WAKE_COUNT }, (_, i) => ({
      x: 0,
      y: -10,
      z: 0,
      age: 99,
      life: 1.0,
      side: i % 2 === 0 ? 1 : -1,
      baseScale: 0.35,
    }))
  );
  const wakeSpawnTimerRef = useRef(0);
  const wakeCursorRef = useRef(0);

  const splashMeshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const splashPoolRef = useRef<SplashDroplet[]>(
    Array.from({ length: SPLASH_COUNT }, () => ({
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 99,
      life: 0.55,
    }))
  );
  const splashCursorRef = useRef(0);
  const prevOarDipRef = useRef(0);
  const bowSprayTimerRef = useRef(0);
  const cloakFrameRef = useRef(0);

  const { hullGeo, strakeGeo, gunwaleGeo } = useMemo(() => buildClinkerHullGeometry(), []);
  const rowerGeos = useMemo(() => buildRowerGeometries(), []);

  const mats = useMemo(() => {
    const hullDark = createBdToonMaterial('#2d241c', {
      textureKind: 'wood',
      textureRepeat: 3,
      doubleSide: true,
      rimColor: '#6f8288',
      rimStrength: 0.25,
      rimPower: 3.2,
    });
    const hullStrake = createBdToonMaterial('#221b14', {
      textureKind: 'wood',
      textureRepeat: 2,
      doubleSide: true,
    });
    const hullPlank = createBdToonMaterial('#3c2f23', {
      textureKind: 'wood',
      textureRepeat: 2,
    });
    const gunwale = createBdToonMaterial('#1d1610', {
      textureKind: 'wood',
      rimColor: '#6e7e82',
      rimStrength: 0.22,
    });
    const oarWood = createBdToonMaterial('#4f3c29', { textureKind: 'wood', textureRepeat: 2 });
    const crateWood = createBdToonMaterial('#3b2d20', { textureKind: 'wood' });
    const harpWood = createBdToonMaterial('#5c3e26', { textureKind: 'wood' });
    const sailLinen = createBdToonMaterial('#7d7768', {
      hatch: true,
      doubleSide: true,
      hatchRepeat: 3,
      rimColor: '#99a4a3',
      rimStrength: 0.2,
    });
    const rope = createBdToonMaterial('#73654a', { hatch: true });
    const bronze = createBdToonMaterial('#91723a', {
      emissive: '#38280b',
      emissiveIntensity: 0.25,
    });
    const goldCirclet = createBdToonMaterial('#c99c42', {
      emissive: '#593d10',
      emissiveIntensity: 0.36,
    });
    const shieldWood = createBdToonMaterial('#313b3e', { textureKind: 'wood' });
    const leather = createBdToonMaterial('#221a14', { hatch: true });
    const wolfFur = createBdToonMaterial('#5c5347', { hatch: true, rimColor: '#99978e', rimStrength: 0.24 });
    const seaScarf = createBdToonMaterial('#4d585a', { hatch: true });
    const hairWarrior = createBdToonMaterial('#6e5738', { hatch: true });
    const hairDark = createBdToonMaterial('#1e1a1b', { hatch: true });
    const antlerDark = createBdToonMaterial('#2f2a22', { hatch: true, rimColor: '#778578', rimStrength: 0.25 });
    const hoodShadow = createBdToonMaterial('#090c0d', { hatch: false });
    const sleeveLinen = createBdToonMaterial('#46443d', { hatch: true });
    const iron = createBdToonMaterial('#23292d', {
      hatch: false,
      rimColor: '#8d9ca0',
      rimStrength: 0.3,
    });
    const bladeSteel = createBdToonMaterial('#738087', { hatch: false });
    const skin = createBdToonMaterial('#a2836c', { hatch: false });
    const lanternGlow = new THREE.MeshBasicMaterial({ color: '#eb9c38' });
    const lanternDim = new THREE.MeshBasicMaterial({ color: '#4d3b24' });
    const bilgeMat = new THREE.MeshToonMaterial({
      color: '#11292e',
      transparent: true,
      opacity: 0.82,
    });
    const wakeMat = new THREE.MeshBasicMaterial({
      color: '#c4d4d6',
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const splashMat = new THREE.MeshBasicMaterial({
      color: '#d4e2e4',
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
    });

    const classTorsoHex =
      classId === 'garde-menhir'
        ? '#453325'
        : classId === 'passeur-ecume'
        ? '#22343e'
        : classId === 'barde-tisseur'
        ? '#362538'
        : '#222d24';
    const classCloakHex =
      classId === 'garde-menhir'
        ? '#2d312c'
        : classId === 'passeur-ecume'
        ? '#20313a'
        : classId === 'barde-tisseur'
        ? '#312333'
        : '#1e2b22';

    const playerTorso = createBdToonMaterial(classTorsoHex, { hatch: true, hatchRepeat: 2 });
    const playerCloak = createBdToonMaterial(classCloakHex, {
      hatch: true,
      doubleSide: true,
      hatchRepeat: 3,
      rimColor: classId === 'ombrier-yeun' ? '#589c86' : '#7a8a8e',
      rimStrength: 0.25,
    });
    const outline = createInkOutlineMaterial('#0b0f11');

    return {
      hullDark,
      hullStrake,
      hullPlank,
      gunwale,
      oarWood,
      crateWood,
      harpWood,
      sailLinen,
      rope,
      bronze,
      goldCirclet,
      shieldWood,
      leather,
      wolfFur,
      seaScarf,
      hairWarrior,
      hairDark,
      antlerDark,
      hoodShadow,
      sleeveLinen,
      iron,
      bladeSteel,
      skin,
      lanternGlow,
      lanternDim,
      bilgeMat,
      wakeMat,
      splashMat,
      playerTorso,
      playerCloak,
      outline,
    };
  }, [classId]);

  useEffect(() => {
    return () => {
      hullGeo.dispose();
      strakeGeo.dispose();
      gunwaleGeo.dispose();
      rowerGeos.torsoGeo.dispose();
      rowerGeos.hoodGeo.dispose();
      rowerGeos.headGeo.dispose();
      rowerGeos.cloakGeo.dispose();
      mats.hullDark.dispose();
      mats.hullStrake.dispose();
      mats.hullPlank.dispose();
      mats.gunwale.dispose();
      mats.oarWood.dispose();
      mats.crateWood.dispose();
      mats.harpWood.dispose();
      mats.sailLinen.dispose();
      mats.rope.dispose();
      mats.bronze.dispose();
      mats.goldCirclet.dispose();
      mats.shieldWood.dispose();
      mats.leather.dispose();
      mats.wolfFur.dispose();
      mats.seaScarf.dispose();
      mats.hairWarrior.dispose();
      mats.hairDark.dispose();
      mats.antlerDark.dispose();
      mats.hoodShadow.dispose();
      mats.sleeveLinen.dispose();
      mats.iron.dispose();
      mats.bladeSteel.dispose();
      mats.skin.dispose();
      mats.lanternGlow.dispose();
      mats.lanternDim.dispose();
      mats.bilgeMat.dispose();
      mats.wakeMat.dispose();
      mats.splashMat.dispose();
      mats.playerTorso.dispose();
      mats.playerCloak.dispose();
    };
  }, [hullGeo, strakeGeo, gunwaleGeo, rowerGeos, mats]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const boat = runtimeState.boat;

    if (boatGroupRef.current) {
      boatGroupRef.current.position.set(boat.x, boat.y, boat.z);
      boatGroupRef.current.rotation.set(boat.pitch, boat.yaw, boat.roll, 'YXZ');
    }

    const strokePower = 0.24 + boat.oarStrokeBoost * 0.6;
    const sweep = Math.sin(boat.oarPhase) * strokePower;
    const dip = Math.cos(boat.oarPhase) * (0.15 + boat.oarStrokeBoost * 0.28);

    if (portOarRef.current) {
      portOarRef.current.rotation.y = -0.22 + sweep;
      portOarRef.current.rotation.z = -0.34 - dip;
    }
    if (stbdOarRef.current) {
      stbdOarRef.current.rotation.y = 0.22 - sweep;
      stbdOarRef.current.rotation.z = 0.34 + dip;
    }

    if (rudderRef.current) {
      const targetRudder = THREE.MathUtils.clamp(-boat.angularVel * 0.55, -0.55, 0.55);
      rudderRef.current.rotation.y = THREE.MathUtils.lerp(
        rudderRef.current.rotation.y,
        targetRudder,
        Math.min(1, dt * 8)
      );
    }

    if (sailTailRef.current) {
      sailTailRef.current.rotation.x = 0.15 + Math.sin(t * 5.2) * 0.14 + Math.cos(t * 8.4) * 0.06;
      sailTailRef.current.rotation.z = Math.sin(t * 3.7) * 0.08;
    }

    const boatSpeed = Math.hypot(boat.vx, boat.vz);
    if (isAboard) {
      const pullCurve = Math.sin(boat.oarPhase);
      const leanAngle = -0.14 + pullCurve * (0.18 + boat.oarStrokeBoost * 0.32);
      if (rowerTorsoRef.current) {
        rowerTorsoRef.current.rotation.x = leanAngle;
        rowerTorsoRef.current.rotation.z = THREE.MathUtils.clamp(-boat.angularVel * 0.14, -0.18, 0.18);
      }
      if (rowerHeadRef.current) {
        rowerHeadRef.current.rotation.x = -leanAngle * 0.5 + Math.sin(t * 1.8) * 0.025;
        rowerHeadRef.current.rotation.y = THREE.MathUtils.clamp(boat.angularVel * 0.2, -0.26, 0.26);
      }
      const armReach = pullCurve * (0.34 + boat.oarStrokeBoost * 0.42);
      const armLift = Math.cos(boat.oarPhase) * (0.12 + boat.oarStrokeBoost * 0.15);
      if (rowerLeftArmRef.current) {
        rowerLeftArmRef.current.rotation.set(0.62 + armReach, 0.16, 0.42 - armLift);
      }
      if (rowerLeftForearmRef.current) {
        rowerLeftForearmRef.current.rotation.x = 0.48 - armReach * 0.5;
      }
      if (rowerRightArmRef.current) {
        rowerRightArmRef.current.rotation.set(0.62 + armReach, -0.16, -0.42 + armLift);
      }
      if (rowerRightForearmRef.current) {
        rowerRightForearmRef.current.rotation.x = 0.48 - armReach * 0.5;
      }

      const posAttr = rowerGeos.cloakGeo.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const gust = 0.45 + Math.sin(t * 2.1) * 0.2 + Math.min(0.6, boatSpeed * 0.08);
      const sideWind = 0.22 * gust + THREE.MathUtils.clamp(-boat.angularVel * 0.16, -0.4, 0.4);
      const backWind = -0.35 * gust;

      for (let i = 0; i < rowerGeos.count; i++) {
        const v = rowerGeos.vArr[i];
        const u = rowerGeos.uArr[i];
        const v2 = v * v;
        const ripple = Math.sin(v * 6.4 - t * 5.6 + u * 2.8) * 0.075 * v2;
        const dx = sideWind * v2 + ripple;
        const dz = backWind * v2 + Math.cos(v * 8.2 - t * 6.4 - u * 3.1) * 0.055 * v2;
        const liftY = Math.min(0.32, (Math.abs(dx) + Math.abs(dz)) * 0.28) * v;
        const idx3 = i * 3;
        arr[idx3] = rowerGeos.restX[i] + dx;
        arr[idx3 + 1] = rowerGeos.restY[i] + liftY;
        arr[idx3 + 2] = rowerGeos.restZ[i] + dz;
      }
      posAttr.needsUpdate = true;
      cloakFrameRef.current = (cloakFrameRef.current + 1) & 1;
      if (cloakFrameRef.current === 0) {
        rowerGeos.cloakGeo.computeVertexNormals();
      }
    }

    if (bilgeWaterRef.current) {
      const pct = Math.max(0, Math.min(1, boat.waterLevel / 100));
      bilgeWaterRef.current.visible = pct > 0.02;
      bilgeWaterRef.current.position.y = -0.16 + pct * 0.44;
      const wScale = 0.65 + pct * 0.38;
      bilgeWaterRef.current.scale.set(wScale, 1, 0.78 + pct * 0.22);
    }

    const flicker = 1 + Math.sin(t * 8.4) * 0.07 + Math.cos(t * 14.1) * 0.04;
    if (bowLightRef.current) {
      bowLightRef.current.intensity = (lanternOn ? 5.2 : 2.8) * flicker;
    }
    if (sternLightRef.current) {
      sternLightRef.current.intensity = (lanternOn ? 2.4 : 1.1) * flicker;
    }

    const sinY = Math.sin(boat.yaw);
    const cosY = Math.cos(boat.yaw);
    const sPool = splashPoolRef.current;

    if (isAboard && prevOarDipRef.current <= 0.1 && dip > 0.1 && boat.oarStrokeBoost > 0.25) {
      for (let sIdx = 0; sIdx < OAR_SIDES.length; sIdx++) {
        const side = OAR_SIDES[sIdx];
        for (let k = 0; k < 2; k++) {
          const idx = splashCursorRef.current % SPLASH_COUNT;
          splashCursorRef.current++;
          const d = sPool[idx];
          const bladeLat = side * (2.6 + k * 0.22);
          const bladeLong = -0.15 + (k - 0.5) * 0.28;
          d.x = boat.x + sinY * bladeLong + cosY * bladeLat;
          d.y = boat.y + 0.08;
          d.z = boat.z + cosY * bladeLong - sinY * bladeLat;
          d.vx = cosY * side * (0.9 + k * 0.45) - sinY * (0.6 + k * 0.3);
          d.vy = 1.65 + k * 0.65 + boat.oarStrokeBoost * 0.9;
          d.vz = -sinY * side * (0.9 + k * 0.45) - cosY * (0.6 + k * 0.3);
          d.age = 0;
          d.life = 0.48 + k * 0.14;
        }
      }
    }
    prevOarDipRef.current = dip;

    if (boatSpeed > 1.8) {
      bowSprayTimerRef.current += dt;
      if (bowSprayTimerRef.current >= 0.14) {
        bowSprayTimerRef.current = 0;
        const side = splashCursorRef.current % 2 === 0 ? 1 : -1;
        const idx = splashCursorRef.current % SPLASH_COUNT;
        splashCursorRef.current++;
        const d = sPool[idx];
        d.x = boat.x + sinY * 1.95 + cosY * (side * 0.34);
        d.y = boat.y + 0.14;
        d.z = boat.z + cosY * 1.95 - sinY * (side * 0.34);
        d.vx = cosY * side * (1.1 + boatSpeed * 0.14) - sinY * 0.4;
        d.vy = 1.3 + Math.min(1.2, boatSpeed * 0.18);
        d.vz = -sinY * side * (1.1 + boatSpeed * 0.14) - cosY * 0.4;
        d.age = 0;
        d.life = 0.44;
      }
    }

    for (let i = 0; i < SPLASH_COUNT; i++) {
      const d = sPool[i];
      const mesh = splashMeshRefs.current[i];
      if (!mesh) continue;
      if (d.age < d.life) {
        d.age += dt;
        d.vy -= 5.8 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;
        const norm = d.age / d.life;
        mesh.visible = d.y > -0.15;
        mesh.position.set(d.x, Math.max(0.02, d.y), d.z);
        const sc = (1 - norm * 0.65) * 0.24;
        mesh.scale.setScalar(Math.max(0.01, sc));
      } else {
        mesh.visible = false;
      }
    }

    const pool = wakePoolRef.current;
    if (boatSpeed > 0.5) {
      wakeSpawnTimerRef.current += dt;
      const interval = Math.max(0.045, 0.18 - boatSpeed * 0.016);
      if (wakeSpawnTimerRef.current >= interval) {
        wakeSpawnTimerRef.current = 0;
        const idx = wakeCursorRef.current % WAKE_COUNT;
        wakeCursorRef.current++;
        const p = pool[idx];
        const isBowSpray = idx % 3 === 0;
        const sideOffset = p.side * (isBowSpray ? 0.65 : 0.48);
        const longOffset = isBowSpray ? 1.45 : -2.12;
        p.x = boat.x + sinY * longOffset + cosY * sideOffset;
        p.y = boat.y + 0.05;
        p.z = boat.z + cosY * longOffset - sinY * sideOffset;
        p.age = 0;
        p.life = (isBowSpray ? 0.65 : 1.15) + Math.min(0.45, boatSpeed * 0.06);
        p.baseScale = isBowSpray ? 0.28 : 0.42;
      }
    }

    for (let i = 0; i < WAKE_COUNT; i++) {
      const p = pool[i];
      const mesh = wakeMeshRefs.current[i];
      if (!mesh) continue;
      if (p.age < p.life) {
        p.age += dt;
        const norm = p.age / p.life;
        mesh.visible = true;
        mesh.position.set(p.x, Math.max(0.04, p.y), p.z);
        const s = p.baseScale + norm * 1.35;
        mesh.scale.set(s, 1, s);
      } else {
        mesh.visible = false;
      }
    }
  });

  return (
    <>
      <group ref={boatGroupRef}>
        <mesh geometry={hullGeo} material={mats.hullDark} castShadow receiveShadow />
        <mesh geometry={hullGeo} scale={[1.018, 1.022, 1.012]} material={mats.outline} />
        <mesh geometry={strakeGeo} material={mats.hullStrake} castShadow />
        <mesh geometry={gunwaleGeo} material={mats.gunwale} castShadow />

        <mesh position={[0, -0.15, -0.08]} material={mats.hullPlank} receiveShadow>
          <boxGeometry args={[0.94, 0.06, 3.05]} />
        </mesh>
        {[-1.55, -0.88, -0.2, 0.5, 1.18].map((zPos, i) => (
          <mesh key={i} position={[0, 0.1, zPos]} material={mats.gunwale}>
            <boxGeometry args={[i === 0 || i === 4 ? 1.44 : 1.88, 0.08, 0.08]} />
          </mesh>
        ))}

        <mesh position={[0, 0.28, -1.66]} material={mats.hullPlank} castShadow>
          <boxGeometry args={[1.32, 0.075, 0.46]} />
        </mesh>
        <mesh position={[0, 0.26, -0.12]} material={mats.hullPlank} castShadow>
          <boxGeometry args={[1.92, 0.085, 0.44]} />
        </mesh>
        <mesh position={[0, 0.3, 1.18]} material={mats.hullPlank} castShadow>
          <boxGeometry args={[1.44, 0.075, 0.42]} />
        </mesh>

        <mesh position={[1.05, 0.56, 0.05]} material={mats.iron}>
          <cylinderGeometry args={[0.025, 0.03, 0.14, 6]} />
        </mesh>
        <mesh position={[-1.05, 0.56, 0.05]} material={mats.iron}>
          <cylinderGeometry args={[0.025, 0.03, 0.14, 6]} />
        </mesh>

        {/* Reefed weathered linen sail on low stepped stub-mast */}
        <group position={[0, 0.26, 0.88]}>
          <mesh position={[0, 0.05, 0]} material={mats.gunwale}>
            <boxGeometry args={[0.28, 0.12, 0.28]} />
          </mesh>
          <mesh position={[0, 0.78, 0]} material={mats.oarWood} castShadow>
            <cylinderGeometry args={[0.036, 0.054, 1.48, 8]} />
          </mesh>
          <mesh position={[0, 1.32, 0]} material={mats.iron}>
            <cylinderGeometry args={[0.044, 0.046, 0.08, 8]} />
          </mesh>
          <group position={[0, 1.32, 0.05]} rotation={[0, 0, 0.05]}>
            <mesh rotation={[0, 0, Math.PI * 0.5]} material={mats.oarWood} castShadow>
              <cylinderGeometry args={[0.024, 0.028, 1.72, 7]} />
            </mesh>
            <mesh position={[0, -0.07, 0.03]} rotation={[0, 0, Math.PI * 0.5]} material={mats.sailLinen} castShadow>
              <cylinderGeometry args={[0.085, 0.095, 1.48, 8]} />
            </mesh>
            {[-0.55, -0.18, 0.18, 0.55].map((xPos, i) => (
              <mesh key={i} position={[xPos, -0.06, 0.03]} rotation={[0, Math.PI * 0.5, 0]} material={mats.rope}>
                <torusGeometry args={[0.092, 0.013, 5, 10]} />
              </mesh>
            ))}
            <mesh ref={sailTailRef} position={[0, -0.24, 0.04]} material={mats.sailLinen} castShadow>
              <boxGeometry args={[1.38, 0.24, 0.025]} />
            </mesh>
          </group>
          <mesh position={[0.48, 0.72, -0.1]} rotation={[0.08, 0, -0.58]} material={mats.rope}>
            <cylinderGeometry args={[0.011, 0.011, 1.42, 5]} />
          </mesh>
          <mesh position={[-0.48, 0.72, -0.1]} rotation={[0.08, 0, 0.58]} material={mats.rope}>
            <cylinderGeometry args={[0.011, 0.011, 1.42, 5]} />
          </mesh>
        </group>

        {/* High curved Breton stempost prow */}
        <group position={[0, 0.56, 2.26]}>
          <mesh position={[0, -0.05, 0.04]} rotation={[0.42, 0, 0]} material={mats.gunwale} castShadow>
            <boxGeometry args={[0.14, 0.74, 0.16]} />
          </mesh>
          <mesh position={[0, 0.46, 0.14]} rotation={[0.08, 0, 0]} material={mats.gunwale} castShadow>
            <boxGeometry args={[0.125, 0.62, 0.145]} />
          </mesh>
          <mesh position={[0, 0.8, 0.08]} rotation={[-0.36, 0, 0]} material={mats.gunwale}>
            <boxGeometry args={[0.115, 0.24, 0.15]} />
          </mesh>
        </group>

        {/* Warm caged bow lantern */}
        <group position={[0, 1.15, 2.18]}>
          <mesh position={[0, 0.12, 0.1]} rotation={[0.4, 0, 0]} material={mats.iron}>
            <cylinderGeometry args={[0.018, 0.022, 0.26, 6]} />
          </mesh>
          <mesh position={[0, 0.08, 0]} material={mats.iron}>
            <coneGeometry args={[0.125, 0.095, 6]} />
          </mesh>
          <mesh position={[0, -0.04, 0]} material={lanternOn ? mats.lanternGlow : mats.lanternDim}>
            <cylinderGeometry args={[0.082, 0.072, 0.165, 6]} />
          </mesh>
          {[0, 1.57, 3.14, 4.71].map((ang, i) => (
            <mesh
              key={i}
              position={[Math.cos(ang) * 0.084, -0.04, Math.sin(ang) * 0.084]}
              material={mats.iron}
            >
              <boxGeometry args={[0.014, 0.175, 0.014]} />
            </mesh>
          ))}
          <mesh position={[0, -0.14, 0]} material={mats.bronze}>
            <cylinderGeometry args={[0.094, 0.078, 0.04, 6]} />
          </mesh>
          <pointLight
            ref={bowLightRef}
            position={[0, 0.04, 0.12]}
            color="#eb9c38"
            intensity={5.2}
            distance={15}
            decay={1.8}
          />
        </group>

        {/* Stern hanging lantern */}
        <group position={[-0.56, 0.78, -2.14]}>
          <mesh position={[0, -0.12, 0]} material={mats.iron}>
            <cylinderGeometry args={[0.02, 0.024, 0.36, 6]} />
          </mesh>
          <mesh position={[0, 0.08, -0.08]} material={mats.iron}>
            <coneGeometry args={[0.092, 0.072, 6]} />
          </mesh>
          <mesh position={[0, -0.01, -0.08]} material={lanternOn ? mats.lanternGlow : mats.lanternDim}>
            <cylinderGeometry args={[0.064, 0.056, 0.125, 6]} />
          </mesh>
          <mesh position={[0, -0.09, -0.08]} material={mats.bronze}>
            <cylinderGeometry args={[0.07, 0.058, 0.032, 6]} />
          </mesh>
          <pointLight
            ref={sternLightRef}
            position={[0, -0.02, -0.16]}
            color="#eb9c38"
            intensity={2.4}
            distance={8}
            decay={2}
          />
        </group>

        {/* Stern rudder & tiller */}
        <group ref={rudderRef} position={[0, 0.24, -2.2]}>
          <mesh position={[0, 0.18, 0.01]} material={mats.iron}>
            <boxGeometry args={[0.1, 0.06, 0.09]} />
          </mesh>
          <mesh position={[0, -0.26, -0.14]} material={mats.gunwale} castShadow>
            <boxGeometry args={[0.072, 0.78, 0.34]} />
          </mesh>
          <mesh position={[0, 0.24, -0.03]} material={mats.gunwale}>
            <cylinderGeometry args={[0.044, 0.048, 0.42, 6]} />
          </mesh>
          <mesh position={[0, 0.44, 0.34]} rotation={[0.08, 0, 0]} material={mats.oarWood} castShadow>
            <boxGeometry args={[0.062, 0.056, 0.78]} />
          </mesh>
        </group>

        {/* Coiled wet hemp rope & provision crate */}
        <group position={[0.24, 0.02, 1.56]}>
          <mesh rotation={[Math.PI * 0.5, 0, 0]} material={mats.rope}>
            <torusGeometry args={[0.22, 0.052, 6, 14]} />
          </mesh>
          <mesh position={[0, 0.062, 0]} rotation={[Math.PI * 0.5, 0, 0]} material={mats.rope}>
            <torusGeometry args={[0.15, 0.048, 6, 12]} />
          </mesh>
          <mesh position={[0, 0.11, 0]} rotation={[Math.PI * 0.5, 0, 0]} material={mats.rope}>
            <torusGeometry args={[0.08, 0.038, 6, 10]} />
          </mesh>
        </group>
        <group position={[-0.32, 0.1, -0.92]} rotation={[0, 0.14, 0]}>
          <mesh material={mats.crateWood} castShadow>
            <boxGeometry args={[0.46, 0.36, 0.52]} />
          </mesh>
          <mesh position={[0, 0.185, 0]} material={mats.gunwale}>
            <boxGeometry args={[0.48, 0.03, 0.08]} />
          </mesh>
        </group>

        {/* Weathered dark Celtic buckler shield */}
        <group position={[1.01, 0.36, -0.78]} rotation={[0, Math.PI * 0.5, 0.14]}>
          <mesh rotation={[Math.PI * 0.5, 0, 0]} material={mats.shieldWood} castShadow>
            <cylinderGeometry args={[0.35, 0.35, 0.055, 14]} />
          </mesh>
          <mesh position={[0, 0, 0.015]} material={mats.iron}>
            <torusGeometry args={[0.345, 0.026, 6, 16]} />
          </mesh>
          <mesh position={[0, 0, 0.03]} material={mats.iron}>
            <boxGeometry args={[0.66, 0.042, 0.016]} />
          </mesh>
          <mesh position={[0, 0, 0.03]} rotation={[0, 0, Math.PI * 0.5]} material={mats.iron}>
            <boxGeometry args={[0.66, 0.042, 0.016]} />
          </mesh>
          <mesh position={[0, 0, 0.042]} material={mats.iron}>
            <sphereGeometry args={[0.088, 10, 8]} />
          </mesh>
        </group>

        <mesh
          ref={bilgeWaterRef}
          position={[0, -0.14, 0]}
          rotation={[-Math.PI * 0.5, 0, 0]}
          material={mats.bilgeMat}
          visible={false}
        >
          <planeGeometry args={[1.45, 3.25]} />
        </mesh>

        {/* Port & Starboard Oars */}
        <group ref={portOarRef} position={[1.05, 0.54, 0.05]}>
          <mesh position={[0.92, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.oarWood} castShadow>
            <cylinderGeometry args={[0.03, 0.04, 2.7, 7]} />
          </mesh>
          <mesh position={[0, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.leather}>
            <cylinderGeometry args={[0.045, 0.045, 0.22, 6]} />
          </mesh>
          <mesh position={[2.26, 0, 0]} material={mats.oarWood} castShadow>
            <boxGeometry args={[0.72, 0.038, 0.22]} />
          </mesh>
        </group>
        <group ref={stbdOarRef} position={[-1.05, 0.54, 0.05]}>
          <mesh position={[-0.92, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.oarWood} castShadow>
            <cylinderGeometry args={[0.03, 0.04, 2.7, 7]} />
          </mesh>
          <mesh position={[0, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.leather}>
            <cylinderGeometry args={[0.045, 0.045, 0.22, 6]} />
          </mesh>
          <mesh position={[-2.26, 0, 0]} material={mats.oarWood} castShadow>
            <boxGeometry args={[0.72, 0.038, 0.22]} />
          </mesh>
        </group>

        {/* CLASS-DISTINCT V4 HERO ABOARD WHEN ROWING (facing bow +Z, back facing camera -Z!) */}
        {isAboard && (
          <group position={[0, 0.3, -0.14]}>
            <mesh position={[0, 0.07, 0]} material={mats.leather}>
              <boxGeometry args={[0.3, 0.14, 0.26]} />
            </mesh>
            <group position={[0.13, 0.05, 0.15]}>
              <mesh position={[0, -0.02, 0.16]} rotation={[1.28, 0, 0]} material={mats.leather}>
                <capsuleGeometry args={[0.072, 0.26, 4, 7]} />
              </mesh>
              <mesh position={[0, -0.22, 0.36]} rotation={[0.18, 0, 0]} material={mats.leather}>
                <cylinderGeometry args={[0.072, 0.06, 0.36, 7]} />
              </mesh>
            </group>
            <group position={[-0.13, 0.05, 0.15]}>
              <mesh position={[0, -0.02, 0.16]} rotation={[1.28, 0, 0]} material={mats.leather}>
                <capsuleGeometry args={[0.072, 0.26, 4, 7]} />
              </mesh>
              <mesh position={[0, -0.22, 0.36]} rotation={[0.18, 0, 0]} material={mats.leather}>
                <cylinderGeometry args={[0.072, 0.06, 0.36, 7]} />
              </mesh>
            </group>

            <group ref={rowerTorsoRef} position={[0, 0.14, 0]}>
              <mesh geometry={rowerGeos.torsoGeo} material={mats.playerTorso} castShadow />
              <mesh position={[0, 0.05, 0]} material={mats.leather}>
                <cylinderGeometry args={[0.17, 0.18, 0.08, 10]} />
              </mesh>

              {/* CLASS-SPECIFIC UPPER SHOULDERS & BACK GEAR (-Z faces stern/camera!) */}
              {classId === 'garde-menhir' && (
                <>
                  <mesh position={[0, 0.47, -0.02]} scale={[1.2, 1, 0.94]} material={mats.wolfFur} castShadow>
                    <coneGeometry args={[0.34, 0.26, 12]} />
                  </mesh>
                  <mesh position={[0, 0.53, -0.01]} rotation={[Math.PI * 0.5, 0, 0]} material={mats.wolfFur}>
                    <torusGeometry args={[0.16, 0.065, 8, 14]} />
                  </mesh>
                  {([-1, 1] as const).map((side) => (
                    <mesh key={side} position={[side * 0.24, 0.46, 0]} rotation={[0, 0, -side * 0.26]} material={mats.iron} castShadow>
                      <sphereGeometry args={[0.11, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.54]} />
                    </mesh>
                  ))}
                </>
              )}

              {classId === 'passeur-ecume' && (
                <>
                  <mesh position={[0, 0.53, -0.03]} material={mats.playerTorso}>
                    <cylinderGeometry args={[0.172, 0.152, 0.15, 10, 1, true, Math.PI * 0.28, Math.PI * 1.44]} />
                  </mesh>
                  <mesh position={[0, 0.53, 0]} rotation={[Math.PI * 0.5, 0, 0]} material={mats.seaScarf}>
                    <torusGeometry args={[0.132, 0.05, 8, 12]} />
                  </mesh>
                  {/* Back whaling harpoon + boarding saber scabbard */}
                  <group position={[0.02, 0.3, -0.2]} rotation={[-0.04, 0, -0.52]}>
                    <mesh material={mats.oarWood}>
                      <cylinderGeometry args={[0.02, 0.024, 1.42, 6]} />
                    </mesh>
                    <mesh position={[0, 0.74, 0]} material={mats.bladeSteel}>
                      <coneGeometry args={[0.048, 0.22, 4]} />
                    </mesh>
                  </group>
                </>
              )}

              {classId === 'barde-tisseur' && (
                <>
                  <mesh position={[0, 0.46, -0.02]} scale={[1.08, 1, 0.88]} material={mats.playerCloak}>
                    <coneGeometry args={[0.3, 0.2, 12]} />
                  </mesh>
                  {/* Carved wooden Breton Celtic Harp strapped across the back! */}
                  <group position={[-0.02, 0.34, -0.22]} rotation={[-0.06, 0, 0.24]}>
                    <mesh position={[-0.11, -0.02, 0]} rotation={[0, 0, 0.18]} material={mats.harpWood}>
                      <boxGeometry args={[0.07, 0.54, 0.06]} />
                    </mesh>
                    <mesh position={[0.11, 0, 0]} rotation={[0, 0, -0.15]} material={mats.harpWood}>
                      <cylinderGeometry args={[0.022, 0.026, 0.54, 7]} />
                    </mesh>
                    <mesh position={[0, 0.26, 0]} rotation={[0, 0, -0.18]} material={mats.goldCirclet}>
                      <boxGeometry args={[0.28, 0.045, 0.04]} />
                    </mesh>
                    <mesh position={[0, -0.25, 0]} material={mats.harpWood}>
                      <boxGeometry args={[0.22, 0.05, 0.05]} />
                    </mesh>
                    {HARP_STRING_X.map((sx, idx) => (
                      <mesh key={idx} position={[sx, 0.01, 0]} material={mats.goldCirclet}>
                        <cylinderGeometry args={[0.0045, 0.0045, 0.48, 4]} />
                      </mesh>
                    ))}
                  </group>
                </>
              )}

              {classId === 'ombrier-yeun' && (
                <mesh position={[0, 0.47, -0.02]} scale={[1.1, 1, 0.9]} material={mats.playerCloak}>
                  <coneGeometry args={[0.31, 0.22, 11]} />
                </mesh>
              )}

              {/* Bronze brooch & Vertex-Animated Cloak streaming sternward (-Z) */}
              <group position={[0.03, 0.45, -0.175]}>
                <mesh rotation={[Math.PI * 0.5, 0, 0]} material={mats.bronze}>
                  <cylinderGeometry args={[0.064, 0.064, 0.026, 12]} />
                </mesh>
              </group>
              <mesh
                geometry={rowerGeos.cloakGeo}
                position={[0, 0.47, -0.14]}
                material={mats.playerCloak}
                castShadow
              />

              {/* CLASS-DISTINCT HEAD / HAIR / HEADGEAR facing bow (+Z) */}
              <group ref={rowerHeadRef} position={[0, 0.56, -0.005]}>
                {classId === 'garde-menhir' && (
                  <group>
                    <mesh geometry={rowerGeos.headGeo} material={mats.skin} castShadow />
                    <mesh position={[0, 0.2, -0.01]} material={mats.hairWarrior}>
                      <boxGeometry args={[0.115, 0.075, 0.19]} />
                    </mesh>
                    <mesh position={[0, 0.14, -0.13]} rotation={[-0.35, 0, 0]} material={mats.hairWarrior}>
                      <capsuleGeometry args={[0.026, 0.18, 4, 7]} />
                    </mesh>
                  </group>
                )}

                {classId === 'passeur-ecume' && (
                  <group>
                    <mesh geometry={rowerGeos.headGeo} material={mats.skin} castShadow />
                    <mesh position={[0, 0.06, 0.01]} material={mats.seaScarf}>
                      <cylinderGeometry args={[0.1, 0.106, 0.09, 10]} />
                    </mesh>
                    <mesh position={[0, 0.2, -0.01]} rotation={[0.12, 0, 0]} material={mats.playerTorso} castShadow>
                      <cylinderGeometry args={[0.095, 0.115, 0.1, 10]} />
                    </mesh>
                    <mesh position={[0, 0.165, 0]} rotation={[0.12, 0, 0]} material={mats.leather}>
                      <torusGeometry args={[0.118, 0.025, 7, 14]} />
                    </mesh>
                  </group>
                )}

                {classId === 'barde-tisseur' && (
                  <group>
                    <mesh geometry={rowerGeos.headGeo} material={mats.skin} castShadow />
                    <mesh position={[0, 0.17, -0.02]} material={mats.hairDark} castShadow>
                      <sphereGeometry args={[0.112, 10, 9]} />
                    </mesh>
                    <mesh position={[0, 0.07, -0.075]} rotation={[-0.18, 0, 0]} material={mats.hairDark}>
                      <boxGeometry args={[0.17, 0.22, 0.08]} />
                    </mesh>
                    <mesh position={[0, 0.195, 0]} rotation={[Math.PI * 0.5 + 0.08, 0, 0]} material={mats.goldCirclet}>
                      <torusGeometry args={[0.112, 0.013, 6, 16]} />
                    </mesh>
                  </group>
                )}

                {classId === 'ombrier-yeun' && (
                  <group>
                    <mesh position={[0, 0.11, 0.05]} material={mats.hoodShadow}>
                      <sphereGeometry args={[0.092, 8, 8]} />
                    </mesh>
                    <mesh geometry={rowerGeos.hoodGeo} position={[0, 0, -0.015]} material={mats.playerCloak} castShadow />
                    <mesh position={[0, 0.14, -0.14]} rotation={[-1.22, 0, 0]} material={mats.playerCloak}>
                      <coneGeometry args={[0.096, 0.24, 7]} />
                    </mesh>
                    {/* Branching dark stag-antlers rising above the druid hood! */}
                    {([-1, 1] as const).map((side) => (
                      <group key={side} position={[side * 0.09, 0.22, -0.02]} rotation={[0.22, 0, -side * 0.42]}>
                        <mesh position={[0, 0.13, 0]} material={mats.antlerDark}>
                          <cylinderGeometry args={[0.013, 0.022, 0.28, 6]} />
                        </mesh>
                        <mesh position={[side * 0.06, 0.34, 0.03]} rotation={[-0.18, 0, -side * 0.35]} material={mats.antlerDark}>
                          <cylinderGeometry args={[0.008, 0.014, 0.26, 6]} />
                        </mesh>
                        <mesh position={[side * 0.11, 0.28, -0.01]} rotation={[-0.05, 0, -side * 0.85]} material={mats.antlerDark}>
                          <coneGeometry args={[0.01, 0.16, 5]} />
                        </mesh>
                      </group>
                    ))}
                  </group>
                )}
              </group>

              {/* Articulated Rowing Arms */}
              <group ref={rowerLeftArmRef} position={[0.24, 0.44, 0.02]}>
                <mesh position={[0, -0.14, 0]} material={mats.sleeveLinen} castShadow>
                  <capsuleGeometry args={[0.052, 0.19, 4, 7]} />
                </mesh>
                <group ref={rowerLeftForearmRef} position={[0, -0.28, 0]}>
                  <mesh position={[0, -0.12, 0]} material={mats.leather} castShadow>
                    <cylinderGeometry args={[0.048, 0.038, 0.24, 7]} />
                  </mesh>
                </group>
              </group>
              <group ref={rowerRightArmRef} position={[-0.24, 0.44, 0.02]}>
                <mesh position={[0, -0.14, 0]} material={mats.sleeveLinen} castShadow>
                  <capsuleGeometry args={[0.052, 0.19, 4, 7]} />
                </mesh>
                <group ref={rowerRightForearmRef} position={[0, -0.28, 0]}>
                  <mesh position={[0, -0.12, 0]} material={mats.leather} castShadow>
                    <cylinderGeometry args={[0.048, 0.038, 0.24, 7]} />
                  </mesh>
                </group>
              </group>
            </group>
          </group>
        )}
      </group>

      {Array.from({ length: WAKE_COUNT }).map((_, i) => (
        <mesh
          key={`wake-${i}`}
          ref={(el) => {
            wakeMeshRefs.current[i] = el;
          }}
          rotation={[-Math.PI * 0.5, 0, 0]}
          material={mats.wakeMat}
          visible={false}
        >
          <ringGeometry args={[0.18, 0.46, 12]} />
        </mesh>
      ))}

      {Array.from({ length: SPLASH_COUNT }).map((_, i) => (
        <mesh
          key={`splash-${i}`}
          ref={(el) => {
            splashMeshRefs.current[i] = el;
          }}
          material={mats.splashMat}
          visible={false}
        >
          <dodecahedronGeometry args={[0.45, 0]} />
        </mesh>
      ))}
    </>
  );
}
