import * as THREE from 'three';
import { evaluateAtmosphere } from '../../config/atmosphere';
import type { PlateId } from '../../config/worldContract';
import { runtimeState, useGameStore } from '../../state/gameStore';
import { soundEngine } from '../audio/soundEngine';
import { assetCache } from '../world/assetCache';

// ============================================================================
// PENN-AR-BED V2 — 2.5D ANIMATED BD PLATE & COMBAT STAGE SCENE
// Lives inside the SAME single WebGL2 renderer as Hd2dWorldScene (0 ms toggle).
//   - Renders `scene.json` full-bleed plates (`base.webp` + `fx_mask.webp`)
//   - fx_mask channels: R=cyan rune pulse, G=amber hearth flicker,
//     B=Atlantic water/rain shimmer, A=wind sway UV distortion
//   - Weather overlays (`rain_glass`, `storm_sea`, `coastal_mist`, `veil_surge`, `dolmen_mist`)
//   - Mouse parallax (±1.5%), dynamic combat zoom (1.0 -> 1.18x) & tilt (±3°)
//   - Interactive hotspots with hover glow & clean click dispatch
//   - 2.5D BD combat cutouts (hero + 1..3 enemies from `manifest.json`),
//     animated hand-inked slash smear quads, and parry shield flash
// ============================================================================

export interface SceneLightDef {
  x: number;
  y: number;
  color: string;
  radius: number;
  flicker: number;
}

export interface SceneHotspotDef {
  id: string;
  label: string;
  poly: Array<[number, number]>;
  action: string;
}

export interface SceneJsonDef {
  id: PlateId;
  kind: 'interior' | 'vista' | 'ritual' | 'combat';
  palette: string[];
  weather: 'rain_glass' | 'storm_sea' | 'coastal_mist' | 'veil_surge' | 'dolmen_mist' | string;
  base: string;
  fxMask: string;
  lights?: SceneLightDef[];
  hotspots?: SceneHotspotDef[];
  combatSlots?: {
    hero: [number, number];
    enemies: Array<[number, number]>;
  };
}

export interface CharacterManifestJson {
  id: string;
  uvOrigin: 'top-left';
  facing: 'left' | 'right';
  tokenSizeM: [number, number];
  combatSizeM: [number, number];
  poses: Record<string, { uv: [number, number, number, number] }>;
}

export interface ActiveHotspotHover {
  id: string;
  label: string;
  action: string;
  normX: number;
  normY: number;
}

