import * as THREE from 'three';
import type { AtmosphereSample } from '../../config/atmosphere';
import type { ClassId } from '../../config/classes';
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
// PENN-AR-BED V2 — LIVING WORLD ACTORS & WILDLIFE
//   - Animated 4-hero directional overworld sprite sheets (`side`/`front`/`back`)
//     with walk cycle hysteresis, breathing, footstep dust & rain splashes
//   - Animated 4-orientation rowboat (`side`/`bow`/`stern`) anchored at shared
//     waterline keel `y = 200` (`v = 0.78125`) so the catch oar plunges cleanly
//     beneath the sea surface, with synced oar strokes & splash droplets
//   - Living NPCs with differentiated craft animations (Erwan hammer + sparks,
//     Katell cauldron + steam, Rozenn bustle, Corentin repair, Nolwenn lookout),
//     player facing, daytime alley strolls, night hearth retreat & synced picks
//   - Circling + startling perched seagulls (`fx_anim_sheet.webp` row 2)
//   - 5 Dredge-style dark underwater shadows gliding in validated deep water
// ============================================================================

const TILT_RAD = -18 * (Math.PI / 180);
const TILT_COS = Math.cos(TILT_RAD);
const TILT_SIN = Math.sin(TILT_RAD);

// Waterline keel locked at pixel y=200 of 256px cell (`200/256 = 0.78125` from top)
const BOAT_KEEL_FROM_BOTTOM = 1.0 - 200 / 256; // 0.21875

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
  badgeSprite: THREE.Sprite;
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
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  height: number;
  angle: number;
  speed: number;
  flapPhase: number;
  lastFrame: number;
}

interface PerchedGull {
  mesh: THREE.Mesh;
  perchX: number;
  perchY: number;
  perchZ: number;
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

export function sampleSeaWaveY(x: number, z: number, elapsedSec: number, waveScale: number): number {
  const swellA = Math.sin(x * 0.14 + z * 0.09 + elapsedSec * 1.15) * 0.13;
  const swellB = Math.cos(x * 0.22 - z * 0.19 - elapsedSec * 0.88) * 0.08;
  const chop = Math.sin(x * 0.55 + z * 0.42 + elapsedSec * 2.1) * 0.025;
  return (swellA + swellB + chop) * waveScale;
}

function setQuadSheetUv(
  geom: THREE.BufferGeometry,
  col: number,
  row: number,
  cols: number,
  rows: number,
  inset = 0.003
): void {
  const uv = geom.attributes.uv as THREE.BufferAttribute;
  const u0 = col / cols + inset;
  const u1 = (col + 1) / cols - inset;
  // flipY = false: row 0 top at v=0, bottom row at v=1
  const vTop = row / rows + inset;
  const vBot = (row + 1) / rows - inset;
  for (let i = 0; i < uv.count; i++) {
    const isRight = i % 2 === 1;
    const isTop = i < 2;
    uv.setXY(i, isRight ? u1 : u0, isTop ? vTop : vBot);
  }
  uv.needsUpdate = true;
}

function makeSheetFrameGeom(col: number, row: number, cols = 4, rows = 4, inset = 0.006): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(1, 1);
  geom.translate(0, 0.5, 0);
  setQuadSheetUv(geom, col, row, cols, rows, inset);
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
    // Elongated curved marine creature silhouette (Dredge-style dark sea shape)
    ctx.fillStyle = 'rgba(7, 16, 22, 0.55)';
    ctx.beginPath();
    ctx.moveTo(10, 32);
    ctx.quadraticCurveTo(36, 12, 82, 18);
    ctx.quadraticCurveTo(106, 22, 118, 32);
    ctx.quadraticCurveTo(106, 42, 82, 46);
    ctx.quadraticCurveTo(36, 52, 10, 32);
    ctx.closePath();
    ctx.fill();

    // Subtle soft outer halo for submerged depth feel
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
  getAtlasEntry: (propId: string) => PropAtlasEntry | null;
}

export class WorldLivingActors {
  private readonly scene: THREE.Scene;
  private readonly map: ParsedMapData;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  // Hero directional animation state
  private heroMesh: THREE.Mesh | null = null;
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
  private heroLastStepIdx = -1;
  private heroBaseW = 1.85;
  private heroBaseH = 2.55;

  // Boat 4-orientation + oar animation state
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
  private boatBaseW = 4.4;
  private boatBaseH = 3.1;
  private boatLastSplash = 0;

  // Living NPCs
  private npcBehaviors: NpcBehaviorState[] = [];
  private anvilPos: { x: number; y: number; z: number } | null = null;

