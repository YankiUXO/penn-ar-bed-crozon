import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CHARACTER_CLASSES } from '../config/classes';
import {
  getWalkableHeight,
  LORE_STELES,
  WORLD_LANDMARKS,
} from '../config/crozonWorld';
import { eventBus } from '../state/eventBus';
import { BattleHeroAnim, runtimeState, useGameStore } from '../state/gameStore';
import { buildHeroRig } from './characterMeshes';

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

function shortestAngleDelta(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

const SHARD_ANGLES = [0, 0.785, 1.571, 2.356, 3.142, 3.927, 4.712, 5.498];
const SPARK_ANGLES = [0, 1.047, 2.094, 3.142, 4.189, 5.236];
const BREATH_POOL_SIZE = 6;
const MUD_SPLASH_POOL_SIZE = 10;

interface BreathPuff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
}

interface MudDroplet {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
}

const HERO_ANIM_DURATIONS: Record<BattleHeroAnim, number> = {
  idle: 1.0,
  lunge: 0.78,
  cast: 0.92,
  parry: 0.45,
  dodge: 0.46,
  counter: 0.96,
  hurt: 0.44,
};

interface PoseState {
  pelvisX: number;
  pelvisYOffset: number;
  pelvisZ: number;
  pelvisPitch: number;
  pelvisYaw: number;
  pelvisRoll: number;
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;
  chestPitch: number;
  chestYaw: number;
  chestRoll: number;
  neckPitch: number;
  neckYaw: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  lShX: number;
  lShY: number;
  lShZ: number;
  lElbX: number;
  lHandX: number;
  rShX: number;
  rShY: number;
  rShZ: number;
  rElbX: number;
  rHandX: number;
  lHipX: number;
  lHipZ: number;
  lKneeX: number;
  lAnkX: number;
  rHipX: number;
  rHipZ: number;
  rKneeX: number;
  rAnkX: number;
}

function createZeroPose(): PoseState {
  return {
    pelvisX: 0,
    pelvisYOffset: 0,
    pelvisZ: 0,
    pelvisPitch: 0,
    pelvisYaw: 0,
    pelvisRoll: 0,
    spinePitch: 0,
    spineYaw: 0,
    spineRoll: 0,
    chestPitch: 0,
    chestYaw: 0,
    chestRoll: 0,
    neckPitch: 0,
    neckYaw: 0,
    headPitch: 0,
    headYaw: 0,
    headRoll: 0,
    lShX: 0,
    lShY: 0,
    lShZ: 0.08,
    lElbX: 0.2,
    lHandX: 0,
    rShX: 0,
    rShY: 0,
    rShZ: -0.08,
    rElbX: 0.28,
    rHandX: 0,
    lHipX: 0,
    lHipZ: -0.02,
    lKneeX: -0.06,
    lAnkX: 0.04,
    rHipX: 0,
    rHipZ: 0.02,
    rKneeX: -0.06,
    rAnkX: 0.04,
  };
}

function dampPose(cur: PoseState, tgt: PoseState, alpha: number): void {
  cur.pelvisX += (tgt.pelvisX - cur.pelvisX) * alpha;
  cur.pelvisYOffset += (tgt.pelvisYOffset - cur.pelvisYOffset) * alpha;
  cur.pelvisZ += (tgt.pelvisZ - cur.pelvisZ) * alpha;
  cur.pelvisPitch += (tgt.pelvisPitch - cur.pelvisPitch) * alpha;
  cur.pelvisYaw += (tgt.pelvisYaw - cur.pelvisYaw) * alpha;
  cur.pelvisRoll += (tgt.pelvisRoll - cur.pelvisRoll) * alpha;

  cur.spinePitch += (tgt.spinePitch - cur.spinePitch) * alpha;
  cur.spineYaw += (tgt.spineYaw - cur.spineYaw) * alpha;
  cur.spineRoll += (tgt.spineRoll - cur.spineRoll) * alpha;

  cur.chestPitch += (tgt.chestPitch - cur.chestPitch) * alpha;
  cur.chestYaw += (tgt.chestYaw - cur.chestYaw) * alpha;
  cur.chestRoll += (tgt.chestRoll - cur.chestRoll) * alpha;

  cur.neckPitch += (tgt.neckPitch - cur.neckPitch) * alpha;
  cur.neckYaw += (tgt.neckYaw - cur.neckYaw) * alpha;
  cur.headPitch += (tgt.headPitch - cur.headPitch) * alpha;
  cur.headYaw += (tgt.headYaw - cur.headYaw) * alpha;
  cur.headRoll += (tgt.headRoll - cur.headRoll) * alpha;

  cur.lShX += (tgt.lShX - cur.lShX) * alpha;
  cur.lShY += (tgt.lShY - cur.lShY) * alpha;
  cur.lShZ += (tgt.lShZ - cur.lShZ) * alpha;
  cur.lElbX += (tgt.lElbX - cur.lElbX) * alpha;
  cur.lHandX += (tgt.lHandX - cur.lHandX) * alpha;

  cur.rShX += (tgt.rShX - cur.rShX) * alpha;
  cur.rShY += (tgt.rShY - cur.rShY) * alpha;
  cur.rShZ += (tgt.rShZ - cur.rShZ) * alpha;
  cur.rElbX += (tgt.rElbX - cur.rElbX) * alpha;
  cur.rHandX += (tgt.rHandX - cur.rHandX) * alpha;

  cur.lHipX += (tgt.lHipX - cur.lHipX) * alpha;
  cur.lHipZ += (tgt.lHipZ - cur.lHipZ) * alpha;
  cur.lKneeX += (tgt.lKneeX - cur.lKneeX) * alpha;
  cur.lAnkX += (tgt.lAnkX - cur.lAnkX) * alpha;

  cur.rHipX += (tgt.rHipX - cur.rHipX) * alpha;
  cur.rHipZ += (tgt.rHipZ - cur.rHipZ) * alpha;
  cur.rKneeX += (tgt.rKneeX - cur.rKneeX) * alpha;
  cur.rAnkX += (tgt.rAnkX - cur.rAnkX) * alpha;
}