const PLATE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    // Custom plane maps top-left to (0, 0) and bottom-right to (1, 1)
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PLATE_FRAGMENT = /* glsl */ `
  uniform sampler2D tBase;
  uniform sampler2D tFxMask;
  uniform float uTime;
  uniform float uVeil;
  uniform float uWeatherKind; // 0=rain_glass, 1=storm_sea, 2=coastal_mist, 3=veil_surge, 4=dolmen_mist
  uniform vec3 uDayTint;
  uniform float uRainIntensity;
  uniform vec2 uHoverCenter;
  uniform float uHoverActive;
  uniform vec3 uLightCol0;
  uniform vec3 uLightPos0; // x, y, radius
  uniform vec3 uLightCol1;
  uniform vec3 uLightPos1;
  uniform vec3 uLightCol2;
  uniform vec3 uLightPos2;
  uniform vec3 uLightCol3;
  uniform vec3 uLightPos3;

  varying vec2 vUv;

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

  float lightGlow(vec2 uv, vec3 lp, float flick) {
    if (lp.z <= 0.001) return 0.0;
    float d = length((uv - lp.xy) * vec2(1.777, 1.0));
    float falloff = 1.0 - smoothstep(0.0, lp.z * 1.45, d);
    return falloff * falloff * flick;
  }

  void main() {
    vec4 mask = texture2D(tFxMask, clamp(vUv, vec2(0.002), vec2(0.998)));
    float swayMask = mask.a; // Alpha carries painted wind sway mask (0 = static walls)
    vec2 swayUv = vUv;
    swayUv.x += sin(uTime * 1.9 + vUv.y * 10.0) * 0.003 * max(0.0, mask.b * 0.35 + swayMask * 0.65);
    swayUv = clamp(swayUv, vec2(0.002), vec2(0.998));

    // Apply atmospheric day/night tint to painted base before self-lit runes & hearths
    vec3 baseCol = texture2D(tBase, swayUv).rgb * uDayTint;

    // Animated fx_mask channels: R=cyan runes, G=amber hearth/lantern, B=water/rain shimmer
    float runePulse = 0.65 + 0.35 * sin(uTime * 2.6 + vUv.x * 5.0 + vUv.y * 3.0);
    float hearthFlick = 0.78 + 0.14 * sin(uTime * 7.8) + 0.08 * cos(uTime * 13.4);
    float waterShimmer = sin(vUv.x * 46.0 + uTime * 3.1 + vnoise(vUv * 12.0) * 4.0) * 0.5 + 0.5;

    baseCol += vec3(0.24, 0.94, 0.90) * mask.r * runePulse * (1.35 + uVeil * 0.45);
    baseCol += vec3(1.05, 0.58, 0.18) * mask.g * hearthFlick * 0.52;
    baseCol += vec3(0.20, 0.44, 0.52) * mask.b * waterShimmer * 0.24 * max(0.55, uDayTint.b);

    // Local scene.json light pools
    float f0 = 0.84 + 0.16 * sin(uTime * 6.2);
    float f1 = 0.86 + 0.14 * cos(uTime * 5.1 + 1.3);
    float f2 = 0.82 + 0.18 * sin(uTime * 7.3 + 2.6);
    float f3 = 0.85 + 0.15 * cos(uTime * 4.7 + 0.8);
    baseCol += uLightCol0 * lightGlow(vUv, uLightPos0, f0) * 0.14;
    baseCol += uLightCol1 * lightGlow(vUv, uLightPos1, f1) * 0.14;
    baseCol += uLightCol2 * lightGlow(vUv, uLightPos2, f2) * 0.12;
    baseCol += uLightCol3 * lightGlow(vUv, uLightPos3, f3) * 0.12;

    float rainGain = clamp(uRainIntensity, 0.0, 1.0);

    // Weather overlays matching scene.json weather field, modulated by live weather
    if (uWeatherKind < 0.5) {
      // rain_glass: streaking rain droplets on windowpanes modulated by rain intensity
      vec2 rUv = vUv * vec2(32.0, 6.0);
      rUv.y -= uTime * (1.1 + rainGain * 0.85);
      float streak = smoothstep(0.92, 0.99, vnoise(rUv)) * (1.0 - mask.g * 0.7);
      baseCol += vec3(0.32, 0.46, 0.54) * streak * (0.04 + rainGain * 0.22);
    } else if (uWeatherKind < 1.5) {
      // storm_sea: driving slanted squall streaks & sea mist
      vec2 sUv = vec2(vUv.x * 28.0 + vUv.y * 8.0 + uTime * 4.5, vUv.y * 10.0 - uTime * 3.8);
      float squall = smoothstep(0.93, 0.995, vnoise(sUv));
      float spray = vnoise(vUv * vec2(4.0, 2.5) + vec2(uTime * 0.18, 0.0)) * smoothstep(0.55, 1.0, vUv.y);
      baseCol += vec3(0.45, 0.62, 0.68) * (squall * (0.02 + rainGain * 0.30) + spray * 0.10);
    } else {
      // coastal_mist / veil_surge / dolmen_mist
      float mist = vnoise(vUv * vec2(3.6, 2.2) + vec2(uTime * 0.12, -uTime * 0.04));
      float lowerBand = smoothstep(0.42, 0.98, vUv.y);
      vec3 mistCol = uWeatherKind > 2.5 && uWeatherKind < 3.5
        ? vec3(0.18, 0.56, 0.58)
        : vec3(0.36, 0.46, 0.50);
      baseCol = mix(baseCol, mistCol * max(vec3(0.55), uDayTint), mist * lowerBand * (0.14 + uVeil * 0.16));
      if (rainGain > 0.08) {
        vec2 rUv = vec2(vUv.x * 30.0 + vUv.y * 5.0 + uTime * 2.2, vUv.y * 9.0 - uTime * 3.2);
        float drop = smoothstep(0.945, 0.995, vnoise(rUv));
        baseCol += vec3(0.42, 0.56, 0.64) * drop * rainGain * 0.14;
      }
    }

    // Subtle hotspot hover illumination
    if (uHoverActive > 0.01) {
      float hd = length((vUv - uHoverCenter) * vec2(1.777, 1.0));
      float hGlow = (1.0 - smoothstep(0.02, 0.14, hd)) * uHoverActive;
      baseCol += vec3(0.95, 0.72, 0.28) * hGlow * 0.26;
    }

    // Subtle Veil slate tint
    baseCol = mix(baseCol, baseCol * vec3(0.76, 0.92, 0.98), uVeil * 0.28);

    gl_FragColor = vec4(baseCol, 1.0);
  }
`;

