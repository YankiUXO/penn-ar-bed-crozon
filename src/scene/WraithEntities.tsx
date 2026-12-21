import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getWalkableHeight, WORLD_LANDMARKS } from '../config/crozonWorld';
import {
  createBdToonMaterial,
  createInkOutlineMaterial,
} from '../engine/shaders/bdMaterials';
import { BattleEnemyAnim, runtimeState, useGameStore } from '../state/gameStore';

const BATTLE_HALF_SPAN = 3.4;
const BATTLE_ENEMY_LATERAL = 1.4;

// 5 articulated predatory talons per skeletal hand (thumb -> pinky)
const CLAW_FINGER_CONFIGS = [
  { x: -0.078, y: -0.02, z: 0.025, baseRx: 0.28, baseRz: 0.56, len: 0.21, phase: 0.0 },
  { x: -0.044, y: -0.055, z: 0.044, baseRx: 0.34, baseRz: 0.24, len: 0.26, phase: 1.1 },
  { x: 0.0, y: -0.068, z: 0.054, baseRx: 0.38, baseRz: 0.0, len: 0.29, phase: 2.3 },
  { x: 0.042, y: -0.058, z: 0.042, baseRx: 0.35, baseRz: -0.22, len: 0.26, phase: 3.4 },
  { x: 0.074, y: -0.036, z: 0.022, baseRx: 0.32, baseRz: -0.48, len: 0.22, phase: 4.6 },
] as const;

// 8 vertex-animated tattered burial strips for Barrow-Reaper (6 coat drapes + 2 elbow sleeve drapes)
const BARROW_STRIP_CONFIGS = [
  // 6 parted coat hem / flank / back shredded ribbons
  { x: -0.27, y: 1.12, z: 0.19, rotY: 0.56, width: 0.22, length: 1.08, phase: 0.0, isSleeve: false, side: -1 },
  { x: 0.27, y: 1.12, z: 0.19, rotY: -0.56, width: 0.22, length: 1.08, phase: 1.5, isSleeve: false, side: 1 },
  { x: -0.35, y: 1.16, z: -0.04, rotY: 1.55, width: 0.25, length: 1.16, phase: 2.8, isSleeve: false, side: -1 },
  { x: 0.35, y: 1.16, z: -0.04, rotY: -1.55, width: 0.25, length: 1.16, phase: 4.1, isSleeve: false, side: 1 },
  { x: -0.18, y: 1.2, z: -0.28, rotY: 2.75, width: 0.28, length: 1.24, phase: 5.3, isSleeve: false, side: -1 },
  { x: 0.18, y: 1.2, z: -0.28, rotY: -2.75, width: 0.28, length: 1.24, phase: 0.9, isSleeve: false, side: 1 },
  // 2 ragged torn sleeve drapes hanging directly from left & right bony elbows
  { x: 0.0, y: -0.02, z: -0.03, rotY: 0.25, width: 0.21, length: 0.78, phase: 2.1, isSleeve: true, side: -1 },
  { x: 0.0, y: -0.02, z: -0.03, rotY: -0.25, width: 0.21, length: 0.78, phase: 3.7, isSleeve: true, side: 1 },
] as const;

// 6 upward-drifting drowned kelp / burial-shroud ribbons for Ombre d'Ys
const REVENANT_STRIP_CONFIGS = [
  { x: -0.22, y: 0.56, z: 0.14, rotY: 0.42, width: 0.17, length: 0.96, phase: 0.2, isSleeve: false, side: -1 },
  { x: 0.22, y: 0.56, z: 0.14, rotY: -0.42, width: 0.17, length: 0.96, phase: 1.8, isSleeve: false, side: 1 },
  { x: -0.29, y: 0.88, z: -0.08, rotY: 1.65, width: 0.16, length: 1.08, phase: 3.0, isSleeve: false, side: -1 },
  { x: 0.29, y: 0.88, z: -0.08, rotY: -1.65, width: 0.16, length: 1.08, phase: 4.4, isSleeve: false, side: 1 },
  { x: -0.14, y: 1.28, z: -0.2, rotY: 2.85, width: 0.14, length: 0.88, phase: 5.2, isSleeve: false, side: -1 },
  { x: 0.14, y: 1.28, z: -0.2, rotY: -2.85, width: 0.14, length: 0.88, phase: 0.9, isSleeve: false, side: 1 },
] as const;

// 8 heavy wet monastic hem drapes & drowned kelp ribbons for Le Sonneur Englouti d'Ys (3.3m Boss)
const BOSS_STRIP_CONFIGS = [
  { x: -0.44, y: 1.48, z: 0.28, rotY: 0.58, width: 0.34, length: 1.46, phase: 0.1, isSleeve: false, side: -1 },
  { x: 0.44, y: 1.48, z: 0.28, rotY: -0.58, width: 0.34, length: 1.46, phase: 1.7, isSleeve: false, side: 1 },
  { x: -0.56, y: 1.54, z: -0.06, rotY: 1.56, width: 0.36, length: 1.54, phase: 2.9, isSleeve: false, side: -1 },
  { x: 0.56, y: 1.54, z: -0.06, rotY: -1.56, width: 0.36, length: 1.54, phase: 4.2, isSleeve: false, side: 1 },
  { x: -0.28, y: 1.6, z: -0.42, rotY: 2.74, width: 0.4, length: 1.64, phase: 5.4, isSleeve: false, side: -1 },
  { x: 0.28, y: 1.6, z: -0.42, rotY: -2.74, width: 0.4, length: 1.64, phase: 0.8, isSleeve: false, side: 1 },
  // 2 dripping wet kelp & tattered monastic sleeve drapes hanging from elbows/wrists
  { x: 0.0, y: -0.04, z: -0.04, rotY: 0.22, width: 0.26, length: 0.96, phase: 2.2, isSleeve: true, side: -1 },
  { x: 0.0, y: -0.04, z: -0.04, rotY: -0.22, width: 0.28, length: 1.05, phase: 3.8, isSleeve: true, side: 1 },
] as const;

// 10 bobbing broken driftwood planks, rusted chain links & rising abyssal/crimson embers around Boss base
const BOSS_DEBRIS_CONFIGS = [
  { angle: 0.0, radius: 0.92, speed: 0.62, ySpeed: 0.3, offset: 0.05, kind: 'driftwood' as const },
  { angle: 0.63, radius: 1.12, speed: 0.78, ySpeed: 0.48, offset: 0.18, kind: 'ember' as const },
  { angle: 1.26, radius: 0.86, speed: 0.55, ySpeed: 0.26, offset: 0.31, kind: 'chain' as const },
  { angle: 1.88, radius: 1.24, speed: 0.84, ySpeed: 0.54, offset: 0.44, kind: 'ember' as const },
  { angle: 2.51, radius: 0.98, speed: 0.6, ySpeed: 0.32, offset: 0.57, kind: 'driftwood' as const },
  { angle: 3.14, radius: 1.16, speed: 0.82, ySpeed: 0.5, offset: 0.69, kind: 'ember' as const },
  { angle: 3.77, radius: 0.88, speed: 0.58, ySpeed: 0.28, offset: 0.81, kind: 'chain' as const },
  { angle: 4.4, radius: 1.22, speed: 0.88, ySpeed: 0.56, offset: 0.92, kind: 'ember' as const },
  { angle: 5.03, radius: 0.96, speed: 0.64, ySpeed: 0.34, offset: 0.11, kind: 'driftwood' as const },
  { angle: 5.65, radius: 1.08, speed: 0.74, ySpeed: 0.44, offset: 0.63, kind: 'chain' as const },
] as const;

// 8 orbiting bone splinters & drifting soul-fire shards around base
const GRAVE_SHARD_CONFIGS = [
  { angle: 0.0, radius: 0.46, speed: 0.85, ySpeed: 0.42, offset: 0.05, isBone: true },
  { angle: 0.785, radius: 0.58, speed: 0.65, ySpeed: 0.52, offset: 0.22, isBone: false },
  { angle: 1.571, radius: 0.42, speed: 0.92, ySpeed: 0.38, offset: 0.37, isBone: true },
  { angle: 2.356, radius: 0.64, speed: 0.58, ySpeed: 0.48, offset: 0.51, isBone: false },
  { angle: 3.142, radius: 0.48, speed: 0.8, ySpeed: 0.44, offset: 0.64, isBone: true },
  { angle: 3.927, radius: 0.6, speed: 0.72, ySpeed: 0.55, offset: 0.78, isBone: false },
  { angle: 4.712, radius: 0.44, speed: 0.88, ySpeed: 0.4, offset: 0.89, isBone: true },
  { angle: 5.498, radius: 0.55, speed: 0.68, ySpeed: 0.5, offset: 0.14, isBone: false },
] as const;

const BREAK_SPARK_ANGLES = [0, 1.047, 2.094, 3.142, 4.189, 5.236] as const;