export function PlayerRig() {
  const mode = useGameStore((s) => s.mode);
  const classId = useGameStore((s) => s.classId);
  const lanternOn = useGameStore((s) => s.lanternOn);

  const cls = CHARACTER_CLASSES[classId];
  // V6: Keep hero VISIBLE in CLASS_SELECT for the Live 3D Class Showcase on the stormy bluff!
  const visible = mode !== 'BOAT';
  const isOmbrier = classId === 'ombrier-yeun';

  const handles = useMemo(() => buildHeroRig(classId), [classId]);
  const basePelvisY = useMemo(() => handles.pelvis.position.y, [handles]);

  const menhirFacingYaw = useMemo(
    () =>
      Math.atan2(
        WORLD_LANDMARKS.playerSpawn.x - WORLD_LANDMARKS.menhir.x,
        WORLD_LANDMARKS.playerSpawn.z - WORLD_LANDMARKS.menhir.z
      ),
    []
  );

  const cloakMeta = useMemo(() => {
    const posAttr = handles.cloakMesh.geometry.attributes.position as THREE.BufferAttribute;
    const count = posAttr.count;
    const segX =
      typeof handles.cloakMesh.userData.segX === 'number'
        ? handles.cloakMesh.userData.segX
        : 16;
    const segY =
      typeof handles.cloakMesh.userData.segY === 'number'
        ? handles.cloakMesh.userData.segY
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
      let minY = 0;
      let maxY = 0;
      for (let i = 0; i < count; i++) {
        const y = handles.cloakBasePositions[i * 3 + 1];
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const spanY = Math.max(0.1, maxY - minY);
      for (let i = 0; i < count; i++) {
        const x = handles.cloakBasePositions[i * 3];
        const y = handles.cloakBasePositions[i * 3 + 1];
        uArr[i] = clamp01(x * 0.8 + 0.5);
        vArr[i] = clamp01((maxY - y) / spanY);
      }
    }
    return { uArr, vArr, count };
  }, [handles]);

  const wrapperRef = useRef<THREE.Group>(null);

  // Combat & Exploration VFX refs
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

  // V6 Pre-allocated Cold-Air Breath Vapor & Sprint Mud Splash pools (zero useFrame allocations!)
  const breathMeshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const breathPoolRef = useRef<BreathPuff[]>(
    Array.from({ length: BREATH_POOL_SIZE }, () => ({
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 99,
      life: 1.5,
    }))
  );
  const mudMeshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const mudPoolRef = useRef<MudDroplet[]>(
    Array.from({ length: MUD_SPLASH_POOL_SIZE }, () => ({
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 99,
      life: 0.42,
    }))
  );

  const curPoseRef = useRef<PoseState>(createZeroPose());
  const tgtPoseRef = useRef<PoseState>(createZeroPose());
  const animStateRef = useRef({
    walkPhase: 0,
    prevWalkSin: 0,
    footstepCooldown: 0,
    breathTimer: 1.4,
    breathCursor: 0,
    mudCursor: 0,
    lookAtYaw: 0,
    lookAtPitch: 0,
    simTime: 0,
    prevX: 0,
    prevZ: 0,
    prevYaw: 0,
    prevVx: 0,
    prevVz: 0,
    smoothTurnRoll: 0,
    smoothSlopePitch: 0,
    lanternPitch: 0,
    lanternPitchVel: 0,
    lanternRoll: 0,
    lanternRollVel: 0,
    lastBattleAnim: 'idle' as BattleHeroAnim,
    lastBattleTimer: 0,
    battleAnimElapsed: 0,
    battleAnimDur: 0.78,
    dodgeSide: 1,
    frameCounter: 0,
    initDone: false,
  });

  const vfxMats = useMemo(() => {
    const magicHex =
      classId === 'ombrier-yeun'
        ? '#5ef7be'
        : classId === 'barde-tisseur'
        ? '#a6ebd2'
        : '#5ccbc2';
    const slashMat = new THREE.MeshBasicMaterial({
      color: magicHex,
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
      color: magicHex,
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
      color: magicHex,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const spellDomeMat = new THREE.MeshBasicMaterial({
      color: magicHex,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shardMat = new THREE.MeshBasicMaterial({
      color: magicHex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const breathMat = new THREE.MeshBasicMaterial({
      color: '#cdd8dc',
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    const mudMat = new THREE.MeshBasicMaterial({
      color: '#2c261f',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    return {
      slashMat,
      counterSlashMat,
      parryRingMat,
      parrySparkMat,
      mistMat,
      castRingMat,
      castGoldRingMat,
      spellRingMat,
      spellDomeMat,
      shardMat,
      breathMat,
      mudMat,
    };
  }, [classId]);

  useEffect(() => {
    return () => {
      handles.dispose();
    };
  }, [handles]);

  useEffect(() => {
    return () => {
      vfxMats.slashMat.dispose();
      vfxMats.counterSlashMat.dispose();
      vfxMats.parryRingMat.dispose();
      vfxMats.parrySparkMat.dispose();
      vfxMats.mistMat.dispose();
      vfxMats.castRingMat.dispose();
      vfxMats.castGoldRingMat.dispose();
      vfxMats.spellRingMat.dispose();
      vfxMats.spellDomeMat.dispose();
      vfxMats.shardMat.dispose();
      vfxMats.breathMat.dispose();
      vfxMats.mudMat.dispose();
    };
  }, [vfxMats]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const store = useGameStore.getState();
    const p = runtimeState.player;
    const b = runtimeState.battle;
    const cin = b.cinematic;
    const anim = animStateRef.current;

    const isBattle = store.mode === 'BATTLE';
    const isShowcase = store.mode === 'CLASS_SELECT';
    const isRitual = store.mode === 'RITUAL_QTE';
    const isDialogue = store.mode === 'DIALOGUE';

    const cinScale =
      isBattle && cin
        ? cin.hitStopTimer > 0
          ? 0.04
          : Math.max(0.14, cin.timeScale || b.slowMoFactor || 1)
        : 1;
    const effDt = dt * cinScale;
    anim.simTime += effDt;
    const st = anim.simTime;

    if (anim.footstepCooldown > 0) {
      anim.footstepCooldown = Math.max(0, anim.footstepCooldown - dt);
    }

    // 1. Update world-space Exploration Spell Shockwave VFX
    if (spellGroupRef.current) {
      const vfx = runtimeState.spellVfx;
      spellGroupRef.current.visible = vfx.active;
      if (vfx.active) {
        spellGroupRef.current.position.set(vfx.x, vfx.y - 0.72, vfx.z);
        const progress = clamp01(1 - vfx.timer / 1.05);
        const easeOut = 1 - (1 - progress) * (1 - progress);
        const radius = 0.55 + easeOut * 5.8;

        if (spellRingRef.current) {
          spellRingRef.current.scale.set(radius, radius, 1);
          vfxMats.spellRingMat.opacity = (1 - progress) * 0.82;
        }
        if (spellDomeRef.current) {
          const domeScale = 0.65 + easeOut * 4.0;
          spellDomeRef.current.scale.set(domeScale, domeScale * 0.5, domeScale);
          vfxMats.spellDomeMat.opacity = (1 - progress) * 0.22;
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

    if (!visible || !wrapperRef.current) return;

    // 2. Toggle Passeur d'Écume back-scabbard vs drawn boarding saber seamlessly
    // In CLASS_SELECT & BATTLE draw the ornate saber so players see it proudly; sheath on back in FOOT!
    const weaponDrawn =
      classId !== 'passeur-ecume' ||
      isBattle ||
      isShowcase ||
      p.action === 'light_attack' ||
      p.action === 'heavy_attack' ||
      p.action === 'guard' ||
      p.action === 'parry_success';
    handles.weaponInHand.visible = weaponDrawn;
    if (handles.weaponOnBack) {
      handles.weaponOnBack.visible = !weaponDrawn;
    }

    // 3. Compute world root transform & target 18-joint pose
    let rootX = p.x;
    let rootY = p.y;
    let rootZ = p.z;
    let rootYaw = p.yaw;

    const tgt = tgtPoseRef.current;
    tgt.pelvisX = 0;
    tgt.pelvisYOffset = 0;
    tgt.pelvisZ = 0;
    tgt.pelvisPitch = 0;
    tgt.pelvisYaw = 0;
    tgt.pelvisRoll = 0;
    tgt.spinePitch = 0;
    tgt.spineYaw = 0;
    tgt.spineRoll = 0;
    tgt.chestPitch = 0;
    tgt.chestYaw = 0;
    tgt.chestRoll = 0;
    tgt.neckPitch = 0;
    tgt.neckYaw = 0;
    tgt.headPitch = 0;
    tgt.headYaw = 0;
    tgt.headRoll = 0;
    tgt.lShX = 0;
    tgt.lShY = 0;
    tgt.lShZ = 0.08;
    tgt.lElbX = 0.22;
    tgt.lHandX = 0;
    tgt.rShX = 0;
    tgt.rShY = 0;
    tgt.rShZ = -0.08;
    tgt.rElbX = 0.28;
    tgt.rHandX = 0;
    tgt.lHipX = 0;
    tgt.lHipZ = -0.03;
    tgt.lKneeX = -0.06;
    tgt.lAnkX = 0.04;
    tgt.rHipX = 0;
    tgt.rHipZ = 0.03;
    tgt.rKneeX = -0.06;
    tgt.rAnkX = 0.04;

    let blendRate = 12.5;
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

    // Helper for applying each class's proud grounded idle stance
    const applyClassIdlePose = (breathe: number, shift: number, scan: number, proudBoost: number) => {
      if (classId === 'garde-menhir') {
        tgt.pelvisYOffset = -0.02 + breathe * 0.009;
        tgt.pelvisYaw = 0.14;
        tgt.spinePitch = -0.01 + breathe * 0.014;
        tgt.chestPitch = 0.02 * proudBoost + breathe * 0.02;
        tgt.chestYaw = -0.1 + shift * 0.03;
        tgt.headYaw = scan * 0.1;
        tgt.headPitch = 0.03 + breathe * 0.015;
        tgt.lHipX = 0.09;
        tgt.lHipZ = -0.085;
        tgt.lKneeX = -0.12;
        tgt.rHipX = -0.08;
        tgt.rHipZ = 0.085;
        tgt.rKneeX = -0.1;
        tgt.rShX = 0.24 + proudBoost * 0.12 + breathe * 0.022;
        tgt.rShZ = -0.15;
        tgt.rElbX = 0.48 + proudBoost * 0.12;
        tgt.lShX = 0.05 - breathe * 0.02;
        tgt.lShZ = 0.15;
        tgt.lElbX = 0.28;
      } else if (classId === 'passeur-ecume') {
        tgt.pelvisYOffset = -0.015 + breathe * 0.008;
        tgt.pelvisX = shift * 0.022;
        tgt.pelvisRoll = -shift * 0.024;
        tgt.pelvisYaw = 0.16;
        tgt.spinePitch = -0.05 + breathe * 0.014;
        tgt.chestPitch = -0.02 + breathe * 0.016;
        tgt.chestYaw = -0.12 + shift * 0.04;
        tgt.headYaw = scan * 0.12;
        tgt.headPitch = 0.05;
        tgt.lHipX = 0.12;
        tgt.lHipZ = -0.06;
        tgt.lKneeX = -0.14;
        tgt.rHipX = -0.1;
        tgt.rHipZ = 0.06;
        tgt.rKneeX = -0.1;
        tgt.rShX = 0.22 + proudBoost * 0.16 + breathe * 0.02;
        tgt.rShZ = -0.14;
        tgt.rElbX = 0.56;
        tgt.lShX = -0.04 - breathe * 0.02;
        tgt.lShZ = 0.12;
        tgt.lElbX = 0.26;
      } else if (classId === 'barde-tisseur') {
        tgt.pelvisYOffset = breathe * 0.008;
        tgt.pelvisX = shift * 0.016;
        tgt.pelvisYaw = 0.16;
        tgt.spinePitch = 0.01 + breathe * 0.014;
        tgt.chestPitch = breathe * 0.016;
        tgt.chestYaw = -0.12 + shift * 0.03;
        tgt.headYaw = scan * 0.1;
        tgt.headRoll = Math.sin(t * 0.75) * 0.045;
        tgt.lHipX = 0.1;
        tgt.lKneeX = -0.1;
        tgt.rHipX = -0.06;
        tgt.rKneeX = -0.06;
        tgt.rShX = 0.36 + proudBoost * 0.14 + breathe * 0.025;
        tgt.rShZ = -0.14;
        tgt.rElbX = 0.66;
        tgt.lShX = 0.08 + breathe * 0.02;
        tgt.lShZ = 0.1;
        tgt.lElbX = 0.32;
      } else {
        tgt.pelvisYOffset = -0.055 + breathe * 0.009;
        tgt.pelvisYaw = 0.08;
        tgt.spinePitch = -0.08 + breathe * 0.015;
        tgt.chestPitch = -0.05 + breathe * 0.015;
        tgt.chestYaw = -0.06 + shift * 0.03;
        tgt.headPitch = 0.07;
        tgt.headYaw = scan * 0.09;
        tgt.headRoll = Math.sin(t * 0.55) * 0.06;
        tgt.lHipX = 0.16;
        tgt.lKneeX = -0.24;
        tgt.rHipX = -0.1;
        tgt.rKneeX = -0.18;
        tgt.rShX = -0.12 + proudBoost * 0.22 + breathe * 0.02;
        tgt.rShZ = -0.12;
        tgt.rElbX = 0.36;
        tgt.lShX = 0.16 - breathe * 0.02;
        tgt.lShZ = 0.14;
        tgt.lElbX = 0.44;
      }
    };

    if (isShowcase) {
      // =======================================================================
      // V6 LIVE 3D CLASS SHOWCASE ON STORMY BLUFF (CLASS_SELECT)
      // =======================================================================
      rootX = WORLD_LANDMARKS.playerSpawn.x;
      rootZ = WORLD_LANDMARKS.playerSpawn.z;
      rootY = getWalkableHeight(rootX, rootZ).height;
      rootYaw = 0.35;

      const breathe = Math.sin(t * 1.7);
      const shift = Math.sin(t * 0.58);
      const scan = Math.sin(t * 0.42) * 0.6;
      applyClassIdlePose(breathe, shift, scan, 1.0);
      extraWindBack = 0.38; // Dramatic Finistère bluff storm wind billowing the 16x20 cloak!
      blendRate = 10.0;
    } else if (isRitual) {
      // =======================================================================
      // V6 MENHIR PALM-ON-STONE RITUAL CHANNELING POSE (ritual-menhir.jpeg!)
      // =======================================================================
      rootX = WORLD_LANDMARKS.menhir.x + Math.sin(menhirFacingYaw) * 1.45;
      rootZ = WORLD_LANDMARKS.menhir.z + Math.cos(menhirFacingYaw) * 1.45;
      rootY = getWalkableHeight(rootX, rootZ).height;
      rootYaw = menhirFacingYaw;

      const pulse = Math.sin(t * 3.4);
      tgt.pelvisYOffset = -0.05 + pulse * 0.008;
      tgt.pelvisYaw = -0.16;
      tgt.spinePitch = -0.09 + pulse * 0.015;
      tgt.chestPitch = -0.06;
      tgt.chestYaw = 0.18;
      tgt.neckPitch = 0.12;
      tgt.headPitch = 0.14 + pulse * 0.02;
      tgt.headYaw = -0.04;

      // Grounded forward-braced channeling stance
      tgt.lHipX = 0.28;
      tgt.lHipZ = -0.06;
      tgt.lKneeX = -0.32;
      tgt.rHipX = -0.22;
      tgt.rHipZ = 0.08;
      tgt.rKneeX = -0.24;

      // Left arm extended straight forward pressing palm onto the glowing carved Triskell runes!
      tgt.lShX = 1.54 + pulse * 0.035;
      tgt.lShY = -0.14;
      tgt.lShZ = 0.06;
      tgt.lElbX = 0.24;
      tgt.lHandX = -0.58;

      // Right arm holds weapon reverently low at side
      tgt.rShX = 0.18;
      tgt.rShZ = -0.18;
      tgt.rElbX = 0.44;

      castCircleOpacity = 0.56 + (pulse * 0.5 + 0.5) * 0.3;
      castCircleScale = 1.05 + pulse * 0.06;
      extraWindBack = 0.48 + (pulse * 0.5 + 0.5) * 0.24;
      blendRate = 10.0;
    } else if (isBattle) {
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

      rootX = homeX;
      rootY = homeY;
      rootZ = homeZ;
      rootYaw = stageYaw;

      const breathe = Math.sin(st * 2.1);
      tgt.pelvisYOffset = -0.075 + breathe * 0.012;
      tgt.pelvisYaw = 0.28;
      tgt.spinePitch = -0.1 + breathe * 0.016;
      tgt.chestPitch = -0.06 + breathe * 0.015;
      tgt.chestYaw = -0.18;
      tgt.neckPitch = 0.08;
      tgt.headPitch = 0.06;
      tgt.headYaw = -0.1;

      tgt.lHipX = 0.34;
      tgt.lHipZ = -0.12;
      tgt.lKneeX = -0.4;
      tgt.lAnkX = 0.1;
      tgt.rHipX = -0.26;
      tgt.rHipZ = 0.12;
      tgt.rKneeX = -0.34;
      tgt.rAnkX = 0.14;

      tgt.rShX = 0.54 + breathe * 0.04;
      tgt.rShY = -0.16;
      tgt.rShZ = -0.2;
      tgt.rElbX = 0.68;
      tgt.rHandX = 0.12;

      tgt.lShX = 0.44 - breathe * 0.03;
      tgt.lShY = 0.22;
      tgt.lShZ = 0.28;
      tgt.lElbX = 0.82;

      extraWindBack = 0.28;
      blendRate = 16.0;

      // V5/V6 18-joint FF7 slow-motion battle choreography
      const cinActive =
        cin &&
        cin.kind !== 'none' &&
        cin.kind !== 'enemy_lunge' &&
        cin.subPhase !== 'none';

      if (cinActive) {
        const sub = cin.subPhase;
        const pp = clamp01(cin.phaseProgress);
        const sPP = smoothstep01(pp);

        rootX = homeX + fwdX * cin.heroOffsetFwd + rightX * cin.heroOffsetSide;
        rootZ = homeZ + fwdZ * cin.heroOffsetFwd + rightZ * cin.heroOffsetSide;
        rootY = getWalkableHeight(rootX, rootZ).height + cin.heroJumpY;

        const latAim = cin.heroOffsetFwd > 0.4 ? -Math.atan2(cin.heroOffsetSide * 0.35, 4.8) : 0;
        rootYaw = stageYaw + latAim;
        blendRate = sub === 'impact_slowmo' ? 26.0 : 19.0;

        if (cin.kind === 'basic_attack') {
          if (sub === 'windup') {
            tgt.pelvisYOffset = -0.11 - sPP * 0.04;
            tgt.pelvisYaw = -0.32 * sPP;
            tgt.spinePitch = -0.12 * sPP;
            tgt.spineYaw = -0.35 * sPP;
            tgt.chestYaw = -0.45 * sPP;
            tgt.headYaw = 0.68 * sPP;
            tgt.rShX = 0.54 + sPP * 1.25;
            tgt.rShY = -0.16 - sPP * 0.72;
            tgt.rShZ = -0.22 - sPP * 0.42;
            tgt.rElbX = 0.58;
            tgt.lShX = 0.2 - sPP * 0.55;
            tgt.lElbX = 0.5;
            extraWindBack = 0.45 + sPP * 0.35;
          } else if (sub === 'approach') {
            const stride = Math.sin(pp * Math.PI * 3.0);
            tgt.pelvisYOffset = -0.12 + Math.abs(stride) * 0.06;
            tgt.spinePitch = -0.22;
            tgt.chestPitch = -0.16;
            tgt.chestYaw = -0.64;
            tgt.headYaw = 0.54;
            tgt.headPitch = 0.22;
            tgt.lHipX = stride * 0.72;
            tgt.rHipX = -stride * 0.72;
            tgt.lKneeX = -0.54 - Math.max(0, stride) * 0.48;
            tgt.rKneeX = -0.54 - Math.max(0, -stride) * 0.48;
            tgt.rShX = 1.85;
            tgt.rShY = -0.92;
            tgt.rShZ = -0.58;
            tgt.rElbX = 0.42;
            tgt.lShX = -0.35;
            extraWindBack = 0.96;
          } else if (sub === 'impact_slowmo') {
            const sw = smoothstep01(Math.min(1, pp * 1.35));
            const peak = Math.sin(clamp01(pp * 1.15) * Math.PI);
            tgt.pelvisYOffset = -0.12 + peak * 0.06;
            tgt.pelvisYaw = -0.26 + sw * 0.82;
            tgt.spinePitch = -0.18 - peak * 0.1;
            tgt.chestPitch = -0.12 - peak * 0.08;
            tgt.spineYaw = -0.3 + sw * 0.72;
            tgt.chestYaw = -0.45 + sw * 1.0;
            tgt.headYaw = -(tgt.spineYaw + tgt.chestYaw) * 0.55;
            tgt.lHipX = 0.52;
            tgt.rHipX = -0.45;
            tgt.lKneeX = -0.56;
            tgt.rKneeX = -0.36;
            tgt.rShX = 1.92 - sw * 2.55;
            tgt.rShY = -0.95 + sw * 2.2;
            tgt.rShZ = -0.48 + sw * 0.34;
            tgt.rElbX = 0.22;
            tgt.rHandX = 0.25;
            tgt.lShX = 0.28 - sw * 0.88;
            tgt.lShZ = 0.44;
            slashOpacity = Math.max(0.25, peak * 0.9);
            slashScale = cin.isCrit ? 1.55 : 1.32;
            slashRotZ = -0.28;
            extraWindBack = 0.94;
            extraWindSide = -0.68 * peak;
          } else if (sub === 'follow_through') {
            tgt.pelvisYOffset = -0.1;
            tgt.pelvisYaw = 0.52;
            tgt.spinePitch = -0.14;
            tgt.chestPitch = -0.1;
            tgt.chestYaw = 0.78;
            tgt.headYaw = -0.58;
            tgt.rShX = -0.55;
            tgt.rShY = 1.15;
            tgt.rShZ = -0.14;
            tgt.rElbX = 0.26;
            tgt.lShX = -0.52;
            tgt.lShZ = 0.42;
            slashOpacity = (1 - pp) * 0.38;
            extraWindBack = 0.62;
          } else {
            const hop = Math.sin(pp * Math.PI);
            tgt.pelvisYOffset = -0.075 + hop * 0.2;
            tgt.spinePitch = -0.1 + hop * 0.14;
            tgt.chestYaw = THREE.MathUtils.lerp(0.62, -0.18, sPP);
            tgt.pelvisYaw = THREE.MathUtils.lerp(0.42, 0.28, sPP);
            tgt.rShX = THREE.MathUtils.lerp(-0.4, 0.54, sPP);
            extraWindBack = 0.45 + hop * 0.4;
          }
        } else if (cin.kind === 'skill') {
          const sid = cin.skillId;

          if (sid === 'brise-menhir') {
            if (sub === 'windup') {
              tgt.pelvisYOffset = -0.22 - sPP * 0.06;
              tgt.spinePitch = -0.22;
              tgt.chestPitch = -0.14;
              tgt.headPitch = 0.26;
              tgt.lHipX = 0.52;
              tgt.rHipX = -0.38;
              tgt.lKneeX = -0.82;
              tgt.rKneeX = -0.78;
              tgt.rShX = 0.85 + sPP * 0.65;
              tgt.rShY = 0.3;
              tgt.rElbX = 0.72;
              tgt.lShX = 0.82 + sPP * 0.6;
              tgt.lShY = -0.3;
              tgt.lElbX = 0.75;
              castCircleOpacity = sPP * 0.78;
              castCircleScale = 0.7 + sPP * 0.5;
            } else if (sub === 'approach') {
              tgt.pelvisYOffset = -0.04;
              tgt.spinePitch = 0.16 * Math.sin(pp * Math.PI);
              tgt.chestPitch = 0.14 * Math.sin(pp * Math.PI);
              tgt.headPitch = -0.16;
              tgt.lHipX = 0.62;
              tgt.rHipX = -0.32;
              tgt.lKneeX = -0.92;
              tgt.rKneeX = -0.62;
              tgt.lAnkX = -0.35;
              tgt.rAnkX = -0.35;
              tgt.rShX = 2.72;
              tgt.rShY = 0.18;
              tgt.rShZ = -0.16;
              tgt.rElbX = 0.28;
              tgt.lShX = 2.6;
              tgt.lShY = -0.22;
              tgt.lShZ = 0.2;
              tgt.lElbX = 0.3;
              extraWindBack = 1.2;
            } else if (sub === 'impact_slowmo') {
              const slam = smoothstep01(Math.min(1, pp * 1.45));
              tgt.pelvisYOffset = -0.22;
              tgt.spinePitch = 0.16 - slam * 0.44;
              tgt.chestPitch = 0.14 - slam * 0.36;
              tgt.headPitch = 0.32;
              tgt.lHipX = 0.58;
              tgt.rHipX = -0.46;
              tgt.lKneeX = -0.88;
              tgt.rKneeX = -0.78;
              tgt.rShX = 2.72 - slam * 3.15;
              tgt.rShY = 0.16;
              tgt.rElbX = 0.2;
              tgt.lShX = 2.6 - slam * 2.95;
              tgt.lShY = -0.18;
              tgt.lElbX = 0.22;
              slashOpacity = Math.sin(clamp01(pp * 1.2) * Math.PI) * 0.9;
              slashScale = 1.65;
              slashRotZ = 1.1;
              slashRotX = Math.PI * 0.32;
              extraWindBack = 1.1;
            } else if (sub === 'follow_through') {
              tgt.pelvisYOffset = -0.2;
              tgt.spinePitch = -0.26;
              tgt.chestPitch = -0.18;
              tgt.lKneeX = -0.78;
              tgt.rKneeX = -0.72;
              tgt.rShX = -0.42;
              tgt.lShX = -0.35;
              extraWindBack = 0.65;
            } else {
              const hop = Math.sin(pp * Math.PI);
              tgt.pelvisYOffset = -0.075 + hop * 0.22;
              tgt.spinePitch = THREE.MathUtils.lerp(-0.22, -0.1, sPP);
              tgt.rShX = THREE.MathUtils.lerp(-0.3, 0.54, sPP);
              extraWindBack = 0.55;
            }
          } else if (sid === 'estoc-ecume') {
            if (sub === 'windup') {
              tgt.pelvisYOffset = -0.18;
              tgt.spinePitch = -0.24;
              tgt.chestPitch = -0.16;
              tgt.chestYaw = -0.58 * sPP;
              tgt.headYaw = 0.48 * sPP;
              tgt.lKneeX = -0.72;
              tgt.rKneeX = -0.68;
              tgt.rShX = 0.35;
              tgt.rShY = 0.85 * sPP;
              tgt.rElbX = 0.95;
              extraWindBack = 0.65;
            } else if (sub === 'approach') {
              tgt.pelvisYOffset = -0.2;
              tgt.spinePitch = -0.32;
              tgt.chestPitch = -0.22;
              tgt.chestYaw = -0.62;
              tgt.headPitch = 0.32;
              tgt.lHipX = 0.72;
              tgt.rHipX = -0.68;
              tgt.lKneeX = -0.76;
              tgt.rKneeX = -0.48;
              tgt.rShX = -0.52;
              tgt.rShY = -0.82;
              tgt.rShZ = -0.52;
              mistOpacity = 0.58;
              extraWindBack = 1.18;
            } else if (sub === 'impact_slowmo') {
              const flurry = Math.sin(pp * Math.PI * 2.5);
              tgt.pelvisYOffset = -0.12;
              tgt.spinePitch = -0.18;
              tgt.chestYaw = flurry * 0.88;
              tgt.headYaw = -flurry * 0.55;
              tgt.rShX = 1.15 - flurry * 1.35;
              tgt.rShY = flurry * 1.45;
              tgt.rShZ = -0.34;
              tgt.rElbX = 0.24;
              slashOpacity = 0.92;
              slashScale = 1.55;
              slashRotZ = flurry * 0.75;
              counterSlashOpacity = 0.68;
              counterSlashScale = 1.45;
              extraWindBack = 0.98;
              extraWindSide = flurry * 0.72;
            } else if (sub === 'follow_through') {
              tgt.pelvisYOffset = -0.1;
              tgt.chestYaw = 0.65;
              tgt.rShX = 0.22;
              tgt.rShY = 0.92;
              extraWindBack = 0.58;
            } else {
              const hop = Math.sin(pp * Math.PI);
              tgt.pelvisYOffset = -0.075 + hop * 0.22;
              tgt.chestYaw = THREE.MathUtils.lerp(0.55, -0.18, sPP);
              extraWindBack = 0.5;
            }
          } else if (sid === 'harpon-abysses') {
            if (sub === 'windup' || sub === 'approach') {
              const c = sub === 'windup' ? sPP : 1.0;
              tgt.pelvisYOffset = -0.1;
              tgt.pelvisYaw = -0.45 * c;
              tgt.spineYaw = -0.42 * c;
              tgt.chestYaw = -0.55 * c;
              tgt.chestPitch = 0.18 * c;
              tgt.headYaw = 0.85 * c;
              tgt.rShX = 2.15 * c;
              tgt.rShY = -0.55 * c;
              tgt.rShZ = -0.48 * c;
              tgt.rElbX = 0.88 * c;
              tgt.lShX = 1.25 * c;
              tgt.lElbX = 0.15;
              castCircleOpacity = c * 0.75;
              castCircleScale = 0.75 + c * 0.55;
              extraWindBack = 0.65 * c;
            } else if (sub === 'impact_slowmo') {
              const hurl = smoothstep01(Math.min(1, pp * 1.45));
              tgt.pelvisYOffset = -0.14;
              tgt.pelvisYaw = -0.45 + hurl * 0.95;
              tgt.spinePitch = -0.22 * hurl;
              tgt.chestYaw = -0.55 + hurl * 1.25;
              tgt.headYaw = -0.45 * hurl;
              tgt.lHipX = 0.56;
              tgt.rHipX = -0.48;
              tgt.lKneeX = -0.62;
              tgt.rShX = 2.15 - hurl * 1.45;
              tgt.rShY = -0.55 + hurl * 0.92;
              tgt.rElbX = 0.88 - hurl * 0.72;
              tgt.lShX = 1.25 - hurl * 1.65;
              extraWindBack = 1.05;
            } else {
              tgt.pelvisYOffset = -0.09;
              tgt.chestYaw = THREE.MathUtils.lerp(0.6, -0.18, sPP);
              extraWindBack = 0.45;
            }
          } else if (sid === 'etreinte-ronces') {
            if (sub === 'windup' || sub === 'approach') {
              const rise = sub === 'windup' ? sPP : 1.0;
              tgt.pelvisYOffset = -0.04;
              tgt.spinePitch = 0.12 * rise;
              tgt.chestPitch = 0.12 * rise;
              tgt.headPitch = 0.18 * rise;
              tgt.rShX = 0.54 + 2.0 * rise;
              tgt.rShZ = -0.28 * rise;
              tgt.rElbX = 0.35;
              tgt.lShX = 0.44 + 1.55 * rise;
              tgt.lShZ = 0.35 * rise;
              castCircleOpacity = rise * 0.9;
              castCircleScale = 0.8 + rise * 0.65;
              extraWindBack = 0.65 * rise;
            } else if (sub === 'impact_slowmo') {
              const plunge = smoothstep01(Math.min(1, pp * 1.4));
              tgt.pelvisYOffset = -0.26 * plunge;
              tgt.spinePitch = -0.34 * plunge;
              tgt.chestPitch = -0.22 * plunge;
              tgt.lHipX = 0.62 * plunge;
              tgt.lKneeX = -0.95 * plunge;
              tgt.rKneeX = -0.82 * plunge;
              tgt.rShX = 2.54 - plunge * 1.95;
              tgt.rElbX = 0.18;
              tgt.lShX = 1.99 - plunge * 1.4;
              castCircleOpacity = (1 - pp * 0.4) * 0.95;
              castCircleScale = 1.45 + pp * 0.5;
              extraWindBack = 0.95;
            } else {
              tgt.pelvisYOffset = THREE.MathUtils.lerp(-0.22, -0.075, sPP);
              tgt.spinePitch = THREE.MathUtils.lerp(-0.28, -0.1, sPP);
              extraWindBack = 0.45;
            }
          } else if (sid === 'egide-granit' || sid === 'chant-apaisement') {
            const rise =
              sub === 'windup'
                ? sPP
                : sub === 'approach' || sub === 'impact_slowmo'
                ? 1.0
                : sub === 'follow_through'
                ? 1 - sPP * 0.4
                : 1 - sPP;
            tgt.pelvisYOffset = -0.04 + rise * 0.04;
            tgt.pelvisYaw = 0.08;
            tgt.spinePitch = 0.1 * rise;
            tgt.chestPitch = 0.09 * rise;
            tgt.headPitch = 0.18 * rise;
            tgt.rShX = 0.54 + 1.92 * rise;
            tgt.rShZ = -0.25 * rise;
            tgt.rElbX = 0.25;
            tgt.lShX = 0.44 + 1.65 * rise;
            tgt.lShZ = 0.34 * rise;
            tgt.lElbX = 0.28;
            castCircleOpacity = rise * 0.9;
            castCircleScale = 0.8 + rise * 0.65;
            extraWindBack = 0.55 * rise;
          } else {
            if (sub === 'windup' || sub === 'approach') {
              const rise = sub === 'windup' ? sPP : 1.0;
              tgt.pelvisYOffset = -0.05;
              tgt.spinePitch = 0.1 * rise;
              tgt.chestPitch = 0.1 * rise;
              tgt.chestYaw = -0.35 * rise;
              tgt.headPitch = 0.18 * rise;
              tgt.rShX = 0.54 + 1.95 * rise;
              tgt.rShZ = -0.32 * rise;
              tgt.rElbX = 0.24;
              tgt.lShX = 0.44 + 1.45 * rise;
              tgt.lShZ = 0.38 * rise;
              castCircleOpacity = rise * 0.92;
              castCircleScale = 0.78 + rise * 0.72;
              extraWindBack = 0.62 * rise;
            } else if (sub === 'impact_slowmo') {
              const rel = smoothstep01(Math.min(1, pp * 1.4));
              tgt.pelvisYOffset = -0.1;
              tgt.spinePitch = 0.1 - rel * 0.28;
              tgt.chestPitch = 0.1 - rel * 0.22;
              tgt.chestYaw = -0.35 + rel * 0.95;
              tgt.lHipX = 0.46;
              tgt.rHipX = -0.42;
              tgt.rShX = 2.48 - rel * 1.55;
              tgt.rShY = rel * 0.72;
              tgt.rElbX = 0.16;
              tgt.lShX = 1.88 - rel * 0.95;
              castCircleOpacity = (1 - pp * 0.45) * 0.95;
              castCircleScale = 1.45 + pp * 0.45;
              extraWindBack = 0.98;
            } else if (sub === 'follow_through') {
              tgt.pelvisYOffset = -0.09;
              tgt.spinePitch = -0.15;
              tgt.chestYaw = 0.48;
              tgt.rShX = 0.85;
              tgt.lShX = 0.92;
              castCircleOpacity = (1 - pp) * 0.48;
              extraWindBack = 0.6;
            } else {
              tgt.pelvisYOffset = THREE.MathUtils.lerp(-0.09, -0.075, sPP);
              tgt.rShX = THREE.MathUtils.lerp(0.85, 0.54, sPP);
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
          tgt.pelvisYOffset = -0.05;
          tgt.spinePitch = 0.08 * rise;
          tgt.rShX = 0.54 + 0.85 * rise;
          tgt.lShX = 0.44 + 1.45 * rise;
          castCircleOpacity = rise * 0.82;
          castCircleScale = 0.72 + rise * 0.55;
          extraWindBack = 0.42 * rise;
        } else if (cin.kind === 'parry_counter') {
          if (sub === 'windup') {
            tgt.pelvisYOffset = -0.15;
            tgt.pelvisYaw = -0.26;
            tgt.spinePitch = -0.12;
            tgt.chestYaw = 0.38;
            tgt.rShX = 1.28;
            tgt.rShY = 0.86;
            tgt.rShZ = 0.46;
            tgt.rElbX = 0.84;
            tgt.lShX = 1.16;
            tgt.lShY = -0.52;
            tgt.lShZ = -0.32;
            tgt.lElbX = 0.86;
            parryOpacity = Math.max(0.25, 1 - pp * 0.8);
            parryBurstProgress = pp;
            extraWindBack = 0.78;
          } else if (sub === 'approach') {
            tgt.pelvisYOffset = -0.08;
            tgt.spinePitch = -0.2;
            tgt.chestPitch = -0.16;
            tgt.chestYaw = -0.68;
            tgt.lHipX = 0.58;
            tgt.rHipX = -0.45;
            tgt.lKneeX = -0.78;
            tgt.rKneeX = -0.52;
            tgt.rShX = 2.38;
            tgt.rShY = -0.55;
            tgt.rShZ = -0.35;
            tgt.lShX = 1.38;
            extraWindBack = 1.12;
          } else if (sub === 'impact_slowmo') {
            const sw = smoothstep01(Math.min(1, pp * 1.35));
            const peak = Math.sin(clamp01(pp * 1.15) * Math.PI);
            tgt.pelvisYOffset = -0.12 + peak * 0.1;
            tgt.pelvisYaw = -0.24 + sw * 0.92;
            tgt.spinePitch = -0.16 - peak * 0.12;
            tgt.chestPitch = -0.12 - peak * 0.1;
            tgt.chestYaw = -0.72 + sw * 1.68;
            tgt.rShX = 2.42 - sw * 3.1;
            tgt.rShY = -0.65 + sw * 1.75;
            tgt.rShZ = -0.34;
            tgt.rElbX = 0.18;
            tgt.lShX = 1.2 - sw * 1.65;
            slashOpacity = Math.max(0.3, peak * 0.95);
            slashScale = 1.68;
            slashRotZ = 0.78;
            slashRotX = Math.PI * 0.36;
            counterSlashOpacity = Math.max(0.35, peak * 0.96);
            counterSlashScale = 1.82;
            extraWindBack = 1.16;
            extraWindSide = 0.74;
          } else if (sub === 'follow_through') {
            tgt.pelvisYOffset = -0.13;
            tgt.pelvisYaw = 0.58;
            tgt.spinePitch = -0.16;
            tgt.chestYaw = 0.85;
            tgt.rShX = -0.62;
            tgt.rShY = 1.05;
            counterSlashOpacity = (1 - pp) * 0.45;
            extraWindBack = 0.7;
          } else {
            const hop = Math.sin(pp * Math.PI);
            tgt.pelvisYOffset = -0.075 + hop * 0.24;
            tgt.chestYaw = THREE.MathUtils.lerp(0.65, -0.18, sPP);
            tgt.rShX = THREE.MathUtils.lerp(-0.45, 0.54, sPP);
            extraWindBack = 0.5;
          }
        }
      } else if (hAnim === 'parry') {
        const impact = Math.sin(prog * Math.PI);
        tgt.pelvisYOffset = -0.14 - impact * 0.05;
        tgt.pelvisZ = impact * 0.15;
        tgt.pelvisYaw = -0.22;
        tgt.spinePitch = -0.12;
        tgt.chestYaw = 0.36;
        tgt.rShX = 1.26;
        tgt.rShY = 0.84;
        tgt.rShZ = 0.48;
        tgt.rElbX = 0.82;
        tgt.lShX = 1.14;
        tgt.lShY = -0.5;
        tgt.lShZ = -0.32;
        tgt.lElbX = 0.86;
        parryOpacity = Math.max(0, 1 - prog * 0.95);
        parryBurstProgress = prog;
        extraWindBack = 0.55 + impact * 0.35;
      } else if (hAnim === 'dodge') {
        const arc = Math.sin(prog * Math.PI);
        const side = anim.dodgeSide;
        const shift = side * 1.35 * arc;
        rootX = homeX + rightX * shift;
        rootZ = homeZ + rightZ * shift;
        rootY = getWalkableHeight(rootX, rootZ).height;
        tgt.pelvisYOffset = -0.2 * arc - 0.07;
        tgt.pelvisRoll = -side * 0.28 * arc;
        tgt.spinePitch = -0.24 * arc;
        tgt.chestPitch = -0.16 * arc;
        tgt.chestYaw = side * 0.42 * arc;
        tgt.lHipX = 0.52 * arc;
        tgt.rHipX = -0.46 * arc;
        tgt.lKneeX = -0.72 * arc;
        tgt.rKneeX = -0.68 * arc;
        tgt.rShX = -0.32 * arc;
        tgt.rShZ = -0.4 * arc;
        tgt.lShX = 0.52 * arc;
        tgt.lShZ = 0.5 * arc;
        mistOpacity = arc * (isOmbrier ? 0.68 : 0.42);
        mistOffsetX = -side * 0.62;
        mistOffsetZ = 0.25;
        extraWindBack = 0.7 * arc;
        extraWindSide = -side * 0.72 * arc;
      } else if (hAnim === 'hurt') {
        const recoil = Math.sin(prog * Math.PI);
        tgt.pelvisYOffset = -0.09 - recoil * 0.05;
        tgt.pelvisZ = recoil * 0.42;
        tgt.spinePitch = 0.22 * recoil;
        tgt.chestPitch = 0.18 * recoil;
        tgt.chestRoll = Math.sin(prog * Math.PI * 2) * 0.16;
        tgt.headPitch = 0.22 * recoil;
        tgt.rShX = 0.22 - recoil * 0.75;
        tgt.rShZ = -0.42 * recoil;
        tgt.lShX = 0.14 - recoil * 0.65;
        tgt.lShZ = 0.5 * recoil;
        isHurtFlash = true;
        extraWindBack = 0.45 * recoil;
      }
    } else {
      // =======================================================================
      // V6 EXPLORATION LOCOMOTION + FOOTSTEPS + HEAD/NECK LOOK-AT IK
      // =======================================================================
      const speed = isDialogue ? 0 : p.speed;
      const moving = speed > 0.22;
      const sprinting = speed > cls.stats.moveSpeed + 0.85;

      // In DIALOGUE, turn smoothly to face Yann le Veilleur
      if (isDialogue) {
        const dxY = WORLD_LANDMARKS.yannPos.x - rootX;
        const dzY = WORLD_LANDMARKS.yannPos.z - rootZ;
        rootYaw = Math.atan2(-dxY, -dzY);
      }

      const fwdX = -Math.sin(rootYaw);
      const fwdZ = -Math.cos(rootYaw);
      const aheadY = getWalkableHeight(rootX + fwdX * 0.65, rootZ + fwdZ * 0.65).height;
      const rawSlope = THREE.MathUtils.clamp((aheadY - rootY) / 0.65, -0.45, 0.55);
      anim.smoothSlopePitch += (rawSlope - anim.smoothSlopePitch) * Math.min(1, dt * 6);

      if (moving) {
        const speedNorm = Math.min(1.3, speed / Math.max(1, cls.stats.moveSpeed));
        const phaseRate = sprinting ? 11.4 : 7.8 * speedNorm;
        anim.walkPhase += dt * phaseRate;
        const wp = anim.walkPhase;

        const strideFactor = Math.min(1, speed / Math.max(1, cls.stats.moveSpeed));
        const strideAmp = sprinting ? 0.76 : 0.48 * strideFactor;

        const s = Math.sin(wp);
        const c = Math.cos(wp);

        // V6 STRIDE-PHASE FOOTSTEP FOLEY & SPRINT MUD SPLASHES (zero allocations!)
        const crossedZero =
          (anim.prevWalkSin <= 0 && s > 0) || (anim.prevWalkSin >= 0 && s < 0);
        anim.prevWalkSin = s;

        if (crossedZero && anim.footstepCooldown <= 0) {
          anim.footstepCooldown = sprinting ? 0.22 : 0.34;
          const walkInfo = getWalkableHeight(rootX, rootZ);
          let surface: 'mud' | 'stone' | 'wood' = 'mud';
          if (walkInfo.onPier) {
            surface = 'wood';
          } else {
            const dChapel = Math.hypot(
              rootX - WORLD_LANDMARKS.chapelCenter.x,
              rootZ - WORLD_LANDMARKS.chapelCenter.z
            );
            const dMenhir = Math.hypot(
              rootX - WORLD_LANDMARKS.menhir.x,
              rootZ - WORLD_LANDMARKS.menhir.z
            );
            const dBreach = Math.hypot(
              rootX - WORLD_LANDMARKS.spectralBreach.x,
              rootZ - WORLD_LANDMARKS.spectralBreach.z
            );
            if (dChapel < 9.5 || dMenhir < 4.8 || dBreach < 4.5) {
              surface = 'stone';
            }
          }
          eventBus.emit('FOOTSTEP', { surface, sprint: sprinting });

          // Kick up tiny dark wet mud/water droplets off boot heel while sprinting!
          if (sprinting && surface !== 'wood') {
            const footSide = s > 0 ? -1 : 1;
            const rgtX = Math.cos(rootYaw);
            const rgtZ = -Math.sin(rootYaw);
            const mPool = mudPoolRef.current;
            for (let k = 0; k < 3; k++) {
              const idx = anim.mudCursor % MUD_SPLASH_POOL_SIZE;
              anim.mudCursor++;
              const d = mPool[idx];
              const spread = (k - 1) * 0.45;
              d.x = rootX + rgtX * (footSide * 0.14) - fwdX * 0.18;
              d.y = rootY + 0.06;
              d.z = rootZ + rgtZ * (footSide * 0.14) - fwdZ * 0.18;
              d.vx = -fwdX * (1.1 + k * 0.25) + rgtX * (footSide * 0.35 + spread);
              d.vy = 1.25 + k * 0.32;
              d.vz = -fwdZ * (1.1 + k * 0.25) + rgtZ * (footSide * 0.35 + spread);
              d.age = 0;
              d.life = 0.34 + k * 0.05;
            }
          }
        }

        tgt.lHipX = s * strideAmp;
        tgt.rHipX = -s * strideAmp;
        tgt.lKneeX = -0.12 - Math.max(0, c) * (sprinting ? 0.96 : 0.62) * strideFactor;
        tgt.rKneeX = -0.12 - Math.max(0, -c) * (sprinting ? 0.96 : 0.62) * strideFactor;
        tgt.lAnkX = Math.sin(wp - 0.55) * (sprinting ? 0.34 : 0.22) * strideFactor;
        tgt.rAnkX = -Math.sin(wp - 0.55) * (sprinting ? 0.34 : 0.22) * strideFactor;

        tgt.pelvisYOffset =
          Math.abs(c) * (sprinting ? 0.065 : 0.036) * strideFactor - (sprinting ? 0.05 : 0.015);
        tgt.pelvisX = s * (sprinting ? 0.022 : 0.015) * strideFactor;
        tgt.pelvisRoll = s * (sprinting ? 0.048 : 0.028) * strideFactor + anim.smoothTurnRoll * 0.45;
        tgt.pelvisYaw = -s * (sprinting ? 0.12 : 0.075) * strideFactor;

        const slopeLean = Math.max(0, anim.smoothSlopePitch) * 0.26;
        const forwardLean = (sprinting ? 0.24 : 0.08 * strideFactor) + slopeLean;
        tgt.spinePitch = -forwardLean * 0.58;
        tgt.chestPitch = -forwardLean * 0.42;
        tgt.spineYaw = s * (sprinting ? 0.09 : 0.05) * strideFactor;
        tgt.chestYaw = s * (sprinting ? 0.14 : 0.085) * strideFactor;
        tgt.chestRoll = anim.smoothTurnRoll * 0.55;
        tgt.neckPitch = forwardLean * 0.48;
        tgt.headPitch = forwardLean * 0.35;
        tgt.headYaw = -tgt.chestYaw * 0.6;

        tgt.lShX = -s * (sprinting ? 0.68 : 0.42) * strideFactor;
        tgt.lShZ = 0.11;
        tgt.lElbX = 0.26 + Math.max(0, -s) * (sprinting ? 0.66 : 0.34);

        const holdingWeapon = weaponDrawn;
        tgt.rShX =
          s * (sprinting ? 0.44 : holdingWeapon ? 0.24 : 0.4) * strideFactor +
          (holdingWeapon ? 0.14 : 0.02);
        tgt.rShZ = -0.12;
        tgt.rElbX = holdingWeapon
          ? 0.38 + Math.max(0, s) * 0.22
          : 0.26 + Math.max(0, s) * 0.34;

        extraWindBack = Math.min(0.8, speed * 0.075);
        blendRate = 14.5;
      } else {
        const breathe = Math.sin(t * 1.75);
        const shift = Math.sin(t * 0.62);
        const scan = isDialogue ? 0 : Math.sin(t * 0.38);
        applyClassIdlePose(breathe, shift, scan, 0);
        blendRate = 8.5;
      }

      // V6 EXPLORATION HEAD / NECK LOOK-AT IK toward nearest landmark/interactable within 7.5m!
      let wantLookYaw = 0;
      let wantLookPitch = 0;
      if (store.mode === 'FOOT' && p.action === 'idle') {
        let bestDistSq = 7.5 * 7.5;
        let lookX = 0;
        let lookY = 0;
        let lookZ = 0;
        let foundTarget = false;

        const considerTarget = (tx: number, ty: number, tz: number) => {
          const dx = tx - rootX;
          const dz = tz - rootZ;
          const d2 = dx * dx + dz * dz;
          if (d2 > 0.36 && d2 < bestDistSq) {
            bestDistSq = d2;
            lookX = tx;
            lookY = ty;
            lookZ = tz;
            foundTarget = true;
          }
        };

        considerTarget(
          WORLD_LANDMARKS.menhir.x,
          WORLD_LANDMARKS.menhir.y + 2.1,
          WORLD_LANDMARKS.menhir.z
        );
        considerTarget(
          WORLD_LANDMARKS.spectralBreach.x,
          WORLD_LANDMARKS.spectralBreach.y + 1.6,
          WORLD_LANDMARKS.spectralBreach.z
        );
        considerTarget(runtimeState.boat.x, runtimeState.boat.y + 0.9, runtimeState.boat.z);
        considerTarget(
          WORLD_LANDMARKS.yannPos.x,
          WORLD_LANDMARKS.yannPos.y + 1.65,
          WORLD_LANDMARKS.yannPos.z
        );
        considerTarget(
          WORLD_LANDMARKS.chapelAltar.x,
          WORLD_LANDMARKS.chapelAltar.y + 1.1,
          WORLD_LANDMARKS.chapelAltar.z
        );
        for (let i = 0; i < LORE_STELES.length; i++) {
          const stDef = LORE_STELES[i];
          considerTarget(stDef.x, rootY + 1.15, stDef.z);
        }

        if (foundTarget) {
          const dx = lookX - rootX;
          const dz = lookZ - rootZ;
          const dy = lookY - (rootY + 1.65);
          const horizDist = Math.max(0.5, Math.hypot(dx, dz));
          const targetWorldYaw = Math.atan2(-dx, -dz);
          const relYaw = shortestAngleDelta(rootYaw, targetWorldYaw);
          // Only turn head naturally if landmark isn't straight behind the hero (> 125 deg)
          if (Math.abs(relYaw) < 2.18) {
            wantLookYaw = THREE.MathUtils.clamp(relYaw, -0.55, 0.55);
            wantLookPitch = THREE.MathUtils.clamp(Math.atan2(dy, horizDist), -0.28, 0.28);
          }
        }
      }

      const lookDamp = 1 - Math.exp(-5.2 * dt);
      anim.lookAtYaw += (wantLookYaw - anim.lookAtYaw) * lookDamp;
      anim.lookAtPitch += (wantLookPitch - anim.lookAtPitch) * lookDamp;

      tgt.neckYaw += anim.lookAtYaw * 0.4;
      tgt.headYaw += anim.lookAtYaw * 0.6;
      tgt.neckPitch += anim.lookAtPitch * 0.35;
      tgt.headPitch += anim.lookAtPitch * 0.65;

      if (p.action === 'dodge') {
        const prog = clamp01(1 - p.actionTimer / 0.44);
        const arc = Math.sin(prog * Math.PI);
        tgt.pelvisYOffset = -0.3 * arc;
        tgt.pelvisPitch = -0.48 * arc;
        tgt.pelvisRoll = Math.sin(prog * Math.PI * 2) * 0.24;
        tgt.spinePitch = -0.24 * arc;
        tgt.lHipX = 0.58 * arc;
        tgt.rHipX = -0.48 * arc;
        tgt.lKneeX = -0.84 * arc;
        tgt.rKneeX = -0.74 * arc;
        tgt.rShX = -0.48;
        tgt.lShX = 0.58;
        mistOpacity = arc * (isOmbrier ? 0.62 : 0.36);
        extraWindBack = 0.85 * arc;
        blendRate = 20.0;
      } else if (p.action === 'spell') {
        const prog = clamp01(1 - p.actionTimer / 0.55);
        const arc = Math.sin(prog * Math.PI);
        tgt.rShX = 2.25 - prog * 0.42;
        tgt.rElbX = 0.18;
        tgt.lShX = 1.72;
        tgt.lElbX = 0.24;
        tgt.spinePitch = 0.1 * arc;
        tgt.chestPitch = 0.08 * arc;
        castCircleOpacity = arc * 0.82;
        castCircleScale = 0.7 + prog * 0.85;
        extraWindBack = 0.55 * arc;
        blendRate = 18.0;
      } else if (p.action === 'guard') {
        tgt.rShX = 1.16;
        tgt.rShY = 0.74;
        tgt.rShZ = 0.44;
        tgt.rElbX = 0.78;
        tgt.lShX = 0.96;
        tgt.lShZ = -0.32;
        const inParryWindow = nowSec() - p.guardStartTime <= cls.stats.parryWindowSec;
        parryOpacity = inParryWindow ? 0.65 : 0.2;
        parryBurstProgress = 0.25;
      }
    }

    // 4. Apply root transform & compute acceleration / angular turn rate for physics
    wrapperRef.current.position.set(rootX, rootY, rootZ);
    wrapperRef.current.rotation.y = rootYaw;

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

    const targetTurnRoll = THREE.MathUtils.clamp(yawRate * 0.055, -0.14, 0.14);
    anim.smoothTurnRoll += (targetTurnRoll - anim.smoothTurnRoll) * Math.min(1, dt * 8);

    anim.prevX = rootX;
    anim.prevZ = rootZ;
    anim.prevVx = vx;
    anim.prevVz = vz;
    anim.prevYaw = rootYaw;

    // 5. Critically-damped smooth cross-blend across ALL 18 joints!
    const alpha = 1 - Math.exp(-blendRate * Math.max(0.001, effDt));
    const cur = curPoseRef.current;
    dampPose(cur, tgt, alpha);

    handles.pelvis.position.set(cur.pelvisX, basePelvisY + cur.pelvisYOffset, cur.pelvisZ);
    handles.pelvis.rotation.set(cur.pelvisPitch, cur.pelvisYaw, cur.pelvisRoll);

    handles.spine.rotation.set(cur.spinePitch, cur.spineYaw, cur.spineRoll);
    handles.chest.rotation.set(cur.chestPitch, cur.chestYaw, cur.chestRoll);
    handles.neck.rotation.set(cur.neckPitch, cur.neckYaw, 0);
    handles.head.rotation.set(cur.headPitch, cur.headYaw, cur.headRoll);

    handles.leftShoulder.rotation.set(cur.lShX, cur.lShY, cur.lShZ);
    handles.leftElbow.rotation.x = cur.lElbX;
    handles.leftHand.rotation.x = cur.lHandX;

    handles.rightShoulder.rotation.set(cur.rShX, cur.rShY, cur.rShZ);
    handles.rightElbow.rotation.x = cur.rElbX;
    handles.rightHand.rotation.x = cur.rHandX;

    handles.leftHip.rotation.set(cur.lHipX, 0, cur.lHipZ);
    handles.leftKnee.rotation.x = cur.lKneeX;
    handles.leftAnkle.rotation.x = cur.lAnkX;

    handles.rightHip.rotation.set(cur.rHipX, 0, cur.rHipZ);
    handles.rightKnee.rotation.x = cur.rKneeX;
    handles.rightAnkle.rotation.x = cur.rAnkX;

    // 6. HIGH-RES 16×20 VERTEX-ANIMATED TATTERED CLOAK
    const posAttr = handles.cloakMesh.geometry.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const basePos = handles.cloakBasePositions;
    const { uArr, vArr, count } = cloakMeta;

    const stormGust = 0.56 + Math.sin(st * 1.45) * 0.24 + Math.sin(st * 3.1) * 0.14;
    const windSideX =
      -0.46 * stormGust + THREE.MathUtils.clamp(-yawRate * 0.14, -0.58, 0.58) + extraWindSide;
    const windBackZ = 0.28 * stormGust + extraWindBack;
    const waveTime = st * 5.4;

    for (let i = 0; i < count; i++) {
      const v = vArr[i];
      const u = uArr[i];
      const v2 = v * v;
      const v3 = v2 * v;

      const travel1 = Math.sin(v * 6.8 - waveTime + u * 2.7);
      const travel2 = Math.cos(v * 11.4 - waveTime * 1.45 - u * 4.2);
      const hemFlutter = (travel1 * 0.08 + travel2 * 0.035) * (0.35 + stormGust * 0.65);

      const dx = windSideX * v2 + travel1 * 0.058 * v2;
      const dz = windBackZ * v2 + hemFlutter * v + Math.abs(windSideX) * 0.12 * v3;
      const liftY = Math.min(0.42, (Math.abs(dx) + Math.abs(dz)) * 0.25) * v;

      const idx3 = i * 3;
      arr[idx3] = basePos[idx3] + dx;
      arr[idx3 + 1] = basePos[idx3 + 1] + liftY;
      arr[idx3 + 2] = basePos[idx3 + 2] + dz;
    }
    posAttr.needsUpdate = true;
    anim.frameCounter = (anim.frameCounter + 1) & 1;
    if (anim.frameCounter === 0) {
      handles.cloakMesh.geometry.computeVertexNormals();
    }

    // 7. SPRING-DAMPED SECONDARY CLOTH, HAIR BRAIDS, TASSETS & RIBBONS PHYSICS
    const legClearance = Math.max(Math.abs(cur.lHipX), Math.abs(cur.rHipX));
    const swayParts = handles.secondarySwayParts;
    for (let i = 0; i < swayParts.length; i++) {
      const part = swayParts[i];
      const ud = part.userData;
      const baseRx = typeof ud.baseRotX === 'number' ? ud.baseRotX : 0;
      const baseRz = typeof ud.baseRotZ === 'number' ? ud.baseRotZ : 0;
      const phase = typeof ud.swayPhase === 'number' ? ud.swayPhase : i * 0.9;
      const kind = typeof ud.swayKind === 'string' ? ud.swayKind : 'cloth';

      const flutter = Math.sin(st * 4.4 + phase) * 0.09 + Math.cos(st * 7.2 + phase) * 0.04;
      const turnWhip = THREE.MathUtils.clamp(-yawRate * 0.075, -0.35, 0.35);

      if (kind === 'tasset' || kind === 'coattail' || kind === 'tabard' || kind === 'coat') {
        part.rotation.x = baseRx + legClearance * 0.42 + extraWindBack * 0.24 + flutter * 0.55;
        part.rotation.z = baseRz + turnWhip * 0.65 + Math.cos(st * 3.1 + phase) * 0.05;
      } else if (kind === 'hair' || kind === 'braid') {
        part.rotation.x = baseRx + extraWindBack * 0.45 + flutter * 0.9;
        part.rotation.z = baseRz + turnWhip * 0.85 - 0.1 * stormGust + Math.cos(st * 3.6 + phase) * 0.07;
      } else {
        part.rotation.x = baseRx + extraWindBack * 0.55 + flutter * 1.25;
        part.rotation.z = baseRz + turnWhip * 0.9 - 0.18 * stormGust + Math.sin(st * 5.2 + phase) * 0.12;
      }
    }

    // 8. SWINGING BELT LANTERN PENDULUM PHYSICS + FLICKERING FLAME
    const kSpring = 38.0;
    const damping = 5.6;
    const walkImpulse = !isBattle && !isShowcase && p.speed > 0.3 ? Math.sin(anim.walkPhase) * 0.78 : 0;
    const drivePitch = THREE.MathUtils.clamp(-localFwdAcc * 0.042 + walkImpulse * 0.34, -1.1, 1.1);
    const driveRoll = THREE.MathUtils.clamp(localRightAcc * 0.042 - yawRate * 0.11, -1.0, 1.0);

    anim.lanternPitchVel +=
      (-kSpring * (anim.lanternPitch - drivePitch * 0.35) - damping * anim.lanternPitchVel) * effDt;
    anim.lanternRollVel +=
      (-kSpring * (anim.lanternRoll - driveRoll * 0.35) - damping * anim.lanternRollVel) * effDt;
    anim.lanternPitch = THREE.MathUtils.clamp(anim.lanternPitch + anim.lanternPitchVel * effDt, -0.7, 0.7);
    anim.lanternRoll = THREE.MathUtils.clamp(anim.lanternRoll + anim.lanternRollVel * effDt, -0.6, 0.6);

    handles.lanternPivot.rotation.set(
      anim.lanternPitch + Math.sin(st * 2.5) * 0.024,
      0,
      anim.lanternRoll + 0.06
    );
    const flicker = 1 + Math.sin(t * 9.2) * 0.065 + Math.cos(t * 15.1) * 0.04;
    handles.lanternLight.intensity = lanternOn ? (isOmbrier ? 5.0 : 4.6) * flicker : 0;
    handles.lanternFlameMesh.visible = lanternOn;

    // 9. V6 COLD-AIR BREATH VAPOR PUFFS (~3.2s cadence) & SPRINT MUD DROPLETS
    anim.breathTimer -= dt;
    if (anim.breathTimer <= 0 && !isBattle) {
      anim.breathTimer = 3.1 + Math.sin(t * 1.3) * 0.45;
      const bPool = breathPoolRef.current;
      const idx = anim.breathCursor % BREATH_POOL_SIZE;
      anim.breathCursor++;
      const puff = bPool[idx];
      const fX = -Math.sin(rootYaw);
      const fZ = -Math.cos(rootYaw);
      puff.x = rootX + fX * 0.19;
      puff.y = rootY + 1.62;
      puff.z = rootZ + fZ * 0.19;
      puff.vx = fX * 0.24 - 0.18;
      puff.vy = 0.22;
      puff.vz = fZ * 0.24 + 0.08;
      puff.age = 0;
      puff.life = 1.45;
    }

    const bPool = breathPoolRef.current;
    for (let i = 0; i < BREATH_POOL_SIZE; i++) {
      const puff = bPool[i];
      const mesh = breathMeshRefs.current[i];
      if (!mesh) continue;
      if (puff.age < puff.life) {
        puff.age += dt;
        puff.x += puff.vx * dt;
        puff.y += puff.vy * dt;
        puff.z += puff.vz * dt;
        const norm = puff.age / puff.life;
        mesh.visible = true;
        mesh.position.set(puff.x, puff.y, puff.z);
        const sc = 0.055 + norm * 0.19;
        mesh.scale.setScalar(sc * (1 - norm * 0.35));
      } else {
        mesh.visible = false;
      }
    }

    const mPool = mudPoolRef.current;
    for (let i = 0; i < MUD_SPLASH_POOL_SIZE; i++) {
      const d = mPool[i];
      const mesh = mudMeshRefs.current[i];
      if (!mesh) continue;
      if (d.age < d.life) {
        d.age += dt;
        d.vy -= 6.8 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;
        const norm = d.age / d.life;
        mesh.visible = d.y > rootY - 0.15;
        mesh.position.set(d.x, d.y, d.z);
        mesh.scale.setScalar(Math.max(0.01, (1 - norm) * 0.042));
      } else {
        mesh.visible = false;
      }
    }

    // 10. Update combat VFX meshes
    if (slashArcRef.current) {
      vfxMats.slashMat.opacity = slashOpacity;
      slashArcRef.current.visible = slashOpacity > 0.02;
      slashArcRef.current.scale.setScalar(slashScale);
      slashArcRef.current.rotation.set(slashRotX, 0, slashRotZ);
    }

    if (counterArcRef.current) {
      vfxMats.counterSlashMat.opacity = counterSlashOpacity;
      counterArcRef.current.visible = counterSlashOpacity > 0.02;
      counterArcRef.current.scale.setScalar(counterSlashScale);
      counterArcRef.current.rotation.set(Math.PI * 0.55, 0, -0.45 + st * 4.5);
    }

    if (parryGroupRef.current && parryRingRef.current) {
      const showParry = parryOpacity > 0.02;
      parryGroupRef.current.visible = showParry;
      if (showParry) {
        vfxMats.parryRingMat.opacity = parryOpacity;
        vfxMats.parrySparkMat.opacity = parryOpacity;
        const rScale = 0.55 + parryBurstProgress * 1.35;
        parryRingRef.current.scale.setScalar(rScale);
        parryRingRef.current.rotation.z = st * 4.2;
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
        vfxMats.mistMat.opacity = mistOpacity;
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
        vfxMats.castRingMat.opacity = castCircleOpacity;
        vfxMats.castGoldRingMat.opacity = castCircleOpacity * 0.82;
        castCircleGroupRef.current.scale.setScalar(castCircleScale);
        castOuterRingRef.current.rotation.z = st * 1.9;
        castInnerRingRef.current.rotation.z = -st * 3.1;
      }
    }

    // 11. Crimson hurt hit-flash across rig materials
    const flashMats = handles.hitFlashMaterials;
    for (let i = 0; i < flashMats.length; i++) {
      const m = flashMats[i];
      if (isHurtFlash) {
        m.emissive.setHex(0x8c1e1e);
        m.emissiveIntensity = 0.72;
      } else {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
      }
    }
  });

  return (
    <>
      <group ref={wrapperRef} visible={visible}>
        <primitive object={handles.root} />

        <mesh
          ref={slashArcRef}
          position={[0, 1.18, -1.0]}
          rotation={[Math.PI * 0.5, 0, 0]}
          material={vfxMats.slashMat}
          visible={false}
        >
          <ringGeometry args={[0.85, 1.52, 22, 1, -Math.PI * 0.56, Math.PI * 1.12]} />
        </mesh>

        <mesh
          ref={counterArcRef}
          position={[0, 1.28, -0.92]}
          rotation={[Math.PI * 0.55, 0, 0]}
          material={vfxMats.counterSlashMat}
          visible={false}
        >
          <ringGeometry args={[0.92, 1.65, 22, 1, -Math.PI * 0.62, Math.PI * 1.24]} />
        </mesh>

        <group ref={parryGroupRef} position={[0, 1.22, -0.62]} visible={false}>
          <mesh ref={parryRingRef} material={vfxMats.parryRingMat}>
            <ringGeometry args={[0.38, 0.5, 18]} />
          </mesh>
          {SPARK_ANGLES.map((_, idx) => (
            <mesh
              key={idx}
              ref={(el) => {
                parrySparkRefs.current[idx] = el;
              }}
              material={vfxMats.parrySparkMat}
            >
              <octahedronGeometry args={[0.16, 0]} />
            </mesh>
          ))}
        </group>

        <group ref={dodgeMistGroupRef} visible={false}>
          <mesh ref={dodgeMistMainRef} position={[0, 0.94, 0.2]} material={vfxMats.mistMat}>
            <sphereGeometry args={[0.58, 10, 8]} />
          </mesh>
          <mesh ref={dodgeMistTrailRef} position={[0, 0.8, 0.52]} material={vfxMats.mistMat}>
            <sphereGeometry args={[0.46, 10, 8]} />
          </mesh>
        </group>

        <group ref={castCircleGroupRef} position={[0, 0.06, 0]} visible={false}>
          <mesh
            ref={castOuterRingRef}
            rotation={[-Math.PI * 0.5, 0, 0]}
            material={vfxMats.castRingMat}
          >
            <ringGeometry args={[1.1, 1.24, 28]} />
          </mesh>
          <mesh
            ref={castInnerRingRef}
            rotation={[-Math.PI * 0.5, 0, 0]}
            position={[0, 0.015, 0]}
            material={vfxMats.castGoldRingMat}
          >
            <ringGeometry args={[0.7, 0.8, 6]} />
          </mesh>
        </group>
      </group>

      {/* World-Space Cold-Air Breath Vapor Puffs */}
      {Array.from({ length: BREATH_POOL_SIZE }).map((_, idx) => (
        <mesh
          key={`breath-${idx}`}
          ref={(el) => {
            breathMeshRefs.current[idx] = el;
          }}
          material={vfxMats.breathMat}
          visible={false}
        >
          <sphereGeometry args={[1, 7, 6]} />
        </mesh>
      ))}

      {/* World-Space Sprint Mud/Water Boot Heel Splash Droplets */}
      {Array.from({ length: MUD_SPLASH_POOL_SIZE }).map((_, idx) => (
        <mesh
          key={`mud-${idx}`}
          ref={(el) => {
            mudMeshRefs.current[idx] = el;
          }}
          material={vfxMats.mudMat}
          visible={false}
        >
          <dodecahedronGeometry args={[1, 0]} />
        </mesh>
      ))}

      {/* World-Space Exploration Spell Shockwave & Runic Shards VFX */}
      <group ref={spellGroupRef} visible={false}>
        <mesh
          ref={spellRingRef}
          rotation={[-Math.PI * 0.5, 0, 0]}
          position={[0, 0.12, 0]}
          material={vfxMats.spellRingMat}
        >
          <ringGeometry args={[0.82, 0.98, 28]} />
        </mesh>
        <mesh ref={spellDomeRef} position={[0, 0.18, 0]} material={vfxMats.spellDomeMat}>
          <sphereGeometry args={[1, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
        </mesh>
        {SHARD_ANGLES.map((_, idx) => (
          <mesh
            key={idx}
            ref={(el) => {
              shardRefs.current[idx] = el;
            }}
            material={vfxMats.shardMat}
          >
            <octahedronGeometry args={[0.14, 0]} />
          </mesh>
        ))}
      </group>
    </>
  );
}
