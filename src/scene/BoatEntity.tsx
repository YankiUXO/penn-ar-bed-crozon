import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createBdToonMaterial } from '../engine/shaders/bdMaterials';
import { runtimeState, useGameStore } from '../state/gameStore';
import {
  applyBoneOverlay,
  bindBoneOverlaySlot,
  classIdToModelId,
  createBoneOverlaySlot,
  getCharacterAction,
  getCharacterBone,
  loadCharacterModel,
  loadPropModel,
  restoreBoneOverlay,
  type LoadedCharacterInstance,
  type LoadedPropInstance,
} from './characterLoader';

const WAKE_COUNT = 20;
const SPLASH_COUNT = 16;
const OAR_SIDES = [1, -1] as const;
const TWO_PI = Math.PI * 2;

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

/**
 * Builds a sleek tapered Breton oar blade oriented along +X (mirror via scale/rotation for starboard).
 * Blade extends from x = 1.88 to x = 2.66 with tapered spine ridge & spooned silhouette.
 */
function buildTaperedOarBladeGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.0, -0.028);
  shape.quadraticCurveTo(0.18, -0.044, 0.36, -0.088);
  shape.quadraticCurveTo(0.58, -0.112, 0.72, -0.086);
  shape.quadraticCurveTo(0.79, -0.048, 0.80, 0.0);
  shape.quadraticCurveTo(0.79, 0.048, 0.72, 0.086);
  shape.quadraticCurveTo(0.58, 0.112, 0.36, 0.088);
  shape.quadraticCurveTo(0.18, 0.044, 0.0, 0.028);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
    curveSegments: 10,
  });

  // Orient flat vertical paddle plane (facing boat bow/stern during rowing pull) & taper thickness along X
  geo.translate(0, 0, -0.011);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const t = THREE.MathUtils.clamp(x / 0.8, 0, 1);
    const thicknessScale = THREE.MathUtils.lerp(1.22, 0.42, t);
    pos.setZ(i, z * thicknessScale);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a traditional curved oak Breton rudder blade matching the sternpost pintles.
 */
function buildRudderBladeGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.0, 0.28);
  shape.lineTo(-0.18, 0.24);
  shape.quadraticCurveTo(-0.34, 0.12, -0.38, -0.18);
  shape.quadraticCurveTo(-0.40, -0.50, -0.30, -0.62);
  shape.lineTo(-0.04, -0.62);
  shape.lineTo(0.02, -0.18);
  shape.lineTo(0.02, 0.28);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.056,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.008,
    bevelSegments: 1,
    curveSegments: 8,
  });
  // Align blade edge along -Z (trailing aft behind stern transom)
  geo.translate(0, 0, -0.028);
  geo.rotateY(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function findGlassMaterial(
  root: THREE.Object3D,
  meshName: string
): THREE.MeshStandardMaterial | null {
  let found: THREE.MeshStandardMaterial | null = null;
  const target = meshName.toLowerCase();
  root.traverse((obj) => {
    if (found || !(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const nameLower = (mesh.name || '').toLowerCase();
    const parentLower = (mesh.parent?.name || '').toLowerCase();
    if (nameLower === target || nameLower.includes(target) || parentLower === target) {
      const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        found = m as THREE.MeshStandardMaterial;
      }
    }
  });
  return found;
}

export function BoatEntity() {
  const mode = useGameStore((s) => s.mode);
  const classId = useGameStore((s) => s.classId);
  const lanternOn = useGameStore((s) => s.lanternOn);

  const isAboard = mode === 'BOAT';

  const [boatProp, setBoatProp] = useState<LoadedPropInstance | null>(null);
  const [rowerModel, setRowerModel] = useState<LoadedCharacterInstance | null>(null);

  const boatGroupRef = useRef<THREE.Group>(null);
  const portOarRef = useRef<THREE.Group>(null);
  const stbdOarRef = useRef<THREE.Group>(null);
  const rudderRef = useRef<THREE.Group>(null);
  const bilgeWaterRef = useRef<THREE.Mesh>(null);
  const bowLightRef = useRef<THREE.PointLight>(null);
  const sternLightRef = useRef<THREE.PointLight>(null);

  const bowGlassMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const sternGlassMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const lanternOnColorRef = useRef(new THREE.Color('#ffaa38'));
  const lanternOffColorRef = useRef(new THREE.Color('#4a3820'));
  const lanternTempColorRef = useRef(new THREE.Color('#ffaa38'));

  const rowActionRef = useRef<THREE.AnimationAction | null>(null);
  const rowDurationRef = useRef<number>(1.0);
  const cloakMidSlotRef = useRef(createBoneOverlaySlot());
  const cloakHemSlotRef = useRef(createBoneOverlaySlot());
  const headSlotRef = useRef(createBoneOverlaySlot());
  const overlayEulerRef = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));
  const overlayQuatRef = useRef(new THREE.Quaternion());

  // Load V10 Blender 4.0 clinker-planked Breton boat GLB
  useEffect(() => {
    let cancelled = false;
    let loaded: LoadedPropInstance | null = null;

    loadPropModel('prop_breton_boat')
      .then((inst) => {
        if (cancelled) {
          inst.dispose();
          return;
        }
        loaded = inst;
        bowGlassMatRef.current = findGlassMaterial(inst.root, 'BowLanternGlass');
        sternGlassMatRef.current = findGlassMaterial(inst.root, 'SternLanternGlass');
        setBoatProp(inst);
      })
      .catch((err) => {
        console.warn('[BoatEntity] Failed to load prop_breton_boat.glb:', err);
      });

    return () => {
      cancelled = true;
      bowGlassMatRef.current = null;
      sternGlassMatRef.current = null;
      if (loaded) {
        loaded.dispose();
      }
    };
  }, []);

  // Clone V9 Blender SkinnedMesh hero for rowing aboard the Breton boat
  useEffect(() => {
    let cancelled = false;
    let loaded: LoadedCharacterInstance | null = null;
    const modelId = classIdToModelId(classId);

    loadCharacterModel(modelId)
      .then((inst) => {
        if (cancelled) {
          inst.dispose();
          return;
        }
        loaded = inst;

        // Stow hand weapon while gripping the wooden oars; keep back gear visible
        if (inst.handWeaponObj) {
          inst.handWeaponObj.visible = false;
        }
        if (inst.backWeaponMesh) {
          inst.backWeaponMesh.visible = true;
        }

        bindBoneOverlaySlot(cloakMidSlotRef.current, getCharacterBone(inst, 'CloakMid'));
        bindBoneOverlaySlot(cloakHemSlotRef.current, getCharacterBone(inst, 'CloakHem'));
        bindBoneOverlaySlot(headSlotRef.current, getCharacterBone(inst, 'Head'));

        const rowAction = getCharacterAction(inst, 'Row', 'Idle');
        if (rowAction) {
          rowAction.reset();
          rowAction.setLoop(THREE.LoopRepeat, Infinity);
          rowAction.play();
          rowAction.paused = true; // Scrubbed phase-locked to runtimeState.boat.oarPhase!
          rowActionRef.current = rowAction;
          rowDurationRef.current = Math.max(0.1, rowAction.getClip().duration);
        } else {
          rowActionRef.current = null;
        }

        setRowerModel(inst);
      })
      .catch((err) => {
        console.warn(`[BoatEntity] Failed to load ${modelId}.glb:`, err);
      });

    return () => {
      cancelled = true;
      rowActionRef.current = null;
      bindBoneOverlaySlot(cloakMidSlotRef.current, null);
      bindBoneOverlaySlot(cloakHemSlotRef.current, null);
      bindBoneOverlaySlot(headSlotRef.current, null);
      if (loaded) {
        loaded.dispose();
      }
    };
  }, [classId]);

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

  const { oarBladeGeo, rudderBladeGeo } = useMemo(
    () => ({
      oarBladeGeo: buildTaperedOarBladeGeometry(),
      rudderBladeGeo: buildRudderBladeGeometry(),
    }),
    []
  );

  const mats = useMemo(() => {
    const gunwale = createBdToonMaterial('#2d2218', {
      textureKind: 'wood',
      rimColor: '#6e7e82',
      rimStrength: 0.22,
    });
    const oarWood = createBdToonMaterial('#5c452f', {
      textureKind: 'wood',
      textureRepeat: 2,
      rimColor: '#7a8a8e',
      rimStrength: 0.16,
    });
    const leather = createBdToonMaterial('#241a13', { hatch: true });
    const iron = createBdToonMaterial('#252c31', {
      hatch: false,
      rimColor: '#8d9ca0',
      rimStrength: 0.3,
    });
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

    return {
      gunwale,
      oarWood,
      leather,
      iron,
      bilgeMat,
      wakeMat,
      splashMat,
    };
  }, []);

  useEffect(() => {
    return () => {
      oarBladeGeo.dispose();
      rudderBladeGeo.dispose();
      mats.gunwale.dispose();
      mats.oarWood.dispose();
      mats.leather.dispose();
      mats.iron.dispose();
      mats.bilgeMat.dispose();
      mats.wakeMat.dispose();
      mats.splashMat.dispose();
    };
  }, [oarBladeGeo, rudderBladeGeo, mats]);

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

    // V9 SkinnedMesh Hero Rowing: Scrub `Row` clip phase-locked to `boat.oarPhase`!
    const boatSpeed = Math.hypot(boat.vx, boat.vz);
    if (isAboard && rowerModel) {
      // Restore clean base poses BEFORE mixer.update(0) so unkeyed/paused bones NEVER accumulate!
      restoreBoneOverlay(cloakMidSlotRef.current);
      restoreBoneOverlay(cloakHemSlotRef.current);
      restoreBoneOverlay(headSlotRef.current);

      const rowAction = rowActionRef.current;
      if (rowAction) {
        const normPhase = (((boat.oarPhase % TWO_PI) + TWO_PI) % TWO_PI) / TWO_PI;
        rowAction.time = normPhase * rowDurationRef.current;
        rowerModel.mixer.update(0);
      } else {
        rowerModel.mixer.update(dt);
      }

      // Strictly clamped non-accumulating sea-gale flutter on cloak bones + subtle steering look on Head
      const gust = 0.5 + Math.sin(t * 2.1) * 0.22 + Math.min(0.6, boatSpeed * 0.08);
      const oEuler = overlayEulerRef.current;
      const oQuat = overlayQuatRef.current;

      const midRx = THREE.MathUtils.clamp(0.22 * gust + Math.sin(t * 4.8) * 0.08, -0.25, 0.45);
      const midRz = THREE.MathUtils.clamp(
        THREE.MathUtils.clamp(boat.angularVel * 0.16, -0.32, 0.32) + Math.cos(t * 3.6) * 0.06,
        -0.38,
        0.38
      );
      applyBoneOverlay(cloakMidSlotRef.current, midRx, 0, midRz, oEuler, oQuat);

      const hemRx = THREE.MathUtils.clamp(
        0.28 * gust + Math.sin(t * 6.2 - 0.8) * 0.12,
        -0.3,
        0.55
      );
      const hemRz = THREE.MathUtils.clamp(Math.sin(t * 5.1) * 0.09, -0.35, 0.35);
      applyBoneOverlay(cloakHemSlotRef.current, hemRx, 0, hemRz, oEuler, oQuat);

      const headSteerYaw = THREE.MathUtils.clamp(-boat.angularVel * 0.22, -0.28, 0.28);
      applyBoneOverlay(headSlotRef.current, 0, headSteerYaw, 0, oEuler, oQuat);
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
      bowLightRef.current.intensity = (lanternOn ? 4.4 : 2.2) * flicker;
    }
    if (sternLightRef.current) {
      sternLightRef.current.intensity = (lanternOn ? 2.0 : 0.9) * flicker;
    }

    // Clone-safe zero-alloc emissive flicker on GLB lantern glass meshes
    const bowGlass = bowGlassMatRef.current;
    const sternGlass = sternGlassMatRef.current;
    const targetCol = lanternOn ? lanternOnColorRef.current : lanternOffColorRef.current;
    const tmpCol = lanternTempColorRef.current;
    if (bowGlass) {
      tmpCol.copy(targetCol);
      bowGlass.emissive.copy(tmpCol);
      bowGlass.emissiveIntensity = (lanternOn ? 2.65 : 0.38) * flicker;
      bowGlass.color.copy(tmpCol);
    }
    if (sternGlass) {
      tmpCol.copy(targetCol);
      sternGlass.emissive.copy(tmpCol);
      sternGlass.emissiveIntensity = (lanternOn ? 2.3 : 0.3) * flicker;
      sternGlass.color.copy(tmpCol);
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
        {/* V10 Blender 4.0 Clinker-Planked Breton Boat GLB */}
        {boatProp && <primitive object={boatProp.root} />}

        {/* Dynamic bow & stern lantern PointLights matching GLB cage lantern anchors */}
        <pointLight
          ref={bowLightRef}
          position={[0, 1.19, 2.36]}
          color="#f0a642"
          intensity={lanternOn ? 4.4 : 2.2}
          distance={14}
          decay={2.0}
        />
        <pointLight
          ref={sternLightRef}
          position={[-0.56, 0.76, -2.38]}
          color="#f0a642"
          intensity={lanternOn ? 2.0 : 0.9}
          distance={8}
          decay={2.0}
        />

        {/* Animated sculpted oak stern rudder & tiller mounted on GLB pintles */}
        <group ref={rudderRef} position={[0, 0.24, -2.24]}>
          <mesh position={[0, 0.18, 0.01]} material={mats.iron}>
            <boxGeometry args={[0.105, 0.048, 0.085]} />
          </mesh>
          <mesh position={[0, -0.19, 0.01]} material={mats.iron}>
            <boxGeometry args={[0.105, 0.048, 0.085]} />
          </mesh>
          <mesh geometry={rudderBladeGeo} material={mats.gunwale} castShadow />
          <mesh position={[0, 0.25, -0.02]} material={mats.gunwale} castShadow>
            <cylinderGeometry args={[0.042, 0.048, 0.44, 8]} />
          </mesh>
          <mesh position={[0, 0.44, 0.34]} rotation={[Math.PI * 0.5 + 0.08, 0, 0]} material={mats.oarWood} castShadow>
            <cylinderGeometry args={[0.024, 0.032, 0.78, 8]} />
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

        {/* Port Oar (+X) — sleek tapered shaft, leather collar & sculpted paddle blade */}
        <group ref={portOarRef} position={[1.05, 0.56, 0.05]}>
          <mesh position={[0.62, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.oarWood} castShadow>
            <cylinderGeometry args={[0.023, 0.038, 2.74, 8]} />
          </mesh>
          <mesh position={[0, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.leather}>
            <cylinderGeometry args={[0.044, 0.044, 0.22, 8]} />
          </mesh>
          <mesh position={[-0.64, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.leather}>
            <cylinderGeometry args={[0.028, 0.024, 0.22, 8]} />
          </mesh>
          <mesh position={[1.92, 0, 0]} geometry={oarBladeGeo} material={mats.oarWood} castShadow />
        </group>

        {/* Starboard Oar (-X) — sleek tapered shaft, leather collar & sculpted paddle blade */}
        <group ref={stbdOarRef} position={[-1.05, 0.56, 0.05]}>
          <mesh position={[-0.62, 0, 0]} rotation={[0, 0, -Math.PI * 0.5]} material={mats.oarWood} castShadow>
            <cylinderGeometry args={[0.023, 0.038, 2.74, 8]} />
          </mesh>
          <mesh position={[0, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.leather}>
            <cylinderGeometry args={[0.044, 0.044, 0.22, 8]} />
          </mesh>
          <mesh position={[0.64, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} material={mats.leather}>
            <cylinderGeometry args={[0.028, 0.024, 0.22, 8]} />
          </mesh>
          <mesh
            position={[-1.92, 0, 0]}
            rotation={[0, Math.PI, 0]}
            geometry={oarBladeGeo}
            material={mats.oarWood}
            castShadow
          />
        </group>

        {/* V9 BLENDER 4.0 SKINNEDMESH HERO SEATED & ROWING ABOARD (`Row` clip synced to oarPhase!) */}
        <group position={[0, -0.12, -0.14]} rotation={[0, Math.PI, 0]} visible={isAboard}>
          {rowerModel && <primitive object={rowerModel.root} />}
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