  // Particles pool (dust, rain splashes, oar spray, forge sparks, cauldron steam)
  private particles: ParticleEntry[] = [];
  private particleGeom: THREE.PlaneGeometry;
  private discSoftTex: THREE.CanvasTexture;

  // Wildlife: seagulls + Dredge-style sea shadows
  private gullMat: THREE.MeshBasicMaterial | null = null;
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

    // Pre-allocate 42 pooled FX particles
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

    // Locate forge_anvil for Erwan's sparks
    const anvil = this.map.props.find((p) => p.propId === 'forge_anvil');
    if (anvil) {
      this.anvilPos = { x: anvil.x, y: anvil.y + 1.15, z: anvil.z + 0.16 };
    }

    this.buildWildlife(opts.fxSheetTex, opts.getAtlasEntry);
  }

  public async loadHeroAndBoat(): Promise<void> {
    const classId = useGameStore.getState().classId;
    const [heroData, boatData] = await Promise.all([
      this.fetchHeroSheet(classId),
      this.fetchBoatSheet(),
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
    this.disposables.push(this.heroGeom, this.heroMat, this.heroDepthMat);

    // Boat quad (keel locked at y=200/256 from top so local y=0 kisses waves & dipping oar plunges below water!)
    this.boatSheet = boatData;
    this.boatBaseW = boatData.manifest.sizeM[0];
    this.boatBaseH = boatData.manifest.sizeM[1];
    this.boatGeom = new THREE.PlaneGeometry(1, 1);
    this.boatGeom.translate(0, boatData.isSheet ? 0.5 - BOAT_KEEL_FROM_BOTTOM : 0.5, 0);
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
    this.boatMesh.receiveShadow = true;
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
    if (this.heroMat && this.heroDepthMat && this.heroGeom) {
      this.heroMat.map = data.tex;
      this.heroDepthMat.map = data.tex;
      this.heroMat.needsUpdate = true;
      this.heroDepthMat.needsUpdate = true;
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

  public registerNpcs(npcs: LivingNpcRef[]): void {
    const warmLights = this.map.lightsFx.filter((l) => l.kind === 'hearth' || l.kind === 'lantern');

    for (const ref of npcs) {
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
          if (!this.map.isWalkableFoot(wx, wz, homeX, homeZ)) continue;
          const wy = this.map.getSampledHeightM(wx, wz);
          if (Math.abs(wy - homeY) > 0.45) continue;
          if (waypoints.length < 4) waypoints.push({ x: wx, z: wz });
        }
      }

      // Find nearest validated walkable retreat spot near a hearth/lantern for night
      let nightSpot: { x: number; z: number } | null = null;
      if (strolls) {
        let bestD = 18;
        for (const wl of warmLights) {
          const d = Math.hypot(wl.x - homeX, wl.z - homeZ);
          if (d >= bestD) continue;
          const tx = wl.x + (homeX >= wl.x ? 1.8 : -1.8);
          const tz = wl.z + (homeZ >= wl.z ? 1.8 : -1.8);
          if (!this.map.isWalkableFoot(tx, tz, homeX, homeZ)) continue;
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

  private buildWildlife(
    fxSheetTex: THREE.Texture | null,
    getAtlasEntry: (propId: string) => PropAtlasEntry | null
  ): void {
    // 1. Seagulls (fx_anim_sheet.webp row 2: cols 0-2 flying, col 3 perched-right)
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
        const mesh = new THREE.Mesh(this.gullGeoms[i % 3], this.gullMat);
        mesh.rotation.x = TILT_RAD * 0.8;
        const size = 1.6 + (i % 3) * 0.35;
        mesh.scale.set(size, size, 1);
        mesh.renderOrder = 11;
        this.scene.add(mesh);
        this.circlingGulls.push({
          mesh,
          centerX: cx + (Math.sin(i * 2.1) * 28),
          centerZ: cz + (Math.cos(i * 1.7) * 28),
          radiusX: 12 + (i % 4) * 5.5,
          radiusZ: 9 + ((i + 1) % 3) * 5.0,
          height: 11 + (i % 4) * 2.6,
          angle: (i / 9) * Math.PI * 2,
          speed: (0.28 + (i % 3) * 0.08) * (i % 2 === 0 ? 1 : -1),
          flapPhase: i * 1.37,
          lastFrame: i % 3,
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
        const mesh = new THREE.Mesh(this.gullGeoms[3], this.gullMat);
        mesh.position.set(b.x, py, pz);
        mesh.rotation.x = TILT_RAD;
        mesh.scale.set(1.12, 1.12, 1);
        mesh.renderOrder = 9;
        this.scene.add(mesh);
        this.perchedGulls.push({
          mesh,
          perchX: b.x,
          perchY: py,
          perchZ: pz,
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
        const px = cx + Math.cos(a) * rx;
        const pz = cz + Math.sin(a) * rz;
        if (this.map.getTileElevation(px, pz) !== 0) return false;
      }
      return true;
    };

    const chosen: Array<{ cx: number; cz: number; rx: number; rz: number }> = [];
    // Scan candidate grid centers across bay/channel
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
    this.boatStrokeTimer = 0.001; // restarts 0 -> 0.58s crisp stroke sequence
    this.spawnOarSplashes(runtimeState.boat.x, runtimeState.boat.z, runtimeState.boat.yaw);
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

  private spawnOarSplashes(bx: number, bz: number, yaw: number): void {
    const perpX = Math.cos(yaw);
    const perpZ = -Math.sin(yaw);
    for (const side of [-1, 1]) {
      const ox = bx + perpX * side * 1.9;
      const oz = bz + perpZ * side * 1.9;
      for (let i = 0; i < 3; i++) {
        this.spawnParticle(
          ox + (Math.random() - 0.5) * 0.45,
          SEA_LEVEL_Y + 0.18,
          oz + (Math.random() - 0.5) * 0.45,
          perpX * side * (0.9 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.8,
          1.8 + Math.random() * 1.3,
          perpZ * side * (0.9 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.8,
          0.42 + Math.random() * 0.16,
          0.32 + Math.random() * 0.14,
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
    atmo: AtmosphereSample
  ): void {
    const store = useGameStore.getState();

    // 1. Hero class swap & animated directional sprite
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
      if (!isBoat) {
        const p = runtimeState.player;
        const speed = p.speed;
        const absX = Math.abs(p.vx);
        const absZ = Math.abs(p.vz);

        if (speed > 0.25) {
          // Gentle hysteresis avoids diagonal flickering
          const hyst = 1.18;
          if (this.heroDir === 'side') {
            if (absZ > absX * hyst) this.heroDir = p.vz >= 0 ? 'front' : 'back';
          } else {
            if (absX > absZ * hyst) this.heroDir = 'side';
            else if (absZ > 0.25) this.heroDir = p.vz >= 0 ? 'front' : 'back';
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

        let nextCol = manifest.idleCol;
        if (speed > 0.25) {
          const seq = manifest.walkSequence;
          this.heroWalkAcc += dt * Math.max(4.5, speed * 1.38);
          const stepIdx = Math.floor(this.heroWalkAcc) % seq.length;
          nextCol = seq[stepIdx];
          if (stepIdx !== this.heroLastStepIdx && (stepIdx === 0 || stepIdx === 2)) {
            this.spawnFootstepFx(p.x, p.y, p.z, atmo.rainIntensity);
          }
          this.heroLastStepIdx = stepIdx;
        } else {
          this.heroLastStepIdx = -1;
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
        const bob = Math.abs(Math.sin(elapsedSec * 9.5)) * 0.12 * moveRatio;
        const curElev = this.map.getTileElevation(p.x, p.z);
        const northElev = this.map.getTileElevation(p.x, p.z - 0.9);
        const cliffNudgeZ = northElev > curElev ? 0.36 : 0;
        const flipSign = this.heroDir === 'side' && this.heroFlipX ? -1 : 1;
        const breath = 1.0 + Math.sin(elapsedSec * 2.4) * (speed > 0.25 ? 0.01 : 0.022);
        this.heroMesh.position.set(p.x, p.y + bob, p.z + cliffNudgeZ);
        this.heroMesh.scale.set(this.heroBaseW * flipSign, this.heroBaseH * breath, 1);
        this.heroMesh.rotation.z =
          Math.sin(elapsedSec * 2.1) * 0.018 * (0.4 + atmo.windStrength * 0.9);
      }
    }

    // 2. Animated 4-orientation rowboat anchored at waterline keel (y=200/256)
    if (this.boatMesh && this.boatGeom) {
      const b = runtimeState.boat;
      const waveY = sampleSeaWaveY(b.x, b.z, elapsedSec, atmo.waveScale);
      const speed = Math.hypot(b.vx, b.vz);
      const dirX = speed > 0.35 ? b.vx : Math.sin(b.yaw);
      const dirZ = speed > 0.35 ? b.vz : Math.cos(b.yaw);
      const absX = Math.abs(dirX);
      const absZ = Math.abs(dirZ);

      if (speed > 0.25 || this.boatStrokeTimer > 0) {
        const hyst = 1.15;
        if (this.boatDir === 'side') {
          if (absZ > absX * hyst) this.boatDir = dirZ >= 0 ? 'bow' : 'stern';
        } else {
          if (absX > absZ * hyst) this.boatDir = 'side';
          else if (absZ > 0.2) this.boatDir = dirZ >= 0 ? 'bow' : 'stern';
        }
        if (this.boatDir === 'side') {
          if (dirX < -0.15) this.boatFlipX = true;
          else if (dirX > 0.15) this.boatFlipX = false;
        }
      }

      const bData = this.boatSheet;
      const bm = bData?.manifest ?? DEFAULT_BOAT_MANIFEST;
      let bRow = bm.sideRow;
      let bCol = 0;

      if (this.boatStrokeTimer > 0) {
        this.boatStrokeTimer += dt;
        const p = this.boatStrokeTimer / 0.58;
        if (p >= 1.0) {
          this.boatStrokeTimer = 0;
        } else if (this.boatDir === 'side') {
          bRow = bm.sideRow;
          bCol = Math.min(bm.sideFrames - 1, Math.floor(p * bm.sideFrames));
          if (bCol === 1 && elapsedSec - this.boatLastSplash > 0.35) {
            this.boatLastSplash = elapsedSec;
            this.spawnOarSplashes(b.x, b.z, b.yaw);
          }
        } else {
          bRow = this.boatDir === 'bow' ? bm.bowRow : bm.sternRow;
          const cols = this.boatDir === 'bow' ? bm.bowCols : bm.sternCols;
          bCol = p < 0.55 ? cols[1] : cols[0];
        }
      } else if (b.lastRowTimer > 0.1) {
        const p = 1.0 - Math.min(1, b.lastRowTimer / 0.7);
        if (this.boatDir === 'side') {
          bRow = bm.sideRow;
          bCol = Math.min(bm.sideFrames - 1, Math.floor(p * bm.sideFrames));
        } else {
          bRow = this.boatDir === 'bow' ? bm.bowRow : bm.sternRow;
          const cols = this.boatDir === 'bow' ? bm.bowCols : bm.sternCols;
          bCol = p < 0.5 ? cols[1] : cols[0];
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

      if (bData?.isSheet && (bRow !== this.boatAnimRow || bCol !== this.boatAnimCol)) {
        this.boatAnimRow = bRow;
        this.boatAnimCol = bCol;
        setQuadSheetUv(this.boatGeom, bCol, bRow, bm.cols, bm.rows, 0.002);
      } else {
        this.boatAnimRow = bRow;
        this.boatAnimCol = bCol;
      }

      // Local y=0 is keel line (`v=200/256`), so seat right at `SEA_LEVEL_Y + waveY + 0.03`
      this.boatMesh.position.set(b.x, SEA_LEVEL_Y + waveY + 0.03, b.z);
      const flipSign = this.boatDir === 'side' && this.boatFlipX ? -1 : 1;
      this.boatMesh.scale.set(this.boatBaseW * flipSign, this.boatBaseH, 1);
      this.boatMesh.rotation.z =
        Math.sin(elapsedSec * 2.1) * 0.048 * atmo.waveScale + b.roll * 0.28;
    }

    // 3. Living NPCs: craft animations, player facing, strolls, night retreat & synced pick targets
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

        // Pause stroll when talking range / player is close
        if (dPlayer < 4.5 && !isNightRetreat) {
          nb.pauseTimer = Math.max(nb.pauseTimer, 0.8);
        } else if (dist > 0.22 && nb.pauseTimer <= 0) {
          const step = Math.min(dist, dt * 1.15);
          const nx = nv.x + (dx / dist) * step;
          const nz = nv.z + (dz / dist) * step;
          if (this.map.isWalkableFoot(nx, nz, nv.x, nv.z)) {
            const ny = this.map.getSampledHeightM(nx, nz);
            nv.x = nx;
            nv.y = ny;
            nv.z = nz;
            nv.actor.mesh.position.set(nx, ny, nz);
            nv.badgeSprite.position.x = nx;
            nv.badgeSprite.position.z = nz;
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

      // Face player gently when close
      if (!isMoving && dPlayer < 10.0) {
        nv.actor.flipX = focusX < nv.x;
      }

      // Differentiated craft micro-animations per NPC
      let scaleYMod = 1.0 + Math.sin(elapsedSec * 2.1 + nv.actor.phase) * 0.025;
      let rotZ = 0;
      let bobY = isMoving ? Math.abs(Math.sin(elapsedSec * 6.4)) * 0.07 : 0;

      if (nv.npcId === 'erwan') {
        // Hammer strike rhythm + periodic orange forge sparks
        const strike = Math.sin(elapsedSec * 3.6 + nv.actor.phase);
        rotZ = strike > 0.72 ? -0.14 : 0.04;
        scaleYMod = 1.0 + (strike > 0.72 ? -0.045 : 0.02);
        nb.sparkTimer -= dt;
        if (nb.sparkTimer <= 0 && dPlayer < 52) {
          nb.sparkTimer = 0.75 + Math.random() * 0.9;
          const sx = this.anvilPos ? this.anvilPos.x : nv.x - 1.2;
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
        // Cauldron stir sway + subtle warm hearth steam
        rotZ = Math.sin(elapsedSec * 2.4 + nv.actor.phase) * 0.045;
        scaleYMod = 1.0 + Math.sin(elapsedSec * 3.0) * 0.028;
        nb.steamTimer -= dt;
        if (nb.steamTimer <= 0 && dPlayer < 45) {
          nb.steamTimer = 0.9 + Math.random() * 0.8;
          this.spawnParticle(
            nv.x - 0.9,
            nv.y + 1.05,
            nv.z + 0.15,
            (Math.random() - 0.5) * 0.3 - atmo.windStrength * 0.4,
            0.75 + Math.random() * 0.35,
            0.05,
            1.6,
            0.42,
            '#dce6ec',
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
      nv.badgeSprite.position.y = nv.y + 3.0 + Math.sin(elapsedSec * 2.8 + nv.actor.phase) * 0.12;
    }

    // 4. Wildlife: circling gulls scaled by seagullActivity
    const visibleGulls = Math.round(this.circlingGulls.length * atmo.seagullActivity);
    for (let i = 0; i < this.circlingGulls.length; i++) {
      const g = this.circlingGulls[i];
      if (i >= visibleGulls || !this.gullGeoms.length) {
        g.mesh.visible = false;
        continue;
      }
      g.mesh.visible = true;
      g.angle += dt * g.speed;
      const gx = g.centerX + Math.cos(g.angle) * g.radiusX;
      const gz = g.centerZ + Math.sin(g.angle) * g.radiusZ;
      const dx = -Math.sin(g.angle) * g.speed * g.radiusX;
      const bob = Math.sin(elapsedSec * 1.8 + g.flapPhase) * 0.65;
      g.mesh.position.set(gx, g.height + bob, gz);
      const frame = Math.floor(elapsedSec * 6.0 + g.flapPhase) % 3;
      if (frame !== g.lastFrame) {
        g.lastFrame = frame;
        g.mesh.geometry = this.gullGeoms[frame];
      }
      const s = Math.abs(g.mesh.scale.x);
      g.mesh.scale.x = dx < 0 ? -s : s;
    }

    // Startling perched gulls on pier bollards
    for (let i = 0; i < this.perchedGulls.length; i++) {
      const pg = this.perchedGulls[i];
      if (atmo.seagullActivity < 0.12 || !this.gullGeoms.length) {
        pg.mesh.visible = false;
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
          pg.vx = ((pg.x - focusX) * inv) * 5.2 + (Math.random() - 0.5) * 2.0;
          pg.vy = 5.4 + Math.random() * 1.8;
          pg.vz = ((pg.z - focusZ) * inv) * 4.5 - 2.0;
        }
      } else if (pg.state === 'flying_away') {
        pg.timer += dt;
        pg.x += pg.vx * dt;
        pg.y += pg.vy * dt;
        pg.z += pg.vz * dt;
        pg.vy = Math.max(0.4, pg.vy - dt * 1.4);
        const frame = Math.floor(elapsedSec * 9.5 + pg.flapPhase) % 3;
        if (frame !== pg.lastFrame) {
          pg.lastFrame = frame;
          pg.mesh.geometry = this.gullGeoms[frame];
        }
        pg.mesh.position.set(pg.x, pg.y, pg.z);
        pg.mesh.scale.x = pg.vx < 0 ? -1.2 : 1.2;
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
          pg.mesh.scale.x = dx < 0 ? -1.2 : 1.2;
          const frame = Math.floor(elapsedSec * 6.5 + pg.flapPhase) % 3;
          if (frame !== pg.lastFrame) {
            pg.lastFrame = frame;
            pg.mesh.geometry = this.gullGeoms[frame];
          }
        }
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
      const wy = sampleSeaWaveY(sx, sz, elapsedSec, atmo.waveScale);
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
        pt.mat.opacity = Math.sin(k * Math.PI) * 0.32;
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