const DISSOLVE_SHARD_CONFIGS = [
  { angle: 0.0, radMul: 1.0, yOff: 0.1, isBone: true },
  { angle: 0.52, radMul: 1.25, yOff: 0.35, isBone: false },
  { angle: 1.05, radMul: 0.85, yOff: 0.62, isBone: true },
  { angle: 1.57, radMul: 1.35, yOff: 0.25, isBone: false },
  { angle: 2.09, radMul: 0.95, yOff: 0.85, isBone: true },
  { angle: 2.62, radMul: 1.18, yOff: 0.48, isBone: false },
  { angle: 3.14, radMul: 1.05, yOff: 0.72, isBone: true },
  { angle: 3.67, radMul: 1.32, yOff: 0.18, isBone: false },
  { angle: 4.19, radMul: 0.9, yOff: 0.95, isBone: true },
  { angle: 4.71, radMul: 1.22, yOff: 0.42, isBone: false },
  { angle: 5.24, radMul: 1.1, yOff: 0.68, isBone: true },
  { angle: 5.76, radMul: 1.28, yOff: 0.3, isBone: false },
] as const;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function createPrng(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

// ============================================================================
// CACHED 512px PROCEDURAL HORROR TEXTURES
// (tatteredBurialLinen, decayedSpectralBone, ectoplasmNoise, barnacleMonkRobe, patinaBronzeBell)
// ============================================================================
type WraithTexKind =
  | 'tatteredBurialLinen'
  | 'decayedSpectralBone'
  | 'ectoplasmNoise'
  | 'barnacleMonkRobe'
  | 'patinaBronzeBell';
const wraithTexCache = new Map<WraithTexKind, THREE.Texture>();

function buildSeamlessEctoplasmNoiseCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const rand = createPrng(61397);

  // Build periodic 64x64 lattice tables for ultra-fast seamless multi-octave fBm
  const G = 64;
  const gridA = new Float32Array(G * G);
  const gridB = new Float32Array(G * G);
  for (let i = 0; i < G * G; i++) {
    gridA[i] = rand();
    gridB[i] = rand();
  }

  const samplePeriodic = (grid: Float32Array, x: number, y: number, period: number): number => {
    const px = ((x % period) + period) % period;
    const py = ((y % period) + period) % period;
    const ix0 = Math.floor(px);
    const iy0 = Math.floor(py);
    const ix1 = (ix0 + 1) % period;
    const iy1 = (iy0 + 1) % period;
    const fx = px - ix0;
    const fy = py - iy0;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const g0 = (ix0 & (G - 1)) + ((iy0 & (G - 1)) << 6);
    const g1 = (ix1 & (G - 1)) + ((iy0 & (G - 1)) << 6);
    const g2 = (ix0 & (G - 1)) + ((iy1 & (G - 1)) << 6);
    const g3 = (ix1 & (G - 1)) + ((iy1 & (G - 1)) << 6);
    const a = grid[g0] + (grid[g1] - grid[g0]) * ux;
    const b = grid[g2] + (grid[g3] - grid[g2]) * ux;
    return a + (b - a) * uy;
  };

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Domain warp for organic ghostly smoke curls
      const wx = samplePeriodic(gridB, u * 4, v * 4, 4) - 0.5;
      const wy = samplePeriodic(gridA, u * 4 + 1.7, v * 4 + 2.9, 4) - 0.5;

      // R: broad swirling smoky mist fBm
      const f1 = samplePeriodic(gridA, (u + wx * 0.24) * 4, (v + wy * 0.24) * 4, 4);
      const f2 = samplePeriodic(gridA, (u + wx * 0.16) * 8, (v + wy * 0.16) * 8, 8);
      const f3 = samplePeriodic(gridA, (u - wy * 0.1) * 16, (v + wx * 0.1) * 16, 16);
      const smoke = clamp01(f1 * 0.54 + f2 * 0.3 + f3 * 0.16);

      // G: vertically stretched ghostly wisp tendrils (higher X freq, lower Y freq)
      const w1 = samplePeriodic(gridB, (u + wx * 0.2) * 12, (v + wy * 0.08) * 4, 12);
      const w2 = samplePeriodic(gridA, (u - wy * 0.12) * 24, (v + wx * 0.05) * 8, 24);
      const ridge = 1.0 - Math.abs(w1 * 2.0 - 1.0);
      const wisps = clamp01(ridge * ridge * 0.72 + w2 * 0.34);

      // B: frothy fine dissolve mask
      const d1 = samplePeriodic(gridB, u * 16, v * 16, 16);
      const d2 = samplePeriodic(gridA, u * 32, v * 32, 32);
      const dissolve = clamp01(smoke * 0.42 + d1 * 0.38 + d2 * 0.2);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(smoke * 255);
      data[idx + 1] = Math.round(wisps * 255);
      data[idx + 2] = Math.round(dissolve * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

function getWraithHorrorTexture(kind: WraithTexKind): THREE.Texture {
  const cached = wraithTexCache.get(kind);
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const fallback = new THREE.DataTexture(new Uint8Array([196, 206, 204, 255]), 1, 1, THREE.RGBAFormat);
    fallback.wrapS = THREE.RepeatWrapping;
    fallback.wrapT = THREE.RepeatWrapping;
    fallback.needsUpdate = true;
    wraithTexCache.set(kind, fallback);
    return fallback;
  }

  const size = 512;

  if (kind === 'ectoplasmNoise') {
    const canvas = buildSeamlessEctoplasmNoiseCanvas(size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    wraithTexCache.set(kind, tex);
    return tex;
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    if (kind === 'tatteredBurialLinen') {
      const rand = createPrng(77171);

      // Readable mid-light mottled damp slate-linen base so MeshToonMaterial renders #243338..#42585e (NEVER black!)
      ctx.fillStyle = '#aebfc0';
      ctx.fillRect(0, 0, size, size);

      // Broad weathered vertical drapery fold washes (light ridges & dark damp troughs)
      for (let i = 0; i < 16; i++) {
        const fx = (i / 16) * size;
        const fw = size / 16;
        const grad = ctx.createLinearGradient(fx, 0, fx + fw, 0);
        grad.addColorStop(0.0, 'rgba(20, 30, 34, 0.34)');
        grad.addColorStop(0.38, 'rgba(220, 234, 232, 0.22)');
        grad.addColorStop(0.7, 'rgba(130, 152, 154, 0.08)');
        grad.addColorStop(1.0, 'rgba(16, 26, 30, 0.38)');
        ctx.fillStyle = grad;
        ctx.fillRect(fx, 0, fw, size);
      }

      // Coarse woven burial linen warp & weft threads
      for (let i = 0; i < size; i += 4) {
        ctx.strokeStyle = i % 8 === 0 ? 'rgba(22, 34, 38, 0.26)' : 'rgba(232, 240, 238, 0.16)';
        ctx.lineWidth = i % 12 === 0 ? 1.5 : 0.9;
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + (rand() - 0.5) * 3.5, size);
        ctx.stroke();

        if (i % 6 === 0) {
          ctx.strokeStyle = i % 12 === 0 ? 'rgba(18, 28, 32, 0.22)' : 'rgba(224, 235, 232, 0.14)';
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.moveTo(0, i);
          ctx.lineTo(size, i + (rand() - 0.5) * 4.5);
          ctx.stroke();
        }
      }

      // Damp grave-lichen, coastal sea-salt rings & mold blotches (wrapped seamlessly)
      for (let i = 0; i < 110; i++) {
        const cx = rand() * size;
        const cy = rand() * size;
        const rx = 10 + rand() * 34;
        const ry = 8 + rand() * 28;
        const roll = rand();
        const fill =
          roll < 0.36
            ? 'rgba(14, 24, 28, 0.22)'
            : roll < 0.68
              ? 'rgba(66, 102, 82, 0.22)'
              : 'rgba(218, 234, 230, 0.18)';
        for (const ox of [-size, 0, size]) {
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.ellipse(cx + ox, cy, rx, ry, (rand() - 0.5) * 0.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Crisp Franco-Belgian dip-pen cross-hatching tucked into cloth creases
      ctx.strokeStyle = 'rgba(10, 16, 19, 0.42)';
      ctx.lineWidth = 1.05;
      for (let i = 0; i < 240; i++) {
        const cx = rand() * size;
        const cy = rand() * size;
        const count = 3 + Math.floor(rand() * 5);
        const len = 12 + rand() * 22;
        const diag = rand() > 0.35 ? 0.62 : -0.62;
        for (let k = 0; k < count; k++) {
          const hx = cx + k * 4.2;
          const hy = cy + k * 1.6;
          ctx.beginPath();
          ctx.moveTo(hx, hy);
          ctx.lineTo(hx + len * diag, hy + len * 0.78);
          ctx.stroke();
        }
      }

      // Ragged frayed thread slashes & dark inked hem tears on lower half
      for (let i = 0; i < 58; i++) {
        const x = rand() * size;
        const y = size * 0.48 + rand() * size * 0.46;
        const h = 28 + rand() * 76;
        ctx.strokeStyle = 'rgba(6, 10, 12, 0.72)';
        ctx.lineWidth = 1.8 + rand() * 1.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rand() - 0.5) * 14, y + h);
        ctx.stroke();

        // Pale frayed thread edge right beside tear
        ctx.strokeStyle = 'rgba(226, 240, 238, 0.38)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(x + 2.2, y + 3);
        ctx.lineTo(x + 2.2 + (rand() - 0.5) * 12, y + h * 0.9);
        ctx.stroke();
      }
    } else if (kind === 'decayedSpectralBone') {
      // decayedSpectralBone: weathered pale-ivory / corpse-teal bone with cracks, dark inked sockets & marrow grime
      const rand = createPrng(88219);
      ctx.fillStyle = '#dde6df';
      ctx.fillRect(0, 0, size, size);

      // Aged ivory / corpse-teal mottling & joint grime patches
      for (let i = 0; i < 95; i++) {
        const cx = rand() * size;
        const cy = rand() * size;
        const r = 14 + rand() * 44;
        const tone = rand();
        ctx.fillStyle =
          tone < 0.38
            ? 'rgba(30, 50, 50, 0.16)'
            : tone < 0.72
              ? 'rgba(92, 162, 152, 0.18)'
              : 'rgba(246, 250, 244, 0.24)';
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Longitudinal fibrous bone striations
      for (let i = 0; i < 360; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const len = 18 + rand() * 78;
        ctx.strokeStyle =
          rand() > 0.36 ? 'rgba(22, 34, 36, 0.28)' : 'rgba(84, 156, 148, 0.24)';
        ctx.lineWidth = 0.85 + rand() * 1.3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rand() - 0.5) * 8, y + len);
        ctx.stroke();
      }

      // Fine cross-hatched inked socket grime bands
      ctx.strokeStyle = 'rgba(12, 20, 22, 0.34)';
      ctx.lineWidth = 0.9;
      for (let i = 0; i < 120; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const len = 8 + rand() * 14;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + len * 0.7, y + len * 0.5);
        ctx.stroke();
      }

      // Deep dark inked bone fracture fissures & cranial sutures
      for (let i = 0; i < 36; i++) {
        let cx = rand() * size;
        let cy = rand() * size;
        ctx.strokeStyle = 'rgba(8, 13, 15, 0.74)';
        ctx.lineWidth = 1.4 + rand() * 0.9;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        const segs = 5 + Math.floor(rand() * 4);
        for (let s = 0; s < segs; s++) {
          cx += (rand() - 0.5) * 26;
          cy += 8 + rand() * 20;
          ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      }

      // Marrow pores & pitting
      for (let i = 0; i < 650; i++) {
        const x = rand() * size;
        const y = rand() * size;
        ctx.fillStyle = rand() > 0.4 ? 'rgba(14, 22, 24, 0.32)' : 'rgba(248, 252, 248, 0.28)';
        ctx.fillRect(x, y, 1.8, 1.8);
      }
    } else if (kind === 'barnacleMonkRobe') {
      // Drenched medieval Breton monastic sackcloth crusted with calcified sea-barnacles & kelp streaks
      const rand = createPrng(94317);
      ctx.fillStyle = '#9aa8a6';
      ctx.fillRect(0, 0, size, size);

      // Deep drenched vertical cassock drapery pleats
      for (let i = 0; i < 14; i++) {
        const fx = (i / 14) * size;
        const fw = size / 14;
        const grad = ctx.createLinearGradient(fx, 0, fx + fw, 0);
        grad.addColorStop(0.0, 'rgba(12, 20, 24, 0.44)');
        grad.addColorStop(0.36, 'rgba(206, 222, 220, 0.22)');
        grad.addColorStop(0.72, 'rgba(98, 118, 120, 0.10)');
        grad.addColorStop(1.0, 'rgba(10, 16, 20, 0.48)');
        ctx.fillStyle = grad;
        ctx.fillRect(fx, 0, fw, size);
      }

      // Coarse heavy abbey wool twill weave
      for (let i = 0; i < size; i += 4) {
        ctx.strokeStyle = i % 8 === 0 ? 'rgba(18, 26, 30, 0.28)' : 'rgba(218, 228, 226, 0.14)';
        ctx.lineWidth = i % 12 === 0 ? 1.6 : 0.9;
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + (rand() - 0.5) * 4, size);
        ctx.stroke();

        if (i % 6 === 0) {
          ctx.strokeStyle = 'rgba(16, 24, 28, 0.22)';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(0, i);
          ctx.lineTo(size, i + (rand() - 0.5) * 5);
          ctx.stroke();
        }
      }

      // Wet dark olive-emerald kelp stains & dried pale salt-tide marks
      for (let i = 0; i < 95; i++) {
        const cx = rand() * size;
        const cy = rand() * size;
        const rx = 12 + rand() * 38;
        const ry = 18 + rand() * 52;
        const roll = rand();
        const fill =
          roll < 0.42
            ? 'rgba(30, 62, 46, 0.26)'
            : roll < 0.72
              ? 'rgba(14, 24, 28, 0.24)'
              : 'rgba(220, 232, 226, 0.19)';
        for (const ox of [-size, 0, size]) {
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.ellipse(cx + ox, cy, rx, ry, (rand() - 0.5) * 0.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Heavy Franco-Belgian dip-pen cross-hatching in deep shadowed folds
      ctx.strokeStyle = 'rgba(8, 13, 16, 0.46)';
      ctx.lineWidth = 1.1;
      for (let i = 0; i < 230; i++) {
        const cx = rand() * size;
        const cy = rand() * size;
        const lines = 3 + Math.floor(rand() * 5);
        const len = 12 + rand() * 22;
        const diag = rand() > 0.4 ? 0.58 : -0.58;
        for (let k = 0; k < lines; k++) {
          ctx.beginPath();
          ctx.moveTo(cx + k * 4.2, cy + k * 1.4);
          ctx.lineTo(cx + k * 4.2 + len * diag, cy + k * 1.4 + len * 0.8);
          ctx.stroke();
        }
      }

      // Crusted calcified sea-barnacle clusters (pale chalky conical shells with dark crater cores!)
      for (let c = 0; c < 34; c++) {
        const clusterX = rand() * size;
        const clusterY = size * 0.18 + rand() * size * 0.78;
        const count = 4 + Math.floor(rand() * 7);
        for (let b = 0; b < count; b++) {
          const bx = clusterX + (rand() - 0.5) * 42;
          const by = clusterY + (rand() - 0.5) * 34;
          const br = 3.2 + rand() * 5.2;
          for (const ox of [-size, 0, size]) {
            ctx.fillStyle = 'rgba(14, 20, 22, 0.65)';
            ctx.beginPath();
            ctx.arc(bx + ox + 1.2, by + 1.2, br + 1.1, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = rand() > 0.3 ? '#d4dcd2' : '#bcc8be';
            ctx.beginPath();
            ctx.arc(bx + ox, by, br, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = 'rgba(16, 22, 24, 0.72)';
            ctx.lineWidth = 0.9;
            ctx.stroke();

            ctx.fillStyle = '#182226';
            ctx.beginPath();
            ctx.arc(bx + ox, by, br * 0.42, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    } else {
      // patinaBronzeBell: aged drowned abbey bronze + thick sea-verdigris patina + carved Celtic frieze + cracks
      const rand = createPrng(51983);
      ctx.fillStyle = '#b4a98c';
      ctx.fillRect(0, 0, size, size);

      // Hammered bronze horizontal lathe sheen bands
      for (let y = 0; y < size; y += 3) {
        const shade = Math.sin((y / size) * Math.PI * 18) * 0.08 + (rand() - 0.5) * 0.08;
        ctx.fillStyle =
          shade > 0
            ? `rgba(232, 218, 178, ${Math.abs(shade).toFixed(3)})`
            : `rgba(38, 32, 22, ${Math.abs(shade).toFixed(3)})`;
        ctx.fillRect(0, y, size, 3);
      }

      // Thick mottled oxidized sea-verdigris patina pooling across drowned bronze
      for (let i = 0; i < 140; i++) {
        const cx = rand() * size;
        const cy = rand() * size;
        const rx = 14 + rand() * 44;
        const ry = 10 + rand() * 34;
        const roll = rand();
        const fill =
          roll < 0.44
            ? 'rgba(72, 162, 146, 0.34)'
            : roll < 0.76
              ? 'rgba(48, 114, 108, 0.28)'
              : 'rgba(132, 206, 188, 0.22)';
        for (const ox of [-size, 0, size]) {
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.ellipse(cx + ox, cy, rx, ry, (rand() - 0.5) * 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // TWO CARVED MEDIEVAL BRETON CELTIC FRIEZE BANDS (crown & lower sound-bow!)
      const drawCelticFrieze = (bandY: number, bandH: number) => {
        ctx.fillStyle = 'rgba(26, 36, 32, 0.42)';
        ctx.fillRect(0, bandY, size, bandH);

        // Raised bronze top & bottom fillet borders
        ctx.strokeStyle = 'rgba(12, 16, 16, 0.85)';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(0, bandY);
        ctx.lineTo(size, bandY);
        ctx.moveTo(0, bandY + bandH);
        ctx.lineTo(size, bandY + bandH);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(232, 218, 178, 0.65)';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(0, bandY + 3);
        ctx.lineTo(size, bandY + 3);
        ctx.moveTo(0, bandY + bandH - 3);
        ctx.lineTo(size, bandY + bandH - 3);
        ctx.stroke();

        // Interlocking engraved Celtic diamond-spiral medallions along the frieze
        const cellW = size / 8;
        const midY = bandY + bandH * 0.5;
        for (let k = 0; k < 8; k++) {
          const cx = (k + 0.5) * cellW;
          const r = bandH * 0.33;
          ctx.strokeStyle = 'rgba(226, 214, 172, 0.75)';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(cx, midY - r);
          ctx.lineTo(cx + r * 1.15, midY);
          ctx.lineTo(cx, midY + r);
          ctx.lineTo(cx - r * 1.15, midY);
          ctx.closePath();
          ctx.stroke();

          ctx.strokeStyle = 'rgba(14, 22, 22, 0.85)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(cx, midY, r * 0.46, 0, Math.PI * 2);
          ctx.stroke();

          // Connecting interlace S-weave between medallions
          ctx.strokeStyle = 'rgba(130, 206, 188, 0.55)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(cx + r * 1.15, midY - 4);
          ctx.lineTo(cx + cellW - r * 1.15, midY + 4);
          ctx.stroke();
        }
      };
      drawCelticFrieze(size * 0.21, size * 0.11);
      drawCelticFrieze(size * 0.72, size * 0.12);

      // Deep dark inked stress-fracture cracks branching up from the battered rim
      for (let i = 0; i < 24; i++) {
        let cx = rand() * size;
        let cy = rand() * size;
        ctx.strokeStyle = 'rgba(10, 14, 14, 0.84)';
        ctx.lineWidth = 1.8 + rand() * 1.4;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        const segs = 5 + Math.floor(rand() * 5);
        for (let s = 0; s < segs; s++) {
          cx += (rand() - 0.5) * 28;
          cy -= 10 + rand() * 24;
          ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      }

      // Fine bronze pitting & salt crust
      for (let i = 0; i < 900; i++) {
        const x = rand() * size;
        const y = rand() * size;
        ctx.fillStyle = rand() > 0.5 ? 'rgba(20, 26, 24, 0.26)' : 'rgba(176, 226, 212, 0.22)';
        ctx.fillRect(x, y, 1.8, 1.8);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  wraithTexCache.set(kind, tex);
  return tex;
}

// ============================================================================
// SAFE GEOMETRY MERGING & PARAMETRIC SCULPTING HELPERS
// ============================================================================
function mergeNormalizedGeometries(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  let totalVerts = 0;

  for (let i = 0; i < geoms.length; i++) {
    const src = geoms[i];
    const g = src.index ? src.toNonIndexed() : src.clone();
    if (!g.attributes.normal) {
      g.computeVertexNormals();
    }
    const pos = g.attributes.position as THREE.BufferAttribute;
    if (!g.attributes.uv) {
      const uvs = new Float32Array(pos.count * 2);
      for (let k = 0; k < pos.count; k++) {
        uvs[k * 2] = pos.getX(k) * 0.5 + 0.5;
        uvs[k * 2 + 1] = pos.getY(k) * 0.5 + 0.5;
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    }
    totalVerts += pos.count;
    prepared.push(g);
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let vOffset = 0;
  for (let i = 0; i < prepared.length; i++) {
    const g = prepared[i];
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const count = pos.count;

    for (let k = 0; k < count; k++) {
      const p3 = (vOffset + k) * 3;
      const p2 = (vOffset + k) * 2;
      positions[p3] = pos.getX(k);
      positions[p3 + 1] = pos.getY(k);
      positions[p3 + 2] = pos.getZ(k);
      normals[p3] = norm.getX(k);
      normals[p3 + 1] = norm.getY(k);
      normals[p3 + 2] = norm.getZ(k);
      uvs[p2] = uv.getX(k);
      uvs[p2 + 1] = uv.getY(k);
    }
    vOffset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return merged;
}

function mirrorGeometryX(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.clone();
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    pos.setX(i, -pos.getX(i));
  }
  pos.needsUpdate = true;

  if (g.index) {
    const idx = g.index;
    for (let i = 0; i < idx.count; i += 3) {
      const b = idx.getX(i + 1);
      const c = idx.getX(i + 2);
      idx.setX(i + 1, c);
      idx.setX(i + 2, b);
    }
    idx.needsUpdate = true;
  } else {
    const uv = g.attributes.uv as THREE.BufferAttribute | undefined;
    for (let i = 0; i < pos.count; i += 3) {
      const bx = pos.getX(i + 1);
      const by = pos.getY(i + 1);
      const bz = pos.getZ(i + 1);
      pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
      pos.setXYZ(i + 2, bx, by, bz);
      if (uv) {
        const bu = uv.getX(i + 1);
        const bv = uv.getY(i + 1);
        uv.setXY(i + 1, uv.getX(i + 2), uv.getY(i + 2));
        uv.setXY(i + 2, bu, bv);
      }
    }
    pos.needsUpdate = true;
    if (uv) uv.needsUpdate = true;
  }

  g.computeVertexNormals();
  return g;
}

function buildParametricGrid(
  segU: number,
  segV: number,
  evalPoint: (u: number, v: number, out: THREE.Vector3) => void,
  uvScaleU = 1,
  uvScaleV = 1
): THREE.BufferGeometry {
  const cols = segU + 1;
  const rows = segV + 1;
  const vertCount = cols * rows;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const tmp = new THREE.Vector3();

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      evalPoint(u, v, tmp);
      const idx = iv * cols + iu;
      positions[idx * 3] = tmp.x;
      positions[idx * 3 + 1] = tmp.y;
      positions[idx * 3 + 2] = tmp.z;
      uvs[idx * 2] = u * uvScaleU;
      uvs[idx * 2 + 1] = v * uvScaleV;
    }
  }

  const indices: number[] = [];
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = (iv + 1) * cols + iu;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

interface ShroudStripData {
  geo: THREE.PlaneGeometry;
  restX: Float32Array;
  restY: Float32Array;
  restZ: Float32Array;
  vArr: Float32Array;
  count: number;
}

function buildTatteredStrip(
  width: number,
  length: number,
  upward = false,
  seed = 1
): ShroudStripData {
  const segX = 2;
  const segY = 7;
  const geo = new THREE.PlaneGeometry(width, length, segX, segY);
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;
  const restX = new Float32Array(count);
  const restY = new Float32Array(count);
  const restZ = new Float32Array(count);
  const vArr = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const col = i % (segX + 1);
    const row = Math.floor(i / (segX + 1));
    const u = col / segX;
    const v = row / segY;
    // Irregular tattered jagged silhouette narrowing to a shredded tip
    const notch = Math.sin(v * 9.5 + seed * 3.1 + col * 1.4) * 0.16 * v;
    const taper = Math.max(0.08, 1.0 - v * 0.84 + notch);
    const x = (u - 0.5) * width * taper;
    const y = upward ? v * length : -v * length;
    const z = Math.sin(v * Math.PI) * (upward ? -0.045 : 0.045) + (col === 1 ? 0.015 * (1 - v) : 0);

    restX[i] = x;
    restY[i] = y;
    restZ[i] = z;
    vArr[i] = v;
    posAttr.setXYZ(i, x, y, z);
  }
  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  return { geo, restX, restY, restZ, vArr, count };
}

// ============================================================================
// SCULPTED 3D HORROR ANATOMY & BURIAL GARMENT GEOMETRY SUITE
// ============================================================================
function buildSculptedCraniumGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.145, 22, 16);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Base gaunt cranial proportions (narrow sides, elongated cranium dome, forward face)
    x *= 0.86;
    y *= 1.08;
    z *= 1.05;

    // Shift center so y = 0 sits near maxilla/teeth base, crown at ~+0.27
    y += 0.135;

    // Narrow lower mid-face & maxilla (skull muzzle)
    if (y < 0.11) {
      const t = clamp01((0.11 - y) / 0.14);
      x *= 1.0 - t * 0.44;
      if (z < 0) {
        // Carve occipital underside cleanly for neck attachment
        z *= 1.0 - t * 0.62;
        y += t * 0.032;
      } else {
        // Project upper dental maxilla forward slightly
        z += t * 0.018;
      }
    }

    // Pinch hollow temples
    const templeDist = Math.hypot((Math.abs(x) - 0.105) / 0.04, (y - 0.16) / 0.055, (z - 0.02) / 0.06);
    if (templeDist < 1.0) {
      const k = (1 - templeDist) * (1 - templeDist);
      x *= 1.0 - k * 0.18;
    }

    // Prominent heavy supraorbital brow ridge over orbits
    if (z > 0.035) {
      const brow = Math.exp(-Math.pow((y - 0.178) / 0.026, 2) - Math.pow(x / 0.11, 2));
      z += brow * 0.028;

      // Deep concave hollow orbital eye sockets
      const lEye = Math.exp(
        -Math.pow((x + 0.048) / 0.028, 2) - Math.pow((y - 0.135) / 0.026, 2)
      );
      const rEye = Math.exp(
        -Math.pow((x - 0.048) / 0.028, 2) - Math.pow((y - 0.135) / 0.026, 2)
      );
      z -= (lEye + rEye) * 0.052;

      // Hollow inverted-teardrop nasal aperture
      const nose = Math.exp(
        -Math.pow(x / 0.017, 2) - Math.pow((y - 0.088) / 0.026, 2)
      );
      z -= nose * 0.038;

      // Sharp jutting zygomatic cheekbones flanking lower eye sockets
      const lCheek = Math.exp(
        -Math.pow((x + 0.072) / 0.028, 2) - Math.pow((y - 0.095) / 0.024, 2)
      );
      const rCheek = Math.exp(
        -Math.pow((x - 0.072) / 0.028, 2) - Math.pow((y - 0.095) / 0.024, 2)
      );
      const cheek = lCheek + rCheek;
      x += Math.sign(x || 1) * cheek * 0.022;
      z += cheek * 0.024;

      // Sunken hollow sub-zygomatic cheeks
      const lSunk = Math.exp(
        -Math.pow((x + 0.058) / 0.025, 2) - Math.pow((y - 0.052) / 0.024, 2)
      );
      const rSunk = Math.exp(
        -Math.pow((x - 0.058) / 0.025, 2) - Math.pow((y - 0.052) / 0.024, 2)
      );
      z -= (lSunk + rSunk) * 0.022;

      // Grimacing upper skeletal teeth fluting along bottom dental rim
      if (y > 0.015 && y < 0.058 && Math.abs(x) < 0.052) {
        const teethMask = Math.exp(-Math.pow((y - 0.035) / 0.016, 2));
        z += Math.cos(x * 195) * 0.0055 * teethMask;
      }
    }

    // Slight cranial sweep backward at the parietal crown
    if (y > 0.18) {
      z -= (y - 0.18) * 0.22;
    }

    pos.setXYZ(i, x, y, z);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function buildSculptedJawGeometry(): THREE.BufferGeometry {
  // U-shaped hinged lower mandible pivoting cleanly around local (0, 0, 0)
  const parts: THREE.BufferGeometry[] = [];

  const jawCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.068, 0.0, 0.0),
    new THREE.Vector3(-0.064, -0.058, 0.036),
    new THREE.Vector3(-0.042, -0.088, 0.105),
    new THREE.Vector3(0.0, -0.098, 0.132),
    new THREE.Vector3(0.042, -0.088, 0.105),
    new THREE.Vector3(0.064, -0.058, 0.036),
    new THREE.Vector3(0.068, 0.0, 0.0),
  ]);
  const arch = new THREE.TubeGeometry(jawCurve, 18, 0.017, 6, false);
  parts.push(arch);

  // Pointed gaunt chin keel
  const chin = new THREE.ConeGeometry(0.026, 0.048, 5);
  chin.rotateX(Math.PI * 0.85);
  chin.translate(0, -0.106, 0.128);
  parts.push(chin);

  // 5 jagged lower skeletal teeth along the anterior mandible rim
  for (let i = -2; i <= 2; i++) {
    const tooth = new THREE.ConeGeometry(0.0065, 0.024, 4);
    const tx = i * 0.0145;
    const tz = 0.125 - Math.abs(i) * 0.007;
    tooth.translate(tx, -0.072, tz);
    parts.push(tooth);
  }

  const merged = mergeNormalizedGeometries(parts);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  return merged;
}

function buildAnatomicalRibcageSpineGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1. Hunched S-curved dorsal spine (pelvis y=1.02 up to cervical neck y=1.96)
  const spineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.0, -0.04),
    new THREE.Vector3(0, 1.24, -0.08),
    new THREE.Vector3(0, 1.52, -0.13),
    new THREE.Vector3(0, 1.78, -0.09),
    new THREE.Vector3(0, 1.98, 0.04),
  ]);
  parts.push(new THREE.TubeGeometry(spineCurve, 14, 0.028, 6, false));

  // 9 sharp protruding dorsal spinous vertebrae spikes along hunched back
  for (let i = 0; i < 9; i++) {
    const t = 0.1 + (i / 8) * 0.84;
    const pt = spineCurve.getPoint(t);
    const vert = new THREE.ConeGeometry(0.025, 0.088, 5);
    vert.rotateX(-Math.PI * 0.58 - t * 0.25);
    vert.translate(pt.x, pt.y + 0.01, pt.z - 0.045);
    parts.push(vert);
  }

  // 2. Sculpted notched central sternum (manubrium + gladiolus + pointed xiphoid)
  const sternumCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.82, 0.145),
    new THREE.Vector3(0, 1.66, 0.178),
    new THREE.Vector3(0, 1.48, 0.162),
    new THREE.Vector3(0, 1.35, 0.132),
  ]);
  parts.push(new THREE.TubeGeometry(sternumCurve, 8, 0.024, 5, false));

  const manubrium = new THREE.OctahedronGeometry(0.044, 0);
  manubrium.scale(1.25, 0.95, 0.45);
  manubrium.translate(0, 1.81, 0.145);
  parts.push(manubrium);

  // 3. S-curved anatomical collarbones (clavicles) sweeping to shoulder joints
  for (const side of [-1, 1]) {
    const clavCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.03, 1.83, 0.145),
      new THREE.Vector3(side * 0.14, 1.87, 0.155),
      new THREE.Vector3(side * 0.26, 1.86, 0.095),
      new THREE.Vector3(side * 0.35, 1.84, 0.035),
    ]);
    parts.push(new THREE.TubeGeometry(clavCurve, 10, 0.017, 5, false));

    // Scapular shoulder socket ridge
    const acromion = new THREE.OctahedronGeometry(0.038, 0);
    acromion.scale(1.1, 0.72, 1.25);
    acromion.translate(side * 0.34, 1.83, 0.02);
    parts.push(acromion);
  }

  // 4. 6 pairs of true curved 3D anatomical ribs (Torus-like thoracic hoops with authentic costal arch!)
  const ribDefs = [
    { yBack: 1.81, yFront: 1.75, rx: 0.185, rz: 0.145, tube: 0.016, full: true },
    { yBack: 1.72, yFront: 1.65, rx: 0.222, rz: 0.168, tube: 0.017, full: true },
    { yBack: 1.62, yFront: 1.54, rx: 0.236, rz: 0.175, tube: 0.017, full: true },
    { yBack: 1.52, yFront: 1.43, rx: 0.228, rz: 0.168, tube: 0.016, full: true },
    { yBack: 1.42, yFront: 1.33, rx: 0.205, rz: 0.145, tube: 0.015, full: false },
    { yBack: 1.32, yFront: 1.24, rx: 0.172, rz: 0.118, tube: 0.013, full: false },
  ];

  for (let r = 0; r < ribDefs.length; r++) {
    const d = ribDefs[r];
    for (const side of [-1, 1]) {
      const pts = d.full
        ? [
            new THREE.Vector3(side * 0.025, d.yBack, -0.11),
            new THREE.Vector3(side * d.rx * 0.72, d.yBack - 0.012, -d.rz * 0.78),
            new THREE.Vector3(side * d.rx, (d.yBack + d.yFront) * 0.5 - 0.018, 0.015),
            new THREE.Vector3(side * d.rx * 0.72, d.yFront - 0.026, d.rz * 0.85),
            new THREE.Vector3(side * 0.026, d.yFront, d.rz),
          ]
        : [
            // Lower false/floating ribs curve into the eerie inverted-V costal arch!
            new THREE.Vector3(side * 0.025, d.yBack, -0.095),
            new THREE.Vector3(side * d.rx * 0.76, d.yBack - 0.014, -d.rz * 0.7),
            new THREE.Vector3(side * d.rx, (d.yBack + d.yFront) * 0.5 - 0.018, 0.01),
            new THREE.Vector3(side * d.rx * 0.62, d.yFront - 0.02, d.rz * 0.78),
          ];
      parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 11, d.tube, 5, false));
    }
  }

  // 5. Sculpted hollow iliac pelvic bone wings + sacrum
  for (const side of [-1, 1]) {
    const pelvisCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.02, 1.05, -0.06),
      new THREE.Vector3(side * 0.14, 1.12, -0.04),
      new THREE.Vector3(side * 0.195, 1.08, 0.045),
      new THREE.Vector3(side * 0.135, 0.96, 0.095),
      new THREE.Vector3(side * 0.035, 0.94, 0.075),
    ]);
    parts.push(new THREE.TubeGeometry(pelvisCurve, 10, 0.024, 5, false));
  }

  const merged = mergeNormalizedGeometries(parts);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  return merged;
}

function buildSkeletalArmGeometries() {
  // Upper arm (humerus): gaunt bone shaft + humeral head + flared elbow epicondyles
  const hParts: THREE.BufferGeometry[] = [];
  const hCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.0, 0.0),
    new THREE.Vector3(0.012, -0.15, -0.012),
    new THREE.Vector3(0.0, -0.32, 0.0),
    new THREE.Vector3(0.0, -0.44, 0.015),
  ]);
  hParts.push(new THREE.TubeGeometry(hCurve, 8, 0.023, 6, false));

  const humHead = new THREE.IcosahedronGeometry(0.042, 0);
  humHead.translate(0, 0.0, 0);
  hParts.push(humHead);

  const elbowJoint = new THREE.IcosahedronGeometry(0.038, 0);
  elbowJoint.scale(1.25, 0.9, 1.1);
  elbowJoint.translate(0, -0.44, 0.012);
  hParts.push(elbowJoint);

  const humerusGeo = mergeNormalizedGeometries(hParts);
  for (let i = 0; i < hParts.length; i++) hParts[i].dispose();

  // Forearm: EXPOSED TWIN BONES (radius & ulna bowed slightly apart) + bony olecranon elbow spur!
  const fParts: THREE.BufferGeometry[] = [];
  const radiusCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.014, 0.0, 0.0),
    new THREE.Vector3(-0.026, -0.14, 0.018),
    new THREE.Vector3(-0.022, -0.31, 0.032),
    new THREE.Vector3(-0.016, -0.45, 0.044),
  ]);
  const ulnaCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.014, 0.02, -0.024),
    new THREE.Vector3(0.026, -0.14, -0.004),
    new THREE.Vector3(0.02, -0.31, 0.018),
    new THREE.Vector3(0.014, -0.45, 0.038),
  ]);
  fParts.push(new THREE.TubeGeometry(radiusCurve, 8, 0.0145, 5, false));
  fParts.push(new THREE.TubeGeometry(ulnaCurve, 8, 0.0135, 5, false));

  // Protruding sharp bony elbow spur (olecranon)
  const spur = new THREE.ConeGeometry(0.024, 0.075, 5);
  spur.rotateX(-Math.PI * 0.65);
  spur.translate(0, 0.02, -0.035);
  fParts.push(spur);

  // Gnarled carpal wrist knuckle cluster
  const wrist = new THREE.OctahedronGeometry(0.032, 0);
  wrist.scale(1.3, 0.72, 0.92);
  wrist.translate(0, -0.455, 0.042);
  fParts.push(wrist);

  const forearmBonesGeo = mergeNormalizedGeometries(fParts);
  for (let i = 0; i < fParts.length; i++) fParts[i].dispose();

  // Skeletal palm with 5 radiating metacarpal bone ridges
  const pParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < CLAW_FINGER_CONFIGS.length; i++) {
    const f = CLAW_FINGER_CONFIGS[i];
    const mc = new THREE.CatmullRomCurve3([
      new THREE.Vector3(f.x * 0.25, 0.0, 0.0),
      new THREE.Vector3(f.x * 0.95, f.y, f.z * 0.85),
    ]);
    pParts.push(new THREE.TubeGeometry(mc, 4, 0.011, 5, false));
  }
  const palmCore = new THREE.IcosahedronGeometry(0.036, 0);
  palmCore.scale(1.35, 1.0, 0.55);
  palmCore.translate(0, -0.03, 0.012);
  pParts.push(palmCore);

  const handPalmGeo = mergeNormalizedGeometries(pParts);
  for (let i = 0; i < pParts.length; i++) pParts[i].dispose();

  // Articulated 2-segment curved razor-thin skeletal talon (unit length = 1.0, scaled per finger!)
  const clawParts: THREE.BufferGeometry[] = [];
  const proxCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.0, 0.0),
    new THREE.Vector3(0, -0.36, 0.08),
    new THREE.Vector3(0, -0.68, 0.22),
    new THREE.Vector3(0, -1.0, 0.44),
  ]);
  const clawTube = new THREE.TubeGeometry(proxCurve, 8, 0.045, 5, false);
  // Taper tube smoothly to a razor claw needle point
  const cPos = clawTube.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cPos.count; i++) {
    const py = cPos.getY(i);
    const t = clamp01(-py);
    const center = proxCurve.getPoint(t);
    const taper = Math.max(0.06, 1.0 - t * 0.94);
    cPos.setXYZ(
      i,
      center.x + (cPos.getX(i) - center.x) * taper,
      center.y + (py - center.y) * taper,
      center.z + (cPos.getZ(i) - center.z) * taper
    );
  }
  cPos.needsUpdate = true;
  clawTube.computeVertexNormals();
  clawParts.push(clawTube);

  const knuckle = new THREE.OctahedronGeometry(0.056, 0);
  knuckle.translate(0, -0.36, 0.08);
  clawParts.push(knuckle);

  const curvedClawGeo = mergeNormalizedGeometries(clawParts);
  for (let i = 0; i < clawParts.length; i++) clawParts[i].dispose();

  return { humerusGeo, forearmBonesGeo, handPalmGeo, curvedClawGeo };
}