function pointInPolygon(x: number, y: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-6) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function makeShadowBlobTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 32, 6, 64, 32, 58);
    g.addColorStop(0, 'rgba(6, 10, 14, 0.68)');
    g.addColorStop(0.65, 'rgba(6, 10, 14, 0.25)');
    g.addColorStop(1, 'rgba(6, 10, 14, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeSlashGeometry(): THREE.BufferGeometry {
  // Hand-inked angular crescent arc (zero SphereGeometry!)
  const shape = new THREE.Shape();
  shape.moveTo(-1.1, -0.75);
  shape.quadraticCurveTo(0.2, 0.25, 1.25, 0.85);
  shape.quadraticCurveTo(0.15, -0.05, -0.72, -0.95);
  shape.closePath();
  return new THREE.ShapeGeometry(shape, 8);
}

interface CombatCutoutUnit {
  id: string;
  mesh: THREE.Mesh;
  shadow: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  geom: THREE.PlaneGeometry;
  manifest: CharacterManifestJson;
  currentPose: string;
  baseX: number;
  baseY: number;
  baseW: number;
  baseH: number;
  baseScaleSign: number;
}

const PLATE_PLANE_W = 16.0;
const PLATE_PLANE_H = 9.0;

export class Plate25dScene {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private plateMesh: THREE.Mesh;
  private plateMat: THREE.ShaderMaterial;
  private currentDef: SceneJsonDef | null = null;
  private currentPlateId: PlateId | null = null;
  private aspect = 16 / 9;

  private hotspotGroup: THREE.Group;
  private hoveredHotspot: ActiveHotspotHover | null = null;
  private hoverGlowStrength = 0;

  private combatGroup: THREE.Group;
  private heroUnit: CombatCutoutUnit | null = null;
  private enemyUnits: CombatCutoutUnit[] = [];
  private loadedEnemyKey = '';
  private loadedHeroClass = '';

  private shadowBlobTex: THREE.CanvasTexture;
  private slashMesh: THREE.Mesh;
  private slashMat: THREE.MeshBasicMaterial;
  private parryRing: THREE.Mesh;
  private parryRingMat: THREE.MeshBasicMaterial;

  private pointerNormX = 0.5;
  private pointerNormY = 0.5;
  private parallaxX = 0;
  private parallaxY = 0;
  private loadSeq = 0;

