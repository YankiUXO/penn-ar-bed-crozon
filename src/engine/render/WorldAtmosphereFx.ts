import * as THREE from 'three';
import {
  evaluateAtmosphere,
  type AtmosphereSample,
} from '../../config/atmosphere';
import {
  runtimeState,
  useGameStore,
  type GraphicsQuality,
} from '../../state/gameStore';
import { soundEngine } from '../audio/soundEngine';
import {
  BUILDING_3D_IDS,
  SEA_LEVEL_Y,
  type ParsedMapData,
  type PropAtlasEntry,
  type TerrainBuildResult,
} from '../world/tiledLoader';
import type { BuildingAnchor } from './Building3dFactory';

// ============================================================================
// PENN-AR-BED V2 — LIVING WORLD ATMOSPHERE & WEATHER FX (PASS 2 BD OVERHAUL)
//   - Evaluates live day/night cycle + Breton weather curves each frame
//   - Procedural dynamic PMREM sky/cloud/sun/moon environment (`128×64` canvas,
//     throttled cleanly on phase/weather/color change)
//   - Drives terrainBuild.setAtmosphereUniforms (cloud shadows, puddles, height fog)
//   - 360° layered Breton headland silhouettes sized cleanly for 48–56m camera
//   - 2-layer camera-aligned GPU InstancedMesh rain with night lantern specular glints
//   - World-space coastal mist ribbons tinted strictly by live fogColor (no cyan night glow)
//   - Chimney smoke anchored on building3d.chimneyAnchors (×0.4 night opacity, ash-slate)
//   - Hearth/brazier ShaderMaterial ember fade ramp (gold -> ember red -> 0)
//   - Legacy window glow quads stripped from BUILDING_3D_IDS (native trimsheet emissives)
// ============================================================================

const TILT_RAD = -18 * (Math.PI / 180);
const TILT_COS = Math.cos(TILT_RAD);
const TILT_SIN = Math.sin(TILT_RAD);

interface PropFxAnchor {
  windows?: ReadonlyArray<[number, number, number, number, boolean]>; // [xNorm, yNorm, wM, hM, isLantern]
  chimneys?: ReadonlyArray<[number, number]>; // [xNorm, yNorm]
  flame?: { xNorm: number; yNorm: number; row: 0 | 1; w: number; h: number; alwaysOn: boolean };
  beacon?: { xNorm: number; yNorm: number; isFanal: boolean };
}

// Keep anchors for non-3D emissives (street_lantern, hearth_fire, forge_anvil, cardinal_beacon)
// and fallback flame/beacon offsets on fanal & forge_awning.
const PROP_FX_ANCHORS: Record<string, PropFxAnchor> = {
  forge_awning: {
    flame: { xNorm: 0.145, yNorm: 0.37, row: 1, w: 1.05, h: 1.25, alwaysOn: true },
  },
  hearth_fire: {
    flame: { xNorm: 0.0, yNorm: 0.26, row: 0, w: 2.35, h: 2.65, alwaysOn: true },
  },
  fanal: {
    flame: { xNorm: 0.0, yNorm: 0.72, row: 1, w: 1.55, h: 2.0, alwaysOn: true },
    beacon: { xNorm: 0.0, yNorm: 0.80, isFanal: true },
  },
  street_lantern: {
    flame: { xNorm: 0.23, yNorm: 0.53, row: 1, w: 0.38, h: 0.52, alwaysOn: false },
    windows: [[0.23, 0.585, 0.82, 0.76, true]],
  },
  forge_anvil: {
    flame: { xNorm: 0.08, yNorm: 0.48, row: 1, w: 0.46, h: 0.56, alwaysOn: true },
  },
  cardinal_beacon: {
    beacon: { xNorm: 0.0, yNorm: 0.87, isFanal: false },
  },
};

const SURF_PROP_IDS = new Set<string>([
  'sea_arch',
  'sea_needle',
  'sea_stack',
  'reef_cluster',
]);

function makeSheetFrameGeom(
  col: number,
  row: number,
  cols = 4,
  rows = 4,
  inset = 0.005,
  pivotBottom = true
): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(1, 1);
  if (pivotBottom) geom.translate(0, 0.5, 0);
  const uv = geom.attributes.uv as THREE.BufferAttribute;
  const u0 = col / cols + inset;
  const u1 = (col + 1) / cols - inset;
  const vTop = row / rows + inset;
  const vBot = (row + 1) / rows - inset;
  for (let i = 0; i < uv.count; i++) {
    const isRight = i % 2 === 1;
    const isTop = i < 2;
    uv.setXY(i, isRight ? u1 : u0, isTop ? vTop : vBot);
  }
  uv.needsUpdate = true;
  return geom;
}

