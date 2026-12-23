import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getWalkableHeight } from '../config/crozonWorld';
import {
  createBdToonMaterial,
  createInkOutlineMaterial,
} from '../engine/shaders/bdMaterials';
import {
  BattleCinematicKind,
  BattleCinematicSubPhase,
  runtimeState,
  useGameStore,
} from '../state/gameStore';

// =============================================================================
// SHARED BATTLE STAGE CONSTANTS & CINEMATIC CONTRACT
// =============================================================================

const BATTLE_HALF_SPAN = 3.4;
const BATTLE_ENEMY_LATERAL = 1.4;

type SkillSlot =
  | 'none'
  | 'brise-menhir'
  | 'egide-granit'
  | 'estoc-ecume'
  | 'harpon-abysses'
  | 'gwerz-dissonance'
  | 'chant-apaisement'
  | 'marque-annwn'
  | 'etreinte-ronces'
  | 'seisme-alignements'
  | 'vague-iroise'
  | 'requiem-ys'
  | 'moisson-seuil';

const SPARK_COUNT = 24;
const WISP_COUNT = 12;
const PARRY_RAY_COUNT = 16;
const SPIRE_COUNT = 10;
const DEBRIS_COUNT = 16;
const LIGHTNING_BOLTS = 10;
const LIGHTNING_SEGS = 6;
const MONOLITH_COUNT = 6;
const MONOLITH_MOTE_COUNT = 12;
const SPRAY_COUNT = 36;
const CHAIN_COUNT = 18;
const ACOUSTIC_PILLAR_COUNT = 12;
const EMBER_COUNT = 24;
const ANNWN_WISP_COUNT = 8;
const BRIAR_PER_ENEMY = 7;
const BRIAR_TOTAL = BRIAR_PER_ENEMY * 2;
const BRIAR_TUBULAR_SEGS = 34;
const BRIAR_RADIAL_SEGS = 6;
const ECTO_COUNT = 20;
const ALIGN_OBELISK_COUNT = 8;
const ALIGN_DEBRIS_COUNT = 16;
const REQUIEM_PILLAR_COUNT = 6;
const REQUIEM_SHARD_COUNT = 14;
const MOISSON_WISP_COUNT = 12;
const WEAPON_TRAIL_SLOTS = 20;

const SPARK_INDICES = Array.from({ length: SPARK_COUNT }, (_, i) => i);
const WISP_INDICES = Array.from({ length: WISP_COUNT }, (_, i) => i);
const PARRY_RAY_INDICES = Array.from({ length: PARRY_RAY_COUNT }, (_, i) => i);
const SPIRE_INDICES = Array.from({ length: SPIRE_COUNT }, (_, i) => i);
const DEBRIS_INDICES = Array.from({ length: DEBRIS_COUNT }, (_, i) => i);
const MONOLITH_INDICES = Array.from({ length: MONOLITH_COUNT }, (_, i) => i);
const MONOLITH_MOTE_INDICES = Array.from({ length: MONOLITH_MOTE_COUNT }, (_, i) => i);
const SPRAY_INDICES = Array.from({ length: SPRAY_COUNT }, (_, i) => i);
const CHAIN_INDICES = Array.from({ length: CHAIN_COUNT }, (_, i) => i);
const ACOUSTIC_PILLAR_INDICES = Array.from({ length: ACOUSTIC_PILLAR_COUNT }, (_, i) => i);
const EMBER_INDICES = Array.from({ length: EMBER_COUNT }, (_, i) => i);
const ANNWN_WISP_INDICES = Array.from({ length: ANNWN_WISP_COUNT }, (_, i) => i);
const BRIAR_INDICES = Array.from({ length: BRIAR_TOTAL }, (_, i) => i);
const ECTO_INDICES = Array.from({ length: ECTO_COUNT }, (_, i) => i);
const ALIGN_OBELISK_INDICES = Array.from({ length: ALIGN_OBELISK_COUNT }, (_, i) => i);
const ALIGN_DEBRIS_INDICES = Array.from({ length: ALIGN_DEBRIS_COUNT }, (_, i) => i);
const REQUIEM_PILLAR_INDICES = Array.from({ length: REQUIEM_PILLAR_COUNT }, (_, i) => i);
const REQUIEM_SHARD_INDICES = Array.from({ length: REQUIEM_SHARD_COUNT }, (_, i) => i);
const MOISSON_WISP_INDICES = Array.from({ length: MOISSON_WISP_COUNT }, (_, i) => i);

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const FWD_AXIS = new THREE.Vector3(0, 0, 1);

const ESTOC_ROLLS = [0.74, -0.74, 0.02] as const;
const ESTOC_THRESHOLDS = [0.0, 0.18, 0.36] as const;
const ESTOC_Y_OFFSETS = [0.16, 0.12, -0.06] as const;

const GWERZ_RADII = [5.4, 6.6, 7.8] as const;
const GWERZ_TILTS_X = [-Math.PI * 0.5, -Math.PI * 0.5 + 0.46, -Math.PI * 0.5 - 0.52] as const;
const GWERZ_TILTS_Z = [0, -0.32, 0.38] as const;
const GWERZ_SPINS = [1.45, -1.85, 1.15] as const;

// =============================================================================
// ZERO-ALLOCATION MATH & DETERMINISTIC HELPERS
// =============================================================================

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function easeOutCubic(t: number): number {
  const c = 1 - clamp01(t);
  return 1 - c * c * c;
}

function easeOutBack(t: number): number {
  const c = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const d = c - 1;
  return 1 + c3 * d * d * d + c1 * d * d;
}

function createPrng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Zero-allocation skill ID normalizer supporting both exact hyphenated classes.ts IDs
 * and underscored aliases.
 */
function resolveSkillSlot(skillId: string): SkillSlot {
  switch (skillId) {
    case 'brise-menhir':
    case 'brise_menhir':
      return 'brise-menhir';
    case 'egide-granit':
    case 'egide_granit':
      return 'egide-granit';
    case 'estoc-ecume':
    case 'estoc_ecume':
      return 'estoc-ecume';
    case 'harpon-abysses':
    case 'harpon_abysses':
      return 'harpon-abysses';
    case 'gwerz-dissonance':
    case 'gwerz_dissonance':
      return 'gwerz-dissonance';
    case 'chant-apaisement':
    case 'chant_apaisement':
      return 'chant-apaisement';
    case 'marque-annwn':
    case 'marque_annwn':
      return 'marque-annwn';
    case 'etreinte-ronces':
    case 'etreinte_ronces':
      return 'etreinte-ronces';
    case 'seisme-alignements':
    case 'seisme_alignements':
      return 'seisme-alignements';
    case 'vague-iroise':
    case 'vague_iroise':
      return 'vague-iroise';
    case 'requiem-ys':
    case 'requiem_ys':
      return 'requiem-ys';
    case 'moisson-seuil':
    case 'moisson_seuil':
      return 'moisson-seuil';
    default:
      return 'none';
  }
}

// =============================================================================
// PROCEDURAL FRANCO-BELGIAN INK & RUNE CANVAS TEXTURES
// =============================================================================

function makeFallbackPixel(r: number, g: number, b: number, a = 255): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

/**
 * High-contrast dark-fantasy Celtic Annwn / Triskell / Ogham carved ritual seal.
 */
function createCelticSigilTexture(): THREE.Texture {
  if (typeof document === 'undefined') return makeFallbackPixel(120, 240, 230, 255);

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;
    ctx.clearRect(0, 0, size, size);

    // Subtle dark-teal ink wash aura disc
    const bg = ctx.createRadialGradient(cx, cy, 24, cx, cy, 246);
    bg.addColorStop(0.0, 'rgba(18, 62, 64, 0.44)');
    bg.addColorStop(0.55, 'rgba(11, 32, 36, 0.34)');
    bg.addColorStop(0.84, 'rgba(8, 16, 20, 0.52)');
    bg.addColorStop(0.95, 'rgba(92, 238, 224, 0.14)');
    bg.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, cy, 248, 0, Math.PI * 2);
    ctx.fill();

    // Heavy ink ring borders + razor glowing bone-cyan etched rings
    const drawEtchedCircle = (r: number, inkW: number, glowW: number) => {
      ctx.strokeStyle = 'rgba(7, 13, 16, 0.94)';
      ctx.lineWidth = inkW;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#9cfef2';
      ctx.lineWidth = glowW;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    };

    drawEtchedCircle(232, 14, 4.2);
    drawEtchedCircle(190, 10, 3.0);
    drawEtchedCircle(138, 8, 2.4);
    drawEtchedCircle(54, 7, 2.2);

    // 24 radial Ogham score notches around the outer band
    ctx.lineCap = 'round';
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const r0 = 194;
      const r1 = i % 3 === 0 ? 228 : 216;

      ctx.strokeStyle = 'rgba(8, 12, 16, 0.9)';
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.moveTo(cx + cos * r0, cy + sin * r0);
      ctx.lineTo(cx + cos * r1, cy + sin * r1);
      ctx.stroke();

      ctx.strokeStyle = i % 3 === 0 ? '#e4fffb' : '#6af0df';
      ctx.lineWidth = i % 3 === 0 ? 3.2 : 2.1;
      ctx.beginPath();
      ctx.moveTo(cx + cos * r0, cy + sin * r0);
      ctx.lineTo(cx + cos * r1, cy + sin * r1);
      ctx.stroke();
    }

    // 8 Breton angular rune glyphs in the middle ring
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
      ctx.save();
      ctx.translate(cx + Math.cos(ang) * 164, cy + Math.sin(ang) * 164);
      ctx.rotate(ang + Math.PI * 0.5);
      ctx.strokeStyle = 'rgba(7, 12, 15, 0.9)';
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(0, 16);
      ctx.moveTo(-10, -8);
      ctx.lineTo(10, 4);
      ctx.moveTo(10, -8);
      ctx.lineTo(-8, 10);
      ctx.stroke();

      ctx.strokeStyle = '#c8fff7';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.restore();
    }

    // Central triple Celtic Triskell interlocking spirals
    for (let arm = 0; arm < 3; arm++) {
      const baseAng = (arm / 3) * Math.PI * 2 - Math.PI * 0.5;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(baseAng);

      // Draw spiral arm (ink shadow first, then luminous bone-cyan core)
      for (let pass = 0; pass < 2; pass++) {
        ctx.strokeStyle = pass === 0 ? 'rgba(6, 12, 15, 0.92)' : '#b4fff4';
        ctx.lineWidth = pass === 0 ? 12 : 4.5;
        ctx.beginPath();
        for (let s = 0; s <= 44; s++) {
          const u = s / 44;
          const r = 10 + u * 114;
          const theta = u * 2.55;
          const sx = Math.cos(theta) * r * 0.62 + Math.sin(u * Math.PI) * 28;
          const sy = -r * 0.92 + Math.sin(theta * 1.4) * 18;
          if (s === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }

      // Tight spiral curl at arm tip
      ctx.strokeStyle = '#e8fffb';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(16, -96, 16, 0, Math.PI * 1.65);
      ctx.stroke();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Intricate golden-silver & cyan Celtic Ogham harmonic stave ring texture
 * for Gwerz de Dissonance and Chant d'Apaisement.
 */
function createHarmonicRingTexture(): THREE.Texture {
  if (typeof document === 'undefined') return makeFallbackPixel(240, 200, 110, 255);

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;
    ctx.clearRect(0, 0, size, size);

    // Annular luminous wash
    const grad = ctx.createRadialGradient(cx, cy, 130, cx, cy, 248);
    grad.addColorStop(0.0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.28, 'rgba(130, 240, 224, 0.08)');
    grad.addColorStop(0.55, 'rgba(242, 198, 96, 0.24)');
    grad.addColorStop(0.86, 'rgba(255, 242, 196, 0.32)');
    grad.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 248, 0, Math.PI * 2);
    ctx.fill();

    // Musical stave concentric lines
    const radii = [166, 180, 194, 210, 226, 238];
    for (let i = 0; i < radii.length; i++) {
      ctx.strokeStyle = i === 0 || i === radii.length - 1 ? '#fff1bd' : 'rgba(235, 194, 102, 0.72)';
      ctx.lineWidth = i === 0 || i === radii.length - 1 ? 3.5 : 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, radii[i], 0, Math.PI * 2);
      ctx.stroke();
    }

    // Harmonic oscillating wave woven around the stave
    ctx.strokeStyle = '#9efcf0';
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    const steps = 180;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const r = 202 + Math.sin(a * 12) * 16 + Math.cos(a * 24) * 5;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();

    // 36 calligraphic Ogham & chime ticks with fine ink shadows
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const len = i % 3 === 0 ? 34 : 18;
      const r0 = 202 - len * 0.5;
      const r1 = 202 + len * 0.5;
      ctx.strokeStyle = 'rgba(12, 15, 20, 0.78)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();

      ctx.strokeStyle = i % 3 === 0 ? '#fff6d4' : '#f2c35c';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // 6 Triskell accent medallions along the ring
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const mx = cx + Math.cos(a) * 202;
      const my = cy + Math.sin(a) * 202;
      ctx.fillStyle = '#0d1317';
      ctx.beginPath();
      ctx.arc(mx, my, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffe99c';
      ctx.lineWidth = 2.8;
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Dynamic comic ink-brush weapon slash ribbon texture:
 * crisp bright leading arc + charcoal ink cross-strokes & bristle wisps.
 */
function createSlashRibbonTexture(): THREE.Texture {
  if (typeof document === 'undefined') return makeFallbackPixel(255, 255, 255, 255);

  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rand = createPrng(13379);
    ctx.clearRect(0, 0, w, h);

    // Tapered body mask (v=1 is outer razor edge, v=0 is inner fading tail)
    const bodyGrad = ctx.createLinearGradient(0, h, 0, 0);
    bodyGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
    bodyGrad.addColorStop(0.24, 'rgba(180,210,220,0.28)');
    bodyGrad.addColorStop(0.62, 'rgba(240,250,255,0.82)');
    bodyGrad.addColorStop(0.84, 'rgba(255,255,255,1.0)');
    bodyGrad.addColorStop(0.96, 'rgba(255,255,255,0.92)');
    bodyGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = bodyGrad;
    ctx.fillRect(0, 0, w, h);

    // Dynamic horizontal speed-brush bristle streaks
    for (let i = 0; i < 48; i++) {
      const y = h * (0.12 + rand() * 0.78);
      const x0 = rand() * w * 0.35;
      const len = w * (0.28 + rand() * 0.58);
      const isInk = rand() > 0.45;
      ctx.strokeStyle = isInk
        ? `rgba(12, 16, 22, ${0.32 + rand() * 0.48})`
        : `rgba(255, 255, 255, ${0.42 + rand() * 0.52})`;
      ctx.lineWidth = 1.4 + rand() * 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(Math.min(w, x0 + len), y + (rand() - 0.5) * 10);
      ctx.stroke();
    }

    // Taper alpha smoothly at both ends (x = 0 and x = w)
    ctx.globalCompositeOperation = 'destination-in';
    const horizGrad = ctx.createLinearGradient(0, 0, w, 0);
    horizGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
    horizGrad.addColorStop(0.14, 'rgba(255,255,255,0.88)');
    horizGrad.addColorStop(0.55, 'rgba(255,255,255,1.0)');
    horizGrad.addColorStop(0.90, 'rgba(255,255,255,0.92)');
    horizGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = horizGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Carved Breton granite monolith texture with dark ink cracks, damp olive moss,
 * and recessed vertical Celtic runes for Egide de Granit & Brise-Menhir.
 */
function createRuneSlabTexture(): THREE.Texture {
  if (typeof document === 'undefined') return makeFallbackPixel(88, 96, 98, 255);

  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rand = createPrng(51729);
    ctx.fillStyle = '#5c6668';
    ctx.fillRect(0, 0, w, h);

    // Striated wet granite blocks & moss patches
    for (let i = 0; i < 60; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const rw = 16 + rand() * 48;
      const rh = 12 + rand() * 44;
      ctx.fillStyle =
        rand() > 0.55 ? 'rgba(42, 50, 54, 0.34)' : 'rgba(136, 146, 142, 0.24)';
      ctx.fillRect(x, y, rw, rh);
    }

    // Damp coastal moss patches along stone edges
    for (let i = 0; i < 34; i++) {
      const mx = rand() > 0.5 ? rand() * 58 : w - rand() * 58;
      const my = rand() * h;
      ctx.fillStyle = 'rgba(66, 86, 52, 0.42)';
      ctx.beginPath();
      ctx.ellipse(mx, my, 12 + rand() * 20, 8 + rand() * 14, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine pen-and-ink stone hatching & fissures
    ctx.strokeStyle = 'rgba(12, 16, 20, 0.65)';
    ctx.lineWidth = 2.0;
    for (let i = 0; i < 18; i++) {
      let cx = rand() * w;
      let cy = rand() * h;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 5; s++) {
        cx += (rand() - 0.5) * 32;
        cy += 18 + rand() * 26;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }

    // Carved inner shield border frame
    ctx.strokeStyle = '#0e1418';
    ctx.lineWidth = 10;
    ctx.strokeRect(22, 34, w - 44, h - 68);
    ctx.strokeStyle = '#d4aa54';
    ctx.lineWidth = 3.2;
    ctx.strokeRect(26, 38, w - 52, h - 76);

    // Central carved Ogham & Celtic diamond rune spine
    const midX = w * 0.5;
    ctx.strokeStyle = '#0a1014';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(midX, 72);
    ctx.lineTo(midX, h - 72);
    ctx.stroke();

    ctx.strokeStyle = '#7bf7eb';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(midX, 74);
    ctx.lineTo(midX, h - 74);
    ctx.stroke();

    // Etched Celtic rune diamonds + crossbars
    const runeYs = [122, 204, 286, 368, 434];
    for (let i = 0; i < runeYs.length; i++) {
      const ry = runeYs[i];
      ctx.strokeStyle = '#0b1014';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(midX, ry - 26);
      ctx.lineTo(midX + 28, ry);
      ctx.lineTo(midX, ry + 26);
      ctx.lineTo(midX - 28, ry);
      ctx.closePath();
      ctx.stroke();

      ctx.strokeStyle = i % 2 === 0 ? '#ffe18c' : '#80fff2';
      ctx.lineWidth = 3.6;
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// =============================================================================
// SCULPTED PROCEDURAL 3D GEOMETRIES (ALL PRE-ALLOCATED IN USEMEMO)
// =============================================================================

/**
 * Wide tapered 3D curved crescent weapon slash ribbon geometry.
 * U runs 0..1 along sweep arc; V runs 0 (inner trailing) .. 1 (outer razor blade edge).
 */
function buildCrescentSlashGeometry(
  innerR: number,
  outerR: number,
  arcAngle: number,
  segments = 36
): THREE.BufferGeometry {
  const vertCount = (segments + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const angle = (u - 0.5) * arcAngle;
    const taper = Math.pow(Math.sin(u * Math.PI), 0.62);
    const localWidth = (outerR - innerR) * taper;
    const rOut = outerR;
    const rIn = Math.max(0.15, outerR - localWidth);
    const archY = Math.sin(u * Math.PI) * 0.22;

    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    // Inner vertex (v = 0)
    const idx0 = i * 2;
    positions[idx0 * 3] = sin * rIn;
    positions[idx0 * 3 + 1] = archY * 0.45;
    positions[idx0 * 3 + 2] = cos * rIn;
    uvs[idx0 * 2] = u;
    uvs[idx0 * 2 + 1] = 0;

    // Outer razor edge vertex (v = 1)
    const idx1 = i * 2 + 1;
    positions[idx1 * 3] = sin * rOut;
    positions[idx1 * 3 + 1] = archY;
    positions[idx1 * 3 + 2] = cos * rOut;
    uvs[idx1 * 2] = u;
    uvs[idx1 * 2 + 1] = 1;

    if (i < segments) {
      const a = idx0;
      const b = idx1;
      const c = idx0 + 2;
      const d = idx1 + 2;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Faceted jagged Breton granite spire for Brise-Menhir eruption (origin at base y=0).
 */
function buildJaggedSpireGeometry(seed: number, height: number, baseR: number): THREE.BufferGeometry {
  const rand = createPrng(seed);
  const geo = new THREE.CylinderGeometry(baseR * 0.08, baseR, height, 5, 4, false);
  geo.translate(0, height * 0.5, 0);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const hRatio = clamp01(y / height);
    const radialScale = 1 + (rand() - 0.5) * 0.34 * (1 - hRatio * 0.45);
    // Subtle jagged lean & rock step shelf
    const leanX = hRatio * hRatio * (rand() - 0.5) * 0.22;
    const leanZ = hRatio * hRatio * (rand() - 0.5) * 0.22;
    pos.setXYZ(i, x * radialScale + leanX, y, z * radialScale + leanZ);
  }
  pos.needsUpdate = true;

  // Non-indexed for sharp Franco-Belgian faceted rock planes
  const flatGeo = geo.index ? geo.toNonIndexed() : geo.clone();
  geo.dispose();
  flatGeo.computeVertexNormals();
  return flatGeo;
}

/**
 * Tall carved chamfered granite monolith shield slab for Égide de Granit (origin at base y=0).
 */
function buildMonolithSlabGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.34, 0.0);
  shape.lineTo(0.34, 0.0);
  shape.lineTo(0.41, 0.35);
  shape.lineTo(0.39, 1.65);
  shape.lineTo(0.20, 2.08);
  shape.lineTo(0.0, 2.24);
  shape.lineTo(-0.20, 2.08);
  shape.lineTo(-0.39, 1.65);
  shape.lineTo(-0.41, 0.35);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.18,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.09);

  // Normalize UVs cleanly into 0..1 so runeSlabTexture maps centered on the shield face
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) + 0.45) / 0.9;
    const v = pos.getY(i) / 2.28;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sinuous dark thorny twisted briar vine TubeGeometry with tapered thorn tip.
 * Supports smooth zero-allocation progressive growth via `geo.setDrawRange(0, count)`.
 */
interface BriarVineGeoData {
  geo: THREE.BufferGeometry;
  totalIndices: number;
  enemySlot: 0 | 1;
  delay: number;
  baseYaw: number;
  thornSamples: Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number; t: number }>;
}

function buildBriarVineData(
  seed: number,
  enemySlot: 0 | 1,
  vineIdx: number
): BriarVineGeoData {
  const rand = createPrng(seed);
  const startAngle = (vineIdx / BRIAR_PER_ENEMY) * Math.PI * 2 + (rand() - 0.5) * 0.45;
  const turns = 1.15 + rand() * 0.85;
  const dir = vineIdx % 2 === 0 ? 1 : -1;
  const maxHeight = 2.05 + rand() * 0.72;
  const startRadius = 0.72 + rand() * 0.52;
  const coilRadius = 0.38 + rand() * 0.28;

  const ctrlPts: THREE.Vector3[] = [];
  const ptCount = 9;
  for (let i = 0; i < ptCount; i++) {
    const u = i / (ptCount - 1);
    const angle = startAngle + dir * u * Math.PI * 2 * turns;
    const r =
      THREE.MathUtils.lerp(startRadius, coilRadius, smoothstep01(u * 1.2)) +
      Math.sin(u * Math.PI * 3 + seed) * 0.09;
    const y = -0.18 + Math.pow(u, 0.92) * maxHeight;
    ctrlPts.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
  }

  const curve = new THREE.CatmullRomCurve3(ctrlPts);
  const baseThick = 0.044 + rand() * 0.022;
  const geo = new THREE.TubeGeometry(curve, BRIAR_TUBULAR_SEGS, baseThick, BRIAR_RADIAL_SEGS, false);

  // Taper vine radius toward a sharp organic thorn point at the tip
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const centerPt = new THREE.Vector3();
  const ringStride = BRIAR_RADIAL_SEGS + 1;
  for (let seg = 0; seg <= BRIAR_TUBULAR_SEGS; seg++) {
    const u = seg / BRIAR_TUBULAR_SEGS;
    curve.getPointAt(u, centerPt);
    const gnarl = 1.0 + Math.sin(u * 19.0 + seed) * 0.16;
    const taper = (1.0 - Math.pow(u, 1.8) * 0.88) * gnarl;
    for (let r = 0; r < ringStride; r++) {
      const vIdx = seg * ringStride + r;
      if (vIdx >= posAttr.count) continue;
      const vx = posAttr.getX(vIdx);
      const vy = posAttr.getY(vIdx);
      const vz = posAttr.getZ(vIdx);
      posAttr.setXYZ(
        vIdx,
        centerPt.x + (vx - centerPt.x) * taper,
        centerPt.y + (vy - centerPt.y) * taper,
        centerPt.z + (vz - centerPt.z) * taper
      );
    }
  }
  posAttr.needsUpdate = true;
  geo.computeVertexNormals();

  // Sample 3 thorn spike mounts along each briar
  const thornSamples: BriarVineGeoData['thornSamples'] = [];
  for (let k = 0; k < 3; k++) {
    const t = 0.25 + k * 0.26 + rand() * 0.06;
    const p = curve.getPointAt(clamp01(t));
    thornSamples.push({
      x: p.x,
      y: p.y,
      z: p.z,
      rx: (rand() - 0.5) * 1.4,
      ry: Math.atan2(p.x, p.z) + (rand() - 0.5) * 0.8,
      rz: (rand() - 0.5) * 1.2,
      t,
    });
  }

  const totalIndices = geo.index ? geo.index.count : 0;
  return {
    geo,
    totalIndices,
    enemySlot,
    delay: (vineIdx % 4) * 0.055,
    baseYaw: startAngle,
    thornSamples,
  };
}

/**
 * Helical ascending cathedral ribbon geometry for Chant d'Apaisement & Lantern Heal.
 */
function buildHelixRibbonGeometry(phaseOffset: number): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const angle = phaseOffset + u * Math.PI * 3.4;
    const radius = THREE.MathUtils.lerp(1.12, 0.42, u) + Math.sin(u * Math.PI) * 0.14;
    const y = 0.08 + u * 2.75;
    pts.push(new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, 44, 0.036, 6, false);
}

/**
 * Barbed storm-forged iron harpoon spearhead geometry aligned along local +Z.
 */
function buildBarbedHarpoonHeadGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.62); // razor spear tip
  shape.lineTo(0.24, 0.04); // right barbed fluke outer edge
  shape.lineTo(0.11, -0.18); // rear barb hook
  shape.lineTo(0.06, 0.04); // inner collar notch
  shape.lineTo(0.055, -0.26); // shaft socket
  shape.lineTo(-0.055, -0.26);
  shape.lineTo(-0.06, 0.04);
  shape.lineTo(-0.11, -0.18); // left rear barb hook
  shape.lineTo(-0.24, 0.04); // left barbed fluke outer edge
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -0.03);
  // Rotate so tip points toward local +Z (flight direction)
  geo.rotateX(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

// =============================================================================
// CUSTOM SHADER MATERIALS
// =============================================================================

function createSlashRibbonShaderMaterial(map: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uProgress: { value: 0.5 },
      uOpacity: { value: 0.0 },
      uCoreColor: { value: new THREE.Color('#101920') },
      uEdgeColor: { value: new THREE.Color('#6ef7eb') },
      uHotColor: { value: new THREE.Color('#fff9e2') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uProgress;
      uniform float uOpacity;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      uniform vec3 uHotColor;

      varying vec2 vUv;

      void main() {
        vec4 tex = texture2D(uMap, vUv);
        // Sweeping front-to-back clip window driven by uProgress (0..1.35)
        float sweepFront = 1.0 - smoothstep(uProgress - 0.05, uProgress + 0.06, vUv.x);
        float sweepTail = smoothstep(uProgress - 0.92, uProgress - 0.16, vUv.x);
        float sweepMask = sweepFront * sweepTail;

        // Inked steel core -> vivid glowing edge -> white-hot razor crest
        float edgeGrad = smoothstep(0.32, 0.86, vUv.y);
        float razorHot = smoothstep(0.76, 0.96, vUv.y) * smoothstep(uProgress - 0.48, uProgress - 0.02, vUv.x);
        float inkStrike = 1.0 - smoothstep(0.20, 0.62, tex.r);

        vec3 col = mix(uCoreColor, uEdgeColor * 1.45, edgeGrad);
        col = mix(col, uCoreColor * 0.55, inkStrike * (1.0 - razorHot) * 0.65);
        col = mix(col, uHotColor * 1.95, razorHot * 0.88);

        float alpha = tex.a * sweepMask * uOpacity;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function createVortexConeShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColorA: { value: new THREE.Color('#34bfd4') },
      uColorB: { value: new THREE.Color('#e0fbff') },
      uInkColor: { value: new THREE.Color('#0c1b22') },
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
      uniform float uOpacity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform vec3 uInkColor;
      varying vec2 vUv;

      void main() {
        float spiralA = sin(vUv.x * 18.8495 + vUv.y * 16.0 + uTime * 11.0);
        float spiralB = sin(vUv.x * 31.4159 - vUv.y * 11.0 + uTime * 8.0);
        float ribbon = smoothstep(0.15, 0.92, spiralA * 0.65 + spiralB * 0.35);
        float inkStreak = smoothstep(0.45, 0.88, -spiralA * 0.7 + spiralB * 0.3);
        float endFade = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));

        vec3 col = mix(uColorA * 1.1, uColorB * 1.65, ribbon);
        col = mix(col, uInkColor, inkStreak * 0.42);
        float alpha = (0.18 + ribbon * 0.72) * endFade * uOpacity;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function createHelixRibbonShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uOpacity: { value: 0 },
      uColorA: { value: new THREE.Color('#f0a83e') },
      uColorB: { value: new THREE.Color('#fff5cf') },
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
      uniform float uProgress;
      uniform float uOpacity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec2 vUv;

      void main() {
        float wave = 0.5 + 0.5 * sin(vUv.x * 16.0 - uTime * 6.5);
        float riseWindow = (1.0 - smoothstep(uProgress - 0.12, uProgress + 0.25, vUv.x))
          * smoothstep(uProgress - 0.95, uProgress - 0.22, vUv.x);
        float ends = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.85, 1.0, vUv.x));

        vec3 col = mix(uColorA * 1.35, uColorB * 1.9, wave);
        float alpha = (0.35 + wave * 0.65) * max(riseWindow, 0.32) * ends * uOpacity;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function createAcousticPillarShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uGoldColor: { value: new THREE.Color('#f4c45c') },
      uCyanColor: { value: new THREE.Color('#70f8eb') },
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
      uniform float uOpacity;
      uniform vec3 uGoldColor;
      uniform vec3 uCyanColor;
      varying vec2 vUv;

      void main() {
        float bands = 0.5 + 0.5 * sin(vUv.y * 28.0 - uTime * 9.5 + sin(vUv.x * 12.566) * 2.0);
        float stripes = 0.5 + 0.5 * sin(vUv.x * 25.132);
        float vertFade = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.22, 1.0, vUv.y));
        vec3 col = mix(uCyanColor * 1.35, uGoldColor * 1.55, bands * 0.72 + stripes * 0.28);
        float alpha = (0.22 + bands * 0.55) * vertFade * uOpacity;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function buildTidalWaveCrestGeometry(): THREE.BufferGeometry {
  const segU = 30;
  const segV = 12;
  const cols = segU + 1;
  const rows = segV + 1;
  const positions = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = base trough, 1 = curling crest lip
    const archH = Math.sin(v * Math.PI * 0.78) * 2.55;
    const curlZ = (v - 0.5) * 1.1 + Math.pow(v, 2.2) * 1.25;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU; // 0..1 across width
      const span = (u - 0.5) * 6.4;
      const bow = Math.cos((u - 0.5) * Math.PI) * 0.85;
      const heightMod = 0.55 + 0.45 * Math.cos((u - 0.5) * Math.PI * 0.92);
      const idx = iv * cols + iu;
      positions[idx * 3] = span;
      positions[idx * 3 + 1] = archH * heightMod;
      positions[idx * 3 + 2] = curlZ + bow;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = (iv + 1) * cols + iu;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const raw = new THREE.BufferGeometry();
  raw.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  raw.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  raw.setIndex(indices);
  raw.computeVertexNormals();
  return raw;
}

function createTidalWaveShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uDeepColor: { value: new THREE.Color('#0c4f66') },
      uTealColor: { value: new THREE.Color('#2ad4d8') },
      uFoamColor: { value: new THREE.Color('#ecfbff') },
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
      uniform float uOpacity;
      uniform vec3 uDeepColor;
      uniform vec3 uTealColor;
      uniform vec3 uFoamColor;
      varying vec2 vUv;

      void main() {
        float sideFade = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));
        float baseFade = smoothstep(0.0, 0.16, vUv.y);
        float streak = 0.5 + 0.5 * sin(vUv.x * 26.0 + vUv.y * 10.0 - uTime * 8.0);
        float crest = smoothstep(0.58, 0.94, vUv.y + streak * 0.12);
        vec3 col = mix(uDeepColor, uTealColor * 1.2, smoothstep(0.18, 0.72, vUv.y));
        col = mix(col, uFoamColor * 1.55, crest);
        float alpha = sideFade * baseFade * (0.48 + crest * 0.5) * uOpacity;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function createRequiemPillarShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uGoldColor: { value: new THREE.Color('#f7c95c') },
      uVioletColor: { value: new THREE.Color('#a45cff') },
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
      uniform float uOpacity;
      uniform vec3 uGoldColor;
      uniform vec3 uVioletColor;
      varying vec2 vUv;

      void main() {
        float bands = 0.5 + 0.5 * sin(vUv.y * 22.0 + uTime * 11.0);
        float vertFade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.28, 1.0, vUv.y));
        vec3 col = mix(uVioletColor * 1.35, uGoldColor * 1.6, bands);
        float alpha = (0.3 + bands * 0.55) * vertFade * uOpacity;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.94));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function createWeaponTrailRibbonShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color('#4cf2df') },
      uHotColor: { value: new THREE.Color('#fff8dc') },
      uInkColor: { value: new THREE.Color('#0c171f') },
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
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform vec3 uHotColor;
      uniform vec3 uInkColor;
      varying vec2 vUv;

      void main() {
        float headFade = smoothstep(0.0, 0.08, vUv.x);
        float tailFade = 1.0 - smoothstep(0.18, 1.0, vUv.x);
        float innerFade = smoothstep(0.0, 0.22, vUv.y);
        float bladeEdge = smoothstep(0.16, 0.88, vUv.y);
        float bristle = 0.5 + 0.5 * sin(vUv.x * 24.0 - uTime * 14.0 + vUv.y * 9.0);
        float razorCrest = smoothstep(0.74, 0.96, vUv.y) * (1.0 - smoothstep(0.05, 0.65, vUv.x));

        vec3 col = mix(uInkColor, uColor * 1.48, bladeEdge);
        col = mix(col, uHotColor * 1.9, razorCrest * 0.86);

        float alpha = headFade * tailFade * innerFade * (0.42 + 0.58 * bristle) * uOpacity;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function createParryFlashBurstShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uProgress: { value: 0 },
      uOpacity: { value: 0 },
      uCoreColor: { value: new THREE.Color('#fffbe6') },
      uGoldColor: { value: new THREE.Color('#f5c55a') },
      uEdgeColor: { value: new THREE.Color('#6ef7eb') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform float uOpacity;
      uniform vec3 uCoreColor;
      uniform vec3 uGoldColor;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float ang = atan(p.y, p.x);

        float core = 1.0 - smoothstep(0.0, 0.34, r);
        float crossH = (1.0 - smoothstep(0.0, 0.075, abs(p.y))) * (1.0 - smoothstep(0.0, 0.96, abs(p.x)));
        float crossV = (1.0 - smoothstep(0.0, 0.075, abs(p.x))) * (1.0 - smoothstep(0.0, 0.96, abs(p.y)));
        float diagA = (1.0 - smoothstep(0.0, 0.055, abs(p.x - p.y) * 0.7071)) * (1.0 - smoothstep(0.0, 0.78, r));
        float diagB = (1.0 - smoothstep(0.0, 0.055, abs(p.x + p.y) * 0.7071)) * (1.0 - smoothstep(0.0, 0.78, r));
        float rays = pow(max(0.0, cos(ang * 8.0 + uProgress * 2.4)), 6.0) * (1.0 - smoothstep(0.12, 0.92, r));

        float ringPos = 0.20 + uProgress * 0.68;
        float ring = smoothstep(ringPos - 0.09, ringPos, r) * (1.0 - smoothstep(ringPos, ringPos + 0.09, r));
        float outerMask = 1.0 - smoothstep(0.76, 1.0, r);

        float star = max(core, max(crossH, crossV) * 0.92 + (diagA + diagB) * 0.58);
        float burst = clamp(star + rays * 0.68 + ring * 0.95, 0.0, 1.0) * outerMask;

        vec3 col = mix(uGoldColor * 1.45, uCoreColor * 2.0, clamp(core + max(crossH, crossV) * 0.6, 0.0, 1.0));
        col = mix(col, uEdgeColor * 1.55, ring * 0.52);

        float alpha = burst * uOpacity;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.98));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