  private disposables: Array<{ dispose: () => void }> = [];

  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0d1418');
    this.camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.5, 40);
    this.camera.position.set(0, 0, 15.6);

    // Top-left UV plane: (-W/2,+H/2) -> (0,0), (+W/2,-H/2) -> (1,1)
    const plateGeom = new THREE.PlaneGeometry(PLATE_PLANE_W, PLATE_PLANE_H);
    const uvAttr = plateGeom.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setY(i, 1.0 - uvAttr.getY(i));
    }
    uvAttr.needsUpdate = true;

    const blankTex = new THREE.DataTexture(new Uint8Array([16, 24, 30, 255]), 1, 1);
    blankTex.needsUpdate = true;
    const blankMask = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    blankMask.needsUpdate = true;
    this.disposables.push(blankTex, blankMask, plateGeom);

    this.plateMat = new THREE.ShaderMaterial({
      uniforms: {
        tBase: { value: blankTex },
        tFxMask: { value: blankMask },
        uTime: { value: 0 },
        uVeil: { value: 0 },
        uWeatherKind: { value: 0 },
        uDayTint: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
        uRainIntensity: { value: 0.48 },
        uHoverCenter: { value: new THREE.Vector2(0.5, 0.5) },
        uHoverActive: { value: 0 },
        uLightCol0: { value: new THREE.Color('#000000') },
        uLightPos0: { value: new THREE.Vector3(0, 0, 0) },
        uLightCol1: { value: new THREE.Color('#000000') },
        uLightPos1: { value: new THREE.Vector3(0, 0, 0) },
        uLightCol2: { value: new THREE.Color('#000000') },
        uLightPos2: { value: new THREE.Vector3(0, 0, 0) },
        uLightCol3: { value: new THREE.Color('#000000') },
        uLightPos3: { value: new THREE.Vector3(0, 0, 0) },
      },
      vertexShader: PLATE_VERTEX,
      fragmentShader: PLATE_FRAGMENT,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    });
    this.disposables.push(this.plateMat);

    this.plateMesh = new THREE.Mesh(plateGeom, this.plateMat);
    this.plateMesh.renderOrder = 0;
    this.scene.add(this.plateMesh);

    this.hotspotGroup = new THREE.Group();
    this.scene.add(this.hotspotGroup);

    this.combatGroup = new THREE.Group();
    this.scene.add(this.combatGroup);

    this.shadowBlobTex = makeShadowBlobTexture();
    this.disposables.push(this.shadowBlobTex);

    // Hand-inked slash smear VFX
    const slashGeom = makeSlashGeometry();
    this.slashMat = new THREE.MeshBasicMaterial({
      color: '#5bf2eb',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.slashMesh = new THREE.Mesh(slashGeom, this.slashMat);
    this.slashMesh.visible = false;
    this.slashMesh.renderOrder = 10;
    this.combatGroup.add(this.slashMesh);
    this.disposables.push(slashGeom, this.slashMat);

    // Angular 6-sided parry shield flash
    const parryGeom = new THREE.RingGeometry(0.95, 1.38, 6);
    this.parryRingMat = new THREE.MeshBasicMaterial({
      color: '#f4c462',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.parryRing = new THREE.Mesh(parryGeom, this.parryRingMat);
    this.parryRing.visible = false;
    this.parryRing.renderOrder = 11;
    this.combatGroup.add(this.parryRing);
    this.disposables.push(parryGeom, this.parryRingMat);
  }

  public setAspect(aspect: number): void {
    this.aspect = Math.max(0.5, aspect);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    this.updateCoverFit();
  }

  private updateCoverFit(): void {
    const halfH = Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.position.z;
    const viewH = halfH * 2;
    const viewW = viewH * this.aspect;
    const scaleX = viewW / PLATE_PLANE_W;
    const scaleY = viewH / PLATE_PLANE_H;
    // Slight overscan (1.06) so ±1.5% parallax and ±3° tilt never reveal black edges
    const coverScale = Math.max(scaleX, scaleY) * 1.06;
    this.plateMesh.scale.set(coverScale, coverScale, 1);
    this.combatGroup.scale.set(coverScale, coverScale, 1);
    this.hotspotGroup.scale.set(coverScale, coverScale, 1);
  }

  public async loadPlate(plateId: PlateId): Promise<void> {
    if (this.currentPlateId === plateId && this.currentDef) return;
    const seq = ++this.loadSeq;
    this.currentPlateId = plateId;
    this.hoveredHotspot = null;

    const def = await assetCache.loadJson<SceneJsonDef>(`scenes/${plateId}/scene.json`);
    const [baseTex, fxTex] = await Promise.all([
      assetCache.loadTexture(`scenes/${plateId}/${def.base}`, {
        colorKind: 'srgb',
        generateMipmaps: false,
      }),
      assetCache.loadTexture(`scenes/${plateId}/${def.fxMask}`, {
        colorKind: 'linear',
        generateMipmaps: false,
      }),
    ]);

    if (seq !== this.loadSeq) return;
    this.currentDef = def;
    this.plateMat.uniforms.tBase.value = baseTex;
    this.plateMat.uniforms.tFxMask.value = fxTex;

    const weatherMap: Record<string, number> = {
      rain_glass: 0,
      storm_sea: 1,
      coastal_mist: 2,
      veil_surge: 3,
      dolmen_mist: 4,
    };
    this.plateMat.uniforms.uWeatherKind.value = weatherMap[def.weather] ?? 2;

    const lights = def.lights ?? [];
    for (let i = 0; i < 4; i++) {
      const l = lights[i];
      const colU = this.plateMat.uniforms[`uLightCol${i}`].value as THREE.Color;
      const posU = this.plateMat.uniforms[`uLightPos${i}`].value as THREE.Vector3;
      if (l) {
        colU.set(l.color);
        posU.set(l.x, l.y, l.radius);
      } else {
        colU.set('#000000');
        posU.set(0, 0, 0);
      }
    }

    this.rebuildHotspotOutlines(def);
    this.updateCoverFit();

    if (def.kind === 'combat') {
      await this.syncCombatActors(true);
    } else {
      this.clearCombatActors();
    }
  }

  private rebuildHotspotOutlines(def: SceneJsonDef): void {
    while (this.hotspotGroup.children.length > 0) {
      const ch = this.hotspotGroup.children.pop()!;
      if (ch instanceof THREE.Line) {
        ch.geometry.dispose();
        (ch.material as THREE.Material).dispose();
      }
    }
    if (!def.hotspots) return;

    for (const h of def.hotspots) {
      if (h.poly.length < 3) continue;
      const pts: THREE.Vector3[] = [];
      for (const [nx, ny] of h.poly) {
        pts.push(new THREE.Vector3((nx - 0.5) * PLATE_PLANE_W, (0.5 - ny) * PLATE_PLANE_H, 0.12));
      }
      pts.push(pts[0].clone());
      const geom = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({
        color: '#f4c462',
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const line = new THREE.Line(geom, mat);
      line.userData.hotspotId = h.id;
      line.renderOrder = 5;
      this.hotspotGroup.add(line);
    }
  }

  private clearCombatActors(): void {
    if (this.heroUnit) {
      this.combatGroup.remove(this.heroUnit.mesh);
      this.combatGroup.remove(this.heroUnit.shadow);
      this.heroUnit.geom.dispose();
      this.heroUnit.material.dispose();
      this.heroUnit.shadow.geometry.dispose();
      (this.heroUnit.shadow.material as THREE.Material).dispose();
      this.heroUnit = null;
    }
    for (const e of this.enemyUnits) {
      this.combatGroup.remove(e.mesh);
      this.combatGroup.remove(e.shadow);
      e.geom.dispose();
      e.material.dispose();
      e.shadow.geometry.dispose();
      (e.shadow.material as THREE.Material).dispose();
    }
    this.enemyUnits = [];
    this.loadedEnemyKey = '';
    this.loadedHeroClass = '';
    this.parryRing.visible = false;
    this.slashMesh.visible = false;
  }

  private applyPoseUv(unit: CombatCutoutUnit, poseName: string): void {
    const resolved = unit.manifest.poses[poseName] ? poseName : 'idle';
    if (unit.currentPose === resolved) return;
    unit.currentPose = resolved;
    const rect = unit.manifest.poses[resolved]?.uv ?? [0, 0, 1, 1];
    const [u, v, w, h] = rect;
    // flipY = false contract: PlaneGeometry top vertices (0,1) -> v, bottom (2,3) -> v + h
    const uvAttr = unit.geom.attributes.uv as THREE.BufferAttribute;
    uvAttr.setXY(0, u, v);
    uvAttr.setXY(1, u + w, v);
    uvAttr.setXY(2, u, v + h);
    uvAttr.setXY(3, u + w, v + h);
    uvAttr.needsUpdate = true;
  }

  private createCutoutUnit(
    id: string,
    tex: THREE.Texture,
    manifest: CharacterManifestJson,
    slotNorm: [number, number],
    renderOrder: number,
    isHero: boolean
  ): CombatCutoutUnit {
    const geom = new THREE.PlaneGeometry(1, 1);
    geom.translate(0, 0.5, 0);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      alphaTest: 0.5,
      depthWrite: true,
      transparent: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geom, mat);
    const [w, h] = manifest.combatSizeM;
    const worldX = (slotNorm[0] - 0.5) * PLATE_PLANE_W;
    const worldY = (0.5 - slotNorm[1]) * PLATE_PLANE_H;
    // Flip if facing isn't pointing toward center
    const sign = isHero
      ? manifest.facing === 'right' ? 1 : -1
      : manifest.facing === 'left' ? 1 : -1;

    mesh.scale.set(w * sign, h, 1);
    mesh.position.set(worldX, worldY, isHero ? 0.65 : 0.45);
    mesh.renderOrder = renderOrder;
    this.combatGroup.add(mesh);

    const sGeom = new THREE.PlaneGeometry(w * 0.9, w * 0.34);
    const sMat = new THREE.MeshBasicMaterial({
      map: this.shadowBlobTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(sGeom, sMat);
    shadow.position.set(worldX, worldY + 0.08, 0.25);
    shadow.renderOrder = 3;
    this.combatGroup.add(shadow);

    const unit: CombatCutoutUnit = {
      id,
      mesh,
      shadow,
      material: mat,
      geom,
      manifest,
      currentPose: '',
      baseX: worldX,
      baseY: worldY,
      baseW: w,
      baseH: h,
      baseScaleSign: sign,
    };
    this.applyPoseUv(unit, 'idle');
    return unit;
  }

  private async syncCombatActors(force = false): Promise<void> {
    if (!this.currentDef || this.currentDef.kind !== 'combat' || !this.currentDef.combatSlots) return;
    const store = useGameStore.getState();
    const heroClass = store.classId;
    const enemies = store.battle.enemies;
    const enemyKey = enemies.map((e) => e.archetypeId ?? 'garde_cairn').join('|');

    if (!force && heroClass === this.loadedHeroClass && enemyKey === this.loadedEnemyKey) {
      return;
    }
    this.clearCombatActors();
    this.loadedHeroClass = heroClass;
    this.loadedEnemyKey = enemyKey;

    const slots = this.currentDef.combatSlots;
    const [heroManifest, heroTex] = await Promise.all([
      assetCache.loadJson<CharacterManifestJson>(`characters/${heroClass}/manifest.json`),
      assetCache.loadTexture(`characters/${heroClass}/combat_sheet.webp`, { colorKind: 'srgb' }),
    ]);

    if (this.currentDef?.kind !== 'combat' || heroClass !== this.loadedHeroClass) return;
    this.heroUnit = this.createCutoutUnit(heroClass, heroTex, heroManifest, slots.hero, 7, true);

    const loaded = await Promise.all(
      enemies.slice(0, 3).map(async (e, idx) => {
        const arch = e.archetypeId ?? 'garde_cairn';
        const [manifest, tex] = await Promise.all([
          assetCache.loadJson<CharacterManifestJson>(`characters/${arch}/manifest.json`),
          assetCache.loadTexture(`characters/${arch}/combat_sheet.webp`, { colorKind: 'srgb' }),
        ]);
        return { arch, manifest, tex, idx, id: e.id };
      })
    );
    if (this.currentDef?.kind !== 'combat' || enemyKey !== this.loadedEnemyKey) return;

    for (const item of loaded) {
      const slot = slots.enemies[item.idx] ?? slots.enemies[0];
      const u = this.createCutoutUnit(item.id, item.tex, item.manifest, slot, 6 - item.idx * 0.1, false);
      this.enemyUnits.push(u);
    }
  }

  private screenNdcToPlateUv(ndcX: number, ndcY: number): { u: number; v: number } {
    const coverScale = this.plateMesh.scale.x || 1;
    const halfH = Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.position.z;
    const halfW = halfH * this.aspect;
    const worldX = ndcX * halfW - this.plateMesh.position.x;
    const worldY = ndcY * halfH - this.plateMesh.position.y;
    return {
      u: worldX / (PLATE_PLANE_W * coverScale) + 0.5,
      v: 0.5 - worldY / (PLATE_PLANE_H * coverScale),
    };
  }

  public handlePointerMove(ndcX: number, ndcY: number): ActiveHotspotHover | null {
    this.pointerNormX = (ndcX + 1) * 0.5;
    this.pointerNormY = (1 - ndcY) * 0.5;

    if (!this.currentDef || this.currentDef.kind === 'combat' || !this.currentDef.hotspots) {
      this.hoveredHotspot = null;
      return null;
    }

    const { u, v } = this.screenNdcToPlateUv(ndcX, ndcY);
    for (const h of this.currentDef.hotspots) {
      if (pointInPolygon(u, v, h.poly)) {
        let cx = 0;
        let cy = 0;
        for (const [px, py] of h.poly) {
          cx += px;
          cy += py;
        }
        cx /= h.poly.length;
        cy /= h.poly.length;
        this.hoveredHotspot = { id: h.id, label: h.label, action: h.action, normX: cx, normY: cy };
        return this.hoveredHotspot;
      }
    }
    this.hoveredHotspot = null;
    return null;
  }

  public handlePointerClick(ndcX: number, ndcY: number): boolean {
    const hover = this.handlePointerMove(ndcX, ndcY);
    if (!hover) return false;
    soundEngine.init();
    soundEngine.playUiClick();

    const store = useGameStore.getState();
    const act = hover.action;
    if (act.startsWith('npc:')) {
      const npcId = act.slice(4) as Parameters<typeof store.openNpcDialogue>[0];
      store.openNpcDialogue(npcId);
      return true;
    }
    if (act === 'service:contracts') {
      store.toggleBountyBoard(true);
      return true;
    }
    if (act === 'service:forge') {
      store.openSanctuaryCraft('tavern');
      return true;
    }
    if (act === 'service:chart') {
      store.toggleWorldMap(true);
      return true;
    }
    if (act.startsWith('exit:')) {
      soundEngine.playPageTurn();
      store.exitScenePlate();
      return true;
    }
    return false;
  }

  public getHoveredHotspot(): ActiveHotspotHover | null {
    return this.hoveredHotspot;
  }

  public update(dt: number, elapsedSec: number): void {
    const store = useGameStore.getState();
    const isBattle = store.mode === 'BATTLE_25D';

    this.plateMat.uniforms.uTime.value = elapsedSec;
    this.plateMat.uniforms.uVeil.value = Math.max(0, Math.min(1, store.veilPressure / 100));

    // Sync subtle atmospheric tint & rain intensity on 2.5D vistas/interiors/combat plates
    const atm = runtimeState.atmosphere;
    const wOverride = atm.weatherOverride !== 'auto' ? atm.weatherOverride : null;
    const sample = evaluateAtmosphere({
      timeHours: atm.worldTimeHours,
      weatherFrom: wOverride ?? atm.weatherId,
      weatherTo: wOverride ?? atm.targetWeatherId,
      weatherBlend: wOverride ? 1 : atm.weatherBlend,
      veilPressure: store.veilPressure,
      zoneId: store.zoneId,
      lightningFlash: atm.lightningFlash,
    });
    // Interiors (e.g. yann_tavern) stay warm and cozy even at night
    const tintStrength = this.currentDef?.kind === 'interior' ? 0.22 : 0.72;
    const dayTintU = this.plateMat.uniforms.uDayTint.value as THREE.Vector3;
    dayTintU.set(
      1.0 + (sample.plateTintRgb[0] - 1.0) * tintStrength,
      1.0 + (sample.plateTintRgb[1] - 1.0) * tintStrength,
      1.0 + (sample.plateTintRgb[2] - 1.0) * tintStrength
    );
    this.plateMat.uniforms.uRainIntensity.value = sample.rainIntensity;

    this.combatGroup.visible = isBattle;

    // Subtle mouse parallax (±1.5% drift) + combat zoom pulse
    const targetPx = (0.5 - this.pointerNormX) * 0.42;
    const targetPy = (this.pointerNormY - 0.5) * 0.24;
    this.parallaxX += (targetPx - this.parallaxX) * Math.min(1, dt * 4.5);
    this.parallaxY += (targetPy - this.parallaxY) * Math.min(1, dt * 4.5);

    let zoomMult = 1.0;
    let tiltRad = 0;
    if (isBattle) {
      if (runtimeState.battle.zoomPulse > 0) {
        runtimeState.battle.zoomPulse = Math.max(0, runtimeState.battle.zoomPulse - dt * 2.4);
      }
      const zp = Math.max(0, Math.min(1, runtimeState.battle.zoomPulse));
      zoomMult = 1.0 + zp * 0.16;
      tiltRad = (Math.sin(elapsedSec * 22.0) * 0.048) * zp;
      if (this.currentDef?.kind === 'combat') {
        void this.syncCombatActors(false);
      }
    } else if (this.currentDef?.kind === 'ritual') {
      zoomMult = 1.03 + Math.sin(elapsedSec * 0.9) * 0.015;
    }

    const coverScale = (this.plateMesh.scale.x || 1);
    void coverScale;
    this.camera.position.set(this.parallaxX * 0.45, this.parallaxY * 0.35, 15.6 / zoomMult);
    this.camera.rotation.set(0, 0, tiltRad);
    this.camera.lookAt(this.parallaxX * 0.12, this.parallaxY * 0.08, 0);

    // Hotspot glow lines
    if (this.hoveredHotspot) {
      this.hoverGlowStrength += (1.0 - this.hoverGlowStrength) * Math.min(1, dt * 10);
      this.plateMat.uniforms.uHoverCenter.value.set(
        this.hoveredHotspot.normX,
        this.hoveredHotspot.normY
      );
    } else {
      this.hoverGlowStrength += (0.0 - this.hoverGlowStrength) * Math.min(1, dt * 8);
    }
    this.plateMat.uniforms.uHoverActive.value = this.hoverGlowStrength;

    for (let i = 0; i < this.hotspotGroup.children.length; i++) {
      const ch = this.hotspotGroup.children[i];
      if (ch instanceof THREE.Line) {
        const isHov = ch.userData.hotspotId === this.hoveredHotspot?.id;
        const m = ch.material as THREE.LineBasicMaterial;
        const targetOp = isHov ? 0.72 + Math.sin(elapsedSec * 6.0) * 0.14 : 0.0;
        m.opacity += (targetOp - m.opacity) * Math.min(1, dt * 10);
      }
    }

    // Combat cutout animations
    if (isBattle) {
      this.updateCombatCutouts(dt, elapsedSec);
    }
  }

  private updateCombatCutouts(dt: number, elapsedSec: number): void {
    const store = useGameStore.getState();
    const b = runtimeState.battle;
    const cin = b.cinematic;

    if (this.heroUnit) {
      const pose = b.heroPose || 'idle';
      this.applyPoseUv(this.heroUnit, pose);
      const lungeX = (cin.heroOffsetFwd * 1.15) + (pose === 'strike' ? 1.85 : pose === 'dodge' ? -0.95 : pose === 'hurt' ? -0.55 : 0);
      const breathe = 1.0 + Math.sin(elapsedSec * 2.5) * 0.018;
      this.heroUnit.mesh.position.set(
        this.heroUnit.baseX + lungeX,
        this.heroUnit.baseY + cin.heroJumpY * 0.6,
        0.68
      );
      this.heroUnit.mesh.scale.set(
        this.heroUnit.baseW * this.heroUnit.baseScaleSign,
        this.heroUnit.baseH * breathe,
        1
      );
      this.heroUnit.shadow.position.x = this.heroUnit.baseX + lungeX;

      if (pose === 'hurt') {
        this.heroUnit.material.color.set('#ff8f7c');
      } else if (pose === 'parry') {
        this.heroUnit.material.color.set('#fff0b5');
        this.parryRing.visible = true;
        this.parryRing.position.set(this.heroUnit.baseX + 1.05, this.heroUnit.baseY + 1.65, 0.9);
        this.parryRing.rotation.z = elapsedSec * 3.8;
        this.parryRingMat.opacity = 0.85;
      } else {
        this.heroUnit.material.color.set('#ffffff');
        this.parryRing.visible = false;
      }
    }

    for (let i = 0; i < this.enemyUnits.length; i++) {
      const eu = this.enemyUnits[i];
      const st = store.battle.enemies[i];
      const pose = st && !st.alive ? 'death' : (b.enemyPoses[i] || 'idle');
      this.applyPoseUv(eu, pose);

      const isActiveEnemy = i === b.activeEnemyIndex;
      const lungeX =
        (isActiveEnemy ? -cin.enemyLungeFwd * 1.15 : 0) +
        (pose === 'strike' ? -1.4 : pose === 'hurt' ? 0.55 : pose === 'stagger' ? 0.28 : 0);
      const breathe = 1.0 + Math.sin(elapsedSec * 2.1 + i * 1.4) * 0.02;
      eu.mesh.position.set(eu.baseX + lungeX, eu.baseY, 0.52 - i * 0.06);
      eu.mesh.scale.set(
        eu.baseW * eu.baseScaleSign,
        eu.baseH * (st && !st.alive ? 0.55 : breathe),
        1
      );
      eu.shadow.position.x = eu.baseX + lungeX;
      eu.mesh.visible = Boolean(st && (st.alive || pose === 'death'));
      eu.shadow.visible = eu.mesh.visible;

      if (pose === 'hurt' || (st && st.hitFlash > 0)) {
        eu.material.color.set('#ffe2c2');
      } else if (pose === 'stagger' || st?.broken) {
        eu.material.color.set('#84ece6');
      } else if (pose === 'windup') {
        eu.material.color.set('#ffb894');
      } else {
        eu.material.color.set('#ffffff');
      }
    }

    // Hand-inked slash smear VFX
    if (b.slashVfx.active && b.slashVfx.timer > 0) {
      b.slashVfx.timer = Math.max(0, b.slashVfx.timer - dt);
      const target = this.enemyUnits[b.slashVfx.targetIndex] ?? this.enemyUnits[0];
      if (target) {
        const life = Math.min(1, b.slashVfx.timer / 0.22);
        this.slashMesh.visible = true;
        this.slashMesh.position.set(
          target.baseX - 0.15,
          target.baseY + target.baseH * 0.54,
          0.95
        );
        this.slashMesh.rotation.z = -0.35 + (1 - life) * 1.2;
        this.slashMesh.scale.setScalar(1.35 + (1 - life) * 0.8);
        this.slashMat.color.set(b.slashVfx.color || '#5bf2eb');
        this.slashMat.opacity = life * 0.94;
      }
      if (b.slashVfx.timer <= 0) b.slashVfx.active = false;
    } else {
      this.slashMesh.visible = false;
    }
  }

  public dispose(): void {
    this.clearCombatActors();
    for (let i = 0; i < this.disposables.length; i++) {
      this.disposables[i].dispose();
    }
    this.disposables = [];
    while (this.hotspotGroup.children.length > 0) {
      const ch = this.hotspotGroup.children.pop()!;
      if (ch instanceof THREE.Line) {
        ch.geometry.dispose();
        (ch.material as THREE.Material).dispose();
      }
    }
  }
}
