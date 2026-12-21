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
const VERTEBRAE_Y = [1.74, 1.66, 1.58, 1.5, 1.42, 1.34, 1.26] as const;
const CLAW_FINGERS = [
  { x: -0.058, z: 0.01, rz: 0.36, len: 0.17 },
  { x: -0.029, z: 0.03, rz: 0.17, len: 0.21 },
  { x: 0.0, z: 0.04, rz: 0.0, len: 0.23 },
  { x: 0.029, z: 0.03, rz: -0.17, len: 0.2 },
  { x: 0.058, z: 0.01, rz: -0.36, len: 0.16 },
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

// ============================================================================
// CACHED 512px HAND-PAINTED UNDEAD TEXTURES (Decayed Bone & Burial Linen)
// ============================================================================
type WraithTexKind = 'burial_linen' | 'decayed_bone';
const wraithTexCache = new Map<WraithTexKind, THREE.Texture>();

function createPrng(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function getWraithPainterlyTexture(kind: WraithTexKind): THREE.Texture {
  const cached = wraithTexCache.get(kind);
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const fallback = new THREE.DataTexture(new Uint8Array([200, 204, 202, 255]), 1, 1, THREE.RGBAFormat);
    fallback.needsUpdate = true;
    wraithTexCache.set(kind, fallback);
    return fallback;
  }

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const rand = createPrng(kind === 'burial_linen' ? 7717 : 8821);
    ctx.fillStyle = kind === 'burial_linen' ? '#cfd4d2' : '#dedcd2';
    ctx.fillRect(0, 0, size, size);

    if (kind === 'burial_linen') {
      // Coarse grave-shroud weave + damp burial soil stains + ragged pen-and-ink crosshatch
      ctx.strokeStyle = 'rgba(18, 26, 28, 0.22)';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < size; i += 6) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + (rand() - 0.5) * 4, size);
        ctx.stroke();
        if (i % 12 === 0) {
          ctx.beginPath();
          ctx.moveTo(0, i);
          ctx.lineTo(size, i + (rand() - 0.5) * 5);
          ctx.stroke();
        }
      }
      // Damp grave-mold & ash patches
      for (let i = 0; i < 120; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 12 + rand() * 40;
        ctx.fillStyle = rand() > 0.45 ? 'rgba(12, 22, 24, 0.16)' : 'rgba(62, 118, 115, 0.12)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Vertical torn thread slits near lower hem
      ctx.strokeStyle = 'rgba(6, 10, 12, 0.58)';
      ctx.lineWidth = 2.2;
      for (let i = 0; i < 42; i++) {
        const x = rand() * size;
        const y = size * 0.52 + rand() * size * 0.45;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rand() - 0.5) * 14, y + 32 + rand() * 55);
        ctx.stroke();
      }
    } else {
      // Decayed skeletal bone: marrow striations, dark age fissures & grave moss stains
      for (let i = 0; i < 280; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const len = 18 + rand() * 64;
        ctx.strokeStyle = rand() > 0.4 ? 'rgba(26, 36, 36, 0.28)' : 'rgba(102, 148, 140, 0.22)';
        ctx.lineWidth = 1.0 + rand() * 1.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rand() - 0.5) * 10, y + len);
        ctx.stroke();
      }
      // Fine jagged fracture cracks
      ctx.strokeStyle = 'rgba(10, 14, 15, 0.52)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 28; i++) {
        let cx = rand() * size;
        let cy = rand() * size;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        for (let s = 0; s < 5; s++) {
          cx += (rand() - 0.5) * 24;
          cy += 8 + rand() * 18;
          ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  wraithTexCache.set(kind, tex);
  return tex;
}

interface ShroudStripData {
  geo: THREE.PlaneGeometry;
  restX: Float32Array;
  restY: Float32Array;
  restZ: Float32Array;
  vArr: Float32Array;
  count: number;
}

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
    const u = col / segX;
    const v = row / segY;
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

