import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CHARACTER_CLASSES, ClassId } from '../config/classes';
import { getWalkableHeight } from '../config/crozonWorld';
import {
  createBdToonMaterial,
  createInkOutlineMaterial,
} from '../engine/shaders/bdMaterials';
import { BattleHeroAnim, runtimeState, useGameStore } from '../state/gameStore';

function nowSec(): number {
  return typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

const SHARD_ANGLES = [0, 0.785, 1.571, 2.356, 3.142, 3.927, 4.712, 5.498];
const SPARK_ANGLES = [0, 1.047, 2.094, 3.142, 4.189, 5.236];
const HARP_STRING_X = [-0.075, -0.038, 0.0, 0.038, 0.075];

const HERO_ANIM_DURATIONS: Record<BattleHeroAnim, number> = {
  idle: 1.0,
  lunge: 0.78,
  cast: 0.92,
  parry: 0.45,
  dodge: 0.46,
  counter: 0.96,
  hurt: 0.44,
};

// ============================================================================
// CACHED 512px PROCEDURAL PAINTERLY CHARACTER TEXTURES (Franco-Belgian BD ink)
// ============================================================================
type CharTexKind = 'studded_leather' | 'wolf_fur' | 'oilskin_wool' | 'embroidered_robe' | 'peat_marsh';
const charTextureCache = new Map<CharTexKind, THREE.Texture>();

function createPrng(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function getCharacterPainterlyTexture(kind: CharTexKind): THREE.Texture {
  const cached = charTextureCache.get(kind);
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const fallback = new THREE.DataTexture(new Uint8Array([210, 206, 198, 255]), 1, 1, THREE.RGBAFormat);
    fallback.needsUpdate = true;
    charTextureCache.set(kind, fallback);
    return fallback;
  }

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const rand = createPrng(
      kind === 'studded_leather'
        ? 1103
        : kind === 'wolf_fur'
        ? 2207
        : kind === 'oilskin_wool'
        ? 3313
        : kind === 'embroidered_robe'
        ? 4421
        : 5527
    );

    // Warm neutral-tinted paper base so toon material albedo stays accurate and crisp
    ctx.fillStyle = '#dddad2';
    ctx.fillRect(0, 0, size, size);

    // Subtle gouache tonal wash mottling
    for (let i = 0; i < 190; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 14 + rand() * 38;
      ctx.fillStyle = rand() > 0.48 ? 'rgba(42, 38, 34, 0.08)' : 'rgba(255, 252, 244, 0.09)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (kind === 'studded_leather') {
      // Stitched brigandine leather panels + iron rivet studs + cross-hatch wear
      ctx.strokeStyle = 'rgba(20, 16, 14, 0.46)';
      ctx.lineWidth = 3;
      for (let x = 0; x < size; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size);
        ctx.stroke();
        // Hand-stitched dashed thread alongside seam
        ctx.strokeStyle = 'rgba(180, 162, 134, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(x + 7, 0);
        ctx.lineTo(x + 7, size);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(20, 16, 14, 0.46)';
        ctx.lineWidth = 3;
      }
      // Horizontal riveted metal stud rows
      for (let y = 32; y < size; y += 64) {
        ctx.strokeStyle = 'rgba(18, 15, 13, 0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
        for (let x = 32; x < size; x += 64) {
          ctx.fillStyle = 'rgba(25, 22, 20, 0.65)';
          ctx.beginPath();
          ctx.arc(x + 2, y + 2, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(210, 198, 170, 0.85)';
          ctx.beginPath();
          ctx.arc(x, y, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Diagonal Franco-Belgian pen cross-hatching
      ctx.strokeStyle = 'rgba(16, 14, 12, 0.14)';
      ctx.lineWidth = 1.1;
      for (let i = -size; i < size * 2; i += 14) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i - size * 0.65, size);
        ctx.stroke();
      }
    } else if (kind === 'wolf_fur') {
      // Coarse layered wolf-fur strands & inked tufts (garde-menhir mantle)
      for (let i = 0; i < 950; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const len = 18 + rand() * 34;
        const drift = (rand() - 0.5) * 10;
        const dark = rand() > 0.38;
        ctx.strokeStyle = dark ? 'rgba(24, 22, 20, 0.42)' : 'rgba(232, 224, 210, 0.48)';
        ctx.lineWidth = 1.4 + rand() * 2.1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + drift * 0.5, y + len * 0.5, x + drift, y + len);
        ctx.stroke();
      }
    } else if (kind === 'oilskin_wool') {
      // Salt-stained rain-streaked weathered maritime oilskin coat
      ctx.strokeStyle = 'rgba(22, 28, 32, 0.16)';
      ctx.lineWidth = 1.2;
      for (let x = 0; x < size; x += 6) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + (rand() - 0.5) * 4, size);
        ctx.stroke();
      }
      // Subtle salt-spray tide marks & heavy coat seam lines
      for (let i = 0; i < 65; i++) {
        const x = rand() * size;
        const y = size * 0.55 + rand() * size * 0.45;
        const r = 10 + rand() * 26;
        ctx.fillStyle = 'rgba(224, 232, 234, 0.18)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(12, 16, 20, 0.48)';
      ctx.lineWidth = 3;
      ctx.strokeRect(18, 18, size - 36, size - 36);
    } else if (kind === 'embroidered_robe') {
      // Woven medieval wool + hand-painted antique-gold Celtic knot border trim (#b89242)
      ctx.strokeStyle = 'rgba(24, 18, 26, 0.16)';
      ctx.lineWidth = 1.0;
      for (let y = 0; y < size; y += 7) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
      // Gold Celtic knot border bands along top & bottom edges
      const drawGoldBand = (bandY: number) => {
        ctx.fillStyle = 'rgba(28, 22, 28, 0.52)';
        ctx.fillRect(0, bandY - 26, size, 52);
        ctx.strokeStyle = '#d4af55';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(0, bandY - 22);
        ctx.lineTo(size, bandY - 22);
        ctx.moveTo(0, bandY + 22);
        ctx.lineTo(size, bandY + 22);
        ctx.stroke();
        // Repeating interlaced Celtic diamond & knot loops
        ctx.lineWidth = 2.6;
        for (let x = 16; x < size; x += 48) {
          ctx.beginPath();
          ctx.moveTo(x, bandY);
          ctx.lineTo(x + 16, bandY - 14);
          ctx.lineTo(x + 32, bandY);
          ctx.lineTo(x + 16, bandY + 14);
          ctx.closePath();
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(x + 16, bandY, 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      };
      drawGoldBand(48);
      drawGoldBand(size - 56);
    } else if (kind === 'peat_marsh') {
      // Damp moss-and-peat weathered linen with tangled marsh fibers & ink hatch
      for (let i = 0; i < 420; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const len = 14 + rand() * 44;
        ctx.strokeStyle = rand() > 0.5 ? 'rgba(18, 26, 20, 0.34)' : 'rgba(92, 118, 94, 0.28)';
        ctx.lineWidth = 1.2 + rand() * 1.8;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rand() - 0.5) * 26, y + len);
        ctx.stroke();
      }
      // Subtle muddy hem darkening
      const grad = ctx.createLinearGradient(0, size * 0.5, 0, size);
      grad.addColorStop(0, 'rgba(14, 18, 14, 0)');
      grad.addColorStop(1, 'rgba(14, 18, 14, 0.42)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, size * 0.5, size, size * 0.5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  charTextureCache.set(kind, tex);
  return tex;
}

function createTexturedToonMat(
  color: string,
  texKind: CharTexKind,
  opts?: {
    doubleSide?: boolean;
    rimColor?: string;
    rimStrength?: number;
    emissive?: string;
    emissiveIntensity?: number;
  }
): THREE.MeshToonMaterial {
  const mat = createBdToonMaterial(color, {
    hatch: false,
    doubleSide: opts?.doubleSide ?? false,
    rimColor: opts?.rimColor ?? '#7d8e94',
    rimStrength: opts?.rimStrength ?? 0.24,
    rimPower: 3.1,
    emissive: opts?.emissive,
    emissiveIntensity: opts?.emissiveIntensity,
  });
  const tex = getCharacterPainterlyTexture(texKind);
  mat.map = tex;
  mat.bumpMap = tex;
  mat.bumpScale = 0.025;
  mat.needsUpdate = true;
  return mat;
}

interface CloakRestData {
  geo: THREE.PlaneGeometry;
  restX: Float32Array;
  restY: Float32Array;
  restZ: Float32Array;
  uArr: Float32Array;
  vArr: Float32Array;
  count: number;
}

/**
 * Builds a subdivided asymmetric medieval tattered cloak mesh pinned at the shoulders
 * and flaring wide toward a ragged storm-whipped hem.
 */
function buildSculptedCloakData(classId: ClassId): CloakRestData {
  const segX = 10;
  const segY = 14;
  const geo = new THREE.PlaneGeometry(1.18, 1.48, segX, segY);
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;

  const restX = new Float32Array(count);
  const restY = new Float32Array(count);
  const restZ = new Float32Array(count);
  const uArr = new Float32Array(count);
  const vArr = new Float32Array(count);

  const isHalfShoulder = classId === 'passeur-ecume';
  const isLongShroud = classId === 'ombrier-yeun';
  const isWarriorCape = classId === 'garde-menhir';

  for (let i = 0; i < count; i++) {
    const col = i % (segX + 1);
    const row = Math.floor(i / (segX + 1));
    const u = col / segX; // 0 (left) .. 1 (right)
    const v = row / segY; // 0 (top) .. 1 (bottom)
    const centeredU = u * 2 - 1;

    const topHalf = isHalfShoulder ? 0.16 : isWarriorCape ? 0.26 : 0.22;
    const botHalf = isHalfShoulder ? 0.42 : isLongShroud ? 0.6 : 0.56;
    const halfWidth = THREE.MathUtils.lerp(topHalf, botHalf, Math.pow(v, 0.85));

    // Passeur's asymmetric storm-cloak streams dramatically from the LEFT shoulder (-X)!
    const asymShift = isHalfShoulder ? -0.18 - 0.12 * v : -0.06 * v * v;
    const x = centeredU * halfWidth + asymShift;

    const raggedAmp = isLongShroud ? 0.085 : 0.052;
    const raggedNotch =
      Math.sin(u * Math.PI * 5.0 + 0.6) * raggedAmp +
      Math.cos(u * Math.PI * 9.0 - 0.3) * (raggedAmp * 0.55);
    const hemMod = v > 0.68 ? ((v - 0.68) / 0.32) * raggedNotch : 0;
    const cloakLen = isLongShroud ? 1.32 : isWarriorCape ? 1.18 : 1.24;
    const y = -v * cloakLen + hemMod;

    const shoulderWrapZ = (1 - v) * (1 - v) * (-0.06 * centeredU * centeredU);
    const baseDrapeZ = 0.035 + v * 0.085;
    const pleatsZ = Math.sin(centeredU * Math.PI * 2.5) * 0.034 * Math.pow(v, 0.7);
    const z = baseDrapeZ + shoulderWrapZ + pleatsZ;

    restX[i] = x;
    restY[i] = y;
    restZ[i] = z;
    uArr[i] = u;
    vArr[i] = v;

    posAttr.setXYZ(i, x, y, z);
  }

  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  return { geo, restX, restY, restZ, uArr, vArr, count };
}

/**
 * Builds sculpted realistic 7.5-head human anatomical geometries (torso, hood, skull, boots, thighs, coat-skirt).
 */
function buildHeroAnatomicalGeometries() {
  const torsoPts = [
    new THREE.Vector2(0.148, 0.0),
    new THREE.Vector2(0.142, 0.08),
    new THREE.Vector2(0.158, 0.18),
    new THREE.Vector2(0.188, 0.32),
    new THREE.Vector2(0.198, 0.43),
    new THREE.Vector2(0.145, 0.49),
    new THREE.Vector2(0.082, 0.52),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoPts, 12);
  torsoGeo.scale(1.06, 1.0, 0.74);
  torsoGeo.computeVertexNormals();

  // Deep cavernous ragged druid hood (Ombrier du Yeun)
  const hoodPts = [
    new THREE.Vector2(0.155, -0.02),
    new THREE.Vector2(0.144, 0.05),
    new THREE.Vector2(0.14, 0.14),
    new THREE.Vector2(0.125, 0.22),
    new THREE.Vector2(0.086, 0.28),
    new THREE.Vector2(0.035, 0.31),
    new THREE.Vector2(0.005, 0.325),
  ];
  const hoodGeo = new THREE.LatheGeometry(hoodPts, 12);
  hoodGeo.scale(0.95, 1.0, 1.18);
  hoodGeo.computeVertexNormals();

  // Realistic human head & sculpted jaw contour (for unhooded Garde-Menhir, Passeur, Barde-Tisseur)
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

  // Tall cuffed medieval leather boot
  const bootPts = [
    new THREE.Vector2(0.048, -0.44),
    new THREE.Vector2(0.056, -0.32),
    new THREE.Vector2(0.068, -0.18),
    new THREE.Vector2(0.072, -0.11),
    new THREE.Vector2(0.088, -0.095),
    new THREE.Vector2(0.092, -0.025),
    new THREE.Vector2(0.076, -0.005),
  ];
  const bootGeo = new THREE.LatheGeometry(bootPts, 10);
  bootGeo.computeVertexNormals();

  // Tapered athletic thigh
  const thighPts = [
    new THREE.Vector2(0.064, -0.44),
    new THREE.Vector2(0.072, -0.3),
    new THREE.Vector2(0.085, -0.14),
    new THREE.Vector2(0.092, -0.02),
    new THREE.Vector2(0.075, 0.02),
  ];
  const thighGeo = new THREE.LatheGeometry(thighPts, 10);
  thighGeo.computeVertexNormals();

  // Twisted briar coil around Ombrier's left forearm
  const briarPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 18; i++) {
    const f = i / 18;
    const ang = f * Math.PI * 5.2;
    const rad = 0.056 - f * 0.011;
    briarPts.push(new THREE.Vector3(Math.cos(ang) * rad, -0.02 - f * 0.22, Math.sin(ang) * rad));
  }
  const briarCurve = new THREE.CatmullRomCurve3(briarPts);
  const briarVineGeo = new THREE.TubeGeometry(briarCurve, 22, 0.0085, 5, false);

  return { torsoGeo, hoodGeo, headGeo, bootGeo, thighGeo, briarVineGeo };
}

export function PlayerRig() {
  const mode = useGameStore((s) => s.mode);
  const classId = useGameStore((s) => s.classId);
  const lanternOn = useGameStore((s) => s.lanternOn);

  const cls = CHARACTER_CLASSES[classId];
  const visible = mode !== 'BOAT' && mode !== 'CLASS_SELECT';
  const isBattleMode = mode === 'BATTLE';

  // Articulated 7.5-head skeleton refs
  const rootRef = useRef<THREE.Group>(null);
  const pelvisRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const braidRef = useRef<THREE.Group>(null);

  const leftLegRef = useRef<THREE.Group>(null);
  const leftKneeRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const rightKneeRef = useRef<THREE.Group>(null);

  const leftArmRef = useRef<THREE.Group>(null);
  const leftForearmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const rightForearmRef = useRef<THREE.Group>(null);

  const frontTassetRef = useRef<THREE.Mesh>(null);
  const backTassetRef = useRef<THREE.Mesh>(null);

  // Swinging wrought-iron & brass belt lantern refs
  const lanternSwingRef = useRef<THREE.Group>(null);
  const lanternLightRef = useRef<THREE.PointLight>(null);

  // Combat & Battle VFX refs
  const slashArcRef = useRef<THREE.Mesh>(null);
  const counterArcRef = useRef<THREE.Mesh>(null);
  const parryGroupRef = useRef<THREE.Group>(null);
  const parryRingRef = useRef<THREE.Mesh>(null);
  const parrySparkRefs = useRef<(THREE.Mesh | null)[]>([]);
  const dodgeMistGroupRef = useRef<THREE.Group>(null);
  const dodgeMistMainRef = useRef<THREE.Mesh>(null);
  const dodgeMistTrailRef = useRef<THREE.Mesh>(null);

  const castCircleGroupRef = useRef<THREE.Group>(null);
  const castOuterRingRef = useRef<THREE.Mesh>(null);
  const castInnerRingRef = useRef<THREE.Mesh>(null);

  const spellGroupRef = useRef<THREE.Group>(null);
  const spellRingRef = useRef<THREE.Mesh>(null);
  const spellDomeRef = useRef<THREE.Mesh>(null);
  const shardRefs = useRef<(THREE.Mesh | null)[]>([]);

  const cloakData = useMemo(() => buildSculptedCloakData(classId), [classId]);
  const bodyGeos = useMemo(() => buildHeroAnatomicalGeometries(), []);

  // Zero-allocation procedural animation state
  const animStateRef = useRef({
    walkPhase: 0,
    cloakTime: 0,
    prevX: 0,
    prevZ: 0,
    prevYaw: 0,
    prevVx: 0,
    prevVz: 0,
    lanternPitch: 0,
    lanternPitchVel: 0,
    lanternRoll: 0,
    lanternRollVel: 0,
    lastBattleAnim: 'idle' as BattleHeroAnim,
    lastBattleTimer: 0,
    battleAnimElapsed: 0,
    battleAnimDur: 0.78,
    battleCastWaveTimer: 0,
    dodgeSide: 1,
    frameCounter: 0,
    initDone: false,
  });

  const isOmbrier = classId === 'ombrier-yeun';
  const lanternHex = isOmbrier ? '#4ff0b0' : '#eb9c38';

  const mats = useMemo(() => {
    // Class-distinct hand-textured dark-fantasy medieval materials!
    const cloakTexKind: CharTexKind =
      classId === 'passeur-ecume'
        ? 'oilskin_wool'
        : classId === 'barde-tisseur'
        ? 'embroidered_robe'
        : classId === 'ombrier-yeun'
        ? 'peat_marsh'
        : 'studded_leather';

    const cloakBaseColor =
      classId === 'garde-menhir'
        ? '#2d312c'
        : classId === 'passeur-ecume'
        ? '#20313a'
        : classId === 'barde-tisseur'
        ? '#312333'
        : '#1e2b22';

    const torsoTexKind: CharTexKind =
      classId === 'passeur-ecume'
        ? 'oilskin_wool'
        : classId === 'barde-tisseur'
        ? 'embroidered_robe'
        : classId === 'ombrier-yeun'
        ? 'peat_marsh'
        : 'studded_leather';

    const torsoBaseColor =
      classId === 'garde-menhir'
        ? '#453325'
        : classId === 'passeur-ecume'
        ? '#22343e'
        : classId === 'barde-tisseur'
        ? '#362538'
        : '#222d24';

    const cloak = createTexturedToonMat(cloakBaseColor, cloakTexKind, {
      doubleSide: true,
      rimColor: classId === 'ombrier-yeun' ? '#589c86' : '#7f9196',
      rimStrength: 0.26,
    });
    const torsoMat = createTexturedToonMat(torsoBaseColor, torsoTexKind, {
      doubleSide: true,
      rimColor: '#829094',
      rimStrength: 0.24,
    });
    const wolfFur = createTexturedToonMat('#5c5347', 'wolf_fur', {
      rimColor: '#99978e',
      rimStrength: 0.26,
    });
    const embroideredTrim = createTexturedToonMat('#3c293e', 'embroidered_robe', {
      doubleSide: true,
      rimColor: '#c9a659',
      rimStrength: 0.3,
    });
    const studdedLeather = createTexturedToonMat('#3d2c20', 'studded_leather');
    const sleeveLinen = createBdToonMaterial(
      classId === 'passeur-ecume' ? '#3a454a' : classId === 'barde-tisseur' ? '#382b3b' : '#4a463d',
      { hatch: true, hatchRepeat: 2 }
    );
    const leatherDark = createBdToonMaterial('#221a14', {
      hatch: true,
      rimColor: '#6d7578',
      rimStrength: 0.22,
    });
    const leatherMid = createBdToonMaterial('#3d2c20', { hatch: true });
    const breeches = createBdToonMaterial('#23211e', { hatch: true });
    const seaScarf = createTexturedToonMat('#4d585a', 'oilskin_wool');
    const pauldronSteel = createBdToonMaterial('#393e40', {
      hatch: true,
      rimColor: '#9eb0b5',
      rimStrength: 0.36,
      rimPower: 2.7,
    });
    const forgedSteel = createBdToonMaterial('#333a3f', {
      hatch: true,
      rimColor: '#a2b4ba',
      rimStrength: 0.38,
    });
    const bladeSteel = createBdToonMaterial('#738087', {
      hatch: false,
      rimColor: '#c2d2d7',
      rimStrength: 0.44,
    });
    const goldCirclet = createBdToonMaterial('#c99c42', {
      emissive: '#593d10',
      emissiveIntensity: 0.36,
    });
    const bronze = createBdToonMaterial('#91723a', {
      emissive: '#3b2b0d',
      emissiveIntensity: 0.25,
    });
    const skin = createBdToonMaterial('#a6876f', { hatch: false });
    const hairWarrior = createBdToonMaterial('#6e5738', { hatch: true });
    const hairDark = createBdToonMaterial('#1e1a1b', { hatch: true });
    const antlerDark = createBdToonMaterial('#2f2a22', { hatch: true, rimColor: '#778578', rimStrength: 0.26 });
    const briarDark = createBdToonMaterial('#213628', {
      emissive: '#2d7a5e',
      emissiveIntensity: 0.42,
    });
    const hoodShadow = createBdToonMaterial('#090c0d', { hatch: false });
    const wood = createBdToonMaterial('#473222', { textureKind: 'wood', textureRepeat: 2 });
    const harpWood = createBdToonMaterial('#5c3e26', { textureKind: 'wood', textureRepeat: 2 });
    const rope = createBdToonMaterial('#7a6c50', { hatch: true });
    const bone = createBdToonMaterial('#aba38e', { hatch: false });
    const magicColor = classId === 'ombrier-yeun' ? '#5ef7be' : classId === 'barde-tisseur' ? '#a6ebd2' : '#5ccbc2';
    const magic = createBdToonMaterial(magicColor, {
      emissive: magicColor,
      emissiveIntensity: 1.35,
    });
    const lanternGlass = new THREE.MeshBasicMaterial({ color: lanternHex });
    const lanternOff = new THREE.MeshBasicMaterial({ color: '#382f24' });
    const slashMat = new THREE.MeshBasicMaterial({
      color: magicColor,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const counterSlashMat = new THREE.MeshBasicMaterial({
      color: '#e0bc6b',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const parryRingMat = new THREE.MeshBasicMaterial({
      color: '#f7e0a8',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const parrySparkMat = new THREE.MeshBasicMaterial({
      color: '#f2bc55',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const mistMat = new THREE.MeshBasicMaterial({
      color: classId === 'ombrier-yeun' ? '#499e7e' : '#5b8285',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const castRingMat = new THREE.MeshBasicMaterial({
      color: magicColor,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const castGoldRingMat = new THREE.MeshBasicMaterial({
      color: '#c89b4b',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const spellRingMat = new THREE.MeshBasicMaterial({
      color: magicColor,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const spellDomeMat = new THREE.MeshBasicMaterial({
      color: magicColor,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outline = createInkOutlineMaterial('#0b0f11');

    return {
      cloak,
      torsoMat,
      wolfFur,
      embroideredTrim,
      studdedLeather,
      sleeveLinen,
      leatherDark,
      leatherMid,
      breeches,
      seaScarf,
      pauldronSteel,
      forgedSteel,
      bladeSteel,
      goldCirclet,
      bronze,
      skin,
      hairWarrior,
      hairDark,
      antlerDark,
      briarDark,
      hoodShadow,
      wood,
      harpWood,
      rope,
      bone,
      magic,
      lanternGlass,
      lanternOff,
      slashMat,
      counterSlashMat,
      parryRingMat,
      parrySparkMat,
      mistMat,
      castRingMat,
      castGoldRingMat,
      spellRingMat,
      spellDomeMat,
      outline,
    };
  }, [classId, lanternHex]);

  useEffect(() => {
    return () => {
      cloakData.geo.dispose();
      bodyGeos.torsoGeo.dispose();
      bodyGeos.hoodGeo.dispose();
      bodyGeos.headGeo.dispose();
      bodyGeos.bootGeo.dispose();
      bodyGeos.thighGeo.dispose();
      bodyGeos.briarVineGeo.dispose();
      mats.cloak.dispose();
      mats.torsoMat.dispose();
      mats.wolfFur.dispose();
      mats.embroideredTrim.dispose();
      mats.studdedLeather.dispose();
      mats.sleeveLinen.dispose();
      mats.leatherDark.dispose();
      mats.leatherMid.dispose();
      mats.breeches.dispose();
      mats.seaScarf.dispose();
      mats.pauldronSteel.dispose();
      mats.forgedSteel.dispose();
      mats.bladeSteel.dispose();
      mats.goldCirclet.dispose();
      mats.bronze.dispose();
      mats.skin.dispose();
      mats.hairWarrior.dispose();
      mats.hairDark.dispose();
      mats.antlerDark.dispose();
      mats.briarDark.dispose();
      mats.hoodShadow.dispose();
      mats.wood.dispose();
      mats.harpWood.dispose();
      mats.rope.dispose();
      mats.bone.dispose();
      mats.magic.dispose();
      mats.lanternGlass.dispose();
      mats.lanternOff.dispose();
      mats.slashMat.dispose();
      mats.counterSlashMat.dispose();
      mats.parryRingMat.dispose();
      mats.parrySparkMat.dispose();
      mats.mistMat.dispose();
      mats.castRingMat.dispose();
      mats.castGoldRingMat.dispose();
      mats.spellRingMat.dispose();
      mats.spellDomeMat.dispose();
    };
  }, [cloakData, bodyGeos, mats]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const store = useGameStore.getState();
    const p = runtimeState.player;
    const b = runtimeState.battle;
    const cin = b.cinematic;
    const anim = animStateRef.current;

    const isBattle = store.mode === 'BATTLE';
    const cinScale =
      isBattle && cin
        ? cin.hitStopTimer > 0
          ? 0.04
          : Math.max(0.14, cin.timeScale || b.slowMoFactor || 1)
        : 1;
    const effDt = dt * cinScale;
    anim.cloakTime += effDt;
    const ct = anim.cloakTime;

    // 1. Update world-space Exploration Spell Shockwave VFX
    if (anim.battleCastWaveTimer > 0) {
      anim.battleCastWaveTimer = Math.max(0, anim.battleCastWaveTimer - effDt);
    }

    if (spellGroupRef.current) {
      const vfx = runtimeState.spellVfx;
      const showWave = vfx.active;
      spellGroupRef.current.visible = showWave;

      if (showWave) {
        spellGroupRef.current.position.set(vfx.x, vfx.y - 0.72, vfx.z);
        const progress = clamp01(1 - vfx.timer / 1.05);
        const easeOut = 1 - (1 - progress) * (1 - progress);
        const radius = 0.55 + easeOut * 5.8;

        if (spellRingRef.current) {
          spellRingRef.current.scale.set(radius, radius, 1);
          mats.spellRingMat.opacity = (1 - progress) * 0.82;
        }
        if (spellDomeRef.current) {
          const domeScale = 0.65 + easeOut * 4.0;
          spellDomeRef.current.scale.set(domeScale, domeScale * 0.5, domeScale);
          mats.spellDomeMat.opacity = (1 - progress) * 0.22;
        }
        for (let i = 0; i < SHARD_ANGLES.length; i++) {
          const shard = shardRefs.current[i];
          if (!shard) continue;
          const ang = SHARD_ANGLES[i] + progress * 1.4;
          const r = 0.85 + easeOut * 4.2;
          shard.position.set(
            Math.cos(ang) * r,
            0.3 + Math.sin(progress * Math.PI) * 2.0,
            Math.sin(ang) * r
          );
          shard.rotation.y = ang;
          shard.rotation.x = progress * 2.4;
          shard.scale.setScalar(Math.max(0.01, (1 - progress) * 0.85));
        }
      }
    }

    if (!visible || !rootRef.current) return;

    // 2. Compute world transform & grounded 7.5-head pose parameters
    let rootX = p.x;
    let rootY = p.y;
    let rootZ = p.z;
    let rootYaw = p.yaw;

    let pelvisY = 0.96;
    let pelvisX = 0;
    let pelvisZ = 0;
    let pelvisYaw = 0;
    let pelvisPitch = 0;
    let pelvisRoll = 0;

    let torsoPitch = 0;
    let torsoYaw = 0;
    let torsoRoll = 0;
    let headPitch = 0;
    let headYaw = 0;

    let lHipX = -0.05;
    let lHipZ = 0.03;
    let lKneeX = 0.08;
    let rHipX = 0.06;
    let rHipZ = -0.03;
    let rKneeX = 0.06;

    let lArmX = 0.06;
    let lArmY = 0;
    let lArmZ = 0.1;
    let lForearmX = -0.22;

    let rArmX = -0.1;
    let rArmY = 0;
    let rArmZ = -0.1;
    let rForearmX = -0.32;

    let slashOpacity = 0;
    let slashScale = 1.0;
    let slashRotZ = 0;
    let slashRotX = Math.PI * 0.5;
    let counterSlashOpacity = 0;
    let counterSlashScale = 1.25;
    let parryOpacity = 0;
    let parryBurstProgress = 0;
    let mistOpacity = 0;
    let mistOffsetX = 0;
    let mistOffsetZ = 0.25;
    let castCircleOpacity = 0;
    let castCircleScale = 1.0;

    let extraWindBack = 0;
    let extraWindSide = 0;
    let isHurtFlash = p.hitFlash > 0;
    let counterGlowBoost = 0;

    if (isBattle) {
      const stageYaw = b.stageYaw;
      const fwdX = -Math.sin(stageYaw);
      const fwdZ = -Math.cos(stageYaw);
      const rightX = Math.cos(stageYaw);
      const rightZ = -Math.sin(stageYaw);

      const homeX = b.stageCenterX - fwdX * 3.4;
      const homeZ = b.stageCenterZ - fwdZ * 3.4;
      const homeY = getWalkableHeight(homeX, homeZ).height;

      const hAnim = b.heroAnim;
      if (
        hAnim !== anim.lastBattleAnim ||
        (hAnim !== 'idle' && b.heroAnimTimer > anim.lastBattleTimer + 0.06)
      ) {
        anim.lastBattleAnim = hAnim;
        anim.battleAnimElapsed = 0;
        anim.battleAnimDur = Math.max(
          0.32,
          b.heroAnimTimer > 0.08 ? b.heroAnimTimer : HERO_ANIM_DURATIONS[hAnim]
        );
        if (hAnim === 'dodge') {
          anim.dodgeSide = -anim.dodgeSide;
        }
      }
      anim.lastBattleTimer = b.heroAnimTimer;
      anim.battleAnimElapsed += effDt;
      const prog = clamp01(anim.battleAnimElapsed / anim.battleAnimDur);

      // Default battle ready stance
      const breathe = Math.sin(ct * 2.15);
      rootX = homeX;
      rootY = homeY;
      rootZ = homeZ;
      rootYaw = stageYaw;

      pelvisY = 0.89 + breathe * 0.012;
      pelvisYaw = 0.28;
      torsoPitch = -0.14 + breathe * 0.022;
      torsoYaw = -0.14;
      headPitch = 0.09;
      headYaw = -0.12;

      lHipX = -0.32;
      lHipZ = 0.12;
      lKneeX = 0.38;
      rHipX = 0.28;
      rHipZ = -0.12;
      rKneeX = 0.32;

      rArmX = -0.52 + breathe * 0.035;
      rArmY = -0.18;
      rArmZ = -0.18;
      rForearmX = -0.62;

      lArmX = -0.44 - breathe * 0.028;
      lArmY = 0.24;
      lArmZ = 0.26;
      lForearmX = -0.78;
      extraWindBack = 0.28;

      // =======================================================================
      // V4 FF7-STYLE MULTI-PHASE SLOW-MOTION CINEMATIC CHOREOGRAPHY
      // =======================================================================
      const cinActive =
        cin &&
        cin.kind !== 'none' &&
        cin.kind !== 'enemy_lunge' &&
        cin.subPhase !== 'none';

      if (cinActive) {
        const sub = cin.subPhase;
        const pp = clamp01(cin.phaseProgress);
        const sPP = smoothstep01(pp);

        // Physical arena translation directly from battleController!
        rootX = homeX + fwdX * cin.heroOffsetFwd + rightX * cin.heroOffsetSide;
        rootZ = homeZ + fwdZ * cin.heroOffsetFwd + rightZ * cin.heroOffsetSide;
        rootY = getWalkableHeight(rootX, rootZ).height + cin.heroJumpY;

        // Turn hero subtly toward target slot during strike approaches
        const latAim = cin.heroOffsetFwd > 0.4 ? -Math.atan2(cin.heroOffsetSide * 0.35, 4.8) : 0;
        rootYaw = stageYaw + latAim;

        if (cin.kind === 'basic_attack') {
          if (sub === 'windup') {
            // Deep coiled martial windup — twisted hips/chest, weapon pulled far back
            pelvisY = 0.84 - sPP * 0.05;
            pelvisYaw = -0.35 * sPP;
            torsoPitch = -0.2 * sPP;
            torsoYaw = -0.72 * sPP;
            headYaw = 0.55 * sPP;
            rArmX = -0.52 - sPP * 1.15;
            rArmY = -0.18 - sPP * 0.75;
            rArmZ = -0.25 - sPP * 0.38;
            rForearmX = -0.55;
            lArmX = -0.35 + sPP * 0.55;
            extraWindBack = 0.45 + sPP * 0.35;
          } else if (sub === 'approach') {
            // High-energy physical sprint charge across the arena!
            const stride = Math.sin(pp * Math.PI * 3.0);
            pelvisY = 0.82 + Math.abs(stride) * 0.06;
            torsoPitch = -0.36;
            torsoYaw = -0.68;
            headYaw = 0.52;
            lHipX = stride * 0.72;
            rHipX = -stride * 0.72;
            lKneeX = 0.52 + Math.max(0, -stride) * 0.5;
            rKneeX = 0.52 + Math.max(0, stride) * 0.5;
            rArmX = -1.75;
            rArmY = -0.95;
            rArmZ = -0.58;
            rForearmX = -0.38;
            lArmX = 0.35;
            extraWindBack = 0.95;
          } else if (sub === 'impact_slowmo') {
            // FF7 SLOW-MOTION CLEAVE — full-body sweeping strike held in bullet-time!
            const sw = smoothstep01(Math.min(1, pp * 1.35));
            const peak = Math.sin(clamp01(pp * 1.15) * Math.PI);
            pelvisY = 0.82 + peak * 0.07;
            pelvisYaw = -0.28 + sw * 0.85;
            torsoPitch = -0.26 - peak * 0.16;
            torsoYaw = -0.75 + sw * 1.65;
            headYaw = -torsoYaw * 0.65;
            lHipX = -0.52;
            rHipX = 0.45;
            lKneeX = 0.55;
            rKneeX = 0.35;
            rArmX = -1.9 + sw * 2.7;
            rArmY = -1.0 + sw * 2.25;
            rArmZ = -0.45 + sw * 0.3;
            rForearmX = -0.18;
            lArmX = -0.25 + sw * 0.9;
            lArmZ = 0.42;
            slashOpacity = Math.max(0.25, peak * 0.92);
            slashScale = cin.isCrit ? 1.55 : 1.32;
            slashRotZ = -0.28;
            extraWindBack = 0.92;
            extraWindSide = -0.65 * peak;
            if (cin.isCrit) counterGlowBoost = 1.8;
          } else if (sub === 'follow_through') {
            // Weighty heroic post-strike hold
            pelvisY = 0.84;
            pelvisYaw = 0.52;
            torsoPitch = -0.22;
            torsoYaw = 0.82;
            headYaw = -0.55;
            rArmX = 0.72;
            rArmY = 1.15;
            rArmZ = -0.16;
            rForearmX = -0.22;
            lArmX = 0.58;
            lArmZ = 0.42;
            slashOpacity = (1 - pp) * 0.4;
            extraWindBack = 0.62;
          } else {
            // Agile athletic back-hop return to stance
            const hop = Math.sin(pp * Math.PI);
            pelvisY = 0.89 + hop * 0.22;
            torsoPitch = -0.14 + hop * 0.18;
            torsoYaw = THREE.MathUtils.lerp(0.65, -0.14, sPP);
            pelvisYaw = THREE.MathUtils.lerp(0.42, 0.28, sPP);
            rArmX = THREE.MathUtils.lerp(0.55, -0.52, sPP);
            rArmY = THREE.MathUtils.lerp(0.85, -0.18, sPP);
            extraWindBack = 0.45 + hop * 0.4;
          }
        } else if (cin.kind === 'skill') {
          const sid = cin.skillId;
          const isOverheadLeap = sid === 'brise-menhir';
          const isFlashFlurry = sid === 'estoc-ecume';
          const isSelfBuff = sid === 'egide-granit' || sid === 'chant-apaisement';

          if (isOverheadLeap) {
            // BRISE-MENHIR: Two-handed giant warhammer aerial leap -> devastating downward slam!
            if (sub === 'windup') {
              pelvisY = 0.72 - sPP * 0.08;
              torsoPitch = -0.32;
              lHipX = -0.45;
              rHipX = 0.4;
              lKneeX = 0.75;
              rKneeX = 0.72;
              rArmX = -0.75 - sPP * 0.6;
              rArmY = 0.28;
              lArmX = -0.75 - sPP * 0.55;
              lArmY = -0.28;
              castCircleOpacity = sPP * 0.78;
              castCircleScale = 0.7 + sPP * 0.5;
              counterGlowBoost = 1.3 * sPP;
            } else if (sub === 'approach') {
              // Soaring airborne silhouette with giant warhammer raised high overhead with BOTH hands!
              pelvisY = 0.92;
              torsoPitch = 0.24 * Math.sin(pp * Math.PI);
              headPitch = -0.25;
              lHipX = -0.55;
              rHipX = 0.35;
              lKneeX = 0.88;
              rKneeX = 0.55;
              rArmX = -2.68;
              rArmY = 0.16;
              rArmZ = -0.18;
              rForearmX = -0.25;
              lArmX = -2.55;
              lArmY = -0.22;
              lArmZ = 0.22;
              lForearmX = -0.28;
              extraWindBack = 1.15;
              counterGlowBoost = 2.0;
            } else if (sub === 'impact_slowmo') {
              // Thunderous two-handed downward granite-shattering slam held in slow-mo!
              const slam = smoothstep01(Math.min(1, pp * 1.45));
              pelvisY = 0.72;
              torsoPitch = 0.24 - slam * 0.72;
              lHipX = -0.52;
              rHipX = 0.48;
              lKneeX = 0.82;
              rKneeX = 0.74;
              rArmX = -2.68 + slam * 3.45;
              rArmY = 0.14;
              rForearmX = -0.18;
              lArmX = -2.55 + slam * 3.25;
              lArmY = -0.18;
              lForearmX = -0.2;
              slashOpacity = Math.sin(clamp01(pp * 1.2) * Math.PI) * 0.9;
              slashScale = 1.65;
              slashRotZ = 1.1;
              slashRotX = Math.PI * 0.32;
              extraWindBack = 1.05;
              counterGlowBoost = 2.5;
            } else if (sub === 'follow_through') {
              pelvisY = 0.74;
              torsoPitch = -0.42;
              lKneeX = 0.76;
              rKneeX = 0.68;
              rArmX = 0.72;
              lArmX = 0.62;
              extraWindBack = 0.65;
              counterGlowBoost = 1.2 * (1 - pp);
            } else {
              const hop = Math.sin(pp * Math.PI);
              pelvisY = 0.89 + hop * 0.22;
              torsoPitch = THREE.MathUtils.lerp(-0.35, -0.14, sPP);
              rArmX = THREE.MathUtils.lerp(0.6, -0.52, sPP);
              lArmX = THREE.MathUtils.lerp(0.4, -0.44, sPP);
              extraWindBack = 0.55;
            }
          } else if (isFlashFlurry) {
            // ESTOC D'ÉCUME: Corsair razor-low iaido dash + crisscrossing twin slow-mo slashes!
            if (sub === 'windup') {
              pelvisY = 0.76;
              torsoPitch = -0.38;
              torsoYaw = -0.55 * sPP;
              rArmX = -0.35;
              rArmY = 0.85 * sPP;
              rArmZ = 0.35;
              lArmX = -0.4;
              extraWindBack = 0.6;
            } else if (sub === 'approach') {
              pelvisY = 0.74;
              torsoPitch = -0.5;
              torsoYaw = -0.65;
              lHipX = -0.68;
              rHipX = 0.65;
              lKneeX = 0.72;
              rKneeX = 0.45;
              rArmX = 0.55;
              rArmY = -0.85;
              rArmZ = -0.55;
              mistOpacity = 0.58;
              extraWindBack = 1.15;
            } else if (sub === 'impact_slowmo') {
              const flurry = Math.sin(pp * Math.PI * 2.5);
              pelvisY = 0.82;
              torsoPitch = -0.26;
              torsoYaw = flurry * 0.85;
              rArmX = -1.15 + flurry * 1.35;
              rArmY = flurry * 1.45;
              rArmZ = -0.35;
              rForearmX = -0.2;
              slashOpacity = 0.92;
              slashScale = 1.55;
              slashRotZ = flurry * 0.75;
              counterSlashOpacity = 0.68;
              counterSlashScale = 1.45;
              extraWindBack = 0.95;
              extraWindSide = flurry * 0.7;
              counterGlowBoost = 2.0;
            } else if (sub === 'follow_through') {
              pelvisY = 0.84;
              torsoYaw = 0.65;
              rArmX = -0.2;
              rArmY = 0.95;
              extraWindBack = 0.58;
            } else {
              const hop = Math.sin(pp * Math.PI);
              pelvisY = 0.89 + hop * 0.22;
              torsoYaw = THREE.MathUtils.lerp(0.55, -0.14, sPP);
              extraWindBack = 0.5;
            }
          } else if (isSelfBuff) {
            // ÉGIDE DE GRANIT / CHANT D'APAISEMENT: Noble sanctuary invocation!
            const rise =
              sub === 'windup'
                ? sPP
                : sub === 'approach' || sub === 'impact_slowmo'
                ? 1.0
                : sub === 'follow_through'
                ? 1 - sPP * 0.4
                : 1 - sPP;
            pelvisY = 0.9 + rise * 0.05;
            pelvisYaw = 0.1;
            torsoPitch = 0.16 * rise;
            headPitch = -0.2 * rise;
            rArmX = -0.52 - 1.95 * rise;
            rArmZ = -0.24 * rise;
            rForearmX = -0.22;
            lArmX = -0.44 - 1.72 * rise;
            lArmZ = 0.34 * rise;
            lForearmX = -0.24;
            castCircleOpacity = rise * 0.9;
            castCircleScale = 0.8 + rise * 0.65;
            extraWindBack = 0.55 * rise;
            counterGlowBoost = 1.7 * rise;
          } else {
            // Ranged Spell Invocation (harpon-abysses, gwerz-dissonance, marque-annwn, etreinte-ronces)
            if (sub === 'windup' || sub === 'approach') {
              const rise = sub === 'windup' ? sPP : 1.0;
              pelvisY = 0.9 + rise * 0.05;
              torsoPitch = 0.18 * rise;
              torsoYaw = -0.28 * rise;
              headPitch = -0.22 * rise;
              rArmX = -0.52 - 2.05 * rise;
              rArmZ = -0.3 * rise;
              rForearmX = -0.18;
              lArmX = -0.44 - 1.55 * rise;
              lArmZ = 0.4 * rise;
              castCircleOpacity = rise * 0.92;
              castCircleScale = 0.78 + rise * 0.72;
              extraWindBack = 0.62 * rise;
              counterGlowBoost = 1.9 * rise;
            } else if (sub === 'impact_slowmo') {
              // Violent forward spell release held dramatically in FF7 slow-mo!
              const rel = smoothstep01(Math.min(1, pp * 1.4));
              pelvisY = 0.85;
              torsoPitch = 0.18 - rel * 0.46;
              torsoYaw = -0.28 + rel * 0.68;
              headPitch = -0.12 + rel * 0.16;
              lHipX = -0.46;
              rHipX = 0.42;
              rArmX = -2.55 + rel * 1.85;
              rArmY = rel * 0.4;
              rArmZ = -0.18;
              rForearmX = -0.12;
              lArmX = -1.95 + rel * 1.05;
              lArmZ = 0.28;
              castCircleOpacity = (1 - pp * 0.45) * 0.95;
              castCircleScale = 1.45 + pp * 0.45;
              extraWindBack = 0.98;
              counterGlowBoost = 2.4;
            } else if (sub === 'follow_through') {
              pelvisY = 0.86;
              torsoPitch = -0.24;
              torsoYaw = 0.35;
              rArmX = -0.7;
              lArmX = -0.88;
              castCircleOpacity = (1 - pp) * 0.5;
              extraWindBack = 0.62;
            } else {
              pelvisY = THREE.MathUtils.lerp(0.86, 0.89, sPP);
              torsoPitch = THREE.MathUtils.lerp(-0.24, -0.14, sPP);
              rArmX = THREE.MathUtils.lerp(-0.7, -0.52, sPP);
              lArmX = THREE.MathUtils.lerp(-0.88, -0.44, sPP);
              extraWindBack = 0.35;
            }
          }
        } else if (cin.kind === 'lantern_heal') {
          const rise =
            sub === 'windup'
              ? sPP
              : sub === 'approach' || sub === 'impact_slowmo'
              ? 1.0
              : 1 - sPP;
          pelvisY = 0.91;
          torsoPitch = 0.12 * rise;
          rArmX = -0.52 - 0.85 * rise;
          lArmX = -0.44 - 1.55 * rise;
          castCircleOpacity = rise * 0.82;
          castCircleScale = 0.72 + rise * 0.55;
          extraWindBack = 0.42 * rise;
        } else if (cin.kind === 'parry_counter') {
          // PERFECT PARRY -> SLOW-MO FF7 COUNTER-ATTACK!
          if (sub === 'windup') {
            // Instant 0.15x slow-mo steel-clash guard freeze + golden spark burst!
            pelvisY = 0.8;
            pelvisYaw = -0.26;
            torsoPitch = -0.16;
            torsoYaw = 0.36;
            rArmX = -1.28;
            rArmY = 0.86;
            rArmZ = 0.48;
            rForearmX = -0.82;
            lArmX = -1.16;
            lArmY = -0.52;
            lArmZ = -0.32;
            parryOpacity = Math.max(0.25, 1 - pp * 0.8);
            parryBurstProgress = pp;
            extraWindBack = 0.75;
            counterGlowBoost = 2.2;
          } else if (sub === 'approach') {
            // Explosive retaliatory dash & vault forward!
            pelvisY = 0.88;
            torsoPitch = -0.34;
            torsoYaw = -0.68;
            lHipX = -0.58;
            rHipX = 0.45;
            lKneeX = 0.78;
            rKneeX = 0.52;
            rArmX = -2.35;
            rArmY = -0.55;
            rArmZ = -0.35;
            lArmX = -1.35;
            extraWindBack = 1.1;
            counterGlowBoost = 2.5;
          } else if (sub === 'impact_slowmo') {
            // Devastating slow-mo leaping downward cleaving counter-strike!
            const sw = smoothstep01(Math.min(1, pp * 1.35));
            const peak = Math.sin(clamp01(pp * 1.15) * Math.PI);
            pelvisY = 0.84 + peak * 0.12;
            pelvisYaw = -0.24 + sw * 0.92;
            torsoPitch = -0.26 - peak * 0.2;
            torsoYaw = -0.72 + sw * 1.68;
            rArmX = -2.42 + sw * 3.15;
            rArmY = -0.65 + sw * 1.75;
            rArmZ = -0.34;
            rForearmX = -0.16;
            lArmX = -1.2 + sw * 1.65;
            slashOpacity = Math.max(0.3, peak * 0.95);
            slashScale = 1.68;
            slashRotZ = 0.78;
            slashRotX = Math.PI * 0.36;
            counterSlashOpacity = Math.max(0.35, peak * 0.96);
            counterSlashScale = 1.82;
            extraWindBack = 1.15;
            extraWindSide = 0.72;
            counterGlowBoost = 2.8;
          } else if (sub === 'follow_through') {
            pelvisY = 0.82;
            pelvisYaw = 0.58;
            torsoPitch = -0.24;
            torsoYaw = 0.85;
            rArmX = 0.68;
            rArmY = 1.05;
            counterSlashOpacity = (1 - pp) * 0.45;
            extraWindBack = 0.7;
          } else {
            const hop = Math.sin(pp * Math.PI);
            pelvisY = 0.89 + hop * 0.24;
            torsoYaw = THREE.MathUtils.lerp(0.65, -0.14, sPP);
            rArmX = THREE.MathUtils.lerp(0.55, -0.52, sPP);
            extraWindBack = 0.5;
          }
        }
      } else if (hAnim === 'parry') {
        const impact = Math.sin(prog * Math.PI);
        pelvisY = 0.82 - impact * 0.06;
        pelvisZ = impact * 0.15;
        pelvisYaw = -0.22;
        torsoPitch = -0.18;
        torsoYaw = 0.34;
        rArmX = -1.26;
        rArmY = 0.84;
        rArmZ = 0.48;
        rForearmX = -0.82;
        lArmX = -1.14;
        lArmY = -0.5;
        lArmZ = -0.32;
        lForearmX = -0.88;
        parryOpacity = Math.max(0, 1 - prog * 0.95);
        parryBurstProgress = prog;
        extraWindBack = 0.55 + impact * 0.35;
        counterGlowBoost = 1.6 * impact;
      } else if (hAnim === 'dodge') {
        const arc = Math.sin(prog * Math.PI);
        const side = anim.dodgeSide;
        const shift = side * 1.35 * arc;
        rootX = homeX + rightX * shift;
        rootZ = homeZ + rightZ * shift;
        rootY = getWalkableHeight(rootX, rootZ).height;
        pelvisY = 0.76 + (1 - arc) * 0.13;
        pelvisRoll = -side * 0.3 * arc;
        torsoPitch = -0.36 * arc;
        torsoYaw = side * 0.4 * arc;
        lHipX = -0.52 * arc;
        rHipX = 0.46 * arc;
        lKneeX = 0.68 * arc;
        rKneeX = 0.64 * arc;
        rArmX = 0.32 * arc;
        rArmZ = -0.4 * arc;
        lArmX = -0.52 * arc;
        lArmZ = 0.5 * arc;
        mistOpacity = arc * (isOmbrier ? 0.68 : 0.42);
        mistOffsetX = -side * 0.62;
        mistOffsetZ = 0.25;
        extraWindBack = 0.68 * arc;
        extraWindSide = -side * 0.72 * arc;
      } else if (hAnim === 'hurt') {
        const recoil = Math.sin(prog * Math.PI);
        pelvisY = 0.87 - recoil * 0.05;
        pelvisZ = recoil * 0.44;
        torsoPitch = 0.36 * recoil;
        torsoRoll = Math.sin(prog * Math.PI * 2) * 0.16;
        headPitch = 0.24 * recoil;
        rArmX = -0.22 + recoil * 0.72;
        rArmZ = -0.42 * recoil;
        lArmX = -0.14 + recoil * 0.62;
        lArmZ = 0.5 * recoil;
        isHurtFlash = true;
        extraWindBack = 0.45 * recoil;
      }
    } else {
      // =========================================================================
      // EXPLORATION MODE — Grounded, weighty 7.5-head human gait
      // =========================================================================
      const speed = p.speed;
      const moving = speed > 0.25;
      const sprinting = speed > cls.stats.moveSpeed + 0.85;

      const phaseRate = sprinting
        ? 11.4
        : moving
        ? 7.8 * Math.min(1.25, speed / Math.max(1, cls.stats.moveSpeed))
        : 0;
      anim.walkPhase += dt * phaseRate;
      const wp = anim.walkPhase;

      const strideFactor = moving ? Math.min(1, speed / Math.max(1, cls.stats.moveSpeed)) : 0;
      const strideAmp = sprinting ? 0.74 : 0.46 * strideFactor;

      if (moving) {
        const s = Math.sin(wp);
        const c = Math.cos(wp);
        lHipX = s * strideAmp;
        rHipX = -s * strideAmp;
        lKneeX = Math.max(0.06, -c * (sprinting ? 0.92 : 0.58) * strideFactor + 0.14);
        rKneeX = Math.max(0.06, c * (sprinting ? 0.92 : 0.58) * strideFactor + 0.14);

        pelvisY =
          0.95 +
          Math.abs(c) * (sprinting ? 0.068 : 0.036) * strideFactor -
          (sprinting ? 0.045 : 0);
        pelvisRoll = s * (sprinting ? 0.045 : 0.025) * strideFactor;
        pelvisYaw = -s * (sprinting ? 0.11 : 0.065) * strideFactor;

        torsoPitch = sprinting ? -0.22 : -0.075 * strideFactor;
        torsoYaw = s * (sprinting ? 0.16 : 0.095) * strideFactor;
        headPitch = -torsoPitch * 0.55;

        lArmX = -s * (sprinting ? 0.62 : 0.38) * strideFactor;
        lArmZ = 0.1;
        lForearmX = -0.26 - Math.max(0, -s) * (sprinting ? 0.6 : 0.32);

        const carryingHandWeapon = classId !== 'passeur-ecume';
        rArmX =
          s * (sprinting ? 0.42 : carryingHandWeapon ? 0.24 : 0.36) * strideFactor -
          (carryingHandWeapon ? 0.12 : 0.04);
        rArmZ = -0.11;
        rForearmX = carryingHandWeapon
          ? -0.36 - Math.max(0, s) * 0.2
          : -0.26 - Math.max(0, s) * 0.3;

        extraWindBack = Math.min(0.75, speed * 0.072);
      } else {
        const breathe = Math.sin(t * 1.75);
        const shift = Math.sin(t * 0.65);
        pelvisY = 0.955 + breathe * 0.008;
        pelvisX = shift * 0.014;
        pelvisRoll = -shift * 0.018;
        pelvisYaw = 0.08;

        torsoPitch = -0.025 + breathe * 0.018;
        torsoYaw = -0.05 + shift * 0.035;
        headYaw = Math.sin(t * 0.42) * 0.06;
        headPitch = breathe * 0.016;

        lHipX = -0.09 + shift * 0.015;
        rHipX = 0.08 - shift * 0.015;
        lKneeX = 0.12;
        rKneeX = 0.07;

        lArmX = 0.05 + breathe * 0.022;
        lArmZ = 0.1 + breathe * 0.012;
        lForearmX = -0.22;

        rArmX = (classId === 'passeur-ecume' ? 0.03 : -0.12) - breathe * 0.022;
        rArmZ = -0.11 - breathe * 0.012;
        rForearmX = classId === 'passeur-ecume' ? -0.24 : -0.34;
      }

      if (p.action === 'dodge') {
        const prog = clamp01(1 - p.actionTimer / 0.44);
        const arc = Math.sin(prog * Math.PI);
        pelvisY = 0.94 - 0.32 * arc;
        pelvisPitch = -0.54 * arc;
        pelvisRoll = Math.sin(prog * Math.PI * 2) * 0.26;
        torsoPitch = -0.32 * arc;
        lHipX = -0.58 * arc;
        rHipX = 0.48 * arc;
        lKneeX = 0.82 * arc;
        rKneeX = 0.72 * arc;
        rArmX = 0.5;
        lArmX = -0.6;
        mistOpacity = arc * (isOmbrier ? 0.62 : 0.34);
        extraWindBack = 0.82 * arc;
      } else if (p.action === 'spell') {
        const prog = clamp01(1 - p.actionTimer / 0.55);
        const arc = Math.sin(prog * Math.PI);
        rArmX = -2.18 + prog * 0.42;
        rForearmX = -0.16;
        lArmX = -1.68;
        lForearmX = -0.24;
        torsoPitch = 0.14 * arc;
        castCircleOpacity = arc * 0.82;
        castCircleScale = 0.7 + prog * 0.85;
        extraWindBack = 0.52 * arc;
      }
    }

    // 3. Apply root transform & compute acceleration for cloth/lantern/braid inertia
    rootRef.current.position.set(rootX, rootY, rootZ);
    rootRef.current.rotation.y = rootYaw;

    if (!anim.initDone) {
      anim.prevX = rootX;
      anim.prevZ = rootZ;
      anim.prevYaw = rootYaw;
      anim.initDone = true;
    }

    const invDt = dt > 0.001 ? 1 / dt : 60;
    const vx = (rootX - anim.prevX) * invDt;
    const vz = (rootZ - anim.prevZ) * invDt;
    const ax = THREE.MathUtils.clamp((vx - anim.prevVx) * invDt, -26, 26);
    const az = THREE.MathUtils.clamp((vz - anim.prevVz) * invDt, -26, 26);

    const sinY = Math.sin(rootYaw);
    const cosY = Math.cos(rootYaw);
    const localFwdAcc = -sinY * ax - cosY * az;
    const localRightAcc = cosY * ax - sinY * az;

    let yawDelta = rootYaw - anim.prevYaw;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    const yawRate = THREE.MathUtils.clamp(yawDelta * invDt, -10, 10);

    anim.prevX = rootX;
    anim.prevZ = rootZ;
    anim.prevVx = vx;
    anim.prevVz = vz;
    anim.prevYaw = rootYaw;

    // 4. Apply articulated bone rotations
    if (pelvisRef.current) {
      pelvisRef.current.position.set(pelvisX, pelvisY, pelvisZ);
      pelvisRef.current.rotation.set(pelvisPitch, pelvisYaw, pelvisRoll);
    }
    if (torsoRef.current) {
      torsoRef.current.rotation.set(torsoPitch, torsoYaw, torsoRoll);
    }
    if (headRef.current) {
      headRef.current.rotation.set(headPitch, headYaw, 0);
    }
    if (braidRef.current) {
      // Garde-Menhir's braided warrior ponytail swings naturally with motion & gale!
      braidRef.current.rotation.x = 0.18 + extraWindBack * 0.45 + Math.sin(ct * 4.6) * 0.08;
      braidRef.current.rotation.z =
        -0.12 + THREE.MathUtils.clamp(-yawRate * 0.08, -0.35, 0.35) + Math.cos(ct * 3.2) * 0.06;
    }
    if (leftLegRef.current) leftLegRef.current.rotation.set(lHipX, 0, lHipZ);
    if (leftKneeRef.current) leftKneeRef.current.rotation.x = lKneeX;
    if (rightLegRef.current) rightLegRef.current.rotation.set(rHipX, 0, rHipZ);
    if (rightKneeRef.current) rightKneeRef.current.rotation.x = rKneeX;

    if (leftArmRef.current) leftArmRef.current.rotation.set(lArmX, lArmY, lArmZ);
    if (leftForearmRef.current) leftForearmRef.current.rotation.x = lForearmX;
    if (rightArmRef.current) rightArmRef.current.rotation.set(rArmX, rArmY, rArmZ);
    if (rightForearmRef.current) rightForearmRef.current.rotation.x = rForearmX;

    if (frontTassetRef.current) {
      frontTassetRef.current.rotation.x = -0.1 - Math.max(Math.abs(lHipX), Math.abs(rHipX)) * 0.35;
    }
    if (backTassetRef.current) {
      backTassetRef.current.rotation.x = 0.12 + Math.max(Math.abs(lHipX), Math.abs(rHipX)) * 0.32;
    }

    // 5. TRUE VERTEX-ANIMATED FLOWING CLOAK (scales cleanly with FF7 slow-motion `ct`!)
    const posAttr = cloakData.geo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const { restX, restY, restZ, uArr, vArr, count } = cloakData;

    const stormGust = 0.55 + Math.sin(ct * 1.45) * 0.24 + Math.sin(ct * 3.1) * 0.14;
    const windSideX =
      -0.44 * stormGust + THREE.MathUtils.clamp(-yawRate * 0.14, -0.55, 0.55) + extraWindSide;
    const windBackZ = 0.26 * stormGust + extraWindBack;
    const waveTime = ct * 5.2;

    for (let i = 0; i < count; i++) {
      const v = vArr[i];
      const u = uArr[i];
      const v2 = v * v;
      const v3 = v2 * v;

      const travel1 = Math.sin(v * 6.8 - waveTime + u * 2.6);
      const travel2 = Math.cos(v * 11.2 - waveTime * 1.45 - u * 4.1);
      const hemFlutter = (travel1 * 0.078 + travel2 * 0.032) * (0.35 + stormGust * 0.65);

      const dx = windSideX * v2 + travel1 * 0.055 * v2;
      const dz = windBackZ * v2 + hemFlutter * v + Math.abs(windSideX) * 0.12 * v3;
      const liftY = Math.min(0.42, (Math.abs(dx) + Math.abs(dz)) * 0.26) * v;

      const idx3 = i * 3;
      arr[idx3] = restX[i] + dx;
      arr[idx3 + 1] = restY[i] + liftY;
      arr[idx3 + 2] = restZ[i] + dz;
    }
    posAttr.needsUpdate = true;
    anim.frameCounter = (anim.frameCounter + 1) & 1;
    if (anim.frameCounter === 0) {
      cloakData.geo.computeVertexNormals();
    }

    // 6. Wrought-Iron & Brass Belt Lantern damped pendulum physics
    const kSpring = 38.0;
    const damping = 5.6;
    const walkImpulse = !isBattle && p.speed > 0.3 ? Math.sin(anim.walkPhase) * 0.78 : 0;
    const drivePitch = THREE.MathUtils.clamp(-localFwdAcc * 0.042 + walkImpulse * 0.34, -1.1, 1.1);
    const driveRoll = THREE.MathUtils.clamp(localRightAcc * 0.042 - yawRate * 0.11, -1.0, 1.0);

    anim.lanternPitchVel +=
      (-kSpring * (anim.lanternPitch - drivePitch * 0.35) - damping * anim.lanternPitchVel) * effDt;
    anim.lanternRollVel +=
      (-kSpring * (anim.lanternRoll - driveRoll * 0.35) - damping * anim.lanternRollVel) * effDt;
    anim.lanternPitch = THREE.MathUtils.clamp(anim.lanternPitch + anim.lanternPitchVel * effDt, -0.7, 0.7);
    anim.lanternRoll = THREE.MathUtils.clamp(anim.lanternRoll + anim.lanternRollVel * effDt, -0.6, 0.6);

    if (lanternSwingRef.current) {
      lanternSwingRef.current.rotation.set(
        anim.lanternPitch + Math.sin(ct * 2.5) * 0.024,
        0,
        anim.lanternRoll + 0.06
      );
    }

    // 7. Update combat VFX meshes
    if (slashArcRef.current) {
      mats.slashMat.opacity = slashOpacity;
      slashArcRef.current.visible = slashOpacity > 0.02;
      slashArcRef.current.scale.setScalar(slashScale);
      slashArcRef.current.rotation.set(slashRotX, 0, slashRotZ);
    }

    if (counterArcRef.current) {
      mats.counterSlashMat.opacity = counterSlashOpacity;
      counterArcRef.current.visible = counterSlashOpacity > 0.02;
      counterArcRef.current.scale.setScalar(counterSlashScale);
      counterArcRef.current.rotation.set(Math.PI * 0.55, 0, -0.45 + ct * 4.5);
    }

    if (parryGroupRef.current && parryRingRef.current) {
      const showParry = parryOpacity > 0.02;
      parryGroupRef.current.visible = showParry;
      if (showParry) {
        mats.parryRingMat.opacity = parryOpacity;
        mats.parrySparkMat.opacity = parryOpacity;
        const rScale = 0.55 + parryBurstProgress * 1.35;
        parryRingRef.current.scale.setScalar(rScale);
        parryRingRef.current.rotation.z = ct * 4.2;
        for (let i = 0; i < SPARK_ANGLES.length; i++) {
          const sp = parrySparkRefs.current[i];
          if (!sp) continue;
          const ang = SPARK_ANGLES[i] + parryBurstProgress * 0.7;
          const dist = 0.22 + parryBurstProgress * 1.15;
          sp.position.set(Math.cos(ang) * dist, Math.sin(ang) * dist, 0);
          sp.rotation.z = ang;
          sp.scale.set(1.1 - parryBurstProgress * 0.65, 0.22, 0.22);
        }
      }
    }

    if (dodgeMistGroupRef.current && dodgeMistMainRef.current && dodgeMistTrailRef.current) {
      const showMist = mistOpacity > 0.02;
      dodgeMistGroupRef.current.visible = showMist;
      if (showMist) {
        mats.mistMat.opacity = mistOpacity;
        dodgeMistMainRef.current.position.set(mistOffsetX * 0.45, 0.94, mistOffsetZ);
        dodgeMistMainRef.current.scale.set(1.05, 0.85, 1.05);
        dodgeMistTrailRef.current.position.set(mistOffsetX, 0.8, mistOffsetZ + 0.34);
        dodgeMistTrailRef.current.scale.set(0.78, 0.68, 0.78);
      }
    }

    if (castCircleGroupRef.current && castOuterRingRef.current && castInnerRingRef.current) {
      const showCast = castCircleOpacity > 0.02;
      castCircleGroupRef.current.visible = showCast;
      if (showCast) {
        mats.castRingMat.opacity = castCircleOpacity;
        mats.castGoldRingMat.opacity = castCircleOpacity * 0.82;
        castCircleGroupRef.current.scale.setScalar(castCircleScale);
        castOuterRingRef.current.rotation.z = ct * 1.9;
        castInnerRingRef.current.rotation.z = -ct * 3.1;
      }
    }

    // 8. Weapon rune glow & hurt flash
    const baseMagicBoost =
      p.counterWindowTimer > 0
        ? 2.4 + Math.sin(t * 16) * 0.5
        : p.veilVisionTimer > 0
        ? 1.9
        : 1.15;
    mats.magic.emissiveIntensity = baseMagicBoost + counterGlowBoost;

    if (isHurtFlash) {
      mats.cloak.emissive.setHex(0x8c1e1e);
      mats.cloak.emissiveIntensity = 0.75;
      mats.torsoMat.emissive.setHex(0x8c1e1e);
      mats.torsoMat.emissiveIntensity = 0.7;
    } else {
      mats.cloak.emissive.setHex(0x000000);
      mats.cloak.emissiveIntensity = 0;
      mats.torsoMat.emissive.setHex(0x000000);
      mats.torsoMat.emissiveIntensity = 0;
    }

    // 9. Belt lantern light (amber #eb9c38 for 3 classes; eerie marsh-green #4ff0b0 for Ombrier!)
    if (lanternLightRef.current) {
      const flicker = 1 + Math.sin(t * 9.2) * 0.065 + Math.cos(t * 15.1) * 0.04;
      lanternLightRef.current.intensity = lanternOn ? (isOmbrier ? 4.8 : 4.4) * flicker : 0;
    }
  });

  // Class-specific silhouette proportion modifiers!
  const buildScaleX =
    classId === 'garde-menhir'
      ? 1.12
      : classId === 'barde-tisseur'
      ? 0.94
      : classId === 'ombrier-yeun'
      ? 0.92
      : 1.0;
  const buildScaleY =
    classId === 'ombrier-yeun' ? 1.05 : classId === 'garde-menhir' ? 1.02 : 1.0;
  const buildScaleZ = classId === 'garde-menhir' ? 1.08 : classId === 'ombrier-yeun' ? 0.92 : 1.0;

  // Passeur d'Écume sheaths boarding saber diagonally on back in FOOT, draws in BATTLE
  const saberDrawn = classId === 'passeur-ecume' && isBattleMode;

  return (
    <>
      <group ref={rootRef} visible={visible}>
        {/* ARTICULATED PELVIS ROOT (class-tailored build scale!) */}
        <group
          ref={pelvisRef}
          position={[0, 0.96, 0]}
          scale={[buildScaleX, buildScaleY, buildScaleZ]}
        >
          {/* Pelvis / hip core */}
          <mesh position={[0, 0, 0]} material={mats.breeches} castShadow>
            <boxGeometry args={[0.28, 0.14, 0.18]} />
          </mesh>

          {/* Class-Specific Waist Belt / Rope Sash */}
          {classId === 'passeur-ecume' ? (
            <group position={[0, 0.04, 0]}>
              {/* Coiled maritime hemp rope waist-sash */}
              <mesh rotation={[Math.PI * 0.5, 0, 0]} material={mats.rope}>
                <torusGeometry args={[0.178, 0.028, 7, 16]} />
              </mesh>
              <mesh position={[0, -0.032, 0]} rotation={[Math.PI * 0.5, 0, 0]} material={mats.rope}>
                <torusGeometry args={[0.182, 0.025, 7, 16]} />
              </mesh>
              {/* Hanging brass astrolabe on left hip */}
              <group position={[-0.19, -0.1, -0.04]} rotation={[0, 0.4, 0.15]}>
                <mesh material={mats.goldCirclet}>
                  <torusGeometry args={[0.048, 0.01, 6, 14]} />
                </mesh>
                <mesh material={mats.bronze}>
                  <boxGeometry args={[0.08, 0.012, 0.01]} />
                </mesh>
              </group>
            </group>
          ) : (
            <>
              <mesh position={[0, 0.04, 0]} material={mats.leatherDark} castShadow>
                <cylinderGeometry args={[0.172, 0.182, 0.088, 12]} />
              </mesh>
              <mesh position={[0, 0.04, -0.175]} material={classId === 'barde-tisseur' ? mats.goldCirclet : mats.forgedSteel}>
                <boxGeometry args={[0.075, 0.068, 0.032]} />
              </mesh>
            </>
          )}

          {/* CLASS-SPECIFIC LOWER COAT-TAILS / WAR-TASSETS / EMBROIDERED STOLE / MARSH SHROUD */}
          {classId === 'garde-menhir' && (
            <>
              {/* Heavy layered studded leather war-tassets (dolmen-combat.jpeg!) */}
              <mesh ref={frontTassetRef} position={[0, -0.18, -0.125]} rotation={[-0.1, 0, 0]} material={mats.studdedLeather} castShadow>
                <boxGeometry args={[0.25, 0.38, 0.036]} />
              </mesh>
              <mesh ref={backTassetRef} position={[0, -0.18, 0.125]} rotation={[0.12, 0, 0]} material={mats.studdedLeather} castShadow>
                <boxGeometry args={[0.28, 0.4, 0.036]} />
              </mesh>
              <mesh position={[-0.165, -0.17, 0]} rotation={[0, 0, -0.14]} material={mats.studdedLeather} castShadow>
                <boxGeometry args={[0.038, 0.38, 0.22]} />
              </mesh>
              <mesh position={[0.165, -0.17, 0]} rotation={[0, 0, 0.14]} material={mats.studdedLeather} castShadow>
                <boxGeometry args={[0.038, 0.38, 0.22]} />
              </mesh>
              {/* Short steel side-sword in leather scabbard on left hip! */}
              <group position={[-0.21, -0.16, 0.04]} rotation={[0.42, 0.15, 0.22]}>
                <mesh material={mats.leatherDark} castShadow>
                  <boxGeometry args={[0.045, 0.62, 0.028]} />
                </mesh>
                <mesh position={[0, -0.32, 0]} material={mats.forgedSteel}>
                  <coneGeometry args={[0.026, 0.09, 4]} />
                </mesh>
                <mesh position={[0, 0.33, 0]} material={mats.forgedSteel}>
                  <boxGeometry args={[0.15, 0.022, 0.028]} />
                </mesh>
                <mesh position={[0, 0.41, 0]} material={mats.wood}>
                  <cylinderGeometry args={[0.015, 0.018, 0.14, 6]} />
                </mesh>
              </group>
            </>
          )}

          {classId === 'passeur-ecume' && (
            <>
              {/* Long flared wet slate-navy oilskin coat-tails hanging past the knees */}
              <mesh ref={frontTassetRef} position={[-0.1, -0.25, -0.12]} rotation={[-0.08, 0.18, -0.06]} material={mats.torsoMat} castShadow>
                <boxGeometry args={[0.16, 0.56, 0.026]} />
              </mesh>
              <mesh position={[0.1, -0.25, -0.12]} rotation={[-0.08, -0.18, 0.06]} material={mats.torsoMat} castShadow>
                <boxGeometry args={[0.16, 0.56, 0.026]} />
              </mesh>
              <mesh ref={backTassetRef} position={[0, -0.27, 0.125]} rotation={[0.14, 0, 0]} material={mats.torsoMat} castShadow>
                <boxGeometry args={[0.32, 0.6, 0.028]} />
              </mesh>
              <mesh position={[-0.165, -0.26, 0]} rotation={[0, 0, -0.14]} material={mats.torsoMat} castShadow>
                <boxGeometry args={[0.028, 0.56, 0.23]} />
              </mesh>
              <mesh position={[0.165, -0.26, 0]} rotation={[0, 0, 0.14]} material={mats.torsoMat} castShadow>
                <boxGeometry args={[0.028, 0.56, 0.23]} />
              </mesh>
            </>
          )}

          {classId === 'barde-tisseur' && (
            <>
              {/* Long embroidered scholar's stole / tabard w/ gold Celtic knot borders */}
              <mesh ref={frontTassetRef} position={[0, -0.28, -0.125]} rotation={[-0.07, 0, 0]} material={mats.embroideredTrim} castShadow>
                <boxGeometry args={[0.2, 0.62, 0.026]} />
              </mesh>
              <mesh ref={backTassetRef} position={[0, -0.28, 0.125]} rotation={[0.1, 0, 0]} material={mats.embroideredTrim} castShadow>
                <boxGeometry args={[0.28, 0.62, 0.028]} />
              </mesh>
              <mesh position={[-0.155, -0.24, 0]} rotation={[0, 0, -0.12]} material={mats.torsoMat} castShadow>
                <boxGeometry args={[0.026, 0.52, 0.22]} />
              </mesh>
              <mesh position={[0.155, -0.24, 0]} rotation={[0, 0, 0.12]} material={mats.torsoMat} castShadow>
                <boxGeometry args={[0.026, 0.52, 0.22]} />
              </mesh>
              {/* Engraved belt dirk on left hip */}
              <group position={[-0.19, -0.12, 0.04]} rotation={[0.38, 0, 0.18]}>
                <mesh material={mats.leatherDark}>
                  <coneGeometry args={[0.025, 0.34, 5]} />
                </mesh>
                <mesh position={[0, 0.19, 0]} material={mats.goldCirclet}>
                  <boxGeometry args={[0.09, 0.022, 0.03]} />
                </mesh>
                <mesh position={[0, 0.26, 0]} material={mats.wood}>
                  <cylinderGeometry args={[0.015, 0.018, 0.11, 6]} />
                </mesh>
              </group>
            </>
          )}

          {classId === 'ombrier-yeun' && (
            <>
              {/* Ragged moss-and-peat marsh skirt + hanging bone & herb fetishes */}
              <mesh ref={frontTassetRef} position={[0, -0.27, -0.12]} rotation={[-0.08, 0, 0]} material={mats.torsoMat} castShadow>
                <boxGeometry args={[0.22, 0.58, 0.024]} />
              </mesh>
              <mesh ref={backTassetRef} position={[0, -0.29, 0.12]} rotation={[0.12, 0, 0]} material={mats.torsoMat} castShadow>
                <boxGeometry args={[0.26, 0.62, 0.024]} />
              </mesh>
              <mesh position={[-0.15, -0.25, 0]} rotation={[0, 0, -0.12]} material={mats.cloak} castShadow>
                <boxGeometry args={[0.024, 0.54, 0.2]} />
              </mesh>
              <mesh position={[0.15, -0.25, 0]} rotation={[0, 0, 0.12]} material={mats.cloak} castShadow>
                <boxGeometry args={[0.024, 0.54, 0.2]} />
              </mesh>
              {/* Hanging bone & glowing herb fetish bundle on left hip */}
              <group position={[-0.195, -0.05, -0.02]}>
                <mesh material={mats.leatherDark}>
                  <boxGeometry args={[0.07, 0.12, 0.1]} />
                </mesh>
                <mesh position={[-0.02, -0.1, 0.03]} rotation={[0.2, 0, 0.3]} material={mats.bone}>
                  <cylinderGeometry args={[0.012, 0.009, 0.16, 5]} />
                </mesh>
                <mesh position={[0.02, -0.11, -0.02]} rotation={[-0.2, 0, -0.25]} material={mats.bone}>
                  <cylinderGeometry args={[0.011, 0.009, 0.14, 5]} />
                </mesh>
                <mesh position={[-0.015, -0.08, 0.05]} material={mats.magic}>
                  <octahedronGeometry args={[0.03, 0]} />
                </mesh>
              </group>
            </>
          )}

          {/* SWINGING WROUGHT-IRON & BRASS BELT LANTERN ON RIGHT HIP (amber OR Ombrier eerie marsh-green!) */}
          <group position={[0.215, -0.01, 0.055]}>
            <group ref={lanternSwingRef}>
              <mesh position={[0, -0.02, 0]} material={mats.forgedSteel}>
                <torusGeometry args={[0.024, 0.006, 6, 10]} />
              </mesh>
              <mesh position={[0, -0.065, 0]} material={mats.forgedSteel} castShadow>
                <coneGeometry args={[0.072, 0.058, 6]} />
              </mesh>
              <mesh
                position={[0, -0.145, 0]}
                material={lanternOn ? mats.lanternGlass : mats.lanternOff}
              >
                <cylinderGeometry args={[0.052, 0.044, 0.125, 6]} />
              </mesh>
              {[0, 1.57, 3.14, 4.71].map((ang, i) => (
                <mesh
                  key={i}
                  position={[Math.cos(ang) * 0.054, -0.145, Math.sin(ang) * 0.054]}
                  material={mats.forgedSteel}
                >
                  <boxGeometry args={[0.01, 0.135, 0.01]} />
                </mesh>
              ))}
              <mesh position={[0, -0.215, 0]} material={mats.bronze}>
                <cylinderGeometry args={[0.058, 0.046, 0.028, 6]} />
              </mesh>
              <pointLight
                ref={lanternLightRef}
                position={[0.14, -0.14, 0.08]}
                color={lanternHex}
                intensity={lanternOn ? 4.4 : 0}
                distance={11.5}
                decay={1.85}
              />
            </group>
          </group>

          {/* ARTICULATED REALISTIC LEFT LEG */}
          <group ref={leftLegRef} position={[-0.112, -0.02, 0]}>
            <mesh geometry={bodyGeos.thighGeo} material={mats.breeches} castShadow />
            <group ref={leftKneeRef} position={[0, -0.44, 0]}>
              <mesh geometry={bodyGeos.bootGeo} material={mats.leatherDark} castShadow />
              {/* Garde-Menhir fur-cuffed iron-buckled war boots vs turned leather cuffs */}
              <mesh
                position={[0, -0.055, 0]}
                material={classId === 'garde-menhir' ? mats.wolfFur : mats.leatherMid}
              >
                <cylinderGeometry args={[0.096, 0.09, 0.085, 10]} />
              </mesh>
              <mesh position={[0, -0.46, -0.052]} material={mats.leatherDark} castShadow>
                <boxGeometry args={[0.106, 0.082, 0.24]} />
              </mesh>
            </group>
          </group>

          {/* ARTICULATED REALISTIC RIGHT LEG */}
          <group ref={rightLegRef} position={[0.112, -0.02, 0]}>
            <mesh geometry={bodyGeos.thighGeo} material={mats.breeches} castShadow />
            <group ref={rightKneeRef} position={[0, -0.44, 0]}>
              <mesh geometry={bodyGeos.bootGeo} material={mats.leatherDark} castShadow />
              <mesh
                position={[0, -0.055, 0]}
                material={classId === 'garde-menhir' ? mats.wolfFur : mats.leatherMid}
              >
                <cylinderGeometry args={[0.096, 0.09, 0.085, 10]} />
              </mesh>
              <mesh position={[0, -0.46, -0.052]} material={mats.leatherDark} castShadow>
                <boxGeometry args={[0.106, 0.082, 0.24]} />
              </mesh>
            </group>
          </group>

          {/* ARTICULATED UPPER TORSO (Hand-Textured Class Armor / Sea-Coat / Embroidered Robe / Marsh Shroud) */}
          <group ref={torsoRef} position={[0, 0.05, 0]}>
            <mesh geometry={bodyGeos.torsoGeo} material={mats.torsoMat} castShadow />
            <mesh geometry={bodyGeos.torsoGeo} scale={[1.024, 1.008, 1.024]} material={mats.outline} />

            {/* Diagonal leather baldric strap across chest/back */}
            <mesh position={[0, 0.26, 0]} rotation={[0, 0, -0.62]} material={mats.leatherDark}>
              <boxGeometry args={[0.06, 0.56, 0.31]} />
            </mesh>
            <mesh position={[-0.07, 0.34, -0.15]} material={classId === 'barde-tisseur' ? mats.goldCirclet : mats.forgedSteel}>
              <torusGeometry args={[0.026, 0.008, 6, 10]} />
            </mesh>

            {/* CLASS-DISTINCT SHOULDER / COLLAR / BACK GEAR */}
            {classId === 'garde-menhir' && (
              <>
                {/* Thick layered grey-brown Wolf-Fur Mantle draped across shoulders & back (dolmen-combat.jpeg!) */}
                <mesh position={[0, 0.47, 0.02]} scale={[1.22, 1.0, 0.96]} material={mats.wolfFur} castShadow>
                  <coneGeometry args={[0.35, 0.28, 12]} />
                </mesh>
                <mesh position={[0, 0.53, 0.01]} rotation={[Math.PI * 0.5, 0, 0]} material={mats.wolfFur} castShadow>
                  <torusGeometry args={[0.165, 0.068, 8, 14]} />
                </mesh>
                <mesh position={[0, 0.42, 0.16]} rotation={[0.25, 0, 0]} material={mats.wolfFur} castShadow>
                  <boxGeometry args={[0.42, 0.24, 0.11]} />
                </mesh>
                {/* Wide riveted dark-iron & leather 3-lame shoulder pauldrons */}
                {([-1, 1] as const).map((side) => (
                  <group key={side} position={[side * 0.245, 0.45, 0]} rotation={[0, 0, -side * 0.26]}>
                    <mesh material={mats.pauldronSteel} castShadow>
                      <sphereGeometry args={[0.118, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
                    </mesh>
                    <mesh position={[side * 0.022, -0.048, 0]} rotation={[0, 0, -side * 0.16]} material={mats.studdedLeather} castShadow>
                      <cylinderGeometry args={[0.105, 0.116, 0.056, 10]} />
                    </mesh>
                    <mesh position={[side * 0.04, -0.098, 0]} rotation={[0, 0, -side * 0.22]} material={mats.pauldronSteel} castShadow>
                      <cylinderGeometry args={[0.095, 0.105, 0.05, 10]} />
                    </mesh>
                  </group>
                ))}
              </>
            )}

            {classId === 'passeur-ecume' && (
              <>
                {/* Tall upturned oilskin storm collar + salt-stained wool sea-scarf */}
                <mesh position={[0, 0.53, 0.03]} material={mats.torsoMat} castShadow>
                  <cylinderGeometry args={[0.175, 0.155, 0.15, 10, 1, true, -Math.PI * 0.72, Math.PI * 1.44]} />
                </mesh>
                <mesh position={[0, 0.53, 0]} rotation={[Math.PI * 0.5, 0, 0]} material={mats.seaScarf} castShadow>
                  <torusGeometry args={[0.135, 0.052, 8, 14]} />
                </mesh>
                {/* Trailing sea-scarf tail draping over back-right shoulder */}
                <mesh position={[0.1, 0.36, 0.16]} rotation={[0.16, 0, 0.12]} material={mats.seaScarf}>
                  <boxGeometry args={[0.11, 0.34, 0.035]} />
                </mesh>
                {/* Weathered leather sea-coat shoulder yoke */}
                <mesh position={[0, 0.47, 0.01]} scale={[1.1, 1, 0.86]} material={mats.leatherDark} castShadow>
                  <coneGeometry args={[0.29, 0.16, 12]} />
                </mesh>
                {/* LONG BARBED IRON WHALING HARPOON strapped diagonally across back! */}
                <group position={[-0.02, 0.32, 0.205]} rotation={[0.04, 0, 0.54]}>
                  <mesh material={mats.wood} castShadow>
                    <cylinderGeometry args={[0.02, 0.024, 1.54, 7]} />
                  </mesh>
                  <mesh position={[0, 0.8, 0]} material={mats.bladeSteel} castShadow>
                    <coneGeometry args={[0.052, 0.24, 4]} />
                  </mesh>
                  <mesh position={[0.042, 0.68, 0]} rotation={[0, 0, -0.62]} material={mats.bladeSteel}>
                    <coneGeometry args={[0.022, 0.14, 4]} />
                  </mesh>
                  <mesh position={[0, 0.56, 0]} material={mats.rope}>
                    <torusGeometry args={[0.038, 0.012, 6, 10]} />
                  </mesh>
                </group>
                {/* Diagonal leather back-scabbard for curved boarding saber (drawn in BATTLE!) */}
                <group position={[0.03, 0.24, 0.185]} rotation={[0.04, 0, -0.48]}>
                  <mesh material={mats.leatherMid} castShadow>
                    <boxGeometry args={[0.062, 0.9, 0.034]} />
                  </mesh>
                  <mesh position={[0, -0.46, 0]} material={mats.bronze}>
                    <coneGeometry args={[0.034, 0.1, 4]} />
                  </mesh>
                  {!saberDrawn && (
                    <group position={[0, 0.47, 0]}>
                      <mesh material={mats.goldCirclet} castShadow>
                        <boxGeometry args={[0.2, 0.028, 0.036]} />
                      </mesh>
                      <mesh position={[0, 0.11, 0]} material={mats.leatherDark}>
                        <cylinderGeometry args={[0.018, 0.02, 0.2, 7]} />
                      </mesh>
                      <mesh position={[0.04, 0.09, 0]} rotation={[0, 0, 0]} material={mats.goldCirclet}>
                        <torusGeometry args={[0.095, 0.012, 6, 10, Math.PI]} />
                      </mesh>
                    </group>
                  )}
                </group>
              </>
            )}

            {classId === 'barde-tisseur' && (
              <>
                {/* Embroidered scholar stole over shoulders + lowered resting cowl */}
                <mesh position={[0, 0.46, 0.02]} scale={[1.08, 1, 0.88]} material={mats.embroideredTrim} castShadow>
                  <coneGeometry args={[0.3, 0.2, 12]} />
                </mesh>
                <mesh position={[0, 0.48, 0.15]} rotation={[0.35, 0, 0]} material={mats.cloak}>
                  <sphereGeometry args={[0.13, 9, 8]} />
                </mesh>
                {/* SCULPTED CARVED-WOOD BRETON CELTIC HARP / LYRE strapped visibly across upper back! */}
                <group position={[0.02, 0.34, 0.22]} rotation={[0.06, 0, -0.26]}>
                  {/* Curved wooden soundbox (right spine) */}
                  <mesh position={[0.12, -0.02, 0]} rotation={[0, 0, -0.18]} material={mats.harpWood} castShadow>
                    <boxGeometry args={[0.075, 0.56, 0.065]} />
                  </mesh>
                  {/* Graceful arched forepillar (left curved pillar) */}
                  <mesh position={[-0.12, 0.0, 0]} rotation={[0, 0, 0.15]} material={mats.harpWood} castShadow>
                    <cylinderGeometry args={[0.024, 0.028, 0.56, 7]} />
                  </mesh>
                  {/* Arched carved harmonic neck across top */}
                  <mesh position={[0, 0.27, 0]} rotation={[0, 0, 0.18]} material={mats.goldCirclet} castShadow>
                    <boxGeometry args={[0.3, 0.048, 0.042]} />
                  </mesh>
                  {/* Base knee block */}
                  <mesh position={[0, -0.26, 0]} material={mats.harpWood}>
                    <boxGeometry args={[0.24, 0.055, 0.055]} />
                  </mesh>
                  {/* 5 Gleaming Golden Harp Strings */}
                  {HARP_STRING_X.map((sx, idx) => (
                    <mesh key={idx} position={[sx, 0.01, 0]} material={mats.goldCirclet}>
                      <cylinderGeometry args={[0.0045, 0.0045, 0.5, 4]} />
                    </mesh>
                  ))}
                </group>
              </>
            )}

            {classId === 'ombrier-yeun' && (
              <>
                {/* Tattered peat-and-moss druid cowl mantle + bone necklace fetishes */}
                <mesh position={[0, 0.47, 0.02]} scale={[1.12, 1, 0.9]} material={mats.cloak} castShadow>
                  <coneGeometry args={[0.32, 0.24, 11]} />
                </mesh>
                <mesh position={[0, 0.52, 0.01]} rotation={[Math.PI * 0.5, 0, 0]} material={mats.cloak}>
                  <torusGeometry args={[0.145, 0.052, 8, 12]} />
                </mesh>
                {/* Pale bone fetish charms hanging across upper back & chest */}
                {[-0.1, 0, 0.1].map((bx, i) => (
                  <mesh
                    key={i}
                    position={[bx, 0.36 - Math.abs(bx) * 0.3, 0.175]}
                    rotation={[0.12, 0, bx * 1.4]}
                    material={mats.bone}
                  >
                    <cylinderGeometry args={[0.011, 0.008, 0.13, 5]} />
                  </mesh>
                ))}
              </>
            )}

            {/* Bronze Celtic Round Brooch pinning the cloak (+Z back) */}
            <group position={[classId === 'passeur-ecume' ? -0.16 : -0.04, 0.45, 0.175]}>
              <mesh rotation={[Math.PI * 0.5, 0, 0]} material={mats.bronze} castShadow>
                <cylinderGeometry args={[0.064, 0.064, 0.026, 14]} />
              </mesh>
              <mesh position={[0, 0, 0.014]} material={mats.leatherDark}>
                <torusGeometry args={[0.042, 0.01, 6, 12]} />
              </mesh>
            </group>

            {/* TRUE VERTEX-ANIMATED FLOWING MEDIEVAL CLOAK */}
            <mesh
              geometry={cloakData.geo}
              position={[0, 0.46, 0.145]}
              material={mats.cloak}
              castShadow
              receiveShadow
            />

            {/* =============================================================== */}
            {/* 4 COMPLETELY DISTINCT CLASS HEADS / HAIR / HEADGEAR!            */}
            {/* =============================================================== */}
            <group ref={headRef} position={[0, 0.56, 0.005]}>
              <mesh position={[0, -0.02, 0]} material={mats.skin}>
                <cylinderGeometry args={[0.054, 0.064, 0.09, 8]} />
              </mesh>

              {/* 1. GARDE-MENHIR: UNHOODED rugged warrior, shaved temples & swinging braided topknot! */}
              {classId === 'garde-menhir' && (
                <group>
                  <mesh geometry={bodyGeos.headGeo} material={mats.skin} castShadow />
                  {/* Rugged beard / strong jawline shadow */}
                  <mesh position={[0, 0.05, -0.065]} material={mats.hairWarrior}>
                    <boxGeometry args={[0.095, 0.065, 0.058]} />
                  </mesh>
                  {/* Swept warrior hair crown (shaved temples visible on sides!) */}
                  <mesh position={[0, 0.2, 0.01]} material={mats.hairWarrior} castShadow>
                    <boxGeometry args={[0.115, 0.075, 0.19]} />
                  </mesh>
                  {/* Swinging braided dark-blond warrior topknot & ponytail! */}
                  <group ref={braidRef} position={[0, 0.21, 0.11]}>
                    <mesh material={mats.leatherDark}>
                      <torusGeometry args={[0.032, 0.01, 6, 10]} />
                    </mesh>
                    <mesh position={[0, -0.1, 0.04]} rotation={[0.35, 0, 0]} material={mats.hairWarrior} castShadow>
                      <capsuleGeometry args={[0.026, 0.18, 4, 7]} />
                    </mesh>
                    <mesh position={[0, -0.22, 0.08]} rotation={[0.4, 0, 0]} material={mats.hairWarrior}>
                      <coneGeometry args={[0.026, 0.1, 6]} />
                    </mesh>
                  </group>
                </group>
              )}

              {/* 2. PASSEUR D'ÉCUME: Weathered Breton sea-cap / folded rain-tricorn + wool scarf! */}
              {classId === 'passeur-ecume' && (
                <group>
                  <mesh geometry={bodyGeos.headGeo} material={mats.skin} castShadow />
                  {/* Lower face wrapped in heavy salt-stained sea-scarf */}
                  <mesh position={[0, 0.06, -0.01]} material={mats.seaScarf}>
                    <cylinderGeometry args={[0.102, 0.108, 0.09, 10]} />
                  </mesh>
                  {/* Dark windswept hair tucked under sea-cap */}
                  <mesh position={[0, 0.14, 0.04]} material={mats.hairDark}>
                    <sphereGeometry args={[0.096, 9, 8]} />
                  </mesh>
                  {/* Weathered dark knit Breton sea-cap / folded maritime rain-tricorn */}
                  <mesh position={[0, 0.2, 0.01]} rotation={[-0.12, 0, 0]} material={mats.torsoMat} castShadow>
                    <cylinderGeometry args={[0.095, 0.115, 0.1, 10]} />
                  </mesh>
                  {/* Upturned folded sailor brim */}
                  <mesh position={[0, 0.165, 0.0]} rotation={[-0.12, 0, 0]} material={mats.leatherDark} castShadow>
                    <torusGeometry args={[0.118, 0.026, 7, 14]} />
                  </mesh>
                  <mesh position={[0, 0.24, 0.04]} rotation={[-0.4, 0, 0]} material={mats.torsoMat}>
                    <sphereGeometry args={[0.088, 9, 7]} />
                  </mesh>
                </group>
              )}

              {/* 3. BARDE-TISSEUR: UNHOODED dark-haired mystic skald crowned w/ antique-gold Celtic circlet! */}
              {classId === 'barde-tisseur' && (
                <group>
                  <mesh geometry={bodyGeos.headGeo} material={mats.skin} castShadow />
                  {/* Flowing shoulder-length dark hair framing face & cascading down neck */}
                  <mesh position={[0, 0.17, 0.02]} material={mats.hairDark} castShadow>
                    <sphereGeometry args={[0.112, 10, 9]} />
                  </mesh>
                  <mesh position={[0, 0.07, 0.075]} rotation={[0.18, 0, 0]} material={mats.hairDark} castShadow>
                    <boxGeometry args={[0.17, 0.22, 0.08]} />
                  </mesh>
                  <mesh position={[-0.085, 0.08, 0.0]} material={mats.hairDark}>
                    <boxGeometry args={[0.045, 0.18, 0.1]} />
                  </mesh>
                  <mesh position={[0.085, 0.08, 0.0]} material={mats.hairDark}>
                    <boxGeometry args={[0.045, 0.18, 0.1]} />
                  </mesh>
                  {/* Tarnished antique-gold Celtic Circlet + Triskell brow crest */}
                  <mesh position={[0, 0.195, 0.0]} rotation={[Math.PI * 0.5 - 0.08, 0, 0]} material={mats.goldCirclet}>
                    <torusGeometry args={[0.112, 0.013, 6, 16]} />
                  </mesh>
                  <mesh position={[0, 0.215, -0.108]} material={mats.goldCirclet}>
                    <octahedronGeometry args={[0.026, 0]} />
                  </mesh>
                </group>
              )}

              {/* 4. OMBRIER DU YEUN: Deep cavernous ragged marsh-hood + BRANCHING DARK STAG-ANTLERS! */}
              {classId === 'ombrier-yeun' && (
                <group>
                  {/* Deep pitch-black hollow face void */}
                  <mesh position={[0, 0.11, -0.05]} material={mats.hoodShadow}>
                    <sphereGeometry args={[0.095, 8, 8]} />
                  </mesh>
                  {/* Sculpted cavernous ragged marsh-hood */}
                  <mesh geometry={bodyGeos.hoodGeo} position={[0, 0, 0.018]} material={mats.cloak} castShadow />
                  <mesh
                    geometry={bodyGeos.hoodGeo}
                    position={[0, 0, 0.018]}
                    scale={[1.032, 1.024, 1.032]}
                    material={mats.outline}
                  />
                  {/* Draped pointed rear marsh-hood tail */}
                  <mesh position={[0, 0.14, 0.15]} rotation={[1.22, 0, 0]} material={mats.cloak}>
                    <coneGeometry args={[0.1, 0.25, 7]} />
                  </mesh>
                  {/* Woven hawthorn twig crown around hood */}
                  <mesh position={[0, 0.21, 0.01]} rotation={[Math.PI * 0.5, 0, 0]} material={mats.briarDark}>
                    <torusGeometry args={[0.125, 0.018, 6, 14]} />
                  </mesh>
                  {/* MAJESTIC BRANCHING DARK STAG-ANTLERS rising behind/out of the druid hood! */}
                  {([-1, 1] as const).map((side) => (
                    <group
                      key={side}
                      position={[side * 0.09, 0.22, 0.02]}
                      rotation={[-0.22, 0, -side * 0.42]}
                    >
                      {/* Main lower antler beam */}
                      <mesh position={[0, 0.13, 0]} material={mats.antlerDark} castShadow>
                        <cylinderGeometry args={[0.013, 0.022, 0.28, 6]} />
                      </mesh>
                      {/* Upper curving main beam */}
                      <mesh position={[side * 0.06, 0.34, -0.03]} rotation={[0.18, 0, -side * 0.35]} material={mats.antlerDark} castShadow>
                        <cylinderGeometry args={[0.008, 0.014, 0.26, 6]} />
                      </mesh>
                      {/* Forward brow tine */}
                      <mesh position={[side * 0.01, 0.15, -0.07]} rotation={[-0.82, 0, -side * 0.15]} material={mats.antlerDark}>
                        <coneGeometry args={[0.011, 0.14, 5]} />
                      </mesh>
                      {/* Mid royal tine */}
                      <mesh position={[side * 0.11, 0.28, 0.01]} rotation={[0.05, 0, -side * 0.85]} material={mats.antlerDark}>
                        <coneGeometry args={[0.01, 0.16, 5]} />
                      </mesh>
                      {/* Crown tip fork */}
                      <mesh position={[side * 0.04, 0.44, -0.07]} rotation={[-0.35, 0, side * 0.22]} material={mats.antlerDark}>
                        <coneGeometry args={[0.008, 0.13, 5]} />
                      </mesh>
                    </group>
                  ))}
                </group>
              )}
            </group>

            {/* ARTICULATED REALISTIC LEFT ARM (+ Ombrier twisted thorny briar vines!) */}
            <group ref={leftArmRef} position={[-0.245, 0.44, 0]}>
              <mesh position={[0, -0.145, 0]} material={mats.sleeveLinen} castShadow>
                <capsuleGeometry args={[0.054, 0.19, 4, 8]} />
              </mesh>
              <group ref={leftForearmRef} position={[0, -0.29, 0]}>
                <mesh position={[0, -0.125, 0]} material={mats.leatherDark} castShadow>
                  <cylinderGeometry args={[0.05, 0.039, 0.25, 8]} />
                </mesh>
                {/* Twisted dark thorny briar vines coiled up Ombrier's left forearm! */}
                {classId === 'ombrier-yeun' && (
                  <mesh geometry={bodyGeos.briarVineGeo} material={mats.briarDark} />
                )}
                <mesh position={[0, -0.275, -0.01]} material={mats.leatherDark} castShadow>
                  <boxGeometry args={[0.068, 0.096, 0.074]} />
                </mesh>
              </group>
            </group>

            {/* ARTICULATED REALISTIC RIGHT ARM + BESPOKE MEDIEVAL CLASS WEAPON */}
            <group ref={rightArmRef} position={[0.245, 0.44, 0]}>
              <mesh position={[0, -0.145, 0]} material={mats.sleeveLinen} castShadow>
                <capsuleGeometry args={[0.054, 0.19, 4, 8]} />
              </mesh>
              <group ref={rightForearmRef} position={[0, -0.29, 0]}>
                <mesh position={[0, -0.125, 0]} material={mats.leatherDark} castShadow>
                  <cylinderGeometry args={[0.05, 0.039, 0.25, 8]} />
                </mesh>
                <mesh position={[0, -0.275, -0.01]} material={mats.leatherDark} castShadow>
                  <boxGeometry args={[0.068, 0.096, 0.074]} />
                </mesh>

                {/* WEAPON MOUNT */}
                <group position={[0, -0.28, -0.045]} rotation={[Math.PI * 0.44, 0, 0]}>
                  {/* 1. Garde-Menhir: Monumental grim engraved granite-iron Runic Warhammer */}
                  {cls.weaponType === 'warhammer' && (
                    <group>
                      <mesh position={[0, 0.46, 0]} material={mats.wood} castShadow>
                        <cylinderGeometry args={[0.024, 0.028, 1.32, 7]} />
                      </mesh>
                      <mesh position={[0, 0.0, 0]} material={mats.leatherDark}>
                        <cylinderGeometry args={[0.03, 0.03, 0.28, 7]} />
                      </mesh>
                      <mesh position={[0, -0.22, 0]} material={mats.forgedSteel}>
                        <octahedronGeometry args={[0.042, 0]} />
                      </mesh>
                      <mesh position={[0, 0.88, 0]} material={mats.forgedSteel}>
                        <boxGeometry args={[0.058, 0.24, 0.038]} />
                      </mesh>
                      <mesh position={[0, 1.04, 0]} material={mats.forgedSteel} castShadow>
                        <boxGeometry args={[0.16, 0.2, 0.38]} />
                      </mesh>
                      <mesh position={[0, 1.04, 0]} scale={[1.05, 1.05, 1.04]} material={mats.outline}>
                        <boxGeometry args={[0.16, 0.2, 0.38]} />
                      </mesh>
                      <mesh position={[0, 1.04, -0.2]} material={mats.bladeSteel}>
                        <boxGeometry args={[0.185, 0.22, 0.042]} />
                      </mesh>
                      <mesh position={[0, 1.04, 0.2]} material={mats.bladeSteel}>
                        <boxGeometry args={[0.185, 0.22, 0.042]} />
                      </mesh>
                      {/* Recessed glowing cyan triskell/diamond runic veins */}
                      <mesh position={[0.084, 1.04, 0]} rotation={[Math.PI * 0.25, 0, 0]} material={mats.magic}>
                        <boxGeometry args={[0.01, 0.085, 0.085]} />
                      </mesh>
                      <mesh position={[-0.084, 1.04, 0]} rotation={[Math.PI * 0.25, 0, 0]} material={mats.magic}>
                        <boxGeometry args={[0.01, 0.085, 0.085]} />
                      </mesh>
                      <mesh position={[0, 0.88, 0]} material={mats.magic}>
                        <cylinderGeometry args={[0.034, 0.034, 0.032, 6]} />
                      </mesh>
                    </group>
                  )}

                  {/* 2. Passeur d'Écume: Curved boarding saber w/ ornate brass basket hilt (drawn in BATTLE) */}
                  {cls.weaponType === 'saber' && saberDrawn && (
                    <group>
                      <mesh position={[0, 0.02, 0]} material={mats.leatherDark}>
                        <cylinderGeometry args={[0.019, 0.022, 0.24, 7]} />
                      </mesh>
                      <mesh position={[0, -0.11, 0]} material={mats.goldCirclet}>
                        <sphereGeometry args={[0.032, 7, 7]} />
                      </mesh>
                      {/* Ornate brass basket hilt */}
                      <mesh position={[0, 0.15, 0]} material={mats.goldCirclet}>
                        <boxGeometry args={[0.055, 0.03, 0.24]} />
                      </mesh>
                      <mesh position={[0, 0.03, -0.1]} rotation={[0, Math.PI * 0.5, 0]} material={mats.goldCirclet}>
                        <torusGeometry args={[0.11, 0.013, 6, 12, Math.PI]} />
                      </mesh>
                      <mesh position={[0.04, 0.06, -0.06]} rotation={[0.18, 0.55, 0]} material={mats.goldCirclet}>
                        <torusGeometry args={[0.088, 0.01, 6, 10, Math.PI]} />
                      </mesh>
                      <mesh position={[0, 0.48, -0.015]} rotation={[0.04, 0, 0]} material={mats.bladeSteel} castShadow>
                        <boxGeometry args={[0.022, 0.66, 0.082]} />
                      </mesh>
                      <mesh position={[0, 0.94, -0.065]} rotation={[0.18, 0, 0]} material={mats.bladeSteel} castShadow>
                        <boxGeometry args={[0.018, 0.36, 0.064]} />
                      </mesh>
                      <mesh position={[0, 0.52, -0.052]} rotation={[0.04, 0, 0]} material={mats.magic}>
                        <boxGeometry args={[0.026, 0.48, 0.012]} />
                      </mesh>
                    </group>
                  )}

                  {/* 3. Barde-Tisseur: Tall gnarled carved ash staff crowned w/ golden-silver Triskell ring & ribbons */}
                  {cls.weaponType === 'staff' && (
                    <group>
                      <mesh position={[0, 0.46, 0]} material={mats.wood} castShadow>
                        <cylinderGeometry args={[0.021, 0.027, 1.66, 7]} />
                      </mesh>
                      <mesh position={[0, -0.38, 0]} material={mats.forgedSteel}>
                        <coneGeometry args={[0.028, 0.12, 6]} />
                      </mesh>
                      <mesh position={[0, 0.02, 0]} material={mats.leatherDark}>
                        <cylinderGeometry args={[0.028, 0.028, 0.24, 7]} />
                      </mesh>
                      <mesh position={[0, 1.3, 0]} material={mats.goldCirclet}>
                        <cylinderGeometry args={[0.038, 0.026, 0.1, 7]} />
                      </mesh>
                      {/* Glowing golden-silver Triskell ring crown */}
                      <mesh position={[0, 1.5, 0]} material={mats.goldCirclet} castShadow>
                        <torusGeometry args={[0.15, 0.022, 7, 18]} />
                      </mesh>
                      <mesh position={[0, 1.5, 0]} material={mats.bladeSteel}>
                        <torusGeometry args={[0.085, 0.012, 6, 14]} />
                      </mesh>
                      <mesh position={[0, 1.5, 0]} material={mats.magic}>
                        <octahedronGeometry args={[0.058, 0]} />
                      </mesh>
                      {/* Fluttering cloth ribbon strips below staff crown */}
                      <mesh position={[0.06, 1.15, 0.02]} rotation={[0.1, 0, -0.25]} material={mats.embroideredTrim}>
                        <boxGeometry args={[0.032, 0.34, 0.008]} />
                      </mesh>
                      <mesh position={[-0.05, 1.12, -0.02]} rotation={[-0.1, 0, 0.22]} material={mats.goldCirclet}>
                        <boxGeometry args={[0.024, 0.28, 0.008]} />
                      </mesh>
                    </group>
                  )}

                  {/* 4. Ombrier du Yeun: Large curved hammered-iron ritual druid sickle pulsing cold Annwn mist */}
                  {cls.weaponType === 'sickle' && (
                    <group>
                      <mesh position={[0, 0.24, 0]} material={mats.wood} castShadow>
                        <cylinderGeometry args={[0.022, 0.026, 0.68, 7]} />
                      </mesh>
                      <mesh position={[0, 0.5, 0]} material={mats.rope}>
                        <cylinderGeometry args={[0.032, 0.03, 0.09, 6]} />
                      </mesh>
                      <mesh position={[0, -0.1, 0]} material={mats.bone}>
                        <torusGeometry args={[0.038, 0.011, 6, 10]} />
                      </mesh>
                      <mesh
                        position={[0, 0.68, -0.23]}
                        rotation={[0, Math.PI * 0.5, 0.32]}
                        material={mats.forgedSteel}
                        castShadow
                      >
                        <torusGeometry args={[0.29, 0.034, 6, 16, Math.PI * 1.2]} />
                      </mesh>
                      <mesh
                        position={[0, 0.68, -0.23]}
                        rotation={[0, Math.PI * 0.5, 0.32]}
                        material={mats.magic}
                      >
                        <torusGeometry args={[0.26, 0.016, 6, 16, Math.PI * 1.14]} />
                      </mesh>
                    </group>
                  )}
                </group>
              </group>
            </group>
          </group>
        </group>

        {/* Curved Sweeping Translucent Steel + Cyan Slash Ribbon Arc */}
        <mesh
          ref={slashArcRef}
          position={[0, 1.18, -1.0]}
          rotation={[Math.PI * 0.5, 0, 0]}
          material={mats.slashMat}
          visible={false}
        >
          <ringGeometry args={[0.85, 1.52, 22, 1, -Math.PI * 0.56, Math.PI * 1.12]} />
        </mesh>

        {/* Secondary Pale-Gold Counter-Slash Arc */}
        <mesh
          ref={counterArcRef}
          position={[0, 1.28, -0.92]}
          rotation={[Math.PI * 0.55, 0, 0]}
          material={mats.counterSlashMat}
          visible={false}
        >
          <ringGeometry args={[0.92, 1.65, 22, 1, -Math.PI * 0.62, Math.PI * 1.24]} />
        </mesh>

        {/* Hot Steel Parry Sparks Burst */}
        <group ref={parryGroupRef} position={[0, 1.22, -0.62]} visible={false}>
          <mesh ref={parryRingRef} material={mats.parryRingMat}>
            <ringGeometry args={[0.38, 0.5, 18]} />
          </mesh>
          {SPARK_ANGLES.map((_, idx) => (
            <mesh
              key={idx}
              ref={(el) => {
                parrySparkRefs.current[idx] = el;
              }}
              material={mats.parrySparkMat}
            >
              <octahedronGeometry args={[0.16, 0]} />
            </mesh>
          ))}
        </group>

        {/* Subtle Smoke / Mist Dodge After-Trail */}
        <group ref={dodgeMistGroupRef} visible={false}>
          <mesh ref={dodgeMistMainRef} position={[0, 0.94, 0.2]} material={mats.mistMat}>
            <sphereGeometry args={[0.58, 10, 8]} />
          </mesh>
          <mesh ref={dodgeMistTrailRef} position={[0, 0.8, 0.52]} material={mats.mistMat}>
            <sphereGeometry args={[0.46, 10, 8]} />
          </mesh>
        </group>

        {/* Etched Ground Runic Invocation Sigil */}
        <group ref={castCircleGroupRef} position={[0, 0.06, 0]} visible={false}>
          <mesh
            ref={castOuterRingRef}
            rotation={[-Math.PI * 0.5, 0, 0]}
            material={mats.castRingMat}
          >
            <ringGeometry args={[1.1, 1.24, 28]} />
          </mesh>
          <mesh
            ref={castInnerRingRef}
            rotation={[-Math.PI * 0.5, 0, 0]}
            position={[0, 0.015, 0]}
            material={mats.castGoldRingMat}
          >
            <ringGeometry args={[0.7, 0.8, 6]} />
          </mesh>
        </group>
      </group>

      {/* World-Space Exploration Spell Shockwave & Runic Shards VFX */}
      <group ref={spellGroupRef} visible={false}>
        <mesh
          ref={spellRingRef}
          rotation={[-Math.PI * 0.5, 0, 0]}
          position={[0, 0.12, 0]}
          material={mats.spellRingMat}
        >
          <ringGeometry args={[0.82, 0.98, 28]} />
        </mesh>
        <mesh ref={spellDomeRef} position={[0, 0.18, 0]} material={mats.spellDomeMat}>
          <sphereGeometry args={[1, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
        </mesh>
        {SHARD_ANGLES.map((_, idx) => (
          <mesh
            key={idx}
            ref={(el) => {
              shardRefs.current[idx] = el;
            }}
            material={mats.magic}
          >
            <octahedronGeometry args={[0.14, 0]} />
          </mesh>
        ))}
      </group>
    </>
  );
}
