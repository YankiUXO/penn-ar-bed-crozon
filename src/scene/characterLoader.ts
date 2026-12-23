import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ClassId } from '../config/classes';

export type CharacterModelId =
  | 'hero_garde_menhir'
  | 'hero_passeur_ecume'
  | 'hero_barde_tisseur'
  | 'hero_ombrier_yeun'
  | 'npc_yann'
  | 'npc_katell'
  | 'npc_tavern_sailor'
  | 'npc_tavern_keeper'
  | 'enemy_spectre_voile'
  | 'enemy_ombre_ys'
  | 'enemy_hurleur_voile'
  | 'enemy_garde_cairn'
  | 'enemy_lame_brume'
  | 'boss_sonneur_ys'
  | 'npc_hermit_brasparts';

export const CHARACTER_MODEL_FILES: Readonly<Record<CharacterModelId, string>> = {
  hero_garde_menhir: 'hero_garde_menhir.glb',
  hero_passeur_ecume: 'hero_passeur_ecume.glb',
  hero_barde_tisseur: 'hero_barde_tisseur.glb',
  hero_ombrier_yeun: 'hero_ombrier_yeun.glb',
  npc_yann: 'npc_yann.glb',
  npc_katell: 'npc_katell.glb',
  npc_tavern_sailor: 'npc_tavern_sailor.glb',
  npc_tavern_keeper: 'npc_tavern_keeper.glb',
  enemy_spectre_voile: 'enemy_spectre_voile.glb',
  enemy_ombre_ys: 'enemy_ombre_ys.glb',
  enemy_hurleur_voile: 'enemy_hurleur_voile.glb',
  enemy_garde_cairn: 'enemy_garde_cairn.glb',
  enemy_lame_brume: 'enemy_lame_brume.glb',
  boss_sonneur_ys: 'boss_sonneur_ys.glb',
  npc_hermit_brasparts: 'npc_hermit_brasparts.glb',
};

const ENEMY_MODEL_FALLBACK: Readonly<Partial<Record<CharacterModelId, CharacterModelId>>> = {
  enemy_hurleur_voile: 'enemy_spectre_voile',
  enemy_garde_cairn: 'enemy_spectre_voile',
  enemy_lame_brume: 'enemy_ombre_ys',
};

export function classIdToModelId(classId: ClassId): CharacterModelId {
  switch (classId) {
    case 'garde-menhir':
      return 'hero_garde_menhir';
    case 'passeur-ecume':
      return 'hero_passeur_ecume';
    case 'barde-tisseur':
      return 'hero_barde_tisseur';
    case 'ombrier-yeun':
      return 'hero_ombrier_yeun';
  }
}

export interface HitFlashMatRecord {
  material: THREE.MeshStandardMaterial;
  baseEmissiveHex: number;
  baseEmissiveIntensity: number;
}

export interface BaseColorMatRecord {
  material: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
}

export interface LoadedCharacterInstance {
  modelId: CharacterModelId;
  root: THREE.Object3D;
  animations: THREE.AnimationClip[];
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction>;
  bones: Record<string, THREE.Object3D>;
  sockets: {
    lantern: THREE.Object3D | null;
    weapon: THREE.Object3D | null;
    backWeapon: THREE.Object3D | null;
  };
  backWeaponMesh: THREE.Object3D | null;
  handWeaponObj: THREE.Object3D | null;
  hitFlashRecords: HitFlashMatRecord[];
  p2EmissiveRecords: HitFlashMatRecord[];
  baseColorRecords: BaseColorMatRecord[];
  dispose: () => void;
}

const gltfLoader = new GLTFLoader();
// Self-hosted zero-network MeshoptDecoder (bundled directly from three/examples/jsm)
gltfLoader.setMeshoptDecoder(MeshoptDecoder);

const baseGltfPromiseCache = new Map<string, Promise<GLTF>>();
const resolvedGltfUrls = new Set<string>();
const customModelUrls = new Map<CharacterModelId, string>();

