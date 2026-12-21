import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getWalkableHeight, WORLD_LANDMARKS } from '../config/crozonWorld';
import {
  createBdToonMaterial,
  createInkOutlineMaterial,
} from '../engine/shaders/bdMaterials';
import { BattleEnemyAnim, runtimeState, useGameStore } from '../state/gameStore';

const BATTLE_HALF_SPAN = 3.4;
const BATTLE_ENEMY_LATERAL = 1.4;

const RIBCAGE_Y = [1.54, 1.45, 1.36, 1.27, 1.19] as const;
const CLAW_FINGERS = [
  { x: -0.056, z: 0.01, rz: 0.36, len: 0.16 },
  { x: -0.028, z: 0.03, rz: 0.17, len: 0.2 },
  { x: 0.0, z: 0.04, rz: 0.0, len: 0.22 },
  { x: 0.028, z: 0.03, rz: -0.17, len: 0.19 },
  { x: 0.056, z: 0.01, rz: -0.36, len: 0.15 },
] as const;

const SHROUD_STRIP_BASES = [
  { x: -0.22, y: 1.02, z: 0.14, rotY: 0.35, phase: 0.0 },
  { x: 0.22, y: 1.02, z: 0.14, rotY: -0.35, phase: 1.6 },
  { x: -0.18, y: 1.04, z: -0.18, rotY: 2.8, phase: 3.1 },
  { x: 0.18, y: 1.04, z: -0.18, rotY: -2.8, phase: 4.5 },
] as const;

const MIST_WISP_ANGLES = [0, 1.047, 2.094, 3.142, 4.189, 5.236] as const;
const BREAK_SPARK_ANGLES = [0, 1.047, 2.094, 3.142, 4.189, 5.236] as const;
const DISSOLVE_EMBER_ANGLES = [0, 0.785, 1.571, 2.356, 3.142, 3.927, 4.712, 5.498] as const;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

interface ShroudStripData {
  geo: THREE.PlaneGeometry;
  restX: Float32Array;
  restY: Float32Array;
  restZ: Float32Array;
  vArr: Float32Array;
  count: number;
}

/**
 * Builds a subdivided tattered cloth / kelp strip deformed every frame in useFrame.
 */
function buildTatteredStrip(width: number, length: number, upward = false): ShroudStripData {
  const segX = 2;
  const segY = 8;
  const geo = new THREE.PlaneGeometry(width, length, segX, segY);
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;
  const restX = new Float32Array(count);
  const restY = new Float32Array(count);
  const restZ = new Float32Array(count);
  const vArr = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const col = i % (segX + 1);
    const row = Math.floor(i / (segX + 1));
    const u = col / segX; // 0..1
    const v = row / segY; // 0 (root) .. 1 (tattered tip)
    const taper = 1 - v * 0.78;
    const x = (u - 0.5) * width * taper;
    const y = upward ? v * length : -v * length;
    const z = Math.sin(v * Math.PI) * 0.03;

    restX[i] = x;
    restY[i] = y;
    restZ[i] = z;
    vArr[i] = v;
    posAttr.setXYZ(i, x, y, z);
  }
  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  return { geo, restX, restY, restZ, vArr, count };
}

/**
 * Builds gaunt sculpted LatheGeometries for the Barrow Wraith (hood, tattered shroud)
 * and Drowned Revenant (emaciated torso & skull contour) — ZERO chunky cones!
 */
function buildWraithGeometries() {
  // Gaunt draped Barrow Wraith shroud torso (tall, narrow, emaciated)
  const shroudPts = [
    new THREE.Vector2(0.32, 0.25),
    new THREE.Vector2(0.24, 0.58),
    new THREE.Vector2(0.17, 0.96), // narrow gaunt waist
    new THREE.Vector2(0.22, 1.32),
    new THREE.Vector2(0.27, 1.66), // hunched shoulders
    new THREE.Vector2(0.16, 1.82),
    new THREE.Vector2(0.11, 1.88),
  ];
  const shroudGeo = new THREE.LatheGeometry(shroudPts, 12);
  shroudGeo.scale(1.06, 1.0, 0.78);
  shroudGeo.computeVertexNormals();

  // Deep gaunt draped Barrow hood (~0.38m tall, sinister overhanging cowl)
  const hoodPts = [
    new THREE.Vector2(0.175, -0.05),
    new THREE.Vector2(0.16, 0.04),
    new THREE.Vector2(0.155, 0.14),
    new THREE.Vector2(0.135, 0.24),
    new THREE.Vector2(0.088, 0.32),
    new THREE.Vector2(0.032, 0.37),
    new THREE.Vector2(0.004, 0.39),
  ];
  const hoodGeo = new THREE.LatheGeometry(hoodPts, 12);
  hoodGeo.scale(0.92, 1.0, 1.24);
  hoodGeo.computeVertexNormals();

  // Emaciated Drowned Revenant anatomical torso (fading waist -> sculpted gaunt ribcage -> neck)
  const revTorsoPts = [
    new THREE.Vector2(0.03, 0.38),
    new THREE.Vector2(0.11, 0.72),
    new THREE.Vector2(0.135, 1.02), // gaunt waist
    new THREE.Vector2(0.175, 1.28),
    new THREE.Vector2(0.225, 1.56), // skeletal chest
    new THREE.Vector2(0.165, 1.74),
    new THREE.Vector2(0.072, 1.82),
    new THREE.Vector2(0.068, 1.92),
  ];
  const revTorsoGeo = new THREE.LatheGeometry(revTorsoPts, 12);
  revTorsoGeo.scale(1.08, 1.0, 0.68);
  revTorsoGeo.computeVertexNormals();

  // Gaunt skeletal skull cranium for Drowned Revenant
  const skullPts = [
    new THREE.Vector2(0.045, -0.06),
    new THREE.Vector2(0.068, 0.0),
    new THREE.Vector2(0.095, 0.08),
    new THREE.Vector2(0.112, 0.16),
    new THREE.Vector2(0.105, 0.23),
    new THREE.Vector2(0.072, 0.28),
    new THREE.Vector2(0.01, 0.295),
  ];
  const skullGeo = new THREE.LatheGeometry(skullPts, 11);
  skullGeo.scale(0.88, 1.0, 1.06);
  skullGeo.computeVertexNormals();

  return { shroudGeo, hoodGeo, revTorsoGeo, skullGeo };
}

