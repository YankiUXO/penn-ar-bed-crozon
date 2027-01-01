import * as THREE from 'three';
import type { AtmosphereSample } from '../../config/atmosphere';
import { FORAGE_NODES } from '../../config/foraging';
import { NPC_PROFILES } from '../../config/npcProfiles';
import {
  SEA_HAZARDS,
  SEA_SALVAGE_NODES,
  getFogBankPosition,
  type SeaFogBankDef,
  type SeaSalvageId,
} from '../../config/seaEvents';
import {
  LORE_STELES,
  getEncounterSiteById,
  type LoreSteleId,
  type NpcId,
  type ZoneId,
} from '../../config/worldContract';
import { WORLD_SECRETS } from '../../config/worldSecrets';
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
  resolveCanonicalSalvageId,
  resolveCanonicalSecretId,
  type ParsedLightFx,
  type ParsedMapData,
  type PropAtlasEntry,
  type PropsAtlasJson,
  type TerrainBuildResult,
} from '../world/tiledLoader';
import { WorldAtmosphereFx } from './WorldAtmosphereFx';
import { WorldLivingActors, type LivingNpcRef } from './WorldLivingActors';

// ============================================================================
// PENN-AR-BED V2 — HD-2D OBLIQUE EXPLORATION WORLD SCENE
//   - Narrow-FOV oblique camera (`fov: 28°`, pitch `42°`, NO pointer-lock)
//   - Dual InstancedMesh biome props (`props_atlas` + `props_ext_atlas`) with
//     gusting wind sway, matching `customDepthMaterial`, and ordered 4x4 Bayer
//     dither occlusion fade behind buildings/trees
//   - Native 3D Breton stormy sea plane with depth-based shoreline foam,
//     dual-vortex whirlpools, and drifting hazard fog-bank cards
//   - Dynamic pooled PointLights (hero/prow lantern + hearths/forges/fanal/runes)
//     modulated by live day/night cycle (`WorldAtmosphereFx`)
//   - Animated directional 4-hero overworld sheets, waterline-anchored 4-way
//     rowboat, living NPCs, seagulls & sea shadows (`WorldLivingActors`)
// ============================================================================

export type WorldPickKind =
  | 'npc'
  | 'exit'
  | 'exit_zone'
  | 'stele'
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
  targetZoneId?: ZoneId;
  steleId?: LoreSteleId;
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

const SWAPPABLE_PROPS = new Set<string>([
  'cairn_intact',
  'spectral_cache',
  'salvage_chest',
  'sea_buoy',
]);

// Base-atlas occluders (props_ext_atlas also sets entry.occluder in JSON)
const OCCLUDER_PROP_IDS = new Set<string>([
  'tavern',
  'cottage',
  'chapel',
  'fanal',
  'oak',
  'menhir',
  'dolmen',
  'longere_slate',
  'fisherman_house_tall',
  'cottage_gable',
  'boathouse_shed',
  'wreck_hull_shelter',
  'forge_awning',
  'ruined_watchtower',
  'calvaire_breton',
  'maritime_pine',
  'gnarled_apple_tree',
  'windswept_cypress',
  'cliff_crag',
  'sea_arch',
  'sea_needle',
]);

interface CutoutShaderUniforms {
  timeUniform: { value: number };
  windStrengthUniform: { value: number };
  windDirUniform: { value: THREE.Vector2 };
  heroPosUniform: { value: THREE.Vector3 };
  heroOccludeActiveUniform: { value: number };
}

function makeCutoutAtlasShaderPatch(
  u: CutoutShaderUniforms,
  isDepth: boolean,
  cacheKey: string
) {
  return (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uTime = u.timeUniform;
    shader.uniforms.uWindStrength = u.windStrengthUniform;
    shader.uniforms.uWindDir = u.windDirUniform;
    if (!isDepth) {
      shader.uniforms.uHeroPos = u.heroPosUniform;
      shader.uniforms.uHeroOccludeActive = u.heroOccludeActiveUniform;
    }

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      attribute vec4 aUvRect;
      attribute vec4 aMeta;
      attribute float aOccluder;
      uniform float uTime;
      uniform float uWindStrength;
      uniform vec2 uWindDir;
      varying vec2 vAtlasUv;
      varying vec3 vWorldPos;
      varying float vOccluder;
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      #include <begin_vertex>
      // Pivot offset so sprite bottom-center grounds cleanly at elevationHeightM
      transformed.y -= aMeta.w;
      // Gusting coastal wind sway weighted toward top of trees/heather/clotheslines
      float swayAmp = aMeta.y * (0.35 + uWindStrength * 1.45);
      float swayWave = sin(uTime * (1.75 + uWindStrength * 1.5) + aMeta.z + transformed.y * 1.9);
      float gust = 0.65 + 0.35 * sin(uTime * 0.55 + aMeta.z * 0.7);
      float swayAmt = swayWave * gust * swayAmp * transformed.y * 0.14;
      transformed.x += swayAmt * uWindDir.x;
      transformed.z += swayAmt * uWindDir.y * 0.32;
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      /* glsl */ `
      #include <worldpos_vertex>
      vec4 wPosOcc = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wPosOcc = instanceMatrix * wPosOcc;
      #endif
      wPosOcc = modelMatrix * wPosOcc;
      vWorldPos = wPosOcc.xyz;
      vOccluder = aOccluder;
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
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform vec3 uHeroPos;
        uniform float uHeroOccludeActive;
        varying vec2 vAtlasUv;
        varying vec3 vWorldPos;
        varying float vOccluder;

        float bayer4x4(vec2 p) {
          int x = int(mod(floor(p.x), 4.0));
          int y = int(mod(floor(p.y), 4.0));
          int idx = y * 4 + x;
          float m = 0.0;
          if (idx == 0) m = 0.0; else if (idx == 1) m = 8.0; else if (idx == 2) m = 2.0; else if (idx == 3) m = 10.0;
          else if (idx == 4) m = 12.0; else if (idx == 5) m = 4.0; else if (idx == 6) m = 14.0; else if (idx == 7) m = 6.0;
          else if (idx == 8) m = 3.0; else if (idx == 9) m = 11.0; else if (idx == 10) m = 1.0; else if (idx == 11) m = 9.0;
          else if (idx == 12) m = 15.0; else if (idx == 13) m = 7.0; else if (idx == 14) m = 13.0; else m = 5.0;
          return (m + 0.5) / 16.0;
        }
        `
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <alphatest_fragment>',
        /* glsl */ `
        #include <alphatest_fragment>
        if (uHeroOccludeActive > 0.5 && vOccluder > 0.5) {
          float occDz = vWorldPos.z - uHeroPos.z;
          if (occDz > 0.6 && occDz < 10.5) {
            // Follow the exact 42° oblique camera sightline (tan(42°) ≈ 0.9004)
            float rayY = (uHeroPos.y + 1.2) + occDz * 0.9004;
            float occDx = abs(vWorldPos.x - uHeroPos.x);
            float occDy = abs(vWorldPos.y - rayY);
            if (occDx < 1.95 && occDy < 1.9) {
              float radial = length(vec2(occDx / 1.95, occDy / 1.9));
              float zFade = smoothstep(0.6, 1.8, occDz) * (1.0 - smoothstep(7.2, 10.5, occDz));
              float mask = (1.0 - smoothstep(0.42, 1.0, radial)) * zFade;
              float fadeVis = mix(1.0, 0.26, mask);
              if (bayer4x4(gl_FragCoord.xy) > fadeVis) discard;
            }
          }
        }
        `
      );
    }
    void cacheKey;
  };
}