/**
 * Registers a custom .glb URL (e.g. Mixamo / Sketchfab drop-in replacement)
 * for any character model ID. Clears cached entry for that ID cleanly.
 */
export function registerCustomModelUrl(id: CharacterModelId, url: string): void {
  const prevUrl = getModelUrl(id);
  customModelUrls.set(id, url);
  baseGltfPromiseCache.delete(prevUrl);
  resolvedGltfUrls.delete(prevUrl);
}

export function getModelUrl(id: CharacterModelId): string {
  const override = customModelUrls.get(id);
  if (override) return override;
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}models/${CHARACTER_MODEL_FILES[id]}`;
}

export function getEnemyFallbackModelId(id: CharacterModelId): CharacterModelId | null {
  return ENEMY_MODEL_FALLBACK[id] ?? null;
}

export function getPropModelUrl(modelFile: string): string {
  const cleanName = modelFile.endsWith('.glb') ? modelFile : `${modelFile}.glb`;
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}models/${cleanName}`;
}

export function isModelLoaded(id: CharacterModelId): boolean {
  return resolvedGltfUrls.has(getModelUrl(id));
}

function loadBaseGltf(url: string): Promise<GLTF> {
  const existing = baseGltfPromiseCache.get(url);
  if (existing) return existing;

  const promise = new Promise<GLTF>((resolve, reject) => {
    gltfLoader.load(
      url,
      (gltf) => {
        resolvedGltfUrls.add(url);
        resolve(gltf);
      },
      undefined,
      (err) => {
        baseGltfPromiseCache.delete(url);
        reject(err);
      }
    );
  });

  baseGltfPromiseCache.set(url, promise);
  return promise;
}

/**
 * Ensures embedded glTF textures use proper color space (never mutating linear
 * normal/roughness/metalness/ao maps to sRGB) and crisp anisotropic filtering.
 */
function configureCharacterMaterialTextures(mat: THREE.MeshStandardMaterial): void {
  const colorMaps = [mat.map, mat.emissiveMap];
  for (let i = 0; i < colorMaps.length; i++) {
    const tex = colorMaps[i];
    if (!tex) continue;
    if (tex.colorSpace !== THREE.SRGBColorSpace) {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
    }
    if (tex.anisotropy < 4) {
      tex.anisotropy = 4;
    }
  }

  const linearMaps = [mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap];
  for (let i = 0; i < linearMaps.length; i++) {
    const tex = linearMaps[i];
    if (!tex || tex === mat.map || tex === mat.emissiveMap) continue;
    if (tex.colorSpace === THREE.SRGBColorSpace) {
      tex.colorSpace = THREE.NoColorSpace;
      tex.needsUpdate = true;
    }
    if (tex.anisotropy < 4) {
      tex.anisotropy = 4;
    }
  }
}

/**
 * Enhances a loaded PBR MeshStandardMaterial with subtle Franco-Belgian ink-crevice
 * AO contrast and a crisp overcast Breton slate Fresnel rim so sculpted SubSurf
 * silhouettes separate cleanly from dark cliffs while keeping real metallic specular,
 * normal maps, roughness, emissive runes, and baked vertex AO intact.
 */