/**
 * Custom Fresnel ghostly drowned-revenant shader matching the eerie cyan apparition
 * on the left side of dolmen-combat.jpeg (transparent dark core + luminous cold sea-mist rim).
 */
function createDrownedRevenantShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color('#07171a') },
      uRimColor: { value: new THREE.Color('#5ccbc2') },
      uOpacity: { value: 0.86 },
      uFlash: { value: 0 },
      uBreakMix: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;
      uniform float uFlash;
      uniform float uBreakMix;

      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;

      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(vViewDir);
        float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.15);

        // Subtle upward drifting spectral shroud wisps
        float drift = sin(vWorldPos.y * 10.0 - uTime * 3.4 + vWorldPos.x * 5.0) * 0.5 + 0.5;
        float wispBand = smoothstep(0.35, 0.92, drift) * 0.24;

        vec3 rimTarget = mix(uRimColor, vec3(0.86, 0.72, 0.36), uBreakMix);
        vec3 col = mix(uCoreColor, rimTarget, clamp(fresnel * 1.2 + wispBand, 0.0, 1.0));
        col = mix(col, vec3(0.85, 0.98, 0.97), clamp(uFlash, 0.0, 1.0));

        float alpha = (0.18 + fresnel * 0.78 + wispBand * 0.35 + uFlash * 0.35) * uOpacity;
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

interface WraithRigProps {
  modeKind: 'battle' | 'breach_guardian';
  battleIndex: number;
  variant: 'barrow' | 'revenant';
}