function makeSeaShaderMaterial(
  waterMaskTex: THREE.DataTexture,
  worldW: number,
  worldH: number,
  zoneId: ZoneId
): THREE.ShaderMaterial {
  const isPenHir = zoneId === 'pen_hir';
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uVeil: { value: 0 },
      uWorldSize: { value: new THREE.Vector2(worldW, worldH) },
      uWaterMask: { value: waterMaskTex },
      uDeepColor: { value: new THREE.Color(isPenHir ? '#091924' : '#0c1e26') },
      uMidColor: { value: new THREE.Color(isPenHir ? '#143242' : '#193842') },
      uCrestColor: { value: new THREE.Color(isPenHir ? '#2d5c6e' : '#32616a') },
      uFoamColor: { value: new THREE.Color(isPenHir ? '#c4d8e0' : '#bdd2d6') },
      uFogColor: { value: new THREE.Color(isPenHir ? '#21313f' : '#26343d') },
      uFogDensity: { value: isPenHir ? 0.0092 : 0.0085 },
      uLanternPos: { value: new THREE.Vector3(70, 2, 116) },
      uLanternIntensity: { value: 1.0 },
      uWaveScale: { value: isPenHir ? 1.12 : 1.0 },
      uWhirlpools: {
        value: [
          new THREE.Vector4(0, 0, 14, 0),
          new THREE.Vector4(0, 0, 14, 0),
        ],
      },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWaveScale;
      uniform vec4 uWhirlpools[2];
      varying vec3 vWorldPos;
      varying float vWaveHeight;
      varying float vFogDepth;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float swellA = sin(worldPos.x * 0.14 + worldPos.z * 0.09 + uTime * 1.15) * 0.13;
        float swellB = cos(worldPos.x * 0.22 - worldPos.z * 0.19 - uTime * 0.88) * 0.08;
        float chop = sin(worldPos.x * 0.55 + worldPos.z * 0.42 + uTime * 2.1) * 0.025;
        float wpFlatten = 1.0;
        for (int i = 0; i < 2; i++) {
          if (uWhirlpools[i].w > 0.5) {
            float wpDist = length(worldPos.xz - uWhirlpools[i].xy);
            wpFlatten *= smoothstep(uWhirlpools[i].z * 0.45, uWhirlpools[i].z * 1.35, wpDist);
          }
        }
        float h = (swellA + swellB + chop) * uWaveScale * wpFlatten;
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
  pickTarget: WorldPickTarget | null;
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
  private readonly windStrengthUniform = { value: 0.4 };
  private readonly windDirUniform = { value: new THREE.Vector2(-0.92, 0.35) };
  private readonly heroPosUniform = { value: new THREE.Vector3(0, 0, 0) };
  private readonly heroOccludeActiveUniform = { value: 1.0 };
  private readonly cutoutUniforms: CutoutShaderUniforms;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcTmp = new THREE.Vector2();
  private readonly camTarget = new THREE.Vector3();
  private readonly camDesiredPos = new THREE.Vector3();
  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler(TILT_RAD, 0, 0);

  private readonly isPenHir: boolean;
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
  private fogCards: Array<{
    mesh: THREE.Mesh;
    baseX: number;
    baseZ: number;
    phase: number;
    radius: number;
    hazard: SeaFogBankDef | null;
  }> = [];
  private fogCardTex: THREE.CanvasTexture;

  private propInstanced: THREE.InstancedMesh | null = null;
  private propExtInstanced: THREE.InstancedMesh | null = null;
  private propUnitGeom: THREE.PlaneGeometry;
  private propMat: THREE.MeshStandardMaterial | null = null;
  private propDepthMat: THREE.MeshDepthMaterial | null = null;
  private propExtMat: THREE.MeshStandardMaterial | null = null;
  private propExtDepthMat: THREE.MeshDepthMaterial | null = null;

  private wakeMeshes: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number; x: number; z: number; yaw: number }> = [];
  private wakeSpawnAcc = 0;

  private npcVisuals: NpcVisualEntry[] = [];
  private cairnActors: Array<{ secretId: string; actor: CutoutSpriteActor; isRubble: boolean }> = [];
  private cairnAtlasEntry: { intact: PropAtlasEntry; rubble: PropAtlasEntry } | null = null;

  private spectralCacheActors = new Map<string, { actor: CutoutSpriteActor; lanternRevealRadius: number }>();
  private salvageActors = new Map<string, CutoutSpriteActor>();
  private buoyActors: CutoutSpriteActor[] = [];
  private exitBeaconGroups: Array<{
    group: THREE.Group;
    outerRing: THREE.Mesh;
    innerRing: THREE.Mesh;
    diamond: THREE.Mesh;
    baseY: number;
    phase: number;
  }> = [];
  private steleMarkers: Array<{
    steleId: LoreSteleId;
    ring: THREE.Mesh;
    ringMat: THREE.MeshBasicMaterial;
    glyph: THREE.Mesh;
    glyphMat: THREE.MeshBasicMaterial;
    baseY: number;
    phase: number;
  }> = [];
  private forageMarkers = new Map<string, THREE.Mesh>();

  private interactRing: THREE.Mesh;
  private spellRing: THREE.Mesh;
  private spellRingMat: THREE.MeshBasicMaterial;

  private atmosphereFx: WorldAtmosphereFx;
  private livingActors: WorldLivingActors;

  public readonly pickTargets: WorldPickTarget[] = [];
  private pickProxyMeshes: THREE.Mesh[] = [];
  private disposables: Array<{ dispose: () => void }> = [];
  private hoveredTargetId: string | null = null;
  private propsAtlas: PropsAtlasJson;
  private propsExtAtlas: PropsAtlasJson | null;
  private propsAtlasTex: THREE.Texture;
  private disposed = false;

  private constructor(
    map: ParsedMapData,
    tilesAlbedoTex: THREE.Texture,
    tilesNormalTex: THREE.Texture,
    propsAtlas: PropsAtlasJson,
    propsAtlasTex: THREE.Texture,
    propsNormalTex: THREE.Texture,
    propsExtAtlas: PropsAtlasJson | null,
    propsExtAtlasTex: THREE.Texture | null,
    propsExtNormalTex: THREE.Texture | null,
    fxSheetTex: THREE.Texture | null,
    quality: GraphicsQuality
  ) {
    this.map = map;
    this.isPenHir = map.zoneId === 'pen_hir';
    this.propsAtlas = propsAtlas;
    this.propsExtAtlas = propsExtAtlas;
    this.propsAtlasTex = propsAtlasTex;
    this.cutoutUniforms = {
      timeUniform: this.timeUniform,
      windStrengthUniform: this.windStrengthUniform,
      windDirUniform: this.windDirUniform,
      heroPosUniform: this.heroPosUniform,
      heroOccludeActiveUniform: this.heroOccludeActiveUniform,
    };

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.isPenHir ? '#8699a4' : '#92a7b2');
    this.scene.fog = new THREE.FogExp2(
      this.isPenHir ? '#8699a4' : '#92a7b2',
      this.isPenHir ? 0.0052 : 0.0044
    );

    this.camera = new THREE.PerspectiveCamera(28, 16 / 9, 1.0, 420);
    this.tmpQuat.setFromEuler(this.tmpEuler);

    // Lighting (driven dynamically each frame by WorldAtmosphereFx)
    this.hemiLight = new THREE.HemisphereLight('#bdd0da', '#58645c', 1.05);
    this.scene.add(this.hemiLight);

    this.moonLight = new THREE.DirectionalLight('#eef3f6', 1.45);
    this.moonLight.position.set(60, 68, 86);
    this.moonLight.castShadow = true;
    const shadowSize = quality === 'low' ? 1024 : 2048;
    this.moonLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.moonLight.shadow.camera.near = 10;
    this.moonLight.shadow.camera.far = 210;
    const half = 50;
    this.moonLight.shadow.camera.left = -half;
    this.moonLight.shadow.camera.right = half;
    this.moonLight.shadow.camera.top = half;
    this.moonLight.shadow.camera.bottom = -half;
    this.moonLight.shadow.bias = -0.0007;
    this.moonLight.shadow.normalBias = 0.03;
    this.scene.add(this.moonLight);
    this.scene.add(this.moonLight.target);

    // Hero / Prow Lantern PointLight (scaled dynamically by lanternOil & nightFactor)
    this.heroLantern = new THREE.PointLight('#ffb652', 2.4, 24, 1.45);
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

    // Terrain + stepped granite cliff skirts + rain wetness shader
    this.terrainBuild = buildMapTerrainGroup(map, tilesAlbedoTex, tilesNormalTex);
    this.scene.add(this.terrainBuild.group);

    // Native 3D Breton sea plane expanded cleanly beneath 360° horizon rings
    const seaGeom = new THREE.PlaneGeometry(map.widthM + 160, map.heightM + 160, 100, 100);
    seaGeom.rotateX(-Math.PI / 2);
    this.seaMat = makeSeaShaderMaterial(map.waterMaskTexture, map.widthM, map.heightM, map.zoneId);
    this.seaMesh = new THREE.Mesh(seaGeom, this.seaMat);
    this.seaMesh.position.set(map.widthM * 0.5, SEA_LEVEL_Y, map.heightM * 0.5);
    this.seaMesh.receiveShadow = true;
    this.seaMesh.name = 'breton_stormy_sea';
    this.scene.add(this.seaMesh);
    this.disposables.push(seaGeom, this.seaMat);

    // Whirlpools & Drifting gameplay fog-bank hazards
    this.fogCardTex = makeFogCardTexture();
    this.disposables.push(this.fogCardTex);
    this.buildSeaHazards();

    // Unit bottom-center quad for InstancedMesh & dynamic cutouts
    this.propUnitGeom = new THREE.PlaneGeometry(1, 1);
    this.propUnitGeom.translate(0, 0.5, 0);
    this.disposables.push(this.propUnitGeom);

    this.buildInstancedProps(propsAtlas, propsAtlasTex, propsNormalTex, 'base');
    if (propsExtAtlas && propsExtAtlasTex && propsExtNormalTex) {
      this.buildInstancedProps(propsExtAtlas, propsExtAtlasTex, propsExtNormalTex, 'ext');
    }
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

    // Living Atmosphere & Weather FX (day/night cycle, rain, mist, horizon, fires, windows, smoke, beams, surf)
    this.atmosphereFx = new WorldAtmosphereFx({
      scene: this.scene,
      map: this.map,
      terrainBuild: this.terrainBuild,
      hemiLight: this.hemiLight,
      dirLight: this.moonLight,
      seaMat: this.seaMat,
      fxSheetTex,
      getAtlasEntry: (propId) => this.getAtlasEntry(propId),
      quality,
    });

    // Living Actors & Wildlife (4-hero directional sheets, waterline-locked boat, NPCs, gulls, sea shadows)
    this.livingActors = new WorldLivingActors({
      scene: this.scene,
      map: this.map,
      fxSheetTex,
      getAtlasEntry: (propId) => this.getAtlasEntry(propId),
    });

    // Snap camera immediately to hero or boat position (preserving valid saved/fast-travel coords)
    this.camera.fov = 28;
    this.camera.updateProjectionMatrix();
    const sp =
      map.findFirstGameplayObject('spawn') ??
      map.getGameplayObjectByName('spawn_ker_ys') ??
      map.getGameplayObjectByName('spawn_pen_hir');
    const keepPlayerPos = map.isWalkableFoot(runtimeState.player.x, runtimeState.player.z);
    const sx = keepPlayerPos ? runtimeState.player.x : sp ? sp.x : runtimeState.player.x;
    const sz = keepPlayerPos ? runtimeState.player.z : sp ? sp.z : runtimeState.player.z;
    const sy = map.getSampledHeightM(sx, sz);
    runtimeState.player.x = sx;
    runtimeState.player.z = sz;
    runtimeState.player.y = sy;

    const isBoatMode = useGameStore.getState().mode === 'EXPLORATION_BOAT';
    const fx = isBoatMode ? runtimeState.boat.x : sx;
    const fz = isBoatMode ? runtimeState.boat.z : sz - 2.0;
    const fy = isBoatMode ? SEA_LEVEL_Y + 0.5 : sy;
    const dist = isBoatMode ? 50 : 44;
    this.camTarget.set(fx, fy + 1.2, fz);
    this.camera.position.set(
      fx,
      fy + 1.2 + Math.sin(CAMERA_PITCH_RAD) * dist,
      fz + Math.cos(CAMERA_PITCH_RAD) * dist
    );
    this.camera.lookAt(this.camTarget);
  }

  public static async create(
    map: ParsedMapData,
    quality: GraphicsQuality
  ): Promise<Hd2dWorldScene> {
    const [
      tilesAlbedoTex,
      tilesNormalTex,
      propsAtlas,
      propsAtlasTex,
      propsNormalTex,
      propsExtAtlas,
      propsExtAtlasTex,
      propsExtNormalTex,
      fxSheetTex,
    ] = await Promise.all([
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
      assetCache
        .loadJson<PropsAtlasJson>('biomes/crozon_coast/props_ext_atlas.json')
        .catch(() => null),
      assetCache
        .loadTexture('biomes/crozon_coast/props_ext_atlas.webp', {
          colorKind: 'srgb',
          anisotropy: 4,
          pin: true,
        })
        .catch(() => null),
      assetCache
        .loadTexture('biomes/crozon_coast/props_ext_normal.webp', {
          colorKind: 'linear',
          anisotropy: 4,
          pin: true,
        })
        .catch(() => null),
      assetCache
        .loadTexture('biomes/crozon_coast/fx_anim_sheet.webp', {
          colorKind: 'srgb',
          pin: true,
        })
        .catch(() => null),
    ]);

    const world = new Hd2dWorldScene(
      map,
      tilesAlbedoTex,
      tilesNormalTex,
      propsAtlas,
      propsAtlasTex,
      propsNormalTex,
      propsExtAtlas,
      propsExtAtlasTex,
      propsExtNormalTex,
      fxSheetTex,
      quality
    );
    await world.loadDynamicTokens();
    return world;
  }

  private buildSeaHazards(): void {
    // Whirlpools from TMJ lights_fx + zone-filtered SEA_HAZARDS fallback
    const wpGeom = new THREE.PlaneGeometry(1, 1);
    wpGeom.rotateX(-Math.PI / 2);
    this.disposables.push(wpGeom);

    const zoneHazards = SEA_HAZARDS.filter((h) => h.zoneId === this.map.zoneId);
    const wpUniforms = this.seaMat.uniforms.uWhirlpools.value as THREE.Vector4[];
    wpUniforms[0].set(0, 0, 14, 0);
    wpUniforms[1].set(0, 0, 14, 0);

    const wpList = this.map.lightsFx.filter((l) => l.kind === 'whirlpool');
    if (wpList.length > 0) {
      wpList.forEach((wp, idx) => {
        const radius = Math.max(12, wp.radius);
        if (idx < 2) {
          wpUniforms[idx].set(wp.x, wp.z, radius, 1);
        }
        const matchedHazard = zoneHazards.find((h) => h.kind === 'whirlpool' && h.id === wp.name);
        const spinDir =
          matchedHazard && matchedHazard.kind === 'whirlpool'
            ? matchedHazard.spinDir
            : idx % 2 === 0
              ? 1
              : -1;
        const mat = makeWhirlpoolMaterial();
        const mesh = new THREE.Mesh(wpGeom, mat);
        const diam = Math.max(12, wp.radius * 2);
        mesh.scale.set(diam, 1, diam);
        mesh.position.set(wp.x, SEA_LEVEL_Y + 0.14, wp.z);
        mesh.renderOrder = 5;
        this.scene.add(mesh);
        this.whirlpoolMeshes.push({ mesh, mat, spinDir });
        this.disposables.push(mat);
      });
    } else {
      let slot = 0;
      for (const h of zoneHazards) {
        if (h.kind !== 'whirlpool') continue;
        if (slot < 2) {
          wpUniforms[slot].set(h.x, h.z, h.radius, 1);
          slot += 1;
        }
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

    // Drifting layered fog-bank cards strictly bound to zone fog hazards
    const fogGeom = new THREE.PlaneGeometry(1, 1);
    this.disposables.push(fogGeom);
    const zoneFogHazards = zoneHazards.filter((h): h is SeaFogBankDef => h.kind === 'fog_bank');
    const fogFx = this.map.lightsFx.filter((l) => l.kind === 'fog_bank');
    for (const fb of fogFx) {
      const matchedFog =
        zoneFogHazards.find((h) => h.id === fb.name) ?? zoneFogHazards[0] ?? null;
      for (let layer = 0; layer < 4; layer++) {
        const mat = new THREE.MeshBasicMaterial({
          map: this.fogCardTex,
          color: this.isPenHir ? '#86a2b4' : '#8ca5af',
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
          hazard: matchedFog,
        });
        this.disposables.push(mat);
      }
    }
  }

  private getAtlasEntry(propId: string): PropAtlasEntry | null {
    const raw = this.propsAtlas[propId];
    if (raw && typeof raw !== 'string') return raw;
    const ext = this.propsExtAtlas?.[propId];
    if (ext && typeof ext !== 'string') return ext;
    return null;
  }

  private buildInstancedProps(
    atlas: PropsAtlasJson,
    propsAtlasTex: THREE.Texture,
    propsNormalTex: THREE.Texture,
    atlasKind: 'base' | 'ext'
  ): void {
    const staticProps = this.map.props.filter((p) => {
      if (SWAPPABLE_PROPS.has(p.propId)) return false;
      const inBase = Boolean(this.propsAtlas[p.propId] && typeof this.propsAtlas[p.propId] !== 'string');
      if (atlasKind === 'base') return inBase;
      if (inBase) return false;
      const extEntry = atlas[p.propId];
      return Boolean(extEntry && typeof extEntry !== 'string');
    });
    if (staticProps.length === 0) return;

    const count = staticProps.length;
    const geom = this.propUnitGeom.clone();
    const uvRects = new Float32Array(count * 4);
    const metas = new Float32Array(count * 4);
    const occluders = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const p = staticProps[i];
      const entry = atlas[p.propId] as PropAtlasEntry;
      uvRects[i * 4 + 0] = entry.uv[0];
      uvRects[i * 4 + 1] = entry.uv[1];
      uvRects[i * 4 + 2] = entry.uv[2];
      uvRects[i * 4 + 3] = entry.uv[3];

      const pivotShift = (1.0 - entry.pivotY) * entry.sizeM[1] * p.scale * 0.5;
      metas[i * 4 + 0] = p.flipX ? 1.0 : 0.0;
      metas[i * 4 + 1] = entry.sway;
      metas[i * 4 + 2] = (i * 1.73 + (atlasKind === 'ext' ? 2.1 : 0)) % (Math.PI * 2);
      metas[i * 4 + 3] = pivotShift;
      occluders[i] = entry.occluder || OCCLUDER_PROP_IDS.has(p.propId) ? 1.0 : 0.0;
    }

    geom.setAttribute('aUvRect', new THREE.InstancedBufferAttribute(uvRects, 4));
    geom.setAttribute('aMeta', new THREE.InstancedBufferAttribute(metas, 4));
    geom.setAttribute('aOccluder', new THREE.InstancedBufferAttribute(occluders, 1));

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
    mat.customProgramCacheKey = () => 'hd2d-instanced-prop-v4';
    mat.onBeforeCompile = makeCutoutAtlasShaderPatch(
      this.cutoutUniforms,
      false,
      'hd2d-prop-color-v4'
    );

    const depthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: propsAtlasTex,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    depthMat.customProgramCacheKey = () => 'hd2d-instanced-prop-depth-v4';
    depthMat.onBeforeCompile = makeCutoutAtlasShaderPatch(
      this.cutoutUniforms,
      true,
      'hd2d-prop-depth-v4'
    );

    const inst = new THREE.InstancedMesh(geom, mat, count);
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.customDepthMaterial = depthMat;
    inst.name =
      atlasKind === 'base'
        ? 'hd2d_biome_props_instanced'
        : 'hd2d_biome_props_ext_instanced';

    for (let i = 0; i < count; i++) {
      const p = staticProps[i];
      const entry = atlas[p.propId] as PropAtlasEntry;
      this.tmpPos.set(p.x, p.y - 0.04, p.z);
      this.tmpScale.set(entry.sizeM[0] * p.scale, entry.sizeM[1] * p.scale, 1);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      inst.setMatrixAt(i, this.tmpMatrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();

    this.scene.add(inst);
    if (atlasKind === 'base') {
      this.propInstanced = inst;
      this.propMat = mat;
      this.propDepthMat = depthMat;
    } else {
      this.propExtInstanced = inst;
      this.propExtMat = mat;
      this.propExtDepthMat = depthMat;
    }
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
    const occAttr = new Float32Array(4);
    for (let i = 0; i < 4; i++) {
      uvAttr[i * 4 + 0] = entry.uv[0];
      uvAttr[i * 4 + 1] = entry.uv[1];
      uvAttr[i * 4 + 2] = entry.uv[2];
      uvAttr[i * 4 + 3] = entry.uv[3];
      metaAttr[i * 4 + 0] = flipX ? 1 : 0;
      metaAttr[i * 4 + 1] = entry.sway;
      metaAttr[i * 4 + 2] = (x * 0.13 + z * 0.19) % 6.28;
      metaAttr[i * 4 + 3] = (1 - entry.pivotY) * entry.sizeM[1] * scale * 0.5;
      occAttr[i] = 0.0;
    }
    geom.setAttribute('aUvRect', new THREE.BufferAttribute(uvAttr, 4));
    geom.setAttribute('aMeta', new THREE.BufferAttribute(metaAttr, 4));
    geom.setAttribute('aOccluder', new THREE.BufferAttribute(occAttr, 1));

    const mat = new THREE.MeshStandardMaterial({
      map: this.propsAtlasTex,
      alphaTest: 0.5,
      depthWrite: true,
      transparent: false,
      roughness: 0.88,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    mat.customProgramCacheKey = () => 'hd2d-single-atlas-prop-v4';
    mat.onBeforeCompile = makeCutoutAtlasShaderPatch(
      this.cutoutUniforms,
      false,
      'hd2d-sprop-c-v4'
    );

    const depthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: this.propsAtlasTex,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    depthMat.customProgramCacheKey = () => 'hd2d-single-atlas-prop-depth-v4';
    depthMat.onBeforeCompile = makeCutoutAtlasShaderPatch(
      this.cutoutUniforms,
      true,
      'hd2d-sprop-d-v4'
    );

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
    const zoneForageNodes = FORAGE_NODES.filter((f) => f.zoneId === this.map.zoneId);
    const zoneSalvageNodes = SEA_SALVAGE_NODES.filter((s) => s.zoneId === this.map.zoneId);
    const zoneSecrets = WORLD_SECRETS.filter((s) => s.zoneId === this.map.zoneId);

    const findNearestGameplayId = (
      px: number,
      pz: number,
      type: 'secret' | 'salvage',
      predicate?: (name: string, props: Record<string, string | number | boolean>) => boolean
    ): string | null => {
      let best: string | null = null;
      let bestD = Infinity;
      for (const o of this.map.gameplayObjects) {
        if (o.type !== type) continue;
        if (predicate && !predicate(o.name, o.properties)) continue;
        const d = Math.hypot(o.x - px, o.z - pz);
        if (d < bestD) {
          bestD = d;
          best =
            type === 'secret'
              ? resolveCanonicalSecretId(
                  o.name,
                  typeof o.properties.secretId === 'string' ? o.properties.secretId : undefined
                )
              : resolveCanonicalSalvageId(
                  o.name,
                  typeof o.properties.salvageId === 'string' ? o.properties.salvageId : undefined
                );
        }
      }
      return best;
    };

    // 1. Dynamic swappable props (`cairn_intact`, `spectral_cache`, `salvage_chest`, `sea_buoy`)
    const intactEntry = this.getAtlasEntry('cairn_intact');
    const rubbleEntry = this.getAtlasEntry('cairn_rubble');
    if (intactEntry && rubbleEntry) {
      this.cairnAtlasEntry = { intact: intactEntry, rubble: rubbleEntry };
    }

    for (const p of this.map.props) {
      if (p.propId === 'cairn_intact') {
        const actor = this.createAtlasPropActor('cairn_intact', p.x, p.y, p.z, p.scale, p.flipX);
        if (actor) {
          const matchedId =
            findNearestGameplayId(p.x, p.z, 'secret', (name, props) => {
              const sid = resolveCanonicalSecretId(
                name,
                typeof props.secretId === 'string' ? props.secretId : undefined
              );
              return sid.includes('cairn');
            }) ??
            zoneSecrets.find((s) => s.kind === 'fractured_cairn')?.id ??
            p.name;
          this.cairnActors.push({ secretId: matchedId, actor, isRubble: false });
        }
      } else if (p.propId === 'spectral_cache') {
        const actor = this.createAtlasPropActor('spectral_cache', p.x, p.y, p.z, p.scale, p.flipX);
        if (actor) {
          actor.mesh.visible = false;
          const matchedId =
            findNearestGameplayId(p.x, p.z, 'secret', (name, props) => {
              const sid = resolveCanonicalSecretId(
                name,
                typeof props.secretId === 'string' ? props.secretId : undefined
              );
              return sid.includes('spectral_cache');
            }) ??
            zoneSecrets.find((s) => s.kind === 'spectral_cache')?.id ??
            p.name;
          const sDef = zoneSecrets.find((s) => s.id === matchedId);
          this.spectralCacheActors.set(matchedId, {
            actor,
            lanternRevealRadius: sDef?.kind === 'spectral_cache' ? sDef.lanternRevealRadius : 14.5,
          });
        }
      } else if (p.propId === 'salvage_chest') {
        const actor = this.createAtlasPropActor('salvage_chest', p.x, p.y, p.z, p.scale, p.flipX);
        if (actor) {
          const matchedId =
            findNearestGameplayId(p.x, p.z, 'salvage') ??
            zoneSalvageNodes[0]?.id ??
            resolveCanonicalSalvageId(p.name);
          this.salvageActors.set(matchedId, actor);
        }
      } else if (p.propId === 'sea_buoy') {
        const actor = this.createAtlasPropActor('sea_buoy', p.x, p.y, p.z, p.scale, p.flipX);
        if (actor) this.buoyActors.push(actor);
      }
    }

    // Subtle thin muted ring markers for unharvested forage nodes
    const forageGeom = new THREE.RingGeometry(0.62, 0.70, 12);
    forageGeom.rotateX(-Math.PI / 2);
    this.disposables.push(forageGeom);

    // Shared geometries for exit_zone beacon buoy & stele runic shimmer
    const beaconOuterGeom = new THREE.RingGeometry(2.3, 2.65, 16);
    beaconOuterGeom.rotateX(-Math.PI / 2);
    const beaconInnerGeom = new THREE.RingGeometry(1.15, 1.45, 12);
    beaconInnerGeom.rotateX(-Math.PI / 2);
    const beaconDiamondGeom = new THREE.OctahedronGeometry(0.62, 0);
    beaconDiamondGeom.scale(0.85, 1.5, 0.85);
    const steleRingGeom = new THREE.RingGeometry(1.25, 1.45, 12);
    steleRingGeom.rotateX(-Math.PI / 2);
    const steleGlyphGeom = new THREE.PlaneGeometry(0.75, 1.1);
    this.disposables.push(
      beaconOuterGeom,
      beaconInnerGeom,
      beaconDiamondGeom,
      steleRingGeom,
      steleGlyphGeom
    );

    const pickGeom = new THREE.CylinderGeometry(1.8, 1.8, 4.4, 8);
    pickGeom.translate(0, 2.2, 0);
    const pickMat = new THREE.MeshBasicMaterial({ visible: false });
    this.disposables.push(pickGeom, pickMat);

    const addPick = (info: Omit<WorldPickTarget, 'pickMesh'>) => {
      const proxy = new THREE.Mesh(pickGeom, pickMat);
      const rScale = Math.max(0.95, Math.min(2.8, info.interactRadius * 0.42));
      proxy.scale.set(
        rScale,
        info.kind === 'exit' || info.kind === 'exit_zone' ? 1.5 : 1.0,
        rScale
      );
      proxy.position.set(info.x, info.y, info.z);
      proxy.userData.pickTargetId = info.id;
      this.scene.add(proxy);
      this.pickProxyMeshes.push(proxy);
      this.pickTargets.push({ ...info, pickMesh: proxy });
    };

    for (const o of this.map.gameplayObjects) {
      const isWaterObject =
        o.type === 'salvage' ||
        o.type === 'hazard' ||
        o.type === 'fog_bank' ||
        o.type === 'exit_zone' ||
        o.name === 'sea_guardian_buoy' ||
        o.properties.plateId === 'sea_battle';
      const y = isWaterObject ? SEA_LEVEL_Y : this.map.getHeightM(o.x, o.z);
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
      } else if (o.type === 'exit_zone' && typeof o.properties.target === 'string') {
        const targetZoneId = o.properties.target as ZoneId;
        const beaconGroup = new THREE.Group();
        beaconGroup.position.set(o.x, SEA_LEVEL_Y + 0.16, o.z);

        const outerMat = new THREE.MeshBasicMaterial({
          color: '#f2b84b',
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const innerMat = new THREE.MeshBasicMaterial({
          color: '#5bf2eb',
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const diamondMat = new THREE.MeshBasicMaterial({
          color: '#ffd278',
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
        });
        const outerRing = new THREE.Mesh(beaconOuterGeom, outerMat);
        outerRing.renderOrder = 7;
        const innerRing = new THREE.Mesh(beaconInnerGeom, innerMat);
        innerRing.position.y = 0.04;
        innerRing.renderOrder = 7;
        const diamond = new THREE.Mesh(beaconDiamondGeom, diamondMat);
        diamond.position.y = 2.05;
        diamond.renderOrder = 9;
        beaconGroup.add(outerRing, innerRing, diamond);
        this.scene.add(beaconGroup);
        this.exitBeaconGroups.push({
          group: beaconGroup,
          outerRing,
          innerRing,
          diamond,
          baseY: SEA_LEVEL_Y + 0.16,
          phase: (o.x * 0.11 + o.z * 0.07) % (Math.PI * 2),
        });
        this.disposables.push(outerMat, innerMat, diamondMat);

        addPick({
          id: `exit_zone:${o.name}`,
          kind: 'exit_zone',
          name: o.name,
          label: labelProp ?? 'Cap vers la Rade de Crozon',
          x: o.x,
          y: SEA_LEVEL_Y,
          z: o.z,
          interactRadius: 11.5,
          targetZoneId,
          target: o.properties.target,
        });
      } else if (o.type === 'stele') {
        const steleId = String(o.properties.steleId ?? o.name) as LoreSteleId;
        const steleDef = LORE_STELES.find((st) => st.id === steleId);
        const sRingMat = new THREE.MeshBasicMaterial({
          color: '#5bf2eb',
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const sRing = new THREE.Mesh(steleRingGeom, sRingMat);
        sRing.position.set(o.x, y + 0.11, o.z);
        sRing.renderOrder = 6;
        this.scene.add(sRing);

        const sGlyphMat = new THREE.MeshBasicMaterial({
          color: '#7bf7f0',
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const sGlyph = new THREE.Mesh(steleGlyphGeom, sGlyphMat);
        sGlyph.position.set(o.x, y + 2.35, o.z);
        sGlyph.rotation.z = Math.PI / 4;
        sGlyph.rotation.x = TILT_RAD * 0.4;
        sGlyph.scale.set(0.45, 0.45, 1);
        sGlyph.renderOrder = 9;
        this.scene.add(sGlyph);
        this.steleMarkers.push({
          steleId,
          ring: sRing,
          ringMat: sRingMat,
          glyph: sGlyph,
          glyphMat: sGlyphMat,
          baseY: y + 2.35,
          phase: (o.x * 0.19 + o.z * 0.13) % (Math.PI * 2),
        });
        this.disposables.push(sRingMat, sGlyphMat);

        addPick({
          id: `stele:${steleId}`,
          kind: 'stele',
          name: o.name,
          label: labelProp ?? steleDef?.title ?? 'Stèle ancienne',
          x: o.x,
          y,
          z: o.z,
          interactRadius: 7.0,
          steleId,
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
        const def = zoneForageNodes.find((f) => f.id === forageId);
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
        const secretDef = zoneSecrets.find((s) => s.id === secretId);
        addPick({
          id: `secret:${secretId}`,
          kind: 'secret',
          name: o.name,
          label:
            labelProp ??
            secretDef?.title ??
            (secretId.includes('cairn') ? 'Cairn Fendu [R]' : 'Cache Spectrale'),
          x: o.x,
          y,
          z: o.z,
          interactRadius: 6.8,
          secretId,
        });
      } else if (o.type === 'salvage') {
        const salvageId = resolveCanonicalSalvageId(
          o.name,
          typeof o.properties.salvageId === 'string' ? o.properties.salvageId : undefined
        );
        const salvageDef = zoneSalvageNodes.find((s) => s.id === salvageId);
        addPick({
          id: `salvage:${salvageId}`,
          kind: 'salvage',
          name: o.name,
          label: labelProp ?? salvageDef?.title ?? 'Coffre du Banc de Brume',
          x: o.x,
          y: SEA_LEVEL_Y,
          z: o.z,
          interactRadius: 9.0,
          salvageId,
        });
      } else if (o.type === 'encounter') {
        const encounterId =
          typeof o.properties.encounterId === 'string'
            ? o.properties.encounterId
            : typeof o.properties.encounter === 'string'
              ? o.properties.encounter
              : o.name;
        const siteDef = getEncounterSiteById(encounterId);
        const label =
          labelProp ??
          siteDef?.name ??
          (encounterId === 'boss_sonneur'
            ? "Le Sonneur Englouti d'Ys"
            : encounterId === 'sea_guardian'
              ? "Bouée-Cloche d'Ys"
              : 'Escarmouche du Dolmen');
        const resolvedPlateId =
          typeof o.properties.plateId === 'string'
            ? o.properties.plateId
            : siteDef?.plateId ?? 'dolmen_combat';
        addPick({
          id: `encounter:${encounterId}`,
          kind: 'encounter',
          name: o.name,
          label,
          x: o.x,
          y,
          z: o.z,
          interactRadius: resolvedPlateId === 'sea_battle' ? 10.5 : 8.0,
          encounterId,
          plateId: resolvedPlateId,
        });
      } else if (o.type === 'plate' && typeof o.properties.plateId === 'string') {
        addPick({
          id: `plate:${o.properties.plateId}`,
          kind: 'plate',
          name: o.name,
          label: labelProp ?? 'Grand Menhir Runique',
          x: o.x,
          y,
          z: o.z,
          interactRadius: 8.5,
          plateId: o.properties.plateId,
        });
      } else if (o.type === 'vista' && typeof o.properties.plateId === 'string') {
        const vistaLabel =
          labelProp ??
          (o.properties.plateId === 'cove_boat'
            ? 'Point de vue · Anse'
            : o.properties.plateId === 'pen_hir_cliffs'
              ? 'Point de vue · Pen-Hir'
              : 'Point de vue · Falaise');
        addPick({
          id: `vista:${o.properties.plateId}`,
          kind: 'vista',
          name: o.name,
          label: vistaLabel,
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
          label: labelProp ?? (o.properties.service === 'forge' ? "Forge d'Erwan" : 'Service'),
          x: o.x,
          y,
          z: o.z,
          interactRadius: 6.5,
          service: typeof o.properties.service === 'string' ? o.properties.service : 'forge',
          npcId: typeof o.properties.npcId === 'string' ? (o.properties.npcId as NpcId) : undefined,
        });
      }
    }

    // Ensure boat rests on navigable water inside this map
    const boatStartObj =
      this.map.findFirstGameplayObject('boat_spawn') ??
      this.map.getGameplayObjectByName('boat_start') ??
      this.map.getGameplayObjectByName('boat_start_pen_hir');
    if (boatStartObj && !this.map.isNavigableBoat(runtimeState.boat.x, runtimeState.boat.z)) {
      runtimeState.boat.x = boatStartObj.x;
      runtimeState.boat.z = boatStartObj.z;
      runtimeState.boat.y = SEA_LEVEL_Y;
    } else if (boatStartObj && useGameStore.getState().mode !== 'EXPLORATION_BOAT') {
      runtimeState.boat.x = boatStartObj.x;
      runtimeState.boat.z = boatStartObj.z;
      runtimeState.boat.y = SEA_LEVEL_Y;
    }

    // Subtle thin rune marker ring on encounter/ritual spots
    const runeDiscGeom = new THREE.RingGeometry(1.75, 1.88, 16);
    runeDiscGeom.rotateX(-Math.PI / 2);
    this.disposables.push(runeDiscGeom);
    for (const t of this.pickTargets) {
      if (t.kind === 'encounter' || t.kind === 'plate') {
        const site = t.encounterId ? getEncounterSiteById(t.encounterId) : undefined;
        const isBoss =
          t.encounterId === 'boss_sonneur' ||
          site?.tier === 'boss' ||
          site?.tier === 'shrine';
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
  }

  private async loadDynamicTokens(): Promise<void> {
    // Derive zone NPCs strictly from map.gameplayObjects (zero hardcoded Crozon list!)
    const npcPicks = this.pickTargets.filter(
      (t): t is WorldPickTarget & { npcId: NpcId } => t.kind === 'npc' && Boolean(t.npcId)
    );

    const [, ...npcTexList] = await Promise.all([
      this.livingActors.loadHeroAndBoat(),
      ...npcPicks.map((pick) =>
        assetCache
          .loadTexture(`npcs/${pick.npcId}/token.webp`, { colorKind: 'srgb', pin: true })
          .catch(() => null)
      ),
    ]);

    if (this.disposed) return;

    const livingNpcRefs: LivingNpcRef[] = [];

    // Spawn all outdoor NPCs present in this TMJ map with live roast-available badge sprites
    for (let i = 0; i < npcPicks.length; i++) {
      const pick = npcPicks[i];
      const tex = npcTexList[i];
      if (!tex) continue;

      const actor = this.createTokenActor(tex, pick.x, pick.y, pick.z, 1.75, 2.35, true);
      actor.mesh.name = `npc_token_${pick.npcId}`;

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

      const nv: NpcVisualEntry = {
        npcId: pick.npcId,
        actor,
        badgeSprite: badge,
        badgeReadyTex: readyTex,
        badgeDoneTex: doneTex,
        badgeActiveTex: 'ready',
        pickTarget: pick,
        x: pick.x,
        z: pick.z,
        y: pick.y,
      };
      this.npcVisuals.push(nv);
      livingNpcRefs.push({
        npcId: pick.npcId,
        actor: nv.actor,
        badgeSprite: badge,
        pickTarget: pick,
        x: pick.x,
        y: pick.y,
        z: pick.z,
      });
    }

    this.livingActors.registerNpcs(livingNpcRefs);
  }

  public notifyThunder(): void {
    this.atmosphereFx.notifyThunder();
  }

  public triggerRowStroke(): void {
    this.livingActors.triggerRowStroke();
  }

  public getLastAtmosphereSample(): AtmosphereSample {
    return this.atmosphereFx.getLastSample();
  }

  public getTelemetry(): { heroAnimRow: number; heroAnimCol: number; boatAnimRow: number } {
    return this.livingActors.getTelemetry();
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.atmosphereFx.setGraphicsQuality(quality);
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
    const first = this.cairnActors[0];
    if (!first) return null;
    return { x: first.actor.mesh.position.x, z: first.actor.mesh.position.z };
  }

  private swapCairnToRubble(entry: {
    secretId: string;
    actor: CutoutSpriteActor;
    isRubble: boolean;
  }): void {
    if (entry.isRubble || !this.cairnAtlasEntry) return;
    entry.isRubble = true;
    const uvAttr = entry.actor.mesh.geometry.getAttribute('aUvRect') as THREE.BufferAttribute;
    const r = this.cairnAtlasEntry.rubble;
    for (let i = 0; i < 4; i++) {
      uvAttr.setXYZW(i, r.uv[0], r.uv[1], r.uv[2], r.uv[3]);
    }
    uvAttr.needsUpdate = true;
    entry.actor.mesh.scale.set(r.sizeM[0], r.sizeM[1], 1);
  }

  public update(dt: number, elapsedSec: number, activePromptTargetId: string | null): void {
    const store = useGameStore.getState();
    const isBoat = store.mode === 'EXPLORATION_BOAT';
    const veilNorm = Math.max(0, Math.min(1, store.veilPressure / 100));
    const oilRatio = store.lanternOn ? Math.max(0, Math.min(1, store.lanternOil / 100)) : 0;
    this.timeUniform.value = elapsedSec;

    const focusX = isBoat ? runtimeState.boat.x : runtimeState.player.x;
    const focusZ = isBoat ? runtimeState.boat.z : runtimeState.player.z;
    const focusY = isBoat ? SEA_LEVEL_Y + 0.5 : runtimeState.player.y;

    // 1. Live day/night cycle, weather lighting, rain, mist, horizon, fires, windows, smoke, beams & surf
    const atmo = this.atmosphereFx.update(
      dt,
      elapsedSec,
      this.camTarget.x,
      this.camTarget.y - 1.15,
      this.camTarget.z,
      veilNorm,
      oilRatio,
      store.havreUpgrades.lighthouseLit
    );

    // 2. Push live wind & hero occlusion uniforms to instanced cutout props
    this.windStrengthUniform.value = atmo.windStrength;
    this.heroPosUniform.value.set(
      runtimeState.player.x,
      runtimeState.player.y,
      runtimeState.player.z
    );
    this.heroOccludeActiveUniform.value = isBoat ? 0.0 : 1.0;

    // 3. Living hero directional sprite, waterline-anchored boat, NPC craft/strolls, seagulls & sea shadows
    this.livingActors.update(dt, elapsedSec, isBoat, atmo);

    // 4. Boat wake chevrons
    if (isBoat) {
      const b = runtimeState.boat;
      const speed = Math.hypot(b.vx, b.vz);
      if (speed > 1.2) {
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

    // 5. Hero / Prow Lantern dynamic light scaled by `lanternOil` & nightFactor
    const flicker = 1.0 + Math.sin(elapsedSec * 7.3) * 0.06 + Math.cos(elapsedSec * 12.1) * 0.03;
    const nightBoost = 0.52 + atmo.nightFactor * 0.88;
    this.heroLantern.position.set(focusX, focusY + (isBoat ? 2.6 : 2.3), focusZ + 0.8);
    this.heroLantern.intensity = oilRatio > 0 ? (1.5 + oilRatio * 2.8) * nightBoost * flicker : 0;
    this.heroLantern.distance = 8 + oilRatio * 20;

    // 6. Assign pooled dynamic PointLights to 8 nearest TMJ lights_fx (modulated by day/night glow)
    this.updatePooledLights(
      focusX,
      focusZ,
      elapsedSec,
      store.havreUpgrades.lighthouseLit,
      atmo.windowGlow
    );

    // 7. Sea shader time & lantern glint, whirlpool rotation & zone-linked drifting fog-bank hazards
    this.seaMat.uniforms.uTime.value = elapsedSec;
    this.seaMat.uniforms.uLanternPos.value.copy(this.heroLantern.position);
    this.seaMat.uniforms.uLanternIntensity.value = oilRatio * flicker * (0.45 + atmo.windowGlow * 0.95);

    for (let i = 0; i < this.whirlpoolMeshes.length; i++) {
      const wp = this.whirlpoolMeshes[i];
      wp.mat.uniforms.uTime.value = elapsedSec;
      wp.mesh.rotation.y += dt * 0.55 * wp.spinDir;
    }

    for (let i = 0; i < this.fogCards.length; i++) {
      const fc = this.fogCards[i];
      if (fc.hazard) {
        const drifted = getFogBankPosition(fc.hazard, elapsedSec + fc.phase * 2.0);
        fc.mesh.position.x = drifted.x + Math.sin(elapsedSec * 0.25 + fc.phase) * 4.5;
        fc.mesh.position.z = drifted.z + Math.cos(elapsedSec * 0.21 + fc.phase) * 3.8;
      } else {
        fc.mesh.position.x = fc.baseX + Math.sin(elapsedSec * 0.25 + fc.phase) * 3.2;
        fc.mesh.position.z = fc.baseZ + Math.cos(elapsedSec * 0.19 + fc.phase) * 2.4;
      }
      const dHero = Math.hypot(fc.mesh.position.x - focusX, fc.mesh.position.z - focusZ);
      const lanternClear = (1.0 - Math.min(1, dHero / 20)) * oilRatio * 0.18;
      const mat = fc.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0.08, 0.28 + veilNorm * 0.14 - lanternClear);
    }

    // 8. NPC roast-duel-available badge sync (positions & animations handled by WorldLivingActors)
    for (let i = 0; i < this.npcVisuals.length; i++) {
      const nv = this.npcVisuals[i];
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

    // 9. Dynamic swappable props (all zone cairns, spectral caches, salvage chests, sea buoys, forage, beacons, steles)
    for (let i = 0; i < this.cairnActors.length; i++) {
      const entry = this.cairnActors[i];
      if (!entry.isRubble && store.unlockedSecretIds.includes(entry.secretId)) {
        this.swapCairnToRubble(entry);
      }
    }
    this.spectralCacheActors.forEach(({ actor, lanternRevealRadius }, secretId) => {
      const unlocked = store.unlockedSecretIds.includes(secretId);
      const revealed = store.revealedSecretIds.includes(secretId) || unlocked;
      const dCache = Math.hypot(actor.mesh.position.x - focusX, actor.mesh.position.z - focusZ);
      const nearWithLantern = store.lanternOn && store.lanternOil > 0 && dCache < lanternRevealRadius;
      actor.mesh.visible = (revealed || nearWithLantern) && !unlocked;
      if (actor.mesh.visible) {
        actor.mesh.position.y = actor.baseY + Math.sin(elapsedSec * 3.0) * 0.09;
      }
    });
    this.salvageActors.forEach((actor, salvageId) => {
      const claimed = store.claimedSeaSalvageIds.includes(salvageId as SeaSalvageId);
      actor.mesh.visible = !claimed;
      if (!claimed) {
        actor.mesh.position.y = SEA_LEVEL_Y + Math.sin(elapsedSec * 2.0) * 0.14;
      }
    });
    for (let i = 0; i < this.buoyActors.length; i++) {
      const buoy = this.buoyActors[i];
      buoy.mesh.position.y = SEA_LEVEL_Y + Math.sin(elapsedSec * 1.9 + 1.1 + i) * 0.18;
      buoy.mesh.rotation.z = Math.sin(elapsedSec * 1.5 + i) * 0.09;
    }
    for (let i = 0; i < this.exitBeaconGroups.length; i++) {
      const bg = this.exitBeaconGroups[i];
      const bob = Math.sin(elapsedSec * 2.0 + bg.phase) * 0.14;
      bg.group.position.y = bg.baseY + bob;
      bg.outerRing.rotation.z = elapsedSec * 0.45;
      bg.outerRing.scale.setScalar(1.0 + Math.sin(elapsedSec * 2.4 + bg.phase) * 0.08);
      bg.innerRing.rotation.z = -elapsedSec * 0.72;
      bg.innerRing.scale.setScalar(1.0 + Math.cos(elapsedSec * 3.1 + bg.phase) * 0.1);
      bg.diamond.rotation.y = elapsedSec * 1.1;
      bg.diamond.position.y = 2.05 + Math.sin(elapsedSec * 2.7 + bg.phase) * 0.2;
    }
    for (let i = 0; i < this.steleMarkers.length; i++) {
      const sm = this.steleMarkers[i];
      const read = store.readSteles.includes(sm.steleId);
      const pulse = 0.75 + Math.sin(elapsedSec * 2.6 + sm.phase) * 0.25;
      sm.ring.rotation.z = elapsedSec * 0.28;
      sm.ringMat.opacity = read ? 0.20 : 0.48 * pulse;
      sm.glyph.position.y = sm.baseY + Math.sin(elapsedSec * 2.1 + sm.phase) * 0.14;
      sm.glyph.rotation.y = elapsedSec * 0.8;
      sm.glyphMat.opacity = read ? 0.16 : 0.58 * pulse;
    }
    this.forageMarkers.forEach((mesh, id) => {
      const harvested = store.harvestedForageIds.includes(id);
      mesh.visible = !harvested;
      if (!harvested) {
        const s = 0.92 + Math.sin(elapsedSec * 3.2) * 0.12;
        mesh.scale.set(s, 1, s);
      }
    });

    // 10. Contextual angular highlight ring (hover OR nearest [E] target)
    const ringTargetId = this.hoveredTargetId ?? activePromptTargetId;
    const rt = ringTargetId ? this.pickTargets.find((t) => t.id === ringTargetId) : null;
    if (rt) {
      this.interactRing.visible = true;
      this.interactRing.position.set(rt.x, rt.y + 0.14, rt.z);
      const pulse = 1.0 + Math.sin(elapsedSec * 5.0) * 0.08;
      const baseR =
        rt.kind === 'exit_zone'
          ? 2.8
          : rt.kind === 'encounter' || rt.kind === 'plate'
            ? 2.1
            : 1.3;
      this.interactRing.scale.setScalar(baseR * pulse);
      this.interactRing.rotation.y = elapsedSec * 0.9;
      (this.interactRing.material as THREE.MeshBasicMaterial).color.set(
        rt.kind === 'encounter'
          ? '#d98448'
          : rt.kind === 'secret' || rt.kind === 'vista' || rt.kind === 'stele'
            ? '#69c2be'
            : '#d8b264'
      );
    } else {
      this.interactRing.visible = false;
    }

    // 11. Angular 12-sided overworld [R] spell shockwave ring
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
        runtimeState.overworldSpellKind === 'granit'
          ? '#f4c462'
          : runtimeState.overworldSpellKind === 'chant'
            ? '#a9f5d8'
            : '#5bf2eb'
      );
    } else {
      this.spellRing.visible = false;
    }

    // 12. Narrow-FOV oblique HD-2D camera follow (NO pointer-lock!)
    const dist = isBoat ? 50 : 44;
    const targetZ = focusZ - (isBoat ? 0 : 2.0);
    this.camTarget.x += (focusX - this.camTarget.x) * Math.min(1, dt * 6.5);
    this.camTarget.y += (focusY + 1.15 - this.camTarget.y) * Math.min(1, dt * 5.0);
    this.camTarget.z += (targetZ - this.camTarget.z) * Math.min(1, dt * 6.5);

    const shakeMag = runtimeState.camera.shake;
    const sx = shakeMag > 0.001 ? Math.sin(elapsedSec * 57.0) * shakeMag : 0;
    const sy = shakeMag > 0.001 ? Math.cos(elapsedSec * 63.0) * shakeMag * 0.6 : 0;
    runtimeState.camera.shake = Math.max(0, shakeMag - dt * 2.2);

    this.camDesiredPos.set(
      this.camTarget.x + sx,
      this.camTarget.y + Math.sin(CAMERA_PITCH_RAD) * dist + sy,
      this.camTarget.z + Math.cos(CAMERA_PITCH_RAD) * dist
    );
    this.camera.position.lerp(this.camDesiredPos, Math.min(1, dt * 8.0));
    this.camera.lookAt(this.camTarget);
  }

  private updatePooledLights(
    focusX: number,
    focusZ: number,
    elapsedSec: number,
    lighthouseLit: boolean,
    windowGlow: number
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

    const lampDayNightMult = 0.42 + windowGlow * 1.18;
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
      const elev = this.map.getTileElevation(src.x, src.z);
      const baseY =
        elev === 0 || src.name === 'buoy_lantern'
          ? SEA_LEVEL_Y + 3.2
          : getElevationHeightM(elev) + 2.6;
      slot.light.position.set(src.x, baseY, src.z);
      slot.light.color.set(src.color);
      const isFanal = src.name === 'fanal_beacon_fire' || src.name === 'fanal_nolwenn_fire';
      const bonus = isFanal && lighthouseLit ? 1.65 : 1.0;
      const kindMult = src.kind === 'rune' ? 0.85 + windowGlow * 0.55 : lampDayNightMult;
      const flick =
        1.0 + Math.sin(elapsedSec * (src.kind === 'rune' ? 2.4 : 6.1) + i * 1.9) * src.flicker * 0.5;
      slot.light.intensity = src.intensity * 2.3 * bonus * kindMult * flick;
      slot.light.distance = src.radius * (isFanal && lighthouseLit ? 1.65 : 1.25);
    }
  }

  public dispose(): void {
    this.disposed = true;
    for (let i = 0; i < this.npcVisuals.length; i++) {
      assetCache.pinTexture(`npcs/${this.npcVisuals[i].npcId}/token.webp`, false, 'srgb', true);
    }
    this.atmosphereFx.dispose();
    this.livingActors.dispose();
    this.moonLight.shadow.map?.dispose();
    this.moonLight.shadow.map = null;
    this.terrainBuild.dispose();
    this.map.dispose();
    for (let i = 0; i < this.disposables.length; i++) {
      this.disposables[i].dispose();
    }
    this.disposables = [];
    this.cairnActors = [];
    this.spectralCacheActors.clear();
    this.salvageActors.clear();
    this.buoyActors = [];
    this.exitBeaconGroups = [];
    this.steleMarkers = [];
    this.forageMarkers.clear();
    this.npcVisuals = [];
    this.pickProxyMeshes = [];
    this.lightCandidates = [];
    this.propInstanced = null;
    this.propExtInstanced = null;
    this.propMat = null;
    this.propDepthMat = null;
    this.propExtMat = null;
    this.propExtDepthMat = null;
  }
}
