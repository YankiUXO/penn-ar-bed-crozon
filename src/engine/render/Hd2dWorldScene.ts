import * as THREE from 'three';
import type { AtmosphereSample } from '../../config/atmosphere';
import { FORAGE_NODES } from '../../config/foraging';
import { NPC_PROFILES } from '../../config/npcProfiles';
import {
  HIDDEN_COVES,
  SEA_HAZARDS,
  SEA_SALVAGE_NODES,
  getFogBankPosition,
  type HiddenCoveId,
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
import {
  WORLD_SECRETS,
  type StandingStonesSecretDef,
} from '../../config/worldSecrets';
import {
  runtimeState,
  useGameStore,
  type GraphicsQuality,
  type ScreenPhase,
} from '../../state/gameStore';
import { assetCache } from '../world/assetCache';
import {
  BUILDING_3D_IDS,
  SEA_LEVEL_Y,
  SEA_PROP_IDS,
  SOLID_PROP_RADII,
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
import {
  build3dBuildings,
  type Building3dCollection,
  type BuildingsTrimMetaJson,
} from './Building3dFactory';
import { WorldAtmosphereFx } from './WorldAtmosphereFx';
import {
  WorldLivingActors,
  sampleSeaWaveY,
  type LivingNpcRef,
} from './WorldLivingActors';

// ============================================================================
// PENN-AR-BED V2 — HD-2D OBLIQUE EXPLORATION WORLD SCENE (PASS 2 BD OVERHAUL)
//   - Open oblique framing (`fov: 29°`, pitch `37.5°`, `48/50/56m`, NO pointer-lock)
//   - Merged low-poly 3D Breton buildings + EdgesGeometry ink lines (Building3dFactory)
//   - Remaining biome props InstancedMesh with Bayer occlusion for hero & NPC focus
//   - Analytic-normal Breton sea shader with Schlick Fresnel, sky/sun/moon reflections,
//     inkCrestLine (`#0d1114`), tightened 0–4m SDF shore foam, FBM inked whirlpools,
//     and broken uLantern / harbor beacon night water reflections
//   - Physical PointLights (`decay = 2.0`, daytime floor `0.08`, heroLantern `15m`)
//   - Universal Contact AO InstancedMesh + amber doorway spill ground decals
//   - Crisp bd_markers_sheet inked quads (all hidden during `title` & `class_select`)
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
  stoneIndex?: 0 | 1 | 2;
  salvageId?: string;
  pickMesh?: THREE.Mesh;
}

const TILT_RAD = -18 * (Math.PI / 180);
const CAMERA_PITCH_DEG = 37.5;
const CAMERA_PITCH_RAD = THREE.MathUtils.degToRad(CAMERA_PITCH_DEG);
const CAMERA_TAN_PITCH = Math.tan(CAMERA_PITCH_RAD); // ~0.7673 matching Building3dFactory

const SWAPPABLE_PROPS = new Set<string>([
  'cairn_intact',
  'spectral_cache',
  'salvage_chest',
  'sea_buoy',
]);

const SKIP_AO_PROPS = new Set<string>([
  'heather_clump',
  'fern_cluster',
  'sea_grass',
  'wild_flowers',
  'grass_tuft',
  'pebbles',
  'driftwood_small',
  'rope_coil',
]);

const OCCLUDER_PROP_IDS = new Set<string>([
  'oak',
  'menhir',
  'dolmen',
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
  npcFocusPosUniform: { value: THREE.Vector3 };
  npcOccludeActiveUniform: { value: number };
}

function makeMarkerCellGeom(
  col: number,
  row: number,
  cols = 4,
  rows = 2,
  inset = 0.008,
  opts?: { flat?: boolean; pivotBottom?: boolean }
): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(1, 1);
  if (opts?.pivotBottom) geom.translate(0, 0.5, 0);
  const uv = geom.attributes.uv as THREE.BufferAttribute;
  const u0 = col / cols + inset;
  const u1 = (col + 1) / cols - inset;
  const vTop = row / rows + inset;
  const vBot = (row + 1) / rows - inset;
  // PlaneGeometry(1,1) vertices: TL(0), TR(1), BL(2), BR(3); flipY = false
  uv.setXY(0, u0, vTop);
  uv.setXY(1, u1, vTop);
  uv.setXY(2, u0, vBot);
  uv.setXY(3, u1, vBot);
  uv.needsUpdate = true;
  if (opts?.flat) {
    geom.rotateX(-Math.PI / 2);
  }
  return geom;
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
      shader.uniforms.uNpcFocusPos = u.npcFocusPosUniform;
      shader.uniforms.uNpcOccludeActive = u.npcOccludeActiveUniform;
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
      transformed.y -= aMeta.w;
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
        uniform vec3 uNpcFocusPos;
        uniform float uNpcOccludeActive;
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

        float occludeVisFor(vec3 targetPos, vec3 fragPos) {
          float occDz = fragPos.z - targetPos.z;
          if (occDz > 0.5 && occDz < 12.0) {
            float rayY = (targetPos.y + 1.15) + occDz * ${CAMERA_TAN_PITCH.toFixed(4)};
            float occDx = abs(fragPos.x - targetPos.x);
            float occDy = abs(fragPos.y - rayY);
            if (occDx < 2.25 && occDy < 2.1) {
              float radial = length(vec2(occDx / 2.25, occDy / 2.1));
              float zFade = smoothstep(0.5, 1.6, occDz) * (1.0 - smoothstep(8.5, 12.0, occDz));
              float mask = (1.0 - smoothstep(0.36, 1.0, radial)) * zFade;
              return mix(1.0, 0.10, mask);
            }
          }
          return 1.0;
        }
        `
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <alphatest_fragment>',
        /* glsl */ `
        #include <alphatest_fragment>
        if (vOccluder > 0.5) {
          float fadeVis = 1.0;
          if (uHeroOccludeActive > 0.5) {
            fadeVis = min(fadeVis, occludeVisFor(uHeroPos, vWorldPos));
          }
          if (uNpcOccludeActive > 0.5) {
            fadeVis = min(fadeVis, occludeVisFor(uNpcFocusPos, vWorldPos));
          }
          if (fadeVis < 0.999 && bayer4x4(gl_FragCoord.xy) > fadeVis) discard;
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
      uSkyColor: { value: new THREE.Color('#7d9db8') },
      uSunColor: { value: new THREE.Color('#fff2de') },
      uSunDir: { value: new THREE.Vector3(0.3, 0.72, 0.55).normalize() },
      uNightFactor: { value: 0 },
      uFogDensity: { value: isPenHir ? 0.0056 : 0.0044 },
      uLanternPos: { value: new THREE.Vector3(70, 2, 116) },
      uLanternIntensity: { value: 1.0 },
      uBeacons: {
        value: [
          new THREE.Vector4(0, 0, 0, 0),
          new THREE.Vector4(0, 0, 0, 0),
          new THREE.Vector4(0, 0, 0, 0),
          new THREE.Vector4(0, 0, 0, 0),
        ],
      },
      uWaveScale: { value: isPenHir ? 1.45 : 1.0 },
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
      uniform vec2 uWorldSize;
      uniform sampler2D uWaterMask;
      uniform vec4 uWhirlpools[2];
      varying vec3 vWorldPos;
      varying vec2 vWaveGrad;
      varying float vWaveHeight;
      varying float vFogDepth;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float px = worldPos.x;
        float pz = worldPos.z;

        float phA = px * 0.14 + pz * 0.09 + uTime * 1.15;
        float phB = px * 0.22 - pz * 0.19 - uTime * 0.88;
        float phC = px * 0.55 + pz * 0.42 + uTime * 2.1;

        float swellA = sin(phA) * 0.13;
        float swellB = cos(phB) * 0.08;
        float chop = sin(phC) * 0.025;

        // Analytic derivatives matching vertex displacement
        float dHx = cos(phA) * 0.13 * 0.14 - sin(phB) * 0.08 * 0.22 + cos(phC) * 0.025 * 0.55;
        float dHz = cos(phA) * 0.13 * 0.09 + sin(phB) * 0.08 * 0.19 + cos(phC) * 0.025 * 0.42;

        // Shallow shore flattening so swells never pierce piers/slipways
        vec2 maskUv = clamp(worldPos.xz / uWorldSize, vec2(0.0), vec2(1.0));
        float shoreDist = texture2D(uWaterMask, maskUv).g; // 0 at land, 1 at >=2.5 tiles (5m)
        float wpFlatten = mix(0.22, 1.0, smoothstep(0.0, 0.44, shoreDist));

        for (int i = 0; i < 2; i++) {
          if (uWhirlpools[i].w > 0.5) {
            float wpDist = length(worldPos.xz - uWhirlpools[i].xy);
            wpFlatten *= smoothstep(uWhirlpools[i].z * 0.45, uWhirlpools[i].z * 1.35, wpDist);
          }
        }
        float scale = uWaveScale * wpFlatten;
        float h = (swellA + swellB + chop) * scale;
        worldPos.y += h;
        vWorldPos = worldPos.xyz;
        vWaveHeight = h;
        vWaveGrad = vec2(dHx, dHz) * scale;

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
      uniform vec3 uSkyColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uNightFactor;
      uniform float uFogDensity;
      uniform vec3 uLanternPos;
      uniform float uLanternIntensity;
      uniform vec4 uBeacons[4];

      varying vec3 vWorldPos;
      varying vec2 vWaveGrad;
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
        float shoreDist = mask.g; // 2.5-tile (5.0m) SDF normalized 0..1

        vec2 p = vWorldPos.xz * 0.14;
        float n1 = fbm(p + vec2(uTime * 0.15, uTime * 0.08));
        float n2 = fbm(p * 2.1 - vec2(uTime * 0.11, -uTime * 0.13));
        float n3 = fbm(vWorldPos.xz * 0.42 + vec2(-uTime * 0.09, uTime * 0.12));
        float ripple = n1 * 0.48 + n2 * 0.34 + n3 * 0.18;

        // Analytic wave normal + high-freq FBM chop normal
        float dxR = fbm(p + vec2(0.08 + uTime * 0.15, uTime * 0.08)) - n1;
        float dzR = fbm(p + vec2(uTime * 0.15, 0.08 + uTime * 0.08)) - n1;
        vec3 N = normalize(vec3(
          -(vWaveGrad.x * 2.8 + dxR * 1.45),
          1.0,
          -(vWaveGrad.y * 2.8 + dzR * 1.45)
        ));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);

        // Schlick Fresnel (water F0 ≈ 0.02)
        float ndotv = max(dot(N, V), 0.0);
        float fresnel = 0.02 + 0.98 * pow(1.0 - ndotv, 5.0);

        // Depth-tinted Atlantic water palette
        float depthFactor = smoothstep(0.08, 0.72, shoreDist);
        vec3 baseCol = mix(uMidColor, uDeepColor, depthFactor);
        baseCol = mix(baseCol, vec3(0.07, 0.24, 0.26), uVeil * 0.25);

        // Sky / moon / horizon reflection modulated by Fresnel
        vec3 reflTint = mix(uFogColor, uSkyColor, smoothstep(0.0, 0.65, N.y) * 0.55);
        vec3 col = mix(baseCol, reflTint, clamp(fresnel * 0.78, 0.0, 0.58));

        // Sun / moon directional ripple specular trail
        float specPow = mix(44.0, 88.0, uNightFactor);
        float sunSpec = pow(max(dot(N, H), 0.0), specPow);
        float specStrength = mix(0.45, 0.62, uNightFactor) * (0.65 + 0.35 * n3);
        col += uSunColor * sunSpec * specStrength;

        // Subtle crest highlight & Franco-Belgian inkCrestLine (0.58 threshold, #0d1114)
        float crest = smoothstep(0.04, 0.22, vWaveHeight + (ripple - 0.48) * 0.26);
        col = mix(col, uCrestColor, crest * 0.55);
        float inkCrestLine = smoothstep(0.55, 0.58, ripple) * (1.0 - smoothstep(0.58, 0.625, ripple));
        col = mix(col, vec3(0.051, 0.067, 0.078), inkCrestLine * 0.42);
        float whitecap = smoothstep(0.76, 0.84, ripple + vWaveHeight * 0.45) * (1.0 - uNightFactor * 0.52);
        col = mix(col, uFoamColor * 0.86, whitecap * 0.22);

        // Tightened 0–4m shore foam driven by 2.5-tile (5.0m) SDF (0.78 ≈ 3.9m)
        float noisyDist = shoreDist + (n2 - 0.5) * 0.14 + (n3 - 0.5) * 0.06;
        float shoreBand = 1.0 - smoothstep(0.02, 0.72, noisyDist);
        float surfPhase = sin(noisyDist * 18.0 - uTime * 2.4 + n1 * 4.5);
        float foamEdge = (1.0 - smoothstep(0.01, 0.22, noisyDist)) * 0.60 * (0.65 + 0.35 * n3);
        float foamLace = shoreBand * smoothstep(0.38, 0.82, surfPhase * 0.5 + 0.5 + (n2 - 0.44) * 0.58) * 0.52;
        float foam = clamp(max(foamEdge, foamLace), 0.0, 0.62);
        col = mix(col, uFoamColor * mix(0.88, 0.52, uNightFactor), foam);

        // Delicate sparkling water reflections around boat lantern & beacons (dusk/night only)
        vec3 warmAmber = vec3(1.0, 0.66, 0.26);
        float rippleScan = sin(vWorldPos.z * 7.2 - uTime * 3.1 + n1 * 6.5) * 0.5 + 0.5;
        float glintNoise = vnoise(vec2(vWorldPos.x * 2.6 + uTime * 0.45, vWorldPos.z * 7.8 - uTime * 2.4));
        float glint = pow(clamp(rippleScan * glintNoise * 1.32, 0.0, 1.0), 3.4);
        float nightReflectGate = smoothstep(0.18, 0.82, uNightFactor);

        if (uLanternIntensity > 0.005 && nightReflectGate > 0.005) {
          vec2 toL = vWorldPos.xz - uLanternPos.xz;
          // Slightly elongate reflection along the view/Z axis like real ripples toward camera
          float lDist = length(vec2(toL.x * 1.35, toL.y * 0.82));
          float lFalloff = exp(-lDist * 0.36) * (1.0 - smoothstep(6.0, 10.5, lDist));
          float softPool = exp(-lDist * 0.62) * 0.22;
          col += warmAmber * lFalloff * (softPool + glint * 0.85) * uLanternIntensity * nightReflectGate;
        }

        // Tight harbor beacon / fanal reflections on dark night chop
        if (nightReflectGate > 0.005) {
          for (int i = 0; i < 4; i++) {
            vec4 bc = uBeacons[i];
            if (bc.w <= 0.005) continue;
            vec2 toB = vWorldPos.xz - bc.xz;
            float bDist = length(vec2(toB.x * 1.25, toB.y * 0.82));
            float bFalloff = exp(-bDist * 0.30) * (1.0 - smoothstep(6.5, 11.5, bDist));
            col += warmAmber * bFalloff * (0.12 + glint * 0.72) * bc.w * nightReflectGate * 0.65;
          }
        }

        // Subtle ghostly cyan sheen under deep Glas veil
        float glassGlow = uVeil * smoothstep(0.62, 0.88, n2) * depthFactor;
        col += vec3(0.12, 0.48, 0.48) * glassGlow * 0.20;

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
      uFogColor: { value: new THREE.Color('#22323e') },
      uNightFactor: { value: 0 },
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
      uniform vec3 uFogColor;
      uniform float uNightFactor;
      varying vec2 vUv;

      float h21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vn(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
          mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 3; i++) {
          v += a * vn(p);
          p = p * 2.06 + vec2(3.7, -2.1);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 c = vUv * 2.0 - 1.0;
        float r = length(c);
        if (r > 1.0) discard;

        float ang = atan(c.y, c.x);
        float warp = fbm(c * 3.4 + vec2(cos(ang) * 0.6, uTime * 0.45));
        float spiralRaw = sin(ang * 4.0 - r * 15.0 + warp * 4.2 + uTime * 2.8);
        float foamStreak = smoothstep(0.35, 0.88, spiralRaw * 0.5 + 0.5);
        float inkLine = smoothstep(0.18, 0.24, abs(spiralRaw)) * (1.0 - smoothstep(0.24, 0.34, abs(spiralRaw)));

        float outerSoft = 1.0 - smoothstep(0.45, 0.98, r);
        float innerEye = 1.0 - smoothstep(0.0, 0.26, r);
        float bodyMask = smoothstep(0.05, 0.28, r) * outerSoft;

        vec3 inkCol = vec3(0.051, 0.067, 0.078);
        vec3 deepCol = mix(vec3(0.06, 0.14, 0.18), uFogColor * 0.45, 0.35);
        vec3 foamCol = mix(vec3(0.46, 0.66, 0.69), vec3(0.26, 0.42, 0.48), uNightFactor);

        vec3 col = mix(deepCol, foamCol, foamStreak * 0.65);
        col = mix(col, inkCol, clamp(inkLine * 0.72 + innerEye * 0.65, 0.0, 0.9));

        float alpha = clamp((bodyMask * (0.16 + foamStreak * 0.28 + inkLine * 0.18) + innerEye * 0.24), 0.0, 0.42);
        if (alpha < 0.015) discard;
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
    g.addColorStop(0, 'rgba(202, 208, 214, 0.48)');
    g.addColorStop(0.55, 'rgba(154, 164, 172, 0.22)');
    g.addColorStop(1, 'rgba(116, 126, 134, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeDoorSpillTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const g = ctx.createRadialGradient(64, 42, 4, 64, 60, 58);
    g.addColorStop(0.0, 'rgba(255, 206, 118, 0.85)');
    g.addColorStop(0.45, 'rgba(255, 162, 62, 0.34)');
    g.addColorStop(1.0, 'rgba(255, 112, 24, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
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
  badgeMesh: THREE.Mesh;
  badgeActiveState: 'ready' | 'done';
  pickTarget: WorldPickTarget | null;
  aoIndex: number;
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
  private readonly npcFocusPosUniform = { value: new THREE.Vector3(0, 0, 0) };
  private readonly npcOccludeActiveUniform = { value: 0.0 };
  private readonly cutoutUniforms: CutoutShaderUniforms;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcTmp = new THREE.Vector2();
  private readonly camTarget = new THREE.Vector3();
  private readonly camDesiredPos = new THREE.Vector3();
  private camDist = 48;
  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpIdentityQuat = new THREE.Quaternion();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler(TILT_RAD, 0, 0);
  private readonly tmpFogColor = new THREE.Color();
  private readonly tmpLanternPos = new THREE.Vector3();
  private readonly tmpNpcFocusVec = new THREE.Vector3();

  private readonly isPenHir: boolean;
  private terrainBuild: TerrainBuildResult;
  private buildings3d: Building3dCollection | null = null;
  private hemiLight: THREE.HemisphereLight;
  private moonLight: THREE.DirectionalLight;
  private heroLantern: THREE.PointLight;
  private pooledLights: PooledLight[] = [];
  private lightCandidates: ParsedLightFx[] = [];
  private waterBeaconCandidates: ParsedLightFx[] = [];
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

  // Universal Contact AO InstancedMesh + Doorway amber decals
  private contactAoInstanced: THREE.InstancedMesh | null = null;
  private heroAoIndex = -1;
  private boatAoIndex = -1;
  private npcAoStartIndex = -1;
  private doorDecalMats: THREE.MeshBasicMaterial[] = [];

  private wakeMeshes: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    life: number;
    x: number;
    z: number;
    yaw: number;
  }> = [];
  private wakeSpawnAcc = 0;

  // Markers from bd_markers_sheet.webp
  private markersTex: THREE.Texture | null = null;
  private npcReadyGeom: THREE.PlaneGeometry | null = null;
  private npcDoneGeom: THREE.PlaneGeometry | null = null;
  private npcVisuals: NpcVisualEntry[] = [];
  private cairnActors: Array<{ secretId: string; actor: CutoutSpriteActor; isRubble: boolean }> = [];
  private cairnAtlasEntry: { intact: PropAtlasEntry; rubble: PropAtlasEntry } | null = null;

  private spectralCacheActors = new Map<
    string,
    { actor: CutoutSpriteActor; lanternRevealRadius: number }
  >();
  private salvageActors = new Map<string, CutoutSpriteActor>();
  private buoyActors: CutoutSpriteActor[] = [];
  private exitBeaconGroups: Array<{
    group: THREE.Group;
    runeRing: THREE.Mesh;
    buoyQuad: THREE.Mesh;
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
  private encounterRuneMeshes: THREE.Mesh[] = [];
  private forageMarkers = new Map<string, THREE.Mesh>();
  private standingStoneVisuals: Array<{
    secretId: string;
    stoneIndex: 0 | 1 | 2;
    ring: THREE.Mesh;
    ringMat: THREE.MeshBasicMaterial;
    pillar: THREE.Mesh;
    pillarMat: THREE.MeshStandardMaterial;
    baseY: number;
    phase: number;
  }> = [];
  private hiddenCoveBeacons: Array<{
    coveId: HiddenCoveId;
    ring: THREE.Mesh;
    ringMat: THREE.MeshBasicMaterial;
    phase: number;
  }> = [];

  private interactRing: THREE.Mesh;
  private interactChevron: THREE.Mesh;
  private spellRing: THREE.Mesh;
  private spellRingMat: THREE.MeshBasicMaterial;

  private atmosphereFx: WorldAtmosphereFx;
  private livingActors: WorldLivingActors;

  public readonly pickTargets: WorldPickTarget[] = [];
  private pickProxyMeshes: THREE.Mesh[] = [];
  private disposables: Array<{ dispose: () => void }> = [];
  private hoveredTargetId: string | null = null;
  private uiPhase: ScreenPhase = useGameStore.getState().screenPhase;
  private monolithPoints: Array<{ x: number; z: number }> = [];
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
    buildingsTrimMeta: BuildingsTrimMetaJson | null,
    buildingsAlbedoTex: THREE.Texture | null,
    buildingsNormalTex: THREE.Texture | null,
    buildingsEmissiveTex: THREE.Texture | null,
    markersTex: THREE.Texture | null,
    quality: GraphicsQuality
  ) {
    this.map = map;
    this.isPenHir = map.zoneId === 'pen_hir';
    this.propsAtlas = propsAtlas;
    this.propsExtAtlas = propsExtAtlas;
    this.propsAtlasTex = propsAtlasTex;
    this.markersTex = markersTex;
    this.cutoutUniforms = {
      timeUniform: this.timeUniform,
      windStrengthUniform: this.windStrengthUniform,
      windDirUniform: this.windDirUniform,
      heroPosUniform: this.heroPosUniform,
      heroOccludeActiveUniform: this.heroOccludeActiveUniform,
      npcFocusPosUniform: this.npcFocusPosUniform,
      npcOccludeActiveUniform: this.npcOccludeActiveUniform,
    };

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.isPenHir ? '#7d8a9c' : '#8ea3b0');
    this.scene.fog = new THREE.FogExp2(
      this.isPenHir ? '#7d8a9c' : '#8ea3b0',
      this.isPenHir ? 0.0044 : 0.0038
    );

    // Opened oblique framing: fov 29°, pitch 37.5°
    this.camera = new THREE.PerspectiveCamera(29, 16 / 9, 1.0, 480);
    this.tmpQuat.setFromEuler(this.tmpEuler);

    // Lighting (driven dynamically each frame by WorldAtmosphereFx)
    this.hemiLight = new THREE.HemisphereLight('#8cb0cf', '#3e4a4f', 0.88);
    this.scene.add(this.hemiLight);

    this.moonLight = new THREE.DirectionalLight('#fff2de', 1.38);
    this.moonLight.position.set(60, 68, 86);
    this.moonLight.castShadow = true;
    const shadowSize = quality === 'low' ? 1024 : 2048;
    this.moonLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.moonLight.shadow.camera.near = 10;
    this.moonLight.shadow.camera.far = 240;
    const half = 56;
    this.moonLight.shadow.camera.left = -half;
    this.moonLight.shadow.camera.right = half;
    this.moonLight.shadow.camera.top = half;
    this.moonLight.shadow.camera.bottom = -half;
    this.moonLight.shadow.bias = -0.0007;
    this.moonLight.shadow.normalBias = 0.03;
    this.scene.add(this.moonLight);
    this.scene.add(this.moonLight.target);

    // P0-4 Physical PointLights: decay = 2.0, heroLantern distance = 15m
    this.heroLantern = new THREE.PointLight('#ffaa44', 0.8, 15, 2.0);
    this.heroLantern.position.set(runtimeState.player.x, 4.0, runtimeState.player.z);
    this.scene.add(this.heroLantern);

    for (let i = 0; i < 8; i++) {
      const pl = new THREE.PointLight('#f2ad4f', 0, 16, 2.0);
      pl.visible = false;
      this.scene.add(pl);
      this.pooledLights.push({ light: pl, assignedId: null, source: null });
    }
    this.lightCandidates = map.lightsFx.filter(
      (l) => l.kind === 'lantern' || l.kind === 'hearth' || l.kind === 'rune'
    );
    this.waterBeaconCandidates = map.lightsFx.filter(
      (l) => l.kind === 'lantern' || l.kind === 'hearth'
    );

    // Monolith / fanal framing points for 50m camera distance
    for (const p of map.props) {
      if (p.propId === 'fanal' || p.propId === 'menhir' || p.propId === 'dolmen') {
        this.monolithPoints.push({ x: p.x, z: p.z });
      }
    }

    // Terrain + beveled granite cliff skirts + shader v5
    this.terrainBuild = buildMapTerrainGroup(map, tilesAlbedoTex, tilesNormalTex);
    this.scene.add(this.terrainBuild.group);

    // Low-poly 3D Breton buildings + EdgesGeometry ink outlines
    if (buildingsTrimMeta && buildingsAlbedoTex && buildingsNormalTex && buildingsEmissiveTex) {
      this.buildings3d = build3dBuildings(
        map,
        buildingsTrimMeta,
        buildingsAlbedoTex,
        buildingsNormalTex,
        buildingsEmissiveTex
      );
      this.scene.add(this.buildings3d.group);
    }

    // Expanded sea plane beneath 360° horizon ring
    const seaGeom = new THREE.PlaneGeometry(map.widthM + 320, map.heightM + 320, 128, 128);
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

    // Unit bottom-center quad for remaining InstancedMesh cutouts
    this.propUnitGeom = new THREE.PlaneGeometry(1, 1);
    this.propUnitGeom.translate(0, 0.5, 0);
    this.disposables.push(this.propUnitGeom);

    this.buildInstancedProps(propsAtlas, propsAtlasTex, propsNormalTex, 'base');
    if (propsExtAtlas && propsExtAtlasTex && propsExtNormalTex) {
      this.buildInstancedProps(propsExtAtlas, propsExtAtlasTex, propsExtNormalTex, 'ext');
    }

    // Shared marker cell geometries from bd_markers_sheet.webp
    if (this.markersTex) {
      this.npcReadyGeom = makeMarkerCellGeom(0, 0, 4, 2, 0.01);
      this.npcDoneGeom = makeMarkerCellGeom(1, 0, 4, 2, 0.01);
      this.disposables.push(this.npcReadyGeom, this.npcDoneGeom);
    }

    this.buildPickTargetsAndSpecialProps();
    this.buildDoorDecals();

    // Contextual inked interact marker (subtle rune ring + hovering diamond V-chevron)
    if (this.markersTex) {
      const ringGeom = makeMarkerCellGeom(2, 0, 4, 2, 0.008, { flat: true });
      const ringMat = new THREE.MeshBasicMaterial({
        map: this.markersTex,
        color: '#e6c87a',
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.interactRing = new THREE.Mesh(ringGeom, ringMat);

      const chevGeom = makeMarkerCellGeom(1, 1, 4, 2, 0.008);
      const chevMat = new THREE.MeshBasicMaterial({
        map: this.markersTex,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.interactChevron = new THREE.Mesh(chevGeom, chevMat);
      this.disposables.push(ringGeom, ringMat, chevGeom, chevMat);
    } else {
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
      const chevGeom = new THREE.PlaneGeometry(0.8, 0.8);
      const chevMat = new THREE.MeshBasicMaterial({
        color: '#f4c462',
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.interactChevron = new THREE.Mesh(chevGeom, chevMat);
      this.disposables.push(ringGeom, ringMat, chevGeom, chevMat);
    }
    this.interactRing.visible = false;
    this.interactRing.renderOrder = 8;
    this.interactChevron.visible = false;
    this.interactChevron.rotation.x = TILT_RAD;
    this.interactChevron.renderOrder = 10;
    this.scene.add(this.interactRing, this.interactChevron);

    // Angular 12-sided overworld [R] spell shockwave ring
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

    // Pre-build 6 reusable boat wake chevrons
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

    // Living Atmosphere & Weather FX (PMREM, terrain uniforms, GPU rain, mist, smoke, embers, beams, surf)
    this.atmosphereFx = new WorldAtmosphereFx({
      scene: this.scene,
      map: this.map,
      terrainBuild: this.terrainBuild,
      hemiLight: this.hemiLight,
      dirLight: this.moonLight,
      seaMat: this.seaMat,
      fxSheetTex,
      getAtlasEntry: (propId) => this.getAtlasEntry(propId),
      building3dAnchors: this.buildings3d
        ? {
            chimneyAnchors: this.buildings3d.chimneyAnchors,
            beaconAnchors: this.buildings3d.beaconAnchors,
          }
        : undefined,
      quality,
    });

    // Living Actors & Wildlife (composite boat_parts, calibrated hero, NPCs, ping-pong gulls, sea shadows)
    this.livingActors = new WorldLivingActors({
      scene: this.scene,
      map: this.map,
      fxSheetTex,
      markersTex,
      getAtlasEntry: (propId) => this.getAtlasEntry(propId),
    });

    // Snap camera immediately to hero or boat position with 37.5° / 29° framing
    this.camera.fov = 29;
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
    this.camDist = this.resolveTargetCamDist(isBoatMode, fx, fz);
    this.camTarget.set(fx, fy + 1.2, fz);
    this.camera.position.set(
      fx,
      fy + 1.2 + Math.sin(CAMERA_PITCH_RAD) * this.camDist,
      fz + Math.cos(CAMERA_PITCH_RAD) * this.camDist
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
      buildingsTrimMeta,
      buildingsAlbedoTex,
      buildingsNormalTex,
      buildingsEmissiveTex,
      markersTex,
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
      assetCache
        .loadJson<BuildingsTrimMetaJson>('biomes/crozon_coast/buildings_trim_meta.json')
        .catch(() => null),
      assetCache
        .loadTexture('biomes/crozon_coast/buildings_bd_albedo.webp', {
          colorKind: 'srgb',
          anisotropy: 4,
          pin: true,
        })
        .catch(() => null),
      assetCache
        .loadTexture('biomes/crozon_coast/buildings_bd_normal.webp', {
          colorKind: 'linear',
          anisotropy: 4,
          pin: true,
        })
        .catch(() => null),
      assetCache
        .loadTexture('biomes/crozon_coast/buildings_bd_emissive.webp', {
          colorKind: 'srgb',
          anisotropy: 4,
          pin: true,
        })
        .catch(() => null),
      assetCache
        .loadTexture('biomes/crozon_coast/bd_markers_sheet.webp', {
          colorKind: 'srgb',
          anisotropy: 4,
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
      buildingsTrimMeta,
      buildingsAlbedoTex,
      buildingsNormalTex,
      buildingsEmissiveTex,
      markersTex,
      quality
    );
    await world.loadDynamicTokens();
    return world;
  }

  private resolveTargetCamDist(isBoat: boolean, fx: number, fz: number): number {
    if (isBoat) return 56;
    for (let i = 0; i < this.monolithPoints.length; i++) {
      const m = this.monolithPoints[i];
      if (Math.hypot(fx - m.x, fz - m.z) < 22) {
        return 50;
      }
    }
    return 48;
  }

  private buildDoorDecals(): void {
    if (!this.buildings3d || this.buildings3d.doorAnchors.length === 0) return;
    const tex = makeDoorSpillTexture();
    const geom = new THREE.PlaneGeometry(4.0, 2.2);
    geom.rotateX(-Math.PI / 2);
    this.disposables.push(tex, geom);

    for (const d of this.buildings3d.doorAnchors) {
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        color: '#ffb658',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(d.x, d.y + 0.045, d.z);
      mesh.renderOrder = 3;
      this.scene.add(mesh);
      this.doorDecalMats.push(mat);
      this.disposables.push(mat);
    }
  }

  private buildUniversalContactAo(npcCount: number): void {
    if (!this.markersTex) return;

    const staticAoEntries: Array<{ x: number; y: number; z: number; rx: number; rz: number }> = [];
    for (const p of this.map.props) {
      if (this.buildings3d && BUILDING_3D_IDS.has(p.propId)) continue;
      if (SEA_PROP_IDS.has(p.propId) || SKIP_AO_PROPS.has(p.propId)) continue;
      if (p.propId === 'spectral_cache' || p.propId === 'salvage_chest') continue;
      const entry = this.getAtlasEntry(p.propId);
      if (!entry) continue;
      const solidR = SOLID_PROP_RADII[p.propId];
      const baseW = solidR
        ? solidR * 2.25
        : Math.max(0.85, entry.sizeM[0] * 0.82 * p.scale);
      if (baseW < 0.72) continue;
      const depthScale = p.propId === 'beached_skiff' ? 0.58 : 0.72;
      staticAoEntries.push({
        x: p.x,
        y: p.y + 0.032,
        z: p.z,
        rx: baseW,
        rz: Math.max(0.75, baseW * depthScale),
      });
    }

    const totalCount = staticAoEntries.length + 2 + npcCount; // hero + boat + NPCs
    const aoGeom = makeMarkerCellGeom(3, 1, 4, 2, 0.006, { flat: true });
    const aoMat = new THREE.MeshBasicMaterial({
      map: this.markersTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const inst = new THREE.InstancedMesh(aoGeom, aoMat, totalCount);
    inst.frustumCulled = false;
    inst.renderOrder = 2;
    inst.name = 'universal_contact_ao';

    for (let i = 0; i < staticAoEntries.length; i++) {
      const a = staticAoEntries[i];
      this.tmpPos.set(a.x, a.y, a.z);
      this.tmpScale.set(a.rx, 1, a.rz);
      this.tmpMatrix.compose(this.tmpPos, new THREE.Quaternion(), this.tmpScale);
      inst.setMatrixAt(i, this.tmpMatrix);
    }

    this.heroAoIndex = staticAoEntries.length;
    this.boatAoIndex = staticAoEntries.length + 1;
    this.npcAoStartIndex = staticAoEntries.length + 2;

    // Zero dynamic slots until first update
    this.tmpScale.set(0, 0, 0);
    this.tmpMatrix.compose(this.tmpPos.set(0, -50, 0), new THREE.Quaternion(), this.tmpScale);
    for (let i = staticAoEntries.length; i < totalCount; i++) {
      inst.setMatrixAt(i, this.tmpMatrix);
    }
    inst.instanceMatrix.needsUpdate = true;

    this.scene.add(inst);
    this.contactAoInstanced = inst;
    this.disposables.push(aoGeom, aoMat);
  }

  private buildSeaHazards(): void {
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
          color: this.isPenHir ? '#7d8a9c' : '#8ea3b0',
          transparent: true,
          opacity: 0.30 - layer * 0.04,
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
      // Filter out 3D buildings so no building appears twice!
      if (this.buildings3d && BUILDING_3D_IDS.has(p.propId)) return false;
      const inBase = Boolean(
        this.propsAtlas[p.propId] && typeof this.propsAtlas[p.propId] !== 'string'
      );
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
    mat.customProgramCacheKey = () => 'hd2d-instanced-prop-v5';
    mat.onBeforeCompile = makeCutoutAtlasShaderPatch(
      this.cutoutUniforms,
      false,
      'hd2d-prop-color-v5'
    );

    const depthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: propsAtlasTex,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    depthMat.customProgramCacheKey = () => 'hd2d-instanced-prop-depth-v5';
    depthMat.onBeforeCompile = makeCutoutAtlasShaderPatch(
      this.cutoutUniforms,
      true,
      'hd2d-prop-depth-v5'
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
    mat.customProgramCacheKey = () => 'hd2d-single-atlas-prop-v5';
    mat.onBeforeCompile = makeCutoutAtlasShaderPatch(
      this.cutoutUniforms,
      false,
      'hd2d-sprop-c-v5'
    );

    const depthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: this.propsAtlasTex,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    depthMat.customProgramCacheKey = () => 'hd2d-single-atlas-prop-depth-v5';
    depthMat.onBeforeCompile = makeCutoutAtlasShaderPatch(
      this.cutoutUniforms,
      true,
      'hd2d-sprop-d-v5'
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
    const geom = new THREE.PlaneGeometry(1, 1);
    geom.translate(0, 0.5, 0);
    const uv = geom.attributes.uv as THREE.BufferAttribute;
    uv.setXY(0, 0, 0);
    uv.setXY(1, 1, 0);
    uv.setXY(2, 0, 1);
    uv.setXY(3, 1, 1);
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

    // Shared inked BD marker geometries (`bd_markers_sheet.webp`, top-left UVs)
    const forageGeom = this.markersTex
      ? makeMarkerCellGeom(0, 1, 4, 2, 0.01, { pivotBottom: true })
      : new THREE.PlaneGeometry(0.9, 0.9);
    const runeCyanGeom = this.markersTex
      ? makeMarkerCellGeom(2, 0, 4, 2, 0.008, { flat: true })
      : (() => {
          const g = new THREE.RingGeometry(1.75, 1.88, 16);
          g.rotateX(-Math.PI / 2);
          return g;
        })();
    const runeBossGeom = this.markersTex
      ? makeMarkerCellGeom(3, 0, 4, 2, 0.008, { flat: true })
      : runeCyanGeom.clone();
    const exitBuoyGeom = this.markersTex
      ? makeMarkerCellGeom(2, 1, 4, 2, 0.008, { pivotBottom: true })
      : new THREE.PlaneGeometry(1.8, 2.2);
    const steleGlyphGeom = this.markersTex
      ? makeMarkerCellGeom(1, 1, 4, 2, 0.01)
      : new THREE.PlaneGeometry(0.75, 1.1);
    this.disposables.push(forageGeom, runeCyanGeom, runeBossGeom, exitBuoyGeom, steleGlyphGeom);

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

        const ringMat = new THREE.MeshBasicMaterial({
          map: this.markersTex ?? undefined,
          color: this.markersTex ? '#f2d38a' : '#f2b84b',
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const runeRing = new THREE.Mesh(runeCyanGeom, ringMat);
        runeRing.scale.setScalar(5.0);
        runeRing.renderOrder = 7;

        const buoyMat = new THREE.MeshBasicMaterial({
          map: this.markersTex ?? undefined,
          color: this.markersTex ? '#ffffff' : '#ffd278',
          transparent: true,
          opacity: 0.96,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const buoyQuad = new THREE.Mesh(exitBuoyGeom, buoyMat);
        buoyQuad.scale.set(2.4, 2.8, 1);
        buoyQuad.rotation.x = TILT_RAD;
        buoyQuad.position.y = 0.08;
        buoyQuad.renderOrder = 9;

        beaconGroup.add(runeRing, buoyQuad);
        this.scene.add(beaconGroup);
        this.exitBeaconGroups.push({
          group: beaconGroup,
          runeRing,
          buoyQuad,
          baseY: SEA_LEVEL_Y + 0.16,
          phase: (o.x * 0.11 + o.z * 0.07) % (Math.PI * 2),
        });
        this.disposables.push(ringMat, buoyMat);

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
          map: this.markersTex ?? undefined,
          color: this.markersTex ? '#bdf7f2' : '#5bf2eb',
          transparent: true,
          opacity: 0.62,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const sRing = new THREE.Mesh(runeCyanGeom, sRingMat);
        sRing.position.set(o.x, y + 0.09, o.z);
        sRing.scale.setScalar(2.75);
        sRing.renderOrder = 6;
        this.scene.add(sRing);

        const sGlyphMat = new THREE.MeshBasicMaterial({
          map: this.markersTex ?? undefined,
          color: this.markersTex ? '#d4fffc' : '#7bf7f0',
          transparent: true,
          opacity: 0.68,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const sGlyph = new THREE.Mesh(steleGlyphGeom, sGlyphMat);
        sGlyph.position.set(o.x, y + 2.55, o.z);
        sGlyph.rotation.x = TILT_RAD;
        sGlyph.scale.set(0.75, 0.75, 1);
        sGlyph.renderOrder = 9;
        this.scene.add(sGlyph);
        this.steleMarkers.push({
          steleId,
          ring: sRing,
          ringMat: sRingMat,
          glyph: sGlyph,
          glyphMat: sGlyphMat,
          baseY: y + 2.55,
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
          map: this.markersTex ?? undefined,
          color: this.markersTex ? '#ffffff' : '#88c9b8',
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const marker = new THREE.Mesh(forageGeom, mMat);
        marker.position.set(o.x, y + 0.08, o.z);
        marker.rotation.x = TILT_RAD;
        marker.scale.set(1.15, 1.35, 1);
        marker.renderOrder = 5;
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
        if (secretDef?.kind === 'standing_stones') {
          this.registerStandingStonesSecret(secretDef, o.x, o.z, runeCyanGeom, addPick);
        } else {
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
        }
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

    // Ensure any zone standing_stones secrets not placed via TMJ still spawn cleanly
    for (const secretDef of zoneSecrets) {
      if (secretDef.kind !== 'standing_stones') continue;
      if (!this.standingStoneVisuals.some((sv) => sv.secretId === secretDef.id)) {
        this.registerStandingStonesSecret(
          secretDef,
          secretDef.x,
          secretDef.z,
          runeCyanGeom,
          addPick
        );
      }
    }

    // Subtle sea shimmer beacons for undiscovered HIDDEN_COVES in this zone
    for (const cove of HIDDEN_COVES) {
      if (cove.zoneId !== this.map.zoneId) continue;
      const cMat = new THREE.MeshBasicMaterial({
        map: this.markersTex ?? undefined,
        color: this.markersTex ? '#9df5ec' : '#5ccbc2',
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const cRing = new THREE.Mesh(runeCyanGeom, cMat);
      cRing.position.set(cove.x, SEA_LEVEL_Y + 0.14, cove.z);
      cRing.scale.setScalar(6.5);
      cRing.renderOrder = 6;
      this.scene.add(cRing);
      this.hiddenCoveBeacons.push({
        coveId: cove.id,
        ring: cRing,
        ringMat: cMat,
        phase: (cove.x * 0.09 + cove.z * 0.13) % (Math.PI * 2),
      });
      this.disposables.push(cMat);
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

    // Inked BD ground runes on encounter/ritual spots (`ground_rune_cyan` / `ground_rune_boss`)
    for (const t of this.pickTargets) {
      if (t.kind === 'encounter' || t.kind === 'plate') {
        const site = t.encounterId ? getEncounterSiteById(t.encounterId) : undefined;
        const isBoss =
          t.encounterId === 'boss_sonneur' ||
          site?.tier === 'boss' ||
          site?.tier === 'shrine';
        const rMat = new THREE.MeshBasicMaterial({
          map: this.markersTex ?? undefined,
          color: this.markersTex ? '#ffffff' : isBoss ? '#d97648' : '#74b8b4',
          transparent: true,
          opacity: isBoss ? 0.84 : 0.68,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const disc = new THREE.Mesh(isBoss ? runeBossGeom : runeCyanGeom, rMat);
        disc.position.set(t.x, t.y + 0.08, t.z);
        disc.scale.setScalar(isBoss ? 4.6 : 3.6);
        disc.renderOrder = 4;
        this.scene.add(disc);
        this.encounterRuneMeshes.push(disc);
        this.disposables.push(rMat);
      }
    }
  }

  private registerStandingStonesSecret(
    secretDef: StandingStonesSecretDef,
    centerX: number,
    centerZ: number,
    runeGeom: THREE.BufferGeometry,
    addPick: (info: Omit<WorldPickTarget, 'pickMesh'>) => void
  ): void {
    const stoneGeom = new THREE.CylinderGeometry(0.42, 0.68, 2.8, 6);
    stoneGeom.translate(0, 1.4, 0);
    const inkEdgesGeom = new THREE.EdgesGeometry(stoneGeom, 24);
    const inkMat = new THREE.LineBasicMaterial({ color: 0x0b0f12 });
    this.disposables.push(stoneGeom, inkEdgesGeom, inkMat);

    for (const stone of secretDef.stones) {
      const sx = centerX + stone.dx;
      const sz = centerZ + stone.dz;
      const sy = this.map.getHeightM(sx, sz);

      const pillarMat = new THREE.MeshStandardMaterial({
        color: 0x4b555d,
        roughness: 0.88,
        metalness: 0.08,
        emissive: new THREE.Color(0x10282c),
        emissiveIntensity: 0.35,
      });
      const pillar = new THREE.Mesh(stoneGeom, pillarMat);
      pillar.position.set(sx, sy, sz);
      pillar.rotation.y = stone.index * 1.1 + 0.3;
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      const inkLines = new THREE.LineSegments(inkEdgesGeom, inkMat);
      pillar.add(inkLines);
      this.scene.add(pillar);

      const ringMat = new THREE.MeshBasicMaterial({
        map: this.markersTex ?? undefined,
        color: 0x8ccad4,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(runeGeom, ringMat);
      ring.position.set(sx, sy + 0.09, sz);
      ring.scale.setScalar(2.4);
      ring.renderOrder = 6;
      this.scene.add(ring);

      this.disposables.push(pillarMat, ringMat);
      this.standingStoneVisuals.push({
        secretId: secretDef.id,
        stoneIndex: stone.index,
        ring,
        ringMat,
        pillar,
        pillarMat,
        baseY: sy,
        phase: stone.index * 2.1,
      });

      addPick({
        id: `secret:${secretDef.id}:stone:${stone.index}`,
        kind: 'secret',
        name: `${secretDef.id}_stone_${stone.index}`,
        label: `${stone.glyphName} (${stone.glyphSymbol})`,
        x: sx,
        y: sy,
        z: sz,
        interactRadius: 4.8,
        secretId: secretDef.id,
        stoneIndex: stone.index,
      });
    }
  }

  private async loadDynamicTokens(): Promise<void> {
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

    // Build universal contact AO InstancedMesh sized for static props + hero + boat + NPCs
    this.buildUniversalContactAo(npcPicks.length);

    const livingNpcRefs: LivingNpcRef[] = [];
    const hideUi = this.uiPhase === 'title' || this.uiPhase === 'class_select';

    for (let i = 0; i < npcPicks.length; i++) {
      const pick = npcPicks[i];
      const tex = npcTexList[i];
      if (!tex) continue;

      const actor = this.createTokenActor(tex, pick.x, pick.y, pick.z, 1.75, 2.35, true);
      actor.mesh.name = `npc_token_${pick.npcId}`;

      let badgeMesh: THREE.Mesh;
      if (this.markersTex && this.npcReadyGeom) {
        const bMat = new THREE.MeshBasicMaterial({
          map: this.markersTex,
          transparent: true,
          opacity: 0.96,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        badgeMesh = new THREE.Mesh(this.npcReadyGeom, bMat);
        this.disposables.push(bMat);
      } else {
        const bGeom = new THREE.PlaneGeometry(0.9, 0.9);
        const bMat = new THREE.MeshBasicMaterial({
          color: '#f4bf54',
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        badgeMesh = new THREE.Mesh(bGeom, bMat);
        this.disposables.push(bGeom, bMat);
      }
      badgeMesh.scale.set(0.98, 0.98, 1);
      badgeMesh.rotation.x = TILT_RAD;
      badgeMesh.position.set(pick.x, pick.y + 3.05, pick.z);
      badgeMesh.visible = !hideUi;
      badgeMesh.renderOrder = 9;
      this.scene.add(badgeMesh);

      const nv: NpcVisualEntry = {
        npcId: pick.npcId,
        actor,
        badgeMesh,
        badgeActiveState: 'ready',
        pickTarget: pick,
        aoIndex: this.npcAoStartIndex >= 0 ? this.npcAoStartIndex + livingNpcRefs.length : -1,
        x: pick.x,
        z: pick.z,
        y: pick.y,
      };
      this.npcVisuals.push(nv);
      livingNpcRefs.push({
        npcId: pick.npcId,
        actor: nv.actor,
        badgeObject: badgeMesh,
        pickTarget: pick,
        x: pick.x,
        y: pick.y,
        z: pick.z,
      });
    }

    this.livingActors.registerNpcs(livingNpcRefs);
  }

  public setUiMode(phase: ScreenPhase): void {
    this.uiPhase = phase;
  }

  public syncEnvironment(renderer: THREE.WebGLRenderer, elapsedSec: number): void {
    this.atmosphereFx.syncEnvironment(renderer, elapsedSec);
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
    this.uiPhase = store.screenPhase;
    const hideUiMarkers = this.uiPhase === 'title' || this.uiPhase === 'class_select';
    const isBoat = store.mode === 'EXPLORATION_BOAT';
    const veilNorm = Math.max(0, Math.min(1, store.veilPressure / 100));
    const oilRatio = store.lanternOn ? Math.max(0, Math.min(1, store.lanternOil / 100)) : 0;
    this.timeUniform.value = elapsedSec;

    const focusX = isBoat ? runtimeState.boat.x : runtimeState.player.x;
    const focusZ = isBoat ? runtimeState.boat.z : runtimeState.player.z;
    const focusY = isBoat ? SEA_LEVEL_Y + 0.5 : runtimeState.player.y;

    // 1. Live lantern world pos (real swinging boat prow flame when rowing!)
    const hasBoatLantern = isBoat && this.livingActors.getBoatLanternWorldPos(this.tmpLanternPos);
    if (!hasBoatLantern) {
      this.tmpLanternPos.set(focusX, focusY + (isBoat ? 2.4 : 2.15), focusZ + 0.7);
    }

    // 2. Live day/night cycle, weather lighting, PMREM-ready state, GPU rain, mist, smoke, embers
    const atmo = this.atmosphereFx.update(
      dt,
      elapsedSec,
      this.camTarget.x,
      this.camTarget.y - 1.15,
      this.camTarget.z,
      veilNorm,
      oilRatio,
      store.havreUpgrades.lighthouseLit,
      this.tmpLanternPos
    );
    this.tmpFogColor.set(atmo.fogColorHex);
    const fog = this.scene.fog as THREE.FogExp2;
    const effectiveWaveScale = this.seaMat.uniforms.uWaveScale.value as number;
    const wpUniforms = this.seaMat.uniforms.uWhirlpools.value as THREE.Vector4[];

    // 3. Find NPC focus target for dual Bayer occlusion (dialogue target OR closest NPC within 10m)
    let hasNpcFocus = false;
    if (!isBoat) {
      if (store.activeNpcId) {
        const nv = this.npcVisuals.find((n) => n.npcId === store.activeNpcId);
        if (nv) {
          this.tmpNpcFocusVec.set(nv.x, nv.y, nv.z);
          hasNpcFocus = true;
        }
      }
      if (!hasNpcFocus) {
        let bestD = 10.5;
        for (let i = 0; i < this.npcVisuals.length; i++) {
          const nv = this.npcVisuals[i];
          const d = Math.hypot(nv.x - runtimeState.player.x, nv.z - runtimeState.player.z);
          if (d < bestD) {
            bestD = d;
            this.tmpNpcFocusVec.set(nv.x, nv.y, nv.z);
            hasNpcFocus = true;
          }
        }
      }
    }

    // Push live wind + dual hero/NPC occlusion uniforms to props & 3D buildings
    this.windStrengthUniform.value = atmo.windStrength;
    this.heroPosUniform.value.set(
      runtimeState.player.x,
      runtimeState.player.y,
      runtimeState.player.z
    );
    this.heroOccludeActiveUniform.value = isBoat ? 0.0 : 1.0;
    this.npcFocusPosUniform.value.copy(this.tmpNpcFocusVec);
    this.npcOccludeActiveUniform.value = hasNpcFocus ? 1.0 : 0.0;

    if (this.buildings3d) {
      this.buildings3d.update({
        windowGlow: atmo.windowGlow,
        heroPos: this.heroPosUniform.value,
        heroOccludeActive: !isBoat,
        npcFocusPos: hasNpcFocus ? this.tmpNpcFocusVec : null,
        fogColor: this.tmpFogColor,
        fogDensity: fog.density,
        fogHeightFalloff: atmo.fogHeightFalloff,
        fogHeightBase: 0,
      });
    }

    // Warm golden doorway spill ground decals beneath 3D building doorAnchors
    const spillOp = Math.max(0, (atmo.windowGlow - 0.22) / 0.78) * 0.27;
    for (let i = 0; i < this.doorDecalMats.length; i++) {
      this.doorDecalMats[i].opacity = spillOp;
    }

    // 4. Living hero, composite rigged boat, NPC strolls/craft, gulls & sea shadows
    this.livingActors.update(dt, elapsedSec, isBoat, atmo, effectiveWaveScale, wpUniforms);

    // Sync dynamic contact AO slots (hero, boat, strolling NPCs)
    if (this.contactAoInstanced) {
      if (this.heroAoIndex >= 0) {
        if (isBoat) {
          this.tmpMatrix.compose(this.tmpPos.set(0, -50, 0), this.tmpIdentityQuat, this.tmpScale.set(0, 0, 0));
        } else {
          this.tmpMatrix.compose(
            this.tmpPos.set(runtimeState.player.x, runtimeState.player.y + 0.035, runtimeState.player.z),
            this.tmpIdentityQuat,
            this.tmpScale.set(1.85, 1.35, 1)
          );
        }
        this.contactAoInstanced.setMatrixAt(this.heroAoIndex, this.tmpMatrix);
      }
      if (this.boatAoIndex >= 0) {
        const b = runtimeState.boat;
        const bWave = sampleSeaWaveY(b.x, b.z, elapsedSec, effectiveWaveScale, this.map, wpUniforms);
        this.tmpMatrix.compose(
          this.tmpPos.set(b.x, SEA_LEVEL_Y + bWave + 0.04, b.z),
          this.tmpIdentityQuat,
          this.tmpScale.set(4.5, 2.3, 1)
        );
        this.contactAoInstanced.setMatrixAt(this.boatAoIndex, this.tmpMatrix);
      }
      const npcCoords = this.livingActors.getNpcPositions();
      for (let i = 0; i < npcCoords.length; i++) {
        const nc = npcCoords[i];
        const nv = this.npcVisuals[i];
        if (nv) {
          nv.x = nc.x;
          nv.y = nc.y;
          nv.z = nc.z;
          if (nv.aoIndex >= 0) {
            this.tmpMatrix.compose(
              this.tmpPos.set(nc.x, nc.y + 0.035, nc.z),
              this.tmpIdentityQuat,
              this.tmpScale.set(1.75, 1.28, 1)
            );
            this.contactAoInstanced.setMatrixAt(nv.aoIndex, this.tmpMatrix);
          }
        }
      }
      this.contactAoInstanced.instanceMatrix.needsUpdate = true;
    }

    // 5. Boat wake chevrons raised above wave crest (`+0.16`, zero z-fighting!)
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
      const wWave = sampleSeaWaveY(w.x, w.z, elapsedSec, effectiveWaveScale, this.map, wpUniforms);
      w.mesh.position.set(w.x, SEA_LEVEL_Y + wWave + 0.16, w.z);
      w.mesh.rotation.y = w.yaw;
      const spread = 0.85 + (1.0 - w.life) * 1.35;
      w.mesh.scale.set(spread, 1, spread);
      w.mat.opacity = w.life * w.life * (0.58 - atmo.nightFactor * 0.18);
    }

    // 6. P0-4 Physical heroLantern (`decay = 2.0`, daytime floor `0.08`, distance `15m`)
    const flicker = 1.0 + Math.sin(elapsedSec * 7.3) * 0.06 + Math.cos(elapsedSec * 12.1) * 0.03;
    const heroDayNight = 0.08 + atmo.nightFactor * 1.15;
    this.heroLantern.position.copy(this.tmpLanternPos);
    this.heroLantern.color.set(atmo.nightFactor > 0.35 ? '#ffaa44' : '#ffbe6b');
    this.heroLantern.intensity =
      oilRatio > 0 ? (3.6 + oilRatio * 3.8) * heroDayNight * flicker : 0;
    this.heroLantern.distance = 15;

    // 7. Assign pooled dynamic PointLights (`decay = 2.0`, daytime floor `0.08`)
    this.updatePooledLights(
      focusX,
      focusZ,
      elapsedSec,
      store.havreUpgrades.lighthouseLit,
      atmo.windowGlow
    );

    // 8. Sea shader uniforms (strictly 0.0 in daylight; smooth dusk/night reflection gate)
    this.seaMat.uniforms.uTime.value = elapsedSec;
    this.seaMat.uniforms.uLanternPos.value.copy(this.tmpLanternPos);
    const duskGlowGate = THREE.MathUtils.smoothstep(atmo.windowGlow, 0.18, 0.75);
    this.seaMat.uniforms.uLanternIntensity.value = oilRatio * flicker * duskGlowGate * 0.72;

    const beaconUniforms = this.seaMat.uniforms.uBeacons.value as THREE.Vector4[];
    for (let k = 0; k < 4; k++) beaconUniforms[k].set(0, 0, 0, 0);
    if (duskGlowGate > 0.01) {
      let bIdx = 0;
      const sorted = this.waterBeaconCandidates
        .map((c) => ({ c, d2: (c.x - focusX) ** 2 + (c.z - focusZ) ** 2 }))
        .sort((a, b) => a.d2 - b.d2);
      for (let i = 0; i < sorted.length && bIdx < 4; i++) {
        const s = sorted[i];
        if (s.d2 > 80 * 80) break;
        const elev = this.map.getTileElevation(s.c.x, s.c.z);
        const by = elev === 0 ? SEA_LEVEL_Y + 2.8 : getElevationHeightM(elev) + 2.2;
        beaconUniforms[bIdx].set(
          s.c.x,
          by,
          s.c.z,
          Math.min(0.95, s.c.intensity * duskGlowGate * 0.65)
        );
        bIdx += 1;
      }
    }

    for (let i = 0; i < this.whirlpoolMeshes.length; i++) {
      const wp = this.whirlpoolMeshes[i];
      wp.mat.uniforms.uTime.value = elapsedSec;
      wp.mat.uniforms.uFogColor.value.copy(this.tmpFogColor);
      wp.mat.uniforms.uNightFactor.value = atmo.nightFactor;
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
      // Tint fog cards strictly by live fogColorTmp & damp at night so they never glow cyan
      mat.color.copy(this.tmpFogColor);
      mat.opacity = Math.max(
        0.06,
        (0.24 + veilNorm * 0.14 - lanternClear) * (1.0 - atmo.nightFactor * 0.35)
      );
    }

    // 9. NPC BD badges (hidden completely on title & class_select!)
    for (let i = 0; i < this.npcVisuals.length; i++) {
      const nv = this.npcVisuals[i];
      nv.badgeMesh.visible = !hideUiMarkers;
      if (hideUiMarkers) continue;
      const npcState = store.npcs[nv.npcId];
      const ready = npcState ? npcState.lastDuelCycle !== store.expeditionCycle : false;
      const wantKey = ready ? 'ready' : 'done';
      if (nv.badgeActiveState !== wantKey && this.npcReadyGeom && this.npcDoneGeom) {
        nv.badgeActiveState = wantKey;
        nv.badgeMesh.geometry = ready ? this.npcReadyGeom : this.npcDoneGeom;
      }
    }

    // 10. Dynamic swappable props & inked markers (hidden during title & class_select)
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
    for (let i = 0; i < this.standingStoneVisuals.length; i++) {
      const sv = this.standingStoneVisuals[i];
      const unlocked = store.unlockedSecretIds.includes(sv.secretId);
      const progress = store.standingStoneProgress[sv.secretId] ?? [];
      const attuned = progress.includes(sv.stoneIndex);
      sv.ring.visible = !hideUiMarkers;
      if (unlocked) {
        sv.ringMat.color.setHex(0xf2c96d);
        sv.ringMat.opacity = 0.5;
        sv.pillarMat.emissive.setHex(0x6b4e16);
        sv.pillarMat.emissiveIntensity = 0.65;
      } else if (attuned) {
        sv.ringMat.color.setHex(0x5bf2eb);
        sv.ringMat.opacity = 0.8 + Math.sin(elapsedSec * 4.2 + sv.phase) * 0.15;
        sv.pillarMat.emissive.setHex(0x1b7a78);
        sv.pillarMat.emissiveIntensity = 0.95;
      } else {
        sv.ringMat.color.setHex(0x88aab5);
        sv.ringMat.opacity = 0.36 + Math.sin(elapsedSec * 2.0 + sv.phase) * 0.1;
        sv.pillarMat.emissive.setHex(0x0f2026);
        sv.pillarMat.emissiveIntensity = 0.25;
      }
      sv.ring.rotation.y = elapsedSec * (attuned ? 0.55 : 0.18) + sv.phase;
    }
    for (let i = 0; i < this.hiddenCoveBeacons.length; i++) {
      const cb = this.hiddenCoveBeacons[i];
      const discovered = store.discoveredCoveIds.includes(cb.coveId);
      cb.ring.visible = !hideUiMarkers && !discovered;
      if (cb.ring.visible) {
        cb.ring.rotation.y = elapsedSec * 0.24 + cb.phase;
        cb.ring.scale.setScalar(6.2 + Math.sin(elapsedSec * 1.8 + cb.phase) * 0.55);
        cb.ringMat.opacity = 0.42 + Math.sin(elapsedSec * 2.2 + cb.phase) * 0.14;
      }
    }
    for (let i = 0; i < this.buoyActors.length; i++) {
      const buoy = this.buoyActors[i];
      buoy.mesh.position.y = SEA_LEVEL_Y + Math.sin(elapsedSec * 1.9 + 1.1 + i) * 0.18;
      buoy.mesh.rotation.z = Math.sin(elapsedSec * 1.5 + i) * 0.09;
    }

    for (let i = 0; i < this.exitBeaconGroups.length; i++) {
      const bg = this.exitBeaconGroups[i];
      bg.group.visible = !hideUiMarkers;
      if (hideUiMarkers) continue;
      const bob = Math.sin(elapsedSec * 2.0 + bg.phase) * 0.14;
      bg.group.position.y = bg.baseY + bob;
      bg.runeRing.rotation.y = elapsedSec * 0.35;
      bg.runeRing.scale.setScalar(4.8 + Math.sin(elapsedSec * 2.4 + bg.phase) * 0.32);
      bg.buoyQuad.rotation.z = Math.sin(elapsedSec * 1.6 + bg.phase) * 0.07;
    }
    for (let i = 0; i < this.steleMarkers.length; i++) {
      const sm = this.steleMarkers[i];
      sm.ring.visible = !hideUiMarkers;
      sm.glyph.visible = !hideUiMarkers;
      if (hideUiMarkers) continue;
      const read = store.readSteles.includes(sm.steleId);
      const pulse = 0.78 + Math.sin(elapsedSec * 2.6 + sm.phase) * 0.22;
      sm.ring.rotation.y = elapsedSec * 0.25;
      sm.ringMat.opacity = read ? 0.24 : 0.62 * pulse;
      sm.glyph.position.y = sm.baseY + Math.sin(elapsedSec * 2.1 + sm.phase) * 0.14;
      sm.glyphMat.opacity = read ? 0.22 : 0.72 * pulse;
    }
    for (let i = 0; i < this.encounterRuneMeshes.length; i++) {
      const em = this.encounterRuneMeshes[i];
      em.visible = !hideUiMarkers;
      if (!hideUiMarkers) {
        em.rotation.y = elapsedSec * 0.18 + i * 0.7;
      }
    }
    this.forageMarkers.forEach((mesh, id) => {
      const harvested = store.harvestedForageIds.includes(id);
      mesh.visible = !hideUiMarkers && !harvested;
      if (mesh.visible) {
        mesh.rotation.z = Math.sin(elapsedSec * 2.4) * 0.06;
      }
    });

    // 11. Contextual inked diamond chevron & rune ring (hidden on title & class_select)
    const ringTargetId = hideUiMarkers ? null : this.hoveredTargetId ?? activePromptTargetId;
    const rt = ringTargetId ? this.pickTargets.find((t) => t.id === ringTargetId) : null;
    if (rt) {
      this.interactRing.visible = true;
      this.interactRing.position.set(rt.x, rt.y + 0.12, rt.z);
      const pulse = 1.0 + Math.sin(elapsedSec * 5.0) * 0.07;
      const baseR =
        rt.kind === 'exit_zone'
          ? 5.2
          : rt.kind === 'encounter' || rt.kind === 'plate'
            ? 3.8
            : 2.5;
      this.interactRing.scale.setScalar(baseR * pulse);
      this.interactRing.rotation.y = elapsedSec * 0.85;
      (this.interactRing.material as THREE.MeshBasicMaterial).color.set(
        rt.kind === 'encounter'
          ? '#e88e52'
          : rt.kind === 'secret' || rt.kind === 'vista' || rt.kind === 'stele'
            ? '#8ce8e2'
            : '#f2cb72'
      );

      this.interactChevron.visible = true;
      this.interactChevron.position.set(
        rt.x,
        rt.y + (rt.kind === 'npc' ? 4.15 : 2.65) + Math.sin(elapsedSec * 4.2) * 0.18,
        rt.z
      );
      this.interactChevron.scale.setScalar(0.95 + Math.sin(elapsedSec * 4.2) * 0.08);
    } else {
      this.interactRing.visible = false;
      this.interactChevron.visible = false;
    }

    // 12. Angular 12-sided overworld [R] spell shockwave ring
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

    // 13. Open oblique HD-2D camera follow: 48m foot / 50m monoliths & fanal / 56m boat
    const desiredDist = this.resolveTargetCamDist(isBoat, focusX, focusZ);
    this.camDist += (desiredDist - this.camDist) * Math.min(1, dt * 3.0);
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
      this.camTarget.y + Math.sin(CAMERA_PITCH_RAD) * this.camDist + sy,
      this.camTarget.z + Math.cos(CAMERA_PITCH_RAD) * this.camDist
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

    // Physical decay = 2.0 with subtle daytime floor 0.08 and warm golden night pools
    const lampDayNightMult = 0.08 + windowGlow * 1.25;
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
          ? SEA_LEVEL_Y + 3.0
          : getElevationHeightM(elev) + 2.45;
      slot.light.position.set(src.x, baseY, src.z);
      slot.light.color.set(src.color);
      const isFanal = src.name === 'fanal_beacon_fire' || src.name === 'fanal_nolwenn_fire';
      const basePower = isFanal && lighthouseLit ? 12.5 : 8.2;
      const kindMult = src.kind === 'rune' ? 0.10 + windowGlow * 0.85 : lampDayNightMult;
      const flick =
        1.0 +
        Math.sin(elapsedSec * (src.kind === 'rune' ? 2.4 : 6.1) + i * 1.9) *
          src.flicker *
          0.45;
      slot.light.intensity = src.intensity * basePower * kindMult * flick;
      slot.light.distance = Math.min(24, Math.max(10, src.radius * (isFanal && lighthouseLit ? 1.55 : 1.15)));
    }
  }

  public dispose(): void {
    this.disposed = true;
    for (let i = 0; i < this.npcVisuals.length; i++) {
      assetCache.pinTexture(`npcs/${this.npcVisuals[i].npcId}/token.webp`, false, 'srgb', true);
    }
    this.buildings3d?.dispose();
    this.buildings3d = null;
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
    this.doorDecalMats = [];
    this.cairnActors = [];
    this.spectralCacheActors.clear();
    this.salvageActors.clear();
    this.buoyActors = [];
    this.exitBeaconGroups = [];
    this.steleMarkers = [];
    this.encounterRuneMeshes = [];
    this.forageMarkers.clear();
    this.standingStoneVisuals = [];
    this.hiddenCoveBeacons = [];
    this.npcVisuals = [];
    this.pickProxyMeshes = [];
    this.lightCandidates = [];
    this.waterBeaconCandidates = [];
    this.propInstanced = null;
    this.propExtInstanced = null;
    this.contactAoInstanced = null;
    this.propMat = null;
    this.propDepthMat = null;
    this.propExtMat = null;
    this.propExtDepthMat = null;
  }
}