function buildBarrowGarmentGeometries() {
  // 1. OPEN-FRONT PARTED TATTERED BURIAL COAT (NEVER a closed bowling pin!)
  // Sweeps from +0.58 rad around back (PI) to 2*PI - 0.58 rad, exposing the entire 3D ribcage in front!
  const barrowCoatGeo = buildParametricGrid(
    28,
    18,
    (u, v, out) => {
      // Widens opening gracefully toward hem while keeping chest wide open even from 3/4 angles
      const gapHalf = 0.58 + Math.sin(v * Math.PI) * 0.16 + v * 0.2;
      const theta = gapHalf + u * (Math.PI * 2 - gapHalf * 2);

      // Radius profile: collar -> hunched shoulders -> gaunt waist -> flaring storm-blown lower coat
      let r: number;
      if (v < 0.18) {
        const k = v / 0.18;
        r = THREE.MathUtils.lerp(0.22, 0.37, Math.sin(k * Math.PI * 0.5));
      } else if (v < 0.46) {
        const k = (v - 0.18) / 0.28;
        r = THREE.MathUtils.lerp(0.37, 0.27, k);
      } else {
        const k = (v - 0.46) / 0.54;
        r = THREE.MathUtils.lerp(0.27, 0.54, k * k * 0.65 + k * 0.35);
      }

      // Organic vertical cloth drapery pleats + wind flutter
      const fold =
        Math.sin(theta * 6.0 + v * 2.0) * 0.044 * (0.35 + v * 0.65) +
        Math.cos(theta * 11.0 - v * 2.8) * 0.022 * v;

      // Curled torn lapels along the open front edges (u near 0 or 1)
      const edgeDist = Math.min(u, 1 - u);
      const lapelCurl = edgeDist < 0.09 ? (1 - edgeDist / 0.09) * 0.055 : 0;

      const radX = (r + fold + lapelCurl) * 1.12;
      const radZ = (r + fold + lapelCurl) * 0.88;

      // Jagged torn sawtooth lower hem notches
      const tatterDrop =
        v > 0.72
          ? ((v - 0.72) / 0.28) *
            (Math.sin(theta * 9.0) * 0.11 + Math.cos(theta * 15.0 + 1.1) * 0.07)
          : 0;

      const y = THREE.MathUtils.lerp(1.98, 0.26, v) - tatterDrop;
      // Predatory forward hunch along upper back
      const hunchZ = Math.sin(v * Math.PI) * -0.06 + (1 - v) * 0.04;

      out.set(Math.sin(theta) * radX, y, Math.cos(theta) * radZ + hunchZ);
    },
    2.5,
    2.2
  );

  // 2. LAYERED JAGGED SHOULDER MANTLE / COWL-CAPE framing collarbones & hunched shoulders
  const barrowMantleGeo = buildParametricGrid(
    26,
    10,
    (u, v, out) => {
      // Open V-notch right over sternum so collarbones & top ribs read sharply
      const gapHalf = 0.48 + v * 0.38;
      const theta = gapHalf + u * (Math.PI * 2 - gapHalf * 2);

      const r = THREE.MathUtils.lerp(0.21, 0.54, Math.pow(v, 0.78));
      const pleat = Math.sin(theta * 8.0 + v * 1.6) * 0.032 * v;

      // Longer draped cape down the back, shorter jagged shoulder points over flanks/front
      const backFactor = (1 - Math.cos(theta)) * 0.5;
      const jaggedPoints =
        v > 0.55
          ? ((v - 0.55) / 0.45) *
            (Math.abs(Math.sin(theta * 5.5)) * 0.17 + Math.sin(theta * 11.0) * 0.05)
          : 0;

      const dropLen = 0.36 + backFactor * 0.36 + jaggedPoints;
      const y = 2.08 - v * dropLen;
      const rx = (r + pleat) * 1.18;
      const rz = (r + pleat) * 0.88;

      out.set(Math.sin(theta) * rx, y, Math.cos(theta) * rz - backFactor * 0.06 + 0.02);
    },
    2.0,
    1.1
  );

  // 3. DEEP SCULPTED GOTHIC OVERHANGING TATTERED HOOD (hollow front lancet arch, outward normals!)
  // Built in headRef local space: skull sits around (0, 0.08..0.34, +0.04), hood peak reaches +0.52!
  const barrowHoodGeo = buildParametricGrid(
    26,
    14,
    (u, v, out) => {
      // u in [0, 1] sweeps +155° -> 0° (gothic peak) -> -155° so (T_v x T_u) points strictly OUTWARD!
      // v in [0, 1] goes from front overhanging torn hood brim (v=0) back to slumped trailing hood tail (v=1)
      const archAng = (0.5 - u) * Math.PI * 1.72;
      const crownBias = Math.cos(archAng * 0.5); // 1 at top peak, ~0 at bottom cheek drape

      // Cross-section radius narrows smoothly toward the slumped rear tail
      const shrink = 1.0 - v * 0.78;
      // Gothic pointed peak along top ridge (u near 0.5)
      const peakLift = Math.pow(Math.max(0, Math.cos(archAng)), 4.0) * (0.14 * (1 - v * 0.55));
      // Rolled thick overhanging front brim catching pale spectral Fresnel rim-light
      const brimFlare = v < 0.22 ? Math.sin((1 - v / 0.22) * Math.PI * 0.5) * 0.042 : 0;
      const clothFold = Math.sin(v * 14.0 + archAng * 2.0) * 0.016 * (1 - v * 0.5);

      const rx = (0.215 * shrink + brimFlare + clothFold) * (0.94 + (1 - crownBias) * 0.22);
      const ry = 0.225 * shrink + brimFlare * 0.7 + peakLift + clothFold;

      // Forward overhanging brow peak vs swept-back lower cheek edges
      const frontZ = 0.245 * Math.pow(Math.max(0, Math.cos(archAng * 0.65)), 1.35) + 0.04;
      const tailZ = -0.34;
      const z = THREE.MathUtils.lerp(frontZ, tailZ, Math.pow(v, 0.92));

      // Slumped rear tail drops downward behind the hunched neck
      const tailDrop = v * v * 0.14;
      // Jagged torn edges near lower cheek flaps (u near 0 or 1)
      const cheekTatter =
        Math.abs(u - 0.5) > 0.36
          ? Math.sin(v * 18.0 + u * 20.0) * 0.026 * (1 - v)
          : 0;

      const x = Math.sin(archAng) * rx;
      const y = 0.18 + Math.cos(archAng) * ry - tailDrop - cheekTatter;

      out.set(x, y, z);
    },
    1.8,
    1.6
  );

  // 4. Tattered upper-arm burial sleeve cap wrapping the humerus
  const barrowSleeveCapGeo = buildParametricGrid(
    14,
    8,
    (u, v, out) => {
      const theta = u * Math.PI * 2;
      const r = THREE.MathUtils.lerp(0.115, 0.068, v) + Math.sin(theta * 5 + v * 3) * 0.014 * v;
      const tatter = v > 0.65 ? ((v - 0.65) / 0.35) * Math.sin(theta * 6) * 0.06 : 0;
      out.set(Math.sin(theta) * r, 0.02 - v * 0.38 - tatter, Math.cos(theta) * r);
    },
    1.0,
    1.0
  );

  return { barrowCoatGeo, barrowMantleGeo, barrowHoodGeo, barrowSleeveCapGeo };
}

function buildRevenantOuterGeometries() {
  // 1. SCULPTED EMACIATED HUMANOID GHOST-FLESH TORSO & DROWNED WINDING-SHEET
  // Broad gaunt shoulders + sculpted rib-ridged chest + hollow waist + flowing drowned shroud skirt!
  const revenantTorsoGeo = buildParametricGrid(
    26,
    22,
    (u, v, out) => {
      const theta = u * Math.PI * 2;
      const y = THREE.MathUtils.lerp(1.9, 0.16, v);

      let rx: number;
      let rz: number;
      let zShift = 0;

      if (v < 0.08) {
        // Craning gaunt hunched neck
        const k = v / 0.08;
        rx = THREE.MathUtils.lerp(0.082, 0.22, k);
        rz = THREE.MathUtils.lerp(0.088, 0.15, k);
        zShift = THREE.MathUtils.lerp(0.085, 0.04, k);
      } else if (v < 0.22) {
        // Broad emaciated hunched shoulders & sunken pectoral chest
        const k = (v - 0.08) / 0.14;
        rx = THREE.MathUtils.lerp(0.22, 0.305, Math.sin(k * Math.PI * 0.65));
        rz = THREE.MathUtils.lerp(0.15, 0.195, k);
        zShift = THREE.MathUtils.lerp(0.04, 0.015, k);
      } else if (v < 0.44) {
        // Tapered rib-ridged gaunt torso down to sunken hollow abdomen
        const k = (v - 0.22) / 0.22;
        const ribRipple = Math.sin(k * Math.PI * 10) * 0.012 * Math.max(0, Math.cos(theta));
        rx = THREE.MathUtils.lerp(0.295, 0.165, k) + ribRipple;
        rz = THREE.MathUtils.lerp(0.195, 0.128, k) + ribRipple;
        zShift = THREE.MathUtils.lerp(0.015, -0.025, k);
      } else if (v < 0.56) {
        // Iliac hip flare
        const k = (v - 0.44) / 0.12;
        rx = THREE.MathUtils.lerp(0.165, 0.205, Math.sin(k * Math.PI * 0.5));
        rz = THREE.MathUtils.lerp(0.128, 0.152, k);
        zShift = -0.025;
      } else {
        // Flowing ragged drowned burial winding-sheet tapering & flaring into sea-mist
        const k = (v - 0.56) / 0.44;
        const shroudFold =
          Math.sin(theta * 7 + k * 2.8) * 0.045 * k +
          Math.cos(theta * 11 - k * 2.0) * 0.025 * k;
        rx = THREE.MathUtils.lerp(0.205, 0.36, k) + shroudFold;
        rz = THREE.MathUtils.lerp(0.152, 0.31, k) + shroudFold;
        zShift = -0.025 - k * 0.06;
      }

      // Subtle spinal dorsal ridge along the back (theta near PI)
      const backRidge =
        v > 0.08 && v < 0.52 ? Math.pow(Math.max(0, -Math.cos(theta)), 6.0) * 0.032 : 0;

      // Shredded upward-wavy drowned hem notches
      const hemTatter =
        v > 0.78 ? ((v - 0.78) / 0.22) * Math.sin(theta * 8.0 + 0.6) * 0.12 : 0;

      out.set(Math.sin(theta) * rx, y - hemTatter, Math.cos(theta) * (rz + backRidge) + zShift);
    },
    2.0,
    2.2
  );

  // 2. Sculpted gaunt ghost-flesh deltoid/upper-arm sheath wrapping the glowing inner humerus
  const revenantArmSheathGeo = buildParametricGrid(
    14,
    10,
    (u, v, out) => {
      const theta = u * Math.PI * 2;
      const deltoid = Math.exp(-Math.pow((v - 0.14) / 0.16, 2)) * 0.042;
      const r = THREE.MathUtils.lerp(0.068, 0.046, v) + deltoid;
      out.set(Math.sin(theta) * r * 1.05, 0.03 - v * 0.46, Math.cos(theta) * r);
    },
    1.0,
    1.0
  );

  // 3. Sculpted gaunt ghost-flesh forearm sheath enveloping the glowing twin forearm bones
  const revenantForearmSheathGeo = buildParametricGrid(
    12,
    10,
    (u, v, out) => {
      const theta = u * Math.PI * 2;
      const r = THREE.MathUtils.lerp(0.056, 0.038, v) + Math.sin(theta * 4 + v * 4) * 0.006;
      out.set(Math.sin(theta) * r, 0.02 - v * 0.46, Math.cos(theta) * r + v * 0.036);
    },
    1.0,
    1.0
  );

  // 4. Sculpted wispy phantom skull-veil + trailing underwater spirit wisps streaming off temples
  const vParts: THREE.BufferGeometry[] = [];
  const skullAura = buildSculptedCraniumGeometry();
  skullAura.scale(1.11, 1.09, 1.12);
  vParts.push(skullAura);

  for (let i = 0; i < 4; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const row = i < 2 ? 0 : 1;
    const trailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * (0.07 + row * 0.04), 0.24 - row * 0.07, 0.02),
      new THREE.Vector3(side * (0.14 + row * 0.05), 0.26 - row * 0.05, -0.14),
      new THREE.Vector3(side * (0.11 + row * 0.08), 0.34 - row * 0.03, -0.34),
      new THREE.Vector3(side * (0.05 + row * 0.06), 0.44 - row * 0.04, -0.52),
    ]);
    const tube = new THREE.TubeGeometry(trailCurve, 10, 0.028 - row * 0.006, 5, false);
    const tp = tube.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < tp.count; k++) {
      const t = clamp01((-tp.getZ(k) + 0.02) / 0.56);
      const c = trailCurve.getPoint(t);
      const taper = Math.max(0.05, 1.0 - t * 0.92);
      tp.setXYZ(
        k,
        c.x + (tp.getX(k) - c.x) * taper,
        c.y + (tp.getY(k) - c.y) * taper,
        c.z + (tp.getZ(k) - c.z) * taper
      );
    }
    tp.needsUpdate = true;
    tube.computeVertexNormals();
    vParts.push(tube);
  }

  const revenantSkullVeilGeo = mergeNormalizedGeometries(vParts);
  for (let i = 0; i < vParts.length; i++) vParts[i].dispose();

  return {
    revenantTorsoGeo,
    revenantArmSheathGeo,
    revenantForearmSheathGeo,
    revenantSkullVeilGeo,
  };
}

function buildHorrorVfxGeometries() {
  // 1. Trailing spectral eye-flame light wisp ribbon curving backward out of each socket
  const eyeWispGeo = buildParametricGrid(
    2,
    10,
    (u, v, out) => {
      const halfW = (0.022 * (1 - v * 0.85) + Math.sin(v * Math.PI) * 0.014) * (u - 0.5) * 2;
      const z = -v * 0.46;
      const y = Math.sin(v * Math.PI * 0.85) * 0.1 + v * 0.14;
      const x = halfW + Math.sin(v * 5.2) * 0.025 * v;
      out.set(x, y, z);
    },
    1,
    1
  );

  // 2. Swirling open grave-mist vortex funnel hugging the ground & curling upward
  const mistVortexGeo = buildParametricGrid(
    24,
    8,
    (u, v, out) => {
      const theta = u * Math.PI * 2;
      const r = THREE.MathUtils.lerp(0.95, 0.36, v) + Math.sin(theta * 4 + v * 3) * 0.08 * (1 - v);
      const y = 0.04 + v * 0.82;
      out.set(Math.sin(theta) * r, y, Math.cos(theta) * r);
    },
    2.0,
    1.0
  );

  // 3. 3 jagged branching runic lightning arcs crackling between claws during telegraph windup
  const buildLightningArc = (seed: number, archY: number, spanX: number): THREE.BufferGeometry => {
    const rand = createPrng(seed);
    const pts: THREE.Vector3[] = [];
    const segs = 10;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = THREE.MathUtils.lerp(-spanX, spanX, t);
      const mid = Math.sin(t * Math.PI);
      const y = archY * mid + (rand() - 0.5) * 0.18 * mid;
      const z = (rand() - 0.5) * 0.16 * mid;
      pts.push(new THREE.Vector3(x, y, z));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.011, 4, false);
  };
  const lightningArcGeos = [
    buildLightningArc(4111, 0.16, 0.48),
    buildLightningArc(7219, -0.14, 0.44),
    buildLightningArc(9317, 0.06, 0.52),
  ];

  // 4. Triple parallel curved razor-claw rake slash arc for visceral strike impact
  const slashParts: THREE.BufferGeometry[] = [];
  for (let i = -1; i <= 1; i++) {
    const r = 0.94 + i * 0.14;
    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= 10; s++) {
      const a = THREE.MathUtils.lerp(-1.15, 1.15, s / 10);
      pts.push(new THREE.Vector3(Math.sin(a) * r, i * 0.06, Math.cos(a) * r - 0.42));
    }
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.026 - Math.abs(i) * 0.005, 4, false);
    slashParts.push(g);
  }
  const clawSlashArcGeo = mergeNormalizedGeometries(slashParts);
  for (let i = 0; i < slashParts.length; i++) slashParts[i].dispose();

  // 5. Jagged bone splinter shard for drifting base shards & death shatter dissolution
  const boneSplinterGeo = new THREE.OctahedronGeometry(0.065, 0);
  boneSplinterGeo.scale(0.38, 1.65, 0.48);
  boneSplinterGeo.computeVertexNormals();

  // 6. Blazing Crimson Unblockable Rupture Spikes Halo (12 razor radial shards for Dodge-Only Voile attacks!)
  const spikeParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    const isLong = i % 2 === 0;
    const spikeLen = isLong ? 0.54 : 0.34;
    const spikeRad = isLong ? 0.056 : 0.038;
    const cone = new THREE.ConeGeometry(spikeRad, spikeLen, 4);
    // Point radially outward in XY plane from halo radius 0.62
    cone.translate(0, 0.6 + spikeLen * 0.5, 0);
    cone.rotateZ(ang);
    spikeParts.push(cone);
  }
  const crimsonSpikesGeo = mergeNormalizedGeometries(spikeParts);
  for (let i = 0; i < spikeParts.length; i++) spikeParts[i].dispose();

  return {
    eyeWispGeo,
    mistVortexGeo,
    lightningArcGeos,
    clawSlashArcGeo,
    boneSplinterGeo,
    crimsonSpikesGeo,
  };
}

// ============================================================================
// CREATURE 3: LE SONNEUR ENGLOUTI D'YS — COLOSSAL 3.3m BOSS GEOMETRY SUITE
// ============================================================================
function buildBossGeometries() {
  // Helper: interlocking 3D TorusGeometry forged iron anchor chain along any 3D curve
  const addChainStrand = (
    parts: THREE.BufferGeometry[],
    curve: THREE.CatmullRomCurve3,
    linkCount: number,
    linkRadius: number,
    tubeRadius: number
  ) => {
    const up = new THREE.Vector3(0, 1, 0);
    const tangent = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const altQuat = new THREE.Quaternion();
    const mat4 = new THREE.Matrix4();
    const scaleVec = new THREE.Vector3(1.0, 1.38, 1.0);

    for (let i = 0; i < linkCount; i++) {
      const t = (i + 0.5) / linkCount;
      const pt = curve.getPoint(t);
      curve.getTangent(t, tangent).normalize();
      quat.setFromUnitVectors(up, tangent);
      if (i % 2 === 1) {
        altQuat.setFromAxisAngle(tangent, Math.PI * 0.5);
        quat.premultiply(altQuat);
      }
      const link = new THREE.TorusGeometry(linkRadius, tubeRadius, 5, 10);
      mat4.compose(pt, quat, scaleVec);
      link.applyMatrix4(mat4);
      parts.push(link);
    }
  };

  // 1. COLOSSAL 3.3m OPEN-FRONT HUNCHED BARNACLE-CRUSTED MONASTIC ROBE (y = 0.22..2.66m)
  const bossRobeGeo = buildParametricGrid(
    30,
    20,
    (u, v, out) => {
      // Open V-chest gap exposing the massive chained 3D ribcage & glowing abyssal furnace core!
      const gapHalf = 0.44 + Math.sin(v * Math.PI) * 0.14 + v * 0.18;
      const theta = gapHalf + u * (Math.PI * 2 - gapHalf * 2);

      let r: number;
      if (v < 0.18) {
        const k = v / 0.18;
        r = THREE.MathUtils.lerp(0.32, 0.56, Math.sin(k * Math.PI * 0.5));
      } else if (v < 0.48) {
        const k = (v - 0.18) / 0.3;
        r = THREE.MathUtils.lerp(0.56, 0.42, k);
      } else {
        const k = (v - 0.48) / 0.52;
        r = THREE.MathUtils.lerp(0.42, 0.84, k * k * 0.65 + k * 0.35);
      }

      const fold =
        Math.sin(theta * 7.0 + v * 1.9) * 0.062 * (0.35 + v * 0.65) +
        Math.cos(theta * 12.0 - v * 2.6) * 0.03 * v;
      const edgeDist = Math.min(u, 1 - u);
      const lapelCurl = edgeDist < 0.09 ? (1 - edgeDist / 0.09) * 0.075 : 0;

      const radX = (r + fold + lapelCurl) * 1.14;
      const radZ = (r + fold + lapelCurl) * 0.92;
      const tatterDrop =
        v > 0.72
          ? ((v - 0.72) / 0.28) *
            (Math.sin(theta * 9.0 + 0.5) * 0.15 + Math.cos(theta * 15.0) * 0.09)
          : 0;

      const y = THREE.MathUtils.lerp(2.66, 0.24, v) - tatterDrop;
      const hunchZ = Math.sin(v * Math.PI) * -0.1 + (1 - v) * 0.08;
      out.set(Math.sin(theta) * radX, y, Math.cos(theta) * radZ + hunchZ);
    },
    3.0,
    2.6
  );

  // 2. MASSIVE LAYERED MONASTIC SHOULDER MANTLE / SCAPULAR CAPE (y = 2.02..2.76m)
  const bossMantleGeo = buildParametricGrid(
    28,
    11,
    (u, v, out) => {
      const gapHalf = 0.46 + v * 0.36;
      const theta = gapHalf + u * (Math.PI * 2 - gapHalf * 2);
      const r = THREE.MathUtils.lerp(0.32, 0.76, Math.pow(v, 0.78));
      const pleat = Math.sin(theta * 8.0 + v * 1.6) * 0.044 * v;
      const backFactor = (1 - Math.cos(theta)) * 0.5;
      const jaggedPoints =
        v > 0.55
          ? ((v - 0.55) / 0.45) *
            (Math.abs(Math.sin(theta * 5.5)) * 0.24 + Math.sin(theta * 11.0) * 0.07)
          : 0;
      const dropLen = 0.48 + backFactor * 0.48 + jaggedPoints;
      const y = 2.78 - v * dropLen;
      out.set(
        Math.sin(theta) * (r + pleat) * 1.16,
        y,
        Math.cos(theta) * (r + pleat) * 0.9 - backFactor * 0.1 + 0.05
      );
    },
    2.4,
    1.3
  );

  // 3. BOLTED RUSTED IRON BELL-RINGER SHOULDER YOKE & SHACKLE COLLAR
  const yokeParts: THREE.BufferGeometry[] = [];
  const yokeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.56, 2.52, 0.12),
    new THREE.Vector3(-0.36, 2.72, 0.18),
    new THREE.Vector3(0.0, 2.74, -0.18),
    new THREE.Vector3(0.36, 2.72, 0.18),
    new THREE.Vector3(0.56, 2.52, 0.12),
  ]);
  yokeParts.push(new THREE.TubeGeometry(yokeCurve, 22, 0.055, 6, false));
  // Heavy iron shoulder shackle rings & bolts
  for (const side of [-1, 1]) {
    const shackle = new THREE.TorusGeometry(0.09, 0.022, 6, 12);
    shackle.rotateY(Math.PI * 0.35 * side);
    shackle.translate(side * 0.56, 2.48, 0.14);
    yokeParts.push(shackle);

    for (let k = 0; k < 3; k++) {
      const bolt = new THREE.OctahedronGeometry(0.036, 0);
      bolt.translate(side * (0.24 + k * 0.14), 2.73 - k * 0.06, 0.19 - k * 0.02);
      yokeParts.push(bolt);
    }
  }
  const bossIronYokeGeo = mergeNormalizedGeometries(yokeParts);
  for (let i = 0; i < yokeParts.length; i++) yokeParts[i].dispose();

  // 4. HEAVY RUSTED HANGING IRON ANCHOR CHAINS (TorusGeometry interlocking chain loops!)
  const chainParts: THREE.BufferGeometry[] = [];
  // X-crossed anchor chains cinched diagonally across massive exposed ribcage
  addChainStrand(
    chainParts,
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.46, 2.54, 0.18),
      new THREE.Vector3(-0.18, 2.28, 0.34),
      new THREE.Vector3(0.14, 1.96, 0.35),
      new THREE.Vector3(0.4, 1.66, 0.18),
    ]),
    16,
    0.044,
    0.015
  );
  addChainStrand(
    chainParts,
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.46, 2.54, 0.18),
      new THREE.Vector3(0.18, 2.28, 0.34),
      new THREE.Vector3(-0.14, 1.96, 0.35),
      new THREE.Vector3(-0.4, 1.66, 0.18),
    ]),
    16,
    0.044,
    0.015
  );
  // Heavy hanging waist anchor chain catenary loop + weighted shackle drop
  addChainStrand(
    chainParts,
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.42, 1.64, 0.2),
      new THREE.Vector3(-0.18, 1.38, 0.38),
      new THREE.Vector3(0.16, 1.36, 0.38),
      new THREE.Vector3(0.42, 1.64, 0.2),
    ]),
    14,
    0.046,
    0.016
  );
  addChainStrand(
    chainParts,
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.46, 2.48, 0.12),
      new THREE.Vector3(0.58, 2.02, 0.08),
      new THREE.Vector3(0.52, 1.54, 0.14),
    ]),
    12,
    0.042,
    0.014
  );
  const bossChainsGeo = mergeNormalizedGeometries(chainParts);
  for (let i = 0; i < chainParts.length; i++) chainParts[i].dispose();

  // 5. DEEP RAGGED IRON-RIMMED MONASTIC HOOD (outward normals! Peaks at +0.66m -> 3.32m total!)
  const bossHoodGeo = buildParametricGrid(
    28,
    15,
    (u, v, out) => {
      // Sweeps +158° -> 0° -> -158° so outward normals point strictly OUTWARD!
      const archAng = (0.5 - u) * Math.PI * 1.76;
      const crownBias = Math.cos(archAng * 0.5);
      const shrink = 1.0 - v * 0.72;
      const peakLift = Math.pow(Math.max(0, Math.cos(archAng)), 3.2) * (0.18 * (1 - v * 0.5));
      const brimFlare = v < 0.24 ? Math.sin((1 - v / 0.24) * Math.PI * 0.5) * 0.065 : 0;
      const clothFold = Math.sin(v * 13.0 + archAng * 2.0) * 0.022 * (1 - v * 0.45);

      const rx = (0.31 * shrink + brimFlare + clothFold) * (0.96 + (1 - crownBias) * 0.22);
      const ry = 0.31 * shrink + brimFlare * 0.72 + peakLift + clothFold;

      const frontZ = 0.33 * Math.pow(Math.max(0, Math.cos(archAng * 0.65)), 1.3) + 0.06;
      const tailZ = -0.46;
      const z = THREE.MathUtils.lerp(frontZ, tailZ, Math.pow(v, 0.9));
      const tailDrop = v * v * 0.2;
      const cheekTatter =
        Math.abs(u - 0.5) > 0.36 ? Math.sin(v * 16.0 + u * 20.0) * 0.036 * (1 - v) : 0;

      out.set(
        Math.sin(archAng) * rx,
        0.24 + Math.cos(archAng) * ry - tailDrop - cheekTatter,
        z
      );
    },
    2.2,
    1.8
  );

  // Forged rusted iron arch rim riveted along the front gothic hood opening
  const rimPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 18; i++) {
    const u = i / 18;
    const archAng = (0.5 - u) * Math.PI * 1.66;
    const crownBias = Math.cos(archAng * 0.5);
    const peakLift = Math.pow(Math.max(0, Math.cos(archAng)), 3.2) * 0.18;
    const rx = (0.31 + 0.068) * (0.96 + (1 - crownBias) * 0.22);
    const ry = 0.31 + 0.05 + peakLift;
    const fz = 0.335 * Math.pow(Math.max(0, Math.cos(archAng * 0.65)), 1.3) + 0.065;
    rimPts.push(new THREE.Vector3(Math.sin(archAng) * rx, 0.24 + Math.cos(archAng) * ry, fz));
  }
  const rimParts: THREE.BufferGeometry[] = [
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts), 24, 0.028, 6, false),
  ];
  for (let i = 2; i < rimPts.length - 2; i += 2) {
    const stud = new THREE.OctahedronGeometry(0.028, 0);
    stud.translate(rimPts[i].x, rimPts[i].y, rimPts[i].z + 0.02);
    rimParts.push(stud);
  }
  const bossHoodIronRimGeo = mergeNormalizedGeometries(rimParts);
  for (let i = 0; i < rimParts.length; i++) rimParts[i].dispose();

  // 6. CAVERNOUS WROUGHT-IRON LANTERN-SKULL CAGE & BARRED HINGED JAW
  const cageParts: THREE.BufferGeometry[] = [];
  // Iron brow crown ring & cheek ring wrapping the colossal skull cranium
  const browRing = new THREE.TorusGeometry(0.175, 0.017, 5, 16);
  browRing.rotateX(Math.PI * 0.5);
  browRing.translate(0, 0.3, 0.05);
  cageParts.push(browRing);

  const midRing = new THREE.TorusGeometry(0.165, 0.014, 5, 16);
  midRing.rotateX(Math.PI * 0.5);
  midRing.translate(0, 0.14, 0.06);
  cageParts.push(midRing);

  // 5 vertical forged-iron lantern cage face-bars framing the blazing abyssal flame inside!
  const barAngles = [-0.88, -0.44, 0.0, 0.44, 0.88];
  for (let i = 0; i < barAngles.length; i++) {
    const a = barAngles[i];
    const barCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.sin(a) * 0.14, 0.38, 0.04 + Math.cos(a) * 0.14),
      new THREE.Vector3(Math.sin(a) * 0.18, 0.24, 0.06 + Math.cos(a) * 0.18),
      new THREE.Vector3(Math.sin(a) * 0.15, 0.1, 0.06 + Math.cos(a) * 0.16),
    ]);
    cageParts.push(new THREE.TubeGeometry(barCurve, 8, 0.013, 5, false));
  }
  const bossLanternCageGeo = mergeNormalizedGeometries(cageParts);
  for (let i = 0; i < cageParts.length; i++) cageParts[i].dispose();

  // Articulated iron-barred lower skeletal jaw pivoting from local (0, 0, 0)
  const jawCageParts: THREE.BufferGeometry[] = [];
  const baseJaw = buildSculptedJawGeometry();
  baseJaw.scale(1.28, 1.32, 1.28);
  jawCageParts.push(baseJaw);
  for (let i = -2; i <= 2; i++) {
    const bar = new THREE.CylinderGeometry(0.009, 0.009, 0.11, 5);
    bar.translate(i * 0.036, -0.072, 0.162 - Math.abs(i) * 0.015);
    jawCageParts.push(bar);
  }
  const bossCageJawGeo = mergeNormalizedGeometries(jawCageParts);
  for (let i = 0; i < jawCageParts.length; i++) jawCageParts[i].dispose();

  // 7. COLOSSAL 1.15m CRACKED VERDIGRIS-PATINA BRONZE ABBEY BELL (LatheGeometry + Celtic Frieze + Cannons!)
  // Continuous thick-walled profile: inner crown -> inner lip (dy<0 => inward normals) -> outer lip -> outer crown (dy>0 => outward normals!)
  const bellPts = [
    new THREE.Vector2(0.02, -0.15),
    new THREE.Vector2(0.14, -0.18),
    new THREE.Vector2(0.18, -0.44),
    new THREE.Vector2(0.24, -0.78),
    new THREE.Vector2(0.35, -1.08),
    new THREE.Vector2(0.38, -1.14),
    new THREE.Vector2(0.425, -1.15),
    new THREE.Vector2(0.445, -1.11),
    // Outer wall going UP (dy > 0 => verified outward normals!)
    new THREE.Vector2(0.405, -0.99),
    new THREE.Vector2(0.385, -0.94), // Lower sculpted Celtic frieze relief lip
    new THREE.Vector2(0.365, -0.89),
    new THREE.Vector2(0.31, -0.72),
    new THREE.Vector2(0.268, -0.48),
    new THREE.Vector2(0.268, -0.34), // Upper sculpted Celtic frieze relief band
    new THREE.Vector2(0.252, -0.26),
    new THREE.Vector2(0.228, -0.15),
    new THREE.Vector2(0.17, -0.06),
    new THREE.Vector2(0.08, -0.015),
    new THREE.Vector2(0.01, 0.0),
  ];
  const bellBody = new THREE.LatheGeometry(bellPts, 28);
  bellBody.computeVertexNormals();

  // 4 forged bronze crown cannon suspension ears on top of the bell
  const bellParts: THREE.BufferGeometry[] = [bellBody];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const ear = new THREE.TorusGeometry(0.085, 0.024, 6, 12, Math.PI * 1.15);
    ear.rotateY(a);
    ear.translate(Math.cos(a) * 0.055, 0.035, Math.sin(a) * 0.055);
    bellParts.push(ear);
  }
  const bossBellShellGeo = mergeNormalizedGeometries(bellParts);
  for (let i = 0; i < bellParts.length; i++) bellParts[i].dispose();

  // Exact bell outer radius sampler for hugging glowing fracture cracks onto the bell shell
  const sampleBellOuterR = (y: number): number => {
    const t = clamp01((-y - 0.14) / 1.0); // 0 near crown, 1 near flared sound-bow rim
    return 0.22 + t * t * 0.225;
  };
  const buildBellCrackLattice = (seeds: number[], baseAngles: number[], tubeR: number) => {
    const cParts: THREE.BufferGeometry[] = [];
    for (let s = 0; s < seeds.length; s++) {
      const rand = createPrng(seeds[s]);
      let ang = baseAngles[s];
      let y = -1.12;
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k < 7; k++) {
        const r = sampleBellOuterR(y) + 0.011;
        pts.push(new THREE.Vector3(Math.sin(ang) * r, y, Math.cos(ang) * r));
        ang += (rand() - 0.5) * 0.34;
        y += 0.11 + rand() * 0.06;
      }
      cParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, tubeR, 4, false));
      // Branching side fork mid-waist
      const mid = pts[3];
      const forkAng = Math.atan2(mid.x, mid.z) + (s % 2 === 0 ? 0.36 : -0.36);
      const forkY = mid.y + 0.14;
      const forkR = sampleBellOuterR(forkY) + 0.011;
      const forkCurve = new THREE.CatmullRomCurve3([
        mid.clone(),
        new THREE.Vector3(
          Math.sin((Math.atan2(mid.x, mid.z) + forkAng) * 0.5) * (sampleBellOuterR(mid.y + 0.07) + 0.011),
          mid.y + 0.07,
          Math.cos((Math.atan2(mid.x, mid.z) + forkAng) * 0.5) * (sampleBellOuterR(mid.y + 0.07) + 0.011)
        ),
        new THREE.Vector3(Math.sin(forkAng) * forkR, forkY, Math.cos(forkAng) * forkR),
      ]);
      cParts.push(new THREE.TubeGeometry(forkCurve, 6, tubeR * 0.72, 4, false));
    }
    const merged = mergeNormalizedGeometries(cParts);
    for (let i = 0; i < cParts.length; i++) cParts[i].dispose();
    return merged;
  };
  const bossBellCracksMainGeo = buildBellCrackLattice([3109, 5217, 7321], [0.25, 2.35, 4.45], 0.015);
  const bossBellCracksCyanGeo = buildBellCrackLattice([4211, 6319, 8423], [1.25, 3.4, 5.45], 0.011);

  // Heavy forged iron bell clapper hanging inside the hollow bell mouth
  const clapperParts: THREE.BufferGeometry[] = [];
  const rod = new THREE.CylinderGeometry(0.022, 0.028, 0.9, 6);
  rod.translate(0, -0.45, 0);
  clapperParts.push(rod);
  const ball = new THREE.IcosahedronGeometry(0.115, 1);
  ball.scale(1.0, 1.12, 1.0);
  ball.translate(0, -0.92, 0);
  clapperParts.push(ball);
  const flight = new THREE.ConeGeometry(0.036, 0.14, 5);
  flight.rotateX(Math.PI);
  flight.translate(0, -1.07, 0);
  clapperParts.push(flight);
  const bossBellClapperGeo = mergeNormalizedGeometries(clapperParts);
  for (let i = 0; i < clapperParts.length; i++) clapperParts[i].dispose();

  // Thick iron anchor chains binding the bell crown solidly to the boss's right wrist/arm
  const tetherParts: THREE.BufferGeometry[] = [];
  addChainStrand(
    tetherParts,
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.26, 0),
      new THREE.Vector3(0.02, 0.14, 0.01),
      new THREE.Vector3(0, 0.02, 0),
    ]),
    5,
    0.044,
    0.016
  );
  // Heavy iron wrist cuff coil binding chain onto arm
  const wristCuff = new THREE.TorusGeometry(0.088, 0.026, 6, 12);
  wristCuff.rotateX(Math.PI * 0.5);
  wristCuff.translate(0, 0.28, 0);
  tetherParts.push(wristCuff);
  const bossBellTetherGeo = mergeNormalizedGeometries(tetherParts);
  for (let i = 0; i < tetherParts.length; i++) tetherParts[i].dispose();

  // 8. GLOWING RIBCAGE FURNACE CORE CRACKS (smolders cyan in Phase 1 -> blazing molten crimson in Phase 2!)
  const coreParts: THREE.BufferGeometry[] = [];
  const coreSeeds = [1911, 2833, 3761, 4657];
  for (let i = 0; i < coreSeeds.length; i++) {
    const rand = createPrng(coreSeeds[i]);
    const side = i % 2 === 0 ? -1 : 1;
    const row = Math.floor(i / 2);
    const pts = [
      new THREE.Vector3(0, 2.32 - row * 0.22, 0.16),
      new THREE.Vector3(side * (0.1 + rand() * 0.05), 2.24 - row * 0.24, 0.22),
      new THREE.Vector3(side * (0.2 + rand() * 0.06), 2.08 - row * 0.24, 0.15),
    ];
    coreParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.02, 4, false));
  }
  const coreHeart = new THREE.IcosahedronGeometry(0.14, 0);
  coreHeart.scale(0.85, 1.45, 0.65);
  coreHeart.translate(0, 2.18, 0.08);
  coreParts.push(coreHeart);
  const bossRibCoreGeo = mergeNormalizedGeometries(coreParts);
  for (let i = 0; i < coreParts.length; i++) coreParts[i].dispose();

  // 9. EXPANDING BELL-TOLL ACOUSTIC SHOCKWAVE RING
  const bellShockwaveGeo = new THREE.TorusGeometry(0.65, 0.032, 6, 32);
  bellShockwaveGeo.rotateX(Math.PI * 0.5);

  // 10. BASE ORBITING BROKEN DRIFTWOOD PLANK & HEAVY CHAIN LINK DEBRIS
  const driftwoodGeo = new THREE.BoxGeometry(0.11, 0.44, 0.038, 1, 3, 1);
  const dPos = driftwoodGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < dPos.count; i++) {
    const py = dPos.getY(i);
    const pinch = 1.0 - Math.abs(py) * 1.45;
    dPos.setX(i, dPos.getX(i) * Math.max(0.2, pinch) + Math.sin(py * 9) * 0.015);
  }
  dPos.needsUpdate = true;
  driftwoodGeo.computeVertexNormals();

  const chainLinkGeo = new THREE.TorusGeometry(0.085, 0.024, 5, 10);
  chainLinkGeo.scale(0.76, 1.35, 1.0);
  chainLinkGeo.computeVertexNormals();

  return {
    bossRobeGeo,
    bossMantleGeo,
    bossIronYokeGeo,
    bossChainsGeo,
    bossHoodGeo,
    bossHoodIronRimGeo,
    bossLanternCageGeo,
    bossCageJawGeo,
    bossBellShellGeo,
    bossBellCracksMainGeo,
    bossBellCracksCyanGeo,
    bossBellClapperGeo,
    bossBellTetherGeo,
    bossRibCoreGeo,
    bellShockwaveGeo,
    driftwoodGeo,
    chainLinkGeo,
  };
}

