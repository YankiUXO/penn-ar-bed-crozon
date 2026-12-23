import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  getWalkableHeight,
  WAYSIDE_SITES,
  WORLD_LANDMARKS,
  type EnemyArchetypeId,
} from '../config/crozonWorld';
import { BARROW_PORTAL } from '../config/worldColliders';
import {
  type BattleEncounterKind,
  type BattleEnemyAnim,
  getBattleEnemySlotOffset,
  runtimeState,
  useGameStore,
} from '../state/gameStore';
import {
  getCharacterAction,
  loadCharacterModel,
  type CharacterModelId,
  type LoadedCharacterInstance,
} from './characterLoader';

const BATTLE_HALF_SPAN = 3.4;
const GUARDIAN_CULL_DIST_SQ = 95.0 * 95.0;

const BREAK_SPARK_ANGLES = [0, 1.047, 2.094, 3.142, 4.189, 5.236] as const;

const DISSOLVE_SHARD_CONFIGS = [
  { angle: 0.0, radMul: 1.0, yOff: 0.1, isBone: true },
  { angle: 0.52, radMul: 1.25, yOff: 0.35, isBone: false },
  { angle: 1.05, radMul: 0.85, yOff: 0.62, isBone: true },
  { angle: 1.57, radMul: 1.35, yOff: 0.25, isBone: false },
  { angle: 2.09, radMul: 0.95, yOff: 0.85, isBone: true },
  { angle: 2.62, radMul: 1.18, yOff: 0.48, isBone: false },
  { angle: 3.14, radMul: 1.05, yOff: 0.72, isBone: true },
  { angle: 3.67, radMul: 1.32, yOff: 0.18, isBone: false },
  { angle: 4.19, radMul: 0.9, yOff: 0.95, isBone: true },
  { angle: 4.71, radMul: 1.22, yOff: 0.42, isBone: false },
  { angle: 5.24, radMul: 1.1, yOff: 0.68, isBone: true },
  { angle: 5.76, radMul: 1.28, yOff: 0.3, isBone: false },
] as const;

interface RegionalStyle {
  colorTintHex: string | null;
  emissiveTintHex: string | null;
  mistOuterHex: string;
  mistInnerHex: string;
  scale0: number;
  scale1: number;
}

interface ArchetypeVisualSpec {
  modelId: CharacterModelId;
  colorTintHex: string | null;
  emissiveTintHex: string | null;
  mistOuterHex: string;
  mistInnerHex: string;
  scale: number;
}

const ARCHETYPE_VISUALS: Partial<Record<EnemyArchetypeId, ArchetypeVisualSpec>> = {
  hurleur_voile: {
    modelId: 'enemy_hurleur_voile',
    colorTintHex: null,
    emissiveTintHex: '#c474ff',
    mistOuterHex: '#5a3a82',
    mistInnerHex: '#b474ff',
    scale: 1.0,
  },
  garde_cairn: {
    modelId: 'enemy_garde_cairn',
    colorTintHex: null,
    emissiveTintHex: '#e8aa46',
    mistOuterHex: '#7a5f32',
    mistInnerHex: '#e8aa46',
    scale: 1.06,
  },
  lame_brume: {
    modelId: 'enemy_lame_brume',
    colorTintHex: null,
    emissiveTintHex: '#7df7ff',
    mistOuterHex: '#2f6f7a',
    mistInnerHex: '#7df7ff',
    scale: 0.98,
  },
};

const NEUTRAL_STYLE: RegionalStyle = {
  colorTintHex: null,
  emissiveTintHex: null,
  mistOuterHex: '#3a7a78',
  mistInnerHex: '#58a8a2',
  scale0: 1.0,
  scale1: 1.0,
};

function getRegionalStyle(kind: BattleEncounterKind): RegionalStyle {
  switch (kind) {
    case 'pen_hir':
      return {
        colorTintHex: '#9ae8ec',
        emissiveTintHex: '#3ce5df',
        mistOuterHex: '#2f828a',
        mistInnerHex: '#63e8e2',
        scale0: 1.08,
        scale1: 1.04,
      };
    case 'yeun_elez':
      return {
        colorTintHex: '#88d09e',
        emissiveTintHex: '#2ee08a',
        mistOuterHex: '#296e4c',
        mistInnerHex: '#4cd892',
        scale0: 1.1,
        scale1: 1.05,
      };
    case 'roch_ruz':
      return {
        colorTintHex: '#f2e0b2',
        emissiveTintHex: '#f2b24a',
        mistOuterHex: '#7d6636',
        mistInnerHex: '#d8b25a',
        scale0: 1.14,
        scale1: 1.08,
      };
    default:
      return NEUTRAL_STYLE;
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function shortestAngleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

function createPrng(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

// ============================================================================
// CACHED SEAMLESS ECTOPLASM NOISE TEXTURE (NoColorSpace linear mask)
// ============================================================================
let cachedEctoplasmTex: THREE.Texture | null = null;

function getEctoplasmNoiseTexture(): THREE.Texture {
  if (cachedEctoplasmTex) return cachedEctoplasmTex;

  if (typeof document === 'undefined') {
    const fallback = new THREE.DataTexture(new Uint8Array([196, 206, 204, 255]), 1, 1, THREE.RGBAFormat);
    fallback.wrapS = THREE.RepeatWrapping;
    fallback.wrapT = THREE.RepeatWrapping;
    fallback.colorSpace = THREE.NoColorSpace;
    fallback.needsUpdate = true;
    cachedEctoplasmTex = fallback;
    return fallback;
  }

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const rand = createPrng(61397);
    const G = 32;
    const gridA = new Float32Array(G * G);
    const gridB = new Float32Array(G * G);
    for (let i = 0; i < G * G; i++) {
      gridA[i] = rand();
      gridB[i] = rand();
    }

    const samplePeriodic = (grid: Float32Array, x: number, y: number, period: number): number => {
      const px = ((x % period) + period) % period;
      const py = ((y % period) + period) % period;
      const ix0 = Math.floor(px);
      const iy0 = Math.floor(py);
      const ix1 = (ix0 + 1) % period;
      const iy1 = (iy0 + 1) % period;
      const fx = px - ix0;
      const fy = py - iy0;
      const ux = fx * fx * (3 - 2 * fx);
      const uy = fy * fy * (3 - 2 * fy);
      const g0 = (ix0 & (G - 1)) + ((iy0 & (G - 1)) << 5);
      const g1 = (ix1 & (G - 1)) + ((iy0 & (G - 1)) << 5);
      const g2 = (ix0 & (G - 1)) + ((iy1 & (G - 1)) << 5);
      const g3 = (ix1 & (G - 1)) + ((iy1 & (G - 1)) << 5);
      const a = grid[g0] + (grid[g1] - grid[g0]) * ux;
      const b = grid[g2] + (grid[g3] - grid[g2]) * ux;
      return a + (b - a) * uy;
    };

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const wx = samplePeriodic(gridB, u * 4, v * 4, 4) - 0.5;
        const wy = samplePeriodic(gridA, u * 4 + 1.7, v * 4 + 2.9, 4) - 0.5;

        const f1 = samplePeriodic(gridA, (u + wx * 0.24) * 4, (v + wy * 0.24) * 4, 4);
        const f2 = samplePeriodic(gridA, (u + wx * 0.16) * 8, (v + wy * 0.16) * 8, 8);
        const smoke = clamp01(f1 * 0.62 + f2 * 0.38);

        const w1 = samplePeriodic(gridB, (u + wx * 0.2) * 8, (v + wy * 0.08) * 4, 8);
        const ridge = 1.0 - Math.abs(w1 * 2.0 - 1.0);
        const wisps = clamp01(ridge * ridge * 0.78 + f2 * 0.22);

        const idx = (y * size + x) * 4;
        data[idx] = Math.round(smoke * 255);
        data[idx + 1] = Math.round(wisps * 255);
        data[idx + 2] = Math.round(clamp01(smoke * 0.5 + wisps * 0.5) * 255);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  cachedEctoplasmTex = tex;
  return tex;
}

// ============================================================================
// VFX GEOMETRY HELPERS (Zero tiny sphere particles; guarded toNonIndexed)
// ============================================================================
function mergeNormalizedGeometries(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  let totalVerts = 0;

  for (let i = 0; i < geoms.length; i++) {
    const src = geoms[i];
    const g = src.index ? src.toNonIndexed() : src.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position as THREE.BufferAttribute;
    if (!g.attributes.uv) {
      const uvs = new Float32Array(pos.count * 2);
      for (let k = 0; k < pos.count; k++) {
        uvs[k * 2] = pos.getX(k) * 0.5 + 0.5;
        uvs[k * 2 + 1] = pos.getY(k) * 0.5 + 0.5;
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    }
    totalVerts += pos.count;
    prepared.push(g);
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let vOffset = 0;
  for (let i = 0; i < prepared.length; i++) {
    const g = prepared[i];
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const count = pos.count;
    for (let k = 0; k < count; k++) {
      const p3 = (vOffset + k) * 3;
      const p2 = (vOffset + k) * 2;
      positions[p3] = pos.getX(k);
      positions[p3 + 1] = pos.getY(k);
      positions[p3 + 2] = pos.getZ(k);
      normals[p3] = norm.getX(k);
      normals[p3 + 1] = norm.getY(k);
      normals[p3 + 2] = norm.getZ(k);
      uvs[p2] = uv.getX(k);
      uvs[p2 + 1] = uv.getY(k);
    }
    vOffset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return merged;
}

function buildMistVortexGeometry(): THREE.BufferGeometry {
  const segU = 24;
  const segV = 8;
  const cols = segU + 1;
  const rows = segV + 1;
  const positions = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const r = THREE.MathUtils.lerp(0.96, 0.36, v) + Math.sin(theta * 4 + v * 3) * 0.08 * (1 - v);
      const y = 0.04 + v * 0.84;
      const idx = iv * cols + iu;
      positions[idx * 3] = Math.sin(theta) * r;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = Math.cos(theta) * r;
      uvs[idx * 2] = u * 2.0;
      uvs[idx * 2 + 1] = v;
    }
  }

  const indices: number[] = [];
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = (iv + 1) * cols + iu;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildBattleVfxGeometries() {
  const mistVortexGeo = buildMistVortexGeometry();

  const buildLightningArc = (seed: number, archY: number, spanX: number): THREE.BufferGeometry => {
    const rand = createPrng(seed);
    const pts: THREE.Vector3[] = [];
    const segs = 10;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = THREE.MathUtils.lerp(-spanX, spanX, t);
      const mid = Math.sin(t * Math.PI);
      const y = archY * mid + (rand() - 0.5) * 0.18 * mid;
      const z = (rand() - 0.5) * 0.16 * mid;
      pts.push(new THREE.Vector3(x, y, z));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.012, 4, false);
  };
  const lightningArcGeos = [
    buildLightningArc(4111, 0.16, 0.48),
    buildLightningArc(7219, -0.14, 0.44),
    buildLightningArc(9317, 0.06, 0.52),
  ];

  const slashParts: THREE.BufferGeometry[] = [];
  for (let i = -1; i <= 1; i++) {
    const r = 0.94 + i * 0.14;
    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= 10; s++) {
      const a = THREE.MathUtils.lerp(-1.15, 1.15, s / 10);
      pts.push(new THREE.Vector3(Math.sin(a) * r, i * 0.06, Math.cos(a) * r - 0.42));
    }
    slashParts.push(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.026 - Math.abs(i) * 0.005, 4, false)
    );
  }
  const clawSlashArcGeo = mergeNormalizedGeometries(slashParts);
  slashParts.forEach((p) => p.dispose());

  const boneSplinterGeo = new THREE.OctahedronGeometry(0.068, 0);
  boneSplinterGeo.scale(0.38, 1.65, 0.48);
  boneSplinterGeo.computeVertexNormals();

  const spikeParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    const isLong = i % 2 === 0;
    const spikeLen = isLong ? 0.54 : 0.34;
    const spikeRad = isLong ? 0.056 : 0.038;
    const cone = new THREE.ConeGeometry(spikeRad, spikeLen, 4);
    cone.translate(0, 0.6 + spikeLen * 0.5, 0);
    cone.rotateZ(ang);
    spikeParts.push(cone);
  }
  const crimsonSpikesGeo = mergeNormalizedGeometries(spikeParts);
  spikeParts.forEach((p) => p.dispose());

  const bellShockwaveGeo = new THREE.TorusGeometry(0.95, 0.055, 8, 40);
  bellShockwaveGeo.rotateX(Math.PI * 0.5);

  return {
    mistVortexGeo,
    lightningArcGeos,
    clawSlashArcGeo,
    boneSplinterGeo,
    crimsonSpikesGeo,
    bellShockwaveGeo,
  };
}

function createGraveMistVortexShader(
  ectoplasmTex: THREE.Texture,
  tintHex: string,
  baseOpacity = 0.42
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uNoiseTex: { value: ectoplasmTex },
      uColor: { value: new THREE.Color(tintHex) },
      uOpacity: { value: baseOpacity },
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
      uniform sampler2D uNoiseTex;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        vec2 uv1 = vec2(vUv.x + uTime * 0.14, vUv.y * 1.2 - uTime * 0.22);
        vec2 uv2 = vec2(vUv.x * 1.5 - uTime * 0.1, vUv.y * 1.8 - uTime * 0.32);
        float s1 = texture2D(uNoiseTex, uv1).r;
        float s2 = texture2D(uNoiseTex, uv2).g;
        float mist = smoothstep(0.24, 0.82, s1 * 0.62 + s2 * 0.38);
        float vFade = sin(vUv.y * 3.14159) * (1.0 - vUv.y * 0.35);
        float alpha = mist * vFade * uOpacity;
        if (alpha < 0.015) discard;
        vec3 col = uColor * (0.8 + s2 * 0.45);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.78));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function variantToModelId(variant: 'barrow' | 'revenant' | 'boss'): CharacterModelId {
  if (variant === 'boss') return 'boss_sonneur_ys';
  if (variant === 'revenant') return 'enemy_ombre_ys';
  return 'enemy_spectre_voile';
}

