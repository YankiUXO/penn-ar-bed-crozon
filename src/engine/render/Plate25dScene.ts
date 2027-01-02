import * as THREE from 'three';
import { evaluateAtmosphere } from '../../config/atmosphere';
import type { PlateId } from '../../config/worldContract';
import { runtimeState, useGameStore } from '../../state/gameStore';
import { soundEngine } from '../audio/soundEngine';
import { computeBattleCameraTransform } from '../battle/battleCinematics';
import { assetCache } from '../world/assetCache';
import type { BdBattlePostOverlay, BdImpactTone, BdTelegraphTone } from './bdPostPass';
import {
  type CharacterManifestJson,
  CombatActorRig,
  createPostureAuraTexture,
  resolveEnemyRigAnimId,
  resolveHeroRigAnimId,
} from './CombatActorRig';
import { CombatVfxSystem, type CombatVfxStageAnchors } from './CombatVfxSystem';

export type { CharacterManifestJson };

// ============================================================================
// PENN-AR-BED V2 — 2.5D ANIMATED BD PLATE & COMBAT STAGE SCENE (Phase 1.3)
// Lives inside the SAME single WebGL2 renderer as Hd2dWorldScene (0 ms toggle).
//   - Renders `scene.json` full-bleed plates (`base.webp` + `fx_mask.webp`)
//   - Weather overlays (`rain_glass`, `storm_sea`, `coastal_mist`, `veil_surge`, `dolmen_mist`)
//   - Interactive hotspots with hover glow & clean click dispatch
//   - Multi-frame 2.5D `CombatActorRig` (Hero + 1..3 Enemies) with posture aura
//   - Pooled Franco-Belgian BD `CombatVfxSystem` draining `runtimeState.battle.vfxQueue`
//   - Distinct 2.5D Stage Telegraph rings (Gold Shield / Crimson Jagged / Cyan Hex)
//     strictly foreground-layered above VFX so QTE timing stays 100% readable
//   - Dynamic BD cinematic camera (`computeBattleCameraTransform`) & post-FX bridge
//   - `sea_battle` Dynamic Pitching Ship Deck (`barque` / `chaloupe` / `cotre`)
//     synced to `seaSwellPhase` + Atlantic sea spray particles & mist ribbons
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

export interface ActiveHotspotHover {
  id: string;
  label: string;
  action: string;
  normX: number;
  normY: number;
}