function buildWraithGeometries() {
  const craniumGeo = buildSculptedCraniumGeometry();
  const jawGeo = buildSculptedJawGeometry();
  const ribcageSpineGeo = buildAnatomicalRibcageSpineGeometry();
  const arms = buildSkeletalArmGeometries();
  const barrow = buildBarrowGarmentGeometries();
  const revenant = buildRevenantOuterGeometries();
  const vfx = buildHorrorVfxGeometries();

  // Properly wound mirrored right-arm geometries (zero negative-scale FrontSide culling!)
  const humerusRightGeo = mirrorGeometryX(arms.humerusGeo);
  const forearmBonesRightGeo = mirrorGeometryX(arms.forearmBonesGeo);
  const handPalmRightGeo = mirrorGeometryX(arms.handPalmGeo);
  const barrowSleeveCapRightGeo = mirrorGeometryX(barrow.barrowSleeveCapGeo);
  const revenantArmSheathRightGeo = mirrorGeometryX(revenant.revenantArmSheathGeo);
  const revenantForearmSheathRightGeo = mirrorGeometryX(revenant.revenantForearmSheathGeo);

  return {
    craniumGeo,
    jawGeo,
    ribcageSpineGeo,
    ...arms,
    humerusRightGeo,
    forearmBonesRightGeo,
    handPalmRightGeo,
    ...barrow,
    barrowSleeveCapRightGeo,
    ...revenant,
    revenantArmSheathRightGeo,
    revenantForearmSheathRightGeo,
    ...vfx,
  };
}

// ============================================================================
// CUSTOM ANIMATED ECTOPLASMIC FRESNEL, EYE-FLAME & GRAVE-MIST SHADERS
// ============================================================================
function createEctoplasmicRevenantShader(ectoplasmTex: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uNoiseTex: { value: ectoplasmTex },
      uCoreColor: { value: new THREE.Color('#072026') },
      uMidColor: { value: new THREE.Color('#195962') },
      uRimColor: { value: new THREE.Color('#70fff0') },
      uOpacity: { value: 0.9 },
      uFlash: { value: 0 },
      uBreakMix: { value: 0 },
      uRage: { value: 0 },
      uCrimson: { value: 0 },
      uDissolve: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uRage;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      varying float vLocalY;

      void main() {
        vUv = uv;
        vLocalY = position.y;
        vec3 pos = position;
        // Subtle ghostly underwater shimmer along tattered lower shroud
        float lowerMask = clamp(1.0 - smoothstep(0.15, 1.15, pos.y), 0.0, 1.0);
        float sway = sin(pos.y * 5.2 - uTime * 3.1 + pos.x * 4.5) * 0.028 * (1.0 + uRage * 0.8);
        pos.x += sway * lowerMask;
        pos.z += cos(pos.y * 4.6 - uTime * 2.6 + pos.z * 4.0) * 0.024 * lowerMask;

        vec4 worldPos = modelMatrix * vec4(pos, 1.0);
        vWorldPos = worldPos.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uNoiseTex;
      uniform vec3 uCoreColor;
      uniform vec3 uMidColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;
      uniform float uFlash;
      uniform float uBreakMix;
      uniform float uRage;
      uniform float uCrimson;
      uniform float uDissolve;

      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      varying float vLocalY;

      void main() {
        vec3 N = normalize(vNormalW);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(vViewDir);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 1.75);
        float sharpRim = pow(1.0 - ndv, 3.2);

        // Dual-layer scrolling procedural ectoplasm smoke & vertical ghostly wisps
        vec2 uvA = vec2(vUv.x * 1.35 + sin(vWorldPos.y * 1.4 + uTime * 0.7) * 0.08, vWorldPos.y * 0.44 - uTime * 0.34);
        vec2 uvB = vec2(vUv.x * 2.1 - uTime * 0.14, vWorldPos.y * 0.82 - uTime * 0.56);
        vec3 nA = texture2D(uNoiseTex, uvA).rgb;
        vec3 nB = texture2D(uNoiseTex, uvB).rgb;

        float smoke = nA.r * 0.58 + nB.r * 0.42;
        float wisps = smoothstep(0.28, 0.88, nA.g * 0.5 + nB.g * 0.5);
        float dissolveMask = nA.b * 0.55 + nB.b * 0.45;

        // Shatter death erosion
        if (uDissolve > 0.01) {
          float cut = dissolveMask - uDissolve * 1.18;
          if (cut < 0.0) discard;
        }

        // Soft lacy tattered mist fade near the floating bottom shroud edge
        float hemFade = smoothstep(0.08, 0.58, vLocalY + smoke * 0.34);

        vec3 baseRim = mix(uRimColor, vec3(0.95, 0.8, 0.4), uBreakMix);
        baseRim = mix(baseRim, vec3(0.84, 1.0, 0.99), uRage * 0.45);
        baseRim = mix(baseRim, vec3(1.0, 0.2, 0.26), uCrimson);

        vec3 midTarget = mix(uMidColor, vec3(0.42, 0.08, 0.12), uCrimson * 0.82);
        vec3 col = mix(uCoreColor, midTarget, clamp(smoke * 0.85 + wisps * 0.35, 0.0, 1.0));
        col = mix(col, baseRim, clamp(fresnel * 1.12 + wisps * 0.32, 0.0, 1.0));
        vec3 rimBoostCol = mix(vec3(0.75, 1.0, 0.98), vec3(1.0, 0.32, 0.36), uCrimson);
        col += rimBoostCol * sharpRim * (0.48 + uRage * 0.4 + uCrimson * 0.45);
        col = mix(col, vec3(0.92, 1.0, 0.99), clamp(uFlash, 0.0, 1.0));

        // Hot spectral erosion edge during death dissolve
        if (uDissolve > 0.01) {
          float edgeGlow = 1.0 - smoothstep(0.0, 0.16, dissolveMask - uDissolve * 1.18);
          col += vec3(0.65, 1.0, 0.96) * edgeGlow * 1.6;
        }

        float alpha = (0.22 + fresnel * 0.72 + wisps * 0.24 + uFlash * 0.32 + uCrimson * 0.14) * hemFade * uOpacity;
        if (alpha < 0.025) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.94));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function createEyeFlameWispShader(ectoplasmTex: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uNoiseTex: { value: ectoplasmTex },
      uColorA: { value: new THREE.Color('#c8fffb') },
      uColorB: { value: new THREE.Color('#38d8ce') },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 pos = position;
        float t = uv.y;
        pos.x += sin(t * 7.5 - uTime * 7.8) * 0.032 * t;
        pos.y += cos(t * 6.0 - uTime * 6.4) * 0.024 * t;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uNoiseTex;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        float n = texture2D(uNoiseTex, vec2(vUv.x * 1.2, vUv.y * 1.6 - uTime * 1.85)).g;
        float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
        float tailFade = pow(max(0.0, 1.0 - vUv.y), 1.35);
        float alpha = edge * tailFade * (0.45 + n * 0.75) * uIntensity;
        if (alpha < 0.02) discard;
        vec3 col = mix(uColorA, uColorB, vUv.y * 0.85);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createGraveMistVortexShader(
  ectoplasmTex: THREE.Texture,
  tintHex: string
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uNoiseTex: { value: ectoplasmTex },
      uColor: { value: new THREE.Color(tintHex) },
      uOpacity: { value: 0.42 },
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
      uniform sampler2D uNoiseTex;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        vec2 uv1 = vec2(vUv.x + uTime * 0.14, vUv.y * 1.2 - uTime * 0.22);
        vec2 uv2 = vec2(vUv.x * 1.5 - uTime * 0.1, vUv.y * 1.8 - uTime * 0.32);
        float s1 = texture2D(uNoiseTex, uv1).r;
        float s2 = texture2D(uNoiseTex, uv2).g;
        float mist = smoothstep(0.24, 0.82, s1 * 0.62 + s2 * 0.38);
        float vFade = sin(vUv.y * 3.14159) * (1.0 - vUv.y * 0.35);
        float alpha = mist * vFade * uOpacity;
        if (alpha < 0.015) discard;
        vec3 col = uColor * (0.8 + s2 * 0.45);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.78));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

// ============================================================================
// ANNWN WRAITH RIG (Spectre du Voile, Ombre d'Ys & Le Sonneur Englouti d'Ys Boss)
// ============================================================================
interface WraithRigProps {
  modeKind: 'battle' | 'breach_guardian';
  battleIndex: number;
  variant: 'barrow' | 'revenant' | 'boss';
}

