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
    // Interior rain_glass plates carry no cyan runes or ocean water; suppress stray R/B leakage
    if (uWeatherKind < 0.5) {
      mask.r = 0.0;
      mask.b = 0.0;
    }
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

function makeParryAuraTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;

    // Soft radial luminous glow (muted gold center fading smoothly to spectral cyan halo)
    const core = ctx.createRadialGradient(cx, cy, 12, cx, cy, 122);
    core.addColorStop(0.0, 'rgba(244, 196, 98, 0.22)');
    core.addColorStop(0.45, 'rgba(244, 196, 98, 0.12)');
    core.addColorStop(0.68, 'rgba(104, 232, 224, 0.22)');
    core.addColorStop(0.84, 'rgba(244, 196, 98, 0.08)');
    core.addColorStop(1.0, 'rgba(104, 232, 224, 0.0)');
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric hand-inked Celtic dashed arcs (no hard polygon edges)
    const drawBrokenArc = (
      baseR: number,
      segments: number,
      lineW: number,
      color: string,
      phase: number
    ) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = color;
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2 + phase;
        const arcLen = (Math.PI * 2 / segments) * (0.48 + 0.18 * Math.sin(i * 2.3 + phase));
        const r = baseR + Math.sin(i * 3.1 + phase) * 2.2;
        ctx.lineWidth = lineW * (0.78 + 0.36 * Math.cos(i * 1.9));
        ctx.beginPath();
        ctx.arc(cx, cy, r, a0, a0 + arcLen);
        ctx.stroke();
      }
      ctx.restore();
    };

    drawBrokenArc(82, 9, 5.5, 'rgba(244, 196, 98, 0.72)', 0.15);
    drawBrokenArc(92, 7, 3.2, 'rgba(108, 238, 230, 0.62)', 0.62);
    drawBrokenArc(64, 6, 2.4, 'rgba(248, 218, 138, 0.45)', -0.3);

    // Hand-inked glyph dots & short ogham ticks orbiting softly
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + 0.08 * Math.sin(i * 4.7);
      const rr = (i % 3 === 0 ? 101 : 74) + Math.cos(i * 2.1) * 2.5;
      const gx = cx + Math.cos(a) * rr;
      const gy = cy + Math.sin(a) * rr;
      if (i % 3 === 0) {
        ctx.save();
        ctx.translate(gx, gy);
        ctx.rotate(a);
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(244, 196, 98, 0.78)' : 'rgba(104, 236, 228, 0.76)';
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-4, 0);
        ctx.lineTo(5, 0);
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(104, 236, 228, 0.68)' : 'rgba(244, 196, 98, 0.64)';
        ctx.beginPath();
        ctx.arc(gx, gy, i % 4 === 1 ? 2.8 : 1.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const CUTOUT_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPhase;
  uniform float uCapeSway;
  varying vec2 vUv;
  varying float vLocalY;
  void main() {
    vec3 pos = position;
    // Anchor boots at local y = 0; gentle coastal breeze sway builds up toward cloak/shoulders
    float upper = clamp(position.y, 0.0, 1.0);
    float sway = (sin(uTime * 1.95 + uPhase) * 0.65 + sin(uTime * 3.7 + uPhase * 1.4) * 0.35);
    pos.x += sway * 0.026 * (upper * upper) * uCapeSway;
    vUv = uv;
    vLocalY = upper;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const CUTOUT_FRAGMENT = /* glsl */ `
  uniform sampler2D tMap;
  uniform vec3 uColor;
  uniform vec3 uRimColor;
  uniform float uRimStrength;
  uniform vec2 uRimOffset; // UV offset pointing toward the arena light & slightly up
  uniform vec4 uUvBounds;  // uMin, vMin, uMax, vMax for current pose cell
  varying vec2 vUv;
  varying float vLocalY;

  float sampleCellAlpha(vec2 uv) {
    if (uv.x < uUvBounds.x || uv.x > uUvBounds.z || uv.y < uUvBounds.y || uv.y > uUvBounds.w) {
      return 0.0;
    }
    return texture2D(tMap, uv).a;
  }

  void main() {
    vec4 tex = texture2D(tMap, vUv);
    if (tex.a < 0.5) discard;

    vec3 col = tex.rgb * uColor;

    // Silhouette rim-light facing the nearest arena cyan/amber light source
    if (uRimStrength > 0.01) {
      float aSide = sampleCellAlpha(vUv + vec2(uRimOffset.x, 0.0));
      float aDiag = sampleCellAlpha(vUv + vec2(uRimOffset.x * 0.75, uRimOffset.y));
      float aTop = sampleCellAlpha(vUv + vec2(0.0, uRimOffset.y * 0.8));
      float edge = clamp(1.0 - min(min(aSide, aDiag), mix(1.0, aTop, 0.55)), 0.0, 1.0);
      float bodyMask = smoothstep(0.10, 0.86, vLocalY);
      col += uRimColor * edge * bodyMask * uRimStrength;
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

function pickArenaRimColor(
  lights: SceneLightDef[] | undefined,
  slotNorm: [number, number],
  fallbackHex: string
): { color: THREE.Color; lightX: number } {
  const out = new THREE.Color(fallbackHex);
  if (!lights || lights.length === 0) {
    return { color: out, lightX: 0.5 };
  }
  let best = lights[0];
  let bestDist = Infinity;
  for (let i = 0; i < lights.length; i++) {
    const l = lights[i];
    const dx = (l.x - slotNorm[0]) * 1.4;
    const dy = l.y - slotNorm[1];
    const d = dx * dx + dy * dy;
    if (d < bestDist) {
      bestDist = d;
      best = l;
    }
  }
  out.set(best.color);
  return { color: out, lightX: best.x };
}

function easeOutCubic(t: number): number {
  const c = 1 - Math.max(0, Math.min(1, t));
  return 1 - c * c * c;
}

function easeOutQuart(t: number): number {
  const c = 1 - Math.max(0, Math.min(1, t));
  return 1 - c * c * c * c;
}

interface CombatCutoutUnit {
  id: string;
  mesh: THREE.Mesh;
  shadow: THREE.Mesh;
  material: THREE.ShaderMaterial;
  geom: THREE.PlaneGeometry;
  manifest: CharacterManifestJson;
  currentPose: string;
  baseX: number;
  baseY: number;
  baseW: number;
  baseH: number;
  baseScaleSign: number;
  isHero: boolean;
  phase: number;
  rimColor: THREE.Color;
  rimDir: number;
  poseTimer: number;
  prevPose: string;
  animOffsetX: number;
  scaleXMult: number;
  scaleYMult: number;
  tiltZ: number;
  hitStopTimer: number;
  hitStopTriggeredForStrike: boolean;
  prevHitFlash: number;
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

    // Soft hand-inked radial Celtic rune aura (replaces raw 6-sided RingGeometry)
    const parryTex = makeParryAuraTexture();
    const parryGeom = new THREE.PlaneGeometry(3.3, 3.3);
    this.parryRingMat = new THREE.MeshBasicMaterial({
      map: parryTex,
      color: '#ffffff',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.parryRing = new THREE.Mesh(parryGeom, this.parryRingMat);
    this.parryRing.visible = false;
    this.parryRing.renderOrder = 11;
    this.combatGroup.add(this.parryRing);
    this.disposables.push(parryTex, parryGeom, this.parryRingMat);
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

    const boundsU = unit.material.uniforms.uUvBounds.value as THREE.Vector4;
    boundsU.set(u, v, u + w, v + h);
    const rimOffU = unit.material.uniforms.uRimOffset.value as THREE.Vector2;
    // -v moves upward toward head/shoulders under flipY=false
    rimOffU.set(unit.rimDir * w * 0.022, -h * 0.015);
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

    const [w, h] = manifest.combatSizeM;
    const worldX = (slotNorm[0] - 0.5) * PLATE_PLANE_W;
    const worldY = (0.5 - slotNorm[1]) * PLATE_PLANE_H;
    // Flip if facing isn't pointing toward center
    const sign = isHero
      ? manifest.facing === 'right' ? 1 : -1
      : manifest.facing === 'left' ? 1 : -1;

    const rimInfo = pickArenaRimColor(
      this.currentDef?.lights,
      slotNorm,
      isHero ? '#ffb85a' : '#5ef4ed'
    );
    const lightWorldX = (rimInfo.lightX - 0.5) * PLATE_PLANE_W;
    const rimDir = (lightWorldX >= worldX ? 1 : -1) * sign;

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        tMap: { value: tex },
        uColor: { value: new THREE.Color('#ffffff') },
        uRimColor: { value: rimInfo.color.clone() },
        uRimStrength: { value: 0.44 },
        uRimOffset: { value: new THREE.Vector2(rimDir * 0.008, -0.008) },
        uUvBounds: { value: new THREE.Vector4(0, 0, 1, 1) },
        uTime: { value: 0 },
        uPhase: { value: isHero ? 0.0 : worldX * 0.73 + worldY * 0.41 },
        uCapeSway: { value: 1.0 },
      },
      vertexShader: CUTOUT_VERTEX,
      fragmentShader: CUTOUT_FRAGMENT,
      depthWrite: true,
      transparent: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    const mesh = new THREE.Mesh(geom, mat);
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
      isHero,
      phase: isHero ? 0.0 : worldX * 0.73 + worldY * 0.41,
      rimColor: rimInfo.color,
      rimDir,
      poseTimer: 0,
      prevPose: 'idle',
      animOffsetX: 0,
      scaleXMult: 1,
      scaleYMult: 1,
      tiltZ: 0,
      hitStopTimer: 0,
      hitStopTriggeredForStrike: false,
      prevHitFlash: 0,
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

  private stepCutoutAnimation(
    unit: CombatCutoutUnit,
    pose: string,
    cinFwd: number,
    hitFlash: number,
    isDead: boolean,
    dt: number,
    elapsedSec: number
  ): { totalX: number; shakeX: number; shakeY: number; capeSway: number } {
    const dir = unit.isHero ? 1 : -1;
    const prevPose = unit.prevPose;

    if (pose !== prevPose) {
      unit.prevPose = pose;
      unit.poseTimer = 0;
      unit.hitStopTriggeredForStrike = false;
      if (pose === 'hurt') {
        unit.hitStopTimer = Math.max(unit.hitStopTimer, 0.06);
      }
    }
    if (hitFlash > 0 && unit.prevHitFlash <= 0) {
      unit.hitStopTimer = Math.max(unit.hitStopTimer, 0.06);
    }
    unit.prevHitFlash = hitFlash;

    // 60 ms micro hit-stop freeze on peak impact / incoming hit
    let frozen = false;
    if (unit.hitStopTimer > 0) {
      unit.hitStopTimer = Math.max(0, unit.hitStopTimer - dt);
      frozen = true;
    } else {
      unit.poseTimer += dt;
    }

    const pt = unit.poseTimer;
    // Scale down extra local lunge when battleController is already driving a big cinematic dash
    const cinDamp = 1.0 - Math.min(1, Math.max(0, (Math.abs(cinFwd) - 0.5) / 2.0)) * 0.65;
    const maxStrike = (unit.isHero ? 1.88 : 1.45) * cinDamp;

    // Volume-preserving breathing & subtle coastal breeze sway
    const breatheWave = Math.sin(elapsedSec * (unit.isHero ? 2.4 : 2.05) + unit.phase);
    let targetX = 0;
    let targetSX = 1.0 - breatheWave * 0.011;
    let targetSY = 1.0 + breatheWave * 0.022;
    let targetTilt =
      Math.sin(elapsedSec * 1.75 + unit.phase) * 0.022 +
      Math.sin(elapsedSec * 3.4 + unit.phase * 1.3) * 0.007;
    let capeSway = 1.0;

    if (isDead) {
      targetSX = 1.06;
      targetSY = 0.55;
      targetTilt = -0.22 * dir;
      capeSway = 0.15;
    } else if (pose === 'strike' || pose === 'lunge') {
      capeSway = 1.9;
      if (pt < 0.08) {
        // ~80 ms anticipation pullback & crouch coil
        const e = easeOutCubic(pt / 0.08);
        targetX = -0.52 * dir * e;
        targetSX = 1.0 + 0.07 * e;
        targetSY = 1.0 - 0.08 * e;
        targetTilt = 0.095 * dir * e;
      } else if (pt < 0.19) {
        // Fast explosive lunge forward with stretch
        const e = easeOutQuart((pt - 0.08) / 0.11);
        targetX = (-0.52 + (0.52 + maxStrike) * e) * dir;
        targetSX = 1.07 + 0.06 * Math.sin(e * Math.PI);
        targetSY = 0.92 + 0.02 * e;
        targetTilt = -0.145 * dir * (0.4 + 0.6 * e);
      } else if (pt < 0.25) {
        // Impact peak + trigger 60 ms micro hit-stop once
        if (!unit.hitStopTriggeredForStrike) {
          unit.hitStopTriggeredForStrike = true;
          unit.hitStopTimer = Math.max(unit.hitStopTimer, 0.06);
        }
        targetX = maxStrike * dir;
        targetSX = 1.09;
        targetSY = 0.92;
        targetTilt = -0.14 * dir;
      } else {
        // Squash/tilt follow-through settling into guard
        const s = Math.min(1, (pt - 0.25) / 0.28);
        const rebound = Math.sin(s * Math.PI) * (1 - s);
        targetX = (maxStrike * (1 - 0.22 * easeOutCubic(s))) * dir;
        targetSX = 1.0 - rebound * 0.06;
        targetSY = 1.0 + rebound * 0.065;
        targetTilt = -0.14 * dir * (1 - easeOutCubic(s)) + rebound * 0.045 * dir;
      }
    } else if (pose === 'dodge') {
      const e = easeOutCubic(pt / 0.14);
      targetX = -0.95 * dir * e;
      targetSX = 1.04;
      targetSY = 0.94;
      targetTilt = 0.115 * dir * e;
      capeSway = 2.1;
    } else if (pose === 'hurt') {
      const decay = Math.exp(-pt * 6.5);
      targetX = -0.58 * dir * (0.45 + 0.55 * decay);
      targetSX = 1.0 + 0.08 * decay;
      targetSY = 1.0 - 0.09 * decay;
      targetTilt = 0.135 * dir * (0.4 + 0.6 * decay);
      capeSway = 1.6;
    } else if (pose === 'parry') {
      const e = easeOutCubic(pt / 0.10);
      targetX = 0.26 * dir * e;
      targetSX = 1.0 + 0.04 * e;
      targetSY = 1.0 - 0.03 * e;
      targetTilt = -0.055 * dir * e;
      capeSway = 1.35;
    } else if (pose === 'windup') {
      const e = easeOutCubic(pt / 0.18);
      targetX = -0.38 * dir * e;
      targetSX = 1.0 + 0.06 * e;
      targetSY = 1.0 - 0.07 * e;
      targetTilt = 0.08 * dir * e + Math.sin(elapsedSec * 28.0) * 0.012;
      capeSway = 1.65;
    } else if (pose === 'stagger') {
      targetX = -0.28 * dir;
      targetSX = 1.04;
      targetSY = 0.92 + Math.sin(elapsedSec * 5.2 + unit.phase) * 0.025;
      targetTilt = 0.09 * dir + Math.sin(elapsedSec * 4.1 + unit.phase) * 0.03;
      capeSway = 0.7;
    } else if (pose === 'cast') {
      const pulse = Math.sin(elapsedSec * 4.6 + unit.phase) * 0.02;
      targetX = 0.14 * dir;
      targetSX = 0.99;
      targetSY = 1.03 + pulse;
      targetTilt = -0.03 * dir;
      capeSway = 1.8;
    }

    const blend = frozen ? 1.0 : Math.min(1, dt * (pose === 'strike' || pose === 'lunge' ? 28 : 14));
    if (!frozen) {
      unit.animOffsetX += (targetX - unit.animOffsetX) * blend;
      unit.scaleXMult += (targetSX - unit.scaleXMult) * blend;
      unit.scaleYMult += (targetSY - unit.scaleYMult) * blend;
      unit.tiltZ += (targetTilt - unit.tiltZ) * blend;
    } else {
      unit.scaleXMult = targetSX;
      unit.scaleYMult = targetSY;
      unit.tiltZ = targetTilt;
    }

    const shakeAmp = frozen ? 0.048 : hitFlash > 0 ? 0.035 : 0;
    const shakeX = shakeAmp > 0 ? Math.sin(elapsedSec * 97.0 + unit.phase) * shakeAmp : 0;
    const shakeY = shakeAmp > 0 ? Math.cos(elapsedSec * 113.0 + unit.phase) * shakeAmp * 0.45 : 0;

    return {
      totalX: cinFwd * 1.15 * dir + unit.animOffsetX + shakeX,
      shakeX,
      shakeY,
      capeSway,
    };
  }

  private updateCombatCutouts(dt: number, elapsedSec: number): void {
    const store = useGameStore.getState();
    const b = runtimeState.battle;
    const cin = b.cinematic;

    if (this.heroUnit) {
      const hu = this.heroUnit;
      const pose = b.heroPose || 'idle';
      this.applyPoseUv(hu, pose);
      const anim = this.stepCutoutAnimation(hu, pose, cin.heroOffsetFwd, 0, false, dt, elapsedSec);

      hu.mesh.position.set(
        hu.baseX + anim.totalX,
        hu.baseY + cin.heroJumpY * 0.6 + anim.shakeY,
        0.68
      );
      hu.mesh.rotation.z = hu.tiltZ;
      hu.mesh.scale.set(
        hu.baseW * hu.baseScaleSign * hu.scaleXMult,
        hu.baseH * hu.scaleYMult,
        1
      );
      hu.shadow.position.x = hu.baseX + anim.totalX - anim.shakeX;
      const shadowScale = 1.0 / (1.0 + Math.max(0, cin.heroJumpY) * 0.16);
      hu.shadow.scale.set(hu.scaleXMult * shadowScale, shadowScale, 1);

      const u = hu.material.uniforms;
      u.uTime.value = elapsedSec;
      u.uCapeSway.value = anim.capeSway;
      const colU = u.uColor.value as THREE.Color;
      const rimColU = u.uRimColor.value as THREE.Color;

      if (pose === 'hurt') {
        colU.set('#ff8f7c');
        rimColU.set('#ff9d7a');
        u.uRimStrength.value = 0.72;
        this.parryRing.visible = false;
      } else if (pose === 'parry') {
        colU.set('#fff0b5');
        rimColU.set('#f4c462');
        u.uRimStrength.value = 0.78;
        this.parryRing.visible = true;
        this.parryRing.position.set(hu.baseX + anim.totalX + 0.92, hu.baseY + 1.62, 0.9);
        this.parryRing.rotation.z = elapsedSec * 1.45;
        const auraPulse = 0.94 + Math.sin(elapsedSec * 9.5) * 0.06;
        this.parryRing.scale.setScalar(auraPulse);
        this.parryRingMat.opacity = 0.80 + Math.sin(elapsedSec * 7.0) * 0.12;
      } else if (pose === 'cast') {
        colU.set('#eefcfb');
        rimColU.set('#5ef4ed');
        u.uRimStrength.value = 0.68;
        this.parryRing.visible = false;
      } else {
        colU.set('#ffffff');
        rimColU.copy(hu.rimColor);
        u.uRimStrength.value = pose === 'strike' || pose === 'lunge' ? 0.62 : 0.44;
        this.parryRing.visible = false;
      }
    }

    for (let i = 0; i < this.enemyUnits.length; i++) {
      const eu = this.enemyUnits[i];
      const st = store.battle.enemies[i];
      const isDead = Boolean(st && !st.alive);
      const pose = isDead ? 'death' : (b.enemyPoses[i] || 'idle');
      this.applyPoseUv(eu, pose);

      const isActiveEnemy = i === b.activeEnemyIndex;
      const cinFwd = isActiveEnemy ? cin.enemyLungeFwd : 0;
      const hitFlash = st ? st.hitFlash : 0;
      const anim = this.stepCutoutAnimation(eu, pose, cinFwd, hitFlash, isDead, dt, elapsedSec);

      eu.mesh.position.set(eu.baseX + anim.totalX, eu.baseY + anim.shakeY, 0.52 - i * 0.06);
      eu.mesh.rotation.z = eu.tiltZ;
      eu.mesh.scale.set(
        eu.baseW * eu.baseScaleSign * eu.scaleXMult,
        eu.baseH * eu.scaleYMult,
        1
      );
      eu.shadow.position.x = eu.baseX + anim.totalX - anim.shakeX;
      eu.shadow.scale.set(eu.scaleXMult, 1, 1);
      eu.mesh.visible = Boolean(st && (st.alive || pose === 'death'));
      eu.shadow.visible = eu.mesh.visible;

      const u = eu.material.uniforms;
      u.uTime.value = elapsedSec;
      u.uCapeSway.value = anim.capeSway;
      const colU = u.uColor.value as THREE.Color;
      const rimColU = u.uRimColor.value as THREE.Color;

      if (pose === 'hurt' || hitFlash > 0) {
        colU.set('#ffe2c2');
        rimColU.set('#ffd08a');
        u.uRimStrength.value = 0.78;
      } else if (pose === 'stagger' || st?.broken) {
        colU.set('#84ece6');
        rimColU.set('#5ef4ed');
        u.uRimStrength.value = 0.72;
      } else if (pose === 'windup') {
        colU.set('#ffb894');
        rimColU.set('#ff9b5e');
        u.uRimStrength.value = 0.68;
      } else {
        colU.set('#ffffff');
        rimColU.copy(eu.rimColor);
        u.uRimStrength.value = pose === 'strike' ? 0.60 : 0.44;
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