function enhancePbrCharacterMaterial(mat: THREE.MeshStandardMaterial): void {
  configureCharacterMaterialTextures(mat);
  mat.envMapIntensity = 0.95;

  // Keep dark-fantasy moody material contrast without blowing out specular
  if (mat.roughness < 0.18) {
    mat.roughness = 0.18;
  }

  const prevOnBeforeCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevOnBeforeCompile) {
      prevOnBeforeCompile(shader, renderer);
    }

    shader.uniforms.uBdRimColor = { value: new THREE.Color('#86a2ad') };
    shader.uniforms.uBdRimStrength = { value: 0.24 };
    shader.uniforms.uBdCreviceStrength = { value: 0.22 };

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      uniform vec3 uBdRimColor;
      uniform float uBdRimStrength;
      uniform float uBdCreviceStrength;
      `
    );

    // Subtle Franco-Belgian ink-crevice AO contrast + crisp slate overcast Fresnel rim
    // Injected in linear HDR space before tonemapping/colorspace/fog so fog & emissive runes stay exact.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
      {
        vec3 bdN = normalize(normal);
        vec3 bdV = normalize(vViewPosition);
        float bdNdv = clamp(dot(bdN, bdV), 0.0, 1.0);

        // Deepen downward/grazing shadow crevices subtly without touching bright specular or emissive runes
        float bdLuma = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
        float bdEmissiveLuma = dot(totalEmissiveRadiance, vec3(0.2126, 0.7152, 0.0722));
        float bdShadowMask = 1.0 - smoothstep(0.03, 0.28, bdLuma);
        float bdNotEmissive = 1.0 - smoothstep(0.08, 0.45, bdEmissiveLuma);
        float bdDownMask = 1.0 - smoothstep(-0.55, 0.45, bdN.y);
        float bdEdgeTurn = 1.0 - smoothstep(0.16, 0.68, bdNdv);
        float bdCrevice = bdEdgeTurn * (0.38 + 0.62 * bdDownMask) * bdShadowMask * bdNotEmissive * uBdCreviceStrength;
        outgoingLight *= (1.0 - bdCrevice);

        // Grazing slate overcast rim weighted upward to pop dark-fantasy silhouettes against cliffs
        float bdRimRaw = pow(max(1.0 - bdNdv, 0.0001), 3.2);
        float bdRimMask = smoothstep(0.12, 0.92, bdRimRaw);
        float bdUpBias = 0.24 + 0.76 * smoothstep(-0.28, 0.78, bdN.y);
        float bdMetal = clamp(metalnessFactor, 0.0, 1.0);
        float bdRimScale = bdRimMask * uBdRimStrength * bdUpBias * (0.48 + 0.52 * (1.0 - bdMetal * 0.38));
        outgoingLight += uBdRimColor * bdRimScale;
      }
      #include <opaque_fragment>
      `
    );
  };

  mat.customProgramCacheKey = () => 'pab_v9_pbr_ink_hybrid_v1';
  mat.needsUpdate = true;
}

/**
 * Finds a named node inside the cloned hierarchy with exact match first,
 * falling back to case-insensitive / suffix / Mixamo-stripped match.
 */
function findBoneFlexible(
  bones: Record<string, THREE.Object3D>,
  names: string[]
): THREE.Object3D | null {
  for (let i = 0; i < names.length; i++) {
    const exact = bones[names[i]];
    if (exact) return exact;
  }
  const lowerKeys = Object.keys(bones);
  for (let i = 0; i < names.length; i++) {
    const target = names[i].toLowerCase();
    for (let j = 0; j < lowerKeys.length; j++) {
      const k = lowerKeys[j];
      const kl = k.toLowerCase();
      if (kl === target || kl.endsWith(target)) {
        return bones[k];
      }
    }
  }
  return null;
}

/**
 * Asynchronously loads, caches, and clones a Blender 4.0 .glb SkinnedMesh character
 * with enhanced Painterly PBR-Ink materials, AnimationMixer + named Actions, bone/socket maps,
 * and clean instance-scoped disposal.
 */
