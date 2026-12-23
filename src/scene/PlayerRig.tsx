import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CHARACTER_CLASSES } from '../config/classes';
import {
  getWalkableHeight,
  LORE_STELES,
  WORLD_LANDMARKS,
} from '../config/crozonWorld';
import {
  CLASS_WEAPON_FORGE_CONFIG,
  getWeaponUpgradeStats,
} from '../config/forging';
import { BRASPARTS_HERMIT_WORLD } from '../config/worldColliders';
import { eventBus } from '../state/eventBus';
import { BattleHeroAnim, runtimeState, useGameStore } from '../state/gameStore';
import {
  applyBoneOverlay,
  bindBoneOverlaySlot,
  classIdToModelId,
  createBoneOverlaySlot,
  getCharacterAction,
  getCharacterBone,
  loadCharacterModel,
  preloadAllCharacterModels,
  restoreBoneOverlay,
  type BoneOverlaySlot,
  type LoadedCharacterInstance,
} from './characterLoader';

function nowSec(): number {
  return typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function shortestAngleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

const SHARD_ANGLES = [0, 0.785, 1.571, 2.356, 3.142, 3.927, 4.712, 5.498];
const SPARK_ANGLES = [0, 1.047, 2.094, 3.142, 4.189, 5.236];
const MUD_SPLASH_POOL_SIZE = 10;

// Module-level pre-allocated scratch vectors for zero-GC WeaponSocket world tracking & runic glow
const _weaponBaseWorldScratch = new THREE.Vector3();
const _weaponTipWorldScratch = new THREE.Vector3();
const _weaponVertScratch = new THREE.Vector3();
const _runeBaseLocalScratch = new THREE.Vector3();
const _runeTipLocalScratch = new THREE.Vector3();
const _runeMidLocalScratch = new THREE.Vector3();
const _runeDirLocalScratch = new THREE.Vector3();
const _runeUpAxis = new THREE.Vector3(0, 1, 0);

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

interface CachedHeroBones {
  hips: THREE.Object3D | null;
  spine1: BoneOverlaySlot;
  chest: BoneOverlaySlot;
  neck: BoneOverlaySlot;
  head: BoneOverlaySlot;
  cloakTop: BoneOverlaySlot;
  cloakMid: BoneOverlaySlot;
  cloakHem: BoneOverlaySlot;
  lanternSocket: BoneOverlaySlot;
  /** Strictly read-only reference to WeaponSocket for weapon trail world anchors */
  weaponSocket: THREE.Object3D | null;
  weaponBaseLocal: THREE.Vector3;
  weaponTipLocal: THREE.Vector3;
  hasEmbeddedLanternMesh: boolean;
}

export function PlayerRig() {
  const mode = useGameStore((s) => s.mode);
  const classId = useGameStore((s) => s.classId);
  const lanternOn = useGameStore((s) => s.lanternOn);
  const weaponUpgradeTier = useGameStore((s) => s.weaponUpgradeTier);

  const cls = CHARACTER_CLASSES[classId];
  const visible = mode !== 'BOAT';
  const isOmbrier = classId === 'ombrier-yeun';
  const lanternHex = isOmbrier ? '#4ff0b0' : '#f0a642';

  const [heroModel, setHeroModel] = useState<LoadedCharacterInstance | null>(null);
  const [showFallbackLanternCage, setShowFallbackLanternCage] = useState(true);

  const wrapperRef = useRef<THREE.Group>(null);
  const lanternPivotRef = useRef<THREE.Group>(null);
  const lanternLightRef = useRef<THREE.PointLight>(null);

  // V15 WeaponSocket-anchored evolving runic glow refs (strictly read-only socket sync)
  const weaponRuneGroupRef = useRef<THREE.Group>(null);
  const weaponRuneSheathRef = useRef<THREE.Mesh>(null);
  const weaponRuneBand1Ref = useRef<THREE.Mesh>(null);
  const weaponRuneBand2Ref = useRef<THREE.Mesh>(null);
  const weaponRuneBand3Ref = useRef<THREE.Mesh>(null);
  const weaponRuneTipRef = useRef<THREE.Mesh>(null);

  const bonesRef = useRef<CachedHeroBones>({
    hips: null,
    spine1: createBoneOverlaySlot(),
    chest: createBoneOverlaySlot(),
    neck: createBoneOverlaySlot(),
    head: createBoneOverlaySlot(),
    cloakTop: createBoneOverlaySlot(),
    cloakMid: createBoneOverlaySlot(),
    cloakHem: createBoneOverlaySlot(),
    lanternSocket: createBoneOverlaySlot(),
    weaponSocket: null,
    weaponBaseLocal: new THREE.Vector3(0, 0.14, 0),
    weaponTipLocal: new THREE.Vector3(0, 1.05, 0),
    hasEmbeddedLanternMesh: false,
  });

  const activeClipRef = useRef<string>('');
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const walkActionRef = useRef<THREE.AnimationAction | null>(null);
  const runActionRef = useRef<THREE.AnimationAction | null>(null);
  const walkDurRef = useRef<number>(1.0);
  const runDurRef = useRef<number>(0.667);
  const lastOneShotKeyRef = useRef<string>('');

  // Pre-allocated scratch objects for zero-GC bone overlays & LanternSocket sync
  const socketLocalScratchRef = useRef(new THREE.Vector3());
  const overlayEulerRef = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));
  const overlayQuatRef = useRef(new THREE.Quaternion());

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

  const menhirFacingYaw = useMemo(
    () =>
      Math.atan2(
        WORLD_LANDMARKS.coveBeachSpawn.x - WORLD_LANDMARKS.menhir.x,
        WORLD_LANDMARKS.coveBeachSpawn.z - WORLD_LANDMARKS.menhir.z
      ),
    []
  );

  const animStateRef = useRef({
    walkPhase: 0,
    prevWalkSin: 0,
    footstepCooldown: 0,
    mudCursor: 0,
    lookAtYaw: 0,
    lookAtPitch: 0,
    isMovingHyst: false,
    sprintingHyst: false,
    inLocomotionBlend: false,
    runBlend: 0,
    locoWeight: 0,
    bankRoll: 0,
    bankPitch: 0,
    simTime: 0,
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
    dodgeSide: 1,
    initDone: false,
  });

  // Preload active hero + hamlet/cove boot assets once on initial mount
  useEffect(() => {
    preloadAllCharacterModels(useGameStore.getState().classId);
  }, []);

  // Load current class Blender 4.0 SkinnedMesh .glb cleanly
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

        const lanternSock = inst.sockets.lantern;
        let hasEmbeddedLantern = false;
        if (lanternSock) {
          lanternSock.traverse((child) => {
            if (child !== lanternSock && (child as THREE.Mesh).isMesh) {
              hasEmbeddedLantern = true;
            }
          });
        }
        // Also check if a lantern mesh exists anywhere in the hierarchy
        if (!hasEmbeddedLantern) {
          inst.root.traverse((child) => {
            if (
              (child as THREE.Mesh).isMesh &&
              child.name.toLowerCase().includes('lantern')
            ) {
              hasEmbeddedLantern = true;
            }
          });
        }

        const bSlots = bonesRef.current;
        bSlots.hips = getCharacterBone(inst, 'Hips', 'Pelvis');
        bindBoneOverlaySlot(bSlots.spine1, getCharacterBone(inst, 'Spine1'));
        bindBoneOverlaySlot(bSlots.chest, getCharacterBone(inst, 'Chest'));
        bindBoneOverlaySlot(bSlots.neck, getCharacterBone(inst, 'Neck'));
        bindBoneOverlaySlot(bSlots.head, getCharacterBone(inst, 'Head'));
        // Safe even if Garde-Menhir omits a back cloak mesh or has unweighted CloakTop/Mid/Hem bones
        bindBoneOverlaySlot(bSlots.cloakTop, getCharacterBone(inst, 'CloakTop'));
        bindBoneOverlaySlot(bSlots.cloakMid, getCharacterBone(inst, 'CloakMid'));
        bindBoneOverlaySlot(bSlots.cloakHem, getCharacterBone(inst, 'CloakHem'));
        bindBoneOverlaySlot(bSlots.lanternSocket, lanternSock);
        bSlots.hasEmbeddedLanternMesh = hasEmbeddedLantern;
        setShowFallbackLanternCage(!hasEmbeddedLantern);

        // Bind read-only WeaponSocket & calibrate exact blade base/tip once on load
        const weaponSock =
          inst.sockets.weapon ??
          getCharacterBone(inst, 'WeaponSocket', 'Weapon_Socket', 'Hand_R', 'RightHand');
        bSlots.weaponSocket = weaponSock;
        bSlots.weaponBaseLocal.set(0, 0.14, 0);
        bSlots.weaponTipLocal.set(0, 1.05, 0);

        if (weaponSock) {
          inst.root.updateMatrixWorld(true);
          let maxDistSq = 0;
          let foundFar = false;
          const scanRoot = inst.handWeaponObj ?? weaponSock;
          scanRoot.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh || !mesh.geometry) return;
            const posAttr = mesh.geometry.getAttribute('position');
            if (!posAttr) return;
            const stride = Math.max(1, Math.floor(posAttr.count / 120));
            for (let vi = 0; vi < posAttr.count; vi += stride) {
              _weaponVertScratch.fromBufferAttribute(posAttr, vi);
              _weaponVertScratch.applyMatrix4(mesh.matrixWorld);
              weaponSock.worldToLocal(_weaponVertScratch);
              const d2 = _weaponVertScratch.lengthSq();
              if (d2 > maxDistSq && d2 < 6.25) {
                maxDistSq = d2;
                bSlots.weaponTipLocal.copy(_weaponVertScratch);
                foundFar = true;
              }
            }
          });
          if (foundFar && maxDistSq > 0.09) {
            const len = Math.sqrt(maxDistSq);
            const clampedLen = THREE.MathUtils.clamp(len, 0.72, 1.48);
            bSlots.weaponTipLocal.multiplyScalar(clampedLen / len);
            bSlots.weaponBaseLocal.copy(bSlots.weaponTipLocal).multiplyScalar(0.26);
          }
        }

        const walkAction = getCharacterAction(inst, 'Walk');
        const runAction = getCharacterAction(inst, 'Run');
        walkActionRef.current = walkAction;
        runActionRef.current = runAction;
        walkDurRef.current = walkAction ? Math.max(0.05, walkAction.getClip().duration) : 1.0;
        runDurRef.current = runAction ? Math.max(0.05, runAction.getClip().duration) : 0.667;

        const a = animStateRef.current;
        a.isMovingHyst = false;
        a.sprintingHyst = false;
        a.inLocomotionBlend = false;
        a.runBlend = 0;
        a.locoWeight = 0;
        a.bankRoll = 0;
        a.bankPitch = 0;

        const idleAction =
          getCharacterAction(inst, 'Idle', 'BattleIdle') ??
          Object.values(inst.actions)[0] ??
          null;
        if (idleAction) {
          idleAction.reset().play();
          activeActionRef.current = idleAction;
          activeClipRef.current = 'Idle';
        } else {
          activeActionRef.current = null;
          activeClipRef.current = '';
        }
        lastOneShotKeyRef.current = '';
        setHeroModel(inst);
      })
      .catch((err) => {
        console.warn(`[PlayerRig] Failed to load ${modelId}.glb:`, err);
      });

    return () => {
      cancelled = true;
      activeActionRef.current = null;
      activeClipRef.current = '';
      walkActionRef.current = null;
      runActionRef.current = null;
      walkDurRef.current = 1.0;
      runDurRef.current = 0.667;
      lastOneShotKeyRef.current = '';
      const bSlots = bonesRef.current;
      bSlots.hips = null;
      bSlots.weaponSocket = null;
      bindBoneOverlaySlot(bSlots.spine1, null);
      bindBoneOverlaySlot(bSlots.chest, null);
      bindBoneOverlaySlot(bSlots.neck, null);
      bindBoneOverlaySlot(bSlots.head, null);
      bindBoneOverlaySlot(bSlots.cloakTop, null);
      bindBoneOverlaySlot(bSlots.cloakMid, null);
      bindBoneOverlaySlot(bSlots.cloakHem, null);
      bindBoneOverlaySlot(bSlots.lanternSocket, null);
      if (loaded) {
        loaded.dispose();
      }
    };
  }, [classId]);

  const vfxMats = useMemo(() => {
    const magicHex =
      classId === 'ombrier-yeun'
        ? '#5ef7be'
        : classId === 'barde-tisseur'
        ? '#a6ebd2'
        : '#5ccbc2';
    const lanternCageIron = new THREE.MeshStandardMaterial({
      color: '#23292e',
      metalness: 0.78,
      roughness: 0.44,
    });
    const lanternBrass = new THREE.MeshStandardMaterial({
      color: '#9c7c3e',
      metalness: 0.72,
      roughness: 0.38,
    });
    const lanternFlame = new THREE.MeshBasicMaterial({ color: lanternHex });
    const lanternOff = new THREE.MeshBasicMaterial({ color: '#383028' });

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
    const mudMat = new THREE.MeshBasicMaterial({
      color: '#2c261f',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });

    return {
      lanternCageIron,
      lanternBrass,
      lanternFlame,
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
      shardMat,
      mudMat,
    };
  }, [classId, lanternHex]);

  useEffect(() => {
    return () => {
      vfxMats.lanternCageIron.dispose();
      vfxMats.lanternBrass.dispose();
      vfxMats.lanternFlame.dispose();
      vfxMats.lanternOff.dispose();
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
      vfxMats.mudMat.dispose();
    };
  }, [vfxMats]);

  // V15 Evolving Runic Weapon Glow assets (anchored read-only to WeaponSocket, zero spheres, full disposal)
  const weaponRuneAssets = useMemo(() => {
    const forgeCfg = CLASS_WEAPON_FORGE_CONFIG[classId];
    const primaryCol = new THREE.Color(forgeCfg.runicGlowColor);
    const secondaryCol = new THREE.Color(forgeCfg.runicSecondaryColor);

    // 4-sided tapered open diamond blade energy sheath aligned along +Y
    const sheathGeo = new THREE.CylinderGeometry(0.022, 0.062, 1.0, 4, 1, true);
    // Sharp hexagonal runic band collar (NO spheres)
    const bandGeo = new THREE.TorusGeometry(0.072, 0.011, 4, 6);
    bandGeo.rotateX(Math.PI * 0.5);
    // Faceted elongated diamond tip sigil for Tier 3 Forge d'Ys mastery
    const tipGeo = new THREE.OctahedronGeometry(0.052, 0);
    tipGeo.scale(0.68, 1.9, 0.68);

    const sheathMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPrimaryColor: { value: primaryCol },
        uSecondaryColor: { value: secondaryCol },
        uIntensity: { value: 0 },
        uPulseSpeed: { value: 1.4 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vViewRim;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vec3 vNorm = normalize(normalMatrix * normal);
          vec3 vDir = normalize(-mvPos.xyz);
          vViewRim = 1.0 - abs(dot(vNorm, vDir));
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uPrimaryColor;
        uniform vec3 uSecondaryColor;
        uniform float uIntensity;
        uniform float uPulseSpeed;
        varying vec2 vUv;
        varying float vViewRim;
        void main() {
          // Strictly ascending smoothstep edges everywhere
          float lenFade = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));
          float flow = sin(vUv.y * 22.0 - uTime * uPulseSpeed * 3.2) * 0.5 + 0.5;
          float ogham = abs(fract(vUv.x * 4.0 + vUv.y * 1.5) - 0.5) * 2.0;
          float veinMask = smoothstep(0.42, 0.88, flow * (0.62 + 0.38 * ogham));
          float rimMask = smoothstep(0.12, 0.72, vViewRim);
          float pulse = 0.82 + 0.18 * sin(uTime * uPulseSpeed * 2.1);
          float energy = (rimMask * 0.48 + veinMask * 0.78) * lenFade * pulse;
          vec3 col = mix(uPrimaryColor, uSecondaryColor, smoothstep(0.35, 0.92, veinMask));
          float alpha = clamp(energy * uIntensity * 0.56, 0.0, 0.92);
          if (alpha < 0.015) discard;
          gl_FragColor = vec4(col * (1.0 + uIntensity * 0.35), alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: true,
    });

    const bandMat = new THREE.MeshBasicMaterial({
      color: forgeCfg.runicGlowColor,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const tipMat = new THREE.MeshBasicMaterial({
      color: forgeCfg.runicSecondaryColor,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    return { sheathGeo, bandGeo, tipGeo, sheathMat, bandMat, tipMat };
  }, [classId]);

  useEffect(() => {
    return () => {
      weaponRuneAssets.sheathGeo.dispose();
      weaponRuneAssets.bandGeo.dispose();
      weaponRuneAssets.tipGeo.dispose();
      weaponRuneAssets.sheathMat.dispose();
      weaponRuneAssets.bandMat.dispose();
      weaponRuneAssets.tipMat.dispose();
    };
  }, [weaponRuneAssets]);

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

    // Strictly obey FF7 slow-motion timeScale & V14 hitStopTimer!
    const cinScale =
      isBattle && cin
        ? cin.hitStopTimer > 0 || runtimeState.hitStopTimer > 0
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

    // 2. Toggle Passeur d'Écume BackWeaponMesh vs hand saber cleanly between FOOT and BATTLE/CLASS_SELECT
    if (heroModel) {
      const weaponDrawn =
        classId !== 'passeur-ecume' ||
        isBattle ||
        isShowcase ||
        p.action === 'light_attack' ||
        p.action === 'heavy_attack' ||
        p.action === 'guard' ||
        p.action === 'parry_success';
      if (heroModel.handWeaponObj) {
        heroModel.handWeaponObj.visible = weaponDrawn;
      }
      if (heroModel.backWeaponMesh) {
        heroModel.backWeaponMesh.visible = !weaponDrawn;
      }
    }

    // 3. Determine Root Transform + Target Skeletal Animation Clip + Playback Speed + VFX
    let rootX = p.x;
    let rootY = p.y;
    let rootZ = p.z;
    let rootYaw = p.yaw;

    let desiredClip = 'Idle';
    let desiredLoop = true;
    let desiredTimeScale = 1.0;
    let crossFadeDur = 0.18;
    let oneShotKey = '';

    let useLocomotionBlend = false;
    let locoSpeed = 0;
    let baseWalkForBlend = Math.max(1.5, cls.stats.moveSpeed);
    let baseSprintForBlend = Math.max(baseWalkForBlend + 1.5, cls.stats.sprintSpeed);
    let runBlendForMixer = 0;
    let sprintingFlag = false;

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

    if (isShowcase) {
      // Live 3D Class Showcase on Hameau de Ker-Ys green (heroic 3/4 facing toward NNE showcase camera!)
      rootX = WORLD_LANDMARKS.playerSpawn.x;
      rootZ = WORLD_LANDMARKS.playerSpawn.z;
      rootY = getWalkableHeight(rootX, rootZ).height;
      rootYaw = -0.18;
      desiredClip = 'Idle';
      extraWindBack = 0.38;
    } else if (isRitual) {
      // Menhir Palm-on-Stone Ritual Channeling
      rootX = WORLD_LANDMARKS.menhir.x + Math.sin(menhirFacingYaw) * 1.45;
      rootZ = WORLD_LANDMARKS.menhir.z + Math.cos(menhirFacingYaw) * 1.45;
      rootY = getWalkableHeight(rootX, rootZ).height;
      rootYaw = menhirFacingYaw;
      desiredClip = 'Ritual';
      const pulse = Math.sin(t * 3.4) * 0.5 + 0.5;
      castCircleOpacity = 0.56 + pulse * 0.3;
      castCircleScale = 1.05 + pulse * 0.08;
      extraWindBack = 0.48 + pulse * 0.24;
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
      desiredClip = 'BattleIdle';
      extraWindBack = 0.28;

      const cinActive =
        cin &&
        cin.kind !== 'none' &&
        cin.kind !== 'enemy_lunge' &&
        cin.subPhase !== 'none';

      if (cinActive) {
        const sub = cin.subPhase;
        const pp = clamp01(cin.phaseProgress);

        rootX = homeX + fwdX * cin.heroOffsetFwd + rightX * cin.heroOffsetSide;
        rootZ = homeZ + fwdZ * cin.heroOffsetFwd + rightZ * cin.heroOffsetSide;
        rootY = getWalkableHeight(rootX, rootZ).height + cin.heroJumpY;

        const latAim = cin.heroOffsetFwd > 0.4 ? -Math.atan2(cin.heroOffsetSide * 0.35, 4.8) : 0;
        rootYaw = stageYaw + latAim;
        crossFadeDur = 0.12;

        if (cin.kind === 'basic_attack') {
          if (sub === 'return') {
            desiredClip = 'BattleIdle';
          } else if (sub === 'approach') {
            desiredClip = 'Run';
            desiredTimeScale = 1.25;
            extraWindBack = 0.92;
          } else {
            desiredClip = 'Attack';
            desiredLoop = false;
            oneShotKey = `atk_${cin.targetIndex}_${cin.isCrit ? 1 : 0}`;
            if (sub === 'impact_slowmo') {
              const peak = Math.sin(clamp01(pp * 1.15) * Math.PI);
              slashOpacity = Math.max(0.25, peak * 0.9);
              slashScale = cin.isCrit ? 1.55 : 1.32;
              slashRotZ = -0.28;
              extraWindBack = 0.94;
              extraWindSide = -0.68 * peak;
            }
          }
        } else if (cin.kind === 'skill') {
          const isMeleeLeap = cin.skillId === 'brise-menhir' || cin.skillId === 'estoc-ecume';
          if (sub === 'return') {
            desiredClip = 'BattleIdle';
          } else if (isMeleeLeap && sub === 'approach') {
            desiredClip = cin.skillId === 'brise-menhir' ? 'Attack' : 'Run';
            desiredLoop = cin.skillId !== 'brise-menhir';
            oneShotKey = `skill_app_${cin.skillId}_${cin.targetIndex}`;
            extraWindBack = 1.15;
            if (cin.skillId === 'estoc-ecume') mistOpacity = 0.56;
          } else {
            desiredClip = isMeleeLeap ? 'Attack' : 'SkillCast';
            desiredLoop = false;
            oneShotKey = `skill_${cin.skillId}_${cin.targetIndex}`;
            if (sub === 'windup' || sub === 'impact_slowmo') {
              castCircleOpacity = isMeleeLeap ? 0.55 : 0.9;
              castCircleScale = 0.9 + pp * 0.55;
            }
            if (isMeleeLeap && sub === 'impact_slowmo') {
              slashOpacity = Math.sin(clamp01(pp * 1.2) * Math.PI) * 0.9;
              slashScale = 1.62;
              slashRotZ = cin.skillId === 'brise-menhir' ? 1.1 : 0.4;
              if (cin.skillId === 'estoc-ecume') {
                counterSlashOpacity = 0.65;
                counterSlashScale = 1.45;
              }
            }
            extraWindBack = 0.95;
          }
        } else if (cin.kind === 'lantern_heal') {
          desiredClip = sub === 'return' ? 'BattleIdle' : 'SkillCast';
          desiredLoop = false;
          oneShotKey = 'lantern_heal';
          if (sub !== 'return') {
            castCircleOpacity = 0.8;
            castCircleScale = 0.9 + pp * 0.4;
          }
        } else if (cin.kind === 'parry_counter') {
          if (sub === 'windup') {
            desiredClip = 'Parry';
            desiredLoop = false;
            oneShotKey = 'counter_parry';
            parryOpacity = Math.max(0.25, 1 - pp * 0.8);
            parryBurstProgress = pp;
            extraWindBack = 0.78;
          } else if (sub === 'return') {
            desiredClip = 'BattleIdle';
          } else {
            desiredClip = 'Attack';
            desiredLoop = false;
            oneShotKey = 'counter_slash';
            if (sub === 'impact_slowmo') {
              const peak = Math.sin(clamp01(pp * 1.15) * Math.PI);
              slashOpacity = Math.max(0.3, peak * 0.95);
              slashScale = 1.68;
              slashRotZ = 0.78;
              slashRotX = Math.PI * 0.36;
              counterSlashOpacity = Math.max(0.35, peak * 0.96);
              counterSlashScale = 1.82;
            }
            extraWindBack = 1.12;
          }
        }
      } else if (hAnim === 'parry') {
        desiredClip = 'Parry';
        desiredLoop = false;
        crossFadeDur = 0.08;
        oneShotKey = `parry_${Math.floor(b.heroAnimTimer * 10)}`;
        parryOpacity = Math.max(0, 1 - prog * 0.95);
        parryBurstProgress = prog;
        extraWindBack = 0.65;
      } else if (hAnim === 'dodge') {
        desiredClip = 'Dodge';
        desiredLoop = false;
        crossFadeDur = 0.08;
        oneShotKey = `dodge_${anim.dodgeSide}`;
        const arc = Math.sin(prog * Math.PI);
        const shift = anim.dodgeSide * 1.35 * arc;
        rootX = homeX + rightX * shift;
        rootZ = homeZ + rightZ * shift;
        rootY = getWalkableHeight(rootX, rootZ).height;
        mistOpacity = arc * (isOmbrier ? 0.68 : 0.42);
        mistOffsetX = -anim.dodgeSide * 0.62;
        mistOffsetZ = 0.25;
        extraWindBack = 0.72 * arc;
        extraWindSide = -anim.dodgeSide * 0.72 * arc;
      } else if (hAnim === 'hurt') {
        desiredClip = 'Hurt';
        desiredLoop = false;
        crossFadeDur = 0.08;
        oneShotKey = `hurt_${Math.floor(anim.battleAnimDur * 100)}`;
        isHurtFlash = true;
        extraWindBack = 0.45;
      }
    } else {
      // =======================================================================
      // FOOT EXPLORATION / DIALOGUE
      // =======================================================================
      const speed = isDialogue ? 0 : p.speed;
      // Hysteresis prevents Idle <-> Locomotion flicker near stop threshold
      if (!anim.isMovingHyst && speed > 0.24) {
        anim.isMovingHyst = true;
      } else if (anim.isMovingHyst && speed < 0.14) {
        anim.isMovingHyst = false;
      }
      const moving = anim.isMovingHyst;
      const baseWalk = baseWalkForBlend;
      const baseSprint = baseSprintForBlend;
      const walkCeiling = baseWalk * 1.04;
      const runFloor = baseSprint * 0.94;
      const rawRunT = clamp01((speed - walkCeiling) / Math.max(0.5, runFloor - walkCeiling));
      const runBlendTarget = rawRunT * rawRunT * (3 - 2 * rawRunT);
      const blendDamp = 1 - Math.exp(-8.5 * dt);
      anim.runBlend += ((moving ? runBlendTarget : 0) - anim.runBlend) * blendDamp;
      const runBlend = clamp01(anim.runBlend);

      if (!anim.sprintingHyst && runBlend > 0.55) {
        anim.sprintingHyst = true;
      } else if (anim.sprintingHyst && runBlend < 0.4) {
        anim.sprintingHyst = false;
      }
      const sprinting = anim.sprintingHyst;
      sprintingFlag = sprinting;
      runBlendForMixer = runBlend;
      locoSpeed = speed;

      if (isDialogue) {
        const npcTarget =
          store.activeNpc === 'katell'
            ? WORLD_LANDMARKS.katellPos
            : store.activeNpc === 'ronan'
              ? BRASPARTS_HERMIT_WORLD
              : WORLD_LANDMARKS.yannPos;
        const dxN = npcTarget.x - rootX;
        const dzN = npcTarget.z - rootZ;
        rootYaw = Math.atan2(-dxN, -dzN);
      }

      if (p.action === 'dodge') {
        desiredClip = 'Dodge';
        desiredLoop = false;
        crossFadeDur = 0.08;
        const prog = clamp01(1 - p.actionTimer / 0.44);
        const arc = Math.sin(prog * Math.PI);
        mistOpacity = arc * (isOmbrier ? 0.62 : 0.36);
        extraWindBack = 0.85 * arc;
      } else if (p.action === 'spell') {
        desiredClip = 'SkillCast';
        desiredLoop = false;
        crossFadeDur = 0.1;
        const prog = clamp01(1 - p.actionTimer / 0.55);
        castCircleOpacity = Math.sin(prog * Math.PI) * 0.82;
        castCircleScale = 0.7 + prog * 0.85;
        extraWindBack = 0.55;
      } else if (p.action === 'guard' || p.action === 'parry_success') {
        desiredClip = 'Parry';
        const inParryWindow = nowSec() - p.guardStartTime <= cls.stats.parryWindowSec;
        parryOpacity = inParryWindow ? 0.65 : 0.2;
        parryBurstProgress = 0.25;
      } else if (p.action === 'light_attack' || p.action === 'heavy_attack') {
        desiredClip = 'Attack';
        desiredLoop = false;
        crossFadeDur = 0.08;
      } else if (moving) {
        useLocomotionBlend = true;
        desiredClip = 'WalkRunBlend';
        desiredTimeScale = sprinting
          ? THREE.MathUtils.clamp(speed / baseSprint, 0.78, 1.25)
          : THREE.MathUtils.clamp(speed / baseWalk, 0.72, 1.32);
        extraWindBack = Math.min(0.82, speed * 0.075);

        // Stride-phase footsteps + sprint mud heel droplets smoothly interpolated by runBlend
        const walkPhaseRate = 7.6 * Math.min(1.25, speed / baseWalk);
        const phaseRate = THREE.MathUtils.lerp(walkPhaseRate, 11.2, runBlend);
        anim.walkPhase += dt * phaseRate;
        const s = Math.sin(anim.walkPhase);
        const crossedZero =
          (anim.prevWalkSin <= 0 && s > 0) || (anim.prevWalkSin >= 0 && s < 0);
        anim.prevWalkSin = s;

        if (crossedZero && anim.footstepCooldown <= 0) {
          anim.footstepCooldown = THREE.MathUtils.lerp(0.34, 0.22, runBlend);
          const walkInfo = getWalkableHeight(rootX, rootZ);
          let surface: 'mud' | 'stone' | 'wood' = 'mud';
          if (walkInfo.onPier) {
            surface = 'wood';
          } else if (walkInfo.onBridge || (rootZ > 90 && Math.abs(rootX) < 9)) {
            surface = 'stone';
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

          if (sprinting && surface !== 'wood') {
            const fwdX = -Math.sin(rootYaw);
            const fwdZ = -Math.cos(rootYaw);
            const rgtX = Math.cos(rootYaw);
            const rgtZ = -Math.sin(rootYaw);
            const footSide = s > 0 ? -1 : 1;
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
      } else {
        desiredClip = 'Idle';
      }
    }

    // 4. Apply world root transform & compute inertia for cloak/lantern physics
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

    anim.prevX = rootX;
    anim.prevZ = rootZ;
    anim.prevVx = vx;
    anim.prevVz = vz;
    anim.prevYaw = rootYaw;

    // 5. Compute lantern pendulum physics BEFORE applying bone overlays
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

    // 6. Drive THREE.AnimationMixer clip crossfading & strictly non-accumulating bone overlays!
    if (heroModel) {
      const bones = bonesRef.current;

      // STEP A (BEFORE mixer.update): undo previous frame's overlays so unkeyed/idle bones NEVER accumulate!
      restoreBoneOverlay(bones.spine1);
      restoreBoneOverlay(bones.chest);
      restoreBoneOverlay(bones.neck);
      restoreBoneOverlay(bones.head);
      restoreBoneOverlay(bones.cloakTop);
      restoreBoneOverlay(bones.cloakMid);
      restoreBoneOverlay(bones.cloakHem);
      restoreBoneOverlay(bones.lanternSocket);

      const walkAct = walkActionRef.current;
      const runAct = runActionRef.current;
      const canLocoBlend = useLocomotionBlend && walkAct !== null && runAct !== null;

      if (canLocoBlend) {
        if (!anim.inLocomotionBlend) {
          const prev = activeActionRef.current;
          if (prev && prev !== walkAct && prev !== runAct) {
            prev.fadeOut(0.18);
          }
          walkAct.stopFading();
          runAct.stopFading();
          walkAct.setLoop(THREE.LoopRepeat, Infinity);
          runAct.setLoop(THREE.LoopRepeat, Infinity);
          walkAct.clampWhenFinished = false;
          runAct.clampWhenFinished = false;
          // Phase-align Walk & Run on fresh entry from Idle/combat
          walkAct.reset();
          runAct.reset();
          walkAct.enabled = true;
          runAct.enabled = true;
          walkAct.play();
          runAct.play();
          anim.locoWeight = 0;
          anim.inLocomotionBlend = true;
          activeClipRef.current = 'WalkRunBlend';
          activeActionRef.current = null;
        }

        // Smooth ramp-in prevents a snap when leaving Idle or a combat one-shot
        anim.locoWeight = Math.min(1, anim.locoWeight + dt / 0.16);
        const lw = anim.locoWeight;
        const wDur = walkDurRef.current;
        const rDur = runDurRef.current;
        const wScale = THREE.MathUtils.clamp(locoSpeed / baseWalkForBlend, 0.72, 1.32);
        const rScale = THREE.MathUtils.clamp(locoSpeed / baseSprintForBlend, 0.78, 1.25);

        // Lock stride cycle phase between Walk (1.0s) and Run (0.667s) during weighted crossfade
        walkAct.setEffectiveTimeScale(
          THREE.MathUtils.lerp(wScale, rScale * (wDur / rDur), runBlendForMixer)
        );
        runAct.setEffectiveTimeScale(
          THREE.MathUtils.lerp(wScale * (rDur / wDur), rScale, runBlendForMixer)
        );
        walkAct.setEffectiveWeight(lw * (1 - runBlendForMixer));
        runAct.setEffectiveWeight(lw * runBlendForMixer);
      } else {
        const exitingLoco = anim.inLocomotionBlend;
        const targetClip = useLocomotionBlend
          ? sprintingFlag
            ? 'Run'
            : 'Walk'
          : desiredClip;
        const needsSwitch =
          exitingLoco ||
          targetClip !== activeClipRef.current ||
          (!desiredLoop && oneShotKey !== '' && oneShotKey !== lastOneShotKeyRef.current);

        if (needsSwitch) {
          const nextAction =
            getCharacterAction(heroModel, targetClip, isBattle ? 'BattleIdle' : 'Idle', 'Idle') ??
            activeActionRef.current;

          if (nextAction) {
            if (exitingLoco) {
              if (walkAct && walkAct !== nextAction) {
                walkAct.fadeOut(crossFadeDur);
              }
              if (runAct && runAct !== nextAction) {
                runAct.fadeOut(crossFadeDur);
              }
              anim.inLocomotionBlend = false;
              anim.locoWeight = 0;

              nextAction.stopFading();
              nextAction.setLoop(
                desiredLoop ? THREE.LoopRepeat : THREE.LoopOnce,
                desiredLoop ? Infinity : 1
              );
              nextAction.clampWhenFinished = !desiredLoop;
              if (nextAction !== walkAct && nextAction !== runAct) {
                nextAction.reset();
                nextAction.setEffectiveWeight(1);
                nextAction.fadeIn(crossFadeDur);
              } else {
                // Already playing in locomotion blend; bring cleanly to full weight without dipping through 0
                nextAction.setEffectiveWeight(1);
              }
              nextAction.setEffectiveTimeScale(desiredTimeScale);
              nextAction.play();
            } else {
              nextAction.stopFading();
              nextAction.setLoop(
                desiredLoop ? THREE.LoopRepeat : THREE.LoopOnce,
                desiredLoop ? Infinity : 1
              );
              nextAction.clampWhenFinished = !desiredLoop;
              nextAction.reset();
              nextAction.setEffectiveWeight(1);
              nextAction.setEffectiveTimeScale(desiredTimeScale);
              nextAction.play();

              if (activeActionRef.current && activeActionRef.current !== nextAction) {
                activeActionRef.current.crossFadeTo(nextAction, crossFadeDur, true);
              }
            }
            activeActionRef.current = nextAction;
            activeClipRef.current = targetClip;
            if (!desiredLoop) {
              lastOneShotKeyRef.current = oneShotKey;
            }
          }
        } else if (activeActionRef.current) {
          activeActionRef.current.setEffectiveTimeScale(desiredTimeScale);
        }
      }

      // STEP B: Run mixer.update(effDt) on clean base pose
      heroModel.mixer.update(effDt);

      // STEP C (AFTER mixer.update): Compute strictly clamped overlays & multiply onto clean post-mixer pose!
      const oEuler = overlayEulerRef.current;
      const oQuat = overlayQuatRef.current;

      // Subtle velocity turn-banking lean on Spine1 & Chest (clamped ±0.10 rad roll, -0.09..+0.04 rad pitch)
      const turnBankActive =
        !isShowcase && !isRitual && !isDialogue && (!isBattle || desiredClip === 'Run');
      const speedNorm = clamp01((isBattle ? Math.hypot(vx, vz) : p.speed) / baseSprintForBlend);
      // Right-handed +Y up / -Z forward: +rz tilts torso left (into left yawRate > 0), -rx pitches forward
      const targetBankRoll = turnBankActive
        ? THREE.MathUtils.clamp(yawRate * speedNorm * 0.022, -0.1, 0.1)
        : 0;
      const targetBankPitch = turnBankActive
        ? THREE.MathUtils.clamp(-speedNorm * 0.042 - localFwdAcc * 0.0035, -0.09, 0.04)
        : 0;
      const bankDamp = 1 - Math.exp(-8.8 * dt);
      anim.bankRoll += (targetBankRoll - anim.bankRoll) * bankDamp;
      anim.bankPitch += (targetBankPitch - anim.bankPitch) * bankDamp;

      const spine1Pitch = THREE.MathUtils.clamp(anim.bankPitch * 0.55, -0.055, 0.03);
      const spine1Roll = THREE.MathUtils.clamp(anim.bankRoll * 0.55, -0.06, 0.06);
      const chestPitch = THREE.MathUtils.clamp(anim.bankPitch * 0.45, -0.045, 0.025);
      const chestRoll = THREE.MathUtils.clamp(anim.bankRoll * 0.45, -0.05, 0.05);
      applyBoneOverlay(bones.spine1, spine1Pitch, 0, spine1Roll, oEuler, oQuat);
      applyBoneOverlay(bones.chest, chestPitch, 0, chestRoll, oEuler, oQuat);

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
        considerTarget(
          WORLD_LANDMARKS.katellPos.x,
          WORLD_LANDMARKS.katellPos.y + 1.55,
          WORLD_LANDMARKS.katellPos.z
        );
        considerTarget(
          WORLD_LANDMARKS.hamletSignpost.x,
          WORLD_LANDMARKS.hamletSignpost.y + 1.75,
          WORLD_LANDMARKS.hamletSignpost.z
        );
        considerTarget(
          WORLD_LANDMARKS.barrowTumulus.x + 5.2,
          WORLD_LANDMARKS.barrowTumulus.y + 1.8,
          WORLD_LANDMARKS.barrowTumulus.z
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
          if (Math.abs(relYaw) < 2.18) {
            wantLookYaw = THREE.MathUtils.clamp(relYaw, -0.54, 0.54);
            wantLookPitch = THREE.MathUtils.clamp(Math.atan2(dy, horizDist), -0.18, 0.2);
          }
        }
      }

      const lookDamp = 1 - Math.exp(-5.2 * dt);
      anim.lookAtYaw += (wantLookYaw - anim.lookAtYaw) * lookDamp;
      anim.lookAtPitch += (wantLookPitch - anim.lookAtPitch) * lookDamp;

      const neckYaw = THREE.MathUtils.clamp(anim.lookAtYaw * 0.4, -0.22, 0.22);
      const headYaw = THREE.MathUtils.clamp(anim.lookAtYaw * 0.6, -0.32, 0.32);
      const neckPitch = THREE.MathUtils.clamp(anim.lookAtPitch * 0.35, -0.08, 0.08);
      const headPitch = THREE.MathUtils.clamp(anim.lookAtPitch * 0.65, -0.12, 0.14);

      applyBoneOverlay(bones.neck, neckPitch, neckYaw, 0, oEuler, oQuat);
      applyBoneOverlay(bones.head, headPitch, headYaw, 0, oEuler, oQuat);

      // Live Atlantic storm gale flutter on CloakTop/Mid/Hem (strictly clamped, zero accumulation!)
      const stormGust = 0.52 + Math.sin(st * 1.45) * 0.22 + Math.sin(st * 3.1) * 0.14;
      const turnWhip = THREE.MathUtils.clamp(-yawRate * 0.08, -0.35, 0.35);

      const topRx = THREE.MathUtils.clamp(0.06 * stormGust + extraWindBack * 0.14, -0.18, 0.25);
      const topRz = THREE.MathUtils.clamp(turnWhip * 0.25, -0.18, 0.18);
      applyBoneOverlay(bones.cloakTop, topRx, 0, topRz, oEuler, oQuat);

      const midRx = THREE.MathUtils.clamp(
        0.14 * stormGust + extraWindBack * 0.28 + Math.sin(st * 4.8) * 0.07,
        -0.25,
        0.45
      );
      const midRz = THREE.MathUtils.clamp(
        -0.12 * stormGust + turnWhip * 0.55 + extraWindSide * 0.28 + Math.cos(st * 3.7) * 0.06,
        -0.35,
        0.35
      );
      applyBoneOverlay(bones.cloakMid, midRx, 0, midRz, oEuler, oQuat);

      const hemRx = THREE.MathUtils.clamp(
        0.18 * stormGust + extraWindBack * 0.32 + Math.sin(st * 6.4 - 0.8) * 0.11,
        -0.3,
        0.55
      );
      const hemRz = THREE.MathUtils.clamp(
        -0.16 * stormGust + turnWhip * 0.72 + extraWindSide * 0.38 + Math.sin(st * 5.2) * 0.09,
        -0.42,
        0.42
      );
      applyBoneOverlay(bones.cloakHem, hemRx, 0, hemRz, oEuler, oQuat);

      const lantRx = THREE.MathUtils.clamp(anim.lanternPitch * 0.55, -0.45, 0.45);
      const lantRz = THREE.MathUtils.clamp(anim.lanternRoll * 0.55, -0.4, 0.4);
      applyBoneOverlay(bones.lanternSocket, lantRx, 0, lantRz, oEuler, oQuat);

      // Crimson hurt hit-flash preserving exact original emissive runes!
      const records = heroModel.hitFlashRecords;
      for (let i = 0; i < records.length; i++) {
        const rec = records[i];
        if (isHurtFlash) {
          rec.material.emissive.setHex(0x8c1e1e);
          rec.material.emissiveIntensity = 0.72;
        } else {
          rec.material.emissive.setHex(rec.baseEmissiveHex);
          rec.material.emissiveIntensity = rec.baseEmissiveIntensity;
        }
      }
    }

    // 7. Sync fallback lantern cage to LanternSocket, export read-only WeaponSocket trail anchors & update PointLight
    const lSock = bonesRef.current.lanternSocket.bone;
    const wSock = bonesRef.current.weaponSocket;
    let matrixWorldUpdated = false;
    if (lanternPivotRef.current) {
      if (lSock && heroModel && wrapperRef.current) {
        wrapperRef.current.updateMatrixWorld(true);
        matrixWorldUpdated = true;
        lSock.getWorldPosition(socketLocalScratchRef.current);
        wrapperRef.current.worldToLocal(socketLocalScratchRef.current);
        lanternPivotRef.current.position.copy(socketLocalScratchRef.current);
      } else {
        lanternPivotRef.current.position.set(0.22, 0.94, 0.05);
      }
      lanternPivotRef.current.rotation.set(
        anim.lanternPitch + Math.sin(st * 2.5) * 0.024,
        0,
        anim.lanternRoll + 0.06
      );
    }

    // Export read-only WeaponSocket base & tip world coordinates for BattleVfxStage weapon trail ribbon (zero GC)
    if (isBattle && (runtimeState.weaponTrailActive || desiredClip === 'Attack' || cin.kind === 'basic_attack' || cin.kind === 'parry_counter' || cin.kind === 'skill')) {
      if (wSock && heroModel && wrapperRef.current) {
        if (!matrixWorldUpdated) {
          wrapperRef.current.updateMatrixWorld(true);
          matrixWorldUpdated = true;
        }
        _weaponBaseWorldScratch
          .copy(bonesRef.current.weaponBaseLocal)
          .applyMatrix4(wSock.matrixWorld);
        _weaponTipWorldScratch
          .copy(bonesRef.current.weaponTipLocal)
          .applyMatrix4(wSock.matrixWorld);

        runtimeState.weaponSocketBasePos[0] = _weaponBaseWorldScratch.x;
        runtimeState.weaponSocketBasePos[1] = _weaponBaseWorldScratch.y;
        runtimeState.weaponSocketBasePos[2] = _weaponBaseWorldScratch.z;
        runtimeState.weaponSocketTipPos[0] = _weaponTipWorldScratch.x;
        runtimeState.weaponSocketTipPos[1] = _weaponTipWorldScratch.y;
        runtimeState.weaponSocketTipPos[2] = _weaponTipWorldScratch.z;
      } else {
        // Fallback hero right-hand arc anchor if GLB is still streaming
        const fx = -Math.sin(rootYaw);
        const fz = -Math.cos(rootYaw);
        const rx = Math.cos(rootYaw);
        const rz = -Math.sin(rootYaw);
        runtimeState.weaponSocketBasePos[0] = rootX + rx * 0.32 + fx * 0.28;
        runtimeState.weaponSocketBasePos[1] = rootY + 1.18;
        runtimeState.weaponSocketBasePos[2] = rootZ + rz * 0.32 + fz * 0.28;
        runtimeState.weaponSocketTipPos[0] = rootX + rx * 0.45 + fx * 1.18;
        runtimeState.weaponSocketTipPos[1] = rootY + 1.42;
        runtimeState.weaponSocketTipPos[2] = rootZ + rz * 0.45 + fz * 1.18;
      }
    }

    // V15 Read-only WeaponSocket evolving runic glow sync (+1 subtle / +2 medium / +3 Forge d'Ys vivid)
    if (weaponRuneGroupRef.current) {
      const tier = store.weaponUpgradeTier;
      const handVisible = !heroModel?.handWeaponObj || heroModel.handWeaponObj.visible;
      const showRunes = tier > 0 && visible && handVisible && Boolean(wSock && heroModel && wrapperRef.current);
      if (showRunes && wSock && wrapperRef.current) {
        if (!matrixWorldUpdated) {
          wrapperRef.current.updateMatrixWorld(true);
          matrixWorldUpdated = true;
        }
        _runeBaseLocalScratch
          .copy(bonesRef.current.weaponBaseLocal)
          .applyMatrix4(wSock.matrixWorld);
        wrapperRef.current.worldToLocal(_runeBaseLocalScratch);
        _runeTipLocalScratch
          .copy(bonesRef.current.weaponTipLocal)
          .applyMatrix4(wSock.matrixWorld);
        wrapperRef.current.worldToLocal(_runeTipLocalScratch);

        _runeDirLocalScratch.subVectors(_runeTipLocalScratch, _runeBaseLocalScratch);
        const wLen = _runeDirLocalScratch.length();

        if (wLen > 0.08) {
          weaponRuneGroupRef.current.visible = true;
          _runeMidLocalScratch
            .addVectors(_runeBaseLocalScratch, _runeTipLocalScratch)
            .multiplyScalar(0.5);
          _runeDirLocalScratch.multiplyScalar(1 / wLen);

          weaponRuneGroupRef.current.position.copy(_runeMidLocalScratch);
          weaponRuneGroupRef.current.quaternion.setFromUnitVectors(
            _runeUpAxis,
            _runeDirLocalScratch
          );

          const tierStats = getWeaponUpgradeStats(tier);
          const intensity = tierStats.runicGlowIntensity;
          const pulseSpeed = Math.max(0.8, tierStats.runicPulseSpeed);
          const pulse = 0.8 + 0.2 * Math.sin(st * pulseSpeed * 2.2);

          weaponRuneAssets.sheathMat.uniforms.uTime.value = st;
          weaponRuneAssets.sheathMat.uniforms.uIntensity.value = intensity;
          weaponRuneAssets.sheathMat.uniforms.uPulseSpeed.value = pulseSpeed;
          weaponRuneAssets.bandMat.opacity = clamp01((0.28 + tier * 0.2) * pulse);
          weaponRuneAssets.tipMat.opacity = clamp01(0.74 * pulse);

          const widthScale = tier === 1 ? 0.86 : tier === 2 ? 1.04 : 1.24;
          if (weaponRuneSheathRef.current) {
            weaponRuneSheathRef.current.scale.set(widthScale, wLen * 0.96, widthScale);
          }
          if (weaponRuneBand1Ref.current) {
            weaponRuneBand1Ref.current.visible = tier >= 1;
            weaponRuneBand1Ref.current.position.set(0, -wLen * 0.28, 0);
            weaponRuneBand1Ref.current.rotation.y = st * (1.2 + tier * 0.35);
            const b1s = 0.88 + tier * 0.08;
            weaponRuneBand1Ref.current.scale.set(b1s, b1s, b1s);
          }
          if (weaponRuneBand2Ref.current) {
            weaponRuneBand2Ref.current.visible = tier >= 2;
            weaponRuneBand2Ref.current.position.set(0, wLen * 0.06, 0);
            weaponRuneBand2Ref.current.rotation.y = -st * (1.6 + tier * 0.4);
            const b2s = 0.82 + tier * 0.09;
            weaponRuneBand2Ref.current.scale.set(b2s, b2s, b2s);
          }
          if (weaponRuneBand3Ref.current) {
            weaponRuneBand3Ref.current.visible = tier >= 3;
            weaponRuneBand3Ref.current.position.set(0, wLen * 0.34, 0);
            weaponRuneBand3Ref.current.rotation.y = st * 2.8;
            weaponRuneBand3Ref.current.scale.set(0.92, 0.92, 0.92);
          }
          if (weaponRuneTipRef.current) {
            weaponRuneTipRef.current.visible = tier >= 3;
            weaponRuneTipRef.current.position.set(0, wLen * 0.48, 0);
            weaponRuneTipRef.current.rotation.y = -st * 3.1;
            const tipS = 0.85 + 0.18 * pulse;
            weaponRuneTipRef.current.scale.set(tipS, tipS, tipS);
          }
        } else {
          weaponRuneGroupRef.current.visible = false;
        }
      } else {
        weaponRuneGroupRef.current.visible = false;
      }
    }

    if (lanternLightRef.current) {
      const flicker = 1 + Math.sin(t * 9.2) * 0.055 + Math.cos(t * 15.1) * 0.035;
      // Calibrated 1.65 intensity (1.85 for Ombrier emerald) with distance 7.5 & decay 2.0
      lanternLightRef.current.intensity = lanternOn ? (isOmbrier ? 1.85 : 1.65) * flicker : 0;
    }

    // 8. Sprint mud droplets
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

    // 9. Update combat VFX meshes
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
  });

  return (
    <>
      <group ref={wrapperRef} visible={visible}>
        {/* V7 Blender 4.0 SubSurf SkinnedMesh Hero */}
        {heroModel && <primitive object={heroModel.root} />}

        {/* V15 Evolving Runic Weapon Glow (anchored read-only to WeaponSocket, Tier +1..+3) */}
        <group
          ref={weaponRuneGroupRef}
          visible={weaponUpgradeTier > 0}
          name="WeaponRunicGlow"
        >
          <mesh
            ref={weaponRuneSheathRef}
            geometry={weaponRuneAssets.sheathGeo}
            material={weaponRuneAssets.sheathMat}
          />
          <mesh
            ref={weaponRuneBand1Ref}
            geometry={weaponRuneAssets.bandGeo}
            material={weaponRuneAssets.bandMat}
            visible={weaponUpgradeTier >= 1}
          />
          <mesh
            ref={weaponRuneBand2Ref}
            geometry={weaponRuneAssets.bandGeo}
            material={weaponRuneAssets.bandMat}
            visible={weaponUpgradeTier >= 2}
          />
          <mesh
            ref={weaponRuneBand3Ref}
            geometry={weaponRuneAssets.bandGeo}
            material={weaponRuneAssets.bandMat}
            visible={weaponUpgradeTier >= 3}
          />
          <mesh
            ref={weaponRuneTipRef}
            geometry={weaponRuneAssets.tipGeo}
            material={weaponRuneAssets.tipMat}
            visible={weaponUpgradeTier >= 3}
          />
        </group>

        {/* Swinging Wrought-Iron & Brass Belt Lantern Cage (rendered when LanternSocket has no embedded cage) */}
        <group ref={lanternPivotRef} position={[0.22, 0.94, 0.05]} visible={showFallbackLanternCage}>
          <mesh position={[0, -0.02, 0]} material={vfxMats.lanternCageIron}>
            <torusGeometry args={[0.022, 0.005, 6, 10]} />
          </mesh>
          <mesh position={[0, -0.062, 0]} material={vfxMats.lanternCageIron} castShadow>
            <coneGeometry args={[0.068, 0.055, 6]} />
          </mesh>
          <mesh
            position={[0, -0.135, 0]}
            material={lanternOn ? vfxMats.lanternFlame : vfxMats.lanternOff}
          >
            <cylinderGeometry args={[0.048, 0.042, 0.115, 6]} />
          </mesh>
          {[0, 1.57, 3.14, 4.71].map((ang, i) => (
            <mesh
              key={i}
              position={[Math.cos(ang) * 0.05, -0.135, Math.sin(ang) * 0.05]}
              material={vfxMats.lanternCageIron}
            >
              <boxGeometry args={[0.009, 0.125, 0.009]} />
            </mesh>
          ))}
          <mesh position={[0, -0.202, 0]} material={vfxMats.lanternBrass}>
            <cylinderGeometry args={[0.054, 0.044, 0.026, 6]} />
          </mesh>
        </group>

        {/* CALIBRATED SHIELDED BELT LANTERN LIGHT — offset outward & downward (+0.32 right, -0.18 down from hip, forward) */}
        <pointLight
          ref={lanternLightRef}
          position={[0.52, 0.78, -0.12]}
          color={lanternHex}
          intensity={lanternOn ? (isOmbrier ? 1.85 : 1.65) : 0}
          distance={7.5}
          decay={2.0}
        />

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
