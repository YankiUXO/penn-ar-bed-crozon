import * as THREE from 'three';
import { FORAGE_NODES } from '../../config/foraging';
import { ALL_NPC_IDS, NPC_PROFILES } from '../../config/npcProfiles';
import { SEA_HAZARDS, SEA_SALVAGE_NODES, getFogBankPosition } from '../../config/seaEvents';
import type { NpcId } from '../../config/worldContract';
import {
  runtimeState,
  useGameStore,
  type GraphicsQuality,
} from '../../state/gameStore';
import { assetCache } from '../world/assetCache';
import {
  SEA_LEVEL_Y,
  buildMapTerrainGroup,
  getElevationHeightM,
  resolveCanonicalForageId,
  resolveCanonicalSecretId,
  type ParsedLightFx,
  type ParsedMapData,
  type PropAtlasEntry,
  type PropsAtlasJson,
  type TerrainBuildResult,
} from '../world/tiledLoader';

// ============================================================================
// PENN-AR-BED V2 — HD-2D OBLIQUE EXPLORATION WORLD SCENE
//   - Narrow-FOV oblique camera (`fov: 26°`, pitch `42°`, NO pointer-lock)
//   - InstancedMesh biome props (`alphaTest: 0.5`, `depthWrite: true`,
//     `transparent: false`, `-18°` tilt, matching `customDepthMaterial`)
//   - Native 3D Breton stormy sea plane with depth-based shoreline foam,
//     swirling whirlpools, and drifting layered fog-bank cards
//   - Dynamic pooled PointLights (hero/prow lantern scaled by `lanternOil` +
//     hearths/forges/fanal/menhir runes) shifting across Veil tiers
//   - 2D BD cutout tokens (heroes, boat + wake, 7 outdoor NPCs with live roast
//     status glyphs, cairns, spectral cache, salvage, buoy, forage)
//   - Angular 12-sided [R] overworld spell shockwave ring (zero SphereGeometry)
//   - Light rain streak particles
// ============================================================================

export type WorldPickKind =
  | 'npc'
  | 'exit'
  | 'pier'
  | 'forage'
  | 'secret'
  | 'salvage'
  | 'encounter'
  | 'vista'
  | 'plate'
  | 'service';

export interface WorldPickTarget {
  id: string;
  kind: WorldPickKind;
  name: string;
  label: string;
  x: number;
  y: number;
  z: number;
  interactRadius: number;
  target?: string;
  plateId?: string;
  npcId?: NpcId;
  pierId?: string;
  encounterId?: string;
  service?: string;
  forageId?: string;
  secretId?: string;
  salvageId?: string;
  pickMesh?: THREE.Mesh;
}

const TILT_RAD = -18 * (Math.PI / 180);
const CAMERA_PITCH_RAD = 42 * (Math.PI / 180);
const OUTDOOR_NPC_IDS: ReadonlyArray<NpcId> = [
  'katell',
  'erwan',
  'rozenn',
  'corentin',
  'soazig',
  'yann',
  'gwenola',
];

const SWAPPABLE_PROPS = new Set<string>([
  'cairn_intact',
  'spectral_cache',
  'salvage_chest',
  'sea_buoy',
]);

function makeCutoutAtlasShaderPatch(
  timeUniform: { value: number },
  isDepth: boolean,
  cacheKey: string
) {
  return (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uTime = timeUniform;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      attribute vec4 aUvRect;
      attribute vec4 aMeta;
      uniform float uTime;
      varying vec2 vAtlasUv;
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      #include <begin_vertex>
      // Pivot offset so sprite bottom-center grounds cleanly at elevationHeightM
      transformed.y -= aMeta.w;
      // Gentle coastal wind sway weighted toward top of trees/heather/flames
      float swayWave = sin(uTime * 1.75 + aMeta.z + transformed.y * 1.9);
      transformed.x += swayWave * aMeta.y * transformed.y * 0.14;
      `
    );

    if (shader.vertexShader.includes('#include <uv_vertex>')) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <uv_vertex>',
        /* glsl */ `
        #include <uv_vertex>
        float localU = mix(uv.x, 1.0 - uv.x, aMeta.x);
        // flipY = false contract: top of sprite is aUvRect.y, bottom is aUvRect.y + aUvRect.w
        float localV = aUvRect.y + (1.0 - uv.y) * aUvRect.w;
        vAtlasUv = vec2(aUvRect.x + localU * aUvRect.z, localV);
        #ifdef USE_MAP
          vMapUv = vAtlasUv;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = vAtlasUv;
        #endif
        `
      );
    }

    if (!isDepth) {
      // Slightly soften bottom grounding & guarantee crisp color output
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec2 vAtlasUv;
        `
      );
    }
    void cacheKey;
  };
}