export async function loadCharacterModel(
  modelId: CharacterModelId
): Promise<LoadedCharacterInstance> {
  const url = getModelUrl(modelId);
  let gltf: GLTF;
  try {
    gltf = await loadBaseGltf(url);
  } catch (err) {
    const fallbackId = ENEMY_MODEL_FALLBACK[modelId];
    if (!fallbackId) {
      throw err;
    }
    gltf = await loadBaseGltf(getModelUrl(fallbackId));
  }

  // SkeletonUtils.clone preserves SkinnedMesh skeleton bindings safely for multiple instances
  const root = SkeletonUtils.clone(gltf.scene);

  const bones: Record<string, THREE.Object3D> = {};
  const clonedMaterials: THREE.Material[] = [];
  const hitFlashRecords: HitFlashMatRecord[] = [];
  const p2EmissiveRecords: HitFlashMatRecord[] = [];
  const baseColorRecords: BaseColorMatRecord[] = [];
  let backWeaponMesh: THREE.Object3D | null = null;
  let handWeaponObj: THREE.Object3D | null = null;

  root.traverse((obj) => {
    if (obj.name) {
      if (!bones[obj.name]) {
        bones[obj.name] = obj;
      }
      const lower = obj.name.toLowerCase();
      if (lower.includes('backweaponmesh') || lower === 'backweapon') {
        backWeaponMesh = obj;
      }
      if (lower.includes('handweaponmesh') || lower === 'weaponmesh') {
        handWeaponObj = obj;
      }
    }

    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
        // Crucial so animated SkinnedMeshes never vanish during battle camera swings or leaps
        mesh.frustumCulled = false;
      }

      const processMat = (rawMat: THREE.Material): THREE.Material => {
        const cloned = rawMat.clone();
        clonedMaterials.push(cloned);
        if ((cloned as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const std = cloned as THREE.MeshStandardMaterial;
          enhancePbrCharacterMaterial(std);
          const rec: HitFlashMatRecord = {
            material: std,
            baseEmissiveHex: std.emissive.getHex(),
            baseEmissiveIntensity: std.emissiveIntensity,
          };
          hitFlashRecords.push(rec);
          const matNameLower = (std.name || '').toLowerCase();
          if (matNameLower.includes('p2emissive') || matNameLower.includes('emissive')) {
            p2EmissiveRecords.push(rec);
          }
          baseColorRecords.push({
            material: std,
            baseColor: std.color.clone(),
          });
        }
        return cloned;
      };

      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(processMat);
      } else if (mesh.material) {
        mesh.material = processMat(mesh.material);
      }
    }
  });

  const lanternSocket = findBoneFlexible(bones, ['LanternSocket', 'Lantern_Socket']);
  const weaponSocket = findBoneFlexible(bones, ['WeaponSocket', 'Weapon_Socket']);
  const backWeaponSocket = findBoneFlexible(bones, ['BackWeaponSocket', 'BackWeapon_Socket']);

  if (!handWeaponObj && weaponSocket) {
    handWeaponObj = weaponSocket;
  }
  if (!backWeaponMesh && backWeaponSocket && backWeaponSocket.children.length > 0) {
    backWeaponMesh = backWeaponSocket;
  }

  // Bind AnimationMixer and register every embedded Blender Action clip
  const mixer = new THREE.AnimationMixer(root);
  const actions: Record<string, THREE.AnimationAction> = {};
  const animations = gltf.animations || [];

  for (let i = 0; i < animations.length; i++) {
    const clip = animations[i];
    const action = mixer.clipAction(clip);
    actions[clip.name] = action;
    // Also index stripped suffix names in case Blender appends .001 or Armature| prefix
    const cleanName = clip.name.replace(/^.*\|/, '').replace(/\.\d+$/, '');
    if (cleanName && !actions[cleanName]) {
      actions[cleanName] = action;
    }
  }

  const dispose = () => {
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
    for (let i = 0; i < clonedMaterials.length; i++) {
      clonedMaterials[i].dispose();
    }
  };

  return {
    modelId,
    root,
    animations,
    mixer,
    actions,
    bones,
    sockets: {
      lantern: lanternSocket,
      weapon: weaponSocket,
      backWeapon: backWeaponSocket,
    },
    backWeaponMesh,
    handWeaponObj,
    hitFlashRecords,
    p2EmissiveRecords,
    baseColorRecords,
    dispose,
  };
}

