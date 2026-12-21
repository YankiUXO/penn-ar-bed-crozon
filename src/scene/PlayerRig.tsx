import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CHARACTER_CLASSES } from '../config/classes';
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

/**
 * Desaturates and darkens a class hex color into bleak 14th-century medieval
 * wet wool / oiled leather tones (matching Gemini_Generated_Gif.gif).
 */
function toGrimMedievalHex(hex: string, maxSat: number, minL: number, maxL: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(
    hsl.h,
    Math.min(hsl.s * 0.52, maxSat),
    THREE.MathUtils.clamp(hsl.l * 0.62, minL, maxL)
  );
  return `#${c.getHexString()}`;
}

const SHARD_ANGLES = [0, 0.785, 1.571, 2.356, 3.142, 3.927, 4.712, 5.498];
const SPARK_ANGLES = [0, 1.047, 2.094, 3.142, 4.189, 5.236];

const HERO_ANIM_DURATIONS: Record<BattleHeroAnim, number> = {
  idle: 1.0,
  lunge: 0.78,
  cast: 0.92,
  parry: 0.45,
  dodge: 0.46,
  counter: 0.96,
  hurt: 0.44,
};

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
 * and flaring wide toward a ragged storm-whipped hem (matching Gemini_Generated_Gif.gif).
 */
