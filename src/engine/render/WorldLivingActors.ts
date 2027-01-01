import * as THREE from 'three';
import type { AtmosphereSample } from '../../config/atmosphere';
import { CHARACTER_CLASSES, type ClassId } from '../../config/classes';
import type { NpcId } from '../../config/worldContract';
import { runtimeState, useGameStore } from '../../state/gameStore';
import { assetCache } from '../world/assetCache';
import {
  SEA_LEVEL_Y,
  type ParsedMapData,
  type PropAtlasEntry,
} from '../world/tiledLoader';
import type { WorldPickTarget } from './Hd2dWorldScene';

// ============================================================================
// PENN-AR-BED V2 — LIVING WORLD ACTORS & WILDLIFE (PASS 2 BD OVERHAUL)
//   - Animated 4-hero directional overworld sheets (`0.85m` step calibration,
//     walk-phase-synced bob, `0.12s` idle decel snap, `absZ > 0.25` deadzone,
//     sprint lean, and GreaterDepth occluded silhouette hint behind 3D walls)
//   - Composite inhabited rigged boat (`boat_parts.webp` + manifest anchors):
//     hull_{side,bow,stern} + class-tinted rower_{side,bow,stern} + 2 pivoting
//     oar_blade meshes + swinging prow_lantern feeding live flamePos to sea &
//     PointLight + wave slope pitch/roll + shore/whirlpool flattened waves
//     + single plunge-phase oar splash in ALL orientations + fallback boat_sheet
//   - Living NPCs obeying buildingColliders margin, Erwan near forge_anvil,
//     Katell steam anchored directly onto hearth_fire
//   - Ping-pong [0,1,2,1] gulls at realistic 0.85–1.25m scale with contact AO
//   - 5 Dredge-style dark underwater shadows in validated deep water
// ============================================================================

const TILT_RAD = -18 * (Math.PI / 180);
const TILT_COS = Math.cos(TILT_RAD);
const TILT_SIN = Math.sin(TILT_RAD);

const DEFAULT_FALLBACK_KEEL_NORM_Y = 200 / 256; // 0.78125
const GULL_PING_PONG: readonly number[] = [0, 1, 2, 1];

export interface OverworldManifestJson {
  id: string;
  uvOrigin: 'top-left';
  cols: number;
  rows: number;
  sizeM: [number, number];
  directions: {
    side: number;
    front: number;
    back: number;
  };
  idleCol: number;
  walkSequence: number[];
}

export interface BoatManifestJson {
  id: string;
  uvOrigin: 'top-left';
  cols: number;
  rows: number;
  sizeM: [number, number];
  sideRow: number;
  sideFrames: number;
  bowRow: number;
  bowCols: number[];
  sternRow: number;
  sternCols: number[];
  keelNormY?: Record<string, number>;
  keelNormYGrid?: number[][];
}

interface BoatPartEntry {
  uv: [number, number, number, number];
  cx: number;
  keelNormY?: number;
  seatNormY?: number;
  prowTipNorm?: [number, number];
  handleNorm?: [number, number];
  bladeTipNorm?: [number, number];
  seatOffsetNorm?: [number, number];
  hookNorm?: [number, number];
  flameNorm?: [number, number];
  bboxNorm?: [number, number, number, number];
}

export interface BoatPartsManifestJson {
  uvOrigin: 'top-left';
  atlasSize: [number, number];
  cols: number;
  rows: number;
  sizeM: [number, number];
  parts: {
    hull_side: BoatPartEntry;
    hull_bow: BoatPartEntry;
    hull_stern: BoatPartEntry;
    oar_blade: BoatPartEntry;
    rower_side: BoatPartEntry;
    rower_bow: BoatPartEntry;
    rower_stern: BoatPartEntry;
    prow_lantern: BoatPartEntry;
  };
}

interface CutoutSpriteRef {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  depthMat: THREE.MeshDepthMaterial;
  baseW: number;
  baseH: number;
  baseY: number;
  phase: number;
  flipX: boolean;
}

export interface LivingNpcRef {
  npcId: NpcId;
  actor: CutoutSpriteRef;
  badgeObject: THREE.Object3D;
  pickTarget: WorldPickTarget;
  x: number;
  y: number;
  z: number;
}

interface HeroSheetData {
  tex: THREE.Texture;
  manifest: OverworldManifestJson;
  isSheet: boolean;
}

interface BoatSheetData {
  tex: THREE.Texture;
  manifest: BoatManifestJson;
  isSheet: boolean;
}

interface BoatPartsData {
  tex: THREE.Texture;
  manifest: BoatPartsManifestJson;
}

interface ParticleEntry {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  baseScale: number;
  gravity: number;
  isSteam: boolean;
}

interface NpcBehaviorState {
  ref: LivingNpcRef;
  homeX: number;
  homeY: number;
  homeZ: number;
  waypoints: Array<{ x: number; z: number }>;
  nightSpot: { x: number; z: number } | null;
  targetIdx: number;
  pauseTimer: number;
  strolls: boolean;
  sparkTimer: number;
  steamTimer: number;
}

interface CirclingGull {
  mesh: THREE.Mesh;
  shadowMesh: THREE.Mesh | null;
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  height: number;
  angle: number;
  speed: number;
  flapPhase: number;
  lastFrame: number;
  baseSize: number;
}

interface PerchedGull {
  mesh: THREE.Mesh;
  shadowMesh: THREE.Mesh | null;
  perchX: number;
  perchY: number;
  perchZ: number;
  groundY: number;
  state: 'perched' | 'flying_away' | 'returning';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  timer: number;
  flapPhase: number;
  lastFrame: number;
  baseSize: number;
}

interface UnderwaterShadow {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  angle: number;
  speed: number;
  dir: number;
  scaleX: number;
  scaleZ: number;
}

export function sampleSeaWaveY(
  x: number,
  z: number,
  elapsedSec: number,
  waveScale: number,
  map?: ParsedMapData,
  whirlpools?: ReadonlyArray<THREE.Vector4>
): number {
  const swellA = Math.sin(x * 0.14 + z * 0.09 + elapsedSec * 1.15) * 0.13;
  const swellB = Math.cos(x * 0.22 - z * 0.19 - elapsedSec * 0.88) * 0.08;
  const chop = Math.sin(x * 0.55 + z * 0.42 + elapsedSec * 2.1) * 0.025;
  let flatten = 1.0;
  if (map) {
    const tx = Math.max(0, Math.min(map.widthTiles - 1, Math.floor(x / map.tileSize)));
    const tz = Math.max(0, Math.min(map.heightTiles - 1, Math.floor(z / map.tileSize)));
    const dTiles = map.shoreDistanceField[tz * map.widthTiles + tx];
    const t = Math.max(0, Math.min(1, dTiles / 1.1));
    flatten *= 0.22 + 0.78 * (t * t * (3 - 2 * t));
  }
  if (whirlpools) {
    for (let i = 0; i < whirlpools.length; i++) {
      const wp = whirlpools[i];
      if (wp.w > 0.5) {
        const dist = Math.hypot(x - wp.x, z - wp.y);
        const t = Math.max(0, Math.min(1, (dist - wp.z * 0.45) / Math.max(0.1, wp.z * 0.90)));
        flatten *= t * t * (3 - 2 * t);
      }
    }
  }
  return (swellA + swellB + chop) * waveScale * flatten;
}

function setQuadUvRect(
  geom: THREE.BufferGeometry,
  u0: number,
  vTop: number,
  uW: number,
  vH: number,
  inset = 0.002
): void {
  const uv = geom.attributes.uv as THREE.BufferAttribute;
  const l = u0 + inset;
  const r = u0 + uW - inset;
  const t = vTop + inset;
  const b = vTop + vH - inset;
  // Three.js PlaneGeometry(1,1) vertex order: TL(0), TR(1), BL(2), BR(3)
  uv.setXY(0, l, t);
  uv.setXY(1, r, t);
  uv.setXY(2, l, b);
  uv.setXY(3, r, b);
  uv.needsUpdate = true;
}

function setQuadSheetUv(
  geom: THREE.BufferGeometry,
  col: number,
  row: number,
  cols: number,
  rows: number,
  inset = 0.002
): void {
  setQuadUvRect(geom, col / cols, row / rows, 1 / cols, 1 / rows, inset);
}

function makeSheetFrameGeom(
  col: number,
  row: number,
  cols = 4,
  rows = 4,
  inset = 0.006
): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(1, 1);
  geom.translate(0, 0.5, 0);
  setQuadSheetUv(geom, col, row, cols, rows, inset);
  return geom;
}

function makePartGeom(
  part: BoatPartEntry,
  pivotNormX: number,
  pivotNormY: number,
  inset = 0.002
): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(1, 1);
  // In PlaneGeometry(1,1), normX=0..1 maps to x=-0.5..+0.5; normY=0..1 maps to y=+0.5..-0.5
  geom.translate(0.5 - pivotNormX, pivotNormY - 0.5, 0);
  setQuadUvRect(geom, part.uv[0], part.uv[1], part.uv[2], part.uv[3], inset);
  return geom;
}

function makeSoftDiscTexture(rgbaInner: string, rgbaOuter: string): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0.0, rgbaInner);
    g.addColorStop(1.0, rgbaOuter);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeSeaShadowTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(7, 16, 22, 0.55)';
    ctx.beginPath();
    ctx.moveTo(10, 32);
    ctx.quadraticCurveTo(36, 12, 82, 18);
    ctx.quadraticCurveTo(106, 22, 118, 32);
    ctx.quadraticCurveTo(106, 42, 82, 46);
    ctx.quadraticCurveTo(36, 52, 10, 32);
    ctx.closePath();
    ctx.fill();

    const grad = ctx.createRadialGradient(64, 32, 12, 64, 32, 58);
    grad.addColorStop(0, 'rgba(6, 15, 20, 0.42)');
    grad.addColorStop(1, 'rgba(6, 15, 20, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const DEFAULT_HERO_MANIFEST: OverworldManifestJson = {
  id: 'default',
  uvOrigin: 'top-left',
  cols: 4,
  rows: 3,
  sizeM: [1.85, 2.55],
  directions: { side: 0, front: 1, back: 2 },
  idleCol: 0,
  walkSequence: [1, 2, 3, 2],
};