function animToClipSpec(anim: BattleEnemyAnim): { clip: string; once: boolean } {
  switch (anim) {
    case 'windup':
      return { clip: 'Windup', once: false };
    case 'strike':
      return { clip: 'Strike', once: true };
    case 'hurt':
      return { clip: 'Hurt', once: true };
    case 'stagger':
      return { clip: 'Stagger', once: false };
    case 'roar':
      return { clip: 'Phase2Roar', once: true };
    case 'dead':
      return { clip: 'Death', once: true };
    case 'idle':
    default:
      return { clip: 'Idle', once: false };
  }
}

function applyRegionalMaterialOverrides(
  inst: LoadedCharacterInstance,
  colorTintHex: string | null,
  emissiveTintHex: string | null,
  tmpColor: THREE.Color
): void {
  if (colorTintHex) {
    tmpColor.set(colorTintHex);
    for (let i = 0; i < inst.baseColorRecords.length; i++) {
      const rec = inst.baseColorRecords[i];
      rec.material.color.copy(rec.baseColor).multiply(tmpColor);
    }
  } else {
    for (let i = 0; i < inst.baseColorRecords.length; i++) {
      const rec = inst.baseColorRecords[i];
      rec.material.color.copy(rec.baseColor);
    }
  }

  if (emissiveTintHex) {
    tmpColor.set(emissiveTintHex);
    for (let i = 0; i < inst.p2EmissiveRecords.length; i++) {
      const rec = inst.p2EmissiveRecords[i];
      rec.material.emissive.copy(tmpColor);
    }
  } else {
    for (let i = 0; i < inst.p2EmissiveRecords.length; i++) {
      const rec = inst.p2EmissiveRecords[i];
      rec.material.emissive.setHex(rec.baseEmissiveHex);
    }
  }
}

// ============================================================================
// RIGGED BATTLE ENEMY / BOSS (Blender 4.0 GLB + Full Battle VFX Hooks)
// ============================================================================
interface BattleWraithRigProps {
  battleIndex: number;
  slotIndex: number;
  variant: 'barrow' | 'revenant' | 'boss';
  encounterKind: BattleEncounterKind;
  archetypeId?: EnemyArchetypeId;
}