function AnnwnWraithRig({ modeKind, battleIndex, variant }: WraithRigProps) {
  const isRevenant = variant === 'revenant';

  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);

  const leftShoulderRef = useRef<THREE.Group>(null);
  const leftForearmRef = useRef<THREE.Group>(null);
  const rightShoulderRef = useRef<THREE.Group>(null);
  const rightForearmRef = useRef<THREE.Group>(null);

  const mistWispRefs = useRef<(THREE.Mesh | null)[]>([]);

  const targetReticleRef = useRef<THREE.Group>(null);
  const reticleOuterRef = useRef<THREE.Mesh>(null);
  const reticleInnerRef = useRef<THREE.Mesh>(null);

  const telegraphGroupRef = useRef<THREE.Group>(null);
  const telegraphOuterRef = useRef<THREE.Mesh>(null);
  const telegraphInnerRef = useRef<THREE.Mesh>(null);
  const telegraphLightRef = useRef<THREE.PointLight>(null);

  const slashVfxRef = useRef<THREE.Mesh>(null);

  const breakGroupRef = useRef<THREE.Group>(null);
  const breakRingRef = useRef<THREE.Mesh>(null);
  const breakSparkRefs = useRef<(THREE.Mesh | null)[]>([]);

  const veilMarkRef = useRef<THREE.Group>(null);
  const dissolveGroupRef = useRef<THREE.Group>(null);
  const emberRefs = useRef<(THREE.Mesh | null)[]>([]);

  const animRef = useRef({
    lastAnim: 'idle' as BattleEnemyAnim,
    animElapsed: 0,
    deathElapsed: 0,
    wasDead: false,
    lungeDist: 0,
    frameParity: 0,
  });

  const geos = useMemo(() => buildWraithGeometries(), []);
  const strips = useMemo(
    () =>
      SHROUD_STRIP_BASES.map((_, idx) =>
        buildTatteredStrip(
          isRevenant ? 0.14 : 0.19,
          isRevenant ? 0.78 + (idx % 2) * 0.16 : 0.86 + (idx % 2) * 0.14,
          isRevenant
        )
      ),
    [isRevenant]
  );

  const mats = useMemo(() => {
    const cloak = createBdToonMaterial('#162022', {
      hatch: true,
      doubleSide: true,
      hatchRepeat: 3,
      emissive: '#09181b',
      emissiveIntensity: 0.32,
      rimColor: '#5c8a8c',
      rimStrength: 0.34,
      rimPower: 3.0,
      transparent: true,
      opacity: 0.96,
    });
    const cloakDark = createBdToonMaterial('#0e1517', {
      hatch: true,
      doubleSide: true,
      transparent: true,
      opacity: 0.96,
    });
    const innerVoid = createBdToonMaterial('#040708', {
      transparent: true,
      opacity: 0.98,
    });
    const boneTeal = createBdToonMaterial('#477072', {
      emissive: '#347875',
      emissiveIntensity: 0.48,
      transparent: true,
      opacity: 0.92,
    });
    const eyes = new THREE.MeshBasicMaterial({ color: '#6ef7eb' });
    const claws = createBdToonMaterial('#25393c', {
      emissive: '#3f9993',
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.96,
    });
    const revenantShader = createDrownedRevenantShaderMaterial();
    const mistWispMat = new THREE.MeshBasicMaterial({
      color: '#5ccbc2',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const reticleOuterMat = new THREE.MeshBasicMaterial({
      color: '#c89b4b',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const reticleInnerMat = new THREE.MeshBasicMaterial({
      color: '#5ccbc2',
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const telegraphOuterMat = new THREE.MeshBasicMaterial({
      color: '#d9b566',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const telegraphInnerMat = new THREE.MeshBasicMaterial({
      color: '#6ef7eb',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const slashMat = new THREE.MeshBasicMaterial({
      color: '#7ee6dc',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const breakMat = new THREE.MeshBasicMaterial({
      color: '#d9b566',
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const veilMarkMat = new THREE.MeshBasicMaterial({
      color: '#5ccbc2',
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const emberMat = new THREE.MeshBasicMaterial({
      color: '#6ef7eb',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const outline = createInkOutlineMaterial('#070b0d');

    return {
      cloak,
      cloakDark,
      innerVoid,
      boneTeal,
      eyes,
      claws,
      revenantShader,
      mistWispMat,
      reticleOuterMat,
      reticleInnerMat,
      telegraphOuterMat,
      telegraphInnerMat,
      slashMat,
      breakMat,
      veilMarkMat,
      emberMat,
      outline,
    };
  }, []);

  useEffect(() => {
    return () => {
      geos.shroudGeo.dispose();
      geos.hoodGeo.dispose();
      geos.revTorsoGeo.dispose();
      geos.skullGeo.dispose();
      for (let i = 0; i < strips.length; i++) {
        strips[i].geo.dispose();
      }
      mats.cloak.dispose();
      mats.cloakDark.dispose();
      mats.innerVoid.dispose();
      mats.boneTeal.dispose();
      mats.eyes.dispose();
      mats.claws.dispose();
      mats.revenantShader.dispose();
      mats.mistWispMat.dispose();
      mats.reticleOuterMat.dispose();
      mats.reticleInnerMat.dispose();
      mats.telegraphOuterMat.dispose();
      mats.telegraphInnerMat.dispose();
      mats.slashMat.dispose();
      mats.breakMat.dispose();
      mats.veilMarkMat.dispose();
      mats.emberMat.dispose();
    };
  }, [geos, strips, mats]);

  useFrame((state, rawDelta) => {
    if (!rootRef.current) return;

    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const store = useGameStore.getState();
    const anim = animRef.current;

    const animateStrips = (speedMul: number, ampMul: number) => {
      anim.frameParity = (anim.frameParity + 1) & 1;
      for (let s = 0; s < strips.length; s++) {
        const st = strips[s];
        const phase = SHROUD_STRIP_BASES[s].phase + battleIndex * 1.1;
        const posAttr = st.geo.attributes.position as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        for (let i = 0; i < st.count; i++) {
          const v = st.vArr[i];
          const v2 = v * v;
          const waveX = Math.sin(v * 5.6 - t * 3.8 * speedMul + phase) * 0.14 * ampMul * v2;
          const waveZ = Math.cos(v * 4.8 - t * 3.2 * speedMul + phase) * 0.16 * ampMul * v2;
          const idx3 = i * 3;
          arr[idx3] = st.restX[i] + waveX;
          arr[idx3 + 1] = st.restY[i];
          arr[idx3 + 2] = st.restZ[i] + waveZ;
        }
        posAttr.needsUpdate = true;
        if (anim.frameParity === 0) {
          st.geo.computeVertexNormals();
        }
      }
    };

    // =========================================================================
    // MODE A: EXPLORATION DOLMEN GUARDIAN (lurking grimly above Spectral Breach)
    // =========================================================================
    if (modeKind === 'breach_guardian') {
      const showGuardian =
        store.mode === 'FOOT' ||
        store.mode === 'BOAT' ||
        store.mode === 'RITUAL_QTE' ||
        store.mode === 'DIALOGUE';

      rootRef.current.visible = showGuardian;
      if (!showGuardian) return;

      const bx = WORLD_LANDMARKS.spectralBreach.x;
      const bz = WORLD_LANDMARKS.spectralBreach.z;
      const by = getWalkableHeight(bx, bz).height;
      const p = runtimeState.player;
      const dx = p.x - bx;
      const dz = p.z - bz;
      const distToPlayer = Math.hypot(dx, dz);
      const lookYaw = distToPlayer < 26 ? Math.atan2(dx, dz) : Math.sin(t * 0.3) * 0.55;

      rootRef.current.position.set(bx, by, bz);
      rootRef.current.rotation.y = lookYaw;

      const echoOpacity = store.banishedWraiths ? 0.52 : 0.86;
      mats.cloak.opacity = echoOpacity;
      mats.cloakDark.opacity = echoOpacity;
      mats.claws.opacity = echoOpacity;
      mats.cloak.emissive.setHex(0x09181b);
      mats.cloak.emissiveIntensity = 0.36 + Math.sin(t * 2.0) * 0.1;
      mats.claws.emissive.setHex(0x3f9993);
      mats.claws.emissiveIntensity = 0.52;

      if (bodyRef.current) {
        bodyRef.current.visible = true;
        bodyRef.current.position.set(0, Math.sin(t * 1.7) * 0.14 + 0.12, 0);
        bodyRef.current.rotation.set(0.08 + Math.sin(t * 1.2) * 0.04, 0, Math.sin(t * 0.95) * 0.04);
        bodyRef.current.scale.setScalar(0.96);
      }
      if (headRef.current) {
        headRef.current.rotation.set(0.08, Math.sin(t * 1.0) * 0.09, 0);
      }
      if (leftShoulderRef.current && rightShoulderRef.current) {
        leftShoulderRef.current.rotation.set(-0.28 + Math.sin(t * 1.9) * 0.07, 0.1, 0.22);
        rightShoulderRef.current.rotation.set(-0.28 + Math.cos(t * 1.9) * 0.07, -0.1, -0.22);
      }
      if (leftForearmRef.current && rightForearmRef.current) {
        leftForearmRef.current.rotation.x = -0.42 + Math.sin(t * 2.2) * 0.07;
        rightForearmRef.current.rotation.x = -0.42 + Math.cos(t * 2.2) * 0.07;
      }

      if (targetReticleRef.current) targetReticleRef.current.visible = false;
      if (telegraphGroupRef.current) telegraphGroupRef.current.visible = false;
      if (slashVfxRef.current) slashVfxRef.current.visible = false;
      if (breakGroupRef.current) breakGroupRef.current.visible = false;
      if (veilMarkRef.current) veilMarkRef.current.visible = false;
      if (dissolveGroupRef.current) dissolveGroupRef.current.visible = false;

      animateStrips(0.9, 1.0);

      mats.mistWispMat.opacity = 0.34;
      for (let i = 0; i < MIST_WISP_ANGLES.length; i++) {
        const wisp = mistWispRefs.current[i];
        if (!wisp) continue;
        const cycle = (t * 0.42 + i * 0.17) % 1;
        const ang = MIST_WISP_ANGLES[i] + t * 0.65;
        const rad = 0.32 + Math.sin(cycle * Math.PI) * 0.24;
        wisp.position.set(Math.cos(ang) * rad, 0.15 + cycle * 1.55, Math.sin(ang) * rad);
        wisp.scale.setScalar(Math.sin(cycle * Math.PI) * 0.08 + 0.015);
      }
      return;
    }

    // =========================================================================
    // MODE B: EXPEDITION 33 BATTLE MODE WRAITHS
    // =========================================================================
    const battle = store.battle;
    const enemy = battle.enemies[battleIndex];
    if (store.mode !== 'BATTLE' || !battle.active || !enemy) {
      rootRef.current.visible = false;
      anim.wasDead = false;
      anim.deathElapsed = 0;
      anim.lungeDist = 0;
      return;
    }

    const rb = runtimeState.battle;
    const slowMo = Math.max(0.18, rb.slowMoFactor || 1);
    const effDt = dt * slowMo;

    // Exact stage math matching battle-core #8
    const stageYaw = rb.stageYaw;
    const fwdX = -Math.sin(stageYaw);
    const fwdZ = -Math.cos(stageYaw);
    const rightX = Math.cos(stageYaw);
    const rightZ = -Math.sin(stageYaw);

    const heroX = rb.stageCenterX - fwdX * BATTLE_HALF_SPAN;
    const heroZ = rb.stageCenterZ - fwdZ * BATTLE_HALF_SPAN;

    const totalEnemies = Math.max(1, battle.enemies.length);
    const slotOffset =
      totalEnemies === 2
        ? (enemy.slotIndex === 0 ? -1 : 1) * BATTLE_ENEMY_LATERAL
        : (enemy.slotIndex - (totalEnemies - 1) * 0.5) * 2.8;

    const baseX = rb.stageCenterX + fwdX * BATTLE_HALF_SPAN + rightX * slotOffset;
    const baseZ = rb.stageCenterZ + fwdZ * BATTLE_HALF_SPAN + rightZ * slotOffset;
    const baseY = getWalkableHeight(baseX, baseZ).height;
    const faceHeroYaw = Math.atan2(heroX - baseX, heroZ - baseZ);

    const eAnim: BattleEnemyAnim = rb.enemyAnims[battleIndex] ?? (enemy.alive ? 'idle' : 'dead');
    const isDead = !enemy.alive || eAnim === 'dead';

    // Dissolve death animation
    if (isDead) {
      if (!anim.wasDead) {
        anim.wasDead = true;
        anim.deathElapsed = 0;
      }
      anim.deathElapsed += effDt;
      const dProg = clamp01(anim.deathElapsed / 1.35);

      if (dProg >= 1) {
        rootRef.current.visible = false;
        return;
      }

      rootRef.current.visible = true;
      rootRef.current.position.set(baseX, baseY, baseZ);
      rootRef.current.rotation.y = faceHeroYaw + dProg * Math.PI * 2.2;

      if (bodyRef.current) {
        bodyRef.current.visible = dProg < 0.55;
        bodyRef.current.position.set(0, dProg * 1.4, 0);
        bodyRef.current.rotation.set(-0.22 * dProg, 0, 0);
        const shrinkX = Math.max(0.08, 1 - dProg * 1.35);
        bodyRef.current.scale.set(shrinkX, 1 + dProg * 0.45, shrinkX);
      }

      const fadeOp = Math.max(0, (1 - dProg * 1.85) * 0.94);
      mats.cloak.opacity = fadeOp;
      mats.cloakDark.opacity = fadeOp;
      mats.claws.opacity = fadeOp;
      mats.revenantShader.uniforms.uOpacity.value = fadeOp;
      mats.revenantShader.uniforms.uFlash.value = 0.6;

      if (targetReticleRef.current) targetReticleRef.current.visible = false;
      if (telegraphGroupRef.current) telegraphGroupRef.current.visible = false;
      if (slashVfxRef.current) slashVfxRef.current.visible = false;
      if (breakGroupRef.current) breakGroupRef.current.visible = false;
      if (veilMarkRef.current) veilMarkRef.current.visible = false;

      if (dissolveGroupRef.current) {
        dissolveGroupRef.current.visible = true;
        mats.emberMat.opacity = (1 - dProg) * 0.9;
        for (let i = 0; i < DISSOLVE_EMBER_ANGLES.length; i++) {
          const ember = emberRefs.current[i];
          if (!ember) continue;
          const ang = DISSOLVE_EMBER_ANGLES[i] + dProg * 3.6;
          const rad = 0.18 + dProg * 1.8;
          ember.position.set(
            Math.cos(ang) * rad,
            0.55 + dProg * 2.4 + (i % 3) * 0.22,
            Math.sin(ang) * rad
          );
          ember.rotation.y = ang;
          ember.rotation.x = dProg * 4.0;
          ember.scale.setScalar(Math.max(0.01, (1 - dProg) * 0.16));
        }
      }
      return;
    }

    // Living battle wraith
    anim.wasDead = false;
    anim.deathElapsed = 0;
    rootRef.current.visible = true;
    if (dissolveGroupRef.current) dissolveGroupRef.current.visible = false;

    if (eAnim !== anim.lastAnim) {
      anim.lastAnim = eAnim;
      anim.animElapsed = 0;
    }
    anim.animElapsed += effDt;

    const telegraph = battle.enemyTelegraph;
    const isTelegraphing =
      eAnim === 'windup' ||
      Boolean(telegraph && telegraph.active && telegraph.enemyIndex === battleIndex && !telegraph.beatResolved);
    const isStriking = eAnim === 'strike';
    const isBrokenOrStagger = enemy.broken || eAnim === 'stagger';

    const targetLunge = isStriking ? 3.25 : isTelegraphing ? -0.38 : 0;
    anim.lungeDist = THREE.MathUtils.lerp(
      anim.lungeDist,
      targetLunge,
      Math.min(1, effDt * (isStriking ? 19 : 7))
    );

    const sinF = Math.sin(faceHeroYaw);
    const cosF = Math.cos(faceHeroYaw);
    const hitShakeX = enemy.hitFlash > 0 ? Math.sin(t * 68) * 0.11 : 0;
    const curX = baseX + sinF * anim.lungeDist + cosF * hitShakeX;
    const curZ = baseZ + cosF * anim.lungeDist - sinF * hitShakeX;
    const curY = getWalkableHeight(curX, curZ).height;

    rootRef.current.position.set(curX, curY, curZ);
    rootRef.current.rotation.y = faceHeroYaw;

    // Predatory dark-fantasy hovering sway & twisting gaunt shoulders
    const hoverBob = Math.sin(t * 2.3 + battleIndex * 2.2) * 0.11;
    let bodyY = 0.08 + hoverBob;
    let bodyPitch = 0.08 + Math.sin(t * 1.5 + battleIndex) * 0.04;
    let bodyRoll = Math.sin(t * 1.2 + battleIndex) * 0.045;
    let headPitch = 0.06;
    let headRoll = Math.sin(t * 0.9 + battleIndex) * 0.08;

    let lArmX = -0.34 + Math.sin(t * 2.4 + battleIndex) * 0.09;
    let lArmY = 0.16;
    let lArmZ = 0.26;
    let lForeX = -0.48;

    let rArmX = -0.34 + Math.cos(t * 2.4 + battleIndex) * 0.09;
    let rArmY = -0.16;
    let rArmZ = -0.26;
    let rForeX = -0.48;

    let telegraphVisible = false;
    let slashOpacity = 0;

    let cloakEmissiveHex = 0x09181b;
    let cloakEmissiveInt = 0.34;
    let clawEmissiveHex = 0x3f9993;
    let clawEmissiveInt = 0.52;

    if (isTelegraphing) {
      // Dread-inducing spine arch & spread talons + tight converging inked ring
      const prog =
        telegraph && telegraph.enemyIndex === battleIndex
          ? clamp01(telegraph.progress)
          : clamp01(anim.animElapsed / 0.85);
      const pStart = telegraph?.parryWindowStart ?? 0.7;
      const pEnd = telegraph?.parryWindowEnd ?? 0.85;
      const inParryZone = prog >= pStart && prog <= pEnd;

      bodyY = 0.16 + prog * 0.2;
      bodyPitch = -0.1 - prog * 0.38;
      bodyRoll = Math.sin(t * 22) * 0.028 * prog;
      headPitch = -0.24 * prog;
      headRoll = 0;

      lArmX = -0.58 - prog * 1.5;
      lArmY = -0.25 - prog * 0.35;
      lArmZ = 0.42 + prog * 0.44;
      lForeX = -0.22 - prog * 0.34;

      rArmX = -0.58 - prog * 1.5;
      rArmY = 0.25 + prog * 0.35;
      rArmZ = -0.42 - prog * 0.44;
      rForeX = -0.22 - prog * 0.34;

      // Claws ignite cold silver-cyan & pale gold tightly on talons
      clawEmissiveHex = inParryZone ? 0xf2d988 : 0x7be6dc;
      clawEmissiveInt = inParryZone ? 2.6 : 1.15 + prog * 0.9;
      cloakEmissiveHex = inParryZone ? 0x264b4b : 0x102c30;
      cloakEmissiveInt = inParryZone ? 0.85 : 0.5;

      telegraphVisible = true;
      const convergeRatio = clamp01(prog / Math.max(0.1, pStart));
      const outerScale = THREE.MathUtils.lerp(1.65, 0.58, convergeRatio);
      const innerScale = inParryZone ? 0.64 + Math.sin(t * 48) * 0.1 : 0.56;

      if (telegraphOuterRef.current && telegraphInnerRef.current) {
        telegraphOuterRef.current.scale.setScalar(outerScale);
        telegraphOuterRef.current.rotation.z = t * 3.8;
        telegraphInnerRef.current.scale.setScalar(innerScale);
        telegraphInnerRef.current.rotation.z = -t * 5.2;
      }

      mats.telegraphOuterMat.color.setHex(inParryZone ? 0xfff0c2 : 0xc89b4b);
      mats.telegraphOuterMat.opacity = inParryZone ? 0.92 : 0.45 + convergeRatio * 0.38;
      mats.telegraphInnerMat.color.setHex(inParryZone ? 0xe8c468 : 0x6ef7eb);
      mats.telegraphInnerMat.opacity = inParryZone ? 0.92 : 0.52 + convergeRatio * 0.34;

      if (telegraphLightRef.current) {
        telegraphLightRef.current.intensity = inParryZone ? 6.2 : 2.2 + prog * 2.2;
        telegraphLightRef.current.color.setHex(inParryZone ? 0xe8c468 : 0x5ccbc2);
      }
    } else if (isStriking) {
      // Vicious lunging claw rake!
      const sProg = clamp01(anim.animElapsed / 0.32);
      const snap = Math.sin(sProg * Math.PI);
      bodyY = 0.04;
      bodyPitch = 0.46;
      headPitch = -0.26;

      lArmX = 0.98;
      lArmY = 0.72;
      lArmZ = 0.1;
      lForeX = -0.18;

      rArmX = 0.98;
      rArmY = -0.72;
      rArmZ = -0.1;
      rForeX = -0.18;

      clawEmissiveHex = 0x8ef5ec;
      clawEmissiveInt = 2.2;
      slashOpacity = Math.max(0.22, snap * 0.85);
    } else if (isBrokenOrStagger) {
      bodyY = -0.12 + Math.sin(t * 3.0) * 0.035;
      bodyPitch = 0.44;
      bodyRoll = Math.sin(t * 20 + battleIndex) * 0.12;
      headPitch = 0.34;

      lArmX = 0.46;
      lArmZ = 0.1;
      lForeX = -0.14;

      rArmX = 0.46;
      rArmZ = -0.1;
      rForeX = -0.14;

      cloakEmissiveHex = 0x7a5c1b;
      cloakEmissiveInt = 0.7;
      clawEmissiveHex = 0xd9b566;
      clawEmissiveInt = 1.0;
    }

    if (enemy.hitFlash > 0) {
      cloakEmissiveHex = 0x9cf0e8;
      cloakEmissiveInt = 2.0;
      clawEmissiveHex = 0xffffff;
      clawEmissiveInt = 2.3;
      bodyPitch -= 0.2;
    }

    mats.cloak.opacity = 0.96;
    mats.cloakDark.opacity = 0.96;
    mats.claws.opacity = 0.96;
    mats.cloak.emissive.setHex(cloakEmissiveHex);
    mats.cloak.emissiveIntensity = cloakEmissiveInt;
    mats.claws.emissive.setHex(clawEmissiveHex);
    mats.claws.emissiveIntensity = clawEmissiveInt;

    // Update custom Drowned Revenant shader uniforms
    mats.revenantShader.uniforms.uTime.value = t;
    mats.revenantShader.uniforms.uOpacity.value = 0.88;
    mats.revenantShader.uniforms.uFlash.value = enemy.hitFlash > 0 ? 0.75 : isTelegraphing ? 0.25 : 0;
    mats.revenantShader.uniforms.uBreakMix.value = isBrokenOrStagger ? 0.85 : 0;

    if (bodyRef.current) {
      bodyRef.current.visible = true;
      bodyRef.current.position.set(0, bodyY, 0);
      bodyRef.current.rotation.set(bodyPitch, 0, bodyRoll);
      bodyRef.current.scale.setScalar(1);
    }
    if (headRef.current) {
      headRef.current.rotation.set(headPitch, 0, headRoll);
    }
    if (leftShoulderRef.current) leftShoulderRef.current.rotation.set(lArmX, lArmY, lArmZ);
    if (leftForearmRef.current) leftForearmRef.current.rotation.x = lForeX;
    if (rightShoulderRef.current) rightShoulderRef.current.rotation.set(rArmX, rArmY, rArmZ);
    if (rightForearmRef.current) rightForearmRef.current.rotation.x = rForeX;

    // Vertex-animated fluttering shroud / rising kelp strips
    animateStrips(isTelegraphing || isStriking ? 1.9 : 1.0, isTelegraphing || isStriking ? 1.55 : 1.0);

    // Subtle drifting grave-mist wisps around base
    mats.mistWispMat.opacity = isTelegraphing ? 0.55 : 0.34;
    for (let i = 0; i < MIST_WISP_ANGLES.length; i++) {
      const wisp = mistWispRefs.current[i];
      if (!wisp) continue;
      const cycle = (t * 0.48 + i * 0.17 + battleIndex * 0.31) % 1;
      const ang = MIST_WISP_ANGLES[i] + t * 0.75;
      const rad = 0.34 + Math.sin(cycle * Math.PI) * 0.26;
      wisp.position.set(Math.cos(ang) * rad, 0.14 + cycle * 1.65, Math.sin(ang) * rad);
      wisp.scale.setScalar(Math.sin(cycle * Math.PI) * 0.085 + 0.015);
    }

    if (targetReticleRef.current && reticleOuterRef.current && reticleInnerRef.current) {
      const isSelected = battle.selectedTargetIndex === battleIndex && enemy.alive;
      targetReticleRef.current.visible = isSelected;
      if (isSelected) {
        const pulse = 1 + Math.sin(t * 4.6) * 0.045;
        targetReticleRef.current.scale.setScalar(pulse);
        reticleOuterRef.current.rotation.z = t * 1.0;
        reticleInnerRef.current.rotation.z = -t * 1.6;
      }
    }

    if (telegraphGroupRef.current) {
      telegraphGroupRef.current.visible = telegraphVisible;
    }
    if (slashVfxRef.current) {
      mats.slashMat.opacity = slashOpacity;
      slashVfxRef.current.visible = slashOpacity > 0.02;
      slashVfxRef.current.rotation.z = Math.sin(t * 18) * 0.24;
    }

    if (breakGroupRef.current && breakRingRef.current) {
      breakGroupRef.current.visible = isBrokenOrStagger;
      if (isBrokenOrStagger) {
        breakRingRef.current.rotation.z = t * 3.4;
        mats.breakMat.opacity = 0.65 + Math.sin(t * 14) * 0.22;
        for (let i = 0; i < BREAK_SPARK_ANGLES.length; i++) {
          const sp = breakSparkRefs.current[i];
          if (!sp) continue;
          const ang = BREAK_SPARK_ANGLES[i] + t * 2.8;
          const rad = 0.38 + Math.sin(t * 8 + i) * 0.05;
          sp.position.set(Math.cos(ang) * rad, Math.sin(t * 7 + i * 1.3) * 0.06, Math.sin(ang) * rad);
          sp.rotation.y = ang;
          sp.rotation.x = t * 5.0;
        }
      }
    }

    if (veilMarkRef.current) {
      veilMarkRef.current.visible = enemy.markedByVeil;
      if (enemy.markedByVeil) {
        veilMarkRef.current.rotation.y = t * 2.2;
        veilMarkRef.current.position.y = 2.48 + Math.sin(t * 4.0) * 0.06;
      }
    }
  });

  const limbMat = isRevenant ? mats.revenantShader : mats.cloakDark;
  const clawMat = isRevenant ? mats.revenantShader : mats.claws;
  const stripMat = isRevenant ? mats.revenantShader : mats.cloak;

  return (
    <group ref={rootRef} visible={false}>
      {/* Sleek Ground Targeting Reticle for Selected Battle Target */}
      <group ref={targetReticleRef} position={[0, 0.06, 0]} visible={false}>
        <mesh
          ref={reticleOuterRef}
          rotation={[-Math.PI * 0.5, 0, 0]}
          material={mats.reticleOuterMat}
        >
          <ringGeometry args={[0.84, 0.94, 24]} />
        </mesh>
        <mesh
          ref={reticleInnerRef}
          position={[0, 0.015, 0]}
          rotation={[-Math.PI * 0.5, 0, 0]}
          material={mats.reticleInnerMat}
        >
          <ringGeometry args={[0.6, 0.67, 6]} />
        </mesh>
      </group>

      {/* FLOATING GAUNT 2.3m DARK-FANTASY UNDEAD BODY */}
      <group ref={bodyRef}>
        {!isRevenant ? (
          <>
            {/* SLOT 0: HOODED SKELETAL BARROW WRAITH (dolmen-combat.jpeg right!) */}
            <mesh geometry={geos.shroudGeo} material={mats.cloak} castShadow />
            <mesh geometry={geos.shroudGeo} scale={[1.028, 1.01, 1.028]} material={mats.outline} />

            {/* Deep pitch-black inner void inside parted burial shroud */}
            <mesh position={[0, 1.32, -0.02]} material={mats.innerVoid}>
              <cylinderGeometry args={[0.19, 0.14, 0.9, 8]} />
            </mesh>

            {/* Anatomical Pale Bone-Teal Ribcage, Collarbones & Spine peeking through shroud (+Z) */}
            <group position={[0, 0, 0.14]}>
              {/* Sternum & spinal hints */}
              <mesh position={[0, 1.38, -0.01]} material={mats.boneTeal}>
                <boxGeometry args={[0.032, 0.44, 0.024]} />
              </mesh>
              {/* Collarbones (clavicles) */}
              <mesh position={[-0.12, 1.66, -0.02]} rotation={[0, 0.2, 0.18]} material={mats.boneTeal}>
                <boxGeometry args={[0.22, 0.024, 0.022]} />
              </mesh>
              <mesh position={[0.12, 1.66, -0.02]} rotation={[0, -0.2, -0.18]} material={mats.boneTeal}>
                <boxGeometry args={[0.22, 0.024, 0.022]} />
              </mesh>
              {RIBCAGE_Y.map((ry, idx) => {
                const halfW = 0.155 - idx * 0.014;
                return (
                  <group key={idx} position={[0, ry, 0]}>
                    <mesh position={[-halfW * 0.55, 0, -0.02]} rotation={[0.08, 0.3, -0.2]} material={mats.boneTeal}>
                      <boxGeometry args={[halfW, 0.024, 0.02]} />
                    </mesh>
                    <mesh position={[halfW * 0.55, 0, -0.02]} rotation={[0.08, -0.3, 0.2]} material={mats.boneTeal}>
                      <boxGeometry args={[halfW, 0.024, 0.02]} />
                    </mesh>
                  </group>
                );
              })}
            </group>

            {/* Draped ragged mantle collar & hunched gaunt shoulders */}
            <mesh position={[0, 1.72, -0.02]} scale={[1.1, 1, 0.85]} material={mats.cloakDark} castShadow>
              <coneGeometry args={[0.38, 0.34, 10]} />
            </mesh>

            {/* DEEP TATTERED CHARCOAL-SLATE HOOD + HOLLOW FACE + TWO TINY PIERCING CYAN PINPRICK EYES */}
            <group ref={headRef} position={[0, 1.9, 0.06]}>
              <mesh geometry={geos.hoodGeo} position={[0, 0, -0.02]} material={mats.cloak} castShadow />
              <mesh
                geometry={geos.hoodGeo}
                position={[0, 0, -0.02]}
                scale={[1.035, 1.025, 1.035]}
                material={mats.outline}
              />
              {/* Draped rear hood fold */}
              <mesh position={[0, 0.24, -0.18]} rotation={[-0.95, 0, 0]} material={mats.cloak}>
                <coneGeometry args={[0.13, 0.32, 7]} />
              </mesh>
              {/* Pitch-black hollow face cavity */}
              <mesh position={[0, 0.13, 0.09]} material={mats.innerVoid}>
                <sphereGeometry args={[0.135, 9, 9]} />
              </mesh>
              {/* Subtle gaunt skull jawbone hint inside darkness */}
              <mesh position={[0, 0.03, 0.135]} material={mats.boneTeal}>
                <boxGeometry args={[0.068, 0.042, 0.05]} />
              </mesh>
              {/* TWO TINY PIERCING COLD CYAN PINPRICK EYES (#6ef7eb) */}
              <mesh position={[-0.048, 0.165, 0.215]} material={mats.eyes}>
                <sphereGeometry args={[0.02, 6, 6]} />
              </mesh>
              <mesh position={[0.048, 0.165, 0.215]} material={mats.eyes}>
                <sphereGeometry args={[0.02, 6, 6]} />
              </mesh>
            </group>
          </>
        ) : (
          <>
            {/* SLOT 1: TRANSLUCENT DROWNED REVENANT (dolmen-combat.jpeg left!) */}
            <mesh geometry={geos.revTorsoGeo} material={mats.revenantShader} />

            {/* Subtle internal skeletal ribcage & collarbone shimmer */}
            <group position={[0, 0, 0.08]}>
              <mesh position={[0, 1.38, -0.01]} material={mats.boneTeal}>
                <boxGeometry args={[0.028, 0.42, 0.02]} />
              </mesh>
              {RIBCAGE_Y.map((ry, idx) => {
                const halfW = 0.145 - idx * 0.013;
                return (
                  <group key={idx} position={[0, ry, 0]}>
                    <mesh position={[-halfW * 0.52, 0, -0.01]} rotation={[0.06, 0.28, -0.18]} material={mats.boneTeal}>
                      <boxGeometry args={[halfW, 0.02, 0.018]} />
                    </mesh>
                    <mesh position={[halfW * 0.52, 0, -0.01]} rotation={[0.06, -0.28, 0.18]} material={mats.boneTeal}>
                      <boxGeometry args={[halfW, 0.02, 0.018]} />
                    </mesh>
                  </group>
                );
              })}
            </group>

            {/* Gaunt Skeletal Skull & Hollow Glowing Eye Sockets */}
            <group ref={headRef} position={[0, 1.9, 0.05]}>
              <mesh geometry={geos.skullGeo} material={mats.revenantShader} />
              {/* Sunken dark eye sockets + piercing cold cyan pinpricks */}
              <mesh position={[-0.042, 0.14, 0.095]} material={mats.innerVoid}>
                <sphereGeometry args={[0.028, 6, 6]} />
              </mesh>
              <mesh position={[0.042, 0.14, 0.095]} material={mats.innerVoid}>
                <sphereGeometry args={[0.028, 6, 6]} />
              </mesh>
              <mesh position={[-0.042, 0.142, 0.118]} material={mats.eyes}>
                <sphereGeometry args={[0.018, 6, 6]} />
              </mesh>
              <mesh position={[0.042, 0.142, 0.118]} material={mats.eyes}>
                <sphereGeometry args={[0.018, 6, 6]} />
              </mesh>
            </group>
          </>
        )}

        {/* VERTEX-ANIMATED FLUTTERING SHROUD STRIPS (Barrow) OR RISING KELP TENDRILS (Revenant) */}
        {SHROUD_STRIP_BASES.map((cfg, idx) => (
          <mesh
            key={idx}
            geometry={strips[idx].geo}
            position={[cfg.x, isRevenant ? 0.56 : cfg.y, cfg.z]}
            rotation={[0, cfg.rotY, 0]}
            material={stripMat}
          />
        ))}

        {/* LONG THIN SINEWY SKELETAL LEFT ARM + 5 ELONGATED SPREAD BONY CLAWS */}
        <group ref={leftShoulderRef} position={[-0.31, 1.66, 0.02]}>
          <mesh position={[0, -0.2, 0]} material={limbMat} castShadow={!isRevenant}>
            <capsuleGeometry args={[0.038, 0.34, 4, 7]} />
          </mesh>
          <group ref={leftForearmRef} position={[0, -0.4, 0]}>
            <mesh position={[0, -0.21, 0.03]} rotation={[0.14, 0, 0]} material={clawMat} castShadow={!isRevenant}>
              <capsuleGeometry args={[0.028, 0.36, 4, 7]} />
            </mesh>
            {/* 5 Spread Elongated Bony Claws */}
            <group position={[0, -0.42, 0.07]}>
              {CLAW_FINGERS.map((f, idx) => (
                <mesh
                  key={idx}
                  position={[f.x, -f.len * 0.45, f.z]}
                  rotation={[0.38, 0, f.rz]}
                  material={clawMat}
                >
                  <coneGeometry args={[0.013, f.len, 4]} />
                </mesh>
              ))}
            </group>
          </group>
        </group>

        {/* LONG THIN SINEWY SKELETAL RIGHT ARM + 5 ELONGATED SPREAD BONY CLAWS */}
        <group ref={rightShoulderRef} position={[0.31, 1.66, 0.02]}>
          <mesh position={[0, -0.2, 0]} material={limbMat} castShadow={!isRevenant}>
            <capsuleGeometry args={[0.038, 0.34, 4, 7]} />
          </mesh>
          <group ref={rightForearmRef} position={[0, -0.4, 0]}>
            <mesh position={[0, -0.21, 0.03]} rotation={[0.14, 0, 0]} material={clawMat} castShadow={!isRevenant}>
              <capsuleGeometry args={[0.028, 0.36, 4, 7]} />
            </mesh>
            <group position={[0, -0.42, 0.07]}>
              {CLAW_FINGERS.map((f, idx) => (
                <mesh
                  key={idx}
                  position={[f.x, -f.len * 0.45, f.z]}
                  rotation={[0.38, 0, f.rz]}
                  material={clawMat}
                >
                  <coneGeometry args={[0.013, f.len, 4]} />
                </mesh>
              ))}
            </group>
          </group>
        </group>

        {/* OMINOUS CONVERGING THIN INKED TELEGRAPH RING AROUND CLAWS */}
        <group ref={telegraphGroupRef} position={[0, 1.48, 0.64]} visible={false}>
          <mesh ref={telegraphOuterRef} material={mats.telegraphOuterMat}>
            <ringGeometry args={[0.66, 0.74, 24]} />
          </mesh>
          <mesh ref={telegraphInnerRef} material={mats.telegraphInnerMat}>
            <ringGeometry args={[0.46, 0.53, 4]} />
          </mesh>
          <pointLight ref={telegraphLightRef} color="#c89b4b" intensity={4.0} distance={7} decay={2} />
        </group>

        {/* Fierce Claw-Rake Strike Arc */}
        <mesh
          ref={slashVfxRef}
          position={[0, 1.32, 0.78]}
          rotation={[Math.PI * 0.42, 0, 0]}
          material={mats.slashMat}
          visible={false}
        >
          <ringGeometry args={[0.6, 1.18, 18, 1, -Math.PI * 0.52, Math.PI * 1.04]} />
        </mesh>

        {/* Stagger / Broken Pale-Gold Sparks Orbiting Head */}
        <group ref={breakGroupRef} position={[0, 2.34, 0.04]} visible={false}>
          <mesh ref={breakRingRef} rotation={[Math.PI * 0.5, 0, 0]} material={mats.breakMat}>
            <ringGeometry args={[0.34, 0.4, 18]} />
          </mesh>
          {BREAK_SPARK_ANGLES.map((_, idx) => (
            <mesh
              key={idx}
              ref={(el) => {
                breakSparkRefs.current[idx] = el;
              }}
              material={mats.breakMat}
            >
              <octahedronGeometry args={[0.058, 0]} />
            </mesh>
          ))}
        </group>

        {/* Subtle Rising Spectral Grave-Mist Wisps at Base */}
        {MIST_WISP_ANGLES.map((_, idx) => (
          <mesh
            key={idx}
            ref={(el) => {
              mistWispRefs.current[idx] = el;
            }}
            material={mats.mistWispMat}
          >
            <octahedronGeometry args={[1, 0]} />
          </mesh>
        ))}
      </group>

      {/* Ombrier Veil Mark Sigil */}
      <group ref={veilMarkRef} position={[0, 2.48, 0]} visible={false}>
        <mesh material={mats.veilMarkMat}>
          <octahedronGeometry args={[0.12, 0]} />
        </mesh>
        <mesh rotation={[Math.PI * 0.5, 0, 0]} material={mats.veilMarkMat}>
          <ringGeometry args={[0.18, 0.23, 12]} />
        </mesh>
      </group>

      {/* Dissolve Death Cold Cyan Embers */}
      <group ref={dissolveGroupRef} visible={false}>
        {DISSOLVE_EMBER_ANGLES.map((_, idx) => (
          <mesh
            key={idx}
            ref={(el) => {
              emberRefs.current[idx] = el;
            }}
            material={mats.emberMat}
          >
            <octahedronGeometry args={[1, 0]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

export function WraithEntities() {
  const mode = useGameStore((s) => s.mode);
  const battleEnemies = useGameStore((s) => s.battle.enemies);

  return (
    <>
      {/* Exploration Lurking Barrow Wraith Guardian at the Spectral Breach Dolmen */}
      <AnnwnWraithRig modeKind="breach_guardian" battleIndex={-1} variant="barrow" />

      {/* Distinct Dark-Fantasy Battle Wraiths: Slot 0 = Hooded Barrow Wraith, Slot 1 = Translucent Drowned Revenant */}
      {mode === 'BATTLE' &&
        battleEnemies.map((enemy, idx) => (
          <AnnwnWraithRig
            key={enemy.id}
            modeKind="battle"
            battleIndex={idx}
            variant={enemy.slotIndex % 2 === 1 ? 'revenant' : 'barrow'}
          />
        ))}
    </>
  );
}