function makeRadialGlowTexture(
  innerRgba: string,
  midRgba: string,
  outerRgba: string
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0.0, innerRgba);
    g.addColorStop(0.42, midRgba);
    g.addColorStop(1.0, outerRgba);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeWindowGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const outer = ctx.createRadialGradient(64, 64, 10, 64, 64, 58);
    outer.addColorStop(0.0, 'rgba(255, 214, 134, 0.72)');
    outer.addColorStop(0.45, 'rgba(255, 174, 78, 0.26)');
    outer.addColorStop(1.0, 'rgba(255, 128, 30, 0.0)');
    ctx.fillStyle = outer;
    ctx.fillRect(0, 0, size, size);

    const inner = ctx.createRadialGradient(64, 64, 2, 64, 64, 26);
    inner.addColorStop(0.0, 'rgba(255, 240, 198, 0.88)');
    inner.addColorStop(0.65, 'rgba(255, 206, 114, 0.34)');
    inner.addColorStop(1.0, 'rgba(255, 176, 80, 0.0)');
    ctx.fillStyle = inner;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeSmokePuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const blobs: ReadonlyArray<[number, number, number, number]> = [
      [64, 64, 44, 0.50],
      [44, 70, 32, 0.34],
      [82, 58, 34, 0.32],
      [60, 44, 28, 0.28],
    ];
    for (const [bx, by, br, ba] of blobs) {
      const g = ctx.createRadialGradient(bx, by, 4, bx, by, br);
      g.addColorStop(0, `rgba(192, 190, 188, ${ba})`);
      g.addColorStop(0.6, `rgba(136, 138, 140, ${ba * 0.45})`);
      g.addColorStop(1, 'rgba(98, 102, 106, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeMistRibbonTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const blobs: ReadonlyArray<[number, number, number, number, number]> = [
      [128, 66, 98, 42, 0.34],
      [78, 72, 68, 32, 0.24],
      [182, 62, 66, 30, 0.22],
    ];
    for (const [cx, cy, rx, ry, a] of blobs) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, 8, 0, 0, rx);
      g.addColorStop(0, `rgba(218, 224, 228, ${a})`);
      g.addColorStop(0.55, `rgba(170, 180, 186, ${a * 0.42})`);
      g.addColorStop(1, 'rgba(130, 142, 150, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeLighthouseBeamTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0.0, 'rgba(255, 228, 162, 0.56)');
    g.addColorStop(0.18, 'rgba(255, 208, 128, 0.28)');
    g.addColorStop(0.65, 'rgba(235, 198, 122, 0.09)');
    g.addColorStop(1.0, 'rgba(215, 188, 120, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.43);
    ctx.lineTo(w, 0);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h * 0.57);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeHorizonRidgeTexture(
  seed: number,
  peaks: number,
  heightBase: number,
  heightAmp: number
): THREE.CanvasTexture {
  const w = 1024;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const pts: number[] = [];
    for (let x = 0; x <= w; x += 2) {
      const t = (x / w) * Math.PI * 2;
      const ridgeA = Math.sin(t * peaks + seed) * 0.42;
      const ridgeB = Math.sin(t * (peaks * 2 + 1) - seed * 1.7) * 0.24;
      const ridgeC = Math.cos(t * (peaks * 4 - 1) + seed * 2.3) * 0.14;
      const headland = Math.max(0, Math.sin(t * 3 + seed * 0.9)) * 0.35;
      const crag = Math.sin(t * 19 + seed * 3.1) * 0.06;
      const normH = Math.max(
        0.06,
        Math.min(0.95, heightBase + (ridgeA + ridgeB + ridgeC + headland + crag) * heightAmp)
      );
      pts.push(normH);
    }

    const grad = ctx.createLinearGradient(0, h * 0.15, 0, h);
    grad.addColorStop(0.0, 'rgba(218, 224, 230, 0.96)');
    grad.addColorStop(0.62, 'rgba(182, 192, 202, 0.90)');
    grad.addColorStop(0.86, 'rgba(148, 160, 170, 0.58)');
    grad.addColorStop(1.0, 'rgba(148, 160, 170, 0.0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i < pts.length; i++) {
      ctx.lineTo(i * 2, h * (1 - pts[i]));
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeRainLayer(
  count: number,
  seedOffset: number,
  boxW: number,
  boxH: number,
  boxD: number,
  dropLen: number,
  dropWidth: number,
  speedMult: number,
  baseOpacity: number
): { mesh: THREE.InstancedMesh; mat: THREE.ShaderMaterial; geom: THREE.InstancedBufferGeometry } {
  const baseQuad = new THREE.PlaneGeometry(1, 1);
  const geom = new THREE.InstancedBufferGeometry();
  geom.index = baseQuad.index;
  geom.attributes.position = baseQuad.attributes.position;
  geom.attributes.uv = baseQuad.attributes.uv;
  geom.instanceCount = count;

  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const h1 = Math.sin((i + seedOffset) * 12.9898) * 43758.5453;
    const h2 = Math.sin((i + seedOffset) * 78.233) * 43758.5453;
    const h3 = Math.sin((i + seedOffset) * 39.425) * 43758.5453;
    const h4 = Math.sin((i + seedOffset) * 93.117) * 43758.5453;
    seeds[i * 4 + 0] = h1 - Math.floor(h1);
    seeds[i * 4 + 1] = h2 - Math.floor(h2);
    seeds[i * 4 + 2] = h3 - Math.floor(h3);
    seeds[i * 4 + 3] = h4 - Math.floor(h4);
  }
  geom.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  baseQuad.dispose();

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFocusPos: { value: new THREE.Vector3(80, 2, 120) },
      uBoxSize: { value: new THREE.Vector3(boxW, boxH, boxD) },
      uRainIntensity: { value: 0 },
      uWindStrength: { value: 0.4 },
      uDropSize: { value: new THREE.Vector2(dropWidth, dropLen) },
      uSpeedMult: { value: speedMult },
      uBaseOpacity: { value: baseOpacity },
      uBaseColor: { value: new THREE.Color('#c6d8e8') },
      uLanternPos: { value: new THREE.Vector3(80, 2, 120) },
      uLanternIntensity: { value: 0 },
      uNightFactor: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform vec3 uFocusPos;
      uniform vec3 uBoxSize;
      uniform float uRainIntensity;
      uniform float uWindStrength;
      uniform vec2 uDropSize;
      uniform float uSpeedMult;

      varying vec2 vUv;
      varying float vLanternFactor;
      varying vec3 vWorldPos;
      varying float vAlphaJitter;

      void main() {
        vUv = uv;
        float speedY = (20.0 + uRainIntensity * 18.0 + uWindStrength * 8.0) * uSpeedMult * (0.82 + aSeed.w * 0.36);
        float windX = -(3.2 + uWindStrength * 14.5) * uSpeedMult;
        float windZ = (0.8 + uWindStrength * 2.8) * uSpeedMult;

        vec3 rel;
        rel.x = mod(aSeed.x * uBoxSize.x + windX * uTime, uBoxSize.x) - uBoxSize.x * 0.5;
        rel.y = mod(aSeed.y * uBoxSize.y - speedY * uTime, uBoxSize.y) - 4.0;
        rel.z = mod(aSeed.z * uBoxSize.z + windZ * uTime, uBoxSize.z) - uBoxSize.z * 0.5;

        vec3 center = uFocusPos + rel;
        vec3 velDir = normalize(vec3(windX, -speedY, windZ));
        vec3 toCam = normalize(cameraPosition - center);
        vec3 side = normalize(cross(velDir, toCam));

        float w = uDropSize.x * (0.85 + aSeed.w * 0.35);
        float len = uDropSize.y * (0.72 + uRainIntensity * 0.55) * (0.82 + aSeed.w * 0.36);
        vec3 worldPos = center + side * (position.x * w) + velDir * (position.y * len);

        vWorldPos = worldPos;
        vAlphaJitter = 0.65 + 0.35 * aSeed.w;
        vLanternFactor = 0.0;

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uRainIntensity;
      uniform float uBaseOpacity;
      uniform vec3 uBaseColor;
      uniform vec3 uLanternPos;
      uniform float uLanternIntensity;
      uniform float uNightFactor;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vAlphaJitter;

      void main() {
        float xDist = abs(vUv.x - 0.5) * 2.0;
        float core = 1.0 - smoothstep(0.18, 0.95, xDist);
        float taper = smoothstep(0.0, 0.32, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
        float shape = core * taper;
        if (shape < 0.02) discard;

        // Stronger warm golden highlight around boat/hero lantern at night
        float lDist = length(vWorldPos - uLanternPos);
        float lanternProx = (1.0 - smoothstep(1.5, 16.0, lDist)) * uLanternIntensity;
        float nightBoost = 0.45 + uNightFactor * 0.95;
        vec3 warmGold = vec3(1.0, 0.78, 0.42);
        vec3 col = mix(uBaseColor * (1.0 - uNightFactor * 0.38), warmGold, clamp(lanternProx * 0.85, 0.0, 0.85));

        float alpha = shape * vAlphaJitter * uBaseOpacity * (0.35 + uRainIntensity * 0.65);
        alpha += shape * lanternProx * nightBoost * 0.28;
        gl_FragColor = vec4(col * clamp(alpha, 0.0, 0.68), clamp(alpha, 0.0, 0.68));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  const mesh = new THREE.InstancedMesh(geom, mat, count);
  mesh.frustumCulled = false;
  mesh.renderOrder = 14;
  mesh.visible = false;
  return { mesh, mat, geom };
}

interface FlameEntry {
  mesh: THREE.Mesh;
  row: 0 | 1;
  baseW: number;
  baseH: number;
  phase: number;
  fps: number;
  alwaysOn: boolean;
  lastFrame: number;
}

interface WindowGlowEntry {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  baseScaleX: number;
  baseScaleY: number;
  phase: number;
  isLantern: boolean;
}

interface ChimneyPuff {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  ox: number;
  oy: number;
  oz: number;
  age: number;
  maxAge: number;
  speedY: number;
  phase: number;
}

interface FanalBeamEntry {
  group: THREE.Group;
  mats: THREE.MeshBasicMaterial[];
  baseY: number;
  phase: number;
  isFanal: boolean;
}

interface SurfEntry {
  mesh: THREE.Mesh;
  baseW: number;
  baseH: number;
  phase: number;
  lastFrame: number;
}

interface MistRibbonEntry {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  baseX: number;
  baseZ: number;
  baseY: number;
  phase: number;
  speed: number;
}

export interface WorldAtmosphereFxOptions {
  scene: THREE.Scene;
  map: ParsedMapData;
  terrainBuild: TerrainBuildResult;
  hemiLight: THREE.HemisphereLight;
  dirLight: THREE.DirectionalLight;
  seaMat: THREE.ShaderMaterial;
  fxSheetTex: THREE.Texture | null;
  getAtlasEntry: (propId: string) => PropAtlasEntry | null;
  building3dAnchors?: {
    chimneyAnchors: BuildingAnchor[];
    beaconAnchors: BuildingAnchor[];
  };
  quality: GraphicsQuality;
}

export class WorldAtmosphereFx {
  private readonly scene: THREE.Scene;
  private readonly map: ParsedMapData;
  private readonly terrainBuild: TerrainBuildResult;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly seaMat: THREE.ShaderMaterial;
  private readonly isPenHir: boolean;
  private quality: GraphicsQuality;

  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly fogColorTmp = new THREE.Color();
  private readonly hemiSkyTmp = new THREE.Color();
  private readonly hemiGroundTmp = new THREE.Color();
  private readonly dirColorTmp = new THREE.Color();
  private readonly seaDeepTmp = new THREE.Color();
  private readonly seaMidTmp = new THREE.Color();
  private readonly seaCrestTmp = new THREE.Color();
  private readonly seaFoamTmp = new THREE.Color();
  private readonly sunDirTmp = new THREE.Vector3();
  private readonly horizonInnerBase = new THREE.Color('#273644');
  private readonly horizonOuterBase = new THREE.Color('#3e5060');
  private readonly smokeAshBase = new THREE.Color('#807f7d');
  private readonly lightningTint = new THREE.Color('#c8e2ff');

  private lastSample: AtmosphereSample;
  private smoothedWetness = 0;
  private audioSyncAcc = 0;
  private thunderQueue: number[] = [];

  // Procedural dynamic PMREM
  private pmremGenerator: THREE.PMREMGenerator | null = null;
  private pmremCanvas: HTMLCanvasElement;
  private pmremCtx: CanvasRenderingContext2D | null;
  private pmremCanvasTex: THREE.CanvasTexture;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private lastEnvKey = '';
  private lastEnvTimeSec = -99;
  private lastEnvFogHex = '';

  // Horizon silhouettes + distant lighthouse beacon
  private horizonInnerMat: THREE.MeshBasicMaterial;
  private horizonOuterMat: THREE.MeshBasicMaterial;
  private distantBeaconMat: THREE.SpriteMaterial;

  // Multi-layer GPU camera-aligned rain
  private rainNear: { mesh: THREE.InstancedMesh; mat: THREE.ShaderMaterial; geom: THREE.InstancedBufferGeometry };
  private rainFar: { mesh: THREE.InstancedMesh; mat: THREE.ShaderMaterial; geom: THREE.InstancedBufferGeometry };
  private rainNearCap: number;
  private rainFarCap: number;
  private mistRibbons: MistRibbonEntry[] = [];

  // fx_anim_sheet.webp frame geometry pools (4 frames per row, flipY=false)
  private flameRow0Geoms: THREE.PlaneGeometry[] = [];
  private flameRow1Geoms: THREE.PlaneGeometry[] = [];
  private surfRow3Geoms: THREE.PlaneGeometry[] = [];

  private flames: FlameEntry[] = [];
  private windows: WindowGlowEntry[] = [];
  private chimneyPuffs: ChimneyPuff[] = [];
  private fanalBeams: FanalBeamEntry[] = [];
  private surfRings: SurfEntry[] = [];
  private surfMat: THREE.MeshBasicMaterial | null = null;

  // Rising amber ember sparks (ShaderMaterial fade ramp)
  private emberPoints: THREE.Points | null = null;
  private emberMat: THREE.ShaderMaterial | null = null;
  private emberPositions: Float32Array = new Float32Array(0);
  private emberOrigins: Float32Array = new Float32Array(0);
  private emberAges: Float32Array = new Float32Array(0);
  private emberCount = 0;

  constructor(opts: WorldAtmosphereFxOptions) {
    this.scene = opts.scene;
    this.map = opts.map;
    this.terrainBuild = opts.terrainBuild;
    this.hemiLight = opts.hemiLight;
    this.dirLight = opts.dirLight;
    this.seaMat = opts.seaMat;
    this.isPenHir = opts.map.zoneId === 'pen_hir';
    this.quality = opts.quality;

    const rt = runtimeState.atmosphere;
    this.lastSample = evaluateAtmosphere({
      timeHours: rt.worldTimeHours,
      weatherFrom: rt.weatherId,
      weatherTo: rt.targetWeatherId,
      weatherBlend: rt.weatherBlend,
      veilPressure: useGameStore.getState().veilPressure,
      zoneId: this.map.zoneId,
      lightningFlash: rt.lightningFlash,
    });
    this.smoothedWetness = this.lastSample.rainIntensity * 0.65;

    // 0. Compact 128×64 procedural sky canvas for dynamic PMREM
    this.pmremCanvas = document.createElement('canvas');
    this.pmremCanvas.width = 128;
    this.pmremCanvas.height = 64;
    this.pmremCtx = this.pmremCanvas.getContext('2d');
    this.pmremCanvasTex = new THREE.CanvasTexture(this.pmremCanvas);
    this.pmremCanvasTex.mapping = THREE.EquirectangularReflectionMapping;
    this.pmremCanvasTex.colorSpace = THREE.SRGBColorSpace;
    this.pmremCanvasTex.minFilter = THREE.LinearFilter;
    this.pmremCanvasTex.magFilter = THREE.LinearFilter;
    this.disposables.push(this.pmremCanvasTex);

    // 1. 360° layered Breton headland silhouettes expanded cleanly for 48–56m camera
    const cx = this.map.widthM * 0.5;
    const cz = this.map.heightM * 0.5;
    const innerTex = makeHorizonRidgeTexture(this.isPenHir ? 1.4 : 0.3, 5, 0.34, 0.42);
    const outerTex = makeHorizonRidgeTexture(this.isPenHir ? 2.9 : 1.8, 3, 0.48, 0.46);
    const innerGeom = new THREE.CylinderGeometry(168, 168, 42, 64, 1, true);
    const outerGeom = new THREE.CylinderGeometry(194, 194, 56, 64, 1, true);

    this.horizonInnerMat = new THREE.MeshBasicMaterial({
      map: innerTex,
      color: this.horizonInnerBase.clone(),
      transparent: true,
      opacity: 0.72,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.horizonOuterMat = new THREE.MeshBasicMaterial({
      map: outerTex,
      color: this.horizonOuterBase.clone(),
      transparent: true,
      opacity: 0.54,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    const innerMesh = new THREE.Mesh(innerGeom, this.horizonInnerMat);
    innerMesh.position.set(cx, SEA_LEVEL_Y + 14, cz);
    innerMesh.renderOrder = -2;
    innerMesh.name = 'horizon_headlands_inner';

    const outerMesh = new THREE.Mesh(outerGeom, this.horizonOuterMat);
    outerMesh.position.set(cx, SEA_LEVEL_Y + 19, cz);
    outerMesh.renderOrder = -3;
    outerMesh.name = 'horizon_headlands_outer';
    this.scene.add(outerMesh, innerMesh);
    this.disposables.push(innerTex, outerTex, innerGeom, outerGeom, this.horizonInnerMat, this.horizonOuterMat);

    // Distant headland lighthouse dot on the northern/NW horizon
    const beaconTex = makeRadialGlowTexture(
      'rgba(255, 240, 190, 1.0)',
      'rgba(255, 178, 72, 0.65)',
      'rgba(255, 140, 40, 0.0)'
    );
    this.distantBeaconMat = new THREE.SpriteMaterial({
      map: beaconTex,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    });
    const beaconSprite = new THREE.Sprite(this.distantBeaconMat);
    const bAng = this.isPenHir ? -2.05 : -2.32;
    beaconSprite.position.set(
      cx + Math.cos(bAng) * 164,
      SEA_LEVEL_Y + 14.5,
      cz + Math.sin(bAng) * 164
    );
    beaconSprite.scale.set(6.5, 6.5, 1);
    beaconSprite.renderOrder = -1;
    this.scene.add(beaconSprite);
    this.disposables.push(beaconTex, this.distantBeaconMat);

    // 2. Multi-layer camera-aligned InstancedMesh rain (2 parallax depth layers)
    this.rainNearCap = 560;
    this.rainFarCap = 440;
    this.rainNear = makeRainLayer(this.rainNearCap, 1.7, 46, 26, 38, 3.25, 0.115, 1.18, 0.50);
    this.rainFar = makeRainLayer(this.rainFarCap, 41.3, 64, 34, 52, 2.35, 0.075, 0.80, 0.32);
    this.scene.add(this.rainFar.mesh, this.rainNear.mesh);
    this.disposables.push(this.rainNear.geom, this.rainNear.mat, this.rainFar.geom, this.rainFar.mat);

    // 3. Subtle world-space coastal mist ribbons drifting across the bay & shore
    const mistTex = makeMistRibbonTexture();
    const mistGeom = new THREE.PlaneGeometry(1, 1);
    const mistCount = opts.quality === 'low' ? 10 : 18;
    this.disposables.push(mistTex, mistGeom);
    for (let i = 0; i < mistCount; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: '#9aa4ac',
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(mistGeom, mat);
      const sx = 22 + (i % 4) * 8.5;
      const sy = 5.2 + (i % 3) * 1.6;
      mesh.scale.set(sx, sy, 1);
      mesh.rotation.x = TILT_RAD * 1.45;
      mesh.renderOrder = 9;
      this.scene.add(mesh);
      const ang = (i / mistCount) * Math.PI * 2;
      const dist = 24 + (i % 4) * 16;
      this.mistRibbons.push({
        mesh,
        mat,
        baseX: cx + Math.cos(ang) * dist,
        baseZ: cz + Math.sin(ang) * dist,
        baseY: SEA_LEVEL_Y + 1.5 + (i % 4) * 0.85,
        phase: i * 1.17,
        speed: 0.55 + (i % 3) * 0.25,
      });
      this.disposables.push(mat);
    }

    // 4. Shared assets for props FX: animated flames, lantern glows, smoke, lighthouse beam, surf
    if (opts.fxSheetTex) {
      for (let c = 0; c < 4; c++) {
        this.flameRow0Geoms.push(makeSheetFrameGeom(c, 0, 4, 4, 0.006, true));
        this.flameRow1Geoms.push(makeSheetFrameGeom(c, 1, 4, 4, 0.006, true));
        this.surfRow3Geoms.push(makeSheetFrameGeom(c, 3, 4, 4, 0.006, true));
      }
      this.disposables.push(...this.flameRow0Geoms, ...this.flameRow1Geoms, ...this.surfRow3Geoms);
    }

    const windowTex = makeWindowGlowTexture();
    const windowGeom = new THREE.PlaneGeometry(1, 1);
    const smokeTex = makeSmokePuffTexture();
    const smokeGeom = new THREE.PlaneGeometry(1, 1);
    const beamTex = makeLighthouseBeamTexture();
    const beamGeom = new THREE.PlaneGeometry(1, 1);
    beamGeom.translate(0.5, 0, 0);
    this.disposables.push(windowTex, windowGeom, smokeTex, smokeGeom, beamTex, beamGeom);

    const flameMat = opts.fxSheetTex
      ? new THREE.MeshBasicMaterial({
          map: opts.fxSheetTex,
          transparent: true,
          alphaTest: 0.12,
          depthWrite: false,
          side: THREE.DoubleSide,
          toneMapped: false,
        })
      : null;
    const surfMat = opts.fxSheetTex
      ? new THREE.MeshBasicMaterial({
          map: opts.fxSheetTex,
          transparent: true,
          alphaTest: 0.08,
          opacity: 0.78,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      : null;
    this.surfMat = surfMat;
    if (flameMat) this.disposables.push(flameMat);
    if (surfMat) this.disposables.push(surfMat);

    const emberSources: Array<[number, number, number]> = [];
    const has3dChimneys = Boolean(
      opts.building3dAnchors && opts.building3dAnchors.chimneyAnchors.length > 0
    );
    const has3dBeacons = Boolean(
      opts.building3dAnchors && opts.building3dAnchors.beaconAnchors.length > 0
    );

    const propLocalToWorld = (
      p: { x: number; y: number; z: number; scale: number; flipX: boolean },
      entry: PropAtlasEntry,
      xNorm: number,
      yNorm: number,
      zNudge: number
    ): [number, number, number] => {
      const dx = xNorm * entry.sizeM[0] * p.scale * (p.flipX ? -1 : 1);
      const dy = (yNorm - (1.0 - entry.pivotY) * 0.5) * entry.sizeM[1] * p.scale;
      return [
        p.x + dx,
        p.y - 0.04 + dy * TILT_COS,
        p.z + dy * TILT_SIN + zNudge,
      ];
    };

    const spawnBeam = (bx: number, by: number, bz: number, phase: number) => {
      const beamGroup = new THREE.Group();
      beamGroup.position.set(bx, by, bz);
      const matA = new THREE.MeshBasicMaterial({
        map: beamTex,
        color: '#ffd68a',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const matB = matA.clone();
      const coneA = new THREE.Mesh(beamGeom, matA);
      coneA.rotation.x = -Math.PI * 0.5;
      coneA.rotation.z = 0;
      coneA.renderOrder = 10;
      const coneB = new THREE.Mesh(beamGeom, matB);
      coneB.rotation.x = -Math.PI * 0.5;
      coneB.rotation.z = Math.PI;
      coneB.renderOrder = 10;
      const vertA = new THREE.Mesh(beamGeom, matA);
      vertA.rotation.z = 0;
      vertA.renderOrder = 10;
      beamGroup.add(coneA, coneB, vertA);
      this.scene.add(beamGroup);
      this.fanalBeams.push({
        group: beamGroup,
        mats: [matA, matB],
        baseY: by,
        phase,
        isFanal: true,
      });
      this.disposables.push(matA, matB);
    };

    if (has3dBeacons && opts.building3dAnchors) {
      opts.building3dAnchors.beaconAnchors.forEach((ba, idx) => {
        spawnBeam(ba.x, ba.y, ba.z, idx * 1.9);
        emberSources.push([ba.x, ba.y + 0.15, ba.z]);
      });
    }

    // Chimney smoke puffs anchored directly on building3d.chimneyAnchors
    if (has3dChimneys && opts.building3dAnchors) {
      const puffsPerChimney = opts.quality === 'low' ? 2 : 3;
      opts.building3dAnchors.chimneyAnchors.forEach((ch, ci) => {
        for (let pi = 0; pi < puffsPerChimney; pi++) {
          const mat = new THREE.MeshBasicMaterial({
            map: smokeTex,
            color: '#888a8c',
            transparent: true,
            opacity: 0.0,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
          const mesh = new THREE.Mesh(smokeGeom, mat);
          mesh.rotation.x = TILT_RAD;
          mesh.renderOrder = 7;
          this.scene.add(mesh);
          const maxAge = 4.8 + (pi % 3) * 0.85 + (ci % 4) * 0.25;
          this.chimneyPuffs.push({
            mesh,
            mat,
            ox: ch.x,
            oy: ch.y,
            oz: ch.z,
            age: (pi / puffsPerChimney) * maxAge,
            maxAge,
            speedY: 1.05 + (pi % 2) * 0.26,
            phase: ci * 1.37 + pi * 2.2,
          });
          this.disposables.push(mat);
        }
      });
    }

    for (let i = 0; i < this.map.props.length; i++) {
      const p = this.map.props[i];
      const entry = opts.getAtlasEntry(p.propId);
      if (!entry) continue;

      const is3dBuilding = BUILDING_3D_IDS.has(p.propId);
      const fx = PROP_FX_ANCHORS[p.propId];
      if (fx) {
        // Keep floating glows strictly for non-3D lamps/beacons (3D buildings use native emissive trimsheet)
        if (fx.windows && !is3dBuilding) {
          for (let wi = 0; wi < fx.windows.length; wi++) {
            const [xn, yn, wM, hM, isLantern] = fx.windows[wi];
            const [wx, wy, wz] = propLocalToWorld(p, entry, xn, yn, 0.12);
            const mat = new THREE.MeshBasicMaterial({
              map: windowTex,
              color: '#ffbe62',
              transparent: true,
              opacity: 0,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
              side: THREE.DoubleSide,
            });
            const mesh = new THREE.Mesh(windowGeom, mat);
            mesh.position.set(wx, wy, wz);
            mesh.rotation.x = TILT_RAD;
            mesh.scale.set(wM * p.scale, hM * p.scale, 1);
            mesh.renderOrder = 8;
            this.scene.add(mesh);
            this.windows.push({
              mesh,
              mat,
              baseScaleX: wM * p.scale,
              baseScaleY: hM * p.scale,
              phase: i * 1.37 + wi * 2.1,
              isLantern,
            });
            this.disposables.push(mat);
          }
        }

        // Animated fire quads (skip building-attached 2D flames when 3D emissive fanal/forge already handles it,
        // except keep small animated flame tips on hearth_fire, street_lantern, forge_anvil & fanal brazier)
        if (fx.flame && flameMat && this.flameRow0Geoms.length > 0) {
          if (!is3dBuilding || (p.propId === 'fanal' && !has3dBeacons)) {
            const [fxX, fxY, fxZ] = propLocalToWorld(p, entry, fx.flame.xNorm, fx.flame.yNorm, 0.22);
            const geoms = fx.flame.row === 0 ? this.flameRow0Geoms : this.flameRow1Geoms;
            const mesh = new THREE.Mesh(geoms[i % 4], flameMat);
            mesh.position.set(fxX, fxY, fxZ);
            mesh.rotation.x = TILT_RAD;
            const w = fx.flame.w * p.scale;
            const h = fx.flame.h * p.scale;
            mesh.scale.set(w, h, 1);
            mesh.renderOrder = 9;
            this.scene.add(mesh);
            this.flames.push({
              mesh,
              row: fx.flame.row,
              baseW: w,
              baseH: h,
              phase: i * 0.91,
              fps: fx.flame.row === 0 ? 8.5 : 10.0,
              alwaysOn: fx.flame.alwaysOn,
              lastFrame: i % 4,
            });
            if (fx.flame.alwaysOn && (p.propId === 'hearth_fire' || p.propId === 'fanal')) {
              emberSources.push([fxX, fxY + h * 0.35, fxZ]);
            }
          } else if (p.propId === 'forge_awning') {
            emberSources.push([p.x, p.y + 1.15, p.z + 0.5]);
          }
        }

        // Beacon pulse for cardinal_beacon (and fallback fanal if no 3D beacon anchor)
        if (fx.beacon) {
          if (fx.beacon.isFanal && !has3dBeacons) {
            const [bx, by, bz] = propLocalToWorld(p, entry, fx.beacon.xNorm, fx.beacon.yNorm, 0.14);
            spawnBeam(bx, by, bz, i * 1.9);
          } else if (!fx.beacon.isFanal) {
            const [bx, by, bz] = propLocalToWorld(p, entry, fx.beacon.xNorm, fx.beacon.yNorm, 0.14);
            const mat = new THREE.MeshBasicMaterial({
              map: windowTex,
              color: '#ffbe66',
              transparent: true,
              opacity: 0,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
              side: THREE.DoubleSide,
            });
            const mesh = new THREE.Mesh(windowGeom, mat);
            mesh.position.set(bx, by, bz + 0.12);
            mesh.scale.set(1.05, 1.05, 1);
            mesh.renderOrder = 10;
            this.scene.add(mesh);
            this.windows.push({
              mesh,
              mat,
              baseScaleX: 1.05,
              baseScaleY: 1.05,
              phase: i * 3.1,
              isLantern: true,
            });
            this.disposables.push(mat);
          }
        }
      }

      // Breaking wave surf rings around sea rocks / arches / reefs
      if (SURF_PROP_IDS.has(p.propId) && surfMat && this.surfRow3Geoms.length > 0) {
        const w = Math.max(4.5, entry.sizeM[0] * p.scale * 0.92);
        const h = Math.max(1.8, Math.min(3.4, entry.sizeM[1] * p.scale * 0.34));
        const mesh = new THREE.Mesh(this.surfRow3Geoms[i % 4], surfMat);
        mesh.position.set(p.x, SEA_LEVEL_Y + 0.08, p.z + 0.55);
        mesh.rotation.x = TILT_RAD * 1.45;
        mesh.scale.set(w, h, 1);
        mesh.renderOrder = 4;
        this.scene.add(mesh);
        this.surfRings.push({
          mesh,
          baseW: w,
          baseH: h,
          phase: (i * 1.37) % 4,
          lastFrame: i % 4,
        });
      }
    }

    // Also add embers on 3D fanal beacon if present
    if (has3dBeacons && opts.building3dAnchors) {
      opts.building3dAnchors.beaconAnchors.forEach((ba, idx) => {
        if (flameMat && this.flameRow1Geoms.length > 0) {
          const mesh = new THREE.Mesh(this.flameRow1Geoms[idx % 4], flameMat);
          mesh.position.set(ba.x, ba.y - 0.55, ba.z + 0.12);
          mesh.rotation.x = TILT_RAD;
          mesh.scale.set(1.45, 1.8, 1);
          mesh.renderOrder = 9;
          this.scene.add(mesh);
          this.flames.push({
            mesh,
            row: 1,
            baseW: 1.45,
            baseH: 1.8,
            phase: idx * 1.3,
            fps: 10.0,
            alwaysOn: true,
            lastFrame: idx % 4,
          });
        }
      });
    }

    // 5. Rising amber embers with ShaderMaterial color/alpha fade ramp (gold -> ember red -> zero)
    if (emberSources.length > 0) {
      const perSrc = opts.quality === 'low' ? 6 : 9;
      this.emberCount = emberSources.length * perSrc;
      this.emberPositions = new Float32Array(this.emberCount * 3);
      this.emberOrigins = new Float32Array(this.emberCount * 3);
      this.emberAges = new Float32Array(this.emberCount);
      for (let s = 0; s < emberSources.length; s++) {
        const [ex, ey, ez] = emberSources[s];
        for (let k = 0; k < perSrc; k++) {
          const idx = s * perSrc + k;
          this.emberOrigins[idx * 3 + 0] = ex;
          this.emberOrigins[idx * 3 + 1] = ey;
          this.emberOrigins[idx * 3 + 2] = ez;
          this.emberPositions[idx * 3 + 0] = ex;
          this.emberPositions[idx * 3 + 1] = ey;
          this.emberPositions[idx * 3 + 2] = ez;
          this.emberAges[idx] = Math.random();
        }
      }
      const emberGeom = new THREE.BufferGeometry();
      emberGeom.setAttribute('position', new THREE.BufferAttribute(this.emberPositions, 3));
      emberGeom.setAttribute('aAge', new THREE.BufferAttribute(this.emberAges, 1));
      this.emberMat = new THREE.ShaderMaterial({
        uniforms: {
          uPixelRatio: { value: Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1) },
        },
        vertexShader: /* glsl */ `
          attribute float aAge;
          uniform float uPixelRatio;
          varying float vAge;
          void main() {
            vAge = aAge;
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            float shrink = mix(1.0, 0.35, aAge);
            gl_PointSize = clamp((195.0 * shrink * uPixelRatio) / max(1.0, -mvPosition.z), 2.0, 14.0);
            gl_Position = projectionMatrix * mvPosition;
          }
        `,
        fragmentShader: /* glsl */ `
          varying float vAge;
          void main() {
            vec2 c = gl_PointCoord - vec2(0.5);
            float d = length(c) * 2.0;
            if (d > 1.0) discard;
            float soft = (1.0 - smoothstep(0.15, 1.0, d));
            // Bright orange-gold -> ember red -> zero alpha
            vec3 gold = vec3(1.0, 0.86, 0.42);
            vec3 orange = vec3(1.0, 0.48, 0.14);
            vec3 red = vec3(0.76, 0.14, 0.05);
            vec3 col = vAge < 0.38
              ? mix(gold, orange, vAge / 0.38)
              : mix(orange, red, (vAge - 0.38) / 0.62);
            float env = smoothstep(0.0, 0.10, vAge) * (1.0 - smoothstep(0.55, 1.0, vAge));
            float alpha = soft * env * 0.96;
            gl_FragColor = vec4(col * (1.15 - vAge * 0.5), alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      this.emberPoints = new THREE.Points(emberGeom, this.emberMat);
      this.emberPoints.frustumCulled = false;
      this.emberPoints.renderOrder = 11;
      this.scene.add(this.emberPoints);
      this.disposables.push(emberGeom, this.emberMat);
    }
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.quality = quality;
  }

  public notifyThunder(): void {
    this.thunderQueue.push(0.4 + Math.random() * 1.0);
  }

  public getLastSample(): AtmosphereSample {
    return this.lastSample;
  }

  public getSmoothedWetness(): number {
    return this.smoothedWetness;
  }

  /**
   * Throttled procedural PMREM generator (128×64 equirectangular canvas -> scene.environment).
   * Only regenerates when phase changes, color drifts materially, or weather transitions.
   */
  public syncEnvironment(renderer: THREE.WebGLRenderer, elapsedSec: number): void {
    const ctx = this.pmremCtx;
    if (!ctx) return;

    const atmo = this.lastSample;
    const rt = runtimeState.atmosphere;
    const wBucket = Math.round(atmo.rainIntensity * 4);
    const key = `${atmo.phase}|${atmo.hemiSkyHex}|${atmo.fogColorHex}|${wBucket}|${rt.lightningFlash > 0.15 ? 1 : 0}`;
    const timeDelta = elapsedSec - this.lastEnvTimeSec;
    if (key === this.lastEnvKey && timeDelta < 4.0) return;
    if (this.lastEnvKey !== '' && this.lastEnvFogHex === atmo.fogColorHex && timeDelta < 0.75) return;

    this.lastEnvKey = key;
    this.lastEnvTimeSec = elapsedSec;
    this.lastEnvFogHex = atmo.fogColorHex;

    if (!this.pmremGenerator) {
      this.pmremGenerator = new THREE.PMREMGenerator(renderer);
      this.pmremGenerator.compileEquirectangularShader();
    }

    const W = this.pmremCanvas.width;
    const H = this.pmremCanvas.height;

    const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
    skyGrad.addColorStop(0.0, atmo.hemiSkyHex);
    skyGrad.addColorStop(0.42, atmo.fogColorHex);
    skyGrad.addColorStop(0.54, atmo.fogColorHex);
    skyGrad.addColorStop(1.0, atmo.hemiGroundHex);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle overcast cloud veil band across upper sky
    const cloudAlpha = Math.max(0.06, (1.0 - atmo.nightFactor * 0.55) * (0.14 + atmo.rainIntensity * 0.25));
    ctx.fillStyle = atmo.nightFactor > 0.5
      ? `rgba(48, 66, 92, ${cloudAlpha.toFixed(2)})`
      : `rgba(210, 218, 224, ${cloudAlpha.toFixed(2)})`;
    ctx.fillRect(0, Math.round(H * 0.18), W, Math.round(H * 0.24));

    // Soft sun/moon directional lobe matching dirPositionOffset
    const ox = atmo.dirPositionOffset[0];
    const oy = atmo.dirPositionOffset[1];
    const oz = atmo.dirPositionOffset[2];
    const len = Math.max(1e-3, Math.hypot(ox, oy, oz));
    const u = Math.atan2(oz, ox) / (Math.PI * 2) + 0.5;
    const v = 0.5 - Math.asin(Math.max(-1, Math.min(1, oy / len))) / Math.PI;
    const sx = u * W;
    const sy = v * H;
    const discR = atmo.nightFactor > 0.5 ? 10 : 14;
    const rad = ctx.createRadialGradient(sx, sy, 1, sx, sy, discR);
    rad.addColorStop(0.0, atmo.dirColorHex);
    rad.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.globalAlpha = atmo.nightFactor > 0.5 ? 0.55 : 0.72 * (1.0 - atmo.rainIntensity * 0.5);
    ctx.fillStyle = rad;
    ctx.beginPath();
    ctx.arc(sx, sy, discR, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1.0;

    this.pmremCanvasTex.needsUpdate = true;
    const nextEnvRT = this.pmremGenerator.fromEquirectangular(this.pmremCanvasTex);
    const prevEnvRT = this.envRT;
    this.envRT = nextEnvRT;
    this.scene.environment = nextEnvRT.texture;
    if ('environmentIntensity' in this.scene) {
      (this.scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity =
        0.34 + (1.0 - atmo.nightFactor) * 0.26;
    }
    prevEnvRT?.dispose();
  }

  public update(
    dt: number,
    elapsedSec: number,
    focusX: number,
    focusY: number,
    focusZ: number,
    veilNorm: number,
    oilRatio: number,
    lighthouseLit: boolean,
    lanternPos?: THREE.Vector3
  ): AtmosphereSample {
    const rt = runtimeState.atmosphere;
    const atmo = evaluateAtmosphere({
      timeHours: rt.worldTimeHours,
      weatherFrom: rt.weatherId,
      weatherTo: rt.targetWeatherId,
      weatherBlend: rt.weatherBlend,
      veilPressure: veilNorm * 100,
      zoneId: this.map.zoneId,
      lightningFlash: rt.lightningFlash,
    });
    this.lastSample = atmo;

    // 1. Apply scene lighting, fog & sky background
    this.fogColorTmp.set(atmo.fogColorHex);
    this.hemiSkyTmp.set(atmo.hemiSkyHex);
    this.hemiGroundTmp.set(atmo.hemiGroundHex);
    this.dirColorTmp.set(atmo.dirColorHex);

    (this.scene.background as THREE.Color).copy(this.fogColorTmp);
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(this.fogColorTmp);
    const targetFogDensity = atmo.fogDensity + runtimeState.seaFogDensity * 0.011;
    fog.density += (targetFogDensity - fog.density) * Math.min(1, dt * 3.0);

    this.hemiLight.color.copy(this.hemiSkyTmp);
    this.hemiLight.groundColor.copy(this.hemiGroundTmp);
    this.hemiLight.intensity = atmo.hemiIntensity;

    this.dirLight.color.copy(this.dirColorTmp);
    this.dirLight.intensity = atmo.dirIntensity;
    this.dirLight.target.position.set(focusX, focusY + 1.15, focusZ);
    this.dirLight.position.set(
      focusX + atmo.dirPositionOffset[0],
      focusY + atmo.dirPositionOffset[1],
      focusZ + atmo.dirPositionOffset[2]
    );

    // 2. Smooth terrain rain wetness + full Pass 2 terrain atmosphere uniforms
    const wetTarget = Math.min(1.0, atmo.rainIntensity * 1.15);
    const wetRate = wetTarget > this.smoothedWetness ? 0.36 : 0.14;
    this.smoothedWetness += (wetTarget - this.smoothedWetness) * Math.min(1, dt * wetRate * 2.2);
    this.terrainBuild.setAtmosphereUniforms({
      rainWetness: this.smoothedWetness,
      timeSec: elapsedSec,
      cloudStrength: atmo.cloudShadowStrength,
      fogColor: this.fogColorTmp,
      fogDensity: fog.density,
      fogHeightFalloff: atmo.fogHeightFalloff,
    });

    // 3. Apply live sea shader uniforms (including wave scale locked to Pen-Hir base 1.45)
    const effectiveWaveScale = this.isPenHir ? Math.max(1.45, atmo.waveScale) : atmo.waveScale;
    this.seaDeepTmp.set(atmo.seaDeepHex);
    this.seaMidTmp.set(atmo.seaMidHex);
    this.seaCrestTmp.set(atmo.seaCrestHex);
    this.seaFoamTmp.set(atmo.seaFoamHex);
    this.sunDirTmp
      .set(atmo.dirPositionOffset[0], atmo.dirPositionOffset[1], atmo.dirPositionOffset[2])
      .normalize();

    this.seaMat.uniforms.uDeepColor.value.copy(this.seaDeepTmp);
    this.seaMat.uniforms.uMidColor.value.copy(this.seaMidTmp);
    this.seaMat.uniforms.uCrestColor.value.copy(this.seaCrestTmp);
    this.seaMat.uniforms.uFoamColor.value.copy(this.seaFoamTmp);
    this.seaMat.uniforms.uFogColor.value.copy(this.fogColorTmp);
    this.seaMat.uniforms.uFogDensity.value = fog.density;
    this.seaMat.uniforms.uWaveScale.value = effectiveWaveScale;
    this.seaMat.uniforms.uVeil.value = veilNorm;
    if (this.seaMat.uniforms.uSkyColor) {
      this.seaMat.uniforms.uSkyColor.value.copy(this.hemiSkyTmp);
    }
    if (this.seaMat.uniforms.uSunColor) {
      this.seaMat.uniforms.uSunColor.value.copy(this.dirColorTmp);
    }
    if (this.seaMat.uniforms.uSunDir) {
      this.seaMat.uniforms.uSunDir.value.copy(this.sunDirTmp);
    }
    if (this.seaMat.uniforms.uNightFactor) {
      this.seaMat.uniforms.uNightFactor.value = atmo.nightFactor;
    }

    // 4. Delayed thunder dispatch & throttled ambient audio modulation
    if (this.thunderQueue.length > 0) {
      for (let i = this.thunderQueue.length - 1; i >= 0; i--) {
        this.thunderQueue[i] -= dt;
        if (this.thunderQueue[i] <= 0) {
          this.thunderQueue.splice(i, 1);
          soundEngine.playDistantThunder();
        }
      }
    }
    this.audioSyncAcc += dt;
    if (this.audioSyncAcc >= 0.12) {
      this.audioSyncAcc = 0;
      soundEngine.setAtmosphereAudio({
        rainIntensity: atmo.rainIntensity,
        windStrength: atmo.windStrength,
        nightFactor: atmo.nightFactor,
        seagullActivity: atmo.seagullActivity,
        insideShelter: false,
      });
    }

    // 5. Tint 360° distant headland silhouettes strictly into live fogColor + lightning only on flash
    const flash = rt.lightningFlash;
    this.horizonInnerMat.color.copy(this.horizonInnerBase).lerp(this.fogColorTmp, 0.56);
    this.horizonOuterMat.color.copy(this.horizonOuterBase).lerp(this.fogColorTmp, 0.74);
    if (flash > 0.02) {
      this.horizonInnerMat.color.lerp(this.lightningTint, flash * 0.28);
      this.horizonOuterMat.color.lerp(this.lightningTint, flash * 0.45);
    }
    const beaconPulse = Math.pow(Math.max(0, Math.sin(elapsedSec * 1.45)), 8);
    this.distantBeaconMat.opacity = Math.max(0, (atmo.windowGlow - 0.12) * 1.05 * beaconPulse);

    // 6. Multi-layer GPU camera-aligned InstancedMesh rain
    if (atmo.rainIntensity < 0.02) {
      this.rainNear.mesh.visible = false;
      this.rainFar.mesh.visible = false;
    } else {
      const qFrac = this.quality === 'low' ? 0.34 : this.quality === 'medium' ? 0.68 : 1.0;
      const densityScale = 0.28 + atmo.rainIntensity * 0.72;
      const nearActive = Math.max(24, Math.floor(this.rainNearCap * qFrac * densityScale));
      const farActive = Math.max(20, Math.floor(this.rainFarCap * qFrac * densityScale));

      this.rainNear.mesh.visible = true;
      this.rainFar.mesh.visible = true;
      this.rainNear.geom.instanceCount = nearActive;
      this.rainFar.geom.instanceCount = farActive;

      const lx = lanternPos ? lanternPos.x : focusX;
      const ly = lanternPos ? lanternPos.y : focusY + 2.2;
      const lz = lanternPos ? lanternPos.z : focusZ + 0.6;
      const lInt = oilRatio * (0.45 + atmo.windowGlow * 0.95);

      for (const layer of [this.rainNear, this.rainFar]) {
        layer.mat.uniforms.uTime.value = elapsedSec;
        layer.mat.uniforms.uFocusPos.value.set(focusX, focusY, focusZ);
        layer.mat.uniforms.uRainIntensity.value = atmo.rainIntensity;
        layer.mat.uniforms.uWindStrength.value = atmo.windStrength;
        layer.mat.uniforms.uLanternPos.value.set(lx, ly, lz);
        layer.mat.uniforms.uLanternIntensity.value = lInt;
        layer.mat.uniforms.uNightFactor.value = atmo.nightFactor;
      }
    }

    // 7. World-space coastal mist ribbons tinted strictly by live fogColor (no cyan night glow!)
    const mistStrength = Math.max(
      0,
      Math.min(1, (fog.density - 0.0038) * 108 + veilNorm * 0.30 + (atmo.phase === 'aube' ? 0.18 : 0))
    );
    const mapCx = this.map.widthM * 0.5;
    const mapCz = this.map.heightM * 0.5;
    const wrapSpan = 148;
    for (let i = 0; i < this.mistRibbons.length; i++) {
      const mr = this.mistRibbons[i];
      if (mistStrength < 0.03) {
        mr.mesh.visible = false;
        continue;
      }
      mr.mesh.visible = true;
      const driftX =
        ((mr.baseX - mapCx - elapsedSec * (0.75 + atmo.windStrength * 2.2) * mr.speed) % wrapSpan +
          wrapSpan * 1.5) %
          wrapSpan -
        wrapSpan * 0.5;
      const driftZ = mr.baseZ + Math.cos(elapsedSec * 0.11 * mr.speed + mr.phase) * 5.0;
      mr.mesh.position.set(mapCx + driftX, mr.baseY, driftZ);
      const dHero = Math.hypot(mr.mesh.position.x - focusX, mr.mesh.position.z - focusZ);
      const lanternClear = (1.0 - Math.min(1, dHero / 18)) * oilRatio * 0.14;
      mr.mat.color.copy(this.fogColorTmp);
      if (flash > 0.02) {
        mr.mat.color.lerp(this.lightningTint, flash * 0.32);
      }
      const nightDim = 1.0 - atmo.nightFactor * 0.38;
      mr.mat.opacity = Math.max(0.0, mistStrength * 0.20 * nightDim - lanternClear);
    }

    // 8. Animated fire frames (hearth, fanal, forge anvil, street lantern)
    for (let i = 0; i < this.flames.length; i++) {
      const fl = this.flames[i];
      if (!fl.alwaysOn && atmo.windowGlow < 0.18) {
        fl.mesh.visible = false;
        continue;
      }
      fl.mesh.visible = true;
      const frame = Math.floor(elapsedSec * fl.fps + fl.phase) % 4;
      if (frame !== fl.lastFrame) {
        fl.lastFrame = frame;
        fl.mesh.geometry =
          fl.row === 0 ? this.flameRow0Geoms[frame] : this.flameRow1Geoms[frame];
      }
      const flickX = 1.0 + Math.sin(elapsedSec * 9.2 + fl.phase * 2.1) * 0.06;
      const flickY = 1.0 + Math.cos(elapsedSec * 11.4 + fl.phase * 1.7) * 0.09;
      const fanalScale = fl.row === 1 && !fl.alwaysOn ? Math.min(1, atmo.windowGlow * 1.3) : 1;
      fl.mesh.scale.set(fl.baseW * flickX * fanalScale, fl.baseH * flickY * fanalScale, 1);
    }

    // 9. Warm glowing lantern halos (street lanterns & cardinal beacons only)
    const winBase = Math.max(0, (atmo.windowGlow - 0.1) / 0.9);
    for (let i = 0; i < this.windows.length; i++) {
      const win = this.windows[i];
      const op = winBase * (win.isLantern ? 0.56 : 0.38);
      if (op < 0.015) {
        win.mesh.visible = false;
        continue;
      }
      win.mesh.visible = true;
      const flick =
        0.88 +
        Math.sin(elapsedSec * 4.3 + win.phase) * 0.08 +
        Math.cos(elapsedSec * 7.1 + win.phase * 1.3) * 0.04;
      win.mat.opacity = Math.min(0.76, op * flick);
      const sFlick = 0.96 + flick * 0.06;
      win.mesh.scale.set(win.baseScaleX * sFlick, win.baseScaleY * sFlick, 1);
    }

    // 10. Drifting downwind chimney smoke puffs (ash-slate, ×0.4 opacity at night)
    const smokeWindX = -(1.8 + atmo.windStrength * 5.6);
    const smokeWindZ = 0.35 + atmo.windStrength * 1.1;
    const smokeNightMult = 1.0 - atmo.nightFactor * 0.6; // ×0.4 at full night!
    for (let i = 0; i < this.chimneyPuffs.length; i++) {
      const sp = this.chimneyPuffs[i];
      sp.age += dt;
      if (sp.age >= sp.maxAge) sp.age -= sp.maxAge;
      const t = sp.age / sp.maxAge;
      const curl = Math.sin(elapsedSec * 0.85 + sp.phase + t * 3.2) * 0.78 * t;
      sp.mesh.position.set(
        sp.ox + smokeWindX * t + curl,
        sp.oy + sp.speedY * sp.age * 1.12,
        sp.oz + smokeWindZ * t
      );
      const scale = 0.92 + t * 2.85;
      sp.mesh.scale.setScalar(scale);
      const fade = Math.sin(t * Math.PI);
      sp.mat.color.copy(this.smokeAshBase).lerp(this.fogColorTmp, 0.25);
      sp.mat.opacity = fade * 0.42 * smokeNightMult;
    }

    // 11. Rotating fanal lighthouse beams
    for (let i = 0; i < this.fanalBeams.length; i++) {
      const fb = this.fanalBeams[i];
      const beamAlpha =
        atmo.windowGlow > 0.2
          ? ((atmo.windowGlow - 0.2) / 0.8) * (lighthouseLit ? 0.44 : 0.24)
          : 0;
      if (beamAlpha < 0.01) {
        fb.group.visible = false;
        continue;
      }
      fb.group.visible = true;
      fb.group.rotation.y = elapsedSec * 0.62 + fb.phase;
      const range = lighthouseLit ? 38 : 25;
      const width = lighthouseLit ? 12.5 : 8.5;
      fb.group.scale.set(range, 7.5, width);
      for (const m of fb.mats) {
        m.opacity = beamAlpha;
      }
    }

    // 12. Animated sea-foam breaking surf rings (dimmed naturally at night)
    if (this.surfMat) {
      const nf = atmo.nightFactor;
      this.surfMat.color.setRGB(
        1.0 - nf * 0.60,
        1.0 - nf * 0.54,
        1.0 - nf * 0.42
      );
      this.surfMat.opacity = 0.76 - nf * 0.28;
    }
    const surfScale = 0.86 + effectiveWaveScale * 0.20;
    for (let i = 0; i < this.surfRings.length; i++) {
      const sr = this.surfRings[i];
      const frame = Math.floor(elapsedSec * 4.4 + sr.phase) % 4;
      if (frame !== sr.lastFrame) {
        sr.lastFrame = frame;
        sr.mesh.geometry = this.surfRow3Geoms[frame];
      }
      const breathe = 0.94 + Math.sin(elapsedSec * 2.2 + sr.phase * 1.6) * 0.06;
      sr.mesh.scale.set(sr.baseW * surfScale * breathe, sr.baseH * surfScale, 1);
    }

    // 13. Rising amber ember sparks (ShaderMaterial fade ramp via aAge)
    if (this.emberPoints && this.emberCount > 0) {
      const posAttr = this.emberPoints.geometry.attributes.position as THREE.BufferAttribute;
      const ageAttr = this.emberPoints.geometry.attributes.aAge as THREE.BufferAttribute;
      for (let i = 0; i < this.emberCount; i++) {
        this.emberAges[i] += dt * (0.48 + (i % 3) * 0.16);
        if (this.emberAges[i] >= 1.0) this.emberAges[i] -= 1.0;
        const t = this.emberAges[i];
        const ox = this.emberOrigins[i * 3 + 0];
        const oy = this.emberOrigins[i * 3 + 1];
        const oz = this.emberOrigins[i * 3 + 2];
        const swayX = Math.sin(elapsedSec * 2.8 + i * 1.7) * 0.45 - atmo.windStrength * t * 1.5;
        const swayZ = Math.cos(elapsedSec * 2.3 + i * 1.3) * 0.30;
        this.emberPositions[i * 3 + 0] = ox + swayX;
        this.emberPositions[i * 3 + 1] = oy + t * 3.9;
        this.emberPositions[i * 3 + 2] = oz + swayZ;
      }
      posAttr.needsUpdate = true;
      ageAttr.needsUpdate = true;
    }

    return atmo;
  }

  public dispose(): void {
    this.envRT?.dispose();
    this.envRT = null;
    this.pmremGenerator?.dispose();
    this.pmremGenerator = null;
    this.scene.environment = null;
    for (let i = 0; i < this.disposables.length; i++) {
      this.disposables[i].dispose();
    }
    this.disposables.length = 0;
    this.flames = [];
    this.windows = [];
    this.chimneyPuffs = [];
    this.fanalBeams = [];
    this.surfRings = [];
    this.mistRibbons = [];
    this.thunderQueue = [];
  }
}