const BattleWraithRig: React.FC<BattleWraithRigProps> = ({
  battleIndex,
  slotIndex,
  variant,
  encounterKind,
  archetypeId,
}) => {
  const isBoss = variant === 'boss';
  const archetypeVisual =
    !isBoss && archetypeId ? ARCHETYPE_VISUALS[archetypeId] : undefined;
  const modelId = archetypeVisual ? archetypeVisual.modelId : variantToModelId(variant);
  const isRevenant = modelId === 'enemy_ombre_ys';
  const regional = useMemo(() => {
    const base = getRegionalStyle(encounterKind);
    if (!archetypeVisual) return base;
    return {
      colorTintHex: archetypeVisual.colorTintHex,
      emissiveTintHex: archetypeVisual.emissiveTintHex,
      mistOuterHex: archetypeVisual.mistOuterHex,
      mistInnerHex: archetypeVisual.mistInnerHex,
      scale0: archetypeVisual.scale,
      scale1: archetypeVisual.scale,
    };
  }, [encounterKind, archetypeVisual]);
  const baseScale = slotIndex % 2 === 1 ? regional.scale1 : regional.scale0;

  const [modelInst, setModelInst] = useState<LoadedCharacterInstance | null>(null);

  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const mistOuterRef = useRef<THREE.Mesh>(null);
  const mistInnerRef = useRef<THREE.Mesh>(null);

  const targetReticleRef = useRef<THREE.Group>(null);
  const reticleOuterRef = useRef<THREE.Mesh>(null);
  const reticleInnerRef = useRef<THREE.Mesh>(null);

  const telegraphGroupRef = useRef<THREE.Group>(null);
  const telegraphOuterRef = useRef<THREE.Mesh>(null);
  const telegraphInnerRef = useRef<THREE.Mesh>(null);
  const crimsonSpikesRef = useRef<THREE.Mesh>(null);
  const telegraphLightRef = useRef<THREE.PointLight>(null);

  const lightningGroupRef = useRef<THREE.Group>(null);
  const lightningArcRefs = useRef<(THREE.Mesh | null)[]>([]);

  const slashGroupRef = useRef<THREE.Group>(null);
  const slashLeftRef = useRef<THREE.Mesh>(null);
  const slashRightRef = useRef<THREE.Mesh>(null);

  const breakGroupRef = useRef<THREE.Group>(null);
  const breakRingRef = useRef<THREE.Mesh>(null);
  const breakSparkRefs = useRef<(THREE.Mesh | null)[]>([]);

  const veilMarkRef = useRef<THREE.Group>(null);
  const synergyShieldRef = useRef<THREE.Group>(null);
  const synergyGuardSigilRef = useRef<THREE.Group>(null);
  const synergyCairnRingRef = useRef<THREE.Mesh>(null);
  const synergyBolsterRef = useRef<THREE.Mesh>(null);
  const dissolveGroupRef = useRef<THREE.Group>(null);
  const dissolveShardRefs = useRef<(THREE.Mesh | null)[]>([]);

  const bossLightRef = useRef<THREE.PointLight>(null);
  const bossShockwaveRefs = useRef<(THREE.Mesh | null)[]>([]);

  const activeClipRef = useRef<string>('');
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);

  const tmpColorARef = useRef(new THREE.Color());
  const tmpColorBRef = useRef(new THREE.Color());
  const crimsonColorRef = useRef(new THREE.Color('#ff2a38'));
  const hitFlashColorRef = useRef(new THREE.Color('#a4fff8'));
  const staggerTintRef = useRef(new THREE.Color('#d8b25a'));
  const regionalEmissiveRef = useRef(new THREE.Color(regional.emissiveTintHex ?? '#4cf2df'));

  const animRef = useRef({
    lastAnim: 'idle' as BattleEnemyAnim,
    animElapsed: 0,
    deathElapsed: 0,
    wasDead: false,
    lungeDist: 0,
    lungeSide: 0,
    simTime: 0,
    bossPhase2Blend: 0,
    lastBossPhase: 1 as 1 | 2,
    phase2BurstTimer: 0,
    lastTelegraphCrimson: false,
    shockwaveTimer: 0,
  });

  const geos = useMemo(() => buildBattleVfxGeometries(), []);

  const mats = useMemo(() => {
    const noiseTex = getEctoplasmNoiseTexture();
    const mistOuter = createGraveMistVortexShader(
      noiseTex,
      isBoss ? '#2c6f74' : regional.mistOuterHex,
      0.42
    );
    const mistInner = createGraveMistVortexShader(
      noiseTex,
      isBoss ? '#4eb4b0' : regional.mistInnerHex,
      0.48
    );
    const reticleOuterMat = new THREE.MeshBasicMaterial({
      color: '#c89b4b',
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const reticleInnerMat = new THREE.MeshBasicMaterial({
      color: '#6ce8dc',
      transparent: true,
      opacity: 0.68,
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
    const crimsonSpikesMat = new THREE.MeshBasicMaterial({
      color: '#ff2e3b',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const lightningMat = new THREE.MeshBasicMaterial({
      color: '#c6fffb',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const slashMat = new THREE.MeshBasicMaterial({
      color: '#96fff6',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const breakMat = new THREE.MeshBasicMaterial({
      color: '#e0bc6a',
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const veilMarkMat = new THREE.MeshBasicMaterial({
      color: '#6ce8dc',
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const synergyWardMat = new THREE.MeshBasicMaterial({
      color: '#b48cff',
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const synergyGuardMat = new THREE.MeshBasicMaterial({
      color: '#e8aa46',
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const synergyBolsterMat = new THREE.MeshBasicMaterial({
      color: '#d988ff',
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const boneShardMat = new THREE.MeshBasicMaterial({
      color: '#c8ddd8',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const emberMat = new THREE.MeshBasicMaterial({
      color: '#7efaf0',
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const bossShockwaveMat = new THREE.MeshBasicMaterial({
      color: '#6ef7eb',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    return {
      mistOuter,
      mistInner,
      reticleOuterMat,
      reticleInnerMat,
      telegraphOuterMat,
      telegraphInnerMat,
      crimsonSpikesMat,
      lightningMat,
      slashMat,
      breakMat,
      veilMarkMat,
      synergyWardMat,
      synergyGuardMat,
      synergyBolsterMat,
      boneShardMat,
      emberMat,
      bossShockwaveMat,
    };
  }, [isBoss, regional.mistOuterHex, regional.mistInnerHex]);

  useEffect(() => {
    return () => {
      geos.mistVortexGeo.dispose();
      geos.lightningArcGeos.forEach((g) => g.dispose());
      geos.clawSlashArcGeo.dispose();
      geos.boneSplinterGeo.dispose();
      geos.crimsonSpikesGeo.dispose();
      geos.bellShockwaveGeo.dispose();
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [geos, mats]);

  // Load rigged Blender 4.0 GLB asynchronously
  useEffect(() => {
    let cancelled = false;
    let loaded: LoadedCharacterInstance | null = null;

    loadCharacterModel(modelId)
      .then((inst) => {
        if (cancelled) {
          inst.dispose();
          return;
        }
        loaded = inst;
        applyRegionalMaterialOverrides(
          inst,
          regional.colorTintHex,
          regional.emissiveTintHex,
          tmpColorARef.current
        );
        const idleAction =
          getCharacterAction(inst, 'Idle') ?? Object.values(inst.actions)[0] ?? null;
        if (idleAction) {
          idleAction.setLoop(THREE.LoopRepeat, Infinity);
          idleAction.reset().play();
          activeActionRef.current = idleAction;
          activeClipRef.current = 'Idle';
        }
        setModelInst(inst);
      })
      .catch((err) => {
        console.warn(`[WraithEntities] Failed to load ${modelId}.glb:`, err);
      });

    return () => {
      cancelled = true;
      activeActionRef.current = null;
      activeClipRef.current = '';
      if (loaded) loaded.dispose();
    };
  }, [modelId]);

  // Re-apply regional overrides cleanly if encounterKind changes on reused instance
  useEffect(() => {
    regionalEmissiveRef.current.set(regional.emissiveTintHex ?? '#4cf2df');
    if (modelInst) {
      applyRegionalMaterialOverrides(
        modelInst,
        regional.colorTintHex,
        regional.emissiveTintHex,
        tmpColorARef.current
      );
    }
  }, [modelInst, regional.colorTintHex, regional.emissiveTintHex]);

  const switchClip = (inst: LoadedCharacterInstance, targetAnim: BattleEnemyAnim) => {
    const spec = animToClipSpec(targetAnim);
    if (spec.clip === activeClipRef.current) return;
    const nextAction = getCharacterAction(inst, spec.clip, 'Idle');
    if (!nextAction) return;
    if (nextAction !== activeActionRef.current) {
      nextAction.stopFading();
      if (spec.once) {
        nextAction.setLoop(THREE.LoopOnce, 1);
        nextAction.clampWhenFinished = true;
      } else {
        nextAction.setLoop(THREE.LoopRepeat, Infinity);
        nextAction.clampWhenFinished = false;
      }
      nextAction.reset();
      nextAction.setEffectiveTimeScale(1);
      nextAction.setEffectiveWeight(1);
      nextAction.play();
      if (activeActionRef.current) {
        activeActionRef.current.crossFadeTo(nextAction, 0.18, true);
      }
      activeActionRef.current = nextAction;
    }
    activeClipRef.current = spec.clip;
  };

  useFrame(({ clock }, rawDelta) => {
    if (!rootRef.current) return;
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const store = useGameStore.getState();
    const battle = store.battle;
    const enemy = battle.enemies[battleIndex];
    const anim = animRef.current;

    if (store.mode !== 'BATTLE' || !battle.active || !enemy) {
      rootRef.current.visible = false;
      anim.wasDead = false;
      anim.deathElapsed = 0;
      anim.lungeDist = 0;
      anim.lungeSide = 0;
      anim.bossPhase2Blend = 0;
      anim.lastBossPhase = 1;
      anim.phase2BurstTimer = 0;
      anim.lastTelegraphCrimson = false;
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

    // Boss Phase-2 metamorphosis tracking
    const activeBossPhase: 1 | 2 = isBoss && battle.bossPhase === 2 ? 2 : 1;
    if (isBoss && activeBossPhase === 2 && anim.lastBossPhase !== 2) {
      anim.phase2BurstTimer = 1.55;
      anim.shockwaveTimer = 1.35;
    }
    anim.lastBossPhase = activeBossPhase;
    if (anim.phase2BurstTimer > 0) anim.phase2BurstTimer = Math.max(0, anim.phase2BurstTimer - dt);
    if (anim.shockwaveTimer > 0) anim.shockwaveTimer = Math.max(0, anim.shockwaveTimer - effDt);
    anim.bossPhase2Blend = THREE.MathUtils.lerp(
      anim.bossPhase2Blend,
      activeBossPhase === 2 ? 1.0 : 0.0,
      Math.min(1, dt * 2.2)
    );
    const p2 = isBoss ? anim.bossPhase2Blend : 0;

    const stageYaw = rb.stageYaw;
    const fwdX = -Math.sin(stageYaw);
    const fwdZ = -Math.cos(stageYaw);
    const rightX = Math.cos(stageYaw);
    const rightZ = -Math.sin(stageYaw);

    const heroX = rb.stageCenterX - fwdX * BATTLE_HALF_SPAN;
    const heroZ = rb.stageCenterZ - fwdZ * BATTLE_HALF_SPAN;

    const totalEnemies = Math.max(1, battle.enemies.length);
    const slotOff = getBattleEnemySlotOffset(enemy.slotIndex, totalEnemies);

    const baseX =
      rb.stageCenterX + fwdX * (BATTLE_HALF_SPAN + slotOff.depth) + rightX * slotOff.lateral;
    const baseZ =
      rb.stageCenterZ + fwdZ * (BATTLE_HALF_SPAN + slotOff.depth) + rightZ * slotOff.lateral;
    const baseY = getWalkableHeight(baseX, baseZ).height;
    const faceHeroYaw = Math.atan2(heroX - baseX, heroZ - baseZ);

    const eAnim: BattleEnemyAnim = rb.enemyAnims[battleIndex] ?? (enemy.alive ? 'idle' : 'dead');
    const isDead = !enemy.alive || eAnim === 'dead';

    // Update grave-mist vortex base (zero allocs)
    mats.mistOuter.uniforms.uTime.value = st * (1.0 + p2 * 0.72);
    mats.mistInner.uniforms.uTime.value = st * (1.0 + p2 * 0.72);
    if (isBoss) {
      mats.mistOuter.uniforms.uColor.value.setRGB(
        THREE.MathUtils.lerp(0.17, 0.58, p2),
        THREE.MathUtils.lerp(0.44, 0.14, p2),
        THREE.MathUtils.lerp(0.46, 0.2, p2)
      );
      mats.mistInner.uniforms.uColor.value.setRGB(
        THREE.MathUtils.lerp(0.31, 0.92, p2),
        THREE.MathUtils.lerp(0.7, 0.22, p2),
        THREE.MathUtils.lerp(0.69, 0.2, p2)
      );
    }
    if (mistOuterRef.current) mistOuterRef.current.rotation.y = st * (0.42 + p2 * 0.35);
    if (mistInnerRef.current) mistInnerRef.current.rotation.y = -st * (0.64 + p2 * 0.45);

    // -------------------------------------------------------------------------
    // DEATH CLIP + UPWARD SPIRAL BONE-AND-EMBER DISSOLUTION
    // -------------------------------------------------------------------------
    if (isDead) {
      if (!anim.wasDead) {
        anim.wasDead = true;
        anim.deathElapsed = 0;
      }
      anim.deathElapsed += effDt;
      const dProg = clamp01(anim.deathElapsed / 1.45);
      if (dProg >= 1) {
        rootRef.current.visible = false;
        return;
      }

      rootRef.current.visible = true;
      rootRef.current.position.set(baseX, baseY, baseZ);
      rootRef.current.rotation.y = faceHeroYaw + dProg * Math.PI * 0.85;

      if (modelInst) {
        switchClip(modelInst, 'dead');
        modelInst.mixer.update(effDt);
      }
      if (bodyRef.current) {
        bodyRef.current.visible = dProg < 0.82;
        const shrinkXZ = Math.max(0.12, 1.0 - Math.max(0, dProg - 0.35) * 1.4);
        bodyRef.current.scale.set(baseScale * shrinkXZ, baseScale, baseScale * shrinkXZ);
      }

      mats.mistOuter.uniforms.uOpacity.value = Math.max(0, (1 - dProg * 1.5) * 0.42);
      mats.mistInner.uniforms.uOpacity.value = Math.max(0, (1 - dProg * 1.5) * 0.48);
      mats.bossShockwaveMat.opacity = 0;
      if (bossLightRef.current) bossLightRef.current.intensity = Math.max(0, (1 - dProg * 1.6) * 4.5);

      if (targetReticleRef.current) targetReticleRef.current.visible = false;
      if (telegraphGroupRef.current) telegraphGroupRef.current.visible = false;
      if (lightningGroupRef.current) lightningGroupRef.current.visible = false;
      if (slashGroupRef.current) slashGroupRef.current.visible = false;
      if (breakGroupRef.current) breakGroupRef.current.visible = false;
      if (veilMarkRef.current) veilMarkRef.current.visible = false;
      if (synergyShieldRef.current) synergyShieldRef.current.visible = false;
      if (synergyGuardSigilRef.current) synergyGuardSigilRef.current.visible = false;
      if (synergyCairnRingRef.current) synergyCairnRingRef.current.visible = false;
      if (synergyBolsterRef.current) synergyBolsterRef.current.visible = false;

      if (dissolveGroupRef.current) {
        dissolveGroupRef.current.visible = true;
        mats.emberMat.color.setHex(isBoss && p2 > 0.35 ? 0xff4238 : 0x7efaf0);
        mats.emberMat.opacity = Math.max(0, (1 - dProg) * 0.95);
        mats.boneShardMat.opacity = Math.max(0, (1 - dProg * 1.15) * 0.92);
        for (let i = 0; i < DISSOLVE_SHARD_CONFIGS.length; i++) {
          const shard = dissolveShardRefs.current[i];
          if (!shard) continue;
          const cfg = DISSOLVE_SHARD_CONFIGS[i];
          const ang = cfg.angle + dProg * 4.4;
          const rad = 0.16 + dProg * (isBoss ? 2.25 : 1.75) * cfg.radMul;
          shard.position.set(
            Math.cos(ang) * rad,
            0.35 + cfg.yOff + dProg * (isBoss ? 3.4 : 2.85),
            Math.sin(ang) * rad
          );
          shard.rotation.set(dProg * 6.5 + i, ang, dProg * 5.2 - i);
          const sc = Math.max(0.01, (1 - dProg) * (cfg.isBone ? 1.45 : 1.15) * (isBoss ? 1.3 : 1.0));
          shard.scale.setScalar(sc);
        }
      }
      return;
    }

    // -------------------------------------------------------------------------
    // LIVING BATTLE ENEMY / BOSS
    // -------------------------------------------------------------------------
    anim.wasDead = false;
    anim.deathElapsed = 0;
    rootRef.current.visible = true;
    mats.mistOuter.uniforms.uOpacity.value = 0.42;
    mats.mistInner.uniforms.uOpacity.value = 0.48;
    if (dissolveGroupRef.current) dissolveGroupRef.current.visible = false;

    if (eAnim !== anim.lastAnim) {
      anim.lastAnim = eAnim;
      anim.animElapsed = 0;
      if (isBoss && (eAnim === 'strike' || eAnim === 'roar')) {
        anim.shockwaveTimer = 1.25;
      }
    }
    anim.animElapsed += effDt;

    const telegraph = battle.enemyTelegraph;
    const isMyTelegraph = Boolean(telegraph && telegraph.active && telegraph.enemyIndex === battleIndex);
    const isTelegraphing =
      eAnim === 'windup' || Boolean(isMyTelegraph && telegraph && !telegraph.beatResolved);
    const isCrimsonTelegraph = Boolean(
      isMyTelegraph && telegraph && telegraph.attackKind === 'crimson_unblockable'
    );
    if (isTelegraphing) {
      anim.lastTelegraphCrimson = isCrimsonTelegraph;
    } else if (eAnim === 'idle' || eAnim === 'stagger') {
      anim.lastTelegraphCrimson = false;
    }

    const isStriking = eAnim === 'strike';
    const isBrokenOrStagger = enemy.broken || eAnim === 'stagger';
    const isRoaring = isBoss && (eAnim === 'roar' || anim.phase2BurstTimer > 0.15);
    const isActiveCinSwooper = Boolean(
      cin &&
        (cin.kind === 'enemy_lunge' || cin.kind === 'parry_counter') &&
        battleIndex === rb.activeEnemyIndex
    );

    const sinF = Math.sin(faceHeroYaw);
    const cosF = Math.cos(faceHeroYaw);
    let curX = baseX;
    let curZ = baseZ;

    if (isActiveCinSwooper && cin) {
      anim.lungeDist = cin.enemyLungeFwd;
      anim.lungeSide = cin.enemyLungeSide;
      curX = baseX - fwdX * cin.enemyLungeFwd + rightX * cin.enemyLungeSide;
      curZ = baseZ - fwdZ * cin.enemyLungeFwd + rightZ * cin.enemyLungeSide;
    } else {
      const hitKnockback = enemy.hitFlash > 0 ? -0.42 : 0;
      const targetLunge = isStriking ? 3.25 : isTelegraphing ? -0.32 : hitKnockback;
      anim.lungeDist = THREE.MathUtils.lerp(
        anim.lungeDist,
        targetLunge,
        Math.min(1, effDt * (isStriking ? 19 : 8))
      );
      anim.lungeSide = THREE.MathUtils.lerp(anim.lungeSide, 0, Math.min(1, effDt * 8));
      curX = baseX + sinF * anim.lungeDist;
      curZ = baseZ + cosF * anim.lungeDist;
    }

    const hitShakeX = enemy.hitFlash > 0 ? Math.sin(t * 76) * 0.15 : 0;
    const p2QuakeX =
      isBoss && anim.phase2BurstTimer > 0
        ? Math.sin(t * 64) * 0.12 * clamp01(anim.phase2BurstTimer / 1.55)
        : 0;
    curX += cosF * (hitShakeX + p2QuakeX);
    curZ -= sinF * (hitShakeX + p2QuakeX);
    const curY = getWalkableHeight(curX, curZ).height;

    rootRef.current.position.set(curX, curY, curZ);
    rootRef.current.rotation.y = faceHeroYaw;

    // Drive embedded GLB animation clips
    if (modelInst) {
      const desiredAnim: BattleEnemyAnim = isRoaring
        ? 'roar'
        : isStriking
          ? 'strike'
          : isTelegraphing
            ? 'windup'
            : eAnim === 'hurt'
              ? 'hurt'
              : isBrokenOrStagger
                ? 'stagger'
                : 'idle';
      switchClip(modelInst, desiredAnim);
      modelInst.mixer.update(effDt);
    }

    // Subtle wrapper recoil pitch & hover breathing (never mutating bones!)
    if (bodyRef.current) {
      bodyRef.current.visible = true;
      const hoverY = Math.sin(st * (isBoss ? 1.5 : 2.1) + battleIndex * 2.1) * (isBoss ? 0.04 : 0.06);
      const recoilPitch = enemy.hitFlash > 0 ? -0.18 : 0;
      const recoilRoll = enemy.hitFlash > 0 ? (battleIndex === 0 ? -0.08 : 0.08) : 0;
      bodyRef.current.position.set(0, hoverY, 0);
      bodyRef.current.rotation.set(recoilPitch, 0, recoilRoll);
      bodyRef.current.scale.setScalar(baseScale);
    }

    // Update GLB materials: hit-flash recoil, Phase-2 molten crimson swap, regional/stagger tints
    if (modelInst) {
      const hitFlash = enemy.hitFlash > 0;
      if (hitFlash) {
        for (let i = 0; i < modelInst.hitFlashRecords.length; i++) {
          const rec = modelInst.hitFlashRecords[i];
          rec.material.emissive.copy(hitFlashColorRef.current);
          rec.material.emissiveIntensity = Math.max(rec.baseEmissiveIntensity + 1.4, 1.85);
        }
      } else {
        for (let i = 0; i < modelInst.hitFlashRecords.length; i++) {
          const rec = modelInst.hitFlashRecords[i];
          rec.material.emissive.setHex(rec.baseEmissiveHex);
          rec.material.emissiveIntensity = rec.baseEmissiveIntensity;
        }
        if (isBrokenOrStagger) {
          for (let i = 0; i < modelInst.hitFlashRecords.length; i++) {
            const rec = modelInst.hitFlashRecords[i];
            rec.material.emissive.lerp(staggerTintRef.current, 0.55);
            rec.material.emissiveIntensity = Math.max(rec.baseEmissiveIntensity, 0.42);
          }
        } else if (regional.emissiveTintHex) {
          for (let i = 0; i < modelInst.p2EmissiveRecords.length; i++) {
            const rec = modelInst.p2EmissiveRecords[i];
            rec.material.emissive.copy(regionalEmissiveRef.current);
            rec.material.emissiveIntensity = Math.max(rec.baseEmissiveIntensity, 1.35);
          }
        }
        // Boss Phase-2 molten crimson emissive swap (plus crimson unblockable telegraph pulse)
        if (isBoss) {
          const crimsonMix = isCrimsonTelegraph ? 1.0 : p2;
          if (crimsonMix > 0.01) {
            const pulse = 0.88 + Math.sin(t * (9.5 + p2 * 7.5)) * 0.16;
            for (let i = 0; i < modelInst.p2EmissiveRecords.length; i++) {
              const rec = modelInst.p2EmissiveRecords[i];
              tmpColorARef.current.setHex(rec.baseEmissiveHex);
              tmpColorBRef.current.copy(crimsonColorRef.current);
              rec.material.emissive.copy(tmpColorARef.current).lerp(tmpColorBRef.current, crimsonMix);
              rec.material.emissiveIntensity =
                (Math.max(rec.baseEmissiveIntensity, 1.0) + crimsonMix * 1.45 + (isRoaring ? 0.65 : 0)) *
                pulse;
            }
          }
        } else if (isTelegraphing && isCrimsonTelegraph) {
          for (let i = 0; i < modelInst.p2EmissiveRecords.length; i++) {
            const rec = modelInst.p2EmissiveRecords[i];
            rec.material.emissive.copy(crimsonColorRef.current);
            rec.material.emissiveIntensity = 2.6;
          }
        }
      }
    }

    // Boss crimson lantern / furnace light & acoustic bell-toll shockwave rings
    if (isBoss) {
      const useCrimson = isCrimsonTelegraph ? 1.0 : p2;
      const flamePulse = 0.88 + Math.sin(t * (9.5 + p2 * 7.5)) * 0.16;
      if (bossLightRef.current) {
        bossLightRef.current.intensity = (2.8 + useCrimson * 4.4 + (isRoaring ? 2.5 : 0)) * flamePulse;
        bossLightRef.current.color.setRGB(
          THREE.MathUtils.lerp(0.28, 1.0, useCrimson),
          THREE.MathUtils.lerp(0.95, 0.16, useCrimson),
          THREE.MathUtils.lerp(0.9, 0.22, useCrimson)
        );
      }

      if (p2 > 0.5 && isTelegraphing && anim.shockwaveTimer <= 0.05) {
        anim.shockwaveTimer = 0.9;
      }

      const swActive = anim.shockwaveTimer > 0;
      if (swActive) {
        const swProg = 1.0 - clamp01(anim.shockwaveTimer / 1.25);
        mats.bossShockwaveMat.color.setHex(isCrimsonTelegraph || p2 > 0.35 ? 0xff2a38 : 0x76fff4);
        mats.bossShockwaveMat.opacity = Math.max(0, (1.0 - swProg) * 0.92);
        for (let i = 0; i < 2; i++) {
          const sw = bossShockwaveRefs.current[i];
          if (!sw) continue;
          const localP = clamp01((swProg - i * 0.18) / 0.82);
          sw.visible = localP > 0.01 && localP < 0.99;
          const ringScale = 0.65 + localP * 4.2;
          sw.scale.set(ringScale, 1.0, ringScale);
          sw.position.y = 0.45 + (1 - localP) * 0.65;
        }
      } else {
        mats.bossShockwaveMat.opacity = 0;
        for (let i = 0; i < 2; i++) {
          const sw = bossShockwaveRefs.current[i];
          if (sw) sw.visible = false;
        }
      }
    }

    // Selected ground target reticle
    if (targetReticleRef.current && reticleOuterRef.current && reticleInnerRef.current) {
      const isSelected = battle.selectedTargetIndex === battleIndex && enemy.alive;
      targetReticleRef.current.visible = isSelected;
      if (isSelected) {
        const pulse = (isBoss ? 1.38 : 1.0) * (1 + Math.sin(t * 4.6) * 0.045);
        targetReticleRef.current.scale.setScalar(pulse);
        reticleOuterRef.current.rotation.z = st * 1.0;
        reticleInnerRef.current.rotation.z = -st * 1.6;
      }
    }

    // Color-coded Defense Telegraph Halo + 12 Jagged Crimson Spikes + Runic Lightning
    let telegraphVisible = false;
    let crimsonSpikesOp = 0;
    let lightningOpacity = 0;
    let lightningHex = 0xc6fffb;
    let slashOpacity = 0;

    if (isTelegraphing) {
      const prog =
        telegraph && telegraph.enemyIndex === battleIndex
          ? clamp01(telegraph.progress)
          : clamp01(anim.animElapsed / 0.85);
      const pStart = telegraph?.parryWindowStart ?? 0.7;
      const pEnd = telegraph?.parryWindowEnd ?? 0.85;
      const dStart = telegraph?.dodgeWindowStart ?? 0.56;
      const dEnd = telegraph?.dodgeWindowEnd ?? 0.85;
      const inParryZone = prog >= pStart && prog <= pEnd;
      const inDodgeZone = prog >= dStart && prog <= dEnd;
      const isFeintStutter = Boolean(isMyTelegraph && telegraph && telegraph.feintStutterActive);

      telegraphVisible = true;
      const convergeRatio = clamp01(prog / Math.max(0.1, isCrimsonTelegraph ? dStart : pStart));
      const feintPulse = isFeintStutter ? 0.5 + 0.5 * Math.sin(t * 36) : 0;
      const outerScale =
        THREE.MathUtils.lerp(1.75, 0.56, convergeRatio) + (isFeintStutter ? feintPulse * 0.22 : 0);
      const inDangerFlash = isCrimsonTelegraph ? inDodgeZone : inParryZone;
      const innerScale = isFeintStutter
        ? 0.62 + feintPulse * 0.16
        : inDangerFlash
          ? 0.66 + Math.sin(t * 50) * 0.12
          : 0.56;

      if (telegraphOuterRef.current && telegraphInnerRef.current) {
        telegraphOuterRef.current.scale.setScalar(outerScale);
        telegraphOuterRef.current.rotation.z = t * (isFeintStutter ? 1.8 : isCrimsonTelegraph ? 5.6 : 3.8);
        telegraphInnerRef.current.scale.setScalar(innerScale);
        telegraphInnerRef.current.rotation.z = -t * (isFeintStutter ? 2.4 : isCrimsonTelegraph ? 7.2 : 5.2);
      }

      if (isFeintStutter) {
        crimsonSpikesOp = isCrimsonTelegraph ? 0.42 + feintPulse * 0.3 : 0;
        if (crimsonSpikesRef.current && isCrimsonTelegraph) {
          crimsonSpikesRef.current.scale.setScalar(1.08 + feintPulse * 0.16);
          crimsonSpikesRef.current.rotation.z = -t * 1.9;
        }
        mats.telegraphOuterMat.color.setHex(feintPulse > 0.55 ? 0xfcd34d : 0xf59e0b);
        mats.telegraphOuterMat.opacity = 0.78 + feintPulse * 0.2;
        mats.telegraphInnerMat.color.setHex(0xf59e0b);
        mats.telegraphInnerMat.opacity = 0.85 + feintPulse * 0.13;
        if (isCrimsonTelegraph) {
          mats.crimsonSpikesMat.color.setHex(0xf59e0b);
        }
        if (telegraphLightRef.current) {
          telegraphLightRef.current.intensity = 5.4 + feintPulse * 3.8;
          telegraphLightRef.current.color.setHex(0xf59e0b);
        }
        lightningOpacity = 0.78 + feintPulse * 0.2;
        lightningHex = 0xf59e0b;
      } else if (isCrimsonTelegraph) {
        crimsonSpikesOp = inDodgeZone ? 0.98 : 0.58 + convergeRatio * 0.38;
        if (crimsonSpikesRef.current) {
          const spikeScale =
            THREE.MathUtils.lerp(1.55, 0.78, convergeRatio) +
            (inDodgeZone ? Math.sin(t * 52) * 0.12 : 0);
          crimsonSpikesRef.current.scale.setScalar(spikeScale);
          crimsonSpikesRef.current.rotation.z = -t * 4.8;
        }
        mats.telegraphOuterMat.color.setHex(inDodgeZone ? 0xff707a : 0xff2e3b);
        mats.telegraphOuterMat.opacity = inDodgeZone ? 0.98 : 0.62 + convergeRatio * 0.34;
        mats.telegraphInnerMat.color.setHex(inDodgeZone ? 0xffd2d6 : 0xff1e2d);
        mats.telegraphInnerMat.opacity = inDodgeZone ? 0.98 : 0.66 + convergeRatio * 0.32;
        mats.crimsonSpikesMat.color.setHex(inDodgeZone ? 0xff626c : 0xff2434);
        if (telegraphLightRef.current) {
          telegraphLightRef.current.intensity = inDodgeZone ? 8.4 : 3.6 + prog * 3.4;
          telegraphLightRef.current.color.setHex(0xff2436);
        }
        lightningOpacity = inDodgeZone
          ? 0.98
          : clamp01((prog - 0.08) * 1.4) * (0.65 + (Math.sin(t * 62) > 0 ? 0.34 : 0.08));
        lightningHex = inDodgeZone ? 0xff8a92 : 0xff2e3b;
      } else {
        mats.telegraphOuterMat.color.setHex(inParryZone ? 0xfff0c2 : 0xc89b4b);
        mats.telegraphOuterMat.opacity = inParryZone ? 0.96 : 0.48 + convergeRatio * 0.4;
        mats.telegraphInnerMat.color.setHex(inParryZone ? 0xe8c468 : 0x6ef7eb);
        mats.telegraphInnerMat.opacity = inParryZone ? 0.96 : 0.54 + convergeRatio * 0.36;
        if (telegraphLightRef.current) {
          telegraphLightRef.current.intensity = inParryZone ? 6.8 : 2.4 + prog * 2.4;
          telegraphLightRef.current.color.setHex(inParryZone ? 0xe8c468 : 0x6ce8dc);
        }
        lightningOpacity = inParryZone
          ? 0.95
          : clamp01((prog - 0.12) * 1.35) * (0.55 + (Math.sin(t * 58) > 0 ? 0.38 : 0.08));
        lightningHex = inParryZone ? 0xfff0b0 : 0xc2fffb;
      }
    } else if (isStriking) {
      const sProg = clamp01(anim.animElapsed / 0.36);
      slashOpacity = Math.max(0.28, Math.sin(sProg * Math.PI) * 0.96);
    }

    if (telegraphGroupRef.current) telegraphGroupRef.current.visible = telegraphVisible;
    if (crimsonSpikesRef.current) {
      crimsonSpikesRef.current.visible = telegraphVisible && crimsonSpikesOp > 0.02;
      mats.crimsonSpikesMat.opacity = crimsonSpikesOp;
    }

    if (lightningGroupRef.current) {
      lightningGroupRef.current.visible = lightningOpacity > 0.03;
      if (lightningOpacity > 0.03) {
        mats.lightningMat.opacity = lightningOpacity;
        mats.lightningMat.color.setHex(lightningHex);
        for (let i = 0; i < lightningArcRefs.current.length; i++) {
          const arc = lightningArcRefs.current[i];
          if (!arc) continue;
          arc.rotation.z = Math.sin(t * (38 + i * 13) + i * 2.1) * 0.45;
          arc.rotation.x = Math.cos(t * (32 + i * 11) + i) * 0.35;
          const jitterScale = (isBoss ? 1.35 : 0.85) + Math.abs(Math.sin(t * (45 + i * 17))) * 0.4;
          arc.scale.set((isBoss ? 1.45 : 1.0) + i * 0.08, jitterScale, jitterScale);
        }
      }
    }

    if (slashGroupRef.current) {
      mats.slashMat.color.setHex(anim.lastTelegraphCrimson ? 0xff3b46 : 0x96fff6);
      mats.slashMat.opacity = slashOpacity;
      slashGroupRef.current.visible = slashOpacity > 0.02;
      if (slashOpacity > 0.02) {
        const sTwist = Math.sin(st * 19) * 0.16;
        if (slashLeftRef.current) slashLeftRef.current.rotation.set(0.32, 0, 0.56 + sTwist);
        if (slashRightRef.current) slashRightRef.current.rotation.set(0.32, 0, -0.56 - sTwist);
      }
    }

    // Stagger / Broken antique-gold halo + octahedron sparks
    if (breakGroupRef.current && breakRingRef.current) {
      breakGroupRef.current.visible = isBrokenOrStagger;
      if (isBrokenOrStagger) {
        breakRingRef.current.rotation.z = st * 3.5;
        mats.breakMat.opacity = 0.68 + Math.sin(t * 14) * 0.22;
        for (let i = 0; i < BREAK_SPARK_ANGLES.length; i++) {
          const sp = breakSparkRefs.current[i];
          if (!sp) continue;
          const ang = BREAK_SPARK_ANGLES[i] + st * 2.9;
          const rad = (isBoss ? 0.58 : 0.4) + Math.sin(st * 8 + i) * 0.06;
          sp.position.set(
            Math.cos(ang) * rad,
            Math.sin(st * 7 + i * 1.3) * 0.07,
            Math.sin(ang) * rad
          );
          sp.rotation.y = ang;
          sp.rotation.x = st * 5.2;
        }
      }
    }

    // Ombrier Veil Mark sigil
    if (veilMarkRef.current) {
      veilMarkRef.current.visible = enemy.markedByVeil;
      if (enemy.markedByVeil) {
        veilMarkRef.current.rotation.y = st * 2.2;
        veilMarkRef.current.position.y =
          (isBoss ? 3.55 : isRevenant ? 2.68 : 2.74) * baseScale + Math.sin(st * 4.0) * 0.06;
      }
    }

    // V15 Diegetic BD Synergy Visual Cues (zero spheres, zero allocations)
    if (synergyShieldRef.current) {
      const hasWard = enemy.shieldHp > 0;
      synergyShieldRef.current.visible = hasWard;
      if (hasWard) {
        synergyShieldRef.current.rotation.y = st * 1.45;
        synergyShieldRef.current.position.y = (isBoss ? 1.55 : 1.18) * baseScale + Math.sin(st * 2.8) * 0.04;
        mats.synergyWardMat.opacity = 0.52 + Math.sin(t * 4.2 + battleIndex) * 0.16;
      }
    }
    if (synergyGuardSigilRef.current) {
      const isGuarded = Boolean(enemy.guardedById);
      synergyGuardSigilRef.current.visible = isGuarded;
      if (isGuarded) {
        const pulse = 1.0 + Math.sin(t * 4.6) * 0.06;
        synergyGuardSigilRef.current.scale.setScalar(pulse);
        synergyGuardSigilRef.current.rotation.z = Math.sin(st * 1.8) * 0.12;
        mats.synergyGuardMat.opacity = 0.68 + Math.sin(t * 5.2) * 0.14;
      }
    }
    if (synergyCairnRingRef.current) {
      const isGuarding = Boolean(enemy.guardingAllyId) && !isBrokenOrStagger;
      synergyCairnRingRef.current.visible = isGuarding;
      if (isGuarding) {
        synergyCairnRingRef.current.rotation.z = -st * 0.9;
        const pulse = 1.0 + Math.sin(t * 3.8) * 0.04;
        synergyCairnRingRef.current.scale.setScalar(pulse);
      }
    }
    if (synergyBolsterRef.current) {
      const isBolstered = enemy.bolsteredTurns > 0;
      synergyBolsterRef.current.visible = isBolstered;
      if (isBolstered) {
        synergyBolsterRef.current.rotation.z = st * 2.1;
        synergyBolsterRef.current.position.y = (isBoss ? 2.55 : 1.92) * baseScale + Math.sin(st * 3.6) * 0.05;
        mats.synergyBolsterMat.opacity = 0.56 + Math.sin(t * 6.0 + battleIndex) * 0.2;
      }
    }
  });

  const topY = (isBoss ? 3.38 : isRevenant ? 2.48 : 2.58) * baseScale;

  return (
    <group ref={rootRef} visible={false}>
      {/* Ground Targeting Reticle */}
      <group ref={targetReticleRef} position={[0, 0.06, 0]} visible={false}>
        <mesh ref={reticleOuterRef} rotation={[-Math.PI * 0.5, 0, 0]} material={mats.reticleOuterMat}>
          <ringGeometry args={[0.88, 0.99, 24]} />
        </mesh>
        <mesh ref={reticleInnerRef} position={[0, 0.015, 0]} rotation={[-Math.PI * 0.5, 0, 0]} material={mats.reticleInnerMat}>
          <ringGeometry args={[0.62, 0.7, 6]} />
        </mesh>
      </group>

      {/* V15 Garde-Cairn Grounded Amber Stance Ring (active interception) */}
      <mesh
        ref={synergyCairnRingRef}
        position={[0, 0.08, 0]}
        rotation={[-Math.PI * 0.5, 0, 0]}
        material={mats.synergyGuardMat}
        visible={false}
        renderOrder={2}
      >
        <ringGeometry args={[1.04, 1.18, 6]} />
      </mesh>

      {/* Swirling grave-mist base vortex (no tiny floating spheres) */}
      <mesh
        ref={mistOuterRef}
        geometry={geos.mistVortexGeo}
        scale={isBoss ? [1.54, 1.38, 1.54] : [baseScale, baseScale, baseScale]}
        material={mats.mistOuter}
        renderOrder={1}
      />
      <mesh
        ref={mistInnerRef}
        geometry={geos.mistVortexGeo}
        scale={isBoss ? [1.08, 1.72, 1.08] : [0.7 * baseScale, 1.25 * baseScale, 0.7 * baseScale]}
        material={mats.mistInner}
        renderOrder={1}
      />

      {/* Rigged Blender 4.0 SkinnedMesh Body */}
      <group ref={bodyRef} scale={[baseScale, baseScale, baseScale]}>
        {modelInst && <primitive object={modelInst.root} />}
      </group>

      {/* Boss Phase-2 Crimson/Cyan PointLight & Acoustic Shockwave Rings */}
      {isBoss && (
        <>
          <pointLight
            ref={bossLightRef}
            position={[0, 2.25, 0.42]}
            color="#48f5e6"
            intensity={3.0}
            distance={9.5}
            decay={2}
          />
          {[0, 1].map((idx) => (
            <mesh
              key={idx}
              ref={(el) => {
                bossShockwaveRefs.current[idx] = el;
              }}
              geometry={geos.bellShockwaveGeo}
              position={[0, 0.8, 0]}
              material={mats.bossShockwaveMat}
              visible={false}
              renderOrder={4}
            />
          ))}
        </>
      )}

      {/* Windup Runic Lightning Arcs */}
      <group
        ref={lightningGroupRef}
        position={[0, (isBoss ? 2.15 : 1.62) * baseScale, isBoss ? 0.82 : 0.58]}
        visible={false}
      >
        {geos.lightningArcGeos.map((arcGeo, idx) => (
          <mesh
            key={idx}
            ref={(el) => {
              lightningArcRefs.current[idx] = el;
            }}
            geometry={arcGeo}
            material={mats.lightningMat}
            renderOrder={4}
          />
        ))}
      </group>

      {/* Color-Coded Defense Telegraph Halo (Gold-Cyan vs Blazing Crimson + 12 Jagged Rupture Spikes) */}
      <group
        ref={telegraphGroupRef}
        position={[0, (isBoss ? 2.12 : 1.56) * baseScale, isBoss ? 0.96 : 0.7]}
        scale={isBoss ? [1.32, 1.32, 1.32] : [1, 1, 1]}
        visible={false}
      >
        <mesh ref={telegraphOuterRef} material={mats.telegraphOuterMat} renderOrder={4}>
          <ringGeometry args={[0.68, 0.77, 24]} />
        </mesh>
        <mesh ref={telegraphInnerRef} material={mats.telegraphInnerMat} renderOrder={4}>
          <ringGeometry args={[0.47, 0.54, 4]} />
        </mesh>
        <mesh
          ref={crimsonSpikesRef}
          geometry={geos.crimsonSpikesGeo}
          material={mats.crimsonSpikesMat}
          visible={false}
          renderOrder={4}
        />
        <pointLight ref={telegraphLightRef} color="#c89b4b" intensity={4.0} distance={8.5} decay={2} />
      </group>

      {/* Dual Crossed Strike Slash Arcs */}
      <group
        ref={slashGroupRef}
        position={[0, (isBoss ? 1.85 : 1.44) * baseScale, isBoss ? 0.98 : 0.74]}
        scale={isBoss ? [1.42, 1.42, 1.42] : [1, 1, 1]}
        visible={false}
      >
        <mesh ref={slashLeftRef} geometry={geos.clawSlashArcGeo} rotation={[0.32, 0, 0.56]} material={mats.slashMat} renderOrder={4} />
        <mesh ref={slashRightRef} geometry={geos.clawSlashArcGeo} rotation={[0.32, 0, -0.56]} material={mats.slashMat} renderOrder={4} />
      </group>

      {/* Stagger / Broken Antique-Gold Halo & Octahedron Sparks */}
      <group ref={breakGroupRef} position={[0, topY, 0.1]} visible={false}>
        <mesh ref={breakRingRef} rotation={[Math.PI * 0.5, 0, 0]} material={mats.breakMat}>
          <ringGeometry args={isBoss ? [0.52, 0.62, 22] : [0.36, 0.43, 18]} />
        </mesh>
        {BREAK_SPARK_ANGLES.map((_, idx) => (
          <mesh
            key={idx}
            ref={(el) => {
              breakSparkRefs.current[idx] = el;
            }}
            material={mats.breakMat}
          >
            <octahedronGeometry args={[isBoss ? 0.082 : 0.062, 0]} />
          </mesh>
        ))}
      </group>

      {/* Ombrier Veil Mark Sigil */}
      <group ref={veilMarkRef} position={[0, topY + 0.18, 0]} visible={false}>
        <mesh material={mats.veilMarkMat}>
          <octahedronGeometry args={[0.13, 0]} />
        </mesh>
        <mesh rotation={[Math.PI * 0.5, 0, 0]} material={mats.veilMarkMat}>
          <ringGeometry args={[0.19, 0.25, 12]} />
        </mesh>
      </group>

      {/* V15 Hurleur Spectral Ward Hex Ring (enemy.shieldHp > 0) */}
      <group ref={synergyShieldRef} position={[0, 1.18 * baseScale, 0]} visible={false}>
        <mesh rotation={[Math.PI * 0.5, 0, 0]} material={mats.synergyWardMat} renderOrder={3}>
          <ringGeometry args={isBoss ? [0.95, 1.08, 6] : [0.72, 0.82, 6]} />
        </mesh>
        <mesh rotation={[Math.PI * 0.5, 0.24, Math.PI / 6]} material={mats.synergyWardMat} renderOrder={3}>
          <ringGeometry args={isBoss ? [0.82, 0.9, 6] : [0.58, 0.65, 6]} />
        </mesh>
      </group>

      {/* V15 Garde-Cairn Interception Rune Shield (enemy.guardedById !== null) */}
      <group
        ref={synergyGuardSigilRef}
        position={[0, 1.28 * baseScale, 0.68]}
        visible={false}
      >
        <mesh material={mats.synergyGuardMat} renderOrder={4}>
          <ringGeometry args={[0.38, 0.46, 4]} />
        </mesh>
        <mesh rotation={[0, 0, Math.PI * 0.25]} material={mats.synergyGuardMat} renderOrder={4}>
          <ringGeometry args={[0.22, 0.28, 4]} />
        </mesh>
      </group>

      {/* V15 Hurleur Bolstered Aura Hex Crest (enemy.bolsteredTurns > 0) */}
      <mesh
        ref={synergyBolsterRef}
        position={[0, 1.92 * baseScale, 0]}
        rotation={[Math.PI * 0.5, 0, 0]}
        material={mats.synergyBolsterMat}
        visible={false}
        renderOrder={3}
      >
        <ringGeometry args={isBoss ? [0.68, 0.78, 6] : [0.46, 0.54, 6]} />
      </mesh>

      {/* Upward Spiral Bone-and-Ember Dissolve Shards on Death */}
      <group ref={dissolveGroupRef} visible={false}>
        {DISSOLVE_SHARD_CONFIGS.map((cfg, idx) => (
          <mesh
            key={idx}
            ref={(el) => {
              dissolveShardRefs.current[idx] = el;
            }}
            geometry={geos.boneSplinterGeo}
            material={cfg.isBone ? mats.boneShardMat : mats.emberMat}
          />
        ))}
      </group>
    </group>
  );
};

// ============================================================================
// OVERWORLD SPECTRAL SHRINE GUARDIAN (Distance-culled > 95m, FOOT mode only)
// ============================================================================
interface OverworldGuardianProps {
  id: string;
  modelId: CharacterModelId;
  x: number;
  z: number;
  scale: number;
  colorTintHex?: string;
  emissiveTintHex?: string;
  mistOuterHex: string;
  mistInnerHex: string;
  purified: boolean;
}

const OverworldGuardian: React.FC<OverworldGuardianProps> = ({
  id,
  modelId,
  x,
  z,
  scale,
  colorTintHex,
  emissiveTintHex,
  mistOuterHex,
  mistInnerHex,
  purified,
}) => {
  const [modelInst, setModelInst] = useState<LoadedCharacterInstance | null>(null);
  const [shouldLoad, setShouldLoad] = useState(false);
  const loadTriggeredRef = useRef(false);
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const mistRef = useRef<THREE.Mesh>(null);
  const yawRef = useRef<number>(0);
  const tmpColorRef = useRef(new THREE.Color());

  const baseY = useMemo(() => getWalkableHeight(x, z).height, [x, z]);
  const mistGeo = useMemo(() => buildMistVortexGeometry(), []);
  const mistMat = useMemo(
    () => createGraveMistVortexShader(getEctoplasmNoiseTexture(), mistOuterHex, 0.28),
    [mistOuterHex]
  );
  const mistInnerMat = useMemo(
    () => createGraveMistVortexShader(getEctoplasmNoiseTexture(), mistInnerHex, 0.3),
    [mistInnerHex]
  );

  useEffect(() => {
    return () => {
      mistGeo.dispose();
      mistMat.dispose();
      mistInnerMat.dispose();
    };
  }, [mistGeo, mistMat, mistInnerMat]);

  // Lazily load GLB ONLY once player approaches within cull range (and not yet purified)
  useEffect(() => {
    if (purified) {
      setModelInst(null);
      return;
    }
    if (!shouldLoad) return;

    let cancelled = false;
    let loaded: LoadedCharacterInstance | null = null;

    loadCharacterModel(modelId)
      .then((inst) => {
        if (cancelled) {
          inst.dispose();
          return;
        }
        loaded = inst;
        applyRegionalMaterialOverrides(
          inst,
          colorTintHex ?? null,
          emissiveTintHex ?? null,
          tmpColorRef.current
        );
        const idle = getCharacterAction(inst, 'Idle') ?? Object.values(inst.actions)[0] ?? null;
        if (idle) {
          idle.setLoop(THREE.LoopRepeat, Infinity);
          idle.reset().play();
        }
        setModelInst(inst);
      })
      .catch((err) => {
        console.warn(`[WraithEntities] Guardian ${id} failed to load ${modelId}.glb:`, err);
      });

    return () => {
      cancelled = true;
      if (loaded) loaded.dispose();
    };
  }, [id, modelId, purified, shouldLoad, colorTintHex, emissiveTintHex]);

  useFrame(({ clock }, rawDelta) => {
    if (!rootRef.current) return;
    if (purified) {
      rootRef.current.visible = false;
      return;
    }
    const store = useGameStore.getState();
    if (store.mode !== 'FOOT' || store.screenPhase !== 'playing') {
      rootRef.current.visible = false;
      return;
    }

    const px = runtimeState.player.x;
    const pz = runtimeState.player.z;
    const dx = px - x;
    const dz = pz - z;
    const distSq = dx * dx + dz * dz;
    if (distSq > GUARDIAN_CULL_DIST_SQ) {
      rootRef.current.visible = false;
      return;
    }

    if (!loadTriggeredRef.current) {
      loadTriggeredRef.current = true;
      setShouldLoad(true);
    }

    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    rootRef.current.visible = true;

    const targetYaw = Math.atan2(dx, dz);
    yawRef.current += shortestAngleDelta(yawRef.current, targetYaw) * Math.min(1, dt * 2.2);
    rootRef.current.rotation.y = yawRef.current;

    if (bodyRef.current) {
      bodyRef.current.position.y = 0.03 + Math.sin(t * 1.45 + x * 0.1) * 0.05;
    }
    if (modelInst) {
      modelInst.mixer.update(dt);
    }
    mistMat.uniforms.uTime.value = t;
    mistInnerMat.uniforms.uTime.value = t * 1.25;
    if (mistRef.current) {
      mistRef.current.rotation.y = t * 0.4;
    }
  });

  if (purified) return null;

  return (
    <group ref={rootRef} name={`guardian_${id}`} position={[x, baseY, z]} visible={false}>
      <mesh
        ref={mistRef}
        geometry={mistGeo}
        material={mistMat}
        scale={[scale * 0.96, scale * 0.85, scale * 0.96]}
        renderOrder={1}
      />
      <mesh
        geometry={mistGeo}
        material={mistInnerMat}
        scale={[scale * 0.68, scale * 1.05, scale * 0.68]}
        renderOrder={1}
      />
      <group ref={bodyRef} scale={[scale, scale, scale]}>
        {modelInst && <primitive object={modelInst.root} />}
      </group>
    </group>
  );
};

export function WraithEntities() {
  const mode = useGameStore((s) => s.mode);
  const battleEnemies = useGameStore((s) => s.battle.enemies);
  const encounterKind = useGameStore((s) => s.battle.encounterKind);
  const breachCleared = useGameStore((s) => s.breachCleared);
  const hasGoutteAnnwn = useGameStore((s) => s.relics.includes('goutte_annwn'));
  const barrowCleared = useGameStore((s) => s.barrowCleared);
  const penHirCleared = useGameStore((s) => s.penHirCleared);
  const yeunElezCleared = useGameStore((s) => s.yeunElezCleared);
  const rochRuzCleared = useGameStore((s) => s.rochRuzCleared);
  const purifiedWaysides = useGameStore((s) => s.purifiedWaysides);

  return (
    <>
      {/* 5 Overworld Spectral Guardians at unpurified shrines (culled > 95m, hidden in BATTLE) */}
      <OverworldGuardian
        id="dolmen"
        modelId="enemy_spectre_voile"
        x={WORLD_LANDMARKS.spectralBreach.x}
        z={WORLD_LANDMARKS.spectralBreach.z}
        scale={0.8}
        mistOuterHex="#3a7a78"
        mistInnerHex="#58a8a2"
        purified={breachCleared || hasGoutteAnnwn}
      />
      <OverworldGuardian
        id="tumulus"
        modelId="enemy_ombre_ys"
        x={BARROW_PORTAL.x}
        z={BARROW_PORTAL.z}
        scale={0.95}
        mistOuterHex="#2c6f74"
        mistInnerHex="#58c2bd"
        purified={barrowCleared}
      />
      <OverworldGuardian
        id="pen_hir"
        modelId="enemy_spectre_voile"
        x={WORLD_LANDMARKS.penHirEncounter.x}
        z={WORLD_LANDMARKS.penHirEncounter.z}
        scale={1.06}
        colorTintHex="#9ae8ec"
        emissiveTintHex="#3ce5df"
        mistOuterHex="#2f828a"
        mistInnerHex="#63e8e2"
        purified={penHirCleared}
      />
      <OverworldGuardian
        id="youdig"
        modelId="enemy_ombre_ys"
        x={WORLD_LANDMARKS.yeunEncounter.x}
        z={WORLD_LANDMARKS.yeunEncounter.z}
        scale={1.06}
        colorTintHex="#88d09e"
        emissiveTintHex="#2ee08a"
        mistOuterHex="#296e4c"
        mistInnerHex="#4cd892"
        purified={yeunElezCleared}
      />
      <OverworldGuardian
        id="roch_ruz"
        modelId="enemy_spectre_voile"
        x={WORLD_LANDMARKS.rochRuzEncounter.x}
        z={WORLD_LANDMARKS.rochRuzEncounter.z}
        scale={1.12}
        colorTintHex="#f2e0b2"
        emissiveTintHex="#f2b24a"
        mistOuterHex="#7d6636"
        mistInnerHex="#d8b25a"
        purified={rochRuzCleared}
      />

      {/* 8 Overworld Wayside Guardians beside unpurified Pierres Maudites & Petits Dolmens (culled > 95m, FOOT only) */}
      {WAYSIDE_SITES.map((site) => {
        const primaryArchetype = site.enemies[0];
        const archSpec = ARCHETYPE_VISUALS[primaryArchetype];
        const modelId: CharacterModelId = archSpec
          ? archSpec.modelId
          : primaryArchetype === 'lame_brume' || primaryArchetype === 'standard_ombre'
            ? 'enemy_ombre_ys'
            : 'enemy_spectre_voile';
        return (
          <OverworldGuardian
            key={`wayside-guardian-${site.id}`}
            id={site.id}
            modelId={modelId}
            x={site.x + Math.cos(site.stageYaw) * 1.9}
            z={site.z - Math.sin(site.stageYaw) * 1.9}
            scale={archSpec ? archSpec.scale * 0.92 : 0.94}
            colorTintHex={archSpec?.colorTintHex ?? undefined}
            emissiveTintHex={archSpec?.emissiveTintHex ?? undefined}
            mistOuterHex={archSpec?.mistOuterHex ?? '#5a3a82'}
            mistInnerHex={archSpec?.mistInnerHex ?? '#b474ff'}
            purified={purifiedWaysides.includes(site.id)}
          />
        );
      })}

      {/* Active Rigged Battle Enemies / Boss (1, 2, or 3 slots) */}
      {mode === 'BATTLE' &&
        battleEnemies.map((enemy, idx) => (
          <BattleWraithRig
            key={`${enemy.id}-${enemy.archetypeId ?? (enemy.isBoss ? 'boss' : enemy.slotIndex)}`}
            battleIndex={idx}
            slotIndex={enemy.slotIndex}
            variant={
              enemy.isBoss
                ? 'boss'
                : enemy.archetypeId === 'standard_ombre' || enemy.archetypeId === 'lame_brume'
                  ? 'revenant'
                  : 'barrow'
            }
            encounterKind={encounterKind}
            archetypeId={enemy.archetypeId}
          />
        ))}
    </>
  );
}