type SeaBoatTier = 'barque' | 'chaloupe' | 'cotre';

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
      vec2 rUv = vUv * vec2(32.0, 6.0);
      rUv.y -= uTime * (1.1 + rainGain * 0.85);
      float streak = smoothstep(0.92, 0.99, vnoise(rUv)) * (1.0 - mask.g * 0.7);
      baseCol += vec3(0.32, 0.46, 0.54) * streak * (0.04 + rainGain * 0.22);
    } else if (uWeatherKind < 1.5) {
      vec2 sUv = vec2(vUv.x * 28.0 + vUv.y * 8.0 + uTime * 4.5, vUv.y * 10.0 - uTime * 3.8);
      float squall = smoothstep(0.93, 0.995, vnoise(sUv));
      float spray = vnoise(vUv * vec2(4.0, 2.5) + vec2(uTime * 0.18, 0.0)) * smoothstep(0.55, 1.0, vUv.y);
      baseCol += vec3(0.45, 0.62, 0.68) * (squall * (0.02 + rainGain * 0.30) + spray * 0.10);
    } else {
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
    const core = ctx.createRadialGradient(cx, cy, 12, cx, cy, 122);
    core.addColorStop(0.0, 'rgba(244, 196, 98, 0.22)');
    core.addColorStop(0.45, 'rgba(244, 196, 98, 0.12)');
    core.addColorStop(0.68, 'rgba(104, 232, 224, 0.22)');
    core.addColorStop(0.84, 'rgba(244, 196, 98, 0.08)');
    core.addColorStop(1.0, 'rgba(104, 232, 224, 0.0)');
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, size, size);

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
        const arcLen = ((Math.PI * 2) / segments) * (0.48 + 0.18 * Math.sin(i * 2.3 + phase));
        const r = baseR + Math.sin(i * 3.1 + phase) * 2.2;
        ctx.lineWidth = lineW * (0.78 + 0.36 * Math.cos(i * 1.9));
        ctx.beginPath();
        ctx.arc(cx, cy, r, a0, a0 + arcLen);
        ctx.stroke();
      }
      ctx.restore();
    };

    drawBrokenArc(82, 9, 5.5, 'rgba(244, 196, 98, 0.78)', 0.15);
    drawBrokenArc(92, 7, 3.2, 'rgba(108, 238, 230, 0.66)', 0.62);
    drawBrokenArc(64, 6, 2.4, 'rgba(248, 218, 138, 0.48)', -0.3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates crisp Franco-Belgian BD inked stage telegraph ring textures with
 * distinct color + silhouette per threat class so players read defense inputs at a glance:
 *   - gold    : Shield-diamond parryable ring (#f4c462)
 *   - crimson : Jagged spiked unblockable warning ring (#ff424e)
 *   - cyan    : Rotating hexagonal runic ogham cast ring (#4cf2df)
 */
function makeStageTelegraphTexture(kind: 'gold' | 'crimson' | 'cyan'): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const drawInkStroke = (pathFn: () => void, fillCol: string, outerW: number, innerW: number) => {
      ctx.beginPath();
      pathFn();
      ctx.strokeStyle = '#0d1114';
      ctx.lineWidth = outerW;
      ctx.stroke();
      ctx.beginPath();
      pathFn();
      ctx.strokeStyle = fillCol;
      ctx.lineWidth = innerW;
      ctx.stroke();
    };

    if (kind === 'gold') {
      // Gold shield/diamond parry ring
      drawInkStroke(() => ctx.arc(cx, cy, 92, 0, Math.PI * 2), '#f6c85e', 13, 6.5);
      drawInkStroke(
        () => {
          for (let i = 0; i < 4; i++) {
            const a = (i * Math.PI) / 2;
            const px = cx + Math.cos(a) * 112;
            const py = cy + Math.sin(a) * 112;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        },
        '#ffe596',
        11,
        5
      );
      // 4 cardinal shield diamonds
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        const bx = cx + Math.cos(a) * 98;
        const by = cy + Math.sin(a) * 98;
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(14, 0);
        ctx.lineTo(0, 10);
        ctx.lineTo(-14, 0);
        ctx.lineTo(0, -10);
        ctx.closePath();
        ctx.fillStyle = '#fff3be';
        ctx.fill();
        ctx.strokeStyle = '#0d1114';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.restore();
      }
    } else if (kind === 'crimson') {
      // Crimson jagged spiky unblockable warning star ring
      drawInkStroke(
        () => {
          const spikes = 12;
          for (let i = 0; i < spikes * 2; i++) {
            const a = (i / (spikes * 2)) * Math.PI * 2;
            const r = i % 2 === 0 ? 116 : 84;
            const px = cx + Math.cos(a) * r;
            const py = cy + Math.sin(a) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        },
        '#ff424e',
        13,
        6.5
      );
      drawInkStroke(
        () => {
          for (let i = 0; i < 3; i++) {
            const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
            const px = cx + Math.cos(a) * 94;
            const py = cy + Math.sin(a) * 94;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        },
        '#ff9aa2',
        9,
        4
      );
    } else {
      // Cyan rotating hex / runic ogham cast ring
      drawInkStroke(
        () => {
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            const px = cx + Math.cos(a) * 106;
            const py = cy + Math.sin(a) * 106;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        },
        '#4cf2df',
        13,
        6.5
      );
      drawInkStroke(
        () => {
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
            const px = cx + Math.cos(a) * 86;
            const py = cy + Math.sin(a) * 86;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        },
        '#bafdf7',
        9,
        4.2
      );
      // 6 ogham cast ticks
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        drawInkStroke(
          () => {
            ctx.moveTo(cx + Math.cos(a) * 70, cy + Math.sin(a) * 70);
            ctx.lineTo(cx + Math.cos(a) * 116, cy + Math.sin(a) * 116);
          },
          '#4cf2df',
          8,
          3.5
        );
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a hand-inked Franco-Belgian BD 2.5D ship deck overlay texture
 * (planks, gunwale/bastingage, prow lantern & tier upgrades for barque/chaloupe/cotre).
 */
function makeSeaShipDeckTexture(tier: SeaBoatTier): THREE.CanvasTexture {
  const w = 640;
  const h = 320;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const ink = '#0d1114';

    // Hull perspective polygon (bottom-left deck rising toward bow prow on the right)
    const hullDark = tier === 'cotre' ? '#3d2c22' : tier === 'chaloupe' ? '#4a3526' : '#58422f';
    const deckMid = tier === 'cotre' ? '#6d533d' : tier === 'chaloupe' ? '#7a5d42' : '#85694b';
    const railTop = tier === 'cotre' ? '#8c6943' : tier === 'chaloupe' ? '#926f48' : '#9c7d58';

    // 1. Lower hull exterior curve
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, 178);
    ctx.quadraticCurveTo(260, 152, 540, 128);
    ctx.lineTo(596, 152);
    ctx.quadraticCurveTo(560, 260, 494, h);
    ctx.closePath();
    ctx.fillStyle = hullDark;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 6;
    ctx.stroke();

    // 2. Interior wooden deck planks
    ctx.beginPath();
    ctx.moveTo(6, h - 4);
    ctx.lineTo(14, 198);
    ctx.quadraticCurveTo(255, 172, 520, 148);
    ctx.lineTo(558, 176);
    ctx.quadraticCurveTo(520, 262, 474, h - 4);
    ctx.closePath();
    ctx.fillStyle = deckMid;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 5;
    ctx.stroke();

    // Plank seam lines & wood grain ticks
    ctx.strokeStyle = 'rgba(13, 17, 20, 0.72)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      const yL = 212 + i * 21;
      const yR = 166 + i * 26;
      ctx.beginPath();
      ctx.moveTo(10, yL);
      ctx.quadraticCurveTo(250, (yL + yR) * 0.5 - 8, 518 - i * 10, yR);
      ctx.stroke();
    }

    // 3. Thwart bench & ribs across deck
    ctx.beginPath();
    ctx.moveTo(56, 262);
    ctx.lineTo(440, 224);
    ctx.lineTo(452, 248);
    ctx.lineTo(66, 290);
    ctx.closePath();
    ctx.fillStyle = railTop;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 4.5;
    ctx.stroke();

    // 4. Gunwale / Bastingage upper rail along starboard edge
    ctx.beginPath();
    ctx.moveTo(0, 176);
    ctx.quadraticCurveTo(260, 148, 542, 122);
    ctx.lineTo(556, 142);
    ctx.quadraticCurveTo(265, 168, 0, 198);
    ctx.closePath();
    ctx.fillStyle = railTop;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 5;
    ctx.stroke();

    // 5. Tier-specific visual fittings!
    if (tier === 'chaloupe' || tier === 'cotre') {
      // Reinforced oak stanchions + bronze/iron hull strake bands
      for (let i = 0; i < 5; i++) {
        const sx = 90 + i * 95;
        const sy = 186 - i * 10;
        ctx.fillStyle = tier === 'cotre' ? '#d49d46' : '#536068';
        ctx.fillRect(sx - 5, sy - 6, 10, 22);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 3;
        ctx.strokeRect(sx - 5, sy - 6, 10, 22);
      }

      // Mounted bow harpoon / pierrier silhouette on foredeck gunwale
      ctx.save();
      ctx.translate(456, 134);
      ctx.rotate(-0.22);
      ctx.fillStyle = tier === 'cotre' ? '#c89238' : '#7b8c96';
      ctx.beginPath();
      ctx.moveTo(-26, -6);
      ctx.lineTo(96, -8);
      ctx.lineTo(116, 0);
      ctx.lineTo(96, 8);
      ctx.lineTo(-26, 6);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    }

    if (tier === 'chaloupe') {
      // Furled lower sail spar & coiled halyard accent at port side
      ctx.beginPath();
      ctx.moveTo(0, 146);
      ctx.lineTo(138, 126);
      ctx.lineTo(142, 146);
      ctx.lineTo(0, 168);
      ctx.closePath();
      ctx.fillStyle = '#ddd2bc';
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 4.5;
      ctx.stroke();
    }

    if (tier === 'cotre') {
      // Armored bronze prow shield + glowing cyan Ys anti-Voile runic trim along gunwale
      ctx.beginPath();
      ctx.moveTo(420, 142);
      ctx.lineTo(548, 130);
      ctx.lineTo(584, 152);
      ctx.lineTo(546, 178);
      ctx.lineTo(426, 166);
      ctx.closePath();
      ctx.fillStyle = '#b98234';
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 4.5;
      ctx.stroke();

      // Runic cyan line engraved on Cotre prow
      ctx.strokeStyle = '#5ef4ed';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(448, 154);
      ctx.lineTo(552, 148);
      ctx.stroke();
    }

    // 6. Bow stempost + brass Fanal lantern (warmer & brighter on Cotre!)
    const lx = 524;
    const ly = tier === 'cotre' ? 76 : 92;
    const glowR = tier === 'cotre' ? 84 : tier === 'chaloupe' ? 62 : 48;
    const lGlow = ctx.createRadialGradient(lx, ly, 6, lx, ly, glowR);
    lGlow.addColorStop(0, 'rgba(255, 232, 138, 0.92)');
    lGlow.addColorStop(0.45, 'rgba(255, 178, 62, 0.44)');
    lGlow.addColorStop(1, 'rgba(255, 168, 48, 0.0)');
    ctx.fillStyle = lGlow;
    ctx.beginPath();
    ctx.arc(lx, ly, glowR, 0, Math.PI * 2);
    ctx.fill();

    // Lantern brass body
    ctx.fillStyle = '#f8d26c';
    ctx.fillRect(lx - 14, ly - 18, 28, 36);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 4;
    ctx.strokeRect(lx - 14, ly - 18, 28, 36);
    // Brass cap
    ctx.beginPath();
    ctx.moveTo(lx - 20, ly - 18);
    ctx.lineTo(lx, ly - 34);
    ctx.lineTo(lx + 20, ly - 18);
    ctx.closePath();
    ctx.fillStyle = '#b47a2c';
    ctx.fill();
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeSeaSprayParticleTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Inked Franco-Belgian foam spray cluster
    const blobs = [
      [54, 68, 24],
      [76, 54, 18],
      [34, 58, 15],
      [88, 76, 13],
      [62, 40, 12],
      [96, 44, 8],
    ];
    for (const [bx, by, br] of blobs) {
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(232, 248, 252, 0.92)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(13, 17, 20, 0.65)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeSeaMistRibbonTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(186, 224, 232, 0.0)');
    g.addColorStop(0.25, 'rgba(186, 224, 232, 0.34)');
    g.addColorStop(0.55, 'rgba(220, 244, 248, 0.42)');
    g.addColorStop(0.85, 'rgba(176, 218, 228, 0.22)');
    g.addColorStop(1, 'rgba(176, 218, 228, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.5, w * 0.48, h * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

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

interface SeaSpraySlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  phase: number;
  speedX: number;
  baseY: number;
  scale: number;
}

interface SeaMistSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  speed: number;
  baseY: number;
  phase: number;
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
  private heroRig: CombatActorRig | null = null;
  private enemyRigs: CombatActorRig[] = [];
  private loadedEnemyKey = '';
  private loadedHeroClass = '';

  private readonly vfxSystem: CombatVfxSystem;
  private readonly shadowBlobTex: THREE.CanvasTexture;
  private readonly postureAuraTex: THREE.CanvasTexture;
  private readonly slashMesh: THREE.Mesh;
  private readonly slashMat: THREE.MeshBasicMaterial;
  private readonly parryRing: THREE.Mesh;
  private readonly parryRingMat: THREE.MeshBasicMaterial;

  // Foreground 2.5D Stage Telegraph indicators (renderOrder 14..15.5, strictly above VFX <= 9.6)
  private readonly telegraphGroup: THREE.Group;
  private readonly telegraphTexGold: THREE.CanvasTexture;
  private readonly telegraphTexCrimson: THREE.CanvasTexture;
  private readonly telegraphTexCyan: THREE.CanvasTexture;
  private readonly telegraphCoreMesh: THREE.Mesh;
  private readonly telegraphCoreMat: THREE.MeshBasicMaterial;
  private readonly telegraphOuterMesh: THREE.Mesh;
  private readonly telegraphOuterMat: THREE.MeshBasicMaterial;
  private currentTelegraphTexKind: 'gold' | 'crimson' | 'cyan' = 'gold';

  // `sea_battle` Dynamic Pitching Ship Deck + Atlantic Sea Spray & Mist Ribbons
  private readonly seaDeckGroup: THREE.Group;
  private readonly seaDeckMesh: THREE.Mesh;
  private readonly seaDeckMat: THREE.MeshBasicMaterial;
  private readonly seaDeckTextures = new Map<SeaBoatTier, THREE.CanvasTexture>();
  private activeSeaBoatTier: SeaBoatTier | null = null;
  private readonly seaSpraySlots: SeaSpraySlot[] = [];
  private readonly seaMistSlots: SeaMistSlot[] = [];

  // Smooth BD cinematic camera state
  private camOffsetX = 0;
  private camOffsetY = 0;
  private camZoom = 1.0;
  private camTilt = 0;
  private camLookX = 0;
  private camLookY = 0;

  private pointerNormX = 0.5;
  private pointerNormY = 0.5;
  private parallaxX = 0;
  private parallaxY = 0;
  private loadSeq = 0;
  private actorSyncSeq = 0;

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
    this.postureAuraTex = createPostureAuraTexture();
    this.disposables.push(this.shadowBlobTex, this.postureAuraTex);

    // Pooled 2.5D Franco-Belgian BD VFX system (renderOrder <= 9.6)
    this.vfxSystem = new CombatVfxSystem();
    this.combatGroup.add(this.vfxSystem.group);

    // Legacy hand-inked slash smear VFX fallback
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
    this.slashMesh.renderOrder = 9.2;
    this.combatGroup.add(this.slashMesh);
    this.disposables.push(slashGeom, this.slashMat);

    // Soft hand-inked radial Celtic parry rune aura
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
    this.parryRing.renderOrder = 10.5;
    this.combatGroup.add(this.parryRing);
    this.disposables.push(parryTex, parryGeom, this.parryRingMat);

    // Foreground Stage Telegraph Indicator Group (renderOrder 14.0..15.0 -> ALWAYS above VFX!)
    this.telegraphGroup = new THREE.Group();
    this.telegraphGroup.visible = false;
    this.telegraphTexGold = makeStageTelegraphTexture('gold');
    this.telegraphTexCrimson = makeStageTelegraphTexture('crimson');
    this.telegraphTexCyan = makeStageTelegraphTexture('cyan');
    const telGeom = new THREE.PlaneGeometry(2.6, 2.6);
    this.telegraphCoreMat = new THREE.MeshBasicMaterial({
      map: this.telegraphTexGold,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    });
    this.telegraphCoreMesh = new THREE.Mesh(telGeom, this.telegraphCoreMat);
    this.telegraphCoreMesh.renderOrder = 14.5;
    this.telegraphGroup.add(this.telegraphCoreMesh);

    const telOuterGeom = new THREE.PlaneGeometry(2.6, 2.6);
    this.telegraphOuterMat = new THREE.MeshBasicMaterial({
      map: this.telegraphTexGold,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    });
    this.telegraphOuterMesh = new THREE.Mesh(telOuterGeom, this.telegraphOuterMat);
    this.telegraphOuterMesh.renderOrder = 14.2;
    this.telegraphGroup.add(this.telegraphOuterMesh);
    this.combatGroup.add(this.telegraphGroup);
    this.disposables.push(
      this.telegraphTexGold,
      this.telegraphTexCrimson,
      this.telegraphTexCyan,
      telGeom,
      this.telegraphCoreMat,
      telOuterGeom,
      this.telegraphOuterMat
    );

    // `sea_battle` Pitching Ship Deck + Atlantic Sea Spray & Mist Ribbons
    this.seaDeckGroup = new THREE.Group();
    this.seaDeckGroup.visible = false;
    const deckGeom = new THREE.PlaneGeometry(7.9, 3.95);
    this.seaDeckMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.97,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.seaDeckMesh = new THREE.Mesh(deckGeom, this.seaDeckMat);
    // Placed right under Hero's feet (behind Hero renderOrder 7, in front of sea background 0)
    this.seaDeckMesh.position.set(-4.35, -3.15, 0.34);
    this.seaDeckMesh.renderOrder = 2.6;
    this.seaDeckGroup.add(this.seaDeckMesh);
    this.disposables.push(deckGeom, this.seaDeckMat);

    // Pre-allocated Atlantic sea spray particles & mist ribbons
    const sprayTex = makeSeaSprayParticleTexture();
    const mistTex = makeSeaMistRibbonTexture();
    const sprayGeom = new THREE.PlaneGeometry(0.95, 0.95);
    const mistGeom = new THREE.PlaneGeometry(6.8, 1.35);
    this.disposables.push(sprayTex, mistTex, sprayGeom, mistGeom);

    for (let i = 0; i < 14; i++) {
      const sMat = new THREE.MeshBasicMaterial({
        map: sprayTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sMesh = new THREE.Mesh(sprayGeom, sMat);
      sMesh.renderOrder = i % 3 === 0 ? 7.6 : 4.4;
      this.seaDeckGroup.add(sMesh);
      this.disposables.push(sMat);
      this.seaSpraySlots.push({
        mesh: sMesh,
        mat: sMat,
        phase: (i / 14) * Math.PI * 2,
        speedX: 2.2 + (i % 4) * 0.75,
        baseY: -3.2 + (i % 5) * 0.55,
        scale: 0.48 + (i % 4) * 0.24,
      });
    }

    for (let i = 0; i < 3; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      });
      const mMesh = new THREE.Mesh(mistGeom, mMat);
      mMesh.renderOrder = 4.1 + i * 0.1;
      this.seaDeckGroup.add(mMesh);
      this.disposables.push(mMat);
      this.seaMistSlots.push({
        mesh: mMesh,
        mat: mMat,
        speed: 0.65 + i * 0.28,
        baseY: -2.45 + i * 0.95,
        phase: i * 2.1,
      });
    }

    this.combatGroup.add(this.seaDeckGroup);
  }

  private ensureSeaDeckTierTexture(tier: SeaBoatTier): void {
    if (this.activeSeaBoatTier === tier && this.seaDeckMat.map) return;
    let tex = this.seaDeckTextures.get(tier);
    if (!tex) {
      tex = makeSeaShipDeckTexture(tier);
      this.seaDeckTextures.set(tier, tex);
    }
    this.seaDeckMat.map = tex;
    this.seaDeckMat.needsUpdate = true;
    this.activeSeaBoatTier = tier;
  }

  public setAspect(aspect: number): void {
    this.aspect = Math.max(0.5, aspect);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    this.updateCoverFit();
  }

  private updateCoverFit(): void {
    const halfH = Math.tan((this.camera.fov * Math.PI) / 360) * 15.6;
    const viewH = halfH * 2;
    const viewW = viewH * this.aspect;
    const scaleX = viewW / PLATE_PLANE_W;
    const scaleY = viewH / PLATE_PLANE_H;
    // Overscan (1.14 on combat, 1.07 on vistas/interiors) so camera tracking, tilt & sea swell never expose edges
    const overscan = this.currentDef?.kind === 'combat' ? 1.14 : 1.07;
    const coverScale = Math.max(scaleX, scaleY) * overscan;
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
      this.vfxSystem.ensureLoaded();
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
    this.actorSyncSeq += 1;
    if (this.heroRig) {
      this.combatGroup.remove(this.heroRig.root);
      this.heroRig.dispose();
      this.heroRig = null;
    }
    for (let i = 0; i < this.enemyRigs.length; i++) {
      this.combatGroup.remove(this.enemyRigs[i].root);
      this.enemyRigs[i].dispose();
    }
    this.enemyRigs = [];
    this.loadedEnemyKey = '';
    this.loadedHeroClass = '';
    this.vfxSystem.clearAll();
    this.parryRing.visible = false;
    this.slashMesh.visible = false;
    this.telegraphGroup.visible = false;
    this.seaDeckGroup.visible = false;
  }

  private createActorRig(
    id: string,
    tex: THREE.Texture,
    manifest: CharacterManifestJson,
    slotNorm: [number, number],
    renderOrder: number,
    isHero: boolean,
    baseZ: number
  ): CombatActorRig {
    const worldX = (slotNorm[0] - 0.5) * PLATE_PLANE_W;
    const worldY = (0.5 - slotNorm[1]) * PLATE_PLANE_H;
    const rimInfo = pickArenaRimColor(
      this.currentDef?.lights,
      slotNorm,
      isHero ? '#ffb85a' : '#5ef4ed'
    );
    const lightWorldX = (rimInfo.lightX - 0.5) * PLATE_PLANE_W;

    const rig = new CombatActorRig({
      id,
      texture: tex,
      manifest,
      shadowTexture: this.shadowBlobTex,
      postureAuraTexture: isHero ? this.postureAuraTex : undefined,
      baseX: worldX,
      baseY: worldY,
      baseZ,
      renderOrder,
      isHero,
      rimColor: rimInfo.color,
      rimLightWorldX: lightWorldX,
    });
    this.combatGroup.add(rig.root);
    return rig;
  }

  private async syncCombatActors(force = false): Promise<void> {
    if (!this.currentDef || this.currentDef.kind !== 'combat' || !this.currentDef.combatSlots) return;
    const store = useGameStore.getState();
    const heroClass = store.classId;
    const enemies = store.battle.enemies.slice(0, 3);
    const enemyKey = enemies.map((e) => `${e.id}:${e.archetypeId ?? 'garde_cairn'}`).join('|');

    const heroChanged = heroClass !== this.loadedHeroClass;
    const needHeroReload = force || !this.heroRig || heroChanged;
    const needEnemiesReload = force || enemyKey !== this.loadedEnemyKey;

    if (!needHeroReload && !needEnemiesReload) {
      return;
    }

    const syncSeq = ++this.actorSyncSeq;
    const slots = this.currentDef.combatSlots;
    this.loadedHeroClass = heroClass;
    this.loadedEnemyKey = enemyKey;
    this.vfxSystem.ensureLoaded();

    // Only clear active VFX & overlay rings on fresh combat load or hero class swap —
    // NEVER wipe live VFX or hide existing rigs during mid-battle enemy reinforcements!
    if (force || heroChanged) {
      this.vfxSystem.clearAll();
      this.parryRing.visible = false;
      this.slashMesh.visible = false;
      this.telegraphGroup.visible = false;
    }

    // Load all needed manifests & textures FIRST before swapping any live scene rigs
    const heroLoadPromise = needHeroReload
      ? Promise.all([
          assetCache.loadJson<CharacterManifestJson>(`characters/${heroClass}/manifest.json`),
          assetCache.loadTexture(`characters/${heroClass}/combat_sheet.webp`, { colorKind: 'srgb' }),
        ])
      : Promise.resolve(null);

    const enemyLoadPromises = needEnemiesReload
      ? Promise.all(
          enemies.map(async (e, idx) => {
            const existing = !force ? this.enemyRigs[idx] : undefined;
            if (existing && existing.id === e.id) {
              return { kind: 'reuse' as const, rig: existing, idx };
            }
            const arch = e.archetypeId ?? 'garde_cairn';
            const [manifest, tex] = await Promise.all([
              assetCache.loadJson<CharacterManifestJson>(`characters/${arch}/manifest.json`),
              assetCache.loadTexture(`characters/${arch}/combat_sheet.webp`, { colorKind: 'srgb' }),
            ]);
            return { kind: 'create' as const, arch, manifest, tex, idx, id: e.id };
          })
        )
      : Promise.resolve(null);

    const [heroAsset, enemyAssets] = await Promise.all([heroLoadPromise, enemyLoadPromises]);

    // Abort silently if a newer sync started or we left the combat plate while awaiting
    if (syncSeq !== this.actorSyncSeq || this.currentDef?.kind !== 'combat') {
      return;
    }

    if (heroAsset) {
      const [heroManifest, heroTex] = heroAsset;
      if (this.heroRig) {
        this.combatGroup.remove(this.heroRig.root);
        this.heroRig.dispose();
      }
      this.heroRig = this.createActorRig(heroClass, heroTex, heroManifest, slots.hero, 7, true, 0.68);
    }

    if (enemyAssets) {
      const reusedSet = new Set<CombatActorRig>();
      const nextRigs: CombatActorRig[] = [];

      for (const item of enemyAssets) {
        if (item.kind === 'reuse') {
          reusedSet.add(item.rig);
          nextRigs.push(item.rig);
        } else {
          const slot = slots.enemies[item.idx] ?? slots.enemies[0];
          const rig = this.createActorRig(
            item.id,
            item.tex,
            item.manifest,
            slot,
            6 - item.idx * 0.1,
            false,
            0.52 - item.idx * 0.06
          );
          nextRigs.push(rig);
        }
      }

      // Dispose only replaced/removed enemy rigs after the new rigs are live
      for (let i = 0; i < this.enemyRigs.length; i++) {
        const oldRig = this.enemyRigs[i];
        if (!reusedSet.has(oldRig)) {
          this.combatGroup.remove(oldRig.root);
          oldRig.dispose();
        }
      }
      this.enemyRigs = nextRigs;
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
    const isSeaBattle = isBattle && (this.currentPlateId === 'sea_battle' || runtimeState.battle.plateId === 'sea_battle');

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
    const tintStrength = this.currentDef?.kind === 'interior' ? 0.22 : 0.72;
    const dayTintU = this.plateMat.uniforms.uDayTint.value as THREE.Vector3;
    dayTintU.set(
      1.0 + (sample.plateTintRgb[0] - 1.0) * tintStrength,
      1.0 + (sample.plateTintRgb[1] - 1.0) * tintStrength,
      1.0 + (sample.plateTintRgb[2] - 1.0) * tintStrength
    );
    this.plateMat.uniforms.uRainIntensity.value = sample.rainIntensity;

    this.combatGroup.visible = isBattle;

    // Subtle mouse parallax (±1.5% drift)
    const targetPx = (0.5 - this.pointerNormX) * 0.42;
    const targetPy = (this.pointerNormY - 0.5) * 0.24;
    this.parallaxX += (targetPx - this.parallaxX) * Math.min(1, dt * 4.5);
    this.parallaxY += (targetPy - this.parallaxY) * Math.min(1, dt * 4.5);

    if (isBattle) {
      const b = runtimeState.battle;
      if (b.zoomPulse > 0) {
        b.zoomPulse = Math.max(0, b.zoomPulse - dt * 2.2);
      }
      if (this.currentDef?.kind === 'combat') {
        void this.syncCombatActors(false);
      }

      // Dynamic Franco-Belgian BD battle camera (lateral tracking, counter/ultimate zooms, sea swell)
      const camTarget = computeBattleCameraTransform(
        null,
        b.cinematic,
        b.zoomPulse,
        b.seaSwellPhase,
        isSeaBattle
      );
      const camSmooth = Math.min(1, dt * 9.5);
      this.camOffsetX += (camTarget.offsetX - this.camOffsetX) * camSmooth;
      this.camOffsetY += (camTarget.offsetY - this.camOffsetY) * camSmooth;
      this.camZoom += (camTarget.zoom - this.camZoom) * camSmooth;
      this.camTilt += (camTarget.tiltRad - this.camTilt) * camSmooth;
      this.camLookX += (camTarget.lookAtX - this.camLookX) * camSmooth;
      this.camLookY += (camTarget.lookAtY - this.camLookY) * camSmooth;

      // Subtle camera punch/shake integration
      const shakeAmt = Math.min(0.42, runtimeState.camera.shake * 0.28);
      const shakeX = shakeAmt > 0.004 ? Math.sin(elapsedSec * 78.0) * shakeAmt : 0;
      const shakeY = shakeAmt > 0.004 ? Math.cos(elapsedSec * 92.0) * shakeAmt * 0.65 : 0;
      if (runtimeState.camera.shake > 0) {
        runtimeState.camera.shake = Math.max(0, runtimeState.camera.shake - dt * 2.6);
      }

      this.camera.position.set(
        this.parallaxX * 0.22 + this.camOffsetX + shakeX,
        this.parallaxY * 0.18 + this.camOffsetY + shakeY,
        15.6 / this.camZoom
      );
      this.camera.lookAt(
        this.parallaxX * 0.08 + this.camLookX,
        this.parallaxY * 0.06 + this.camLookY,
        0
      );
      // Apply Dutch angle / sea roll AFTER lookAt so rotation.z is preserved!
      this.camera.rotation.z += this.camTilt;

      // Publish live BD post-pass overlay metadata for BdPostPass (zero store coupling in BdPostPass!)
      const postOverlay: BdBattlePostOverlay = {
        impactFlash: b.impactFrameTimer > 0 ? Math.min(1, b.impactFrameTimer / 0.09) : 0,
        impactTone: (b.impactFrameTone || 'gold') as BdImpactTone,
        telegraphTone: (b.telegraphTone || 'none') as BdTelegraphTone,
        telegraphProgress: b.telegraphProgress,
        speedLines: camTarget.speedLines,
      };
      this.scene.userData.bdPostBattle = postOverlay;

      // Update pitching ship deck (on `sea_battle`), actor rigs, VFX pool & foreground telegraphs
      this.updateCombatStage(dt, elapsedSec, isSeaBattle);
    } else {
      this.scene.userData.bdPostBattle = undefined;
      this.seaDeckGroup.visible = false;
      this.telegraphGroup.visible = false;

      const zoomMult =
        this.currentDef?.kind === 'ritual' ? 1.03 + Math.sin(elapsedSec * 0.9) * 0.015 : 1.0;
      this.camera.position.set(this.parallaxX * 0.45, this.parallaxY * 0.35, 15.6 / zoomMult);
      this.camera.rotation.set(0, 0, 0);
      this.camera.lookAt(this.parallaxX * 0.12, this.parallaxY * 0.08, 0);
    }

    // Hotspot glow lines (non-combat plates)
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
  }

  private updateSeaDeckAndSpray(
    dt: number,
    elapsedSec: number,
    isSeaBattle: boolean
  ): { deckOffsetX: number; deckOffsetY: number; deckRollRad: number } {
    if (!isSeaBattle) {
      this.seaDeckGroup.visible = false;
      return { deckOffsetX: 0, deckOffsetY: 0, deckRollRad: 0 };
    }

    const store = useGameStore.getState();
    const b = runtimeState.battle;
    const tier: SeaBoatTier = b.seaBoatTier ?? 'barque';
    this.ensureSeaDeckTierTexture(tier);
    this.seaDeckGroup.visible = true;

    const swell = b.seaSwellPhase;
    const deckRollRad =
      Math.sin(swell) * 0.052 + Math.sin(swell * 2.15 + 0.7) * 0.014;
    const deckOffsetY =
      Math.sin(swell - 0.58) * 0.22 + Math.cos(swell * 1.9) * 0.05;
    const deckOffsetX = Math.cos(swell * 0.5) * 0.09;

    this.seaDeckMesh.position.set(-4.35 + deckOffsetX, -3.15 + deckOffsetY, 0.34);
    this.seaDeckMesh.rotation.z = deckRollRad;

    const sprayIntensity = Math.max(
      0.15,
      Math.min(1.0, (b.seaSprayIntensity ?? 0.4) + (store.battle.seaFogActive ? 0.25 : 0))
    );

    // Animated Atlantic sea spray droplets sweeping across bow & chop
    for (let i = 0; i < this.seaSpraySlots.length; i++) {
      const s = this.seaSpraySlots[i];
      const cycle = ((elapsedSec * (0.55 + sprayIntensity * 0.45) + s.phase) % 2.4) / 2.4;
      const sx = -2.2 + cycle * s.speedX * 3.4 - (i % 3) * 1.6;
      const arc = Math.sin(cycle * Math.PI) * (0.65 + sprayIntensity * 0.55);
      const sy = s.baseY + arc + deckOffsetY * 0.5;
      s.mesh.position.set(sx, sy, 0.74);
      s.mesh.rotation.z = cycle * 1.6 + s.phase;
      const sc = s.scale * (0.65 + cycle * 0.85);
      s.mesh.scale.set(sc, sc, 1);
      s.mat.opacity = Math.sin(cycle * Math.PI) * (0.28 + sprayIntensity * 0.42);
    }

    // Sweeping Atlantic sea mist ribbons
    const fogBoost = store.battle.seaFogActive ? 0.26 : 0.0;
    for (let i = 0; i < this.seaMistSlots.length; i++) {
      const m = this.seaMistSlots[i];
      const drift = (((elapsedSec * m.speed + m.phase) % 18.0) - 9.0);
      m.mesh.position.set(-drift, m.baseY + Math.sin(elapsedSec * 0.8 + m.phase) * 0.16, 0.36);
      m.mat.opacity = Math.min(0.46, (0.14 + sprayIntensity * 0.14 + fogBoost));
    }

    void dt;
    return { deckOffsetX, deckOffsetY, deckRollRad };
  }

  private updateStageTelegraph(elapsedSec: number): void {
    const b = runtimeState.battle;
    const tone = b.telegraphTone;
    if (!tone || tone === 'none') {
      this.telegraphGroup.visible = false;
      return;
    }

    const enemyRig = this.enemyRigs[b.telegraphEnemyIndex] ?? this.enemyRigs[0];
    if (!enemyRig) {
      this.telegraphGroup.visible = false;
      return;
    }

    // Swap crisp pre-generated texture only when tone changes
    if (tone !== this.currentTelegraphTexKind) {
      this.currentTelegraphTexKind = tone;
      const tex =
        tone === 'crimson'
          ? this.telegraphTexCrimson
          : tone === 'cyan'
            ? this.telegraphTexCyan
            : this.telegraphTexGold;
      this.telegraphCoreMat.map = tex;
      this.telegraphOuterMat.map = tex;
      this.telegraphCoreMat.needsUpdate = true;
      this.telegraphOuterMat.needsUpdate = true;
    }

    const anchor = enemyRig.getWorldAnchor();
    const prog = Math.max(0, Math.min(1, b.telegraphProgress));
    const jitter =
      tone === 'crimson'
        ? Math.sin(elapsedSec * 52.0) * 0.06 * prog
        : 0;

    this.telegraphGroup.visible = true;
    this.telegraphGroup.position.set(anchor.x + jitter, anchor.centerY + 0.08, 1.35);

    // Core inner threat crest pulses & locks as impact nears
    const corePulse = 0.88 + Math.sin(elapsedSec * (tone === 'crimson' ? 18 : 11)) * 0.07 + prog * 0.16;
    this.telegraphCoreMesh.scale.setScalar(corePulse);
    this.telegraphCoreMesh.rotation.z =
      tone === 'cyan'
        ? elapsedSec * 2.1
        : tone === 'crimson'
          ? Math.sin(elapsedSec * 16.0) * 0.14
          : Math.sin(elapsedSec * 4.5) * 0.06;
    this.telegraphCoreMat.opacity = 0.72 + prog * 0.28;

    // Contracting timing halo ring (shrinks cleanly from 2.25 -> 0.88 across telegraphProgress)
    const contractScale = 2.25 - prog * 1.37;
    this.telegraphOuterMesh.scale.setScalar(contractScale);
    this.telegraphOuterMesh.rotation.z =
      tone === 'cyan' ? -elapsedSec * 1.6 : tone === 'crimson' ? -prog * 0.75 : prog * 0.4;
    this.telegraphOuterMat.opacity = 0.32 + prog * 0.65;
  }

  private updateCombatStage(dt: number, elapsedSec: number, isSeaBattle: boolean): void {
    const store = useGameStore.getState();
    const b = runtimeState.battle;
    const cin = b.cinematic;

    const deckMotion = this.updateSeaDeckAndSpray(dt, elapsedSec, isSeaBattle);

    // 1. Hero multi-frame procedural rig
    if (this.heroRig) {
      const pose = b.heroPose || 'idle';
      const heroAnimId = resolveHeroRigAnimId(
        pose,
        cin.kind,
        cin.subPhase,
        cin.phaseProgress,
        store.hp <= 0
      );
      this.heroRig.update({
        animId: heroAnimId,
        cinFwd: cin.heroOffsetFwd,
        cinJumpY: cin.heroJumpY,
        hitFlash: runtimeState.player.hitFlash,
        isDead: store.hp <= 0,
        postureAuraColor: b.postureAuraColor,
        postureId: b.activePostureId,
        deckOffsetX: deckMotion.deckOffsetX,
        deckOffsetY: deckMotion.deckOffsetY,
        deckRollRad: deckMotion.deckRollRad,
        dt,
        elapsedSec,
      });

      const heroAnchor = this.heroRig.getWorldAnchor();
      if (pose === 'parry') {
        this.parryRing.visible = true;
        this.parryRing.position.set(heroAnchor.x + 0.92, heroAnchor.y + 1.62, 0.92);
        this.parryRing.rotation.z = elapsedSec * 1.55;
        const auraPulse = 0.94 + Math.sin(elapsedSec * 9.5) * 0.06;
        this.parryRing.scale.setScalar(auraPulse);
        this.parryRingMat.opacity = 0.82 + Math.sin(elapsedSec * 7.0) * 0.12;
      } else {
        this.parryRing.visible = false;
      }
    }

    // 2. Enemy multi-frame procedural rigs (1..3)
    const enemyAnchors: Array<{ x: number; y: number; centerY: number; alive: boolean }> = [];
    for (let i = 0; i < this.enemyRigs.length; i++) {
      const rig = this.enemyRigs[i];
      const st = store.battle.enemies[i];
      const isDead = Boolean(st && !st.alive);
      const pose = isDead ? 'death' : (b.enemyPoses[i] || 'idle');
      const isActiveEnemy = i === b.activeEnemyIndex;
      const cinFwd = isActiveEnemy ? cin.enemyLungeFwd : 0;
      const hitFlash = st ? st.hitFlash : 0;
      const isChargingSpell = Boolean(st && (st.chargingSpellTurns ?? 0) > 0);
      const enemyAnimId = resolveEnemyRigAnimId(
        pose,
        isDead,
        Boolean(st?.broken),
        isChargingSpell,
        isActiveEnemy,
        cin.kind,
        cin.subPhase
      );

      rig.setVisible(Boolean(st));
      rig.update({
        animId: enemyAnimId,
        cinFwd,
        cinJumpY: 0,
        hitFlash,
        isDead,
        isBroken: Boolean(st?.broken),
        dt,
        elapsedSec,
      });

      const a = rig.getWorldAnchor();
      enemyAnchors.push({ x: a.x, y: a.y, centerY: a.centerY, alive: Boolean(st?.alive) });
    }

    // 3. Drain & step pooled BD Combat VFX system (renderOrder <= 9.6)
    const heroAnchor = this.heroRig?.getWorldAnchor();
    const stageAnchors: CombatVfxStageAnchors = {
      hero: heroAnchor
        ? { x: heroAnchor.x, y: heroAnchor.y, centerY: heroAnchor.centerY, alive: store.hp > 0 }
        : { x: -4.1, y: -2.6, centerY: -0.9, alive: true },
      enemies: enemyAnchors,
      stageCenter: { x: 0.4, y: -0.4 },
    };
    this.vfxSystem.update(dt, stageAnchors);

    // 4. Foreground 2.5D stage telegraph rings (renderOrder 14.2..14.5 -> strictly above VFX!)
    this.updateStageTelegraph(elapsedSec);

    // 5. Legacy slash smear fallback (harmless accent when triggered independently)
    if (b.slashVfx.active && b.slashVfx.timer > 0) {
      b.slashVfx.timer = Math.max(0, b.slashVfx.timer - dt);
      const targetRig = this.enemyRigs[b.slashVfx.targetIndex] ?? this.enemyRigs[0];
      if (targetRig) {
        const ta = targetRig.getWorldAnchor();
        const life = Math.min(1, b.slashVfx.timer / 0.22);
        this.slashMesh.visible = true;
        this.slashMesh.position.set(ta.x - 0.15, ta.centerY, 0.94);
        this.slashMesh.rotation.z = -0.35 + (1 - life) * 1.2;
        this.slashMesh.scale.setScalar(1.3 + (1 - life) * 0.72);
        this.slashMat.color.set(b.slashVfx.color || '#5bf2eb');
        this.slashMat.opacity = life * 0.75;
      }
      if (b.slashVfx.timer <= 0) b.slashVfx.active = false;
    } else {
      this.slashMesh.visible = false;
    }
  }

  public dispose(): void {
    this.clearCombatActors();
    this.vfxSystem.dispose();
    for (const tex of this.seaDeckTextures.values()) {
      tex.dispose();
    }
    this.seaDeckTextures.clear();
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