function buildSculptedCloakData(): CloakRestData {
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

  for (let i = 0; i < count; i++) {
    const col = i % (segX + 1);
    const row = Math.floor(i / (segX + 1));
    const u = col / segX; // 0 (left) .. 1 (right)
    const v = row / segY; // 0 (top shoulder pin) .. 1 (bottom tattered hem)
    const centeredU = u * 2 - 1; // -1 .. +1

    // Narrow across shoulders (0.44m), flaring gracefully to 1.16m at hem
    const halfWidth = THREE.MathUtils.lerp(0.22, 0.58, Math.pow(v, 0.85));
    // Slight natural asymmetric sweep to the left (-X), matching the GIF silhouette
    const asymShift = -0.06 * v * v;
    const x = centeredU * halfWidth + asymShift;

    // Sculpted ragged tattered hem notches along the bottom rows
    const raggedNotch =
      Math.sin(u * Math.PI * 5.0 + 0.6) * 0.055 +
      Math.cos(u * Math.PI * 9.0 - 0.3) * 0.032 -
      (u > 0.62 ? (u - 0.62) * 0.16 : 0);
    const hemMod = v > 0.72 ? ((v - 0.72) / 0.28) * raggedNotch : 0;
    const y = -v * 1.24 + hemMod;

    // Curve top edge forward slightly to hug shoulder blades; add realistic deep vertical pleats
    const shoulderWrapZ = (1 - v) * (1 - v) * (-0.065 * centeredU * centeredU);
    const baseDrapeZ = 0.03 + v * 0.085;
    const pleatsZ = Math.sin(centeredU * Math.PI * 2.5) * 0.032 * Math.pow(v, 0.7);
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
 * Builds sculpted realistic human torso, draped medieval hood, and tapered cuffed boot
 * LatheGeometries so the 1.88m hero has genuine 7.5-head medieval dark-fantasy proportions.
 */
function buildHeroAnatomicalGeometries() {
  // Tapered athletic torso / leather brigandine (y = 0.02 waist to 0.50 collar)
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
  // Compress depth (Z) slightly so torso has authentic human oval chest cross-section
  torsoGeo.scale(1.06, 1.0, 0.74);
  torsoGeo.computeVertexNormals();

  // Sculpted medieval draped hood (realistic ~0.24m height, tapered crown, folded cowl base)
  const hoodPts = [
    new THREE.Vector2(0.142, -0.02),
    new THREE.Vector2(0.132, 0.04),
    new THREE.Vector2(0.128, 0.12),
    new THREE.Vector2(0.118, 0.19),
    new THREE.Vector2(0.088, 0.245),
    new THREE.Vector2(0.042, 0.275),
    new THREE.Vector2(0.005, 0.285),
  ];
  const hoodGeo = new THREE.LatheGeometry(hoodPts, 12);
  hoodGeo.scale(0.95, 1.0, 1.12);
  hoodGeo.computeVertexNormals();

  // Tall cuffed medieval leather boot (knee local 0 down to -0.44 ankle)
  const bootPts = [
    new THREE.Vector2(0.048, -0.44),
    new THREE.Vector2(0.056, -0.32),
    new THREE.Vector2(0.068, -0.18),
    new THREE.Vector2(0.072, -0.11),
    new THREE.Vector2(0.088, -0.095), // folded leather knee cuff overhang
    new THREE.Vector2(0.092, -0.025),
    new THREE.Vector2(0.076, -0.005),
  ];
  const bootGeo = new THREE.LatheGeometry(bootPts, 10);
  bootGeo.computeVertexNormals();

  // Tapered thigh geometry (hip local 0 down to -0.44 knee)
  const thighPts = [
    new THREE.Vector2(0.064, -0.44),
    new THREE.Vector2(0.072, -0.30),
    new THREE.Vector2(0.085, -0.14),
    new THREE.Vector2(0.092, -0.02),
    new THREE.Vector2(0.075, 0.02),
  ];
  const thighGeo = new THREE.LatheGeometry(thighPts, 10);
  thighGeo.computeVertexNormals();

  return { torsoGeo, hoodGeo, bootGeo, thighGeo };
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

  const leftLegRef = useRef<THREE.Group>(null);
  const leftKneeRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const rightKneeRef = useRef<THREE.Group>(null);

  const leftArmRef = useRef<THREE.Group>(null);
  const leftForearmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const rightForearmRef = useRef<THREE.Group>(null);

  // Coat-tail / tasset refs for natural leg stride clearance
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

  // Precomputed geometries (zero useFrame allocations)
  const cloakData = useMemo(() => buildSculptedCloakData(), []);
  const bodyGeos = useMemo(() => buildHeroAnatomicalGeometries(), []);

  // Zero-allocation procedural animation state
  const animStateRef = useRef({
    walkPhase: 0,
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

  const mats = useMemo(() => {
    // Desaturated grim 14th-century medieval Finistère palette (matching GIF!)
    const grimCloakHex = toGrimMedievalHex(cls.colors.cloak, 0.16, 0.12, 0.18);
    const grimTunicHex = toGrimMedievalHex(cls.colors.tunic, 0.2, 0.14, 0.22);
    const grimAccentHex = toGrimMedievalHex(cls.colors.accent, 0.18, 0.24, 0.36);

    const cloak = createBdToonMaterial(grimCloakHex, {
      hatch: true,
      doubleSide: true,
      hatchRepeat: 3,
      rimColor: '#7a8a8e',
      rimStrength: 0.24,
      rimPower: 3.4,
    });
    const brigandine = createBdToonMaterial('#342820', {
      hatch: true,
      hatchRepeat: 3,
      rimColor: '#7d8788',
      rimStrength: 0.2,
    });
    const tunic = createBdToonMaterial(grimTunicHex, {
      hatch: true,
      hatchRepeat: 2,
    });
    const sleeveLinen = createBdToonMaterial('#47453e', { hatch: true, hatchRepeat: 2 });
    const leatherDark = createBdToonMaterial('#231b15', {
      hatch: true,
      rimColor: '#6d7578',
      rimStrength: 0.22,
    });
    const leatherMid = createBdToonMaterial('#3b2c21', { hatch: true });
    const breeches = createBdToonMaterial('#22201d', { hatch: true });
    const pauldronSteel = createBdToonMaterial('#383a3b', {
      hatch: true,
      rimColor: '#98a6aa',
      rimStrength: 0.34,
      rimPower: 2.8,
    });
    const forgedSteel = createBdToonMaterial('#32393e', {
      hatch: true,
      rimColor: '#9fb0b5',
      rimStrength: 0.36,
    });
    const bladeSteel = createBdToonMaterial('#6b777d', {
      hatch: false,
      rimColor: '#b7c7cc',
      rimStrength: 0.42,
    });
    const accent = createBdToonMaterial(grimAccentHex, { hatch: false });
    const bronze = createBdToonMaterial('#8d713d', {
      emissive: '#3b2b0d',
      emissiveIntensity: 0.25,
    });
    const skin = createBdToonMaterial('#9e816b', { hatch: false });
    const hoodShadow = createBdToonMaterial('#0b0e10', { hatch: false });
    const wood = createBdToonMaterial('#3c2b1e', { textureKind: 'wood', textureRepeat: 2 });
    const bone = createBdToonMaterial('#a69e8a', { hatch: false });
    const magic = createBdToonMaterial('#5ccbc2', {
      emissive: '#4fc2b8',
      emissiveIntensity: 1.25,
    });
    const lanternGlass = new THREE.MeshBasicMaterial({ color: '#eb9c38' });
    const lanternOff = new THREE.MeshBasicMaterial({ color: '#382f24' });
    const slashMat = new THREE.MeshBasicMaterial({
      color: '#7cd6ce',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const counterSlashMat = new THREE.MeshBasicMaterial({
      color: '#d9b366',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const parryRingMat = new THREE.MeshBasicMaterial({
      color: '#f2d9a0',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const parrySparkMat = new THREE.MeshBasicMaterial({
      color: '#f0b854',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const mistMat = new THREE.MeshBasicMaterial({
      color: '#5b8285',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const castRingMat = new THREE.MeshBasicMaterial({
      color: '#5ccbc2',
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
      color: '#5ccbc2',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const spellDomeMat = new THREE.MeshBasicMaterial({
      color: '#4fc2b8',
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outline = createInkOutlineMaterial('#0b0f11');

    return {
      cloak,
      brigandine,
      tunic,
      sleeveLinen,
      leatherDark,
      leatherMid,
      breeches,
      pauldronSteel,
      forgedSteel,
      bladeSteel,
      accent,
      bronze,
      skin,
      hoodShadow,
      wood,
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
  }, [cls.colors.cloak, cls.colors.tunic, cls.colors.accent]);

  useEffect(() => {
    return () => {
      cloakData.geo.dispose();
      bodyGeos.torsoGeo.dispose();
      bodyGeos.hoodGeo.dispose();
      bodyGeos.bootGeo.dispose();
      bodyGeos.thighGeo.dispose();
      mats.cloak.dispose();
      mats.brigandine.dispose();
      mats.tunic.dispose();
      mats.sleeveLinen.dispose();
      mats.leatherDark.dispose();
      mats.leatherMid.dispose();
      mats.breeches.dispose();
      mats.pauldronSteel.dispose();
      mats.forgedSteel.dispose();
      mats.bladeSteel.dispose();
      mats.accent.dispose();
      mats.bronze.dispose();
      mats.skin.dispose();
      mats.hoodShadow.dispose();
      mats.wood.dispose();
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
    const anim = animStateRef.current;

    const isBattle = store.mode === 'BATTLE';
    const slowMo = isBattle ? Math.max(0.18, b.slowMoFactor || 1) : 1;
    const effDt = dt * slowMo;

    // 1. Update world-space Spell Shockwave VFX
    if (anim.battleCastWaveTimer > 0) {
      anim.battleCastWaveTimer = Math.max(0, anim.battleCastWaveTimer - effDt);
    }

    if (spellGroupRef.current) {
      const vfx = runtimeState.spellVfx;
      const battleCastActive = isBattle && anim.battleCastWaveTimer > 0;
      const showWave = vfx.active || battleCastActive;
      spellGroupRef.current.visible = showWave;

      if (showWave) {
        let progress = 0;
        if (vfx.active) {
          spellGroupRef.current.position.set(vfx.x, vfx.y - 0.72, vfx.z);
          progress = clamp01(1 - vfx.timer / 1.05);
        } else if (rootRef.current) {
          spellGroupRef.current.position.set(
            rootRef.current.position.x,
            rootRef.current.position.y + 0.05,
            rootRef.current.position.z
          );
          progress = clamp01(1 - anim.battleCastWaveTimer / 0.85);
        }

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
        if (hAnim === 'cast') {
          anim.battleCastWaveTimer = 0.85;
        }
      }
      anim.lastBattleTimer = b.heroAnimTimer;
      anim.battleAnimElapsed += effDt;

      const prog = clamp01(anim.battleAnimElapsed / anim.battleAnimDur);

      const enemies = store.battle.enemies;
      const targetIdx = Math.min(
        Math.max(0, store.battle.selectedTargetIndex),
        Math.max(0, enemies.length - 1)
      );
      const targetSlot = enemies[targetIdx]?.slotIndex ?? targetIdx;
      const enemyCount = Math.max(1, enemies.length);
      const targetLat = (targetSlot - (enemyCount - 1) * 0.5) * 2.8;

      rootX = homeX;
      rootY = homeY;
      rootZ = homeZ;
      rootYaw = stageYaw;

      // Taut low dark-fantasy Soulsborne/Expedition 33 martial ready stance
      const breathe = Math.sin(t * 2.15);
      pelvisY = 0.89 + breathe * 0.012;
      pelvisYaw = 0.3;
      torsoPitch = -0.15 + breathe * 0.022;
      torsoYaw = -0.14;
      headPitch = 0.1;
      headYaw = -0.14;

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

      if (hAnim === 'lunge') {
        // Heavy windup with full torso twist & shoulder drive -> sweeping cleave -> return
        let dash = 0;
        if (prog < 0.34) {
          dash = smoothstep01(prog / 0.34);
          pelvisY = 0.85 - dash * 0.06;
          torsoPitch = -0.34 * dash;
          torsoYaw = -0.64 * dash;
          lHipX = -0.58 * dash;
          rHipX = 0.52 * dash;
          lKneeX = 0.52;
          rKneeX = 0.44;
          rArmX = -0.95 - dash * 0.95;
          rArmY = -0.78 * dash;
          rArmZ = -0.48;
          rForearmX = -0.42;
          lArmX = 0.42 * dash;
          extraWindBack = 0.75 * dash;
        } else if (prog < 0.68) {
          dash = 1.0;
          const sw = smoothstep01((prog - 0.34) / 0.34);
          const peak = Math.sin(sw * Math.PI);
          pelvisY = 0.84 + peak * 0.07;
          torsoPitch = -0.24 - peak * 0.18;
          torsoYaw = -0.64 + sw * 1.48;
          pelvisYaw = -0.18 + sw * 0.62;
          rArmX = -1.9 + sw * 2.58;
          rArmY = -0.95 + sw * 2.1;
          rArmZ = -0.38 + sw * 0.22;
          rForearmX = -0.22;
          lArmX = -0.22 + sw * 0.8;
          lArmZ = 0.4;
          slashOpacity = peak * 0.88;
          slashScale = 1.35;
          slashRotZ = -0.3;
          extraWindBack = 0.85;
          extraWindSide = -0.55 * peak;
        } else {
          const ret = smoothstep01((prog - 0.68) / 0.32);
          dash = 1 - ret;
          pelvisY = 0.89 + Math.sin(ret * Math.PI) * 0.2;
          torsoPitch = -0.15 + Math.sin(ret * Math.PI) * 0.15;
          torsoYaw = (1 - ret) * 0.55;
          rArmX = THREE.MathUtils.lerp(0.45, -0.52, ret);
          rArmY = THREE.MathUtils.lerp(0.85, -0.18, ret);
          extraWindBack = 0.45 + Math.sin(ret * Math.PI) * 0.35;
        }

        const lungeDist = 4.65 * dash;
        const latShift = targetLat * 0.78 * dash;
        rootX = homeX + fwdX * lungeDist + rightX * latShift;
        rootZ = homeZ + fwdZ * lungeDist + rightZ * latShift;
        rootY = getWalkableHeight(rootX, rootZ).height;
        rootYaw = stageYaw - Math.atan2(targetLat * 0.45, 5.5) * dash;
      } else if (hAnim === 'cast') {
        const rise =
          prog < 0.35
            ? smoothstep01(prog / 0.35)
            : prog < 0.78
            ? 1
            : 1 - smoothstep01((prog - 0.78) / 0.22);
        const pulse = Math.sin(prog * Math.PI);
        pelvisY = 0.92 + pulse * 0.06;
        pelvisYaw = 0.08;
        torsoPitch = 0.16 * rise;
        torsoYaw = 0;
        headPitch = -0.2 * rise;
        rArmX = -0.52 - 2.0 * rise;
        rArmY = 0.1 * rise;
        rArmZ = -0.28 * rise;
        rForearmX = -0.16;
        lArmX = -0.44 - 1.72 * rise;
        lArmZ = 0.38 * rise;
        lForearmX = -0.24;
        castCircleOpacity = Math.sin(prog * Math.PI) * 0.85;
        castCircleScale = 0.75 + smoothstep01(Math.min(1, prog * 1.6)) * 0.8;
        extraWindBack = 0.55 * rise;
        counterGlowBoost = 1.2 * rise;
      } else if (hAnim === 'parry') {
        // Crisp two-handed angled weapon brace + hot steel sparks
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
        extraWindBack = 0.52 + impact * 0.32;
        counterGlowBoost = 1.6 * impact;
      } else if (hAnim === 'dodge') {
        // Agile low evasive dash + smoke wisp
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
        mistOpacity = arc * (classId === 'ombrier-yeun' ? 0.65 : 0.42);
        mistOffsetX = -side * 0.62;
        mistOffsetZ = 0.25;
        extraWindBack = 0.68 * arc;
        extraWindSide = -side * 0.72 * arc;
      } else if (hAnim === 'counter') {
        // Visceral slow-mo leaping downward cleaving counter-slash!
        let dash = 0;
        let leapY = 0;
        let spinY = 0;
        if (prog < 0.26) {
          const p0 = smoothstep01(prog / 0.26);
          dash = p0 * 0.85;
          pelvisY = 0.8;
          torsoPitch = -0.34;
          rArmX = -1.65 * p0;
          lArmX = -0.82 * p0;
          extraWindBack = 0.85;
        } else if (prog < 0.72) {
          const p1 = (prog - 0.26) / 0.46;
          const s1 = smoothstep01(p1);
          dash = 0.85 + Math.sin(s1 * Math.PI) * 0.25;
          leapY = Math.sin(s1 * Math.PI) * 0.96;
          spinY = s1 * Math.PI * 2;
          pelvisY = 0.92 + leapY;
          torsoPitch = -0.24 + Math.cos(s1 * Math.PI) * 0.34;
          rArmX = -2.42 + s1 * 3.1;
          rArmY = -0.62 + s1 * 1.42;
          rArmZ = -0.32;
          rForearmX = -0.18;
          lArmX = -1.2 + s1 * 1.45;
          lHipX = -0.52 * Math.sin(s1 * Math.PI);
          rHipX = 0.42 * Math.sin(s1 * Math.PI);
          lKneeX = 0.8 * Math.sin(s1 * Math.PI);
          rKneeX = 0.62 * Math.sin(s1 * Math.PI);
          const slashPeak = Math.sin(s1 * Math.PI);
          slashOpacity = slashPeak * 0.9;
          slashScale = 1.55;
          slashRotZ = 0.85;
          slashRotX = Math.PI * 0.38;
          counterSlashOpacity = slashPeak * 0.92;
          counterSlashScale = 1.72;
          extraWindBack = 1.05;
          extraWindSide = 0.65;
        } else {
          const p2 = smoothstep01((prog - 0.72) / 0.28);
          dash = (1 - p2) * 0.85;
          pelvisY = 0.84 + Math.sin(p2 * Math.PI) * 0.18;
          torsoPitch = -0.2 * (1 - p2) - 0.15 * p2;
          rArmX = THREE.MathUtils.lerp(0.55, -0.52, p2);
          extraWindBack = 0.5;
        }

        const activeEnemy = enemies[b.activeEnemyIndex] ?? enemies[targetIdx];
        const cSlot = activeEnemy?.slotIndex ?? targetSlot;
        const cLat = (cSlot - (enemyCount - 1) * 0.5) * 2.8;
        const lungeDist = 4.7 * dash;
        rootX = homeX + fwdX * lungeDist + rightX * (cLat * 0.75 * dash);
        rootZ = homeZ + fwdZ * lungeDist + rightZ * (cLat * 0.75 * dash);
        rootY = getWalkableHeight(rootX, rootZ).height;
        rootYaw = stageYaw - Math.atan2(cLat * 0.45, 5.5) * dash + spinY;
        counterGlowBoost = 2.1;
      } else if (hAnim === 'hurt') {
        // Gritty stagger recoil
        const recoil = Math.sin(prog * Math.PI);
        pelvisY = 0.87 - recoil * 0.05;
        pelvisZ = recoil * 0.42;
        torsoPitch = 0.34 * recoil;
        torsoRoll = Math.sin(prog * Math.PI * 2) * 0.15;
        headPitch = 0.24 * recoil;
        rArmX = -0.22 + recoil * 0.72;
        rArmZ = -0.42 * recoil;
        lArmX = -0.14 + recoil * 0.62;
        lArmZ = 0.5 * recoil;
        isHurtFlash = true;
        extraWindBack = 0.42 * recoil;
      }
    } else {
      // =========================================================================
      // EXPLORATION MODE — Grounded, weighty human gait matching the GIF!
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
        // Weighty articulated stride with natural knee lift & trailing extension
        lHipX = s * strideAmp;
        rHipX = -s * strideAmp;
        lKneeX = Math.max(0.06, -c * (sprinting ? 0.92 : 0.58) * strideFactor + 0.14);
        rKneeX = Math.max(0.06, c * (sprinting ? 0.92 : 0.58) * strideFactor + 0.14);

        // Grounded hip bob + natural pelvis counter-yaw twist
        pelvisY = 0.95 + Math.abs(c) * (sprinting ? 0.068 : 0.036) * strideFactor - (sprinting ? 0.045 : 0);
        pelvisRoll = s * (sprinting ? 0.045 : 0.025) * strideFactor;
        pelvisYaw = -s * (sprinting ? 0.11 : 0.065) * strideFactor;

        // Slight lean into the Finistère wind / sprint
        torsoPitch = sprinting ? -0.22 : -0.075 * strideFactor;
        torsoYaw = s * (sprinting ? 0.16 : 0.095) * strideFactor;
        headPitch = -torsoPitch * 0.55;

        // Opposing shoulder & elbow swing
        lArmX = -s * (sprinting ? 0.62 : 0.38) * strideFactor;
        lArmZ = 0.1;
        lForearmX = -0.26 - Math.max(0, -s) * (sprinting ? 0.6 : 0.32);

        const carryingHandWeapon = classId !== 'passeur-ecume';
        rArmX = s * (sprinting ? 0.42 : carryingHandWeapon ? 0.24 : 0.36) * strideFactor - (carryingHandWeapon ? 0.12 : 0.04);
        rArmZ = -0.11;
        rForearmX = carryingHandWeapon ? -0.36 - Math.max(0, s) * 0.2 : -0.26 - Math.max(0, s) * 0.3;

        extraWindBack = Math.min(0.75, speed * 0.072);
      } else {
        // Realistic grounded idle: breathing ribcage lift, left foot slightly forward (like the GIF!)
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
        mistOpacity = arc * (classId === 'ombrier-yeun' ? 0.62 : 0.34);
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
      } else if (p.action === 'light_attack') {
        const prog = clamp01(1 - p.actionTimer / 0.34);
        const sweep = Math.sin(prog * Math.PI);
        rArmX = -1.25 + prog * 1.9;
        rArmY = -1.1 + prog * 2.3;
        rArmZ = -0.55;
        torsoYaw = -0.45 + prog * 0.95;
        torsoPitch = -0.14 * sweep;
        slashOpacity = sweep * 0.78;
        slashScale = 1.08;
        slashRotZ = -0.25;
      } else if (p.action === 'heavy_attack') {
        const prog = clamp01(1 - p.actionTimer / 0.58);
        if (prog < 0.38) {
          const w = prog / 0.38;
          rArmX = -0.4 - w * 2.15;
          rArmZ = -0.32;
          torsoPitch = 0.16 * w;
        } else {
          const s = (prog - 0.38) / 0.62;
          rArmX = -2.55 + s * 3.05;
          rArmY = -0.4 + s * 0.9;
          rArmZ = -0.2;
          torsoPitch = -0.24 * Math.sin(s * Math.PI);
          slashOpacity = Math.sin(s * Math.PI) * 0.88;
          slashScale = 1.4;
          slashRotZ = 0.92;
        }
      } else if (p.action === 'guard') {
        rArmX = -1.16;
        rArmY = 0.74;
        rArmZ = 0.44;
        rForearmX = -0.78;
        lArmX = -0.96;
        lArmZ = -0.32;
        torsoPitch = -0.1;
        const inParryWindow = nowSec() - p.guardStartTime <= cls.stats.parryWindowSec;
        parryOpacity = inParryWindow ? 0.65 : 0.2;
        parryBurstProgress = 0.25;
      } else if (p.action === 'parry_success') {
        rArmX = -1.62;
        rArmY = -0.58;
        rArmZ = -0.62;
        parryOpacity = 0.88;
        parryBurstProgress = 0.45;
      }
    }

    // 3. Apply root transform & compute acceleration for cloth + lantern inertia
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
    if (leftLegRef.current) leftLegRef.current.rotation.set(lHipX, 0, lHipZ);
    if (leftKneeRef.current) leftKneeRef.current.rotation.x = lKneeX;
    if (rightLegRef.current) rightLegRef.current.rotation.set(rHipX, 0, rHipZ);
    if (rightKneeRef.current) rightKneeRef.current.rotation.x = rKneeX;

    if (leftArmRef.current) leftArmRef.current.rotation.set(lArmX, lArmY, lArmZ);
    if (leftForearmRef.current) leftForearmRef.current.rotation.x = lForearmX;
    if (rightArmRef.current) rightArmRef.current.rotation.set(rArmX, rArmY, rArmZ);
    if (rightForearmRef.current) rightForearmRef.current.rotation.x = rForearmX;

    // Subtle coat-tail / tasset clearance with leg swing
    if (frontTassetRef.current) {
      frontTassetRef.current.rotation.x = -0.1 - Math.max(Math.abs(lHipX), Math.abs(rHipX)) * 0.35;
    }
    if (backTassetRef.current) {
      backTassetRef.current.rotation.x = 0.12 + Math.max(Math.abs(lHipX), Math.abs(rHipX)) * 0.32;
    }

    // 5. TRUE VERTEX-ANIMATED FLOWING CLOAK (ZERO ALLOCATIONS — direct Float32Array mutation!)
    // Matches Gemini_Generated_Gif.gif: streams gracefully to the left (-X) & back (+Z) in the storm gale!
    const posAttr = cloakData.geo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const { restX, restY, restZ, uArr, vArr, count } = cloakData;

    const stormGust = 0.55 + Math.sin(t * 1.45) * 0.24 + Math.sin(t * 3.1) * 0.14;
    const windSideX = -0.44 * stormGust + THREE.MathUtils.clamp(-yawRate * 0.14, -0.55, 0.55) + extraWindSide;
    const windBackZ = 0.26 * stormGust + extraWindBack;
    const waveTime = t * 5.2;

    for (let i = 0; i < count; i++) {
      const v = vArr[i];
      const u = uArr[i];
      const v2 = v * v;
      const v3 = v2 * v;

      // Keep top row (v === 0) pinned firmly to the shoulders & bronze brooch
      const travel1 = Math.sin(v * 6.8 - waveTime + u * 2.6);
      const travel2 = Math.cos(v * 11.2 - waveTime * 1.45 - u * 4.1);
      const hemFlutter = (travel1 * 0.078 + travel2 * 0.032) * (0.35 + stormGust * 0.65);

      const dx = windSideX * v2 + travel1 * 0.055 * v2;
      const dz = windBackZ * v2 + hemFlutter * v + Math.abs(windSideX) * 0.12 * v3;
      // Preserve cloth length visually by lifting Y slightly as cloak streams outward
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

    anim.lanternPitchVel += (-kSpring * (anim.lanternPitch - drivePitch * 0.35) - damping * anim.lanternPitchVel) * dt;
    anim.lanternRollVel += (-kSpring * (anim.lanternRoll - driveRoll * 0.35) - damping * anim.lanternRollVel) * dt;
    anim.lanternPitch = THREE.MathUtils.clamp(anim.lanternPitch + anim.lanternPitchVel * dt, -0.7, 0.7);
    anim.lanternRoll = THREE.MathUtils.clamp(anim.lanternRoll + anim.lanternRollVel * dt, -0.6, 0.6);

    if (lanternSwingRef.current) {
      lanternSwingRef.current.rotation.set(
        anim.lanternPitch + Math.sin(t * 2.5) * 0.024,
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
      counterArcRef.current.rotation.set(Math.PI * 0.55, 0, -0.45 + t * 4.5);
    }

    if (parryGroupRef.current && parryRingRef.current) {
      const showParry = parryOpacity > 0.02;
      parryGroupRef.current.visible = showParry;
      if (showParry) {
        mats.parryRingMat.opacity = parryOpacity;
        mats.parrySparkMat.opacity = parryOpacity;
        const rScale = 0.55 + parryBurstProgress * 1.35;
        parryRingRef.current.scale.setScalar(rScale);
        parryRingRef.current.rotation.z = t * 4.2;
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
        castOuterRingRef.current.rotation.z = t * 1.9;
        castInnerRingRef.current.rotation.z = -t * 3.1;
      }
    }

    // 8. Weapon rune glow & hurt flash
    const baseMagicBoost =
      p.counterWindowTimer > 0
        ? 2.4 + Math.sin(t * 16) * 0.5
        : p.veilVisionTimer > 0
        ? 1.9
        : 1.05;
    mats.magic.emissiveIntensity = baseMagicBoost + counterGlowBoost;

    if (isHurtFlash) {
      mats.cloak.emissive.setHex(0x8c1e1e);
      mats.cloak.emissiveIntensity = 0.75;
      mats.brigandine.emissive.setHex(0x8c1e1e);
      mats.brigandine.emissiveIntensity = 0.7;
    } else {
      mats.cloak.emissive.setHex(0x000000);
      mats.cloak.emissiveIntensity = 0;
      mats.brigandine.emissive.setHex(0x000000);
      mats.brigandine.emissiveIntensity = 0;
    }

    // 9. Warm amber Breton wrought-iron belt lantern light (#eb9c38)
    if (lanternLightRef.current) {
      const flicker = 1 + Math.sin(t * 9.2) * 0.065 + Math.cos(t * 15.1) * 0.04;
      lanternLightRef.current.intensity = lanternOn ? 4.4 * flicker : 0;
    }
  });

  // Passeur d'Écume wears blade in leather back-scabbard during exploration (GIF!) and draws in BATTLE
  const saberDrawn = classId === 'passeur-ecume' && isBattleMode;

  return (
    <>
      <group ref={rootRef} visible={visible}>
        {/* ARTICULATED PELVIS ROOT (y = 0.96 -> true 7.5-head 1.88m human anatomy!) */}
        <group ref={pelvisRef} position={[0, 0.96, 0]}>
          {/* Slim anatomical pelvis / hip core */}
          <mesh position={[0, 0, 0]} material={mats.breeches} castShadow>
            <boxGeometry args={[0.28, 0.14, 0.18]} />
          </mesh>

          {/* Heavy Studded Medieval Leather Belt & Forged Iron Buckle */}
          <mesh position={[0, 0.04, 0]} material={mats.leatherDark} castShadow>
            <cylinderGeometry args={[0.172, 0.182, 0.085, 12]} />
          </mesh>
          <mesh position={[0, 0.04, -0.175]} material={mats.forgedSteel}>
            <boxGeometry args={[0.075, 0.068, 0.032]} />
          </mesh>

          {/* Split Layered Medieval Leather Coat-Tails / Tassets framing the thighs */}
          <mesh
            ref={frontTassetRef}
            position={[0, -0.17, -0.12]}
            rotation={[-0.1, 0, 0]}
            material={mats.brigandine}
            castShadow
          >
            <boxGeometry args={[0.21, 0.36, 0.028]} />
          </mesh>
          <mesh
            ref={backTassetRef}
            position={[0, -0.17, 0.12]}
            rotation={[0.12, 0, 0]}
            material={mats.tunic}
            castShadow
          >
            <boxGeometry args={[0.24, 0.38, 0.028]} />
          </mesh>
          <mesh position={[-0.155, -0.16, 0]} rotation={[0, 0, -0.12]} material={mats.leatherMid} castShadow>
            <boxGeometry args={[0.03, 0.34, 0.19]} />
          </mesh>
          <mesh position={[0.155, -0.16, 0]} rotation={[0, 0, 0.12]} material={mats.leatherMid} castShadow>
            <boxGeometry args={[0.03, 0.34, 0.19]} />
          </mesh>

          {/* Left Hip Leather Belt Pouch (+ class-specific belt gear) */}
          <group position={[-0.195, -0.02, -0.02]}>
            <mesh material={mats.leatherMid} castShadow>
              <boxGeometry args={[0.075, 0.12, 0.11]} />
            </mesh>
            <mesh position={[0, 0.035, 0]} material={mats.leatherDark}>
              <boxGeometry args={[0.08, 0.04, 0.115]} />
            </mesh>
            {/* Barde-Tisseur & Passeur belt dirk/dagger */}
            {(classId === 'barde-tisseur' || classId === 'passeur-ecume') && (
              <group position={[-0.02, -0.14, 0.05]} rotation={[0.38, 0, 0.18]}>
                <mesh material={mats.leatherDark}>
                  <coneGeometry args={[0.026, 0.32, 5]} />
                </mesh>
                <mesh position={[0, 0.18, 0]} material={mats.forgedSteel}>
                  <boxGeometry args={[0.085, 0.022, 0.032]} />
                </mesh>
                <mesh position={[0, 0.25, 0]} material={mats.wood}>
                  <cylinderGeometry args={[0.015, 0.018, 0.11, 6]} />
                </mesh>
              </group>
            )}
            {/* Ombrier du Yeun herb & bone fetish pouch */}
            {classId === 'ombrier-yeun' && (
              <group position={[-0.03, -0.1, 0.02]}>
                <mesh position={[0, -0.04, 0.025]} rotation={[0.2, 0, 0.28]} material={mats.bone}>
                  <cylinderGeometry args={[0.012, 0.009, 0.12, 5]} />
                </mesh>
                <mesh position={[0.018, -0.055, -0.02]} rotation={[-0.2, 0, -0.22]} material={mats.bone}>
                  <cylinderGeometry args={[0.011, 0.009, 0.1, 5]} />
                </mesh>
                <mesh position={[-0.015, -0.02, 0.04]} material={mats.magic}>
                  <octahedronGeometry args={[0.028, 0]} />
                </mesh>
              </group>
            )}
          </group>

          {/* SWINGING WROUGHT-IRON & BRASS BELT LANTERN ON RIGHT HIP (matching GIF!) */}
          <group position={[0.215, -0.01, 0.055]}>
            <group ref={lanternSwingRef}>
              {/* Short iron hanging ring */}
              <mesh position={[0, -0.02, 0]} material={mats.forgedSteel}>
                <torusGeometry args={[0.024, 0.006, 6, 10]} />
              </mesh>
              {/* Wrought-iron & bronze roof hood */}
              <mesh position={[0, -0.065, 0]} material={mats.forgedSteel} castShadow>
                <coneGeometry args={[0.072, 0.058, 6]} />
              </mesh>
              {/* Warm amber lantern flame core (#eb9c38) */}
              <mesh
                position={[0, -0.145, 0]}
                material={lanternOn ? mats.lanternGlass : mats.lanternOff}
              >
                <cylinderGeometry args={[0.052, 0.044, 0.125, 6]} />
              </mesh>
              {/* 4 Wrought-iron protective cage ribs */}
              {[0, 1.57, 3.14, 4.71].map((ang, i) => (
                <mesh
                  key={i}
                  position={[Math.cos(ang) * 0.054, -0.145, Math.sin(ang) * 0.054]}
                  material={mats.forgedSteel}
                >
                  <boxGeometry args={[0.01, 0.135, 0.01]} />
                </mesh>
              ))}
              {/* Iron & bronze base plate */}
              <mesh position={[0, -0.215, 0]} material={mats.bronze}>
                <cylinderGeometry args={[0.058, 0.046, 0.028, 6]} />
              </mesh>
              <pointLight
                ref={lanternLightRef}
                position={[0.14, -0.14, 0.08]}
                color="#eb9c38"
                intensity={lanternOn ? 4.4 : 0}
                distance={11.5}
                decay={1.85}
              />
            </group>
          </group>

          {/* ARTICULATED REALISTIC LEFT LEG (Thigh -> Knee -> Tall Cuffed Medieval Boot) */}
          <group ref={leftLegRef} position={[-0.112, -0.02, 0]}>
            <mesh geometry={bodyGeos.thighGeo} material={mats.breeches} castShadow />
            <group ref={leftKneeRef} position={[0, -0.44, 0]}>
              <mesh geometry={bodyGeos.bootGeo} material={mats.leatherDark} castShadow />
              {/* Turned leather cuff accent band */}
              <mesh position={[0, -0.055, 0]} material={mats.leatherMid}>
                <cylinderGeometry args={[0.093, 0.088, 0.075, 10]} />
              </mesh>
              {/* Grounded sculpted leather boot foot (-Z forward) */}
              <mesh position={[0, -0.46, -0.052]} material={mats.leatherDark} castShadow>
                <boxGeometry args={[0.105, 0.082, 0.24]} />
              </mesh>
            </group>
          </group>

          {/* ARTICULATED REALISTIC RIGHT LEG */}
          <group ref={rightLegRef} position={[0.112, -0.02, 0]}>
            <mesh geometry={bodyGeos.thighGeo} material={mats.breeches} castShadow />
            <group ref={rightKneeRef} position={[0, -0.44, 0]}>
              <mesh geometry={bodyGeos.bootGeo} material={mats.leatherDark} castShadow />
              <mesh position={[0, -0.055, 0]} material={mats.leatherMid}>
                <cylinderGeometry args={[0.093, 0.088, 0.075, 10]} />
              </mesh>
              <mesh position={[0, -0.46, -0.052]} material={mats.leatherDark} castShadow>
                <boxGeometry args={[0.105, 0.082, 0.24]} />
              </mesh>
            </group>
          </group>

          {/* ARTICULATED UPPER TORSO (Sculpted 7.5-head oiled-leather brigandine) */}
          <group ref={torsoRef} position={[0, 0.05, 0]}>
            <mesh geometry={bodyGeos.torsoGeo} material={mats.brigandine} castShadow />
            <mesh geometry={bodyGeos.torsoGeo} scale={[1.028, 1.01, 1.028]} material={mats.outline} />

            {/* Studded leather waist/rib straps */}
            <mesh position={[0, 0.12, 0]} scale={[1.05, 1, 0.76]} material={mats.leatherDark}>
              <cylinderGeometry args={[0.155, 0.148, 0.055, 10]} />
            </mesh>
            {/* Thick diagonal leather baldric across torso & back with iron buckle */}
            <mesh position={[0, 0.26, 0]} rotation={[0, 0, -0.62]} material={mats.leatherDark}>
              <boxGeometry args={[0.062, 0.56, 0.31]} />
            </mesh>
            <mesh position={[-0.07, 0.34, -0.15]} material={mats.forgedSteel}>
              <torusGeometry args={[0.026, 0.008, 6, 10]} />
            </mesh>

            {/* Draped Medieval Cowl Scarf & Collar Mantle */}
            <mesh position={[0, 0.47, 0.01]} scale={[1.08, 1, 0.88]} material={mats.cloak} castShadow>
              <coneGeometry args={[0.29, 0.19, 12]} />
            </mesh>
            <mesh position={[0, 0.52, 0.005]} rotation={[Math.PI * 0.5, 0, 0]} material={mats.cloak}>
              <torusGeometry args={[0.135, 0.048, 8, 14]} />
            </mesh>

            {/* 3-LAME OVERLAPPING SEGMENTED STEEL/LEATHER SHOULDER PAULDRONS (Left & Right, GIF!) */}
            <group position={[-0.23, 0.46, 0]} rotation={[0, 0, 0.26]}>
              {/* Top lame */}
              <mesh position={[0, 0.01, 0]} material={mats.pauldronSteel} castShadow>
                <sphereGeometry args={[0.105, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.52]} />
              </mesh>
              {/* Mid overlapping lame */}
              <mesh position={[-0.02, -0.042, 0]} rotation={[0, 0, 0.15]} material={mats.leatherMid} castShadow>
                <cylinderGeometry args={[0.095, 0.105, 0.052, 10]} />
              </mesh>
              {/* Lower overlapping lame */}
              <mesh position={[-0.036, -0.09, 0]} rotation={[0, 0, 0.22]} material={mats.pauldronSteel} castShadow>
                <cylinderGeometry args={[0.088, 0.098, 0.048, 10]} />
              </mesh>
            </group>
            <group position={[0.23, 0.46, 0]} rotation={[0, 0, -0.26]}>
              <mesh position={[0, 0.01, 0]} material={mats.pauldronSteel} castShadow>
                <sphereGeometry args={[0.105, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.52]} />
              </mesh>
              <mesh position={[0.02, -0.042, 0]} rotation={[0, 0, -0.15]} material={mats.leatherMid} castShadow>
                <cylinderGeometry args={[0.095, 0.105, 0.052, 10]} />
              </mesh>
              <mesh position={[0.036, -0.09, 0]} rotation={[0, 0, -0.22]} material={mats.pauldronSteel} castShadow>
                <cylinderGeometry args={[0.088, 0.098, 0.048, 10]} />
              </mesh>
            </group>

            {/* Weathered Bronze Celtic Round Brooch pinning the cloak (+Z back) */}
            <group position={[-0.03, 0.45, 0.175]}>
              <mesh rotation={[Math.PI * 0.5, 0, 0]} material={mats.bronze} castShadow>
                <cylinderGeometry args={[0.068, 0.068, 0.028, 14]} />
              </mesh>
              <mesh position={[0, 0, 0.014]} material={mats.leatherDark}>
                <torusGeometry args={[0.046, 0.01, 6, 12]} />
              </mesh>
              <mesh position={[0, 0, 0.018]} material={mats.bronze}>
                <sphereGeometry args={[0.018, 7, 7]} />
              </mesh>
            </group>

            {/* Back-Mounted Leather Scabbard (Passeur d'Écume sword in exploration = exact GIF look!; Garde-Menhir scabbard) */}
            {(classId === 'passeur-ecume' || classId === 'garde-menhir') && (
              <group position={[0.02, 0.25, 0.195]} rotation={[0.04, 0, -0.48]}>
                {/* Weathered leather scabbard + steel chape */}
                <mesh material={mats.leatherMid} castShadow>
                  <boxGeometry args={[0.068, 0.94, 0.036]} />
                </mesh>
                <mesh position={[0, -0.47, 0]} material={mats.forgedSteel}>
                  <coneGeometry args={[0.038, 0.12, 4]} />
                </mesh>
                {/* Steel crossguard & leather hilt rising over right shoulder when sheathed! */}
                {!saberDrawn && (
                  <group position={[0, 0.49, 0]}>
                    <mesh material={mats.forgedSteel} castShadow>
                      <boxGeometry args={[0.24, 0.028, 0.036]} />
                    </mesh>
                    <mesh position={[0, 0.12, 0]} material={mats.leatherDark}>
                      <cylinderGeometry args={[0.018, 0.021, 0.22, 7]} />
                    </mesh>
                    <mesh position={[0, 0.24, 0]} material={mats.forgedSteel}>
                      <octahedronGeometry args={[0.036, 0]} />
                    </mesh>
                  </group>
                )}
              </group>
            )}

            {/* TRUE VERTEX-ANIMATED FLOWING MEDIEVAL CLOAK (pinned at shoulders +Z) */}
            <mesh
              geometry={cloakData.geo}
              position={[0, 0.47, 0.14]}
              material={mats.cloak}
              castShadow
              receiveShadow
            />

            {/* ARTICULATED REALISTIC HEAD & SCULPTED DRAPED MEDIEVAL HOOD (~0.23m) */}
            <group ref={headRef} position={[0, 0.56, 0.005]}>
              {/* Neck */}
              <mesh position={[0, -0.02, 0]} material={mats.leatherDark}>
                <cylinderGeometry args={[0.056, 0.068, 0.09, 8]} />
              </mesh>
              {/* Sculpted weathered jaw & chin catching subtle sidelight */}
              <mesh position={[0, 0.075, -0.025]} material={mats.skin}>
                <sphereGeometry args={[0.094, 10, 9]} />
              </mesh>
              <mesh position={[0, 0.032, -0.072]} material={mats.skin}>
                <boxGeometry args={[0.076, 0.062, 0.06]} />
              </mesh>
              {/* Pitch-black shadow cavity shading upper face under the hood */}
              <mesh position={[0, 0.105, -0.058]} material={mats.hoodShadow}>
                <sphereGeometry args={[0.088, 8, 8]} />
              </mesh>
              {/* Sculpted LatheGeometry tapered cloth hood */}
              <mesh
                geometry={bodyGeos.hoodGeo}
                position={[0, 0.0, 0.015]}
                material={mats.cloak}
                castShadow
              />
              <mesh
                geometry={bodyGeos.hoodGeo}
                position={[0, 0.0, 0.015]}
                scale={[1.032, 1.025, 1.032]}
                material={mats.outline}
              />
              {/* Draped pointed rear hood fold */}
              <mesh position={[0, 0.13, 0.135]} rotation={[1.25, 0, 0]} material={mats.cloak}>
                <coneGeometry args={[0.095, 0.22, 7]} />
              </mesh>
            </group>

            {/* ARTICULATED REALISTIC LEFT ARM */}
            <group ref={leftArmRef} position={[-0.245, 0.44, 0]}>
              <mesh position={[0, -0.145, 0]} material={mats.sleeveLinen} castShadow>
                <capsuleGeometry args={[0.054, 0.19, 4, 8]} />
              </mesh>
              <group ref={leftForearmRef} position={[0, -0.29, 0]}>
                {/* Wrapped dark leather vambrace */}
                <mesh position={[0, -0.125, 0]} material={mats.leatherDark} castShadow>
                  <cylinderGeometry args={[0.05, 0.039, 0.25, 8]} />
                </mesh>
                <mesh position={[0, -0.19, 0]} material={mats.leatherMid}>
                  <cylinderGeometry args={[0.045, 0.042, 0.04, 8]} />
                </mesh>
                {/* Slim gloved medieval hand */}
                <mesh position={[0, -0.275, -0.01]} material={mats.leatherDark} castShadow>
                  <boxGeometry args={[0.068, 0.096, 0.074]} />
                </mesh>
              </group>
            </group>

            {/* ARTICULATED REALISTIC RIGHT ARM + WEAPON MOUNT */}
            <group ref={rightArmRef} position={[0.245, 0.44, 0]}>
              <mesh position={[0, -0.145, 0]} material={mats.sleeveLinen} castShadow>
                <capsuleGeometry args={[0.054, 0.19, 4, 8]} />
              </mesh>
              <group ref={rightForearmRef} position={[0, -0.29, 0]}>
                <mesh position={[0, -0.125, 0]} material={mats.leatherDark} castShadow>
                  <cylinderGeometry args={[0.05, 0.039, 0.25, 8]} />
                </mesh>
                <mesh position={[0, -0.19, 0]} material={mats.leatherMid}>
                  <cylinderGeometry args={[0.045, 0.042, 0.04, 8]} />
                </mesh>
                <mesh position={[0, -0.275, -0.01]} material={mats.leatherDark} castShadow>
                  <boxGeometry args={[0.068, 0.096, 0.074]} />
                </mesh>

                {/* REALISTIC DARK-FANTASY CLASS WEAPON */}
                <group position={[0, -0.28, -0.045]} rotation={[Math.PI * 0.44, 0, 0]}>
                  {/* Garde-Menhir: Grim flanged medieval steel warhammer (slender & weathered!) */}
                  {cls.weaponType === 'warhammer' && (
                    <group>
                      <mesh position={[0, 0.42, 0]} material={mats.wood} castShadow>
                        <cylinderGeometry args={[0.022, 0.026, 1.18, 7]} />
                      </mesh>
                      <mesh position={[0, 0.0, 0]} material={mats.leatherDark}>
                        <cylinderGeometry args={[0.028, 0.028, 0.26, 7]} />
                      </mesh>
                      <mesh position={[0, -0.2, 0]} material={mats.forgedSteel}>
                        <octahedronGeometry args={[0.038, 0]} />
                      </mesh>
                      {/* Iron langets reinforcing upper haft */}
                      <mesh position={[0, 0.82, 0]} material={mats.forgedSteel}>
                        <boxGeometry args={[0.052, 0.22, 0.034]} />
                      </mesh>
                      {/* Compact beveled forged steel hammer head */}
                      <mesh position={[0, 0.96, 0]} material={mats.forgedSteel} castShadow>
                        <boxGeometry args={[0.135, 0.165, 0.32]} />
                      </mesh>
                      <mesh position={[0, 0.96, 0]} scale={[1.06, 1.06, 1.04]} material={mats.outline}>
                        <boxGeometry args={[0.135, 0.165, 0.32]} />
                      </mesh>
                      {/* Flanged steel striking face + back beak */}
                      <mesh position={[0, 0.96, -0.17]} material={mats.bladeSteel}>
                        <boxGeometry args={[0.155, 0.185, 0.036]} />
                      </mesh>
                      <mesh position={[0, 0.96, 0.19]} rotation={[Math.PI * 0.5, 0, 0]} material={mats.forgedSteel}>
                        <coneGeometry args={[0.055, 0.12, 4]} />
                      </mesh>
                      {/* Subtle engraved pale cyan runic inlay */}
                      <mesh position={[0.07, 0.96, 0]} rotation={[Math.PI * 0.25, 0, 0]} material={mats.magic}>
                        <boxGeometry args={[0.008, 0.062, 0.062]} />
                      </mesh>
                      <mesh position={[-0.07, 0.96, 0]} rotation={[Math.PI * 0.25, 0, 0]} material={mats.magic}>
                        <boxGeometry args={[0.008, 0.062, 0.062]} />
                      </mesh>
                    </group>
                  )}

                  {/* Passeur d'Écume: Medieval hand-and-a-half steel blade (drawn in BATTLE, sheathed on back in exploration!) */}
                  {cls.weaponType === 'saber' && saberDrawn && (
                    <group>
                      <mesh position={[0, 0.02, 0]} material={mats.leatherDark}>
                        <cylinderGeometry args={[0.019, 0.022, 0.24, 7]} />
                      </mesh>
                      <mesh position={[0, -0.11, 0]} material={mats.forgedSteel}>
                        <octahedronGeometry args={[0.034, 0]} />
                      </mesh>
                      {/* Forged iron crossguard & half-basket knuckle bow */}
                      <mesh position={[0, 0.15, 0]} material={mats.forgedSteel}>
                        <boxGeometry args={[0.04, 0.028, 0.23]} />
                      </mesh>
                      <mesh position={[0, 0.03, -0.095]} rotation={[0, Math.PI * 0.5, 0]} material={mats.forgedSteel}>
                        <torusGeometry args={[0.105, 0.011, 6, 12, Math.PI]} />
                      </mesh>
                      {/* Slender weathered steel blade with gentle curve */}
                      <mesh position={[0, 0.48, -0.01]} rotation={[0.03, 0, 0]} material={mats.bladeSteel} castShadow>
                        <boxGeometry args={[0.02, 0.66, 0.074]} />
                      </mesh>
                      <mesh position={[0, 0.94, -0.052]} rotation={[0.14, 0, 0]} material={mats.bladeSteel} castShadow>
                        <boxGeometry args={[0.016, 0.34, 0.056]} />
                      </mesh>
                      {/* Subtle pale cyan runic fuller */}
                      <mesh position={[0, 0.5, -0.045]} rotation={[0.03, 0, 0]} material={mats.magic}>
                        <boxGeometry args={[0.024, 0.44, 0.01]} />
                      </mesh>
                    </group>
                  )}

                  {/* Barde-Tisseur: Slender gnarled weathered ash staff w/ forged iron Celtic spiral finial */}
                  {cls.weaponType === 'staff' && (
                    <group>
                      <mesh position={[0, 0.42, 0]} material={mats.wood} castShadow>
                        <cylinderGeometry args={[0.02, 0.026, 1.56, 7]} />
                      </mesh>
                      <mesh position={[0, -0.36, 0]} material={mats.forgedSteel}>
                        <coneGeometry args={[0.026, 0.1, 6]} />
                      </mesh>
                      <mesh position={[0, 0.02, 0]} material={mats.leatherDark}>
                        <cylinderGeometry args={[0.027, 0.027, 0.24, 7]} />
                      </mesh>
                      {/* Forged dark-iron Celtic spiral finial */}
                      <mesh position={[0, 1.24, 0]} material={mats.forgedSteel}>
                        <cylinderGeometry args={[0.036, 0.024, 0.1, 7]} />
                      </mesh>
                      <mesh position={[0, 1.42, 0]} rotation={[0, 0, -Math.PI * 0.25]} material={mats.forgedSteel} castShadow>
                        <torusGeometry args={[0.135, 0.02, 7, 16, Math.PI * 1.45]} />
                      </mesh>
                      <mesh position={[0, 1.42, 0]} material={mats.bronze}>
                        <torusGeometry args={[0.075, 0.011, 6, 12]} />
                      </mesh>
                      <mesh position={[0, 1.42, 0]} material={mats.magic}>
                        <octahedronGeometry args={[0.046, 0]} />
                      </mesh>
                    </group>
                  )}

                  {/* Ombrier du Yeun: Dark forged-iron crescent druidic sickle w/ hemp binding */}
                  {cls.weaponType === 'sickle' && (
                    <group>
                      <mesh position={[0, 0.22, 0]} material={mats.wood} castShadow>
                        <cylinderGeometry args={[0.02, 0.025, 0.62, 7]} />
                      </mesh>
                      <mesh position={[0, 0.46, 0]} material={mats.bone}>
                        <cylinderGeometry args={[0.028, 0.026, 0.08, 6]} />
                      </mesh>
                      <mesh
                        position={[0, 0.62, -0.2]}
                        rotation={[0, Math.PI * 0.5, 0.32]}
                        material={mats.forgedSteel}
                        castShadow
                      >
                        <torusGeometry args={[0.25, 0.028, 6, 14, Math.PI * 1.18]} />
                      </mesh>
                      <mesh
                        position={[0, 0.62, -0.2]}
                        rotation={[0, Math.PI * 0.5, 0.32]}
                        material={mats.magic}
                      >
                        <torusGeometry args={[0.225, 0.012, 6, 14, Math.PI * 1.1]} />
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

      {/* World-Space Class Spell Shockwave & Runic Shards VFX */}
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