const DEFAULT_BOAT_MANIFEST: BoatManifestJson = {
  id: 'boat',
  uvOrigin: 'top-left',
  cols: 4,
  rows: 2,
  sizeM: [4.4, 3.1],
  sideRow: 0,
  sideFrames: 4,
  bowRow: 1,
  bowCols: [0, 1],
  sternRow: 1,
  sternCols: [2, 3],
};

const STROLLING_NPCS = new Set<NpcId>(['soazig', 'rozenn', 'corentin']);

export interface WorldLivingActorsOptions {
  scene: THREE.Scene;
  map: ParsedMapData;
  fxSheetTex: THREE.Texture | null;
  markersTex?: THREE.Texture | null;
  getAtlasEntry: (propId: string) => PropAtlasEntry | null;
}

export class WorldLivingActors {
  private readonly scene: THREE.Scene;
  private readonly map: ParsedMapData;
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly whiteColor = new THREE.Color('#ffffff');

  // Hero directional animation state + occluded silhouette rim hint
  private heroMesh: THREE.Mesh | null = null;
  private heroRimMesh: THREE.Mesh | null = null;
  private heroRimMat: THREE.MeshBasicMaterial | null = null;
  private heroMat: THREE.MeshStandardMaterial | null = null;
  private heroDepthMat: THREE.MeshDepthMaterial | null = null;
  private heroGeom: THREE.PlaneGeometry | null = null;
  private heroSheets: Partial<Record<ClassId, HeroSheetData>> = {};
  private heroLoading = new Set<ClassId>();
  private currentHeroClass: ClassId;
  private heroDir: 'side' | 'front' | 'back' = 'front';
  private heroFlipX = false;
  private heroAnimRow = 1;
  private heroAnimCol = 0;
  private heroWalkAcc = 0;
  private heroIdleTimer = 0;
  private heroLastStepIdx = -1;
  private heroBaseW = 1.85;
  private heroBaseH = 2.55;

  // Composite rigged boat (boat_parts.webp) + fallback legacy boat_sheet
  private boatParts: BoatPartsData | null = null;
  private boatGroup: THREE.Group | null = null;
  private boatHullMesh: THREE.Mesh | null = null;
  private boatRowerMesh: THREE.Mesh | null = null;
  private boatRowerMat: THREE.MeshStandardMaterial | null = null;
  private boatOarLeft: THREE.Mesh | null = null;
  private boatOarRight: THREE.Mesh | null = null;
  private boatOarLeftMat: THREE.MeshStandardMaterial | null = null;
  private boatLanternMesh: THREE.Mesh | null = null;
  private boatLanternMat: THREE.MeshStandardMaterial | null = null;
  private boatHullGeoms: Partial<Record<'side' | 'bow' | 'stern', THREE.PlaneGeometry>> = {};
  private boatRowerGeoms: Partial<Record<'side' | 'bow' | 'stern', THREE.PlaneGeometry>> = {};
  private boatLanternFlameWorldPos = new THREE.Vector3(70, 2, 116);
  private boatHasLiveLanternPos = false;
  private boatLanternSwing = 0;
  private boatLanternSwingVel = 0;
  private boatStrokePhase = 0;
  private boatPrevSin = 0;
  private boatBurstSplashed = false;

  // Fallback legacy boat mesh
  private boatMesh: THREE.Mesh | null = null;
  private boatMat: THREE.MeshStandardMaterial | null = null;
  private boatDepthMat: THREE.MeshDepthMaterial | null = null;
  private boatGeom: THREE.PlaneGeometry | null = null;
  private boatSheet: BoatSheetData | null = null;
  private boatDir: 'side' | 'bow' | 'stern' = 'side';
  private boatFlipX = false;
  private boatAnimRow = 0;
  private boatAnimCol = 0;
  private boatStrokeTimer = 0;
  private boatBaseW = 4.6;
  private boatBaseH = 3.1;

  // Living NPCs
  private npcBehaviors: NpcBehaviorState[] = [];
  private anvilPos: { x: number; y: number; z: number } | null = null;
  private katellHearthPos: { x: number; y: number; z: number } | null = null;

  // Particles pool (dust, rain splashes, oar spray, forge sparks, cauldron steam)
  private particles: ParticleEntry[] = [];
  private particleGeom: THREE.PlaneGeometry;
  private discSoftTex: THREE.CanvasTexture;

  // Wildlife: seagulls + shadows + Dredge-style sea shadows
  private gullMat: THREE.MeshBasicMaterial | null = null;
  private gullShadowMat: THREE.MeshBasicMaterial | null = null;
  private gullShadowGeom: THREE.PlaneGeometry | null = null;
  private gullGeoms: THREE.PlaneGeometry[] = [];
  private circlingGulls: CirclingGull[] = [];
  private perchedGulls: PerchedGull[] = [];
  private seaShadows: UnderwaterShadow[] = [];

  private disposed = false;