function AnnwnWraithRig({ modeKind, battleIndex, variant }: WraithRigProps) {
  const isRevenant = variant === 'revenant';
  const isBoss = variant === 'boss';
  const stripConfigs = isBoss
    ? BOSS_STRIP_CONFIGS
    : isRevenant
      ? REVENANT_STRIP_CONFIGS
      : BARROW_STRIP_CONFIGS;

  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const jawRef = useRef<THREE.Group>(null);
  const shriekGlowRef = useRef<THREE.Mesh>(null);

  const leftShoulderRef = useRef<THREE.Group>(null);
  const leftForearmRef = useRef<THREE.Group>(null);
  const leftHandRef = useRef<THREE.Group>(null);
  const leftClawRefs = useRef<(THREE.Mesh | null)[]>([]);

  const rightShoulderRef = useRef<THREE.Group>(null);
  const rightForearmRef = useRef<THREE.Group>(null);
  const rightHandRef = useRef<THREE.Group>(null);
  const rightClawRefs = useRef<(THREE.Mesh | null)[]>([]);

  // Boss-specific articulated refs (Bronze Abbey Bell, iron clapper, lantern-skull flame, shockwaves, debris)
  const bellPivotRef = useRef<THREE.Group>(null);
  const bellClapperRef = useRef<THREE.Group>(null);
  const bossLanternFlameRef = useRef<THREE.Mesh>(null);
  const bossLanternHaloRef = useRef<THREE.Mesh>(null);
  const bossLanternLightRef = useRef<THREE.PointLight>(null);
  const bossShockwaveRefs = useRef<(THREE.Mesh | null)[]>([]);
  const bossDebrisRefs = useRef<(THREE.Mesh | null)[]>([]);

  const mistVortexOuterRef = useRef<THREE.Mesh>(null);
  const mistVortexInnerRef = useRef<THREE.Mesh>(null);
  const graveShardRefs = useRef<(THREE.Mesh | null)[]>([]);

  const targetReticleRef = useRef<THREE.Group>(null);
  const reticleOuterRef = useRef<THREE.Mesh>(null);
  const reticleInnerRef = useRef<THREE.Mesh>(null);

  const telegraphGroupRef = useRef<THREE.Group>(null);
  const telegraphOuterRef = useRef<THREE.Mesh>(null);
  const telegraphInnerRef = useRef<THREE.Mesh>(null);
  const crimsonSpikesRef = useRef<THREE.Mesh>(null);
  const telegraphLightRef = useRef<THREE.PointLight>(null);

  const lightningGroupRef = useRef<THREE.Group>(null);
  const lightningArcRefs = useRef<(THREE.Mesh | null)[]>([]);

  const slashGroupRef = useRef<THREE.Group>(null);
  const slashLeftRef = useRef<THREE.Mesh>(null);
  const slashRightRef = useRef<THREE.Mesh>(null);

  const breakGroupRef = useRef<THREE.Group>(null);
  const breakRingRef = useRef<THREE.Mesh>(null);
  const breakSparkRefs = useRef<(THREE.Mesh | null)[]>([]);

  const veilMarkRef = useRef<THREE.Group>(null);
  const dissolveGroupRef = useRef<THREE.Group>(null);
  const dissolveShardRefs = useRef<(THREE.Mesh | null)[]>([]);

  const animRef = useRef({
    lastAnim: 'idle' as BattleEnemyAnim,
    animElapsed: 0,
    deathElapsed: 0,
    wasDead: false,
    lungeDist: 0,
    lungeSide: 0,
    simTime: 0,
    frameParity: 0,
    bossPhase2Blend: 0,
    lastBossPhase: 1 as 1 | 2,
    phase2BurstTimer: 0,
    lastTelegraphCrimson: false,
    bellSwingAngle: 0,
    clapperAngle: 0,
    shockwaveTimer: 0,
  });

  const geos = useMemo(() => buildWraithGeometries(), []);
  const bossGeos = useMemo(() => (isBoss ? buildBossGeometries() : null), [isBoss]);
  const strips = useMemo(
    () =>
      stripConfigs.map((cfg, idx) =>
        buildTatteredStrip(cfg.width, cfg.length, isRevenant, idx + 1)
      ),
    [isRevenant, stripConfigs]
  );

  const mats = useMemo(() => {
    const linenTex = getWraithHorrorTexture('tatteredBurialLinen');
    const boneTex = getWraithHorrorTexture('decayedSpectralBone');
    const ectoplasmTex = getWraithHorrorTexture('ectoplasmNoise');
    const barnacleTex = isBoss ? getWraithHorrorTexture('barnacleMonkRobe') : linenTex;
    const bellTex = isBoss ? getWraithHorrorTexture('patinaBronzeBell') : boneTex;

    // Readable weathered funerary slate-cloth (#3d5359) + crisp cold cyan Fresnel rim (#6ce8dc)
    // Solid opaque while alive so Sobel ink lines, shadows & inverted-hull outlines never bleed through!
    const cloak = createBdToonMaterial(isBoss ? '#36484e' : '#3d5359', {
      hatch: false,
      doubleSide: true,
      emissive: '#142a2f',
      emissiveIntensity: 0.44,
      rimColor: '#6ce8dc',
      rimStrength: 0.86,
      rimPower: 1.9,
      transparent: false,
      opacity: 1.0,
    });
    cloak.map = isBoss ? barnacleTex : linenTex;
    cloak.bumpMap = isBoss ? barnacleTex : linenTex;
    cloak.bumpScale = isBoss ? 0.056 : 0.044;

    // Contrasting layered mantle cloth (#2d4046) with strong spectral rim so mantle folds separate crisply
    const cloakMantle = createBdToonMaterial(isBoss ? '#29393f' : '#2d4046', {
      hatch: false,
      doubleSide: true,
      emissive: '#0f2226',
      emissiveIntensity: 0.38,
      rimColor: '#6ce8dc',
      rimStrength: 0.78,
      rimPower: 2.0,
      transparent: false,
      opacity: 1.0,
    });
    cloakMantle.map = isBoss ? barnacleTex : linenTex;
    cloakMantle.bumpMap = isBoss ? barnacleTex : linenTex;
    cloakMantle.bumpScale = isBoss ? 0.052 : 0.04;

    // Shadowed cavernous interior backing inside deep hood & behind open ribcage
    const innerVoid = createBdToonMaterial('#060c0f', {
      transparent: false,
      opacity: 1.0,
    });

    // Barrow-Reaper & Boss exposed decayed ivory-teal anatomical bone (high readability against dark slopes!)
    const barrowBone = createBdToonMaterial('#9ac6bf', {
      emissive: '#2e6f6a',
      emissiveIntensity: 0.5,
      rimColor: '#8df7ec',
      rimStrength: 0.68,
      rimPower: 2.1,
      transparent: false,
      opacity: 1.0,
    });
    barrowBone.map = boneTex;
    barrowBone.bumpMap = boneTex;
    barrowBone.bumpScale = 0.036;

    // Razor-sharp weathered necro-bone claws with spectral cyan edge glow
    const claws = createBdToonMaterial('#70a6a1', {
      emissive: '#47bbb2',
      emissiveIntensity: 0.62,
      rimColor: '#98fff5',
      rimStrength: 0.72,
      rimPower: 1.9,
      transparent: false,
      opacity: 1.0,
    });
    claws.map = boneTex;
    claws.bumpMap = boneTex;
    claws.bumpScale = 0.03;

    // Ombre d'Ys luminous inner anatomical skeleton (#7af0e2 glowing corpse-teal bone!)
    // Opaque depth-writing inner core renders cleanly BEFORE the outer translucent Ectoplasmic Fresnel layer!
    const revenantBone = createBdToonMaterial('#9af5ea', {
      emissive: '#4dd6ca',
      emissiveIntensity: 0.78,
      rimColor: '#c8fff8',
      rimStrength: 0.58,
      rimPower: 2.0,
      transparent: false,
      opacity: 1.0,
    });
    revenantBone.map = boneTex;
    revenantBone.bumpMap = boneTex;
    revenantBone.bumpScale = 0.032;

    // Boss rusted forged iron (hood rim, shoulder yoke, anchor chains, lantern cage, bell clapper!)
    const bossIron = createBdToonMaterial('#4b4846', {
      hatch: false,
      emissive: '#1c1816',
      emissiveIntensity: 0.28,
      rimColor: '#98b4b8',
      rimStrength: 0.52,
      rimPower: 2.2,
      transparent: false,
      opacity: 1.0,
    });
    bossIron.map = boneTex;
    bossIron.bumpMap = boneTex;
    bossIron.bumpScale = 0.04;

    // Boss colossal 1.15m verdigris-patina Bronze Abbey Bell
    const bossBell = createBdToonMaterial('#9a9676', {
      hatch: false,
      emissive: '#223b36',
      emissiveIntensity: 0.34,
      rimColor: '#92e6d6',
      rimStrength: 0.68,
      rimPower: 2.0,
      transparent: false,
      opacity: 1.0,
    });
    bossBell.map = bellTex;
    bossBell.bumpMap = bellTex;
    bossBell.bumpScale = 0.055;

    // Boss waterlogged driftwood debris material
    const bossDriftwood = createBdToonMaterial('#4a4236', {
      emissive: '#141c1d',
      emissiveIntensity: 0.25,
      rimColor: '#76b4ae',
      rimStrength: 0.36,
      transparent: false,
      opacity: 1.0,
    });
    bossDriftwood.map = barnacleTex;

    // Boss dual-tone glowing fracture crack materials (Phase 1 cyan -> Phase 2 molten crimson-red & pale-cyan!)
    const bossBellCracksMain = new THREE.MeshBasicMaterial({
      color: '#5cf5e8',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const bossBellCracksCyan = new THREE.MeshBasicMaterial({
      color: '#7cfcf2',
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const bossCoreCracks = new THREE.MeshBasicMaterial({
      color: '#4cf0e2',
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const bossLanternCore = new THREE.MeshBasicMaterial({ color: '#c6fffb' });
    const bossLanternHalo = new THREE.MeshBasicMaterial({
      color: '#48f5e6',
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const bossShockwaveMat = new THREE.MeshBasicMaterial({
      color: '#6ef7eb',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const revenantShader = createEctoplasmicRevenantShader(ectoplasmTex);
    const eyeWispShader = createEyeFlameWispShader(ectoplasmTex);
    const graveMistOuter = createGraveMistVortexShader(
      ectoplasmTex,
      isRevenant ? '#4de0d4' : isBoss ? '#2c6f74' : '#3a7a78'
    );
    const graveMistInner = createGraveMistVortexShader(
      ectoplasmTex,
      isRevenant ? '#7cf7ec' : isBoss ? '#4eb4b0' : '#58a8a2'
    );

    const eyeCore = new THREE.MeshBasicMaterial({ color: '#e6fffd' });
    const eyeHalo = new THREE.MeshBasicMaterial({
      color: '#5cf2e6',
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const shriekGlowMat = new THREE.MeshBasicMaterial({
      color: '#7efcf0',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const soulShardMat = new THREE.MeshBasicMaterial({
      color: '#7ef7ec',
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const reticleOuterMat = new THREE.MeshBasicMaterial({
      color: '#c89b4b',
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const reticleInnerMat = new THREE.MeshBasicMaterial({
      color: '#6ce8dc',
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const telegraphOuterMat = new THREE.MeshBasicMaterial({
      color: '#d9b566',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const telegraphInnerMat = new THREE.MeshBasicMaterial({
      color: '#6ef7eb',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const crimsonSpikesMat = new THREE.MeshBasicMaterial({
      color: '#ff2e3b',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const lightningMat = new THREE.MeshBasicMaterial({
      color: '#c6fffb',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const slashMat = new THREE.MeshBasicMaterial({
      color: '#96fff6',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const breakMat = new THREE.MeshBasicMaterial({
      color: '#e0bc6a',
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const veilMarkMat = new THREE.MeshBasicMaterial({
      color: '#6ce8dc',
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const emberMat = new THREE.MeshBasicMaterial({
      color: '#7efaf0',
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outline = createInkOutlineMaterial('#070b0d');

    return {
      cloak,
      cloakMantle,
      innerVoid,
      barrowBone,
      claws,
      revenantBone,
      bossIron,
      bossBell,
      bossDriftwood,
      bossBellCracksMain,
      bossBellCracksCyan,
      bossCoreCracks,
      bossLanternCore,
      bossLanternHalo,
      bossShockwaveMat,
      revenantShader,
      eyeWispShader,
      graveMistOuter,
      graveMistInner,
      eyeCore,
      eyeHalo,
      shriekGlowMat,
      soulShardMat,
      reticleOuterMat,
      reticleInnerMat,
      telegraphOuterMat,
      telegraphInnerMat,
      crimsonSpikesMat,
      lightningMat,
      slashMat,
      breakMat,
      veilMarkMat,
      emberMat,
      outline,
    };
  }, [isRevenant, isBoss]);

  useEffect(() => {
    return () => {
      geos.craniumGeo.dispose();
      geos.jawGeo.dispose();
      geos.ribcageSpineGeo.dispose();
      geos.humerusGeo.dispose();
      geos.humerusRightGeo.dispose();
      geos.forearmBonesGeo.dispose();
      geos.forearmBonesRightGeo.dispose();
      geos.handPalmGeo.dispose();
      geos.handPalmRightGeo.dispose();
      geos.curvedClawGeo.dispose();
      geos.barrowCoatGeo.dispose();
      geos.barrowMantleGeo.dispose();
      geos.barrowHoodGeo.dispose();
      geos.barrowSleeveCapGeo.dispose();
      geos.barrowSleeveCapRightGeo.dispose();
      geos.revenantTorsoGeo.dispose();
      geos.revenantArmSheathGeo.dispose();
      geos.revenantArmSheathRightGeo.dispose();
      geos.revenantForearmSheathGeo.dispose();
      geos.revenantForearmSheathRightGeo.dispose();
      geos.revenantSkullVeilGeo.dispose();
      geos.eyeWispGeo.dispose();
      geos.mistVortexGeo.dispose();
      geos.clawSlashArcGeo.dispose();
      geos.boneSplinterGeo.dispose();
      geos.crimsonSpikesGeo.dispose();
      for (let i = 0; i < geos.lightningArcGeos.length; i++) {
        geos.lightningArcGeos[i].dispose();
      }
      if (bossGeos) {
        bossGeos.bossRobeGeo.dispose();
        bossGeos.bossMantleGeo.dispose();
        bossGeos.bossIronYokeGeo.dispose();
        bossGeos.bossChainsGeo.dispose();
        bossGeos.bossHoodGeo.dispose();
        bossGeos.bossHoodIronRimGeo.dispose();
        bossGeos.bossLanternCageGeo.dispose();
        bossGeos.bossCageJawGeo.dispose();
        bossGeos.bossBellShellGeo.dispose();
        bossGeos.bossBellCracksMainGeo.dispose();
        bossGeos.bossBellCracksCyanGeo.dispose();
        bossGeos.bossBellClapperGeo.dispose();
        bossGeos.bossBellTetherGeo.dispose();
        bossGeos.bossRibCoreGeo.dispose();
        bossGeos.bellShockwaveGeo.dispose();
        bossGeos.driftwoodGeo.dispose();
        bossGeos.chainLinkGeo.dispose();
      }
      for (let i = 0; i < strips.length; i++) {
        strips[i].geo.dispose();
      }
      mats.cloak.dispose();
      mats.cloakMantle.dispose();
      mats.innerVoid.dispose();
      mats.barrowBone.dispose();
      mats.claws.dispose();
      mats.revenantBone.dispose();
      mats.bossIron.dispose();
      mats.bossBell.dispose();
      mats.bossDriftwood.dispose();
      mats.bossBellCracksMain.dispose();
      mats.bossBellCracksCyan.dispose();
      mats.bossCoreCracks.dispose();
      mats.bossLanternCore.dispose();
      mats.bossLanternHalo.dispose();
      mats.bossShockwaveMat.dispose();
      mats.revenantShader.dispose();
      mats.eyeWispShader.dispose();
      mats.graveMistOuter.dispose();
      mats.graveMistInner.dispose();
      mats.eyeCore.dispose();
      mats.eyeHalo.dispose();
      mats.shriekGlowMat.dispose();
      mats.soulShardMat.dispose();
      mats.reticleOuterMat.dispose();
      mats.reticleInnerMat.dispose();
      mats.telegraphOuterMat.dispose();
      mats.telegraphInnerMat.dispose();
      mats.crimsonSpikesMat.dispose();
      mats.lightningMat.dispose();
      mats.slashMat.dispose();
      mats.breakMat.dispose();
      mats.veilMarkMat.dispose();
      mats.emberMat.dispose();
    };
  }, [geos, bossGeos, strips, mats]);

  useFrame((state, rawDelta) => {
    if (!rootRef.current) return;

    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const store = useGameStore.getState();
    const anim = animRef.current;

    const setSolidOpacity = (op: number) => {
      const wantTransp = op < 0.99;
      if (mats.cloak.transparent !== wantTransp) {
        mats.cloak.transparent = wantTransp;
        mats.cloakMantle.transparent = wantTransp;
        mats.innerVoid.transparent = wantTransp;
        mats.barrowBone.transparent = wantTransp;
        mats.claws.transparent = wantTransp;
        mats.revenantBone.transparent = wantTransp;
        mats.bossIron.transparent = wantTransp;
        mats.bossBell.transparent = wantTransp;
        mats.bossDriftwood.transparent = wantTransp;
        mats.cloak.needsUpdate = true;
        mats.cloakMantle.needsUpdate = true;
        mats.innerVoid.needsUpdate = true;
        mats.barrowBone.needsUpdate = true;
        mats.claws.needsUpdate = true;
        mats.revenantBone.needsUpdate = true;
        mats.bossIron.needsUpdate = true;
        mats.bossBell.needsUpdate = true;
        mats.bossDriftwood.needsUpdate = true;
      }
      mats.cloak.opacity = op;
      mats.cloakMantle.opacity = op;
      mats.innerVoid.opacity = op;
      mats.barrowBone.opacity = op;
      mats.claws.opacity = op;
      mats.revenantBone.opacity = op;
      mats.bossIron.opacity = op;
      mats.bossBell.opacity = op;
      mats.bossDriftwood.opacity = op;
    };

    const animateStrips = (simT: number, speedMul: number, ampMul: number) => {
      anim.frameParity = (anim.frameParity + 1) & 1;
      for (let s = 0; s < strips.length; s++) {
        const stData = strips[s];
        const cfg = stripConfigs[s];
        const phase = cfg.phase + battleIndex * 1.15;
        const posAttr = stData.geo.attributes.position as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const sleeveBoost = cfg.isSleeve ? 1.35 : 1.0;

        for (let i = 0; i < stData.count; i++) {
          const v = stData.vArr[i];
          const v2 = v * v;
          const waveX =
            Math.sin(v * 5.8 - simT * 4.1 * speedMul + phase) * 0.16 * ampMul * sleeveBoost * v2 +
            Math.sin(v * 9.4 - simT * 6.8 * speedMul + phase * 1.7) * 0.045 * ampMul * v2;
          const waveZ =
            Math.cos(v * 4.9 - simT * 3.4 * speedMul + phase) * 0.18 * ampMul * sleeveBoost * v2 -
            (cfg.isSleeve ? 0.08 * ampMul * v2 : 0);
          const idx3 = i * 3;
          arr[idx3] = stData.restX[i] + waveX;
          arr[idx3 + 1] = stData.restY[i];
          arr[idx3 + 2] = stData.restZ[i] + waveZ;
        }
        posAttr.needsUpdate = true;
        if (anim.frameParity === 0) {
          stData.geo.computeVertexNormals();
        }
      }
    };

    const animateTalons = (simT: number, curlOffset: number, splayMul: number, twitchAmp: number) => {
      for (let i = 0; i < CLAW_FINGER_CONFIGS.length; i++) {
        const cfg = CLAW_FINGER_CONFIGS[i];
        const lMesh = leftClawRefs.current[i];
        const rMesh = rightClawRefs.current[i];
        const twitchL = Math.sin(simT * 5.6 + cfg.phase + battleIndex * 2.1) * twitchAmp;
        const twitchR = Math.cos(simT * 5.2 + cfg.phase * 1.3 + battleIndex) * twitchAmp;

        if (lMesh) {
          lMesh.rotation.x = cfg.baseRx + curlOffset + twitchL;
          lMesh.rotation.z = cfg.baseRz * splayMul;
        }
        if (rMesh) {
          rMesh.rotation.x = cfg.baseRx + curlOffset + twitchR;
          rMesh.rotation.z = -cfg.baseRz * splayMul;
        }
      }
    };

    const animateGraveVortex = (
      simT: number,
      speedMul: number,
      opMul: number,
      phase2Mix = 0
    ) => {
      const effectiveSpeed = speedMul * (1.0 + phase2Mix * 0.72);
      mats.graveMistOuter.uniforms.uTime.value = simT * effectiveSpeed;
      mats.graveMistInner.uniforms.uTime.value = simT * effectiveSpeed * 1.28;
      mats.graveMistOuter.uniforms.uOpacity.value = (isRevenant ? 0.36 : isBoss ? 0.5 : 0.44) * opMul;
      mats.graveMistInner.uniforms.uOpacity.value = (isRevenant ? 0.3 : isBoss ? 0.4 : 0.34) * opMul;

      if (isBoss) {
        // Phase 1 deep abyssal sea-teal -> Phase 2 surging storm crimson-teal mist
        mats.graveMistOuter.uniforms.uColor.value.setRGB(
          THREE.MathUtils.lerp(0.17, 0.52, phase2Mix),
          THREE.MathUtils.lerp(0.44, 0.16, phase2Mix),
          THREE.MathUtils.lerp(0.46, 0.24, phase2Mix)
        );
        mats.graveMistInner.uniforms.uColor.value.setRGB(
          THREE.MathUtils.lerp(0.31, 0.85, phase2Mix),
          THREE.MathUtils.lerp(0.7, 0.28, phase2Mix),
          THREE.MathUtils.lerp(0.69, 0.22, phase2Mix)
        );
      }

      if (mistVortexOuterRef.current) {
        mistVortexOuterRef.current.rotation.y = simT * 0.42 * effectiveSpeed;
      }
      if (mistVortexInnerRef.current) {
        mistVortexInnerRef.current.rotation.y = -simT * 0.64 * effectiveSpeed;
      }

      if (isBoss) {
        // Bobbing broken driftwood planks, rusted chain links & rising crimson-gold/abyssal embers
        mats.soulShardMat.color.setRGB(
          THREE.MathUtils.lerp(0.48, 1.0, phase2Mix),
          THREE.MathUtils.lerp(0.96, 0.44, phase2Mix),
          THREE.MathUtils.lerp(0.92, 0.16, phase2Mix)
        );
        mats.soulShardMat.opacity = (0.56 + phase2Mix * 0.32) * opMul;
        for (let i = 0; i < BOSS_DEBRIS_CONFIGS.length; i++) {
          const debris = bossDebrisRefs.current[i];
          if (!debris) continue;
          const cfg = BOSS_DEBRIS_CONFIGS[i];
          const ang = cfg.angle + simT * cfg.speed * effectiveSpeed;
          if (cfg.kind === 'ember') {
            const cycle = (simT * cfg.ySpeed * effectiveSpeed + cfg.offset) % 1;
            const rad = cfg.radius * (1.0 - cycle * 0.35) + Math.sin(cycle * Math.PI) * 0.25;
            debris.position.set(
              Math.cos(ang) * rad,
              0.18 + cycle * (2.6 + phase2Mix * 0.9),
              Math.sin(ang) * rad
            );
            debris.rotation.set(simT * 2.6 + i, ang, simT * 1.9);
            const sc = (Math.sin(cycle * Math.PI) * 0.85 + 0.18) * (1.0 + phase2Mix * 0.45);
            debris.scale.setScalar(sc);
          } else {
            // Bobbing driftwood & sunken iron chain links riding the swirling abyssal tidal base
            const bob = Math.sin(simT * 2.1 + cfg.offset * 6.28) * 0.14;
            const rad = cfg.radius + Math.cos(simT * 1.3 + i) * 0.1;
            debris.position.set(Math.cos(ang) * rad, 0.28 + bob, Math.sin(ang) * rad);
            debris.rotation.set(
              0.35 + Math.sin(simT * 1.7 + i) * 0.35,
              ang + Math.PI * 0.5,
              Math.cos(simT * 1.4 + i) * 0.4
            );
            debris.scale.setScalar(0.95);
          }
        }
      } else {
        mats.soulShardMat.opacity = 0.48 * opMul;
        for (let i = 0; i < GRAVE_SHARD_CONFIGS.length; i++) {
          const shard = graveShardRefs.current[i];
          if (!shard) continue;
          const cfg = GRAVE_SHARD_CONFIGS[i];
          const cycle = (simT * cfg.ySpeed * speedMul + cfg.offset + battleIndex * 0.27) % 1;
          const ang = cfg.angle + simT * cfg.speed * speedMul;
          const rad = cfg.radius + Math.sin(cycle * Math.PI) * 0.22;
          shard.position.set(Math.cos(ang) * rad, 0.1 + cycle * 1.85, Math.sin(ang) * rad);
          shard.rotation.set(simT * 1.9 + i, ang, simT * 1.4 - i);
          const s = Math.sin(cycle * Math.PI) * (cfg.isBone ? 0.85 : 0.55) + 0.12;
          shard.scale.setScalar(s);
        }
      }
    };

    // =========================================================================
    // MODE A: EXPLORATION DOLMEN GUARDIAN (Crouched inside the mossy Dolmen arch!)
    // =========================================================================
    if (modeKind === 'breach_guardian') {
      const showGuardian =
        store.mode === 'FOOT' ||
        store.mode === 'BOAT' ||
        store.mode === 'RITUAL_QTE' ||
        store.mode === 'DIALOGUE';

      rootRef.current.visible = showGuardian;
      if (!showGuardian) return;

      const bx = WORLD_LANDMARKS.spectralBreach.x;
      const bz = WORLD_LANDMARKS.spectralBreach.z;
      const by = getWalkableHeight(bx, bz).height;
      const p = runtimeState.player;
      const dx = p.x - bx;
      const dz = p.z - bz;
      const distToPlayer = Math.hypot(dx, dz);
      const proximity = clamp01(1 - (distToPlayer - 3.0) / 11.0);
      const lookYaw = distToPlayer < 28 ? Math.atan2(dx, dz) : 0.58 + Math.sin(t * 0.28) * 0.42;

      rootRef.current.position.set(bx, by, bz);
      rootRef.current.rotation.y = lookYaw;

      const echoOpacity = store.banishedWraiths ? 0.56 : 1.0;
      setSolidOpacity(echoOpacity);
      mats.cloak.emissive.setHex(0x142a2f);
      mats.cloak.emissiveIntensity = 0.42 + proximity * 0.28 + Math.sin(t * 2.1) * 0.08;
      mats.cloakMantle.emissive.setHex(0x0f2226);
      mats.cloakMantle.emissiveIntensity = 0.36 + proximity * 0.22;
      mats.barrowBone.emissive.setHex(0x2e6f6a);
      mats.barrowBone.emissiveIntensity = 0.52 + proximity * 0.45;
      mats.claws.emissive.setHex(0x47bbb2);
      mats.claws.emissiveIntensity = 0.65 + proximity * 0.55;
      mats.eyeWispShader.uniforms.uTime.value = t;
      mats.eyeWispShader.uniforms.uIntensity.value = 0.85 + proximity * 0.65;
      mats.eyeWispShader.uniforms.uColorA.value.setHex(0xc8fffb);
      mats.eyeWispShader.uniforms.uColorB.value.setHex(0x38d8ce);
      mats.eyeCore.color.setHex(0xe6fffd);
      mats.eyeHalo.color.setHex(0x5cf2e6);
      mats.shriekGlowMat.opacity = proximity * 0.55;

      // Crouched low & menacingly inside the dark mossy Dolmen arch (clears capstone cleanly!)
      if (bodyRef.current) {
        bodyRef.current.visible = true;
        bodyRef.current.position.set(
          0,
          -0.02 + Math.sin(t * 1.6) * 0.05 + proximity * 0.06,
          0
        );
        bodyRef.current.rotation.set(
          0.26 - proximity * 0.08 + Math.sin(t * 1.1) * 0.035,
          0,
          Math.sin(t * 0.85) * 0.04
        );
        bodyRef.current.scale.setScalar(0.76);
      }

      // Uncanny subtle neck twitch + player tracking stare
      const twitchRaw = Math.sin(t * 1.55) * Math.sin(t * 3.8);
      const guardTwitch = twitchRaw > 0.82 ? Math.sin(t * 42) * 0.12 : 0;
      if (headRef.current) {
        headRef.current.rotation.set(
          -0.14 + Math.sin(t * 1.3) * 0.04,
          Math.sin(t * 0.9) * 0.07 + guardTwitch,
          guardTwitch * 0.7
        );
      }
      // Jaw slowly unhinges in a silent warning hiss as player approaches!
      if (jawRef.current) {
        jawRef.current.rotation.x = 0.14 + proximity * 0.38 + Math.sin(t * 3.1) * 0.04;
      }

      // Predatory outspread clawed arms guarding the threshold
      if (leftShoulderRef.current && rightShoulderRef.current) {
        leftShoulderRef.current.rotation.set(
          -0.46 - proximity * 0.25 + Math.sin(t * 1.8) * 0.07,
          -0.28,
          0.52 + proximity * 0.18
        );
        rightShoulderRef.current.rotation.set(
          -0.46 - proximity * 0.25 + Math.cos(t * 1.8) * 0.07,
          0.28,
          -0.52 - proximity * 0.18
        );
      }
      if (leftForearmRef.current && rightForearmRef.current) {
        leftForearmRef.current.rotation.set(-0.68 + Math.sin(t * 2.1) * 0.07, 0.22, -0.18);
        rightForearmRef.current.rotation.set(-0.68 + Math.cos(t * 2.1) * 0.07, -0.22, 0.18);
      }
      if (leftHandRef.current && rightHandRef.current) {
        leftHandRef.current.rotation.set(-0.22, 0.18, 0.12);
        rightHandRef.current.rotation.set(-0.22, -0.18, -0.12);
      }
      animateTalons(t, -0.05 - proximity * 0.14, 1.05 + proximity * 0.25, 0.06);

      if (targetReticleRef.current) targetReticleRef.current.visible = false;
      if (telegraphGroupRef.current) telegraphGroupRef.current.visible = false;
      if (lightningGroupRef.current) lightningGroupRef.current.visible = false;
      if (slashGroupRef.current) slashGroupRef.current.visible = false;
      if (breakGroupRef.current) breakGroupRef.current.visible = false;
      if (veilMarkRef.current) veilMarkRef.current.visible = false;
      if (dissolveGroupRef.current) dissolveGroupRef.current.visible = false;

      animateStrips(t, 0.95 + proximity * 0.4, 1.0 + proximity * 0.35);
      animateGraveVortex(t, 0.9 + proximity * 0.4, echoOpacity, 0);
      return;
    }

    // =========================================================================
    // MODE B: V6 HORROR-CHOREOGRAPHED BATTLE WRAITHS & 2-PHASE CLIMAX BOSS
    // =========================================================================
    const battle = store.battle;
    const enemy = battle.enemies[battleIndex];
    if (store.mode !== 'BATTLE' || !battle.active || !enemy) {
      rootRef.current.visible = false;
      anim.wasDead = false;
      anim.deathElapsed = 0;
      anim.lungeDist = 0;
      anim.lungeSide = 0;
      anim.bossPhase2Blend = 0;
      anim.lastBossPhase = 1;
      anim.phase2BurstTimer = 0;
      anim.lastTelegraphCrimson = false;
      return;
    }

    const rb = runtimeState.battle;
    const cin = rb.cinematic;
    const cinScale = cin
      ? cin.hitStopTimer > 0
        ? 0.04
        : Math.max(0.14, cin.timeScale || rb.slowMoFactor || 1)
      : Math.max(0.18, rb.slowMoFactor || 1);
    const effDt = dt * cinScale;
    anim.simTime += effDt;
    const st = anim.simTime;

    // Smooth Boss Phase 2 metamorphosis tracking (Le Sonneur Englouti d'Ys)
    const activeBossPhase: 1 | 2 = isBoss && battle.bossPhase === 2 ? 2 : 1;
    if (isBoss && activeBossPhase === 2 && anim.lastBossPhase !== 2) {
      anim.phase2BurstTimer = 1.45;
      anim.shockwaveTimer = 1.35;
    }
    anim.lastBossPhase = activeBossPhase;
    if (anim.phase2BurstTimer > 0) {
      anim.phase2BurstTimer = Math.max(0, anim.phase2BurstTimer - dt);
    }
    if (anim.shockwaveTimer > 0) {
      anim.shockwaveTimer = Math.max(0, anim.shockwaveTimer - effDt);
    }
    anim.bossPhase2Blend = THREE.MathUtils.lerp(
      anim.bossPhase2Blend,
      activeBossPhase === 2 ? 1.0 : 0.0,
      Math.min(1, dt * 2.2)
    );
    const p2 = isBoss ? anim.bossPhase2Blend : 0;

    const stageYaw = rb.stageYaw;
    const fwdX = -Math.sin(stageYaw);
    const fwdZ = -Math.cos(stageYaw);
    const rightX = Math.cos(stageYaw);
    const rightZ = -Math.sin(stageYaw);

    const heroX = rb.stageCenterX - fwdX * BATTLE_HALF_SPAN;
    const heroZ = rb.stageCenterZ - fwdZ * BATTLE_HALF_SPAN;

    const totalEnemies = Math.max(1, battle.enemies.length);
    const slotOffset =
      totalEnemies === 2
        ? (enemy.slotIndex === 0 ? -1 : 1) * BATTLE_ENEMY_LATERAL
        : (enemy.slotIndex - (totalEnemies - 1) * 0.5) * 2.8;

    const baseX = rb.stageCenterX + fwdX * BATTLE_HALF_SPAN + rightX * slotOffset;
    const baseZ = rb.stageCenterZ + fwdZ * BATTLE_HALF_SPAN + rightZ * slotOffset;
    const baseY = getWalkableHeight(baseX, baseZ).height;
    const faceHeroYaw = Math.atan2(heroX - baseX, heroZ - baseZ);

    const eAnim: BattleEnemyAnim = rb.enemyAnims[battleIndex] ?? (enemy.alive ? 'idle' : 'dead');
    const isDead = !enemy.alive || eAnim === 'dead';

    // -------------------------------------------------------------------------
    // DRAMATIC UPWARD SPIRAL BONE-AND-EMBER SHATTER DISSOLUTION ON DEATH
    // -------------------------------------------------------------------------
    if (isDead) {
      if (!anim.wasDead) {
        anim.wasDead = true;
        anim.deathElapsed = 0;
      }
      anim.deathElapsed += effDt;
      const dProg = clamp01(anim.deathElapsed / 1.45);

      if (dProg >= 1) {
        rootRef.current.visible = false;
        return;
      }

      rootRef.current.visible = true;
      rootRef.current.position.set(baseX, baseY, baseZ);
      rootRef.current.rotation.y = faceHeroYaw + dProg * Math.PI * 2.5;

      if (bodyRef.current) {
        bodyRef.current.visible = dProg < 0.65;
        bodyRef.current.position.set(0, dProg * 1.55, 0);
        bodyRef.current.rotation.set(-0.34 * dProg, 0, Math.sin(dProg * 14) * 0.14);
        const shrinkXZ = Math.max(0.08, 1 - dProg * 1.25);
        bodyRef.current.scale.set(shrinkXZ, 1 + dProg * 0.42, shrinkXZ);
      }
      if (jawRef.current) {
        jawRef.current.rotation.x = 0.88;
      }

      const fadeOp = Math.max(0, (1 - dProg * 1.55) * 0.96);
      setSolidOpacity(fadeOp);
      mats.revenantShader.uniforms.uTime.value = st;
      mats.revenantShader.uniforms.uOpacity.value = fadeOp;
      mats.revenantShader.uniforms.uFlash.value = 0.72;
      mats.revenantShader.uniforms.uCrimson.value = 0;
      mats.revenantShader.uniforms.uDissolve.value = dProg * 1.15;
      mats.eyeWispShader.uniforms.uTime.value = st;
      mats.eyeWispShader.uniforms.uIntensity.value = Math.max(0, 1.4 - dProg * 2.4);
      mats.shriekGlowMat.opacity = Math.max(0, (1 - dProg * 1.8) * 0.9);
      mats.bossBellCracksMain.opacity = fadeOp;
      mats.bossBellCracksCyan.opacity = fadeOp;
      mats.bossCoreCracks.opacity = fadeOp;
      mats.bossLanternHalo.opacity = fadeOp;
      mats.bossShockwaveMat.opacity = 0;
      if (bossLanternLightRef.current) {
        bossLanternLightRef.current.intensity = Math.max(0, (1 - dProg * 1.7) * 5.0);
      }
      animateGraveVortex(st, 2.2, Math.max(0, 1 - dProg * 1.6), p2);

      if (targetReticleRef.current) targetReticleRef.current.visible = false;
      if (telegraphGroupRef.current) telegraphGroupRef.current.visible = false;
      if (lightningGroupRef.current) lightningGroupRef.current.visible = false;
      if (slashGroupRef.current) slashGroupRef.current.visible = false;
      if (breakGroupRef.current) breakGroupRef.current.visible = false;
      if (veilMarkRef.current) veilMarkRef.current.visible = false;

      if (dissolveGroupRef.current) {
        dissolveGroupRef.current.visible = true;
        mats.emberMat.color.setHex(isBoss && p2 > 0.35 ? 0xff6238 : 0x7efaf0);
        mats.emberMat.opacity = Math.max(0, (1 - dProg) * 0.95);
        for (let i = 0; i < DISSOLVE_SHARD_CONFIGS.length; i++) {
          const shard = dissolveShardRefs.current[i];
          if (!shard) continue;
          const cfg = DISSOLVE_SHARD_CONFIGS[i];
          const ang = cfg.angle + dProg * 4.4;
          const rad = 0.16 + dProg * (isBoss ? 2.25 : 1.75) * cfg.radMul;
          shard.position.set(
            Math.cos(ang) * rad,
            0.35 + cfg.yOff + dProg * (isBoss ? 3.4 : 2.85),
            Math.sin(ang) * rad
          );
          shard.rotation.set(dProg * 6.5 + i, ang, dProg * 5.2 - i);
          const sc = Math.max(0.01, (1 - dProg) * (cfg.isBone ? 1.45 : 1.15) * (isBoss ? 1.3 : 1.0));
          shard.scale.setScalar(sc);
        }
      }
      return;
    }

    // -------------------------------------------------------------------------
    // LIVING BATTLE WRAITH OR 2-PHASE CLIMAX BOSS
    // -------------------------------------------------------------------------
    anim.wasDead = false;
    anim.deathElapsed = 0;
    rootRef.current.visible = true;
    if (dissolveGroupRef.current) dissolveGroupRef.current.visible = false;

    if (eAnim !== anim.lastAnim) {
      anim.lastAnim = eAnim;
      anim.animElapsed = 0;
      if (isBoss && eAnim === 'strike') {
        anim.shockwaveTimer = 1.05;
      }
    }
    anim.animElapsed += effDt;

    const telegraph = battle.enemyTelegraph;
    const isMyTelegraph = Boolean(
      telegraph && telegraph.active && telegraph.enemyIndex === battleIndex
    );
    const isTelegraphing =
      eAnim === 'windup' || Boolean(isMyTelegraph && telegraph && !telegraph.beatResolved);
    const isCrimsonTelegraph = Boolean(
      isMyTelegraph && telegraph && telegraph.attackKind === 'crimson_unblockable'
    );
    if (isTelegraphing) {
      anim.lastTelegraphCrimson = isCrimsonTelegraph;
    } else if (eAnim === 'idle' || eAnim === 'stagger') {
      anim.lastTelegraphCrimson = false;
    }

    const isStriking = eAnim === 'strike';
    const isBrokenOrStagger = enemy.broken || eAnim === 'stagger';
    const isActiveCinSwooper = Boolean(
      cin &&
        (cin.kind === 'enemy_lunge' || cin.kind === 'parry_counter') &&
        battleIndex === rb.activeEnemyIndex
    );

    // Physical arena swoop: directly synced with battleController's enemyLungeFwd / enemyLungeSide!
    const sinF = Math.sin(faceHeroYaw);
    const cosF = Math.cos(faceHeroYaw);
    let curX = baseX;
    let curZ = baseZ;

    if (isActiveCinSwooper && cin) {
      anim.lungeDist = cin.enemyLungeFwd;
      anim.lungeSide = cin.enemyLungeSide;
      curX = baseX - fwdX * cin.enemyLungeFwd + rightX * cin.enemyLungeSide;
      curZ = baseZ - fwdZ * cin.enemyLungeFwd + rightZ * cin.enemyLungeSide;
    } else {
      const hitKnockback = enemy.hitFlash > 0 ? -0.48 : 0;
      const targetLunge = isStriking ? 3.25 : isTelegraphing ? -0.35 : hitKnockback;
      anim.lungeDist = THREE.MathUtils.lerp(
        anim.lungeDist,
        targetLunge,
        Math.min(1, effDt * (isStriking ? 19 : 8))
      );
      anim.lungeSide = THREE.MathUtils.lerp(anim.lungeSide, 0, Math.min(1, effDt * 8));
      curX = baseX + sinF * anim.lungeDist;
      curZ = baseZ + cosF * anim.lungeDist;
    }

    const hitShakeX = enemy.hitFlash > 0 ? Math.sin(t * 76) * 0.16 : 0;
    const p2QuakeX =
      isBoss && anim.phase2BurstTimer > 0
        ? Math.sin(t * 64) * 0.12 * clamp01(anim.phase2BurstTimer / 1.45)
        : 0;
    curX += cosF * (hitShakeX + p2QuakeX);
    curZ -= sinF * (hitShakeX + p2QuakeX);
    const curY = getWalkableHeight(curX, curZ).height;

    rootRef.current.position.set(curX, curY, curZ);
    rootRef.current.rotation.y = faceHeroYaw;

    // -------------------------------------------------------------------------
    // UNCANNY HORROR IDLE (Wraiths) & HULKING BELL-RINGER STANCE (Boss!)
    // -------------------------------------------------------------------------
    const hoverBob = Math.sin(st * (isBoss ? 1.55 : 2.15) + battleIndex * 2.3) * (isBoss ? 0.08 : 0.11);
    let bodyY = (isBoss ? 0.05 : isRevenant ? 0.14 : 0.08) + hoverBob;
    let bodyPitch = (isBoss ? 0.18 : isRevenant ? 0.19 : 0.15) + Math.sin(st * 1.45 + battleIndex) * 0.04;
    let bodyYaw = Math.sin(st * (isBoss ? 0.85 : 1.15) + battleIndex * 1.9) * (isBoss ? 0.065 : 0.09);
    let bodyRoll = Math.sin(st * (isBoss ? 0.95 : 1.35) + battleIndex) * (isBoss ? 0.04 : 0.055);

    // Unnatural periodic horror neck/head snap-twitch!
    const twitchTrigger =
      Math.sin(st * 1.65 + battleIndex * 2.4) * Math.sin(st * 2.95 + battleIndex * 1.1);
    const twitchSnap =
      twitchTrigger > 0.78
        ? Math.sin(st * 48 + battleIndex * 5) * (isBoss ? 0.1 : 0.19) * ((twitchTrigger - 0.78) / 0.22)
        : 0;

    let headPitch = (isBoss ? -0.1 : isRevenant ? -0.06 : -0.04) + Math.sin(st * 1.9 + battleIndex) * 0.04;
    let headYaw = Math.sin(st * 0.95 + battleIndex * 1.7) * 0.08 + twitchSnap;
    let headRoll = Math.sin(st * 1.1 + battleIndex) * 0.08 + twitchSnap * 1.25;
    let jawRotX =
      (isBoss ? 0.16 + p2 * 0.18 : isRevenant ? 0.18 : 0.12) +
      Math.sin(st * 2.4 + battleIndex) * 0.05 +
      Math.abs(twitchSnap) * 0.55;

    const asymL = Math.sin(st * (isBoss ? 1.5 : 2.2) + battleIndex * 1.7);
    const asymR = Math.cos(st * (isBoss ? 1.4 : 1.95) + battleIndex * 2.5);

    // Boss anatomical RIGHT arm (leftShoulderRef at -X, open left flank) holds the colossal 1.15m Bronze Abbey Bell!
    let lArmX = isBoss ? -0.58 + asymL * 0.08 : (isRevenant ? -0.58 : -0.44) + asymL * 0.11;
    let lArmY = isBoss ? -0.22 + asymR * 0.06 : -0.34 + asymR * 0.08;
    let lArmZ = isBoss ? 0.56 + asymL * 0.06 : (isRevenant ? 0.52 : 0.56) + asymL * 0.07;
    let lForeX = isBoss ? -0.76 + asymR * 0.08 : -0.68 + asymR * 0.1;
    let lForeZ = isBoss ? -0.14 : -0.22;

    // Boss anatomical LEFT arm (rightShoulderRef at +X) reaches menacingly with kelp-draped skeletal talons!
    let rArmX = isBoss ? -0.52 + asymR * 0.1 : (isRevenant ? -0.42 : -0.48) + asymR * 0.11;
    let rArmY = isBoss ? 0.28 + asymL * 0.07 : 0.34 + asymL * 0.08;
    let rArmZ = isBoss ? -0.46 - asymR * 0.06 : (isRevenant ? -0.52 : -0.56) - asymR * 0.07;
    let rForeX = isBoss ? -0.62 + asymL * 0.09 : -0.64 + asymL * 0.1;
    let rForeZ = 0.22;

    let targetBellSwingX = Math.sin(st * 1.55) * 0.18;
    let targetBellSwingZ = Math.cos(st * 1.35) * 0.1;
    let targetClapperX = -Math.sin(st * 1.55 - 0.55) * 0.28;

    let talonCurl = 0.04;
    let talonSplay = 1.08;
    let talonTwitch = 0.09;

    let telegraphVisible = false;
    let crimsonSpikesOp = 0;
    let lightningOpacity = 0;
    let lightningHex = 0xc6fffb;
    let slashOpacity = 0;
    let shriekGlowOp = isBoss ? 0.24 + p2 * 0.48 : isRevenant ? 0.16 : 0.08;
    let eyeFlameIntensity = isBoss ? 1.25 + p2 * 0.75 : 1.05;
    let revRage = 0;
    let revCrimson = 0;
    let crimsonEyeActive = false;

    let cloakEmissiveHex = isBoss && p2 > 0.4 ? 0x3b1518 : 0x142a2f;
    let cloakEmissiveInt = isBoss ? 0.44 + p2 * 0.22 : 0.44;
    let mantleEmissiveHex = isBoss && p2 > 0.4 ? 0x2c1014 : 0x0f2226;
    let mantleEmissiveInt = isBoss ? 0.38 + p2 * 0.2 : 0.38;
    let boneEmissiveHex = isBoss && p2 > 0.45 ? 0x723228 : 0x2e6f6a;
    let boneEmissiveInt = isBoss ? 0.54 + p2 * 0.35 : 0.52;
    let clawEmissiveHex = isBoss && p2 > 0.45 ? 0xd94836 : 0x47bbb2;
    let clawEmissiveInt = isBoss ? 0.68 + p2 * 0.45 : 0.65;
    let revBoneEmissiveHex = 0x4dd6ca;
    let revBoneEmissiveInt = 0.78;

    // Dramatic Phase 2 Metamorphosis Bell-Toll Roar (when bossPhase flips 1 -> 2!)
    if (isBoss && anim.phase2BurstTimer > 0 && !isTelegraphing && !isStriking) {
      const bProg = 1.0 - clamp01(anim.phase2BurstTimer / 1.45);
      const peak = Math.sin(bProg * Math.PI);
      bodyPitch = -0.26 * peak;
      headPitch = -0.42 * peak;
      jawRotX = 0.88 * peak + 0.2;
      lArmX = -1.45 * peak - 0.3;
      lArmZ = 0.72;
      rArmX = -1.1 * peak - 0.35;
      rArmZ = -0.78;
      targetBellSwingX = -0.65 * peak;
      targetClapperX = Math.sin(t * 26) * 0.65;
      eyeFlameIntensity = 2.6;
      shriekGlowOp = 0.95;
    }

    // -------------------------------------------------------------------------
    // PREDATOR WINDUP & SILENT SHRIEK (ENEMY_TELEGRAPH / 'windup')
    // Supports GOLD-CYAN Parryable vs BLAZING CRIMSON-RED Unblockable Dodge-Only!
    // -------------------------------------------------------------------------
    if (isTelegraphing) {
      const prog =
        telegraph && telegraph.enemyIndex === battleIndex
          ? clamp01(telegraph.progress)
          : clamp01(anim.animElapsed / 0.85);
      const pStart = telegraph?.parryWindowStart ?? 0.7;
      const pEnd = telegraph?.parryWindowEnd ?? 0.85;
      const dStart = telegraph?.dodgeWindowStart ?? 0.56;
      const dEnd = telegraph?.dodgeWindowEnd ?? 0.85;
      const inParryZone = prog >= pStart && prog <= pEnd;
      const inDodgeZone = prog >= dStart && prog <= dEnd;
      const inDangerFlash = isCrimsonTelegraph ? inDodgeZone : inParryZone;

      const swoopIntensity = clamp01(anim.lungeDist / 4.2);
      bodyY = (isBoss ? 0.12 : 0.18) + prog * 0.22 - swoopIntensity * 0.12;
      bodyPitch = -0.18 - prog * (isBoss ? 0.32 : 0.36) + swoopIntensity * 0.38;
      bodyYaw = Math.sin(t * 24) * 0.05 * prog + (isBoss ? -0.35 * prog : 0);
      bodyRoll = Math.sin(t * 28) * 0.045 * prog;

      headPitch = -0.34 * prog + swoopIntensity * 0.14;
      headYaw = Math.sin(t * 36) * 0.06 * prog;
      headRoll = Math.cos(t * 30) * 0.05 * prog;

      jawRotX = 0.28 + prog * 0.62 + Math.sin(t * 38) * 0.04;
      shriekGlowOp = 0.42 + prog * 0.58;
      eyeFlameIntensity = 1.55 + prog * 1.0 + (inDangerFlash ? 0.75 : 0);
      revRage = 0.45 + prog * 0.55;

      if (isBoss) {
        // Boss hoists the colossal 1.15m Bronze Abbey Bell high & back like a cataclysmic war-censer!
        lArmX = -0.68 - prog * 1.68 + swoopIntensity * 0.52;
        lArmY = -0.32 - prog * 0.28;
        lArmZ = 0.58 + prog * 0.42;
        lForeX = -0.38 - prog * 0.45;
        lForeZ = -0.1;

        rArmX = -0.62 - prog * 1.05 + swoopIntensity * 0.38;
        rArmY = 0.42 + prog * 0.25;
        rArmZ = -0.58 - prog * 0.38;
        rForeX = -0.36 - prog * 0.3;
        rForeZ = 0.16;

        targetBellSwingX = -0.55 - prog * 0.62;
        targetBellSwingZ = -0.12 + Math.sin(t * 22) * 0.08;
        targetClapperX = 0.48 + Math.sin(t * 28) * 0.32;
        if (p2 > 0.5 && prog > 0.45 && anim.shockwaveTimer <= 0.05) {
          anim.shockwaveTimer = 0.85;
        }
      } else {
        lArmX = -0.78 - prog * 1.42 + swoopIntensity * 0.45;
        lArmY = -0.38 - prog * 0.32;
        lArmZ = 0.62 + prog * 0.46;
        lForeX = -0.25 - prog * 0.32;
        lForeZ = -0.12;

        rArmX = -0.78 - prog * 1.42 + swoopIntensity * 0.45;
        rArmY = 0.38 + prog * 0.32;
        rArmZ = -0.62 - prog * 0.46;
        rForeX = -0.25 - prog * 0.32;
        rForeZ = 0.12;
      }

      talonCurl = -0.28 - prog * 0.18;
      talonSplay = 1.45 + prog * 0.35;
      talonTwitch = 0.16;

      telegraphVisible = true;
      const convergeRatio = clamp01(prog / Math.max(0.1, isCrimsonTelegraph ? dStart : pStart));
      const outerScale = THREE.MathUtils.lerp(1.75, 0.56, convergeRatio);
      const innerScale = inDangerFlash ? 0.66 + Math.sin(t * 50) * 0.12 : 0.56;

      if (telegraphOuterRef.current && telegraphInnerRef.current) {
        telegraphOuterRef.current.scale.setScalar(outerScale);
        telegraphOuterRef.current.rotation.z = t * (isCrimsonTelegraph ? 5.6 : 3.8);
        telegraphInnerRef.current.scale.setScalar(innerScale);
        telegraphInnerRef.current.rotation.z = -t * (isCrimsonTelegraph ? 7.2 : 5.2);
      }

      if (isCrimsonTelegraph) {
        // UNMISTAKABLE BLAZING CRIMSON-RED DODGE-ONLY VOILE TELEGRAPH!
        crimsonEyeActive = true;
        revCrimson = 0.55 + prog * 0.45;
        crimsonSpikesOp = inDodgeZone ? 0.98 : 0.58 + convergeRatio * 0.38;
        if (crimsonSpikesRef.current) {
          const spikeScale = THREE.MathUtils.lerp(1.55, 0.78, convergeRatio) + (inDodgeZone ? Math.sin(t * 52) * 0.12 : 0);
          crimsonSpikesRef.current.scale.setScalar(spikeScale);
          crimsonSpikesRef.current.rotation.z = -t * 4.8;
        }

        mats.telegraphOuterMat.color.setHex(inDodgeZone ? 0xff707a : 0xff2e3b);
        mats.telegraphOuterMat.opacity = inDodgeZone ? 0.98 : 0.62 + convergeRatio * 0.34;
        mats.telegraphInnerMat.color.setHex(inDodgeZone ? 0xffd2d6 : 0xff1e2d);
        mats.telegraphInnerMat.opacity = inDodgeZone ? 0.98 : 0.66 + convergeRatio * 0.32;
        mats.crimsonSpikesMat.color.setHex(inDodgeZone ? 0xff626c : 0xff2434);

        if (telegraphLightRef.current) {
          telegraphLightRef.current.intensity = inDodgeZone ? 8.6 : 3.6 + prog * 3.4;
          telegraphLightRef.current.color.setHex(0xff2436);
        }

        lightningOpacity = inDodgeZone
          ? 0.98
          : clamp01((prog - 0.08) * 1.4) * (0.65 + (Math.sin(t * 62) > 0 ? 0.34 : 0.08));
        lightningHex = inDodgeZone ? 0xff8a92 : 0xff2e3b;

        clawEmissiveHex = inDodgeZone ? 0xff8a92 : 0xff2e3b;
        clawEmissiveInt = inDodgeZone ? 3.2 : 1.7 + prog * 1.1;
        boneEmissiveHex = inDodgeZone ? 0xff4652 : 0xa81c28;
        boneEmissiveInt = inDodgeZone ? 1.55 : 0.95 + prog * 0.65;
        cloakEmissiveHex = inDodgeZone ? 0x6b141c : 0x3b0c12;
        cloakEmissiveInt = inDodgeZone ? 1.05 : 0.68;
        mantleEmissiveHex = 0x380c12;
        mantleEmissiveInt = 0.72;
        revBoneEmissiveHex = inDodgeZone ? 0xff8088 : 0xff3242;
        revBoneEmissiveInt = inDodgeZone ? 2.1 : 1.35 + prog * 0.65;
      } else {
        // CRISP ANTIQUE-GOLD & SPECTRAL-CYAN PARRYABLE TELEGRAPH!
        mats.telegraphOuterMat.color.setHex(inParryZone ? 0xfff0c2 : 0xc89b4b);
        mats.telegraphOuterMat.opacity = inParryZone ? 0.96 : 0.48 + convergeRatio * 0.4;
        mats.telegraphInnerMat.color.setHex(inParryZone ? 0xe8c468 : 0x6ef7eb);
        mats.telegraphInnerMat.opacity = inParryZone ? 0.96 : 0.54 + convergeRatio * 0.36;

        if (telegraphLightRef.current) {
          telegraphLightRef.current.intensity = inParryZone ? 6.8 : 2.4 + prog * 2.4;
          telegraphLightRef.current.color.setHex(inParryZone ? 0xe8c468 : 0x6ce8dc);
        }

        lightningOpacity = inParryZone
          ? 0.95
          : clamp01((prog - 0.12) * 1.35) * (0.55 + (Math.sin(t * 58) > 0 ? 0.38 : 0.08));
        lightningHex = inParryZone ? 0xfff0b0 : 0xc2fffb;

        clawEmissiveHex = inParryZone ? 0xffe494 : 0x86fff4;
        clawEmissiveInt = inParryZone ? 3.0 : 1.35 + prog * 1.1;
        boneEmissiveHex = inParryZone ? 0x88743c : 0x4ad4c8;
        boneEmissiveInt = inParryZone ? 1.3 : 0.85 + prog * 0.65;
        cloakEmissiveHex = inParryZone ? 0x2c5656 : 0x163c42;
        cloakEmissiveInt = inParryZone ? 0.92 : 0.62;
        revBoneEmissiveHex = inParryZone ? 0xffe08a : 0x8efcf2;
        revBoneEmissiveInt = inParryZone ? 1.85 : 1.15 + prog * 0.65;
      }
    } else if (isStriking) {
      // -----------------------------------------------------------------------
      // CATACLYSMIC WAR-BELL SLAM (Boss) OR VICIOUS DUAL-CLAW SLASH (Wraiths)
      // -----------------------------------------------------------------------
      const sProg = clamp01(anim.animElapsed / 0.34);
      const snap = Math.sin(sProg * Math.PI);
      const wasCrimson = anim.lastTelegraphCrimson;
      crimsonEyeActive = wasCrimson;
      revCrimson = wasCrimson ? 0.85 : 0;

      bodyY = 0.02;
      bodyPitch = isBoss ? 0.44 : 0.54;
      bodyYaw = Math.sin(sProg * Math.PI) * (isBoss ? 0.42 : 0.18);
      headPitch = -0.32;
      jawRotX = 0.72;
      shriekGlowOp = 0.78;
      eyeFlameIntensity = 2.25;
      revRage = 1.0;

      if (isBoss) {
        // Sweeping overhead battle-censer Bronze Bell slam across the arena!
        lArmX = 1.18;
        lArmY = 0.72;
        lArmZ = 0.12;
        lForeX = -0.14;
        lForeZ = 0.18;

        rArmX = 0.68;
        rArmY = -0.62;
        rArmZ = -0.24;
        rForeX = -0.32;
        rForeZ = -0.18;

        targetBellSwingX = 1.25;
        targetBellSwingZ = 0.42;
        targetClapperX = -0.82;
      } else {
        lArmX = 0.95;
        lArmY = 0.82;
        lArmZ = 0.08;
        lForeX = -0.22;
        lForeZ = 0.25;

        rArmX = 0.95;
        rArmY = -0.82;
        rArmZ = -0.08;
        rForeX = -0.22;
        rForeZ = -0.25;
      }

      talonCurl = 0.28;
      talonSplay = 1.38;
      talonTwitch = 0.05;

      clawEmissiveHex = wasCrimson ? 0xff4652 : 0xa2fff8;
      clawEmissiveInt = 2.6;
      boneEmissiveHex = wasCrimson ? 0xff3b46 : 0x6ef7eb;
      boneEmissiveInt = 1.2;
      slashOpacity = Math.max(0.3, snap * 0.96);
    } else if (isBrokenOrStagger) {
      // -----------------------------------------------------------------------
      // BROKEN / STAGGERED: Hunched violently forward, jaw slack, Break sparks!
      // -----------------------------------------------------------------------
      bodyY = -0.15 + Math.sin(st * 2.8) * 0.04;
      bodyPitch = 0.52;
      bodyYaw = Math.sin(st * 5.2 + battleIndex) * 0.08;
      bodyRoll = Math.sin(st * 18 + battleIndex) * 0.13;
      headPitch = 0.44;
      headYaw = Math.sin(st * 9 + battleIndex) * 0.12;
      headRoll = Math.cos(st * 11 + battleIndex) * 0.14;
      jawRotX = 0.52 + Math.sin(st * 15) * 0.09;
      eyeFlameIntensity = 0.45;
      shriekGlowOp = 0.0;

      lArmX = isBoss ? 0.34 : 0.44;
      lArmY = 0.08;
      lArmZ = isBoss ? 0.28 : 0.14;
      lForeX = -0.16;
      lForeZ = 0.0;

      rArmX = 0.44;
      rArmY = -0.08;
      rArmZ = -0.14;
      rForeX = -0.12;
      rForeZ = 0.0;

      targetBellSwingX = -0.28 + Math.sin(st * 3.8) * 0.08;
      targetBellSwingZ = -0.12;
      targetClapperX = Math.sin(st * 5.2) * 0.12;

      talonCurl = 0.32;
      talonSplay = 0.72;
      talonTwitch = 0.03;

      cloakEmissiveHex = 0x7d5e1e;
      cloakEmissiveInt = 0.74;
      mantleEmissiveHex = 0x664b16;
      mantleEmissiveInt = 0.62;
      boneEmissiveHex = 0xb89242;
      boneEmissiveInt = 0.85;
      clawEmissiveHex = 0xe0bc6a;
      clawEmissiveInt = 1.12;
      revBoneEmissiveHex = 0xe8c468;
      revBoneEmissiveInt = 1.05;
    }

    // -------------------------------------------------------------------------
    // VIOLENT SKELETAL WHIP-BACK RECOIL ON IMPACT (Slow-Mo FF7 Hit-Stop aware!)
    // -------------------------------------------------------------------------
    if (enemy.hitFlash > 0) {
      cloakEmissiveHex = 0x9cf4ec;
      cloakEmissiveInt = 2.15;
      mantleEmissiveHex = 0x86e8e0;
      mantleEmissiveInt = 1.85;
      boneEmissiveHex = 0xd8fffc;
      boneEmissiveInt = 2.25;
      clawEmissiveHex = 0xffffff;
      clawEmissiveInt = 2.55;
      revBoneEmissiveHex = 0xffffff;
      revBoneEmissiveInt = 2.4;

      bodyPitch -= isBoss ? 0.32 : 0.4;
      bodyRoll += battleIndex === 0 ? -0.18 : 0.18;
      headPitch -= 0.34;
      jawRotX = Math.min(0.92, jawRotX + 0.45);
      shriekGlowOp = 0.88;
      eyeFlameIntensity = 2.4;

      lArmX = isBoss ? -0.95 : -1.18;
      lArmZ = 0.82;
      lForeX = -0.18;
      rArmX = -1.18;
      rArmZ = -0.82;
      rForeX = -0.18;
      targetBellSwingX = -0.68;
      targetClapperX = 0.62;
      talonCurl = -0.35;
      talonSplay = 1.65;
    }

    // Apply material state updates (zero allocations; crisp opaque while living!)
    setSolidOpacity(1.0);

    mats.cloak.emissive.setHex(cloakEmissiveHex);
    mats.cloak.emissiveIntensity = cloakEmissiveInt;
    mats.cloakMantle.emissive.setHex(mantleEmissiveHex);
    mats.cloakMantle.emissiveIntensity = mantleEmissiveInt;
    mats.barrowBone.emissive.setHex(boneEmissiveHex);
    mats.barrowBone.emissiveIntensity = boneEmissiveInt;
    mats.claws.emissive.setHex(clawEmissiveHex);
    mats.claws.emissiveIntensity = clawEmissiveInt;
    mats.revenantBone.emissive.setHex(revBoneEmissiveHex);
    mats.revenantBone.emissiveIntensity = revBoneEmissiveInt;

    mats.revenantShader.uniforms.uTime.value = st;
    mats.revenantShader.uniforms.uOpacity.value = 0.9;
    mats.revenantShader.uniforms.uFlash.value =
      enemy.hitFlash > 0 ? 0.82 : isTelegraphing ? 0.24 : 0;
    mats.revenantShader.uniforms.uBreakMix.value = isBrokenOrStagger ? 0.88 : 0;
    mats.revenantShader.uniforms.uRage.value = revRage;
    mats.revenantShader.uniforms.uCrimson.value = revCrimson;
    mats.revenantShader.uniforms.uDissolve.value = 0;

    // Color-code predator eyes & wisps: Crimson Unblockable -> BLOOD RED, Boss Phase 2 -> MOLTEN CRIMSON-AMBER, else SPECTRAL CYAN!
    mats.eyeWispShader.uniforms.uTime.value = st;
    mats.eyeWispShader.uniforms.uIntensity.value = eyeFlameIntensity;
    if (crimsonEyeActive) {
      mats.eyeCore.color.setHex(0xffd0d4);
      mats.eyeHalo.color.setHex(0xff2434);
      mats.eyeWispShader.uniforms.uColorA.value.setHex(0xff949c);
      mats.eyeWispShader.uniforms.uColorB.value.setHex(0xff1e2d);
      mats.shriekGlowMat.color.setHex(0xff3240);
    } else if (isBoss && p2 > 0.02) {
      mats.eyeCore.color.setRGB(
        THREE.MathUtils.lerp(0.9, 1.0, p2),
        THREE.MathUtils.lerp(1.0, 0.82, p2),
        THREE.MathUtils.lerp(0.99, 0.56, p2)
      );
      mats.eyeHalo.color.setRGB(
        THREE.MathUtils.lerp(0.36, 1.0, p2),
        THREE.MathUtils.lerp(0.95, 0.3, p2),
        THREE.MathUtils.lerp(0.9, 0.16, p2)
      );
      mats.eyeWispShader.uniforms.uColorA.value.setRGB(
        THREE.MathUtils.lerp(0.78, 1.0, p2),
        THREE.MathUtils.lerp(1.0, 0.62, p2),
        THREE.MathUtils.lerp(0.98, 0.24, p2)
      );
      mats.eyeWispShader.uniforms.uColorB.value.setRGB(
        THREE.MathUtils.lerp(0.22, 0.96, p2),
        THREE.MathUtils.lerp(0.85, 0.16, p2),
        THREE.MathUtils.lerp(0.81, 0.12, p2)
      );
      mats.shriekGlowMat.color.setRGB(
        THREE.MathUtils.lerp(0.49, 1.0, p2),
        THREE.MathUtils.lerp(0.99, 0.34, p2),
        THREE.MathUtils.lerp(0.94, 0.16, p2)
      );
    } else {
      mats.eyeCore.color.setHex(0xe6fffd);
      mats.eyeHalo.color.setHex(0x5cf2e6);
      mats.eyeWispShader.uniforms.uColorA.value.setHex(0xc8fffb);
      mats.eyeWispShader.uniforms.uColorB.value.setHex(0x38d8ce);
      mats.shriekGlowMat.color.setHex(0x7efcf0);
    }

    mats.eyeHalo.opacity = Math.min(0.95, 0.56 * eyeFlameIntensity);
    mats.shriekGlowMat.opacity = shriekGlowOp;
    if (shriekGlowRef.current) {
      shriekGlowRef.current.visible = shriekGlowOp > 0.03;
      shriekGlowRef.current.scale.setScalar(0.85 + jawRotX * 0.75);
    }

    // Boss-specific glowing abyssal lantern-skull, cracked Bronze Abbey Bell, ribcage furnace & bell-toll shockwaves
    if (isBoss) {
      const flamePulse = 0.88 + Math.sin(t * (9.5 + p2 * 7.5)) * 0.16;
      const useCrimson = crimsonEyeActive ? 1.0 : p2;

      mats.bossLanternCore.color.setRGB(
        THREE.MathUtils.lerp(0.78, 1.0, useCrimson),
        THREE.MathUtils.lerp(1.0, crimsonEyeActive ? 0.72 : 0.86, useCrimson),
        THREE.MathUtils.lerp(0.98, crimsonEyeActive ? 0.72 : 0.45, useCrimson)
      );
      mats.bossLanternHalo.color.setRGB(
        THREE.MathUtils.lerp(0.28, 1.0, useCrimson),
        THREE.MathUtils.lerp(0.96, crimsonEyeActive ? 0.18 : 0.32, useCrimson),
        THREE.MathUtils.lerp(0.9, crimsonEyeActive ? 0.22 : 0.12, useCrimson)
      );
      mats.bossLanternHalo.opacity = Math.min(0.96, (0.68 + p2 * 0.26) * flamePulse);

      if (bossLanternFlameRef.current) {
        bossLanternFlameRef.current.scale.set(
          0.92 + useCrimson * 0.22,
          (1.0 + useCrimson * 0.35) * flamePulse,
          0.92 + useCrimson * 0.22
        );
      }
      if (bossLanternHaloRef.current) {
        bossLanternHaloRef.current.scale.setScalar((1.0 + useCrimson * 0.38) * flamePulse);
      }
      if (bossLanternLightRef.current) {
        bossLanternLightRef.current.intensity = (3.4 + useCrimson * 3.4) * flamePulse;
        bossLanternLightRef.current.color.setRGB(
          THREE.MathUtils.lerp(0.32, 1.0, useCrimson),
          THREE.MathUtils.lerp(0.92, crimsonEyeActive ? 0.2 : 0.38, useCrimson),
          THREE.MathUtils.lerp(0.88, crimsonEyeActive ? 0.24 : 0.14, useCrimson)
        );
      }

      // Bronze Bell dual-tone cracks (Phase 1 cyan -> Phase 2 blazing molten crimson-red + surging pale cyan!)
      mats.bossBell.emissive.setRGB(
        THREE.MathUtils.lerp(0.13, enemy.hitFlash > 0 ? 0.8 : 0.56, p2),
        THREE.MathUtils.lerp(0.23, enemy.hitFlash > 0 ? 0.95 : 0.14, p2),
        THREE.MathUtils.lerp(0.21, enemy.hitFlash > 0 ? 0.92 : 0.12, p2)
      );
      mats.bossBell.emissiveIntensity =
        enemy.hitFlash > 0 ? 1.85 : 0.34 + p2 * 0.42 + (isTelegraphing ? 0.35 : 0);

      mats.bossBellCracksMain.color.setRGB(
        THREE.MathUtils.lerp(0.36, 1.0, useCrimson),
        THREE.MathUtils.lerp(0.96, 0.18, useCrimson),
        THREE.MathUtils.lerp(0.91, 0.22, useCrimson)
      );
      mats.bossBellCracksMain.opacity = Math.min(
        1.0,
        (0.55 + p2 * 0.42 + (isTelegraphing ? 0.25 : 0)) * (0.86 + Math.sin(t * 11) * 0.14)
      );
      // Secondary cracks surge blazing pale-cyan in Phase 2 for molten crimson + cyan contrast!
      mats.bossBellCracksCyan.color.setHex(crimsonEyeActive ? 0xff707a : 0x7efcf4);
      mats.bossBellCracksCyan.opacity = Math.min(
        0.96,
        (0.45 + p2 * 0.46) * (0.82 + Math.cos(t * 13) * 0.18)
      );

      // Ribcage furnace core cracks
      mats.bossCoreCracks.color.setRGB(
        THREE.MathUtils.lerp(0.3, 1.0, useCrimson),
        THREE.MathUtils.lerp(0.94, 0.24, useCrimson),
        THREE.MathUtils.lerp(0.88, 0.18, useCrimson)
      );
      mats.bossCoreCracks.opacity = Math.min(
        0.98,
        (0.62 + p2 * 0.36) * (0.85 + Math.sin(t * 9.2) * 0.15)
      );

      // Smooth heavy pendulum Bronze Bell & inner iron clapper swing (counter-rotated for true gravity hang!)
      anim.bellSwingAngle = THREE.MathUtils.lerp(
        anim.bellSwingAngle,
        targetBellSwingX,
        Math.min(1, effDt * (isStriking ? 18 : 6))
      );
      anim.clapperAngle = THREE.MathUtils.lerp(
        anim.clapperAngle,
        targetClapperX,
        Math.min(1, effDt * 11)
      );
      if (bellPivotRef.current) {
        const handX = isTelegraphing ? -0.45 : -0.18;
        const armPitch = bodyPitch + lArmX + lForeX + handX;
        const armRoll = bodyRoll + lArmZ + lForeZ + 0.14;
        bellPivotRef.current.rotation.set(
          -armPitch + anim.bellSwingAngle,
          0,
          -armRoll + targetBellSwingZ
        );
      }
      if (bellClapperRef.current) {
        bellClapperRef.current.rotation.set(
          anim.clapperAngle,
          0,
          Math.sin(st * 2.8) * 0.12
        );
      }

      // Dramatic expanding bell-toll acoustic shockwave rings on Phase 2 burst & bell slams!
      const swActive = anim.shockwaveTimer > 0;
      if (swActive) {
        const swProg = 1.0 - clamp01(anim.shockwaveTimer / 1.2);
        mats.bossShockwaveMat.color.setHex(
          crimsonEyeActive || p2 > 0.4 ? 0xff424c : 0x76fff4
        );
        mats.bossShockwaveMat.opacity = Math.max(0, (1.0 - swProg) * 0.92);
        for (let i = 0; i < 2; i++) {
          const sw = bossShockwaveRefs.current[i];
          if (!sw) continue;
          const localP = clamp01((swProg - i * 0.18) / 0.82);
          sw.visible = localP > 0.01 && localP < 0.99;
          const ringScale = 0.55 + localP * (isBoss ? 3.8 : 2.2);
          sw.scale.set(ringScale, 1.0, ringScale);
          sw.position.y = -1.08 - localP * 0.18;
        }
      } else {
        mats.bossShockwaveMat.opacity = 0;
        for (let i = 0; i < 2; i++) {
          const sw = bossShockwaveRefs.current[i];
          if (sw) sw.visible = false;
        }
      }
    }

    // Apply articulated skeletal joint rotations
    if (bodyRef.current) {
      bodyRef.current.visible = true;
      bodyRef.current.position.set(0, bodyY, 0);
      bodyRef.current.rotation.set(bodyPitch, bodyYaw, bodyRoll);
      bodyRef.current.scale.setScalar(1);
    }
    if (headRef.current) {
      headRef.current.rotation.set(headPitch, headYaw, headRoll);
    }
    if (jawRef.current) {
      jawRef.current.rotation.x = jawRotX;
    }

    if (leftShoulderRef.current) leftShoulderRef.current.rotation.set(lArmX, lArmY, lArmZ);
    if (leftForearmRef.current) leftForearmRef.current.rotation.set(lForeX, 0.16, lForeZ);
    if (leftHandRef.current) {
      leftHandRef.current.rotation.set(isTelegraphing ? -0.45 : -0.18, 0.18, 0.14);
    }
    if (rightShoulderRef.current) rightShoulderRef.current.rotation.set(rArmX, rArmY, rArmZ);
    if (rightForearmRef.current) rightForearmRef.current.rotation.set(rForeX, -0.16, rForeZ);
    if (rightHandRef.current) {
      rightHandRef.current.rotation.set(isTelegraphing ? -0.45 : -0.18, -0.18, -0.14);
    }
    animateTalons(st, talonCurl, talonSplay, talonTwitch);

    // Vertex-animated tattered burial shroud / sleeves / drowned kelp ribbons
    animateStrips(
      st,
      (isTelegraphing || isStriking ? 2.1 : 1.05) * (1 + p2 * 0.5),
      (isTelegraphing || isStriking ? 1.65 : 1.05) * (1 + p2 * 0.35)
    );
    animateGraveVortex(st, isTelegraphing || isStriking ? 1.85 : 1.0, 1.0, p2);

    // Selected target ground reticle
    if (targetReticleRef.current && reticleOuterRef.current && reticleInnerRef.current) {
      const isSelected = battle.selectedTargetIndex === battleIndex && enemy.alive;
      targetReticleRef.current.visible = isSelected;
      if (isSelected) {
        const pulse = (isBoss ? 1.38 : 1.0) * (1 + Math.sin(t * 4.6) * 0.045);
        targetReticleRef.current.scale.setScalar(pulse);
        reticleOuterRef.current.rotation.z = st * 1.0;
        reticleInnerRef.current.rotation.z = -st * 1.6;
      }
    }

    // Converging telegraph ring + Crimson Unblockable Rupture Spikes
    if (telegraphGroupRef.current) {
      telegraphGroupRef.current.visible = telegraphVisible;
    }
    if (crimsonSpikesRef.current) {
      crimsonSpikesRef.current.visible = telegraphVisible && crimsonSpikesOp > 0.02;
      mats.crimsonSpikesMat.opacity = crimsonSpikesOp;
    }

    // Crackling runic lightning arcs between talons / Bronze Abbey Bell
    if (lightningGroupRef.current) {
      lightningGroupRef.current.visible = lightningOpacity > 0.03;
      if (lightningOpacity > 0.03) {
        mats.lightningMat.opacity = lightningOpacity;
        mats.lightningMat.color.setHex(lightningHex);
        for (let i = 0; i < lightningArcRefs.current.length; i++) {
          const arc = lightningArcRefs.current[i];
          if (!arc) continue;
          arc.rotation.z = Math.sin(t * (38 + i * 13) + i * 2.1) * 0.45;
          arc.rotation.x = Math.cos(t * (32 + i * 11) + i) * 0.35;
          const jitterScale = (isBoss ? 1.35 : 0.85) + Math.abs(Math.sin(t * (45 + i * 17))) * 0.4;
          arc.scale.set((isBoss ? 1.45 : 1.0) + i * 0.08, jitterScale, jitterScale);
        }
      }
    }

    // Dual crossed razor-claw / war-bell slash arcs on strike (color-coded crimson vs cyan!)
    if (slashGroupRef.current) {
      mats.slashMat.color.setHex(anim.lastTelegraphCrimson ? 0xff3b46 : 0x96fff6);
      mats.slashMat.opacity = slashOpacity;
      slashGroupRef.current.visible = slashOpacity > 0.02;
      if (slashOpacity > 0.02) {
        const sTwist = Math.sin(st * 19) * 0.16;
        if (slashLeftRef.current) slashLeftRef.current.rotation.set(0.32, 0, 0.56 + sTwist);
        if (slashRightRef.current) slashRightRef.current.rotation.set(0.32, 0, -0.56 - sTwist);
      }
    }

    // Staggered / Broken antique-gold halo & crackling sparks
    if (breakGroupRef.current && breakRingRef.current) {
      breakGroupRef.current.visible = isBrokenOrStagger;
      if (isBrokenOrStagger) {
        breakRingRef.current.rotation.z = st * 3.5;
        mats.breakMat.opacity = 0.68 + Math.sin(t * 14) * 0.22;
        for (let i = 0; i < BREAK_SPARK_ANGLES.length; i++) {
          const sp = breakSparkRefs.current[i];
          if (!sp) continue;
          const ang = BREAK_SPARK_ANGLES[i] + st * 2.9;
          const rad = (isBoss ? 0.58 : 0.4) + Math.sin(st * 8 + i) * 0.06;
          sp.position.set(
            Math.cos(ang) * rad,
            Math.sin(st * 7 + i * 1.3) * 0.07,
            Math.sin(ang) * rad
          );
          sp.rotation.y = ang;
          sp.rotation.x = st * 5.2;
        }
      }
    }

    // Ombrier Veil Mark sigil
    if (veilMarkRef.current) {
      veilMarkRef.current.visible = enemy.markedByVeil;
      if (enemy.markedByVeil) {
        veilMarkRef.current.rotation.y = st * 2.2;
        veilMarkRef.current.position.y =
          (isBoss ? 3.55 : isRevenant ? 2.48 : 2.74) + Math.sin(st * 4.0) * 0.06;
      }
    }
  });

  const shoulderPosX = isBoss ? 0.58 : isRevenant ? 0.34 : 0.4;
  const shoulderPosY = isBoss ? 2.48 : isRevenant ? 1.72 : 1.85;
  const forearmY = isRevenant ? -0.42 : -0.45;
  const handY = isRevenant ? -0.44 : -0.46;
  const boneMat = isRevenant ? mats.revenantBone : mats.barrowBone;
  const clawMat = isRevenant ? mats.revenantBone : mats.claws;
  const stripMat = isRevenant ? mats.revenantShader : mats.cloak;
  const armScale = isBoss ? 1.36 : isRevenant ? 0.96 : 1.06;

  return (
    <group ref={rootRef} visible={false}>
      {/* Ground Targeting Reticle for Selected Battle Target */}
      <group ref={targetReticleRef} position={[0, 0.06, 0]} visible={false}>
        <mesh
          ref={reticleOuterRef}
          rotation={[-Math.PI * 0.5, 0, 0]}
          material={mats.reticleOuterMat}
        >
          <ringGeometry args={[0.88, 0.99, 24]} />
        </mesh>
        <mesh
          ref={reticleInnerRef}
          position={[0, 0.015, 0]}
          rotation={[-Math.PI * 0.5, 0, 0]}
          material={mats.reticleInnerMat}
        >
          <ringGeometry args={[0.62, 0.7, 6]} />
        </mesh>
      </group>

      {/* SWIRLING GRAVE-MIST / ABYSSAL TIDAL VORTEX HUGGING THE LEVITATING BASE */}
      <mesh
        ref={mistVortexOuterRef}
        geometry={geos.mistVortexGeo}
        scale={isBoss ? [1.54, 1.38, 1.54] : [1, 1, 1]}
        material={mats.graveMistOuter}
        renderOrder={1}
      />
      <mesh
        ref={mistVortexInnerRef}
        geometry={geos.mistVortexGeo}
        scale={isBoss ? [1.08, 1.72, 1.08] : [0.7, 1.25, 0.7]}
        material={mats.graveMistInner}
        renderOrder={1}
      />

      {/* FLOATING SCULPTED DARK-FANTASY UNDEAD BODY */}
      <group ref={bodyRef}>
        {isBoss && bossGeos ? (
          <>
            {/* ===============================================================
                CREATURE 3: LE SONNEUR ENGLOUTI D'YS (3.3m 2-Phase Climax Boss)
                Barnacle-crusted monastic robes + rusted iron yoke & anchor chains +
                exposed chained 3D ribcage furnace + iron-rimmed hood + cavernous
                glowing abyssal lantern-skull cage + barred hinged jaw!
               =============================================================== */}

            {/* Colossal 3.3m barnacle-crusted drenched monastic abbey robe */}
            <mesh geometry={bossGeos.bossRobeGeo} material={mats.cloak} castShadow />
            <mesh
              geometry={bossGeos.bossRobeGeo}
              scale={[1.018, 1.006, 1.018]}
              material={mats.outline}
            />

            {/* Massive hunched barnacle-crusted monastic shoulder mantle */}
            <mesh geometry={bossGeos.bossMantleGeo} material={mats.cloakMantle} castShadow />
            <mesh
              geometry={bossGeos.bossMantleGeo}
              scale={[1.02, 1.01, 1.02]}
              material={mats.outline}
            />

            {/* Bolted rusted iron bell-ringer shoulder yoke & shackles */}
            <mesh geometry={bossGeos.bossIronYokeGeo} material={mats.bossIron} castShadow />

            {/* Heavy hanging rusted iron anchor chains draped across chest & waist */}
            <mesh geometry={bossGeos.bossChainsGeo} material={mats.bossIron} castShadow />

            {/* Deep shadowed thoracic hollow behind massive exposed ribcage */}
            <mesh position={[0, 2.02, -0.06]} material={mats.innerVoid}>
              <cylinderGeometry args={[0.26, 0.16, 1.06, 8]} />
            </mesh>

            {/* Massive 3D Curved Anatomical Ribcage, Sternum, Clavicles, Pelvis & Dorsal Spine */}
            <mesh
              geometry={geos.ribcageSpineGeo}
              position={[0, 0.34, 0.06]}
              scale={[1.4, 1.22, 1.34]}
              material={mats.barrowBone}
              castShadow
            />

            {/* Glowing Abyssal / Phase-2 Molten Crimson Furnace Cracks inside the Boss Ribcage */}
            <mesh
              geometry={bossGeos.bossRibCoreGeo}
              material={mats.bossCoreCracks}
              renderOrder={2}
            />

            {/* DEEP RAGGED IRON-RIMMED HOOD + CAVERNOUS ABYSSAL LANTERN-SKULL (Peaks at 3.32m!) */}
            <group ref={headRef} position={[0, 2.66, 0.2]}>
              {/* Massive overhanging monastic hood + ink outline */}
              <mesh geometry={bossGeos.bossHoodGeo} material={mats.cloak} castShadow />
              <mesh
                geometry={bossGeos.bossHoodGeo}
                scale={[1.024, 1.018, 1.024]}
                material={mats.outline}
              />

              {/* Forged riveted iron arch rim lining the hood front */}
              <mesh geometry={bossGeos.bossHoodIronRimGeo} material={mats.bossIron} castShadow />

              {/* Cavernous inner hood void shadow backing */}
              <mesh position={[0, 0.22, -0.05]} material={mats.innerVoid}>
                <sphereGeometry args={[0.21, 10, 10]} />
              </mesh>

              {/* Massive gaunt skeletal cranium encased inside wrought-iron lantern cage */}
              <mesh
                geometry={geos.craniumGeo}
                position={[0, 0.08, 0.04]}
                scale={[1.28, 1.28, 1.28]}
                material={mats.barrowBone}
              />
              <mesh geometry={bossGeos.bossLanternCageGeo} material={mats.bossIron} />

              {/* Articulated Iron-Barred Lower Skeletal Cage Jaw (unhinges wide roaring flame!) */}
              <group ref={jawRef} position={[0, 0.16, 0.05]}>
                <mesh geometry={bossGeos.bossCageJawGeo} material={mats.bossIron} />
              </group>

              {/* Blazing Abyssal Lantern-Skull Flame Core inside the Iron Cage (Cyan P1 -> Molten Crimson-Amber P2!) */}
              <mesh
                ref={bossLanternFlameRef}
                position={[0, 0.22, 0.12]}
                material={mats.bossLanternCore}
                renderOrder={3}
              >
                <octahedronGeometry args={[0.075, 1]} />
              </mesh>
              <mesh
                ref={bossLanternHaloRef}
                position={[0, 0.22, 0.13]}
                material={mats.bossLanternHalo}
                renderOrder={3}
              >
                <sphereGeometry args={[0.135, 9, 9]} />
              </mesh>
              <pointLight
                ref={bossLanternLightRef}
                position={[0, 0.22, 0.26]}
                color="#48f5e6"
                intensity={3.6}
                distance={6.8}
                decay={2}
              />

              {/* Inner shriek glow inside roaring iron-caged jaw */}
              <mesh
                ref={shriekGlowRef}
                position={[0, 0.11, 0.16]}
                material={mats.shriekGlowMat}
                visible={false}
                renderOrder={3}
              >
                <sphereGeometry args={[0.068, 7, 7]} />
              </mesh>

              {/* Blazing Sunken Lantern Eye-Cores + Massive Streaming Ghostly/Molten Flame Wisps */}
              <mesh position={[-0.062, 0.25, 0.195]} material={mats.eyeCore}>
                <sphereGeometry args={[0.022, 7, 7]} />
              </mesh>
              <mesh position={[-0.062, 0.25, 0.198]} material={mats.eyeHalo} renderOrder={3}>
                <sphereGeometry args={[0.048, 7, 7]} />
              </mesh>
              <mesh
                geometry={geos.eyeWispGeo}
                position={[-0.072, 0.255, 0.18]}
                rotation={[0.08, -0.34, 0.18]}
                scale={[1.45, 1.45, 1.45]}
                material={mats.eyeWispShader}
                renderOrder={3}
              />

              <mesh position={[0.062, 0.25, 0.195]} material={mats.eyeCore}>
                <sphereGeometry args={[0.022, 7, 7]} />
              </mesh>
              <mesh position={[0.062, 0.25, 0.198]} material={mats.eyeHalo} renderOrder={3}>
                <sphereGeometry args={[0.048, 7, 7]} />
              </mesh>
              <mesh
                geometry={geos.eyeWispGeo}
                position={[0.072, 0.255, 0.18]}
                rotation={[0.08, 0.34, -0.18]}
                scale={[1.45, 1.45, 1.45]}
                material={mats.eyeWispShader}
                renderOrder={3}
              />
            </group>
          </>
        ) : !isRevenant ? (
          <>
            {/* ===============================================================
                CREATURE 1: SPECTRE DU VOILE (2.55m Towering Hooded Barrow-Reaper)
                Parted ragged burial coat + 3D curved ribcage + hunched mantle +
                deep sculpted gothic cowl + gaunt skull + hinged jaw + eye-flames
               =============================================================== */}

            {/* Open-front parted tattered burial coat (exposes entire 3D ribcage!) */}
            <mesh geometry={geos.barrowCoatGeo} material={mats.cloak} castShadow />
            <mesh
              geometry={geos.barrowCoatGeo}
              scale={[1.022, 1.008, 1.022]}
              material={mats.outline}
            />

            {/* Layered jagged tattered shoulder mantle / cowl-cape */}
            <mesh geometry={geos.barrowMantleGeo} material={mats.cloakMantle} castShadow />
            <mesh
              geometry={geos.barrowMantleGeo}
              scale={[1.024, 1.012, 1.024]}
              material={mats.outline}
            />

            {/* Deep shadowed hollow thoracic core behind exposed 3D ribs */}
            <mesh position={[0, 1.46, -0.05]} material={mats.innerVoid}>
              <cylinderGeometry args={[0.17, 0.11, 0.78, 8]} />
            </mesh>

            {/* Full 3D Sculpted Anatomical Ribcage (6 curved rib pairs), Sternum, Clavicles, Pelvis & Dorsal Spine */}
            <mesh
              geometry={geos.ribcageSpineGeo}
              position={[0, 0.04, 0.03]}
              scale={[1.06, 1.04, 1.05]}
              material={mats.barrowBone}
              castShadow
            />

            {/* DEEP SCULPTED TATTERED GOTHIC HOOD + GAUNT SKULL + HINGED JAW + EYE-FLAMES */}
            <group ref={headRef} position={[0, 2.02, 0.11]}>
              {/* Sculpted overhanging gothic cowl with crisp ink outline */}
              <mesh geometry={geos.barrowHoodGeo} material={mats.cloak} castShadow />
              <mesh
                geometry={geos.barrowHoodGeo}
                scale={[1.028, 1.022, 1.028]}
                material={mats.outline}
              />

              {/* Cavernous inner hood void shadow backing behind skull */}
              <mesh position={[0, 0.17, -0.04]} material={mats.innerVoid}>
                <sphereGeometry args={[0.145, 10, 10]} />
              </mesh>

              {/* Sculpted gaunt sunken 3D skull cranium inside shadowed cowl */}
              <mesh
                geometry={geos.craniumGeo}
                position={[0, 0.06, 0.035]}
                material={mats.barrowBone}
              />

              {/* Deep hollow dark orbital sockets */}
              <mesh position={[-0.047, 0.192, 0.132]} material={mats.innerVoid}>
                <sphereGeometry args={[0.028, 7, 7]} />
              </mesh>
              <mesh position={[0.047, 0.192, 0.132]} material={mats.innerVoid}>
                <sphereGeometry args={[0.028, 7, 7]} />
              </mesh>

              {/* Articulated Hinged Lower Skeletal Jaw (unhinges wide in silent shriek!) */}
              <group ref={jawRef} position={[0, 0.125, 0.04]}>
                <mesh geometry={geos.jawGeo} material={mats.barrowBone} />
              </group>

              {/* Inner spectral shriek glow inside gaping jaw cavity */}
              <mesh
                ref={shriekGlowRef}
                position={[0, 0.085, 0.12]}
                material={mats.shriekGlowMat}
                visible={false}
                renderOrder={3}
              >
                <sphereGeometry args={[0.048, 7, 7]} />
              </mesh>

              {/* Two Blazing Pale-Cyan Spectral Eye-Flames + Trailing Ghostly Light Wisps */}
              <mesh position={[-0.047, 0.194, 0.155]} material={mats.eyeCore}>
                <sphereGeometry args={[0.017, 7, 7]} />
              </mesh>
              <mesh position={[-0.047, 0.194, 0.158]} material={mats.eyeHalo} renderOrder={3}>
                <sphereGeometry args={[0.036, 7, 7]} />
              </mesh>
              <mesh
                geometry={geos.eyeWispGeo}
                position={[-0.05, 0.196, 0.145]}
                rotation={[0.08, -0.32, 0.18]}
                material={mats.eyeWispShader}
                renderOrder={3}
              />

              <mesh position={[0.047, 0.194, 0.155]} material={mats.eyeCore}>
                <sphereGeometry args={[0.017, 7, 7]} />
              </mesh>
              <mesh position={[0.047, 0.194, 0.158]} material={mats.eyeHalo} renderOrder={3}>
                <sphereGeometry args={[0.036, 7, 7]} />
              </mesh>
              <mesh
                geometry={geos.eyeWispGeo}
                position={[0.05, 0.196, 0.145]}
                rotation={[0.08, 0.32, -0.18]}
                material={mats.eyeWispShader}
                renderOrder={3}
              />
            </group>
          </>
        ) : (
          <>
            {/* ===============================================================
                CREATURE 2: OMBRE D'YS (Translucent Drowned Revenant Apparition)
                Dual-Layer Horror Silhouette:
                - Inner Layer: Full 3D glowing corpse-teal anatomical skeleton
                - Outer Layer: Sculpted emaciated humanoid ghost-flesh & drowned
                  winding-sheet with custom animated Ectoplasmic Fresnel Shader!
               =============================================================== */}

            {/* INNER LAYER: Full 3D glowing anatomical ribcage, sternum, clavicles, spine & pelvis */}
            <mesh
              geometry={geos.ribcageSpineGeo}
              position={[0, -0.04, 0.02]}
              scale={[0.92, 0.92, 0.92]}
              material={mats.revenantBone}
            />
            {/* Withered glowing skeletal femurs dissolving into drowned mist */}
            <mesh position={[-0.1, 0.72, -0.02]} rotation={[0.12, 0, 0.08]} material={mats.revenantBone}>
              <cylinderGeometry args={[0.022, 0.012, 0.48, 6]} />
            </mesh>
            <mesh position={[0.1, 0.72, -0.02]} rotation={[0.12, 0, -0.08]} material={mats.revenantBone}>
              <cylinderGeometry args={[0.022, 0.012, 0.48, 6]} />
            </mesh>

            {/* OUTER LAYER: Sculpted emaciated humanoid ghost-flesh & drowned winding-sheet */}
            <mesh geometry={geos.revenantTorsoGeo} material={mats.revenantShader} renderOrder={2} />

            {/* DUAL-LAYER SKULL: Inner glowing anatomical cranium + hinged jaw + outer ghost-veil */}
            <group ref={headRef} position={[0, 1.88, 0.11]}>
              {/* Inner glowing anatomical skull */}
              <mesh
                geometry={geos.craniumGeo}
                position={[0, 0.05, 0.03]}
                scale={[0.96, 0.96, 0.96]}
                material={mats.revenantBone}
              />

              {/* Outer translucent ectoplasmic skull membrane & trailing underwater wisps */}
              <mesh
                geometry={geos.revenantSkullVeilGeo}
                position={[0, 0.05, 0.03]}
                scale={[0.98, 0.98, 0.98]}
                material={mats.revenantShader}
                renderOrder={2}
              />

              {/* Deep sunken dark orbital sockets & nasal hollow */}
              <mesh position={[-0.045, 0.178, 0.126]} material={mats.innerVoid}>
                <sphereGeometry args={[0.027, 7, 7]} />
              </mesh>
              <mesh position={[0.045, 0.178, 0.126]} material={mats.innerVoid}>
                <sphereGeometry args={[0.027, 7, 7]} />
              </mesh>

              {/* Articulated Hinged Screaming Lower Jaw */}
              <group ref={jawRef} position={[0, 0.112, 0.034]}>
                <mesh
                  geometry={geos.jawGeo}
                  scale={[0.96, 0.96, 0.96]}
                  material={mats.revenantBone}
                />
              </group>

              {/* Inner spectral shriek glow inside jaw */}
              <mesh
                ref={shriekGlowRef}
                position={[0, 0.072, 0.11]}
                material={mats.shriekGlowMat}
                visible={false}
                renderOrder={3}
              >
                <sphereGeometry args={[0.044, 7, 7]} />
              </mesh>

              {/* Blazing Sea-Foam Cyan Eye-Flames + Trailing Underwater Soul-Wisps */}
              <mesh position={[-0.045, 0.18, 0.148]} material={mats.eyeCore}>
                <sphereGeometry args={[0.016, 7, 7]} />
              </mesh>
              <mesh position={[-0.045, 0.18, 0.15]} material={mats.eyeHalo} renderOrder={3}>
                <sphereGeometry args={[0.036, 7, 7]} />
              </mesh>
              <mesh
                geometry={geos.eyeWispGeo}
                position={[-0.048, 0.182, 0.14]}
                rotation={[0.14, -0.28, 0.16]}
                material={mats.eyeWispShader}
                renderOrder={3}
              />

              <mesh position={[0.045, 0.18, 0.148]} material={mats.eyeCore}>
                <sphereGeometry args={[0.016, 7, 7]} />
              </mesh>
              <mesh position={[0.045, 0.18, 0.15]} material={mats.eyeHalo} renderOrder={3}>
                <sphereGeometry args={[0.036, 7, 7]} />
              </mesh>
              <mesh
                geometry={geos.eyeWispGeo}
                position={[0.048, 0.182, 0.14]}
                rotation={[0.14, 0.28, -0.16]}
                material={mats.eyeWispShader}
                renderOrder={3}
              />
            </group>
          </>
        )}

        {/* VERTEX-ANIMATED FLOWING SHROUD / MONASTIC / DROWNED KELP RIBBONS */}
        {stripConfigs.map((cfg, idx) =>
          cfg.isSleeve ? null : (
            <mesh
              key={idx}
              geometry={strips[idx].geo}
              position={[cfg.x, cfg.y, cfg.z]}
              rotation={[0, cfg.rotY, 0]}
              material={stripMat}
              renderOrder={isRevenant ? 2 : 0}
            />
          )
        )}

        {/* -X SIDE ARM (Anatomical RIGHT arm — wields the 1.15m Bronze Abbey Bell on Boss!) */}
        <group
          ref={leftShoulderRef}
          position={[-shoulderPosX, shoulderPosY, 0.05]}
          scale={[armScale, armScale, armScale]}
        >
          <mesh geometry={geos.humerusGeo} material={boneMat} castShadow={!isRevenant} />
          <mesh
            geometry={isRevenant ? geos.revenantArmSheathGeo : geos.barrowSleeveCapGeo}
            material={isRevenant ? mats.revenantShader : mats.cloakMantle}
            castShadow={!isRevenant}
            renderOrder={isRevenant ? 2 : 0}
          />

          <group ref={leftForearmRef} position={[0, forearmY, 0.015]}>
            <mesh geometry={geos.forearmBonesGeo} material={boneMat} castShadow={!isRevenant} />
            {isRevenant ? (
              <mesh
                geometry={geos.revenantForearmSheathGeo}
                material={mats.revenantShader}
                renderOrder={2}
              />
            ) : (
              <mesh
                geometry={strips[6].geo}
                position={[0, -0.02, -0.03]}
                rotation={[0, 0.25, 0]}
                material={mats.cloak}
              />
            )}

            <group ref={leftHandRef} position={[0, handY, 0.04]}>
              <mesh geometry={geos.handPalmGeo} material={clawMat} />
              {CLAW_FINGER_CONFIGS.map((f, idx) => (
                <mesh
                  key={idx}
                  ref={(el) => {
                    leftClawRefs.current[idx] = el;
                  }}
                  geometry={geos.curvedClawGeo}
                  position={[f.x, f.y, f.z]}
                  rotation={[f.baseRx, 0, f.baseRz]}
                  scale={[f.len, f.len, f.len]}
                  material={clawMat}
                />
              ))}

              {/* COLOSSAL 1.15m CRACKED VERDIGRIS-PATINA BRONZE ABBEY BELL + IRON CLAPPER + CHAINS (Boss Right Arm!) */}
              {isBoss && bossGeos && (
                <group
                  ref={bellPivotRef}
                  position={[0, -0.08, 0.02]}
                  scale={[1 / armScale, 1 / armScale, 1 / armScale]}
                >
                  {/* Thick rusted iron tether chains binding wrist to bell crown cannons */}
                  <mesh geometry={bossGeos.bossBellTetherGeo} material={mats.bossIron} castShadow />

                  {/* 1.15m LatheGeometry Bronze Abbey Bell with Celtic frieze + ink outline */}
                  <mesh geometry={bossGeos.bossBellShellGeo} material={mats.bossBell} castShadow />
                  <mesh
                    geometry={bossGeos.bossBellShellGeo}
                    scale={[1.022, 1.012, 1.022]}
                    material={mats.outline}
                  />

                  {/* Dual-Tone Glowing Bell Fracture Cracks (Phase 1 cyan -> Phase 2 molten crimson + pale cyan!) */}
                  <mesh
                    geometry={bossGeos.bossBellCracksMainGeo}
                    material={mats.bossBellCracksMain}
                    renderOrder={3}
                  />
                  <mesh
                    geometry={bossGeos.bossBellCracksCyanGeo}
                    material={mats.bossBellCracksCyan}
                    renderOrder={3}
                  />

                  {/* Heavy Articulated Swinging Iron Clapper inside the hollow bell */}
                  <group ref={bellClapperRef} position={[0, -0.14, 0]}>
                    <mesh geometry={bossGeos.bossBellClapperGeo} material={mats.bossIron} />
                  </group>

                  {/* 2 Expanding Bell-Toll Acoustic Shockwave Rings */}
                  {[0, 1].map((idx) => (
                    <mesh
                      key={idx}
                      ref={(el) => {
                        bossShockwaveRefs.current[idx] = el;
                      }}
                      geometry={bossGeos.bellShockwaveGeo}
                      position={[0, -1.12, 0]}
                      material={mats.bossShockwaveMat}
                      visible={false}
                      renderOrder={4}
                    />
                  ))}
                </group>
              )}
            </group>
          </group>
        </group>

        {/* +X SIDE ARM (Anatomical LEFT arm — kelp-draped splayed skeletal talons on Boss!) */}
        <group
          ref={rightShoulderRef}
          position={[shoulderPosX, shoulderPosY, 0.05]}
          scale={[armScale, armScale, armScale]}
        >
          <mesh geometry={geos.humerusRightGeo} material={boneMat} castShadow={!isRevenant} />
          <mesh
            geometry={isRevenant ? geos.revenantArmSheathRightGeo : geos.barrowSleeveCapRightGeo}
            material={isRevenant ? mats.revenantShader : mats.cloakMantle}
            castShadow={!isRevenant}
            renderOrder={isRevenant ? 2 : 0}
          />

          <group ref={rightForearmRef} position={[0, forearmY, 0.015]}>
            <mesh
              geometry={geos.forearmBonesRightGeo}
              material={boneMat}
              castShadow={!isRevenant}
            />
            {isRevenant ? (
              <mesh
                geometry={geos.revenantForearmSheathRightGeo}
                material={mats.revenantShader}
                renderOrder={2}
              />
            ) : (
              <mesh
                geometry={strips[7].geo}
                position={[0, -0.02, -0.03]}
                rotation={[0, -0.25, 0]}
                material={mats.cloak}
              />
            )}

            <group ref={rightHandRef} position={[0, handY, 0.04]}>
              <mesh geometry={geos.handPalmRightGeo} material={clawMat} />
              {CLAW_FINGER_CONFIGS.map((f, idx) => (
                <mesh
                  key={idx}
                  ref={(el) => {
                    rightClawRefs.current[idx] = el;
                  }}
                  geometry={geos.curvedClawGeo}
                  position={[-f.x, f.y, f.z]}
                  rotation={[f.baseRx, 0, -f.baseRz]}
                  scale={[f.len, f.len, f.len]}
                  material={clawMat}
                />
              ))}
            </group>
          </group>
        </group>

        {/* CRACKLING RUNIC LIGHTNING ARCS BETWEEN TALONS / BRONZE BELL DURING WINDUP */}
        <group
          ref={lightningGroupRef}
          position={[0, isBoss ? 2.15 : 1.62, isBoss ? 0.78 : 0.56]}
          visible={false}
        >
          {geos.lightningArcGeos.map((arcGeo, idx) => (
            <mesh
              key={idx}
              ref={(el) => {
                lightningArcRefs.current[idx] = el;
              }}
              geometry={arcGeo}
              material={mats.lightningMat}
              renderOrder={4}
            />
          ))}
        </group>

        {/* COLOR-CODED DEFENSE TELEGRAPH HALO (Gold-Cyan Parryable vs Blazing Crimson + Jagged Rupture Spikes!) */}
        <group
          ref={telegraphGroupRef}
          position={[0, isBoss ? 2.12 : 1.56, isBoss ? 0.94 : 0.68]}
          scale={isBoss ? [1.32, 1.32, 1.32] : [1, 1, 1]}
          visible={false}
        >
          <mesh ref={telegraphOuterRef} material={mats.telegraphOuterMat} renderOrder={4}>
            <ringGeometry args={[0.68, 0.77, 24]} />
          </mesh>
          <mesh ref={telegraphInnerRef} material={mats.telegraphInnerMat} renderOrder={4}>
            <ringGeometry args={[0.47, 0.54, 4]} />
          </mesh>
          {/* 12 Blazing Crimson Rupture Spikes — visible ONLY on Dodge-Only crimson_unblockable attacks! */}
          <mesh
            ref={crimsonSpikesRef}
            geometry={geos.crimsonSpikesGeo}
            material={mats.crimsonSpikesMat}
            visible={false}
            renderOrder={4}
          />
          <pointLight
            ref={telegraphLightRef}
            color="#c89b4b"
            intensity={4.0}
            distance={8.5}
            decay={2}
          />
        </group>

        {/* VICIOUS DUAL-CLAW / WAR-BELL RAKING X-SLASH ARCS ON STRIKE */}
        <group
          ref={slashGroupRef}
          position={[0, isBoss ? 1.85 : 1.44, isBoss ? 0.96 : 0.72]}
          scale={isBoss ? [1.42, 1.42, 1.42] : [1, 1, 1]}
          visible={false}
        >
          <mesh
            ref={slashLeftRef}
            geometry={geos.clawSlashArcGeo}
            rotation={[0.32, 0, 0.56]}
            material={mats.slashMat}
            renderOrder={4}
          />
          <mesh
            ref={slashRightRef}
            geometry={geos.clawSlashArcGeo}
            rotation={[0.32, 0, -0.56]}
            material={mats.slashMat}
            renderOrder={4}
          />
        </group>

        {/* STAGGER / BROKEN ANTIQUE-GOLD HALO & CRACKLING SPARKS */}
        <group
          ref={breakGroupRef}
          position={[0, isBoss ? 3.38 : isRevenant ? 2.34 : 2.58, 0.12]}
          visible={false}
        >
          <mesh ref={breakRingRef} rotation={[Math.PI * 0.5, 0, 0]} material={mats.breakMat}>
            <ringGeometry args={isBoss ? [0.52, 0.62, 22] : [0.36, 0.43, 18]} />
          </mesh>
          {BREAK_SPARK_ANGLES.map((_, idx) => (
            <mesh
              key={idx}
              ref={(el) => {
                breakSparkRefs.current[idx] = el;
              }}
              material={mats.breakMat}
            >
              <octahedronGeometry args={[isBoss ? 0.082 : 0.062, 0]} />
            </mesh>
          ))}
        </group>

        {/* BASE ORBITING DEBRIS: Driftwood/Chains/Embers (Boss) OR Bone/Soul Shards (Wraiths) */}
        {isBoss && bossGeos
          ? BOSS_DEBRIS_CONFIGS.map((cfg, idx) => (
              <mesh
                key={idx}
                ref={(el) => {
                  bossDebrisRefs.current[idx] = el;
                }}
                geometry={
                  cfg.kind === 'driftwood'
                    ? bossGeos.driftwoodGeo
                    : cfg.kind === 'chain'
                      ? bossGeos.chainLinkGeo
                      : geos.boneSplinterGeo
                }
                material={
                  cfg.kind === 'driftwood'
                    ? mats.bossDriftwood
                    : cfg.kind === 'chain'
                      ? mats.bossIron
                      : mats.soulShardMat
                }
              />
            ))
          : GRAVE_SHARD_CONFIGS.map((cfg, idx) => (
              <mesh
                key={idx}
                ref={(el) => {
                  graveShardRefs.current[idx] = el;
                }}
                geometry={geos.boneSplinterGeo}
                material={cfg.isBone ? boneMat : mats.soulShardMat}
              />
            ))}
      </group>

      {/* Ombrier Veil Mark Sigil */}
      <group
        ref={veilMarkRef}
        position={[0, isBoss ? 3.55 : isRevenant ? 2.48 : 2.74, 0]}
        visible={false}
      >
        <mesh material={mats.veilMarkMat}>
          <octahedronGeometry args={[0.13, 0]} />
        </mesh>
        <mesh rotation={[Math.PI * 0.5, 0, 0]} material={mats.veilMarkMat}>
          <ringGeometry args={[0.19, 0.25, 12]} />
        </mesh>
      </group>

      {/* UPWARD SPIRAL BONE-AND-EMBER SHATTER DISSOLUTION ON DEATH */}
      <group ref={dissolveGroupRef} visible={false}>
        {DISSOLVE_SHARD_CONFIGS.map((cfg, idx) => (
          <mesh
            key={idx}
            ref={(el) => {
              dissolveShardRefs.current[idx] = el;
            }}
            geometry={geos.boneSplinterGeo}
            material={cfg.isBone ? boneMat : mats.emberMat}
          />
        ))}
      </group>
    </group>
  );
}

export function WraithEntities() {
  const mode = useGameStore((s) => s.mode);
  const battleEnemies = useGameStore((s) => s.battle.enemies);

  return (
    <>
      <AnnwnWraithRig modeKind="breach_guardian" battleIndex={-1} variant="barrow" />

      {mode === 'BATTLE' &&
        battleEnemies.map((enemy, idx) => (
          <AnnwnWraithRig
            key={`${enemy.id}-${enemy.isBoss ? 'boss' : enemy.slotIndex % 2}`}
            modeKind="battle"
            battleIndex={idx}
            variant={enemy.isBoss ? 'boss' : enemy.slotIndex % 2 === 1 ? 'revenant' : 'barrow'}
          />
        ))}
    </>
  );
}