/**
 * Helper to look up a bone on a LoadedCharacterInstance by exact or fallback names.
 */
export function getCharacterBone(
  inst: LoadedCharacterInstance,
  ...names: string[]
): THREE.Object3D | null {
  return findBoneFlexible(inst.bones, names);
}

/**
 * Helper to resolve an AnimationAction by preferred names (case-insensitive fallback).
 */
export function getCharacterAction(
  inst: LoadedCharacterInstance,
  ...names: string[]
): THREE.AnimationAction | null {
  for (let i = 0; i < names.length; i++) {
    const exact = inst.actions[names[i]];
    if (exact) return exact;
  }
  const keys = Object.keys(inst.actions);
  for (let i = 0; i < names.length; i++) {
    const lower = names[i].toLowerCase();
    for (let j = 0; j < keys.length; j++) {
      if (keys[j].toLowerCase() === lower) {
        return inst.actions[keys[j]];
      }
    }
  }
  return null;
}

export interface LoadedPropInstance {
  root: THREE.Object3D;
  dispose: () => void;
}

/**
 * Asynchronously loads, caches, and clones a static Blender 4.0 .glb prop
 * with enhanced Painterly PBR-Ink materials, shadows enabled, and clean disposal.
 */
export async function loadPropModel(modelFile: string): Promise<LoadedPropInstance> {
  const url = getPropModelUrl(modelFile);
  const gltf = await loadBaseGltf(url);
  const root = gltf.scene.clone(true);
  const clonedMaterials: THREE.Material[] = [];

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      const processMat = (rawMat: THREE.Material): THREE.Material => {
        const cloned = rawMat.clone();
        clonedMaterials.push(cloned);
        if ((cloned as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const std = cloned as THREE.MeshStandardMaterial;
          configureCharacterMaterialTextures(std);
          enhancePbrCharacterMaterial(std);
        }
        return cloned;
      };

      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(processMat);
      } else if (mesh.material) {
        mesh.material = processMat(mesh.material);
      }
    }
  });

  const dispose = () => {
    for (let i = 0; i < clonedMaterials.length; i++) {
      clonedMaterials[i].dispose();
    }
  };

  return { root, dispose };
}

/**
 * V14 Lazy Boot Preloader: loads ONLY the selected hero and the active outdoor hamlet/cove core
 * (`npc_katell`, `npc_yann`, `prop_breton_boat`), keeping initial raw uncompressed boot payload
 * strictly under 10 MB. Interior tavern patrons, enemies, Boss, Frère Ronan, and unselected heroes
 * load lazily on demand with in-flight promise caching.
 */
export async function preloadBootAssets(
  classId: ClassId,
  onProgress?: (pct: number, label: string) => void
): Promise<void> {
  const heroModelId = classIdToModelId(classId);
  const bootEntries: ReadonlyArray<{ url: string; label: string }> = [
    { url: getModelUrl(heroModelId), label: 'Éveil du Veilleur…' },
    { url: getModelUrl('npc_katell'), label: 'Foyer de Katell à Ker-Ys…' },
    { url: getModelUrl('npc_yann'), label: 'Lanterne de Yann à la chapelle…' },
    { url: getPropModelUrl('prop_breton_boat'), label: 'Barque de Crozon amarrée…' },
  ];

  const total = bootEntries.length;
  let completed = 0;

  onProgress?.(0, bootEntries[0].label);

  await Promise.all(
    bootEntries.map((entry) =>
      loadBaseGltf(entry.url)
        .catch(() => {
          // Non-fatal: component mount will retry cleanly if a single preload hiccups
        })
        .finally(() => {
          completed += 1;
          const pct = Math.round((completed / total) * 100);
          const nextEntry = bootEntries[Math.min(completed, total - 1)];
          onProgress?.(pct, completed >= total ? 'Le Finistère s’éveille…' : nextEntry.label);
        })
    )
  );
}

