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
  SEA_LEVEL_Y,
  type ParsedMapData,
  type PropAtlasEntry,
  type TerrainBuildResult,
} from '../world/tiledLoader';

// ============================================================================
// PENN-AR-BED V2 — LIVING WORLD ATMOSPHERE & WEATHER FX
//   - Evaluates live day/night cycle + Breton weather curves each frame
//   - Drives sun/moon directional light, HemisphereLight, FogExp2, sea uniforms,
//     terrain rain wetness, and throttled ambient audio modulation
//   - 360° layered Breton headland/island horizon silhouettes + distant beacon
//   - Wind-driven rain streaks, low coastal mist ribbons, distant lightning flash
//   - Animated fx_anim_sheet.webp flames (hearth/fanal/lantern/forge) + embers
//   - Warm additive glowing night windows & tavern/beacon lamps
//   - Downwind drifting chimney smoke puffs
//   - Rotating additive fanal lighthouse beams (boosted by lighthouseLit)
//   - Looping breaking sea-foam surf rings around sea_arch/needle/stack/reef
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

// Pixel-grid-verified against props_atlas.webp & props_ext_atlas.webp (origin bottom-center)
const PROP_FX_ANCHORS: Record<string, PropFxAnchor> = {
  tavern: {
    chimneys: [[0.22, 0.94]],
    windows: [
      [0.06, 0.21, 0.96, 1.18, false], // lower-left lit window
      [0.27, 0.30, 0.96, 1.18, false], // lower-right lit window
      [0.20, 0.50, 0.80, 1.02, false], // upper dormer lit window
      [-0.34, 0.28, 0.62, 0.68, true], // hanging tavern lantern
    ],
  },
  cottage: {
    chimneys: [[0.24, 0.94]],
    windows: [[0.29, 0.34, 0.78, 0.98, false]],
  },
  longere_slate: {
    chimneys: [[0.08, 0.87]],
    windows: [
      [0.115, 0.36, 0.84, 1.00, false], // lower-mid lit window
      [0.38, 0.51, 0.64, 0.76, false], // far-right lit window
    ],
  },
  fisherman_house_tall: {
    chimneys: [
      [-0.22, 0.92],
      [0.18, 0.82],
    ],
    windows: [[-0.07, 0.21, 0.66, 0.84, false]], // lower-left lit window beside door
  },
  cottage_gable: {
    chimneys: [[-0.21, 0.95]],
    windows: [[-0.105, 0.275, 0.74, 0.88, false]], // left stone wall lit window
  },
  boathouse_shed: {
    windows: [
      [0.335, 0.44, 0.62, 0.74, false], // side wall lit window
      [0.16, 0.35, 0.50, 0.58, true], // hanging lantern beside corner
    ],
  },
  forge_awning: {
    chimneys: [[0.25, 0.90]],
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

function makeRadialGlowTexture(innerRgba: string, midRgba: string, outerRgba: string): THREE.CanvasTexture {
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
      g.addColorStop(0, `rgba(176, 188, 196, ${ba})`);
      g.addColorStop(0.6, `rgba(128, 142, 152, ${ba * 0.45})`);
      g.addColorStop(1, 'rgba(98, 112, 122, 0.0)');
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
      [128, 66, 98, 42, 0.36],
      [78, 72, 68, 32, 0.26],
      [182, 62, 66, 30, 0.24],
    ];
    for (const [cx, cy, rx, ry, a] of blobs) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, 8, 0, 0, rx);
      g.addColorStop(0, `rgba(196, 212, 220, ${a})`);
      g.addColorStop(0.55, `rgba(148, 170, 182, ${a * 0.42})`);
      g.addColorStop(1, 'rgba(118, 138, 150, 0.0)');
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
    // Horizontal fan widening from left (lantern origin x=0) to right (far edge x=w)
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

function makeHorizonRidgeTexture(seed: number, peaks: number, heightBase: number, heightAmp: number): THREE.CanvasTexture {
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
      const normH = Math.max(0.06, Math.min(0.95, heightBase + (ridgeA + ridgeB + ridgeC + headland + crag) * heightAmp));
      pts.push(normH);
    }

    const grad = ctx.createLinearGradient(0, h * 0.15, 0, h);
    grad.addColorStop(0.0, 'rgba(206, 218, 228, 0.96)');
    grad.addColorStop(0.62, 'rgba(176, 192, 206, 0.92)');
    grad.addColorStop(0.86, 'rgba(148, 166, 180, 0.65)');
    grad.addColorStop(1.0, 'rgba(148, 166, 180, 0.0)');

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
  offsetX: number;
  offsetZ: number;
  baseY: number;
  baseScaleX: number;
  baseScaleY: number;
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
  private readonly horizonInnerBase = new THREE.Color('#273644');
  private readonly horizonOuterBase = new THREE.Color('#3e5060');
  private readonly lightningTint = new THREE.Color('#c8e2ff');

  private lastSample: AtmosphereSample;
  private smoothedWetness = 0;
  private audioSyncAcc = 0;
  private thunderQueue: number[] = [];

  // Horizon silhouettes + distant lighthouse beacon
  private horizonInnerMat: THREE.MeshBasicMaterial;
  private horizonOuterMat: THREE.MeshBasicMaterial;
  private distantBeaconMat: THREE.SpriteMaterial;

  // Dynamic rain & mist
  private rainLines: THREE.LineSegments;
  private rainMat: THREE.LineBasicMaterial;
  private rainPositions: Float32Array;
  private rainCount: number;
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

  // Rising amber ember points
  private emberPoints: THREE.Points | null = null;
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

    // 1. 360° layered Breton headland silhouettes + distant blinking coastal beacon
    const cx = this.map.widthM * 0.5;
    const cz = this.map.heightM * 0.5;
    const innerTex = makeHorizonRidgeTexture(this.isPenHir ? 1.4 : 0.3, 5, 0.34, 0.42);
    const outerTex = makeHorizonRidgeTexture(this.isPenHir ? 2.9 : 1.8, 3, 0.48, 0.46);
    const innerGeom = new THREE.CylinderGeometry(114, 114, 34, 64, 1, true);
    const outerGeom = new THREE.CylinderGeometry(132, 132, 46, 64, 1, true);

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
      opacity: 0.56,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    const innerMesh = new THREE.Mesh(innerGeom, this.horizonInnerMat);
    innerMesh.position.set(cx, SEA_LEVEL_Y + 12, cz);
    innerMesh.renderOrder = -2;
    innerMesh.name = 'horizon_headlands_inner';

    const outerMesh = new THREE.Mesh(outerGeom, this.horizonOuterMat);
    outerMesh.position.set(cx, SEA_LEVEL_Y + 16, cz);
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
    beaconSprite.position.set(cx + Math.cos(bAng) * 111, SEA_LEVEL_Y + 11.5, cz + Math.sin(bAng) * 111);
    beaconSprite.scale.set(4.8, 4.8, 1);
    beaconSprite.renderOrder = -1;
    this.scene.add(beaconSprite);
    this.disposables.push(beaconTex, this.distantBeaconMat);

    // 2. Wind-driven rain streaks
    this.rainCount = opts.quality === 'low' ? 160 : opts.quality === 'medium' ? 320 : 480;
    this.rainPositions = new Float32Array(this.rainCount * 2 * 3);
    for (let i = 0; i < this.rainCount; i++) {
      const rx = cx + (Math.random() - 0.5) * 76;
      const ry = Math.random() * 34;
      const rz = cz + (Math.random() - 0.5) * 76;
      const idx = i * 6;
      this.rainPositions[idx + 0] = rx;
      this.rainPositions[idx + 1] = ry;
      this.rainPositions[idx + 2] = rz;
      this.rainPositions[idx + 3] = rx - 0.5;
      this.rainPositions[idx + 4] = ry - 2.0;
      this.rainPositions[idx + 5] = rz + 0.16;
    }
    const rainGeom = new THREE.BufferGeometry();
    rainGeom.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: this.isPenHir ? '#9dc1d6' : '#a8c6d4',
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeom, this.rainMat);
    this.rainLines.renderOrder = 14;
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);
    this.disposables.push(rainGeom, this.rainMat);

    // 3. Low drifting coastal mist ribbons (thickening in brume / aube / high Veil)
    const mistTex = makeMistRibbonTexture();
    const mistGeom = new THREE.PlaneGeometry(1, 1);
    const mistCount = opts.quality === 'low' ? 10 : 18;
    this.disposables.push(mistTex, mistGeom);
    for (let i = 0; i < mistCount; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: '#b4c8d2',
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(mistGeom, mat);
      const sx = 18 + (i % 4) * 7.5;
      const sy = 5.5 + (i % 3) * 1.6;
      mesh.scale.set(sx, sy, 1);
      mesh.rotation.x = TILT_RAD * 1.4;
      mesh.renderOrder = 9;
      this.scene.add(mesh);
      const ang = (i / mistCount) * Math.PI * 2;
      const dist = 10 + (i % 5) * 9.5;
      this.mistRibbons.push({
        mesh,
        mat,
        offsetX: Math.cos(ang) * dist,
        offsetZ: Math.sin(ang) * dist,
        baseY: SEA_LEVEL_Y + 1.4 + (i % 4) * 0.9,
        baseScaleX: sx,
        baseScaleY: sy,
        phase: i * 1.17,
        speed: 0.55 + (i % 3) * 0.25,
      });
      this.disposables.push(mat);
    }

    // 4. Shared assets for props FX: animated flames, glowing windows, smoke, lighthouse beam, surf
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
    beamGeom.translate(0.5, 0, 0); // pivot at lighthouse lantern origin
    const emberTex = makeRadialGlowTexture(
      'rgba(255, 232, 162, 1.0)',
      'rgba(255, 146, 48, 0.72)',
      'rgba(255, 86, 20, 0.0)'
    );
    this.disposables.push(windowTex, windowGeom, smokeTex, smokeGeom, beamTex, beamGeom, emberTex);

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

    for (let i = 0; i < this.map.props.length; i++) {
      const p = this.map.props[i];
      const entry = opts.getAtlasEntry(p.propId);
      if (!entry) continue;

      const fx = PROP_FX_ANCHORS[p.propId];
      if (fx) {
        // Warm night window glows (tightly aligned to painted amber panes)
        if (fx.windows) {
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

        // Animated fire quads
        if (fx.flame && flameMat && this.flameRow0Geoms.length > 0) {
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
          if (fx.flame.alwaysOn && (p.propId === 'hearth_fire' || p.propId === 'fanal' || p.propId === 'forge_awning')) {
            emberSources.push([fxX, fxY + h * 0.35, fxZ]);
          }
        }

        // Drifting chimney smoke puffs (3 staggered puffs per chimney)
        if (fx.chimneys) {
          for (let ci = 0; ci < fx.chimneys.length; ci++) {
            const [xn, yn] = fx.chimneys[ci];
            const [sx, sy, sz] = propLocalToWorld(p, entry, xn, yn, 0.05);
            const puffsPerChimney = opts.quality === 'low' ? 2 : 3;
            for (let pi = 0; pi < puffsPerChimney; pi++) {
              const mat = new THREE.MeshBasicMaterial({
                map: smokeTex,
                color: '#aab8c2',
                transparent: true,
                opacity: 0.0,
                depthWrite: false,
                side: THREE.DoubleSide,
              });
              const mesh = new THREE.Mesh(smokeGeom, mat);
              mesh.rotation.x = TILT_RAD;
              mesh.renderOrder = 7;
              this.scene.add(mesh);
              const maxAge = 4.6 + (pi % 3) * 0.8 + (ci * 0.4);
              this.chimneyPuffs.push({
                mesh,
                mat,
                ox: sx,
                oy: sy,
                oz: sz,
                age: (pi / puffsPerChimney) * maxAge,
                maxAge,
                speedY: 1.05 + (pi % 2) * 0.25,
                phase: i * 1.4 + pi * 2.2,
              });
              this.disposables.push(mat);
            }
          }
        }

        // Rotating fanal lighthouse beam / cardinal beacon pulse
        if (fx.beacon) {
          const [bx, by, bz] = propLocalToWorld(p, entry, fx.beacon.xNorm, fx.beacon.yNorm, 0.14);
          if (fx.beacon.isFanal) {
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
              phase: i * 1.9,
              isFanal: true,
            });
            this.disposables.push(matA, matB);
          } else {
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

    // 5. Rising amber ember sparks above hearths, fanals, and forge awnings
    if (emberSources.length > 0) {
      const perSrc = opts.quality === 'low' ? 4 : 7;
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
      const emberMat = new THREE.PointsMaterial({
        map: emberTex,
        size: 0.42,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      });
      this.emberPoints = new THREE.Points(emberGeom, emberMat);
      this.emberPoints.frustumCulled = false;
      this.emberPoints.renderOrder = 11;
      this.scene.add(this.emberPoints);
      this.disposables.push(emberGeom, emberMat);
    }
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.quality = quality;
  }

  public notifyThunder(): void {
    // 0.4..1.4s light-to-sound storm lag before distant thunder cracks
    this.thunderQueue.push(0.4 + Math.random() * 1.0);
  }

  public getLastSample(): AtmosphereSample {
    return this.lastSample;
  }

  public getSmoothedWetness(): number {
    return this.smoothedWetness;
  }

  public update(
    dt: number,
    elapsedSec: number,
    focusX: number,
    focusY: number,
    focusZ: number,
    veilNorm: number,
    oilRatio: number,
    lighthouseLit: boolean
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

    // 2. Smooth terrain rain wetness (ramps fast in rain, dries gently in clearing)
    const wetTarget = Math.min(1.0, atmo.rainIntensity * 1.15);
    const wetRate = wetTarget > this.smoothedWetness ? 0.36 : 0.14;
    this.smoothedWetness += (wetTarget - this.smoothedWetness) * Math.min(1, dt * wetRate * 2.2);
    this.terrainBuild.setRainWetness(this.smoothedWetness);

    // 3. Apply live sea shader uniforms
    this.seaDeepTmp.set(atmo.seaDeepHex);
    this.seaMidTmp.set(atmo.seaMidHex);
    this.seaCrestTmp.set(atmo.seaCrestHex);
    this.seaFoamTmp.set(atmo.seaFoamHex);
    this.seaMat.uniforms.uDeepColor.value.copy(this.seaDeepTmp);
    this.seaMat.uniforms.uMidColor.value.copy(this.seaMidTmp);
    this.seaMat.uniforms.uCrestColor.value.copy(this.seaCrestTmp);
    this.seaMat.uniforms.uFoamColor.value.copy(this.seaFoamTmp);
    this.seaMat.uniforms.uFogColor.value.copy(this.fogColorTmp);
    this.seaMat.uniforms.uFogDensity.value = fog.density;
    this.seaMat.uniforms.uWaveScale.value = atmo.waveScale;
    this.seaMat.uniforms.uVeil.value = veilNorm;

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

    // 5. Tint 360° distant headland silhouettes seamlessly into fog + distant lightning
    const flash = rt.lightningFlash;
    this.horizonInnerMat.color.copy(this.horizonInnerBase).lerp(this.fogColorTmp, 0.52);
    this.horizonOuterMat.color.copy(this.horizonOuterBase).lerp(this.fogColorTmp, 0.72);
    if (flash > 0.02) {
      this.horizonInnerMat.color.lerp(this.lightningTint, flash * 0.28);
      this.horizonOuterMat.color.lerp(this.lightningTint, flash * 0.45);
    }
    const beaconPulse = Math.pow(Math.max(0, Math.sin(elapsedSec * 1.45)), 8);
    this.distantBeaconMat.opacity = Math.max(0, (atmo.windowGlow - 0.12) * 1.05 * beaconPulse);

    // 6. Dynamic wind-driven rain streaks
    if (atmo.rainIntensity < 0.02) {
      this.rainLines.visible = false;
    } else {
      this.rainLines.visible = true;
      const rainSpeed = 22 + atmo.rainIntensity * 20 + atmo.windStrength * 10;
      const slantX = -(0.28 + atmo.windStrength * 0.92);
      const lenY = 1.4 + atmo.rainIntensity * 1.25;
      const slantZ = 0.12 + atmo.windStrength * 0.24;
      const driftX = -(2.5 + atmo.windStrength * 13.5) * dt;
      const posAttr = this.rainLines.geometry.attributes.position as THREE.BufferAttribute;
      const activeCount = Math.max(
        24,
        Math.floor(this.rainCount * (0.28 + atmo.rainIntensity * 0.72))
      );
      this.rainLines.geometry.setDrawRange(0, activeCount * 2);
      for (let i = 0; i < activeCount; i++) {
        const idx = i * 6;
        let y = this.rainPositions[idx + 1] - rainSpeed * dt;
        let x = this.rainPositions[idx + 0] + driftX;
        if (y < focusY - 4 || Math.abs(x - focusX) > 42) {
          y = focusY + 24 + Math.random() * 10;
          x = focusX + (Math.random() - 0.5) * 72 + atmo.windStrength * 8;
          this.rainPositions[idx + 2] = focusZ + (Math.random() - 0.5) * 68;
        }
        this.rainPositions[idx + 0] = x;
        this.rainPositions[idx + 1] = y;
        this.rainPositions[idx + 3] = x + slantX;
        this.rainPositions[idx + 4] = y - lenY;
        this.rainPositions[idx + 5] = this.rainPositions[idx + 2] + slantZ;
      }
      posAttr.needsUpdate = true;
      const qScale = this.quality === 'low' ? 0.65 : 1.0;
      this.rainMat.opacity = (0.08 + atmo.rainIntensity * 0.30 + veilNorm * 0.06) * qScale;
    }

    // 7. Drifting low coastal mist ribbons (thickens in brume / aube / high Veil)
    const mistStrength = Math.max(
      0,
      Math.min(1, (fog.density - 0.0038) * 115 + veilNorm * 0.35 + (atmo.phase === 'aube' ? 0.22 : 0))
    );
    for (let i = 0; i < this.mistRibbons.length; i++) {
      const mr = this.mistRibbons[i];
      if (mistStrength < 0.03) {
        mr.mesh.visible = false;
        continue;
      }
      mr.mesh.visible = true;
      const driftX = Math.sin(elapsedSec * 0.14 * mr.speed + mr.phase) * 9.0 - atmo.windStrength * ((elapsedSec * 1.4 + mr.phase * 5) % 24 - 12) * 0.45;
      const driftZ = Math.cos(elapsedSec * 0.11 * mr.speed + mr.phase) * 5.0;
      mr.mesh.position.set(focusX + mr.offsetX + driftX, mr.baseY, focusZ + mr.offsetZ + driftZ);
      const dHero = Math.hypot(mr.mesh.position.x - focusX, mr.mesh.position.z - focusZ);
      const lanternClear = (1.0 - Math.min(1, dHero / 18)) * oilRatio * 0.16;
      mr.mat.color.copy(this.fogColorTmp).lerp(this.lightningTint, 0.22 + flash * 0.35);
      mr.mat.opacity = Math.max(0.0, mistStrength * 0.22 - lanternClear);
    }

    // 8. Animated fire frames (hearth, fanal, forge, street lantern)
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

    // 9. Warm glowing night windows
    const winBase = Math.max(0, (atmo.windowGlow - 0.1) / 0.9);
    for (let i = 0; i < this.windows.length; i++) {
      const win = this.windows[i];
      const op = winBase * (win.isLantern ? 0.56 : 0.38);
      if (op < 0.015) {
        win.mesh.visible = false;
        continue;
      }
      win.mesh.visible = true;
      const flick = 0.88 + Math.sin(elapsedSec * 4.3 + win.phase) * 0.08 + Math.cos(elapsedSec * 7.1 + win.phase * 1.3) * 0.04;
      win.mat.opacity = Math.min(0.76, op * flick);
      const sFlick = 0.96 + flick * 0.06;
      win.mesh.scale.set(win.baseScaleX * sFlick, win.baseScaleY * sFlick, 1);
    }

    // 10. Drifting downwind chimney smoke puffs
    const smokeWindX = -(1.4 + atmo.windStrength * 5.2);
    const smokeWindZ = 0.3 + atmo.windStrength * 1.1;
    for (let i = 0; i < this.chimneyPuffs.length; i++) {
      const sp = this.chimneyPuffs[i];
      sp.age += dt;
      if (sp.age >= sp.maxAge) sp.age -= sp.maxAge;
      const t = sp.age / sp.maxAge;
      const curl = Math.sin(elapsedSec * 0.8 + sp.phase + t * 3.0) * 0.55 * t;
      sp.mesh.position.set(
        sp.ox + smokeWindX * t + curl,
        sp.oy + sp.speedY * sp.age,
        sp.oz + smokeWindZ * t
      );
      const scale = 0.85 + t * 2.9;
      sp.mesh.scale.setScalar(scale);
      const fade = Math.sin(t * Math.PI);
      sp.mat.color.copy(this.fogColorTmp).lerp(this.lightningTint, 0.25);
      sp.mat.opacity = fade * (0.28 + atmo.nightFactor * 0.06);
    }

    // 11. Rotating fanal lighthouse beams
    for (let i = 0; i < this.fanalBeams.length; i++) {
      const fb = this.fanalBeams[i];
      const beamAlpha =
        atmo.windowGlow > 0.2 ? ((atmo.windowGlow - 0.2) / 0.8) * (lighthouseLit ? 0.44 : 0.24) : 0;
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

    // 12. Animated sea-foam breaking surf rings (dimmed & cooled naturally at night)
    if (this.surfMat) {
      const nf = atmo.nightFactor;
      this.surfMat.color.setRGB(
        1.0 - nf * 0.58,
        1.0 - nf * 0.49,
        1.0 - nf * 0.36
      );
      this.surfMat.opacity = 0.78 - nf * 0.24;
    }
    const surfScale = 0.86 + atmo.waveScale * 0.22;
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

    // 13. Rising amber ember sparks
    if (this.emberPoints && this.emberCount > 0) {
      const attr = this.emberPoints.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < this.emberCount; i++) {
        this.emberAges[i] += dt * (0.45 + (i % 3) * 0.14);
        if (this.emberAges[i] >= 1.0) this.emberAges[i] -= 1.0;
        const t = this.emberAges[i];
        const ox = this.emberOrigins[i * 3 + 0];
        const oy = this.emberOrigins[i * 3 + 1];
        const oz = this.emberOrigins[i * 3 + 2];
        const swayX = Math.sin(elapsedSec * 2.8 + i * 1.7) * 0.45 - atmo.windStrength * t * 1.4;
        const swayZ = Math.cos(elapsedSec * 2.3 + i * 1.3) * 0.3;
        this.emberPositions[i * 3 + 0] = ox + swayX;
        this.emberPositions[i * 3 + 1] = oy + t * 3.8;
        this.emberPositions[i * 3 + 2] = oz + swayZ;
      }
      attr.needsUpdate = true;
    }

    return atmo;
  }

  public dispose(): void {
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