// =============================================================================
// MAIN COMPONENT: BattleVfxStage
// =============================================================================

export const BattleVfxStage: React.FC = () => {
  // Root visibility gate
  const rootRef = useRef<THREE.Group>(null);

  // Pooled dynamic scene lights (zero extra allocations / shader recompiles)
  const impactLightRef = useRef<THREE.PointLight>(null);
  const castLightRef = useRef<THREE.PointLight>(null);

  // 1. Dynamic Curved Weapon Slash + Slow-Mo Hit Sparks + Shockwave
  const slashGroupRef = useRef<THREE.Group>(null);
  const slashMainRef = useRef<THREE.Mesh>(null);
  const slashCrossRef = useRef<THREE.Mesh>(null);
  const sparkPoolRef = useRef<THREE.Group>(null);
  const sparkMeshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const wispMeshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const shockwaveGroupRef = useRef<THREE.Group>(null);
  const shockInkRingRef = useRef<THREE.Mesh>(null);
  const shockGlowRingRef = useRef<THREE.Mesh>(null);

  // 2. Perfect Parry Clash Flash
  const parryGroupRef = useRef<THREE.Group>(null);
  const parryStarGroupRef = useRef<THREE.Group>(null);
  const parryRingRef = useRef<THREE.Mesh>(null);
  const parryRayRefs = useRef<(THREE.Mesh | null)[]>([]);

  // 3a. Brise-Menhir (Garde-Menhir)
  const briseGroupRef = useRef<THREE.Group>(null);
  const briseHeroRingRef = useRef<THREE.Mesh>(null);
  const briseSpireRefs = useRef<(THREE.Group | null)[]>([]);
  const briseLightningRef = useRef<THREE.LineSegments>(null);
  const briseQuakeInnerRef = useRef<THREE.Mesh>(null);
  const briseQuakeOuterRef = useRef<THREE.Mesh>(null);
  const briseDebrisRefs = useRef<(THREE.Group | null)[]>([]);

  // 3b. Égide de Granit (Garde-Menhir)
  const egideGroupRef = useRef<THREE.Group>(null);
  const egideRingSpinRef = useRef<THREE.Group>(null);
  const egideMonolithRefs = useRef<(THREE.Group | null)[]>([]);
  const egideHexBaseRef = useRef<THREE.Mesh>(null);
  const egideWardDomeRef = useRef<THREE.Mesh>(null);
  const egideMoteRefs = useRef<(THREE.Mesh | null)[]>([]);

  // 3c. Estoc d'Écume (Passeur d'Écume)
  const estocGroupRef = useRef<THREE.Group>(null);
  const estocPlane0Ref = useRef<THREE.Group>(null);
  const estocPlane1Ref = useRef<THREE.Group>(null);
  const estocPlane2Ref = useRef<THREE.Group>(null);
  const estocWakeRefs = useRef<(THREE.Mesh | null)[]>([]);
  const estocSprayRefs = useRef<(THREE.Mesh | null)[]>([]);

  // 3d. Harpon des Abysses (Passeur d'Écume)
  const harponGroupRef = useRef<THREE.Group>(null);
  const harponSpearRef = useRef<THREE.Group>(null);
  const harponVortexRef = useRef<THREE.Mesh>(null);
  const harponImpactRingRef = useRef<THREE.Mesh>(null);
  const harponChainRefs = useRef<(THREE.Mesh | null)[]>([]);

  // 3e. Gwerz de Dissonance (Barde-Tisseur)
  const gwerzGroupRef = useRef<THREE.Group>(null);
  const gwerzHeroWaveRef = useRef<THREE.Mesh>(null);
  const gwerzRing0Ref = useRef<THREE.Group>(null);
  const gwerzRing1Ref = useRef<THREE.Group>(null);
  const gwerzRing2Ref = useRef<THREE.Group>(null);
  const gwerzPillarRefs = useRef<(THREE.Mesh | null)[]>([]);

  // 3f. Chant d'Apaisement & Lantern Heal
  const healGroupRef = useRef<THREE.Group>(null);
  const healHelixGroupRef = useRef<THREE.Group>(null);
  const healChimeRefs = useRef<(THREE.Mesh | null)[]>([]);
  const healEmberRefs = useRef<(THREE.Mesh | null)[]>([]);

  // 3g. Marque de l'Annwn (Ombrier du Yeun)
  const marqueGroupRef = useRef<THREE.Group>(null);
  const marqueSealRef = useRef<THREE.Group>(null);
  const marqueBeamRef = useRef<THREE.Mesh>(null);
  const marqueBrandRef = useRef<THREE.Group>(null);
  const marqueWispRefs = useRef<(THREE.Mesh | null)[]>([]);

  // 3h. Étreinte des Ronces (Ombrier du Yeun)
  const roncesGroupRef = useRef<THREE.Group>(null);
  const roncesSlot0Ref = useRef<THREE.Group>(null);
  const roncesSlot1Ref = useRef<THREE.Group>(null);
  const roncesCrack0Ref = useRef<THREE.Mesh>(null);
  const roncesCrack1Ref = useRef<THREE.Mesh>(null);
  const roncesEctoRefs = useRef<(THREE.Mesh | null)[]>([]);
  const roncesThornRefs = useRef<(THREE.Mesh | null)[]>([]);

  // 3i. Séisme des Alignements (Garde-Menhir Rank 3)
  const alignGroupRef = useRef<THREE.Group>(null);
  const alignObeliskRefs = useRef<(THREE.Group | null)[]>([]);
  const alignRingInnerRef = useRef<THREE.Mesh>(null);
  const alignRingOuterRef = useRef<THREE.Mesh>(null);
  const alignDebrisRefs = useRef<(THREE.Mesh | null)[]>([]);

  // 3j. Vague d'Iroise (Passeur d'Écume Rank 3)
  const vagueGroupRef = useRef<THREE.Group>(null);
  const vagueCrestRef = useRef<THREE.Mesh>(null);
  const vagueArcRefs = useRef<(THREE.Mesh | null)[]>([]);
  const vagueHeroRingRef = useRef<THREE.Mesh>(null);

  // 3k. Requiem d'Ys (Barde-Tisseur Rank 3)
  const requiemGroupRef = useRef<THREE.Group>(null);
  const requiemRingRefs = useRef<(THREE.Mesh | null)[]>([]);
  const requiemPillarRefs = useRef<(THREE.Mesh | null)[]>([]);
  const requiemShardRefs = useRef<(THREE.Mesh | null)[]>([]);

  // 3l. Moisson du Seuil (Ombrier du Yeun Rank 3)
  const moissonGroupRef = useRef<THREE.Group>(null);
  const moissonScytheARef = useRef<THREE.Mesh>(null);
  const moissonScytheBRef = useRef<THREE.Mesh>(null);
  const moissonWispRefs = useRef<(THREE.Mesh | null)[]>([]);

  // 4. V14 WeaponSocket-Anchored Weapon Trail Ribbon & Parry Flash Impact Burst
  const weaponTrailMeshRef = useRef<THREE.Mesh>(null);
  const parryBurstGroupRef = useRef<THREE.Group>(null);
  const parryBurstQuadRef = useRef<THREE.Mesh>(null);
  const parryBurstRingRef = useRef<THREE.Mesh>(null);

  // ===========================================================================
  // PRE-ALLOCATED TEXTURES, GEOMETRIES, MATERIALS & METADATA (ZERO GC)
  // ===========================================================================
  const assets = useMemo(() => {
    // Textures
    const sigilTex = createCelticSigilTexture();
    const harmonicTex = createHarmonicRingTexture();
    const slashTex = createSlashRibbonTexture();
    const runeSlabTex = createRuneSlabTexture();

    // Shared outlines (cached globally in bdMaterials.ts — do NOT dispose)
    const inkOutlineMat = createInkOutlineMaterial('#0a0e10');

    // Geometries
    const slashMainGeo = buildCrescentSlashGeometry(0.95, 2.25, Math.PI * 1.18, 36);
    const slashCrossGeo = buildCrescentSlashGeometry(0.82, 2.08, Math.PI * 1.08, 32);
    const sparkNeedleGeo = new THREE.OctahedronGeometry(0.08, 0);
    sparkNeedleGeo.scale(0.32, 3.1, 0.32);
    const wispDiamondGeo = new THREE.OctahedronGeometry(0.11, 0);
    const shockRingGeo = new THREE.RingGeometry(0.68, 1.0, 36);
    const shockThinRingGeo = new THREE.RingGeometry(0.86, 1.0, 36);
    const discQuadGeo = new THREE.PlaneGeometry(1, 1);

    // Parry star flare geometries
    const starVerticalGeo = new THREE.OctahedronGeometry(0.16, 0);
    starVerticalGeo.scale(0.55, 8.8, 0.55);
    const starHorizGeo = new THREE.OctahedronGeometry(0.15, 0);
    starHorizGeo.scale(7.6, 0.52, 0.52);
    const starDiagGeo = new THREE.OctahedronGeometry(0.12, 0);
    starDiagGeo.scale(0.45, 5.4, 0.45);
    const starCoreGeo = new THREE.SphereGeometry(0.24, 12, 12);
    const parryRayGeo = new THREE.ConeGeometry(0.055, 1.05, 4);
    parryRayGeo.translate(0, 0.525, 0);

    // Brise-Menhir spires & debris & lightning
    const randSpire = createPrng(24911);
    const spireGeos: THREE.BufferGeometry[] = [];
    const spireConfigs: Array<{
      angle: number;
      radius: number;
      height: number;
      tiltOut: number;
      yaw: number;
      delay: number;
    }> = [];
    for (let i = 0; i < SPIRE_COUNT; i++) {
      const h = 1.85 + randSpire() * 1.45;
      const baseR = 0.24 + randSpire() * 0.16;
      spireGeos.push(buildJaggedSpireGeometry(3100 + i * 197, h, baseR));
      spireConfigs.push({
        angle: (i / SPIRE_COUNT) * Math.PI * 2 + (randSpire() - 0.5) * 0.24,
        radius: 1.38 + (i % 2) * 0.42 + randSpire() * 0.32,
        height: h,
        tiltOut: 0.16 + randSpire() * 0.22,
        yaw: randSpire() * Math.PI * 2,
        delay: (i % 3) * 0.045,
      });
    }
    const spireRuneStripGeo = new THREE.PlaneGeometry(0.13, 1.35);
    const debrisGeo = new THREE.DodecahedronGeometry(0.16, 0);
    const lightningVerts = new Float32Array(LIGHTNING_BOLTS * LIGHTNING_SEGS * 2 * 3);
    const lightningGeo = new THREE.BufferGeometry();
    lightningGeo.setAttribute('position', new THREE.BufferAttribute(lightningVerts, 3));

    // Égide de Granit monoliths
    const monolithGeo = buildMonolithSlabGeometry();
    const monolithFrameGeo = new THREE.BoxGeometry(0.09, 1.65, 0.3);
    const hexBaseGeo = new THREE.RingGeometry(1.42, 1.92, 6);
    const wardDomeGeo = new THREE.CylinderGeometry(1.68, 1.72, 2.25, 6, 1, true);

    // Estoc d'Écume slash planes & spray
    const estocSlashGeo = new THREE.PlaneGeometry(3.8, 0.78);
    const estocCoreGeo = new THREE.PlaneGeometry(3.9, 0.085);
    const estocWakeGeo = new THREE.RingGeometry(0.55, 0.85, 24);
    const sprayDropGeo = new THREE.OctahedronGeometry(0.075, 0);
    sprayDropGeo.scale(0.55, 1.55, 0.55);

    // Harpon des Abysses
    const harponHeadGeo = buildBarbedHarpoonHeadGeometry();
    const harponShaftGeo = new THREE.CylinderGeometry(0.032, 0.046, 2.35, 8);
    harponShaftGeo.rotateX(Math.PI * 0.5);
    const harponCollarGeo = new THREE.TorusGeometry(0.12, 0.028, 6, 12);
    const harponVortexGeo = new THREE.ConeGeometry(0.88, 3.15, 24, 1, true);
    harponVortexGeo.rotateX(Math.PI * 0.5); // point along +Z
    const chainLinkGeo = new THREE.TorusGeometry(0.095, 0.026, 6, 12);

    // Gwerz de Dissonance harmonic rings & acoustic pillars
    const gwerzDiscGeo = new THREE.PlaneGeometry(1, 1);
    const gwerzTorusGeo = new THREE.TorusGeometry(0.5, 0.012, 8, 48);
    const acousticPillarGeo = new THREE.CylinderGeometry(0.14, 0.22, 3.4, 12, 1, true);
    acousticPillarGeo.translate(0, 1.7, 0);

    // Chant d'Apaisement & Lantern Heal helices & chimes
    const helixGeos = [
      buildHelixRibbonGeometry(0),
      buildHelixRibbonGeometry((Math.PI * 2) / 3),
      buildHelixRibbonGeometry((Math.PI * 4) / 3),
    ];
    const chimeRingGeo = new THREE.TorusGeometry(1.0, 0.022, 8, 42);
    chimeRingGeo.rotateX(Math.PI * 0.5);

    // Marque de l'Annwn seal & column
    const annwnSealRingGeo = new THREE.TorusGeometry(2.08, 0.075, 8, 40);
    const annwnProngGeo = new THREE.ConeGeometry(0.14, 0.62, 4);
    const annwnBeamGeo = new THREE.CylinderGeometry(1.55, 1.72, 4.6, 24, 1, true);
    annwnBeamGeo.translate(0, 2.3, 0);

    // Étreinte des Ronces 14 briar vines
    const briarVines: BriarVineGeoData[] = [];
    for (let i = 0; i < BRIAR_PER_ENEMY; i++) {
      briarVines.push(buildBriarVineData(6100 + i * 313, 0, i));
    }
    for (let i = 0; i < BRIAR_PER_ENEMY; i++) {
      briarVines.push(buildBriarVineData(8900 + i * 317, 1, i));
    }
    const thornSpikeGeo = new THREE.ConeGeometry(0.032, 0.16, 4);
    thornSpikeGeo.translate(0, 0.08, 0);

    // Materials
    const slashMainMat = createSlashRibbonShaderMaterial(slashTex);
    const slashCrossMat = createSlashRibbonShaderMaterial(slashTex);

    const sparkMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#78fff0'),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const wispMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#5ef7e4'),
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const shockInkMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#090d11'),
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shockGlowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#7cfaf0'),
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });

    // Parry Clash materials
    const parryWhiteGoldMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#fff9dc'),
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const parryGoldMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffd35e'),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const parryInkRayMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#090c10'),
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const parryRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffe894'),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });

    // Brise-Menhir materials
    const graniteSpireMat = createBdToonMaterial('#4f5a5d', {
      textureKind: 'granite',
      textureRepeat: [1.5, 2.2],
      emissive: '#1e5b5b',
      emissiveIntensity: 0.42,
      rimColor: '#66f7ea',
      rimStrength: 0.32,
      rimPower: 2.5,
    });
    const spireRuneMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#80fff4'),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const lightningMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#9efff8'),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const briseHeroRingMat = new THREE.MeshBasicMaterial({
      map: sigilTex,
      color: new THREE.Color('#78fff0'),
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });

    // Égide de Granit materials
    const monolithMat = createBdToonMaterial('#636d6e', {
      emissive: '#385852',
      emissiveIntensity: 0.35,
      rimColor: '#f2c45e',
      rimStrength: 0.38,
      rimPower: 2.4,
    });
    monolithMat.map = runeSlabTex;
    monolithMat.bumpMap = runeSlabTex;
    monolithMat.bumpScale = 0.05;
    monolithMat.needsUpdate = true;

    const monolithPulseMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f7cc64'),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const wardDomeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#66f0e2'),
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const egideHexBaseMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f5c962'),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });

    // Estoc d'Écume materials
    const estocFoamMat = new THREE.MeshBasicMaterial({
      map: slashTex,
      color: new THREE.Color('#aef6ff'),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const estocInkCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#0a151b'),
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const estocSprayMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e2fbff'),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const estocWakeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#80ecfa'),
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });

    // Harpon des Abysses materials
    const harponIronMat = createBdToonMaterial('#29373f', {
      emissive: '#38c8df',
      emissiveIntensity: 0.92,
      rimColor: '#b4fbff',
      rimStrength: 0.55,
      rimPower: 2.0,
    });
    const harponGlowEdgeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#aefaff'),
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const harponChainMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#72e8fa'),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const harponVortexMat = createVortexConeShaderMaterial();

    // Gwerz de Dissonance materials
    const gwerzRingGoldMat = new THREE.MeshBasicMaterial({
      map: harmonicTex,
      color: new THREE.Color('#ffd878'),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const gwerzRingCyanMat = new THREE.MeshBasicMaterial({
      map: sigilTex,
      color: new THREE.Color('#84faf0'),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const gwerzRimMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffe89a'),
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const acousticPillarMat = createAcousticPillarShaderMaterial();

    // Chant d'Apaisement & Lantern Heal materials
    const healHelixMat = createHelixRibbonShaderMaterial();
    const healChimeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffe28a'),
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const healEmberMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffcf6e'),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    // Marque de l'Annwn materials
    const annwnSealDiscMat = new THREE.MeshBasicMaterial({
      map: sigilTex,
      color: new THREE.Color('#88fceb'),
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const annwnSealRingMat = createBdToonMaterial('#152b2c', {
      emissive: '#3cd8ca',
      emissiveIntensity: 0.78,
      rimColor: '#b0fff5',
      rimStrength: 0.45,
      rimPower: 2.2,
    });
    const annwnBeamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#4fead8'),
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const annwnBrandMat = new THREE.MeshBasicMaterial({
      map: sigilTex,
      color: new THREE.Color('#a4fff2'),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });

    // Étreinte des Ronces materials
    const briarMat = createBdToonMaterial('#1b271f', {
      emissive: '#1e6e58',
      emissiveIntensity: 0.56,
      rimColor: '#5ef7be',
      rimStrength: 0.48,
      rimPower: 2.2,
    });
    const thornMat = createBdToonMaterial('#101714', {
      emissive: '#35a685',
      emissiveIntensity: 0.45,
    });
    const roncesCrackMat = new THREE.MeshBasicMaterial({
      map: sigilTex,
      color: new THREE.Color('#5ef7be'),
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const ectoMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#74ffd0'),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    // V13 Rank-3: Séisme des Alignements (8 jagged alignment obelisks + dual shockwave rings + stone shatter)
    const randAlign = createPrng(61903);
    const alignObeliskGeos: THREE.BufferGeometry[] = [];
    const alignObeliskConfigs: Array<{
      xOff: number;
      zOff: number;
      height: number;
      delay: number;
      tiltZ: number;
      yaw: number;
    }> = [];
    for (let i = 0; i < ALIGN_OBELISK_COUNT; i++) {
      const side = i < 4 ? -1 : 1;
      const rank = i % 4;
      const h = 2.1 + randAlign() * 1.15;
      const baseR = 0.25 + randAlign() * 0.1;
      alignObeliskGeos.push(buildJaggedSpireGeometry(7100 + i * 211, h, baseR));
      alignObeliskConfigs.push({
        xOff: side * (2.15 + (rank % 2) * 0.35),
        zOff: (rank - 1.5) * 1.35,
        height: h,
        delay: rank * 0.085 + (side === 1 ? 0.02 : 0),
        tiltZ: -side * (0.14 + randAlign() * 0.08),
        yaw: randAlign() * Math.PI * 2,
      });
    }
    const alignRingInnerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f7d06b'),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const alignRingOuterMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#64f5ea'),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const alignObeliskRuneMat = new THREE.MeshBasicMaterial({
      map: runeSlabTex,
      color: new THREE.Color('#ffdf7e'),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });

    // V13 Rank-3: Vague d'Iroise (Atlantic tidal-wave crest + 3 sea-foam slash arcs + hero shimmer)
    const vagueCrestGeo = buildTidalWaveCrestGeometry();
    const vagueCrestMat = createTidalWaveShaderMaterial();
    const vagueArcGeo = buildCrescentSlashGeometry(1.15, 2.55, Math.PI * 1.25, 32);
    const vagueArcMat = createSlashRibbonShaderMaterial(slashTex);
    vagueArcMat.uniforms.uCoreColor.value.set('#0e3c4c');
    vagueArcMat.uniforms.uEdgeColor.value.set('#4de6e8');
    vagueArcMat.uniforms.uHotColor.value.set('#f0fdff');
    const vagueHeroRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#7cf6f2'),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });

    // V13 Rank-3: Requiem d'Ys (3 concentric bell-chord rings + 6 pillars + 14 shattering sigil shards)
    const requiemRingGeo = new THREE.TorusGeometry(1.0, 0.048, 8, 48);
    requiemRingGeo.rotateX(Math.PI * 0.5);
    const requiemRingGoldMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f6cb64'),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const requiemRingVioletMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#b46aff'),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const requiemPillarMat = createRequiemPillarShaderMaterial();
    const requiemShardGeo = new THREE.OctahedronGeometry(0.11, 0);
    requiemShardGeo.scale(0.36, 1.85, 0.42);
    const requiemShardMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f8dc8c'),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    // V13 Rank-3: Moisson du Seuil (twin emerald-obsidian scythe crescents + 12 soul-shard wisps)
    const moissonScytheGeo = buildCrescentSlashGeometry(1.0, 2.38, Math.PI * 1.32, 34);
    const moissonScytheMatA = createSlashRibbonShaderMaterial(slashTex);
    moissonScytheMatA.uniforms.uCoreColor.value.set('#0a1512');
    moissonScytheMatA.uniforms.uEdgeColor.value.set('#22e294');
    moissonScytheMatA.uniforms.uHotColor.value.set('#d2ffeb');
    const moissonScytheMatB = createSlashRibbonShaderMaterial(slashTex);
    moissonScytheMatB.uniforms.uCoreColor.value.set('#0c1b18');
    moissonScytheMatB.uniforms.uEdgeColor.value.set('#3cf7b4');
    moissonScytheMatB.uniforms.uHotColor.value.set('#eafff5');
    const moissonWispGeo = new THREE.OctahedronGeometry(0.11, 0);
    moissonWispGeo.scale(0.45, 1.75, 0.45);
    const moissonWispMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#42f5aa'),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    // V14 WeaponSocket-anchored weapon trail ribbon (pre-allocated ring buffer of quads, zero GC)
    const weaponTrailPos = new Float32Array(WEAPON_TRAIL_SLOTS * 2 * 3);
    const weaponTrailUvs = new Float32Array(WEAPON_TRAIL_SLOTS * 2 * 2);
    const weaponTrailIdx = new Uint16Array((WEAPON_TRAIL_SLOTS - 1) * 6);
    for (let i = 0; i < WEAPON_TRAIL_SLOTS; i++) {
      const u = i / (WEAPON_TRAIL_SLOTS - 1);
      const vi = i * 2;
      weaponTrailUvs[vi * 2] = u;
      weaponTrailUvs[vi * 2 + 1] = 0;
      weaponTrailUvs[(vi + 1) * 2] = u;
      weaponTrailUvs[(vi + 1) * 2 + 1] = 1;
      if (i < WEAPON_TRAIL_SLOTS - 1) {
        const ii = i * 6;
        weaponTrailIdx[ii] = vi;
        weaponTrailIdx[ii + 1] = vi + 1;
        weaponTrailIdx[ii + 2] = vi + 2;
        weaponTrailIdx[ii + 3] = vi + 1;
        weaponTrailIdx[ii + 4] = vi + 3;
        weaponTrailIdx[ii + 5] = vi + 2;
      }
    }
    const weaponTrailGeo = new THREE.BufferGeometry();
    const trailPosAttr = new THREE.BufferAttribute(weaponTrailPos, 3);
    trailPosAttr.setUsage(THREE.DynamicDrawUsage);
    weaponTrailGeo.setAttribute('position', trailPosAttr);
    weaponTrailGeo.setAttribute('uv', new THREE.BufferAttribute(weaponTrailUvs, 2));
    weaponTrailGeo.setIndex(new THREE.BufferAttribute(weaponTrailIdx, 1));
    weaponTrailGeo.setDrawRange(0, 0);
    const weaponTrailMat = createWeaponTrailRibbonShaderMaterial();

    // V14 Parry Flash Impact Burst (billboard starburst quad + angular hex shock ring, zero spheres)
    const parryBurstGeo = new THREE.PlaneGeometry(3.4, 3.4);
    const parryBurstMat = createParryFlashBurstShaderMaterial();
    const parryBurstRingGeo = new THREE.RingGeometry(0.68, 0.96, 6);
    const parryBurstRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffe48a'),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });

    // Deterministic static phase arrays for particles/pillars/rays
    const parryRayAngles = new Float32Array(PARRY_RAY_COUNT);
    const parryRayLens = new Float32Array(PARRY_RAY_COUNT);
    for (let i = 0; i < PARRY_RAY_COUNT; i++) {
      parryRayAngles[i] = (i / PARRY_RAY_COUNT) * Math.PI * 2 + (i % 2) * 0.08;
      parryRayLens[i] = i % 2 === 0 ? 1.45 : 0.92;
    }

    const pillarSeeds = new Float32Array(ACOUSTIC_PILLAR_COUNT);
    for (let i = 0; i < ACOUSTIC_PILLAR_COUNT; i++) {
      pillarSeeds[i] = i * 1.37;
    }

    // Flatten thorn metadata for fast zero-GC rendering (3 thorns * 14 vines = 42 thorns)
    const flatThorns: Array<{
      vineIndex: number;
      enemySlot: 0 | 1;
      x: number;
      y: number;
      z: number;
      rx: number;
      ry: number;
      rz: number;
      t: number;
    }> = [];
    for (let v = 0; v < briarVines.length; v++) {
      const bv = briarVines[v];
      for (let k = 0; k < bv.thornSamples.length; k++) {
        const ts = bv.thornSamples[k];
        flatThorns.push({
          vineIndex: v,
          enemySlot: bv.enemySlot,
          x: ts.x,
          y: ts.y,
          z: ts.z,
          rx: ts.rx,
          ry: ts.ry,
          rz: ts.rz,
          t: ts.t,
        });
      }
    }

    return {
      // Textures
      sigilTex,
      harmonicTex,
      slashTex,
      runeSlabTex,
      // Geometries
      slashMainGeo,
      slashCrossGeo,
      sparkNeedleGeo,
      wispDiamondGeo,
      shockRingGeo,
      shockThinRingGeo,
      discQuadGeo,
      starVerticalGeo,
      starHorizGeo,
      starDiagGeo,
      starCoreGeo,
      parryRayGeo,
      spireGeos,
      spireConfigs,
      spireRuneStripGeo,
      debrisGeo,
      lightningGeo,
      lightningVerts,
      monolithGeo,
      monolithFrameGeo,
      hexBaseGeo,
      wardDomeGeo,
      estocSlashGeo,
      estocCoreGeo,
      estocWakeGeo,
      sprayDropGeo,
      harponHeadGeo,
      harponShaftGeo,
      harponCollarGeo,
      harponVortexGeo,
      chainLinkGeo,
      gwerzDiscGeo,
      gwerzTorusGeo,
      acousticPillarGeo,
      helixGeos,
      chimeRingGeo,
      annwnSealRingGeo,
      annwnProngGeo,
      annwnBeamGeo,
      briarVines,
      thornSpikeGeo,
      flatThorns,
      // Materials
      inkOutlineMat,
      slashMainMat,
      slashCrossMat,
      sparkMat,
      wispMat,
      shockInkMat,
      shockGlowMat,
      parryWhiteGoldMat,
      parryGoldMat,
      parryInkRayMat,
      parryRingMat,
      graniteSpireMat,
      spireRuneMat,
      lightningMat,
      briseHeroRingMat,
      monolithMat,
      monolithPulseMat,
      wardDomeMat,
      egideHexBaseMat,
      estocFoamMat,
      estocInkCoreMat,
      estocSprayMat,
      estocWakeMat,
      harponIronMat,
      harponGlowEdgeMat,
      harponChainMat,
      harponVortexMat,
      gwerzRingGoldMat,
      gwerzRingCyanMat,
      gwerzRimMat,
      acousticPillarMat,
      healHelixMat,
      healChimeMat,
      healEmberMat,
      annwnSealDiscMat,
      annwnSealRingMat,
      annwnBeamMat,
      annwnBrandMat,
      briarMat,
      thornMat,
      roncesCrackMat,
      ectoMat,
      // V13 Rank-3 geometries
      alignObeliskGeos,
      alignObeliskConfigs,
      alignRingInnerMat,
      alignRingOuterMat,
      alignObeliskRuneMat,
      vagueCrestGeo,
      vagueCrestMat,
      vagueArcGeo,
      vagueArcMat,
      vagueHeroRingMat,
      requiemRingGeo,
      requiemRingGoldMat,
      requiemRingVioletMat,
      requiemPillarMat,
      requiemShardGeo,
      requiemShardMat,
      moissonScytheGeo,
      moissonScytheMatA,
      moissonScytheMatB,
      moissonWispGeo,
      moissonWispMat,
      // V14 WeaponSocket trail ribbon & parry flash burst
      weaponTrailPos,
      weaponTrailGeo,
      weaponTrailMat,
      parryBurstGeo,
      parryBurstMat,
      parryBurstRingGeo,
      parryBurstRingMat,
      // Precomputed static arrays
      parryRayAngles,
      parryRayLens,
      pillarSeeds,
    };
  }, []);

  // Clean GPU disposal on unmount (excluding globally cached inkOutlineMat)
  useEffect(() => {
    return () => {
      assets.sigilTex.dispose();
      assets.harmonicTex.dispose();
      assets.slashTex.dispose();
      assets.runeSlabTex.dispose();

      assets.slashMainGeo.dispose();
      assets.slashCrossGeo.dispose();
      assets.sparkNeedleGeo.dispose();
      assets.wispDiamondGeo.dispose();
      assets.shockRingGeo.dispose();
      assets.shockThinRingGeo.dispose();
      assets.discQuadGeo.dispose();
      assets.starVerticalGeo.dispose();
      assets.starHorizGeo.dispose();
      assets.starDiagGeo.dispose();
      assets.starCoreGeo.dispose();
      assets.parryRayGeo.dispose();
      for (let i = 0; i < assets.spireGeos.length; i++) assets.spireGeos[i].dispose();
      assets.spireRuneStripGeo.dispose();
      assets.debrisGeo.dispose();
      assets.lightningGeo.dispose();
      assets.monolithGeo.dispose();
      assets.monolithFrameGeo.dispose();
      assets.hexBaseGeo.dispose();
      assets.wardDomeGeo.dispose();
      assets.estocSlashGeo.dispose();
      assets.estocCoreGeo.dispose();
      assets.estocWakeGeo.dispose();
      assets.sprayDropGeo.dispose();
      assets.harponHeadGeo.dispose();
      assets.harponShaftGeo.dispose();
      assets.harponCollarGeo.dispose();
      assets.harponVortexGeo.dispose();
      assets.chainLinkGeo.dispose();
      assets.gwerzDiscGeo.dispose();
      assets.gwerzTorusGeo.dispose();
      assets.acousticPillarGeo.dispose();
      for (let i = 0; i < assets.helixGeos.length; i++) assets.helixGeos[i].dispose();
      assets.chimeRingGeo.dispose();
      assets.annwnSealRingGeo.dispose();
      assets.annwnProngGeo.dispose();
      assets.annwnBeamGeo.dispose();
      for (let i = 0; i < assets.briarVines.length; i++) assets.briarVines[i].geo.dispose();
      assets.thornSpikeGeo.dispose();

      assets.slashMainMat.dispose();
      assets.slashCrossMat.dispose();
      assets.sparkMat.dispose();
      assets.wispMat.dispose();
      assets.shockInkMat.dispose();
      assets.shockGlowMat.dispose();
      assets.parryWhiteGoldMat.dispose();
      assets.parryGoldMat.dispose();
      assets.parryInkRayMat.dispose();
      assets.parryRingMat.dispose();
      assets.graniteSpireMat.dispose();
      assets.spireRuneMat.dispose();
      assets.lightningMat.dispose();
      assets.briseHeroRingMat.dispose();
      assets.monolithMat.dispose();
      assets.monolithPulseMat.dispose();
      assets.wardDomeMat.dispose();
      assets.egideHexBaseMat.dispose();
      assets.estocFoamMat.dispose();
      assets.estocInkCoreMat.dispose();
      assets.estocSprayMat.dispose();
      assets.estocWakeMat.dispose();
      assets.harponIronMat.dispose();
      assets.harponGlowEdgeMat.dispose();
      assets.harponChainMat.dispose();
      assets.harponVortexMat.dispose();
      assets.gwerzRingGoldMat.dispose();
      assets.gwerzRingCyanMat.dispose();
      assets.gwerzRimMat.dispose();
      assets.acousticPillarMat.dispose();
      assets.healHelixMat.dispose();
      assets.healChimeMat.dispose();
      assets.healEmberMat.dispose();
      assets.annwnSealDiscMat.dispose();
      assets.annwnSealRingMat.dispose();
      assets.annwnBeamMat.dispose();
      assets.annwnBrandMat.dispose();
      assets.briarMat.dispose();
      assets.thornMat.dispose();
      assets.roncesCrackMat.dispose();
      assets.ectoMat.dispose();

      // V13 Rank-3 disposals
      for (let i = 0; i < assets.alignObeliskGeos.length; i++) {
        assets.alignObeliskGeos[i].dispose();
      }
      assets.alignRingInnerMat.dispose();
      assets.alignRingOuterMat.dispose();
      assets.alignObeliskRuneMat.dispose();
      assets.vagueCrestGeo.dispose();
      assets.vagueCrestMat.dispose();
      assets.vagueArcGeo.dispose();
      assets.vagueArcMat.dispose();
      assets.vagueHeroRingMat.dispose();
      assets.requiemRingGeo.dispose();
      assets.requiemRingGoldMat.dispose();
      assets.requiemRingVioletMat.dispose();
      assets.requiemPillarMat.dispose();
      assets.requiemShardGeo.dispose();
      assets.requiemShardMat.dispose();
      assets.moissonScytheGeo.dispose();
      assets.moissonScytheMatA.dispose();
      assets.moissonScytheMatB.dispose();
      assets.moissonWispGeo.dispose();
      assets.moissonWispMat.dispose();

      // V14 WeaponSocket trail ribbon & parry flash burst disposals
      assets.weaponTrailGeo.dispose();
      assets.weaponTrailMat.dispose();
      assets.parryBurstGeo.dispose();
      assets.parryBurstMat.dispose();
      assets.parryBurstRingGeo.dispose();
      assets.parryBurstRingMat.dispose();
    };
  }, [assets]);

  // ===========================================================================
  // PRE-ALLOCATED SIMULATION POOLS & SCRATCH VECTORS (ZERO ALLOCATIONS IN FRAME)
  // ===========================================================================
  const simRef = useRef({
    // Dilated VFX clock obeying cinematic.timeScale
    vfxTime: 0,
    lightningTick: 0,
    rngState: 928371,

    // V14 WeaponSocket trail ribbon ring-buffer state
    trailCount: 0,
    trailFade: 0,
    trailActivePrev: false,
    lastTrailColor: '#4cf2df',

    // Cinematic transition latches
    prevKind: 'none' as BattleCinematicKind,
    prevSkillId: '',
    prevProgress: 0,
    prevImpactTriggered: false,
    sparksFired: false,
    debrisFired: false,
    sprayFired: false,
    alignDebrisFired: false,
    requiemShardsFired: false,
    aoeSlot0Active: true,
    aoeSlot1Active: true,

    // 24 Impact spark shards
    sparkPos: new Float32Array(SPARK_COUNT * 3),
    sparkVel: new Float32Array(SPARK_COUNT * 3),
    sparkLife: new Float32Array(SPARK_COUNT),
    sparkMaxLife: new Float32Array(SPARK_COUNT),
    sparkScale: new Float32Array(SPARK_COUNT),
    sparksAlive: false,

    // 12 Ectoplasmic impact wisps
    wispPos: new Float32Array(WISP_COUNT * 3),
    wispVel: new Float32Array(WISP_COUNT * 3),
    wispLife: new Float32Array(WISP_COUNT),
    wispMaxLife: new Float32Array(WISP_COUNT),

    // 16 Brise-Menhir flying stone debris chunks
    debrisPos: new Float32Array(DEBRIS_COUNT * 3),
    debrisVel: new Float32Array(DEBRIS_COUNT * 3),
    debrisRot: new Float32Array(DEBRIS_COUNT * 3),
    debrisAngVel: new Float32Array(DEBRIS_COUNT * 3),
    debrisScale: new Float32Array(DEBRIS_COUNT),
    debrisActive: false,

    // 16 Séisme des Alignements stone shatter debris chunks
    alignDebrisPos: new Float32Array(ALIGN_DEBRIS_COUNT * 3),
    alignDebrisVel: new Float32Array(ALIGN_DEBRIS_COUNT * 3),
    alignDebrisRot: new Float32Array(ALIGN_DEBRIS_COUNT * 3),
    alignDebrisScale: new Float32Array(ALIGN_DEBRIS_COUNT),
    alignDebrisActive: false,

    // 14 Requiem d'Ys shattering sigil shards
    reqShardPos: new Float32Array(REQUIEM_SHARD_COUNT * 3),
    reqShardVel: new Float32Array(REQUIEM_SHARD_COUNT * 3),
    reqShardRot: new Float32Array(REQUIEM_SHARD_COUNT * 3),
    reqShardActive: false,

    // 36 Estoc d'Écume swirling sea-spray droplets
    sprayPos: new Float32Array(SPRAY_COUNT * 3),
    sprayVel: new Float32Array(SPRAY_COUNT * 3),
    sprayLife: new Float32Array(SPRAY_COUNT),
    sprayActive: false,

    // Scratch math objects
    vA: new THREE.Vector3(),
    vB: new THREE.Vector3(),
    vC: new THREE.Vector3(),
    vD: new THREE.Vector3(),
    vDir: new THREE.Vector3(),
    qTmp: new THREE.Quaternion(),
    qRoll: new THREE.Quaternion(),
  });

  // ===========================================================================
  // 60FPS ZERO-ALLOCATION VFX DIRECTOR
  // ===========================================================================
  useFrame((state, rawDelta) => {
    const root = rootRef.current;
    if (!root) return;

    const store = useGameStore.getState();
    const sim = simRef.current;

    if (store.mode !== 'BATTLE' || !store.battle.active) {
      root.visible = false;
      sim.sparksAlive = false;
      sim.debrisActive = false;
      sim.sprayActive = false;
      sim.trailCount = 0;
      sim.trailFade = 0;
      sim.trailActivePrev = false;
      sim.prevKind = 'none';
      if (weaponTrailMeshRef.current) weaponTrailMeshRef.current.visible = false;
      if (parryBurstGroupRef.current) parryBurstGroupRef.current.visible = false;
      if (impactLightRef.current) impactLightRef.current.intensity = 0;
      if (castLightRef.current) castLightRef.current.intensity = 0;
      return;
    }

    const rb = runtimeState.battle;
    const cin = rb.cinematic;

    const dt = Math.min(rawDelta, 0.05);
    const hasActiveCin = cin.kind !== 'none' && cin.subPhase !== 'none';
    const hasParryFlash = runtimeState.parryFlashTimer > 0.001;
    const hasTrailWork = runtimeState.weaponTrailActive || sim.trailFade > 0.01;

    if (!hasActiveCin && !sim.sparksAlive && !hasParryFlash && !hasTrailWork) {
      root.visible = false;
      sim.prevKind = 'none';
      sim.prevImpactTriggered = false;
      if (weaponTrailMeshRef.current) weaponTrailMeshRef.current.visible = false;
      if (parryBurstGroupRef.current) parryBurstGroupRef.current.visible = false;
      if (impactLightRef.current) impactLightRef.current.intensity = 0;
      if (castLightRef.current) castLightRef.current.intensity = 0;
      return;
    }

    root.visible = true;

    // Fast deterministic zero-allocation LCG inside useFrame
    const nextRand = (): number => {
      sim.rngState = (sim.rngState * 16807) % 2147483647;
      return (sim.rngState - 1) / 2147483646;
    };

    // Time-dilated simulation delta (literally slows sparks, debris, lightning & mist!)
    const hitStop = cin.hitStopTimer > 0 || runtimeState.hitStopTimer > 0;
    const rawScale = Math.max(0.06, cin.timeScale);
    const simDt = hitStop ? dt * 0.035 : dt * rawScale;
    sim.vfxTime += simDt;
    const vt = sim.vfxTime;

    // Exact battle stage vectors (#8 contract)
    const stageYaw = rb.stageYaw;
    const fwdX = -Math.sin(stageYaw);
    const fwdZ = -Math.cos(stageYaw);
    const rightX = Math.cos(stageYaw);
    const rightZ = -Math.sin(stageYaw);

    const heroHomeX = rb.stageCenterX - fwdX * BATTLE_HALF_SPAN;
    const heroHomeZ = rb.stageCenterZ - fwdZ * BATTLE_HALF_SPAN;
    const heroX = heroHomeX + fwdX * cin.heroOffsetFwd + rightX * cin.heroOffsetSide;
    const heroZ = heroHomeZ + fwdZ * cin.heroOffsetFwd + rightZ * cin.heroOffsetSide;
    const heroGroundY = getWalkableHeight(heroX, heroZ).height;
    const heroY = heroGroundY + cin.heroJumpY;

    // Enemy slot positions
    const e0X = rb.stageCenterX + fwdX * BATTLE_HALF_SPAN - rightX * BATTLE_ENEMY_LATERAL;
    const e0Z = rb.stageCenterZ + fwdZ * BATTLE_HALF_SPAN - rightZ * BATTLE_ENEMY_LATERAL;
    const e0Y = getWalkableHeight(e0X, e0Z).height;

    const e1X = rb.stageCenterX + fwdX * BATTLE_HALF_SPAN + rightX * BATTLE_ENEMY_LATERAL;
    const e1Z = rb.stageCenterZ + fwdZ * BATTLE_HALF_SPAN + rightZ * BATTLE_ENEMY_LATERAL;
    const e1Y = getWalkableHeight(e1X, e1Z).height;

    const enemies = store.battle.enemies;
    const clampedTargetIdx = cin.targetIndex === 1 ? 1 : 0;
    const targetSlot = enemies[clampedTargetIdx]?.slotIndex ?? clampedTargetIdx;
    const targetX = targetSlot === 0 ? e0X : e1X;
    const targetZ = targetSlot === 0 ? e0Z : e1Z;
    const targetY = targetSlot === 0 ? e0Y : e1Y;
    const targetChestY = targetY + 1.28;

    const enemyMidX = (e0X + e1X) * 0.5;
    const enemyMidZ = (e0Z + e1Z) * 0.5;
    const enemyMidY = getWalkableHeight(enemyMidX, enemyMidZ).height;

    const kind: BattleCinematicKind = hasActiveCin ? cin.kind : 'none';
    const subPhase: BattleCinematicSubPhase = hasActiveCin ? cin.subPhase : 'none';
    const prog = hasActiveCin ? clamp01(cin.progress) : 0;
    const phProg = hasActiveCin ? clamp01(cin.phaseProgress) : 0;
    const isCrit = hasActiveCin ? cin.isCrit : false;
    const skillSlot: SkillSlot = kind === 'skill' ? resolveSkillSlot(cin.skillId) : 'none';

    // Detect fresh cinematic launch to reset one-shot burst latches cleanly
    if (
      kind !== sim.prevKind ||
      (cin && cin.skillId !== sim.prevSkillId) ||
      prog < sim.prevProgress - 0.25
    ) {
      sim.sparksFired = false;
      sim.debrisFired = false;
      sim.sprayFired = false;
      sim.alignDebrisFired = false;
      sim.requiemShardsFired = false;
      sim.debrisActive = false;
      sim.sprayActive = false;
      sim.alignDebrisActive = false;
      sim.reqShardActive = false;
      const alive0 = enemies[0]?.alive ?? true;
      const alive1 = enemies[1]?.alive ?? true;
      sim.aoeSlot0Active = alive0 || (!alive0 && !alive1);
      sim.aoeSlot1Active = alive1 || (!alive0 && !alive1);
    }

    // Helper: spawn 24 radial sparks + 12 wisps at (ox, oy, oz)
    const triggerImpactSparkBurst = (
      ox: number,
      oy: number,
      oz: number,
      primaryHex: number,
      wispHex: number,
      speedMul: number
    ) => {
      assets.sparkMat.color.setHex(primaryHex);
      assets.wispMat.color.setHex(wispHex);
      for (let i = 0; i < SPARK_COUNT; i++) {
        const i3 = i * 3;
        const theta = (i / SPARK_COUNT) * Math.PI * 2 + (nextRand() - 0.5) * 0.35;
        const elev = (nextRand() - 0.25) * 1.15;
        const spd = (3.8 + nextRand() * 6.2) * speedMul;
        const cosE = Math.cos(elev);
        // Fan out radially biased slightly back along strike tangent & away from hero
        const vx = Math.cos(theta) * cosE * spd + fwdX * (1.2 + nextRand() * 2.2);
        const vy = Math.sin(elev) * spd + 1.6 + nextRand() * 2.4;
        const vz = Math.sin(theta) * cosE * spd + fwdZ * (1.2 + nextRand() * 2.2);

        sim.sparkPos[i3] = ox + (nextRand() - 0.5) * 0.28;
        sim.sparkPos[i3 + 1] = oy + (nextRand() - 0.5) * 0.28;
        sim.sparkPos[i3 + 2] = oz + (nextRand() - 0.5) * 0.28;
        sim.sparkVel[i3] = vx;
        sim.sparkVel[i3 + 1] = vy;
        sim.sparkVel[i3 + 2] = vz;
        sim.sparkLife[i] = 0;
        sim.sparkMaxLife[i] = 0.42 + nextRand() * 0.36;
        sim.sparkScale[i] = 0.68 + nextRand() * 0.85;
      }
      for (let i = 0; i < WISP_COUNT; i++) {
        const i3 = i * 3;
        const a = (i / WISP_COUNT) * Math.PI * 2 + nextRand() * 0.4;
        const spd = (1.6 + nextRand() * 2.8) * speedMul;
        sim.wispPos[i3] = ox + Math.cos(a) * 0.25;
        sim.wispPos[i3 + 1] = oy + (nextRand() - 0.4) * 0.35;
        sim.wispPos[i3 + 2] = oz + Math.sin(a) * 0.25;
        sim.wispVel[i3] = Math.cos(a) * spd;
        sim.wispVel[i3 + 1] = 1.4 + nextRand() * 2.4;
        sim.wispVel[i3 + 2] = Math.sin(a) * spd;
        sim.wispLife[i] = 0;
        sim.wispMaxLife[i] = 0.55 + nextRand() * 0.38;
      }
      sim.sparksAlive = true;
    };

    // Hide all bespoke spectacle groups by default; re-enable active ones cleanly
    if (slashGroupRef.current) slashGroupRef.current.visible = false;
    if (shockwaveGroupRef.current) shockwaveGroupRef.current.visible = false;
    if (parryGroupRef.current) parryGroupRef.current.visible = false;
    if (briseGroupRef.current) briseGroupRef.current.visible = false;
    if (egideGroupRef.current) egideGroupRef.current.visible = false;
    if (estocGroupRef.current) estocGroupRef.current.visible = false;
    if (harponGroupRef.current) harponGroupRef.current.visible = false;
    if (gwerzGroupRef.current) gwerzGroupRef.current.visible = false;
    if (healGroupRef.current) healGroupRef.current.visible = false;
    if (marqueGroupRef.current) marqueGroupRef.current.visible = false;
    if (roncesGroupRef.current) roncesGroupRef.current.visible = false;
    if (alignGroupRef.current) alignGroupRef.current.visible = false;
    if (vagueGroupRef.current) vagueGroupRef.current.visible = false;
    if (requiemGroupRef.current) requiemGroupRef.current.visible = false;
    if (moissonGroupRef.current) moissonGroupRef.current.visible = false;

    let impactLightIntensity = 0;
    let impactLightColorHex = 0x6ef7eb;
    let impactLightX = targetX;
    let impactLightY = targetChestY;
    let impactLightZ = targetZ;

    let castLightIntensity = 0;
    let castLightColorHex = 0xf5c85b;
    let castLightX = heroX;
    let castLightY = heroY + 1.35;
    let castLightZ = heroZ;

    const impactJustTriggered =
      !!cin &&
      ((cin.impactTriggered && !sim.prevImpactTriggered) ||
        (subPhase === 'impact_slowmo' && !sim.sparksFired));

    // =========================================================================
    // 1. BASIC ATTACK & PARRY COUNTER — CURVED SLASH RIBBON + SHOCKWAVE + CLASH
    // =========================================================================
    if (kind === 'basic_attack' || kind === 'parry_counter') {
      const isParry = kind === 'parry_counter';
      const isGolden = isParry || isCrit;

      // Perfect Parry Clash Flash right at hero's weapon guard during windup / early approach
      if (isParry && (subPhase === 'windup' || (subPhase === 'approach' && phProg < 0.45))) {
        const clashGroup = parryGroupRef.current;
        if (clashGroup) {
          clashGroup.visible = true;
          const guardX = heroX + fwdX * 0.68 + rightX * 0.12;
          const guardZ = heroZ + fwdZ * 0.68 + rightZ * 0.12;
          const guardY = heroY + 1.3;
          clashGroup.position.set(guardX, guardY, guardZ);
          clashGroup.lookAt(state.camera.position);

          const clashT =
            subPhase === 'windup' ? phProg : 1.0 + phProg / 0.45; // 0..1 windup, 1..2 fade
          const flashPeak =
            subPhase === 'windup'
              ? easeOutBack(Math.min(1, phProg * 2.4))
              : Math.max(0, 1 - (phProg / 0.45) * 1.15);

          if (parryStarGroupRef.current) {
            const starScale = 0.45 + flashPeak * 1.15;
            parryStarGroupRef.current.scale.setScalar(starScale);
            parryStarGroupRef.current.rotation.z = clashT * 0.55;
          }
          assets.parryWhiteGoldMat.opacity = clamp01(flashPeak * 1.1);
          assets.parryGoldMat.opacity = clamp01(flashPeak * 0.92);

          if (parryRingRef.current) {
            const ringExp = 0.25 + clamp01(clashT * 0.72) * 1.95;
            parryRingRef.current.scale.setScalar(ringExp);
            assets.parryRingMat.opacity = clamp01((1 - clashT * 0.55) * 0.95);
          }

          // 16 radial comic ink & golden steel speed-sparks
          const rayBurst = clamp01(clashT * 0.85);
          assets.parryInkRayMat.opacity = clamp01((1 - rayBurst * 0.8) * 0.9);
          for (let i = 0; i < PARRY_RAY_COUNT; i++) {
            const ray = parryRayRefs.current[i];
            if (!ray) continue;
            const ang = assets.parryRayAngles[i];
            const dist = 0.22 + easeOutCubic(rayBurst) * (1.25 * assets.parryRayLens[i]);
            ray.position.set(Math.cos(ang) * dist, Math.sin(ang) * dist, 0.05);
            ray.rotation.set(0, 0, ang - Math.PI * 0.5);
            const lenS = (0.55 + flashPeak * 1.1) * assets.parryRayLens[i];
            ray.scale.set(0.85, lenS, 0.85);
          }

          castLightIntensity = 8.5 * flashPeak;
          castLightColorHex = 0xffe07d;
          castLightX = guardX;
          castLightY = guardY;
          castLightZ = guardZ;
        }
      }

      // Dynamic Curved Weapon Slash Ribbon sweeping violently through target
      const showSlash =
        (subPhase === 'approach' && phProg > 0.78) ||
        subPhase === 'impact_slowmo' ||
        (subPhase === 'follow_through' && phProg < 0.72);

      if (showSlash && slashGroupRef.current) {
        slashGroupRef.current.visible = true;
        // Center pivot slightly behind target so the 0.95..2.25m arc slices cleanly across target's chest toward hero/camera
        slashGroupRef.current.position.set(
          targetX + fwdX * 1.05,
          targetChestY,
          targetZ + fwdZ * 1.05
        );
        slashGroupRef.current.rotation.set(0, stageYaw, 0);

        let slashSweep = 0;
        let slashAlpha = 1;
        if (subPhase === 'approach') {
          slashSweep = ((phProg - 0.78) / 0.22) * 0.34;
          slashAlpha = smoothstep01((phProg - 0.78) / 0.22);
        } else if (subPhase === 'impact_slowmo') {
          slashSweep = 0.34 + phProg * 0.68;
          slashAlpha = 1.0;
        } else {
          slashSweep = 1.02 + (phProg / 0.72) * 0.38;
          slashAlpha = 1.0 - smoothstep01(phProg / 0.72);
        }

        const edgeHex = isGolden ? 0xffd562 : 0x70f8eb;
        const hotHex = isGolden ? 0xfff8dc : 0xe4fffd;
        assets.slashMainMat.uniforms.uProgress.value = slashSweep;
        assets.slashMainMat.uniforms.uOpacity.value = slashAlpha * 0.96;
        assets.slashMainMat.uniforms.uEdgeColor.value.setHex(edgeHex);
        assets.slashMainMat.uniforms.uHotColor.value.setHex(hotHex);

        if (slashMainRef.current) {
          const sScale = isParry ? 1.38 : isCrit ? 1.24 : 1.08;
          slashMainRef.current.scale.setScalar(sScale);
          slashMainRef.current.rotation.set(
            isParry ? 0.22 : 0.14,
            (slashSweep - 0.5) * 0.75,
            isParry ? -0.62 : -0.38
          );
        }

        // Secondary crossed counter/crit cleave ribbon
        if (slashCrossRef.current) {
          const showCross = isGolden && slashSweep > 0.18;
          slashCrossRef.current.visible = showCross;
          if (showCross) {
            assets.slashCrossMat.uniforms.uProgress.value = Math.max(0, slashSweep - 0.14);
            assets.slashCrossMat.uniforms.uOpacity.value = slashAlpha * 0.88;
            assets.slashCrossMat.uniforms.uEdgeColor.value.setHex(0xffc948);
            assets.slashCrossMat.uniforms.uHotColor.value.setHex(0xfffbe6);
            slashCrossRef.current.scale.setScalar(isParry ? 1.32 : 1.14);
            slashCrossRef.current.rotation.set(-0.2, -(slashSweep - 0.5) * 0.65, 0.56);
          }
        }

        impactLightIntensity = (isParry ? 8.2 : isCrit ? 6.8 : 4.8) * slashAlpha;
        impactLightColorHex = isGolden ? 0xffcf5a : 0x6af5ea;
      }

      // Trigger 24 slow-mo impact sparks + 12 wisps right on impact beat
      if (impactJustTriggered && !sim.sparksFired) {
        sim.sparksFired = true;
        triggerImpactSparkBurst(
          targetX,
          targetChestY,
          targetZ,
          isGolden ? 0xffda6e : 0x70f8ec,
          isGolden ? 0xffaa38 : 0x4de6dc,
          isParry ? 1.28 : isCrit ? 1.15 : 0.95
        );
      }

      // Ground dark-fantasy inked shockwave ring on heavy / crit / counter impacts
      if ((isGolden || subPhase === 'impact_slowmo') && (subPhase === 'impact_slowmo' || subPhase === 'follow_through')) {
        const swGroup = shockwaveGroupRef.current;
        if (swGroup) {
          swGroup.visible = true;
          swGroup.position.set(targetX, targetY + 0.06, targetZ);
          const swT =
            subPhase === 'impact_slowmo' ? phProg * 0.72 : 0.72 + phProg * 0.28;
          const swEase = easeOutCubic(swT);
          const swFade = clamp01(1 - swT * 0.95);
          const maxR = isParry ? 3.8 : isCrit ? 3.2 : 2.35;

          if (shockInkRingRef.current) {
            shockInkRingRef.current.scale.setScalar(0.45 + swEase * maxR);
            assets.shockInkMat.opacity = swFade * 0.78;
          }
          if (shockGlowRingRef.current) {
            shockGlowRingRef.current.scale.setScalar(0.32 + swEase * (maxR * 0.92));
            assets.shockGlowMat.color.setHex(isGolden ? 0xffd666 : 0x76fff2);
            assets.shockGlowMat.opacity = swFade * 0.92;
          }
        }
      }
    }

    // =========================================================================
    // 2. ALL 8 BESPOKE SIGNATURE CLASS RUNIC SPELL SPECTACLES
    // =========================================================================
    if (kind === 'skill') {
      // -----------------------------------------------------------------------
      // 2a. BRISE-MENHIR (Garde-Menhir): 10 Jagged Granite Spires + Lightning + Quake + Debris
      // -----------------------------------------------------------------------
      if (skillSlot === 'brise-menhir' && briseGroupRef.current) {
        briseGroupRef.current.visible = true;

        // Hero launch runic circle during windup & aerial leap approach
        if (briseHeroRingRef.current) {
          const showLaunch = subPhase === 'windup' || subPhase === 'approach';
          briseHeroRingRef.current.visible = showLaunch;
          if (showLaunch) {
            const p = subPhase === 'windup' ? phProg : 1 - phProg * 0.7;
            briseHeroRingRef.current.position.set(heroX, heroGroundY + 0.06, heroZ);
            briseHeroRingRef.current.rotation.set(-Math.PI * 0.5, 0, vt * 1.4);
            briseHeroRingRef.current.scale.setScalar(1.4 + p * 1.2);
            assets.briseHeroRingMat.opacity = clamp01(p * 0.85);
            castLightIntensity = 4.2 * p;
            castLightColorHex = 0x58f7e8;
          }
        }

        // Eruption timing envelope
        let erupt = 0;
        let fade = 1;
        if (subPhase === 'windup') {
          erupt = 0;
          fade = phProg * 0.45;
        } else if (subPhase === 'approach') {
          erupt = phProg * 0.08;
          fade = 0.45 + phProg * 0.35;
        } else if (subPhase === 'impact_slowmo') {
          erupt = 0.08 + easeOutBack(Math.min(1, phProg * 2.8)) * 0.92;
          fade = 1.0;
        } else if (subPhase === 'follow_through') {
          erupt = 1.0 - smoothstep01(phProg) * 0.32;
          fade = 1.0 - phProg * 0.45;
        } else {
          erupt = Math.max(0, 0.68 * (1 - smoothstep01(phProg)));
          fade = 1.0 - smoothstep01(phProg);
        }

        // Spawn 16 flying dark stone debris chunks + sparks right on smash impact
        if (impactJustTriggered && !sim.debrisFired) {
          sim.debrisFired = true;
          sim.sparksFired = true;
          sim.debrisActive = true;
          triggerImpactSparkBurst(targetX, targetY + 0.65, targetZ, 0x72fff0, 0x3ec8be, 1.35);

          for (let i = 0; i < DEBRIS_COUNT; i++) {
            const i3 = i * 3;
            const a = (i / DEBRIS_COUNT) * Math.PI * 2 + (nextRand() - 0.5) * 0.35;
            const rad = 0.4 + nextRand() * 1.1;
            const hSpd = 2.4 + nextRand() * 4.2;
            sim.debrisPos[i3] = targetX + Math.cos(a) * rad;
            sim.debrisPos[i3 + 1] = targetY + 0.15 + nextRand() * 0.3;
            sim.debrisPos[i3 + 2] = targetZ + Math.sin(a) * rad;
            sim.debrisVel[i3] = Math.cos(a) * hSpd;
            sim.debrisVel[i3 + 1] = 4.6 + nextRand() * 4.8;
            sim.debrisVel[i3 + 2] = Math.sin(a) * hSpd;
            sim.debrisRot[i3] = nextRand() * 6;
            sim.debrisRot[i3 + 1] = nextRand() * 6;
            sim.debrisRot[i3 + 2] = nextRand() * 6;
            sim.debrisAngVel[i3] = (nextRand() - 0.5) * 9.5;
            sim.debrisAngVel[i3 + 1] = (nextRand() - 0.5) * 9.5;
            sim.debrisAngVel[i3 + 2] = (nextRand() - 0.5) * 9.5;
            sim.debrisScale[i] = 0.72 + nextRand() * 1.15;
          }
        }

        // Position & erupt the 10 jagged granite rock spires in a circle around target
        assets.spireRuneMat.opacity = clamp01(fade * (0.75 + Math.sin(vt * 14) * 0.2));
        for (let i = 0; i < SPIRE_COUNT; i++) {
          const spire = briseSpireRefs.current[i];
          if (!spire) continue;
          const cfg = assets.spireConfigs[i];
          const localErupt = clamp01((erupt - cfg.delay) / (1 - cfg.delay));
          spire.visible = localErupt > 0.01;
          if (!spire.visible) continue;

          const sx = targetX + Math.cos(cfg.angle) * cfg.radius;
          const sz = targetZ + Math.sin(cfg.angle) * cfg.radius;
          const sy = getWalkableHeight(sx, sz).height;
          const buryDepth = -cfg.height * 1.08;
          spire.position.set(sx, THREE.MathUtils.lerp(buryDepth, sy - 0.12, localErupt), sz);
          // Tilt slightly outward away from epicenter
          spire.rotation.set(0, -cfg.angle + Math.PI * 0.5, 0);
          spire.rotateX(cfg.tiltOut);
          spire.scale.set(1, 0.35 + localErupt * 0.65, 1);
        }

        // Crackling cyan runic lightning arcs (LineSegments updated in-place on slow-mo tick!)
        if (briseLightningRef.current) {
          const showBolts =
            subPhase === 'impact_slowmo' || (subPhase === 'follow_through' && phProg < 0.75);
          briseLightningRef.current.visible = showBolts;
          if (showBolts) {
            assets.lightningMat.opacity =
              subPhase === 'impact_slowmo' ? 0.96 : (1 - phProg / 0.75) * 0.85;
            sim.lightningTick -= simDt;
            if (sim.lightningTick <= 0) {
              sim.lightningTick = 0.042;
              const verts = assets.lightningVerts;
              let cursor = 0;
              for (let b = 0; b < LIGHTNING_BOLTS; b++) {
                const cfgA = assets.spireConfigs[b];
                const cfgB = assets.spireConfigs[(b + 3) % SPIRE_COUNT];
                const jumpSpireToSpire = b % 2 === 1;

                const ax = jumpSpireToSpire
                  ? targetX + Math.cos(cfgA.angle) * cfgA.radius
                  : targetX + (nextRand() - 0.5) * 0.45;
                const az = jumpSpireToSpire
                  ? targetZ + Math.sin(cfgA.angle) * cfgA.radius
                  : targetZ + (nextRand() - 0.5) * 0.45;
                const ay = jumpSpireToSpire
                  ? targetY + cfgA.height * 0.78 * Math.min(1, erupt)
                  : targetY + 0.18;

                const bx = targetX + Math.cos(cfgB.angle) * cfgB.radius;
                const bz = targetZ + Math.sin(cfgB.angle) * cfgB.radius;
                const by = targetY + cfgB.height * 0.88 * Math.min(1, erupt);

                let px = ax;
                let py = ay;
                let pz = az;
                for (let s = 1; s <= LIGHTNING_SEGS; s++) {
                  const u = s / LIGHTNING_SEGS;
                  const jitter = s < LIGHTNING_SEGS ? 0.34 : 0;
                  const nx = THREE.MathUtils.lerp(ax, bx, u) + (nextRand() - 0.5) * jitter;
                  const ny =
                    THREE.MathUtils.lerp(ay, by, u) +
                    Math.sin(u * Math.PI) * 0.35 +
                    (nextRand() - 0.5) * jitter;
                  const nz = THREE.MathUtils.lerp(az, bz, u) + (nextRand() - 0.5) * jitter;

                  verts[cursor++] = px;
                  verts[cursor++] = py;
                  verts[cursor++] = pz;
                  verts[cursor++] = nx;
                  verts[cursor++] = ny;
                  verts[cursor++] = nz;

                  px = nx;
                  py = ny;
                  pz = nz;
                }
              }
              (assets.lightningGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
            }
          }
        }

        // Dual concentric ground shockwave rings
        const quakeProg =
          subPhase === 'impact_slowmo'
            ? phProg * 0.75
            : subPhase === 'follow_through'
            ? 0.75 + phProg * 0.25
            : subPhase === 'approach'
            ? phProg * 0.15
            : 0;
        const showQuake = subPhase !== 'windup' && subPhase !== 'return';
        if (briseQuakeInnerRef.current && briseQuakeOuterRef.current) {
          briseQuakeInnerRef.current.visible = showQuake;
          briseQuakeOuterRef.current.visible = showQuake;
          if (showQuake) {
            const qEase = easeOutCubic(quakeProg);
            const qFade = clamp01(1 - quakeProg * 0.88);
            briseQuakeInnerRef.current.position.set(targetX, targetY + 0.08, targetZ);
            briseQuakeInnerRef.current.scale.setScalar(0.55 + qEase * 3.15);
            assets.shockGlowMat.color.setHex(0x6cf8ee);
            assets.shockGlowMat.opacity = qFade * 0.94;

            briseQuakeOuterRef.current.position.set(targetX, targetY + 0.05, targetZ);
            briseQuakeOuterRef.current.scale.setScalar(0.85 + qEase * 4.35);
            assets.shockInkMat.opacity = qFade * 0.84;
          }
        }

        // Update 16 flying stone debris chunks in slow-mo (simDt!)
        for (let i = 0; i < DEBRIS_COUNT; i++) {
          const chunk = briseDebrisRefs.current[i];
          if (!chunk) continue;
          if (!sim.debrisActive || subPhase === 'windup' || subPhase === 'approach') {
            chunk.visible = false;
            continue;
          }
          const i3 = i * 3;
          sim.debrisVel[i3 + 1] -= 10.5 * simDt;
          sim.debrisPos[i3] += sim.debrisVel[i3] * simDt;
          sim.debrisPos[i3 + 1] += sim.debrisVel[i3 + 1] * simDt;
          sim.debrisPos[i3 + 2] += sim.debrisVel[i3 + 2] * simDt;

          const floorY = targetY + 0.06;
          if (sim.debrisPos[i3 + 1] < floorY) {
            sim.debrisPos[i3 + 1] = floorY;
            sim.debrisVel[i3] *= 0.45;
            sim.debrisVel[i3 + 1] = Math.abs(sim.debrisVel[i3 + 1]) * 0.25;
            sim.debrisVel[i3 + 2] *= 0.45;
          }

          sim.debrisRot[i3] += sim.debrisAngVel[i3] * simDt;
          sim.debrisRot[i3 + 1] += sim.debrisAngVel[i3 + 1] * simDt;
          sim.debrisRot[i3 + 2] += sim.debrisAngVel[i3 + 2] * simDt;

          chunk.visible = fade > 0.05;
          chunk.position.set(sim.debrisPos[i3], sim.debrisPos[i3 + 1], sim.debrisPos[i3 + 2]);
          chunk.rotation.set(sim.debrisRot[i3], sim.debrisRot[i3 + 1], sim.debrisRot[i3 + 2]);
          chunk.scale.setScalar(sim.debrisScale[i] * clamp01(fade * 1.25));
        }

        impactLightIntensity = subPhase === 'impact_slowmo' ? 8.5 : 4.2 * fade;
        impactLightColorHex = 0x62f8ec;
        impactLightY = targetY + 1.45;
      }

      // -----------------------------------------------------------------------
      // 2b. ÉGIDE DE GRANIT (Garde-Menhir): 6 Carved Monolith Shield Slabs Around Hero
      // -----------------------------------------------------------------------
      else if (skillSlot === 'egide-granit' && egideGroupRef.current) {
        egideGroupRef.current.visible = true;
        egideGroupRef.current.position.set(heroX, heroGroundY, heroZ);

        let rise = 0;
        let radius = 1.72;
        let slabScale = 1.0;
        let spinSpeed = 0.7;
        let pulseAlpha = 1.0;

        if (subPhase === 'windup') {
          rise = smoothstep01(phProg) * 0.28;
          radius = 1.88;
          pulseAlpha = phProg;
        } else if (subPhase === 'approach') {
          rise = 0.28 + easeOutBack(phProg) * 0.72;
          radius = THREE.MathUtils.lerp(1.88, 1.65, phProg);
          pulseAlpha = 0.85 + phProg * 0.15;
        } else if (subPhase === 'impact_slowmo') {
          rise = 1.0;
          radius = 1.65 - Math.sin(phProg * Math.PI) * 0.12;
          spinSpeed = 1.35;
          pulseAlpha = 1.0;
        } else if (subPhase === 'follow_through') {
          // Crystallize majestically inward into the hero's armor!
          const c = smoothstep01(phProg);
          rise = 1.0;
          radius = THREE.MathUtils.lerp(1.65, 0.56, c);
          slabScale = THREE.MathUtils.lerp(1.0, 0.42, c);
          spinSpeed = 2.4;
          pulseAlpha = 1.0 - c * 0.45;
        } else {
          const c = smoothstep01(phProg);
          rise = 1.0 - c * 0.4;
          radius = THREE.MathUtils.lerp(0.56, 0.28, c);
          slabScale = Math.max(0.01, 0.42 * (1 - c));
          pulseAlpha = 1.0 - c;
        }

        // Gold <-> Cold Cyan rune pulse
        const goldCyanMix = 0.5 + 0.5 * Math.sin(vt * 5.2);
        assets.monolithPulseMat.color.setHex(goldCyanMix > 0.5 ? 0xf5cc62 : 0x6ef7eb);
        assets.monolithPulseMat.opacity = clamp01(pulseAlpha * (0.72 + goldCyanMix * 0.28));
        assets.monolithMat.emissive.setHex(goldCyanMix > 0.5 ? 0x6b501c : 0x1b5e5a);
        assets.monolithMat.emissiveIntensity = 0.35 + pulseAlpha * 0.55;

        if (egideRingSpinRef.current) {
          egideRingSpinRef.current.rotation.y = stageYaw + vt * spinSpeed;
        }

        for (let i = 0; i < MONOLITH_COUNT; i++) {
          const slab = egideMonolithRefs.current[i];
          if (!slab) continue;
          const a = (i / MONOLITH_COUNT) * Math.PI * 2;
          const yLift = THREE.MathUtils.lerp(-2.25, 0.04, rise) + Math.sin(vt * 2.8 + i) * 0.05;
          slab.position.set(Math.cos(a) * radius, yLift, Math.sin(a) * radius);
          slab.rotation.set(
            subPhase === 'follow_through' ? -0.18 * phProg : 0.06,
            -a + Math.PI * 0.5,
            0
          );
          slab.scale.setScalar(slabScale);
        }

        if (egideHexBaseRef.current) {
          egideHexBaseRef.current.rotation.set(-Math.PI * 0.5, 0, -vt * 0.5);
          egideHexBaseRef.current.scale.setScalar((radius / 1.65) * 1.06);
          assets.egideHexBaseMat.opacity = clamp01(pulseAlpha * 0.88);
        }

        if (egideWardDomeRef.current) {
          egideWardDomeRef.current.rotation.y = -vt * 0.85;
          egideWardDomeRef.current.scale.set(radius / 1.68, rise * slabScale, radius / 1.68);
          assets.wardDomeMat.opacity = clamp01(pulseAlpha * 0.24);
        }

        // 12 spiraling golden-cyan rune motes ascending around the monolith ring
        for (let i = 0; i < MONOLITH_MOTE_COUNT; i++) {
          const mote = egideMoteRefs.current[i];
          if (!mote) continue;
          const cycle = (vt * 0.65 + i / MONOLITH_MOTE_COUNT) % 1;
          const a = (i / MONOLITH_MOTE_COUNT) * Math.PI * 2 + vt * 1.9;
          const mr = radius * (0.85 + Math.sin(cycle * Math.PI) * 0.18);
          mote.position.set(Math.cos(a) * mr, 0.15 + cycle * 2.45, Math.sin(a) * mr);
          mote.scale.setScalar(Math.sin(cycle * Math.PI) * 1.15 * pulseAlpha);
        }

        castLightIntensity = 6.2 * pulseAlpha;
        castLightColorHex = goldCyanMix > 0.5 ? 0xf2c55a : 0x62f5ea;
        castLightX = heroX;
        castLightY = heroGroundY + 1.35;
        castLightZ = heroZ;
      }

      // -----------------------------------------------------------------------
      // 2c. ESTOC D'ÉCUME (Passeur d'Écume): 3 Crisscrossing Suspended Sea-Foam Slashes + Sea-Spray Burst
      // -----------------------------------------------------------------------
      else if (skillSlot === 'estoc-ecume' && estocGroupRef.current) {
        estocGroupRef.current.visible = true;

        // Flash-step sea-mist wake rings trailing hero during approach
        for (let i = 0; i < 3; i++) {
          const wake = estocWakeRefs.current[i];
          if (!wake) continue;
          const showWake = subPhase === 'approach' || (subPhase === 'impact_slowmo' && phProg < 0.35);
          wake.visible = showWake;
          if (showWake) {
            const frac = 0.22 + i * 0.26;
            const wx = THREE.MathUtils.lerp(heroHomeX, targetX, frac);
            const wz = THREE.MathUtils.lerp(heroHomeZ, targetZ, frac);
            const wy = getWalkableHeight(wx, wz).height + 0.95;
            wake.position.set(wx, wy, wz);
            wake.rotation.set(0, stageYaw, vt * 1.8 + i);
            const wf = subPhase === 'approach' ? clamp01((phProg - frac * 0.6) * 2.5) : 1 - phProg / 0.35;
            wake.scale.setScalar(0.55 + wf * 1.1);
            assets.estocWakeMat.opacity = clamp01(wf * 0.55);
          }
        }

        // 3 Dramatic crisscrossing translucent sea-foam & silver-steel slash planes (X + horizontal bisect)
        const showPlanes =
          subPhase === 'impact_slowmo' || (subPhase === 'follow_through' && phProg < 0.42);
        const estocCamYaw = Math.atan2(
          state.camera.position.x - targetX,
          state.camera.position.z - targetZ
        );

        const shatterFade =
          subPhase === 'follow_through' ? Math.max(0, 1 - phProg / 0.42) : 1.0;
        assets.estocFoamMat.opacity = clamp01(0.95 * shatterFade);
        assets.estocInkCoreMat.opacity = clamp01(0.86 * shatterFade);

        for (let i = 0; i < 3; i++) {
          const pGrp =
            i === 0 ? estocPlane0Ref.current : i === 1 ? estocPlane1Ref.current : estocPlane2Ref.current;
          if (!pGrp) continue;
          const localOpen =
            subPhase === 'impact_slowmo'
              ? clamp01((phProg - ESTOC_THRESHOLDS[i]) / 0.22)
              : 1.0;
          pGrp.visible = showPlanes && localOpen > 0.01;
          if (!pGrp.visible) continue;

          // Suspend dramatically right around target chest facing the slow-mo camera with micro tension shiver!
          const shiver = Math.sin(vt * 38 + i * 2.1) * 0.015;
          pGrp.position.set(
            targetX - fwdX * (0.18 - i * 0.08),
            targetChestY + ESTOC_Y_OFFSETS[i] + shiver,
            targetZ - fwdZ * (0.18 - i * 0.08)
          );
          pGrp.rotation.set(0, estocCamYaw, ESTOC_ROLLS[i]);
          const snapLen = easeOutBack(localOpen) * (subPhase === 'follow_through' ? 1 + phProg * 0.5 : 1.0);
          const snapThick =
            subPhase === 'follow_through'
              ? Math.max(0.08, 1 - phProg * 2.1)
              : 0.72 + Math.sin(localOpen * Math.PI * 0.5) * 0.45;
          pGrp.scale.set(snapLen, snapThick, 1);
        }

        // Fire sparks on impact AND explode 36 swirling white sea-spray droplets on follow-through!
        if (impactJustTriggered && !sim.sparksFired) {
          sim.sparksFired = true;
          triggerImpactSparkBurst(targetX, targetChestY, targetZ, 0xcffaff, 0x6be5f5, 1.15);
        }

        if (
          (subPhase === 'follow_through' || (subPhase === 'impact_slowmo' && phProg > 0.82)) &&
          !sim.sprayFired
        ) {
          sim.sprayFired = true;
          sim.sprayActive = true;
          for (let i = 0; i < SPRAY_COUNT; i++) {
            const i3 = i * 3;
            // Start along the 3 crisscross slash lines, then explode into a swirling sea-spray vortex!
            const slashPick = i % 3;
            const along = ((i / SPRAY_COUNT) * 2 - 1) * 1.45;
            const roll = ESTOC_ROLLS[slashPick];
            const ox = targetX + rightX * (Math.cos(roll) * along);
            const oy = targetChestY + Math.sin(roll) * along + (nextRand() - 0.5) * 0.22;
            const oz = targetZ + rightZ * (Math.cos(roll) * along);

            const swirlA = (i / SPRAY_COUNT) * Math.PI * 2;
            const spd = 2.6 + nextRand() * 4.4;
            sim.sprayPos[i3] = ox;
            sim.sprayPos[i3 + 1] = oy;
            sim.sprayPos[i3 + 2] = oz;
            sim.sprayVel[i3] = Math.cos(swirlA) * spd - rightX * 0.8;
            sim.sprayVel[i3 + 1] = 1.2 + nextRand() * 3.4;
            sim.sprayVel[i3 + 2] = Math.sin(swirlA) * spd - rightZ * 0.8;
            sim.sprayLife[i] = 0;
          }
        }

        // Animate swirling sea-spray droplets
        let anySpray = false;
        for (let i = 0; i < SPRAY_COUNT; i++) {
          const drop = estocSprayRefs.current[i];
          if (!drop) continue;
          if (!sim.sprayActive) {
            drop.visible = false;
            continue;
          }
          sim.sprayLife[i] += dt;
          const u = sim.sprayLife[i] / 0.88;
          if (u >= 1) {
            drop.visible = false;
            continue;
          }
          anySpray = true;
          const i3 = i * 3;
          // Tangential sea-vortex swirl acceleration around target
          const rx = sim.sprayPos[i3] - targetX;
          const rz = sim.sprayPos[i3 + 2] - targetZ;
          sim.sprayVel[i3] += -rz * 5.2 * dt;
          sim.sprayVel[i3 + 2] += rx * 5.2 * dt;
          sim.sprayVel[i3 + 1] -= 4.2 * dt;

          sim.sprayPos[i3] += sim.sprayVel[i3] * dt;
          sim.sprayPos[i3 + 1] += sim.sprayVel[i3 + 1] * dt;
          sim.sprayPos[i3 + 2] += sim.sprayVel[i3 + 2] * dt;

          drop.visible = true;
          drop.position.set(sim.sprayPos[i3], sim.sprayPos[i3 + 1], sim.sprayPos[i3 + 2]);
          drop.rotation.set(vt * 4 + i, vt * 3, i);
          drop.scale.setScalar((1 - u) * (0.85 + (i % 3) * 0.35));
        }
        assets.estocSprayMat.opacity = anySpray ? 0.92 : 0;

        impactLightIntensity = showPlanes ? 6.5 * shatterFade : 2.2;
        impactLightColorHex = 0x8ef5ff;
      }

      // -----------------------------------------------------------------------
      // 2d. HARPON DES ABYSSES (Passeur d'Écume): 2.8m Spectral Harpoon + 18-Link Anchor Chain + Vortex Cone
      // -----------------------------------------------------------------------
      else if (skillSlot === 'harpon-abysses' && harponGroupRef.current) {
        harponGroupRef.current.visible = true;

        // Launch point (hero throwing hand) -> target chest -> piercing past target!
        const launchX = heroX + rightX * 0.36 + fwdX * 0.45;
        const launchY = heroY + 1.48;
        const launchZ = heroZ + rightZ * 0.36 + fwdZ * 0.45;

        const dx = targetX - launchX;
        const dy = targetChestY - launchY;
        const dz = targetZ - launchZ;
        const totalDist = Math.max(0.5, Math.hypot(dx, dy, dz));
        const dirX = dx / totalDist;
        const dirY = dy / totalDist;
        const dirZ = dz / totalDist;

        // Flight fraction along ray: 0 = hero hand, 1.0 = piercing target chest, 1.38 = bursting past wraith!
        let flightFrac = 0;
        let visOpacity = 1.0;
        if (subPhase === 'windup') {
          flightFrac = -0.05 + phProg * 0.08;
          visOpacity = smoothstep01(phProg * 1.8);
        } else if (subPhase === 'approach') {
          flightFrac = 0.03 + easeOutCubic(phProg) * 0.62;
          visOpacity = 1.0;
        } else if (subPhase === 'impact_slowmo') {
          // Bullet-time pierce right through the wraith!
          flightFrac = 0.65 + phProg * 0.62;
          visOpacity = 1.0;
        } else if (subPhase === 'follow_through') {
          flightFrac = 1.27 + phProg * 0.28;
          visOpacity = 1.0 - smoothstep01(phProg);
        } else {
          flightFrac = 1.55;
          visOpacity = Math.max(0, 1 - phProg * 2.5);
        }

        const hx = launchX + dx * flightFrac;
        const hy = launchY + dy * flightFrac;
        const hz = launchZ + dz * flightFrac;

        sim.vDir.set(dirX, dirY, dirZ).normalize();
        sim.qTmp.setFromUnitVectors(FWD_AXIS, sim.vDir);

        if (harponSpearRef.current) {
          harponSpearRef.current.visible = visOpacity > 0.02;
          harponSpearRef.current.position.set(hx, hy, hz);
          harponSpearRef.current.quaternion.copy(sim.qTmp);
          harponSpearRef.current.rotateZ(vt * 6.5);
          harponSpearRef.current.scale.setScalar(visOpacity > 0.15 ? 1.0 : visOpacity / 0.15);
        }

        // Swirling sea-mist cone vortex around the streaking harpoon
        if (harponVortexRef.current) {
          const showVortex = subPhase !== 'windup' && visOpacity > 0.02;
          harponVortexRef.current.visible = showVortex;
          if (showVortex) {
            assets.harponVortexMat.uniforms.uTime.value = vt;
            assets.harponVortexMat.uniforms.uOpacity.value = visOpacity * 0.92;
            harponVortexRef.current.position.set(
              hx - dirX * 0.55,
              hy - dirY * 0.55,
              hz - dirZ * 0.55
            );
            harponVortexRef.current.quaternion.copy(sim.qTmp);
            const vScale = subPhase === 'impact_slowmo' ? 1.18 : 0.92;
            harponVortexRef.current.scale.set(vScale, vScale, 1.05);
          }
        }

        // 18 trailing glowing anchor chain links along dynamic whip Bezier from hero hand to harpoon tail
        const tailX = hx - dirX * 1.25;
        const tailY = hy - dirY * 1.25;
        const tailZ = hz - dirZ * 1.25;
        const chainDist = Math.hypot(tailX - launchX, tailY - launchY, tailZ - launchZ);
        assets.harponChainMat.opacity = clamp01(visOpacity * 0.9);
        assets.harponGlowEdgeMat.opacity = clamp01(visOpacity * 0.94);

        const whipSag = subPhase === 'impact_slowmo' ? 0.16 : 0.34;
        const ctrlX = (launchX + tailX) * 0.5 + rightX * Math.sin(vt * 7.5) * 0.22;
        const ctrlY = (launchY + tailY) * 0.5 - whipSag;
        const ctrlZ = (launchZ + tailZ) * 0.5 + rightZ * Math.sin(vt * 7.5) * 0.22;

        for (let i = 0; i < CHAIN_COUNT; i++) {
          const link = harponChainRefs.current[i];
          if (!link) continue;
          const showLink = visOpacity > 0.04 && chainDist > 0.35;
          link.visible = showLink;
          if (!showLink) continue;

          const u = (i + 0.5) / CHAIN_COUNT;
          const inv = 1 - u;
          const px = inv * inv * launchX + 2 * inv * u * ctrlX + u * u * tailX;
          const py = inv * inv * launchY + 2 * inv * u * ctrlY + u * u * tailY;
          const pz = inv * inv * launchZ + 2 * inv * u * ctrlZ + u * u * tailZ;

          // Curve tangent
          const tx = 2 * inv * (ctrlX - launchX) + 2 * u * (tailX - ctrlX);
          const ty = 2 * inv * (ctrlY - launchY) + 2 * u * (tailY - ctrlY);
          const tz = 2 * inv * (ctrlZ - launchZ) + 2 * u * (tailZ - ctrlZ);
          sim.vA.set(tx, ty, tz).normalize();
          sim.qRoll.setFromUnitVectors(FWD_AXIS, sim.vA);

          link.position.set(px, py, pz);
          link.quaternion.copy(sim.qRoll);
          // Alternate 90° interlocking chain link twist
          link.rotateZ(i % 2 === 0 ? 0 : Math.PI * 0.5);
        }

        // Impact sea-shock ring perpendicular to flight axis at wraith chest
        if (harponImpactRingRef.current) {
          const showHitRing = subPhase === 'impact_slowmo' || subPhase === 'follow_through';
          harponImpactRingRef.current.visible = showHitRing;
          if (showHitRing) {
            const rt = subPhase === 'impact_slowmo' ? phProg * 0.72 : 0.72 + phProg * 0.28;
            harponImpactRingRef.current.position.set(targetX, targetChestY, targetZ);
            harponImpactRingRef.current.quaternion.copy(sim.qTmp);
            harponImpactRingRef.current.scale.setScalar(0.35 + easeOutCubic(rt) * 2.55);
            assets.shockGlowMat.color.setHex(0x88f4ff);
            assets.shockGlowMat.opacity = clamp01((1 - rt) * 0.95);
          }
        }

        if (impactJustTriggered && !sim.sparksFired) {
          sim.sparksFired = true;
          triggerImpactSparkBurst(targetX, targetChestY, targetZ, 0xa8faff, 0x45d4e8, 1.3);
        }

        impactLightIntensity = 7.4 * visOpacity;
        impactLightColorHex = 0x70ecff;
        impactLightX = hx;
        impactLightY = hy;
        impactLightZ = hz;
      }

      // -----------------------------------------------------------------------
      // 2e. GWERZ DE DISSONANCE (Barde-Tisseur): 3 Huge Tilted Celtic Harmonic Rings + 12 Acoustic Pillars
      // -----------------------------------------------------------------------
      else if (skillSlot === 'gwerz-dissonance' && gwerzGroupRef.current) {
        gwerzGroupRef.current.visible = true;

        // Hero expanding golden chord wave pulsing out toward enemy line during windup/approach
        if (gwerzHeroWaveRef.current) {
          const showCastWave = subPhase === 'windup' || subPhase === 'approach';
          gwerzHeroWaveRef.current.visible = showCastWave;
          if (showCastWave) {
            const wt = subPhase === 'windup' ? phProg * 0.45 : 0.45 + phProg * 0.55;
            gwerzHeroWaveRef.current.position.set(
              THREE.MathUtils.lerp(heroX, enemyMidX, wt * 0.85),
              THREE.MathUtils.lerp(heroY + 1.3, enemyMidY + 1.25, wt * 0.85),
              THREE.MathUtils.lerp(heroZ, enemyMidZ, wt * 0.85)
            );
            gwerzHeroWaveRef.current.rotation.set(-Math.PI * 0.5, 0, vt * 1.8);
            gwerzHeroWaveRef.current.scale.setScalar(0.8 + easeOutCubic(wt) * 3.6);
            assets.gwerzRingGoldMat.opacity = clamp01(Math.sin(wt * Math.PI) * 0.92);
          }
        }

        // Main 3 huge gyroscopic Celtic harmonic rings across BOTH enemies
        let ringScale = 0;
        let ringAlpha = 0;
        if (subPhase === 'approach') {
          ringScale = smoothstep01(phProg) * 0.42;
          ringAlpha = phProg * 0.65;
        } else if (subPhase === 'impact_slowmo') {
          ringScale = 0.42 + easeOutBack(Math.min(1, phProg * 1.9)) * 0.68;
          ringAlpha = 1.0;
        } else if (subPhase === 'follow_through') {
          ringScale = 1.1 + phProg * 0.35;
          ringAlpha = 1.0 - smoothstep01(phProg) * 0.72;
        } else if (subPhase === 'return') {
          ringScale = 1.45 + phProg * 0.22;
          ringAlpha = Math.max(0, 0.28 * (1 - phProg));
        }

        assets.gwerzRingGoldMat.opacity = clamp01(ringAlpha * 0.92);
        assets.gwerzRingCyanMat.opacity = clamp01(ringAlpha * 0.86);
        assets.gwerzRimMat.opacity = clamp01(ringAlpha * 0.9);

        for (let i = 0; i < 3; i++) {
          const rGrp =
            i === 0 ? gwerzRing0Ref.current : i === 1 ? gwerzRing1Ref.current : gwerzRing2Ref.current;
          if (!rGrp) continue;
          rGrp.visible = ringAlpha > 0.02;
          if (!rGrp.visible) continue;
          rGrp.position.set(enemyMidX, enemyMidY + 1.25 + (i - 1) * 0.18, enemyMidZ);
          rGrp.rotation.set(GWERZ_TILTS_X[i], stageYaw, GWERZ_TILTS_Z[i]);
          rGrp.rotateZ(vt * GWERZ_SPINS[i] + i * 1.1);
          const s = GWERZ_RADII[i] * ringScale;
          rGrp.scale.set(s, s, s);
        }

        // 12 Shimmering vertical acoustic wave pillars around both wraiths
        assets.acousticPillarMat.uniforms.uTime.value = vt;
        assets.acousticPillarMat.uniforms.uOpacity.value = clamp01(ringAlpha * 0.88);
        for (let i = 0; i < ACOUSTIC_PILLAR_COUNT; i++) {
          const pillar = gwerzPillarRefs.current[i];
          if (!pillar) continue;
          const showPillar = ringAlpha > 0.05;
          pillar.visible = showPillar;
          if (!showPillar) continue;

          const isSlot1 = i >= 6;
          const localIdx = i % 6;
          const cx = isSlot1 ? e1X : e0X;
          const cz = isSlot1 ? e1Z : e0Z;
          const cy = isSlot1 ? e1Y : e0Y;
          const a = (localIdx / 6) * Math.PI * 2 + vt * (isSlot1 ? -0.65 : 0.65);
          const rad = 1.15 + Math.sin(vt * 4.5 + assets.pillarSeeds[i]) * 0.16;
          const hPulse =
            (0.65 + 0.45 * Math.sin(vt * 8.2 + assets.pillarSeeds[i] * 2.1)) *
            clamp01(ringScale * 1.1);

          pillar.position.set(cx + Math.cos(a) * rad, cy, cz + Math.sin(a) * rad);
          pillar.scale.set(0.85, Math.max(0.05, hPulse), 0.85);
        }

        if (impactJustTriggered && !sim.sparksFired) {
          sim.sparksFired = true;
          triggerImpactSparkBurst(enemyMidX, enemyMidY + 1.35, enemyMidZ, 0xffe080, 0x7efaf0, 1.15);
        }

        impactLightIntensity = 6.8 * ringAlpha;
        impactLightColorHex = 0xf5d072;
        impactLightX = enemyMidX;
        impactLightY = enemyMidY + 1.65;
        impactLightZ = enemyMidZ;
        castLightIntensity = subPhase === 'windup' ? 4.4 * phProg : 2.2 * ringAlpha;
        castLightColorHex = 0xffdc7c;
      }

      // -----------------------------------------------------------------------
      // 2f. CHANT D'APAISEMENT (Barde-Tisseur) — Helical Candlelight Embers & Chime Rings
      // (handled via shared sanctuary block right below so lantern_heal shares it cleanly!)
      // -----------------------------------------------------------------------

      // -----------------------------------------------------------------------
      // 2g. MARQUE DE L'ANNWN (Ombrier du Yeun): Colossal Plunging Celtic Seal + Ground Brand
      // -----------------------------------------------------------------------
      else if (skillSlot === 'marque-annwn' && marqueGroupRef.current) {
        marqueGroupRef.current.visible = true;

        let sealY = targetY + 4.4;
        let sealScale = 1.0;
        let sealAlpha = 1.0;
        let beamAlpha = 0.0;
        let brandScale = 0.0;
        let brandAlpha = 0.0;

        if (subPhase === 'windup') {
          sealY = targetY + 4.5 - phProg * 0.4;
          sealScale = 0.35 + easeOutBack(phProg) * 0.72;
          sealAlpha = smoothstep01(phProg * 1.6);
          beamAlpha = phProg * 0.22;
        } else if (subPhase === 'approach') {
          sealY = THREE.MathUtils.lerp(targetY + 4.1, targetY + 2.85, smoothstep01(phProg));
          sealScale = 1.07 + Math.sin(phProg * Math.PI) * 0.08;
          sealAlpha = 1.0;
          beamAlpha = 0.22 + phProg * 0.26;
        } else if (subPhase === 'impact_slowmo') {
          // Dramatic slow-mo plunge crashing down through the wraith to brand the mud!
          const plunge = easeOutCubic(Math.min(1, phProg * 1.45));
          sealY = THREE.MathUtils.lerp(targetY + 2.85, targetY + 0.16, plunge);
          sealScale = 1.08 + plunge * 0.14;
          sealAlpha = 1.0 - Math.max(0, phProg - 0.78) * 3.0;
          beamAlpha = 0.48 * (1 - phProg * 0.45);
          // Ignite etched ground brand right as the colossal seal strikes bottom
          const brandIgnite = clamp01((phProg - 0.35) / 0.42);
          brandScale = 0.45 + easeOutBack(brandIgnite) * 0.72;
          brandAlpha = brandIgnite;
        } else if (subPhase === 'follow_through') {
          sealY = targetY + 0.14;
          sealScale = 1.28;
          sealAlpha = Math.max(0, 0.34 * (1 - phProg * 2.2));
          beamAlpha = 0.24 * (1 - phProg);
          brandScale = 1.18 + Math.sin(vt * 6) * 0.04;
          brandAlpha = 1.0 - phProg * 0.35;
        } else {
          sealAlpha = 0;
          beamAlpha = 0;
          brandScale = 1.18;
          brandAlpha = 0.65 * (1 - smoothstep01(phProg));
        }

        if (marqueSealRef.current) {
          marqueSealRef.current.visible = sealAlpha > 0.02;
          if (marqueSealRef.current.visible) {
            marqueSealRef.current.position.set(targetX, sealY, targetZ);
            marqueSealRef.current.rotation.set(
              Math.PI * 0.5,
              0,
              vt * (subPhase === 'impact_slowmo' ? 3.4 : 1.75)
            );
            marqueSealRef.current.scale.setScalar(sealScale);
            assets.annwnSealDiscMat.opacity = clamp01(sealAlpha * 0.96);
          }
        }

        if (marqueBeamRef.current) {
          marqueBeamRef.current.visible = beamAlpha > 0.015;
          if (marqueBeamRef.current.visible) {
            marqueBeamRef.current.position.set(targetX, targetY + 0.02, targetZ);
            marqueBeamRef.current.rotation.y = -vt * 1.2;
            const bRad = subPhase === 'impact_slowmo' ? 1.15 : 0.85;
            marqueBeamRef.current.scale.set(bRad, 1.0, bRad);
            assets.annwnBeamMat.opacity = clamp01(beamAlpha);
          }
        }

        if (marqueBrandRef.current) {
          marqueBrandRef.current.visible = brandAlpha > 0.02;
          if (marqueBrandRef.current.visible) {
            marqueBrandRef.current.position.set(targetX, targetY + 0.07, targetZ);
            marqueBrandRef.current.rotation.set(-Math.PI * 0.5, 0, -vt * 0.45);
            marqueBrandRef.current.scale.setScalar(brandScale * 3.6);
            assets.annwnBrandMat.opacity = clamp01(brandAlpha * 0.96);
          }
        }

        // 8 rising bone-cyan soul wisps curling up from the Annwn brand
        for (let i = 0; i < ANNWN_WISP_COUNT; i++) {
          const wisp = marqueWispRefs.current[i];
          if (!wisp) continue;
          const activeW = brandAlpha > 0.08 || beamAlpha > 0.1;
          wisp.visible = activeW;
          if (!activeW) continue;
          const cyc = (vt * 0.72 + i / ANNWN_WISP_COUNT) % 1;
          const a = (i / ANNWN_WISP_COUNT) * Math.PI * 2 + vt * 2.1;
          const rad = 0.75 + Math.sin(cyc * Math.PI) * 0.58;
          wisp.position.set(
            targetX + Math.cos(a) * rad,
            targetY + 0.12 + cyc * 2.55,
            targetZ + Math.sin(a) * rad
          );
          wisp.scale.setScalar(Math.sin(cyc * Math.PI) * 1.25 * Math.max(brandAlpha, beamAlpha * 2));
        }

        if (impactJustTriggered && !sim.sparksFired) {
          sim.sparksFired = true;
          triggerImpactSparkBurst(targetX, targetY + 0.55, targetZ, 0x98fff2, 0x35c9bc, 1.18);
        }

        impactLightIntensity = 7.6 * Math.max(sealAlpha * 0.7, brandAlpha);
        impactLightColorHex = 0x62f5e2;
        impactLightY = targetY + 1.1;
      }

      // -----------------------------------------------------------------------
      // 2h. ÉTREINTE DES RONCES (Ombrier du Yeun): 14 Sinuous Thorny Briar Vines + Ghostly Ectoplasm
      // -----------------------------------------------------------------------
      else if (skillSlot === 'etreinte-ronces' && roncesGroupRef.current) {
        roncesGroupRef.current.visible = true;

        let grow = 0;
        let constrict = 1.0;
        let ectoAlpha = 0;

        if (subPhase === 'windup') {
          grow = phProg * 0.09;
          ectoAlpha = phProg * 0.45;
        } else if (subPhase === 'approach') {
          grow = 0.09 + phProg * 0.16;
          ectoAlpha = 0.45 + phProg * 0.35;
        } else if (subPhase === 'impact_slowmo') {
          // Violent slow-mo eruption coiling all the way around all living wraiths!
          grow = 0.25 + easeOutCubic(Math.min(1, phProg * 1.28)) * 0.75;
          constrict = 1.06 - smoothstep01(Math.max(0, phProg - 0.45) / 0.55) * 0.22;
          ectoAlpha = 1.0;
        } else if (subPhase === 'follow_through') {
          grow = 1.0 - smoothstep01(phProg) * 0.32;
          constrict = 0.84 + phProg * 0.1;
          ectoAlpha = 1.0 - phProg * 0.55;
        } else {
          grow = Math.max(0, 0.68 * (1 - smoothstep01(phProg)));
          ectoAlpha = 0.45 * (1 - smoothstep01(phProg));
        }

        if (roncesSlot0Ref.current) {
          roncesSlot0Ref.current.visible = sim.aoeSlot0Active;
          roncesSlot0Ref.current.position.set(e0X, e0Y, e0Z);
          roncesSlot0Ref.current.scale.set(constrict, 1.0, constrict);
        }
        if (roncesSlot1Ref.current) {
          roncesSlot1Ref.current.visible = sim.aoeSlot1Active;
          roncesSlot1Ref.current.position.set(e1X, e1Y, e1Z);
          roncesSlot1Ref.current.scale.set(constrict, 1.0, constrict);
        }

        // Earth marsh fracture sigils beneath living wraiths
        assets.roncesCrackMat.opacity = clamp01(ectoAlpha * 0.85);
        if (roncesCrack0Ref.current) {
          roncesCrack0Ref.current.visible = sim.aoeSlot0Active;
          roncesCrack0Ref.current.position.set(e0X, e0Y + 0.06, e0Z);
          roncesCrack0Ref.current.rotation.set(-Math.PI * 0.5, 0, vt * 0.55);
          roncesCrack0Ref.current.scale.setScalar(1.2 + grow * 1.9);
        }
        if (roncesCrack1Ref.current) {
          roncesCrack1Ref.current.visible = sim.aoeSlot1Active;
          roncesCrack1Ref.current.position.set(e1X, e1Y + 0.06, e1Z);
          roncesCrack1Ref.current.rotation.set(-Math.PI * 0.5, 0, -vt * 0.55);
          roncesCrack1Ref.current.scale.setScalar(1.2 + grow * 1.9);
        }

        // Smooth zero-GC progressive vine growth via BufferGeometry.setDrawRange!
        const indicesPerSeg = BRIAR_RADIAL_SEGS * 6;
        for (let v = 0; v < BRIAR_TOTAL; v++) {
          const bv = assets.briarVines[v];
          const localGrow = clamp01((grow - bv.delay) / (1 - bv.delay));
          const segsVisible = Math.floor(localGrow * BRIAR_TUBULAR_SEGS);
          bv.geo.setDrawRange(0, Math.min(bv.totalIndices, segsVisible * indicesPerSeg));
        }

        // Pop briar thorns visible organically as each vine grows past them
        for (let k = 0; k < assets.flatThorns.length; k++) {
          const thornMesh = roncesThornRefs.current[k];
          if (!thornMesh) continue;
          const th = assets.flatThorns[k];
          const bv = assets.briarVines[th.vineIndex];
          const localGrow = clamp01((grow - bv.delay) / (1 - bv.delay));
          const popped = clamp01((localGrow - th.t) * 8.0);
          thornMesh.visible = popped > 0.05;
          if (thornMesh.visible) {
            thornMesh.scale.setScalar(popped);
          }
        }

        // 20 Ghostly emerald-cyan ectoplasm wisps rising sinuously around all living wraiths
        assets.ectoMat.opacity = clamp01(ectoAlpha * 0.88);
        for (let i = 0; i < ECTO_COUNT; i++) {
          const ecto = roncesEctoRefs.current[i];
          if (!ecto) continue;
          const isSlot1 = i >= 10;
          const slotEnabled = isSlot1 ? sim.aoeSlot1Active : sim.aoeSlot0Active;
          ecto.visible = slotEnabled && ectoAlpha > 0.04;
          if (!ecto.visible) continue;

          const cx = isSlot1 ? e1X : e0X;
          const cy = isSlot1 ? e1Y : e0Y;
          const cz = isSlot1 ? e1Z : e0Z;
          const localI = i % 10;
          const cyc = (vt * 0.62 + localI / 10) % 1;
          const ang = (localI / 10) * Math.PI * 2 + vt * (isSlot1 ? -1.85 : 1.85);
          const rad = 0.55 + Math.sin(cyc * Math.PI) * 0.52;

          ecto.position.set(
            cx + Math.cos(ang) * rad,
            cy + 0.15 + cyc * 2.6,
            cz + Math.sin(ang) * rad
          );
          ecto.rotation.set(vt * 2, ang, 0);
          const s = Math.sin(cyc * Math.PI) * (0.95 + (localI % 3) * 0.35) * ectoAlpha;
          ecto.scale.set(s * 0.75, s * 1.7, s * 0.75);
        }

        if (impactJustTriggered && !sim.sparksFired) {
          sim.sparksFired = true;
          triggerImpactSparkBurst(enemyMidX, enemyMidY + 1.1, enemyMidZ, 0x6effc4, 0x35c998, 1.05);
        }

        impactLightIntensity = 6.8 * ectoAlpha;
        impactLightColorHex = 0x56f7bd;
        impactLightX = enemyMidX;
        impactLightY = enemyMidY + 1.25;
        impactLightZ = enemyMidZ;
      }
    }

    // =========================================================================
    // 3. CHANT D'APAISEMENT, LANTERN HEAL & CONSUMABLES — RISING AURA HELICES
    // =========================================================================
    if (
      (kind === 'skill' && skillSlot === 'chant-apaisement') ||
      kind === 'lantern_heal' ||
      kind === 'consumable'
    ) {
      const isLantern = kind === 'lantern_heal';
      const isConsumable = kind === 'consumable';
      const itemId = isConsumable && cin ? cin.skillId : '';
      const isSelIroise = itemId === 'sel_iroise';
      const colA = isSelIroise
        ? 0x7dd3fc
        : itemId === 'baume_tourbe'
          ? 0x34d399
          : itemId === 'huile_lanterne'
            ? 0x38bdf8
            : itemId === 'cidre_ker_ys'
              ? 0xf59e0b
              : isLantern
                ? 0xf59d36
                : 0xf4c55a;
      const colB = isSelIroise
        ? 0xf8fafc
        : itemId === 'baume_tourbe'
          ? 0xc6f6d5
          : itemId === 'huile_lanterne'
            ? 0xfef08a
            : itemId === 'cidre_ker_ys'
              ? 0xffebad
              : isLantern
                ? 0xfff0c4
                : 0xcdfce8;
      const anchorX = isSelIroise ? targetX : heroX;
      const anchorY = isSelIroise ? targetY : heroGroundY;
      const anchorZ = isSelIroise ? targetZ : heroZ;

      if (healGroupRef.current) {
        healGroupRef.current.visible = true;
        healGroupRef.current.position.set(anchorX, anchorY, anchorZ);

        const riseEnv =
          subPhase === 'windup'
            ? smoothstep01(phProg) * 0.55
            : subPhase === 'approach'
            ? 0.55 + phProg * 0.45
            : subPhase === 'impact_slowmo'
            ? 1.0
            : subPhase === 'follow_through'
            ? 1.0 - phProg * 0.55
            : Math.max(0, 0.45 * (1 - phProg));

        assets.healHelixMat.uniforms.uTime.value = vt;
        assets.healHelixMat.uniforms.uProgress.value = prog * 1.25;
        assets.healHelixMat.uniforms.uOpacity.value = clamp01(riseEnv * 0.94);
        assets.healHelixMat.uniforms.uColorA.value.setHex(colA);
        assets.healHelixMat.uniforms.uColorB.value.setHex(colB);

        assets.healChimeMat.color.setHex(colB);
        assets.healChimeMat.opacity = clamp01(riseEnv * 0.88);
        assets.healEmberMat.color.setHex(colA);
        assets.healEmberMat.opacity = clamp01(riseEnv * 0.95);

        if (healHelixGroupRef.current) {
          healHelixGroupRef.current.rotation.y = vt * (isSelIroise ? 2.4 : 1.45);
          healHelixGroupRef.current.scale.set(
            (isSelIroise ? 1.05 : 0.88) + riseEnv * 0.25,
            0.55 + riseEnv * 0.55,
            (isSelIroise ? 1.05 : 0.88) + riseEnv * 0.25
          );
        }

        // 4 delicate arcane chime rings ascending gracefully around the anchor
        for (let i = 0; i < 4; i++) {
          const chime = healChimeRefs.current[i];
          if (!chime) continue;
          const cyc = (prog * 1.35 + i * 0.25) % 1;
          const yPos = 0.14 + cyc * 2.55;
          const rad = 0.72 + Math.sin(cyc * Math.PI) * 0.48;
          chime.position.set(0, yPos, 0);
          chime.rotation.set(Math.sin(vt * 1.8 + i) * 0.14, vt * (i % 2 === 0 ? 1.2 : -1.2), 0);
          chime.scale.setScalar(rad * riseEnv);
        }

        // 24 rising embers in helical currents
        for (let i = 0; i < EMBER_COUNT; i++) {
          const ember = healEmberRefs.current[i];
          if (!ember) continue;
          const cyc = (vt * 0.52 + i / EMBER_COUNT) % 1;
          const a = (i / EMBER_COUNT) * Math.PI * 2 + vt * 1.35 + cyc * 2.2;
          const r = 0.48 + (i % 4) * 0.22 + Math.sin(cyc * Math.PI) * 0.18;
          ember.position.set(Math.cos(a) * r, 0.1 + cyc * 2.85, Math.sin(a) * r);
          ember.rotation.set(vt * 2, a, 0);
          const es = Math.sin(cyc * Math.PI) * (0.65 + (i % 3) * 0.35) * riseEnv;
          ember.scale.setScalar(es);
        }

        if (isSelIroise && impactJustTriggered && !sim.sparksFired) {
          sim.sparksFired = true;
          triggerImpactSparkBurst(targetX, targetChestY, targetZ, 0xe0f7ff, 0x7dd3fc, 1.05);
        }

        castLightIntensity = 6.8 * riseEnv;
        castLightColorHex = colA;
        castLightX = anchorX;
        castLightY = anchorY + 1.45;
        castLightZ = anchorZ;
      }
    }

    // =========================================================================
    // 3i. SÉISME DES ALIGNEMENTS — 8 ALIGNMENT OBELISKS + DUAL RINGS + DEBRIS
    // =========================================================================
    if (kind === 'skill' && skillSlot === 'seisme-alignements' && alignGroupRef.current) {
      alignGroupRef.current.visible = true;
      alignGroupRef.current.position.set(enemyMidX, enemyMidY, enemyMidZ);
      alignGroupRef.current.rotation.y = stageYaw;

      const eruptEnv =
        subPhase === 'windup'
          ? 0
          : subPhase === 'approach'
            ? smoothstep01(phProg)
            : subPhase === 'impact_slowmo'
              ? 1.0
              : subPhase === 'follow_through'
                ? 1.0 - smoothstep01(phProg) * 0.28
                : Math.max(0, 0.72 * (1 - smoothstep01(phProg)));

      for (let i = 0; i < ALIGN_OBELISK_COUNT; i++) {
        const ob = alignObeliskRefs.current[i];
        if (!ob) continue;
        const cfg = assets.alignObeliskConfigs[i];
        const seqProg = clamp01((prog - 0.14 - cfg.delay) / 0.28);
        const rise = subPhase === 'return'
          ? Math.max(0, 1 - smoothstep01(phProg))
          : easeOutBack(seqProg);
        ob.visible = seqProg > 0.01 && rise > 0.01;
        ob.position.set(cfg.xOff, -cfg.height * (1 - clamp01(rise)) * 0.92, cfg.zOff);
        ob.rotation.set(0, cfg.yaw, cfg.tiltZ * clamp01(rise));
        ob.scale.set(1.0, Math.max(0.05, rise), 1.0);
      }

      assets.alignObeliskRuneMat.opacity = clamp01(eruptEnv * 0.92);

      // Dual golden-cyan shockwave rings expanding across both enemies
      const ringT = clamp01((prog - 0.24) / 0.62);
      const innerR = 0.55 + easeOutCubic(ringT) * 4.8;
      const outerR = 0.9 + easeOutCubic(clamp01(ringT * 1.15 - 0.08)) * 6.4;
      if (alignRingInnerRef.current) {
        alignRingInnerRef.current.visible = ringT > 0.01 && ringT < 0.99;
        alignRingInnerRef.current.scale.set(innerR, innerR, 1);
      }
      if (alignRingOuterRef.current) {
        alignRingOuterRef.current.visible = ringT > 0.05 && ringT < 0.99;
        alignRingOuterRef.current.scale.set(outerR, outerR, 1);
      }
      assets.alignRingInnerMat.opacity = clamp01((1 - ringT) * 0.94);
      assets.alignRingOuterMat.opacity = clamp01((1 - ringT) * 0.85);

      if (impactJustTriggered && !sim.alignDebrisFired) {
        sim.alignDebrisFired = true;
        sim.alignDebrisActive = true;
        if (!sim.sparksFired) {
          sim.sparksFired = true;
          triggerImpactSparkBurst(enemyMidX, enemyMidY + 1.25, enemyMidZ, 0xffdc78, 0x6ef7eb, 1.35);
        }
        for (let i = 0; i < ALIGN_DEBRIS_COUNT; i++) {
          const i3 = i * 3;
          const ang = (i / ALIGN_DEBRIS_COUNT) * Math.PI * 2 + nextRand() * 0.35;
          const r0 = 0.8 + nextRand() * 2.0;
          const spd = 2.6 + nextRand() * 3.8;
          sim.alignDebrisPos[i3] = Math.cos(ang) * r0;
          sim.alignDebrisPos[i3 + 1] = 0.25 + nextRand() * 0.4;
          sim.alignDebrisPos[i3 + 2] = Math.sin(ang) * r0;
          sim.alignDebrisVel[i3] = Math.cos(ang) * spd;
          sim.alignDebrisVel[i3 + 1] = 4.2 + nextRand() * 4.4;
          sim.alignDebrisVel[i3 + 2] = Math.sin(ang) * spd;
          sim.alignDebrisRot[i3] = nextRand() * 6.28;
          sim.alignDebrisRot[i3 + 1] = nextRand() * 6.28;
          sim.alignDebrisRot[i3 + 2] = nextRand() * 6.28;
          sim.alignDebrisScale[i] = 0.72 + nextRand() * 0.85;
        }
      }

      for (let i = 0; i < ALIGN_DEBRIS_COUNT; i++) {
        const dm = alignDebrisRefs.current[i];
        if (!dm) continue;
        if (!sim.alignDebrisActive) {
          dm.visible = false;
          continue;
        }
        const i3 = i * 3;
        sim.alignDebrisVel[i3 + 1] -= 10.5 * simDt;
        sim.alignDebrisPos[i3] += sim.alignDebrisVel[i3] * simDt;
        sim.alignDebrisPos[i3 + 1] += sim.alignDebrisVel[i3 + 1] * simDt;
        sim.alignDebrisPos[i3 + 2] += sim.alignDebrisVel[i3 + 2] * simDt;
        if (sim.alignDebrisPos[i3 + 1] < 0.08) {
          sim.alignDebrisPos[i3 + 1] = 0.08;
          sim.alignDebrisVel[i3 + 1] *= -0.32;
          sim.alignDebrisVel[i3] *= 0.65;
          sim.alignDebrisVel[i3 + 2] *= 0.65;
        }
        sim.alignDebrisRot[i3] += 4.2 * simDt;
        sim.alignDebrisRot[i3 + 1] += 3.5 * simDt;
        dm.visible = true;
        dm.position.set(sim.alignDebrisPos[i3], sim.alignDebrisPos[i3 + 1], sim.alignDebrisPos[i3 + 2]);
        dm.rotation.set(sim.alignDebrisRot[i3], sim.alignDebrisRot[i3 + 1], sim.alignDebrisRot[i3 + 2]);
        dm.scale.setScalar(sim.alignDebrisScale[i] * Math.max(0.2, eruptEnv));
      }

      impactLightIntensity = 9.5 * eruptEnv;
      impactLightColorHex = 0xffd56a;
      impactLightX = enemyMidX;
      impactLightY = enemyMidY + 1.8;
      impactLightZ = enemyMidZ;
    }

    // =========================================================================
    // 3j. VAGUE D'IROISE — TIDAL CREST + 3 SEA-FOAM ARCS + HERO SHIMMER
    // =========================================================================
    if (kind === 'skill' && skillSlot === 'vague-iroise' && vagueGroupRef.current) {
      vagueGroupRef.current.visible = true;
      vagueGroupRef.current.position.set(heroX, heroGroundY, heroZ);
      vagueGroupRef.current.rotation.y = stageYaw;

      const waveProg = clamp01((prog - 0.14) / 0.68);
      const waveAlpha = Math.sin(waveProg * Math.PI);
      assets.vagueCrestMat.uniforms.uTime.value = vt;
      assets.vagueCrestMat.uniforms.uOpacity.value = clamp01(waveAlpha * 1.15);

      if (vagueCrestRef.current) {
        vagueCrestRef.current.visible = waveProg > 0.01 && waveProg < 0.99;
        // Local -Z points toward enemies from hero along stage yaw; rotate Y by PI so crest curls forward
        const sweepZ = -0.8 - easeOutCubic(waveProg) * 7.6;
        const crestH = 0.65 + Math.sin(waveProg * Math.PI) * 0.65;
        vagueCrestRef.current.position.set(0, 0.05, sweepZ);
        vagueCrestRef.current.rotation.y = Math.PI;
        vagueCrestRef.current.scale.set(0.85 + waveProg * 0.35, crestH, 0.95);
      }

      // 3 layered sea-foam slash arcs sweeping across both enemies
      const arcSweep = clamp01((prog - 0.22) / 0.56);
      assets.vagueArcMat.uniforms.uProgress.value = arcSweep * 1.32;
      assets.vagueArcMat.uniforms.uOpacity.value = clamp01(Math.sin(arcSweep * Math.PI) * 1.1);
      for (let i = 0; i < 3; i++) {
        const arc = vagueArcRefs.current[i];
        if (!arc) continue;
        arc.visible = arcSweep > 0.01 && arcSweep < 0.99;
        arc.position.set((i - 1) * 0.55, 0.95 + i * 0.42, -BATTLE_HALF_SPAN * 2.0 + (i - 1) * 0.35);
        arc.rotation.set(Math.PI * 0.5 + (i - 1) * 0.18, (i - 1) * 0.22, vt * 0.5 + i * 0.4);
        arc.scale.setScalar(1.0 + i * 0.16);
      }

      // Cleansing hero shimmer ring rising softly from hero base
      const cleanT = clamp01(prog / 0.72);
      assets.vagueHeroRingMat.opacity = clamp01(Math.sin(cleanT * Math.PI) * 0.85);
      if (vagueHeroRingRef.current) {
        vagueHeroRingRef.current.visible = cleanT > 0.01 && cleanT < 0.99;
        vagueHeroRingRef.current.position.set(0, 0.18 + cleanT * 2.0, 0);
        vagueHeroRingRef.current.scale.setScalar(0.8 + Math.sin(cleanT * Math.PI) * 0.75);
      }

      if (impactJustTriggered && !sim.sparksFired) {
        sim.sparksFired = true;
        triggerImpactSparkBurst(enemyMidX, enemyMidY + 1.4, enemyMidZ, 0xcffafe, 0x2dd4bf, 1.25);
      }

      impactLightIntensity = 8.8 * waveAlpha;
      impactLightColorHex = 0x38e4e8;
      impactLightX = enemyMidX;
      impactLightY = enemyMidY + 1.65;
      impactLightZ = enemyMidZ;
    }

    // =========================================================================
    // 3k. REQUIEM D'YS — 3 BELL-CHORD RINGS + 6 PILLARS + 14 SIGIL SHARDS
    // =========================================================================
    if (kind === 'skill' && skillSlot === 'requiem-ys' && requiemGroupRef.current) {
      requiemGroupRef.current.visible = true;
      requiemGroupRef.current.position.set(targetX, targetY, targetZ);

      const env =
        subPhase === 'windup'
          ? smoothstep01(phProg) * 0.65
          : subPhase === 'return'
            ? Math.max(0, 1 - smoothstep01(phProg))
            : 1.0;

      // 3 concentric golden-violet bell-chord rings descending onto target
      for (let i = 0; i < 3; i++) {
        const ring = requiemRingRefs.current[i];
        if (!ring) continue;
        const dropT = clamp01((prog - i * 0.11) / 0.52);
        const yPos = THREE.MathUtils.lerp(5.2 + i * 0.6, 0.45 + i * 0.55, easeOutCubic(dropT));
        const rad = THREE.MathUtils.lerp(2.85 + i * 0.55, 0.9 + i * 0.28, easeOutCubic(dropT));
        ring.visible = dropT > 0.01 && env > 0.02;
        ring.position.set(0, yPos, 0);
        ring.rotation.set(Math.sin(vt * 2 + i) * 0.08, vt * (i % 2 === 0 ? 1.6 : -1.6), 0);
        ring.scale.setScalar(rad);
      }
      assets.requiemRingGoldMat.opacity = clamp01(env * 0.94);
      assets.requiemRingVioletMat.opacity = clamp01(env * 0.88);

      // 6 vertical acoustic light pillars converging inward
      assets.requiemPillarMat.uniforms.uTime.value = vt;
      assets.requiemPillarMat.uniforms.uOpacity.value = clamp01(env * 0.86);
      const convergeR = THREE.MathUtils.lerp(2.45, 0.62, easeOutCubic(clamp01(prog * 1.15)));
      for (let i = 0; i < REQUIEM_PILLAR_COUNT; i++) {
        const pil = requiemPillarRefs.current[i];
        if (!pil) continue;
        const ang = (i / REQUIEM_PILLAR_COUNT) * Math.PI * 2 + vt * 0.85;
        pil.visible = env > 0.02;
        pil.position.set(Math.cos(ang) * convergeR, 0, Math.sin(ang) * convergeR);
        pil.scale.set(0.85 + env * 0.35, 1.0 + env * 0.35, 0.85 + env * 0.35);
      }

      // 14 shattering sigil shards bursting radially on impact_slowmo
      if (impactJustTriggered && !sim.requiemShardsFired) {
        sim.requiemShardsFired = true;
        sim.reqShardActive = true;
        if (!sim.sparksFired) {
          sim.sparksFired = true;
          triggerImpactSparkBurst(targetX, targetChestY, targetZ, 0xf8d778, 0xb46aff, 1.3);
        }
        for (let i = 0; i < REQUIEM_SHARD_COUNT; i++) {
          const i3 = i * 3;
          const ang = (i / REQUIEM_SHARD_COUNT) * Math.PI * 2;
          const spd = 3.2 + nextRand() * 3.4;
          sim.reqShardPos[i3] = Math.cos(ang) * 0.45;
          sim.reqShardPos[i3 + 1] = 1.45 + (nextRand() - 0.5) * 0.6;
          sim.reqShardPos[i3 + 2] = Math.sin(ang) * 0.45;
          sim.reqShardVel[i3] = Math.cos(ang) * spd;
          sim.reqShardVel[i3 + 1] = 1.2 + nextRand() * 3.0;
          sim.reqShardVel[i3 + 2] = Math.sin(ang) * spd;
          sim.reqShardRot[i3] = nextRand() * 6.28;
          sim.reqShardRot[i3 + 1] = nextRand() * 6.28;
          sim.reqShardRot[i3 + 2] = nextRand() * 6.28;
        }
      }
      assets.requiemShardMat.opacity = clamp01(env * 0.95);
      for (let i = 0; i < REQUIEM_SHARD_COUNT; i++) {
        const sh = requiemShardRefs.current[i];
        if (!sh) continue;
        if (!sim.reqShardActive) {
          sh.visible = false;
          continue;
        }
        const i3 = i * 3;
        sim.reqShardPos[i3] += sim.reqShardVel[i3] * simDt;
        sim.reqShardPos[i3 + 1] += sim.reqShardVel[i3 + 1] * simDt;
        sim.reqShardPos[i3 + 2] += sim.reqShardVel[i3 + 2] * simDt;
        sim.reqShardVel[i3 + 1] -= 3.8 * simDt;
        sim.reqShardRot[i3] += 6.2 * simDt;
        sim.reqShardRot[i3 + 1] += 4.8 * simDt;
        sh.visible = env > 0.02;
        sh.position.set(sim.reqShardPos[i3], Math.max(0.15, sim.reqShardPos[i3 + 1]), sim.reqShardPos[i3 + 2]);
        sh.rotation.set(sim.reqShardRot[i3], sim.reqShardRot[i3 + 1], sim.reqShardRot[i3 + 2]);
      }

      impactLightIntensity = 9.2 * env;
      impactLightColorHex = 0xd8a8ff;
      impactLightX = targetX;
      impactLightY = targetChestY + 0.5;
      impactLightZ = targetZ;
    }

    // =========================================================================
    // 3l. MOISSON DU SEUIL — TWIN SCYTHE CRESCENTS + 12 SOUL-SHARD WISPS
    // =========================================================================
    if (kind === 'skill' && skillSlot === 'moisson-seuil' && moissonGroupRef.current) {
      moissonGroupRef.current.visible = true;
      moissonGroupRef.current.position.set(0, 0, 0);

      const sProgA = clamp01((prog - 0.16) / 0.42);
      const sProgB = clamp01((prog - 0.28) / 0.42);
      assets.moissonScytheMatA.uniforms.uProgress.value = sProgA * 1.35;
      assets.moissonScytheMatA.uniforms.uOpacity.value = clamp01(Math.sin(sProgA * Math.PI) * 1.2);
      assets.moissonScytheMatB.uniforms.uProgress.value = sProgB * 1.35;
      assets.moissonScytheMatB.uniforms.uOpacity.value = clamp01(Math.sin(sProgB * Math.PI) * 1.15);

      if (moissonScytheARef.current) {
        moissonScytheARef.current.visible = sProgA > 0.01 && sProgA < 0.99;
        moissonScytheARef.current.position.set(targetX, targetChestY + 0.15, targetZ);
        moissonScytheARef.current.rotation.set(0.32, stageYaw + 0.35, -0.58 + sProgA * 0.55);
      }
      if (moissonScytheBRef.current) {
        moissonScytheBRef.current.visible = sProgB > 0.01 && sProgB < 0.99;
        moissonScytheBRef.current.position.set(targetX, targetChestY - 0.08, targetZ);
        moissonScytheBRef.current.rotation.set(-0.28, stageYaw - 0.35, Math.PI * 0.85 - sProgB * 0.6);
      }

      if (impactJustTriggered && !sim.sparksFired) {
        sim.sparksFired = true;
        triggerImpactSparkBurst(targetX, targetChestY, targetZ, 0x42f5aa, 0x10b981, 1.2);
      }

      // 12 emerald soul-shard wisps arcing along quadratic Bezier back from target to hero
      const drainAlpha = clamp01(Math.sin(clamp01((prog - 0.25) / 0.72) * Math.PI) * 1.15);
      assets.moissonWispMat.opacity = drainAlpha;
      const midX = (targetX + heroX) * 0.5;
      const midZ = (targetZ + heroZ) * 0.5;
      for (let i = 0; i < MOISSON_WISP_COUNT; i++) {
        const w = moissonWispRefs.current[i];
        if (!w) continue;
        const tLocal = clamp01((prog - 0.26 - i * 0.032) / 0.48);
        if (tLocal <= 0.01 || tLocal >= 0.99) {
          w.visible = false;
          continue;
        }
        const inv = 1 - tLocal;
        const arcSide = (i % 2 === 0 ? 1 : -1) * (0.9 + (i % 3) * 0.42);
        const ctrlX = midX + rightX * arcSide;
        const ctrlY = Math.max(targetChestY, heroY + 1.35) + 0.85 + (i % 4) * 0.28;
        const ctrlZ = midZ + rightZ * arcSide;
        const wx = inv * inv * targetX + 2 * inv * tLocal * ctrlX + tLocal * tLocal * heroX;
        const wy = inv * inv * targetChestY + 2 * inv * tLocal * ctrlY + tLocal * tLocal * (heroY + 1.25);
        const wz = inv * inv * targetZ + 2 * inv * tLocal * ctrlZ + tLocal * tLocal * heroZ;
        w.visible = true;
        w.position.set(wx, wy, wz);
        w.rotation.set(vt * 4 + i, vt * 3, i * 0.5);
        w.scale.setScalar(Math.sin(tLocal * Math.PI) * 1.15);
      }

      impactLightIntensity = 8.4 * drainAlpha;
      impactLightColorHex = 0x2ee89a;
      impactLightX = targetX;
      impactLightY = targetChestY;
      impactLightZ = targetZ;
    }

    // =========================================================================
    // 4. UPDATE POOLED 24 IMPACT SPARKS + 12 ECTOPLASMIC WISPS (OBEYS simDt!)
    // =========================================================================
    if (sparkPoolRef.current) {
      let anyAlive = false;
      for (let i = 0; i < SPARK_COUNT; i++) {
        const mesh = sparkMeshRefs.current[i];
        if (!mesh) continue;
        if (!sim.sparksAlive || sim.sparkLife[i] >= sim.sparkMaxLife[i]) {
          mesh.visible = false;
          continue;
        }
        anyAlive = true;
        sim.sparkLife[i] += simDt;
        const lifeRatio = clamp01(sim.sparkLife[i] / sim.sparkMaxLife[i]);
        const i3 = i * 3;

        // Drag + gentle gravity scaled cleanly by simDt so sparks hang in FF7 slow-motion!
        const drag = Math.exp(-1.75 * simDt);
        sim.sparkVel[i3] *= drag;
        sim.sparkVel[i3 + 1] = sim.sparkVel[i3 + 1] * drag - 6.2 * simDt;
        sim.sparkVel[i3 + 2] *= drag;

        sim.sparkPos[i3] += sim.sparkVel[i3] * simDt;
        sim.sparkPos[i3 + 1] += sim.sparkVel[i3 + 1] * simDt;
        sim.sparkPos[i3 + 2] += sim.sparkVel[i3 + 2] * simDt;

        mesh.visible = true;
        mesh.position.set(sim.sparkPos[i3], sim.sparkPos[i3 + 1], sim.sparkPos[i3 + 2]);

        // Orient directional needle shard cleanly along velocity vector (zero alloc)
        sim.vB.set(sim.sparkVel[i3], sim.sparkVel[i3 + 1], sim.sparkVel[i3 + 2]);
        const spd = sim.vB.length();
        if (spd > 0.01) {
          sim.vB.multiplyScalar(1 / spd);
          sim.qTmp.setFromUnitVectors(UP_AXIS, sim.vB);
          mesh.quaternion.copy(sim.qTmp);
        }
        const shrink = 1 - lifeRatio * lifeRatio;
        const stretch = 0.7 + Math.min(1.8, spd * 0.16);
        mesh.scale.set(
          sim.sparkScale[i] * shrink,
          sim.sparkScale[i] * shrink * stretch,
          sim.sparkScale[i] * shrink
        );
      }

      for (let i = 0; i < WISP_COUNT; i++) {
        const wMesh = wispMeshRefs.current[i];
        if (!wMesh) continue;
        if (!sim.sparksAlive || sim.wispLife[i] >= sim.wispMaxLife[i]) {
          wMesh.visible = false;
          continue;
        }
        anyAlive = true;
        sim.wispLife[i] += simDt;
        const wr = clamp01(sim.wispLife[i] / sim.wispMaxLife[i]);
        const i3 = i * 3;
        const drag = Math.exp(-1.4 * simDt);
        sim.wispVel[i3] *= drag;
        sim.wispVel[i3 + 1] = sim.wispVel[i3 + 1] * drag + 0.65 * simDt;
        sim.wispVel[i3 + 2] *= drag;
        sim.wispPos[i3] += sim.wispVel[i3] * simDt;
        sim.wispPos[i3 + 1] += sim.wispVel[i3 + 1] * simDt;
        sim.wispPos[i3 + 2] += sim.wispVel[i3 + 2] * simDt;

        wMesh.visible = true;
        wMesh.position.set(sim.wispPos[i3], sim.wispPos[i3 + 1], sim.wispPos[i3 + 2]);
        wMesh.rotation.set(vt * 2.5 + i, vt * 3.1, i);
        wMesh.scale.setScalar((1 - wr) * 1.15);
      }

      sim.sparksAlive = anyAlive;
      sparkPoolRef.current.visible = anyAlive;
    }

    // =========================================================================
    // 4A. V14 WEAPONSOCKET-ANCHORED WEAPON TRAIL RIBBON (ZERO-GC RING BUFFER)
    // =========================================================================
    if (weaponTrailMeshRef.current) {
      const trailActive = runtimeState.weaponTrailActive;
      const trailPos = assets.weaponTrailPos;

      if (trailActive) {
        const bx = runtimeState.weaponSocketBasePos[0];
        const by = runtimeState.weaponSocketBasePos[1];
        const bz = runtimeState.weaponSocketBasePos[2];
        const tx = runtimeState.weaponSocketTipPos[0];
        const ty = runtimeState.weaponSocketTipPos[1];
        const tz = runtimeState.weaponSocketTipPos[2];
        const validAnchor =
          (bx !== 0 || by !== 0 || bz !== 0) &&
          (tx - bx) * (tx - bx) + (ty - by) * (ty - by) + (tz - bz) * (tz - bz) > 0.01;

        if (validAnchor) {
          if (!sim.trailActivePrev || sim.trailCount === 0) {
            // Seed all slots to current weapon blade so there is never a stale jump across swings
            for (let i = 0; i < WEAPON_TRAIL_SLOTS; i++) {
              const off = i * 6;
              trailPos[off] = bx;
              trailPos[off + 1] = by;
              trailPos[off + 2] = bz;
              trailPos[off + 3] = tx;
              trailPos[off + 4] = ty;
              trailPos[off + 5] = tz;
            }
            sim.trailCount = 1;
          } else {
            // Shift previous cross-sections toward tail and stamp newest blade segment at head (slot 0)
            for (let i = WEAPON_TRAIL_SLOTS - 1; i > 0; i--) {
              const dst = i * 6;
              const src = (i - 1) * 6;
              trailPos[dst] = trailPos[src];
              trailPos[dst + 1] = trailPos[src + 1];
              trailPos[dst + 2] = trailPos[src + 2];
              trailPos[dst + 3] = trailPos[src + 3];
              trailPos[dst + 4] = trailPos[src + 4];
              trailPos[dst + 5] = trailPos[src + 5];
            }
            trailPos[0] = bx;
            trailPos[1] = by;
            trailPos[2] = bz;
            trailPos[3] = tx;
            trailPos[4] = ty;
            trailPos[5] = tz;
            if (sim.trailCount < WEAPON_TRAIL_SLOTS) {
              sim.trailCount += 1;
            }
          }

          const targetIntensity = clamp01(runtimeState.weaponTrailIntensity || 0.9);
          sim.trailFade = Math.max(sim.trailFade, targetIntensity);

          const trailHex = runtimeState.weaponTrailColor || '#4cf2df';
          if (sim.lastTrailColor !== trailHex) {
            sim.lastTrailColor = trailHex;
            assets.weaponTrailMat.uniforms.uColor.value.set(trailHex);
          }
        }
      } else if (sim.trailFade > 0) {
        sim.trailFade = Math.max(0, sim.trailFade - dt * 6.2);
        if (sim.trailFade <= 0.005) {
          sim.trailCount = 0;
        }
      }

      sim.trailActivePrev = trailActive;
      const showTrail = sim.trailFade > 0.015 && sim.trailCount >= 2;
      weaponTrailMeshRef.current.visible = showTrail;
      if (showTrail) {
        const posAttr = assets.weaponTrailGeo.getAttribute('position') as THREE.BufferAttribute;
        posAttr.needsUpdate = true;
        assets.weaponTrailGeo.setDrawRange(0, (sim.trailCount - 1) * 6);
        assets.weaponTrailMat.uniforms.uTime.value = vt;
        assets.weaponTrailMat.uniforms.uOpacity.value = clamp01(sim.trailFade);
      }
    }

    // =========================================================================
    // 4B. V14 CRISP PARRY FLASH IMPACT BURST (DRIVEN BY runtimeState.parryFlashTimer)
    // =========================================================================
    if (parryBurstGroupRef.current) {
      const pf = runtimeState.parryFlashTimer;
      const showParryBurst = pf > 0.001;
      parryBurstGroupRef.current.visible = showParryBurst;
      if (showParryBurst) {
        const pProg = clamp01(1 - pf / 0.28);
        const fade = clamp01((1 - pProg) * 1.25);
        const guardX = heroX + fwdX * 0.72 + rightX * 0.1;
        const guardY = heroY + 1.32;
        const guardZ = heroZ + fwdZ * 0.72 + rightZ * 0.1;

        parryBurstGroupRef.current.position.set(guardX, guardY, guardZ);
        parryBurstGroupRef.current.lookAt(state.camera.position);

        assets.parryBurstMat.uniforms.uProgress.value = pProg;
        assets.parryBurstMat.uniforms.uOpacity.value = fade;
        if (parryBurstQuadRef.current) {
          const quadScale = 0.75 + easeOutCubic(pProg) * 0.95;
          parryBurstQuadRef.current.scale.setScalar(quadScale);
          parryBurstQuadRef.current.rotation.z = pProg * 0.42;
        }
        if (parryBurstRingRef.current) {
          const ringScale = 0.45 + easeOutCubic(pProg) * 1.85;
          parryBurstRingRef.current.scale.setScalar(ringScale);
          parryBurstRingRef.current.rotation.z = -pProg * 0.9;
          assets.parryBurstRingMat.opacity = clamp01((1 - pProg) * 0.92);
        }

        if (castLightIntensity < 7.5 * fade) {
          castLightIntensity = 7.5 * fade;
          castLightColorHex = 0xffe48a;
          castLightX = guardX;
          castLightY = guardY;
          castLightZ = guardZ;
        }
      }
    }

    // Update dynamic VFX point lights
    if (impactLightRef.current) {
      impactLightRef.current.position.set(impactLightX, impactLightY, impactLightZ);
      impactLightRef.current.color.setHex(impactLightColorHex);
      impactLightRef.current.intensity = impactLightIntensity;
    }
    if (castLightRef.current) {
      castLightRef.current.position.set(castLightX, castLightY, castLightZ);
      castLightRef.current.color.setHex(castLightColorHex);
      castLightRef.current.intensity = castLightIntensity;
    }

    // Latch frame state
    sim.prevKind = kind;
    sim.prevSkillId = cin ? cin.skillId : '';
    sim.prevProgress = prog;
    sim.prevImpactTriggered = cin ? cin.impactTriggered : false;
  });

  // ===========================================================================
  // PRE-ALLOCATED SCENE GRAPH (ZERO RUNTIME MOUNTING/UNMOUNTING)
  // ===========================================================================
  return (
    <group ref={rootRef} visible={false}>
      {/* Dynamic pooled VFX lights */}
      <pointLight ref={impactLightRef} intensity={0} distance={14} decay={2} color="#6ef7eb" />
      <pointLight ref={castLightRef} intensity={0} distance={11} decay={2} color="#f5c85b" />

      {/* V14 WEAPONSOCKET-ANCHORED WEAPON TRAIL RIBBON (WORLD SPACE) */}
      <mesh
        ref={weaponTrailMeshRef}
        geometry={assets.weaponTrailGeo}
        material={assets.weaponTrailMat}
        visible={false}
        frustumCulled={false}
        renderOrder={6}
      />

      {/* V14 CRISP PARRY FLASH IMPACT BURST (BILLBOARD STARBURST + ANGULAR HEX RING) */}
      <group ref={parryBurstGroupRef} visible={false} renderOrder={7}>
        <mesh
          ref={parryBurstQuadRef}
          geometry={assets.parryBurstGeo}
          material={assets.parryBurstMat}
          frustumCulled={false}
        />
        <mesh
          ref={parryBurstRingRef}
          geometry={assets.parryBurstRingGeo}
          material={assets.parryBurstRingMat}
          position={[0, 0, 0.04]}
          frustumCulled={false}
        />
      </group>

      {/* 1. DYNAMIC CURVED WEAPON SLASH RIBBON */}
      <group ref={slashGroupRef} visible={false}>
        <mesh
          ref={slashMainRef}
          geometry={assets.slashMainGeo}
          material={assets.slashMainMat}
          frustumCulled={false}
        />
        <mesh
          ref={slashCrossRef}
          geometry={assets.slashCrossGeo}
          material={assets.slashCrossMat}
          frustumCulled={false}
        />
      </group>

      {/* SHARED 24 POOLED DIRECTIONAL SPARK SHARDS + 12 ECTOPLASMIC WISPS */}
      <group ref={sparkPoolRef} visible={false}>
        {SPARK_INDICES.map((i) => (
          <mesh
            key={`spk-${i}`}
            ref={(el) => {
              sparkMeshRefs.current[i] = el;
            }}
            geometry={assets.sparkNeedleGeo}
            material={assets.sparkMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
        {WISP_INDICES.map((i) => (
          <mesh
            key={`wsp-${i}`}
            ref={(el) => {
              wispMeshRefs.current[i] = el;
            }}
            geometry={assets.wispDiamondGeo}
            material={assets.wispMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
      </group>

      {/* SHARED EXPANDING INKED GROUND SHOCKWAVE RING */}
      <group ref={shockwaveGroupRef} visible={false}>
        <mesh
          ref={shockInkRingRef}
          geometry={assets.shockRingGeo}
          material={assets.shockInkMat}
          rotation={[-Math.PI * 0.5, 0, 0]}
          frustumCulled={false}
        />
        <mesh
          ref={shockGlowRingRef}
          geometry={assets.shockThinRingGeo}
          material={assets.shockGlowMat}
          position={[0, 0.03, 0]}
          rotation={[-Math.PI * 0.5, 0, 0]}
          frustumCulled={false}
        />
      </group>

      {/* 2. PERFECT PARRY CLASH FLASH */}
      <group ref={parryGroupRef} visible={false}>
        <group ref={parryStarGroupRef}>
          <mesh geometry={assets.starVerticalGeo} material={assets.parryWhiteGoldMat} frustumCulled={false} />
          <mesh geometry={assets.starHorizGeo} material={assets.parryWhiteGoldMat} frustumCulled={false} />
          <mesh
            geometry={assets.starDiagGeo}
            material={assets.parryGoldMat}
            rotation={[0, 0, Math.PI * 0.25]}
            frustumCulled={false}
          />
          <mesh
            geometry={assets.starDiagGeo}
            material={assets.parryGoldMat}
            rotation={[0, 0, -Math.PI * 0.25]}
            frustumCulled={false}
          />
          <mesh geometry={assets.starCoreGeo} material={assets.parryWhiteGoldMat} frustumCulled={false} />
        </group>
        <mesh
          ref={parryRingRef}
          geometry={assets.shockThinRingGeo}
          material={assets.parryRingMat}
          frustumCulled={false}
        />
        {PARRY_RAY_INDICES.map((i) => (
          <mesh
            key={`pry-${i}`}
            ref={(el) => {
              parryRayRefs.current[i] = el;
            }}
            geometry={assets.parryRayGeo}
            material={i % 2 === 0 ? assets.parryGoldMat : assets.parryInkRayMat}
            frustumCulled={false}
          />
        ))}
      </group>

      {/* 3a. BRISE-MENHIR (Garde-Menhir) */}
      <group ref={briseGroupRef} visible={false}>
        <mesh
          ref={briseHeroRingRef}
          geometry={assets.discQuadGeo}
          material={assets.briseHeroRingMat}
          frustumCulled={false}
        />
        {SPIRE_INDICES.map((i) => (
          <group
            key={`spr-${i}`}
            ref={(el) => {
              briseSpireRefs.current[i] = el;
            }}
            visible={false}
          >
            <mesh
              geometry={assets.spireGeos[i]}
              material={assets.graniteSpireMat}
              castShadow
              receiveShadow
              frustumCulled={false}
            />
            <mesh
              geometry={assets.spireGeos[i]}
              material={assets.inkOutlineMat}
              scale={[1.06, 1.025, 1.06]}
              frustumCulled={false}
            />
            <mesh
              geometry={assets.spireRuneStripGeo}
              material={assets.spireRuneMat}
              position={[0, assets.spireConfigs[i].height * 0.48, 0.24]}
              frustumCulled={false}
            />
            <mesh
              geometry={assets.spireRuneStripGeo}
              material={assets.spireRuneMat}
              position={[0, assets.spireConfigs[i].height * 0.48, -0.22]}
              frustumCulled={false}
            />
          </group>
        ))}
        <lineSegments
          ref={briseLightningRef}
          geometry={assets.lightningGeo}
          material={assets.lightningMat}
          frustumCulled={false}
        />
        <mesh
          ref={briseQuakeInnerRef}
          geometry={assets.shockThinRingGeo}
          material={assets.shockGlowMat}
          rotation={[-Math.PI * 0.5, 0, 0]}
          frustumCulled={false}
        />
        <mesh
          ref={briseQuakeOuterRef}
          geometry={assets.shockRingGeo}
          material={assets.shockInkMat}
          rotation={[-Math.PI * 0.5, 0, 0]}
          frustumCulled={false}
        />
        {DEBRIS_INDICES.map((i) => (
          <group
            key={`deb-${i}`}
            ref={(el) => {
              briseDebrisRefs.current[i] = el;
            }}
            visible={false}
          >
            <mesh geometry={assets.debrisGeo} material={assets.graniteSpireMat} frustumCulled={false} />
            <mesh
              geometry={assets.debrisGeo}
              material={assets.inkOutlineMat}
              scale={1.1}
              frustumCulled={false}
            />
          </group>
        ))}
      </group>

      {/* 3b. ÉGIDE DE GRANIT (Garde-Menhir) */}
      <group ref={egideGroupRef} visible={false}>
        <mesh
          ref={egideHexBaseRef}
          geometry={assets.hexBaseGeo}
          material={assets.egideHexBaseMat}
          position={[0, 0.06, 0]}
          frustumCulled={false}
        />
        <mesh
          ref={egideWardDomeRef}
          geometry={assets.wardDomeGeo}
          material={assets.wardDomeMat}
          position={[0, 1.15, 0]}
          frustumCulled={false}
        />
        <group ref={egideRingSpinRef}>
          {MONOLITH_INDICES.map((i) => (
            <group
              key={`mon-${i}`}
              ref={(el) => {
                egideMonolithRefs.current[i] = el;
              }}
            >
              <mesh
                geometry={assets.monolithGeo}
                material={assets.monolithMat}
                castShadow
                frustumCulled={false}
              />
              <mesh
                geometry={assets.monolithGeo}
                material={assets.inkOutlineMat}
                scale={[1.055, 1.025, 1.12]}
                frustumCulled={false}
              />
              <mesh
                geometry={assets.monolithFrameGeo}
                material={assets.monolithPulseMat}
                position={[0, 1.12, 0]}
                frustumCulled={false}
              />
            </group>
          ))}
        </group>
        {MONOLITH_MOTE_INDICES.map((i) => (
          <mesh
            key={`mmt-${i}`}
            ref={(el) => {
              egideMoteRefs.current[i] = el;
            }}
            geometry={assets.wispDiamondGeo}
            material={assets.monolithPulseMat}
            frustumCulled={false}
          />
        ))}
      </group>

      {/* 3c. ESTOC D'ÉCUME (Passeur d'Écume) */}
      <group ref={estocGroupRef} visible={false}>
        {[estocPlane0Ref, estocPlane1Ref, estocPlane2Ref].map((pRef, idx) => (
          <group key={`est-${idx}`} ref={pRef} visible={false}>
            <mesh geometry={assets.estocSlashGeo} material={assets.estocFoamMat} frustumCulled={false} />
            <mesh
              geometry={assets.estocCoreGeo}
              material={assets.estocInkCoreMat}
              position={[0, 0, 0.015]}
              frustumCulled={false}
            />
          </group>
        ))}
        {[0, 1, 2].map((i) => (
          <mesh
            key={`ewk-${i}`}
            ref={(el) => {
              estocWakeRefs.current[i] = el;
            }}
            geometry={assets.estocWakeGeo}
            material={assets.estocWakeMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
        {SPRAY_INDICES.map((i) => (
          <mesh
            key={`esp-${i}`}
            ref={(el) => {
              estocSprayRefs.current[i] = el;
            }}
            geometry={assets.sprayDropGeo}
            material={assets.estocSprayMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
      </group>

      {/* 3d. HARPON DES ABYSSES (Passeur d'Écume) */}
      <group ref={harponGroupRef} visible={false}>
        <group ref={harponSpearRef} visible={false}>
          {/* 2.8m barbed storm-forged iron harpoon aligned along local +Z */}
          <mesh
            geometry={assets.harponShaftGeo}
            material={assets.harponIronMat}
            position={[0, 0, -0.05]}
            frustumCulled={false}
          />
          <mesh
            geometry={assets.harponShaftGeo}
            material={assets.inkOutlineMat}
            position={[0, 0, -0.05]}
            scale={[1.22, 1.22, 1.01]}
            frustumCulled={false}
          />
          <mesh
            geometry={assets.harponHeadGeo}
            material={assets.harponIronMat}
            position={[0, 0, 1.06]}
            frustumCulled={false}
          />
          <mesh
            geometry={assets.harponHeadGeo}
            material={assets.harponGlowEdgeMat}
            position={[0, 0, 1.08]}
            scale={[1.14, 1.14, 1.05]}
            frustumCulled={false}
          />
          <mesh
            geometry={assets.harponCollarGeo}
            material={assets.harponGlowEdgeMat}
            position={[0, 0, 0.72]}
            frustumCulled={false}
          />
          <mesh
            geometry={assets.harponCollarGeo}
            material={assets.harponChainMat}
            position={[0, 0, -1.22]}
            scale={0.85}
            frustumCulled={false}
          />
        </group>
        <mesh
          ref={harponVortexRef}
          geometry={assets.harponVortexGeo}
          material={assets.harponVortexMat}
          visible={false}
          frustumCulled={false}
        />
        <mesh
          ref={harponImpactRingRef}
          geometry={assets.shockThinRingGeo}
          material={assets.shockGlowMat}
          visible={false}
          frustumCulled={false}
        />
        {CHAIN_INDICES.map((i) => (
          <mesh
            key={`chn-${i}`}
            ref={(el) => {
              harponChainRefs.current[i] = el;
            }}
            geometry={assets.chainLinkGeo}
            material={assets.harponChainMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
      </group>

      {/* 3e. GWERZ DE DISSONANCE (Barde-Tisseur) */}
      <group ref={gwerzGroupRef} visible={false}>
        <mesh
          ref={gwerzHeroWaveRef}
          geometry={assets.gwerzDiscGeo}
          material={assets.gwerzRingGoldMat}
          visible={false}
          frustumCulled={false}
        />
        {[gwerzRing0Ref, gwerzRing1Ref, gwerzRing2Ref].map((rRef, idx) => (
          <group key={`gwr-${idx}`} ref={rRef} visible={false}>
            <mesh
              geometry={assets.gwerzDiscGeo}
              material={idx === 1 ? assets.gwerzRingCyanMat : assets.gwerzRingGoldMat}
              frustumCulled={false}
            />
            <mesh
              geometry={assets.gwerzTorusGeo}
              material={assets.gwerzRimMat}
              frustumCulled={false}
            />
          </group>
        ))}
        {ACOUSTIC_PILLAR_INDICES.map((i) => (
          <mesh
            key={`pil-${i}`}
            ref={(el) => {
              gwerzPillarRefs.current[i] = el;
            }}
            geometry={assets.acousticPillarGeo}
            material={assets.acousticPillarMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
      </group>

      {/* 3f. CHANT D'APAISEMENT & LANTERN HEAL */}
      <group ref={healGroupRef} visible={false}>
        <group ref={healHelixGroupRef}>
          {assets.helixGeos.map((geo, idx) => (
            <mesh
              key={`hlx-${idx}`}
              geometry={geo}
              material={assets.healHelixMat}
              frustumCulled={false}
            />
          ))}
        </group>
        {[0, 1, 2, 3].map((i) => (
          <mesh
            key={`chm-${i}`}
            ref={(el) => {
              healChimeRefs.current[i] = el;
            }}
            geometry={assets.chimeRingGeo}
            material={assets.healChimeMat}
            frustumCulled={false}
          />
        ))}
        {EMBER_INDICES.map((i) => (
          <mesh
            key={`emb-${i}`}
            ref={(el) => {
              healEmberRefs.current[i] = el;
            }}
            geometry={assets.wispDiamondGeo}
            material={assets.healEmberMat}
            frustumCulled={false}
          />
        ))}
      </group>

      {/* 3g. MARQUE DE L'ANNWN (Ombrier du Yeun) */}
      <group ref={marqueGroupRef} visible={false}>
        <group ref={marqueSealRef} visible={false}>
          <mesh
            geometry={assets.discQuadGeo}
            material={assets.annwnSealDiscMat}
            scale={4.2}
            frustumCulled={false}
          />
          <mesh
            geometry={assets.annwnSealRingGeo}
            material={assets.annwnSealRingMat}
            frustumCulled={false}
          />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
            const a = (i / 8) * Math.PI * 2;
            return (
              <mesh
                key={`aprg-${i}`}
                geometry={assets.annwnProngGeo}
                material={assets.annwnSealRingMat}
                position={[Math.cos(a) * 2.28, Math.sin(a) * 2.28, 0]}
                rotation={[0, 0, a - Math.PI * 0.5]}
                frustumCulled={false}
              />
            );
          })}
        </group>
        <mesh
          ref={marqueBeamRef}
          geometry={assets.annwnBeamGeo}
          material={assets.annwnBeamMat}
          visible={false}
          frustumCulled={false}
        />
        <group ref={marqueBrandRef} visible={false}>
          <mesh
            geometry={assets.discQuadGeo}
            material={assets.annwnBrandMat}
            frustumCulled={false}
          />
        </group>
        {ANNWN_WISP_INDICES.map((i) => (
          <mesh
            key={`awsp-${i}`}
            ref={(el) => {
              marqueWispRefs.current[i] = el;
            }}
            geometry={assets.wispDiamondGeo}
            material={assets.ectoMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
      </group>

      {/* 3h. ÉTREINTE DES RONCES (Ombrier du Yeun) */}
      <group ref={roncesGroupRef} visible={false}>
        <mesh
          ref={roncesCrack0Ref}
          geometry={assets.discQuadGeo}
          material={assets.roncesCrackMat}
          visible={false}
          frustumCulled={false}
        />
        <mesh
          ref={roncesCrack1Ref}
          geometry={assets.discQuadGeo}
          material={assets.roncesCrackMat}
          visible={false}
          frustumCulled={false}
        />
        <group ref={roncesSlot0Ref} visible={false}>
          {BRIAR_INDICES.slice(0, BRIAR_PER_ENEMY).map((v) => (
            <group key={`br0-${v}`}>
              <mesh
                geometry={assets.briarVines[v].geo}
                material={assets.briarMat}
                castShadow
                frustumCulled={false}
              />
              <mesh
                geometry={assets.briarVines[v].geo}
                material={assets.inkOutlineMat}
                scale={[1.05, 1.005, 1.05]}
                frustumCulled={false}
              />
            </group>
          ))}
          {assets.flatThorns.map((th, idx) =>
            th.enemySlot === 0 ? (
              <mesh
                key={`th0-${idx}`}
                ref={(el) => {
                  roncesThornRefs.current[idx] = el;
                }}
                geometry={assets.thornSpikeGeo}
                material={assets.thornMat}
                position={[th.x, th.y, th.z]}
                rotation={[th.rx, th.ry, th.rz]}
                visible={false}
                frustumCulled={false}
              />
            ) : null
          )}
        </group>
        <group ref={roncesSlot1Ref} visible={false}>
          {BRIAR_INDICES.slice(BRIAR_PER_ENEMY).map((v) => (
            <group key={`br1-${v}`}>
              <mesh
                geometry={assets.briarVines[v].geo}
                material={assets.briarMat}
                castShadow
                frustumCulled={false}
              />
              <mesh
                geometry={assets.briarVines[v].geo}
                material={assets.inkOutlineMat}
                scale={[1.05, 1.005, 1.05]}
                frustumCulled={false}
              />
            </group>
          ))}
          {assets.flatThorns.map((th, idx) =>
            th.enemySlot === 1 ? (
              <mesh
                key={`th1-${idx}`}
                ref={(el) => {
                  roncesThornRefs.current[idx] = el;
                }}
                geometry={assets.thornSpikeGeo}
                material={assets.thornMat}
                position={[th.x, th.y, th.z]}
                rotation={[th.rx, th.ry, th.rz]}
                visible={false}
                frustumCulled={false}
              />
            ) : null
          )}
        </group>
        {ECTO_INDICES.map((i) => (
          <mesh
            key={`ect-${i}`}
            ref={(el) => {
              roncesEctoRefs.current[i] = el;
            }}
            geometry={assets.wispDiamondGeo}
            material={assets.ectoMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
      </group>

      {/* 3i. SÉISME DES ALIGNEMENTS — 8 ALIGNMENT OBELISKS + DUAL RINGS + DEBRIS */}
      <group ref={alignGroupRef} visible={false}>
        {ALIGN_OBELISK_INDICES.map((i) => (
          <group
            key={`al-ob-${i}`}
            ref={(el) => {
              alignObeliskRefs.current[i] = el;
            }}
            visible={false}
          >
            <mesh
              geometry={assets.alignObeliskGeos[i]}
              material={assets.graniteSpireMat}
              castShadow
              receiveShadow
              frustumCulled={false}
            />
            <mesh
              geometry={assets.alignObeliskGeos[i]}
              material={assets.inkOutlineMat}
              scale={[1.045, 1.015, 1.045]}
              frustumCulled={false}
            />
            <mesh
              geometry={assets.spireRuneStripGeo}
              material={assets.alignObeliskRuneMat}
              position={[0, assets.alignObeliskConfigs[i].height * 0.45, 0.24]}
              frustumCulled={false}
            />
          </group>
        ))}
        <mesh
          ref={alignRingInnerRef}
          geometry={assets.shockRingGeo}
          material={assets.alignRingInnerMat}
          position={[0, 0.14, 0]}
          rotation={[-Math.PI * 0.5, 0, 0]}
          visible={false}
          frustumCulled={false}
        />
        <mesh
          ref={alignRingOuterRef}
          geometry={assets.shockThinRingGeo}
          material={assets.alignRingOuterMat}
          position={[0, 0.18, 0]}
          rotation={[-Math.PI * 0.5, 0, 0]}
          visible={false}
          frustumCulled={false}
        />
        {ALIGN_DEBRIS_INDICES.map((i) => (
          <mesh
            key={`al-deb-${i}`}
            ref={(el) => {
              alignDebrisRefs.current[i] = el;
            }}
            geometry={assets.debrisGeo}
            material={assets.graniteSpireMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
      </group>

      {/* 3j. VAGUE D'IROISE — TIDAL CREST + 3 SEA-FOAM ARCS + HERO SHIMMER */}
      <group ref={vagueGroupRef} visible={false}>
        <mesh
          ref={vagueCrestRef}
          geometry={assets.vagueCrestGeo}
          material={assets.vagueCrestMat}
          visible={false}
          frustumCulled={false}
        />
        {[0, 1, 2].map((i) => (
          <mesh
            key={`vg-arc-${i}`}
            ref={(el) => {
              vagueArcRefs.current[i] = el;
            }}
            geometry={assets.vagueArcGeo}
            material={assets.vagueArcMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
        <mesh
          ref={vagueHeroRingRef}
          geometry={assets.shockThinRingGeo}
          material={assets.vagueHeroRingMat}
          rotation={[-Math.PI * 0.5, 0, 0]}
          visible={false}
          frustumCulled={false}
        />
      </group>

      {/* 3k. REQUIEM D'YS — 3 BELL-CHORD RINGS + 6 PILLARS + 14 SIGIL SHARDS */}
      <group ref={requiemGroupRef} visible={false}>
        {[0, 1, 2].map((i) => (
          <mesh
            key={`rq-ring-${i}`}
            ref={(el) => {
              requiemRingRefs.current[i] = el;
            }}
            geometry={assets.requiemRingGeo}
            material={i % 2 === 0 ? assets.requiemRingGoldMat : assets.requiemRingVioletMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
        {REQUIEM_PILLAR_INDICES.map((i) => (
          <mesh
            key={`rq-pil-${i}`}
            ref={(el) => {
              requiemPillarRefs.current[i] = el;
            }}
            geometry={assets.acousticPillarGeo}
            material={assets.requiemPillarMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
        {REQUIEM_SHARD_INDICES.map((i) => (
          <mesh
            key={`rq-sh-${i}`}
            ref={(el) => {
              requiemShardRefs.current[i] = el;
            }}
            geometry={assets.requiemShardGeo}
            material={assets.requiemShardMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
      </group>

      {/* 3l. MOISSON DU SEUIL — TWIN SCYTHE CRESCENTS + 12 SOUL-SHARD WISPS */}
      <group ref={moissonGroupRef} visible={false}>
        <mesh
          ref={moissonScytheARef}
          geometry={assets.moissonScytheGeo}
          material={assets.moissonScytheMatA}
          visible={false}
          frustumCulled={false}
        />
        <mesh
          ref={moissonScytheBRef}
          geometry={assets.moissonScytheGeo}
          material={assets.moissonScytheMatB}
          visible={false}
          frustumCulled={false}
        />
        {MOISSON_WISP_INDICES.map((i) => (
          <mesh
            key={`ms-w-${i}`}
            ref={(el) => {
              moissonWispRefs.current[i] = el;
            }}
            geometry={assets.moissonWispGeo}
            material={assets.moissonWispMat}
            visible={false}
            frustumCulled={false}
          />
        ))}
      </group>
    </group>
  );
};

export default BattleVfxStage;