/**
 * Lazily warms a single character model on demand (e.g. class switch, proximity, battle entry)
 * with in-flight promise deduplication.
 */
export async function preloadModelOnDemand(id: CharacterModelId): Promise<void> {
  try {
    await loadBaseGltf(getModelUrl(id));
  } catch {
    // Component mount handles retry gracefully
  }
}

/**
 * Legacy compatibility shim: in V14, preloads ONLY the selected hero + hamlet/cove core
 * instead of eagerly downloading all 4 heroes at startup.
 */
export function preloadAllCharacterModels(classId: ClassId = 'garde-menhir'): void {
  void preloadBootAssets(classId);
}

/**
 * Safely preloads the enemy, boss, and hermit GLBs ONLY when explicitly requested on demand.
 * Never called during boot so initial payload stays strictly under 10 MB.
 */
export function preloadEnemyAndHermitModels(): void {
  const ids: CharacterModelId[] = [
    'enemy_spectre_voile',
    'enemy_ombre_ys',
    'enemy_hurleur_voile',
    'enemy_garde_cairn',
    'enemy_lame_brume',
    'boss_sonneur_ys',
    'npc_hermit_brasparts',
  ];
  for (let i = 0; i < ids.length; i++) {
    loadBaseGltf(getModelUrl(ids[i])).catch(() => {
      // Silently ignore preload race; component mount will retry cleanly
    });
  }
}

/**
 * Zero-allocation bone overlay slot guaranteeing procedural overlays
 * (Look-At IK, cloak wind, lantern swing) NEVER accumulate across frames,
 * even when an AnimationClip does not key that bone, is paused, or runs at 0 dt.
 */
export interface BoneOverlaySlot {
  bone: THREE.Object3D | null;
  restQuat: THREE.Quaternion;
  savedBaseQuat: THREE.Quaternion;
  hasSaved: boolean;
}

export function createBoneOverlaySlot(): BoneOverlaySlot {
  return {
    bone: null,
    restQuat: new THREE.Quaternion(),
    savedBaseQuat: new THREE.Quaternion(),
    hasSaved: false,
  };
}

export function bindBoneOverlaySlot(slot: BoneOverlaySlot, bone: THREE.Object3D | null): void {
  slot.bone = bone;
  slot.hasSaved = false;
  if (bone) {
    slot.restQuat.copy(bone.quaternion);
    slot.savedBaseQuat.copy(bone.quaternion);
  } else {
    slot.restQuat.identity();
    slot.savedBaseQuat.identity();
  }
}

/**
 * MUST be called BEFORE `mixer.update(dt)` to undo last frame's procedural overlay
 * and leave unkeyed/paused bones cleanly at their true base pose.
 */
export function restoreBoneOverlay(slot: BoneOverlaySlot): void {
  if (slot.bone && slot.hasSaved) {
    slot.bone.quaternion.copy(slot.savedBaseQuat);
  }
}

/**
 * MUST be called AFTER `mixer.update(dt)` — snapshots the clean post-mixer quaternion,
 * then multiplies a strictly bounded local Euler overlay quaternion onto it.
 */
export function applyBoneOverlay(
  slot: BoneOverlaySlot,
  rx: number,
  ry: number,
  rz: number,
  tmpEuler: THREE.Euler,
  tmpQuat: THREE.Quaternion
): void {
  if (!slot.bone) return;
  slot.savedBaseQuat.copy(slot.bone.quaternion);
  slot.hasSaved = true;
  if (Math.abs(rx) > 1e-5 || Math.abs(ry) > 1e-5 || Math.abs(rz) > 1e-5) {
    tmpEuler.set(rx, ry, rz, 'YXZ');
    tmpQuat.setFromEuler(tmpEuler);
    slot.bone.quaternion.multiply(tmpQuat);
  }
}
