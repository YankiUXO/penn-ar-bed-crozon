import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createBdToonMaterial,
  createInkOutlineMaterial,
} from '../engine/shaders/bdMaterials';
import { runtimeState, useGameStore } from '../state/gameStore';
import { buildHeroRig } from './characterMeshes';

const WAKE_COUNT = 20;
const SPLASH_COUNT = 16;
const OAR_SIDES = [1, -1] as const;

// Exact bone lengths from characterMeshes.ts (shoulder -> elbow = 0.28, elbow -> hand = 0.25)
const IK_UPPER_ARM_LEN = 0.28;
const IK_FOREARM_LEN = 0.25;
const IK_MAX_REACH = IK_UPPER_ARM_LEN + IK_FOREARM_LEN - 0.005;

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

interface ArmIkScratch {
  gripWorld: THREE.Vector3;
  targetLocal: THREE.Vector3;
  diff: THREE.Vector3;
  dir: THREE.Vector3;
  pole: THREE.Vector3;
  polePerp: THREE.Vector3;
  elbowPos: THREE.Vector3;
  uAxis: THREE.Vector3;
  fAxis: THREE.Vector3;
  bendDir: THREE.Vector3;
  xAxis: THREE.Vector3;
  yAxis: THREE.Vector3;
  zAxis: THREE.Vector3;
  basisMat: THREE.Matrix4;
}

function createArmIkScratch(): ArmIkScratch {
  return {
    gripWorld: new THREE.Vector3(),
    targetLocal: new THREE.Vector3(),
    diff: new THREE.Vector3(),
    dir: new THREE.Vector3(),
    pole: new THREE.Vector3(),
    polePerp: new THREE.Vector3(),
    elbowPos: new THREE.Vector3(),
    uAxis: new THREE.Vector3(),
    fAxis: new THREE.Vector3(),
    bendDir: new THREE.Vector3(),
    xAxis: new THREE.Vector3(),
    yAxis: new THREE.Vector3(),
    zAxis: new THREE.Vector3(),
    basisMat: new THREE.Matrix4(),
  };
}

/**
 * Closed-form zero-allocation 2-bone analytical arm IK solver in `chest` local space.
 * Locks `shoulder` quaternion and `elbow.rotation.x` so `hand` grips `gripWorld` to
 * sub-millimeter precision throughout every rowing pull & recovery stroke.
 */
function solveTwoBoneArmIk(
  chest: THREE.Object3D,
  shoulder: THREE.Object3D,
  elbow: THREE.Object3D,
  gripWorld: THREE.Vector3,
  poleX: number,
  s: ArmIkScratch
): void {
  // Convert oar handle world position into chest local space (shoulder's parent space)
  s.targetLocal.copy(gripWorld);
  chest.worldToLocal(s.targetLocal);

  s.diff.subVectors(s.targetLocal, shoulder.position);
  const rawDist = s.diff.length();
  if (rawDist < 0.001) return;

  s.dir.copy(s.diff).divideScalar(rawDist);
  const d = THREE.MathUtils.clamp(rawDist, 0.08, IK_MAX_REACH);

  const l1 = IK_UPPER_ARM_LEN;
  const l2 = IK_FOREARM_LEN;

  // Law of cosines for shoulder offset angle & elbow flexion angle
  const cosAlpha = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));
  const cosBeta = THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1);
  const elbowFlex = Math.PI - Math.acos(cosBeta);

  // Pole vector biases elbows naturally outward and downward while rowing
  s.pole.set(poleX, -0.82, 0.42).normalize();
  const poleDot = s.pole.dot(s.dir);
  s.polePerp.copy(s.pole).addScaledVector(s.dir, -poleDot);
  if (s.polePerp.lengthSq() < 1e-5) {
    s.polePerp.set(poleX, -1, 0);
  }
  s.polePerp.normalize();

  // Exact elbow location in chest space
  s.elbowPos
    .copy(shoulder.position)
    .addScaledVector(s.dir, l1 * cosAlpha)
    .addScaledVector(s.polePerp, l1 * sinAlpha);

  // Build right-handed orthonormal basis where local -Y = upperArm (S->E)
  // and local -Z = bend plane toward T (so elbow.rotation.x = +elbowFlex hits T exactly!)
  s.uAxis.subVectors(s.elbowPos, shoulder.position).normalize();
  s.yAxis.copy(s.uAxis).negate();

  s.fAxis.subVectors(s.targetLocal, s.elbowPos).normalize();
  const fuDot = s.fAxis.dot(s.uAxis);
  s.bendDir.copy(s.fAxis).addScaledVector(s.uAxis, -fuDot);
  if (s.bendDir.lengthSq() < 1e-5) {
    s.bendDir.copy(s.polePerp).negate();
  } else {
    s.bendDir.normalize();
  }

  s.zAxis.copy(s.bendDir).negate();
  s.xAxis.crossVectors(s.yAxis, s.zAxis).normalize();
  s.zAxis.crossVectors(s.xAxis, s.yAxis).normalize();

  s.basisMat.makeBasis(s.xAxis, s.yAxis, s.zAxis);
  shoulder.quaternion.setFromRotationMatrix(s.basisMat);
  elbow.rotation.set(elbowFlex, 0, 0);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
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