function buildWraithGeometries() {
  const shroudPts = [
    new THREE.Vector2(0.34, 0.24),
    new THREE.Vector2(0.24, 0.58),
    new THREE.Vector2(0.17, 0.96),
    new THREE.Vector2(0.22, 1.32),
    new THREE.Vector2(0.27, 1.66),
    new THREE.Vector2(0.16, 1.82),
    new THREE.Vector2(0.11, 1.88),
  ];
  const shroudGeo = new THREE.LatheGeometry(shroudPts, 12);
  shroudGeo.scale(1.06, 1.0, 0.78);
  shroudGeo.computeVertexNormals();

  const hoodPts = [
    new THREE.Vector2(0.178, -0.05),
    new THREE.Vector2(0.162, 0.04),
    new THREE.Vector2(0.156, 0.14),
    new THREE.Vector2(0.136, 0.24),
    new THREE.Vector2(0.088, 0.32),
    new THREE.Vector2(0.032, 0.37),
    new THREE.Vector2(0.004, 0.39),
  ];
  const hoodGeo = new THREE.LatheGeometry(hoodPts, 12);
  hoodGeo.scale(0.92, 1.0, 1.24);
  hoodGeo.computeVertexNormals();

  const revTorsoPts = [
    new THREE.Vector2(0.03, 0.38),
    new THREE.Vector2(0.11, 0.72),
    new THREE.Vector2(0.135, 1.02),
    new THREE.Vector2(0.175, 1.28),
    new THREE.Vector2(0.225, 1.56),
    new THREE.Vector2(0.165, 1.74),
    new THREE.Vector2(0.072, 1.82),
    new THREE.Vector2(0.068, 1.92),
  ];
  const revTorsoGeo = new THREE.LatheGeometry(revTorsoPts, 12);
  revTorsoGeo.scale(1.08, 1.0, 0.68);
  revTorsoGeo.computeVertexNormals();

  // Sharper sculpted anatomical skull cranium + hollow zygomatic taper
  const skullPts = [
    new THREE.Vector2(0.04, -0.06),
    new THREE.Vector2(0.062, 0.0),
    new THREE.Vector2(0.098, 0.085),
    new THREE.Vector2(0.09, 0.135),
    new THREE.Vector2(0.114, 0.175),
    new THREE.Vector2(0.106, 0.235),
    new THREE.Vector2(0.07, 0.285),
    new THREE.Vector2(0.01, 0.298),
  ];
  const skullGeo = new THREE.LatheGeometry(skullPts, 12);
  skullGeo.scale(0.88, 1.0, 1.08);
  skullGeo.computeVertexNormals();

  return { shroudGeo, hoodGeo, revTorsoGeo, skullGeo };
}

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
        float fresnel = pow(1.0 - ndv, 2.1);

        float drift = sin(vWorldPos.y * 10.5 - uTime * 3.4 + vWorldPos.x * 5.0) * 0.5 + 0.5;
        float wispBand = smoothstep(0.35, 0.92, drift) * 0.25;

        vec3 rimTarget = mix(uRimColor, vec3(0.86, 0.72, 0.36), uBreakMix);
        vec3 col = mix(uCoreColor, rimTarget, clamp(fresnel * 1.24 + wispBand, 0.0, 1.0));
        col = mix(col, vec3(0.88, 0.99, 0.98), clamp(uFlash, 0.0, 1.0));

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
    lungeSide: 0,
    simTime: 0,
    frameParity: 0,
  });

  const geos = useMemo(() => buildWraithGeometries(), []);
  const strips = useMemo(
    () =>
      SHROUD_STRIP_BASES.map((_, idx) =>
        buildTatteredStrip(
          isRevenant ? 0.14 : 0.2,
          isRevenant ? 0.8 + (idx % 2) * 0.16 : 0.88 + (idx % 2) * 0.14,
          isRevenant
        )
      ),
    [isRevenant]
  );

  const mats = useMemo(() => {
    const linenTex = getWraithPainterlyTexture('burial_linen');
    const boneTex = getWraithPainterlyTexture('decayed_bone');

    const cloak = createBdToonMaterial('#172225', {
      hatch: false,
      doubleSide: true,
      emissive: '#09181b',
      emissiveIntensity: 0.34,
      rimColor: '#5e8e90',
      rimStrength: 0.38,
      rimPower: 2.9,
      transparent: true,
      opacity: 0.96,
    });
    cloak.map = linenTex;
    cloak.bumpMap = linenTex;
    cloak.bumpScale = 0.03;

    const cloakDark = createBdToonMaterial('#0f1719', {
      hatch: false,
      doubleSide: true,
      transparent: true,
      opacity: 0.96,
    });
    cloakDark.map = linenTex;

    const innerVoid = createBdToonMaterial('#040708', {
      transparent: true,
      opacity: 0.98,
    });

    const boneTeal = createBdToonMaterial('#587d7d', {
      emissive: '#357875',
      emissiveIntensity: 0.46,
      transparent: true,
      opacity: 0.94,
    });
    boneTeal.map = boneTex;
    boneTeal.bumpMap = boneTex;
    boneTeal.bumpScale = 0.028;

    const eyes = new THREE.MeshBasicMaterial({ color: '#6ef7eb' });
    const claws = createBdToonMaterial('#293f42', {
      emissive: '#3f9993',
      emissiveIntensity: 0.48,
      transparent: true,
      opacity: 0.96,
    });
    claws.map = boneTex;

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

    const animateStrips = (simT: number, speedMul: number, ampMul: number) => {
      anim.frameParity = (anim.frameParity + 1) & 1;
      for (let s = 0; s < strips.length; s++) {
        const st = strips[s];
        const phase = SHROUD_STRIP_BASES[s].phase + battleIndex * 1.1;
        const posAttr = st.geo.attributes.position as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        for (let i = 0; i < st.count; i++) {
          const v = st.vArr[i];
          const v2 = v * v;
          const waveX = Math.sin(v * 5.6 - simT * 3.8 * speedMul + phase) * 0.15 * ampMul * v2;
          const waveZ = Math.cos(v * 4.8 - simT * 3.2 * speedMul + phase) * 0.17 * ampMul * v2;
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
    // MODE A: EXPLORATION DOLMEN GUARDIAN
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

      const echoOpacity = store.banishedWraiths ? 0.52 : 0.88;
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

      animateStrips(t, 0.9, 1.0);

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
    // MODE B: V4 FF7-CHOREOGRAPHED BATTLE WRAITHS
    // =========================================================================
    const battle = store.battle;
    const enemy = battle.enemies[battleIndex];
    if (store.mode !== 'BATTLE' || !battle.active || !enemy) {
      rootRef.current.visible = false;
      anim.wasDead = false;
      anim.deathElapsed = 0;
      anim.lungeDist = 0;
      anim.lungeSide = 0;
      return;
    }

    const rb = runtimeState.battle;
    const cin = rb.cinematic;
    const cinScale = cin
      ? cin.hitStopTimer > 0
        ? 0.04
        : Math.max(0.14, cin.timeScale || rb.slowMoFactor || 1)
      : Math.max(0.18, rb.slowMoFactor || 1);
    const effDt = dt * cinScale;
    anim.simTime += effDt;
    const st = anim.simTime;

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
      Boolean(
        telegraph && telegraph.active && telegraph.enemyIndex === battleIndex && !telegraph.beatResolved
      );
    const isStriking = eAnim === 'strike';
    const isBrokenOrStagger = enemy.broken || eAnim === 'stagger';
    const isActiveCinSwooper =
      Boolean(cin && cin.kind === 'enemy_lunge' && battleIndex === rb.activeEnemyIndex);

    // Physical arena swoop: translate directly by cinematic.enemyLungeFwd / Side during ENEMY_TELEGRAPH!
    const sinF = Math.sin(faceHeroYaw);
    const cosF = Math.cos(faceHeroYaw);
    let curX = baseX;
    let curZ = baseZ;

    if (isActiveCinSwooper && cin) {
      anim.lungeDist = cin.enemyLungeFwd;
      anim.lungeSide = cin.enemyLungeSide;
      // Swoop directly toward the hero along stage -fwd (= hero side) + lateral centering!
      curX = baseX - fwdX * cin.enemyLungeFwd + rightX * cin.enemyLungeSide;
      curZ = baseZ - fwdZ * cin.enemyLungeFwd + rightZ * cin.enemyLungeSide;
    } else {
      const hitKnockback = enemy.hitFlash > 0 ? -0.42 : 0;
      const targetLunge = isStriking ? 3.25 : isTelegraphing ? -0.35 : hitKnockback;
      anim.lungeDist = THREE.MathUtils.lerp(
        anim.lungeDist,
        targetLunge,
        Math.min(1, effDt * (isStriking ? 19 : 8))
      );
      anim.lungeSide = THREE.MathUtils.lerp(anim.lungeSide, 0, Math.min(1, effDt * 8));
      curX = baseX + sinF * anim.lungeDist;
      curZ = baseZ + cosF * anim.lungeDist;
    }

    const hitShakeX = enemy.hitFlash > 0 ? Math.sin(t * 72) * 0.14 : 0;
    curX += cosF * hitShakeX;
    curZ -= sinF * hitShakeX;
    const curY = getWalkableHeight(curX, curZ).height;

    rootRef.current.position.set(curX, curY, curZ);
    rootRef.current.rotation.y = faceHeroYaw;

    // Predatory dark-fantasy hovering sway & twisting gaunt shoulders
    const hoverBob = Math.sin(st * 2.3 + battleIndex * 2.2) * 0.11;
    let bodyY = 0.08 + hoverBob;
    let bodyPitch = 0.08 + Math.sin(st * 1.5 + battleIndex) * 0.04;
    let bodyRoll = Math.sin(st * 1.2 + battleIndex) * 0.045;
    let headPitch = 0.06;
    let headRoll = Math.sin(st * 0.9 + battleIndex) * 0.08;

    let lArmX = -0.34 + Math.sin(st * 2.4 + battleIndex) * 0.09;
    let lArmY = 0.16;
    let lArmZ = 0.26;
    let lForeX = -0.48;

    let rArmX = -0.34 + Math.cos(st * 2.4 + battleIndex) * 0.09;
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
      const prog =
        telegraph && telegraph.enemyIndex === battleIndex
          ? clamp01(telegraph.progress)
          : clamp01(anim.animElapsed / 0.85);
      const pStart = telegraph?.parryWindowStart ?? 0.7;
      const pEnd = telegraph?.parryWindowEnd ?? 0.85;
      const inParryZone = prog >= pStart && prog <= pEnd;

      // Swoops low & menacingly into hero's face with rearing skeletal claws!
      const swoopIntensity = clamp01(anim.lungeDist / 4.0);
      bodyY = 0.14 + prog * 0.22 - swoopIntensity * 0.08;
      bodyPitch = -0.1 - prog * 0.38 + swoopIntensity * 0.14;
      bodyRoll = Math.sin(t * 22) * 0.03 * prog;
      headPitch = -0.26 * prog;
      headRoll = 0;

      lArmX = -0.58 - prog * 1.55;
      lArmY = -0.25 - prog * 0.35;
      lArmZ = 0.42 + prog * 0.46;
      lForeX = -0.22 - prog * 0.36;

      rArmX = -0.58 - prog * 1.55;
      rArmY = 0.25 + prog * 0.35;
      rArmZ = -0.42 - prog * 0.46;
      rForeX = -0.22 - prog * 0.36;

      clawEmissiveHex = inParryZone ? 0xf2d988 : 0x7be6dc;
      clawEmissiveInt = inParryZone ? 2.8 : 1.15 + prog * 0.95;
      cloakEmissiveHex = inParryZone ? 0x264b4b : 0x102c30;
      cloakEmissiveInt = inParryZone ? 0.88 : 0.52;

      telegraphVisible = true;
      const convergeRatio = clamp01(prog / Math.max(0.1, pStart));
      const outerScale = THREE.MathUtils.lerp(1.65, 0.56, convergeRatio);
      const innerScale = inParryZone ? 0.64 + Math.sin(t * 48) * 0.1 : 0.55;

      if (telegraphOuterRef.current && telegraphInnerRef.current) {
        telegraphOuterRef.current.scale.setScalar(outerScale);
        telegraphOuterRef.current.rotation.z = t * 3.8;
        telegraphInnerRef.current.scale.setScalar(innerScale);
        telegraphInnerRef.current.rotation.z = -t * 5.2;
      }

      mats.telegraphOuterMat.color.setHex(inParryZone ? 0xfff0c2 : 0xc89b4b);
      mats.telegraphOuterMat.opacity = inParryZone ? 0.94 : 0.45 + convergeRatio * 0.38;
      mats.telegraphInnerMat.color.setHex(inParryZone ? 0xe8c468 : 0x6ef7eb);
      mats.telegraphInnerMat.opacity = inParryZone ? 0.94 : 0.52 + convergeRatio * 0.34;

      if (telegraphLightRef.current) {
        telegraphLightRef.current.intensity = inParryZone ? 6.5 : 2.2 + prog * 2.2;
        telegraphLightRef.current.color.setHex(inParryZone ? 0xe8c468 : 0x5ccbc2);
      }
    } else if (isStriking) {
      const sProg = clamp01(anim.animElapsed / 0.32);
      const snap = Math.sin(sProg * Math.PI);
      bodyY = 0.04;
      bodyPitch = 0.48;
      headPitch = -0.28;

      lArmX = 1.02;
      lArmY = 0.74;
      lArmZ = 0.1;
      lForeX = -0.18;

      rArmX = 1.02;
      rArmY = -0.74;
      rArmZ = -0.1;
      rForeX = -0.18;

      clawEmissiveHex = 0x8ef5ec;
      clawEmissiveInt = 2.4;
      slashOpacity = Math.max(0.24, snap * 0.88);
    } else if (isBrokenOrStagger) {
      bodyY = -0.14 + Math.sin(st * 3.0) * 0.035;
      bodyPitch = 0.46;
      bodyRoll = Math.sin(st * 20 + battleIndex) * 0.14;
      headPitch = 0.36;

      lArmX = 0.48;
      lArmZ = 0.1;
      lForeX = -0.14;

      rArmX = 0.48;
      rArmZ = -0.1;
      rForeX = -0.14;

      cloakEmissiveHex = 0x7a5c1b;
      cloakEmissiveInt = 0.72;
      clawEmissiveHex = 0xd9b566;
      clawEmissiveInt = 1.05;
    }

    // Violent recoil when struck or parried!
    if (enemy.hitFlash > 0) {
      cloakEmissiveHex = 0x9cf0e8;
      cloakEmissiveInt = 2.1;
      clawEmissiveHex = 0xffffff;
      clawEmissiveInt = 2.4;
      bodyPitch -= 0.34;
      headPitch -= 0.25;
      lArmX = -0.95;
      rArmX = -0.95;
    }

    mats.cloak.opacity = 0.96;
    mats.cloakDark.opacity = 0.96;
    mats.claws.opacity = 0.96;
    mats.cloak.emissive.setHex(cloakEmissiveHex);
    mats.cloak.emissiveIntensity = cloakEmissiveInt;
    mats.claws.emissive.setHex(clawEmissiveHex);
    mats.claws.emissiveIntensity = clawEmissiveInt;

    mats.revenantShader.uniforms.uTime.value = st;
    mats.revenantShader.uniforms.uOpacity.value = 0.88;
    mats.revenantShader.uniforms.uFlash.value = enemy.hitFlash > 0 ? 0.78 : isTelegraphing ? 0.25 : 0;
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

    animateStrips(
      st,
      isTelegraphing || isStriking ? 1.9 : 1.0,
      isTelegraphing || isStriking ? 1.6 : 1.0
    );

    mats.mistWispMat.opacity = isTelegraphing ? 0.55 : 0.34;
    for (let i = 0; i < MIST_WISP_ANGLES.length; i++) {
      const wisp = mistWispRefs.current[i];
      if (!wisp) continue;
      const cycle = (st * 0.48 + i * 0.17 + battleIndex * 0.31) % 1;
      const ang = MIST_WISP_ANGLES[i] + st * 0.75;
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
        reticleOuterRef.current.rotation.z = st * 1.0;
        reticleInnerRef.current.rotation.z = -st * 1.6;
      }
    }

    if (telegraphGroupRef.current) {
      telegraphGroupRef.current.visible = telegraphVisible;
    }
    if (slashVfxRef.current) {
      mats.slashMat.opacity = slashOpacity;
      slashVfxRef.current.visible = slashOpacity > 0.02;
      slashVfxRef.current.rotation.z = Math.sin(st * 18) * 0.24;
    }

    if (breakGroupRef.current && breakRingRef.current) {
      breakGroupRef.current.visible = isBrokenOrStagger;
      if (isBrokenOrStagger) {
        breakRingRef.current.rotation.z = st * 3.4;
        mats.breakMat.opacity = 0.65 + Math.sin(t * 14) * 0.22;
        for (let i = 0; i < BREAK_SPARK_ANGLES.length; i++) {
          const sp = breakSparkRefs.current[i];
          if (!sp) continue;
          const ang = BREAK_SPARK_ANGLES[i] + st * 2.8;
          const rad = 0.38 + Math.sin(st * 8 + i) * 0.05;
          sp.position.set(Math.cos(ang) * rad, Math.sin(st * 7 + i * 1.3) * 0.06, Math.sin(ang) * rad);
          sp.rotation.y = ang;
          sp.rotation.x = st * 5.0;
        }
      }
    }

    if (veilMarkRef.current) {
      veilMarkRef.current.visible = enemy.markedByVeil;
      if (enemy.markedByVeil) {
        veilMarkRef.current.rotation.y = st * 2.2;
        veilMarkRef.current.position.y = 2.48 + Math.sin(st * 4.0) * 0.06;
      }
    }
  });

  const limbMat = isRevenant ? mats.revenantShader : mats.cloakDark;
  const clawMat = isRevenant ? mats.revenantShader : mats.claws;
  const stripMat = isRevenant ? mats.revenantShader : mats.cloak;

  return (
    <group ref={rootRef} visible={false}>
      {/* Ground Targeting Reticle for Selected Battle Target */}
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
            {/* SLOT 0: HOODED SKELETAL BARROW WRAITH (hand-painted burial linen + decayed bone) */}
            <mesh geometry={geos.shroudGeo} material={mats.cloak} castShadow />
            <mesh geometry={geos.shroudGeo} scale={[1.028, 1.01, 1.028]} material={mats.outline} />

            <mesh position={[0, 1.32, -0.02]} material={mats.innerVoid}>
              <cylinderGeometry args={[0.19, 0.14, 0.9, 8]} />
            </mesh>

            {/* Exposed Decayed Bone Ribcage, Collarbones & Dorsal Spine Vertebrae */}
            <group position={[0, 0, 0.14]}>
              <mesh position={[0, 1.38, -0.01]} material={mats.boneTeal}>
                <boxGeometry args={[0.032, 0.44, 0.024]} />
              </mesh>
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
            {/* Protruding dorsal spinal vertebrae along back (-Z) */}
            {VERTEBRAE_Y.map((vy, idx) => (
              <mesh key={idx} position={[0, vy, -0.18]} rotation={[0.3, 0, 0]} material={mats.boneTeal}>
                <octahedronGeometry args={[0.026, 0]} />
              </mesh>
            ))}

            <mesh position={[0, 1.72, -0.02]} scale={[1.1, 1, 0.85]} material={mats.cloakDark} castShadow>
              <coneGeometry args={[0.38, 0.34, 10]} />
            </mesh>

            {/* DEEP TATTERED BURIAL HOOD + SCULPTED SKULL CHEEKBONES/JAW + TINY CYAN PINPRICK EYES */}
            <group ref={headRef} position={[0, 1.9, 0.06]}>
              <mesh geometry={geos.hoodGeo} position={[0, 0, -0.02]} material={mats.cloak} castShadow />
              <mesh
                geometry={geos.hoodGeo}
                position={[0, 0, -0.02]}
                scale={[1.035, 1.025, 1.035]}
                material={mats.outline}
              />
              <mesh position={[0, 0.24, -0.18]} rotation={[-0.95, 0, 0]} material={mats.cloak}>
                <coneGeometry args={[0.13, 0.32, 7]} />
              </mesh>
              <mesh position={[0, 0.13, 0.09]} material={mats.innerVoid}>
                <sphereGeometry args={[0.135, 9, 9]} />
              </mesh>
              {/* Sculpted skeletal cheekbones & articulated jaw inside shadow */}
              <mesh position={[-0.056, 0.11, 0.145]} material={mats.boneTeal}>
                <boxGeometry args={[0.032, 0.03, 0.04]} />
              </mesh>
              <mesh position={[0.056, 0.11, 0.145]} material={mats.boneTeal}>
                <boxGeometry args={[0.032, 0.03, 0.04]} />
              </mesh>
              <mesh position={[0, 0.028, 0.14]} material={mats.boneTeal}>
                <boxGeometry args={[0.072, 0.044, 0.052]} />
              </mesh>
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
            {/* SLOT 1: TRANSLUCENT DROWNED REVENANT (Fresnel rim + decayed skeletal core) */}
            <mesh geometry={geos.revTorsoGeo} material={mats.revenantShader} />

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
            {/* Glowing ghostly spinal vertebrae */}
            {VERTEBRAE_Y.map((vy, idx) => (
              <mesh key={idx} position={[0, vy, -0.11]} material={mats.boneTeal}>
                <octahedronGeometry args={[0.022, 0]} />
              </mesh>
            ))}

            {/* Sculpted Gaunt Skull Cranium, Jaw & Sunken Glowing Eye Sockets */}
            <group ref={headRef} position={[0, 1.9, 0.05]}>
              <mesh geometry={geos.skullGeo} material={mats.revenantShader} />
              <mesh position={[0, 0.01, 0.08]} material={mats.boneTeal}>
                <boxGeometry args={[0.068, 0.052, 0.06]} />
              </mesh>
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

        {/* VERTEX-ANIMATED FLUTTERING SHROUD STRIPS OR RISING KELP TENDRILS */}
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
      <AnnwnWraithRig modeKind="breach_guardian" battleIndex={-1} variant="barrow" />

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