  constructor(opts: WorldLivingActorsOptions) {
    this.scene = opts.scene;
    this.map = opts.map;
    this.currentHeroClass = useGameStore.getState().classId;

    this.particleGeom = new THREE.PlaneGeometry(1, 1);
    this.discSoftTex = makeSoftDiscTexture('rgba(255, 255, 255, 0.95)', 'rgba(255, 255, 255, 0.0)');
    this.disposables.push(this.particleGeom, this.discSoftTex);

    for (let i = 0; i < 42; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.discSoftTex,
        color: '#ffffff',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.particleGeom, mat);
      mesh.visible = false;
      mesh.rotation.x = TILT_RAD;
      mesh.renderOrder = 10;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        baseScale: 0.25,
        gravity: 0,
        isSteam: false,
      });
      this.disposables.push(mat);
    }

    // Locate forge_anvil for Erwan's sparks & hearth_fire for Katell's cauldron steam
    const anvil = this.map.props.find((p) => p.propId === 'forge_anvil');
    if (anvil) {
      this.anvilPos = { x: anvil.x, y: anvil.y + 1.15, z: anvil.z + 0.16 };
    }
    const katellGp = this.map.gameplayObjects.find(
      (o) => o.type === 'npc' && o.properties.npcId === 'katell'
    );
    if (katellGp) {
      let bestD = Infinity;
      for (const p of this.map.props) {
        if (p.propId !== 'hearth_fire') continue;
        const d = Math.hypot(p.x - katellGp.x, p.z - katellGp.z);
        if (d < bestD && d < 12) {
          bestD = d;
          this.katellHearthPos = { x: p.x, y: p.y + 1.05, z: p.z + 0.12 };
        }
      }
    }

    // Soft contact AO shadow material for gulls using bd_markers_sheet cell (3,1)
    if (opts.markersTex) {
      this.gullShadowGeom = new THREE.PlaneGeometry(1, 1);
      this.gullShadowGeom.rotateX(-Math.PI / 2);
      const uv = this.gullShadowGeom.attributes.uv as THREE.BufferAttribute;
      const u0 = 3 / 4 + 0.008;
      const u1 = 1.0 - 0.008;
      const vTop = 1 / 2 + 0.008;
      const vBot = 1.0 - 0.008;
      uv.setXY(0, u0, vTop);
      uv.setXY(1, u1, vTop);
      uv.setXY(2, u0, vBot);
      uv.setXY(3, u1, vBot);
      uv.needsUpdate = true;
      this.gullShadowMat = new THREE.MeshBasicMaterial({
        map: opts.markersTex,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      this.disposables.push(this.gullShadowGeom, this.gullShadowMat);
    }

    this.buildWildlife(opts.fxSheetTex, opts.getAtlasEntry);
  }

  public async loadHeroAndBoat(): Promise<void> {
    const classId = useGameStore.getState().classId;
    const [heroData, partsData] = await Promise.all([
      this.fetchHeroSheet(classId),
      this.fetchBoatParts(),
    ]);
    if (this.disposed) return;

    this.heroSheets[classId] = heroData;
    this.currentHeroClass = classId;
    this.heroBaseW = heroData.manifest.sizeM[0];
    this.heroBaseH = heroData.manifest.sizeM[1];

    // Hero quad (pivot at bottom-center = boots)
    this.heroGeom = new THREE.PlaneGeometry(1, 1);
    this.heroGeom.translate(0, 0.5, 0);
    if (heroData.isSheet) {
      setQuadSheetUv(this.heroGeom, 0, 1, heroData.manifest.cols, heroData.manifest.rows, 0.002);
    } else {
      setQuadSheetUv(this.heroGeom, 0, 0, 1, 1, 0);
    }

    this.heroMat = new THREE.MeshStandardMaterial({
      map: heroData.tex,
      alphaTest: 0.5,
      depthWrite: true,
      transparent: false,
      roughness: 0.82,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    this.heroDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: heroData.tex,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    this.heroMesh = new THREE.Mesh(this.heroGeom, this.heroMat);
    this.heroMesh.scale.set(this.heroBaseW, this.heroBaseH, 1);
    this.heroMesh.rotation.x = TILT_RAD;
    this.heroMesh.position.set(runtimeState.player.x, runtimeState.player.y, runtimeState.player.z);
    this.heroMesh.castShadow = true;
    this.heroMesh.receiveShadow = true;
    this.heroMesh.customDepthMaterial = this.heroDepthMat;
    this.heroMesh.name = 'hero_token';
    this.scene.add(this.heroMesh);

    // Very faint depth-occluded silhouette hint (Bayer cutout handles primary visibility)
    this.heroRimMat = new THREE.MeshBasicMaterial({
      map: heroData.tex,
      color: '#6ca6b4',
      transparent: true,
      opacity: 0.09,
      alphaTest: 0.45,
      depthFunc: THREE.GreaterDepth,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.heroRimMesh = new THREE.Mesh(this.heroGeom, this.heroRimMat);
    this.heroRimMesh.renderOrder = 12;
    this.heroRimMesh.name = 'hero_occlude_rim';
    this.scene.add(this.heroRimMesh);
    this.disposables.push(this.heroGeom, this.heroMat, this.heroDepthMat, this.heroRimMat);

    // Boat: composite inhabited rig first, clean fallback to recentered boat_sheet
    if (partsData) {
      this.boatParts = partsData;
      this.buildCompositeBoat(partsData, classId);
    } else {
      const boatData = await this.fetchBoatSheet();
      if (this.disposed) return;
      this.buildFallbackBoat(boatData);
    }
  }

  private buildCompositeBoat(data: BoatPartsData, classId: ClassId): void {
    const pm = data.manifest;
    this.boatBaseW = pm.sizeM[0];
    this.boatBaseH = pm.sizeM[1];
    const parts = pm.parts;

    this.boatGroup = new THREE.Group();
    this.boatGroup.name = 'boat_composite_rig';
    this.boatGroup.position.set(runtimeState.boat.x, SEA_LEVEL_Y, runtimeState.boat.z);
    this.scene.add(this.boatGroup);

    // Hull geometries pivoted at exact keelNormY (waterline y=0)
    this.boatHullGeoms.side = makePartGeom(parts.hull_side, parts.hull_side.cx, parts.hull_side.keelNormY ?? 0.832);
    this.boatHullGeoms.bow = makePartGeom(parts.hull_bow, parts.hull_bow.cx, parts.hull_bow.keelNormY ?? 0.8398);
    this.boatHullGeoms.stern = makePartGeom(parts.hull_stern, parts.hull_stern.cx, parts.hull_stern.keelNormY ?? 0.8438);
    this.disposables.push(
      this.boatHullGeoms.side,
      this.boatHullGeoms.bow,
      this.boatHullGeoms.stern
    );

    const hullMat = new THREE.MeshStandardMaterial({
      map: data.tex,
      alphaTest: 0.5,
      depthWrite: true,
      roughness: 0.86,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const hullDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: data.tex,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    this.boatHullMesh = new THREE.Mesh(this.boatHullGeoms.side, hullMat);
    this.boatHullMesh.scale.set(this.boatBaseW, this.boatBaseH, 1);
    this.boatHullMesh.castShadow = true;
    this.boatHullMesh.receiveShadow = false; // clean hull shading without noisy self-shadowing
    this.boatHullMesh.customDepthMaterial = hullDepthMat;
    this.boatHullMesh.name = 'boat_hull';
    this.boatGroup.add(this.boatHullMesh);
    this.disposables.push(hullMat, hullDepthMat);

    // Seated rower geometries pivoted at seatOffsetNorm
    this.boatRowerGeoms.side = makePartGeom(
      parts.rower_side,
      parts.rower_side.cx,
      parts.rower_side.seatOffsetNorm?.[1] ?? 0.8906
    );
    this.boatRowerGeoms.bow = makePartGeom(
      parts.rower_bow,
      parts.rower_bow.cx,
      parts.rower_bow.seatOffsetNorm?.[1] ?? 0.8906
    );
    this.boatRowerGeoms.stern = makePartGeom(
      parts.rower_stern,
      parts.rower_stern.cx,
      parts.rower_stern.seatOffsetNorm?.[1] ?? 0.8906
    );
    this.disposables.push(
      this.boatRowerGeoms.side,
      this.boatRowerGeoms.bow,
      this.boatRowerGeoms.stern
    );

    this.boatRowerMat = new THREE.MeshStandardMaterial({
      map: data.tex,
      alphaTest: 0.5,
      depthWrite: true,
      roughness: 0.85,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    this.applyRowerClassTint(classId);
    this.boatRowerMesh = new THREE.Mesh(this.boatRowerGeoms.side, this.boatRowerMat);
    this.boatRowerMesh.scale.set(this.boatBaseW * 0.44, this.boatBaseH * 0.44, 1);
    this.boatRowerMesh.castShadow = true;
    this.boatRowerMesh.receiveShadow = true;
    this.boatRowerMesh.customDepthMaterial = hullDepthMat;
    this.boatRowerMesh.name = 'boat_rower';
    this.boatGroup.add(this.boatRowerMesh);
    this.disposables.push(this.boatRowerMat);

    // 2 pivoting oar_blade meshes anchored at handleNorm
    const oarGeom = makePartGeom(
      parts.oar_blade,
      parts.oar_blade.handleNorm?.[0] ?? 0.1406,
      parts.oar_blade.handleNorm?.[1] ?? 0.498
    );
    const oarRightMat = new THREE.MeshStandardMaterial({
      map: data.tex,
      alphaTest: 0.5,
      depthWrite: true,
      roughness: 0.84,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    this.boatOarLeftMat = new THREE.MeshStandardMaterial({
      map: data.tex,
      color: '#cfd5d8',
      alphaTest: 0.5,
      depthWrite: true,
      roughness: 0.84,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    this.boatOarRight = new THREE.Mesh(oarGeom, oarRightMat);
    this.boatOarLeft = new THREE.Mesh(oarGeom, this.boatOarLeftMat);
    this.boatOarRight.scale.set(this.boatBaseW * 0.48, this.boatBaseH * 0.48, 1);
    this.boatOarLeft.scale.set(this.boatBaseW * 0.48, this.boatBaseH * 0.48, 1);
    this.boatOarRight.castShadow = true;
    this.boatOarRight.customDepthMaterial = hullDepthMat;
    this.boatOarLeft.castShadow = false;
    this.boatOarRight.name = 'boat_oar_right';
    this.boatOarLeft.name = 'boat_oar_left';
    this.boatGroup.add(this.boatOarLeft, this.boatOarRight);
    this.disposables.push(oarGeom, oarRightMat, this.boatOarLeftMat);

    // Swinging prow_lantern anchored at hookNorm
    const lanternGeom = makePartGeom(
      parts.prow_lantern,
      parts.prow_lantern.hookNorm?.[0] ?? 0.498,
      parts.prow_lantern.hookNorm?.[1] ?? 0.0898
    );
    this.boatLanternMat = new THREE.MeshStandardMaterial({
      map: data.tex,
      emissiveMap: data.tex,
      emissive: new THREE.Color('#ffad42'),
      emissiveIntensity: 0.4,
      alphaTest: 0.5,
      depthWrite: true,
      roughness: 0.65,
      metalness: 0.25,
      side: THREE.DoubleSide,
    });
    this.boatLanternMesh = new THREE.Mesh(lanternGeom, this.boatLanternMat);
    this.boatLanternMesh.scale.set(this.boatBaseW * 0.24, this.boatBaseH * 0.24, 1);
    this.boatLanternMesh.name = 'boat_prow_lantern';
    this.boatGroup.add(this.boatLanternMesh);
    this.disposables.push(lanternGeom, this.boatLanternMat);

    this.boatHasLiveLanternPos = true;
  }

  private applyRowerClassTint(classId: ClassId): void {
    if (!this.boatRowerMat) return;
    const cls = CHARACTER_CLASSES[classId];
    if (!cls) {
      this.boatRowerMat.color.set('#ffffff');
      return;
    }
    // Gentle cloak/accent wash preserving dark Franco-Belgian ink linework
    this.tmpColor.set(cls.colors.accent).lerp(this.whiteColor, 0.58);
    this.boatRowerMat.color.copy(this.tmpColor);
  }

  private buildFallbackBoat(boatData: BoatSheetData): void {
    this.boatSheet = boatData;
    this.boatBaseW = boatData.manifest.sizeM[0];
    this.boatBaseH = boatData.manifest.sizeM[1];
    const keelNorm =
      boatData.manifest.keelNormY?.r0c0 ?? DEFAULT_FALLBACK_KEEL_NORM_Y;
    this.boatGeom = new THREE.PlaneGeometry(1, 1);
    this.boatGeom.translate(0, boatData.isSheet ? keelNorm - 0.5 : 0.5, 0);
    if (boatData.isSheet) {
      setQuadSheetUv(this.boatGeom, 0, 0, boatData.manifest.cols, boatData.manifest.rows, 0.002);
    } else {
      setQuadSheetUv(this.boatGeom, 0, 0, 1, 1, 0);
    }
    this.boatMat = new THREE.MeshStandardMaterial({
      map: boatData.tex,
      alphaTest: 0.5,
      depthWrite: true,
      transparent: false,
      roughness: 0.84,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    this.boatDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: boatData.tex,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    this.boatMesh = new THREE.Mesh(this.boatGeom, this.boatMat);
    this.boatMesh.scale.set(this.boatBaseW, this.boatBaseH, 1);
    this.boatMesh.rotation.x = TILT_RAD;
    this.boatMesh.position.set(runtimeState.boat.x, SEA_LEVEL_Y, runtimeState.boat.z);
    this.boatMesh.castShadow = true;
    this.boatMesh.receiveShadow = false;
    this.boatMesh.customDepthMaterial = this.boatDepthMat;
    this.boatMesh.name = 'boat_token';
    this.scene.add(this.boatMesh);
    this.disposables.push(this.boatGeom, this.boatMat, this.boatDepthMat);
  }

  private async fetchHeroSheet(classId: ClassId): Promise<HeroSheetData> {
    try {
      const [manifest, tex] = await Promise.all([
        assetCache.loadJson<OverworldManifestJson>(`characters/${classId}/overworld_manifest.json`),
        assetCache.loadTexture(`characters/${classId}/overworld_sheet.webp`, {
          colorKind: 'srgb',
          pin: false,
        }),
      ]);
      return { tex, manifest, isSheet: true };
    } catch {
      const tex = await assetCache.loadTexture(`characters/${classId}/token.webp`, {
        colorKind: 'srgb',
        pin: false,
      });
      return { tex, manifest: DEFAULT_HERO_MANIFEST, isSheet: false };
    }
  }

  private async fetchBoatParts(): Promise<BoatPartsData | null> {
    try {
      const [manifest, tex] = await Promise.all([
        assetCache.loadJson<BoatPartsManifestJson>('characters/boat/boat_parts_manifest.json'),
        assetCache.loadTexture('characters/boat/boat_parts.webp', {
          colorKind: 'srgb',
          pin: true,
        }),
      ]);
      return { tex, manifest };
    } catch {
      return null;
    }
  }

  private async fetchBoatSheet(): Promise<BoatSheetData> {
    try {
      const [manifest, tex] = await Promise.all([
        assetCache.loadJson<BoatManifestJson>('characters/boat/boat_manifest.json'),
        assetCache.loadTexture('characters/boat/boat_sheet.webp', {
          colorKind: 'srgb',
          pin: true,
        }),
      ]);
      return { tex, manifest, isSheet: true };
    } catch {
      const tex = await assetCache.loadTexture('characters/boat/token.webp', {
        colorKind: 'srgb',
        pin: true,
      });
      return { tex, manifest: DEFAULT_BOAT_MANIFEST, isSheet: false };
    }
  }

  private ensureHeroSheet(classId: ClassId): void {
    if (this.heroSheets[classId] || this.heroLoading.has(classId) || this.disposed) return;
    this.heroLoading.add(classId);
    this.fetchHeroSheet(classId)
      .then((data) => {
        this.heroLoading.delete(classId);
        if (this.disposed) return;
        this.heroSheets[classId] = data;
        if (useGameStore.getState().classId === classId) {
          this.applyHeroSheet(classId, data);
        }
      })
      .catch(() => {
        this.heroLoading.delete(classId);
      });
  }

  private applyHeroSheet(classId: ClassId, data: HeroSheetData): void {
    this.currentHeroClass = classId;
    this.heroBaseW = data.manifest.sizeM[0];
    this.heroBaseH = data.manifest.sizeM[1];
    this.applyRowerClassTint(classId);
    if (this.heroMat && this.heroDepthMat && this.heroGeom) {
      this.heroMat.map = data.tex;
      this.heroDepthMat.map = data.tex;
      this.heroMat.needsUpdate = true;
      this.heroDepthMat.needsUpdate = true;
      if (this.heroRimMat) {
        this.heroRimMat.map = data.tex;
        this.heroRimMat.needsUpdate = true;
      }
      if (data.isSheet) {
        setQuadSheetUv(
          this.heroGeom,
          this.heroAnimCol,
          this.heroAnimRow,
          data.manifest.cols,
          data.manifest.rows,
          0.002
        );
      } else {
        setQuadSheetUv(this.heroGeom, 0, 0, 1, 1, 0);
      }
    }
  }

  private isNpcWalkableWithMargin(
    x: number,
    z: number,
    fromX: number,
    fromZ: number,
    margin = 0.65
  ): boolean {
    if (!this.map.isWalkableFoot(x, z, fromX, fromZ)) return false;
    const bcs = this.map.buildingColliders;
    for (let i = 0; i < bcs.length; i++) {
      const b = bcs[i];
      if (Math.abs(x - b.x) < b.halfW + margin && Math.abs(z - b.z) < b.halfD + margin) {
        return false;
      }
    }
    return true;
  }

  public registerNpcs(npcs: LivingNpcRef[]): void {
    const warmLights = this.map.lightsFx.filter((l) => l.kind === 'hearth' || l.kind === 'lantern');

    for (const ref of npcs) {
      // Shift Erwan slightly closer to forge_anvil so hammer strikes meet the steel
      if (ref.npcId === 'erwan' && this.anvilPos) {
        const candX = this.anvilPos.x + 1.55;
        const candZ = this.anvilPos.z + 1.35;
        if (this.isNpcWalkableWithMargin(candX, candZ, ref.x, ref.z, 0.55)) {
          const candY = this.map.getSampledHeightM(candX, candZ);
          ref.x = candX;
          ref.y = candY;
          ref.z = candZ;
          ref.actor.mesh.position.set(candX, candY, candZ);
          ref.badgeObject.position.x = candX;
          ref.badgeObject.position.z = candZ;
          ref.pickTarget.x = candX;
          ref.pickTarget.y = candY;
          ref.pickTarget.z = candZ;
          ref.pickTarget.pickMesh?.position.set(candX, candY, candZ);
        }
      }

      const homeX = ref.x;
      const homeY = ref.y;
      const homeZ = ref.z;
      const strolls = STROLLING_NPCS.has(ref.npcId);
      const waypoints: Array<{ x: number; z: number }> = [{ x: homeX, z: homeZ }];

      if (strolls) {
        const offsets: ReadonlyArray<[number, number]> = [
          [2.8, 0.8],
          [-2.6, 1.4],
          [1.2, -3.2],
          [-1.8, -2.2],
          [3.6, -1.8],
          [-3.2, -0.8],
        ];
        for (const [dx, dz] of offsets) {
          const wx = homeX + dx;
          const wz = homeZ + dz;
          if (!this.isNpcWalkableWithMargin(wx, wz, homeX, homeZ, 0.7)) continue;
          const wy = this.map.getSampledHeightM(wx, wz);
          if (Math.abs(wy - homeY) > 0.45) continue;
          if (waypoints.length < 4) waypoints.push({ x: wx, z: wz });
        }
      }

      let nightSpot: { x: number; z: number } | null = null;
      if (strolls) {
        let bestD = 18;
        for (const wl of warmLights) {
          const d = Math.hypot(wl.x - homeX, wl.z - homeZ);
          if (d >= bestD) continue;
          const tx = wl.x + (homeX >= wl.x ? 1.9 : -1.9);
          const tz = wl.z + (homeZ >= wl.z ? 1.9 : -1.9);
          if (!this.isNpcWalkableWithMargin(tx, tz, homeX, homeZ, 0.7)) continue;
          const wy = this.map.getSampledHeightM(tx, tz);
          if (Math.abs(wy - homeY) > 0.45) continue;
          bestD = d;
          nightSpot = { x: tx, z: tz };
        }
      }

      this.npcBehaviors.push({
        ref,
        homeX,
        homeY,
        homeZ,
        waypoints,
        nightSpot,
        targetIdx: 0,
        pauseTimer: 2.0 + Math.random() * 3.0,
        strolls,
        sparkTimer: 0.4 + Math.random() * 1.2,
        steamTimer: 0.6 + Math.random() * 1.4,
      });
    }
  }

  public getNpcPositions(): Array<{ npcId: NpcId; x: number; y: number; z: number }> {
    return this.npcBehaviors.map((nb) => ({
      npcId: nb.ref.npcId,
      x: nb.ref.x,
      y: nb.ref.y,
      z: nb.ref.z,
    }));
  }

  public getBoatLanternWorldPos(out: THREE.Vector3): boolean {
    if (!this.boatHasLiveLanternPos) return false;
    out.copy(this.boatLanternFlameWorldPos);
    return true;
  }

  private buildWildlife(
    fxSheetTex: THREE.Texture | null,
    getAtlasEntry: (propId: string) => PropAtlasEntry | null
  ): void {
    // 1. Seagulls (fx_anim_sheet.webp row 2: cols 0-2 flying ping-pong [0,1,2,1], col 3 perched)
    if (fxSheetTex) {
      for (let c = 0; c < 4; c++) {
        this.gullGeoms.push(makeSheetFrameGeom(c, 2, 4, 4, 0.008));
      }
      this.gullMat = new THREE.MeshBasicMaterial({
        map: fxSheetTex,
        transparent: true,
        alphaTest: 0.14,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.disposables.push(...this.gullGeoms, this.gullMat);

      const cx = this.map.widthM * 0.5;
      const cz = this.map.heightM * 0.5;
      for (let i = 0; i < 9; i++) {
        const startFrame = GULL_PING_PONG[i % GULL_PING_PONG.length];
        const mesh = new THREE.Mesh(this.gullGeoms[startFrame], this.gullMat);
        mesh.rotation.x = TILT_RAD * 0.8;
        // Realistic coastal gull scale 0.85–1.25m
        const size = 0.85 + (i % 5) * 0.10;
        mesh.scale.set(size, size, 1);
        mesh.renderOrder = 11;
        this.scene.add(mesh);

        let shadowMesh: THREE.Mesh | null = null;
        if (this.gullShadowGeom && this.gullShadowMat) {
          shadowMesh = new THREE.Mesh(this.gullShadowGeom, this.gullShadowMat);
          shadowMesh.scale.set(size * 0.85, 1, size * 0.55);
          shadowMesh.renderOrder = 2;
          this.scene.add(shadowMesh);
        }

        this.circlingGulls.push({
          mesh,
          shadowMesh,
          centerX: cx + Math.sin(i * 2.1) * 28,
          centerZ: cz + Math.cos(i * 1.7) * 28,
          radiusX: 12 + (i % 4) * 5.5,
          radiusZ: 9 + ((i + 1) % 3) * 5.0,
          height: 9.5 + (i % 4) * 2.2,
          angle: (i / 9) * Math.PI * 2,
          speed: (0.28 + (i % 3) * 0.08) * (i % 2 === 0 ? 1 : -1),
          flapPhase: i * 1.37,
          lastFrame: startFrame,
          baseSize: size,
        });
      }

      // Up to 4 perched gulls seated on pier_bollard props
      const bollards = this.map.props.filter((p) => p.propId === 'pier_bollard').slice(0, 4);
      const bollardEntry = getAtlasEntry('pier_bollard');
      const bollardH = bollardEntry ? bollardEntry.sizeM[1] : 2.0;
      for (let i = 0; i < bollards.length; i++) {
        const b = bollards[i];
        const py = b.y - 0.04 + bollardH * b.scale * 0.84 * TILT_COS;
        const pz = b.z + bollardH * b.scale * 0.84 * TILT_SIN + 0.10;
        const size = 0.88;
        const mesh = new THREE.Mesh(this.gullGeoms[3], this.gullMat);
        mesh.position.set(b.x, py, pz);
        mesh.rotation.x = TILT_RAD;
        mesh.scale.set(size, size, 1);
        mesh.renderOrder = 9;
        this.scene.add(mesh);

        let shadowMesh: THREE.Mesh | null = null;
        if (this.gullShadowGeom && this.gullShadowMat) {
          shadowMesh = new THREE.Mesh(this.gullShadowGeom, this.gullShadowMat);
          shadowMesh.position.set(b.x, b.y + 0.035, b.z);
          shadowMesh.scale.set(0.95, 1, 0.72);
          shadowMesh.renderOrder = 2;
          this.scene.add(shadowMesh);
        }

        this.perchedGulls.push({
          mesh,
          shadowMesh,
          perchX: b.x,
          perchY: py,
          perchZ: pz,
          groundY: b.y,
          state: 'perched',
          x: b.x,
          y: py,
          z: pz,
          vx: 0,
          vy: 0,
          vz: 0,
          timer: 0,
          flapPhase: i * 2.1,
          lastFrame: 3,
          baseSize: size,
        });
      }
    }

    // 2. 5 Dredge-style dark underwater shadows in validated open-sea tiles
    const shadowTex = makeSeaShadowTexture();
    const shadowGeom = new THREE.PlaneGeometry(1, 1);
    shadowGeom.rotateX(-Math.PI / 2);
    this.disposables.push(shadowTex, shadowGeom);

    const isDeepWaterEllipse = (cx: number, cz: number, rx: number, rz: number): boolean => {
      if (this.map.getTileElevation(cx, cz) !== 0) return false;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        if (this.map.getTileElevation(cx + Math.cos(a) * rx, cz + Math.sin(a) * rz) !== 0) {
          return false;
        }
      }
      return true;
    };

    const chosen: Array<{ cx: number; cz: number; rx: number; rz: number }> = [];
    for (let z = 18; z <= this.map.heightM - 18 && chosen.length < 5; z += 14) {
      for (let x = 18; x <= this.map.widthM - 18 && chosen.length < 5; x += 14) {
        const ox = x + ((z * 3) % 7) - 3;
        const oz = z + ((x * 5) % 7) - 3;
        const rx = 5.5 + (chosen.length % 3) * 1.4;
        const rz = 4.5 + ((chosen.length + 1) % 3) * 1.2;
        if (!isDeepWaterEllipse(ox, oz, rx + 2.0, rz + 2.0)) continue;
        if (chosen.some((c) => Math.hypot(c.cx - ox, c.cz - oz) < 16)) continue;
        chosen.push({ cx: ox, cz: oz, rx, rz });
      }
    }

    for (let i = 0; i < chosen.length; i++) {
      const c = chosen[i];
      const mat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        color: '#07141d',
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(shadowGeom, mat);
      const sx = 4.2 + (i % 3) * 1.6;
      const sz = 2.0 + (i % 2) * 0.65;
      mesh.scale.set(sx, 1, sz);
      mesh.renderOrder = 2;
      this.scene.add(mesh);
      this.seaShadows.push({
        mesh,
        mat,
        cx: c.cx,
        cz: c.cz,
        rx: c.rx,
        rz: c.rz,
        angle: i * 1.35,
        speed: 0.16 + (i % 3) * 0.04,
        dir: i % 2 === 0 ? 1 : -1,
        scaleX: sx,
        scaleZ: sz,
      });
      this.disposables.push(mat);
    }
  }

  public triggerRowStroke(): void {
    this.boatStrokeTimer = 0.001;
    this.boatBurstSplashed = false; // single splash fires strictly on plunge phase!
  }

  public getTelemetry(): { heroAnimRow: number; heroAnimCol: number; boatAnimRow: number } {
    return {
      heroAnimRow: this.heroAnimRow,
      heroAnimCol: this.heroAnimCol,
      boatAnimRow: this.boatAnimRow,
    };
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    baseScale: number,
    colorHex: string,
    gravity: number,
    isSteam = false
  ): void {
    const slot = this.particles.find((p) => p.life <= 0);
    if (!slot) return;
    slot.life = maxLife;
    slot.maxLife = maxLife;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.baseScale = baseScale;
    slot.gravity = gravity;
    slot.isSteam = isSteam;
    slot.mat.color.set(colorHex);
    slot.mat.opacity = isSteam ? 0.34 : 0.72;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(baseScale);
    slot.mesh.visible = true;
  }

  private spawnFootstepFx(x: number, y: number, z: number, rainIntensity: number): void {
    const isWet = rainIntensity > 0.2;
    const col = isWet ? '#a8d0de' : '#c6bda8';
    for (let i = 0; i < (isWet ? 3 : 2); i++) {
      this.spawnParticle(
        x + (Math.random() - 0.5) * 0.45,
        y + 0.14,
        z + (Math.random() - 0.5) * 0.25,
        (Math.random() - 0.5) * (isWet ? 1.5 : 0.7),
        isWet ? 1.5 + Math.random() * 0.9 : 0.55 + Math.random() * 0.45,
        (Math.random() - 0.5) * 0.6,
        isWet ? 0.36 : 0.44,
        isWet ? 0.22 : 0.28,
        col,
        isWet ? 5.8 : 0.8
      );
    }
  }

  private spawnOarSplashes(bx: number, bz: number, yaw: number, waveY: number): void {
    const perpX = Math.cos(yaw);
    const perpZ = -Math.sin(yaw);
    for (const side of [-1, 1]) {
      const ox = bx + perpX * side * 1.95;
      const oz = bz + perpZ * side * 1.95;
      for (let i = 0; i < 3; i++) {
        this.spawnParticle(
          ox + (Math.random() - 0.5) * 0.42,
          SEA_LEVEL_Y + waveY + 0.18,
          oz + (Math.random() - 0.5) * 0.42,
          perpX * side * (0.9 + Math.random() * 0.85) + (Math.random() - 0.5) * 0.7,
          1.7 + Math.random() * 1.2,
          perpZ * side * (0.9 + Math.random() * 0.85) + (Math.random() - 0.5) * 0.7,
          0.42 + Math.random() * 0.16,
          0.32 + Math.random() * 0.12,
          '#d8ebf0',
          6.8
        );
      }
    }
  }

  public update(
    dt: number,
    elapsedSec: number,
    isBoat: boolean,
    atmo: AtmosphereSample,
    effectiveWaveScale?: number,
    whirlpools?: ReadonlyArray<THREE.Vector4>
  ): void {
    const store = useGameStore.getState();
    const waveScale = effectiveWaveScale ?? atmo.waveScale;
    const hideTitleOverlays =
      store.screenPhase === 'title' || store.screenPhase === 'class_select';

    // 1. Hero class swap & animated directional sprite (`0.85m`/step calibrated)
    const wantClass = store.classId;
    if (this.currentHeroClass !== wantClass) {
      const cached = this.heroSheets[wantClass];
      if (cached) {
        this.applyHeroSheet(wantClass, cached);
      } else {
        this.ensureHeroSheet(wantClass);
      }
    }

    if (this.heroMesh && this.heroGeom) {
      this.heroMesh.visible = !isBoat;
      if (this.heroRimMesh) {
        this.heroRimMesh.visible = !isBoat && !hideTitleOverlays;
      }
      if (!isBoat) {
        const p = runtimeState.player;
        const speed = p.speed;
        const absX = Math.abs(p.vx);
        const absZ = Math.abs(p.vz);

        if (speed > 0.25) {
          // Deadzone absZ > 0.25 + hysteresis prevents diagonal flicker
          const hyst = 1.18;
          if (this.heroDir === 'side') {
            if (absZ > 0.25 && absZ > absX * hyst) {
              this.heroDir = p.vz >= 0 ? 'front' : 'back';
            }
          } else {
            if (absX > absZ * hyst) {
              this.heroDir = 'side';
            } else if (absZ > 0.25) {
              this.heroDir = p.vz >= 0 ? 'front' : 'back';
            }
          }

          if (this.heroDir === 'side') {
            if (p.vx < -0.15) this.heroFlipX = true;
            else if (p.vx > 0.15) this.heroFlipX = false;
          }
        }

        const sheet = this.heroSheets[this.currentHeroClass];
        const manifest = sheet?.manifest ?? DEFAULT_HERO_MANIFEST;
        const nextRow =
          this.heroDir === 'side'
            ? manifest.directions.side
            : this.heroDir === 'front'
              ? manifest.directions.front
              : manifest.directions.back;

        let nextCol = this.heroAnimCol;
        if (speed > 0.25) {
          this.heroIdleTimer = 0.12; // 0.12s smooth idle decel hold before snapping to idleCol
          const seq = manifest.walkSequence;
          // Calibrated to real ground displacement (~0.85m per stride step)
          this.heroWalkAcc += (speed * dt) / 0.85;
          const stepIdx = Math.floor(this.heroWalkAcc) % seq.length;
          nextCol = seq[stepIdx];
          if (stepIdx !== this.heroLastStepIdx && (stepIdx === 0 || stepIdx === 2)) {
            this.spawnFootstepFx(p.x, p.y, p.z, atmo.rainIntensity);
          }
          this.heroLastStepIdx = stepIdx;
        } else {
          this.heroLastStepIdx = -1;
          if (this.heroIdleTimer > 0) {
            this.heroIdleTimer = Math.max(0, this.heroIdleTimer - dt);
          } else {
            nextCol = manifest.idleCol;
            this.heroWalkAcc = 0;
          }
        }

        if (sheet?.isSheet && (nextRow !== this.heroAnimRow || nextCol !== this.heroAnimCol)) {
          this.heroAnimRow = nextRow;
          this.heroAnimCol = nextCol;
          setQuadSheetUv(this.heroGeom, nextCol, nextRow, manifest.cols, manifest.rows, 0.002);
        } else {
          this.heroAnimRow = nextRow;
          this.heroAnimCol = nextCol;
        }

        const moveRatio = Math.min(1, speed / 6.0);
        // Sync vertical bob directly to distance-driven heroWalkAcc phase
        const bob = Math.abs(Math.sin(this.heroWalkAcc * Math.PI)) * 0.10 * moveRatio;
        const curElev = this.map.getTileElevation(p.x, p.z);
        const northElev = this.map.getTileElevation(p.x, p.z - 0.9);
        const cliffNudgeZ = northElev > curElev ? 0.36 : 0;
        const flipSign = this.heroDir === 'side' && this.heroFlipX ? -1 : 1;
        const breath = 1.0 + Math.sin(elapsedSec * 2.4) * (speed > 0.25 ? 0.008 : 0.020);
        const sprintLean =
          this.heroDir === 'side' && speed > 6.6
            ? -0.085 * flipSign * Math.min(1, (speed - 6.6) / 3.0)
            : 0;

        this.heroMesh.position.set(p.x, p.y + bob, p.z + cliffNudgeZ);
        this.heroMesh.scale.set(this.heroBaseW * flipSign, this.heroBaseH * breath, 1);
        this.heroMesh.rotation.z =
          sprintLean + Math.sin(elapsedSec * 2.1) * 0.015 * (0.4 + atmo.windStrength * 0.8);

        if (this.heroRimMesh && this.heroRimMat) {
          this.heroRimMesh.position.copy(this.heroMesh.position);
          this.heroRimMesh.scale.copy(this.heroMesh.scale);
          this.heroRimMesh.rotation.copy(this.heroMesh.rotation);
          // Faint cool silhouette hint (Bayer cutout cleanly reveals hero behind roof)
          this.heroRimMat.color.set(atmo.nightFactor > 0.45 ? '#6ba8b8' : '#c6b898');
          this.heroRimMat.opacity = 0.08 + atmo.nightFactor * 0.04;
        }
      }
    }

    // 2. Boat update (composite rig preferred, fallback boat_sheet if missing)
    const b = runtimeState.boat;
    const waveY = sampleSeaWaveY(b.x, b.z, elapsedSec, waveScale, this.map, whirlpools);
    const waveSlopeX =
      sampleSeaWaveY(b.x + 1.5, b.z, elapsedSec, waveScale, this.map, whirlpools) -
      sampleSeaWaveY(b.x - 1.5, b.z, elapsedSec, waveScale, this.map, whirlpools);
    const waveSlopeZ =
      sampleSeaWaveY(b.x, b.z + 1.5, elapsedSec, waveScale, this.map, whirlpools) -
      sampleSeaWaveY(b.x, b.z - 1.5, elapsedSec, waveScale, this.map, whirlpools);
    const speed = Math.hypot(b.vx, b.vz);
    const dirX = speed > 0.35 ? b.vx : Math.sin(b.yaw);
    const dirZ = speed > 0.35 ? b.vz : Math.cos(b.yaw);
    const absX = Math.abs(dirX);
    const absZ = Math.abs(dirZ);

    if (speed > 0.25 || this.boatStrokeTimer > 0) {
      const hyst = 1.15;
      if (this.boatDir === 'side') {
        if (absZ > 0.22 && absZ > absX * hyst) this.boatDir = dirZ >= 0 ? 'bow' : 'stern';
      } else {
        if (absX > absZ * hyst) this.boatDir = 'side';
        else if (absZ > 0.22) this.boatDir = dirZ >= 0 ? 'bow' : 'stern';
      }
      if (this.boatDir === 'side') {
        if (dirX < -0.15) this.boatFlipX = true;
        else if (dirX > 0.15) this.boatFlipX = false;
      }
    }

    const oilRatio = store.lanternOn ? Math.max(0, Math.min(1, store.lanternOil / 100)) : 0;

    if (this.boatParts && this.boatGroup && this.boatHullMesh && this.boatRowerMesh) {
      const parts = this.boatParts.manifest.parts;
      const hullPart =
        this.boatDir === 'side'
          ? parts.hull_side
          : this.boatDir === 'bow'
            ? parts.hull_bow
            : parts.hull_stern;
      const hullGeom = this.boatHullGeoms[this.boatDir];
      const rowerGeom = this.boatRowerGeoms[this.boatDir];
      if (hullGeom && this.boatHullMesh.geometry !== hullGeom) {
        this.boatHullMesh.geometry = hullGeom;
      }
      if (rowerGeom && this.boatRowerMesh.geometry !== rowerGeom) {
        this.boatRowerMesh.geometry = rowerGeom;
      }

      this.boatAnimRow = this.boatDir === 'side' ? 0 : 1;
      const flipSign = this.boatDir === 'side' && this.boatFlipX ? -1 : 1;
      this.boatHullMesh.scale.set(this.boatBaseW * flipSign, this.boatBaseH, 1);

      // Seat rower directly from hull keelNormY & seatNormY
      const seatY =
        ((hullPart.keelNormY ?? 0.835) - (hullPart.seatNormY ?? 0.635)) * this.boatBaseH;
      const rowerScale = this.boatDir === 'side' ? 0.44 : 0.48;
      const rowerX = this.boatDir === 'side' ? -0.18 * flipSign : 0;
      const rowerY = this.boatDir === 'side' ? seatY - 0.04 : seatY + 0.08;
      // Side tucks waist behind near gunwale (-0.045); bow/stern sit visibly in front of opaque interior hull (+0.045)
      const rowerZ = this.boatDir === 'side' ? -0.045 : 0.045;
      this.boatRowerMesh.scale.set(
        this.boatBaseW * rowerScale * flipSign,
        this.boatBaseH * rowerScale,
        1
      );
      this.boatRowerMesh.position.set(rowerX, rowerY, rowerZ);

      // Continuous elliptical rowing stroke synced to [Espace] burst / velocity / idle drift
      let strokeAngle = 0;
      let strokeLift = 0;
      let splashTrigger = false;
      if (this.boatStrokeTimer > 0) {
        this.boatStrokeTimer += dt;
        const p = this.boatStrokeTimer / 0.62;
        if (p >= 1.0) {
          this.boatStrokeTimer = 0;
          this.boatBurstSplashed = false;
        } else {
          // Powerful sweep: catch -> plunge (p~0.30) -> pull -> feather recovery
          const theta = p * Math.PI * 2;
          strokeAngle = Math.cos(theta) * 0.68;
          strokeLift = -Math.sin(theta) * 0.34;
          if (p >= 0.28 && !this.boatBurstSplashed) {
            this.boatBurstSplashed = true;
            splashTrigger = true;
          }
          this.boatAnimCol = Math.min(3, Math.floor(p * 4));
        }
      } else if (speed > 0.7 && isBoat) {
        this.boatStrokePhase += dt * (2.6 + Math.min(4.5, speed) * 0.34);
        const s = Math.sin(this.boatStrokePhase);
        strokeAngle = Math.cos(this.boatStrokePhase) * 0.46;
        strokeLift = -s * 0.22;
        // Single plunge-phase splash in ALL orientations
        if (this.boatPrevSin <= 0.65 && s > 0.65) {
          splashTrigger = true;
        }
        this.boatPrevSin = s;
        this.boatAnimCol = Math.floor((this.boatStrokePhase / (Math.PI * 2)) * 4) & 3;
      } else {
        // Gentle idle drift feathering
        this.boatStrokePhase += dt * 1.15;
        strokeAngle = Math.sin(this.boatStrokePhase) * 0.09;
        strokeLift = -0.05 + Math.cos(this.boatStrokePhase) * 0.04;
        this.boatPrevSin = 0;
        this.boatAnimCol = 0;
      }

      if (splashTrigger) {
        this.spawnOarSplashes(b.x, b.z, b.yaw, waveY);
      }

      // Anchor 2 full pivoting oar_blade meshes extending cleanly past gunwales in ALL 3 orientations
      if (this.boatOarRight && this.boatOarLeft) {
        const oarScale = 0.56;
        if (this.boatDir === 'side') {
          this.boatOarRight.visible = true;
          this.boatOarLeft.visible = true;
          this.boatOarRight.position.set(-0.08 * flipSign, seatY + 0.28, 0.09);
          this.boatOarRight.scale.set(this.boatBaseW * oarScale * flipSign, this.boatBaseH * oarScale, 1);
          this.boatOarRight.rotation.z = (-0.34 + strokeLift * 0.88) * flipSign;
          this.boatOarRight.rotation.y = strokeAngle * 0.35 * flipSign;

          this.boatOarLeft.position.set(-0.18 * flipSign, seatY + 0.32, -0.09);
          this.boatOarLeft.scale.set(this.boatBaseW * oarScale * 0.92 * flipSign, this.boatBaseH * oarScale * 0.92, 1);
          this.boatOarLeft.rotation.z = (-0.28 + strokeLift * 0.72) * flipSign;
          this.boatOarLeft.rotation.y = strokeAngle * 0.30 * flipSign;
        } else {
          // bow / stern symmetric oars strictly in front of hull & rower fists (no -Z hull clipping!)
          const zOar = 0.095;
          const yOar = rowerY + 0.28;
          this.boatOarRight.visible = true;
          this.boatOarLeft.visible = true;
          this.boatOarRight.position.set(0.60, yOar, zOar);
          this.boatOarRight.scale.set(this.boatBaseW * oarScale, this.boatBaseH * oarScale, 1);
          this.boatOarRight.rotation.y = 0.08 + strokeAngle * 0.14;
          this.boatOarRight.rotation.z = -0.22 + strokeLift * 0.78;

          this.boatOarLeft.position.set(-0.60, yOar, zOar);
          this.boatOarLeft.scale.set(-this.boatBaseW * oarScale, this.boatBaseH * oarScale, 1);
          this.boatOarLeft.rotation.y = -0.08 - strokeAngle * 0.14;
          this.boatOarLeft.rotation.z = 0.22 - strokeLift * 0.78;
        }
      }

      // Apply pitch + roll wave dynamics
      const pitchWave = Math.max(-0.14, Math.min(0.14, -waveSlopeZ * 0.42));
      const rollWave = Math.max(-0.18, Math.min(0.18, -waveSlopeX * 0.46));
      const targetRoll = rollWave + b.roll * 0.24 + Math.sin(elapsedSec * 2.0) * 0.025 * waveScale;
      this.boatGroup.position.set(b.x, SEA_LEVEL_Y + waveY - 0.04, b.z);
      this.boatGroup.rotation.set(TILT_RAD + pitchWave, 0, targetRoll);

      // Swinging prow_lantern anchored at prowTipNorm (side) or starboard bow/stern corner (clear of rower face!)
      if (this.boatLanternMesh && this.boatLanternMat) {
        if (this.boatDir === 'side') {
          const tipX = ((parts.hull_side.prowTipNorm?.[0] ?? 0.9434) - 0.5) * this.boatBaseW * flipSign;
          const tipY =
            ((parts.hull_side.keelNormY ?? 0.832) - (parts.hull_side.prowTipNorm?.[1] ?? 0.4922)) *
            this.boatBaseH;
          this.boatLanternMesh.position.set(tipX, tipY + 0.04, 0.08);
          this.boatLanternMesh.scale.set(this.boatBaseW * 0.24, this.boatBaseH * 0.24, 1);
          this.boatLanternMesh.visible = true;
        } else if (this.boatDir === 'bow') {
          this.boatLanternMesh.position.set(0.62, 1.15, 0.13);
          this.boatLanternMesh.scale.set(this.boatBaseW * 0.20, this.boatBaseH * 0.20, 1);
          this.boatLanternMesh.visible = true;
        } else {
          this.boatLanternMesh.position.set(0.64, 1.08, -0.02);
          this.boatLanternMesh.scale.set(this.boatBaseW * 0.19, this.boatBaseH * 0.19, 1);
          this.boatLanternMesh.visible = true;
        }
        // Gentle damped pendulum swing reacting to boat roll + wind
        const swingTarget = -targetRoll * 1.4 + Math.sin(elapsedSec * 2.6) * 0.08 * (0.4 + atmo.windStrength);
        this.boatLanternSwingVel += (swingTarget - this.boatLanternSwing) * Math.min(1, dt * 16);
        this.boatLanternSwingVel *= Math.pow(0.18, dt);
        this.boatLanternSwing += this.boatLanternSwingVel * dt;
        this.boatLanternMesh.rotation.z = Math.max(-0.42, Math.min(0.42, this.boatLanternSwing));

        const flicker = 0.92 + Math.sin(elapsedSec * 7.8) * 0.08;
        this.boatLanternMat.emissiveIntensity =
          oilRatio > 0 ? oilRatio * (0.45 + atmo.windowGlow * 1.35) * flicker : 0;

        this.boatGroup.updateMatrixWorld(true);
        const flameOffY =
          ((parts.prow_lantern.hookNorm?.[1] ?? 0.0898) -
            (parts.prow_lantern.flameNorm?.[1] ?? 0.6033)) *
          this.boatBaseH *
          0.24;
        this.tmpVec.set(0, flameOffY, 0);
        this.boatLanternMesh.localToWorld(this.tmpVec);
        this.boatLanternFlameWorldPos.copy(this.tmpVec);
        this.boatHasLiveLanternPos = true;
      }
    } else if (this.boatMesh && this.boatGeom) {
      // Legacy fallback boat_sheet with per-cell keelNormY
      const bData = this.boatSheet;
      const bm = bData?.manifest ?? DEFAULT_BOAT_MANIFEST;
      let bRow = bm.sideRow;
      let bCol = 0;
      let splashTrigger = false;

      if (this.boatStrokeTimer > 0) {
        this.boatStrokeTimer += dt;
        const p = this.boatStrokeTimer / 0.58;
        if (p >= 1.0) {
          this.boatStrokeTimer = 0;
          this.boatBurstSplashed = false;
        } else {
          if (this.boatDir === 'side') {
            bRow = bm.sideRow;
            bCol = Math.min(bm.sideFrames - 1, Math.floor(p * bm.sideFrames));
          } else {
            bRow = this.boatDir === 'bow' ? bm.bowRow : bm.sternRow;
            const cols = this.boatDir === 'bow' ? bm.bowCols : bm.sternCols;
            bCol = p < 0.55 ? cols[1] : cols[0];
          }
          if (p >= 0.28 && !this.boatBurstSplashed) {
            this.boatBurstSplashed = true;
            splashTrigger = true;
          }
        }
      } else if (speed > 0.9 && isBoat) {
        if (this.boatDir === 'side') {
          bRow = bm.sideRow;
          bCol = Math.floor(elapsedSec * 2.8) % bm.sideFrames;
        } else {
          bRow = this.boatDir === 'bow' ? bm.bowRow : bm.sternRow;
          const cols = this.boatDir === 'bow' ? bm.bowCols : bm.sternCols;
          bCol = cols[Math.floor(elapsedSec * 2.2) % cols.length];
        }
      } else {
        bRow = this.boatDir === 'side' ? bm.sideRow : this.boatDir === 'bow' ? bm.bowRow : bm.sternRow;
        bCol = this.boatDir === 'side' ? 0 : this.boatDir === 'bow' ? bm.bowCols[0] : bm.sternCols[0];
      }

      if (splashTrigger) this.spawnOarSplashes(b.x, b.z, b.yaw, waveY);

      if (bData?.isSheet && (bRow !== this.boatAnimRow || bCol !== this.boatAnimCol)) {
        this.boatAnimRow = bRow;
        this.boatAnimCol = bCol;
        setQuadSheetUv(this.boatGeom, bCol, bRow, bm.cols, bm.rows, 0.002);
      } else {
        this.boatAnimRow = bRow;
        this.boatAnimCol = bCol;
      }

      const pitchWave = Math.max(-0.12, Math.min(0.12, -waveSlopeZ * 0.36));
      const rollWave = Math.max(-0.14, Math.min(0.14, -waveSlopeX * 0.38));
      this.boatMesh.position.set(b.x, SEA_LEVEL_Y + waveY + 0.02, b.z);
      const flipSign = this.boatDir === 'side' && this.boatFlipX ? -1 : 1;
      this.boatMesh.scale.set(this.boatBaseW * flipSign, this.boatBaseH, 1);
      this.boatMesh.rotation.set(TILT_RAD + pitchWave, 0, rollWave + b.roll * 0.28);
      this.boatLanternFlameWorldPos.set(b.x, SEA_LEVEL_Y + waveY + 2.1, b.z + 0.8);
      this.boatHasLiveLanternPos = true;
    }

    // 3. Living NPCs: buildingColliders margin, Erwan anvil, Katell hearth steam
    const focusX = isBoat ? runtimeState.boat.x : runtimeState.player.x;
    const focusZ = isBoat ? runtimeState.boat.z : runtimeState.player.z;
    const isNightRetreat = atmo.nightFactor > 0.6;

    for (let i = 0; i < this.npcBehaviors.length; i++) {
      const nb = this.npcBehaviors[i];
      const nv = nb.ref;
      const dPlayer = Math.hypot(focusX - nv.x, focusZ - nv.z);
      let isMoving = false;

      if (nb.strolls) {
        const dest =
          isNightRetreat && nb.nightSpot
            ? nb.nightSpot
            : nb.waypoints[nb.targetIdx % nb.waypoints.length];
        const dx = dest.x - nv.x;
        const dz = dest.z - nv.z;
        const dist = Math.hypot(dx, dz);

        if (dPlayer < 4.5 && !isNightRetreat) {
          nb.pauseTimer = Math.max(nb.pauseTimer, 0.8);
        } else if (dist > 0.22 && nb.pauseTimer <= 0) {
          const step = Math.min(dist, dt * 1.15);
          const nx = nv.x + (dx / dist) * step;
          const nz = nv.z + (dz / dist) * step;
          if (this.isNpcWalkableWithMargin(nx, nz, nv.x, nv.z, 0.65)) {
            const ny = this.map.getSampledHeightM(nx, nz);
            nv.x = nx;
            nv.y = ny;
            nv.z = nz;
            nv.actor.mesh.position.set(nx, ny, nz);
            nv.badgeObject.position.x = nx;
            nv.badgeObject.position.z = nz;
            nv.pickTarget.x = nx;
            nv.pickTarget.y = ny;
            nv.pickTarget.z = nz;
            nv.pickTarget.pickMesh?.position.set(nx, ny, nz);
            isMoving = true;
            if (Math.abs(dx) > 0.1) nv.actor.flipX = dx < 0;
          } else {
            nb.pauseTimer = 1.5;
            nb.targetIdx = (nb.targetIdx + 1) % nb.waypoints.length;
          }
        } else if (dist <= 0.22) {
          nb.pauseTimer = isNightRetreat ? 4.0 : 2.8 + Math.random() * 3.0;
          if (!isNightRetreat) {
            nb.targetIdx = (nb.targetIdx + 1) % nb.waypoints.length;
          }
        } else {
          nb.pauseTimer -= dt;
        }
      }

      if (!isMoving && dPlayer < 10.0) {
        nv.actor.flipX = focusX < nv.x;
      }

      let scaleYMod = 1.0 + Math.sin(elapsedSec * 2.1 + nv.actor.phase) * 0.024;
      let rotZ = 0;
      let bobY = isMoving ? Math.abs(Math.sin(elapsedSec * 6.4)) * 0.07 : 0;

      if (nv.npcId === 'erwan') {
        const strike = Math.sin(elapsedSec * 3.6 + nv.actor.phase);
        rotZ = strike > 0.72 ? -0.14 : 0.04;
        scaleYMod = 1.0 + (strike > 0.72 ? -0.045 : 0.02);
        nb.sparkTimer -= dt;
        if (nb.sparkTimer <= 0 && dPlayer < 52) {
          nb.sparkTimer = 0.75 + Math.random() * 0.9;
          const sx = this.anvilPos ? this.anvilPos.x : nv.x - 1.0;
          const sy = this.anvilPos ? this.anvilPos.y : nv.y + 1.1;
          const sz = this.anvilPos ? this.anvilPos.z : nv.z + 0.1;
          for (let k = 0; k < 4; k++) {
            this.spawnParticle(
              sx,
              sy,
              sz,
              (Math.random() - 0.5) * 2.2,
              1.6 + Math.random() * 1.4,
              (Math.random() - 0.5) * 1.2,
              0.42 + Math.random() * 0.2,
              0.16,
              k % 2 === 0 ? '#ffd06b' : '#ff8c3a',
              4.6
            );
          }
        }
      } else if (nv.npcId === 'katell') {
        rotZ = Math.sin(elapsedSec * 2.4 + nv.actor.phase) * 0.045;
        scaleYMod = 1.0 + Math.sin(elapsedSec * 3.0) * 0.028;
        nb.steamTimer -= dt;
        if (nb.steamTimer <= 0 && dPlayer < 45) {
          nb.steamTimer = 0.9 + Math.random() * 0.8;
          // Anchor Katell pot steam directly onto hearth_fire prop!
          const sx = this.katellHearthPos ? this.katellHearthPos.x : nv.x - 0.9;
          const sy = this.katellHearthPos ? this.katellHearthPos.y : nv.y + 1.05;
          const sz = this.katellHearthPos ? this.katellHearthPos.z : nv.z + 0.15;
          this.spawnParticle(
            sx,
            sy,
            sz,
            (Math.random() - 0.5) * 0.3 - atmo.windStrength * 0.4,
            0.75 + Math.random() * 0.35,
            0.05,
            1.6,
            0.40,
            '#d2d6da',
            -0.1,
            true
          );
        }
      } else if (nv.npcId === 'rozenn') {
        bobY += Math.abs(Math.sin(elapsedSec * 3.8 + nv.actor.phase)) * 0.035;
        rotZ = Math.sin(elapsedSec * 1.9 + nv.actor.phase) * 0.035;
      } else if (nv.npcId === 'corentin') {
        rotZ = Math.sin(elapsedSec * 1.6 + nv.actor.phase) * 0.065;
        scaleYMod = 0.985 + Math.sin(elapsedSec * 3.2) * 0.032;
      } else if (nv.npcId === 'nolwenn') {
        if (dPlayer >= 10.0) {
          nv.actor.flipX = Math.sin(elapsedSec * 0.45) < 0;
        }
        rotZ = Math.sin(elapsedSec * 1.3) * 0.025;
      } else {
        rotZ = Math.sin(elapsedSec * 1.5 + nv.actor.phase) * 0.022;
      }

      nv.actor.mesh.position.y = nv.y + bobY;
      nv.actor.mesh.rotation.z = rotZ;
      nv.actor.mesh.scale.set(
        nv.actor.baseW * (nv.actor.flipX ? -1 : 1),
        nv.actor.baseH * scaleYMod,
        1
      );
      nv.badgeObject.position.y = nv.y + 3.05 + Math.sin(elapsedSec * 2.8 + nv.actor.phase) * 0.12;
    }

    // 4. Wildlife: ping-pong [0,1,2,1] gulls at 0.85–1.25m + grounded shadows
    const visibleGulls = Math.round(this.circlingGulls.length * atmo.seagullActivity);
    for (let i = 0; i < this.circlingGulls.length; i++) {
      const g = this.circlingGulls[i];
      if (i >= visibleGulls || !this.gullGeoms.length) {
        g.mesh.visible = false;
        if (g.shadowMesh) g.shadowMesh.visible = false;
        continue;
      }
      g.mesh.visible = true;
      g.angle += dt * g.speed;
      const gx = g.centerX + Math.cos(g.angle) * g.radiusX;
      const gz = g.centerZ + Math.sin(g.angle) * g.radiusZ;
      const dx = -Math.sin(g.angle) * g.speed * g.radiusX;
      const bob = Math.sin(elapsedSec * 1.8 + g.flapPhase) * 0.55;
      g.mesh.position.set(gx, g.height + bob, gz);
      const frame = GULL_PING_PONG[Math.floor(elapsedSec * 6.5 + g.flapPhase) % GULL_PING_PONG.length];
      if (frame !== g.lastFrame) {
        g.lastFrame = frame;
        g.mesh.geometry = this.gullGeoms[frame];
      }
      g.mesh.scale.x = dx < 0 ? -g.baseSize : g.baseSize;
      if (g.shadowMesh) {
        const groundY =
          this.map.getTileElevation(gx, gz) === 0
            ? SEA_LEVEL_Y + 0.08
            : this.map.getHeightM(gx, gz) + 0.04;
        g.shadowMesh.visible = true;
        g.shadowMesh.position.set(gx + 1.8, groundY, gz + 1.4);
      }
    }

    for (let i = 0; i < this.perchedGulls.length; i++) {
      const pg = this.perchedGulls[i];
      if (atmo.seagullActivity < 0.12 || !this.gullGeoms.length) {
        pg.mesh.visible = false;
        if (pg.shadowMesh) pg.shadowMesh.visible = false;
        continue;
      }
      pg.mesh.visible = true;
      const d = Math.hypot(focusX - pg.x, focusZ - pg.z);
      if (pg.state === 'perched') {
        if (pg.lastFrame !== 3) {
          pg.lastFrame = 3;
          pg.mesh.geometry = this.gullGeoms[3];
        }
        if (d < 9.0) {
          pg.state = 'flying_away';
          pg.timer = 0;
          const inv = d > 0.2 ? 1 / d : 1;
          pg.vx = (pg.x - focusX) * inv * 5.2 + (Math.random() - 0.5) * 2.0;
          pg.vy = 5.4 + Math.random() * 1.8;
          pg.vz = (pg.z - focusZ) * inv * 4.5 - 2.0;
        }
      } else if (pg.state === 'flying_away') {
        pg.timer += dt;
        pg.x += pg.vx * dt;
        pg.y += pg.vy * dt;
        pg.z += pg.vz * dt;
        pg.vy = Math.max(0.4, pg.vy - dt * 1.4);
        const frame = GULL_PING_PONG[Math.floor(elapsedSec * 9.0 + pg.flapPhase) % GULL_PING_PONG.length];
        if (frame !== pg.lastFrame) {
          pg.lastFrame = frame;
          pg.mesh.geometry = this.gullGeoms[frame];
        }
        pg.mesh.position.set(pg.x, pg.y, pg.z);
        pg.mesh.scale.x = pg.vx < 0 ? -pg.baseSize : pg.baseSize;
        if (pg.timer > 15.0 && Math.hypot(focusX - pg.perchX, focusZ - pg.perchZ) > 16.0) {
          pg.state = 'returning';
        }
      } else {
        const dx = pg.perchX - pg.x;
        const dy = pg.perchY - pg.y;
        const dz = pg.perchZ - pg.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 0.35) {
          pg.x = pg.perchX;
          pg.y = pg.perchY;
          pg.z = pg.perchZ;
          pg.mesh.position.set(pg.x, pg.y, pg.z);
          pg.state = 'perched';
        } else {
          const step = Math.min(dist, dt * 6.0);
          pg.x += (dx / dist) * step;
          pg.y += (dy / dist) * step;
          pg.z += (dz / dist) * step;
          pg.mesh.position.set(pg.x, pg.y, pg.z);
          pg.mesh.scale.x = dx < 0 ? -pg.baseSize : pg.baseSize;
          const frame = GULL_PING_PONG[Math.floor(elapsedSec * 7.0 + pg.flapPhase) % GULL_PING_PONG.length];
          if (frame !== pg.lastFrame) {
            pg.lastFrame = frame;
            pg.mesh.geometry = this.gullGeoms[frame];
          }
        }
      }
      if (pg.shadowMesh) {
        pg.shadowMesh.visible = true;
        pg.shadowMesh.position.set(pg.x, pg.groundY + 0.035, pg.z);
      }
    }

    // 5. Dredge-style dark underwater shadows gliding beneath the wave surface
    for (let i = 0; i < this.seaShadows.length; i++) {
      const sh = this.seaShadows[i];
      sh.angle += dt * sh.speed * sh.dir;
      const sx = sh.cx + Math.cos(sh.angle) * sh.rx;
      const sz = sh.cz + Math.sin(sh.angle) * sh.rz;
      const vx = -Math.sin(sh.angle) * sh.speed * sh.dir * sh.rx;
      const vz = Math.cos(sh.angle) * sh.speed * sh.dir * sh.rz;
      const wy = sampleSeaWaveY(sx, sz, elapsedSec, waveScale, this.map, whirlpools);
      sh.mesh.position.set(sx, SEA_LEVEL_Y + wy + 0.055, sz);
      sh.mesh.rotation.y = -Math.atan2(vz, vx);
      const pulse = 0.92 + Math.sin(elapsedSec * 1.4 + i) * 0.08;
      sh.mesh.scale.set(sh.scaleX * pulse, 1, sh.scaleZ);
      sh.mat.opacity = 0.34 + (1.0 - atmo.nightFactor * 0.45) * 0.14;
    }

    // 6. Step particle pool
    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      if (pt.life <= 0) continue;
      pt.life -= dt;
      if (pt.life <= 0) {
        pt.mesh.visible = false;
        continue;
      }
      pt.vy -= pt.gravity * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      const k = pt.life / pt.maxLife;
      if (pt.isSteam) {
        pt.mesh.scale.setScalar(pt.baseScale * (1.0 + (1.0 - k) * 1.6));
        pt.mat.opacity = Math.sin(k * Math.PI) * (0.28 * (1.0 - atmo.nightFactor * 0.55));
      } else {
        pt.mesh.scale.setScalar(pt.baseScale * (0.65 + k * 0.55));
        pt.mat.opacity = k * 0.78;
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    for (let i = 0; i < this.disposables.length; i++) {
      this.disposables[i].dispose();
    }
    this.disposables.length = 0;
    this.npcBehaviors = [];
    this.circlingGulls = [];
    this.perchedGulls = [];
    this.seaShadows = [];
    this.particles = [];
    this.heroLoading.clear();
  }
}