export function BoatEntity() {
  const mode = useGameStore((s) => s.mode);
  const classId = useGameStore((s) => s.classId);
  const lanternOn = useGameStore((s) => s.lanternOn);

  const isAboard = mode === 'BOAT';

  const boatGroupRef = useRef<THREE.Group>(null);
  const portOarRef = useRef<THREE.Group>(null);
  const stbdOarRef = useRef<THREE.Group>(null);
  const portGripRef = useRef<THREE.Object3D>(null);
  const stbdGripRef = useRef<THREE.Object3D>(null);
  const rudderRef = useRef<THREE.Group>(null);
  const sailTailRef = useRef<THREE.Mesh>(null);
  const bilgeWaterRef = useRef<THREE.Mesh>(null);
  const bowLightRef = useRef<THREE.PointLight>(null);
  const sternLightRef = useRef<THREE.PointLight>(null);

  const ikScratchRef = useRef<ArmIkScratch>(createArmIkScratch());

  const rowerRig = useMemo(() => {
    const rig = buildHeroRig(classId);
    rig.weaponInHand.visible = false;
    if (rig.weaponOnBack) {
      rig.weaponOnBack.visible = true;
    }
    rig.lanternLight.intensity = 0;

    rig.pelvis.position.set(0, 0.5, 0);
    rig.leftHip.rotation.set(1.24, 0, -0.15);
    rig.rightHip.rotation.set(1.24, 0, 0.15);
    rig.leftKnee.rotation.x = -1.22;
    rig.rightKnee.rotation.x = -1.22;
    rig.leftAnkle.rotation.x = -0.12;
    rig.rightAnkle.rotation.x = -0.12;
    return rig;
  }, [classId]);

  const rowerCloakMeta = useMemo(() => {
    const posAttr = rowerRig.cloakMesh.geometry.attributes.position as THREE.BufferAttribute;
    const count = posAttr.count;
    const segX =
      typeof rowerRig.cloakMesh.userData.segX === 'number'
        ? rowerRig.cloakMesh.userData.segX
        : 16;
    const segY =
      typeof rowerRig.cloakMesh.userData.segY === 'number'
        ? rowerRig.cloakMesh.userData.segY
        : 20;
    const uArr = new Float32Array(count);
    const vArr = new Float32Array(count);
    const expectedCount = (segX + 1) * (segY + 1);
    if (count === expectedCount) {
      for (let i = 0; i < count; i++) {
        uArr[i] = (i % (segX + 1)) / segX;
        vArr[i] = Math.floor(i / (segX + 1)) / segY;
      }
    } else {
      for (let i = 0; i < count; i++) {
        uArr[i] = 0.5;
        vArr[i] = clamp01(-rowerRig.cloakBasePositions[i * 3 + 1] / 1.25);
      }
    }
    return { uArr, vArr, count };
  }, [rowerRig]);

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
    const shieldWood = createBdToonMaterial('#313b3e', { textureKind: 'wood' });
    const leather = createBdToonMaterial('#221a14', { hatch: true });
    const iron = createBdToonMaterial('#23292d', {
      hatch: false,
      rimColor: '#8d9ca0',
      rimStrength: 0.3,
    });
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
    const outline = createInkOutlineMaterial('#0b0f11');

    return {
      hullDark,
      hullStrake,
      hullPlank,
      gunwale,
      oarWood,
      crateWood,
      sailLinen,
      rope,
      bronze,
      shieldWood,
      leather,
      iron,
      lanternGlow,
      lanternDim,
      bilgeMat,
      wakeMat,
      splashMat,
      outline,
    };
  }, []);

  useEffect(() => {
    return () => {
      rowerRig.dispose();
    };
  }, [rowerRig]);

  useEffect(() => {
    return () => {
      hullGeo.dispose();
      strakeGeo.dispose();
      gunwaleGeo.dispose();
      mats.hullDark.dispose();
      mats.hullStrake.dispose();
      mats.hullPlank.dispose();
      mats.gunwale.dispose();
      mats.oarWood.dispose();
      mats.crateWood.dispose();
      mats.sailLinen.dispose();
      mats.rope.dispose();
      mats.bronze.dispose();
      mats.shieldWood.dispose();
      mats.leather.dispose();
      mats.iron.dispose();
      mats.lanternGlow.dispose();
      mats.lanternDim.dispose();
      mats.bilgeMat.dispose();
      mats.wakeMat.dispose();
      mats.splashMat.dispose();
    };
  }, [hullGeo, strakeGeo, gunwaleGeo, mats]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const boat = runtimeState.boat;

    if (boatGroupRef.current) {
      boatGroupRef.current.position.set(boat.x, boat.y, boat.z);
      boatGroupRef.current.rotation.set(boat.pitch, boat.yaw, boat.roll, 'YXZ');
    }

    const strokePower = 0.22 + boat.oarStrokeBoost * 0.48;
    const sweep = Math.sin(boat.oarPhase) * strokePower;
    const dip = Math.cos(boat.oarPhase) * (0.13 + boat.oarStrokeBoost * 0.22);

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

    // V6 Full-Torso Rowing + True 2-Bone Analytical Arm IK locked onto Oar Looms!
    const boatSpeed = Math.hypot(boat.vx, boat.vz);
    if (isAboard) {
      const pullCurve = Math.sin(boat.oarPhase);
      const boost = boat.oarStrokeBoost;

      // Full spine + chest lean synced to the rowing stroke
      const spineLean = -0.16 + pullCurve * (0.16 + boost * 0.26);
      const chestLean = -0.07 + pullCurve * (0.09 + boost * 0.13);
      const steerBank = THREE.MathUtils.clamp(-boat.angularVel * 0.14, -0.16, 0.16);

      rowerRig.spine.rotation.set(spineLean, 0, steerBank * 0.5);
      rowerRig.chest.rotation.set(chestLean, 0, steerBank * 0.5);
      rowerRig.neck.rotation.x = -(spineLean + chestLean) * 0.45;
      rowerRig.head.rotation.set(
        -(spineLean + chestLean) * 0.35 + Math.sin(t * 1.8) * 0.025,
        THREE.MathUtils.clamp(-boat.angularVel * 0.22, -0.28, 0.28),
        0
      );

      // Update world matrices once so oar grip anchors & rower chest transforms are exact!
      if (boatGroupRef.current && portGripRef.current && stbdGripRef.current) {
        boatGroupRef.current.updateMatrixWorld(true);
        const ik = ikScratchRef.current;

        // Port oar (+X boat) is on rower's LEFT side (rower faces +Z bow -> local -X is port!)
        portGripRef.current.getWorldPosition(ik.gripWorld);
        solveTwoBoneArmIk(
          rowerRig.chest,
          rowerRig.leftShoulder,
          rowerRig.leftElbow,
          ik.gripWorld,
          -0.65,
          ik
        );

        // Starboard oar (-X boat) is on rower's RIGHT side (local +X is starboard!)
        stbdGripRef.current.getWorldPosition(ik.gripWorld);
        solveTwoBoneArmIk(
          rowerRig.chest,
          rowerRig.rightShoulder,
          rowerRig.rightElbow,
          ik.gripWorld,
          0.65,
          ik
        );
      }

      rowerRig.lanternFlameMesh.visible = lanternOn;

      // 16×20 vertex-animated tattered cloak streaming sternward
      const posAttr = rowerRig.cloakMesh.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const basePos = rowerRig.cloakBasePositions;
      const gust = 0.52 + Math.sin(t * 2.1) * 0.2 + Math.min(0.65, boatSpeed * 0.08);
      const sideWind = -0.26 * gust + THREE.MathUtils.clamp(boat.angularVel * 0.18, -0.45, 0.45);
      const backWind = 0.38 * gust;

      for (let i = 0; i < rowerCloakMeta.count; i++) {
        const v = rowerCloakMeta.vArr[i];
        const u = rowerCloakMeta.uArr[i];
        const v2 = v * v;
        const ripple = Math.sin(v * 6.4 - t * 5.6 + u * 2.8) * 0.075 * v2;
        const dx = sideWind * v2 + ripple;
        const dz = backWind * v2 + Math.cos(v * 8.2 - t * 6.4 - u * 3.1) * 0.055 * v2;
        const liftY = Math.min(0.35, (Math.abs(dx) + Math.abs(dz)) * 0.28) * v;
        const idx3 = i * 3;
        arr[idx3] = basePos[idx3] + dx;
        arr[idx3 + 1] = basePos[idx3 + 1] + liftY;
        arr[idx3 + 2] = basePos[idx3 + 2] + dz;
      }
      posAttr.needsUpdate = true;
      cloakFrameRef.current = (cloakFrameRef.current + 1) & 1;
      if (cloakFrameRef.current === 0) {
        rowerRig.cloakMesh.geometry.computeVertexNormals();
      }

      const swayParts = rowerRig.secondarySwayParts;
      for (let i = 0; i < swayParts.length; i++) {
        const part = swayParts[i];
        const ud = part.userData;
        const baseRx = typeof ud.baseRotX === 'number' ? ud.baseRotX : 0;
        const baseRz = typeof ud.baseRotZ === 'number' ? ud.baseRotZ : 0;
        const phase = typeof ud.swayPhase === 'number' ? ud.swayPhase : i * 0.85;
        part.rotation.x = baseRx + 0.14 * gust + Math.sin(t * 4.8 + phase) * 0.08;
        part.rotation.z = baseRz - 0.12 * gust + Math.cos(t * 3.9 + phase) * 0.07;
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

        {/* Port Oar (+X) with exact loom grip anchor for 2-bone analytical arm IK */}
        <group ref={portOarRef} position={[1.05, 0.54, 0.05]}>
          <mesh position={[0.78, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.oarWood} castShadow>
            <cylinderGeometry args={[0.028, 0.04, 2.98, 7]} />
          </mesh>
          <mesh position={[0, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.leather}>
            <cylinderGeometry args={[0.045, 0.045, 0.22, 6]} />
          </mesh>
          {/* Wrapped wooden oar grip handle */}
          <mesh position={[-0.62, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.leather}>
            <cylinderGeometry args={[0.032, 0.028, 0.22, 6]} />
          </mesh>
          <object3D ref={portGripRef} position={[-0.64, 0, 0]} />
          <mesh position={[2.26, 0, 0]} material={mats.oarWood} castShadow>
            <boxGeometry args={[0.72, 0.038, 0.22]} />
          </mesh>
        </group>

        {/* Starboard Oar (-X) with exact loom grip anchor for 2-bone analytical arm IK */}
        <group ref={stbdOarRef} position={[-1.05, 0.54, 0.05]}>
          <mesh position={[-0.78, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.oarWood} castShadow>
            <cylinderGeometry args={[0.028, 0.04, 2.98, 7]} />
          </mesh>
          <mesh position={[0, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.leather}>
            <cylinderGeometry args={[0.045, 0.045, 0.22, 6]} />
          </mesh>
          <mesh position={[0.62, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.leather}>
            <cylinderGeometry args={[0.032, 0.028, 0.22, 6]} />
          </mesh>
          <object3D ref={stbdGripRef} position={[0.64, 0, 0]} />
          <mesh position={[-2.26, 0, 0]} material={mats.oarWood} castShadow>
            <boxGeometry args={[0.72, 0.038, 0.22]} />
          </mesh>
        </group>

        {/* HIGH-DETAIL SCULPTED CLASS HERO SEATED & IK-LOCKED TO OAR LOOMS! */}
        <group position={[0, -0.12, -0.14]} rotation={[0, Math.PI, 0]} visible={isAboard}>
          <primitive object={rowerRig.root} />
        </group>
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