function makeSeaShaderMaterial(
  waterMaskTex: THREE.DataTexture,
  worldW: number,
  worldH: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uVeil: { value: 0 },
      uWorldSize: { value: new THREE.Vector2(worldW, worldH) },
      uWaterMask: { value: waterMaskTex },
      uDeepColor: { value: new THREE.Color('#0c1e26') },
      uMidColor: { value: new THREE.Color('#193842') },
      uCrestColor: { value: new THREE.Color('#32616a') },
      uFoamColor: { value: new THREE.Color('#bdd2d6') },
      uFogColor: { value: new THREE.Color('#26343d') },
      uFogDensity: { value: 0.0085 },
      uLanternPos: { value: new THREE.Vector3(70, 2, 116) },
      uLanternIntensity: { value: 1.0 },
      uWhirlpool: { value: new THREE.Vector3(82, 84, 14) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uWhirlpool;
      varying vec3 vWorldPos;
      varying float vWaveHeight;
      varying float vFogDepth;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float swellA = sin(worldPos.x * 0.14 + worldPos.z * 0.09 + uTime * 1.15) * 0.13;
        float swellB = cos(worldPos.x * 0.22 - worldPos.z * 0.19 - uTime * 0.88) * 0.08;
        float chop = sin(worldPos.x * 0.55 + worldPos.z * 0.42 + uTime * 2.1) * 0.025;
        float wpDist = length(worldPos.xz - uWhirlpool.xy);
        float wpFlatten = smoothstep(uWhirlpool.z * 0.45, uWhirlpool.z * 1.35, wpDist);
        float h = (swellA + swellB + chop) * wpFlatten;
        worldPos.y += h;
        vWorldPos = worldPos.xyz;
        vWaveHeight = h;

        vec4 mvPos = viewMatrix * worldPos;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uVeil;
      uniform vec2 uWorldSize;
      uniform sampler2D uWaterMask;
      uniform vec3 uDeepColor;
      uniform vec3 uMidColor;
      uniform vec3 uCrestColor;
      uniform vec3 uFoamColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uLanternPos;
      uniform float uLanternIntensity;
      uniform vec3 uWhirlpool;

      varying vec3 vWorldPos;
      varying float vWaveHeight;
      varying float vFogDepth;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p = rot * p * 2.04 + vec2(4.1, -2.9);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec2 maskUv = clamp(vWorldPos.xz / uWorldSize, vec2(0.0), vec2(1.0));
        vec3 mask = texture2D(uWaterMask, maskUv).rgb;
        float shoreDist = mask.g; // 0 at land, 1 in deep water

        vec2 p = vWorldPos.xz * 0.12;
        float n1 = fbm(p + vec2(uTime * 0.16, uTime * 0.09));
        float n2 = fbm(p * 1.9 - vec2(uTime * 0.12, -uTime * 0.14));
        float n3 = fbm(vWorldPos.xz * 0.34 + vec2(-uTime * 0.08, uTime * 0.11));
        float ripple = n1 * 0.5 + n2 * 0.35 + n3 * 0.15;

        // Depth-tinted Atlantic water palette (darkens slightly toward Glas tier)
        float depthFactor = smoothstep(0.06, 0.58, shoreDist);
        vec3 col = mix(uMidColor, uDeepColor, depthFactor);
        vec3 tealTint = vec3(0.08, 0.28, 0.30);
        col = mix(col, tealTint, uVeil * 0.26);

        // Hand-inked BD wave crest bands (pure continuous fbm — zero tile seams)
        float crest = smoothstep(0.03, 0.20, vWaveHeight + (ripple - 0.48) * 0.24);
        col = mix(col, uCrestColor, crest * 0.68);
        float inkCrestLine = smoothstep(0.66, 0.75, ripple) * (1.0 - smoothstep(0.75, 0.86, ripple));
        col = mix(col, uFoamColor * 0.84, inkCrestLine * 0.22);

        // Subtle organic shoreline foam lapping around islands & piers (softened, noise-broken)
        float noisyDist = shoreDist + (n2 - 0.5) * 0.11 + (n3 - 0.5) * 0.05;
        float surfPhase = sin(noisyDist * 26.0 - uTime * 2.5 + n1 * 5.0);
        float shoreBand = 1.0 - smoothstep(0.02, 0.30, noisyDist);
        float foamEdge = (1.0 - smoothstep(0.01, 0.15, noisyDist)) * 0.52 * (0.68 + 0.32 * n3);
        float foamLace = shoreBand * smoothstep(0.32, 0.78, surfPhase * 0.5 + 0.5 + (n2 - 0.45) * 0.62) * 0.46;
        float foam = clamp(max(foamEdge, foamLace), 0.0, 0.58);
        col = mix(col, uFoamColor * 0.88, foam);

        // Warm amber reflection from player/prow lantern on the black chop
        float lDist = length(vWorldPos.xz - uLanternPos.xz);
        float lanternGlow = (1.0 - smoothstep(1.5, 22.0, lDist)) * uLanternIntensity;
        float specMask = smoothstep(0.42, 0.78, ripple + vWaveHeight * 0.9);
        col += vec3(0.95, 0.62, 0.24) * lanternGlow * specMask * 0.38;

        // Subtle ghostly cyan sheen under deep Glas veil
        float glassGlow = uVeil * smoothstep(0.62, 0.88, n2) * depthFactor;
        col += vec3(0.14, 0.58, 0.56) * glassGlow * 0.24;

        // Exponential squared fog matching scene.fog
        float fogAmt = 1.0 - exp(-(vFogDepth * uFogDensity) * (vFogDepth * uFogDensity));
        col = mix(col, uFogColor, clamp(fogAmt, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    transparent: false,
    depthWrite: true,
    toneMapped: false,
  });
}

function makeWhirlpoolMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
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
      varying vec2 vUv;
      void main() {
        vec2 c = vUv * 2.0 - 1.0;
        float r = length(c);
        if (r > 1.0) discard;
        float ang = atan(c.y, c.x);
        float spiral = sin(ang * 5.0 - r * 14.0 + uTime * 3.8);
        float arms = smoothstep(0.22, 0.85, spiral * 0.5 + 0.5);
        float ringFade = smoothstep(0.08, 0.28, r) * (1.0 - smoothstep(0.55, 0.98, r));
        float eyeDark = 1.0 - smoothstep(0.0, 0.20, r);
        vec3 col = mix(vec3(0.05, 0.16, 0.22), vec3(0.38, 0.78, 0.80), arms * 0.78);
        col = mix(col, vec3(0.02, 0.06, 0.09), eyeDark * 0.9);
        float alpha = clamp(ringFade * (0.36 + 0.42 * arms) + eyeDark * 0.65, 0.0, 0.82);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function makeWakeFoamTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    // Soft feathered V-chevron wake expanding aft (+Y in UV -> stern direction)
    const cx = size * 0.5;
    for (let i = 0; i < 3; i++) {
      const grad = ctx.createLinearGradient(cx, 12, cx, size - 10);
      grad.addColorStop(0.0, `rgba(214, 232, 235, ${0.42 - i * 0.08})`);
      grad.addColorStop(0.45, `rgba(176, 206, 214, ${0.26 - i * 0.05})`);
      grad.addColorStop(1.0, 'rgba(130, 168, 180, 0.0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 10 + i * 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 4 - i * 3, 18 + i * 10);
      ctx.quadraticCurveTo(cx - 24 - i * 8, size * 0.55, cx - 44 - i * 6, size - 14);
      ctx.moveTo(cx + 4 + i * 3, 18 + i * 10);
      ctx.quadraticCurveTo(cx + 24 + i * 8, size * 0.55, cx + 44 + i * 6, size - 14);
      ctx.stroke();
    }
    const core = ctx.createRadialGradient(cx, 44, 4, cx, 56, 46);
    core.addColorStop(0, 'rgba(220, 236, 238, 0.28)');
    core.addColorStop(1, 'rgba(160, 194, 204, 0.0)');
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeFogCardTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const g = ctx.createRadialGradient(128, 128, 16, 128, 128, 122);
    g.addColorStop(0, 'rgba(176, 198, 206, 0.52)');
    g.addColorStop(0.55, 'rgba(128, 152, 164, 0.24)');
    g.addColorStop(1, 'rgba(92, 118, 130, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeNpcGlyphTexture(symbol: string, accent: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 96, 96);
    // Crisp BD ink speech lozenge (diamond/bubble)
    ctx.fillStyle = '#0c1216';
    ctx.beginPath();
    ctx.arc(48, 42, 30, 0, Math.PI * 2);
    ctx.moveTo(40, 68);
    ctx.lineTo(48, 86);
    ctx.lineTo(56, 68);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#1b262e';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(48, 42, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(symbol, 48, 43);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface CutoutSpriteActor {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  depthMat: THREE.MeshDepthMaterial;
  baseW: number;
  baseH: number;
  baseY: number;
  phase: number;
  flipX: boolean;
}

interface NpcVisualEntry {
  npcId: NpcId;
  actor: CutoutSpriteActor;
  badgeSprite: THREE.Sprite;
  badgeReadyTex: THREE.CanvasTexture;
  badgeDoneTex: THREE.CanvasTexture;
  badgeActiveTex: 'ready' | 'done';
  x: number;
  z: number;
  y: number;
}

interface PooledLight {
  light: THREE.PointLight;
  assignedId: string | null;
  source: ParsedLightFx | null;
}

export class Hd2dWorldScene {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly map: ParsedMapData;

  private readonly timeUniform = { value: 0 };
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcTmp = new THREE.Vector2();
  private readonly camTarget = new THREE.Vector3();
  private readonly camDesiredPos = new THREE.Vector3();
  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler(TILT_RAD, 0, 0);
  private readonly fogColorTmp = new THREE.Color();
  private readonly ambColorTmp = new THREE.Color();
  private readonly sunColorTmp = new THREE.Color();

  private readonly fogCrachin = new THREE.Color('#26343d');
  private readonly fogGrain = new THREE.Color('#1d2a34');
  private readonly fogGlas = new THREE.Color('#13222a');
  private readonly ambCrachin = new THREE.Color('#708a99');
  private readonly ambGrain = new THREE.Color('#5a7485');
  private readonly ambGlas = new THREE.Color('#3f666e');
  private readonly sunCrachin = new THREE.Color('#bed6e8');
  private readonly sunGrain = new THREE.Color('#9abbd0');
  private readonly sunGlas = new THREE.Color('#80d4d4');

  private terrainBuild: TerrainBuildResult;
  private hemiLight: THREE.HemisphereLight;
  private moonLight: THREE.DirectionalLight;
  private heroLantern: THREE.PointLight;
  private pooledLights: PooledLight[] = [];
  private lightCandidates: ParsedLightFx[] = [];
  private lightBestDist: Float32Array = new Float32Array(8);
  private lightBestIdx: Int32Array = new Int32Array(8);

  private seaMesh: THREE.Mesh;
  private seaMat: THREE.ShaderMaterial;
  private whirlpoolMeshes: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; spinDir: number }> = [];
  private fogCards: Array<{ mesh: THREE.Mesh; baseX: number; baseZ: number; phase: number; radius: number }> = [];
  private fogCardTex: THREE.CanvasTexture;

  private propInstanced: THREE.InstancedMesh | null = null;
  private propUnitGeom: THREE.PlaneGeometry;
  private propMat: THREE.MeshStandardMaterial | null = null;
  private propDepthMat: THREE.MeshDepthMaterial | null = null;

  private heroActor: CutoutSpriteActor | null = null;
  private heroTextures: Partial<Record<string, THREE.Texture>> = {};
  private currentHeroClass = '';

  private boatActor: CutoutSpriteActor | null = null;
  private wakeMeshes: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number; x: number; z: number; yaw: number }> = [];
  private wakeSpawnAcc = 0;

  private npcVisuals: NpcVisualEntry[] = [];
  private cairnActor: CutoutSpriteActor | null = null;
  private cairnAtlasEntry: { intact: PropAtlasEntry; rubble: PropAtlasEntry } | null = null;
  private cairnCurrentRubble = false;

  private spectralCacheActor: CutoutSpriteActor | null = null;
  private salvageActors = new Map<string, CutoutSpriteActor>();
  private buoyActor: CutoutSpriteActor | null = null;
  private forageMarkers = new Map<string, THREE.Mesh>();

  private interactRing: THREE.Mesh;
  private spellRing: THREE.Mesh;
  private spellRingMat: THREE.MeshBasicMaterial;
  private rainLines: THREE.LineSegments;
  private rainPositions: Float32Array;
  private rainCount = 360;

  public readonly pickTargets: WorldPickTarget[] = [];
  private pickProxyMeshes: THREE.Mesh[] = [];
  private disposables: Array<{ dispose: () => void }> = [];
  private hoveredTargetId: string | null = null;
  private currentQuality: GraphicsQuality = 'high';
  private propsAtlas: PropsAtlasJson;
  private propsAtlasTex: THREE.Texture;

  private constructor(
    map: ParsedMapData,
    tilesAlbedoTex: THREE.Texture,
    tilesNormalTex: THREE.Texture,
    propsAtlas: PropsAtlasJson,
    propsAtlasTex: THREE.Texture,
    propsNormalTex: THREE.Texture,
    quality: GraphicsQuality
  ) {
    this.map = map;
    this.propsAtlas = propsAtlas;
    this.propsAtlasTex = propsAtlasTex;
    this.currentQuality = quality;
    this.scene = new THREE.Scene();
    this.scene.background = this.fogCrachin.clone();
    this.scene.fog = new THREE.FogExp2('#26343d', 0.0085);

    this.camera = new THREE.PerspectiveCamera(26, 16 / 9, 1.0, 280);
    this.tmpQuat.setFromEuler(this.tmpEuler);

    // Lighting
    this.hemiLight = new THREE.HemisphereLight('#7a9cb0', '#2b3438', 0.78);
    this.scene.add(this.hemiLight);

    this.moonLight = new THREE.DirectionalLight('#bed6e8', 1.05);
    this.moonLight.position.set(60, 68, 86);
    this.moonLight.castShadow = true;
    const shadowSize = quality === 'low' ? 1024 : 2048;
    this.moonLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.moonLight.shadow.camera.near = 10;
    this.moonLight.shadow.camera.far = 175;
    const half = 48;
    this.moonLight.shadow.camera.left = -half;
    this.moonLight.shadow.camera.right = half;
    this.moonLight.shadow.camera.top = half;
    this.moonLight.shadow.camera.bottom = -half;
    this.moonLight.shadow.bias = -0.0007;
    this.moonLight.shadow.normalBias = 0.03;
    this.scene.add(this.moonLight);
    this.scene.add(this.moonLight.target);

    // Hero / Prow Lantern PointLight (scaled dynamically by lanternOil)
    this.heroLantern = new THREE.PointLight('#ffb652', 3.4, 24, 1.45);
    this.heroLantern.position.set(runtimeState.player.x, 4.0, runtimeState.player.z);
    this.scene.add(this.heroLantern);

    // Pool of 8 dynamic PointLights for nearest TMJ lights_fx
    for (let i = 0; i < 8; i++) {
      const pl = new THREE.PointLight('#f2ad4f', 0, 16, 1.5);
      pl.visible = false;
      this.scene.add(pl);
      this.pooledLights.push({ light: pl, assignedId: null, source: null });
    }
    this.lightCandidates = map.lightsFx.filter(
      (l) => l.kind === 'lantern' || l.kind === 'hearth' || l.kind === 'rune'
    );

    // Terrain + stepped granite cliff skirts
    this.terrainBuild = buildMapTerrainGroup(map, tilesAlbedoTex, tilesNormalTex);
    this.scene.add(this.terrainBuild.group);

    // Native 3D Breton stormy sea plane
    const seaGeom = new THREE.PlaneGeometry(map.widthM + 100, map.heightM + 100, 90, 90);
    seaGeom.rotateX(-Math.PI / 2);
    this.seaMat = makeSeaShaderMaterial(map.waterMaskTexture, map.widthM, map.heightM);
    this.seaMesh = new THREE.Mesh(seaGeom, this.seaMat);
    this.seaMesh.position.set(map.widthM * 0.5, SEA_LEVEL_Y, map.heightM * 0.5);
    this.seaMesh.receiveShadow = true;
    this.seaMesh.name = 'breton_stormy_sea';
    this.scene.add(this.seaMesh);
    this.disposables.push(seaGeom, this.seaMat);

    // Whirlpools & Drifting fog banks
    this.fogCardTex = makeFogCardTexture();
    this.disposables.push(this.fogCardTex);
    this.buildSeaHazards();

    // Unit bottom-center quad for InstancedMesh & dynamic cutouts
    this.propUnitGeom = new THREE.PlaneGeometry(1, 1);
    this.propUnitGeom.translate(0, 0.5, 0);
    this.disposables.push(this.propUnitGeom);

    this.buildInstancedProps(propsAtlas, propsAtlasTex, propsNormalTex);
    this.buildPickTargetsAndSpecialProps();

    // Contextual thin angular ring (muted gold/teal, zero neon bulk!)
    const ringGeom = new THREE.RingGeometry(0.96, 1.04, 16);
    ringGeom.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#d8b264',
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.interactRing = new THREE.Mesh(ringGeom, ringMat);
    this.interactRing.visible = false;
    this.interactRing.renderOrder = 8;
    this.scene.add(this.interactRing);
    this.disposables.push(ringGeom, ringMat);

    // Angular 12-sided overworld [R] spell shockwave ring (zero SphereGeometry!)
    const spellGeom = new THREE.RingGeometry(0.88, 1.0, 12);
    spellGeom.rotateX(-Math.PI / 2);
    this.spellRingMat = new THREE.MeshBasicMaterial({
      color: '#5bf2eb',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.spellRing = new THREE.Mesh(spellGeom, this.spellRingMat);
    this.spellRing.visible = false;
    this.spellRing.renderOrder = 11;
    this.scene.add(this.spellRing);
    this.disposables.push(spellGeom, this.spellRingMat);

    // Light rain streak particles
    this.rainCount = quality === 'low' ? 140 : quality === 'medium' ? 280 : 420;
    this.rainPositions = new Float32Array(this.rainCount * 2 * 3);
    for (let i = 0; i < this.rainCount; i++) {
      const rx = (Math.random() - 0.5) * 76;
      const ry = Math.random() * 34;
      const rz = (Math.random() - 0.5) * 76;
      const idx = i * 6;
      this.rainPositions[idx + 0] = rx;
      this.rainPositions[idx + 1] = ry;
      this.rainPositions[idx + 2] = rz;
      this.rainPositions[idx + 3] = rx - 0.48;
      this.rainPositions[idx + 4] = ry - 1.9;
      this.rainPositions[idx + 5] = rz + 0.16;
    }
    const rainGeom = new THREE.BufferGeometry();
    rainGeom.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: '#a8c6d4',
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeom, rainMat);
    this.rainLines.renderOrder = 12;
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);
    this.disposables.push(rainGeom, rainMat);

    // Pre-build 6 reusable boat wake chevrons with soft feathered foam CanvasTexture
    const wakeTex = makeWakeFoamTexture();
    const wakeGeom = new THREE.PlaneGeometry(2.6, 3.0);
    wakeGeom.rotateX(-Math.PI / 2);
    this.disposables.push(wakeTex, wakeGeom);
    for (let i = 0; i < 6; i++) {
      const wm = new THREE.MeshBasicMaterial({
        map: wakeTex,
        color: '#d4e6e8',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(wakeGeom, wm);
      mesh.visible = false;
      mesh.renderOrder = 6;
      this.scene.add(mesh);
      this.wakeMeshes.push({ mesh, mat: wm, life: 0, x: 0, z: 0, yaw: 0 });
      this.disposables.push(wm);
    }

    // Snap camera immediately to hero spawn framed toward tavern/quay NPCs
    this.camera.fov = 28;
    this.camera.updateProjectionMatrix();
    const sp = map.getGameplayObjectByName('spawn_ker_ys');
    const sx = sp ? sp.x : runtimeState.player.x;
    const sz = sp ? sp.z : runtimeState.player.z;
    const sy = map.getSampledHeightM(sx, sz);
    runtimeState.player.x = sx;
    runtimeState.player.z = sz;
    runtimeState.player.y = sy;
    this.camTarget.set(sx, sy + 1.2, sz - 2.0);
    this.camera.position.set(
      sx,
      sy + 1.2 + Math.sin(CAMERA_PITCH_RAD) * 44,
      sz - 2.0 + Math.cos(CAMERA_PITCH_RAD) * 44
    );
    this.camera.lookAt(this.camTarget);
  }

  public static async create(
    map: ParsedMapData,
    quality: GraphicsQuality
  ): Promise<Hd2dWorldScene> {
    const [tilesAlbedoTex, tilesNormalTex, propsAtlas, propsAtlasTex, propsNormalTex] =
      await Promise.all([
        assetCache.loadTexture('biomes/crozon_coast/tiles_albedo.webp', {
          colorKind: 'srgb',
          anisotropy: 4,
          pin: true,
        }),
        assetCache.loadTexture('biomes/crozon_coast/tiles_normal.webp', {
          colorKind: 'linear',
          anisotropy: 4,
          pin: true,
        }),
        assetCache.loadJson<PropsAtlasJson>('biomes/crozon_coast/props_atlas.json'),
        assetCache.loadTexture('biomes/crozon_coast/props_atlas.webp', {
          colorKind: 'srgb',
          anisotropy: 4,
          pin: true,
        }),
        assetCache.loadTexture('biomes/crozon_coast/props_normal.webp', {
          colorKind: 'linear',
          anisotropy: 4,
          pin: true,
        }),
      ]);

    const world = new Hd2dWorldScene(
      map,
      tilesAlbedoTex,
      tilesNormalTex,
      propsAtlas,
      propsAtlasTex,
      propsNormalTex,
      quality
    );
    await world.loadDynamicTokens();
    return world;
  }

  private buildSeaHazards(): void {
    // Whirlpools from TMJ lights_fx + SEA_HAZARDS fallback
    const wpGeom = new THREE.PlaneGeometry(1, 1);
    wpGeom.rotateX(-Math.PI / 2);
    this.disposables.push(wpGeom);

    const wpList = this.map.lightsFx.filter((l) => l.kind === 'whirlpool');
    if (wpList.length > 0) {
      const firstWp = wpList[0];
      this.seaMat.uniforms.uWhirlpool.value.set(firstWp.x, firstWp.z, Math.max(12, firstWp.radius));
      for (const wp of wpList) {
        const mat = makeWhirlpoolMaterial();
        const mesh = new THREE.Mesh(wpGeom, mat);
        const diam = Math.max(12, wp.radius * 2);
        mesh.scale.set(diam, 1, diam);
        mesh.position.set(wp.x, SEA_LEVEL_Y + 0.14, wp.z);
        mesh.renderOrder = 5;
        this.scene.add(mesh);
        this.whirlpoolMeshes.push({ mesh, mat, spinDir: 1 });
        this.disposables.push(mat);
      }
    } else {
      for (const h of SEA_HAZARDS) {
        if (h.kind !== 'whirlpool') continue;
        this.seaMat.uniforms.uWhirlpool.value.set(h.x, h.z, h.radius);
        const mat = makeWhirlpoolMaterial();
        const mesh = new THREE.Mesh(wpGeom, mat);
        mesh.scale.set(h.radius * 1.4, 1, h.radius * 1.4);
        mesh.position.set(h.x, SEA_LEVEL_Y + 0.14, h.z);
        mesh.renderOrder = 5;
        this.scene.add(mesh);
        this.whirlpoolMeshes.push({ mesh, mat, spinDir: h.spinDir });
        this.disposables.push(mat);
      }
    }

    // Drifting layered fog-bank cards
    const fogGeom = new THREE.PlaneGeometry(1, 1);
    this.disposables.push(fogGeom);
    const fogFx = this.map.lightsFx.filter((l) => l.kind === 'fog_bank');
    for (const fb of fogFx) {
      for (let layer = 0; layer < 4; layer++) {
        const mat = new THREE.MeshBasicMaterial({
          map: this.fogCardTex,
          color: '#8ca5af',
          transparent: true,
          opacity: 0.36 - layer * 0.04,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(fogGeom, mat);
        const s = fb.radius * (1.2 + layer * 0.32);
        mesh.scale.set(s, s * 0.62, 1);
        mesh.rotation.x = TILT_RAD * 2.2;
        mesh.position.set(
          fb.x + (layer - 1.5) * 4.5,
          SEA_LEVEL_Y + 2.4 + layer * 1.15,
          fb.z + (layer % 2 === 0 ? -3.5 : 3.5)
        );
        mesh.renderOrder = 10;
        this.scene.add(mesh);
        this.fogCards.push({
          mesh,
          baseX: fb.x + (layer - 1.5) * 4.5,
          baseZ: fb.z + (layer % 2 === 0 ? -3.5 : 3.5),
          phase: layer * 1.57,
          radius: fb.radius,
        });
        this.disposables.push(mat);
      }
    }
  }

  private getAtlasEntry(propId: string): PropAtlasEntry | null {
    const raw = this.propsAtlas[propId];
    if (!raw || typeof raw === 'string') return null;
    return raw;
  }

  private buildInstancedProps(
    _propsAtlas: PropsAtlasJson,
    propsAtlasTex: THREE.Texture,
    propsNormalTex: THREE.Texture
  ): void {
    const staticProps = this.map.props.filter(
      (p) => !SWAPPABLE_PROPS.has(p.propId) && this.getAtlasEntry(p.propId) !== null
    );
    if (staticProps.length === 0) return;

    const count = staticProps.length;
    const geom = this.propUnitGeom.clone();
    const uvRects = new Float32Array(count * 4);
    const metas = new Float32Array(count * 4);

    for (let i = 0; i < count; i++) {
      const p = staticProps[i];
      const entry = this.getAtlasEntry(p.propId)!;
      uvRects[i * 4 + 0] = entry.uv[0];
      uvRects[i * 4 + 1] = entry.uv[1];
      uvRects[i * 4 + 2] = entry.uv[2];
      uvRects[i * 4 + 3] = entry.uv[3];

      const pivotShift = (1.0 - entry.pivotY) * entry.sizeM[1] * p.scale * 0.5;
      metas[i * 4 + 0] = p.flipX ? 1.0 : 0.0;
      metas[i * 4 + 1] = entry.sway;
      metas[i * 4 + 2] = (i * 1.73) % (Math.PI * 2);
      metas[i * 4 + 3] = pivotShift;
    }

    geom.setAttribute('aUvRect', new THREE.InstancedBufferAttribute(uvRects, 4));
    geom.setAttribute('aMeta', new THREE.InstancedBufferAttribute(metas, 4));

    const mat = new THREE.MeshStandardMaterial({
      map: propsAtlasTex,
      normalMap: propsNormalTex,
      normalScale: new THREE.Vector2(0.7, 0.7),
      alphaTest: 0.5,
      depthWrite: true,
      transparent: false,
      roughness: 0.88,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    mat.customProgramCacheKey = () => 'hd2d-instanced-prop-v2';
    mat.onBeforeCompile = makeCutoutAtlasShaderPatch(this.timeUniform, false, 'hd2d-prop-color');

    const depthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: propsAtlasTex,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    depthMat.customProgramCacheKey = () => 'hd2d-instanced-prop-depth-v2';
    depthMat.onBeforeCompile = makeCutoutAtlasShaderPatch(this.timeUniform, true, 'hd2d-prop-depth');

    const inst = new THREE.InstancedMesh(geom, mat, count);
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.customDepthMaterial = depthMat;
    inst.name = 'hd2d_biome_props_instanced';

    for (let i = 0; i < count; i++) {
      const p = staticProps[i];
      const entry = this.getAtlasEntry(p.propId)!;
      this.tmpPos.set(p.x, p.y - 0.04, p.z);
      this.tmpScale.set(entry.sizeM[0] * p.scale, entry.sizeM[1] * p.scale, 1);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      inst.setMatrixAt(i, this.tmpMatrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();

    this.scene.add(inst);
    this.propInstanced = inst;
    this.propMat = mat;
    this.propDepthMat = depthMat;
    this.disposables.push(geom, mat, depthMat);
  }

  private createAtlasPropActor(
    propId: string,
    x: number,
    y: number,
    z: number,
    scale = 1,
    flipX = false
  ): CutoutSpriteActor | null {
    const entry = this.getAtlasEntry(propId);
    if (!entry) return null;

    const geom = this.propUnitGeom.clone();
    const uvAttr = new Float32Array(16);
    const metaAttr = new Float32Array(16);
    for (let i = 0; i < 4; i++) {
      uvAttr[i * 4 + 0] = entry.uv[0];
      uvAttr[i * 4 + 1] = entry.uv[1];
      uvAttr[i * 4 + 2] = entry.uv[2];
      uvAttr[i * 4 + 3] = entry.uv[3];
      metaAttr[i * 4 + 0] = flipX ? 1 : 0;
      metaAttr[i * 4 + 1] = entry.sway;
      metaAttr[i * 4 + 2] = (x * 0.13 + z * 0.19) % 6.28;
      metaAttr[i * 4 + 3] = (1 - entry.pivotY) * entry.sizeM[1] * scale * 0.5;
    }
    geom.setAttribute('aUvRect', new THREE.BufferAttribute(uvAttr, 4));
    geom.setAttribute('aMeta', new THREE.BufferAttribute(metaAttr, 4));

    const mat = new THREE.MeshStandardMaterial({
      map: this.propsAtlasTex,
      alphaTest: 0.5,
      depthWrite: true,
      transparent: false,
      roughness: 0.88,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    mat.customProgramCacheKey = () => 'hd2d-single-atlas-prop-v2';
    mat.onBeforeCompile = makeCutoutAtlasShaderPatch(this.timeUniform, false, 'hd2d-sprop-c');

    const depthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: this.propsAtlasTex,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    depthMat.customProgramCacheKey = () => 'hd2d-single-atlas-prop-depth-v2';
    depthMat.onBeforeCompile = makeCutoutAtlasShaderPatch(this.timeUniform, true, 'hd2d-sprop-d');

    const mesh = new THREE.Mesh(geom, mat);
    mesh.scale.set(entry.sizeM[0] * scale, entry.sizeM[1] * scale, 1);
    mesh.rotation.x = TILT_RAD;
    mesh.position.set(x, y - 0.04, z);
    mesh.castShadow = entry.castShadow;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = depthMat;
    this.scene.add(mesh);
    this.disposables.push(geom, mat, depthMat);

    return {
      mesh,
      material: mat,
      depthMat,
      baseW: entry.sizeM[0] * scale,
      baseH: entry.sizeM[1] * scale,
      baseY: y,
      phase: (x + z) * 0.17,
      flipX,
    };
  }

  private createTokenActor(
    tex: THREE.Texture,
    x: number,
    y: number,
    z: number,
    widthM: number,
    heightM: number,
    castShadow = true
  ): CutoutSpriteActor {
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      alphaTest: 0.5,
      depthWrite: true,
      transparent: false,
      roughness: 0.82,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    //flipY = false: build token quad with top row at v=0, bottom row at v=1
    const geom = new THREE.PlaneGeometry(1, 1);
    geom.translate(0, 0.5, 0);
    const uv = geom.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      uv.setY(i, 1.0 - uv.getY(i));
    }
    uv.needsUpdate = true;

    const depthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: tex,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geom, mat);
    mesh.scale.set(widthM, heightM, 1);
    mesh.rotation.x = TILT_RAD;
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = depthMat;
    this.scene.add(mesh);
    this.disposables.push(geom, mat, depthMat);

    return {
      mesh,
      material: mat,
      depthMat,
      baseW: widthM,
      baseH: heightM,
      baseY: y,
      phase: (x * 0.23 + z * 0.11) % (Math.PI * 2),
      flipX: false,
    };
  }

  private buildPickTargetsAndSpecialProps(): void {
    // 1. Dynamic swappable props (`cairn_intact`, `spectral_cache`, `salvage_chest`, `sea_buoy`)
    const intactEntry = this.getAtlasEntry('cairn_intact');
    const rubbleEntry = this.getAtlasEntry('cairn_rubble');
    if (intactEntry && rubbleEntry) {
      this.cairnAtlasEntry = { intact: intactEntry, rubble: rubbleEntry };
    }

    for (const p of this.map.props) {
      if (p.propId === 'cairn_intact') {
        this.cairnActor = this.createAtlasPropActor('cairn_intact', p.x, p.y, p.z, p.scale, p.flipX);
      } else if (p.propId === 'spectral_cache') {
        this.spectralCacheActor = this.createAtlasPropActor('spectral_cache', p.x, p.y, p.z, p.scale, p.flipX);
        if (this.spectralCacheActor) {
          this.spectralCacheActor.mesh.visible = false;
        }
      } else if (p.propId === 'salvage_chest') {
        const actor = this.createAtlasPropActor('salvage_chest', p.x, p.y, p.z, p.scale, p.flipX);
        if (actor) {
          this.salvageActors.set('salvage_fog_chest', actor);
        }
      } else if (p.propId === 'sea_buoy') {
        this.buoyActor = this.createAtlasPropActor('sea_buoy', p.x, p.y, p.z, p.scale, p.flipX);
      }
    }

    // Also add subtle thin muted ring markers for unharvested forage nodes
    const forageGeom = new THREE.RingGeometry(0.62, 0.70, 12);
    forageGeom.rotateX(-Math.PI / 2);
    this.disposables.push(forageGeom);

    const pickGeom = new THREE.CylinderGeometry(1.8, 1.8, 4.4, 8);
    pickGeom.translate(0, 2.2, 0);
    const pickMat = new THREE.MeshBasicMaterial({ visible: false });
    this.disposables.push(pickGeom, pickMat);

    const addPick = (info: Omit<WorldPickTarget, 'pickMesh'>) => {
      const proxy = new THREE.Mesh(pickGeom, pickMat);
      const rScale = Math.max(0.95, Math.min(2.6, info.interactRadius * 0.42));
      proxy.scale.set(rScale, info.kind === 'exit' ? 1.5 : 1.0, rScale);
      proxy.position.set(info.x, info.y, info.z);
      proxy.userData.pickTargetId = info.id;
      this.scene.add(proxy);
      this.pickProxyMeshes.push(proxy);
      this.pickTargets.push({ ...info, pickMesh: proxy });
    };

    for (const o of this.map.gameplayObjects) {
      const y =
        o.type === 'salvage' || o.type === 'hazard' || o.type === 'fog_bank' || o.name === 'sea_guardian_buoy'
          ? SEA_LEVEL_Y
          : this.map.getHeightM(o.x, o.z);
      const labelProp = typeof o.properties.label === 'string' ? o.properties.label : undefined;

      if (o.type === 'npc' && typeof o.properties.npcId === 'string') {
        const npcId = o.properties.npcId as NpcId;
        const prof = NPC_PROFILES[npcId];
        // Avoid duplicating katell_hearth + katell at exact same coord
        if (this.pickTargets.some((t) => t.kind === 'npc' && t.npcId === npcId)) continue;
        addPick({
          id: `npc:${npcId}`,
          kind: 'npc',
          name: o.name,
          label: prof ? prof.name : npcId,
          x: o.x,
          y,
          z: o.z,
          interactRadius: 6.5,
          npcId,
        });
      } else if (o.type === 'exit' && typeof o.properties.plateId === 'string') {
        addPick({
          id: `exit:${o.name}`,
          kind: 'exit',
          name: o.name,
          label: labelProp ?? "Taverne L'Ancre d'Ys",
          x: o.x,
          y,
          z: o.z,
          interactRadius: 7.0,
          plateId: o.properties.plateId,
        });
      } else if (o.type === 'pier' && typeof o.properties.pierId === 'string') {
        addPick({
          id: `pier:${o.properties.pierId}`,
          kind: 'pier',
          name: o.name,
          label: labelProp ?? 'Embarquer / Accoster',
          x: o.x,
          y,
          z: o.z,
          interactRadius: 9.0,
          pierId: o.properties.pierId,
        });
      } else if (o.type === 'forage') {
        const forageId = resolveCanonicalForageId(o.name);
        const def = FORAGE_NODES.find((f) => f.id === forageId);
        const mMat = new THREE.MeshBasicMaterial({
          color: '#88c9b8',
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const marker = new THREE.Mesh(forageGeom, mMat);
        marker.position.set(o.x, y + 0.08, o.z);
        marker.renderOrder = 4;
        this.scene.add(marker);
        this.forageMarkers.set(forageId, marker);
        this.disposables.push(mMat);

        addPick({
          id: `forage:${forageId}`,
          kind: 'forage',
          name: o.name,
          label: labelProp ?? def?.label ?? 'Récolter',
          x: o.x,
          y,
          z: o.z,
          interactRadius: 5.5,
          forageId,
        });
      } else if (o.type === 'secret') {
        const secretId = resolveCanonicalSecretId(
          o.name,
          typeof o.properties.secretId === 'string' ? o.properties.secretId : undefined
        );
        addPick({
          id: `secret:${secretId}`,
          kind: 'secret',
          name: o.name,
          label: secretId === 'cairn_menhir' ? 'Cairn Fendu [R]' : 'Cache Spectrale',
          x: o.x,
          y,
          z: o.z,
          interactRadius: 6.8,
          secretId,
        });
      } else if (o.type === 'salvage') {
        const salvageId = o.name;
        addPick({
          id: `salvage:${salvageId}`,
          kind: 'salvage',
          name: o.name,
          label: 'Coffre du Banc de Brume',
          x: o.x,
          y: SEA_LEVEL_Y,
          z: o.z,
          interactRadius: 9.0,
          salvageId,
        });
      } else if (o.type === 'encounter') {
        const encounterId =
          typeof o.properties.encounterId === 'string' ? o.properties.encounterId : o.name;
        const label =
          encounterId === 'boss_sonneur'
            ? "Le Sonneur Englouti d'Ys"
            : encounterId === 'sea_guardian'
              ? "Bouée-Cloche d'Ys"
              : 'Escarmouche du Dolmen';
        addPick({
          id: `encounter:${encounterId}`,
          kind: 'encounter',
          name: o.name,
          label,
          x: o.x,
          y,
          z: o.z,
          interactRadius: encounterId === 'sea_guardian' ? 10.5 : 8.0,
          encounterId,
          plateId: typeof o.properties.plateId === 'string' ? o.properties.plateId : 'dolmen_combat',
        });
      } else if (o.type === 'plate' && typeof o.properties.plateId === 'string') {
        addPick({
          id: `plate:${o.properties.plateId}`,
          kind: 'plate',
          name: o.name,
          label: 'Grand Menhir Runique',
          x: o.x,
          y,
          z: o.z,
          interactRadius: 8.5,
          plateId: o.properties.plateId,
        });
      } else if (o.type === 'vista' && typeof o.properties.plateId === 'string') {
        addPick({
          id: `vista:${o.properties.plateId}`,
          kind: 'vista',
          name: o.name,
          label: o.properties.plateId === 'cove_boat' ? 'Point de vue · Anse' : 'Point de vue · Falaise',
          x: o.x,
          y,
          z: o.z,
          interactRadius: 7.5,
          plateId: o.properties.plateId,
        });
      } else if (o.type === 'service') {
        addPick({
          id: `service:${o.name}`,
          kind: 'service',
          name: o.name,
          label: o.properties.service === 'forge' ? "Forge d'Erwan" : 'Service',
          x: o.x,
          y,
          z: o.z,
          interactRadius: 6.5,
          service: typeof o.properties.service === 'string' ? o.properties.service : 'forge',
          npcId: typeof o.properties.npcId === 'string' ? (o.properties.npcId as NpcId) : undefined,
        });
      }
    }

    // Add sea salvage bonus chest visual proxy if inside map bounds
    const boatStartObj = this.map.getGameplayObjectByName('boat_start');
    if (boatStartObj) {
      runtimeState.boat.x = boatStartObj.x;
      runtimeState.boat.z = boatStartObj.z;
      runtimeState.boat.y = SEA_LEVEL_Y;
    }

    // Add subtle thin rune marker ring on encounter/ritual spots
    const runeDiscGeom = new THREE.RingGeometry(1.75, 1.88, 16);
    runeDiscGeom.rotateX(-Math.PI / 2);
    this.disposables.push(runeDiscGeom);
    for (const t of this.pickTargets) {
      if (t.kind === 'encounter' || t.kind === 'plate') {
        const isBoss = t.encounterId === 'boss_sonneur';
        const rMat = new THREE.MeshBasicMaterial({
          color: isBoss ? '#d97648' : '#74b8b4',
          transparent: true,
          opacity: 0.44,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const disc = new THREE.Mesh(runeDiscGeom, rMat);
        disc.position.set(t.x, t.y + 0.1, t.z);
        disc.scale.setScalar(isBoss ? 1.35 : 1.0);
        disc.renderOrder = 4;
        this.scene.add(disc);
        this.disposables.push(rMat);
      }
    }
    void SEA_SALVAGE_NODES;
    void ALL_NPC_IDS;
  }

  private async loadDynamicTokens(): Promise<void> {
    const classId = useGameStore.getState().classId;
    const [gardeTex, passeurTex, boatTex, ...npcTexList] = await Promise.all([
      assetCache.loadTexture('characters/garde-menhir/token.webp', { colorKind: 'srgb', pin: true }),
      assetCache.loadTexture('characters/passeur-ecume/token.webp', { colorKind: 'srgb', pin: true }),
      assetCache.loadTexture('characters/boat/token.webp', { colorKind: 'srgb', pin: true }),
      ...OUTDOOR_NPC_IDS.map((id) =>
        assetCache.loadTexture(`npcs/${id}/token.webp`, { colorKind: 'srgb', pin: true }).catch(() => null)
      ),
    ]);

    this.heroTextures['garde-menhir'] = gardeTex;
    this.heroTextures['passeur-ecume'] = passeurTex;
    this.currentHeroClass = classId === 'garde-menhir' ? 'garde-menhir' : 'passeur-ecume';

    const startTex = this.heroTextures[this.currentHeroClass] ?? gardeTex;
    this.heroActor = this.createTokenActor(
      startTex,
      runtimeState.player.x,
      runtimeState.player.y,
      runtimeState.player.z,
      1.85,
      2.55,
      true
    );
    this.heroActor.mesh.name = 'hero_token';

    this.boatActor = this.createTokenActor(
      boatTex,
      runtimeState.boat.x,
      SEA_LEVEL_Y,
      runtimeState.boat.z,
      4.4,
      3.1,
      true
    );
    this.boatActor.mesh.name = 'boat_token';

    // Spawn all 7 outdoor NPCs with crisp diegetic roast-available badge sprites
    for (let i = 0; i < OUTDOOR_NPC_IDS.length; i++) {
      const npcId = OUTDOOR_NPC_IDS[i];
      const tex = npcTexList[i];
      const pick = this.pickTargets.find((t) => t.kind === 'npc' && t.npcId === npcId);
      if (!tex || !pick) continue;

      const actor = this.createTokenActor(tex, pick.x, pick.y, pick.z, 1.75, 2.35, true);
      actor.mesh.name = `npc_token_${npcId}`;

      const readyTex = makeNpcGlyphTexture('!', '#f4bf54');
      const doneTex = makeNpcGlyphTexture('…', '#7cd9d4');
      const bMat = new THREE.SpriteMaterial({
        map: readyTex,
        transparent: true,
        depthWrite: false,
      });
      const badge = new THREE.Sprite(bMat);
      badge.scale.set(1.05, 1.05, 1);
      badge.position.set(pick.x, pick.y + 3.05, pick.z);
      badge.renderOrder = 9;
      this.scene.add(badge);
      this.disposables.push(readyTex, doneTex, bMat);

      this.npcVisuals.push({
        npcId,
        actor,
        badgeSprite: badge,
        badgeReadyTex: readyTex,
        badgeDoneTex: doneTex,
        badgeActiveTex: 'ready',
        x: pick.x,
        z: pick.z,
        y: pick.y,
      });
    }
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.currentQuality = quality;
    const size = quality === 'low' ? 1024 : 2048;
    if (this.moonLight.shadow.mapSize.x !== size) {
      this.moonLight.shadow.mapSize.set(size, size);
      this.moonLight.shadow.map?.dispose();
      this.moonLight.shadow.map = null;
    }
  }

  public pickWorldTarget(ndcX: number, ndcY: number): WorldPickTarget | null {
    this.ndcTmp.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndcTmp, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickProxyMeshes, false);
    if (hits.length === 0) return null;
    const id = hits[0].object.userData.pickTargetId as string | undefined;
    if (!id) return null;
    return this.pickTargets.find((t) => t.id === id) ?? null;
  }

  public setHoveredTargetId(id: string | null): void {
    this.hoveredTargetId = id;
  }

  public getCairnMeshPosition(): { x: number; z: number } | null {
    if (!this.cairnActor) return null;
    return { x: this.cairnActor.mesh.position.x, z: this.cairnActor.mesh.position.z };
  }

  private swapCairnToRubble(): void {
    if (this.cairnCurrentRubble || !this.cairnActor || !this.cairnAtlasEntry) return;
    this.cairnCurrentRubble = true;
    const uvAttr = this.cairnActor.mesh.geometry.getAttribute('aUvRect') as THREE.BufferAttribute;
    const r = this.cairnAtlasEntry.rubble;
    for (let i = 0; i < 4; i++) {
      uvAttr.setXYZW(i, r.uv[0], r.uv[1], r.uv[2], r.uv[3]);
    }
    uvAttr.needsUpdate = true;
    this.cairnActor.mesh.scale.set(r.sizeM[0], r.sizeM[1], 1);
  }

  public update(dt: number, elapsedSec: number, activePromptTargetId: string | null): void {
    const store = useGameStore.getState();
    const isBoat = store.mode === 'EXPLORATION_BOAT';
    const veilNorm = Math.max(0, Math.min(1, store.veilPressure / 100));
    this.timeUniform.value = elapsedSec;

    // 1. Shift atmosphere & lighting mood smoothly across Veil tiers (`crachin` -> `grain` -> `glas`)
    if (veilNorm < 0.5) {
      const k = veilNorm * 2.0;
      this.fogColorTmp.copy(this.fogCrachin).lerp(this.fogGrain, k);
      this.ambColorTmp.copy(this.ambCrachin).lerp(this.ambGrain, k);
      this.sunColorTmp.copy(this.sunCrachin).lerp(this.sunGrain, k);
    } else {
      const k = (veilNorm - 0.5) * 2.0;
      this.fogColorTmp.copy(this.fogGrain).lerp(this.fogGlas, k);
      this.ambColorTmp.copy(this.ambGrain).lerp(this.ambGlas, k);
      this.sunColorTmp.copy(this.sunGrain).lerp(this.sunGlas, k);
    }
    (this.scene.background as THREE.Color).copy(this.fogColorTmp);
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(this.fogColorTmp);
    const baseDensity = 0.0078 + veilNorm * 0.0115 + runtimeState.seaFogDensity * 0.014;
    fog.density += (baseDensity - fog.density) * Math.min(1, dt * 3.0);

    this.hemiLight.color.copy(this.ambColorTmp);
    this.hemiLight.intensity = 0.78 - veilNorm * 0.24;
    this.moonLight.color.copy(this.sunColorTmp);
    this.moonLight.intensity = 1.08 - veilNorm * 0.30;

    // 2. Hero class token swap & movement bob
    const heroKey = store.classId === 'garde-menhir' ? 'garde-menhir' : 'passeur-ecume';
    if (this.heroActor && this.currentHeroClass !== heroKey && this.heroTextures[heroKey]) {
      this.currentHeroClass = heroKey;
      this.heroActor.material.map = this.heroTextures[heroKey]!;
      this.heroActor.depthMat.map = this.heroTextures[heroKey]!;
      this.heroActor.material.needsUpdate = true;
      this.heroActor.depthMat.needsUpdate = true;
    }

    const focusX = isBoat ? runtimeState.boat.x : runtimeState.player.x;
    const focusZ = isBoat ? runtimeState.boat.z : runtimeState.player.z;
    const focusY = isBoat ? SEA_LEVEL_Y + 0.5 : runtimeState.player.y;

    if (this.heroActor) {
      this.heroActor.mesh.visible = !isBoat;
      if (!isBoat) {
        const moveRatio = Math.min(1, runtimeState.player.speed / 6.0);
        const bob = Math.abs(Math.sin(elapsedSec * 9.5)) * 0.14 * moveRatio;
        const dirSign = runtimeState.player.vx < -0.25 ? -1 : runtimeState.player.vx > 0.25 ? 1 : this.heroActor.flipX ? -1 : 1;
        this.heroActor.flipX = dirSign < 0;
        const curElev = this.map.getTileElevation(runtimeState.player.x, runtimeState.player.z);
        const northElev = this.map.getTileElevation(runtimeState.player.x, runtimeState.player.z - 0.9);
        const cliffNudgeZ = northElev > curElev ? 0.36 : 0;
        this.heroActor.mesh.position.set(
          runtimeState.player.x,
          runtimeState.player.y + bob,
          runtimeState.player.z + cliffNudgeZ
        );
        this.heroActor.mesh.scale.set(
          this.heroActor.baseW * (this.heroActor.flipX ? -1 : 1),
          this.heroActor.baseH * (1 + Math.sin(elapsedSec * 2.4) * 0.015),
          1
        );
      }
    }

    // 3. Breton Rowboat swell roll/bob + wake trail
    if (this.boatActor) {
      const b = runtimeState.boat;
      const waveY =
        Math.sin(b.x * 0.14 + b.z * 0.09 + elapsedSec * 1.15) * 0.14 +
        Math.cos(b.x * 0.22 - b.z * 0.19 - elapsedSec * 0.88) * 0.09;
      const speed = Math.hypot(b.vx, b.vz);
      this.boatActor.mesh.position.set(b.x, SEA_LEVEL_Y + waveY + 0.08, b.z);
      const boatFlip = b.vx < -0.15 ? -1 : b.vx > 0.15 ? 1 : this.boatActor.flipX ? -1 : 1;
      this.boatActor.flipX = boatFlip < 0;
      this.boatActor.mesh.scale.set(this.boatActor.baseW * boatFlip, this.boatActor.baseH, 1);
      this.boatActor.mesh.rotation.z = Math.sin(elapsedSec * 2.2) * 0.055 + b.roll * 0.35;

      if (isBoat && speed > 1.2) {
        this.wakeSpawnAcc += dt * (speed * 0.55);
        if (this.wakeSpawnAcc >= 1.0) {
          this.wakeSpawnAcc = 0;
          const slot = this.wakeMeshes.find((w) => w.life <= 0);
          if (slot) {
            slot.life = 1.0;
            slot.x = b.x - Math.sin(b.yaw) * 1.8;
            slot.z = b.z - Math.cos(b.yaw) * 1.8;
            slot.yaw = b.yaw;
            slot.mesh.visible = true;
          }
        }
      }
    }

    for (let i = 0; i < this.wakeMeshes.length; i++) {
      const w = this.wakeMeshes[i];
      if (w.life <= 0) continue;
      w.life -= dt * 0.9;
      if (w.life <= 0) {
        w.mesh.visible = false;
        continue;
      }
      w.mesh.position.set(w.x, SEA_LEVEL_Y + 0.10, w.z);
      w.mesh.rotation.y = w.yaw;
      const spread = 0.85 + (1.0 - w.life) * 1.35;
      w.mesh.scale.set(spread, 1, spread);
      w.mat.opacity = w.life * w.life * 0.62;
    }

    // 4. Hero / Prow Lantern dynamic light scaled by `lanternOil`
    const oilRatio = store.lanternOn ? Math.max(0, Math.min(1, store.lanternOil / 100)) : 0;
    const flicker = 1.0 + Math.sin(elapsedSec * 7.3) * 0.06 + Math.cos(elapsedSec * 12.1) * 0.03;
    this.heroLantern.position.set(focusX, focusY + (isBoat ? 2.6 : 2.3), focusZ + 0.8);
    this.heroLantern.intensity = oilRatio > 0 ? (1.6 + oilRatio * 2.8) * flicker : 0;
    this.heroLantern.distance = 8 + oilRatio * 20;

    // 5. Assign pooled dynamic PointLights to 8 nearest TMJ lights_fx
    this.updatePooledLights(focusX, focusZ, elapsedSec, store.havreUpgrades.lighthouseLit);

    // 6. Sea shader uniforms, whirlpool rotation & drifting fog banks
    this.seaMat.uniforms.uTime.value = elapsedSec;
    this.seaMat.uniforms.uVeil.value = veilNorm;
    this.seaMat.uniforms.uFogColor.value.copy(this.fogColorTmp);
    this.seaMat.uniforms.uFogDensity.value = fog.density;
    this.seaMat.uniforms.uLanternPos.value.copy(this.heroLantern.position);
    this.seaMat.uniforms.uLanternIntensity.value = oilRatio * flicker;

    for (let i = 0; i < this.whirlpoolMeshes.length; i++) {
      const wp = this.whirlpoolMeshes[i];
      wp.mat.uniforms.uTime.value = elapsedSec;
      wp.mesh.rotation.y += dt * 0.55 * wp.spinDir;
    }

    const fbHazard = SEA_HAZARDS.find((h) => h.kind === 'fog_bank');
    for (let i = 0; i < this.fogCards.length; i++) {
      const fc = this.fogCards[i];
      if (fbHazard && fbHazard.kind === 'fog_bank') {
        const drifted = getFogBankPosition(fbHazard, elapsedSec + fc.phase * 2.0);
        fc.mesh.position.x = drifted.x + Math.sin(elapsedSec * 0.25 + fc.phase) * 4.5;
        fc.mesh.position.z = drifted.z + Math.cos(elapsedSec * 0.21 + fc.phase) * 3.8;
      } else {
        fc.mesh.position.x = fc.baseX + Math.sin(elapsedSec * 0.25 + fc.phase) * 3.2;
        fc.mesh.position.z = fc.baseZ + Math.cos(elapsedSec * 0.19 + fc.phase) * 2.4;
      }
      const dHero = Math.hypot(fc.mesh.position.x - focusX, fc.mesh.position.z - focusZ);
      const lanternClear = (1.0 - Math.min(1, dHero / 20)) * oilRatio * 0.18;
      const mat = fc.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0.08, 0.30 + veilNorm * 0.12 - lanternClear);
    }

    // 7. NPC breathing sway + roast-duel-available badge sync
    for (let i = 0; i < this.npcVisuals.length; i++) {
      const nv = this.npcVisuals[i];
      const breathe = 1.0 + Math.sin(elapsedSec * 2.1 + nv.actor.phase) * 0.025;
      nv.actor.mesh.scale.set(nv.actor.baseW, nv.actor.baseH * breathe, 1);
      nv.badgeSprite.position.y = nv.y + 3.0 + Math.sin(elapsedSec * 2.8 + nv.actor.phase) * 0.12;
      const npcState = store.npcs[nv.npcId];
      const ready = npcState ? npcState.lastDuelCycle !== store.expeditionCycle : false;
      const wantKey = ready ? 'ready' : 'done';
      if (nv.badgeActiveTex !== wantKey) {
        nv.badgeActiveTex = wantKey;
        (nv.badgeSprite.material as THREE.SpriteMaterial).map = ready
          ? nv.badgeReadyTex
          : nv.badgeDoneTex;
        (nv.badgeSprite.material as THREE.SpriteMaterial).needsUpdate = true;
      }
    }

    // 8. Dynamic swappable props (cairn, spectral cache, salvage chest, sea buoy, forage markers)
    if (store.unlockedSecretIds.includes('cairn_menhir')) {
      this.swapCairnToRubble();
    }
    if (this.spectralCacheActor) {
      const revealed =
        store.revealedSecretIds.includes('spectral_cache_chapel') ||
        store.unlockedSecretIds.includes('spectral_cache_chapel');
      const dCache = Math.hypot(
        this.spectralCacheActor.mesh.position.x - focusX,
        this.spectralCacheActor.mesh.position.z - focusZ
      );
      const nearWithLantern = store.lanternOn && store.lanternOil > 0 && dCache < 14.5;
      this.spectralCacheActor.mesh.visible =
        (revealed || nearWithLantern) && !store.unlockedSecretIds.includes('spectral_cache_chapel');
      if (this.spectralCacheActor.mesh.visible) {
        this.spectralCacheActor.mesh.position.y =
          this.spectralCacheActor.baseY + Math.sin(elapsedSec * 3.0) * 0.09;
      }
    }
    const fogChest = this.salvageActors.get('salvage_fog_chest');
    if (fogChest) {
      fogChest.mesh.visible = !store.claimedSeaSalvageIds.includes('salvage_fog_chest');
      if (fogChest.mesh.visible) {
        fogChest.mesh.position.y = SEA_LEVEL_Y + Math.sin(elapsedSec * 2.0) * 0.14;
      }
    }
    if (this.buoyActor) {
      this.buoyActor.mesh.position.y = SEA_LEVEL_Y + Math.sin(elapsedSec * 1.9 + 1.1) * 0.18;
      this.buoyActor.mesh.rotation.z = Math.sin(elapsedSec * 1.5) * 0.09;
    }
    this.forageMarkers.forEach((mesh, id) => {
      const harvested = store.harvestedForageIds.includes(id);
      mesh.visible = !harvested;
      if (!harvested) {
        const s = 0.92 + Math.sin(elapsedSec * 3.2) * 0.12;
        mesh.scale.set(s, 1, s);
      }
    });

    // 9. Contextual angular highlight ring (hover OR nearest [E] target)
    const ringTargetId = this.hoveredTargetId ?? activePromptTargetId;
    const rt = ringTargetId ? this.pickTargets.find((t) => t.id === ringTargetId) : null;
    if (rt) {
      this.interactRing.visible = true;
      this.interactRing.position.set(rt.x, rt.y + 0.14, rt.z);
      const pulse = 1.0 + Math.sin(elapsedSec * 5.0) * 0.08;
      const baseR = rt.kind === 'encounter' || rt.kind === 'plate' ? 2.1 : 1.3;
      this.interactRing.scale.setScalar(baseR * pulse);
      this.interactRing.rotation.y = elapsedSec * 0.9;
      (this.interactRing.material as THREE.MeshBasicMaterial).color.set(
        rt.kind === 'encounter' ? '#d98448' : rt.kind === 'secret' || rt.kind === 'vista' ? '#69c2be' : '#d8b264'
      );
    } else {
      this.interactRing.visible = false;
    }

    // 10. Angular 12-sided overworld [R] spell shockwave ring
    if (runtimeState.overworldSpellPulseTimer > 0) {
      runtimeState.overworldSpellPulseTimer = Math.max(
        0,
        runtimeState.overworldSpellPulseTimer - dt * 1.5
      );
      const t = 1.0 - runtimeState.overworldSpellPulseTimer;
      const sy = this.map.getHeightM(
        runtimeState.overworldSpellPulseX,
        runtimeState.overworldSpellPulseZ
      );
      this.spellRing.visible = true;
      this.spellRing.position.set(
        runtimeState.overworldSpellPulseX,
        sy + 0.25,
        runtimeState.overworldSpellPulseZ
      );
      this.spellRing.scale.setScalar(1.5 + t * 14.0);
      this.spellRingMat.opacity = (1.0 - t) * 0.92;
      this.spellRingMat.color.set(
        runtimeState.overworldSpellKind === 'granit' ? '#f4c462' : '#5bf2eb'
      );
    } else {
      this.spellRing.visible = false;
    }

    // 11. Rain streaks following camera target
    const rainSpeed = 24 + veilNorm * 14;
    const posAttr = this.rainLines.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.rainCount; i++) {
      const idx = i * 6;
      let y = this.rainPositions[idx + 1] - rainSpeed * dt;
      if (y < focusY - 4) {
        y = focusY + 26 + Math.random() * 8;
        this.rainPositions[idx + 0] = focusX + (Math.random() - 0.5) * 68;
        this.rainPositions[idx + 2] = focusZ + (Math.random() - 0.5) * 68;
      }
      this.rainPositions[idx + 1] = y;
      this.rainPositions[idx + 3] = this.rainPositions[idx + 0] - 0.48;
      this.rainPositions[idx + 4] = y - 1.85;
      this.rainPositions[idx + 5] = this.rainPositions[idx + 2] + 0.16;
    }
    posAttr.needsUpdate = true;
    (this.rainLines.material as THREE.LineBasicMaterial).opacity =
      (this.currentQuality === 'low' ? 0.16 : 0.24) + veilNorm * 0.12;

    // 12. Narrow-FOV oblique HD-2D camera follow (NO pointer-lock!)
    const dist = isBoat ? 50 : 44;
    const targetZ = focusZ - (isBoat ? 0 : 2.0);
    this.camTarget.x += (focusX - this.camTarget.x) * Math.min(1, dt * 6.5);
    this.camTarget.y += (focusY + 1.15 - this.camTarget.y) * Math.min(1, dt * 5.0);
    this.camTarget.z += (targetZ - this.camTarget.z) * Math.min(1, dt * 6.5);

    const shakeMag = runtimeState.camera.shake;
    const sx = shakeMag > 0.001 ? (Math.sin(elapsedSec * 57.0) * shakeMag) : 0;
    const sy = shakeMag > 0.001 ? (Math.cos(elapsedSec * 63.0) * shakeMag * 0.6) : 0;
    runtimeState.camera.shake = Math.max(0, shakeMag - dt * 2.2);

    this.camDesiredPos.set(
      this.camTarget.x + sx,
      this.camTarget.y + Math.sin(CAMERA_PITCH_RAD) * dist + sy,
      this.camTarget.z + Math.cos(CAMERA_PITCH_RAD) * dist
    );
    this.camera.position.lerp(this.camDesiredPos, Math.min(1, dt * 8.0));
    this.camera.lookAt(this.camTarget);

    // Move moon shadow frustum cleanly around hero
    this.moonLight.target.position.set(this.camTarget.x, this.camTarget.y, this.camTarget.z);
    this.moonLight.position.set(this.camTarget.x + 28, this.camTarget.y + 44, this.camTarget.z + 32);
  }

  private updatePooledLights(
    focusX: number,
    focusZ: number,
    elapsedSec: number,
    lighthouseLit: boolean
  ): void {
    const kMax = this.pooledLights.length;
    for (let k = 0; k < kMax; k++) {
      this.lightBestDist[k] = Infinity;
      this.lightBestIdx[k] = -1;
    }

    const candidates = this.lightCandidates;
    for (let i = 0; i < candidates.length; i++) {
      const l = candidates[i];
      const dx = l.x - focusX;
      const dz = l.z - focusZ;
      const d2 = dx * dx + dz * dz;
      if (d2 >= this.lightBestDist[kMax - 1]) continue;

      let insertAt = kMax - 1;
      while (insertAt > 0 && d2 < this.lightBestDist[insertAt - 1]) {
        this.lightBestDist[insertAt] = this.lightBestDist[insertAt - 1];
        this.lightBestIdx[insertAt] = this.lightBestIdx[insertAt - 1];
        insertAt -= 1;
      }
      this.lightBestDist[insertAt] = d2;
      this.lightBestIdx[insertAt] = i;
    }

    for (let i = 0; i < kMax; i++) {
      const slot = this.pooledLights[i];
      const candIdx = this.lightBestIdx[i];
      if (candIdx < 0) {
        slot.light.visible = false;
        slot.source = null;
        slot.assignedId = null;
        continue;
      }
      const src = candidates[candIdx];
      slot.light.visible = true;
      slot.source = src;
      slot.assignedId = src.id;
      const baseY =
        src.name === 'buoy_lantern'
          ? SEA_LEVEL_Y + 3.2
          : getElevationHeightM(this.map.getTileElevation(src.x, src.z)) + 2.6;
      slot.light.position.set(src.x, baseY, src.z);
      slot.light.color.set(src.color);
      const isFanal = src.name === 'fanal_beacon_fire';
      const bonus = isFanal && lighthouseLit ? 1.6 : 1.0;
      const flick =
        1.0 + Math.sin(elapsedSec * (src.kind === 'rune' ? 2.4 : 6.1) + i * 1.9) * src.flicker * 0.5;
      slot.light.intensity = src.intensity * 2.4 * bonus * flick;
      slot.light.distance = src.radius * (isFanal && lighthouseLit ? 1.6 : 1.25);
    }
  }

  public dispose(): void {
    this.terrainBuild.dispose();
    this.map.dispose();
    for (let i = 0; i < this.disposables.length; i++) {
      this.disposables[i].dispose();
    }
    this.disposables = [];
    this.propInstanced = null;
    this.propMat = null;
    this.propDepthMat = null;
    this.heroActor = null;
    this.boatActor = null;
  }
}
